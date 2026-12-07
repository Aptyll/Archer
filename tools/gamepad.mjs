// Controller check: a fake standard gamepad drives the real game through the real
// Gamepad API path (navigator.getGamepads), and each rule of src/gamepad.js is
// compared with what happened: sticks, triggers, edges, aim mapping, aim assist,
// hand-over to and from the mouse, menus, rumble.
//
//   npm run build && node tools/gamepad.mjs [baseUrl]
//
// Needs the bot hook (window.__g with input and pads under ?test=1). Without it the
// script says so and exits 0. It exits 1 when a check fails. It checks rules and
// numbers. It cannot tell how a real thumbstick feels.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

let [base] = process.argv.slice(2);
let server = null;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4177, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}

// Runs before the page's own scripts: one fake pad the checks move by hand.
function fakePad() {
  const pad = (window.__pad = { connected: false, id: 'Fake Xbox Controller (STANDARD GAMEPAD)', mapping: 'standard', axes: [0, 0, 0, 0], buttons: new Array(17).fill(0), rumbles: [] });
  const snapshot = () => ({
    id: pad.id,
    index: 0,
    connected: true,
    mapping: pad.mapping,
    timestamp: performance.now(),
    axes: pad.axes.slice(),
    buttons: pad.buttons.map((v) => ({ pressed: v > 0.5, touched: v > 0, value: v })),
    vibrationActuator: { playEffect: (type, o) => (pad.rumbles.push({ type, ...o }), Promise.resolve('complete')) },
  });
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad.connected ? snapshot() : null, null, null, null] });
}

// Runs inside the page (play screen, ?test=1).
function suite() {
  const g = window.__g;
  if (!g || !g.pads || !g.input) return { skipped: 'window.__g.pads is missing (no controller support in this build)' };
  const { THREE, player, enemies, thorns, state, TUNE, camera, arrows, ARROW, input, pads, camRight, camFwd } = g;
  const PAD = pads.PAD;
  const pad = window.__pad;
  const DT = 1 / 60;
  const DEG = 180 / Math.PI;
  const B = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
  const results = [];
  const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail });
  const round = (x, n = 2) => Math.round(x * 10 ** n) / 10 ** n;
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      state.time += DT;
      g.step(DT);
    }
  };
  // One rendered frame's worth of pad reading, for the screens where the game does not step.
  const frame = (n = 1) => {
    for (let i = 0; i < n; i++) pads.frame(DT);
  };
  const neutral = () => {
    pad.axes = [0, 0, 0, 0];
    pad.buttons.fill(0);
  };
  const reset = (px = 0, pz = 0) => {
    neutral();
    g.clear();
    g.keys.clear();
    g.setMouseDown(false);
    player.pos.set(px, 0, pz);
    player.vel.set(0, 0, 0);
    player.hp = TUNE.maxHp;
    player.invuln = 1e9;
    player.dashCd = 0;
    player.nockT = 0;
    tick(30);
  };
  // Stick positions are given as the game sees them: right and up positive.
  const left = (x, y) => ((pad.axes[0] = x), (pad.axes[1] = -y));
  const right = (x, y) => ((pad.axes[2] = x), (pad.axes[3] = -y));
  const aim = () => input.read(0);
  // The aim's angle on screen (0 = right, counter-clockwise), and on the ground (atan2(x, z)).
  const screenAngle = () => {
    const a = aim();
    const s = input.toScreen(a.aimX, a.aimZ);
    return Math.atan2(s.y, s.x);
  };
  const groundAngle = () => {
    const a = aim();
    return Math.atan2(a.aimX, a.aimZ);
  };
  // Stick direction on screen that points along a ground direction.
  const stickToward = (dx, dz, mag = 1) => {
    const s = input.toScreen(dx, dz);
    const l = Math.hypot(s.x, s.y);
    right((s.x / l) * mag, (s.y / l) * mag);
  };
  const place = (type, x, z, props = {}) => Object.assign(g.spawn(type, x, z), { spawn: 1 }, props);

  // ---- The pad is found -------------------------------------------------
  pad.connected = true;
  frame();
  check('pad found', pads.count === 1 && input.sources.some((s) => s.kind === 'pad'), `pads ${pads.count}, sources ${input.sources.map((s) => s.kind).join(', ')}`);

  // ---- Left stick: analog run -------------------------------------------
  {
    reset();
    left(1, 0);
    tick(90);
    const full = Math.hypot(player.vel.x, player.vel.z);
    const along = (player.vel.x * camRight.x + player.vel.z * camRight.z) / (full || 1);
    check('left stick right runs screen-right at top speed', Math.abs(full - TUNE.topSpeed) < 0.15 && along > 0.999, `speed ${round(full)} of ${TUNE.topSpeed}, along screen-right ${round(along, 4)}`);
    reset();
    const half = PAD.moveDead + (PAD.moveOuter - PAD.moveDead) * 0.5;
    left(half, 0);
    tick(90);
    const hs = Math.hypot(player.vel.x, player.vel.z);
    check('half tilt runs at half speed', Math.abs(hs - TUNE.topSpeed * 0.5) < 0.2, `speed ${round(hs)} at stick ${round(half)}`);
    reset();
    left(PAD.moveDead * 0.8, 0);
    tick(30);
    check('inside the dead zone the hunter stands', Math.hypot(player.vel.x, player.vel.z) < 0.01, `speed ${round(Math.hypot(player.vel.x, player.vel.z), 3)}`);
  }

  // ---- Right stick: aim follows the screen direction ---------------------
  {
    reset();
    let worst = 0;
    const seen = [];
    for (const deg of [0, 45, 90, 135, 180, -135, -90, -45, 30, 60]) {
      right(Math.cos(deg / DEG), Math.sin(deg / DEG));
      tick(2);
      const err = Math.abs(wrap(screenAngle() - deg / DEG)) * DEG;
      worst = Math.max(worst, err);
      seen.push(round(screenAngle() * DEG, 1));
    }
    check('stick direction on screen is the aim direction on screen', aim().aiming && worst < 0.2, `worst error ${round(worst, 3)} deg over ${seen.length} directions`);
    // 45 degrees on screen is not 45 degrees on the ground under a tilted camera.
    right(Math.SQRT1_2, Math.SQRT1_2);
    tick(2);
    const a = aim();
    const gdeg = Math.atan2(a.aimX * camRight.x + a.aimZ * camRight.z, a.aimX * camFwd.x + a.aimZ * camFwd.z) * DEG;
    check('the camera pitch is taken out of the aim', Math.abs(gdeg - 45) > 2, `screen 45 deg is ${round(gdeg, 1)} deg from forward on the ground`);
    // A cursor that far in front of the hunter, where the ring is drawn.
    tick(30);
    const c = input.cursor;
    const v = new THREE.Vector3(player.pos.x + a.aimX * a.aimDist, ARROW.height, player.pos.z + a.aimZ * a.aimDist).project(camera);
    const ex = (v.x * 0.5 + 0.5) * innerWidth;
    const ey = (0.5 - v.y * 0.5) * innerHeight;
    check('the draw ring sits ahead of the hunter along the aim', Math.hypot(c.x - ex, c.y - ey) < 3 && Math.abs(a.aimDist - PAD.aimDist) < 0.05, `cursor ${round(c.x, 0)},${round(c.y, 0)} expected ${round(ex, 0)},${round(ey, 0)}, ${round(a.aimDist)} m ahead`);
  }

  // ---- Spring back: a stick snapping to centre does not turn the aim -----
  {
    reset();
    right(1, 0);
    tick(5);
    const before = screenAngle();
    // The stick flies back through a noisy direction on its way to centre.
    right(-0.2, 0.55);
    tick(1);
    right(0, 0);
    tick(1);
    g.pads.PAD.followFacing = false;
    tick(40);
    g.pads.PAD.followFacing = true;
    check('a stick springing back does not turn the aim', Math.abs(wrap(screenAngle() - before)) * DEG < 0.1, `aim moved ${round(Math.abs(wrap(screenAngle() - before)) * DEG, 2)} deg`);
  }

  // ---- Stick centred: hold while drawn, follow the facing otherwise ------
  {
    reset();
    right(0, 1);
    tick(5);
    const up = groundAngle();
    right(0, 0);
    pad.buttons[B.RT] = 1;
    left(1, 0);
    tick(Math.round((PAD.aimHold + 0.6) / DT));
    const held = Math.abs(wrap(groundAngle() - up)) * DEG;
    pad.buttons[B.RT] = 0;
    tick(1);
    check('centred stick holds the aim while the bow is drawn', held < 0.1, `aim moved ${round(held, 2)} deg while running sideways at full draw`);
    while (arrows.list.length) arrows.remove(0);
    tick(Math.round((PAD.aimHold + 0.8) / DT));
    const face = Math.abs(wrap(groundAngle() - player.yaw)) * DEG;
    const moveAng = Math.atan2(camRight.x, camRight.z);
    check('centred stick, bow down: the ring goes in front of the hunter', face < 0.5 && Math.abs(wrap(player.yaw - moveAng)) * DEG < 5, `aim is ${round(face, 2)} deg off the facing, facing ${round(Math.abs(wrap(player.yaw - moveAng)) * DEG, 1)} deg off the run`);
  }

  // ---- Triggers and bumpers: draw, release, hair release -----------------
  {
    const shoot = (btn, holdFor, releaseTo = 0) => {
      reset();
      right(0, 1);
      tick(3);
      const before = new Set(arrows.list);
      pad.buttons[btn] = 1;
      let n = 0;
      while (n++ < 900 && !holdFor()) tick();
      const draw = player.draw;
      const perfect = player.fullAge >= 0 && player.fullAge <= ARROW.perfectWindow;
      pad.buttons[btn] = releaseTo;
      tick(1);
      const a = arrows.list.find((x) => !before.has(x)) || null;
      pad.buttons[btn] = 0;
      return { a, draw, perfect, drawing: player.drawing };
    };
    const full = shoot(B.RT, () => player.draw >= 1 && player.fullAge >= 0);
    const dir = full.a ? Math.atan2(full.a.vel.x, full.a.vel.z) : 0;
    check('RT held to full and released fires a perfect arrow along the aim', full.a && full.perfect && Math.abs(wrap(dir - groundAngle())) * DEG < 0.5, full.a ? `draw ${round(full.draw)}, perfect ${full.perfect}, arrow ${round(Math.abs(wrap(dir - groundAngle())) * DEG, 2)} deg off the aim` : 'no arrow');
    const halfShot = shoot(B.RT, () => player.draw >= 0.5);
    check('RT released at half draw fires a half arrow', halfShot.a && halfShot.draw >= 0.5 && halfShot.draw < 0.6, halfShot.a ? `draw ${round(halfShot.draw)}` : 'no arrow');
    // RB is an ability button (the E slot), so it no longer draws the bow.
    reset();
    right(0, 1);
    tick(3);
    pad.buttons[B.RB] = 1;
    tick(20);
    const rbDraw = player.draw;
    pad.buttons[B.RB] = 0;
    tick(2);
    check('RB does not draw the bow (it is an ability button)', !(rbDraw > 0), `draw ${round(rbDraw)} after holding RB for 20 steps`);
    // Hair release: the trigger has only come back part of the way, still past "pressed".
    const back = 1 - PAD.hairRelease - 0.02;
    const hair = shoot(B.RT, () => player.draw >= 1 && player.fullAge >= 0, back);
    check('letting the trigger start back releases at once (hair release)', hair.a && back > PAD.triggerOn, hair.a ? `released at ${round(back)} travel, pressed threshold ${PAD.triggerOn}` : `no arrow at ${round(back)} travel`);
    // And it does not draw again until the trigger has been let up and pulled anew.
    pad.buttons[B.RT] = back;
    tick(20);
    const redraw = player.drawing;
    pad.buttons[B.RT] = 0;
    tick(2);
    check('a half-returned trigger does not start a new draw', !redraw, `drawing ${redraw} while resting at ${round(back)}`);
    // A light squeeze below the threshold does nothing.
    reset();
    pad.buttons[B.RT] = PAD.triggerOn - 0.05;
    tick(10);
    check('a trigger under the threshold does not draw', !player.drawing, `drawing ${player.drawing} at ${round(PAD.triggerOn - 0.05)}`);
  }

  // ---- Roll: an edge, buffered, never repeated by holding ----------------
  {
    for (const [name, btn] of [['LB', B.LB], ['A', B.A]]) {
      reset();
      left(0, 1);
      tick(20);
      pad.buttons[btn] = 1;
      tick(1);
      const started = player.rollAge >= 0;
      const along = player.rollDir.x * camFwd.x + player.rollDir.z * camFwd.z;
      tick(Math.round((TUNE.rollTime + TUNE.rollCooldown + 0.5) / DT));
      const again = player.rollAge >= 0 || player.dashCd > 0;
      check(`${name} rolls on the press, toward the left stick`, started && along > 0.99 && !again, `rolled ${started}, along the stick ${round(along, 3)}, rolled again while held ${again}`);
    }
    // One read is enough: a press that lasts a single frame still rolls.
    reset();
    pad.buttons[B.LB] = 1;
    tick(1);
    pad.buttons[B.LB] = 0;
    tick(1);
    check('a one-frame press is not lost', player.rollAge >= 0, `rolling ${player.rollAge >= 0}`);
    // Pressed during the cooldown's last moments: buffered like the Space key.
    reset();
    pad.buttons[B.LB] = 1;
    tick(1);
    pad.buttons[B.LB] = 0;
    tick(Math.round((TUNE.rollCooldown - TUNE.rollBuffer * 0.5) / DT));
    const waiting = player.rollAge < 0 && player.dashCd > 0;
    pad.buttons[B.LB] = 1;
    tick(1);
    pad.buttons[B.LB] = 0;
    tick(Math.round(TUNE.rollBuffer / DT) + 1);
    check('a roll pressed just before the cooldown ends is buffered', waiting && player.rollAge >= 0, `on cooldown at the press ${waiting}, rolling after ${player.rollAge >= 0}`);
  }

  // ---- Slide: held ------------------------------------------------------
  {
    reset(-6, 0);
    left(1, 0);
    tick(60);
    pad.buttons[B.LT] = 1;
    tick(3);
    const on = player.slideT >= 0;
    tick(10);
    pad.buttons[B.LT] = 0;
    tick(2);
    check('LT held slides, letting go ends it', on && player.slideT < 0, `sliding while held ${on}, after release ${player.slideT >= 0}`);
  }

  // ---- Aim assist -------------------------------------------------------
  {
    const cone = PAD.assistCone / DEG;
    const settle = () => tick(40);
    // Hunter at the centre, creature 14 m away straight "up" the glade.
    const setup = (seen = true) => {
      reset(0, 4);
      const e = place('small', player.pos.x + camFwd.x * 14, player.pos.z + camFwd.z * 14);
      tick(2);
      e.pos.set(player.pos.x + camFwd.x * 14, 0, player.pos.z + camFwd.z * 14);
      e.update = () => {};
      Object.defineProperty(e, 'seen', { get: () => seen, set() {}, configurable: true });
      return e;
    };
    const at = (offDeg) => {
      const a0 = Math.atan2(camFwd.x, camFwd.z) + offDeg / DEG;
      stickToward(Math.sin(a0), Math.cos(a0));
      return a0;
    };
    let e = setup();
    const toE = () => Math.atan2(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
    at(3);
    settle();
    const err3 = Math.abs(wrap(groundAngle() - toE())) * DEG;
    check('near a creature the aim is pulled part of the way', err3 < 3 - 0.5 && err3 > 0.3, `stick 3 deg off, aim ${round(err3)} deg off (assist ${PAD.assist}, cone ${PAD.assistCone} deg)`);
    check('the ring slides onto the held creature', Math.abs(aim().aimDist - Math.min(PAD.aimDistMax, 14)) < 0.2, `ring ${round(aim().aimDist)} m ahead, creature at 14 m, limit ${PAD.aimDistMax} m`);
    const raw = at(PAD.assistCone + 3);
    settle();
    const errOut = Math.abs(wrap(groundAngle() - raw)) * DEG;
    check('outside the cone the stick is raw', errOut < 0.05, `stick ${PAD.assistCone + 3} deg off, aim ${round(errOut, 3)} deg from the stick`);
    // Sweep the stick across the creature: the aim must always turn the same way.
    let last = -Infinity;
    let mono = true;
    let jump = 0;
    for (let d = -(PAD.assistCone + 2); d <= PAD.assistCone + 2; d += 0.25) {
      at(d);
      tick(20);
      const a1 = wrap(groundAngle() - toE()) * DEG;
      if (a1 < last - 1e-3) mono = false;
      if (last > -Infinity) jump = Math.max(jump, a1 - last);
      last = a1;
    }
    check('sweeping across a creature never turns the aim backward or snaps', mono && jump < 1, `monotonic ${mono}, largest step ${round(jump, 3)} deg per 0.25 deg of stick`);
    // The fog of war: a creature that is not shown gets no pull.
    e.dead = true;
    e = setup(false);
    const rawH = at(3);
    settle();
    const errH = Math.abs(wrap(groundAngle() - rawH)) * DEG;
    check('a creature hidden by the fog gets no pull', errH < 0.05, `aim ${round(errH, 3)} deg from the stick`);
    e.dead = true;
    // Assist off: raw.
    e = setup();
    const keep = PAD.assist;
    PAD.assist = 0;
    const raw0 = at(3);
    settle();
    const err0 = Math.abs(wrap(groundAngle() - raw0)) * DEG;
    PAD.assist = keep;
    check('assist 0 is the raw stick', err0 < 0.05, `aim ${round(err0, 3)} deg from the stick`);
    // The mouse never gets it: hand the aim back and aim 3 degrees off with the cursor.
    right(0, 0);
    tick(2);
    dispatchEvent(new PointerEvent('pointermove', { clientX: 300, clientY: 300, pointerType: 'mouse' }));
    dispatchEvent(new PointerEvent('pointermove', { clientX: 340, clientY: 340, pointerType: 'mouse' }));
    const a3 = toE() + 3 / DEG;
    const v = new THREE.Vector3(player.pos.x + Math.sin(a3) * 8, ARROW.height, player.pos.z + Math.cos(a3) * 8);
    for (let i = 0; i < 30; i++) {
      camera.updateMatrixWorld();
      const p = v.clone().project(camera);
      g.mouse.set(p.x, p.y);
      tick();
    }
    const before = new Set(arrows.list);
    g.fire(1, false);
    const arrow = arrows.list.find((x) => !before.has(x));
    const errM = arrow ? Math.abs(wrap(Math.atan2(arrow.vel.x, arrow.vel.z) - a3)) * DEG : 99;
    check('the mouse takes the aim back by moving, and gets no assist', !aim().aiming && errM < 0.3, `pad aiming ${aim().aiming}, arrow ${round(errM, 3)} deg from the cursor line`);
    // And any new press on the pad takes it again.
    pad.buttons[B.LB] = 1;
    tick(1);
    pad.buttons[B.LB] = 0;
    tick(1);
    check('a press on the pad takes the aim again', aim().aiming && input.device === 'pad', `pad aiming ${aim().aiming}, device ${input.device}`);
    e.dead = true;
  }

  // ---- Rumble -----------------------------------------------------------
  {
    reset();
    right(0, 1);
    tick(2);
    pad.rumbles.length = 0;
    pad.buttons[B.RT] = 1;
    let n = 0;
    while (n++ < 900 && !(player.draw >= 1 && player.fullAge >= 0)) tick();
    const tickN = pad.rumbles.length;
    pad.buttons[B.RT] = 0;
    tick(1);
    const rel = pad.rumbles.length - tickN;
    check('the perfect window and the release are felt in the hand', tickN === 1 && rel === 1 && pad.rumbles.every((r) => r.type === 'dual-rumble' && r.duration > 0), `${tickN} tick at full draw, ${rel} at release`);
    const keep = PAD.rumble;
    PAD.rumble = 0;
    pad.rumbles.length = 0;
    pad.buttons[B.LB] = 1;
    tick(2);
    pad.buttons[B.LB] = 0;
    tick(2);
    PAD.rumble = keep;
    check('rumble 0 is silent', pad.rumbles.length === 0, `${pad.rumbles.length} effects`);
  }

  // ---- Abilities: X, RB and Y cast what sits on Q, E and R ------------------
  if (g.abilities) {
    const ab = g.abilities;
    reset();
    for (const [i, id] of [[0, 'gust'], [1, 'bark'], [0, 'volley'], [1, 'pin'], [2, 'nova']]) ab.equip(i, id);
    player.abil.cd.fill(0);
    stickToward(1, 0);
    tick(5);
    const press = (btn) => {
      const was = { ...(state.tally || {}) };
      pad.buttons[btn] = 1;
      tick(2);
      pad.buttons[btn] = 0;
      tick(2);
      return Object.keys(state.tally || {}).filter((k) => k.startsWith('ability:') && state.tally[k] !== (was[k] || 0)).map((k) => k.slice(8)).join();
    };
    const x = press(B.X);
    const mid = arrows.list.filter((a) => a.ability === 'volley')[2];
    const off = mid ? Math.abs(wrap(Math.atan2(mid.vel.x, mid.vel.z) - groundAngle())) * DEG : 99;
    const rb = press(B.RB);
    const y = press(B.Y);
    check('X, RB and Y cast the abilities on Q, E and R, along the stick aim', x === 'volley' && rb === 'pin' && y === 'nova' && off < 0.5, `X cast ${x || 'nothing'}, RB ${rb || 'nothing'}, Y ${y || 'nothing'}; the volley flew ${round(off, 2)} deg off the aim`);
    const held = press(B.X);
    check('a button on cooldown casts nothing', held === '' && ab.cooldown(0) > 0, `X again cast ${held || 'nothing'}, cooldown ${round(ab.cooldown(0), 1)} s`);
    frame(2);
    const hint = [...document.querySelectorAll('.abil-bar .abil-slot kbd')].filter((k) => !('padHide' in k.dataset)).map((k) => k.textContent).join(' ');
    check('the ability icons name the pad buttons while the pad is in use', hint === 'X RB Y', `icons show "${hint}"`);
    // X no longer opens the gear screen during play (it does from the pause menu).
    check('X during play does not open the gear screen', !document.querySelector('.gear-ui:not(.hidden)') && !state.paused, `paused ${!!state.paused}`);

    // The skill book: R3 from the pause menu, the d-pad moves, A picks, B goes back.
    reset();
    for (const [i, id] of [[0, 'gust'], [1, 'bark'], [0, 'volley'], [1, 'pin'], [2, 'rain']]) ab.equip(i, id);
    const tap = (btn, n = 1) => {
      pad.buttons[btn] = 1;
      frame(1);
      pad.buttons[btn] = 0;
      frame(n);
    };
    tap(B.START, 2);
    const paused = state.paused;
    tap(B.R3, 2);
    const open = g.skillBook.open;
    const first = pads.focus.current ? pads.focus.current.className : '';
    // Walk the highlight to the Chain Shot card and press A: it goes to the chosen slot (Q).
    let found = false;
    const walk = (id) => {
      for (const dir of [B.DOWN, B.RIGHT, B.DOWN, B.LEFT]) {
        for (let n = 0; n < 12; n++) {
          if (pads.focus.current && pads.focus.current.dataset.id === id) return true;
          tap(dir);
        }
      }
      return !!(pads.focus.current && pads.focus.current.dataset.id === id);
    };
    found = walk('chain');
    tap(B.A, 2);
    const kit = ab.kit.join();
    tap(B.B, 2);
    const back = !g.skillBook.open && state.paused;
    tap(B.B, 2);
    check('R3 in the pause menu opens the skill book; the d-pad and A pick an ability; B returns', paused && open && /sb-slot/.test(first) && found && kit === 'chain,pin,rain' && back && !state.paused, `paused ${paused}, book open ${open}, highlight starts on "${first}", reached the Chain Shot card ${found}, kit ${kit}, B went back to the pause menu ${back}, then resumed ${!state.paused}`);
    for (const [i, id] of [[0, 'gust'], [1, 'bark'], [0, 'volley'], [1, 'pin'], [2, 'rain']]) ab.equip(i, id);
  }

  // ---- Zoom on the d-pad ------------------------------------------------
  {
    reset();
    const view = () => camera.right - camera.left;
    tick(60);
    const v0 = view();
    pad.buttons[B.DOWN] = 1;
    tick(2);
    pad.buttons[B.DOWN] = 0;
    tick(90);
    const out = view();
    pad.buttons[B.UP] = 1;
    tick(2);
    pad.buttons[B.UP] = 0;
    tick(90);
    check('d-pad down zooms out a step, up zooms back in', out > v0 * 1.05 && Math.abs(view() - v0) < v0 * 0.02, `view ${round(v0)} to ${round(out)} to ${round(view())}`);
  }

  // ---- Pause and resume -------------------------------------------------
  {
    reset();
    pad.buttons[B.START] = 1;
    frame(1);
    const paused = state.paused;
    frame(20); // still held: must not toggle back
    const stays = state.paused;
    pad.buttons[B.START] = 0;
    frame(2);
    pad.buttons[B.A] = 1;
    frame(1);
    const resumed = !state.paused;
    tick(3); // A is still down: it resumed, it must not also roll
    const rolled = player.rollAge >= 0;
    pad.buttons[B.A] = 0;
    tick(2);
    pad.buttons[B.A] = 1;
    tick(1);
    const rollsAfter = player.rollAge >= 0;
    pad.buttons[B.A] = 0;
    check('Start pauses once, A resumes without rolling', paused && stays && resumed && !rolled && rollsAfter, `paused ${paused}, still paused while held ${stays}, resumed ${resumed}, rolled on resume ${rolled}, rolls on the next press ${rollsAfter}`);
    // Sticks and triggers held in the pause menu do not reach the hunter.
    tick(60);
    pad.buttons[B.START] = 1;
    frame(1);
    pad.buttons[B.START] = 0;
    left(1, 0);
    pad.buttons[B.RT] = 1;
    frame(5);
    const src = input.sources.find((s) => s.kind === 'pad');
    const quiet = src.moveX === 0 && !src.draw;
    neutral();
    frame(2);
    pad.buttons[B.B] = 1;
    frame(1);
    pad.buttons[B.B] = 0;
    frame(1);
    check('the pause menu takes no gameplay input, B resumes', quiet && !state.paused, `pad quiet in the menu ${quiet}, paused after B ${state.paused}`);
  }

  // ---- Button screens: the d-pad moves a highlight, A presses it ---------
  {
    reset();
    tick(5);
    pad.buttons[B.START] = 1;
    frame(1);
    pad.buttons[B.START] = 0;
    frame(2);
    const first = pads.focus.current && pads.focus.current.id;
    pad.buttons[B.DOWN] = 1;
    frame(1);
    pad.buttons[B.DOWN] = 0;
    frame(1);
    const second = pads.focus.current && pads.focus.current.id;
    const run = state.runId;
    pad.buttons[B.A] = 1;
    frame(1);
    pad.buttons[B.A] = 0;
    frame(1);
    check('in the pause menu the d-pad moves the highlight and A presses it', first === 'resume' && second === 'restart2' && state.runId !== run && !state.paused, `highlight starts on #${first}, down goes to #${second}, A restarted the run ${state.runId !== run}`);
    tick(2);
    check('the highlight leaves with the menu', !pads.focus.current, `highlighted: ${pads.focus.current ? pads.focus.current.id || pads.focus.current.className : 'nothing'}`);
  }

  // ---- Unplugged mid-run -------------------------------------------------
  {
    reset();
    right(0, 1);
    tick(3);
    pad.connected = false;
    frame(1);
    const paused = state.paused;
    const back = !aim().aiming && pads.count === 0;
    pad.connected = true;
    frame(1);
    neutral();
    pad.buttons[B.START] = 1;
    frame(1);
    pad.buttons[B.START] = 0;
    frame(1);
    check('unplugging the pad in use pauses the run', paused && back && !state.paused, `paused ${paused}, aim back with the mouse ${back}, resumed with Start after plugging in ${!state.paused}`);
  }

  // ---- A pad the browser cannot map is left alone ------------------------
  {
    reset();
    pad.connected = false;
    frame(1);
    pad.mapping = '';
    pad.connected = true;
    pad.axes = [0, 0, -1, -1]; // triggers reported as axes at rest: the classic trap
    frame(2);
    tick(5);
    check('a pad without the standard mapping is ignored', pads.count === 0 && !aim().aiming, `pads ${pads.count}, aiming ${aim().aiming}`);
    pad.connected = false;
    frame(1);
    pad.mapping = 'standard';
    neutral();
    pad.connected = true;
    frame(1);
  }

  // ---- The end card: a late press does not restart ------------------------
  {
    reset();
    player.invuln = 0;
    player.hp = 1;
    const e = place('small', player.pos.x, player.pos.z + 0.3);
    pad.buttons[B.A] = 1; // mashing roll as the hunter dies
    let n = 0;
    while (n++ < 600 && !state.over) {
      pad.buttons[B.A] = n % 4 < 2 ? 1 : 0;
      player.invuln = 0;
      player.dashCd = 99;
      tick();
      frame();
    }
    const died = state.over;
    const run = state.runId;
    for (let i = 0; i < 30; i++) {
      pad.buttons[B.A] = i % 4 < 2 ? 1 : 0;
      frame();
    }
    check('pressing A as the hunter dies does not skip the end card', died && state.over && state.runId === run, `died ${died}, still on the end screen ${state.over}`);
    e.dead = true;
    neutral();
  }

  return { results };
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const results = [];
let skipped = null;
let crashed = null;

const open = async (query) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript(fakePad);
  await page.goto(base + query, { waitUntil: 'load' });
  return page;
};

// 1. Rules, in the play screen.
try {
  const page = await open('?test=1&warmup=0');
  await page.waitForFunction(() => window.__g && window.__sim, null, { timeout: 60000 });
  const out = await page.evaluate(suite);
  if (out.skipped) skipped = out.skipped;
  else results.push(...out.results);

  // The end card for real: once it is shown, A starts a new run.
  if (!skipped) {
    await page.waitForFunction(() => !document.getElementById('gameover').classList.contains('hidden'), null, { timeout: 10000 });
    // The pad is read once per drawn frame, and a frame can take longer than a press
    // on a slow software renderer. So wait until the pad has seen the card (its
    // highlight is on the restart button), then hold A until a frame has read it.
    await page.waitForFunction(() => document.querySelector('#restart.pad-focus'), null, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(700);
    const run = await page.evaluate(() => window.__g.state.runId);
    await page.evaluate(() => (window.__pad.buttons[0] = 1));
    await page.waitForFunction((was) => window.__g.state.runId !== was, run, { timeout: 10000 }).catch(() => {});
    await page.evaluate(() => (window.__pad.buttons[0] = 0));
    const after = await page.evaluate(() => ({ run: window.__g.state.runId, over: window.__g.state.over }));
    results.push({ name: 'on the end card, A starts a new run', pass: after.run !== run && !after.over, detail: `run ${run} to ${after.run}, over ${after.over}` });
  }
  await page.close();
} catch (e) {
  crashed = e.stack || e.message;
}

// 2. A fresh visit with a pad and no test hook: A begins from the title.
if (!skipped && !crashed) {
  try {
    const page = await open('');
    await page.waitForFunction(() => document.body.classList.contains('title'), null, { timeout: 60000 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      window.__pad.connected = true;
      window.__pad.buttons[0] = 1;
    });
    await page.waitForFunction(() => !document.body.classList.contains('title'), null, { timeout: 15000 }).catch(() => {});
    const began = await page.evaluate(() => !document.body.classList.contains('title'));
    await page.waitForTimeout(300);
    await page.evaluate(() => (window.__pad.buttons[0] = 0));
    // The press that begins must not also skip the warm-up (Enter does both jobs).
    const warm = await page.evaluate(() => !document.getElementById('warmup').classList.contains('hidden'));
    results.push({ name: 'A begins from the title and the warm-up still runs', pass: began && warm, detail: `title left ${began}, warm-up shown ${warm}` });
    // Hints name the pad's buttons while the pad is in use, and the keys again after.
    const hint = () => page.evaluate(() => [...document.querySelectorAll('#warmup kbd')].filter((k) => !('padHide' in k.dataset)).map((k) => k.textContent).join(' '));
    const padHint = await hint();
    await page.mouse.move(200, 200);
    await page.mouse.move(260, 260);
    await page.keyboard.press('F8');
    await page.waitForTimeout(400);
    const keyHint = await hint();
    results.push({ name: 'key hints show the pad while it is in use, the keys after', pass: /L stick/.test(padHint) && /W A S D/.test(keyHint), detail: `pad: "${padHint}", keyboard: "${keyHint}"` });
    await page.close();
  } catch (e) {
    crashed = e.stack || e.message;
  }
}

await browser.close();
if (server) await new Promise((res) => server.httpServer.close(res));

if (skipped) {
  console.log(`Controller checks skipped: ${skipped}.`);
  process.exit(0);
}
if (crashed) console.error(`CONTROLLER FAIL: the suite crashed: ${crashed}`);
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}\n      ${r.detail}`);
const failed = results.filter((r) => !r.pass);
if (errors.length) console.error(`Page errors during the run: ${errors.slice(0, 3).join(' | ')}`);
console.log(`\n${results.length - failed.length} of ${results.length} controller checks passed.`);
process.exit(failed.length || errors.length || crashed ? 1 : 0);
