import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { mulberry32 } from './rng.js';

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
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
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

// Rotation that turns +Z onto a direction, for features set on a curved surface.
function facing(dir) {
  _q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().normalize());
  _e.setFromQuaternion(_q, 'XYZ');
  return [_e.x, _e.y, _e.z];
}

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------
// The style's own material with vertex colors and a white hit flash channel.
// jelly: a translucent looking edge and a hard cel highlight (slimes).
// rim: a cool sky rim on the upper silhouette so the shape separates from grass.
function addShade(mat, { jelly = 0, rim = 0 }) {
  if (!jelly && !rim) return;
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      /* glsl */ `
      {
        vec3 cn = normalize(normal);
        float fres = 1.0 - clamp(cn.z, 0.0, 1.0);
        float up = clamp(cn.y * 1.3 + 0.35, 0.0, 1.0);
        ${
          rim
            ? `outgoingLight += (diffuseColor.rgb * 0.5 + vec3(0.36, 0.44, 0.46)) * smoothstep(0.58, 0.68, fres) * up * ${rim.toFixed(3)};`
            : ''
        }
        ${
          jelly
            ? `
        // Light gathers in the thin edge of a blob of jelly.
        float edge = smoothstep(0.5, 0.62, fres) * clamp(cn.y * 1.1 + 0.6, 0.0, 1.0);
        outgoingLight += (diffuseColor.rgb * 0.75 + vec3(0.1)) * edge * ${jelly.toFixed(3)};
        // Hard cel highlight: one bean and one dot, fixed to the key light.
        float bean = smoothstep(0.962, 0.972, dot(cn, normalize(vec3(-0.42, 0.66, 0.62))));
        float dotH = smoothstep(0.990, 0.995, dot(cn, normalize(vec3(-0.12, 0.42, 0.9))));
        outgoingLight = mix(outgoingLight, vec3(1.0), max(bean, dotH) * 0.92);`
            : ''
        }
      }
      #include <opaque_fragment>`
    );
  };
  mat.customProgramCacheKey = () => `creature-${jelly}-${rim}`;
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
// Shapes are written for a slime of radius 1 standing on y = 0, facing +Z, and
// scaled by the type's radius. Each type has its own silhouette so the three read
// apart from above: a curled drop, a crested bruiser, a lumpy heavy.
const SLIME_LOOKS = {
  small: {
    tip: { lift: 0.46, back: 0.72, pinch: 0.7 },
    eyes: { x: 0.37, y: 0.4, z: 0.84, size: 0.2, tall: 1.35, tilt: 0 },
    mouth: 'smile',
  },
  purple: {
    crest: [
      { d: [0, 1, 0.12], len: 0.32, tight: 0.88 },
      { d: [0, 0.78, -0.62], len: 0.3, tight: 0.93 },
      { d: [0, 0.22, -0.98], len: 0.26, tight: 0.94 },
    ],
    eyes: { x: 0.36, y: 0.4, z: 0.83, size: 0.19, tall: 1.2, tilt: 0, brow: 0.5 },
    mouth: 'frown',
  },
  big: {
    lumps: [
      { d: [-0.5, 0.45, -0.75], amp: 0.13, w: 0.5 },
      { d: [0.62, 0.42, -0.62], amp: 0.11, w: 0.46 },
      { d: [0.05, 0.1, -1], amp: 0.1, w: 0.5 },
      { d: [-0.95, 0.05, -0.1], amp: 0.07, w: 0.42 },
      { d: [0.95, 0.0, 0.05], amp: 0.06, w: 0.4 },
    ],
    eyes: { x: 0.36, y: 0.44, z: 0.82, size: 0.155, tall: 1.2, tilt: 0, brow: 0.38 },
    spots: [[-0.3, 0.8, -0.5, 0.3], [0.45, 0.7, -0.55, 0.24], [0.1, 0.45, -0.9, 0.28], [-0.75, 0.4, -0.5, 0.2], [0.8, 0.35, -0.1, 0.18], [-0.1, 0.95, 0.1, 0.16]],
    mouth: 'fangs',
  },
};

// Surface point of a slime for a unit direction from its center.
function slimeSurface(look, d, out) {
  let x = d.x;
  let y = d.y;
  let z = d.z;
  // Sit like a blob of jelly: flat underside, a foot that spreads on the ground.
  if (y < 0) y *= 0.55;
  const foot = smooth(-0.1, -0.5, y);
  const ang = Math.atan2(d.x, d.z);
  const spread = 1 + foot * (0.035 + 0.03 * Math.sin(ang * 6 + 0.7)) - smooth(0.2, 1, d.y) * 0.07;
  x *= spread;
  z *= spread;
  if (look.tip) {
    const w = Math.pow(smooth(0.72, 1, d.y), 1.6);
    x *= 1 - w * look.tip.pinch;
    z *= 1 - w * look.tip.pinch;
    y += w * look.tip.lift;
    z -= w * w * look.tip.back;
    y -= w * w * w * 0.1; // the very end droops
  }
  if (look.crest) {
    for (const c of look.crest) {
      const l = Math.hypot(c.d[0], c.d[1], c.d[2]);
      const dot = (d.x * c.d[0] + d.y * c.d[1] + d.z * c.d[2]) / l;
      const w = Math.pow(smooth(c.tight || 0.9, 1, dot), 1.5);
      x += (c.d[0] / l) * w * c.len;
      y += (c.d[1] / l) * w * c.len + w * 0.06;
      z += (c.d[2] / l) * w * c.len - w * 0.1;
    }
  }
  if (look.lumps) {
    for (const b of look.lumps) {
      const l = Math.hypot(b.d[0], b.d[1], b.d[2]);
      const dot = (d.x * b.d[0] + d.y * b.d[1] + d.z * b.d[2]) / l;
      const w = smooth(Math.cos(b.w), 1, dot);
      x += (b.d[0] / l) * w * b.amp;
      y += (b.d[1] / l) * w * b.amp;
      z += (b.d[2] / l) * w * b.amp;
    }
  }
  return out.set(x, y + 0.55, z);
}

const slimeCache = new Map();

// { body, face, faceMat } for a slime type at radius r. Geometry is shared by
// every slime of that type; the body material is per slime (it flashes).
export function slimeLook(S, typeId, r) {
  const key = `${S.id}|${typeId}|${r}`;
  if (slimeCache.has(key)) return slimeCache.get(key);
  const look = SLIME_LOOKS[typeId] || SLIME_LOOKS.small;
  const segW = Math.max(10, Math.round(30 * Math.min(1.3, S.detail)));
  const segH = Math.max(8, Math.round(22 * Math.min(1.3, S.detail)));

  // Body: a welded sphere pushed onto the slime surface, shaded by vertex color
  // (multipliers of the slime's own color: darker foot, lighter crown).
  let body = new THREE.SphereGeometry(1, segW, segH);
  body.deleteAttribute('uv');
  body.deleteAttribute('normal');
  body = mergeVertices(body, 1e-4);
  const pos = body.attributes.position;
  const d = new THREE.Vector3();
  const o = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    slimeSurface(look, d, o);
    pos.setXYZ(i, o.x, o.y, o.z);
  }
  body.computeVertexNormals();
  paint(body, (x, y, z) => {
    const h = smooth(0.0, 1.45, y);
    const belly = smooth(0.55, 0.95, (z * 0.9 - Math.abs(x) * 0.25 + (0.75 - Math.abs(y - 0.55)) * 0.4) / 1.1);
    let k = 0.74 + h * 0.34 + belly * 0.1;
    if (look.spots) {
      // Darker blotches on the back, like a toad.
      const l = Math.hypot(x, y - 0.55, z) || 1;
      for (const sp of look.spots) {
        const sl = Math.hypot(sp[0], sp[1], sp[2]);
        const dot = (x * sp[0] + (y - 0.55) * sp[1] + z * sp[2]) / (l * sl);
        k *= 1 - 0.2 * smooth(Math.cos(sp[3]), Math.cos(sp[3] * 0.72), dot);
      }
    }
    return [k * (0.93 + h * 0.07), k, k * (1.04 - h * 0.06)];
  });

  // Face: eyes, shines and a mouth laid on the surface, painted, never flashing.
  const P = S.palette;
  const dark = rgb(P.eye);
  const white = [1, 1, 1];
  const parts = [];
  const lids = [];
  const E = look.eyes;
  const sw = Math.max(8, Math.round(12 * S.detail));
  for (const sx of [-1, 1]) {
    d.set(sx * E.x, E.y, E.z).normalize();
    slimeSurface(look, d, o);
    const rot = facing(d);
    const eye = new THREE.SphereGeometry(E.size, sw, Math.max(6, sw - 2));
    place(eye, { s: [1, E.tall, 0.34] });
    place(eye, { r: [0, 0, -sx * E.tilt] });
    place(eye, { p: [o.x, o.y, o.z], r: rot });
    parts.push(paint(eye, dark));
    const shine = new THREE.SphereGeometry(E.size * 0.34, 8, 6);
    place(shine, { p: [E.size * 0.3, E.size * E.tall * 0.42, E.size * 0.25], s: [1, 1, 0.4] });
    place(shine, { p: [o.x, o.y, o.z], r: rot });
    parts.push(paint(shine, white));
    if (E.brow) {
      // A heavy lid of the slime's own jelly: the tougher types glare.
      const lid = new THREE.SphereGeometry(E.size, sw, 8);
      place(lid, { p: [0, E.size * E.tall * 0.8, -E.size * 0.12], s: [1.35, 0.58, 0.36] });
      place(lid, { r: [0, 0, sx * E.brow] });
      place(lid, { p: [o.x, o.y, o.z], r: rot });
      lids.push(paint(lid, [0.8, 0.84, 0.9]));
    }
  }
  if (lids.length) body = merge([body, ...lids]);
  body.scale(r, r, r);
  d.set(0, E.y - 0.25, 1).normalize();
  slimeSurface(look, d, o);
  const mrot = facing(d);
  if (look.mouth === 'smile' || look.mouth === 'frown') {
    const up = look.mouth === 'smile';
    const arc = new THREE.TorusGeometry(0.14, 0.03, 5, 10, Math.PI * 0.8);
    place(arc, { r: [0, 0, up ? Math.PI * 1.1 : Math.PI * 0.1], s: [1, 1, 0.8] });
    place(arc, { p: [o.x, o.y + (up ? 0.07 : -0.05), o.z + 0.005], r: mrot });
    parts.push(paint(arc, dark));
  } else if (look.mouth === 'fangs') {
    const gape = new THREE.SphereGeometry(0.2, sw, 8, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5);
    place(gape, { s: [1.25, 0.9, 0.3] });
    place(gape, { p: [o.x, o.y + 0.08, o.z + 0.01], r: mrot });
    parts.push(paint(gape, dark));
    for (const sx of [-1, 1]) {
      const fang = new THREE.ConeGeometry(0.045, 0.12, 5);
      place(fang, { p: [sx * 0.13, -0.045, 0.03], r: [Math.PI, 0, 0] });
      place(fang, { p: [o.x, o.y + 0.08, o.z + 0.01], r: mrot });
      parts.push(paint(fang, rgb('#fff6e0')));
    }
  }
  const face = merge(parts);
  face.scale(r, r, r);

  const out = { body, face, faceMat: detailMaterial(S) };
  slimeCache.set(key, out);
  return out;
}

// The slime's own flashing material: its color with a jelly edge and highlight.
export const slimeMaterial = (S, color) => creatureMaterial(S, color, { jelly: S.id === 'lowpoly' ? 0.35 : 0.55 });

// ---------------------------------------------------------------------------
// Stone and moss builders (golem)
// ---------------------------------------------------------------------------
// A cut boulder: a box with its corners knocked off and every point nudged, as a
// flat shaded convex hull. `top` scales the upper half ([x, z]) for wedges.
function stone(rand, w, h, d, { chamfer = 0.24, jitter = 0.07, top = [1, 1] } = {}) {
  const pts = [];
  const c = chamfer * Math.min(w, h, d);
  const j = () => (rand() - 0.5) * 2 * jitter * Math.min(w, h, d);
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const kx = sy > 0 ? top[0] : 1;
        const kz = sy > 0 ? top[1] : 1;
        const x = (sx * w * kx) / 2;
        const y = (sy * h) / 2;
        const z = (sz * d * kz) / 2;
        pts.push(new THREE.Vector3(x - sx * c + j(), y + j(), z + j()));
        pts.push(new THREE.Vector3(x + j(), y - sy * c + j(), z + j()));
        pts.push(new THREE.Vector3(x + j(), y + j(), z - sz * c + j()));
      }
    }
  }
  return new ConvexGeometry(pts);
}

// Paint a placed stone: one tone per facet, darker toward the ground, and a
// dusting of moss on faces that look up when `mossy` is set (0..1).
function paintStone(geo, rock, moss, { mossy = 0, low = 0, high = 2, shade = 1 } = {}) {
  return paint(geo, (x, y, z, nx, ny, nz) => {
    const facet = Math.sin(nx * 12.9898 + ny * 78.233 + nz * 37.719) * 43758.5453;
    const tone = 0.86 + (facet - Math.floor(facet)) * 0.2;
    const h = 0.8 + 0.24 * smooth(low, high, y);
    let c = [rock[0] * tone * h * shade, rock[1] * tone * h * shade, rock[2] * tone * h * shade];
    if (mossy > 0 && ny > 0.55) c = mix(c, moss, Math.min(1, mossy * smooth(0.55, 0.9, ny)));
    return c;
  });
}

// A soft mound of moss: a welded dome with lumps and a scalloped, drooping hem.
function mossMound(rand, rx, ry, rz, moss, { droop = 0.25, lobes = 5, cover = 0.62 } = {}) {
  let g = new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI * cover);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  const pos = g.attributes.position;
  const ph = [rand() * 6.28, rand() * 6.28, rand() * 6.28];
  const tones = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(x, z);
    const lump = Math.sin(x * 5.1 + ph[0]) * Math.sin(z * 4.3 + ph[1]) * 0.09 + Math.sin(ang * 3 + y * 4 + ph[2]) * 0.05;
    const hem = smooth(0.25, -0.35, y);
    const lobe = 0.5 + 0.5 * Math.sin(ang * lobes + ph[0]);
    const r = 1 + lump + hem * 0.06;
    pos.setXYZ(i, x * r * rx, (y * r - hem * droop * lobe) * ry, z * r * rz);
    tones[i] = 0.72 + 0.34 * smooth(-0.4, 0.9, y) + lump * 1.4;
  }
  g.computeVertexNormals();
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = tones[i];
    out[i * 3] = moss[0] * t * (0.92 + 0.08 * t);
    out[i * 3 + 1] = moss[1] * t;
    out[i * 3 + 2] = moss[2] * t * (1.12 - 0.12 * t);
  }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return g;
}

function mushroom(P, size) {
  const stem = paint(place(new THREE.CylinderGeometry(0.035, 0.05, 0.16, 6), { p: [0, 0.08, 0] }), rgb(P.mushStem));
  const cap = paint(place(new THREE.SphereGeometry(0.13, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), { p: [0, 0.14, 0], s: [1, 0.72, 1] }), rgb(P.mushCap));
  const under = paint(place(new THREE.CircleGeometry(0.13, 10), { p: [0, 0.14, 0], r: [Math.PI / 2, 0, 0] }), rgb(P.mushStem, 0.8));
  return place(merge([stem, cap, under]), { s: size });
}

// ---------------------------------------------------------------------------
// Mossy golem
// ---------------------------------------------------------------------------
// Built to the same anchor points the creature code animates: two legs centered
// on their own origin, a body in ground space, two arms hanging from a shoulder
// pivot at their origin. Seven meshes in all (was seventeen).
const golemCache = new Map();

export function golemLook(S) {
  if (golemCache.has(S.id)) return golemCache.get(S.id);
  const P = S.palette;
  const rock = rgb(P.rock);
  // Moss sits a step darker and cooler than the grass, so the golem never melts into it.
  const pm = rgb(P.moss);
  const moss = [pm[0] * 0.5, pm[1] * 0.66, pm[2] * 0.82];
  const tuft = mix(pm, [1, 1, 0.7], 0.15);
  const rand = mulberry32(7411);
  const st = (w, h, d, o, xf, po) => paintStoneLater(place(stone(rand, w, h, d, o), xf), po);
  const pending = [];
  function paintStoneLater(geo, po) {
    pending.push([geo, po]);
    return geo;
  }
  const finish = (list) => {
    for (const [g, po] of pending) paintStone(g, rock, moss, po);
    pending.length = 0;
    return merge(list);
  };
  const blade = (x, y, z, lean, h = 0.2) =>
    paint(place(new THREE.ConeGeometry(0.035, h, 4), { p: [x, y + h * 0.4, z], r: [lean * 0.6, 0, -lean] }), tuft);

  // Legs: a squat block on a toe slab, moss between the toes.
  const legs = [-1, 1].map((sx) =>
    finish([
      st(0.46, 0.56, 0.5, { top: [0.86, 0.86] }, { p: [0, 0.0, 0], r: [0, sx * 0.2, 0] }, { low: -0.3, high: 0.4, shade: 0.9 }),
      st(0.5, 0.2, 0.42, { chamfer: 0.3 }, { p: [sx * 0.03, -0.18, 0.26], r: [0.1, sx * 0.25, 0] }, { low: -0.3, high: 0.4, shade: 0.84, mossy: 0.3 }),
      place(mossMound(rand, 0.2, 0.12, 0.17, moss, { droop: 0.3, lobes: 3 }), { p: [sx * 0.02, 0.27, -0.03] }),
    ])
  );

  // Body: waist, a chest that widens to the shoulders, shoulder boulders, a low
  // head under a heavy brow, a moss mantle over the top and a socket for the core.
  const body = finish([
    st(0.86, 0.42, 0.62, { top: [1.1, 1.05] }, { p: [0, 0.62, 0] }, { low: 0.3, high: 1.9, shade: 0.88 }),
    st(1.16, 0.92, 0.98, { top: [1.36, 1.0], chamfer: 0.2 }, { p: [0, 1.16, -0.02], r: [0.06, 0, 0] }, { low: 0.3, high: 1.9 }),
    st(0.62, 0.52, 0.7, { chamfer: 0.3 }, { p: [-0.8, 1.52, -0.04], r: [0.1, 0.3, 0.32] }, { low: 0.3, high: 1.9, shade: 1.04 }),
    st(0.6, 0.5, 0.68, { chamfer: 0.3 }, { p: [0.8, 1.5, -0.02], r: [-0.08, -0.25, -0.3] }, { low: 0.3, high: 1.9, shade: 1.04 }),
    // head, jaw, brow
    st(0.56, 0.44, 0.5, { top: [0.92, 0.9] }, { p: [0, 1.5, 0.52], r: [0.1, 0, 0] }, { low: 0.9, high: 1.9, shade: 0.98 }),
    st(0.44, 0.16, 0.3, { chamfer: 0.3 }, { p: [0, 1.29, 0.66], r: [-0.12, 0, 0] }, { low: 0.9, high: 1.9, shade: 0.8 }),
    st(0.64, 0.14, 0.3, { chamfer: 0.28 }, { p: [0, 1.73, 0.66], r: [0.42, 0, 0] }, { low: 1.2, high: 1.9, shade: 1.04 }),
    // a chipped plate on the chest and loose stones on the deck between the shoulders
    st(0.5, 0.34, 0.14, { chamfer: 0.3 }, { p: [0, 0.98, 0.48], r: [-0.08, 0, 0.04] }, { low: 0.3, high: 1.9, shade: 1.06 }),
    st(0.26, 0.14, 0.22, { chamfer: 0.3 }, { p: [-0.36, 1.68, 0.22], r: [0, 0.4, 0.1] }, { low: 0.3, high: 1.9, shade: 1.08 }),
    st(0.2, 0.12, 0.18, { chamfer: 0.3 }, { p: [0.4, 1.67, 0.26], r: [0, -0.3, -0.1] }, { low: 0.3, high: 1.9, shade: 1.1 }),
    // core socket on the back: four stones framing the weak point
    st(0.2, 0.5, 0.16, {}, { p: [-0.27, 1.15, -0.56], r: [0, 0, 0.1] }, { low: 0.3, high: 1.9, shade: 0.74 }),
    st(0.2, 0.5, 0.16, {}, { p: [0.27, 1.15, -0.56], r: [0, 0, -0.1] }, { low: 0.3, high: 1.9, shade: 0.74 }),
    st(0.5, 0.16, 0.16, {}, { p: [0, 1.47, -0.56] }, { low: 0.3, high: 1.9, shade: 0.74 }),
    st(0.44, 0.14, 0.16, {}, { p: [0, 0.85, -0.56] }, { low: 0.3, high: 1.9, shade: 0.74 }),
    // moss: a mantle over the upper back and pads behind the shoulders, so the
    // stone shoulders, deck and head stay readable from above
    place(mossMound(rand, 0.6, 0.3, 0.4, moss, { droop: 0.7, lobes: 5 }), { p: [0, 1.64, -0.3] }),
    place(mossMound(rand, 0.26, 0.18, 0.26, moss, { droop: 0.6, lobes: 4 }), { p: [-0.9, 1.74, -0.2] }),
    place(mossMound(rand, 0.22, 0.16, 0.24, moss, { droop: 0.6, lobes: 4 }), { p: [0.92, 1.72, -0.18] }),
    blade(-0.3, 1.86, -0.3, 0.3),
    blade(-0.2, 1.88, -0.42, -0.2, 0.26),
    blade(-0.12, 1.88, -0.26, 0.1, 0.18),
    blade(0.2, 1.86, -0.44, -0.35, 0.22),
    place(mushroom(P, 1.1), { p: [0.4, 1.84, -0.3], r: [0.1, 0, -0.2] }),
    place(mushroom(P, 0.7), { p: [0.58, 1.78, -0.16], r: [0.3, 0, -0.45] }),
    place(mushroom(P, 0.55), { p: [0.28, 1.86, -0.14], r: [0.35, 0, 0.1] }),
  ]);

  // Eyes: two slanted slits under the brow (danger colored material, set by the caller).
  const eyes = merge(
    [-1, 1].map((sx) => paint(place(new THREE.SphereGeometry(0.075, 10, 8), { p: [sx * 0.14, 1.57, 0.765], r: [0, 0, sx * 0.32], s: [1.3, 0.75, 0.55] }), [1, 1, 1]))
  );

  // Arms: upper arm, a big forearm boulder with knuckle stones, moss on the wrist.
  const arms = [-1, 1].map((sx) =>
    finish([
      st(0.36, 0.46, 0.38, { top: [1.1, 1.1] }, { p: [sx * 0.02, -0.2, 0], r: [0, sx * 0.3, sx * 0.08] }, { low: -1, high: 0.1, shade: 0.92 }),
      st(0.6, 0.62, 0.64, { top: [0.82, 0.82], chamfer: 0.26 }, { p: [sx * 0.04, -0.68, 0.03], r: [0.1, sx * -0.2, 0] }, { low: -1, high: 0.1 }),
      st(0.2, 0.2, 0.2, { chamfer: 0.3 }, { p: [sx * 0.04 - 0.19, -0.9, 0.3], r: [0.4, 0.2, 0] }, { low: -1, high: 0.1, shade: 1.08 }),
      st(0.2, 0.22, 0.2, { chamfer: 0.3 }, { p: [sx * 0.04, -0.93, 0.33], r: [0.3, -0.1, 0.2] }, { low: -1, high: 0.1, shade: 1.08 }),
      st(0.2, 0.2, 0.2, { chamfer: 0.3 }, { p: [sx * 0.04 + 0.19, -0.9, 0.3], r: [0.5, 0.3, -0.2] }, { low: -1, high: 0.1, shade: 1.08 }),
      place(mossMound(rand, 0.3, 0.16, 0.3, moss, { droop: 0.6, lobes: 4 }), { p: [sx * 0.03, -0.4, -0.02] }),
    ])
  );

  const out = { legs, body, eyes, arms };
  golemCache.set(S.id, out);
  return out;
}

// ---------------------------------------------------------------------------
// Leaves (thorn spitter)
// ---------------------------------------------------------------------------
// A solid, pointed leaf that starts at the origin and grows along +Z: folded
// along its midrib, arched, painted with a pale rib, dark edge and dark underside.
function leaf(len, width, color, { arch = 0.2, fold = 0.35, droop = 0.1, thick = 0.035, tip = null, seg = 9 } = {}) {
  let g = new THREE.SphereGeometry(1, 8, seg);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  g.rotateX(Math.PI / 2); // poles onto the Z axis
  const pos = g.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const tipC = tip || color;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    const ring = Math.sqrt(Math.max(1e-6, 1 - z * z));
    const cx = pos.getX(i) / ring;
    const cy = pos.getY(i) / ring;
    const t = (z + 1) / 2;
    const w = width * Math.pow(t, 0.55) * Math.pow(1 - t, 0.8) * 2.05;
    const X = cx * w;
    const Y = cy * thick * (0.4 + ring * 0.6) + Math.abs(X) * fold + Math.sin(t * Math.PI * 0.85) * arch * len - t * t * droop * len;
    pos.setXYZ(i, X, Y, t * len);
    const rib = 1 - smooth(0.0, 0.3, Math.abs(cx));
    const k = (cy < -0.2 ? 0.7 : 0.88 + rib * 0.3 - smooth(0.75, 1, Math.abs(cx)) * 0.14) * (0.9 + 0.14 * t);
    const c = mix(color, tipC, smooth(0.6, 1, t));
    cols[i * 3] = c[0] * k;
    cols[i * 3 + 1] = c[1] * k;
    cols[i * 3 + 2] = c[2] * k;
  }
  g.computeVertexNormals();
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

// ---------------------------------------------------------------------------
// Thorn spitter
// ---------------------------------------------------------------------------
// Anchors match the creature code: a rosette on the ground, a stem from the
// ground to the head pivot at y 0.95, a head built around its own origin facing
// +Z, a mouth disc and a hood over the face. Five meshes (was eighteen).
const spitterCache = new Map();

export function spitterLook(S) {
  if (spitterCache.has(S.id)) return spitterCache.get(S.id);
  const P = S.palette;
  const rand = mulberry32(2203);
  const green = rgb(P.leaf);
  const deep = [green[0] * 0.6, green[1] * 0.72, green[2] * 0.8];
  const pale = mix(green, [1, 1, 0.75], 0.35);
  const pod = rgb(P.spitter);
  const lip = rgb(P.spitterLip);
  const bone = rgb('#fff3dc');
  const dark = rgb(P.eye);
  const round = Math.max(8, Math.round(14 * Math.min(1.3, S.detail)));

  // Rosette: long and short leaves alternating, arched off the ground.
  const rosette = [];
  for (let i = 0; i < 7; i++) {
    const long = i % 2 === 0;
    const a = (i / 7) * Math.PI * 2 + 0.2 + (rand() - 0.5) * 0.25;
    const g = leaf(long ? 1.0 : 0.72, long ? 0.2 : 0.17, long ? green : deep, { arch: long ? 0.16 : 0.3, droop: long ? 0.22 : 0.1, tip: long ? pale : green });
    rosette.push(place(g, { p: [0, 0.03, 0], r: [long ? -0.08 : -0.3, a, 0], order: 'YXZ' }));
  }
  rosette.push(paint(place(new THREE.SphereGeometry(0.2, round, 8), { p: [0, 0.06, 0], s: [1, 0.55, 1] }), deep));

  // Stem: bows back, then forward to the head, with thorns and two small leaves.
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0.3, -0.1),
    new THREE.Vector3(0, 0.62, -0.1),
    new THREE.Vector3(0, 0.95, 0),
  ]);
  const stem = [paint(new THREE.TubeGeometry(curve, 10, 0.085, 7), (x, y) => [deep[0] * (0.9 + y * 0.3), deep[1] * (0.9 + y * 0.3), deep[2] * (0.9 + y * 0.3)])];
  for (let i = 0; i < 5; i++) {
    const t = 0.2 + i * 0.16;
    const at = curve.getPoint(t);
    const a = i * 2.4 + 0.6;
    const thorn = new THREE.ConeGeometry(0.035, 0.15, 5);
    place(thorn, { p: [0, 0.13, 0] });
    place(thorn, { r: [1.15, a, 0], order: 'YXZ' });
    place(thorn, { p: [at.x, at.y, at.z] });
    stem.push(paint(thorn, (x, y, z, nx, ny) => mix(deep, bone, 0.55)));
  }
  for (const sx of [-1, 1]) {
    const at = curve.getPoint(0.45);
    stem.push(place(leaf(0.34, 0.1, green, { arch: 0.25, droop: 0.3 }), { p: [at.x, at.y, at.z], r: [-0.5, sx * 1.9, 0], order: 'YXZ' }));
  }

  // Head: a spotted pod with a toothed mouth, a collar of sepals and two eyes.
  const head = [];
  const bulb = new THREE.SphereGeometry(0.38, round + 4, round);
  place(bulb, { s: [1, 0.92, 1.08] });
  const spots = [];
  for (let i = 0; i < 14; i++) {
    const v = new THREE.Vector3(rand() * 2 - 1, rand() * 1.2 - 0.2, rand() * 1.6 - 1.1).normalize();
    spots.push([v.x, v.y, v.z, 0.09 + rand() * 0.07]);
  }
  paint(bulb, (x, y, z) => {
    const l = Math.hypot(x, y, z) || 1;
    let k = 0.86 + 0.2 * smooth(-0.3, 0.35, y) - 0.16 * smooth(0.22, 0.4, z);
    let spot = 0;
    for (const sp of spots) spot = Math.max(spot, smooth(Math.cos(sp[3]), Math.cos(sp[3] * 0.7), (x * sp[0] + y * sp[1] + z * sp[2]) / l));
    const c = mix(pod, mix(pod, [1, 1, 1], 0.5), spot);
    return [c[0] * k, c[1] * k, c[2] * k];
  });
  head.push(bulb);
  head.push(paint(place(new THREE.TorusGeometry(0.2, 0.06, 7, round + 2), { p: [0, 0, 0.345] }), (x, y, z) => mix(lip, pod, smooth(0.38, 0.3, z) * 0.5)));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.39;
    const tooth = new THREE.ConeGeometry(0.032, 0.11, 5);
    place(tooth, { p: [0, 0.05, 0] });
    place(tooth, { r: [Math.PI / 2 + 0.5, 0, 0] }); // lean in over the mouth
    place(tooth, { p: [0, 0.17, 0.395] });
    place(tooth, { r: [0, 0, a] });
    head.push(paint(tooth, bone));
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.52;
    const g = leaf(0.5, 0.16, deep, { arch: 0.1, droop: 0.0, fold: 0.3, tip: pale });
    place(g, { r: [-Math.PI / 2 - 0.55, 0, 0] }); // point outward and sweep back
    place(g, { p: [0, 0.14, -0.2] });
    place(g, { r: [0, 0, a] });
    head.push(g);
  }
  for (const sx of [-1, 1]) {
    head.push(paint(place(new THREE.SphereGeometry(0.062, 8, 6), { p: [sx * 0.16, 0.215, 0.3], r: [-0.5, sx * 0.4, 0], s: [1, 1.3, 0.5] }), dark));
    head.push(paint(place(new THREE.SphereGeometry(0.02, 6, 4), { p: [sx * 0.16 + 0.02, 0.25, 0.325] }), [1, 1, 1]));
  }

  // Hood: a broad leaf curved over the face, longest at the center like a visor.
  const U = 12;
  const V = 9;
  const hp = [];
  const hc = [];
  const hi = [];
  for (let iv = 0; iv <= V; iv++) {
    for (let iu = 0; iu <= U; iu++) {
      const u = (iu / U) * 2 - 1;
      const v = iv / V;
      const reach = 0.56 + 0.14 * Math.pow(1 - Math.abs(u), 1.5) - 0.05 * Math.abs(Math.sin(u * Math.PI * 2.5)) * v;
      const theta = 0.12 + v * Math.PI * reach;
      const phi = u * Math.PI * 0.42 * (0.55 + 0.45 * Math.sin(Math.min(1, v * 1.5) * Math.PI * 0.5));
      const r = 0.5 + 0.02 * Math.cos(u * Math.PI * 5) * v;
      hp.push(r * Math.sin(theta) * Math.sin(phi), r * Math.cos(theta), r * Math.sin(theta) * Math.cos(phi));
      const rib = 1 - smooth(0.0, 0.12, Math.abs(u));
      const vein = 1 - smooth(0.0, 0.06, Math.abs(Math.abs(u) - 0.5));
      const edge = Math.max(smooth(0.82, 1, Math.abs(u)), smooth(0.86, 1, v));
      const k = 0.95 + vein * 0.14 * v;
      let c = mix(deep, pale, rib * 0.8);
      c = mix(c, pod, edge * 0.85);
      hc.push(c[0] * k, c[1] * k, c[2] * k);
    }
  }
  for (let iv = 0; iv < V; iv++) {
    for (let iu = 0; iu < U; iu++) {
      const a = iv * (U + 1) + iu;
      const b = a + 1;
      const c = a + U + 1;
      const d2 = c + 1;
      hi.push(a, c, b, b, c, d2);
    }
  }
  const hood = new THREE.BufferGeometry();
  hood.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3));
  hood.setAttribute('color', new THREE.Float32BufferAttribute(hc, 3));
  hood.setIndex(hi);
  hood.computeVertexNormals();

  // The glowing throat: a shallow dome so the wind-up glow shows from above.
  const mouth = paint(place(new THREE.SphereGeometry(0.19, round, 6, 0, Math.PI * 2, 0, Math.PI / 2), { r: [Math.PI / 2, 0, 0], s: [1, 1, 0.42] }), [1, 1, 1]);

  const out = { rosette: merge(rosette), stem: merge(stem), head: merge(head), hood, mouth };
  spitterCache.set(S.id, out);
  return out;
}
