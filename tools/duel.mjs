// Duel probe: one tough creature against a scripted archer, under the guard and opening rule.
// Three archers are compared on the same seeds:
//   duelist: baits the creature's tell and shoots only into its opening
//   front:   keeps its distance and fires perfect shots into the guard (the chip route)
//   quick:   stays close and plinks third draws into the guard as fast as the bow re-nocks
// It answers one design question: does playing the opening beat chipping, and at what risk?
// node tools/duel.mjs <baseUrl> [reactionSeconds=0.2] [runs=5] [guardShare:0.5,golemOpen:0.8]
// Bots see everything and never mistime a perfect: trust comparisons, not absolute times.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');
const [base = 'http://localhost:4173/', rxArg = '0.2', runsArg = '5', chipArg] = process.argv.slice(2);
const rx = Number(rxArg);
const runs = Number(runsArg);
// COMBAT overrides for this run, such as guardChipPerfect:2,golemOpen:0.8
const set = (chipArg || '').split(',').filter(Boolean).map((kv) => [kv.split(':')[0], Number(kv.split(':')[1])]);

function fight(arg) {
  const g = window.__g;
  const { keys, mouse, player, enemies, thorns, state, camera, ARROW, camFwd, camRight, THREE, TUNE } = g;
  const DT = 1 / 60;
  const v = new THREE.Vector3();
  if (g.flow && g.flow.holding) g.flow.skip();
  g.clear();
  for (const [k, val] of arg.set) if (g.COMBAT) g.COMBAT[k] = val;
  let target = null;
  const tick = () => {
    if (target) {
      camera.updateMatrixWorld();
      v.set(target.pos.x, ARROW.height, target.pos.z).project(camera);
      mouse.set(v.x, v.y);
    }
    state.time += DT;
    g.step(DT);
  };
  for (let i = 0; i < 6; i++) tick();
  const ang = (arg.seed * 2.399) % (Math.PI * 2);
  const e = (target = g.spawn(arg.type, Math.sin(ang) * 8, Math.cos(ang) * 8));
  player.pos.set(0, 0, 0);
  const hp0 = player.hp;
  const tally0 = { ...(state.tally || {}) };
  const move = (dx, dz) => {
    keys.clear();
    const l = Math.hypot(dx, dz);
    if (l < 1e-4) return;
    const f = (dx * camFwd.x + dz * camFwd.z) / l;
    const r = (dx * camRight.x + dz * camRight.z) / l;
    if (f > 0.38) keys.add('w');
    if (f < -0.38) keys.add('s');
    if (r > 0.38) keys.add('d');
    if (r < -0.38) keys.add('a');
  };
  const gone = () => e.dead || e.dying >= 0 || e.hp <= 0;
  let shots = 0;
  let down = false;
  const draw = (on) => {
    if (down && !on) shots++;
    down = on;
    g.setMouseDown(on);
  };
  const perfectNow = () => player.draw >= 1 && player.fullAge >= 0 && player.fullAge <= ARROW.perfectWindow - 0.03;
  const full = () => player.draw >= 1;
  let cueAge = -1; // seconds since the creature's tell began
  let held = 0;
  let t = 0;
  let spin = arg.seed % 2 ? 1 : -1;
  for (; t < 45 && !gone() && player.hp > 0; t += DT) {
    const dx = e.pos.x - player.pos.x;
    const dz = e.pos.z - player.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    const ux = dx / d;
    const uz = dz / d;
    const fx = Math.sin(e.yaw || 0);
    const fz = Math.cos(e.yaw || 0);
    const side = ux * fx + uz * fz; // +1 = shooting it in the back
    const open = g.isOpen(e, side);
    const flight = d / ARROW.speed(1);
    const rim = Math.hypot(player.pos.x, player.pos.z);
    // Tangent that circles the creature, flipped when it would run the archer off the rim.
    let tx = -uz * spin;
    let tz = ux * spin;
    if (rim > 10 && tx * player.pos.x + tz * player.pos.z > 0) {
      spin = -spin;
      tx = -tx;
      tz = -tz;
    }
    // Thorns on a collision course get a sidestep in every policy.
    let dodge = null;
    for (const th of thorns) {
      const rxx = player.pos.x - th.pos.x;
      const rzz = player.pos.z - th.pos.z;
      const sp = Math.hypot(th.vel.x, th.vel.z) || 1;
      const along = (rxx * th.vel.x + rzz * th.vel.z) / sp;
      if (along < 0 || along > 9) continue;
      const px = rxx - (th.vel.x / sp) * along;
      const pz = rzz - (th.vel.z / sp) * along;
      if (Math.hypot(px, pz) < 1.3) dodge = Math.hypot(px, pz) > 0.05 ? [px, pz] : [tx, tz];
    }
    const keep = (want) => {
      // Hold a distance while circling.
      const err = d - want;
      move(tx * 0.6 + ux * Math.max(-1, Math.min(1, err)), tz * 0.6 + uz * Math.max(-1, Math.min(1, err)));
    };

    if (arg.policy === 'front') {
      // Chip route: stay away, fire perfects into whatever side it shows.
      if (dodge) move(dodge[0], dodge[1]);
      else keep(arg.type === 'spitter' ? 8 : 7);
      if (e.state === 'charge' && d < 6) g.roll();
      if (!down) draw(true);
      else if (perfectNow()) draw(false);
    } else if (arg.policy === 'quick') {
      // Plinking: stay close and fire third draws as fast as the bow re-nocks.
      if (dodge) move(dodge[0], dodge[1]);
      else keep(5.5);
      if (e.state === 'charge' && d < 6) g.roll();
      if (!down) draw(true);
      else if (player.draw >= 0.36) draw(false);
    } else if (arg.type === 'golem') {
      const cue = e.slam > 0 || e.recover > 0;
      cueAge = cue ? (cueAge < 0 ? 0 : cueAge + DT) : -1;
      if (cue && cueAge >= arg.rx) {
        move(-ux, -uz);
        // Get clear of the slam first, then draw into the recovery.
        if (!down && (d > 4 || e.recover > 0)) draw(true);
        else if (down && perfectNow() && (e.recover > flight || e.slam <= flight)) draw(false);
        else if (down && full() && player.fullAge > ARROW.perfectWindow && open) draw(false);
      } else if (!cue) {
        if (down && full()) draw(false);
        // Stand just outside its reach and let it walk in to start the slam.
        const want = e.slamCd <= 0.6 ? 2.5 : 3.8;
        if (d < want - 0.25) move(-ux, -uz);
        else if (d > want + 0.5) move(ux, uz);
        else keys.clear();
      }
    } else if (arg.type === 'boar') {
      const cue = e.state === 'paw' || e.state === 'charge';
      cueAge = cue ? (cueAge < 0 ? 0 : cueAge + DT) : -1;
      // Lateral distance from the charge lane.
      const lat = Math.abs(-dx * fz + dz * fx);
      const passed = -(dx * fx + dz * fz) < 0;
      if (cue) {
        if (cueAge >= arg.rx) move(tx, tz);
        if (e.state === 'charge' && !passed && lat < 1.25 && d < 5) g.roll();
        if (e.state === 'charge' && (passed || lat > 1.5) && !down) draw(true);
      } else if (open) {
        keys.clear();
        if (!down) draw(true);
        else if (perfectNow()) draw(false);
        else if (full() && player.fullAge > ARROW.perfectWindow) draw(false);
      } else {
        if (down) {
          held += DT;
          if (full() && held > 0.4) {
            draw(false);
            held = 0;
          }
        }
        keep(7);
      }
      if (down && open && perfectNow()) draw(false);
    } else if (arg.type === 'spitter') {
      if (dodge) move(dodge[0], dodge[1]);
      else keep(7);
      const cue = e.wind > 0;
      cueAge = cue ? (cueAge < 0 ? 0 : cueAge + DT) : -1;
      if (!down) draw(true);
      else if (full() && cue && cueAge >= arg.rx) draw(false);
    } else if (arg.type === 'beetle') {
      // Roll past its flank, run round its back, draw and release before it turns.
      if (!e._ph) e._ph = 'circle';
      if (e._ph === 'circle') {
        keep(3.9);
        if (down && perfectNow() && side > -0.25) draw(false);
        else if (!down && side > 0.2) draw(true);
        else if (!down && side < -0.5 && d > 3.2 && d < 4.6 && e.state === 'crawl') {
          move(ux * 0.8 + tx * 0.6, uz * 0.8 + tz * 0.6);
          g.roll();
          e._ph = 'pass';
          e._pt = 0;
        }
      } else if (e._ph === 'pass') {
        e._pt += DT;
        if (e._pt < 0.1) move(ux * 0.8 + tx * 0.6, uz * 0.8 + tz * 0.6);
        else move(tx + (d < 2 ? -ux : 0), tz + (d < 2 ? -uz : 0));
        if (e._pt > 0.5 || (e._pt > 0.32 && side > -0.1)) e._ph = 'shoot';
      } else {
        move(tx + (d < 2 ? -ux : 0), tz + (d < 2 ? -uz : 0));
        if (!down) draw(true);
        else if (perfectNow() && side > -0.25) draw(false);
        else if (full() && player.fullAge > ARROW.perfectWindow) e._ph = 'circle';
      }
      if (down && e._ph === 'circle' && full() && player.fullAge > ARROW.perfectWindow) {
        // Lost the flank: let the arrow go (a chip at best) and circle again.
        draw(false);
      }
    }
    const hpB = e.hp;
    tick();
    if (arg.log && e.hp < hpB) arg.log.push({ t: Math.round(t * 100) / 100, dealt: hpB - e.hp, side: Math.round(side * 100) / 100, open, d: Math.round(d * 10) / 10 });
  }
  draw(false);
  keys.clear();
  const tl = state.tally || {};
  return {
    killed: gone(),
    t: Math.round(t * 10) / 10,
    dmg: Math.round(hp0 - player.hp),
    died: player.hp <= 0,
    shots,
    guardHit: (tl.guardHit || 0) - (tally0.guardHit || 0),
    openHit: (tl.openHit || 0) - (tally0.openHit || 0),
    log: arg.log,
  };
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const rows = [];
for (const type of (process.env.TYPES || 'boar,golem,beetle,spitter').split(',')) {
  for (const policy of (process.env.POLICIES || 'duelist,front,quick').split(',')) {
    const out = [];
    for (let seed = 1; seed <= runs; seed++) {
      const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
      page.on('pageerror', (e) => console.log('pageerror', e.message));
      await page.goto(`${base}?test=1&seed=${seed}&warmup=0`);
      await page.waitForFunction(() => !!window.__g && typeof window.__sim === 'function');
      out.push(await page.evaluate(fight, { type, policy, seed, rx, set, log: process.env.VERBOSE ? [] : null }));
      await page.close();
    }
    if (process.env.VERBOSE) console.log(type, policy, JSON.stringify(out));
    rows.push({
      creature: type,
      archer: policy,
      killed: `${out.filter((o) => o.killed).length}/${runs}`,
      medSeconds: med(out.map((o) => (o.killed ? o.t : 99))),
      medDamageTaken: med(out.map((o) => o.dmg)),
      shots: med(out.map((o) => o.shots)),
      intoGuard: med(out.map((o) => o.guardHit)),
      intoOpening: med(out.map((o) => o.openHit)),
    });
  }
}
console.table(rows);
await browser.close();
