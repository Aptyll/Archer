// Abilities: a pool of hunter skills, three of them equipped on Q, E and R (Noah,
// 7 December: "a wide variety of abilities, diablo style, and allow players to choose").
//
// The pool (POOL below) holds skills and ultimates. Q and E each take any skill, R takes
// an ultimate. The choice is made in the skill book (src/skillbook.js, K) and kept in
// this browser. Everything that shows or binds an ability reads the pool: the keys, the
// controller and touch buttons, the icons at the bottom of the screen, the pips over
// the hunter, the hints and the check (tools/abilities.mjs). To add an ability: an
// entry in POOL, its numbers in ABIL, its cast in CAST.
//
// Rules that hold for every ability:
//   - A cast is instant and does not interrupt a draw, so it weaves into the bow.
//   - No cast mid-roll (the roll stays purely defensive); a press is buffered for
//     ABIL.buffer seconds, so one pressed at the end of a roll is not lost.
//   - Each slot has its own cooldown. A perfect arrow that lands takes
//     ABIL.perfectRefund seconds off every running cooldown: the bow feeds the kit.
//   - Ability arrows go through the same hit rules as the bow (guard, weak points,
//     gear) unless the ability says otherwise, but they are not shots of the bow: they
//     do not count toward accuracy and never start a Focus streak.
//   - Area effects (a blast, the rain, a gust, a trap) hit from where no creature
//     guards, so they deal their full damage.
//   - An ability swapped in during a fight starts on its cooldown.
//   - Locked during the first-run warm-up.
//
// Each hunter owns its cooldowns (`h.abil`). Devices send `ability1` to `ability3`
// through src/input.js; the keyboard calls `key()`.
import * as THREE from 'three';
import { ARROW } from './fx.js';
import { store } from './store.js';

export const ABIL = {
  buffer: 0.2, // s a press waits for the cast to become possible
  perfectRefund: 1, // s every running cooldown loses when a perfect arrow lands
  face: 0.28, // s the hunter keeps facing the aim after a cast
  pips: 1, // size of the cooldown pips over the hunter (0 hides them)
  bar: true, // the three icons at the bottom of the screen
  // Skills (Q or E)
  volley: { cd: 6, arrows: 5, spread: 36, power: 0.5 }, // spread: degrees, edge to edge
  chain: { cd: 8, jumps: 3, reach: 7, power: 0.67 },
  burst: { cd: 9, radius: 2.6, damage: 2, power: 0.6 },
  pin: { cd: 10, time: 1.6, damage: 1, range: 18, speed: 46, bounces: 1 },
  trap: { cd: 12, reach: 8, arm: 0.4, lasts: 20, trigger: 1.3, time: 2.5, damage: 2, max: 2 },
  gust: { cd: 9, radius: 4.5, push: 3, stagger: 0.7, damage: 1 }, // push: metres for a light creature
  mark: { cd: 12, time: 6, bonus: 1.3, near: 4 },
  vault: { cd: 7, dist: 6, arrows: 3, spread: 16, power: 0.5 },
  bark: { cd: 16, amount: 30, time: 5 },
  quick: { cd: 14, time: 4, rate: 2.2 },
  // Ultimates (R)
  rain: { cd: 40, radius: 3.5, reach: 14, delay: 0.5, time: 2.5, tick: 0.25, damage: 1, arrows: 16 }, // arrows: drawn per second
  sky: { cd: 35, damage: 10, wide: 0.45, range: 26, speed: 52 },
  eagle: { cd: 45, time: 6, rate: 1.3 },
  nova: { cd: 35, arrows: 18, rings: 2, gap: 0.22, power: 0.5 },
};

const svg = (d) => `<svg viewBox="0 0 32 32"><path d="${d}"/></svg>`;
// `slot` is 'skill' (Q or E) or 'ult' (R). `kind` is the family shown in the book.
// `what` is one sentence a player reads in the book; keep it to what the ability does.
export const POOL = [
  { id: 'volley', slot: 'skill', kind: 'Attack', name: 'Volley', what: 'Five arrows in a fan. Point blank, all five land on one creature.', icon: svg('M16 27V6M12.5 9.5 16 6l3.5 3.5M16 27 7.5 11M7 15.5 7.5 11l4 1.500M16 27l8.500-16M25 15.5 24.5 11l-4 1.5') },
  { id: 'chain', slot: 'skill', kind: 'Attack', name: 'Chain Shot', what: 'An arrow that leaps from the creature it hits to the next, up to three more.', icon: svg('M5 24 12 9l8 12 7-15M23.500 6H27v3.500') },
  { id: 'burst', slot: 'skill', kind: 'Attack', name: 'Burst Arrow', what: 'Bursts where it lands and hits everything close by. A blast ignores guard.', icon: svg('M16 16m-3.500 0a3.500 3.500 0 1 0 7 0a3.500 3.500 0 1 0-7 0M16 4v5M16 23v5M4 16h5M23 16h5M7.500 7.500l3.500 3.500M21 21l3.500 3.500M24.500 7.500 21 11M11 21l-3.500 3.500') },
  { id: 'pin', slot: 'skill', kind: 'Control', name: 'Pin Shot', what: 'A fast bolt that pins a creature. It stops what it was doing and is open.', icon: svg('M16 4v18M11 17l5 5 5-5M8 27h16') },
  { id: 'trap', slot: 'skill', kind: 'Control', name: 'Snare Trap', what: 'A snare at the aim point. The first creature to step in is pinned for longer.', icon: svg('M5 22a11 11 0 0 1 22 0M5 22h22M9 22l2-4 2 4 3-4 3 4 2-4 2 4M16 11V7') },
  { id: 'gust', slot: 'skill', kind: 'Control', name: 'Windburst', what: 'Blows back and staggers every creature near you, and stops their attacks. Into cover is a wall slam.', icon: svg('M5 11h13a3.500 3.500 0 1 0-3.500-3.500M5 16h19a3.500 3.500 0 1 1-3.500 3.500M5 21h9a3 3 0 1 1-3 3') },
  { id: 'mark', slot: 'skill', kind: 'Control', name: "Hunter's Mark", what: 'Marks the creature at your aim. It is open from every side, takes more damage and cannot hide.', icon: svg('M16 16m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0M16 3v7M16 22v7M3 16h7M22 16h7') },
  { id: 'vault', slot: 'skill', kind: 'Movement', name: 'Vault', what: 'A long leap the way you move, or back from your aim. Untouchable in the air, three arrows as you go.', icon: svg('M5 25c2-12 9-18 20-17M19 4.500 25 8l-3.500 6M5 25h7') },
  { id: 'bark', slot: 'skill', kind: 'Defense', name: 'Barkskin', what: 'A bark shield soaks up the next hits for a few seconds.', icon: svg('M16 4l10 4v7c0 7-4.500 11-10 13C10.500 26 6 22 6 15V8zM16 10v12M12 14l4 3 4-3') },
  { id: 'quick', slot: 'skill', kind: 'Bow', name: 'Quickdraw', what: 'For a few seconds the bow draws more than twice as fast, with no pause between arrows.', icon: svg('M9 4q14 12 0 24M9 4v24M6 16h20M22 12l4 4-4 4M14 9h5M14 23h5') },
  { id: 'rain', slot: 'ult', kind: 'Ultimate', name: 'Arrow Rain', what: 'Arrows fall on the aim point for a few seconds. They come from above, where nothing guards.', icon: svg('M9 5v10M6.5 12.5 9 15l2.5-2.500M16 9v12M13.5 18.5 16 21l2.5-2.500M23 5v10M20.5 12.5 23 15l2.5-2.500M6 27h20') },
  { id: 'sky', slot: 'ult', kind: 'Ultimate', name: 'Skybreaker', what: 'One great bolt. It goes through every creature on its line and through every guard.', icon: svg('M4 16h22M19 8l8 8-8 8M4 11l4 5-4 5M10 11l4 5-4 5') },
  { id: 'eagle', slot: 'ult', kind: 'Ultimate', name: 'Eagle Eye', what: 'For a few seconds every full draw is a perfect shot, and the bow draws faster.', icon: svg('M3 16c4-6 8.500-9 13-9s9 3 13 9c-4 6-8.500 9-13 9S7 22 3 16zM16 16m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0') },
  { id: 'nova', slot: 'ult', kind: 'Ultimate', name: 'Arrow Nova', what: 'Two rings of arrows fly out all around you.', icon: svg('M16 16m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M16 3v6M16 23v6M3 16h6M23 16h6M6.800 6.800l4.200 4.200M21 21l4.200 4.200M25.200 6.800 21 11M11 21l-4.200 4.200M13.500 5.500 16 3l2.500 2.500M13.500 26.500 16 29l2.500-2.500') },
];
export const SLOT_KEYS = ['Q', 'E', 'R'];
export const DEFAULT_KIT = ['volley', 'pin', 'rain'];
const BY_ID = Object.fromEntries(POOL.map((a) => [a.id, a]));
const KEY_SLOT = Object.fromEntries(SLOT_KEYS.map((k, i) => [k.toLowerCase(), i]));
const slotKind = (i) => (i === 2 ? 'ult' : 'skill');
const SAVE = 'archer-abilities';

// A saved kit is only taken if every slot holds an ability of its kind, once.
function loadKit() {
  try {
    const k = JSON.parse(store.get(SAVE) || 'null');
    if (Array.isArray(k) && k.length === 3 && k.every((id, i) => BY_ID[id] && BY_ID[id].slot === slotKind(i)) && k[0] !== k[1]) return k;
  } catch {
    // an unreadable save is the same as none
  }
  return [...DEFAULT_KIT];
}

// One line that names the keys, for the one-time hint (src/flow.js). The class lets
// the controller swap the keys for its buttons (src/padui.js).
export const abilityHint = (kit = loadKit()) => `<span class="abil-keys">${kit.map((id, i) => `<kbd>${SLOT_KEYS[i]}</kbd> ${BY_ID[id].name}`).join(' ')} <kbd>K</kbd> choose</span>`;

const UP = new THREE.Vector3(0, 1, 0);
const NOTHING = new THREE.Matrix4().makeScale(0, 0, 0); // an instance that draws nothing
const KB = Math.log(500); // a creature's knockback speed decays by 0.002 a second, so speed / KB is the distance
const COOL = '#9feeff'; // cyan: skills
const GOLD = '#ffe6a3'; // white-gold: ultimates
const BACK = '#0b0d12';

/**
 * g: { scene, hunters, enemies, thorns, state, arrows, fx, hud, sfx, input, foliage, playR,
 *      tune (main.js TUNE: the roll's numbers), hunterOf(slot), kill(e),
 *      threat(e, hunter, dmg), dmgMul(), rolling(hunter),
 *      locked() (no casting: run over, warm-up), busy() (a menu is up),
 *      onCast(slot, hunter) }
 */
export function createAbilities(g) {
  const { scene, hunters, enemies, state, arrows, fx, hud, sfx, input } = g;
  const v = new THREE.Vector3();
  const kit = loadKit(); // ability ids on Q, E, R (shared by every hunter on this device)
  const listeners = [];
  const zones = []; // rains in progress
  const bolts = []; // ability arrows in flight that leave a trail or end in something
  const traps = [];
  const marks = [];
  const rings = []; // short expanding rings: a gust, a blast, a trap closing
  const later = []; // timed follow-ups: the second ring of a nova

  const def = (i) => BY_ID[kit[i]];
  const stateOf = (h) => (h.abil ||= { cd: [0, 0, 0], buf: [0, 0, 0], flash: [0, 0, 0], deny: [0, 0, 0], pips: null, bark: 0, quick: 0, eagle: 0, aura: null });
  const canCast = (h) => !g.locked() && !h.downed && !(h.deadT >= 0) && !g.rolling(h);
  const alive = (e) => !e.dead && !(e.dying >= 0);
  const tally = (k) => {
    const t = (state.tally ||= {});
    t[k] = (t[k] || 0) + 1;
  };
  const say = (h, text, kind = 'block') => hud.floater(new THREE.Vector3(h.pos.x, 2.4, h.pos.z), text, kind);

  // A press from any device. On cooldown it is refused at once (a dull tick, the pip
  // shakes) unless the cooldown ends inside the buffer; otherwise it waits in the buffer.
  function press(i, h) {
    if (!h || !def(i) || g.busy() || g.locked() || h.downed) return false;
    const st = stateOf(h);
    if (st.cd[i] > ABIL.buffer) {
      st.deny[i] = 1;
      sfx.ability?.('deny');
      return false;
    }
    st.buf[i] = ABIL.buffer;
    return true;
  }

  function cast(i, h) {
    const st = stateOf(h);
    const a = def(i);
    st.buf[i] = 0;
    // Face the aim at once and for a moment after, like a shot.
    const yaw = h.yaw;
    h.castT = ABIL.face;
    h.yaw = Math.atan2(h.aimDir.x, h.aimDir.z);
    if (CAST[a.id](h, st) === false) {
      // Nothing to cast on (a mark with no creature at the aim): no cooldown is spent.
      h.castT = 0;
      h.yaw = yaw;
      st.deny[i] = 1;
      sfx.ability?.('deny');
      return false;
    }
    h.rig.root.rotation.y = h.yaw;
    st.cd[i] = ABIL[a.id].cd;
    h.rig.release();
    input.feedback('release', a.slot === 'ult' ? 1 : 0.6, h.slot);
    tally(`ability:${a.id}`);
    g.onCast?.(i, h);
    return true;
  }

  // ---- Shared pieces ----
  const muzzle = (h, dir) => new THREE.Vector3(h.pos.x, ARROW.height, h.pos.z).addScaledVector(dir, ARROW.muzzle);
  // An arrow that belongs to an ability: its hits are the hunter's (threat, gear), but
  // it is no shot of the bow (accuracy, Focus). One that misses does not litter the
  // glade for long.
  const own = (a, h, id) => {
    a.by = h;
    a.counted = true;
    a.ability = id;
    a.stuckAge = 4.6;
    return a;
  };
  // `n` arrows spread evenly over `spread` degrees around `dir`.
  function fan(h, dir, n, spread, power, id, turn = 0) {
    n = Math.max(1, Math.round(n));
    const origin = muzzle(h, dir);
    const out = [];
    for (let k = 0; k < n; k++) {
      const ang = (n > 1 ? (k / (n - 1) - 0.5) * spread : 0) * (Math.PI / 180) + turn;
      out.push(own(arrows.fire(origin, dir.clone().applyAxisAngle(UP, ang), power), h, id));
    }
    return out;
  }
  // Damage that is not an arrow: a blast, the rain, a gust, a trap. Full damage, no guard.
  function strike(e, dmg, h, tag = '') {
    if (!alive(e)) return false;
    dmg = Math.round(dmg * g.dmgMul() * (e.markT > 0 ? ABIL.mark.bonus : 1) * 100) / 100;
    e.hp -= dmg;
    e.flash = 1;
    e.hitT = Math.max(e.hitT || 0, 0.6);
    e.bar.set(Math.max(0, e.hp) / e.type.hp);
    g.threat(e, h, dmg);
    hud.floater(new THREE.Vector3(e.pos.x, e.barHeight() - 0.2, e.pos.z), String(Math.round(dmg * 10) / 10), tag);
    if (e.hp <= 0) g.kill(e);
    return true;
  }
  const within = (x, z, r) => enemies.filter((e) => alive(e) && Math.hypot(e.pos.x - x, e.pos.z - z) <= r + e.hurtbox().r * 0.5);

  // Pinned: stopped where it stands, and open (a stunned creature is open). What it
  // was winding up is called off. A guardian is too strong to pin.
  function pin(e, h, time = ABIL.pin.time) {
    if (!alive(e) || e.hp <= 0) return false;
    const at = new THREE.Vector3(e.pos.x, e.barHeight() + 0.25, e.pos.z);
    if (e.guardian) {
      hud.floater(at, 'Too strong to pin', 'block');
      return false;
    }
    e.stun = Math.max(e.stun || 0, time);
    e.interrupt?.();
    e.kb.set(0, 0, 0);
    tally('pinned');
    hud.floater(at, 'Pinned', 'weak');
    fx.burst(v.set(e.pos.x, 0.3, e.pos.z), COOL, 14, { speed: 3, up: 2.5, size: 0.09, life: 0.5 });
    sfx.ability?.('pinHit', e.pos);
    return true;
  }

  // ---- Ground marks: flat, color only (layer 1: no ink outline), in the player's colors ----
  const ringGeo = new THREE.RingGeometry(0.95, 1, 72).rotateX(-Math.PI / 2);
  const thinGeo = new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2);
  const discGeo = new THREE.CircleGeometry(0.95, 48).rotateX(-Math.PI / 2);
  const flat = (geo, color, opacity) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, fog: false, toneMapped: false }));
    m.layers.set(1);
    m.renderOrder = 4;
    return m;
  };
  const drop = (m) => {
    scene.remove(m);
    m.traverse?.((o) => o.material?.dispose());
  };
  // A ring that grows to `r` and fades.
  function ringFx(x, z, r, color = COOL, life = 0.35) {
    const m = flat(thinGeo, color, 0.9);
    m.position.set(x, 0.1, z);
    m.scale.setScalar(0.3);
    scene.add(m);
    rings.push({ m, r, life, t: 0 });
  }
  function updateRings(dt) {
    for (let i = rings.length - 1; i >= 0; i--) {
      const q = rings[i];
      q.t += dt;
      const k = q.t / q.life;
      if (k >= 1) {
        drop(q.m);
        rings.splice(i, 1);
        continue;
      }
      q.m.scale.setScalar(0.3 + (1 - Math.pow(1 - k, 3)) * q.r);
      q.m.material.opacity = 0.9 * (1 - k);
    }
  }

  // A blast at (x, z): everything inside takes the damage, whatever it guards with.
  function blast(x, z, h) {
    const c = ABIL.burst;
    for (const e of within(x, z, c.radius)) {
      const d = Math.hypot(e.pos.x - x, e.pos.z - z) || 1;
      e.kb.x += (((e.pos.x - x) / d) * 5) / e.r / (e.type.kbResist || 1);
      e.kb.z += (((e.pos.z - z) / d) * 5) / e.r / (e.type.kbResist || 1);
      strike(e, c.damage, h, 'crit');
    }
    ringFx(x, z, c.radius, COOL, 0.3);
    fx.burst(v.set(x, 0.8, z), '#eafcff', 18, { speed: 6, up: 3, size: 0.13, life: 0.45 });
    fx.burst(v.set(x, 0.8, z), GOLD, 8, { speed: 4, up: 3, size: 0.09, life: 0.4 });
    g.foliage?.impulse?.(x, z, c.radius);
    state.shake = Math.max(state.shake, 0.2);
    sfx.ability?.('blast', v.set(x, 0, z));
  }

  // The creature an aimed ability means: the one nearest the aim point, or failing
  // that the one closest to the aim's line. Never one the fog of war hides.
  function aimed(h, near) {
    let best = null;
    let score = Infinity;
    for (const e of enemies) {
      if (!alive(e) || e.seen === false) continue;
      const d = Math.hypot(e.pos.x - h.aimPoint.x, e.pos.z - h.aimPoint.z) - e.r;
      let s = d <= near ? d : Infinity;
      if (s === Infinity) {
        const dx = e.pos.x - h.pos.x;
        const dz = e.pos.z - h.pos.z;
        const dist = Math.hypot(dx, dz);
        const off = Math.acos(Math.max(-1, Math.min(1, (dx * h.aimDir.x + dz * h.aimDir.z) / (dist || 1))));
        if (dist < 24 && off < 0.22) s = near + off * dist;
      }
      if (s < score) {
        score = s;
        best = e;
      }
    }
    return best;
  }

  const CAST = {
    // ---- Skills ----
    volley(h) {
      const c = ABIL.volley;
      const out = fan(h, h.aimDir, c.arrows, c.spread, c.power, 'volley');
      fx.burst(out[0].pos, COOL, 10, { speed: 3.5, up: 1.2, size: 0.08, life: 0.35, gravity: 0 });
      sfx.ability?.('shot', h.pos);
      state.shake = Math.max(state.shake, 0.12);
    },
    chain(h) {
      const c = ABIL.chain;
      const dir = h.aimDir.clone();
      const a = own(arrows.fire(muzzle(h, dir), dir, c.power), h, 'chain');
      const speed = Math.hypot(a.vel.x, a.vel.z);
      a.pierce = true; // it has to outlive its hits to leap on
      a.jumps = Math.round(c.jumps);
      a.trail = COOL;
      a.onHit = (e) => {
        let next = null;
        let bd = c.reach;
        if (a.jumps > 0) {
          for (const o of enemies) {
            if (o === e || !alive(o) || a.hit.has(o) || o.seen === false) continue;
            const d = Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z);
            if (d < bd) {
              bd = d;
              next = o;
            }
          }
        }
        if (!next) {
          a.pierce = false; // the last creature keeps the arrow
          return;
        }
        a.jumps--;
        tally('chainJump');
        addSeg(a.pos.x, a.pos.z, e.pos.x, e.pos.z, COOL, 0.16);
        a.pos.set(e.pos.x, ARROW.height, e.pos.z);
        a.at?.copy(a.pos);
        a.vel.set(((next.pos.x - e.pos.x) / bd) * speed, 0, ((next.pos.z - e.pos.z) / bd) * speed);
        a.spent = false;
        a.traveled = 0;
        a.range = bd + 3;
        fx.burst(a.pos, COOL, 8, { speed: 3, up: 1.5, size: 0.08, life: 0.3, gravity: 0 });
        sfx.ricochet?.(a.pos);
      };
      bolts.push(a);
      sfx.ability?.('shot', h.pos);
    },
    burst(h) {
      const c = ABIL.burst;
      const dir = h.aimDir.clone();
      const a = own(arrows.fire(muzzle(h, dir), dir, c.power), h, 'burst');
      a.dmg = 1;
      a.bounces = 0;
      a.trail = GOLD;
      // It bursts on the first thing it meets: a creature, cover, or the end of its reach.
      a.onEnd = () => blast(a.pos.x, a.pos.z, h);
      a.onHit = () => {
        a.ended = true;
        a.onEnd();
      };
      bolts.push(a);
      sfx.ability?.('shot', h.pos);
    },
    pin(h) {
      const c = ABIL.pin;
      const dir = h.aimDir.clone();
      const a = own(arrows.fire(muzzle(h, dir), dir, 0.4), h, 'pin');
      a.vel.set(dir.x * c.speed, 0, dir.z * c.speed);
      a.range = c.range;
      a.dmg = c.damage;
      a.bounces = c.bounces;
      a.trail = COOL;
      a.onHit = (e) => pin(e, h);
      bolts.push(a);
      fx.burst(a.pos, COOL, 6, { speed: 2.5, up: 1, size: 0.07, life: 0.3, gravity: 0 });
      sfx.ability?.('pin', h.pos);
    },
    trap(h) {
      const c = ABIL.trap;
      const [x, z] = spot(h, c.reach);
      const mine = traps.filter((t) => t.by === h);
      if (mine.length >= c.max) endTrap(mine[0]);
      const group = new THREE.Group();
      const ring = flat(thinGeo, COOL, 0.2);
      const jaws = flat(discGeo, COOL, 0.06);
      ring.scale.setScalar(0.9);
      jaws.scale.setScalar(0.5);
      group.add(jaws, ring);
      group.position.set(x, 0.08, z);
      scene.add(group);
      traps.push({ x, z, by: h, t: 0, group, ring, jaws });
      fx.burst(v.set(x, 0.2, z), COOL, 8, { speed: 2, up: 2, size: 0.08, life: 0.4 });
      sfx.ability?.('trap', v.set(x, 0, z));
    },
    gust(h) {
      const c = ABIL.gust;
      for (const e of within(h.pos.x, h.pos.z, c.radius)) {
        const dx = e.pos.x - h.pos.x;
        const dz = e.pos.z - h.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        e.interrupt?.();
        // A heavy creature gives way less, but it does give way: the root of its
        // resistance, not all of it. KB turns metres into the speed that covers them.
        const kb = (c.push * KB) / Math.sqrt(e.type.kbResist || 1);
        e.kb.x += (dx / d) * kb;
        e.kb.z += (dz / d) * kb;
        // Staggered for a moment, so the room it made lasts (a guardian shrugs it off).
        if (!e.guardian && c.stagger > 0) e.stun = Math.max(e.stun || 0, c.stagger);
        e.slamWatch = 0.35; // blown into cover soon after: a wall slam (main.js)
        strike(e, c.damage, h);
      }
      // Thorns in the air are blown out of it.
      for (const t of g.thorns || []) if (Math.hypot(t.pos.x - h.pos.x, t.pos.z - h.pos.z) < c.radius) t.age = 99;
      ringFx(h.pos.x, h.pos.z, c.radius, '#eafcff', 0.4);
      fx.burst(v.set(h.pos.x, 0.3, h.pos.z), '#eafcff', 22, { speed: 9, up: 1.5, size: 0.12, life: 0.4, gravity: 2 });
      g.foliage?.impulse?.(h.pos.x, h.pos.z, c.radius * 1.2);
      state.shake = Math.max(state.shake, 0.22);
      sfx.ability?.('gust', h.pos);
    },
    mark(h) {
      const c = ABIL.mark;
      const e = aimed(h, c.near);
      if (!e) {
        say(h, 'No creature at your aim');
        return false;
      }
      e.markT = c.time;
      if (!marks.some((m) => m.e === e)) {
        const m = flat(thinGeo, GOLD, 0);
        scene.add(m);
        marks.push({ e, m });
      }
      tally('marked');
      hud.floater(new THREE.Vector3(e.pos.x, e.barHeight() + 0.25, e.pos.z), 'Marked', 'perfect');
      fx.burst(v.set(e.pos.x, e.barHeight(), e.pos.z), GOLD, 10, { speed: 2, up: 1.5, size: 0.08, life: 0.5, gravity: 0 });
      sfx.ability?.('buff', e.pos);
    },
    vault(h) {
      const c = ABIL.vault;
      const T = g.tune;
      fan(h, h.aimDir, c.arrows, c.spread, c.power, 'vault');
      // The way the hunter runs, or straight back from the aim when standing.
      const sp = Math.hypot(h.vel.x, h.vel.z);
      const dir = sp > 1.5 ? v.set(h.vel.x / sp, 0, h.vel.z / sp) : v.copy(h.aimDir).negate();
      // It is a roll: the same untouchable frames, a longer reach, and by the roll's own
      // rule it lets a draw go. It does not spend the roll.
      h.rollDir.copy(dir);
      h.rollV1 = T.rollExitSpeed;
      h.rollV0 = Math.max((2 * c.dist) / T.rollTime - h.rollV1, h.rollV1);
      h.rollAge = 0;
      h.rollEase = 0;
      h.slideT = -1;
      h.drawBuffered = false;
      h.drawing = false;
      h.draw = 0;
      h.castT = 0;
      h.yaw = Math.atan2(dir.x, dir.z);
      fx.burst(new THREE.Vector3(h.pos.x, 0.15, h.pos.z), COOL, 12, { speed: 3, up: 1.6, size: 0.1, life: 0.45 });
      g.foliage?.kick?.(h.pos.x, h.pos.z, dir.x, dir.z);
      sfx.roll?.();
      sfx.ability?.('shot', h.pos);
    },
    bark(h, st) {
      const c = ABIL.bark;
      h.shield = Math.max(h.shield || 0, c.amount);
      st.bark = c.time;
      say(h, 'Barkskin', 'heal');
      fx.burst(v.set(h.pos.x, 1, h.pos.z), COOL, 14, { speed: 2.5, up: 2, size: 0.1, life: 0.5, gravity: 0 });
      sfx.ability?.('buff', h.pos);
    },
    quick(h, st) {
      st.quick = ABIL.quick.time;
      say(h, 'Quickdraw', 'crit');
      fx.burst(v.set(h.pos.x, 1.1, h.pos.z), COOL, 12, { speed: 3, up: 2, size: 0.08, life: 0.4, gravity: 0 });
      sfx.ability?.('buff', h.pos);
    },
    // ---- Ultimates ----
    rain(h) {
      const [x, z] = spot(h, ABIL.rain.reach);
      zones.push(makeZone(x, z, h));
      fx.burst(v.set(h.pos.x, 1.6, h.pos.z), GOLD, 10, { speed: 1.5, up: 7, size: 0.08, life: 0.4, gravity: 0 });
      sfx.ability?.('rain', h.pos);
    },
    sky(h) {
      const c = ABIL.sky;
      const dir = h.aimDir.clone();
      const a = own(arrows.fire(muzzle(h, dir), dir, 1), h, 'sky');
      a.vel.set(dir.x * c.speed, 0, dir.z * c.speed);
      a.range = c.range;
      a.dmg = c.damage;
      a.pierce = true;
      a.bounces = 0;
      a.noGuard = true; // through every guard (main.js hitEnemy)
      a.wide = c.wide; // a broad bolt (fx.js hit test)
      a.trail = GOLD;
      a.mesh.scale.setScalar(2.4);
      a.onHit = (e) => (e.slamWatch = 0.35); // thrown into cover: a wall slam
      bolts.push(a);
      fx.burst(a.pos, GOLD, 22, { speed: 5, up: 2, size: 0.12, life: 0.5, gravity: 0 });
      h.vel.addScaledVector(dir, -4); // it kicks
      state.shake = Math.max(state.shake, 0.32);
      sfx.ability?.('ult', h.pos);
    },
    eagle(h, st) {
      st.eagle = ABIL.eagle.time;
      say(h, 'Eagle Eye', 'perfect');
      fx.burst(v.set(h.pos.x, 1.2, h.pos.z), GOLD, 20, { speed: 3, up: 3, size: 0.1, life: 0.6, gravity: 0 });
      sfx.ability?.('ult', h.pos);
    },
    nova(h) {
      const c = ABIL.nova;
      const n = Math.max(3, Math.round(c.arrows));
      const ring = (k) => {
        if (h.downed || state.over) return;
        fan(h, v.set(0, 0, 1).clone(), n, 360 - 360 / n, c.power, 'nova', (k * Math.PI) / n);
        ringFx(h.pos.x, h.pos.z, 2.2, GOLD, 0.3);
        sfx.ability?.('shot', h.pos);
        state.shake = Math.max(state.shake, 0.2);
      };
      ring(0);
      for (let k = 1; k < Math.round(c.rings); k++) later.push({ t: c.gap * k, fn: () => ring(k) });
      sfx.ability?.('ult', h.pos);
    },
  };

  // Where a placed ability lands: the aim point, no farther than `reach`, inside the glade.
  function spot(h, reach) {
    let x = h.aimPoint.x - h.pos.x;
    let z = h.aimPoint.z - h.pos.z;
    const d = Math.hypot(x, z);
    if (d > reach) {
      x *= reach / d;
      z *= reach / d;
    }
    x += h.pos.x;
    z += h.pos.z;
    const far = Math.hypot(x, z);
    const edge = g.playR - 0.5;
    if (far > edge) {
      x *= edge / far;
      z *= edge / far;
    }
    return [x, z];
  }

  // ---- Snare traps ----
  function endTrap(t) {
    drop(t.group);
    traps.splice(traps.indexOf(t), 1);
  }
  function updateTraps(dt) {
    const c = ABIL.trap;
    for (let i = traps.length - 1; i >= 0; i--) {
      const t = traps[i];
      t.t += dt;
      const armed = t.t >= c.arm;
      const fade = Math.min(1, (c.lasts - t.t) / 1.5);
      t.ring.material.opacity = (armed ? 0.75 + Math.sin(t.t * 4) * 0.12 : 0.25) * Math.max(0, fade);
      t.jaws.material.opacity = (armed ? 0.16 : 0.05) * Math.max(0, fade);
      if (t.t >= c.lasts) {
        endTrap(t);
        continue;
      }
      if (!armed) continue;
      const e = enemies.find((o) => alive(o) && o.spawn >= 1 && !o.practice && Math.hypot(o.pos.x - t.x, o.pos.z - t.z) < c.trigger + o.r * 0.3);
      if (!e) continue;
      tally('trapSprung');
      pin(e, t.by, c.time);
      strike(e, c.damage, t.by);
      ringFx(t.x, t.z, 1.6, COOL, 0.3);
      sfx.ability?.('trap', v.set(t.x, 0, t.z));
      endTrap(t);
    }
  }

  // ---- Hunter's Mark: a gold ring under the creature while the mark holds ----
  function updateMarks(dt) {
    for (let i = marks.length - 1; i >= 0; i--) {
      const { e, m } = marks[i];
      e.markT = Math.max(0, (e.markT || 0) - dt);
      if (!alive(e) || e.markT <= 0) {
        e.markT = 0;
        drop(m);
        marks.splice(i, 1);
        continue;
      }
      e.shownUntil = state.time + 0.2; // a marked creature cannot hide in the fog of war
      m.position.set(e.pos.x, 0.06, e.pos.z);
      m.scale.setScalar((e.r + 0.95) * (1 + Math.sin(state.time * 6) * 0.05));
      m.material.opacity = 0.85 * Math.min(1, e.markT / 0.6);
    }
  }

  // ---- Arrow Rain: a ring on the ground, arrows falling into it, damage in ticks ----
  function makeZone(x, z, h) {
    const group = new THREE.Group();
    const ring = flat(ringGeo, GOLD, 0);
    const disc = flat(discGeo, GOLD, 0);
    group.add(disc, ring);
    group.position.set(x, 0.09, z);
    scene.add(group);
    // The arrows lean a little, as if shot from where the hunter stood.
    const dx = x - h.pos.x;
    const dz = z - h.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    return { x, z, r: ABIL.rain.radius, by: h, t: 0, ticks: 0, spawn: 0, pulse: 0, group, ring, disc, lean: [(dx / d) * 0.3, (dz / d) * 0.3] };
  }
  // The falling arrows: one instanced mesh for every rain, hidden while none falls.
  const MAX = 72;
  const FALL = 34; // m/s
  const HIGH = 10; // m
  let streaks = null;
  const live = [];
  const dummy = new THREE.Object3D();
  function streakMesh() {
    if (streaks) return streaks;
    const geo = new THREE.BoxGeometry(0.07, 1.25, 0.07).translate(0, 0.625, 0);
    streaks = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#fff6dc', fog: false, toneMapped: false }), MAX);
    streaks.layers.set(1);
    streaks.frustumCulled = false;
    streaks.setMatrixAt(0, NOTHING);
    streaks.count = 1;
    streaks.visible = false;
    scene.add(streaks);
    return streaks;
  }
  function dropArrow(zn) {
    if (live.length >= MAX) return;
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * zn.r * 0.96;
    const dir = new THREE.Vector3(zn.lean[0], -1, zn.lean[1]).normalize();
    // `s` is how far the tip still has to fall along `dir` to land on (x, z).
    live.push({ x: zn.x + Math.cos(a) * r, z: zn.z + Math.sin(a) * r, dir, s: HIGH / -dir.y, stuck: 0, q: new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().negate()) });
  }
  function updateStreaks(dt) {
    const mesh = streakMesh();
    if (!live.length && !mesh.visible) return;
    for (let i = live.length - 1; i >= 0; i--) {
      const s = live[i];
      if (s.stuck > 0) {
        s.stuck += dt;
        if (s.stuck > 0.55) live.splice(i, 1);
        continue;
      }
      s.s -= FALL * dt;
      if (s.s <= 0) {
        s.s = 0;
        s.stuck = 1e-6;
        fx.burst(v.set(s.x, 0.08, s.z), GOLD, 2, { speed: 1.6, up: 1.4, size: 0.06, life: 0.3 });
      }
    }
    mesh.count = live.length;
    mesh.visible = live.length > 0;
    live.forEach((s, i) => {
      // A stuck arrow stands in the ground, then sinks and thins away.
      const k = s.stuck > 0 ? Math.max(0, 1 - s.stuck / 0.55) : 1;
      const sink = 0.25 + 0.6 * (1 - k);
      dummy.position.set(s.x - s.dir.x * (s.s - sink), -s.dir.y * (s.s - sink), s.z - s.dir.z * (s.s - sink));
      dummy.quaternion.copy(s.q);
      dummy.scale.set(k, 1, k);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }
  function updateZones(dt) {
    const c = ABIL.rain;
    const lead = HIGH / FALL; // an arrow is in the air this long, so it starts early
    for (let i = zones.length - 1; i >= 0; i--) {
      const zn = zones[i];
      zn.t += dt;
      const end = c.delay + c.time;
      if (zn.t >= Math.max(0, c.delay - lead) && zn.t < end - lead) {
        zn.spawn += dt * c.arrows;
        while (zn.spawn >= 1) {
          zn.spawn -= 1;
          dropArrow(zn);
        }
      }
      const total = Math.max(1, Math.round(c.time / c.tick));
      while (zn.ticks < total && zn.t >= c.delay + zn.ticks * c.tick) {
        zn.ticks++;
        zn.pulse = 1;
        let hit = false;
        for (const e of within(zn.x, zn.z, zn.r)) {
          tally('rainHit');
          hit = strike(e, c.damage, zn.by) || hit;
        }
        sfx.ability?.('rainFall', v.set(zn.x, 0, zn.z));
        g.foliage?.impulse?.(zn.x, zn.z, zn.r * 0.8);
        if (hit) state.shake = Math.max(state.shake, 0.08);
      }
      // The ring closes in while the arrows are on their way, then holds and pulses.
      zn.pulse = Math.max(0, zn.pulse - dt * 5);
      const k = Math.min(1, zn.t / Math.max(0.01, c.delay));
      const out = zn.t > end ? Math.max(0, 1 - (zn.t - end) / 0.3) : 1;
      zn.group.scale.setScalar(zn.r * (1.25 - 0.25 * (1 - Math.pow(1 - k, 3))));
      zn.ring.material.opacity = (0.5 + 0.4 * k + zn.pulse * 0.1) * out;
      zn.disc.material.opacity = (0.05 + 0.05 * k + zn.pulse * 0.07) * out;
      if (zn.t > end + 0.3) {
        drop(zn.group);
        zones.splice(i, 1);
      }
    }
  }

  // ---- Light streaks behind ability bolts: one instanced mesh, additive, so a fading
  // segment is only a darker color. Each step a bolt leaves the piece it just flew. ----
  const SEGS = 240;
  const segs = [];
  let streakFx = null;
  const segColor = new THREE.Color();
  function addSeg(x0, z0, x1, z1, color, width, life = 0.28) {
    if (segs.length >= SEGS) segs.shift();
    segs.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, len: Math.hypot(x1 - x0, z1 - z0) + 0.05, yaw: Math.atan2(x1 - x0, z1 - z0), color, width, life, t: 0 });
  }
  function segMesh() {
    if (streakFx) return streakFx;
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    streakFx = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }), SEGS);
    streakFx.layers.set(1);
    streakFx.frustumCulled = false;
    streakFx.renderOrder = 5;
    streakFx.setMatrixAt(0, NOTHING);
    streakFx.setColorAt(0, segColor.set('#000000')); // the color attribute exists from the start: one shader, not two
    streakFx.count = 1;
    streakFx.visible = false;
    scene.add(streakFx);
    return streakFx;
  }
  function updateSegs(dt) {
    if (!segs.length && !streakFx.visible) return;
    for (let i = segs.length - 1; i >= 0; i--) if ((segs[i].t += dt) >= segs[i].life) segs.splice(i, 1);
    streakFx.count = segs.length;
    streakFx.visible = segs.length > 0;
    segs.forEach((q, i) => {
      const k = 1 - q.t / q.life;
      dummy.position.set(q.x, ARROW.height, q.z);
      dummy.rotation.set(0, q.yaw, 0);
      dummy.scale.set(q.width * (0.35 + 0.65 * k), 1, q.len);
      dummy.updateMatrix();
      streakFx.setMatrixAt(i, dummy.matrix);
      streakFx.setColorAt(i, segColor.set(q.color).multiplyScalar(k * k * 0.9));
    });
    streakFx.instanceMatrix.needsUpdate = true;
    if (streakFx.instanceColor) streakFx.instanceColor.needsUpdate = true;
  }

  // ---- Ability arrows in flight: their trail, and what happens when one stops ----
  function updateBolts() {
    for (let i = bolts.length - 1; i >= 0; i--) {
      const a = bolts[i];
      const idx = arrows.list.indexOf(a);
      if (a.stuck || a.spent || a.dead || idx < 0) {
        bolts.splice(i, 1);
        if (a.onEnd && !a.ended) {
          a.ended = true;
          a.onEnd();
          if (idx >= 0) arrows.remove(idx);
        }
        continue;
      }
      if (!a.trail) continue;
      // The piece it flew this step (a leap or a bank starts a new piece).
      const far = a.at ? Math.hypot(a.pos.x - a.at.x, a.pos.z - a.at.z) : 99;
      if (far < 3) addSeg(a.at.x, a.at.z, a.pos.x, a.pos.z, a.trail, a.wide ? 0.55 : 0.16, a.wide ? 0.5 : 0.34);
      (a.at ||= new THREE.Vector3()).copy(a.pos);
      if (Math.random() < 0.5) fx.burst(a.pos, a.trail, 1, { speed: 0.5, up: 0.4, size: a.wide ? 0.14 : 0.08, life: 0.35, gravity: 0, spread: 0.3 });
    }
  }

  // ---- Timed effects on a hunter, and the ring at their feet that shows one is on ----
  function updateBuffs(dt, h, st) {
    if (st.bark > 0) {
      st.bark -= dt;
      // The bark falls away when its time is up, or when it has soaked all it can.
      if (st.bark <= 0) h.shield = 0;
      else if (!(h.shield > 0)) st.bark = 0;
    }
    st.quick = Math.max(0, st.quick - dt);
    st.eagle = Math.max(0, st.eagle - dt);
    if (h.downed) st.quick = st.eagle = 0;
    // main.js reads these two: how fast the bow draws, and whether a full draw is perfect.
    h.drawRate = Math.max(st.quick > 0 ? ABIL.quick.rate : 1, st.eagle > 0 ? ABIL.eagle.rate : 1);
    h.eagleT = st.eagle;
    if (st.quick > 0) h.nockT = 0; // no pause between arrows
    const left = Math.max(st.bark, st.quick, st.eagle);
    if (left > 0 && !st.aura) {
      st.aura = flat(thinGeo, COOL, 0);
      scene.add(st.aura);
    }
    if (!st.aura) return;
    st.aura.visible = left > 0;
    if (!st.aura.visible) return;
    st.aura.material.color.set(st.eagle > 0 ? GOLD : COOL);
    st.aura.position.set(h.pos.x, 0.07, h.pos.z);
    st.aura.scale.setScalar(0.95 + Math.sin(state.time * 9) * 0.05);
    st.aura.material.opacity = 0.8 * Math.min(1, left / 0.5);
    if (Math.random() < dt * 14) fx.burst(v.set(h.pos.x, 0.3, h.pos.z), st.eagle > 0 ? GOLD : COOL, 1, { speed: 0.8, up: 2.2, size: 0.06, life: 0.5, gravity: 0 });
  }

  // ---- Pips: three diamonds over the hunter's health bar ----
  const pipGeo = new THREE.PlaneGeometry(1, 1).rotateZ(Math.PI / 4);
  const pipMat = (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false });
  const white = new THREE.Color('#ffffff');
  function makePips(h) {
    const group = new THREE.Group();
    const list = SLOT_KEYS.map((_, i) => {
      const color = new THREE.Color(i === 2 ? GOLD : COOL);
      const back = new THREE.Mesh(pipGeo, pipMat(BACK));
      const fill = new THREE.Mesh(pipGeo, pipMat(color));
      for (const m of [back, fill]) {
        m.renderOrder = 21;
        m.layers.set(1);
        group.add(m);
      }
      return { back, fill, color };
    });
    h.bar.group.add(group);
    return { group, list };
  }
  function updatePips(dt, h, st) {
    const size = ABIL.pips;
    if (!st.pips) {
      if (!(size > 0) || !h.bar) return;
      st.pips = makePips(h);
    }
    const p = st.pips;
    p.group.visible = size > 0 && !g.locked();
    if (!p.group.visible) return;
    const s = 0.17 * size;
    const gap = 0.34 * size;
    // Over the health bar, so they never sit on the model.
    p.group.position.y = h.bar.h / 2 + 0.05 + s * 0.71;
    p.list.forEach((pip, i) => {
      const cd = ABIL[kit[i]].cd;
      const ready = st.cd[i] <= 0;
      const frac = ready ? 1 : 1 - st.cd[i] / Math.max(0.01, cd);
      st.flash[i] = Math.max(0, st.flash[i] - dt * 3.5);
      st.deny[i] = Math.max(0, st.deny[i] - dt * 5);
      const x = (i - 1) * gap + Math.sin(st.deny[i] * 18) * 0.035 * st.deny[i];
      pip.back.position.set(x, 0, 0);
      pip.fill.position.set(x, 0, 0.002);
      pip.back.scale.setScalar(s * 1.34);
      // Cooling: a small dim diamond that grows. Ready: full, bright, with a pop.
      pip.fill.scale.setScalar(s * (ready ? 1 + st.flash[i] * 0.45 : 0.3 + 0.5 * frac));
      pip.fill.material.opacity = ready ? 1 : 0.5;
      pip.fill.material.color.copy(pip.color).lerp(white, ready ? st.flash[i] : 0);
      pip.back.material.opacity = 0.85;
    });
  }

  function update(dt) {
    // Leaving for another place (a journey between worlds): what lies on this ground stays behind.
    if (g.locked() && !state.over && (traps.length || zones.length)) clearWorld();
    for (const h of hunters) {
      const st = stateOf(h);
      h.castT = Math.max(0, (h.castT || 0) - dt);
      for (let i = 0; i < 3; i++) {
        const was = st.cd[i];
        st.cd[i] = Math.max(0, was - dt);
        if (was > 0 && st.cd[i] <= 0) {
          st.flash[i] = 1;
          if (!state.over) sfx.ability?.('ready');
        }
        if (st.buf[i] > 0) {
          if (st.cd[i] <= 0 && canCast(h)) cast(i, h);
          else st.buf[i] = Math.max(0, st.buf[i] - dt);
        }
      }
      updateBuffs(dt, h, st);
      updatePips(dt, h, st);
    }
    for (let i = later.length - 1; i >= 0; i--) {
      later[i].t -= dt;
      if (later[i].t <= 0) later.splice(i, 1)[0].fn();
    }
    updateBolts();
    updateTraps(dt);
    updateMarks(dt);
    updateZones(dt);
    updateStreaks(dt);
    updateSegs(dt);
    updateRings(dt);
  }

  // Everything an ability left in the world: rains, traps, marks, rings, streaks.
  function clearWorld() {
    for (const zn of zones) drop(zn.group);
    for (const t of traps) drop(t.group);
    for (const m of marks) drop(m.m);
    for (const q of rings) drop(q.m);
    zones.length = traps.length = marks.length = rings.length = bolts.length = later.length = live.length = segs.length = 0;
    if (streaks) streaks.visible = false;
  }

  // A new run: every cooldown ready, nothing left on the ground or in the air.
  function reset() {
    for (const h of hunters) {
      const st = stateOf(h);
      st.cd.fill(0);
      st.buf.fill(0);
      st.flash.fill(0);
      st.deny.fill(0);
      st.bark = st.quick = st.eagle = 0;
      if (st.aura) st.aura.visible = false;
      h.castT = 0;
      h.drawRate = 1;
      h.eagleT = 0;
    }
    clearWorld();
  }

  // Put an ability on a slot (0 Q, 1 E, 2 R). A skill that already sits on the other
  // skill slot swaps places with it. Mid-fight the new ability starts on its cooldown,
  // so swapping is never a way around one.
  function equip(i, id) {
    const a = BY_ID[id];
    if (!a || a.slot !== slotKind(i) || kit[i] === id) return false;
    const fighting = state.phase === 'fight' && !state.over && !g.locked();
    const other = i < 2 ? 1 - i : -1;
    if (other >= 0 && kit[other] === id) {
      // A swap of two equipped skills: their cooldowns travel with them.
      kit[other] = kit[i];
      for (const h of hunters) {
        const st = stateOf(h);
        [st.cd[i], st.cd[other]] = [st.cd[other], st.cd[i]];
      }
    } else for (const h of hunters) stateOf(h).cd[i] = fighting ? ABIL[id].cd : 0;
    kit[i] = id;
    store.set(SAVE, JSON.stringify(kit));
    for (const fn of listeners) fn(kit);
    return true;
  }

  // Smooth first cast (src/prewarm.js): the opening's hidden frame shows every hidden
  // thing once, so each shader an ability needs is built there and not on the first
  // cast of a run. So one of each kind of effect exists from the start, hidden: the
  // falling arrows, the light streaks, a flat ground mark, and the first hunter's pips.
  // A NEW KIND OF EFFECT MATERIAL (another blending, a texture, instancing) NEEDS ITS
  // HIDDEN ONE HERE; `npm run abilities` fails when a cast builds a shader.
  streakMesh();
  segMesh();
  const warmMark = flat(thinGeo, COOL, 0);
  warmMark.visible = false;
  scene.add(warmMark);
  for (const h of hunters) {
    if (!h.bar) continue;
    const st = stateOf(h);
    st.pips = makePips(h);
    st.pips.group.visible = false;
    for (const pip of st.pips.list) for (const m of [pip.back, pip.fill]) m.scale.setScalar(0);
  }

  // Devices: one press name per slot, for the hunter that device drives.
  SLOT_KEYS.forEach((_, i) => input.on(`ability${i + 1}`, (slot) => press(i, g.hunterOf(slot))));

  // ---- The three icons at the bottom of the screen (desktop; touch has its buttons) ----
  const bar = typeof document !== 'undefined' ? document.createElement('div') : null;
  const slots = [];
  if (bar) {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = new URL('./abilities.css', import.meta.url).href;
    document.head.appendChild(css);
    bar.className = 'abil-bar abil-keys';
    bar.innerHTML = `${SLOT_KEYS.map((k, i) => `<div class="abil-slot${i === 2 ? ' ult' : ''}" data-i="${i}"><span class="ic"></span><i class="cd"></i><b class="t"></b><kbd>${k}</kbd></div>`).join('')}<button class="abil-book" aria-label="Choose abilities"><kbd>K</kbd></button>`;
    (document.getElementById('hud') || document.body).appendChild(bar);
    for (const el of bar.querySelectorAll('.abil-slot')) slots.push({ el, ic: el.querySelector('.ic'), t: el.querySelector('.t'), cd: -1, text: '', ready: null, id: '' });
    bar.querySelector('.abil-book').addEventListener('click', () => input.press('skills'));
  }
  function updateBar(dt) {
    if (!bar) return;
    const show = ABIL.bar && !g.locked() && hunters.length > 0;
    if (show !== bar.shown) {
      bar.shown = show;
      bar.classList.toggle('show', show);
    }
    if (!show) return;
    const st = stateOf(hunters[0]);
    slots.forEach((s, i) => {
      if (s.id !== kit[i]) {
        s.id = kit[i];
        s.ic.innerHTML = def(i).icon;
        s.el.title = def(i).name;
      }
      const cd = st.cd[i];
      const frac = Math.round((cd / Math.max(0.01, ABIL[kit[i]].cd)) * 200) / 200;
      if (frac !== s.cd) {
        s.cd = frac;
        s.el.style.setProperty('--cd', frac);
      }
      const text = cd > 0 ? String(cd < 3 ? Math.ceil(cd * 10) / 10 : Math.ceil(cd)) : '';
      if (text !== s.text) s.t.textContent = s.text = text;
      const ready = cd <= 0;
      if (ready !== s.ready) {
        if (ready && s.ready === false) {
          s.el.classList.remove('pop');
          void s.el.offsetWidth;
          s.el.classList.add('pop');
        }
        s.ready = ready;
        s.el.classList.toggle('wait', !ready);
      }
      s.el.classList.toggle('deny', st.deny[i] > 0.05);
    });
  }

  // The pause menu's control list: the three keys and the book, after the slide.
  const binds = typeof document !== 'undefined' ? document.querySelector('#pause .binds') : null;
  if (binds) {
    const row = binds.insertRow(Math.min(binds.rows.length, 5));
    row.className = 'abil-keys';
    row.innerHTML = `<td>Abilities</td><td>${SLOT_KEYS.map((k) => `<kbd>${k}</kbd>`).join('')}</td>`;
    const row2 = binds.insertRow(Math.min(binds.rows.length, 6));
    row2.innerHTML = '<td>Choose your abilities</td><td><kbd>K</kbd></td>';
  }

  return {
    ABIL,
    POOL,
    kit,
    press,
    equip,
    reset,
    zones,
    traps,
    update(dt) {
      update(dt);
      updateBar(dt);
    },
    def,
    onChange: (fn) => listeners.push(fn),
    // The keyboard: true when the key is an ability's (main.js passes every key).
    key: (k, h) => (KEY_SLOT[k] === undefined ? false : (press(KEY_SLOT[k], h), true)),
    // 0 to 1, how far a slot's cooldown has run (1 is ready), for buttons that show it.
    ready: (i, h = hunters[0]) => (h ? 1 - stateOf(h).cd[i] / Math.max(0.01, ABIL[kit[i]].cd) : 1),
    cooldown: (i, h = hunters[0]) => (h ? stateOf(h).cd[i] : 0),
    // A perfect arrow landed: every running cooldown of that hunter is a little shorter.
    onPerfect(h) {
      if (!h || !(ABIL.perfectRefund > 0)) return;
      const st = stateOf(h);
      for (let i = 0; i < 3; i++) if (st.cd[i] > 0) st.cd[i] = Math.max(0.001, st.cd[i] - ABIL.perfectRefund);
    },
    gui(gui) {
      const f = gui.addFolder('Abilities');
      f.add(ABIL, 'buffer', 0, 0.5, 0.01).name('press buffer (s)');
      f.add(ABIL, 'perfectRefund', 0, 5, 0.1).name('perfect hit refund (s)');
      f.add(ABIL, 'pips', 0, 2, 0.05).name('pip size (0 hides)');
      f.add(ABIL, 'bar').name('icons at the bottom');
      f.add({ ready: () => hunters.forEach((h) => stateOf(h).cd.fill(0)) }, 'ready').name('Make all ready');
      // One folder per ability, every number it has.
      const RANGE = { cd: [1, 120, 0.5], arrows: [1, 36, 1], spread: [0, 90, 1], power: [0.1, 1, 0.05], jumps: [0, 8, 1], reach: [2, 26, 0.5], radius: [1, 8, 0.1], damage: [0, 20, 0.25], time: [0.2, 12, 0.1], range: [6, 26, 0.5], speed: [20, 80, 1], bounces: [0, 3, 1], arm: [0, 2, 0.05], lasts: [2, 60, 1], trigger: [0.5, 3, 0.1], max: [1, 5, 1], push: [0, 8, 0.25], stagger: [0, 3, 0.05], bonus: [1, 3, 0.05], near: [1, 10, 0.5], dist: [2, 12, 0.5], amount: [5, 100, 5], rate: [1, 4, 0.1], delay: [0, 1.5, 0.05], tick: [0.1, 1, 0.05], wide: [0, 1.5, 0.05], rings: [1, 4, 1], gap: [0.05, 1, 0.01] };
      for (const a of POOL) {
        const sub = f.addFolder(`${a.name} (${a.slot === 'ult' ? 'R' : 'Q or E'})`);
        for (const k of Object.keys(ABIL[a.id])) sub.add(ABIL[a.id], k, ...(RANGE[k] || [0, 100, 0.1]));
        sub.close();
      }
      return f.close();
    },
  };
}
