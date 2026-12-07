// The soundtrack: written as notes, played by a small WebAudio band. No sample files.
//
// One clock steps through bars; a style is a tempo, a set of chord loops and a `play`
// function that says what each instrument does on a step. The band plays in layers
// (pad, pluck, lead, bass, drum, perc, horn), and the game only ever sets two things:
//
//   mood       'calm' (between waves, warm-up, title), 'combat', 'guardian', 'win',
//              'lose', 'off'
//   intensity  0 to 1 inside a fight (how much is alive, how far the trial is)
//
// Calm and combat share one chord loop, so a fight starts and ends by layers coming in
// and out on the same harmony; a guardian and the end of a run move to their own loop on
// the next bar, and a short stinger covers the join (`sting`). All timing is scheduled a
// little ahead on the audio clock, so a slow frame never makes the music stumble.
//
// Three styles are here so Noah can hear them in the game (tuning panel, Sound, or
// `?music=hearth|still|drums`): Hearthwood (folk: lute, whistle, hand drum), Still water
// (sparse bells over slow pads) and Hunter's drums (driving strings and drums).
//
// Nobody in the cloud can hear this. Notes were chosen by the rules of harmony and the
// levels were measured from offline renders (`npm run sound`); whether it is pleasant is
// for Noah's ears.
import { midiHz, pluckBuffer } from './audio.js';

export const MUSIC = {
  style: 'hearth',
  level: 1, // the whole band, on top of the Music volume
  title: 0.6, // how loud it plays behind the title
};

const CH = { m: [0, 3, 7], M: [0, 4, 7] };
// Chord tones upward from the root: root, third, fifth, root, third, fifth, root.
const tones = (root, q) => [0, 1, 2, 3, 4, 5, 6].map((i) => root + CH[q][i % 3] + 12 * Math.floor(i / 3));
// The same pitch class at or above `lo`.
const norm = (m, lo) => lo + ((((m - lo) % 12) + 12) % 12);
const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const deg = (base, scale, d) => base + 12 * Math.floor(d / scale.length) + scale[((d % scale.length) + scale.length) % scale.length];

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FAMILY = { calm: 'main', combat: 'main', guardian: 'guardian', win: 'win', lose: 'lose', off: 'main' };
// Layer name and how much of it goes to the glade's echo.
const LAYERS = [['pad', 0.5], ['pluck', 0.35], ['lead', 0.55], ['bass', 0.05], ['drum', 0.18], ['perc', 0.1], ['horn', 0.5], ['sting', 0.45]];

// ---------------------------------------------------------------------------
// Hearthwood: a folk band in 6/8. D dorian; a guardian darkens it to D minor with a
// major dominant, a win lifts it to D major.
// ---------------------------------------------------------------------------
const HEARTH_TUNE_A = [
  [[0, 4, 3], [3, 7, 2], [5, 6, 1]], [[0, 4, 3], [3, 2, 3]], [[0, 3, 3], [3, 4, 2], [5, 3, 1]], [[0, 5, 3], [3, 7, 3]],
  [[0, 7, 3], [3, 6, 2], [5, 4, 1]], [[0, 6, 3], [3, 4, 3]], [[0, 3, 3], [3, 1, 2], [5, 3, 1]], [[0, 0, 6]],
];
const HEARTH_TUNE_B = [
  [[0, 0, 1], [1, 1, 1], [2, 2, 1], [3, 4, 3]], [[0, 3, 2], [2, 2, 1], [3, 0, 3]], [[0, 1, 1], [1, 3, 1], [2, 6, 1], [3, 3, 3]], [[0, 5, 2], [2, 4, 1], [3, 3, 3]],
  [[0, 4, 3], [3, 7, 3]], [[0, 6, 2], [2, 4, 1], [3, 2, 3]], [[0, 1, 2], [2, 3, 1], [3, 1, 3]], [[0, 0, 6]],
];
// The jig that rides over a fight: one scale degree per eighth, null holds the note.
const HEARTH_JIG = [
  [7, 4, 4, 2, 4, 7], [8, 7, 6, 4, 2, 4], [3, 1, 3, 6, 3, 6], [5, 3, 5, 7, 5, 3],
  [4, 7, 7, 9, 7, 7], [9, 6, 4, 6, 4, 2], [3, 6, 8, 6, 3, 1], [0, 2, 4, 7, null, null],
];
// Horn lines over the guardian loop (Dm, Bb, Gm, A) and the win loop (D, G, A, D): [step, midi, steps].
const HEARTH_HORN = [
  [[[0, 62, 6]], [[0, 62, 3], [3, 65, 3]], [[0, 67, 3], [3, 70, 3]], [[0, 69, 6]]],
  [[[0, 65, 6]], [[0, 65, 3], [3, 62, 3]], [[0, 58, 3], [3, 62, 3]], [[0, 64, 3], [3, 61, 3]]],
];
const HEARTH_WIN = [
  [[[0, 78, 3], [3, 81, 3]], [[0, 83, 3], [3, 79, 2], [5, 83, 1]], [[0, 81, 3], [3, 85, 2], [5, 81, 1]], [[0, 86, 6]]],
  [[[0, 81, 3], [3, 78, 3]], [[0, 79, 3], [3, 83, 3]], [[0, 81, 2], [2, 83, 1], [3, 85, 3]], [[0, 86, 6]]],
];
const hearth = {
  name: 'Hearthwood',
  step: 60 / 84 / 3,
  stepsPerBar: 6,
  latch: 6,
  key: 62,
  prog: {
    main: [[50, 'm'], [50, 'm'], [48, 'M'], [43, 'M'], [50, 'm'], [53, 'M'], [48, 'M'], [50, 'm']],
    guardian: [[50, 'm'], [46, 'M'], [43, 'm'], [45, 'M']],
    win: [[50, 'M'], [43, 'M'], [45, 'M'], [50, 'M']],
    lose: [[50, 'm'], [46, 'M']],
  },
  mix(mood, x) {
    if (mood === 'combat') return { pad: 0.6, pluck: 0.85, lead: 0.5 + 0.2 * x, bass: 0.9, drum: 0.75 + 0.25 * x, perc: 0.8 };
    if (mood === 'guardian') return { pad: 0.8, pluck: 0.75, bass: 1, drum: 1, perc: 0.9, horn: 1 };
    if (mood === 'win') return { pad: 0.8, pluck: 0.9, lead: 0.9, bass: 0.6, drum: 0.5 };
    if (mood === 'lose') return { pad: 0.7, pluck: 0.6 };
    return { pad: 0.55, pluck: 0.6, lead: 0.6 };
  },
  play(m, { s, pbar, cycle, chord, mood, x, t }) {
    const st = this.step;
    const T = tones(norm(chord[0], 45), chord[1]);
    if (s === 0) m.pad([T[0], T[2], T[4]], t, st * 6, mood === 'guardian' ? 0.9 : 0.75, mood === 'calm' ? 800 : 1100);
    if (mood === 'calm' || mood === 'lose') {
      const P = pbar % 2 ? [[0, 0, 0.8], [1, 2, 0.5], [2, 3, 0.55], [3, 4, 0.7], [5, 3, 0.5]] : [[0, 0, 0.8], [2, 2, 0.55], [3, 4, 0.7], [5, 2, 0.5]];
      for (const [at, i, v] of P) if (at === s && (mood === 'calm' || at % 3 === 0)) m.pluck(T[i], t, v);
      if (mood === 'calm' && cycle % 2 === 0) {
        const tune = (cycle / 2) % 2 ? HEARTH_TUNE_B : HEARTH_TUNE_A;
        for (const [at, d, len] of tune[pbar]) if (at === s) m.flute(deg(74, DORIAN, d), t, st * len * 0.94, 0.8);
      }
      return;
    }
    if (mood === 'win') {
      m.pluck(T[[0, 2, 3, 4, 5, 6][s]], t, s % 3 === 0 ? 0.8 : 0.55);
      for (const [at, n, len] of HEARTH_WIN[cycle % 2][pbar]) if (at === s) m.flute(n, t, st * len * 0.94, 0.85);
      if (s === 0) m.bass(T[0] - 12, t, st * 3, 0.7);
      if (s === 0 || s === 3) m.drum('low', t, s ? 0.5 : 0.7);
      return;
    }
    const boss = mood === 'guardian';
    // Lute: a rolling figure, accented on the two beats of the bar.
    const roll = boss ? [0, 2, 3, 2, 0, 2] : pbar % 2 ? [0, 2, 3, 5, 4, 2] : [0, 2, 3, 4, 3, 2];
    m.pluck(T[roll[s]], t, s === 0 ? 1 : s === 3 ? 0.85 : 0.5 + 0.15 * x);
    // Bass and drum.
    if (s === 0) m.bass(T[0] - 12, t, st * 2.6, 0.9);
    if (s === 3) m.bass(T[0] - 12, t, st * 1.8, 0.7);
    if (s === 5 && (boss || x > 0.4)) m.bass(T[2] - 12, t, st, 0.55);
    if (boss) {
      if (s === 0) m.drum('boom', t, 1);
      if (s === 3) m.drum('low', t, 0.9);
      if (s === 2) m.drum('high', t, 0.4);
      if (s === 4) m.drum('mid', t, 0.55);
      if (s === 5) m.drum('mid', t, 0.7);
      if (s === 1 && pbar % 2) m.drum('low', t, 0.5);
      m.drum('shake', t, s % 3 === 0 ? 0.6 : 0.35);
      for (const [at, n, len] of HEARTH_HORN[cycle % 2][pbar]) if (at === s) m.horn(n - 12, t, st * len * 0.96, 0.9);
      return;
    }
    if (s === 0) m.drum('low', t, 1);
    if (s === 3) m.drum('low', t, 0.75);
    if (s === 2 || s === 5) m.drum('high', t, 0.5);
    if ((s === 1 || s === 4) && x > 0.35) m.drum('high', t, 0.25);
    if (pbar % 4 === 3 && s >= 4) m.drum('mid', t, 0.5 + 0.1 * s);
    if (x > 0.55) m.drum('shake', t, s % 3 === 0 ? 0.55 : 0.3);
    // The jig comes and goes: eight bars on, eight bars off.
    if (cycle % 2 === 1) {
      const row = HEARTH_JIG[pbar];
      if (row[s] !== null) {
        let len = 1;
        while (s + len < 6 && row[s + len] === null) len++;
        m.flute(deg(62, DORIAN, row[s]), t, st * len * 0.82, 0.6);
      }
    }
  },
};

// ---------------------------------------------------------------------------
// Still water: slow and sparse. A minor; bells wander over long pads, a fight is a
// pulse under them, a guardian leans on the flat second.
// ---------------------------------------------------------------------------
const PENTA = [0, 3, 5, 7, 10];
const still = {
  name: 'Still water',
  step: 60 / 66 / 2,
  stepsPerBar: 8,
  latch: 4,
  key: 57,
  prog: {
    main: [[45, 'm'], [45, 'm'], [41, 'M'], [41, 'M'], [48, 'M'], [48, 'M'], [40, 'm'], [40, 'm']],
    guardian: [[45, 'm'], [46, 'M'], [45, 'm'], [40, 'M']],
    win: [[48, 'M'], [41, 'M'], [48, 'M'], [43, 'M']],
    lose: [[45, 'm'], [41, 'M']],
  },
  mix(mood, x) {
    if (mood === 'combat') return { pad: 0.85, lead: 0.7, pluck: 0.55 + 0.3 * x, bass: 0.8, drum: 0.7 + 0.3 * x, perc: 0.7 };
    if (mood === 'guardian') return { pad: 0.9, lead: 0.5, pluck: 0.8, bass: 1, drum: 1, perc: 0.8, horn: 1 };
    if (mood === 'win') return { pad: 0.9, lead: 1 };
    if (mood === 'lose') return { pad: 0.8, lead: 0.5 };
    return { pad: 1, lead: 1 };
  },
  play(m, { s, bar, pbar, chord, mood, x, t }) {
    const st = this.step;
    const root = norm(chord[0], 45);
    const T = tones(root, chord[1]);
    // Pads change every two bars and carry a colour note (a ninth).
    if (s === 0 && (pbar % 2 === 0 || mood === 'guardian' || mood === 'win')) {
      const bars = mood === 'guardian' || mood === 'win' ? 1 : 2;
      m.pad([T[0], T[2], T[4], T[3] + 14], t, st * 8 * bars, 0.7, mood === 'calm' ? 700 : 1000);
    }
    // Bells: a slow walk over the five notes that fit every chord, each with an echo.
    const fight = mood === 'combat' || mood === 'guardian';
    const p = [0.55, 0, 0.35, 0.3, 0, 0.35, 0.3, 0][s] * (fight ? 0.55 : 1);
    if (mood === 'win') {
      const up = [0, 2, 3, 4, 5, 6, 5, 4][s];
      m.bell(T[up] + 12, t, 0.6);
    } else if (p && m.rnd() < p) {
      // Never the same note twice running; it turns back at the ends of its range.
      let w = (m.walk ?? 4) + [-2, -1, -1, 1, 1, 2][Math.floor(m.rnd() * 6)];
      if (w < 0) w = -w;
      if (w > 8) w = 16 - w;
      m.walk = w;
      const n = deg(69, PENTA, m.walk);
      m.bell(n, t, 0.7);
      m.bell(n, t + st * 3, 0.3);
      m.bell(n, t + st * 6, 0.13);
    }
    if (!fight) return;
    const boss = mood === 'guardian';
    // A pulse of low strings, grouped three, three, two.
    const acc = s === 0 || s === 3 || s === 6;
    m.stab(s % 2 ? T[2] : T[0], t, acc ? 0.9 : 0.45 + 0.2 * x);
    if (s === 0) m.drum('boom', t, 1);
    if (s === 3 || s === 6) m.drum('low', t, 0.7);
    if (x > 0.5 && s % 2 === 1) m.drum('high', t, 0.3);
    if (s === 0) m.bass(T[0] - 12, t, st * 3, 0.9);
    if (s === 3) m.bass(T[0] - 12, t, st * 3, 0.6);
    if (boss) {
      if (s === 7) m.drum('mid', t, 0.7);
      m.drum('shake', t, acc ? 0.5 : 0.25);
      // A low horn that leans up a semitone and falls back.
      if (s === 0) m.horn(root, t, st * 5.5, 0.9);
      if (s === 6) m.horn(root + (bar % 2 ? 7 : 1), t, st * 1.8, 0.7);
    }
  },
};

// ---------------------------------------------------------------------------
// Hunter's drums: driving. E minor at a march; staccato strings and drums in a
// three, three, two pattern, horns for a guardian.
// ---------------------------------------------------------------------------
const DRUMS_HORN = [[[0, 64, 8], [8, 67, 8]], [[0, 66, 8], [8, 64, 8]], [[0, 60, 8], [8, 64, 8]], [[0, 59, 8], [8, 63, 8]]];
const DRUMS_WIN = [[[0, 64, 6], [6, 68, 2], [8, 71, 8]], [[0, 69, 6], [6, 73, 2], [8, 76, 8]], [[0, 71, 6], [6, 75, 2], [8, 78, 8]], [[0, 76, 16]]];
const drums = {
  name: "Hunter's drums",
  step: 60 / 116 / 4,
  stepsPerBar: 16,
  latch: 16,
  key: 64,
  prog: {
    main: [[40, 'm'], [48, 'M'], [43, 'M'], [50, 'M']],
    guardian: [[40, 'm'], [40, 'm'], [48, 'M'], [47, 'M']],
    win: [[40, 'M'], [45, 'M'], [47, 'M'], [40, 'M']],
    lose: [[40, 'm'], [48, 'M']],
  },
  mix(mood, x) {
    if (mood === 'combat') return { pad: 0.6, pluck: 0.9 + 0.2 * x, bass: 0.7, drum: 0.7 + 0.25 * x, perc: 0.6 + 0.3 * x, horn: 0.8 };
    if (mood === 'guardian') return { pad: 0.7, pluck: 1.1, bass: 0.8, drum: 0.95, perc: 0.9, horn: 1 };
    if (mood === 'win') return { pad: 0.8, lead: 0.8, horn: 1, drum: 0.6, bass: 0.6 };
    if (mood === 'lose') return { pad: 0.7, lead: 0.5 };
    return { pad: 0.9, lead: 0.9, drum: 0.5 };
  },
  play(m, { s, pbar, cycle, chord, mood, x, t }) {
    const st = this.step;
    const T = tones(norm(chord[0], 40), chord[1]);
    if (s === 0) m.pad([T[3], T[5], T[4] + 12], t, st * 16, 0.7, mood === 'calm' ? 800 : 1200);
    if (mood === 'calm' || mood === 'lose') {
      // Pizzicato on the beats, a heartbeat of a drum.
      if (s % 4 === 0) m.pluck(T[[3, 5, 7 - 1, 5][s / 4]], t, s ? 0.5 : 0.75, 'lead');
      if (mood === 'calm' && s === 14 && pbar % 2) m.pluck(T[5], t, 0.4, 'lead');
      if (mood === 'calm' && (s === 0 || s === 10)) m.drum('low', t, s ? 0.4 : 0.7);
      return;
    }
    if (mood === 'win') {
      if (s % 2 === 0) m.pluck(T[[3, 4, 5, 6, 5, 4, 5, 6][s / 2]], t, s % 8 ? 0.5 : 0.8, 'lead');
      for (const [at, n, len] of DRUMS_WIN[pbar]) if (at === s) m.horn(n, t, st * len * 0.95, 0.9);
      if (s === 0) m.bass(T[0], t, st * 8, 0.7);
      if (s === 0 || s === 8) m.drum('low', t, 0.7);
      if (s === 12 || s === 14) m.drum('mid', t, 0.45);
      return;
    }
    const boss = mood === 'guardian';
    // Strings in eighths, accents on three, three, two.
    if (s % 2 === 0) {
      const i = s / 2;
      const acc = i === 0 || i === 3 || i === 6;
      const top = pbar % 2 && i >= 6 ? T[5] : acc ? T[3] : i % 3 === 2 ? T[2] : T[3];
      m.stab(top, t, acc ? 1 : 0.55);
      if (acc) m.stab(T[4], t, 0.6);
    }
    if (s === 0 || s === 6 || s === 10) {
      m.drum(s === 0 ? 'boom' : 'low', t, s === 0 ? 1 : 0.8);
      m.bass(T[0], t, st * 3, s === 0 ? 0.9 : 0.7);
    }
    if (s === 14) m.bass(T[2] - 12, t, st * 2, 0.55);
    if (s === 4 || s === 12) m.drum('mid', t, 0.8);
    if (s % 2 === 0 || x > 0.6 || boss) m.drum('shake', t, s % 4 === 0 ? 0.55 : 0.3);
    if (boss) {
      for (const [at, n, len] of DRUMS_HORN[pbar]) if (at === s) m.horn(n - 12, t, st * len * 0.95, 0.9);
      if (pbar % 2 && s >= 12) m.drum(s < 14 ? 'mid' : 'low', t, 0.6 + 0.08 * (s - 12));
    } else if (x > 0.45 && cycle % 2 === 1 && s === 0) {
      // Horns join every other time round, holding the chord's root and fifth.
      m.horn(T[3], t, st * 12, 0.6);
      m.horn(T[2], t, st * 12, 0.45);
    }
  },
};

export const STYLES = { hearth, still, drums };

export class Music {
  constructor(sound, { style = null, seed = 11 } = {}) {
    this.sound = sound;
    this.styleId = STYLES[style] ? style : STYLES[MUSIC.style] ? MUSIC.style : 'hearth';
    this.style = STYLES[this.styleId];
    this.seed = seed;
    this.rnd = mulberry(seed);
    this.mood = 'calm';
    this.fam = 'main';
    this.heard = 'calm'; // the mood whose part is playing: it changes with the chord loop
    this.x = 0.3;
    this.level = 1;
    this.pos = 0;
    this.nextTime = 0;
    this.timer = null;
    this.idle = true;
    this.notes = 0;
    sound.keyHz = midiHz(this.style.key - 24);
    if (sound.ctx) this.build();
    else sound.onInit.push(() => this.build());
  }

  build() {
    const c = (this.ctx = this.sound.ctx);
    this.layers = {};
    for (const [name, wet] of LAYERS) {
      const g = c.createGain();
      g.gain.value = name === 'sting' ? 1 : 0;
      g.connect(this.sound.musicIn);
      const w = c.createGain();
      w.gain.value = wet;
      g.connect(w).connect(this.sound.musicWet);
      this.layers[name] = g;
    }
    // A lute's worth of plucked strings, one every major third; a note uses the nearest.
    const rand = mulberry(this.seed + 1);
    this.plucks = [];
    for (let m = 38; m <= 86; m += 4) this.plucks.push({ midi: m, ...pluckBuffer(c, midiHz(m), { t60: 2 - (m - 38) * 0.02, bright: 0.42, rand }) });
    // Layers start silent; `start` fades the band in.
    if (this.sound.offline) this.applyMix(c.currentTime, 0.05);
  }

  // ---- What the game sets ---------------------------------------------------------
  setStyle(id) {
    if (!STYLES[id] || id === this.styleId) return;
    this.styleId = id;
    this.style = STYLES[id];
    MUSIC.style = id;
    this.sound.keyHz = midiHz(this.style.key - 24);
    this.pos = 0;
    this.fam = FAMILY[this.mood];
    this.walk = 4;
    if (this.ctx) this.applyMix(this.ctx.currentTime, 0.2);
  }

  // `at` is for offline renders; the game leaves it out.
  setMood(mood, at = null) {
    if (mood === this.mood || !(mood in FAMILY)) return;
    this.mood = mood;
    if (this.ctx) this.applyMix(at ?? this.ctx.currentTime, mood === 'calm' ? 0.5 : 0.18);
  }

  setIntensity(x, at = null) {
    x = Math.min(1, Math.max(0, x));
    if (Math.abs(x - this.x) < 0.04) return;
    this.x = x;
    if (this.ctx) this.applyMix(at ?? this.ctx.currentTime, 0.4);
  }

  setLevel(v) {
    if (Math.abs(v - this.level) < 0.01) return;
    this.level = v;
    if (this.ctx) this.applyMix(this.ctx.currentTime, 0.5);
  }

  applyMix(at, tc = 0.3) {
    const mix = this.mood === 'off' ? {} : this.style.mix(this.mood, this.x);
    for (const name in this.layers) {
      if (name === 'sting') continue;
      this.layers[name].gain.setTargetAtTime((mix[name] || 0) * this.level * MUSIC.level, at, tc);
    }
    this.layers.sting.gain.setTargetAtTime(MUSIC.level, at, tc);
  }

  // ---- The clock -------------------------------------------------------------------
  start() {
    if (this.timer || !this.ctx) return;
    this.idle = true;
    this.applyMix(this.ctx.currentTime + 0.1, 1.2); // the band comes in, it does not switch on
    this.timer = setInterval(() => this.tick(), 25);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  tick() {
    const c = this.ctx;
    if (c.state !== 'running' || document.hidden || this.sound.muted || this.sound.getBus('music') <= 0 || this.sound.volume <= 0) {
      this.idle = true;
      return;
    }
    const now = c.currentTime;
    // After a silence (a hidden tab, a mute) pick the bar up from now, not from then.
    if (this.idle || this.nextTime < now) this.nextTime = now + 0.06;
    this.idle = false;
    this.schedule(now + 0.3);
  }

  // Write every step that starts before `until` into the audio graph.
  schedule(until) {
    const st = this.style;
    while (this.nextTime < until) {
      if (this.pos % st.latch === 0 && this.fam !== FAMILY[this.mood]) {
        this.fam = FAMILY[this.mood];
        this.pos = 0;
      }
      const s = this.pos % st.stepsPerBar;
      const bar = Math.floor(this.pos / st.stepsPerBar);
      const prog = st.prog[this.fam];
      // A guardian or the end of a run moves to its own chord loop on the next bar. Until
      // then the old loop is still playing, so the old mood's part plays with it: the new
      // mood's part is written for its own loop and has no notes for the old one's bars.
      if (FAMILY[this.mood] === this.fam && this.mood !== 'off') this.heard = this.mood;
      if (this.mood !== 'off') st.play(this, { s, bar, pbar: bar % prog.length, cycle: Math.floor(bar / prog.length), chord: prog[bar % prog.length], mood: this.heard, x: this.x, t: this.nextTime });
      this.nextTime += st.step;
      this.pos++;
    }
  }

  // ---- Stingers: short figures in the style's key that mark a moment -----------------
  sting(name, at = null) {
    if (!this.ctx || this.mood === 'off') return;
    const t = (at ?? this.ctx.currentTime) + 0.03;
    const k = this.style.key;
    const L = 'sting';
    if (name === 'waveStart') {
      this.drum('mid', t, 0.6, L);
      this.drum('mid', t + 0.13, 0.7, L);
      this.drum('low', t + 0.26, 1, L);
      this.pluck(k - 12, t + 0.26, 0.9, L);
      this.pluck(k - 5, t + 0.26, 0.7, L);
    } else if (name === 'waveClear') {
      [k - 5, k, k + 2, k + 7, k + 12].forEach((n, i) => this.pluck(n, t + i * 0.085, 0.55 + 0.08 * i, L));
      this.bell(k + 12, t + 0.34, 0.5, 1.6, L);
      this.pad([k - 12, k - 5, k + 2], t, 1.2, 0.6, 1400, L);
    } else if (name === 'guardian') {
      this.drum('boom', t, 1, L);
      this.drum('boom', t + 0.55, 0.9, L);
      this.horn(k - 24, t, 1.5, 1, L);
      this.horn(k - 12, t, 0.5, 0.8, L);
      this.horn(k - 5, t + 0.55, 1, 0.9, L);
    } else if (name === 'guardianDown') {
      this.drum('boom', t, 1, L);
      this.horn(k - 12, t, 1.6, 0.8, L);
      this.horn(k - 5, t, 1.6, 0.7, L);
      this.horn(k + 4, t + 0.12, 1.5, 0.6, L);
      [k + 4, k + 7, k + 12, k + 16].forEach((n, i) => this.bell(n, t + 0.2 + i * 0.09, 0.5, 1.4, L));
    } else if (name === 'win') {
      this.drum('boom', t, 1, L);
      [k - 12, k - 5, k + 4, k + 7, k + 12].forEach((n, i) => this.pluck(n, t + i * 0.06, 0.8, L));
    } else if (name === 'lose') {
      [k + 7, k + 3, k, k - 5].forEach((n, i) => this.pluck(n, t + i * 0.3, 0.7 - 0.08 * i, L));
      this.pad([k - 24, k - 12, k - 9], t + 0.2, 2.2, 0.7, 500, L);
      this.drum('boom', t + 0.9, 0.7, L);
    }
  }

  // ---- The band --------------------------------------------------------------------
  osc(type, freq, t0, t1, detune = 0) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    if (detune) o.detune.value = detune;
    o.start(t0);
    o.stop(t1);
    this.notes++;
    return o;
  }

  noise(t0, t1) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.sound.noise;
    src.loop = true;
    src.start(t0, this.rnd() * 0.5);
    src.stop(t1);
    return src;
  }

  // Lute or harp: a plucked string, played a touch early or late like a hand would.
  pluck(midi, t, vel = 0.7, layer = 'pluck') {
    const c = this.ctx;
    let best = this.plucks[0];
    for (const p of this.plucks) if (Math.abs(p.midi - midi) < Math.abs(best.midi - midi)) best = p;
    const src = c.createBufferSource();
    src.buffer = best.buf;
    src.playbackRate.value = midiHz(midi) / best.freq;
    const g = c.createGain();
    g.gain.value = vel * 0.36 * (0.9 + this.rnd() * 0.2);
    src.connect(g).connect(this.layers[layer]);
    src.start(t + this.rnd() * 0.008);
    this.notes++;
  }

  // Strings holding a chord: detuned saws behind a low filter, slow in, slow out.
  pad(midis, t, dur, vel = 0.7, cut = 900, layer = 'pad') {
    const c = this.ctx;
    const g = c.createGain();
    g.gain.value = 0;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel * 0.06, t + Math.min(0.8, dur * 0.4));
    g.gain.setTargetAtTime(0, t + dur, 0.45);
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cut;
    f.Q.value = 0.5;
    f.connect(g).connect(this.layers[layer]);
    for (const m of midis) for (const cents of [-7, 7]) this.osc('sawtooth', midiHz(m), t, t + dur + 2.2, cents).connect(f);
  }

  // Whistle or flute: a pure tone with a little breath and a vibrato that arrives late.
  flute(midi, t, dur, vel = 0.8, layer = 'lead') {
    const c = this.ctx;
    const f = midiHz(midi);
    const end = t + dur + 0.3;
    const g = c.createGain();
    g.gain.value = 0;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel * 0.15, t + 0.045);
    g.gain.setTargetAtTime(vel * 0.11, t + 0.05, 0.2);
    g.gain.setTargetAtTime(0, t + dur, 0.05);
    g.connect(this.layers[layer]);
    const o1 = this.osc('sine', f, t, end);
    const o2 = this.osc('triangle', f, t, end);
    const g2 = c.createGain();
    g2.gain.value = 0.22;
    o1.connect(g);
    o2.connect(g2).connect(g);
    if (dur > 0.3) {
      const lfo = this.osc('sine', 5.3, t, end);
      const lg = c.createGain();
      lg.gain.value = 0;
      lg.gain.setValueAtTime(0, t + 0.12);
      lg.gain.linearRampToValueAtTime(f * 0.006, t + 0.4);
      lfo.connect(lg);
      lg.connect(o1.frequency);
      lg.connect(o2.frequency);
    }
    const n = this.noise(t, end);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = f * 2;
    bp.Q.value = 1.5;
    const bg = c.createGain();
    bg.gain.value = 0;
    bg.gain.setValueAtTime(vel * 0.05, t);
    bg.gain.setTargetAtTime(vel * 0.01, t + 0.02, 0.05);
    n.connect(bp).connect(bg).connect(g);
  }

  // Horn: saws behind a filter that opens as the note is blown.
  horn(midi, t, dur, vel = 0.8, layer = 'horn') {
    const c = this.ctx;
    const f = midiHz(midi);
    const end = t + dur + 0.6;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.8;
    lp.frequency.setValueAtTime(220, t);
    lp.frequency.linearRampToValueAtTime(350 + 1000 * vel, t + 0.11);
    lp.frequency.setTargetAtTime(520, t + 0.15, 0.3);
    const g = c.createGain();
    g.gain.value = 0;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel * 0.11, t + 0.07);
    g.gain.setTargetAtTime(0, t + dur, 0.1);
    lp.connect(g).connect(this.layers[layer]);
    for (const cents of [-6, 6]) this.osc('sawtooth', f, t, end, cents).connect(lp);
  }

  bass(midi, t, dur, vel = 0.8, layer = 'bass') {
    const c = this.ctx;
    const f = midiHz(midi);
    const end = t + dur * 1.4 + 0.1;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    const g = c.createGain();
    g.gain.value = 0;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel * 0.15, t + 0.008);
    g.gain.setTargetAtTime(0, t + 0.01, dur * 0.4);
    lp.connect(g).connect(this.layers[layer]);
    this.osc('triangle', f, t, end).connect(lp);
    this.osc('sine', f, t, end).connect(lp);
  }

  // A small bell or a kalimba tine: a pure tone with a short bright click on top.
  bell(midi, t, vel = 0.6, dur = 1.5, layer = 'lead') {
    const c = this.ctx;
    const f = midiHz(midi);
    for (const [mul, amp, len] of [[1, 0.13, dur], [2, 0.026, dur * 0.4], [5.4, 0.012, 0.08]]) {
      const g = c.createGain();
      g.gain.value = 0;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel * amp, t + 0.004);
      g.gain.setTargetAtTime(0, t + 0.005, len * 0.28);
      g.connect(this.layers[layer]);
      this.osc('sine', f * mul, t, t + len * 1.6 + 0.1).connect(g);
    }
  }

  // A short bowed or struck string: bright at the start, gone quickly.
  stab(midi, t, vel = 0.7, layer = 'pluck') {
    const c = this.ctx;
    const f = midiHz(midi);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(700 + 2200 * vel, t);
    lp.frequency.exponentialRampToValueAtTime(500, t + 0.16);
    const g = c.createGain();
    g.gain.value = 0;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel * 0.11, t + 0.006);
    g.gain.setTargetAtTime(0, t + 0.02, 0.055);
    lp.connect(g).connect(this.layers[layer]);
    for (const cents of [-9, 9]) this.osc('sawtooth', f, t, t + 0.4, cents).connect(lp);
  }

  // Skin drums and a shaker. 'low' and 'boom' are the beat, 'mid' answers, 'high' taps.
  drum(kind, t, vel = 0.8, layer = null) {
    const c = this.ctx;
    const dest = this.layers[layer || (kind === 'shake' ? 'perc' : 'drum')];
    const hit = (from, to, len, amp) => {
      const o = this.osc('sine', from, t, t + len * 3 + 0.05);
      o.frequency.setValueAtTime(from, t);
      o.frequency.exponentialRampToValueAtTime(to, t + 0.05);
      const g = c.createGain();
      g.gain.value = 0;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel * amp, t + 0.003);
      g.gain.setTargetAtTime(0, t + 0.004, len * 0.4);
      o.connect(g).connect(dest);
    };
    const skin = (type, freq, q, len, amp) => {
      const n = this.noise(t, t + len * 3 + 0.05);
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = c.createGain();
      g.gain.value = 0;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel * amp, t + 0.002);
      g.gain.setTargetAtTime(0, t + 0.003, len * 0.4);
      n.connect(f).connect(g).connect(dest);
    };
    if (kind === 'boom') {
      hit(115, 52, 0.4, 0.2);
      skin('lowpass', 500, 0.7, 0.1, 0.18);
    } else if (kind === 'low') {
      hit(165, 84, 0.2, 0.17);
      skin('lowpass', 1100, 0.7, 0.04, 0.17);
    } else if (kind === 'mid') {
      hit(230, 140, 0.13, 0.17);
      skin('bandpass', 1800, 0.8, 0.07, 0.19);
    } else if (kind === 'high') {
      hit(430, 300, 0.05, 0.16);
      skin('bandpass', 3000, 1.2, 0.03, 0.16);
    } else {
      skin('highpass', 6000, 0.7, 0.035, 0.12);
    }
  }
}
