// Touch controls for phones and tablets: a twin-stick layout, the norm for action
// games on touch screens. Desktop never sees any of this.
//   Left side of the screen  : a floating stick that moves the hunter.
//   Right side of the screen : hold to draw the bow, drag toward the target to aim,
//                              lift to fire. Slide the thumb back to where it started
//                              and lift to let the draw go without an arrow.
//                              A hold with no drag aims at the nearest creature in sight
//                              (the norm on phones), and a dragged aim is pulled a little
//                              toward a creature near its line, as a controller's is.
//   Buttons                  : Roll, Slide (hold), party orders 1 to 3, pause, full screen,
//                              and the three abilities above Roll: tap one to cast it
//                              at the nearest creature in sight (or along the aim when
//                              there is none), or drag from it to aim it and lift to cast.
//   Two fingers on one side  : pinch to zoom.
//   Teammates                : no frames in a corner; a badge on the screen edge for one
//                              out of view or down (src/matemarks.js).
// It only writes to the device layer (src/input.js); the game reads it like any device.
// Shown on devices whose main pointer is a finger, or after the first touch on a
// laptop with a touch screen. `?touch=1` forces it on (for stills and checks), `?touch=0`
// turns it off. Styles live in src/touch.css.
import { input } from './input.js';
import { assistPull } from './gamepad.js';
import { createMateMarks, MATES } from './matemarks.js';

export const TOUCH = {
  stickR: 54, // px of thumb travel for a full push of the move stick
  dead: 0.14, // share of stickR the move stick ignores (a resting thumb wobbles)
  fullAt: 0.85, // share of the push at which the hunter reaches full run speed
  aimDead: 16, // px the aim thumb must travel to turn the aim; back inside it means "cancel"
  aimR: 84, // px of aim travel before the stick's base follows the thumb
  aimNear: 3.5, // metres from the hunter to the aim point on a short drag
  aimFar: 10, // and on a full drag (the view looks ahead toward the aim point)
  restAim: 4, // metres the view looks ahead of a running hunter while the bow is down
  aimHold: 0.4, // s the aim stays where the thumb left it after a shot, then it follows the run
  autoAim: true, // a hold with no drag aims at the nearest creature in sight
  autoRange: 26, // m, the bow's full reach: nothing farther is aimed at or pulled toward
  autoSticky: 1.5, // m another creature must be nearer by before the aim changes over
  assist: 0.7, // dragged aim: 0 = raw thumb, 1 = on the creature at the cone's centre
  assistCone: 14, // degrees either side of the dragged direction
  assistEase: 16, // how fast the pull changes (keeps a change of creature from jumping)
  split: 0.45, // left share of the screen that moves; the rest aims
  haptics: true, // short buzz on a perfect release and on being hurt (where the device can)
  zoomStart: 0.72, // a phone's first view: this share of the desktop view (closer)
  zoomMin: 0.5, // and how close a pinch can go on a phone
};

const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && (navigator.maxTouchPoints || 0) > 0;
const forced = params.get('touch') === '1';
const off = params.get('touch') === '0';
// True on a phone or tablet (or when forced): the game also picks its phone view and
// quality from this. A laptop with a touch screen is not "mobile".
export const MOBILE = !off && (coarse || forced);
// Known before anything draws its first prompt, so a phone never sees keyboard words.
if (MOBILE) input.device = 'touch';

const ICON = {
  roll: '<svg viewBox="0 0 32 32"><path d="M23.5 11.5A9 9 0 1 0 25 16"/><path d="M24.5 5.5v6.5h-6.5"/></svg>',
  slide: '<svg viewBox="0 0 32 32"><path d="M7 10l8 6-8 6"/><path d="M16 10l8 6-8 6"/></svg>',
  pause: '<svg viewBox="0 0 32 32"><path d="M11.5 8v16M20.5 8v16"/></svg>',
  full: '<svg viewBox="0 0 32 32"><path d="M7 13V7h6M25 13V7h-6M7 19v6h6M25 19v6h-6"/></svg>',
  gear: '<svg viewBox="0 0 32 32"><path d="M9 12h14l-1.5 13h-11z"/><path d="M12 12V9.5a4 4 0 0 1 8 0V12"/></svg>',
  skills: '<svg viewBox="0 0 32 32"><path d="M16 9c-3-2-6-2.500-9-2v17c3-.5 6 0 9 2 3-2 6-2.500 9-2V7c-3-.5-6 0-9 2zM16 9v17"/></svg>',
};

// canvas: the game canvas (only touches that land on it drive the sticks).
// zoomBy(mult): scale the view (pinch). blocked(): true while a menu, the title or the
// end card is up. rollReady(): optional, dims the Roll button while it recovers.
// orders(): true while there is a party to give orders to.
// hunter(): the hunter the thumbs drive ({ pos, drawing }); targets(): the creatures
// the aim may lock on or be pulled toward ({ pos, dead, dying, seen }). Without them
// the aim is the raw thumb.
// abilities(): the ability kit (src/abilities.js: def(i), ready(i)), or null while it is
// locked; its three buttons show each slot's icon and cooldown.
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const g2 = { x: 0, z: 0 };
const s2 = { x: 0, y: 0 };
const ASSIST = { assist: 0, assistCone: 0, assistRange: 0, assistSticky: 2 };

// The nearest creature a hold with no drag aims at. `held` is the one aimed at on the
// last call: another must be nearer by TOUCH.autoSticky to take over. Pure.
export function autoTarget(px, pz, targets, held = null, T = TOUCH) {
  let best = null;
  let bestScore = T.autoRange;
  for (const t of targets || []) {
    if (!t || t.dead || t.dying >= 0 || t.seen === false) continue;
    const d = Math.hypot(t.pos.x - px, t.pos.z - pz);
    if (d < 0.8 || d > T.autoRange) continue;
    const score = d - (t === held ? T.autoSticky : 0);
    if (score < bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best;
}

export function createTouch({ canvas, zoomBy = () => {}, blocked = () => false, rollReady = null, orders = () => true, hunter = null, targets = null, abilities = () => null }) {
  if (off || typeof document === 'undefined') return { active: false, gui() {}, step() {}, hud() {} };

  const src = input.addSource('touch', {
    feedback(kind) {
      if (TOUCH.haptics && navigator.vibrate) navigator.vibrate(kind === 'hurt' ? 28 : kind === 'perfect' ? 14 : 0);
    },
  });
  const body = document.body;
  let root = null;
  let el = {};
  let mates = null;
  let move = null; // { id, ox, oy }
  let aim = null; // { id, ox, oy, left, len, sx, sy, dist, d, pull, target }
  let sinceAim = 9; // seconds since the right thumb lifted
  let pinch = null; // { a, b, d }
  let cast = null; // an ability button held: { id, ox, oy, aimed, sx, sy, dist }
  const pts = new Map(); // live canvas touches: id -> { x, y, side }

  function build() {
    root = document.createElement('div');
    root.id = 'touch';
    root.innerHTML = `
      <div class="t-mates"></div>
      <div class="t-stick t-move"><i></i></div>
      <div class="t-stick t-aim"><i></i></div>
      <div class="t-top t-left">
        <button class="t-btn t-small" data-act="pause" aria-label="Pause">${ICON.pause}</button>
        <button class="t-btn t-small t-full" data-act="full" aria-label="Full screen">${ICON.full}</button>
        <button class="t-btn t-small t-gear" data-act="gear" aria-label="Gear">${ICON.gear}</button>
        <button class="t-btn t-small t-skills" data-act="skills" aria-label="Abilities">${ICON.skills}</button>
      </div>
      <div class="t-top t-orders">
        <button class="t-btn t-small" data-act="order1" aria-label="Focus"><b>1</b><small>Focus</small></button>
        <button class="t-btn t-small" data-act="order2" aria-label="Regroup"><b>2</b><small>Regroup</small></button>
        <button class="t-btn t-small" data-act="order3" aria-label="Hold"><b>3</b><small>Hold</small></button>
      </div>
      <button class="t-btn t-slide" data-act="slide" aria-label="Slide">${ICON.slide}<small>Slide</small></button>
      <button class="t-btn t-roll" data-act="roll" aria-label="Roll">${ICON.roll}<small>Roll</small></button>
      ${[0, 1, 2].map((i) => `<button class="t-btn t-abil t-abil${i + 1}${i === 2 ? ' ult' : ''}" data-slot="${i}"><span class="ic"></span><i class="cd"></i></button>`).join('')}
      <div class="t-rotate"><div><b>Turn your phone sideways</b><span>Archer plays in landscape</span></div></div>`;
    // Under the HUD's menus and cards, which come later in the page.
    body.insertBefore(root, document.getElementById('hud'));
    el = {
      move: root.querySelector('.t-move'),
      aim: root.querySelector('.t-aim'),
      roll: root.querySelector('.t-roll'),
      orders: root.querySelector('.t-orders'),
      gear: root.querySelector('.t-gear'),
      full: root.querySelector('.t-full'),
      skills: root.querySelector('.t-skills'),
      abil: [...root.querySelectorAll('.t-abil')].map((b) => ({ b, ic: b.querySelector('.ic'), id: '', cd: -1 })),
    };
    if (!document.fullscreenEnabled) el.full.remove();
    mates = createMateMarks(root.querySelector('.t-mates'));
    for (const b of root.querySelectorAll('.t-btn')) (b.dataset.slot ? bindAbility : bindButton)(b);
    // Touch wording for the controls list in the pause menu.
    const binds = document.querySelector('#pause .binds');
    if (binds) {
      const t = document.createElement('table');
      t.className = 'binds t-binds';
      t.innerHTML = `<caption>Controls</caption>
        <tr><td>Move</td><td>Left thumb, anywhere on the left</td></tr>
        <tr><td>Draw and release</td><td>Hold on the right, lift to fire</td></tr>
        <tr><td>Aim</td><td>The nearest creature in sight, or drag to aim yourself</td></tr>
        <tr><td>Let a draw go</td><td>Slide the thumb back, then lift</td></tr>
        <tr><td>Dodge roll, slide</td><td>The two buttons on the right</td></tr>
        <tr><td>Abilities</td><td>The three round buttons: tap, or drag to aim</td></tr>
        <tr><td>Zoom the view</td><td>Pinch with two fingers on one side</td></tr>`;
      binds.after(t);
    }
    requestAnimationFrame(tick);
  }

  function bindButton(b) {
    const act = b.dataset.act;
    const up = (e) => {
      b.classList.remove('down');
      if (act === 'slide') src.slide = false;
      e.stopPropagation();
    };
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      b.classList.add('down');
      b.setPointerCapture?.(e.pointerId);
      if (act === 'full') return toggleFull();
      if (act === 'slide') src.slide = true;
      input.press(act, src);
    });
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // An ability button. A tap casts at the nearest creature in sight (the same help a
  // hold of the bow gets), or along the aim as it is when there is none. A drag from
  // the button aims first (the draw ring shows where) and the lift casts: the norm on
  // touch screens. The cast happens on the next simulation step, so the aim is set here,
  // on the lift, and step() leaves it alone for TOUCH.aimHold.
  function bindAbility(b) {
    const slot = +b.dataset.slot;
    const end = (e, fire) => {
      b.classList.remove('down');
      e.stopPropagation();
      if (!cast || cast.id !== e.pointerId) return;
      const c = cast;
      cast = null;
      if (!fire) return;
      if (c.aimed) src.aim(c.sx, c.sy, c.dist);
      else {
        const h = hunter?.();
        const near = h && TOUCH.autoAim ? autoTarget(h.pos.x, h.pos.z, targets?.()) : null;
        if (near) {
          input.toScreen(near.pos.x - h.pos.x, near.pos.z - h.pos.z, s2);
          src.aim(s2.x, s2.y, clamp(Math.hypot(near.pos.x - h.pos.x, near.pos.z - h.pos.z), 1.5, TOUCH.aimFar));
        }
      }
      sinceAim = 0;
      input.press(`ability${slot + 1}`, src);
    };
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      b.classList.add('down');
      b.setPointerCapture?.(e.pointerId);
      cast = { id: e.pointerId, ox: e.clientX, oy: e.clientY, aimed: false, sx: 0, sy: 0, dist: 0 };
      src.use();
    });
    b.addEventListener('pointermove', (e) => {
      if (!cast || cast.id !== e.pointerId) return;
      const dx = e.clientX - cast.ox;
      const dy = e.clientY - cast.oy;
      const len = Math.hypot(dx, dy);
      if (len <= TOUCH.aimDead) return;
      const t = Math.min(1, (len - TOUCH.aimDead) / (TOUCH.aimR - TOUCH.aimDead));
      cast.aimed = true;
      cast.sx = dx / len;
      cast.sy = -dy / len;
      cast.dist = TOUCH.aimNear + (TOUCH.aimFar - TOUCH.aimNear) * t;
    });
    b.addEventListener('pointerup', (e) => end(e, true));
    b.addEventListener('pointercancel', (e) => end(e, false));
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function toggleFull() {
    if (document.fullscreenElement) return document.exitFullscreen?.();
    document.documentElement
      .requestFullscreen?.({ navigationUI: 'hide' })
      .then(() => screen.orientation?.lock?.('landscape'))
      .catch(() => {});
  }

  // Shown while a finger is the device in use (always, where a finger is the main pointer).
  let shown = false;
  function show(v) {
    if (v === shown) return;
    shown = v;
    if (v && !root) build();
    body.classList.toggle('touch', v);
    if (!v) dropAll();
  }

  const place = (stick, x, y, kx, ky) => {
    stick.style.left = `${x}px`;
    stick.style.top = `${y}px`;
    stick.firstElementChild.style.transform = `translate(${kx}px, ${ky}px)`;
  };
  const rest = (stick) => {
    stick.classList.remove('on', 'cancel');
    stick.style.left = stick.style.top = '';
    stick.firstElementChild.style.transform = '';
  };

  function endMove() {
    move = null;
    src.moveX = src.moveY = 0;
    if (el.move) rest(el.move);
  }
  // fire: false drops the draw without an arrow.
  function endAim(fire) {
    if (!aim) return;
    if (!fire) input.press('cancelDraw', src);
    aim = null;
    sinceAim = 0;
    src.draw = false;
    if (el.aim) rest(el.aim);
  }
  function dropAll() {
    endMove();
    endAim(false);
    pinch = null;
    cast = null;
    pts.clear();
    src.slide = false;
  }

  function onDown(e) {
    if (e.pointerType !== 'touch') return;
    src.use();
    show(true);
    if (e.target !== canvas || blocked()) return;
    e.preventDefault();
    const side = e.clientX < innerWidth * TOUCH.split ? 'move' : 'aim';
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY, side });
    // A second finger on the same side as a stick is a pinch, not a second stick.
    const other = side === 'move' ? move : aim;
    if (pinch) return;
    if (other) {
      const a = pts.get(other.id);
      if (side === 'move') endMove();
      else endAim(false);
      pinch = { a: other.id, b: e.pointerId, d: Math.max(20, Math.hypot(e.clientX - a.x, e.clientY - a.y)) };
      return;
    }
    if (side === 'move') {
      move = { id: e.pointerId, ox: e.clientX, oy: e.clientY };
      el.move.classList.add('on');
      place(el.move, move.ox, move.oy, 0, 0);
    } else {
      aim = { id: e.pointerId, ox: e.clientX, oy: e.clientY, left: false, len: 0, sx: src.aimX, sy: src.aimY, dist: src.aimDist, d: src.aimDist, pull: 0, target: null };
      src.draw = true;
      src.aim(src.aimX, src.aimY); // hold the current direction until the thumb drags
      el.aim.classList.add('on');
      place(el.aim, aim.ox, aim.oy, 0, 0);
    }
  }

  function onMove(e) {
    const p = pts.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pinch && (e.pointerId === pinch.a || e.pointerId === pinch.b)) {
      const a = pts.get(pinch.a);
      const b = pts.get(pinch.b);
      const d = Math.max(20, Math.hypot(a.x - b.x, a.y - b.y));
      // Fingers apart: a closer view. The view scale is how much of the glade fits.
      zoomBy(pinch.d / d);
      pinch.d = d;
      return;
    }
    if (move && e.pointerId === move.id) {
      let dx = p.x - move.ox;
      let dy = p.y - move.oy;
      let len = Math.hypot(dx, dy);
      const R = TOUCH.stickR;
      if (len > R) {
        // The base trails a thumb that travels past the rim, so a turn is never far away.
        move.ox += (dx / len) * (len - R);
        move.oy += (dy / len) * (len - R);
        dx = p.x - move.ox;
        dy = p.y - move.oy;
        len = R;
      }
      const n = len / R;
      const m = n <= TOUCH.dead ? 0 : Math.min(1, (n - TOUCH.dead) / (1 - TOUCH.dead) / TOUCH.fullAt);
      src.moveX = len > 0 ? (dx / len) * m : 0;
      src.moveY = len > 0 ? (-dy / len) * m : 0;
      if (m > 0) src.use();
      place(el.move, move.ox, move.oy, dx, dy);
    } else if (aim && e.pointerId === aim.id) {
      let dx = p.x - aim.ox;
      let dy = p.y - aim.oy;
      let len = Math.hypot(dx, dy);
      const R = TOUCH.aimR;
      if (len > R) {
        aim.ox += (dx / len) * (len - R);
        aim.oy += (dy / len) * (len - R);
        dx = p.x - aim.ox;
        dy = p.y - aim.oy;
        len = R;
      }
      aim.len = len;
      if (len > TOUCH.aimDead) {
        aim.left = true;
        const t = (len - TOUCH.aimDead) / (R - TOUCH.aimDead);
        aim.sx = dx / len;
        aim.sy = -dy / len;
        aim.dist = TOUCH.aimNear + (TOUCH.aimFar - TOUCH.aimNear) * t;
        src.aim(dx, -dy, aim.dist);
      }
      el.aim.classList.toggle('cancel', aim.left && len <= TOUCH.aimDead);
      place(el.aim, aim.ox, aim.oy, dx, dy);
    }
  }

  function onUp(e) {
    if (!pts.delete(e.pointerId)) return;
    if (pinch && (e.pointerId === pinch.a || e.pointerId === pinch.b)) {
      // The finger that stays does nothing until it lifts too.
      pinch = null;
      return;
    }
    if (move && e.pointerId === move.id) endMove();
    else if (aim && e.pointerId === aim.id) endAim(e.type !== 'pointercancel' && !(aim.left && aim.len <= TOUCH.aimDead));
  }

  addEventListener('pointerdown', onDown, { passive: false });
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onUp);
  // A real mouse or keyboard on a laptop with a touch screen: put the sticks away.
  addEventListener('pointerdown', (e) => e.pointerType === 'mouse' && !MOBILE && show(false), true);
  addEventListener('keydown', (e) => e.isTrusted && !MOBILE && show(false), true);
  // iOS Safari: no page pinch, no double-tap zoom, no long-press menu.
  for (const t of ['gesturestart', 'gesturechange', 'dblclick']) addEventListener(t, (e) => shown && e.preventDefault(), { passive: false });
  addEventListener('blur', dropAll);
  addEventListener('visibilitychange', dropAll);

  // Taps on the few prompts that name a key: skip the warm-up, pick the next trial.
  addEventListener('click', (e) => {
    if (!shown) return;
    const t = e.target;
    if (t.closest?.('#warmup .skip')) input.press('confirm', src);
    const k = t.closest?.('.tier .keys kbd');
    if (k) input.press(k.previousElementSibling ? 'tierNext' : 'tierPrev', src);
  });

  // A phone held upright: pause, and ask for landscape (the card is CSS).
  const upright = typeof matchMedia === 'function' ? matchMedia('(orientation: portrait) and (max-width: 600px)') : null;
  upright?.addEventListener?.('change', () => upright.matches && shown && !blocked() && input.press('pause', src));

  function tick() {
    requestAnimationFrame(tick);
    if (!shown) return;
    if (blocked() && (move || aim || pinch)) dropAll();
    el.orders.classList.toggle('hide', !input.listens('order1') || !orders());
    el.gear.classList.toggle('hide', !input.listens('gear'));
    el.skills.classList.toggle('hide', !input.listens('skills'));
    // The ability buttons: each slot's icon, and a shade that opens as its cooldown runs.
    const kit = input.listens('ability1') ? abilities() : null;
    el.abil.forEach((a, i) => {
      a.b.classList.toggle('hide', !kit);
      if (!kit) return;
      const d = kit.def(i);
      if (a.id !== d.id) {
        a.id = d.id;
        a.ic.innerHTML = d.icon;
        a.b.setAttribute('aria-label', d.name);
      }
      const cd = Math.round((1 - kit.ready(i)) * 100) / 100;
      if (cd !== a.cd) {
        a.cd = cd;
        a.b.style.setProperty('--cd', cd);
        a.b.classList.toggle('wait', cd > 0);
      }
    });
    if (rollReady) el.roll.classList.toggle('wait', !rollReady());
    const idle = blocked();
    root.classList.toggle('idle', idle);
    body.classList.toggle('t-idle', idle);
  }

  // Once per simulation step, before the game reads its input: the aim the thumbs mean.
  function step(dt) {
    if (!shown) return;
    if (cast) {
      // An ability button is held: a drag from it is the aim, and the ring shows it.
      if (cast.aimed) src.aim(cast.sx, cast.sy, cast.dist);
      sinceAim = 0;
      return;
    }
    if (!aim) {
      // While the bow is down the aim follows the run, so the view leads where the
      // hunter is going and a roll goes that way. Not right after a shot: the arrow
      // leaves on the step after the thumb lifts, and it must fly where the thumb aimed.
      sinceAim += dt;
      if (sinceAim >= TOUCH.aimHold && (src.moveX || src.moveY) && !hunter?.()?.drawing) src.aim(src.moveX, src.moveY, TOUCH.restAim);
      return;
    }
    const h = hunter?.();
    const list = targets?.();
    if (!h || !list) return;
    let sx = aim.sx;
    let sy = aim.sy;
    let wantDist = aim.dist;
    let want = 0;
    if (!aim.left) {
      // No drag yet: aim at the nearest creature in sight, the ring on it.
      aim.target = TOUCH.autoAim ? autoTarget(h.pos.x, h.pos.z, list, aim.target) : null;
      if (aim.target) {
        const vx = aim.target.pos.x - h.pos.x;
        const vz = aim.target.pos.z - h.pos.z;
        wantDist = clamp(Math.hypot(vx, vz), 1.5, TOUCH.aimFar);
        input.toScreen(vx, vz, s2);
        const l = Math.hypot(s2.x, s2.y) || 1;
        sx = aim.sx = s2.x / l;
        sy = aim.sy = s2.y / l;
        aim.dist = wantDist;
      }
    } else {
      input.toGround(sx, sy, g2);
      if (TOUCH.assist > 0 && aim.len > TOUCH.aimDead) {
        ASSIST.assist = TOUCH.assist;
        ASSIST.assistCone = TOUCH.assistCone;
        ASSIST.assistRange = TOUCH.autoRange;
        const r = assistPull(g2.x, g2.z, h.pos.x, h.pos.z, list, aim.target, ASSIST);
        aim.target = r.target;
        want = r.pull;
        if (r.target) wantDist = clamp(r.dist, 1.5, TOUCH.aimFar);
      } else aim.target = null;
      aim.pull += (want - aim.pull) * (1 - Math.exp(-TOUCH.assistEase * dt));
      const ang = Math.atan2(g2.x, g2.z) + aim.pull;
      input.toScreen(Math.sin(ang), Math.cos(ang), s2);
      const l = Math.hypot(s2.x, s2.y) || 1;
      sx = s2.x / l;
      sy = s2.y / l;
    }
    aim.d += (wantDist - aim.d) * (1 - Math.exp(-10 * dt));
    src.aimX = sx;
    src.aimY = sy;
    src.aimDist = aim.d;
  }

  if (MOBILE) {
    body.classList.add('mobile');
    show(true);
  }

  return {
    get active() {
      return shown;
    },
    source: src,
    step,
    // Once per frame after the camera has moved: the teammate badges. `members` is
    // the party's heroes, or null with no party; `quiet` hides them (a menu, the end).
    hud(members, camera, quiet) {
      if (shown && mates) mates.update(members, camera, !quiet && !blocked());
    },
    gui(gui) {
      const f = gui.addFolder('Touch controls');
      f.add(TOUCH, 'stickR', 30, 100, 1);
      f.add(TOUCH, 'dead', 0, 0.4, 0.01);
      f.add(TOUCH, 'fullAt', 0.5, 1, 0.01);
      f.add(TOUCH, 'aimDead', 4, 40, 1);
      f.add(TOUCH, 'aimR', 40, 160, 1);
      f.add(TOUCH, 'aimNear', 1, 8, 0.1);
      f.add(TOUCH, 'aimFar', 4, 16, 0.1);
      f.add(TOUCH, 'restAim', 0, 8, 0.1);
      f.add(TOUCH, 'aimHold', 0, 1.5, 0.05).name('aim hold (s)');
      f.add(TOUCH, 'autoAim').name('hold aims at nearest');
      f.add(TOUCH, 'assist', 0, 1, 0.05).name('aim assist');
      f.add(TOUCH, 'assistCone', 2, 30, 0.5).name('assist cone (deg)');
      f.add(TOUCH, 'split', 0.3, 0.6, 0.01);
      f.add(TOUCH, 'haptics');
      f.add(MATES, 'on').name('teammate badges');
      return f.close();
    },
  };
}
