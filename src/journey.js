import * as THREE from 'three';
import { createBird } from './bird.js';
import './journey.css';

// The flight between worlds (Noah, 7 December): when a world's tenth level is cleared a
// great bird flies in and lands, everyone hops on, it carries them off, a loading screen
// names the next world, and the bird sets them down there.
//
// It runs on game time (`step(dt)`), so the scripted checks can fly through it with
// window.__sim. Presentation only: it moves the actors it is handed and asks the game to
// swap the world (`load`) at the one moment the screen is covered.
//
//   call     the bird calls; black bars slide in; the fog of war lifts
//   land     it glides in from screen right and lands beside the party
//   board    everyone hops onto its back, one after another
//   lift     it takes off and flies out of the picture; the loading screen fades in
//   load     the loading screen: the next world's name, its levels, its objective.
//            The world is swapped here.
//   arrive   it glides into the new world and lands
//   alight   everyone hops off
//   leave    the bird flies away; the hunters have control again from here
//
// Enter (or a controller's confirm) skips ahead: to the loading screen, or to the end.

export const JOURNEY = {
  call: 1.1,
  land: 2.5,
  hop: 0.5, // seconds one hop takes
  hopGap: 0.24, // seconds between one actor's first hop and the next one's
  hopReach: 5, // metres one hop covers at most
  lift: 3.1,
  load: 2.6, // the least time the loading screen stays
  arrive: 2.7,
  leave: 2.4,
  view: 1.28, // the camera looks this much wider during the flight
  height: 17, // how high the bird flies in from
  far: 30, // how far off it starts and ends, in metres across the screen
  bird: new URLSearchParams(location.search).get('bird') || 'owl',
};

const RIGHT = new THREE.Vector3(Math.SQRT1_2, 0, -Math.SQRT1_2); // screen right on the ground
const UP = new THREE.Vector3(-Math.SQRT1_2, 0, -Math.SQRT1_2); // up the screen on the ground
const ORDER = ['call', 'land', 'board', 'lift', 'load', 'arrive', 'alight', 'leave'];
const ease = (x) => x * x * (3 - 2 * x);
const easeOut = (x) => 1 - (1 - x) * (1 - x);
const clamp01 = (x) => Math.min(1, Math.max(0, x));

// ctx: {
//   scene, S, hudEl,
//   actors(): [{ obj, pos, bar? }]   who rides: obj is moved and turned, pos is kept in step (x, z)
//   landing(near): Vector3           open ground for the bird beside `near`
//   load(): void                     swap the world; actors() then stand on the new one
//   spots(i): [x, z]                 where actor i stands after hopping off
//   done(): void                     the hunters have control again
//   sound: { call(), wing(pos), thump(pos) }
// }
export function createJourney(ctx) {
  const bird = createBird(ctx.S, JOURNEY.bird);
  bird.root.visible = false;
  ctx.scene.add(bird.root);

  // ---- Screen: black bars and the loading card ----------------------------------
  const el = document.createElement('div');
  el.id = 'journey';
  el.innerHTML = `
    <div class="jr-bar jr-top"></div>
    <div class="jr-bar jr-bottom"></div>
    <div class="jr-load">
      <div class="jr-card">
        <div class="jr-eyebrow"></div>
        <h2 class="jr-name"></h2>
        <div class="jr-levels"></div>
        <div class="jr-flight" aria-hidden="true">
          <i class="jr-dot"></i>
          <svg class="jr-wing" viewBox="0 0 64 32"><path d="M2 20 C12 4 24 6 32 16 C40 6 52 4 62 20 C52 14 42 16 32 24 C22 16 12 14 2 20 Z"/></svg>
          <i class="jr-dot"></i>
        </div>
        <div class="jr-goal"></div>
        <div class="jr-how"></div>
      </div>
    </div>
    <div class="jr-skip"><kbd>Enter</kbd>Skip</div>`;
  ctx.hudEl.appendChild(el);
  const $ = (c) => el.querySelector(c);
  $('.jr-skip').addEventListener('click', () => j.skip()); // a tap, where there is no Enter key

  const riders = [];
  const L = new THREE.Vector3(); // where the bird stands
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  let phase = -1;
  let t = 0;
  let info = null;
  let loaded = false;
  let handed = false;
  let yaw = 0;

  const j = {
    active: false, // the journey has the hunters (no input, no damage, no waves)
    flying: false, // the bird is still in the picture
    camGoal: new THREE.Vector3(),
    view: 1, // camera widening, 1 = play view
    clear: 0, // 0..1: how far the fog of war is lifted
    bird,
    get phase() {
      return phase < 0 ? '' : ORDER[phase];
    },

    // to: { index (0-based world number), name, levels: [first, last], goal, how }
    begin(next) {
      info = next;
      loaded = false;
      handed = false;
      j.active = true;
      j.flying = true;
      riders.length = 0;
      ctx.actors().forEach((a, i) => riders.push({ a, seat: i, on: false, hop: null, wait: 0, y0: a.obj.position.y }));
      $('.jr-eyebrow').textContent = `World ${next.index + 1}`;
      $('.jr-name').textContent = next.name;
      $('.jr-levels').textContent = `Levels ${next.levels[0]} to ${next.levels[1]}`;
      $('.jr-goal').textContent = next.goal;
      $('.jr-how').textContent = next.how || '';
      el.classList.remove('loading');
      el.classList.add('on');
      document.body.classList.add('travel');
      enter(0);
    },

    step(dt) {
      if (phase < 0) return;
      t += dt;
      const name = ORDER[phase];
      const dur = JOURNEY[name] ?? 0;
      const k = dur ? clamp01(t / dur) : 1;
      let open = 0;
      let pitch = 0;
      let glide = 0;

      if (name === 'call') {
        j.clear = ease(k);
        j.view = 1 + (JOURNEY.view - 1) * ease(k);
        if (k >= 1) enter(1);
      } else if (name === 'land' || name === 'arrive') {
        flyIn(k);
        open = k < 0.93 ? 1 : 0;
        glide = k < 0.7 ? 0.8 : 0;
        pitch = k > 0.6 ? 0.3 * Math.sin(((k - 0.6) / 0.4) * Math.PI) : -0.08;
        j.camGoal.copy(L).lerp(focus(), name === 'land' ? 0.5 : 0);
        if (name === 'arrive') j.clear = 1;
        if (k >= 1) {
          bird.root.position.copy(L);
          bird.squash(1);
          ctx.sound.thump(L);
          enter(phase + 1);
        }
      } else if (name === 'board') {
        let all = true;
        riders.forEach((r, i) => {
          if (r.on) return;
          all = false;
          if (!r.hop && t >= i * JOURNEY.hopGap) nextHop(r, bird.seat(r.seat, tmp));
        });
        j.camGoal.copy(L).lerp(focus(), 0.3);
        if (all && (j.wait = (j.wait || 0) + dt) > 0.45) {
          j.wait = 0;
          enter(phase + 1);
        }
      } else if (name === 'lift') {
        flyOut(k);
        open = 1;
        pitch = 0.42 * (1 - k * 0.6);
        // The camera follows the climb for a moment, then lets the bird go.
        if (k < 0.35) j.camGoal.set(bird.root.position.x, 0, bird.root.position.z);
        if (k > 0.72) el.classList.add('loading');
        if (k >= 1) enter(phase + 1);
      } else if (name === 'load') {
        el.classList.add('loading');
        if (!loaded && t >= 0.45) swap();
        if (loaded && k >= 1) enter(phase + 1);
      } else if (name === 'alight') {
        let all = true;
        riders.forEach((r, i) => {
          if (!r.on && !r.hop) return;
          all = false;
          if (r.on && t >= i * JOURNEY.hopGap) {
            r.on = false;
            const [x, z] = ctx.spots(i);
            r.goal = tmp.set(x, r.y0, z).clone();
            nextHop(r, r.goal);
          }
        });
        j.camGoal.copy(focus());
        j.view = 1 + (JOURNEY.view - 1) * (1 - ease(clamp01(t / 1.2)));
        j.clear = 1 - ease(clamp01(t / 1.2));
        if (all) enter(phase + 1);
      } else if (name === 'leave') {
        flyOut(k);
        open = 1;
        pitch = 0.42 * (1 - k * 0.6);
        j.view = 1;
        j.clear = 0;
        if (k >= 1) finish();
      }

      // Hops in flight, and riders carried on the bird's back.
      for (const r of riders) {
        if (r.hop) hopStep(r, dt);
        else if (r.on) sit(r);
      }
      if (bird.root.visible) {
        bird.root.rotation.y = yaw;
        if (bird.update(dt, { open, pitch, glide }) && open) ctx.sound.wing(bird.root.position);
      }
    },

    // Enter or confirm: on to the loading screen, or straight to the end.
    skip() {
      if (phase < 0 || !j.active) return false;
      const name = ORDER[phase];
      if (phase < ORDER.indexOf('load')) {
        for (const r of riders) {
          r.hop = null;
          r.on = true;
        }
        bird.root.visible = false;
        el.classList.add('loading');
        enter(ORDER.indexOf('load'));
        t = Math.max(0, JOURNEY.load - 0.9);
        return true;
      }
      if (name === 'load') return false;
      // Arriving or hopping off: everyone is put down where they belong.
      riders.forEach((r, i) => {
        const [x, z] = ctx.spots(i);
        r.hop = null;
        r.on = false;
        place(r, x, r.y0, z);
      });
      j.view = 1;
      j.clear = 0;
      el.classList.remove('loading');
      bird.root.position.copy(L);
      enter(ORDER.indexOf('leave'));
      return true;
    },

    // A restart or a fall while the bird is about: put everything away.
    cancel() {
      if (phase < 0) return;
      for (const r of riders) if (r.on || r.hop) r.a.obj.position.y = r.y0;
      riders.length = 0;
      finish();
      j.active = false;
      j.view = 1;
      j.clear = 0;
      el.classList.remove('on', 'loading');
      document.body.classList.remove('travel');
    },
  };

  function enter(i) {
    phase = i;
    t = 0;
    const name = ORDER[i];
    if (name === 'call') {
      ctx.sound.call();
      L.copy(ctx.landing(focus()));
      j.camGoal.copy(focus());
    } else if (name === 'land' || name === 'arrive') {
      if (name === 'arrive') el.classList.remove('loading');
      bird.root.visible = true;
      // In from screen right, high, on a long glide down to the landing.
      from.copy(L).addScaledVector(RIGHT, JOURNEY.far).addScaledVector(UP, 7);
      from.y = JOURNEY.height;
      yaw = Math.atan2(L.x - from.x, L.z - from.z);
      flyIn(0);
      ctx.sound.wing(from);
    } else if (name === 'lift' || name === 'leave') {
      // On to screen left and up: the same heading it came in on.
      from.copy(L);
      to.copy(L).addScaledVector(RIGHT, -JOURNEY.far).addScaledVector(UP, 9);
      to.y = JOURNEY.height + 4;
      bird.squash(0.7);
      if (name === 'leave' && !handed) hand();
    } else if (name === 'load') {
      bird.root.visible = false;
    } else if (name === 'alight') {
      j.camGoal.copy(focus());
    }
  }

  // The swap happens under the loading screen: new ground, and the bird waits above it.
  function swap() {
    loaded = true;
    ctx.load();
    const [x, z] = ctx.spots(0);
    L.copy(ctx.landing(tmp.set(x, 0, z)));
    j.camGoal.copy(L);
    for (const r of riders) r.on = true;
  }
  function hand() {
    handed = true;
    j.active = false;
    el.classList.remove('on', 'loading');
    document.body.classList.remove('travel');
    riders.length = 0;
    ctx.done();
  }
  function finish() {
    phase = -1;
    bird.root.visible = false;
    j.flying = false;
  }

  // Where the party is: the middle of everyone still on the ground.
  const mid = new THREE.Vector3();
  function focus() {
    mid.set(0, 0, 0);
    let n = 0;
    for (const r of riders.length ? riders : ctx.actors().map((a) => ({ a }))) {
      mid.x += r.a.pos.x;
      mid.z += r.a.pos.z;
      n++;
    }
    if (n) mid.multiplyScalar(1 / n);
    mid.y = 0;
    return mid;
  }

  function flyIn(k) {
    // A glide that flattens out, then a short flare straight down onto the feet.
    const e = easeOut(k);
    bird.root.position.lerpVectors(from, L, e);
    bird.root.position.y = from.y * Math.pow(1 - k, 1.7);
  }
  function flyOut(k) {
    // A crouch and a leap, then away faster and faster.
    const e = k * k;
    bird.root.position.lerpVectors(from, to, e);
    bird.root.position.y = to.y * (1 - Math.pow(1 - k, 1.6));
    if (k > 0.02) yaw = Math.atan2(to.x - from.x, to.z - from.z);
  }

  function place(r, x, y, z) {
    r.a.obj.position.set(x, y, z);
    if (r.a.pos !== r.a.obj.position) r.a.pos.set(x, r.a.pos.y, z);
  }
  // One hop toward `goal`: at most hopReach metres, the last one lands on the goal.
  function nextHop(r, goal) {
    const p = r.a.obj.position;
    const d = Math.hypot(goal.x - p.x, goal.z - p.z);
    const last = d <= JOURNEY.hopReach;
    const f = last ? 1 : JOURNEY.hopReach / d;
    r.hop = {
      t: 0,
      x0: p.x, y0: p.y, z0: p.z,
      x1: p.x + (goal.x - p.x) * f, y1: last ? goal.y : r.y0, z1: p.z + (goal.z - p.z) * f,
      h: 0.9 + Math.min(d, JOURNEY.hopReach) * 0.28,
      last,
      seat: goal === tmp, // hopping onto the bird: the seat moves, so the end is read again
    };
    r.a.obj.rotation.y = Math.atan2(goal.x - p.x, goal.z - p.z);
  }
  function hopStep(r, dt) {
    const h = r.hop;
    h.t += dt / JOURNEY.hop;
    const k = clamp01(h.t);
    if (h.seat && h.last) {
      const s = bird.seat(r.seat, tmp);
      h.x1 = s.x;
      h.y1 = s.y;
      h.z1 = s.z;
    }
    place(r, h.x0 + (h.x1 - h.x0) * k, h.y0 + (h.y1 - h.y0) * k + 4 * h.h * k * (1 - k), h.z0 + (h.z1 - h.z0) * k);
    if (k < 1) return;
    r.hop = null;
    ctx.sound.thump(r.a.obj.position);
    if (h.seat && h.last) {
      r.on = true;
      bird.squash(0.45);
    } else if (h.seat) nextHop(r, bird.seat(r.seat, tmp));
    else if (!h.last) nextHop(r, r.goal);
    else r.a.obj.rotation.y = Math.PI * 0.75; // off the bird: face the camera's way, down the screen
  }
  function sit(r) {
    const s = bird.seat(r.seat, tmp);
    place(r, s.x, s.y - 0.3, s.z);
    r.a.obj.rotation.y = yaw;
  }

  return j;
}
