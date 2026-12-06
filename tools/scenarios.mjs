// Small scripted scenarios that probe one mechanic each. node tools/scenarios.mjs <baseUrl>
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');
const [base = 'http://localhost:4173/'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
async function run(name, fn, arg) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`${base}?test=1&seed=7&lab=${process.env.LABQ || ""}`);
  await page.waitForFunction(() => !!window.__g);
  console.log(name, JSON.stringify(await page.evaluate(fn, arg)));
  await page.close();
}
const sim = `const g = window.__g; const tick = (s) => { for (let t = 0; t < s; t += 1 / 60) { g.camera.updateMatrixWorld(); g.state.time += 1 / 60; g.step(1 / 60); } };`;

// One arrow into the front of a touching clump: how many die, and how far do survivors fly?
await run('clump, one tap arrow', new Function('arg', sim + `
  g.clear(); tick(0.1);
  const es = [];
  for (const [x, z] of [[0, 6], [0.9, 6.2], [-0.9, 6.2], [0, 7], [0.9, 7.1], [-0.9, 7.1]]) es.push(g.spawn(arg.type, g.player.pos.x + x, g.player.pos.z + z));
  tick(0.05);
  const before = g.state.kills;
  g.fire(arg.power, arg.perfect, 0, 1);
  tick(1.2);
  return { type: arg.type, power: arg.power, perfect: arg.perfect, kills: g.state.kills - before, alive: g.enemies.filter((e) => !(e.dying >= 0)).length, tally: g.state.tally, spread: g.enemies.map((e) => +Math.hypot(e.pos.x - g.player.pos.x, e.pos.z - g.player.pos.z).toFixed(1)) };
`), { type: 'small', power: 0.2, perfect: false });
await run('clump, one perfect arrow', new Function('arg', sim + `
  g.clear(); tick(0.1);
  for (const [x, z] of [[0, 6], [0.9, 6.2], [-0.9, 6.2], [0, 7], [0.9, 7.1], [-0.9, 7.1]]) g.spawn(arg.type, g.player.pos.x + x, g.player.pos.z + z);
  tick(0.05);
  const before = g.state.kills;
  g.fire(1, true, 0, 1);
  tick(1.2);
  return { type: arg.type, kills: g.state.kills - before, alive: g.enemies.filter((e) => !(e.dying >= 0)).length, tally: g.state.tally, spread: g.enemies.map((e) => +Math.hypot(e.pos.x - g.player.pos.x, e.pos.z - g.player.pos.z).toFixed(1)) };
`), { type: 'purple' });
// Focus streak: a streak alive at wave clear should still be alive 6 s later with nothing alive.
await run('focus across an empty glade', new Function('arg', sim + `
  g.clear(); tick(0.1);
  g.spawn('small', g.player.pos.x, g.player.pos.z + 6); tick(0.05);
  g.fire(1, true, 0, 1); tick(0.5);
  const after = g.state.focus;
  tick(6);
  return { focusAfterPerfectKill: after, focusSixSecondsLater: g.state.focus };
`), {});
// Snap shot: reach and knockback of a shot under half draw.
await run('snap shot', new Function('arg', sim + `
  g.clear(); tick(0.1);
  const near = g.spawn('purple', g.player.pos.x, g.player.pos.z + 6);
  const far = g.spawn('purple', g.player.pos.x + 3, g.player.pos.z + 9);
  tick(0.05);
  const z0 = near.pos.z;
  g.fire(0.3, false, 0, 1); tick(0.4);
  g.fire(0.3, false, 3, 9); tick(0.6);
  return { nearHp: near.hp, nearPushed: +(near.kb.length()).toFixed(2), farHp: far.hp, nock: g.TUNE ? undefined : undefined };
`), {});
await browser.close();
