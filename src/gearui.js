// Gear screen (I) and loot chests (pick 1 of 3 after a guardian, 2 picks at the end).
// Both pause the run while open. Uses the theme tokens from style.css.
import { SLOTS, RARITY, itemHtml, slotName, tierCap, STATS } from './gear.js';

export function createGearUI({ kit, hudEl, getTier, getUnlocked, onChange, onLoot, party }) {
  const el = document.createElement('div');
  el.className = 'gear-ui hidden';
  document.body.appendChild(el);
  const toast = document.createElement('div');
  toast.className = 'gear-toast';
  hudEl.appendChild(toast);
  let mode = null; // 'screen' | 'chest'
  let chest = null;

  function close() {
    mode = null;
    chest = null;
    el.classList.add('hidden');
    el.innerHTML = '';
  }

  function note(html) {
    toast.innerHTML = html;
    toast.classList.remove('show');
    void toast.offsetWidth;
    toast.classList.add('show');
  }

  // ---- Chest ----
  function openChest(items, picks, title, onDone) {
    mode = 'chest';
    chest = { items, picks, taken: new Set(), onDone, title };
    renderChest();
    el.classList.remove('hidden');
  }
  function renderChest() {
    const { items, picks, taken, title } = chest;
    el.innerHTML = `<div class="gear-modal chest panel">
      <div class="gm-eyebrow">${title}</div>
      <h2>Choose ${picks - taken.size === 1 ? 'one' : picks - taken.size}</h2>
      <div class="chest-row">${items.map((it, i) => {
        const cur = kit.equipped[it.slot];
        const cmp = cur ? `<div class="gi-cmp">Equipped: ${cur.name} (${cur.ilvl})</div>` : '<div class="gi-cmp">Slot empty</div>';
        return `<button class="chest-pick ${taken.has(i) ? 'taken' : ''}" data-i="${i}"><kbd>${i + 1}</kbd>${itemHtml(it, cmp)}</button>`;
      }).join('')}</div>
      <div class="gm-foot">Click or press ${items.map((_, i) => `<kbd>${i + 1}</kbd>`).join('')}. Better items are equipped for you.</div>
    </div>`;
    el.querySelectorAll('.chest-pick').forEach((b) => b.addEventListener('click', () => takeChest(+b.dataset.i)));
  }
  function takeChest(i) {
    if (!chest || chest.taken.has(i) || i >= chest.items.length) return;
    chest.taken.add(i);
    const it = chest.items[i];
    const eq = kit.add(it);
    onChange();
    onLoot?.(it);
    note(`<b style="color:${RARITY[it.rarity].color}">${it.name}</b> ${eq ? 'equipped' : 'added to your bag'}`);
    if (chest.taken.size >= chest.picks) {
      const done = chest.onDone;
      close();
      done?.();
    } else renderChest();
  }

  // ---- Gear screen ----
  function openScreen() {
    mode = 'screen';
    renderScreen();
    el.classList.remove('hidden');
  }
  function renderScreen() {
    const cap = tierCap(getUnlocked());
    const b = kit.bonuses();
    const { t } = kit.totals();
    const stats = Object.keys(STATS).map((k) => `<li><span>${STATS[k].name}</span><b>${t[k]}</b><i>${STATS[k].fmt(t[k])}</i></li>`).join('');
    const fx = [...b.fx];
    el.innerHTML = `<div class="gear-modal screen panel">
      <div class="gm-head"><div><div class="gm-eyebrow">The exile's kit</div><h2>Gear</h2></div>
        <div class="gm-ilvl"><span>Item level</span><b>${kit.itemLevel}</b><i>Trial ${getTier()} drops ${(getTier() - 1) * 10 + 1} to ${tierCap(getTier())}</i></div>
        <div class="gm-sap"><span>Sap</span><b>${kit.sap}</b></div>
        <button class="gm-close">Close <kbd>I</kbd></button></div>
      <div class="gm-body">
        <div class="gm-slots">${SLOTS.map((s) => {
          const it = kit.equipped[s];
          const up = it ? `<button class="gi-up" data-slot="${s}" ${it.ilvl >= cap || kit.sap < kit.upgradeCost(it) ? 'disabled' : ''}>Upgrade +1 (${kit.upgradeCost(it)} sap)</button>` : '';
          return `<div class="gm-slot"><div class="gm-slotname">${slotName(s)}</div>${itemHtml(it, up)}</div>`;
        }).join('')}</div>
        <div class="gm-side">
          <h3>Totals</h3><ul class="gm-stats">${stats}</ul>
          ${fx.length ? `<h3>Effects</h3><div class="gm-fx">${SLOTS.map((sl) => kit.equipped[sl]).filter((it) => it && it.effect).map((it) => `<div><b style="color:${RARITY[it.rarity].color}">${it.effectName}</b> ${it.effectDesc}</div>`).join('')}</div>` : ''}
          <h3>Bag <small>${kit.bag.length}/30 · click to equip, right click to salvage</small></h3>
          <div class="gm-bag">${kit.bag.map((it, i) => `<button class="bag-item" data-i="${i}" style="--rc:${RARITY[it.rarity].color}" title="${it.name}"><b>${it.ilvl}</b><span>${slotName(it.slot)}</span></button>`).join('') || '<div class="gm-empty">Guardians drop chests. Beat one to fill your bag.</div>'}</div>
          <div class="gm-hover"></div>
          <h3>Party</h3>
          <label class="gm-toggle"><input type="checkbox" class="chat-toggle" ${party.chatOn ? 'checked' : ''}/> Teammate chat lines</label>
        </div>
      </div>
    </div>`;
    el.querySelector('.gm-close').addEventListener('click', close);
    el.querySelectorAll('.gi-up').forEach((btn) => btn.addEventListener('click', () => {
      if (kit.upgrade(kit.equipped[btn.dataset.slot], cap)) {
        onChange();
        renderScreen();
      }
    }));
    const hover = el.querySelector('.gm-hover');
    el.querySelectorAll('.bag-item').forEach((btn) => {
      const it = kit.bag[+btn.dataset.i];
      btn.addEventListener('mouseenter', () => (hover.innerHTML = itemHtml(it, `<div class="gi-cmp">Equipped: ${kit.equipped[it.slot] ? `${kit.equipped[it.slot].name} (${kit.equipped[it.slot].ilvl})` : 'nothing'}</div>`)));
      btn.addEventListener('mouseleave', () => (hover.innerHTML = ''));
      btn.addEventListener('click', () => {
        kit.equip(it);
        onChange();
        renderScreen();
      });
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const sap = kit.salvage(it);
        note(`Salvaged ${it.name} for ${sap} sap`);
        renderScreen();
      });
    });
    el.querySelector('.chat-toggle').addEventListener('change', (e) => party.setChat(e.target.checked));
  }

  addEventListener('keydown', (e) => {
    if (!mode) return;
    const k = e.key.toLowerCase();
    if (mode === 'chest' && /^[1-9]$/.test(k) && +k <= chest.items.length) takeChest(+k - 1);
    if (mode === 'screen' && (k === 'escape' || k === 'i')) {
      e.stopImmediatePropagation();
      close();
    }
  }, true);

  return {
    get open() {
      return !!mode;
    },
    get mode() {
      return mode;
    },
    openChest,
    toggleScreen() {
      if (mode === 'screen') close();
      else if (!mode) openScreen();
    },
    note,
    close,
  };
}
