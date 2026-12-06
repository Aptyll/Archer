import * as THREE from 'three';
import { segFor } from './styles.js';

// A small hooded archer. Local +Z is forward. Built from primitives so every art
// style can restyle it through materials and segment counts.

const UP = new THREE.Vector3(0, 1, 0);

function rod(mat, radius, seg) {
  const g = new THREE.CylinderGeometry(radius, radius, 1, seg);
  g.translate(0, 0.5, 0);
  return new THREE.Mesh(g, mat);
}

// Stretch a unit rod (base at origin, length 1 along +Y) between two points.
function placeRod(mesh, a, b) {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  mesh.position.copy(a);
  mesh.scale.set(1, Math.max(len, 1e-4), 1);
  mesh.quaternion.setFromUnitVectors(UP, d.normalize());
}

export function makeArrowMesh(S, M) {
  const P = S.palette;
  const seg = segFor(S);
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.95, seg(6)), M(P.arrow));
  shaft.rotation.x = Math.PI / 2;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, seg(6)), M(P.tip));
  tip.rotation.x = Math.PI / 2;
  tip.position.z = 0.55;
  const f1 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.012, 0.24), M(P.fletch));
  f1.position.z = -0.36;
  const f2 = f1.clone();
  f2.rotation.z = Math.PI / 2;
  g.add(shaft, tip, f1, f2);
  g.traverse((o) => o.isMesh && (o.castShadow = true));
  return g;
}

export function createArcher(S, M) {
  const P = S.palette;
  const seg = segFor(S);
  // root: position + yaw. rig: pivot at mid height (rolls, falls, flinches).
  // inner: offsets the model back down so the pivot sits at the hips.
  const root = new THREE.Group();
  const PIVOT_Y = 0.6;
  const rig = new THREE.Group();
  rig.position.y = PIVOT_Y;
  root.add(rig);
  const inner = new THREE.Group();
  inner.position.y = -PIVOT_Y;
  rig.add(inner);
  const body = new THREE.Group(); // bobs, leans and twists
  inner.add(body);

  // Legs pivot at the hip.
  const legGeo = new THREE.CapsuleGeometry(0.1, 0.22, seg(4), seg(8));
  legGeo.translate(0, -0.2, 0);
  const legL = new THREE.Mesh(legGeo, M(P.boots));
  const legR = new THREE.Mesh(legGeo, M(P.boots));
  legL.position.set(0.13, 0.42, 0);
  legR.position.set(-0.13, 0.42, 0);
  inner.add(legL, legR);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.3, seg(6), seg(12)), M(P.tunic));
  torso.position.y = 0.78;
  torso.scale.set(1, 1, 0.9);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.045, seg(6), seg(16)), M(P.belt));
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 0.62;

  const head = new THREE.Group();
  head.position.y = 1.28;
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.26, seg(16), seg(12)), M(P.skin));
  const hoodBack = new THREE.Mesh(new THREE.SphereGeometry(0.31, seg(16), seg(12)), M(P.hood));
  hoodBack.position.set(0, 0.04, -0.07);
  hoodBack.scale.set(1, 1, 0.95);
  const hoodTip = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.5, seg(10)), M(P.hood));
  hoodTip.position.set(0, 0.3, -0.2);
  hoodTip.rotation.x = -0.75;
  const eyeGeo = new THREE.SphereGeometry(0.035, seg(8), seg(6));
  const eyeL = new THREE.Mesh(eyeGeo, M(P.eye));
  const eyeR = new THREE.Mesh(eyeGeo, M(P.eye));
  eyeL.position.set(0.09, 0.0, 0.245);
  eyeR.position.set(-0.09, 0.0, 0.245);
  eyeL.scale.y = eyeR.scale.y = 1.5;
  head.add(face, hoodBack, hoodTip, eyeL, eyeR);

  // Flowing cape: a segmented sheet whose vertices are animated every frame.
  const CAPE_W = 0.56;
  const CAPE_H = 0.82;
  // Verlet cloth: a COLS x ROWS grid pinned along the top edge at the shoulders,
  // simulated in world space so it lags behind turns, streams during rolls and
  // settles with a few swings when the archer stops.
  const COLS = 5;
  const ROWS = 7;
  const capeGeo = new THREE.PlaneGeometry(CAPE_W, CAPE_H, COLS - 1, ROWS - 1);
  capeGeo.translate(0, -CAPE_H / 2, 0);
  const capeBase = capeGeo.attributes.position.array.slice();
  const cloth = { p: [], o: [], init: false };
  for (let i = 0; i < COLS * ROWS; i++) {
    cloth.p.push(new THREE.Vector3());
    cloth.o.push(new THREE.Vector3());
  }
  const restX = CAPE_W / (COLS - 1);
  const restY = CAPE_H / (ROWS - 1);
  const capeMat = S.material(P.cape || P.hood);
  capeMat.side = THREE.DoubleSide;
  const cape = new THREE.Mesh(capeGeo, capeMat);
  cape.position.set(0, 1.12, -0.25);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.07, seg(6), seg(14)), M(P.cape || P.hood));
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 1.08, -0.02);

  const quiver = new THREE.Group();
  const qBody = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.5, seg(8)), M(P.belt));
  quiver.add(qBody);
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.14, 3), M(P.fletch));
    f.position.set((i - 1) * 0.045, 0.3, (i % 2) * 0.03);
    quiver.add(f);
  }
  quiver.position.set(-0.14, 0.95, -0.3);
  quiver.rotation.set(-0.25, 0, 0.45);

  body.add(torso, belt, head, cape, collar, quiver);

  // ---- Bow -----------------------------------------------------------------
  const BOW_R = 0.5;
  const ARC = Math.PI * 0.78;
  const bow = new THREE.Group(); // pivot near the grip
  const limb = new THREE.Mesh(new THREE.TorusGeometry(BOW_R, 0.035, seg(6), seg(20), ARC), M(P.bow));
  limb.rotation.z = -ARC / 2;
  const limbHolder = new THREE.Group();
  limbHolder.rotation.y = -Math.PI / 2;
  limbHolder.add(limb);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.16, seg(8)), M(P.belt));
  grip.position.z = BOW_R;
  bow.add(limbHolder, grip);

  const tipTop = new THREE.Vector3(0, BOW_R * Math.sin(ARC / 2), BOW_R * Math.cos(ARC / 2));
  const tipBot = new THREE.Vector3(0, -tipTop.y, tipTop.z);
  const stringMat = M(P.string);
  const strA = rod(stringMat, 0.012, 4);
  const strB = rod(stringMat, 0.012, 4);
  bow.add(strA, strB);

  const nocked = makeArrowMesh(S, M);
  nocked.scale.setScalar(0.9);
  bow.add(nocked);
  body.add(bow);

  // Arms: rods from the shoulders to the hands, re-aimed every frame.
  const handGeo = new THREE.SphereGeometry(0.075, seg(8), seg(6));
  const handL = new THREE.Mesh(handGeo, M(P.skin));
  const handR = new THREE.Mesh(handGeo, M(P.skin));
  const armL = rod(M(P.tunic), 0.065, seg(6));
  const armR = rod(M(P.tunic), 0.065, seg(6));
  body.add(handL, handR, armL, armR);
  const shoulderL = new THREE.Vector3(0.24, 1.0, 0.02);
  const shoulderR = new THREE.Vector3(-0.24, 1.0, 0.02);

  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  // Bow poses (body space): relaxed at the hip, raised to aim.
  const POSE = {
    rest: { pos: new THREE.Vector3(0.36, 0.72, 0.16), rot: new THREE.Euler(1.15, 0.15, -0.35) },
    aim: { pos: new THREE.Vector3(0.2, 0.98, 0.14), rot: new THREE.Euler(0, 0, -1.0) },
  };
  const qRest = new THREE.Quaternion().setFromEuler(POSE.rest.rot);
  const qAim = new THREE.Quaternion().setFromEuler(POSE.aim.rot);

  const nock = new THREE.Vector3();
  const tmpV = new THREE.Vector3();
  const st = { walk: 0, capeLift: 0, aim: 0, aimHold: 0, release: 0, draw: 0 };

  function setDraw(t, hasArrow) {
    st.draw = t;
    nocked.visible = hasArrow;
  }

  function release() {
    st.release = 1;
    st.aimHold = 0.28; // keep the bow up briefly for follow-through
  }

  const smooth = (cur, target, k, dt) => cur + (target - cur) * (1 - Math.exp(-k * dt));
  const easeInOut = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);

  const _w = new THREE.Vector3();
  const _c = new THREE.Vector3();
  const _g = new THREE.Vector3(0, -9.8, 0);
  const _wind = new THREE.Vector3();
  function simulateCape(dt, vel, rolling) {
    root.updateMatrixWorld(true);
    const pinWorld = (i, out) => out.set(capeBase[i * 3], capeBase[i * 3 + 1], capeBase[i * 3 + 2]).applyMatrix4(cape.matrixWorld);
    if (!cloth.init) {
      for (let i = 0; i < cloth.p.length; i++) {
        pinWorld(i, cloth.p[i]);
        cloth.o[i].copy(cloth.p[i]);
      }
      cloth.init = true;
    }
    // Moving through air reads as wind blowing against the motion.
    _wind.set(-(vel?.x || 0), 0, -(vel?.z || 0)).multiplyScalar(rolling ? 2.2 : 1.4);
    // A light breeze so the cape never hangs dead still.
    const bt = performance.now() * 0.001;
    _wind.x += Math.sin(bt * 1.3) * 0.6;
    _wind.z += Math.cos(bt * 0.9) * 0.6;
    const steps = 2;
    const h = dt / steps;
    // Torso collider in world space keeps the cloth outside the body.
    torso.getWorldPosition(_c);
    _c.y += 0.05;
    for (let sIdx = 0; sIdx < steps; sIdx++) {
      for (let i = 0; i < cloth.p.length; i++) {
        const row = Math.floor(i / COLS);
        if (row === 0) {
          pinWorld(i, cloth.p[i]);
          cloth.o[i].copy(cloth.p[i]);
          continue;
        }
        const p = cloth.p[i];
        const o = cloth.o[i];
        _w.subVectors(p, o).multiplyScalar(0.94); // damping
        o.copy(p);
        p.add(_w).addScaledVector(_g, h * h).addScaledVector(_wind, h * h * 4 * (row / (ROWS - 1)));
      }
      for (let it = 0; it < 4; it++) {
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            const i = r * COLS + c;
            // Rest width grows toward the hem so the cape fans out.
            if (c < COLS - 1) constrain(i, i + 1, restX * (1 + (r / (ROWS - 1)) * 0.45), r === 0, r === 0);
            if (r < ROWS - 1) constrain(i, i + COLS, restY, r === 0, false);
          }
        }
        for (let i = COLS; i < cloth.p.length; i++) {
          const p = cloth.p[i];
          _w.subVectors(p, _c);
          const d = _w.length();
          const R = 0.4;
          if (d < R && d > 1e-5) p.addScaledVector(_w, (R - d) / d);
          if (p.y < 0.05) p.y = 0.05;
        }
      }
    }
    // Write back into the cape's local space.
    const inv = _m.copy(cape.matrixWorld).invert();
    const pos = capeGeo.attributes.position;
    for (let i = 0; i < cloth.p.length; i++) {
      _w.copy(cloth.p[i]).applyMatrix4(inv);
      pos.setXYZ(i, _w.x, _w.y, _w.z);
    }
    pos.needsUpdate = true;
    capeGeo.computeVertexNormals();
    capeGeo.computeBoundingSphere();
  }
  const _m = new THREE.Matrix4();
  const _dv = new THREE.Vector3();
  function constrain(i, j, rest, pinI, pinJ) {
    const a = cloth.p[i];
    const b = cloth.p[j];
    _dv.subVectors(b, a);
    const d = _dv.length() || 1e-6;
    const diff = (d - rest) / d;
    if (pinI && pinJ) return;
    if (pinI) b.addScaledVector(_dv, -diff);
    else if (pinJ) a.addScaledVector(_dv, diff);
    else {
      a.addScaledVector(_dv, diff * 0.5);
      b.addScaledVector(_dv, -diff * 0.5);
    }
  }

  // a: { speed, vel, drawing, roll (-1 or 0..1), slide (bool), hurt (0..1), dead (seconds or -1), t }
  function animate(dt, a) {
    const t = a.t;
    const rolling = a.roll >= 0;
    st.slide = smooth(st.slide || 0, a.slide ? 1 : 0, a.slide ? 26 : 12, dt);
    const sliding = st.slide > 0.05;
    const moving = a.speed > 0.3 && !rolling && !a.slide;
    st.aimHold = Math.max(0, st.aimHold - dt);
    const aimTarget = !rolling && a.dead < 0 && (a.drawing || st.aimHold > 0) ? 1 : 0;
    st.aim = smooth(st.aim, aimTarget, aimTarget ? 22 : 9, dt);
    st.release = Math.max(0, st.release - dt * 4);

    // ---- Locomotion ----
    const cadence = 7 + a.speed * 1.0;
    if (moving) st.walk += dt * cadence;
    const ph = st.walk;
    // A footfall happens each time the stride crosses center.
    const sgn = Math.sign(Math.sin(ph));
    const stepped = moving && sgn !== 0 && sgn !== st.lastSgn;
    st.lastSgn = sgn;
    const stride = moving ? Math.min(1, a.speed / 5) : 0;
    const swing = Math.sin(ph) * 0.75 * stride;
    legL.rotation.x = smooth(legL.rotation.x, swing, 20, dt);
    legR.rotation.x = smooth(legR.rotation.x, -swing, 20, dt);
    legL.position.y = 0.42 + Math.max(0, Math.cos(ph)) * 0.05 * stride;
    legR.position.y = 0.42 + Math.max(0, -Math.cos(ph)) * 0.05 * stride;
    const bob = moving ? Math.abs(Math.sin(ph)) * 0.065 * stride : Math.sin(t * 2.2) * 0.012;
    body.position.y = bob;
    body.rotation.x = smooth(body.rotation.x, moving ? 0.1 * stride - st.release * 0.08 : -st.release * 0.06, 10, dt);
    body.rotation.z = smooth(body.rotation.z, moving ? Math.sin(ph) * 0.05 * stride : 0, 10, dt);
    // Turn side-on to the target while aiming; the head keeps looking forward.
    body.rotation.y = smooth(body.rotation.y, -0.42 * st.aim, 16, dt);
    head.rotation.y = -body.rotation.y * 0.85;
    head.rotation.x = 0.06 * st.aim + (moving ? 0 : Math.sin(t * 0.7) * 0.02);
    torso.scale.y = 1 + Math.sin(t * 2.2) * 0.012;

    // ---- Bow pose and string ----
    const k = easeInOut(Math.min(1, Math.max(0, st.aim)));
    bow.position.lerpVectors(POSE.rest.pos, POSE.aim.pos, k);
    bow.quaternion.slerpQuaternions(qRest, qAim, k);
    if (!moving && k < 0.5) bow.position.y += Math.sin(t * 2.2) * 0.01;
    if (moving && k < 0.5) bow.rotation.x += Math.sin(ph) * 0.12 * stride;
    bow.position.z += st.release * 0.07; // kick forward on release
    const e = 1 - Math.pow(1 - st.draw, 2);
    nock.set(0, 0, tipTop.z - e * 0.5);
    // String twang after release.
    nock.z += Math.sin(t * 70) * st.release * st.release * 0.06;
    placeRod(strA, tipTop, nock);
    placeRod(strB, tipBot, nock);
    nocked.position.set(0, st.draw >= 1 ? Math.sin(t * 50) * 0.006 : 0, nock.z + 0.44);

    // ---- Hands and arms ----
    bow.updateMatrix();
    handL.position.set(0, 0, BOW_R - 0.02).applyMatrix4(bow.matrix);
    const restR = tmpV.set(-0.34, 0.66 + (moving ? Math.max(0, -Math.sin(ph)) * 0.05 : 0), 0.06 + (moving ? -swing * 0.25 : 0));
    const drawR = nock.clone().applyMatrix4(bow.matrix);
    handR.position.lerpVectors(restR, drawR, k);
    placeRod(armL, shoulderL, handL.position);
    placeRod(armR, shoulderR, handR.position);

    // ---- Whole-body actions on the rig ----
    let rx = 0;
    let ry = PIVOT_Y;
    let tuck = 0;
    if (rolling) {
      const r = a.roll;
      rx = Math.PI * 2 * easeInOut(r);
      tuck = Math.sin(Math.PI * r);
      ry = PIVOT_Y - tuck * 0.22;
    } else if (a.dead >= 0) {
      const d = Math.min(1, a.dead / 0.7);
      const f = d < 0.4 ? d / 0.4 : 1;
      rx = -1.45 * (1 - Math.pow(1 - f, 3));
      ry = PIVOT_Y - 0.45 * f;
      tuck = d < 0.4 ? 0.3 * Math.sin((d / 0.4) * Math.PI) : 0;
    } else {
      rx = -0.38 * a.hurt;
      if (sliding) {
        // Baseball slide: drop low, lean back, lead leg out, trail leg folded.
        rx -= 0.32 * st.slide;
        ry = PIVOT_Y - 0.26 * st.slide;
      }
    }
    rig.rotation.x = rx;
    rig.position.y = ry;
    inner.scale.set(1 + tuck * 0.08, 1 - tuck * 0.28, 1 + tuck * 0.08);
    if (tuck > 0) {
      legL.rotation.x = legR.rotation.x = -1.4 * tuck;
    } else if (sliding) {
      legL.rotation.x = -1.25 * st.slide;
      legR.rotation.x = 0.7 * st.slide;
    }

    // ---- Cape (verlet cloth) ----
    simulateCape(Math.min(dt, 1 / 30), a.vel, rolling);

    return stepped;
  }

  return { root, bow, setDraw, release, animate };
}
