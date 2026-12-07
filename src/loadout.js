// The ranger's cosmetic loadout: the catalog of pieces, the saved loadout slots and
// the unlock rules. Cosmetics never change gameplay.
//
// Color rules (see the readability guide): fiery orange-red is reserved for things
// that hurt the player, so no dye or trim sits in that hue range. Every dye is also
// checked against the glade greens so the ranger stays readable (tools/loadout-check.mjs).

import { store as rawStore } from './store.js';

export const CATEGORIES = [
  { id: 'cloak', label: 'Cloak dye', group: 'Cloak', kind: 'color' },
  { id: 'pattern', label: 'Pattern', group: 'Cloak', kind: 'pattern' },
  { id: 'cut', label: 'Cape cut', group: 'Cloak', kind: 'model' },
  { id: 'trim', label: 'Trim', group: 'Cloak', kind: 'color' },
  { id: 'hood', label: 'Hood', group: 'Ranger', kind: 'model' },
  { id: 'tunic', label: 'Tunic', group: 'Ranger', kind: 'color' },
  { id: 'skin', label: 'Skin', group: 'Ranger', kind: 'color' },
  { id: 'bow', label: 'Bow', group: 'Gear', kind: 'model' },
  { id: 'fletch', label: 'Fletching', group: 'Gear', kind: 'color' },
];

// unlock: { wave: n } means "reach wave n in the trial". No unlock field = starter piece.
export const CATALOG = {
  cloak: [
    { id: 'glade', name: 'Glade Green', color: '#2fa05a', lore: 'The color you wore the day they sent you out.' },
    { id: 'pine', name: 'Deep Pine', color: '#1d6f58', lore: 'Dyed in needle tea, dark as the old growth.' },
    { id: 'lake', name: 'Lakewater', color: '#1f9fb0', lore: 'For hunters who keep to the reed beds.' },
    { id: 'dusk', name: 'Dusk Blue', color: '#3a5fd0', lore: 'The sky in the last minute of the trial day.' },
    { id: 'night', name: 'Nightfall', color: '#2d3160', lore: 'Hard to find after dark. That is the point.' },
    { id: 'heather', name: 'Heather', color: '#7f5fd6', lore: 'Hill flowers, crushed and boiled twice.' },
    { id: 'bone', name: 'Bone White', color: '#ece4d0', lore: 'Undyed wool. Nothing to hide behind.' },
    { id: 'ash', name: 'Ash Grey', color: '#8b94a6', lore: 'What is left of the home fire.' },
    { id: 'bark', name: 'Barkcloth', color: '#7b5638', lore: 'Rough weave from the border villages.' },
    { id: 'straw', name: 'Straw', color: '#d2bd78', lore: 'Sun-faded. Honest work, long roads.' },
    { id: 'moonlit', name: 'Moonlit', color: '#bfe9f2', lore: 'Woven for those who finish the trial.', unlock: { wave: 10 } },
  ],
  pattern: [
    { id: 'plain', name: 'Plain', lore: 'No mark. Let the arrows speak.' },
    { id: 'bordered', name: 'Bordered', lore: 'A clean band of trim along the hem.' },
    { id: 'chevrons', name: 'Chevrons', lore: 'Flight marks. One for each season outside the walls.' },
    { id: 'stripes', name: 'Pathways', lore: 'Long stripes, like trails through tall grass.' },
    { id: 'diamonds', name: 'Harlequin', lore: 'A traveling player gave you the idea.' },
    { id: 'leaf', name: 'Leafmark', lore: 'The sign of the glade, stitched between the shoulders.' },
    { id: 'antler', name: 'Antler Sigil', lore: 'Worn by those the forest has tested.', unlock: { wave: 5 } },
    { id: 'stars', name: 'Starfall', lore: 'Every light a night survived.', unlock: { wave: 8 } },
  ],
  cut: [
    { id: 'straight', name: 'Traveler', lore: 'A full, even hem. Warm and plain.' },
    { id: 'swallow', name: 'Swallowtail', lore: 'Split down the middle so it never tangles a draw.' },
    { id: 'point', name: 'Spearpoint', lore: 'Cut to a single point, like a banner.' },
    { id: 'tatter', name: 'Tattered', lore: 'The forest takes a little every day.' },
    { id: 'short', name: 'Half Cape', lore: 'Short and light, for those who roll often.' },
  ],
  trim: [
    { id: 'brass', name: 'Brass', color: '#e3b964', lore: 'Warm, worn, and polished by habit.' },
    { id: 'silver', name: 'Silver', color: '#d4dbe6', lore: 'Cold and clean.' },
    { id: 'bonew', name: 'Bone', color: '#f3ecd8', lore: 'Carved toggles and pale thread.' },
    { id: 'iron', name: 'Dark Iron', color: '#34374a', lore: 'No shine to give you away.' },
    { id: 'leaf', name: 'Spring Leaf', color: '#b4e86a', lore: 'Fresh thread, the green of new growth.' },
    { id: 'glow', name: 'Glade Light', color: '#8cf0f8', lore: 'Thread that holds a little firefly light.', unlock: { wave: 7 } },
  ],
  hood: [
    { id: 'wayfarer', name: 'Wayfarer', lore: 'The classic pointed hood of the border rangers.' },
    { id: 'cowl', name: 'Deep Cowl', lore: 'Pulled low, with a scarf against the cold.' },
    { id: 'feather', name: 'Feathered', lore: 'A flight feather from your first clean shot.' },
    { id: 'fox', name: 'Fox Hood', lore: 'Children laugh. Foxes do not.' },
    { id: 'stag', name: 'Stag Crown', lore: 'Shed antlers, given by the forest and not taken.', unlock: { wave: 5 } },
  ],
  tunic: [
    { id: 'bark', name: 'Hunter Brown', color: '#b07c48' },
    { id: 'linen', name: 'Linen', color: '#d9c9a6' },
    { id: 'moss', name: 'Moss', color: '#6c8a45' },
    { id: 'slate', name: 'Slate', color: '#55607a' },
    { id: 'coal', name: 'Charcoal', color: '#3a3842' },
    { id: 'plum', name: 'Plum', color: '#6a4a7a' },
  ],
  skin: [
    { id: 's1', name: 'Porcelain', color: '#ffe0c8' },
    { id: 's2', name: 'Fair', color: '#ffcfa0' },
    { id: 's3', name: 'Tan', color: '#e2a878' },
    { id: 's4', name: 'Bronze', color: '#c08552' },
    { id: 's5', name: 'Umber', color: '#8e5a3a' },
    { id: 's6', name: 'Ebony', color: '#5c3a2a' },
  ],
  bow: [
    { id: 'recurve', name: "Ranger's Recurve", lore: 'Short, quick and sure. The bow you were banished with.' },
    { id: 'longbow', name: 'Yew Longbow', lore: 'Tall and patient. It rewards a full draw.' },
    { id: 'horn', name: 'Horn Bow', lore: 'Layered horn and sinew from the far steppe.' },
    { id: 'antler', name: 'Antler Bow', lore: 'Its tips were shed in this very glade.', unlock: { wave: 6 } },
    { id: 'moon', name: 'Moonsilver', lore: 'Pale wood that hums at full draw.', unlock: { wave: 10 } },
  ],
  fletch: [
    { id: 'white', name: 'Goose White', color: '#ffffff' },
    { id: 'grey', name: 'Heron Grey', color: '#a9b4c6' },
    { id: 'teal', name: 'Kingfisher', color: '#35c2c8' },
    { id: 'blue', name: 'Jay Blue', color: '#5a8cf0' },
    { id: 'green', name: 'Parrot Green', color: '#8fdc5a' },
    { id: 'violet', name: 'Starling', color: '#9a7cf0' },
    { id: 'black', name: 'Raven', color: '#2b2d3a' },
  ],
};

export const DEFAULT_LOADOUT = {
  cloak: 'glade',
  pattern: 'bordered',
  cut: 'straight',
  trim: 'brass',
  hood: 'wayfarer',
  tunic: 'bark',
  skin: 's2',
  bow: 'recurve',
  fletch: 'white',
};

const KEY = 'archer-loadout';
const PROGRESS_KEY = 'archer-progress';
const SLOTS = 3;

const store = {
  get(k) {
    try {
      return JSON.parse(rawStore.get(k) || 'null');
    } catch {
      return null;
    }
  },
  set: (k, v) => rawStore.set(k, JSON.stringify(v)),
};

export const findItem = (cat, id) => CATALOG[cat].find((i) => i.id === id) || CATALOG[cat][0];

// ---- Progress and unlocks ----------------------------------------------------
const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const UNLOCK_ALL = params.has('unlock');
let progress = { bestWave: 0, ...(store.get(PROGRESS_KEY) || {}) };

export const getProgress = () => ({ ...progress });

// Called by the game when a run ends. Returns the pieces this run unlocked.
export function recordRun({ wave = 0 } = {}) {
  const before = progress.bestWave;
  if (wave <= before) return [];
  progress.bestWave = wave;
  store.set(PROGRESS_KEY, progress);
  const fresh = [];
  for (const cat of CATEGORIES) {
    for (const item of CATALOG[cat.id]) {
      if (item.unlock && item.unlock.wave > before && item.unlock.wave <= wave) fresh.push({ cat: cat.id, item });
    }
  }
  return fresh;
}

// Called every frame with the current wave: reaching a wave is what unlocks pieces.
export function noteWave(wave) {
  return wave > progress.bestWave ? recordRun({ wave }) : null;
}

export function isUnlocked(item) {
  if (!item.unlock || UNLOCK_ALL) return true;
  return progress.bestWave >= item.unlock.wave;
}

export const unlockText = (item) => (item.unlock ? `Reach level ${item.unlock.wave} in the trial` : 'Starter piece');

// ---- Saved slots ---------------------------------------------------------------
function sanitize(raw) {
  const out = { ...DEFAULT_LOADOUT };
  if (raw && typeof raw === 'object') {
    for (const cat of CATEGORIES) {
      const item = CATALOG[cat.id].find((i) => i.id === raw[cat.id]);
      if (item && isUnlocked(item)) out[cat.id] = item.id;
    }
  }
  return out;
}

const saved = store.get(KEY) || {};
const state = {
  active: Number.isInteger(saved.active) && saved.active >= 0 && saved.active < SLOTS ? saved.active : 0,
  slots: Array.from({ length: SLOTS }, (_, i) => sanitize(saved.slots && saved.slots[i])),
};
const listeners = new Set();

function commit() {
  store.set(KEY, state);
  const l = getLoadout();
  for (const fn of listeners) fn(l);
}

export const getLoadout = () => ({ ...state.slots[state.active] });
export const getSlots = () => ({ active: state.active, slots: state.slots.map((s) => ({ ...s })) });
export const onLoadoutChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));

export function setPiece(cat, id) {
  const item = CATALOG[cat] && CATALOG[cat].find((i) => i.id === id);
  if (!item || !isUnlocked(item)) return false;
  if (state.slots[state.active][cat] === id) return true;
  state.slots[state.active][cat] = id;
  commit();
  return true;
}

export function setLoadout(l) {
  state.slots[state.active] = sanitize(l);
  commit();
}

export function setActiveSlot(i) {
  if (i < 0 || i >= SLOTS || i === state.active) return;
  state.active = i;
  commit();
}

export function randomLoadout(rnd = Math.random) {
  const l = {};
  for (const cat of CATEGORIES) {
    const pool = CATALOG[cat.id].filter(isUnlocked);
    l[cat.id] = pool[Math.floor(rnd() * pool.length)].id;
  }
  l.skin = state.slots[state.active].skin; // a reroll changes the outfit, not the person
  return l;
}

// Turn a loadout of ids into the concrete values the model builders use.
export function resolveLoadout(l = getLoadout()) {
  const s = sanitize(l);
  const c = (cat) => findItem(cat, s[cat]).color;
  return {
    ids: s,
    cloak: c('cloak'),
    trim: c('trim'),
    tunic: c('tunic'),
    skin: c('skin'),
    fletch: c('fletch'),
    pattern: s.pattern,
    cut: s.cut,
    hood: s.hood,
    bow: s.bow,
    trimGlow: s.trim === 'glow',
  };
}

// Preview helper: resolve without the unlock filter (locked pieces can be previewed).
export function resolvePreview(l) {
  const s = { ...DEFAULT_LOADOUT, ...l };
  const c = (cat) => findItem(cat, s[cat]).color;
  return {
    ids: s,
    cloak: c('cloak'),
    trim: c('trim'),
    tunic: c('tunic'),
    skin: c('skin'),
    fletch: c('fletch'),
    pattern: findItem('pattern', s.pattern).id,
    cut: findItem('cut', s.cut).id,
    hood: findItem('hood', s.hood).id,
    bow: findItem('bow', s.bow).id,
    trimGlow: s.trim === 'glow',
  };
}
