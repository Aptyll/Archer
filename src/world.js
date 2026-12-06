import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { segFor } from './styles.js';
import { hash3 } from './rng.js';
import { createFoliage } from './foliage/index.js';
import { applyCutaway } from './foliage/cutaway.js';

export const GLADE_R = 17;
export const PLAY_R = GLADE_R - 1.4;
export const CENTER_R = 2.4;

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

export function buildWorld(scene, S, M, rng) {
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
  const makeTree = (kind, scale, big) => {
    const g = new THREE.Group();
    const crown = new THREE.Group();
    const lolli = kind === 'lolli' || kind === 'blossom';
    const trunkH = lolli ? 1.6 : 1.0;
    const tr = big ? 0.32 : 0.2;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(tr * 0.75, tr, trunkH, seg(8)), M(P.wood));
    trunk.position.y = trunkH / 2;
    g.add(trunk);
    crown.position.y = trunkH;
    g.add(crown);
    const c1 = big ? P.leaf : P.canopy;
    const c2 = big ? P.leaf2 : P.canopy2;
    if (kind === 'pine') {
      [1.3, 1.0, 0.7].forEach((r, i) => {
        const c = new THREE.Mesh(jitter(new THREE.ConeGeometry(r, 1.2, seg(9)), S.jitter * 0.6), M(i === 1 ? c2 : c1));
        c.position.y = 0.4 + i * 0.65;
        crown.add(c);
      });
    } else if (kind === 'ico') {
      const a = new THREE.Mesh(jitter(new THREE.IcosahedronGeometry(1.25, 0), S.jitter), M(c1));
      a.position.y = 0.9;
      const b = new THREE.Mesh(jitter(new THREE.IcosahedronGeometry(0.75, 0), S.jitter), M(c2));
      b.position.set(0.55, 1.55, 0.2);
      crown.add(a, b);
    } else if (kind === 'puff') {
      [
        [0, 0.9, 0, 1.05, c1],
        [0.7, 0.75, 0.25, 0.7, c1],
        [-0.6, 0.8, -0.2, 0.75, c1],
        [0.1, 1.6, 0.05, 0.75, c2],
      ].forEach(([x, y, z, r, c]) => {
        const s = new THREE.Mesh(new THREE.SphereGeometry(r, seg(16), seg(12)), M(c));
        s.position.set(x, y, z);
        crown.add(s);
      });
    } else {
      const col = kind === 'blossom' ? c2 : c1;
      const s = new THREE.Mesh(new THREE.SphereGeometry(1.15, seg(18), seg(14)), M(col));
      s.position.y = 0.85;
      s.scale.set(1, 0.92, 1);
      const s2 = new THREE.Mesh(new THREE.SphereGeometry(0.55, seg(14), seg(10)), M(col));
      s2.position.set(0.75, 0.45, 0.35);
      crown.add(s, s2);
    }
    g.scale.setScalar(scale);
    shadowAll(g);
    return { g, crown };
  };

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
    const cap = new THREE.Mesh(capGeo, M(P.mushCap));
    cap.scale.setScalar(s * 0.75);
    cap.position.y = s * 1.05;
    g.add(stem, cap);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const d = new THREE.Mesh(dotGeo, M(P.mushDot));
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
  const mushCluster = (x, z, n, parent = staticProps) => {
    for (let i = 0; i < n; i++) {
      const m = makeMushroom(0.18 + rng() * 0.2);
      m.position.set(x + (rng() - 0.5) * 0.9, 0, z + (rng() - 0.5) * 0.9);
      parent.add(m);
    }
  };

  const rockGeo = () => {
    if (S.rockKind === 'pebble') {
      const g = new THREE.SphereGeometry(1, seg(14), seg(10));
      g.scale(1, 0.7, 1);
      return g;
    }
    const g = new THREE.DodecahedronGeometry(1, 0);
    return S.rockKind === 'facet' ? jitter(g, 0.35) : g;
  };

  // ---- Forest ring (static, baked) -------------------------------------------
  const forest = new THREE.Group();
  tryPlace(GLADE_R + 1.2, GLADE_R + 14, 2.0, 90, (x, z, a, r) => {
    const kind = S.treeKinds[Math.floor(rng() * S.treeKinds.length)];
    const sc = 1.15 + rng() * 0.6 + (r - GLADE_R) * 0.03;
    const { g } = makeTree(kind, sc, false);
    g.position.set(x, 0, z);
    g.rotation.y = rng() * Math.PI * 2;
    forest.add(g);
    const lolli = kind === 'lolli' || kind === 'blossom';
    props.push({ x, z, r: 0.22 * sc, kind: 'ring', tree: kind, scale: sc, crownY: (lolli ? 1.85 : 1.3) * sc, crownR: sc });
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
  // Fairy ring of mushrooms around the center.
  for (let i = 0; i < 13; i++) {
    const a = (i / 13) * Math.PI * 2 + rng() * 0.15;
    const m = makeMushroom(0.16 + rng() * 0.08);
    m.position.set(Math.cos(a) * 3.0, 0, Math.sin(a) * 3.0);
    forest.add(m);
  }
  bakeStatic(forest, root);

  // ---- Cover pieces in the glade (colliders) ---------------------------------
  // A few big trees, stumps and mossy rocks to kite around.
  const canopies = [];
  tryPlace(6.5, 12, 4.2, 3, (x, z) => {
    const kind = S.treeKinds[Math.floor(rng() * S.treeKinds.length)];
    const sc = 1.25 + rng() * 0.2;
    const { g, crown } = makeTree(kind, sc, true);
    g.position.set(x, 0, z);
    g.rotation.y = rng() * Math.PI * 2;
    root.add(g);
    colliders.push({ x, z, r: 0.42 * sc + 0.1, h: 5 });
    canopies.push(crown);
    props.push({ x, z, r: 0.42 * sc + 0.1, kind: 'tree', tree: kind, scale: sc });
    mushCluster(x + 0.9, z + 0.4, 2);
    const ph = rng() * 10;
    animated.push((t) => {
      crown.rotation.z = Math.sin(t * 1.1 + ph) * 0.035;
      crown.rotation.x = Math.cos(t * 0.9 + ph) * 0.025;
    });
  });

  tryPlace(5, 13, 3.6, 3, (x, z) => {
    const s = 0.55 + rng() * 0.25;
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
    shadowAll(g);
    g.position.set(x, 0, z);
    staticProps.add(g);
    colliders.push({ x, z, r: s * 1.15, h: s * 1.2 });
    props.push({ x, z, r: s * 1.15, kind: 'stump' });
    mushCluster(x - s * 1.2, z + s * 0.6, 3);
  });

  tryPlace(5, 13.5, 3.2, 3, (x, z) => {
    const s = 0.6 + rng() * 0.4;
    const g = new THREE.Group();
    const m = new THREE.Mesh(rockGeo(), M(P.rock));
    m.scale.set(s * 1.25, s, s);
    m.position.y = s * 0.45;
    m.rotation.set(rng() * 0.4, rng() * 6, rng() * 0.4);
    const moss = new THREE.Mesh(rockGeo(), M(P.moss));
    moss.scale.set(s * 1.0, s * 0.45, s * 0.85);
    moss.position.set(0, s * 0.95, 0);
    moss.rotation.copy(m.rotation);
    g.add(m, moss);
    shadowAll(g);
    g.position.set(x, 0, z);
    staticProps.add(g);
    colliders.push({ x, z, r: s * 1.15, h: s * 1.3 });
    props.push({ x, z, r: s * 1.15, kind: 'rock' });
  });
  bakeStatic(staticProps, root);

  // ---- Foliage: ground, grass, flowers, ferns, bushes, vines, ambient life ----
  // Placement scales with GLADE_R, so a bigger arena only needs a new radius.
  const foliage = createFoliage(scene, S, { R: GLADE_R, playR: PLAY_R, centerR: CENTER_R, colliders, props, seed: 11 });
  // Cover-tree crowns cut away wherever they would hide a character.
  for (const c of canopies) applyCutaway(c, foliage.uniforms);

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
    size: 22 * Math.min(window.devicePixelRatio || 1, 2),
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
      const b = Math.pow(0.5 + 0.5 * Math.sin(t * 2.2 + d.ph * 3), 3) * 1.6;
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
    update(t) {
      for (const f of animated) f(t);
    },
  };
}
