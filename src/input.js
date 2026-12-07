// The one device layer. Keyboard and mouse stay in main.js exactly as they were. Every
// other device (touch in src/touch.js, gamepads, a second player) registers a source
// here and writes what its player wants; main.js reads one merged answer per frame.
// Nothing in this file knows about the game, so a new device never edits main.js.
//
//   const src = input.addSource('touch');        // or ('pad', { id: gamepad.index, poll, feedback })
//   src.moveX, src.moveY     stick in screen space, right and up positive, length <= 1
//   src.aim(x, y, dist)      aim along a screen direction and take the aim from the mouse
//   src.draw, src.slide      held buttons
//   input.press('roll', src) edge events: roll, slide, pause, confirm, cancelDraw, order1..3,
//                            and any other name a device wants to send
//   input.on('roll', (slot, src) => ...)
//
// Slots: a source belongs to a player slot (0 unless set). Solo play is slot 0 only.

const sources = [];
const handlers = new Map();
const aimOwner = []; // per slot: the source that aimed last, or null while the mouse aims
const merged = [];
const views = []; // per slot: where that hunter is on screen, for the cursor
const cursors = [];
const cam = { rx: 1, rz: 0, fx: 0, fz: -1, sin: 1 };
const mid = (k) => (typeof window !== 'undefined' ? window[k] / 2 : 0);
const mouse = { x: mid('innerWidth'), y: mid('innerHeight'), fromX: 0, fromY: 0 };
const g = { x: 0, z: 0 };
const s = { x: 0, y: 0 };

// Screen direction (right, up) to the ground direction that looks like it on screen.
// The camera is tilted, so "up" on screen covers more ground than "right".
export function toGround(sx, sy, out = {}) {
  const f = sy / cam.sin;
  out.x = cam.rx * sx + cam.fx * f;
  out.z = cam.rz * sx + cam.fz * f;
  return out;
}
// Ground vector (world x, z) to screen space (right, up), in the same units.
export function toScreen(dx, dz, out = {}) {
  out.x = dx * cam.rx + dz * cam.rz;
  out.y = (dx * cam.fx + dz * cam.fz) * cam.sin;
  return out;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
const cursorOf = (slot) => (cursors[slot] ||= { x: mouse.x, y: mouse.y });

export const input = {
  sources,
  // The device used last: 'mouse' (keyboard and mouse), 'touch' or 'pad'. For hints.
  device: 'mouse',
  // Slot 0's aim in client pixels: the mouse, or the aim of the source that owns it.
  cursor: cursorOf(0),
  toGround,
  toScreen,

  addSource(kind, opts = {}) {
    const src = {
      kind,
      id: opts.id ?? 0,
      slot: opts.slot ?? 0,
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 1,
      aimDist: 6, // metres from the hunter to the aim point (camera look-ahead, cursor ring)
      draw: false,
      slide: false,
      lastUsed: 0,
      poll: opts.poll || null, // called at the top of every read (the Gamepad API is poll only)
      feedback: opts.feedback || null, // (kind, strength): rumble, vibration
      // True while this source owns its slot's aim. The mouse takes it back by moving.
      get aiming() {
        return aimOwner[src.slot] === src;
      },
      use() {
        src.lastUsed = now();
        if (!(src.slot > 0)) input.device = kind; // hints follow the first player's device
      },
      aim(x, y, dist) {
        const l = Math.hypot(x, y);
        if (l > 1e-6) {
          src.aimX = x / l;
          src.aimY = y / l;
        }
        if (dist !== undefined) src.aimDist = dist;
        if (aimOwner[src.slot] !== src) {
          aimOwner[src.slot] = src;
          mouse.fromX = mouse.x;
          mouse.fromY = mouse.y;
        }
        src.use();
      },
      // Hand the aim back to the mouse (a touch that ended, a pad that was unplugged).
      releaseAim() {
        if (aimOwner[src.slot] === src) aimOwner[src.slot] = null;
      },
      remove() {
        src.releaseAim();
        const i = sources.indexOf(src);
        if (i >= 0) sources.splice(i, 1);
      },
    };
    sources.push(src);
    return src;
  },

  // The camera's ground axes and pitch, once, so screen directions can be mapped.
  setCamera(camRight, camFwd, pitch) {
    cam.rx = camRight.x;
    cam.rz = camRight.z;
    cam.fx = camFwd.x;
    cam.fz = camFwd.z;
    cam.sin = Math.sin(pitch);
  },

  // One merged answer for a slot. Move and aim come back as ground vectors (world x, z).
  read(slot = 0) {
    const out = (merged[slot] ||= { moveX: 0, moveZ: 0, aiming: false, aimX: 0, aimZ: 1, aimDist: 6, draw: false, slideHeld: false, source: null });
    let best = 0;
    let mx = 0;
    let my = 0;
    out.draw = false;
    out.slideHeld = false;
    for (const src of sources) {
      if (src.slot !== slot) continue;
      if (src.poll) src.poll(src);
      const m = Math.hypot(src.moveX, src.moveY);
      if (m > best) {
        best = m;
        mx = src.moveX;
        my = src.moveY;
      }
      out.draw ||= src.draw;
      out.slideHeld ||= src.slide;
    }
    out.moveX = out.moveZ = 0;
    if (best > 1e-4) {
      toGround(mx, my, g);
      const k = Math.min(1, best) / Math.hypot(g.x, g.z);
      out.moveX = g.x * k;
      out.moveZ = g.z * k;
    }
    const owner = aimOwner[slot] || null;
    out.aiming = !!owner;
    out.source = owner;
    if (owner) {
      toGround(owner.aimX, owner.aimY, g);
      const l = Math.hypot(g.x, g.z) || 1;
      out.aimX = g.x / l;
      out.aimZ = g.z / l;
      out.aimDist = owner.aimDist;
    }
    return out;
  },

  on(name, fn) {
    if (!handlers.has(name)) handlers.set(name, []);
    handlers.get(name).push(fn);
    return () => handlers.get(name).splice(handlers.get(name).indexOf(fn), 1);
  },
  // True when something handles this press (touch.js shows a button only if so).
  listens: (name) => (handlers.get(name)?.length || 0) > 0,
  press(name, src = null) {
    src?.use();
    for (const fn of handlers.get(name) || []) fn(src ? src.slot : 0, src);
  },

  // Game to device: 'perfect', 'release', 'hurt', 'roll'. Sources that can, respond.
  feedback(kind, strength = 1, slot = 0) {
    for (const src of sources) if (src.slot === slot && src.feedback) src.feedback(kind, strength);
  },

  // Called by the game once a frame per hunter: where the hunter is on screen (client
  // pixels, at arrow height) and how many pixels a metre of screen space covers.
  view(px, py, pxPerUnit, slot = 0) {
    const v = (views[slot] ||= { px: 0, py: 0, k: 1 });
    v.px = px;
    v.py = py;
    v.k = pxPerUnit;
    const c = cursorOf(slot);
    const owner = aimOwner[slot];
    if (owner) {
      toGround(owner.aimX, owner.aimY, g);
      const l = Math.hypot(g.x, g.z) || 1;
      toScreen((g.x / l) * owner.aimDist, (g.z / l) * owner.aimDist, s);
      c.x = px + s.x * pxPerUnit;
      c.y = py - s.y * pxPerUnit;
    } else if (slot === 0) {
      c.x = mouse.x;
      c.y = mouse.y;
    }
    return c;
  },
  // Where a slot's hunter is on screen, as last reported by view().
  viewOf: (slot = 0) => views[slot] || null,
  cursorOf,
};

// The mouse takes the aim back when it is really used: a click, or a move of more
// than a few pixels (a resting mouse jitters). Touches are not the mouse. Keyboard
// keys do not change who aims.
if (typeof addEventListener === 'function') {
  const isMouse = (e) => e.pointerType !== 'touch';
  addEventListener('pointermove', (e) => {
    if (!isMouse(e)) return;
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    if (aimOwner[0] && Math.hypot(mouse.x - mouse.fromX, mouse.y - mouse.fromY) > 4) {
      aimOwner[0] = null;
      input.device = 'mouse';
    }
  });
  addEventListener('pointerdown', (e) => {
    if (!isMouse(e)) return;
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    aimOwner[0] = null;
    input.device = 'mouse';
  });
  addEventListener('keydown', (e) => {
    if (e.isTrusted) input.device = 'mouse';
  });
}
