// Smooth first frames. The graphics card builds a shader the first time a material is
// drawn, and takes in a model's vertices the first time the model is drawn. Left alone,
// that work lands on the frames a new player watches most closely: the moment the run
// begins (health bars, the party, the practice target), the first creature of each kind,
// the first thorn. On Windows a single shader can take tens of milliseconds.
//
// So all of it is paid once, behind the black veil the game opens on: one frame is drawn
// through the real render path with everything shown that is normally hidden, with one
// of each creature standing in the glade, and with nothing left out for being off
// screen. Then everything is put back. Nobody sees that frame.
//
// It runs when the title shot runs (a real visit). Tools that skip the title skip it too,
// so bot runs and stills are unchanged; `?warm=1` forces it and `?warm=0` turns it off.

import { createEnemy, makeThornMesh, ENEMY_TYPES } from './enemies.js';
import { makeTarget } from './flow.js';

export const PREWARM = { ms: 0, programs: 0, shown: 0 };

// One of everything that walks into the glade later: each creature and guardian, a
// thorn, both practice targets. Built the way spawnEnemy leaves them (creatures take no
// cast shadow, which is its own shader).
export function guests(S, M) {
  const out = [];
  for (const id of Object.keys(ENEMY_TYPES)) {
    const e = createEnemy(S, M, id);
    if (!e) continue;
    e.group.traverse((o) => o.isMesh && (o.receiveShadow = false));
    out.push(e.group);
  }
  out.push(makeThornMesh(S, M));
  for (const guard of [false, true]) {
    const t = makeTarget(S, { guard }).group;
    t.traverse((o) => o.isMesh && (o.receiveShadow = false));
    out.push(t);
  }
  return out;
}

// roots: every scene the frame is made of (the glade, the health bar overlay).
// extras(): models that do not exist yet but will (creatures, a thorn); they are put in
//   the first root for the one frame and never shown again.
// render(): draws one frame the way play does.
// renderer: only read, for the count in PREWARM.
export function prewarm({ roots, extras, render, renderer }) {
  const t0 = performance.now();
  const before = renderer ? renderer.info.programs.length : 0;
  const hidden = [];
  const culled = [];
  let guests = [];
  try {
    guests = extras ? extras() : [];
    for (const g of guests) roots[0].add(g);
    for (const root of roots) {
      root.traverse((o) => {
        if (!o.visible) {
          hidden.push(o);
          o.visible = true;
        }
        // Off screen is still warmed: the camera turns and the hunter walks.
        if (o.frustumCulled) {
          culled.push(o);
          o.frustumCulled = false;
        }
      });
    }
    // Twice: the first frame a renderer ever draws builds its shadow shaders before it
    // has counted the lights, and the second frame builds them again with the count.
    render();
    render();
  } catch (err) {
    // A warm-up that fails must never stop the game: the cost is only a hitch later.
    console.warn('prewarm skipped:', err);
  } finally {
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
    for (const g of guests) g.removeFromParent();
  }
  PREWARM.ms = performance.now() - t0;
  PREWARM.programs = renderer ? renderer.info.programs.length - before : 0;
  PREWARM.shown = hidden.length;
  // The guests are kept: a material that is thrown away takes its shader with it.
  PREWARM.guests = guests;
  return PREWARM;
}
