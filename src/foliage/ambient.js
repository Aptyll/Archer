import * as THREE from 'three';
import { leafGeometry, wingGeometry } from './geometry.js';
import { patchFoliageMaterial } from './shader.js';
import { QUALITY } from '../quality.js';

function softDot() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Drifting leaves, leaves kicked up by a roll, pollen motes and butterflies.
// All CPU-animated but small in count; every system respects the density level.
export function createAmbient(scene, S, field, FP, U, rng, flowerSpots, flowerPts = []) {
  const R = field.R;
  const group = new THREE.Group();
  scene.add(group);
  const dm = new THREE.Object3D();
  const col = new THREE.Color();
  const leafMat = patchFoliageMaterial(S.material('#ffffff'), U, { sway: 0, bend: 0, flatten: 0, ao: 1, drop: false });
  leafMat.side = THREE.DoubleSide;

  // ---- Falling and kicked leaves (one pool) --------------------------------
  const MAXL = 90;
  const leaves = new THREE.InstancedMesh(leafGeometry(), leafMat, MAXL);
  leaves.layers.set(1);
  leaves.frustumCulled = false;
  leaves.renderOrder = 3;
  group.add(leaves);
  const L = [];
  const palette = [...FP.driftLeaf, ...FP.litterLeaf];
  for (let i = 0; i < MAXL; i++) {
    L.push({ active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, sx: 0, sy: 0, sz: 0, age: 0, life: 0, kicked: false, landed: 0 });
    leaves.setColorAt(i, col.set(palette[i % palette.length]));
    dm.scale.setScalar(0);
    dm.updateMatrix();
    leaves.setMatrixAt(i, dm.matrix);
  }
  let fallCap = 26;
  let spawnT = 0;
  const free = () => L.find((l) => !l.active);

  function spawnFalling(gust) {
    const l = free();
    if (!l) return;
    const a = rng() * Math.PI * 2;
    const r = R * 0.75 + rng() * (R * 0.45);
    Object.assign(l, {
      active: true, kicked: false, x: Math.cos(a) * r, z: Math.sin(a) * r, y: 2.6 + rng() * 1.6,
      vx: 0, vy: -0.45 - rng() * 0.25, vz: 0, rx: rng() * 6, ry: rng() * 6, rz: rng() * 6,
      sx: (rng() - 0.5) * 3, sy: (rng() - 0.5) * 2, sz: (rng() - 0.5) * 3, age: 0, life: 12, landed: 0, ph: rng() * 10, gust,
      s: 1.1 + rng() * 0.6,
    });
  }

  function kick(x, z, dx, dz, n) {
    for (let i = 0; i < n; i++) {
      const l = free();
      if (!l) return;
      const side = (rng() - 0.5) * 2;
      Object.assign(l, {
        active: true, kicked: true, x: x + (rng() - 0.5) * 0.4, z: z + (rng() - 0.5) * 0.4, y: 0.08,
        vx: -dx * (0.8 + rng()) + -dz * side * 1.4, vy: 2.2 + rng() * 1.8, vz: -dz * (0.8 + rng()) + dx * side * 1.4,
        rx: rng() * 6, ry: rng() * 6, rz: rng() * 6, sx: (rng() - 0.5) * 14, sy: (rng() - 0.5) * 8, sz: (rng() - 0.5) * 14,
        age: 0, life: 3.2, landed: 0, ph: rng() * 10, s: 1 + rng() * 0.5,
      });
    }
  }

  // ---- Pollen motes ----------------------------------------------------------
  const MAXP = 160;
  const pPos = new Float32Array(MAXP * 3);
  const pData = [];
  for (let i = 0; i < MAXP; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * (R + 3);
    pData.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, y: 0.3 + rng() * 2.4, ph: rng() * 20, sp: 0.15 + rng() * 0.3 });
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const pollen = new THREE.Points(
    pGeo,
    new THREE.PointsMaterial({
      size: 7 * QUALITY.dpr(innerWidth, innerHeight), sizeAttenuation: false, map: softDot(), color: FP.pollen,
      transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    })
  );
  pollen.frustumCulled = false;
  pollen.layers.set(1);
  pollen.renderOrder = 5;
  group.add(pollen);

  // ---- Butterflies -------------------------------------------------------------
  const MAXB = 8;
  const wingMat = patchFoliageMaterial(S.material('#ffffff'), U, { sway: 0, bend: 0, flatten: 0, ao: 1, drop: false });
  wingMat.side = THREE.DoubleSide;
  const wings = new THREE.InstancedMesh(wingGeometry(), wingMat, MAXB * 2);
  wings.layers.set(1);
  wings.frustumCulled = false;
  wings.renderOrder = 3;
  group.add(wings);
  // Prefer flower clumps near the edge so the fighting space stays calm.
  const homes = flowerSpots.filter((f) => f.r > field.playR * 0.6);
  const B = [];
  for (let i = 0; i < MAXB; i++) {
    const h = homes.length ? homes[Math.floor(rng() * homes.length)] : { x: 0, z: R * 0.8 };
    B.push({ home: h, x: h.x, z: h.z, y: 0.6, vx: 0, vz: 0, ph: rng() * 10, yaw: 0, wander: rng() * 6, rest: 0 });
    const c = FP.butterfly[i % FP.butterfly.length];
    wings.setColorAt(i * 2, col.set(c));
    wings.setColorAt(i * 2 + 1, col.set(c));
  }
  let bCount = 6;

  const flee = [];
  function setDensity(f) {
    fallCap = Math.round(26 * f);
    pollen.geometry.setDrawRange(0, Math.round(MAXP * f));
    bCount = Math.max(2, Math.round(MAXB * f * 0.8));
    wings.count = bCount * 2;
  }

  function update(dt, t, movers, windX, windZ, gust) {
    // Leaves.
    spawnT -= dt * (1 + gust * 4);
    const active = L.reduce((n, l) => n + (l.active && !l.kicked ? 1 : 0), 0);
    if (spawnT <= 0 && active < fallCap * (1 + gust)) {
      spawnFalling(gust);
      spawnT = 0.35 + rng() * 0.5;
    }
    for (let i = 0; i < MAXL; i++) {
      const l = L[i];
      if (!l.active) continue;
      l.age += dt;
      if (l.y > 0.02) {
        if (l.kicked) {
          l.vy -= 7.5 * dt;
          l.vx *= Math.pow(0.25, dt);
          l.vz *= Math.pow(0.25, dt);
          if (l.vy < -1.2) l.vy = -1.2;
        } else {
          const sw = Math.sin(t * 1.7 + l.ph);
          l.vx = windX * (0.5 + gust * 2.2) + sw * 0.55;
          l.vz = windZ * (0.5 + gust * 2.2) + Math.cos(t * 1.3 + l.ph) * 0.4;
        }
        l.x += l.vx * dt;
        l.y += l.vy * dt;
        l.z += l.vz * dt;
        l.rx += l.sx * dt;
        l.ry += l.sy * dt;
        l.rz += l.sz * dt;
      } else {
        // Landed: settle flat and fade out.
        l.y = 0.03;
        l.landed += dt;
        l.rx += (0 - l.rx) * Math.min(1, dt * 10);
        l.rz += (0 - l.rz) * Math.min(1, dt * 10);
      }
      const fade = l.landed > 0 ? Math.max(0, 1 - l.landed / (l.kicked ? 1.2 : 2.5)) : 1;
      if (fade <= 0 || l.age > l.life + 3) {
        l.active = false;
        dm.scale.setScalar(0);
      } else {
        dm.scale.setScalar(l.s * Math.min(1, l.age * 4) * fade);
      }
      dm.position.set(l.x, l.y, l.z);
      dm.rotation.set(l.rx, l.ry, l.rz);
      dm.updateMatrix();
      leaves.setMatrixAt(i, dm.matrix);
    }
    leaves.instanceMatrix.needsUpdate = true;

    // Pollen.
    const np = pollen.geometry.drawRange.count === Infinity ? MAXP : pollen.geometry.drawRange.count;
    for (let i = 0; i < np; i++) {
      const d = pData[i];
      d.x += (windX * (0.25 + gust) + Math.sin(t * d.sp + d.ph) * 0.12) * dt;
      d.z += (windZ * (0.25 + gust) + Math.cos(t * d.sp * 0.8 + d.ph) * 0.12) * dt;
      if (d.x * d.x + d.z * d.z > (R + 3) ** 2) {
        d.x *= -0.95;
        d.z *= -0.95;
      }
      pPos[i * 3] = d.x;
      pPos[i * 3 + 1] = d.y + Math.sin(t * 0.7 + d.ph) * 0.25;
      pPos[i * 3 + 2] = d.z;
    }
    pGeo.attributes.position.needsUpdate = true;

    // Butterflies: wander around a flower clump, scatter from anything moving.
    for (let i = 0; i < bCount; i++) {
      const b = B[i];
      // Anyone close (a character or creature) scares a butterfly off.
      let near = 99;
      for (const m of movers) near = Math.min(near, Math.hypot(b.x - m.x, b.z - m.z));
      if (b.perch) {
        b.rest -= dt;
        if (b.rest <= 0 || near < 2.4) {
          b.perch = null;
        } else {
          // Resting on a bloom: wings open and close slowly.
          const open = 0.15 + (0.5 + 0.5 * Math.sin(t * 1.4 + b.ph)) * 1.1;
          for (const side of [1, -1]) {
            dm.position.set(b.perch.x, 0.3, b.perch.z);
            dm.rotation.order = 'YZX';
            dm.rotation.set(0, b.yaw, side * (1.35 - open));
            dm.scale.set(side * 1.15, 1, 1.15);
            dm.updateMatrix();
            wings.setMatrixAt(i * 2 + (side > 0 ? 0 : 1), dm.matrix);
          }
          dm.rotation.order = 'XYZ';
          continue;
        }
      }
      // Now and then, settle on a flower near home.
      if (!b.goal && near > 3 && flowerPts.length && rng() < dt * 0.12) {
        const f = flowerPts[Math.floor(rng() * flowerPts.length)];
        if (Math.hypot(f.x - b.home.x, f.z - b.home.z) < 4) b.goal = f;
      }
      if (b.goal) {
        const dx = b.goal.x - b.x;
        const dz = b.goal.z - b.z;
        const d = Math.hypot(dx, dz);
        if (near < 2.4) b.goal = null;
        else if (d < 0.12) {
          b.perch = b.goal;
          b.goal = null;
          b.rest = 3 + rng() * 5;
          b.y = 0.3;
          b.x = b.perch.x;
          b.z = b.perch.z;
          b.vx = b.vz = 0;
          continue;
        } else {
          b.vx += (dx / d) * 3 * dt - b.vx * dt;
          b.vz += (dz / d) * 3 * dt - b.vz * dt;
        }
      }
      b.wander += (rng() - 0.5) * dt * 4;
      const g = b.goal ? 0.2 : 1;
      let ax = (Math.cos(b.wander) * 1.4 + (b.home.x - b.x) * 0.6) * g;
      let az = (Math.sin(b.wander) * 1.4 + (b.home.z - b.z) * 0.6) * g;
      let scare = 0;
      for (const m of movers) {
        const dx = b.x - m.x;
        const dz = b.z - m.z;
        const d = Math.hypot(dx, dz);
        if (d < 2.4 && d > 0.01) {
          const k = (1 - d / 2.4) * 9;
          ax += (dx / d) * k;
          az += (dz / d) * k;
          scare = Math.max(scare, 1 - d / 2.4);
        }
      }
      b.vx += ax * dt;
      b.vz += az * dt;
      const sp = Math.hypot(b.vx, b.vz);
      const max = 1.1 + scare * 2.5;
      if (sp > max) {
        b.vx *= max / sp;
        b.vz *= max / sp;
      }
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      const ty = b.goal ? 0.3 + Math.min(0.4, Math.hypot(b.goal.x - b.x, b.goal.z - b.z) * 0.3) : 0.55 + Math.sin(t * 1.3 + b.ph) * 0.25 + scare * 0.9;
      b.y += (ty - b.y) * Math.min(1, dt * 3);
      if (sp > 0.05) b.yaw = Math.atan2(b.vx, b.vz);
      const flap = Math.sin(t * (16 + scare * 10) + b.ph) * 1.05;
      for (const side of [1, -1]) {
        dm.position.set(b.x, b.y + Math.abs(flap) * 0.03, b.z);
        dm.rotation.set(0, b.yaw, 0);
        dm.rotation.order = 'YZX';
        dm.rotation.z = side * flap;
        dm.scale.set(side * 1.15, 1, 1.15);
        dm.updateMatrix();
        wings.setMatrixAt(i * 2 + (side > 0 ? 0 : 1), dm.matrix);
      }
    }
    dm.rotation.order = 'XYZ';
    wings.instanceMatrix.needsUpdate = true;
  }

  return { group, update, kick, setDensity };
}
