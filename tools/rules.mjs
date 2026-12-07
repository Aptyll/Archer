// Trial rules check: the numbers that set how hard the trial is (RULES in src/trial.js)
// do what they say, for the hunter and for the AI teammates.
//
//   npm run build && node tools/rules.mjs [baseUrl]
//
// It runs with the AI teammates on (?test=1&party=1) and turns each rule by hand, so it
// checks the rule, not today's value: Noah tunes the values. Game time is stepped, so a
// slow machine changes nothing. It says nothing about how hard the trial feels;
// tools/bots.mjs measures that.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

let [base] = process.argv.slice(2);
let server = null;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4185, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}

// Runs inside the page.
function suite() {
  const g = window.__g;
  const { hunters, party, state, enemies, thorns, arrows, TUNE } = g;
  const player = hunters[0];
  const rules = party.rules;
  const DT = 1 / 60;
  const results = [];
  const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail });
  const round = (x, n = 2) => Math.round(x * 10 ** n) / 10 ** n;
  const members = () => party.members;
  const tank = () => members().find((m) => m.role === 'tank');
  // No wave arrives while a scenario runs.
  const calm = () => {
    state.phase = 'intermission';
    state.phaseT = 1e9;
  };
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      calm();
      state.time += DT;
      g.step(DT);
    }
  };
  const clear = () => {
    for (const e of enemies) e.dead = true;
    for (const t of thorns) t.age = 99;
    while (arrows.list.length) arrows.remove(0);
    g.keys.clear();
    g.setMouseDown(false);
    player.vel.set(0, 0, 0);
    player.hp = TUNE.maxHp;
    player.invuln = 1e9;
    for (const m of members()) {
      m.hp = m.maxHp;
      m.shield = 0;
      m.hot = 0;
    }
    tick(2);
  };
  const place = (type, x, z) => {
    const e = g.spawn(type, x, z);
    e.spawn = 1;
    return e;
  };
  const start = { ...rules };
  const set = (o) => Object.assign(rules, start, o);

  check('the trial has rules and the party follows the same ones', ['hurt', 'tough', 'allyHeal', 'hold', 'pickups', 'heal'].every((k) => typeof rules[k] === 'number') && members().length === 2, `hurt ${rules.hurt}, tough ${rules.tough}, teammate healing ${rules.allyHeal}, hold ${rules.hold}, pick-ups ${rules.pickups}, healing between waves ${rules.heal}; ${members().length} teammates`);

  // ---- hurt: what a creature's hit costs the hunter and a teammate ----
  const contactCost = (hurt) => {
    set({ hurt });
    clear();
    for (const m of members()) m.pos.set(-15, 0, -15);
    player.pos.set(8, 0, 8);
    tick(2);
    const e = place('small', 8.3, 8);
    player.invuln = 0;
    const before = player.hp;
    let cost = 0;
    for (let i = 0; i < 240 && !cost; i++) {
      tick();
      cost = before - player.hp;
    }
    e.dead = true;
    return { cost, base: e.type.contact };
  };
  const h1 = contactCost(1);
  const h2 = contactCost(2);
  check('hurt scales what a creature\'s hit costs the hunter', h1.cost === h1.base && h2.cost === 2 * h1.base, `a slime's touch (${h1.base}) costs ${h1.cost} at 1 and ${h2.cost} at 2`);

  const allyCost = (hurt) => {
    set({ hurt });
    clear();
    const m = tank();
    m.invuln = 0;
    const before = m.hp;
    party.damage(m, 20, null);
    return before - m.hp;
  };
  const a1 = allyCost(1);
  const a2 = allyCost(2);
  check('hurt scales what a hit costs a teammate too', a1 > 0 && Math.abs(a2 - 2 * a1) < 0.01, `a 20 damage hit costs the tank ${round(a1)} at 1 and ${round(a2)} at 2 (after its armor)`);

  // ---- tough: health of creatures that are not slimes ----
  const hpOf = (type, tough) => {
    set({ tough });
    clear();
    const e = place(type, 12, 12);
    const hp = e.hp;
    e.dead = true;
    return hp;
  };
  const b1 = hpOf('boar', 1);
  const b2 = hpOf('boar', 2);
  const s1 = hpOf('small', 1);
  const s2 = hpOf('small', 2);
  check('tough scales the health of tough creatures and leaves slimes alone', Math.abs(b2 - 2 * b1) < 0.01 && s1 === s2, `boar ${round(b1)} to ${round(b2)}, small slime ${s1} to ${s2}`);

  // ---- allyHeal: how much of a teammate's healing lands ----
  const biggestHeal = (allyHeal) => {
    set({ allyHeal });
    clear();
    player.pos.set(0, 0, 0);
    for (const m of members()) {
      m.pos.set(1.5, 0, 1.5);
      if (m.cd) m.cd.heal = 0;
    }
    player.hp = 30;
    player.shield = 0;
    let best = 0;
    let last = player.hp;
    for (let i = 0; i < 600; i++) {
      tick();
      // A shield counts as healing that landed.
      const now = player.hp + (player.shield || 0);
      best = Math.max(best, now - last);
      last = now;
      if (i % 120 === 119) {
        player.hp = 30;
        player.shield = 0;
        last = 30;
      }
    }
    return best;
  };
  const heal1 = biggestHeal(1);
  const heal2 = biggestHeal(0.5);
  check('allyHeal scales how much a teammate\'s heal restores', heal1 > 3 && Math.abs(heal2 / heal1 - 0.5) < 0.12, `the healer's largest single heal: ${round(heal1)} at 1, ${round(heal2)} at 0.5`);

  // ---- hold: how fast the tank builds threat on what it fights ----
  const threatAfter = (hold) => {
    set({ hold });
    clear();
    const t = tank();
    player.pos.set(-18, 0, -18);
    for (const m of members()) if (m !== t) m.pos.set(-16, 0, -16);
    t.pos.set(6, 0, 6);
    const e = place('golem', 7.5, 6);
    let threat = 0;
    for (let i = 0; i < 480; i++) {
      t.hp = t.maxHp;
      tick();
      threat = (e.threat && e.threat.get(t)) || threat;
    }
    e.dead = true;
    return threat;
  };
  const t1 = threatAfter(1);
  const t2 = threatAfter(0.5);
  check('hold scales how fast the tank draws a creature onto itself', t1 > 0 && t2 > 0 && t2 / t1 > 0.3 && t2 / t1 < 0.75, `the tank's threat on a golem after 8 s: ${round(t1)} at 1, ${round(t2)} at 0.5`);

  // ---- heal: health recovered between waves ----
  {
    set({ heal: 0.4, allyHeal: 0 }); // the healer adds nothing, so the heal is read alone
    clear();
    for (const m of members()) m.pos.set(-15, 0, -15);
    player.pos.set(0, 0, 0);
    state.waveHit = false;
    // Let one wave arrive, then clear it.
    state.phase = 'intermission';
    state.phaseT = 0.05;
    let guard = 0;
    while ((state.phase !== 'fight' || state.toSpawn > 0 || !enemies.length) && guard++ < 3600) {
      state.time += DT;
      g.step(DT);
      player.invuln = 1e9;
      state.waveHit = false;
    }
    window.__killAll();
    player.hp = 50;
    player.hot = 0;
    for (let i = 0; i < 240 && state.phase === 'fight'; i++) {
      state.time += DT;
      g.step(DT);
    }
    const got = player.hp - 50;
    check('heal scales the health recovered between waves', state.phase === 'intermission' && Math.abs(got - 10) < 0.01, `a clean wave gives 25, at 0.4 the hunter got ${round(got)}`);
  }

  // ---- pickups: a hunter is picked up this many times, then a fall ends the run ----
  {
    set({ pickups: 1 });
    clear();
    // The teammates stand far off while the slime does its work, so neither a heal nor
    // a kill gets in its way; then they are put next to the fallen hunter.
    const fall = () => {
      player.pos.set(0, 0, 0);
      for (const m of members()) m.pos.set(-14, 0, -14);
      tick(2);
      player.invuln = 0;
      player.shield = 0;
      player.hp = 1;
      const e = place('small', 0.3, 0);
      for (let i = 0; i < 480 && !player.downed && !state.over; i++) {
        for (const m of members()) m.pos.set(-14, 0, -14);
        tick();
      }
      e.dead = true;
    };
    fall();
    const downFirst = !!player.downed && !state.over;
    const left = party.pickupsLeft(player);
    for (const m of members()) m.pos.set(1.2, 0, 1.2);
    for (let i = 0; i < 900 && player.downed && !state.over; i++) tick();
    const backUp = !player.downed && player.hp > 0 && !state.over;
    fall();
    check('one pick-up per run: the first fall is picked up, the second ends the run', downFirst && left === 0 && backUp && state.over, `first fall: down ${downFirst}, pick-ups left ${left}, back on their feet ${backUp}; second fall ends the run ${state.over}`);
  }
  return { results };
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const results = [];
const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail });
const open = async (query) => {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
  page.setDefaultNavigationTimeout(120000); // a load can cross Playwright's 30 s on a slow runner
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const from = m.location().url || '';
    if (from && !from.startsWith(base)) return;
    errors.push(`console error: ${m.text()}`);
  });
  await page.goto(`${base}?${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__g && window.__sim && window.__g.party, null, { timeout: 60000 });
  return page;
};

try {
  const page = await open('test=1&party=1&warmup=0&seed=7');
  const out = await page.evaluate(suite);
  results.push(...out.results);
  await page.close();

  // A measurement can override a rule in the address, under the test hook only.
  const page2 = await open('test=1&party=1&warmup=0&rules=hurt:1,pickups:3');
  const over = await page2.evaluate(() => ({ hurt: window.__g.party.rules.hurt, pickups: window.__g.party.rules.pickups }));
  check('?rules= overrides a rule for a measurement', over.hurt === 1 && over.pickups === 3, `hurt ${over.hurt}, pick-ups ${over.pickups}`);
  await page2.close();
} catch (e) {
  errors.push(`the check itself failed: ${e.message}`);
}

await browser.close();
if (server) await new Promise((res) => server.httpServer.close(res));

for (const x of results) console.log(`${x.pass ? 'PASS' : 'FAIL'}  ${x.name}\n      ${x.detail}`);
for (const e of errors) console.log(`ERROR ${e}`);
const failed = results.filter((x) => !x.pass).length;
console.log(`\n${results.length - failed} of ${results.length} trial rule checks passed.`);
process.exit(failed || errors.length ? 1 : 0);
