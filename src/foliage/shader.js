import * as THREE from 'three';

// Shared GPU state for every foliage material: wind, things that push plants
// aside (movers), radial ripples (impulses), and the camera direction used to
// fade tall plants that would hide a character.
export const MAX_MOVERS = 24;
export const MAX_IMPULSES = 12;

export function createFoliageUniforms() {
  return {
    uTime: { value: 0 },
    uWindDir: { value: new THREE.Vector2(0.8, 0.6).normalize() },
    uWindStr: { value: 1 },
    uGust: { value: 0 },
    uMovers: { value: Array.from({ length: MAX_MOVERS }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uMoverCount: { value: 0 },
    uImpulses: { value: Array.from({ length: MAX_IMPULSES }, () => new THREE.Vector4(0, 0, -99, 0)) },
    uCamDir: { value: new THREE.Vector3(0.4, 0.82, 0.4).normalize() },
  };
}

const GLSL_NOISE = /* glsl */ `
float folHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float folNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(folHash(i), folHash(i + vec2(1.0, 0.0)), u.x), mix(folHash(i + vec2(0.0, 1.0)), folHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
`;

const COMMON = /* glsl */ `
uniform float uTime;
uniform vec2 uWindDir;
uniform float uWindStr;
uniform float uGust;
uniform vec4 uMovers[${MAX_MOVERS}];
uniform int uMoverCount;
uniform vec4 uImpulses[${MAX_IMPULSES}];
uniform vec3 uCamDir;
uniform float uSway;
uniform float uBend;
uniform float uFlatten;
uniform float uAO;
uniform vec3 uTipTint;
uniform float uTipAmt;
uniform float uFadeMin;
varying float vTip;
varying vec3 vFolW;
${GLSL_NOISE}
`;

// Runs in object space after <begin_vertex>. Offsets are computed in world
// space around the instance origin, then mapped back into the instance's frame.
const VERTEX = /* glsl */ `
  mat4 folM = modelMatrix;
  #ifdef USE_INSTANCING
    folM = modelMatrix * instanceMatrix;
  #endif
  vec2 folBase = (folM * vec4(0.0, 0.0, 0.0, 1.0)).xz;
  #ifdef FOL_SHRINK
  {
    // Whole plant sinks down while a character is close to it or behind it,
    // so it never hides them and never shows a half-cut shell.
    float shrink = 0.0;
    vec3 folC = vec3(folBase.x, 0.5, folBase.y);
    for (int i = 0; i < ${MAX_MOVERS}; i++) {
      if (i >= uMoverCount) break;
      vec4 m = uMovers[i];
      if (m.w < 0.9) continue;
      float rad = m.z * 0.75 + 0.25;
      vec3 v = folC - vec3(m.x, max(0.45, rad), m.y);
      float along = dot(v, uCamDir);
      float perp = length(v - uCamDir * along);
      float behind = (1.0 - smoothstep(rad + 0.7, rad + 1.5, perp)) * smoothstep(-0.8, 0.2, along);
      float near = 1.0 - smoothstep(rad + 0.6, rad + 1.3, length(v.xz));
      shrink = max(shrink, max(behind, near));
    }
    transformed.y *= 1.0 - shrink * 0.78;
    transformed.xz *= 1.0 - shrink * 0.25;
  }
  #endif
  vec3 folW = (folM * vec4(transformed, 1.0)).xyz;
  float folH = aTip;
  float folK = folH * folH;
  vec3 folOff = vec3(0.0);

  // Wind: scrolling noise, a travelling gust band, and a fast flutter.
  float wn = folNoise(folBase * 0.16 - uWindDir * uTime * 0.55);
  float band = pow(0.5 + 0.5 * sin(dot(folBase, uWindDir) * 0.21 - uTime * 1.6), 5.0);
  float wind = (0.25 + 0.75 * wn) * uWindStr + band * (0.35 + uGust * 1.4) + uGust * 0.6;
  float flutter = sin(uTime * 3.3 + folBase.x * 1.9 + folBase.y * 1.3 + folH * 2.0) * (0.12 + uGust * 0.15);
  folOff.xz += uWindDir * (wind + flutter) * uSway * folK;
  folOff.xz += vec2(-uWindDir.y, uWindDir.x) * flutter * 0.5 * uSway * folK;

  // Movers push plants away from them (player, enemies, arrows).
  vec2 push = vec2(0.0);
  float squash = 0.0;
  for (int i = 0; i < ${MAX_MOVERS}; i++) {
    if (i >= uMoverCount) break;
    vec4 m = uMovers[i];
    vec2 d = folBase - m.xy;
    float dist = length(d);
    float k = 1.0 - smoothstep(m.z * 0.25, m.z, dist);
    push += (d / max(dist, 0.001)) * k * k * m.w;
    squash = max(squash, k * min(m.w, 1.0));
  }
  folOff.xz += push * uBend * folK;

  // Impulses: an expanding ripple ring plus a flattened core that recovers.
  for (int i = 0; i < ${MAX_IMPULSES}; i++) {
    vec4 im = uImpulses[i];
    float age = uTime - im.z;
    if (age < 0.0 || age > 1.8) continue;
    vec2 d = folBase - im.xy;
    float dist = length(d);
    vec2 dir = d / max(dist, 0.001);
    float ringR = age * 8.0;
    float ring = exp(-pow((dist - ringR) / 0.9, 2.0)) * (1.0 - age / 1.8) * step(dist, im.w * 2.2);
    float flat_ = (1.0 - smoothstep(im.w * 0.55, im.w, dist)) * exp(-age * 2.2);
    folOff.xz += dir * (ring * 0.45 + flat_ * 0.8) * uFlatten * folK;
    squash = max(squash, flat_ * uFlatten);
  }

  #ifdef FOL_DROP
    // Keep blade length roughly constant: bending lowers the tip.
    float folLen = max(folW.y, 0.02);
    float folD = length(folOff.xz);
    folOff.y -= min(folD * folD / (folLen * 1.6) + squash * folLen * 0.55, folLen * 0.9) * folH;
  #endif

  transformed += inverse(mat3(folM)) * folOff;
  vFolW = folW + folOff;
  vTip = folH;
`;

const FRAG_HEAD = /* glsl */ `
float folBayer(vec2 p) {
  vec2 q = mod(floor(p), 4.0);
  int i = int(q.x) + int(q.y) * 4;
  float m[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
  return (m[i] + 0.5) / 16.0;
}
`;

// Fade (dithered) anything taller than ankle height that is near a character
// or sits between a character and the camera.
const FRAG_FADE = /* glsl */ `
  float folAlpha = 1.0;
  #ifdef FOL_FADE
  {
    float fade = 0.0;
    for (int i = 0; i < ${MAX_MOVERS}; i++) {
      if (i >= uMoverCount) break;
      vec4 m = uMovers[i];
      float rad = m.z * 0.75 + 0.25;
      vec3 c = vec3(m.x, max(0.45, rad), m.y);
      vec3 v = vFolW - c;
      float along = dot(v, uCamDir);
      float perp = length(v - uCamDir * along);
      // In front of the character along the view ray: would hide it.
      float occ = (1.0 - smoothstep(rad * 0.85, rad * 1.4, perp)) * smoothstep(-0.5, 0.1, along);
      // Overlapping the character itself (standing in a bush or tall grass).
      float near = (1.0 - smoothstep(rad * 0.7, rad * 1.2, length(v.xz))) * smoothstep(0.18, 0.35, vFolW.y);
      fade = max(fade, max(occ, near));
    }
    #ifdef FOL_CUTOUT
      // Depth-writing plants (bushes) get a clean cutaway instead: a partial
      // fade would leave noisy depth that the ink outline pass picks up.
      if (fade > 0.5) discard;
    #else
    folAlpha = 1.0 - fade * (1.0 - uFadeMin);
    // Alpha-to-coverage on the 4x MSAA target gives a soft fade without sorting.
    // The dither only breaks up banding between coverage levels.
    folAlpha = clamp(folAlpha + (folBayer(gl_FragCoord.xy) - 0.5) * 0.2, 0.0, 1.0);
    if (folAlpha < 0.04) discard;
    #endif
  }
  #endif
`;

export function patchFoliageMaterial(mat, U, opts = {}) {
  const o = { sway: 0.12, bend: 0.45, flatten: 1, ao: 0.62, tipTint: '#ffffff', tipAmt: 0, fade: false, drop: true, upNormal: true, fadeMin: 0.18, ...opts };
  mat.defines = { ...(mat.defines || {}) };
  if (o.fade) {
    mat.defines.FOL_FADE = '';
    if (o.cutout) mat.defines.FOL_CUTOUT = '';
    if (o.shrink) mat.defines.FOL_SHRINK = '';
    else mat.alphaToCoverage = true;
  }
  if (o.drop) mat.defines.FOL_DROP = '';
  if (o.upNormal) mat.defines.FOL_UPNORMAL = '';
  if ('flatShading' in mat) mat.flatShading = false;
  const local = {
    uSway: { value: o.sway },
    uBend: { value: o.bend },
    uFlatten: { value: o.flatten },
    uAO: { value: o.ao },
    uTipTint: { value: new THREE.Color(o.tipTint) },
    uTipAmt: { value: o.tipAmt },
    uFadeMin: { value: o.fadeMin },
  };
  mat.userData.fol = local;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, local);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float aTip;\n${COMMON}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON}\n${FRAG_HEAD}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${FRAG_FADE}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  diffuseColor.a *= folAlpha;
  diffuseColor.rgb *= mix(uAO, 1.0, vTip);
  diffuseColor.rgb = mix(diffuseColor.rgb, uTipTint, smoothstep(0.55, 1.0, vTip) * uTipAmt);`
      )
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
  #ifdef FOL_UPNORMAL
    normal = normalize(vNormal);
  #endif`
      );
  };
  mat.customProgramCacheKey = () => `fol-${o.fade}-${o.cutout}-${o.shrink}-${o.drop}-${o.upNormal}`;
  return mat;
}
