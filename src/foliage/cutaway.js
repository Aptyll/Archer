import { MAX_MOVERS } from './shader.js';

// Cutaway for big canopies (the cover trees in the glade): any part of the
// crown that sits between the camera and a character is cut out cleanly, so
// the archer and enemies are never hidden. Uses the foliage movers.
const HEAD = /* glsl */ `
uniform vec4 uMovers[${MAX_MOVERS}];
uniform int uMoverCount;
uniform vec3 uCamDir;
uniform float uCutWide;
varying vec3 vCutW;
`;

export function patchCutaway(mat, U) {
  const m = mat.clone();
  if ('flatShading' in mat) m.flatShading = mat.flatShading;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uMovers = U.uMovers;
    sh.uniforms.uMoverCount = U.uMoverCount;
    sh.uniforms.uCamDir = U.uCamDir;
    sh.uniforms.uCutWide = U.uCutWide;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vCutW;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
vCutW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
vCutW = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD}`)
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
  for (int i = 0; i < ${MAX_MOVERS}; i++) {
    if (i >= uMoverCount) break;
    vec4 mv = uMovers[i];
    if (mv.w < 0.9) continue; // characters only, not arrows
    float rad = mv.z * 0.75 + 0.25;
    vec3 v = vCutW - vec3(mv.x, max(0.6, rad), mv.y);
    float along = dot(v, uCamDir);
    float perp = length(v - uCamDir * along);
    if (along > 0.0 && perp < (rad * 1.55 + 0.25) * uCutWide) discard;
  }`
      );
  };
  m.customProgramCacheKey = () => 'fol-cutaway-' + (mat.customProgramCacheKey?.() || mat.type);
  return m;
}

// Swap every mesh material under `obj` for a cutaway copy and keep the object
// out of the normal-outline pass (that pass would still draw the cut part).
export function applyCutaway(obj, U) {
  const cache = new Map();
  obj.traverse((o) => {
    if (!o.isMesh) return;
    o.layers.set(1);
    const swap = (mt) => {
      if (!cache.has(mt)) cache.set(mt, patchCutaway(mt, U));
      return cache.get(mt);
    };
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
  });
}
