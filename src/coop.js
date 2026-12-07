// Local co-op: a second hunter on the same device.
//
// Player 1 is keyboard and mouse or the first controller. Player 2 is always a
// controller: its View/Back button sends 'join' through src/input.js, which moves that
// controller to input slot 1 and puts a second ranger into the glade, mid-run. The
// same button leaves again. The rules are the party's (src/party.js): the second
// hunter takes a bot's place, creatures hunt whoever holds their threat, a fallen
// hunter is down until someone stands next to them, and the run ends when nobody can.
//
// What lives here: the second ranger and its look, who is who on the ground (a ring
// under each hunter), player 2's draw ring, the mark over a downed hunter, and the one
// shared camera: it looks between the hunters, widens until both fit, and past its
// limit a leash holds back whoever walks away.
//
// main.js owns the hunters themselves (makeHunter, updatePlayer runs once per hunter).
import * as THREE from 'three';
import { createArcher } from './archer.js';
import { DEFAULT_LOADOUT, getLoadout, resolveLoadout, onLoadoutChange } from './loadout.js';
import { input } from './input.js';
import { PARTY } from './party.js';

// Feel values, shown in the tuning panel (Two hunters).
export const COOP = {
  maxView: 1.6, // how far the shared view may widen (1 is the solo view)
  margin: 3.4, // metres of screen kept free around each hunter before the view widens
  leash: 1.6, // metres from the screen edge where a hunter is held at the widest view
  ring: 0.6, // how strongly the ring under each hunter shows (0 hides it)
};

// Colors for who is who. Player effects stay cool white, cyan and white-gold; the
// danger color is never used for a hunter.
const TINT = ['#bff8ff', '#ffe6a3'];
// Player 2 wears a second kit, so two rangers never look alike. If player 1 already
// wears this cloak, player 2 takes the other one.
const LOOK2 = { ...DEFAULT_LOADOUT, cloak: 'dusk', trim: 'silver', cut: 'swallow', pattern: 'chevrons', hood: 'cowl', fletch: 'blue' };
const look2 = () => resolveLoadout({ ...LOOK2, cloak: getLoadout().cloak === LOOK2.cloak ? 'heather' : LOOK2.cloak });

const RING_SVG = '<svg viewBox="-24 -24 48 48"><circle class="ink" r="15"/><circle class="ring" r="15"/><circle class="draw" r="15" transform="rotate(-90)"/><circle class="dot" r="1.7"/></svg>';
const RING_LEN = 2 * Math.PI * 15;

/**
 * g: { scene, S, M, camera, hunters, makeHunter, resetHunter, party, state, hud, fx,
 *      camRight, camFwd, pitch, viewHalf(), collide(pos, r), tune, drawFill(draw), canJoin() }
 */
export function createCoop(g) {
  const { scene, camera, hunters, party, state } = g;
  const sinP = Math.sin(g.pitch);
  const v = new THREE.Vector3();
  let second = null; // the second hunter, kept between joins
  let source = null; // the input source that drives it

  // ---- Screen: player 2's draw ring and the mark over a downed hunter ----
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('./coop.css', import.meta.url).href;
  document.head.appendChild(css);
  const ui = document.createElement('div');
  ui.className = 'coop-ui';
  ui.innerHTML = `<div class="coop-ring hidden">${RING_SVG}</div>`;
  (document.getElementById('hud') || document.body).appendChild(ui);
  const ringEl = ui.querySelector('.coop-ring');
  const ringDraw = ringEl.querySelector('.draw');
  ringDraw.style.strokeDasharray = `${RING_LEN}`;
  const marks = hunters.map(() => null);
  function markFor(i) {
    if (!marks[i]) {
      const el = document.createElement('div');
      el.className = `coop-down p${i + 1}`;
      el.innerHTML = '<b>Down</b><span><i></i></span>';
      ui.appendChild(el);
      marks[i] = { el, fill: el.querySelector('i') };
    }
    return marks[i];
  }
  // One line in the pause menu's control list.
  const binds = document.querySelector('#pause .binds');
  if (binds) {
    const row = binds.insertRow(-1);
    row.innerHTML = '<td>Second hunter joins or leaves</td><td><kbd>View</kbd> on a second controller</td>';
  }

  // ---- World: a ring under each hunter, shown only with two ----
  const ringGeo = new THREE.RingGeometry(0.47, 0.57, 36);
  ringGeo.rotateX(-Math.PI / 2);
  const rings = TINT.map((c) => {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false }));
    m.layers.set(1); // drawn in color only, no ink outline
    m.renderOrder = 4;
    m.visible = false;
    scene.add(m);
    return m;
  });

  const duo = () => hunters.length > 1;

  // Where each hunter stands when a run starts.
  function startSpot(i) {
    return duo() ? [i === 0 ? -0.9 : 0.9, 0] : [0, 0];
  }

  function join(src) {
    if (duo()) return second;
    source = src || input.addSource('virtual');
    source.releaseAim();
    source.slot = 1;
    if (!second) {
      const rig = createArcher(g.S, g.M, look2());
      second = g.makeHunter(rig, 1);
    }
    const first = hunters[0];
    scene.add(second.rig.root);
    second.bar.group.visible = first.bar.group.visible; // hidden on the title shot
    g.resetHunter(second, first.pos.x + 1.2, first.pos.z + 0.5);
    g.collide(second.pos, g.tune.playerR);
    second.yaw = first.yaw;
    second.aimDir.set(Math.sin(first.yaw), 0, Math.cos(first.yaw));
    second.invuln = 1.5;
    hunters.push(second);
    for (const h of hunters) {
      h.px = h.pos.x;
      h.pz = h.pos.z;
    }
    party.setHunters(hunters);
    g.fx.burst(v.set(second.pos.x, 0.4, second.pos.z), TINT[1], 16, { speed: 3, up: 3, size: 0.1, life: 0.6 });
    if (!state.over && g.canJoin()) g.hud.banner('A second hunter joins<small>Stand next to a fallen friend to pick them up</small>', 2.2);
    document.body.classList.add('coop');
    return second;
  }

  function leave() {
    if (!duo()) return;
    hunters.length = 1;
    scene.remove(second.rig.root);
    second.bar.group.visible = false;
    second.drawing = false;
    second.draw = 0;
    second.downed = false;
    if (source) {
      source.releaseAim();
      if (source.kind === 'virtual') source.remove();
      else source.slot = 0;
    }
    source = null;
    party.setHunters(hunters);
    ringEl.classList.add('hidden');
    for (const m of marks) if (m) m.el.classList.remove('show');
    for (const r of rings) r.visible = false;
    if (!state.over) g.hud.banner('The second hunter leaves', 1.4);
    document.body.classList.remove('coop');
  }

  // View/Back on a controller: join with it, or leave if it is player 2's.
  input.on('join', (slot, src) => {
    if (!src || state.paused || !g.canJoin()) return;
    if (duo()) {
      if (src === source) leave();
    } else join(src);
  });
  // Player 1 changing their kit can free up or take player 2's cloak color.
  onLoadoutChange(() => second && second.rig.setLoadout(look2()));

  // Hold back whoever walked outward when the hunters are further apart than the
  // widest view can show along one screen axis (a ground direction).
  function hold(a, b, axis, max) {
    const sep = (b.pos.x - a.pos.x) * axis.x + (b.pos.z - a.pos.z) * axis.z;
    const over = Math.abs(sep) - max;
    if (over <= 0) return;
    const s = Math.sign(sep);
    const ma = Math.max(0, -s * ((a.pos.x - a.px) * axis.x + (a.pos.z - a.pz) * axis.z));
    const mb = Math.max(0, s * ((b.pos.x - b.px) * axis.x + (b.pos.z - b.pz) * axis.z));
    const t = ma + mb > 1e-6 ? ma / (ma + mb) : 0.5;
    a.pos.x += s * over * t * axis.x;
    a.pos.z += s * over * t * axis.z;
    b.pos.x -= s * over * (1 - t) * axis.x;
    b.pos.z -= s * over * (1 - t) * axis.z;
    // No pushing against the leash: drop the speed that points outward.
    for (const [h, sign] of [[a, -s], [b, s]]) {
      const out = sign * (h.vel.x * axis.x + h.vel.z * axis.z);
      if (out > 0) {
        h.vel.x -= sign * out * axis.x;
        h.vel.z -= sign * out * axis.z;
      }
    }
  }

  // After every hunter has moved this step.
  function update() {
    if (!duo()) return;
    // A controller that was unplugged takes its hunter with it.
    if (source && source.kind !== 'virtual' && !input.sources.includes(source)) return leave();
    const [a, b] = hunters;
    const halfH = g.viewHalf() * COOP.maxView;
    const halfW = halfH * (innerWidth / innerHeight);
    hold(a, b, g.camRight, 2 * Math.max(2, halfW - COOP.leash));
    hold(a, b, g.camFwd, (2 * Math.max(2, halfH - COOP.leash)) / sinP);
    for (const h of hunters) {
      h.px = h.pos.x;
      h.pz = h.pos.z;
    }
  }

  // The shared camera. Moves `goal` between the hunters and returns how much wider
  // than the solo view the screen has to be for both to fit (1 when alone).
  function frame(goal) {
    if (!duo()) return 1;
    const [a, b] = hunters;
    goal.set((a.pos.x + b.pos.x) / 2, 0, (a.pos.z + b.pos.z) / 2);
    const dx = (b.pos.x - a.pos.x) / 2;
    const dz = (b.pos.z - a.pos.z) / 2;
    const sx = Math.abs(dx * g.camRight.x + dz * g.camRight.z);
    const sy = Math.abs(dx * g.camFwd.x + dz * g.camFwd.z) * sinP;
    const halfH = g.viewHalf();
    const halfW = halfH * (innerWidth / innerHeight);
    return Math.min(COOP.maxView, Math.max(1, (sx + COOP.margin) / halfW, (sy + COOP.margin) / halfH));
  }

  // Screen and ground marks, after the camera has moved.
  function hud(dt) {
    const on = duo();
    hunters.forEach((h, i) => {
      const r = rings[i];
      r.visible = on && COOP.ring > 0;
      if (r.visible) {
        r.position.set(h.pos.x, 0.05, h.pos.z);
        r.material.opacity += ((h.downed ? 0.3 + Math.sin(state.time * 6) * 0.15 : COOP.ring) - r.material.opacity) * Math.min(1, dt * 10);
      }
      const m = on || marks[i] ? markFor(i) : null;
      if (!m) return;
      const show = on && h.downed && !state.over;
      m.el.classList.toggle('show', show);
      if (show) {
        v.set(h.pos.x, 2.3, h.pos.z).project(camera);
        m.el.style.transform = `translate(${((v.x * 0.5 + 0.5) * innerWidth).toFixed(0)}px, ${((0.5 - v.y * 0.5) * innerHeight).toFixed(0)}px)`;
        m.fill.style.width = `${Math.min(100, ((h.rez || 0) / PARTY.reviveTime) * 100)}%`;
      }
    });
    if (!on) return;
    // Player 2's draw ring rides at their aim point: the same ring as the cursor's.
    const h = second;
    const hide = !!(state.over || state.paused || h.downed);
    ringEl.classList.toggle('hidden', hide);
    if (hide) return;
    v.copy(h.aimPoint).project(camera);
    ringEl.style.transform = `translate(${((v.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px, ${((0.5 - v.y * 0.5) * innerHeight).toFixed(1)}px)`;
    const dr = h.drawing ? h.draw : 0;
    ringDraw.style.strokeDashoffset = `${RING_LEN * (1 - (dr > 0 ? Math.max(0, Math.min(1, g.drawFill(dr))) : 0))}`;
    ringEl.classList.toggle('drawing', !!h.drawing);
    ringEl.classList.toggle('full', dr >= 1);
    ringEl.classList.toggle('perfect', h.drawing && h.act.isPerfect());
  }

  function onDown(h) {
    g.hud.banner('A hunter is down<small>Stand next to them to pick them up</small>', 1.8);
    g.fx.burst(v.set(h.pos.x, 0.8, h.pos.z), TINT[hunters.indexOf(h)] || TINT[0], 10, { speed: 2.5, up: 2.5, size: 0.09, life: 0.5 });
  }
  function onRevive(h) {
    g.hud.floater(new THREE.Vector3(h.pos.x, 2.3, h.pos.z), 'Back up', 'heal');
    g.fx.burst(v.set(h.pos.x, 0.6, h.pos.z), TINT[hunters.indexOf(h)] || TINT[0], 14, { speed: 3, up: 3, size: 0.09, life: 0.5 });
  }

  return {
    get active() {
      return duo();
    },
    get second() {
      return duo() ? second : null;
    },
    get source() {
      return source;
    },
    join,
    leave,
    startSpot,
    update,
    frame,
    hud,
    onDown,
    onRevive,
    gui(root) {
      const f = root.addFolder('Two hunters');
      f.add(COOP, 'maxView', 1, 2.4, 0.05);
      f.add(COOP, 'margin', 1, 8, 0.1);
      f.add(COOP, 'leash', 0.5, 5, 0.1);
      f.add(COOP, 'ring', 0, 1, 0.05);
      return f;
    },
  };
}
