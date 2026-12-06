// Plays the real game with scripted input, advancing the simulation via a test hook.
// node tools/playtest.mjs <baseUrl> <out.png> [style]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');
const [base = 'http://localhost:5173/', out = 'tools/out/play.png', style = 'toon'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(`${base}?style=${style}&test=1`);
await page.waitForFunction(() => !!window.__sim);
const sim = (s) => page.evaluate((s) => window.__sim(s), s);
let r;
let hits = 0;
let maxWave = 0;
const kinds = new Set();
for (let i = 0; i < 260; i++) {
  // Aim at the nearest enemy, strafe, draw and release, dash sometimes.
  const k = ['w', 'd', 's', 'a'][Math.floor(i / 3) % 4];
  await page.keyboard.down(k);
  r = await sim(0);
  if (r.aim) await page.mouse.move(r.aim[0], r.aim[1]);
  else await page.mouse.move(640 + Math.cos(i) * 250, 400 + Math.sin(i) * 180);
  await page.mouse.down();
  r = await sim(0.5 + (i % 3) * 0.3);
  await page.mouse.up();
  if (i % 4 === 0) await page.keyboard.press('Space');
  r = await sim(0.15);
  await page.keyboard.up(k);
  maxWave = Math.max(maxWave, r.wave);
  r.kinds.forEach((x) => kinds.add(x));
  if (i % 20 === 0) console.log(i, JSON.stringify({ ...r, aim: undefined }));
  if (r.over) break;
}
await page.waitForTimeout(500);
await page.screenshot({ path: out });
console.log('errors:', errors.length ? errors.slice(0, 10) : 'none');
console.log('final', JSON.stringify(r), 'maxWave', maxWave, 'kinds seen', [...kinds].join(','));
await browser.close();
