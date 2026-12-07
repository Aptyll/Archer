import * as THREE from 'three';
import { mulberry32 } from '../rng.js';
import { patchFoliageMaterial } from './shader.js';

// Flowers that react: petals puff up when a character walks, runs or rolls
// through a flower patch, or a charged arrow lands in one, and drift down
// on the wind. A few white seed tufts float up slower and higher.
// `points` are the flowers: [{ x, z, c }] with c a hex color.

function petalGeometry() {
  const g = new THREE.BufferGeometry();
  // A small teardrop, flat on XZ.
  const P = [0, 0, 0.05, 0.028, 0, 0.012, 0.02, 0, -0.03, 0, 0, -0.045, -0.02, 0, -0.03, -0.028, 0, 0.012];
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.002, 0, ...P], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(21).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('aTip', new THREE.Float32BufferAttribute(new Array(7).fill(0), 1));
  g.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 1]);
  return g;
}

export function createPetals(root, S, U, points, seed = 9) {
  const rng = mulberry32(seed);
  const CELL = 1;
  const grid = new Map();
  for (const p of points) {
    const k = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(p);
  }
  // Flowers within r of (x, z), at most `max`.
  function near(x, z, r, max = 6) {
    const out = [];
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    const n = Math.ceil(r / CELL);
    for (let i = -n; i <= n && out.length < max; i++) {
      for (let j = -n; j <= n && out.length < max; j++) {
        const list = grid.get(`${cx + i},${cz + j}`);
        if (!list) continue;
        for (const p of list) {
          if ((p.x - x) ** 2 + (p.z - z) ** 2 < r * r) out.push(p);
          if (out.length >= max) break;
        }
      }
    }
    return out;
  }

  const MAX = 96;
  const mat = patchFoliageMaterial(S.material('#ffffff'), U, { sway: 0, bend: 0, flatten: 0, ao: 1, drop: false });
  mat.side = THREE.DoubleSide;
  // No depth write: tiny depth islands make the ink outline pass draw them
  // as black specks.
  mat.depthWrite = false;
  const mesh = new THREE.InstancedMesh(petalGeometry(), mat, MAX);
  mesh.layers.set(1);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  root.add(mesh);
  const dm = new THREE.Object3D();
  const col = new THREE.Color();
  const P = [];
  for (let i = 0; i < MAX; i++) {
    P.push({ on: false });
    dm.scale.setScalar(0);
    dm.updateMatrix();
    mesh.setMatrixAt(i, dm.matrix);
    mesh.setColorAt(i, col.set('#ffffff'));
  }
  let cursor = 0;
  let cap = MAX;

  function emit(x, z, hex, power = 1, fluff = false) {
    // Ring buffer: the oldest petal is reused when all are in the air.
    let i = -1;
    for (let k = 0; k < MAX; k++) {
      const j = (cursor + k) % MAX;
      if (!P[j].on && j < cap) {
        i = j;
        break;
      }
    }
    if (i < 0) return;
    cursor = (i + 1) % MAX;
    const a = rng() * Math.PI * 2;
    const sp = (0.4 + rng() * 0.6) * power;
    Object.assign(P[i], {
      on: true, fluff, x: x + Math.cos(a) * 0.15, z: z + Math.sin(a) * 0.15, y: 0.25 + rng() * 0.2,
      vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: (fluff ? 0.5 : 1.1 + rng() * 0.9) * Math.min(1.4, power),
      rx: rng() * 6, ry: rng() * 6, rz: rng() * 6, sx: (rng() - 0.5) * 9, sy: (rng() - 0.5) * 5, sz: (rng() - 0.5) * 9,
      age: 0, life: fluff ? 4 + rng() * 2 : 2.2 + rng() * 1.2, landed: 0, ph: rng() * 10,
      s: fluff ? 1.4 + rng() * 0.5 : 2.2 + rng() * 0.8,
    });
    mesh.setColorAt(i, col.set(fluff ? '#f6f8f4' : hex));
    mesh.instanceColor.needsUpdate = true;
  }

  // A puff from the flowers around (x, z).
  function burst(x, z, r = 0.6, n = 4, power = 1) {
    const fl = near(x, z, r, 8);
    if (!fl.length) return 0;
    for (let k = 0; k < n; k++) {
      const f = fl[Math.floor(rng() * fl.length)];
      emit(f.x, f.z, f.c, power, rng() < 0.12);
    }
    return fl.length;
  }

  const last = new Map();
  function update(dt, t, movers, windX, windZ, gust) {
    // Characters brushing through flowers. A mover's index is stable within
    // a frame and almost always across frames (the hunter is added first).
    movers.forEach((m, idx) => {
      if (m.s < 0.9) return;
      const prev = last.get(idx);
      if (!prev) {
        last.set(idx, { x: m.x, z: m.z, d: 0 });
        return;
      }
      const step = Math.hypot(m.x - prev.x, m.z - prev.z);
      prev.x = m.x;
      prev.z = m.z;
      if (step > 2) return; // a teleport or a different mover in this slot
      prev.d += step;
      // A rolling or sliding hunter has a bigger radius: more petals, faster.
      const big = m.r > 1.1;
      const every = big ? 0.3 : 0.55;
      if (prev.d >= every) {
        prev.d = 0;
        burst(m.x, m.z, Math.min(0.8, m.r * 0.6), big ? 4 : 2, big ? 1.5 : 1);
      }
    });
    for (const k of last.keys()) if (k >= movers.length) last.delete(k);

    for (let i = 0; i < MAX; i++) {
      const p = P[i];
      if (!p.on) continue;
      p.age += dt;
      if (p.y > 0.03) {
        const drag = p.fluff ? 0.5 : 0.18;
        p.vx += ((windX * (0.4 + gust * 1.6)) - p.vx) * Math.min(1, dt * (p.fluff ? 1.2 : 2.2)) + Math.sin(t * 2.3 + p.ph) * dt * 0.8;
        p.vz += ((windZ * (0.4 + gust * 1.6)) - p.vz) * Math.min(1, dt * (p.fluff ? 1.2 : 2.2)) + Math.cos(t * 1.9 + p.ph) * dt * 0.8;
        p.vy -= (p.fluff ? 0.35 : 3.2) * dt;
        p.vy = Math.max(p.vy, p.fluff ? -0.12 : -drag * 2.6);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rx += p.sx * dt;
        p.ry += p.sy * dt;
        p.rz += p.sz * dt;
      } else {
        p.y = 0.03;
        p.landed += dt;
        p.rx *= Math.max(0, 1 - dt * 10);
        p.rz *= Math.max(0, 1 - dt * 10);
      }
      const fade = p.landed > 0 ? Math.max(0, 1 - p.landed / 0.9) : 1;
      if (fade <= 0 || p.age > p.life + 2) {
        p.on = false;
        dm.scale.setScalar(0);
      } else {
        dm.scale.setScalar(p.s * Math.min(1, p.age * 6) * fade);
      }
      dm.position.set(p.x, p.y, p.z);
      dm.rotation.set(p.rx, p.ry, p.rz);
      dm.updateMatrix();
      mesh.setMatrixAt(i, dm.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  function setDensity(f) {
    cap = Math.max(24, Math.round(MAX * f));
  }

  return { update, burst, near, setDensity };
}
