// Ink outline stills: the same staged views drawn with the old lines (?ink=0) and
// with the lines of src/ink.js, cut into close-ups and set side by side.
//
//   npm run outlines                      every view, into tools/out/outlines
//   node tools/outlines.mjs heroes rocks  only the views whose name starts so
//   OUT=dir node tools/outlines.mjs       write somewhere else
//   BASE=http://localhost:5173/ node tools/outlines.mjs   use a running dev server
//   A=ink=0 B=ink=width:3 node tools/outlines.mjs         compare any two settings
//
// It is a tool for eyes, not a check: it never fails on what the lines look like.
// Each view is loaded with fixed dice and a clock that counts frames (as in
// tools/samelook.mjs), so both halves of a pair show the same moment.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

const OUT = process.env.OUT || 'tools/out/outlines';
const A = process.env.A ?? 'ink=0';
const B = process.env.B ?? '';
const only = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });

let server = null;
let base = process.env.BASE;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4178, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}

// A view: a page, a window size, and the close-ups to cut from it [name, x, y, w, h, zoom].
// The viewers (tools/*.html) only exist on the dev server, so those views need BASE.
const GAME = 'shot=1&hud=0';
const HEROES = 'tools/heroes.html?items=hero_shieldbearer@20,hero_thornknight@110,hero_stonefist@200,hero_druid@290,hero_songweaver@60,hero_herbalist@160,today_ranger@20,today_ranger@200&gap=1.9';
const CREATURES = 'tools/creatures.html?items=golem@25,golem@150,spitter@25,boar@25,boar@120,beetle@25,beetle@200,small@90&gap=2.2';
const VIEWS = [
  { name: 'play view', url: `?${GAME}&fog=0`, size: [1920, 1080], crops: [['golem and hunter', 700, 380, 420, 280, 4], ['boulder and slimes', 820, 100, 420, 280, 4], ['stump and arrows', 690, 610, 520, 250, 4], ['spitter', 1060, 700, 260, 190, 5], ['log', 350, 120, 240, 260, 4]] },
  { name: 'play view zoomed in', url: `?${GAME}&fog=0&zoom=1.45`, size: [1920, 1080], crops: [['hunter', 930, 400, 300, 260, 5], ['golem', 540, 250, 320, 260, 5], ['stump', 460, 660, 440, 300, 4]] },
  { name: 'play view zoomed out', url: `?${GAME}&fog=0&zoom=0.75`, size: [1920, 1080], crops: [['middle', 720, 330, 480, 320, 4]] },
  { name: 'trees', url: `?${GAME}&fog=0&px=7&pz=-9`, size: [1920, 1080], crops: [['oak trunk and crown', 1080, 0, 420, 260, 4], ['pine', 1680, 0, 240, 400, 3], ['stump', 30, 620, 460, 300, 4], ['boulder', 180, 190, 240, 220, 4]] },
  { name: 'title shot', url: '?title=hold', frames: 100, size: [1920, 1080], crops: [['hunter', 520, 480, 300, 300, 4], ['boulder', 0, 190, 400, 340, 3], ['stump', 1590, 760, 330, 230, 4]] },
  { name: 'wardrobe', url: '?wardrobe', frames: 60, size: [1600, 900], crops: [['ranger', 590, 120, 420, 620, 2], ['boulder', 1050, 500, 200, 160, 4]] },
  { name: 'heroes', dev: true, url: `${HEROES}&half=3`, size: [1600, 600], crops: [['shieldbearer and thornknight', 60, 170, 420, 240, 4], ['druid and songweaver', 620, 160, 420, 250, 4], ['herbalist and ranger', 1020, 170, 520, 230, 3], ['stonefist', 430, 210, 190, 190, 5]] },
  { name: 'heroes at play size', dev: true, url: `${HEROES}&half=5.4`, size: [1600, 600], crops: [['left four', 420, 200, 380, 160, 5], ['right four', 800, 200, 380, 160, 5]] },
  { name: 'creatures', dev: true, url: `${CREATURES}&half=3`, size: [1600, 600], crops: [['golems and spitter', 0, 160, 580, 260, 3], ['boars and beetle', 600, 190, 660, 230, 3], ['beetle and slime', 1230, 200, 370, 220, 4]] },
  { name: 'creatures at play size', dev: true, url: `${CREATURES}&half=5.4`, size: [1600, 600], crops: [['left', 380, 200, 420, 180, 5], ['right', 800, 200, 420, 180, 5]] },
];

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

async function still(url, extra, [width, height], frames = 50) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript((FRAMES) => {
    let a = 1234567;
    Math.random = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    let n = 0;
    const now = () => (n * 1000) / 60;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) =>
      raf(() => {
        if (n >= FRAMES) return (window.__frozen = true);
        n++;
        a = 1234567 + n * 7919;
        cb(now());
      });
    performance.now = now;
    Date.now = () => 1.7e12 + now();
    for (const type of ['pointermove', 'mousemove', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'wheel']) addEventListener(type, (e) => e.stopImmediatePropagation(), true);
  }, frames);
  const full = base + url + (extra ? (url.includes('?') ? '&' : '?') + extra : '');
  await page.goto(full, { waitUntil: 'load' });
  // The game freezes after its frames; the viewers stop on their own and say so.
  await page.waitForFunction((viewer) => window.__frozen === true || (viewer && window.__ready === true), url.startsWith('tools/'), { timeout: 600000, polling: 250 });
  await page.waitForTimeout(800);
  const png = await page.screenshot();
  await page.close();
  if (errors.length) throw new Error(`${full}: ${errors[0]}`);
  return png;
}

// Cut and pair inside a blank page, so no image library is needed.
const bench = await browser.newPage();
async function pair(a, b, [label, x, y, w, h, zoom], names) {
  return bench.evaluate(
    async ({ a64, b64, x, y, w, h, zoom, label, names }) => {
      const load = async (s) => createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob());
      const [ia, ib] = [await load(a64), await load(b64)];
      const gapPx = 12;
      const head = 34;
      const c = new OffscreenCanvas(w * zoom * 2 + gapPx, h * zoom + head);
      const g = c.getContext('2d');
      g.fillStyle = '#15131f';
      g.fillRect(0, 0, c.width, c.height);
      g.imageSmoothingEnabled = false;
      g.drawImage(ia, x, y, w, h, 0, head, w * zoom, h * zoom);
      g.drawImage(ib, x, y, w, h, w * zoom + gapPx, head, w * zoom, h * zoom);
      g.fillStyle = '#f2ead6';
      g.font = '600 18px system-ui, sans-serif';
      g.textBaseline = 'middle';
      g.fillText(`${names[0]}  (${label}, enlarged ${zoom}x)`, 10, head / 2);
      g.fillText(names[1], w * zoom + gapPx + 10, head / 2);
      const blob = await c.convertToBlob({ type: 'image/png' });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(bin);
    },
    { a64: a.toString('base64'), b64: b.toString('base64'), x, y, w, h, zoom, label, names }
  );
}

const slug = (s) => s.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
const names = [A === 'ink=0' ? 'Before' : A || 'default', B === '' ? 'After' : B];
try {
  for (const v of VIEWS) {
    if (only.length && !only.some((o) => v.name.startsWith(o))) continue;
    if (v.dev && !process.env.BASE) {
      console.log(`skipped "${v.name}": the viewers are only on the dev server (set BASE)`);
      continue;
    }
    const [a, b] = await Promise.all([still(v.url, A, v.size, v.frames), still(v.url, B, v.size, v.frames)]);
    writeFileSync(`${OUT}/${slug(v.name)}-a.png`, a);
    writeFileSync(`${OUT}/${slug(v.name)}-b.png`, b);
    for (const crop of v.crops) {
      const png = await pair(a, b, crop, names);
      writeFileSync(`${OUT}/${slug(v.name)}--${slug(crop[0])}.png`, Buffer.from(png, 'base64'));
    }
    console.log(`${v.name}: ${v.crops.length} close-ups`);
  }
} finally {
  await browser.close();
  if (server) await new Promise((res) => server.httpServer.close(res));
}
console.log(`Stills are in ${OUT}`);
