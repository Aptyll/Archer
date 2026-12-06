// Screenshots of lab features in action. node tools/labshot.mjs <baseUrl> <outDir>
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');
const [base = 'http://localhost:4173/', out = '/tmp/lab'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('console', m.text()));
await page.goto(`${base}?test=1&seed=3&lab=all&hud=0`);
await page.waitForFunction(() => !!window.__g);
await page.evaluate(() => { document.getElementById('lab')?.classList.add('hidden'); });
const tick = `const g = window.__g; const tick = (s) => { for (let t = 0; t < s; t += 1 / 60) { g.camera.updateMatrixWorld(); g.state.time += 1 / 60; g.step(1 / 60); } };`;
// Bodies fly: a perfect arrow through a line of slimes with more behind.
console.log(await page.evaluate(new Function(tick + `
  g.clear(); tick(0.2);
  for (const [x, z] of [[0, 5], [0.2, 6.2], [-0.1, 7.3], [0.9, 8.4], [-0.8, 8.6], [0.1, 9.4], [1.4, 9.8]]) g.spawn(x > 0.5 ? 'purple' : 'small', g.player.pos.x + x, g.player.pos.z + z);
  tick(0.05);
  g.fire(1, true, 0, 1);
  tick(0.22);
  return JSON.stringify({ kills: g.state.kills, flying: g.enemies.filter((e) => e.fly).length, tally: g.state.tally });
`)));
await page.waitForTimeout(700);
await page.screenshot({ path: `${out}/bodies.png` });
// Bounce preview: hold a full draw aimed at the nearest rock.
console.log(await page.evaluate(new Function(tick + `
  g.clear(); tick(0.6);
  const c = g.world.colliders.filter((c) => c.h < 3).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];
  g.player.pos.set(c.x - 5, 0, c.z - 2.2);
  tick(0.3);
  const v = new g.THREE.Vector3(c.x - 0.3, g.ARROW.height, c.z - 0.45).project(g.camera);
  g.mouse.set(v.x, v.y);
  g.setMouseDown(true);
  tick(0.9);
  const v2 = new g.THREE.Vector3(c.x - 0.3, g.ARROW.height, c.z - 0.45).project(g.camera);
  g.mouse.set(v2.x, v2.y);
  tick(0.05);
  return JSON.stringify({ rock: [c.x, c.z, c.r], draw: g.player.draw });
`)));
await page.waitForTimeout(700);
await page.screenshot({ path: `${out}/bank.png` });
await browser.close();
