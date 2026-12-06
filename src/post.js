import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { FOG, HIDDEN_LAYER } from './vision.js';

// Final composite: screen-space ink outlines (depth + normal edges), color grade,
// vignette, then tone mapping and sRGB output. Objects on layer 1 (FX, UI in world)
// are drawn in color but excluded from the outline pass.
//
// The world's render (not the wardrobe's) also gets cloud shadows and fog of war
// here: world position is rebuilt from depth, then looked up in a drifting cloud
// field (src/atmosphere.js) and in the sight mask (src/vision.js). No extra
// scene pass, and no material needs a patch.

const frag = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform sampler2D tNormal;
uniform vec2 texel;
uniform float outline;
uniform float thickness;
uniform vec3 outlineColor;
uniform float vignette;
uniform float saturation;
uniform float warmth;
uniform float splitTone;
uniform float worldOn;
uniform mat4 invViewProj;
uniform sampler2D tNoise;
uniform float cloudAmt;
uniform float cloudScale;
uniform float cloudCover;
uniform float cloudSoft;
uniform vec2 cloudOff;
uniform vec3 cloudTint;
uniform vec2 sunSlide;
uniform float fogOn;
uniform sampler2D tVision;
uniform float visionHalf;
uniform float fogDark;
uniform float fogWash;
uniform float fogWisp;
uniform vec2 fogDrift;
uniform vec3 fogTint;
varying vec2 vUv;

float D(vec2 uv) { return texture2D(tDepth, uv).x; }
vec3 N(vec2 uv) { return texture2D(tNormal, uv).xyz * 2.0 - 1.0; }

void main() {
  vec3 c = texture2D(tColor, vUv).rgb;

  if (outline > 0.0) {
    vec2 o = texel * thickness;
    float d0 = D(vUv);
    float d1 = D(vUv + vec2(o.x, 0.0));
    float d2 = D(vUv - vec2(o.x, 0.0));
    float d3 = D(vUv + vec2(0.0, o.y));
    float d4 = D(vUv - vec2(0.0, o.y));
    // Laplacian: zero on flat or sloped planes, spikes at silhouettes.
    float lap = abs(d1 + d2 + d3 + d4 - 4.0 * d0);
    float depthEdge = smoothstep(0.0012, 0.0028, lap);

    vec3 n0 = N(vUv);
    float nd = 0.0;
    nd += 1.0 - dot(n0, N(vUv + vec2(o.x, 0.0)));
    nd += 1.0 - dot(n0, N(vUv - vec2(o.x, 0.0)));
    nd += 1.0 - dot(n0, N(vUv + vec2(0.0, o.y)));
    nd += 1.0 - dot(n0, N(vUv - vec2(0.0, o.y)));
    float normalEdge = smoothstep(0.55, 1.1, nd);

    float e = max(depthEdge, normalEdge) * outline;
    c = mix(c, outlineColor, e);
  }

  if (worldOn > 0.0) {
    vec4 wp = invViewProj * vec4(vUv * 2.0 - 1.0, D(vUv) * 2.0 - 1.0, 1.0);
    wp.xyz /= wp.w;

    // Cloud shadows: slide along the sun ray down to the ground, then look up a
    // drifting cloud field. Soft, large and cool: the sky moving over the glade.
    if (cloudAmt > 0.0) {
      vec2 g = (wp.xz - sunSlide * wp.y) * cloudScale;
      float n = texture2D(tNoise, g + cloudOff).r * 0.68 + texture2D(tNoise, g * 2.3 + cloudOff * 1.6).g * 0.32;
      float cloud = smoothstep(cloudCover - cloudSoft, cloudCover + cloudSoft, n);
      c *= mix(vec3(1.0), cloudTint, cloud * cloudAmt);
    }

    // Fog of war: dim and cool whatever the hunter cannot see.
    if (fogOn > 0.0) {
      vec2 m = texture2D(tVision, wp.xz / (visionHalf * 2.0) + 0.5).rg;
      // Things above head height (tree crowns) are seen over cover: radius only.
      float vis = mix(m.r, m.g, smoothstep(1.6, 3.2, wp.y));
      // The edge is not a ruler line: mist drifts along it with the wind.
      float wisp = texture2D(tNoise, wp.xz * 0.045 + fogDrift).g - 0.5;
      vis = clamp(vis + wisp * fogWisp * 4.0 * vis * (1.0 - vis), 0.0, 1.0);
      float fl = dot(c, vec3(0.2126, 0.7152, 0.0722));
      vec3 hidden = mix(c, vec3(fl), fogWash) * fogTint * (1.0 - fogDark);
      c = mix(c, hidden, (1.0 - vis) * fogOn);
    }
  }

  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, saturation);
  c *= vec3(1.0 + warmth, 1.0, 1.0 - warmth);
  // Split tone: sunlit areas lean gold, shade leans blue. The light itself already
  // does this; the grade only pushes the two apart a little further.
  c *= mix(vec3(1.0), mix(vec3(0.92, 0.99, 1.09), vec3(1.09, 1.01, 0.86), smoothstep(0.08, 0.75, l)), splitTone);

  vec2 q = vUv - 0.5;
  c *= 1.0 - dot(q, q) * vignette * 2.0;

  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const vert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

export class Post {
  constructor(renderer, style) {
    this.renderer = renderer;
    this.cfg = style.post;
    this.colorRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.colorRT.depthTexture = new THREE.DepthTexture(1, 1);
    this.normalRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    this.normalMat = new THREE.MeshNormalMaterial();

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: this.colorRT.texture },
        tDepth: { value: this.colorRT.depthTexture },
        tNormal: { value: this.normalRT.texture },
        texel: { value: new THREE.Vector2() },
        outline: { value: this.cfg.outline },
        thickness: { value: this.cfg.thickness },
        outlineColor: { value: new THREE.Color(this.cfg.outlineColor) },
        vignette: { value: this.cfg.vignette },
        saturation: { value: this.cfg.saturation },
        warmth: { value: this.cfg.warmth },
        splitTone: { value: 0 },
        worldOn: { value: 0 },
        invViewProj: { value: new THREE.Matrix4() },
        // Clouds: filled in by src/atmosphere.js.
        tNoise: { value: null },
        cloudAmt: { value: 0 },
        cloudScale: { value: 0.03 },
        cloudCover: { value: 0.55 },
        cloudSoft: { value: 0.1 },
        cloudOff: { value: new THREE.Vector2() },
        cloudTint: { value: new THREE.Color('#b4c6ee') },
        sunSlide: { value: new THREE.Vector2() },
        // Fog of war: filled in from src/vision.js.
        fogOn: { value: 0 },
        tVision: { value: null },
        visionHalf: { value: 1 },
        fogDark: { value: FOG.dark },
        fogWash: { value: FOG.wash },
        fogWisp: { value: FOG.wisp },
        fogDrift: { value: new THREE.Vector2() },
        fogTint: { value: new THREE.Color('#d2dcff') },
      },
      vertexShader: vert,
      fragmentShader: frag,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
    this.vision = null; // set by the game: src/vision.js
  }

  setSize(w, h, dpr) {
    const W = Math.floor(w * dpr);
    const H = Math.floor(h * dpr);
    this.colorRT.setSize(W, H);
    this.normalRT.setSize(W, H);
    this.material.uniforms.texel.value.set(1 / W, 1 / H);
    this.material.uniforms.thickness.value = this.cfg.thickness * Math.max(1, dpr * 0.75);
  }

  // world: true for the glade (fog of war applies), false for other scenes.
  render(scene, camera, world = false) {
    const r = this.renderer;
    const u = this.material.uniforms;
    const fog = world && this.vision && FOG.on;
    u.worldOn.value = world ? 1 : 0;
    u.fogOn.value = fog ? this.vision.fade : 0;
    if (world) {
      camera.updateMatrixWorld();
      u.invViewProj.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    }
    if (fog) {
      this.vision.renderMask(r);
      u.tVision.value = this.vision.texture;
      u.visionHalf.value = this.vision.half;
      u.fogDark.value = FOG.dark;
      u.fogWash.value = FOG.wash;
      u.fogWisp.value = FOG.wisp;
    }
    camera.layers.enableAll();
    camera.layers.disable(HIDDEN_LAYER); // creatures hidden by the fog of war
    r.shadowMap.needsUpdate = true;
    r.setRenderTarget(this.colorRT);
    r.render(scene, camera);

    if (this.cfg.outline > 0) {
      const bg = scene.background;
      const sceneFog = scene.fog;
      scene.background = null;
      scene.fog = null;
      scene.overrideMaterial = this.normalMat;
      camera.layers.set(0);
      r.setRenderTarget(this.normalRT);
      r.setClearColor(0x000000, 1);
      r.clear();
      r.render(scene, camera);
      scene.overrideMaterial = null;
      scene.background = bg;
      scene.fog = sceneFog;
      camera.layers.enableAll();
      camera.layers.disable(HIDDEN_LAYER);
    }

    r.setRenderTarget(null);
    this.quad.render(r);
  }
}
