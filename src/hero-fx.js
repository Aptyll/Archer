import * as THREE from 'three';

// Effects for the party heroes, in the Storybook look: flat paper shapes that face
// the camera (sparkles, plus signs, music notes), a ribbon behind a swung weapon, a
// star where a blow lands, soft rings on the ground and a bubble for a shield.
// Everything here is unlit and lives on layer 1, so it is drawn once per frame: no
// shadow, no ink outline. Colors stay on the player's side of the palette (cool
// white, cyan, white-gold, the healers' pale green and violet). Orange-red is danger.
//
// createHeroFx(scene, camera) returns the pools. Call update(dt) once per frame,
// after the heroes have moved.

export const HERO_FX = {
  amount: 1, // scales how many small shapes an effect throws (0 turns them off)
  trail: 0.16, // seconds a weapon's ribbon lingers
};

const LAYER = 1;
const _q = new THREE.Quaternion();
const _spin = new THREE.Quaternion();
const _z = new THREE.Vector3(0, 0, 1);
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _v = new THREE.Vector3();

// Flat shapes, one unit across, drawn in the camera's plane.
function starGeo(points, inner) {
  const sh = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? inner : 1;
    if (i) sh.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else sh.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ShapeGeometry(sh);
}
function plusGeo() {
  const sh = new THREE.Shape();
  const a = 0.34;
  const pts = [[-a, 1], [a, 1], [a, a], [1, a], [1, -a], [a, -a], [a, -1], [-a, -1], [-a, -a], [-1, -a], [-1, a], [-a, a]];
  pts.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
  return new THREE.ShapeGeometry(sh);
}
function noteGeo() {
  // A round head, a stem and a flag: an eighth note.
  const head = new THREE.Shape();
  head.absellipse(-0.25, -0.62, 0.42, 0.32, 0, Math.PI * 2, false, -0.4);
  const stem = new THREE.Shape();
  [[0.05, -0.6], [0.17, -0.6], [0.17, 1], [0.05, 1]].forEach(([x, y], i) => (i ? stem.lineTo(x, y) : stem.moveTo(x, y)));
  const flag = new THREE.Shape();
  [[0.17, 1], [0.75, 0.45], [0.62, 0.2], [0.17, 0.62]].forEach(([x, y], i) => (i ? flag.lineTo(x, y) : flag.moveTo(x, y)));
  return new THREE.ShapeGeometry([head, stem, flag]);
}

// A pool of one flat shape, instanced. Items shrink away instead of fading, so the
// pool needs no transparency.
class Flats {
  constructor(scene, geo, max) {
    this.max = max;
    // Drawn after the solid world and without writing depth, so the ink pass, which
    // also inks depth edges, leaves these small shapes clean.
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false, side: THREE.DoubleSide, fog: false, transparent: true, depthWrite: false }), max);
    this.mesh.layers.set(LAYER);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, _c.set('#ffffff'));
    this.items = [];
    this.once = []; // drawn for one frame only (stars over a fallen hero)
    scene.add(this.mesh);
  }

  // p and v are copied. grow: seconds to pop in. sway: sideways drift (for notes).
  add(p, v, color, size, life, { gravity = 0, drag = 1.5, spin = 0, grow = 0.06, sway = 0, home = null, pull = 0 } = {}) {
    if (this.items.length >= this.max - 8) return;
    this.items.push({ p: p.clone(), v: v.clone(), c: new THREE.Color(color), size, life, age: 0, gravity, drag, spin, rot: Math.random() * 6.28, grow, sway, seed: Math.random() * 6.28, home, pull });
  }

  flash(p, color, size, rot = 0) {
    if (this.once.length < 40) this.once.push({ p: p.clone(), c: _c.set(color).getHex(), size, rot });
  }

  update(dt, camQ) {
    let n = 0;
    const put = (p, size, rot, color) => {
      _spin.setFromAxisAngle(_z, rot);
      _q.copy(camQ).multiply(_spin);
      _m.compose(p, _q, _s.setScalar(size));
      this.mesh.setMatrixAt(n, _m);
      this.mesh.setColorAt(n, color);
      n++;
    };
    for (let k = this.items.length - 1; k >= 0; k--) {
      const it = this.items[k];
      it.age += dt;
      if (it.age >= it.life) {
        this.items.splice(k, 1);
        continue;
      }
      if (it.home) {
        // Drawn toward a moving point (a heal flying to its target).
        _v.copy(it.home).sub(it.p);
        it.v.addScaledVector(_v, it.pull * dt);
      }
      it.v.y -= it.gravity * dt;
      it.v.multiplyScalar(Math.exp(-it.drag * dt));
      it.p.addScaledVector(it.v, dt);
      if (it.sway) it.p.x += Math.sin(it.age * 5 + it.seed) * it.sway * dt;
      it.rot += it.spin * dt;
    }
    for (const it of this.items) {
      const k = it.age / it.life;
      const inK = it.grow > 0 ? Math.min(1, it.age / it.grow) : 1;
      put(it.p, it.size * inK * (1 - k * k * k), it.rot, it.c);
    }
    for (const o of this.once) put(o.p, o.size, o.rot, _c.setHex(o.c));
    this.once.length = 0;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor.needsUpdate = true;
    }
  }

  clear() {
    this.items.length = 0;
    this.once.length = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }
}

// The ribbon behind a swung weapon: the last few places its tip and hand were,
// joined by a smooth curve. A blow crosses its whole arc in three or four frames,
// so straight joins between the samples would show as a folded fan.
const SUB = 4; // ribbon steps between two samples
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
function spline(out, p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return out.set(
    0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
    0.5 * (2 * p1.z + (-p0.z + p2.z) * t + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 + (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3),
  );
}
// All ribbons share one material (their color is in the vertices), so a new party
// never builds its shader again.
let trailMat = null;
class Trail {
  constructor(scene, color) {
    this.max = 10; // samples kept
    this.n = (this.max - 1) * SUB + 1; // ribbon steps
    this.pts = []; // { tip, base, age }, newest first
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.n * 6), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.n * 8), 4));
    const idx = [];
    for (let i = 0; i < this.n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    geo.setIndex(idx);
    this.rgb = new THREE.Color(color);
    trailMat ||= new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false });
    this.mesh = new THREE.Mesh(geo, trailMat);
    this.mesh.layers.set(LAYER);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.scene = scene;
  }

  push(tip, base) {
    this.pts.unshift({ tip: tip.clone(), base: base.clone(), age: 0 });
    if (this.pts.length > this.max) this.pts.length = this.max;
  }

  update(dt) {
    for (const p of this.pts) p.age += dt;
    while (this.pts.length && this.pts[this.pts.length - 1].age > HERO_FX.trail) this.pts.pop();
    const live = this.pts.length;
    this.mesh.visible = live > 1;
    if (live < 2) return;
    const pos = this.mesh.geometry.attributes.position;
    const col = this.mesh.geometry.attributes.color;
    const at = (i) => this.pts[Math.min(live - 1, Math.max(0, i))];
    const steps = (live - 1) * SUB;
    for (let i = 0; i < this.n; i++) {
      const k = Math.min(i, steps);
      const seg = Math.min(live - 2, Math.floor(k / SUB));
      const t = k / SUB - seg;
      spline(_a, at(seg - 1).tip, at(seg).tip, at(seg + 1).tip, at(seg + 2).tip, t);
      spline(_b, at(seg - 1).base, at(seg).base, at(seg + 1).base, at(seg + 2).base, t);
      const age = at(seg).age + (at(seg + 1).age - at(seg).age) * t;
      const a = i <= steps ? Math.max(0, 1 - age / HERO_FX.trail) : 0;
      // Widest at the weapon, thinning to nothing at the tail.
      _b.lerp(_a, 0.45 + 0.55 * (1 - a));
      pos.setXYZ(i * 2, _a.x, _a.y, _a.z);
      pos.setXYZ(i * 2 + 1, _b.x, _b.y, _b.z);
      col.setXYZW(i * 2, this.rgb.r, this.rgb.g, this.rgb.b, a * 0.7);
      col.setXYZW(i * 2 + 1, this.rgb.r, this.rgb.g, this.rgb.b, 0);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
  }

  dispose() {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
  }
}

export function createHeroFx(scene, camera) {
  const stars = new Flats(scene, starGeo(4, 0.3), 220);
  const pluses = new Flats(scene, plusGeo(), 90);
  const notes = new Flats(scene, noteGeo(), 40);
  const shapes = { star: stars, plus: pluses, note: notes };
  const trails = new Set();
  // Things with their own material, so they can fade: made on demand, kept in pools.
  const live = [];
  const spare = { ring: [], pop: [], bubble: [], zone: [] };
  const geo = {
    ring: new THREE.RingGeometry(0.86, 1, 48),
    pop: starGeo(8, 0.5),
    bubble: new THREE.SphereGeometry(1, 20, 14),
    zone: new THREE.CircleGeometry(1, 48),
  };
  // One hidden mesh with the pooled things' material stays in the scene for good, so a
  // warm-up frame that shows hidden things builds the shader before the first ring.
  const primer = new THREE.Mesh(geo.ring, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide }));
  primer.layers.set(LAYER);
  primer.castShadow = false;
  primer.visible = false;
  scene.add(primer);
  const take = (kind) => {
    let mesh = spare[kind].pop();
    if (!mesh) {
      mesh = new THREE.Mesh(geo[kind], new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide }));
      mesh.layers.set(LAYER);
      mesh.castShadow = false;
    }
    mesh.visible = true;
    scene.add(mesh);
    return mesh;
  };
  const give = (it) => {
    scene.remove(it.mesh);
    spare[it.kind].push(it.mesh);
  };
  const count = (n) => Math.round(n * HERO_FX.amount);
  const rnd = (a) => (Math.random() - 0.5) * 2 * a;

  const api = {
    // One small shape: 'star', 'plus' or 'note'.
    shape(kind, p, v, color, size, life, opts) {
      if (HERO_FX.amount > 0) shapes[kind].add(p, v, color, size, life, opts);
    },
    // A shape for this frame only.
    flash(kind, p, color, size, rot) {
      shapes[kind].flash(p, color, size, rot);
    },
    // A scatter of sparkles from a point.
    sparkle(p, color, n, { speed = 1.6, up = 0.8, size = 0.09, life = 0.5, gravity = 0, spread = 0.1, kind = 'star' } = {}) {
      for (let i = 0; i < count(n); i++) {
        const a = Math.random() * Math.PI * 2;
        const s = speed * (0.4 + Math.random() * 0.6);
        _v.set(p.x + rnd(spread), p.y + rnd(spread), p.z + rnd(spread));
        shapes[kind].add(_v, new THREE.Vector3(Math.cos(a) * s, up * (0.3 + Math.random()), Math.sin(a) * s), color, size * (0.6 + Math.random() * 0.8), life * (0.7 + Math.random() * 0.6), { gravity, spin: rnd(4) });
      }
    },
    // A ring that opens on the ground (or stands in the air with `face`).
    ring(p, color, r0, r1, life, { y = 0.07, opacity = 0.8, rise = 0, face = false } = {}) {
      const mesh = take('ring');
      mesh.material.color.set(color);
      mesh.position.set(p.x, face ? p.y : y, p.z);
      if (face) mesh.quaternion.copy(camera.quaternion);
      else mesh.rotation.set(-Math.PI / 2, 0, 0);
      live.push({ kind: 'ring', mesh, age: 0, life, r0, r1, opacity, rise });
    },
    // The star where a blow lands.
    pop(p, color, size = 0.55) {
      const mesh = take('pop');
      mesh.material.color.set(color);
      mesh.position.copy(p);
      mesh.quaternion.copy(camera.quaternion);
      mesh.rotateZ(Math.random() * 6.28);
      live.push({ kind: 'pop', mesh, age: 0, life: 0.16, size });
      api.sparkle(p, color, 5, { speed: 3.2, up: 1.2, size: 0.1, life: 0.3, gravity: 6 });
    },
    // A shield bubble that pops in around someone and thins out. `who` has a pos.
    bubble(who, color, r = 0.95, life = 0.9) {
      const mesh = take('bubble');
      mesh.material.color.set(color);
      live.push({ kind: 'bubble', mesh, age: 0, life, who, r });
    },
    // A soft circle on the ground for as long as a healing ring lasts.
    zone(x, z, r, life, color) {
      const mesh = take('zone');
      mesh.material.color.set(color);
      mesh.rotation.set(-Math.PI / 2, 0, 0);
      mesh.position.set(x, 0.05, z);
      live.push({ kind: 'zone', mesh, age: 0, life, r });
      api.ring({ x, y: 0, z }, color, r * 0.2, r, 0.5, { opacity: 0.9 });
    },
    // A heal arriving: plus signs rise and a ring climbs from the feet.
    healed(p, color, big = false) {
      for (let i = 0; i < count(big ? 7 : 4); i++) {
        _v.set(p.x + rnd(0.35), 0.35 + Math.random() * 0.5, p.z + rnd(0.35));
        pluses.add(_v, new THREE.Vector3(rnd(0.2), 1.1 + Math.random() * 0.6, rnd(0.2)), i % 3 ? color : '#ffffff', 0.075 + Math.random() * 0.05, 0.7 + Math.random() * 0.3, { drag: 0.8 });
      }
      api.ring(p, color, 0.25, 0.7, 0.45, { y: 0.1, rise: 2.2, opacity: 0.7 });
    },
    // A hero is back on their feet: light bursts outward and upward.
    revived(p, color = '#bff8ff') {
      api.ring(p, color, 0.3, 1.9, 0.5, { opacity: 0.9 });
      api.ring(p, '#ffffff', 0.2, 1.2, 0.35, { opacity: 0.8 });
      for (let i = 0; i < count(14); i++) {
        const a = (i / 14) * Math.PI * 2;
        _v.set(p.x + Math.cos(a) * 0.3, 0.2, p.z + Math.sin(a) * 0.3);
        stars.add(_v, new THREE.Vector3(Math.cos(a) * 0.9, 2.2 + Math.random() * 1.6, Math.sin(a) * 0.9), i % 2 ? color : '#ffffff', 0.11, 0.6 + Math.random() * 0.3, { drag: 1.2, spin: rnd(5) });
      }
    },
    // Notes drifting up from a singer.
    notes(p, colors, n = 3) {
      for (let i = 0; i < count(n); i++) {
        _v.set(p.x + rnd(0.2), p.y + rnd(0.1), p.z + rnd(0.2));
        notes.add(_v, new THREE.Vector3(rnd(0.5), 0.9 + Math.random() * 0.5, rnd(0.5)), colors[i % colors.length], 0.13 + Math.random() * 0.04, 0.9 + Math.random() * 0.4, { drag: 0.7, sway: 0.5, grow: 0.12 });
      }
    },
    trail(color) {
      const t = new Trail(scene, color);
      trails.add(t);
      return t;
    },
    dropTrail(t) {
      if (!t) return;
      trails.delete(t);
      t.dispose();
    },

    update(dt) {
      const camQ = camera.quaternion;
      stars.update(dt, camQ);
      pluses.update(dt, camQ);
      notes.update(dt, camQ);
      for (const t of trails) t.update(dt);
      for (let i = live.length - 1; i >= 0; i--) {
        const it = live[i];
        it.age += dt;
        const k = it.age / it.life;
        if (k >= 1) {
          give(it);
          live.splice(i, 1);
          continue;
        }
        const out = 1 - (1 - k) * (1 - k);
        if (it.kind === 'ring') {
          it.mesh.scale.setScalar(it.r0 + (it.r1 - it.r0) * out);
          it.mesh.material.opacity = it.opacity * (1 - k * k);
          if (it.rise) it.mesh.position.y += it.rise * dt * (1 - k);
        } else if (it.kind === 'pop') {
          it.mesh.scale.setScalar(it.size * (0.35 + 0.65 * out));
          it.mesh.material.opacity = 1 - k * k * k;
        } else if (it.kind === 'bubble') {
          const pos = it.who.pos || it.who;
          it.mesh.position.set(pos.x, 0.75, pos.z);
          const pop = k < 0.18 ? 0.6 + (k / 0.18) * 0.52 : 1.12 - Math.min(1, (k - 0.18) / 0.15) * 0.12;
          it.mesh.scale.setScalar(it.r * pop);
          it.mesh.material.opacity = 0.34 * (1 - k * k);
        } else if (it.kind === 'zone') {
          const inK = Math.min(1, it.age / 0.3);
          it.mesh.scale.setScalar(it.r * (0.6 + 0.4 * inK));
          it.mesh.material.opacity = 0.2 * inK * Math.min(1, (it.life - it.age) / 0.5) * (0.85 + 0.15 * Math.sin(it.age * 4));
        }
      }
    },
    clear() {
      stars.clear();
      pluses.clear();
      notes.clear();
      for (const it of live) give(it);
      live.length = 0;
      for (const t of trails) t.pts.length = 0;
    },
  };
  return api;
}
