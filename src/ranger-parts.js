import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { segFor } from './styles.js';

// Geometry and material builders for the ranger. Everything is procedural, built
// from lathes, tubes and a few deformed primitives, so every cosmetic piece is a
// small function of the loadout and every art style can still restyle it.

const UP = new THREE.Vector3(0, 1, 0);
export const LEATHER = '#7a4526';
export const LEATHER_DARK = '#4f2c1c';
export const LEATHER_LIGHT = '#b07a48';
export const BONE = '#f1e7cf';
export const HAIR = '#4a2f22';

// ---------------------------------------------------------------------------
// Colors
// ---------------------------------------------------------------------------
const _c = new THREE.Color();
const _w = new THREE.Color('#ffffff');
const _k = new THREE.Color('#12101c');
export const hex = (c) => '#' + c.getHexString();
export const lighten = (color, k) => hex(_c.set(color).lerp(_w, k));
export const darken = (color, k) => hex(_c.set(color).lerp(_k, k));
export function luminance(color) {
  _c.set(color);
  return 0.2126 * _c.r + 0.7152 * _c.g + 0.0722 * _c.b; // linear
}
// A second tone of the same dye, for tone-on-tone patterns and linings.
export const tone = (color, amount = 0.3) => (luminance(color) > 0.35 ? darken(color, amount * 0.8) : lighten(color, amount));

// ---------------------------------------------------------------------------
// Materials: the style's material plus a cool sky rim so the ranger separates
// from the forest floor whatever dye they wear.
// ---------------------------------------------------------------------------
function addRim(mat, strength) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.rimStrength = { value: strength };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float rimStrength;')
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        {
          float rimF = 1.0 - clamp(normal.z, 0.0, 1.0);
          float rimUp = clamp(normal.y * 1.4 + 0.25, 0.0, 1.0);
          float rimM = smoothstep(0.56, 0.66, rimF) * rimUp;
          outgoingLight += (diffuseColor.rgb * 0.55 + vec3(0.42, 0.5, 0.52)) * rimM * rimStrength;
        }
        #include <opaque_fragment>`
      );
  };
  mat.customProgramCacheKey = () => 'ranger-rim-' + strength;
}

export function rangerMaterials(S) {
  const cache = new Map();
  const all = [];
  const make = (color, opts = {}) => {
    const m = S.material(color);
    if (S.id === 'toon' && opts.rim !== 0) addRim(m, opts.rim ?? 0.4);
    if (opts.side !== undefined) m.side = opts.side;
    if (opts.map) {
      m.map = opts.map;
      m.color.set('#ffffff');
    }
    if (opts.glow) {
      m.emissive = new THREE.Color(color);
      m.emissiveIntensity = opts.glow;
    }
    all.push(m);
    return m;
  };
  // Cached by color for plain materials; pass opts to get a private one.
  const mat = (color, opts) => {
    if (opts) return make(color, opts);
    if (!cache.has(color)) {
      const m = make(color);
      m.userData.plain = true; // only a color: bakeRig may paint it into vertex colors
      cache.set(color, m);
    }
    return cache.get(color);
  };
  // One white, vertex colored material that stands in for every plain one after a bake.
  let merged = null;
  mat.merged = () => {
    if (!merged) {
      merged = make('#ffffff');
      merged.vertexColors = true;
    }
    return merged;
  };
  mat.dispose = () => {
    for (const m of all) {
      if (m.map) m.map.dispose();
      m.dispose();
    }
  };
  return mat;
}

// ---------------------------------------------------------------------------
// Baking: every mesh costs up to three draw calls a frame (shadow map, color pass,
// outline normal pass), so a finished rig is collapsed to one mesh per bone and
// material. `bones` are the objects the animation moves; a mesh that is itself a
// bone is left alone. Plain colored materials are painted into vertex colors and
// share mat.merged(). Returns bone -> the meshes baked onto it.
// ---------------------------------------------------------------------------
export function bakeRig(root, bones, mat) {
  root.updateMatrixWorld(true);
  const boneSet = new Set(bones);
  boneSet.add(root);
  const jobs = new Map(); // bone -> Map(key -> { material, noShadow, parts })
  const used = [];
  const inv = new THREE.Matrix4();
  const rel = new THREE.Matrix4();
  const col = new THREE.Color();
  const visit = (o, bone) => {
    const isBone = boneSet.has(o);
    if (isBone) bone = o;
    if (o.isMesh && !isBone && o.visible) {
      const plain = !!o.material.userData.plain;
      const noShadow = !!o.userData.noShadow;
      const key = (plain ? 'plain' : o.material.uuid) + (noShadow ? '|n' : '');
      let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      rel.multiplyMatrices(inv.copy(bone.matrixWorld).invert(), o.matrixWorld);
      g.applyMatrix4(rel);
      if (rel.determinant() < 0) {
        // A mirrored part: put the triangles back to front facing.
        for (const name of Object.keys(g.attributes)) {
          const at = g.attributes[name];
          const n = at.itemSize;
          for (let i = 0; i + 2 < at.count; i += 3) {
            for (let k = 0; k < n; k++) {
              const b = at.array[(i + 1) * n + k];
              at.array[(i + 1) * n + k] = at.array[(i + 2) * n + k];
              at.array[(i + 2) * n + k] = b;
            }
          }
        }
      }
      const keep = ['position', 'normal'];
      if (!plain && o.material.map) keep.push('uv');
      for (const name of Object.keys(g.attributes)) if (!keep.includes(name)) g.deleteAttribute(name);
      if (!g.attributes.normal) g.computeVertexNormals();
      if (plain) {
        col.copy(o.material.color);
        const arr = new Float32Array(g.attributes.position.count * 3);
        for (let i = 0; i < arr.length; i += 3) {
          arr[i] = col.r;
          arr[i + 1] = col.g;
          arr[i + 2] = col.b;
        }
        g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      }
      if (!jobs.has(bone)) jobs.set(bone, new Map());
      const byKey = jobs.get(bone);
      if (!byKey.has(key)) byKey.set(key, { material: plain ? mat.merged() : o.material, noShadow, parts: [] });
      byKey.get(key).parts.push(g);
      used.push(o);
    }
    for (const c of o.children) visit(c, bone);
  };
  visit(root, root);
  const old = new Set();
  for (const o of used) {
    old.add(o.geometry);
    o.parent.remove(o);
  }
  for (const g of old) g.dispose();
  const out = new Map();
  for (const [bone, byKey] of jobs) {
    const list = [];
    for (const { material, noShadow, parts } of byKey.values()) {
      const geo = parts.length > 1 ? mergeGeometries(parts, false) : parts[0];
      if (parts.length > 1) for (const g of parts) g.dispose();
      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = true;
      mesh.receiveShadow = !noShadow;
      mesh.userData.noShadow = noShadow;
      mesh.userData.plain = material === mat.merged();
      bone.add(mesh);
      list.push(mesh);
    }
    out.set(bone, list);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Small geometry helpers
// ---------------------------------------------------------------------------
export function rod(mat, r0, r1, seg) {
  const g = new THREE.CylinderGeometry(r1, r0, 1, seg);
  g.translate(0, 0.5, 0);
  return new THREE.Mesh(g, mat);
}

// Stretch a unit rod (base at origin, length 1 along +Y) between two points.
const _d = new THREE.Vector3();
export function placeRod(mesh, a, b) {
  _d.subVectors(b, a);
  const len = _d.length();
  mesh.position.copy(a);
  mesh.scale.set(1, Math.max(len, 1e-4), 1);
  mesh.quaternion.setFromUnitVectors(UP, _d.normalize());
}

function lathe(points, segs, mat) {
  const pts = new THREE.SplineCurve(points.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(points.length * 4);
  return new THREE.Mesh(new THREE.LatheGeometry(pts, segs), mat);
}

function segMesh(mat, a, b, r0, r1, seg = 7) {
  const m = rod(mat, r0, r1, seg);
  placeRod(m, new THREE.Vector3(...a), new THREE.Vector3(...b));
  return m;
}

// A tube along a curve with a radius that tapers along its length.
function taperTube(curve, r, taper, tubular, radial, mat) {
  const g = new THREE.TubeGeometry(curve, tubular, r, radial, false);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  const c = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i);
    curve.getPointAt(Math.min(1, Math.max(0, u)), c);
    v.fromBufferAttribute(p, i).sub(c).multiplyScalar(1 - (1 - taper) * u).add(c);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}

// ---------------------------------------------------------------------------
// Hood
// ---------------------------------------------------------------------------
const HOOD_PROFILE = {
  // [radius, forward] from the closed back of the hood to the open rim.
  wayfarer: [[0, -0.3], [0.12, -0.285], [0.22, -0.22], [0.285, -0.11], [0.305, 0.02], [0.295, 0.12], [0.272, 0.2], [0.255, 0.235]],
  cowl: [[0, -0.31], [0.13, -0.295], [0.24, -0.23], [0.305, -0.11], [0.325, 0.03], [0.315, 0.16], [0.285, 0.26], [0.258, 0.315]],
};

// Head group contents: face, hair, eyes and the chosen hood. Origin is the head center.
export function buildHead(S, mat, look) {
  const seg = segFor(S);
  const g = new THREE.Group();
  const cloak = mat(look.cloak);
  const inner = mat(darken(look.cloak, 0.45), { side: THREE.BackSide, rim: 0 });
  const trim = mat(look.trim, look.trimGlow ? { glow: 0.55 } : undefined);

  const face = new THREE.Mesh(new THREE.SphereGeometry(0.24, seg(20), seg(14)), mat(look.skin));
  face.scale.set(1, 0.98, 0.96);
  face.userData.noShadow = true; // the hood would put the whole face in shade
  g.add(face);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.248, seg(16), seg(8), 0, Math.PI * 2, 0, 0.72), mat(HAIR));
  hair.rotation.x = 0.2;
  hair.userData.noShadow = true;
  hair.position.set(0, 0.0, -0.005);
  g.add(hair);
  const eyeGeo = new THREE.SphereGeometry(0.038, seg(10), seg(8));
  const eyeMat = mat('#1e1b2e', { rim: 0 });
  const glint = mat('#ffffff', { rim: 0 });
  const glintGeo = new THREE.SphereGeometry(0.013, 6, 5);
  for (const sx of [1, -1]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(sx * 0.092, -0.025, 0.212);
    eye.scale.set(1, 1.55, 0.6);
    const gl = new THREE.Mesh(glintGeo, glint);
    gl.position.set(sx * 0.092 + 0.012, 0.0, 0.236);
    g.add(eye, gl);
    // A touch of blush under each eye (the Storybook look).
    const cheek = new THREE.Mesh(glintGeo, mat('#ffab9f', { rim: 0 }));
    cheek.position.set(sx * 0.146, -0.082, 0.183);
    cheek.scale.set(1.9, 1.15, 0.5);
    cheek.userData.noShadow = true;
    g.add(cheek);
  }

  const style = look.hood;
  const profile = style === 'cowl' ? HOOD_PROFILE.cowl : HOOD_PROFILE.wayfarer;
  const pts = new THREE.SplineCurve(profile.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(22);
  const geo = new THREE.LatheGeometry(pts, seg(28));
  geo.rotateX(Math.PI / 2); // lathe axis (+Y) becomes forward (+Z)

  // Pull the crown back into a point (or a soft bump) by blending toward a tip.
  const tips = {
    wayfarer: { at: [0, 0.25, -0.62], sharp: 15, amount: 0.97 },
    feather: { at: [0, 0.26, -0.47], sharp: 9, amount: 0.9 },
    fox: { at: [0, 0.18, -0.4], sharp: 6, amount: 0.6 },
    stag: { at: [0, 0.2, -0.42], sharp: 7, amount: 0.7 },
    cowl: { at: [0, 0.08, -0.44], sharp: 4, amount: 0.5 },
  };
  const tip = tips[style] || tips.wayfarer;
  const T = new THREE.Vector3(...tip.at);
  const Tn = T.clone().normalize();
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    n.copy(v).normalize();
    const w = Math.pow(Math.max(0, n.dot(Tn)), tip.sharp) * tip.amount;
    v.lerp(T, w);
    // The lower back of the hood drapes down onto the shoulders.
    if (v.y < 0 && v.z < 0.1) v.y *= 1.12;
    p.setXYZ(i, v.x * 0.97, v.y, v.z);
  }
  geo.computeVertexNormals();

  const hood = new THREE.Group();
  hood.add(new THREE.Mesh(geo, cloak), new THREE.Mesh(geo, inner));
  const rimAt = profile[profile.length - 1];
  const rim = new THREE.Mesh(new THREE.TorusGeometry(rimAt[0] * 0.99, 0.015, seg(8), seg(28)), trim);
  rim.position.z = rimAt[1];
  rim.scale.x = 0.97;
  hood.add(rim);
  hood.rotation.x = style === 'cowl' ? 0.2 : 0.12;
  hood.position.y = 0.035;
  g.add(hood);

  if (style === 'cowl') {
    // Scarf over the mouth and nose.
    const scarf = new THREE.Mesh(new THREE.SphereGeometry(0.252, seg(18), seg(8), 0, Math.PI * 2, Math.PI * 0.56, Math.PI * 0.44), mat(luminance(look.cloak) > 0.5 ? darken(look.cloak, 0.3) : lighten(look.cloak, 0.34)));
    scarf.scale.set(1, 1, 0.99);
    scarf.userData.noShadow = true;
    g.add(scarf);
  }
  if (style === 'feather') {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0);
    sh.quadraticCurveTo(0.075, 0.12, 0.03, 0.4);
    sh.quadraticCurveTo(-0.01, 0.46, -0.03, 0.4);
    sh.quadraticCurveTo(-0.07, 0.14, 0, 0);
    const fg = new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: false, curveSegments: 8 });
    const feather = new THREE.Mesh(fg, mat(look.fletch));
    feather.position.set(-0.275, 0.1, 0.0);
    {
      // Length runs up and back from the brow; the flat of the vane faces outward.
      const y = new THREE.Vector3(-0.22, 0.78, -0.58).normalize();
      const z = new THREE.Vector3(-1, 0, 0);
      z.addScaledVector(y, -z.dot(y)).normalize();
      const x = new THREE.Vector3().crossVectors(y, z);
      feather.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    }
    const quill = segMesh(mat(BONE), [0, -0.02, 0.006], [0.005, 0.36, 0.006], 0.012, 0.004, 5);
    feather.add(quill);
    const band = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), trim);
    band.position.set(-0.275, 0.1, 0.0);
    hood.add(feather, band);
  }
  if (style === 'fox') {
    for (const sx of [1, -1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.27, seg(10), 1), cloak);
      ear.position.set(sx * 0.185, 0.3, -0.05);
      ear.rotation.set(-0.12, 0, -sx * 0.4);
      ear.scale.z = 0.66;
      const innerEar = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.18, seg(10), 1), mat(lighten(look.cloak, 0.6)));
      innerEar.position.set(0, -0.03, 0.062);
      innerEar.scale.z = 0.35;
      ear.add(innerEar);
      hood.add(ear);
    }
  }
  if (style === 'stag') {
    const bone = mat(BONE);
    for (const sx of [1, -1]) {
      const a = new THREE.Group();
      a.add(segMesh(bone, [0, 0, 0], [0.06, 0.13, -0.02], 0.04, 0.034));
      a.add(segMesh(bone, [0.06, 0.13, -0.02], [0.17, 0.24, -0.05], 0.034, 0.026));
      a.add(segMesh(bone, [0.17, 0.24, -0.05], [0.19, 0.35, -0.02], 0.026, 0.01));
      a.add(segMesh(bone, [0.06, 0.13, -0.02], [0.02, 0.24, 0.04], 0.028, 0.01)); // brow tine
      a.add(segMesh(bone, [0.17, 0.24, -0.05], [0.27, 0.28, -0.08], 0.024, 0.009)); // outer tine
      a.add(new THREE.Mesh(new THREE.SphereGeometry(0.036, 7, 5), bone)).position.set(0.06, 0.13, -0.02);
      a.add(new THREE.Mesh(new THREE.SphereGeometry(0.028, 7, 5), bone)).position.set(0.17, 0.24, -0.05);
      a.position.set(sx * 0.15, 0.27, -0.06);
      a.scale.x = sx;
      hood.add(a);
    }
  }
  return g;
}

// ---------------------------------------------------------------------------
// Bows. Local frame: grip at the origin, limbs in the Y/Z plane, +Z toward the
// target. Each limb is its own mesh so it can flex toward the archer on the draw.
// ---------------------------------------------------------------------------
const BOWS = {
  recurve: { pts: [[0, 0], [0.13, -0.015], [0.28, -0.1], [0.42, -0.21], [0.51, -0.235], [0.575, -0.17]], string: 0.9, r: 0.04, taper: 0.5, wood: '#a8602c', flex: 0.2 },
  longbow: { pts: [[0, 0], [0.2, -0.02], [0.4, -0.09], [0.58, -0.2], [0.7, -0.31]], string: 0.98, r: 0.034, taper: 0.45, wood: '#c9a060', flex: 0.16 },
  horn: { pts: [[0, 0], [0.1, -0.05], [0.24, -0.17], [0.37, -0.22], [0.47, -0.17], [0.52, -0.07]], string: 0.82, r: 0.048, taper: 0.5, wood: '#3f3548', flex: 0.22 },
  antler: { pts: [[0, 0], [0.14, -0.02], [0.3, -0.1], [0.44, -0.2], [0.54, -0.24]], string: 0.97, r: 0.04, taper: 0.6, wood: '#6b4a34', flex: 0.18 },
  moon: { pts: [[0, 0], [0.16, -0.01], [0.33, -0.08], [0.48, -0.2], [0.58, -0.36]], string: 0.97, r: 0.04, taper: 0.3, wood: '#e6f1f6', flex: 0.18 },
};

export function buildBow(S, mat, look) {
  const seg = segFor(S);
  const spec = BOWS[look.bow] || BOWS.recurve;
  const g = new THREE.Group();
  const wood = mat(spec.wood);
  const trim = mat(look.trim, look.trimGlow ? { glow: 0.55 } : undefined);
  const curve = new THREE.CatmullRomCurve3(spec.pts.map(([y, z]) => new THREE.Vector3(0, y, z)), false, 'catmullrom', 0.5);
  const stringAt = curve.getPointAt(spec.string);
  const tipAt = curve.getPointAt(1);

  const limbs = [];
  for (const sy of [1, -1]) {
    const limb = new THREE.Group();
    const tube = taperTube(curve, spec.r, spec.taper, seg(18), seg(7), wood);
    tube.scale.x = look.bow === 'moon' ? 0.55 : 0.8; // limbs are flatter than they are deep
    limb.add(tube);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(spec.r * spec.taper * 1.5, seg(8), seg(6)), look.bow === 'antler' || look.bow === 'horn' ? mat(BONE) : trim);
    cap.position.copy(tipAt);
    limb.add(cap);
    // Wrap where the string sits.
    const wrap = new THREE.Mesh(new THREE.SphereGeometry(spec.r * 0.9, seg(8), seg(6)), trim);
    wrap.position.copy(curve.getPointAt(Math.max(0.5, spec.string - 0.1)));
    wrap.scale.set(0.9, 1.2, 0.9);
    limb.add(wrap);

    if (look.bow === 'horn') {
      for (const u of [0.3, 0.55]) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(spec.r * 1.02, seg(8), seg(6)), mat(BONE));
        b.position.copy(curve.getPointAt(u));
        b.scale.set(0.85, 0.5, 1);
        limb.add(b);
      }
    }
    if (look.bow === 'antler') {
      const bone = mat(BONE);
      const t = tipAt;
      limb.add(segMesh(bone, [0, t.y - 0.03, t.z + 0.01], [0, t.y + 0.07, t.z + 0.06], 0.026, 0.01, 6));
      limb.add(segMesh(bone, [0, t.y - 0.03, t.z + 0.01], [0, t.y + 0.08, t.z - 0.04], 0.026, 0.01, 6));
      limb.add(segMesh(bone, [0, t.y - 0.13, t.z + 0.06], [0, t.y - 0.09, t.z + 0.13], 0.022, 0.009, 6));
    }
    if (look.bow === 'moon') {
      // A leaf-shaped blade along the back of the limb (shape X runs along the limb).
      const sh = new THREE.Shape();
      sh.moveTo(0.1, 0.0);
      sh.quadraticCurveTo(0.32, 0.11, 0.53, -0.24);
      sh.quadraticCurveTo(0.34, -0.06, 0.1, -0.02);
      const blade = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.014, bevelEnabled: false, curveSegments: 8 }), mat('#bfeaf5'));
      blade.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
      blade.position.x = -0.007;
      limb.add(blade);
    }
    limb.scale.y = sy;
    g.add(limb);
    limbs.push({ limb, sy });
  }

  // Grip: leather wrap with trim rings; the moon bow carries a small light.
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(spec.r * 1.25, spec.r * 1.25, 0.2, seg(10)), mat(look.bow === 'moon' ? '#5a6c8a' : LEATHER_DARK));
  g.add(grip);
  for (const y of [0.105, -0.105]) {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(spec.r * 1.45, spec.r * 1.45, 0.028, seg(10)), trim);
    ring.position.y = y;
    g.add(ring);
  }
  if (look.bow === 'moon') {
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.05, 0), mat('#9ff4ff', { glow: 0.9 }));
    gem.position.set(0, 0, 0.05);
    gem.scale.set(0.7, 1.2, 0.7);
    g.add(gem);
  }

  const top = new THREE.Vector3();
  const bot = new THREE.Vector3();
  // Flex the limbs for a draw amount 0..1 and report where the string ends are.
  function flex(draw) {
    const a = spec.flex * draw;
    for (const { limb, sy } of limbs) limb.rotation.x = -a * sy;
    const c = Math.cos(a);
    const s = Math.sin(a);
    top.set(0, stringAt.y * c + stringAt.z * s, -stringAt.y * s + stringAt.z * c);
    bot.set(0, -top.y, top.z);
    return { top, bot };
  }
  flex(0);
  return { group: g, flex, braceZ: stringAt.z, radius: spec.r, bones: limbs.map((l) => l.limb) };
}

// ---------------------------------------------------------------------------
// Arrows and quiver
// ---------------------------------------------------------------------------
export function buildArrow(S, mats, fletchMat) {
  const seg = segFor(S);
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.95, seg(6)), mats.shaft);
  shaft.rotation.x = Math.PI / 2;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.22, 4), mats.tip);
  tip.rotation.x = Math.PI / 2;
  tip.position.z = 0.56;
  tip.scale.x = 0.55; // broadhead: wide and flat
  const nock = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.05, seg(6)), fletchMat);
  nock.rotation.x = Math.PI / 2;
  nock.position.z = -0.47;
  g.add(shaft, tip, nock);
  // Three swept vanes.
  const sh = new THREE.Shape();
  sh.moveTo(0, 0.02);
  sh.lineTo(0.24, 0.02);
  sh.lineTo(0.3, 0.035);
  sh.lineTo(0.06, 0.115);
  sh.lineTo(0, 0.085);
  const vg = new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: false });
  vg.translate(0, 0, -0.006);
  vg.rotateY(-Math.PI / 2); // shape X -> +Z
  for (let i = 0; i < 3; i++) {
    const vane = new THREE.Mesh(vg, fletchMat);
    vane.position.z = -0.43;
    vane.rotation.z = (i / 3) * Math.PI * 2 + Math.PI / 2;
    g.add(vane);
  }
  g.traverse((o) => o.isMesh && (o.castShadow = true));
  return g;
}

export function buildQuiver(S, mat, look) {
  const seg = segFor(S);
  const g = new THREE.Group();
  const body = lathe([[0.072, -0.26], [0.085, -0.2], [0.092, 0.1], [0.1, 0.24]], seg(12), mat(LEATHER, { side: THREE.DoubleSide }));
  const base = new THREE.Mesh(new THREE.SphereGeometry(0.074, seg(10), seg(6)), mat(LEATHER_DARK));
  base.position.y = -0.26;
  base.scale.y = 0.5;
  const trim = mat(look.trim, look.trimGlow ? { glow: 0.55 } : undefined);
  for (const [y, r] of [[0.225, 0.103], [-0.16, 0.09]]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(r, 0.016, seg(6), seg(14)), trim);
    band.rotation.x = Math.PI / 2;
    band.position.y = y;
    g.add(band);
  }
  g.add(body, base);
  const fletch = mat(look.fletch);
  const shaft = mat('#f2dcae');
  const sh = new THREE.Shape();
  sh.moveTo(0, 0);
  sh.lineTo(0.05, 0.03);
  sh.lineTo(0.05, 0.13);
  sh.lineTo(0, 0.16);
  const vg = new THREE.ExtrudeGeometry(sh, { depth: 0.01, bevelEnabled: false });
  vg.translate(0, 0, -0.005);
  const spots = [[-0.035, 0.0, 0.02], [0.03, 0.03, 0.03], [0.0, -0.035, 0.0], [0.04, -0.02, -0.03]];
  spots.forEach(([x, z, h], i) => {
    const a = new THREE.Group();
    a.add(segMesh(shaft, [0, 0.1, 0], [0, 0.4 + h, 0], 0.014, 0.014, 5));
    for (let k = 0; k < 3; k++) {
      const vane = new THREE.Mesh(vg, fletch);
      vane.position.y = 0.23 + h;
      vane.rotation.y = (k / 3) * Math.PI * 2 + i;
      a.add(vane);
    }
    a.position.set(x, 0, z);
    a.rotation.set(z * 1.5, 0, -x * 1.5);
    g.add(a);
  });
  return g;
}

// ---------------------------------------------------------------------------
// Cape: cut profiles and the dyed, patterned cloth texture
// ---------------------------------------------------------------------------
export const CAPE = { cols: 9, rows: 10, length: 0.9, topW: 0.46, botW: 0.84 };

const TATTER = [1, 0.84, 0.96, 0.8, 0.99, 0.83, 0.94, 0.86, 1];
// Relative cape length at u (0..1 across the back).
export function cutLength(cut, u) {
  const m = Math.abs(u * 2 - 1); // 0 at the spine, 1 at the edges
  switch (cut) {
    case 'swallow':
      return 0.66 + 0.34 * Math.pow(m, 0.85);
    case 'point':
      return 1 - 0.36 * Math.pow(m, 1.15);
    case 'tatter': {
      const x = u * (TATTER.length - 1);
      const i = Math.min(TATTER.length - 2, Math.floor(x));
      return TATTER[i] + (TATTER[i + 1] - TATTER[i]) * (x - i);
    }
    case 'short':
      return 0.56;
    default:
      return 1;
  }
}

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Paint the cape cloth into a canvas. u runs across the back, v from collar to hem.
export function paintCape(canvas, look) {
  const W = canvas.width;
  const H = canvas.height;
  const c = canvas.getContext('2d');
  const base = look.cloak;
  const second = tone(base, 0.32);
  const trim = look.trim;
  c.fillStyle = base;
  c.fillRect(0, 0, W, H);
  const hemY = (u) => cutLength(look.cut, u) * H;
  const hemPath = (offset) => {
    // Polyline that matches the cloth columns, so paint and geometry agree.
    const pts = [];
    for (let i = 0; i < CAPE.cols; i++) {
      const u = i / (CAPE.cols - 1);
      pts.push([u * W, hemY(u) - offset]);
    }
    return pts;
  };

  const pat = look.pattern;
  if (pat === 'chevrons') {
    c.strokeStyle = second;
    c.lineWidth = H * 0.05;
    c.lineJoin = 'miter';
    for (let i = 0; i < 3; i++) {
      const y = H * (0.24 + i * 0.15);
      c.beginPath();
      c.moveTo(-W * 0.1, y - H * 0.14);
      c.lineTo(W * 0.5, y + H * 0.06);
      c.lineTo(W * 1.1, y - H * 0.14);
      c.stroke();
    }
  } else if (pat === 'stripes') {
    c.fillStyle = second;
    const n = 7;
    for (let i = 1; i < n; i += 2) c.fillRect((i / n) * W, 0, W / n, H);
  } else if (pat === 'diamonds') {
    c.fillStyle = second;
    const cw = W / 4;
    const ch = H / 7;
    for (let r = 2; r < 9; r++) {
      for (let k = -1; k < 5; k++) {
        const x = k * cw + (r % 2 ? cw / 2 : 0) + cw / 2;
        const y = r * ch * 0.8;
        c.beginPath();
        c.moveTo(x, y - ch * 0.62);
        c.lineTo(x + cw * 0.36, y);
        c.lineTo(x, y + ch * 0.62);
        c.lineTo(x - cw * 0.36, y);
        c.closePath();
        c.fill();
      }
    }
  } else if (pat === 'leaf') {
    c.save();
    c.translate(W * 0.47, H * 0.5);
    const s = W * 0.27;
    c.fillStyle = trim;
    c.beginPath();
    c.moveTo(0, -s);
    c.bezierCurveTo(s * 0.95, -s * 0.5, s * 0.8, s * 0.55, 0, s);
    c.bezierCurveTo(-s * 0.8, s * 0.55, -s * 0.95, -s * 0.5, 0, -s);
    c.fill();
    c.strokeStyle = base;
    c.lineWidth = s * 0.09;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(0, -s * 0.72);
    c.lineTo(0, s * 1.25);
    for (const [y, k] of [[-0.3, 0.42], [0.05, 0.5], [0.4, 0.4]]) {
      c.moveTo(0, s * (y + 0.22));
      c.lineTo(s * k, s * y);
      c.moveTo(0, s * (y + 0.22));
      c.lineTo(-s * k, s * y);
    }
    c.stroke();
    c.strokeStyle = trim;
    c.beginPath();
    c.moveTo(0, s * 0.95);
    c.lineTo(0, s * 1.3);
    c.stroke();
    c.restore();
  } else if (pat === 'antler') {
    c.save();
    c.translate(W * 0.47, H * 0.5);
    const s = W * 0.26;
    c.strokeStyle = trim;
    c.lineWidth = s * 0.16;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (const sx of [1, -1]) {
      c.beginPath();
      c.moveTo(sx * s * 0.12, s * 0.9);
      c.bezierCurveTo(sx * s * 0.15, s * 0.2, sx * s * 0.75, s * 0.1, sx * s * 0.85, -s * 0.9);
      c.moveTo(sx * s * 0.3, s * 0.22);
      c.lineTo(sx * s * 0.22, -s * 0.4);
      c.moveTo(sx * s * 0.66, -s * 0.1);
      c.lineTo(sx * s * 1.12, -s * 0.38);
      c.moveTo(sx * s * 0.8, -s * 0.55);
      c.lineTo(sx * s * 0.5, -s * 0.95);
      c.stroke();
    }
    c.fillStyle = trim;
    c.beginPath();
    c.arc(0, s * 1.05, s * 0.2, 0, Math.PI * 2);
    c.fill();
    c.restore();
  } else if (pat === 'stars') {
    const rnd = mulberry(7);
    c.fillStyle = trim;
    for (let i = 0; i < 46; i++) {
      const v = Math.pow(rnd(), 0.6);
      const x = rnd() * W;
      const y = (0.12 + v * 0.86) * H;
      const r = W * (0.012 + rnd() * 0.03) * (0.5 + v);
      c.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const rr = k % 2 ? r * 0.36 : r;
        c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 1.25);
      }
      c.closePath();
      c.fill();
    }
  }

  if (pat !== 'plain') {
    // Trim along the hem (following the cut) and down both edges. Everything past
    // the band is never shown, so the band simply runs off the bottom of the canvas.
    const band = H * 0.055;
    const line = (offset) => hemPath(offset).forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.fillStyle = trim;
    c.beginPath();
    line(band);
    c.lineTo(W, H);
    c.lineTo(0, H);
    c.closePath();
    c.fill();
    c.fillRect(0, 0, W * 0.045, H);
    c.fillRect(W * 0.955, 0, W * 0.045, H);
    // A thin inner line of the second tone gives the band a stitched edge.
    c.strokeStyle = second;
    c.lineWidth = H * 0.008;
    c.beginPath();
    line(band * 1.35);
    c.stroke();
  }
}

export function capeTexture(look) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  paintCape(canvas, look);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
