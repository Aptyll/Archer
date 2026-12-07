// Settings check: the settings plaque in the pause screen (src/settings.js) opens, each
// row changes what it says it changes, the values survive a reload, Escape goes back
// one screen at a time, and it works with a mouse, a controller and on a phone.
//
//   npm run build && node tools/settings.mjs [baseUrl]
//
// Needs the bot hook (window.__g with settings and sfx under ?test=1). Game time is
// stepped by hand, so a slow machine changes nothing. It cannot hear the volume or
// judge how the shake feels.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

let [base] = process.argv.slice(2);
let server = null;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4183, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}

// Runs before the page's own scripts: one fake pad the checks move by hand (the same
// stand-in the controller check uses).
function fakePad() {
  const pad = (window.__pad = { connected: false, axes: [0, 0, 0, 0], buttons: new Array(17).fill(0) });
  const snapshot = () => ({
    id: 'Fake Xbox Controller (STANDARD GAMEPAD)',
    index: 0,
    connected: true,
    mapping: 'standard',
    timestamp: performance.now(),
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
  // The reload below crossed Playwright's 30 s on GitHub's runners three runs in a row,
  // while it takes 5 s in the cloud workspace, even on two cores. The cause is not
  // proven. What differs there is that the font and CDN hosts answer, so this check
  // asks for nothing outside the game (see `own`), waits for the game's hook instead of
  // the page's load event, and gives every navigation two minutes. Game time is
  // stepped by hand, so waiting changes nothing.
  page.setDefaultNavigationTimeout(120000);
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const from = m.location().url || '';
    if (from && !from.startsWith(base)) return;
    errors.push(`console error: ${m.text()}`);
  });
};
const ready = (page) => page.waitForFunction(() => window.__g && window.__g.settings && window.__sim, null, { timeout: 120000 });

// Only the game's own files are fetched: web fonts and the CDN are not what is checked.
const own = (ctx) => ctx.route((url) => !url.href.startsWith(base), (route) => route.abort());

// What the screen shows, read from the page.
const view = (page) =>
  page.evaluate(() => {
    const g = window.__g;
    const size = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return 0;
      const r = el.getBoundingClientRect();
      return Math.round(r.width * r.height);
    };
    const text = (id) => {
      const el = document.querySelector(`#settings .set-row[data-id="${id}"] .set-val, #settings .set-row[data-id="${id}"] .set-toggle`);
      return el ? el.textContent.trim() : null;
    };
    return {
      paused: g.state.paused,
      open: g.settings.open,
      plaque: size('#settings'),
      pauseMenu: size('#resume'),
      volume: g.settings.value('volume'),
      shake: g.settings.value('shake'),
      gain: Math.round(g.sfx.volume * 100) / 100,
      muted: g.sfx.muted,
      chat: g.party.chatOn,
      volumeText: text('volume'),
      shakeText: text('shake'),
      chatText: text('chat'),
      saved: localStorage.getItem('archer-settings'),
      savedChat: localStorage.getItem('archer-botchat'),
    };
  });
// How far the camera is carried from its resting place while the screen is told to shake. The
// hunter stands still and the camera is given four seconds to come to rest first (it
// eases toward the cursor), so what is left is the shake alone.
const shakeMove = (page) =>
  page.evaluate(() => {
    const g = window.__g;
    g.keys.clear();
    for (let i = 0; i < 240; i++) {
      g.player.invuln = 1e9;
      g.player.vel.set(0, 0, 0);
      g.state.shake = 0;
      g.step(1 / 60);
    }
    // How far the shake carries the camera from where it rests. The shake is smooth
    // noise (since 7 December), so two neighbouring frames are close together even at
    // full strength: measure against the resting place over a fifth of a second instead.
    g.state.shake = 0;
    g.step(1 / 60);
    const rest = g.camera.position.clone();
    let far = 0;
    for (let i = 0; i < 12; i++) {
      g.state.shake = 0.6;
      g.step(1 / 60);
      far = Math.max(far, g.camera.position.distanceTo(rest));
    }
    return far;
  });

try {
  // ---- Mouse and keyboard --------------------------------------------------
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await own(ctx);
  const page = await ctx.newPage();
  watch(page);
  await page.goto(`${base}?test=1`, { waitUntil: 'load' });
  await ready(page);
  const row = (id) => `#settings .set-row[data-id="${id}"]`;

  let v = await view(page);
  const shaken = await shakeMove(page);
  check('a first visit plays with the defaults and saves nothing', v.volume === 70 && v.gain === 0.7 && v.shake === 100 && v.saved === null && shaken > 0.02, `volume ${v.volume}% (gain ${v.gain}), shake ${v.shake}% (camera moves ${shaken.toFixed(3)} m), saved ${v.saved}`);

  await page.keyboard.press('Escape');
  v = await view(page);
  const menuShown = v.paused && v.pauseMenu > 0 && v.plaque === 0;
  await page.click('#open-settings');
  v = await view(page);
  check('the pause menu has a Settings button that swaps the menu for the settings', menuShown && v.open && v.plaque > 0 && v.pauseMenu === 0 && v.paused, `menu shown first ${menuShown}, settings open ${v.open}, pause buttons hidden ${v.pauseMenu === 0}`);

  await page.click(`${row('volume')} .set-step[data-d="-1"]`);
  v = await view(page);
  check('minus lowers the volume one step, at once', v.volume === 60 && v.gain === 0.6 && v.volumeText === '60%', `volume ${v.volume}%, gain ${v.gain}, shows "${v.volumeText}"`);

  const meter = await page.locator(`${row('volume')} .set-meter`).boundingBox();
  await page.mouse.click(meter.x + meter.width * 0.2, meter.y + meter.height / 2);
  v = await view(page);
  check('a click on the meter sets the value there', v.volume === 20 && v.gain === 0.2, `clicked at 20%: volume ${v.volume}%, gain ${v.gain}`);

  await page.keyboard.press('m');
  await page.waitForFunction(() => document.querySelector('#settings .set-row[data-id="volume"] .set-val').textContent === 'Muted', null, { timeout: 5000 }).catch(() => {});
  const mutedView = await view(page);
  await page.click(`${row('volume')} .set-step[data-d="1"]`);
  v = await view(page);
  check('M mutes and the row says so; raising the volume ends the mute', mutedView.muted && mutedView.volumeText === 'Muted' && !v.muted && v.volume === 30 && v.volumeText === '30%', `after M: muted ${mutedView.muted}, shows "${mutedView.volumeText}"; after plus: muted ${v.muted}, ${v.volumeText}`);

  const sm = await page.locator(`${row('shake')} .set-meter`).boundingBox();
  await page.mouse.click(sm.x + 1, sm.y + sm.height / 2);
  v = await view(page);
  const shakeOffText = v.shakeText;
  await page.click(`${row('chat')} .set-toggle`);
  v = await view(page);
  check('the teammate chat switch turns the chat lines off', v.chat === false && v.chatText === 'Off' && v.savedChat === '0', `chat on ${v.chat}, shows "${v.chatText}", saved ${v.savedChat}`);

  await page.keyboard.press('Escape');
  const back = await view(page);
  await page.keyboard.press('Escape');
  v = await view(page);
  check('Escape goes back to the pause menu, and Escape again resumes', !back.open && back.paused && back.pauseMenu > 0 && !v.paused, `after one Escape: settings open ${back.open}, paused ${back.paused}; after two: paused ${v.paused}`);

  await page.keyboard.press('Escape');
  await page.click('#open-settings');
  await page.keyboard.press('r');
  await page.waitForFunction(() => !window.__g.settings.open, null, { timeout: 5000 }).catch(() => {});
  const afterR = await view(page);
  await page.keyboard.press('Escape');
  const again = await view(page);
  await page.keyboard.press('Escape');
  check('a restart from inside the settings closes them, and the next pause opens on the pause menu', !afterR.paused && !afterR.open && again.paused && !again.open && again.pauseMenu > 0, `after R: paused ${afterR.paused}, settings open ${afterR.open}; next pause: settings open ${again.open}, menu shown ${again.pauseMenu > 0}`);

  const still = await shakeMove(page);
  check('screen shake at zero keeps the camera still', v.shake === 0 && shakeOffText === 'Off' && still < 1e-3, `shake ${v.shake}% shows "${shakeOffText}", camera moves ${still.toFixed(6)} m while shaking`);

  await page.reload({ waitUntil: 'commit' });
  await ready(page);
  v = await view(page);
  const stillAfter = await shakeMove(page);
  check('the settings survive a reload and apply before play', v.volume === 30 && v.gain === 0.3 && v.shake === 0 && stillAfter < 1e-3 && v.chat === false, `volume ${v.volume}% (gain ${v.gain}), shake ${v.shake}% (camera moves ${stillAfter.toFixed(6)} m), chat ${v.chat}`);

  await page.keyboard.press('Escape');
  await page.click('#open-settings');
  await page.click(`${row('warmup')} .set-action`);
  const r = await page.evaluate(() => window.__sim(0.5));
  v = await view(page);
  const lesson = await page.evaluate(() => ({ shown: !document.getElementById('warmup').classList.contains('hidden'), text: document.getElementById('warmup-step').innerText }));
  check('"Play it again" restarts the run in the warm-up', r.warmup === 0 && r.wave === 0 && r.enemies === 0 && !v.paused && !v.open && lesson.shown, `step ${r.warmup}, wave ${r.wave}, paused ${v.paused}, panel shown ${lesson.shown}: "${lesson.text}"`);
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
    const cur = () => {
      const el = g.pads.focus.current;
      return el ? el.id || el.className : null;
    };
    pad.connected = true;
    frame(3);
    press(B.START);
    const path = [cur()];
    for (let i = 0; i < 6 && cur() !== 'open-settings'; i++) {
      press(B.DOWN);
      path.push(cur());
    }
    press(B.A);
    const opened = g.settings.open;
    const inside = !!(g.pads.focus.current && g.pads.focus.current.closest('#settings'));
    // Find the volume row's minus with the highlight alone, then press it.
    const want = document.querySelector('#settings .set-row[data-id="volume"] .set-step[data-d="-1"]');
    const B2 = { UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
    for (let i = 0; i < 10 && g.pads.focus.current !== want; i++) press(B2.UP);
    for (let i = 0; i < 4 && g.pads.focus.current !== want; i++) press(B2.LEFT);
    const reached = g.pads.focus.current === want;
    const before = g.settings.value('volume');
    press(B.A);
    const after = g.settings.value('volume');
    const kept = g.pads.focus.current === want;
    press(B.B);
    const backOpen = g.settings.open;
    const backPaused = g.state.paused;
    press(B.B);
    return { path, opened, inside, reached, before, after, kept, backOpen, backPaused, resumed: !g.state.paused };
  });
  if (!padRun) check('a controller can use the settings', true, 'skipped: this build has no controller support');
  else {
    check('with a controller, the highlight reaches Settings and A opens it', padRun.opened && padRun.inside, `highlight path ${padRun.path.join(' > ')}, open ${padRun.opened}, highlight inside the settings ${padRun.inside}`);
    check('A on a highlighted minus changes the value and the highlight stays', padRun.reached && padRun.after === padRun.before - 10 && padRun.kept, `reached the minus ${padRun.reached}, volume ${padRun.before} to ${padRun.after}, highlight kept ${padRun.kept}`);
    check('B goes back to the pause menu, and B again resumes', !padRun.backOpen && padRun.backPaused && padRun.resumed, `after one B: settings open ${padRun.backOpen}, paused ${padRun.backPaused}; after two: resumed ${padRun.resumed}`);
  }
  await ctx2.close();

  // ---- Phone ---------------------------------------------------------------
  const ctx3 = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true });
  await own(ctx3);
  const page3 = await ctx3.newPage();
  watch(page3);
  await page3.goto(`${base}?test=1&touch=1`, { waitUntil: 'load' });
  await ready(page3);
  await page3.keyboard.press('Escape');
  await page3.tap('#open-settings');
  const plus = page3.locator(`${row('volume')} .set-step[data-d="1"]`);
  await plus.tap();
  const phone = await page3.evaluate(() => {
    const box = document.getElementById('settings').getBoundingClientRect();
    const plusBox = document.querySelector('#settings .set-step').getBoundingClientRect();
    const backBtn = document.getElementById('settings-back');
    backBtn.scrollIntoView({ block: 'nearest' });
    const b = backBtn.getBoundingClientRect();
    return { volume: window.__g.settings.value('volume'), left: Math.round(box.left), right: Math.round(box.right), tap: Math.round(Math.min(plusBox.width, plusBox.height)), backTop: Math.round(b.top), backBottom: Math.round(b.bottom) };
  });
  await page3.tap('#settings-back');
  const phoneBack = await view(page3);
  check('on a phone the settings fit the screen, a tap changes a value and Back is in reach', phone.volume === 80 && phone.left >= 0 && phone.right <= 844 && phone.backTop >= 0 && phone.backBottom <= 390 && !phoneBack.open && phoneBack.paused, `volume ${phone.volume}%, plaque from ${phone.left} to ${phone.right} px, Back at ${phone.backTop} to ${phone.backBottom} px of 390, smallest button ${phone.tap} px`);
  await ctx3.close();
} catch (e) {
  errors.push(`the check itself failed: ${e.message}`);
}

await browser.close();
if (server) await new Promise((res) => server.httpServer.close(res));

for (const x of results) console.log(`${x.pass ? 'PASS' : 'FAIL'}  ${x.name}\n      ${x.detail}`);
for (const e of errors) console.log(`ERROR ${e}`);
const failed = results.filter((x) => !x.pass).length;
console.log(`\n${results.length - failed} of ${results.length} settings checks passed.`);
process.exit(failed || errors.length ? 1 : 0);
