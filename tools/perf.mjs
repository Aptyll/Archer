// Render cost report: counts WebGL draw calls and triangles per frame by wrapping the
// WebGL draw functions from outside the game, so no game code is involved.
//
//   npm run build && node tools/perf.mjs [baseUrl] [maxDrawCalls] [maxTriangles]
//
// Cloud runs use software rendering, so this cannot measure frame rate. Draw calls and
// triangles are the same on every machine, which makes them a usable budget: with
// limits given, the script exits 1 when the busiest frame goes over.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

let [base, maxDraws, maxTris] = process.argv.slice(2);
let server = null;
if (!base || base === '-') {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4174, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
await page.addInitScript(() => {
  const stats = { draws: 0, tris: 0 };
  window.__gl = stats;
  const TRI = 4;
  const wrap = (proto, name, count, inst) => {
    const orig = proto[name];
    if (!orig) return;
    proto[name] = function (...a) {
      stats.draws++;
      if (a[0] === TRI) stats.tris += Math.floor(count(a) / 3) * (inst ? inst(a) : 1);
      return orig.apply(this, a);
    };
  };
  for (const proto of [window.WebGL2RenderingContext?.prototype, window.WebGLRenderingContext?.prototype]) {
    if (!proto) continue;
    wrap(proto, 'drawArrays', (a) => a[2]);
    wrap(proto, 'drawElements', (a) => a[1]);
    wrap(proto, 'drawArraysInstanced', (a) => a[2], (a) => a[3]);
    wrap(proto, 'drawElementsInstanced', (a) => a[1], (a) => a[4]);
  }
});

// Measure one rendered frame: reset the counters, wait for two frames, read them.
const frameCost = () =>
  page.evaluate(
    () =>
      new Promise((res) => {
        requestAnimationFrame(() => {
          window.__gl.draws = 0;
          window.__gl.tris = 0;
          requestAnimationFrame(() => res({ draws: window.__gl.draws, tris: window.__gl.tris }));
        });
      })
  );

// QUERY adds URL hooks, for example QUERY=quality=mobile for the phone preset.
await page.goto(`${base}?test=1${process.env.QUERY ? `&${process.env.QUERY}` : ''}`, { waitUntil: 'load' });
await page.waitForFunction(() => typeof window.__sim === 'function');
await page.waitForTimeout(500);
const rows = [];
rows.push({ scene: 'empty glade', enemies: 0, ...(await frameCost()) });

// Let enemies build up without fighting back so the scene gets busy, sampling as it goes.
let peak = rows[0];
for (let i = 0; i < 12; i++) {
  const r = await page.evaluate(() => window.__sim(4));
  const cost = { scene: `after ${(i + 1) * 4} s`, enemies: r.enemies, ...(await frameCost()) };
  rows.push(cost);
  if (cost.draws > peak.draws) peak = cost;
  if (r.over) break;
}
await browser.close();
if (server) await new Promise((res) => server.httpServer.close(res));

console.table(rows);
console.log(JSON.stringify({ peakDrawCalls: peak.draws, peakTriangles: Math.max(...rows.map((r) => r.tris)), atEnemies: peak.enemies }));
let bad = false;
if (maxDraws && peak.draws > Number(maxDraws)) {
  console.error(`PERF FAIL: ${peak.draws} draw calls in one frame, budget is ${maxDraws}`);
  bad = true;
}
const peakTris = Math.max(...rows.map((r) => r.tris));
if (maxTris && peakTris > Number(maxTris)) {
  console.error(`PERF FAIL: ${peakTris} triangles in one frame, budget is ${maxTris}`);
  bad = true;
}
process.exit(bad ? 1 : 0);
