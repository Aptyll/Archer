// Procedural sound: every cue is synthesized with WebAudio, so there are no asset
// files to load. Audio starts on the first click or key press (browser autoplay rules).
//
// The mix:
//
//   cue   -> sfxIn  -------------+
//   cue   -> sfxWet -> echo -----+-> sfxBus ----------------------+
//   music -> musicIn ------------+                                +-> master -> limiter -> out
//   music -> musicWet -> echo ---+-> musicBus -> duck -> muffle --+
//
// `master` is the player's Volume (settings screen, M mutes), `sfxBus` and `musicBus`
// are the Effects and Music levels. Loud moments (a slam, a perfect hit, the hunter
// hurt) duck the music for a moment so they read; a pause muffles it.
//
// Every cue has a small voice pool, so overlaps never cut each other off and a crowd
// cannot stack one sound without limit, and every play gets slight pitch and level
// variation. A cue that happens somewhere takes a `pos` (a world position): it is panned
// to where that is on screen and softened with distance from the hunters.
//
// Creature tells (`tell`) are part of how the game reads, like the orange-red warnings:
// each creature has its own family of sound (wet, stone, hiss, snort, chitter), all of
// them rise toward the strike, and they never fall below a floor with distance.
//
// Levels were set from offline renders (`npm run sound` prints peak and loudness for
// every cue and every music mood); nobody in the cloud can hear them, so the balance by
// ear is Noah's, in the tuning panel (Sound).
import { store } from './store.js';

export const SOUND = {
  music: 0.7, // Music level, 0 to 1 (saved)
  sfx: 1, // Effects level, 0 to 1 (saved)
  duck: 1, // how far loud moments push the music down (0 = never)
  reverb: 1, // how much glade there is around a sound
  tells: 1, // level of creature tells
  ambience: 1, // birds and leaves between waves
  panWidth: 0.7, // how far to the side a sound at the screen edge is placed
};
const MIX_KEY = 'archer-mix';
// Cue levels below are written against each other; this puts the loud ones (a full
// draw, a clean hit) near -12 dB at the default volume, the usual place for them.
const SFX_GAIN = 3;

const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp01 = (x) => Math.min(1, Math.max(0, x));

// A plucked string (Karplus-Strong), computed once into a buffer: a burst of noise goes
// round a delay line one period long and loses its top on every pass. Returns the buffer
// and the pitch it really has (the line is a whole number of samples).
export function pluckBuffer(ctx, freq, { t60 = 1.6, bright = 0.5, dur = 0, rand = Math.random } = {}) {
  const sr = ctx.sampleRate;
  const N = Math.max(2, Math.round(sr / freq - 0.5));
  const real = sr / (N + 0.5);
  const len = Math.floor(sr * (dur || Math.min(2.4, t60 * 1.25)));
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  let lp = 0;
  let mean = 0;
  for (let i = 0; i < N; i++) {
    lp += bright * (rand() * 2 - 1 - lp);
    d[i] = lp;
    mean += lp;
  }
  mean /= N;
  for (let i = 0; i < N; i++) d[i] -= mean;
  const damp = Math.exp(Math.log(0.001) / (real * t60));
  d[N] = damp * 0.5 * (d[0] + d[N - 1]);
  for (let i = N + 1; i < len; i++) d[i] = damp * 0.5 * (d[i - N] + d[i - N - 1]);
  let peak = 0;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
  const fade = Math.floor(sr * 0.03);
  for (let i = 0; i < len; i++) d[i] = (d[i] / (peak || 1)) * Math.min(1, (len - i) / fade);
  return { buf, freq: real };
}

// The glade's echo: decaying noise that loses its top as it rings, a little different
// in each ear.
function reverbBuffer(ctx, secs, rand) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * secs);
  const buf = ctx.createBuffer(2, len, sr);
  const pre = Math.floor(sr * 0.012);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = pre; i < len; i++) {
      const k = (i - pre) / (len - pre);
      const a = 0.55 - 0.45 * k; // the tail darkens
      lp += a * (rand() * 2 - 1 - lp);
      d[i] = lp * Math.pow(1 - k, 2.2) * Math.exp(-3 * k);
    }
  }
  return buf;
}

export class Sound {
  // `ctx` (optional) renders into a given context, such as an OfflineAudioContext in
  // tools/sound.mjs. Without one, the context is made on the first click or key press.
  constructor({ ctx = null, rand = Math.random } = {}) {
    this.ctx = null;
    this.rand = rand;
    this.offline = !!ctx;
    this.muted = !this.offline && store.get('archer-muted') === '1';
    this.volume = 0.7;
    this.offset = 0; // offline renders place cues ahead of the context's clock
    this.pools = new Map();
    this.locate = null; // (pos) => ({ pan, gain }), set by src/soundscape.js
    this.onInit = [];
    if (!this.offline) {
      try {
        const saved = JSON.parse(store.get(MIX_KEY) || '{}') || {};
        for (const k of ['music', 'sfx']) if (typeof saved[k] === 'number' && isFinite(saved[k])) SOUND[k] = clamp01(saved[k]);
      } catch {
        /* defaults */
      }
    }
    if (ctx) this.init(ctx);
    else {
      const unlock = () => this.init();
      addEventListener('pointerdown', unlock, { once: true });
      addEventListener('keydown', unlock, { once: true });
    }
  }

  init(given) {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!given && !AC) return;
    const c = (this.ctx = given || new AC());
    const gain = (v) => {
      const g = c.createGain();
      g.gain.value = v;
      return g;
    };
    this.master = gain(this.muted ? 0 : this.volume);
    // A limiter, not a colour: it only works when a crowd of sounds piles up.
    const lim = c.createDynamicsCompressor();
    lim.threshold.value = -9;
    lim.knee.value = 8;
    lim.ratio.value = 12;
    lim.attack.value = 0.003;
    lim.release.value = 0.14;
    // The compressor adds make-up gain of its own; `trim` takes it back out.
    const trim = gain(0.683);
    this.master.connect(lim).connect(trim).connect(c.destination);

    this.sfxBus = gain(SOUND.sfx * SFX_GAIN);
    this.sfxBus.connect(this.master);
    this.musicBus = gain(SOUND.music);
    this.musicDuck = gain(1);
    this.musicMuffle = c.createBiquadFilter();
    this.musicMuffle.type = 'lowpass';
    this.musicMuffle.frequency.value = 20000;
    this.musicMuffle.Q.value = 0.5;
    this.musicDim = gain(1);
    this.musicBus.connect(this.musicDuck).connect(this.musicMuffle).connect(this.musicDim).connect(this.master);

    // One second of white noise, reused by every noisy cue.
    const len = c.sampleRate;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = this.rand() * 2 - 1;

    const ir = reverbBuffer(c, 1.5, this.rand);
    const verb = (bus, level) => {
      const conv = c.createConvolver();
      conv.buffer = ir;
      const wet = gain(level);
      const input = gain(1);
      input.connect(conv).connect(wet).connect(bus);
      return { input, wet };
    };
    const sv = verb(this.sfxBus, 0.5 * SOUND.reverb);
    const mv = verb(this.musicBus, 0.6 * SOUND.reverb);
    this.sfxIn = this.sfxBus;
    this.sfxWet = sv.input;
    this.musicIn = this.musicBus;
    this.musicWet = mv.input;
    this.verbs = [sv.wet, mv.wet];

    // The bowstring: a short, heavily damped plucked string.
    this.string = pluckBuffer(c, 150, { t60: 0.32, bright: 0.4, rand: this.rand });
    this.creak = null;
    for (const f of this.onInit) f(this);
  }

  // ---- Levels ------------------------------------------------------------------
  toggleMute() {
    this.muted = !this.muted;
    store.set('archer-muted', this.muted ? '1' : '0');
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
    return this.muted;
  }

  // Master volume, 0 to 1 (Settings). A change made by the player also ends a mute.
  setVolume(v, byPlayer = false) {
    this.volume = clamp01(v);
    if (byPlayer && this.muted && this.volume > 0) {
      this.muted = false;
      store.set('archer-muted', '0');
    }
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
  }

  // The Music or Effects level, 0 to 1, remembered between visits.
  setBus(name, v, save = true) {
    if (name !== 'music' && name !== 'sfx') return;
    SOUND[name] = clamp01(v);
    const node = name === 'music' ? this.musicBus : this.sfxBus;
    if (node) node.gain.setTargetAtTime(SOUND[name] * (name === 'sfx' ? SFX_GAIN : 1), this.ctx.currentTime, 0.03);
    if (save && !this.offline) store.set(MIX_KEY, JSON.stringify({ music: SOUND.music, sfx: SOUND.sfx }));
  }
  getBus(name) {
    return SOUND[name];
  }
  // The panel changed a value in SOUND: push it into the graph.
  applyTune() {
    if (!this.ctx) return;
    this.setBus('music', SOUND.music);
    this.setBus('sfx', SOUND.sfx);
    this.verbs[0].gain.value = 0.5 * SOUND.reverb;
    this.verbs[1].gain.value = 0.6 * SOUND.reverb;
  }

  // Push the music down by `db` for `hold` seconds, then let it come back.
  duck(db = 5, hold = 0.25, release = 0.35) {
    if (!this.ctx || !SOUND.duck) return;
    const t = this.now();
    const g = this.musicDuck.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(Math.pow(10, (-db * SOUND.duck) / 20), t, 0.015);
    g.setTargetAtTime(1, t + hold, release);
  }

  // A pause puts the music behind a wall: quieter and without its top.
  muffle(on) {
    if (!this.ctx || this.muffled === on) return;
    this.muffled = on;
    const t = this.ctx.currentTime;
    this.musicMuffle.frequency.setTargetAtTime(on ? 480 : 20000, t, on ? 0.08 : 0.2);
    this.musicDim.gain.setTargetAtTime(on ? 0.6 : 1, t, 0.1);
  }

  // ---- Plumbing ----------------------------------------------------------------
  now() {
    return this.ctx.currentTime + this.offset;
  }

  // Claim a voice for a cue; false when `max` of them are already sounding.
  voice(name, max, dur) {
    const t = this.now();
    let list = this.pools.get(name);
    if (!list) this.pools.set(name, (list = []));
    while (list.length && list[0] <= t) list.shift();
    if (list.length >= max) return false;
    list.push(t + dur);
    return true;
  }

  ready() {
    return !!this.ctx && (this.offline || this.ctx.state === 'running');
  }

  vary(x, pct = 0.08) {
    return x * (1 + (this.rand() * 2 - 1) * pct);
  }

  // Where a cue plays: a node to connect to. `pos` places it on screen, `wet` sends
  // some of it to the glade's echo, `floor` is the least distance may leave of it.
  out({ pos = null, wet = 0, gain = 1, floor = 0.45 } = {}) {
    const c = this.ctx;
    let pan = 0;
    if (pos && this.locate) {
      const l = this.locate(pos);
      pan = l.pan * SOUND.panWidth;
      gain *= Math.max(floor, l.gain);
    }
    const g = c.createGain();
    g.gain.value = gain;
    let tail = g;
    if (pan && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p);
      tail = p;
    }
    tail.connect(this.sfxIn);
    if (wet > 0) {
      const w = c.createGain();
      w.gain.value = wet;
      tail.connect(w).connect(this.sfxWet);
    }
    return g;
  }

  // The usual shape is a strike: up in `a` seconds, then dying away over `d`. 'rise' is
  // a wind-up instead: it starts low, climbs for `a + d` seconds and stops short.
  env(gain, t0, a, peak, d, shape) {
    const g = gain.gain;
    if (shape === 'rise') {
      g.setValueAtTime(0, t0);
      g.linearRampToValueAtTime(peak * 0.14, t0 + 0.02);
      g.linearRampToValueAtTime(peak, t0 + a + d);
      g.setTargetAtTime(0, t0 + a + d, 0.02);
      return;
    }
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + a);
    g.exponentialRampToValueAtTime(0.0001, t0 + a + d);
  }

  noiseBurst({ t0 = 0, dur = 0.08, freq = 1200, q = 1, type = 'bandpass', peak = 0.3, attack = 0.004, rate = 1, sweepTo = null, dest = null, shape = null }) {
    const c = this.ctx;
    const t = this.now() + t0;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.playbackRate.value = rate;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + attack + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.value = 0; // closed until the envelope opens it, or the first sample leaks at full level
    this.env(g, t, attack, peak, dur, shape);
    src.connect(f).connect(g).connect(dest || this.sfxIn);
    src.start(t, this.rand() * 0.5);
    src.stop(t + attack + dur + 0.15);
  }

  tone({ t0 = 0, freq = 440, to = null, dur = 0.1, type = 'sine', peak = 0.2, attack = 0.003, dest = null, bendAt = 0, shape = null }) {
    const c = this.ctx;
    const t = this.now() + t0;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) {
      if (bendAt) o.frequency.setValueAtTime(freq, t + bendAt);
      o.frequency.exponentialRampToValueAtTime(to, t + attack + dur);
    }
    const g = c.createGain();
    g.gain.value = 0; // closed until the envelope opens it, or the first sample leaks at full level
    this.env(g, t, attack, peak, dur, shape);
    o.connect(g).connect(dest || this.sfxIn);
    o.start(t);
    o.stop(t + attack + dur + 0.15);
  }

  // The bowstring buffer at a pitch, optionally sliding down as the string settles.
  twang({ t0 = 0, freq = 150, to = null, peak = 0.3, dur = 0.3, dest = null }) {
    const c = this.ctx;
    const t = this.now() + t0;
    const src = c.createBufferSource();
    src.buffer = this.string.buf;
    const r = freq / this.string.freq;
    src.playbackRate.setValueAtTime(r, t);
    if (to) src.playbackRate.exponentialRampToValueAtTime(to / this.string.freq, t + dur);
    const g = c.createGain();
    g.gain.value = 0;
    g.gain.setValueAtTime(peak, t);
    g.gain.setTargetAtTime(0.0001, t + dur * 0.5, dur * 0.25);
    src.connect(g).connect(dest || this.sfxIn);
    src.start(t);
    src.stop(t + dur * 2);
  }

  // Opening swell: a warm open chord and a breath of air that rise as the camera
  // settles into the play view, then fade. Soft on purpose; it sits under everything.
  swell() {
    if (!this.ctx) return;
    if (!this.ready()) {
      // A context made inside the first click can take a moment to start.
      this.ctx.resume?.().then(() => this.ready() && this.swell()).catch(() => {});
      return;
    }
    if (!this.voice('swell', 1, 4.6)) return;
    const c = this.ctx;
    const t = this.now() + 0.02;
    const out = c.createGain();
    out.gain.value = 0;
    // Rise steadily for as long as the camera takes to land, then ring out.
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.12, t + 1.5);
    out.gain.setTargetAtTime(0, t + 1.6, 0.6);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.6;
    lp.frequency.setValueAtTime(260, t);
    lp.frequency.exponentialRampToValueAtTime(2200, t + 1.5);
    lp.frequency.exponentialRampToValueAtTime(700, t + 4.4);
    lp.connect(out).connect(this.sfxIn);
    out.connect(this.sfxWet);
    // Root, fifth, octave, ninth, fifth: an open chord with no third, so it sits well
    // under the music whether that is in a minor or a major key. `keyHz` is the music's
    // key note two octaves down (src/music.js sets it); D2 without music.
    const root = this.keyHz || 73.42;
    for (const [f, g] of [[root, 0.5], [root * 1.5, 0.7], [root * 2, 0.8], [root * 2.25, 0.4], [root * 3, 0.5]]) {
      for (const cents of [-6, 7]) {
        const o = c.createOscillator();
        o.type = 'triangle';
        o.frequency.value = f;
        o.detune.value = cents;
        const og = c.createGain();
        og.gain.value = g * 0.5;
        o.connect(og).connect(lp);
        o.start(t);
        o.stop(t + 4.5);
      }
    }
    this.noiseBurst({ t0: 0.02, dur: 2.6, freq: 500, sweepTo: 1500, q: 0.7, peak: 0.035, attack: 1.2 });
  }

  // ---- Movement --------------------------------------------------------------
  footstep(speed01, light) {
    if (!this.ready() || !this.voice('step', 4, 0.15)) return;
    // Five grass and leaf variations, pitch +-8%, louder at speed, softer while drawing.
    const v = [
      [900, 1.2], [1300, 1.6], [1700, 1.1], [1100, 2.2], [2100, 1.4],
    ][Math.floor(this.rand() * 5)];
    const peak = (0.05 + speed01 * 0.09) * (light ? 0.55 : 1);
    this.noiseBurst({ freq: this.vary(v[0]), q: v[1], dur: 0.07, peak, rate: this.vary(1) });
    this.noiseBurst({ t0: 0.012, freq: this.vary(380), q: 1.5, dur: 0.05, peak: peak * 0.6, type: 'lowpass' });
  }

  roll() {
    if (!this.ready() || !this.voice('roll', 2, 0.4)) return;
    // Whoosh plus a cloth whip.
    this.noiseBurst({ freq: 420, sweepTo: 1900, q: 0.9, dur: 0.16, peak: 0.16, attack: 0.03, rate: this.vary(1) });
    this.noiseBurst({ t0: 0.14, freq: 1900, sweepTo: 500, q: 0.9, dur: 0.14, peak: 0.1, attack: 0.01 });
    for (let i = 0; i < 3; i++) this.noiseBurst({ t0: 0.05 + i * 0.045, freq: this.vary(3200, 0.15), q: 3, dur: 0.03, peak: 0.05, type: 'highpass' });
    this.noiseBurst({ t0: 0.27, freq: 300, q: 1, dur: 0.08, peak: 0.08, type: 'lowpass' });
  }

  slide() {
    if (!this.ready() || !this.voice('slide', 2, 0.3)) return;
    // Low grass-and-dirt scrape that fades out.
    this.noiseBurst({ freq: 900, sweepTo: 380, q: 0.7, dur: 0.42, peak: 0.13, attack: 0.02, type: 'lowpass', rate: this.vary(1) });
    this.noiseBurst({ freq: this.vary(2400, 0.1), sweepTo: 1200, q: 1.2, dur: 0.3, peak: 0.05, attack: 0.02 });
  }

  rollReady() {
    if (!this.ready() || !this.voice('tick', 1, 0.1)) return;
    // Soft wooden tick.
    this.tone({ freq: 1250, to: 1100, dur: 0.045, type: 'triangle', peak: 0.07 });
    this.tone({ freq: 2500, dur: 0.02, type: 'sine', peak: 0.03 });
    this.noiseBurst({ freq: 3000, q: 4, dur: 0.015, peak: 0.04 });
  }

  // ---- Bow ---------------------------------------------------------------------
  // Continuous creak that rises with draw progress, with a faint hum at full draw.
  bowDraw(draw, active, perfect) {
    if (!this.ready()) return;
    const c = this.ctx;
    const t = c.currentTime;
    if (active && !this.creak) {
      const src = c.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 9;
      const am = c.createGain();
      const g = c.createGain();
      g.gain.value = 0;
      src.connect(f).connect(am).connect(g).connect(this.sfxIn);
      const hum = c.createOscillator();
      hum.type = 'sine';
      hum.frequency.value = 196;
      const hg = c.createGain();
      hg.gain.value = 0;
      hum.connect(hg).connect(this.sfxIn);
      src.start();
      hum.start();
      this.creak = { src, f, am, g, hum, hg, grain: 0 };
    }
    const k = this.creak;
    if (!k) return;
    if (!active) {
      k.g.gain.setTargetAtTime(0, t, 0.02);
      k.hg.gain.setTargetAtTime(0, t, 0.03);
      k.src.stop(t + 0.2);
      k.hum.stop(t + 0.2);
      this.creak = null;
      return;
    }
    k.f.frequency.setTargetAtTime(260 + draw * 520, t, 0.03);
    // Grainy amplitude jitter reads as wood and string under strain.
    k.am.gain.setTargetAtTime(0.4 + Math.random() * 0.6, t, 0.01);
    k.g.gain.setTargetAtTime(draw < 1 ? 0.05 + draw * 0.12 : 0.03, t, 0.03);
    k.hg.gain.setTargetAtTime(draw >= 1 ? (perfect ? 0.05 : 0.025) : 0, t, 0.05);
    k.hum.frequency.setTargetAtTime(perfect ? 392 : 196, t, 0.02);
  }

  perfectCue() {
    if (!this.ready() || !this.voice('pcue', 1, 0.2)) return;
    // Soft glass tick just before the perfect window opens.
    this.tone({ freq: 1800, dur: 0.05, type: 'sine', peak: 0.05 });
    this.tone({ freq: 3600, dur: 0.025, type: 'sine', peak: 0.015 });
  }

  // The release grows with the draw: a tap is a light flick of string, a half draw adds
  // air, a full draw adds the limbs' thump and a longer flight, and a perfect release
  // rings white-gold over all of it.
  release(power, perfect, pos) {
    if (!this.ready() || !this.voice('release', 4, 0.3)) return;
    const p = clamp01(power);
    const full = p >= 1;
    const o = this.out({ pos, wet: perfect ? 0.35 : full ? 0.15 : 0.05, gain: 0.8, floor: 0.7 });
    // String: higher and shorter for a tap, low and long at full draw.
    const f0 = this.vary(250 - 110 * p, 0.05);
    this.twang({ freq: f0, to: f0 * 0.72, peak: 0.16 + 0.2 * p, dur: 0.1 + 0.16 * p, dest: o });
    // Air: the arrow leaving.
    this.noiseBurst({ freq: 2200 + 1400 * p, sweepTo: 900, q: 0.9, dur: 0.07 + 0.11 * p, peak: 0.05 + 0.09 * p, attack: 0.006, rate: this.vary(1), dest: o });
    if (p >= 0.5) {
      // Limbs: a soft wooden knock under the string.
      this.tone({ freq: this.vary(170 - 40 * p, 0.04), to: 80, dur: 0.1 + 0.05 * p, type: 'triangle', peak: 0.08 + 0.1 * (p - 0.5) * 2, dest: o });
    }
    if (full) {
      this.noiseBurst({ freq: 320, q: 0.8, dur: 0.07, peak: 0.12, type: 'lowpass', dest: o });
      this.noiseBurst({ t0: 0.03, freq: 4200, sweepTo: 1500, q: 1.4, dur: 0.2, peak: 0.035, attack: 0.02, dest: o });
    }
    if (perfect) {
      // The glint: a bright fifth and octave that bloom just after the string.
      for (const [f, g, at] of [[1320, 0.12, 0], [1980, 0.1, 0.015], [2640, 0.07, 0.03], [3960, 0.035, 0.045]]) {
        this.tone({ t0: at, freq: this.vary(f, 0.003), dur: 0.42, type: 'sine', peak: g, attack: 0.004, dest: o });
      }
      this.noiseBurst({ freq: 7000, q: 0.7, dur: 0.16, peak: 0.05, type: 'highpass', attack: 0.01, dest: o });
      this.tone({ freq: 96, to: 52, dur: 0.16, type: 'sine', peak: 0.1, dest: o });
      this.duck(3, 0.12, 0.25);
    }
  }

  // ---- Abilities (src/abilities.js) ------------------------------------------------
  // One cue per kind of cast, so a new ability picks the nearest one instead of adding
  // a sound: 'shot' (arrows loosed at once), 'pin' (a tight fast bolt), 'pinHit' (it
  // bites and holds), 'blast', 'gust', 'trap' (a snare set or sprung), 'buff' (a
  // skill takes hold), 'ult' (an ultimate is let go), 'rain' (arrows sent up),
  // 'rainFall' (a wave of them landing), 'ready' (a cooldown ends) and 'deny'
  // (pressed while it cools).
  ability(kind, pos = null) {
    if (!this.ready()) return;
    if (kind === 'ready') {
      if (!this.voice('abilReady', 2, 0.12)) return;
      // Two soft notes rising: unlike the roll's single wooden tick.
      this.tone({ freq: 1175, dur: 0.07, type: 'sine', peak: 0.05 });
      this.tone({ t0: 0.06, freq: 1760, dur: 0.11, type: 'sine', peak: 0.055 });
      return;
    }
    if (kind === 'deny') {
      if (!this.voice('abilDeny', 1, 0.12)) return;
      this.tone({ freq: 196, to: 150, dur: 0.07, type: 'triangle', peak: 0.09 });
      this.noiseBurst({ freq: 500, q: 1.2, dur: 0.03, peak: 0.03, type: 'lowpass' });
      return;
    }
    if (kind === 'rainFall') {
      if (!this.voice('rainFall', 3, 0.12)) return;
      // A handful of arrows landing: short whistles down into soft thuds.
      const o = this.out({ pos, wet: 0.2, gain: 0.8 });
      for (let i = 0; i < 3; i++) {
        const t0 = i * 0.045 + this.rand() * 0.02;
        this.noiseBurst({ t0, freq: this.vary(4200, 0.15), sweepTo: 1300, q: 1.6, dur: 0.07, peak: 0.045, attack: 0.01, dest: o });
        this.noiseBurst({ t0: t0 + 0.06, freq: this.vary(300, 0.1), q: 1, dur: 0.05, peak: 0.07, type: 'lowpass', dest: o });
      }
      return;
    }
    if (!this.voice(`abil-${kind}`, 2, 0.1)) return;
    const o = this.out({ pos, wet: kind === 'ult' || kind === 'rain' ? 0.35 : 0.15, gain: 0.85, floor: 0.6 });
    if (kind === 'shot') {
      // Several strings at once: three quick twangs and one rush of air.
      for (let i = 0; i < 3; i++) {
        const f = this.vary(205 + i * 22, 0.04);
        this.twang({ t0: i * 0.016, freq: f, to: f * 0.74, peak: 0.13, dur: 0.16, dest: o });
      }
      this.noiseBurst({ freq: 3000, sweepTo: 1000, q: 0.8, dur: 0.18, peak: 0.1, attack: 0.008, dest: o });
      this.tone({ freq: this.vary(150, 0.04), to: 80, dur: 0.11, type: 'triangle', peak: 0.1, dest: o });
    } else if (kind === 'pin') {
      // A tight, high string and a thin hiss: fast and narrow.
      const f = this.vary(330, 0.03);
      this.twang({ freq: f, to: f * 0.8, peak: 0.2, dur: 0.12, dest: o });
      this.noiseBurst({ freq: 5200, sweepTo: 2400, q: 2, dur: 0.14, peak: 0.07, attack: 0.004, dest: o });
    } else if (kind === 'pinHit') {
      // A stake driven home: a wooden knock, a short ring.
      this.tone({ freq: this.vary(240, 0.05), to: 120, dur: 0.09, type: 'triangle', peak: 0.16, dest: o });
      this.noiseBurst({ freq: 900, q: 1.5, dur: 0.05, peak: 0.1, type: 'lowpass', dest: o });
      this.tone({ t0: 0.01, freq: this.vary(1480, 0.02), dur: 0.22, type: 'sine', peak: 0.06, dest: o });
    } else if (kind === 'blast') {
      // A bright burst over a short thump. No rumble: it is the hunter's, not a creature's.
      this.noiseBurst({ freq: 2600, sweepTo: 700, q: 0.7, dur: 0.22, peak: 0.16, attack: 0.004, dest: o });
      this.tone({ freq: 130, to: 60, dur: 0.16, type: 'sine', peak: 0.16, dest: o });
      for (const [f, at] of [[1568, 0], [2349, 0.02]]) this.tone({ t0: at, freq: this.vary(f, 0.004), dur: 0.26, type: 'sine', peak: 0.05, dest: o });
      this.duck(2, 0.1, 0.25);
    } else if (kind === 'gust') {
      // Wind: a wide rush that swells and sweeps away.
      this.noiseBurst({ freq: 380, sweepTo: 2400, q: 0.6, dur: 0.3, peak: 0.17, attack: 0.05, dest: o });
      this.noiseBurst({ t0: 0.1, freq: 2000, sweepTo: 500, q: 0.8, dur: 0.3, peak: 0.08, attack: 0.03, dest: o });
      this.tone({ freq: 110, to: 70, dur: 0.14, type: 'sine', peak: 0.09, dest: o });
    } else if (kind === 'trap') {
      // A snare: a click and a taut string.
      this.noiseBurst({ freq: 2600, q: 4, dur: 0.02, peak: 0.1, dest: o });
      this.tone({ t0: 0.02, freq: this.vary(620, 0.03), to: 880, dur: 0.09, type: 'triangle', peak: 0.08, dest: o });
      this.noiseBurst({ t0: 0.02, freq: 700, q: 1.2, dur: 0.05, peak: 0.06, type: 'lowpass', dest: o });
    } else if (kind === 'buff') {
      // A skill takes hold: a rising pair of soft notes and a breath.
      this.tone({ freq: 587, dur: 0.14, type: 'triangle', peak: 0.08, dest: o });
      this.tone({ t0: 0.07, freq: 880, dur: 0.22, type: 'triangle', peak: 0.08, dest: o });
      this.noiseBurst({ freq: 1800, sweepTo: 4200, q: 0.8, dur: 0.22, peak: 0.035, attack: 0.06, dest: o });
    } else if (kind === 'ult') {
      // An ultimate: the heavy string, a low kick and a white-gold chord over it.
      this.twang({ freq: this.vary(120, 0.03), to: 78, peak: 0.26, dur: 0.3, dest: o });
      this.tone({ freq: 92, to: 46, dur: 0.24, type: 'sine', peak: 0.16, dest: o });
      for (const [f, g, at] of [[880, 0.08, 0], [1320, 0.08, 0.02], [1760, 0.06, 0.04], [2640, 0.035, 0.06]]) {
        this.tone({ t0: at, freq: this.vary(f, 0.003), dur: 0.5, type: 'sine', peak: g, attack: 0.006, dest: o });
      }
      this.noiseBurst({ freq: 5000, sweepTo: 1500, q: 0.7, dur: 0.3, peak: 0.07, attack: 0.01, dest: o });
      this.duck(3, 0.15, 0.3);
    } else if (kind === 'rain') {
      // Arrows sent up: strings, then a whistle that climbs away.
      for (let i = 0; i < 3; i++) {
        const f = this.vary(190 + i * 18, 0.04);
        this.twang({ t0: i * 0.03, freq: f, to: f * 0.76, peak: 0.12, dur: 0.18, dest: o });
      }
      this.noiseBurst({ t0: 0.04, freq: 1400, sweepTo: 5200, q: 2.2, dur: 0.38, peak: 0.07, attack: 0.05, dest: o });
      this.tone({ t0: 0.04, freq: 700, to: 1900, dur: 0.36, type: 'sine', peak: 0.035, attack: 0.05, dest: o });
      this.duck(2, 0.15, 0.3);
    }
  }

  // An arrow glancing off a log or a stone.
  ricochet(pos) {
    if (!this.ready() || !this.voice('rico', 3, 0.15)) return;
    const o = this.out({ pos, wet: 0.2 });
    const f = this.vary(2300, 0.12);
    this.tone({ freq: f, to: f * 1.35, dur: 0.11, type: 'triangle', peak: 0.07, dest: o });
    this.noiseBurst({ freq: 3800, q: 2.5, dur: 0.035, peak: 0.1, dest: o });
    this.tone({ freq: this.vary(520), to: 300, dur: 0.05, type: 'triangle', peak: 0.08, dest: o });
  }

  // ---- Combat ------------------------------------------------------------------
  // kind: '' a clean hit, 'crit' a full-draw hit, 'perfect', 'weak' a weak point,
  // 'block' a guard chip (dull, on purpose: it is the sound of "not like this"),
  // 'deflect' a shell turning the arrow away. `open` marks a hit on a tough creature
  // through its opening: it cracks, which is the sound of "yes, like that".
  hit(kind, { open = false, pos = null } = {}) {
    if (!this.ready() || !this.voice('hit', 6, 0.14)) return;
    if (kind === 'block') {
      const o = this.out({ pos, floor: 0.6 });
      this.tone({ freq: this.vary(330, 0.06), to: 240, dur: 0.07, type: 'triangle', peak: 0.17, dest: o });
      this.noiseBurst({ freq: this.vary(700), q: 2.2, dur: 0.04, peak: 0.12, dest: o });
      this.noiseBurst({ freq: 260, q: 1, dur: 0.05, peak: 0.1, type: 'lowpass', dest: o });
      return;
    }
    if (kind === 'deflect') {
      const o = this.out({ pos, wet: 0.2, floor: 0.6 });
      const f = this.vary(2100, 0.08);
      this.tone({ freq: f, dur: 0.09, type: 'square', peak: 0.04, dest: o });
      this.tone({ freq: f * 1.5, dur: 0.14, type: 'sine', peak: 0.07, dest: o });
      this.noiseBurst({ freq: 4200, q: 3, dur: 0.04, peak: 0.12, dest: o });
      return;
    }
    const heavy = kind === 'perfect' || kind === 'weak';
    const mid = kind === 'crit' || open;
    const w = heavy ? 1 : mid ? 0.6 : 0.3;
    const o = this.out({ pos, wet: heavy ? 0.25 : 0.06, gain: 1.2, floor: 0.6 });
    // Body: the arrow going in.
    this.noiseBurst({ freq: this.vary(1000 - 350 * w), q: 0.8, dur: 0.06 + 0.07 * w, peak: 0.34 + 0.16 * w, dest: o });
    this.tone({ freq: this.vary(200 - 70 * w), to: 62, dur: 0.07 + 0.06 * w, type: 'sine', peak: 0.06 + 0.09 * w, dest: o });
    // Bite: a short tick of shaft and point, so a hit never reads as only a thud.
    this.noiseBurst({ freq: this.vary(2800, 0.12), q: 1.4, dur: 0.03, peak: 0.14 + 0.08 * w, dest: o });
    if (open) {
      // The crack of a guard giving way.
      this.noiseBurst({ freq: this.vary(1900, 0.1), sweepTo: 700, q: 1, dur: 0.1, peak: 0.17, attack: 0.002, dest: o });
      this.tone({ freq: this.vary(620, 0.05), to: 880, dur: 0.07, type: 'triangle', peak: 0.07, dest: o });
    }
    if (kind === 'weak') {
      // Two rising notes: the reward for finding the weak point.
      this.tone({ t0: 0.01, freq: 988, dur: 0.12, type: 'sine', peak: 0.06, dest: o });
      this.tone({ t0: 0.07, freq: 1480, dur: 0.2, type: 'sine', peak: 0.06, dest: o });
      this.duck(2.5, 0.1, 0.25);
    }
    if (kind === 'perfect') {
      this.tone({ freq: 1320, dur: 0.3, type: 'sine', peak: 0.07, dest: o });
      this.tone({ t0: 0.012, freq: 1980, dur: 0.26, type: 'sine', peak: 0.05, dest: o });
      this.tone({ freq: 84, to: 44, dur: 0.2, type: 'sine', peak: 0.14, dest: o });
      this.noiseBurst({ freq: 3000, sweepTo: 900, q: 0.8, dur: 0.14, peak: 0.1, dest: o });
      this.duck(3.5, 0.12, 0.3);
    }
  }

  // A creature bursting: a bounce up in pitch and a wet scatter. Bigger is lower.
  pop(r = 0.5, pos = null) {
    if (!this.ready() || !this.voice('pop', 4, 0.2)) return;
    const big = clamp01((r - 0.35) / 0.9);
    const o = this.out({ pos, wet: 0.1 + 0.2 * big, gain: 1.4 - 0.4 * big, floor: 0.6 });
    const f = this.vary(470 - 250 * big, 0.12);
    this.tone({ freq: f, to: f * 2.1, dur: 0.07 + 0.05 * big, type: 'sine', peak: 0.16 + 0.04 * big, dest: o });
    this.tone({ t0: 0.05, freq: f * 1.5, to: f * 0.8, dur: 0.09, type: 'sine', peak: 0.05, dest: o });
    this.noiseBurst({ freq: 1500 - 600 * big, q: 0.8, dur: 0.12 + 0.1 * big, peak: 0.1 + 0.05 * big, dest: o });
    for (let i = 0; i < 3; i++) this.noiseBurst({ t0: 0.04 + i * 0.035 + this.rand() * 0.02, freq: this.vary(2400, 0.3), q: 4, dur: 0.02, peak: 0.035, dest: o });
    if (big > 0.5) this.tone({ freq: 110, to: 50, dur: 0.25, type: 'sine', peak: 0.16, dest: o });
  }

  hurt() {
    if (!this.ready() || !this.voice('hurt', 2, 0.3)) return;
    const o = this.out({ gain: 1.9 });
    this.tone({ freq: 220, to: 110, dur: 0.18, type: 'sawtooth', peak: 0.07, dest: o });
    this.tone({ freq: 130, to: 60, dur: 0.16, type: 'sine', peak: 0.1, dest: o });
    this.noiseBurst({ freq: 700, q: 0.8, dur: 0.15, peak: 0.15, type: 'lowpass', dest: o });
    this.noiseBurst({ freq: 2200, q: 1, dur: 0.06, peak: 0.1, dest: o });
    this.duck(6, 0.25, 0.45);
  }

  // A ground slam: a boom, earth, and stones settling. `size` 1 is a golem's fist.
  slam(pos = null, size = 1) {
    if (!this.ready() || !this.voice('slam', 2, 0.5)) return;
    const o = this.out({ pos, wet: 0.3, floor: 0.7 });
    this.tone({ freq: 96 / Math.sqrt(size), to: 36, dur: 0.4 + 0.15 * size, type: 'sine', peak: 0.2, dest: o });
    this.noiseBurst({ freq: 420, q: 0.7, dur: 0.35, peak: 0.2, type: 'lowpass', dest: o });
    this.noiseBurst({ freq: 1400, sweepTo: 500, q: 0.8, dur: 0.16, peak: 0.4, attack: 0.002, dest: o });
    for (let i = 0; i < 4; i++) this.noiseBurst({ t0: 0.12 + i * 0.06 + this.rand() * 0.04, freq: this.vary(700, 0.4), q: 3, dur: 0.035, peak: 0.05, dest: o });
    this.duck(5, 0.25, 0.4);
  }

  // The hatchet bites the elder tree: a dry knock and the crack of wood. The stroke
  // that finishes a cut rings deeper, with a splintering tail.
  chop(pos = null, last = false) {
    if (!this.ready() || !this.voice('chop', 3, 0.12)) return;
    const o = this.out({ pos, wet: 0.16, gain: 1.5, floor: 0.6 });
    const f = this.vary(last ? 150 : 210, 0.08);
    this.tone({ freq: f, to: f * 0.62, dur: 0.11, type: 'triangle', peak: 0.2, dest: o });
    this.noiseBurst({ freq: 1700, sweepTo: 800, q: 1.4, dur: 0.05, peak: 0.26, attack: 0.001, dest: o });
    this.noiseBurst({ t0: 0.012, freq: 3600, q: 3, dur: 0.03, peak: 0.07, dest: o });
    if (last) {
      this.tone({ t0: 0.03, freq: 92, to: 58, dur: 0.3, type: 'sine', peak: 0.17, dest: o });
      for (let i = 0; i < 5; i++) this.noiseBurst({ t0: 0.06 + i * 0.045 + this.rand() * 0.02, freq: this.vary(1500, 0.4), q: 5, dur: 0.03, peak: 0.07, dest: o });
    }
  }

  // The great bird (src/journey.js). Its call: two low, round hoots, the second higher.
  birdCall() {
    if (!this.ready() || !this.voice('birdCall', 1, 1)) return;
    const o = this.out({ wet: 0.5, gain: 1.6 });
    for (const [t0, f, dur] of [[0, 392, 0.34], [0.42, 494, 0.5]]) {
      this.tone({ t0, freq: f * 0.94, to: f, dur, type: 'sine', peak: 0.2, attack: 0.05, dest: o });
      this.tone({ t0, freq: f * 1.88, to: f * 2, dur: dur * 0.8, type: 'sine', peak: 0.035, attack: 0.06, dest: o });
      this.noiseBurst({ t0, freq: f * 2.2, q: 2, dur: dur * 0.6, peak: 0.02, attack: 0.08, dest: o });
    }
  }

  // One beat of its wings: a soft push of air.
  wing(pos = null) {
    if (!this.ready() || !this.voice('wing', 2, 0.2)) return;
    const o = this.out({ pos, wet: 0.2, gain: 1.5, floor: 0.7 });
    this.noiseBurst({ freq: 300, sweepTo: 150, q: 0.7, dur: 0.24, peak: 0.24, attack: 0.05, type: 'lowpass', dest: o });
    this.noiseBurst({ t0: 0.02, freq: 900, sweepTo: 420, q: 0.9, dur: 0.16, peak: 0.06, attack: 0.04, dest: o });
  }

  spit(pos = null) {
    if (!this.ready() || !this.voice('spit', 3, 0.15)) return;
    const o = this.out({ pos, gain: 1.8, floor: 0.55 });
    this.noiseBurst({ freq: 1400, sweepTo: 600, q: 2, dur: 0.08, peak: 0.16, dest: o });
    this.tone({ freq: 520, to: 240, dur: 0.07, type: 'sine', peak: 0.09, dest: o });
    this.noiseBurst({ t0: 0.03, freq: 3400, sweepTo: 2200, q: 5, dur: 0.16, peak: 0.05, attack: 0.02, dest: o });
  }

  // ---- Creature tells ------------------------------------------------------------
  // `dur` is how long the creature winds up; the sound rises for that long, so the
  // strike lands where the ear expects it.
  tell(kind, pos = null, dur = 0.5) {
    if (!this.ready() || !SOUND.tells || !this.voice(`tell-${kind}`, kind === 'slime' ? 2 : 3, Math.min(0.5, dur))) return;
    const level = { slime: 0.55, boar: 2.2, beetle: 2.5, charge: 2.4, big: 0.75 }[kind] || 1;
    const o = this.out({ pos, wet: 0.12, gain: SOUND.tells * level, floor: 0.6 });
    const c = this.ctx;
    const t = this.now();
    if (kind === 'slime') {
      // Wet: a gulp that slides up as the slime crouches.
      const f = this.vary(210, 0.1);
      this.tone({ freq: f, to: f * 2.6, dur, type: 'sine', peak: 0.12, attack: 0, shape: 'rise', dest: o });
      this.tone({ freq: f * 2, to: f * 5, dur, type: 'triangle', peak: 0.05, attack: 0, shape: 'rise', dest: o });
      this.noiseBurst({ freq: 800, sweepTo: 2200, q: 6, dur, peak: 0.08, attack: 0, shape: 'rise', dest: o });
    } else if (kind === 'golem') {
      // Stone: a grind that swells while the arms go up.
      this.noiseBurst({ freq: 160, sweepTo: 420, q: 1.4, dur, peak: 0.3, attack: 0, shape: 'rise', dest: o });
      this.tone({ freq: 55, to: 92, dur, type: 'sawtooth', peak: 0.06, attack: 0, shape: 'rise', dest: o });
      for (let i = 0; i < 6; i++) this.noiseBurst({ t0: (dur * (i + this.rand() * 0.5)) / 6.5, freq: this.vary(560, 0.3), q: 6, dur: 0.035, peak: 0.07 + 0.03 * i, dest: o });
    } else if (kind === 'spitter') {
      // Air: the hood filling with a breath.
      this.noiseBurst({ freq: 1100, sweepTo: 4200, q: 2.4, dur, peak: 0.2, attack: 0, shape: 'rise', dest: o });
      this.tone({ freq: 620, to: 1250, dur, type: 'sine', peak: 0.03, attack: 0, shape: 'rise', dest: o });
    } else if (kind === 'boar') {
      // Snorts that climb while it paws the ground.
      const n = Math.max(2, Math.round(dur / 0.2));
      for (let i = 0; i < n; i++) {
        const lvl = 0.6 + (0.4 * i) / Math.max(1, n - 1);
        this.noiseBurst({ t0: (i * dur) / n, freq: this.vary(560 + i * 90, 0.08), sweepTo: 330, q: 2.6, dur: 0.11, peak: 0.24 * lvl, attack: 0.015, dest: o });
        this.tone({ t0: (i * dur) / n, freq: this.vary(150 + i * 25, 0.05), to: 105, dur: 0.1, type: 'sawtooth', peak: 0.05 * lvl, attack: 0.01, dest: o });
      }
    } else if (kind === 'beetle') {
      // Chitter: clicks that speed up.
      let at = 0;
      for (let i = 0; at < dur && i < 14; i++) {
        this.noiseBurst({ t0: at, freq: this.vary(2300 + i * 90, 0.06), q: 7, dur: 0.018, peak: 0.16 + i * 0.012, attack: 0.001, dest: o });
        this.tone({ t0: at, freq: this.vary(880 + i * 30, 0.04), dur: 0.02, type: 'square', peak: 0.025, dest: o });
        at += Math.max(0.025, 0.085 * Math.pow(0.86, i));
      }
    } else if (kind === 'charge') {
      // The boar goes: hooves and wind.
      this.noiseBurst({ freq: 380, sweepTo: 1500, q: 0.9, dur: 0.22, peak: 0.2, attack: 0.03, dest: o });
      for (let i = 0; i < 4; i++) this.noiseBurst({ t0: i * 0.07, freq: 220, q: 1.2, dur: 0.05, peak: 0.2, type: 'lowpass', dest: o });
    } else {
      // A guardian: low enough to feel, rising through the whole wind-up.
      const d = Math.max(0.35, dur);
      const o1 = c.createOscillator();
      const o2 = c.createOscillator();
      o1.type = 'sawtooth';
      o2.type = 'sawtooth';
      o1.frequency.setValueAtTime(46, t);
      o1.frequency.exponentialRampToValueAtTime(88, t + d);
      o2.frequency.setValueAtTime(46.6, t);
      o2.frequency.exponentialRampToValueAtTime(132, t + d);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(180, t);
      lp.frequency.exponentialRampToValueAtTime(900, t + d);
      const g = c.createGain();
      g.gain.value = 0;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.02, t + 0.03);
      g.gain.linearRampToValueAtTime(0.11, t + d);
      g.gain.setTargetAtTime(0, t + d, 0.03);
      o1.connect(lp);
      o2.connect(lp);
      lp.connect(g).connect(o);
      o1.start(t);
      o2.start(t);
      o1.stop(t + d + 0.2);
      o2.stop(t + d + 0.2);
      this.noiseBurst({ freq: 200, sweepTo: 700, q: 1, dur: d, peak: 0.1, attack: 0, shape: 'rise', dest: o });
      this.duck(3, d * 0.8, 0.3);
    }
  }

  // ---- Party, loot, screens -----------------------------------------------------
  // A hunter goes down: the floor drops out.
  down() {
    if (!this.ready() || !this.voice('down', 1, 0.8)) return;
    const o = this.out({ wet: 0.4 });
    [392, 311, 233].forEach((f, i) => this.tone({ t0: i * 0.11, freq: f, to: f * 0.94, dur: 0.3, type: 'triangle', peak: 0.1, dest: o }));
    this.tone({ t0: 0.3, freq: 82, to: 41, dur: 0.6, type: 'sine', peak: 0.14, dest: o });
    this.noiseBurst({ t0: 0.3, freq: 300, q: 0.7, dur: 0.3, peak: 0.1, type: 'lowpass', dest: o });
    this.duck(7, 0.6, 0.6);
  }

  // Back on your feet: a rising run of cool bells.
  revive() {
    if (!this.ready() || !this.voice('revive', 1, 0.8)) return;
    const o = this.out({ wet: 0.45 });
    [587, 740, 880, 1175].forEach((f, i) => {
      this.tone({ t0: i * 0.075, freq: f, dur: 0.5, type: 'sine', peak: 0.075, dest: o });
      this.tone({ t0: i * 0.075, freq: f * 2, dur: 0.18, type: 'sine', peak: 0.02, dest: o });
    });
    this.noiseBurst({ freq: 600, sweepTo: 4000, q: 0.8, dur: 0.4, peak: 0.04, attack: 0.25, dest: o });
  }

  heal() {
    if (!this.ready() || !this.voice('heal', 1, 0.5)) return;
    const o = this.out({ wet: 0.4 });
    this.tone({ freq: 880, dur: 0.3, type: 'sine', peak: 0.04, attack: 0.02, dest: o });
    this.tone({ t0: 0.09, freq: 1175, dur: 0.36, type: 'sine', peak: 0.035, attack: 0.02, dest: o });
  }

  // A chest opens: the lid, then what is inside catching the light.
  chest() {
    if (!this.ready() || !this.voice('chest', 1, 0.8)) return;
    const o = this.out({ wet: 0.4 });
    this.noiseBurst({ freq: 420, sweepTo: 700, q: 6, dur: 0.22, peak: 0.1, attack: 0.05, dest: o });
    this.tone({ t0: 0.2, freq: 150, to: 95, dur: 0.12, type: 'triangle', peak: 0.16, dest: o });
    this.noiseBurst({ t0: 0.2, freq: 500, q: 1, dur: 0.07, peak: 0.1, type: 'lowpass', dest: o });
    [784, 988, 1175, 1568].forEach((f, i) => this.tone({ t0: 0.3 + i * 0.06, freq: f, dur: 0.45, type: 'sine', peak: 0.045, dest: o }));
    this.duck(4, 0.5, 0.5);
  }

  // An item taken. `rarity` 0 to 3 (common to legendary): rarer rings higher and longer.
  loot(rarity = 0) {
    if (!this.ready() || !this.voice('loot', 2, 0.25)) return;
    const o = this.out({ wet: 0.35 });
    const notes = [[880, 1319], [880, 1319, 1760], [988, 1319, 1976, 2637], [1047, 1568, 2093, 2637, 3136]][Math.max(0, Math.min(3, rarity | 0))];
    notes.forEach((f, i) => {
      this.tone({ t0: i * 0.055, freq: f, dur: 0.3 + 0.1 * rarity, type: 'sine', peak: 0.055, dest: o });
      this.tone({ t0: i * 0.055, freq: f * 2.76, dur: 0.06, type: 'sine', peak: 0.012, dest: o });
    });
    this.tone({ freq: 196, to: 150, dur: 0.08, type: 'triangle', peak: 0.08, dest: o });
  }

  // Menus: 'move' the highlight or the pointer reaching a button, 'click' a press,
  // 'open' and 'close' a screen.
  ui(kind = 'click') {
    if (!this.ready() || !this.voice(`ui-${kind}`, 1, kind === 'move' ? 0.05 : 0.1)) return;
    if (kind === 'move') {
      this.tone({ freq: 1500, to: 1350, dur: 0.03, type: 'triangle', peak: 0.035 });
    } else if (kind === 'open' || kind === 'close') {
      const up = kind === 'open';
      this.noiseBurst({ freq: up ? 500 : 1100, sweepTo: up ? 1100 : 500, q: 1.2, dur: 0.12, peak: 0.08, attack: 0.02 });
      this.tone({ freq: up ? 392 : 523, to: up ? 523 : 392, dur: 0.09, type: 'triangle', peak: 0.08 });
    } else {
      this.tone({ freq: 660, to: 600, dur: 0.05, type: 'triangle', peak: 0.07 });
      this.tone({ freq: 1320, dur: 0.025, type: 'sine', peak: 0.025 });
      this.noiseBurst({ freq: 2400, q: 3, dur: 0.015, peak: 0.035 });
    }
  }

  // ---- Ambience ------------------------------------------------------------------
  // One bird phrase, somewhere in the trees. Kept away from fights (src/soundscape.js).
  bird(pan = 0) {
    if (!this.ready() || !SOUND.ambience || !this.voice('bird', 2, 0.6)) return;
    const c = this.ctx;
    const g = c.createGain();
    g.gain.value = 0.6 * SOUND.ambience;
    const p = c.createStereoPanner ? c.createStereoPanner() : null;
    if (p) {
      p.pan.value = pan;
      g.connect(p);
      p.connect(this.sfxIn);
      p.connect(this.sfxWet);
    } else g.connect(this.sfxIn);
    const kind = Math.floor(this.rand() * 3);
    const base = this.vary(kind === 0 ? 2600 : kind === 1 ? 3300 : 2100, 0.12);
    const n = kind === 2 ? 2 : 3 + Math.floor(this.rand() * 3);
    for (let i = 0; i < n; i++) {
      const t0 = i * (kind === 1 ? 0.07 : 0.13) + this.rand() * 0.02;
      const f = base * (kind === 0 ? 1 + 0.08 * (i % 2) : kind === 1 ? 1 - 0.03 * i : 1);
      this.tone({ t0, freq: f, to: f * (kind === 2 ? 0.72 : 1.22), dur: kind === 2 ? 0.2 : 0.06, type: 'sine', peak: 0.04, attack: 0.012, dest: g });
    }
  }
}

export { midiHz };
