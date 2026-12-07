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
// Bow curve: what a quarter, half, three-quarter and full draw do to a golem 3 m away.
await run('bow curve', new Function('arg', sim + `
  const out = [];
  for (const p of [0.12, 0.25, 0.5, 0.75, 1]) {
    g.clear(); tick(0.1);
    const e = g.spawn('golem', g.player.pos.x, g.player.pos.z + 3); e.stun = 30; e.yaw = Math.PI; // facing the archer
    tick(0.05);
    const a = g.fire(p, false, 0, 1); tick(0.5);
    out.push({ draw: p, reach: +a.range.toFixed(1), damage: +(e.type.hp - e.hp).toFixed(2) });
  }
  return out;
`), {});
// An archer who only runs in a steady circle: how much does one creature hurt it in 40 s?
// Set COMBAT.lead to 0 in the tuning panel to compare with creatures that aim at the archer.
for (const type of ['boar', 'spitter']) {
  await run(`circle runner, one ${type}`, new Function('arg', sim + `
    g.clear(); tick(0.1);
    if (g.flow && g.flow.holding) g.flow.skip();
    g.player.pos.set(6, 0, 0);
    g.spawn(arg.type, 0, 0);
    const move = (dx, dz) => {
      g.keys.clear();
      const f = dx * g.camFwd.x + dz * g.camFwd.z, r = dx * g.camRight.x + dz * g.camRight.z;
      if (f > 0.38) g.keys.add('w'); if (f < -0.38) g.keys.add('s'); if (r > 0.38) g.keys.add('d'); if (r < -0.38) g.keys.add('a');
    };
    const hp0 = g.player.hp; let hits = 0, last = hp0;
    for (let t = 0; t < 40; t += 1 / 60) {
      const px = g.player.pos.x, pz = g.player.pos.z, r = Math.hypot(px, pz) || 1;
      // Tangent of a 6 m circle around the glade's center, with a pull back onto it.
      move(-pz / r - (px / r) * (r - 6) * 0.5, px / r - (pz / r) * (r - 6) * 0.5);
      tick(1 / 60);
      if (g.player.hp < last) hits++;
      last = g.player.hp;
      if (g.player.hp <= 0) break;
    }
    g.keys.clear();
    return { lab: Object.keys(g.LAB).filter((k) => g.LAB[k]), hits, damage: Math.round(hp0 - g.player.hp) };
  `), { type });
}
await browser.close();
