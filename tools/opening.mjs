// Opening check: the title shot is the door to the whole game, and the other checks
// skip it (?test=1 goes straight to the glade). This one boots the built game with the
// title forced on and FAILS (exit 1) when a player could not get from the title into
// wave 1.
//
//   npm run opening                    build, serve dist/ and check it
//   node tools/opening.mjs [baseUrl]   check a server that is already running
//
// What it checks: the title shows and the veil lifts, the run waits behind the title,
// Enter begins without leaking into the game (the warm-up is not skipped by the same
// key press), health arrives before the trial plaque, the plaque arrives with wave 1,
// the camera lands back on the play view, every shader is built behind the veil and none
// between the title and the first creature, a restart does not replay the title, the
// ending shot (camera in on the fallen hunter, creatures off the body, the end card a
// moment later, a restart hands the camera back), the way back to the title from the
// end card, and nothing throws. It says nothing about how the title looks. It takes about half a
// minute (software rendering runs at about 3 frames per second), so it is run by hand
// before a push that touches the opening; tools/launch.mjs is the gate for "a new
// player reaches wave 1".
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

let [base] = process.argv.slice(2);
let server = null;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4174, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}
const started = Date.now();
const fails = [];
const errors = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${msg}`);
  if (!ok) fails.push(msg);
};

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
// A small viewport keeps software rendering fast.
const page = await browser.newPage({ viewport: { width: 480, height: 300 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
page.on('requestfailed', (r) => r.url().startsWith(base) && errors.push(`request failed: ${r.url()}`));

const hidden = (sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  return !el || +getComputedStyle(el).opacity < 0.01 || getComputedStyle(el).visibility === 'hidden';
}, sel);
const until = async (fn, arg, ms = 30000) => {
  try {
    await page.waitForFunction(fn, arg, { timeout: ms });
    return true;
  } catch {
    return false;
  }
};

try {
  await page.goto(`${base}?test=1&title=1&warmup=1&party=1`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.__g, null, { timeout: 60000 });

  // 1. The title is up, the veil lifts, the interface waits.
  check(await until(() => document.body.classList.contains('title') && !!document.getElementById('title')), 'the title shows');
  check(await until(() => !document.getElementById('veil') || +getComputedStyle(document.getElementById('veil')).opacity < 0.05), 'the veil lifts from black');
  check((await hidden('.hud-bc')) && (await hidden('.hud-tl')) && (await hidden('.hud-tr')) && (await hidden('#reticle')), 'no HUD on the title');
  check((await hidden('#warmup')) && (await hidden('#hint')), 'the warm-up panel and hint chip wait behind the title');
  check(await page.evaluate(() => !!document.querySelector('.party-ui') && getComputedStyle(document.querySelector('.party-ui')).visibility === 'hidden'), 'the party frames wait behind the title');
  // Every shader is built behind the veil (src/prewarm.js), none on the frames after it.
  const warm = await page.evaluate(() => ({ ...(window.__warm || {}), guests: 0, now: window.__renderer.info.programs.length }));
  check(warm.programs > 0 && warm.now === warm.programs, `the warm-up frame built every shader behind the veil (${warm.programs} shaders, ${Math.round(warm.ms)} ms here)`);
  const before = await page.evaluate(() => ({ wave: window.__g.state.wave, phaseT: window.__g.state.phaseT, zoom: window.__g.camera.zoom }));
  await page.waitForTimeout(700);
  const after = await page.evaluate(() => ({ wave: window.__g.state.wave, phaseT: window.__g.state.phaseT, zoom: window.__g.camera.zoom, time: window.__g.state.time }));
  check(after.wave === 0 && after.phaseT === before.phaseT, 'the run waits behind the title');
  check(after.zoom > 1.05 && after.time > 0, `the glade is live behind the title (camera zoom ${after.zoom.toFixed(2)}, clock ${after.time.toFixed(2)} s)`);

  // 2. Enter begins, and only begins: the same key press must not skip the warm-up.
  await page.keyboard.press('Enter');
  check(await until(() => !document.body.classList.contains('title'), null, 5000), 'Enter begins the run');
  check(await page.evaluate(() => window.__g.flow.holding), 'the key that begins does not skip the warm-up');
  check((await hidden('#warmup')) || !(await hidden('.hud-bc')), 'the warm-up panel does not arrive before the health bar');

  // 3. Health first, while the trial plaque still waits.
  check(await until(() => !document.body.classList.contains('hud-wait-vitals')), 'health and abilities arrive after the camera settles');
  check(await page.evaluate(() => document.body.classList.contains('hud-wait-trial')), 'the trial plaque waits for wave 1');
  check(await until(() => +getComputedStyle(document.getElementById('warmup')).opacity > 0.99, null, 10000), 'the warm-up panel shows once health is in');
  check(await until(() => window.__g.camera.zoom === 1), 'the camera lands on the play view');

  // 4. Wave 1 brings the plaque, map and stats.
  await page.keyboard.press('Enter'); // skip the warm-up
  check(await until(() => window.__g.state.wave >= 1), 'wave 1 starts');
  check(await until(() => !document.body.classList.contains('hud-wait-trial'), null, 5000), 'the trial plaque arrives with wave 1');
  // The first creature walks in without a new shader: nothing was left to build mid-play.
  check(await until(() => window.__g.enemies.length > 0), 'the first creature of wave 1 arrives');
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
  const built = await page.evaluate(() => window.__renderer.info.programs.length);
  check(built === warm.programs, `no shader is built between the title and the first creature (${built - warm.programs} new)`);
  // Sections come and go with HUD redesigns: check the ones this build has.
  const full = (sels) => sels.every((s) => !document.querySelector(s) || +getComputedStyle(document.querySelector(s)).opacity > 0.99);
  check(await until(full, ['.hud-tl', '.hud-tr', '.hud-bc'], 10000), 'the staged HUD sections are fully shown in play');

  // 5. A restart is instant: no title, no staging.
  await page.keyboard.press('Escape');
  await page.keyboard.press('r');
  const again = await page.evaluate(() => ({ title: document.body.classList.contains('title'), wait: /hud-wait/.test(document.body.className), over: window.__g.state.over, paused: !!window.__g.state.paused }));
  check(!again.title && !again.wait && !again.over && !again.paused, 'a restart does not replay the title');

  // 6. The ending shot: the run ends, the camera moves in on the fallen hunter, the
  // creatures keep off the body and the end card waits a moment.
  const cardUp = () => !document.getElementById('gameover').classList.contains('hidden');
  await page.evaluate(() => {
    const g = window.__g;
    g.spawn('small', g.player.pos.x + 0.2, g.player.pos.z); // right on the hunter
    g.party.wipe();
  });
  const first = await page.evaluate(() => ({ over: window.__g.state.over, card: !document.getElementById('gameover').classList.contains('hidden') }));
  check(first.over && !first.card, 'the end card waits while the ending shot begins');
  check(await until(() => document.body.classList.contains('ending') && window.__g.camera.zoom > 1.05, null, 10000), 'the camera moves in on the fallen hunter');
  check(await until(cardUp, null, 10000), 'the end card arrives');
  const ring = () => {
    const g = window.__g;
    const p = g.player.pos;
    return g.enemies.every((e) => Math.hypot(e.pos.x - p.x, e.pos.z - p.z) >= g.OPENING.endRing);
  };
  check(await until(ring, null, 10000), 'creatures keep off the fallen hunter');
  // A restart from the ending is instant and hands the play camera back.
  await page.keyboard.press('r');
  check(await until(() => !window.__g.state.over && window.__g.camera.zoom === 1 && !document.body.classList.contains('ending'), null, 5000), 'a restart from the ending hands the play camera back');

  // 7. Back to the title from the end card: black, a fresh run, the title again, and
  // it begins as on a first visit.
  await page.evaluate(() => window.__g.party.wipe());
  check(await until(cardUp, null, 10000), 'the end card arrives after a second fall');
  await page.evaluate(() => document.querySelector('#gameover .to-title').click());
  check(await until(() => document.body.classList.contains('title') && document.body.classList.contains('title-in') && !!document.getElementById('title')?.isConnected), 'the end card goes back to the title');
  const back = await page.evaluate(() => ({ over: window.__g.state.over, paused: !!window.__g.state.paused, wave: window.__g.state.wave, wait: document.body.classList.contains('hud-wait-vitals') }));
  check(!back.over && !back.paused && back.wave === 0 && back.wait, 'a fresh run waits behind the second title');
  check(await page.evaluate(() => getComputedStyle(document.querySelector('.party-ui')).visibility === 'hidden'), 'the party frames wait behind the second title');
  check(await until(() => !document.getElementById('veil') || +getComputedStyle(document.getElementById('veil')).opacity < 0.05), 'the cut to black lifts again');
  await page.keyboard.press('Enter');
  check(await until(() => !document.body.classList.contains('title'), null, 5000), 'Enter begins from the second title');
  check(await until(() => window.__g.camera.zoom === 1 && !document.body.classList.contains('hud-wait-vitals')), 'the second run lands on the play view with its health bar');

  // 8. Back to the title from the pause menu: its last line, mid-run, with nobody down.
  await page.keyboard.press('Escape');
  check(await until(() => !!window.__g.state.paused && document.getElementById('open-title')?.offsetParent != null, null, 5000), 'the pause menu holds a Back to title line');
  await page.evaluate(() => document.getElementById('open-title').click());
  check(await until(() => document.body.classList.contains('title') && document.body.classList.contains('title-in') && !!document.getElementById('title')?.isConnected), 'the pause menu goes back to the title');
  const third = await page.evaluate(() => ({ over: window.__g.state.over, paused: !!window.__g.state.paused, wave: window.__g.state.wave, menu: !document.getElementById('pause').classList.contains('hidden'), ending: document.body.classList.contains('ending') }));
  check(!third.over && !third.paused && third.wave === 0 && !third.menu && !third.ending, `the pause menu is gone and a fresh run waits behind the third title (${JSON.stringify(third)})`);
  check(await until(() => !document.getElementById('veil') || +getComputedStyle(document.getElementById('veil')).opacity < 0.05), 'the cut to black lifts a third time');
  await page.keyboard.press('Enter');
  check(await until(() => !document.body.classList.contains('title'), null, 5000), 'Enter begins from the third title');
  check(await until(() => window.__g.camera.zoom === 1 && !document.body.classList.contains('hud-wait-vitals')), 'the third run lands on the play view with its health bar');
  const late = await page.evaluate(() => window.__renderer.info.programs.length);
  check(late === warm.programs, `the ending, the pause menu and the later titles build no new shader (${late - warm.programs} new)`);
} catch (e) {
  fails.push(`check crashed: ${e.message}`);
}
for (const e of errors) check(false, e);

await browser.close();
await server?.close();
console.log(`\nOpening check ${fails.length ? 'FAILED' : 'passed'} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
process.exit(fails.length ? 1 : 0);
