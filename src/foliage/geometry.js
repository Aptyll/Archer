import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Procedural plant geometry. Every geometry carries an `aTip` attribute
// (0 at the root, 1 at the tip) that drives sway weight and root shading.

class Builder {
  constructor() {
    this.p = [];
    this.n = [];
    this.t = [];
    this.c = [];
    this.i = [];
  }
  v(x, y, z, tip, nx = 0, ny = 1, nz = 0, col = null) {
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.t.push(tip);
    const c = col || [1, 1, 1];
    this.c.push(c[0], c[1], c[2]);
    return this.p.length / 3 - 1;
  }
  tri(a, b, c) {
    this.i.push(a, b, c);
  }
  build(withColor = false) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aTip', new THREE.Float32BufferAttribute(this.t, 1));
    if (withColor) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

const rgb = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

// One tapered, curved blade from (ox, oz) leaning along angle `a`.
function blade(B, rng, { ox, oz, a, h, w, lean, maxH, segs = 3, col = null }) {
  const dx = Math.cos(a);
  const dz = Math.sin(a);
  const px = -dz;
  const pz = dx;
  let prevL = -1;
  let prevR = -1;
  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    const y = h * t;
    const off = lean * t * t;
    const cx = ox + dx * off;
    const cz = oz + dz * off;
    const tip = y / maxH;
    if (s === segs) {
      const top = B.v(cx, y, cz, tip, 0, 1, 0, col);
      B.tri(prevL, prevR, top);
      break;
    }
    const ww = w * (1 - t * 0.85) * 0.5;
    const l = B.v(cx - px * ww, y, cz - pz * ww, tip, 0, 1, 0, col);
    const r = B.v(cx + px * ww, y, cz + pz * ww, tip, 0, 1, 0, col);
    if (prevL >= 0) {
      B.tri(prevL, prevR, r);
      B.tri(prevL, r, l);
    }
    prevL = l;
    prevR = r;
  }
}

export function tuftGeometry(rng, { blades = 6, hMin = 0.55, hMax = 1, width = 0.09, spread = 0.12, lean = 0.18, segs = 3 } = {}) {
  const B = new Builder();
  for (let i = 0; i < blades; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * spread;
    const h = hMin + rng() * (hMax - hMin);
    blade(B, rng, { ox: Math.cos(a) * r, oz: Math.sin(a) * r, a: a + (rng() - 0.5) * 0.8, h, w: width * (0.8 + rng() * 0.4), lean: lean * (0.5 + rng()), maxH: hMax, segs });
  }
  return B.build();
}

// Fern: fronds that arch out and down, with zigzag leaflet edges.
export function fernGeometry(rng, { fronds = 7, length = 1, height = 0.55, width = 0.22 } = {}) {
  const B = new Builder();
  const segs = 7;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + (rng() - 0.5) * 0.5;
    const L = length * (0.75 + rng() * 0.35);
    const H = height * (0.8 + rng() * 0.4);
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const px = -dz;
    const pz = dx;
    let pl = -1;
    let pc = -1;
    let pr = -1;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const rr = L * t;
      const y = H * Math.sin(Math.PI * Math.min(1, t * 0.95)) * (1 - t * 0.35) + H * 0.15 * t * (1 - t);
      const cx = dx * rr;
      const cz = dz * rr;
      const zig = s % 2 ? 1 : 0.45;
      const ww = width * Math.sin(Math.PI * Math.min(t * 1.1, 1)) * zig * 0.5 + 0.004;
      const tip = Math.min(1, t * 1.1);
      const c = B.v(cx, y + ww * 0.25, cz, tip);
      const l = B.v(cx - px * ww, y, cz - pz * ww, tip);
      const r = B.v(cx + px * ww, y, cz + pz * ww, tip);
      if (pc >= 0) {
        B.tri(pl, pc, c);
        B.tri(pl, c, l);
        B.tri(pc, pr, r);
        B.tri(pc, r, c);
      }
      pl = l;
      pc = c;
      pr = r;
    }
  }
  return B.build();
}

// Bush: one big rounded crown with smaller lobes tucked low around it. Smooth
// normals so the toon ramp paints clean light and shadow bands; a flat base so
// it sits on the ground. Shape and value do the work, not surface detail.
export function bushGeometry(rng, { lobes = 4 } = {}) {
  const specs = [{ r: 0.62, x: 0, z: 0, y: 0.5 }];
  const a0 = rng() * Math.PI * 2;
  for (let i = 1; i < lobes; i++) {
    const a = a0 + (i / (lobes - 1)) * Math.PI * 2 + (rng() - 0.5) * 0.7;
    const r = 0.36 + rng() * 0.12;
    const d = 0.5 + rng() * 0.12;
    specs.push({ r, x: Math.cos(a) * d, z: Math.sin(a) * d, y: r * 0.72 });
  }
  let maxY = 0;
  for (const s of specs) maxY = Math.max(maxY, s.y + s.r * 0.9);
  const parts = specs.map((s, k) => {
    const g = new THREE.SphereGeometry(s.r, 16, 11);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i);
      let y = p.getY(i);
      let z = p.getZ(i);
      // Gentle, low-frequency lumps only.
      const w = 1 + Math.sin(x * 5.1 + k) * Math.sin(z * 4.3 + y * 3.1) * 0.06;
      x *= w;
      z *= w;
      y = y * 0.9 * w;
      if (s.y + y < 0.02) y = 0.02 - s.y; // flat base
      p.setXYZ(i, x + s.x, y + s.y, z + s.z);
    }
    g.computeVertexNormals();
    g.deleteAttribute('uv');
    return g.toNonIndexed();
  });
  const g = mergeGeometries(parts);
  const p = g.attributes.position;
  const tip = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) tip[i] = Math.min(1, Math.max(0, p.getY(i)) / maxY);
  g.setAttribute('aTip', new THREE.BufferAttribute(tip, 1));
  g.computeBoundingSphere();
  return g;
}

function stem(B, h, col, lean = 0.06) {
  // Two crossed thin strips.
  for (const a of [0, Math.PI / 2]) {
    const px = Math.cos(a) * 0.012;
    const pz = Math.sin(a) * 0.012;
    const a0 = B.v(-px, 0, -pz, 0, 0, 1, 0, col);
    const a1 = B.v(px, 0, pz, 0, 0, 1, 0, col);
    const b0 = B.v(-px + lean, h, -pz, 1, 0, 1, 0, col);
    const b1 = B.v(px + lean, h, pz, 1, 0, 1, 0, col);
    B.tri(a0, a1, b1);
    B.tri(a0, b1, b0);
  }
}

function disc(B, cx, cy, cz, r, n, col, tip, tilt = 0.25, petal = 0) {
  const c = B.v(cx, cy + 0.01, cz, tip, 0, 1, 0, col);
  const ring = [];
  const N = petal ? n * 2 : n;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const rr = petal ? (i % 2 ? r * 0.45 : r) : r;
    ring.push(B.v(cx + Math.cos(a) * rr, cy + (petal && i % 2 === 0 ? tilt * r : 0), cz + Math.sin(a) * rr, tip, 0, 1, 0, col));
  }
  for (let i = 0; i < N; i++) B.tri(c, ring[(i + 1) % N], ring[i]);
}

// Four flower types. Colors are baked so instance tint can stay near white.
export function flowerGeometry(kind, FP) {
  const B = new Builder();
  const stemC = rgb(FP.stem);
  const H = 1;
  if (kind === 'daisy') {
    stem(B, H * 0.92, stemC);
    disc(B, 0.06, H * 0.92, 0, 0.16, 7, rgb(FP.flowers.daisy), 1, 0.25, 1);
    disc(B, 0.06, H * 0.94, 0, 0.05, 6, rgb(FP.flowerCenter), 1, 0);
  } else if (kind === 'star') {
    stem(B, H * 0.75, stemC, 0.03);
    disc(B, 0.03, H * 0.75, 0, 0.13, 5, rgb(FP.flowers.star), 1, 0.35, 1);
    disc(B, 0.03, H * 0.77, 0, 0.035, 5, rgb(FP.flowerCenter), 1, 0);
  } else if (kind === 'bell') {
    stem(B, H, stemC, 0.12);
    const bc = rgb(FP.flowers.bell);
    for (let k = 0; k < 3; k++) {
      const y = H * (0.62 + k * 0.14);
      const x = 0.12 * ((y / H) ** 2) + 0.05;
      // Small hanging cone (bell).
      const top = B.v(x, y, 0, y / H, 0, 1, 0, bc);
      const ring = [];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ring.push(B.v(x + Math.cos(a) * 0.065, y - 0.11, Math.sin(a) * 0.065, y / H, 0, 1, 0, bc));
      }
      for (let i = 0; i < 6; i++) B.tri(top, ring[i], ring[(i + 1) % 6]);
    }
  } else {
    // Lavender spike.
    stem(B, H, stemC, 0.03);
    const lc = rgb(FP.flowers.lavender);
    for (let k = 0; k < 6; k++) {
      const y = H * (0.6 + k * 0.075);
      const s = 0.05 * (1 - k * 0.1);
      const x = 0.03 * (y / H);
      const a = B.v(x - s, y, 0, y / H, 0, 1, 0, lc);
      const b = B.v(x, y + s * 1.3, 0, y / H, 0, 1, 0, lc);
      const c = B.v(x + s, y, 0, y / H, 0, 1, 0, lc);
      const d = B.v(x, y - s * 1.1, 0, y / H, 0, 1, 0, lc);
      const e = B.v(x, y, -s, y / H, 0, 1, 0, lc);
      const f = B.v(x, y, s, y / H, 0, 1, 0, lc);
      B.tri(a, b, c);
      B.tri(a, c, d);
      B.tri(e, b, f);
      B.tri(e, f, d);
    }
  }
  return B.build(true);
}

// Clover: a small clump of three-leaf sprigs hugging the ground.
export function cloverGeometry(rng) {
  const B = new Builder();
  for (let s = 0; s < 3; s++) {
    const ox = (rng() - 0.5) * 0.3;
    const oz = (rng() - 0.5) * 0.3;
    const h = 0.06 + rng() * 0.05;
    const rot = rng() * Math.PI * 2;
    for (let l = 0; l < 3; l++) {
      const a = rot + (l / 3) * Math.PI * 2;
      const cx = ox + Math.cos(a) * 0.045;
      const cz = oz + Math.sin(a) * 0.045;
      // Heart-ish leaf as a fan of 6 tris.
      const c = B.v(ox, h, oz, 1);
      const ring = [];
      for (let i = 0; i <= 6; i++) {
        const t = a - 1.1 + (i / 6) * 2.2;
        const rr = 0.055 * (1 - 0.35 * Math.abs(Math.sin((i / 6) * Math.PI * 2)));
        ring.push(B.v(cx + Math.cos(t) * rr, h + 0.012, cz + Math.sin(t) * rr, 1));
      }
      for (let i = 0; i < 6; i++) B.tri(c, ring[i + 1], ring[i]);
    }
  }
  return B.build();
}

export function mushroomGeometry(FP) {
  const stemG = new THREE.CylinderGeometry(0.035, 0.045, 0.14, 6);
  stemG.translate(0, 0.07, 0);
  const capG = new THREE.SphereGeometry(0.085, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2);
  capG.scale(1, 0.7, 1);
  capG.translate(0, 0.13, 0);
  const paint = (g, hex) => {
    const c = rgb(hex);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr.set(c, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    const tip = new Float32Array(n);
    for (let i = 0; i < n; i++) tip[i] = g.attributes.position.getY(i) / 0.19;
    g.setAttribute('aTip', new THREE.BufferAttribute(tip, 1));
    g.deleteAttribute('uv');
    return g.toNonIndexed();
  };
  return mergeGeometries([paint(stemG, FP.mushStem), paint(capG, '#ffffff')]);
}

// Vine: hangs down from its origin. aTip grows toward the bottom.
export function vineGeometry(rng, FP) {
  const B = new Builder();
  const vc = rgb(FP.vine);
  const lc = rgb(FP.vineLeaf);
  const segs = 8;
  const w = 0.03;
  let pl = -1;
  let pr = -1;
  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    const y = -t;
    const x = Math.sin(t * 5.0) * 0.04;
    const l = B.v(x - w, y, 0, t, 0, 0, 1, vc);
    const r = B.v(x + w, y, 0, t, 0, 0, 1, vc);
    if (pl >= 0) {
      B.tri(pl, pr, r);
      B.tri(pl, r, l);
    }
    pl = l;
    pr = r;
    if (s > 0 && s < segs) {
      const side = s % 2 ? 1 : -1;
      const ls = 0.07 + rng() * 0.03;
      const a = B.v(x, y, 0, t, 0, 0, 1, lc);
      const b = B.v(x + side * ls, y - ls * 0.3, ls * 0.4, t, 0, 0, 1, lc);
      const c = B.v(x + side * ls * 0.4, y - ls * 0.9, ls * 0.2, t, 0, 0, 1, lc);
      B.tri(a, b, c);
    }
  }
  return B.build(true);
}

// A single flat leaf (for litter on the ground and drifting leaves).
export function leafGeometry() {
  const B = new Builder();
  const pts = [[0, 0.09], [0.04, 0.03], [0.035, -0.04], [0, -0.08], [-0.035, -0.04], [-0.04, 0.03]];
  const c = B.v(0, 0.004, 0, 0);
  const ring = pts.map(([x, z]) => B.v(x, 0, z, 0));
  for (let i = 0; i < ring.length; i++) B.tri(c, ring[(i + 1) % ring.length], ring[i]);
  return B.build();
}

export function wingGeometry() {
  // Right wing in +X; mirrored by instance scale for the left wing.
  const B = new Builder();
  const o = B.v(0, 0, 0, 0);
  const a = B.v(0.11, 0, 0.07, 0);
  const b = B.v(0.13, 0, -0.02, 0);
  const c = B.v(0.07, 0, -0.09, 0);
  const d = B.v(0.02, 0, -0.06, 0);
  B.tri(o, a, b);
  B.tri(o, b, c);
  B.tri(o, c, d);
  return B.build();
}

// Tall lily: arching strap leaves and a stem with two or three open trumpets.
export function lilyGeometry(rng, petalHex, centerHex, FP) {
  const B = new Builder();
  const leafC = rgb(FP.stem);
  const leafC2 = rgb(FP.grass[2]);
  // Strap leaves.
  for (let l = 0; l < 6; l++) {
    const a = (l / 6) * Math.PI * 2 + rng() * 0.6;
    const L = 0.45 + rng() * 0.25;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const px = -dz;
    const pz = dx;
    let pl = -1;
    let pr = -1;
    const segs = 5;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const rr = L * t * 0.75;
      const y = L * Math.sin(t * Math.PI * 0.62) * 0.9;
      const w = 0.045 * (1 - t * 0.8);
      const c = t > 0.6 ? leafC2 : leafC;
      const L1 = B.v(dx * rr - px * w, y, dz * rr - pz * w, t * 0.7, 0, 1, 0, c);
      const R1 = B.v(dx * rr + px * w, y, dz * rr + pz * w, t * 0.7, 0, 1, 0, c);
      if (pl >= 0) {
        B.tri(pl, pr, R1);
        B.tri(pl, R1, L1);
      }
      pl = L1;
      pr = R1;
    }
  }
  // Stem.
  stem(B, 1, leafC, 0.05);
  // Trumpets.
  const pc = rgb(petalHex);
  const cc = rgb(centerHex);
  const n = 2 + Math.floor(rng() * 2);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + rng();
    const fx = 0.05 + Math.cos(a) * 0.09;
    const fz = Math.sin(a) * 0.09;
    const fy = 0.92 + rng() * 0.12;
    // Facing outward and a little up.
    const ox = Math.cos(a);
    const oz = Math.sin(a);
    const base = B.v(fx, fy, fz, 1, 0, 1, 0, cc);
    for (let p = 0; p < 6; p++) {
      const pa = (p / 6) * Math.PI * 2;
      // Petal direction: around the trumpet axis (outward + up).
      const ux = Math.cos(pa);
      const uz = Math.sin(pa);
      const ax = ox * 0.55;
      const ay = 0.75;
      const az = oz * 0.55;
      const tipX = fx + (ax + ux * 0.6) * 0.16;
      const tipY = fy + (ay + uz * 0.35) * 0.16;
      const tipZ = fz + (az - ux * 0.0 + uz * 0.4) * 0.16;
      const sideX = -uz * 0.035;
      const sideZ = ux * 0.035;
      const m1 = B.v(fx + (tipX - fx) * 0.5 + sideX, fy + (tipY - fy) * 0.45, fz + (tipZ - fz) * 0.5 + sideZ, 1, 0, 1, 0, pc);
      const m2 = B.v(fx + (tipX - fx) * 0.5 - sideX, fy + (tipY - fy) * 0.45, fz + (tipZ - fz) * 0.5 - sideZ, 1, 0, 1, 0, pc);
      const tip = B.v(tipX, tipY - 0.015, tipZ, 1, 0, 1, 0, pc);
      B.tri(base, m1, tip);
      B.tri(base, tip, m2);
    }
  }
  return B.build(true);
}

// Water lily pad (flat disc with a notch) and bloom.
export function lilyPadGeometry(FP) {
  const B = new Builder();
  const c = rgb('#4fa874');
  const e = rgb('#6cc08a');
  const ctr = B.v(0, 0, 0, 0, 0, 1, 0, c);
  const ring = [];
  const N = 16;
  for (let i = 0; i <= N; i++) {
    const a = 0.35 + (i / N) * (Math.PI * 2 - 0.7);
    ring.push(B.v(Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3, 0, 0, 1, 0, e));
  }
  for (let i = 0; i < N; i++) B.tri(ctr, ring[i + 1], ring[i]);
  return B.build(true);
}

export function waterBloomGeometry(petalHex, centerHex) {
  const B = new Builder();
  const pc = rgb(petalHex);
  const cc = rgb(centerHex);
  for (const [layerR, layerY, count, rot] of [[0.16, 0.02, 8, 0], [0.11, 0.06, 6, 0.4]]) {
    const ctr = B.v(0, layerY - 0.01, 0, 0, 0, 1, 0, pc);
    for (let i = 0; i < count; i++) {
      const a = rot + (i / count) * Math.PI * 2;
      const w = (Math.PI / count) * 0.8;
      const l = B.v(Math.cos(a - w) * layerR * 0.45, layerY + 0.01, Math.sin(a - w) * layerR * 0.45, 0, 0, 1, 0, pc);
      const t = B.v(Math.cos(a) * layerR, layerY + 0.05, Math.sin(a) * layerR, 0, 0, 1, 0, pc);
      const r = B.v(Math.cos(a + w) * layerR * 0.45, layerY + 0.01, Math.sin(a + w) * layerR * 0.45, 0, 0, 1, 0, pc);
      B.tri(ctr, t, l);
      B.tri(ctr, r, t);
    }
  }
  const c0 = B.v(0, 0.09, 0, 0, 0, 1, 0, cc);
  const cr = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    cr.push(B.v(Math.cos(a) * 0.035, 0.07, Math.sin(a) * 0.035, 0, 0, 1, 0, cc));
  }
  for (let i = 0; i < 6; i++) B.tri(c0, cr[(i + 1) % 6], cr[i]);
  return B.build(true);
}

// Reeds for a pond bank: tall narrow blades and two or three cattails.
export function reedGeometry(rng) {
  const B = new Builder();
  const greens = ['#4f9a63', '#5aa86c', '#68b377'].map(rgb);
  const maxH = 1.5;
  for (let i = 0; i < 9; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * 0.16;
    const h = 0.8 + rng() * 0.65;
    blade(B, rng, { ox: Math.cos(a) * r, oz: Math.sin(a) * r, a: a + (rng() - 0.5) * 0.6, h, w: 0.05 + rng() * 0.02, lean: 0.08 + rng() * 0.12, maxH, segs: 4, col: greens[i % 3] });
  }
  const stemC = rgb('#5c9a62');
  const headC = rgb('#7a5a3f');
  const n = 2 + Math.floor(rng() * 2);
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2;
    const ox = Math.cos(a) * 0.08;
    const oz = Math.sin(a) * 0.08;
    const h = 1.15 + rng() * 0.3;
    // Thin stem (a narrow blade) with a brown head near the top.
    blade(B, rng, { ox, oz, a, h: h + 0.12, w: 0.022, lean: 0.03, maxH, segs: 3, col: stemC });
    const y0 = h - 0.24;
    const rr = 0.032;
    const ring = (y) => Array.from({ length: 6 }, (_, k) => {
      const t = (k / 6) * Math.PI * 2;
      return B.v(ox + 0.01 + Math.cos(t) * rr, y, oz + Math.sin(t) * rr, y / maxH, Math.cos(t), 0, Math.sin(t), headC);
    });
    const lo = ring(y0);
    const hi = ring(y0 + 0.22);
    for (let k = 0; k < 6; k++) {
      const k2 = (k + 1) % 6;
      B.tri(lo[k], hi[k2], hi[k]);
      B.tri(lo[k], lo[k2], hi[k2]);
    }
    const top = B.v(ox + 0.01, y0 + 0.26, oz, (y0 + 0.26) / maxH, 0, 1, 0, headC);
    for (let k = 0; k < 6; k++) B.tri(hi[k], hi[(k + 1) % 6], top);
  }
  return B.build(true);
}

// A few smooth, flattened pebbles in cool greys.
export function pebbleGeometry(rng) {
  const parts = [];
  const greys = ['#9aa2b5', '#8a93a8', '#b3b9c8'];
  const n = 3 + Math.floor(rng() * 3);
  for (let i = 0; i < n; i++) {
    const g = new THREE.IcosahedronGeometry(1, 0);
    const s = 0.06 + rng() * 0.07;
    g.scale(s * (1 + rng() * 0.5), s * 0.5, s);
    g.rotateY(rng() * 6.3);
    g.translate((rng() - 0.5) * 0.4, s * 0.2, (rng() - 0.5) * 0.4);
    const ng = g;
    ng.deleteAttribute('uv');
    const c = new THREE.Color(greys[i % 3]);
    const cnt = ng.attributes.position.count;
    const col = new Float32Array(cnt * 3);
    for (let k = 0; k < cnt; k++) col.set([c.r, c.g, c.b], k * 3);
    ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
    ng.setAttribute('aTip', new THREE.BufferAttribute(new Float32Array(cnt), 1));
    ng.computeVertexNormals();
    parts.push(ng);
  }
  return mergeGeometries(parts);
}
