// Renders the README media (GIFs and desktop screenshots) frame by frame through the ?capture=1 hook.
// node tools/capture.mjs <baseUrl> <outDir> [scene,scene,...]
// Needs Playwright with Chromium, and ffmpeg on PATH for the GIFs.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');
const [base = 'http://localhost:5173/', out = 'docs/media', only] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });


// ---------------------------------------------------------------------------
// Scenes. setup() runs in the page; script(t) returns the input wanted at time t:
// { keys: ['w','d'], aim: [x, z] | 'nearest', draw: bool }, and dashes lists dash times.
// ---------------------------------------------------------------------------
function screenKeys([x, z]) {
  const f = (-x - z) / Math.SQRT2;
  const r = (x - z) / Math.SQRT2;
  const k = [];
  if (f > 0.35 * Math.hypot(f, r)) k.push('w');
  if (f < -0.35 * Math.hypot(f, r)) k.push('s');
  if (r > 0.35 * Math.hypot(f, r)) k.push('d');
  if (r < -0.35 * Math.hypot(f, r)) k.push('a');
  return k;
}

// A small kiting bot: back away from the nearest enemy while staying near the middle,
// loose full draws on a rhythm, and dash out when something gets close.
function bot(t, info, mem) {
  const live = info.enemies;
  let n = null;
  for (const e of live) if (!n || e.d < n.d) n = e;
  let vx = 0;
  let vz = 0;
  if (n && n.d < 5) {
    vx += (info.px - n.x) / n.d;
    vz += (info.pz - n.z) / n.d;
  }
  const c = Math.hypot(info.px, info.pz);
  if (c > 6) {
    vx -= (info.px / c) * (c - 6) * 0.5;
    vz -= (info.pz / c) * (c - 6) * 0.5;
  }
  // Strafe sideways a little so the motion reads as play, not a retreat.
  const side = Math.sin(t * 1.3) > 0 ? 1 : -1;
  if (n) {
    vx += ((n.z - info.pz) / n.d) * 0.6 * side;
    vz += (-(n.x - info.px) / n.d) * 0.6 * side;
  }
  const keys = Math.hypot(vx, vz) > 0.3 ? screenKeys([vx, vz]) : [];
  const cycle = (t + (mem.phase || 0)) % 1.1;
  const draw = cycle < 0.95;
  let dash = false;
  if (n && n.d < 1.9 && t - (mem.lastDash ?? -9) > 1.0) {
    dash = true;
    mem.lastDash = t;
  }
  return { keys, aim: 'nearest', draw, dash };
}

const scenes = {
  hero: {
    kind: 'gif', w: 1280, h: 720, query: 'zoom=1.45', seconds: 6, fps: 20, width: 800,
    setup() {
      Object.assign(__cap.state, { phase: 'fight', wave: 4, toSpawn: 0, waveTotal: 13, score: 1180 });
      __cap.player.pos.set(2.5, 0, -2.5);
      [['small', -3.5, 1.5], ['small', -4.5, 3], ['purple', -5.5, 2], ['small', -3, 4.5], ['purple', -6.5, 4.5], ['golem', -7, 0.5], ['spitter', 4.5, 3.5], ['small', -2, 6.5]].forEach(([k, x, z]) => __cap.spawn(k, x, z));
      __cap.step(0.6);
      __cap.snapCamera();
    },
    bot: true,
  },
  roll: {
    kind: 'gif', w: 1100, h: 620, query: 'zoom=2.1&hud=0', seconds: 3.6, width: 600,
    setup() {
      __cap.state.phase = 'intermission';
      __cap.state.phaseT = 1e9;
      __cap.player.pos.set(-3.5, 0, 2.5);
      __cap.spawn('small', 3, -2);
      __cap.spawn('small', 4, 1);
      __cap.spawn('purple', 1, -4);
      __cap.step(0.5);
      __cap.snapCamera();
    },
    script(t) {
      const keys = t < 0.9 ? ['d'] : t < 1.8 ? ['w'] : t < 2.7 ? ['s', 'd'] : ['a'];
      return { keys, aim: 'nearest', draw: false };
    },
    dashes: [0.3, 1.2, 2.1, 2.95],
  },
  charged: {
    kind: 'gif', w: 1100, h: 620, query: 'zoom=2.0&hud=0', seconds: 2.4, width: 600,
    setup() {
      __cap.state.phase = 'intermission';
      __cap.state.phaseT = 1e9;
      __cap.player.pos.set(-4, 0, 3);
      // A loose line of slimes along the aim line, so the full-draw arrow pierces them all.
      const dir = [0.78, -0.62];
      [[3.0, 0], [4.6, 0.12], [6.2, -0.1], [7.8, 0.08]].forEach(([d, o], i) => {
        __cap.spawn(i === 2 ? 'purple' : 'small', -4 + dir[0] * d - dir[1] * o, 3 + dir[1] * d + dir[0] * o);
      });
      __cap.enemies.forEach((e) => (e.type = { ...e.type, speed: 0.12 }));
      __cap.step(0.4);
      __cap.snapCamera();
    },
    script(t) {
      return { keys: t < 0.4 ? ['d'] : [], aim: [-1.66, 1.14], draw: t > 0.1 && t < 1.25 };
    },
    dashes: [],
  },
  golem: {
    kind: 'gif', w: 1100, h: 620, query: 'zoom=2.0&hud=0', seconds: 4.7, width: 600,
    setup() {
      __cap.state.phase = 'intermission';
      __cap.state.phaseT = 1e9;
      __cap.player.pos.set(0.6, 0, -0.6);
      const i = __cap.spawn('golem', -1.5, 1.5);
      const g = __cap.enemies[i];
      g.slamCd = 0;
      g.hp = 7;
      g.bar.set(0.7);
      __cap.step(0.5);
      __cap.snapCamera();
    },
    // Wait for the slam telegraph, dash out of the ring, then turn and loose full draws.
    script(t, info, mem) {
      const g = info.enemies.find((e) => e.type === 'golem');
      const away = g ? [info.px - g.x, info.pz - g.z] : [1, 1];
      let keys = [];
      let dash = false;
      if (g && g.slam > 0 && g.slam < 0.45 && !mem.dodged) {
        mem.dodged = true;
        mem.awayT = t;
        dash = true;
      }
      if (mem.awayT !== undefined && t - mem.awayT < 0.5) keys = screenKeys(away);
      else if (g && g.d < 3.2 && mem.dodged) keys = screenKeys(away);
      if (g && g.slamCd > 1.5 && g.slam <= 0) mem.dodged = false;
      const draw = mem.awayT !== undefined && t - mem.awayT > 0.25 && (t - mem.awayT - 0.25) % 1.1 < 0.95;
      return { keys, aim: 'nearest', draw, dash };
    },
  },
  'shot-fight': {
    kind: 'png', w: 1920, h: 1080, query: 'zoom=1.1',
    setup() {
      Object.assign(__cap.state, { phase: 'fight', wave: 5, toSpawn: 0, waveTotal: 15, score: 1640 });
      __cap.player.pos.set(1.5, 0, -1.5);
      [['small', -5, 3], ['small', -6.5, 4.5], ['purple', -7.5, 3], ['small', -4.5, 6.5], ['purple', -8.5, 6], ['golem', -8, -1], ['spitter', 6.5, 3.5], ['small', 4, 8], ['purple', 0, 9]].forEach(([k, x, z]) => __cap.spawn(k, x, z));
      __cap.enemies.forEach((e) => (e.type = { ...e.type, speed: e.type.speed * 0.3 }));
      __cap.step(0.6);
      __cap.snapCamera();
    },
    // Stand and shoot: one full draw lands, the next is held near full when the shot is taken.
    script(t) {
      return { keys: [], aim: 'nearest', draw: t < 0.95 || t > 1.1 };
    },
    seconds: 1.85,
  },
  'shot-glade': {
    kind: 'png', w: 1920, h: 1080, query: 'zoom=0.85',
    setup() {
      Object.assign(__cap.state, { phase: 'fight', wave: 6, toSpawn: 0, waveTotal: 14, score: 2310 });
      __cap.player.pos.set(0.5, 0, 0.5);
      [['golem', -5, -3.5], ['spitter', 6, -2], ['small', 3.5, 5], ['purple', -6, 4], ['small', 6.5, 3.5], ['small', -2.5, -6.5], ['purple', 1, -7]].forEach(([t, x, z]) => __cap.spawn(t, x, z));
      __cap.enemies.forEach((e) => (e.type = { ...e.type, speed: e.type.speed * 0.2 }));
      __cap.step(1.0);
      __cap.snapCamera();
    },
    script(t) {
      return { keys: [], aim: [6, -2], draw: t > 0.1 };
    },
    seconds: 1.0,
  },
  ...Object.fromEntries(['lowpoly', 'toon', 'pastel'].map((style) => [`style-${style}`, {
    kind: 'png', w: 1200, h: 900, query: 'zoom=1.9&hud=0', style, seconds: 0.3,
    setup() {
      __cap.state.phase = 'intermission';
      __cap.state.phaseT = 1e9;
      __cap.player.pos.set(0, 0, 0);
      const at = [['golem', -3.4, 0.2], ['small', 2.6, -2.2], ['purple', 2.4, 2.0], ['spitter', -0.4, 3.4]];
      at.forEach(([k, x, z]) => __cap.spawn(k, x, z));
      __cap.step(0.6);
      // Put everyone back where they were placed after the spawn animation.
      at.forEach(([, x, z], i) => __cap.enemies[i].pos.set(x, 0, z));
      __cap.step(0.02);
      __cap.snapCamera();
    },
    script() {
      return { keys: [], aim: [2.6, -2.2], draw: true };
    },
  }])),
};

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

async function run(name, sc) {
  const page = await browser.newPage({ viewport: { width: sc.w, height: sc.h }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.log(name, 'pageerror', e.message));
  // Seeded randomness so every run renders the same frames.
  await page.addInitScript(() => {
    let s = 20261206;
    Math.random = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  });
  await page.goto(`${base}?capture=1&warmup=0&style=${sc.style || 'toon'}&${sc.query}`);
  await page.waitForFunction(() => !!window.__cap);
  // The FPS readout measures the capture loop, not the game, so leave it out of the media.
  await page.addStyleTag({ content: '#fps { display: none !important; }' });
  await page.evaluate(`(function ${sc.setup.toString()})()`);

  const held = new Set();
  let drawing = false;
  let mx = sc.w / 2;
  let my = sc.h / 2;
  const dashes = [...(sc.dashes || [])];
  let botDraw = 0;
  let botDir = 0;
  const mem = {};
  const info = () =>
    page.evaluate(() => {
      const p = __cap.player.pos;
      return {
        px: p.x, pz: p.z,
        enemies: __cap.enemies.filter((e) => !e.dead).map((e) => ({ type: e.typeId, x: e.pos.x, z: e.pos.z, slam: e.slam || 0, slamCd: e.slamCd || 0, d: Math.hypot(e.pos.x - p.x, e.pos.z - p.z) })),
      };
    });

  const nearest = () =>
    page.evaluate(() => {
      const p = __cap.player.pos;
      let best = null;
      let bd = 1e9;
      for (const e of __cap.enemies) {
        if (e.dead) continue;
        const d = Math.hypot(e.pos.x - p.x, e.pos.z - p.z);
        if (d < bd) { bd = d; best = e; }
      }
      return best ? { s: __cap.screen(best.pos.x, best.pos.z), d: bd, x: best.pos.x, z: best.pos.z, px: p.x, pz: p.z } : null;
    });

  const FPS = sc.fps || 25;
  const DT = 1 / FPS;
  const frames = Math.round(sc.seconds * FPS);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `cap-${name}-`));
  for (let i = 0; i < frames; i++) {
    const t = i * DT;
    let want;
    let dashNow = false;
    if (sc.bot) {
      want = bot(t, await info(), mem);
      if (want.dash) dashNow = true;
    } else {
      want = sc.script(t, await info(), mem);
      if (want.dash) dashNow = true;
      if (dashes.length && t >= dashes[0]) {
        dashes.shift();
        dashNow = true;
      }
    }
    for (const k of [...held]) if (!want.keys.includes(k)) { await page.keyboard.up(k); held.delete(k); }
    for (const k of want.keys) if (!held.has(k)) { await page.keyboard.down(k); held.add(k); }
    if (want.aim === 'nearest') {
      const n = await nearest();
      if (n) [mx, my] = n.s;
    } else if (want.aim) {
      [mx, my] = await page.evaluate(([x, z]) => __cap.screen(x, z), want.aim);
    }
    await page.mouse.move(mx, my);
    if (want.draw && !drawing) { await page.mouse.down(); drawing = true; }
    if (!want.draw && drawing) { await page.mouse.up(); drawing = false; }
    if (dashNow) await page.keyboard.press(' ');
    await page.evaluate((dt) => { __cap.step(dt, 1 / 100); __cap.render(); }, DT);
    if (sc.kind === 'gif') await page.screenshot({ path: path.join(dir, `f${String(i).padStart(4, '0')}.png`) });
  }

  if (sc.kind === 'png') {
    await page.evaluate(() => __cap.render());
    await page.screenshot({ path: path.join(out, `${name}.png`) });
  } else {
    const palette = path.join(dir, 'palette.png');
    const vf = `fps=${FPS},scale=${sc.width}:-1:flags=lanczos`;
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', path.join(dir, 'f%04d.png'), '-vf', `${vf},palettegen=stats_mode=diff:max_colors=200`, palette]);
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-framerate', String(FPS), '-i', path.join(dir, 'f%04d.png'), '-i', palette, '-lavfi', `${vf}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle`, '-loop', '0', path.join(out, `${name}.gif`)]);
    try {
      execFileSync('gifsicle', ['-O3', `--lossy=${sc.lossy || 60}`, '-b', path.join(out, `${name}.gif`)]);
    } catch {
      console.log('gifsicle not found: GIF left uncompressed');
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
  await page.close();
  const file = path.join(out, `${name}.${sc.kind}`);
  console.log(name, (fs.statSync(file).size / 1e6).toFixed(2), 'MB');
}

for (const [name, sc] of Object.entries(scenes)) {
  if (only && !only.split(',').includes(name)) continue;
  await run(name, sc);
}
await browser.close();

// The three art styles side by side.
const strip = ['lowpoly', 'toon', 'pastel'].map((k) => path.join(out, `style-${k}.png`));
if (strip.every((f) => fs.existsSync(f))) {
  execFileSync('ffmpeg', ['-y', '-v', 'error', ...strip.flatMap((f) => ['-i', f]), '-filter_complex', '[0][1][2]hstack=inputs=3,scale=1800:-1:flags=lanczos', '-q:v', '2', path.join(out, 'styles.jpg')]);
  strip.forEach((f) => fs.rmSync(f));
  console.log('styles strip done');
}
