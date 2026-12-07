// The hunter's light. The hunter wears green on green grass and the camera looks down on a
// hood, so in a cloud's shadow or under the trees the one figure the player steers was the
// darkest thing on screen. Three small things keep the eye on the hunter:
//   - a break in the clouds walks with each hunter: within a few metres the cloud shadow
//     and the forest's painted shade are lifted, and the ground is a touch brighter;
//   - hunters take no cast shade (the rule creatures already have: what matters reads at
//     full brightness), their own shadow on the ground stays;
//   - nothing else changes: no ring, no glow on the model, no new colour.
// Values in HERO (tuning panel: Hunter's light).
import { onLoadoutChange } from './loadout.js';

export const HERO = {
  on: true,
  radius: 1.6, // metres of full light around the hunter
  soft: 3.2, // metres over which it fades into the shade
  lift: 0.85, // how much of the shade is lifted (1 = all)
  glow: 0.06, // extra brightness at the centre
  shade: false, // true: hunters take cast shade like the scenery
};

export function createHeroPop({ post, hunters }) {
  const u = post.material.uniforms;
  let shadeWas = null;
  let count = 0;
  let dirty = true;
  // A new outfit is new meshes: they take the rule again on the next frame.
  onLoadoutChange(() => (dirty = true));
  return {
    // Once per drawn frame, before the picture is composed.
    update() {
      const a = hunters[0];
      const b = hunters[1] || a;
      u.heroAt.value.set(a.pos.x, a.pos.z, b.pos.x, b.pos.z);
      u.hero.value.set(HERO.radius, Math.max(0.01, HERO.soft), HERO.on ? HERO.lift : 0, HERO.on ? HERO.glow : 0);
      const shade = HERO.shade || !HERO.on;
      if (dirty || shade !== shadeWas || hunters.length !== count) {
        dirty = false;
        shadeWas = shade;
        count = hunters.length;
        for (const h of hunters) h.rig.root.traverse((o) => o.isMesh && (o.receiveShadow = shade));
      }
    },
    gui(gui) {
      const f = gui.addFolder("Hunter's light");
      f.add(HERO, 'on');
      f.add(HERO, 'radius', 0, 6, 0.1);
      f.add(HERO, 'soft', 0, 8, 0.1);
      f.add(HERO, 'lift', 0, 1, 0.01);
      f.add(HERO, 'glow', 0, 0.3, 0.01);
      f.add(HERO, 'shade').name('takes cast shade');
      f.close();
      return f;
    },
  };
}
