// Smoke check: boots the built game, lets a simple bot play, and FAILS (exit 1) when
// the game is broken. Runs on every pull request and before every deploy.
//
//   npm run smoke                              build, serve dist/ and check it
//   node tools/smoke.mjs [baseUrl] [simSeconds]  check a server that is already running
//
// What it catches: the page not loading, any uncaught error or console error, the
// simulation not advancing, a session where nothing can be killed, and a restart
// that does not bring the game back. The bot is a weak player on purpose: when it
// dies it restarts in place and keeps going.
//
// What it does NOT catch: a broken rule in a game that still runs. For example, with
// arrows dealing zero damage the bot still scores through slime bowling, so this
// check passes. Rules are the job of tools/mechanics.mjs, which runs beside it. It says nothing
// about feel or frame rate (cloud runs use software rendering).
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

let [base, simSeconds = '60'] = process.argv.slice(2);
const SIM = Number(simSeconds);
let server = null;
if (!base) {
  // No URL given: serve the production build from dist/ ourselves.
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4173, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}
const started = Date.now();
const fails = [];
const errors = [];

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
// A small viewport keeps software rendering fast; the simulation does not depend on it.
const page = await browser.newPage({ viewport: { width: 480, height: 300 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
// Only the game's own files count: a web font that fails to load is not a broken game.
page.on('requestfailed', (r) => r.url().startsWith(base) && errors.push(`request failed: ${r.url()}`));

let last = null;
let played = 0;
let maxWave = 0;
let total = 0;
let deaths = 0;
let restartBroken = false;
const kinds = new Set();
try {
  await page.goto(`${base}?test=1`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => typeof window.__sim === 'function', null, { timeout: 60000 });
  // The whole bot runs inside the page with synthetic input events, so the check takes
  // seconds instead of minutes: nothing waits on software-rendered frames.
  const run = await page.evaluate((SIM) => {
    const canvas = document.querySelector('#app canvas');
    const key = (type, k) => window.dispatchEvent(new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true }));
    const ptr = (target, type, x, y) => target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true }));
    let last = window.__sim(0);
    let played = 0;
    let maxWave = 0;
    let total = 0; // score summed over every run
    let deaths = 0;
    let restartBroken = false;
    const kinds = new Set();
    // Skip the first-run warm-up so the waves start at once.
    if (last.warmup >= 0) {
      key('keydown', 'enter');
      key('keyup', 'enter');
    }
    for (let i = 0; played < SIM; i++) {
      last = window.__sim(0);
      const [x, y, dist] = last.aim || [innerWidth / 2, innerHeight / 3, 99];
      // Back away from anything close, otherwise strafe in a slow circle. Aim at the
      // nearest enemy, draw and release, roll now and then.
      const held =
        dist < 4
          ? [x > innerWidth / 2 ? 'a' : 'd', y > innerHeight / 2 ? 'w' : 's']
          : [['w', 'd', 's', 'a'][Math.floor(i / 3) % 4]];
      held.forEach((k) => key('keydown', k));
      ptr(window, 'pointermove', x, y);
      ptr(canvas, 'pointerdown', x, y);
      const hold = 0.5 + (i % 3) * 0.3;
      last = window.__sim(hold);
      ptr(window, 'pointerup', x, y);
      if (i % 4 === 0) {
        key('keydown', ' ');
        key('keyup', ' ');
      }
      last = window.__sim(0.15);
      held.forEach((k) => key('keyup', k));
      played += hold + 0.15;
      maxWave = Math.max(maxWave, last.wave);
      last.kinds.forEach((t) => kinds.add(t));
      if (last.over) {
        // The bot is not a good player. Dying is fine: restart in place and keep going,
        // which also checks that restart works.
        total += last.score;
        deaths++;
        window.__sim(1);
        key('keydown', 'r');
        key('keyup', 'r');
        last = window.__sim(0.2);
        if (last.over || !(last.hp > 0)) {
          restartBroken = true;
          break;
        }
      }
    }
    if (!last.over) total += last.score;
    return { last, played, maxWave, kinds: [...kinds], total, deaths, restartBroken };
  }, SIM);
  ({ last, played, maxWave, total, deaths, restartBroken } = run);
  run.kinds.forEach((k) => kinds.add(k));
  // Let a few real frames render so shader or render-path errors surface too.
  await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res))));
} catch (e) {
  fails.push(`could not run the game: ${e.message.split('\n')[0]}`);
}
await browser.close();
if (server) await new Promise((res) => server.httpServer.close(res));

if (errors.length) fails.push(`${errors.length} error(s): ${errors.slice(0, 5).join(' | ')}`);
if (last) {
  if (!(maxWave >= 1)) fails.push('wave 1 never started');
  if (!(total > 0)) fails.push('the bot scored nothing in any run: arrows may not be hitting or enemies may not be spawning');
  if (restartBroken) fails.push('restart (R) after a death did not bring the game back');
  if (kinds.size === 0) fails.push('no enemy ever spawned');
}

const summary = {
  ok: fails.length === 0,
  simulatedSeconds: Math.round(played),
  wave: maxWave,
  score: total,
  deaths,
  hp: last?.hp ?? null,
  enemyKinds: [...kinds],
  wallSeconds: Math.round((Date.now() - started) / 1000),
};
console.log(JSON.stringify(summary));
if (fails.length) {
  for (const f of fails) console.error(`SMOKE FAIL: ${f}`);
  process.exit(1);
}
console.log('Smoke check passed.');
