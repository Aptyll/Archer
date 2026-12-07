// Gear: the meta progression (Noah, 12/7). Six slots, item level, rarity, effects.
// Guardians drop chests (pick 1 of 3), the final chest gives 2 picks, harder tiers drop
// higher item level. Looks stay in the wardrobe: gear only changes numbers and effects.
// Saved between runs under 'archer-gear'.
import { store } from './store.js';

export const SLOTS = ['bow', 'quiver', 'hood', 'cloak', 'boots', 'charm'];
const SLOT_NAME = { bow: 'Bow', quiver: 'Quiver', hood: 'Hood', cloak: 'Cloak', boots: 'Boots', charm: 'Charm' };

// Rarity colors: no orange anywhere (orange-red is reserved for danger). Legendary is
// the white-gold of the perfect shot.
export const RARITY = [
  { id: 'common', name: 'Common', color: '#a3a89f', mult: 1, w: 46 },
  { id: 'uncommon', name: 'Uncommon', color: '#7fd66f', mult: 1.2, w: 30 },
  { id: 'rare', name: 'Rare', color: '#6fb2ff', mult: 1.4, w: 16 },
  { id: 'epic', name: 'Epic', color: '#bf8cff', mult: 1.7, w: 7 },
  { id: 'legendary', name: 'Legendary', color: '#fff1c1', mult: 2, w: 1 },
];

// Stats and what one point is worth. Caps keep gear from replacing skill.
export const STATS = {
  power: { name: 'Power', fmt: (v) => `+${(v * 0.8).toFixed(0)}% damage` },
  haste: { name: 'Haste', fmt: (v) => `${Math.min(30, v * 0.6).toFixed(0)}% faster draw` },
  precision: { name: 'Precision', fmt: (v) => `+${Math.min(40, v * 2).toFixed(0)} ms perfect window` },
  vigor: { name: 'Vigor', fmt: (v) => `+${Math.round(v)} health` },
  swift: { name: 'Swiftness', fmt: (v) => `${Math.min(30, v * 0.6).toFixed(0)}% faster roll` },
  crit: { name: 'Crit', fmt: (v) => `${Math.min(30, v * 0.5).toFixed(0)}% double damage` },
};
const MAIN = { bow: 'power', quiver: 'haste', hood: 'precision', cloak: 'vigor', boots: 'swift', charm: 'crit' };
const MINOR = ['power', 'haste', 'precision', 'vigor', 'swift', 'crit'];

// Effects: Rare and up roll one from their slot's pool. Each is a hook main.js reads.
export const EFFECTS = {
  splitshot: { slot: 'bow', name: 'Splitshot', desc: 'Perfect shots fire two extra arrows.' },
  heavy: { slot: 'bow', name: 'Heavy Draw', desc: 'Full and perfect shots knock back twice as far.' },
  chain: { slot: 'quiver', name: 'Chain', desc: 'Perfect kills arc 3 damage to the nearest creature.' },
  quick: { slot: 'quiver', name: 'Quick Nock', desc: 'Re-nock 40% faster after each shot.' },
  hawkeye: { slot: 'hood', name: 'Hawk Eye', desc: 'Weak point hits deal 50% more.' },
  quiet: { slot: 'hood', name: 'Quiet Step', desc: 'Your hits build half threat.' },
  bramble: { slot: 'cloak', name: 'Bramble Cloak', desc: 'Creatures that hit you take 2 damage.' },
  bulwark: { slot: 'cloak', name: 'Bulwark', desc: 'The first hit each level is ignored.' },
  lightfeet: { slot: 'boots', name: 'Light Feet', desc: 'Roll cooldown 0.15 s shorter.' },
  stride: { slot: 'boots', name: 'Long Stride', desc: 'Run 8% faster.' },
  focus: { slot: 'charm', name: 'Hunter\'s Focus', desc: 'Perfect hits heal you 2.' },
  rally: { slot: 'charm', name: 'Rally', desc: 'Guardian kills heal the whole party 20.' },
};

// One legendary per guardian (Monster Hunter style): themed loot with a reason to hunt it.
export const LEGENDARY = {
  'Mother Gloop': { slot: 'boots', name: 'Gloopstride Boots', effect: 'gloop', desc: 'Rolling has no cooldown for 3 s after a perfect hit.' },
  'Old Mossback': { slot: 'cloak', name: 'Mossback Mantle', effect: 'mossback', desc: 'The first two hits each level are ignored.' },
  'Briar Widow': { slot: 'quiver', name: 'Widow\'s Quiver', effect: 'widow', desc: 'Perfect shots deal 50% more.' },
  Ironbark: { slot: 'hood', name: 'Ironbark Visor', effect: 'ironbark', desc: 'Shells, hoods and guards never stop your arrows.' },
  Razortusk: { slot: 'bow', name: 'Razortusk Bow', effect: 'razortusk', desc: 'Full draw shots count as perfect for knockback and pierce.' },
};

const BASES = {
  bow: ['Yew Longbow', 'Ashwood Bow', 'Hornbow', 'Elm Recurve', 'Briarwood Bow'],
  quiver: ['Leather Quiver', 'Birchbark Quiver', 'Hunter\'s Quiver', 'Fletcher\'s Case'],
  hood: ['Ranger Hood', 'Moss Cowl', 'Stalker Hood', 'Owl Cowl'],
  cloak: ['Pine Cloak', 'Fern Mantle', 'Wayfarer Cloak', 'Bark Mantle'],
  boots: ['Soft Boots', 'Trail Boots', 'Fox Treads', 'Moss Boots'],
  charm: ['Acorn Charm', 'Antler Token', 'Stone Ward', 'Feather Knot'],
};
const SUFFIX = { power: 'of Striking', haste: 'of the Quick', precision: 'of the Hawk', vigor: 'of the Oak', swift: 'of the Fox', crit: 'of Ruin' };

export const tierCap = (tier) => tier * 10;
const pick = (arr, rand) => arr[Math.floor(rand() * arr.length)];

function rollRarity(rand, floor = 0) {
  const pool = RARITY.slice(floor, 4); // legendaries only come from guardians
  const total = pool.reduce((s, r) => s + r.w, 0);
  let x = rand() * total;
  for (const r of pool) if ((x -= r.w) < 0) return RARITY.indexOf(r);
  return floor;
}

let nextId = Date.now() % 1e6;
export function makeItem(tier, { rand = Math.random, slot, rarity, legendary } = {}) {
  if (legendary) {
    const L = legendary;
    const ilvl = tierCap(tier);
    const it = { id: ++nextId, slot: L.slot, name: L.name, ilvl, rarity: 4, stats: {}, effect: L.effect, effectName: L.name, effectDesc: L.desc };
    it.stats[MAIN[L.slot]] = Math.round(ilvl * 2 * 0.7);
    it.stats[pick(MINOR.filter((s) => s !== MAIN[L.slot]), rand)] = Math.round(ilvl * 2 * 0.4);
    return it;
  }
  slot = slot || pick(SLOTS, rand);
  rarity = rarity ?? rollRarity(rand);
  const ilvl = (tier - 1) * 10 + 1 + Math.floor(rand() * 10);
  const R = RARITY[rarity];
  const budget = ilvl * R.mult;
  const stats = {};
  const main = MAIN[slot];
  stats[main] = Math.max(1, Math.round(budget * (rarity >= 1 ? 0.7 : 1)));
  let minor = null;
  if (rarity >= 1) {
    minor = pick(MINOR.filter((s) => s !== main), rand);
    stats[minor] = Math.max(1, Math.round(budget * 0.4));
  }
  let effect = null;
  if (rarity >= 2) {
    const pool = Object.keys(EFFECTS).filter((k) => EFFECTS[k].slot === slot);
    effect = pick(pool, rand);
  }
  const name = `${pick(BASES[slot], rand)}${minor ? ' ' + SUFFIX[minor] : ''}`;
  return { id: ++nextId, slot, name, ilvl, rarity, stats, effect, effectName: effect ? EFFECTS[effect].name : '', effectDesc: effect ? EFFECTS[effect].desc : '' };
}

// A chest: three items, at least one Rare, themed on the guardian that dropped it.
export function chestRoll(tier, guardianName, rand = Math.random, n = 3) {
  const out = [];
  const L = LEGENDARY[guardianName];
  if (L && rand() < 0.12 + 0.04 * (tier - 1)) out.push(makeItem(tier, { legendary: L, rand }));
  while (out.length < n) out.push(makeItem(tier, { rand, rarity: out.length === 0 ? Math.max(2, rollRarity(rand, 2)) : undefined }));
  // Shuffle so the rare is not always first.
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export const itemScore = (it) => Object.values(it.stats).reduce((s, v) => s + v, 0) + (it.effect ? 8 : 0);

// The player's kit, saved between runs.
export class Kit {
  constructor() {
    this.equipped = {};
    this.bag = [];
    this.sap = 0;
    try {
      const raw = JSON.parse(store.get('archer-gear') || 'null');
      if (raw) {
        this.equipped = raw.equipped || {};
        this.bag = raw.bag || [];
        this.sap = raw.sap || 0;
      }
    } catch {
      /* corrupt save: start fresh */
    }
  }
  save() {
    store.set('archer-gear', JSON.stringify({ equipped: this.equipped, bag: this.bag, sap: this.sap }));
  }
  // Add a looted item. It is equipped straight away if the slot is empty or it is better.
  add(it) {
    const cur = this.equipped[it.slot];
    let equipped = false;
    if (!cur || itemScore(it) > itemScore(cur)) {
      if (cur) this.bag.unshift(cur);
      this.equipped[it.slot] = it;
      equipped = true;
    } else this.bag.unshift(it);
    if (this.bag.length > 30) this.salvage(this.bag[this.bag.length - 1]);
    this.save();
    return equipped;
  }
  equip(it) {
    const i = this.bag.indexOf(it);
    if (i < 0) return;
    this.bag.splice(i, 1);
    const cur = this.equipped[it.slot];
    if (cur) this.bag.unshift(cur);
    this.equipped[it.slot] = it;
    this.save();
  }
  salvage(it) {
    const i = this.bag.indexOf(it);
    if (i < 0) return 0;
    this.bag.splice(i, 1);
    const sap = Math.max(1, Math.round(it.ilvl * RARITY[it.rarity].mult));
    this.sap += sap;
    this.save();
    return sap;
  }
  // Spend sap to raise an equipped item one level, up to the cap of the best tier unlocked.
  upgradeCost(it) {
    return 4 + Math.round(it.ilvl * 1.5);
  }
  upgrade(it, cap) {
    const cost = this.upgradeCost(it);
    if (it.ilvl >= cap || this.sap < cost) return false;
    this.sap -= cost;
    const k = (it.ilvl + 1) / it.ilvl;
    it.ilvl++;
    for (const s in it.stats) it.stats[s] = Math.max(1, Math.round(it.stats[s] * k));
    this.save();
    return true;
  }
  get itemLevel() {
    const its = SLOTS.map((s) => this.equipped[s]).filter(Boolean);
    return its.length ? Math.round(its.reduce((s, it) => s + it.ilvl, 0) / SLOTS.length) : 0;
  }
  totals() {
    const t = { power: 0, haste: 0, precision: 0, vigor: 0, swift: 0, crit: 0 };
    const fx = new Set();
    for (const s of SLOTS) {
      const it = this.equipped[s];
      if (!it) continue;
      for (const k in it.stats) t[k] += it.stats[k];
      if (it.effect) fx.add(it.effect);
    }
    return { t, fx };
  }
  // What the stats do, as multipliers and offsets main.js applies.
  bonuses() {
    const { t, fx } = this.totals();
    return {
      dmgMul: 1 + t.power * 0.008,
      drawMul: 1 - Math.min(0.3, t.haste * 0.006),
      perfectAdd: Math.min(0.04, t.precision * 0.002),
      hpAdd: Math.round(t.vigor),
      rollMul: 1 - Math.min(0.3, t.swift * 0.006),
      crit: Math.min(0.3, t.crit * 0.005),
      fx,
    };
  }
}

export const slotName = (s) => SLOT_NAME[s];

export function itemHtml(it, extra = '') {
  if (!it) return '<div class="gear-item empty"><span>Empty</span></div>';
  const R = RARITY[it.rarity];
  const stats = Object.entries(it.stats).map(([k, v]) => `<li><b>+${v}</b> ${STATS[k].name} <i>${STATS[k].fmt(v)}</i></li>`).join('');
  return `<div class="gear-item r-${R.id}" style="--rc:${R.color}">
    <div class="gi-top"><span class="gi-name">${it.name}</span><span class="gi-ilvl">${it.ilvl}</span></div>
    <div class="gi-sub">${R.name} ${slotName(it.slot)}</div>
    <ul class="gi-stats">${stats}</ul>
    ${it.effect ? `<div class="gi-fx"><b>${it.effectName}</b> ${it.effectDesc}</div>` : ''}
    ${extra}
  </div>`;
}
