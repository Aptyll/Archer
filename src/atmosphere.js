import * as THREE from 'three';

// The glade's light and air: one strong warm sun, low in the sky, with soft
// shadows and a cool fill from the sky, so warm light and cool shade give the
// scene depth and a clear mood (Noah, 6 December).
//
// Everything here is a feel value. ATMO is shown in the tuning panel
// (Atmosphere), and `apply()` pushes it to the lights, so sliders work live.

export const ATMO = {
  // Sun: the one key light.
  sunElevation: 35, // degrees above the horizon: lower means longer shadows
  sunAzimuth: 34, // degrees: 0 comes from screen left, 90 from the top of the screen
  sunColor: '#ffd490', // pale gold. Kept away from orange-red, which means danger
  sunPower: 2.6,
  shadowSoft: 7, // penumbra width in shadow-map texels
  // Fill: sky light that colors the shade.
  skyColor: '#a4bcff',
  groundColor: '#6a6aa0',
  fillPower: 1.05,
  // Grade: how far sunlit gold and blue shade are pushed apart on screen.
  splitTone: 0.8,
};

// Stills and comparisons: ?atmo=sunElevation:50,sunColor:ffffff overrides any value.
for (const pair of (new URLSearchParams(location.search).get('atmo') || '').split(',')) {
  const [k, v] = pair.split(':');
  if (!(k in ATMO)) continue;
  ATMO[k] = typeof ATMO[k] === 'number' ? parseFloat(v) : '#' + v.replace('#', '');
}

// The camera looks from yaw 45 degrees. Screen right and screen up on the ground:
const RIGHT = new THREE.Vector3(Math.SQRT1_2, 0, -Math.SQRT1_2);
const UP = new THREE.Vector3(-Math.SQRT1_2, 0, -Math.SQRT1_2);

// Soft shadows: three's PCF filter takes 5 samples, which turns to grain once the
// penumbra is wide. The glade's sun wants a wide, clean penumbra, so the filter is
// swapped for 12 samples on the same disk. Applied once, before any material compiles.
let filterPatched = false;
function patchShadowFilter() {
  if (filterPatched) return;
  filterPatched = true;
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  const a = chunk.indexOf('shadow = (', chunk.indexOf('float getShadow( sampler2DShadow shadowMap'));
  const b = chunk.indexOf(') * 0.2;', a);
  if (a < 0 || b < 0) return; // three changed its filter: keep the stock one
  const taps = Array.from({ length: 12 }, (_, i) => `texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( ${i}, 12, phi ) * radius, shadowCoord.z ) )`);
  THREE.ShaderChunk.shadowmap_pars_fragment = chunk.slice(0, a) + `shadow = ( ${taps.join(' + ')} ) / 12.0;` + chunk.slice(b + ') * 0.2;'.length);
}

export function createAtmosphere(scene, post) {
  patchShadowFilter();
  const hemi = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -34;
  sc.right = sc.top = 34;
  sc.near = 1;
  sc.far = 140;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  scene.add(hemi, sun, sun.target);

  const sunDir = new THREE.Vector3();
  function apply() {
    const el = THREE.MathUtils.degToRad(ATMO.sunElevation);
    const az = THREE.MathUtils.degToRad(ATMO.sunAzimuth);
    sunDir
      .copy(RIGHT)
      .multiplyScalar(-Math.cos(az))
      .addScaledVector(UP, Math.sin(az))
      .multiplyScalar(Math.cos(el));
    sunDir.y = Math.sin(el);
    sun.position.copy(sunDir).multiplyScalar(60);
    sun.color.set(ATMO.sunColor);
    sun.intensity = ATMO.sunPower;
    sun.shadow.radius = ATMO.shadowSoft;
    hemi.color.set(ATMO.skyColor);
    hemi.groundColor.set(ATMO.groundColor);
    hemi.intensity = ATMO.fillPower;
    if (post) post.material.uniforms.splitTone.value = ATMO.splitTone;
  }
  apply();

  return {
    sun,
    hemi,
    sunDir,
    apply,
    // Tuning panel folder.
    gui(root) {
      const f = root.addFolder('Atmosphere');
      const live = (c) => c.onChange(apply);
      live(f.add(ATMO, 'sunElevation', 12, 80, 1));
      live(f.add(ATMO, 'sunAzimuth', -60, 150, 1));
      live(f.addColor(ATMO, 'sunColor'));
      live(f.add(ATMO, 'sunPower', 0.5, 5, 0.05));
      live(f.add(ATMO, 'shadowSoft', 0, 12, 0.25));
      live(f.addColor(ATMO, 'skyColor'));
      live(f.addColor(ATMO, 'groundColor'));
      live(f.add(ATMO, 'fillPower', 0.2, 1.6, 0.02));
      live(f.add(ATMO, 'splitTone', 0, 1, 0.02));
      return f;
    },
  };
}
