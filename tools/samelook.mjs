// Same-look check: proves that a faster render path draws the same picture.
//
//   npm run samelook                 the path in use (?fast=0) against the experiments (?fast=1), every view
//   node tools/samelook.mjs A B      compare any two query strings on the default view
//   OUT=dir node tools/samelook.mjs  also write a.png, b.png and a difference image per view
//
// Each view is loaded with fixed dice and a clock that counts frames, and its
// frame loop is stopped after a fixed number of frames, so two loads of the same
// build give the same frame on any machine.
// The first row compares the old path with itself: it must be 0, or the stills are
// not repeatable and nothing below it means anything.
//
// The cloud has no graphics card, so this runs on a software renderer. That is
// fine for "is it the same picture": the shaders and the maths are the same ones.
// It exits 1 when any view differs by more than LIMIT levels (of 255) anywhere.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

const LIMIT = Number(process.env.LIMIT ?? 1);
// Frames before the freeze: a staged still is ready after 45, the title has faded in by 90.
const framesFor = (query) => (query.includes('shot=1') ? 50 : 100);
const OUT = process.env.OUT || '';
const [argA, argB] = process.argv.slice(2);

const { preview } = await import('vite');
const server = await preview({ logLevel: 'error', preview: { port: 4177, host: '127.0.0.1' } });
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

// Views: the play view, zoomed out and in, the title shot, the glade with fog
// and clouds off (so the shadows are not dimmed by anything), and the phone
// preset (a smaller shadow map and fewer samples through the same code).
const VIEWS = [
  ['play view', 'shot=1&hud=0'],
  ['zoomed out', 'shot=1&hud=0&zoom=0.7'],
  ['zoomed in', 'shot=1&hud=0&zoom=1.6'],
  ['no fog, no clouds', 'shot=1&hud=0&fog=0&atmo=cloudShade:0,rimShade:0'],
  ['low sun, long shadows', 'shot=1&hud=0&fog=0&atmo=sunElevation:18,cloudShade:0'],
  ['title shot', 'title=hold'],
  ['phone preset', 'shot=1&hud=0&quality=mobile'],
];

async function still(query, size = { width: 1280, height: 720 }) {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  // Two loads must draw the same frame, however busy this machine is. So every
  // load gets the same dice, a clock that counts frames instead of seconds, and
  // the frame loop stops for good after FRAMES frames.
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
        // Fresh dice every frame: three rolls them for the id of each object it
        // makes, so a path that builds one more texture must not shift the game's rolls.
        a = 1234567 + n * 7919;
        cb(now());
      });
    performance.now = now;
    Date.now = () => 1.7e12 + now();
    // A fresh headless page gets one made-up mouse move to its top-left corner,
    // sometimes before the still is staged and sometimes after, which moves the
    // aim and with it the camera. No input reaches the game here.
    for (const type of ['pointermove', 'mousemove', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'wheel']) addEventListener(type, (e) => e.stopImmediatePropagation(), true);
  }, framesFor(query));
  await page.goto(`${base}?${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__frozen === true, null, { timeout: 600000, polling: 250 });
  await page.waitForTimeout(1500); // page fades (the title) run on the real clock
  const png = await page.screenshot();
  await page.close();
  if (errors.length) throw new Error(`${query}: ${errors[0]}`);
  return png;
}

// Decode and compare inside a blank page, so no image library is needed.
const bench = await browser.newPage();
async function compare(a, b) {
  return bench.evaluate(
    async ([a64, b64]) => {
      const load = async (s) => {
        const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob());
        const c = new OffscreenCanvas(img.width, img.height);
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(img, 0, 0);
        return g.getImageData(0, 0, img.width, img.height);
      };
      const A = await load(a64);
      const B = await load(b64);
      const n = A.width * A.height;
      const out = new ImageData(A.width, A.height);
      let differ = 0;
      let over1 = 0;
      let max = 0;
      let sum = 0;
      for (let i = 0; i < n; i++) {
        let d = 0;
        for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(A.data[i * 4 + k] - B.data[i * 4 + k]));
        if (d > 0) differ++;
        if (d > 1) over1++;
        if (d > max) max = d;
        sum += d;
        // Difference image: grey copy of the picture, differences in magenta.
        const l = (A.data[i * 4] + A.data[i * 4 + 1] + A.data[i * 4 + 2]) / 6;
        out.data.set(d ? [255, 0, 255, 255] : [l, l, l, 255], i * 4);
      }
      const c = new OffscreenCanvas(A.width, A.height);
      c.getContext('2d').putImageData(out, 0, 0);
      const blob = await c.convertToBlob({ type: 'image/png' });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return { pixels: n, differ, over1, max, mean: sum / n, diff: btoa(bin) };
    },
    [a.toString('base64'), b.toString('base64')]
  );
}

const rows = [];
let bad = false;
async function row(name, qa, qb) {
  const [a, b] = [await still(qa), await still(qb)];
  const r = await compare(a, b);
  if (OUT) {
    mkdirSync(OUT, { recursive: true });
    const slug = name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    writeFileSync(`${OUT}/${slug}-a.png`, a);
    writeFileSync(`${OUT}/${slug}-b.png`, b);
    writeFileSync(`${OUT}/${slug}-diff.png`, Buffer.from(r.diff, 'base64'));
  }
  rows.push({ view: name, 'pixels that differ': r.differ, 'by more than 1': r.over1, 'largest difference (of 255)': r.max, share: ((r.differ / r.pixels) * 100).toFixed(4) + '%' });
  return r;
}

try {
  if (argA !== undefined && argB !== undefined) {
    const r = await row(`${argA}  vs  ${argB}`, `shot=1&hud=0&${argA}`, `shot=1&hud=0&${argB}`);
    bad = r.max > LIMIT;
  } else {
    const self = await row('repeatable? (old path twice)', `${VIEWS[0][1]}&fast=0`, `${VIEWS[0][1]}&fast=0`);
    if (self.max > 0) {
      console.table(rows);
      console.error('SAMELOOK: two loads of the same view differ, so the stills are not repeatable. Fix that first.');
      process.exitCode = 1;
    } else {
      for (const [name, q] of VIEWS) {
        const r = await row(name, `${q}&fast=0`, `${q}&fast=1`);
        if (r.max > LIMIT) bad = true;
      }
    }
  }
} finally {
  await browser.close();
  await new Promise((res) => server.httpServer.close(res));
}
console.table(rows);
if (bad) {
  console.error(`SAMELOOK FAIL: a view differs by more than ${LIMIT} levels of 255.`);
  process.exitCode = 1;
} else if (!process.exitCode) console.log(`Same look: no pixel differs by more than ${LIMIT} of 255 levels.`);
