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
  const root = new THREE.Group();
  const body = new THREE.Group(); // bobs and leans
  root.add(body);

  // Legs pivot at the hip.
  const legGeo = new THREE.CapsuleGeometry(0.1, 0.22, seg(4), seg(8));
  legGeo.translate(0, -0.2, 0);
  const legL = new THREE.Mesh(legGeo, M(P.boots));
  const legR = new THREE.Mesh(legGeo, M(P.boots));
  legL.position.set(0.13, 0.42, 0);
  legR.position.set(-0.13, 0.42, 0);
  root.add(legL, legR);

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
  // Collar where the cape meets the hood.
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
  const bow = new THREE.Group(); // pivot at the grip area
  bow.position.set(0.2, 0.95, 0.12);
  bow.rotation.z = -1.0; // canted so the curve reads from the high camera
  const limb = new THREE.Mesh(new THREE.TorusGeometry(BOW_R, 0.035, seg(6), seg(20), ARC), M(P.bow));
  limb.rotation.z = -ARC / 2; // centered on +X
  const limbHolder = new THREE.Group();
  limbHolder.rotation.y = -Math.PI / 2; // +X -> +Z (forward)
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

  const handGeo = new THREE.SphereGeometry(0.075, seg(8), seg(6));
  const handL = new THREE.Mesh(handGeo, M(P.skin));
  handL.position.z = BOW_R - 0.02;
  const handR = new THREE.Mesh(handGeo, M(P.skin));
  bow.add(handL, handR);
  body.add(bow);

  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  const nock = new THREE.Vector3();
  let walk = 0;
  let capeLift = 0;

  function setDraw(t, hasArrow) {
    // String pulls back from rest to about 0.45 behind the grip line.
    const e = 1 - Math.pow(1 - t, 2);
    nock.set(0, 0, tipTop.z - e * 0.5);
    placeRod(strA, tipTop, nock);
    placeRod(strB, tipBot, nock);
    handR.position.copy(nock);
    nocked.visible = hasArrow;
    nocked.position.set(0, 0, nock.z + 0.44);
    // Slight trembling at full draw.
    if (t >= 1) nocked.position.y = Math.sin(performance.now() * 0.05) * 0.008;
    bow.position.z = 0.12 - e * 0.04;
  }
  setDraw(0, false);

  function animate(dt, speed, drawing, t) {
    const moving = speed > 0.3;
    walk += dt * (moving ? 6 + speed * 1.2 : 0);
    const sw = moving ? Math.sin(walk) * 0.7 : 0;
    legL.rotation.x += (sw - legL.rotation.x) * Math.min(1, dt * 18);
    legR.rotation.x += (-sw - legR.rotation.x) * Math.min(1, dt * 18);
    const bob = moving ? Math.abs(Math.sin(walk)) * 0.07 : Math.sin(t * 2.2) * 0.012;
    body.position.y = bob;
    const lean = moving ? 0.12 : 0;
    body.rotation.x += (lean - body.rotation.x) * Math.min(1, dt * 8);
    // Cape: lifts behind when moving, ripples along its length.
    capeLift += ((moving ? 0.55 + Math.min(speed, 12) * 0.03 : 0.08) - capeLift) * Math.min(1, dt * 5);
    const p = capeGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const bx = capeBase[i * 3];
      const by = capeBase[i * 3 + 1];
      const v = -by / CAPE_H; // 0 at the shoulders, 1 at the hem
      const flare = 1 + v * 0.45;
      const wave = Math.sin(t * (moving ? 11 : 2.2) - v * 4 + bx * 5) * (moving ? 0.07 : 0.025) * v;
      const lift = capeLift * v * v;
      p.setXYZ(i, bx * flare, by * Math.cos(lift) + wave * 0.3, -Math.sin(lift) * v * CAPE_H * 0.9 - v * 0.05 + wave);
    }
    p.needsUpdate = true;
    capeGeo.computeVertexNormals();
    head.rotation.x = drawing ? 0.08 : 0;
  }

  return { root, bow, setDraw, animate };
}
