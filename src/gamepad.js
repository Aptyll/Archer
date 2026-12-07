// Controllers (the browser's Gamepad API, standard mapping).
//
// Each physical pad is its own input source in src/input.js, so a second pad can
// drive a second hunter later. This module only turns sticks, triggers and buttons
// into what the input layer expects; it holds no game rules.
//
//   Left stick    move (analog)            Right stick   aim
//   RT            draw, release to shoot   LB or A       roll
//   LT or B       slide (hold)             Start         pause
//   D-pad up/down zoom                     R3, D-pad left, D-pad right: party orders 1, 2, 3
//   X, RB, Y      the abilities on Q, E, R (src/abilities.js). RB is the E slot because it
//                 can be pressed without taking the thumb off the aim stick.
//   Y             also skips the warm-up   View          a second player joins or leaves
//   Paused: X gear, R3 the skill book.
//
// Menus are already driven by keys (Esc, R, C, Q, E, Enter, the arrows), so in a menu
// a button sends that screen's key instead of a second code path per screen (MENU).
// Screens made of buttons (SCREENS) also get a highlight that the d-pad or left stick
// moves and A presses; key hints show the pad's buttons while a pad is in use
// (src/padui.js).
//
// Aim. The stick's direction on screen is mapped onto the ground with the camera's
// pitch taken out, so pointing the stick at a creature on screen aims at it. Centred,
// the aim holds while the bow is drawn; otherwise it follows the way the hunter faces
// after PAD.aimHold, so the draw ring sits in front of the hunter.
//
// Aim assist is a light pull: inside a narrow cone around a creature in sight the aim
// bends toward it by a fraction that fades to nothing at the cone's edge. Turning the
// stick always turns the aim the same way, it never snaps, and the mouse gets none.
// It only looks at creatures the fog of war shows.
//
// Timing. The Gamepad API has no button events, so pads are read once per rendered
// frame (and once per simulation step), and a press is an edge between two reads.
// Rolls and slides go through the same input buffer as the keyboard.

import { createPadFocus, createPadHints } from './padui.js';

export const PAD = {
  moveDead: 0.18, // left stick: below this it is centred
  moveOuter: 0.92, // left stick: full speed from here outward
  aimDead: 0.3, // right stick: below this it does not aim
  aimCollapse: 0.12, // ignore the stick while it springs back to centre (drop per read)
  aimHold: 0.35, // s the aim stays put after the stick is centred, then it follows the facing
  followFacing: true, // stick centred and bow not drawn: aim where the hunter faces
  aimDist: 6, // m from the hunter to the draw ring
  aimDistMin: 3, // the ring slides onto the creature the assist holds, within these
  aimDistMax: 14, // about the edge of the screen; the camera's look-ahead has its own cap
  aimDistEase: 10,
  assist: 0.5, // 0 = raw stick, 1 = on the creature at the cone's centre
  assistCone: 9, // degrees either side of the stick
  assistRange: 26, // m, the bow's full reach
  assistSticky: 2, // degrees a new creature must beat the held one by
  assistEase: 18, // how fast the pull changes (keeps a change of creature from jumping)
  triggerOn: 0.35, // trigger travel that counts as pressed
  triggerOff: 0.25, // and as released
  hairRelease: 0.3, // also released once it has come back this far from its deepest pull
  rumble: 1, // 0 turns vibration off
  navDelay: 0.35, // menus: s before a held direction repeats
  navRate: 0.11, // menus: s between repeats
  zoomRate: 0.12, // s between zoom steps while the d-pad is held
  overGrace: 0.4, // s the end card ignores buttons, so a late roll press does not restart
};

// Standard mapping button indices.
export const B = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const NB = 16;

// What a button sends in each screen: the key that screen already listens for.
const MENU = {
  title: { [B.A]: 'Enter', [B.START]: 'Enter' },
  wardrobe: { [B.A]: 'Enter', [B.B]: 'Escape', [B.START]: 'Escape', [B.Y]: 'r', [B.X]: ' ' },
  paused: { [B.A]: 'Escape', [B.B]: 'Escape', [B.START]: 'Escape', [B.VIEW]: 'r', [B.Y]: 'c', [B.X]: 'i', [B.LB]: 'q', [B.RB]: 'e', [B.R3]: 'k' },
  over: { [B.A]: 'r', [B.VIEW]: 'r', [B.Y]: 'c', [B.X]: 'i', [B.LB]: 'q', [B.RB]: 'e', [B.R3]: 'k' },
  gear: { [B.B]: 'Escape', [B.START]: 'Escape', [B.X]: 'i' },
  perks: {}, // the perk pick: d-pad and A only, it cannot be closed without a choice
  book: { [B.B]: 'Escape', [B.START]: 'Escape', [B.R3]: 'k' },
  // Y is two things: the R ability, and the warm-up's skip. The ability goes first: it
  // is locked while the warm-up runs, so the press that skips never also casts.
  play: { [B.START]: 'Escape', [B.Y]: ['ability3', 'confirm'], [B.X]: 'ability1', [B.RB]: 'ability2', [B.R3]: 'order1', [B.LEFT]: 'order2', [B.RIGHT]: 'order3', [B.VIEW]: 'join' },
};
// Presses the input layer has a name for, and the key that does the same.
const PRESS = {
  confirm: { name: 'confirm', key: 'Enter' },
  order1: { name: 'order1', key: '1' },
  order2: { name: 'order2', key: '2' },
  order3: { name: 'order3', key: '3' },
  join: { name: 'join', key: null }, // a second player joins or leaves (local co-op); no key does this
  ability1: { name: 'ability1', key: 'q' },
  ability2: { name: 'ability2', key: 'e' },
  ability3: { name: 'ability3', key: 'r' },
};
// Screens made of buttons: the element the highlight lives in, and where it starts.
// A presses the highlighted button; the key in MENU is what A does if there is none.
const SCREENS = {
  // The pause menu's list, or its open page (B goes back to the line that opened it).
  paused: { sel: '#pause.paged .pz-pane, #pause:not(.paged)', first: '.pz-item.was' },
  over: { sel: '#gameover', first: '#restart' },
  gear: { sel: '.gear-ui:not(.perk-ui)', first: '.chest-pick:not(.taken), .bag-item' },
  perks: { sel: '.perk-ui', first: '.perk-pick' },
  book: { sel: '.skillbook', first: '.sb-slot.on' },
};
const NAV_KEYS = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };

// Vibration per game event: [weak motor, strong motor, milliseconds], scaled by `k`.
const RUMBLE = {
  perfect: [0.45, 0, 40], // the perfect window opens: a tick in the hand
  release: [0.3, 0.55, 70],
  hurt: [0.6, 1, 190],
  roll: [0.25, 0.1, 50],
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const RAD = Math.PI / 180;

// Radial dead zone, rescaled so the stick starts at 0 just past it and reaches 1 at `outer`.
export function stick(x, y, dead, outer, out) {
  const mag = Math.hypot(x, y);
  if (mag < dead || mag === 0) return (out.x = 0), (out.y = 0), (out.mag = 0), out;
  const k = Math.min(1, (mag - dead) / Math.max(1e-3, outer - dead));
  out.x = (x / mag) * k;
  out.y = (y / mag) * k;
  out.mag = k;
  return out;
}

// The assist's pull, in radians to add to the aim's ground angle (atan2(x, z)).
// `targets` is any iterable of creatures ({ pos, r, dead, dying, seen }); `held` is the
// creature held on the previous call. Pure, so the check can call it with numbers.
export function assistPull(dx, dz, px, pz, targets, held = null, P = PAD) {
  const res = { pull: 0, target: null, dist: 0 };
  if (!(P.assist > 0) || !targets) return res;
  const cone = P.assistCone * RAD;
  const aim = Math.atan2(dx, dz);
  let best = cone;
  let bestErr = 0;
  for (const t of targets) {
    if (!t || t.dead || t.dying >= 0 || t.seen === false) continue;
    const vx = t.pos.x - px;
    const vz = t.pos.z - pz;
    const dist = Math.hypot(vx, vz);
    if (dist < 0.8 || dist > P.assistRange) continue;
    const err = wrap(Math.atan2(vx, vz) - aim);
    const score = Math.abs(err) - (t === held ? P.assistSticky * RAD : 0);
    if (Math.abs(err) < cone && score < best) {
      best = score;
      bestErr = err;
      res.target = t;
      res.dist = dist;
    }
  }
  if (res.target) {
    const x = bestErr / cone;
    res.pull = bestErr * Math.min(1, P.assist) * (1 - x * x);
  }
  return res;
}

// 'xbox' | 'ps' | 'nintendo', for the button names in key hints.
export function padFamily(id = '') {
  const s = id.toLowerCase();
  if (/054c|dualsense|dualshock|playstation|ps[345]/.test(s)) return 'ps';
  if (/057e|nintendo|switch|joy-con/.test(s)) return 'nintendo';
  return 'xbox';
}

// input   : src/input.js (addSource, press, listens, toGround, toScreen)
// hunter  : (slot) => { pos, yaw, drawing } for the hunter that slot drives
// targets : () => creatures the assist may pull toward
// mode    : () => 'title' | 'wardrobe' | 'gear' | 'paused' | 'over' | 'play' | anything else (buttons do nothing)
// zoom    : (notches) => void, negative zooms in
// notify  : (html) => void, a short banner
// sendKey : (key) => void, defaults to a key event on the focused element
export function createGamepads({ input, hunter, targets, mode, zoom, notify, sendKey }) {
  const pads = new Map(); // gamepad.index -> record
  const tmpS = { x: 0, y: 0, mag: 0 };
  const g2 = { x: 0, z: 0 };
  const s2 = { x: 0, y: 0 };
  const focus = createPadFocus();
  const hints = createPadHints({ input, active: () => latest(0) || latest() }); // the first player's pad names the buttons
  // The pad touched last, among all pads or among one slot's.
  const latest = (slot) => {
    let best = null;
    for (const rec of pads.values()) {
      if (slot !== undefined && (rec.src.slot || 0) !== slot) continue;
      if (rec.src.lastUsed > 0 && (!best || rec.src.lastUsed > best.src.lastUsed)) best = rec;
    }
    return best;
  };

  // A key goes to the focused element like a real one, so listeners that capture on
  // the window (the title, the wardrobe, the gear screen) see it before the game does.
  const tapKey =
    sendKey ||
    ((key) => {
      const target = document.activeElement || document.body;
      for (const type of ['keydown', 'keyup']) target.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }));
    });

  function add(gp) {
    const rec = {
      index: gp.index,
      id: gp.id,
      family: padFamily(gp.id),
      src: null,
      down: new Array(NB).fill(false),
      prev: new Array(NB).fill(false),
      stale: new Array(NB).fill(false),
      trig: { [B.LT]: { on: false, peak: 0, trough: 0 }, [B.RT]: { on: false, peak: 0, trough: 0 } },
      mode: null,
      modeT: 0,
      nav: { dir: null, t: 0 },
      zoomT: 0,
      moving: false,
      // Aim: stick direction on screen as last read, the ground direction it stands
      // for, and the assist's eased state.
      aim: { on: false, sx: 0, sy: 1, prevMag: 0, gx: 0, gz: 1, neutralT: 99, pull: 0, target: null, dist: PAD.aimDist },
    };
    rec.src = input.addSource('pad', { id: gp.index, feedback: (kind, k) => rumble(rec, kind, k) });
    rec.src.family = rec.family;
    pads.set(gp.index, rec);
    return rec;
  }

  function remove(rec) {
    const wasAiming = rec.src.aiming;
    pads.delete(rec.index);
    rec.src.remove();
    if (wasAiming) {
      // The pad in use went away mid-run: pause instead of leaving the hunter standing.
      if (mode() === 'play') input.press('pause');
      notify?.('Controller disconnected');
    }
  }

  // Trigger with hysteresis and a hair release: letting go counts as soon as the
  // trigger starts back, not when it reaches the top, so a perfect release is on time.
  function trigger(st, v) {
    if (st.on) {
      st.peak = Math.max(st.peak, v);
      if (v <= PAD.triggerOff || v <= st.peak - PAD.hairRelease) {
        st.on = false;
        st.trough = v;
      }
    } else {
      st.trough = Math.min(st.trough, v);
      if (v >= PAD.triggerOn && v >= st.trough + Math.min(PAD.hairRelease, PAD.triggerOn)) {
        st.on = true;
        st.peak = v;
      }
    }
    return st.on;
  }

  // Write the aim (ground direction plus the assist's pull) to the source, in screen space.
  function writeAim(rec, take) {
    const a = rec.aim;
    const ang = Math.atan2(a.gx, a.gz) + a.pull;
    input.toScreen(Math.sin(ang), Math.cos(ang), s2);
    const l = Math.hypot(s2.x, s2.y) || 1;
    if (take) rec.src.aim(s2.x / l, s2.y / l, a.dist);
    else {
      rec.src.aimX = s2.x / l;
      rec.src.aimY = s2.y / l;
      rec.src.aimDist = a.dist;
    }
  }
  const faceHunter = (a, h) => {
    a.gx = Math.sin(h.yaw);
    a.gz = Math.cos(h.yaw);
  };
  // Take the aim from the mouse (or another pad), starting where the hunter faces.
  function takeAim(rec) {
    const a = rec.aim;
    const h = hunter(rec.src.slot || 0);
    if (h) faceHunter(a, h);
    a.pull = 0;
    a.target = null;
    a.dist = PAD.aimDist;
    a.neutralT = 99;
    writeAim(rec, true);
  }

  function rumble(rec, kind, k = 1) {
    const r = RUMBLE[kind];
    // Only the pad in the player's hands: the one its slot used last, while a pad aims.
    if (!r || !(PAD.rumble > 0) || !rec.src.aiming || rec !== latest(rec.src.slot || 0)) return;
    const gp = navigator.getGamepads?.()[rec.index];
    const act = gp && gp.vibrationActuator;
    if (!act || !act.playEffect) return;
    const s = clamp(PAD.rumble * k, 0, 1);
    act.playEffect('dual-rumble', { duration: r[2], weakMagnitude: clamp(r[0] * s, 0, 1), strongMagnitude: clamp(r[1] * s, 0, 1) }).catch(() => {});
  }

  // Read every pad once: buttons, edges, sticks. Safe to call more than once per frame
  // (a second read sees no new edges). `dt` only runs the menu repeat timers.
  function sample(dt) {
    const list = navigator.getGamepads ? navigator.getGamepads() : [];
    const m = mode();
    for (const rec of pads.values()) rec.present = false;
    for (const gp of list) {
      // Only the standard mapping: on any other, the axes and buttons are in an
      // unknown order, and guessing would aim with a trigger.
      if (!gp || !gp.connected || gp.mapping !== 'standard') continue;
      const rec = pads.get(gp.index) || add(gp);
      rec.present = true;
      read(rec, gp, m, dt);
    }
    for (const rec of [...pads.values()]) if (!rec.present) remove(rec);
  }

  function read(rec, gp, m, dt) {
    const { down, prev, stale, src } = rec;
    // A button held across a change of screen does nothing until it is let go, so the
    // press that resumes the run does not also roll.
    if (m !== rec.mode) {
      for (let i = 0; i < NB; i++) if (down[i]) stale[i] = true;
      rec.mode = m;
      rec.modeT = 0;
      rec.nav.dir = null;
    }
    rec.modeT += dt;
    // `active`: something is held, the pad is the device in use. `fresh`: something new
    // was pressed or pushed, which also takes the aim from the mouse. A stick that is
    // merely still held does not take it back, so a bumped mouse loses to the next
    // press and a player who really went back to the mouse keeps it.
    let active = false;
    let fresh = false;
    for (let i = 0; i < NB; i++) {
      const b = gp.buttons[i];
      // An analog trigger reports `pressed` long before it is fully pulled, so its
      // travel is the value; `pressed` only stands in on pads that report no travel.
      const v = b ? b.value || (b.pressed ? 1 : 0) : 0;
      const raw = rec.trig[i] ? trigger(rec.trig[i], v) : v > 0.5;
      if (!raw) stale[i] = false;
      prev[i] = down[i];
      down[i] = raw && !stale[i];
      if (raw) active = true;
      if (down[i] && !prev[i]) fresh = true;
    }
    const edge = (i) => down[i] && !prev[i];

    const ls = stick(gp.axes[0] || 0, -(gp.axes[1] || 0), PAD.moveDead, PAD.moveOuter, tmpS);
    const lx = ls.x;
    const ly = ls.y;
    if (ls.mag > 0) active = true;
    if (ls.mag > 0 && !rec.moving) fresh = true;
    rec.moving = ls.mag > 0;

    // Right stick: only its direction matters. While it springs back to centre its
    // direction is noise, so a fast drop in travel is ignored.
    const rx = gp.axes[2] || 0;
    const ry = -(gp.axes[3] || 0);
    const rmag = Math.hypot(rx, ry);
    const a = rec.aim;
    a.on = rmag >= PAD.aimDead && rmag >= a.prevMag - PAD.aimCollapse;
    if (a.on) {
      a.sx = rx / rmag;
      a.sy = ry / rmag;
      active = fresh = true;
    }
    a.prevMag = rmag;

    if (active) src.use();
    if (fresh && !src.aiming) takeAim(rec);

    if (m === 'play') {
      src.moveX = lx;
      src.moveY = ly;
      src.draw = down[B.RT];
      src.slide = down[B.LT] || down[B.B];
      if (edge(B.LB) || edge(B.A)) input.press('roll', src);
      if (edge(B.LT) || edge(B.B)) input.press('slide', src);
      // Zoom: one step per press, repeating while held.
      const z = (down[B.UP] ? -1 : 0) + (down[B.DOWN] ? 1 : 0);
      if (z && zoom) {
        rec.zoomT -= dt;
        if (edge(B.UP) || edge(B.DOWN) || rec.zoomT <= 0) {
          zoom(z);
          rec.zoomT = PAD.zoomRate;
        }
      }
    } else {
      src.moveX = src.moveY = 0;
      src.draw = src.slide = false;
    }

    const keys = MENU[m];
    const scr = SCREENS[m];
    if (scr) focus.sync(document.querySelector(scr.sel), scr.first);
    if (keys && !(m === 'over' && rec.modeT < PAD.overGrace)) {
      if (scr && edge(B.A) && focus.press()) prev[B.A] = true; // spent: not also the key below
      for (let i = 0; i < NB; i++) if (keys[i] !== undefined && edge(i)) for (const what of [].concat(keys[i])) send(what, src);
    }
    if (scr) navigate(rec, lx, ly, dt, (dir) => focus.move(dir));
    else if (m === 'wardrobe') navigate(rec, lx, ly, dt, (dir) => tapKey(NAV_KEYS[dir]));
  }

  // A menu entry is a key, or the name of a press the input layer knows. A press that
  // nothing listens for yet (party orders) falls back to its key.
  function send(what, src) {
    const p = PRESS[what];
    if (p && input.listens(p.name)) input.press(p.name, src);
    else if (!p) tapKey(what);
    else if (p.key) tapKey(p.key);
  }

  // Menus that step with the arrow keys: d-pad or left stick, with key repeat.
  function navigate(rec, lx, ly, dt, go) {
    const d = rec.down;
    let dir = d[B.UP] ? 'up' : d[B.DOWN] ? 'down' : d[B.LEFT] ? 'left' : d[B.RIGHT] ? 'right' : null;
    if (!dir && Math.hypot(lx, ly) > 0.6) dir = Math.abs(lx) > Math.abs(ly) ? (lx > 0 ? 'right' : 'left') : ly > 0 ? 'up' : 'down';
    const nav = rec.nav;
    if (dir !== nav.dir) {
      nav.dir = dir;
      nav.t = PAD.navDelay;
      if (dir) go(dir);
    } else if (dir && (nav.t -= dt) <= 0) {
      nav.t = PAD.navRate;
      go(dir);
    }
  }

  // Aim for the simulation step: stick to ground, hold or follow the facing, assist.
  function aimStep(rec, dt) {
    const src = rec.src;
    const h = hunter(src.slot || 0);
    if (!h) return;
    if (!src.aiming) {
      // Slot 0: the mouse aims until this pad is touched again. A second player has
      // no mouse, so their pad always aims.
      if (!(src.slot > 0)) return;
      takeAim(rec);
    }
    const a = rec.aim;
    if (a.on) {
      input.toGround(a.sx, a.sy, g2);
      const l = Math.hypot(g2.x, g2.z) || 1;
      a.gx = g2.x / l;
      a.gz = g2.z / l;
      a.neutralT = 0;
    } else {
      a.neutralT += dt;
      if (PAD.followFacing && !h.drawing && a.neutralT >= PAD.aimHold) faceHunter(a, h);
    }
    let want = 0;
    let wantDist = PAD.aimDist;
    // The assist only works while the player is aiming: stick out, or bow drawn.
    if (PAD.assist > 0 && (a.on || h.drawing)) {
      const r = assistPull(a.gx, a.gz, h.pos.x, h.pos.z, targets?.(), a.target);
      a.target = r.target;
      want = r.pull;
      if (r.target) wantDist = clamp(r.dist, PAD.aimDistMin, PAD.aimDistMax);
    } else a.target = null;
    a.pull += (want - a.pull) * (1 - Math.exp(-PAD.assistEase * dt));
    a.dist += (wantDist - a.dist) * (1 - Math.exp(-PAD.aimDistEase * dt));
    writeAim(rec, false);
  }

  addEventListener('gamepadconnected', () => sample(0));
  addEventListener('gamepaddisconnected', () => sample(0));

  return {
    PAD,
    // Once per rendered frame, before anything else, in every screen.
    frame(dt) {
      sample(dt);
      if (!SCREENS[mode()]) focus.sync(null);
      hints.update();
    },
    // Once per simulation step, before the input layer is read.
    step(dt) {
      if (!pads.size) return; // frame() finds new pads; nothing to do without one
      sample(0);
      if (mode() !== 'play') return;
      for (const rec of pads.values()) aimStep(rec, dt);
    },
    // The pad last touched (for hints: which button names to show), or null.
    get active() {
      return latest();
    },
    get count() {
      return pads.size;
    },
    focus,
    hints,
    gui(gui) {
      const f = gui.addFolder('Controller');
      f.add(PAD, 'assist', 0, 1, 0.05).name('aim assist');
      f.add(PAD, 'assistCone', 2, 30, 0.5).name('assist cone (deg)');
      f.add(PAD, 'assistSticky', 0, 6, 0.5);
      f.add(PAD, 'assistEase', 4, 40, 1);
      f.add(PAD, 'aimDead', 0.05, 0.7, 0.01).name('aim dead zone');
      f.add(PAD, 'aimHold', 0, 1.5, 0.05).name('aim hold (s)');
      f.add(PAD, 'followFacing').name('ring follows facing');
      f.add(PAD, 'aimDist', 2, 12, 0.5).name('ring distance (m)');
      f.add(PAD, 'aimDistMax', 2, 20, 0.5);
      f.add(PAD, 'moveDead', 0.02, 0.5, 0.01).name('move dead zone');
      f.add(PAD, 'moveOuter', 0.6, 1, 0.01);
      f.add(PAD, 'triggerOn', 0.05, 0.9, 0.01);
      f.add(PAD, 'triggerOff', 0.02, 0.8, 0.01);
      f.add(PAD, 'hairRelease', 0.05, 1, 0.01).name('hair release');
      f.add(PAD, 'rumble', 0, 1, 0.05);
      f.close();
      return f;
    },
  };
}
