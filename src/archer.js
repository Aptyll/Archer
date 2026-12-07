import * as THREE from 'three';
import { segFor } from './styles.js';
import { resolveLoadout } from './loadout.js';
import { createCape } from './cape.js';
import {
  rangerMaterials, bakeRig, buildHead, buildBow, buildArrow, buildQuiver, rod, placeRod,
  darken, lighten, LEATHER, LEATHER_DARK,
} from './ranger-parts.js';

// The hooded ranger. Local +Z is forward (the aim direction).
//
//   root   position + yaw (owned by the game)
//   rig    pivot at mid height: rolls, falls, flinches
//   inner  "aim space": the bow, arms and hips are solved here
//   body   torso, mantle, head, quiver: bobs, leans, turns side-on to shoot
//
// Arms are two-bone IK chains from the shoulders to the bow grip and the string,
// legs are jointed at hip and knee, and the cape is simulated cloth. The whole
// look comes from a loadout (see loadout.js) and can be swapped at any time.

// ---------------------------------------------------------------------------
// Flying arrows share one fletching material so a loadout change recolors them.
// ---------------------------------------------------------------------------
let fletchMat = null;
export function makeArrowMesh(S, M) {
  const P = S.palette;
  fletchMat ??= S.material(resolveLoadout().fletch);
  return buildArrow(S, { shaft: M(P.arrow), tip: M(P.tip) }, fletchMat);
}

const smooth = (cur, target, k, dt) => cur + (target - cur) * (1 - Math.exp(-k * dt));
const easeInOut = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const lerp = (a, b, k) => a + (b - a) * k;
const UP = new THREE.Vector3(0, 1, 0);

const ARM1 = 0.27;
const ARM2 = 0.27;
// Storybook proportions (Noah, 7 December): a big head, a broad short body and
// short sturdy legs. The body keeps its own coordinates; the legs are shorter and
// DROP lowers everything above the ground by what they lost.
const THIGH = 0.15;
const SHIN = 0.15;
const DROP = 0.1;
const HEAD = 1.34; // head and hood size against the body
const HIP_Y = 0.5;
const PIVOT_Y = 0.6;
const AIM_TWIST = -1.2; // body turns side-on, bow arm toward the target
const AIM_X = -0.2; // the arrow line sits in front of the chest
const AIM_Y = 1.0;
const GRIP_Z = 0.68;
const PULL = 0.42;

// Two-bone IK: places the elbow given shoulder, hand target and a pole direction.
const _n = new THREE.Vector3();
const _p = new THREE.Vector3();
function solveArm(shoulder, hand, pole, elbow) {
  _n.subVectors(hand, shoulder);
  let dist = _n.length();
  const max = (ARM1 + ARM2) * 0.999;
  if (dist > max) {
    hand.copy(shoulder).addScaledVector(_n, max / dist);
    _n.subVectors(hand, shoulder);
    dist = max;
  }
  _n.divideScalar(dist || 1);
  const a = (ARM1 * ARM1 - ARM2 * ARM2 + dist * dist) / (2 * dist || 1);
  const h = Math.sqrt(Math.max(0, ARM1 * ARM1 - a * a));
  _p.copy(pole).addScaledVector(_n, -pole.dot(_n));
  if (_p.lengthSq() < 1e-6) _p.set(0, -1, 0);
  _p.normalize();
  elbow.copy(shoulder).addScaledVector(_n, a).addScaledVector(_p, h);
}

function aimBone(group, from, to) {
  group.position.copy(from);
  _n.subVectors(to, from).normalize();
  group.quaternion.setFromUnitVectors(UP, _n);
}

export function createArcher(S, M, initialLook = resolveLoadout()) {
  const seg = segFor(S);
  const root = new THREE.Group();
  const rig = new THREE.Group();
  rig.position.y = PIVOT_Y;
  root.add(rig);
  const inner = new THREE.Group();
  inner.position.y = -PIVOT_Y - DROP;
  rig.add(inner);

  let R = null; // the current build: meshes, joints and helpers for one loadout
  let mat = null;
  let look = initialLook;

  function build() {
    if (R) {
      inner.remove(R.body, R.hips, R.bow, R.arms);
      root.remove(R.cape.group);
      const seen = new Set();
      for (const o of [R.body, R.hips, R.bow, R.arms, R.cape.group]) {
        o.traverse((m) => m.isMesh && !seen.has(m.geometry) && (seen.add(m.geometry), m.geometry.dispose()));
      }
      mat.dispose();
    }
    mat = rangerMaterials(S);
    const trim = mat(look.trim, look.trimGlow ? { glow: 0.55 } : undefined);
    const tunic = mat(look.tunic);
    const pants = mat(darken(look.tunic, 0.42));
    const boot = mat(LEATHER_DARK);
    const leather = mat(LEATHER);
    const cloakMat = mat(look.cloak);

    // ---- Body ----------------------------------------------------------------
    const body = new THREE.Group();
    const torsoPts = [[0.02, 0.42], [0.19, 0.44], [0.215, 0.55], [0.2, 0.66], [0.232, 0.82], [0.245, 0.95], [0.19, 1.06], [0.11, 1.12], [0.09, 1.2]];
    const torso = new THREE.Mesh(
      new THREE.LatheGeometry(new THREE.SplineCurve(torsoPts.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(28), seg(18)),
      tunic
    );
    torso.scale.set(1.16, 1, 0.98);
    // Tunic skirt below the belt.
    const skirtPts = [[0.2, 0.64], [0.225, 0.56], [0.262, 0.44], [0.292, 0.35]];
    const skirt = new THREE.Mesh(
      new THREE.LatheGeometry(new THREE.SplineCurve(skirtPts.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(10), seg(18)),
      mat(look.tunic, { side: THREE.DoubleSide })
    );
    skirt.scale.set(1.16, 1, 1);
    const hem = new THREE.Mesh(new THREE.TorusGeometry(0.292, 0.012, seg(6), seg(22)), mat(lighten(look.tunic, 0.3)));
    hem.rotation.x = Math.PI / 2;
    hem.position.y = 0.352;
    hem.scale.set(1.16, 1, 1.6); // torus Y is depth after the rotation, Z is its thickness
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.212, 0.04, seg(8), seg(20)), leather);
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 0.62;
    belt.scale.set(1.16, 1, 1.15);
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.085, 0.035), trim);
    buckle.position.set(0, 0.62, 0.248);
    // Shoulder mantle: the top of the cloak, with a trim edge and a clasp.
    const mantlePts = [[0.12, 1.21], [0.17, 1.17], [0.25, 1.09], [0.305, 0.99], [0.325, 0.88], [0.335, 0.8]];
    const mantle = new THREE.Mesh(
      new THREE.LatheGeometry(new THREE.SplineCurve(mantlePts.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(14), seg(22)),
      mat(look.cloak, { side: THREE.DoubleSide })
    );
    mantle.scale.set(1.22, 1, 1.12);
    const mantleTrim = new THREE.Mesh(new THREE.TorusGeometry(0.335, 0.016, seg(6), seg(26)), trim);
    mantleTrim.rotation.x = Math.PI / 2;
    mantleTrim.position.y = 0.8;
    mantleTrim.scale.set(1.22, 1.12, 1.35);
    const clasp = new THREE.Mesh(new THREE.SphereGeometry(0.052, seg(10), seg(8)), trim);
    clasp.position.set(0, 0.93, 0.362);
    clasp.scale.set(1, 1, 0.6);

    const head = new THREE.Group();
    head.position.y = 1.33;
    const headModel = buildHead(S, mat, look);
    headModel.scale.setScalar(HEAD);
    head.add(headModel);
    const eyes = headModel.children.filter((o) => o.isMesh && o.scale.z === 0.6);

    const quiver = buildQuiver(S, mat, look);
    quiver.position.set(-0.2, 0.84, -0.37);
    quiver.rotation.set(-0.24, 0, 0.26);
    quiver.scale.setScalar(0.8);

    body.add(torso, skirt, hem, belt, buckle, mantle, mantleTrim, clasp, head, quiver);

    // ---- Legs: hip and knee joints --------------------------------------------
    const hips = new THREE.Group();
    const legs = [];
    const thighGeo = new THREE.CapsuleGeometry(0.118, THIGH - 0.06, seg(4), seg(10));
    thighGeo.translate(0, -THIGH / 2, 0);
    const bootPts = [[0.1, -SHIN - 0.04], [0.118, -SHIN + 0.02], [0.116, -0.08], [0.124, -0.02], [0.132, 0.03]];
    const bootGeo = new THREE.LatheGeometry(new THREE.SplineCurve(bootPts.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(12), seg(12));
    const footGeo = new THREE.SphereGeometry(1, seg(12), seg(8));
    const kneeGeo = new THREE.SphereGeometry(0.116, seg(10), seg(8));
    for (const s of [1, -1]) {
      const hip = new THREE.Group();
      hip.position.set(s * 0.115, HIP_Y, 0);
      hip.add(new THREE.Mesh(thighGeo, pants));
      const knee = new THREE.Group();
      knee.position.y = -THIGH;
      knee.add(new THREE.Mesh(kneeGeo, pants));
      const shin = new THREE.Mesh(bootGeo, mat(LEATHER_DARK, { side: THREE.DoubleSide }));
      const foot = new THREE.Mesh(footGeo, boot);
      foot.scale.set(0.13, 0.09, 0.2);
      foot.position.set(0, -SHIN - 0.015, 0.06);
      knee.add(shin, foot);
      hip.add(knee);
      hips.add(hip);
      legs.push({ hip, knee, s });
    }

    // ---- Bow -----------------------------------------------------------------
    const bow = new THREE.Group(); // origin at the grip
    const bowModel = buildBow(S, mat, look);
    bow.add(bowModel.group);
    const stringMat = mat('#fff6e0', { rim: 0 });
    const strA = rod(stringMat, 0.011, 0.011, 4);
    const strB = rod(stringMat, 0.011, 0.011, 4);
    bow.add(strA, strB);
    const nocked = buildArrow(S, { shaft: mat('#f2dcae'), tip: mat('#8a98ae') }, mat(look.fletch));
    nocked.scale.setScalar(0.86);
    bow.add(nocked);

    // ---- Arms: shoulder -> elbow -> hand -----------------------------------------
    const arms = new THREE.Group();
    const sleeve = tunic;
    const upperGeo = new THREE.CylinderGeometry(0.07, 0.082, ARM1, seg(8));
    upperGeo.translate(0, ARM1 / 2, 0);
    const foreGeo = new THREE.CylinderGeometry(0.066, 0.07, ARM2, seg(8));
    foreGeo.translate(0, ARM2 / 2, 0);
    const bracerGeo = new THREE.CylinderGeometry(0.074, 0.08, ARM2 * 0.5, seg(8));
    bracerGeo.translate(0, ARM2 * 0.62, 0);
    const jointGeo = new THREE.SphereGeometry(0.072, seg(10), seg(8));
    const handGeo = new THREE.SphereGeometry(0.09, seg(10), seg(8));
    const skin = mat(look.skin);
    const makeArm = (s) => {
      const upper = new THREE.Group();
      upper.add(new THREE.Mesh(upperGeo, sleeve));
      const fore = new THREE.Group();
      fore.add(new THREE.Mesh(foreGeo, sleeve), new THREE.Mesh(bracerGeo, leather));
      // Joint balls and the hand ride on the two bones: the upper arm starts at the
      // shoulder, the forearm starts at the elbow and always ends at the hand.
      const elbow = new THREE.Mesh(jointGeo, sleeve);
      const hand = new THREE.Mesh(handGeo, skin);
      hand.position.y = ARM2;
      fore.add(elbow, hand);
      const shoulderBall = new THREE.Mesh(jointGeo, sleeve);
      upper.add(shoulderBall);
      arms.add(upper, fore);
      return {
        upper, fore,
        local: new THREE.Vector3(s * 0.275, 0.94, 0), // shoulder in body space, under the mantle
        shoulder: new THREE.Vector3(),
        target: new THREE.Vector3(),
        elbowAt: new THREE.Vector3(),
        pole: new THREE.Vector3(),
      };
    };
    const armL = makeArm(1);
    const armR = makeArm(-1);

    const cape = createCape(S, mat, look);

    inner.add(hips, body, bow, arms);
    root.add(cape.group);
    root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = !o.userData.noShadow;
      }
    });
    if (fletchMat) fletchMat.color.set(look.fletch);
    // Collapse the 70 odd parts to one mesh per bone and material (render cost).
    const bones = [
      body, head, ...eyes, hips, ...legs.flatMap((l) => [l.hip, l.knee]),
      bow, ...bowModel.bones, strA, strB, nocked, armL.upper, armL.fore, armR.upper, armR.fore,
    ];
    const baked = bakeRig(inner, bones, mat);
    // Breathing scales the merged body piece (torso, skirt, belt, mantle, quiver).
    const chest = (baked.get(body) || []).find((m) => m.userData.plain) || torso;
    // Too thin or small to throw a readable shadow.
    for (const o of [...eyes, strA, strB]) o.castShadow = false;
    // A hatchet in the string hand, shown only while chopping (the elder tree, src/elder.js).
    // Added after the bake so it stays its own piece and can be hidden.
    const axe = new THREE.Group();
    const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.03, 0.56, seg(6)), leather);
    haft.position.y = 0.2;
    const bitGeo = new THREE.CylinderGeometry(0.035, 0.16, 0.24, 4, 1);
    bitGeo.rotateZ(Math.PI / 2);
    bitGeo.scale(1, 1, 0.3);
    const bit = new THREE.Mesh(bitGeo, mat('#c8d6e6'));
    bit.position.set(0.13, 0.4, 0);
    axe.add(haft, bit);
    axe.position.y = ARM2;
    axe.visible = false;
    axe.traverse((o) => o.isMesh && (o.castShadow = true));
    armR.fore.add(axe);
    R = { body, torso: chest, head, eyes, hips, legs, bow, bowModel, strA, strB, nocked, arms, armL, armR, cape, axe };
  }
  build();

  // Bow carried at the side, and raised on the aim line.
  const POSE = {
    rest: { pos: new THREE.Vector3(0.33, 0.52, 0.12), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(1.15, 0.0, -0.22)) },
    aim: { pos: new THREE.Vector3(AIM_X, AIM_Y, GRIP_Z), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0.78)) },
    tuck: { pos: new THREE.Vector3(0.26, 0.74, 0.2), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(1.35, 0.3, -0.5)) },
  };
  const nock = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();
  const lastPos = new THREE.Vector3();
  const st = {
    walk: 0, aim: 0, aimHold: 0, release: 0, draw: 0, hasArrow: false,
    hipYaw: 0, stride: 0, tuck: 0, land: 0, wasRolling: false, blink: 2, havePos: false, lean: 0,
    slide: 0, lastSgn: 0, chop: 0,
  };
  const CHOP_UP = new THREE.Vector3(-0.3, 1.24, -0.12); // hatchet raised over the shoulder
  const CHOP_HIT = new THREE.Vector3(-0.1, 0.74, 0.5); // buried in the trunk in front
  const CHOP_BACK = new THREE.Vector3(-0.26, 0.86, 0.3);
  const chopAt = new THREE.Vector3();
  const sstep = (a, b, x) => {
    const t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };

  function setDraw(t, hasArrow) {
    st.draw = t;
    st.hasArrow = hasArrow;
  }

  function release() {
    st.release = 1;
    st.aimHold = 0.28; // keep the bow up briefly for follow-through
  }

  function setLoadout(next) {
    look = next;
    build();
  }

  // a: { speed, vel, drawing, roll (-1 or 0..1), slide (bool), hurt (0..1), dead (seconds or -1), t, air?,
  //      chop (-1, or 0..1 through one axe stroke: wind up, strike at 0.5, recover) }
  // Returns true on the frame a foot lands (the game plays a footstep).
  function animate(dt, a) {
    const { body, head, legs, bow, armL, armR } = R;
    const t = a.t;
    const rolling = a.roll >= 0;
    const dead = a.dead >= 0;
    st.slide = smooth(st.slide, a.slide && !rolling && !dead ? 1 : 0, a.slide ? 26 : 12, dt);
    const slide = st.slide;
    const moving = a.speed > 0.3 && !rolling && !dead && !a.slide;
    st.aimHold = Math.max(0, st.aimHold - dt);
    const aimTarget = !rolling && !dead && (a.drawing || st.aimHold > 0) ? 1 : 0;
    st.aim = smooth(st.aim, aimTarget, aimTarget ? 20 : 9, dt);
    st.release = Math.max(0, st.release - dt * 4);
    const k = easeInOut(clamp01(st.aim));
    const draw = st.draw;

    // ---- Which way are we really moving, relative to the facing? ---------------
    // Read from the root's own motion, so strafing and backpedaling step correctly.
    root.updateWorldMatrix(true, false);
    tmp.setFromMatrixPosition(root.matrixWorld);
    let moveYaw = 0;
    let dir = 1;
    if (st.havePos && dt > 1e-5 && moving) {
      const vx = (tmp.x - lastPos.x) / dt;
      const vz = (tmp.z - lastPos.z) / dt;
      if (vx * vx + vz * vz > 0.04) {
        const yaw = root.rotation.y;
        const lx = vx * Math.cos(yaw) - vz * Math.sin(yaw);
        const lz = vx * Math.sin(yaw) + vz * Math.cos(yaw);
        moveYaw = Math.atan2(lx, lz);
        if (Math.abs(moveYaw) > 1.75) {
          moveYaw -= Math.sign(moveYaw) * Math.PI;
          dir = -1;
        }
      }
    }
    lastPos.copy(tmp);
    st.havePos = true;

    // ---- Locomotion ---------------------------------------------------------
    const cadence = 7.2 + a.speed * 1.0;
    if (moving) st.walk += dt * cadence * dir;
    const ph = st.walk;
    // A footfall happens each time the stride crosses center.
    const sgn = Math.sign(Math.sin(ph));
    const stepped = moving && sgn !== 0 && sgn !== st.lastSgn;
    st.lastSgn = sgn;
    st.stride = smooth(st.stride, moving ? Math.min(1, a.speed / 5) : 0, 14, dt);
    const stride = st.stride;
    const hipYawTarget = moving ? moveYaw : AIM_TWIST * 0.55 * k;
    st.hipYaw = smooth(st.hipYaw, hipYawTarget, 14, dt);
    R.hips.rotation.y = st.hipYaw;

    // Roll and death drive a tuck; landing from a roll adds a short squash.
    let rx = 0;
    let ry = PIVOT_Y;
    let tuck = 0;
    if (rolling) {
      const r = a.roll;
      rx = Math.PI * 2 * easeInOut(r);
      tuck = Math.sin(Math.PI * r);
      ry = PIVOT_Y - tuck * 0.2;
    } else if (dead) {
      const d = Math.min(1, a.dead / 0.7);
      const f = d < 0.4 ? d / 0.4 : 1;
      rx = -1.45 * (1 - Math.pow(1 - f, 3));
      ry = PIVOT_Y - 0.42 * f;
      tuck = d < 0.4 ? 0.3 * Math.sin((d / 0.4) * Math.PI) : 0;
    } else {
      // Slide: drop low and lean back, lead leg out, trail leg folded.
      rx = -0.38 * a.hurt - 0.34 * slide;
      ry = PIVOT_Y - 0.25 * slide;
    }
    if (st.wasRolling && !rolling) st.land = 1;
    if (st.wasDead && !dead) st.land = 1; // picked up again: back on the feet with a bounce
    st.wasDead = dead;
    st.wasRolling = rolling;
    st.land = Math.max(0, st.land - dt * 7);
    st.tuck = tuck;
    const land = Math.sin(st.land * Math.PI) * 0.5;
    rig.rotation.x = rx;
    rig.position.y = ry - land * 0.06;
    inner.scale.set(1 + tuck * 0.06 + land * 0.08, 1 - tuck * 0.2 - land * 0.14, 1 + tuck * 0.06 + land * 0.08);

    for (const leg of legs) {
      const p = ph + (leg.s > 0 ? 0 : Math.PI);
      let hipA = -Math.sin(p) * 0.85 * stride;
      let kneeA = (0.1 + Math.max(0, Math.cos(p)) * 1.3) * stride + 0.05;
      // Shooting stance: feet apart, weight low.
      let spread = leg.s * (0.05 + 0.13 * k) * (1 - stride * 0.6);
      hipA += leg.s * 0.1 * k * (1 - stride);
      if (tuck > 0) {
        hipA = lerp(hipA, -1.5, tuck);
        kneeA = lerp(kneeA, 1.9, tuck);
        spread *= 1 - tuck;
      }
      if (slide > 0) {
        hipA = lerp(hipA, leg.s > 0 ? -1.3 : -0.5, slide);
        kneeA = lerp(kneeA, leg.s > 0 ? 0.15 : 1.9, slide);
      }
      hipA -= land * 0.5;
      kneeA += land * 1.0;
      leg.hip.rotation.x = smooth(leg.hip.rotation.x, hipA, 26, dt);
      leg.hip.rotation.z = smooth(leg.hip.rotation.z, spread, 16, dt);
      leg.knee.rotation.x = smooth(leg.knee.rotation.x, kneeA, 26, dt);
    }

    // ---- Body ---------------------------------------------------------------
    const breathe = Math.sin(t * 2.2);
    const bob = moving ? Math.abs(Math.sin(ph)) * 0.06 * stride : breathe * 0.01;
    body.position.y = bob - land * 0.05;
    st.lean = smooth(st.lean, moving ? 0.17 * stride * dir : 0, 10, dt);
    // Lean into the run, lean back into the draw, rock on release.
    const leanX = st.lean * (1 - k) - draw * 0.05 * k - st.release * 0.07;
    body.rotation.set(0, 0, 0);
    // Chopping: wind up, strike, recover (the string hand swings the hatchet below).
    const chopping = a.chop >= 0 && !rolling && !dead;
    st.chop = smooth(st.chop, chopping ? 1 : 0, chopping ? 18 : 10, dt);
    const ck = st.chop * (1 - k);
    const cw = chopping ? sstep(0, 0.36, a.chop) : 0;
    const cs = chopping ? sstep(0.38, 0.5, a.chop) : 0;
    const cr = chopping ? sstep(0.62, 1, a.chop) : 0;
    R.axe.visible = ck > 0.08;
    const twist = AIM_TWIST * k + (moving ? Math.sin(ph) * 0.14 * stride * (1 - k) : 0) + ck * (-0.5 * cw * (1 - cs) + 0.45 * cs * (1 - cr));
    // Yaw first, then lean along the travel direction (aim space X axis).
    body.rotateOnWorldAxis(UP, twist);
    tmpQ.setFromAxisAngle(tmp.set(1, 0, 0), leanX + (moving ? 0 : breathe * 0.008) + ck * (-0.1 * cw * (1 - cs) + 0.26 * cs * (1 - cr)));
    body.quaternion.premultiply(tmpQ);
    R.torso.scale.y = 1 + breathe * 0.012;
    head.rotation.y = -twist * 0.94;
    head.rotation.x = 0.05 * k - leanX * 0.5 + (moving ? 0 : Math.sin(t * 0.7) * 0.025) + a.hurt * -0.3;
    head.rotation.z = moving ? 0 : Math.sin(t * 0.45) * 0.02;
    // Blink.
    st.blink -= dt;
    if (st.blink < -0.12) st.blink = 2 + Math.random() * 3.5;
    const lid = st.blink < 0 ? 0.12 : 1;
    for (const e of R.eyes) e.scale.y = 1.55 * lid;

    // ---- Bow pose, limbs and string -----------------------------------------
    const tk = clamp01(tuck * 1.4);
    bow.position.lerpVectors(POSE.rest.pos, POSE.aim.pos, k);
    bow.quaternion.slerpQuaternions(POSE.rest.q, POSE.aim.q, k);
    if (tk > 0) {
      bow.position.lerp(POSE.tuck.pos, tk);
      bow.quaternion.slerp(POSE.tuck.q, tk);
    }
    if (k < 0.5) {
      bow.position.y += bob;
      if (moving) {
        bow.position.z += Math.sin(ph) * 0.07 * stride;
        bow.rotateX(Math.sin(ph) * 0.14 * stride);
      }
    }
    bow.position.z += st.release * 0.06 * k; // kick forward on release
    bow.rotateX(-st.release * 0.22 * k); // and tip toward the target
    const e = 1 - Math.pow(1 - draw, 2);
    const { top, bot } = R.bowModel.flex(e);
    nock.set(0, 0, Math.min(top.z, R.bowModel.braceZ) - e * PULL);
    if (e <= 0) nock.z = top.z;
    nock.z += Math.sin(t * 70) * st.release * st.release * 0.05; // string twang
    placeRod(R.strA, top, nock);
    placeRod(R.strB, bot, nock);
    R.nocked.visible = st.hasArrow;
    R.nocked.position.set(0, draw >= 1 ? Math.sin(t * 50) * 0.005 : 0, nock.z + 0.41);

    // ---- Arms ----------------------------------------------------------------
    body.updateMatrix();
    bow.updateMatrix();
    armL.shoulder.copy(armL.local).applyMatrix4(body.matrix);
    armR.shoulder.copy(armR.local).applyMatrix4(body.matrix);
    // Bow hand on the grip.
    armL.target.set(0, 0, -0.01).applyMatrix4(bow.matrix);
    armL.pole.set(0.25, -0.3, -1);
    // String hand: swings at the side, comes to the string to draw, flicks back on release.
    const swing = Math.sin(ph + Math.PI) * stride;
    tmp.set(-0.31, 0.51 + Math.max(0, swing) * 0.06 + bob, 0.05 + swing * 0.22);
    if (tk > 0) tmp.lerp(_p.set(-0.24, 0.76, 0.22), tk);
    armR.target.copy(nock).applyMatrix4(bow.matrix);
    armR.target.z -= st.release * 0.16;
    armR.target.x -= st.release * 0.1;
    armR.target.lerpVectors(tmp, armR.target, k);
    armR.pole.set(-0.25 - k * 0.45, -0.3 + k * 0.85, -1 + k * 0.55);
    if (ck > 0) {
      chopAt.copy(CHOP_BACK).lerp(CHOP_UP, cw * (1 - cr)).lerp(CHOP_HIT, cs * (1 - cr));
      armR.target.lerp(chopAt.applyMatrix4(body.matrix), ck);
      armR.pole.lerp(_p.set(-0.9, -0.2, -0.5), ck);
    }
    for (const arm of [armL, armR]) {
      solveArm(arm.shoulder, arm.target, arm.pole, arm.elbowAt);
      aimBone(arm.upper, arm.shoulder, arm.elbowAt);
      aimBone(arm.fore, arm.elbowAt, arm.target);
    }

    // ---- Cape ----------------------------------------------------------------
    const gust = rolling || a.slide ? 1 : moving ? 0.25 + Math.min(a.speed, 10) * 0.04 : a.hurt * 0.5;
    R.cape.update(dt, body, root, gust, a.air || null);
    return stepped;
  }

  return {
    root, setDraw, release, animate, setLoadout,
    flick: (s) => R.cape.flick?.(s),
    get bow() { return R.bow; },
    get look() { return look; },
  };
}
