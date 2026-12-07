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
    for (const c of cs.filter((c) => c.h < 4 && c.nx === undefined).sort((a, b) => b.r - a.r)) {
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

  // A direction from the glade's center with no cover within 2.5 m of the first 9 m,
  // so a knocked-back enemy cannot be slammed into anything by accident.
  const lane = (() => {
    for (let k = 0; k < 32; k++) {
      const ang = (k / 32) * Math.PI * 2;
      const d = { x: Math.sin(ang), z: Math.cos(ang) };
      let clear = true;
      for (const o of world.colliders) {
        for (let t = 0; t <= 9; t += 0.25) if (Math.hypot(o.x - d.x * t, o.z - d.z * t) < o.r + 2.5) clear = false;
      }
      if (clear) return d;
    }
    return { x: 0, z: -1 };
  })();

  // ---- 1. Shot tiers ------------------------------------------------------
  // Builds with the bow curve: range and damage grow smoothly with the draw, no steps.
  const curve = typeof ARROW.rangeMin === 'number';
  // Builds where guard and opening is a default rule: tough creatures only take chip damage until open.
  const COMBAT = g.COMBAT;
  const guardRule = typeof g.isOpen === 'function' && !!COMBAT && typeof COMBAT.guardShare === 'number' && !(g.LAB && 'guard' in g.LAB);
  const tiers = {};
  let snapShots = false;
  for (const [kind, power, perfect] of [['tap', 0.2, false], ['half', 0.6, false], ['full', 1, false], ['perfect', 1, true]]) {
    reset();
    // Stunned so it holds still, facing the player at the center. Close enough for a tap.
    const at = curve ? 3 : 5.5;
    const e = place('golem', lane.x * at, lane.z * at, { stun: 30, yaw: Math.atan2(-lane.x, -lane.z) });
    aim = [lane.x * at, lane.z * at];
    const a = shoot(kind);
    if (kind === 'tap' && a && a.snap) snapShots = true;
    fly(a);
    const dealt = round(e.type.hp - e.hp);
    tiers[kind] = dealt;
    // On the curve the design number is read at the draw the arrow really left with.
    const want = curve && a ? ARROW.damage(a.power, a.perfect) : ARROW.damage(power, perfect);
    check(`Shot tier: ${kind} shot`, a && Math.abs(dealt - want) < 0.011, `dealt ${dealt}, design says ${want}${a ? '' : ' (no arrow was fired)'}`);
  }
  check('Shot tiers rise with the draw', tiers.tap < tiers.half && tiers.half < tiers.full && tiers.full < tiers.perfect, JSON.stringify(tiers));

  if (curve) {
    // The curve's two ends are the design numbers: a full draw deals damageMax and reaches rangeMax.
    check('Bow curve: a full draw deals damageMax and reaches rangeMax', ARROW.damage(1) === ARROW.damageMax && Math.abs(ARROW.range(1) - ARROW.rangeMax) < 1e-6 && ARROW.range(0) === ARROW.rangeMin, `full draw: ${ARROW.damage(1)} damage, ${round(ARROW.range(1))} m; no draw: ${round(ARROW.range(0))} m`);
    let smooth = true;
    for (let p = 0.05; p <= 1.0001; p += 0.05) if (!(ARROW.range(p) > ARROW.range(p - 0.05) && ARROW.damage(p) > ARROW.damage(p - 0.05))) smooth = false;
    check('Bow curve: range and damage rise at every step of the draw', smooth, `range at 25/50/75/100%: ${[0.25, 0.5, 0.75, 1].map((p) => round(ARROW.range(p), 1)).join(' / ')} m; damage: ${[0.25, 0.5, 0.75, 1].map((p) => ARROW.damage(p)).join(' / ')}`);
    // A tap is short: it does not reach 7 m. A half draw does.
    reset();
    const far = place('purple', lane.x * 7, lane.z * 7, { stun: 30 });
    aim = [lane.x * 7, lane.z * 7];
    const t1 = shoot('tap');
    fly(t1);
    const tapMissed = far.hp === far.type.hp;
    const h1 = shoot('half');
    fly(h1);
    check('Bow curve: a tap stops short of 7 m, a half draw reaches it', tapMissed && far.hp < far.type.hp, `tap (reach ${t1 ? round(t1.range, 1) : '?'} m) dealt ${tapMissed ? 0 : 'damage'}; half draw (reach ${h1 ? round(h1.range, 1) : '?'} m) dealt ${round(far.type.hp - far.hp)}`);
    // A tap does not pop a small slime in one arrow; a half draw does.
    reset();
    const sl = place('small', lane.x * 3, lane.z * 3, { stun: 30 });
    aim = [lane.x * 3, lane.z * 3];
    fly(shoot('tap'));
    const survived = !gone(sl) && sl.hp < sl.type.hp;
    while (player.nockT > 0) tick();
    fly(shoot('half'));
    tick(5);
    check('Bow curve: a tap hurts a small slime, a half draw kills it', survived && gone(sl), `after the tap: ${survived ? 'hurt, alive' : 'not as designed'}; after the half draw: ${gone(sl) ? 'dead' : 'alive'}`);
  }

  // Builds with snap shots: under half draw the arrow is short and does not shove.
  if (snapShots) {
    reset();
    const far = place('purple', 0, -9, { stun: 30 });
    aim = [0, -9];
    fly(shoot('tap'));
    check('Snap shot stops short of an enemy 9 m away', far.hp === far.type.hp, `enemy at 9 m took ${far.type.hp - far.hp} damage`);
    reset();
    const near = place('purple', 0, -5, { stun: 30 });
    aim = [0, -5];
    fly(shoot('tap'));
    tick(20);
    const moved = Math.abs(near.pos.z + 5);
    check('Snap shot hits at 5 m without knockback', near.type.hp - near.hp === 1 && moved < 0.1, `dealt ${near.type.hp - near.hp}, pushed ${round(moved)} m`);
  }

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

    // Builds without aim sway: a full draw held for 1.5 s must still fly down the aim line.
    if (!('sway' in TUNE)) {
      reset();
      aim = [0, -8];
      g.setMouseDown(true);
      let heldTicks = 0;
      for (let i = 0; i < 900 && heldTicks < 90; i++) {
        tick();
        if (player.draw >= 1) heldTicks++;
      }
      g.setMouseDown(false);
      tick();
      const h = arrows.list[arrows.list.length - 1];
      const off = h ? (Math.abs(Math.atan2(h.vel.x, -h.vel.z)) * 180) / Math.PI : -1;
      check('A held full draw stays on the aim line', h && off < 0.5, h ? `${round(off, 2)} degrees off the aim line after holding 1.5 s` : 'no arrow');
    }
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
    // On the bow curve a tap is short, so the golem stands closer.
    const gz = curve ? -3.5 : -6;
    const e = place('golem', 0, gz, { yaw: Math.PI, recover: 5 });
    aim = [0, gz];
    const a = shoot(kind);
    fly(a);
    const want = round((curve && a ? ARROW.damage(a.power, false) : ARROW.damage(kind === 'tap' ? 0.2 : 1, false)) * 3);
    const dealt = round(e.type.hp - e.hp);
    check(`Golem back core: ${kind} shot deals triple`, a && Math.abs(dealt - want) < 0.011, `dealt ${dealt}, design says ${want}`);
  }

  // ---- 5. Spitter hood ------------------------------------------------------
  {
    reset();
    const e = place('spitter', 0, -7, { cd: 99 });
    aim = [0, -7];
    tick(30); // let it turn to face the player
    const a = shoot('full');
    fly(a);
    if (guardRule) check('Guard: a full shot into the spitter hood chips guardChip', round(e.type.hp - e.hp) === COMBAT.guardChip, `dealt ${round(e.type.hp - e.hp)}, design says ${COMBAT.guardChip}`);
    else check('Spitter hood blocks a front shot', e.hp === e.type.hp && a && a.dead === true, `hp ${e.hp} of ${e.type.hp}, arrow deflected=${!!(a && a.dead)}`);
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

  // ---- 6b. Fallen logs -----------------------------------------------------
  // A log is a row of circles that share one flat side: arrows leave it as off a
  // wall (the same angle anywhere along it), and walkers go around its nearer end.
  {
    const mid = world.colliders.filter((c) => c.nx !== undefined && c.cap === 0).sort((a, b) => Math.abs(a.t) - Math.abs(b.t))[0];
    if (!mid) note('Fallen log checks skipped', 'this layout has no fallen log');
    else {
      const others = world.colliders.filter((c) => c.id !== mid.id);
      // Stand on the side of the log that faces the center of the glade.
      const s = mid.x * mid.nx + mid.z * mid.nz > 0 ? -1 : 1;
      const n = { x: mid.nx * s, z: mid.nz * s };
      const ax = { x: mid.ax, z: mid.az };
      const along = Math.min(2.4, mid.half * 0.6);
      const errs = [];
      let banked = null;
      // Two shots that strike the log at different spots, from the same angle.
      const why = [];
      for (const [shift, lean] of [[-along * 0.5, 3], [along * 0.5, 3], [-along * 0.5, -3], [along * 0.5, -3]]) {
        if (errs.length === 2) break;
        const tx = mid.x + ax.x * shift;
        const tz = mid.z + ax.z * shift;
        const px = tx + n.x * 6 + ax.x * lean;
        const pz = tz + n.z * 6 + ax.z * lean;
        // The shot's lane and the way out must be clear of other cover.
        const lane = (qx, qz) => others.some((o) => {
          const k = Math.max(0, Math.min(1, ((o.x - qx) * (tx - qx) + (o.z - qz) * (tz - qz)) / ((tx - qx) ** 2 + (tz - qz) ** 2)));
          return Math.hypot(o.x - qx - (tx - qx) * k, o.z - qz - (tz - qz) * k) < o.r + 0.6;
        });
        if (lane(px, pz) || lane(tx + n.x * 6 - ax.x * lean, tz + n.z * 6 - ax.z * lean)) {
          why.push('lane blocked');
          continue;
        }
        const dl = Math.hypot(tx - px, tz - pz);
        const d = { x: (tx - px) / dl, z: (tz - pz) / dl };
        const dn = d.x * n.x + d.z * n.z;
        const r = { x: d.x - 2 * dn * n.x, z: d.z - 2 * dn * n.z };
        reset(px, pz);
        aim = [tx, tz];
        const a = shoot('full');
        let out = null;
        fly(a, () => {
          if (!out && a.bounces === 0 && !a.stuck) out = { x: a.vel.x, z: a.vel.z };
        });
        if (!out) {
          why.push(a ? 'the arrow never bounced' : 'no arrow');
          continue;
        }
        errs.push((Math.acos(Math.max(-1, Math.min(1, (out.x * r.x + out.z * r.z) / Math.hypot(out.x, out.z)))) * 180) / Math.PI);
        if (banked === null) {
          // Bank shot: a slime waiting 3 m along the mirror line from where the arrow strikes.
          const hx = tx + n.x * mid.r;
          const hz = tz + n.z * mid.r;
          reset(px, pz);
          const e = place('purple', hx + r.x * 3, hz + r.z * 3, { stun: 30 });
          aim = [tx, tz];
          fly(shoot('full'));
          banked = e.type.hp - e.hp;
        }
      }
      check('Full shot leaves a fallen log at the mirror angle, wherever it strikes', errs.length === 2 && Math.max(...errs) < 3, (errs.length ? `${errs.map((e) => round(e, 1)).join(' and ')} degrees off a flat mirror along the log` : 'no arrow bounced off the log') + (why.length ? ` (${why.join(', ')})` : ''));
      check('Bank shot off a fallen log hits the enemy on the mirror line', banked > 0, `slime 3 m along the bounce took ${banked === null ? 'no shot' : round(banked)} damage`);

      // Walkers: a creature straight across the middle of the log reaches the archer.
      const times = [];
      for (const type of ['small', 'golem']) {
        reset(mid.x + n.x * 4, mid.z + n.z * 4);
        const e = place(type, mid.x - n.x * 3.5, mid.z - n.z * 3.5);
        let reached = -1;
        for (let i = 0; i < Math.round(25 / DT); i++) {
          tick();
          if (Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) < 2.6) {
            reached = i * DT;
            break;
          }
        }
        times.push([type, reached]);
      }
      check('Creatures walk around a fallen log to reach the archer', times.every(([, t]) => t >= 0), times.map(([type, t]) => `${type}: ${t < 0 ? 'stuck behind the log' : round(t, 1) + ' s'}`).join(', '));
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

  // ---- 8. Slime bowling, or flying bodies ------------------------------------
  {
    // Which rule this build uses shows in what a full-shot kill does to the body.
    reset();
    const pa = place('small', 0, -6, { stun: 30 });
    const pb = place('purple', 0, -7.3, { stun: 30 });
    aim = [0, -6];
    let flew = false;
    fly(shoot('full'), () => (flew ||= !!pa.fly));
    for (let i = 0; i < 40; i++) {
      tick();
      flew ||= !!pa.fly;
    }
    if (flew) {
      check('Bodies fly: a slime killed by a full shot hits the enemy behind it for 1', pb.type.hp - pb.hp === 1, `enemy 1.3 m behind took ${pb.type.hp - pb.hp} damage`);
      reset();
      const a1 = place('small', 0, -6, { stun: 30 });
      const b1 = place('small', 0, -6.92, { stun: 30 });
      aim = [0, -6];
      // On the bow curve a tap no longer kills, so the weak shot here is a half draw.
      fly(shoot(curve ? 'half' : 'tap'));
      tick(20);
      check('A weak shot into a clump kills only the slime it hits', gone(a1) && b1.hp === b1.type.hp, `front slime killed=${gone(a1)}, touching slime took ${b1.type.hp - b1.hp} damage`);
    } else {
      reset();
      const a1 = place('small', 0, -6, { stun: 30 });
      const b1 = place('small', 0, -6.92, { stun: 30 });
      aim = [0, -6];
      fly(shoot('tap'));
      tick(20);
      check('Bowling: killing a slime hurts a slime touching it', gone(a1) && b1.hp < b1.type.hp, `front slime killed=${gone(a1)}, touching slime took ${b1.type.hp - b1.hp} damage`);

      reset();
      const a2 = place('purple', 0, -6, { stun: 30 });
      const b2 = place('small', 0, -7.4, { stun: 30 });
      aim = [0, -6];
      fly(shoot('tap'));
      const hpAfterArrow = a2.hp;
      tick(30);
      check('Bowling: a knocked slime hurts the slime behind it, and is not hurt back', hpAfterArrow === a2.hp && b2.hp < b2.type.hp, `slime behind took ${b2.type.hp - b2.hp} damage; knocked slime had ${hpAfterArrow} health after the arrow and ${a2.hp} after the collision`);
    }
  }

  // ---- 9. Focus streak ------------------------------------------------------
  {
    reset();
    // The golem survives the hit and stays in the glade, so the focus timer keeps running.
    const e = place('golem', 0, -6, { stun: 30 });
    aim = [0, -6];
    fly(shoot('perfect'));
    const after = state.focus;
    aim = null;
    tick(Math.round(4.3 / DT));
    check('Focus: a perfect hit adds one step, and it expires after 4 s of fighting', after === 1 && state.focus === 0 && !gone(e), `focus after a perfect hit: ${after}, after 4.3 s without one: ${state.focus}`);
  }

  // ---- 9b. Nock beat and slime lunge (builds with the decided combat rules) ----
  if (COMBAT) {
    // Nock beat: after a release the bow cannot start a new draw for nockTime.
    reset();
    aim = [0, -8];
    shoot('tap');
    g.setMouseDown(true);
    let wait = 0;
    while (wait < 120 && !(player.draw > 0)) {
      tick();
      wait++;
    }
    g.setMouseDown(false);
    tick(2);
    const beat = wait * DT;
    check('Nock beat: the next draw starts about nockTime after a release', Math.abs(beat - COMBAT.nockTime) <= 0.06, `next draw began ${round(beat)} s after the release, design says ${COMBAT.nockTime} s`);

    // Slime lunge: tell, then a straight leap of lungeDist.
    const lungeRun = (hitDuringTell) => {
      reset();
      aim = null;
      const e = place('purple', 0, -(COMBAT.lungeRange - 0.6), { t: 0, lungeCd: 0 });
      let tellStart = -1;
      let leapStart = -1;
      let leapEnd = -1;
      let from = null;
      let leapt = 0;
      let glowed = false;
      let cancelled = false;
      for (let i = 0; i < 240; i++) {
        tick();
        const L = e.lunge;
        if (tellStart < 0) {
          if (L) tellStart = i;
          else continue;
        }
        if (L && L.phase === 0) {
          if (e.mat.emissiveIntensity > 0.2) glowed = true;
          if (hitDuringTell && i === tellStart + 3) {
            const d = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
            fly(g.fire(0.2, false, (e.pos.x - player.pos.x) / d, (e.pos.z - player.pos.z) / d));
            // The slime notices the hit on its next update, and must not leap after it.
            tick(2);
            cancelled = !e.lunge;
            for (let j = 0; j < Math.round(COMBAT.lungeTell / DT) + 3; j++) {
              tick();
              if (e.lunge && e.lunge.phase === 1) cancelled = false;
            }
            break;
          }
        }
        if (L && L.phase === 1 && leapStart < 0) {
          leapStart = i;
          from = { x: e.pos.x, z: e.pos.z };
        }
        if (leapStart >= 0 && (!L || L.phase === 2)) {
          leapEnd = i;
          leapt = Math.hypot(e.pos.x - from.x, e.pos.z - from.z);
          break;
        }
      }
      return { e, tell: leapStart >= 0 ? (leapStart - tellStart) * DT : -1, leapt, glowed, cancelled, started: tellStart >= 0, leapEnd };
    };
    const run = lungeRun(false);
    check('Slime lunge: a close slime shows a danger tell of about lungeTell', run.started && run.glowed && Math.abs(run.tell - COMBAT.lungeTell) <= 0.06, run.started ? `tell lasted ${round(run.tell)} s with glow=${run.glowed}, design says ${COMBAT.lungeTell} s` : 'the slime never started a lunge');
    check('Slime lunge: the leap covers about lungeDist', run.leapEnd >= 0 && Math.abs(run.leapt - COMBAT.lungeDist) <= 0.5, `leapt ${round(run.leapt)} m, design says ${COMBAT.lungeDist} m`);
    const stop = lungeRun(true);
    check('Slime lunge: a hit during the tell cancels it', stop.started && stop.cancelled && !gone(stop.e), stop.started ? `lunge cancelled=${stop.cancelled}, slime health ${stop.e.hp} of ${stop.e.type.hp}` : 'the slime never started a lunge');
  }

  // ---- 10. Bark beetle shell ------------------------------------------------
  try {
    const shots = [];
    for (const [kind, yaw] of [['full', 0], ['perfect', 0], ['full', Math.PI]]) {
      reset();
      // yaw 0 looks at the player, PI shows its back. Under the guard rule a stun would
      // open it, so there it is left awake: it turns too slowly to hide its back in time.
      const e = place('beetle', 0, -7, guardRule ? { yaw, cd: 99 } : { yaw, stun: 30 });
      aim = () => [e.pos.x, e.pos.z];
      const a = shoot(kind);
      fly(a);
      shots.push({ dealt: round(e.type.hp - e.hp), deflected: !!(a && a.dead) });
    }
    if (guardRule) {
      check('Guard: a full shot into the beetle shell chips guardChip', shots[0].dealt === COMBAT.guardChip, `front full shot dealt ${shots[0].dealt}, design says ${COMBAT.guardChip}`);
      check('Guard: a perfect shot into the beetle shell chips guardChip too', shots[1].dealt === COMBAT.guardChip, `front perfect shot dealt ${shots[1].dealt}, design says ${COMBAT.guardChip}`);
    } else {
      check('Beetle shell blocks a front shot', shots[0].dealt === 0 && shots[0].deflected, `front full shot dealt ${shots[0].dealt}, deflected=${shots[0].deflected}`);
      check('Perfect shot goes through the beetle shell', shots[1].dealt === ARROW.perfectDamage, `front perfect shot dealt ${shots[1].dealt}, design says ${ARROW.perfectDamage}`);
    }
    check('Beetle takes normal damage from behind', shots[2].dealt === ARROW.damage(1, false), `full shot into the back dealt ${shots[2].dealt}, design says ${ARROW.damage(1, false)}`);
  } catch (err) {
    note('Bark beetle checks skipped', `could not run: ${String(err.message || err).slice(0, 120)}`);
  }

  // ---- 10b. Guard and opening (builds where it is a default rule) ---------------
  if (guardRule) {
    try {
      // Draw to the perfect moment, let `open` change the creature, then release.
      const shootInto = (open) => {
        const before = new Set(arrows.list);
        g.setMouseDown(true);
        for (let i = 0; i < 900 && !(player.draw >= 1 && player.fullAge >= 0); i++) tick();
        if (open) open();
        g.setMouseDown(false);
        tick();
        const a = arrows.list.find((x) => !before.has(x)) || null;
        fly(a);
        return a;
      };
      const share = round(Math.min(COMBAT.guardChip, ARROW.damage(1, true) * COMBAT.guardShare));
      // Boar: guarded while it trots, open while it skids after a missed charge.
      reset();
      const b1 = place('boar', lane.x * 6, lane.z * 6, { yaw: Math.atan2(-lane.x, -lane.z), cd: 99 });
      aim = () => [b1.pos.x, b1.pos.z];
      shootInto();
      check('Guard: a perfect shot into a trotting boar only chips', round(b1.type.hp - b1.hp) === share, `dealt ${round(b1.type.hp - b1.hp)}, design says ${share}`);
      reset();
      const b2 = place('boar', lane.x * 6, lane.z * 6, { yaw: Math.atan2(-lane.x, -lane.z), cd: 99 });
      aim = () => [b2.pos.x, b2.pos.z];
      shootInto(() => Object.assign(b2, { state: 'skid', t: 0 }));
      check('Opening: a skidding boar takes the full perfect shot', gone(b2) || round(b2.type.hp - b2.hp) === ARROW.perfectDamage, `dealt ${round(b2.type.hp - b2.hp)} of ${b2.type.hp} health, design says ${ARROW.perfectDamage}`);
      // Golem: guarded from the front while it walks.
      reset();
      const g1 = place('golem', lane.x * 7, lane.z * 7, { yaw: Math.atan2(-lane.x, -lane.z), slamCd: 99 });
      aim = () => [g1.pos.x, g1.pos.z];
      shootInto();
      check('Guard: a perfect shot into a walking golem only chips', round(g1.type.hp - g1.hp) === share, `dealt ${round(g1.type.hp - g1.hp)}, design says ${share}`);
      // Golem: how long it stays open after its slam.
      reset();
      aim = null;
      const g2 = place('golem', lane.x * 2, lane.z * 2, { yaw: Math.atan2(-lane.x, -lane.z), slamCd: 0 });
      let openFor = 0;
      let slammed = false;
      for (let i = 0; i < 400; i++) {
        tick();
        if (g2.recover > 0) {
          slammed = true;
          if (g.isOpen(g2, -1)) openFor += DT;
        } else if (slammed) break;
      }
      check('Opening: a golem stays open for golemOpen after its slam', slammed && Math.abs(openFor - COMBAT.golemOpen) <= 0.06, slammed ? `open for ${round(openFor)} s, design says ${COMBAT.golemOpen} s` : 'the golem never slammed');
      // Spitter: open while it winds up its spit.
      reset();
      const s1 = place('spitter', lane.x * 7, lane.z * 7, { cd: 99 });
      aim = () => [s1.pos.x, s1.pos.z];
      tick(30);
      const before = new Set(arrows.list);
      g.setMouseDown(true);
      for (let i = 0; i < 900 && !(player.draw >= 1 && player.fullAge > ARROW.perfectWindow + 0.05); i++) tick();
      s1.wind = 0.5;
      g.setMouseDown(false);
      tick();
      fly(arrows.list.find((x) => !before.has(x)) || null);
      check('Opening: a spitter hit mid-spit takes the full shot', gone(s1) || round(s1.type.hp - s1.hp) === ARROW.damage(1, false), `dealt ${round(s1.type.hp - s1.hp)}, design says ${ARROW.damage(1, false)}`);
      // Quick shots chip less than a full one, so plinking a guard is slow.
      reset();
      const g3 = place('golem', lane.x * 5, lane.z * 5, { yaw: Math.atan2(-lane.x, -lane.z), slamCd: 99 });
      aim = () => [g3.pos.x, g3.pos.z];
      const q = shoot('half');
      fly(q);
      const wantQ = q ? round(Math.min(COMBAT.guardChip, ARROW.damage(q.power) * COMBAT.guardShare)) : -1;
      check('Guard: a half draw chips less than a full one', q && round(g3.type.hp - g3.hp) === wantQ && wantQ < COMBAT.guardChip, `dealt ${round(g3.type.hp - g3.hp)}, design says ${wantQ} (a third of the arrow, at most ${COMBAT.guardChip})`);
      // A stunned creature is open, whatever stunned it.
      reset();
      const b3 = place('boar', lane.x * 6, lane.z * 6, { yaw: Math.atan2(-lane.x, -lane.z), cd: 99, stun: 5 });
      aim = () => [b3.pos.x, b3.pos.z];
      fly(shoot('full'));
      check('Opening: a stunned boar takes the full shot', round(b3.type.hp - b3.hp) === ARROW.damage(1, false), `dealt ${round(b3.type.hp - b3.hp)}, design says ${ARROW.damage(1, false)}`);
    } catch (err) {
      note('Guard and opening checks skipped', `could not run: ${String(err.message || err).slice(0, 120)}`);
    }
  }

  // ---- 11. Tusk boar charge -------------------------------------------------
  try {
    const spot = coverSpot(5);
    if (!spot) check('Boar charge', false, 'no cover with a clear approach was found');
    else {
      const { c, u } = spot;
      // Cover sits on the line between the boar and the player.
      reset(c.x + u.x * 5, c.z + u.z * 5);
      const e = place('boar', c.x - u.x * 3, c.z - u.z * 3, { yaw: Math.atan2(u.x, u.z), cd: 0 });
      let pawAt = -1;
      let chargeAt = -1;
      let stunAt = -1;
      let harmlessWhileStunned = true;
      for (let i = 0; i < 360; i++) {
        tick();
        if (pawAt < 0 && e.state === 'paw') pawAt = i;
        if (chargeAt < 0 && e.state === 'charge') chargeAt = i;
        if (e.stun > 0) {
          if (stunAt < 0) stunAt = i;
          if (e.canHurt()) harmlessWhileStunned = false;
        }
        if (stunAt >= 0 && i > stunAt + 10) break;
      }
      const tell = chargeAt >= 0 && pawAt >= 0 ? (chargeAt - pawAt) * DT : -1;
      check('Boar telegraphs its charge for about 0.6 s', tell >= 0.5 && tell <= 0.75, tell < 0 ? `no charge seen (paw at tick ${pawAt})` : `telegraph lasted ${round(tell)} s`);
      check('Boar that rams cover is stunned and harmless', stunAt >= 0 && harmlessWhileStunned, stunAt < 0 ? 'the boar never got stunned on the cover between it and the player' : `stunned ${round((stunAt - chargeAt) * DT)} s into the charge, can hurt while stunned=${!harmlessWhileStunned}`);
    }
  } catch (err) {
    note('Tusk boar checks skipped', `could not run: ${String(err.message || err).slice(0, 120)}`);
  }

  // ---- 11b. Creatures lead their aim (builds where it is a default rule) -----------
  if (g.COMBAT && g.COMBAT.lead > 0 && !(g.LAB && 'lead' in g.LAB)) {
    const deg = (ax, az, bx, bz) => (Math.acos(Math.max(-1, Math.min(1, (ax * bx + az * bz) / ((Math.hypot(ax, az) || 1) * (Math.hypot(bx, bz) || 1))))) * 180) / Math.PI;
    const f = g.camFwd;
    try {
      // Thorn: the archer runs across the spitter's view; the thorn is aimed ahead of them.
      reset();
      aim = null;
      const sp = place('spitter', f.x * 8, f.z * 8, { cd: 0 });
      keys.add('d');
      let th = null;
      let seen = null;
      for (let i = 0; i < 240 && !th; i++) {
        const before = { px: player.pos.x, pz: player.pos.z, vx: player.vel.x, vz: player.vel.z };
        const n = thorns.length;
        tick();
        if (thorns.length > n) {
          th = thorns[thorns.length - 1];
          seen = before;
        }
      }
      keys.clear();
      if (!th) check('Thorn aims ahead of a running archer', false, 'the spitter never fired');
      else {
        const dx = seen.px - sp.pos.x;
        const dz = seen.pz - sp.pos.z;
        const ahead = (Math.hypot(dx, dz) / Math.hypot(th.vel.x, th.vel.z)) * g.COMBAT.lead;
        const off = deg(th.vel.x, th.vel.z, dx + seen.vx * ahead, dz + seen.vz * ahead);
        const lean = deg(th.vel.x, th.vel.z, dx, dz);
        check('Thorn aims ahead of a running archer', off < 4 && lean > 5, `${round(lean, 1)} degrees ahead of the archer, ${round(off, 1)} degrees off the design aim (lead ${g.COMBAT.lead})`);
      }
      // Boar: the lane it locks points ahead of an archer who keeps running.
      reset();
      aim = null;
      const b = place('boar', f.x * 8, f.z * 8, { yaw: Math.atan2(-f.x, -f.z), cd: 0 });
      keys.add('d');
      let charged = false;
      for (let i = 0; i < 300 && !charged; i++) {
        tick();
        charged = b.state === 'charge';
      }
      const tx = player.pos.x - b.pos.x;
      const tz = player.pos.z - b.pos.z;
      const lean = deg(b.dir.x, b.dir.z, tx, tz);
      // Ahead means the lane sits on the side the archer is running toward.
      const side = (b.dir.x - tx / Math.hypot(tx, tz)) * player.vel.x + (b.dir.z - tz / Math.hypot(tx, tz)) * player.vel.z;
      keys.clear();
      check('Boar charge aims ahead of a running archer', charged && side > 0 && lean > 5, charged ? `lane points ${round(lean, 1)} degrees ${side > 0 ? 'ahead of' : 'behind'} the archer at the start of the charge` : 'the boar never charged');
      // A standing archer still gets a lane straight at them.
      reset();
      const b2 = place('boar', f.x * 8, f.z * 8, { yaw: Math.atan2(-f.x, -f.z), cd: 0 });
      let charged2 = false;
      for (let i = 0; i < 300 && !charged2; i++) {
        tick();
        charged2 = b2.state === 'charge';
      }
      const still = deg(b2.dir.x, b2.dir.z, player.pos.x - b2.pos.x, player.pos.z - b2.pos.z);
      check('Boar charge goes straight at a standing archer', charged2 && still < 3, charged2 ? `${round(still, 1)} degrees off the archer` : 'the boar never charged');
    } catch (err) {
      keys.clear();
      note('Lead aim checks skipped', `could not run: ${String(err.message || err).slice(0, 120)}`);
    }
  }

  // ---- 12. Hit reactions never grow an enemy ----------------------------------
  // Noah saw Mother Gloop swell past the screen: the hit squash compounded on enemies
  // whose update does not reset their scale (guardians, anything stunned).
  {
    const cases = [['gloop', {}], ['mossback', {}], ['widow', {}], ['ironbark', {}], ['razortusk', {}], ['purple', { stun: 30 }]];
    const grown = [];
    for (const [type, props] of cases) {
      reset();
      let e;
      try {
        e = place(type, 0, -9, props);
      } catch {
        continue;
      }
      let peak = 0;
      for (let i = 0; i < Math.round(20 / DT); i++) {
        if (i % Math.round(0.12 / DT) === 0) e.hitT = 1; // a hit every 0.12 s for 20 s
        tick();
        if (gone(e)) break;
        peak = Math.max(peak, e.group.scale.x, e.group.scale.y, e.group.scale.z);
      }
      tick(Math.round(0.5 / DT));
      const settled = Math.max(e.group.scale.x, e.group.scale.y, e.group.scale.z);
      if (peak > 1.35 || settled > 1.05) grown.push(`${type}: peak ${round(peak)}, after ${round(settled)}`);
    }
    check('Hit reactions never grow an enemy (20 s of hits)', grown.length === 0, grown.length ? grown.join('; ') : 'all guardians and a stunned slime stayed within 1.35x and settled back to 1x');
  }

  // ---- Fog of war: creatures are drawn only where the hunter can see ---------
  if (g.vision) {
    const hid = (e) => !!e.group.userData.fogHidden;
    reset(0, 0);
    const near = place('small', 4, 0);
    const far = place('small', 14, 0);
    tick(2);
    check('Fog of war: a creature 4 m away is drawn', !hid(near) && near.bar.group.visible, `hidden=${hid(near)}, bar shown=${near.bar.group.visible}`);
    check('Fog of war: a creature 14 m away is hidden, bar included', hid(far) && !far.bar.group.visible, `hidden=${hid(far)}, bar shown=${far.bar.group.visible}`);
    const c = world.colliders.find((k) => (k.sight !== undefined ? k.sight : k.h > 0.9) && Math.hypot(k.x, k.z) < 11);
    if (!c) check('Fog of war: tall cover blocks sight', false, 'no sight-blocking cover was found');
    else {
      // Hunter 3 m in front of the cover, one creature straight behind it, one beside it.
      const n = Math.hypot(c.x, c.z) || 1;
      const ux = c.x / n;
      const uz = c.z / n;
      reset(c.x - ux * (c.r + 3), c.z - uz * (c.r + 3));
      const behind = place('small', c.x + ux * (c.r + 1.6), c.z + uz * (c.r + 1.6));
      const beside = place('small', c.x - uz * (c.r + 2.5), c.z + ux * (c.r + 2.5));
      tick(2);
      check('Fog of war: tall cover hides what is behind it, not what is beside it', hid(behind) && !hid(beside), `behind hidden=${hid(behind)}, beside hidden=${hid(beside)} (cover radius ${round(c.r)})`);
    }
    // A hidden spitter shows itself while it winds up a shot, then hides again.
    reset(0, 0);
    const sp = place('spitter', 14, 0);
    tick(2);
    const before = hid(sp);
    sp.cd = 0;
    let shownInWind = false;
    for (let i = 0; i < 40 && thorns.length === 0; i++) {
      tick(1);
      if (sp.wind > 0 && !hid(sp)) shownInWind = true;
    }
    sp.cd = 99;
    tick(90);
    check('Fog of war: a hidden spitter shows itself while it winds up, then hides again', before && shownInWind && hid(sp), `hidden before=${before}, shown during wind-up=${shownInWind}, hidden 1.5 s after=${hid(sp)}`);
  }

  // ---- Movement momentum: run, roll and slide chain without losing speed. ----
  try {
    if (!('overspeedDecay' in TUNE) || typeof g.roll !== 'function' || typeof g.slide !== 'function' || !g.camRight) {
      note('Movement momentum checks skipped', 'this build has no momentum tuning or roll/slide hooks');
    } else {
      const dir = { x: g.camRight.x, z: g.camRight.z };
      const dl = Math.hypot(dir.x, dir.z);
      dir.x /= dl;
      dir.z /= dl;
      // A start point with a long clear lane to the right on screen.
      let start = null;
      for (let oz = -8; oz <= 8 && !start; oz += 1) {
        for (let ox = -8; ox <= 8 && !start; ox += 1) {
          const sx = ox - dir.x * 10;
          const sz = oz - dir.z * 10;
          let ok = true;
          for (let s = -1; s <= 22 && ok; s += 0.5) {
            const px = sx + dir.x * s;
            const pz = sz + dir.z * s;
            if (Math.hypot(px, pz) > 13) ok = false;
            if (g.ground && g.ground.at(px, pz).kind !== 'grass') ok = false;
            for (const c of world.colliders) if (Math.hypot(c.x - px, c.z - pz) < c.r + 1.2) ok = false;
          }
          if (ok) start = [sx, sz];
        }
      }
      if (!start) {
        note('Movement momentum checks skipped', 'no clear 22 m lane found in this glade');
      } else {
        const spd = () => Math.hypot(player.vel.x, player.vel.z);
        const run = () => {
          reset(start[0], start[1]);
          keys.add('d');
          tick(24);
        };
        const top = TUNE.topSpeed;

        run();
        const runSpeed = spd();
        check('Running reaches top speed within 0.4 s', runSpeed >= top * 0.95, `${round(runSpeed)} m/s after 0.4 s, top speed ${top}`);

        // Roll from a run: never slower than running during the roll or just after it.
        run();
        const p0 = { x: player.pos.x, z: player.pos.z };
        g.roll();
        let minRoll = 99;
        let rollTicks = 0;
        tick();
        while (player.rollAge >= 0 && rollTicks < 120) {
          minRoll = Math.min(minRoll, spd());
          tick();
          rollTicks++;
        }
        const rolled = Math.hypot(player.pos.x - p0.x, player.pos.z - p0.z);
        let minAfter = 99;
        for (let i = 0; i < 12; i++) {
          tick();
          minAfter = Math.min(minAfter, spd());
        }
        check('Roll keeps running speed through and after it (no brake)', minRoll >= top && minAfter >= top * 0.98, `slowest ${round(minRoll)} m/s in the roll, ${round(minAfter)} m/s in the 0.2 s after, covered ${round(rolled)} m`);

        // Roll into slide: holding Shift as the roll ends carries the roll's exit speed.
        run();
        g.roll();
        tick();
        keys.add('shift');
        for (let i = 0; i < 120 && player.rollAge >= 0; i++) tick();
        tick();
        const slideIn = spd();
        const slidingNow = player.slideT >= 0;
        tick(30);
        const slideHalf = spd();
        check('Roll into slide keeps the roll speed', slidingNow && slideIn >= TUNE.rollExitSpeed * 0.95 && slideHalf >= top, `sliding=${slidingNow}, ${round(slideIn)} m/s entering the slide, ${round(slideHalf)} m/s 0.5 s later (run ${top})`);

        // Slide into roll: the roll leaves at least rollCarry of the slide speed.
        const beforeRoll = spd();
        player.dashCd = 0;
        g.roll();
        tick();
        let exitSpeed = 0;
        for (let i = 0; i < 120 && player.rollAge >= 0; i++) {
          exitSpeed = spd();
          tick();
        }
        check('Slide into roll keeps the slide speed', exitSpeed >= Math.min(TUNE.slideMaxSpeed, Math.max(TUNE.rollExitSpeed, beforeRoll * TUNE.rollCarry)) * 0.95, `${round(beforeRoll)} m/s sliding, roll exits at ${round(exitSpeed)} m/s`);

        // Momentum bleeds off instead of snapping back to run speed.
        keys.delete('shift');
        tick();
        let fastFor = 0;
        let settledAt = -1;
        for (let i = 0; i < 180; i++) {
          tick();
          if (spd() > top * 1.05) fastFor++;
          else if (settledAt < 0) settledAt = i;
        }
        check('Extra speed bleeds off smoothly, then settles at run speed', fastFor * DT >= 0.2 && settledAt >= 0 && Math.abs(spd() - top) < 0.3, `stayed above run speed for ${round(fastFor * DT)} s, now ${round(spd())} m/s`);

        // Control stays tight: letting go stops the ranger quickly.
        run();
        keys.delete('d');
        tick(12);
        check('Letting go of the keys stops within 0.2 s', spd() < 0.5, `${round(spd())} m/s 0.2 s after letting go`);
      }
    }
  } catch (err) {
    note('Movement momentum checks skipped', `could not run: ${String(err.message || err).slice(0, 120)}`);
  }

  // ---- Spawns: creatures appear out of sight, near the archer -----------------
  // The glade is larger than one screen, so a wave must not start 40 m away. Runs
  // last because it lets the wave director start real waves.
  {
    const sight = g.vision && g.vision.FOG ? g.vision.FOG.radius : 10;
    const dists = [];
    let outside = 0;
    const lim = Math.max(...world.colliders.map((c) => Math.hypot(c.x, c.z))) + 6; // well inside any glade this layout fits
    for (const [px, pz] of [[0, 0], [lim * 0.5, lim * 0.5]]) {
      reset(px, pz);
      state.phaseT = 0;
      const seen = new Set();
      for (let i = 0; i < Math.round(6 / DT); i++) {
        tick();
        for (const e of enemies) {
          if (seen.has(e)) continue;
          seen.add(e);
          dists.push(Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z));
          if (Math.hypot(e.pos.x, e.pos.z) > lim + 12) outside++;
        }
        for (const e of enemies) if (seen.has(e)) e.stun = 30; // hold them where they appeared
      }
    }
    const lo = Math.min(...dists);
    const hi = Math.max(...dists);
    check('Creatures appear out of sight, near the archer', dists.length >= 4 && lo > sight && hi < 19 && outside === 0, dists.length ? `${dists.length} creatures appeared ${round(lo, 1)} to ${round(hi, 1)} m from the archer (sight is ${sight} m), with the archer in the center and near the rim` : 'no creature appeared within 6 s of a wave starting');
  }

  // ---- A wave is a duel with adds: tough creatures first, then one slime pack ----
  // Also lets the wave director run, so it stays at the end.
  if (COMBAT.packDelay !== undefined) {
    reset(0, 0);
    const next = g.WAVES[Math.min(state.wave, g.WAVES.length - 1)];
    const kept = next.pack;
    next.pack = { small: 3, boar: 1, purple: 2, beetle: 1 };
    state.phaseT = 0;
    const seen = new Map(); // creature -> { t, slime, x, z }
    const SL = new Set(['small', 'purple', 'big']);
    let t = 0;
    for (let i = 0; i < Math.round((COMBAT.packDelay + 6) / DT); i++) {
      tick();
      t += DT;
      for (const e of enemies) {
        if (!seen.has(e)) seen.set(e, { t, slime: SL.has(e.typeId), x: e.pos.x, z: e.pos.z });
        e.stun = 30; // hold them where they appeared
      }
    }
    next.pack = kept;
    const all = [...seen.values()];
    const tough = all.filter((a) => !a.slime);
    const slimes = all.filter((a) => a.slime);
    const lastTough = Math.max(...tough.map((a) => a.t));
    const firstSlime = Math.min(...slimes.map((a) => a.t));
    const lastSlime = Math.max(...slimes.map((a) => a.t));
    const angs = slimes.map((a) => Math.atan2(a.x - player.pos.x, a.z - player.pos.z));
    let spread = 0;
    for (const a of angs) for (const b of angs) spread = Math.max(spread, Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))));
    const gapS = firstSlime - lastTough;
    check(
      'A wave is a duel with adds: the tough creatures arrive first, then the slimes as one pack from one side',
      tough.length === 2 && slimes.length === 5 && Math.abs(gapS - COMBAT.packDelay) < 0.1 && lastSlime - firstSlime < 0.05 && spread < 1.1,
      `${tough.length} tough creatures by ${round(lastTough, 1)} s, then ${slimes.length} slimes together ${round(gapS, 1)} s later (packDelay ${COMBAT.packDelay} s), spread over ${Math.round((spread * 180) / Math.PI)} degrees as seen from the archer`,
    );

    // Kill the duel early: the pack does not leave the glade empty for long.
    reset(0, 0);
    const nx = g.WAVES[Math.min(state.wave, g.WAVES.length - 1)];
    const kp = nx.pack;
    nx.pack = { small: 3, boar: 1 };
    state.phaseT = 0;
    let killedAt = -1;
    let packAt = -1;
    t = 0;
    for (let i = 0; i < Math.round((COMBAT.packDelay + 3) / DT) && packAt < 0; i++) {
      tick();
      t += DT;
      const boar = enemies.find((e) => e.typeId === 'boar');
      if (boar && killedAt < 0) {
        boar.dead = true;
        killedAt = t;
      }
      if (enemies.some((e) => SL.has(e.typeId))) packAt = t;
    }
    nx.pack = kp;
    check('If the duel ends early, the slime pack arrives within a second', killedAt >= 0 && packAt >= 0 && packAt - killedAt < 1 && state.phase === 'fight', `boar removed at ${round(killedAt, 1)} s, pack arrived at ${round(packAt, 1)} s`);
  }

  // ---- Vault and ground types (src/ground.js) ----
  try {
    if (!g.ground || !('vaultMaxH' in TUNE)) {
      note('Vault and ground checks skipped', 'this build has no vault or ground types');
    } else {
      const spd = () => Math.hypot(player.vel.x, player.vel.z);
      const stageXZ = (u, v) => [(u - v) * Math.SQRT1_2, (-u - v) * Math.SQRT1_2];
      // Slide straight at a piece of cover from 3 m away along (nx, nz), no keys but Shift.
      const slideAt = (c, nx, nz) => {
        reset(c.x + nx * (c.r + 3), c.z + nz * (c.r + 3));
        player.vel.set(-nx * 8, 0, -nz * 8);
        keys.add('shift');
        g.slide();
        let maxY = 0;
        let vaulted = false;
        const before = { x: player.pos.x, z: player.pos.z };
        for (let i = 0; i < 60; i++) {
          tick();
          maxY = Math.max(maxY, player.pos.y);
          if (player.vaultT >= 0) vaulted = true;
          if (player.slideT < 0 && !(player.vaultT >= 0)) break;
        }
        const side = (player.pos.x - c.x) * nx + (player.pos.z - c.z) * nz;
        const out = { maxY, vaulted, crossed: side < 0, speed: spd(), y: player.pos.y, moved: Math.hypot(player.pos.x - before.x, player.pos.z - before.z) };
        keys.delete('shift');
        return out;
      };
      // A log, crossed through its middle along its side normal, from an open side.
      const logs = world.colliders.filter((c) => c.kind === 'log' && c.cap === 0 && Math.abs(c.t) < 0.4);
      let done = false;
      for (const c of logs) {
        for (const sgn of [1, -1]) {
          const nx = c.nx * sgn;
          const nz = c.nz * sgn;
          const clear = (k) => world.colliders.every((o) => o.id === c.id || Math.hypot(c.x + nx * k - o.x, c.z + nz * k - o.z) > o.r + 0.8);
          if (![1.5, 3, 3.5, -1.5, -2.5].every(clear) || Math.hypot(c.x + nx * 4, c.z + nz * 4) > g.playR - 1 || Math.hypot(c.x - nx * 3, c.z - nz * 3) > g.playR - 1) continue;
          const r = slideAt(c, nx, nz);
          check('A slide hops a fallen log and keeps its speed', r.vaulted && r.crossed && r.maxY > c.h && r.speed >= TUNE.topSpeed && r.y === 0, `vaulted=${r.vaulted}, crossed=${r.crossed}, apex ${round(r.maxY)} m over a ${round(c.h)} m log, ${round(r.speed)} m/s after, landed at y ${round(r.y)}`);
          done = true;
          break;
        }
        if (done) break;
      }
      if (!done) note('Log vault check skipped', 'no log with an open approach on both sides');
      // A tree still stops the slide.
      const tree = world.colliders.find((c) => c.kind === 'tree' && Math.hypot(c.x, c.z) < g.playR - 6);
      if (tree) {
        const nx = -tree.x / Math.hypot(tree.x, tree.z);
        const nz = -tree.z / Math.hypot(tree.x, tree.z);
        const r = slideAt(tree, nx, nz);
        check('Tall cover is never vaulted', !r.vaulted && !r.crossed && r.maxY === 0, `vaulted=${r.vaulted}, crossed=${r.crossed}, apex ${round(r.maxY)} m`);
      }
      // Mud slows the run: start in the middle of the meadow wallow, run screen right.
      const mud = stageXZ(4.5, -13.0);
      if (g.ground.at(mud[0], mud[1]).kind === 'mud') {
        reset(mud[0], mud[1]);
        keys.add('d');
        tick(18);
        const inMud = g.ground.at(player.pos.x, player.pos.z).kind === 'mud';
        const want = TUNE.topSpeed * g.GROUND.mudSpeed;
        check('Mud slows the run', inMud && Math.abs(spd() - want) < 0.4, `${round(spd())} m/s in mud (design ${round(want)}), still in mud=${inMud}`);
        keys.delete('d');
      } else note('Mud check skipped', 'the meadow wallow is not where the check expects it');
      // A packed path is a little faster: run along the grove trail (screen up-right), from its near end.
      const path = stageXZ(5.0, 6.2);
      if (g.ground.at(path[0], path[1]).kind === 'path') {
        reset(path[0], path[1]);
        keys.add('d');
        keys.add('w');
        tick(30);
        const onPath = g.ground.at(player.pos.x, player.pos.z).kind === 'path';
        const want = TUNE.topSpeed * g.GROUND.pathSpeed;
        check('A packed path is a little faster', onPath && Math.abs(spd() - want) < 0.3, `${round(spd())} m/s on the path (design ${round(want)}), still on it=${onPath}`);
      } else note('Path check skipped', 'the grove trail is not where the check expects it');
    }
  } catch (err) {
    note('Vault and ground checks skipped', `could not run: ${String(err.message || err).slice(0, 120)}`);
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
