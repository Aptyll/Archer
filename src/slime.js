import * as THREE from 'three';
import { segFor } from './styles.js';

export const SLIME_TYPES = {
  small: { r: 0.5, hp: 1, speed: 3.6, hop: 0.6, height: 0.8, color: 'slime', score: 10 },
  purple: { r: 0.62, hp: 2, speed: 3.0, hop: 0.72, height: 1.0, color: 'slime2', score: 25 },
  big: { r: 0.95, hp: 5, speed: 2.1, hop: 1.0, height: 0.9, color: 'slimeBig', score: 60 },
};

const geoCache = new Map();

function slimeGeo(S, r) {
  const key = S.id + r;
  if (!geoCache.has(key)) {
    const seg = segFor(S);
    const g = new THREE.SphereGeometry(r, seg(22), seg(16));
    // Flatten the underside a bit so it sits like a blob of jelly.
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y < 0) p.setY(i, y * 0.55);
    }
    g.computeVertexNormals();
    g.translate(0, r * 0.55, 0);
    geoCache.set(key, g);
  }
  return geoCache.get(key);
}

export function createSlime(S, M, typeId) {
  const type = SLIME_TYPES[typeId];
  const P = S.palette;
  const seg = segFor(S);
  const r = type.r;

  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const mat = S.material(P[type.color]);
  mat.emissive = new THREE.Color(0xffffff);
  mat.emissiveIntensity = 0;
  const blob = new THREE.Mesh(slimeGeo(S, r), mat);
  blob.castShadow = true;
  blob.receiveShadow = true;
  body.add(blob);

  const eyeGeo = new THREE.SphereGeometry(r * 0.17, seg(10), seg(8));
  const eyeMat = M(P.eye);
  const shineGeo = new THREE.SphereGeometry(r * 0.045, 6, 4);
  const shineMat = M('#ffffff');
  for (const sx of [-1, 1]) {
    const e = new THREE.Mesh(eyeGeo, eyeMat);
    e.position.set(sx * r * 0.34, r * 1.0, r * 0.78);
    e.scale.set(1, 1.35, 0.6);
    const s = new THREE.Mesh(shineGeo, shineMat);
    s.position.set(sx * r * 0.34 + r * 0.05, r * 1.08, r * 0.9);
    body.add(e, s);
  }
  // A soft highlight blob on top makes it read as glossy jelly.
  const hl = new THREE.Mesh(new THREE.SphereGeometry(r * 0.2, seg(10), seg(8)), shineMat);
  hl.position.set(-r * 0.35, r * 1.3, r * 0.25);
  hl.scale.set(1, 0.45, 0.7);
  body.add(hl);

  return {
    group,
    body,
    mat,
    type,
    typeId,
    r,
    hp: type.hp,
    pos: group.position,
    dir: new THREE.Vector3(0, 0, 1),
    kb: new THREE.Vector3(),
    t: Math.random(),
    prevCyc: 1,
    flash: 0,
    spawn: 0,
    yaw: 0,
    dead: false,
    landed: false,
  };
}

const easeOutBack = (x) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

// Returns true on the frame the slime lands (for dust puffs).
export function updateSlime(s, dt, target) {
  s.spawn = Math.min(1, s.spawn + dt * 2.2);
  const T = s.type;
  s.t += dt / T.hop;
  const cyc = s.t % 1;
  let landed = false;
  if (cyc < s.prevCyc) {
    s.dir.set(target.x - s.pos.x, 0, target.z - s.pos.z);
    if (s.dir.lengthSq() < 1e-6) s.dir.set(0, 0, 1);
    s.dir.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - 0.5) * 0.6);
  }
  if (s.prevCyc < 0.85 && cyc >= 0.85) landed = true;
  s.prevCyc = cyc;

  let y = 0;
  let sy = 1;
  if (cyc < 0.2) {
    sy = 1 - 0.28 * Math.sin((cyc / 0.2) * Math.PI * 0.5);
  } else if (cyc < 0.85) {
    const k = (cyc - 0.2) / 0.65;
    y = Math.sin(k * Math.PI) * T.height;
    sy = 1 + 0.22 * Math.cos(k * Math.PI * 2) * (1 - Math.sin(k * Math.PI) * 0.5);
    const sp = (T.speed / 0.65) * dt;
    s.pos.x += s.dir.x * sp;
    s.pos.z += s.dir.z * sp;
  } else {
    sy = 1 - 0.3 * Math.sin(((cyc - 0.85) / 0.15) * Math.PI);
  }

  s.pos.addScaledVector(s.kb, dt);
  s.kb.multiplyScalar(Math.pow(0.002, dt));

  const pop = easeOutBack(s.spawn);
  const sx = 1 / Math.sqrt(sy);
  s.body.scale.set(sx * pop, sy * pop, sx * pop);
  s.body.position.y = y;

  const want = Math.atan2(s.dir.x, s.dir.z);
  let d = want - s.yaw;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  s.yaw += d * Math.min(1, dt * 10);
  s.group.rotation.y = s.yaw;

  s.flash = Math.max(0, s.flash - dt * 6);
  s.mat.emissiveIntensity = s.flash * 0.9;
  return landed;
}
