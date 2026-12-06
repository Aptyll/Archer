// Mockups only, not part of the game: simple, round versions of the boar, beetle and
// guardians for Noah to judge on a card. Each function returns a static group built
// to the same size, facing (+z) and weak-point positions as the creature it mocks.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

function kit(S) {
  const P = S.palette;
  const mats = new Map();
  const mat = (color) => {
    if (!mats.has(color)) mats.set(color, S.material(color));
    return mats.get(color);
  };
  const tone = (color, r, g = r, b = r) => {
    const c = new THREE.Color(color);
    c.setRGB(c.r * r, c.g * g, c.b * b);
    return '#' + c.getHexString();
  };
  const glow = (color, k) => {
    const m = S.material(color);
    m.emissive = new THREE.Color(color);
    m.emissiveIntensity = k;
    return m;
  };
  const add = (g, geo, color, p = [0, 0, 0], s = [1, 1, 1], r = [0, 0, 0]) => {
    const m = new THREE.Mesh(geo, typeof color === 'string' ? mat(color) : color);
    m.position.set(...p);
    if (typeof s === 'number') m.scale.setScalar(s);
    else m.scale.set(...s);
    m.rotation.set(...r);
    g.add(m);
    return m;
  };
  const ball = (g, color, r, p, s = [1, 1, 1], rot = [0, 0, 0]) => add(g, new THREE.SphereGeometry(r, 22, 16), color, p, s, rot);
  // Round-ended limb from a to b.
  const limb = (g, color, a, b, r0, r1 = r0) => {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const len = va.distanceTo(vb);
    const m = add(g, new THREE.CylinderGeometry(r1, r0, len, 12), color);
    m.position.copy(va).add(vb).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(UP, vb.clone().sub(va).normalize());
    ball(g, color, r0, a);
    ball(g, color, r1, b);
    return m;
  };
  // A cap of a sphere sitting just proud of a ball of radius r (moss, armor).
  const cap = (g, color, r, angle, p, s = [1, 1, 1], rot = [0, 0, 0]) => {
    const holder = new THREE.Group();
    holder.position.set(...p);
    holder.scale.set(...s);
    add(holder, new THREE.SphereGeometry(r, 24, 8, 0, Math.PI * 2, 0, angle), color, [0, 0, 0], 1, rot);
    g.add(holder);
    return holder;
  };
  // Slime-style dot eyes with a small shine, on a ball centered at c with radius r.
  const dotEyes = (g, c, r, dir, size, color = P.eye, shine = true) => {
    for (const sx of [-1, 1]) {
      const d = new THREE.Vector3(dir[0] * sx, dir[1], dir[2]).normalize();
      const eye = ball(g, color, size, [c[0] + d.x * r, c[1] + d.y * r, c[2] + d.z * r], [1, 1.3, 0.6]);
      eye.lookAt(eye.position.clone().add(d));
      eye.castShadow = false;
      eye.userData.noShadow = true;
      if (shine) {
        const s = ball(g, '#ffffff', size * 0.36, [eye.position.x + d.x * size * 0.5 + size * 0.3, eye.position.y + d.y * size * 0.5 + size * 0.5, eye.position.z + d.z * size * 0.5]);
        s.userData.noShadow = true;
      }
    }
  };
  const core = (g, p, size) => {
    const c = add(g, new THREE.OctahedronGeometry(size, 0), glow('#ffd36b', 1.2), p);
    c.userData.noShadow = true;
  };
  const mushroom = (g, p, size, tilt = 0) => {
    const m = new THREE.Group();
    add(m, new THREE.CylinderGeometry(0.035, 0.05, 0.16, 8), P.mushStem, [0, 0.08, 0]);
    add(m, new THREE.SphereGeometry(0.13, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), P.mushCap, [0, 0.14, 0], [1, 0.72, 1]);
    add(m, new THREE.CircleGeometry(0.13, 12), P.mushStem, [0, 0.14, 0], 1, [Math.PI / 2, 0, 0]);
    m.position.set(...p);
    m.scale.setScalar(size);
    m.rotation.z = tilt;
    g.add(m);
  };
  const moss = tone(P.moss, 0.5, 0.66, 0.82); // the golem's moss: darker and cooler than grass
  return { P, mat, tone, glow, add, ball, limb, cap, dotEyes, core, mushroom, moss };
}

// Tusk boar: a fat pig-ball with a mohawk.
function boarParts(S, { tusk = 1, eyes = null, maneColor = null, scar = false } = {}) {
  const K = kit(S);
  const { P, ball, add, dotEyes } = K;
  const g = new THREE.Group();
  const hide = P.boots;
  const mane = maneColor || P.wood;
  ball(g, hide, 0.62, [0, 0.74, 0], [1, 0.86, 1.22]); // body
  ball(g, hide, 0.42, [0, 0.7, 0.78], [1.02, 0.94, 1]); // head
  ball(g, P.skin, 0.23, [0, 0.6, 1.12], [1.15, 0.85, 0.62]); // snout
  for (const sx of [-1, 1]) {
    ball(g, K.tone(P.skin, 0.55), 0.035, [sx * 0.09, 0.63, 1.26], [1, 1.3, 0.5]).userData.noShadow = true; // nostril
    const t = add(g, new THREE.ConeGeometry(0.085 * (0.8 + tusk * 0.2), 0.42 * tusk, 12), P.mushStem, [sx * (0.3 + (tusk - 1) * 0.04), 0.58 + 0.13 * tusk, 1.1], 1, [0.3, 0, sx * -0.55]);
    t.userData.tusk = true;
    ball(g, mane, 0.13, [sx * 0.3, 1.04, 0.66], [1, 1.1, 0.5], [0, 0, sx * -0.4]); // ear
    for (const sz of [-1, 1]) ball(g, K.tone(hide, 0.8), 0.17, [sx * 0.32, 0.17, sz * 0.42], [1, 1.15, 1.1]); // stubby legs
  }
  for (const [z, y, r] of [[0.36, 1.15, 0.2], [0, 1.22, 0.23], [-0.36, 1.13, 0.19]]) ball(g, mane, r, [0, y, z], [0.55, 1, 1]); // mohawk
  ball(g, hide, 0.09, [0, 0.92, -0.78]); // tail
  if (eyes) dotEyes(g, [0, 0.7, 0.78], 0.41, [0.46, 0.62, 0.64], 0.062, K.glow(eyes, 1.4), false);
  else dotEyes(g, [0, 0.7, 0.78], 0.41, [0.46, 0.62, 0.64], 0.062);
  if (scar) add(g, new THREE.BoxGeometry(0.05, 0.02, 0.3), P.skin, [0.2, 1.0, 0.98], 1, [0.9, 0.5, 0]);
  return g;
}
export const boar = (S) => boarParts(S);

// Razortusk: the same pig, 1.65 times the size, with oversized tusks, a pale mohawk
// and danger eyes so he reads as a guardian and not as a big boar.
export function razortusk(S) {
  const K = kit(S);
  const g = boarParts(S, { tusk: 1.7, eyes: K.P.danger, maneColor: K.P.dirt });
  g.scale.setScalar(1.65);
  return g;
}

// Bark beetle: a round shell in front, a soft pale rear.
export function beetle(S) {
  const K = kit(S);
  const { P, ball, add, limb, cap, dotEyes } = K;
  const g = new THREE.Group();
  const dark = K.tone(P.boots, 0.8);
  ball(g, P.stumpTop, 0.45, [0, 0.4, -0.36], [1, 0.72, 1.05]); // soft rear, the weak side
  ball(g, P.stump, 0.66, [0, 0.46, 0.14], [1, 0.82, 1]); // shell
  cap(g, K.moss, 0.675, Math.PI * 0.19, [0, 0.46, 0.14], [1, 0.82, 1], [0.15, 0, 0]);
  ball(g, dark, 0.21, [0, 0.32, 0.8], [1.2, 0.85, 1]); // head
  for (const sx of [-1, 1]) {
    add(g, new THREE.ConeGeometry(0.06, 0.26, 10), P.mushStem, [sx * 0.13, 0.26, 1.0], 1, [Math.PI / 2, 0, sx * 0.45]);
    for (const k of [-1, 0, 1]) limb(g, dark, [sx * 0.5, 0.22, 0.12 + k * 0.3], [sx * 0.8, 0.05, 0.12 + k * 0.38], 0.055, 0.045);
  }
  dotEyes(g, [0, 0.32, 0.8], 0.2, [0.55, 0.62, 0.56], 0.06, P.mushStem, false);
  dotEyes(g, [0, 0.32, 0.8], 0.235, [0.55, 0.58, 0.6], 0.028, P.eye, false);
  return g;
}

// Old Mossback: a boulder tortoise, the golem's elder.
export function mossback(S) {
  const K = kit(S);
  const { P, ball, cap, dotEyes } = K;
  const g = new THREE.Group();
  const dark = K.tone(P.rock, 0.72);
  ball(g, dark, 1.5, [0, 0.45, 0], [1, 0.2, 1.15]); // rounded lip of the shell
  ball(g, P.rock, 1.45, [0, 0.45, 0], [1, 0.74, 1.15]); // dome (its lower half is under the ground)
  cap(g, K.moss, 1.475, Math.PI * 0.21, [0, 0.45, 0], [1, 0.74, 1.15], [0.1, 0, 0]); // moss cap, clear of the core
  K.mushroom(g, [0.45, 1.45, 0.2], 2.6, -0.2);
  K.mushroom(g, [-0.3, 1.49, -0.1], 1.8, 0.15);
  ball(g, P.rock, 0.5, [0, 0.72, 1.55], [1, 0.88, 1.08]); // head
  ball(g, K.moss, 0.3, [0, 0.36, 1.78], [1.1, 0.7, 0.8]); // moss beard
  dotEyes(g, [0, 0.72, 1.55], 0.49, [0.5, 0.5, 0.72], 0.085, K.glow(P.danger, 1.6), false);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) ball(g, dark, 0.42, [sx * 1.08, 0.32, sz * 0.85], [1, 0.8, 1.05]);
  K.core(g, [0, 0.95, -1.42], 0.34);
  return g;
}

// Briar Widow: a plump spider with fat legs and a few big thorns.
export function widow(S) {
  const K = kit(S);
  const { P, ball, add, limb, dotEyes } = K;
  const g = new THREE.Group();
  const shell = P.spitterLip;
  const sac = ball(g, K.glow(P.danger, 0.3), 0.36, [0, 0.65, -1.05], [1, 0.6, 1.2]); // sac under the abdomen
  sac.userData.noShadow = true;
  ball(g, shell, 0.76, [0, 1.02, -0.82], [1, 0.86, 1.12]); // abdomen
  ball(g, shell, 0.5, [0, 0.85, 0.3], [1, 0.74, 1.05]); // thorax
  ball(g, shell, 0.32, [0, 0.8, 0.86]); // head
  // Five fat thorns in a crown.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const d = new THREE.Vector3(Math.cos(a) * 0.62, 0.78, Math.sin(a) * 0.62).normalize();
    const t = add(g, new THREE.ConeGeometry(0.15, 0.42, 10), P.leaf, [d.x * 0.76, 1.02 + d.y * 0.76 * 0.86, -0.82 + d.z * 0.76 * 1.12]);
    t.quaternion.setFromUnitVectors(UP, d);
  }
  for (const sx of [-1, 1]) {
    add(g, new THREE.ConeGeometry(0.065, 0.24, 10), P.mushStem, [sx * 0.11, 0.6, 1.06], 1, [Math.PI, 0, 0]); // fang
    for (let k = 0; k < 4; k++) {
      const yaw = sx * (Math.PI / 2) + sx * (k - 1.5) * -0.38;
      const dx = Math.sin(yaw);
      const dz = Math.cos(yaw);
      const hip = [sx * 0.34, 0.85, 0.62 - k * 0.3];
      const knee = [hip[0] + dx * 0.62, 1.32, hip[2] + dz * 0.62];
      const foot = [hip[0] + dx * 1.3, 0.06, hip[2] + dz * 1.3];
      limb(g, shell, hip, knee, 0.085);
      limb(g, shell, knee, foot, 0.085, 0.05);
    }
  }
  // Two big and two small danger eyes.
  dotEyes(g, [0, 0.8, 0.86], 0.31, [0.34, 0.55, 0.76], 0.07, K.glow(P.danger, 1.6), false);
  dotEyes(g, [0, 0.8, 0.86], 0.31, [0.72, 0.42, 0.55], 0.045, K.glow(P.danger, 1.6), false);
  return g;
}

// Ironbark: a round tree with a fat trunk, one grey bark shield and round fists.
export function ironbark(S) {
  const K = kit(S);
  const { P, ball, add, limb, dotEyes } = K;
  const g = new THREE.Group();
  const bark = P.wood;
  const dark = K.tone(P.wood, 0.75);
  const trunkC = [0, 1.5, 0];
  const trunkS = [0.92, 1.45, 0.88];
  ball(g, bark, 1.0, trunkC, trunkS); // fat egg trunk
  for (const [x, y, z, r] of [[0, 0.45, 0, 1.05], [-0.75, 0.1, 0.2, 0.74], [0.75, 0.15, -0.1, 0.78], [0, 0.2, -0.65, 0.72]]) ball(g, P.leaf, r, [x, 3.0 + y, z]);
  // Bark shield over the chest: one curved plate, proud of the trunk.
  const shield = new THREE.Group();
  shield.position.set(...trunkC);
  shield.scale.set(...trunkS);
  add(shield, new THREE.SphereGeometry(1.05, 20, 10, Math.PI / 2 - 0.95, 1.9, Math.PI * 0.36, Math.PI * 0.36), P.rock);
  g.add(shield);
  for (const sx of [-1, 1]) {
    limb(g, bark, [sx * 0.8, 2.25, 0], [sx * 1.42, 0.75, 0.12], 0.2, 0.24); // arm
    ball(g, bark, 0.4, [sx * 1.46, 0.5, 0.14], [1, 0.95, 1.05]); // round fist
    ball(g, dark, 0.46, [sx * 0.5, 0.24, 0.08], [1, 0.6, 1.15]); // root foot
  }
  dotEyes(g, [0, 2.3, 0.5], 0.3, [0.75, 0.25, 0.6], 0.1, K.glow(P.danger, 1.6), false);
  K.core(g, [0, 1.7, -0.86], 0.36);
  return g;
}
