import * as THREE from 'three';
import { segFor } from './styles.js';
import { createSlime, updateSlime, SLIME_TYPES } from './slime.js';
import { createBeast, BEAST_TYPES } from './beasts.js';
import { createGuardian, GUARDIAN_TYPES } from './guardians.js';
import { lungeStep, cancelLunge } from './combat.js';
import { creatureMaterial, golemLook, spitterLook } from './creature-parts.js';

// The forest's trial creatures. Every enemy shares one shape:
// { group, body, mats, type, r, hp, pos, kb, flash, spawn, dead, barHeight(), update(dt, ctx) }

export const ENEMY_TYPES = {
  ...SLIME_TYPES,
  ...BEAST_TYPES,
  ...GUARDIAN_TYPES,
  golem: { r: 0.95, hp: 10, speed: 1.55, color: 'rock', score: 80, kbResist: 4, contact: 20, label: 'Mossy golem' },
  spitter: { r: 0.6, hp: 3, speed: 0, color: 'spitter', score: 40, kbResist: 999, contact: 10, label: 'Thorn spitter' },
};

function flashMats(e, dt) {
  e.flash = Math.max(0, e.flash - dt * 6);
  for (const m of e.mats) m.emissiveIntensity = e.flash * 0.9;
}

const easeOutBack = (x) => 1 + 2.70158 * Math.pow(x - 1, 3) + 1.70158 * Math.pow(x - 1, 2);

function own(S, color) {
  const m = S.material(color);
  m.emissive = new THREE.Color(0xffffff);
  m.emissiveIntensity = 0;
  return m;
}

function shadow(g) {
  g.traverse((o) => {
    if (o.isMesh) {
      // Small glowing details skip the shadow pass: one draw call less each.
      o.castShadow = !o.userData.noShadow;
      o.receiveShadow = true;
    }
  });
}

// ---------------------------------------------------------------------------
// Slime wrapper
// ---------------------------------------------------------------------------
function makeSlime(S, M, typeId) {
  const s = createSlime(S, M, typeId);
  s.mats = [s.mat];
  s.type = { ...s.type, contact: 20, kbResist: 1 };
  s.barHeight = () => s.body.position.y + s.r * 1.5 * s.body.scale.y + 0.35;
  s.canHurt = () => s.body.position.y < 0.8;
  s.interrupt = () => cancelLunge(s);
  s.hurtbox = () => ({ r: s.r * 0.95, y0: s.body.position.y, y1: s.body.position.y + s.r * 1.15 * s.body.scale.y });
  s.update = (dt, ctx) => {
    s.group.scale.setScalar(1);
    if (ctx.lungers && !s.practice && lungeStep(s, dt, ctx)) return;
    const landed = updateSlime(s, dt, ctx.player.pos);
    if (landed) ctx.fx.burst(new THREE.Vector3(s.pos.x, 0.05, s.pos.z), ctx.P.dust, 3, { speed: 1.2 + s.r, up: 0.6, size: 0.08 + s.r * 0.05, life: 0.35 });
  };
  return s;
}

// ---------------------------------------------------------------------------
// Mossy golem: slow tank that winds up a ground slam when close.
// ---------------------------------------------------------------------------
function makeGolem(S, M) {
  const P = S.palette;
  const type = ENEMY_TYPES.golem;
  // Looks live in creature-parts.js: each rigid piece is one merged, painted mesh.
  const look = golemLook(S);
  const rockMat = creatureMaterial(S, '#ffffff', { rim: S.id === 'toon' ? 0.3 : 0 });
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const legs = [];
  [-1, 1].forEach((sx, i) => {
    const leg = new THREE.Mesh(look.legs[i], rockMat);
    leg.position.set(sx * 0.38, 0.28, 0);
    group.add(leg);
    legs.push(leg);
  });
  const eyeMat = S.material(P.danger);
  eyeMat.emissive = new THREE.Color(P.danger);
  eyeMat.emissiveIntensity = 1.6;
  const eyes = new THREE.Mesh(look.eyes, eyeMat);
  eyes.userData.noShadow = true;
  body.add(new THREE.Mesh(look.body, rockMat), eyes);
  // Weak point: a glowing core set into the golem's back (3x damage from behind).
  const coreMat = S.material('#ffd36b');
  coreMat.emissive = new THREE.Color('#ffd36b');
  coreMat.emissiveIntensity = 1.2;
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, S.detail > 1 ? 1 : 0), coreMat);
  core.position.set(0, 1.15, -0.62);
  core.scale.set(1, 1.3, 0.6);
  body.add(core);

  core.userData.noShadow = true;
  const arms = [];
  [-1, 1].forEach((sx, i) => {
    const pivot = new THREE.Group();
    pivot.position.set(sx * 0.85, 1.35, 0);
    pivot.add(new THREE.Mesh(look.arms[i], rockMat));
    body.add(pivot);
    arms.push(pivot);
  });
  shadow(group);
  // Telegraph decal for the slam (danger color only).
  const decalMat = new THREE.MeshBasicMaterial({ color: P.danger, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const decal = new THREE.Mesh(new THREE.CircleGeometry(2.6, 40), decalMat);
  decal.rotation.x = -Math.PI / 2;
  decal.position.set(0, 0.05, 0.9);
  decal.layers.set(1);
  decal.renderOrder = 4;
  const decalEdge = new THREE.Mesh(new THREE.RingGeometry(2.45, 2.6, 48), decalMat.clone());
  decalEdge.rotation.x = -Math.PI / 2;
  decalEdge.position.copy(decal.position);
  decalEdge.layers.set(1);
  decalEdge.renderOrder = 4;
  group.add(decal, decalEdge);

  const e = {
    group, body, mats: [rockMat], type, typeId: 'golem', r: type.r, hp: type.hp,
    pos: group.position, kb: new THREE.Vector3(), flash: 0, spawn: 0, dead: false, yaw: 0,
    walk: Math.random() * 6, slam: 0, slamCd: 1.5, recover: 0,
  };
  e.weakBack = true;
  // Pinned or blown back (src/abilities.js): the slam it was winding up is called off.
  e.interrupt = () => {
    if (!(e.slam > 0)) return;
    e.slam = 0;
    e.slamCd = Math.max(e.slamCd, 1.2);
    decalMat.opacity = 0;
    decalEdge.material.opacity = 0;
  };
  e.barHeight = () => 2.35;
  e.canHurt = () => true;
  e.hurtbox = () => ({ r: 0.82, y0: 0, y1: 2.0 });
  e.update = (dt, ctx) => {
    e.spawn = Math.min(1, e.spawn + dt * 1.5);
    const pl = ctx.player.pos;
    const dx = pl.x - e.pos.x;
    const dz = pl.z - e.pos.z;
    const dist = Math.hypot(dx, dz);
    e.slamCd -= dt;
    let moving = 0;
    if (e.slam > 0) {
      // Wind-up then smash.
      const prev = e.slam;
      e.slam -= dt;
      const k = 1 - e.slam / 0.75;
      const up = k < 0.8 ? k / 0.8 : 1 - (k - 0.8) / 0.2;
      arms.forEach((a) => (a.rotation.x = -2.6 * up));
      body.rotation.x = -0.25 * up;
      decalMat.opacity = 0.12 + k * 0.25;
      decalEdge.material.opacity = 0.5 + k * 0.5;
      decal.scale.setScalar(0.3 + k * 0.7);
      if (prev > 0.0 && e.slam <= 0) {
        e.recover = 0.8; // stuck after the slam: the window to flank
        decalMat.opacity = 0;
        decalEdge.material.opacity = 0;
        body.rotation.x = 0.2;
        ctx.onSlam(e, 2.6);
      }
    } else if (e.recover > 0 || e.stun > 0) {
      e.recover = Math.max(0, e.recover - dt);
      arms.forEach((a) => (a.rotation.x += (0.5 - a.rotation.x) * Math.min(1, dt * 6)));
      body.rotation.x += (0.32 - body.rotation.x) * Math.min(1, dt * 6);
      coreMat.emissiveIntensity = 1.2 + Math.sin(performance.now() * 0.02) * 0.6;
    } else {
      coreMat.emissiveIntensity = 1.2;
      if (dist < 2.3 && e.slamCd <= 0) {
        e.slam = 0.75;
        e.slamCd = 2.8;
      } else if (dist > 0.01) {
        const sp = type.speed * dt;
        e.pos.x += (dx / dist) * sp;
        e.pos.z += (dz / dist) * sp;
        moving = 1;
      }
      body.rotation.x += (0.08 - body.rotation.x) * Math.min(1, dt * 6);
    }
    e.walk += dt * 4 * moving;
    legs[0].position.z = Math.sin(e.walk) * 0.2;
    legs[1].position.z = -Math.sin(e.walk) * 0.2;
    legs[0].position.y = 0.28 + Math.max(0, Math.cos(e.walk)) * 0.1;
    legs[1].position.y = 0.28 + Math.max(0, -Math.cos(e.walk)) * 0.1;
    if (e.slam <= 0) arms.forEach((a, i) => (a.rotation.x += ((i ? -1 : 1) * Math.sin(e.walk) * 0.4 - a.rotation.x) * Math.min(1, dt * 8)));
    body.position.y = Math.abs(Math.sin(e.walk)) * 0.06;
    body.rotation.x -= (e.hitT || 0) * 0.3; // stagger on hit
    body.rotation.z = Math.sin(e.walk) * 0.05;

    e.pos.addScaledVector(e.kb, dt);
    e.kb.multiplyScalar(Math.pow(0.002, dt));
    const want = Math.atan2(dx, dz);
    let d = Math.atan2(Math.sin(want - e.yaw), Math.cos(want - e.yaw));
    if (e.slam <= 0 && e.recover <= 0 && !(e.stun > 0)) e.yaw += d * Math.min(1, dt * 3);
    group.rotation.y = e.yaw;
    group.scale.setScalar(easeOutBack(e.spawn));
    flashMats(e, dt);
  };
  return e;
}

// ---------------------------------------------------------------------------
// Thorn spitter: rooted plant that lobs thorns at the archer.
// ---------------------------------------------------------------------------
function makeSpitter(S, M) {
  const P = S.palette;
  const type = ENEMY_TYPES.spitter;
  // Looks live in creature-parts.js: five merged, painted meshes.
  const look = spitterLook(S);
  const headMat = creatureMaterial(S, '#ffffff', { rim: S.id === 'toon' ? 0.25 : 0 });
  const leafMat = headMat; // one flashing material for the whole plant
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  group.add(new THREE.Mesh(look.rosette, headMat));
  const neck = new THREE.Group();
  body.add(neck);
  neck.add(new THREE.Mesh(look.stem, headMat));
  const head = new THREE.Group();
  head.position.y = 0.95;
  neck.add(head);
  const coreMat = S.material(P.danger);
  coreMat.emissive = new THREE.Color(P.danger);
  coreMat.emissiveIntensity = 0.4;
  const mouth = new THREE.Mesh(look.mouth, coreMat);
  mouth.position.z = 0.33;
  mouth.userData.noShadow = true;
  head.add(new THREE.Mesh(look.head, headMat), mouth);
  // Hood: a leafy shield over the face that deflects front hits, except while
  // the spitter winds up to spit. A perfect shot breaks it for good.
  const hoodMat = creatureMaterial(S, '#ffffff', { side: THREE.DoubleSide });
  const hood = new THREE.Mesh(look.hood, hoodMat);
  hood.position.set(0, 0.02, 0.02);
  head.add(hood);
  shadow(group);

  const e = {
    group, body, mats: [headMat], type, typeId: 'spitter', r: type.r, hp: type.hp,
    pos: group.position, kb: new THREE.Vector3(), flash: 0, spawn: 0, dead: false, yaw: 0,
    cd: 1.6 + Math.random(), wind: 0, t: Math.random() * 10,
  };
  e.hooded = true;
  e.hoodOpen = () => e.wind > 0;
  e.breakHood = () => {
    e.hooded = false;
    hood.visible = false;
  };
  // Pinned or blown back (src/abilities.js): the spit it was winding up is called off.
  e.interrupt = () => {
    if (!(e.wind > 0)) return;
    e.wind = 0;
    e.cd = Math.max(e.cd, 1);
  };
  e.barHeight = () => 1.75;
  e.canHurt = () => true;
  e.hurtbox = () => ({ r: 0.48, y0: 0, y1: 1.45 });
  e.update = (dt, ctx) => {
    e.spawn = Math.min(1, e.spawn + dt * 1.6);
    e.t += dt;
    const pl = ctx.player.pos;
    const dx = pl.x - e.pos.x;
    const dz = pl.z - e.pos.z;
    const want = Math.atan2(dx, dz);
    const d = Math.atan2(Math.sin(want - e.yaw), Math.cos(want - e.yaw));
    e.yaw += d * Math.min(1, dt * 4);
    group.rotation.y = e.yaw;

    if (e.spawn >= 1) e.cd -= dt;
    let swell = 0;
    if (e.wind > 0) {
      e.wind -= dt;
      swell = 1 - e.wind / 0.55;
      if (e.wind <= 0) {
        const from = head.getWorldPosition(new THREE.Vector3());
        from.y = 1.0;
        // The thorn aims at where the archer will be when it lands.
        const ahead = ctx.lead > 0 ? (Math.hypot(dx, dz) / 8.5) * ctx.lead : 0;
        const dir = new THREE.Vector3(dx + ctx.player.vel.x * ahead, 0, dz + ctx.player.vel.z * ahead).normalize();
        ctx.spawnThorn(from.addScaledVector(dir, 0.4), dir);
        e.recoil = 1;
      }
    } else if (e.cd <= 0 && Math.hypot(dx, dz) < 19) {
      e.wind = 0.55;
      e.cd = 2.2 + Math.random() * 0.6;
    }
    e.recoil = Math.max(0, (e.recoil || 0) - dt * 4);
    const s = 1 + swell * 0.28 - e.recoil * 0.15;
    head.scale.set(s, s, s * (1 - e.recoil * 0.2));
    neck.rotation.x = Math.sin(e.t * 1.8) * 0.08 - swell * 0.3 + e.recoil * 0.45;
    hood.rotation.x = -swell * 1.1; // hood lifts while it winds up
    hoodMat.emissiveIntensity = (e.blockT = Math.max(0, (e.blockT || 0) - dt * 5)) * 0.8;
    neck.rotation.z = Math.sin(e.t * 1.3) * 0.06;
    headMat.emissiveIntensity = e.flash * 0.9;
    coreMat.emissiveIntensity = 0.4 + swell * swell * 2.5;
    body.scale.setScalar(easeOutBack(e.spawn));
    group.scale.setScalar(Math.min(1, e.spawn * 2));
    e.flash = Math.max(0, e.flash - dt * 6);
    leafMat.emissiveIntensity = e.flash * 0.9;
  };
  return e;
}

export function createEnemy(S, M, typeId) {
  if (typeId === 'golem') return makeGolem(S, M);
  if (typeId === 'spitter') return makeSpitter(S, M);
  if (BEAST_TYPES[typeId]) return createBeast(S, M, typeId);
  if (GUARDIAN_TYPES[typeId]) return createGuardian(S, M, typeId);
  return makeSlime(S, M, typeId);
}

// ---------------------------------------------------------------------------
// Thorn projectile mesh
// ---------------------------------------------------------------------------
export function makeThornMesh(S, M) {
  const P = S.palette;
  const seg = segFor(S);
  const g = new THREE.Group();
  const tm = S.material(P.thorn);
  tm.emissive = new THREE.Color(P.danger);
  tm.emissiveIntensity = 0.8;
  const c = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.5, seg(6)), tm);
  c.rotation.x = Math.PI / 2;
  const b = new THREE.Mesh(new THREE.SphereGeometry(0.11, seg(8), seg(6)), M(P.spitter));
  b.position.z = -0.2;
  g.add(c, b);
  g.traverse((o) => o.isMesh && (o.castShadow = true));
  return g;
}
