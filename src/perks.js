// Perks: pick 1 of 3 after every cleared wave (Noah's card, 12/7), so every run plays
// differently. A perk lasts for the run only and is shared by every hunter. Most perks
// stack: taking one again raises its level up to `max`.
//
// Gear (src/gear.js) is the meta progression that stays between runs; perks are the
// run's own progression. main.js reads the hooks below next to the gear hooks:
//   bonuses()          stat multipliers, folded into applyGear
//   onFire(...)        extra arrows, ricochet, pierce
//   onHit(e, arrow)    ignite (Sunfire Tips)
//   onKill(e)          Seedburst, Sap Drinker
//   update(dt, ...)    burning creatures
// Colors: no orange-red anywhere (it means "this hurts you"); fire here is white-gold.
//
// The pick screen (createPerkUI) pauses the run like a gear chest, takes 1 2 3, a click,
// a tap, or the controller's d-pad and A (SCREENS.perks in src/gamepad.js).

export const PERKS = {
  split: { name: 'Split Arrows', max: 2, icon: 'split', desc: (l) => `Every shot fires ${l * 2} extra arrows at half damage.` },
  sunfire: { name: 'Sunfire Tips', max: 3, icon: 'flame', desc: (l) => `Hits set creatures alight: ${l} damage a second for 3 s.` },
  seeds: { name: 'Seedburst', max: 2, icon: 'seed', desc: (l) => `Kills burst into seeds that deal ${l + 1} damage nearby.` },
  keen: { name: 'Keen Edge', max: 3, icon: 'edge', desc: () => 'Arrows deal 20% more damage.' },
  quick: { name: 'Quickdraw', max: 2, icon: 'draw', desc: () => 'Draw the bow 15% faster.' },
  ricochet: { name: 'Ricochet', max: 2, icon: 'bounce', desc: (l) => `Every arrow bounces off cover ${l === 1 ? 'one more time' : 'two more times'}.` },
  pierce: { name: 'Heartpiercer', max: 1, icon: 'pierce', desc: () => 'Full draw shots pierce through every creature.' },
  heart: { name: 'Heartwood', max: 3, icon: 'heart', desc: () => '+20 health, and heal 20 now.' },
  sap: { name: 'Sap Drinker', max: 2, icon: 'sap', desc: (l) => `Every kill heals you ${l}.` },
  fleet: { name: 'Fleet Foot', max: 2, icon: 'fleet', desc: () => 'Run 6% faster and roll again 10% sooner.' },
  ward: { name: 'Moss Ward', max: 1, icon: 'ward', desc: () => 'The first hit each level is ignored.' },
};

const FIRE = ['#fff1c1', '#ffe8a3', '#ffffff'];

export class Perks {
  constructor() {
    this.levels = {};
    this.burning = new Set();
  }
  reset() {
    this.levels = {};
    this.burning.clear();
  }
  level(id) {
    return this.levels[id] || 0;
  }
  take(id) {
    this.levels[id] = Math.min(PERKS[id].max, this.level(id) + 1);
  }
  get taken() {
    return Object.keys(this.levels).map((id) => ({ id, level: this.levels[id] }));
  }
  // Three different perks that can still level up (fewer once most are maxed).
  offer(rand = Math.random, n = 3) {
    const pool = Object.keys(PERKS).filter((id) => this.level(id) < PERKS[id].max);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, n);
  }
  bonuses() {
    const L = (id) => this.level(id);
    return {
      dmgMul: 1 + 0.2 * L('keen'),
      drawMul: Math.pow(0.85, L('quick')),
      speedMul: 1 + 0.06 * L('fleet'),
      rollMul: Math.pow(0.9, L('fleet')),
      hpAdd: 20 * L('heart'),
      ward: L('ward'),
    };
  }

  // A shot left the bow. `fire(dir)` makes one more arrow along dir; `rotate(dir, a)`
  // turns a direction about the vertical.
  onFire(a, { power, perfect, fire, rotate, dir }) {
    const r = this.level('ricochet');
    if (r) a.bounces = (a.bounces || 0) + r;
    if (this.level('pierce') && power >= 1) a.pierce = true;
    const s = this.level('split');
    for (let i = 1; i <= s; i++) {
      for (const sgn of [-1, 1]) {
        const b = fire(rotate(dir.clone(), sgn * 0.18 * i));
        b.dmg *= 0.5;
        b.split = true;
        if (r) b.bounces = (b.bounces || 0) + r;
        if (this.level('pierce') && power >= 1) b.pierce = true;
        if (perfect) b.perfect = false; // the side arrows never carry the perfect payoff
      }
    }
  }

  onHit(e) {
    const s = this.level('sunfire');
    if (!s || e.dead || e.dying >= 0) return;
    e.burnT = 3;
    e.burnDps = s;
    e.burnTick ??= 1;
    this.burning.add(e);
  }

  // Returns how much to heal the killer.
  onKill(e, { enemies, hit, burst }) {
    this.burning.delete(e);
    const sd = this.level('seeds');
    if (sd) {
      burst(e.pos, '#b9f27a', 16, { speed: 5, up: 2.5, size: 0.09, life: 0.5 });
      for (const o of enemies) {
        if (o === e || o.dead || o.dying >= 0) continue;
        if (Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) < 2.6) hit(o, sd + 1);
      }
    }
    return this.level('sap');
  }

  // Burning creatures: a tick of damage every second, white-gold licks of flame between.
  update(dt, { hit, burst }) {
    for (const e of this.burning) {
      if (e.dead || e.dying >= 0 || !(e.burnT > 0)) {
        this.burning.delete(e);
        continue;
      }
      e.burnT -= dt;
      e.burnTick -= dt;
      e.burnFx = (e.burnFx || 0) - dt;
      if (e.burnFx <= 0 && e.seen !== false) {
        e.burnFx = 0.12;
        const c = FIRE[(Math.random() * FIRE.length) | 0];
        burst({ x: e.pos.x + (Math.random() - 0.5) * e.r, y: 0.5 + Math.random() * e.r, z: e.pos.z + (Math.random() - 0.5) * e.r }, c, 2, { speed: 0.6, up: 2.2, size: 0.08, life: 0.45, gravity: -2 });
      }
      if (e.burnTick <= 0) {
        e.burnTick += 1;
        hit(e, e.burnDps);
      }
      if (e.burnT <= 0) this.burning.delete(e);
    }
  }
}

// Line icons, drawn on a 24 x 24 grid in the perk's color.
const ICON = {
  split: '<path d="M4 20 L12 6 M12 20 L12 4 M20 20 L12 6"/><path d="M9 7 L12 3 L15 7"/>',
  flame: '<path d="M12 3 C15 8 18 10 18 14 a6 6 0 0 1 -12 0 C6 11 8 9 9 7 C10 10 11 11 12 11 C12 8 11 6 12 3 Z"/>',
  seed: '<circle cx="12" cy="12" r="3"/><path d="M12 3 v3 M12 18 v3 M3 12 h3 M18 12 h3 M5.5 5.5 l2 2 M16.5 16.5 l2 2 M5.5 18.5 l2 -2 M16.5 7.5 l2 -2"/>',
  edge: '<path d="M5 19 L17 7 M13 5 L19 5 L19 11"/><path d="M4 14 L10 20"/>',
  draw: '<path d="M7 3 C15 6 15 18 7 21"/><path d="M7 3 L7 21" stroke-dasharray="2 2"/><path d="M10 12 H21 M18 9 L21 12 L18 15"/>',
  bounce: '<path d="M3 6 L11 16 L19 6"/><path d="M8 20 H14"/><path d="M16 6 H20 V10"/>',
  pierce: '<path d="M3 12 H21 M17 8 L21 12 L17 16"/><circle cx="9" cy="12" r="3"/>',
  heart: '<path d="M12 20 C5 15 3 11 3 8 a4.5 4.5 0 0 1 9 -1 a4.5 4.5 0 0 1 9 1 C21 11 19 15 12 20 Z"/><path d="M12 9 V16 M9 13 L12 16 L15 13"/>',
  sap: '<path d="M12 3 C16 9 18 12 18 15 a6 6 0 0 1 -12 0 C6 12 8 9 12 3 Z"/><path d="M12 12 V18 M9 15 H15"/>',
  fleet: '<path d="M4 16 H12 L16 10 H20"/><path d="M3 10 H8 M5 13 H9"/><path d="M14 18 L20 18"/>',
  ward: '<path d="M12 3 L19 6 V12 C19 16 16 19 12 21 C8 19 5 16 5 12 V6 Z"/><path d="M9 12 C10 9 14 9 15 12"/>',
};
const TINT = { split: '#bff8ff', flame: '#fff1c1', seed: '#b9f27a', edge: '#e6eef2', draw: '#bff8ff', bounce: '#9fd8ff', pierce: '#fff1c1', heart: '#9be38a', sap: '#9be38a', fleet: '#bff8ff', ward: '#9be38a' };
const ROMAN = ['', 'I', 'II', 'III'];

export function perkIcon(id) {
  const p = PERKS[id];
  return `<svg viewBox="0 0 24 24" fill="none" stroke="${TINT[p.icon]}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICON[p.icon]}</svg>`;
}

export function createPerkUI({ perks, onPick }) {
  const el = document.createElement('div');
  el.className = 'gear-ui perk-ui hidden';
  document.body.appendChild(el);
  let offer = null;

  function close() {
    offer = null;
    el.classList.add('hidden');
    el.innerHTML = '';
  }
  function show(ids, wave) {
    if (!ids.length) return false;
    offer = ids;
    const taken = perks.taken;
    el.innerHTML = `<div class="gear-modal perk-modal panel">
      <div class="gm-eyebrow">Level ${wave} cleared · the forest offers a gift</div>
      <h2>Choose one</h2>
      <div class="perk-row">${ids.map((id, i) => {
        const p = PERKS[id];
        const lv = perks.level(id) + 1;
        return `<button class="perk-pick" data-i="${i}" style="--d:${i * 70}ms">
          <kbd>${i + 1}</kbd>
          <span class="perk-card">
            <span class="perk-icon">${perkIcon(id)}</span>
            <b>${p.name}${p.max > 1 ? ` <em>${ROMAN[lv]}</em>` : ''}</b>
            <span class="perk-desc">${p.desc(lv)}</span>
            ${lv > 1 ? '<span class="perk-up">Level up</span>' : p.max > 1 ? `<span class="perk-pips">${'<i></i>'.repeat(p.max)}</span>` : ''}
          </span>
        </button>`;
      }).join('')}</div>
      ${taken.length ? `<div class="perk-have">${taken.map(({ id, level }) => `<span title="${PERKS[id].name}">${perkIcon(id)}${PERKS[id].max > 1 ? `<small>${ROMAN[level]}</small>` : ''}</span>`).join('')}</div>` : ''}
      <div class="gm-foot">Click or press ${ids.map((_, i) => `<kbd>${i + 1}</kbd>`).join('')}. Perks last for this run.</div>
    </div>`;
    el.querySelectorAll('.perk-pick').forEach((b) => b.addEventListener('click', () => pick(+b.dataset.i)));
    el.classList.remove('hidden');
    return true;
  }
  function pick(i) {
    if (!offer || i >= offer.length) return;
    const id = offer[i];
    perks.take(id);
    close();
    onPick?.(id, perks.level(id));
  }
  addEventListener('keydown', (e) => {
    if (!offer) return;
    if (/^[1-9]$/.test(e.key) && +e.key <= offer.length) {
      e.stopImmediatePropagation();
      pick(+e.key - 1);
    }
  }, true);

  return {
    get open() {
      return !!offer;
    },
    get offer() {
      return offer;
    },
    show,
    pick,
    close,
  };
}
