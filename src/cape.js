import * as THREE from 'three';
import { CAPE, cutLength, capeTexture, darken } from './ranger-parts.js';

// The cape is a small cloth: a grid of points pinned along the shoulders and
// simulated in world space (position based dynamics), so it trails, swings and
// settles from the ranger's real motion instead of playing a canned wave.

const GRAVITY = -9;
const STEP = 1 / 120;
const MAX_V = 30;
const _m = new THREE.Matrix4();
const _inv = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _a = new THREE.Vector3();

// Body half-width by height (body space): legs, tunic skirt, torso and arms, shoulders.
const RADII = [[0, 0.22], [0.28, 0.28], [0.42, 0.36], [0.6, 0.31], [0.9, 0.33], [1.0, 0.29], [1.25, 0.22]];
function bodyRadius(y) {
  if (y <= RADII[0][0]) return RADII[0][1];
  for (let i = 1; i < RADII.length; i++) {
    if (y <= RADII[i][0]) {
      const [y0, r0] = RADII[i - 1];
      const [y1, r1] = RADII[i];
      return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
    }
  }
  return RADII[RADII.length - 1][1];
}

export function createCape(S, mat, look) {
  const { cols, rows, length, topW, botW } = CAPE;
  const n = cols * rows;
  const idx = (c, r) => r * cols + c;

  // Rest pose in body space: pinned across the upper back, falling and flaring.
  const rest = new Float32Array(n * 3);
  const uvs = new Float32Array(n * 2);
  for (let c = 0; c < cols; c++) {
    const u = c / (cols - 1);
    const m = Math.abs(u * 2 - 1);
    const len = length * cutLength(look.cut, u);
    for (let r = 0; r < rows; r++) {
      const v = r / (rows - 1);
      // Draped around the back like a cloak: an arc that opens toward the hem.
      const rad = 0.25 + 0.2 * Math.pow(v, 0.8);
      const w = topW + (botW - topW) * Math.pow(v, 0.8);
      const ang = ((u - 0.5) * w) / rad;
      const i = idx(c, r) * 3;
      rest[i] = Math.sin(ang) * rad;
      rest[i + 1] = 1.12 - v * len - (1 - v) * m * m * 0.04;
      rest[i + 2] = -Math.cos(ang) * rad - v * 0.05;
      uvs[idx(c, r) * 2] = u;
      uvs[idx(c, r) * 2 + 1] = 1 - (v * len) / length;
    }
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  const index = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = idx(c, r);
      const b = idx(c + 1, r);
      const d = idx(c, r + 1);
      const e = idx(c + 1, r + 1);
      index.push(a, b, d, b, e, d); // front faces look backward (-Z), away from the body
    }
  }
  geo.setIndex(index);
  posAttr.array.set(rest);
  geo.computeVertexNormals();

  const tex = capeTexture(look);
  tex.flipY = true;
  const outer = new THREE.Mesh(geo, mat(look.cloak, { map: tex, side: THREE.FrontSide }));
  const lining = new THREE.Mesh(geo, mat(darken(look.cloak, 0.38), { side: THREE.BackSide, rim: 0 }));
  const group = new THREE.Group();
  group.add(outer, lining);
  for (const m of [outer, lining]) {
    m.frustumCulled = false;
    m.castShadow = true;
    m.receiveShadow = true;
  }

  // Constraints: structural, shear and bend, with rest lengths from the rest pose.
  const cons = [];
  const link = (i, j, k) => {
    const dx = rest[i * 3] - rest[j * 3];
    const dy = rest[i * 3 + 1] - rest[j * 3 + 1];
    const dz = rest[i * 3 + 2] - rest[j * 3 + 2];
    cons.push(i, j, Math.hypot(dx, dy, dz), k);
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (r + 1 < rows) link(idx(c, r), idx(c, r + 1), 1);
      if (c + 1 < cols) link(idx(c, r), idx(c + 1, r), 0.9);
      if (r + 1 < rows && c + 1 < cols) {
        link(idx(c, r), idx(c + 1, r + 1), 0.35);
        link(idx(c + 1, r), idx(c, r + 1), 0.35);
      }
      if (r + 2 < rows) link(idx(c, r), idx(c, r + 2), 0.25);
      if (c + 2 < cols) link(idx(c, r), idx(c + 2, r), 0.2);
    }
  }

  const p = new Float32Array(n * 3); // world positions
  const q = new Float32Array(n * 3); // previous positions (for velocity)
  const vel = new Float32Array(n * 3);
  const anchorPrev = new Float32Array(cols * 3);
  const anchorNow = new Float32Array(cols * 3);
  let ready = false;
  let time = 0;
  let acc = 0;

  function snap(body) {
    body.updateWorldMatrix(true, false);
    for (let i = 0; i < n; i++) {
      _v.fromArray(rest, i * 3).applyMatrix4(body.matrixWorld);
      _v.toArray(p, i * 3);
    }
    vel.fill(0);
    for (let c = 0; c < cols; c++) for (let k = 0; k < 3; k++) anchorPrev[c * 3 + k] = p[c * 3 + k];
    ready = true;
  }

  // dt: seconds. body: the group the cape is pinned to. root: the mesh's parent.
  // gust: 0..1 extra flutter (running, rolling). air: optional world-space air
  // velocity (used to show a running cape while the ranger stands on a turntable).
  // A one-off toss of the cloth (roll ready): up and back from the body.
  let flickPending = 0;
  const flick = (strength = 1) => (flickPending = Math.max(flickPending, strength));

  function update(dt, body, root, gust = 0, air = null) {
    body.updateWorldMatrix(true, false);
    for (let c = 0; c < cols; c++) {
      _v.fromArray(rest, c * 3).applyMatrix4(body.matrixWorld);
      _v.toArray(anchorNow, c * 3);
    }
    if (ready) {
      const jump = Math.hypot(anchorNow[0] - anchorPrev[0], anchorNow[1] - anchorPrev[1], anchorNow[2] - anchorPrev[2]);
      if (jump > 2.5) ready = false; // teleported (restart, staging)
    }
    if (!ready) snap(body);

    // Fixed steps from an accumulator: stable at any frame time, hit stop included.
    acc = Math.min(acc + dt, STEP * 4);
    const steps = Math.floor(acc / STEP);
    if (steps > 0) {
      acc -= steps * STEP;
      const h = STEP;
      _inv.copy(body.matrixWorld).invert();
      if (flickPending > 0 && ready) {
        const e = body.matrixWorld.elements;
        const fl = Math.hypot(e[8], e[10]) || 1;
        const bx = (-e[8] / fl) * 1.6 * flickPending;
        const bz = (-e[10] / fl) * 1.6 * flickPending;
        for (let i = cols; i < n; i++) {
          const fall = ((i / cols) | 0) / (rows - 1);
          vel[i * 3] += bx * fall;
          vel[i * 3 + 1] += 2.4 * flickPending * fall;
          vel[i * 3 + 2] += bz * fall;
        }
        flickPending = 0;
      }
      for (let s = 1; s <= steps; s++) {
        time += h;
        const k = s / steps;
        const drag = Math.exp(-2.6 * h);
        for (let i = cols; i < n; i++) {
          const i3 = i * 3;
          const row = (i / cols) | 0;
          const fall = row / (rows - 1);
          // A light, shifting breeze keeps the cloth alive when the ranger is still.
          const wx = Math.sin(time * 1.7 + p[i3 + 2] * 2.1 + p[i3 + 1] * 3) * (0.5 + gust * 3.2);
          const wz = Math.cos(time * 2.3 + p[i3] * 2.4 + p[i3 + 1] * 2.2) * (0.5 + gust * 3.2);
          const ax = air ? air.x : 0;
          const az = air ? air.z : 0;
          vel[i3] = ax + (vel[i3] - ax + wx * fall * h) * drag;
          vel[i3 + 1] = (vel[i3 + 1] + GRAVITY * h) * drag;
          vel[i3 + 2] = az + (vel[i3 + 2] - az + wz * fall * h) * drag;
          q[i3] = p[i3];
          q[i3 + 1] = p[i3 + 1];
          q[i3 + 2] = p[i3 + 2];
          p[i3] += vel[i3] * h;
          p[i3 + 1] += vel[i3 + 1] * h;
          p[i3 + 2] += vel[i3 + 2] * h;
        }
        // Pinned row follows the shoulders, interpolated across the substeps.
        for (let i = 0; i < cols * 3; i++) p[i] = anchorPrev[i] + (anchorNow[i] - anchorPrev[i]) * k;

        for (let it = 0; it < 4; it++) {
          for (let ci = 0; ci < cons.length; ci += 4) {
            const i = cons[ci];
            const j = cons[ci + 1];
            const i3 = i * 3;
            const j3 = j * 3;
            const dx = p[j3] - p[i3];
            const dy = p[j3 + 1] - p[i3 + 1];
            const dz = p[j3 + 2] - p[i3 + 2];
            const d = Math.hypot(dx, dy, dz) || 1e-6;
            const diff = ((d - cons[ci + 2]) / d) * cons[ci + 3];
            const wi = i < cols ? 0 : j < cols ? 1 : 0.5;
            const wj = j < cols ? 0 : i < cols ? 1 : 0.5;
            p[i3] += dx * diff * wi;
            p[i3 + 1] += dy * diff * wi;
            p[i3 + 2] += dz * diff * wi;
            p[j3] -= dx * diff * wj;
            p[j3 + 1] -= dy * diff * wj;
            p[j3 + 2] -= dz * diff * wj;
          }
          // Keep the cloth outside the body (an ellipse that changes with height)
          // and off the ground.
          for (let i = cols; i < n; i++) {
            const i3 = i * 3;
            _v.fromArray(p, i3).applyMatrix4(_inv);
            const a = bodyRadius(_v.y);
            const b = a * 0.9;
            const e = (_v.x * _v.x) / (a * a) + (_v.z * _v.z) / (b * b);
            if (e < 1) {
              const sc = 1 / Math.sqrt(Math.max(e, 1e-4));
              _v.x *= sc;
              _v.z *= sc;
              _v.applyMatrix4(body.matrixWorld).toArray(p, i3);
            }
            if (p[i3 + 1] < 0.03) p[i3 + 1] = 0.03;
          }
        }
        for (let i = cols * 3; i < n * 3; i++) vel[i] = Math.max(-MAX_V, Math.min(MAX_V, (p[i] - q[i]) / h));
      }
      anchorPrev.set(anchorNow);
    }

    // Write the cloth into the mesh in the root's local space.
    root.updateWorldMatrix(true, false);
    _m.copy(root.matrixWorld).invert();
    const out = posAttr.array;
    for (let i = 0; i < n; i++) {
      _a.fromArray(p, i * 3).applyMatrix4(_m);
      _a.toArray(out, i * 3);
    }
    posAttr.needsUpdate = true;
    geo.computeVertexNormals();
  }

  return { group, update, flick, reset: () => (ready = false) };
}
