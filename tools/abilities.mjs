// Ability checks: one scripted scenario per ability in the pool (src/abilities.js), the
// rules every ability shares (cooldown, buffer, no cast mid-roll, a cast does not break
// a draw, the perfect-hit refund), the rules of choosing (which slot takes what, a swap,
// a change mid-fight starts on cooldown, the choice is remembered), the second hunter,
// and then the real keys: Q, E and R cast, K opens the skill book, a card is equipped
// with the mouse and with a key, Escape closes, the choice survives a reload, and R on
// the end card only restarts once the card has been up for a moment.
//
//   npm run build && node tools/abilities.mjs [baseUrl]
//
// It checks each rule against the numbers in ABIL as they are in the build, so tuning a
// number never breaks it. It cannot judge feel, balance or how an effect looks.
// Needs the bot hook (window.__g under ?test=1). It exits 1 when a check fails.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

let [base] = process.argv.slice(2);
let server = null;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4183, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}

// Runs inside the page.
function suite() {
  const g = window.__g;
  if (!g || !g.abilities) return { skipped: 'window.__g.abilities is missing (no abilities in this build)' };
  const { THREE, keys, mouse, player, enemies, thorns, state, TUNE, camera, arrows, ARROW, world, abilities, ABIL, COMBAT, hunters } = g;
  const POOL = abilities.POOL;
  const DT = 1 / 60;
  const v = new THREE.Vector3();
  const results = [];
  const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail });
  const round = (x, n = 2) => Math.round(x * 10 ** n) / 10 ** n;
  const near = (a, b, tol = 0.011) => Math.abs(a - b) <= tol;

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
  const secs = (s) => tick(Math.round(s / DT));

  const reset = (px = 0, pz = 0) => {
    if (g.flow && g.flow.holding) g.flow.skip();
    aim = null;
    keys.clear();
    g.setMouseDown(false);
    for (const e of enemies) e.dead = true;
    for (const t of thorns) t.age = 99;
    while (arrows.list.length) arrows.remove(0);
    abilities.reset();
    state.phase = 'intermission';
    state.phaseT = 1e9;
    state.toSpawn = 0;
    state.focus = 0;
    state.tally = {};
    player.pos.set(px, 0, pz);
    player.vel.set(0, 0, 0);
    player.hp = TUNE.maxHp;
    player.shield = 0;
    player.invuln = 1e9;
    player.rollAge = -1;
    player.rollCd = 0;
    tick(3);
  };
  const place = (type, x, z, props = {}) => {
    const e = g.spawn(type, x, z);
    e.spawn = 1;
    return Object.assign(e, props);
  };
  const dealt = (e, from = e.type.hp) => round(from - e.hp);
  const gone = (e) => e.dead || e.dying >= 0 || e.hp <= 0;

  // A direction from the glade's center with no cover within 2.5 m of the first 10 m.
  const lane = (() => {
    for (let k = 0; k < 64; k++) {
      const ang = (k / 64) * Math.PI * 2;
      const d = { x: Math.sin(ang), z: Math.cos(ang) };
      let clear = true;
      for (const o of world.colliders) {
        for (let t = 0; t <= 10; t += 0.25) if (Math.hypot(o.x - d.x * t, o.z - d.z * t) < o.r + 2.5) clear = false;
      }
      if (clear) return d;
    }
    return { x: 0, z: -1 };
  })();
  const side = { x: -lane.z, z: lane.x };
  // A point `f` metres along the lane and `s` metres to its side.
  const at = (f, s = 0) => [lane.x * f + side.x * s, lane.z * f + side.z * s];
  const face = Math.atan2(-lane.x, -lane.z); // a creature on the lane that looks at the center

  const slotOf = (id) => (POOL.find((a) => a.id === id).slot === 'ult' ? 2 : 0);
  // Put an ability on its slot between waves, ready, and press it. Returns the new arrows.
  const cast = (id, h = player) => {
    const i = slotOf(id);
    const phase = state.phase;
    state.phase = 'intermission';
    abilities.equip(i, id);
    state.phase = phase;
    h.abil.cd.fill(0);
    const before = new Set(arrows.list);
    const ok = abilities.press(i, h);
    tick();
    return { ok, i, arrows: arrows.list.filter((a) => !before.has(a)) };
  };
  // Step until no ability arrow is left in flight.
  const settle = (max = 240) => {
    for (let i = 0; i < max; i++) {
      if (!arrows.list.some((a) => a.ability && !a.stuck && !a.spent && !a.dead)) break;
      tick();
    }
    tick(2);
  };
  const heading = (a) => Math.atan2(a.vel.x, a.vel.z);
  const angTo = (a, d) => {
    let x = heading(a) - Math.atan2(d.x, d.z);
    while (x > Math.PI) x -= Math.PI * 2;
    while (x < -Math.PI) x += Math.PI * 2;
    return (x * 180) / Math.PI;
  };

  // ---- The pool ---------------------------------------------------------------
  {
    const skills = POOL.filter((a) => a.slot === 'skill');
    const ults = POOL.filter((a) => a.slot === 'ult');
    const whole = POOL.every((a) => a.id && a.name && a.what && a.icon && a.kind && ABIL[a.id] && ABIL[a.id].cd > 0);
    const unique = new Set(POOL.map((a) => a.id)).size === POOL.length && new Set(POOL.map((a) => a.name)).size === POOL.length;
    check('The pool is a real choice: many skills, several ultimates, each with a name, a line and its numbers', skills.length >= 8 && ults.length >= 3 && whole && unique, `${skills.length} skills, ${ults.length} ultimates`);
    const k = abilities.kit;
    check('The kit on Q, E and R is two different skills and an ultimate', k.length === 3 && slotOf(k[0]) === 0 && slotOf(k[1]) === 0 && slotOf(k[2]) === 2 && k[0] !== k[1], k.join(', '));
  }
  const firstKit = [...abilities.kit];

  // ---- Volley -------------------------------------------------------------------
  {
    const c = ABIL.volley;
    reset();
    aim = at(8);
    tick(2);
    const shots = state.shots;
    const r = cast('volley');
    const angs = r.arrows.map((a) => angTo(a, lane)).sort((a, b) => a - b);
    check('Volley: a fan of arrows, spread evenly around the aim', r.arrows.length === c.arrows && near(angs[0], -c.spread / 2, 0.6) && near(angs[angs.length - 1], c.spread / 2, 0.6), `${r.arrows.length} arrows from ${round(angs[0], 1)} to ${round(angs[angs.length - 1], 1)} degrees (design: ${c.arrows} over ${c.spread})`);
    check('Volley: ability arrows are not shots of the bow (accuracy is untouched)', state.shots === shots, `shots before ${shots}, after ${state.shots}`);
    reset();
    const e = place('golem', ...at(2), { stun: 30, yaw: face });
    e.hp = 100;
    aim = at(2);
    tick(2);
    cast('volley');
    settle();
    const want = round(c.arrows * ARROW.damage(c.power, false));
    check('Volley: point blank, every arrow lands on the one creature', near(dealt(e, 100), want), `dealt ${dealt(e, 100)}, ${c.arrows} arrows of ${ARROW.damage(c.power, false)} are ${want}`);
  }

  // ---- Chain Shot ---------------------------------------------------------------
  {
    const c = ABIL.chain;
    reset();
    // A zigzag no straight arrow could thread, and one creature out of reach of a leap.
    const spots = [at(5), at(7, 2.5), at(9, -1), at(7, -4)].slice(0, c.jumps + 1);
    const row = spots.map(([x, z]) => place('big', x, z, { stun: 30 }));
    const far = place('big', ...at(5, -(c.reach + 9)), { stun: 30 });
    aim = at(5);
    tick(2);
    cast('chain');
    settle(400);
    const hit = row.filter((e) => e.hp < e.type.hp).length;
    check('Chain Shot: the arrow leaps from creature to creature', hit === row.length && far.hp === far.type.hp, `${hit} of ${row.length} creatures in a zigzag were hit (${c.jumps} leaps), the one beyond reach took ${dealt(far)}`);
    reset();
    const two = [at(5), at(7, 2.5), at(9, -1), at(7, -4), at(4, -3)].map(([x, z]) => place('big', x, z, { stun: 30 }));
    aim = at(5);
    tick(2);
    cast('chain');
    settle(400);
    const n = two.filter((e) => e.hp < e.type.hp).length;
    check('Chain Shot: it stops after its leaps', n === c.jumps + 1, `${n} creatures hit with 5 in reach (first hit plus ${c.jumps} leaps)`);
  }

  // ---- Burst Arrow --------------------------------------------------------------
  {
    const c = ABIL.burst;
    reset();
    const mid = place('big', ...at(7), { stun: 30 });
    const a = place('big', ...at(7, c.radius * 0.6), { stun: 30 });
    const b = place('big', ...at(7 + c.radius * 0.5, -c.radius * 0.4), { stun: 30 });
    const out = place('big', ...at(7, c.radius + 2.5), { stun: 30 });
    aim = at(7);
    tick(2);
    cast('burst');
    settle();
    check('Burst Arrow: it bursts on the creature it hits and damages everything close by', mid.hp < mid.type.hp && near(dealt(a), c.damage) && near(dealt(b), c.damage) && out.hp === out.type.hp, `struck creature took ${dealt(mid)}, two beside it ${dealt(a)} and ${dealt(b)} (design ${c.damage}), one outside the blast ${dealt(out)}`);
    reset();
    const gol = place('golem', ...at(7), { yaw: face, slamCd: 99 });
    gol.hp = 100;
    aim = at(7);
    tick(2);
    cast('burst');
    settle();
    check('Burst Arrow: the blast ignores guard', dealt(gol, 100) >= c.damage, `a golem hit in its guarded front took ${dealt(gol, 100)} (the blast alone is ${c.damage})`);
    reset();
    const reach = ARROW.range(c.power);
    const lone = place('big', ...at(reach, c.radius * 0.6), { stun: 30 });
    aim = at(reach);
    tick(2);
    cast('burst');
    settle();
    check('Burst Arrow: it also bursts at the end of its reach', near(dealt(lone), c.damage), `a creature ${round(c.radius * 0.6, 1)} m beside the end of its reach took ${dealt(lone)}`);
  }

  // ---- Pin Shot -----------------------------------------------------------------
  {
    const c = ABIL.pin;
    reset();
    const gol = place('golem', ...at(8), { yaw: face, slamCd: 99 });
    gol.hp = 100;
    aim = at(8);
    tick(2);
    const frontOpen = g.isOpen(gol, player.pos);
    cast('pin');
    settle();
    const stun = gol.stun;
    const open = g.isOpen(gol, player.pos);
    const x0 = gol.pos.x;
    const z0 = gol.pos.z;
    secs(c.time * 0.5);
    const held = Math.hypot(gol.pos.x - x0, gol.pos.z - z0);
    secs(c.time * 0.5 + 0.3);
    check('Pin Shot: the creature is pinned in place and open from the front', !frontOpen && open && stun > c.time - 0.3 && held < 0.5 && !(gol.stun > 0), `guarded before: ${!frontOpen}; open while pinned: ${open}; pinned ${round(stun, 2)} s (design ${c.time}); moved ${round(held, 2)} m; free again after: ${!(gol.stun > 0)}`);
    reset();
    const slam = place('golem', ...at(2.4), { yaw: face, slamCd: 0 });
    aim = at(2.4);
    let wound = false;
    for (let i = 0; i < 180 && !wound; i++) {
      tick();
      wound = slam.slam > 0;
    }
    cast('pin');
    settle();
    check('Pin Shot: a wind-up is called off', wound && !(slam.slam > 0) && slam.stun > 0, `golem was winding a slam: ${wound}; slam after the pin: ${round(slam.slam || 0, 2)}`);
    reset();
    const boss = place('mossback', ...at(8));
    aim = at(8);
    tick(2);
    cast('pin');
    settle();
    check('Pin Shot: a guardian is too strong to pin', !!boss.guardian && !(boss.stun > 0), `guardian stun after the hit: ${round(boss.stun || 0, 2)}`);
  }

  // ---- Snare Trap ---------------------------------------------------------------
  {
    const c = ABIL.trap;
    reset();
    aim = at(6);
    tick(2);
    cast('trap');
    const laid = abilities.traps.length;
    const [tx, tz] = abilities.traps[0] ? [abilities.traps[0].x, abilities.traps[0].z] : [0, 0];
    const [wx, wz] = at(6);
    secs(c.arm + 0.1);
    const e = place('big', ...at(6, 0.4));
    tick(3);
    check('Snare Trap: laid at the aim, it pins and hurts the first creature to step in, then is gone', laid === 1 && near(tx, wx, 0.3) && near(tz, wz, 0.3) && e.stun > c.time - 0.3 && near(dealt(e), c.damage) && abilities.traps.length === 0, `trap ${round(Math.hypot(tx - wx, tz - wz), 2)} m from the aim; creature pinned ${round(e.stun || 0, 2)} s (design ${c.time}), took ${dealt(e)} (design ${c.damage}); traps left ${abilities.traps.length}`);
    reset();
    for (const f of [4, 6, 8]) {
      aim = at(f);
      tick(2);
      cast('trap');
    }
    const kept = abilities.traps.map((t) => round(Math.hypot(t.x, t.z), 0));
    check('Snare Trap: a hunter keeps at most its newest traps', abilities.traps.length === Math.min(3, c.max), `${abilities.traps.length} traps on the ground after 3 casts (max ${c.max}), at ${kept.join(' and ')} m`);
    reset();
    aim = at(30);
    tick(2);
    cast('trap');
    const t = abilities.traps[0];
    check('Snare Trap: it cannot be laid farther than its reach', t && near(Math.hypot(t.x, t.z), c.reach, 0.2), t ? `aimed 30 m away, laid ${round(Math.hypot(t.x, t.z), 1)} m away (reach ${c.reach})` : 'no trap');
  }

  // ---- Windburst ----------------------------------------------------------------
  {
    const c = ABIL.gust;
    reset();
    const a = place('big', ...at(2));
    const b = place('big', ...at(-1.5, 1.5));
    const heavy = place('golem', ...at(1, -2.2), { slamCd: 99 });
    const out = place('big', ...at(c.radius + 4));
    tick();
    const dist = (e) => Math.hypot(e.pos.x, e.pos.z);
    const d0 = [a, heavy].map(dist);
    cast('gust');
    const staggered = a.stun > 0 && heavy.stun > 0;
    secs(Math.max(0.3, c.stagger));
    const d1 = [a, heavy].map(dist);
    const wantHeavy = c.push / Math.sqrt(heavy.type.kbResist || 1);
    check('Windburst: every creature near the hunter is blown back, staggered and hurt; the far ones are not', d1[0] - d0[0] > c.push * 0.75 && d1[1] - d0[1] > wantHeavy * 0.75 && d1[1] - d0[1] < d1[0] - d0[0] && staggered && near(dealt(a), c.damage) && near(dealt(b), c.damage) && out.hp === out.type.hp, `a slime was pushed ${round(d1[0] - d0[0], 1)} m (design ${c.push}), a golem ${round(d1[1] - d0[1], 1)} m (design ${round(wantHeavy, 1)}); staggered: ${staggered}; the two near slimes took ${dealt(a)} and ${dealt(b)} (design ${c.damage}); the far one ${dealt(out)}`);
    reset();
    const slam = place('golem', ...at(2.4), { yaw: face, slamCd: 0 });
    let wound = false;
    for (let i = 0; i < 180 && !wound; i++) {
      tick();
      wound = slam.slam > 0;
    }
    cast('gust');
    check('Windburst: attacks being wound up are stopped', wound && !(slam.slam > 0), `golem was winding a slam: ${wound}; slam after the gust: ${round(slam.slam || 0, 2)}`);
  }

  // ---- Hunter's Mark ------------------------------------------------------------
  {
    const c = ABIL.mark;
    reset();
    aim = at(8);
    tick(2);
    const none = cast('mark');
    const cdNone = abilities.cooldown(none.i);
    check("Hunter's Mark: with no creature at the aim nothing is spent", cdNone === 0, `cooldown after a cast at empty ground: ${round(cdNone, 2)} s`);
    const gol = place('golem', ...at(8), { yaw: face, slamCd: 99, stun: 0 });
    gol.hp = 100;
    gol.type.speed; // (it walks; the mark follows it)
    tick(2);
    const guarded = !g.isOpen(gol, player.pos);
    cast('mark');
    const marked = gol.markT > 0;
    const open = g.isOpen(gol, player.pos);
    const before = gol.hp;
    aim = [gol.pos.x, gol.pos.z];
    tick(2);
    const arrow = g.fire(1, false, gol.pos.x - player.pos.x, gol.pos.z - player.pos.z);
    for (let i = 0; i < 120 && arrows.list.includes(arrow) && !arrow.stuck; i++) tick();
    const want = round(ARROW.damage(1, false) * c.bonus);
    check("Hunter's Mark: the marked creature is open from the front and takes more damage", guarded && marked && open && near(round(before - gol.hp), want), `guarded before: ${guarded}; marked: ${marked}; open: ${open}; a full shot dealt ${round(before - gol.hp)} (design ${ARROW.damage(1, false)} x ${c.bonus} = ${want})`);
    secs(c.time + 0.3);
    check("Hunter's Mark: it wears off", !(gol.markT > 0) && !g.isOpen(gol, player.pos), `mark left after ${c.time} s: ${round(gol.markT || 0, 2)}`);
  }

  // ---- Vault --------------------------------------------------------------------
  {
    const c = ABIL.vault;
    reset();
    aim = at(-8); // aim away from the lane, so standing still it leaps along the clear lane
    tick(2);
    const charge = player.rollCd;
    const r = cast('vault');
    let untouchable = 0;
    for (let i = 0; i < Math.round((TUNE.rollTime + 0.1) / DT); i++) {
      tick();
      if (player.rollAge >= 0) untouchable++;
    }
    const far = player.pos.x * lane.x + player.pos.z * lane.z;
    check('Vault: a long leap back from the aim, with arrows on the way, and the roll is not spent', r.arrows.length === c.arrows && far > c.dist - 0.8 && far < c.dist + 2 && untouchable > 5 && player.rollCd === charge, `${r.arrows.length} arrows (design ${c.arrows}); leapt ${round(far, 1)} m (design ${c.dist}); in the air ${untouchable} steps; roll cooldown ${round(player.rollCd, 2)} s`);
  }

  // ---- Barkskin -----------------------------------------------------------------
  {
    const c = ABIL.bark;
    reset();
    cast('bark');
    const got = player.shield;
    secs(c.time + 0.2);
    check('Barkskin: a shield that falls away when its time is up', near(got, c.amount) && player.shield === 0, `shield ${got} (design ${c.amount}); after ${c.time} s: ${player.shield}`);
  }

  // ---- Quickdraw and Eagle Eye --------------------------------------------------
  const drawSteps = () => {
    g.setMouseDown(true);
    let n = 0;
    for (; n < 900 && player.draw < 1; n++) tick();
    return n;
  };
  {
    const c = ABIL.quick;
    reset();
    aim = at(8);
    tick(2);
    const slow = drawSteps();
    g.setMouseDown(false);
    tick();
    secs(1);
    cast('quick');
    const fast = drawSteps();
    g.setMouseDown(false);
    tick();
    const nock = player.nockT;
    check('Quickdraw: the bow draws faster by its rate, with no pause between arrows', near(slow / fast, c.rate, 0.25) && !(nock > 0), `a full draw took ${slow} steps, then ${fast} (${round(slow / fast, 2)}x, design ${c.rate}x); pause after the arrow ${round(nock || 0, 2)} s`);
    secs(c.time + 0.2);
    const after = drawSteps();
    g.setMouseDown(false);
    tick();
    check('Quickdraw: it ends', near(after, slow, 2), `a full draw takes ${after} steps again (${slow} before)`);
  }
  {
    const c = ABIL.eagle;
    reset();
    aim = at(8);
    tick(2);
    cast('eagle');
    drawSteps();
    secs(ARROW.perfectWindow + 0.4); // held well past the perfect window
    const before = new Set(arrows.list);
    g.setMouseDown(false);
    tick();
    const a = arrows.list.find((x) => !before.has(x));
    check('Eagle Eye: a full draw is a perfect shot even when held past the window', a && a.perfect === true, a ? `released ${round(ARROW.perfectWindow + 0.4, 2)} s after full draw: perfect=${a.perfect}` : 'no arrow');
    secs(c.time + 0.2);
    drawSteps();
    secs(ARROW.perfectWindow + 0.4);
    const b4 = new Set(arrows.list);
    g.setMouseDown(false);
    tick();
    const late = arrows.list.find((x) => !b4.has(x));
    check('Eagle Eye: it ends', late && late.perfect === false, late ? `the same late release afterwards: perfect=${late.perfect}` : 'no arrow');
  }

  // ---- Arrow Rain ---------------------------------------------------------------
  {
    const c = ABIL.rain;
    reset();
    const ticks = Math.max(1, Math.round(c.time / c.tick));
    const gol = place('golem', ...at(8), { yaw: face, slamCd: 99, stun: 60 });
    const edge = place('big', ...at(8, c.radius * 0.7), { stun: 60 });
    const out = place('big', ...at(8, c.radius + 2.5), { stun: 60 });
    for (const e of [gol, edge, out]) e.hp = 100;
    aim = at(8);
    tick(2);
    cast('rain');
    secs(Math.max(0, c.delay - 0.1));
    const early = dealt(gol, 100);
    secs(c.time + 0.6);
    check('Arrow Rain: it falls after a beat, in ticks, on everything inside the ring, through guard', early === 0 && near(dealt(gol, 100), ticks * c.damage) && near(dealt(edge, 100), ticks * c.damage) && out.hp === 100 && abilities.zones.length === 0, `before the delay ${early}; a golem took ${dealt(gol, 100)} and a creature near the edge ${dealt(edge, 100)} (design ${ticks} ticks of ${c.damage}); outside the ring ${dealt(out, 100)}; rains left ${abilities.zones.length}`);
  }

  // ---- Skybreaker ---------------------------------------------------------------
  {
    const c = ABIL.sky;
    reset();
    const line = [place('big', ...at(4), { stun: 60 }), place('golem', ...at(6.5), { yaw: face, slamCd: 99 }), place('big', ...at(9), { stun: 60 })];
    const beside = place('big', ...at(6, 3), { stun: 60 });
    for (const e of [...line, beside]) e.hp = 100;
    aim = at(9);
    tick(2);
    cast('sky');
    settle();
    const took = line.map((e) => dealt(e, 100));
    check('Skybreaker: one bolt through every creature on its line and through guard', took.every((d) => near(d, c.damage)) && beside.hp === 100, `the line took ${took.join(', ')} (design ${c.damage} each, the middle one a golem from the front); a creature 3 m beside the line ${dealt(beside, 100)}`);
  }

  // ---- Arrow Nova ---------------------------------------------------------------
  {
    const c = ABIL.nova;
    reset();
    const r = cast('nova');
    const first = r.arrows.map(heading).sort((a, b) => a - b);
    let gap = 0;
    for (let i = 0; i < first.length; i++) gap = Math.max(gap, ((first[(i + 1) % first.length] - first[i] + Math.PI * 2) % (Math.PI * 2)) * (180 / Math.PI));
    const seen = new Set(r.arrows);
    for (let i = 0; i < Math.round((c.gap * c.rings + 0.2) / DT); i++) {
      tick();
      for (const a of arrows.list) if (a.ability === 'nova') seen.add(a);
    }
    check('Arrow Nova: rings of arrows, evenly all around', r.arrows.length === c.arrows && near(gap, 360 / c.arrows, 0.6) && seen.size === c.arrows * c.rings, `first ring ${r.arrows.length} arrows, widest gap ${round(gap, 1)} degrees (design ${round(360 / c.arrows, 1)}); ${seen.size} arrows in all (design ${c.rings} rings of ${c.arrows})`);
    reset();
    const ring = [0, 1, 2, 3, 4].map((k) => {
      const a = (k / 5) * Math.PI * 2 + 0.3;
      return place('small', Math.cos(a) * 2.2, Math.sin(a) * 2.2, { stun: 60 });
    });
    for (const e of ring) e.hp = 100;
    cast('nova');
    secs(c.gap * c.rings + 0.2);
    settle();
    check('Arrow Nova: nothing close is missed, whatever side it is on', ring.every((e) => e.hp < 100), `five small slimes around the hunter took ${ring.map((e) => dealt(e, 100)).join(', ')}`);
  }

  // ---- Rules every ability shares -----------------------------------------------
  {
    reset();
    aim = at(8);
    tick(2);
    const r = cast('volley');
    const cd = abilities.cooldown(r.i);
    const again = abilities.press(r.i, player);
    const n = arrows.list.length;
    tick(3);
    check('Cooldown: a cast starts it, and a press during it does nothing', near(cd, ABIL.volley.cd, 0.05) && again === false && arrows.list.length === n, `cooldown ${round(cd, 2)} s (design ${ABIL.volley.cd}); second press accepted: ${again}; arrows ${n} then ${arrows.list.length}`);
    secs(ABIL.volley.cd - 0.1 - 3 * DT - DT);
    const left = abilities.cooldown(r.i);
    const buffered = abilities.press(r.i, player);
    const n2 = arrows.list.filter((a) => a.ability).length;
    secs(0.3);
    const n3 = arrows.list.filter((a) => a.ability).length;
    check('Buffer: a press just before the cooldown ends casts when it ends', left > 0 && left <= ABIL.buffer && buffered && n3 > n2, `pressed with ${round(left, 2)} s left (buffer ${ABIL.buffer} s): accepted ${buffered}, ability arrows ${n2} then ${n3}`);
  }
  {
    reset();
    aim = at(8);
    tick(2);
    cast('bark'); // any cast, to put volley on Q after a known state
    reset();
    state.phase = 'intermission';
    abilities.equip(0, 'volley');
    player.abil.cd.fill(0);
    g.roll();
    tick(2);
    const rolling = player.rollAge >= 0;
    while (player.rollAge >= 0 && TUNE.rollTime - player.rollAge > 0.12) tick();
    abilities.press(0, player);
    tick();
    const during = arrows.list.filter((a) => a.ability).length;
    secs(0.3);
    const after = arrows.list.filter((a) => a.ability).length;
    check('No cast mid-roll: a press at the end of a roll waits and casts as the roll ends', rolling && during === 0 && after === ABIL.volley.arrows, `rolling: ${rolling}; ability arrows during the roll ${during}, after it ${after}`);
  }
  {
    reset();
    aim = at(8);
    tick(2);
    g.setMouseDown(true);
    for (let i = 0; i < 600 && player.draw < 0.6; i++) tick();
    const d0 = player.draw;
    const r = cast('volley');
    const d1 = player.draw;
    g.setMouseDown(false);
    tick();
    const bow = arrows.list.filter((a) => !a.ability).length;
    check('A cast does not break a draw', r.arrows.length > 0 && d1 >= d0 && bow === 1, `draw ${round(d0, 2)} before the cast, ${round(d1, 2)} after; the held arrow still flew: ${bow === 1}`);
  }
  {
    reset();
    const e = place('big', ...at(6), { stun: 60 });
    e.hp = 100;
    aim = at(-8);
    tick(2);
    const r = cast('bark');
    aim = at(6);
    tick(2);
    const cd0 = abilities.cooldown(r.i);
    const a = g.fire(1, true, lane.x, lane.z);
    let steps = 0;
    for (; steps < 120 && e.hp === 100; steps++) tick();
    const cd1 = abilities.cooldown(r.i);
    const refund = cd0 - cd1 - steps * DT;
    check('A perfect arrow that lands shortens the running cooldowns', a && e.hp < 100 && near(refund, ABIL.perfectRefund, 0.05), `cooldown fell by ${round(cd0 - cd1, 2)} s in ${round(steps * DT, 2)} s: ${round(refund, 2)} s refunded (design ${ABIL.perfectRefund})`);
    const n = g.fire(1, false, lane.x, lane.z);
    const cd2 = abilities.cooldown(r.i);
    let s2 = 0;
    const hp = e.hp;
    for (; s2 < 120 && e.hp === hp; s2++) tick();
    check('An ordinary arrow refunds nothing', n && near(cd2 - abilities.cooldown(r.i), s2 * DT, 0.02), `cooldown fell by ${round(cd2 - abilities.cooldown(r.i), 2)} s in ${round(s2 * DT, 2)} s`);
  }

  // ---- Choosing -----------------------------------------------------------------
  {
    reset();
    state.phase = 'intermission';
    abilities.equip(0, 'volley');
    abilities.equip(1, 'pin');
    abilities.equip(2, 'rain');
    const wrong = [abilities.equip(2, 'volley'), abilities.equip(0, 'rain'), abilities.equip(1, 'nope'), abilities.equip(0, 'volley')];
    check('Choosing: Q and E take skills, R takes an ultimate', wrong.every((x) => x === false) && abilities.kit.join() === 'volley,pin,rain', `refused: a skill on R ${!wrong[0]}, an ultimate on Q ${!wrong[1]}, an unknown ability ${!wrong[2]}; kit ${abilities.kit.join(', ')}`);
    player.abil.cd[0] = 3;
    player.abil.cd[1] = 0;
    const swapped = abilities.equip(0, 'pin');
    check('Choosing: a skill already on the other key swaps places, with its cooldown', swapped && abilities.kit.join() === 'pin,volley,rain' && player.abil.cd[0] === 0 && player.abil.cd[1] === 3, `kit ${abilities.kit.join(', ')}; cooldowns ${player.abil.cd.map((x) => round(x, 1)).join(', ')}`);
    player.abil.cd.fill(0);
    abilities.equip(0, 'gust');
    const calm = abilities.cooldown(0);
    state.phase = 'fight';
    abilities.equip(0, 'chain');
    const fight = abilities.cooldown(0);
    abilities.equip(2, 'nova');
    const ult = abilities.cooldown(2);
    state.phase = 'intermission';
    check('Choosing: between waves a new ability is ready, during a fight it starts on its cooldown', calm === 0 && near(fight, ABIL.chain.cd) && near(ult, ABIL.nova.cd), `between waves ${calm} s; mid-fight ${round(fight, 1)} s (Chain Shot is ${ABIL.chain.cd}) and ${round(ult, 1)} s (Arrow Nova is ${ABIL.nova.cd})`);
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem('archer-abilities'));
    } catch {
      saved = null;
    }
    check('Choosing: the kit is saved in this browser', Array.isArray(saved) && saved.join() === abilities.kit.join(), `saved ${JSON.stringify(saved)}, kit ${abilities.kit.join(', ')}`);
  }

  // ---- The second hunter --------------------------------------------------------
  if (g.coop && typeof g.coop.join === 'function') {
    reset();
    state.phase = 'intermission';
    abilities.equip(0, 'volley');
    player.abil.cd.fill(0);
    g.coop.join();
    tick(3);
    const two = hunters[1];
    if (!two) check('Second hunter: has its own abilities', false, 'no second hunter after coop.join()');
    else {
      two.pos.set(...at(-4)).setY(0);
      tick(2);
      two.abil.cd.fill(0);
      const before = new Set(arrows.list);
      abilities.press(0, two);
      tick();
      const mine = arrows.list.filter((a) => !before.has(a));
      const from = mine.length ? Math.hypot(mine[0].pos.x - two.pos.x, mine[0].pos.z - two.pos.z) : 99;
      check('Second hunter: casts from where it stands, on its own cooldowns', mine.length === ABIL.volley.arrows && mine.every((a) => a.by === two) && from < 2 && abilities.cooldown(0, two) > 0 && abilities.cooldown(0, player) === 0, `${mine.length} arrows, ${round(from, 1)} m from hunter 2; cooldown hunter 2 ${round(abilities.cooldown(0, two), 1)} s, hunter 1 ${round(abilities.cooldown(0, player), 1)} s`);
      g.coop.leave?.();
      tick(3);
    }
  }

  // Leave the kit as it was found.
  reset();
  state.phase = 'intermission';
  abilities.equip(0, 'gust');
  abilities.equip(1, 'bark');
  abilities.equip(0, firstKit[0]);
  abilities.equip(1, firstKit[1]);
  abilities.equip(2, firstKit[2]);
  return { results };
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const results = [];
const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail });
const open = async (query, opts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}?${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.__sim === 'function', null, { timeout: 60000 });
  return page;
};

// ---- Part 1: every ability and rule, in simulated time ----
let out;
{
  const page = await open('test=1&seed=7', { viewport: { width: 480, height: 300 } });
  try {
    out = await page.evaluate(suite);
  } catch (e) {
    out = { crashed: e.message.split('\n')[0] };
  }
  await page.context().close();
}

// ---- Part 2: the real keys, the icons and the skill book, in real time ----
if (out.results) {
  results.push(...out.results);
  try {
    const page = await open('test=1&seed=7');
    await page.mouse.move(900, 300);
    // An empty glade, held between waves, with a known kit.
    await page.evaluate(() => {
      const g = window.__g;
      g.clear();
      g.player.invuln = 1e9;
      g.abilities.equip(0, 'gust');
      g.abilities.equip(1, 'bark');
      g.abilities.equip(0, 'volley');
      g.abilities.equip(1, 'pin');
      g.abilities.equip(2, 'rain');
      g.player.abil.cd.fill(0);
    });
    const abilityArrows = () => page.evaluate(() => window.__g.arrows.list.filter((a) => a.ability).map((a) => a.ability));
    const waitFor = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 5000 }).then(() => true, () => false);

    const bar = await page.evaluate(() => {
      const el = document.querySelector('.abil-bar');
      const r = el.getBoundingClientRect();
      return { shown: el.classList.contains('show'), slots: el.querySelectorAll('.abil-slot').length, icons: el.querySelectorAll('.abil-slot svg').length, keys: [...el.querySelectorAll('.abil-slot kbd')].map((k) => k.textContent).join(''), bottom: innerHeight - r.bottom, mid: Math.abs((r.left + r.right) / 2 - innerWidth / 2), w: r.width, h: r.height };
    });
    check('Icons: three small icons with their keys sit at the bottom center', bar.shown && bar.slots === 3 && bar.icons === 3 && bar.keys === 'QER' && bar.bottom >= 0 && bar.bottom < 60 && bar.mid < 40 && bar.w < 260 && bar.h < 70, JSON.stringify(bar));

    await page.keyboard.press('q');
    const q = await waitFor(() => window.__g.arrows.list.filter((a) => a.ability === 'volley').length > 0);
    await page.keyboard.press('e');
    const e = await waitFor(() => window.__g.state.tally && window.__g.state.tally['ability:pin'] > 0);
    await page.keyboard.press('r');
    const r = await waitFor(() => window.__g.abilities.zones.length > 0);
    const over = await page.evaluate(() => window.__g.state.over);
    check('Keys: Q, E and R cast what sits on them', q && e && r && !over, `Q cast Volley: ${q}; E cast Pin Shot: ${e}; R cast Arrow Rain: ${r}; ${(await abilityArrows()).length} ability arrows in the glade`);
    const shade = await page.evaluate(() => [...document.querySelectorAll('.abil-slot')].map((el) => ({ wait: el.classList.contains('wait'), cd: +el.style.getPropertyValue('--cd'), text: el.querySelector('.t').textContent })));
    check('Icons: a cooldown shades its icon and counts down', shade.every((s) => s.wait && s.cd > 0.5 && +s.text > 0), JSON.stringify(shade));

    // The skill book.
    await page.keyboard.press('k');
    const opened = await waitFor(() => !document.querySelector('.skillbook').classList.contains('hidden'));
    const book = await page.evaluate(() => ({ paused: !!window.__g.state.paused, cards: document.querySelectorAll('.sb-card').length, pool: window.__g.abilities.POOL.length, eq: [...document.querySelectorAll('.sb-card.eq')].map((b) => b.dataset.id).sort().join(), slots: [...document.querySelectorAll('.sb-slot .sb-name')].map((s) => s.textContent).join(', '), fits: document.querySelector('.sb').getBoundingClientRect().bottom <= innerHeight + 1 }));
    check('Skill book: K opens it, the run pauses, every ability has a card and the three equipped ones are marked', opened && book.paused && book.cards === book.pool && book.eq === 'pin,rain,volley' && book.fits, JSON.stringify(book));

    // A fight is on: a change now starts on cooldown. Click a card: it goes to the chosen slot (Q).
    await page.evaluate(() => {
      window.__g.state.phase = 'fight';
      window.__g.player.abil.cd.fill(0);
    });
    await page.click('.sb-card[data-id="chain"]');
    const afterClick = await page.evaluate(() => {
      window.__g.state.phase = 'intermission'; // no wave is really running
      return { kit: window.__g.abilities.kit.join(), cd: window.__g.abilities.cooldown(0), want: window.__g.ABIL.chain.cd, slot: document.querySelector('.sb-slot.on .sb-name').textContent };
    });
    check('Skill book: a click puts the ability on the chosen key, on cooldown mid-fight', afterClick.kit === 'chain,pin,rain' && afterClick.cd === afterClick.want && afterClick.slot === 'Chain Shot', JSON.stringify(afterClick));
    // Hover a card and press E: it goes straight to E.
    await page.hover('.sb-card[data-id="gust"]');
    await page.keyboard.press('e');
    // An ultimate always goes to R, whatever slot is chosen.
    await page.click('.sb-card[data-id="sky"]');
    // R on a skill is refused; R with the book open never restarts the run.
    await page.hover('.sb-card[data-id="bark"]');
    await page.keyboard.press('r');
    const afterKeys = await page.evaluate(() => ({ kit: window.__g.abilities.kit.join(), wave: window.__g.state.wave, open: window.__g.skillBook.open, marks: [...document.querySelectorAll('.sb-card.eq .sb-on')].map((k) => k.textContent).sort().join('') }));
    check('Skill book: a key over a card equips it there, an ultimate goes to R, a skill never does', afterKeys.kit === 'chain,gust,sky' && afterKeys.open && afterKeys.marks === 'EQR', JSON.stringify(afterKeys));
    // Swap through the book: hover the ability on E and press Q.
    await page.hover('.sb-card[data-id="gust"]');
    await page.keyboard.press('q');
    const swapped = await page.evaluate(() => window.__g.abilities.kit.join());
    check('Skill book: an equipped skill moved to the other key swaps the two', swapped === 'gust,chain,sky', swapped);
    await page.keyboard.press('Escape');
    const closed = await page.evaluate(() => ({ hidden: document.querySelector('.skillbook').classList.contains('hidden'), paused: !!window.__g.state.paused, pauseMenu: !document.getElementById('pause').classList.contains('hidden') }));
    check('Skill book: Escape closes it and the run goes on, with no pause menu', closed.hidden && !closed.paused && !closed.pauseMenu, JSON.stringify(closed));
    // The small K beside the icons opens it too; K closes.
    await page.click('.abil-book');
    const byButton = await page.evaluate(() => window.__g.skillBook.open);
    await page.keyboard.press('k');
    const byKey = await page.evaluate(() => window.__g.skillBook.open);
    check('Skill book: the K beside the icons opens it, K closes it', byButton && !byKey, `open after the click: ${byButton}; after K: ${byKey}`);
    // From the pause menu: K opens it over the menu, closing returns to the menu, still paused.
    await page.keyboard.press('Escape');
    await waitFor(() => !!window.__g.state.paused);
    await page.keyboard.press('k');
    const overPause = await page.evaluate(() => window.__g.skillBook.open);
    await page.keyboard.press('k');
    const back = await page.evaluate(() => ({ open: window.__g.skillBook.open, paused: !!window.__g.state.paused, line: !!document.querySelector('#pause #open-abilities') }));
    // The menu's own Abilities line opens it too, and its controls picture names the keys (src/pausemenu.js).
    await page.click('#open-abilities');
    const byLine = await page.evaluate(() => window.__g.skillBook.open);
    await page.keyboard.press('k');
    await page.evaluate(() => window.__g.pauseMenu.show('controls'));
    const keys = await page.evaluate(() => /Abilities/.test(document.querySelector('#pause .pz-ctl')?.textContent || ''));
    await page.keyboard.press('Escape');
    check('Skill book: it opens from the pause menu (K, or its line) and returns to it; the controls picture names the ability keys', overPause && !back.open && back.paused && back.line && byLine && keys, JSON.stringify({ overPause, ...back, byLine, keys }));
    await page.keyboard.press('Escape');
    await waitFor(() => !window.__g.state.paused);

    // The choice survives a reload.
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.__sim === 'function' && window.__g, null, { timeout: 60000 });
    const kept = await page.evaluate(() => ({ kit: window.__g.abilities.kit.join(), icons: [...document.querySelectorAll('.abil-slot')].map((el) => el.title).join(', ') }));
    check('The chosen kit is still there after a reload', kept.kit === 'gust,chain,sky', JSON.stringify(kept));

    await page.context().close();

    // The end card: R is an ability key in play, so a press as the run ends must not
    // restart it at once. It restarts once the card has been up for a moment.
    const ep = await open('test=1&seed=7', { viewport: { width: 480, height: 300 } });
    await ep.mouse.move(300, 100);
    const died = await ep.evaluate(() => {
      const g = window.__g;
      g.clear();
      g.abilities.equip(2, 'rain');
      window.__r = [];
      addEventListener('keydown', (e) => e.key === 'r' && window.__r.push(1), true);
      g.player.invuln = 0;
      g.player.hp = 0.01;
      g.spawn('small', g.player.pos.x + 0.3, g.player.pos.z);
      for (let i = 0; i < 900 && !g.state.over; i++) {
        g.state.time += 1 / 60;
        g.step(1 / 60);
      }
      return g.state.over;
    });
    // Frames are slow and uneven in a headless browser, so the test does not race the
    // clock: it reads when the card went up, and moves that moment to try both sides.
    const noCard = await ep.evaluate(() => window.__g.state.cardAt === Infinity);
    await ep.keyboard.press('r'); // as the hunter falls: no card yet
    const a1 = await ep.evaluate(() => window.__g.state.over);
    await ep.waitForFunction(() => !document.getElementById('gameover').classList.contains('hidden'), null, { timeout: 15000 }).catch(() => {});
    const stamped = await ep.evaluate(() => {
      const st = window.__g.state;
      const ok = Number.isFinite(st.cardAt) && performance.now() - st.cardAt >= 0;
      st.cardAt = performance.now() + 60000; // as if the card had only just appeared
      return ok;
    });
    await ep.keyboard.press('r');
    const a2 = await ep.evaluate(() => {
      const st = window.__g.state;
      const over = st.over;
      st.cardAt = performance.now() - 1000; // the card has been up for a second
      return over;
    });
    await ep.keyboard.press('r');
    const restarted = await ep.waitForFunction(() => !window.__g.state.over, null, { timeout: 5000 }).then(() => true, () => false);
    const end = await ep.evaluate(() => ({ presses: window.__r.length, cds: window.__g.player.abil.cd.join(), zones: window.__g.abilities.zones.length }));
    check('End card: R pressed as the run ends does not restart it; R once the card has been up does, with every ability ready', died && noCard && a1 && stamped && a2 && restarted && end.presses === 3 && end.cds === '0,0,0' && end.zones === 0, `run ended: ${died}; R before the card is up: still over ${a1}; the card records when it went up: ${stamped}; R as it appears: still over ${a2}; R a second later: restarted ${restarted}; cooldowns ${end.cds}`);
    await ep.context().close();

    // No cast builds a shader: everything an ability draws was built behind the opening
    // veil (src/prewarm.js; `?warm=1` forces that frame here), so the first cast of a
    // run does not hitch. The glade is first made to draw what a fight draws anyway.
    const sp = await open('test=1&seed=7&warm=1', { viewport: { width: 480, height: 300 } });
    await sp.mouse.move(330, 110);
    const frames = (n) => sp.evaluate((n) => new Promise((res) => {
      const go = () => (n-- > 0 ? requestAnimationFrame(go) : res());
      go();
    }), n);
    await sp.evaluate(() => {
      const g = window.__g;
      g.clear();
      g.player.invuln = 1e9;
      const P = g.player.pos;
      for (let i = 0; i < 4; i++) Object.assign(g.spawn(i ? 'big' : 'golem', P.x + g.camRight.x * (3 + i * 0.9) + g.camFwd.x * (i - 1.5), P.z + g.camRight.z * (3 + i * 0.9) + g.camFwd.z * (i - 1.5)), { stun: 600, hp: 1e6 });
      g.fire(1, true, g.camRight.x, g.camRight.z);
      g.fire(0.5, false, g.camRight.x, g.camRight.z);
      // Aim at the second creature (the mouse does not move again in this page).
      const e = g.enemies[1];
      const v = new g.THREE.Vector3(e.pos.x, g.ARROW.height, e.pos.z).project(g.camera);
      g.mouse.set(v.x, v.y);
    });
    await frames(12);
    const built0 = await sp.evaluate(() => window.__renderer.info.programs.length);
    for (const a of await sp.evaluate(() => window.__g.abilities.POOL.map((a) => [a.id, a.slot]))) {
      await sp.evaluate(([id, slot]) => {
        const g = window.__g;
        const i = slot === 'ult' ? 2 : 0;
        g.state.phase = 'intermission';
        if (i === 0 && g.abilities.kit[1] === id) g.abilities.equip(1, g.abilities.kit[0]);
        g.abilities.equip(i, id);
        g.player.abil.cd.fill(0);
        g.player.rollAge = -1;
        g.abilities.press(i, g.player);
      }, a);
      await frames(a[0] === 'rain' ? 14 : 8);
    }
    const built = await sp.evaluate((n) => ({ now: window.__renderer.info.programs.length, added: window.__renderer.info.programs.slice(n).map((p) => p.name), cast: Object.keys(window.__g.state.tally || {}).filter((k) => k.startsWith('ability:')).length, warm: !!window.__warm }), built0);
    check('No cast builds a shader: every ability effect was built behind the opening veil', built.warm && built.cast === 14 && built.now === built0, `${built.cast} of 14 abilities cast; shaders ${built0} before, ${built.now} after${built.added.length ? ` (new: ${built.added.join(', ')})` : ''}`);
    await sp.context().close();

    const wp = await open('test=1&warmup=1');
    await wp.mouse.move(900, 300);
    await wp.waitForTimeout(300);
    await wp.keyboard.press('q');
    await wp.keyboard.press('k');
    await wp.waitForTimeout(300);
    const locked = await wp.evaluate(() => ({ holding: !!window.__g.flow.holding, arrows: window.__g.arrows.list.filter((a) => a.ability).length, bar: document.querySelector('.abil-bar').classList.contains('show'), book: window.__g.skillBook.open }));
    check('Warm-up: no abilities, icons or skill book until the lesson is over', locked.holding && locked.arrows === 0 && !locked.bar && !locked.book, JSON.stringify(locked));
    await wp.context().close();
  } catch (e) {
    check('The real-key part ran to the end', false, e.message.split('\n')[0]);
  }
}
await browser.close();
if (server) await new Promise((res) => server.httpServer.close(res));

if (out.skipped) {
  console.log(`Ability checks skipped: ${out.skipped}.`);
  process.exit(0);
}
if (out.crashed) {
  console.error(`ABILITIES FAIL: the suite crashed: ${out.crashed}`);
  process.exit(1);
}
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}\n      ${r.detail}`);
const failed = results.filter((r) => !r.pass);
if (errors.length) console.error(`Page errors during the run: ${[...new Set(errors)].slice(0, 3).join(' | ')}`);
console.log(`\n${results.length - failed.length} of ${results.length} ability checks passed.`);
process.exit(failed.length || errors.length ? 1 : 0);
