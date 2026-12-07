import { store } from './store.js';
import { worldOf, stageOf, WORLD_LEN } from './worlds.js';

// The trial: ten waves in the glade. Clearing them clears the tier, and the run then
// goes on into the next world without end (src/worlds.js; Noah, 7 December).
// Difficulty is a ladder of tiers. Clearing a tier's first ten levels unlocks the next
// one, and each tier keeps every earlier rule and adds one of its own. Scores are
// personal bests, kept per tier in the browser.
//
// To add a creature or a guardian, edit the wave table below. Nothing else needs to
// know what a wave holds.

export const WAVE_COUNT = WORLD_LEN; // levels that clear the trial

// Waves 4, 6, 8 and 10 are guardian waves, and Razortusk ambushes wave 9. Every wave is
// a duel: two or three tough creatures, each with its own opening to find (a boar
// skids after a missed charge, a beetle is soft from behind, a golem opens after its
// slam, a spitter while it spits), plus a single pack of four or five slimes that
// harasses while you work. Tough creatures are listed first and arrive in this order;
// slimes are the adds. The table is sized for a hunter with two AI teammates, and for
// Trial I to be a real challenge from the first wave (Noah, 7 December).
export const WAVES = [
  { pack: { boar: 1, beetle: 1, small: 3, purple: 1 }, line: 'The forest tests the exile' },
  { pack: { beetle: 1, spitter: 1, boar: 1, small: 2, purple: 2 }, line: 'Thorns in the undergrowth' },
  { pack: { golem: 1, boar: 2, purple: 4 }, line: 'Stone wakes beneath the moss' },
  { pack: { gloop: 1, beetle: 1, small: 3, purple: 2 }, line: 'Mother Gloop wakes', guardian: true },
  { pack: { boar: 2, golem: 1, small: 2, purple: 3 }, line: 'Hooves in the brush' },
  { pack: { mossback: 1, spitter: 1, boar: 1, purple: 4 }, line: 'Old Mossback rises', guardian: true },
  { pack: { golem: 1, boar: 1, beetle: 1, small: 2, purple: 3 }, line: 'Bark that bites back' },
  { pack: { widow: 1, boar: 1, beetle: 1, purple: 4 }, line: 'The Briar Widow descends', guardian: true },
  { pack: { razortusk: 1, golem: 1, spitter: 1, small: 2, purple: 3 }, line: 'The trees are watching' },
  { pack: { ironbark: 1, golem: 1, boar: 1, spitter: 1, purple: 4 }, line: 'Ironbark judges the exile', guardian: true },
];

// What a level holds: its world's own table, or the trial's waves above. Levels count
// on past ten, so always ask here instead of indexing WAVES.
export const waveAt = (level) => (worldOf(level).waves || WAVES)[stageOf(level) - 1];

// How hard the trial is, as numbers (tuning panel: Trial rules; a change applies from
// the next run). These are Trial I. Each later tier keeps them and adds a rule of its
// own. Noah asked for a real challenge from the start: a first run should end in a
// fall, and a clear should take several tries.
export const RULES = {
  hurt: 1.5, // damage creatures deal, to hunters and teammates
  tough: 1.25, // health of every creature that is not a slime
  allyHeal: 0.3, // how much of a teammate's healing lands
  hold: 0.33, // how well the tank holds creatures: lower, and they come for the hunter
  pickups: 1, // times each hunter can be picked up in one run; their next fall is final
  heal: 0.4, // share of the health recovered between waves (of 25 after a clean wave, 10 after a hit)
};

// One new rule per tier. `apply` edits the run's modifiers in place.
export const TIERS = [
  { n: 1, numeral: 'I', name: 'The Trial', rule: 'The trial as the forest made it.', apply() {} },
  {
    n: 2, numeral: 'II', name: 'Restless', rule: '30% more slimes, and they hop 20% faster.',
    apply(m) { m.countMul = 1.3; m.slimeHop = 1.2; },
  },
  {
    n: 3, numeral: 'III', name: 'No rest', rule: 'No health is recovered between waves.',
    apply(m) { m.heal = 0; },
  },
  {
    n: 4, numeral: 'IV', name: 'Frail', rule: 'You have 60 health.',
    apply(m) { m.maxHp = 60; },
  },
];
export const MAX_TIER = TIERS.length;

// Every rule up to and including this tier.
export function modsFor(tier) {
  // countMul, slimeHop: the slime adds. maxHp: the hunter's health. The rest: RULES.
  const m = { countMul: 1, slimeHop: 1, maxHp: 100, ...RULES };
  for (const t of TIERS) if (t.n <= tier) t.apply(m);
  return m;
}

export const tierLabel = (tier) => {
  const t = TIERS[tier - 1];
  return `Trial ${t.numeral}`;
};

// The spawn list for one wave, interleaved so every creature type is spread through it
// rather than arriving in blocks. `rand` is a function returning 0..1.
export function spawnList(wave, mods, rand = Math.random) {
  const def = waveAt(wave);
  const out = [];
  for (const [type, n] of Object.entries(def.pack)) {
    // More creatures means more of the swarm, never more of the heavy hitters.
    const mul = type === 'small' || type === 'purple' ? mods.countMul : 1;
    const count = Math.round(n * mul);
    for (let i = 0; i < count; i++) out.push({ type, at: (i + rand()) / count });
  }
  out.sort((a, b) => a.at - b.at);
  // Open on a slime so the first thing a wave shows is something readable.
  const first = out.findIndex((s) => s.type === 'small');
  if (first > 0) out.unshift(...out.splice(first, 1));
  return out.map((s) => s.type);
}

// Seconds between spawns: later waves and bigger packs arrive faster.
export const spawnGap = (wave) => Math.max(0.4, 1.25 - stageOf(wave) * 0.08);

// Seconds of calm. The run should get going fast, so the first wave arrives almost at
// once and the early rests are a breath, not a pause. A guardian wave earns a longer one.
export const START_REST = 1.4;
export const restAfter = (wave) => (waveAt(wave).guardian ? 3 : stageOf(wave) < 4 ? 1.6 : 2.2);

// ---------------------------------------------------------------------------
// Records: personal bests per tier, plus which tiers are unlocked.
// ---------------------------------------------------------------------------
const KEY = 'archer-trial';

export class Records {
  constructor() {
    let d = null;
    try {
      d = JSON.parse(store.get(KEY) || 'null');
    } catch {
      d = null;
    }
    this.d = d && typeof d === 'object' ? d : {};
    this.d.unlocked = Math.min(MAX_TIER, Math.max(1, this.d.unlocked | 0));
    this.d.tier = Math.min(this.d.unlocked, Math.max(1, this.d.tier | 0));
    this.d.tiers = this.d.tiers || {};
    // Carry the single best score from before tiers existed into Trial I.
    const old = +(store.get('archer-best') || 0);
    if (old && !this.d.tiers[1]) this.d.tiers[1] = { score: old, wave: 0, time: 0, clears: 0, runs: 0 };
  }

  get unlocked() { return this.d.unlocked; }
  get tier() { return this.d.tier; }

  of(tier) {
    return this.d.tiers[tier] || { score: 0, wave: 0, time: 0, clears: 0, runs: 0 };
  }

  setTier(tier) {
    this.d.tier = Math.min(this.d.unlocked, Math.max(1, tier));
    this.save();
    return this.d.tier;
  }

  // The first ten levels are cleared: the tier's clear. Recorded the moment it happens,
  // because the run goes on into the next world. Returns what changed.
  // `dry` reports what would change without saving (runs started from a later level).
  clear(tier, time, dry = false) {
    const prev = { ...this.of(tier) };
    const out = { prevTime: prev.time, newTime: !prev.time || time < prev.time, unlockedTier: 0 };
    if (tier === this.d.unlocked && tier < MAX_TIER) {
      if (!dry) this.d.unlocked = tier + 1;
      out.unlockedTier = tier + 1;
    }
    if (dry) return out;
    this.d.tiers[tier] = { ...prev, clears: prev.clears + 1, time: out.newTime ? time : prev.time, wave: Math.max(prev.wave, WAVE_COUNT) };
    this.save();
    return out;
  }

  // Record a finished run: it ends when the party falls. `wave` is the level it fell on.
  // Returns what changed, for the end card.
  finish(tier, { score, wave }, dry = false) {
    const prev = { ...this.of(tier) };
    const r = { ...prev, runs: prev.runs + 1 };
    const out = { prev, newScore: score > prev.score, newWave: wave > prev.wave };
    if (out.newScore) r.score = score;
    r.wave = Math.max(prev.wave, wave);
    if (dry) return out;
    this.d.tiers[tier] = r;
    this.save();
    return out;
  }

  save() {
    store.set(KEY, JSON.stringify(this.d));
  }
}
