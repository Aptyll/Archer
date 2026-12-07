// What a run earned: the wardrobe pieces it unlocked and the next one within reach.
// Pieces unlock by reaching a wave (the rules live in src/loadout.js); this module
// only remembers what unlocked during the current run and words it for the end card.
// Cosmetics never change gameplay, so the only thing a run can earn is a look.

import { CATEGORIES, CATALOG, isUnlocked, noteWave } from './loadout.js';

const MAX_SHOWN = 4;
const labelOf = (cat) => (CATEGORIES.find((c) => c.id === cat) || { label: cat }).label;

// The lowest wave that still unlocks something, with the pieces waiting there.
export function nextReward() {
  let wave = Infinity;
  let items = [];
  for (const cat of CATEGORIES) {
    for (const item of CATALOG[cat.id]) {
      if (!item.unlock || isUnlocked(item)) continue;
      if (item.unlock.wave < wave) { wave = item.unlock.wave; items = []; }
      if (item.unlock.wave === wave) items.push({ cat: cat.id, item });
    }
  }
  return items.length ? { wave, items } : null;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const piece = ({ cat, item }) =>
  `<span class="piece">${item.color ? `<i style="background:${esc(item.color)}"></i>` : '<i class="shape"></i>'}<b>${esc(item.name)}</b><em>${esc(labelOf(cat))}</em></span>`;

export class RunRewards {
  constructor() {
    this.fresh = [];
  }

  // A new run starts with nothing earned.
  reset() {
    this.fresh = [];
  }

  // Call with the current wave. Reaching a wave for the first time unlocks its pieces.
  note(wave) {
    const got = noteWave(wave);
    if (got && got.length) this.fresh.push(...got);
    return got;
  }

  // The block for the end card. Empty when nothing was earned and nothing is left to earn.
  html() {
    const next = nextReward();
    const parts = [];
    // A first clear can earn every piece at once: name a few, count the rest.
    const shown = this.fresh.slice(0, MAX_SHOWN);
    const extra = this.fresh.length - shown.length;
    if (this.fresh.length) {
      parts.push(
        `<div class="lbl">Earned this run</div><div class="pieces">${shown.map(piece).join('')}${extra ? `<span class="piece more">and ${extra} more</span>` : ''}</div>`
      );
    }
    if (next) {
      const [first, ...rest] = next.items;
      const more = rest.length ? ` and ${rest.length} more` : '';
      parts.push(`<div class="next"><span class="lbl">Next reward</span> Reach wave ${next.wave}: <b>${esc(first.item.name)}</b>${more}</div>`);
    } else if (this.fresh.length) {
      parts.push('<div class="next">Every piece in the wardrobe is yours.</div>');
    }
    return parts.join('');
  }
}
