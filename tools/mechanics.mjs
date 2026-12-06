// Mechanic checks: one scripted scenario per combat mechanic, played through the real
// simulation with real draw-and-release input. Each check sets up an empty glade,
// places enemies, shoots, and compares what happened with what the design says.
//
//   npm run build && node tools/mechanics.mjs [baseUrl]
//
// Needs the bot hook (window.__g under ?test=1) and a spawn helper (g.spawn or
// window.__spawn).
// Without the hook the script says so and exits 0, so it is harmless on older builds.
// It exits 1 when a check fails. It checks rules and numbers, never feel.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

let [base] = process.argv.slice(2);
let server = null;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4175, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}

// Runs inside the page.
function suite() {
  const g = window.__g;
  if (!g) return { skipped: 'window.__g is missing (the bot hook is not in this build)' };
  // Either hook can place an enemy: g.spawn returns it, window.__spawn only adds it.
  const spawn =
    typeof g.spawn === 'function'
      ? g.spawn
      : typeof window.__spawn === 'function'
        ? (type, x, z) => (window.__spawn(type, x, z), g.enemies[g.enemies.length - 1])
        : null;
  if (!spawn) return { skipped: 'no spawn helper (window.__g.spawn or window.__spawn) in this build' };
  const { THREE, keys, mouse, player, enemies, thorns, state, TUNE, camera, arrows, ARROW, world } = g;
  const DT = 1 / 60;
  const v = new THREE.Vector3();
  const results = [];
  const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail });
  // A design question, not a broken rule: reported, never fails the run.
  const note = (name, detail) => results.push({ name, pass: true, note: true, detail });
  const round = (x, n = 2) => Math.round(x * 10 ** n) / 10 ** n;

  // The camera moves every step, so the cursor is re-projected onto the target each tick.
  let aim = null;
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      if (aim) {
        const [x, z] = typeof aim === 'function' ? aim() : aim;
        camera.updateMatrixWorld();
        v.set(x, ARROW.height, z).project(camera);
        mouse.set(v.x, v.y);
      }
      state.time += DT;
      g.step(DT);
    }
  };

  const reset = (px = 0, pz = 0) => {
    if (g.flow && g.flow.holding) g.flow.skip();
    aim = null;
    keys.clear();
    g.setMouseDown(false);
    for (const e of enemies) e.dead = true;
    for (const t of thorns) t.age = 99;
    while (arrows.list.length) arrows.remove(0);
    // Hold the wave director so nothing spawns on its own.
    state.phase = 'intermission';
    state.phaseT = 1e9;
    state.toSpawn = 0;
    state.focus = 0;
    player.pos.set(px, 0, pz);
    player.vel.set(0, 0, 0);
    player.hp = TUNE.maxHp;
    player.invuln = 1e9;
    tick(3);
  };

  const place = (type, x, z, props = {}) => {
    const e = spawn(type, x, z);
    e.spawn = 1;
    return Object.assign(e, props);
  };

  // Draw with the real input path and release at the asked moment.
  const shoot = (kind) => {
    const before = new Set(arrows.list);
    g.setMouseDown(true);
    for (let i = 0; i < 900; i++) {
      tick();
      const d = player.draw;
      const fa = player.fullAge;
      if (kind === 'tap' && d >= TUNE.minDraw + 0.03) break;
      if (kind === 'half' && d >= 0.6) break;
      if (kind === 'perfect' && d >= 1 && fa >= 0) break;
      if (kind === 'full' && d >= 1 && fa > ARROW.perfectWindow + 0.05) break;
    }
    g.setMouseDown(false);
    tick();
    return arrows.list.find((a) => !before.has(a)) || null;
  };

  // Step until the arrow has landed or left. onTick sees every step.
  const fly = (a, onTick, max = 240) => {
    for (let i = 0; i < max; i++) {
      if (!a || a.stuck || !arrows.list.includes(a)) break;
      tick();
      if (onTick) onTick();
    }
  };

  const gone = (e) => e.dead || e.dying >= 0 || e.hp <= 0;

  // A piece of cover with a clear, in-bounds approach: returns the cover and the
  // unit direction u from the cover toward where the player should stand.
  const coverSpot = (dist) => {
    const cs = world.colliders;
    for (const c of cs.filter((c) => c.h < 4).sort((a, b) => b.r - a.r)) {
      for (let k = 0; k < 16; k++) {
        const ang = (k / 16) * Math.PI * 2;
        const u = { x: Math.cos(ang), z: Math.sin(ang) };
        const px = c.x + u.x * dist;
        const pz = c.z + u.z * dist;
        if (Math.hypot(px, pz) > 12) continue;
        // Nothing else within 1.6 m of the lane from the player to past the cover.
        let clear = true;
        for (const o of cs) {
          if (o === c) continue;
          for (let s = -3; s <= dist; s += 0.25) {
            if (Math.hypot(o.x - (c.x + u.x * s), o.z - (c.z + u.z * s)) < o.r + 1.6) clear = false;
          }
        }
        if (clear) return { c, u };
      }
    }
    return null;
  };

  // ---- 1. Shot tiers ------------------------------------------------------
  const tiers = {};
  for (const [kind, power, perfect] of [['tap', 0.2, false], ['half', 0.6, false], ['full', 1, false], ['perfect', 1, true]]) {
    reset();
    const e = place('golem', 0, -8); // yaw 0 faces +z, toward the player
    aim = () => [e.pos.x, e.pos.z];
    const a = shoot(kind);
    fly(a);
    const dealt = e.type.hp - e.hp;
    tiers[kind] = dealt;
    const want = ARROW.damage(power, perfect);
    check(`Shot tier: ${kind} shot`, a && dealt === want, `dealt ${dealt}, design says ${want}${a ? '' : ' (no arrow was fired)'}`);
  }
  check('Shot tiers rise with the draw', tiers.tap < tiers.half && tiers.half < tiers.full && tiers.full < tiers.perfect, JSON.stringify(tiers));

  // ---- 2. Perfect release window -------------------------------------------
  {
    reset();
    aim = [0, -8];
    g.setMouseDown(true);
    let frames = 0;
    for (let i = 0; i < 600; i++) {
      tick();
      if (player.draw >= 1 && player.fullAge >= 0) {
        if (player.fullAge <= ARROW.perfectWindow) frames++;
        else break;
      }
    }
    g.setMouseDown(false);
    tick();
    const late = arrows.list[arrows.list.length - 1];
    check('Perfect window: releasing just after it is not perfect', late && late.perfect === false, `released ${round(player.fullAge, 3)} s after full draw, window is ${ARROW.perfectWindow} s`);
    check('Perfect window is hittable at 60 fps', frames >= 5, `${frames} frames at 60 fps (${ARROW.perfectWindow} s)`);
    reset();
    aim = [0, -8];
    const a = shoot('perfect');
    check('Perfect window: releasing at full draw is perfect', a && a.perfect === true && a.pierce === true, a ? `perfect=${a.perfect}, pierce=${a.pierce}, damage=${a.dmg}` : 'no arrow');
  }

  // ---- 3. Pierce ------------------------------------------------------------
  for (const kind of ['perfect', 'full']) {
    reset();
    const row = [-5, -6.4, -7.8].map((z) => place('purple', 0, z, { stun: 30 }));
    aim = [0, -8];
    const a = shoot(kind);
    fly(a);
    const hit = row.filter((e) => e.hp < e.type.hp).length;
    if (kind === 'perfect') check('Perfect shot pierces a whole line', hit === 3, `${hit} of 3 slimes in a line were hit`);
    else check('Full (not perfect) shot stops at the first enemy', hit === 1, `${hit} of 3 slimes in a line were hit`);
  }

  // ---- 4. Golem back weak point ---------------------------------------------
  for (const kind of ['tap', 'full']) {
    reset();
    // Facing away and frozen in slam recovery, so the back stays toward the player.
    const e = place('golem', 0, -6, { yaw: Math.PI, recover: 5 });
    aim = [0, -6];
    const a = shoot(kind);
    fly(a);
    const want = ARROW.damage(kind === 'tap' ? 0.2 : 1, false) * 3;
    check(`Golem back core: ${kind} shot deals triple`, a && e.type.hp - e.hp === want, `dealt ${e.type.hp - e.hp}, design says ${want}`);
  }

  // ---- 5. Spitter hood ------------------------------------------------------
  {
    reset();
    const e = place('spitter', 0, -7, { cd: 99 });
    aim = [0, -7];
    tick(30); // let it turn to face the player
    const a = shoot('full');
    fly(a);
    check('Spitter hood blocks a front shot', e.hp === e.type.hp && a && a.dead === true, `hp ${e.hp} of ${e.type.hp}, arrow deflected=${!!(a && a.dead)}`);
    reset();
    const e2 = place('spitter', 0, -7, { cd: 99 });
    aim = [0, -7];
    tick(30);
    const a2 = shoot('perfect');
    fly(a2);
    check('Perfect shot breaks the spitter hood', e2.hooded === false && e2.hp < e2.type.hp, `hooded=${e2.hooded}, hp ${e2.hp} of ${e2.type.hp}`);
  }

  // ---- 6. Ricochet ----------------------------------------------------------
  {
    const spot = coverSpot(7);
    if (!spot) check('Ricochet', false, 'no cover with a clear approach was found');
    else {
      const { c, u } = spot;
      const px = c.x + u.x * 7;
      const pz = c.z + u.z * 7;
      // Aim off-center so the arrow leaves at a clear angle.
      const side = { x: -u.z, z: u.x };
      const tx = c.x + side.x * c.r * 0.6;
      const tz = c.z + side.z * c.r * 0.6;
      // Expected bounce from plain geometry: ray from the player to the aim point.
      const dl = Math.hypot(tx - px, tz - pz);
      const d = { x: (tx - px) / dl, z: (tz - pz) / dl };
      const ox = px - c.x;
      const oz = pz - c.z;
      const b = ox * d.x + oz * d.z;
      const t = -b - Math.sqrt(b * b - (ox * ox + oz * oz - c.r * c.r));
      const hx = px + d.x * t;
      const hz = pz + d.z * t;
      const n = { x: (hx - c.x) / c.r, z: (hz - c.z) / c.r };
      const dn = d.x * n.x + d.z * n.z;
      const r = { x: d.x - 2 * dn * n.x, z: d.z - 2 * dn * n.z };

      reset(px, pz);
      aim = [tx, tz];
      const a = shoot('full');
      let out = null;
      fly(a, () => {
        if (!out && a.bounces === 0 && !a.stuck) out = { x: a.vel.x, z: a.vel.z };
      });
      if (!a || !out) check('Full shot ricochets off cover', false, a ? 'the arrow never bounced' : 'no arrow');
      else {
        const ol = Math.hypot(out.x, out.z);
        const err = (Math.acos(Math.max(-1, Math.min(1, (out.x * r.x + out.z * r.z) / ol))) * 180) / Math.PI;
        check('Full shot ricochets off cover', true, `bounced once off cover of radius ${round(c.r)}`);
        check('Ricochet leaves at the mirror angle', err < 8, `${round(err, 1)} degrees off a true mirror bounce`);
      }

      reset(px, pz);
      aim = [tx, tz];
      const h = shoot('half');
      fly(h);
      check('Half shot sticks in cover instead of bouncing', h && h.stuck === true && Math.hypot(h.pos.x - hx, h.pos.z - hz) < 1, h ? `stuck=${h.stuck}, ${round(Math.hypot(h.pos.x - hx, h.pos.z - hz))} m from the contact point` : 'no arrow');

      // Bank shot: a slime waiting where the mirror bounce leads.
      reset(px, pz);
      const s = place('purple', hx + r.x * 3, hz + r.z * 3, { stun: 30 });
      aim = [tx, tz];
      const k = shoot('full');
      fly(k);
      check('Bank shot hits an enemy on the mirror line', s.hp < s.type.hp, `slime 3 m along the bounce took ${s.type.hp - s.hp} damage`);
    }
  }

  // ---- 7. Wall slam ---------------------------------------------------------
  {
    const spot = coverSpot(8);
    if (!spot) check('Wall slam', false, 'no cover with a clear approach was found');
    else {
      const { c, u } = spot;
      const side = { x: -u.z, z: u.x };
      const at = (along, lateral) => [c.x + u.x * along + side.x * lateral, c.z + u.z * along + side.z * lateral];
      const face = Math.atan2(u.x, u.z);

      // Pure slam: the golem stands beside the arrow's lane so the arrow misses the
      // cover, but the knockback pushes the golem's body into it.
      reset(...at(8, 1.0));
      const e = place('golem', ...at(1.4, 1.0), { yaw: face, recover: 5 });
      aim = () => [e.pos.x, e.pos.z];
      const a = shoot('perfect');
      let stunned = false;
      fly(a, () => (stunned ||= e.stun > 0));
      for (let i = 0; i < 40; i++) {
        tick();
        stunned ||= e.stun > 0;
      }
      const want = e.type.hp - ARROW.perfectDamage - 2;
      check('Wall slam: perfect knockback into cover stuns and adds 2 damage', stunned && e.hp === want, `stunned=${stunned}, hp ${e.hp} (design says ${want})`);

      // Cover directly behind the golem: the piercing arrow bounces back into it.
      reset(...at(8, 0));
      const e3 = place('golem', ...at(c.r + 0.95 * 0.8 + 0.25, 0), { yaw: face, recover: 5 });
      aim = () => [e3.pos.x, e3.pos.z];
      fly(shoot('perfect'));
      tick(40);
      const total = e3.type.hp - e3.hp;
      if (total > ARROW.perfectDamage + 2) note('Perfect shot at a golem in front of cover', `deals ${total} in one arrow: ${ARROW.perfectDamage} on the way in, then the arrow bounces off the cover and hits the back core for triple, plus the slam. A golem has ${e3.type.hp} health. Intended as a skill shot, or too strong?`);

      // Which enemies can be wall slammed at all? Only ones that survive the perfect shot.
      const survivors = [];
      for (const type of ['small', 'purple', 'big', 'boar', 'beetle', 'golem']) {
        reset();
        let e2;
        try {
          e2 = place(type, 0, -7, { stun: 30 });
        } catch {
          continue;
        }
        const z0 = e2.pos.z;
        aim = [0, -7];
        fly(shoot('perfect'));
        tick(40);
        if (!gone(e2)) survivors.push(`${type} (pushed ${round(Math.abs(e2.pos.z - z0))} m)`);
      }
      if (survivors.length <= 1) note('Wall slam reach', `only a perfect shot can slam, and it deals ${ARROW.perfectDamage}. Enemies that survive it: ${survivors.join(', ') || 'none'}. Every other enemy dies before it can be slammed, so the mechanic is nearly unused until tougher enemies exist.`);
    }
  }

  // ---- 8. Bodies fly, snap shots, nock beat, slime lunge ---------------------
  {
    // A snap shot (under half draw) only hurts what it touches: no splash onto a
    // touching slime, no knockback, and a short reach.
    reset();
    const a1 = place('small', 0, -6, { stun: 30 });
    const b1 = place('small', 0, -6.92, { stun: 30 });
    aim = [0, -6];
    fly(shoot('tap'));
    tick(20);
    check('Snap shot only hurts what it touches', gone(a1) && b1.hp === b1.type.hp, `front slime killed=${gone(a1)}, touching slime took ${b1.type.hp - b1.hp} damage`);

    reset();
    const p1 = place('purple', 0, -6, { stun: 30 });
    const far = place('small', 3, -9.5, { stun: 30 });
    aim = [0, -6];
    const snap = shoot('tap');
    fly(snap);
    const pushed = Math.hypot(p1.kb.x, p1.kb.z);
    tick(30);
    aim = [3, -9.5];
    fly(shoot('tap'));
    tick(10);
    check('Snap shot: 1 damage, no knockback, 7 m reach', p1.hp === 1 && pushed < 0.01 && far.hp === far.type.hp && snap && snap.range === 7, `purple at 6 m: hp ${p1.hp} of 2, knockback ${round(pushed)}; slime at 10 m took ${far.type.hp - far.hp}; range ${snap && snap.range} m`);

    // Nock beat: the next draw cannot start for 0.3 s after an arrow leaves.
    reset();
    aim = [0, -8];
    shoot('tap');
    g.setMouseDown(true);
    tick(Math.round(0.2 / DT));
    const early = player.drawing;
    tick(Math.round(0.2 / DT));
    const later = player.drawing;
    g.setMouseDown(false);
    tick(2);
    check('Nock beat: 0.3 s before the next draw starts', !early && later, `drawing 0.2 s after the shot: ${early}, 0.4 s after: ${later}`);

    // Bodies fly: a slime killed by a full shot is launched along the shot and bumps
    // the slime behind it exactly once.
    reset();
    const a2 = place('small', 0, -6, { stun: 30 });
    const b2 = place('purple', 0, -7.7, { stun: 30 });
    aim = [0, -6];
    fly(shoot('full'));
    const launched = !!a2.fly;
    tick(45);
    check('Bodies fly: a slime killed by a full shot is launched and bumps the one behind once', launched && b2.hp === b2.type.hp - 1, `launched=${launched}, slime behind took ${b2.type.hp - b2.hp} damage (design says 1)`);

    // Slime lunge: a close slime shows its tell, then leaps.
    reset();
    const l1 = place('small', 0, -3.2);
    l1.lungeCd = 0;
    let tell = 0;
    let from = null;
    let leap = 0;
    for (let i = 0; i < 360; i++) {
      tick();
      if (!l1.lunge) continue;
      if (l1.lunge.phase === 0) tell += DT;
      if (l1.lunge.phase === 1 && !from) from = { x: l1.pos.x, z: l1.pos.z };
      if (l1.lunge.phase === 2) {
        leap = Math.hypot(l1.pos.x - from.x, l1.pos.z - from.z);
        break;
      }
    }
    check('Slime lunge: 0.35 s tell, then a 4 m leap', Math.abs(tell - 0.35) < 0.06 && Math.abs(leap - 4) < 0.5, `tell ${round(tell)} s, leap ${round(leap)} m`);
  }

  // ---- 9. Steady hold and Focus streak ----------------------------------------
  {
    // A held full draw stays on the aim line (aim sway was cut).
    reset();
    aim = [0, -8];
    g.setMouseDown(true);
    for (let i = 0; i < 300 && !(player.draw >= 1); i++) tick();
    tick(Math.round(1.5 / DT));
    const before = new Set(arrows.list);
    g.setMouseDown(false);
    tick();
    const held = arrows.list.find((a) => !before.has(a));
    const off = held ? Math.abs((Math.atan2(held.vel.x, held.vel.z) - Math.atan2(0 - player.pos.x, -8 - player.pos.z)) * 180) / Math.PI : 99;
    check('Held full draw stays steady', held && Math.min(off, 360 - off) < 0.5, `arrow left ${round(Math.min(off, 360 - off))} degrees off the aim line after a 1.5 s hold`);

    // Focus: one step per perfect hit, expires after 4 s with enemies alive, and
    // holds while the glade is empty so a streak carries across the wave break.
    reset();
    const e = place('golem', 0, -8);
    aim = () => [e.pos.x, e.pos.z];
    fly(shoot('perfect'));
    const after = state.focus;
    aim = null;
    tick(Math.round(4.3 / DT));
    check('Focus: a perfect hit adds one step, and it expires after 4 s of fighting', after === 1 && state.focus === 0, `focus after a perfect hit: ${after}, after 4.3 s with a golem alive: ${state.focus}`);

    reset();
    const e3 = place('golem', 0, -8);
    aim = () => [e3.pos.x, e3.pos.z];
    fly(shoot('perfect'));
    e3.dead = true;
    aim = null;
    tick(Math.round(6 / DT));
    check('Focus holds while nothing is alive', state.focus === 1, `focus 6 s after the last enemy fell: ${state.focus}`);
  }

  reset();
  return { results };
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 480, height: 300 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${base}?test=1&seed=7`, { waitUntil: 'load' });
await page.waitForFunction(() => typeof window.__sim === 'function', null, { timeout: 60000 });
let out;
try {
  out = await page.evaluate(suite);
} catch (e) {
  out = { crashed: e.message.split('\n')[0] };
}
await browser.close();
if (server) await new Promise((res) => server.httpServer.close(res));

if (out.skipped) {
  console.log(`Mechanic checks skipped: ${out.skipped}.`);
  process.exit(0);
}
if (out.crashed) {
  console.error(`MECHANICS FAIL: the suite crashed: ${out.crashed}`);
  process.exit(1);
}
for (const r of out.results) console.log(`${r.note ? 'NOTE' : r.pass ? 'PASS' : 'FAIL'}  ${r.name}\n      ${r.detail}`);
const failed = out.results.filter((r) => !r.pass);
const notes = out.results.filter((r) => r.note);
if (errors.length) console.error(`Page errors during the run: ${errors.slice(0, 3).join(' | ')}`);
const checks = out.results.length - notes.length;
console.log(`\n${checks - failed.length} of ${checks} mechanic checks passed, ${notes.length} design note(s).`);
process.exit(failed.length || errors.length ? 1 : 0);
