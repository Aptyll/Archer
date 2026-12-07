// What a controller changes on screen, and nothing about how it plays:
//
//   Hints   : while a pad is the device in use, every <kbd> key hint shows the pad's
//             button instead (named for the pad's family: Xbox, PlayStation, Nintendo),
//             and goes back the moment the keyboard or mouse is used. New UI gets it
//             for free: a <kbd> whose key the pad has a button for is swapped, any
//             other is left as it is.
//   Focus   : screens made of buttons (pause, end card, gear, chests) get a highlight
//             that the d-pad or left stick moves and A presses. Nothing is focused
//             for the mouse.
//
// src/gamepad.js owns both: it moves the focus and updates the hints once per frame.

// Button names per family, by position on the pad.
const NAMES = {
  xbox: { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', start: 'Menu', view: 'View', r3: 'R3' },
  ps: { a: '✕', b: '○', x: '□', y: '△', lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2', start: 'Options', view: 'Create', r3: 'R3' },
  nintendo: { a: 'B', b: 'A', x: 'Y', y: 'X', lb: 'L', rb: 'R', lt: 'ZL', rt: 'ZR', start: '+', view: '−', r3: 'R3' },
};
// The button names of a pad family, for a screen that draws the pad's controls itself.
export const padNames = (family) => NAMES[family] || NAMES.xbox;
const COMMON = { ls: 'L stick', rs: 'R stick', dv: 'D-pad ↑↓', dh: 'D-pad ←→', left: 'D-pad ←', right: 'D-pad →' };

// Key hint (the text inside a <kbd>) to pad control, most specific place first.
// null hides the hint (the pad needs no key there). A key no rule names is left alone.
const RULES = [
  ['.gm-foot', { 1: 'a', 2: null, 3: null, 4: null }],
  ['.chest-pick', { 1: null, 2: null, 3: null, 4: null }],
  ['.party-orders', { 1: 'r3', 2: 'left', 3: 'right', I: '{start} {x}' }],
  ['.sb-close', { K: 'b' }],
  ['.abil-keys', { Q: 'x', E: 'rb', R: 'y', K: '{start} {r3}' }],
  ['#wardrobe', { R: 'y', Esc: 'b', C: 'b', W: 'dv', S: null, A: 'dh', D: null }],
  [null, { W: 'ls', Mouse: 'rs', LMB: 'rt', 'Hold LMB': 'Hold {rt}', Space: 'lb', Shift: 'lt', Wheel: 'dv', Esc: 'b', Enter: 'y', R: 'view', C: 'y', I: 'x', Q: 'lb', E: 'rb', K: 'r3' }],
];
// A, S, D are only hidden as the rest of a W A S D group (their neighbour is the W).
const WASD_REST = new Set(['A', 'S', 'D']);
// Plain text that names the mouse: [selector, text for a pad].
const TEXTS = [['.title-prompt span', 'Press {a} to begin']];

const CSS = `
kbd[data-pad-hide] { display: none; }
body.pad .pad-focus { outline: 2px solid var(--gold-hi); outline-offset: 3px; border-radius: 6px; box-shadow: 0 0 0 5px rgba(240, 211, 145, 0.16); }
`;

export function createPadHints({ input, active }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  let shown = null; // the family the hints are showing, or null for the keyboard

  const label = (what, names) => {
    const fill = (k) => names[k] || COMMON[k] || k;
    return what.includes('{') ? what.replace(/\{(\w+)\}/g, (_, k) => fill(k)) : fill(what);
  };

  function controlFor(el, key) {
    for (const [within, map] of RULES) {
      if (within && !el.closest(within)) continue;
      if (key in map) return map[key];
    }
    if (WASD_REST.has(key)) {
      for (const sib of el.parentElement?.children || []) if (sib !== el && sib.tagName === 'KBD' && (sib.dataset.key ?? sib.textContent) === 'W') return null;
    }
    return undefined;
  }

  function restore(el) {
    if (el.dataset.key !== undefined) el.textContent = el.dataset.key;
    delete el.dataset.key;
    delete el.dataset.pad;
    delete el.dataset.padHide;
  }

  function apply(family) {
    const names = NAMES[family] || NAMES.xbox;
    for (const el of document.querySelectorAll('kbd')) {
      if (el.dataset.pad === family) continue;
      if (el.dataset.key !== undefined) restore(el);
      const key = el.textContent;
      const what = controlFor(el, key);
      el.dataset.pad = family; // seen, whatever the outcome
      if (what === undefined) continue;
      el.dataset.key = key;
      if (what === null) el.dataset.padHide = '';
      else el.textContent = label(what, names);
    }
    for (const [sel, text] of TEXTS) {
      for (const el of document.querySelectorAll(sel)) {
        if (el.dataset.pad === family) continue;
        if (el.dataset.key === undefined) el.dataset.key = el.textContent;
        el.dataset.pad = family;
        el.textContent = label(text, names);
      }
    }
  }

  function revert() {
    for (const el of document.querySelectorAll('[data-pad]')) restore(el);
  }

  return {
    // Once per rendered frame. Cheap: a few dozen elements, most already done.
    update() {
      const rec = input.device === 'pad' ? active() : null;
      const family = rec ? rec.family : null;
      if (!family) {
        if (shown) {
          shown = null;
          document.body.classList.remove('pad');
          delete document.body.dataset.padFamily;
          revert();
        }
        return;
      }
      if (!shown) document.body.classList.add('pad');
      shown = family;
      document.body.dataset.padFamily = family;
      apply(family);
    },
    get family() {
      return shown;
    },
  };
}

// The highlight a pad moves around a screen of buttons.
export function createPadFocus() {
  let root = null;
  let cur = null;
  let last = null; // centre of the last focused element, to find its successor after a re-render
  const visible = (el) => {
    if (el.disabled || el.closest('.hidden')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== 'hidden';
  };
  const items = () => (root ? [...root.querySelectorAll('button, a[href], input, select')].filter(visible) : []);
  const centre = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };

  function set(el) {
    if (el === cur) return;
    if (cur) {
      cur.classList.remove('pad-focus');
      cur.dispatchEvent(new MouseEvent('mouseleave'));
    }
    cur = el || null;
    if (cur) {
      cur.classList.add('pad-focus');
      // Screens that explain an item on hover explain the focused one.
      cur.dispatchEvent(new MouseEvent('mouseenter'));
      cur.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      last = centre(cur);
    }
  }

  return {
    // Every frame a button screen is up: `el` is the screen, `first` a selector for
    // where the highlight starts. Call with null when no such screen is up.
    sync(el, first) {
      if (el !== root) {
        set(null);
        root = el;
        last = null;
      }
      if (!root) return;
      if (cur && cur.isConnected && visible(cur)) return;
      const list = items();
      if (!list.length) return set(null);
      if (cur && last) {
        // The screen was drawn again: the button now nearest to where the highlight was.
        let best = null;
        let bd = Infinity;
        for (const it of list) {
          const c = centre(it);
          const d = Math.hypot(c.x - last.x, c.y - last.y);
          if (d < bd) {
            bd = d;
            best = it;
          }
        }
        cur = null;
        return set(best);
      }
      cur = null;
      const start = first && [...root.querySelectorAll(first)].find(visible);
      set(start || list.find((it) => it.classList.contains('primary')) || list[0]);
    },
    // 'up' | 'down' | 'left' | 'right': the nearest button that way, if any.
    move(dir) {
      if (!cur) return;
      const dx = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
      const dy = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
      const from = centre(cur);
      let best = null;
      let bs = Infinity;
      for (const it of items()) {
        if (it === cur) continue;
        const c = centre(it);
        const along = (c.x - from.x) * dx + (c.y - from.y) * dy;
        if (along < 4) continue;
        const across = Math.abs((c.x - from.x) * dy) + Math.abs((c.y - from.y) * dx);
        const score = along + across * 2.5;
        if (score < bs) {
          bs = score;
          best = it;
        }
      }
      if (best) set(best);
    },
    // Press the highlighted button. False when nothing is highlighted.
    press() {
      if (!cur || !cur.isConnected) return false;
      cur.click();
      return true;
    },
    get current() {
      return cur;
    },
  };
}
