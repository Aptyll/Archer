import * as THREE from 'three';
import { makeArrowMesh } from './archer.js';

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

// ---------------------------------------------------------------------------
// Bow draw indicator: charge ring at the feet, dashed aim line, landing reticle.
// ---------------------------------------------------------------------------
const ringFrag = /* glsl */ `
uniform float progress;
uniform float pulse;
uniform vec3 fillColor;
uniform vec3 trackColor;
varying vec2 vP;
void main() {
  float a = atan(vP.x, vP.y);          // 0 at local +Y (behind the archer)
  float t = abs(a) / 3.14159265;       // grows around both sides to the front
  float filled = step(t, progress);
  vec3 c = mix(trackColor, fillColor, filled);
  float alpha = mix(0.28, 0.95, filled) * (0.85 + pulse * 0.15);
  gl_FragColor = vec4(c * (1.0 + pulse * 0.6), alpha);
}
`;

const lineFrag = /* glsl */ `
uniform float len;
uniform float time;
uniform float opacity;
uniform vec3 color;
varying vec2 vUv;
void main() {
  float along = 1.0 - vUv.y;
  float d = fract(along * len * 1.4 - time * 2.5);
  float dash = smoothstep(0.0, 0.08, d) * (1.0 - smoothstep(0.5, 0.58, d));
  float side = 1.0 - smoothstep(0.6, 1.0, abs(vUv.x - 0.5) * 2.0);
  float fade = smoothstep(0.0, 0.06, along) * (1.0 - along * 0.35);
  gl_FragColor = vec4(color, dash * side * fade * opacity);
}
`;

const passVert = /* glsl */ `
varying vec2 vUv;
varying vec2 vP;
void main() {
  vUv = uv;
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export class DrawIndicator {
  constructor(scene, S) {
    const P = S.palette;
    this.group = new THREE.Group();
    this.group.layers.set(1);
    scene.add(this.group);
    const common = { transparent: true, depthWrite: false, vertexShader: passVert };

    this.ringMat = new THREE.ShaderMaterial({
      ...common,
      uniforms: {
        progress: { value: 0 },
        pulse: { value: 0 },
        fillColor: { value: new THREE.Color(P.playerFx) },
        trackColor: { value: new THREE.Color('#ffffff') },
      },
      fragmentShader: ringFrag,
    });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.78, 0.95, 72, 1), this.ringMat);
    this.ring.rotation.order = 'YXZ';
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.renderOrder = 10;

    this.lineMat = new THREE.ShaderMaterial({
      ...common,
      uniforms: {
        len: { value: 1 },
        time: { value: 0 },
        opacity: { value: 0 },
        color: { value: new THREE.Color('#ffffff') },
      },
      fragmentShader: lineFrag,
    });
    const lg = new THREE.PlaneGeometry(1, 1);
    lg.rotateX(-Math.PI / 2);
    lg.translate(0, 0, 0.5);
    this.line = new THREE.Mesh(lg, this.lineMat);
    this.line.renderOrder = 10;

    this.reticleMat = new THREE.MeshBasicMaterial({ color: P.playerFx, transparent: true, depthWrite: false, fog: false });
    this.reticle = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.46, 40), this.reticleMat);
    this.reticle.rotation.x = -Math.PI / 2;
    this.reticle.renderOrder = 10;

    for (const m of [this.ring, this.line, this.reticle]) {
      m.layers.set(1);
      this.group.add(m);
    }
    this.accent = new THREE.Color(P.playerFx);
    this.white = new THREE.Color('#ffffff');
    this.vis = 0;
  }

  update(dt, t, pos, yaw, dir, draw, range, active) {
    this.vis += ((active ? 1 : 0) - this.vis) * Math.min(1, dt * 14);
    this.group.visible = this.vis > 0.01;
    if (!this.group.visible) return;
    const full = draw >= 1;
    const pulse = full ? 0.5 + 0.5 * Math.sin(t * 14) : 0;

    this.ring.position.set(pos.x, 0.16, pos.z);
    this.ring.rotation.y = yaw;
    this.ring.scale.setScalar(0.9 + this.vis * 0.1 + pulse * 0.05);
    this.ringMat.uniforms.progress.value = draw;
    this.ringMat.uniforms.pulse.value = pulse;

    const start = 1.0;
    const len = Math.max(0.01, range - start);
    this.line.position.set(pos.x + dir.x * start, 0.17, pos.z + dir.z * start);
    this.line.rotation.y = Math.atan2(dir.x, dir.z);
    this.line.scale.set(0.16 + draw * 0.1, 1, len);
    this.lineMat.uniforms.len.value = len;
    this.lineMat.uniforms.time.value = t;
    this.lineMat.uniforms.opacity.value = (0.35 + draw * 0.6) * this.vis;
    this.lineMat.uniforms.color.value.copy(this.white).lerp(this.accent, full ? 1 : draw * 0.4);

    this.reticle.position.set(pos.x + dir.x * range, 0.18, pos.z + dir.z * range);
    this.reticle.scale.setScalar(0.7 + draw * 0.5 + pulse * 0.15);
    this.reticleMat.opacity = (0.3 + draw * 0.7) * this.vis;
    this.reticleMat.color.copy(this.white).lerp(this.accent, draw);
  }
}

// ---------------------------------------------------------------------------
// Arrows
// ---------------------------------------------------------------------------
export const ARROW = {
  gravity: 9.8,
  vy: 1.6,
  height: 1.0,
  speed(power) {
    return 13 + Math.pow(power, 0.85) * 29;
  },
  range(power) {
    const v = ARROW.speed(power);
    const g = ARROW.gravity;
    const t = (ARROW.vy + Math.sqrt(ARROW.vy * ARROW.vy + 2 * g * ARROW.height)) / g;
    return v * t;
  },
  damage(power) {
    if (power >= 1) return 3;
    if (power >= 0.5) return 2;
    return 1;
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

  fire(origin, dir, power) {
    const mesh = this.pool.pop() || makeArrowMesh(this.S, this.M);
    mesh.scale.setScalar(1);
    mesh.visible = true;
    this.scene.add(mesh);
    const speed = ARROW.speed(power);
    const a = {
      mesh,
      pos: origin.clone(),
      vel: new THREE.Vector3(dir.x * speed, ARROW.vy, dir.z * speed),
      power,
      dmg: ARROW.damage(power),
      pierce: power >= 1,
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
      a.vel.y -= ARROW.gravity * dt;
      a.pos.addScaledVector(a.vel, dt);
      a.mesh.position.copy(a.pos);
      a.mesh.lookAt(this.tmp.copy(a.pos).add(a.vel));
      const p1 = tipOf(a, _p1);
      if (a.pierce && Math.random() < 0.9) fx.burst(a.pos, P.playerFx, 1, { speed: 0.3, up: 0.2, size: 0.07, life: 0.35, gravity: 0 });

      // Collect every enemy the segment crosses, nearest first (matters for piercing).
      const hits = [];
      for (const e of enemies) {
        if (e.dead || e.dying >= 0 || a.hit.has(e)) continue;
        const hb = e.hurtbox();
        const t = segCircle(p0, p1, e.pos.x, e.pos.z, hb.r + ARROW_R);
        if (t < 0) continue;
        const y = p0.y + (p1.y - p0.y) * t;
        if (y < hb.y0 - ARROW_R || y > hb.y1 + ARROW_R) continue;
        hits.push([t, e]);
      }
      hits.sort((x, y) => x[0] - y[0]);
      let gone = false;
      for (const [, e] of hits) {
        a.hit.add(e);
        onHit(e, a);
        if (!a.pierce) {
          fx.burst(a.pos, P.arrow, 5, { speed: 2.5, up: 2, size: 0.06, life: 0.4 });
          this.remove(i);
          gone = true;
          break;
        }
      }
      if (gone) continue;

      for (const c of colliders) {
        const t = segCircle(p0, p1, c.x, c.z, c.r);
        if (t >= 0 && p0.y + (p1.y - p0.y) * t < c.h) {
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
  return out.copy(a.pos).addScaledVector(_d, 0.55);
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
// ---------------------------------------------------------------------------
const barBgGeo = new THREE.PlaneGeometry(1, 1);
const barFillGeo = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);

export class HpBar {
  constructor(parentScene, { width = 1, height = 0.1, color = '#7be36b', back = '#0b0d12', lagColor = '#f3e6d4', sub = null } = {}) {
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
    this.frac = 1;
    this.lagFrac = 1;
    this.layers = this.group.layers;
    this.group.layers.set(1);
    parentScene.add(this.group);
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
  }

  dispose(scene) {
    scene.remove(this.group);
    this.group.traverse((o) => o.material && o.material.dispose());
  }
}
