import * as THREE from 'three';
import { GLADE_R } from './world.js';
import { store } from './store.js';
import { WAVES } from './trial.js';

// Desktop HUD, themed as the exile's kit (dark wood and brass plaques, carved
// serif headings), laid out for mouse and keyboard:
//   top left     : trial plaque (tier, wave, wave pips with guardian marks, timer)
//   top right    : round glade map + run stats (score, kills, accuracy) + focus
//   bottom center: vitals (health) and ability bar (bow, roll, slide) with keybinds
//   at the cursor: precision reticle with draw ring and roll pip
// Floating damage numbers, a low-health vignette, wave banners, a pause menu and
// an end-of-run summary sit on top.

export const fmtTime = (s) => {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
};

const BOW_ICON = `<svg viewBox="0 0 32 32"><path d="M10 4q14 12 0 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M10 4v24" stroke="currentColor" stroke-width="1" opacity=".7"/><path d="M6 16h20m0 0-4-3m4 3-4 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
const SLIDE_ICON = `<svg viewBox="0 0 32 32"><circle cx="21" cy="9" r="3" fill="currentColor"/><path d="M19 13l-6 6 9 1M13 19l-5 3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 26h18M7 29h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" opacity=".6"/></svg>`;
const ROLL_ICON = `<svg viewBox="0 0 32 32"><path d="M8 22a9 9 0 1 1 9 4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M17 22v4.5h-4.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 27h8" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".6"/></svg>`;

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

      <section class="hud-tl">
        <div class="panel plaque trial">
          <div class="row"><span class="eyebrow" id="t-name">Trial of the Glade</span><span class="timer" id="t-time">00:00</span></div>
          <div class="row big"><span class="wave">Wave <b id="t-wave">0</b><small id="t-of"></small></span><span class="remain" id="t-sub">Prepare</span></div>
          <div class="wavepips hud-pips" id="t-pips"></div>
        </div>
        <div class="fps" id="fps"></div>
      </section>

      <section class="hud-tr">
        <div class="mapframe"><canvas id="minimap" width="320" height="320"></canvas><span class="north">N</span></div>
        <div class="panel plaque stats">
          <div><span class="lbl">Score</span><b id="score">0</b></div>
          <div><span class="lbl">Kills</span><b id="kills">0</b></div>
          <div><span class="lbl">Accuracy</span><b id="acc">0%</b></div>
        </div>
        <div class="best" id="best"></div>
        <div class="panel plaque focus" id="focus">
          <div class="row"><span class="lbl">Focus</span><b id="focus-mult">x1</b></div>
          <div class="pips">${'<i></i>'.repeat(5)}</div>
          <div class="bar thin"><div class="fill" id="focus-fill"></div></div>
        </div>
      </section>

      <section class="hud-bc">
        <div class="vitals panel plaque">
          <div class="row"><span class="name">The Exile</span><span class="hpnum"><b id="hp-num">100</b><span class="sep">/</span><span id="hp-max">100</span></span></div>
          <div class="bar hp"><div class="lag" id="hp-lag"></div><div class="fill" id="hp-fill"></div><div class="ticks"></div></div>
        </div>
        <div class="abilities">
          <div class="ability">
            <div class="slot" id="slot-bow">
              <div class="fillv" id="bow-fill"></div>
              <div class="icon">${BOW_ICON}</div>
              <span class="tier" id="bow-tier"></span>
            </div>
            <span class="key">LMB</span>
          </div>
          <div class="ability">
            <div class="slot" id="slot-roll">
              <div class="icon">${ROLL_ICON}</div>
              <div class="cd" id="roll-cd"></div>
              <span class="cdnum" id="roll-num"></span>
            </div>
            <span class="key">Space</span>
          </div>
          <div class="ability">
            <div class="slot" id="slot-slide">
              <div class="icon">${SLIDE_ICON}</div>
              <div class="cd" id="slide-cd"></div>
            </div>
            <span class="key">Shift</span>
          </div>
        </div>
      </section>

      <div id="reticle">
        <svg viewBox="-32 -32 64 64">
          <circle class="track" r="20"/>
          <circle class="draw" id="ret-draw" r="20" transform="rotate(-90)"/>
          <circle class="sweet" r="24.5" />
          <path class="tick" d="M0 -26v5M0 21v5M-26 0h5M21 0h5"/>
          <path class="cross" d="M-7 0h4M3 0h4M0 -7v4M0 3v4"/>
          <circle class="dot" r="1.4"/>
          <circle class="roll" id="ret-roll" cy="29" r="2.4"/>
        </svg>
      </div>

      <div id="banner"></div>

      <div id="pause" class="hidden">
        <div class="menu panel plaque">
          <div class="eyebrow">The trial waits</div>
          <h2>Paused</h2>
          <button id="resume" class="primary">Resume <kbd>Esc</kbd></button>
          <button id="restart2">Restart run <kbd>R</kbd></button>
          <div class="tier" id="pause-tier"></div>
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
        <div class="menu panel plaque records">
          <div class="eyebrow">Personal bests</div>
          <h2>Your trials</h2>
          <table class="reclist" id="records"></table>
          <div class="note">Bests are kept in this browser, one row per trial.</div>
        </div>
      </div>
    `;
    const $ = (id) => document.getElementById(id);
    this.el = {
      time: $('t-time'), wave: $('t-wave'), pips: $('t-pips'), sub: $('t-sub'), fps: $('fps'),
      score: $('score'), kills: $('kills'), acc: $('acc'), best: $('best'),
      hpFill: $('hp-fill'), hpLag: $('hp-lag'), hpNum: $('hp-num'),
      bow: $('slot-bow'), bowFill: $('bow-fill'), bowTier: $('bow-tier'),
      roll: $('slot-roll'), rollCd: $('roll-cd'), rollNum: $('roll-num'),
      slide: $('slot-slide'), slideCd: $('slide-cd'),
      reticle: $('reticle'), retDraw: $('ret-draw'), retRoll: $('ret-roll'),
      focus: $('focus'), focusMult: $('focus-mult'), focusFill: $('focus-fill'), focusPips: [...document.querySelectorAll('#focus .pips i')],
      banner: $('banner'), lowhp: $('lowhp'), floaters: $('floaters'), pause: $('pause'),
    };
    this.ringLen = 2 * Math.PI * 20;
    this.el.retDraw.style.strokeDasharray = `${this.ringLen}`;
    this.map = $('minimap').getContext('2d');
    this.hpLag = 1;
    this.bannerT = 0;
    this.floaters = [];
    this.best = +(store.get('archer-best') || 0);
    this.el.best.textContent = this.best ? `Best ${this.best.toLocaleString()}` : '';
    this.lastScore = -1;
    this.v = new THREE.Vector3();
    this.colors = { small: P.slime, purple: P.slime2, golem: P.rock, spitter: P.spitter, boar: P.wood, beetle: P.stump, gloop: P.slime, mossback: P.rock, widow: P.spitterLip };
    this.buildPips(WAVES.length);
    this.fpsAcc = 0;
    this.fpsN = 0;
    this.mouse = { x: innerWidth / 2, y: innerHeight / 2 };
    addEventListener('pointermove', (e) => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
    });
  }

  banner(html, time = 1.9) {
    this.el.banner.innerHTML = html;
    this.el.banner.classList.add('show');
    this.bannerT = time;
  }

  setPaused(p) {
    this.el.pause.classList.toggle('hidden', !p);
  }

  // Name the trial tier in the top left panel and size the health readout to it.
  setTrial(label, maxHp, waves) {
    document.getElementById('t-name').textContent = label;
    this.buildPips(waves);
    document.getElementById('t-of').textContent = ` / ${waves}`;
    document.getElementById('hp-max').textContent = maxHp;
    this.el.best.textContent = this.best ? `Best ${this.best.toLocaleString()}` : '';
  }

  // One pip per wave; guardian waves are taller and gold-edged.
  buildPips(n) {
    if (this.pipN === n) return;
    this.pipN = n;
    this.el.pips.innerHTML = Array.from({ length: n }, (_, i) => `<i class="${WAVES[i]?.guardian ? 'guardian' : ''}"><b></b></i>`).join('');
    this.pipEls = [...this.el.pips.children];
  }

  // The moment a run beats the personal best for its tier, say so under the score.
  newBest(on) {
    this.el.best.classList.toggle('new', on);
    if (on) this.el.best.textContent = 'New best';
  }

  // Back to a fresh run without rebuilding the HUD.
  reset() {
    for (const f of this.floaters) f.d.remove();
    this.floaters.length = 0;
    this.hpLag = 1;
    this.lastScore = -1;
    this.bannerT = 0;
    this.el.banner.classList.remove('show');
    this.el.best.textContent = this.best ? `Best ${this.best.toLocaleString()}` : '';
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
    const { player, state, enemies, colliders, camera, tune, drawTier } = g;
    const el = this.el;

    // Trial.
    el.time.textContent = fmtTime(state.runTime);
    el.wave.textContent = state.wave || '0';
    let prog = 0;
    if (state.phase === 'fight') {
      const total = state.waveTotal || 1;
      const left = enemies.filter((e) => !(e.dying >= 0) && !e.practice).length + state.toSpawn;
      prog = (total - left) / total;
      el.sub.textContent = `${left} remaining`;
    } else {
      prog = state.wave ? 1 : 0;
      el.sub.textContent = state.over ? 'Trial ended' : state.warmup ? 'Warm-up' : `Next in ${Math.max(0, state.phaseT).toFixed(1)}s`;
    }
    this.pipEls.forEach((p, i) => {
      const w = i + 1;
      const k = w < state.wave ? 1 : w === state.wave ? prog : 0;
      p.classList.toggle('done', k >= 1);
      p.classList.toggle('now', w === state.wave && k < 1);
      p.firstChild.style.width = `${k * 100}%`;
    });

    // Stats.
    if (state.score !== this.lastScore) {
      el.score.textContent = state.score.toLocaleString();
      if (this.lastScore >= 0) {
        el.score.classList.remove('bump');
        void el.score.offsetWidth;
        el.score.classList.add('bump');
      }
      this.lastScore = state.score;
    }
    el.kills.textContent = state.kills;
    el.acc.textContent = state.shots ? `${Math.round((state.hits / state.shots) * 100)}%` : '0%';

    // Health.
    const hp = player.hp / tune.maxHp;
    this.hpLag += (hp - this.hpLag) * Math.min(1, dt * (this.hpLag > hp ? 2.5 : 20));
    el.hpFill.style.width = `${hp * 100}%`;
    el.hpLag.style.width = `${this.hpLag * 100}%`;
    el.hpNum.textContent = Math.ceil(player.hp);
    el.hpFill.classList.toggle('low', hp <= 0.3);
    el.lowhp.style.opacity = hp <= 0.3 && !state.over ? 0.5 + Math.sin(state.time * 5) * 0.2 : 0;

    // Abilities.
    const dr = player.drawing ? player.draw : 0;
    const tier = player.drawing ? drawTier(dr) : 0;
    el.bowFill.style.height = `${dr * 100}%`;
    el.bow.classList.toggle('active', player.drawing);
    el.bow.classList.toggle('full', dr >= 1);
    el.bowTier.textContent = tier ? ['', 'I', 'II', 'III'][tier] : '';
    const cdLeft = player.dashCd;
    const cd = cdLeft / tune.rollCooldown;
    el.rollCd.style.setProperty('--p', `${cd * 360}deg`);
    el.roll.classList.toggle('ready', cd <= 0);
    el.rollNum.textContent = cdLeft > 0 ? cdLeft.toFixed(1) : '';
    const scd = tune.slideCooldown ? (player.slideCd || 0) / tune.slideCooldown : 0;
    el.slideCd.style.setProperty('--p', `${scd * 360}deg`);
    el.slide.classList.toggle('ready', scd <= 0);
    el.slide.classList.toggle('active', player.slideT >= 0);

    // Reticle.
    el.reticle.style.transform = `translate(${this.mouse.x}px, ${this.mouse.y}px)`;
    el.retDraw.style.strokeDashoffset = `${this.ringLen * (1 - dr)}`;
    el.reticle.classList.toggle('drawing', player.drawing);
    el.reticle.classList.toggle('full', dr >= 1);
    const perfect = player.drawing && g.perfect();
    el.reticle.classList.toggle('perfect', perfect);
    el.reticle.classList.toggle('sway', player.drawing && dr >= 1 && !perfect);
    el.bow.classList.toggle('perfect', perfect);

    // Focus streak.
    const mults = [1, 1.25, 1.5, 2, 2.5, 3];
    el.focusMult.textContent = `x${mults[state.focus]}`;
    el.focus.classList.toggle('on', state.focus > 0);
    el.focusPips.forEach((p, i) => p.classList.toggle('on', i < state.focus));
    el.focusFill.style.width = `${(state.focus ? state.focusT / 4 : 0) * 100}%`;
    el.retRoll.classList.toggle('ready', cd <= 0);
    el.reticle.classList.toggle('hidden', state.over || state.paused);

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

    this.drawMap(player, enemies, colliders, g.thorns);
  }

  drawMap(player, enemies, colliders, thorns) {
    const c = this.map;
    const W = 320;
    const R = 150;
    const k = R / (GLADE_R + 1);
    c.clearRect(0, 0, W, W);
    c.save();
    c.translate(W / 2, W / 2);
    c.rotate(Math.PI / 4); // match the camera's 45 degree yaw so up is up
    c.fillStyle = 'rgba(14, 20, 15, 0.92)';
    c.fillRect(-W, -W, W * 2, W * 2);
    c.beginPath();
    c.arc(0, 0, GLADE_R * k, 0, Math.PI * 2);
    c.fillStyle = 'rgba(120, 190, 100, 0.2)';
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = 'rgba(216, 180, 106, 0.35)';
    c.stroke();
    // 8 m spacing ring around the archer.
    c.beginPath();
    c.arc(player.pos.x * k, player.pos.z * k, 8 * k, 0, Math.PI * 2);
    c.setLineDash([6, 8]);
    c.strokeStyle = 'rgba(191, 248, 255, 0.25)';
    c.stroke();
    c.setLineDash([]);
    c.fillStyle = 'rgba(255, 255, 255, 0.16)';
    for (const o of colliders) {
      c.beginPath();
      c.arc(o.x * k, o.z * k, Math.max(4, o.r * k), 0, Math.PI * 2);
      c.fill();
    }
    for (const e of enemies) {
      if (e.dying >= 0) continue;
      c.beginPath();
      if (e.typeId === 'spitter') {
        const s = 8;
        c.moveTo(e.pos.x * k, e.pos.z * k - s);
        c.lineTo(e.pos.x * k + s, e.pos.z * k);
        c.lineTo(e.pos.x * k, e.pos.z * k + s);
        c.lineTo(e.pos.x * k - s, e.pos.z * k);
        c.closePath();
      } else {
        c.arc(e.pos.x * k, e.pos.z * k, e.guardian ? 14 : e.typeId === 'golem' ? 10 : 6, 0, Math.PI * 2);
      }
      c.fillStyle = this.colors[e.typeId] || this.colors.small;
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = '#0b0d12';
      c.stroke();
    }
    c.fillStyle = this.S.palette.danger;
    for (const t of thorns) {
      c.beginPath();
      c.arc(t.pos.x * k, t.pos.z * k, 4, 0, Math.PI * 2);
      c.fill();
    }
    c.save();
    c.translate(player.pos.x * k, player.pos.z * k);
    c.rotate(Math.PI - player.yaw);
    c.beginPath();
    c.moveTo(0, -12);
    c.lineTo(8, 8);
    c.lineTo(0, 3);
    c.lineTo(-8, 8);
    c.closePath();
    c.fillStyle = this.S.palette.playerFx;
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = '#0b0d12';
    c.stroke();
    c.restore();
    c.restore();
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
