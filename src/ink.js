import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// Ink outlines. Where a line goes is decided from what the picture is made of, not
// from how the surface happens to shade at this angle:
//
//   1. Every mesh on layer 0 is drawn once more into a small buffer that holds, per
//      pixel, WHICH PART it is (an id) and which way the surface faces (its normal).
//      A part is one smooth piece of a model: a head, an arm, the flat top of a stump.
//      Parts are found from the geometry itself the first time a mesh is drawn
//      (`inkParts`), so nobody has to tag a model.
//   2. One screen pass turns that buffer into ink. A pixel is inked when
//        - a different part stands in front of it by more than `gap` (a silhouette),
//        - two parts meet there at an angle sharper than `crease` (a fold, a seam),
//        - or its own part folds over itself by more than `fold`.
//      A patch painted on a surface (moss on a golem, a strap on a tunic) is a
//      different part with no gap and no angle, so it gets no line.
//   3. The line is drawn on one side, behind the edge, at one width, so a thin thing
//      (an arrow, a staff) keeps its color and gets a line around it instead of
//      turning into a black bar. The width is a share of the picture's height, the
//      same on every screen.
//   4. The lines are then smoothed along their length (FXAA on the ink alone), so
//      they are as soft as the edges of the shapes they follow. Nothing else in the
//      picture is filtered.
//
// Things on layer 1 that write depth (tree crowns and trunks, which are cut away
// around the hunter) have no id. They show up as "something in front that the id
// buffer does not know" and get lines from depth alone, with a wider tolerance.
//
// `?ink=0` draws the lines the old way (normal and depth differences), to compare.
// `?ink=width:3,crease:40` overrides values. `?ink=show:1` paints the parts, `show:2`
// the ink alone.

export const INK = {
  on: true, // false: the old outline pass
  width: 2, // line width in pixels on a picture 1080 pixels high
  gap: 0.07, // meters one part must stand in front of another (more than a painted patch stands proud)
  fold: 0.1, // meters a part must stand in front of itself
  crease: 28, // degrees between two parts that touch
  inner: 0.7, // weight of the lines inside a shape against its outline (0.5 to 1)
  hard: 62, // degrees: a sharper edge than this splits one shape into two parts (set before the first frame)
  loose: 0.3, // meters, between two things without ids (tree crowns)
  mixed: 0.15, // meters, between a thing without an id and a part
  smooth: true, // smooth the lines
  show: 0, // 0 the game, 1 parts as colors, 2 ink alone
};

if (typeof location !== 'undefined') {
  const q = new URLSearchParams(location.search).get('ink');
  if (q === '0') INK.on = false;
  else if (q) {
    for (const kv of q.split(',')) {
      const [k, v] = kv.split(':');
      if (k in INK) INK[k] = typeof INK[k] === 'boolean' ? v !== '0' : +v;
    }
  }
}

// ---------------------------------------------------------------------------
// Parts: which smooth piece of a model each vertex belongs to
// ---------------------------------------------------------------------------
// Two triangles are one part when they share an edge and their normals agree there
// (within `hard` degrees). Vertices are matched by position, because merged models
// do not share them. Smooth shading makes a ball one part; a box is six; a faceted
// boulder with shallow facets is one, so it gets a clean outline and no web of lines.
const analysed = new WeakMap(); // geometry -> vertex count when its parts were found
const MAX_VERTS = 400000;

export function inkParts(geo, hardDeg = INK.hard) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  if (!pos || !nor || pos.count > MAX_VERTS || pos.count < 3) return 0;
  const n = pos.count;
  const index = geo.index ? geo.index.array : null;
  const corners = index ? index.length : n;
  const vert = index ? (i) => index[i] : (i) => i;

  const parent = new Uint32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (a) => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };
  const union = (a, b) => {
    a = find(a);
    b = find(b);
    if (a !== b) parent[b] = a;
  };

  // Weld by position on a grid of a hundred-thousandth of the model's size.
  if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const size = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z, 1e-6);
  const Q = 100000 / size;
  const CELLS = 131072;
  const weld = new Uint32Array(n);
  const seen = new Map();
  let welded = 0;
  for (let i = 0; i < n; i++) {
    const key = (Math.round((pos.getX(i) - bb.min.x) * Q) * CELLS + Math.round((pos.getY(i) - bb.min.y) * Q)) * CELLS + Math.round((pos.getZ(i) - bb.min.z) * Q);
    let w = seen.get(key);
    if (w === undefined) seen.set(key, (w = welded++));
    weld[i] = w;
  }

  const cosHard = Math.cos((hardDeg * Math.PI) / 180);
  const agree = (a, b) => {
    const ax = nor.getX(a), ay = nor.getY(a), az = nor.getZ(a);
    const bx = nor.getX(b), by = nor.getY(b), bz = nor.getZ(b);
    const la = Math.hypot(ax, ay, az);
    const lb = Math.hypot(bx, by, bz);
    if (la < 1e-6 || lb < 1e-6) return true;
    return (ax * bx + ay * by + az * bz) / (la * lb) > cosHard;
  };
  // First corner seen on each welded edge: corner index of the edge's start.
  const edges = new Map();
  for (let t = 0; t + 2 < corners; t += 3) {
    const a = vert(t);
    const b = vert(t + 1);
    const c = vert(t + 2);
    union(a, b);
    union(a, c);
    for (let e = 0; e < 3; e++) {
      const u = vert(t + e);
      const v = vert(t + ((e + 1) % 3));
      const wu = weld[u];
      const wv = weld[v];
      if (wu === wv) continue;
      const key = wu < wv ? wu * welded + wv : wv * welded + wu;
      const first = edges.get(key);
      if (first === undefined) {
        edges.set(key, t + e);
        continue;
      }
      const ft = first - (first % 3);
      let u2 = vert(first);
      let v2 = vert(ft + ((first - ft + 1) % 3));
      if (weld[u2] !== wu) [u2, v2] = [v2, u2];
      if (agree(u, u2) && agree(v, v2)) union(u, u2);
    }
  }

  // Number the parts, counting only vertices some triangle uses.
  const ids = new Uint16Array(n);
  const number = new Map();
  for (let i = 0; i < corners; i++) {
    const r = find(vert(i));
    if (!number.has(r)) number.set(r, number.size);
  }
  for (let i = 0; i < n; i++) ids[i] = (number.get(find(i)) ?? 0) % 65535;
  geo.setAttribute('inkPart', new THREE.BufferAttribute(ids, 1));
  return number.size;
}

// Give every mesh the outline pass will draw its parts. Called before the frame's
// first render, so the new attribute is uploaded with the others. A geometry is
// looked at once, and again only if its vertex count changes.
export function prepareInk(scene) {
  scene.traverseVisible((o) => {
    if (!o.isMesh || !(o.layers.mask & 1)) return;
    const geo = o.geometry;
    const pos = geo && geo.attributes.position;
    if (!pos || analysed.get(geo) === pos.count) return;
    analysed.set(geo, pos.count);
    const have = geo.attributes.inkPart;
    if (have && have.count === pos.count) return; // a builder brought its own parts
    if (have) geo.deleteAttribute('inkPart');
    inkParts(geo);
  });
}

// ---------------------------------------------------------------------------
// The id and normal buffer
// ---------------------------------------------------------------------------
// One material draws every mesh (as scene.overrideMaterial). It keeps three's own
// vertex chunks, so skinned, instanced and morphed meshes are outlined where they
// are drawn. Output: red and green hold a 16 bit id (object, part and instance mixed),
// blue and alpha the view-space normal's x and y.
export function createInkMaterial() {
  const mat = new THREE.ShaderMaterial({
    uniforms: { inkSeed: { value: 0 } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <batching_pars_vertex>
      #include <uv_pars_vertex>
      #include <displacementmap_pars_vertex>
      #include <morphtarget_pars_vertex>
      #include <skinning_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      #include <clipping_planes_pars_vertex>
      attribute float inkPart;
      uniform int inkSeed;
      varying vec3 vInkNormal;
      varying vec2 vInkId;
      void main() {
        #include <uv_vertex>
        #include <batching_vertex>
        #include <beginnormal_vertex>
        #include <morphinstance_vertex>
        #include <morphnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <defaultnormal_vertex>
        vInkNormal = normalize(transformedNormal);
        #include <begin_vertex>
        #include <morphtarget_vertex>
        #include <skinning_vertex>
        #include <displacementmap_vertex>
        #include <project_vertex>
        #include <logdepthbuf_vertex>
        #include <clipping_planes_vertex>
        int h = inkSeed + int(inkPart + 0.5) * 40503;
        #ifdef USE_INSTANCING
          h += gl_InstanceID * 9973;
        #endif
        h = 1 + (h & 0x7fffffff) % 65535;
        vInkId = vec2(float(h / 256), float(h % 256)) / 255.0;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vInkNormal;
      varying vec2 vInkId;
      #include <logdepthbuf_pars_fragment>
      #include <clipping_planes_pars_fragment>
      void main() {
        #include <clipping_planes_fragment>
        #include <logdepthbuf_fragment>
        vec3 n = normalize(vInkNormal);
        gl_FragColor = vec4(vInkId, n.xy * 0.5 + 0.5);
      }
    `,
    blending: THREE.NoBlending,
  });
  // A stable number per object, so two meshes never share an id by accident of
  // where they stand this frame.
  mat.onBeforeRender = function (renderer, scene, camera, geometry, object) {
    this.uniforms.inkSeed.value = (Math.imul(object.id, 0x9e3779b1) >>> 12) & 0xffff;
    this.uniformsNeedUpdate = true;
  };
  return mat;
}

// ---------------------------------------------------------------------------
// The pass that turns ids, normals and depth into ink
// ---------------------------------------------------------------------------
const edgeFrag = /* glsl */ `
uniform sampler2D tG;
uniform highp sampler2D tGDepth;
uniform highp sampler2D tDepth;
uniform vec2 texel;
uniform mat4 invProj;
uniform int inner; // pixels: the near ring of samples (creases)
uniform int outer; // pixels: the far ring (silhouettes)
uniform float gap;
uniform float fold;
uniform float loose;
uniform float mixed;
uniform float cosCrease;
uniform float creaseOther;

const float UNKNOWN = 0.12; // meters something must stand in front of every part nearby to count as "no id"

ivec2 px;
ivec2 last;
ivec2 pixel(ivec2 o) { return clamp(px + o, ivec2(0), last); }
vec3 viewAt(ivec2 q, float depth) {
  vec4 p = invProj * vec4((vec2(q) + 0.5) * texel * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
// View position of a pixel on the id buffer, and of what the color pass drew there.
vec3 partAt(ivec2 o) { ivec2 q = pixel(o); return viewAt(q, texelFetch(tGDepth, q, 0).x); }
vec3 seenAt(ivec2 o) { ivec2 q = pixel(o); return viewAt(q, texelFetch(tDepth, q, 0).x); }
vec4 idAt(ivec2 o) { return texelFetch(tG, pixel(o), 0); }
vec3 normalOf(vec4 g) {
  vec2 xy = g.ba * 2.0 - 1.0;
  return vec3(xy, sqrt(max(0.0, 1.0 - dot(xy, xy))));
}
bool differ(vec4 a, vec4 b) { return abs(a.r - b.r) + abs(a.g - b.g) > 0.002; }
// A filtered sample between four pixels is their average: it equals the middle
// pixel's id only when all four hold that id.
bool mixedAt(vec4 g0, vec2 o) {
  vec4 g = texture2D(tG, (vec2(px) + 0.5 + o) * texel);
  return abs(g.r - g0.r) + abs(g.g - g0.g) > 0.0003;
}

// Is p inked because of its neighbor q?  P: view position, n: normal, g: id texel,
// u: true when the pixel shows something without an id. close: q is on the near ring.
float inkFrom(vec3 Pp, vec3 np, vec4 gp, bool up, vec3 Pq, vec3 nq, vec4 gq, bool uq, bool close) {
  vec3 d = Pq - Pp;
  if (up != uq) {
    // One of the two has no id (a tree). Its depth comes from the multisampled color
    // pass and can sit a pixel off the shape, so this line straddles the edge: one
    // ring on each side.
    if (!close) return 0.0;
    if (d.z > 0.004 && dot(np, d) > mixed) return 1.0;
    if (up && d.z < -0.004 && dot(nq, -d) > mixed) return 1.0;
    return 0.0;
  }
  bool other = differ(gp, gq);
  float side = length(d.xy);
  float need = up ? loose : other ? gap + 0.6 * side : fold + 0.35 * length(d);
  // q is nearer to the eye and stands in front of p's own surface: q covers p.
  if (d.z > 0.004 && dot(np, d) > need) return 1.0;
  if (!close || up || !other) return 0.0;
  // Two parts that touch here: a line when they meet at an angle, unless one covers
  // the other (then the line is the silhouette's, on the far side).
  if (d.z < -0.004 && dot(nq, -d) > need) return 0.0;
  if (dot(np, nq) >= cosCrease) return 0.0;
  // An inner line is lighter than an outline: full on one side of the seam (always
  // the same part's side) and partly on the other.
  return gp.r < gq.r || (gp.r == gq.r && gp.g < gq.g) ? 1.0 : creaseOther;
}

void main() {
  px = ivec2(gl_FragCoord.xy);
  last = textureSize(tG, 0) - 1;
  // The near ring: the eight neighbors. The far ring: four more, straight out.
  ivec2 off[12];
  off[0] = ivec2(inner, 0);
  off[1] = ivec2(-inner, 0);
  off[2] = ivec2(0, inner);
  off[3] = ivec2(0, -inner);
  off[4] = ivec2(outer, 0);
  off[5] = ivec2(-outer, 0);
  off[6] = ivec2(0, outer);
  off[7] = ivec2(0, -outer);
  off[8] = ivec2(inner, inner);
  off[9] = ivec2(-inner, -inner);
  off[10] = ivec2(inner, -inner);
  off[11] = ivec2(-inner, inner);

  vec4 g0 = idAt(ivec2(0));
  vec3 n0 = normalOf(g0);
  vec3 Pg0 = partAt(ivec2(0));
  vec3 Pc0 = seenAt(ivec2(0));

  // Most of the picture is the inside of one part, with nothing in front: find that
  // out cheaply and stop. (z is negative into the screen, so nearer is larger.)
  bool busy = Pc0.z > Pg0.z + UNKNOWN;
  if (!busy) {
    if (inner == 1 && outer == 2) {
      // Four filtered samples, each the average of a 2 by 2 block, cover all twelve neighbors.
      busy = mixedAt(g0, vec2(1.5, 0.5)) || mixedAt(g0, vec2(-0.5, 1.5)) || mixedAt(g0, vec2(-1.5, -0.5)) || mixedAt(g0, vec2(0.5, -1.5));
    } else if (inner == 1) {
      busy = mixedAt(g0, vec2(0.5, 0.5)) || mixedAt(g0, vec2(-0.5, 0.5)) || mixedAt(g0, vec2(-0.5, -0.5)) || mixedAt(g0, vec2(0.5, -0.5));
      for (int i = 4; i < 8; i++) busy = busy || differ(g0, idAt(off[i]));
    } else {
      for (int i = 0; i < 12; i++) busy = busy || differ(g0, idAt(off[i]));
    }
  }
  if (!busy) {
    // One part all around. Does anything the color pass drew stand in front of its surface?
    for (int i = 4; i < 8; i++) busy = busy || dot(n0, seenAt(off[i]) - Pg0) > 0.04;
  }
  if (!busy) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  vec4 g[12];
  vec3 Pg[12];
  for (int i = 0; i < 12; i++) {
    g[i] = idAt(off[i]);
    Pg[i] = partAt(off[i]);
  }

  // Something drawn in color that the id buffer does not hold (a tree crown) is
  // nearer than every part around it. The color pass is multisampled, so one stray
  // sample of a neighbor is not enough: the pixel must be nearer than its neighbors
  // on the id buffer too.
  vec3 Pc[4];
  bool unk[4];
  bool someUnknown = false;
  float near0 = Pg0.z;
  for (int i = 0; i < 4; i++) {
    Pc[i] = seenAt(off[i]);
    near0 = max(near0, Pg[i].z);
    unk[i] = Pc[i].z > max(max(Pg[i].z, Pg0.z), Pg[i + 4].z) + UNKNOWN;
    someUnknown = someUnknown || unk[i];
  }
  bool u0 = Pc0.z > near0 + UNKNOWN;

  float ink = 0.0;
  if (!u0 && !someUnknown) {
    // Everything here has an id: the common case.
    for (int i = 0; i < 12; i++) {
      ink = max(ink, inkFrom(Pg0, n0, g0, false, Pg[i], normalOf(g[i]), g[i], false, i < 4 || i > 7));
    }
  } else {
    // Near something without an id: depth from the color pass decides, and the
    // surface's direction is worked out from that depth.
    vec3 P0 = u0 ? Pc0 : Pg0;
    if (u0) {
      vec3 dx = abs(Pc[0].z - Pc0.z) < abs(Pc0.z - Pc[1].z) ? Pc[0] - Pc0 : Pc0 - Pc[1];
      vec3 dy = abs(Pc[2].z - Pc0.z) < abs(Pc0.z - Pc[3].z) ? Pc[2] - Pc0 : Pc0 - Pc[3];
      n0 = normalize(cross(dx, dy));
      if (n0.z < 0.0) n0 = -n0;
    }
    for (int i = 0; i < 12; i++) {
      vec3 Pq = Pg[i];
      bool uq;
      if (i < 4) {
        uq = unk[i];
        if (uq) Pq = Pc[i];
      } else {
        vec3 c = seenAt(off[i]);
        uq = c.z > max(Pg[i].z, Pg0.z) + UNKNOWN;
        if (uq) Pq = c;
      }
      ink = max(ink, inkFrom(P0, n0, g0, u0, Pq, normalOf(g[i]), g[i], uq, i < 4 || i > 7));
    }
  }
  gl_FragColor = vec4(ink, 0.0, 0.0, 1.0);
}
`;

const vert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// GLSL for the final composite: the ink at a pixel, smoothed along the line. This is
// FXAA (the usual edge-following filter) run on the ink mask only, so the line gets
// soft steps and the picture under it is not blurred.
export const inkSampleGlsl = /* glsl */ `
uniform sampler2D tInk;
uniform vec2 inkTexel;
uniform float inkSmooth;
float inkRaw(vec2 uv) { return texture2D(tInk, uv).r; }
float inkAt(vec2 uv) {
  float M = inkRaw(uv);
  if (inkSmooth < 0.5) return M;
  vec2 t = inkTexel;
  // Away from any line (two filtered samples cover the four neighbors) there is nothing to do.
  if (abs(inkRaw(uv + 0.5 * t) - M) + abs(inkRaw(uv - 0.5 * t) - M) < 0.02) return M;
  float N = inkRaw(uv + vec2(0.0, t.y));
  float S = inkRaw(uv - vec2(0.0, t.y));
  float E = inkRaw(uv + vec2(t.x, 0.0));
  float W = inkRaw(uv - vec2(t.x, 0.0));
  float hi = max(M, max(max(N, S), max(E, W)));
  float lo = min(M, min(min(N, S), min(E, W)));
  float range = hi - lo;
  float NE = inkRaw(uv + t);
  float SW = inkRaw(uv - t);
  float NW = inkRaw(uv + vec2(-t.x, t.y));
  float SE = inkRaw(uv + vec2(t.x, -t.y));
  float horz = abs(NW + SW - 2.0 * W) + 2.0 * abs(N + S - 2.0 * M) + abs(NE + SE - 2.0 * E);
  float vert = abs(NW + NE - 2.0 * N) + 2.0 * abs(W + E - 2.0 * M) + abs(SW + SE - 2.0 * S);
  bool isH = horz >= vert;
  float a = isH ? S : W;
  float b = isH ? N : E;
  float ga = a - M;
  float gb = b - M;
  bool aSteeper = abs(ga) >= abs(gb);
  float grad = 0.25 * max(abs(ga), abs(gb));
  float stepLen = isH ? t.y : t.x;
  float avg;
  if (aSteeper) { stepLen = -stepLen; avg = 0.5 * (a + M); } else avg = 0.5 * (b + M);
  vec2 cur = uv;
  if (isH) cur.y += stepLen * 0.5; else cur.x += stepLen * 0.5;
  vec2 along = isH ? vec2(t.x, 0.0) : vec2(0.0, t.y);
  vec2 p1 = cur - along;
  vec2 p2 = cur + along;
  float e1 = inkRaw(p1) - avg;
  float e2 = inkRaw(p2) - avg;
  bool done1 = abs(e1) >= grad;
  bool done2 = abs(e2) >= grad;
  for (int i = 0; i < 10; i++) {
    if (done1 && done2) break;
    float q = i < 4 ? 1.0 : i < 7 ? 2.0 : 4.0;
    if (!done1) { p1 -= along * q; e1 = inkRaw(p1) - avg; done1 = abs(e1) >= grad; }
    if (!done2) { p2 += along * q; e2 = inkRaw(p2) - avg; done2 = abs(e2) >= grad; }
  }
  float d1 = isH ? uv.x - p1.x : uv.y - p1.y;
  float d2 = isH ? p2.x - uv.x : p2.y - uv.y;
  bool first = d1 < d2;
  float span = d1 + d2;
  float off = -min(d1, d2) / span + 0.5;
  bool smaller = M < avg;
  bool right = ((first ? e1 : e2) < 0.0) != smaller;
  float edgeOff = right ? off : 0.0;
  // Single pixels and line ends: a small share of the neighborhood average.
  float around = (2.0 * (N + S + E + W) + NE + NW + SE + SW) / 12.0;
  float sub = smoothstep(0.0, 1.0, clamp(abs(around - M) / range, 0.0, 1.0));
  float subOff = sub * sub * 0.5;
  float f = max(edgeOff, subOff);
  vec2 at = uv;
  if (isH) at.y += f * stepLen; else at.x += f * stepLen;
  return inkRaw(at);
}
`;

export function createInkPass() {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      tG: { value: null },
      tGDepth: { value: null },
      tDepth: { value: null },
      texel: { value: new THREE.Vector2() },
      invProj: { value: new THREE.Matrix4() },
      inner: { value: 1 },
      outer: { value: 2 },
      gap: { value: INK.gap },
      fold: { value: INK.fold },
      loose: { value: INK.loose },
      mixed: { value: INK.mixed },
      cosCrease: { value: 0.88 },
      creaseOther: { value: 0.4 },
    },
    vertexShader: vert,
    fragmentShader: edgeFrag,
    depthTest: false,
    depthWrite: false,
  });
  return { material, quad: new FullScreenQuad(material) };
}

// Sample rings in whole pixels for a picture `height` pixels high.
export function inkRings(height) {
  const r = INK.width * Math.max(0.5, height / 1080);
  const inner = Math.max(1, Math.round(r / 2));
  return { inner, outer: Math.max(inner + 1, Math.round(r)) };
}

export function inkGui(root) {
  const f = root.addFolder('Ink outlines');
  f.add(INK, 'on').name('new lines (off: the old pass)');
  f.add(INK, 'width', 1, 5, 0.25).name('width (px at 1080)');
  f.add(INK, 'gap', 0, 0.3, 0.005).name('gap between parts (m)');
  f.add(INK, 'crease', 5, 90, 1).name('crease angle (deg)');
  f.add(INK, 'inner', 0.5, 1, 0.05).name('weight of lines inside shapes');
  f.add(INK, 'fold', 0.02, 0.6, 0.01).name('fold within a part (m)');
  f.add(INK, 'loose', 0.05, 1.5, 0.01).name('tree crowns (m)');
  f.add(INK, 'mixed', 0.02, 0.6, 0.01).name('crown against a part (m)');
  f.add(INK, 'smooth').name('smooth the lines');
  f.add(INK, 'show', { game: 0, parts: 1, 'ink alone': 2 });
  f.close();
  return f;
}
