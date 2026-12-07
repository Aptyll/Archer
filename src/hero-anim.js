// Motion for the party heroes (src/hero-parts.js builds them, src/party.js decides
// what they do). Nothing here is recorded: every frame a pose is put together from
// layers, the way a game with authored clips would blend them.
//
//   1. Getting about: a walk that becomes a run, timed by the ground covered so feet
//      do not slide; hips, shoulders and arms counter each other; the body leans into
//      speed, into speeding up and into a turn; it can backpedal and sidestep.
//   2. Standing: breathing, a shift of weight, a look around, blinking; a ready
//      stance when there is something to fight.
//   3. Actions: short clips keyed by hand (CLIPS), one set per class: a wind-up, the
//      blow, the follow-through. Each has a moment (`hit`) when the blow lands or the
//      spell leaves, and the game's effect happens at that moment, not before.
//   4. Being hurt, falling, lying down, being picked up.
//   5. Loose ends on springs (a hat tip, braids, a hem) that lag and settle.
//
// A pose is plain angles per bone: no bone is turned at rest. Angles in radians, the
// hero faces +z and +x is its left. Arm or leg rx < 0 swings it forward, spine rx > 0
// leans forward, left arm rz > 0 lifts it sideways (right arm: rz < 0), ry > 0 turns
// toward the hero's left.

import * as THREE from 'three';

export const HERO_ANIM = {
  cadence: 1, // steps per metre, scaled
  bob: 1, // how much the body rises and falls with each step
  lean: 1, // lean into speed, speeding up and turning
  swing: 1, // arm and leg swing
  spring: 1, // how far hat tips, braids and hems lag
  turn: 16, // how fast the body turns to its heading (1/s)
};

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sstep = (x, a, b) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// A channel is a list of keys [time 0..1, value, ease]. Ease shapes the way INTO a
// key: 'i' speeds up into it (a blow), 'o' slows into it (a wind-up), 'l' is a
// straight line, nothing is a smooth step.
function sample(keys, u) {
  if (u <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const b = keys[i];
    if (u <= b[0]) {
      const a = keys[i - 1];
      let t = (u - a[0]) / (b[0] - a[0]);
      const e = b[2];
      t = e === 'i' ? t * t : e === 'o' ? 1 - (1 - t) * (1 - t) : e === 'l' ? t : t * t * (3 - 2 * t);
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return keys[keys.length - 1][1];
}
// Rest, a value held from u0 to u1, rest again.
const hold = (v, u0 = 0.2, u1 = 0.8) => [[0, 0], [u0, v, 'o'], [u1, v], [1, 0]];

// ---------------------------------------------------------------------------
// Clips. dur in seconds; hit is the moment that matters, as a share of dur; calm
// says how much the clip quiets the walk's own swing in the arms it uses; trail
// is the stretch during which a weapon leaves a ribbon; gather draws sparkles
// into the staff before a spell leaves.
// pelvis.q is squash and stretch: above 0 is taller and thinner.
// ---------------------------------------------------------------------------
const CLIPS = {
  // Shieldbearer: the mace comes up behind the head and down in front.
  smash: {
    dur: 0.62, hit: 0.42, calm: 1, trail: [0.3, 0.52],
    ch: {
      'armR.rx': [[0, 0], [0.3, -2.5, 'o'], [0.42, -1.15, 'i'], [0.6, -0.9], [1, 0]],
      'handR.rx': [[0, 0], [0.3, 1.5, 'o'], [0.42, 3.0, 'i'], [0.6, 2.8], [0.78, 1.0], [1, 0]],
      'armR.rz': [[0, 0], [0.3, -0.25], [0.42, 0.2], [1, 0]],
      'spine.rx': [[0, 0], [0.3, -0.2, 'o'], [0.42, 0.38, 'i'], [0.62, 0.28], [1, 0]],
      'spine.ry': [[0, 0], [0.3, -0.3, 'o'], [0.42, 0.25, 'i'], [1, 0]],
      'pelvis.y': [[0, 0], [0.3, 0.04, 'o'], [0.42, -0.07, 'i'], [0.6, -0.04], [1, 0]],
      'pelvis.z': [[0, 0], [0.3, -0.04], [0.42, 0.12, 'i'], [0.7, 0.08], [1, 0]],
      'pelvis.q': [[0, 0], [0.3, 0.07, 'o'], [0.42, -0.1, 'i'], [0.55, 0.03], [1, 0]],
      'head.rx': [[0, 0], [0.3, -0.15], [0.42, 0.1], [1, 0]],
      'armL.rx': [[0, 0], [0.3, -0.3], [0.42, 0.25], [1, 0]],
      'legR.rx': [[0, 0], [0.3, 0.2], [0.42, -0.45, 'i'], [0.7, -0.3], [1, 0]],
      'legL.rx': [[0, 0], [0.42, 0.3, 'i'], [0.7, 0.2], [1, 0]],
    },
  },
  // Thornknight: a flat cut from the right across the front...
  slashA: {
    dur: 0.52, hit: 0.42, calm: 1, trail: [0.3, 0.58],
    ch: {
      'handR.rz': [[0, 0], [0.3, 1.3, 'o'], [0.62, 1.3], [1, 0]],
      'handR.ry': [[0, 0], [0.3, -0.6, 'o'], [0.42, 1.6, 'i'], [0.55, 2.2, 'o'], [0.7, 2.0], [1, 0]],
      'armR.rz': [[0, 0], [0.3, -0.7, 'o'], [0.42, 0.1, 'i'], [1, 0]],
      'armR.rx': [[0, 0], [0.3, 0.2], [0.42, -1.0, 'i'], [0.6, -0.9], [1, 0]],
      'spine.ry': [[0, 0], [0.3, -0.6, 'o'], [0.42, 0.45, 'i'], [0.58, 0.6, 'o'], [1, 0]],
      'pelvis.ry': [[0, 0], [0.3, -0.2], [0.42, 0.2], [1, 0]],
      'spine.rx': [[0, 0], [0.42, 0.2, 'i'], [1, 0]],
      'pelvis.z': [[0, 0], [0.3, -0.03], [0.42, 0.1, 'i'], [0.7, 0.07], [1, 0]],
      'pelvis.y': [[0, 0], [0.42, -0.05, 'i'], [1, 0]],
      'pelvis.q': [[0, 0], [0.3, 0.05, 'o'], [0.42, -0.07, 'i'], [0.56, 0.02], [1, 0]],
      'armL.rx': [[0, 0], [0.3, -0.4], [0.42, 0.1], [1, 0]],
      'head.ry': [[0, 0], [0.3, 0.4], [0.42, -0.3], [1, 0]],
      'legR.rx': [[0, 0], [0.42, -0.35, 'i'], [0.7, -0.25], [1, 0]],
      'legL.rx': [[0, 0], [0.42, 0.25, 'i'], [0.7, 0.15], [1, 0]],
    },
  },
  // ...and the backhand that brings the blade home.
  slashB: {
    dur: 0.52, hit: 0.42, calm: 1, trail: [0.3, 0.58],
    ch: {
      'handR.rz': [[0, 0], [0.3, 1.3, 'o'], [0.62, 1.3], [1, 0]],
      'handR.ry': [[0, 0], [0.3, 2.3, 'o'], [0.42, 0.4, 'i'], [0.55, -0.3, 'o'], [0.7, -0.2], [1, 0]],
      'armR.rx': [[0, 0], [0.3, -1.1, 'o'], [0.42, -0.8], [0.6, -0.5], [1, 0]],
      'armR.rz': [[0, 0], [0.3, 0.45, 'o'], [0.42, -0.5, 'i'], [0.58, -0.7, 'o'], [1, 0]],
      'spine.ry': [[0, 0], [0.3, 0.5, 'o'], [0.42, -0.4, 'i'], [0.58, -0.55, 'o'], [1, 0]],
      'pelvis.ry': [[0, 0], [0.3, 0.2], [0.42, -0.2], [1, 0]],
      'spine.rx': [[0, 0], [0.42, 0.18, 'i'], [1, 0]],
      'pelvis.z': [[0, 0], [0.3, -0.03], [0.42, 0.1, 'i'], [0.7, 0.07], [1, 0]],
      'pelvis.y': [[0, 0], [0.42, -0.05, 'i'], [1, 0]],
      'pelvis.q': [[0, 0], [0.3, 0.05, 'o'], [0.42, -0.07, 'i'], [0.56, 0.02], [1, 0]],
      'armL.rx': [[0, 0], [0.3, 0.2], [0.42, -0.4], [1, 0]],
      'head.ry': [[0, 0], [0.3, -0.35], [0.42, 0.3], [1, 0]],
      'legL.rx': [[0, 0], [0.42, -0.35, 'i'], [0.7, -0.25], [1, 0]],
      'legR.rx': [[0, 0], [0.42, 0.25, 'i'], [0.7, 0.15], [1, 0]],
    },
  },
  // Stonefist: a straight right. The fist swells as it lands. jabL is its mirror.
  jabR: {
    dur: 0.44, hit: 0.4, calm: 1,
    ch: {
      'armR.rx': [[0, 0], [0.28, 0.45, 'o'], [0.4, -1.3, 'i'], [0.55, -1.15], [1, 0]],
      'armR.rz': [[0, 0], [0.28, -0.2], [0.4, 0.45, 'i'], [1, 0]],
      'armR.z': [[0, 0], [0.28, -0.03], [0.4, 0.1, 'i'], [0.6, 0.06], [1, 0]],
      'handR.s': [[0, 0], [0.3, 0], [0.4, 0.4, 'i'], [0.6, 0.12], [1, 0]],
      'spine.ry': [[0, 0], [0.28, -0.4, 'o'], [0.4, 0.55, 'i'], [0.6, 0.4], [1, 0]],
      'pelvis.ry': [[0, 0], [0.28, -0.15], [0.4, 0.2], [1, 0]],
      'spine.rx': [[0, 0], [0.4, 0.22, 'i'], [1, 0]],
      'pelvis.z': [[0, 0], [0.28, -0.04], [0.4, 0.12, 'i'], [0.7, 0.08], [1, 0]],
      'pelvis.y': [[0, 0], [0.4, -0.05, 'i'], [1, 0]],
      'pelvis.q': [[0, 0], [0.28, 0.05, 'o'], [0.4, -0.08, 'i'], [0.55, 0.02], [1, 0]],
      'armL.rx': [[0, 0], [0.3, -0.9], [0.7, -0.8], [1, 0]],
      'armL.rz': [[0, 0], [0.3, -0.3], [0.7, -0.3], [1, 0]],
      'head.ry': [[0, 0], [0.28, 0.3], [0.4, -0.35], [1, 0]],
      'legR.rx': [[0, 0], [0.4, -0.4, 'i'], [0.7, -0.25], [1, 0]],
      'legL.rx': [[0, 0], [0.4, 0.25, 'i'], [0.7, 0.15], [1, 0]],
    },
  },
  // Taunt: the weapon beaten twice on the shield, chin up.
  bash: {
    dur: 0.7, hit: 0.32, marks: [0.57], calm: 1,
    ch: {
      'armL.rx': hold(-0.9), 'armL.rz': hold(-0.35),
      'armR.rx': [[0, 0], [0.2, -1.0, 'o'], [0.32, -1.25, 'i'], [0.45, -0.9], [0.57, -1.25, 'i'], [0.7, -0.9], [1, 0]],
      'armR.rz': hold(0.5), 'handR.rz': hold(-0.9),
      'spine.rx': hold(0.15), 'head.rx': hold(-0.28),
      'pelvis.y': [[0, 0], [0.2, -0.05, 'o'], [0.32, -0.03], [0.45, -0.06], [0.57, -0.03], [0.8, -0.05], [1, 0]],
      'pelvis.q': [[0, 0], [0.32, -0.05, 'i'], [0.45, 0.02], [0.57, -0.05, 'i'], [0.7, 0.02], [1, 0]],
      'legL.rz': hold(0.2), 'legR.rz': hold(-0.2),
    },
  },
  // Stonefist's taunt: the fists knocked together.
  pound: {
    dur: 0.7, hit: 0.32, marks: [0.57], calm: 1,
    ch: {
      'armL.rx': hold(-1.05), 'armR.rx': hold(-1.05),
      'armL.rz': [[0, 0], [0.2, 0.2, 'o'], [0.32, -0.62, 'i'], [0.45, -0.1], [0.57, -0.62, 'i'], [0.7, -0.3], [1, 0]],
      'armR.rz': [[0, 0], [0.2, -0.2, 'o'], [0.32, 0.62, 'i'], [0.45, 0.1], [0.57, 0.62, 'i'], [0.7, 0.3], [1, 0]],
      'spine.rx': hold(0.12), 'head.rx': hold(-0.28),
      'pelvis.y': hold(-0.05),
      'pelvis.q': [[0, 0], [0.32, -0.06, 'i'], [0.45, 0.02], [0.57, -0.06, 'i'], [0.7, 0.02], [1, 0]],
      'legL.rz': hold(0.2), 'legR.rz': hold(-0.2),
    },
  },
  // A breath in, then a shout that shakes the head.
  roar: {
    dur: 0.9, hit: 0.34, calm: 1, shake: [0.34, 0.75],
    ch: {
      'spine.rx': [[0, 0], [0.3, -0.3, 'o'], [0.4, 0.28, 'i'], [0.75, 0.22], [1, 0]],
      'head.rx': [[0, 0], [0.3, -0.35, 'o'], [0.4, -0.05, 'i'], [0.75, -0.1], [1, 0]],
      'armL.rz': [[0, 0], [0.3, 0.9, 'o'], [0.4, 0.5], [0.75, 0.55], [1, 0]],
      'armR.rz': [[0, 0], [0.3, -0.9, 'o'], [0.4, -0.5], [0.75, -0.55], [1, 0]],
      'armL.rx': [[0, 0], [0.3, 0.4, 'o'], [0.4, -0.2], [0.75, -0.15], [1, 0]],
      'armR.rx': [[0, 0], [0.3, 0.4, 'o'], [0.4, -0.2], [0.75, -0.15], [1, 0]],
      'pelvis.q': [[0, 0], [0.3, 0.1, 'o'], [0.4, -0.08, 'i'], [0.75, -0.04], [1, 0]],
      'pelvis.y': [[0, 0], [0.3, 0.03], [0.4, -0.06, 'i'], [0.75, -0.05], [1, 0]],
      'legL.rz': hold(0.22, 0.4, 0.75), 'legR.rz': hold(-0.22, 0.4, 0.75),
    },
  },
  // Hedge Druid: the staff drawn back, then thrust at whoever needs it.
  staffCast: {
    dur: 0.6, hit: 0.45, calm: 1, gather: true,
    ch: {
      'armR.rx': [[0, 0], [0.3, -0.5, 'o'], [0.45, -0.95, 'i'], [0.62, -0.85], [1, 0]],
      'armR.y': [[0, 0], [0.3, 0.06, 'o'], [0.6, 0.02], [1, 0]],
      'handR.rx': [[0, 0], [0.3, 0.15, 'o'], [0.45, 1.4, 'i'], [0.62, 1.25], [1, 0]],
      'spine.rx': [[0, 0], [0.3, -0.15, 'o'], [0.45, 0.16, 'i'], [0.65, 0.1], [1, 0]],
      'spine.ry': [[0, 0], [0.3, -0.25, 'o'], [0.45, 0.25, 'i'], [1, 0]],
      'pelvis.q': [[0, 0], [0.3, 0.08, 'o'], [0.45, -0.07, 'i'], [0.6, 0.02], [1, 0]],
      'pelvis.y': [[0, 0], [0.3, 0.04, 'o'], [0.45, -0.03, 'i'], [1, 0]],
      'pelvis.z': [[0, 0], [0.3, -0.03, 'o'], [0.45, 0.07, 'i'], [0.7, 0.04], [1, 0]],
      'armL.rx': [[0, 0], [0.3, 0.3, 'o'], [0.45, -0.9, 'i'], [0.7, -0.6], [1, 0]],
      'armL.rz': [[0, 0], [0.3, 0.5, 'o'], [0.45, 0.2], [1, 0]],
      'head.rx': [[0, 0], [0.3, -0.18], [0.45, -0.08], [1, 0]],
      'orb.s': [[0, 0], [0.3, 0.45, 'o'], [0.45, 0.6], [0.6, 0.15], [1, 0]],
    },
  },
  // A quick poke of the staff for a small bolt.
  staffJab: {
    dur: 0.4, hit: 0.4, calm: 0.8,
    ch: {
      'armR.rx': [[0, 0], [0.25, -0.2, 'o'], [0.4, -0.95, 'i'], [0.6, -0.8], [1, 0]],
      'handR.rx': [[0, 0], [0.25, -0.2, 'o'], [0.4, 1.6, 'i'], [0.6, 1.4], [1, 0]],
      'spine.rx': [[0, 0], [0.4, 0.15, 'i'], [1, 0]],
      'spine.ry': [[0, 0], [0.25, -0.25, 'o'], [0.4, 0.3, 'i'], [1, 0]],
      'pelvis.q': [[0, 0], [0.25, 0.04, 'o'], [0.4, -0.05, 'i'], [0.6, 0.01], [1, 0]],
      'orb.s': [[0, 0], [0.4, 0.4], [1, 0]],
    },
  },
  // Songweaver: the lyre held high and played, swaying, while the staff taps.
  strum: {
    dur: 0.75, hit: 0.4, calm: 1, gather: true,
    ch: {
      'armL.rx': [[0, 0], [0.25, -1.5, 'o'], [0.75, -1.4], [1, 0]],
      'armL.rz': hold(-0.25, 0.25, 0.75),
      'handL.rz': [[0, 0], [0.3, 0.3], [0.4, -0.3], [0.5, 0.25], [0.6, -0.2], [0.7, 0.1], [1, 0]],
      'spine.rz': [[0, 0], [0.25, 0.12], [0.5, -0.12], [0.75, 0.08], [1, 0]],
      'pelvis.y': [[0, 0], [0.25, 0.05, 'o'], [0.4, 0.08], [0.6, 0, 'i'], [1, 0]],
      'pelvis.q': [[0, 0], [0.25, 0.07, 'o'], [0.4, 0.05], [0.62, -0.06, 'i'], [0.8, 0.01], [1, 0]],
      'head.rx': hold(-0.25, 0.25, 0.75),
      'head.rz': [[0, 0], [0.3, 0.15], [0.55, -0.15], [1, 0]],
      'armR.rx': [[0, 0], [0.25, -0.3, 'o'], [0.4, 0, 'i'], [1, 0]],
      'orb.s': [[0, 0], [0.4, 0.5], [1, 0]],
    },
  },
  // Herbalist: the potion lobbed overhand from the free hand, then a new one.
  lob: {
    dur: 0.58, hit: 0.42, calm: 1,
    ch: {
      'armL.rx': [[0, 0], [0.28, 0.7, 'o'], [0.42, -1.9, 'i'], [0.6, -2.1], [1, 0]],
      'armL.rz': [[0, 0], [0.28, 0.3], [0.42, 0.15], [1, 0]],
      'spine.ry': [[0, 0], [0.28, 0.4, 'o'], [0.42, -0.4, 'i'], [0.6, -0.3], [1, 0]],
      'spine.rx': [[0, 0], [0.28, -0.12, 'o'], [0.42, 0.25, 'i'], [1, 0]],
      'pelvis.q': [[0, 0], [0.28, -0.05, 'o'], [0.42, 0.08, 'i'], [0.6, 0], [1, 0]],
      'pelvis.y': [[0, 0], [0.42, 0.05, 'i'], [0.6, 0], [1, 0]],
      'propL.s': [[0, 0], [0.4, 0], [0.44, -1, 'l'], [0.8, -1], [0.92, 0.25, 'o'], [1, 0]],
      'head.rx': [[0, 0], [0.28, -0.1], [0.42, 0.1], [1, 0]],
      'armR.rx': [[0, 0], [0.42, 0.25], [1, 0]],
    },
  },
  // The druid's ring: the staff lifted in both hands and planted.
  plant: {
    dur: 0.9, hit: 0.45, calm: 1, gather: true,
    ch: {
      'armR.rx': [[0, 0], [0.3, -0.6, 'o'], [0.45, -0.15, 'i'], [0.8, -0.1], [1, 0]],
      'armR.y': [[0, 0], [0.3, 0.1, 'o'], [0.45, -0.04, 'i'], [0.8, -0.03], [1, 0]],
      'handR.rx': [[0, 0], [0.3, 0.6, 'o'], [0.45, 0.15, 'i'], [0.8, 0.1], [1, 0]],
      'armL.rx': [[0, 0], [0.3, -1.6, 'o'], [0.45, -1.3], [0.8, -1.3], [1, 0]],
      'armL.rz': hold(-0.6, 0.3, 0.8),
      'pelvis.y': [[0, 0], [0.3, 0.06, 'o'], [0.45, -0.09, 'i'], [0.8, -0.07], [1, 0]],
      'pelvis.q': [[0, 0], [0.3, 0.1, 'o'], [0.45, -0.12, 'i'], [0.6, -0.05], [1, 0]],
      'spine.rx': [[0, 0], [0.3, -0.12, 'o'], [0.45, 0.1, 'i'], [0.8, 0.08], [1, 0]],
      'head.rx': [[0, 0], [0.3, -0.25, 'o'], [0.45, -0.1], [0.8, -0.18], [1, 0]],
      'orb.s': [[0, 0], [0.3, 0.3], [0.45, 0.7, 'i'], [0.8, 0.4], [1, 0]],
    },
  },
  // Back on their feet: a hop, a stretch, a landing.
  getup: {
    dur: 0.75, hit: 0.75, calm: 1,
    ch: {
      'pelvis.y': [[0, 0], [0.4, 0.3, 'o'], [0.72, 0, 'i'], [0.82, -0.05], [1, 0]],
      'pelvis.q': [[0, 0], [0.3, 0.14, 'o'], [0.7, 0.06], [0.8, -0.15, 'i'], [0.92, 0.03], [1, 0]],
      'armL.rz': [[0, 0], [0.4, 2.1, 'o'], [0.75, 1.6], [1, 0]],
      'armR.rz': [[0, 0], [0.4, -1.9, 'o'], [0.75, -1.4], [1, 0]],
      'head.rx': [[0, 0], [0.4, -0.25], [0.8, 0.1], [1, 0]],
      'legL.rx': [[0, 0], [0.4, -0.3], [0.75, 0], [1, 0]],
      'legR.rx': [[0, 0], [0.4, 0.25], [0.75, 0], [1, 0]],
    },
  },
  // Emotes.
  wave: {
    dur: 1.1, hit: 1, calm: 1,
    ch: {
      'armR.rz': [[0, 0], [0.18, -2.5, 'o'], [0.3, -2.15], [0.42, -2.7], [0.54, -2.15], [0.66, -2.7], [0.8, -2.4], [1, 0]],
      'handR.rz': [[0, 0], [0.18, -0.6, 'o'], [0.3, 0.2], [0.42, -0.7], [0.54, 0.2], [0.66, -0.7], [0.8, -0.3], [1, 0]],
      'spine.rz': hold(0.08, 0.18, 0.8), 'head.rz': hold(-0.12, 0.18, 0.8),
      'pelvis.q': [[0, 0], [0.18, 0.05, 'o'], [0.8, 0.03], [1, 0]],
    },
  },
  cheer: {
    dur: 1.1, hit: 1, calm: 1,
    ch: {
      'armL.rz': hold(2.3, 0.15, 0.82), 'armR.rz': hold(-2.3, 0.15, 0.82),
      'pelvis.y': [[0, 0], [0.12, -0.05], [0.3, 0.24, 'o'], [0.46, 0, 'i'], [0.52, -0.05], [0.68, 0.2, 'o'], [0.84, 0, 'i'], [0.9, -0.04], [1, 0]],
      'pelvis.q': [[0, 0], [0.12, -0.1], [0.3, 0.12, 'o'], [0.46, 0.04], [0.52, -0.12, 'i'], [0.68, 0.1, 'o'], [0.84, 0.03], [0.9, -0.1, 'i'], [1, 0]],
      'head.rx': hold(-0.25, 0.15, 0.82),
      'legL.rx': [[0, 0], [0.3, -0.3], [0.46, 0], [0.68, 0.25], [0.84, 0], [1, 0]],
      'legR.rx': [[0, 0], [0.3, 0.25], [0.46, 0], [0.68, -0.3], [0.84, 0], [1, 0]],
    },
  },
  bow: {
    dur: 1.1, hit: 1, calm: 1,
    ch: {
      'spine.rx': [[0, 0], [0.35, 0.6, 'o'], [0.65, 0.6], [1, 0]],
      'head.rx': [[0, 0], [0.35, 0.15, 'o'], [0.65, 0.15], [1, 0]],
      'pelvis.z': hold(-0.06, 0.35, 0.65),
      'armL.rx': hold(0.5, 0.35, 0.65), 'armL.rz': hold(0.4, 0.35, 0.65),
      'armR.rx': hold(-0.5, 0.35, 0.65),
      'pelvis.q': [[0, 0], [0.35, -0.04, 'o'], [0.65, -0.04], [0.8, 0.03], [1, 0]],
    },
  },
  point: {
    dur: 1.0, hit: 1, calm: 1,
    ch: {
      'armL.rx': [[0, 0], [0.2, -1.55, 'o'], [0.3, -1.4], [0.75, -1.4], [1, 0]],
      'armL.rz': hold(-0.2, 0.2, 0.75),
      'spine.ry': hold(-0.25, 0.2, 0.75), 'spine.rx': hold(0.12, 0.2, 0.75),
      'pelvis.z': [[0, 0], [0.2, 0.06, 'o'], [0.75, 0.04], [1, 0]],
    },
  },
  shrug: {
    dur: 0.9, hit: 1, calm: 1,
    ch: {
      'armL.rz': hold(0.75, 0.3, 0.65), 'armR.rz': hold(-0.75, 0.3, 0.65),
      'armL.y': hold(0.07, 0.3, 0.65), 'armR.y': hold(0.07, 0.3, 0.65),
      'armL.rx': hold(-0.3, 0.3, 0.65), 'armR.rx': hold(-0.3, 0.3, 0.65),
      'head.rz': hold(0.22, 0.3, 0.65), 'head.rx': hold(-0.1, 0.3, 0.65),
      'pelvis.q': [[0, 0], [0.3, 0.05, 'o'], [0.65, 0.04], [0.8, -0.03], [1, 0]],
    },
  },
  flex: {
    dur: 1.2, hit: 1, calm: 1,
    ch: {
      'armL.rz': [[0, 0], [0.2, 1.5, 'o'], [0.4, 1.7], [0.55, 1.5], [0.7, 1.7], [0.82, 1.5], [1, 0]],
      'armR.rz': [[0, 0], [0.2, -1.5, 'o'], [0.4, -1.7], [0.55, -1.5], [0.7, -1.7], [0.82, -1.5], [1, 0]],
      'spine.rx': hold(-0.12, 0.2, 0.82), 'head.rx': hold(-0.15, 0.2, 0.82),
      'pelvis.q': [[0, 0], [0.2, 0.04], [0.4, 0.09], [0.55, 0.04], [0.7, 0.09], [0.82, 0.04], [1, 0]],
      'pelvis.y': hold(-0.04, 0.2, 0.82),
      'legL.rz': hold(0.2, 0.2, 0.82), 'legR.rz': hold(-0.2, 0.2, 0.82),
    },
  },
  // A dance is a loop, so it is written as a function of time instead of keys.
  dance: {
    dur: 2.2, hit: 1, calm: 1,
    fn(P, u, t) {
      const w = sstep(u, 0, 0.1) * (1 - sstep(u, 0.88, 1));
      const b = t * 9;
      P.pelvis.x += Math.sin(b) * 0.07 * w;
      P.pelvis.y += Math.abs(Math.sin(b)) * 0.09 * w;
      P.pelvis.rz += Math.sin(b) * 0.14 * w;
      P.pelvis.ry += Math.sin(b * 0.5) * 0.55 * w;
      P.spine.rz -= Math.sin(b) * 0.2 * w;
      P.head.rz += Math.sin(b) * 0.16 * w;
      P.armL.rz += (1.5 + Math.sin(b) * 0.7) * w;
      P.armR.rz -= (1.5 - Math.sin(b) * 0.7) * w;
      P.legL.rx -= Math.max(0, Math.sin(b)) * 0.5 * w;
      P.legR.rx -= Math.max(0, -Math.sin(b)) * 0.5 * w;
      P.pelvis.q += Math.cos(b * 2) * 0.04 * w;
    },
  },
};

// The same clip for the other side of the body.
function mirror(def) {
  const ch = {};
  for (const [key, keys] of Object.entries(def.ch)) {
    let [bone, prop] = key.split('.');
    bone = bone.endsWith('L') ? bone.slice(0, -1) + 'R' : bone.endsWith('R') ? bone.slice(0, -1) + 'L' : bone;
    const flip = prop === 'ry' || prop === 'rz' || prop === 'x';
    ch[`${bone}.${prop}`] = flip ? keys.map(([u, v, e]) => [u, -v, e]) : keys;
  }
  return { ...def, ch };
}
CLIPS.jabL = mirror(CLIPS.jabR);
for (const def of Object.values(CLIPS)) {
  def.list = Object.entries(def.ch || {}).map(([key, keys]) => {
    const [bone, prop] = key.split('.');
    return { bone, prop, keys };
  });
}

// What each class does with its body. swingL and swingR: how freely each arm swings
// in a walk (a shield or a staff swings less). hitTip: which anchor a blow lands at.
const KITS = {
  shieldbearer: { swingL: 0.25, swingR: 0.55, attack: ['smash'], taunt: 'bash', trail: '#fff3c4', ready: 'shield' },
  thornknight: { swingL: 0.25, swingR: 0.55, attack: ['slashA', 'slashB'], taunt: 'bash', trail: '#dcf5c0', ready: 'shield' },
  stonefist: { swingL: 0.8, swingR: 0.8, attack: ['jabR', 'jabL'], taunt: 'pound', ready: 'fists' },
  druid: { swingL: 0.6, swingR: 0.07, cast: 'staffCast', bolt: 'staffJab', ring: 'plant', staff: true, float: true },
  songweaver: { swingL: 0.3, swingR: 0.07, cast: 'strum', bolt: 'staffJab', staff: true },
  herbalist: { swingL: 0.5, swingR: 0.07, cast: 'lob', bolt: 'staffJab', staff: true },
};
export const HERO_CLIPS = Object.keys(CLIPS);

const PROPS = ['x', 'y', 'z', 'rx', 'ry', 'rz', 's', 'sy', 'q'];

// A loose end on a spring: two angles that chase where the body's motion throws them.
function spring(stiff, drag, gain, hang) {
  return { x: 0, z: 0, vx: 0, vz: 0, stiff, drag, gain, hang };
}
function stepSpring(s, ax, az, dt) {
  // hang +1: it hangs down (a braid, a hem). -1: it stands up (a hat tip).
  const tx = s.hang * az * s.gain;
  const tz = -s.hang * ax * s.gain;
  const n = Math.max(1, Math.ceil(dt / 0.012));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    s.vx += (-(s.x - tx) * s.stiff - s.vx * s.drag) * h;
    s.vz += (-(s.z - tz) * s.stiff - s.vz * s.drag) * h;
    s.x = clamp(s.x + s.vx * h, -0.7, 0.7);
    s.z = clamp(s.z + s.vz * h, -0.7, 0.7);
  }
}

// createHeroAnim(hero, { fx, dust }) drives one hero from heroLook().
//   fx    the pools from src/hero-fx.js, or null for none
//   dust  (position) => void, called when a running foot lands
// Each frame: update(dt, { vx, vz, yaw, down, combat, channel, look }).
// play(name, { hit, mark, from }) starts an action: 'attack', 'taunt', 'roar', 'cast',
// 'bolt', 'ring', 'hit', an emote, or any clip by name. `hit` is called at the clip's
// moment even when the clip itself cannot be shown, so the game never loses a blow to
// an animation.
export function createHeroAnim(hero, { fx = null, dust = null } = {}) {
  const { rig } = hero;
  const kit = KITS[rig.id] || KITS.shieldbearer;
  const bones = rig.bones;
  const rest = {};
  const P = {};
  for (const name of Object.keys(bones)) {
    rest[name] = bones[name].position.clone();
    P[name] = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 0, sy: 0, q: 0 };
  }
  const hipY = rest.pelvis.y;
  const seed = Math.random() * 100;
  const springs = {
    skirt: spring(rig.robe ? 70 : 110, rig.robe ? 9 : 12, rig.robe ? 0.014 : 0.008, 1),
    tip: rig.has.tip ? spring(120, 9, 0.022, -1) : null,
    braidL: rig.has.braids ? spring(55, 6, 0.03, 1) : null,
    braidR: rig.has.braids ? spring(55, 6, 0.03, 1) : null,
  };
  const glowBase = rig.glow ? rig.glow.color.clone() : null;
  const castAt = new THREE.Vector3();
  const tipAt = new THREE.Vector3();
  const baseAt = new THREE.Vector3();
  const footAt = new THREE.Vector3();

  let t = seed;
  let phase = 0;
  let yawV = null;
  let yawRate = 0;
  let pvx = 0;
  let pvz = 0;
  let accX = 0;
  let accZ = 0;
  let moveK = 0;
  let speedS = 0;
  let combatK = 0;
  let channelK = 0;
  let lie = 0;
  let fallT = 9;
  let wasDown = false;
  let clip = null;
  let combo = 0;
  const timers = [];
  let flinchT = 9;
  let flinchX = 0;
  let flinchZ = -1;
  let blinkT = 1 + Math.random() * 3;
  let gaze = 0;
  let gazeTo = 0;
  let gazeT = 2;
  let lookS = 0;
  let prevC = 0;
  let gatherT = 0;
  let trail = null;
  let twitchT = 2;

  function start(name, opts) {
    const def = CLIPS[name];
    if (!def) {
      opts.hit?.();
      return;
    }
    // A clip that has not reached its moment is not cut off for a new one: the new
    // one's moment still comes, on its own clock, without its motion.
    if (clip && !clip.fired && clip.def !== CLIPS.getup) {
      if (opts.hit) timers.push({ t: def.dur * def.hit, fn: opts.hit });
      return;
    }
    clip = { def, t: 0, opts, fired: false, marks: def.marks ? def.marks.slice() : [] };
  }

  const anim = {
    hero,
    get busy() {
      return !!clip;
    },
    get clip() {
      return clip ? Object.keys(CLIPS).find((k) => CLIPS[k] === clip.def) : null;
    },
    play(name, opts = {}) {
      if (name === 'hit') {
        flinchT = 0;
        const from = opts.from;
        if (from && yawV !== null) {
          // Where the blow came from, in the hero's own frame.
          const dx = from.x - hero.g.position.x;
          const dz = from.z - hero.g.position.z;
          const d = Math.hypot(dx, dz) || 1;
          const c = Math.cos(yawV);
          const s = Math.sin(yawV);
          flinchZ = (dx * s + dz * c) / d;
          flinchX = (dx * c - dz * s) / d;
        } else {
          flinchZ = 1;
          flinchX = 0;
        }
        for (const sp of Object.values(springs)) if (sp) sp.vx += 6;
        return;
      }
      const pick = name === 'attack' ? kit.attack?.[combo++ % kit.attack.length] : name === 'taunt' ? kit.taunt : name === 'cast' ? kit.cast : name === 'bolt' ? kit.bolt : name === 'ring' ? kit.ring || kit.cast : name;
      start(pick, opts);
    },
    // Put the hero somewhere new without a lurch (a new run, a teleport).
    reset() {
      yawV = null;
      pvx = pvz = accX = accZ = 0;
      clip = null;
      timers.length = 0;
      lie = 0;
      wasDown = false;
    },
    dispose() {
      fx?.dropTrail(trail);
      trail = null;
    },

    update(dt, st) {
      if (dt <= 0) return;
      t += dt;
      const A = HERO_ANIM;
      const sp = Math.hypot(st.vx, st.vz);

      // ---- Heading: the body turns toward where the game points it. ----
      if (yawV === null) yawV = st.yaw;
      const turn = wrap(st.yaw - yawV) * (1 - Math.exp(-A.turn * dt));
      yawV += turn;
      yawRate = damp(yawRate, turn / dt, 10, dt);
      hero.g.rotation.y = yawV;
      const cy = Math.cos(yawV);
      const sy = Math.sin(yawV);
      const lz = st.vx * sy + st.vz * cy; // forward speed
      const lx = st.vx * cy - st.vz * sy; // speed to the hero's left
      const awx = clamp((st.vx - pvx) / dt, -60, 60);
      const awz = clamp((st.vz - pvz) / dt, -60, 60);
      pvx = st.vx;
      pvz = st.vz;
      accZ = damp(accZ, awx * sy + awz * cy, 9, dt);
      accX = damp(accX, awx * cy - awz * sy, 9, dt);

      for (const name in P) {
        const p = P[name];
        for (const k of PROPS) p[k] = 0;
      }

      // ---- Falling and lying down. ----
      const down = !!st.down;
      if (down && !wasDown) {
        fallT = 0;
        clip = null;
        timers.length = 0;
        for (const s of Object.values(springs)) if (s) s.vx -= 8;
      }
      if (!down && wasDown) start('getup', {});
      wasDown = down;
      if (down) {
        fallT += dt;
        const u = Math.min(1, fallT / 0.4);
        lie = Math.max(lie, u * u);
      } else lie = Math.max(0, lie - dt / 0.28);
      const up = 1 - lie;

      // ---- Timers and the clip in play. ----
      for (let i = timers.length - 1; i >= 0; i--) {
        if ((timers[i].t -= dt) <= 0) timers.splice(i, 1)[0].fn();
      }
      let calm = 0;
      let u = 0;
      if (clip) {
        clip.t += dt;
        u = clip.t / clip.def.dur;
        if (!clip.fired && u >= clip.def.hit) {
          clip.fired = true;
          clip.opts.hit?.();
        }
        while (clip.marks.length && u >= clip.marks[0]) {
          clip.marks.shift();
          clip.opts.mark?.();
        }
        if (u >= 1) clip = null;
        else calm = (clip.def.calm || 0) * sstep(u, 0, 0.12) * (1 - sstep(u, 0.8, 1));
      }

      // ---- Getting about. ----
      speedS = damp(speedS, sp, 12, dt);
      moveK = damp(moveK, sstep(sp, 0.25, 1.2), 14, dt);
      const fz = clamp(lz / Math.max(sp, 0.4), -1, 1);
      const sideK = clamp(lx / Math.max(sp, 0.4), -1, 1);
      const k = Math.min(1.15, speedS / 4.8); // 0 standing, 1 a full run
      const stride = 0.6 + 0.2 * speedS;
      phase += (fz < -0.35 ? -1 : 1) * (sp / stride) * TAU * dt * A.cadence;
      const s = Math.sin(phase);
      const c = Math.cos(phase);
      const mv = moveK * up;
      const amp = mv * (0.34 + 0.42 * Math.min(1, k)) * A.swing;
      const fwd = Math.abs(fz) > 0.2 ? Math.sign(fz) * Math.max(0.35, Math.abs(fz)) : fz;
      const liftL = Math.max(0, c);
      const liftR = Math.max(0, -c);
      const lift = mv * (0.035 + 0.04 * k);
      if (rig.robe) {
        // Under a robe only the feet show: they patter out from under the hem.
        const reach = mv * (0.09 + 0.07 * k);
        P.footL.z += reach * s * fwd;
        P.footR.z -= reach * s * fwd;
        P.footL.x += reach * 0.7 * s * sideK;
        P.footR.x -= reach * 0.7 * s * sideK;
        P.footL.y += lift * liftL;
        P.footR.y += lift * liftR;
        P.footL.rx += 0.35 * mv * s;
        P.footR.rx -= 0.35 * mv * s;
      } else {
        P.legL.rx -= amp * s * fwd;
        P.legR.rx += amp * s * fwd;
        P.legL.rz += amp * 0.55 * s * sideK;
        P.legR.rz -= amp * 0.55 * s * sideK;
        P.legL.y += lift * liftL;
        P.legR.y += lift * liftR;
        // The foot stays flatter than the leg, and points its toe as it pushes off.
        P.footL.rx += amp * 0.7 * s * fwd + mv * 0.45 * liftL * (s < 0 ? 1 : 0.2);
        P.footR.rx += -amp * 0.7 * s * fwd + mv * 0.45 * liftR * (s > 0 ? 1 : 0.2);
      }
      // Two bobs a stride: lowest as a foot lands, highest as the legs pass.
      P.pelvis.y += mv * (0.03 + 0.035 * k) * Math.cos(phase * 2) * A.bob - mv * 0.02 * k;
      P.pelvis.q += mv * 0.035 * k * Math.cos(phase * 2 + 0.6) * A.bob;
      P.pelvis.x += mv * 0.018 * s;
      P.pelvis.ry -= 0.2 * amp * s * fwd;
      P.pelvis.rz += 0.07 * amp * s;
      P.spine.ry += 0.34 * amp * s * fwd;
      P.head.ry -= 0.1 * amp * s * fwd;
      const armAmp = mv * (0.45 + 0.5 * Math.min(1, k)) * A.swing * (1 - calm);
      P.armL.rx += armAmp * kit.swingL * s * fwd;
      P.armR.rx -= armAmp * kit.swingR * s * fwd;
      P.armL.rz += 0.1 * mv * k * kit.swingL;
      P.armR.rz -= 0.1 * mv * k * kit.swingR;
      // The play camera looks down from above: a deep lean would hide the face under
      // the hat, so the body leans a little and the head stays up.
      const lean = mv * (0.04 + 0.1 * k) * A.lean;
      P.spine.rx += lean * fz;
      P.pelvis.rx += lean * 0.35 * fz;
      P.head.rx -= lean * 1.1 * fz;
      P.spine.rz -= lean * 0.7 * sideK;
      // Speeding up, slowing down, turning.
      const push = clamp(accZ * 0.011, -0.22, 0.22) * A.lean * up;
      const side = clamp(accX * 0.011 + yawRate * 0.012 * k, -0.22, 0.22) * A.lean * up;
      P.spine.rx += push;
      P.head.rx -= push * 0.5;
      P.spine.rz -= side;
      P.head.rz += side * 0.4;
      if (kit.staff) {
        // The staff comes off the ground and rides along.
        P.armR.rx -= 0.4 * mv * (1 - calm);
        P.handR.rx += (0.12 + 0.04 * Math.sin(phase * 2)) * mv * (1 - calm);
      }
      // A running foot lands: a puff of dust.
      if (dust && mv > 0.6 && speedS > 2.6 && prevC * c < 0) {
        bones[c < 0 ? (fwd >= 0 ? 'footL' : 'footR') : fwd >= 0 ? 'footR' : 'footL'].getWorldPosition(footAt);
        dust(footAt);
      }
      prevC = c;

      // ---- Standing. ----
      const still = (1 - moveK) * up;
      const breath = Math.sin(t * 1.9);
      P.spine.sy += 0.014 * breath * up;
      P.armL.rz += 0.025 * breath * still;
      P.armR.rz -= 0.025 * breath * still;
      P.pelvis.x += 0.012 * Math.sin(t * 0.63) * still;
      P.pelvis.rz += 0.02 * Math.sin(t * 0.63) * still;
      P.spine.rz -= 0.02 * Math.sin(t * 0.63) * still;
      P.head.rx += 0.02 * Math.sin(t * 0.9 + 1) * still;
      if (kit.float) P.propL.y += 0.022 * Math.sin(t * 2.4);
      P.orb.s += 0.05 * Math.sin(t * 3.1);

      // ---- Ready to fight. ----
      combatK = damp(combatK, st.combat ? 1 : 0, 6, dt);
      const rdy = combatK * up * (1 - calm);
      if (kit.ready === 'shield') {
        P.pelvis.y -= 0.035 * rdy;
        P.spine.rx += 0.07 * rdy;
        P.armL.rx -= 0.45 * rdy;
        P.armL.rz -= 0.15 * rdy;
        P.armR.rx -= 0.25 * rdy;
        P.armR.rz -= 0.2 * rdy;
        P.handR.rx -= 0.25 * rdy;
        P.legL.rz += 0.1 * rdy * (1 - moveK);
        P.legR.rz -= 0.1 * rdy * (1 - moveK);
      } else if (kit.ready === 'fists') {
        P.pelvis.y += (-0.03 + 0.014 * Math.sin(t * 9)) * rdy;
        P.spine.rx += 0.08 * rdy;
        P.armL.rx -= 0.8 * rdy;
        P.armL.rz -= 0.3 * rdy;
        P.armR.rx -= 0.8 * rdy;
        P.armR.rz += 0.3 * rdy;
      } else {
        P.armR.rx -= 0.15 * rdy;
        P.handR.rx += 0.15 * rdy;
      }

      // ---- Kneeling over a fallen friend. ----
      channelK = damp(channelK, st.channel ? 1 : 0, 7, dt);
      if (channelK > 0.01) {
        const w = channelK * up * (1 - calm);
        const bob = Math.sin(t * 5) * 0.02;
        P.pelvis.y += (-0.1 + bob) * w;
        P.pelvis.q -= 0.06 * w;
        P.spine.rx += 0.38 * w;
        P.head.rx += 0.25 * w;
        P.armL.rx -= (1.0 + bob * 3) * w;
        P.armL.rz -= 0.2 * w;
        P.armR.rx -= 0.75 * w;
        P.handR.rx += 0.7 * w;
        P.orb.s += (0.4 + 0.3 * Math.sin(t * 8)) * w;
      }

      // ---- The clip. ----
      let flare = 0;
      if (clip) {
        const def = clip.def;
        for (const chn of def.list) P[chn.bone][chn.prop] += sample(chn.keys, u) * up;
        def.fn?.(P, u, clip.t);
        if (def.shake && u > def.shake[0] && u < def.shake[1]) {
          P.head.rz += Math.sin(clip.t * 70) * 0.05;
          P.head.y += Math.sin(clip.t * 90) * 0.008;
        }
        flare = P.orb.s;
      }

      // ---- A blow taken: thrown back from it, eyes shut. ----
      let shut = down;
      if (flinchT < 0.34) {
        flinchT += dt;
        const fu = flinchT / 0.34;
        const e = sstep(fu, 0, 0.18) * (1 - fu) * (1 - fu) * up;
        P.spine.rx -= flinchZ * 0.42 * e;
        P.spine.rz += flinchX * 0.42 * e;
        P.head.rx -= flinchZ * 0.3 * e;
        P.pelvis.q -= 0.14 * e;
        P.pelvis.z -= flinchZ * 0.06 * e;
        P.armL.rz += 0.6 * e;
        P.armR.rz -= 0.6 * e;
        if (fu < 0.6) shut = true;
      }

      // ---- Lying down: everything above fades into it. ----
      if (lie > 0) {
        const land = clamp((fallT - 0.4) / 0.3, 0, 1); // the bounce after landing
        const hop = fallT < 0.4 ? Math.sin((fallT / 0.4) * Math.PI) * 0.14 : Math.sin(land * Math.PI) * 0.05 * (1 - land);
        P.pelvis.rx -= lie * 1.5 - (fallT > 0.4 ? Math.sin(land * Math.PI) * 0.1 : 0);
        P.pelvis.y += (rig.robe ? -0.02 : -0.07) * lie + hop * (down ? 1 : 0);
        P.pelvis.z -= 0.18 * lie;
        P.pelvis.q -= Math.sin(land * Math.PI) * 0.1 * (down ? 1 : 0);
        P.armL.rz += 1.25 * lie;
        P.armR.rz -= 1.15 * lie;
        P.armL.rx -= 0.25 * lie;
        P.armR.rx -= 0.1 * lie;
        P.head.rx -= 0.22 * lie;
        P.head.rz += 0.18 * lie;
        // Now and then a leg kicks: down, not gone.
        twitchT -= dt;
        if (twitchT < -0.5) twitchT = 2 + Math.random() * 3;
        const tw = twitchT < 0 ? Math.sin(-twitchT * TAU * 4) * 0.22 * Math.sin((-twitchT / 0.5) * Math.PI) : 0;
        if (rig.robe) {
          P.footL.y += 0.05 * lie + tw * 0.1 * lie;
          P.footL.rx -= 0.5 * lie;
          P.footR.rx -= 0.3 * lie;
        } else {
          P.legL.rx -= (0.4 + tw) * lie;
          P.legR.rx -= 0.15 * lie;
          P.legL.rz += 0.28 * lie;
          P.legR.rz -= 0.2 * lie;
        }
        P.spine.sy += 0.02 * Math.sin(t * 1.4) * lie;
      }

      // ---- Where the head looks. ----
      let want = 0;
      if (st.look && !down) {
        want = clamp(wrap(Math.atan2(st.look.x - hero.g.position.x, st.look.z - hero.g.position.z) - yawV), -1.0, 1.0);
      } else if (still > 0.5) {
        if ((gazeT -= dt) <= 0) {
          gazeT = 1.5 + Math.random() * 3;
          gazeTo = Math.random() < 0.35 ? 0 : (Math.random() - 0.5) * 1.1;
        }
        gaze = damp(gaze, gazeTo, 4, dt);
        want = gaze;
      }
      lookS = damp(lookS, want * up, 9, dt);
      P.head.ry += lookS * 0.75;
      P.spine.ry += lookS * 0.15;

      // ---- Blinking. ----
      blinkT -= dt;
      if (blinkT < -0.1) blinkT = 1.5 + Math.random() * 3.5;
      if (blinkT < 0 || shut) P.eyes.sy -= 0.88;

      // ---- Loose ends. ----
      const bobAcc = mv * k * Math.cos(phase * 2) * 6; // the step's own up and down
      const sx = accX + yawRate * 1.5;
      const sz = accZ + lz * 1.2; // moving forward alone already trails them back
      const dts = Math.min(dt, 0.05);
      const sk = springs.skirt;
      stepSpring(sk, sx, sz, dts);
      const give = A.spring * up;
      P.skirt.rx += sk.x * give + (rig.robe ? 0.05 : 0.03) * mv * Math.sin(phase * 2 + 1) * give;
      P.skirt.rz += sk.z * give;
      if (rig.robe) {
        const sway = 0.03 * mv * Math.cos(phase * 2);
        P.skirt.s += sway;
      }
      if (springs.tip) {
        stepSpring(springs.tip, sx, sz + bobAcc, dts);
        P.tip.rx += springs.tip.x * A.spring;
        P.tip.rz += springs.tip.z * A.spring;
      }
      if (springs.braidL) {
        stepSpring(springs.braidL, sx, sz + bobAcc, dts);
        stepSpring(springs.braidR, sx, sz - bobAcc, dts);
        P.braidL.rx += springs.braidL.x * A.spring;
        P.braidL.rz += springs.braidL.z * A.spring + 0.25 * lie;
        P.braidR.rx += springs.braidR.x * A.spring;
        P.braidR.rz += springs.braidR.z * A.spring - 0.25 * lie;
      }

      // A staff stays upright when the arm that holds it is lifted out sideways.
      if (kit.staff) P.handR.rz -= P.armR.rz * 0.85;

      // ---- Write the pose to the bones. ----
      for (const name in P) {
        const p = P[name];
        const b = bones[name];
        const r = rest[name];
        b.position.set(r.x + p.x, r.y + p.y, r.z + p.z);
        b.rotation.set(p.rx, p.ry, p.rz);
        const sc = Math.max(0.001, 1 + p.s);
        b.scale.set(sc, sc * (1 + p.sy), sc);
      }
      const q = clamp(P.pelvis.q, -0.3, 0.3);
      const wide = 1 / Math.sqrt(1 + q);
      bones.pelvis.scale.set(wide, 1 + q, wide);
      bones.pelvis.position.y += q * hipY; // the feet stay on the ground
      if (glowBase) rig.glow.color.copy(glowBase).multiplyScalar(1 + clamp(flare, 0, 1.4) * 0.9);
      hero.g.updateMatrixWorld(true);
      rig.skeleton.update();

      // ---- What the motion throws off: a ribbon, gathering light, dizzy stars. ----
      if (!fx) return;
      if (clip && clip.def.trail && kit.trail && u >= clip.def.trail[0] && u <= clip.def.trail[1]) {
        if (!trail) trail = fx.trail(kit.trail);
        trail.push(rig.at('tip', tipAt), rig.at('base', baseAt));
      }
      if (clip && clip.def.gather && u < clip.def.hit && rig.glowColor) {
        rig.at('cast', castAt);
        gatherT -= dt;
        while (gatherT <= 0) {
          gatherT += 0.035;
          const a = Math.random() * TAU;
          const r = 0.45 + Math.random() * 0.25;
          fx.shape('star', footAt.set(castAt.x + Math.cos(a) * r, castAt.y - 0.2 + Math.random() * 0.5, castAt.z + Math.sin(a) * r), baseAt.set(-Math.sin(a) * 1.4, 0.3, Math.cos(a) * 1.4), rig.glowColor, 0.07, 0.28, { home: castAt, pull: 60, drag: 4, grow: 0.04 });
        }
      }
      if (down && lie > 0.9) {
        // Three stars circle over a fallen hero's head.
        rig.at('crown', castAt);
        for (let i = 0; i < 3; i++) {
          const a = t * 3.2 + (i * TAU) / 3;
          fx.flash('star', footAt.set(castAt.x + Math.cos(a) * 0.3, 0.75 + Math.sin(t * 5 + i) * 0.03, castAt.z + Math.sin(a) * 0.3 * 0.6), '#ffe9a0', 0.1, a);
        }
      }
    },
  };
  return anim;
}
