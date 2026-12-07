import * as THREE from 'three';
import { input } from './input.js';

// The first ten seconds: title shot, reveal, and a HUD that arrives in stages.
//   Title  : the page fades in from black on the live glade. A low, close camera drifts
//            around the ranger with the logo on top. Click, Enter or Space begins.
//   Settle : the logo lifts away, the camera eases up into the play view and a soft
//            swell plays. The player has control from the first frame of the settle.
//   HUD    : health and abilities arrive as the camera lands, the trial plaque, map and
//            stats when wave 1 starts. A restart (R) never replays any of this.
// The title is skipped under ?test, ?shot, ?perf, ?capture, ?wardrobe, ?wave and
// ?title=0, so checks and staged stills see the game exactly as before. ?title=1
// forces it on, ?title=hold freezes it for a still.
//
// Everything here is presentation. It never touches run state; main.js decides what
// "begin" means through onBegin. Styles live in src/opening.css.

export const OPENING = {
  // Title camera, relative to the play camera (55 degree pitch, 45 degree yaw, zoom 1).
  pitch: 17, // degrees above the ground
  yaw: -6, // degrees away from the play yaw
  zoom: 2.8,
  ahead: 5.6, // metres the look-at point sits past the ranger, into the screen
  side: 1.5, // metres to screen right, which puts the ranger on the left third
  facing: 15, // ranger facing on the title, degrees (45 looks straight at the camera)
  // The low camera looks through the near trees. This widens the canopy cutaway around
  // the ranger on the title (1 is the play value); it closes again during the settle.
  clear: 9,
  // Drift: slow, small and looping, so the shot never stops and never wanders off.
  driftYaw: 5, // degrees each way
  driftPitch: 1.2,
  driftZoom: 0.035,
  driftPan: 0.5, // metres
  driftPeriod: 40, // seconds for one full loop
  // Timings, seconds.
  fadeIn: 1.5, // black to the title shot
  settle: 1.7, // title camera to play camera
  vitalsAt: 1.0, // health and abilities arrive this long after begin
};

const DEG = Math.PI / 180;
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

const TITLE_HTML = `
  <div class="title-mark">
    <div class="title-eyebrow">The exile's trial</div>
    <h1 class="title-logo">Archer</h1>
    <svg class="title-arrow" viewBox="0 0 420 16" aria-hidden="true">
      <path class="shaft" d="M34 8h352"/>
      <path class="head" d="M386 8l-13 -5.5v11z"/>
      <path class="fletch" d="M34 8l-14 -6M34 8l-14 6M46 8l-14 -6M46 8l-14 6"/>
    </svg>
  </div>
  <div class="title-prompt"><span>Click to begin</span></div>`;

export function createOpening({ params, camera, playPitch, playYaw, dist, cutWide, fog, onBegin }) {
  // ?title=1 forces the title on (tools/opening.mjs checks it under ?test=1).
  const want = params.get('title');
  const off = want === '0' || (!want && ['test', 'shot', 'perf', 'capture', 'wardrobe', 'wave'].some((k) => params.has(k)));
  const body = document.body;
  const veil = document.getElementById('veil');
  // Stills for review: ?title=hold keeps the title up without the fade or the drift.
  const hold = want === 'hold';

  const o = {
    phase: off ? 'play' : 'title',
    t: 0, // seconds in the current phase
    clock: 0, // drift clock
    frames: 0,
    get active() {
      return o.phase === 'title';
    },
    get settling() {
      return o.phase === 'settle';
    },
    begin,
    update,
    applyCamera,
  };

  if (off) {
    veil?.remove();
    return o;
  }

  // ---- Title overlay --------------------------------------------------------
  const el = document.createElement('div');
  el.id = 'title';
  el.innerHTML = TITLE_HTML;
  if (input.device === 'touch') el.querySelector('.title-prompt span').textContent = 'Tap to begin';
  body.appendChild(el);
  body.classList.add('title', 'hud-wait-vitals', 'hud-wait-trial');
  if (hold) {
    body.classList.add('title-hold');
    veil?.remove();
  }

  // The click or key that begins must not also act in the game (Enter skips the
  // warm-up, Space rolls), so the title swallows keys until its own key is released.
  let heldKey = null;
  const isBeginKey = (e) => e.key === 'Enter' || e.key === ' ';
  addEventListener(
    'keydown',
    (e) => {
      if (o.phase === 'title') {
        // Browser and developer keys still work on the title (F3, the tuning panel).
        if (e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.key) || e.key === '`') return;
        e.stopImmediatePropagation();
        if (isBeginKey(e) && !e.repeat) {
          e.preventDefault();
          heldKey = e.key;
          begin();
        }
      } else if (heldKey && e.key === heldKey && e.repeat) {
        e.stopImmediatePropagation();
        e.preventDefault();
      } else {
        heldKey = null;
      }
    },
    true
  );
  addEventListener('keyup', (e) => e.key === heldKey && (heldKey = null), true);
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    begin();
  });

  function liftVeil() {
    if (!veil || veil.classList.contains('lift')) return;
    veil.style.transitionDuration = `${OPENING.fadeIn}s`;
    veil.classList.add('lift');
    body.classList.add('title-in');
    setTimeout(() => veil.remove(), OPENING.fadeIn * 1000 + 200);
  }

  function begin() {
    if (o.phase !== 'title') return;
    o.phase = 'settle';
    o.t = 0;
    liftVeil();
    body.classList.remove('title');
    body.classList.add('title-out');
    setTimeout(() => el.remove(), 1200);
    onBegin?.();
  }

  // Called once per rendered frame, in every phase. `wave` is the current wave number.
  function update(dt, wave) {
    o.frames++;
    o.t += dt;
    if (o.phase === 'title') {
      o.clock += dt;
      // Lift the veil once the scene has drawn a few frames and the logo font is in.
      if (o.frames === 4) {
        const fonts = document.fonts?.ready || Promise.resolve();
        Promise.race([fonts, new Promise((r) => setTimeout(r, 1500))]).then(liftVeil);
      }
      return;
    }
    if (o.phase === 'settle') {
      if (o.t >= OPENING.vitalsAt) body.classList.remove('hud-wait-vitals');
      if (o.t >= OPENING.settle) {
        o.phase = 'play';
        body.classList.remove('title-out', 'title-in');
        // Hand the camera back exactly as main.js expects it.
        camera.zoom = 1;
        camera.updateProjectionMatrix();
        if (cutWide) cutWide.value = 1;
        if (fog) fog.fade = 1;
      }
    }
    if (wave >= 1 && body.classList.contains('hud-wait-trial')) {
      body.classList.remove('hud-wait-trial', 'hud-wait-vitals');
    }
  }

  // ---- Camera ---------------------------------------------------------------
  // The play camera is owned by main.js. While the title or the settle is running,
  // this replaces its pose with a blend from the title shot to the play view, around
  // the same look-at point. In play it does nothing at all.
  const look = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  function applyCamera(target) {
    if (o.phase === 'play') return;
    const k = o.phase === 'title' ? 0 : easeInOut(Math.min(1, o.t / OPENING.settle));
    const w = hold ? 0 : (o.clock / OPENING.driftPeriod) * Math.PI * 2;
    const c = OPENING;
    const m = 1 - k;
    const pitch = playPitch + (c.pitch * DEG + Math.sin(w * 2 + 0.6) * c.driftPitch * DEG - playPitch) * m;
    const yaw = playYaw + (c.yaw + Math.sin(w) * c.driftYaw) * DEG * m;
    const zoom = 1 + (c.zoom + Math.sin(w + 1.9) * c.driftZoom - 1) * m;
    fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    look.copy(target)
      .addScaledVector(fwd, (c.ahead + Math.sin(w * 2) * c.driftPan * 0.4) * m)
      .addScaledVector(right, (c.side + Math.cos(w) * c.driftPan) * m);
    camera.position.set(
      look.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      look.y + Math.sin(pitch) * dist,
      look.z + Math.cos(yaw) * Math.cos(pitch) * dist
    );
    camera.lookAt(look);
    if (cutWide) cutWide.value = 1 + (c.clear - 1) * m;
    // The fog of war is lifted on the title and closes in as the camera lands.
    if (fog) fog.fade = k;
    if (camera.zoom !== zoom) {
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
    }
  }

  return o;
}
