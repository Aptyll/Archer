import * as THREE from 'three';
import { STYLES, matCache } from './styles.js';
import { Post } from './post.js';
import { inkGui } from './ink.js';
import { createStage, PLAY_R } from './world.js';
import { WORLDS, WORLD_LEN, DEPTH, worldIndex, worldOf, stageOf, firstLevel, isLastOfWorld, deepen } from './worlds.js';
import { createElder, CHOP } from './elder.js';
import { createJourney, JOURNEY } from './journey.js';
import { logDetour } from './layout.js';
import { createArcher } from './archer.js';
import { createEnemy, makeThornMesh, ENEMY_TYPES } from './enemies.js';
import { GuardianBar } from './guardians.js';
import { hudGui, Hud, fmtTime } from './hud.js';
import { Sound } from './audio.js';
import { Music } from './music.js';
import { createSoundscape } from './soundscape.js';
const sfx = new Sound();
const music = new Music(sfx, { style: new URLSearchParams(location.search).get('music') });
import { Particles, Arrows, ARROW, HpBar, barOverlay, setBarView, segCircle } from './fx.js';
import { mulberry32 } from './rng.js';
import { updateWind, WIND_TUNE } from './wind.js';
import { createAtmosphere } from './atmosphere.js';
import { createMood } from './mood.js';
import { createVision } from './vision.js';
import { LAB, initLab, toggleLabPanel, skewerName, skewerBonus } from './lab.js';
import { COMBAT, arrivalPlan, packPlan, spawnSpot, launchBody, flyStep, OpenCue } from './combat.js';
import { Flow, makeTarget } from './flow.js';
import { WAVES, WAVE_COUNT, waveAt, TIERS, MAX_TIER, modsFor, RULES, tierLabel, spawnList, spawnGap, restAfter, START_REST, Records } from './trial.js';
import { createOpening, OPENING } from './opening.js';
import { prewarm, guests, PREWARM } from './prewarm.js';
import { createHeroPop, HERO } from './heropop.js';
import { store } from './store.js';
import { createCamZoom, ZOOM_TUNE } from './camzoom.js';
import { createGround, GROUND } from './ground.js';
import { input } from './input.js';
import { createTouch, MOBILE, TOUCH } from './touch.js';
import { QUALITY } from './quality.js';
import { createGamepads } from './gamepad.js';
import { edgeGui } from './edge-arrows.js';
import { createWardrobe } from './wardrobe.js';
import { onLoadoutChange, resolveLoadout } from './loadout.js';
import { RunRewards } from './rewards.js';
import { createParty, PARTY } from './party.js';
import { Kit, chestRoll } from './gear.js';
import { createGearUI } from './gearui.js';
import { Perks, createPerkUI, PERKS } from './perks.js';
import { createCoop } from './coop.js';
import { settings, gameSettings, OPTIONS } from './settings.js';
import { createAbilities, ABIL } from './abilities.js';
import { createSkillBook } from './skillbook.js';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const params = new URLSearchParams(location.search);
if (params.get('hud') === '0') document.body.classList.add('nohud');
// One art style: toon with ink outlines (Noah, 12/6).
const S = STYLES.toon;
const P = S.palette;
const SHOT = params.get('shot');
const ZOOM = parseFloat(params.get('zoom') || '1');
if (SHOT) document.body.classList.add('shot');
// ?capture=1: the page stops its own loop so tools/capture.mjs can step and render frame by frame.
const CAPTURE = params.has('capture');

// Movement feel values come from the movement-feel spec. All are starting points:
// press the backquote key (`) in game to open the tuning panel.
const TUNE = {
  topSpeed: 7,
  accelK: 30,
  // Momentum: speed above topSpeed (from a roll or slide) bleeds off at this rate per
  // second while you keep moving the same way, instead of snapping back to run speed.
  overspeedDecay: 2.2,
  decelK: 30,
  reverseK: 40,
  turnMoveK: 18,
  turnAimK: 30,
  drawSlow: 0.85,
  drawSlowFull: 0.75,
  drawSlowIn: 0.15,
  releaseRecover: 0.2,
  releaseNudge: 0.4,
  drawTime: 0.85,
  minDraw: 0.12,
  rollDist: 3.6,
  rollTime: 0.3,
  rollIframeStart: 0.02,
  rollIframeEnd: 0.24,
  rollCooldown: 0.75,
  rollBuffer: 0.15,
  rollEndLag: 0,
  rollExitSpeed: 9, // speed the roll hands to running or a slide (no brake at the end)
  rollCarry: 0.85, // share of entry speed a roll keeps, so slide into roll stays fast
  rollKeepsDraw: false,
  // Slide (hold Shift): keeps momentum, no draw slowdown, no i-frames.
  slideBoost: 1.25, // entry speed is at least topSpeed * this
  slideMaxSpeed: 12, // cap for chained roll and slide speed
  slideMinSpeed: 2.5, // need at least this much speed to start
  slideFriction: 0.45, // exponential decay rate per second, toward the floor below
  slideFloor: 1, // a slide never drops below topSpeed * this
  slideEndSpeed: 2.4, // slide ends below this speed
  slideMaxTime: 1.4,
  slideSteerK: 4, // how fast the slide direction bends toward held keys
  slideCooldown: 0.35,
  vaultMaxH: 1.2, // a slide hops over cover this low or lower (logs, stumps, small rocks)
  vaultReach: 0.25, // how close to the cover the hop starts
  vaultMaxDist: 3.6, // longest hop; cover deeper than this stops the slide as before
  vaultLift: 0.3, // apex above the cover's top, m
  readyFlash: 1, // roll-ready sparkle and cape toss, 0 turns it off
  skidMin: 0.7, // share of top speed a hard stop or reversal needs to kick up dust
  camFollowK: 8,
  camLook: 0.15,
  camLookFull: 0.25,
  camLookMax: 3,
  camWidenFull: 0.04,
  maxHp: 100,
  invuln: 0.5,
  playerR: 0.42, // body size for walls and cover
  playerHurtR: 0.3, // smaller, forgiving hurtbox for damage
};

// Core-fun lab switches (the L panel, or ?lab=all). Each one is an experiment
// that can be compared against the current build while playing.
const LAB_BUILD = import.meta.env && import.meta.env.VITE_LAB === '1';
initLab(params, LAB_BUILD);
if (LAB_BUILD || params.has('lab')) toggleLabPanel(true);

// ---------------------------------------------------------------------------
// Renderer, scene, camera
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
// Desktop: device pixels up to 2x, as before. Phones render fewer (src/quality.js).
let DPR = QUALITY.dpr(innerWidth, innerHeight);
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


const VIEW = 9.5 / ZOOM;
let viewMul = 1;
let camZoom = null;
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
const PITCH = THREE.MathUtils.degToRad(55);
const YAW = THREE.MathUtils.degToRad(45);
const camOffset = new THREE.Vector3(Math.sin(YAW) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(YAW) * Math.cos(PITCH)).multiplyScalar(60);
const camFwd = new THREE.Vector3(-Math.sin(YAW), 0, -Math.cos(YAW));
const camRight = new THREE.Vector3().crossVectors(camFwd, new THREE.Vector3(0, 1, 0)).normalize();
const camTarget = new THREE.Vector3();

const post = new Post(renderer, S);
post.overlay = barOverlay; // health bars are drawn over the finished picture
setBarView(PITCH);
// Sun, sky fill, soft shadows and the grade live in src/atmosphere.js.
const atmo = createAtmosphere(scene, post);

function resize() {
  const w = innerWidth;
  const h = innerHeight;
  const aspect = w / h;
  // Keep the arena framed on portrait screens too.
  const v = (aspect < 1 ? VIEW / aspect : VIEW) * viewMul * (camZoom?.value ?? 1);
  camera.left = -v * aspect;
  camera.right = v * aspect;
  camera.top = v;
  camera.bottom = -v;
  camera.updateProjectionMatrix();
  if (QUALITY.adaptive) renderer.setPixelRatio((DPR = QUALITY.dpr(w, h)));
  renderer.setSize(w, h);
  post.setSize(w, h, DPR);
}
addEventListener('resize', resize);
resize();
// A phone starts with a closer view, so the hunter is readable on a small screen.
if (MOBILE) ZOOM_TUNE.min = Math.min(ZOOM_TUNE.min, TOUCH.zoomMin);
camZoom = createCamZoom({ isBlocked: () => state.paused || state.over || opening.active, initial: MOBILE ? TOUCH.zoomStart : 1 });
resize();

// ---------------------------------------------------------------------------
// World and actors
// ---------------------------------------------------------------------------
const M = matCache(S);
// ?wave=N starts a practice run at level N, ?world=N at the first level of world N.
const START_AT = (() => {
  const w = parseInt(params.get('wave'), 10);
  const wd = parseInt(params.get('world'), 10);
  return w >= 1 ? w - 1 : wd >= 1 ? firstLevel(wd - 1) - 1 : 0;
})();
// The place the run is in (src/world.js). It is one object for the game's whole life;
// `world.load(def)` swaps the glade for another world from src/worlds.js.
const world = createStage(scene, S, M, worldOf(START_AT + 1));
// Fog of war: what the hunter can see (src/vision.js). Post dims the rest.
const vision = (post.vision = createVision({ colliders: world.colliders, half: PLAY_R + 11, dangerColor: P.danger }));
const fx = new Particles(scene, S);
let shakeClock = 0; // own clock for the shake noise: advances wherever the camera does
// Mud slows, short moss speeds up (src/ground.js).
const ground = createGround(scene, S);
const GROUND_NONE = { kind: 'grass', speed: 1, slide: 1 };
const openCue = new OpenCue(scene, '#bff4ff');
const arrows = new Arrows(scene, S, M);

const archer = createArcher(S, M);
scene.add(archer.root);

// One hunter per human on this device. `player` is the first; a second can join on a
// controller (src/coop.js). A hunter owns its state, its rig, its aim and its input
// slot (src/input.js), so everything below that takes a hunter works for either.
const hunters = [];
function makeHunter(rig, slot = 0) {
  const h = {
    slot,
    rig,
    aimDir: new THREE.Vector3(0, 0, 1),
    aimPoint: new THREE.Vector3(),
    rollBuf: 0, // a roll press waits this long for the roll to become possible
    slideBuf: 0,
    pos: rig.root.position,
    vel: new THREE.Vector3(),
    yaw: 0,
    hp: TUNE.maxHp,
    drawing: false,
    draw: 0,
    fullFlash: false,
    invuln: 0,
    stepT: 0,
    rollT: 0,
    dashCd: 0,
    rollDir: new THREE.Vector3(),
    rollAge: -1,
    rollEase: 0,
    rollV0: 0,
    rollV1: 0,
    endLag: 0,
    hurtT: 0,
    deadT: -1,
    fullAge: -1,
    glintT: 0,
    releaseQueued: false,
    recoverT: 1,
    drawAge: 0,
    speedMul: 1,
    ghostT: 0,
    slideT: -1,
    slideCd: 0,
    vaultT: -1,
    vault: null,
    groundMul: 1,
    bar: new HpBar(scene, { width: 1.15, height: 0.11, color: '#7be36b', sub: '#bff8ff', seg: 'hunter', max: () => TUNE.maxHp }),
  };
  // The helpers updateHunter calls, bound to this hunter.
  h.act = {
    rolling: () => rolling(h),
    sliding: () => sliding(h),
    isPerfect: () => isPerfect(h),
    fireArrow: () => fireArrow(h),
    startSlide: (dir, speed) => startSlide(dir, speed, h),
    endSlide: () => endSlide(h),
  };
  h.bar.fit(rig.root); // the bar floats over this model's top (fx.js)
  h.barLook = rig.look;
  return h;
}
const player = makeHunter(archer, 0);
hunters.push(player);
// Back to a fresh hunter standing at (x, z): a new run, or a second hunter joining.
function resetHunter(h, x = 0, z = 0) {
  h.pos.set(x, 0, z);
  h.vel.set(0, 0, 0);
  Object.assign(h, {
    hp: TUNE.maxHp, drawing: false, draw: 0, fullFlash: false, invuln: 0, stepT: 0, dashCd: 0,
    rollAge: -1, rollEase: 0, rollV0: 0, rollV1: 0, endLag: 0, hurtT: 0, deadT: -1, releaseQueued: false, recoverT: 1, drawAge: 0, speedMul: 1,
    fullAge: -1, glintT: 0, ghostT: 0, drawBuffered: false, slideT: -1, slideCd: 0, vaultT: -1, vault: null, groundMul: 1,
    downed: false, downT: 0, rez: 0, shield: 0, hot: 0, hotT: 0, gloopT: 0, nockT: 0, rollBuf: 0, slideBuf: 0,
  });
  h.bar.set(1);
  h.rig.root.visible = true;
  h.rig.setDraw(0, false);
}

// Co-op party and gear (src/party.js, src/gear.js). Under ?test=1 both stay off so the
// scripted checks see the solo game; ?party=1 and ?gear=1 turn them on there.
const PARTY_ON = params.get('party') !== '0' && (!params.has('test') || params.has('party'));
const GEAR_ON = !params.has('test') || params.has('gear');
// Perks: pick 1 of 3 after each cleared wave (src/perks.js). Off under ?test=1 unless ?perks=1.
const PERKS_ON = !params.has('test') || params.has('perks');
const party = createParty({ scene, S, camera, hudEl: document.body, active: PARTY_ON });
const kit = new Kit();
const NO_GEAR = { dmgMul: 1, drawMul: 1, perfectAdd: 0, hpAdd: 0, rollMul: 1, crit: 0, fx: new Set() };
let gearB = NO_GEAR;
const gearApplied = { drawMul: 1, rollMul: 1, perfectAdd: 0, stride: 1, light: 0 };
const gearUI = createGearUI({
  kit,
  hudEl: document.body,
  party,
  getTier: () => trial.tier,
  getUnlocked: () => records.unlocked,
  onChange: () => applyGear(true),
  onLoot: (it) => sfx.loot([0, 1, 1, 2, 3][it.rarity] ?? 0),
});
const perks = new Perks();
let perkB = perks.bonuses();
const perkUI = createPerkUI({
  perks,
  onPick: (id, level) => {
    applyGear(true);
    if (id === 'heart') for (const h of hunters) healPlayer(20, h);
    sfx.loot(Math.min(3, level));
    for (const h of hunters) fx.burst(tmp.set(h.pos.x, 0.4, h.pos.z), '#bff8ff', 18, { speed: 3.5, up: 3, size: 0.09, life: 0.6, gravity: -1 });
    hud.banner(`${PERKS[id].name}${PERKS[id].max > 1 ? ` ${['', 'I', 'II', 'III'][level]}` : ''}<small>${PERKS[id].desc(level)}</small>`, 1.6);
    if (state.phase === 'intermission') state.phaseT = Math.max(state.phaseT, 1.6);
  },
});
// A screen that stops the run: the gear screen, a chest, or the perk pick.
const menuUp = () => gearUI.open || perkUI.open;
// Stats from gear: multipliers on the tuned values, undone and redone on every change so
// the tuning panel's numbers stay the base.
function applyGear(live = false) {
  gearB = GEAR_ON ? kit.bonuses() : NO_GEAR;
  perkB = perks.bonuses();
  const prevMax = TUNE.maxHp;
  TUNE.maxHp = trial.mods.maxHp + gearB.hpAdd + perkB.hpAdd;
  if (live) for (const h of hunters) h.hp = Math.min(TUNE.maxHp, h.hp + Math.max(0, TUNE.maxHp - prevMax));
  const drawMul = gearB.drawMul * perkB.drawMul;
  TUNE.drawTime = (TUNE.drawTime / gearApplied.drawMul) * drawMul;
  gearApplied.drawMul = drawMul;
  const light = gearB.fx.has('lightfeet') ? 0.15 : 0;
  const rollMul = gearB.rollMul * perkB.rollMul;
  TUNE.rollCooldown = Math.max(0.2, ((TUNE.rollCooldown + gearApplied.light) / gearApplied.rollMul) * rollMul - light);
  gearApplied.rollMul = rollMul;
  gearApplied.light = light;
  ARROW.perfectWindow = ARROW.perfectWindow - gearApplied.perfectAdd + gearB.perfectAdd;
  gearApplied.perfectAdd = gearB.perfectAdd;
  const stride = (gearB.fx.has('stride') ? 1.08 : 1) * perkB.speedMul;
  TUNE.topSpeed = (TUNE.topSpeed / gearApplied.stride) * stride;
  gearApplied.stride = stride;
  if (live) for (const h of hunters) h.bar.set(h.hp / TUNE.maxHp);
}
function healPlayer(amount, player = hunters[0]) {
  if (state.over || player.downed) return 0;
  const before = player.hp;
  player.hp = Math.min(TUNE.maxHp, player.hp + amount);
  player.bar.set(player.hp / TUNE.maxHp);
  const got = player.hp - before;
  if (got >= 3) {
    hud.floater(new THREE.Vector3(player.pos.x, 2.2, player.pos.z), `+${Math.round(got)}`, 'heal');
    sfx.heal();
  }
  return got;
}
// Bramble Cloak (and the Thornknight's armor): the creature that hit takes damage back.
function brambleAt(from, dmg = 2, by = player) {
  if (!from) return;
  let best = null;
  let bd = 2.5;
  for (const e of enemies) {
    if (e.dead || e.dying >= 0) continue;
    const d = Math.hypot(e.pos.x - from.x, e.pos.z - from.z);
    if (d < bd) {
      bd = d;
      best = e;
    }
  }
  if (best) allyHit(best, dmg, by);
}
// Damage from a party member (or a gear effect) that is not an arrow.
function allyHit(e, dmg, by, kb) {
  if (!e || e.dead || e.dying >= 0) return;
  e.hp -= dmg;
  e.flash = 1;
  e.hitT = Math.max(e.hitT || 0, 0.6);
  e.bar.set(Math.max(0, e.hp) / e.type.hp);
  if (kb) e.kb.addScaledVector(kb, 1 / e.r / (e.type.kbResist || 1));
  if (by && !by.isPlayer) party.addThreat(e, by, 0);
  hud.floater(new THREE.Vector3(e.pos.x, e.barHeight() - 0.2, e.pos.z), String(Math.round(dmg * 10) / 10), 'mate');
  if (e.hp <= 0) killEnemy(e);
}
function onKillParty(e, arrow) {
  if (arrow && arrow.perfect) {
    party.onPerfectKill();
    if (gearB.fx.has('chain')) {
      let best = null;
      let bd = 6;
      for (const o of enemies) {
        if (o === e || o.dead || o.dying >= 0) continue;
        const d = Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z);
        if (d < bd) {
          bd = d;
          best = o;
        }
      }
      if (best) {
        fx.burst(tmp.set(best.pos.x, 1, best.pos.z), '#bff8ff', 10, { speed: 3, up: 2, size: 0.08, life: 0.4, gravity: 0 });
        const target = best;
        setTimeout(() => allyHit(target, 3, player), 60);
      }
    }
  }
  if (e.guardian && !e.practice) {
    party.onGuardianKill();
    if (gearB.fx.has('rally')) {
      healPlayer(20);
      for (const m of party.members) if (!m.down) m.hp = Math.min(m.maxHp, m.hp + 20);
    }
    // Guardian chest: pick one of three, themed on the guardian (a chance at its legendary).
    // Opened once the glade is clear, so a chest never pauses a fight.
    if (GEAR_ON) {
      (state.chests ||= []).push(e.guardian.name);
      hud.floater(new THREE.Vector3(e.pos.x, 1.6, e.pos.z), 'Chest', 'perfect');
    }
  }
}
function downPlayer(player = hunters[0]) {
  player.downed = true;
  player.hp = 0;
  player.drawing = false;
  player.draw = 0;
  player.deadT = 0;
  player.rollAge = -1;
  player.slideT = -1;
  player.bar.set(0);
  sfx.down();
  // Alone, the words come from updateDownUi (one message, not a banner on top of it).
  if (hunters.length > 1) coop.onDown(player);
}
party.hitEnemy = (e, dmg, by, kb) => allyHit(e, dmg, by, kb);
party.healPlayer = (amount, h) => healPlayer(amount, h);
party.hotPlayer = (perSec, secs, h = player) => {
  h.hot = perSec;
  h.hotT = secs;
};
party.shieldPlayer = (amount, h = player) => (h.shield = Math.max(h.shield || 0, amount));
party.revivePlayer = (frac, h = player) => {
  h.downed = false;
  h.deadT = -1;
  h.rez = 0;
  h.hp = TUNE.maxHp * frac;
  h.invuln = 1.5;
  h.bar.set(h.hp / TUNE.maxHp);
  sfx.revive();
  if (hunters.length === 1) hud.banner('Back on your feet', 1.2);
  else coop.onRevive(h);
};
party.wipe = () => gameOver();
party.setHunters(hunters);
party.playerMax = () => TUNE.maxHp;
party.onThorns = (from, dmg, m) => brambleAt(from, dmg, m);
party.fx = fx;
const downEl = document.createElement('div');
downEl.className = 'party-down';
document.body.appendChild(downEl);
function updateDownUi(dt) {
  // Alone, "down" is written across the screen. With two hunters each one carries
  // their own mark over their head instead (src/coop.js).
  const solo = hunters.length === 1 && player.downed;
  downEl.style.display = solo ? '' : 'none';
  if (solo) downEl.innerHTML = `You are down<small>${player.rez > 0 ? `Being revived ${Math.round((player.rez / PARTY.reviveTime) * 100)}%` : `${Math.ceil(player.downT)} s for a teammate to reach you`}${party.pickupsLeft(player) ? '' : '<br>The next fall ends the run'}</small>`;
  for (const h of hunters) {
    if (h.hotT > 0) {
      h.hotT -= dt;
      healPlayer(h.hot * dt, h);
    }
  }
}
const enemies = [];
const thorns = [];
const thornPool = [];
const state = {
  score: 0,
  wave: 0,
  waveTotal: 0,
  kills: 0,
  shots: 0,
  hits: 0,
  damageTaken: 0,
  runTime: 0,
  focus: 0,
  focusT: 0,
  perfects: 0,
  waveHit: false,
  phase: 'intermission',
  phaseT: START_REST,
  waveT: 0,
  killedBy: '',
  runId: 0,
  toSpawn: 0,
  spawnT: 0,
  over: false,
  paused: false, // never undefined: a classList.toggle(name, undefined) flips every frame
  time: 0,
  hitStop: 0,
  shake: 0,
};

// The trial: ten waves, a ladder of tiers, personal bests per tier (see trial.js).
// ?tier=N and ?wave=N jump straight to a tier or wave for testing.
const records = new Records();
// What this run unlocked for the wardrobe, shown on the end card.
const rewards = new RunRewards();
const trial = { tier: 1, next: records.tier, mods: modsFor(1), queue: [], startWave: START_AT };
{
  const t = parseInt(params.get('tier'), 10);
  if (t >= 1 && t <= MAX_TIER) trial.next = t;
}
// ?rules=hurt:1.5,allyHeal:0.5 overrides tier rules for a measurement (under ?test=1 only).
const RULE_TEST = params.has('test') ? Object.fromEntries((params.get('rules') || '').split(',').filter(Boolean).map((kv) => kv.split(':')).map(([k, v]) => [k, +v])) : {};
// The tier's rules, made harder once for every world the run has flown past.
function setDepth(index) {
  trial.mods = Object.assign(deepen(modsFor(trial.tier), index), RULE_TEST);
  party.rules = trial.mods; // hurt, allyHeal and pickups apply to teammates too
}
// Start a run on the chosen tier: every rule up to that tier applies.
function applyTier() {
  trial.tier = trial.next;
  setDepth(worldIndex(trial.startWave + 1));
  trial.queue = [];
  trial.practice = false;
  trial.bestCalled = false;
  hud.newBest(false);
  TUNE.maxHp = trial.mods.maxHp;
  applyGear();
  state.wave = trial.startWave;
  state.won = false;
  hud.best = records.of(trial.tier).score;
  hud.setTrial(`${tierLabel(trial.tier)} · ${TIERS[trial.tier - 1].name}`, TUNE.maxHp, WAVE_COUNT);
  renderTierPick();
}
// The tier picker shown on the end card and the pause menu. Q and E step through
// unlocked tiers; the choice applies to the next run.
function renderTierPick() {
  const t = TIERS[trial.next - 1];
  const locked = records.unlocked < MAX_TIER ? TIERS[records.unlocked] : null;
  const html = `
    <div class="row"><span class="lbl">Next run</span>${records.unlocked > 1 || devOn() ? '<span class="keys"><kbd>Q</kbd><kbd>E</kbd></span>' : ''}</div>
    <div class="pick"><b>${tierLabel(trial.next)}</b><span>${t.name}</span>${trial.next > records.unlocked ? '<i>locked, developer pick</i>' : records.unlocked > 1 ? `<i>${trial.next} of ${records.unlocked} unlocked</i>` : ''}</div>
    <div class="rule">${t.rule}</div>
    ${locked ? `<div class="lock">Clear ${tierLabel(records.unlocked)} to unlock ${tierLabel(locked.n)}: ${locked.name}</div>` : ''}`;
  for (const id of ['go-tier', 'pause-tier']) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html;
  }
  renderRecords();
}
const devOn = () => document.body.classList.contains('dev');
// The records page beside the pause menu: one row per tier, so the ladder reads as
// the player's own history.
function renderRecords() {
  const el = document.getElementById('records');
  if (!el) return;
  const head = '<tr><th>Trial</th><th>Best score</th><th>Best time</th><th>Furthest</th><th>Clears</th></tr>';
  const rows = TIERS.map((t) => {
    const r = records.of(t.n);
    if (t.n > records.unlocked) return `<tr class="locked"><td><b>${t.numeral}</b> ${t.name}</td><td colspan="4">Clear Trial ${TIERS[t.n - 2].numeral} to unlock</td></tr>`;
    const cur = t.n === trial.tier ? ' class="cur"' : '';
    return `<tr${cur}><td><b>${t.numeral}</b> ${t.name}</td><td>${r.score ? r.score.toLocaleString() : '-'}</td><td>${r.time ? fmtTime(r.time) : '-'}</td><td>${r.wave > WAVE_COUNT ? `Level ${r.wave}` : r.clears ? 'Cleared' : r.wave ? `Level ${r.wave}` : '-'}</td><td>${r.clears || '-'}</td></tr>`;
  });
  el.innerHTML = head + rows.join('');
}
function stepTier(d) {
  // With the developer overlay on (F3), every tier can be picked for testing.
  const cap = devOn() ? MAX_TIER : records.unlocked;
  const n = Math.min(cap, Math.max(1, trial.next + d));
  if (n === trial.next) return;
  trial.next = n <= records.unlocked ? records.setTier(n) : n;
  renderTierPick();
}
// Developer overlay only: ] clears the current wave. The run stops counting for records.
function devSkipWave() {
  if (!devOn() || state.over || state.paused || state.phase !== 'fight') return;
  trial.practice = true;
  state.toSpawn = 0;
  for (const e of enemies) if (!(e.dying >= 0) && !e.dead) killEnemy(e);
  const chop = goal();
  if (chop && chop.active) chop.done = chop.need; // a chop level: the cut is through
}
// Counts how often each mechanic actually happens in a run (read by tools/bots.mjs).
const tally = (k, n = 1) => {
  const t = (state.tally ||= {});
  t[k] = (t[k] || 0) + n;
};

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
const keys = new Set();
const mouse = new THREE.Vector2(0, -0.3);
let mouseDown = false;
const lastPress = {};
let pressCounter = 0;
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (!keys.has(k)) lastPress[k] = ++pressCounter;
  keys.add(k);
  if (k === ' ') {
    if (!e.repeat) player.rollBuf = TUNE.rollBuffer;
    e.preventDefault();
  }
  if (k === 'shift') {
    if (!e.repeat) player.slideBuf = TUNE.rollBuffer;
    e.preventDefault();
  }
  if (k === '`') toggleGui();
  if (k === 'l') toggleLabPanel();
  if (k === 'h') debug.hitboxes = !debug.hitboxes;
  if (k === 'm') hud.banner(sfx.toggleMute() ? 'Sound off<small>M to turn it back on</small>' : 'Sound on', 1);
  // Q, E and R are the ability keys during play (src/abilities.js). In a menu they keep
  // their old jobs; on the end card only once it has been up for a moment, so a key
  // mashed while dying does not restart the run or change the trial unseen.
  const menuKey = state.paused || (state.over && (!e.isTrusted || performance.now() - state.cardAt > 400));
  if (!state.over && !state.paused && !e.repeat) abilities.key(k, player);
  if (k === 'r' && menuKey && !e.repeat) restart();
  if (k === 'enter' && !journey.skip()) flow.skip();
  if ((k === 'q' || k === 'e') && menuKey) stepTier(k === 'e' ? 1 : -1);
  if (k === ']') devSkipWave();
  if ((k === '1' || k === '2' || k === '3') && !state.over && !state.paused && !menuUp()) party.order(+k, aimPoint, enemies, player);
  if (k === 'i') openGear();
  if (k === 'f3') {
    e.preventDefault();
    setDev(!document.body.classList.contains('dev'));
  }
  if (k === 'escape' && !state.over && !settings.back()) setPaused(!state.paused);
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => {
  if (!state.over && !SHOT && !opening.active) setPaused(true);
  keys.clear();
  mouseDown = false;
});
// Touches never drive the mouse path: src/touch.js turns them into sticks and buttons.
addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch') return;
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
});
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.button === 0 && e.pointerType !== 'touch') {
    mouseDown = true;
    if (player.rollAge >= 0) player.drawBuffered = true;
  }
});
addEventListener('pointerup', (e) => {
  if (e.button === 0) mouseDown = false;
});
addEventListener('contextmenu', (e) => e.preventDefault());

// Every other device (touch, gamepad) reports through src/input.js. Held state is
// merged in readInput below; these are its edge presses. A slot is a hunter: slot 0
// is the first, slot 1 the second when one has joined.
input.setCamera(camRight, camFwd, PITCH);
const hunterOf = (slot) => hunters.find((h) => h.slot === slot);
input.on('roll', (slot) => hunterOf(slot) && (hunterOf(slot).rollBuf = TUNE.rollBuffer));
input.on('slide', (slot) => hunterOf(slot) && (hunterOf(slot).slideBuf = TUNE.rollBuffer));
input.on('pause', () => !state.over && !opening.active && setPaused(!state.paused));
input.on('confirm', () => journey.skip() || flow.skip());
// Sticks and buttons on touch screens (src/touch.js). Does nothing on desktop.
const touch = createTouch({
  canvas: renderer.domElement,
  zoomBy: (m) => camZoom.zoomBy(m),
  blocked: () => state.paused || state.over || opening.active || wardrobe.active || menuUp(),
  rollReady: () => player.dashCd <= 0,
  orders: () => party.active,
  hunter: () => hunterOf(0),
  targets: () => enemies,
  abilities: () => (flow.holding ? null : abilities),
});
// The gear screen (I, or the bag button on touch).
function openGear() {
  if (gearUI.open || perkUI.open || !GEAR_ON) return;
  gearUI.toggleScreen();
  mouseDown = false;
  player.drawing = false;
  player.draw = 0;
}
if (GEAR_ON) input.on('gear', openGear);
// Party orders and the tier picker, for devices without the 1 2 3 and Q E keys.
for (const n of [1, 2, 3])
  input.on(`order${n}`, (slot) => {
    const h = hunterOf(slot) || player; // either hunter can give the order, at their own aim
    if (!state.over && !state.paused && !menuUp()) party.order(n, h.aimPoint, enemies, h);
  });
input.on('tierPrev', () => (state.over || state.paused) && stepTier(-1));
input.on('tierNext', () => (state.over || state.paused) && stepTier(1));
// A draw let go on purpose (thumb slid back to the middle): no arrow.
input.on('cancelDraw', (slot) => {
  const h = hunterOf(slot);
  if (!h || !h.drawing) return;
  h.drawing = false;
  h.draw = 0;
});
// Everything the hunter is asked to do this frame, from every device, in one object:
// move and aim as ground vectors, held draw and slide. Keyboard and mouse are folded
// in here, so updatePlayer reads only this (a second hunter is another slot).
function readInput(slot = 0) {
  const inp = input.read(slot);
  if (slot !== 0) return inp;
  const f = state.over ? 0 : axis(['w', 'arrowup'], ['s', 'arrowdown']);
  const r = state.over ? 0 : axis(['d', 'arrowright'], ['a', 'arrowleft']);
  if (f || r) {
    const l = Math.hypot(f, r);
    inp.moveX = (camFwd.x * f + camRight.x * r) / l;
    inp.moveZ = (camFwd.z * f + camRight.z * r) / l;
  }
  inp.draw ||= mouseDown;
  inp.slideHeld ||= keys.has('shift');
  return inp;
}

// Controllers (src/gamepad.js): each pad is a source of the input layer. In a menu a
// button sends that screen's key, so `mode` says which screen is up. The end card
// only counts once it is shown, so a late roll press cannot restart the run.
const pads = createGamepads({
  input,
  hunter: hunterOf, // the hunter a pad's slot drives: the second one after it joins
  targets: () => enemies,
  mode: () =>
    wardrobe.active ? 'wardrobe' : opening.active ? 'title' : perkUI.open ? 'perks' : skillBook.open ? 'book' : gearUI.open ? 'gear' : state.over ? (document.getElementById('gameover').classList.contains('hidden') ? 'wait' : 'over') : state.paused ? 'paused' : 'play',
  zoom: (n) => camZoom.nudge(n),
  notify: (html) => hud.banner(html, 1.2),
});

document.getElementById('restart').addEventListener('click', () => restart());
function setPaused(p) {
  state.paused = p;
  hud.setPaused(p);
  if (p) {
    mouseDown = false;
    keys.clear();
    // Pausing cancels a draw instead of firing it.
    for (const h of hunters) {
      h.drawing = false;
      h.draw = 0;
      h.rig.setDraw(0, false);
    }
    sfx.bowDraw(0, false, false);
  }
}
// Developer chrome (FPS readout, art style buttons) stays out of a player's way.
// F3 toggles it and the choice is remembered; ?dev=1 forces it on.
function setDev(on) {
  document.body.classList.toggle('dev', on);
  renderTierPick();
  store.set('archer-dev', on ? '1' : '0');
}
if (params.get('dev') === '1' || store.get('archer-dev') === '1') document.body.classList.add('dev');

// Restart in place: no page reload, so a retry costs a fraction of a second.
function restart() {
  state.runId++;
  rewards.reset();
  for (const e of enemies) {
    e.bar.dispose(scene);
    e.dispose?.();
    scene.remove(e.group);
  }
  enemies.length = 0;
  for (const t of thorns) {
    scene.remove(t.mesh);
    thornPool.push(t.mesh);
  }
  thorns.length = 0;
  for (const w of waves) {
    scene.remove(w.m);
    w.m.geometry.dispose();
    w.m.material.dispose();
  }
  waves.length = 0;
  while (arrows.list.length) arrows.remove(0);
  hud.reset();
  journey.cancel();
  applyTier();
  // Back to the world the run starts in, with its objective as new.
  world.load(worldOf(trial.startWave + 1));
  goal()?.reset();
  party.reset(trial.tier);
  placeParty();
  if (gearUI.open) gearUI.close();
  perkUI.close();
  perks.reset();
  applyGear();
  abilities.reset();

  hunters.forEach((h, i) => resetHunter(h, ...startSpot(i)));
  mouseDown = false;

  Object.assign(state, {
    score: 0, wave: trial.startWave, waveTotal: 0, kills: 0, shots: 0, hits: 0, damageTaken: 0, runTime: 0,
    focus: 0, focusT: 0, perfects: 0, waveHit: false, bestSkewer: 0, skewers: 0, chests: [], bulwark: 0,
    phase: 'intermission', phaseT: 1.2, waveT: 0, killedBy: '', toSpawn: 0, spawnT: 0,
    over: false, paused: false, hitStop: 0, shake: 0, perkAt: 0,
    clear: null, worlds: 0, goal: null, travelT: 0, travelChest: false, addT: 0,
  });
  state.tally = {};
  flow.reset();
  document.getElementById('gameover').classList.add('hidden');
  camTarget.set(world.start.x, 0, world.start.z);
}
// Where hunter i stands when a run or a world begins: the world's own start (the elder
// tree fills the middle of its world), plus the side by side spots for two hunters.
function startSpot(i) {
  const [x, z] = coop.startSpot(i);
  return [world.start.x + x, world.start.z + z];
}
// The AI teammates stand beside the start too (party.reset puts them by the center).
function placeParty() {
  party.members.forEach((m, i) => {
    m.pos.set(world.start.x + (i ? 1.6 : -1.6), 0, world.start.z + (i ? 1.6 : 1.2));
  });
}

// ---------------------------------------------------------------------------
// Hitbox debug view (H)
// ---------------------------------------------------------------------------
const debug = { hitboxes: false };
const hbGeo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true);
hbGeo.translate(0, 0.5, 0);
const hbPool = [];
const hbMats = {
  player: new THREE.MeshBasicMaterial({ color: '#7fd3ff', wireframe: true, transparent: true, opacity: 0.8, depthTest: false, fog: false }),
  enemy: new THREE.MeshBasicMaterial({ color: '#ffffff', wireframe: true, transparent: true, opacity: 0.7, depthTest: false, fog: false }),
  cover: new THREE.MeshBasicMaterial({ color: '#c9b37a', wireframe: true, transparent: true, opacity: 0.5, depthTest: false, fog: false }),
};
function drawHitboxes() {
  let n = 0;
  const put = (x, z, r, y0, y1, mat) => {
    let m = hbPool[n];
    if (!m) {
      m = new THREE.Mesh(hbGeo, mat);
      m.layers.set(1);
      m.renderOrder = 30;
      scene.add(m);
      hbPool.push(m);
    }
    m.material = mat;
    m.visible = true;
    m.position.set(x, y0, z);
    m.scale.set(r, Math.max(0.02, y1 - y0), r);
    n++;
  };
  if (debug.hitboxes) {
    for (const h of hunters) put(h.pos.x, h.pos.z, TUNE.playerHurtR, 0, 1.6, hbMats.player);
    for (const e of enemies) {
      const hb = e.hurtbox();
      put(e.pos.x, e.pos.z, hb.r, hb.y0, hb.y1, hbMats.enemy);
    }
    for (const c of world.colliders) put(c.x, c.z, c.r, 0, c.h, hbMats.cover);
  }
  for (let i = n; i < hbPool.length; i++) hbPool[i].visible = false;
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
  f('Locomotion', [['topSpeed', 2, 12, 0.1], ['accelK', 1, 60, 1], ['overspeedDecay', 0, 20, 0.1], ['decelK', 1, 60, 1], ['reverseK', 1, 80, 1], ['turnMoveK', 1, 60, 1], ['turnAimK', 1, 60, 1]]);
  f('Bow', [['drawTime', 0.2, 2, 0.05], ['drawSlow', 0.1, 1, 0.01], ['drawSlowFull', 0.1, 1, 0.01], ['drawSlowIn', 0, 0.5, 0.01], ['releaseRecover', 0, 0.6, 0.01], ['releaseNudge', 0, 2, 0.05]]);
  f('Dodge roll', [['rollDist', 1, 8, 0.1], ['rollTime', 0.15, 0.8, 0.01], ['rollIframeStart', 0, 0.3, 0.01], ['rollIframeEnd', 0, 0.8, 0.01], ['rollCooldown', 0.1, 3, 0.05], ['rollBuffer', 0, 0.4, 0.01], ['rollEndLag', 0, 0.3, 0.01], ['rollExitSpeed', 0, 14, 0.1], ['rollCarry', 0, 1, 0.01]]).add(TUNE, 'rollKeepsDraw');
  f('Slide', [['slideBoost', 1, 1.6, 0.01], ['slideMaxSpeed', 4, 16, 0.1], ['slideMinSpeed', 0, 6, 0.1], ['slideFriction', 0, 5, 0.05], ['slideFloor', 0, 1.5, 0.01], ['slideEndSpeed', 0, 6, 0.1], ['slideMaxTime', 0.2, 2, 0.05], ['slideSteerK', 0, 15, 0.5], ['slideCooldown', 0, 2, 0.05]]);
  f('Vault', [['vaultMaxH', 0, 2, 0.05], ['vaultReach', 0, 1, 0.05], ['vaultMaxDist', 1, 6, 0.1], ['vaultLift', 0, 1, 0.05]]);
  f('Ground', []).add(GROUND, 'mudSpeed', 0.3, 1, 0.01).parent.add(GROUND, 'mudSlide', 1, 8, 0.1).parent.add(GROUND, 'mossSpeed', 1, 1.5, 0.01);
  f('Movement effects', [['readyFlash', 0, 2, 0.05], ['skidMin', 0, 1.5, 0.05]]);
  {
    const b = gui.addFolder('Bow curve');
    for (const [k, min, max, step] of [['rangeMin', 0.5, 10, 0.1], ['rangeMax', 10, 34, 0.5], ['rangeCurve', 0.5, 3, 0.05], ['damageMax', 1, 6, 0.1], ['damageCurve', 0.5, 3, 0.05], ['knockMax', 0, 24, 0.5], ['perfectDamage', 3, 12, 0.5], ['perfectWindow', 0.04, 0.3, 0.01]]) b.add(ARROW, k, min, max, step);
  }
  {
    const c = gui.addFolder('Combat rules');
    for (const [k, min, max, step] of [['nockTime', 0, 0.8, 0.01], ['lungeRange', 1.5, 7, 0.1], ['lungeTell', 0.1, 1, 0.01], ['lungeDist', 1, 8, 0.1], ['lungeTime', 0.1, 0.8, 0.01], ['lungeRecover', 0, 1.5, 0.05], ['lungeCd', 0.5, 6, 0.1], ['bodySpeed', 4, 30, 0.5], ['bodySpeedPerfect', 4, 40, 0.5], ['bodyLife', 0.2, 1.5, 0.05], ['guardChip', 0, 3, 0.1], ['guardShare', 0, 1, 0.01], ['golemOpen', 0.4, 2.5, 0.05], ['lead', 0, 1.2, 0.05], ['spawnNear', 11, 24, 0.5], ['spawnFar', 11, 26, 0.5], ['packDelay', 0, 8, 0.1], ['packMax', 3, 8, 1]]) c.add(COMBAT, k, min, max, step);
  }
  {
    // How hard the trial is (src/trial.js). A change applies from the next run.
    const r = gui.addFolder('Trial rules (next run)');
    for (const [k, min, max, step, name] of [['hurt', 0.5, 3, 0.05, 'creature damage'], ['tough', 0.5, 3, 0.05, 'creature health'], ['allyHeal', 0, 1.5, 0.05, 'teammate healing'], ['hold', 0.1, 1.5, 0.01, 'tank holds creatures'], ['pickups', 0, 5, 1, 'pick-ups per run'], ['heal', 0, 2, 0.05, 'healing between waves']]) r.add(RULES, k, min, max, step).name(name);
  }
  {
    // Worlds: the chop at the elder tree, the flight between worlds, how each world deepens.
    const w = gui.addFolder('Worlds');
    for (const [o, k, min, max, step, name] of [
      [CHOP, 'reach', 0.5, 3, 0.05, 'chop: reach from the bark'], [CHOP, 'stroke', 0.3, 1.5, 0.01, 'chop: seconds per stroke'], [CHOP, 'base', 3, 20, 1, 'chop: strokes on the first level'], [CHOP, 'grow', 0, 6, 1, 'chop: more strokes per level'],
      [CHOP, 'still', 0.5, 7, 0.1, 'chop: stops above this speed'], [CHOP, 'stagger', 0, 2, 0.05, 'chop: a hit rests the axe'], [CHOP, 'crowd', 4, 30, 1, 'chop: no new pack above this many'],
      [JOURNEY, 'land', 1, 5, 0.1, 'flight: glide in'], [JOURNEY, 'hop', 0.25, 1, 0.01, 'flight: one hop'], [JOURNEY, 'lift', 1.5, 6, 0.1, 'flight: take off'], [JOURNEY, 'load', 1, 8, 0.1, 'flight: loading screen'], [JOURNEY, 'view', 1, 1.8, 0.01, 'flight: wider view'],
      [DEPTH, 'hurt', 0, 0.5, 0.01, 'each world: creature damage'], [DEPTH, 'tough', 0, 0.5, 0.01, 'each world: creature health'], [DEPTH, 'count', 0, 0.5, 0.01, 'each world: slimes'],
    ]) w.add(o, k, min, max, step).name(name);
  }
  gui.add(debug, 'hitboxes').name('Show hitboxes (H)');
  const fol = { density: world.foliage.level };
  gui.addFolder('Foliage').add(fol, 'density', world.foliage.levels).onChange((v) => world.foliage.setDensity(v));
  atmo.gui(gui);
  mood.gui(gui);
  camZoom.gui(gui);
  coop.gui(gui);
  abilities.gui(gui);
  party.gui(gui);
  touch.gui(gui);
  pads.gui(gui);
  soundscape.gui(gui);
  edgeGui(gui);
  hudGui(gui);
  vision.gui(gui);
  inkGui(gui);
  const wf = gui.addFolder('Wind');
  for (const [k, min, max, step] of [['strength', 0, 2.5, 0.05], ['gustiness', 0, 2.5, 0.05], ['bandSpeed', 1, 16, 0.1], ['sheen', 0, 1.5, 0.05]]) wf.add(WIND_TUNE, k, min, max, step);
  f('Camera', [['camFollowK', 1, 30, 0.5], ['camLook', 0, 0.5, 0.01], ['camLookFull', 0, 0.6, 0.01], ['camLookMax', 0, 6, 0.1], ['camWidenFull', 0, 0.2, 0.005]]);
  heroPop.gui(gui);
  {
    const c = gui.addFolder('Title shot');
    for (const [k, min, max, step] of [['pitch', 8, 55, 0.5], ['yaw', -45, 45, 0.5], ['zoom', 1, 5, 0.05], ['ahead', 0, 12, 0.1], ['side', -6, 6, 0.1], ['facing', -180, 180, 1], ['clear', 1, 16, 0.5], ['driftYaw', 0, 12, 0.1], ['driftPitch', 0, 5, 0.1], ['driftZoom', 0, 0.2, 0.005], ['driftPan', 0, 3, 0.05], ['driftPeriod', 10, 120, 1], ['settle', 0.3, 4, 0.05], ['vitalsAt', 0, 4, 0.05]]) c.add(OPENING, k, min, max, step);
    const e = gui.addFolder('Ending shot');
    for (const [k, min, max, step] of [['endZoom', 1, 4, 0.05], ['endPitch', 15, 55, 0.5], ['endTurn', -30, 30, 0.5], ['endSide', 0, 0.4, 0.01], ['endClear', 1, 16, 0.5], ['endIn', 0.5, 6, 0.1], ['endDrift', 0, 0.06, 0.002], ['endCard', 0.3, 4, 0.05], ['endPace', 0.05, 1, 0.01], ['endRing', 0, 4, 0.1]]) e.add(OPENING, k, min, max, step);
  }
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------
const hud = new Hud(S);
const guardianBar = new GuardianBar(document.getElementById('hud'));
const banner = (html, t) => hud.banner(html, t);
const flow = new Flow(
  {
    S, params, state, player, camera, colliders: world.colliders, banner,
    makeTarget: (guard) => makeTarget(S, { guard }),
    spawn: (e, x, z) => spawnEnemy(e, x, z),
    remove: (e) => {
      fx.burst(tmp.set(e.pos.x, 1, e.pos.z), P.stumpTop, 14, { speed: 3, up: 3, size: 0.12, life: 0.6 });
      e.dead = true;
    },
    onDone: (skipped) => {
      // The warm-up never counts toward the run.
      Object.assign(state, { shots: 0, hits: 0, kills: 0, score: 0, tally: {}, phase: 'intermission', phaseT: skipped ? 1.2 : START_REST + 0.4 });
      if (!skipped) banner('The trial begins<small>Survive, and earn your way home</small>', 2.2);
    },
  },
  { enabled: !SHOT && !params.has('test') }
);
document.getElementById('restart2').addEventListener('click', () => restart());
document.getElementById('resume').addEventListener('click', () => setPaused(false));
// Settings (src/settings.js): a plaque in the pause screen; any module adds its own rows.
settings.mount(document.getElementById('pause'));
gameSettings({
  sfx, party,
  replayWarmup: () => {
    flow.replay();
    restart();
    setPaused(false);
  },
});

// ---------------------------------------------------------------------------
// Gameplay helpers
// ---------------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -ARROW.height);
const aimPoint = player.aimPoint; // the first hunter's aim; each hunter has its own
const aimDir = player.aimDir;
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

let lastCover = null; // the cover piece the last collideCircle call pushed against
function collideCircle(pos, r) {
  let hitCover = false;
  for (const c of world.colliders) {
    const dx = pos.x - c.x;
    const dz = pos.z - c.z;
    const d = Math.hypot(dx, dz);
    const min = c.r + r;
    if (d < min && d > 1e-5) {
      pos.x = c.x + (dx / d) * min;
      pos.z = c.z + (dz / d) * min;
      hitCover = true;
      lastCover = c;
    }
  }
  const d = Math.hypot(pos.x, pos.z);
  if (d > PLAY_R - r) {
    pos.x *= (PLAY_R - r) / d;
    pos.z *= (PLAY_R - r) / d;
  }
  return hitCover;
}

function spawnEnemy(typeId, x, z) {
  const e = typeof typeId === 'string' ? createEnemy(S, M, typeId) : typeId;
  typeId = e.typeId;
  if (trial.mods.slimeHop !== 1 && e.type.hop) e.type.hop /= trial.mods.slimeHop;
  e.pos.set(x, 0, z);
  // Enemies ignore cast shadows: the 3x trees throw long shade across the glade,
  // and danger has to read at full brightness inside it.
  e.group.traverse((o) => o.isMesh && (o.receiveShadow = false));
  e.bar = new HpBar(scene, { width: Math.max(0.75, e.r * 1.5), height: 0.08, color: '#ece6dc', lagColor: '#d8b46a', seg: e.guardian ? 'guardian' : 'creature', max: () => e.type.hp });
  scene.add(e.group);
  enemies.push(e);
  if (e.guardian) hud.banner(`${e.guardian.name}<small>${e.guardian.title}</small>`, 2.4);
  if (!SLIMES.has(typeId) && !e.practice) {
    // Tougher in a party, and by the tier's rule (src/trial.js).
    const mul = (party.active ? party.hpMul() : 1) * trial.mods.tough;
    if (mul !== 1) {
      e.type = { ...e.type, hp: e.type.hp * mul };
      e.hp = e.type.hp;
    }
    if (party.active && e.guardian) party.onGuardian(e);
  }
  fx.burst(tmp.set(x, 0.2, z), typeId === 'spitter' ? P.leaf : P.dust, 10 + e.r * 8, { speed: 2.5, up: 2.5, size: 0.14, life: 0.6 });
  return e;
}

// Whom creatures appear around: the hunter, or with two hunters one of them, picked anew
// each time, and never right beside the other one.
const spawnAround = () => (hunters.length > 1 ? hunters[Math.floor(Math.random() * hunters.length)] : player).pos;
const clearOfHunters = (x, z) => hunters.length < 2 || hunters.every((h) => Math.hypot(h.pos.x - x, h.pos.z - z) > COMBAT.spawnNear - 2);
function spawnPoint(typeId) {
  if (typeId === 'spitter') {
    // Spitters root themselves in the open, out of sight but within reach of the archer,
    // away from the rim and from each other.
    return spawnSpot(spawnAround(), PLAY_R - 1.6, world.colliders, {
      near: 12,
      far: 17,
      keep: (x, z) => clearOfHunters(x, z) && !enemies.some((e) => e.typeId === 'spitter' && Math.hypot(e.pos.x - x, e.pos.z - z) < 4),
    });
  }
  return spawnSpot(spawnAround(), PLAY_R, world.colliders, { keep: clearOfHunters });
}

const SLIMES = new Set(['small', 'purple', 'big']);
function killEnemy(e, arrow, launch) {
  // Score now; the body inflates for a beat and then pops (see updateEnemies).
  e.dying = 0;
  onKillParty(e, arrow);
  if (!e.practice) {
    const sap = perks.onKill(e, { enemies, hit: (o, d) => allyHit(o, d, player), burst: (p, c, n, o) => fx.burst(p, c, n, o) });
    if (sap) healPlayer(sap, arrow?.by || player);
  }
  const pts = Math.round(e.type.score * FOCUS_MULT[state.focus]);
  state.score += pts;
  if (!e.practice) state.kills++;
  if (pts) hud.floater(new THREE.Vector3(e.pos.x, e.barHeight(), e.pos.z), `+${pts}`, 'heal');
  state.hitStop = 0.05;
  if (e.lunge) e.mat.emissive.set(0xffffff);
  if (arrow && !e.practice && SLIMES.has(e.typeId)) {
    // Bodies fly: strong arrows launch what they kill; a body knocked loose by
    // another body keeps most of that body's speed.
    if (launch) launchBody(e, launch.x, launch.z, launch.speed, arrow);
    else if (arrow.power >= 1) launchBody(e, arrow.vel.x, arrow.vel.z, arrow.perfect ? COMBAT.bodySpeedPerfect : COMBAT.bodySpeed, arrow);
  }
  if (arrow && !e.practice) {
    arrow.kills = (arrow.kills || 0) + 1;
    const n = arrow.kills;
    state.bestSkewer = Math.max(state.bestSkewer || 0, n);
    if (n === 2) state.skewers = (state.skewers || 0) + 1;
    if (LAB.skewer && n >= 2) {
      // One arrow, several kills: the signature moment gets louder with each body.
      state.score += skewerBonus(n) - skewerBonus(n - 1);
      hud.floater(new THREE.Vector3(e.pos.x, e.barHeight() + 0.7, e.pos.z), `${skewerName(n)}  +${skewerBonus(n)}`, 'crit skewer');
      state.hitStop = Math.min(0.16, 0.05 + 0.03 * n);
      state.shake = Math.max(state.shake, Math.min(0.5, 0.16 + 0.07 * n));
      fx.burst(tmp.set(e.pos.x, 1, e.pos.z), '#fff1c1', 8 + n * 4, { speed: 4 + n, up: 3, size: 0.1, life: 0.5, gravity: 0 });
    }
  }
}

function popEnemy(e) {
  e.dead = true;
  sfx.pop(e.r, e.pos);
  const c = P[e.type.color];
  const p = tmp.set(e.pos.x, e.body.position.y + e.r * 0.8, e.pos.z);
  fx.burst(p, c, 14 + Math.round(e.r * 14), { speed: 4 + e.r * 2, up: 4, size: 0.12 + e.r * 0.12, life: 0.75 });
  if (e.typeId === 'golem') fx.burst(p, P.moss, 12, { speed: 4, up: 4, size: 0.18, life: 0.8 });
  if (e.typeId === 'spitter') fx.burst(p, P.leaf, 10, { speed: 3, up: 3, size: 0.12, life: 0.7 });
  fx.burst(p, '#ffffff', 6, { speed: 3, up: 3, size: 0.08, life: 0.4 });
  state.shake = Math.max(state.shake, 0.12 + e.r * 0.1);
}

// Which side of the enemy the arrow struck, from arrow travel vs enemy facing.
// > 0.45 means the arrow travels the way the enemy faces: it hit the back.
function hitSide(e, arrow) {
  const f = tmp.set(Math.sin(e.yaw || 0), 0, Math.cos(e.yaw || 0));
  const d = new THREE.Vector3(arrow.vel.x, 0, arrow.vel.z).normalize();
  return d.dot(f);
}

// Guard and opening: a tough creature that is not open only takes chip damage (a third
// of the arrow, at most COMBAT.guardChip). Its opening is the moment its tell or its weak
// side gives you: a boar stunned on cover or skidding, a golem after its slam or from
// behind, a beetle from behind, a spitter mid-spit, from behind, or with its hood broken.
// Anything stunned is open, so a wall slam makes an opening too.
const GUARDED = new Set(['boar', 'beetle', 'golem', 'spitter']);
function isOpen(e, side) {
  if (e.opens) return e.opens(side); // the warm-up's guarded straw target (src/flow.js)
  if (e.stun > 0 || e.markT > 0) return true; // stunned, pinned or marked (src/abilities.js)
  if (e.typeId === 'boar') return e.state === 'skid' || !!e.weakNow?.();
  if (e.typeId === 'golem') return e.recover > 0 || side > 0.45;
  if (e.typeId === 'beetle') return side >= -0.3;
  if (e.typeId === 'spitter') return !e.hooded || e.hoodOpen() || side >= -0.3;
  return true;
}
// The ring shows what an arrow from where the archer stands would meet.
function updateOpenCue(dt) {
  const list = [];
  for (const e of enemies) {
    if (!(GUARDED.has(e.typeId) || e.opens) || e.dying >= 0 || e.dead || e.spawn < 1) continue;
    const dx = e.pos.x - player.pos.x;
    const dz = e.pos.z - player.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    // A creature hidden by the fog of war shows no ring: the ring would give it away.
    list.push({ e, open: e.seen !== false && isOpen(e, (dx * Math.sin(e.yaw || 0) + dz * Math.cos(e.yaw || 0)) / d) });
  }
  openCue.update(dt, list);
}

function hitEnemy(e, arrow) {
  const side = hitSide(e, arrow);
  const tough = GUARDED.has(e.typeId) || !!e.opens;
  const guarded = tough && !isOpen(e, side) && !gearB.fx.has('ironbark') && !arrow.noGuard;
  const at = new THREE.Vector3(e.pos.x, e.barHeight() - 0.2, e.pos.z);
  // Spitter hood: a perfect shot into it breaks it, and the spitter stays open after.
  if (e.hooded && guarded && arrow.perfect) {
    e.breakHood();
    tally('hoodBreak');
    hud.floater(at, 'Hood broken', 'crit');
    fx.burst(arrow.pos, P.leaf, 12, { speed: 3.5, up: 3, size: 0.1, life: 0.6 });
  }
  // A shell on a creature outside the guard rule (a guardian) still turns arrows away.
  if (!tough && e.shelled && side < -0.3 && !arrow.perfect && !gearB.fx.has('ironbark')) {
    e.blockT = 1;
    sfx.hit('deflect', { pos: e.pos });
    hud.floater(at, 'Blocked', 'block');
    fx.burst(arrow.pos, '#ffffff', 6, { speed: 3, up: 2, size: 0.05, life: 0.25 });
    return 'deflect';
  }
  let dmg = arrow.dmg;
  let tag = arrow.perfect ? 'perfect' : dmg >= 3 ? 'crit' : '';
  if (guarded) {
    dmg = Math.round(Math.min(COMBAT.guardChip, arrow.dmg * COMBAT.guardShare) * 100) / 100;
    tag = 'block';
    e.blockT = 1;
    tally('guardHit');
  } else if (tough) tally('openHit');
  if (e.weakNow?.() && !guarded) {
    dmg *= 2;
    tag = 'weak';
  }
  if (e.weakBack && side > 0.45) {
    dmg *= 3;
    tag = 'weak';
    tally('weakHit');
  }
  dmg *= gearB.dmgMul * perkB.dmgMul * (e.markT > 0 ? ABIL.mark.bonus : 1);
  if (tag === 'weak' && gearB.fx.has('hawkeye')) dmg *= 1.5;
  if (arrow.perfect && gearB.fx.has('widow')) dmg *= 1.5;
  if (gearB.crit && Math.random() < gearB.crit) {
    dmg *= 2;
    if (!tag) tag = 'crit';
  }
  e.hp -= dmg;
  party.addThreat(e, arrow.by || player, dmg * (gearB.fx.has('quiet') ? 0.5 : 1));
  e.flash = 1;
  e.hitT = 1;
  if (arrow.bounced) tally('bankHit');
  if (!arrow.counted) {
    arrow.counted = true;
    state.hits++;
    if (arrow.perfect) {
      state.perfects++;
      state.focus = Math.min(5, state.focus + 1);
      state.focusT = 4;
      if (gearB.fx.has('focus')) healPlayer(2, arrow.by);
      if (gearB.fx.has('gloop')) (arrow.by || player).gloopT = 3;
      abilities.onPerfect(arrow.by || player); // a perfect hit shortens the cooldowns
    }
  }
  e.bar.set(Math.max(0, e.hp) / e.type.hp);
  tmp.copy(arrow.vel).setY(0).normalize();
  const kb = (arrow.perfect ? 22 : ARROW.knock(arrow.power)) * (gearB.fx.has('heavy') && arrow.power >= 1 ? 2 : 1);
  e.kb.addScaledVector(tmp, kb / e.r / (e.type.kbResist || 1));
  if (arrow.perfect) e.slamWatch = 0.35; // knocked into cover soon = wall slam
  const shown = String(Math.round(dmg * 10) / 10);
  hud.floater(at, tag === 'weak' ? `${shown}!` : shown, tag);
  sfx.hit(tag, { open: tough && !guarded, pos: e.pos });
  fx.burst(arrow.pos, P[e.type.color], 6, { speed: 3, up: 2.5, size: 0.1, life: 0.45 });
  flow.onHit(e, arrow, guarded);
  if (!e.practice) perks.onHit(e);
  arrow.onHit?.(e); // an ability's arrow: pin, leap on, burst (src/abilities.js)
  if (e.hp <= 0 && !(e.dying >= 0)) killEnemy(e, arrow); // an ability's blast may have killed it already
  return 'hit';
}

function spawnThorn(from, dir) {
  const mesh = thornPool.pop() || makeThornMesh(S, M);
  scene.add(mesh);
  mesh.position.copy(from);
  mesh.lookAt(from.clone().add(dir));
  sfx.spit(from);
  thorns.push({ mesh, pos: mesh.position, vel: dir.clone().multiplyScalar(8.5), age: 0 });
  fx.burst(from, P.spitter, 5, { speed: 1.5, up: 1, size: 0.07, life: 0.3 });
}

function updateThorns(dt) {
  for (let i = thorns.length - 1; i >= 0; i--) {
    const t = thorns[i];
    t.age += dt;
    const p0 = t.pos.clone();
    t.pos.addScaledVector(t.vel, dt);
    t.mesh.rotateZ(dt * 12);
    let gone = t.age > 2.6;
    for (const h of hunters) {
      if (gone || h.downed || segCircle(p0, t.pos, h.pos.x, h.pos.z, TUNE.playerHurtR + 0.1) < 0) continue;
      damagePlayer(20, t.pos, 'a thorn spitter', h);
      gone = true;
    }
    if (!gone && party.active && party.segHit(p0, t.pos, 20, segCircle)) gone = true;
    if (!gone) for (const c of world.colliders) if (Math.hypot(c.x - t.pos.x, c.z - t.pos.z) < c.r && c.h > 0.9) gone = true;
    if (gone) {
      fx.burst(t.pos, P.thorn, 5, { speed: 2, up: 1.5, size: 0.07, life: 0.35 });
      scene.remove(t.mesh);
      thornPool.push(t.mesh);
      thorns.splice(i, 1);
    }
  }
}

// Ground slam at p: shockwave ring, dust, and damage to the archer inside the radius.
function slamAt(p, radius, damage, by) {
  sfx.slam(p, radius / 2.6);
  fx.burst(p, P.dust, 26, { speed: 7, up: 2.5, size: 0.2, life: 0.6 });
  shockwave(p, radius);
  world.foliage.impulse(p.x, p.z, radius * 1.3);
  state.shake = Math.max(state.shake, 0.4);
  for (const h of hunters) if (Math.hypot(h.pos.x - p.x, h.pos.z - p.z) < radius + TUNE.playerHurtR) damagePlayer(damage, p, by, h);
  party.areaHit(p, radius, damage, by);
}

function golemSlam(e, radius) {
  sfx.slam(e.pos);
  const p = new THREE.Vector3(e.pos.x + Math.sin(e.yaw) * 0.9, 0.1, e.pos.z + Math.cos(e.yaw) * 0.9);
  fx.burst(p, P.dust, 22, { speed: 7, up: 2.5, size: 0.18, life: 0.6 });
  fx.burst(p, P.rock, 10, { speed: 5, up: 5, size: 0.14, life: 0.7 });
  shockwave(p, radius);
  world.foliage.impulse(p.x, p.z, radius * 1.3);
  state.shake = Math.max(state.shake, 0.3);
  for (const h of hunters) if (Math.hypot(h.pos.x - p.x, h.pos.z - p.z) < radius + TUNE.playerHurtR) damagePlayer(35, p, 'a mossy golem', h);
  party.areaHit(p, radius, 35, 'a mossy golem');
  e.recover = COMBAT.golemOpen; // how long the golem stays open after its slam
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

function damagePlayer(amount, from, by = '', player = hunters[0]) {
  if (player.invuln > 0 || state.over || rollIframes(player) || player.downed || state.phase === 'travel') return;
  amount = Math.round(amount * trial.mods.hurt); // the tier's rule (src/trial.js)
  goal()?.stagger(player); // a hit knocks the axe down (the elder tree)
  if (gearB.fx.has('bramble')) brambleAt(from);
  if (state.bulwark > 0 || player.shield > 0) {
    // Gear (Bulwark, Mossback Mantle) or a healer's shield takes the hit first.
    if (state.bulwark > 0) {
      state.bulwark--;
      amount = 0;
    } else {
      const s = Math.min(player.shield, amount);
      player.shield -= s;
      amount -= s;
    }
    if (amount <= 0) {
      player.invuln = TUNE.invuln;
      hud.floater(new THREE.Vector3(player.pos.x, 2.2, player.pos.z), 'Absorbed', 'block');
      return;
    }
  }
  state.killedBy = by;
  state.damageTaken += Math.min(amount, player.hp);
  state.focus = 0;
  state.focusT = 0;
  state.waveHit = true;
  player.hp = Math.max(0, player.hp - amount);
  player.invuln = TUNE.invuln;
  input.feedback('hurt', 1, player.slot);
  player.bar.set(player.hp / TUNE.maxHp);
  hud.floater(new THREE.Vector3(player.pos.x, 2.2, player.pos.z), `-${amount}`, 'hurt');
  tmp.set(player.pos.x - from.x, 0, player.pos.z - from.z).normalize();
  player.vel.addScaledVector(tmp, 12);
  player.hurtT = 1;
  sfx.hurt();
  state.shake = 0.35;
  fx.burst(tmp.set(player.pos.x, 1, player.pos.z), '#ff6b6b', 10, { speed: 3, up: 3, size: 0.1, life: 0.5 });
  if (player.hp <= 0) {
    if (party.tryDownPlayer(player)) downPlayer(player);
    else gameOver();
  }
}

function gameOver() {
  state.over = true;
  party.onEnd(false);
  for (const h of hunters) {
    h.downed = false;
    h.drawing = false;
    h.deadT = Math.max(0, h.deadT);
    h.rollAge = -1;
    h.rig.root.visible = true;
  }
  showEnd();
}

// A world's tenth level is cleared. The run does not end (Noah, 7 December): the
// great bird comes for the party and carries it to the next world (src/journey.js).
// Clearing the first world is the tier's clear: it is recorded here, when it happens.
function worldCleared() {
  const def = world.def;
  const index = worldIndex(state.wave);
  state.phase = 'travel';
  state.toSpawn = 0;
  trial.groups = [];
  for (const h of hunters) {
    h.drawing = false;
    h.draw = 0;
    h.invuln = 0;
    h.chop = -1;
    h.rig.root.visible = true;
    h.rig.setDraw(0, false);
  }
  party.onWaveClear(); // anyone down is back on their feet for the flight
  // The health bonus is the party's average, so a second hunter does not double it.
  const bonus = 1000 * trial.tier * (index + 1) + Math.round(hunters.reduce((s, h) => s + h.hp, 0) / hunters.length) * 10;
  state.score += bonus;
  state.worlds = (state.worlds || 0) + 1;
  let small = def.cleared;
  if (index === 0) {
    // A run started from a later level (?wave=N) is practice: it never sets a record,
    // except under ?test=1 where the scripted checks need the unlock.
    const practice = (trial.startWave > 0 || trial.practice) && !params.has('test');
    const res = records.clear(trial.tier, state.runTime, practice);
    state.won = true;
    state.clear = { time: state.runTime, newTime: res.newTime, prevTime: res.prevTime, unlockedTier: res.unlockedTier, bonus };
    if (res.unlockedTier && !practice) trial.next = records.setTier(res.unlockedTier);
    banner(`${tierLabel(trial.tier)} cleared<small>${small}</small>`, 2.6);
  } else banner(`${def.name} cleared<small>${small}</small>`, 2.6);
  party.onEnd(true);
  renderTierPick();
  // The elder tree comes down first, and takes what is left of the grove with it.
  const chop = goal();
  state.travelT = chop ? CHOP.fall + 1.6 : 1.6;
  if (chop) chop.fell(hunters);
  else for (const e of enemies) if (!(e.dying >= 0) && !e.dead) killEnemy(e);
  state.travelChest = GEAR_ON;
  // A cleared world earns a perk too, once the tree is down and before the bird.
  if (PERKS_ON && !trial.practice) state.perkAt = state.time + Math.max(1.1, state.travelT - 0.4);
}
// Between the clear and the bird: the tree's fall, the world's chest, then the flight.
function updateTravel(dt) {
  if (journey.active || journey.flying) return;
  state.travelT -= dt;
  if (state.travelT > 0 || menuUp() || state.perkAt || (state.chests && state.chests.length)) return;
  if (state.travelChest) {
    // The world's chest: two picks from four, before the bird arrives.
    state.travelChest = false;
    state.travelT = 0.6;
    gearUI.openChest(chestRoll(trial.tier, null, Math.random, 4), 2, `${world.def.name} cleared · final chest`);
    return;
  }
  const next = worldIndex(state.wave) + 1;
  const to = WORLDS[next % WORLDS.length];
  journey.begin({ index: next, name: to.name, levels: [firstLevel(next), firstLevel(next) + WORLD_LEN - 1], goal: to.goal, how: to.how });
}
// Under the loading screen: the next world replaces this one, a little harder.
function enterWorld(index) {
  for (const e of enemies) {
    e.bar.dispose(scene);
    e.dispose?.();
    scene.remove(e.group);
  }
  enemies.length = 0;
  for (const t of thorns) {
    scene.remove(t.mesh);
    thornPool.push(t.mesh);
  }
  thorns.length = 0;
  while (arrows.list.length) arrows.remove(0);
  world.load(WORLDS[index % WORLDS.length]);
  goal()?.reset();
  setDepth(index);
  hunters.forEach((h, i) => {
    const [x, z] = startSpot(i);
    h.pos.x = x;
    h.pos.z = z;
    h.vel.set(0, 0, 0);
  });
  placeParty();
  camTarget.set(world.start.x, 0, world.start.z);
}
// Who flies: every hunter and every AI teammate.
const riders = () => [...hunters.map((h) => ({ obj: h.rig.root, pos: h.pos })), ...party.members.map((m) => ({ obj: m.hero.g, pos: m.pos }))];
// Open ground for the bird beside `near`: the closest of a ring of spots that is clear
// of cover and inside the glade.
function landingSpot(near) {
  const out = new THREE.Vector3();
  let best = 1e9;
  for (let ring = 0; ring < 3; ring++) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.4;
      const d = 4.5 + ring * 2.5;
      const x = near.x + Math.cos(a) * d;
      const z = near.z + Math.sin(a) * d;
      if (Math.hypot(x, z) > PLAY_R - 4) continue;
      if (world.colliders.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 3.2)) continue;
      if (hunters.some((h) => Math.hypot(h.pos.x - x, h.pos.z - z) < 3.4) || party.members.some((m) => Math.hypot(m.pos.x - x, m.pos.z - z) < 3.4)) continue;
      // Prefer screen right of the party and a little up the screen: the bird lands in view.
      const score = d - (x - near.x) * 0.5 + (z - near.z) * 0.9;
      if (score < best) {
        best = score;
        out.set(x, 0, z);
      }
    }
    if (best < 1e9) break;
  }
  if (best === 1e9) out.set(near.x * 0.5, 0, near.z * 0.5);
  return out;
}

// The end card. A run ends only when the party falls (the worlds go on without end),
// so the card says how far it got: the level and the world, and whether this run
// cleared the trial's ten levels on the way. It records the run against the personal
// bests of its tier and offers the tier for the next run.
function showEnd() {
  const tier = trial.tier;
  // A run started from a later level (?wave=N) is practice: it never sets a record,
  // except under ?test=1 where the scripted checks need the unlock.
  const practice = (trial.startWave > 0 || trial.practice) && !params.has('test');
  const res = records.finish(tier, { score: state.score, wave: state.wave }, practice);
  const prev = res.prev;
  hud.best = records.of(tier).score;
  const acc = state.shots ? Math.round((state.hits / state.shots) * 100) : 0;
  const bestLine = res.newScore
    ? prev.score ? `New best, up ${(state.score - prev.score).toLocaleString()}` : 'New best'
    : `${prev.score.toLocaleString()} (${(prev.score - state.score).toLocaleString()} short)`;
  const index = worldIndex(state.wave);
  const clear = state.clear; // set when this run cleared the trial's ten levels
  const won = !!clear;
  const rows = [['Level reached', index > 0 ? `${state.wave} · world ${index + 1}, ${world.def.name}` : `${state.wave} of ${WAVE_COUNT}`, won]];
  if (clear) rows.push(['Trial cleared in', `${fmtTime(clear.time)}${clear.newTime ? (clear.prevTime ? `, new best (${fmtTime(clear.prevTime)} before)` : ', new best') : ''}`]);
  rows.push(
    ['Time survived', fmtTime(state.runTime)],
    ['Creatures felled', state.kills],
    ['Accuracy', `${acc}% (${state.hits}/${state.shots})`],
    ['Score', state.score.toLocaleString(), true],
    ['Best', bestLine],
  );
  const u = clear && clear.unlockedTier ? TIERS[clear.unlockedTier - 1] : null;
  const fell = state.killedBy ? `Felled by ${state.killedBy} on level ${state.wave}` : `Felled on level ${state.wave}`;
  const by = u ? `${tierLabel(u.n)} unlocked: ${u.name}. ${fell}.` : fell;
  const $ = (id) => document.getElementById(id);
  $('gameover').classList.toggle('won', won);
  $('go-eyebrow').textContent = won ? `${tierLabel(tier)} cleared` : `${tierLabel(tier)} · ${TIERS[tier - 1].name}`;
  $('go-title').textContent = won ? 'The journey ends' : index > 0 ? 'The grove falls quiet' : 'The glade falls quiet';
  $('go-by').textContent = by;
  // Ten pips for the world the run ended in: levels cleared, the one it fell on, and
  // what was left.
  const cleared = stageOf(Math.max(1, state.wave)) - 1;
  $('go-pips').replaceChildren(
    ...Array.from({ length: WORLD_LEN }, (_, i) => {
      const p = document.createElement('i');
      p.className = (i < cleared ? 'done' : i === cleared ? 'fell' : '') + (waveAt(firstLevel(index) + i).guardian ? ' guardian' : '');
      return p;
    })
  );
  $('go-stats').replaceChildren(
    ...rows.map(([k, v, hl]) => {
      const tr = document.createElement('tr');
      if (hl) tr.className = 'hl';
      const a = document.createElement('td');
      a.textContent = k;
      const b = document.createElement('td');
      b.textContent = String(v);
      tr.append(a, b);
      return tr;
    })
  );
  $('go-rewards').innerHTML = rewards.html();
  $('restart').firstChild.textContent = won ? 'Enter the trial again ' : 'Try again ';
  renderTierPick();
  const run = state.runId;
  state.cardAt = Infinity;
  setTimeout(() => {
    if (run !== state.runId || !state.over) return;
    $('gameover').classList.remove('hidden');
    state.cardAt = performance.now();
  }, opening.cardDelay); // after a fall the ending shot plays first (src/opening.js)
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

const FOCUS_MULT = [1, 1.25, 1.5, 2, 2.5, 3];
// How far an arrow released at this draw will reach (the bow curve in fx.js).
// These take the hunter they are about; without one they mean the first hunter.
const isPerfect = (player = hunters[0]) => player.draw >= 1 && (player.eagleT > 0 || (player.fullAge >= 0 && player.fullAge <= ARROW.perfectWindow)); // eagleT: Eagle Eye
const UP = new THREE.Vector3(0, 1, 0);

function fireArrow(player = hunters[0]) {
  const { rig: archer, aimDir } = player;
  const perfect = isPerfect(player);
  const dir = aimDir.clone();
  // Spawn on the aim line itself (player center + muzzle), not at the bow mesh,
  // so the arrow leaves along the aim.
  const origin = new THREE.Vector3(player.pos.x, ARROW.height, player.pos.z).addScaledVector(dir, ARROW.muzzle);
  const a = arrows.fire(origin, dir, player.draw, perfect);
  a.by = player; // whose arrow: threat and on-hit gear effects go to that hunter
  if (perfect && gearB.fx.has('splitshot')) for (const sgn of [-1, 1]) arrows.fire(origin.clone(), dir.clone().applyAxisAngle(UP, sgn * 0.17), player.draw, true).by = player;
  if (!perfect && player.draw >= 1 && gearB.fx.has('razortusk')) a.pierce = true;
  perks.onFire(a, {
    power: player.draw, perfect, dir,
    fire: (d) => Object.assign(arrows.fire(origin.clone(), d, player.draw, perfect), { by: player }),
    rotate: (d, ang) => d.applyAxisAngle(UP, ang),
  });
  tally(perfect ? 'shotPerfect' : player.draw >= 1 ? 'shotFull' : player.draw >= 0.5 ? 'shotHalf' : 'shotTap');
  // Nock beat: a short re-nock after every arrow. A short draw is short and soft by the
  // bow curve: enough to interrupt a lunge or finish something hurt, not enough to farm with.
  player.nockT = COMBAT.nockTime * (gearB.fx.has('quick') ? 0.6 : 1);
  sfx.release(player.draw, perfect, player.pos);
  input.feedback('release', perfect ? 1 : 0.35 + 0.4 * player.draw, player.slot);
  state.shots++;
  flow.onShot();
  archer.release();
  if (perfect) {
    state.shake = Math.max(state.shake, 0.18);
    fx.burst(origin, '#fff1c1', 12, { speed: 3, up: 1.5, size: 0.09, life: 0.4, gravity: 0 });
  } else if (player.draw >= 1) state.shake = Math.max(state.shake, 0.1);
  // Small recoil nudge opposite the shot, then speed recovers.
  player.vel.addScaledVector(dir, -TUNE.releaseNudge);
  player.recoverT = 0;
  return a;
}

const rolling = (player = hunters[0]) => player.rollAge >= 0;
const sliding = (player = hunters[0]) => player.slideT >= 0;
// A slide that meets low cover hops it: where the hop lands, or null when the cover is
// too tall, the far side is blocked by tall cover or the rim, or it is too deep.
function vaultLanding(pos, dir, r) {
  let hit = null;
  for (const c of world.colliders) {
    const dx = c.x - pos.x;
    const dz = c.z - pos.z;
    const d = Math.hypot(dx, dz) || 1e-6;
    if (d > c.r + r + TUNE.vaultReach) continue;
    if ((dx * dir.x + dz * dir.z) / d < 0.5) continue;
    if (c.h > TUNE.vaultMaxH) return null;
    hit = hit && hit.h >= c.h ? hit : c;
  }
  if (!hit) return null;
  for (let s = 0.2; s <= TUNE.vaultMaxDist; s += 0.1) {
    const x = pos.x + dir.x * s;
    const z = pos.z + dir.z * s;
    if (Math.hypot(x, z) > PLAY_R - r) return null;
    let blocked = false;
    for (const c of world.colliders) {
      if (Math.hypot(x - c.x, z - c.z) < c.r + r) {
        if (c.h > TUNE.vaultMaxH) return null;
        blocked = true;
      }
    }
    if (!blocked) return { x, z, dist: s, h: hit.h };
  }
  return null;
}

function startSlide(dir, speed, player = hunters[0]) {
  player.slideT = 0;
  const v = Math.min(TUNE.slideMaxSpeed, Math.max(speed, TUNE.topSpeed * TUNE.slideBoost));
  player.vel.copy(dir).setY(0).normalize().multiplyScalar(v);
  fx.burst(tmp.set(player.pos.x, 0.12, player.pos.z), P.dust, 8, { speed: 2.4, up: 1.2, size: 0.13, life: 0.45 });
  sfx.slide();
  flow.onSlide?.();
}
function endSlide(player = hunters[0]) {
  player.slideT = -1;
  if (player.vaultT >= 0) {
    player.vaultT = -1;
    player.pos.y = 0;
  }
  player.slideCd = TUNE.slideCooldown;
  // Hand off to normal movement without the draw slowdown snapping in.
  player.speedMul = 1;
  player.recoverT = 1;
}
const rollIframes = (player = hunters[0]) => rolling(player) && player.rollAge >= TUNE.rollIframeStart && player.rollAge <= TUNE.rollIframeEnd;
// Only one bow creaks at a time: the first hunter who is drawing.
const bowVoice = (h) => h === (hunters.find((x) => x.drawing) || hunters[0]);

// One hunter's frame. updateHunter is written once and runs for each hunter: inside
// it, `player`, `archer`, the aim and the helpers named in its signature all belong
// to the hunter being updated, so code there never has to say which hunter it means.
function updatePlayer(dt, h = hunters[0]) {
  updateHunter(dt, h, h.rig, h.aimDir, h.aimPoint, h.act);
}
function updateHunter(dt, player, archer, aimDir, aimPoint, { rolling, sliding, isPerfect, fireArrow, startSlide, endSlide }) {
  const inp = readInput(player.slot);
  if (player.downed) {
    // Down in a party: no input until a teammate picks you up.
    player.rollBuf = 0;
    player.slideBuf = 0;
    inp.moveX = inp.moveZ = 0;
    inp.draw = inp.slideHeld = false;
    if (player.slot === 0) mouseDown = false;
  }
  if (inp.aiming) {
    // A stick or a thumb aims: a direction, and a point that far ahead of the hunter.
    aimDir.set(inp.aimX, 0, inp.aimZ);
    aimPoint.set(player.pos.x + aimDir.x * inp.aimDist, ARROW.height, player.pos.z + aimDir.z * inp.aimDist);
  } else if (player.slot !== 0) {
    // No mouse for a second hunter: the aim keeps its direction and rides along.
    aimPoint.set(player.pos.x + aimDir.x * inp.aimDist, ARROW.height, player.pos.z + aimDir.z * inp.aimDist);
  } else {
    // Aim at the mouse projected onto the arrow-height plane.
    raycaster.setFromCamera(mouse, camera);
    if (raycaster.ray.intersectPlane(aimPlane, aimPoint)) {
      tmp.set(aimPoint.x - player.pos.x, 0, aimPoint.z - player.pos.z);
      if (tmp.lengthSq() > 0.01) aimDir.copy(tmp.normalize());
    }
  }

  // Direction is a unit vector; an analog stick pushed part way also runs slower.
  const move = new THREE.Vector3();
  if (!state.over) move.set(inp.moveX, 0, inp.moveZ);
  const moveMag = Math.min(1, move.length());
  if (moveMag > 0) move.normalize();
  const facing = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));

  // ---- Dodge roll: one charge, buffered, eased, no steering. ----
  const cdWas = player.dashCd;
  player.dashCd = Math.max(0, player.dashCd - dt);
  if (cdWas > 0 && player.dashCd <= 0 && !state.over) {
    sfx.rollReady();
    // Seen as well as heard: a cool sparkle at the chest and a toss of the cape.
    if (TUNE.readyFlash > 0) {
      fx.burst(tmp.set(player.pos.x, 1.1, player.pos.z), P.playerFx, Math.round(10 * TUNE.readyFlash), { speed: 1.6, up: 0.6, size: 0.07, life: 0.28, gravity: 0, spread: 1, drag: 6 });
      archer.flick?.(TUNE.readyFlash);
    }
  }
  player.rollBuf = Math.max(0, player.rollBuf - dt);
  player.endLag = Math.max(0, player.endLag - dt);
  if (player.rollBuf > 0 && player.dashCd <= 0 && !rolling() && !(player.vaultT >= 0) && !state.over) {
    player.rollBuf = 0;
    // Linear speed profile from v0 to v1 that covers rollDist (more if entered fast),
    // ending at a speed running or a slide can take over without a brake.
    const entry = Math.hypot(player.vel.x, player.vel.z);
    player.rollV1 = Math.min(TUNE.slideMaxSpeed, Math.max(TUNE.rollExitSpeed, entry * TUNE.rollCarry));
    player.rollV0 = Math.max((2 * TUNE.rollDist) / TUNE.rollTime - player.rollV1, player.rollV1);
    player.rollAge = 0;
    player.rollEase = 0;
    player.dashCd = TUNE.rollCooldown;
    flow.onRoll();
    player.slideT = -1;
    // No movement key held: roll toward the cursor.
    player.rollDir.copy(move.lengthSq() > 0 ? move : aimDir);
    player.drawBuffered = inp.draw;
    player.yaw = Math.atan2(player.rollDir.x, player.rollDir.z);
    if (!TUNE.rollKeepsDraw && player.drawing) {
      player.drawing = false;
      player.draw = 0;
    }
    fx.burst(tmp.set(player.pos.x, 0.15, player.pos.z), P.dust, 9, { speed: 2.6, up: 1.4, size: 0.13, life: 0.45 });
    sfx.roll();
    input.feedback('roll', 1, player.slot);
    world.foliage.kick(player.pos.x, player.pos.z, player.rollDir.x, player.rollDir.z);
  }

  // ---- Slide: buffered press, needs some speed, held to keep going. ----
  player.slideCd = Math.max(0, player.slideCd - dt);
  player.slideBuf = Math.max(0, player.slideBuf - dt);
  const hspd = Math.hypot(player.vel.x, player.vel.z);
  if (player.slideBuf > 0 && !rolling() && !sliding() && player.slideCd <= 0 && player.deadT < 0 && !state.over && hspd >= TUNE.slideMinSpeed) {
    player.slideBuf = 0;
    startSlide(tmp.set(player.vel.x, 0, player.vel.z).divideScalar(hspd), hspd);
  }

  // What is underfoot, eased so crossing an edge does not snap the speed.
  // Mud and moss are placed on the glade; another world (world.def, endless runs) has none.
  const inGlade = !world.def || world.def.id === 'glade';
  ground.group.visible = inGlade;
  const under = inGlade ? ground.at(player.pos.x, player.pos.z) : GROUND_NONE;
  player.groundMul = (player.groundMul ?? 1) + (under.speed - (player.groundMul ?? 1)) * expK(GROUND.blendK, dt);
  const slideDrag = under.slide;

  if (sliding() && player.vaultT >= 0) {
    // ---- Vault: an arc over low cover that keeps the slide's speed. ----
    const vt = player.vault;
    player.vaultT = Math.min(vt.dur, player.vaultT + dt);
    const k = player.vaultT / vt.dur;
    player.pos.x = vt.fx + (vt.tx - vt.fx) * k;
    player.pos.z = vt.fz + (vt.tz - vt.fz) * k;
    player.pos.y = Math.sin(Math.PI * k) * (vt.h + TUNE.vaultLift);
    if (k >= 1) {
      player.vaultT = -1;
      player.pos.y = 0;
      fx.burst(tmp.set(player.pos.x, 0.1, player.pos.z), P.dust, 7, { speed: 2.2, up: 1.2, size: 0.13, life: 0.45 });
      world.foliage.kick(player.pos.x, player.pos.z, player.vel.x, player.vel.z);
      if (!inp.slideHeld || state.over) endSlide();
    }
  } else if (sliding()) {
    player.slideT += dt;
    const floor = TUNE.topSpeed * TUNE.slideFloor * player.groundMul;
    const v0 = Math.hypot(player.vel.x, player.vel.z);
    const fr = TUNE.slideFriction * slideDrag;
    const v = v0 > floor ? floor + (v0 - floor) * Math.exp(-fr * dt) : v0 * Math.exp(-fr * dt);
    const dir = tmp.set(player.vel.x, 0, player.vel.z).normalize();
    if (move.lengthSq() > 0) dir.lerp(move, expK(TUNE.slideSteerK, dt)).normalize();
    player.vel.copy(dir).multiplyScalar(v);
    const hop = TUNE.vaultMaxH > 0 ? vaultLanding(player.pos, dir, TUNE.playerR) : null;
    if (hop) {
      player.vaultT = 0;
      player.vault = { fx: player.pos.x, fz: player.pos.z, tx: hop.x, tz: hop.z, h: hop.h, dur: Math.max(0.2, hop.dist / Math.max(v, TUNE.topSpeed)) };
      fx.burst(tmp.set(player.pos.x, 0.1, player.pos.z), P.dust, 5, { speed: 1.8, up: 1.4, size: 0.12, life: 0.4 });
      sfx.slide();
    } else player.pos.addScaledVector(player.vel, dt);
    player.stepT -= dt;
    if (player.stepT <= 0) {
      player.stepT = 0.05;
      fx.burst(tmp.set(player.pos.x, 0.06, player.pos.z), P.dust, 2, { speed: 1.2, up: 0.7, size: 0.11, life: 0.45 });
    }
    if (!inp.slideHeld || v < TUNE.slideEndSpeed || player.slideT >= TUNE.slideMaxTime || state.over) endSlide();
  } else if (rolling()) {
    const t0 = player.rollAge;
    player.rollAge = Math.min(TUNE.rollTime, player.rollAge + dt);
    const k = player.rollAge / TUNE.rollTime;
    const vMid = THREE.MathUtils.lerp(player.rollV0, player.rollV1, (t0 + player.rollAge) / 2 / TUNE.rollTime);
    player.pos.addScaledVector(player.rollDir, vMid * (player.rollAge - t0));
    player.rollEase = k;
    player.vel.copy(player.rollDir).multiplyScalar(THREE.MathUtils.lerp(player.rollV0, player.rollV1, k));
    player.stepT -= dt;
    if (player.stepT <= 0) {
      player.stepT = 0.06;
      fx.burst(tmp.set(player.pos.x, 0.08, player.pos.z), P.dust, 2, { speed: 1, up: 0.9, size: 0.1, life: 0.4 });
    }
    if (k >= 1) {
      player.rollAge = -1;
      player.endLag = TUNE.rollEndLag;
      if ((player.slideBuf > 0 || inp.slideHeld) && player.slideCd <= 0) {
        // Roll into slide: carry the roll's speed instead of braking.
        player.slideBuf = 0;
        player.endLag = 0;
        startSlide(move.lengthSq() > 0 ? move : player.rollDir, player.rollV1);
      } else if (move.lengthSq() > 0) {
        // Hand the roll's exit speed to running in the held direction.
        player.vel.copy(move).multiplyScalar(player.rollV1);
      } else {
        player.vel.copy(player.rollDir).multiplyScalar(player.rollV1);
      }
      fx.burst(tmp.set(player.pos.x, 0.1, player.pos.z), P.dust, 6, { speed: 2, up: 1.2, size: 0.12, life: 0.4 });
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
    if (player.endLag > 0 || player.deadT >= 0) mul = 0;
    player.speedMul = mul;
    const vlen = Math.hypot(player.vel.x, player.vel.z);
    let cap = TUNE.topSpeed * mul * player.groundMul;
    // Momentum: keep speed above run speed while moving the same way, bleeding it off
    // at overspeedDecay per second; the direction still follows the keys at accelK.
    let over = false;
    if (!player.drawing && mul >= 0.999 && vlen > cap && move.lengthSq() > 0) {
      const align = (move.x * player.vel.x + move.z * player.vel.z) / vlen;
      if (align > 0.5) {
        over = true;
        cap += (vlen - cap) * Math.exp(-TUNE.overspeedDecay * dt);
      }
    }
    const target = move.clone().multiplyScalar(cap * moveMag);
    let k = TUNE.accelK;
    if (move.lengthSq() === 0) k = TUNE.decelK;
    else if (vlen > 0.5 && move.dot(tmp.set(player.vel.x, 0, player.vel.z).divideScalar(vlen)) < Math.cos(THREE.MathUtils.degToRad(110))) k = TUNE.reverseK;
    // Skid: a hard stop or reversal from speed kicks up dust and leaves behind the feet.
    player.skidCd = Math.max(0, (player.skidCd || 0) - dt);
    if (k !== TUNE.accelK && vlen >= TUNE.topSpeed * TUNE.skidMin && player.skidCd <= 0 && player.endLag <= 0) {
      player.skidCd = 0.3;
      const ux = player.vel.x / vlen;
      const uz = player.vel.z / vlen;
      const fp = tmp.set(player.pos.x + ux * 0.25, 0.08, player.pos.z + uz * 0.25);
      fx.burst(fp, P.dust, 6, { speed: 2.2, up: 1, size: 0.13, life: 0.45 });
      fx.burst(fp, P.leaf, 4, { speed: 2.6, up: 2, size: 0.09, life: 0.6 });
      world.foliage.kick(player.pos.x, player.pos.z, ux, uz);
    }
    const a = expK(k, dt);
    if (over) {
      const d = tmp.set(player.vel.x, 0, player.vel.z).divideScalar(vlen).lerp(move, a).normalize();
      player.vel.set(d.x * cap, player.vel.y, d.z * cap);
    } else {
      player.vel.x += (target.x - player.vel.x) * a;
      player.vel.z += (target.z - player.vel.z) * a;
    }
    player.pos.addScaledVector(player.vel, dt);
  }
  if (!(player.vaultT >= 0) && collideCircle(player.pos, TUNE.playerR) && sliding()) {
    player.vel.multiplyScalar(0.5);
    endSlide();
  }

  // ---- Facing: toward movement normally, toward the cursor while drawing. ----
  let wantDir = null;
  let turnK = TUNE.turnMoveK;
  if (rolling()) {
    wantDir = player.rollDir;
    turnK = 60;
  } else if (player.drawing || player.castT > 0) {
    wantDir = aimDir; // castT: an ability was just cast along the aim
    turnK = TUNE.turnAimK;
  } else if (sliding()) {
    wantDir = tmp2.set(player.vel.x, 0, player.vel.z);
    turnK = 20;
  } else if (player.chop >= 0 && player.chopDir) {
    // Chopping (the elder tree): face the trunk.
    wantDir = player.chopDir;
    turnK = 16;
  } else if (move.lengthSq() > 0 && player.deadT < 0) {
    wantDir = move;
  }
  if (wantDir) {
    const want = Math.atan2(wantDir.x, wantDir.z);
    const d = Math.atan2(Math.sin(want - player.yaw), Math.cos(want - player.yaw));
    player.yaw += d * expK(turnK, dt);
  }
  archer.root.rotation.y = player.yaw;

  // ---- Bow draw ----
  // A draw pressed in the last 0.1 s of a roll is buffered and starts as the roll ends.
  player.nockT = Math.max(0, (player.nockT || 0) - dt);
  const canDraw = !state.over && (!rolling() || TUNE.rollKeepsDraw) && !(player.nockT > 0);
  if (inp.draw && canDraw) {
    if (!player.drawing) {
      player.drawing = true;
      player.draw = 0;
      player.drawAge = 0;
      player.fullAge = -1;
      player.cued = false;
      player.fullFlash = false;
    }
    player.releaseQueued = false;
    player.drawAge += dt;
    player.draw = Math.min(1, player.draw + (dt / TUNE.drawTime) * (player.drawRate || 1)); // drawRate: Quickdraw, Eagle Eye
    if (!player.cued && player.draw >= 1 - 0.15 / TUNE.drawTime) {
      player.cued = true;
      sfx.perfectCue();
    }
    if (player.draw >= 1) player.fullAge += dt;
    if (player.draw >= 1 && !player.fullFlash) {
      player.fullFlash = true;
      input.feedback('perfect', 1, player.slot);
      player.fullAge = 0;
    }
    // Glint while the perfect window is open.
    if (isPerfect()) {
      player.glintT -= dt;
      if (player.glintT <= 0) {
        player.glintT = 0.03;
        const bp = archer.bow.getWorldPosition(new THREE.Vector3());
        fx.burst(bp, '#fff1c1', 3, { speed: 2.2, up: 1.2, size: 0.08, life: 0.3, gravity: 0 });
      }
    }
  } else if (player.drawing) {
    if (rolling()) {
      // Only reachable with rollKeepsDraw: release during a roll fires as it ends.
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
  if (bowVoice(player)) sfx.bowDraw(player.draw, player.drawing, isPerfect());

  player.hurtT = Math.max(0, player.hurtT - dt * 3.5);
  if (player.deadT >= 0) player.deadT += dt;
  player.fallT = player.downed ? Math.max(0, player.fallT || 0) + dt : -1; // down in a party: lie there until picked up
  const spd = rolling() ? 0 : Math.hypot(player.vel.x, player.vel.z);
  const stepped = archer.animate(dt, {
    speed: spd,
    vel: player.vel,
    drawing: player.drawing,
    roll: rolling() ? player.rollAge / TUNE.rollTime : -1,
    slide: sliding(),
    hurt: player.hurtT,
    dead: player.deadT >= 0 ? player.deadT : player.fallT,
    chop: player.chop ?? -1,
    t: state.time,
  });
  if (stepped && !sliding()) sfx.footstep(Math.min(1, spd / TUNE.topSpeed), player.drawing);
  if (spd > 1 && !rolling() && !sliding()) {
    player.stepT -= dt;
    if (player.stepT <= 0) {
      player.stepT = 0.28;
      fx.burst(tmp.set(player.pos.x, 0.06, player.pos.z), P.dust, 2, { speed: 0.8, up: 0.8, size: 0.09, life: 0.4 });
    }
  }

  player.invuln = Math.max(0, player.invuln - dt);
  if (!state.over) archer.root.visible = player.invuln <= 0 || Math.floor(player.invuln * 14) % 2 === 0;
  player.bar.setSub(1 - player.dashCd / TUNE.rollCooldown);
  if (player.barLook !== archer.look) {
    // A new outfit (wardrobe) can be taller: fit the bar to it again.
    player.barLook = archer.look;
    player.bar.fit(archer.root);
  }
  player.bar.update(dt, player.pos, player.bar.floatY, camera);
}

// A flying body bumps a living enemy: 1 damage and a shove, once per body.
function bodyBump(b, f, speed) {
  tally('bodyHit');
  b.hp -= 1;
  b.flash = 1;
  b.hitT = 1;
  b.bar.set(Math.max(0, b.hp) / b.type.hp);
  const l = Math.hypot(f.vx, f.vz) || 1;
  b.kb.x += ((f.vx / l) * 7) / b.r / (b.type.kbResist || 1);
  b.kb.z += ((f.vz / l) * 7) / b.r / (b.type.kbResist || 1);
  hud.floater(new THREE.Vector3(b.pos.x, b.barHeight(), b.pos.z), '1', '');
  sfx.hit('', { pos: b.pos });
  if (b.hp <= 0) killEnemy(b, f.arrow, { x: f.vx, z: f.vz, speed: speed * COMBAT.bodyChain });
}

const enemyCtx = {
  player, fx, P, spawnThorn, onSlam: golemSlam, colliders: world.colliders, playR: PLAY_R,
  lungers: { n: 0, max: 2 },
  lead: 0,
  slamAt,
  hurtPlayer: (amount, from, by, h) => damagePlayer(amount, from, by, h),
  banner: (html, t) => hud.banner(html, t),
  onSweep: () => sfx.slam(null, 1.4),
  spawnAdd: (typeId, x, z) => spawnEnemy(typeId, x, z),
  onBoarCharge: (e) => sfx.tell('charge', e?.pos),
  onBoarRam: (e) => {
    sfx.slam(e.pos, 0.8);
    state.shake = Math.max(state.shake, 0.25);
    hud.floater(new THREE.Vector3(e.pos.x, e.barHeight(), e.pos.z), 'Stunned', 'weak');
    fx.burst(tmp.set(e.pos.x, 0.6, e.pos.z), P.dust, 14, { speed: 4, up: 2.5, size: 0.15, life: 0.55 });
  },
};
function updateEnemies(dt) {
  enemyCtx.lungers.n = 0;
  enemyCtx.lead = COMBAT.lead;
  for (const e of enemies) if (e.lunge && e.lunge.phase < 2 && !(e.dying >= 0)) enemyCtx.lungers.n++;
  enemyCtx.lungers.max = Math.min(6, 2 + Math.floor(state.wave / 4));
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    if (e.dead) {
      e.bar.dispose(scene);
      e.dispose?.();
      scene.remove(e.group);
      enemies.splice(i, 1);
      continue;
    }
    if (e.dying >= 0 && e.fly) {
      const end = flyStep(e, dt, enemies, collideCircle, bodyBump);
      if (end) {
        if (end === 'splat') {
          tally('splat');
          fx.burst(tmp.set(e.pos.x, 0.6, e.pos.z), P[e.type.color], 16, { speed: 6, up: 4, size: 0.16, life: 0.6 });
          state.shake = Math.max(state.shake, 0.22);
        }
        e.group.rotation.z = 0;
        popEnemy(e);
      }
      continue;
    }
    if (e.dying >= 0) {
      e.dying += dt;
      const k = e.dying / 0.09;
      e.group.scale.set(1 + k * 0.35, 1 + k * 0.2, 1 + k * 0.35);
      for (const m of e.mats) m.emissiveIntensity = 1;
      if (k >= 1) popEnemy(e);
      continue;
    }
    // Undo last frame's hit squash first, so it can never compound (a stunned
    // enemy or a guardian whose update does not reset its scale grew without end).
    if (e.sq) {
      e.group.scale.x /= e.sq[0];
      e.group.scale.y /= e.sq[1];
      e.group.scale.z /= e.sq[0];
      e.sq = null;
    }
    if (e.stun > 0) {
      // Stunned: wobble in place.
      e.stun -= dt;
      e.group.rotation.z = Math.sin(state.time * 30) * 0.08 * Math.min(1, e.stun * 3);
      e.pos.addScaledVector(e.kb, dt);
      e.kb.multiplyScalar(Math.pow(0.002, dt));
      if (e.stun <= 0) e.group.rotation.z = 0;
    } else {
      e.update(dt, party.ctxFor(e, enemyCtx));
    }
    // Hit reaction: a quick squash that springs back.
    if (e.hitT > 0) {
      e.hitT = Math.max(0, e.hitT - dt * 7);
      const h = Math.sin(e.hitT * Math.PI) * e.hitT;
      e.sq = [1 + h * 0.22, 1 - h * 0.2];
      e.group.scale.x *= e.sq[0];
      e.group.scale.z *= e.sq[0];
      e.group.scale.y *= e.sq[1];
    }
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
    const slammed = collideCircle(a.pos, a.r * 0.8);
    // A walker held up by a fallen log goes around its nearer end instead of pushing.
    const way = slammed && a.type.speed > 0 && !(a.stun > 0) && !(a.dying >= 0) && logDetour(lastCover, a.pos, player.pos);
    if (way) {
      a.pos.x += way[0] * a.type.speed * dt;
      a.pos.z += way[1] * a.type.speed * dt;
    }
    if (a.slamWatch > 0) {
      a.slamWatch -= dt;
      if (slammed && !(a.dying >= 0)) {
        // Wall slam: a perfect knockback into cover.
        a.slamWatch = 0;
        a.stun = 0.6;
        tally('wallSlam');
        a.kb.set(0, 0, 0);
        a.hp -= 2;
        a.flash = 1;
        a.bar.set(Math.max(0, a.hp) / a.type.hp);
        hud.floater(new THREE.Vector3(a.pos.x, a.barHeight(), a.pos.z), 'Slam +2', 'weak');
        fx.burst(tmp.set(a.pos.x, 0.5, a.pos.z), P.dust, 12, { speed: 4, up: 2, size: 0.14, life: 0.5 });
        state.shake = Math.max(state.shake, 0.2);
        if (a.hp <= 0) killEnemy(a);
      }
    }
    a.bar.update(dt, a.pos, a.barHeight(), camera);
    // Contact uses a slightly shrunk enemy hurtbox against the small player hurtbox.
    const reach = a.hurtbox().r * 0.85 + TUNE.playerHurtR;
    for (const h of hunters) {
      const dx = h.pos.x - a.pos.x;
      const dz = h.pos.z - a.pos.z;
      if (!(a.dying >= 0) && dx * dx + dz * dz < reach * reach && a.canHurt()) damagePlayer(a.type.contact, a.pos, a.type.label ? `a ${a.type.label.toLowerCase()}` : 'a slime', h);
    }
    if (party.active && !(a.dying >= 0) && !a.dead) party.contact(a);
  }
}

// The objective of the world the run is in, when it is not "clear the wave": the elder
// tree's chop (src/elder.js). Null in the glade.
function goal() {
  const t = world.elder;
  if (!t) return null;
  return (t.goal ||= createElder(t, {
    fx, P,
    onStroke(h, at, done, need) {
      sfx.chop(at, done >= need);
      state.shake = Math.max(state.shake, 0.12);
      input.feedback('hit', 0.5, h.slot);
      world.foliage.impulse(at.x, at.z, 2.2);
      tally('chop');
    },
    // The tree lands: the ground jumps, and every creature left in the grove is crushed.
    onCrash(dx, dz) {
      sfx.slam(null, 3);
      state.shake = 1.1;
      for (const h of hunters) input.feedback('hurt', 1, h.slot);
      for (let d = 4; d < 30; d += 3) {
        const p = new THREE.Vector3(t.x + dx * d, 0.3, t.z + dz * d);
        fx.burst(p, P.dust, 10, { speed: 4.5, up: 3.2, size: 0.16, life: 0.9 });
        fx.burst(p, P.stumpTop, 4, { speed: 5, up: 4, size: 0.1, life: 0.8 });
        world.foliage.impulse(p.x, p.z, 5);
      }
      for (const e of enemies) if (!(e.dying >= 0) && !e.dead) killEnemy(e);
    },
  }));
}

function updateWaves(dt) {
  if (state.over || flow.holding) return;
  if (state.phase === 'travel') return updateTravel(dt);
  const chop = goal();
  state.goal = null;
  if (state.phase === 'intermission') {
    state.phaseT -= dt;
    if (state.phaseT <= 0) {
      state.wave++;
      state.phase = 'fight';
      const def = waveAt(state.wave);
      trial.queue = spawnList(state.wave, trial.mods);
      trial.groups = arrivalPlan(trial.queue, (t) => SLIMES.has(t), spawnGap(state.wave), Object.keys(def.pack));
      state.toSpawn = trial.queue.length;
      state.waveTotal = state.toSpawn;
      state.waveHit = false;
      state.spawnT = 0.3;
      state.waveT = 0;
      state.addT = def.every || 0;
      state.bulwark = (gearB.fx.has('mossback') ? 2 : gearB.fx.has('bulwark') ? 1 : 0) + perkB.ward;
      if (chop) chop.begin(stageOf(state.wave), WORLD_LEN);
      banner(`Level ${state.wave}<small>${def.line}</small>`);
    }
  } else {
    state.waveT += dt;
    state.spawnT -= dt;
    // Nothing left alive and more to come: no dead air, the next group arrives now.
    if (state.toSpawn > 0 && enemies.length === 0) state.spawnT = Math.min(state.spawnT, 0.5);
    if (state.toSpawn > 0 && state.spawnT <= 0) {
      // The duel first, then its adds (arrivalPlan): tough creatures one by one out of
      // unseen ground, then the slimes side by side as one pack from one side.
      const g = trial.groups.shift();
      const spots = g.pack ? packPlan(g.types.length, PLAY_R, spawnAround(), world.colliders) : null;
      g.types.forEach((type, i) => {
        const [x, z] = spots ? spots[i] : spawnPoint(type);
        spawnEnemy(type, x, z);
      });
      state.toSpawn -= g.types.length;
      state.spawnT = trial.groups.length ? trial.groups[0].wait : 0;
    }
    let cleared = state.toSpawn === 0 && enemies.length === 0;
    if (chop) {
      // A chop level ends when its cut is through, not when the grove is empty. Until
      // then a pack of slimes arrives every few seconds, unless the grove is crowded.
      const def = waveAt(state.wave);
      state.goal = { total: chop.need, done: chop.done };
      if (state.toSpawn === 0 && def.adds) {
        state.addT -= dt;
        if (state.addT <= 0) {
          state.addT = def.every;
          if (enemies.length < CHOP.crowd) {
            const n = Math.max(1, Math.round(def.adds * trial.mods.countMul));
            packPlan(n, PLAY_R, spawnAround(), world.colliders).forEach(([x, z], i) => spawnEnemy(i % 2 ? 'purple' : 'small', x, z));
          }
        }
      }
      cleared = chop.cutDone();
      if (cleared) {
        // Whatever had not arrived yet stays away; what is alive stays in the fight.
        state.toSpawn = 0;
        trial.groups = [];
        chop.rest();
      }
    }
    if (cleared && isLastOfWorld(state.wave)) {
      worldCleared();
    } else if (cleared) {
      state.phase = 'intermission';
      state.phaseT = restAfter(state.wave);
      const heal = (state.waveHit ? 10 : 25) * trial.mods.heal;
      party.onWaveClear(); // first, so a hunter who was down is back up for the heal
      for (const h of hunters) {
        if (h.downed) continue;
        h.hp = Math.min(TUNE.maxHp, h.hp + heal);
        h.bar.set(h.hp / TUNE.maxHp);
        if (heal) hud.floater(new THREE.Vector3(h.pos.x, 2.2, h.pos.z), `+${heal}`, 'heal');
      }
      banner(`${chop ? 'Cut through' : 'Level cleared'}<small>${state.waveHit ? '' : 'Untouched. '}${heal ? `+${heal} health` : 'No rest on this trial'}</small>`, Math.min(2.2, state.phaseT));
      if (PERKS_ON && !trial.practice) state.perkAt = state.time + 1.1; // after the clear has a beat to breathe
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
  // Stop short of the rim so the forest frames the edge (was a fixed 9 m on the old 15.6 m arena).
  const camR = PLAY_R - 6.6;
  if (len > camR) goal.multiplyScalar(camR / len);
  // Two hunters: look between them, and widen the view until both fit (src/coop.js).
  const duo = coop.frame(goal);
  // The flight between worlds frames the bird and the party itself (src/journey.js).
  const flight = journey.active;
  if (flight) goal.copy(journey.camGoal);
  camTarget.lerp(goal, expK(flight ? 3.2 : TUNE.camFollowK, dt));

  // Alone, the view widens a little with the draw. Shared, it only follows the pair.
  const wantView = (coop.active ? duo : 1 + TUNE.camWidenFull * (player.drawing ? player.draw : 0)) * journey.view;
  const zoomed = camZoom.update(dt);
  if (Math.abs(wantView - viewMul) > 1e-4) {
    viewMul += (wantView - viewMul) * expK(10, dt);
    resize();
  } else if (zoomed) resize();

  state.shake = Math.max(0, state.shake - dt * 1.6);
  shakeClock += dt;
  const sh = state.shake * state.shake * OPTIONS.shake; // the player's own setting
  camera.position.copy(camTarget).add(camOffset);
  // Smooth noise (layered sines) instead of per-frame jitter: reads as a jolt, not a buzz.
  const nt = shakeClock * 23;
  camera.position.x += (Math.sin(nt * 1.0) * 0.6 + Math.sin(nt * 2.3 + 1.7) * 0.4) * sh * 0.75;
  camera.position.z += (Math.sin(nt * 1.3 + 4.1) * 0.6 + Math.sin(nt * 2.9 + 0.6) * 0.4) * sh * 0.75;
  camera.lookAt(camera.position.x - camOffset.x, camera.position.y - camOffset.y, camera.position.z - camOffset.z);
  opening.applyCamera(camTarget); // title shot and settle; does nothing in play
  // Where each hunter is on screen, for devices that aim from the hunter (src/input.js).
  camera.updateMatrixWorld();
  for (const h of hunters) {
    tmp.set(h.pos.x, ARROW.height, h.pos.z).project(camera);
    input.view((tmp.x * 0.5 + 0.5) * innerWidth, (0.5 - tmp.y * 0.5) * innerHeight, (innerHeight * camera.zoom) / (camera.top - camera.bottom), h.slot);
  }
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
// Fog of war: creatures, their bars and their shots are only drawn in sight.
// Attack warnings in the danger color stay drawn (vision.setHidden skips them).
// ---------------------------------------------------------------------------
function applySight() {
  // Both hunters see for the party: what either can see is shown.
  vision.update(player.pos.x, player.pos.z, hunters[1]?.pos.x, hunters[1]?.pos.z);
  for (const e of enemies) {
    // A creature winding up a shot gives itself away for a moment (its glowing
    // core is the attack warning), and the warm-up's straw target is never hidden.
    if (e.wind > 0) e.shownUntil = state.time + 0.7;
    const seen = vision.seen(e, e.pos.x, e.pos.z, e.r) || e.practice || state.time < e.shownUntil;
    vision.setHidden(e.group, !seen);
    e.bar.group.visible = seen;
    e.seen = seen; // for anything else that marks a creature, such as the open ring
  }
  for (const th of thorns) th.mesh.visible = vision.seen(th, th.pos.x, th.pos.z, 0.3);
}

// ---------------------------------------------------------------------------
// Foliage: everything that should push grass and bushes aside this frame.
// ---------------------------------------------------------------------------
function feedFoliage(dt, t = state.time) {
  const fol = world.foliage;
  mood.update(dt); // the hour, the hush, the calm: before the wind and light it moves
  updateWind(dt, t);
  atmo.update(dt);
  fol.beginFrame();
  for (const h of hunters) {
    const fast = rolling(h) || sliding(h);
    fol.addMover(h.pos.x, h.pos.z, fast ? 1.3 : 0.95, fast ? 1.4 : 1);
  }
  // A creature hidden by the fog still parts the grass, but opens no canopy (under 0.9).
  for (const e of enemies) if (!e.dead) fol.addMover(e.pos.x, e.pos.z, e.r + 0.55, e.group.userData.fogHidden ? 0.85 : e.typeId === 'golem' ? 1.3 : 1);
  for (const a of arrows.list) {
    if (a.stuck) continue;
    fol.addMover(a.pos.x, a.pos.z, a.pierce ? 1.0 : 0.6, a.pierce ? 0.85 : 0.7, a.pierce ? a : null); // under 0.9: no canopy cutaway
  }
  for (const th of thorns) fol.addMover(th.pos.x, th.pos.z, 0.55, 0.7);
  fol.update(dt, t, camera);
}

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------
// Character customization (C). Cosmetic only: the new look applies to the live ranger.
const wardrobe = createWardrobe({ renderer, post, S, onOpen: () => !state.over && setPaused(true) });
// Local co-op (src/coop.js): a second hunter on a second controller, the shared camera.
const coop = createCoop({
  scene, S, M, camera, hunters, makeHunter, resetHunter, party, state, hud, fx, camRight, camFwd, pitch: PITCH, tune: TUNE,
  viewHalf: () => (innerWidth < innerHeight ? (VIEW * innerHeight) / innerWidth : VIEW) * camZoom.value,
  collide: collideCircle,
  drawFill: (d) => hudCtx.drawFill(d),
  canJoin: () => !opening.active && !wardrobe.active && !menuUp(),
});
// Abilities on Q, E and R (src/abilities.js) and the book they are chosen in (K).
const abilities = createAbilities({
  scene, hunters, enemies, thorns, state, arrows, fx, hud, sfx, input, playR: PLAY_R, tune: TUNE, hunterOf,
  // The foliage of the world being played: it changes when the bird sets the party down.
  foliage: { impulse: (...a) => world.foliage.impulse?.(...a), kick: (...a) => world.foliage.kick?.(...a) },
  kill: (e) => !(e.dying >= 0) && killEnemy(e),
  threat: (e, h, dmg) => party.addThreat(e, h, dmg),
  dmgMul: () => gearB.dmgMul * perkB.dmgMul,
  rolling,
  locked: () => state.over || flow.holding || state.phase === 'travel', // travel: between worlds (no fighting there)
  busy: () => state.paused || menuUp() || wardrobe.active || opening.active,
  onCast: () => flow.onAbility?.(),
});
const skillBook = createSkillBook({
  abilities, input, sfx,
  canOpen: () => !opening.active && !wardrobe.active && !menuUp() && !flow.holding,
  isPaused: () => state.paused,
  isOver: () => state.over,
  setPaused,
});
onLoadoutChange(() => archer.setLoadout(resolveLoadout()));
if (params.has('wardrobe')) wardrobe.open(params.get('wardrobe') || undefined);
window.__wardrobe = wardrobe;

// Title shot, opening reveal and staged HUD (src/opening.js). Presentation only.
const opening = createOpening({
  params, camera, playPitch: PITCH, playYaw: YAW, dist: 60, cutWide: world.foliage.uniforms.uCutWide, fog: vision,
  onBegin: () => {
    for (const h of hunters) h.bar.group.visible = true;
    for (const m of party.members) m.hero.g.visible = m.bar.group.visible = true;
    // Wave 1 waits for the camera to land.
    state.phaseT = Math.max(state.phaseT, OPENING.settle + 0.2);
    sfx.init();
    sfx.swell();
  },
});
if (opening.active) player.bar.group.visible = false;
// A way back to the title: a quiet line under the end card. A cut to black, a fresh run
// behind it, then the title shot as on a visit. (The pause menu gets its own line for
// it once it is a registered list.)
if (opening.canReplay) {
  const toTitle = () =>
    opening.replay(() => {
      setPaused(false);
      restart();
      for (const h of hunters) h.bar.group.visible = false;
    });
  const b = document.createElement('button');
  b.className = 'to-title';
  b.textContent = 'Back to title';
  b.addEventListener('click', toTitle);
  document.querySelector('#gameover .card')?.append(b);
}
// The forest answers the trial: a day passes over the waves, a hush for guardians, a calm after a wave (src/mood.js).
const mood = createMood({ atmo, state, enemies, hunters, waves: WAVES, stageOf, waveAt, isTitle: () => opening.active, still: !!SHOT, worldKey: () => world.def });
// Music moods, creature tells and where sounds sit on screen (src/soundscape.js).
const soundscape = createSoundscape({
  sfx, music, state, enemies, hunters, camera,
  isTitle: () => opening.active,
  isMenu: () => state.paused || menuUp() || wardrobe.active,
  chestOpen: () => gearUI.mode === 'chest',
  settings,
});
// The flight between worlds (src/journey.js): the great bird, the loading screen, and the
// swap to the next world under it.
const journey = createJourney({
  scene, S, hudEl: document.body,
  actors: riders,
  landing: landingSpot,
  load: () => enterWorld(worldIndex(state.wave) + 1),
  spots: (i) => (i < hunters.length ? startSpot(i) : [world.start.x + (i - hunters.length ? 1.6 : -1.6), world.start.z + (i - hunters.length ? 1.6 : 1.2)]),
  done() {
    state.phase = 'intermission';
    state.phaseT = START_REST;
    for (const h of hunters) h.invuln = 0;
  },
  sound: {
    call: () => sfx.birdCall(),
    wing: (p) => sfx.wing(p),
    thump: (p) => sfx.footstep(1, false),
  },
});
// The hunter's light (src/heropop.js): a break in the clouds that walks with each hunter.
const heroPop = createHeroPop({ post, hunters });
// The glade is alive behind the title: wind, fireflies, the ranger standing idle.
function titleFrame(dt, openDt) {
  opening.update(openDt, 0);
  feedFoliage(dt);
  world.update(state.time);
  for (const h of hunters) {
    h.rig.root.rotation.y = OPENING.facing * (Math.PI / 180);
    h.rig.animate(dt, { speed: 0, drawing: false, roll: -1, hurt: 0, dead: -1, t: state.time });
  }
  // The exile stands alone on the title; the party walks in when the run begins.
  for (const m of party.members) m.hero.g.visible = m.bar.group.visible = false;
  fx.update(dt);
  opening.applyCamera(camTarget);
  // Drawn as play is (cloud shadows, the rim's shade), so nothing changes when the run begins.
  heroPop.update();
  post.render(scene, camera, true);
}

const timer = new THREE.Timer();
const hudCtx = { player, state, enemies, thorns, colliders: world.colliders, camera, tune: TUNE, drawTier: (d) => Math.min(3, Math.floor(ARROW.damage(d) + 1e-6)), perfect: () => isPerfect(), drawFill: (d) => (ARROW.range(d) - ARROW.rangeMin) / (ARROW.rangeMax - ARROW.rangeMin) };
let frames = 0;
applyTier();
player.hp = TUNE.maxHp;
// ?coop=1: start with the second hunter already in (stills, checks, no controller needed).
if (params.get('coop') === '1') coop.join();
if (!SHOT) party.reset(trial.tier);
else party.setActive(false);
// A run that begins in a later world (?wave=N, ?world=N) stands where that world starts.
hunters.forEach((h, i) => h.pos.set(startSpot(i)[0], 0, startSpot(i)[1]));
placeParty();
if (SHOT) stageShot();
camTarget.copy(player.pos);

function frame() {
  requestAnimationFrame(frame);
  if (CAPTURE) return;
  timer.update();
  const realDt = timer.getDelta();
  pads.frame(realDt); // before anything returns: pads work in every screen
  soundscape.frame(realDt);
  // The wardrobe takes over the renderer while it is open; the run waits.
  if (wardrobe.active) return wardrobe.frame(realDt);
  if (QUALITY.watch(realDt)) resize(); // phones: resolution follows the frame rate
  rewards.note(state.wave);
  hud.frame(realDt);
  let dt = Math.min(realDt, 1 / 30);
  if (state.paused || menuUp()) dt = 0;
  if (SHOT) dt = frames < 40 ? 1 / 60 : 0;
  frames++;

  // No hit stop: Noah found the freeze on charged-arrow kills read as lag (12/6).
  // Kills keep their flash, pop, shake and sound instead.
  state.hitStop = 0;
  state.time += dt;

  if (SHOT && frames > 3) {
    // Freeze gameplay but keep the scene alive for a few frames.
    feedFoliage(1 / 60, state.time + 4);
    world.update(state.time + 4);
    archer.setDraw(player.draw, true);
    archer.animate(1 / 60, { speed: 0, drawing: true, roll: -1, hurt: 0, dead: -1, t: state.time });
    raycaster.setFromCamera(mouse, camera);
    updatePlayerAimOnly();
    for (const e of enemies) {
      e.update(dt * 0.5, { ...enemyCtx, spawnThorn() {}, onSlam() {} });
      e.bar.update(1, e.pos, e.barHeight(), camera);
    }
    player.bar.setSub(1 - player.dashCd / TUNE.rollCooldown);
    player.bar.update(1, player.pos, player.bar.floatY, camera);
    fx.update(dt);
    updateCamera(1);
    hud.update(1 / 60, hudCtx);
    if (frames === 30) hud.floater(new THREE.Vector3(-5.4, 1.4, -1.2), '2', '');
    applySight();
    post.render(scene, camera, true);
    if (frames > 45) window.__ready = true;
    return;
  }

  // The opening runs on real time, so a slow machine does not stretch the settle.
  const openDt = state.paused ? 0 : Math.min(realDt, 0.25);
  if (opening.active) return titleFrame(dt, openDt);
  opening.update(openDt, state.wave, state.over ? hunters : null); // a fall begins the ending shot
  if (!state.paused) step(dt * opening.pace); // the ending shot slows the world
  heroPop.update();
  // No health bars in the ending shot.
  const bars = barOverlay.visible;
  if (opening.ending) barOverlay.visible = false;
  post.render(scene, camera, true);
  barOverlay.visible = bars;
}

function step(dt) {
  feedFoliage(dt);
  // The Focus timer only runs while something is alive, so a streak carries across the wave break.
  if (state.focusT > 0 && enemies.length > 0) {
    state.focusT -= dt;
    if (state.focusT <= 0) {
      tally(enemies.length ? 'focusLostInFight' : 'focusLostBetweenWaves');
      state.focus = 0;
    }
  }
  if (!state.over && state.wave > 0) state.runTime += dt;
  world.update(state.time);
  pads.step(dt); // once per step, before any hunter reads its input
  touch.step(dt);
  // The elder tree's objective: who is chopping, strokes, the cut, the fall.
  goal()?.update(dt, hunters, (h) => h.drawing || h.downed || h.deadT >= 0 || rolling(h) || sliding(h) || state.phase !== 'fight' || state.over);
  // The flight between worlds has the party: no input, no creatures, no waves.
  if (journey.active || journey.flying) journey.step(dt);
  if (journey.clear > 0 || state.fogLift) {
    // The fog of war lifts for the flight and comes back as the party lands.
    vision.fade = 1 - journey.clear;
    state.fogLift = journey.clear > 0;
  }
  barOverlay.visible = !journey.active;
  if (journey.active) return stepFlight(dt);
  for (const h of hunters) {
    updatePlayer(dt, h);
    if (h.gloopT > 0) {
      h.gloopT -= dt;
      h.dashCd = 0;
    }
  }
  coop.update(dt);
  abilities.update(dt);
  party.update(dt, { hunters, player, enemies, collide: collideCircle, playR: PLAY_R });
  // Where the objective is the chop, creatures outlast a level, so a chest opens in the rest.
  if (state.chests && state.chests.length && (!enemies.length || (goal() && state.phase !== 'fight')) && !state.toSpawn && !gearUI.open && !state.over) {
    const name = state.chests.shift();
    gearUI.openChest(chestRoll(trial.tier, name), 1, `${name} dropped a chest`);
  }
  // The perk pick waits for any chest, then pauses the rest until a perk is chosen.
  if (state.perkAt && state.time >= state.perkAt && !menuUp() && !state.over && (state.phase === 'intermission' || (state.phase === 'travel' && !journey.active))) {
    state.perkAt = 0;
    if (perkUI.show(perks.offer(), state.wave)) {
      mouseDown = false;
      for (const h of hunters) {
        h.drawing = false;
        h.draw = 0;
      }
    }
  }
  perks.update(dt, { hit: (e, d) => allyHit(e, d, player), burst: (p, c, n, o) => fx.burst(p, c, n, o) });
  updateEnemies(dt);
  opening.standBack(enemies); // only once the run is over
  soundscape.step();
  updateOpenCue(dt);
  updateWaves(dt);
  flow.update(dt);
  state.warmup = flow.holding;
  if (!trial.bestCalled && hud.best > 0 && state.score > hud.best && !state.over) {
    trial.bestCalled = true;
    hud.newBest(true);
    hud.floater(new THREE.Vector3(player.pos.x, 2.6, player.pos.z), 'New best', 'crit');
  }
  updateThorns(dt);
  applySight();
  updateShockwaves(dt);
  arrows.update(dt, { slimes: enemies, colliders: world.colliders, islandR: 999, fx, onHit: hitEnemy, P, onBounce: (a) => (tally('bounce'), sfx.ricochet(a?.pos)) });
  fx.update(dt);
  updateCamera(dt);
  hud.update(dt, hudCtx);
  coop.hud(dt);
  party.updateHud(dt, state.over || state.paused);
  touch.hud(party.active ? party.members : null, camera, state.over || state.paused);
  updateDownUi(dt);
  guardianBar.update(dt, enemies);
  drawHitboxes();
}

// A step while the bird has the party: the world, the effects and the camera go on;
// the hunters stand (or hop, or ride) where the journey puts them.
function stepFlight(dt) {
  for (const h of hunters) {
    h.vel.set(0, 0, 0);
    h.rig.animate(dt, { speed: 0, drawing: false, roll: -1, hurt: 0, dead: -1, chop: -1, t: state.time, air: null });
  }
  soundscape.step();
  updateOpenCue(dt);
  applySight();
  updateShockwaves(dt);
  fx.update(dt);
  updateCamera(dt);
  hud.update(dt, hudCtx);
  party.updateHud(dt, true);
  guardianBar.update(dt, enemies);
}

// Test hook: advance the simulation without rendering (used by tools/playtest.mjs).
if (params.has('test') || params.has('perf')) {
  window.__foliage = world.foliage;
  window.__perks = { perks, ui: perkUI, apply: () => applyGear(true) };
  window.__renderer = renderer;
}
if (params.has('test')) {
  window.__spawn = (typeId, x = 0, z = 6) => spawnEnemy(typeId, x, z).typeId;
  window.__killAll = () => enemies.forEach((e) => !(e.dying >= 0) && !e.dead && killEnemy(e));
  // Sound check (tools/sound.mjs): the live mix and band, and the classes to render offline.
  window.__audio = { sfx, music, soundscape, Sound, Music };
  // Bot harness (tools/bots.mjs): direct access to inputs and state, optional fixed seed.
  // ?wave is handled by the trial (trial.startWave).
  if (params.has('seed')) Math.random = mulberry32(+params.get('seed'));
  window.__g = {
    THREE, keys, mouse, player, enemies, thorns, state, TUNE, camera, arrows, ARROW, world, step, ground, GROUND, camFwd, camRight, flow, LAB, COMBAT, isOpen, WAVES, vision, settings, sfx, playR: PLAY_R,
    setMouseDown: (v) => (mouseDown = v),
    roll: () => (player.rollBuf = TUNE.rollBuffer),
    slide: () => (player.slideBuf = TUNE.rollBuffer),
    hunters, coop, party, input, abilities, skillBook, ABIL, journey, JOURNEY, CHOP,
    // The world the run is in and its objective (tools/worlds.mjs).
    get stage() { return world; },
    get elder() { return goal(); },
    worldIndex: () => worldIndex(Math.max(1, state.wave)),
    // Scenario helpers for per-mechanic checks (tools/mechanics.mjs).
    // spawn: an enemy at (x, z), already past its spawn animation.
    spawn(typeId, x, z) {
      const e = spawnEnemy(typeId, x, z);
      e.spawn = 1;
      return e;
    },
    // fire: one arrow at the given draw power, perfect or not, along the current
    // aim or along (dx, dz) when given. Returns the arrow.
    fire(power = 1, perfect = false, dx, dz) {
      if (dx !== undefined) aimDir.set(dx, 0, dz).normalize();
      player.draw = power;
      player.fullAge = power >= 1 ? (perfect ? 0 : ARROW.perfectWindow + 1e-3) : -1;
      const a = fireArrow();
      player.draw = 0;
      player.drawing = false;
      player.fullAge = -1;
      return a;
    },
    // clear: an empty glade with wave spawning held until restart.
    clear() {
      for (const e of enemies) {
        e.bar.dispose(scene);
        scene.remove(e.group);
      }
      enemies.length = 0;
      for (const t of thorns) {
        scene.remove(t.mesh);
        thornPool.push(t.mesh);
      }
      thorns.length = 0;
      while (arrows.list.length) arrows.remove(0);
      if (flow.holding) flow.skip();
      state.toSpawn = 0;
      state.phase = 'intermission';
      state.phaseT = 1e9;
    },
  };
  Object.assign(window.__g, { input, pads }); // tools/gamepad.mjs
  window.__g.HERO = HERO; // the hunter's light, for stills
  window.__g.OPENING = OPENING; // tools/opening.mjs
  window.__g.mood = mood; // the hour, the hush and the calm, for tools/mood.mjs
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
    const tg = enemies.find((e) => e.practice);
    return { tier: trial.tier, won: !!state.won, unlocked: records.unlocked, pos: [player.pos.x, player.pos.z], speed: Math.hypot(player.vel.x, player.vel.z), sliding: sliding(), warmup: flow.holding ? flow.step : -1, target: tg ? tg.hp : null, aim, wave: state.wave, score: state.score, hp: player.hp, enemies: enemies.length, arrows: arrows.list.length, over: state.over, kinds: enemies.map((e) => e.typeId) };
  };
}

// Capture hook: deterministic frame stepping for README GIFs and screenshots (tools/capture.mjs).
if (CAPTURE) {
  window.__cap = {
    step(seconds, dt = 1 / 60) {
      for (let t = 0; t < seconds - 1e-6; t += dt) {
        hud.frame(dt);
        let d = dt;
        if (state.hitStop > 0) {
          state.hitStop -= d;
          d *= 0.08;
        }
        state.time += d;
        step(d);
      }
    },
    render: () => post.render(scene, camera),
    spawn: (type, x, z) => {
      const e = spawnEnemy(type, x, z);
      return enemies.indexOf(e);
    },
    // Project a world point to screen pixels, for aiming the mouse.
    screen(x, z, y = ARROW.height) {
      const v = new THREE.Vector3(x, y, z).project(camera);
      return [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight];
    },
    snapCamera() {
      updateCamera(1);
    },
    player,
    state,
    enemies,
    tune: TUNE,
  };
}

function updatePlayerAimOnly() {
  if (raycaster.ray.intersectPlane(aimPlane, aimPoint)) {
    tmp.set(aimPoint.x - player.pos.x, 0, aimPoint.z - player.pos.z);
    if (tmp.lengthSq() > 0.01) aimDir.copy(tmp.normalize());
  }
  player.yaw = Math.atan2(aimDir.x, aimDir.z);
  archer.root.rotation.y = player.yaw;
}

// Smooth first frames (src/prewarm.js): every shader and model is paid for once, behind
// the black veil the title opens on, instead of on the frames a run begins with.
heroPop.update(); // before the warm-up frame: a hunter that takes no cast shade is its own shader
if (params.has('warm') ? params.get('warm') !== '0' : opening.active) {
  for (const h of hunters) h.bar.cut(); // the segment cuts are laid on a bar's first update
  prewarm({ renderer, roots: [scene, barOverlay], extras: () => guests(S, M), render: () => post.render(scene, camera, true) });
  if (params.has('test')) window.__warm = PREWARM;
}

frame();
