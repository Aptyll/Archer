import * as THREE from 'three';
import { mulberry32 } from '../rng.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patchFoliageMaterial } from './shader.js';

// Pond surfaces and the small life on them: stepped water depth, ripples
// (ambient, and wherever a character wades), sun glints and dragonflies.
// Ponds are walk-through decor; nothing here collides or blocks sight.

// Wobbly outline shared by the bank and every water step.
export function pondShape(p) {
  const N = 48;
  const shape = new THREE.Shape();
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const k = 1 + Math.sin(a * 3 + p.x) * 0.08 + Math.sin(a * 5 + p.z) * 0.05;
    const x = Math.cos(a) * p.r * k;
    const y = Math.sin(a) * p.r * k;
    i ? shape.lineTo(x, y) : shape.moveTo(x, y);
  }
  return shape;
}

// Unlit, transparent instanced material with a per-instance fade (aFade).
function fadeMaterial(hex) {
  const m = new THREE.MeshBasicMaterial({ color: hex, transparent: true, depthWrite: false, fog: false });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aFade;\nvarying float vFade;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = aFade;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFade;')
      .replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\ndiffuseColor.a *= vFade;');
  };
  return m;
}

function pool(geo, mat, n, renderOrder) {
  const m = new THREE.InstancedMesh(geo, mat, n);
  const fade = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
  geo.setAttribute('aFade', fade);
  m.layers.set(1);
  m.frustumCulled = false;
  m.renderOrder = renderOrder;
  return { mesh: m, fade };
}

export function createPondLife(root, S, U, ponds, seed = 5) {
  const rng = mulberry32(seed);
  const group = new THREE.Group();
  group.name = 'ponds';
  root.add(group);
  const dm = new THREE.Object3D();

  // ---- Banks and stepped water (toon depth: lighter at the edge) -----------
  const STEPS = [
    ['#6fb3a4', 1.08, 0.018],
    ['#4b9db0', 0.92, 0.021],
    ['#3f8fa6', 0.74, 0.023],
    ['#337d9b', 0.48, 0.025],
  ];
  // All banks and steps are merged into one vertex-colored mesh (every
  // mesh costs three draw calls: shadow, color and normal passes).
  const parts = [];
  const c = new THREE.Color();
  for (const p of ponds) {
    const base = new THREE.ShapeGeometry(pondShape(p)).rotateX(-Math.PI / 2);
    STEPS.forEach(([hex, s, y], i) => {
      const g = base.clone().scale(s, 1, s);
      // Deeper steps drift a little toward the back of the screen, so the
      // deep water is not a bullseye.
      const off = i >= 2 ? (i - 1) * 0.06 * p.r : 0;
      g.translate(p.x - off, y, p.z - off);
      c.set(hex);
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) col.set([c.r, c.g, c.b], k * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.deleteAttribute('uv');
      parts.push(g);
    });
  }
  if (parts.length) {
    const mat = S.material('#ffffff');
    mat.vertexColors = true;
    const water = new THREE.Mesh(mergeGeometries(parts), mat);
    water.receiveShadow = true;
    water.layers.set(1);
    group.add(water);
  }
  // Distance from (x, z) to pond p's edge, inward positive.
  const inside = (p, x, z) => p.r * 0.9 - Math.hypot(x - p.x, z - p.z);

  // ---- Ripples ----------------------------------------------------------------
  const ringGeo = new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2);
  const MAXR = 16;
  const rip = pool(ringGeo, fadeMaterial('#d9f3f6'), MAXR, 2);
  group.add(rip.mesh);
  const R = Array.from({ length: MAXR }, () => ({ on: false, x: 0, z: 0, age: 0, life: 1, max: 1, a: 0.6 }));
  function ripple(x, z, max, a = 0.6, life = 1.5) {
    const r = R.find((q) => !q.on);
    if (!r) return;
    Object.assign(r, { on: true, x, z, age: 0, life, max, a });
  }

  // ---- Sun glints -------------------------------------------------------------
  const glintGeo = new THREE.BufferGeometry();
  glintGeo.setAttribute('position', new THREE.Float32BufferAttribute([-0.13, 0, 0, 0, 0, -0.025, 0.13, 0, 0, 0, 0, 0.025], 3));
  glintGeo.setIndex([0, 1, 2, 0, 2, 3]);
  const PER = 5;
  const glint = pool(glintGeo, fadeMaterial('#f2fcff'), ponds.length * PER, 2);
  group.add(glint.mesh);
  const G = [];
  for (const p of ponds) for (let i = 0; i < PER; i++) G.push({ p, x: p.x, z: p.z, age: 9, life: 1 });

  // ---- Dragonflies ------------------------------------------------------------
  const DPER = 2;
  const nD = ponds.length * DPER;
  const bodyGeo = new THREE.BoxGeometry(0.035, 0.03, 0.24).translate(0, 0, -0.03);
  const bodyMat = patchFoliageMaterial(S.material('#2fc4d0'), U, { sway: 0, bend: 0, flatten: 0, ao: 1, drop: false });
  const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, Math.max(1, nD));
  const wingGeo = new THREE.BufferGeometry();
  wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.012, 0.17, 0, 0.02, 0.18, 0, -0.008, 0, 0, -0.012], 3));
  wingGeo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  wingGeo.setIndex([0, 1, 2, 0, 2, 3]);
  const wingMat = new THREE.MeshBasicMaterial({ color: '#eaf7ff', transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false, fog: false });
  const wings = new THREE.InstancedMesh(wingGeo, wingMat, Math.max(1, nD * 4));
  for (const m of [bodies, wings]) {
    m.layers.set(1);
    m.frustumCulled = false;
    m.renderOrder = 3;
    group.add(m);
  }
  const D = [];
  for (const p of ponds) {
    for (let i = 0; i < DPER; i++) {
      D.push({ p, x: p.x, z: p.z, y: 0.55, tx: p.x, tz: p.z, ty: 0.55, hover: rng() * 2, yaw: rng() * 6, ph: rng() * 10 });
    }
  }
  let dCount = nD;

  const shift = new THREE.Matrix4();
  let ambT = 0;
  const wadeT = new Map();

  function pickSpot(p, k = 0.75) {
    const a = rng() * Math.PI * 2;
    const d = Math.sqrt(rng()) * p.r * k;
    return [p.x + Math.cos(a) * d, p.z + Math.sin(a) * d];
  }

  function update(dt, t, movers) {
    if (!ponds.length) return;
    // Ambient ripples: a bug touching the water now and then.
    ambT -= dt;
    if (ambT <= 0) {
      const p = ponds[Math.floor(rng() * ponds.length)];
      const [x, z] = pickSpot(p, 0.7);
      ripple(x, z, Math.min(0.55, inside(p, x, z)), 0.45, 1.6);
      ambT = 0.9 + rng() * 1.6;
    }
    // Wading: characters (strength 0.9+) in the water leave rings.
    movers.forEach((m, i) => {
      if (m.s < 0.9) return;
      for (const p of ponds) {
        const room = inside(p, m.x, m.z);
        if (room < 0.05) continue;
        const last = wadeT.get(i) || 0;
        if (t - last > 0.22) {
          wadeT.set(i, t);
          ripple(m.x, m.z, Math.min(1.1, room + 0.35), 0.7, 1.2);
        }
      }
    });
    for (let i = 0; i < MAXR; i++) {
      const r = R[i];
      let s = 0;
      let f = 0;
      if (r.on) {
        r.age += dt;
        const k = r.age / r.life;
        if (k >= 1) r.on = false;
        else {
          s = 0.06 + (r.max - 0.06) * (1 - (1 - k) ** 2);
          f = r.a * (1 - k) ** 1.4;
        }
      }
      dm.position.set(r.x, 0.03, r.z);
      dm.rotation.set(0, 0, 0);
      dm.scale.set(s, 1, s);
      dm.updateMatrix();
      rip.mesh.setMatrixAt(i, dm.matrix);
      rip.fade.setX(i, f);
    }
    rip.mesh.instanceMatrix.needsUpdate = true;
    rip.fade.needsUpdate = true;

    // Glints twinkle in and out at random spots, all lying along the light.
    G.forEach((g, i) => {
      g.age += dt;
      if (g.age > g.life) {
        [g.x, g.z] = pickSpot(g.p, 0.8);
        g.age = -rng() * 1.5;
        g.life = 0.8 + rng() * 0.9;
      }
      const k = g.age > 0 ? Math.sin((g.age / g.life) * Math.PI) : 0;
      dm.position.set(g.x, 0.032, g.z);
      dm.rotation.set(0, -0.6, 0);
      dm.scale.setScalar(0.6 + k * 0.6);
      dm.updateMatrix();
      glint.mesh.setMatrixAt(i, dm.matrix);
      glint.fade.setX(i, k * 0.85);
    });
    glint.mesh.instanceMatrix.needsUpdate = true;
    glint.fade.needsUpdate = true;

    // Dragonflies: hover, then dart to a new spot; flee anyone close.
    for (let i = 0; i < nD; i++) {
      const d = D[i];
      const on = i < dCount;
      d.hover -= dt;
      let scared = false;
      for (const m of movers) {
        if (m.s < 0.9) continue;
        if (Math.hypot(d.x - m.x, d.z - m.z) < 2.0) scared = true;
      }
      if (d.hover <= 0 || (scared && d.hover > 0.3)) {
        [d.tx, d.tz] = pickSpot(d.p, 1.05);
        d.ty = 0.4 + rng() * 0.35 + (scared ? 0.6 : 0);
        d.hover = scared ? 0.3 : 0.7 + rng() * 2.2;
      }
      const dx = d.tx - d.x;
      const dz = d.tz - d.z;
      const dist = Math.hypot(dx, dz);
      const step = Math.min(dist, dt * (scared ? 6 : 3.6));
      if (dist > 0.02) {
        d.x += (dx / dist) * step;
        d.z += (dz / dist) * step;
        const want = Math.atan2(dx, dz);
        let dy = want - d.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        d.yaw += dy * Math.min(1, dt * 12);
      }
      d.y += (d.ty + Math.sin(t * 3 + d.ph) * 0.04 - d.y) * Math.min(1, dt * 4);
      const vis = on ? 1.6 : 0;
      dm.position.set(d.x, d.y, d.z);
      dm.rotation.set(0, d.yaw, 0);
      dm.scale.setScalar(vis);
      dm.updateMatrix();
      bodies.setMatrixAt(i, dm.matrix);
      const flap = Math.sin(t * 60 + d.ph) * 0.35;
      [[0.03, 1], [0.03, -1], [-0.03, 1], [-0.03, -1]].forEach(([oz, side], w) => {
        dm.position.set(d.x, d.y + 0.015 * vis, d.z);
        dm.rotation.order = 'YZX';
        dm.rotation.set(0, d.yaw, side * (flap + (oz < 0 ? 0.15 : 0)));
        dm.scale.set(side * vis * (oz < 0 ? 0.9 : 1), vis, vis);
        dm.updateMatrix();
        // Shift fore and hind pairs along the body.
        dm.matrix.multiply(shift.makeTranslation(0, 0, oz));
        wings.setMatrixAt(i * 4 + w, dm.matrix);
        dm.rotation.order = 'XYZ';
      });
    }
    bodies.instanceMatrix.needsUpdate = true;
    wings.instanceMatrix.needsUpdate = true;
  }

  function setDensity(f) {
    dCount = Math.max(ponds.length ? 1 : 0, Math.round(nD * f));
  }

  return { group, update, setDensity };
}
