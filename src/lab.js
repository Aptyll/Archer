// Core-fun lab: experiments that can be switched on and off while playing, so a
// change can be felt against the current build. Open the panel with L, or pass
// ?lab=skewer (or ?lab=all). Decided experiments graduate to combat.js.
export const LAB_DEFS = [
  ['guard', 'Guard and opening', 'Tough creatures take 1 damage until their opening (cool ring): boar stunned or skidding, golem after its slam or from behind, beetle from behind, spitter mid-spit'],
  ['lead', 'Creatures lead their aim', 'A boar charge and a spitter thorn aim at where you are heading, so running in a circle no longer dodges them: cut back or roll'],
  ['skewer', 'Multi-kill callouts', 'One arrow, several kills: callout, bonus renown, bigger hit stop'],
];

export const LAB = {};
for (const [k] of LAB_DEFS) LAB[k] = false;

export function initLab(params, defaultsOn) {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem('archer-lab') || 'null');
  } catch {}
  const q = params.get('lab');
  for (const [k] of LAB_DEFS) {
    if (q !== null) LAB[k] = q === 'all' || q.split(',').includes(k);
    else if (saved && k in saved) LAB[k] = !!saved[k];
    else LAB[k] = !!defaultsOn;
  }
}

let panel = null;
export function toggleLabPanel(force) {
  if (!panel) {
    panel = document.createElement('div');
    panel.id = 'lab';
    panel.innerHTML = `<div class="lab-h">Core-fun lab <kbd>L</kbd></div>` +
      LAB_DEFS.map(([k, name, desc]) => `<label><input type="checkbox" data-k="${k}"><span><b>${name}</b><small>${desc}</small></span></label>`).join('') +
      `<div class="lab-row"><button data-all="1">All on</button><button data-all="0">All off (current game)</button></div>`;
    document.body.appendChild(panel);
    const sync = () => {
      panel.querySelectorAll('input').forEach((i) => (i.checked = LAB[i.dataset.k]));
      try {
        localStorage.setItem('archer-lab', JSON.stringify(LAB));
      } catch {}
    };
    panel.addEventListener('change', (e) => {
      if (e.target.dataset.k) LAB[e.target.dataset.k] = e.target.checked;
      sync();
    });
    panel.addEventListener('click', (e) => {
      if (e.target.dataset.all !== undefined) {
        for (const [k] of LAB_DEFS) LAB[k] = e.target.dataset.all === '1';
        sync();
      }
      e.target.blur?.();
    });
    panel.addEventListener('pointerdown', (e) => e.stopPropagation());
    sync();
    panel.classList.add('hidden');
  }
  panel.classList.toggle('hidden', force === undefined ? undefined : !force);
}

// ---------------------------------------------------------------------------
// Skewer callouts
// ---------------------------------------------------------------------------
export const SKEWER_NAMES = ['', '', 'Double', 'Triple', 'Skewer x4', 'Skewer x5', 'Skewer x6', 'Skewer x7', 'Skewer x8'];
export const skewerName = (n) => SKEWER_NAMES[Math.min(n, SKEWER_NAMES.length - 1)].replace(/x\d+/, 'x' + n);
export const skewerBonus = (n) => 15 * (n - 1) * n;
