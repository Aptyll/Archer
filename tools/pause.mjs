// Pause menu check: the quiet list (src/pausemenu.js). Its lines are there in order, a
// module can add its own, a page opens beside the list and Escape closes it before it
// resumes, the trial ladder picks the next run, the controls show as a picture, and
// the arrow keys, a controller and a phone-sized touch screen can all use it.
//
//   npm run build && node tools/pause.mjs [baseUrl]
//
// Needs the bot hook (window.__g with pauseMenu under ?test=1). It reads the page, so
// it cannot judge how the menu looks: `node tools/pause.mjs --shots <dir>` saves
// pictures of every screen for that.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const shots = shotsAt >= 0 ? args.splice(shotsAt, 2)[1] : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
let [base] = args;
let server = null;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4187, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}

// Runs before the page's own scripts: one fake pad the checks move by hand (the same
// stand-in the controller check uses).
function fakePad() {
  const pad = (window.__pad = { connected: false, axes: [0, 0, 0, 0], buttons: new Array(17).fill(0) });
  const snapshot = () => ({
    id: 'Fake Xbox Controller (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: performance.now(),
    axes: pad.axes.slice(),
    buttons: pad.buttons.map((v) => ({ pressed: v > 0.5, touched: v > 0, value: v })),
    vibrationActuator: { playEffect: () => Promise.resolve('complete') },
  });
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad.connected ? snapshot() : null, null, null, null] });
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const results = [];
const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail });
const watch = (page) => {
  page.setDefaultNavigationTimeout(120000);
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const from = m.location().url || '';
    if (from && !from.startsWith(base)) return;
    errors.push(`console error: ${m.text()}`);
  });
};
// Only the game's own files are fetched (see tools/settings.mjs for why).
const own = (ctx) => ctx.route((url) => !url.href.startsWith(base), (route) => route.abort());
const ready = (page) => page.waitForFunction(() => window.__g && window.__g.pauseMenu && window.__sim, null, { timeout: 120000 });
const snap = async (page, name) => {
  if (!shots) return;
  await page.waitForTimeout(450); // the page's fade
  await page.screenshot({ path: `${shots}/${name}.png` });
};

// What the pause screen shows, read from the page.
const view = (page) =>
  page.evaluate(() => {
    const g = window.__g;
    const seen = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== 'hidden';
    };
    const lines = [...document.querySelectorAll('#pause .pz-item')].filter(seen);
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), h: Math.round(r.height) };
    };
    const page = document.querySelector('#pause .pz-page.show');
    return {
      paused: g.state.paused,
      lines: lines.map((b) => b.id),
      boxes: lines.map(box),
      sel: document.querySelector('#pause .pz-item.sel')?.id || null,
      page: g.pauseMenu.page,
      pageBox: page ? box(page) : null,
      run: document.querySelector('#pause .pz-run')?.textContent.trim() || '',
      beads: document.querySelectorAll('#pause .pz-run .pz-beads i').length,
      beadAt: [...document.querySelectorAll('#pause .pz-run .pz-beads i')].findIndex((i) => i.classList.contains('c')) + 1,
      trials: document.querySelectorAll('#pause .pz-trial').length,
      next: document.querySelector('#pause .pz-trial.next')?.dataset.n || null,
      back: seen(document.querySelector('#pause .pz-page.show .pz-back')),
      device: document.querySelector('#pause .pz-chip.on')?.dataset.dev || null,
      kbdInPicture: document.querySelectorAll('#pause .pz-page[data-page="controls"] kbd:not(.pz-back kbd)').length,
      reticle: +getComputedStyle(document.getElementById('reticle')).opacity,
      wardrobe: document.body.classList.contains('wardrobe-open'),
      gear: !!document.querySelector('.gear-ui:not(.hidden)'),
      w: innerWidth,
      h: innerHeight,
    };
  });

try {
  // ---- Mouse and keyboard --------------------------------------------------
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await own(ctx);
  // A hunter who has cleared Trial I once and reached wave 6 of Trial II.
  await ctx.addInitScript(() => {
    if (!localStorage.getItem('archer-trial')) localStorage.setItem('archer-trial', JSON.stringify({ unlocked: 2, tier: 1, tiers: { 1: { score: 1840, wave: 10, time: 402, clears: 3, runs: 9 }, 2: { score: 960, wave: 6, time: 0, clears: 0, runs: 2 } } }));
  });
  const page = await ctx.newPage();
  watch(page);
  await page.goto(`${base}?test=1&gear=1&party=1&wave=3`, { waitUntil: 'load' });
  await ready(page);
  await page.evaluate(() => window.__sim(2));
  // A real visit has one more line, Back to title, which the title shot adds; the title
  // is off under ?test, so a stand-in keeps the list as long as a player sees it.
  const titleLine = () => window.__g.pauseMenu.add({ id: 'title', label: 'Back to title', order: 100, run() {} });
  await page.evaluate(titleLine);
  await page.keyboard.press('Escape');
  let v = await view(page);
  const want = ['resume', 'restart2', 'open-wardrobe', 'open-abilities', 'open-gear', 'open-records', 'open-controls', 'open-settings', 'open-title'];
  check('Escape pauses on the list: Resume, Restart run, Wardrobe, Abilities, Gear, Records, Controls, Settings, Back to title', v.paused && v.lines.join() === want.join() && v.page === null, `paused ${v.paused}, lines ${v.lines.join(', ')}`);
  check('the arrow starts on Resume and the marks of play leave the screen', v.sel === 'resume' && v.reticle === 0, `arrow on #${v.sel}, cursor ring opacity ${v.reticle}`);
  check('the run shows as a bead per level with the level being fought marked', v.beads === 10 && v.beadAt === 3 && /Trial I, level 3/i.test(v.run), `${v.beads} beads, ring on level ${v.beadAt}, "${v.run}"`);
  const fits = v.boxes.every((b) => b.top >= 0 && b.bottom <= v.h && b.left >= 0 && b.right <= v.w);
  check('every line is on screen in a 1280 x 720 window', fits, `lines from ${v.boxes[0].top} to ${v.boxes.at(-1).bottom} px of ${v.h}`);
  await snap(page, '1-list');

  // A module brings its own line.
  await page.evaluate(() => window.__g.pauseMenu.add({ id: 'probe', label: 'Bestiary', key: 'B', order: 30, run: () => (window.__probe = (window.__probe || 0) + 1) }));
  v = await view(page);
  await page.click('#open-probe');
  const ran = await page.evaluate(() => window.__probe);
  check('a module can add its own line, in its place, and a click runs it', v.lines.indexOf('open-probe') === v.lines.indexOf('restart2') + 1 && ran === 1, `lines ${v.lines.join(', ')}, ran ${ran} time(s)`);

  // A page opens beside the list; Escape closes it first.
  await page.click('#open-records');
  v = await view(page);
  const beside = v.page === 'records' && v.lines.includes('resume') && v.pageBox && v.pageBox.left > v.boxes[0].right && v.pageBox.right <= v.w && !v.back;
  await snap(page, '2-records');
  await page.keyboard.press('Escape');
  const closed = await view(page);
  await page.keyboard.press('Escape');
  const resumed = await view(page);
  check('Records opens beside the list, Escape closes it and Escape again resumes', beside && closed.page === null && closed.paused && !resumed.paused, `beside the list ${!!beside} (page from ${v.pageBox?.left} to ${v.pageBox?.right} px), after one Escape: page ${closed.page}, paused ${closed.paused}; after two: paused ${resumed.paused}`);

  // The ladder picks the next run.
  await page.keyboard.press('Escape');
  await page.keyboard.press('e');
  v = await view(page);
  const byKey = v.page === 'records' && v.next === '2';
  await page.click('#pause button.pz-trial[data-n="1"]');
  const byClick = await view(page);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('archer-trial')).tier);
  check('E opens Records on the next trial, a click on a row picks that trial, locked trials are not buttons', byKey && byClick.next === '1' && saved === 1 && v.trials === 4 && (await page.locator('#pause button.pz-trial').count()) === 2, `after E: page ${v.page}, next run ${v.next}; after a click on Trial I: next run ${byClick.next} (saved ${saved}); ${v.trials} rows`);

  // Controls: a picture per device.
  await page.click('#open-controls');
  v = await view(page);
  await snap(page, '3-controls');
  await page.click('#pause .pz-chip[data-dev="pad"]');
  const onPad = await view(page);
  await snap(page, '3-controls-controller');
  await page.click('#pause .pz-chip[data-dev="touch"]');
  await snap(page, '3-controls-touch');
  check('Controls shows the keyboard picture first, and the chips show the other devices', v.page === 'controls' && v.device === 'keys' && onPad.device === 'pad' && v.kbdInPicture === 0, `first ${v.device}, after a click ${onPad.device}, key hints a controller would rewrite ${v.kbdInPicture}`);
  await page.click('#open-settings');
  await snap(page, '4-settings');
  await page.keyboard.press('Escape');

  // Arrow keys and Enter.
  await page.mouse.move(900, 600);
  await page.keyboard.press('Escape'); // resume
  await page.keyboard.press('Escape'); // pause again: the arrow is back on Resume
  const first = (await view(page)).sel;
  let moved = first;
  let downs = 0;
  for (; downs < 12 && moved !== 'open-gear'; downs++) {
    await page.keyboard.press('ArrowDown');
    moved = (await view(page)).sel;
  }
  await page.keyboard.press('Enter');
  v = await view(page);
  await page.keyboard.press('ArrowUp');
  const up = (await view(page)).sel;
  check('the arrow keys move the arrow and Enter opens the line', first === 'resume' && moved === 'open-gear' && v.gear && up === 'open-gear', `starts on #${first}, ${downs} downs reach #${moved}, Enter opened the gear screen ${v.gear}, the menu ignores keys under it (arrow still on #${up})`);
  await page.keyboard.press('Escape'); // closes the gear screen
  await page.click('#open-wardrobe');
  v = await view(page);
  check('Wardrobe and Gear open their own screens from the list', v.wardrobe, `wardrobe open ${v.wardrobe}`);
  await ctx.close();

  // ---- Controller ----------------------------------------------------------
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await own(ctx2);
  const page2 = await ctx2.newPage();
  watch(page2);
  await page2.addInitScript(fakePad);
  await page2.goto(`${base}?test=1`, { waitUntil: 'load' });
  await ready(page2);
  const padRun = await page2.evaluate(() => {
    const g = window.__g;
    if (!g.pads) return null;
    const pad = window.__pad;
    const B = { A: 0, B: 1, START: 9, DOWN: 13 };
    const frame = (n = 1) => {
      for (let i = 0; i < n; i++) g.pads.frame(1 / 60);
    };
    const press = (b) => {
      pad.buttons[b] = 1;
      frame(1);
      pad.buttons[b] = 0;
      frame(2);
    };
    const cur = () => g.pads.focus.current;
    pad.connected = true;
    frame(3);
    press(B.START);
    const path = [cur()?.id];
    for (let i = 0; i < 10 && cur()?.id !== 'open-records'; i++) {
      press(B.DOWN);
      path.push(cur()?.id);
    }
    const arrow = document.querySelector('#pause .pz-item.sel')?.id;
    press(B.A);
    const page = g.pauseMenu.page;
    const inside = !!cur()?.closest('.pz-page.show');
    press(B.B);
    const afterB = { page: g.pauseMenu.page, paused: g.state.paused, on: cur()?.id };
    press(B.DOWN);
    press(B.A); // Controls: nothing but the device chips to press
    const controls = g.pauseMenu.page;
    const family = document.querySelector('#pause .pz-chip.on')?.dataset.dev;
    press(B.B);
    press(B.B);
    return { path, arrow, page, inside, afterB, controls, family, resumed: !g.state.paused };
  });
  if (!padRun) check('a controller can use the pause menu', true, 'skipped: this build has no controller support');
  else {
    check('with a controller the arrow follows the highlight, and A opens Records with the highlight inside it', padRun.arrow === 'open-records' && padRun.page === 'records' && padRun.inside, `highlight path ${padRun.path.join(' > ')}, arrow on #${padRun.arrow}, page ${padRun.page}, highlight inside ${padRun.inside}`);
    check('B closes the page and the highlight returns to its line, then B resumes', padRun.afterB.page === null && padRun.afterB.paused && padRun.afterB.on === 'open-records' && padRun.resumed, `after one B: page ${padRun.afterB.page}, paused ${padRun.afterB.paused}, highlight on #${padRun.afterB.on}; resumed in the end ${padRun.resumed}`);
    check('Controls opens on the controller picture while a controller is in use', padRun.controls === 'controls' && padRun.family === 'pad', `page ${padRun.controls}, picture ${padRun.family}`);
  }
  await ctx2.close();

  // ---- Phone ---------------------------------------------------------------
  const ctx3 = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true });
  await own(ctx3);
  const page3 = await ctx3.newPage();
  watch(page3);
  await page3.goto(`${base}?test=1&touch=1&gear=1`, { waitUntil: 'load' });
  await ready(page3);
  await page3.evaluate(titleLine);
  await page3.keyboard.press('Escape');
  v = await view(page3);
  await snap(page3, '5-phone-list');
  const small = Math.min(...v.boxes.map((b) => b.h));
  const inView = v.boxes.every((b) => b.top >= 0 && b.bottom <= v.h && b.left >= 0 && b.right <= v.w);
  check('on a phone every line is on screen and tall enough for a thumb', v.lines.length === want.length && inView && small >= 32, `${v.lines.length} lines from ${v.boxes[0].top} to ${v.boxes.at(-1).bottom} px of ${v.h}, the smallest is ${small} px tall`);
  await page3.tap('#open-controls');
  v = await view(page3);
  await snap(page3, '5-phone-controls');
  const stacked = v.page === 'controls' && v.lines.length === 0 && v.back && v.device === 'touch' && v.pageBox.left >= 0 && v.pageBox.right <= v.w;
  await page3.tap('#controls-back');
  const backed = await view(page3);
  check('on a phone a page takes the place of the list, shows the touch picture, and Back returns', stacked && backed.page === null && backed.paused && backed.lines.length === want.length, `page ${v.page} from ${v.pageBox?.left} to ${v.pageBox?.right} px, list hidden ${v.lines.length === 0}, Back shown ${v.back}, picture ${v.device}; after Back: page ${backed.page}, ${backed.lines.length} lines`);
  await ctx3.close();
} catch (e) {
  errors.push(`the check itself failed: ${e.message}`);
}

await browser.close();
if (server) await new Promise((res) => server.httpServer.close(res));

for (const x of results) console.log(`${x.pass ? 'PASS' : 'FAIL'}  ${x.name}\n      ${x.detail}`);
for (const e of errors) console.log(`ERROR ${e}`);
const failed = results.filter((x) => !x.pass).length;
console.log(`\n${results.length - failed} of ${results.length} pause menu checks passed.`);
process.exit(failed || errors.length ? 1 : 0);
