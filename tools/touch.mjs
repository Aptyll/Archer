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

// ---- Shooting on the run: the arrow goes where the right thumb aims ----
await reset();
await sim(0.3);
s0 = await state();
await down(1, 150, 250);
await moveTo(1, 150, 310); // run down the screen
await down(2, 600, 240);
await moveTo(2, 640, 200); // aim up and to the right
await sim(0.8);
await up(2);
await page.waitForTimeout(120); // real frames pass between the lift and the game's next step
await sim(0.1);
s = await state();
await up(1);
const al2 = s.arrow ? Math.hypot(...s.arrow) : 1;
const off2 = s.arrow ? (Math.acos(Math.min(1, dot(s.arrow, want) / wl / al2)) * 180) / Math.PI : 999;
check(s.arrows === s0.arrows + 1 && off2 < 1.5, 'An arrow let go while running flies where the right thumb aimed, not where the hunter runs', `${s.arrows - s0.arrows} arrow, ${off2.toFixed(2)} degrees off the dragged direction`);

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

// ---- Help with the aim: a hold with no drag aims at the nearest creature in sight,
// and a dragged aim is pulled part of the way toward a creature near its line ----
// A creature that stands still, `r` metres to the screen's right and `f` metres up it.
const still = (r, f, seen = true) =>
  page.evaluate(
    ([r, f, seen]) => {
      const g = window.__g;
      const p = g.player.pos;
      const x = p.x + g.camRight.x * r + g.camFwd.x * f;
      const z = p.z + g.camRight.z * r + g.camFwd.z * f;
      const e = g.spawn('small', x, z);
      g.step(1 / 60);
      e.pos.set(x, 0, z);
      e.update = () => {};
      Object.defineProperty(e, 'seen', { get: () => seen, set() {}, configurable: true });
    },
    [r, f, seen],
  );
// Degrees between the last arrow and the ground direction (r right, f up the screen).
const offOf = (st, r, f) => {
  if (!st.arrow) return 999;
  const w = [st.right[0] * r + st.fwd[0] * f, st.right[1] * r + st.fwd[1] * f];
  return (Math.acos(Math.max(-1, Math.min(1, dot(st.arrow, w) / Math.hypot(...w) / Math.hypot(...st.arrow)))) * 180) / Math.PI;
};
const holdAndLift = async (drag) => {
  await sim(0.3);
  s0 = await state();
  await down(2, 600, 240);
  if (drag) await moveTo(2, 600 + drag[0], 240 + drag[1]);
  await sim(0.8);
  await up(2);
  await sim(0.05);
  return state();
};
await reset();
await still(-8, 0); // to the left of the screen; the hunter aims elsewhere
s = await holdAndLift();
let o = offOf(s, -8, 0);
check(s.arrows === s0.arrows + 1 && o < 1, 'A hold with no drag aims at the nearest creature in sight', `${s.arrows - s0.arrows} arrow, ${o.toFixed(2)} degrees off the creature`);

await reset();
await still(-6, 0);
await still(0, 4.5); // nearer, so it takes the aim
s = await holdAndLift();
o = offOf(s, 0, 4.5);
check(o < 1, 'Of two creatures the hold aims at the nearer one', `${o.toFixed(2)} degrees off the nearer creature`);

await reset();
await still(0, -7, false); // behind the fog
s = await holdAndLift();
o = offOf(s, 0, -7);
check(s.arrows === s0.arrows + 1 && o > 20, 'A creature the fog hides is not aimed at', `${o.toFixed(2)} degrees off the hidden creature`);

// Thumb dragged 6 degrees above "right" on the screen; the creature is straight right.
const DEG = Math.PI / 180;
const rawF = Math.tan(6 * DEG) / sin; // the same drag on the tilted ground
const rawOff = Math.atan(rawF) / DEG;
await reset();
await still(8, 0);
s = await holdAndLift([70 * Math.cos(6 * DEG), -70 * Math.sin(6 * DEG)]);
o = offOf(s, 8, 0);
check(o < rawOff - 1 && o > 0.3, 'A dragged aim near a creature is pulled part of the way toward it', `thumb ${rawOff.toFixed(1)} degrees off on the ground, arrow ${o.toFixed(2)} degrees off`);

await reset();
await still(8, 0);
s = await holdAndLift([70 * Math.cos(40 * DEG), -70 * Math.sin(40 * DEG)]);
o = offOf(s, 1, Math.tan(40 * DEG) / sin);
check(o < 1, 'A dragged aim far from any creature is the raw thumb', `${o.toFixed(2)} degrees off the dragged direction`);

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

// ---- Abilities: three buttons above Roll, and the skill book ----
if (await page.evaluate(() => !!window.__g.abilities)) {
  await reset();
  await page.evaluate(() => {
    const g = window.__g;
    for (const [i, id] of [[0, 'gust'], [1, 'bark'], [0, 'volley'], [1, 'pin'], [2, 'rain']]) g.abilities.equip(i, id);
    g.player.abil.cd.fill(0);
  });
  await sim(0.3);
  const boxes = await page.evaluate(() => {
    const box = (sel) => {
      const r = document.querySelector(sel).getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height, icon: !!document.querySelector(`${sel} svg`) };
    };
    return { a: ['.t-abil1', '.t-abil2', '.t-abil3'].map(box), others: ['.t-roll', '.t-slide'].map(box), w: innerWidth, h: innerHeight };
  });
  const all = [...boxes.a, ...boxes.others];
  const apart = all.every((p, i) => all.every((q, j) => i >= j || Math.hypot(p.x + p.w / 2 - q.x - q.w / 2, p.y + p.h / 2 - q.y - q.h / 2) >= (p.w + q.w) / 2 - 1));
  const onScreen = boxes.a.every((b) => b.x >= 0 && b.y >= 0 && b.x + b.w <= boxes.w && b.y + b.h <= boxes.h && b.w >= 44 && b.icon);
  check(apart && onScreen, 'Three ability buttons sit above Roll, each big enough for a thumb, none overlapping', boxes.a.map((b) => `${Math.round(b.w)} px at ${Math.round(b.x)},${Math.round(b.y)}`).join('; '));
  const abil = () => page.evaluate(() => window.__g.arrows.list.filter((a) => a.ability).map((a) => [a.ability, a.vel.x, a.vel.z]));
  [bx, by] = await center('#touch .t-abil1');
  await down(3, bx, by);
  await up(3);
  await sim(0.1);
  let got = await abil();
  const shade = await page.evaluate(() => +document.querySelector('.t-abil1').style.getPropertyValue('--cd'));
  check(got.length === 5 && got.every((a) => a[0] === 'volley'), 'A tap on an ability button casts it', `${got.length} Volley arrows`);
  // Drag from the button, up and to the left, then lift: it casts along the drag.
  await reset();
  await page.evaluate(() => window.__g.player.abil.cd.fill(0));
  await sim(0.2);
  s = await state();
  [bx, by] = await center('#touch .t-abil2');
  await down(3, bx, by);
  await moveTo(3, bx - 60, by - 60, 6);
  await sim(0.1);
  await up(3);
  await sim(0.05);
  got = await abil();
  const sinA = Math.sin((55 * Math.PI) / 180);
  const wantA = [-s.right[0] + s.fwd[0] / sinA, -s.right[1] + s.fwd[1] / sinA];
  const pinA = got.find((a) => a[0] === 'pin');
  const offA = pinA ? (Math.acos(Math.min(1, dot([pinA[1], pinA[2]], wantA) / Math.hypot(...wantA) / Math.hypot(pinA[1], pinA[2]))) * 180) / Math.PI : 999;
  await sim(0.3);
  const shade2 = await page.evaluate(() => ({ cd: +document.querySelector('.t-abil2').style.getPropertyValue('--cd'), wait: document.querySelector('.t-abil2').classList.contains('wait') }));
  check(!!pinA && offA < 2, 'A drag from an ability button aims it, the lift casts along the drag', pinA ? `Pin Shot flew ${offA.toFixed(2)} degrees off the dragged direction` : 'no Pin Shot was cast');
  check(shade > 0.5 && shade2.cd > 0.5 && shade2.wait, 'A button on cooldown is shaded', `Volley ${shade}, Pin Shot ${shade2.cd}`);
  // The skill book on a phone: its button opens it, a tap equips, it scrolls inside the screen.
  [bx, by] = await center('#touch .t-skills');
  await down(3, bx, by);
  await up(3);
  await page.waitForFunction(() => window.__g.skillBook.open, null, { timeout: 5000 }).catch(() => {});
  const bk = await page.evaluate(() => {
    const r = document.querySelector('.sb').getBoundingClientRect();
    const c = document.querySelector('.sb-card').getBoundingClientRect();
    return { open: window.__g.skillBook.open, paused: !!window.__g.state.paused, fits: r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight + 1, scrolls: document.querySelector('.sb').scrollHeight > document.querySelector('.sb').clientHeight, card: Math.round(c.height) };
  });
  await page.locator('.sb-card[data-id="chain"]').scrollIntoViewIfNeeded();
  await page.locator('.sb-card[data-id="chain"]').tap();
  const kitT = await page.evaluate(() => window.__g.abilities.kit.join());
  await page.locator('.sb-close').scrollIntoViewIfNeeded();
  await page.locator('.sb-close').tap();
  const shut = await page.evaluate(() => ({ open: window.__g.skillBook.open, paused: !!window.__g.state.paused }));
  await sim(0.1);
  const icon = await page.evaluate(() => document.querySelector('.t-abil1').getAttribute('aria-label'));
  check(bk.open && bk.paused && bk.fits && bk.card >= 44 && kitT === 'chain,pin,rain' && !shut.open && !shut.paused && icon === 'Chain Shot', 'The skill book opens from its button, fits the phone, a tap equips, and the button shows the new ability', `${JSON.stringify(bk)}, kit ${kitT}, closed ${!shut.open}, running again ${!shut.paused}, first button is ${icon}`);
  await page.evaluate(() => {
    for (const [i, id] of [[0, 'gust'], [1, 'bark'], [0, 'volley'], [1, 'pin'], [2, 'rain']]) window.__g.abilities.equip(i, id);
  });
}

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

// ---- Teammates: no frames on touch; a badge for one out of view or down ----
await page.evaluate(() => localStorage.removeItem('archer.zoom')); // the view a phone starts with, not the pinch above
await page.goto(`${base}?test=1&warmup=0&party=1`);
await page.waitForFunction(() => window.__g && window.__sim && window.__g.party.members.length === 2, null, { timeout: 120000 });
// Puts the two heroes `r` metres right and `f` metres up the screen from the hunter,
// steps once, and reads what the screen shows for them.
const mates = (spots, hurt) =>
  page.evaluate(
    ([spots, hurt]) => {
      const g = window.__g;
      const p = g.player.pos;
      const ms = g.party.members;
      spots.forEach(([r, f], i) => ms[i].pos.set(p.x + g.camRight.x * r + g.camFwd.x * f, 0, p.z + g.camRight.z * r + g.camFwd.z * f));
      if (hurt === 'down') g.party.damage(ms[0], 99999, p, 'check');
      g.step(1 / 60);
      const shown = [...document.querySelectorAll('#touch .t-mate')].filter((e) => e.style.display !== 'none');
      const frames = document.querySelector('.party-frames');
      return {
        frames: frames ? getComputedStyle(frames).display : 'missing',
        chat: getComputedStyle(document.querySelector('.party-chat')).display,
        marks: shown.map((e) => ({ cls: e.className, text: e.textContent, box: (({ x, y, width, height }) => [x, y, x + width, y + height].map(Math.round))(e.getBoundingClientRect()) })),
        tags: document.querySelectorAll('.party-tag').length,
      };
    },
    [spots, hurt],
  );
let m = await mates([[2, 1], [-2, 1]]);
check(m.frames === 'none' && m.marks.length === 0 && m.tags === 2, 'On touch the teammate frames are gone and teammates in view need no badge', `frames display ${m.frames}, ${m.marks.length} badges, ${m.tags} names over heads`);
m = await mates([[26, 0], [-2, 1]]);
let b = m.marks[0];
check(m.marks.length === 1 && / off/.test(b.cls) && b.box[2] <= W && b.box[0] > W / 2, 'A teammate out of view gets a badge on that edge of the screen', JSON.stringify(m.marks));
m = await mates([[2.5, 0], [-2, 1]], 'down');
b = m.marks[0];
check(m.marks.length === 1 && / down/.test(b.cls) && !/ off/.test(b.cls) && Number(b.text) > 0, 'A teammate who is down gets a badge with the seconds left', JSON.stringify(m.marks));
await ctx.close();

// ---- Desktop is untouched ----
const desk = await browser.newPage({ viewport: { width: 900, height: 520 } });
desk.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
await desk.goto(`${base}?test=1&warmup=0&party=1`);
await desk.waitForFunction(() => window.__g && window.__sim, null, { timeout: 120000 });
const d = await desk.evaluate(() => ({ touch: document.body.classList.contains('touch'), mobile: document.body.classList.contains('mobile'), el: !!document.getElementById('touch'), dpr: window.__renderer.getPixelRatio(), view: window.__g.camera.top }));
check(!d.touch && !d.mobile && !d.el, 'A desktop visit has no touch controls and no phone settings', JSON.stringify(d));
const df = await desk.evaluate(() => {
  window.__g.step(1 / 60);
  const f = document.querySelector('.party-frames');
  return { frames: getComputedStyle(f).display, rows: f.children.length, chat: getComputedStyle(document.querySelector('.party-chat')).display, badges: document.querySelectorAll('.t-mate').length };
});
check(df.frames !== 'none' && df.rows === 2 && df.chat !== 'none' && df.badges === 0, 'A desktop visit keeps its teammate frames and chat, and has no badges', JSON.stringify(df));

await browser.close();
await server?.close();
for (const e of errors) console.log(`ERROR ${e}`);
if (fails.length || errors.length) {
  console.log(`\nTouch check FAILED: ${fails.length} check(s), ${errors.length} error(s).`);
  process.exit(1);
}
console.log('\nTouch check passed.');
