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
  const capeGeo = new THREE.PlaneGeometry(CAPE_W, CAPE_H, 6, 8);
  capeGeo.translate(0, -CAPE_H / 2, 0);
  const capeBase = capeGeo.attributes.position.array.slice();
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

  // a: { speed, drawing, roll (-1 or 0..1), hurt (0..1), dead (seconds or -1), t }
  function animate(dt, a) {
    const t = a.t;
    const rolling = a.roll >= 0;
    const moving = a.speed > 0.3 && !rolling;
    st.aimHold = Math.max(0, st.aimHold - dt);
    const aimTarget = !rolling && a.dead < 0 && (a.drawing || st.aimHold > 0) ? 1 : 0;
    st.aim = smooth(st.aim, aimTarget, aimTarget ? 22 : 9, dt);
    st.release = Math.max(0, st.release - dt * 4);

    // ---- Locomotion ----
    const cadence = 7 + a.speed * 1.0;
    if (moving) st.walk += dt * cadence;
    const ph = st.walk;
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
    }
    rig.rotation.x = rx;
    rig.position.y = ry;
    inner.scale.set(1 + tuck * 0.08, 1 - tuck * 0.28, 1 + tuck * 0.08);
    if (tuck > 0) {
      legL.rotation.x = legR.rotation.x = -1.4 * tuck;
    }

    // ---- Cape ----
    const capeTarget = rolling ? 1.2 : moving ? 0.5 + Math.min(a.speed, 12) * 0.03 : 0.08 + a.hurt * 0.4;
    st.capeLift = smooth(st.capeLift, capeTarget, 6, dt);
    const p = capeGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const bx = capeBase[i * 3];
      const by = capeBase[i * 3 + 1];
      const v = -by / CAPE_H;
      const flare = 1 + v * 0.45;
      const wave = Math.sin(t * (moving ? 11 : 2.2) - v * 4 + bx * 5) * (moving ? 0.07 : 0.025) * v;
      const lift = st.capeLift * v * v;
      p.setXYZ(i, bx * flare, by * Math.cos(lift) + wave * 0.3, -Math.sin(lift) * v * CAPE_H * 0.9 - v * 0.05 + wave);
    }
    p.needsUpdate = true;
    capeGeo.computeVertexNormals();
  }

  return { root, bow, setDraw, release, animate };
}
