import * as THREE from 'three';

// One wind field for the whole glade. Grass, bushes, tree crowns, falling leaves
// and cloud shadows all read it, so a gust front that crosses the grass reaches
// the trees a moment later and the clouds drift the same way.
//
// The field is built from sines only (no hash noise), so the JavaScript mirror
// `windAt(x, z)` returns the same value the shaders compute on the GPU.
//
//   GPU:  shader.vertexShader = WIND_GLSL + ...; bindWind(shader) in onBeforeCompile,
//         then `windAt(worldXZ)` (about 0 to 2) and `windGustAt(worldXZ)` (0 to 1).
//   CPU:  windAt(x, z), windGustAt(x, z), WIND.uWindDir.value.
//   Loop: updateWind(dt, t) once per frame, before anything that reads it.

// Feel values, shown in the tuning panel (Atmosphere, Wind).
export const WIND_TUNE = {
  strength: 1, // steady breeze
  gustiness: 1, // how hard the occasional gusts hit
  bandSpeed: 7.6, // metres per second that gust fronts travel
  sheen: 0.55, // how much grass tips brighten as a front passes (what you see from above)
};

// What the moment does to the wind on top of the feel values: the forest goes still
// before a guardian and blows hard while one lives (src/mood.js). 1 changes nothing.
export const WIND_MOOD = { strength: 1, gust: 1 };

export const WIND = {
  uWindTime: { value: 0 },
  uWindDir: { value: new THREE.Vector2(0.8, 0.6).normalize() },
  uWindStr: { value: 1 },
  uGust: { value: 0 },
  // x: band phase (radians), y: sheen amount.
  uWindBand: { value: new THREE.Vector2(0, WIND_TUNE.sheen) },
};

const BAND_K = 0.21; // radians per metre: one gust front every 30 m

export const WIND_GLSL = /* glsl */ `
uniform float uWindTime;
uniform vec2 uWindDir;
uniform float uWindStr;
uniform float uGust;
uniform vec2 uWindBand;
// Slow patches of stronger and weaker air, drifting downwind.
float windPatch(vec2 p) {
  vec2 a = vec2(uWindDir.x * 0.8 - uWindDir.y * 0.6, uWindDir.x * 0.6 + uWindDir.y * 0.8);
  vec2 b = vec2(uWindDir.x * 0.6 + uWindDir.y * 0.8, uWindDir.y * 0.6 - uWindDir.x * 0.8);
  return 0.5 + 0.27 * sin(dot(p, a) * 0.37 - uWindTime * 0.9) + 0.23 * sin(dot(p, b) * 0.53 - uWindTime * 0.6 + 1.7);
}
// A narrow front that travels downwind: the visible wave in the grass.
float windBand(vec2 p) {
  float s = 0.5 + 0.5 * sin(dot(p, uWindDir) * ${BAND_K} - uWindBand.x);
  float s2 = s * s;
  return s2 * s2 * s;
}
float windGustAt(vec2 p) { return windBand(p) * (0.35 + uGust * 0.65); }
float windAt(vec2 p) {
  return (0.25 + 0.75 * windPatch(p)) * uWindStr + windBand(p) * (0.35 + uGust * 1.4) + uGust * 0.6;
}
`;

export function bindWind(shader) {
  Object.assign(shader.uniforms, WIND);
  return shader;
}

// ---- CPU mirror ---------------------------------------------------------------
const patch = (x, z) => {
  const d = WIND.uWindDir.value;
  const ax = d.x * 0.8 - d.y * 0.6;
  const az = d.x * 0.6 + d.y * 0.8;
  const bx = d.x * 0.6 + d.y * 0.8;
  const bz = d.y * 0.6 - d.x * 0.8;
  const t = WIND.uWindTime.value;
  return 0.5 + 0.27 * Math.sin((x * ax + z * az) * 0.37 - t * 0.9) + 0.23 * Math.sin((x * bx + z * bz) * 0.53 - t * 0.6 + 1.7);
};
const band = (x, z) => {
  const d = WIND.uWindDir.value;
  return (0.5 + 0.5 * Math.sin((x * d.x + z * d.y) * BAND_K - WIND.uWindBand.value.x)) ** 5;
};
export const windGustAt = (x, z) => band(x, z) * (0.35 + WIND.uGust.value * 0.65);
export function windAt(x, z) {
  const g = WIND.uGust.value;
  return (0.25 + 0.75 * patch(x, z)) * WIND.uWindStr.value + band(x, z) * (0.35 + g * 1.4) + g * 0.6;
}

// ---- Gust cycle and slow veering ----------------------------------------------
// Deterministic (its own small generator), so a seeded bot run sees the same wind.
let seed = 0x9e3779b9;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
let gustT = 4 + rnd() * 6;
let gustPhase = 0;
const smooth = (a, b, x) => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

export function updateWind(dt, t) {
  WIND.uWindTime.value = t;
  // Occasional gusts: ramp up, hold, decay.
  let gust = 0;
  gustT -= dt;
  if (gustT <= 0 && gustPhase === 0) gustPhase = 0.0001;
  if (gustPhase > 0) {
    gustPhase += dt;
    gust = gustPhase < 1.2 ? smooth(0, 1.2, gustPhase) : Math.max(0, 1 - (gustPhase - 2.2) / 1.8);
    if (gustPhase > 4) {
      gustPhase = 0;
      gust = 0;
      gustT = 7 + rnd() * 9;
    }
  }
  WIND.uGust.value = gust * WIND_TUNE.gustiness * WIND_MOOD.gust;
  WIND.uWindStr.value = WIND_TUNE.strength * WIND_MOOD.strength;
  const a = 0.65 + Math.sin(t * 0.05) * 0.4;
  WIND.uWindDir.value.set(Math.cos(a), Math.sin(a));
  WIND.uWindBand.value.x = t * WIND_TUNE.bandSpeed * BAND_K;
  WIND.uWindBand.value.y = WIND_TUNE.sheen;
}
