import * as THREE from 'three';
import { ATMO, ATMO_FIXED, TONE } from './atmosphere.js';
import { WIND_MOOD } from './wind.js';
import { FIREFLIES } from './world.js';

// The forest answers the trial (Noah, 7 December: build feeling and mood).
//
//   A day passes.   Wave one is fought in the morning, the last wave at dusk. The
//                   sun crosses the sky between waves, so the shadows swing round
//                   like a sundial, the light changes color and the fireflies wake.
//   The hush.       Before a guardian arrives the wind dies and a cloud covers the
//                   sun. While it lives the sky stays dark and the wind blows hard.
//   The calm.       When a wave is cleared, or a guardian falls, the clouds part
//                   and the glade brightens for a few seconds.
//
// Nothing here draws anything. It reads the run (wave, rest, guardian alive) and
// moves values that already exist: the light and clouds of src/atmosphere.js, the
// wind of src/wind.js and the glow of the fireflies. No added render cost.

export const MOOD = {
  on: true, // off: the light is ATMO as the panel shows it, all day
  hour: -1, // -1 follows the trial. 0 (morning) to 1 (dusk) holds a time of day
  turn: 3, // seconds the sun takes to move on when a wave is cleared
  hush: 1, // how dark and still the forest goes for a guardian. 0 turns it off
  calm: 1, // how much the glade brightens after a wave. 0 turns it off
};

// Times of day. A key only lists what differs from ATMO, so the afternoon, which
// lists nothing, is the look the Atmosphere panel edits, and anything no key
// names (clouds, rim shade, shadow softness) stays as tuned there all day.
// The sun travels behind the glade from screen right to screen left, never in
// front of it: light from the camera's side flattens every model. The morning sun
// stands a little to the right of where a mirror of the afternoon would put it:
// from there no tree's shadow lies over the centre, where the run and the title begin.
// Dusk is pale gold light over deep violet shade, not orange: orange-red means danger.
export const DAY = [
  {
    name: 'Morning', at: 0,
    sunElevation: 32, sunAzimuth: 188, sunColor: '#ffeccb', sunPower: 2.5,
    skyColor: '#b6d0ff', groundColor: '#6f80aa', fillPower: 1.15, splitTone: 0.75,
    toneWarm: [1.06, 1.03, 0.9], toneCool: [0.92, 1.0, 1.08], fireflies: 0.7,
  },
  {
    name: 'Midday', at: 0.36,
    sunElevation: 54, sunAzimuth: 95, sunColor: '#fff3da', sunPower: 2.75,
    skyColor: '#b0c8ff', groundColor: '#7080a4', fillPower: 1.1, splitTone: 0.6,
    toneWarm: [1.06, 1.03, 0.92], toneCool: [0.94, 1.0, 1.07], fireflies: 0.5,
  },
  { name: 'Afternoon', at: 0.68 },
  {
    name: 'Dusk', at: 1,
    sunElevation: 24, sunAzimuth: 8, sunColor: '#ffd0a8', sunPower: 3.6,
    skyColor: '#8f8ff5', groundColor: '#5c5290', fillPower: 0.8, splitTone: 1.15,
    toneWarm: [1.1, 1.0, 0.86], toneCool: [0.86, 0.9, 1.2], fireflies: 2,
  },
];

const NUMBERS = ['sunElevation', 'sunAzimuth', 'sunPower', 'fillPower', 'splitTone'];
const COLORS = ['sunColor', 'skyColor', 'groundColor'];
const TONES = [['toneWarm', TONE.warm], ['toneCool', TONE.cool]];

const params = new URLSearchParams(location.search);
if (params.get('mood') === '0') MOOD.on = false;
if (params.has('hour')) MOOD.hour = THREE.MathUtils.clamp(parseFloat(params.get('hour')) || 0, 0, 1);

// Stills: ?dusk=sunElevation:25,sunColor:ffc0a0,toneWarm:1.1/0.98/0.9 overrides a key's values
// (the key's name in lower case), the way ?atmo= does for ATMO.
for (const key of DAY) {
  for (const pair of (params.get(key.name.toLowerCase()) || '').split(',')) {
    const [k, v] = pair.split(':');
    if (!k || v === undefined) continue;
    key[k] = k.startsWith('tone') ? v.split('/').map(Number) : /Color$/.test(k) ? '#' + v.replace('#', '') : parseFloat(v);
  }
}

const lerp = THREE.MathUtils.lerp;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
// Eases `cur` toward `target` with no jolt at either end. `v` carries the speed.
function glide(cur, target, v, time, dt) {
  const o = 2 / Math.max(0.01, time);
  const x = o * dt;
  const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const d = cur - target;
  const tmp = (v.v + o * d) * dt;
  v.v = (v.v - o * tmp) * e;
  return target + (d + tmp) * e;
}
const toward = (cur, target, time, dt) => cur + (target - cur) * (1 - Math.exp(-dt / Math.max(0.01, time)));

const hexCache = new Map();
function colorOf(hex) {
  let c = hexCache.get(hex);
  if (!c) {
    if (hexCache.size > 200) hexCache.clear(); // a color dragged in the panel makes many
    hexCache.set(hex, (c = new THREE.Color(hex)));
  }
  return c;
}

/**
 * @param ctx.atmo      createAtmosphere's result
 * @param ctx.state     the run: wave, phase ('fight' or 'intermission'), over, won
 * @param ctx.enemies   live creatures; a guardian has `guardian` set
 * @param ctx.waves     the wave table of one world; a guardian wave has `guardian: true`
 * @param ctx.hunters   the hunters: the run is lost when all of them are down
 * @param ctx.stageOf   optional: a level's place in its world, 1 to waves.length (default: it wraps)
 * @param ctx.waveAt    optional: a level's entry in its own world's table (default: `waves` by stage)
 * @param ctx.worldKey  optional: something that changes when another world is loaded; a new day begins then
 * @param ctx.isTitle   true while the title shot shows
 * @param ctx.still     true for a staged still: nothing follows the run, and
 *                      ?hour=0.5, ?hush=1 (still), ?hush=2 (guardian alive) and ?calm=1 stage a moment
 */
export function createMood(ctx) {
  const { atmo, state, enemies, waves } = ctx;
  // What is shown: ATMO, with the fields the moment changes laid over it.
  const live = Object.create(ATMO);
  for (const k of COLORS) live[k] = new THREE.Color();
  for (const [k] of TONES) live[k] = [1, 1, 1];
  // An address that fixes a value (?atmo=sunElevation:50) wins over the time of day.
  for (const k of ATMO_FIXED) delete live[k];
  const free = (k) => !ATMO_FIXED.has(k);

  const staged = {
    hush: ctx.still ? parseFloat(params.get('hush')) || 0 : 0,
    calm: ctx.still ? parseFloat(params.get('calm')) || 0 : 0,
  };
  let hour = 0;
  const hourV = { v: 0 };
  let dark = 0; // a cloud over the sun: before a guardian and while it lives
  let quiet = 0; // the wind has died: before a guardian shows
  let calm = 0; // the clouds have parted: after a wave, after a guardian
  let calmHold = 0;
  let tryHush = 0;
  let lastWave = -1;
  let wasFight = false;
  let wasBoss = false;
  let bossSeen = false;
  let first = true;

  // One day per world. The run may go on past the last wave of the table (endless
  // worlds): level 11 is the first morning of the next world.
  const stageOf = ctx.stageOf || ((n) => ((Math.max(1, n) - 1) % waves.length) + 1);
  const waveAt = ctx.waveAt || ((n) => waves[stageOf(n) - 1]);
  const guardianWave = (n) => !!(n > 0 && waveAt(n) && waveAt(n).guardian);
  const hourOf = (n) => clamp01((stageOf(n) - 1) / Math.max(1, waves.length - 1));
  // A new world was loaded (under a loading screen): it is morning there, whatever
  // the level counter says, until the run moves on.
  let morning = false;
  let morningPhase = '';
  let worldKey = ctx.worldKey ? ctx.worldKey() : undefined;
  let jump = false;

  function targetHour() {
    if (MOOD.hour >= 0) return clamp01(MOOD.hour);
    if (ctx.still || ctx.isTitle() || state.wave <= 0 || morning) return 0;
    // During the rest the sun already moves on to the next wave's hour.
    const n = state.phase === 'intermission' && !state.over ? state.wave + 1 : state.wave;
    return hourOf(n);
  }
  function newDay() {
    morning = true;
    morningPhase = state.phase;
    jump = true;
  }

  // The values of one field at this hour: between the keys on either side.
  function at(h, field, base) {
    let a = DAY[0];
    let b = DAY[DAY.length - 1];
    for (let i = 0; i < DAY.length - 1; i++) {
      if (h >= DAY[i].at && h <= DAY[i + 1].at) {
        a = DAY[i];
        b = DAY[i + 1];
        break;
      }
    }
    const t = b.at > a.at ? clamp01((h - a.at) / (b.at - a.at)) : 0;
    return [a[field] ?? base, b[field] ?? base, t];
  }

  function show() {
    if (!MOOD.on) {
      WIND_MOOD.strength = WIND_MOOD.gust = 1;
      FIREFLIES.glow = 1;
      atmo.apply((shown = ATMO));
      return;
    }
    for (const k of NUMBERS) {
      if (!free(k)) continue;
      const [a, b, t] = at(hour, k, ATMO[k]);
      live[k] = lerp(a, b, t);
    }
    for (const k of COLORS) {
      if (!free(k)) continue;
      const [a, b, t] = at(hour, k, ATMO[k]);
      live[k].copy(colorOf(a)).lerp(colorOf(b), t);
    }
    for (const [k, base] of TONES) {
      const [a, b, t] = at(hour, k, base);
      for (let i = 0; i < 3; i++) live[k][i] = lerp(a[i], b[i], t);
    }
    const [fa, fb, ft] = at(hour, 'fireflies', 1);

    // The moment, laid over the hour.
    const d = dark * MOOD.hush;
    const q = quiet * MOOD.hush;
    const roused = Math.max(0, d - q); // the guardian is here: dark, and the wind is up
    const c = calm * MOOD.calm * (1 - d);
    if (free('cloudCover')) live.cloudCover = lerp(ATMO.cloudCover, Math.max(ATMO.cloudCover, 1.1), d) * (1 - 0.85 * c); // 1.1: no gap is left in the cloud
    if (free('cloudShade')) live.cloudShade = ATMO.cloudShade > 0 ? lerp(ATMO.cloudShade, Math.max(ATMO.cloudShade, 0.8), d) : 0;
    if (free('cloudSpeed')) live.cloudSpeed = ATMO.cloudSpeed * (1 + 1.2 * roused);
    if (free('sunPower')) live.sunPower *= (1 - 0.12 * d) * (1 + 0.14 * c);
    if (free('splitTone')) live.splitTone *= 1 - 0.45 * d;
    if (free('bloom')) live.bloom = ATMO.bloom > 0 ? ATMO.bloom + 0.12 * c : 0;
    WIND_MOOD.strength = lerp(1, 0.12, q) * (1 + 0.45 * roused) * (1 - 0.3 * c);
    WIND_MOOD.gust = 1 + 0.9 * roused;
    FIREFLIES.glow = lerp(fa, fb, ft) * (1 + 0.5 * c) * (1 + 0.5 * q);
    atmo.apply((shown = live));
  }

  let shown = ATMO;
  return {
    live,
    base: ATMO,
    tune: MOOD,
    wind: WIND_MOOD,
    // What the light was last given: `live`, or ATMO itself while the mood is off.
    get shown() {
      return shown;
    },
    get hour() {
      return hour;
    },
    get dark() {
      return dark;
    },
    get quiet() {
      return quiet;
    },
    get calm() {
      return calm;
    },
    hourOf,
    // Another world is in place (call it under the loading screen): the day starts over there.
    newDay,
    // Once per frame, before the wind is updated.
    update(dt) {
      let boss = false;
      for (const e of enemies) if (e.guardian && !e.dead && !(e.dying >= 0)) boss = true;
      const title = ctx.isTitle();
      const fight = state.phase === 'fight' && state.wave > 0;
      let snap = first || ctx.still;
      first = false;
      if (state.wave !== lastWave) {
        if (state.wave < lastWave) snap = true; // a new run: the day starts over at once
        lastWave = state.wave;
        bossSeen = false;
      }
      if (boss) bossSeen = true;
      if (ctx.worldKey) {
        const key = ctx.worldKey();
        if (key !== worldKey) newDay();
        worldKey = key;
      }
      if (morning && state.phase !== morningPhase) morning = false;
      if (jump) snap = true;
      jump = false;

      let darkT = 0;
      let quietT = 0;
      let calmT = 0;
      if (ctx.still) {
        darkT = staged.hush > 0 ? 1 : 0;
        quietT = staged.hush === 1 ? 1 : 0;
        calmT = staged.calm;
      } else if (!title) {
        const before = !fight && !state.over && state.wave > 0 && guardianWave(state.wave + 1);
        const during = fight && !state.over && guardianWave(state.wave) && (!bossSeen || boss);
        if (state.over) {
          // The trial is passed: the light stays. The hunters fell: the forest closes over.
          const lost = ctx.hunters ? ctx.hunters.every((h) => h.downed || h.hp <= 0) : !state.won;
          if (lost) darkT = quietT = 0.7;
          else calmT = 1;
        } else if (before || during) {
          darkT = 1;
          quietT = boss ? 0 : 1;
        } else if (!fight && state.wave > 0) calmT = 1; // a wave is cleared
        // A guardian falls with its pack still alive: the light comes back anyway.
        if (wasBoss && !boss && !state.over) calmHold = 4;
        if (wasFight && !fight && !before && !state.over) calmHold = Math.max(calmHold, 1.5);
      }
      if (tryHush > 0) {
        tryHush -= dt;
        darkT = 1;
        quietT = tryHush > 2.5 ? 1 : 0;
      }
      calmHold = Math.max(0, calmHold - dt);
      if (calmHold > 0 && darkT === 0) calmT = 1;
      wasBoss = boss;
      wasFight = fight;

      const hourT = targetHour();
      // The sun never runs backwards: a day that starts over starts at once.
      if (hourT < hour - 0.5) snap = true;
      if (snap || !MOOD.on) {
        hour = hourT;
        hourV.v = 0;
        dark = darkT;
        quiet = quietT;
        calm = calmT;
      } else {
        hour = glide(hour, hourT, hourV, MOOD.turn * 0.5, dt);
        dark = toward(dark, darkT, darkT > dark ? 0.7 : 1.4, dt);
        quiet = toward(quiet, quietT, quietT > quiet ? 0.6 : 0.5, dt);
        calm = toward(calm, calmT, calmT > calm ? 0.5 : 2.5, dt);
      }
      show();
    },
    // Tuning panel folder.
    gui(root) {
      const f = root.addFolder('Day and mood');
      f.add(MOOD, 'on').name('on (off: one light all day)');
      f.add(MOOD, 'hour', -1, 1, 0.01).name('hour (-1 follows the trial)');
      f.add(MOOD, 'turn', 0.2, 10, 0.1).name('seconds to turn');
      f.add(MOOD, 'hush', 0, 1, 0.05);
      f.add(MOOD, 'calm', 0, 1, 0.05);
      f.add({ go: () => (tryHush = 5) }, 'go').name('Try: hush, then the guardian');
      f.add({ go: () => (calmHold = 4) }, 'go').name('Try: calm');
      for (const key of DAY) {
        const k = f.addFolder(key.name);
        k.add(key, 'at', 0, 1, 0.01);
        if (key.sunElevation === undefined) continue; // the afternoon is the Atmosphere folder
        k.add(key, 'sunElevation', 12, 80, 1);
        k.add(key, 'sunAzimuth', -60, 190, 1);
        k.addColor(key, 'sunColor');
        k.add(key, 'sunPower', 0.5, 5, 0.05);
        k.addColor(key, 'skyColor');
        k.addColor(key, 'groundColor');
        k.add(key, 'fillPower', 0.2, 1.6, 0.02);
        k.add(key, 'splitTone', 0, 1.5, 0.02);
        k.add(key, 'fireflies', 0, 3, 0.05);
        k.close();
      }
      f.close();
      return f;
    },
  };
}
