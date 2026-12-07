import * as THREE from 'three';
import { boarLook, beetleLook, creatureMaterial } from './creature-parts.js';

// Second tier of trial creatures: the tusk boar and the bark beetle.
// Same enemy shape as enemies.js:
// { group, body, mats, type, r, hp, pos, kb, flash, spawn, dead, yaw, barHeight(), hurtbox(), canHurt(), update(dt, ctx) }
// ctx: { player, fx, P, colliders, playR }

export const BEAST_TYPES = {
  // Telegraphed charge. Stuns itself if it rams cover.
  boar: { r: 0.7, hp: 6, speed: 2.4, color: 'wood', score: 60, kbResist: 2.5, contact: 10, label: 'Tusk boar' },
  // Front shell deflects everything except perfect shots. Turns slowly, so flank or bank a shot.
  beetle: { r: 0.66, hp: 5, speed: 1.7, color: 'stump', score: 50, kbResist: 3, contact: 15, label: 'Bark beetle' },
};

export const BOAR = {
  sight: 10, // starts a charge inside this range
  paw: 0.6, // telegraph time
  lockAt: 0.2, // aim locks this long before the charge (lets you sidestep)
  speed: 14,
  maxDist: 13,
  damage: 25,
  stun: 1.5, // rammed cover
  recover: 0.7, // skid after a missed charge
  cooldown: 1.6,
};

export const BEETLE = {
  turn: 1.1, // rad/s: slow, so circling it works
  lungeRange: 2.6,
  lungeWind: 0.45,
  lungeTime: 0.22,
  lungeDist: 2.4,
  cooldown: 1.8,
};

function shadow(g) {
  g.traverse((o) => {
    if (o.isMesh && o.layers.mask === 1) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
}

const easeOutBack = (x) => 1 + 2.70158 * Math.pow(x - 1, 3) + 1.70158 * Math.pow(x - 1, 2);
const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

function turnToward(e, want, rate, dt) {
  const d = angDiff(e.yaw, want);
  e.yaw += Math.sign(d) * Math.min(Math.abs(d), rate * dt);
}

// Distance along dir before a circle of radius r would touch cover or the arena edge.
function clearRun(pos, dir, r, maxDist, colliders, playR) {
  const p = new THREE.Vector3();
  for (let d = 0; d <= maxDist; d += 0.25) {
    p.copy(pos).addScaledVector(dir, d);
    if (Math.hypot(p.x, p.z) > playR - r || hitsCover(p, r, colliders)) return d;
  }
  return maxDist;
}

function hitsCover(pos, r, colliders) {
  for (const c of colliders) if (c.h > 0.5 && Math.hypot(c.x - pos.x, c.z - pos.z) < c.r + r) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Tusk boar
// ---------------------------------------------------------------------------
function makeBoar(S, M, cfg = BOAR) {
  const P = S.palette;
  const type = { ...BEAST_TYPES.boar };
  // Looks come from creature-parts.js: one painted mesh per moving piece.
  const look = boarLook(S, cfg.look);
  const hide = creatureMaterial(S);
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const head = new THREE.Group();
  head.position.set(0, 0.68, 0.72);
  let eyeMat = look.eyeMat;
  if (cfg.look === 'razortusk') {
    eyeMat = S.material(P.danger);
    eyeMat.emissive = new THREE.Color(P.danger);
    eyeMat.emissiveIntensity = 1.6;
  }
  const eyes = new THREE.Mesh(look.eyes, eyeMat);
  head.add(new THREE.Mesh(look.head, hide), eyes);
  const legs = [];
  for (const [lx, lz] of [[-0.32, 0.42], [0.32, 0.42], [-0.32, -0.42], [0.32, -0.42]]) {
    const pivot = new THREE.Group();
    pivot.position.set(lx, 0.5, lz);
    pivot.add(new THREE.Mesh(look.leg, hide));
    body.add(pivot);
    legs.push(pivot);
  }
  body.add(new THREE.Mesh(look.body, hide), head);

  // Charge lane telegraph (danger color only), drawn in group space along +z.
  const laneMat = new THREE.MeshBasicMaterial({ color: P.danger, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const lane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), laneMat);
  lane.rotation.x = -Math.PI / 2;
  lane.layers.set(1);
  lane.renderOrder = 4;
  const laneEdgeMat = laneMat.clone();
  const edges = [-1, 1].map((sx) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 1), laneEdgeMat);
    m.rotation.x = -Math.PI / 2;
    m.layers.set(1);
    m.renderOrder = 4;
    m.userData.sx = sx;
    return m;
  });
  const laneGroup = new THREE.Group();
  laneGroup.add(lane, ...edges);
  laneGroup.position.y = 0.05;
  group.add(laneGroup);
  shadow(group);
  eyes.castShadow = false;

  const e = {
    group, body, mats: [hide], type, typeId: 'boar', r: type.r, hp: type.hp,
    pos: group.position, kb: new THREE.Vector3(), flash: 0, spawn: 0, dead: false, yaw: 0,
    state: 'trot', t: 0, cd: 1.2 + Math.random(), dir: new THREE.Vector3(), traveled: 0, walk: Math.random() * 6,
  };
  e.barHeight = () => 1.7;
  e.canHurt = () => !(e.stun > 0) && (e.state === 'charge' || e.state === 'trot');
  e.hurtbox = () => ({ r: 0.62, y0: 0, y1: 1.25 });

  const showLane = (len, k) => {
    lane.scale.set(e.r * 2, len, 1);
    lane.position.z = len / 2;
    for (const m of edges) {
      m.scale.y = len;
      m.position.set(m.userData.sx * e.r, 0, len / 2);
    }
    laneMat.opacity = 0.1 + k * 0.22;
    laneEdgeMat.opacity = 0.45 + k * 0.5;
  };
  const hideLane = () => {
    laneMat.opacity = 0;
    laneEdgeMat.opacity = 0;
  };
  // Pinned or blown back (src/abilities.js): the charge it was pawing for, or was in, is off.
  e.interrupt = () => {
    if (e.state !== 'paw' && e.state !== 'charge') return;
    e.state = 'trot';
    e.cd = Math.max(e.cd, 1.2);
    type.contact = 10;
    hideLane();
  };

  e.update = (dt, ctx) => {
    e.spawn = Math.min(1, e.spawn + dt * 1.8);
    e.t += dt;
    const pl = ctx.player.pos;
    const dx = pl.x - e.pos.x;
    const dz = pl.z - e.pos.z;
    const dist = Math.hypot(dx, dz);
    let want = Math.atan2(dx, dz);
    // While pawing, aim the lane at where the archer will be when the charge arrives.
    // A boar variant can set its own cfg.lead (0 aims straight at the archer).
    const lead = cfg.lead ?? ctx.lead ?? 0;
    if (lead > 0 && e.state === 'paw') {
      const ahead = (cfg.lockAt + dist / cfg.speed) * lead;
      want = Math.atan2(dx + ctx.player.vel.x * ahead, dz + ctx.player.vel.z * ahead);
    }
    let gait = 0;
    let lean = 0;
    type.contact = 10;

    if (e.state === 'trot') {
      turnToward(e, want, 4, dt);
      const sp = e.spawn >= 1 ? type.speed : 0;
      e.pos.x += Math.sin(e.yaw) * sp * dt;
      e.pos.z += Math.cos(e.yaw) * sp * dt;
      gait = 1;
      if (e.spawn >= 1) e.cd -= dt;
      if (e.cd <= 0 && dist < cfg.sight && dist > 1.5) {
        e.state = 'paw';
        e.t = 0;
        e.chainLeft = (cfg.chain || 1) - 1;
      }
    } else if (e.state === 'paw') {
      // Track the archer, then lock the lane just before the charge.
      if (e.t < cfg.paw - cfg.lockAt) turnToward(e, want, 6, dt);
      const k = Math.min(1, e.t / cfg.paw);
      e.dir.set(Math.sin(e.yaw), 0, Math.cos(e.yaw));
      showLane(clearRun(e.pos, e.dir, e.r * 0.85, cfg.maxDist, ctx.colliders, ctx.playR) + e.r, k);
      lean = -0.12 * k;
      legs[0].rotation.x = Math.sin(e.t * 26) * 0.7; // paw the ground
      if (Math.floor(e.t * 8) !== Math.floor((e.t - dt) * 8)) ctx.fx.burst(new THREE.Vector3(e.pos.x + Math.sin(e.yaw) * 0.4, 0.05, e.pos.z + Math.cos(e.yaw) * 0.4), ctx.P.dust, 2, { speed: 1.2, up: 1, size: 0.1, life: 0.35 });
      if (e.t >= cfg.paw) {
        e.state = 'charge';
        e.t = 0;
        e.traveled = 0;
        e.dir.set(Math.sin(e.yaw), 0, Math.cos(e.yaw));
        ctx.onBoarCharge?.(e);
      }
    } else if (e.state === 'charge') {
      type.contact = cfg.damage;
      const step = cfg.speed * dt;
      e.pos.addScaledVector(e.dir, step);
      e.traveled += step;
      gait = 2.2;
      lean = 0.18;
      showLane(clearRun(e.pos, e.dir, e.r * 0.85, cfg.maxDist - e.traveled, ctx.colliders, ctx.playR) + e.r, 0.6);
      if (Math.floor(e.t * 20) !== Math.floor((e.t + dt) * 20)) ctx.fx.burst(new THREE.Vector3(e.pos.x, 0.08, e.pos.z), ctx.P.dust, 2, { speed: 1.5, up: 1, size: 0.13, life: 0.4 });
      if (hitsCover(e.pos, e.r * 0.85, ctx.colliders)) {
        // Rammed cover: dazed, the punish window.
        hideLane();
        e.state = 'trot';
        e.cd = cfg.cooldown;
        e.stun = cfg.stun;
        e.pos.addScaledVector(e.dir, -0.3);
        ctx.onBoarRam?.(e);
      } else if (e.traveled >= cfg.maxDist || Math.hypot(e.pos.x, e.pos.z) > ctx.playR - e.r - 0.1) {
        hideLane();
        e.state = 'skid';
        e.t = 0;
      }
    } else if (e.state === 'skid') {
      const k = Math.max(0, 1 - e.t / 0.3);
      e.pos.addScaledVector(e.dir, cfg.speed * 0.25 * k * dt);
      lean = -0.15 * k;
      if (e.t >= cfg.recover) {
        if (e.chainLeft > 0) {
          // Chained charge: wheel around and go again at once.
          e.chainLeft--;
          e.state = 'paw';
          e.t = Math.max(0, cfg.paw - (cfg.chainPaw ?? cfg.paw));
        } else {
          e.state = 'trot';
          e.cd = cfg.cooldown;
        }
      }
    }
    if (e.state !== 'paw' && e.state !== 'charge') hideLane();

    // Knockback.
    e.pos.addScaledVector(e.kb, dt);
    e.kb.multiplyScalar(Math.pow(0.002, dt));

    group.rotation.y = e.yaw;
    e.walk += dt * (6 + gait * 6) * (gait > 0 ? 1 : 0);
    const sw = Math.sin(e.walk) * 0.55 * Math.min(1, gait);
    if (e.state !== 'paw') {
      legs[0].rotation.x = sw;
      legs[3].rotation.x = sw;
    }
    legs[1].rotation.x = -sw;
    legs[2].rotation.x = -sw;
    body.rotation.x = lean;
    body.position.y = Math.abs(Math.sin(e.walk)) * 0.05 * gait;
    head.rotation.x = e.state === 'paw' ? 0.25 : e.state === 'charge' ? 0.35 : Math.sin(e.walk * 0.5) * 0.05;
    body.scale.setScalar(easeOutBack(e.spawn));
    group.scale.setScalar(Math.min(1, e.spawn * 2));
    e.flash = Math.max(0, e.flash - dt * 6);
    for (const m of e.mats) m.emissiveIntensity = e.flash * 0.9;
  };
  return e;
}

// ---------------------------------------------------------------------------
// Bark beetle
// ---------------------------------------------------------------------------
function makeBeetle(S, M) {
  const P = S.palette;
  const type = { ...BEAST_TYPES.beetle };
  // Looks come from creature-parts.js. The shell and the soft rear keep their own
  // materials: the shell flashes alone when it deflects a shot.
  const look = beetleLook(S);
  const shellMat = creatureMaterial(S);
  const softMat = creatureMaterial(S);
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const head = new THREE.Group();
  head.position.set(0, 0.36, 0.72);
  const eyes = new THREE.Mesh(look.eyes, look.eyeMat);
  head.add(new THREE.Mesh(look.head, shellMat), eyes);
  const pincers = [];
  for (const sx of [-1, 1]) {
    const p = new THREE.Mesh(look.pincer, M(P.mushStem));
    p.position.set(sx * 0.14, -0.06, 0.26);
    p.rotation.set(Math.PI / 2, 0, sx * 0.5);
    head.add(p);
    pincers.push(p);
  }
  const legs = [];
  for (let i = 0; i < 6; i++) {
    const sx = i < 3 ? -1 : 1;
    const z = ((i % 3) - 1) * 0.32 + 0.12;
    const pivot = new THREE.Group();
    pivot.position.set(sx * 0.42, 0.35, z);
    pivot.add(new THREE.Mesh(look.legs[i < 3 ? 0 : 1], shellMat));
    body.add(pivot);
    legs.push(pivot);
  }
  // Soft rear abdomen: the light patch is where arrows get through.
  body.add(new THREE.Mesh(look.shell, shellMat), new THREE.Mesh(look.soft, softMat), head);

  const lungeMat = new THREE.MeshBasicMaterial({ color: P.danger, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const lungeDecal = new THREE.Mesh(new THREE.PlaneGeometry(0.9, BEETLE.lungeDist + 0.6), lungeMat);
  lungeDecal.rotation.x = -Math.PI / 2;
  lungeDecal.position.set(0, 0.05, 0.4 + (BEETLE.lungeDist + 0.6) / 2);
  lungeDecal.layers.set(1);
  lungeDecal.renderOrder = 4;
  group.add(lungeDecal);
  shadow(group);
  eyes.castShadow = false;

  const e = {
    group, body, mats: [shellMat, softMat], type, typeId: 'beetle', r: type.r, hp: type.hp,
    pos: group.position, kb: new THREE.Vector3(), flash: 0, spawn: 0, dead: false, yaw: 0,
    state: 'crawl', t: 0, cd: 1, walk: Math.random() * 6,
  };
  e.shelled = true;
  // Pinned or blown back (src/abilities.js): the lunge it was winding up, or was in, is off.
  e.interrupt = () => {
    if (e.state !== 'wind' && e.state !== 'lunge') return;
    e.state = 'crawl';
    e.cd = Math.max(e.cd, 1);
    type.contact = 15;
    lungeMat.opacity = 0;
    body.position.z = 0;
  };
  e.barHeight = () => 1.45;
  e.canHurt = () => true;
  e.hurtbox = () => ({ r: 0.6, y0: 0, y1: 1.05 });

  e.update = (dt, ctx) => {
    e.spawn = Math.min(1, e.spawn + dt * 1.8);
    e.t += dt;
    const pl = ctx.player.pos;
    const dx = pl.x - e.pos.x;
    const dz = pl.z - e.pos.z;
    const dist = Math.hypot(dx, dz);
    const want = Math.atan2(dx, dz);
    let gait = 0;
    type.contact = 15;
    if (e.spawn >= 1) e.cd -= dt;

    if (e.state === 'crawl') {
      turnToward(e, want, BEETLE.turn, dt);
      // Walks forward only roughly toward the archer, so it overshoots when circled.
      const facing = Math.cos(angDiff(e.yaw, want));
      const sp = e.spawn >= 1 ? type.speed * Math.max(0.25, facing) : 0;
      e.pos.x += Math.sin(e.yaw) * sp * dt;
      e.pos.z += Math.cos(e.yaw) * sp * dt;
      gait = sp / type.speed;
      if (e.cd <= 0 && dist < BEETLE.lungeRange + 0.6 && facing > 0.9) {
        e.state = 'wind';
        e.t = 0;
      }
    } else if (e.state === 'wind') {
      const k = Math.min(1, e.t / BEETLE.lungeWind);
      lungeMat.opacity = 0.12 + k * 0.35;
      body.position.z = -0.12 * k;
      for (const [i, p] of pincers.entries()) p.rotation.z = (i ? 1 : -1) * (0.5 + k * 0.5);
      if (e.t >= BEETLE.lungeWind) {
        e.state = 'lunge';
        e.t = 0;
      }
    } else if (e.state === 'lunge') {
      type.contact = 20;
      const sp = BEETLE.lungeDist / BEETLE.lungeTime;
      e.pos.x += Math.sin(e.yaw) * sp * dt;
      e.pos.z += Math.cos(e.yaw) * sp * dt;
      lungeMat.opacity = 0.25;
      body.position.z = 0.1;
      for (const [i, p] of pincers.entries()) p.rotation.z = (i ? 1 : -1) * 0.2;
      gait = 2;
      if (e.t >= BEETLE.lungeTime) {
        e.state = 'crawl';
        e.cd = BEETLE.cooldown;
        lungeMat.opacity = 0;
        body.position.z = 0;
        for (const [i, p] of pincers.entries()) p.rotation.z = (i ? 1 : -1) * 0.5;
      }
    }

    e.pos.addScaledVector(e.kb, dt);
    e.kb.multiplyScalar(Math.pow(0.002, dt));

    group.rotation.y = e.yaw;
    e.walk += dt * 14 * Math.min(1.5, gait + 0.15);
    for (const [i, l] of legs.entries()) l.rotation.y = Math.sin(e.walk + (i % 2) * Math.PI) * 0.35 * Math.min(1, gait + 0.2);
    body.position.y = Math.abs(Math.sin(e.walk)) * 0.02;
    head.rotation.y = Math.sin(e.t * 2.3) * 0.08;
    body.scale.setScalar(easeOutBack(e.spawn));
    group.scale.setScalar(Math.min(1, e.spawn * 2));
    e.flash = Math.max(0, e.flash - dt * 6);
    shellMat.emissiveIntensity = Math.max(e.flash * 0.9, (e.blockT = Math.max(0, (e.blockT || 0) - dt * 5)) * 0.8);
    softMat.emissiveIntensity = e.flash * 0.9;
  };
  return e;
}

export function createBeast(S, M, typeId, cfg) {
  if (typeId === 'boar') return makeBoar(S, M, cfg);
  if (typeId === 'beetle') return makeBeetle(S, M);
  return null;
}
