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

// Shared with the party hero looks (src/hero-parts.js).
export { paint, merge };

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
// Shared with the great bird (src/bird.js).
export { place, ball, rgb };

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

// ---------------------------------------------------------------------------
// Shared pieces for the round beasts and guardians
// ---------------------------------------------------------------------------
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

// A round-ended limb from a to b (radius r0 at a, r1 at b).
function limb(color, a, b, r0, r1 = r0) {
  _a.set(a[0], a[1], a[2]);
  _b.set(b[0], b[1], b[2]);
  const len = _a.distanceTo(_b);
  const tube = new THREE.CylinderGeometry(r1, r0, len, 12, 1, true);
  tube.applyQuaternion(_q.setFromUnitVectors(_up, _p.copy(_b).sub(_a).normalize()));
  tube.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return [paint(tube, color), ball(r0, color, { p: a }, 12, 8), ball(r1, color, { p: b }, 12, 8)];
}

// A cap of a sphere sitting just proud of a ball (moss, armor). `xf` is the
// ball's own transform; `tilt` leans the cap before that transform.
function capOn(color, r, angle, xf, tilt = [0, 0, 0]) {
  return paint(place(place(new THREE.SphereGeometry(r, 24, 8, 0, Math.PI * 2, 0, angle), { r: tilt }), xf), color);
}

// Two slime-style dot eyes on a ball centered at c with radius r, looking along
// dir (mirrored in x). With `shine` each eye gets the slimes' small white glint.
function dotEyes(c, r, dir, size, color, shine = false) {
  const out = [];
  for (const sx of [-1, 1]) {
    _a.set(dir[0] * sx, dir[1], dir[2]).normalize();
    const p = [c[0] + _a.x * r, c[1] + _a.y * r, c[2] + _a.z * r];
    out.push(ball(size, color, { p, r: [-Math.asin(_a.y), Math.atan2(_a.x, _a.z), 0], s: [1, 1.3, 0.6], order: 'YXZ' }, 10, 8));
    if (shine) out.push(ball(size * 0.36, [1, 1, 1], { p: [p[0] + _a.x * size * 0.5 + size * 0.3, p[1] + _a.y * size * 0.5 + size * 0.5, p[2] + _a.z * size * 0.5] }, 8, 6));
  }
  return out;
}

const mossTone = (P) => {
  const pm = rgb(P.moss);
  return [pm[0] * 0.5, pm[1] * 0.66, pm[2] * 0.82]; // the golem's moss: darker and cooler than grass
};

// ---------------------------------------------------------------------------
// Tusk boar (and Razortusk)
// ---------------------------------------------------------------------------
// A fat pig-ball with a mohawk. { body, head, eyes, leg, eyeMat }: body in ground
// space, head and eyes around the head pivot (0, 0.68, 0.72), leg hanging from a
// hip pivot at y 0.5. kind 'razortusk' gets oversized tusks and a pale mohawk,
// and its eyes come back white so the caller can light them in the danger color.
export function boarLook(S, kind = 'boar') {
  const key = kind + '|' + S.id;
  if (lookCache.has(key)) return lookCache.get(key);
  const P = S.palette;
  const lord = kind === 'razortusk';
  const hide = rgb(P.boots);
  const mane = rgb(lord ? P.dirt : P.wood);
  const ivory = rgb(P.mushStem);
  const tusk = lord ? 1.7 : 1;

  const body = merge([
    ball(0.62, hide, { p: [0, 0.74, 0], s: [1, 0.86, 1.22] }, 22, 16),
    ...[[0.36, 1.12, 0.19], [0, 1.18, 0.22], [-0.36, 1.1, 0.18]].map(([z, y, r]) => ball(r, mane, { p: [0, y, z], s: [0.55, 1, 1] }, 12, 10)), // mohawk
    ball(0.09, hide, { p: [0, 0.92, -0.78] }, 10, 8), // tail
  ]);
  const H = [0, 0.02, 0.06];
  const head = [
    ball(0.42, hide, { p: H, s: [1.02, 0.94, 1] }, 20, 14),
    ball(0.23, rgb(P.skin), { p: [0, -0.08, 0.4], s: [1.15, 0.85, 0.62] }, 16, 10), // snout
  ];
  for (const sx of [-1, 1]) {
    head.push(ball(0.035, rgb(P.skin, 0.55), { p: [sx * 0.09, -0.05, 0.54], s: [1, 1.3, 0.5] }, 8, 6)); // nostril
    head.push(paint(place(new THREE.ConeGeometry(0.085 * (0.8 + tusk * 0.2), 0.42 * tusk, 12), { p: [sx * (0.3 + (tusk - 1) * 0.04), -0.1 + 0.13 * tusk, 0.38], r: [0.3, 0, sx * -0.55] }), ivory));
    head.push(ball(0.13, mane, { p: [sx * 0.3, 0.36, -0.06], r: [0, 0, sx * -0.4], s: [1, 1.1, 0.5] }, 12, 8)); // ear
  }
  const eyes = merge(lord ? dotEyes(H, 0.41, [0.46, 0.62, 0.64], 0.062, [1, 1, 1]) : dotEyes(H, 0.41, [0.46, 0.62, 0.64], 0.062, rgb(P.eye), true));
  const leg = merge([ball(0.17, rgb(P.boots, 0.8), { p: [0, -0.33, 0], s: [1, 1.15, 1.1] }, 14, 10)]);
  const out = { body, head: merge(head), eyes, leg, eyeMat: detailMaterial(S) };
  lookCache.set(key, out);
  return out;
}

// ---------------------------------------------------------------------------
// Bark beetle
// ---------------------------------------------------------------------------
// A round bark shell in front and a pale soft rear: the two shapes are the rule
// (the shell deflects, the rear does not). { shell, soft, head, eyes, pincer,
// legs: [left, right], eyeMat }: shell and soft in ground space, head and eyes
// around the head pivot (0, 0.36, 0.72), each leg from its hip pivot.
export function beetleLook(S) {
  const key = 'beetle|' + S.id;
  if (lookCache.has(key)) return lookCache.get(key);
  const P = S.palette;
  const dark = rgb(P.boots, 0.8);
  const xf = { p: [0, 0.46, 0.14], s: [1, 0.82, 1] };
  const shell = merge([ball(0.66, rgb(P.stump), xf, 22, 16), capOn(mossTone(P), 0.675, Math.PI * 0.19, xf, [0.15, 0, 0])]);
  const soft = merge([ball(0.45, rgb(P.stumpTop), { p: [0, 0.4, -0.36], s: [1, 0.72, 1.05] }, 18, 12)]);
  const H = [0, -0.04, 0.08];
  const head = merge([ball(0.21, dark, { p: H, s: [1.2, 0.85, 1] }, 16, 10)]);
  const eyes = merge([...dotEyes(H, 0.2, [0.55, 0.62, 0.56], 0.06, rgb(P.mushStem)), ...dotEyes(H, 0.235, [0.55, 0.58, 0.6], 0.028, rgb(P.eye))]);
  const pincer = new THREE.ConeGeometry(0.06, 0.3, 10);
  const legs = [-1, 1].map((sx) => merge(limb(dark, [sx * 0.08, -0.13, 0], [sx * 0.38, -0.3, 0], 0.055, 0.045)));
  const out = { shell, soft, head, eyes, pincer, legs, eyeMat: detailMaterial(S) };
  lookCache.set(key, out);
  return out;
}

// Point a +y geometry (a cone) along dir and move it to p.
function aim(geo, dir, p) {
  geo.applyQuaternion(_q.setFromUnitVectors(_up, _a.set(dir[0], dir[1], dir[2]).normalize()));
  return geo.translate(p[0], p[1], p[2]);
}

// ---------------------------------------------------------------------------
// Old Mossback
// ---------------------------------------------------------------------------
// A boulder tortoise, the golem's elder: same rock, same dark moss cap, mushrooms.
// { body, head, eyes, leg, boulder }: body in ground space, head and eyes around
// the head pivot (0, 0.7, 1.55), leg and boulder around their own centers. Eyes
// are white for the caller's danger material.
export function mossbackLook(S) {
  const key = 'mossback|' + S.id;
  if (lookCache.has(key)) return lookCache.get(key);
  const P = S.palette;
  const rock = rgb(P.rock);
  const dark = rgb(P.rock, 0.72);
  const moss = mossTone(P);
  const xf = { p: [0, 0.45, 0], s: [1, 0.74, 1.15] };
  const body = merge([
    ball(1.5, dark, { p: [0, 0.45, 0], s: [1, 0.2, 1.15] }, 26, 10), // rounded lip of the shell
    ball(1.45, rock, xf, 28, 18), // dome (a whole ball, so nothing is open when he rears)
    capOn(moss, 1.475, Math.PI * 0.21, xf, [0.1, 0, 0]), // moss cap, clear of the core
    place(mushroom(P, 2.6), { p: [0.45, 1.45, 0.2], r: [0, 0, -0.2] }),
    place(mushroom(P, 1.8), { p: [-0.3, 1.49, -0.1], r: [0, 0, 0.15] }),
  ]);
  const H = [0, 0.02, 0];
  const head = merge([
    ball(0.5, rock, { p: H, s: [1, 0.88, 1.08] }, 20, 14),
    ball(0.3, moss, { p: [0, -0.34, 0.23], s: [1.1, 0.7, 0.8] }, 14, 10), // moss beard
  ]);
  const eyes = merge(dotEyes(H, 0.49, [0.5, 0.5, 0.72], 0.085, [1, 1, 1]));
  const leg = merge([ball(0.42, dark, { s: [1, 0.8, 1.05] }, 16, 12)]);
  const boulder = merge([ball(0.55, rock, {}, 16, 12)]);
  const out = { body, head, eyes, leg, boulder };
  lookCache.set(key, out);
  return out;
}

// ---------------------------------------------------------------------------
// Briar Widow
// ---------------------------------------------------------------------------
// A plump spider with fat legs and five big thorns. { front, skull, eyes, abdomen,
// fang, leg }: front (thorax) in body space, skull and eyes around the head pivot
// (0, 0.8, 0.85), abdomen around its pivot (0, 1.0, -0.45), leg in hip space with
// +z pointing away from the body. Eyes are white for the caller's danger material.
export function widowLook(S) {
  const key = 'widow|' + S.id;
  if (lookCache.has(key)) return lookCache.get(key);
  const P = S.palette;
  const shell = rgb(P.spitterLip);
  const front = merge([ball(0.5, shell, { p: [0, 0.85, 0.3], s: [1, 0.74, 1.05] }, 18, 12)]);
  const H = [0, 0, 0.01];
  const skull = merge([ball(0.32, shell, { p: H }, 16, 12)]);
  const eyes = merge([...dotEyes(H, 0.31, [0.34, 0.55, 0.76], 0.07, [1, 1, 1]), ...dotEyes(H, 0.31, [0.72, 0.42, 0.55], 0.045, [1, 1, 1])]);
  const C = [0, 0.02, -0.37];
  const abdomen = [ball(0.76, shell, { p: C, s: [1, 0.86, 1.12] }, 22, 16)];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const d = _b.set(Math.cos(a) * 0.62, 0.78, Math.sin(a) * 0.62).normalize().toArray();
    abdomen.push(paint(aim(new THREE.ConeGeometry(0.15, 0.42, 10), d, [C[0] + d[0] * 0.76, C[1] + d[1] * 0.76 * 0.86, C[2] + d[2] * 0.76 * 1.12]), rgb(P.leaf)));
  }
  const fang = new THREE.ConeGeometry(0.065, 0.26, 10);
  const knee = [0, 0.47, 0.62];
  const leg = merge([...limb(shell, [0, 0, 0], knee, 0.085), ...limb(shell, knee, [0, -0.79, 1.3], 0.085, 0.05)]);
  const out = { front, skull, eyes, abdomen: merge(abdomen), fang, leg };
  lookCache.set(key, out);
  return out;
}

// ---------------------------------------------------------------------------
// Ironbark
// ---------------------------------------------------------------------------
// A round tree: fat trunk, a canopy of balls like the glade's own trees, round
// fists and one curved bark shield. { trunk, eyes, crown, armor, arm, foot }:
// trunk, eyes and armor in body space, crown around its pivot at y 3.0, arm
// hanging down -y from the shoulder pivot, foot around its own center. Eyes are
// white for the caller's danger material.
export function ironbarkLook(S) {
  const key = 'ironbark|' + S.id;
  if (lookCache.has(key)) return lookCache.get(key);
  const P = S.palette;
  const bark = rgb(P.wood);
  const xf = { p: [0, 1.5, 0], s: [0.92, 1.45, 0.88] };
  const trunk = merge([ball(1.0, bark, xf, 24, 18)]);
  const eyes = merge(dotEyes([0, 2.3, 0.5], 0.3, [0.75, 0.25, 0.6], 0.1, [1, 1, 1]));
  const crown = merge([[0, 0.45, 0, 1.05], [-0.75, 0.1, 0.2, 0.74], [0.75, 0.15, -0.1, 0.78], [0, 0.2, -0.65, 0.72]].map(([x, y, z, r]) => ball(r, rgb(P.leaf), { p: [x, y, z] }, 22, 16)));
  // One curved plate over the chest, just proud of the trunk.
  const armor = merge([paint(place(new THREE.SphereGeometry(1.05, 20, 10, Math.PI / 2 - 0.95, 1.9, Math.PI * 0.36, Math.PI * 0.36), xf), rgb(P.rock))]);
  const arm = merge([...limb(bark, [0, 0, 0], [0, -1.65, 0], 0.2, 0.24), ball(0.4, bark, { p: [0, -1.9, 0.05], s: [1, 0.95, 1.05] }, 16, 12)]);
  const foot = merge([ball(0.46, rgb(P.wood, 0.75), { s: [1, 0.6, 1.15] }, 16, 10)]);
  const out = { trunk, eyes, crown, armor, arm, foot };
  lookCache.set(key, out);
  return out;
}
