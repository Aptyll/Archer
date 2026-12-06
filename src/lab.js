import * as THREE from 'three';

// Core-fun lab: experiments that can be switched on and off while playing, so a
// change can be felt against the current build. Open the panel with L, or pass
// ?lab=nock,lunge,packs,skewer,bodies,bank,steady,focus (or ?lab=all).
export const LAB_DEFS = [
  ['nock', 'Nock beat, weak snap shots', '0.3 s re-nock after each arrow. Shots under half draw: short range, no push'],
  ['lunge', 'Slime lunge', 'Close slimes crouch, glow, then leap 4 m. A hit cancels the lunge'],
  ['packs', 'Pack spawns', 'Enemies arrive in packs from one side instead of trickling in'],
  ['skewer', 'Skewer callouts', 'One arrow, several kills: callout, bonus renown, bigger hit stop'],
  ['bodies', 'Bodies fly', 'A slime killed by a full or perfect arrow is launched and bumps what it hits, once each'],
  ['bank', 'Bounce preview', 'At full draw the aim line shows the ricochet off rocks and logs'],
  ['steady', 'No aim sway', 'A held full draw stays steady (it still loses the perfect bonus)'],
  ['focus', 'Focus holds between waves', 'The streak timer pauses while no enemies are alive'],
];

export const LAB = {};
for (const [k] of LAB_DEFS) LAB[k] = false;

export const LAB_TUNE = {
  nockTime: 0.3,
  snapRange: 6,
  snapRangeMax: 9,
  lungeRange: 3.6,
  lungeTell: 0.35,
  lungeLock: 0.2,
  lungeDist: 4,
  lungeTime: 0.28,
  lungeRecover: 0.5,
  lungeCd: 2.4,
  bodySpeed: 13,
  bodySpeedPerfect: 19,
  bodyLife: 0.6,
  bodyChain: 0.75, // speed kept by a body knocked loose by another body
};

export function initLab(params, defaultsOn) {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem('archer-lab') || 'null');
  } catch {}
  const q = params.get('lab');
  for (const [k] of LAB_DEFS) {
    if (q !== null) LAB[k] = q === 'all' || q.split(',').includes(k);
    else if (saved && k in saved) LAB[k] = !!saved[k];
    else LAB[k] = !!defaultsOn;
  }
}

let panel = null;
export function toggleLabPanel(force) {
  if (!panel) {
    panel = document.createElement('div');
    panel.id = 'lab';
    panel.innerHTML = `<div class="lab-h">Core-fun lab <kbd>L</kbd></div>` +
      LAB_DEFS.map(([k, name, desc]) => `<label><input type="checkbox" data-k="${k}"><span><b>${name}</b><small>${desc}</small></span></label>`).join('') +
      `<div class="lab-row"><button data-all="1">All on</button><button data-all="0">All off (current game)</button></div>`;
    document.body.appendChild(panel);
    const sync = () => {
      panel.querySelectorAll('input').forEach((i) => (i.checked = LAB[i.dataset.k]));
      try {
        localStorage.setItem('archer-lab', JSON.stringify(LAB));
      } catch {}
    };
    panel.addEventListener('change', (e) => {
      if (e.target.dataset.k) LAB[e.target.dataset.k] = e.target.checked;
      sync();
    });
    panel.addEventListener('click', (e) => {
      if (e.target.dataset.all !== undefined) {
        for (const [k] of LAB_DEFS) LAB[k] = e.target.dataset.all === '1';
        sync();
      }
      e.target.blur?.();
    });
    panel.addEventListener('pointerdown', (e) => e.stopPropagation());
    sync();
    panel.classList.add('hidden');
  }
  panel.classList.toggle('hidden', force === undefined ? undefined : !force);
}

// ---------------------------------------------------------------------------
// Slime lunge: tell (crouch + danger glow + ground streak), leap, recovery.
// Returns true while the lunge owns the slime this frame.
// ---------------------------------------------------------------------------
const UP = new THREE.Vector3(0, 1, 0);
const WHITE = new THREE.Color(0xffffff);
let streakGeo = null;

export function lungeStep(s, dt, ctx) {
  const T = LAB_TUNE;
  const pl = ctx.player.pos;
  if (s.lungeCd === undefined) s.lungeCd = 0.6 + Math.random() * 1.6;
  s.lungeCd -= dt;
  let L = s.lunge;
  if (!L) {
    const dx = pl.x - s.pos.x;
    const dz = pl.z - s.pos.z;
    const d = Math.hypot(dx, dz);
    const cyc = s.t % 1;
    const grounded = cyc < 0.2 || cyc >= 0.85;
    if (!(s.spawn >= 1 && d < T.lungeRange && d > 0.2 && s.lungeCd <= 0 && grounded && ctx.lungers.n < ctx.lungers.max)) return false;
    L = s.lunge = { phase: 0, t: 0, dir: new THREE.Vector3(dx / d, 0, dz / d), hp: s.hp };
    ctx.lungers.n++;
    if (!s.streak) {
      if (!streakGeo) {
        streakGeo = new THREE.PlaneGeometry(1, 1);
        streakGeo.rotateX(-Math.PI / 2);
        streakGeo.translate(0, 0, 0.5);
      }
      s.streak = new THREE.Mesh(streakGeo, new THREE.MeshBasicMaterial({ color: ctx.P.danger, transparent: true, opacity: 0, depthWrite: false, fog: false }));
      s.streak.layers.set(1);
      s.streak.renderOrder = 4;
      s.streak.position.y = 0.05;
      s.group.add(s.streak);
    }
  }
  L.t += dt;
  // A hit during the tell knocks the slime out of its lunge.
  if (L.phase === 0 && s.hp < L.hp) {
    endLunge(s, 1.2);
    return false;
  }
  let y = 0;
  let sy = 1;
  let glow = 0;
  if (L.phase === 0) {
    const k = Math.min(1, L.t / T.lungeTell);
    if (L.t < T.lungeLock) {
      const dx = pl.x - s.pos.x;
      const dz = pl.z - s.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      L.dir.set(dx / d, 0, dz / d);
    }
    sy = 1 - 0.42 * k;
    glow = 0.25 + k * 1.1;
    s.streak.visible = true;
    s.streak.scale.set(s.r * 1.3, 1, T.lungeDist * (0.25 + 0.75 * k));
    s.streak.material.opacity = 0.18 + k * 0.3;
    if (k >= 1) {
      L.phase = 1;
      L.t = 0;
    }
  } else if (L.phase === 1) {
    const k = Math.min(1, L.t / T.lungeTime);
    const sp = (T.lungeDist / T.lungeTime) * dt;
    s.pos.x += L.dir.x * sp;
    s.pos.z += L.dir.z * sp;
    y = Math.sin(k * Math.PI) * 0.4;
    sy = 1.28;
    glow = 1.2 * (1 - k);
    s.streak.material.opacity = 0.4 * (1 - k);
    if (k >= 1) {
      L.phase = 2;
      L.t = 0;
      s.streak.visible = false;
      ctx.fx.burst(new THREE.Vector3(s.pos.x, 0.05, s.pos.z), ctx.P.dust, 6, { speed: 2.2, up: 1, size: 0.11, life: 0.4 });
    }
  } else {
    const k = Math.min(1, L.t / T.lungeRecover);
    sy = 1 - 0.35 * Math.sin(k * Math.PI) * (1 - k * 0.5);
    if (k >= 1) {
      endLunge(s, T.lungeCd + Math.random());
      return false;
    }
  }
  s.pos.addScaledVector(s.kb, dt);
  s.kb.multiplyScalar(Math.pow(0.002, dt));
  const sx = 1 / Math.sqrt(sy);
  s.body.scale.set(sx, sy, sx);
  s.body.position.y = y;
  s.yaw = Math.atan2(L.dir.x, L.dir.z);
  s.group.rotation.y = s.yaw;
  s.flash = Math.max(0, s.flash - dt * 6);
  if (s.flash > 0.05) {
    s.mat.emissive.copy(WHITE);
    s.mat.emissiveIntensity = s.flash * 0.9;
  } else {
    s.mat.emissive.set(ctx.P.danger);
    s.mat.emissiveIntensity = glow;
  }
  return true;
}

function endLunge(s, cd) {
  s.lunge = null;
  s.lungeCd = cd;
  s.t = 0;
  s.prevCyc = 1;
  s.mat.emissive.copy(WHITE);
  s.mat.emissiveIntensity = 0;
  if (s.streak) s.streak.visible = false;
}

// ---------------------------------------------------------------------------
// Pack spawns: a group from one side, then a breath, then another side.
// ---------------------------------------------------------------------------
let lastPackAngle = Math.random() * Math.PI * 2;
export function packPlan(count, playR) {
  // Each pack arrives at least a quarter turn away from the previous one.
  const a0 = lastPackAngle + Math.PI * (0.5 + Math.random());
  lastPackAngle = a0;
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = a0 + (i - (count - 1) / 2) * 0.15;
    const r = playR - 0.5 - (i % 2) * 1.0;
    out.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Skewer callouts
// ---------------------------------------------------------------------------
export const SKEWER_NAMES = ['', '', 'Double', 'Triple', 'Skewer x4', 'Skewer x5', 'Skewer x6', 'Skewer x7', 'Skewer x8'];
export const skewerName = (n) => SKEWER_NAMES[Math.min(n, SKEWER_NAMES.length - 1)].replace(/x\d+/, 'x' + n);
export const skewerBonus = (n) => 15 * (n - 1) * n;

// ---------------------------------------------------------------------------
// Bodies fly: a slime killed by a strong arrow is launched along the shot. The
// flying body bumps each thing it touches once, and splats against cover.
// ---------------------------------------------------------------------------
export function launchBody(e, dx, dz, speed, arrow) {
  const l = Math.hypot(dx, dz) || 1;
  e.fly = { vx: (dx / l) * speed, vz: (dz / l) * speed, t: 0, hit: new Set(), arrow, spin: (Math.random() - 0.5) * 18 };
}

// Advances a flying body. Returns 'pop' when it should burst, 'splat' when it hit cover.
export function flyStep(e, dt, enemies, collide, onBump) {
  const f = e.fly;
  f.t += dt;
  e.pos.x += f.vx * dt;
  e.pos.z += f.vz * dt;
  const drag = Math.pow(0.08, dt);
  f.vx *= drag;
  f.vz *= drag;
  const k = f.t / LAB_TUNE.bodyLife;
  e.body.position.y = Math.abs(Math.sin(f.t * 10)) * 0.7 * Math.max(0, 1 - k);
  e.group.rotation.z += f.spin * dt;
  e.group.scale.setScalar(1 + 0.15 * Math.sin(Math.min(1, k) * Math.PI));
  for (const m of e.mats) m.emissiveIntensity = 0.6;
  const speed = Math.hypot(f.vx, f.vz);
  for (const b of enemies) {
    if (b === e || b.dead || b.dying >= 0 || f.hit.has(b)) continue;
    const d = Math.hypot(b.pos.x - e.pos.x, b.pos.z - e.pos.z);
    if (d < e.r + b.hurtbox().r) {
      f.hit.add(b);
      onBump(b, f, speed);
      f.vx *= 0.7;
      f.vz *= 0.7;
    }
  }
  if (collide(e.pos, e.r * 0.8) && speed > 4) return 'splat';
  return f.t >= LAB_TUNE.bodyLife || speed < 2 ? 'pop' : null;
}

// ---------------------------------------------------------------------------
// Bounce preview: where a full or perfect arrow will go after its ricochet.
// ---------------------------------------------------------------------------
export class BankPreview {
  constructor(scene, color) {
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, 0.5);
    this.mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, fog: false });
    this.line = new THREE.Mesh(g, this.mat);
    this.line.layers.set(1);
    this.line.renderOrder = 10;
    this.dot = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.26, 24), this.mat);
    this.dot.rotation.x = -Math.PI / 2;
    this.dot.layers.set(1);
    this.dot.renderOrder = 10;
    scene.add(this.line, this.dot);
    this.vis = 0;
  }

  // origin and dir are the arrow's start and heading; reach is how far its tip travels.
  update(dt, on, origin, dir, reach, colliders) {
    let hit = null;
    if (on) {
      let best = 1e9;
      for (const c of colliders) {
        const fx = origin.x - c.x;
        const fz = origin.z - c.z;
        const b = fx * dir.x + fz * dir.z;
        const cc = fx * fx + fz * fz - c.r * c.r;
        const disc = b * b - cc;
        if (cc <= 0 || disc < 0) continue;
        const t = -b - Math.sqrt(disc);
        if (t > 0 && t < reach && t < best) {
          best = t;
          hit = { c, t };
        }
      }
    }
    this.vis += ((hit ? 1 : 0) - this.vis) * Math.min(1, dt * 18);
    this.line.visible = this.dot.visible = this.vis > 0.02;
    if (!hit) return -1;
    const px = origin.x + dir.x * hit.t;
    const pz = origin.z + dir.z * hit.t;
    let nx = px - hit.c.x;
    let nz = pz - hit.c.z;
    const nl = Math.hypot(nx, nz) || 1;
    nx /= nl;
    nz /= nl;
    const dot = dir.x * nx + dir.z * nz;
    const rx = dir.x - 2 * dot * nx;
    const rz = dir.z - 2 * dot * nz;
    // A bank shot gets some reach back: it flies at least 60% of its range after the bounce.
    const after = reach - Math.min(hit.t, reach * 0.4);
    this.line.position.set(px, 0.17, pz);
    this.line.rotation.y = Math.atan2(rx, rz);
    this.line.scale.set(0.14, 1, Math.min(after, 12));
    this.dot.position.set(px, 0.18, pz);
    this.mat.opacity = 0.75 * this.vis;
    return hit.t;
  }
}
