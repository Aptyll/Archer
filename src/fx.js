import * as THREE from 'three';
import { makeArrowMesh } from './archer.js';
import { bounceNormal } from './layout.js';

// ---------------------------------------------------------------------------
// Particles: one instanced mesh, pooled.
// ---------------------------------------------------------------------------
export class Particles {
  constructor(scene, S, max = 500) {
    this.max = max;
    const mat = S.material('#ffffff');
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(1);
    this.mesh.castShadow = false;
    this.items = [];
    this.free = [];
    this.dm = new THREE.Object3D();
    this.dm.scale.setScalar(0);
    this.dm.updateMatrix();
    const c = new THREE.Color(1, 1, 1);
    for (let i = 0; i < max; i++) {
      this.mesh.setMatrixAt(i, this.dm.matrix);
      this.mesh.setColorAt(i, c);
      this.free.push(i);
    }
    scene.add(this.mesh);
    this.color = new THREE.Color();
  }

  burst(pos, color, n, { speed = 3, up = 2, size = 0.12, life = 0.6, gravity = 9, spread = 1, drag = 2 } = {}) {
    this.color.set(color);
    for (let k = 0; k < n; k++) {
      const i = this.free.pop();
      if (i === undefined) return;
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.6);
      this.items.push({
        i,
        p: new THREE.Vector3(pos.x + (Math.random() - 0.5) * 0.2 * spread, pos.y, pos.z + (Math.random() - 0.5) * 0.2 * spread),
        v: new THREE.Vector3(Math.cos(a) * s, up * (0.5 + Math.random()), Math.sin(a) * s),
        r: new THREE.Vector3(Math.random() * 6, Math.random() * 6, 0),
        life: life * (0.7 + Math.random() * 0.6),
        age: 0,
        size: size * (0.6 + Math.random() * 0.8),
        gravity,
        drag,
      });
      this.mesh.setColorAt(i, this.color);
    }
    this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt) {
    const dm = this.dm;
    for (let k = this.items.length - 1; k >= 0; k--) {
      const q = this.items[k];
      q.age += dt;
      if (q.age >= q.life) {
        dm.scale.setScalar(0);
        dm.updateMatrix();
        this.mesh.setMatrixAt(q.i, dm.matrix);
        this.free.push(q.i);
        this.items.splice(k, 1);
        continue;
      }
      q.v.y -= q.gravity * dt;
      q.v.multiplyScalar(Math.exp(-q.drag * dt));
      q.p.addScaledVector(q.v, dt);
      if (q.p.y < 0.03) {
        q.p.y = 0.03;
        q.v.y *= -0.3;
      }
      const k01 = q.age / q.life;
      dm.position.copy(q.p);
      dm.rotation.set(q.r.x + q.age * 4, q.r.y + q.age * 3, 0);
      dm.scale.setScalar(q.size * (1 - k01 * k01));
      dm.updateMatrix();
      this.mesh.setMatrixAt(q.i, dm.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// Arrows fly dead straight at a fixed height until they reach their range, then
// drop. Hits are tested in 2D (top-down), from the archer toward the cursor.
export const ARROW = {
  height: 0.9,
  muzzle: 0.6, // distance in front of the archer's center where arrows spawn
  tip: 0.55, // arrow tip ahead of the arrow's center
  dropGravity: 30,
  speed(power) {
    return 16 + Math.pow(power, 0.85) * 26;
  },
  // The bow curve: the longer the draw, the farther and the harder the arrow. One smooth
  // curve from a short, soft tap to the full draw, with no steps. In the tuning panel.
  rangeMin: 2.5, // reach of an arrow with no draw at all (a tap is a little above it)
  rangeMax: 26, // reach at full draw: the width of the glade
  rangeCurve: 1.3, // above 1 keeps short draws short; 1 is a straight line
  damageMax: 3, // damage at full draw
  damageCurve: 1, // 1: a third of a draw deals 1, two thirds deal 2
  knockMax: 12, // shove at full draw, growing straight from 0
  range(power) {
    const p = Math.max(0, Math.min(1, power));
    return ARROW.rangeMin + (ARROW.rangeMax - ARROW.rangeMin) * Math.pow(p, ARROW.rangeCurve);
  },
  perfectWindow: 0.12,
  perfectDamage: 6,
  damage(power, perfect = false) {
    if (perfect) return ARROW.perfectDamage;
    const p = Math.max(0, Math.min(1, power));
    // Kept to two decimals so health never drifts by rounding dust.
    return Math.round(ARROW.damageMax * Math.pow(p, ARROW.damageCurve) * 100) / 100;
  },
  knock(power) {
    return ARROW.knockMax * Math.max(0, Math.min(1, power));
  },
};

export class Arrows {
  constructor(scene, S, M) {
    this.scene = scene;
    this.S = S;
    this.M = M;
    this.list = [];
    this.pool = [];
    this.tmp = new THREE.Vector3();
  }

  fire(origin, dir, power, perfect = false) {
    const mesh = this.pool.pop() || makeArrowMesh(this.S, this.M);
    mesh.scale.setScalar(1);
    mesh.visible = true;
    this.scene.add(mesh);
    const speed = ARROW.speed(power);
    const a = {
      mesh,
      pos: origin.clone(),
      vel: new THREE.Vector3(dir.x * speed, 0, dir.z * speed),
      range: ARROW.range(power),
      traveled: 0,
      power,
      dmg: ARROW.damage(power, perfect),
      perfect,
      pierce: perfect,
      bounces: power >= 1 ? 1 : 0, // full and perfect shots ricochet once off cover
      hit: new Set(),
      stuck: false,
      age: 0,
      stuckAge: 0,
    };
    mesh.position.copy(a.pos);
    this.list.push(a);
    // Keep the number of lingering arrows bounded.
    if (this.list.length > 45) {
      const idx = this.list.findIndex((x) => x.stuck);
      if (idx >= 0) this.remove(idx);
    }
    return a;
  }

  remove(i) {
    const a = this.list[i];
    this.scene.remove(a.mesh);
    this.pool.push(a.mesh);
    this.list.splice(i, 1);
  }

  update(dt, ctx) {
    const { slimes: enemies, colliders, fx, onHit, P } = ctx;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const a = this.list[i];
      if (a.stuck) {
        a.stuckAge += dt;
        if (a.stuckAge > 6) {
          const k = 1 - (a.stuckAge - 6) / 0.5;
          if (k <= 0) {
            this.remove(i);
            continue;
          }
          a.mesh.scale.setScalar(k);
        }
        continue;
      }
      a.age += dt;
      // Swept hit test: the arrow tip travels from p0 to p1 this frame, so fast
      // full-draw shots can never tunnel through a small slime.
      const p0 = tipOf(a, _p0);
      const hs = Math.hypot(a.vel.x, a.vel.z);
      const wasSpent = a.spent;
      if (a.spent || a.dead) a.vel.y -= ARROW.dropGravity * dt;
      a.pos.addScaledVector(a.vel, dt);
      if (!a.spent) {
        a.traveled += hs * dt;
        if (a.traveled >= a.range) {
          // End of reach: clamp to the exact range, then dive into the ground.
          const over = a.traveled - a.range;
          a.pos.x -= (a.vel.x / hs) * over;
          a.pos.z -= (a.vel.z / hs) * over;
          a.traveled = a.range;
          a.spent = true;
          a.vel.x *= 0.03;
          a.vel.z *= 0.03;
        }
      }
      a.mesh.position.copy(a.pos);
      a.mesh.lookAt(this.tmp.copy(a.pos).add(a.vel));
      const p1 = tipOf(a, _p1);
      if (a.perfect) fx.burst(a.pos, '#fff1c1', 2, { speed: 0.3, up: 0.2, size: 0.09, life: 0.4, gravity: 0, spread: 0.3 });
      else if (a.power >= 1 && Math.random() < 0.6) fx.burst(a.pos, P.playerFx, 1, { speed: 0.3, up: 0.2, size: 0.06, life: 0.3, gravity: 0 });

      // Collect every enemy the segment crosses, nearest first (matters for piercing).
      const hits = [];
      for (const e of a.dead || wasSpent ? [] : enemies) {
        if (e.dead || e.dying >= 0 || a.hit.has(e)) continue;
        // Top-down hit test: height is cosmetic, only the 2D path matters.
        const hb = e.hurtbox();
        const t = segCircle(p0, p1, e.pos.x, e.pos.z, hb.r + ARROW_R + (a.wide || 0)); // wide: a broad ability bolt
        if (t < 0) continue;
        hits.push([t, e]);
      }
      hits.sort((x, y) => x[0] - y[0]);
      let gone = false;
      for (const [, e] of hits) {
        a.hit.add(e);
        const res = onHit(e, a);
        if (res === 'deflect') {
          // Bounced off a shell or hood: reverse and drop, no more hits.
          a.vel.x *= -0.25;
          a.vel.z *= -0.25;
          a.vel.y = 4;
          a.dead = true;
          break;
        }
        if (!a.pierce) {
          fx.burst(a.pos, P.arrow, 5, { speed: 2.5, up: 2, size: 0.06, life: 0.4 });
          this.remove(i);
          gone = true;
          break;
        }
      }
      if (gone) continue;

      if (a.dead) {
        // Deflected arrows tumble to the ground and lie there.
        if (a.pos.y <= 0.08) {
          a.pos.y = 0.08;
          a.stuck = true;
        }
        continue;
      }
      for (const c of colliders) {
        // An arrow that banked off a log never meets that log again: its side is flat.
        if (a.offLog && c.id === a.offLog) continue;
        const t = segCircle(p0, p1, c.x, c.z, c.r);
        if (t >= 0 && a.bounces > 0) {
          // Ricochet: reflect the horizontal velocity about the surface normal.
          a.bounces--;
          a.bounced = true;
          ctx.onBounce?.(a);
          a.pos.addScaledVector(a.vel, -dt * (1 - t));
          // Normal at the tip that touched the cover, not the arrow's center. Round
          // cover bounces off its curve, a log's long side like a flat mirror.
          const tipP = tipOf(a, _p1);
          const [nx, nz] = bounceNormal(c, tipP.x, tipP.z);
          if (c.nx !== undefined) a.offLog = c.id;
          const dot = a.vel.x * nx + a.vel.z * nz;
          a.vel.x -= 2 * dot * nx;
          a.vel.z -= 2 * dot * nz;
          a.vel.y = 0;
          a.traveled = Math.min(a.traveled, a.range * 0.4); // a bank shot gets some reach back
          a.hit.clear();
          a.mesh.position.copy(a.pos);
          a.mesh.lookAt(this.tmp.copy(a.pos).add(a.vel));
          fx.burst(a.pos, a.perfect ? '#fff1c1' : P.playerFx, 6, { speed: 2.5, up: 1.5, size: 0.07, life: 0.3 });
          break;
        }
        if (t >= 0) {
          // Stick where the tip met the surface.
          a.pos.addScaledVector(a.vel, -dt * (1 - t));
          a.mesh.position.copy(a.pos);
          a.stuck = true;
          fx.burst(a.pos, P.wood, 4, { speed: 2, up: 1.5, size: 0.06, life: 0.4 });
          break;
        }
      }
      if (a.stuck) continue;

      if (a.pos.y <= 0.08) {
        a.pos.y = 0.08;
        a.mesh.position.copy(a.pos);
        a.stuck = true;
        fx.burst(a.pos, P.dust, 4, { speed: 1.5, up: 1.2, size: 0.07, life: 0.4 });
      }
      if (a.age > 4) this.remove(i);
    }
  }
}

const ARROW_R = 0.06;
const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();
const _d = new THREE.Vector3();
function tipOf(a, out) {
  _d.copy(a.vel).normalize();
  return out.copy(a.pos).addScaledVector(_d, ARROW.tip);
}

// First parameter t in [0,1] where segment p0->p1 (in XZ) enters a circle, else -1.
export function segCircle(p0, p1, cx, cz, r) {
  const dx = p1.x - p0.x;
  const dz = p1.z - p0.z;
  const fx = p0.x - cx;
  const fz = p0.z - cz;
  const c = fx * fx + fz * fz - r * r;
  if (c <= 0) return 0; // already inside
  const a = dx * dx + dz * dz;
  if (a < 1e-9) return -1;
  const b = 2 * (fx * dx + fz * dz);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : -1;
}

// ---------------------------------------------------------------------------
// Floating HP bar that always faces the camera. Drawn on layer 1 (no outline).
// Every health bar is cut into segments of a fixed amount of health (Noah,
// 7 December: "make all healthbars segmented, try to keep it simple"), so the
// number of segments says how much health something has and a hit visibly takes
// segments away. The cuts sit at fixed health from the left; when the total is not
// a whole number of segments the last one is shorter. HP_SEG holds the health per
// segment for each kind of bar; the guardian bar at the top (guardians.js) and the
// party frames (party.js) read the same numbers.
// ---------------------------------------------------------------------------
export const HP_SEG = {
  hunter: 20, // the hunter and the party heroes (100 health is five segments, a hit costs half or one)
  creature: 1, // slimes, boars, golems: one segment per point, a full draw takes three
  guardian: 5, // named guardians, over their head and on the bar at the top
  gap: 0.024, // width of a cut on the bars in the world, metres
  lift: 0.8, // a hunter's or hero's bar floats this far over the top of the model, metres
};

// Health bars are drawn last, over the finished picture (Noah, 7 December: "make sure
// healthbars are on top of player models"). They live in this small scene of their
// own, which post.js draws after the ink outlines, the fog of war and the grade, so no
// model, outline or effect can cover a bar or cross it.
export const barOverlay = new THREE.Scene();

// How high a model reaches on screen. The camera looks down at an angle, so a part
// that sticks out away from the camera (a hood tip, a staff) shows as high as a
// taller part would. `top` is the model's height; `reach` is the height a bar needs
// to clear the model whichever way it faces (height plus distance from the middle
// times the tangent of the camera pitch). Measured once per model, in metres over
// the model's origin.
let viewTan = Math.tan(THREE.MathUtils.degToRad(55));
export const setBarView = (pitch) => (viewTan = Math.tan(pitch));
const _mv = new THREE.Vector3();
const _mo = new THREE.Vector3();
export function measureModel(root) {
  root.updateWorldMatrix(true, true);
  _mo.setFromMatrixPosition(root.matrixWorld);
  let top = 0;
  let reach = 0;
  const walk = (o) => {
    if (!o.visible && o !== root) return; // a hunter blinks while unhurtable: still measure it
    // Layer 0 only: rings and decals under the feet are drawn on layer 1.
    if (o.isMesh && o.layers.mask & 1 && o.geometry.attributes.position) {
      const p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        _mv.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        const y = _mv.y - _mo.y;
        if (y > top) top = y;
        const r = y + Math.hypot(_mv.x - _mo.x, _mv.z - _mo.z) * viewTan;
        if (r > reach) reach = r;
      }
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
  return { top, reach };
}

const barBgGeo = new THREE.PlaneGeometry(1, 1);
const barFillGeo = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);
const cutMat = new THREE.MeshBasicMaterial({ color: '#0b0d12', transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false });
const cutGeos = new Map();

// One merged mesh of thin quads, one per cut, so a segmented bar costs one more
// draw call whatever its segment count. `n` is the segment count and may be
// fractional. Cuts that would crowd each other (closer than three gap widths) are
// thinned to every second, third... so a very large pool still reads as segments.
function cutGeometry(n, width, height, gap) {
  const key = `${n.toFixed(3)}|${width.toFixed(3)}|${height}|${gap}`;
  let geo = cutGeos.get(key);
  if (geo) return geo;
  const stride = Math.max(1, Math.ceil((gap * 3 * n) / width));
  const pos = [];
  const idx = [];
  const y = height / 2;
  for (let k = stride; k < n - 1e-6; k += stride) {
    const x = -width / 2 + (width * k) / n;
    if (x > width / 2 - gap) break;
    const i = pos.length / 3;
    pos.push(x - gap / 2, -y, 0, x + gap / 2, -y, 0, x + gap / 2, y, 0, x - gap / 2, y, 0);
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.userData.cuts = pos.length / 12;
  cutGeos.set(key, geo);
  return geo;
}

export class HpBar {
  // `max` is the health the full bar stands for (a number, or a function when it can
  // change, as the hunter's does with tier and gear) and `seg` names the HP_SEG rule.
  // Without `max` the bar is left whole.
  constructor(parentScene, { width = 1, height = 0.1, color = '#7be36b', back = '#0b0d12', lagColor = '#f3e6d4', sub = null, max = null, seg = 'creature' } = {}) {
    this.group = new THREE.Group();
    this.group.renderOrder = 20;
    const mk = (geo, c, z) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: c, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
      m.position.z = z;
      m.renderOrder = 20;
      m.layers.set(1);
      this.group.add(m);
      return m;
    };
    this.w = width;
    this.h = height;
    this.bg = mk(barBgGeo, back, 0);
    this.bg.scale.set(width + 0.05, height + 0.05, 1);
    this.lag = mk(barFillGeo, lagColor, 0.001);
    this.fill = mk(barFillGeo, color, 0.002);
    for (const m of [this.lag, this.fill]) {
      m.position.x = -width / 2;
      m.scale.set(width, height, 1);
    }
    this.lag.material.opacity = 0.85;
    if (sub) {
      this.subBg = mk(barBgGeo, back, 0);
      this.subBg.scale.set(width + 0.05, 0.075, 1);
      this.subBg.position.y = -height / 2 - 0.06;
      this.sub = mk(barFillGeo, sub, 0.002);
      this.sub.position.set(-width / 2, -height / 2 - 0.06, 0.002);
      this.sub.scale.set(width, 0.035, 1);
    }
    this.max = max;
    this.seg = seg;
    this.cuts = null;
    this.cutKey = '';
    this.frac = 1;
    this.lagFrac = 1;
    this.layers = this.group.layers;
    this.group.layers.set(1);
    this.model = null;
    // `parentScene` is kept for the callers; every bar goes in the overlay scene.
    barOverlay.add(this.group);
  }

  // Fit the bar to a model: `floatY` is then the height to pass to update(). It sits
  // HP_SEG.lift over the top of the model, and never higher than just clear of the
  // part that reaches highest on screen.
  fit(root) {
    this.model = measureModel(root);
    return this;
  }

  get floatY() {
    return this.model ? Math.min(this.model.top + HP_SEG.lift, this.model.reach + 0.1) : null;
  }

  set(frac) {
    this.frac = Math.max(0, Math.min(1, frac));
  }

  setSub(frac) {
    if (this.sub) this.sub.scale.x = Math.max(0.0001, this.w * frac);
  }

  update(dt, pos, height, camera) {
    this.group.position.set(pos.x, pos.y + height, pos.z);
    this.group.quaternion.copy(camera.quaternion);
    this.lagFrac += (this.frac - this.lagFrac) * Math.min(1, dt * (this.lagFrac > this.frac ? 4 : 30));
    this.fill.scale.x = Math.max(0.0001, this.w * this.frac);
    this.lag.scale.x = Math.max(0.0001, this.w * this.lagFrac);
    if (this.max != null) this.cut();
  }

  // Lay the cuts for the current total. Cheap to call every frame: it only rebuilds
  // when the total, the rule or the gap changed.
  cut() {
    const total = typeof this.max === 'function' ? this.max() : this.max;
    const per = HP_SEG[this.seg] || 1;
    const key = `${total}|${per}|${HP_SEG.gap}`;
    if (key === this.cutKey) return;
    this.cutKey = key;
    const n = total > 0 && per > 0 ? total / per : 1;
    const geo = cutGeometry(n, this.w, this.h, HP_SEG.gap);
    if (!this.cuts) {
      this.cuts = new THREE.Mesh(geo, cutMat);
      this.cuts.position.z = 0.003;
      this.cuts.renderOrder = 20;
      this.cuts.layers.set(1);
      this.group.add(this.cuts);
    } else this.cuts.geometry = geo;
    this.cuts.visible = geo.userData.cuts > 0;
    this.segments = geo.userData.cuts + 1;
  }

  dispose() {
    barOverlay.remove(this.group);
    // The cut mesh shares its material and cached geometry with every other bar.
    this.group.traverse((o) => o !== this.cuts && o.material && o.material.dispose());
  }
}
