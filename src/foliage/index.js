import * as THREE from 'three';
import { mulberry32 } from '../rng.js';
import { createField } from './field.js';
import { buildGround } from './ground.js';
import { foliagePalette } from './palette.js';
import { createFoliageUniforms, patchFoliageMaterial, MAX_MOVERS, MAX_IMPULSES } from './shader.js';
import { lilyGeometry, lilyPadGeometry, reedGeometry, pebbleGeometry, waterBloomGeometry, tuftGeometry, fernGeometry, bushGeometry, flowerGeometry, cloverGeometry, mushroomGeometry, vineGeometry, leafGeometry } from './geometry.js';
import { poisson, gauss, shuffle, smooth } from './noise.js';
import { createAmbient } from './ambient.js';
import { createPondLife } from './pond.js';
import { createPetals } from './petals.js';
import { createCritters } from './critters.js';
import { QUALITY } from '../quality.js';

// Which layers exist. Noah (12/6): grassy floor, decor is flowers (and lilies,
// still to be designed). Bushes, ferns, mushrooms, clover, litter and vines are off.
const LAYERS = { litter: false, grass: true, tallGrass: true, ferns: false, bushes: false, flowers: true, clover: false, mushrooms: false, vines: false };

export const FOLIAGE_LEVELS = { low: 0.35, medium: 0.65, high: 1 };
const STORE = 'archer-foliage';

export function savedFoliageLevel() {
  const q = new URLSearchParams(location.search).get('foliage');
  // A first visit starts at the device's preset (high on desktop, low on phones).
  const v = q || localStorage.getItem(STORE) || QUALITY.foliage;
  return FOLIAGE_LEVELS[v] ? v : 'high';
}

/**
 * Lush, interactive forest ground cover.
 *
 * opts: { R, playR, centerR, colliders, props, seed, level }
 *   props: [{ x, z, r, kind: 'tree'|'stump'|'rock'|'ring', tree?: 'puff'|'pine'|..., scale?, crownY?, crownR? }]
 *
 * Per frame:  foliage.beginFrame(); foliage.addMover(x, z, radius, strength, trail?) ...; foliage.update(dt, t, camera)
 * Events:     foliage.impulse(x, z, radius)   (slam, charged-shot impact)
 *             foliage.kick(x, z, dirX, dirZ)  (roll start)
 */
export function createFoliage(scene, S, opts) {
  const { R, playR, centerR, colliders, props, seed = 11 } = opts;
  const rng = mulberry32(seed);
  const FP = foliagePalette(S);
  const U = createFoliageUniforms();
  const field = createField({ R, playR, centerR, props, colliders, seed });
  // Decor (Noah 12/7: wildflowers, tall lilies and edge ponds, all three).
  // Ponds: opts.ponds ([{x, z, r}]) wins, so a hand layout can place them;
  // otherwise pick the two most open spots in the outer meadow, far apart,
  // clear of cover and its crowns, and out of the calm center.
  const ponds = opts.ponds ? opts.ponds.map((p) => ({ r: 2.3, ...p })) : [];
  if (!opts.ponds) {
    const cands = [];
    for (let a = 0; a < Math.PI * 2; a += 0.07) {
      for (const f of [0.62, 0.7, 0.78]) {
        const x = Math.cos(a) * R * f;
        const z = Math.sin(a) * R * f;
        // The camera looks along -(x + z), so screen depth is (x + z) / sqrt 2.
        // Tree crowns at the near rim would hide a pond: keep ponds to the
        // sides and the back of the screen.
        if ((x + z) * 0.7071 > R * 0.35 || field.blocked(x, z, 5)) continue;
        let clear = 99;
        for (const c of colliders) clear = Math.min(clear, Math.hypot(c.x - x, c.z - z) - c.r);
        cands.push({ x, z, score: Math.min(clear, 8) + field.noise.n2(x * 0.2, z * 0.2) });
      }
    }
    cands.sort((p, q) => q.score - p.score);
    for (const c of cands) {
      if (ponds.length >= 2) break;
      if (ponds.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < R * 1.1)) continue;
      ponds.push({ x: c.x, z: c.z, r: 2.3 * Math.min(1.25, R / 17) });
    }
  }
  const inPond = (x, z, pad = 0) => ponds.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + pad);
  const root = new THREE.Group();
  root.name = 'foliage';
  scene.add(root);

  // Bushes live on layer 1 (out of the normal-outline pass). Let the sun's
  // shadow camera see that layer so they still cast shadows.
  scene.traverse((o) => {
    if (o.isLight && o.shadow) o.shadow.camera.layers.enable(1);
  });

  const ground = buildGround(S, field, FP, U);
  root.add(ground);

  const dm = new THREE.Object3D();
  const col = new THREE.Color();
  const layers = [];

  // Build one layer: shuffle items (so density can trim uniformly), optionally
  // split into spatial chunks so off-screen chunks are frustum culled.
  function layer(name, geo, mat, items, { chunk = 0, depthWrite = false, cast = false, renderOrder = 2, scale = 1 } = {}) {
    shuffle(rng, items);
    const groups = new Map();
    for (const it of items) {
      const k = chunk ? `${Math.floor(it.x / chunk)},${Math.floor(it.z / chunk)}` : 'all';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(it);
    }
    const meshes = [];
    for (const list of groups.values()) {
      const m = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((it, i) => {
        dm.position.set(it.x, it.y || 0, it.z);
        dm.rotation.set(it.rx || 0, it.rot || 0, it.rz || 0);
        dm.scale.set((it.sx ?? it.s) * scale, (it.sy ?? it.s) * scale, (it.sz ?? it.sx ?? it.s) * scale);
        dm.updateMatrix();
        m.setMatrixAt(i, dm.matrix);
        m.setColorAt(i, col.set(it.c));
      });
      m.computeBoundingSphere();
      m.computeBoundingBox?.();
      m.layers.set(1); // out of the normal-edge outline pass; fades stay clean
      m.receiveShadow = true;
      m.castShadow = cast;
      m.renderOrder = renderOrder;
      m.userData.full = list.length;
      root.add(m);
      meshes.push(m);
    }
    mat.depthWrite = depthWrite;
    layers.push({ name, meshes, count: items.length });
    return meshes;
  }

  const foliageMat = (o) => {
    const m = patchFoliageMaterial(S.material('#ffffff'), U, o);
    m.side = o.side ?? THREE.DoubleSide;
    if (o.vertexColors) m.vertexColors = true;
    return m;
  };
  const pick = (arr, t) => arr[Math.min(arr.length - 1, Math.floor(t * arr.length))];
  const lerpHex = (a, b, t) => '#' + col.set(a).lerp(new THREE.Color(b), t).getHexString();

  // ---- 1. Leaf litter decals in the leaf areas ------------------------------
  if (LAYERS.litter) {
    const items = [];
    const cell = 0.3;
    const ext = R + 6;
    for (let x = -ext; x < ext; x += cell)
      for (let z = -ext; z < ext; z += cell) {
        const px = x + rng() * cell;
        const pz = z + rng() * cell;
        const s = field.sample(px, pz);
        if (s.r > R + 6 || rng() > s.litter ** 1.4 * 0.75 || field.blocked(px, pz)) continue;
        items.push({ x: px, z: pz, y: 0.014 + rng() * 0.004, rot: rng() * 6.3, rx: (rng() - 0.5) * 0.2, s: 0.9 + rng() * 0.7, c: pick(FP.litterLeaf, rng()) });
      }
    const m = S.material('#ffffff');
    if ('flatShading' in m) m.flatShading = false;
    layer('litter', leafGeometry(), m, items, { renderOrder: 1 });
  }

  // ---- 2. Short grass: dense at edges and props, sparse in the middle -------
  {
    const items = [];
    const cell = 0.3;
    const ext = R + 4;
    for (let x = -ext; x < ext; x += cell)
      for (let z = -ext; z < ext; z += cell) {
        const px = x + rng() * cell;
        const pz = z + rng() * cell;
        const s = field.sample(px, pz);
        if (s.r > ext) continue;
        const p = (0.06 + 0.94 * s.lush) * (1 - s.forest * 0.55);
        if (rng() > p || field.blocked(px, pz, 0.15) || inPond(px, pz, 0.1)) continue;
        const h = 0.2 + 0.22 * s.lush + 0.12 * s.prop + rng() * 0.1;
        const shade = Math.min(0.999, s.n2 * 0.7 + rng() * 0.3);
        let c = pick(FP.grass, shade);
        c = lerpHex(c, FP.forest, s.forest * 0.45);
        items.push({ x: px, z: pz, rot: rng() * 6.3, sx: 0.85 + rng() * 0.4, sy: h, c });
      }
    const mat = foliageMat({ sway: 0.1, bend: 0.5, flatten: 1, ao: 0.68, tipTint: FP.grassTip, tipAmt: 0.5 });
    layer('grass', tuftGeometry(rng, { blades: 7, hMin: 0.5, hMax: 1, width: 0.11, spread: 0.12, lean: 0.2 }), mat, items, { chunk: 8 });
  }

  // ---- 3. Tall grass at the border (edge dressing) --------------------------
  {
    const items = [];
    const cell = 0.5;
    const ext = R + 6;
    for (let x = -ext; x < ext; x += cell)
      for (let z = -ext; z < ext; z += cell) {
        const px = x + rng() * cell;
        const pz = z + rng() * cell;
        const s = field.sample(px, pz);
        if (s.r > ext || s.r < playR - 1.4) continue;
        const band = smooth(playR - 1.4, R + 0.3, s.r);
        const p = band * (0.45 + 0.55 * s.n1) * (1 - s.path) + s.prop * 0.1;
        if (rng() > p || field.blocked(px, pz, 0.05) || inPond(px, pz, 0.2)) continue;
        items.push({ x: px, z: pz, rot: rng() * 6.3, sx: 0.9 + rng() * 0.5, sy: 0.65 + band * 0.45 + rng() * 0.25, c: lerpHex(pick(FP.tall, rng()), FP.forest, s.forest * 0.35) });
      }
    const mat = foliageMat({ sway: 0.16, bend: 0.65, flatten: 1, ao: 0.5, tipTint: FP.tallTip, tipAmt: 0.3, fade: true });
    layer('tallGrass', tuftGeometry(rng, { blades: 9, hMin: 0.6, hMax: 1, width: 0.07, spread: 0.18, lean: 0.24, segs: 4 }), mat, items, { chunk: 10 });
  }

  // ---- 4. Ferns around props and in the edge band ---------------------------
  if (LAYERS.ferns) {
    const pts = poisson(rng, {
      minR: centerR + 2.5, maxR: R + 4, minDist: 0.7, tries: 9000,
      accept: (x, z) => {
        const s = field.sample(x, z);
        const p = Math.max(s.prop * 0.95, s.edge * 0.45 * s.n1 * 2) * (1 - s.path);
        return rng() < p && !field.blocked(x, z, 0.4);
      },
    });
    const items = pts.map((p) => {
      const s = field.sample(p.x, p.z);
      // Inside the fighting space ferns stay smaller and lighter so they read as ground, not cover.
      const open = 1 - s.edge;
      return { x: p.x, z: p.z, rot: rng() * 6.3, s: (0.45 + rng() * 0.25 + s.prop * 0.12 + s.edge ** 2 * 0.3) * (1 - open * 0.3), c: lerpHex(pick(FP.fern, rng()), FP.grass[1], open * 0.45) };
    });
    const mat = foliageMat({ sway: 0.08, bend: 0.5, flatten: 0.7, ao: 0.55, tipTint: FP.grassTip, tipAmt: 0.15, fade: true });
    layer('ferns', fernGeometry(rng), mat, items);
  }

  // ---- 5. Bushes: undergrowth ring at the border, a few near props ----------
  if (LAYERS.bushes) {
    const pts = poisson(rng, {
      // Grouped, not evenly spread: bushes gather in a few thickets with open
      // gaps of tall grass and ferns between them.
      minR: R - 1.4, maxR: R + 3, minDist: 1.45, tries: 4000,
      accept: (x, z) => field.noise.fbm(x * 0.13 + 3, z * 0.13 - 8) > 0.53 && !field.blocked(x, z, 0.4) && field.sample(x, z).path < 0.3,
    });
    const near = poisson(rng, {
      minR: centerR + 3, maxR: R - 1.8, minDist: 2.5, tries: 1500,
      accept: (x, z) => {
        const s = field.sample(x, z);
        return s.prop > 0.2 && s.prop < 0.5 && s.edge > 0.35 && rng() < 0.3 && !field.blocked(x, z, 1.25) && s.path < 0.2;
      },
    });
    const items = [...pts, ...near].map((p) => ({ x: p.x, z: p.z, rot: rng() * 6.3, sx: 0.7 + rng() * 0.75, sy: 0.85 + rng() * 0.3, c: pick(FP.bush, rng()) }));
    const mat = foliageMat({ sway: 0.035, bend: 0.28, flatten: 0.3, ao: 0.72, tipTint: FP.bushTip, tipAmt: 0.28, drop: false, upNormal: false, fade: true, cutout: true, shrink: true, side: THREE.FrontSide });
    // Two shapes so the undergrowth never looks stamped.
    const half = Math.ceil(items.length / 2);
    layer('bushes', bushGeometry(rng, { lobes: 5 }), mat, items.slice(0, half), { depthWrite: true, cast: true, renderOrder: 0 });
    layer('bushes', bushGeometry(rng, { lobes: 4 }), mat, items.slice(half), { depthWrite: true, cast: true, renderOrder: 0 });
  }

  // ---- 6. Flowers in natural clumps (cool and pale only) --------------------
  const flowerSpots = [];
  // Every flower and lily, for petals that puff up when something brushes them.
  const flowerPts = [];
  {
    const meadow = true;
    const kinds = ['daisy', 'bell', 'lavender', 'star'];
    const byKind = Object.fromEntries(kinds.map((k) => [k, []]));
    const centers = poisson(rng, {
      minR: centerR + 3, maxR: R + 1.5, minDist: meadow ? 1.4 : 1.7, tries: 4000,
      accept: (x, z) => {
        const s = field.sample(x, z);
        return rng() < s.lush ** 1.3 * (meadow ? 1.6 : 1.25) && s.path < 0.2 && !field.blocked(x, z, 0.3) && !inPond(x, z, 0.5);
      },
    });
    for (const c of centers) {
      const s = field.sample(c.x, c.z);
      const kind = kinds[Math.floor(field.noise.n2(c.x * 0.35 + 9, c.z * 0.35) * 3.999)];
      flowerSpots.push({ x: c.x, z: c.z, r: c.r });
      const n = meadow ? 8 + Math.floor(rng() * 8 + s.lush * 8) : 4 + Math.floor(rng() * 5 + s.lush * 4);
      for (let i = 0; i < n; i++) {
        const x = c.x + gauss(rng) * (meadow ? 0.9 : 0.65);
        const z = c.z + gauss(rng) * (meadow ? 0.9 : 0.65);
        if (field.blocked(x, z, 0.05) || inPond(x, z, 0.15)) continue;
        const v = 0.9 + rng() * 0.1;
        byKind[kind].push({ x, z, rot: rng() * 6.3, s: (0.3 + rng() * 0.16 + s.edge * 0.08) * (meadow ? 1.35 : 1), c: '#' + col.setRGB(v, v, v).getHexString() });
        flowerPts.push({ x, z, c: FP.flowers[kind] });
      }
    }
    for (const k of kinds) {
      const mat = foliageMat({ sway: 0.1, bend: 0.5, flatten: 1, ao: 0.8, vertexColors: true });
      layer('flowers-' + k, flowerGeometry(k, FP), mat, byKind[k]);
    }
  }

  {
    // Tall lilies in drifts at the edge and around props; none in the middle.
    const variants = [[FP.flowers.daisy, FP.flowerCenter], ['#d3c7f4', '#f1ecc8']];
    const items = [[], []];
    const centers = poisson(rng, {
      minR: centerR + 5, maxR: R + 1, minDist: 2.2, tries: 4000,
      accept: (x, z) => {
        const s = field.sample(x, z);
        return rng() < (s.edge ** 1.5 + s.prop * 0.6) * 0.9 && !field.blocked(x, z, 0.4) && !inPond(x, z, 0.8);
      },
    });
    for (const c of centers) {
      flowerSpots.push({ x: c.x, z: c.z, r: c.r });
      const v = field.noise.n2(c.x * 0.3, c.z * 0.3) > 0.55 ? 1 : 0;
      const n = 3 + Math.floor(rng() * 5);
      for (let i = 0; i < n; i++) {
        const x = c.x + gauss(rng) * 0.7;
        const z = c.z + gauss(rng) * 0.7;
        if (field.blocked(x, z, 0.1) || inPond(x, z, 0.2)) continue;
        items[v].push({ x, z, rot: rng() * 6.3, s: 0.6 + rng() * 0.3, c: '#ffffff' });
        flowerPts.push({ x, z, c: variants[v][0] });
      }
    }
    variants.forEach(([pc, cc], k) => {
      const mat = foliageMat({ sway: 0.08, bend: 0.55, flatten: 1, ao: 0.75, vertexColors: true, fade: true });
      layer('lilies-' + k, lilyGeometry(rng, pc, cc, FP), mat, items[k]);
    });
  }
  let pondLife = null;
  if (ponds.length) {
    // Small ponds with lily pads and water lilies. Water, ripples, glints
    // and dragonflies live in pond.js.
    pondLife = createPondLife(root, S, U, ponds, seed + 101);
    const prng = mulberry32(seed + 202);
    const reeds = [];
    const pebbles = [];
    for (const p of ponds) {
      // Reeds on the back bank (screen up is -(x + z)), so they never hide water.
      const back = Math.atan2(-1, -1);
      for (let i = 0; i < 4; i++) {
        const a = back + (i - 1.5) * 0.55 + (prng() - 0.5) * 0.3;
        const d = p.r * (0.98 + prng() * 0.12);
        reeds.push({ x: p.x + Math.cos(a) * d, z: p.z + Math.sin(a) * d, rot: prng() * 6.3, s: 0.8 + prng() * 0.35, c: '#ffffff' });
      }
      // Pebbles on the front and side banks.
      for (let i = 0; i < 3; i++) {
        const a = back + Math.PI + (i - 1) * 0.9 + (prng() - 0.5) * 0.4;
        const d = p.r * (1.0 + prng() * 0.06);
        pebbles.push({ x: p.x + Math.cos(a) * d, z: p.z + Math.sin(a) * d, rot: prng() * 6.3, s: 0.9 + prng() * 0.4, c: '#ffffff' });
      }
    }
    layer('reeds', reedGeometry(prng), foliageMat({ sway: 0.12, bend: 0.6, flatten: 1, ao: 0.8, vertexColors: true, fade: true }), reeds);
    layer('pebbles', pebbleGeometry(prng), foliageMat({ sway: 0, bend: 0, flatten: 0, ao: 1, drop: false, vertexColors: true }), pebbles, { renderOrder: 1, depthWrite: true });
    const pads = [];
    const blooms = [[], []];
    for (const p of ponds) {
      for (let i = 0; i < 14; i++) {
        const a = rng() * Math.PI * 2;
        const d = Math.sqrt(rng()) * p.r * 0.75;
        const x = p.x + Math.cos(a) * d;
        const z = p.z + Math.sin(a) * d;
        const s = 0.7 + rng() * 0.6;
        pads.push({ x, z, y: 0.03, rot: rng() * 6.3, s, c: '#ffffff' });
        if (rng() < 0.45) blooms[rng() < 0.6 ? 0 : 1].push({ x: x + 0.05, z, y: 0.035, rot: rng() * 6.3, s: 0.9 + rng() * 0.4, c: '#ffffff' });
      }
      flowerSpots.push({ x: p.x, z: p.z, r: Math.hypot(p.x, p.z) });
    }
    const plain = (o) => foliageMat({ sway: 0, bend: 0, flatten: 0, ao: 1, drop: false, vertexColors: true, ...o });
    layer('lilypads', lilyPadGeometry(FP), plain({}), pads, { renderOrder: 1 });
    layer('waterlily-0', waterBloomGeometry('#f7f8ff', '#eef0c0'), plain({}), blooms[0]);
    layer('waterlily-1', waterBloomGeometry('#e3d7f6', '#eef0c0'), plain({}), blooms[1]);
  }

  // ---- 7. Clover patches and tiny mushrooms ---------------------------------
  if (LAYERS.clover) {
    const items = [];
    const centers = poisson(rng, {
      minR: centerR + 0.5, maxR: R + 2, minDist: 1.4, tries: 4000,
      accept: (x, z) => {
        const s = field.sample(x, z);
        return rng() < Math.max(s.moss * 0.9, s.lush * 0.4) && s.path < 0.4;
      },
    });
    for (const c of centers) {
      const n = 5 + Math.floor(rng() * 7);
      for (let i = 0; i < n; i++) {
        const x = c.x + gauss(rng) * 0.7;
        const z = c.z + gauss(rng) * 0.7;
        if (field.blocked(x, z)) continue;
        items.push({ x, z, rot: rng() * 6.3, s: 0.9 + rng() * 0.6, c: pick(FP.clover, rng()) });
      }
    }
    const mat = foliageMat({ sway: 0.03, bend: 0.15, flatten: 0.3, ao: 0.8, tipTint: FP.grassTip, tipAmt: 0.0 });
    layer('clover', cloverGeometry(rng), mat, items);
  }
  if (LAYERS.mushrooms) {
    const items = [];
    const centers = poisson(rng, {
      minR: centerR + 3, maxR: R + 3, minDist: 1.6, tries: 3000,
      accept: (x, z) => {
        const s = field.sample(x, z);
        return rng() < s.prop * 0.55 + s.forest * 0.25 && s.path < 0.3;
      },
    });
    for (const c of centers) {
      const n = 2 + Math.floor(rng() * 4);
      const cap = pick(FP.mushCap, rng());
      for (let i = 0; i < n; i++) {
        const x = c.x + gauss(rng) * 0.3;
        const z = c.z + gauss(rng) * 0.3;
        if (field.blocked(x, z, 0.02)) continue;
        items.push({ x, z, rot: rng() * 6.3, rx: (rng() - 0.5) * 0.3, rz: (rng() - 0.5) * 0.3, s: 0.7 + rng() * 0.8, c: cap });
      }
    }
    const mat = foliageMat({ sway: 0, bend: 0.1, flatten: 0.2, ao: 0.85, drop: false, vertexColors: true, upNormal: false, side: THREE.FrontSide });
    layer('mushrooms', mushroomGeometry(FP), mat, items);
  }

  // ---- 8. Hanging vines from the trees at the border ------------------------
  if (LAYERS.vines) {
    const items = [];
    for (const p of field.ring) {
      if (!p.crownY || Math.hypot(p.x, p.z) > R + 4.5) continue;
      if (p.tree === 'pine') continue;
      const n = 2 + Math.floor(rng() * 3);
      const inward = Math.atan2(-p.z, -p.x);
      for (let i = 0; i < n; i++) {
        const a = inward + (rng() - 0.5) * 2.2;
        const d = (p.crownR || 1) * (0.55 + rng() * 0.3);
        items.push({ x: p.x + Math.cos(a) * d, z: p.z + Math.sin(a) * d, y: p.crownY, rot: rng() * 6.3, sx: 1, sy: 0.7 + rng() * 0.9, c: '#ffffff' });
      }
    }
    const mat = foliageMat({ sway: 0.14, bend: 0.3, flatten: 0, ao: 0.85, drop: false, vertexColors: true, fade: true });
    layer('vines', vineGeometry(rng, FP), mat, items, { renderOrder: 2 });
  }

  const ambient = createAmbient(root, S, field, FP, U, rng, flowerSpots, flowerPts);
  const petals = createPetals(root, S, U, flowerPts, seed + 303);
  const critters = createCritters(root, S, U, { R, isFree: (x, z) => !field.blocked(x, z, 0.8) && !inPond(x, z, 0.4), seed: seed + 404 });

  // ---- Runtime state ----------------------------------------------------------
  const movers = [];
  let impulseIdx = 0;
  const trails = new Map();
  let level = opts.level || savedFoliageLevel();
  const camDir = new THREE.Vector3();

  function setDensity(lv) {
    if (!FOLIAGE_LEVELS[lv]) return;
    level = lv;
    localStorage.setItem(STORE, lv);
    const f = FOLIAGE_LEVELS[lv];
    for (const L of layers) {
      // Bushes and vines are structure, not texture: thin them less.
      const k = L.name === 'bushes' || L.name === 'vines' ? Math.max(f, 0.75) : f;
      for (const m of L.meshes) m.count = Math.ceil(m.userData.full * k);
    }
    ambient.setDensity(f);
    pondLife?.setDensity(f);
    petals.setDensity(f);
    critters.setDensity(f);
  }
  setDensity(level);

  function impulse(x, z, radius = 2.5) {
    U.uImpulses.value[impulseIdx].set(x, z, U.uTime.value, radius);
    impulseIdx = (impulseIdx + 1) % MAX_IMPULSES;
    // Slams, charged-shot impacts and charged-arrow trails throw up petals.
    petals.burst(x, z, Math.min(1.6, radius * 0.6), Math.round(Math.min(10, 2 + radius * 2)), 1 + radius * 0.25);
    critters.startle(x, z, 2 + radius * 2);
  }

  return {
    root,
    field,
    ponds,
    critters,
    uniforms: U,
    levels: Object.keys(FOLIAGE_LEVELS),
    get level() {
      return level;
    },
    setDensity,
    impulse,
    kick(x, z, dx, dz, n) {
      const s = field.sample(x, z);
      const count = n ?? Math.round(2 + s.lush * 5 + s.litter * 3);
      if (count > 0) ambient.kick(x, z, dx, dz, count);
    },
    beginFrame() {
      movers.length = 0;
    },
    // radius: how far plants are pushed; strength ~1 for a character.
    // trail: id for something fast (a charged arrow) that should flatten a path.
    addMover(x, z, radius, strength = 1, trail = null) {
      if (movers.length >= MAX_MOVERS) return;
      movers.push({ x, z, r: radius, s: strength, trail });
    },
    update(dt, t, camera) {
      U.uTime.value = t;
      // Wind (direction, gusts) is advanced by updateWind in src/wind.js.
      const gust = U.uGust.value;
      const wd = U.uWindDir.value;

      const live = new Set();
      U.uMoverCount.value = movers.length;
      movers.forEach((m, i) => {
        U.uMovers.value[i].set(m.x, m.z, m.r, m.s);
        if (m.trail != null) {
          live.add(m.trail);
          const last = trails.get(m.trail);
          if (!last || Math.hypot(last.x - m.x, last.z - m.z) > 1.4) {
            impulse(m.x, m.z, 1.1);
            trails.set(m.trail, { x: m.x, z: m.z });
          }
        }
      });
      for (const k of trails.keys()) if (!live.has(k)) trails.delete(k);

      if (camera) {
        camera.getWorldDirection(camDir).negate();
        U.uCamDir.value.copy(camDir);
      }
      ambient.update(dt, t, movers, wd.x, wd.y, gust);
      pondLife?.update(dt, t, movers);
      petals.update(dt, t, movers, wd.x, wd.y, gust);
      critters.update(dt, t, movers);
    },
    stats() {
      return Object.fromEntries(layers.map((L) => [L.name, L.meshes.reduce((n, m) => n + m.count, 0)]));
    },
  };
}
