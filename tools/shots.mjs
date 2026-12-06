// Renders concept shots of each art style: node tools/shots.mjs <baseUrl> <outDir>
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');
import fs from 'node:fs';

const base = process.argv[2] || 'http://localhost:5173/';
const out = process.argv[3] || 'tools/out';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = [
  { name: 'wide', zoom: 1, w: 1600, h: 900 },
  { name: 'close', zoom: 2.3, w: 1200, h: 900 },
];
for (const style of (process.argv[4] || 'lowpoly,toon,pastel').split(',')) {
  for (const s of shots) {
    const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 1 });
    const logs = [];
    page.on('console', (m) => logs.push(m.type() + ': ' + m.text()));
    page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
    await page.goto(`${base}?style=${style}&shot=1&zoom=${s.zoom}`);
    try {
      await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
    } catch (e) {
      console.log('timeout', style, s.name);
    }
    await page.screenshot({ path: `${out}/${style}-${s.name}.png` });
    if (logs.length) console.log(style, s.name, logs.slice(0, 8).join('\n'));
    await page.close();
  }
}
await browser.close();
console.log('done');
