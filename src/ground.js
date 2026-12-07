import * as THREE from 'three';
import { stage, PLAY_R } from './layout.js';

// Ground types, a light version: mud patches slow a hunter and make a slide drag,
// patches of short, springy moss are a little faster. No paths or trails (Noah had
// dirt paths taken out of the glade). Creatures ignore ground types. Placed by hand
// in stage coordinates (u = screen right, v = screen up), clear of cover, the
// center and the open left to right lane.
export const GROUND = {
  mudSpeed: 0.7, // run speed multiplier in mud
  mudSlide: 3, // slide friction multiplier in mud
  mossSpeed: 1.12, // run speed multiplier on short moss
  blendK: 10, // how fast the multiplier follows the ground underfoot
};

// Soft ellipses with a wobbly rim.
export const MUD = [
  { id: 'meadow wallow', u: 4.5, v: -13.0, ru: 2.6, rv: 1.8 },
  { id: 'log mire', u: -12.0, v: 11.0, ru: 1.8, rv: 1.4 },
  { id: 'grove puddle', u: 9.6, v: 9.6, ru: 1.7, rv: 1.3 },
];
export const MOSS = [
  { id: 'grove moss', u: 5.6, v: 6.8, ru: 2.3, rv: 1.7 },
  { id: 'meadow moss', u: -6.2, v: -10.2, ru: 2.1, rv: 1.6 },
];

function inMud(m, u, v) {
  const du = (u - m.u) / m.ru;
  const dv = (v - m.v) / m.rv;
  return du * du + dv * dv;
}
// World x, z back to stage u, v (inverse of stage()).
const toStage = (x, z) => ({ u: (x - z) * Math.SQRT1_2, v: (-x - z) * Math.SQRT1_2 });

// What is underfoot at world (x, z): kind, run speed multiplier, slide friction multiplier.
export function groundAt(x, z) {
  const { u, v } = toStage(x, z);
  for (const m of MUD) if (inMud(m, u, v) < 1) return { kind: 'mud', speed: GROUND.mudSpeed, slide: GROUND.mudSlide };
  for (const m of MOSS) if (inMud(m, u, v) < 1) return { kind: 'moss', speed: GROUND.mossSpeed, slide: 1 };
  return { kind: 'grass', speed: 1, slide: 1 };
}

// Flat decals just above the floor, feathered at the rim so they melt into the
// grass: one merged mesh per kind (two draws a pass). Colors carry alpha per vertex.
const LOOK = {
  mud: { core: '#5a5638', rim: '#5a6a3c', alpha: 0.85, y: 0.018 },
  glint: { core: '#cfe2dc', rim: '#8aa69a', alpha: 0.75, y: 0.02 },
  moss: { core: '#8fe0a8', rim: '#74c690', alpha: 0.5, y: 0.014 },
};
// Rings from the center out: radius share and opacity share.
const RINGS = [
  [0, 1],
  [0.45, 1],
  [0.72, 0.8],
  [0.88, 0.4],
  [1.0, 0],
];

function patchGeo(m, look, scale = 1, du = 0, dv = 0) {
  const c = stage(m.u + du, m.v + dv);
  const ex = stage(1, 0);
  const ey = stage(0, 1);
  const seg = 32;
  const core = new THREE.Color(look.core);
  const rim = new THREE.Color(look.rim);
  const pos = [];
  const col = [];
  const idx = [];
  for (let r = 0; r < RINGS.length; r++) {
    const [rr, aa] = RINGS[r];
    const tint = core.clone().lerp(rim, rr);
    const n = r === 0 ? 1 : seg;
    for (let i = 0; i < n; i++) {
      const a = (i / seg) * Math.PI * 2;
      // Wobble the outline a little so it reads as a puddle, not a disc.
      const wob = 1 + 0.09 * Math.sin(a * 3 + m.u) + 0.05 * Math.sin(a * 5 + m.v);
      const u = Math.cos(a) * m.ru * rr * wob * scale;
      const v = Math.sin(a) * m.rv * rr * wob * scale;
      pos.push(c.x + ex.x * u + ey.x * v, look.y, c.z + ex.z * u + ey.z * v);
      col.push(tint.r, tint.g, tint.b, look.alpha * aa);
    }
  }
  for (let i = 0; i < seg; i++) idx.push(0, 1 + ((i + 1) % seg), 1 + i);
  for (let r = 1; r < RINGS.length - 1; r++) {
    const o0 = 1 + (r - 1) * seg;
    const o1 = 1 + r * seg;
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      idx.push(o0 + i, o0 + j, o1 + i, o0 + j, o1 + j, o1 + i);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length / 3).fill([0, 1, 0]).flat(), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  return g;
}

function merge(geos) {
  let n = 0;
  for (const g of geos) n += g.attributes.position.count;
  const out = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const col = new Float32Array(n * 4);
  const idx = [];
  let o = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    col.set(g.attributes.color.array, o * 4);
    for (const i of g.index.array) idx.push(i + o);
    o += g.attributes.position.count;
  }
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 4));
  out.setIndex(idx);
  return out;
}

export function createGround(scene, S) {
  const group = new THREE.Group();
  group.name = 'ground-types';
  const mat = () => {
    const m = S.material('#ffffff');
    m.vertexColors = true;
    m.transparent = true;
    m.depthWrite = false;
    m.side = THREE.DoubleSide; // the stage mapping flips winding; a flat decal is seen from above anyway
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -2;
    return m;
  };
  // Mud with two small wet glints in each patch; moss as a soft lighter tint.
  const mud = MUD.map((m) => patchGeo(m, LOOK.mud));
  const glints = MUD.flatMap((m) => [
    patchGeo(m, LOOK.glint, 0.28, m.ru * 0.25, m.rv * 0.15),
    patchGeo(m, LOOK.glint, 0.16, -m.ru * 0.3, -m.rv * 0.25),
  ]);
  const moss = MOSS.map((m) => patchGeo(m, LOOK.moss));
  for (const [kind, geos, order] of [['moss', moss, 1], ['mud', [...mud, ...glints], 2]]) {
    const mesh = new THREE.Mesh(merge(geos), mat());
    mesh.receiveShadow = true;
    mesh.renderOrder = order;
    mesh.name = `ground-${kind}`;
    group.add(mesh);
  }
  scene.add(group);
  return { group, at: groundAt };
}

// For tools: every zone must stay inside the play area.
export const groundFits = () => MUD.every((m) => Math.hypot(stage(m.u, m.v).x, stage(m.u, m.v).z) + Math.max(m.ru, m.rv) < PLAY_R);
