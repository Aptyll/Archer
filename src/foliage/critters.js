import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../rng.js';
import { patchFoliageMaterial } from './shader.js';

// Glade critters: rabbits and songbirds that go about their business in the
// open meadow and only bolt when something disturbs them (a creature or a
// hunter close by, an arrow or thorn flying past, a slam or a charged shot
// landing near). They leave the glade, then come back later to a new spot
// once nothing is near it.

const COL = {
  fur: '#a7a29b', belly: '#e9e6df', ear: '#d9c8c4', eye: '#1e1b2e',
  bird: '#7f97b8', birdBelly: '#dfe6ef', beak: '#e6d58f', wing: '#6b84a8',
};

function painted(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aTip', new THREE.BufferAttribute(new Float32Array(n), 1));
  return g;
}
const ball = (r, sx, sy, sz, x, y, z, hex, d = 1) => painted(new THREE.IcosahedronGeometry(r, d).scale(sx, sy, sz).translate(x, y, z), hex);

// Facing +z, feet at y = 0, about 0.35 m long.
function rabbitGeometry() {
  return mergeGeometries([
    ball(0.13, 1, 0.85, 1.25, 0, 0.12, -0.02, COL.fur),
    ball(0.1, 0.9, 0.75, 1.1, 0, 0.08, 0.02, COL.belly),
    ball(0.085, 1, 1, 1.05, 0, 0.22, 0.13, COL.fur),
    ball(0.03, 0.55, 2.6, 0.5, -0.035, 0.34, 0.1, COL.fur, 0),
    ball(0.03, 0.55, 2.6, 0.5, 0.035, 0.34, 0.1, COL.fur, 0),
    ball(0.02, 0.4, 2, 0.3, -0.035, 0.345, 0.115, COL.ear, 0),
    ball(0.02, 0.4, 2, 0.3, 0.035, 0.345, 0.115, COL.ear, 0),
    ball(0.045, 1, 1, 1, 0, 0.14, -0.18, COL.belly),
    ball(0.016, 1, 1, 1, -0.055, 0.24, 0.18, COL.eye, 0),
    ball(0.016, 1, 1, 1, 0.055, 0.24, 0.18, COL.eye, 0),
  ]);
}

// Facing +z, feet at y = 0, about 0.22 m long. Wings are separate.
function birdGeometry() {
  const beak = painted(new THREE.ConeGeometry(0.018, 0.05, 5).rotateX(Math.PI / 2).translate(0, 0.13, 0.13), COL.beak);
  const tail = painted(new THREE.BoxGeometry(0.05, 0.012, 0.09).rotateX(-0.35).translate(0, 0.1, -0.11), COL.wing);
  return mergeGeometries([
    ball(0.07, 1, 0.85, 1.3, 0, 0.08, 0, COL.bird),
    ball(0.055, 1, 0.8, 1.1, 0, 0.065, 0.02, COL.birdBelly),
    ball(0.05, 1, 1, 1, 0, 0.13, 0.07, COL.bird),
    ball(0.011, 1, 1, 1, -0.035, 0.145, 0.1, COL.eye, 0),
    ball(0.011, 1, 1, 1, 0.035, 0.145, 0.1, COL.eye, 0),
    beak, tail,
  ]);
}

// Right wing in +x from the shoulder.
function birdWingGeometry() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.04, 0.16, 0, 0.0, 0.12, 0, -0.06, 0, 0, -0.04], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return painted(g, COL.wing);
}

export function createCritters(root, S, U, { R, isFree, seed = 13 }) {
  const rng = mulberry32(seed);
  const group = new THREE.Group();
  group.name = 'critters';
  root.add(group);
  const dm = new THREE.Object3D();
  const mat = () => {
    const m = patchFoliageMaterial(S.material('#ffffff'), U, { sway: 0, bend: 0, flatten: 0, ao: 1, drop: false });
    m.vertexColors = true;
    return m;
  };
  const NR = 3;
  const NB = 5;
  // Chunky and readable at play zoom: about 0.55 m long rabbits, 0.4 m birds.
  const rabbits = new THREE.InstancedMesh(rabbitGeometry().scale(1.6, 1.6, 1.6), mat(), NR);
  const birds = new THREE.InstancedMesh(birdGeometry().scale(1.8, 1.8, 1.8), mat(), NB);
  const wingMat = mat();
  wingMat.side = THREE.DoubleSide;
  const wings = new THREE.InstancedMesh(birdWingGeometry().scale(1.8, 1.8, 1.8), wingMat, NB * 2);
  for (const m of [rabbits, birds, wings]) {
    m.castShadow = true;
    m.frustumCulled = false;
    group.add(m);
  }

  // A free spot in the open meadow, on the sides or back of the screen
  // (screen depth is (x + z) / sqrt 2; the near rim hides under crowns).
  function spot(near) {
    for (let k = 0; k < 60; k++) {
      let x;
      let z;
      if (near && k < 40) {
        const a = rng() * Math.PI * 2;
        const d = 0.8 + rng() * 2.2;
        x = near.x + Math.cos(a) * d;
        z = near.z + Math.sin(a) * d;
      } else {
        const a = rng() * Math.PI * 2;
        const d = R * (0.55 + rng() * 0.32);
        x = Math.cos(a) * d;
        z = Math.sin(a) * d;
      }
      if ((x + z) * 0.7071 > R * 0.3) continue;
      if (Math.hypot(x, z) > R * 0.9) continue;
      if (isFree(x, z)) return { x, z };
    }
    return { x: -R * 0.6, z: -R * 0.3 };
  }

  const all = [];
  const newCritter = (kind, i, home) => {
    const s = spot(home);
    return { kind, i, x: s.x, z: s.z, y: 0, yaw: rng() * 6.3, state: 'idle', t: rng() * 3, hop: null, ph: rng() * 10, away: 0, vx: 0, vy: 0, vz: 0, scale: 1, peck: 0 };
  };
  for (let i = 0; i < NR; i++) all.push(newCritter('rabbit', i));
  // Birds come in two small groups.
  const flockA = spot();
  const flockB = spot();
  for (let i = 0; i < NB; i++) all.push(newCritter('bird', i, i < 3 ? flockA : flockB));
  let nRabbit = NR;
  let nBird = NB;
  const startles = [];

  // A disturbance at (x, z) reaching radius r (slams, charged shots).
  function startle(x, z, r) {
    startles.push({ x, z, r });
  }

  function threatOf(c, movers) {
    let best = null;
    let bd = 1e9;
    for (const m of movers) {
      // Characters and creatures scare from further than projectiles.
      const reach = m.s >= 0.9 ? (c.kind === 'bird' ? 3.2 : 3.8) : 1.8;
      const d = Math.hypot(c.x - m.x, c.z - m.z);
      if (d < reach && d < bd) {
        bd = d;
        best = m;
      }
    }
    for (const s of startles) {
      const d = Math.hypot(c.x - s.x, c.z - s.z);
      if (d < s.r && d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  function flee(c, from) {
    let dx = c.x - from.x;
    let dz = c.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    const r = Math.hypot(c.x, c.z) || 1;
    // Away from the threat, bent toward the forest.
    dx = dx / d + (c.x / r) * 0.9;
    dz = dz / d + (c.z / r) * 0.9;
    const k = Math.hypot(dx, dz) || 1;
    c.fx = dx / k;
    c.fz = dz / k;
    c.state = 'flee';
    c.hop = null;
    if (c.kind === 'bird') {
      c.vx = c.fx * 3.5;
      c.vz = c.fz * 3.5;
      c.vy = 3;
    }
  }

  function startHop(c, tx, tz, dur, h) {
    c.hop = { x0: c.x, z0: c.z, x1: tx, z1: tz, t: 0, dur, h };
    c.yaw = Math.atan2(tx - c.x, tz - c.z);
  }

  function stepHop(c, dt) {
    const hp = c.hop;
    hp.t += dt;
    const k = Math.min(1, hp.t / hp.dur);
    c.x = hp.x0 + (hp.x1 - hp.x0) * k;
    c.z = hp.z0 + (hp.z1 - hp.z0) * k;
    c.y = Math.sin(k * Math.PI) * hp.h;
    if (k >= 1) c.hop = null;
    return k >= 1;
  }

  function update(dt, t, movers) {
    for (const c of all) {
      const on = c.kind === 'rabbit' ? c.i < nRabbit : c.i < nBird;
      if (!on) {
        c.scale = 0;
        continue;
      }
      if (c.state === 'idle' || c.state === 'return') {
        const th = threatOf(c, movers);
        if (th) {
          flee(c, th);
          // A startled bird startles its neighbours.
          if (c.kind === 'bird') for (const o of all) if (o.kind === 'bird' && o.state === 'idle' && Math.hypot(o.x - c.x, o.z - c.z) < 3) flee(o, th);
        }
      }
      if (c.kind === 'rabbit') rabbitStep(c, dt, t, movers);
      else birdStep(c, dt, t, movers);
    }
    startles.length = 0;
    write(t);
  }

  function rabbitStep(c, dt, t, movers) {
    if (c.state === 'idle') {
      c.scale = 1;
      if (c.hop) stepHop(c, dt);
      else {
        c.t -= dt;
        c.peck = Math.max(0, Math.sin(t * 3 + c.ph)) * 0.15;
        if (c.t <= 0) {
          // Nibble, turn or a short lazy hop.
          const a = c.yaw + (rng() - 0.5) * 2.4;
          const d = 0.25 + rng() * 0.4;
          const tx = c.x + Math.sin(a) * d;
          const tz = c.z + Math.cos(a) * d;
          if (rng() < 0.6 && isFree(tx, tz) && Math.hypot(tx, tz) < R * 0.9) startHop(c, tx, tz, 0.3, 0.1);
          else c.yaw += (rng() - 0.5) * 1.5;
          c.t = 1.2 + rng() * 3;
        }
      }
    } else if (c.state === 'flee') {
      c.peck = 0;
      if (!c.hop) {
        startHop(c, c.x + c.fx * 0.95, c.z + c.fz * 0.95, 0.17, 0.2);
        // Leave once past the tree line.
        if (Math.hypot(c.x, c.z) > R + 2.5) {
          c.state = 'away';
          c.away = 12 + rng() * 18;
          c.scale = 0;
        }
      } else stepHop(c, dt);
    } else if (c.state === 'away') {
      c.away -= dt;
      if (c.away <= 0) {
        const s = spot();
        if (!movers.some((m) => Math.hypot(m.x - s.x, m.z - s.z) < 8)) {
          const r = Math.hypot(s.x, s.z) || 1;
          c.x = (s.x / r) * (R + 2.5);
          c.z = (s.z / r) * (R + 2.5);
          c.goal = s;
          c.state = 'return';
          c.scale = 1;
        } else c.away = 3;
      }
    } else if (c.state === 'return') {
      if (c.hop) stepHop(c, dt);
      else {
        const dx = c.goal.x - c.x;
        const dz = c.goal.z - c.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.4) {
          c.state = 'idle';
          c.t = 1;
        } else {
          c.t -= dt;
          // Cautious: a hop, a pause to look around, another hop.
          if (c.t <= 0) {
            const st = Math.min(d, 0.6);
            startHop(c, c.x + (dx / d) * st, c.z + (dz / d) * st, 0.3, 0.14);
            c.t = rng() < 0.3 ? 1 + rng() : 0.15;
          }
        }
      }
    }
  }

  function birdStep(c, dt, t, movers) {
    if (c.state === 'idle') {
      c.scale = 1;
      c.flap = 0;
      if (c.hop) stepHop(c, dt);
      else {
        c.t -= dt;
        // Pecking: quick dips of the head.
        c.peck = Math.max(0, Math.sin(t * 9 + c.ph)) ** 4 * 0.5;
        if (c.t <= 0) {
          const a = rng() * Math.PI * 2;
          const d = 0.12 + rng() * 0.25;
          const tx = c.x + Math.cos(a) * d;
          const tz = c.z + Math.sin(a) * d;
          if (isFree(tx, tz)) startHop(c, tx, tz, 0.14, 0.05);
          c.t = 0.4 + rng() * 1.6;
        }
      }
    } else if (c.state === 'flee') {
      c.peck = 0;
      c.hop = null;
      c.vx += c.fx * 4 * dt;
      c.vz += c.fz * 4 * dt;
      c.vy = Math.max(1, c.vy - 0.8 * dt);
      c.x += c.vx * dt;
      c.z += c.vz * dt;
      c.y += c.vy * dt;
      c.yaw = Math.atan2(c.vx, c.vz);
      c.flap = 1;
      if (c.y > 7 || Math.hypot(c.x, c.z) > R + 6) {
        c.state = 'away';
        c.away = 10 + rng() * 15;
        c.scale = 0;
      }
    } else if (c.state === 'away') {
      c.away -= dt;
      if (c.away <= 0) {
        const s = spot();
        if (!movers.some((m) => Math.hypot(m.x - s.x, m.z - s.z) < 7)) {
          const r = Math.hypot(s.x, s.z) || 1;
          c.goal = s;
          c.x = (s.x / r) * (R + 5);
          c.z = (s.z / r) * (R + 5);
          c.y = 5;
          c.state = 'return';
          c.scale = 1;
        } else c.away = 3;
      }
    } else if (c.state === 'return') {
      // Glide down to the spot, flapping now and then.
      const dx = c.goal.x - c.x;
      const dz = c.goal.z - c.z;
      const d = Math.hypot(dx, dz);
      const sp = Math.min(3.2, d * 1.5 + 0.4);
      c.x += (dx / (d || 1)) * sp * dt;
      c.z += (dz / (d || 1)) * sp * dt;
      c.y += (Math.min(5, d * 0.6) - c.y) * Math.min(1, dt * 2);
      c.yaw = Math.atan2(dx, dz);
      c.flap = d < 1 ? 1 : Math.sin(t * 2 + c.ph) > 0.3 ? 1 : 0.15;
      if (d < 0.08) {
        c.y = 0;
        c.state = 'idle';
        c.t = 0.5;
      }
    }
  }

  function write(t) {
    let ri = 0;
    let bi = 0;
    for (const c of all) {
      dm.position.set(c.x, c.y, c.z);
      dm.rotation.set(c.peck || 0, c.yaw, 0, 'YXZ');
      dm.scale.setScalar(c.scale);
      dm.updateMatrix();
      if (c.kind === 'rabbit') {
        rabbits.setMatrixAt(ri++, dm.matrix);
        continue;
      }
      birds.setMatrixAt(bi, dm.matrix);
      // Wings: folded on the ground, beating in the air.
      const beat = c.flap ? Math.sin(t * 28 + c.ph) * 1.1 * c.flap : 0;
      for (const side of [1, -1]) {
        dm.position.set(c.x, c.y + 0.18 * c.scale, c.z);
        dm.rotation.set(0, c.yaw, 0, 'YZX');
        dm.rotation.z = c.flap ? side * beat : side * -1.25;
        dm.scale.set(side * c.scale * (c.flap ? 1.3 : 0.7), c.scale, c.scale);
        dm.updateMatrix();
        wings.setMatrixAt(bi * 2 + (side > 0 ? 0 : 1), dm.matrix);
      }
      bi++;
    }
    rabbits.instanceMatrix.needsUpdate = true;
    birds.instanceMatrix.needsUpdate = true;
    wings.instanceMatrix.needsUpdate = true;
  }
  write(0);

  function setDensity(f) {
    nRabbit = Math.max(1, Math.round(NR * f));
    nBird = Math.max(2, Math.round(NB * f));
  }

  return { group, update, startle, setDensity, all };
}
