import * as THREE from 'three';
import { WIND } from './wind.js';
import { QUALITY } from './quality.js';
import { GLADE_R } from './layout.js';
import { SHADOW, patchShadowShaders, createSunShadow } from './shadows.js';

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
  // Rim shade: the forest's shadow at the glade's edge is painted, not cast, so
  // tall trees and a low sun do not put the fighting ground in the dark.
  rimShade: 0.9, // 0 turns it off
  rimStart: GLADE_R - 4.5, // metres from the centre where the shade begins (4.5 m inside the tree line)
  rimWidth: 4.5, // metres over which it deepens
  rimReach: 3, // how much further the shade reaches in on the sun's side
  rimDapple: 0.7, // pools of sun inside the shade
  rimColor: '#93a8dc',
  // Soft bloom: only light brighter than sunlit white glows (eyes, fireflies, shots).
  bloom: 0.55, // 0 turns it off
  bloomThreshold: 1.0,
  // Cloud shadows drifting over the ground, downwind.
  cloudShade: 0.6, // 0 turns them off
  cloudSize: 30, // metres across one cloud
  cloudCover: 0.38, // share of the ground in shadow
  cloudSoft: 0.07, // edge softness
  cloudSpeed: 1.3, // metres per second
  cloudColor: '#aebfe6', // what a cloud shadow multiplies the ground by
};

// Stills and comparisons: ?atmo=sunElevation:50,sunColor:ffffff overrides any value.
// The keys set this way are listed in ATMO_FIXED: nothing that moves the light (the
// time of day, src/mood.js) touches them, so a still shows what its address asked for.
export const ATMO_FIXED = new Set();
for (const pair of (new URLSearchParams(location.search).get('atmo') || '').split(',')) {
  const [k, v] = pair.split(':');
  if (!(k in ATMO)) continue;
  ATMO_FIXED.add(k);
  ATMO[k] = typeof ATMO[k] === 'number' ? parseFloat(v) : '#' + v.replace('#', '');
}

// The split tone's two ends: what sunlit and shaded areas are multiplied by on screen.
// The afternoon's pair; other times of day bring their own (src/mood.js).
export const TONE = { warm: [1.09, 1.01, 0.86], cool: [0.92, 0.99, 1.09] };

// The camera looks from yaw 45 degrees. Screen right and screen up on the ground:
const RIGHT = new THREE.Vector3(Math.SQRT1_2, 0, -Math.SQRT1_2);
const UP = new THREE.Vector3(-Math.SQRT1_2, 0, -Math.SQRT1_2);

// A tileable cloud field: two channels of fractal value noise, made once.
function noiseTexture(size = 256) {
  const data = new Uint8Array(size * size * 4);
  const lattice = (period, seed) => {
    const v = new Float32Array(period * period);
    let s = seed;
    for (let i = 0; i < v.length; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) | 0;
      v[i] = (s >>> 8) / 16777216;
    }
    return (x, y) => {
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const fx = x - xi;
      const fy = y - yi;
      const ux = fx * fx * (3 - 2 * fx);
      const uy = fy * fy * (3 - 2 * fy);
      const at = (i, j) => v[(((j % period) + period) % period) * period + (((i % period) + period) % period)];
      return (at(xi, yi) * (1 - ux) + at(xi + 1, yi) * ux) * (1 - uy) + (at(xi, yi + 1) * (1 - ux) + at(xi + 1, yi + 1) * ux) * uy;
    };
  };
  for (let ch = 0; ch < 2; ch++) {
    const octaves = [4, 8, 16, 32].map((p, i) => [lattice(p, 977 + ch * 131 + i * 17), p, 0.5 ** i]);
    const norm = octaves.reduce((n, o) => n + o[2], 0);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        let n = 0;
        for (const [f, p, a] of octaves) n += f((x / size) * p, (y / size) * p) * a;
        data[(y * size + x) * 4 + ch] = Math.round(Math.min(1, Math.max(0, (n / norm - 0.5) * 1.7 + 0.5)) * 255);
      }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createAtmosphere(scene, post) {
  // Soft shadows: 12 samples on a disk, and the work that saves them (src/shadows.js).
  SHADOW.taps = QUALITY.shadowTaps; // 12 on desktop, fewer on phones
  patchShadowShaders();
  const hemi = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.set(QUALITY.shadowMap, QUALITY.shadowMap);
  if (!QUALITY.bloom) ATMO.bloom = 0;
  const sc = sun.shadow.camera;
  // Covers the glade and the first rows of the forest, whatever the arena's size.
  sc.left = sc.bottom = -(GLADE_R + 17);
  sc.right = sc.top = GLADE_R + 17;
  sc.near = 1;
  sc.far = 140;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  scene.add(hemi, sun, sun.target);
  // From here on src/shadows.js draws the shadow map: only the part of it the
  // view can see, on the same texel grid. The bounds and the map size set above
  // stay the authority for how sharp the shadow is.
  const sunShadow = createSunShadow(scene, sun);

  const sunDir = new THREE.Vector3();
  let dappleT = 0;
  // `v` is what to show: ATMO itself, or ATMO as the moment has changed it
  // (src/mood.js: the time of day, the hush before a guardian, the calm after a wave).
  let shown = ATMO;
  function apply(v = shown) {
    shown = v;
    const ATMO = v; // every line below reads the values to show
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
    // shadowSoft is in texels of the 4096 map; a smaller map keeps the same width on the ground.
    sun.shadow.radius = (ATMO.shadowSoft * QUALITY.shadowMap) / 4096;
    hemi.color.set(ATMO.skyColor);
    hemi.groundColor.set(ATMO.groundColor);
    hemi.intensity = ATMO.fillPower;
    if (!post) return;
    const u = post.material.uniforms;
    u.splitTone.value = ATMO.splitTone;
    u.toneWarm.value.fromArray(ATMO.toneWarm || TONE.warm);
    u.toneCool.value.fromArray(ATMO.toneCool || TONE.cool);
    u.bloom.value = ATMO.bloom;
    post.bloomMat.uniforms.threshold.value = ATMO.bloomThreshold;
    u.cloudAmt.value = ATMO.cloudShade;
    u.cloudScale.value = 1 / ATMO.cloudSize;
    // Threshold on the noise: the field is roughly uniform, so cover maps straight to it.
    u.cloudCover.value = 1 - ATMO.cloudCover;
    u.cloudSoft.value = ATMO.cloudSoft;
    u.cloudTint.value.set(ATMO.cloudColor);
    u.sunSlide.value.set(sunDir.x / sunDir.y, sunDir.z / sunDir.y);
    u.rimAmt.value = ATMO.rimShade;
    u.rim.value.set(ATMO.rimStart, ATMO.rimWidth, ATMO.rimDapple);
    u.rimTint.value.set(ATMO.rimColor);
    // Shift the shade's circle away from the sun, so it reaches in on the sun's side.
    const flat = Math.hypot(sunDir.x, sunDir.z) || 1;
    u.rimCentre.value.set((-sunDir.x / flat) * ATMO.rimReach, (-sunDir.z / flat) * ATMO.rimReach);
  }
  if (post) post.material.uniforms.tNoise.value = noiseTexture();
  apply();

  return {
    sun,
    hemi,
    sunDir,
    sunShadow,
    apply,
    // Clouds and the mist on the fog's edge drift downwind. Once per frame.
    update(dt) {
      if (!post) return;
      const u = post.material.uniforms;
      const d = WIND.uWindDir.value;
      const k = (shown.cloudSpeed * dt) / shown.cloudSize;
      u.cloudOff.value.x -= d.x * k;
      u.cloudOff.value.y -= d.y * k;
      u.fogDrift.value.x -= d.x * dt * 0.02;
      u.fogDrift.value.y -= d.y * dt * 0.02;
      // Dapples sway a little with the crowns above them.
      dappleT += dt * (0.5 + WIND.uGust.value);
      u.dappleOff.value.set(Math.sin(dappleT * 0.7) * 0.006, Math.cos(dappleT * 0.53) * 0.006);
    },
    // Tuning panel folder.
    gui(root) {
      const f = root.addFolder('Atmosphere');
      const live = (c) => c.onChange(() => apply());
      live(f.add(ATMO, 'sunElevation', 12, 80, 1));
      live(f.add(ATMO, 'sunAzimuth', -60, 150, 1));
      live(f.addColor(ATMO, 'sunColor'));
      live(f.add(ATMO, 'sunPower', 0.5, 5, 0.05));
      live(f.add(ATMO, 'shadowSoft', 0, 12, 0.25));
      live(f.addColor(ATMO, 'skyColor'));
      live(f.addColor(ATMO, 'groundColor'));
      live(f.add(ATMO, 'fillPower', 0.2, 1.6, 0.02));
      live(f.add(ATMO, 'splitTone', 0, 1, 0.02));
      live(f.add(ATMO, 'rimShade', 0, 1, 0.02));
      live(f.add(ATMO, 'rimStart', 6, GLADE_R + 3, 0.25));
      live(f.add(ATMO, 'rimWidth', 0.5, 10, 0.25));
      live(f.add(ATMO, 'rimReach', 0, 8, 0.25));
      live(f.add(ATMO, 'rimDapple', 0, 1, 0.02));
      live(f.addColor(ATMO, 'rimColor'));
      live(f.add(ATMO, 'bloom', 0, 2, 0.05));
      live(f.add(ATMO, 'bloomThreshold', 0.5, 2, 0.02));
      live(f.add(ATMO, 'cloudShade', 0, 1, 0.02));
      live(f.add(ATMO, 'cloudSize', 8, 80, 1));
      live(f.add(ATMO, 'cloudCover', 0, 1, 0.02));
      live(f.add(ATMO, 'cloudSoft', 0.01, 0.3, 0.01));
      f.add(ATMO, 'cloudSpeed', 0, 6, 0.1);
      live(f.addColor(ATMO, 'cloudColor'));
      return f;
    },
  };
}
