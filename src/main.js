import * as THREE from 'three';
import { STYLES, matCache } from './styles.js';
import { Post } from './post.js';
import { buildWorld, PLAY_R } from './world.js';
import { createArcher } from './archer.js';
import { createEnemy, makeThornMesh, ENEMY_TYPES } from './enemies.js';
import { Hud } from './hud.js';
import { Particles, DrawIndicator, Arrows, ARROW, HpBar, Afterimages } from './fx.js';
import { mulberry32 } from './rng.js';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const params = new URLSearchParams(location.search);
let styleId = params.get('style') || localStorage.getItem('archer-style') || 'toon';
if (params.get('hud') === '0') document.body.classList.add('nohud');
if (!STYLES[styleId]) styleId = 'toon';
const S = STYLES[styleId];
const P = S.palette;
const SHOT = params.get('shot');
const ZOOM = parseFloat(params.get('zoom') || '1');
if (SHOT) document.body.classList.add('shot');

// Movement feel values come from the movement-feel spec. All are starting points:
// press the backquote key (`) in game to open the tuning panel.
const TUNE = {
  topSpeed: 6,
  accelK: 25,
  decelK: 30,
  reverseK: 40,
  turnMoveK: 18,
  turnAimK: 30,
  drawSlow: 0.55,
  drawSlowFull: 0.4,
  drawSlowIn: 0.15,
  releaseRecover: 0.2,
  releaseNudge: 0.4,
  drawTime: 0.85,
  minDraw: 0.12,
  dashDist: 4,
  dashTime: 0.14,
  dashIframes: 0.12,
  dashCooldown: 0.8,
  dashBuffer: 0.15,
  camFollowK: 8,
  camLook: 0.15,
  camLookFull: 0.25,
  camLookMax: 3,
  camWidenFull: 0.04,
  maxHp: 100,
  invuln: 0.9,
  playerR: 0.42,
};

// ---------------------------------------------------------------------------
// Renderer, scene, camera
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
const DPR = Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(DPR);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = S.exposure;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(S.background);
if (S.fog) scene.fog = new THREE.Fog(S.fog[0], S.fog[1], S.fog[2]);

scene.add(new THREE.HemisphereLight(...S.hemi));
const sun = new THREE.DirectionalLight(S.sun[0], S.sun[1]);
sun.position.set(...S.sunDir).normalize().multiplyScalar(45);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
const sc = sun.shadow.camera;
sc.left = sc.bottom = -34;
sc.right = sc.top = 34;
sc.near = 1;
sc.far = 120;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
sun.shadow.radius = S.shadowRadius;
scene.add(sun, sun.target);

const VIEW = 9.5 / ZOOM;
let viewMul = 1;
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
const PITCH = THREE.MathUtils.degToRad(55);
const YAW = THREE.MathUtils.degToRad(45);
const camOffset = new THREE.Vector3(Math.sin(YAW) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(YAW) * Math.cos(PITCH)).multiplyScalar(60);
const camFwd = new THREE.Vector3(-Math.sin(YAW), 0, -Math.cos(YAW));
const camRight = new THREE.Vector3().crossVectors(camFwd, new THREE.Vector3(0, 1, 0)).normalize();
const camTarget = new THREE.Vector3();

const post = new Post(renderer, S);

function resize() {
  const w = innerWidth;
  const h = innerHeight;
  const aspect = w / h;
  // Keep the arena framed on portrait screens too.
  const v = (aspect < 1 ? VIEW / aspect : VIEW) * viewMul;
  camera.left = -v * aspect;
  camera.right = v * aspect;
  camera.top = v;
  camera.bottom = -v;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  post.setSize(w, h, DPR);
}
addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------------------
// World and actors
// ---------------------------------------------------------------------------
const M = matCache(S);
const world = buildWorld(scene, S, M, mulberry32(1337));
const fx = new Particles(scene, S);
const indicator = new DrawIndicator(scene, S);
const arrows = new Arrows(scene, S, M);

const archer = createArcher(S, M);
scene.add(archer.root);
const ghosts = new Afterimages(scene, archer.root, P.playerFx);

const player = {
  pos: archer.root.position,
  vel: new THREE.Vector3(),
  yaw: 0,
  hp: TUNE.maxHp,
  drawing: false,
  draw: 0,
  fullFlash: false,
  invuln: 0,
  stepT: 0,
  dashT: 0,
  dashCd: 0,
  dashDir: new THREE.Vector3(),
  dashAge: 0,
  dashEase: 0,
  releaseQueued: false,
  recoverT: 1,
  drawAge: 0,
  speedMul: 1,
  ghostT: 0,
  bar: new HpBar(scene, { width: 1.3, height: 0.15, color: '#7be36b', sub: '#7fd3ff' }),
};

const enemies = [];
const thorns = [];
const thornPool = [];
const state = {
  score: 0,
  wave: 0,
  waveTotal: 0,
  phase: 'intermission',
  phaseT: 2.2,
  toSpawn: 0,
  spawnT: 0,
  over: false,
  time: 0,
  hitStop: 0,
  shake: 0,
};

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
const keys = new Set();
const mouse = new THREE.Vector2(0, -0.3);
let mouseDown = false;
let dashBufferT = 0;
const lastPress = {};
let pressCounter = 0;
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (!keys.has(k)) lastPress[k] = ++pressCounter;
  keys.add(k);
  if (k === ' ' || k === 'shift') {
    if (!e.repeat) dashBufferT = TUNE.dashBuffer;
    e.preventDefault();
  }
  if (k === '`') toggleGui();
  if (k === 'r' && state.over) restart();
  if (['1', '2', '3'].includes(k)) setStyle(['lowpoly', 'toon', 'pastel'][+k - 1]);
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => {
  keys.clear();
  mouseDown = false;
});
addEventListener('pointermove', (e) => {
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
});
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.button === 0) mouseDown = true;
});
addEventListener('pointerup', (e) => {
  if (e.button === 0) mouseDown = false;
});
addEventListener('contextmenu', (e) => e.preventDefault());

function setStyle(id) {
  if (id === styleId) return;
  localStorage.setItem('archer-style', id);
  const u = new URL(location.href);
  u.searchParams.set('style', id);
  location.href = u.toString();
}
document.getElementById('restart').addEventListener('click', () => restart());
function restart() {
  location.reload();
}

// ---------------------------------------------------------------------------
// Tuning panel (lil-gui), loaded on first use
// ---------------------------------------------------------------------------
let gui = null;
async function toggleGui() {
  if (gui) {
    gui._hidden ? gui.show() : gui.hide();
    return;
  }
  const { default: GUI } = await import('lil-gui');
  gui = new GUI({ title: 'Tuning (` to hide)' });
  const f = (name, keysList) => {
    const folder = gui.addFolder(name);
    for (const [k, min, max, step] of keysList) folder.add(TUNE, k, min, max, step);
    return folder;
  };
  f('Locomotion', [['topSpeed', 2, 12, 0.1], ['accelK', 1, 60, 1], ['decelK', 1, 60, 1], ['reverseK', 1, 80, 1], ['turnMoveK', 1, 60, 1], ['turnAimK', 1, 60, 1]]);
  f('Bow', [['drawTime', 0.2, 2, 0.05], ['drawSlow', 0.1, 1, 0.01], ['drawSlowFull', 0.1, 1, 0.01], ['drawSlowIn', 0, 0.5, 0.01], ['releaseRecover', 0, 0.6, 0.01], ['releaseNudge', 0, 2, 0.05]]);
  f('Dash', [['dashDist', 1, 8, 0.1], ['dashTime', 0.05, 0.4, 0.01], ['dashIframes', 0, 0.4, 0.01], ['dashCooldown', 0.1, 3, 0.05], ['dashBuffer', 0, 0.4, 0.01]]);
  const fol = { density: world.foliage.level };
  gui.addFolder('Foliage').add(fol, 'density', world.foliage.levels).onChange((v) => world.foliage.setDensity(v));
  f('Camera', [['camFollowK', 1, 30, 0.5], ['camLook', 0, 0.5, 0.01], ['camLookFull', 0, 0.6, 0.01], ['camLookMax', 0, 6, 0.1], ['camWidenFull', 0, 0.2, 0.005]]);
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------
const hud = new Hud(S);
const banner = (html, t) => hud.banner(html, t);
document.querySelectorAll('#styles button').forEach((b) => {
  b.classList.toggle('active', b.dataset.style === styleId);
  b.addEventListener('click', () => setStyle(b.dataset.style));
});

// ---------------------------------------------------------------------------
// Gameplay helpers
// ---------------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -ARROW.height);
const aimPoint = new THREE.Vector3();
const aimDir = new THREE.Vector3(0, 0, 1);
const tmp = new THREE.Vector3();

function collideCircle(pos, r) {
  for (const c of world.colliders) {
    const dx = pos.x - c.x;
    const dz = pos.z - c.z;
    const d = Math.hypot(dx, dz);
    const min = c.r + r;
    if (d < min && d > 1e-5) {
      pos.x = c.x + (dx / d) * min;
      pos.z = c.z + (dz / d) * min;
    }
  }
  const d = Math.hypot(pos.x, pos.z);
  if (d > PLAY_R - r) {
    pos.x *= (PLAY_R - r) / d;
    pos.z *= (PLAY_R - r) / d;
  }
}

function spawnEnemy(typeId, x, z) {
  const e = createEnemy(S, M, typeId);
  e.pos.set(x, 0, z);
  e.bar = new HpBar(scene, { width: Math.max(0.8, e.r * 1.6), height: 0.11, color: '#e9e4f0' });
  scene.add(e.group);
  enemies.push(e);
  fx.burst(tmp.set(x, 0.2, z), typeId === 'spitter' ? P.leaf : P.dust, 10 + e.r * 8, { speed: 2.5, up: 2.5, size: 0.14, life: 0.6 });
  return e;
}

function pickType(wave) {
  const r = Math.random();
  const spitters = enemies.filter((e) => e.typeId === 'spitter').length;
  if (wave >= 3 && r < 0.1 + wave * 0.012) return 'golem';
  if (wave >= 2 && spitters < Math.min(3, 1 + Math.floor(wave / 3)) && r < 0.32) return 'spitter';
  if (wave >= 2 && r < 0.55) return 'purple';
  return 'small';
}

function spawnPoint(typeId) {
  if (typeId === 'spitter') {
    // Spitters root themselves in the open, away from the archer.
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 6 + Math.random() * 7.5;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (Math.hypot(x - player.pos.x, z - player.pos.z) < 7) continue;
      if (world.colliders.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 1.2)) continue;
      if (enemies.some((e) => e.typeId === 'spitter' && Math.hypot(e.pos.x - x, e.pos.z - z) < 4)) continue;
      return [x, z];
    }
  }
  const a = Math.random() * Math.PI * 2;
  return [Math.cos(a) * (PLAY_R - 0.5), Math.sin(a) * (PLAY_R - 0.5)];
}

function killEnemy(e) {
  e.dead = true;
  state.score += e.type.score;
  const c = P[e.type.color];
  const p = tmp.set(e.pos.x, e.body.position.y + e.r * 0.8, e.pos.z);
  hud.floater(p, `+${e.type.score}`, 'heal');
  fx.burst(p, c, 14 + Math.round(e.r * 14), { speed: 4 + e.r * 2, up: 4, size: 0.12 + e.r * 0.12, life: 0.75 });
  if (e.typeId === 'golem') fx.burst(p, P.moss, 12, { speed: 4, up: 4, size: 0.18, life: 0.8 });
  fx.burst(p, '#ffffff', 6, { speed: 3, up: 3, size: 0.08, life: 0.4 });
  state.hitStop = 0.045;
  state.shake = Math.max(state.shake, 0.12 + e.r * 0.1);
}

function hitEnemy(e, arrow) {
  e.hp -= arrow.dmg;
  e.flash = 1;
  e.bar.set(e.hp / e.type.hp);
  tmp.copy(arrow.vel).setY(0).normalize();
  e.kb.addScaledVector(tmp, (4 + arrow.power * 8) / e.r / (e.type.kbResist || 1));
  hud.floater(new THREE.Vector3(e.pos.x, e.barHeight() - 0.2, e.pos.z), String(arrow.dmg), arrow.dmg >= 3 ? 'crit' : '');
  fx.burst(arrow.pos, P[e.type.color], 6, { speed: 3, up: 2.5, size: 0.1, life: 0.45 });
  if (e.hp <= 0) killEnemy(e);
}

function spawnThorn(from, dir) {
  const mesh = thornPool.pop() || makeThornMesh(S, M);
  scene.add(mesh);
  mesh.position.copy(from);
  mesh.lookAt(from.clone().add(dir));
  thorns.push({ mesh, pos: mesh.position, vel: dir.clone().multiplyScalar(8.5), age: 0 });
  fx.burst(from, P.spitter, 5, { speed: 1.5, up: 1, size: 0.07, life: 0.3 });
}

function updateThorns(dt) {
  for (let i = thorns.length - 1; i >= 0; i--) {
    const t = thorns[i];
    t.age += dt;
    t.pos.addScaledVector(t.vel, dt);
    t.mesh.rotateZ(dt * 12);
    let gone = t.age > 2.6;
    if (!gone && Math.hypot(t.pos.x - player.pos.x, t.pos.z - player.pos.z) < TUNE.playerR + 0.25) {
      damagePlayer(15, t.pos);
      gone = true;
    }
    if (!gone) for (const c of world.colliders) if (Math.hypot(c.x - t.pos.x, c.z - t.pos.z) < c.r && c.h > 0.9) gone = true;
    if (gone) {
      fx.burst(t.pos, P.thorn, 5, { speed: 2, up: 1.5, size: 0.07, life: 0.35 });
      scene.remove(t.mesh);
      thornPool.push(t.mesh);
      thorns.splice(i, 1);
    }
  }
}

function golemSlam(e, radius) {
  const p = new THREE.Vector3(e.pos.x + Math.sin(e.yaw) * 0.9, 0.1, e.pos.z + Math.cos(e.yaw) * 0.9);
  fx.burst(p, P.dust, 22, { speed: 7, up: 2.5, size: 0.18, life: 0.6 });
  fx.burst(p, P.rock, 10, { speed: 5, up: 5, size: 0.14, life: 0.7 });
  shockwave(p, radius);
  world.foliage.impulse(p.x, p.z, radius * 1.3);
  state.shake = Math.max(state.shake, 0.3);
  if (Math.hypot(player.pos.x - p.x, player.pos.z - p.z) < radius + TUNE.playerR) damagePlayer(30, p);
}

const waves = [];
function shockwave(p, radius) {
  const m = new THREE.Mesh(
    new THREE.RingGeometry(0.85, 1, 48),
    new THREE.MeshBasicMaterial({ color: P.danger, transparent: true, depthWrite: false, fog: false })
  );
  m.rotation.x = -Math.PI / 2;
  m.position.set(p.x, 0.12, p.z);
  m.layers.set(1);
  scene.add(m);
  waves.push({ m, age: 0, radius });
}
function updateShockwaves(dt) {
  for (let i = waves.length - 1; i >= 0; i--) {
    const w = waves[i];
    w.age += dt;
    const k = w.age / 0.4;
    if (k >= 1) {
      scene.remove(w.m);
      w.m.geometry.dispose();
      w.m.material.dispose();
      waves.splice(i, 1);
      continue;
    }
    w.m.scale.setScalar(0.3 + (1 - Math.pow(1 - k, 3)) * w.radius);
    w.m.material.opacity = 1 - k;
  }
}

function damagePlayer(amount, from) {
  if (player.invuln > 0 || state.over) return;
  if (player.dashT > 0 && player.dashAge < TUNE.dashIframes) return;
  player.hp = Math.max(0, player.hp - amount);
  player.invuln = TUNE.invuln;
  player.bar.set(player.hp / TUNE.maxHp);
  hud.floater(new THREE.Vector3(player.pos.x, 2.2, player.pos.z), `-${amount}`, 'hurt');
  tmp.set(player.pos.x - from.x, 0, player.pos.z - from.z).normalize();
  player.vel.addScaledVector(tmp, 12);
  state.shake = 0.35;
  fx.burst(tmp.set(player.pos.x, 1, player.pos.z), '#ff6b6b', 10, { speed: 3, up: 3, size: 0.1, life: 0.5 });
  if (player.hp <= 0) gameOver();
}

function gameOver() {
  state.over = true;
  player.drawing = false;
  archer.root.visible = true;
  const best = hud.saveBest(state.score);
  document.getElementById('go-stats').textContent = `You held out until wave ${state.wave} with ${state.score.toLocaleString()} renown.` + (best ? ' A new best.' : '');
  setTimeout(() => document.getElementById('gameover').classList.remove('hidden'), 700);
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------
const easeOutCubic = (x) => 1 - Math.pow(1 - x, 3);
const expK = (k, dt) => 1 - Math.exp(-k * dt);
const axis = (pos, neg) => {
  const p = pos.some((k) => keys.has(k));
  const n = neg.some((k) => keys.has(k));
  if (p && n) {
    // Opposing keys: the most recently pressed wins.
    const tp = Math.max(...pos.map((k) => (keys.has(k) ? lastPress[k] || 0 : 0)));
    const tn = Math.max(...neg.map((k) => (keys.has(k) ? lastPress[k] || 0 : 0)));
    return tp > tn ? 1 : -1;
  }
  return p ? 1 : n ? -1 : 0;
};

function fireArrow() {
  const origin = archer.bow.getWorldPosition(new THREE.Vector3());
  origin.y = ARROW.height;
  origin.addScaledVector(aimDir, 0.4);
  arrows.fire(origin, aimDir, player.draw);
  if (player.draw >= 1) state.shake = Math.max(state.shake, 0.12);
  // Small recoil nudge opposite the shot, then speed recovers.
  player.vel.addScaledVector(aimDir, -TUNE.releaseNudge);
  player.recoverT = 0;
}

function updatePlayer(dt) {
  // Aim at the mouse projected onto the arrow-height plane.
  raycaster.setFromCamera(mouse, camera);
  if (raycaster.ray.intersectPlane(aimPlane, aimPoint)) {
    tmp.set(aimPoint.x - player.pos.x, 0, aimPoint.z - player.pos.z);
    if (tmp.lengthSq() > 0.01) aimDir.copy(tmp.normalize());
  }

  const move = new THREE.Vector3();
  if (!state.over) {
    move.addScaledVector(camFwd, axis(['w', 'arrowup'], ['s', 'arrowdown']));
    move.addScaledVector(camRight, axis(['d', 'arrowright'], ['a', 'arrowleft']));
  }
  if (move.lengthSq() > 0) move.normalize();
  const facing = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));

  // ---- Dash: one charge, buffered input, ease-out cubic, no steering. ----
  player.dashCd = Math.max(0, player.dashCd - dt);
  dashBufferT = Math.max(0, dashBufferT - dt);
  if (dashBufferT > 0 && player.dashCd <= 0 && player.dashT <= 0 && !state.over) {
    dashBufferT = 0;
    player.dashT = TUNE.dashTime;
    player.dashAge = 0;
    player.dashEase = 0;
    player.dashCd = TUNE.dashCooldown;
    player.dashDir.copy(move.lengthSq() > 0 ? move : facing);
    player.ghostT = 0;
    fx.burst(tmp.set(player.pos.x, 0.15, player.pos.z), P.dust, 8, { speed: 3, up: 1.2, size: 0.13, life: 0.45 });
    world.foliage.kick(player.pos.x, player.pos.z, player.dashDir.x, player.dashDir.z);
  }

  if (player.dashT > 0) {
    player.dashAge = Math.min(TUNE.dashTime, player.dashAge + dt);
    const e = easeOutCubic(player.dashAge / TUNE.dashTime);
    const step = (e - player.dashEase) * TUNE.dashDist;
    player.dashEase = e;
    player.pos.addScaledVector(player.dashDir, step);
    player.dashT -= dt;
    player.ghostT -= dt;
    if (player.ghostT <= 0) {
      ghosts.spawn();
      player.ghostT = 0.025;
    }
    fx.burst(tmp.set(player.pos.x, 0.6 + Math.random() * 0.6, player.pos.z), P.playerFx, 1, { speed: 0.4, up: 0.3, size: 0.08, life: 0.35, gravity: 0 });
    if (player.dashT <= 0) {
      // Exit at top speed in the held direction.
      player.vel.copy(move).multiplyScalar(TUNE.topSpeed);
      if (player.releaseQueued) {
        player.releaseQueued = false;
        fireArrow();
        player.drawing = false;
        player.draw = 0;
      }
    }
  } else {
    // ---- Locomotion: exponential smoothing with separate accel/decel/reverse rates. ----
    player.recoverT = Math.min(1, player.recoverT + dt / TUNE.releaseRecover);
    let mul = 1;
    if (player.drawing) {
      const kIn = Math.min(1, player.drawAge / TUNE.drawSlowIn);
      mul = THREE.MathUtils.lerp(1, TUNE.drawSlow, kIn);
      mul = THREE.MathUtils.lerp(mul, TUNE.drawSlowFull, player.draw);
    } else {
      mul = THREE.MathUtils.lerp(player.speedMul, 1, player.recoverT);
    }
    player.speedMul = mul;
    const target = move.clone().multiplyScalar(TUNE.topSpeed * mul);
    let k = TUNE.accelK;
    const vlen = Math.hypot(player.vel.x, player.vel.z);
    if (move.lengthSq() === 0) k = TUNE.decelK;
    else if (vlen > 0.5 && move.dot(tmp.set(player.vel.x, 0, player.vel.z).divideScalar(vlen)) < Math.cos(THREE.MathUtils.degToRad(110))) k = TUNE.reverseK;
    const a = expK(k, dt);
    player.vel.x += (target.x - player.vel.x) * a;
    player.vel.z += (target.z - player.vel.z) * a;
    player.pos.addScaledVector(player.vel, dt);
  }
  collideCircle(player.pos, TUNE.playerR);

  // ---- Facing: toward movement normally, toward the cursor while drawing. ----
  let wantDir = null;
  let turnK = TUNE.turnMoveK;
  if (player.drawing) {
    wantDir = aimDir;
    turnK = TUNE.turnAimK;
  } else if (player.dashT > 0) {
    wantDir = player.dashDir;
  } else if (move.lengthSq() > 0) {
    wantDir = move;
  }
  if (wantDir) {
    const want = Math.atan2(wantDir.x, wantDir.z);
    const d = Math.atan2(Math.sin(want - player.yaw), Math.cos(want - player.yaw));
    player.yaw += d * expK(turnK, dt);
  }
  archer.root.rotation.y = player.yaw;

  // ---- Bow draw: survives and keeps charging through a dash. ----
  if (mouseDown && !state.over) {
    if (!player.drawing) {
      player.drawing = true;
      player.draw = 0;
      player.drawAge = 0;
      player.fullFlash = false;
    }
    player.releaseQueued = false;
    player.drawAge += dt;
    player.draw = Math.min(1, player.draw + dt / TUNE.drawTime);
    if (player.draw >= 1 && !player.fullFlash) {
      player.fullFlash = true;
      const bp = archer.bow.getWorldPosition(new THREE.Vector3());
      fx.burst(bp, P.playerFx, 10, { speed: 2.5, up: 1.5, size: 0.08, life: 0.4, gravity: 0 });
    }
  } else if (player.drawing) {
    if (player.dashT > 0) {
      // Release during a dash fires on the dash's last frame.
      player.releaseQueued = player.draw >= TUNE.minDraw;
      if (!player.releaseQueued) {
        player.drawing = false;
        player.draw = 0;
      }
    } else {
      player.drawing = false;
      if (player.draw >= TUNE.minDraw) fireArrow();
      player.draw = 0;
    }
  }
  archer.setDraw(player.draw, player.drawing);

  const spd = player.dashT > 0 ? TUNE.dashDist / TUNE.dashTime : Math.hypot(player.vel.x, player.vel.z);
  archer.animate(dt, spd, player.drawing, state.time);
  if (spd > 1 && player.dashT <= 0) {
    player.stepT -= dt;
    if (player.stepT <= 0) {
      player.stepT = 0.28;
      fx.burst(tmp.set(player.pos.x, 0.06, player.pos.z), P.dust, 2, { speed: 0.8, up: 0.8, size: 0.09, life: 0.4 });
    }
  }

  player.invuln = Math.max(0, player.invuln - dt);
  if (!state.over) archer.root.visible = player.invuln <= 0 || Math.floor(player.invuln * 14) % 2 === 0;
  player.bar.setSub(1 - player.dashCd / TUNE.dashCooldown);
  player.bar.update(dt, player.pos, 2.35, camera);

  indicator.update(dt, state.time, player.pos, player.yaw, aimDir, player.draw, ARROW.range(Math.max(player.draw, TUNE.minDraw)), player.drawing);
}

const enemyCtx = { player, fx, P, spawnThorn, onSlam: golemSlam };
function updateEnemies(dt) {
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    if (e.dead) {
      e.bar.dispose(scene);
      scene.remove(e.group);
      enemies.splice(i, 1);
      continue;
    }
    e.update(dt, enemyCtx);
  }
  // Separation and world collision.
  for (let i = 0; i < enemies.length; i++) {
    const a = enemies[i];
    for (let j = i + 1; j < enemies.length; j++) {
      const b = enemies[j];
      const dx = b.pos.x - a.pos.x;
      const dz = b.pos.z - a.pos.z;
      const d = Math.hypot(dx, dz);
      const min = (a.r + b.r) * 0.9;
      if (d < min && d > 1e-5) {
        const wa = a.type.speed === 0 ? 0 : b.type.speed === 0 ? 1 : 0.5;
        const push = min - d;
        a.pos.x -= (dx / d) * push * wa;
        a.pos.z -= (dz / d) * push * wa;
        b.pos.x += (dx / d) * push * (1 - wa);
        b.pos.z += (dz / d) * push * (1 - wa);
      }
    }
    collideCircle(a.pos, a.r * 0.8);
    a.bar.update(dt, a.pos, a.barHeight(), camera);
    const dx = player.pos.x - a.pos.x;
    const dz = player.pos.z - a.pos.z;
    if (dx * dx + dz * dz < (a.r + TUNE.playerR) ** 2 && a.canHurt()) damagePlayer(a.type.contact, a.pos);
  }
}

function updateWaves(dt) {
  if (state.over) return;
  if (state.phase === 'intermission') {
    state.phaseT -= dt;
    if (state.phaseT <= 0) {
      state.wave++;
      state.phase = 'fight';
      state.toSpawn = 3 + state.wave * 2;
      state.waveTotal = state.toSpawn;
      state.spawnT = 0.3;
      const lines = ['The forest tests the exile', 'The glade stirs', 'Roots shift beneath you', 'The trees are watching', 'Earn your way home'];
      banner(`Wave ${state.wave}<small>${lines[(state.wave - 1) % lines.length]}</small>`);
    }
  } else {
    state.spawnT -= dt;
    if (state.toSpawn > 0 && state.spawnT <= 0) {
      state.toSpawn--;
      state.spawnT = Math.max(0.35, 1.3 - state.wave * 0.08);
      const type = pickType(state.wave);
      const [x, z] = spawnPoint(type);
      spawnEnemy(type, x, z);
    }
    if (state.toSpawn === 0 && enemies.length === 0) {
      state.phase = 'intermission';
      state.phaseT = 3;
      const heal = 25;
      player.hp = Math.min(TUNE.maxHp, player.hp + heal);
      player.bar.set(player.hp / TUNE.maxHp);
      hud.floater(new THREE.Vector3(player.pos.x, 2.2, player.pos.z), `+${heal}`, 'heal');
      banner(`Wave cleared<small>You catch your breath (+${heal} health)</small>`, 2.2);
    }
  }
}

const look = new THREE.Vector3();
function updateCamera(dt) {
  // Look ahead toward the cursor, more at full draw. No dead zone.
  const lookK = THREE.MathUtils.lerp(TUNE.camLook, TUNE.camLookFull, player.drawing ? player.draw : 0);
  look.set(aimPoint.x - player.pos.x, 0, aimPoint.z - player.pos.z).multiplyScalar(lookK);
  if (look.length() > TUNE.camLookMax) look.setLength(TUNE.camLookMax);
  const goal = new THREE.Vector3(player.pos.x + look.x, 0, player.pos.z + look.z);
  const len = Math.hypot(goal.x, goal.z);
  if (len > 9) goal.multiplyScalar(9 / len);
  camTarget.lerp(goal, expK(TUNE.camFollowK, dt));

  const wantView = 1 + TUNE.camWidenFull * (player.drawing ? player.draw : 0);
  if (Math.abs(wantView - viewMul) > 1e-4) {
    viewMul += (wantView - viewMul) * expK(10, dt);
    resize();
  }

  state.shake = Math.max(0, state.shake - dt * 1.6);
  const sh = state.shake * state.shake;
  camera.position.copy(camTarget).add(camOffset);
  camera.position.x += (Math.random() - 0.5) * sh * 1.5;
  camera.position.z += (Math.random() - 0.5) * sh * 1.5;
  camera.lookAt(camera.position.x - camOffset.x, camera.position.y - camOffset.y, camera.position.z - camOffset.z);
}

// ---------------------------------------------------------------------------
// Screenshot staging for the concept art page (?shot=1)
// ---------------------------------------------------------------------------
function stageShot() {
  player.pos.set(parseFloat(params.get('px') || '0.6'), 0, parseFloat(params.get('pz') || '0.8'));
  mouse.set(-0.3, 0.32);
  player.drawing = true;
  player.draw = 0.9;
  mouseDown = true;
  state.wave = 4;
  state.phase = 'fight';
  state.waveTotal = 13;
  state.score = 1240;
  const place = [
    ['small', -3.6, -3.4], ['small', -2.0, -5.2], ['purple', -5.4, -1.2], ['golem', -4.6, 2.6],
    ['small', 3.8, -4.6], ['spitter', 5.6, 2.6], ['small', -1.0, 4.6], ['purple', 2.2, -6.8],
  ];
  place.forEach(([t, x, z], i) => {
    const e = spawnEnemy(t, x, z);
    e.spawn = 1;
    if (e.t !== undefined) e.t = i * 0.37;
    if (i === 2) { e.hp = 1; e.bar.set(0.5); }
    if (i === 3) { e.hp = 6; e.bar.set(0.6); }
  });
  player.hp = 72;
  player.bar.set(0.72);
  player.dashCd = 0.4;
  const a = arrows.fire(new THREE.Vector3(-0.6, 1.0, -0.6), new THREE.Vector3(-0.6, 0, -0.8).normalize(), 1);
  a.pos.set(-1.6, 1.05, -2.0);
  for (let i = 0; i < 3; i++) {
    const b = arrows.fire(new THREE.Vector3(2 + i * 1.3, 0.08, 3 - i), new THREE.Vector3(0.5, 0, -0.85).normalize(), 0.5);
    b.vel.set(0.5, -1.2, -0.8);
    b.mesh.position.copy(b.pos);
    b.mesh.lookAt(b.pos.clone().add(b.vel));
    b.stuck = true;
  }
  spawnThorn(new THREE.Vector3(4.2, 1.0, 2.0), new THREE.Vector3(-0.8, 0, -0.4).normalize());
  thorns[0].pos.set(3.0, 1.0, 1.5);
}

// ---------------------------------------------------------------------------
// Foliage: everything that should push grass and bushes aside this frame.
// ---------------------------------------------------------------------------
function feedFoliage(dt, t = state.time) {
  const fol = world.foliage;
  fol.beginFrame();
  fol.addMover(player.pos.x, player.pos.z, player.dashT > 0 ? 1.3 : 0.95, player.dashT > 0 ? 1.4 : 1);
  for (const e of enemies) if (!e.dead) fol.addMover(e.pos.x, e.pos.z, e.r + 0.55, e.typeId === 'golem' ? 1.3 : 1);
  for (const a of arrows.list) {
    if (a.stuck) continue;
    fol.addMover(a.pos.x, a.pos.z, a.pierce ? 1.0 : 0.6, a.pierce ? 1.3 : 0.7, a.pierce ? a : null);
  }
  for (const th of thorns) fol.addMover(th.pos.x, th.pos.z, 0.55, 0.7);
  fol.update(dt, t, camera);
}

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------
const timer = new THREE.Timer();
const hudCtx = { player, state, enemies, thorns, colliders: world.colliders, camera, tune: TUNE, drawTier: (d) => ARROW.damage(d) };
let frames = 0;
if (SHOT) stageShot();
camTarget.copy(player.pos);

function frame() {
  requestAnimationFrame(frame);
  timer.update();
  let dt = Math.min(timer.getDelta(), 1 / 30);
  if (SHOT) dt = frames < 40 ? 1 / 60 : 0;
  frames++;

  if (state.hitStop > 0) {
    state.hitStop -= dt;
    dt *= 0.08;
  }
  state.time += dt;

  if (SHOT && frames > 3) {
    // Freeze gameplay but keep the scene alive for a few frames.
    feedFoliage(1 / 60, state.time + 4);
    world.update(state.time + 4);
    archer.setDraw(player.draw, true);
    archer.animate(1 / 60, 0, true, state.time);
    raycaster.setFromCamera(mouse, camera);
    updatePlayerAimOnly();
    for (const e of enemies) {
      e.update(dt * 0.5, { ...enemyCtx, spawnThorn() {}, onSlam() {} });
      e.bar.update(1, e.pos, e.barHeight(), camera);
    }
    player.bar.setSub(1 - player.dashCd / TUNE.dashCooldown);
    player.bar.update(1, player.pos, 2.35, camera);
    fx.update(dt);
    updateCamera(1);
    hud.update(1 / 60, hudCtx);
    if (frames === 30) hud.floater(new THREE.Vector3(-5.4, 1.4, -1.2), '2', '');
    post.render(scene, camera);
    if (frames > 45) window.__ready = true;
    return;
  }

  step(dt);
  post.render(scene, camera);
}

function step(dt) {
  feedFoliage(dt);
  world.update(state.time);
  updatePlayer(dt);
  updateEnemies(dt);
  updateWaves(dt);
  updateThorns(dt);
  updateShockwaves(dt);
  arrows.update(dt, { slimes: enemies, colliders: world.colliders, islandR: 999, fx, onHit: hitEnemy, P });
  fx.update(dt);
  ghosts.update(dt);
  updateCamera(dt);
  hud.update(dt, hudCtx);
}

// Test hook: advance the simulation without rendering (used by tools/playtest.mjs).
if (params.has('test') || params.has('perf')) {
  window.__foliage = world.foliage;
  window.__renderer = renderer;
}
if (params.has('test')) {
  window.__sim = (seconds) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      state.time += 1 / 60;
      step(1 / 60);
    }
    let near = null;
    let nd = 1e9;
    for (const e of enemies) {
      const d = e.pos.distanceTo(player.pos);
      if (d < nd) { nd = d; near = e; }
    }
    let aim = null;
    if (near) {
      const v = new THREE.Vector3(near.pos.x, ARROW.height, near.pos.z).project(camera);
      aim = [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight, nd];
    }
    return { aim, wave: state.wave, score: state.score, hp: player.hp, enemies: enemies.length, arrows: arrows.list.length, over: state.over, kinds: enemies.map((e) => e.typeId) };
  };
}

function updatePlayerAimOnly() {
  if (raycaster.ray.intersectPlane(aimPlane, aimPoint)) {
    tmp.set(aimPoint.x - player.pos.x, 0, aimPoint.z - player.pos.z);
    if (tmp.lengthSq() > 0.01) aimDir.copy(tmp.normalize());
  }
  player.yaw = Math.atan2(aimDir.x, aimDir.z);
  archer.root.rotation.y = player.yaw;
  indicator.update(1, state.time, player.pos, player.yaw, aimDir, player.draw, ARROW.range(player.draw), true);
}

frame();
