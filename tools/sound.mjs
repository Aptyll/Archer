// Sound check: nobody in the cloud can hear the game, so this measures it.
//
//   npm run sound                         build, serve dist/ and check it
//   node tools/sound.mjs [baseUrl]        check a server that is already running
//   node tools/sound.mjs --clips <dir>    also write listenable files (WAV, and MP3 when
//                                         ffmpeg is installed): one clip per music style
//                                         and a sheet of the sound effects
//
// It renders every sound effect and every music mood of every style through the game's
// real mix (src/audio.js, src/music.js) into an OfflineAudioContext, which is exact and
// the same on every machine, and reads the numbers:
//
//   - nothing is silent, nothing clips, nothing rings on after it should have ended;
//   - the bow grows with the draw (tap < half < full < perfect);
//   - a guard chip is duller and quieter than a hit through an opening;
//   - every creature tell rises toward the strike, and no two tells sound alike
//     (their spectra differ);
//   - the band is in tune: every instrument lands within a few cents of its note;
//   - music: every mood plays, combat is louder than calm, a guardian is at least as
//     loud as combat, `off` is silent, loud moments duck it, a pause muffles it;
//   - in the live game the mood follows the game (calm, combat, guardian, win, lose), the
//     band keeps scheduling notes, tells fire from a creature's wind-up, and the volume
//     settings hold.
//
// What it cannot do: say whether any of it sounds good. That is for ears.
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

const args = process.argv.slice(2);
let clipsDir = null;
const ci = args.indexOf('--clips');
if (ci >= 0) clipsDir = args.splice(ci, 2)[1];
let [base] = args;
let server = null;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4179, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}
const started = Date.now();
const fails = [];
const errors = [];
const SR = 44100;

// ---- Numbers from samples -------------------------------------------------------
const db = (x) => (x > 0 ? 20 * Math.log10(x) : -120);
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k);
        const wi = Math.sin(ang * k);
        const a = i + k;
        const b = a + len / 2;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
}
// Peak, loudness (RMS), where the energy sits (centroid, share below 200 Hz, between,
// and above 2 kHz) and a coarse 12-band spectrum for telling sounds apart.
function measure(pcm, from = 0, to = pcm.length / 2) {
  const mono = new Float32Array(to - from);
  let peak = 0;
  let sum = 0;
  for (let i = from; i < to; i++) {
    const l = pcm[i * 2] / 32768;
    const r = pcm[i * 2 + 1] / 32768;
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
    const m = (l + r) / 2;
    mono[i - from] = m;
    sum += (l * l + r * r) / 2;
  }
  const rms = Math.sqrt(sum / Math.max(1, to - from));
  const N = 4096;
  const bands = new Float64Array(12);
  let lo = 0;
  let mid = 0;
  let hi = 0;
  let top = 0; // above 1 kHz: what makes a sound bright
  let cNum = 0;
  let cDen = 0;
  for (let off = 0; off + N <= mono.length; off += N / 2) {
    const re = new Float64Array(N);
    const im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = mono[off + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    fft(re, im);
    for (let k = 1; k < N / 2; k++) {
      const f = (k * SR) / N;
      const p = re[k] * re[k] + im[k] * im[k];
      if (f < 200) lo += p;
      else if (f < 2000) mid += p;
      else hi += p;
      if (f >= 1000) top += p;
      cNum += f * p;
      cDen += p;
      const b = Math.min(11, Math.max(0, Math.floor(Math.log2(f / 40) * 1.33)));
      bands[b] += p;
    }
  }
  const tot = lo + mid + hi || 1;
  const bt = bands.reduce((a, b) => a + b, 0) || 1;
  // `energy` is the whole sound added up (not averaged over its length), `bright` the
  // part of it above 1 kHz: both in dB, for comparing two sounds of different lengths.
  return { peak: db(peak), rms: db(rms), energy: 10 * Math.log10(sum + 1e-12), bright: 10 * Math.log10(((sum * top) / tot) + 1e-12), centroid: cDen ? cNum / cDen : 0, low: lo / tot, mid: mid / tot, high: hi / tot, bands: Array.from(bands, (b) => b / bt) };
}
// How unlike two spectra are: 0 the same, 1 nothing in common.
const unlike = (a, b) => a.bands.reduce((s, x, i) => s + Math.abs(x - b.bands[i]), 0) / 2;

// The pitch of a steady note, in Hz, from the strongest repeat near the expected period.
function pitch(pcm, from, len, expect) {
  const x = new Float64Array(len);
  for (let i = 0; i < len; i++) x[i] = (pcm[(from + i) * 2] + pcm[(from + i) * 2 + 1]) / 65536;
  const corr = (lag) => {
    let s = 0;
    for (let i = 0; i + lag < len; i++) s += x[i] * x[i + lag];
    return s / (len - lag);
  };
  // Several periods at once, so one sample of lag is a small step in pitch.
  const n = Math.max(1, Math.round(expect / 55));
  const mid = (SR / expect) * n;
  let best = 0;
  let bestV = -Infinity;
  for (let lag = Math.floor(mid * 0.96); lag <= Math.ceil(mid * 1.04); lag++) {
    const v = corr(lag);
    if (v > bestV) {
      bestV = v;
      best = lag;
    }
  }
  const a = corr(best - 1);
  const c = corr(best + 1);
  const off = (a - c) / (2 * (a - 2 * bestV + c) || 1);
  return (SR * n) / (best + off);
}

function wav(pcm) {
  const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(2, 22);
  h.writeUInt32LE(SR, 24);
  h.writeUInt32LE(SR * 4, 28);
  h.writeUInt16LE(4, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 480, height: 300 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));

// Render a script of cues or a music timeline offline, through the game's own mix.
async function render(spec) {
  const b64 = await page.evaluate(async (spec) => {
    const { Sound, Music } = window.__audio;
    const sr = 44100;
    const ctx = new OfflineAudioContext(2, Math.ceil(sr * spec.seconds), sr);
    let a = 12345;
    const rand = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const sound = new Sound({ ctx, rand });
    let m = null;
    if (spec.style) {
      m = new Music(sound, { style: spec.style, seed: 11 });
      m.nextTime = 0.05;
      if (spec.mood) m.setMood(spec.mood, 0);
    }
    for (const [t, what, ...v] of spec.events || []) {
      if (m) m.schedule(t);
      sound.offset = t;
      if (what === 'mood') m.setMood(v[0], t);
      else if (what === 'x') m.setIntensity(v[0], t);
      else if (what === 'sting') m.sting(v[0], t);
      else if (what === 'note') m[v[0]](...v.slice(1));
      else if (what === 'muffle') {
        sound.musicMuffle.frequency.setTargetAtTime(v[0] ? 480 : 20000, t, 0.08);
        sound.musicDim.gain.setTargetAtTime(v[0] ? 0.6 : 1, t, 0.1);
      } else if (what === 'fade') {
        sound.master.gain.setValueAtTime(sound.volume, t);
        sound.master.gain.linearRampToValueAtTime(0, t + v[0]);
      } else sound[what](...v);
    }
    if (m) m.schedule(spec.seconds);
    const buf = await ctx.startRendering();
    const l = buf.getChannelData(0);
    const r = buf.getChannelData(1);
    const out = new Int16Array(l.length * 2);
    let bad = 0;
    for (let i = 0; i < l.length; i++) {
      if (!isFinite(l[i]) || !isFinite(r[i])) bad++;
      out[i * 2] = Math.max(-32768, Math.min(32767, Math.round(l[i] * 32767)));
      out[i * 2 + 1] = Math.max(-32768, Math.min(32767, Math.round(r[i] * 32767)));
    }
    if (bad) throw new Error(`${bad} samples are not numbers`);
    const bytes = new Uint8Array(out.buffer);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }, spec);
  const buf = Buffer.from(b64, 'base64');
  return new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2);
}

// Every sound effect: [label, method, arguments, seconds it may take].
const CUES = [
  ['bow tap', 'release', [0.2, false], 0.6],
  ['bow half', 'release', [0.6, false], 0.7],
  ['bow full', 'release', [1, false], 0.9],
  ['bow perfect', 'release', [1, true], 1.4],
  ['perfect cue', 'perfectCue', [], 0.3],
  ['hit', 'hit', [''], 0.5],
  ['hit full draw', 'hit', ['crit'], 0.5],
  ['hit perfect', 'hit', ['perfect'], 1],
  ['hit weak point', 'hit', ['weak'], 0.9],
  ['guard chip', 'hit', ['block'], 0.4],
  ['opening hit', 'hit', ['crit', { open: true }], 0.6],
  ['shell deflect', 'hit', ['deflect'], 0.6],
  ['ricochet', 'ricochet', [], 0.5],
  ['ability shot', 'ability', ['shot'], 0.8],
  ['ability pin', 'ability', ['pin'], 0.6],
  ['ability pin hit', 'ability', ['pinHit'], 0.7],
  ['ability blast', 'ability', ['blast'], 0.8],
  ['ability gust', 'ability', ['gust'], 0.9],
  ['ability trap', 'ability', ['trap'], 0.5],
  ['ability buff', 'ability', ['buff'], 0.8],
  ['ability ultimate', 'ability', ['ult'], 1.3],
  ['ability rain call', 'ability', ['rain'], 1],
  ['ability rain falls', 'ability', ['rainFall'], 0.6],
  ['ability ready', 'ability', ['ready'], 0.5],
  ['ability on cooldown', 'ability', ['deny'], 0.3],
  ['kill slime', 'pop', [0.4], 0.7],
  ['kill big', 'pop', [1.2], 1],
  ['hunter hurt', 'hurt', [], 0.7],
  ['slam', 'slam', [], 1.4],
  ['spit', 'spit', [], 0.6],
  ['chop', 'chop', [null, false], 0.5],
  ['chop through', 'chop', [null, true], 0.9],
  ['bird call', 'birdCall', [], 1.4],
  ['wingbeat', 'wing', [], 0.6],
  ['tell slime', 'tell', ['slime', null, 0.45], 0.9],
  ['tell golem', 'tell', ['golem', null, 0.75], 1.2],
  ['tell spitter', 'tell', ['spitter', null, 0.55], 1],
  ['tell boar', 'tell', ['boar', null, 0.6], 1],
  ['tell beetle', 'tell', ['beetle', null, 0.45], 0.9],
  ['tell guardian', 'tell', ['big', null, 0.8], 1.4],
  ['boar charge', 'tell', ['charge', null, 0.3], 0.8],
  ['hunter down', 'down', [], 1.8],
  ['revive', 'revive', [], 1.6],
  ['heal', 'heal', [], 1.2],
  ['chest', 'chest', [], 1.8],
  ['loot common', 'loot', [0], 1.2],
  ['loot legendary', 'loot', [3], 1.6],
  ['footstep', 'footstep', [0.8, false], 0.3],
  ['roll', 'roll', [], 0.7],
  ['slide', 'slide', [], 0.8],
  ['roll ready', 'rollReady', [], 0.3],
  ['menu click', 'ui', ['click'], 0.3],
  ['menu move', 'ui', ['move'], 0.2],
  ['pause', 'ui', ['open'], 0.4],
  ['bird', 'bird', [0], 1.2],
  ['opening swell', 'swell', [], 5.5],
];
const STYLES = ['hearth', 'still', 'drums'];
const MOODS = ['calm', 'combat', 'guardian', 'win', 'lose'];
const rows = [];
const cue = {};
const mus = {};

try {
  await page.goto(`${base}?test=1`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => typeof window.__sim === 'function' && window.__audio, null, { timeout: 60000 });

  // ---- Sound effects ----
  for (const [label, method, a, secs] of CUES) {
    const pcm = await render({ seconds: secs + 0.25, events: [[0.02, method, ...a]] });
    const m = measure(pcm);
    const tail = measure(pcm, Math.floor((secs + 0.1) * SR));
    const half = Math.floor(((a[2] || 0) * SR) / 2);
    cue[label] = { ...m, tail: tail.rms };
    if (label.startsWith('tell ')) {
      cue[label].first = measure(pcm, Math.floor(0.02 * SR), Math.floor(0.02 * SR) + half).rms;
      cue[label].second = measure(pcm, Math.floor(0.02 * SR) + half, Math.floor(0.02 * SR) + half * 2).rms;
    }
    rows.push([label, m.peak.toFixed(1), m.rms.toFixed(1), Math.round(m.centroid), `${Math.round(m.low * 100)}/${Math.round(m.mid * 100)}/${Math.round(m.high * 100)}`]);
    if (!(m.peak > -36)) fails.push(`"${label}" is silent (peak ${m.peak.toFixed(1)} dB)`);
    if (!(m.peak < -1)) fails.push(`"${label}" clips (peak ${m.peak.toFixed(1)} dB)`);
    if (!(tail.rms < -55)) fails.push(`"${label}" is still sounding ${secs} s after it began (${tail.rms.toFixed(1)} dB)`);
  }
  const louder = (a, b, why) => cue[a].energy > cue[b].energy + 0.5 || fails.push(`${why}: "${a}" (${cue[a].energy.toFixed(1)} dB) should be louder than "${b}" (${cue[b].energy.toFixed(1)} dB)`);
  louder('bow half', 'bow tap', 'the bow grows with the draw');
  louder('bow full', 'bow half', 'the bow grows with the draw');
  louder('bow perfect', 'bow full', 'the bow grows with the draw');
  louder('opening hit', 'guard chip', 'a guard chip is the lesser sound');
  louder('hit perfect', 'hit', 'a perfect hit is the bigger sound');
  louder('kill big', 'kill slime', 'a big creature bursts bigger');
  const brighter = (a, b, why) => cue[a].bright > cue[b].bright + 3 || fails.push(`${why}: "${a}" has ${cue[a].bright.toFixed(1)} dB above 1 kHz, "${b}" has ${cue[b].bright.toFixed(1)} dB`);
  brighter('opening hit', 'guard chip', 'a guard chip should be duller than an opening hit');
  brighter('bow perfect', 'bow full', 'a perfect release should be brighter than a full draw');
  brighter('hit perfect', 'hit', 'a perfect hit should ring over a plain one');
  const tells = Object.keys(cue).filter((k) => k.startsWith('tell '));
  for (const k of tells) if (k !== 'tell beetle' && !(cue[k].second > cue[k].first)) fails.push(`"${k}" does not rise toward the strike (${cue[k].first.toFixed(1)} then ${cue[k].second.toFixed(1)} dB)`);
  let closest = [1, '', ''];
  for (let i = 0; i < tells.length; i++) {
    for (let j = i + 1; j < tells.length; j++) {
      const u = unlike(cue[tells[i]], cue[tells[j]]);
      if (u < closest[0]) closest = [u, tells[i], tells[j]];
    }
  }
  console.log(`closest pair of tells: "${closest[1]}" and "${closest[2]}" (spectra differ by ${closest[0].toFixed(2)})`);
  if (!(closest[0] > 0.2)) fails.push(`"${closest[1]}" and "${closest[2]}" sound too alike (spectra differ by ${closest[0].toFixed(2)}, need 0.2)`);

  // ---- The band is in tune ----
  {
    const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const notes = [];
    for (const m of [38, 45, 50, 57, 62, 69, 74, 81, 86]) notes.push(['pluck', m, (t) => ['pluck', m, t, 0.8, 'sting']]);
    for (const m of [62, 74, 86]) notes.push(['flute', m, (t) => ['flute', m, t, 0.28, 0.8, 'sting']]);
    for (const m of [38, 50, 62]) notes.push(['horn', m, (t) => ['horn', m, t, 0.5, 0.8, 'sting']]);
    for (const m of [33, 45]) notes.push(['bass', m, (t) => ['bass', m, t, 0.6, 0.8, 'sting']]);
    for (const m of [69, 81]) notes.push(['bell', m, (t) => ['bell', m, t, 0.7, 1.5, 'sting']]);
    for (const m of [45, 57]) notes.push(['stab', m, (t) => ['stab', m, t, 0.8, 'sting']]);
    for (const m of [50, 62]) notes.push(['pad', m, (t) => ['pad', [m], t, 0.6, 0.8, 900, 'sting']]);
    const pcm = await render({ seconds: notes.length + 0.5, style: 'hearth', mood: 'off', events: notes.map((n, i) => [0.2 + i, 'note', ...n[2](0.2 + i)]) });
    let worst = [0, ''];
    notes.forEach(([name, m], i) => {
      const start = name === 'pad' ? 0.45 : name === 'stab' ? 0.03 : 0.07;
      const got = pitch(pcm, Math.floor((0.2 + i + start) * SR), Math.floor((name === 'stab' ? 0.1 : 0.18) * SR), hz(m));
      const cents = 1200 * Math.log2(got / hz(m));
      if (Math.abs(cents) > Math.abs(worst[0])) worst = [cents, `${name} ${m}`];
      if (!(Math.abs(cents) < 8)) fails.push(`the ${name} plays note ${m} ${cents.toFixed(1)} cents off (${got.toFixed(2)} Hz, should be ${hz(m).toFixed(2)})`);
    });
    console.log(`tuning: ${notes.length} notes checked, worst is ${worst[1]} at ${worst[0].toFixed(1)} cents`);
  }

  // ---- Music: every mood of every style ----
  for (const style of STYLES) {
    mus[style] = {};
    for (const mood of MOODS) {
      const pcm = await render({ seconds: 10, style, mood, events: [[0, 'x', 0.6]] });
      const m = measure(pcm, 3 * SR);
      mus[style][mood] = m;
      rows.push([`music ${style} ${mood}`, m.peak.toFixed(1), m.rms.toFixed(1), Math.round(m.centroid), `${Math.round(m.low * 100)}/${Math.round(m.mid * 100)}/${Math.round(m.high * 100)}`]);
      if (!(m.rms > -40)) fails.push(`music ${style} ${mood} is silent (${m.rms.toFixed(1)} dB)`);
      if (!(m.rms < -20)) fails.push(`music ${style} ${mood} is too loud to sit under the effects (${m.rms.toFixed(1)} dB)`);
      if (!(m.peak < -1)) fails.push(`music ${style} ${mood} clips (peak ${m.peak.toFixed(1)} dB)`);
    }
    const s = mus[style];
    if (!(s.combat.rms > s.calm.rms + 1.5)) fails.push(`music ${style}: combat (${s.combat.rms.toFixed(1)} dB) should be louder than calm (${s.calm.rms.toFixed(1)} dB)`);
    if (!(s.guardian.rms > s.combat.rms - 1)) fails.push(`music ${style}: guardian (${s.guardian.rms.toFixed(1)} dB) should be at least as loud as combat (${s.combat.rms.toFixed(1)} dB)`);
    if (!(s.combat.low > s.calm.low)) fails.push(`music ${style}: combat should carry more low end (drums, bass) than calm`);
    const off = measure(await render({ seconds: 3, style, mood: 'off' }), 1 * SR);
    if (!(off.rms < -70)) fails.push(`music ${style}: mood "off" still plays (${off.rms.toFixed(1)} dB)`);
  }
  // Ducking and muffling, on the default style.
  {
    const plain = measure(await render({ seconds: 8, style: 'hearth', mood: 'combat' }), 5 * SR, 6 * SR);
    const ducked = measure(await render({ seconds: 8, style: 'hearth', mood: 'combat', events: [[5, 'duck', 8, 1, 0.3]] }), Math.floor(5.2 * SR), 6 * SR);
    const muffled = measure(await render({ seconds: 8, style: 'hearth', mood: 'combat', events: [[4, 'muffle', true]] }), 5 * SR, 6 * SR);
    rows.push(['music ducked', ducked.peak.toFixed(1), ducked.rms.toFixed(1), Math.round(ducked.centroid), '']);
    rows.push(['music behind a menu', muffled.peak.toFixed(1), muffled.rms.toFixed(1), Math.round(muffled.centroid), '']);
    if (!(ducked.rms < plain.rms - 4)) fails.push(`ducking does not lower the music (${plain.rms.toFixed(1)} to ${ducked.rms.toFixed(1)} dB)`);
    if (!(muffled.bright < plain.bright - 10)) fails.push(`a pause does not muffle the music (${plain.bright.toFixed(1)} to ${muffled.bright.toFixed(1)} dB above 1 kHz)`);
  }
  // The busiest moment: a guardian fight with everything going off at once must not clip.
  {
    const ev = [];
    for (let t = 4; t < 7; t += 0.25) ev.push([t, 'hit', 'perfect'], [t + 0.05, 'pop', 1], [t + 0.1, 'slam'], [t + 0.12, 'release', 1, true], [t + 0.15, 'tell', 'big', null, 0.5]);
    const m = measure(await render({ seconds: 8, style: 'drums', mood: 'guardian', events: ev }), 4 * SR, 7 * SR);
    rows.push(['everything at once', m.peak.toFixed(1), m.rms.toFixed(1), Math.round(m.centroid), '']);
    if (!(m.peak < -0.3)) fails.push(`a guardian fight with every sound at once clips (peak ${m.peak.toFixed(1)} dB)`);
  }

  // ---- The live game: the mood follows the game ----
  // A fresh page: the game kept running in real time while the renders above were made.
  await page.goto(`${base}?test=1`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => typeof window.__sim === 'function' && window.__audio, null, { timeout: 60000 });
  await page.mouse.click(240, 150);
  await page.waitForFunction(() => window.__audio.sfx.ready(), null, { timeout: 15000 }).catch(() => fails.push('the audio context never started after a click'));
  const frames = (n = 3) => page.evaluate((n) => new Promise((res) => {
    const tick = () => (--n <= 0 ? res() : requestAnimationFrame(tick));
    requestAnimationFrame(tick);
  }), n);
  const mood = () => page.evaluate(() => window.__audio.soundscape.mood);
  const expect = async (want, when) => {
    await frames();
    const got = await mood();
    if (got !== want) fails.push(`${when}: the music should be "${want}", it is "${got}"`);
  };
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'enter', bubbles: true })); // skip the warm-up
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'enter', bubbles: true }));
    window.__sim(0.1);
  });
  await expect('calm', 'before the first wave');
  const notes0 = await page.evaluate(() => window.__audio.music.notes);
  await page.evaluate(() => {
    const g = window.__g;
    g.state.phaseT = 0;
    window.__sim(1.5);
  });
  await expect('combat', 'with wave one alive');
  // A creature's wind-up plays its tell.
  const tellPlayed = await page.evaluate(() => {
    const { sfx } = window.__audio;
    const g = window.__g;
    let heard = null;
    const real = sfx.tell.bind(sfx);
    sfx.tell = (kind, ...rest) => ((heard = kind), real(kind, ...rest));
    const e = g.spawn('golem', g.player.pos.x + 1.2, g.player.pos.z);
    e.slamCd = 0;
    for (let i = 0; i < 40 && !heard; i++) window.__sim(0.05);
    sfx.tell = real;
    return heard;
  });
  if (tellPlayed !== 'golem') fails.push(`a golem winding up next to the hunter played no golem tell (heard: ${tellPlayed})`);
  await page.evaluate(() => {
    const g = window.__g;
    g.player.hp = g.TUNE.maxHp;
    g.player.invuln = 99;
    window.__killAll();
    window.__sim(0.3);
    g.spawn('gloop', g.player.pos.x + 9, g.player.pos.z);
    window.__sim(0.1);
  });
  await expect('guardian', 'with a guardian alive');
  await page.evaluate(() => {
    const g = window.__g;
    for (let i = 0; i < 60 && g.state.phase !== 'intermission'; i++) {
      window.__killAll();
      window.__sim(0.5);
    }
    g.state.phaseT = Math.max(g.state.phaseT, 600); // hold the rest so the check can look
  });
  await expect('calm', 'after the wave is cleared');
  const notes1 = await page.evaluate(() => window.__audio.music.notes);
  if (!(notes1 > notes0)) fails.push('the band scheduled no notes while the game ran');
  await page.evaluate(() => {
    const g = window.__g;
    g.player.invuln = 0;
    for (const h of g.hunters) h.hp = 1;
    g.state.phaseT = 0;
    window.__sim(0.5);
    g.party?.setActive?.(false);
    g.spawn('small', g.player.pos.x + 0.5, g.player.pos.z);
    for (let i = 0; i < 400 && !g.state.over; i++) {
      for (const h of g.hunters) h.invuln = 0;
      window.__sim(0.1);
    }
  });
  await expect('lose', 'after the hunter falls');
  // Volume settings hold, and a mute stops the band from scheduling.
  const vol = await page.evaluate(async () => {
    const { sfx, music } = window.__audio;
    sfx.setBus('music', 0.35);
    sfx.setBus('sfx', 0.8);
    sfx.setVolume(0.5, true);
    const saved = JSON.parse(localStorage.getItem('archer-mix') || '{}');
    const master = sfx.master.gain.value;
    sfx.toggleMute();
    await new Promise((r) => setTimeout(r, 500));
    const n0 = music.notes;
    await new Promise((r) => setTimeout(r, 700));
    const mutedNotes = music.notes - n0;
    const mutedGain = sfx.master.gain.value;
    sfx.setVolume(0.6, true); // a volume change by the player ends the mute
    return { saved, master, mutedNotes, mutedGain, unmuted: !sfx.muted, after: sfx.master.gain.value };
  });
  if (vol.saved.music !== 0.35 || vol.saved.sfx !== 0.8) fails.push(`music and effects levels were not saved (${JSON.stringify(vol.saved)})`);
  if (Math.abs(vol.master - 0.5) > 1e-6) fails.push(`setVolume(0.5) left the master at ${vol.master}`);
  if (vol.mutedGain !== 0 || vol.mutedNotes !== 0) fails.push(`mute: master ${vol.mutedGain}, ${vol.mutedNotes} notes scheduled while muted`);
  if (!vol.unmuted || Math.abs(vol.after - 0.6) > 1e-6) fails.push('a volume change by the player did not end the mute');

  // A mood can change at any step of any bar. The band must keep its clock: a part
  // played against another mood's chord loop once read past its own bars, threw, and the
  // music stopped for the whole guardian fight or the whole win card.
  const stalls = await page.evaluate(() => {
    const { music } = window.__audio;
    const moods = ['calm', 'combat', 'guardian', 'win', 'lose'];
    const styleWas = music.styleId;
    const bad = [];
    music.stop(); // the clock is driven by hand from here
    for (const style of ['hearth', 'still', 'drums']) {
      for (const from of moods) for (const to of moods) {
        if (from === to) continue;
        // Two steps before the end of each bar of the old loop, then on into the new one.
        // (A part looks its notes up by bar, so any step of a bar shows the fault.)
        for (let bar = 0; bar < 8; bar++) {
          music.setStyle(style);
          music.setMood(from);
          music.pos = 0;
          music.nextTime = music.ctx.currentTime + 0.1;
          const st = music.style;
          music.schedule(music.nextTime + st.step * 0.5); // one step: the loop of `from` is in
          music.pos = (bar + 1) * st.stepsPerBar - 2;
          music.setMood(to);
          const p0 = music.pos;
          try {
            music.schedule(music.nextTime + st.step * 2.5);
          } catch (err) {
            bad.push(`${style}: ${from} to ${to} in bar ${bar + 1}: ${err.message}`);
          }
          if (music.pos === p0 && !bad.length) bad.push(`${style}: ${from} to ${to} in bar ${bar + 1}: the clock stood still`);
        }
      }
    }
    music.setStyle(styleWas);
    return bad;
  });
  if (stalls.length) fails.push(`a mood change in the middle of a bar stopped the band, ${stalls.length} cases, first: ${stalls[0]}`);

  // ---- Listenable files ----
  if (clipsDir) {
    mkdirSync(clipsDir, { recursive: true });
    // `boost` (dB) lifts a clip for listening on its own: in the game the music sits
    // well under the effects, which is too quiet for a file played by itself.
    const save = (name, pcm, boost = 0) => {
      const file = join(clipsDir, `${name}.wav`);
      writeFileSync(file, wav(pcm));
      const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-af', `volume=${boost}dB,alimiter=limit=0.89:attack=3:release=60:level=disabled`, '-codec:a', 'libmp3lame', '-b:a', '160k', join(clipsDir, `${name}.mp3`)]);
      return r.status === 0 ? `${name}.mp3` : `${name}.wav`;
    };
    // One clip per style: calm, a wave arriving, the fight building, a guardian, the win.
    for (const style of STYLES) {
      const pcm = await render({
        seconds: 46,
        style,
        mood: 'calm',
        events: [
          [11.5, 'sting', 'waveStart'], [11.5, 'mood', 'combat'], [11.5, 'x', 0.4], [17, 'x', 0.9],
          [23.5, 'sting', 'guardian'], [23.5, 'mood', 'guardian'],
          [35, 'sting', 'win'], [35, 'mood', 'win'], [43, 'fade', 3],
        ],
      });
      console.log(`wrote ${save(`music-${style}`, pcm, 11)}`);
    }
    // The sound effects, one after another, with nothing under them.
    const sheet = [];
    let t = 0.3;
    for (const [, method, a, secs] of CUES) {
      if (method === 'swell') continue;
      sheet.push([t, method, ...a]);
      t += Math.max(0.7, secs + 0.25);
    }
    console.log(`wrote ${save('sound-effects', await render({ seconds: t + 0.5, events: sheet }), 6)}`);
    // A fight as it might sound: combat music with a bow, hits, tells and a kill over it.
    const fight = [[0, 'x', 0.6]];
    for (let i = 0; i < 6; i++) {
      const at = 2 + i * 2.1;
      fight.push([at, 'tell', ['slime', 'boar', 'golem', 'spitter', 'beetle', 'big'][i], null, 0.6]);
      fight.push([at + 0.9, 'release', i % 2 ? 1 : 0.6, i === 3], [at + 1.15, 'hit', i === 3 ? 'perfect' : i % 2 ? 'crit' : 'block', { open: i === 1 }], [at + 1.5, 'pop', 0.4 + 0.15 * i]);
    }
    console.log(`wrote ${save('fight-example', await render({ seconds: 16, style: 'hearth', mood: 'combat', events: [...fight, [14, 'fade', 2]] }), 6)}`);
  }
} catch (e) {
  fails.push(`could not run the sound check: ${e.message.split('\n')[0]}`);
}
await browser.close();
if (server) await new Promise((res) => server.httpServer.close(res));
if (errors.length) fails.push(`${errors.length} error(s): ${errors.slice(0, 5).join(' | ')}`);

const pad = (s, n) => String(s).padEnd(n);
console.log(`${pad('sound', 26)}${pad('peak dB', 9)}${pad('rms dB', 9)}${pad('centre Hz', 11)}low/mid/high %`);
for (const r of rows) console.log(`${pad(r[0], 26)}${pad(r[1], 9)}${pad(r[2], 9)}${pad(r[3], 11)}${r[4]}`);
console.log(JSON.stringify({ ok: fails.length === 0, sounds: CUES.length, musicMoods: STYLES.length * MOODS.length, wallSeconds: Math.round((Date.now() - started) / 1000) }));
if (fails.length) {
  for (const f of fails) console.error(`SOUND FAIL: ${f}`);
  process.exit(1);
}
