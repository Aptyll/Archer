// Concept models only, not part of the game: three style directions for the player
// characters (ranger, tank, healer), built as static posed groups so Noah can pick
// one from pictures. Facing +z, feet on y = 0.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);

function kit(S) {
  const mats = new Map();
  const mat = (color) => {
    if (!mats.has(color)) mats.set(color, S.material(color));
    return mats.get(color);
  };
  const tone = (color, k) => {
    const c = new THREE.Color(color);
    c.setRGB(c.r * k, c.g * k, c.b * k);
    return '#' + c.getHexString();
  };
  const glow = (color, k = 1.2) => {
    const key = 'glow' + color + k;
    if (!mats.has(key)) {
      const m = S.material(color);
      m.emissive = new THREE.Color(color);
      m.emissiveIntensity = k;
      mats.set(key, m);
    }
    return mats.get(key);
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
  const ball = (g, color, r, p, s = [1, 1, 1], rot = [0, 0, 0]) => add(g, new THREE.SphereGeometry(r, 26, 18), color, p, s, rot);
  // Round-ended limb from a to b.
  const limb = (g, color, a, b, r0, r1 = r0) => {
    const va = V(a);
    const vb = V(b);
    const m = add(g, new THREE.CylinderGeometry(r1, r0, va.distanceTo(vb), 14), color);
    m.position.copy(va).add(vb).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(UP, vb.clone().sub(va).normalize());
    ball(g, color, r0, a);
    ball(g, color, r1, b);
    return m;
  };
  // A closed cone or frustum from a (radius r0) to b (radius r1).
  const taper = (g, color, a, b, r0, r1, s = [1, 1, 1]) => {
    const va = V(a);
    const vb = V(b);
    const holder = new THREE.Group();
    holder.position.copy(va).add(vb).multiplyScalar(0.5);
    holder.quaternion.setFromUnitVectors(UP, vb.clone().sub(va).normalize());
    add(holder, new THREE.CylinderGeometry(r1, r0, va.distanceTo(vb), 20), color, [0, 0, 0], s);
    g.add(holder);
    return holder;
  };
  // A cap of a sphere around `axis`, covering `angle` from that axis (a hood, a helm).
  const cap = (g, color, r, angle, c, axis, s = [1, 1, 1]) => {
    const holder = new THREE.Group();
    holder.position.set(...c);
    holder.scale.set(...s);
    const m = add(holder, new THREE.SphereGeometry(r, 30, 16, 0, Math.PI * 2, 0, angle), color);
    m.quaternion.setFromUnitVectors(UP, V(axis).normalize());
    g.add(holder);
    return holder;
  };
  // A ring around `axis` at distance d from c along it.
  const ring = (g, color, R, tube, c, axis, d = 0, arc = Math.PI * 2) => {
    const n = V(axis).normalize();
    const m = add(g, new THREE.TorusGeometry(R, tube, 10, 32, arc), color, [c[0] + n.x * d, c[1] + n.y * d, c[2] + n.z * d]);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    return m;
  };
  // Dot eyes on a ball centered at c with radius r, looking along dir (mirrored in x).
  const eyes = (g, c, r, dir, size, color = '#1e1b2e', shine = true) => {
    for (const sx of [-1, 1]) {
      const d = new THREE.Vector3(dir[0] * sx, dir[1], dir[2]).normalize();
      const eye = ball(g, color, size, [c[0] + d.x * r, c[1] + d.y * r, c[2] + d.z * r], [1, 1.3, 0.55]);
      eye.lookAt(eye.position.clone().add(d));
      eye.userData.noShadow = true;
      if (shine) ball(eye, '#ffffff', size * 0.34, [size * 0.28, size * 0.36, size * 0.8], [1, 1 / 1.3, 1]).userData.noShadow = true;
    }
  };
  const mat2 = (color) => {
    const key = 'two' + color;
    if (!mats.has(key)) {
      const m = S.material(color);
      m.side = THREE.DoubleSide;
      mats.set(key, m);
    }
    return mats.get(key);
  };
  // A shape turned around the y axis from a profile of [radius, y] points, bottom to top.
  const lathe = (g, color, pts, { p = [0, 0, 0], s = [1, 1, 1], smooth = true, start = 0, arc = Math.PI * 2, two = false } = {}) => {
    let v = pts.map(([r, y]) => new THREE.Vector2(r, y));
    if (smooth) v = new THREE.SplineCurve(v).getPoints(40).map((q) => new THREE.Vector2(Math.max(0, q.x), q.y));
    return add(g, new THREE.LatheGeometry(v, 36, start, arc), two ? mat2(color) : color, p, s);
  };
  // A round rod along a smooth curve through the points.
  const tube = (g, color, pts, r, seg = 28) => {
    const m = add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(V)), seg, r, 10, false), color);
    ball(g, color, r, pts[0]);
    ball(g, color, r, pts[pts.length - 1]);
    return m;
  };
  // A flat plate cut from a 2D outline, with soft edges.
  const plate = (g, color, shape, depth, p, s = [1, 1, 1], r = [0, 0, 0]) => {
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 18 });
    geo.translate(0, 0, -depth / 2);
    return add(g, geo, color, p, s, r);
  };
  return { mat, tone, glow, add, ball, limb, taper, cap, ring, eyes, lathe, tube, plate };
}

// The three directions.
//   A "Roundlings": two heads tall. A gumdrop body, a big head, mitten hands that
//      float, no arms or legs. As plain as the slimes.
//   B "Storybook": two and a half heads. Short limbs, shaped clothes, a few clear
//      trims and one emblem per hero.
//   C "Adventurers": three and a half heads. Real limbs and layered gear.
const FRAME = {
  A: { hr: 0.44, hcY: 0.88, neck: 0.62, R: 0.4, shY: 0.5, shX: 0.4, hip: 0.1, hand: 0.115 },
  B: { hr: 0.36, hcY: 1.08, neck: 0.8, R: 0.28, shY: 0.7, shX: 0.26, hip: 0.3, hand: 0.095 },
  C: { hr: 0.25, hcY: 1.44, neck: 1.22, R: 0.24, shY: 1.13, shX: 0.27, hip: 0.66, hand: 0.078 },
};

const COLORS = {
  ranger: { main: '#2fa05a', dark: '#23804a', tunic: '#c08a52', leather: '#6e4428', trim: '#f0c860', skin: '#ffcfa0', boots: '#5b3626', wood: '#a8602c' },
  tank: { main: '#4a7ac0', dark: '#375e98', legs: '#59657a', trim: '#efe8d4', skin: '#f2c49c', boots: '#39435a', steel: '#b4bdcc', leather: '#6e4428', wood: '#7a5a3a' },
  healer: { main: '#7d6cc8', dark: '#5c4fa2', pale: '#f3ead6', trim: '#f0c860', skin: '#ffd8b4', boots: '#5b4a3a', glow: '#c9f4ff', hair: '#f6dfa0', wood: '#7a5a3a', leaf: '#8fe0a0' },
};

function build(S, style, cls) {
  const K = kit(S);
  const { ball, limb, cap, ring, eyes, add, lathe, tube, plate } = K;
  const F = FRAME[style];
  const C = COLORS[cls];
  const g = new THREE.Group();
  const A = style === 'A';
  const B = style === 'B';
  const Cc = style === 'C';
  const { hr, neck, R, hip } = F;
  const hc = [0, F.hcY, 0.01];
  const soft = (m) => {
    m.userData.noShadow = true;
    return m;
  };

  const feet = (color, x, r, z = 0.08) => {
    for (const sx of [-1, 1]) ball(g, color, r, [sx * x, r * 0.7, z], [1, 0.7, 1.45]);
  };
  const gumdrop = (color) => {
    lathe(g, color, [[0, 0.03], [0.3, 0.03], [0.41, 0.16], [0.4, 0.36], [0.3, 0.56], [0.17, 0.66], [0, 0.68]], { s: [1, 1, 0.95] });
  };
  // Arms: none for A (the hands float), one piece for B, upper arm and forearm for C.
  const arm = (sx, hand, sleeve, fore = sleeve, handColor = C.skin, flare = 0, drop = 0) => {
    const sh = [sx * (F.shX + drop * 0.5), F.shY - drop, 0];
    if (B) limb(g, sleeve, sh, hand, 0.085, 0.078 + flare);
    if (Cc) {
      const el = [(sh[0] + hand[0]) / 2 + sx * 0.07, (sh[1] + hand[1]) / 2 - 0.03, (sh[2] + hand[2]) / 2 - 0.06];
      limb(g, sleeve, sh, el, 0.078, 0.068);
      limb(g, fore, el, hand, 0.07, 0.066 + flare);
    }
    ball(g, handColor, F.hand, hand);
  };
  const face = (size, cheeks, dir = [0.42, -0.02, 0.9]) => {
    ball(g, C.skin, hr, hc);
    eyes(g, hc, hr * 0.97, dir, hr * size);
    if (cheeks) for (const sx of [-1, 1]) soft(ball(g, '#ff9a9a', hr * 0.13, [hc[0] + sx * hr * 0.62, hc[1] - hr * 0.3, hc[2] + hr * 0.7], [1, 0.6, 0.4]));
  };

  // ------------------------------------------------------------------ ranger
  if (cls === 'ranger') {
    if (A) {
      gumdrop(C.main);
      feet(C.boots, 0.17, 0.13, 0.26);
      soft(ball(g, C.trim, 0.07, [0, 0.47, 0.375], [1, 1, 0.6])); // clasp
    }
    if (B) {
      for (const sx of [-1, 1]) limb(g, C.leather, [sx * 0.12, hip + 0.05, 0], [sx * 0.13, 0.14, 0.01], 0.1, 0.095);
      feet(C.boots, 0.13, 0.125);
      lathe(g, C.tunic, [[0, hip - 0.05], [0.3, hip - 0.05], [0.33, hip], [0.3, hip + 0.14], [0.275, hip + 0.32], [0.21, hip + 0.47], [0.1, hip + 0.53], [0, hip + 0.54]], { s: [1, 1, 0.88] });
      ring(g, C.leather, 0.3, 0.036, [0, hip + 0.16, 0], [0, 1, 0]).scale.set(1, 0.88, 1);
      add(g, new THREE.BoxGeometry(0.1, 0.09, 0.04), C.trim, [0, hip + 0.16, 0.275]);
    }
    if (Cc) {
      for (const sx of [-1, 1]) {
        limb(g, C.leather, [sx * 0.11, hip, 0], [sx * 0.12, 0.36, 0.01], 0.105, 0.09);
        limb(g, C.boots, [sx * 0.12, 0.38, 0.01], [sx * 0.12, 0.12, 0.01], 0.102, 0.098);
        ring(g, C.tunic, 0.108, 0.026, [sx * 0.12, 0.4, 0.01], [0, 1, 0]);
      }
      feet(C.boots, 0.12, 0.115);
      lathe(g, C.tunic, [[0, hip - 0.08], [0.2, hip - 0.07], [0.225, hip + 0.02], [0.2, hip + 0.2], [0.25, hip + 0.42], [0.22, hip + 0.52], [0.1, hip + 0.58], [0, hip + 0.59]], { s: [1, 1, 0.78] });
      lathe(g, C.tunic, [[0, hip - 0.15], [0.27, hip - 0.17], [0.3, hip - 0.16], [0.24, hip + 0.1], [0.2, hip + 0.22], [0, hip + 0.22]], { s: [1, 1, 0.82], smooth: false });
      ring(g, C.leather, 0.215, 0.032, [0, hip + 0.2, 0], [0, 1, 0]).scale.set(1, 0.8, 1);
      add(g, new THREE.BoxGeometry(0.085, 0.08, 0.04), C.trim, [0, hip + 0.2, 0.18]);
      ball(g, C.leather, 0.08, [0.17, hip + 0.1, 0.13], [1, 1.1, 0.7]); // pouch
      soft(ball(g, C.trim, 0.022, [0.17, hip + 0.13, 0.19]));
      // Quiver strap across the chest.
      const strap = ring(g, C.leather, 0.245, 0.022, [0, hip + 0.4, 0], [0.62, 0.78, 0]);
      strap.scale.set(1, 0.8, 1);
    }
    face(Cc ? 0.14 : 0.16, !Cc);
    // Hood: a cap that leaves the face open, a rim, and a tip that falls back.
    const axis = [0, 0.3, -0.95];
    const open = Math.PI * 0.66;
    cap(g, C.main, hr * 1.07, open, hc, axis);
    ring(g, C.trim, hr * 1.07 * Math.sin(open), A ? 0.024 : 0.028, hc, axis, hr * 1.07 * Math.cos(open));
    const t0 = [0, hc[1] + hr * 0.8, hc[2] - hr * 0.5];
    const t1 = [0, hc[1] + hr * 1.32, hc[2] - hr * 1.05];
    limb(g, C.main, t0, t1, hr * 0.5, hr * 0.2);
    limb(g, C.main, t1, [0, hc[1] + hr * (Cc ? 1.2 : 1.28), hc[2] - hr * (Cc ? 1.75 : 1.5)], hr * 0.2, hr * 0.07);
    if (!A) {
      // Mantle over the shoulders and a cape down the back.
      lathe(g, C.main, [[0, neck - 0.2], [R * 1.3, neck - 0.24], [R * 1.44, neck - 0.22], [R * 1.25, neck - 0.1], [0.16, neck + 0.05], [0, neck + 0.06]], { s: [1, 1, 0.92] });
      ring(g, C.trim, R * 1.44, 0.024, [0, neck - 0.225, 0], [0, 1, 0]).scale.set(1, 0.92, 1);
      soft(ball(g, C.trim, B ? 0.06 : 0.045, [0, neck - 0.08, R * 1.18], [1, 1, 0.6])); // clasp
      const low = B ? 0.2 : 0.3;
      const arc = B ? 2.5 : 2.7;
      lathe(g, C.dark, [[R * 1.5, low], [R * 1.42, low + 0.2], [R * 1.2, neck - 0.3], [R * 1.05, neck - 0.1]], { start: Math.PI - arc / 2, arc, two: true });
      if (Cc) lathe(g, C.trim, [[R * 1.52, low - 0.01], [R * 1.51, low + 0.04]], { start: Math.PI - arc / 2, arc, two: true, smooth: false });
    }
    // Quiver on the back with fletchings.
    const qA = A ? [0.1, 0.3, -0.42] : [R * (B ? 0.25 : -0.1), F.shY - (B ? 0.36 : 0.44), -R * (B ? 1.45 : 1.4)];
    const qB = A ? [-0.14, 0.58, -0.53] : [-R * (B ? 0.4 : 0.9), F.shY + (B ? 0.04 : 0.14), -R * (B ? 1.62 : 1.5)];
    limb(g, C.leather, qA, qB, A ? 0.075 : 0.085, A ? 0.075 : 0.085);
    if (!A) ring(g, C.trim, 0.088, 0.02, qB, [qB[0] - qA[0], qB[1] - qA[1], qB[2] - qA[2]]);
    for (const [dx, dz] of [[-0.035, 0.01], [0.035, 0.03], [0.0, -0.04]]) ball(g, '#fff6e0', 0.036, [qB[0] + dx - 0.03, qB[1] + 0.11, qB[2] + dz], [0.8, 1.7, 0.8]);
    // A recurve bow in the left hand.
    const hl = A ? [0.53, 0.4, 0.2] : B ? [0.47, 0.6, 0.26] : [0.47, 1.0, 0.3];
    const hrt = A ? [-0.5, 0.38, 0.12] : B ? [-0.42, 0.42, 0.08] : [-0.42, 0.76, 0.12];
    arm(1, hl, C.tunic, Cc ? C.leather : C.tunic, C.skin, 0, 0.1);
    arm(-1, hrt, C.tunic, Cc ? C.leather : C.tunic, C.skin, 0, 0.1);
    const h = A ? 0.43 : B ? 0.48 : 0.66;
    const d = A ? 0.13 : 0.15;
    const bow = new THREE.Group();
    bow.position.set(hl[0], hl[1], hl[2]);
    bow.rotation.y = 0.95;
    bow.rotation.x = 0.1;
    tube(bow, C.wood, [[0, -h, -d + 0.07], [0, -h * 0.86, -d], [0, -h * 0.45, -d * 0.25], [0, 0, 0], [0, h * 0.45, -d * 0.25], [0, h * 0.86, -d], [0, h, -d + 0.07]], A ? 0.038 : 0.034);
    limb(bow, '#fff6e0', [0, -h * 0.9, -d + 0.01], [0, h * 0.9, -d + 0.01], 0.011);
    if (!A) {
      limb(bow, C.leather, [0, -0.07, 0], [0, 0.07, 0], 0.045);
      for (const sy of [-1, 1]) ball(bow, C.trim, 0.045, [0, sy * h, -d + 0.07]);
    }
    g.add(bow);
    if (Cc) {
      // An arrow in the right hand, point down.
      const a0 = [hrt[0], hrt[1] + 0.34, hrt[2] - 0.1];
      const a1 = [hrt[0] + 0.02, hrt[1] - 0.36, hrt[2] + 0.12];
      limb(g, '#e8d8b0', a0, a1, 0.014);
      add(g, new THREE.ConeGeometry(0.036, 0.11, 8), '#8b96a8', [a1[0], a1[1] - 0.03, a1[2]], [1, 1, 1], [Math.PI - 0.3, 0, 0]);
      ball(g, C.main, 0.036, [a0[0], a0[1] - 0.05, a0[2] + 0.015], [0.45, 2.2, 1]);
    }
  }

  // -------------------------------------------------------------------- tank
  if (cls === 'tank') {
    const steel = C.steel;
    if (A) {
      gumdrop(C.main);
      feet(C.boots, 0.17, 0.13, 0.26);
      ring(g, C.trim, 0.405, 0.04, [0, 0.27, 0], [0, 1, 0]).scale.set(1, 0.95, 1);
      // A bucket helm over the whole head: a dark slit with two bright eyes.
      ball(g, steel, hr * 1.04, hc);
      const sl = [hc[0], hc[1] - hr * 0.02, hc[2] + hr * 0.7];
      soft(ball(g, '#232838', hr * 0.62, sl, [1.3, 0.36, 0.62]));
      eyes(g, sl, hr * 0.37, [0.52, 0, 0.85], hr * 0.11, '#eaf6ff', false);
      ring(g, C.trim, hr * 0.9, 0.035, hc, [0, 1, 0], -hr * 0.52);
      const p0 = [0, hc[1] + hr * 1.0, hc[2]];
      limb(g, C.main, p0, [0, p0[1] + hr * 0.34, p0[2] - hr * 0.16], hr * 0.2, hr * 0.14);
      limb(g, C.main, [0, p0[1] + hr * 0.34, p0[2] - hr * 0.16], [0, p0[1] + hr * 0.3, p0[2] - hr * 0.55], hr * 0.14, hr * 0.06);
    }
    if (B) {
      for (const sx of [-1, 1]) limb(g, C.legs, [sx * 0.12, hip + 0.05, 0], [sx * 0.13, 0.14, 0.01], 0.105, 0.1);
      feet(C.boots, 0.13, 0.13);
      lathe(g, C.main, [[0, hip - 0.05], [0.31, hip - 0.05], [0.345, hip], [0.31, hip + 0.14], [0.285, hip + 0.32], [0.22, hip + 0.47], [0.1, hip + 0.53], [0, hip + 0.54]], { s: [1, 1, 0.9] });
      ring(g, C.trim, 0.338, 0.028, [0, hip - 0.005, 0], [0, 1, 0]).scale.set(1, 0.9, 1);
      ring(g, C.leather, 0.31, 0.036, [0, hip + 0.16, 0], [0, 1, 0]).scale.set(1, 0.9, 1);
      add(g, new THREE.BoxGeometry(0.1, 0.09, 0.04), C.trim, [0, hip + 0.16, 0.29]);
    }
    if (Cc) {
      for (const sx of [-1, 1]) {
        limb(g, C.legs, [sx * 0.11, hip, 0], [sx * 0.12, 0.36, 0.01], 0.108, 0.095);
        limb(g, steel, [sx * 0.12, 0.4, 0.01], [sx * 0.12, 0.12, 0.01], 0.108, 0.1); // greaves
        ball(g, steel, 0.075, [sx * 0.12, 0.42, 0.07], [1, 1.1, 0.7]); // knee
      }
      feet(C.boots, 0.12, 0.12);
      lathe(g, steel, [[0, hip - 0.08], [0.2, hip - 0.07], [0.23, hip + 0.02], [0.21, hip + 0.2], [0.265, hip + 0.42], [0.23, hip + 0.52], [0.1, hip + 0.58], [0, hip + 0.59]], { s: [1, 1, 0.8] });
      lathe(g, C.main, [[0, hip - 0.15], [0.28, hip - 0.19], [0.31, hip - 0.18], [0.25, hip + 0.1], [0.215, hip + 0.22], [0, hip + 0.22]], { s: [1, 1, 0.84], smooth: false });
      ring(g, C.trim, 0.3, 0.02, [0, hip - 0.18, 0], [0, 1, 0]).scale.set(1, 0.84, 1);
      ring(g, C.leather, 0.225, 0.032, [0, hip + 0.2, 0], [0, 1, 0]).scale.set(1, 0.82, 1);
      add(g, new THREE.BoxGeometry(0.085, 0.08, 0.04), C.trim, [0, hip + 0.2, 0.19]);
      // Tabard panel on the chest with the emblem.
      lathe(g, C.main, [[0.232, hip + 0.2], [0.272, hip + 0.42], [0.238, hip + 0.52]], { start: -0.5, arc: 1.0, two: true, s: [1, 1, 0.82] });
      soft(add(g, new THREE.OctahedronGeometry(0.07, 0), C.trim, [0, hip + 0.39, 0.225], [1, 1.35, 0.3]));
      ring(g, steel, 0.13, 0.04, [0, neck - 0.02, 0], [0, 1, 0]); // gorget
    }
    if (!A) {
      face(Cc ? 0.14 : 0.16, B);
      // An open helm: a steel cap, a pale rim and a crest in the hero's color.
      const axis = [0, 0.8, -0.6];
      const open = Math.PI * 0.5;
      cap(g, steel, hr * 1.1, open, hc, axis);
      ring(g, C.trim, hr * 1.1 * Math.sin(open), 0.03, hc, axis, hr * 1.1 * Math.cos(open));
      const pts = [];
      const hi = B ? 1.24 : 1.3;
      for (let i = 0; i <= 6; i++) {
        const a = (-30 + i * 22) * (Math.PI / 180); // from the brow, over the top, down the back
        pts.push([0, hc[1] + hr * hi * Math.cos(a), hc[2] + hr * 0.25 - hr * hi * Math.sin(a) * 0.95]);
      }
      const crest = new THREE.Group();
      crest.scale.set(0.42, 1, 1);
      tube(crest, C.main, pts, hr * (B ? 0.22 : 0.24));
      g.add(crest);
      if (Cc) for (const sx of [-1, 1]) ball(g, steel, hr * 0.52, [sx * hr * 0.9, hc[1] - hr * 0.22, hc[2] + hr * 0.12], [0.36, 1, 0.8]); // cheek guards
      // Shoulders.
      for (const sx of [-1, 1]) {
        ball(g, steel, B ? 0.15 : 0.16, [sx * (F.shX + 0.03), F.shY + 0.04, 0], [1.15, 0.72, 1.15]);
        if (Cc) ball(g, steel, 0.13, [sx * (F.shX + 0.09), F.shY - 0.05, 0], [1.05, 0.7, 1.1]);
      }
    }
    // Shield on the left arm.
    const sc = A ? [0.4, 0.34, 0.36] : B ? [0.38, 0.52, 0.34] : [0.4, 0.88, 0.3];
    arm(1, [sc[0] + 0.03, sc[1] + (Cc ? 0.06 : 0), sc[2] - 0.11], Cc ? C.dark : C.main, steel, C.legs);
    const shield = new THREE.Group();
    shield.position.set(...sc);
    shield.rotation.y = 0.5;
    if (Cc) {
      const w = 0.3;
      const hh = 0.5;
      const kite = (k) => {
        const s = new THREE.Shape();
        s.moveTo(-w * k, hh * 0.52 * k);
        s.quadraticCurveTo(0, hh * 0.72 * k, w * k, hh * 0.52 * k);
        s.bezierCurveTo(w * k, -hh * 0.1 * k, w * 0.55 * k, -hh * 0.62 * k, 0, -hh * k);
        s.bezierCurveTo(-w * 0.55 * k, -hh * 0.62 * k, -w * k, -hh * 0.1 * k, -w * k, hh * 0.52 * k);
        return s;
      };
      plate(shield, C.trim, kite(1.1), 0.04, [0, 0, -0.012]);
      plate(shield, C.main, kite(1), 0.05, [0, 0, 0.012]);
      soft(add(shield, new THREE.OctahedronGeometry(0.1, 0), C.trim, [0, 0.06, 0.045], [1, 1.5, 0.25]));
    } else {
      const sr = A ? 0.36 : 0.39;
      ball(shield, C.main, sr, [0, 0, 0], [1, 1, 0.17]);
      ring(shield, C.trim, sr * 0.97, 0.038, [0, 0, 0.012], [0, 0, 1]);
      ball(shield, C.trim, sr * 0.3, [0, 0, 0.05], [1, 1, 0.5]);
    }
    g.add(shield);
    // Mace in the right hand, resting up on the shoulder side.
    const hm = A ? [-0.5, 0.4, 0.14] : B ? [-0.43, 0.46, 0.12] : [-0.42, 0.8, 0.14];
    arm(-1, hm, Cc ? C.dark : C.main, steel, C.legs);
    const top = [hm[0] - 0.05, hm[1] + (A ? 0.4 : B ? 0.48 : 0.56), hm[2] + 0.14];
    limb(g, C.wood, [hm[0] + 0.012, hm[1] - 0.1, hm[2] - 0.035], top, 0.034);
    ball(g, steel, A ? 0.15 : 0.135, top);
    if (!A) ring(g, C.trim, 0.04, 0.016, [(hm[0] + top[0]) / 2 - 0.016, (hm[1] + top[1]) / 2 + 0.12, (hm[2] + top[2]) / 2 + 0.04], [top[0] - hm[0], top[1] - hm[1], top[2] - hm[2]]);
    if (Cc) {
      const ax = [top[0] - hm[0], top[1] - hm[1], top[2] - hm[2]];
      ring(g, C.trim, 0.135, 0.022, top, ax);
      ball(g, steel, 0.05, [top[0] + ax[0] * 0.26, top[1] + ax[1] * 0.26, top[2] + ax[2] * 0.26]);
    }
  }

  // ------------------------------------------------------------------ healer
  if (cls === 'healer') {
    if (A) {
      gumdrop(C.main);
      feet(C.boots, 0.17, 0.13, 0.26);
      ring(g, C.pale, 0.36, 0.05, [0, 0.555, 0], [0, 1, 0]); // ruff
    }
    if (B) {
      feet(C.boots, 0.13, 0.11, 0.34);
      lathe(g, C.main, [[0, 0.03], [0.4, 0.03], [0.43, 0.1], [0.33, 0.42], [0.26, 0.66], [0.2, 0.77], [0.1, 0.83], [0, 0.84]], { s: [1, 1, 0.92] });
      ring(g, C.trim, 0.428, 0.03, [0, 0.085, 0], [0, 1, 0]).scale.set(1, 0.92, 1);
      // Pale panel down the front.
      lathe(g, C.pale, [[0.44, 0.12], [0.342, 0.42], [0.272, 0.66], [0.21, 0.78]], { start: -0.36, arc: 0.72, two: true, s: [1, 1, 0.925] });
      ring(g, C.pale, 0.2, 0.045, [0, 0.79, 0], [0, 1, 0]); // collar
    }
    if (Cc) {
      feet(C.boots, 0.12, 0.1, 0.32);
      lathe(g, C.main, [[0, 0.03], [0.38, 0.03], [0.4, 0.1], [0.27, 0.62], [0.2, 0.86], [0.245, 1.08], [0.21, 1.17], [0.1, 1.23], [0, 1.24]], { s: [1, 1, 0.84] });
      ring(g, C.trim, 0.398, 0.026, [0, 0.085, 0], [0, 1, 0]).scale.set(1, 0.84, 1);
      lathe(g, C.pale, [[0.41, 0.12], [0.28, 0.62], [0.21, 0.84]], { start: -0.34, arc: 0.68, two: true, s: [1, 1, 0.845] });
      // Sash with a tail, satchel on a strap.
      ring(g, C.trim, 0.215, 0.034, [0, 0.86, 0], [0, 1, 0]).scale.set(1, 0.84, 1);
      limb(g, C.trim, [0.1, 0.84, 0.17], [0.13, 0.6, 0.22], 0.034, 0.045);
      const strap = ring(g, C.boots, 0.25, 0.02, [0, 1.0, 0], [-0.6, 0.8, 0]);
      strap.scale.set(1, 0.82, 1);
      ball(g, C.boots, 0.11, [0.24, 0.78, 0.02], [0.6, 1, 1.1]);
      soft(ball(g, C.trim, 0.025, [0.31, 0.8, 0.04]));
      // Mantle.
      lathe(g, C.dark, [[0, neck - 0.2], [R * 1.3, neck - 0.24], [R * 1.44, neck - 0.22], [R * 1.25, neck - 0.1], [0.14, neck + 0.05], [0, neck + 0.06]], { s: [1, 1, 0.92] });
      ring(g, C.trim, R * 1.44, 0.022, [0, neck - 0.225, 0], [0, 1, 0]).scale.set(1, 0.92, 1);
      soft(ball(g, C.glow, 0.045, [0, neck - 0.08, R * 1.16], [1, 1, 0.6]));
      // Long hair down the back and two locks in front.
      ball(g, C.hair, hr * 0.98, [0, hc[1] - hr * 0.5, hc[2] - hr * 0.4], [1.0, 1.5, 0.8]);
      for (const sx of [-1, 1]) limb(g, C.hair, [sx * hr * 0.86, hc[1] + hr * 0.1, hc[2] + hr * 0.3], [sx * hr * 0.8, hc[1] - hr * 1.2, hc[2] + hr * 0.42], hr * 0.22, hr * 0.12);
    }
    face(Cc ? 0.14 : 0.16, !Cc);
    if (B) for (const sx of [-1, 1]) ball(g, C.hair, hr * 0.34, [sx * hr * 0.92, hc[1] - hr * 0.28, hc[2] + hr * 0.05]); // hair buns
    if (!Cc) ball(g, C.hair, hr * 0.5, [0, hc[1] + hr * 0.6, hc[2] + hr * 0.6], [1.25, 0.34, 0.6], [0.5, 0, 0]); // fringe
    // A soft hat tipped back so the face shows from above.
    const hat = new THREE.Group();
    hat.position.set(0, hc[1] + hr * 0.52, hc[2] - hr * 0.2);
    hat.rotation.x = -0.34;
    const u = hr;
    lathe(hat, C.dark, [[0, -0.05 * u], [1.42 * u, -0.03 * u], [1.45 * u, 0.02 * u], [1.38 * u, 0.06 * u], [0, 0.08 * u]], { smooth: false });
    lathe(hat, C.main, [[0, 0], [0.8 * u, 0.02 * u], [0.72 * u, 0.3 * u], [0.5 * u, 0.72 * u], [0.24 * u, 1.05 * u], [0, 1.12 * u]]);
    ring(hat, C.trim, 0.78 * u, 0.034, [0, 0.13 * u, 0], [0, 1, 0]);
    const tip = [0, 1.36 * u, -0.5 * u];
    limb(hat, C.main, [0, 0.98 * u, -0.02 * u], tip, 0.22 * u, 0.1 * u);
    ball(hat, C.trim, 0.14 * u, [0, tip[1] - 0.06 * u, tip[2] - 0.12 * u]);
    if (Cc) limb(hat, C.leaf, [0.66 * u, 0.14 * u, 0.42 * u], [0.9 * u, 0.6 * u, 0.2 * u], 0.07 * u, 0.02 * u); // a leaf in the band
    g.add(hat);
    // Staff in the right hand with a glowing orb held in a crook.
    const hs = A ? [-0.52, 0.42, 0.2] : B ? [-0.5, 0.56, 0.24] : [-0.46, 0.9, 0.24];
    arm(-1, hs, C.main, C.main, C.skin, 0.03);
    const topY = hc[1] + hr * (Cc ? 1.6 : 1.1);
    const sTop = [hs[0] - 0.03, topY, hs[2] + 0.02];
    limb(g, C.wood, [hs[0] + 0.03, 0.03, hs[2] - 0.02], sTop, 0.036);
    const orb = [sTop[0], sTop[1] + 0.19, sTop[2]];
    soft(ball(g, K.glow(C.glow, 1.3), A ? 0.14 : 0.12, orb));
    if (!A) {
      const cr = [];
      for (let i = 0; i <= 8; i++) {
        const a = -Math.PI / 2 - (i / 8) * Math.PI * 1.45;
        cr.push([orb[0] + Math.cos(a) * 0.19, orb[1] + Math.sin(a) * 0.19, orb[2]]);
      }
      tube(g, C.wood, cr, 0.032);
    }
    if (Cc) for (const sx of [-1, 1]) ball(g, C.leaf, 0.06, [orb[0] + sx * 0.24, orb[1] - 0.1, orb[2]], [0.5, 1.3, 0.3], [0, 0, sx * -0.5]);
    // The left hand is free; in B and C a mote of healing light floats over it.
    const hf = A ? [0.5, 0.38, 0.14] : B ? [0.46, 0.5, 0.2] : [0.44, 0.9, 0.24];
    arm(1, hf, C.main, C.main, C.skin, 0.03);
    if (!A) soft(ball(g, K.glow(C.glow, 1.3), 0.06, [hf[0] + 0.02, hf[1] + 0.2, hf[2] + 0.02]));
  }

  g.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = !o.userData.noShadow;
      o.receiveShadow = true;
    }
  });
  return g;
}

export const make = (S, id) => {
  const [style, cls] = id.split('_');
  return build(S, style, cls);
};
