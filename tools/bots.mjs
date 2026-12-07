// Scripted bots that play the real simulation headlessly and report balance numbers.
// node tools/bots.mjs <baseUrl> [bots=afk,turretTap,...,carelessFull] [runs=5] [maxSeconds=600] [extraQuery]
// A bot is a per-tick policy with direct input access through window.__g (?test=1).
// COVER=1 gives the bots cover sense: they pick targets with a clear shot, hold fire
// when there is none, and steer around cover. Without it they ignore cover entirely.
// HURTBY=1 lists what hurt the archer, by wave and source.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');
const [base = 'http://localhost:4173/', botList = 'afk,turretTap,kiteTap,kiteHalf,kiteFull', runs = '5', maxS = '600', extra = ''] = process.argv.slice(2);

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

// Runs inside the page.
function runBot({ bot, maxS, aimNoiseDeg, timingNoise, tapRange, waves, lead, coverSense }) {
  const g = window.__g;
  const cover = g.world.colliders;
  const playR = g.playR || 24.1; // how far the archer can walk from the center
  const reach = (g.ARROW.range ? g.ARROW.range(1) : 26) - 2; // a full draw lands this far, with a margin
  // A draft wave table for this run only: WAVES='[{"boar":1,"small":3}, ...]' replaces the first packs.
  if (waves && g.WAVES) waves.forEach((pack, i) => (g.WAVES[i].pack = pack));
  // LEAD=0 compares against creatures that aim at the archer instead of ahead.
  if (lead !== null && g.COMBAT) g.COMBAT.lead = lead;
  const { THREE, keys, mouse, player, enemies, thorns, state, camera, ARROW, camFwd, camRight } = g;
  if (g.flow && g.flow.holding) g.flow.skip();
  const v = new THREE.Vector3();
  const gauss = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) * 1.73;
  let noise = 0;
  const aimAt = (x, z) => {
    const dx = x - player.pos.x;
    const dz = z - player.pos.z;
    const c = Math.cos(noise);
    const s = Math.sin(noise);
    v.set(player.pos.x + dx * c - dz * s, ARROW.height, player.pos.z + dx * s + dz * c).project(camera);
    mouse.set(v.x, v.y);
  };
  const moveDir = (dx, dz) => {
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
  // Is the straight line from (ax, az) to (bx, bz) free of cover, with `pad` to spare?
  const segFree = (ax, az, bx, bz, pad) => {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz) || 1;
    for (const c of cover) {
      const t = ((c.x - ax) * dx + (c.z - az) * dz) / len;
      if (t <= 0 || t >= len) continue;
      if (Math.hypot(ax + (dx / len) * t - c.x, az + (dz / len) * t - c.z) < c.r + pad) return false;
    }
    return true;
  };
  // COVER=1: is the straight shot from the archer to (x, z) free of cover?
  const clearShot = (x, z) => segFree(player.pos.x, player.pos.z, x, z, 0.15);
  // Where to stand to shoot a target the bot has to walk to: the nearest spot 6 to 10 m
  // from it with a clear shot, and one the bot can walk to in a straight line if there is
  // one. Picked afresh twice a second. Walking straight at a target behind a fallen log
  // pinned the bot against the log; a spot to one side takes it round the end.
  let spot = null;
  let spotAt = -1;
  let spotFor = null;
  const standSpot = (e) => {
    if (spot && spotFor === e && state.time - spotAt < 0.5) return spot;
    let best = null;
    let bs = 1e9;
    for (const rad of [6, 10]) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const x = e.pos.x + Math.sin(a) * rad;
        const z = e.pos.z + Math.cos(a) * rad;
        if (Math.hypot(x, z) > playR - 1) continue;
        if (cover.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + 0.8)) continue;
        if (!segFree(x, z, e.pos.x, e.pos.z, 0.15)) continue;
        // Keep to the spot already chosen unless another is clearly better.
        const keep = spot && spotFor === e && Math.hypot(x - spot[0], z - spot[1]) < 0.01 ? -2 : 0;
        const sc = Math.hypot(x - player.pos.x, z - player.pos.z) + (segFree(player.pos.x, player.pos.z, x, z, 0.7) ? 0 : 15) + keep;
        if (sc < bs) { bs = sc; best = [x, z]; }
      }
    }
    spot = best || [e.pos.x, e.pos.z];
    spotAt = state.time;
    spotFor = e;
    return spot;
  };
  const nearest = () => {
    let best = null;
    let bd = 1e9;
    let seen = false;
    for (const e of enemies) {
      if (e.dying >= 0 || e.dead) continue;
      const d = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
      // With cover sense, any target in the clear beats a nearer one behind cover.
      const vis = !coverSense || clearShot(e.pos.x, e.pos.z);
      if ((vis && !seen) || (vis === seen && d < bd)) { bd = d; best = e; seen = vis; }
    }
    hidden = best && !seen ? best : null;
    return [best, bd];
  };
  let hidden = null;
  let lastHitAt = state.time;
  let hitsSeen = state.hits;
  // backOff: how close a creature gets before the bot gives ground. dodge: sidestep thorns.
  const kite = (backOff = 9, dodge = true) => {
    let fx = 0;
    let fz = 0;
    for (const e of enemies) {
      const dx = player.pos.x - e.pos.x;
      const dz = player.pos.z - e.pos.z;
      const d = Math.max(0.3, Math.hypot(dx, dz));
      if (d > backOff || e.typeId === 'spitter') continue;
      fx += dx / (d * d * d) * 4;
      fz += dz / (d * d * d) * 4;
    }
    for (const t of dodge ? thorns : []) {
      // Sidestep thorns on a collision course.
      const rx = player.pos.x - t.pos.x;
      const rz = player.pos.z - t.pos.z;
      const sp = Math.hypot(t.vel.x, t.vel.z);
      const along = (rx * t.vel.x + rz * t.vel.z) / sp;
      if (along < 0 || along > 8) continue;
      const px = rx - (t.vel.x / sp) * along;
      const pz = rz - (t.vel.z / sp) * along;
      const pd = Math.hypot(px, pz);
      if (pd < 1.2) {
        const sx = pd > 0.05 ? px / pd : -t.vel.z / sp;
        const sz = pd > 0.05 ? pz / pd : t.vel.x / sp;
        fx += sx * 1.5;
        fz += sz * 1.5;
      }
    }
    // What the bot walks at: a target behind cover, one beyond the bow's reach, or one
    // more than 10 m off that no arrow has hit for 4 s (in the larger glade a spitter can
    // sit 30 m away in the clear, where neither side can touch the other).
    let seek = hidden;
    if (coverSense && !seek) {
      const [e, d] = nearest();
      if (e && (d > reach || (d > 10 && state.time - lastHitAt > 4))) seek = e;
    }
    if (coverSense) {
      // Walk to a spot with a shot at the target. Cover in the way is passed on its left.
      if (seek) {
        const [sx, sz] = standSpot(seek);
        const dx = sx - player.pos.x;
        const dz = sz - player.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        fx += dx / d;
        fz += dz / d;
      }
      // Do not run into cover: pushed away from it, and around it when walking at a target.
      for (const c of cover) {
        const dx = player.pos.x - c.x;
        const dz = player.pos.z - c.z;
        const d = Math.max(0.1, Math.hypot(dx, dz) - c.r);
        if (d >= 2) continue;
        const k = ((2 - d) / (d + c.r)) * (seek ? 1.2 : 0.5);
        fx += dx * k - (seek ? dz * k : 0);
        fz += dz * k + (seek ? dx * k : 0);
      }
    }
    const r = Math.hypot(player.pos.x, player.pos.z);
    // Circle the glade and stay off the rim.
    const tx = -player.pos.z / (r + 0.01);
    const tz = player.pos.x / (r + 0.01);
    const threat = Math.hypot(fx, fz);
    if (threat > 0.02) {
      fx += tx * 0.5 * threat;
      fz += tz * 0.5 * threat;
    }
    // The pull back from the rim starts 8.6 m inside the walkable edge, whatever the glade's
    // size. A bot walking at a target is not pulled back: that pull once pinned the
    // bots 9 m from the center while the last spitter sat behind cover near the rim.
    const rim = seek ? 0 : Math.pow(Math.max(0, r - (playR - 8.6)) / 5, 2);
    fx -= (player.pos.x / (r + 0.01)) * rim * (threat + 0.2) * 3;
    fz -= (player.pos.z / (r + 0.01)) * rim * (threat + 0.2) * 3;
    if (Math.hypot(fx, fz) < 0.03) {
      // Nothing to flee and no hit landed for 4 s: the target is behind cover or out of
      // reach, so walk round it, closing in while it is far.
      const [e, d] = nearest();
      if (e && state.time - lastHitAt > 4) {
        const ux = (e.pos.x - player.pos.x) / d;
        const uz = (e.pos.z - player.pos.z) / d;
        const close = d > 6 ? 1 : 0;
        moveDir(-uz + ux * close, ux + uz * close);
      } else keys.clear();
    } else moveDir(fx, fz);
  };

  let hold = 0;
  let rest = 0;
  let relAt = 0.06;
  const shoot = (mode) => {
    const [e, d] = nearest();
    if (!e || (mode === 'tap' && hold === 0 && d > tapRange)) { g.setMouseDown(false); hold = 0; return; }
    // With cover sense, never start a draw at a target behind cover.
    if (hidden && hold === 0) { g.setMouseDown(false); return; }
    aimAt(e.pos.x, e.pos.z);
    if (rest > 0) { rest--; g.setMouseDown(false); return; }
    if (hold === 0) noise = (gauss() * aimNoiseDeg * Math.PI) / 180;
    g.setMouseDown(true);
    hold++;
    if (hold === 1) relAt = Math.max(0, 0.06 + gauss() * timingNoise);
    const done = mode === 'tap' ? player.drawing && player.drawAge >= 0.13 : mode === 'half' ? player.draw >= 0.5 : mode === 'perfect' ? player.draw >= 1 && player.fullAge >= relAt : player.draw >= 1;
    if (done) { hold = 0; rest = mode === 'tap' ? 3 : 2; }
  };

  const policies = {
    afk() {},
    turretTap() { shoot('tap'); },
    turretFull() { shoot('full'); },
    kiteOnly() { kite(); },
    kiteTap() { kite(); shoot('tap'); },
    kiteHalf() { kite(); shoot('half'); },
    kiteFull() { kite(); shoot('full'); },
    kitePerfect() { kite(); shoot('perfect'); },
    // A player who lets things get close and does not sidestep thorns (from the first-five thread).
    carelessFull() { kite(4.5, false); shoot('full'); },
  };
  const policy = policies[bot];
  const wavesLog = [];
  let lastWave = 0;
  let waveStart = 0;
  let dmgAtWave = 0;
  let t = 0;
  let firstHit = -1;
  let prevPhase = state.phase;
  let watching = false;
  let hitsAt = 0;
  const carry = { had: 0, kept: 0 };
  const hurtBy = {};
  let dmgSeen = state.damageTaken;
  const trail = []; // the archer's last 16 s, one point per 2 s: [x, z, 1 if the target was behind cover]
  while (t < maxS && !state.over && !state.won) {
    camera.updateMatrixWorld();
    if (state.hits !== hitsSeen) { hitsSeen = state.hits; lastHitAt = state.time; }
    // The 4 s without a hit count from when there is something to hit.
    if (!enemies.some((e) => !(e.dying >= 0) && !e.dead)) lastHitAt = state.time;
    policy();
    state.time += 1 / 60;
    g.step(1 / 60);
    t += 1 / 60;
    if (firstHit < 0 && state.damageTaken > 0) firstHit = t;
    if (state.damageTaken > dmgSeen) {
      // What hurt the archer, and in which wave: damage by source name.
      const k = `w${state.wave} ${state.killedBy || 'unknown'}`;
      hurtBy[k] = (hurtBy[k] || 0) + state.damageTaken - dmgSeen;
      dmgSeen = state.damageTaken;
    }
    if (Math.floor(t / 2) !== Math.floor((t - 1 / 60) / 2)) { trail.push([+player.pos.x.toFixed(1), +player.pos.z.toFixed(1), hidden ? 1 : 0]); if (trail.length > 8) trail.shift(); }
    // Focus streak carry-over: does a streak alive at wave clear survive to the next wave's first hit?
    if (state.phase === 'intermission' && prevPhase === 'fight' && state.focus > 0) { carry.had++; watching = true; hitsAt = state.hits; }
    if (watching && state.phase === 'fight' && state.hits > hitsAt) { watching = false; if (state.focus > 1) carry.kept++; }
    prevPhase = state.phase;
    if (state.wave !== lastWave) {
      if (lastWave > 0) wavesLog.push({ w: lastWave, dur: +(t - waveStart).toFixed(1), dmg: Math.round(state.damageTaken - dmgAtWave) });
      lastWave = state.wave;
      waveStart = t;
      dmgAtWave = state.damageTaken;
    }
  }
  return {
    bot, t: +t.toFixed(1), over: state.over, won: !!state.won, hp: Math.round(player.hp), wave: state.wave, kills: state.kills, shots: state.shots, hits: state.hits,
    acc: state.shots ? +(state.hits / state.shots).toFixed(2) : 0, perfects: state.perfects || 0, bestSkewer: state.bestSkewer || 0, skewers: state.skewers || 0, tally: state.tally || {}, carry, dmg: Math.round(state.damageTaken), score: state.score, firstHit: +firstHit.toFixed(1), waves: wavesLog, hurtBy,
    // A run that hit the time limit: what was still standing, and where.
    left: state.over || state.won ? null : { archer: [+player.pos.x.toFixed(1), +player.pos.z.toFixed(1)], enemies: enemies.map((e) => [e.typeId, +e.pos.x.toFixed(1), +e.pos.z.toFixed(1)]), trail },
  };
}

const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const out = [];
for (const spec of botList.split(',')) {
  const [bot, noiseStr] = spec.split(':');
  const res = [];
  for (let i = 0; i < +runs; i++) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.on('pageerror', (e) => console.log('pageerror', e.message));
    await page.goto(`${base}?test=1&seed=${i + 1}${extra ? '&' + extra : ''}`);
    await page.waitForFunction(() => !!window.__g);
    res.push(await page.evaluate(runBot, { bot, maxS: +maxS, aimNoiseDeg: +(noiseStr || 0), timingNoise: +(process.env.TIMING || 0.04), tapRange: +(process.env.TAPRANGE || 99), waves: process.env.WAVES ? JSON.parse(process.env.WAVES) : null, lead: process.env.LEAD !== undefined ? +process.env.LEAD : null, coverSense: !!process.env.COVER }));
    await page.close();
  }
  const row = {
    bot: spec,
    won: res.filter((r) => r.won).length + '/' + res.length,
    died: res.filter((r) => r.over && !r.won).length + '/' + res.length,
    timedOut: res.filter((r) => r.left).length + '/' + res.length,
    medWave: med(res.map((r) => r.wave)),
    medTime: med(res.map((r) => r.t)),
    acc: med(res.map((r) => r.acc)),
    killsPerMin: +med(res.map((r) => (r.kills / r.t) * 60)).toFixed(1),
    dmgPerMin: +med(res.map((r) => (r.dmg / r.t) * 60)).toFixed(1),
    // Seconds until the first hit; a run that was never hit counts as later than any hit.
    firstHit: ((m) => (m > 1e8 ? 'never' : m))(med(res.map((r) => (r.firstHit < 0 ? 1e9 : r.firstHit)))),
    hitBy25s: res.filter((r) => r.firstHit >= 0 && r.firstHit < 25).length + '/' + res.length,
    everHit: res.filter((r) => r.firstHit >= 0).length + '/' + res.length,
    meanDmg: +(res.reduce((a, r) => a + r.dmg, 0) / res.length).toFixed(1),
    score: med(res.map((r) => r.score)),
    perfectRate: +med(res.map((r) => r.perfects / Math.max(1, r.shots))).toFixed(2),
    bestSkewer: med(res.map((r) => r.bestSkewer)),
    skewersPerMin: +med(res.map((r) => (r.skewers / r.t) * 60)).toFixed(1),
  };
  const tl = {};
  for (const r of res) for (const [k, v] of Object.entries(r.tally)) tl[k] = (tl[k] || 0) + v;
  const mins = res.reduce((a, r) => a + r.t, 0) / 60;
  row.perMin = Object.fromEntries(Object.entries(tl).map(([k, v]) => [k, +(v / mins).toFixed(2)]));
  row.focusCarry = res.reduce((a, r) => a + r.carry.kept, 0) + '/' + res.reduce((a, r) => a + r.carry.had, 0);
  out.push(row);
  console.log(JSON.stringify(row));
  if (process.env.VERBOSE) console.log(JSON.stringify(res[0].waves));
  // HURTBY=1: mean damage per run by wave and source, largest first.
  if (process.env.HURTBY) {
    const hb = {};
    for (const r of res) for (const [k, v] of Object.entries(r.hurtBy)) hb[k] = (hb[k] || 0) + v / res.length;
    console.log('  hurt by: ' + Object.entries(hb).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', '));
  }
  for (const r of res) if (r.left) console.log('  timed out in wave ' + r.wave + ': ' + JSON.stringify(r.left));
  // Per wave across seeds: median seconds and median damage taken, with how many runs reached it.
  if (process.env.PERWAVE) {
    const per = [];
    for (let w = 1; w <= +process.env.PERWAVE; w++) {
      const rows = res.map((r) => (r.waves || []).find((x) => x.w === w)).filter(Boolean);
      if (rows.length) per.push(`w${w} ${med(rows.map((x) => x.dur))}s/${med(rows.map((x) => x.dmg))}dmg (${rows.length}/${res.length})`);
    }
    console.log('  ' + per.join('  '));
  }
}
await browser.close();
