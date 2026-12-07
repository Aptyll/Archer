// Launch check: the page a real player opens works.
// Every other check loads the game with ?test=1, which skips whatever a first visit
// shows (title, warm-up). This one opens the plain address in a fresh browser with
// no saved data, behaves like a new player (click, Enter), and waits in real time
// until level 1 is announced on the HUD.
//
//   npm run build && node tools/launch.mjs [baseUrl]
//
// Fails (exit 1) on a page error, a console error, a failed same-origin request, a
// missing canvas, or when level 1 has not been announced within the time limit.
// It uses no test hook, so it also proves the game does not depend on one.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

let [base] = process.argv.slice(2);
let server = null;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4178, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}
const LIMIT_MS = +(process.env.LAUNCH_LIMIT_MS || 120000);

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 480, height: 300 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  // A font or other outside resource that fails to load is the network, not the game.
  const from = m.location().url || '';
  if (from && !from.startsWith(base)) return;
  errors.push(`console error: ${m.text()}`);
});
page.on('requestfailed', (r) => {
  if (r.url().startsWith(base)) errors.push(`request failed: ${r.url()}`);
});
page.on('response', (r) => {
  if (r.url().startsWith(base) && r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`);
});

const t0 = Date.now();
await page.goto(base, { waitUntil: 'load' });
const hasCanvas = await page
  .waitForFunction(() => {
    const c = document.querySelector('canvas');
    return c && c.width > 0 && c.height > 0;
  }, null, { timeout: 30000 })
  .then(() => true, () => false);

// A new player: click the game, then press Enter now and then. Enter begins a title
// screen if there is one and skips the first-run warm-up.
const waveShown = () =>
  page.evaluate(() => {
    const hud = document.getElementById('hud');
    return /\b(Level|Wave)\s*1\b/i.test(hud ? hud.textContent : '');
  });
let started = false;
let hudText = '';
let ringFrames = [];
if (hasCanvas) {
  await page.mouse.click(240, 150);
  while (Date.now() - t0 < LIMIT_MS) {
    if (await waveShown()) {
      started = true;
      break;
    }
    await page.keyboard.press('Enter');
    await page.waitForTimeout(700);
  }
  // The draw ring at the cursor must stay on screen frame after frame once play begins.
  // On 7 December it was hidden on every other frame of a first run (state.paused was
  // unset, and classList.toggle with undefined flips), which read as a flashing crosshair.
  if (started) {
    await page.mouse.move(300, 120);
    ringFrames = await page.evaluate(
      () =>
        new Promise((done) => {
          const r = document.getElementById('reticle');
          const seen = [];
          const tick = () => {
            seen.push(!!r && getComputedStyle(r).display !== 'none');
            if (seen.length < 30) requestAnimationFrame(tick);
            else done(seen);
          };
          requestAnimationFrame(tick);
        }),
    );
  }
  hudText = await page.evaluate(() => (document.getElementById('hud')?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160));
}
const seconds = ((Date.now() - t0) / 1000).toFixed(1);
await browser.close();
if (server) await new Promise((res) => server.httpServer.close(res));

const fails = [];
if (!hasCanvas) fails.push('no canvas appeared within 30 seconds');
else if (!started) fails.push(`level 1 was not announced within ${LIMIT_MS / 1000} seconds of opening the page (HUD text: "${hudText}")`);
else {
  const hidden = ringFrames.filter((v) => !v).length;
  if (hidden) fails.push(`the draw ring at the cursor was hidden on ${hidden} of ${ringFrames.length} frames during play (it flickers)`);
}
fails.push(...errors.slice(0, 5));
if (fails.length) {
  console.error(`LAUNCH FAIL:\n  ${fails.join('\n  ')}`);
  process.exit(1);
}
console.log(`Launch check passed: a fresh visit reached level 1 in ${seconds} s with no errors.`);
