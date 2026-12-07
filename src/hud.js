import * as THREE from 'three';
import { store } from './store.js';
import { waveAt } from './trial.js';
import { WORLD_LEN, worldIndex, stageOf, firstLevel } from './worlds.js';
import { TrialTrack } from './trialtrack.js';
import { input } from './input.js';
import { EdgeArrows } from './edge-arrows.js';
import { HP_SEG } from './fx.js';

// Desktop HUD, laid out for mouse and keyboard. Noah's rule (6 December): during play
// the only thing at the top of the screen is a guardian's name and health, and there
// is no bar at the bottom. Everything else lives where the eyes already are:
//   on the hunter : health and roll recovery (the bar over the model, drawn in fx.js)
//   at the cursor : the draw ring (a plain ring and dot; an arc fills with the draw
//                   and flashes for the perfect release). There is no aim line
//                   and no bounce preview: nothing is drawn on the ground.
//   top center    : a guardian's name and health, only while one lives
//   with a banner : the trial track (a bead per wave) shows under the wave banner
//                   between waves and for the first moments of a wave, then leaves
//   screen edge   : arrows that point at creatures in sight but out of view
// Time, score, kills and accuracy are on the end card. Floating damage numbers, a
// low-health vignette, the pause menu and the end-of-run summary sit on top; menus
// and cards keep the wood and brass plaques.

// Seconds the trial track stays on screen after a wave begins.
const TRACK_STAY = 2.4;

// Size of the damage numbers and other popups, as a multiple of the base size in
// style.css (#floaters). Tuned in the panel together with the health bar segments.
export const POPUP = { size: 1 };
const applyPopup = () => document.documentElement.style.setProperty('--pop', POPUP.size);

export function hudGui(gui) {
  const f = gui.addFolder('Health bars and popups');
  f.add(HP_SEG, 'hunter', 5, 50, 5).name('Hunter, party: health per segment');
  f.add(HP_SEG, 'creature', 1, 5, 1).name('Creature: health per segment');
  f.add(HP_SEG, 'guardian', 1, 20, 1).name('Guardian: health per segment');
  f.add(HP_SEG, 'gap', 0.01, 0.06, 0.002).name('Gap width (m)');
  f.add(HP_SEG, 'lift', 0.3, 1.5, 0.05).name('Bar height over hunters, heroes (m)');
  f.add(POPUP, 'size', 0.6, 2, 0.05).name('Popup size').onChange(applyPopup);
  return f;
}

export const fmtTime = (s) => {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
};


export class Hud {
  constructor(S) {
    this.S = S;
    const P = S.palette;
    const root = document.getElementById('hud');
    root.style.setProperty('--player', P.playerFx);
    root.style.setProperty('--danger', P.danger);
    root.innerHTML = `
      <div class="vignette" id="lowhp"></div>
      <div id="floaters"></div>

      <div id="edge"></div>

      <section class="hud-run" id="t-run">
        <div class="track" id="t-track"></div>
        <span class="sr" id="t-label" role="status"></span>
      </section>
      <div class="fps" id="fps"></div>

      <div id="reticle">
        <svg viewBox="-24 -24 48 48">
          <circle class="ink" r="15"/>
          <circle class="ring" r="15"/>
          <circle class="draw" id="ret-draw" r="15" transform="rotate(-90)"/>
          <circle class="dot" r="1.7"/>
        </svg>
      </div>

      <div id="banner"></div>

      <div id="pause" class="hidden">
        <div class="menu panel plaque">
          <div class="eyebrow">The trial waits</div>
          <h2>Paused</h2>
          <button id="resume" class="primary">Resume <kbd>Esc</kbd></button>
          <button id="restart2">Restart run <kbd>R</kbd></button>
          <button id="open-settings">Settings</button>
          <div class="tier" id="pause-tier"></div>
        </div>
        <div class="menu panel plaque records">
          <div class="eyebrow">Personal bests</div>
          <h2>Your trials</h2>
          <table class="reclist" id="records"></table>
          <div class="note">Bests are kept in this browser, one row per trial.</div>
          <table class="binds">
            <caption>Controls</caption>
            <tr><td>Move</td><td><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></td></tr>
            <tr><td>Aim</td><td><kbd>Mouse</kbd></td></tr>
            <tr><td>Draw and release</td><td><kbd>Hold LMB</kbd></td></tr>
            <tr><td>Dodge roll</td><td><kbd>Space</kbd></td></tr>
            <tr><td>Slide (keeps momentum, can shoot)</td><td><kbd>Shift</kbd></td></tr>
            <tr><td>Zoom the view in or out</td><td><kbd>Wheel</kbd></td></tr>
            <tr><td>Wardrobe</td><td><kbd>C</kbd></td></tr>
            <tr><td>Mute</td><td><kbd>M</kbd></td></tr>
            <tr class="devonly"><td>Show hitboxes</td><td><kbd>H</kbd></td></tr>
            <tr class="devonly"><td>Tuning panel</td><td><kbd>\`</kbd></td></tr>
            <tr class="devonly"><td>Clear the wave</td><td><kbd>]</kbd></td></tr>
            <tr><td>Developer overlay</td><td><kbd>F3</kbd></td></tr>
          </table>
        </div>
      </div>
    `;
    const $ = (id) => document.getElementById(id);
    this.el = {
      run: $('t-run'), label: $('t-label'), fps: $('fps'),
      reticle: $('reticle'), retDraw: $('ret-draw'),
      banner: $('banner'), lowhp: $('lowhp'), floaters: $('floaters'), pause: $('pause'),
    };
    this.track = new TrialTrack($('t-track'));
    this.edge = new EdgeArrows($('edge'));
    this.guardians = [];
    this.worldIx = -1;
    this.trialLabel = '';
    this.restMax = 0;
    this.lastWave = -1;
    this.ringLen = 2 * Math.PI * 15;
    this.el.retDraw.style.strokeDasharray = `${this.ringLen}`;
    this.bannerT = 0;
    this.floaters = [];
    this.best = +(store.get('archer-best') || 0);
    this.v = new THREE.Vector3();
    this.fpsAcc = 0;
    this.fpsN = 0;
    // The ring sits at the aim: the mouse, or the aim point of a stick or a thumb.
    this.mouse = input.cursor;
  }

  banner(html, time = 1.9) {
    this.el.banner.innerHTML = html;
    this.el.banner.classList.add('show');
    this.bannerT = time;
  }

  setPaused(p) {
    this.el.pause.classList.toggle('hidden', !p);
    document.body.classList.toggle('paused', !!p); // party tags and bubbles hide under the pause menu
  }

  // A new tier: the track gets one bead per wave. The tier's name is not shown during
  // play (the start banner, the pause menu and the end card carry it); it is kept for
  // the spoken label.
  setTrial(label, maxHp, waves) {
    this.trialLabel = label;
    this.worldIx = -1; // the track is rebuilt for the world the run is in (update)
    this.lastWave = -1;
  }

  // A run beat the personal best for its tier. main.js floats "New best" over the
  // hunter; the play HUD shows no score, so there is nothing to light up here.
  newBest() {}

  // Back to a fresh run without rebuilding the HUD.
  reset() {
    this.setPaused(false); // a restart from the pause menu leaves no pause state behind
    for (const f of this.floaters) f.d.remove();
    this.floaters.length = 0;
    this.bannerT = 0;
    this.el.banner.classList.remove('show');
    this.lastWave = -1;
    this.restMax = 0;
    this.wasFighting = undefined;
    this.setPaused(false);
  }

  floater(pos, text, kind = '') {
    const d = document.createElement('div');
    d.className = 'floater ' + kind;
    d.textContent = text;
    this.el.floaters.appendChild(d);
    this.floaters.push({ d, p: pos.clone(), age: 0, dx: (Math.random() - 0.5) * 24 });
  }

  frame(realDt) {
    this.fpsAcc += realDt;
    this.fpsN++;
    if (this.fpsAcc >= 0.5) {
      const fps = this.fpsN / this.fpsAcc;
      this.el.fps.textContent = `${Math.round(fps)} FPS · ${((this.fpsAcc / this.fpsN) * 1000).toFixed(1)} ms`;
      this.fpsAcc = 0;
      this.fpsN = 0;
    }
  }

  update(dt, g) {
    const { player, state, enemies, camera, tune } = g;
    const el = this.el;

    // The trial track. It is not a standing part of the screen: it shows with the
    // wave banner (between waves and for the first moments of a wave), then leaves.
    // The track shows the ten levels of the world the run is in, numbered as the run
    // counts them (11 to 20 in the second world).
    const ix = worldIndex(Math.max(1, state.wave));
    if (ix !== this.worldIx) {
      this.worldIx = ix;
      this.guardians = Array.from({ length: WORLD_LEN }, (_, i) => !!waveAt(firstLevel(ix) + i).guardian);
    }
    const fighting = state.phase === 'fight';
    // A level's ring counts its creatures, or the strokes of its cut where the
    // objective is to chop (state.goal, set by the game).
    const total = state.goal ? state.goal.total : state.waveTotal || 1;
    const left = state.goal ? total - state.goal.done : fighting ? enemies.filter((e) => !(e.dying >= 0) && !e.practice).length + state.toSpawn : 0;
    // The rest before the next wave, as 0..1. Its length is whatever the countdown
    // started from. The warm-up holds wave 1 back, so nothing sweeps during it.
    let rest = -1;
    if (state.phase === 'intermission' && !state.over && !state.warmup) {
      if (this.wasFighting !== false || state.phaseT > this.restMax) this.restMax = state.phaseT;
      rest = this.restMax > 0 ? 1 - Math.max(0, state.phaseT) / this.restMax : 1;
    }
    this.wasFighting = fighting;
    const travel = state.phase === 'travel';
    this.track.update({ guardians: this.guardians, wave: state.wave ? stageOf(state.wave) : 0, base: firstLevel(ix) - 1, total, killed: state.wave ? total - left : 0, rest });
    const showTrack = !state.over && !state.warmup && !travel && (fighting ? state.waveT < TRACK_STAY : state.wave >= 1);
    if (showTrack !== this.trackShown) {
      this.trackShown = showTrack;
      el.run.classList.toggle('show', showTrack);
    }
    if (state.wave !== this.lastWave) {
      this.lastWave = state.wave;
      // Spoken label for screen readers; the picture needs no words.
      el.label.textContent = state.wave ? `Level ${state.wave}` : '';
    }

    // Health and roll recovery are on the bar over the hunter (fx.js). Here only the
    // crimson edge glow: a flash on every hit, and a heartbeat (lub-dub) when health is
    // low, faster as it drops. Crimson, never the danger orange-red: it is a warning
    // about you, not a thing that hurts you.
    const hp = player.hp / tune.maxHp;
    let glow = 0;
    if (!state.over) {
      if (hp <= 0.3 && hp > 0) {
        const bpm = 70 + (0.3 - hp) * 200;
        const ph = (state.time * bpm / 60) % 1;
        const beat = Math.exp(-((ph - 0.08) ** 2) / 0.003) + 0.6 * Math.exp(-((ph - 0.3) ** 2) / 0.003);
        glow = 0.35 + 0.4 * beat;
      }
      glow = Math.max(glow, Math.min(1, (player.hurtT || 0) * 1.1));
    }
    el.lowhp.style.opacity = glow;

    // The draw ring at the cursor: a plain ring and a center dot. A cyan arc fills as
    // the bow is drawn, on the bow's own curve (g.drawFill), and the ring flashes
    // white-gold for the perfect-release window.
    const dr = player.drawing ? player.draw : 0;
    const fill = dr > 0 ? Math.max(0, Math.min(1, g.drawFill ? g.drawFill(dr) : dr)) : 0;
    el.reticle.style.transform = `translate(${this.mouse.x}px, ${this.mouse.y}px)`;
    el.retDraw.style.strokeDashoffset = `${this.ringLen * (1 - fill)}`;
    el.reticle.classList.toggle('drawing', !!player.drawing);
    el.reticle.classList.toggle('full', dr >= 1);
    el.reticle.classList.toggle('perfect', player.drawing && g.perfect());
    // Force a boolean: classList.toggle(name, undefined) flips the class each call, so an
    // unset flag would show the ring on one frame and hide it on the next.
    el.reticle.classList.toggle('hidden', !!(state.over || state.paused));

    // Banner and hints.
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) el.banner.classList.remove('show');
    }

    // Floaters.
    const w = innerWidth;
    const h = innerHeight;
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.age += dt;
      if (f.age > 0.75) {
        f.d.remove();
        this.floaters.splice(i, 1);
        continue;
      }
      this.v.copy(f.p).project(camera);
      const x = (this.v.x * 0.5 + 0.5) * w + f.dx * f.age;
      const y = (-this.v.y * 0.5 + 0.5) * h - 46 * f.age - 14;
      const s = f.age < 0.08 ? 0.7 + (f.age / 0.08) * 0.5 : 1.2 - Math.min(0.2, (f.age - 0.08) * 1.5);
      f.d.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${s})`;
      f.d.style.opacity = f.age > 0.5 ? 1 - (f.age - 0.5) / 0.25 : 1;
    }

    this.edge.update(enemies, camera);
  }

  saveBest(score) {
    if (score > this.best) {
      this.best = score;
      store.set('archer-best', String(score));
      return true;
    }
    return false;
  }
}
