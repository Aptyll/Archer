import * as THREE from 'three';

// The elder tree's objective (the second world, src/worlds.js): chop through the great
// trunk, one cut per level, while creatures keep coming. A hunter chops by standing at
// the trunk: the axe works on its own while the bow is down. Drawing, rolling, sliding,
// running or taking a hit rests the axe, so every stroke is time not spent shooting.
//
// The model is src/trees.js (makeElderTree). This file holds the rule and the motion:
// strokes, the cut that narrows, the tree's shudder and its fall.

export const CHOP = {
  reach: 1.35, // metres from the bark a hunter can chop from
  stroke: 0.62, // seconds per axe stroke
  base: 8, // strokes for a level's cut: base + grow * the level's number in its world
  grow: 2,
  still: 3.2, // the axe only works while the hunter moves slower than this (m/s)
  stagger: 0.7, // seconds a hit keeps the axe down
  crowd: 14, // no more slime packs arrive while this many creatures are alive
  fall: 3.1, // seconds the tree takes to come down
};

const HIT_AT = 0.5; // where in a stroke the axe lands (matches the rig's swing)
const RIGHT = new THREE.Vector3(Math.SQRT1_2, 0, -Math.SQRT1_2); // screen right on the ground (camera yaw 45)

// tree: makeElderTree's result with x, z and r set (src/world.js).
// ctx: { fx, P, onStroke(hunter, at), onCrash(dirX, dirZ) }
export function createElder(tree, ctx) {
  const st = new Map(); // per hunter: { t: time into the stroke or -1, hit: landed this stroke, stun }
  const at = new THREE.Vector3();
  const elder = {
    tree,
    need: 0,
    done: 0,
    level: 0, // 1 to 10: which cut is being made
    levels: 10,
    active: false,
    falling: -1, // seconds since the fall began, or -1
    fallen: false,
    shake: 0,
    dir: RIGHT.clone(), // where it falls
    time: 0,
    get progress() {
      if (elder.fallen || elder.falling >= 0) return 1;
      const cut = elder.need ? Math.min(1, elder.done / elder.need) : 0;
      return Math.min(1, Math.max(0, (elder.level - 1 + cut) / elder.levels));
    },
    cutDone: () => elder.active && elder.done >= elder.need,

    // A level begins: its cut needs more strokes the deeper the axe is.
    begin(level, levels = 10) {
      elder.level = level;
      elder.levels = levels;
      elder.need = CHOP.base + CHOP.grow * level;
      elder.done = 0;
      elder.active = true;
    },
    rest() {
      elder.active = false;
    },
    // Upright and whole again: a new run, or a later visit to this world.
    reset() {
      elder.level = 0;
      elder.need = 0;
      elder.done = 0;
      elder.active = false;
      elder.falling = -1;
      elder.fallen = false;
      elder.shake = 0;
      tree.upper.rotation.set(0, 0, 0);
      tree.upper.visible = true;
      tree.setCut(0);
      for (const s of st.values()) s.t = -1;
    },
    // Can this hunter reach the trunk?
    inReach(h) {
      return Math.hypot(h.pos.x - tree.x, h.pos.z - tree.z) < tree.r + CHOP.reach + 0.42;
    },
    // A hit knocks the axe down for a moment.
    stagger(h) {
      const s = st.get(h);
      if (s) {
        s.t = -1;
        s.stun = CHOP.stagger;
      }
    },

    // Once per step, before the hunters update. `busy(h)` is true while a hunter cannot
    // chop (drawing, rolling, sliding, down). Sets h.chop (0..1 through the stroke, or
    // -1) and h.chopDir (toward the trunk) for the rig and the facing.
    update(dt, hunters, busy) {
      for (const h of hunters) {
        let s = st.get(h);
        if (!s) st.set(h, (s = { t: -1, hit: false, stun: 0, dir: new THREE.Vector3() }));
        s.stun = Math.max(0, s.stun - dt);
        const speed = Math.hypot(h.vel.x, h.vel.z);
        const can = elder.active && elder.falling < 0 && !elder.cutDone() && s.stun <= 0 && !busy(h) && speed < CHOP.still && elder.inReach(h);
        if (!can) {
          s.t = -1;
          h.chop = -1;
          h.chopDir = null;
          continue;
        }
        if (s.t < 0) {
          s.t = 0;
          s.hit = false;
        }
        s.t += dt;
        s.dir.set(tree.x - h.pos.x, 0, tree.z - h.pos.z).normalize();
        h.chopDir = s.dir;
        if (!s.hit && s.t >= CHOP.stroke * HIT_AT) {
          s.hit = true;
          elder.done = Math.min(elder.need, elder.done + 1);
          elder.shake = 1;
          // Chips fly from where the axe bites: on the bark, toward the hunter.
          at.set(tree.x - s.dir.x * (tree.r + 0.05), 1.3, tree.z - s.dir.z * (tree.r + 0.05));
          ctx.fx.burst(at, ctx.P.stumpTop, 7, { speed: 3.4, up: 2.6, size: 0.085, life: 0.55, spread: 0.9 });
          ctx.fx.burst(at, ctx.P.wood, 3, { speed: 2.2, up: 1.6, size: 0.06, life: 0.4 });
          ctx.onStroke(h, at, elder.done, elder.need);
        }
        if (s.t >= CHOP.stroke) {
          s.t = 0;
          s.hit = false;
        }
        h.chop = s.t / CHOP.stroke;
      }
      tree.setCut(elder.progress);
      updateRing(dt);

      // The tree feels every stroke: a shudder that grows as the cut deepens.
      elder.shake = Math.max(0, elder.shake - dt * 3.2);
      if (elder.falling >= 0) {
        elder.falling += dt;
        // It tips slowly, then comes down fast, and settles with one small bounce.
        const k = Math.min(1, elder.falling / CHOP.fall);
        const lie = 1.5; // radians: just short of flat, it rests on its crown
        let ang = lie * Math.pow(k, 2.6);
        if (elder.fallen) {
          const b = elder.falling - CHOP.fall;
          ang = lie - Math.max(0, Math.sin(b * 9) * 0.035 * Math.exp(-b * 4));
        }
        setLean(ang, elder.dir.x, elder.dir.z);
        if (!elder.fallen && k >= 1) {
          elder.fallen = true;
          ctx.onCrash(elder.dir.x, elder.dir.z);
        }
      } else {
        const p = elder.progress;
        const a = elder.shake * elder.shake * (0.004 + 0.012 * p);
        const t = (elder.time += dt) * 30;
        // Deep in the cut the whole tree leans a little toward where it will fall.
        const lean = Math.max(0, p - 0.7) * 0.07;
        tree.upper.rotation.set(Math.sin(t) * a + lean * elder.dir.z, 0, Math.cos(t * 1.3) * a - lean * elder.dir.x);
      }
    },

    // The last cut is through: the tree comes down across the screen, to the side the
    // hunters are not on, so the whole fall is in view and lands on nobody.
    fell(hunters) {
      let side = 0;
      for (const h of hunters) side += (h.pos.x - tree.x) * RIGHT.x + (h.pos.z - tree.z) * RIGHT.z;
      elder.dir.copy(RIGHT).multiplyScalar(side > 0 ? -1 : 1);
      elder.active = false;
      elder.falling = 0;
      elder.fallen = false;
      for (const h of hunters) {
        h.chop = -1;
        h.chopDir = null;
      }
    },
  };

  // ---- The cut's count, on the ground around the trunk --------------------------
  // One dash per stroke the level's cut needs; a dash lights as each stroke lands. Like
  // the trial track: a count is segments, not a number.
  const SUB = 5; // quads per dash
  const ringMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false, fog: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.BufferGeometry(), ringMat);
  ring.layers.set(1);
  ring.renderOrder = 5;
  ring.position.set(tree.x, 0.07, tree.z);
  ring.frustumCulled = false;
  tree.g.parent.add(ring);
  const LIT = new THREE.Color('#fff1c1');
  const DIM = new THREE.Color('#bff4ff').multiplyScalar(0.5);
  let ringNeed = -1;
  let ringDone = -1;
  let ringK = 0;
  function buildRing(need) {
    const r0 = tree.r + 0.95;
    const r1 = r0 + 0.3;
    const pos = [];
    const idx = [];
    const gap = Math.min(0.08, (Math.PI * 2) / need / 4);
    for (let i = 0; i < need; i++) {
      // Clockwise from the top of the screen, like the trial track's ring.
      const a0 = -Math.PI * 0.75 + (i / need) * Math.PI * 2 + gap / 2;
      const a1 = -Math.PI * 0.75 + ((i + 1) / need) * Math.PI * 2 - gap / 2;
      const base = pos.length / 3;
      for (let k = 0; k <= SUB; k++) {
        const a = a0 + ((a1 - a0) * k) / SUB;
        pos.push(Math.cos(a) * r0, 0, Math.sin(a) * r0, Math.cos(a) * r1, 0, Math.sin(a) * r1);
      }
      for (let k = 0; k < SUB; k++) {
        const v = base + k * 2;
        idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
    }
    ring.geometry.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
    g.setIndex(idx);
    ring.geometry = g;
    ringNeed = need;
    ringDone = -1;
  }
  function updateRing(dt) {
    const show = elder.active && elder.falling < 0 && elder.need > 0;
    ringK += ((show ? 1 : 0) - ringK) * Math.min(1, dt * 8);
    ringMat.opacity = 0.85 * ringK;
    ring.visible = ringK > 0.02;
    if (!show) return;
    if (elder.need !== ringNeed) buildRing(elder.need);
    if (elder.done === ringDone) return;
    ringDone = elder.done;
    const c = ring.geometry.attributes.color;
    const per = (SUB + 1) * 2;
    for (let i = 0; i < ringNeed; i++) {
      const col = i < ringDone ? LIT : DIM;
      for (let k = 0; k < per; k++) c.setXYZ(i * per + k, col.r, col.g, col.b);
    }
    c.needsUpdate = true;
  }

  // Tip everything above the cut by `ang` toward (dx, dz).
  const axis = new THREE.Vector3();
  function setLean(ang, dx, dz) {
    axis.set(dz, 0, -dx); // horizontal, at right angles to the fall
    tree.upper.quaternion.setFromAxisAngle(axis, ang);
  }
  return elder;
}
