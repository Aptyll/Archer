import * as THREE from 'three';
import { segFor } from './styles.js';
import { createSlime } from './slime.js';

// Named guardians: hand-made mini-bosses that anchor the guardian waves.
// Same enemy shape as enemies.js, plus { guardian: { name, title } } and weakNow().
// ctx: { player, fx, P, slamAt(p, radius, damage, by), spawnAdd(typeId, x, z), playR }

export const GUARDIAN_TYPES = {
  gloop: { r: 1.55, hp: 40, speed: 0, color: 'slime', score: 400, kbResist: 25, contact: 20, label: 'Mother Gloop' },
};

export const GLOOP = {
  rest: 0.55, // on the ground between leaps
  wind: 0.5, // squash before a leap
  air: 0.9,
  height: 2.6,
  reach: 7, // furthest leap
  lead: 0.35, // seconds of archer movement she aims ahead
  slamR: 2.5,
  slamDamage: 25,
  recover: 0.9, // flattened after landing: arrows deal double
  brood: [0.7, 0.4, 0.15], // health fractions that release slimes
};

const SCALE = GUARDIAN_TYPES.gloop.r / 0.95; // the big slime mesh is built at r 0.95

function makeGloop(S, M) {
  const P = S.palette;
  const seg = segFor(S);
  const type = { ...GUARDIAN_TYPES.gloop };
  const s = createSlime(S, M, 'big');
  s.mat.color.set(P.slime);
  const group = new THREE.Group();
  const inner = s.group;
  inner.scale.setScalar(SCALE);
  group.add(inner);

  // A leafy crown so she reads as the mother at a glance.
  const crownMat = S.material(P.leaf);
  crownMat.emissive = new THREE.Color(0xffffff);
  crownMat.emissiveIntensity = 0;
  const crown = new THREE.Group();
  crown.position.y = 0.95 * 1.38;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.32, seg(5)), crownMat);
    leaf.position.set(Math.cos(a) * 0.22, 0.1, Math.sin(a) * 0.22);
    leaf.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
    crown.add(leaf);
  }
  const bloom = new THREE.Mesh(new THREE.SphereGeometry(0.1, seg(8), seg(6)), M(P.flowers[1]));
  bloom.position.y = 0.16;
  crown.add(bloom);
  crown.traverse((o) => o.isMesh && (o.castShadow = true));
  s.body.add(crown);

  // Landing telegraph in world space (danger color only), so it stays put while she flies.
  const ringMat = new THREE.MeshBasicMaterial({ color: P.danger, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const fill = new THREE.Mesh(new THREE.CircleGeometry(GLOOP.slamR, 48), ringMat);
  const edgeMat = ringMat.clone();
  const edge = new THREE.Mesh(new THREE.RingGeometry(GLOOP.slamR - 0.14, GLOOP.slamR, 56), edgeMat);
  const tele = new THREE.Group();
  for (const m of [fill, edge]) {
    m.rotation.x = -Math.PI / 2;
    m.layers.set(1);
    m.renderOrder = 4;
    tele.add(m);
  }
  tele.position.y = 0.05;
  tele.visible = false;

  const e = {
    group, body: s.body, mats: [s.mat, crownMat], type, typeId: 'gloop', r: type.r, hp: type.hp,
    pos: group.position, kb: new THREE.Vector3(), flash: 0, spawn: 0, dead: false, yaw: 0,
    state: 'rest', t: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), broodLeft: [...GLOOP.brood],
    guardian: { name: 'Mother Gloop', title: 'Guardian of the glade' },
  };
  e.weakNow = () => e.state === 'recover';
  e.barHeight = () => s.body.position.y * SCALE + type.r * 1.5 + 0.4;
  e.canHurt = () => e.state !== 'air' && e.spawn >= 1;
  e.hurtbox = () => ({ r: type.r * 0.92, y0: s.body.position.y * SCALE, y1: s.body.position.y * SCALE + type.r * 1.3 });

  let added = false;
  e.update = (dt, ctx) => {
    if (!added) {
      // The telegraph lives in the scene, not the moving group.
      group.parent?.add(tele);
      added = true;
    }
    e.spawn = Math.min(1, e.spawn + dt * 1.2);
    e.t += dt;
    const pl = ctx.player.pos;
    let y = 0;
    let sy = 1;

    if (e.state === 'rest') {
      sy = 1 + Math.sin(e.t * 6) * 0.03;
      if (e.spawn >= 1 && e.t >= GLOOP.rest) {
        e.state = 'wind';
        e.t = 0;
        // Lock the landing spot: where the archer is heading, within reach.
        e.from.copy(e.pos);
        e.to.set(pl.x + ctx.player.vel.x * GLOOP.lead, 0, pl.z + ctx.player.vel.z * GLOOP.lead);
        const d = e.to.clone().sub(e.from);
        if (d.length() > GLOOP.reach) e.to.copy(e.from).addScaledVector(d.normalize(), GLOOP.reach);
        const lim = ctx.playR - type.r;
        if (Math.hypot(e.to.x, e.to.z) > lim) e.to.multiplyScalar(lim / Math.hypot(e.to.x, e.to.z));
        tele.position.set(e.to.x, 0.05, e.to.z);
        tele.visible = true;
      }
    } else if (e.state === 'wind') {
      const k = Math.min(1, e.t / GLOOP.wind);
      sy = 1 - 0.32 * Math.sin(k * Math.PI * 0.5);
      if (e.t >= GLOOP.wind) {
        e.state = 'air';
        e.t = 0;
        ctx.fx.burst(new THREE.Vector3(e.pos.x, 0.1, e.pos.z), ctx.P.dust, 14, { speed: 3, up: 2, size: 0.16, life: 0.5 });
      }
    } else if (e.state === 'air') {
      const k = Math.min(1, e.t / GLOOP.air);
      e.pos.lerpVectors(e.from, e.to, k);
      y = Math.sin(k * Math.PI) * GLOOP.height;
      sy = 1 + 0.18 * Math.sin(k * Math.PI);
      if (e.t >= GLOOP.air) {
        e.state = 'recover';
        e.t = 0;
        tele.visible = false;
        ctx.slamAt(new THREE.Vector3(e.pos.x, 0.1, e.pos.z), GLOOP.slamR, GLOOP.slamDamage, 'Mother Gloop');
      }
    } else if (e.state === 'recover') {
      const k = Math.min(1, e.t / GLOOP.recover);
      sy = 0.62 + 0.38 * (1 - Math.pow(1 - k, 3)) + Math.sin(k * Math.PI * 4) * 0.04 * (1 - k);
      if (e.t >= GLOOP.recover) {
        e.state = 'rest';
        e.t = 0;
      }
    }
    if (e.state !== 'air') {
      e.pos.addScaledVector(e.kb, dt);
    }
    e.kb.multiplyScalar(Math.pow(0.002, dt));

    // Telegraph fills as the leap nears its end.
    if (tele.visible) {
      const k = e.state === 'wind' ? (e.t / GLOOP.wind) * 0.3 : 0.3 + (e.t / GLOOP.air) * 0.7;
      ringMat.opacity = 0.08 + k * 0.28;
      edgeMat.opacity = 0.45 + k * 0.55;
      fill.scale.setScalar(0.15 + k * 0.85);
    }

    // Brood: slimes burst out as she loses health.
    while (e.broodLeft.length && e.hp / type.hp <= e.broodLeft[0] && e.hp > 0) {
      e.broodLeft.shift();
      for (let i = 0; i < 4; i++) {
        const a = Math.random() * Math.PI * 2;
        const x = e.pos.x + Math.cos(a) * (type.r + 0.6);
        const z = e.pos.z + Math.sin(a) * (type.r + 0.6);
        ctx.spawnAdd(i === 0 ? 'purple' : 'small', x, z);
      }
      ctx.fx.burst(new THREE.Vector3(e.pos.x, 1, e.pos.z), ctx.P.slime, 22, { speed: 5, up: 4, size: 0.2, life: 0.7 });
    }

    const want = Math.atan2(pl.x - e.pos.x, pl.z - e.pos.z);
    if (e.state !== 'air') e.yaw += Math.atan2(Math.sin(want - e.yaw), Math.cos(want - e.yaw)) * Math.min(1, dt * 3);
    inner.rotation.y = e.yaw;
    e.group.rotation.y = 0;
    const pop = 1 - Math.pow(1 - e.spawn, 3);
    const sx = 1 / Math.sqrt(sy);
    s.body.scale.set(sx * pop, sy * pop, sx * pop);
    s.body.position.y = y / SCALE;
    e.flash = Math.max(0, e.flash - dt * 6);
    // Flattened: a pale pulse marks the double-damage window.
    const weakGlow = e.state === 'recover' ? 0.25 + Math.sin(e.t * 18) * 0.1 : 0;
    s.mat.emissiveIntensity = Math.max(e.flash * 0.9, weakGlow);
    crownMat.emissiveIntensity = e.flash * 0.9;
  };
  e.dispose = () => tele.parent?.remove(tele);
  return e;
}

export function createGuardian(S, M, typeId) {
  if (typeId === 'gloop') return makeGloop(S, M);
  return null;
}

// Top-of-screen guardian bar. Shows the first living guardian, hides otherwise.
export class GuardianBar {
  constructor(parent) {
    this.el = document.createElement('div');
    this.el.className = 'guardian-bar hidden';
    this.el.innerHTML = '<div class="gb-name"></div><div class="gb-title"></div><div class="gb-track"><div class="gb-lag"></div><div class="gb-fill"></div></div>';
    parent.appendChild(this.el);
    this.name = this.el.querySelector('.gb-name');
    this.title = this.el.querySelector('.gb-title');
    this.fill = this.el.querySelector('.gb-fill');
    this.lagEl = this.el.querySelector('.gb-lag');
    this.cur = null;
    this.lag = 1;
  }
  update(dt, enemies) {
    const g = enemies.find((e) => e.guardian && !e.dead && !(e.dying >= 0));
    if (g !== this.cur) {
      this.cur = g || null;
      this.el.classList.toggle('hidden', !g);
      if (g) {
        this.name.textContent = g.guardian.name;
        this.title.textContent = g.guardian.title;
        this.lag = 1;
      }
    }
    if (!g) return;
    const k = Math.max(0, g.hp) / g.type.hp;
    this.lag = Math.max(k, this.lag - dt * 0.5);
    this.fill.style.width = `${k * 100}%`;
    this.lagEl.style.width = `${this.lag * 100}%`;
  }
}
