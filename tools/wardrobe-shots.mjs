// Captures of the ranger and the wardrobe screen.
//   node tools/wardrobe-shots.mjs <baseUrl> <outDir>
// Writes: wardrobe-<category>.png for each slot, plus turnaround sheets of the
// hoods, bows, cape cuts and dyes (several rangers side by side, no UI).
import { createRequire } from 'node:module';
import fs from 'node:fs';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');
const [base = 'http://localhost:5173/', out = 'tools/out'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

async function open(w, h, cat = 'cloak') {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('console', (m) => m.type() === 'error' && console.log('console', m.text()));
  await page.goto(`${base}?style=toon&wardrobe=${cat}&unlock=1`);
  await page.waitForFunction(() => window.__wardrobe && window.__wardrobe.active, null, { timeout: 60000 });
  return page;
}

// The screen itself, one capture per slot.
for (const [cat, set, view] of [
  ['cloak', {}, {}],
  ['hood', { hood: 'stag', cloak: 'night', trim: 'silver' }, {}],
  ['pattern', { cloak: 'dusk', pattern: 'chevrons', trim: 'silver', cut: 'swallow' }, {}],
  ['bow', { bow: 'moon', cloak: 'bone', trim: 'iron' }, { pose: 'draw' }],
]) {
  const page = await open(1600, 900, cat);
  await page.evaluate(async ({ set, view, cat }) => {
    const L = await import('./src/loadout.js');
    L.setLoadout({ ...L.DEFAULT_LOADOUT, ...set });
    window.__wardrobe.selectCat(cat);
    window.__wardrobe.setView({ ...view, snap: true });
  }, { set, view, cat });
  await page.waitForTimeout(3500);
  await page.screenshot({ path: `${out}/wardrobe-${cat}.png` });
  await page.close();
}

// Sheets: a row of rangers, each with its own loadout, yaw and pose.
async function sheet(name, { sets, yaws, pose = 'idle', zoom = 1, pitch = 0.25, gap = 1.1, w = 1700, h = 600, bg = '#16261f' }) {
  const page = await open(w, h);
  await page.addStyleTag({ content: '#wardrobe{display:none}' });
  await page.evaluate(async (o) => {
    const L = await import('./src/loadout.js');
    const A = await import('./src/archer.js');
    const wd = window.__wardrobe;
    wd.preview.root.visible = false;
    const n = o.sets.length;
    const list = o.sets.map((set, i) => {
      const a = A.createArcher(wd.S, null, L.resolvePreview({ ...L.DEFAULT_LOADOUT, ...set }));
      a.root.position.x = (i - (n - 1) / 2) * o.gap - 0.12;
      a.root.rotation.y = o.yaws[i % o.yaws.length];
      wd.scene.add(a.root);
      return a;
    });
    const base = wd.preview.animate;
    wd.preview.animate = (dt, a) => {
      for (const x of list) {
        let b = a;
        if (o.pose === 'aim') {
          x.setDraw(1, true);
          b = { ...a, drawing: true };
        } else if (o.pose === 'run') {
          b = { ...a, speed: 6, air: { x: -Math.sin(x.root.rotation.y) * 6, z: -Math.cos(x.root.rotation.y) * 6 } };
        }
        x.animate(dt, b);
      }
      return base(dt, a);
    };
    wd.setView({ zoom: o.zoom, pitch: o.pitch, yaw: 0, snap: true, arena: false });
    wd.scene.children.forEach((c) => {
      if (c.isGroup && !list.some((x) => x.root === c)) c.visible = false;
    });
    wd.scene.background.set(o.bg);
  }, { sets, yaws, pose, zoom, pitch, gap, bg });
  await page.waitForTimeout(3500);
  await page.screenshot({ path: `${out}/${name}.png` });
  await page.close();
}

const ids = (cat, list) => list.map((id) => ({ [cat]: id }));
await sheet('sheet-turnaround', { sets: [{}, {}, {}, {}], yaws: [0.5, 1.6, 3.14, 4.2], zoom: 1.15, gap: 1.25, h: 700 });
await sheet('sheet-aim', { sets: [{}, {}, {}, {}], yaws: [0.5, 1.6, 3.14, -1.3], pose: 'aim', zoom: 1.15, gap: 1.5, h: 700 });
await sheet('sheet-run', { sets: [{}, {}, {}, {}], yaws: [0.5, 1.6, 3.14, -1.3], pose: 'run', zoom: 1.15, gap: 1.5, h: 640 });
await sheet('sheet-hoods', { sets: ids('hood', ['wayfarer', 'cowl', 'feather', 'fox', 'stag']), yaws: [0.6], zoom: 0.9, gap: 0.95, h: 560 });
await sheet('sheet-bows', { sets: ids('bow', ['recurve', 'longbow', 'horn', 'antler', 'moon']), yaws: [-1.45], pose: 'aim', zoom: 0.9, gap: 1.15, pitch: 0.15 });
await sheet('sheet-capes', {
  sets: [
    { cut: 'straight', pattern: 'bordered' },
    { cut: 'swallow', pattern: 'chevrons', cloak: 'dusk', trim: 'silver' },
    { cut: 'point', pattern: 'leaf', cloak: 'night', trim: 'glow' },
    { cut: 'tatter', pattern: 'stripes', cloak: 'bark', trim: 'bonew' },
    { cut: 'short', pattern: 'diamonds', cloak: 'heather' },
    { cut: 'straight', pattern: 'antler', cloak: 'bone', trim: 'iron' },
    { cut: 'swallow', pattern: 'stars', cloak: 'pine', trim: 'silver' },
  ],
  yaws: [3.3], zoom: 1.0, gap: 0.95, pitch: 0.3, h: 620,
});
// Every dye at the game's camera pitch on glade grass: the readability check.
await sheet('sheet-dyes', {
  sets: ids('cloak', ['glade', 'pine', 'lake', 'dusk', 'night', 'heather', 'bone', 'ash', 'bark', 'straw', 'moonlit']),
  yaws: [0.6], zoom: 2.2, gap: 1.45, pitch: 0.96, h: 420, bg: '#78c95c',
});
await browser.close();
console.log('done');
