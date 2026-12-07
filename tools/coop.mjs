// Two-hunter checks: a second player on the same device (src/coop.js).
// Many threads edit the player code in main.js, so this proves that the second hunter
// keeps working: it joins, moves and shoots on its own input slot, creatures hunt it,
// a fallen hunter is picked up by the other, the run ends when both are down, the one
// camera keeps both on screen, the fog of war sees for both, and leaving puts the solo
// game back exactly.
//
//   npm run build && node tools/coop.mjs [baseUrl]
//
// Needs the bot hook (window.__g with hunters, coop, party and input under ?test=1).
// Without it the script says so and exits 0. Exits 1 when a check fails or the page
// throws. It checks rules, never feel, and it cannot see a real controller: player 2
// is driven through a virtual input source, the same way a gamepad source is.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

let [base] = process.argv.slice(2);
let server = null;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4179, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}

// Runs inside the page (?test=1: no bots, no gear, so the rules are bare).
function suite() {
  const g = window.__g;
  if (!g || !g.coop || !g.hunters || !g.party || !g.input) return { skipped: 'window.__g has no coop, hunters, party or input (older build)' };
  const { THREE, keys, player, enemies, thorns, state, TUNE, camera, arrows, ARROW, hunters, coop, party, input } = g;
  const DT = 1 / 60;
  const v = new THREE.Vector3();
  const results = [];
  const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail });
  const round = (x, n = 2) => Math.round(x * 10 ** n) / 10 ** n;
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      state.time += DT;
      g.step(DT);
    }
  };
  const dist = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
  const onScreen = (h) => {
    camera.updateMatrixWorld();
    v.set(h.pos.x, 1, h.pos.z).project(camera);
    return Math.max(Math.abs(v.x), Math.abs(v.y));
  };
  const hold = () => {
    // Hold the wave director so nothing spawns on its own.
    state.phase = 'intermission';
    state.phaseT = 1e9;
    state.toSpawn = 0;
  };
  const reset = () => {
    if (g.flow && g.flow.holding) g.flow.skip();
    keys.clear();
    g.setMouseDown(false);
    for (const e of enemies) e.dead = true;
    for (const t of thorns) t.age = 99;
    while (arrows.list.length) arrows.remove(0);
    hold();
    hunters.forEach((h, i) => {
      h.pos.set(i ? 1.5 : -1.5, 0, 0);
      h.vel.set(0, 0, 0);
      h.hp = TUNE.maxHp;
      h.invuln = 1e9;
      h.dashCd = 0;
    });
    const s = coop.source;
    if (s) {
      s.moveX = s.moveY = 0;
      s.draw = s.slide = false;
    }
    tick(3);
  };
  const place = (type, x, z) => {
    const e = g.spawn(type, x, z);
    e.spawn = 1;
    return e;
  };

  // ---- Alone: nothing changed ----
  reset();
  check('Alone, there is one hunter and no party rules', hunters.length === 1 && !party.active && !coop.active, `${hunters.length} hunter(s), party active: ${party.active}`);

  // ---- Join ----
  const p2 = coop.join();
  const src = coop.source;
  reset();
  check(
    'A second hunter joins in its own input slot, with its own ranger',
    hunters.length === 2 && p2 === hunters[1] && p2.slot === 1 && src.slot === 1 && p2.rig !== player.rig && !!p2.rig.root.parent && party.active && party.members.length === 0,
    `${hunters.length} hunters, slot ${p2.slot}, own rig: ${p2.rig !== player.rig}, party rules on: ${party.active}, bots: ${party.members.length}`
  );
  check('Creatures are a little tougher for two hunters, less than for a party of three', party.hpMul() > 1 && party.hpMul() < 1.5, `health x${round(party.hpMul())}`);

  // ---- Each hunter answers only to its own device ----
  {
    reset();
    const a0 = player.pos.clone();
    const b0 = p2.pos.clone();
    src.moveX = 1; // stick right
    tick(40);
    const aMoved = player.pos.distanceTo(a0);
    const bMoved = p2.pos.distanceTo(b0);
    src.moveX = 0;
    tick(20);
    const b1 = p2.pos.clone();
    const a1 = player.pos.clone();
    keys.add('w');
    tick(40);
    keys.delete('w');
    check("Player 2's stick moves only player 2", bMoved > 2 && aMoved < 0.05, `player 2 moved ${round(bMoved)} m, player 1 moved ${round(aMoved)} m`);
    check("Player 1's keys move only player 1", player.pos.distanceTo(a1) > 2 && p2.pos.distanceTo(b1) < 0.3, `player 1 moved ${round(player.pos.distanceTo(a1))} m, player 2 moved ${round(p2.pos.distanceTo(b1))} m`);
  }

  // ---- Player 2 draws, aims with the stick and shoots ----
  {
    reset();
    const shots0 = state.shots;
    src.aim(1, 0); // screen right
    tick(2);
    src.draw = true;
    tick(Math.ceil((TUNE.drawTime + 0.5) / DT));
    const drawn = p2.draw;
    const p1Drawing = player.drawing;
    src.draw = false;
    tick(2);
    const a = arrows.list[arrows.list.length - 1];
    const dir = a ? new THREE.Vector3(a.vel.x, 0, a.vel.z).normalize() : null;
    const along = dir ? dir.dot(p2.aimDir) : 0;
    const alongRight = dir ? dir.dot(g.camRight) : 0;
    check(
      'Player 2 draws and shoots along their own aim',
      drawn >= 1 && !p1Drawing && a && a.by === p2 && along > 0.99 && alongRight > 0.99 && state.shots === shots0 + 1 && Math.hypot(a.pos.x - p2.pos.x, a.pos.z - p2.pos.z) < 3,
      a ? `draw ${round(drawn)}, arrow is player 2's: ${a.by === p2}, flies screen right: ${round(alongRight)}, player 1 drawing: ${p1Drawing}` : 'no arrow was fired'
    );
  }

  // ---- A roll press reaches the right hunter ----
  {
    reset();
    input.press('roll', src);
    tick(2);
    const r2 = p2.rollAge >= 0;
    const r1 = player.rollAge >= 0;
    tick(60);
    g.roll();
    tick(2);
    check('A roll press rolls the hunter whose device sent it', r2 && !r1 && player.rollAge >= 0 && !(p2.rollAge >= 0), `player 2 rolled: ${r2}, player 1 rolled with it: ${r1}`);
    tick(60);
  }

  // ---- Creatures hunt the second hunter too ----
  {
    reset();
    player.pos.set(-8, 0, 0);
    p2.pos.set(8, 0, 0);
    tick(2);
    const e = place('small', 11, 0);
    const d0 = Math.hypot(e.pos.x - p2.pos.x, e.pos.z - p2.pos.z);
    p2.invuln = 0;
    player.invuln = 0;
    let hit2 = false;
    for (let i = 0; i < 600 && !hit2; i++) {
      tick();
      if (p2.hp < TUNE.maxHp) hit2 = true;
    }
    const d1 = Math.hypot(e.pos.x - p2.pos.x, e.pos.z - p2.pos.z);
    check('A slime goes for the nearer hunter and hurts only them', hit2 && player.hp === TUNE.maxHp && d1 < d0, `player 2 health ${round(p2.hp)}, player 1 health ${round(player.hp)}, slime ${round(d0)} m then ${round(d1)} m from player 2`);
    e.dead = true;
  }

  // ---- Fog of war: both see for the party ----
  if (g.vision) {
    reset();
    player.pos.set(-10, 0, 0);
    p2.pos.set(10, 0, 0);
    tick(3);
    // Right beside each hunter (cover cannot stand between), and far from both.
    const near2 = g.vision.visibility(p2.pos.x + 0.4, p2.pos.z);
    const near1 = g.vision.visibility(player.pos.x - 0.4, player.pos.z);
    const between = g.vision.visibility(0, 14);
    check('Ground near either hunter is in sight, far ground is not', near2 > 0.9 && near1 > 0.9 && between < 0.1, `near player 2: ${round(near2)}, near player 1: ${round(near1)}, far from both: ${round(between)}`);
  }

  // ---- One camera keeps both on screen ----
  {
    reset();
    player.pos.set(-7, 0, 0);
    p2.pos.set(7, 0, 0);
    tick(120);
    const fit = Math.max(onScreen(player), onScreen(p2));
    // Walk apart for a long time: the leash has to stop them inside the widest view.
    keys.add('a');
    src.moveX = 1;
    tick(600);
    keys.delete('a');
    src.moveX = 0;
    tick(90);
    const apart = dist(player, p2);
    const far = Math.max(onScreen(player), onScreen(p2));
    const view = (camera.top - camera.bottom) / 2;
    check('Both hunters fit on screen when they spread out', fit < 0.95, `furthest hunter at ${round(fit)} of the half screen`);
    check('Walking apart never takes a hunter off screen', far < 0.98, `${round(apart)} m apart, furthest hunter at ${round(far)} of the half screen, view half-height ${round(view)}`);
  }

  // ---- Down, picked up, and the end of the run ----
  {
    reset();
    player.pos.set(-6, 0, 0);
    p2.pos.set(6, 0, 0);
    tick(2);
    p2.invuln = 0;
    p2.hp = 5;
    const e = place('small', 6.2, 0);
    for (let i = 0; i < 240 && !p2.downed; i++) tick();
    e.dead = true;
    const downed = p2.downed;
    const overWhenOneDown = state.over;
    // Player 1 far away: nobody picks player 2 up, and they stay down (no clock while a hunter stands).
    tick(Math.ceil(14 / DT));
    const stillDown = p2.downed && !state.over;
    // Player 1 walks over and stands close.
    player.pos.set(p2.pos.x - 0.8, 0, p2.pos.z);
    let t = 0;
    while (p2.downed && t < 6) {
      tick();
      t += DT;
    }
    check('A hunter at zero health goes down and the run goes on', downed && !overWhenOneDown && stillDown, `down: ${downed}, run over: ${overWhenOneDown}, still waiting after 14 s: ${stillDown}`);
    check('Standing next to a downed hunter picks them up', !p2.downed && p2.hp > 0 && Math.abs(t - 1.8) < 0.5, `back up after ${round(t)} s with ${round(p2.hp)} health`);

    // Both down: the run is lost. Player 2 falls first, then player 1.
    reset();
    player.pos.set(-6, 0, 0);
    p2.pos.set(6, 0, 0);
    tick(2);
    p2.invuln = 0;
    p2.hp = 1;
    const e2 = place('small', 6.2, 0);
    for (let i = 0; i < 240 && !p2.downed; i++) tick();
    e2.dead = true;
    const oneDown = p2.downed && !state.over;
    player.invuln = 0;
    player.hp = 1;
    const e1 = place('small', -6.2, 0);
    for (let i = 0; i < 240 && !state.over; i++) tick();
    e1.dead = true;
    check('The run ends when both hunters are down', oneDown && state.over, `one down, run goes on: ${oneDown}; both down, run over: ${state.over}`);
  }

  // ---- A new run keeps both hunters ----
  {
    document.querySelector('#restart')?.click();
    tick(3);
    hold();
    check('Restart puts both hunters back on their feet, side by side', hunters.length === 2 && !state.over && hunters.every((h) => h.hp === TUNE.maxHp && !h.downed) && dist(player, p2) > 1 && dist(player, p2) < 3, `${hunters.length} hunters, ${round(dist(player, p2))} m apart, health ${hunters.map((h) => h.hp).join(' and ')}`);
  }

  // ---- Leave: the solo game is back ----
  {
    reset();
    coop.leave();
    tick(3);
    const gone = hunters.length === 1 && !p2.rig.root.parent && !party.active && !coop.active;
    // Alone again, zero health ends the run at once (no down state without a party).
    player.invuln = 0;
    player.hp = 1;
    const e = place('small', player.pos.x + 0.3, player.pos.z);
    for (let i = 0; i < 240 && !state.over; i++) tick();
    e.dead = true;
    check('Leaving removes the second hunter and the solo rules return', gone && state.over && !player.downed, `one hunter: ${hunters.length === 1}, party rules off: ${!party.active}, solo death ends the run: ${state.over}`);
    document.querySelector('#restart')?.click();
    tick(3);
  }

  // ---- A controller's View button joins and leaves; unplugging it leaves too ----
  {
    hold();
    const pad = input.addSource('pad', { id: 7 });
    input.press('join', pad);
    tick(3);
    const joined = hunters.length === 2 && pad.slot === 1 && coop.source === pad;
    const h2 = hunters[1];
    const at = h2 ? h2.pos.clone() : null;
    const p1at = player.pos.clone();
    pad.moveY = 1; // stick up
    tick(30);
    pad.moveY = 0;
    const drives = joined && h2.pos.distanceTo(at) > 1.5 && player.pos.distanceTo(p1at) < 0.05;
    input.press('join', pad);
    tick(3);
    const left = hunters.length === 1 && pad.slot === 0;
    input.press('join', pad);
    tick(3);
    pad.remove();
    tick(3);
    check('View on a controller joins with it, and the same button leaves', joined && drives && left, `joined in slot 1: ${joined}, its stick drives player 2 only: ${drives}, left and back in slot 0: ${left}`);
    check('Unplugging player 2\'s controller takes their hunter out', hunters.length === 1 && !coop.active, `${hunters.length} hunter(s) after the controller was removed`);
  }

  // ---- The smoke hook still answers ----
  {
    const s = window.__sim(0.1);
    const fields = ['aim', 'wave', 'score', 'hp', 'enemies', 'over', 'kinds'];
    check('The test hook keeps its fields', fields.every((k) => k in s), fields.filter((k) => !(k in s)).join(', ') || 'all present');
  }
  return { results };
}

// With the party on: a second hunter takes one bot's place.
function partySlot() {
  const g = window.__g;
  if (!g || !g.coop || !g.party) return null;
  const DT = 1 / 60;
  const tick = (n) => {
    for (let i = 0; i < n; i++) {
      g.state.time += DT;
      g.step(DT);
    }
  };
  if (g.flow && g.flow.holding) g.flow.skip();
  tick(5);
  const solo = g.party.members.length;
  g.coop.join();
  tick(5);
  const duo = g.party.members.length;
  document.querySelector('#restart')?.click();
  tick(5);
  const duoNewRun = g.party.members.length;
  const role = g.party.members[0]?.role || '';
  g.coop.leave();
  document.querySelector('#restart')?.click();
  tick(5);
  return { solo, duo, duoNewRun, role, soloAgain: g.party.members.length, mul: g.party.hpMul() };
}

// The whole trial with two hunters from the first wave (?coop=1): every wave starts,
// spawns around the pair and can be cleared, level ten clears the trial, and the bird
// takes both to the next world.
function wholeRun() {
  const g = window.__g;
  if (!g || !g.hunters || typeof window.__killAll !== 'function') return null;
  const { state, hunters, enemies, TUNE } = g;
  const DT = 1 / 60;
  if (g.flow && g.flow.holding) g.flow.skip();
  let ticks = 0;
  let maxWave = 0;
  let spawned = 0;
  const seen = new Set();
  while (!state.over && !state.won && ticks < 60 * 60 * 20) {
    for (const h of hunters) {
      h.invuln = 1;
      h.hp = TUNE.maxHp;
    }
    state.time += DT;
    g.step(DT);
    ticks++;
    maxWave = Math.max(maxWave, state.wave);
    for (const e of enemies) if (!seen.has(e)) seen.add(e), spawned++;
    if (state.phase === 'fight' && state.toSpawn === 0 && enemies.length) window.__killAll();
  }
  // The trial is cleared and the run goes on: the bird carries both hunters to the next
  // world, where level 11 begins with both on their feet and apart from each other.
  let rode = 0;
  for (let i = 0; i < 60 * 60 && !state.over && !(state.wave === 11 && state.phase === 'fight'); i++) {
    for (const h of hunters) h.hp = TUNE.maxHp;
    state.time += DT;
    g.step(DT);
    ticks++;
    if (g.journey && g.journey.phase === 'lift') rode = Math.max(rode, hunters.filter((h) => h.rig.root.position.y > 1).length);
  }
  const apart = hunters.length > 1 ? Math.hypot(hunters[0].pos.x - hunters[1].pos.x, hunters[0].pos.z - hunters[1].pos.z) : 0;
  return { hunters: hunters.length, won: !!state.won, wave: maxWave, spawned, rode, next: state.wave, nextPhase: state.phase, apart: Math.round(apart * 10) / 10, minutes: Math.round((ticks * DT) / 6) / 10 };
}

// Runs before the page's own scripts: two fake standard gamepads behind the real
// Gamepad API, so the whole path from a button to a hunter is the game's own.
function fakePads() {
  const make = (index) => ({ index, connected: false, id: `Fake Controller ${index + 1} (STANDARD GAMEPAD)`, mapping: 'standard', axes: [0, 0, 0, 0], buttons: new Array(17).fill(0), rumbles: [] });
  const pads = (window.__pads = [make(0), make(1)]);
  const snapshot = (pad) => ({
    id: pad.id,
    index: pad.index,
    connected: true,
    mapping: pad.mapping,
    timestamp: performance.now(),
    axes: pad.axes.slice(),
    buttons: pad.buttons.map((v) => ({ pressed: v > 0.5, touched: v > 0, value: v })),
    vibrationActuator: { playEffect: (type, o) => (pad.rumbles.push({ type, ...o }), Promise.resolve('complete')) },
  });
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pads[0].connected ? snapshot(pads[0]) : null, pads[1].connected ? snapshot(pads[1]) : null, null, null] });
}

// Real controllers (src/gamepad.js): the two set-ups Noah asked for.
function controllers() {
  const g = window.__g;
  if (!g || !g.pads || !g.coop) return null;
  const { THREE, keys, player, enemies, state, TUNE, arrows, hunters, coop, input, pads } = g;
  const [padA, padB] = window.__pads;
  const DT = 1 / 60;
  const VIEW = 8;
  const RT = 7;
  const results = [];
  const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail });
  const round = (x, n = 2) => Math.round(x * 10 ** n) / 10 ** n;
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      state.time += DT;
      g.step(DT);
    }
  };
  const tap = (pad, b) => {
    pad.buttons[b] = 1;
    tick(2);
    pad.buttons[b] = 0;
    tick(2);
  };
  const calm = () => {
    if (g.flow && g.flow.holding) g.flow.skip();
    for (const e of enemies) e.dead = true;
    state.phase = 'intermission';
    state.phaseT = 1e9;
    state.toSpawn = 0;
    for (const pad of [padA, padB]) {
      pad.axes = [0, 0, 0, 0];
      pad.buttons.fill(0);
    }
    keys.clear();
    g.setMouseDown(false);
    hunters.forEach((h, i) => {
      h.pos.set(i ? 1.5 : -1.5, 0, 0);
      h.vel.set(0, 0, 0);
      h.hp = TUNE.maxHp;
      h.invuln = 1e9;
    });
    tick(20);
  };
  const srcOf = (pad) => input.sources.find((s) => s.kind === 'pad' && s.id === pad.index);

  // ---- One controller, and keyboard and mouse ----
  calm();
  padB.connected = true;
  pads.frame(DT);
  // The friend picks the controller up and wiggles a stick before joining.
  padB.axes[2] = 1;
  tick(5);
  padB.axes[2] = 0;
  tick(5);
  tap(padB, VIEW);
  const joined = hunters.length === 2 && srcOf(padB)?.slot === 1;
  const p2 = hunters[1];
  check('Keyboard and mouse with one controller: View on the controller brings in player 2', joined && !input.read(0).aiming, `hunters: ${hunters.length}, the controller's slot: ${srcOf(padB)?.slot}, the mouse aims for player 1: ${!input.read(0).aiming}`);
  if (joined) {
    calm();
    const a0 = player.pos.clone();
    const b0 = p2.pos.clone();
    padB.axes[1] = -1; // left stick up
    tick(40);
    padB.axes[1] = 0;
    const padMoved = [player.pos.distanceTo(a0), p2.pos.distanceTo(b0)];
    tick(20);
    const a1 = player.pos.clone();
    const b1 = p2.pos.clone();
    keys.add('d');
    tick(40);
    keys.delete('d');
    const keyMoved = [player.pos.distanceTo(a1), p2.pos.distanceTo(b1)];
    check('The controller moves player 2 and the keys move player 1, never the other', padMoved[1] > 2 && padMoved[0] < 0.05 && keyMoved[0] > 2 && keyMoved[1] < 0.3, `stick: player 1 ${round(padMoved[0])} m, player 2 ${round(padMoved[1])} m; keys: player 1 ${round(keyMoved[0])} m, player 2 ${round(keyMoved[1])} m`);

    // Player 2 aims with the right stick and shoots with the trigger; player 1 clicks.
    calm();
    const n0 = arrows.list.length;
    padB.axes[2] = 1; // right stick to screen right
    tick(10);
    padB.buttons[RT] = 1;
    tick(Math.ceil((TUNE.drawTime + 0.4) / DT));
    const p1Drew = player.drawing;
    padB.buttons[RT] = 0;
    tick(3);
    const shot = arrows.list[arrows.list.length - 1];
    const dir = shot ? new THREE.Vector3(shot.vel.x, 0, shot.vel.z).normalize() : null;
    const along = dir ? dir.dot(g.camRight) : 0;
    padB.axes[2] = 0;
    check("Right stick and trigger: player 2's arrow flies where their stick points", arrows.list.length === n0 + 1 && shot.by === p2 && along > 0.95 && !p1Drew, `arrows: ${arrows.list.length - n0}, player 2's: ${shot?.by === p2}, along screen right: ${round(along)}, player 1 drew too: ${p1Drew}`);
    check("Only player 2's controller shakes for player 2's shot", padB.rumbles.length > 0 && padA.rumbles.length === 0, `player 2's controller: ${padB.rumbles.length} effect(s), the other: ${padA.rumbles.length}`);
    calm();
    const n1 = arrows.list.length;
    g.setMouseDown(true);
    tick(Math.ceil((TUNE.drawTime + 0.4) / DT));
    const p2Drew = p2.drawing;
    g.setMouseDown(false);
    tick(3);
    const mine = arrows.list[arrows.list.length - 1];
    check("The mouse button shoots player 1's bow only", arrows.list.length === n1 + 1 && mine.by === player && !p2Drew, `arrows: ${arrows.list.length - n1}, player 1's: ${mine?.by === player}, player 2 drew too: ${p2Drew}`);

    tap(padB, VIEW);
    check('View again on that controller takes player 2 out', hunters.length === 1 && srcOf(padB)?.slot === 0, `hunters: ${hunters.length}, the controller's slot: ${srcOf(padB)?.slot}`);
  }

  // ---- Two controllers ----
  calm();
  padA.connected = true;
  pads.frame(DT);
  padA.axes[0] = 1; // player 1 is playing on the first controller
  tick(10);
  padA.axes[0] = 0;
  tick(5);
  tap(padB, VIEW);
  const two = hunters.length === 2 && srcOf(padB)?.slot === 1 && srcOf(padA)?.slot === 0;
  check('Two controllers: View on the second one brings in player 2, the first stays with player 1', two, `hunters: ${hunters.length}, slots: first ${srcOf(padA)?.slot}, second ${srcOf(padB)?.slot}`);
  if (two) {
    const q2 = hunters[1];
    calm();
    const a0 = player.pos.clone();
    const b0 = q2.pos.clone();
    padA.axes[0] = 1; // first controller right
    padB.axes[0] = -1; // second controller left
    tick(40);
    padA.axes[0] = padB.axes[0] = 0;
    const dxA = player.pos.clone().sub(a0).dot(g.camRight);
    const dxB = q2.pos.clone().sub(b0).dot(g.camRight);
    check('Each controller moves its own hunter', dxA > 2 && dxB < -2, `first controller right: player 1 ${round(dxA)} m; second controller left: player 2 ${round(dxB)} m`);
    // Both aim at once, in opposite directions.
    calm();
    padA.axes[2] = -1;
    padB.axes[2] = 1;
    tick(15);
    const aimA = player.aimDir.dot(g.camRight);
    const aimB = q2.aimDir.dot(g.camRight);
    padA.axes[2] = padB.axes[2] = 0;
    check('Each controller aims its own hunter', aimA < -0.95 && aimB > 0.95, `player 1 aims ${round(aimA)} along screen right, player 2 ${round(aimB)}`);
    // Unplug player 2's controller.
    padB.connected = false;
    tick(3);
    if (state.paused) input.press('pause'); // a controller that goes away mid-run pauses the game
    tick(3);
    check("Unplugging player 2's controller takes their hunter out and leaves player 1 playing", hunters.length === 1 && !coop.active && !!srcOf(padA), `hunters: ${hunters.length}, player 1's controller still there: ${!!srcOf(padA)}`);
  }
  return results;
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
async function open(query) {
  const page = await browser.newPage({ viewport: { width: 480, height: 300 }, deviceScaleFactor: 1 });
  await page.addInitScript(fakePads);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  // These scenarios make a hunter fall many times in one run, so the trial's limit on
  // pick-ups per run is lifted here. That limit has its own check (tools/rules.mjs).
  await page.goto(`${base}?${query}&rules=pickups:99`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.__sim === 'function', null, { timeout: 60000 });
  return page;
}
let out;
let slot = null;
let run = null;
let padChecks = null;
try {
  // One page at a time: the software renderer is slow, and idle pages still draw.
  const on = async (query, fn) => {
    const page = await open(query);
    const res = await page.evaluate(fn);
    await page.close();
    return res;
  };
  out = await on('test=1&seed=7', suite);
  if (!out.skipped) slot = await on('test=1&seed=7&party=1', partySlot);
  if (!out.skipped) padChecks = await on('test=1&seed=7', controllers);
  if (!out.skipped) run = await on('test=1&seed=7&coop=1', wholeRun);
} catch (e) {
  out = { crashed: e.message.split('\n')[0] };
}
await browser.close();
if (server) await new Promise((res) => server.httpServer.close(res));

if (out.skipped) {
  console.log(`Two-hunter checks skipped: ${out.skipped}.`);
  process.exit(0);
}
if (out.crashed) {
  console.error(`COOP FAIL: the suite crashed: ${out.crashed}`);
  process.exit(1);
}
if (slot) {
  out.results.push({
    name: 'With AI teammates, a second hunter takes one bot\'s place and the party stays at three',
    pass: slot.solo === 2 && slot.duo === 1 && slot.duoNewRun === 1 && slot.soloAgain === 2 && Math.abs(slot.mul - 1.5) < 1e-6,
    detail: `bots alone: ${slot.solo}, after the join: ${slot.duo}, next run: ${slot.duoNewRun} (${slot.role}), alone again: ${slot.soloAgain}`,
  });
}
if (padChecks) out.results.push(...padChecks);
if (run) {
  out.results.push({
    name: 'Two hunters can play the whole trial from level one to its clear',
    pass: run.hunters === 2 && run.won && run.wave === 10 && run.spawned > 40,
    detail: `${run.hunters} hunters from the start (?coop=1), reached level ${run.wave}, ${run.spawned} creatures, cleared: ${run.won}, ${run.minutes} simulated minutes`,
  });
  out.results.push({
    name: 'The bird carries both hunters to the next world',
    pass: run.rode === 2 && run.next === 11 && run.nextPhase === 'fight' && run.apart > 0.8,
    detail: `${run.rode} hunters in the air at take-off, then level ${run.next} (${run.nextPhase}), ${run.apart} m apart`,
  });
}
for (const r of out.results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}\n      ${r.detail}`);
const failed = out.results.filter((r) => !r.pass);
if (errors.length) console.error(`Page errors during the run: ${errors.slice(0, 3).join(' | ')}`);
console.log(`\n${out.results.length - failed.length} of ${out.results.length} two-hunter checks passed.`);
process.exit(failed.length || errors.length ? 1 : 0);
