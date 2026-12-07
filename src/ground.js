import * as THREE from 'three';
import { stage, PLAY_R } from './layout.js';

// Ground types, a light version: mud patches slow a hunter and make a slide drag,
// packed dirt paths are a little faster. Creatures ignore them. Placed by hand in
// stage coordinates (u = screen right, v = screen up), clear of cover, the center
// and the open left to right lane.
export const GROUND = {
  mudSpeed: 0.7, // run speed multiplier in mud
  mudSlide: 3, // slide friction multiplier in mud
  pathSpeed: 1.12, // run speed multiplier on packed paths
  blendK: 10, // how fast the multiplier follows the ground underfoot
};

// Mud: soft ellipses. Paths: strips from a to b with a width.
export const MUD = [
  { id: 'meadow wallow', u: 4.5, v: -13.0, ru: 2.6, rv: 1.8 },
  { id: 'log mire', u: -12.0, v: 11.0, ru: 1.8, rv: 1.4 },
  { id: 'grove puddle', u: 9.6, v: 9.6, ru: 1.7, rv: 1.3 },
];
export const PATHS = [
  { id: 'grove trail', a: [3.4, 4.6], b: [12.8, 14.0], w: 1.5 },
  { id: 'meadow trail', a: [-3.2, -4.8], b: [-9.0, -14.6], w: 1.4 },
];

function inMud(m, u, v) {
  const du = (u - m.u) / m.ru;
  const dv = (v - m.v) / m.rv;
  return du * du + dv * dv;
}
function pathDist(p, u, v) {
  const [au, av] = p.a;
  const [bu, bv] = p.b;
  const lu = bu - au;
  const lv = bv - av;
  const t = Math.max(0, Math.min(1, ((u - au) * lu + (v - av) * lv) / (lu * lu + lv * lv)));
  return Math.hypot(u - (au + lu * t), v - (av + lv * t));
}
// World x, z back to stage u, v (inverse of stage()).
const toStage = (x, z) => ({ u: (x - z) * Math.SQRT1_2, v: (-x - z) * Math.SQRT1_2 });

// What is underfoot at world (x, z): kind, run speed multiplier, slide friction multiplier.
export function groundAt(x, z) {
  const { u, v } = toStage(x, z);
  for (const m of MUD) if (inMud(m, u, v) < 1) return { kind: 'mud', speed: GROUND.mudSpeed, slide: GROUND.mudSlide };
  for (const p of PATHS) if (pathDist(p, u, v) < p.w / 2) return { kind: 'path', speed: GROUND.pathSpeed, slide: 1 };
  return { kind: 'grass', speed: 1, slide: 1 };
}

// Flat decals just above the floor, merged into one mesh per kind (two draws a pass).
export function createGround(scene, S) {
  const group = new THREE.Group();
  group.name = 'ground-types';
  const mats = {
    mud: S.material('#4b3a29'),
    path: S.material('#77785c'),
  };
  for (const m of Object.values(mats)) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -2;
  }
  const flat = (geo, y) => {
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, y, 0);
    return geo;
  };
  const mudGeos = MUD.map((m) => {
    const g = flat(new THREE.CircleGeometry(1, 28), 0.018);
    // Ellipse along the stage axes, then into place.
    const c = stage(m.u, m.v);
    const ex = stage(1, 0);
    const ey = stage(0, 1);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = -pos.getZ(i);
      // Wobble the rim a little so it reads as a puddle, not a disc.
      const a = Math.atan2(lz, lx);
      const wob = 1 + 0.08 * Math.sin(a * 3 + m.u) + 0.05 * Math.sin(a * 5 + m.v);
      const u = lx * m.ru * wob;
      const v = lz * m.rv * wob;
      pos.setX(i, c.x + ex.x * u + ey.x * v);
      pos.setZ(i, c.z + ex.z * u + ey.z * v);
    }
    return g;
  });
  const pathGeos = PATHS.map((p) => {
    const a = stage(...p.a);
    const b = stage(...p.b);
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const g = flat(new THREE.PlaneGeometry(p.w, len, 1, 8), 0.014);
    const ang = Math.atan2(b.x - a.x, b.z - a.z);
    g.rotateY(ang);
    g.translate((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
    return g;
  });
  // Round path ends.
  for (const p of PATHS) {
    for (const end of [p.a, p.b]) {
      const c = stage(...end);
      const g = flat(new THREE.CircleGeometry(p.w / 2, 16), 0.014);
      g.translate(c.x, 0, c.z);
      pathGeos.push(g);
    }
  }
  const merge = (geos) => {
    let n = 0;
    for (const g of geos) n += g.attributes.position.count;
    const out = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    const nor = new Float32Array(n * 3);
    const idx = [];
    let o = 0;
    for (const g of geos) {
      const ng = g.index ? g : g;
      pos.set(ng.attributes.position.array, o * 3);
      nor.set(ng.attributes.normal.array, o * 3);
      const ix = ng.index ? ng.index.array : [...Array(ng.attributes.position.count).keys()];
      for (const i of ix) idx.push(i + o);
      o += ng.attributes.position.count;
    }
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setIndex(idx);
    return out;
  };
  for (const [kind, geos] of [['mud', mudGeos], ['path', pathGeos]]) {
    const mesh = new THREE.Mesh(merge(geos), mats[kind]);
    mesh.receiveShadow = true;
    mesh.name = `ground-${kind}`;
    group.add(mesh);
  }
  scene.add(group);
  return { group, at: groundAt };
}

// For tools: every zone must stay inside the play area.
export const groundFits = () => MUD.every((m) => Math.hypot(stage(m.u, m.v).x, stage(m.u, m.v).z) + Math.max(m.ru, m.rv) < PLAY_R);
