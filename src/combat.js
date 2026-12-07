import * as THREE from 'three';
import { bounceNormal } from './layout.js';

// Core combat rules decided on 12/6 from the core-fun lab:
//   - Nock beat: a short re-nock after every arrow. (How far and how hard an arrow
//     goes for its draw is the bow curve, ARROW in fx.js.)
//   - Slime lunge: a close slime crouches with a danger glow, then leaps.
//   - Pack spawns: creatures arrive together from one side, then a breath.
//   - Bodies fly: a slime killed by a full or perfect arrow is launched along the
//     shot, bumps each thing it touches once, and splats against cover.
//   - Bounce preview: near full draw the aim line shows the ricochet off cover.
//   - Guard and opening: boar, beetle, golem and spitter only take chip damage until
//     their opening (the rule itself is isOpen and hitEnemy in main.js; the ring is here).
//   - Creatures lead their aim: boar charges and thorns aim where the archer is heading
//     (the two aim lines live in beasts.js and enemies.js and read ctx.lead).
export const COMBAT = {
  nockTime: 0.3,
  lungeRange: 3.5,
  lungeTell: 0.35,
  lungeLock: 0.2,
  lungeDist: 4,
  lungeTime: 0.28,
  lungeRecover: 0.5,
  lungeCd: 2.4,
  bodySpeed: 13,
  bodySpeedPerfect: 19,
  bodyLife: 0.6,
  bodyChain: 0.75, // speed kept by a body knocked loose by another body
  // Creatures lead their aim: a boar charge and a spitter thorn aim at where the archer
  // is heading. The share of the archer's travel they aim ahead by (0 = at the archer).
  lead: 0.8,
  // Creatures appear this far from the archer, in ground the archer cannot see (sight is 10 m).
  spawnNear: 14,
  spawnFar: 17,
  // Guard and opening: a guarded tough creature takes this share of the arrow's damage,
  // and never more than guardChip. A full or perfect arrow chips 1; quick shots chip less,
  // so plinking a guard is always slower than playing the opening.
  guardChip: 1,
  guardShare: 1 / 3,
  // How long a golem stays open after its slam: enough to dodge it, then draw and release.
  golemOpen: 1.4,
};

// ---------------------------------------------------------------------------
// Slime lunge: tell (crouch + danger glow + ground streak), leap, recovery.
// Returns true while the lunge owns the slime this frame.
// ---------------------------------------------------------------------------
const UP = new THREE.Vector3(0, 1, 0);
const WHITE = new THREE.Color(0xffffff);
let streakGeo = null;

export function lungeStep(s, dt, ctx) {
  const T = COMBAT;
  const pl = ctx.player.pos;
  if (s.lungeCd === undefined) s.lungeCd = 0.6 + Math.random() * 1.6;
  s.lungeCd -= dt;
  let L = s.lunge;
  if (!L) {
    const dx = pl.x - s.pos.x;
    const dz = pl.z - s.pos.z;
    const d = Math.hypot(dx, dz);
    const cyc = s.t % 1;
    const grounded = cyc < 0.2 || cyc >= 0.85;
    if (!(s.spawn >= 1 && d < T.lungeRange && d > 0.2 && s.lungeCd <= 0 && grounded && ctx.lungers.n < ctx.lungers.max)) return false;
    L = s.lunge = { phase: 0, t: 0, dir: new THREE.Vector3(dx / d, 0, dz / d), hp: s.hp };
    ctx.lungers.n++;
    if (!s.streak) {
      if (!streakGeo) {
        streakGeo = new THREE.PlaneGeometry(1, 1);
        streakGeo.rotateX(-Math.PI / 2);
        streakGeo.translate(0, 0, 0.5);
      }
      s.streak = new THREE.Mesh(streakGeo, new THREE.MeshBasicMaterial({ color: ctx.P.danger, transparent: true, opacity: 0, depthWrite: false, fog: false }));
      s.streak.layers.set(1);
      s.streak.renderOrder = 4;
      s.streak.position.y = 0.05;
      s.group.add(s.streak);
    }
  }
  L.t += dt;
  // A hit during the tell knocks the slime out of its lunge.
  if (L.phase === 0 && s.hp < L.hp) {
    endLunge(s, 1.2);
    return false;
  }
  let y = 0;
  let sy = 1;
  let glow = 0;
  if (L.phase === 0) {
    const k = Math.min(1, L.t / T.lungeTell);
    if (L.t < T.lungeLock) {
      const dx = pl.x - s.pos.x;
      const dz = pl.z - s.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      L.dir.set(dx / d, 0, dz / d);
    }
    sy = 1 - 0.42 * k;
    glow = 0.25 + k * 1.1;
    s.streak.visible = true;
    s.streak.scale.set(s.r * 1.3, 1, T.lungeDist * (0.25 + 0.75 * k));
    s.streak.material.opacity = 0.18 + k * 0.3;
    if (k >= 1) {
      L.phase = 1;
      L.t = 0;
    }
  } else if (L.phase === 1) {
    const k = Math.min(1, L.t / T.lungeTime);
    const sp = (T.lungeDist / T.lungeTime) * dt;
    s.pos.x += L.dir.x * sp;
    s.pos.z += L.dir.z * sp;
    y = Math.sin(k * Math.PI) * 0.4;
    sy = 1.28;
    glow = 1.2 * (1 - k);
    s.streak.material.opacity = 0.4 * (1 - k);
    if (k >= 1) {
      L.phase = 2;
      L.t = 0;
      s.streak.visible = false;
      ctx.fx.burst(new THREE.Vector3(s.pos.x, 0.05, s.pos.z), ctx.P.dust, 6, { speed: 2.2, up: 1, size: 0.11, life: 0.4 });
    }
  } else {
    const k = Math.min(1, L.t / T.lungeRecover);
    sy = 1 - 0.35 * Math.sin(k * Math.PI) * (1 - k * 0.5);
    if (k >= 1) {
      endLunge(s, T.lungeCd + Math.random());
      return false;
    }
  }
  s.pos.addScaledVector(s.kb, dt);
  s.kb.multiplyScalar(Math.pow(0.002, dt));
  const sx = 1 / Math.sqrt(sy);
  s.body.scale.set(sx, sy, sx);
  s.body.position.y = y;
  s.yaw = Math.atan2(L.dir.x, L.dir.z);
  s.group.rotation.y = s.yaw;
  s.flash = Math.max(0, s.flash - dt * 6);
  if (s.flash > 0.05) {
    s.mat.emissive.copy(WHITE);
    s.mat.emissiveIntensity = s.flash * 0.9;
  } else {
    s.mat.emissive.set(ctx.P.danger);
    s.mat.emissiveIntensity = glow;
  }
  return true;
}

function endLunge(s, cd) {
  s.lunge = null;
  s.lungeCd = cd;
  s.t = 0;
  s.prevCyc = 1;
  s.mat.emissive.copy(WHITE);
  s.mat.emissiveIntensity = 0;
  if (s.streak) s.streak.visible = false;
}

// ---------------------------------------------------------------------------
// Where creatures appear. The glade is larger than one screen and the archer sees
// 10 m, so creatures step out of unseen ground near the archer (spawnNear to
// spawnFar metres away) instead of walking in from a rim that can be 48 m off.
// A slime then reaches the archer in about 3.6 s, as in the first, 17 m glade,
// which is what the wave tables and rests were tuned for.
// ---------------------------------------------------------------------------
export function spawnSpot(archer, playR, colliders, { near = COMBAT.spawnNear, far = COMBAT.spawnFar, angle = Math.random() * Math.PI * 2, keep = null } = {}) {
  const lim = playR - 0.5;
  for (let i = 0; i < 24; i++) {
    // The asked direction first, then wider and wider to either side of it.
    const a = angle + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.26;
    const d = near + Math.random() * (far - near);
    let x = archer.x + Math.cos(a) * d;
    let z = archer.z + Math.sin(a) * d;
    const r = Math.hypot(x, z);
    if (r > lim) {
      x *= lim / r;
      z *= lim / r;
    }
    if (Math.hypot(x - archer.x, z - archer.z) < near - 2) continue; // the rim is too close on this side
    if (colliders.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 1.2)) continue;
    if (keep && !keep(x, z)) continue;
    return [x, z];
  }
  // Nothing fits: the rim on the far side of the glade.
  const r = Math.hypot(archer.x, archer.z);
  const a = r > 0.01 ? Math.atan2(-archer.z, -archer.x) : angle;
  return [Math.cos(a) * lim, Math.sin(a) * lim];
}

// Pack spawns: a group from one side, then a breath, then another side.
let lastPackAngle = Math.random() * Math.PI * 2;
export function packPlan(count, playR, archer, colliders) {
  // Each pack arrives at least a quarter turn away from the previous one.
  const a0 = lastPackAngle + Math.PI * (0.5 + Math.random());
  lastPackAngle = a0;
  const [cx, cz] = spawnSpot(archer, playR, colliders, { angle: a0 });
  // Side by side, facing the archer, about 2.3 m apart, every second one a step behind.
  let fx = archer.x - cx;
  let fz = archer.z - cz;
  const l = Math.hypot(fx, fz) || 1;
  fx /= l;
  fz /= l;
  const lim = playR - 0.5;
  const out = [];
  for (let i = 0; i < count; i++) {
    const side = (i - (count - 1) / 2) * 2.3;
    const back = i % 2;
    let x = cx - fz * side - fx * back;
    let z = cz + fx * side - fz * back;
    const r = Math.hypot(x, z);
    if (r > lim) {
      x *= lim / r;
      z *= lim / r;
    }
    out.push([x, z]);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Bodies fly: a slime killed by a strong arrow is launched along the shot. The
// flying body bumps each thing it touches once, and splats against cover.
// ---------------------------------------------------------------------------
export function launchBody(e, dx, dz, speed, arrow) {
  const l = Math.hypot(dx, dz) || 1;
  e.fly = { vx: (dx / l) * speed, vz: (dz / l) * speed, t: 0, hit: new Set(), arrow, spin: (Math.random() - 0.5) * 18 };
}

// Advances a flying body. Returns 'pop' when it should burst, 'splat' when it hit cover.
export function flyStep(e, dt, enemies, collide, onBump) {
  const f = e.fly;
  f.t += dt;
  e.pos.x += f.vx * dt;
  e.pos.z += f.vz * dt;
  const drag = Math.pow(0.08, dt);
  f.vx *= drag;
  f.vz *= drag;
  const k = f.t / COMBAT.bodyLife;
  e.body.position.y = Math.abs(Math.sin(f.t * 10)) * 0.7 * Math.max(0, 1 - k);
  e.group.rotation.z += f.spin * dt;
  e.group.scale.setScalar(1 + 0.15 * Math.sin(Math.min(1, k) * Math.PI));
  for (const m of e.mats) m.emissiveIntensity = 0.6;
  const speed = Math.hypot(f.vx, f.vz);
  for (const b of enemies) {
    if (b === e || b.dead || b.dying >= 0 || f.hit.has(b)) continue;
    const d = Math.hypot(b.pos.x - e.pos.x, b.pos.z - e.pos.z);
    if (d < e.r + b.hurtbox().r) {
      f.hit.add(b);
      onBump(b, f, speed);
      f.vx *= 0.7;
      f.vz *= 0.7;
    }
  }
  if (collide(e.pos, e.r * 0.8) && speed > 4) return 'splat';
  return f.t >= COMBAT.bodyLife || speed < 2 ? 'pop' : null;
}

// ---------------------------------------------------------------------------
// Bounce preview: where a full or perfect arrow will go after its ricochet.
// ---------------------------------------------------------------------------
export class BankPreview {
  constructor(scene, color) {
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, 0.5);
    this.mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, fog: false });
    this.line = new THREE.Mesh(g, this.mat);
    this.line.layers.set(1);
    this.line.renderOrder = 10;
    this.dot = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.26, 24), this.mat);
    this.dot.rotation.x = -Math.PI / 2;
    this.dot.layers.set(1);
    this.dot.renderOrder = 10;
    scene.add(this.line, this.dot);
    this.vis = 0;
  }

  // origin and dir are the arrow's start and heading; reach is how far its tip travels.
  update(dt, on, origin, dir, reach, colliders) {
    let hit = null;
    if (on) {
      let best = 1e9;
      for (const c of colliders) {
        const fx = origin.x - c.x;
        const fz = origin.z - c.z;
        const b = fx * dir.x + fz * dir.z;
        const cc = fx * fx + fz * fz - c.r * c.r;
        const disc = b * b - cc;
        if (cc <= 0 || disc < 0) continue;
        const t = -b - Math.sqrt(disc);
        if (t > 0 && t < reach && t < best) {
          best = t;
          hit = { c, t };
        }
      }
    }
    this.vis += ((hit ? 1 : 0) - this.vis) * Math.min(1, dt * 18);
    this.line.visible = this.dot.visible = this.vis > 0.02;
    if (!hit) return -1;
    const px = origin.x + dir.x * hit.t;
    const pz = origin.z + dir.z * hit.t;
    const [nx, nz] = bounceNormal(hit.c, px, pz);
    const dot = dir.x * nx + dir.z * nz;
    const rx = dir.x - 2 * dot * nx;
    const rz = dir.z - 2 * dot * nz;
    // A bank shot gets some reach back: it flies at least 60% of its range after the bounce.
    const after = reach - Math.min(hit.t, reach * 0.4);
    this.line.position.set(px, 0.17, pz);
    this.line.rotation.y = Math.atan2(rx, rz);
    this.line.scale.set(0.14, 1, Math.min(after, 12));
    this.dot.position.set(px, 0.18, pz);
    this.mat.opacity = 0.75 * this.vis;
    return hit.t;
  }
}

// Guard and opening: a cool ring under a tough creature while it is open to the
// archer, so the opening reads without a number. Player colors only, never the danger color.
let cueGeo = null;
export class OpenCue {
  constructor(scene, color) {
    this.scene = scene;
    this.color = color;
    this.rings = new Map();
    this.t = 0;
  }

  // list: [{ e, open }] for every tough creature alive. Pass [] to clear.
  update(dt, list) {
    this.t += dt;
    const seen = new Set();
    for (const { e, open } of list) {
      seen.add(e);
      let m = this.rings.get(e);
      if (!m) {
        if (!open) continue;
        if (!cueGeo) {
          cueGeo = new THREE.RingGeometry(0.84, 1, 40);
          cueGeo.rotateX(-Math.PI / 2);
        }
        m = new THREE.Mesh(cueGeo, new THREE.MeshBasicMaterial({ color: this.color, transparent: true, opacity: 0, depthWrite: false, fog: false }));
        m.layers.set(1);
        m.renderOrder = 5;
        m.k = 0;
        this.scene.add(m);
        this.rings.set(e, m);
      }
      m.k += ((open ? 1 : 0) - m.k) * Math.min(1, dt * 16);
      m.position.set(e.pos.x, 0.07, e.pos.z);
      // Closes in as it appears, then breathes, so the eye catches the moment it opens.
      m.scale.setScalar((e.r + 0.55) * (1.5 - 0.5 * m.k) * (1 + Math.sin(this.t * 11) * 0.04));
      m.material.opacity = 0.9 * m.k;
      m.visible = m.k > 0.02;
    }
    for (const [e, m] of this.rings) {
      if (seen.has(e)) continue;
      this.scene.remove(m);
      m.material.dispose();
      this.rings.delete(e);
    }
  }
}
