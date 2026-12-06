import * as THREE from 'three';
import { GLADE_R } from './world.js';

// Screen HUD. Everything the player needs at a glance, grouped by where the eye goes:
//   top center   : the trial (wave, foes left, progress)
//   top right    : glade map + renown (score)
//   bottom left  : the hunter (portrait, health, dash)
//   bottom center: the bow (draw power and damage tier)
// Floating damage numbers and a low-health vignette sit on top.

const HOOD_SVG = `
<svg viewBox="0 0 64 64" aria-hidden="true">
  <path d="M32 6c-12 0-20 11-20 24v18c0 4 3 7 7 8l13 3 13-3c4-1 7-4 7-8V30C52 17 44 6 32 6z" fill="var(--hood)"/>
  <path d="M32 18c-7 0-12 6-12 13v7c0 6 5 11 12 11s12-5 12-11v-7c0-7-5-13-12-13z" fill="#1d1a26"/>
  <ellipse cx="32" cy="36" rx="9.5" ry="10" fill="var(--skin)"/>
  <ellipse cx="28.3" cy="36" rx="1.6" ry="2.4" fill="#1d1a26"/>
  <ellipse cx="35.7" cy="36" rx="1.6" ry="2.4" fill="#1d1a26"/>
  <path d="M32 6c-3 0-6 1-8 3 4-1 8 0 11 3 3-3 6-4 9-3-3-2-7-3-12-3z" fill="rgba(255,255,255,.18)"/>
</svg>`;

const DASH_SVG = `
<svg viewBox="0 0 32 32" aria-hidden="true">
  <path d="M5 21h9M3 16h11M6 11h8" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
  <path d="M16 8l11 8-11 8z" fill="currentColor"/>
</svg>`;

export class Hud {
  constructor(S) {
    this.S = S;
    const P = S.palette;
    const root = document.getElementById('hud');
    root.style.setProperty('--hood', P.hood);
    root.style.setProperty('--skin', P.skin);
    root.style.setProperty('--accent', P.playerFx);
    root.innerHTML = `
      <div class="vignette" id="lowhp"></div>
      <div id="floaters"></div>

      <section class="panel trial" id="trial">
        <div class="trial-title"><span class="leaf"></span>Trial of the Glade<span class="leaf r"></span></div>
        <div class="trial-wave" id="t-wave">Wave 1</div>
        <div class="trial-bar"><div class="fill" id="t-fill"></div></div>
        <div class="trial-sub" id="t-sub">Steady your bow</div>
      </section>

      <section class="mapbox">
        <div class="panel map"><canvas id="minimap" width="300" height="300"></canvas></div>
        <div class="panel renown">
          <div class="label">Renown</div>
          <div class="value" id="score">0</div>
          <div class="best" id="best"></div>
        </div>
      </section>

      <section class="panel vitals">
        <div class="portrait">${HOOD_SVG}</div>
        <div class="vit-body">
          <div class="vit-name">The Exile</div>
          <div class="hpbar"><div class="lag" id="hp-lag"></div><div class="fill" id="hp-fill"></div><div class="ticks"></div></div>
          <div class="hp-num"><span id="hp-num">100</span> / 100</div>
        </div>
        <div class="ability" id="dash">
          <div class="ring" id="dash-ring"></div>
          <div class="icon">${DASH_SVG}</div>
          <kbd>Space</kbd>
        </div>
      </section>

      <section class="drawmeter" id="drawmeter">
        <svg viewBox="0 0 220 70" class="arc">
          <path class="track" d="M14 60 Q110 -14 206 60" />
          <path class="fill" id="draw-arc" d="M14 60 Q110 -14 206 60" />
        </svg>
        <div class="tiers"><span id="tier1">I</span><span id="tier2">II</span><span id="tier3">III</span></div>
        <div class="drawlabel" id="draw-label">Hold to draw</div>
      </section>

      <div id="banner"></div>

      <div class="corner">
        <div id="help"><kbd>WASD</kbd> move <kbd>Mouse</kbd> aim <kbd>Hold</kbd> draw <kbd>Space</kbd> dash</div>
        <div id="styles">
          <button data-style="lowpoly"><kbd>1</kbd>Low-poly</button>
          <button data-style="toon"><kbd>2</kbd>Toon</button>
          <button data-style="pastel"><kbd>3</kbd>Pastel</button>
        </div>
      </div>
    `;
    const $ = (id) => document.getElementById(id);
    this.el = {
      wave: $('t-wave'), fill: $('t-fill'), sub: $('t-sub'), score: $('score'), best: $('best'),
      hpFill: $('hp-fill'), hpLag: $('hp-lag'), hpNum: $('hp-num'), dash: $('dash'), dashRing: $('dash-ring'),
      drawArc: $('draw-arc'), drawLabel: $('draw-label'), drawmeter: $('drawmeter'),
      tiers: [$('tier1'), $('tier2'), $('tier3')], banner: $('banner'), lowhp: $('lowhp'), floaters: $('floaters'),
      help: $('help'),
    };
    this.arcLen = this.el.drawArc.getTotalLength();
    this.el.drawArc.style.strokeDasharray = `${this.arcLen}`;
    this.map = $('minimap').getContext('2d');
    this.hpLag = 1;
    this.bannerT = 0;
    this.floaters = [];
    this.best = +(localStorage.getItem('archer-best') || 0);
    this.el.best.textContent = this.best ? `Best ${this.best}` : '';
    this.lastScore = -1;
    this.v = new THREE.Vector3();
    this.colors = { slime: P.slime, purple: P.slime2, golem: P.rock, spitter: P.spitter };
    this.helpT = 12;
  }

  banner(html, time = 1.9) {
    this.el.banner.innerHTML = html;
    this.el.banner.classList.add('show');
    this.bannerT = time;
  }

  // World-space damage number.
  floater(pos, text, kind = '') {
    const d = document.createElement('div');
    d.className = 'floater ' + kind;
    d.textContent = text;
    this.el.floaters.appendChild(d);
    this.floaters.push({ d, p: pos.clone(), age: 0, dx: (Math.random() - 0.5) * 30 });
  }

  update(dt, g) {
    const { player, state, enemies, colliders, camera, tune, drawTier } = g;
    // Trial.
    if (state.phase === 'fight') {
      const total = state.waveTotal || 1;
      const left = enemies.length + state.toSpawn;
      this.el.fill.style.width = `${((total - left) / total) * 100}%`;
      this.el.sub.textContent = left === 1 ? '1 creature remains' : `${left} creatures remain`;
    } else if (state.wave > 0 || state.phaseT > 0) {
      this.el.fill.style.width = state.wave ? '100%' : '0%';
      this.el.sub.textContent = state.over ? 'The trial has ended' : `Next wave in ${Math.ceil(Math.max(0, state.phaseT))}`;
    }
    this.el.wave.textContent = state.wave ? `Wave ${state.wave}` : 'Prepare';

    if (state.score !== this.lastScore) {
      this.el.score.textContent = state.score.toLocaleString();
      if (this.lastScore >= 0) {
        this.el.score.classList.remove('bump');
        void this.el.score.offsetWidth;
        this.el.score.classList.add('bump');
      }
      this.lastScore = state.score;
    }

    // Health.
    const hp = player.hp / tune.maxHp;
    this.hpLag += (hp - this.hpLag) * Math.min(1, dt * (this.hpLag > hp ? 2.5 : 20));
    this.el.hpFill.style.width = `${hp * 100}%`;
    this.el.hpLag.style.width = `${this.hpLag * 100}%`;
    this.el.hpNum.textContent = Math.ceil(player.hp);
    this.el.hpFill.classList.toggle('low', hp <= 0.3);
    this.el.lowhp.style.opacity = hp <= 0.3 && !state.over ? 0.55 + Math.sin(state.time * 5) * 0.25 : 0;

    // Dash.
    const cd = player.dashCd / tune.dashCooldown;
    this.el.dashRing.style.setProperty('--p', `${(1 - cd) * 360}deg`);
    this.el.dash.classList.toggle('ready', cd <= 0);

    // Draw meter.
    const dr = player.draw;
    this.el.drawArc.style.strokeDashoffset = `${this.arcLen * (1 - dr)}`;
    this.el.drawmeter.classList.toggle('active', player.drawing);
    this.el.drawmeter.classList.toggle('full', dr >= 1);
    const tier = player.drawing ? drawTier(dr) : 0;
    this.el.tiers.forEach((t, i) => t.classList.toggle('on', tier > i));
    this.el.drawLabel.textContent = !player.drawing ? 'Hold to draw' : dr >= 1 ? 'Full draw: piercing' : `${Math.round(dr * 100)}%`;

    // Banner.
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) this.el.banner.classList.remove('show');
    }
    if (this.helpT > 0) {
      this.helpT -= dt;
      if (this.helpT <= 0) this.el.help.classList.add('fade');
    }

    // Floaters.
    const w = innerWidth;
    const h = innerHeight;
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.age += dt;
      if (f.age > 0.9) {
        f.d.remove();
        this.floaters.splice(i, 1);
        continue;
      }
      this.v.copy(f.p).project(camera);
      const x = (this.v.x * 0.5 + 0.5) * w + f.dx * f.age;
      const y = (-this.v.y * 0.5 + 0.5) * h - 40 * f.age - 20;
      const s = f.age < 0.12 ? 0.6 + (f.age / 0.12) * 0.7 : 1.3 - Math.min(0.3, (f.age - 0.12) * 1.2);
      f.d.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${s})`;
      f.d.style.opacity = f.age > 0.6 ? 1 - (f.age - 0.6) / 0.3 : 1;
    }

    this.drawMap(player, enemies, colliders, g.thorns);
  }

  drawMap(player, enemies, colliders, thorns) {
    const c = this.map;
    const W = 300;
    const R = 132;
    const k = R / (GLADE_R + 1);
    c.clearRect(0, 0, W, W);
    c.save();
    c.translate(W / 2, W / 2);
    // Rotate so screen-up on the map matches screen-up in the game (camera yaw 45 deg).
    c.rotate(Math.PI / 4);
    c.beginPath();
    c.arc(0, 0, R, 0, Math.PI * 2);
    c.fillStyle = 'rgba(36, 60, 38, 0.9)';
    c.fill();
    c.beginPath();
    c.arc(0, 0, GLADE_R * k, 0, Math.PI * 2);
    c.fillStyle = this.S.palette.grass;
    c.globalAlpha = 0.55;
    c.fill();
    c.globalAlpha = 1;
    c.fillStyle = 'rgba(30, 27, 46, 0.55)';
    for (const o of colliders) {
      c.beginPath();
      c.arc(o.x * k, o.z * k, Math.max(4, o.r * k), 0, Math.PI * 2);
      c.fill();
    }
    for (const e of enemies) {
      const big = e.typeId === 'golem';
      c.beginPath();
      if (e.typeId === 'spitter') {
        const s = 8;
        c.moveTo(e.pos.x * k, e.pos.z * k - s);
        c.lineTo(e.pos.x * k + s, e.pos.z * k);
        c.lineTo(e.pos.x * k, e.pos.z * k + s);
        c.lineTo(e.pos.x * k - s, e.pos.z * k);
        c.closePath();
      } else {
        c.arc(e.pos.x * k, e.pos.z * k, big ? 10 : 6, 0, Math.PI * 2);
      }
      c.fillStyle = this.colors[e.typeId] || this.colors.slime;
      c.fill();
      c.lineWidth = 2.5;
      c.strokeStyle = '#1e1b2e';
      c.stroke();
    }
    c.fillStyle = '#ff7a59';
    for (const t of thorns) {
      c.beginPath();
      c.arc(t.pos.x * k, t.pos.z * k, 3.5, 0, Math.PI * 2);
      c.fill();
    }
    // Player arrow.
    c.save();
    c.translate(player.pos.x * k, player.pos.z * k);
    c.rotate(-player.yaw + Math.PI);
    c.beginPath();
    c.moveTo(0, -13);
    c.lineTo(9, 9);
    c.lineTo(0, 4);
    c.lineTo(-9, 9);
    c.closePath();
    c.fillStyle = '#fff8ec';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = '#1e1b2e';
    c.stroke();
    c.restore();
    c.restore();
  }

  saveBest(score) {
    if (score > this.best) {
      this.best = score;
      localStorage.setItem('archer-best', String(score));
      return true;
    }
    return false;
  }
}
