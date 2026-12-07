// Worlds check: the run does not end at level ten. A bird carries the party to the next
// world, each world has its own objective, and the levels go on (11 to 20, 21 to 30, ...).
//
//   npm run build && node tools/worlds.mjs [baseUrl]
//
// Three scripted runs, each in a fresh page, all in simulated time:
//   flight   clear level 10: the clear is saved, the bird flies every phase in order,
//            nobody is hurt on the way, the world is swapped under the loading screen,
//            level 11 begins in the elder grove, and a restart puts the glade back
//   skip     Enter (the real key) skips to the loading screen, then to the ground
//   elder    the chop objective: the axe works only at the trunk, drawing the bow or a
//            hit rests it, creatures keep arriving, the cut ends the level, levels 11 to
//            20 pass with guardians on 14, 16, 18 and 20, the tree falls on level 20 and
//            clears the grove, the bird returns to a deeper glade for level 21, a fall
//            there ends the run on the end card, and a restart stands the tree up again
//
// It checks rules, not how any of it looks or feels. Needs window.__g under ?test=1.
// Exits 1 when a check fails or the page throws.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

let [base] = process.argv.slice(2);
let server = null;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4183, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}

// ---- Runs inside the page -------------------------------------------------------

function flight() {
  const g = window.__g;
  if (!g || !g.journey || typeof window.__killAll !== 'function') return { skipped: 'window.__g.journey or window.__killAll is missing in this build' };
  const { state, player, enemies, TUNE, journey } = g;
  const DT = 1 / 60;
  const tick = (keep = true) => {
    if (keep) player.hp = TUNE.maxHp;
    state.time += DT;
    g.step(DT);
  };
  const text = (sel) => (document.querySelector(sel) || {}).textContent || '';
  if (g.flow && g.flow.holding) g.flow.skip();
  const startWorld = g.stage.def.id;
  // Level ten, cleared with the kill hook.
  for (let i = 0; i < 60 * 240 && !state.won && !state.over; i++) {
    player.invuln = 1;
    tick();
    if (state.phase === 'fight' && state.toSpawn === 0 && enemies.length) window.__killAll();
  }
  const cleared = { won: !!state.won, level: state.wave, phase: state.phase, over: state.over };
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem('archer-trial') || 'null');
  } catch {
    saved = null;
  }
  // The flight, phase by phase.
  const phases = [];
  const at = {}; // what was true when each phase began
  let hurt = null;
  let lastWorld = startWorld;
  let swapIn = '';
  let highest = 0;
  let card = null;
  let barsOn = false;
  let hudHidden = false;
  for (let i = 0; i < 60 * 90 && !state.over; i++) {
    tick(false);
    const p = journey.phase;
    if (g.stage.def.id !== lastWorld) {
      lastWorld = g.stage.def.id;
      swapIn = p;
    }
    if (p && phases[phases.length - 1] !== p) {
      phases.push(p);
      at[p] = { active: journey.active, y: player.rig.root.position.y, world: g.stage.def.id, phase: state.phase };
      if (p === 'call') {
        // A slime at the hunter's feet for the whole wait: it must not be able to hurt.
        player.invuln = 0;
        player.shield = 0;
        player.hp = 50;
        g.spawn('small', player.pos.x + 0.4, player.pos.z);
      }
      if (p === 'board') hurt = 50 - player.hp;
      if (p === 'load') {
        barsOn = document.getElementById('journey').classList.contains('on');
        hudHidden = document.body.classList.contains('travel');
      }
    }
    if (p === 'lift') highest = Math.max(highest, player.rig.root.position.y);
    if (p === 'load' && !card && state.time > 0) card = { loading: document.getElementById('journey').classList.contains('loading'), eyebrow: text('.jr-eyebrow'), name: text('.jr-name'), levels: text('.jr-levels'), goal: text('.jr-goal'), how: text('.jr-how') };
    if (!p && phases.length) break;
  }
  if (card) card.loading = card.loading || document.getElementById('journey').classList.contains('loading');
  // On the ground in the new world: level 11 begins.
  for (let i = 0; i < 60 * 30 && !state.over && !(state.wave === 11 && state.phase === 'fight'); i++) tick();
  const after = {
    level: state.wave,
    phase: state.phase,
    world: g.stage.def.id,
    index: g.worldIndex(),
    y: player.rig.root.position.y,
    fromStart: Math.hypot(player.pos.x - g.stage.start.x, player.pos.z - g.stage.start.z),
    travel: document.body.classList.contains('travel'),
    bars: document.getElementById('journey').classList.contains('on'),
    fade: g.vision.fade,
    view: journey.view,
    active: journey.active,
    elder: !!g.elder,
    hud: text('#hud'),
  };
  // A restart from the next world: the run began in the glade, so the glade comes back.
  state.paused = true;
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' }));
  window.dispatchEvent(new KeyboardEvent('keyup', { key: 'r' }));
  state.paused = false;
  for (let i = 0; i < 30; i++) tick();
  const again = { world: g.stage.def.id, level: state.wave, won: !!state.won, y: player.rig.root.position.y, active: journey.active, over: state.over };
  return { startWorld, cleared, saved, phases, at, hurt, swapIn, highest, card, barsOn, hudHidden, after, again };
}

function skip() {
  const g = window.__g;
  if (!g || !g.journey) return null;
  const { state, player, enemies, TUNE, journey } = g;
  const DT = 1 / 60;
  const tick = () => {
    player.hp = TUNE.maxHp;
    state.time += DT;
    g.step(DT);
  };
  const enter = () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' }));
  };
  if (g.flow && g.flow.holding) g.flow.skip();
  for (let i = 0; i < 60 * 240 && !state.won && !state.over; i++) {
    player.invuln = 1;
    tick();
    if (state.phase === 'fight' && state.toSpawn === 0 && enemies.length) window.__killAll();
  }
  for (let i = 0; i < 60 * 30 && journey.phase !== 'land'; i++) tick();
  const before = journey.phase;
  let t = 0;
  enter();
  const first = journey.phase;
  for (let i = 0; i < 60 * 30 && journey.phase === 'load'; i++, t += DT) tick();
  const second = journey.phase;
  const loadTime = t;
  const world = g.stage.def.id;
  for (let i = 0; i < 12; i++) tick();
  enter();
  const third = journey.phase;
  tick();
  const down = { y: player.rig.root.position.y, active: journey.active, fromStart: Math.hypot(player.pos.x - g.stage.start.x, player.pos.z - g.stage.start.z) };
  for (let i = 0; i < 60 * 30 && !(state.wave === 11 && state.phase === 'fight'); i++) tick();
  return { before, first, second, third, loadTime, world, down, level: state.wave, phase: state.phase, flying: journey.flying };
}

function elder() {
  const g = window.__g;
  if (!g || !g.journey) return null;
  const { state, player, enemies, TUNE, journey, CHOP } = g;
  const DT = 1 / 60;
  const tick = (n = 1, keep = true) => {
    for (let i = 0; i < n; i++) {
      if (keep) player.hp = TUNE.maxHp;
      state.time += DT;
      g.step(DT);
    }
  };
  const secs = (s, keep) => tick(Math.round(s * 60), keep);
  if (g.flow && g.flow.holding) g.flow.skip();
  const tree = g.stage.elder;
  const first = { world: g.stage.def.id, tree: !!tree, index: g.worldIndex() };
  if (!tree) return { first };
  const atTrunk = () => {
    player.pos.set(tree.x, 0, tree.z - tree.r - 0.6);
    player.vel.set(0, 0, 0);
  };
  const away = () => {
    player.pos.set(tree.x, 0, tree.z - tree.r - 7);
    player.vel.set(0, 0, 0);
  };
  const quiet = () => window.__killAll();
  // Level 11 begins.
  away();
  for (let i = 0; i < 60 * 30 && !(state.phase === 'fight' && g.elder && g.elder.active); i++) tick();
  const el = g.elder;
  tick();
  first.index = g.worldIndex();
  first.level = state.wave;
  first.need = el.need;
  first.goal = state.goal ? { ...state.goal } : null;

  // 1. Away from the trunk nothing is cut. At the trunk the axe swings by itself.
  player.invuln = 1e9;
  const d0 = el.done;
  secs(3);
  const farCut = el.done - d0;
  atTrunk();
  const d1 = el.done;
  secs(4 * CHOP.stroke + 0.3);
  const nearCut = el.done - d1;
  const swinging = player.chop >= 0;

  // 2. Drawing the bow rests the axe; letting go picks it up again.
  const d2 = el.done;
  g.setMouseDown(true);
  secs(2.5);
  const drawCut = el.done - d2;
  const drawing = player.drawing;
  g.setMouseDown(false);
  secs(0.4);
  while (g.arrows.list.length) g.arrows.remove(0);
  atTrunk();
  const d3 = el.done;
  secs(3 * CHOP.stroke + 0.6);
  const resumeCut = el.done - d3;

  // 3. A hit knocks the axe down for a moment.
  quiet();
  secs(0.2);
  atTrunk();
  player.invuln = 0;
  player.shield = 0;
  const hp0 = player.hp;
  const slime = g.spawn('small', player.pos.x + 0.5, player.pos.z - 0.5);
  let hit = false;
  for (let i = 0; i < 60 * 10 && !hit; i++) {
    tick(1, false);
    hit = player.hp < hp0;
  }
  slime.dead = true;
  quiet();
  player.invuln = 1e9;
  tick(1, false);
  const d4 = el.done;
  const chopAtHit = player.chop;
  secs(CHOP.stagger * 0.8, false);
  const staggerCut = el.done - d4;

  // 4. Creatures keep arriving while the cut lasts.
  away();
  quiet();
  secs(0.5);
  const seen = new Set(enemies);
  let arrived = 0;
  for (let i = 0; i < 60 * 40 && arrived === 0; i++) {
    tick();
    for (const e of enemies) if (!seen.has(e)) seen.add(e), arrived++;
  }

  // 5. The cut ends the level, with creatures still about.
  atTrunk();
  el.done = el.need - 1;
  let alive = 0;
  for (let i = 0; i < 60 * 8 && state.phase === 'fight' && state.wave === 11; i++) {
    atTrunk();
    tick();
    alive = Math.max(alive, enemies.filter((e) => !(e.dying >= 0) && !e.dead).length);
  }
  const ended = { phase: state.phase, level: state.wave, alive, done: el.done, need: el.need };

  // 6. Levels 12 to 20: each needs more strokes, guardians on 14, 16, 18 and 20.
  away();
  const levels = [];
  let cur = null;
  let fallSeen = false;
  let crushed = -1;
  let stood = 0;
  for (let i = 0; i < 60 * 60 * 12 && !state.over && !journey.active; i++) {
    tick();
    if (state.phase === 'fight' && (!cur || cur.level !== state.wave)) {
      cur = { level: state.wave, need: el.need, guardian: '', t: 0 };
      levels.push(cur);
    }
    if (state.phase === 'fight' && cur) {
      cur.t += DT;
      for (const e of enemies) if (e.guardian) cur.guardian = e.guardian.name;
      // Everything due has arrived (a guardian too): the cut is finished by hand.
      if (state.toSpawn === 0 && cur.t > 4 && el.active && !el.cutDone()) el.done = el.need;
    }
    if (el.falling >= 0 && !fallSeen) {
      fallSeen = true;
      stood = enemies.filter((e) => !(e.dying >= 0) && !e.dead).length;
    }
    if (el.fallen && crushed < 0) crushed = enemies.filter((e) => !(e.dying >= 0) && !e.dead).length;
  }
  const felled = { fallSeen, fallen: !!el.fallen, stood, crushed, level: state.wave, phase: state.phase, flight: journey.active };
  const to = { name: (document.querySelector('.jr-name') || {}).textContent || '', levels: (document.querySelector('.jr-levels') || {}).textContent || '' };

  // 7. The bird again: back to the glade, one world deeper, level 21.
  for (let i = 0; i < 60 * 90 && !state.over && !(state.wave === 21 && state.phase === 'fight'); i++) tick();
  for (let i = 0; i < 60 * 20 && !enemies.some((e) => e.typeId === 'boar' && !e.guardian); i++) tick();
  const boar = enemies.find((e) => e.typeId === 'boar' && !e.guardian);
  const fresh = g.spawn('boar', 0, 12);
  const deeper = { level: state.wave, phase: state.phase, world: g.stage.def.id, index: g.worldIndex(), elder: !!g.elder, boarHp: boar ? boar.maxHp : 0, y: player.rig.root.position.y };
  fresh.dead = true;

  // 8. A fall out here ends the run on the end card, which says how far it went.
  quiet();
  player.invuln = 0;
  player.shield = 0;
  player.hp = 1;
  g.spawn('small', player.pos.x + 0.4, player.pos.z);
  for (let i = 0; i < 60 * 12 && !state.over; i++) tick(1, false);
  const fell = { over: state.over, level: state.wave };

  return { first, farCut, nearCut, swinging, drawCut, drawing, resumeCut, hit, chopAtHit, staggerCut, arrived, ended, levels, felled, to, deeper, fell, stroke: CHOP.stroke, base: CHOP.base, grow: CHOP.grow };
}

// After the fall in `elder`: the end card (real time), then a restart.
function afterFall() {
  const g = window.__g;
  const { state, player, TUNE } = g;
  const el = document.getElementById('gameover');
  const card = { shown: el && !el.classList.contains('hidden'), text: el ? el.textContent.replace(/\s+/g, ' ') : '' };
  document.querySelector('#restart')?.click();
  for (let i = 0; i < 30; i++) {
    player.hp = TUNE.maxHp;
    state.time += 1 / 60;
    g.step(1 / 60);
  }
  const e = g.elder;
  return { card, again: { world: g.stage.def.id, over: state.over, tree: !!e && !e.fallen && e.falling < 0, progress: e ? e.progress : -1, level: state.wave } };
}

// ---- Driver -----------------------------------------------------------------------

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
async function open(query) {
  const context = await browser.newContext({ viewport: { width: 480, height: 300 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${query}: ${e.message}`));
  await page.goto(`${base}?test=1&seed=7&${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.__sim === 'function', null, { timeout: 60000 });
  return { page, context };
}

let A = null;
let B = null;
let C = null;
let D = null;
let crashed = '';
try {
  let s = await open('wave=10');
  A = await s.page.evaluate(flight);
  await s.context.close();
  if (!A.skipped) {
    s = await open('wave=10');
    B = await s.page.evaluate(skip);
    await s.context.close();
    s = await open('world=2');
    C = await s.page.evaluate(elder);
    if (C && C.fell && C.fell.over) {
      await s.page
        .waitForFunction(() => {
          const el = document.getElementById('gameover');
          return el && !el.classList.contains('hidden');
        }, null, { timeout: 8000 })
        .catch(() => {});
      D = await s.page.evaluate(afterFall);
    }
    await s.context.close();
  }
} catch (e) {
  crashed = e.message.split('\n')[0];
}
await browser.close();
if (server) await new Promise((res) => server.httpServer.close(res));

if (A && A.skipped) {
  console.log(`Worlds check skipped: ${A.skipped}.`);
  process.exit(0);
}
if (crashed) {
  console.error(`WORLDS FAIL: a run crashed: ${crashed}`);
  if (errors.length) console.error(`Page errors: ${errors.slice(0, 3).join(' | ')}`);
  process.exit(1);
}

const results = [];
const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail });
const r1 = (x) => Math.round(x * 10) / 10;
const ORDER = ['call', 'land', 'board', 'lift', 'load', 'arrive', 'alight', 'leave'];

// ---- flight
{
  const rec = A.saved && A.saved.tiers && A.saved.tiers[1];
  check('Clearing level ten clears the trial, saves it and does not end the run', A.cleared.won && A.cleared.level === 10 && !A.cleared.over && A.cleared.phase === 'travel' && rec && rec.clears >= 1 && A.saved.unlocked >= 2, `cleared ${A.cleared.won} on level ${A.cleared.level}, run over ${A.cleared.over}, phase "${A.cleared.phase}", record: ${rec ? `clears ${rec.clears}, unlocked tier ${A.saved.unlocked}` : 'none'}`);
  check('The bird flies every part of the journey in order', A.phases.join() === ORDER.join(), `phases: ${A.phases.join(', ') || 'none'}`);
  check('Nothing can hurt the party while the bird has it', A.hurt === 0, `a slime at the hunter's feet from the call to the boarding took ${A.hurt} health`);
  check('The hunter rides: on the bird at take-off, well above the ground', A.at.lift && A.at.lift.y > 1 && A.highest > 8, `height at take-off ${A.at.lift ? r1(A.at.lift.y) : '?'} m, highest ${r1(A.highest)} m`);
  check('The world is swapped under the loading screen', A.swapIn === 'load' && A.at.lift && A.at.lift.world === A.startWorld && A.at.arrive && A.at.arrive.world === 'elder', `swapped during "${A.swapIn}"; ${A.startWorld} at take-off, ${A.at.arrive ? A.at.arrive.world : '?'} on arrival`);
  check('The loading screen names the next world, its levels and its objective', A.card && A.card.loading && /World 2/i.test(A.card.eyebrow) && A.card.name === 'The Elder Tree' && /11 to 20/.test(A.card.levels) && A.card.goal.length > 3 && A.card.how.length > 3 && A.barsOn && A.hudHidden, A.card ? `"${A.card.eyebrow}" / "${A.card.name}" / "${A.card.levels}" / "${A.card.goal}" / "${A.card.how}"` : 'no loading card seen');
  check('Level 11 begins in the elder grove with the hunter on the ground and the play view back', A.after.level === 11 && A.after.phase === 'fight' && A.after.world === 'elder' && A.after.index === 1 && A.after.elder && Math.abs(A.after.y) < 0.05 && !A.after.travel && !A.after.bars && A.after.fade === 1 && A.after.view === 1 && !A.after.active && /Level\s*11/i.test(A.after.hud), `level ${A.after.level} (${A.after.phase}) in ${A.after.world}, hunter height ${r1(A.after.y)}, ${r1(A.after.fromStart)} m from the start mark, fog back ${A.after.fade === 1}, view ${A.after.view}, bars off ${!A.after.bars}`);
  check('A restart from the next world puts the glade back', A.again.world === A.startWorld && !A.again.won && !A.again.active && !A.again.over && Math.abs(A.again.y) < 0.05 && A.again.level <= 10, `world ${A.again.world}, level ${A.again.level}, cleared flag ${A.again.won}`);
}
// ---- skip
if (B) {
  check('Enter skips the flight to the loading screen', B.before === 'land' && B.first === 'load' && B.loadTime < 1.6 && B.world === 'elder', `"${B.before}" then Enter: "${B.first}", ${r1(B.loadTime)} s of loading, world ${B.world}`);
  check('Enter on arrival puts everyone down at once', B.second === 'arrive' && B.third === 'leave' && Math.abs(B.down.y) < 0.05 && !B.down.active && B.down.fromStart < 2.5 && B.level === 11 && B.phase === 'fight', `"${B.second}" then Enter: "${B.third}", hunter height ${r1(B.down.y)}, ${r1(B.down.fromStart)} m from the start mark, then level ${B.level} (${B.phase})`);
}
// ---- elder
if (C && C.first && C.first.tree) {
  check('World two starts at level 11 with the elder tree to fell', C.first.world === 'elder' && C.first.index === 1 && C.first.level === 11 && C.first.need === C.base + C.grow && C.first.goal && C.first.goal.total === C.first.need, `world ${C.first.world}, level ${C.first.level}, ${C.first.need} strokes for the first cut`);
  check('The axe works only at the trunk', C.farCut === 0 && C.nearCut >= 3 && C.nearCut <= 5 && C.swinging, `3 s away: ${C.farCut} strokes; ${r1(4 * C.stroke + 0.3)} s at the trunk: ${C.nearCut} strokes`);
  check('Drawing the bow rests the axe, letting go picks it up', C.drawing && C.drawCut === 0 && C.resumeCut >= 2, `2.5 s with the bow drawn: ${C.drawCut} strokes; after: ${C.resumeCut}`);
  check('A hit knocks the axe down', C.hit && C.staggerCut === 0 && !(C.chopAtHit >= 0), `hit landed ${C.hit}, strokes in the moment after: ${C.staggerCut}`);
  check('Creatures keep arriving while the cut lasts', C.arrived > 0, `${C.arrived} arrived after the grove was emptied`);
  check('Cutting through ends the level, creatures or not', C.ended.level === 11 && C.ended.phase !== 'fight' && C.ended.alive > 0 && C.ended.done >= C.ended.need, `level ${C.ended.level} is "${C.ended.phase}" with ${C.ended.alive} creatures still alive, ${C.ended.done} of ${C.ended.need} strokes`);
  const nums = C.levels.map((l) => l.level);
  const growing = C.levels.every((l, i) => i === 0 || l.need > C.levels[i - 1].need);
  check('Levels 12 to 20 follow, each cut deeper than the last', nums.join() === '12,13,14,15,16,17,18,19,20' && growing, `levels ${nums.join(', ') || 'none'}; strokes ${C.levels.map((l) => l.need).join(', ')}`);
  const gl = [14, 16, 18, 20].map((n) => C.levels.find((l) => l.level === n));
  check('A guardian arrives on levels 14, 16, 18 and 20', gl.every((l) => l && l.guardian), gl.map((l, i) => `level ${14 + i * 2}: ${l && l.guardian ? l.guardian : 'no guardian'}`).join('; '));
  check('On level 20 the tree falls and clears the grove', C.felled.fallSeen && C.felled.fallen && C.felled.crushed === 0 && C.felled.level === 20, `fell ${C.felled.fallen}, creatures standing when it began to fall ${C.felled.stood}, after the crash ${C.felled.crushed}`);
  check('The bird comes again and the levels go on in a deeper glade', C.felled.flight && C.to.name === 'The Glade' && /21 to 30/.test(C.to.levels) && C.deeper.level === 21 && C.deeper.phase === 'fight' && C.deeper.world === 'glade' && C.deeper.index === 2 && !C.deeper.elder && Math.abs(C.deeper.y) < 0.05, `loading card "${C.to.name}", "${C.to.levels}"; then level ${C.deeper.level} (${C.deeper.phase}) in ${C.deeper.world}, world number ${C.deeper.index + 1}`);
  check('A fall in a later world ends the run on the end card', C.fell.over && D && D.card.shown && /Level reached/i.test(D.card.text) && /\b21\b/.test(D.card.text), D ? `run over ${C.fell.over} on level ${C.fell.level}; card shown ${D.card.shown}` : `run over ${C.fell.over}; no end card`);
  if (D) check('A restart stands the elder tree up again', D.again.world === 'elder' && D.again.tree && D.again.progress === 0 && !D.again.over, `world ${D.again.world}, tree standing ${D.again.tree}, cut ${D.again.progress}, level ${D.again.level}`);
} else check('World two loads with its tree (?world=2)', false, C ? JSON.stringify(C.first) : 'the page gave nothing back');

for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}\n      ${r.detail}`);
const failed = results.filter((r) => !r.pass);
if (errors.length) console.error(`Page errors during the runs: ${errors.slice(0, 3).join(' | ')}`);
console.log(`\n${results.length - failed.length} of ${results.length} worlds checks passed.`);
process.exit(failed.length || errors.length ? 1 : 0);
