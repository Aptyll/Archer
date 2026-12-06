import * as THREE from 'three';
import { mergeVertices, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash3 } from '../rng.js';

// Mossy boulders: a few big planes, a flat base, and moss painted on the faces
// that look at the sky. Appeal from shape and two clean values, not detail.
const ROCK = ['#8f98ad', '#7e879e', '#a4acbf'];
const MOSS = ['#5aa86c', '#4f9c66'];

function boulder(seed, { squash = 0.82, rough = 0.2, moss = 0.35 } = {}) {
  let g = new THREE.IcosahedronGeometry(1, 1);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const h = hash3(x + seed, y - seed * 0.7, z + seed * 1.3);
    const k = 1 + (h[0] - 0.5) * rough * 2;
    let ny = y * k * squash;
    if (ny < -0.15) ny = -0.15 + (ny + 0.15) * 0.15; // flatten the base
    p.setXYZ(i, x * k, ny, z * k * (0.9 + h[1] * 0.2));
  }
  g = g.toNonIndexed();
  g.computeVertexNormals(); // non-indexed: one flat normal per face
  const n = g.attributes.normal;
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let f = 0; f < pos.count; f += 3) {
    const ny = n.getY(f);
    const cx = (pos.getX(f) + pos.getX(f + 1) + pos.getX(f + 2)) / 3;
    const cz = (pos.getZ(f) + pos.getZ(f + 1) + pos.getZ(f + 2)) / 3;
    const h = hash3(cx * 3 + seed, ny * 5, cz * 3 - seed);
    const isMoss = ny > 0.9 - moss * 0.3 + (h[0] - 0.5) * 0.18;
    c.set(isMoss ? MOSS[h[1] < 0.6 ? 0 : 1] : ROCK[Math.floor(h[2] * ROCK.length)]);
    for (let v = 0; v < 3; v++) col.set([c.r, c.g, c.b], (f + v) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // Lift so the flattened base sits just below the ground.
  g.translate(0, 0.12, 0);
  return g;
}

// One rock prop: the main boulder plus a couple of small stones at its foot.
export function rockGeometry(s, rotY, seed) {
  const parts = [];
  const main = boulder(seed);
  main.scale(s * 1.2, s, s * 1.05);
  main.rotateY(rotY);
  parts.push(main);
  const h = hash3(seed, seed * 2, seed * 3);
  const nSmall = 1 + Math.floor(h[0] * 2.99);
  for (let i = 0; i < nSmall; i++) {
    const hh = hash3(seed + i * 7.1, i, seed);
    const a = rotY + 0.8 + i * 2.1 + hh[0];
    const r = s * (0.18 + hh[1] * 0.14);
    const d = s * 1.3 + r * 0.8;
    const st = boulder(seed + i * 13.7, { squash: 0.7, rough: 0.18, moss: 0.15 });
    st.scale(r, r, r);
    st.rotateY(hh[2] * 6);
    st.translate(Math.cos(a) * d, 0, Math.sin(a) * d);
    parts.push(st);
  }
  return mergeGeometries(parts);
}
