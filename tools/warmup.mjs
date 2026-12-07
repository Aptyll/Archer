// Warm-up check: the first-run lesson can be finished, and it teaches what it says.
// The other checks skip the warm-up (?test=1 turns it off, the launch check presses
// Enter), so nothing else notices when a step can no longer be completed.
//
//   npm run build && node tools/warmup.mjs [baseUrl]
//
// It forces the warm-up with ?test=1&warmup=1 and plays the five steps through the real
// keyboard and mouse path: move, hit the straw target, a full draw, roll, then the
// guarded target, which only chips from the front and ends the lesson from behind.
// Time is simulated (window.__sim), so a slow machine changes nothing.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

let [base] = process.argv.slice(2);
let server = null;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4181, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const results = [];
const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail });

const open = async (extra = '', view = { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 }) => {
  const page = await browser.newPage(view);
  page.setDefaultNavigationTimeout(120000); // a load can cross Playwright's 30 s on a slow runner
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const from = m.location().url || '';
    if (from && !from.startsWith(base)) return;
    errors.push(`console error: ${m.text()}`);
  });
  await page.goto(`${base}?test=1&warmup=1${extra}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__g && window.__sim, null, { timeout: 60000 });
  return page;
};

try {
  const page = await open();
  const sim = (s) => page.evaluate((t) => window.__sim(t), s);
  const stepText = () => page.evaluate(() => document.getElementById('warmup-step').innerText);
  // Aim at the nearest target with the real mouse, hold for `hold` simulated seconds, let go.
  const fire = async (hold) => {
    const r = await sim(0);
    if (!r.aim) return sim(0.3);
    await page.mouse.move(r.aim[0], r.aim[1]);
    await page.mouse.down();
    await sim(hold);
    await page.mouse.up();
    return sim(0.8);
  };
  const target = () =>
    page.evaluate(() => {
      const g = window.__g;
      const t = g.enemies.find((e) => e.practice);
      if (!t) return null;
      const v = new g.THREE.Vector3(t.pos.x, 1, t.pos.z).project(g.camera);
      return { hp: t.hp, guard: !!t.opens, sx: v.x, sy: v.y, dist: Math.hypot(t.pos.x - g.player.pos.x, t.pos.z - g.player.pos.z) };
    });

  let r = await sim(1);
  check('the warm-up holds wave 1 on a first run', r.warmup === 0 && r.wave === 0 && r.enemies === 0, `step ${r.warmup}, wave ${r.wave}, creatures ${r.enemies}`);

  await page.keyboard.down('d');
  await sim(0.9);
  await page.keyboard.up('d');
  r = await sim(0.6);
  let t = await target();
  check('moving three metres brings the straw target', r.warmup === 1 && t && !t.guard, `step ${r.warmup}, target ${t ? 'present' : 'missing'}`);
  check('the target stands in clear view, not under the panel', t && t.sy > -0.3 && t.sy < 0.8 && Math.abs(t.sx) < 0.8, t ? `screen ${t.sx.toFixed(2)}, ${t.sy.toFixed(2)}, ${t.dist.toFixed(1)} m away` : 'no target');

  for (let i = 0; i < 4 && r.warmup < 3; i++) r = await fire(1.1);
  check('a full draw into the target clears the two shooting steps', r.warmup === 3, `step ${r.warmup}`);

  await page.keyboard.press('Space');
  r = await sim(0.8);
  t = await target();
  check('a roll brings the guarded target', r.warmup === 4 && t && t.guard, `step ${r.warmup}, guarded target ${t && t.guard ? 'present' : 'missing'}, "${await stepText()}"`);
  check('the guarded target stands in clear view', t && t.sy > -0.3 && t.sy < 0.8 && Math.abs(t.sx) < 0.8, t ? `screen ${t.sx.toFixed(2)}, ${t.sy.toFixed(2)}, ${t.dist.toFixed(1)} m away` : 'no target');

  // From the front: arrows only chip, and the lesson waits.
  const before = t ? t.hp : 0;
  let chipped = 0;
  for (let i = 0; i < 4 && !chipped; i++) {
    r = await fire(1.1);
    chipped = await page.evaluate(() => (window.__g.state.tally || {}).guardHit || 0);
  }
  t = await target();
  check('an arrow into its front only chips, and the step waits', chipped > 0 && r.warmup === 4 && t && t.hp >= 1 && before - t.hp <= chipped, `guarded hits ${chipped}, health ${before} to ${t ? t.hp : 'gone'}, step ${r.warmup}`);

  // From behind: stand five metres behind its back. Any arrow ends the lesson.
  await page.evaluate(() => {
    const g = window.__g;
    const e = g.enemies.find((x) => x.practice);
    g.player.pos.x = e.pos.x - Math.sin(e.yaw) * 5;
    g.player.pos.z = e.pos.z - Math.cos(e.yaw) * 5;
  });
  await sim(0.2);
  const ring = await page.evaluate(() => {
    const g = window.__g;
    const e = g.enemies.find((x) => x.practice);
    const dx = e.pos.x - g.player.pos.x;
    const dz = e.pos.z - g.player.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    return g.isOpen(e, (dx * Math.sin(e.yaw) + dz * Math.cos(e.yaw)) / d);
  });
  check('from behind it is open', ring === true, `open ${ring}`);
  for (let i = 0; i < 4 && r.warmup >= 0; i++) r = await fire(0.5);
  const saved = await page.evaluate(() => ({ taught: localStorage.getItem('archer-taught'), hints: localStorage.getItem('archer-hints'), tally: JSON.stringify(window.__g.state.tally || {}) }));
  check('an arrow from behind ends the warm-up', r.warmup === -1 && saved.taught === '1', `step ${r.warmup}, taught ${saved.taught}`);
  check('the lesson replaces the guard hint and leaves no hits behind', (saved.hints || '').includes('open') && saved.tally === '{}', `hints ${saved.hints}, tally ${saved.tally}`);

  r = await sim(5);
  check('wave 1 starts after the warm-up', r.wave === 1 && r.enemies > 0 && !r.kinds.includes('target'), `wave ${r.wave}, creatures ${r.kinds.join(', ')}`);
  await page.close();

  // Enter skips the whole lesson.
  const page2 = await open();
  await page2.evaluate(() => window.__sim(0.5));
  await page2.keyboard.press('Enter');
  const r2 = await page2.evaluate(() => window.__sim(4));
  check('Enter skips the warm-up and wave 1 starts', r2.warmup === -1 && r2.wave === 1, `step ${r2.warmup}, wave ${r2.wave}`);
  await page2.close();

  // A phone has the panel at the top and sticks at the bottom: both targets must stand
  // clear of the panel there too. The steps are jumped (the touch check owns touch input).
  const page3 = await open('&touch=1', { viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true });
  await page3.evaluate(() => window.__sim(0.5));
  const clear = () =>
    page3.evaluate(() => {
      const g = window.__g;
      const t = g.enemies.find((e) => e.practice && !(e.dying >= 0));
      if (!t) return null;
      const v = new g.THREE.Vector3(t.pos.x, 1, t.pos.z).project(g.camera);
      const x = (v.x * 0.5 + 0.5) * innerWidth;
      const y = (0.5 - v.y * 0.5) * innerHeight;
      const b = document.getElementById('warmup').getBoundingClientRect();
      return { x: Math.round(x), y: Math.round(y), guard: !!t.opens, under: x > b.left && x < b.right && y > b.top - 20 && y < b.bottom + 20, inView: Math.abs(v.x) < 0.8 && Math.abs(v.y) < 0.8, bottom: Math.round(b.bottom) };
    });
  await page3.evaluate(() => { window.__g.flow.advance(); window.__sim(0.6); });
  const p1 = await clear();
  await page3.evaluate(() => {
    const f = window.__g.flow;
    f.advance();
    f.advance();
    f.g.remove(f.target);
    f.target = null;
    f.advance();
    window.__sim(0.6);
  });
  const p2 = await clear();
  const say = (q) => (q ? `at ${q.x}, ${q.y} (panel ends at ${q.bottom})` : 'no target');
  check('on a phone the straw target stands clear of the panel', p1 && !p1.guard && !p1.under && p1.inView, say(p1));
  check('on a phone the guarded target stands clear of the panel', p2 && p2.guard && !p2.under && p2.inView, say(p2));
  await page3.close();
} catch (e) {
  errors.push(`the check itself failed: ${e.message}`);
}

await browser.close();
if (server) await new Promise((res) => server.httpServer.close(res));

for (const x of results) console.log(`${x.pass ? 'PASS' : 'FAIL'}  ${x.name}\n      ${x.detail}`);
for (const e of errors) console.log(`ERROR ${e}`);
const failed = results.filter((x) => !x.pass).length;
console.log(`\n${results.length - failed} of ${results.length} warm-up checks passed.`);
process.exit(failed || errors.length ? 1 : 0);
