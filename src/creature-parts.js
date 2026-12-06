import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Looks for the trial's creatures. This file only builds geometry and materials:
// sizes, hitboxes, timings and behavior stay with the creature code that calls it.
//
// Every scene mesh costs up to three draw calls per frame (shadow map, color pass,
// outline normal pass), so each rigid piece of a creature is ONE merged mesh whose
// colors are painted into vertex colors. A slime is two meshes, a golem seven.

// ---------------------------------------------------------------------------
// Geometry toolkit
// ---------------------------------------------------------------------------
const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

// Linear rgb triple of a css color, optionally scaled.
const rgb = (color, k = 1) => {
  _c.set(color);
  return [_c.r * k, _c.g * k, _c.b * k];
};

// Give a geometry vertex colors. `color` is a css color, an rgb triple, or a
// function (x, y, z, nx, ny, nz) => rgb triple evaluated per vertex.
function paint(geo, color) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const out = new Float32Array(pos.count * 3);
  const fixed = typeof color === 'function' ? null : typeof color === 'string' ? rgb(color) : color;
  for (let i = 0; i < pos.count; i++) {
    const c = fixed || color(pos.getX(i), pos.getY(i), pos.getZ(i), nor.getX(i), nor.getY(i), nor.getZ(i));
    out[i * 3] = c[0];
    out[i * 3 + 1] = c[1];
    out[i * 3 + 2] = c[2];
  }
  geo.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return geo;
}

// Move a geometry: { p: [x, y, z], r: [rx, ry, rz], s: n | [sx, sy, sz], order }.
function place(geo, { p = [0, 0, 0], r = [0, 0, 0], s = 1, order = 'XYZ' } = {}) {
  _e.set(r[0], r[1], r[2], order);
  _q.setFromEuler(_e);
  _p.set(p[0], p[1], p[2]);
  if (typeof s === 'number') _s.set(s, s, s);
  else _s.set(s[0], s[1], s[2]);
  return geo.applyMatrix4(_m.compose(_p, _q, _s));
}

// Merge painted parts into one geometry (position, normal, color only).
function merge(parts) {
  const list = parts.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(n.attributes)) if (!['position', 'normal', 'color'].includes(name)) n.deleteAttribute(name);
    return n;
  });
  const out = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  return out;
}

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------
// The style's own material with vertex colors and a white hit flash channel.
// rim: a cool sky rim on the upper silhouette so the shape separates from grass.
function addShade(mat, { rim = 0 }) {
  if (!rim) return;
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      /* glsl */ `
      {
        vec3 cn = normalize(normal);
        float fres = 1.0 - clamp(cn.z, 0.0, 1.0);
        float up = clamp(cn.y * 1.3 + 0.35, 0.0, 1.0);
        outgoingLight += (diffuseColor.rgb * 0.5 + vec3(0.36, 0.44, 0.46)) * smoothstep(0.58, 0.68, fres) * up * ${rim.toFixed(3)};
      }
      #include <opaque_fragment>`
    );
  };
  mat.customProgramCacheKey = () => `creature-rim-${rim}`;
}

export function creatureMaterial(S, color = '#ffffff', opts = {}) {
  const m = S.material(color);
  m.vertexColors = true;
  m.emissive = new THREE.Color(0xffffff);
  m.emissiveIntensity = 0;
  if (opts.side !== undefined) m.side = opts.side;
  addShade(m, opts);
  return m;
}

// Shared, never flashing material for painted details (eyes, teeth).
const detailMats = new Map();
function detailMaterial(S) {
  if (!detailMats.has(S.id)) {
    const m = S.material('#ffffff');
    m.vertexColors = true;
    detailMats.set(S.id, m);
  }
  return detailMats.get(S.id);
}


// ---------------------------------------------------------------------------
// Slimes
// ---------------------------------------------------------------------------
// Noah's call (6 December): slimes stay simple, round and fat. No gloss, no
// highlight, no sculpted shapes; the three types are the same blob at three
// sizes and colors with two dot eyes. Only the mesh count changed from the
// first version: the body is one mesh and the eyes and their shines are one.
const slimeCache = new Map();

// { body, face, faceMat } for a slime of radius r. Geometry is shared by every
// slime of that size; the body material is per slime (it flashes).
export function slimeLook(S, typeId, r) {
  const key = `${S.id}|${r}`;
  if (slimeCache.has(key)) return slimeCache.get(key);
  const seg = (n) => Math.max(3, Math.round(n * S.detail));

  const body = new THREE.SphereGeometry(r, seg(22), seg(16));
  // Flatten the underside a bit so it sits like a blob of jelly.
  const pos = body.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < 0) pos.setY(i, y * 0.55);
  }
  body.computeVertexNormals();
  body.translate(0, r * 0.55, 0);

  const dark = rgb(S.palette.eye);
  const parts = [];
  for (const sx of [-1, 1]) {
    const eye = new THREE.SphereGeometry(r * 0.17, seg(10), seg(8));
    parts.push(paint(place(eye, { p: [sx * r * 0.34, r * 1.0, r * 0.78], s: [1, 1.35, 0.6] }), dark));
    const shine = new THREE.SphereGeometry(r * 0.045, 6, 4);
    parts.push(paint(place(shine, { p: [sx * r * 0.34 + r * 0.05, r * 1.08, r * 0.9] }), [1, 1, 1]));
  }

  const out = { body, face: merge(parts), faceMat: detailMaterial(S) };
  slimeCache.set(key, out);
  return out;
}

// The slime's own flashing material: the style's plain material in its color.
export function slimeMaterial(S, color) {
  const m = S.material(color);
  m.emissive = new THREE.Color(0xffffff);
  m.emissiveIntensity = 0;
  return m;
}

// ---------------------------------------------------------------------------
// Mossy golem and thorn spitter
// ---------------------------------------------------------------------------
// Noah's call (6 December): drawn like the slimes. A few big round shapes, flat
// colors, no facets, no painted shading. Both are built to the anchor points the
// creature code animates. Golem: two legs centered on their own origin, a body in
// ground space, two arms hanging from a shoulder pivot at their origin (seven
// meshes with the eyes and core). Spitter: leaves on the ground, a stem, and a
// pod, hood and mouth centered on the head pivot (five meshes).
const lookCache = new Map();
const ball = (r, color, xf, w = 16, h = 12) => paint(place(new THREE.SphereGeometry(r, w, h), xf), color);

function mushroom(P, size) {
  const stem = paint(place(new THREE.CylinderGeometry(0.035, 0.05, 0.16, 6), { p: [0, 0.08, 0] }), rgb(P.mushStem));
  const cap = paint(place(new THREE.SphereGeometry(0.13, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), { p: [0, 0.14, 0], s: [1, 0.72, 1] }), rgb(P.mushCap));
  const under = paint(place(new THREE.CircleGeometry(0.13, 10), { p: [0, 0.14, 0], r: [Math.PI / 2, 0, 0] }), rgb(P.mushStem, 0.8));
  return place(merge([stem, cap, under]), { s: size });
}

export function golemLook(S) {
  const key = 'golem|' + S.id;
  if (lookCache.has(key)) return lookCache.get(key);
  const P = S.palette;
  const rock = rgb(P.rock);
  const dark = rgb(P.rock, 0.72);
  const pm = rgb(P.moss);
  const moss = [pm[0] * 0.5, pm[1] * 0.66, pm[2] * 0.82]; // a step darker and cooler than grass

  const legs = [-1, 1].map(() => merge([ball(0.3, dark, { s: [1, 0.95, 1.12] })]));
  const body = merge([
    ball(0.78, rock, { p: [0, 1.06, 0], s: [1.14, 1.0, 0.92] }, 22, 16), // one fat boulder
    ball(0.3, rock, { p: [0, 1.6, 0.46], s: [1.12, 0.86, 1] }), // small head sunk into it
    // moss cap: a shell just proud of the boulder, clear of the core on the back
    paint(place(place(new THREE.SphereGeometry(0.825, 22, 8, 0, Math.PI * 2, 0, Math.PI * 0.29), { r: [-0.1, 0, 0] }), { p: [0, 1.06, 0], s: [1.14, 1.0, 0.92] }), moss),
    place(mushroom(P, 1.5), { p: [0.4, 1.8, -0.2], r: [0, 0, -0.3] }),
    paint(place(new THREE.TorusGeometry(0.3, 0.05, 8, 18), { p: [0, 1.15, -0.6], s: [1, 1.25, 1] }), dark), // ring around the core
  ]);
  const eyes = merge([-1, 1].map((sx) => ball(0.075, [1, 1, 1], { p: [sx * 0.13, 1.63, 0.73] }, 10, 8)));
  const arms = [-1, 1].map((sx) =>
    merge([
      ball(0.22, rock, { p: [0, -0.2, 0] }),
      ball(0.38, rock, { p: [sx * 0.02, -0.66, 0.02], s: [1, 0.95, 1.05] }), // big round fist
      paint(place(place(new THREE.SphereGeometry(0.405, 16, 6, 0, Math.PI * 2, 0, Math.PI * 0.3), { r: [-0.35, 0, 0] }), { p: [sx * 0.02, -0.66, 0.02], s: [1, 0.95, 1.05] }), moss),
    ])
  );
  const out = { legs, body, eyes, arms };
  lookCache.set(key, out);
  return out;
}

export function spitterLook(S) {
  const key = 'spitter|' + S.id;
  if (lookCache.has(key)) return lookCache.get(key);
  const P = S.palette;
  const green = rgb(P.leaf);
  const deep = [green[0] * 0.6, green[1] * 0.72, green[2] * 0.8];
  const pod = rgb(P.spitter);
  const lip = rgb(P.spitterLip);

  // Five fat, flat leaves on the ground.
  const rosette = [];
  for (let i = 0; i < 5; i++) {
    const g = new THREE.SphereGeometry(0.5, 12, 8);
    place(g, { p: [0, 0.05, 0.45], s: [0.5, 0.13, 1] });
    rosette.push(paint(place(g, { r: [-0.12, (i / 5) * Math.PI * 2 + 0.3, 0], order: 'YXZ' }), green));
  }
  const stem = merge([paint(place(new THREE.CylinderGeometry(0.1, 0.14, 0.95, 10), { p: [0, 0.475, 0] }), deep)]);

  // A round pod with fat lips and two dot eyes.
  const head = [
    ball(0.4, pod, { s: [1, 0.92, 1.05] }, 20, 14),
    paint(place(new THREE.TorusGeometry(0.19, 0.075, 8, 18), { p: [0, 0, 0.35] }), lip),
  ];
  for (const sx of [-1, 1]) head.push(ball(0.065, rgb(P.eye), { p: [sx * 0.16, 0.22, 0.31], s: [1, 1.3, 0.6] }, 10, 8));

  // Hood: a plain leaf dome over the face.
  const U = 12;
  const V = 8;
  const hp = [];
  const hc = [];
  const hi = [];
  for (let iv = 0; iv <= V; iv++) {
    for (let iu = 0; iu <= U; iu++) {
      const u = (iu / U) * 2 - 1;
      const v = iv / V;
      const theta = 0.12 + v * Math.PI * 0.62;
      const phi = u * Math.PI * 0.42;
      hp.push(0.5 * Math.sin(theta) * Math.sin(phi), 0.5 * Math.cos(theta), 0.5 * Math.sin(theta) * Math.cos(phi));
      hc.push(deep[0], deep[1], deep[2]);
    }
  }
  for (let iv = 0; iv < V; iv++) {
    for (let iu = 0; iu < U; iu++) {
      const a = iv * (U + 1) + iu;
      hi.push(a, a + U + 1, a + 1, a + 1, a + U + 1, a + U + 2);
    }
  }
  const hood = new THREE.BufferGeometry();
  hood.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3));
  hood.setAttribute('color', new THREE.Float32BufferAttribute(hc, 3));
  hood.setIndex(hi);
  hood.computeVertexNormals();

  const mouth = paint(place(new THREE.SphereGeometry(0.17, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), { r: [Math.PI / 2, 0, 0], s: [1, 1, 0.42] }), [1, 1, 1]);
  const out = { rosette: merge(rosette), stem, head: merge(head), hood, mouth };
  lookCache.set(key, out);
  return out;
}
