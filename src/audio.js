// Procedural sound: every cue is synthesized with WebAudio, so there are no
// asset files to load. Each cue has a small voice pool so overlaps never cut
// each other off, and every play gets slight pitch and volume variation.
// Audio starts on the first click or key press (browser autoplay rules).

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('archer-muted') === '1';
    this.voices = new Map();
    this.volume = 0.7;
    const unlock = () => this.init();
    addEventListener('pointerdown', unlock, { once: true });
    addEventListener('keydown', unlock, { once: true });
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(this.ctx.destination);
    // One second of white noise, reused by every noisy cue.
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.creak = null;
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem('archer-muted', this.muted ? '1' : '0');
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
    return this.muted;
  }

  // Master volume, 0 to 1 (Settings). A change made by the player also ends a mute.
  setVolume(v, byPlayer = false) {
    this.volume = Math.min(1, Math.max(0, v));
    if (byPlayer && this.muted && this.volume > 0) {
      this.muted = false;
      localStorage.setItem('archer-muted', '0');
    }
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
  }

  // Claim a voice for a cue; returns false if the pool is full.
  voice(name, max, dur) {
    const n = this.voices.get(name) || 0;
    if (n >= max) return false;
    this.voices.set(name, n + 1);
    setTimeout(() => this.voices.set(name, (this.voices.get(name) || 1) - 1), dur * 1000 + 30);
    return true;
  }

  ready() {
    return this.ctx && this.ctx.state === 'running';
  }

  env(gain, t0, a, peak, d) {
    const g = gain.gain;
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(peak, t0 + a);
    g.exponentialRampToValueAtTime(0.0001, t0 + a + d);
  }

  noiseBurst({ t0 = 0, dur = 0.08, freq = 1200, q = 1, type = 'bandpass', peak = 0.3, attack = 0.004, rate = 1, sweepTo = null, dest = null }) {
    const c = this.ctx;
    const t = c.currentTime + t0;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = rate;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    f.Q.value = q;
    const g = c.createGain();
    this.env(g, t, attack, peak, dur);
    src.connect(f).connect(g).connect(dest || this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + attack + dur + 0.05);
  }

  tone({ t0 = 0, freq = 440, to = null, dur = 0.1, type = 'sine', peak = 0.2, attack = 0.003 }) {
    const c = this.ctx;
    const t = c.currentTime + t0;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = c.createGain();
    this.env(g, t, attack, peak, dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + attack + dur + 0.05);
  }

  // Opening swell: a warm open chord and a breath of air that rise as the camera
  // settles into the play view, then fade. Soft on purpose; it sits under everything.
  swell() {
    if (!this.ctx) return;
    if (this.ctx.state !== 'running') {
      // A context made inside the first click can take a moment to start.
      this.ctx.resume?.().then(() => this.ready() && this.swell()).catch(() => {});
      return;
    }
    if (!this.voice('swell', 1, 4.6)) return;
    const c = this.ctx;
    const t = c.currentTime + 0.02;
    const out = c.createGain();
    // Rise steadily for as long as the camera takes to land, then ring out.
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.2, t + 1.5);
    out.gain.setTargetAtTime(0, t + 1.6, 0.6);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.6;
    lp.frequency.setValueAtTime(260, t);
    lp.frequency.exponentialRampToValueAtTime(2200, t + 1.5);
    lp.frequency.exponentialRampToValueAtTime(700, t + 4.4);
    lp.connect(out).connect(this.master);
    // D2, A2, D3, F#3, A3: an open major chord, each note slightly detuned for width.
    for (const [f, g] of [[73.42, 0.5], [110, 0.7], [146.83, 0.8], [185, 0.45], [220, 0.5]]) {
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

  vary(x, pct = 0.08) {
    return x * (1 + (Math.random() * 2 - 1) * pct);
  }

  // ---- Movement --------------------------------------------------------------
  footstep(speed01, light) {
    if (!this.ready() || !this.voice('step', 4, 0.15)) return;
    // Five grass and leaf variations, pitch +-8%, louder at speed, softer while drawing.
    const v = [
      [900, 1.2], [1300, 1.6], [1700, 1.1], [1100, 2.2], [2100, 1.4],
    ][Math.floor(Math.random() * 5)];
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
      src.connect(f).connect(am).connect(g).connect(this.master);
      const hum = c.createOscillator();
      hum.type = 'sine';
      hum.frequency.value = 196;
      const hg = c.createGain();
      hg.gain.value = 0;
      hum.connect(hg).connect(this.master);
      src.start();
      hum.start();
      this.creak = { src, f, am, g, hum, hg, grain: 0 };
    }
    const k = this.creak;
    if (!k) return;
    if (!active) {
      k.g.gain.setTargetAtTime(0, t, 0.02);
      k.hg.gain.setTargetAtTime(0, t, 0.03);
      const old = k;
      setTimeout(() => {
        old.src.stop();
        old.hum.stop();
      }, 200);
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
    // Soft tick just before the perfect window opens.
    this.tone({ freq: 1800, dur: 0.05, type: 'sine', peak: 0.05 });
  }

  release(power, perfect) {
    if (!this.ready() || !this.voice('release', 4, 0.3)) return;
    this.tone({ freq: this.vary(150 + power * 60, 0.04), to: 90, dur: 0.16, type: 'triangle', peak: 0.12 + power * 0.08 });
    this.noiseBurst({ freq: 2500, sweepTo: 900, q: 1, dur: 0.1, peak: 0.08 + power * 0.06 });
    if (perfect) {
      this.tone({ freq: 1320, dur: 0.25, type: 'sine', peak: 0.06 });
      this.tone({ t0: 0.02, freq: 1980, dur: 0.22, type: 'sine', peak: 0.04 });
    }
  }

  // ---- Combat ------------------------------------------------------------------
  hit(kind) {
    if (!this.ready() || !this.voice('hit', 5, 0.15)) return;
    if (kind === 'block') {
      this.tone({ freq: this.vary(2200), dur: 0.06, type: 'square', peak: 0.03 });
      this.noiseBurst({ freq: 4000, q: 3, dur: 0.04, peak: 0.06 });
      return;
    }
    const heavy = kind === 'perfect' || kind === 'weak';
    this.noiseBurst({ freq: this.vary(heavy ? 500 : 800), q: 1.2, dur: heavy ? 0.12 : 0.07, peak: heavy ? 0.22 : 0.14, type: 'lowpass' });
    this.tone({ freq: this.vary(heavy ? 120 : 180), to: 60, dur: 0.09, type: 'sine', peak: heavy ? 0.2 : 0.1 });
  }

  pop() {
    if (!this.ready() || !this.voice('pop', 4, 0.2)) return;
    this.tone({ freq: this.vary(420, 0.15), to: 900, dur: 0.07, type: 'sine', peak: 0.12 });
    this.noiseBurst({ freq: 1500, q: 0.8, dur: 0.12, peak: 0.1 });
  }

  hurt() {
    if (!this.ready() || !this.voice('hurt', 2, 0.3)) return;
    this.tone({ freq: 220, to: 110, dur: 0.18, type: 'sawtooth', peak: 0.07 });
    this.noiseBurst({ freq: 600, q: 0.8, dur: 0.15, peak: 0.15, type: 'lowpass' });
  }

  slam() {
    if (!this.ready() || !this.voice('slam', 2, 0.5)) return;
    this.tone({ freq: 90, to: 38, dur: 0.4, type: 'sine', peak: 0.35 });
    this.noiseBurst({ freq: 300, q: 0.7, dur: 0.35, peak: 0.25, type: 'lowpass' });
  }

  spit() {
    if (!this.ready() || !this.voice('spit', 3, 0.15)) return;
    this.noiseBurst({ freq: 1400, sweepTo: 600, q: 2, dur: 0.08, peak: 0.08 });
    this.tone({ freq: 500, to: 250, dur: 0.06, type: 'sine', peak: 0.05 });
  }
}
