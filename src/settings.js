import { store } from './store.js';

// Settings: the player's own preferences, one plaque inside the pause screen.
//
// A setting is a row. Any module can add its own with `settings.add(row)`, so a new
// system brings its option along instead of growing this file:
//
//   settings.add({ id: 'rumble', group: 'Controller', label: 'Vibration',
//                  type: 'range', def: 100, apply: (v) => (PAD.rumble = v / 100) });
//
// Row types:
//   range  : a value from `min` to `max` (0 to 100) in `step`s (10), shown as a meter
//            between a minus and a plus button. `format(v)` words the value.
//   toggle : on or off.
//   action : a button with `text` that calls `run()`.
// A range or toggle is kept here (one JSON entry in the browser, key `archer-settings`)
// and handed to `apply(value, byPlayer)` once when the row is added and again on every
// change. A row whose value lives elsewhere gives `get()` and `set(value)` instead.
// `when()` hides a row that cannot work on this device. `hint` is one quiet line under
// the label.
//
// Every control is a plain button, so the mouse, a touch, the keyboard's Tab and the
// controller's highlight (src/padui.js looks for visible buttons inside #pause) all
// work the same way with no code per device. Escape, or B on a controller, goes back
// to the pause menu.
const KEY = 'archer-settings';
// The order groups show in. A group that is not listed here shows after these.
const GROUPS = ['Sound', 'Screen', 'Game', 'Controller', 'Touch'];

// Values the game loop reads every frame, kept here so it does not look rows up.
export const OPTIONS = { shake: 1 };

function createSettings() {
  const rows = [];
  let saved = {};
  try {
    saved = JSON.parse(store.get(KEY) || '{}') || {};
  } catch {
    saved = {};
  }
  let root = null; // #pause
  let panel = null;
  let list = null;
  let open = false;

  const clamp = (r, v) => Math.min(r.max, Math.max(r.min, Math.round(v / r.step) * r.step));
  const read = (r) => {
    if (r.get) return r.get();
    const v = saved[r.id];
    if (r.type === 'toggle') return typeof v === 'boolean' ? v : !!r.def;
    return typeof v === 'number' && isFinite(v) ? clamp(r, v) : r.def;
  };
  const write = (r, v) => {
    if (r.type === 'range') v = clamp(r, v);
    if (r.set) r.set(v);
    else {
      saved[r.id] = v;
      store.set(KEY, JSON.stringify(saved));
    }
    r.apply?.(v, true);
    update();
  };

  function build() {
    if (!list) return;
    list.innerHTML = '';
    let group = null;
    for (const r of rows) {
      if (r.when && !r.when()) {
        r.el = null;
        continue;
      }
      if (r.group !== group) {
        group = r.group;
        const h = document.createElement('div');
        h.className = 'set-group';
        h.textContent = group;
        list.append(h);
      }
      const el = document.createElement('div');
      el.className = 'set-row';
      el.dataset.id = r.id;
      const label = `<span class="set-label">${r.label}${r.hint ? `<small>${r.hint}</small>` : ''}</span>`;
      if (r.type === 'range') {
        el.innerHTML = `${label}<span class="set-ctl">
          <button class="set-step" data-d="-1" aria-label="Lower ${r.label}">&minus;</button>
          <span class="set-meter"><i></i></span>
          <button class="set-step" data-d="1" aria-label="Raise ${r.label}">+</button>
          <b class="set-val"></b></span>`;
        el.querySelectorAll('.set-step').forEach((b) => b.addEventListener('click', () => write(r, read(r) + r.step * +b.dataset.d)));
        // A click or a drag on the meter sets the value where the pointer is.
        const meter = el.querySelector('.set-meter');
        const at = (e) => {
          const box = meter.getBoundingClientRect();
          write(r, r.min + ((e.clientX - box.left) / box.width) * (r.max - r.min));
        };
        meter.addEventListener('pointerdown', (e) => {
          meter.setPointerCapture?.(e.pointerId);
          at(e);
        });
        meter.addEventListener('pointermove', (e) => e.buttons && at(e));
      } else if (r.type === 'toggle') {
        el.innerHTML = `${label}<span class="set-ctl"><button class="set-toggle" aria-label="${r.label}"></button></span>`;
        el.querySelector('button').addEventListener('click', () => write(r, !read(r)));
      } else {
        el.innerHTML = `${label}<span class="set-ctl"><button class="set-action">${r.text}</button></span>`;
        el.querySelector('button').addEventListener('click', () => r.run());
      }
      r.el = el;
      list.append(el);
    }
    update();
  }

  // Show each row's value as it stands, without drawing the rows again (a controller's
  // highlight stays on the button it was on).
  function update() {
    for (const r of rows) {
      if (!r.el) continue;
      const v = read(r);
      if (r.type === 'range') {
        r.el.querySelector('.set-meter i').style.width = `${((v - r.min) / (r.max - r.min)) * 100}%`;
        r.el.querySelector('.set-val').textContent = r.format ? r.format(v) : `${v}%`;
      } else if (r.type === 'toggle') {
        const b = r.el.querySelector('button');
        b.setAttribute('aria-pressed', v ? 'true' : 'false');
        b.textContent = v ? 'On' : 'Off';
      }
    }
  }

  const api = {
    // Add a row. Rows show under their group's heading.
    add(row) {
      const r = { group: 'Game', type: 'toggle', min: 0, max: 100, step: 10, ...row };
      rows.push(r);
      // Groups in the order of GROUPS (a new name goes last); rows in the order added.
      const rank = (x) => (GROUPS.includes(x.group) ? GROUPS.indexOf(x.group) : GROUPS.length);
      rows.sort((x, y) => rank(x) - rank(y)); // stable
      if (r.type !== 'action' && !r.get) r.apply?.(read(r), false);
      if (open) build();
      return api;
    },
    // The value of a row, by id.
    value(id) {
      const r = rows.find((x) => x.id === id);
      return r ? read(r) : undefined;
    },
    // Put the plaque inside the pause screen and wire the button that opens it.
    mount(pauseEl) {
      root = pauseEl;
      if (!root || panel) return api;
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = new URL('./settings.css', import.meta.url).href;
      document.head.append(css);
      panel = document.createElement('div');
      panel.className = 'menu panel plaque settings';
      panel.id = 'settings';
      panel.innerHTML = `
        <div class="eyebrow">The trial waits</div>
        <h2>Settings</h2>
        <div class="set-list"></div>
        <button id="settings-back" class="primary">Back <kbd>Esc</kbd></button>`;
      root.append(panel);
      list = panel.querySelector('.set-list');
      panel.querySelector('#settings-back').addEventListener('click', () => api.close());
      root.querySelector('#open-settings')?.addEventListener('click', () => api.show());
      // However the pause screen leaves (resume, a restart, R), the settings leave with
      // it, so the next pause opens on the pause menu.
      new MutationObserver(() => root.classList.contains('hidden') && api.close()).observe(root, { attributes: true, attributeFilter: ['class'] });
      // Values that change outside this screen while it is up: M mutes, F11 or the
      // browser leaves full screen.
      addEventListener('keydown', () => open && setTimeout(update));
      document.addEventListener('fullscreenchange', () => open && update());
      return api;
    },
    show() {
      if (!panel || open) return;
      open = true;
      build();
      root.classList.add('in-settings');
    },
    close() {
      if (!open) return;
      open = false;
      root.classList.remove('in-settings');
    },
    // Escape: true when it closed this screen, so the caller does not also unpause.
    back() {
      if (!open) return false;
      api.close();
      return true;
    },
    refresh: update,
    get open() {
      return open;
    },
  };
  return api;
}

export const settings = createSettings();

// Rows that need nothing from the game.
settings.add({
  id: 'shake', group: 'Screen', label: 'Screen shake', type: 'range', def: 100,
  apply: (v) => (OPTIONS.shake = v / 100),
  format: (v) => (v ? `${v}%` : 'Off'),
});
settings.add({
  id: 'fullscreen', group: 'Screen', label: 'Full screen', type: 'toggle',
  when: () => !!document.fullscreenEnabled,
  get: () => !!document.fullscreenElement,
  set: (on) => {
    const done = on ? document.documentElement.requestFullscreen?.() : document.exitFullscreen?.();
    done?.catch?.(() => {});
  },
});

// The rows that reach into the game, added by main.js once those parts exist.
export function gameSettings({ sfx, party, replayWarmup }) {
  settings.add({
    id: 'volume', group: 'Sound', label: 'Volume', type: 'range', def: 70,
    apply: (v, byPlayer) => sfx.setVolume(v / 100, byPlayer),
    format: (v) => (sfx.muted ? 'Muted' : v ? `${v}%` : 'Off'),
  });
  settings.add({
    id: 'chat', group: 'Game', label: 'Teammate chat', hint: 'Short lines your AI teammates say',
    type: 'toggle', get: () => party.chatOn, set: (on) => party.setChat(on),
  });
  settings.add({
    id: 'warmup', group: 'Game', label: 'Warm-up', hint: 'Restarts the run with the first lesson',
    type: 'action', text: 'Play it again', run: replayWarmup,
  });
}
