// Perk check: pick 1 of 3 after each cleared wave (src/perks.js) does what it says.
//
//   npm run build && node tools/perks.mjs [baseUrl]
//
// Runs under ?test=1&perks=1 (perks are off under the test hook otherwise, so the other
// checks see the plain game). Game time is stepped, so a slow machine changes nothing.
// It checks the rules, not the values: tune the numbers in PERKS freely.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

let [base] = process.argv.slice(2);
let server = null;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4186, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}

// Runs inside the page.
async function suite() {
  const g = window.__g;
  const P = window.__perks;
  const { THREE, keys, mouse, player, enemies, thorns, state, TUNE, camera, arrows, ARROW } = g;
  const { perks, ui } = P;
  const DT = 1 / 60;
  const v = new THREE.Vector3();
  const results = [];
  const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail });
  const round = (x, n = 2) => Math.round(x * 10 ** n) / 10 ** n;
  let aim = null;
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      if (aim) {
        camera.updateMatrixWorld();
        v.set(aim[0], ARROW.height, aim[1]).project(camera);
        mouse.set(v.x, v.y);
      }
      state.time += DT;
      g.step(DT);
    }
  };
  const hold = () => {
    state.phase = 'intermission';
    state.phaseT = 1e9;
    state.toSpawn = 0;
    state.perkAt = 0;
  };
  const reset = () => {
    if (g.flow && g.flow.holding) g.flow.skip();
    ui.close();
    aim = null;
    keys.clear();
    g.setMouseDown(false);
    for (const e of enemies) e.dead = true;
    for (const t of thorns) t.age = 99;
    while (arrows.list.length) arrows.remove(0);
    hold();
    player.pos.set(0, 0, 0);
    player.vel.set(0, 0, 0);
    player.hp = TUNE.maxHp;
    player.invuln = 1e9;
    tick(3);
  };
  const setPerks = (lv) => {
    perks.reset();
    for (const [id, n] of Object.entries(lv)) for (let i = 0; i < n; i++) perks.take(id);
    P.apply();
  };
  const place = (type, x, z) => {
    const e = g.spawn(type, x, z);
    e.spawn = 1;
    return e;
  };
  const shoot = (full = true) => {
    const before = new Set(arrows.list);
    g.setMouseDown(true);
    for (let i = 0; i < 900; i++) {
      tick();
      if (player.draw >= 1 && (!full || player.fullAge > ARROW.perfectWindow + 0.05)) break;
    }
    g.setMouseDown(false);
    tick();
    return arrows.list.filter((a) => !before.has(a));
  };

  // ---- the pick opens after a cleared wave, and only once the clear has had a beat ----
  reset();
  setPerks({});
  state.phase = 'fight';
  state.toSpawn = 0;
  state.wave = Math.max(1, state.wave);
  tick(1); // nothing alive and nothing to come: the wave clears
  const cleared = state.phase === 'intermission' && state.perkAt > 0;
  const earlyOpen = ui.open;
  tick(90);
  const el = document.querySelector('.perk-ui');
  const offer = ui.offer || [];
  check('a cleared wave offers three different perks after a beat', cleared && !earlyOpen && ui.open && offer.length === 3 && new Set(offer).size === 3 && el && !el.classList.contains('hidden') && el.querySelectorAll('.perk-pick').length === 3, `cleared ${cleared}, open at once ${earlyOpen}, open after 1.5 s ${ui.open}, offer ${offer.join(', ')}`);

  // While it is open the run stops (frame() gives the step no time) and number keys pick.
  const t0 = state.time;
  await new Promise((r) => setTimeout(r, 300));
  const frozen = state.time === t0;
  const want = offer[1];
  window.dispatchEvent(new KeyboardEvent('keydown', { key: '2' }));
  check('the run waits on the pick, and a number key takes that perk', frozen && !ui.open && perks.level(want) === 1, `time still ${frozen}; picked ${want} at level ${perks.level(want)}, screen closed ${!ui.open}`);

  // ---- offers: only perks that can still level up ----
  setPerks({ split: 2, pierce: 1, ward: 1 });
  let maxedOffered = false;
  for (let i = 0; i < 200; i++) if (perks.offer().some((id) => id === 'split' || id === 'pierce' || id === 'ward')) maxedOffered = true;
  check('a perk at its top level is never offered again', !maxedOffered, `200 offers, a maxed perk offered: ${maxedOffered}`);

  // ---- stats ----
  setPerks({});
  const base = { draw: TUNE.drawTime, speed: TUNE.topSpeed, hp: TUNE.maxHp, roll: TUNE.rollCooldown };
  setPerks({ quick: 1, fleet: 1, heart: 2 });
  const got = { draw: TUNE.drawTime, speed: TUNE.topSpeed, hp: TUNE.maxHp, roll: TUNE.rollCooldown };
  setPerks({});
  const back = { draw: TUNE.drawTime, speed: TUNE.topSpeed, hp: TUNE.maxHp };
  check('Quickdraw, Fleet Foot and Heartwood change the numbers and undo cleanly', round(got.draw / base.draw) === 0.85 && round(got.speed / base.speed) === 1.06 && got.hp === base.hp + 40 && got.roll < base.roll && round(back.draw, 4) === round(base.draw, 4) && round(back.speed, 4) === round(base.speed, 4) && back.hp === base.hp, `draw ${round(base.draw)} to ${round(got.draw)} s, speed ${round(base.speed)} to ${round(got.speed)}, health ${base.hp} to ${got.hp}, roll ${round(base.roll)} to ${round(got.roll)}; after reset draw ${round(back.draw)}, speed ${round(back.speed)}, health ${back.hp}`);

  // ---- Split Arrows: more arrows, half damage on the side ones ----
  reset();
  setPerks({ split: 1 });
  aim = [0, 8];
  tick(5);
  const shot = shoot();
  const main = shot.find((a) => !a.split);
  const side = shot.filter((a) => a.split);
  check('Split Arrows I fires two extra arrows at half damage', shot.length === 3 && side.length === 2 && main && side.every((a) => round(a.dmg) === round(main.dmg / 2)), `${shot.length} arrows, side damage ${side.map((a) => round(a.dmg)).join(', ')} against ${main ? round(main.dmg) : '-'}`);

  // ---- Keen Edge: more damage on the same shot ----
  const hitFor = (lv) => {
    reset();
    setPerks(lv);
    const e = place('golem', 0, 7);
    e.hp = 999;
    e.type = Object.assign({}, e.type, { hp: 999 });
    aim = [0, 7];
    tick(5);
    const before = e.hp;
    shoot(false);
    for (let i = 0; i < 90 && e.hp === before; i++) tick();
    return before - e.hp;
  };
  const plain = hitFor({});
  const keen = hitFor({ keen: 1 });
  check('Keen Edge I: the same arrow deals 20% more', plain > 0 && round(keen / plain) === 1.2, `plain ${round(plain)}, keen ${round(keen)}`);

  // ---- Sunfire Tips: a hit burns for 3 s ----
  reset();
  setPerks({ sunfire: 2 });
  const burnt = place('golem', 0, 9);
  burnt.hp = 999;
  burnt.type = Object.assign({}, burnt.type, { hp: 999 });
  perks.onHit(burnt);
  const b0 = burnt.hp;
  tick(Math.round(3.4 / DT));
  check('Sunfire Tips II: a hit burns for 2 damage a second over 3 s', round(b0 - burnt.hp) === 6 && perks.burning.size === 0, `lost ${round(b0 - burnt.hp)} health in 3.4 s, still burning ${perks.burning.size}`);

  // ---- Seedburst and Sap Drinker: a kill hurts its neighbours and heals ----
  reset();
  setPerks({ seeds: 1, sap: 2 });
  const prey = place('small', 0, 6);
  prey.hp = 0.01;
  prey.stun = 99; // both stay put while the bow is drawn
  const near = place('golem', 1.2, 6.5);
  near.stun = 99;
  near.hp = 999;
  near.type = Object.assign({}, near.type, { hp: 999 });
  player.hp = 50;
  const n0 = near.hp;
  aim = [0, 6];
  tick(3);
  shoot(false);
  for (let i = 0; i < 120 && !(prey.dying >= 0 || prey.dead); i++) tick();
  tick(10);
  check('Seedburst I and Sap Drinker II: a kill deals 2 nearby and heals 2', (prey.dying >= 0 || prey.dead) && round(n0 - near.hp) >= 2 && player.hp === 52, `prey killed ${prey.dying >= 0 || prey.dead}, neighbour lost ${round(n0 - near.hp)}, hunter health 50 to ${player.hp}`);

  // ---- Moss Ward: one free hit each wave ----
  reset();
  setPerks({ ward: 1 });
  state.phase = 'intermission';
  state.phaseT = 0;
  state.wave = 1;
  tick(1);
  check('Moss Ward: the next wave starts with one hit ignored', state.bulwark >= 1, `bulwark ${state.bulwark} at the start of wave ${state.wave}`);

  return { results };
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const results = [];
const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
  page.setDefaultNavigationTimeout(120000);
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const from = m.location().url || '';
    if (from && !from.startsWith(base)) return;
    errors.push(`console error: ${m.text()}`);
  });
  await page.goto(`${base}?test=1&perks=1&warmup=0&seed=7`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__g && window.__perks, null, { timeout: 60000 });
  const out = await page.evaluate(suite);
  results.push(...out.results);

  // A new run (R on the end card) starts with no perks.
  const fresh = await page.evaluate(() => {
    const { perks } = window.__perks;
    perks.take('keen');
    window.__g.state.over = true;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' }));
    return { taken: perks.taken.length, over: window.__g.state.over };
  });
  check('a new run starts with no perks', fresh.taken === 0 && !fresh.over, `perks after restart ${fresh.taken}, run over ${fresh.over}`);

  if (process.env.SHOT) {
    await page.evaluate(() => {
      const { perks, ui } = window.__perks;
      perks.reset();
      perks.take('sunfire');
      perks.take('heart');
      ui.show(['split', 'sunfire', 'seeds'], 3);
    });
    await page.waitForTimeout(800);
    await page.screenshot({ path: process.env.SHOT });
  }
  await page.close();
} catch (e) {
  errors.push(`the check itself failed: ${e.message}`);
}

await browser.close();
if (server) await new Promise((res) => server.httpServer.close(res));

for (const x of results) console.log(`${x.pass ? 'PASS' : 'FAIL'}  ${x.name}\n      ${x.detail}`);
for (const e of errors) console.log(`ERROR ${e}`);
const failed = results.filter((x) => !x.pass).length;
console.log(`\n${results.length - failed} of ${results.length} perk checks passed.`);
process.exit(failed || errors.length ? 1 : 0);
