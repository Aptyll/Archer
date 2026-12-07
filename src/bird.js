import * as THREE from 'three';
import { paint, merge, place, ball, rgb, creatureMaterial } from './creature-parts.js';

// The great bird that carries the party from one world to the next (src/journey.js).
// Looks and its own motion only: where it flies is the journey's business.
//
// Same rules as every creature look (src/creature-parts.js): simple, round and fat
// (Noah, 6 December), vertex painted, few meshes. The body is one mesh, each wing one,
// the eyes one. Friendly colors only: cool whites and blues with white-gold details.
// Orange-red is reserved for danger.
//
// It faces +z and stands on the ground at y 0. Its back is about 3 m up; SEATS are
// where riders sit, in the bird's own space.

export const BIRD_KINDS = {
  // A snowy owl: white and round, soft grey bars, ear tufts, big calm eyes.
  owl: { body: '#f2f4f7', belly: '#ffffff', back: '#aab6c8', wing: '#c9d2df', tip: '#8996ab', face: '#ffffff', beak: '#f1d68a', eye: '#2a3140', tufts: true, discs: true, crest: false, tail: 1 },
  // A great jay: cool blue above, white below, a swept crest.
  jay: { body: '#5f9fd4', belly: '#f4f7fa', back: '#3f78b4', wing: '#4a88c4', tip: '#2c4f80', face: '#f4f7fa', beak: '#3a4250', eye: '#1e2430', tufts: false, discs: false, crest: true, tail: 1.5 },
  // A giant wren: a plump brown ball with a cocked tail.
  wren: { body: '#a58f7c', belly: '#e9e0d2', back: '#7a6858', wing: '#8b7767', tip: '#5a4b40', face: '#e9e0d2', beak: '#f1d68a', eye: '#2a2622', tufts: false, discs: false, crest: false, tail: 0.8, cock: true },
};

export const SEATS = [
  [0, 2.95, 0.3],
  [-0.62, 2.82, -0.55],
  [0.62, 2.82, -0.55],
  [0, 2.6, -1.35],
];

const SHOULDER = [1.12, 2.45, 0.15];
const SIZE = 1.2; // it carries three: about 4 m to the top of its head

export function createBird(S, kind = 'owl') {
  const K = BIRD_KINDS[kind] || BIRD_KINDS.owl;
  const body = rgb(K.body);
  const belly = rgb(K.belly);
  const back = rgb(K.back);
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const sm = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  // Pale underneath and in front, the back color on top, soft bars across the back.
  const coat = (x, y, z, nx, ny, nz) => {
    const under = sm(-0.1, 0.5, nz * 0.75 - ny * 0.55);
    const top = sm(0.25, 0.8, ny * 0.8 - nz * 0.5);
    const bars = top * (0.5 + 0.5 * Math.sin(z * 5.2 + Math.abs(x) * 1.5)) * 0.7;
    return mix(mix(body, back, bars), belly, under);
  };

  const parts = [
    paint(place(new THREE.SphereGeometry(1.5, 30, 22), { p: [0, 1.75, 0], s: [1, 0.95, 1.28] }), coat), // body
    paint(place(new THREE.SphereGeometry(1.02, 26, 18), { p: [0, 3.12, 1.2] }), coat), // head
    ball(0.5, back, { p: [0, 1.55 + (K.cock ? 0.7 : 0), -2.05 - (K.cock ? -0.25 : 0)], s: [1.25 * K.tail, 0.22, 1.5 * K.tail], r: [K.cock ? -0.95 : 0.25, 0, 0] }, 16, 10), // tail
    paint(place(new THREE.ConeGeometry(0.2, 0.5, 12), { p: [0, 2.98, 2.25], r: [1.95, 0, 0] }), rgb(K.beak)), // beak
  ];
  for (const sx of [-1, 1]) {
    parts.push(ball(0.3, rgb(K.beak), { p: [sx * 0.62, 0.16, 0.35], s: [1, 0.55, 1.5] }, 12, 8)); // foot
    if (K.discs) parts.push(ball(0.52, rgb(K.face), { p: [sx * 0.42, 3.2, 2.02], s: [1, 1, 0.3], r: [0, sx * 0.32, 0] }, 18, 10));
    if (K.tufts) parts.push(ball(0.26, body, { p: [sx * 0.66, 3.92, 1.0], s: [0.62, 1.2, 0.7], r: [-0.2, 0, sx * -0.55] }, 12, 8)); // soft ear tufts, not horns
  }
  if (K.crest) {
    for (const [y, z, r] of [[4.12, 0.95, 0.3], [4.3, 0.55, 0.24], [4.38, 0.18, 0.17]]) parts.push(ball(r, back, { p: [0, y, z], s: [0.55, 1, 1.5], r: [-0.5, 0, 0] }, 12, 8));
  }
  const mat = creatureMaterial(S, '#ffffff', { rim: 0.35 });
  const bodyMesh = new THREE.Mesh(merge(parts), mat);

  // Eyes: dark, with a small glint. Unlit detail so they stay readable.
  const eyeParts = [];
  for (const sx of [-1, 1]) {
    const p = K.discs ? [sx * 0.44, 3.22, 2.16] : [sx * 0.52, 3.3, 1.98];
    eyeParts.push(ball(K.discs ? 0.21 : 0.15, rgb(K.eye), { p, s: [1, 1.15, 0.5], r: [0, sx * 0.32, 0] }, 12, 8));
    eyeParts.push(ball(0.07, [1, 1, 1], { p: [p[0] + 0.07, p[1] + 0.09, p[2] + 0.09] }, 8, 6));
  }
  const eyeMat = S.material('#ffffff');
  eyeMat.vertexColors = true;
  const eyes = new THREE.Mesh(merge(eyeParts), eyeMat);

  // A wing, built stretched out along +x from the shoulder: a broad flat blade with
  // three finger feathers at the tip. The left wing is the same mesh mirrored.
  const wingCol = rgb(K.wing);
  const tipCol = rgb(K.tip);
  const wingCoat = (x) => mix(wingCol, tipCol, sm(1.6, 3.9, x));
  const wingGeo = () =>
    merge([
      paint(place(new THREE.SphereGeometry(1, 20, 12), { p: [1.9, 0, -0.1], s: [2.05, 0.16, 1.15] }), wingCoat),
      ...[[3.6, 0.55, 0.5], [3.95, 0.05, 0.42], [3.7, -0.5, 0.45]].map(([x, z, r]) => paint(place(new THREE.SphereGeometry(1, 12, 8), { p: [x, 0, z], s: [r * 1.7, 0.1, r * 0.8], r: [0, -z * 0.5, 0] }), wingCoat)),
    ]);
  const wings = [1, -1].map((sx) => {
    const pivot = new THREE.Group();
    pivot.position.set(SHOULDER[0] * sx, SHOULDER[1], SHOULDER[2]);
    const g = wingGeo();
    if (sx < 0) {
      g.scale(-1, 1, 1);
      // Mirroring flips the winding: put it back.
      const idx = g.index;
      if (idx) for (let i = 0; i < idx.count; i += 3) { const a = idx.getX(i); idx.setX(i, idx.getX(i + 1)); idx.setX(i + 1, a); }
      else {
        const P = g.attributes;
        for (const name of Object.keys(P)) {
          const at = P[name];
          const n = at.itemSize;
          for (let i = 0; i < at.count; i += 3) for (let k = 0; k < n; k++) { const a = at.array[i * n + k]; at.array[i * n + k] = at.array[(i + 1) * n + k]; at.array[(i + 1) * n + k] = a; }
        }
      }
      g.computeVertexNormals();
    }
    const m = new THREE.Mesh(g, mat);
    pivot.add(m);
    return { pivot, sx };
  });

  const root = new THREE.Group();
  const inner = new THREE.Group(); // squash, bob and pitch happen here; `root` is where it is
  inner.add(bodyMesh, eyes, wings[0].pivot, wings[1].pivot);
  root.add(inner);
  root.scale.setScalar(SIZE);
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  eyes.castShadow = false;

  const st = { open: 0, phase: 0, squash: 0, blink: 2, t: 0 };
  const seat = new THREE.Vector3();
  return {
    root,
    kind,
    // open: 0 wings folded (standing), 1 spread (flying). beat: flaps per second.
    // pitch: nose up (+) or down (-), radians. Call once per step.
    // Returns true on the step a downstroke begins (the journey plays a wingbeat).
    update(dt, { open = 0, beat = 2.2, pitch = 0, glide = 0 } = {}) {
      st.t += dt;
      st.open += (open - st.open) * Math.min(1, dt * 7);
      const before = st.phase;
      st.phase += dt * beat * Math.PI * 2 * (1 - glide * 0.85);
      const k = st.open;
      // Spread: a deep slow flap, held flatter in a glide. Folded: tucked down the flank.
      const flap = Math.sin(st.phase) * (0.75 - glide * 0.6) + 0.12;
      for (const w of wings) {
        w.pivot.rotation.set(0, w.sx * (0.9 - 0.9 * k), w.sx * ((1 - k) * -1.32 + k * flap));
        w.pivot.scale.set(0.5 + 0.5 * k, 1, 0.82 + 0.18 * k);
      }
      // The body rides the wingbeat, and breathes when it stands.
      st.squash = Math.max(0, st.squash - dt * 3.5);
      const sq = Math.sin(st.squash * Math.PI) * 0.16;
      const bob = k * -Math.sin(st.phase) * 0.14 + (1 - k) * Math.sin(st.t * 1.8) * 0.02;
      inner.position.y = bob;
      inner.rotation.x = -pitch;
      inner.scale.set(1 + sq * 0.6, 1 - sq, 1 + sq * 0.6);
      st.blink -= dt;
      if (st.blink < -0.14) st.blink = 2.5 + Math.random() * 3;
      eyes.scale.y = 1; // eyes blink by sinking into the face
      eyes.position.z = st.blink < 0 ? -0.14 : 0;
      return k > 0.5 && Math.sin(before) <= 0 && Math.sin(st.phase) > 0;
    },
    // A landing or a rider hopping on: the body squashes once.
    squash(amount = 1) {
      st.squash = Math.max(st.squash, Math.min(1, amount));
    },
    // Where seat i is in the world right now.
    seat(i, out = seat) {
      const s = SEATS[i % SEATS.length];
      root.updateWorldMatrix(true, false);
      inner.updateMatrix();
      return out.set(s[0], s[1], s[2]).applyMatrix4(inner.matrix).applyMatrix4(root.matrixWorld);
    },
    dispose() {
      bodyMesh.geometry.dispose();
      eyes.geometry.dispose();
      for (const w of wings) w.pivot.children[0].geometry.dispose();
    },
  };
}
