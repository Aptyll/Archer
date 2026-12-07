import { WAVES, waveAt } from './trial.js';
import { stageOf, worldIndex, firstLevel } from './worlds.js';
import { padNames } from './padui.js';

// The pause screen (Esc, Start on a controller, the pause button on a phone).
// Noah's pick (7 December): "the quiet list". No panel: a short column of words on the
// left of the dimmed glade, an arrow marks the choice, and the fight stays in view on
// the right. A page (Records, Controls, Settings) opens beside the list; on a narrow
// window or a phone it takes the list's place and gets a Back button.
//
// An entry is a line in the list, and a module brings its own, so a new screen never
// edits this file:
//
//   pauseMenu.add({ id: 'wardrobe', label: 'Wardrobe', key: 'C', order: 40, run: open });
//   pauseMenu.add({ id: 'settings', label: 'Settings', order: 90, page: element,
//                   onShow() {}, onHide() {} });
//
//   run   : the entry does something and leaves the list (a screen of its own).
//   page  : an element shown beside the list while the entry is open.
//   key   : the key hint on the line (a controller shows its own button for it).
//   when  : () => false leaves the entry out (a system that is off).
//   order : where the line sits. 10 Resume, 20 Restart run, then after a gap
//           40 Wardrobe, 50 Gear, 60 Records, 70 Controls, 90 Settings.
//
// Every line is a plain button, so the mouse, a touch, the arrow keys with Enter and
// the controller's highlight (src/padui.js) all work with no code per device. Escape,
// or B on a controller, closes an open page first and resumes after that.
// `pauseMenu.bind({...})` adds a line under the controls picture.

const ICON = {
  lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8.2 10.5V7.6a3.8 3.8 0 0 1 7.6 0v2.9"/></svg>',
};
const mouse = (lit) =>
  `<svg class="pz-mouse" viewBox="0 0 50 74" aria-hidden="true"><rect class="body" x="2" y="2" width="46" height="70" rx="23"/>${lit === 'left' ? '<path class="lit" d="M3.4 29V25A21.6 21.6 0 0 1 24 3.4V29z"/>' : ''}<path class="ln" d="M2 30h46M25 2v28"/><rect class="wh${lit === 'wheel' ? ' lit' : ''}" x="21" y="9" width="8" height="15" rx="4"/></svg>`;
const stick = (letter) => `<span class="pz-stick"><i>${letter}</i></span>`;
const thumb = (kind) =>
  kind === 'drag'
    ? '<svg class="pz-thumb" viewBox="0 0 74 50" aria-hidden="true"><circle class="body" cx="20" cy="25" r="15"/><path class="ln" d="M38 25h26M56 17l9 8-9 8"/></svg>'
    : kind === 'pinch'
      ? '<svg class="pz-thumb" viewBox="0 0 74 50" aria-hidden="true"><circle class="body" cx="15" cy="34" r="11"/><circle class="body" cx="59" cy="16" r="11"/><path class="ln" d="M28 28l18-7"/></svg>'
      : '<svg class="pz-thumb" viewBox="0 0 50 50" aria-hidden="true"><circle class="body" cx="25" cy="25" r="21"/><circle class="lit" cx="25" cy="25" r="8"/></svg>';

// One bead per level of a world, a diamond for a guardian's level. `done` levels are
// filled, `at` is a ring. `first` is the world's first level (1 for the glade): a run
// goes on past ten levels, into worlds with their own guardians (src/worlds.js).
function beads(done, at, first = 1) {
  let s = '';
  for (let w = 1; w <= WAVES.length; w++) s += `<i class="${waveAt(first + w - 1).guardian ? 'g ' : ''}${w <= done ? 'd' : w === at ? 'c' : ''}"></i>`;
  return `<span class="pz-beads">${s}</span>`;
}

function createPauseMenu() {
  const entries = [];
  const binds = [];
  let root = null;
  let nav = null;
  let pane = null;
  let runEl = null;
  let cur = null; // the entry whose page is open
  let sel = null; // the line the arrow points at
  let shown = false;
  let rec = null; // what the Records page shows (from main.js)
  let device = null; // which controls picture is up; null follows the device in use
  // The built-in pages. Each draws into an inner element, so the page keeps its Back button.
  const recordsPage = document.createElement('div');
  const controlsPage = document.createElement('div');
  const recordsEl = recordsPage.appendChild(document.createElement('div'));
  const controlsEl = controlsPage.appendChild(document.createElement('div'));

  const visible = (e) => !e.when || e.when();
  // Another screen is drawn over the pause screen: its keys are not ours.
  const covered = () => /\b(wardrobe-open|book-open)\b/.test(document.body.className) || !!document.querySelector('.gear-ui:not(.hidden)');
  // A narrow window or a phone shows a page in place of the list.
  const stacked = () => !!nav && getComputedStyle(nav.closest('.pz-col')).display === 'none';

  function button(e) {
    const b = document.createElement('button');
    b.className = `pz-item${e.id === 'resume' ? ' primary' : ''}`;
    b.id = e.btn || `open-${e.id}`;
    b.innerHTML = `<span>${e.label}</span>${e.key ? `<kbd>${e.key}</kbd>` : ''}`;
    b.addEventListener('click', () => {
      if (e.page) (cur === e ? api.close() : api.show(e.id));
      else e.run?.();
    });
    // The arrow follows the pointer and the controller's highlight (which sends this).
    b.addEventListener('mouseenter', () => select(b));
    return b;
  }

  function select(b) {
    if (sel === b) return;
    sel?.classList.remove('sel');
    sel = b || null;
    sel?.classList.add('sel');
  }

  // Lay the lines out in order, with a gap between the run's own actions and the pages.
  function build() {
    if (!nav) return;
    nav.textContent = '';
    let last = 0;
    for (const e of entries) {
      e.el ||= button(e);
      if (!visible(e)) continue;
      if (last && last < 30 && e.order >= 30) nav.append(Object.assign(document.createElement('span'), { className: 'pz-gap' }));
      nav.append(e.el);
      last = e.order;
      if (e.page && e.page.parentNode !== pane) {
        const page = e.page;
        page.classList.add('pz-page');
        page.dataset.page = e.id;
        if (!page.querySelector('.pz-back')) {
          const back = document.createElement('button');
          back.className = 'pz-back';
          back.id = `${e.id}-back`;
          back.innerHTML = 'Back <kbd>Esc</kbd>';
          back.addEventListener('click', () => api.close());
          page.append(back);
        }
        pane.append(page);
      }
    }
  }

  // The line at the top of the column: the run as beads, and where it stands in words.
  function drawRun(run) {
    if (!runEl || !run) return;
    const w = run.wave | 0;
    // The beads are the ten levels of the world the run is in; the words count the whole run.
    const s = w ? stageOf(w) : 0;
    runEl.innerHTML = `${beads(run.fighting ? s - 1 : s, run.fighting ? s : 0, firstLevel(worldIndex(w)))}<span>${run.label || ''}${w ? `, level ${w}` : ''}</span>`;
  }

  // ---- Records: the trial ladder, and the pick for the next run ----
  function drawRecords() {
    if (!rec) return;
    const rows = rec.tiers.map((t) => {
      const head = `<b>${t.numeral}</b><span class="nm">${t.name}`;
      if (t.locked && t.n > rec.pickable)
        return `<div class="pz-trial lock">${head}</span><span class="lk">${ICON.lock}Clear Trial ${rec.tiers[t.n - 2].numeral}</span></div>`;
      const note = t.locked ? 'Locked, developer pick' : t.clears ? `${t.clears === 1 ? 'Cleared once' : `Cleared ${t.clears} times`}${t.wave > WAVES.length ? `, reached level ${t.wave}` : ''}` : t.wave ? `Reached level ${t.wave}` : 'Not tried yet';
      const best = t.time || t.score ? `<span class="t">${t.time ? rec.time(t.time) : ''}<small>${t.score ? `${t.score.toLocaleString()} points` : ''}</small></span>` : '<span class="t"></span>';
      return `<button class="pz-trial${t.n === rec.next ? ' next' : ''}" data-n="${t.n}" aria-label="Trial ${t.numeral}, ${t.name}">${head}<small>${note}</small></span>${beads(t.clears ? WAVES.length : Math.max(0, t.wave - 1), t.clears ? 0 : t.wave)}${best}</button>`;
    });
    const nx = rec.tiers[rec.next - 1];
    recordsEl.innerHTML = `<div class="pz-eyebrow">Your trials</div><div class="pz-ladder">${rows.join('')}</div>
      <div class="pz-next"><b>Next run</b><span>Trial ${nx.numeral}. ${nx.rule}</span>${rec.pickable > 1 ? '<span class="keys"><kbd>Q</kbd><kbd>E</kbd></span>' : ''}</div>`;
    for (const b of recordsEl.querySelectorAll('button.pz-trial')) b.addEventListener('click', () => rec.pick?.(+b.dataset.n));
  }

  // ---- Controls: a picture per device, the one in use first ----
  function drawControls() {
    const body = document.body.classList;
    const dev = device || (body.contains('touch') ? 'touch' : body.contains('pad') ? 'pad' : 'keys');
    const N = padNames(document.body.dataset.padFamily);
    const g = (pic, label, note, cls = '') => `<div class="g ${cls}">${pic}<span>${label}${note ? `<u>${note}</u>` : ''}</span></div>`;
    const kc = (t, cls = '') => `<b class="pz-kc ${cls}">${t}</b>`;
    const minor = (keys, label, cls = '') => `<div class="${cls}">${keys.map((k) => kc(k, 's')).join('')}${label}</div>`;
    const extra = binds.filter((b) => !b.on || b.on.includes(dev)).map((b) => minor(b.keys || [], b.label, b.cls));
    let pic;
    if (dev === 'keys') {
      pic = `<div class="pz-ctl">
          ${g(`<div class="wasd">${kc('W')}${kc('A')}${kc('S')}${kc('D')}</div>`, 'Move')}
          ${g(mouse('left'), 'Aim and draw', 'hold, then let go')}
          ${g(mouse('wheel'), 'Zoom', '&nbsp;')}
          ${g(kc('Space', 'sp'), 'Roll')}
          ${g(kc('Shift', 'sh'), 'Slide')}
          ${g(`<span class="pz-dpad">${kc('Q')}${kc('E')}${kc('R')}</span>`, 'Abilities', 'K chooses them')}
        </div>
        <div class="pz-minor">${minor(['1', '2', '3'], 'Party orders')}${minor(['I'], 'Gear')}${minor(['C'], 'Wardrobe')}${minor(['M'], 'Mute')}${extra.join('')}
          ${minor(['H'], 'Hitboxes', 'devonly')}${minor(['`'], 'Tuning panel', 'devonly')}${minor([']'], 'Clear the level', 'devonly')}${minor(['F3'], 'Developer overlay')}</div>`;
    } else if (dev === 'pad') {
      pic = `<div class="pz-ctl">
          ${g(stick('L'), 'Move')}
          ${g(stick('R'), 'Aim')}
          ${g(kc(N.rt, 'tr'), 'Draw', 'hold, then let go')}
          ${g(kc(N.lb, 'tr'), 'Roll', `or ${N.a}`)}
          ${g(kc(N.lt, 'tr'), 'Slide', `or ${N.b}`)}
          ${g(`<span class="pz-dpad">${kc(N.x, 's')}${kc(N.rb, 's')}${kc(N.y, 's')}</span>`, 'Abilities', `${N.r3} while paused chooses them`)}
        </div>
        <div class="pz-minor">${minor([N.start], 'Pause')}${minor(['&uarr;', '&darr;'], 'Zoom')}${minor([N.r3, '&larr;', '&rarr;'], 'Party orders')}${minor([N.x], 'Gear, while paused')}${extra.join('')}</div>`;
    } else {
      pic = `<div class="pz-ctl">
          ${g(thumb('stick'), 'Move', 'left thumb, anywhere on the left')}
          ${g(thumb('drag'), 'Aim and draw', 'hold on the right, drag to aim yourself, lift to fire')}
          ${g(thumb('pinch'), 'Zoom', 'two fingers on one side')}
          ${g(`<span class="pz-dpad">${kc('Roll', 'rnd')}${kc('Slide', 'rnd')}</span>`, 'Roll and slide', 'the two buttons on the right')}
          ${g(`<span class="pz-dpad">${kc('', 'rnd')}${kc('', 'rnd')}${kc('', 'rnd')}</span>`, 'Abilities', 'the three round buttons: tap, or drag to aim')}
          ${g(thumb('drag').replace('pz-thumb', 'pz-thumb back'), 'Let a draw go', 'slide the thumb back, then lift')}
        </div>${extra.length ? `<div class="pz-minor">${extra.join('')}</div>` : ''}`;
    }
    const chip = (id, label) => `<button class="pz-chip${dev === id ? ' on' : ''}" data-dev="${id}">${label}</button>`;
    controlsEl.innerHTML = `<div class="pz-eyebrow">Controls</div><div class="pz-chips">${chip('keys', 'Keyboard')}${chip('pad', 'Controller')}${chip('touch', 'Touch')}</div>${pic}`;
    for (const b of controlsEl.querySelectorAll('.pz-chip'))
      b.addEventListener('click', () => {
        device = b.dataset.dev;
        drawControls();
      });
  }

  const api = {
    // Add a line to the list (see the top of this file).
    add(entry) {
      const e = { order: 80, ...entry };
      const old = entries.findIndex((x) => x.id === e.id);
      if (old >= 0) entries.splice(old, 1);
      entries.push(e);
      entries.sort((a, b) => a.order - b.order); // stable
      build();
      api.fit();
      return api;
    },
    // Add a line under the controls picture: { keys: ['View'], label, on: ['keys', 'pad', 'touch'] }
    // (`on` names the pictures it shows under; leave it out for all three).
    bind(line) {
      binds.push(line);
      return api;
    },
    // Build the screen inside #pause.
    mount(el) {
      if (!el || root) return api;
      root = el;
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = new URL('./pausemenu.css', import.meta.url).href;
      document.head.append(css);
      root.innerHTML = `
        <div class="pz-blur"></div><div class="pz-dim"></div><div class="pz-blur wide"></div><div class="pz-dim wide"></div>
        <div class="pz-col"><div class="pz-in">
          <div class="pz-run"></div>
          <h2>Paused</h2>
          <div class="pz-rule"></div>
          <nav class="pz-nav" aria-label="Pause menu"></nav>
        </div></div>
        <div class="pz-pane"></div>`;
      nav = root.querySelector('.pz-nav');
      pane = root.querySelector('.pz-pane');
      runEl = root.querySelector('.pz-run');
      build();
      // The arrow goes back to the open page's line when the pointer leaves the list.
      nav.addEventListener('mouseleave', () => cur && select(cur.el));
      // Arrow keys and Enter, for a hand that is on the keyboard. Taken before the
      // game's own key handling, so Enter here does not also skip the warm-up.
      addEventListener(
        'keydown',
        (ev) => {
          if (!shown || covered()) return;
          const k = ev.key;
          if (k === 'ArrowDown' || k === 'ArrowUp') {
            ev.preventDefault();
            if (stacked()) return;
            const list = entries.filter((e) => visible(e)).map((e) => e.el);
            const i = list.indexOf(sel);
            select(list[(i + (k === 'ArrowDown' ? 1 : list.length - 1)) % list.length] || list[0]);
          } else if (k === 'Enter' && sel && !stacked() && !document.activeElement?.closest?.('.pz-pane')) {
            ev.preventDefault();
            ev.stopPropagation();
            sel.click();
          } else if ((k === 'q' || k === 'Q' || k === 'e' || k === 'E') && rec && rec.pickable > 1 && cur?.id !== 'records') {
            api.show('records'); // the pick is made where its result shows
          }
        },
        true
      );
      addEventListener('resize', () => api.fit());
      return api;
    },
    // The list always fits the window's height, however many lines modules have added:
    // past the steps in the stylesheet, the column is scaled by what is still missing.
    fit() {
      const box = nav?.closest('.pz-in');
      if (!box || !shown) return;
      root.style.setProperty('--pz-fit', 1);
      const h = box.getBoundingClientRect().height;
      const room = innerHeight - 44;
      if (h > room) root.style.setProperty('--pz-fit', Math.max(0.5, room / h).toFixed(3));
    },
    // The pause screen came up or left. `run`: { label, wave, fighting }.
    opened(on, run) {
      if (!root) return;
      shown = !!on;
      if (!on) return api.close();
      for (const e of entries) e.el?.classList.remove('was');
      build(); // an entry's `when` may have changed
      drawRun(run);
      select(entries.find((e) => e.id === 'resume')?.el);
      api.fit();
    },
    // Open an entry's page.
    show(id) {
      const e = entries.find((x) => x.id === id && x.page && visible(x));
      if (!e || !root || cur === e) return;
      api.close();
      cur = e;
      e.onShow?.();
      root.classList.add('paged');
      e.page.classList.add('show');
      e.el.classList.add('on');
      select(e.el);
    },
    close() {
      if (!cur) return;
      const e = cur;
      cur = null;
      root.classList.remove('paged');
      e.page.classList.remove('show');
      e.el.classList.remove('on');
      for (const x of entries) x.el?.classList.toggle('was', x === e); // where a controller's highlight returns to
      e.onHide?.();
    },
    // Escape: true when it closed a page, so the caller does not also resume.
    back() {
      if (!cur) return false;
      api.close();
      return true;
    },
    // What the Records page shows: { tiers, next, pickable, time(seconds), pick(n) }.
    records(data) {
      rec = data;
      drawRecords();
    },
    // The id of the open page, or null.
    get page() {
      return cur ? cur.id : null;
    },
  };

  // The lines every run has. main.js listens for the clicks on Resume and Restart run.
  api.add({ id: 'resume', btn: 'resume', label: 'Resume', key: 'Esc', order: 10 });
  api.add({ id: 'restart', btn: 'restart2', label: 'Restart run', key: 'R', order: 20 });
  api.add({ id: 'records', label: 'Records', order: 60, page: recordsPage, onShow: drawRecords });
  api.add({ id: 'controls', label: 'Controls', order: 70, page: controlsPage, onShow: () => ((device = null), drawControls()) });
  return api;
}

export const pauseMenu = createPauseMenu();
