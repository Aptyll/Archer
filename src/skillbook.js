// The skill book (K): choose which abilities sit on Q, E and R.
//
// Three slots at the top show what is equipped; below them the pool, one card per
// ability (src/abilities.js POOL). Pick a slot, then a card. An ultimate always goes to
// R. With the pointer (or the controller's highlight) on a card, pressing Q, E or R puts
// it straight on that key. The run is paused while the book is open; an ability changed
// during a fight starts on its cooldown (abilities.equip), so the book is no way around
// one.
//
// Everything is a plain button, so the mouse, touch, Tab and a controller's highlight
// (src/padui.js) all work with no code per device. It opens on K, on the `skills` press
// of the input layer (the touch button, the small K beside the ability icons) and
// closes on K or Escape.
import { POOL, SLOT_KEYS, ABIL } from './abilities.js';
import { pauseMenu } from './pausemenu.js';

const SLOT_WORD = ['Skill', 'Skill', 'Ultimate'];

/**
 * g: { abilities, input, canOpen(), isPaused(), isOver(), setPaused(bool), sfx }
 */
export function createSkillBook(g) {
  const { abilities, input } = g;
  const body = document.body;
  const el = document.createElement('div');
  el.className = 'skillbook hidden';
  body.appendChild(el);
  let open = false;
  let slot = 0; // the slot a picked card goes to
  let resume = false; // the book paused the run, so closing it resumes
  let over = null; // the card under the pointer or the controller's highlight
  let built = false;

  const card = (a) => `<button class="sb-card${a.slot === 'ult' ? ' ult' : ''}" data-id="${a.id}">
      <span class="sb-ic">${a.icon}</span>
      <span class="sb-body"><span class="sb-name">${a.name}<span class="sb-kind">${a.kind}</span></span><span class="sb-what">${a.what}</span></span>
      <span class="sb-cd">${ABIL[a.id].cd} s</span><kbd class="sb-on"></kbd></button>`;

  function build() {
    built = true;
    el.innerHTML = `<div class="sb panel plaque abil-keys">
      <div class="sb-head"><div><div class="eyebrow">The hunter's craft</div><h2>Abilities</h2></div><button class="sb-close">Close <kbd>K</kbd></button></div>
      <div class="sb-slots">${SLOT_KEYS.map((k, i) => `<button class="sb-slot${i === 2 ? ' ult' : ''}" data-slot="${i}"><kbd>${k}</kbd><span class="sb-ic"></span><span><span class="sb-name"></span><span class="sb-sub">${SLOT_WORD[i]}</span></span></button>`).join('')}</div>
      <div class="sb-note">Pick a slot, then an ability. <b>${SLOT_KEYS[0]}</b> and <b>${SLOT_KEYS[1]}</b> take any skill, <b>${SLOT_KEYS[2]}</b> takes an ultimate.</div>
      <h3>Skills <small>for ${SLOT_KEYS[0]} and ${SLOT_KEYS[1]}</small></h3>
      <div class="sb-grid">${POOL.filter((a) => a.slot === 'skill').map(card).join('')}</div>
      <h3>Ultimates <small>for ${SLOT_KEYS[2]}: strong, with long cooldowns</small></h3>
      <div class="sb-grid">${POOL.filter((a) => a.slot === 'ult').map(card).join('')}</div>
      <div class="sb-foot">An ability changed during a fight starts on its cooldown. A perfect shot that lands shortens every cooldown.</div>
    </div>`;
    el.querySelector('.sb-close').addEventListener('click', hide);
    for (const b of el.querySelectorAll('.sb-slot')) {
      b.addEventListener('click', () => {
        slot = +b.dataset.slot;
        refresh();
      });
    }
    for (const b of el.querySelectorAll('.sb-card')) {
      const a = POOL.find((x) => x.id === b.dataset.id);
      b.addEventListener('mouseenter', () => (over = a));
      b.addEventListener('mouseleave', () => over === a && (over = null));
      b.addEventListener('click', () => pick(a, a.slot === 'ult' ? 2 : slot < 2 ? slot : 0));
    }
  }

  // Marks the equipped cards and fills the slots, without rebuilding the page (the
  // pointer stays on its card, the controller's highlight stays where it is).
  function refresh() {
    const kit = abilities.kit;
    el.querySelectorAll('.sb-slot').forEach((b, i) => {
      const a = abilities.def(i);
      b.classList.toggle('on', i === slot);
      b.querySelector('.sb-ic').innerHTML = a.icon;
      b.querySelector('.sb-name').textContent = a.name;
    });
    const want = slot === 2 ? 'ult' : 'skill';
    for (const b of el.querySelectorAll('.sb-card')) {
      const a = POOL.find((x) => x.id === b.dataset.id);
      const at = kit.indexOf(a.id);
      b.classList.toggle('eq', at >= 0);
      b.classList.toggle('dim', a.slot !== want);
      b.querySelector('.sb-on').textContent = at >= 0 ? SLOT_KEYS[at] : '';
      // A hint swapped for a controller button is stale once the key behind it changes.
      delete b.querySelector('.sb-on').dataset.pad;
      delete b.querySelector('.sb-on').dataset.key;
    }
  }

  function pick(a, i) {
    if ((a.slot === 'ult') !== (i === 2)) return false;
    slot = i;
    const changed = abilities.equip(i, a.id);
    if (changed) g.sfx?.ui?.('click');
    refresh();
    return changed;
  }

  function show() {
    if (open || !g.canOpen()) return;
    open = true;
    resume = !g.isPaused() && !g.isOver();
    if (resume) g.setPaused(true);
    if (!built) build();
    over = null;
    refresh();
    body.classList.add('book-open');
    el.classList.remove('hidden');
    g.sfx?.ui?.('open');
  }
  function hide() {
    if (!open) return;
    open = false;
    el.classList.add('hidden');
    body.classList.remove('book-open');
    if (resume) g.setPaused(false);
    resume = false;
  }
  const toggle = () => (open ? hide() : show());

  // Keys. Captured on the window, before the game's own handler: while the book is
  // open no key reaches the game (R would restart a paused run).
  addEventListener(
    'keydown',
    (e) => {
      const k = e.key.toLowerCase();
      if (!open) {
        if (k === 'k' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && g.canOpen()) {
          e.stopImmediatePropagation();
          show();
        }
        return;
      }
      if (/^f\d+$/.test(k) || e.ctrlKey || e.metaKey) return; // the browser's own keys
      e.stopImmediatePropagation();
      if (k === 'escape' || k === 'k') return hide();
      const i = SLOT_KEYS.findIndex((s) => s.toLowerCase() === k);
      if (i < 0 || e.repeat) return;
      // On a card: put it on that key. Elsewhere: choose that slot.
      if (over) pick(over, i);
      else {
        slot = i;
        refresh();
      }
    },
    true,
  );
  input.on('skills', toggle);

  // Its line in the pause menu (src/pausemenu.js), between the wardrobe and the gear.
  pauseMenu.add({ id: 'abilities', label: 'Abilities', key: 'K', order: 45, run: show });

  return {
    get open() {
      return open;
    },
    show,
    hide,
    toggle,
    pick: (id, i) => pick(POOL.find((a) => a.id === id), i),
  };
}
