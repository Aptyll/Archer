import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { segFor } from './styles.js';
import { hash3 } from './rng.js';
import { createFoliage } from './foliage/index.js';
import { applyCutaway } from './foliage/cutaway.js';
import { rockGeometry } from './foliage/rocks.js';
import { QUALITY } from './quality.js';
import { coverPieces, LAYOUTS, COVER, GLADE_R, PLAY_R, CENTER_R, stage as toWorld } from './layout.js';
import { makeCoverTree, makeElderTree, createTreeRing, speciesFor, treeCrown, addRustle, swayCrown } from './trees.js';
import { mulberry32 } from './rng.js';

// The arena's size lives with the layout (src/layout.js), which tools can read without a browser.
export { GLADE_R, PLAY_R, CENTER_R };
// How bright the fireflies glow. 1 by day; the time of day raises it toward dusk (src/mood.js).
export const FIREFLIES = { glow: 1 };

// Displace vertices by a position hash so shared seam vertices move together.
function jitter(geo, amt, { minY = -Infinity, yScale = 1 } = {}) {
  if (!amt) return geo;
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    if (v.y < minY) continue;
    const h = hash3(v.x, v.y, v.z);
    p.setXYZ(i, v.x + (h[0] - 0.5) * amt, v.y + (h[1] - 0.5) * amt * yScale, v.z + (h[2] - 0.5) * amt);
  }
  geo.computeVertexNormals();
  return geo;
}

function shadowAll(obj, cast = true, receive = true) {
  obj.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = cast;
      o.receiveShadow = receive;
    }
  });
  return obj;
}


// Merge every mesh under `group` into one mesh per material (world transforms
// baked in). Used for everything static (forest ring, mushrooms, stumps, rocks):
// each separate mesh is drawn up to three times per frame (shadow map, color,
// outline normals), so many small meshes cost far more than their triangles.
function bakeStatic(group, parent) {
  group.updateMatrixWorld(true);
  const byMat = new Map();
  const add = (mat, g) => {
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat).push(g);
  };
  group.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!Array.isArray(o.material)) return add(o.material, g);
    // One material per geometry group (stump bark and top): split the vertex
    // ranges so each part joins the merged mesh of its own material.
    for (const { start, count, materialIndex } of g.groups) {
      const part = new THREE.BufferGeometry();
      for (const [k, at] of Object.entries(g.attributes)) {
        const n = at.itemSize;
        part.setAttribute(k, new THREE.BufferAttribute(at.array.slice(start * n, (start + count) * n), n));
      }
      add(o.material[materialIndex], part);
    }
    g.dispose();
  });
  for (const [mat, geos] of byMat) {
    const m = new THREE.Mesh(mergeGeometries(geos), mat);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    geos.forEach((g) => g.dispose());
  }
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.25)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Muted, pale caps: decoration must never read like a purple slime.
const MUSH_CAP = '#d6cde6';
const MUSH_DOT = '#f5f2fa';

// def: a world from src/worlds.js. Without one (or without `cover`) this is the glade.
export function buildWorld(scene, S, M, rng, def = {}) {
  const P = S.palette;
  const seg = segFor(S);
  const colliders = [];
  const animated = [];
  const root = new THREE.Group();
  scene.add(root);
  const dm = new THREE.Object3D();
  const spots = [];

  const tryPlace = (minR, maxR, minDist, n, onPlace, maxTries = 600) => {
    let tries = 0;
    while (n > 0 && tries++ < maxTries) {
      const a = rng() * Math.PI * 2;
      const r = minR + Math.sqrt(rng()) * (maxR - minR);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < minDist + s.r)) continue;
      spots.push({ x, z, r: minDist * 0.5 });
      onPlace(x, z, a, r);
      n--;
    }
  };

  // ---- Ground ----------------------------------------------------------------
  // The ground itself (moss, paths, leaf litter, forest floor) is painted by the
  // foliage module, which also owns grass, flowers, ferns, bushes and vines.
  // Burn the random numbers the old ground patches used, so cover pieces keep
  // the exact layout players already know.
  for (let i = 0; i < 70; i++) rng();
  spots.push({ x: 0, z: 0, r: 3.6 });
  const props = [];

  // ---- Builders ----------------------------------------------------------------
  const capGeo = (() => {
    const g = new THREE.SphereGeometry(1, seg(14), seg(8), 0, Math.PI * 2, 0, Math.PI / 2);
    g.scale(1, 0.62, 1);
    return g;
  })();
  const stemGeo = new THREE.CylinderGeometry(0.42, 0.55, 1, seg(8));
  stemGeo.translate(0, 0.5, 0);
  const dotGeo = new THREE.SphereGeometry(0.17, seg(6), seg(4));
  const makeMushroom = (s) => {
    const g = new THREE.Group();
    const stem = new THREE.Mesh(stemGeo, M(P.mushStem));
    stem.scale.set(s * 0.5, s * 1.1, s * 0.5);
    const cap = new THREE.Mesh(capGeo, M(MUSH_CAP));
    cap.scale.setScalar(s * 0.75);
    cap.position.y = s * 1.05;
    g.add(stem, cap);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const d = new THREE.Mesh(dotGeo, M(MUSH_DOT));
      const k = i === 3 ? 0 : 0.5;
      d.position.set(Math.cos(a) * k * s * 0.75, s * 1.05 + (i === 3 ? 0.45 : 0.36) * s * 0.75, Math.sin(a) * k * s * 0.75);
      d.scale.set(s * 0.7, s * 0.3, s * 0.7);
      g.add(d);
    }
    g.rotation.set((rng() - 0.5) * 0.3, rng() * 6, (rng() - 0.5) * 0.3);
    shadowAll(g);
    return g;
  };
  // Static glade props (mushrooms, stumps, rocks) collect here and are baked into
  // one mesh per material after placement.
  const staticProps = new THREE.Group();
  // Mushrooms are gone (Noah, 12/6: decor is flowers and lilies only). Clusters
  // still consume their random numbers so the rest of the layout keeps its place.
  const mushCluster = (x, z, n) => {
    for (let i = 0; i < n * 6; i++) rng();
  };


  // ---- Forest ring (static, baked) -------------------------------------------
  const forest = new THREE.Group();
  const ring = createTreeRing(S);
  // As many trees as keep the ring as dense as it was around the first, 17 m glade (90 trees).
  const ringCount = Math.round(90 * ((GLADE_R + 14) ** 2 - (GLADE_R + 1.2) ** 2) / (31 ** 2 - 18.2 ** 2));
  tryPlace(GLADE_R + 1.2, GLADE_R + 14, 2.0, ringCount, (x, z, a, r) => {
    const kind = S.treeKinds[Math.floor(rng() * S.treeKinds.length)];
    const sc = 1.15 + rng() * 0.6 + (r - GLADE_R) * 0.03;
    const species = speciesFor(kind, x, z);
    ring.add(species, x, z, sc, rng() * Math.PI * 2);
    props.push({ x, z, r: 0.22 * sc, kind: 'ring', tree: species === 'pine' ? 'pine' : kind, scale: sc, ...treeCrown(species, sc, x, z) });
  }, 3000);
  // Edge bushes now come from the foliage module (they bend and fade). This pass
  // only reserves their spots and keeps the random sequence, so the layout of
  // everything placed after it stays the same.
  tryPlace(GLADE_R - 1.0, GLADE_R + 1.2, 1.2, 40, () => {
    rng(); // scale
    const n = 2 + Math.floor(rng() * 2);
    for (let i = 0; i < n * 2; i++) rng(); // lobes
    rng(); // rotation
  }, 2000);
  // Mushrooms tucked along the edge.
  for (let i = 0; i < 12; i++) {
    const a = rng() * Math.PI * 2;
    const r = GLADE_R - 1.5 + rng() * 1.5;
    mushCluster(Math.cos(a) * r, Math.sin(a) * r, 2 + Math.floor(rng() * 3), forest);
  }
  // The old fairy ring around the spawn read as a stiff circle (Noah, 12/6), so
  // it is gone. Burn its random numbers so everything placed later keeps its spot.
  for (let i = 0; i < 13 * 5; i++) rng();
  bakeStatic(forest, root);

  // ---- Cover pieces in the glade (colliders) ---------------------------------
  // Placed by hand: src/layout.js says where each piece stands and what it is for.
  const makeStump = (s) => {
    const g = new THREE.Group();
    const stump = new THREE.Mesh(jitter(new THREE.CylinderGeometry(s, s * 1.2, s * 1.1, seg(12)), S.jitter * 0.4, { minY: s * 0.5 }), [M(P.stump), M(P.stumpTop), M(P.stump)]);
    stump.position.y = s * 0.55;
    const ringGeo = new THREE.RingGeometry(s * 0.45, s * 0.55, seg(18));
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, M(P.stump));
    ring.position.y = s * 1.105;
    g.add(stump, ring);
    // Roots.
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + rng();
      const root2 = new THREE.Mesh(new THREE.ConeGeometry(s * 0.28, s * 0.9, seg(6)), M(P.stump));
      root2.position.set(Math.cos(a) * s * 1.05, s * 0.12, Math.sin(a) * s * 1.05);
      root2.rotation.set(0, -a, Math.PI / 2 + 0.35);
      root2.rotation.order = 'YZX';
      g.add(root2);
    }
    return shadowAll(g);
  };
  // A fallen trunk lying along its axis: bark, two cut ends, and a broken branch stub.
  const makeLog = (len, c) => {
    const g = new THREE.Group();
    const r = c.r;
    const bark = new THREE.Mesh(jitter(new THREE.CylinderGeometry(r * 0.92, r, len, seg(12), 4), S.jitter * 0.35), [M(P.stump), M(P.stumpTop), M(P.stumpTop)]);
    bark.rotation.z = Math.PI / 2;
    bark.position.y = r * 0.9;
    const stub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.22, r * 0.3, r * 1.3, seg(6)), [M(P.stump), M(P.stumpTop), M(P.stump)]);
    stub.position.set(len * 0.18, r * 1.75, -r * 0.2);
    stub.rotation.set(-0.5, 0, 0.3);
    g.add(bark, stub);
    // The mesh lies along local x; turn it onto the log's axis.
    g.rotation.y = Math.atan2(-c.az, c.ax);
    return shadowAll(g);
  };
  const canopies = [];
  // Mossy boulders are vertex colored and merged into one mesh.
  const rockParts = [];
  // ?layout=ring or ?layout=giant previews another candidate layout.
  const layoutName = new URLSearchParams(location.search).get('layout');
  let elder = null;
  for (const c of coverPieces(def.cover || LAYOUTS[layoutName]?.cover || COVER)) {
    const { x, z, r, h, kind, size } = c;
    if (kind === 'elder') {
      // The elder tree: the whole of it cuts away around characters like a cover tree.
      elder = makeElderTree(S);
      elder.g.position.set(x, 0, z);
      elder.x = x;
      elder.z = z;
      elder.r = r;
      root.add(elder.g);
      canopies.push(elder.g);
      const crown = elder.crown;
      animated.push((t) => swayCrown(crown, x, z, 1.7, t * 0.6));
    } else if (kind === 'tree') {
      const { g, crown } = makeCoverTree(S, c.species, size, x, z);
      g.position.set(x, 0, z);
      g.rotation.y = c.rot ?? 0;
      root.add(g);
      canopies.push(g); // whole tree: tall trunks cut away too
      const ph = rng() * 10;
      animated.push((t) => swayCrown(crown, x, z, ph, t));
    } else if (kind === 'stump') {
      const g = makeStump(size);
      g.position.set(x, 0, z);
      staticProps.add(g);
    } else if (kind === 'log') {
      const g = makeLog(size, c.circles[0]);
      g.position.set(x, 0, z);
      staticProps.add(g);
    } else {
      const g = rockGeometry(size, c.rot ?? 0, x * 1.37 + z * 0.71);
      g.translate(x, 0, z);
      rockParts.push(g);
    }
    // One circle for a round piece, a row of them for a log. `sight` marks the tall
    // pieces that block the archer's view (fog of war).
    colliders.push(...c.circles);
    // Foliage grows around props: for a log, around its ends and its middle.
    const n = c.circles.length;
    for (const i of n > 1 ? [0, n >> 1, n - 1] : [0]) props.push({ x: c.circles[i].x, z: c.circles[i].z, r: c.circles[i].r, kind: kind === 'elder' ? 'tree' : kind, tree: c.species, scale: size });
  }
  if (rockParts.length) {
    const rockMat = S.material('#ffffff');
    rockMat.vertexColors = true;
    const rocks = new THREE.Mesh(mergeGeometries(rockParts), rockMat);
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    root.add(rocks);
  }
  bakeStatic(staticProps, root);

  // ---- Foliage: ground, grass, flowers, ferns, bushes, vines, ambient life ----
  // Placement scales with GLADE_R, so a bigger arena only needs a new radius.
  const foliage = createFoliage(scene, S, { R: GLADE_R, playR: PLAY_R, centerR: def.centerR || CENTER_R, colliders, props, seed: def.seed || 11 });
  // Cover-tree crowns cut away wherever they would hide a character.
  for (const c of canopies) {
    applyCutaway(c, foliage.uniforms);
    addRustle(c);
  }
  const ringTrees = ring.build(root, foliage.uniforms);
  animated.push(ringTrees.update);

  // ---- Fireflies --------------------------------------------------------------
  const NFF = 80;
  const ffPos = new Float32Array(NFF * 3);
  const ffCol = new Float32Array(NFF * 3);
  const ffData = [];
  for (let i = 0; i < NFF; i++) {
    const a = rng() * Math.PI * 2;
    const r = 6 + Math.sqrt(rng()) * (GLADE_R + 4 - 6);
    ffData.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, y: 0.6 + rng() * 2.2, ph: rng() * 20, sp: 0.4 + rng() * 0.6, rad: 0.4 + rng() * 0.9 });
  }
  const ffGeo = new THREE.BufferGeometry();
  ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
  ffGeo.setAttribute('color', new THREE.BufferAttribute(ffCol, 3));
  const ffMat = new THREE.PointsMaterial({
    size: 22 * QUALITY.dpr(innerWidth, innerHeight), // in render pixels: 2x on desktop, as before
    sizeAttenuation: false,
    map: glowTexture(),
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const fireflies = new THREE.Points(ffGeo, ffMat);
  fireflies.frustumCulled = false;
  fireflies.layers.set(1);
  fireflies.renderOrder = 5;
  root.add(fireflies);
  const ffBase = new THREE.Color(P.firefly);
  animated.push((t) => {
    ffData.forEach((d, i) => {
      const tt = t * d.sp + d.ph;
      ffPos[i * 3] = d.x + Math.sin(tt) * d.rad + Math.sin(tt * 2.3) * 0.2;
      ffPos[i * 3 + 1] = d.y + Math.sin(tt * 1.7) * 0.3;
      ffPos[i * 3 + 2] = d.z + Math.cos(tt * 0.8) * d.rad;
      const b = Math.pow(0.5 + 0.5 * Math.sin(t * 2.2 + d.ph * 3), 3) * 1.6 * FIREFLIES.glow;
      ffCol[i * 3] = ffBase.r * b;
      ffCol[i * 3 + 1] = ffBase.g * b;
      ffCol[i * 3 + 2] = ffBase.b * b;
    });
    ffGeo.attributes.position.needsUpdate = true;
    ffGeo.attributes.color.needsUpdate = true;
  });

  return {
    root,
    colliders,
    props,
    foliage,
    elder,
    update(t) {
      for (const f of animated) f(t);
    },
  };
}

// The place the run is in. The game holds one stage for its whole life: `colliders` is
// one array that every system keeps a reference to, and `load(def)` swaps what stands
// in it for another world (src/worlds.js). A world is built the first time it is
// visited and kept, so flying back to one costs nothing.
export function createStage(scene, S, M, first) {
  const built = new Map();
  let cur = null;
  const stage = {
    colliders: [],
    foliage: null,
    elder: null,
    def: null,
    start: { x: 0, z: 0 },
    // True when `def` is not built yet: loading it will take a moment.
    isNew: (def) => !built.has(def.id),
    load(def) {
      if (cur && stage.def === def) return stage;
      let w = built.get(def.id);
      if (!w) {
        // The glade keeps the seed it always had, so its forest stays where players know it.
        w = buildWorld(scene, S, M, mulberry32(def.seed || 1337), def);
        built.set(def.id, w);
      }
      if (cur) {
        cur.root.visible = false;
        cur.foliage.root.visible = false;
      }
      cur = w;
      w.root.visible = true;
      w.foliage.root.visible = true;
      stage.colliders.length = 0;
      stage.colliders.push(...w.colliders);
      stage.foliage = w.foliage;
      stage.elder = w.elder;
      stage.def = def;
      const st = def.start ? toWorld(def.start.u, def.start.v) : { x: 0, z: 0 };
      stage.start.x = st.x;
      stage.start.z = st.z;
      return stage;
    },
    update(t) {
      cur.update(t);
    },
  };
  return stage.load(first);
}
