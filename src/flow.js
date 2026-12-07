import * as THREE from 'three';
import { store } from './store.js';
import { input } from './input.js';
import { abilityHint } from './abilities.js';

// First-run flow. There is no title screen: the game drops straight into the glade.
//   Warm-up : on a player's very first run, wave 1 waits while five short steps teach
//             move, shoot, full draw, roll and the opening (a guarded straw target
//             that only takes a real hit from behind). Enter skips it.
//   Hints   : a safety net for anyone who skipped. One small key-glyph chip under the
//             archer, shown once, only when the player has not done the action yet.
// Force the warm-up with ?warmup=1, turn it off with ?warmup=0.

const TAUGHT_KEY = 'archer-taught';
const HINT_KEY = 'archer-hints';

const STEPS = [
  { id: 'move', html: '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Move through the glade' },
  { id: 'shoot', html: 'Hold <kbd>LMB</kbd> to draw, release to hit the straw target' },
  { id: 'full', html: 'Hold to full draw, then release on the flash for a <b>perfect</b> shot: double damage and pierce' },
  { id: 'roll', html: '<kbd>Space</kbd> Roll. You cannot be hurt mid-roll' },
  { id: 'open', html: 'Tough creatures <b>guard their front</b>. Get behind this one and shoot when the ring lights' },
];

const HINTS = {
  draw: 'Hold <kbd>LMB</kbd> to draw, release to shoot',
  full: 'Release <kbd>LMB</kbd> on the flash for a perfect, piercing shot',
  roll: '<kbd>Space</kbd> Roll through attacks',
  open: 'It guards its front. Shoot when the ring lights: after its attack, or from behind',
  abil: '', // the ability keys: written when it is shown, from the kit (src/abilities.js)
};

// The same lessons in the words of the device in use (src/input.js). Keyboard and mouse
// use the text above; add a table per device here.
const WORDS = {
  touch: {
    move: 'Drag on the <b>left</b> side to move through the glade',
    shoot: 'Hold on the <b>right</b> side to draw: the bow aims at the nearest target. Drag to aim yourself. Lift to shoot',
    full: 'Hold to full draw, then lift on the flash for a <b>perfect</b> shot: double damage and pierce',
    roll: 'Tap <b>Roll</b>. You cannot be hurt mid-roll',
    open: 'Tough creatures <b>guard their front</b>. Get behind this one and shoot when the ring lights',
    draw: 'Hold on the right side to draw, drag to aim yourself, lift to shoot',
    hintFull: 'Lift on the flash for a perfect, piercing shot',
    hintRoll: 'Tap <b>Roll</b> to roll through attacks',
    hintAbil: 'The three round buttons are your <b>abilities</b>. Tap one, or drag from it to aim',
  },
};
const words = (id, html) => WORDS[input.device]?.[id] || html;

// Radians per second the guarded target turns to face the archer. A walk around it at
// six metres is about 1.2, so anyone who keeps moving gets behind it.
const GUARD_TURN = 0.5;

// A straw practice target that plugs into the enemy list: arrows hit it, it shows an
// HP bar, and it can never hurt the player.
// With `guard` it carries a shield board, turns slowly to keep its front to the archer,
// and follows the guard rule: an arrow into the front only chips it, an arrow from
// behind or the flank is a real hit (the game lights the open ring under it then).
export function makeTarget(S, { guard = false } = {}) {
  const P = S.palette;
  const own = (c) => {
    const m = S.material(c);
    m.emissive = new THREE.Color(0xffffff);
    m.emissiveIntensity = 0;
    return m;
  };
  const wood = own(P.wood);
  const straw = own(P.stumpTop);
  const ring = own(P.wood);
  const eye = own(P.playerFx);
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.1, 8), wood);
  post.position.y = 0.55;
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.12, 10), wood);
  foot.position.y = 0.06;
  const face = new THREE.Group();
  face.position.set(0, 1.15, 0);
  const disc = (r, depth, mat, z) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, depth, 28), mat);
    m.rotation.x = Math.PI / 2;
    m.position.z = z;
    face.add(m);
    return m;
  };
  disc(0.6, 0.2, straw, 0);
  disc(0.42, 0.04, ring, 0.1);
  disc(0.3, 0.04, straw, 0.115);
  disc(0.13, 0.04, eye, 0.13);
  body.add(post, foot, face);
  if (guard) {
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.5, 0.12), wood);
    board.position.set(0, 1.05, 0.42);
    const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 16), ring);
    boss.rotation.x = Math.PI / 2;
    boss.position.set(0, 1.05, 0.5);
    body.add(board, boss);
  }
  group.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  const type = { r: 0.55, hp: 5, speed: 0, color: 'stumpTop', score: 0, kbResist: 999, contact: 0, label: 'Straw target' };
  const e = {
    group, body, type, typeId: 'target', practice: true,
    mats: [wood, straw, ring, eye],
    r: type.r, hp: type.hp, pos: group.position,
    kb: new THREE.Vector3(), flash: 0, hitT: 0, spawn: 0, wobble: 0, dead: false,
  };
  e.barHeight = () => 2.15;
  e.canHurt = () => false;
  e.hurtbox = () => ({ r: 0.5, y0: 0.35, y1: 1.8 });
  if (guard) {
    e.yaw = null;
    // The beetle's rule: open from behind or the flank, guarded from the front.
    e.opens = (side) => side >= -0.3;
  }
  e.update = (dt, ctx) => {
    e.spawn = Math.min(1, e.spawn + dt * 2.4);
    const k = 1 - Math.pow(1 - e.spawn, 3);
    group.scale.setScalar(1);
    body.scale.set(k, k, k);
    const toArcher = Math.atan2(ctx.player.pos.x - e.pos.x, ctx.player.pos.z - e.pos.z);
    if (guard) {
      // Turn toward the archer slower than a walk around it, so getting behind is easy.
      if (e.yaw === null) e.yaw = toArcher;
      const d = Math.atan2(Math.sin(toArcher - e.yaw), Math.cos(toArcher - e.yaw));
      e.yaw += Math.sign(d) * Math.min(Math.abs(d), GUARD_TURN * dt);
      group.rotation.y = e.yaw;
    } else {
      // Face the archer so the rings always read, and rock back when struck.
      group.rotation.y = toArcher;
    }
    if (e.flash > 0.95) e.wobble = 1;
    e.wobble = Math.max(0, e.wobble - dt * 2.2);
    face.rotation.x = -Math.sin(e.wobble * Math.PI * 3) * e.wobble * 0.35;
    e.flash = Math.max(0, e.flash - dt * 6);
    for (const m of e.mats) m.emissiveIntensity = e.flash * 0.9;
    e.kb.set(0, 0, 0);
  };
  return e;
}

export class Flow {
  // g: { S, state, player, camera, spawn(enemy, x, z), remove(enemy), banner(html, t), colliders, onDone() }
  constructor(g, { enabled }) {
    this.g = g;
    const force = g.params.get('warmup');
    const taught = store.get(TAUGHT_KEY) === '1';
    this.active = force === '1' || (enabled && force !== '0' && !taught);
    this.step = 0;
    this.moved = 0;
    this.last = null;
    this.target = null;
    this.doneT = 0;
    this.did = { shot: false, full: false, roll: false };
    this.hintId = null;
    this.hintT = 0;
    this.hintGap = 0;
    this.v = new THREE.Vector3();
    try {
      this.shown = new Set(JSON.parse(store.get(HINT_KEY) || '[]'));
    } catch {
      this.shown = new Set();
    }

    const hud = document.getElementById('hud');
    this.el = document.createElement('div');
    this.el.id = 'warmup';
    this.el.className = 'panel hidden';
    this.el.innerHTML = `
      <div class="row"><span class="lbl">Before the trial</span><span class="pips">${STEPS.map(() => '<i></i>').join('')}</span></div>
      <div class="step" id="warmup-step"></div>
      <div class="skip"><kbd>Enter</kbd>Skip, I know how to hunt</div>`;
    // Sit below the pause menu and the end card, never on top of them.
    const pause = document.getElementById('pause');
    hud.insertBefore(this.el, pause);
    this.stepEl = this.el.querySelector('#warmup-step');
    this.pips = [...this.el.querySelectorAll('.pips i')];
    this.chip = document.createElement('div');
    this.chip.id = 'hint';
    hud.insertBefore(this.chip, pause);
    if (this.active) this.show();
  }

  // True while wave 1 must wait.
  get holding() {
    return this.active;
  }

  show() {
    this.el.classList.remove('hidden');
    this.stepEl.innerHTML = words(STEPS[this.step].id, STEPS[this.step].html);
    this.pips.forEach((p, i) => {
      p.classList.toggle('done', i < this.step);
      p.classList.toggle('now', i === this.step);
    });
  }

  advance() {
    this.step++;
    this.el.classList.remove('tick');
    void this.el.offsetWidth;
    this.el.classList.add('tick');
    if (this.step >= STEPS.length) return this.finish(false);
    if (STEPS[this.step].id === 'shoot') this.placeTarget(false);
    if (STEPS[this.step].id === 'open') this.placeTarget(true);
    this.show();
  }

  placeTarget(guard) {
    const { player, colliders } = this.g;
    // Put the target a comfortable shot away on open ground: six and a half metres from
    // the hunter, toward the middle of the glade when there is a choice, and where the
    // eye is free: not under the warm-up panel (bottom of the screen on a desktop, top
    // on a phone), not at the very edge of the view, and rather not low on the screen,
    // where a phone has its sticks.
    const box = this.el.getBoundingClientRect();
    const pad = innerHeight * 0.12;
    let best = null;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.4;
      const x = player.pos.x + Math.cos(a) * 6.5;
      const z = player.pos.z + Math.sin(a) * 6.5;
      if (Math.hypot(x, z) > 18) continue;
      if (colliders.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 1.4)) continue;
      this.v.set(x, 1, z).project(this.g.camera);
      const sx = (this.v.x * 0.5 + 0.5) * innerWidth;
      const sy = (0.5 - this.v.y * 0.5) * innerHeight;
      const under = sx > box.left - pad && sx < box.right + pad && sy > box.top - pad && sy < box.bottom + pad;
      const hidden = under || Math.abs(this.v.x) > 0.8 || Math.abs(this.v.y) > 0.8;
      const score = Math.hypot(x, z) * 0.1 + (hidden ? 100 : 0) + (this.v.y < -0.3 ? 5 : 0);
      if (!best || score < best.score) best = { x, z, score };
    }
    best = best || { x: player.pos.x, z: player.pos.z - 5 };
    this.target = this.g.makeTarget(guard);
    this.g.spawn(this.target, best.x, best.z);
  }

  // Called for every arrow hit, before the game checks for a kill. `guarded` is true
  // when the arrow met a guard and only chipped.
  onHit(e, arrow, guarded = false) {
    if (arrow.power >= 1) this.did.full = true;
    if (!e.practice) return;
    const id = this.active ? STEPS[this.step].id : '';
    const full = arrow.power >= 1;
    if (id === 'shoot') {
      e.hp = Math.max(1, e.hp);
      // A full draw on the first try clears both shooting steps at once.
      this.advance();
      if (full) {
        e.hp = 0;
        this.advance();
      }
    } else if (id === 'full' && full) {
      e.hp = 0;
      this.advance();
    } else if (id === 'open' && !guarded) {
      // Any arrow that finds the opening ends the lesson, whatever its draw.
      e.hp = 0;
      this.advance();
    } else {
      e.hp = Math.max(1, e.hp);
    }
  }

  onShot() {
    this.did.shot = true;
    this.dismiss('draw');
  }

  onRoll() {
    this.did.roll = true;
    this.dismiss('roll');
    if (this.active && STEPS[this.step].id === 'roll') this.advance();
  }

  onAbility() {
    this.did.abil = true;
    this.dismiss('abil');
  }

  skip() {
    if (this.active) this.finish(true);
  }

  // Arm the warm-up again from its first step (Settings: play it again). A lesson in
  // progress is put away first, with its target. The caller restarts the run after.
  replay() {
    if (this.active) this.finish(true);
    this.active = true;
    this.step = 0;
    this.moved = 0;
    this.last = null;
    this.did = { shot: false, full: false, roll: false };
    this.show();
  }

  finish(skipped) {
    this.active = false;
    store.set(TAUGHT_KEY, '1');
    this.el.classList.add('hidden');
    if (this.target && !this.target.dead && !(this.target.dying >= 0)) this.g.remove(this.target);
    this.target = null;
    if (!skipped) this.did = { shot: true, full: true, roll: true };
    if (!skipped) {
      // The opening was taught on the target, so its safety-net hint is not needed.
      this.shown.add('open');
      store.set(HINT_KEY, JSON.stringify([...this.shown]));
    }
    this.g.onDone(skipped);
  }

  hint(id) {
    if (this.hintId || this.hintGap > 0 || this.shown.has(id)) return;
    this.hintId = id;
    this.hintT = 7;
    this.shown.add(id);
    store.set(HINT_KEY, JSON.stringify([...this.shown]));
    this.chip.innerHTML = words(id === 'draw' ? id : `hint${id[0].toUpperCase()}${id.slice(1)}`, id === 'abil' ? abilityHint() : HINTS[id]);
    this.chip.classList.add('show');
  }

  dismiss(id) {
    if (this.hintId !== id) return;
    this.hintId = null;
    this.hintGap = 4;
    this.chip.classList.remove('show');
  }

  update(dt) {
    const { state, player, camera } = this.g;
    if (this.active) {
      const id = STEPS[this.step].id;
      if (id === 'move') {
        if (this.last) this.moved += Math.hypot(player.pos.x - this.last.x, player.pos.z - this.last.z);
        this.last = { x: player.pos.x, z: player.pos.z };
        if (this.moved > 3) this.advance();
      }
      return;
    }

    // Safety-net hints, only during a live fight.
    this.hintGap = Math.max(0, this.hintGap - dt);
    if (this.hintId) {
      this.hintT -= dt;
      if (this.hintT <= 0) this.dismiss(this.hintId);
    } else if (!state.over && state.phase === 'fight') {
      if (!this.did.shot && state.waveT > 4) this.hint('draw');
      else if (!this.did.roll && state.damageTaken >= 30) this.hint('roll');
      else if (!this.did.full && state.kills >= 4) this.hint('full');
      // Abilities are never forced on anyone: one chip names the keys, once.
      else if (!this.did.abil && state.wave >= 1 && state.waveT > 9) this.hint('abil');
      // Three arrows glanced off a guard and none found an opening yet: say how duels work.
      else if (state.tally && (state.tally.guardHit || 0) >= 3 && !state.tally.openHit) this.hint('open');
    }
    if (this.hintId) {
      this.v.set(player.pos.x, 0, player.pos.z).project(camera);
      const x = (this.v.x * 0.5 + 0.5) * innerWidth;
      const y = (-this.v.y * 0.5 + 0.5) * innerHeight + 34;
      this.chip.style.transform = `translate(${x}px, ${y}px) translate(-50%, 0)`;
      if (state.over) this.dismiss(this.hintId);
    }
  }

  // A restart keeps what the player has already learned.
  reset() {
    if (this.hintId) this.dismiss(this.hintId);
    this.hintGap = 0;
  }
}
