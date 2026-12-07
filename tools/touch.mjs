// Touch check: plays the touch controls on an emulated phone and FAILS (exit 1) when a
// thumb no longer does what it should.
//
//   npm run touch                    build, serve dist/ and check it
//   node tools/touch.mjs [baseUrl]   check a server that is already running
//   node tools/touch.mjs [baseUrl] --shot out.png   also save a picture of the controls
//
// It sends real multi-touch events (not the bot hook) and reads the game state under
// ?test=1: the move stick runs the hunter the way the thumb points and slower on a
// part push, hold and drag on the right draws and fires along the drag, sliding the
// thumb back cancels, Roll rolls, Slide slides, two fingers on one side zoom, and a
// desktop visit shows no touch controls. It says nothing about feel on a real phone.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

const args = process.argv.slice(2);
const shotAt = args.indexOf('--shot');
const shot = shotAt >= 0 ? args.splice(shotAt, 2)[1] : null;
let [base] = args;
let server = null;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4176, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}
const W = 844;
const H = 390;
const fails = [];
const errors = [];
const check = (ok, name, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}\n      ${detail}`);
  if (!ok) fails.push(name);
};

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: shot ? 2 : 1, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
const cdp = await ctx.newCDPSession(page);
// Live touches by id; a start or a move sends the whole set, as a real screen does.
const fingers = new Map();
const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...fingers].map(([id, p]) => ({ id, x: p.x, y: p.y })) });
const down = async (id, x, y) => (fingers.set(id, { x, y }), send('touchStart'));
const moveTo = async (id, x, y, steps = 4) => {
  const p = fingers.get(id);
  const [x0, y0] = [p.x, p.y];
  for (let i = 1; i <= steps; i++) {
    p.x = x0 + ((x - x0) * i) / steps;
    p.y = y0 + ((y - y0) * i) / steps;
    await send('touchMove');
  }
};
// One finger lifts: a touchEnd names the fingers that leave the screen.
const up = async (id) => {
  const p = fingers.get(id);
  fingers.delete(id);
  return cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ id, x: p.x, y: p.y }] });
};
const sim = (s) => page.evaluate((s) => window.__sim(s), s);
const state = () =>
  page.evaluate(() => {
    const g = window.__g;
    const p = g.player;
    const a = g.arrows.list[g.arrows.list.length - 1];
    return {
      x: p.pos.x, z: p.pos.z, speed: Math.hypot(p.vel.x, p.vel.z), drawing: p.drawing, draw: p.draw, rolling: p.rollAge >= 0, sliding: p.slideT >= 0,
      arrows: g.state.shots, arrow: a ? [a.vel.x, a.vel.z] : null, view: g.camera.top, right: [g.camRight.x, g.camRight.z], fwd: [g.camFwd.x, g.camFwd.z],
      top: g.TUNE.topSpeed, touch: document.body.classList.contains('touch'), mobile: document.body.classList.contains('mobile'),
    };
  });
const reset = () =>
  page.evaluate(() => {
    const g = window.__g;
    g.clear();
    g.player.pos.set(0, 0, 0);
    g.player.vel.set(0, 0, 0);
    g.player.dashCd = 0;
    g.player.slideCd = 0;
    g.player.nockT = 0;
  });

await page.goto(`${base}?test=1&warmup=0`);
await page.waitForFunction(() => window.__g && window.__sim, null, { timeout: 120000 });
await reset();
await sim(0.2);
let s = await state();
check(s.touch && s.mobile && (await page.locator('#touch .t-roll').isVisible()), 'A phone shows the touch controls', `body.touch=${s.touch}, body.mobile=${s.mobile}`);

// ---- Move stick ----
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
let s0 = await state();
await down(1, 150, 290);
await moveTo(1, 150 + 60, 290);
await sim(0.8);
s = await state();
const dR = dot([s.x - s0.x, s.z - s0.z], s.right);
const dF = dot([s.x - s0.x, s.z - s0.z], s.fwd);
check(dR > 3 && Math.abs(dF) < 0.3 && Math.abs(s.speed - s.top) < 0.3, 'Move stick pushed right runs the hunter to the right of the screen at full speed', `${dR.toFixed(2)} m right, ${dF.toFixed(2)} m up, ${s.speed.toFixed(2)} m/s (top ${s.top})`);
await moveTo(1, 150 + 60 - 27, 290);
await sim(0.8);
s = await state();
check(s.speed > 1.5 && s.speed < s.top * 0.75, 'Move stick pushed half way runs slower', `${s.speed.toFixed(2)} m/s of ${s.top}`);
await up(1);
await sim(0.5);
s = await state();
check(s.speed < 0.3, 'Lifting the left thumb stops the hunter', `${s.speed.toFixed(2)} m/s`);

// ---- Aim, draw, release ----
await reset();
s0 = await state();
await down(2, 600, 240);
await moveTo(2, 640, 200);
await sim(0.4);
s = await state();
check(s.drawing && s.draw > 0.1, 'Holding on the right side draws the bow', `drawing=${s.drawing}, draw ${s.draw.toFixed(2)}`);
await sim(1.2);
await up(2);
await sim(0.1);
s = await state();
// Up and to the right on screen, mapped onto the tilted ground.
const sin = Math.sin((55 * Math.PI) / 180);
const want = [s.right[0] + s.fwd[0] / sin, s.right[1] + s.fwd[1] / sin];
const wl = Math.hypot(...want);
const al = s.arrow ? Math.hypot(...s.arrow) : 1;
const off = s.arrow ? (Math.acos(Math.min(1, dot(s.arrow, want) / wl / al)) * 180) / Math.PI : 999;
check(s.arrows === s0.arrows + 1 && off < 1.5, 'Lifting the thumb fires along the drag direction', `${s.arrows - s0.arrows} arrow, ${off.toFixed(2)} degrees off the dragged direction`);

// ---- Cancel ----
await reset();
await sim(0.5);
s0 = await state();
await down(2, 600, 240);
await moveTo(2, 650, 240);
await sim(0.6);
await moveTo(2, 603, 240);
await up(2);
await sim(0.2);
s = await state();
check(s.arrows === s0.arrows && !s.drawing, 'Sliding the thumb back and lifting lets the draw go without an arrow', `${s.arrows - s0.arrows} arrows, drawing=${s.drawing}`);

// ---- A tap fires where the hunter already aims ----
await reset();
await sim(0.5);
s0 = await state();
await down(2, 600, 240);
await sim(0.5);
await up(2);
await sim(0.1);
s = await state();
check(s.arrows === s0.arrows + 1, 'Holding without dragging fires along the current aim', `${s.arrows - s0.arrows} arrow`);

// ---- Buttons ----
const center = async (sel) => {
  const b = await page.locator(sel).boundingBox();
  return [b.x + b.width / 2, b.y + b.height / 2];
};
await reset();
await sim(0.3);
let [bx, by] = await center('#touch .t-roll');
await down(3, bx, by);
await up(3);
await sim(0.1);
s = await state();
check(s.rolling, 'Roll button rolls', `rolling=${s.rolling}`);
await sim(1.5);
await reset();
await down(1, 150, 290);
await moveTo(1, 210, 290);
await sim(0.4);
[bx, by] = await center('#touch .t-slide');
await down(3, bx, by);
await sim(0.2);
s = await state();
check(s.sliding, 'Slide button slides while held', `sliding=${s.sliding}`);
await up(3);
await sim(0.2);
s = await state();
check(!s.sliding, 'Letting go of Slide ends the slide', `sliding=${s.sliding}`);
await up(1);

// ---- Pinch ----
await reset();
await sim(0.3);
s0 = await state();
await down(4, 560, 200);
await down(5, 620, 200);
await moveTo(5, 720, 200, 6);
await sim(1);
s = await state();
check(s.view < s0.view * 0.9 && s.arrows === s0.arrows && !s.drawing, 'Two fingers spreading on one side zoom in, and fire nothing', `view ${s0.view.toFixed(2)} to ${s.view.toFixed(2)}, drawing=${s.drawing}`);
await moveTo(5, 600, 200, 6);
await sim(1);
const s2 = await state();
check(s2.view > s.view * 1.1, 'Pinching zooms back out', `view ${s.view.toFixed(2)} to ${s2.view.toFixed(2)}`);
await up(4);
await up(5);

if (shot) {
  await reset();
  // Back to the view a phone starts with.
  await page.evaluate(() => localStorage.removeItem('archer.zoom'));
  await page.reload();
  await page.waitForFunction(() => window.__g && window.__sim, null, { timeout: 120000 });
  await reset();
  await page.evaluate(() => {
    const g = window.__g;
    const P = g.player.pos;
    const at = (r, u) => [P.x + g.camRight.x * r + g.camFwd.x * u, P.z + g.camRight.z * r + g.camFwd.z * u];
    g.spawn('big', ...at(4.6, 3.6));
    g.spawn('purple', ...at(6.5, 0.8));
    g.spawn('small', ...at(-3.5, 3));
  });
  await down(1, 150, 290);
  await moveTo(1, 176, 262);
  await down(2, 600, 236);
  await moveTo(2, 636, 204);
  await sim(0.7);
  await page.waitForTimeout(4000);
  await page.screenshot({ path: shot });
  await up(1);
  await up(2);
}
await ctx.close();

// ---- Desktop is untouched ----
const desk = await browser.newPage({ viewport: { width: 900, height: 520 } });
desk.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
await desk.goto(`${base}?test=1&warmup=0`);
await desk.waitForFunction(() => window.__g && window.__sim, null, { timeout: 120000 });
const d = await desk.evaluate(() => ({ touch: document.body.classList.contains('touch'), mobile: document.body.classList.contains('mobile'), el: !!document.getElementById('touch'), dpr: window.__renderer.getPixelRatio(), view: window.__g.camera.top }));
check(!d.touch && !d.mobile && !d.el, 'A desktop visit has no touch controls and no phone settings', JSON.stringify(d));

await browser.close();
await server?.close();
for (const e of errors) console.log(`ERROR ${e}`);
if (fails.length || errors.length) {
  console.log(`\nTouch check FAILED: ${fails.length} check(s), ${errors.length} error(s).`);
  process.exit(1);
}
console.log('\nTouch check passed.');
