// Screenshots of the lab features in action. node tools/labshot.mjs <baseUrl> <outDir>
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');
const [base = 'http://localhost:4173/', out = '/tmp/lab'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('console', m.text()));
await page.goto(`${base}?test=1&seed=3&lab=all&wave=3`);
await page.waitForFunction(() => !!window.__g);
// Stand still until a slime is mid-tell, then capture.
const r = await page.evaluate(() => {
  const g = window.__g;
  for (let i = 0; i < 60 * 40; i++) {
    g.camera.updateMatrixWorld();
    g.state.time += 1 / 60;
    g.step(1 / 60);
    const l = g.enemies.find((e) => e.lunge && e.lunge.phase === 0 && e.lunge.t > 0.25);
    if (l) return { t: i / 60, n: g.enemies.length, hp: g.player.hp };
  }
  return null;
});
console.log('tell at', JSON.stringify(r));
await page.keyboard.press('l');
await page.waitForTimeout(600);
await page.screenshot({ path: `${out}/tell.png` });
await browser.close();
