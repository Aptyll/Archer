import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paint } from './creature-parts.js';

// Looks only for the party heroes, in the "Storybook" style Noah picked on
// 7 December: two and a half heads tall, short limbs, shaped clothes, a few clear
// trims and one emblem or prop per hero. Behavior, health and threat stay in
// src/party.js; this file only builds what a hero looks like.
//
// heroLook(S, classId) returns { g, ring, side, rig, dispose }:
//   g     the root, placed and turned by whoever animates it (the hero faces +z,
//         +x is the hero's left)
//   ring  the teal friend ring on the ground
//   side  -1: the weapon arm is the hero's right arm (x < 0)
//   rig   { bones, robe, has, anchors, glow }: the joints src/hero-anim.js moves.
//         bones    by name (see BONES): pelvis, skirt, spine, head, eyes, both arms
//                  and hands, both legs and feet, and a few loose ends that swing
//                  on springs (a hat tip, braids)
//         anchors  empty objects that ride the bones: tip (the weapon's end or the
//                  staff's light), base (the weapon hand), cast (where a heal
//                  leaves from), crown (over the head)
//         glow     the material of what glows, or null
//
// Every scene mesh costs up to three draw calls, so a hero is built from loose
// pieces and then baked into ONE skinned mesh (plus one unlit skinned mesh for
// what glows). Each piece follows one bone rigidly; cloth that should bend (a robe,
// a tunic's hem) is weighted between two bones by height. So a hero with twenty
// joints still costs what a statue did.

const UP = new THREE.Vector3(0, 1, 0);
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const HOLD = new THREE.MeshBasicMaterial(); // stands in while building; baked away

// ---------------------------------------------------------------------------
// Building kit: loose meshes that remember their color, baked afterwards
// ---------------------------------------------------------------------------
// The bone the pieces being built will follow, and for cloth a second bone that
// takes over below a height: { lo, y0, y1 } is all `lo` at y0 and none of it at y1.
let CUR = 'spine';
let SOFT = null;
const B = (name, soft = null) => {
  CUR = name;
  SOFT = soft;
};
// Where each bone turns, in the hero's own space. Builders move the ones that
// depend on the class (the hands, a hat tip).
let PIV = null;

const add = (g, geo, color, p = [0, 0, 0], s = [1, 1, 1], r = [0, 0, 0]) => {
  const m = new THREE.Mesh(geo, HOLD);
  m.userData.color = color;
  m.userData.bone = CUR;
  m.userData.soft = SOFT;
  m.position.set(p[0], p[1], p[2]);
  if (typeof s === 'number') m.scale.setScalar(s);
  else m.scale.set(s[0], s[1], s[2]);
  m.rotation.set(r[0], r[1], r[2]);
  g.add(m);
  return m;
};
const ball = (g, color, r, p, s = [1, 1, 1], rot = [0, 0, 0], w = 14, h = 10) => add(g, new THREE.SphereGeometry(r, w, h), color, p, s, rot);
// Something that glows: baked into the unlit mesh in the class's glow color.
const glow = (m) => {
  m.userData.glow = true;
  return m;
};
// Round-ended limb from a to b.
const limb = (g, color, a, b, r0, r1 = r0) => {
  const va = V(a);
  const vb = V(b);
  const m = add(g, new THREE.CylinderGeometry(r1, r0, va.distanceTo(vb), 10, 1, true), color);
  m.position.copy(va).add(vb).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(UP, vb.clone().sub(va).normalize());
  ball(g, color, r0, a, [1, 1, 1], [0, 0, 0], 10, 8);
  ball(g, color, r1, b, [1, 1, 1], [0, 0, 0], 10, 8);
  return m;
};
// A cone from a (radius r) to a point at b: thorns, blades, antler tips.
const spike = (g, color, a, b, r, s = [1, 1, 1]) => {
  const va = V(a);
  const vb = V(b);
  const holder = new THREE.Group();
  holder.position.copy(va).add(vb).multiplyScalar(0.5);
  holder.quaternion.setFromUnitVectors(UP, vb.clone().sub(va).normalize());
  add(holder, new THREE.ConeGeometry(r, va.distanceTo(vb), 8), color, [0, 0, 0], s);
  g.add(holder);
  return holder;
};
// A cap of a sphere around `axis`, covering `angle` from that axis (a hood, a helm).
const cap = (g, color, r, angle, c, axis) => {
  const m = add(g, new THREE.SphereGeometry(r, 22, 10, 0, Math.PI * 2, 0, angle), color, c);
  m.quaternion.setFromUnitVectors(UP, V(axis).normalize());
  return m;
};
// A ring around `axis`, at distance d from c along it. `squash` flattens it in z
// to sit on a body that is not quite round.
const ring = (g, color, R, tube, c, axis, d = 0, squash = 1) => {
  const n = V(axis).normalize();
  const holder = new THREE.Group();
  holder.position.set(c[0] + n.x * d, c[1] + n.y * d, c[2] + n.z * d);
  holder.scale.set(1, 1, squash);
  const m = add(holder, new THREE.TorusGeometry(R, tube, 6, 24), color);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
  g.add(holder);
  return holder;
};
// Dot eyes with a small glint, on a ball centered at c with radius r.
const eyes = (g, c, r, dir, size, color = '#1e1b2e') => {
  for (const sx of [-1, 1]) {
    const d = new THREE.Vector3(dir[0] * sx, dir[1], dir[2]).normalize();
    const eye = ball(g, color, size, [c[0] + d.x * r, c[1] + d.y * r, c[2] + d.z * r], [1, 1.3, 0.55], [0, 0, 0], 10, 8);
    eye.lookAt(eye.position.clone().add(d));
    ball(eye, '#ffffff', size * 0.34, [size * 0.28, size * 0.36, size * 0.8], [1, 1 / 1.3, 1], [0, 0, 0], 6, 5);
  }
};
// A shape turned around the y axis from a profile of [radius, y] points, bottom
// to top. start and arc cut a slice of it (0 faces forward).
const lathe = (g, color, pts, { s = [1, 1, 1], smooth = true, start = 0, arc = Math.PI * 2, seg = 28 } = {}) => {
  let v = pts.map(([r, y]) => new THREE.Vector2(r, y));
  if (smooth) v = new THREE.SplineCurve(v).getPoints(22).map((q) => new THREE.Vector2(Math.max(0, q.x), q.y));
  return add(g, new THREE.LatheGeometry(v, Math.max(4, Math.round((seg * arc) / (Math.PI * 2))), start, arc), color, [0, 0, 0], s);
};
// A round rod along a smooth curve through the points.
const tube = (g, color, pts, r, seg = 18) => {
  const m = add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(V)), seg, r, 7, false), color);
  ball(g, color, r, pts[0], [1, 1, 1], [0, 0, 0], 8, 6);
  ball(g, color, r, pts[pts.length - 1], [1, 1, 1], [0, 0, 0], 8, 6);
  return m;
};
const group = (parent, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => {
  const g = new THREE.Group();
  g.position.set(p[0], p[1], p[2]);
  g.rotation.set(r[0], r[1], r[2]);
  g.scale.set(s[0], s[1], s[2]);
  parent.add(g);
  return g;
};

// One vertex painted material per art style, shared by every hero.
const mats = new Map();
function heroMaterial(S) {
  if (!mats.has(S.id)) {
    const m = S.material('#ffffff');
    m.vertexColors = true;
    mats.set(S.id, m);
  }
  return mats.get(S.id);
}

// The skeleton, parents first. Every class has the same bones; a class that has
// no use for one (a tunic has no hat tip) simply hangs nothing on it.
const BONES = [
  ['pelvis', null], ['skirt', 'pelvis'], ['spine', 'pelvis'], ['head', 'spine'], ['eyes', 'head'],
  ['tip', 'head'], ['braidL', 'head'], ['braidR', 'head'],
  ['armL', 'spine'], ['handL', 'armL'], ['propL', 'handL'],
  ['armR', 'spine'], ['handR', 'armR'], ['orb', 'handR'],
  ['legL', 'pelvis'], ['footL', 'legL'], ['legR', 'pelvis'], ['footR', 'legR'],
];
const BONE_INDEX = Object.fromEntries(BONES.map(([name], i) => [name, i]));
const smooth = (x, a, b) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Merge the loose pieces under `src` into two geometries, a lit one and a glowing
// one, each vertex bound to the bone its piece was built on.
function bake(src, glowColor) {
  src.updateMatrixWorld(true);
  const lit = [];
  const lamp = [];
  src.traverse((o) => {
    if (!o.isMesh) return;
    let geo = o.geometry.applyMatrix4(o.matrixWorld);
    if (geo.index) geo = geo.toNonIndexed();
    for (const name of Object.keys(geo.attributes)) if (name !== 'position' && name !== 'normal') geo.deleteAttribute(name);
    paint(geo, o.userData.glow ? '#ffffff' : o.userData.color);
    const pos = geo.attributes.position;
    const idx = new Uint16Array(pos.count * 4);
    const wgt = new Float32Array(pos.count * 4);
    const bone = BONE_INDEX[o.userData.bone];
    const soft = o.userData.soft;
    for (let i = 0; i < pos.count; i++) {
      const k = soft ? 1 - smooth(pos.getY(i), soft.y0, soft.y1) : 0;
      idx[i * 4] = bone;
      wgt[i * 4] = 1 - k;
      if (soft) {
        idx[i * 4 + 1] = BONE_INDEX[soft.lo];
        wgt[i * 4 + 1] = k;
      }
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wgt, 4));
    (o.userData.glow ? lamp : lit).push(geo);
  });
  const join = (list) => {
    if (!list.length) return null;
    const out = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    return out;
  };
  return { lit: join(lit), lamp: join(lamp), glowColor };
}

// ---------------------------------------------------------------------------
// Proportions and palettes
// ---------------------------------------------------------------------------
const F = { hr: 0.36, hcY: 1.08, neck: 0.8, R: 0.28, shY: 0.7, shX: 0.26, hip: 0.3, hand: 0.095 };
const HC = [0, F.hcY, 0.01];
const WOOD = '#7a5a3a';
const LEATHER = '#6e4428';
const GOLD = '#f0c860';

// No orange-red anywhere: that color belongs to danger.
const LOOKS = {
  shieldbearer: { main: '#4a7ac0', legs: '#59657a', trim: '#efe8d4', skin: '#f2c49c', boots: '#39435a', steel: '#b4bdcc' },
  thornknight: { main: '#4f8f4c', legs: '#5a5140', trim: '#cdeaa6', skin: '#eec39a', boots: '#3f3a2c', steel: '#a9b5a0', wood: '#8f6c44' },
  stonefist: { main: '#b79a70', legs: '#5e4c3c', trim: '#efe6d2', skin: '#e2ad84', boots: '#d9ccb0', stone: '#a6a196', hair: '#3f332c' },
  druid: { main: '#5f9a6c', dark: '#41724f', pale: '#edf2d6', trim: '#cdeaa6', skin: '#f2c8a0', boots: '#5b4a3a', glow: '#d8ffc4' },
  songweaver: { main: '#7d6cc8', dark: '#5c4fa2', pale: '#f3ead6', trim: GOLD, skin: '#ffd8b4', boots: '#5b4a3a', hair: '#f6dfa0', glow: '#e6deff' },
  herbalist: { main: '#a07a4c', dark: '#86a86e', pale: '#f1e8cc', trim: '#efe6c8', skin: '#f0c49c', boots: '#5b4a3a', hair: '#b0683c', glow: '#fff2b0' },
};

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------
const feet = (g, color, x = 0.13, r = 0.125, z = 0.08) => {
  for (const sx of [-1, 1]) {
    const side = sx > 0 ? 'L' : 'R';
    B('foot' + side);
    ball(g, color, r, [sx * x, r * 0.7, z], [1, 0.7, 1.45]);
    PIV['foot' + side] = [sx * x, r * 0.7 + 0.05, z - 0.07]; // the ankle
  }
};

// Legs, boots and a tunic with a trimmed hem and a belt.
function tunicBody(g, C, { belt = LEATHER, buckle = C.trim, wide = 0 } = {}) {
  const { hip } = F;
  for (const sx of [-1, 1]) {
    B(sx > 0 ? 'legL' : 'legR');
    limb(g, C.legs, [sx * 0.12, hip + 0.05, 0], [sx * 0.13, 0.14, 0.01], 0.105, 0.1);
  }
  feet(g, C.boots, 0.13, 0.13);
  B('spine', { lo: 'skirt', y0: hip - 0.05, y1: hip + 0.2 }); // the hem swings a little
  const w = 1 + wide;
  lathe(g, C.main, [[0, hip - 0.05], [0.31 * w, hip - 0.05], [0.345 * w, hip], [0.31 * w, hip + 0.14], [0.285 * w, hip + 0.32], [0.22 * w, hip + 0.47], [0.1, hip + 0.53], [0, hip + 0.54]], { s: [1, 1, 0.9] });
  ring(g, C.trim, 0.338 * w, 0.028, [0, hip - 0.005, 0], [0, 1, 0], 0, 0.9);
  ring(g, belt, 0.31 * w, 0.036, [0, hip + 0.16, 0], [0, 1, 0], 0, 0.9);
  if (buckle) add(g, new THREE.BoxGeometry(0.1, 0.09, 0.04), buckle, [0, hip + 0.16, 0.29 * w]);
}

// A bell robe to the ground with a pale panel down the front.
function robeBody(g, C, hem = C.trim) {
  feet(g, C.boots, 0.13, 0.11, 0.34);
  PIV.robe = true;
  PIV.skirt = [0, 0.62, 0];
  B('spine', { lo: 'skirt', y0: 0.1, y1: 0.62 }); // the bell of the robe bends below the waist
  const prof = [[0, 0.03], [0.4, 0.03], [0.43, 0.1], [0.33, 0.42], [0.26, 0.66], [0.2, 0.77], [0.1, 0.83], [0, 0.84]];
  const half = 0.36;
  lathe(g, C.main, prof, { s: [1, 1, 0.92], start: half, arc: Math.PI * 2 - half * 2 });
  lathe(g, C.pale, prof, { s: [1, 1, 0.92], start: -half, arc: half * 2 });
  ring(g, hem, 0.428, 0.03, [0, 0.085, 0], [0, 1, 0], 0, 0.92);
  ring(g, C.pale, 0.2, 0.045, [0, 0.79, 0], [0, 1, 0]); // collar
}

function face(g, C, cheeks = true) {
  const { hr } = F;
  B('head');
  ball(g, C.skin, hr, HC, [1, 1, 1], [0, 0, 0], 22, 16);
  B('eyes'); // their own bone, so a hero can blink
  eyes(g, HC, hr * 0.97, [0.42, -0.02, 0.9], hr * 0.16);
  B('head');
  if (cheeks) for (const sx of [-1, 1]) ball(g, '#ff9a9a', hr * 0.13, [sx * hr * 0.62, HC[1] - hr * 0.3, HC[2] + hr * 0.7], [1, 0.6, 0.4], [0, 0, 0], 8, 6);
}

// The arm that does not hold the weapon: a sleeve from the shoulder to a hand.
function arm(g, sx, hand, sleeve, handColor, r0 = 0.085, r1 = 0.078) {
  B(sx > 0 ? 'armL' : 'armR');
  PIV[sx > 0 ? 'handL' : 'handR'] = hand;
  limb(g, sleeve, [sx * F.shX, F.shY, 0], hand, r0, r1);
  ball(g, handColor, F.hand, hand, [1, 1, 1], [0, 0, 0], 10, 8);
}

// The weapon arm, built around its shoulder so the party code can swing it.
// `to` is where the hand rests, in body space. Returns a group at the shoulder
// and the hand position inside it.
function weaponArm(to, sleeve, handColor, r0 = 0.085, r1 = 0.078) {
  const src = new THREE.Group();
  const rel = [to[0] + F.shX, to[1] - F.shY, to[2]];
  B('armR');
  PIV.handR = to;
  limb(src, sleeve, [0, 0, 0], rel, r0, r1);
  ball(src, handColor, F.hand, rel, [1, 1, 1], [0, 0, 0], 10, 8);
  B('handR'); // what the builder adds next is held in this hand
  return { src, rel };
}

// A point given in the weapon arm's own space (around the shoulder), in hero space.
const fromShoulder = (p) => [p[0] - F.shX, p[1] + F.shY, p[2]];

// An open helm: a cap, a rim and room for the face.
function helm(g, color, rim) {
  const { hr } = F;
  B('head');
  const axis = [0, 0.8, -0.6];
  const open = Math.PI * 0.5;
  cap(g, color, hr * 1.1, open, HC, axis);
  ring(g, rim, hr * 1.1 * Math.sin(open), 0.03, HC, axis, hr * 1.1 * Math.cos(open));
}

// A soft hat tipped back so the face shows from the play camera.
function tippedHat(g, C, band = C.trim) {
  const u = F.hr;
  B('head');
  const hat = group(g, [0, HC[1] + u * 0.52, HC[2] - u * 0.2], [-0.34, 0, 0]);
  lathe(hat, C.dark, [[0, -0.05 * u], [1.42 * u, -0.03 * u], [1.45 * u, 0.02 * u], [1.38 * u, 0.06 * u], [0, 0.08 * u]], { smooth: false });
  lathe(hat, C.main, [[0, 0], [0.8 * u, 0.02 * u], [0.72 * u, 0.3 * u], [0.5 * u, 0.72 * u], [0.24 * u, 1.05 * u], [0, 1.12 * u]]);
  ring(hat, band, 0.78 * u, 0.034, [0, 0.13 * u, 0], [0, 1, 0]);
  const tip = [0, 1.36 * u, -0.5 * u];
  B('tip'); // the end of the hat swings on a spring
  limb(hat, C.main, [0, 0.98 * u, -0.02 * u], tip, 0.22 * u, 0.1 * u);
  ball(hat, band, 0.14 * u, [0, tip[1] - 0.06 * u, tip[2] - 0.12 * u]);
  hat.updateMatrixWorld(true);
  PIV.tip = new THREE.Vector3(0, 0.98 * u, -0.02 * u).applyMatrix4(hat.matrixWorld).toArray();
  PIV.hasTip = true;
  B('head');
  return hat;
}

// A staff held in the weapon hand, planted by the foot, with a light on top.
// crook: the light sits inside a curl of wood.
function staff(src, rel, topY, { crook = true, r = 0.12 } = {}) {
  const top = [rel[0] - 0.03, topY, rel[2] + 0.02];
  limb(src, WOOD, [rel[0] + 0.03, 0.03 - F.shY, rel[2] - 0.02], top, 0.036);
  const orb = [top[0], top[1] + 0.19, top[2]];
  B('orb'); // the light has its own bone, so it can swell when a spell is cast
  glow(ball(src, '#ffffff', r, orb));
  PIV.orb = PIV.tip2 = fromShoulder(orb);
  B('handR');
  if (crook) {
    const cr = [];
    for (let i = 0; i <= 8; i++) {
      const a = -Math.PI / 2 - (i / 8) * Math.PI * 1.45;
      cr.push([orb[0] + Math.cos(a) * 0.19, orb[1] + Math.sin(a) * 0.19, orb[2]]);
    }
    tube(src, WOOD, cr, 0.032);
  }
  return orb;
}

// ---------------------------------------------------------------------------
// The six classes. Each fills `body` (static pieces) and returns the weapon arm.
// ---------------------------------------------------------------------------
const BUILD = {
  // Tank: blue tunic, crested steel helm, round shield, mace.
  shieldbearer(body, C) {
    const { hr } = F;
    tunicBody(body, C);
    face(body, C);
    helm(body, C.steel, C.trim);
    const pts = [];
    for (let i = 0; i <= 6; i++) {
      const a = (-30 + i * 22) * (Math.PI / 180); // from the brow, over the top, down the back
      pts.push([0, HC[1] + hr * 1.24 * Math.cos(a), HC[2] + hr * 0.25 - hr * 1.24 * Math.sin(a) * 0.95]);
    }
    tube(group(body, [0, 0, 0], [0, 0, 0], [0.42, 1, 1]), C.main, pts, hr * 0.22);
    B('spine');
    for (const sx of [-1, 1]) ball(body, C.steel, 0.15, [sx * (F.shX + 0.03), F.shY + 0.04, 0], [1.15, 0.72, 1.15]);
    const sc = [0.38, 0.52, 0.34];
    arm(body, 1, [sc[0] + 0.03, sc[1], sc[2] - 0.11], C.main, C.legs);
    B('handL');
    const shield = group(body, sc, [0, 0.5, 0]);
    ball(shield, C.main, 0.39, [0, 0, 0], [1, 1, 0.17], [0, 0, 0], 20, 12);
    ring(shield, C.trim, 0.378, 0.038, [0, 0, 0.012], [0, 0, 1]);
    ball(shield, C.trim, 0.117, [0, 0, 0.05], [1, 1, 0.5]);
    const { src, rel } = weaponArm([-0.43, 0.46, 0.12], C.main, C.legs);
    const top = [rel[0] - 0.05, rel[1] + 0.48, rel[2] + 0.14];
    limb(src, WOOD, [rel[0] + 0.012, rel[1] - 0.1, rel[2] - 0.035], top, 0.034);
    ball(src, C.steel, 0.135, top);
    PIV.tip2 = fromShoulder(top);
    ring(src, C.trim, 0.04, 0.016, [(rel[0] + top[0]) / 2 - 0.016, (rel[1] + top[1]) / 2 + 0.12, (rel[2] + top[2]) / 2 + 0.04], [top[0] - rel[0], top[1] - rel[1], top[2] - rel[2]]);
    return src;
  },

  // Tank: green tunic, a helm crowned with thorns, a bramble buckler, a thorn blade.
  thornknight(body, C) {
    const { hr } = F;
    tunicBody(body, C, { belt: C.wood, buckle: C.trim });
    face(body, C);
    helm(body, C.steel, C.trim);
    for (let i = 0; i < 5; i++) {
      const a = (-0.5 + i / 4) * 2.3; // a crown of thorns across the top, ear to ear
      const base = [Math.sin(a) * hr * 0.92, HC[1] + hr * (0.52 + Math.cos(a) * 0.5), HC[2] - hr * 0.12];
      spike(body, C.trim, base, [base[0] * 1.5, base[1] + hr * (0.24 + Math.cos(a) * 0.3), base[2] - hr * 0.1], hr * 0.15);
    }
    B('spine');
    for (const sx of [-1, 1]) ball(body, '#3d7340', 0.15, [sx * (F.shX + 0.03), F.shY + 0.04, 0], [1.15, 0.72, 1.15]);
    const sc = [0.38, 0.52, 0.34];
    arm(body, 1, [sc[0] + 0.03, sc[1], sc[2] - 0.11], C.main, C.legs);
    B('handL');
    const shield = group(body, sc, [0, 0.5, 0]);
    ball(shield, C.wood, 0.33, [0, 0, 0], [1, 1, 0.18], [0, 0, 0], 20, 12);
    ring(shield, '#3d7340', 0.32, 0.04, [0, 0, 0.012], [0, 0, 1]);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      spike(shield, C.trim, [Math.cos(a) * 0.33, Math.sin(a) * 0.33, 0.012], [Math.cos(a) * 0.47, Math.sin(a) * 0.47, 0.012], 0.05);
    }
    spike(shield, C.trim, [0, 0, 0.04], [0, 0, 0.2], 0.075);
    const { src, rel } = weaponArm([-0.43, 0.46, 0.12], C.main, C.legs);
    const dir = [-0.3, 0.9, 0.3];
    const at = (k) => [rel[0] + dir[0] * k, rel[1] + dir[1] * k, rel[2] + dir[2] * k];
    limb(src, C.wood, at(-0.1), at(0.1), 0.034);
    limb(src, '#3d7340', [at(0.1)[0] - 0.09, at(0.1)[1], at(0.1)[2]], [at(0.1)[0] + 0.09, at(0.1)[1], at(0.1)[2]], 0.03); // guard
    spike(src, '#e6f4cf', at(0.1), at(0.86), 0.095, [1, 1, 0.4]); // blade
    PIV.tip2 = fromShoulder(at(0.86));
    return src;
  },

  // Tank: a bearded brawler with a headband and two great stone fists.
  stonefist(body, C) {
    const { hr } = F;
    tunicBody(body, C, { belt: C.trim, buckle: null, wide: 0.04 });
    face(body, C, false);
    B('head');
    ball(body, C.hair, hr * 0.5, [0, HC[1] - hr * 0.62, HC[2] + hr * 0.5], [1.25, 0.85, 0.75]); // beard
    for (const sx of [-1, 1]) ball(body, C.hair, hr * 0.13, [sx * hr * 0.4, HC[1] + hr * 0.2, HC[2] + hr * 0.9], [1.5, 0.45, 0.5], [0, 0, sx * -0.35], 8, 6); // brows
    ring(body, C.trim, hr * 0.96, 0.04, HC, [0, 1, -0.22], hr * 0.32); // headband
    B('tip'); // the top knot wobbles
    ball(body, C.hair, hr * 0.26, [0, HC[1] + hr * 1.08, HC[2] - hr * 0.1]); // top knot
    PIV.tip = [0, HC[1] + hr * 0.9, HC[2] - hr * 0.08];
    PIV.hasTip = true;
    B('head');
    ring(body, C.trim, hr * 0.14, 0.03, [0, HC[1] + hr * 0.94, HC[2] - hr * 0.08], [0, 1, 0]);
    const fist = (g, p) => {
      ball(g, C.stone, 0.175, p, [1, 0.95, 1.05]);
      ring(g, C.trim, 0.15, 0.03, [p[0], p[1] + 0.09, p[2] - 0.06], [0, 0.8, -0.6]);
    };
    const lh = [0.44, 0.56, 0.24];
    B('armL');
    limb(body, C.skin, [F.shX, F.shY, 0], lh, 0.09, 0.085);
    B('handL');
    fist(body, lh);
    PIV.handL = lh;
    PIV.tipL = lh;
    const src = new THREE.Group();
    const rel = [-0.44 + F.shX, 0.5 - F.shY, 0.2];
    B('armR');
    limb(src, C.skin, [0, 0, 0], rel, 0.09, 0.085);
    B('handR');
    fist(src, rel);
    PIV.handR = PIV.tip2 = fromShoulder(rel);
    return src;
  },

  // Healer: green robe, a hood with small antlers, a crook staff with a green light.
  druid(body, C) {
    const { hr } = F;
    robeBody(body, C);
    face(body, C);
    const axis = [0, 0.42, -0.9];
    const open = Math.PI * 0.62;
    B('head');
    cap(body, C.dark, hr * 1.08, open, HC, axis);
    ring(body, C.trim, hr * 1.08 * Math.sin(open), 0.028, HC, axis, hr * 1.08 * Math.cos(open));
    for (const sx of [-1, 1]) {
      const a0 = [sx * hr * 0.55, HC[1] + hr * 0.82, HC[2] - hr * 0.2];
      const a1 = [sx * hr * 0.95, HC[1] + hr * 1.32, HC[2] - hr * 0.3];
      limb(body, WOOD, a0, a1, 0.04, 0.03);
      limb(body, WOOD, a1, [a1[0] + sx * hr * 0.1, a1[1] + hr * 0.42, a1[2]], 0.03, 0.02);
      limb(body, WOOD, a1, [a1[0] + sx * hr * 0.42, a1[1] + hr * 0.16, a1[2]], 0.028, 0.02);
    }
    const lh = [0.46, 0.5, 0.2];
    arm(body, 1, lh, C.main, C.skin, 0.085, 0.108);
    B('propL'); // a mote of light floats over the open hand
    PIV.propL = [lh[0] + 0.02, lh[1] + 0.2, lh[2] + 0.02];
    glow(ball(body, '#ffffff', 0.06, PIV.propL, [1, 1, 1], [0, 0, 0], 8, 6));
    const { src, rel } = weaponArm([-0.5, 0.56, 0.24], C.main, C.skin, 0.085, 0.108);
    const orb = staff(src, rel, HC[1] + hr * 1.1 - F.shY);
    for (const sx of [-1, 1]) ball(src, '#8fd88f', 0.06, [orb[0] + sx * 0.24, orb[1] - 0.1, orb[2]], [0.5, 1.3, 0.3], [0, 0, sx * -0.5], 8, 6); // leaves
    return src;
  },

  // Healer: violet robe, a tipped hat, hair buns, a crook staff and a small lyre.
  songweaver(body, C) {
    const { hr } = F;
    robeBody(body, C);
    face(body, C);
    B('head');
    for (const sx of [-1, 1]) ball(body, C.hair, hr * 0.34, [sx * hr * 0.92, HC[1] - hr * 0.28, HC[2] + hr * 0.05]);
    ball(body, C.hair, hr * 0.5, [0, HC[1] + hr * 0.6, HC[2] + hr * 0.6], [1.25, 0.34, 0.6], [0.5, 0, 0]); // fringe
    tippedHat(body, C);
    const lh = [0.46, 0.5, 0.22];
    arm(body, 1, lh, C.main, C.skin, 0.085, 0.108);
    B('handL');
    PIV.castL = [lh[0] + 0.02, lh[1] + 0.25, lh[2] + 0.03];
    const lyre = group(body, [lh[0] + 0.02, lh[1] + 0.2, lh[2] + 0.03], [0, 0.4, 0]);
    const u = [];
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI + (i / 8) * Math.PI;
      u.push([Math.cos(a) * 0.105, Math.sin(a) * 0.12 + 0.0, 0]);
    }
    tube(lyre, GOLD, [[-0.125, 0.19, 0], [-0.105, 0.06, 0], ...u.slice(1, 8), [0.105, 0.06, 0], [0.125, 0.19, 0]], 0.022);
    limb(lyre, GOLD, [-0.13, 0.16, 0], [0.13, 0.16, 0], 0.018);
    for (const x of [-0.045, 0, 0.045]) limb(lyre, '#fff6e0', [x, 0.16, 0], [x, -0.1, 0], 0.006);
    const { src, rel } = weaponArm([-0.5, 0.56, 0.24], C.main, C.skin, 0.085, 0.108);
    staff(src, rel, HC[1] + hr * 1.1 - F.shY);
    return src;
  },

  // Healer: brown robe and apron, a headscarf with a sprig, a satchel, a staff
  // with a glowing flask, a small potion in the free hand.
  herbalist(body, C) {
    const { hr } = F;
    robeBody(body, C);
    face(body, C);
    helm(body, C.dark, C.pale); // the headscarf has the helm's cut, in cloth colors
    ball(body, C.dark, hr * 0.3, [0, HC[1] + hr * 0.25, HC[2] - hr * 1.1], [1.3, 0.8, 0.8]); // knot at the back
    for (const sx of [-1, 1]) {
      const side = sx > 0 ? 'L' : 'R';
      B('braid' + side); // braids swing on springs
      PIV['braid' + side] = [sx * hr * 0.88, HC[1] - hr * 0.1, HC[2] + hr * 0.12];
      limb(body, C.hair, PIV['braid' + side], [sx * hr * 0.98, HC[1] - hr * 0.95, HC[2] + hr * 0.2], hr * 0.2, hr * 0.13);
    }
    PIV.hasBraids = true;
    B('head');
    limb(body, '#7fc47a', [hr * 0.7, HC[1] + hr * 0.62, HC[2] + hr * 0.3], [hr * 1.02, HC[1] + hr * 1.12, HC[2] + hr * 0.12], 0.045, 0.016); // sprig
    B('spine');
    ring(body, LEATHER, 0.3, 0.022, [0, 0.56, 0], [0.62, 0.78, 0], 0, 0.92); // satchel strap
    ball(body, LEATHER, 0.13, [0.3, 0.34, 0.1], [0.7, 0.95, 1.1]);
    ball(body, C.pale, 0.03, [0.39, 0.37, 0.12], [1, 1, 1], [0, 0, 0], 6, 5);
    const lh = [0.46, 0.5, 0.2];
    arm(body, 1, lh, C.main, C.skin, 0.085, 0.108);
    B('propL'); // the potion leaves the hand when it is thrown
    PIV.propL = PIV.castL = [lh[0] + 0.02, lh[1] + 0.17, lh[2] + 0.02];
    glow(ball(body, '#ffffff', 0.07, PIV.propL, [1, 1.1, 1], [0, 0, 0], 8, 6)); // potion
    limb(body, WOOD, [lh[0] + 0.02, lh[1] + 0.25, lh[2] + 0.02], [lh[0] + 0.02, lh[1] + 0.29, lh[2] + 0.02], 0.022);
    const { src, rel } = weaponArm([-0.5, 0.56, 0.24], C.main, C.skin, 0.085, 0.108);
    const orb = staff(src, rel, HC[1] + hr * 0.95 - F.shY, { crook: false, r: 0.13 });
    B('orb');
    limb(src, WOOD, [orb[0], orb[1] + 0.13, orb[2]], [orb[0], orb[1] + 0.19, orb[2]], 0.03); // cork
    return src;
  },
};

export const HERO_CLASSES = Object.keys(BUILD);

const _v = new THREE.Vector3();

export function heroLook(S, classId) {
  const id = BUILD[classId] ? classId : 'shieldbearer';
  const C = LOOKS[id];
  const { hip, hr } = F;
  PIV = {
    pelvis: [0, hip, 0], skirt: [0, hip + 0.2, 0], spine: [0, hip + 0.02, 0], head: [0, F.neck, 0],
    eyes: [0, HC[1] - hr * 0.02, HC[2] + hr * 0.88], tip: [0, HC[1] + hr, HC[2]],
    braidL: [hr, HC[1], HC[2]], braidR: [-hr, HC[1], HC[2]],
    armL: [F.shX, F.shY, 0], armR: [-F.shX, F.shY, 0], handL: [0.4, 0.5, 0.2], handR: [-0.43, 0.46, 0.12],
    legL: [0.12, hip + 0.05, 0], legR: [-0.12, hip + 0.05, 0], footL: [0.13, 0.14, 0.01], footR: [-0.13, 0.14, 0.01],
  };
  B('spine');
  const src = new THREE.Group();
  const handSrc = BUILD[id](src, C);
  handSrc.position.set(-F.shX, F.shY, 0);
  src.add(handSrc);
  B('spine');
  const piv = PIV;
  if (!piv.propL) piv.propL = piv.handL;
  if (!piv.orb) piv.orb = piv.handR;
  const baked = bake(src, C.glow);

  const g = new THREE.Group();
  // Bones sit where they turn; none is rotated at rest, so a pose is plain angles.
  const bones = {};
  const list = [];
  for (const [name, parent] of BONES) {
    const b = new THREE.Bone();
    b.name = name;
    const at = piv[name];
    const up = parent ? piv[parent] : [0, 0, 0];
    b.position.set(at[0] - up[0], at[1] - up[1], at[2] - up[2]);
    (parent ? bones[parent] : g).add(b);
    bones[name] = b;
    list.push(b);
  }
  g.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(list);
  const skinned = (geo, mat, shadow) => {
    const m = new THREE.SkinnedMesh(geo, mat);
    m.castShadow = shadow;
    m.receiveShadow = shadow;
    // A pose reaches further than the rest shape: cull and measure by a roomy box.
    m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2.6);
    m.boundingBox = new THREE.Box3(new THREE.Vector3(-1.2, 0, -1.2), new THREE.Vector3(1.2, 2.2, 1.2));
    g.add(m);
    m.bind(skeleton, new THREE.Matrix4());
    return m;
  };
  const body = skinned(baked.lit, heroMaterial(S), true);
  const glowMat = baked.lamp ? new THREE.MeshBasicMaterial({ color: C.glow, toneMapped: false }) : null;
  const lamp = baked.lamp ? skinned(baked.lamp, glowMat, false) : null;

  // Empty objects that ride a bone, for effects and for where a spell leaves from.
  const anchor = (bone, p) => {
    const o = new THREE.Object3D();
    const at = piv[bone];
    o.position.set(p[0] - at[0], p[1] - at[1], p[2] - at[2]);
    bones[bone].add(o);
    return o;
  };
  const tipAt = piv.tip2 || piv.handR;
  const anchors = {
    tip: anchor('handR', tipAt),
    base: anchor('handR', piv.handR),
    tipL: anchor('handL', piv.tipL || piv.handL),
    cast: piv.castL ? anchor('handL', piv.castL) : anchor('handR', tipAt),
    crown: anchor('head', [0, HC[1] + hr * 1.5, HC[2]]),
    chest: anchor('spine', [0, 0.6, 0.2]),
  };

  // Teal ring under the feet: party members read as friends at a glance.
  const ringMesh = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 28), new THREE.MeshBasicMaterial({ color: '#7fe0d2', transparent: true, opacity: 0.55, depthWrite: false, fog: false }));
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.04;
  g.add(ringMesh);

  const rig = {
    id, bones, skeleton, anchors, glow: glowMat, glowColor: C.glow || null,
    robe: !!piv.robe,
    has: { tip: !!piv.hasTip, braids: !!piv.hasBraids },
    // World position of an anchor, for an effect that starts there.
    at(name, out = _v) {
      return anchors[name].getWorldPosition(out);
    },
  };
  const dispose = () => {
    skeleton.dispose();
    body.geometry.dispose();
    if (lamp) {
      lamp.geometry.dispose();
      glowMat.dispose();
    }
    ringMesh.geometry.dispose();
    ringMesh.material.dispose();
  };
  return { g, ring: ringMesh, side: -1, rig, dispose };
}
