import * as THREE from 'three';
import { input } from './input.js';

// The first ten seconds: title shot, reveal, and a HUD that arrives in stages.
//   Title  : the page fades in from black on the live glade. A low, close camera drifts
//            around the ranger with the logo on top. Click, Enter or Space begins.
//   Settle : the logo lifts away, the camera eases up into the play view and a soft
//            swell plays. The player has control from the first frame of the settle.
//   HUD    : health and abilities arrive as the camera lands, the trial plaque, map and
//            stats when wave 1 starts. A restart (R) never replays any of this.
// And the last ten:
//   Ending : when the run ends the camera moves in, low and slow, on the fallen hunter,
//            who sits on the left third as on the title, and the end card waits a
//            moment, so the last picture of a run is the hunter and not a panel. R
//            restarts at once, as before.
//   Replay : the end card can go back to the title (a short cut to black, a fresh run,
//            the title shot again). `replay` is there for a pause menu line too.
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
  facing: 72, // ranger facing on the title, degrees (45 looks straight at the camera). Turned to screen right: into the picture and toward the morning sun, bow and quiver in view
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
  // The ending shot, relative to the play camera like the title.
  endZoom: 2.3,
  endPitch: 27, // degrees above the ground
  endTurn: 12, // degrees the view turns during the move
  endSide: 0.27, // the fallen hunter sits this far left of center, as a part of the view's width
  endClear: 7, // canopy cutaway around the hunter (1 is the play value)
  endIn: 3.2, // seconds for the move
  endDrift: 0.02, // zoom that keeps creeping in after the move, per second, for a while
  endCard: 1.5, // seconds before the end card arrives
  endPace: 0.22, // the world's speed during the ending (1 is play): the fall is slow
  endRing: 2.6, // metres creatures keep from the fallen hunter: at this low camera a slime nearer than about 2 m on the camera's side covers the body
  toBlack: 0.45, // going back to the title: seconds to black
};

const DEG = Math.PI / 180;
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const easeOut = (k) => 1 - Math.pow(1 - k, 3);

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
  let veil = document.getElementById('veil');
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
    get ending() {
      return o.phase === 'end';
    },
    // Milliseconds the end card waits. With the opening off (checks, stills) it is the
    // short beat the game always had.
    get cardDelay() {
      return off ? 450 : OPENING.endCard * 1000;
    },
    canReplay: !off && want !== 'hold',
    // How fast the world runs: 1 in play, slow while the ending shot plays.
    get pace() {
      return o.phase === 'end' ? 1 + (OPENING.endPace - 1) * Math.min(1, o.t / 0.3) : 1;
    },
    standBack,
    begin,
    update,
    applyCamera,
    replay,
  };

  if (off) {
    veil?.remove();
    return o;
  }

  // ---- Title overlay --------------------------------------------------------
  const el = document.createElement('div');
  el.id = 'title';
  el.innerHTML = TITLE_HTML;
  let elGone = 0; // timer that takes the overlay out after a begin
  function showTitle() {
    clearTimeout(elGone);
    el.querySelector('.title-prompt span').textContent = input.device === 'touch' ? 'Tap to begin' : 'Click to begin';
    body.appendChild(el);
    body.classList.remove('title-out', 'title-in');
    body.classList.add('title', 'hud-wait-vitals', 'hud-wait-trial');
  }
  showTitle();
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
    const v = veil;
    v.style.transitionDuration = `${OPENING.fadeIn}s`;
    v.classList.add('lift');
    body.classList.add('title-in');
    setTimeout(() => v.remove(), OPENING.fadeIn * 1000 + 200);
  }

  function begin() {
    if (o.phase !== 'title') return;
    o.phase = 'settle';
    o.t = 0;
    liftVeil();
    body.classList.remove('title');
    body.classList.add('title-out');
    elGone = setTimeout(() => el.remove(), 1200);
    onBegin?.();
  }

  // Back to the title from a run: a short cut to black, `reset` puts a fresh run in
  // place behind it (main.js), and the title shot fades in as on a first visit.
  let cutting = false;
  function replay(reset) {
    if (!o.canReplay || cutting || o.phase === 'title') return false;
    cutting = true;
    veil?.remove();
    veil = document.createElement('div');
    veil.id = 'veil';
    veil.className = 'lift';
    veil.style.transitionDuration = `${OPENING.toBlack}s`;
    veil.style.pointerEvents = 'auto'; // nothing under the cut can be clicked
    body.appendChild(veil);
    void veil.offsetWidth; // so the fade to black runs from clear
    veil.classList.remove('lift');
    setTimeout(() => {
      cutting = false;
      reset?.();
      leaveEnd();
      showTitle();
      o.phase = 'title';
      o.t = 0;
      o.frames = 0;
      veil.style.pointerEvents = '';
    }, OPENING.toBlack * 1000 + 60);
    return true;
  }

  // ---- Ending ---------------------------------------------------------------
  let fallen = null; // where the camera goes: the hunter who fell last (a live position)
  let bodies = null; // every fallen hunter, for the ring creatures keep
  function leaveEnd() {
    if (o.phase !== 'end') return;
    o.phase = 'play';
    fallen = bodies = null;
    body.classList.remove('ending');
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    if (cutWide) cutWide.value = 1;
  }

  // Called once per rendered frame, in every phase. `wave` is the current wave number.
  // `down` is the list of hunters once the run is over, and nothing during a run: the
  // ending shot follows it, so a restart needs no call of its own.
  function update(dt, wave, down) {
    if (off) return;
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
    // A fall, not a win: a hunter lies on the ground (deadT counts from the fall).
    if (down && o.phase === 'play' && down.some((h) => h.deadT >= 0)) {
      o.phase = 'end';
      o.t = 0;
      bodies = down;
      // With two hunters the shot is of the one whose fall ended the run.
      fallen = down.filter((h) => h.deadT >= 0).reduce((a, b) => (b.deadT < a.deadT ? b : a)).pos;
      body.classList.add('ending');
    } else if (!down) leaveEnd();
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
    if (o.phase === 'end') return endCamera(target);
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

  // The forest steps back: creatures are eased out to a ring around each fallen hunter,
  // so the last picture of a run is not a pile on a body. Called once per step.
  function standBack(creatures) {
    if (o.phase !== 'end' || !bodies) return;
    const ring = OPENING.endRing * Math.min(1, o.t / 1.2);
    for (const e of creatures) {
      for (const h of bodies) {
        const dx = e.pos.x - h.pos.x;
        const dz = e.pos.z - h.pos.z;
        const d = Math.hypot(dx, dz);
        const need = ring + (e.r || 0.5);
        if (d >= need) continue;
        const k = d > 1e-3 ? need / d : 0;
        e.pos.x = h.pos.x + (k ? dx * k : need);
        e.pos.z = h.pos.z + dz * k;
      }
    }
  }

  // The ending shot: from wherever the play camera is, a slow move in and down toward
  // the fallen hunter, who ends on the left third, clear of the end card.
  function endCamera(target) {
    const c = OPENING;
    const k = easeOut(Math.min(1, o.t / c.endIn));
    const pitch = playPitch + (c.endPitch * DEG - playPitch) * k;
    const yaw = playYaw + c.endTurn * DEG * k;
    // After the move the view keeps creeping in for a while, so the shot never freezes.
    const zoom = 1 + (c.endZoom - 1) * k + c.endDrift * Math.min(20, Math.max(0, o.t - c.endIn * 0.6));
    right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const wide = (camera.right - camera.left) / zoom;
    look.copy(fallen).setY(0).addScaledVector(right, wide * c.endSide);
    look.lerpVectors(target, look, k);
    camera.position.set(
      look.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      look.y + Math.sin(pitch) * dist,
      look.z + Math.cos(yaw) * Math.cos(pitch) * dist
    );
    camera.lookAt(look);
    if (cutWide) cutWide.value = 1 + (c.endClear - 1) * k;
    if (camera.zoom !== zoom) {
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
    }
  }

  return o;
}
