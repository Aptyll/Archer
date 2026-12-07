import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, hash3 } from './rng.js';
import { WIND, WIND_GLSL, bindWind, windAt } from './wind.js';
import { patchCutaway } from './foliage/cutaway.js';

// Trees: three species built from tapered tubes (trunk, roots, branches) and
// lumpy leaf clumps, all colored per vertex so a whole tree is one material.
//   oak    broad, layered clump canopy on forked branches, buttress roots
//   birch  slim pale trunk with dark marks, tall narrow canopy
//   pine   stacked star-shaped tiers with drooping tips
// The forest ring is drawn as one InstancedMesh per tree variant and leans with
// the same wind the grass uses. Cover trees in the glade are separate meshes so
// their crowns can sway and cut away around characters.
// Leaves stay in muted cool greens and bark in cool browns: orange-red is
// reserved for danger.

const COL = {
  oak: { bark: '#7a6b5e', barkDark: '#473e38', moss: '#4aa279', leaf: ['#17573f', '#2b8158', '#56b076', '#a2dca6'] },
  birch: { bark: '#dfe0d4', barkDark: '#3f3d3c', moss: '#62a982', leaf: ['#22684d', '#3f946a', '#6dbb84', '#b0e2ae'] },
  pine: { bark: '#6e5a4c', barkDark: '#433831', moss: '#4aa279', leaf: ['#0f463d', '#1b6552', '#33896a', '#6fb894'] },
};

// ---- Noise ----------------------------------------------------------------------
function ihash(x, y, z) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
// Smooth value noise in -1..1.
function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const l = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => ihash(xi + dx, yi + dy, zi + dz);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
    l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v),
    w
  ) * 2 - 1;
}
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---- Builders -----------------------------------------------------------------
const tmpC = new THREE.Color();

function finish(positions, colors, indices) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

// A tapered tube along a smooth path. radius(u, a) and color(u, a, p, out) are
// called per vertex (u runs 0..1 along the path, a is the angle around it).
// The far end closes in a short point so branch and root tips never show a hole.
function tube(path, radial, segs, radius, color) {
  const curve = new THREE.CatmullRomCurve3(path);
  const frames = curve.computeFrenetFrames(segs, false);
  const pos = [], col = [], idx = [];
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const c = curve.getPointAt(u);
    const N = frames.normals[i], B = frames.binormals[i];
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      n.copy(N).multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a));
      p.copy(c).addScaledVector(n, radius(u, a));
      pos.push(p.x, p.y, p.z);
      color(u, a, p, tmpC);
      col.push(tmpC.r, tmpC.g, tmpC.b);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j, b = i * radial + ((j + 1) % radial);
      idx.push(a, a + radial, b, b, a + radial, b + radial);
    }
  }
  // Tip.
  const end = curve.getPointAt(1).addScaledVector(frames.tangents[segs], radius(1, 0) * 1.2);
  const tip = pos.length / 3;
  pos.push(end.x, end.y, end.z);
  color(1, 0, end, tmpC);
  col.push(tmpC.r, tmpC.g, tmpC.b);
  for (let j = 0; j < radial; j++) idx.push(segs * radial + j, tip, segs * radial + ((j + 1) % radial));
  return finish(pos, col, idx);
}

// A lumpy leaf clump: a displaced icosphere, flatter underneath, shaded dark at
// the bottom and light on top, with pale tufts on the highest bumps.
// `lift` (0..1) says how high in the crown the clump sits: low clumps are darker.
function clump(c, r, detail, rnd, leaf, { lift = 0.5, squash = 0.85, lump = 0.24, others = [] } = {}) {
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const P = g.attributes.position;
  const col = new Float32Array(P.count * 3);
  const s = rnd() * 50;
  // Each clump gets its own value, and low clumps sit darker.
  const shade = (0.9 + rnd() * 0.18) * (0.8 + lift * 0.2);
  const deep = new THREE.Color(leaf[0]), mid = new THREE.Color(leaf[1]), light = new THREE.Color(leaf[2]), tip = new THREE.Color(leaf[3]);
  const v = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i);
    const big = noise3(v.x * 1.7 + s, v.y * 1.7, v.z * 1.7 - s);
    const fine = noise3(v.x * 4.2 - s, v.y * 4.2 + s, v.z * 4.2);
    const d = 1 + lump * big + lump * 0.35 * fine;
    const y = v.y < 0 ? v.y * 0.62 : v.y;
    P.setXYZ(i, c.x + v.x * d * r, c.y + y * d * r * squash, c.z + v.z * d * r);
    // Shading: underside deep, sides mid, top light; bumps catch a pale tip.
    const up = smooth(-0.75, 0.95, v.y);
    tmpC.copy(deep).lerp(mid, smooth(0, 0.55, up + lift * 0.25));
    tmpC.lerp(light, smooth(0.45, 1, up) * (0.55 + lift * 0.45));
    // Pale leaf tufts: crisp blotches on the upper side of the clump.
    const tuft = smooth(0.17, 0.23, big * 0.55 + fine * 0.6) * smooth(0.0, 0.45, v.y);
    tmpC.lerp(tip, tuft * (0.45 + lift * 0.35));
    // Crevices: darken where this clump tucks into a neighbour, so the canopy
    // reads as separate layered clumps instead of one blob.
    let occ = 0;
    for (const o of others) {
      if (o.c === c) continue;
      const dx = c.x + v.x * d * r - o.c.x, dy = c.y + y * d * r * squash - o.c.y, dz = c.z + v.z * d * r - o.c.z;
      occ += smooth(o.r * 1.15, o.r * 0.85, Math.sqrt(dx * dx + dy * dy + dz * dz)) * (o.c.y > c.y ? 1 : 0.55);
    }
    tmpC.lerp(deep, Math.min(1, occ) * 0.75);
    tmpC.multiplyScalar(shade);
    col[i * 3] = tmpC.r;
    col[i * 3 + 1] = tmpC.g;
    col[i * 3 + 2] = tmpC.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// A pine tier: a star-shaped skirt with drooping tips and a dark underside.
function pineTier(y, R, h, tips, rot, rnd, leaf, lift) {
  const deep = new THREE.Color(leaf[0]), mid = new THREE.Color(leaf[1]), light = new THREE.Color(leaf[2]), tip = new THREE.Color(leaf[3]);
  const M = tips * 2;
  const rings = [0.34, 0.68, 1];
  const pos = [0, y + h, 0], col = [], idx = [];
  tmpC.copy(light).lerp(tip, 0.5 * lift);
  col.push(tmpC.r, tmpC.g, tmpC.b);
  const jit = Array.from({ length: M }, () => rnd());
  rings.forEach((f, k) => {
    for (let j = 0; j < M; j++) {
      const a = rot + (j / M) * Math.PI * 2;
      const isTip = j % 2 === 0;
      const rr = R * f * (isTip ? 1 : 1 - 0.3 * f) * (0.92 + jit[j] * 0.16);
      const droop = isTip ? 0.22 * h * f * f : 0.06 * h * f;
      pos.push(Math.cos(a) * rr, y + h * (1 - f) - droop, Math.sin(a) * rr);
      tmpC.copy(mid).lerp(light, (1 - f) * 0.8 + lift * 0.2);
      if (isTip && k === 2) tmpC.lerp(tip, 0.25 + lift * 0.3);
      if (!isTip && k === 2) tmpC.lerp(deep, 0.45);
      col.push(tmpC.r, tmpC.g, tmpC.b);
    }
  });
  for (let j = 0; j < M; j++) idx.push(0, 1 + ((j + 1) % M), 1 + j);
  for (let k = 0; k < rings.length - 1; k++) {
    const a0 = 1 + k * M, b0 = 1 + (k + 1) * M;
    for (let j = 0; j < M; j++) {
      const j1 = (j + 1) % M;
      idx.push(a0 + j, a0 + j1, b0 + j, a0 + j1, b0 + j1, b0 + j);
    }
  }
  // Underside: from the rim back in to the trunk, slightly raised.
  const under = pos.length / 3;
  for (let j = 0; j < M; j++) {
    const a = rot + (j / M) * Math.PI * 2;
    const rr = R * 0.22;
    pos.push(Math.cos(a) * rr, y + h * 0.3, Math.sin(a) * rr);
    col.push(deep.r * 0.85, deep.g * 0.85, deep.b * 0.85);
  }
  const rim = 1 + 2 * M;
  for (let j = 0; j < M; j++) {
    const j1 = (j + 1) % M;
    idx.push(rim + j, rim + j1, under + j, rim + j1, under + j1, under + j);
  }
  return finish(pos, col, idx);
}

// Bark color: vertical ridges, a darker base and moss on one side near the ground.
function barkColor(C, { marks = false, mossSide = 0 } = {}) {
  const bark = new THREE.Color(C.bark), dark = new THREE.Color(C.barkDark), moss = new THREE.Color(C.moss);
  return (yWorld, a, ridge, out, p) => {
    out.copy(bark);
    if (marks) {
      // Birch: short horizontal dark marks.
      const m = noise3(Math.cos(a) * 1.4, p.y * 7.5, Math.sin(a) * 1.4);
      out.lerp(dark, smooth(0.28, 0.42, m) * 0.9);
      out.lerp(dark, smooth(0.35, 0, yWorld) * 0.7);
    } else {
      out.lerp(dark, 0.1 + ridge * 0.35);
      out.lerp(dark, smooth(0.5, 0, yWorld) * 0.35);
    }
    const side = 0.5 + 0.5 * Math.cos(a - mossSide);
    out.lerp(moss, smooth(0.75, 0.15, yWorld) * smooth(0.45, 0.85, side) * 0.75);
    return out;
  };
}

// ---- Species --------------------------------------------------------------------
// Each returns { trunk, crown, pivotY, crownY, crownR }: trunk holds the trunk,
// roots and low side branches (static), crown the upper branches and leaves,
// positioned relative to pivotY so it can sway. Every tree draws its own height,
// crown width, clump count, clump sizes and branches from its seed.

// Height of the world's trees, as a multiple of the original 3.3 m trees.
// ?treeh=N overrides it for comparisons.
const urlH = typeof location !== 'undefined' ? parseFloat(new URLSearchParams(location.search).get('treeh')) : NaN;
export const TREE = { height: urlH > 0 ? urlH : 3 };

const range = (rnd, a, b) => a + rnd() * (b - a);
// Per-tree proportions: tallness T (trunk and tiers), crown width W, trunk girth.
function proportions(rnd, q) {
  const H = TREE.height;
  const T = H * range(rnd, 0.82, 1.18);
  const W = (1 + (H - 1) * 0.35) * range(rnd, 0.8, 1.22);
  const girth = Math.min(q.girthMax, 1 + (T - 1) * 0.22) * range(rnd, 0.9, 1.1);
  return { T, W, girth };
}

function roots(R0, n, rnd, color, q, spread = 1) {
  const out = [];
  const a0 = rnd() * Math.PI * 2;
  for (let k = 0; k < n; k++) {
    const a = a0 + (k / n) * Math.PI * 2 + (rnd() - 0.5) * 0.7;
    const len = (0.55 + rnd() * 0.45) * spread;
    const ca = Math.cos(a), sa = Math.sin(a);
    const lift = 0.42 * Math.sqrt(spread);
    const path = [
      new THREE.Vector3(ca * R0 * 0.35, lift, sa * R0 * 0.35),
      new THREE.Vector3(ca * R0 * 1.05, lift * 0.33, sa * R0 * 1.05),
      new THREE.Vector3(ca * (R0 * 1.1 + len * 0.6), 0.05, sa * (R0 * 1.1 + len * 0.6)),
      new THREE.Vector3(ca * (R0 * 1.1 + len), -0.16, sa * (R0 * 1.1 + len)),
    ];
    const rr = R0 * (0.36 + rnd() * 0.16);
    out.push(tube(path, q.rootRadial, q.rootSegs, (u) => rr * (1 - u * 0.6) * (1 + 0.4 * Math.exp(-u * 6)), (u, ang, p, c) => color(p.y, ang, 0.3, c, p)));
  }
  return out;
}

function trunkTube(path, R0, taper, flareK, lobes, rnd, q, color, len = 1) {
  const ph = rnd() * 6.28;
  const s = rnd() * 40;
  const k = 3 * len;
  return tube(path, q.trunkRadial, Math.round(q.trunkSegs * Math.sqrt(len)), (u, a) => {
    const flare = flareK * Math.exp(-u * 7 * len) * (0.7 + 0.3 * Math.cos(a * lobes + ph));
    const ridge = 0.05 * Math.sin(a * 7 + noise3(u * k, s, 0) * 3);
    return R0 * (1 - taper * u) * (1 + flare + ridge);
  }, (u, a, p, c) => {
    const ridge = 0.5 + 0.5 * Math.sin(a * 7 + noise3(u * k, s, 0) * 3);
    return color(p.y, a, ridge, c, p);
  });
}

// A trunk path from the ground to `top`, with a random bend partway up.
function trunkPath(top, bend, rnd) {
  const b = (f) => new THREE.Vector3(top.x * f * f + (rnd() - 0.5) * bend, top.y * f, top.z * f * f + (rnd() - 0.5) * bend);
  return [new THREE.Vector3(0, -0.1, 0), b(0.35), b(0.7), top];
}

// A branch from `from` toward `to`, arching up, tapering from r.
function branch(from, to, r, q, color, arch = 0.25) {
  const mid = from.clone().lerp(to, 0.5);
  mid.y += arch * from.distanceTo(to);
  return tube([from, mid, to], q.branchRadial, 4, (u) => r * (1 - u * 0.6), (u, a, p, c) => color(p.y, a, 0.4, c, p));
}

// Low side branches off the trunk, each ending in a small clump. They break up
// the tall bare trunk and make every tree's silhouette its own.
function sideBranches(n, R0, hLo, hHi, top, W, rnd, q, color, leaf, trunk, clumps) {
  for (let i = 0; i < n; i++) {
    const a = rnd() * 6.28;
    const f = range(rnd, hLo, hHi);
    const from = new THREE.Vector3(top.x * f * f, top.y * f, top.z * f * f);
    const len = range(rnd, 0.55, 1.05) * W;
    const to = from.clone().add(new THREE.Vector3(Math.cos(a) * len, len * range(rnd, 0.25, 0.6), Math.sin(a) * len));
    trunk.push(branch(from, from.clone().lerp(to, 0.85), R0 * range(rnd, 0.28, 0.38), q, color, 0.15));
    const r = range(rnd, 0.28, 0.46) * W;
    trunk.push(clump(to, r, q.detail, rnd, leaf, { lift: 0.35, others: clumps }));
  }
}

function oak(rnd, q) {
  const C = COL.oak;
  const color = barkColor(C, { mossSide: rnd() * 6.28 });
  const { T, W, girth } = proportions(rnd, q);
  const R0 = 0.3 * girth;
  const H = 1.55 * T;
  const lean = 0.12 * T;
  const top = new THREE.Vector3((rnd() - 0.5) * lean, H, (rnd() - 0.5) * lean);
  const trunk = [
    trunkTube(trunkPath(top, 0.12 * T, rnd), R0, 0.45, q.flare, 5, rnd, q, color, T),
    ...roots(R0, q.roots + Math.floor(rnd() * 2), rnd, color, q, 1 + (T - 1) * 0.2),
  ];
  const pivotY = H * 0.86;
  const at = (dx, dy, dz) => new THREE.Vector3(top.x + dx, H + dy, top.z + dz);
  // Canopy clumps: one or two on top, a ring of mid clumps, a few low ones,
  // all with their own sizes.
  const clumps = [];
  const nTop = 1 + (rnd() < 0.5 ? 1 : 0);
  for (let i = 0; i < nTop; i++) {
    const a = rnd() * 6.28, d = nTop > 1 ? 0.3 * W : 0;
    clumps.push({ c: at(Math.cos(a) * d, range(rnd, 0.85, 1.1) * W, Math.sin(a) * d), r: range(rnd, 0.55, 0.85) * W, lift: 1 });
  }
  const nMid = q.midMin + Math.floor(rnd() * (q.midMax - q.midMin + 1));
  const a0 = rnd() * 6.28;
  for (let i = 0; i < nMid; i++) {
    const a = a0 + (i / nMid) * 6.28 + (rnd() - 0.5) * 0.7;
    const d = range(rnd, 0.48, 0.82) * W;
    clumps.push({ c: at(Math.cos(a) * d, range(rnd, 0.3, 0.75) * W, Math.sin(a) * d), r: range(rnd, 0.38, 0.72) * W, lift: 0.65 });
  }
  const nLow = Math.floor(rnd() * (q.low + 1));
  for (let i = 0; i < nLow; i++) {
    const a = a0 + 0.6 + (i / Math.max(1, nLow)) * 6.28 + (rnd() - 0.5) * 0.8;
    const d = range(rnd, 0.75, 1.0) * W;
    clumps.push({ c: at(Math.cos(a) * d, range(rnd, 0, 0.2) * W, Math.sin(a) * d), r: range(rnd, 0.3, 0.48) * W, lift: 0.2 });
  }
  const crown = [];
  // Branches fork from the upper trunk toward the mid and low clumps.
  for (let i = nTop; i < clumps.length; i += q.branchStep) {
    const k = clumps[i].c;
    const from = new THREE.Vector3(top.x * 0.9, H * range(rnd, 0.74, 0.92), top.z * 0.9);
    crown.push(branch(from, from.clone().lerp(k, 0.82), R0 * range(rnd, 0.38, 0.52), q, color));
  }
  for (const k of clumps) crown.push(clump(k.c, k.r, q.detail, rnd, C.leaf, { lift: k.lift, others: clumps }));
  sideBranches(Math.floor(rnd() * (q.side + 1)), R0, 0.4, 0.72, top, W, rnd, q, color, C.leaf, trunk, clumps);
  return { trunk, crown, pivotY, crownY: H + 0.1 * W, crownR: 0.85 * W };
}

function birch(rnd, q) {
  const C = COL.birch;
  const color = barkColor(C, { marks: true, mossSide: rnd() * 6.28 });
  const { T, W, girth } = proportions(rnd, q);
  const R0 = 0.15 * girth;
  const H = 2.5 * T;
  const top = new THREE.Vector3((rnd() - 0.5) * 0.18 * T, H, (rnd() - 0.5) * 0.18 * T);
  const trunk = [
    trunkTube(trunkPath(top, 0.15 * T, rnd), R0, 0.45, 0.45, 4, rnd, q, color, T),
    ...roots(R0, Math.max(3, q.roots - 1), rnd, color, q, 0.7 * (1 + (T - 1) * 0.15)),
  ];
  const base = H - 0.75 * W;
  const pivotY = base;
  const span = 1.0 * W + range(rnd, 0, 0.5) * W;
  const clumps = [{ c: new THREE.Vector3(top.x, base + span + 0.35 * W, top.z), r: range(rnd, 0.42, 0.6) * W, lift: 1 }];
  const a0 = rnd() * 6.28;
  const n = q.low + 3 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const a = a0 + i * 2.4 + (rnd() - 0.5) * 0.5;
    const t = i / (n - 1);
    const d = (0.32 + 0.2 * Math.sin(t * Math.PI) + rnd() * 0.12) * W;
    const y = base + span * (1 - t);
    const f = Math.min(1, y / H);
    clumps.push({ c: new THREE.Vector3(top.x * f * f + Math.cos(a) * d, y, top.z * f * f + Math.sin(a) * d), r: (range(rnd, 0.32, 0.56) - t * 0.06) * W, lift: 0.85 - t * 0.6 });
  }
  const crown = [];
  for (let i = 1; i < clumps.length; i += 2) {
    const k = clumps[i].c;
    const fy = k.y - 0.45 * W;
    const f = Math.min(1, fy / H);
    const from = new THREE.Vector3(top.x * f * f, fy, top.z * f * f);
    crown.push(branch(from, from.clone().lerp(k, 0.85), R0 * 0.4, q, color, 0.2));
  }
  for (const k of clumps) crown.push(clump(k.c, k.r, q.detail, rnd, C.leaf, { lift: k.lift, squash: 0.95, lump: 0.2, others: clumps }));
  sideBranches(Math.floor(rnd() * q.side), R0, 0.45, 0.7, top, W * 0.7, rnd, q, color, C.leaf, trunk, clumps);
  return { trunk, crown, pivotY, crownY: base, crownR: 0.6 * W };
}

function pine(rnd, q) {
  const C = COL.pine;
  const color = barkColor(C, { mossSide: rnd() * 6.28 });
  const { T, W, girth } = proportions(rnd, q);
  const R0 = 0.24 * girth;
  const H = 3.4 * T;
  const top = new THREE.Vector3((rnd() - 0.5) * 0.08 * T, H, (rnd() - 0.5) * 0.08 * T);
  const trunk = [
    trunkTube(trunkPath(top, 0.06 * T, rnd), R0, 0.75, q.flare, 4, rnd, q, color, T),
    ...roots(R0, q.roots, rnd, color, q, 0.8 * (1 + (T - 1) * 0.2)),
  ];
  // Tall pines carry a bare lower trunk; tiers start part way up.
  const y0 = 0.75 * T * range(rnd, 0.7, 1.3);
  const pivotY = y0;
  const crown = [];
  const tiers = Math.min(q.tiersMax, Math.round(5 + (T - 1) * 2.2 + (rnd() - 0.5) * 2));
  const R = 1.45 * W * range(rnd, 0.85, 1.15);
  const step = (H + 0.3 - y0) / tiers;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const Ri = R * (1 - t * 0.75) * range(rnd, 0.9, 1.1);
    const h = Math.max(step * 1.5, 0.95 * W * (1 - t * 0.35));
    crown.push(pineTier(y0 + i * step, Ri, h, 7 + Math.round(rnd() * 2) - (i > tiers - 3 ? 1 : 0), rnd() * 6.28, rnd, C.leaf, t));
  }
  return { trunk, crown, pivotY, crownY: y0, crownR: R * 0.7 };
}

const SPECIES = { oak, birch, pine };

// Old style kinds map onto species. A broadleaf spot is oak or birch by a hash
// of its position (no draw from the layout RNG, so the layout stays the same).
export function speciesFor(kind, x, z, allowBirch = true) {
  if (kind === 'pine' || kind === 'ico') return 'pine';
  if (!allowBirch) return 'oak';
  return hash3(x, 1.7, z)[0] < 0.4 ? 'birch' : 'oak';
}

// Cover trees keep their trunk (flare included) near the 0.42 * scale collider.
const QUALITY = {
  hero: { detail: 3, trunkRadial: 14, trunkSegs: 10, rootRadial: 8, rootSegs: 7, roots: 5, branchRadial: 7, branchStep: 1, midMin: 5, midMax: 8, low: 4, side: 2, tiersMax: 13, girthMax: 1.15, flare: 0.4 },
  ring: { detail: 2, trunkRadial: 8, trunkSegs: 5, rootRadial: 5, rootSegs: 4, roots: 4, branchRadial: 5, branchStep: 2, midMin: 4, midMax: 7, low: 3, side: 2, tiersMax: 10, girthMax: 1.5, flare: 0.55 },
};

function buildParts(species, seed, quality) {
  const rnd = mulberry32(seed);
  const t = SPECIES[species](rnd, QUALITY[quality]);
  const trunk = mergeGeometries(t.trunk);
  const crown = mergeGeometries(t.crown);
  t.trunk.forEach((g) => g.dispose());
  t.crown.forEach((g) => g.dispose());
  return { trunk, crown, pivotY: t.pivotY, crownY: t.crownY, crownR: t.crownR };
}

// White toon materials with vertex colors, shared by every tree. Leaves get
// their own so the rustle patch never touches trunks.
const mats = {};
function treeMaterial(S, kind = 'wood') {
  if (!mats[kind]) {
    mats[kind] = S.material('#ffffff');
    mats[kind].vertexColors = true;
  }
  return mats[kind];
}

// ---- Forest ring variants -----------------------------------------------------
// Each species has RING_VARIANTS seeded models; a ring spot picks one by a hash
// of its position and stretches it a little, so neighbours never match.
const RING_VARIANTS = 6;
const ringParts = new Map();
function ringVariant(species, v) {
  const key = species + v;
  if (!ringParts.has(key)) ringParts.set(key, buildParts(species, 1000 + v * 7919 + species.length * 131, 'ring'));
  return ringParts.get(key);
}
function ringPick(x, z) {
  const h = hash3(x, 5.3, z);
  const h2 = hash3(z, 8.1, x);
  return { v: Math.floor(h[0] * RING_VARIANTS), tint: h[1], ph: h[2] * 6.28, sy: 0.88 + h2[0] * 0.26, sxz: 0.9 + h2[1] * 0.22 };
}

// Crown height and radius (world units) of the ring tree at (x, z), for vines.
export function treeCrown(species, scale, x = 0, z = 0) {
  const p = ringPick(x, z);
  const parts = ringVariant(species, p.v);
  return { crownY: parts.crownY * scale * p.sy, crownR: parts.crownR * scale * p.sxz };
}

// A cover tree for the glade: { g, crown }. The crown group pivots near the
// trunk top, so rotating it sways branches and leaves while roots stay put.
// Push `g` (not just the crown) through applyCutaway: tall trunks hide
// characters too.
export function makeCoverTree(S, species, scale, x, z, seed = (hash3(x, 3.1, z)[0] * 1e9) >>> 0) {
  const parts = buildParts(species, seed, 'hero');
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(parts.trunk, treeMaterial(S));
  trunk.castShadow = trunk.receiveShadow = true;
  // Layer 1 like the cut-away crown (out of the normal-outline pass): on layer 0
  // the trunk's normal edges were inked straight through the canopy above it.
  // Depth edges still outline it against the ground.
  trunk.layers.set(1);
  g.add(trunk);
  parts.crown.translate(0, -parts.pivotY, 0);
  const crown = new THREE.Group();
  crown.position.y = parts.pivotY;
  const leaves = new THREE.Mesh(parts.crown, treeMaterial(S, 'leaves'));
  leaves.castShadow = leaves.receiveShadow = true;
  leaves.userData.rustle = true;
  crown.add(leaves);
  g.add(crown);
  g.scale.setScalar(scale);
  return { g, crown };
}

// Cover-tree crown sway: the whole crown leans downwind from its pivot, by the
// shared wind field at the tree's base, plus a slow wobble of its own.
export function swayCrown(crown, x, z, ph, t) {
  const w = windAt(x, z);
  const d = WIND.uWindDir.value;
  const lean = 0.018 * w;
  crown.rotation.x = lean * d.y + Math.cos(t * 0.9 + ph) * 0.01;
  crown.rotation.z = -lean * d.x + Math.sin(t * 1.1 + ph) * 0.012;
}

// Leaf rustle for cover crowns: a small travelling ripple on top of the sway,
// stronger away from the pivot and in stronger wind. Wraps whatever shader
// patch the material already has (the cutaway).
const RUSTLE = /* glsl */ `
{
  vec3 rwp = (modelMatrix * vec4(transformed, 1.0)).xyz;
  float rk = clamp(length(transformed) / 1.8, 0.0, 1.0);
  float rw = windAt(rwp.xz);
  float rs = sin(uWindTime * 2.1 + rwp.x * 1.7 + rwp.z * 1.3) + 0.5 * sin(uWindTime * 3.7 + rwp.y * 2.9 + rwp.x * 0.7);
  transformed += vec3(0.6, 0.22, 0.45) * rs * (0.012 + 0.02 * rw) * rk;
}`;
export function addRustle(obj) {
  obj.traverse((o) => {
    if (!o.isMesh || !o.userData.rustle || o.material.userData.rustle) return;
    const m = o.material;
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      bindWind(sh);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + WIND_GLSL)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + RUSTLE);
    };
    const key = m.customProgramCacheKey.bind(m);
    m.customProgramCacheKey = () => key() + '-rustle';
    m.userData.rustle = true;
  });
}

// The forest ring: collect placements, then build one InstancedMesh per
// species variant. update() leans every tree from its base with the shared wind.
export function createTreeRing(S) {
  const items = [];
  return {
    add(species, x, z, scale, rot) {
      items.push({ species, x, z, scale, rot, ...ringPick(x, z) });
    },
    // U: the foliage uniforms, for the cutaway around characters (tall ring
    // trees along the near edge reach far over the glade on screen).
    build(parent, U) {
      let mat = treeMaterial(S);
      if (U) mat = patchCutaway(mat, U);
      const groups = new Map();
      for (const it of items) {
        const key = it.species + it.v;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(it);
      }
      const meshes = [];
      const dummy = new THREE.Object3D();
      dummy.rotation.order = 'ZXY';
      const col = new THREE.Color();
      for (const [key, list] of groups) {
        const parts = ringVariant(list[0].species, list[0].v);
        const geo = mergeGeometries([parts.trunk, parts.crown]);
        const mesh = new THREE.InstancedMesh(geo, mat, list.length);
        // The ring casts no real shadow: with a low sun, trees this tall would put half
        // the glade in the dark. The shade under the tree line is painted instead
        // (rim shade in src/post.js, values in src/atmosphere.js).
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        if (U) mesh.layers.set(1); // out of the normal pass, which cannot cut away
        mesh.name = 'trees-' + key;
        list.forEach((it, i) => {
          col.setHSL(0, 0, 0.8 + it.tint * 0.14);
          mesh.setColorAt(i, col);
        });
        meshes.push({ mesh, list });
        parent.add(mesh);
      }
      for (const p of ringParts.values()) {
        p.trunk.dispose();
        p.crown.dispose();
      }
      ringParts.clear();
      const place = (t) => {
        const wx = WIND.uWindDir.value.x, wz = WIND.uWindDir.value.y;
        for (const { mesh, list } of meshes) {
          list.forEach((it, i) => {
            const lean = 0.008 * windAt(it.x, it.z) + Math.sin(t * 1.3 + it.ph) * 0.003;
            dummy.position.set(it.x, 0, it.z);
            // Lean along the wind: tilt about the axis perpendicular to it.
            dummy.rotation.set(lean * wz, it.rot, -lean * wx);
            dummy.scale.set(it.scale * it.sxz, it.scale * it.sy, it.scale * it.sxz);
            dummy.updateMatrix();
            mesh.setMatrixAt(i, dummy.matrix);
          });
          mesh.instanceMatrix.needsUpdate = true;
        }
      };
      place(0);
      for (const { mesh } of meshes) mesh.computeBoundingSphere();
      return { meshes: meshes.map((m) => m.mesh), update: place };
    },
  };
}
