import * as THREE from 'three';
import { segFor } from './styles.js';
import { createSlime } from './slime.js';

// Named guardians: hand-made mini-bosses that anchor the guardian waves.
// Same enemy shape as enemies.js, plus { guardian: { name, title } } and weakNow().
// ctx: { player, fx, P, slamAt(p, radius, damage, by), spawnAdd(typeId, x, z), playR }

export const GUARDIAN_TYPES = {
  gloop: { r: 1.55, hp: 40, speed: 0, color: 'slime', score: 400, kbResist: 25, contact: 20, label: 'Mother Gloop' },
  widow: { r: 1.1, hp: 45, speed: 3.4, color: 'spitter', score: 600, kbResist: 8, contact: 15, label: 'Briar Widow' },
  mossback: { r: 1.5, hp: 55, speed: 1.1, color: 'rock', score: 500, kbResist: 40, contact: 20, label: 'Old Mossback' },
};

export const BRIAR = {
  keep: 7.5, // preferred distance from the archer
  volleyWind: 0.55, // rears up, sac exposed (double damage)
  volleyShots: 5,
  volleySpread: 0.22, // radians between thorns
  volleys: 2, // volleys per rear-up
  volleyGap: 0.28,
  biteRange: 3.2,
  biteWind: 0.4,
  biteDist: 4.2,
  biteTime: 0.2,
  biteDamage: 25,
  cooldown: 1.5,
};

export const MOSSBACK = {
  turn: 0.9, // rad/s: slow, so the glowing back core can be reached
  roots: 3, // root lines per wave, fanned toward the archer
  rootFan: 0.42, // radians between lines
  rootLen: 13,
  rootTele: 0.75, // lines show this long before the roots erupt
  rootSpeed: 13, // how fast the eruption runs down each line
  rootDamage: 20,
  rootRecover: 1.1,
  boulderFlight: 1.05,
  boulderR: 1.6,
  boulderDamage: 20,
  boulderLead: 0.5, // aims where the archer will be
  boulderWind: 0.5,
  cooldown: 1.4,
};

export const GLOOP = {
  rest: 0.55, // on the ground between leaps
  wind: 0.5, // squash before a leap
  air: 0.9,
  height: 2.6,
  reach: 7, // furthest leap
  lead: 0.35, // seconds of archer movement she aims ahead
  slamR: 2.5,
  slamDamage: 25,
  recover: 0.9, // flattened after landing: arrows deal double
  brood: [0.7, 0.4, 0.15], // health fractions that release slimes
};

const SCALE = GUARDIAN_TYPES.gloop.r / 0.95; // the big slime mesh is built at r 0.95

function makeGloop(S, M) {
  const P = S.palette;
  const seg = segFor(S);
  const type = { ...GUARDIAN_TYPES.gloop };
  const s = createSlime(S, M, 'big');
  s.mat.color.set(P.slime);
  const group = new THREE.Group();
  const inner = s.group;
  inner.scale.setScalar(SCALE);
  group.add(inner);

  // A leafy crown so she reads as the mother at a glance.
  const crownMat = S.material(P.leaf);
  crownMat.emissive = new THREE.Color(0xffffff);
  crownMat.emissiveIntensity = 0;
  const crown = new THREE.Group();
  crown.position.y = 0.95 * 1.38;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.32, seg(5)), crownMat);
    leaf.position.set(Math.cos(a) * 0.22, 0.1, Math.sin(a) * 0.22);
    leaf.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
    crown.add(leaf);
  }
  const bloom = new THREE.Mesh(new THREE.SphereGeometry(0.1, seg(8), seg(6)), M(P.flowers[1]));
  bloom.position.y = 0.16;
  crown.add(bloom);
  crown.traverse((o) => o.isMesh && (o.castShadow = true));
  s.body.add(crown);

  // Landing telegraph in world space (danger color only), so it stays put while she flies.
  const ringMat = new THREE.MeshBasicMaterial({ color: P.danger, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const fill = new THREE.Mesh(new THREE.CircleGeometry(GLOOP.slamR, 48), ringMat);
  const edgeMat = ringMat.clone();
  const edge = new THREE.Mesh(new THREE.RingGeometry(GLOOP.slamR - 0.14, GLOOP.slamR, 56), edgeMat);
  const tele = new THREE.Group();
  for (const m of [fill, edge]) {
    m.rotation.x = -Math.PI / 2;
    m.layers.set(1);
    m.renderOrder = 4;
    tele.add(m);
  }
  tele.position.y = 0.05;
  tele.visible = false;

  const e = {
    group, body: s.body, mats: [s.mat, crownMat], type, typeId: 'gloop', r: type.r, hp: type.hp,
    pos: group.position, kb: new THREE.Vector3(), flash: 0, spawn: 0, dead: false, yaw: 0,
    state: 'rest', t: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), broodLeft: [...GLOOP.brood],
    guardian: { name: 'Mother Gloop', title: 'Guardian of the glade' },
  };
  e.weakNow = () => e.state === 'recover';
  e.barHeight = () => s.body.position.y * SCALE + type.r * 1.5 + 0.4;
  e.canHurt = () => e.state !== 'air' && e.spawn >= 1;
  e.hurtbox = () => ({ r: type.r * 0.92, y0: s.body.position.y * SCALE, y1: s.body.position.y * SCALE + type.r * 1.3 });

  let added = false;
  e.update = (dt, ctx) => {
    if (!added) {
      // The telegraph lives in the scene, not the moving group.
      group.parent?.add(tele);
      added = true;
    }
    e.spawn = Math.min(1, e.spawn + dt * 1.2);
    e.t += dt;
    const pl = ctx.player.pos;
    let y = 0;
    let sy = 1;

    if (e.state === 'rest') {
      sy = 1 + Math.sin(e.t * 6) * 0.03;
      if (e.spawn >= 1 && e.t >= GLOOP.rest) {
        e.state = 'wind';
        e.t = 0;
        // Lock the landing spot: where the archer is heading, within reach.
        e.from.copy(e.pos);
        e.to.set(pl.x + ctx.player.vel.x * GLOOP.lead, 0, pl.z + ctx.player.vel.z * GLOOP.lead);
        const d = e.to.clone().sub(e.from);
        if (d.length() > GLOOP.reach) e.to.copy(e.from).addScaledVector(d.normalize(), GLOOP.reach);
        const lim = ctx.playR - type.r;
        if (Math.hypot(e.to.x, e.to.z) > lim) e.to.multiplyScalar(lim / Math.hypot(e.to.x, e.to.z));
        tele.position.set(e.to.x, 0.05, e.to.z);
        tele.visible = true;
      }
    } else if (e.state === 'wind') {
      const k = Math.min(1, e.t / GLOOP.wind);
      sy = 1 - 0.32 * Math.sin(k * Math.PI * 0.5);
      if (e.t >= GLOOP.wind) {
        e.state = 'air';
        e.t = 0;
        ctx.fx.burst(new THREE.Vector3(e.pos.x, 0.1, e.pos.z), ctx.P.dust, 14, { speed: 3, up: 2, size: 0.16, life: 0.5 });
      }
    } else if (e.state === 'air') {
      const k = Math.min(1, e.t / GLOOP.air);
      e.pos.lerpVectors(e.from, e.to, k);
      y = Math.sin(k * Math.PI) * GLOOP.height;
      sy = 1 + 0.18 * Math.sin(k * Math.PI);
      if (e.t >= GLOOP.air) {
        e.state = 'recover';
        e.t = 0;
        tele.visible = false;
        ctx.slamAt(new THREE.Vector3(e.pos.x, 0.1, e.pos.z), GLOOP.slamR, GLOOP.slamDamage, 'Mother Gloop');
      }
    } else if (e.state === 'recover') {
      const k = Math.min(1, e.t / GLOOP.recover);
      sy = 0.62 + 0.38 * (1 - Math.pow(1 - k, 3)) + Math.sin(k * Math.PI * 4) * 0.04 * (1 - k);
      if (e.t >= GLOOP.recover) {
        e.state = 'rest';
        e.t = 0;
      }
    }
    if (e.state !== 'air') {
      e.pos.addScaledVector(e.kb, dt);
    }
    e.kb.multiplyScalar(Math.pow(0.002, dt));

    // Telegraph fills as the leap nears its end.
    if (tele.visible) {
      const k = e.state === 'wind' ? (e.t / GLOOP.wind) * 0.3 : 0.3 + (e.t / GLOOP.air) * 0.7;
      ringMat.opacity = 0.08 + k * 0.28;
      edgeMat.opacity = 0.45 + k * 0.55;
      fill.scale.setScalar(0.15 + k * 0.85);
    }

    // Brood: slimes burst out as she loses health.
    while (e.broodLeft.length && e.hp / type.hp <= e.broodLeft[0] && e.hp > 0) {
      e.broodLeft.shift();
      for (let i = 0; i < 4; i++) {
        const a = Math.random() * Math.PI * 2;
        const x = e.pos.x + Math.cos(a) * (type.r + 0.6);
        const z = e.pos.z + Math.sin(a) * (type.r + 0.6);
        ctx.spawnAdd(i === 0 ? 'purple' : 'small', x, z);
      }
      ctx.fx.burst(new THREE.Vector3(e.pos.x, 1, e.pos.z), ctx.P.slime, 22, { speed: 5, up: 4, size: 0.2, life: 0.7 });
    }

    const want = Math.atan2(pl.x - e.pos.x, pl.z - e.pos.z);
    if (e.state !== 'air') e.yaw += Math.atan2(Math.sin(want - e.yaw), Math.cos(want - e.yaw)) * Math.min(1, dt * 3);
    inner.rotation.y = e.yaw;
    e.group.rotation.y = 0;
    const pop = 1 - Math.pow(1 - e.spawn, 3);
    const sx = 1 / Math.sqrt(sy);
    s.body.scale.set(sx * pop, sy * pop, sx * pop);
    s.body.position.y = y / SCALE;
    e.flash = Math.max(0, e.flash - dt * 6);
    // Flattened: a pale pulse marks the double-damage window.
    const weakGlow = e.state === 'recover' ? 0.25 + Math.sin(e.t * 18) * 0.1 : 0;
    s.mat.emissiveIntensity = Math.max(e.flash * 0.9, weakGlow);
    crownMat.emissiveIntensity = e.flash * 0.9;
  };
  e.dispose = () => tele.parent?.remove(tele);
  return e;
}

// ---------------------------------------------------------------------------
// Old Mossback: an ancient mossy tortoise of stone. It denies ground: root
// lines that erupt along the archer's path, and boulders lobbed where the
// archer is heading. Turns slowly; its back core takes triple damage.
// ---------------------------------------------------------------------------
function makeMossback(S, M) {
  const P = S.palette;
  const seg = segFor(S);
  const type = { ...GUARDIAN_TYPES.mossback };
  const rock = S.material(P.rock);
  rock.emissive = new THREE.Color(0xffffff);
  rock.emissiveIntensity = 0;
  const moss = S.material(P.moss);
  moss.emissive = new THREE.Color(0xffffff);
  moss.emissiveIntensity = 0;
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const shell = new THREE.Mesh(new THREE.SphereGeometry(1.45, seg(20), seg(12), 0, Math.PI * 2, 0, Math.PI * 0.5), rock);
  shell.scale.set(1, 0.72, 1.15);
  shell.position.y = 0.45;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.42, 0.3, seg(20)), rock);
  rim.scale.z = 1.15;
  rim.position.y = 0.45;
  const mossCap = new THREE.Mesh(new THREE.SphereGeometry(1.2, seg(16), seg(10), 0, Math.PI * 2, 0, Math.PI * 0.35), moss);
  mossCap.scale.set(1, 0.7, 1.12);
  mossCap.position.y = 0.62;
  body.add(shell, rim, mossCap);
  // Stone plates on the shell.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const plate = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), rock);
    plate.position.set(Math.cos(a) * 0.95, 0.95, Math.sin(a) * 1.05);
    plate.scale.set(1, 0.45, 1);
    body.add(plate);
  }
  const head = new THREE.Group();
  head.position.set(0, 0.7, 1.55);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.48, seg(14), seg(10)), rock);
  skull.scale.set(1, 0.85, 1.1);
  const beard = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.6, seg(8)), moss);
  beard.position.set(0, -0.4, 0.2);
  beard.rotation.x = Math.PI;
  head.add(skull, beard);
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.08, seg(8), seg(6)), M(P.firefly));
    eye.position.set(sx * 0.24, 0.12, 0.42);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.12), moss);
    brow.position.set(sx * 0.24, 0.24, 0.42);
    brow.rotation.z = sx * -0.3;
    head.add(eye, brow);
  }
  body.add(head);
  const legs = [];
  for (const [lx, lz] of [[-1, 0.8], [1, 0.8], [-1, -0.8], [1, -0.8]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.6, seg(8)), rock);
    leg.position.set(lx * 1.05, 0.3, lz);
    body.add(leg);
    legs.push(leg);
  }
  // Weak point: glowing core on the back, 3x damage from behind.
  const coreMat = S.material('#ffd36b');
  coreMat.emissive = new THREE.Color('#ffd36b');
  coreMat.emissiveIntensity = 1.2;
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, S.detail > 1 ? 1 : 0), coreMat);
  core.position.set(0, 0.95, -1.45);
  body.add(core);
  shadow(group);

  // World-space hazards (telegraphs, roots, boulder) live in the scene.
  const hazards = new THREE.Group();
  const dangerMat = new THREE.MeshBasicMaterial({ color: P.danger, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const lines = [];
  for (let i = 0; i < MOSSBACK.roots; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), dangerMat.clone());
    m.rotation.x = -Math.PI / 2;
    m.layers.set(1);
    m.renderOrder = 4;
    m.visible = false;
    hazards.add(m);
    lines.push({ m, dir: new THREE.Vector3(), from: new THREE.Vector3(), front: 0, spikes: [], hit: false });
  }
  const spikeGeo = new THREE.ConeGeometry(0.22, 1.1, seg(5));
  spikeGeo.translate(0, 0.55, 0);
  const spikeMat = S.material(P.wood);
  const spikePool = [];
  const boulder = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55, 0), rock);
  boulder.castShadow = true;
  boulder.visible = false;
  const ringMat = dangerMat.clone();
  const ring = new THREE.Mesh(new THREE.RingGeometry(MOSSBACK.boulderR - 0.12, MOSSBACK.boulderR, 48), ringMat);
  const ringFillMat = dangerMat.clone();
  const ringFill = new THREE.Mesh(new THREE.CircleGeometry(MOSSBACK.boulderR, 40), ringFillMat);
  for (const m of [ring, ringFill]) {
    m.rotation.x = -Math.PI / 2;
    m.layers.set(1);
    m.renderOrder = 4;
    m.visible = false;
  }
  hazards.add(boulder, ring, ringFill);

  const e = {
    group, body, mats: [rock, moss], type, typeId: 'mossback', r: type.r, hp: type.hp,
    pos: group.position, kb: new THREE.Vector3(), flash: 0, spawn: 0, dead: false, yaw: 0,
    state: 'walk', t: 0, cd: 1.5, next: 'roots', walk: 0,
    bFrom: new THREE.Vector3(), bTo: new THREE.Vector3(), bT: -1,
    guardian: { name: 'Old Mossback', title: 'The oldest stone in the glade' },
  };
  e.weakBack = true;
  e.barHeight = () => 2.2;
  e.canHurt = () => e.spawn >= 1;
  e.hurtbox = () => ({ r: 1.4, y0: 0, y1: 1.6 });

  const spike = () => {
    const m = spikePool.pop() || new THREE.Mesh(spikeGeo, spikeMat);
    m.castShadow = true;
    m.scale.setScalar(0.01);
    m.userData.age = 0;
    hazards.add(m);
    return m;
  };
  const freeSpike = (m) => {
    hazards.remove(m);
    spikePool.push(m);
  };

  let added = false;
  e.update = (dt, ctx) => {
    if (!added) {
      group.parent?.add(hazards);
      added = true;
    }
    e.spawn = Math.min(1, e.spawn + dt * 1.2);
    e.t += dt;
    const pl = ctx.player.pos;
    const want = Math.atan2(pl.x - e.pos.x, pl.z - e.pos.z);
    const dist = Math.hypot(pl.x - e.pos.x, pl.z - e.pos.z);
    let gait = 0;
    let rear = 0;

    if (e.state === 'walk') {
      const d = Math.atan2(Math.sin(want - e.yaw), Math.cos(want - e.yaw));
      e.yaw += Math.sign(d) * Math.min(Math.abs(d), MOSSBACK.turn * dt);
      if (e.spawn >= 1 && dist > 3) {
        e.pos.x += Math.sin(e.yaw) * type.speed * dt;
        e.pos.z += Math.cos(e.yaw) * type.speed * dt;
        gait = 1;
      }
      if (e.spawn >= 1) e.cd -= dt;
      if (e.cd <= 0) {
        e.state = e.next;
        e.next = e.next === 'roots' ? 'boulder' : 'roots';
        e.t = 0;
        if (e.state === 'roots') {
          // Fan of root lines centered on the archer, locked now.
          for (let i = 0; i < lines.length; i++) {
            const L = lines[i];
            const a = want + (i - (lines.length - 1) / 2) * MOSSBACK.rootFan;
            L.dir.set(Math.sin(a), 0, Math.cos(a));
            L.from.copy(e.pos).addScaledVector(L.dir, type.r * 0.9);
            L.front = 0;
            L.hit = false;
            L.m.visible = true;
            L.m.scale.set(1.0, MOSSBACK.rootLen, 1);
            L.m.position.copy(L.from).addScaledVector(L.dir, MOSSBACK.rootLen / 2).setY(0.05);
            L.m.rotation.order = 'YXZ'; // lay flat, then spin around the vertical
            L.m.rotation.set(-Math.PI / 2, a, 0);
          }
          e.yaw = want;
        } else {
          e.bFrom.set(e.pos.x, 2.2, e.pos.z);
          e.bTo.set(pl.x + ctx.player.vel.x * MOSSBACK.boulderLead, 0, pl.z + ctx.player.vel.z * MOSSBACK.boulderLead);
          const lim = ctx.playR - 1;
          const bl = Math.hypot(e.bTo.x, e.bTo.z);
          if (bl > lim) e.bTo.multiplyScalar(lim / bl);
          ring.position.set(e.bTo.x, 0.05, e.bTo.z);
          ringFill.position.copy(ring.position);
          ring.visible = ringFill.visible = true;
        }
      }
    } else if (e.state === 'roots') {
      const k = Math.min(1, e.t / MOSSBACK.rootTele);
      rear = Math.sin(k * Math.PI * 0.5) * 0.25;
      for (const L of lines) L.m.material.opacity = 0.1 + k * 0.3;
      if (e.t >= MOSSBACK.rootTele) {
        rear = 0;
        ctx.slamAt(new THREE.Vector3(e.pos.x + Math.sin(e.yaw) * 1.6, 0.1, e.pos.z + Math.cos(e.yaw) * 1.6), 1.6, 15, 'Old Mossback');
        e.state = 'erupt';
        e.t = 0;
      }
    } else if (e.state === 'erupt') {
      let running = false;
      for (const L of lines) {
        const prev = L.front;
        L.front = Math.min(MOSSBACK.rootLen, L.front + MOSSBACK.rootSpeed * dt);
        if (L.front < MOSSBACK.rootLen) running = true;
        for (let d = Math.ceil(prev / 0.7) * 0.7; d < L.front; d += 0.7) {
          const m = spike();
          m.position.copy(L.from).addScaledVector(L.dir, d).setY(0);
          m.rotation.set((Math.random() - 0.5) * 0.5, Math.random() * 6, (Math.random() - 0.5) * 0.5);
          L.spikes.push(m);
        }
        // The erupting front hurts; the spikes behind it are just scenery.
        const fx0 = L.from.x + L.dir.x * Math.max(0, L.front - 1.4);
        const fz0 = L.from.z + L.dir.z * Math.max(0, L.front - 1.4);
        const fx1 = L.from.x + L.dir.x * L.front;
        const fz1 = L.from.z + L.dir.z * L.front;
        if (!L.hit && distToSeg(pl.x, pl.z, fx0, fz0, fx1, fz1) < 0.5 + 0.3) {
          L.hit = true;
          ctx.hurtPlayer(MOSSBACK.rootDamage, new THREE.Vector3(fx1, 0, fz1), 'Old Mossback');
        }
        L.m.material.opacity = Math.max(0, L.m.material.opacity - dt * 1.2);
      }
      if (!running && e.t > MOSSBACK.rootLen / MOSSBACK.rootSpeed + MOSSBACK.rootRecover) {
        for (const L of lines) L.m.visible = false;
        e.state = 'walk';
        e.cd = MOSSBACK.cooldown;
      }
    } else if (e.state === 'boulder') {
      const k = Math.min(1, e.t / MOSSBACK.boulderWind);
      rear = k * 0.3;
      ringMat.opacity = 0.5;
      ringFillMat.opacity = 0.08;
      if (e.t >= MOSSBACK.boulderWind) {
        e.state = 'walk';
        e.cd = MOSSBACK.cooldown + MOSSBACK.boulderFlight * 0.5;
        e.bT = 0;
        boulder.visible = true;
      }
    }

    // Boulder flight runs on its own clock so Mossback can walk meanwhile.
    if (e.bT >= 0) {
      e.bT += dt;
      const k = Math.min(1, e.bT / MOSSBACK.boulderFlight);
      boulder.position.lerpVectors(e.bFrom, e.bTo, k);
      boulder.position.y = THREE.MathUtils.lerp(2.2, 0.5, k) + Math.sin(k * Math.PI) * 4;
      boulder.rotation.x += dt * 5;
      boulder.rotation.z += dt * 3;
      ringMat.opacity = 0.5 + k * 0.5;
      ringFillMat.opacity = 0.08 + k * 0.3;
      ringFill.scale.setScalar(0.2 + k * 0.8);
      if (k >= 1) {
        e.bT = -1;
        boulder.visible = false;
        ring.visible = ringFill.visible = false;
        ctx.slamAt(new THREE.Vector3(e.bTo.x, 0.1, e.bTo.z), MOSSBACK.boulderR, MOSSBACK.boulderDamage, 'Old Mossback');
        ctx.fx.burst(new THREE.Vector3(e.bTo.x, 0.4, e.bTo.z), ctx.P.rock, 14, { speed: 5, up: 5, size: 0.18, life: 0.7 });
      }
    }

    // Spikes grow fast, hold, then sink.
    for (const L of lines) {
      for (let i = L.spikes.length - 1; i >= 0; i--) {
        const m = L.spikes[i];
        m.userData.age += dt;
        const a = m.userData.age;
        const sc = a < 0.12 ? a / 0.12 : a < 0.9 ? 1 : Math.max(0, 1 - (a - 0.9) / 0.4);
        m.scale.set(1, Math.max(0.01, sc), 1);
        if (a > 1.3) {
          freeSpike(m);
          L.spikes.splice(i, 1);
        }
      }
    }

    e.pos.addScaledVector(e.kb, dt);
    e.kb.multiplyScalar(Math.pow(0.002, dt));
    group.rotation.y = e.yaw;
    e.walk += dt * 5 * gait;
    for (const [i, l] of legs.entries()) l.position.y = 0.3 + Math.max(0, Math.sin(e.walk + (i % 3 ? Math.PI : 0))) * 0.12 * gait;
    body.rotation.x = -rear;
    head.rotation.x = -rear * 0.8 + Math.sin(e.t * 1.2) * 0.04;
    body.scale.setScalar(1 - Math.pow(1 - e.spawn, 3));
    coreMat.emissiveIntensity = 1 + Math.sin(e.t * 4) * 0.3;
    e.flash = Math.max(0, e.flash - dt * 6);
    rock.emissiveIntensity = e.flash * 0.9;
    moss.emissiveIntensity = e.flash * 0.9;
  };
  e.dispose = () => hazards.parent?.remove(hazards);
  return e;
}

// ---------------------------------------------------------------------------
// Briar Widow: a thorned spider that keeps its distance, strafing. It rears up
// to fire thorn fans (its glowing sac is exposed: double damage) and bites
// anyone who gets close. Pressure from range, punish window on the rear-up.
// ---------------------------------------------------------------------------
function makeWidow(S, M) {
  const P = S.palette;
  const seg = segFor(S);
  const type = { ...GUARDIAN_TYPES.widow };
  const shellMat = S.material(P.spitterLip);
  shellMat.emissive = new THREE.Color(0xffffff);
  shellMat.emissiveIntensity = 0;
  const thornMat = S.material(P.leaf);
  thornMat.emissive = new THREE.Color(0xffffff);
  thornMat.emissiveIntensity = 0;
  const sacMat = S.material(P.danger);
  sacMat.emissive = new THREE.Color(P.danger);
  sacMat.emissiveIntensity = 0.3;
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const thorax = new THREE.Mesh(new THREE.SphereGeometry(0.5, seg(14), seg(10)), shellMat);
  thorax.scale.set(1, 0.7, 1.1);
  thorax.position.set(0, 0.85, 0.35);
  const abdomen = new THREE.Group();
  abdomen.position.set(0, 1.0, -0.45);
  const abd = new THREE.Mesh(new THREE.SphereGeometry(0.72, seg(16), seg(12)), shellMat);
  abd.scale.set(1, 0.85, 1.15);
  abd.position.z = -0.35;
  // The sac: underside glow that faces the archer when she rears to fire.
  const sac = new THREE.Mesh(new THREE.SphereGeometry(0.36, seg(12), seg(8)), sacMat);
  sac.position.set(0, -0.35, -0.25);
  sac.scale.set(1, 0.6, 1.2);
  abdomen.add(abd, sac);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const th = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.38, seg(5)), thornMat);
    th.position.set(Math.cos(a) * 0.5, 0.35 + Math.sin(a * 2) * 0.1, -0.35 + Math.sin(a) * 0.55);
    th.lookAt(th.position.clone().multiplyScalar(2).add(new THREE.Vector3(0, 0.5, -0.35)));
    th.rotateX(Math.PI / 2);
    abdomen.add(th);
  }
  const head = new THREE.Group();
  head.position.set(0, 0.8, 0.85);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.28, seg(12), seg(8)), shellMat);
  head.add(skull);
  for (let i = 0; i < 4; i++) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05, seg(6), seg(5)), M(P.danger));
    eye.position.set((i % 2 ? 1 : -1) * (0.08 + (i > 1 ? 0.1 : 0)), 0.1 + (i > 1 ? -0.04 : 0.04), 0.24);
    head.add(eye);
  }
  const fangs = [];
  for (const sx of [-1, 1]) {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.25, seg(5)), M(P.mushStem));
    f.position.set(sx * 0.1, -0.18, 0.2);
    f.rotation.x = Math.PI;
    head.add(f);
    fangs.push(f);
  }
  body.add(thorax, abdomen, head);
  // Eight jointed legs.
  const legs = [];
  for (let i = 0; i < 8; i++) {
    const sx = i < 4 ? -1 : 1;
    const k = i % 4;
    const hip = new THREE.Group();
    hip.position.set(sx * 0.35, 0.85, 0.6 - k * 0.32);
    hip.rotation.y = sx * (Math.PI / 2) + sx * (k - 1.5) * -0.35;
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.8, seg(5)), shellMat);
    upper.rotation.x = Math.PI / 2 - 0.7;
    upper.position.set(0, 0.25, 0.3);
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.02, 1.1, seg(5)), shellMat);
    lower.rotation.x = -0.45;
    lower.position.set(0, 0.05, 0.85);
    hip.add(upper, lower);
    body.add(hip);
    legs.push(hip);
  }
  shadow(group);

  const biteMat = new THREE.MeshBasicMaterial({ color: P.danger, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const biteDecal = new THREE.Mesh(new THREE.PlaneGeometry(1.4, BRIAR.biteDist + 0.8), biteMat);
  biteDecal.rotation.x = -Math.PI / 2;
  biteDecal.position.set(0, 0.05, 0.6 + (BRIAR.biteDist + 0.8) / 2);
  biteDecal.layers.set(1);
  biteDecal.renderOrder = 4;
  group.add(biteDecal);

  const e = {
    group, body, mats: [shellMat, thornMat], type, typeId: 'widow', r: type.r, hp: type.hp,
    pos: group.position, kb: new THREE.Vector3(), flash: 0, spawn: 0, dead: false, yaw: 0,
    state: 'skitter', t: 0, cd: 1.2, strafe: Math.random() < 0.5 ? 1 : -1, walk: 0, shots: 0,
    guardian: { name: 'Briar Widow', title: 'She weaves the thorns' },
  };
  e.weakNow = () => e.state === 'rear';
  e.barHeight = () => 2.1;
  e.canHurt = () => e.spawn >= 1;
  e.hurtbox = () => ({ r: 1.0, y0: 0, y1: 1.6 });

  e.update = (dt, ctx) => {
    e.spawn = Math.min(1, e.spawn + dt * 1.4);
    e.t += dt;
    const pl = ctx.player.pos;
    const dx = pl.x - e.pos.x;
    const dz = pl.z - e.pos.z;
    const dist = Math.hypot(dx, dz) || 1e-6;
    const want = Math.atan2(dx, dz);
    let gait = 0;
    let rearK = 0;
    type.contact = 15;
    if (e.spawn >= 1) e.cd -= dt;

    if (e.state === 'skitter') {
      // Hold range and circle: push in or out toward the keep distance, plus strafe.
      const radial = THREE.MathUtils.clamp((dist - BRIAR.keep) / 3, -1, 1);
      let mx = (dx / dist) * radial + (-dz / dist) * e.strafe * 0.85;
      let mz = (dz / dist) * radial + (dx / dist) * e.strafe * 0.85;
      const ml = Math.hypot(mx, mz) || 1;
      mx /= ml;
      mz /= ml;
      const sp = e.spawn >= 1 ? type.speed : 0;
      e.pos.x += mx * sp * dt;
      e.pos.z += mz * sp * dt;
      if (Math.hypot(e.pos.x, e.pos.z) > ctx.playR - type.r - 0.5) e.strafe *= -1;
      gait = sp > 0 ? 1 : 0;
      e.yaw += Math.atan2(Math.sin(want - e.yaw), Math.cos(want - e.yaw)) * Math.min(1, dt * 8);
      if (e.cd <= 0) {
        e.state = dist < BRIAR.biteRange ? 'bite-wind' : 'rear';
        e.t = 0;
        e.shots = 0;
        if (Math.random() < 0.4) e.strafe *= -1;
      }
    } else if (e.state === 'rear') {
      rearK = Math.min(1, e.t / BRIAR.volleyWind);
      e.yaw += Math.atan2(Math.sin(want - e.yaw), Math.cos(want - e.yaw)) * Math.min(1, dt * 6);
      sacMat.emissiveIntensity = 0.5 + rearK * 1.8;
      const fireAt = BRIAR.volleyWind + e.shots * BRIAR.volleyGap;
      if (e.t >= fireAt && e.shots < BRIAR.volleys) {
        e.shots++;
        const from = new THREE.Vector3(e.pos.x, 1.0, e.pos.z).addScaledVector(new THREE.Vector3(Math.sin(e.yaw), 0, Math.cos(e.yaw)), 0.9);
        // Second volley is offset by half a gap so standing still between thorns fails.
        const off = e.shots % 2 ? 0 : BRIAR.volleySpread / 2;
        for (let i = 0; i < BRIAR.volleyShots; i++) {
          const a = want + off + (i - (BRIAR.volleyShots - 1) / 2) * BRIAR.volleySpread;
          ctx.spawnThorn(from.clone(), new THREE.Vector3(Math.sin(a), 0, Math.cos(a)));
        }
        ctx.onVolley?.(e);
      }
      if (e.shots >= BRIAR.volleys && e.t >= fireAt + 0.35) {
        e.state = 'skitter';
        e.cd = BRIAR.cooldown;
      }
    } else if (e.state === 'bite-wind') {
      const k = Math.min(1, e.t / BRIAR.biteWind);
      biteMat.opacity = 0.15 + k * 0.35;
      for (const [i, f] of fangs.entries()) f.rotation.z = (i ? 1 : -1) * k * 0.6;
      if (e.t < BRIAR.biteWind * 0.6) e.yaw += Math.atan2(Math.sin(want - e.yaw), Math.cos(want - e.yaw)) * Math.min(1, dt * 10);
      if (e.t >= BRIAR.biteWind) {
        e.state = 'bite';
        e.t = 0;
      }
    } else if (e.state === 'bite') {
      type.contact = BRIAR.biteDamage;
      const sp = BRIAR.biteDist / BRIAR.biteTime;
      e.pos.x += Math.sin(e.yaw) * sp * dt;
      e.pos.z += Math.cos(e.yaw) * sp * dt;
      gait = 2;
      if (e.t >= BRIAR.biteTime) {
        biteMat.opacity = 0;
        for (const f of fangs) f.rotation.z = 0;
        e.state = 'skitter';
        e.cd = BRIAR.cooldown * 0.8;
      }
    }
    if (e.state !== 'rear') sacMat.emissiveIntensity = Math.max(0.3, sacMat.emissiveIntensity - dt * 4);

    e.pos.addScaledVector(e.kb, dt);
    e.kb.multiplyScalar(Math.pow(0.002, dt));
    group.rotation.y = e.yaw;
    e.walk += dt * 16 * gait;
    for (const [i, l] of legs.entries()) {
      l.rotation.x = Math.sin(e.walk + (i % 2) * Math.PI + (i < 4 ? 0 : Math.PI / 2)) * 0.25 * Math.min(1, gait) - rearK * (i % 4 < 2 ? 0.5 : 0);
    }
    // Rear up: front lifts, abdomen swings under to aim the sac.
    body.rotation.x = -rearK * 0.5;
    body.position.y = rearK * 0.3 + Math.abs(Math.sin(e.walk)) * 0.03;
    abdomen.rotation.x = rearK * 0.9;
    body.scale.setScalar(1 - Math.pow(1 - e.spawn, 3));
    e.flash = Math.max(0, e.flash - dt * 6);
    shellMat.emissiveIntensity = e.flash * 0.9;
    thornMat.emissiveIntensity = e.flash * 0.9;
  };
  return e;
}

function distToSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz || 1e-6;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

function shadow(g) {
  g.traverse((o) => {
    if (o.isMesh && o.layers.mask === 1) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
}

export function createGuardian(S, M, typeId) {
  if (typeId === 'gloop') return makeGloop(S, M);
  if (typeId === 'mossback') return makeMossback(S, M);
  if (typeId === 'widow') return makeWidow(S, M);
  return null;
}

// Top-of-screen guardian bar. Shows the first living guardian, hides otherwise.
export class GuardianBar {
  constructor(parent) {
    this.el = document.createElement('div');
    this.el.className = 'guardian-bar hidden';
    this.el.innerHTML = '<div class="gb-name"></div><div class="gb-title"></div><div class="gb-track"><div class="gb-lag"></div><div class="gb-fill"></div></div>';
    parent.appendChild(this.el);
    this.name = this.el.querySelector('.gb-name');
    this.title = this.el.querySelector('.gb-title');
    this.fill = this.el.querySelector('.gb-fill');
    this.lagEl = this.el.querySelector('.gb-lag');
    this.cur = null;
    this.lag = 1;
  }
  update(dt, enemies) {
    const g = enemies.find((e) => e.guardian && !e.dead && !(e.dying >= 0));
    if (g !== this.cur) {
      this.cur = g || null;
      this.el.classList.toggle('hidden', !g);
      if (g) {
        this.name.textContent = g.guardian.name;
        this.title.textContent = g.guardian.title;
        this.lag = 1;
      }
    }
    if (!g) return;
    const k = Math.max(0, g.hp) / g.type.hp;
    this.lag = Math.max(k, this.lag - dt * 0.5);
    this.fill.style.width = `${k * 100}%`;
    this.lagEl.style.width = `${this.lag * 100}%`;
  }
}
