import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { FOG, HIDDEN_LAYER } from './vision.js';
import { createGpuClock } from './gpuclock.js';
import { INK, prepareInk, createInkMaterial, createInkPass, inkRings, inkSampleGlsl } from './ink.js';

// Final composite: ink outlines, color grade, soft bloom, vignette, then tone mapping
// and sRGB output. Where the ink goes is worked out in src/ink.js (part ids, depth gaps
// and creases, in a pass of its own); this file draws the buffers it needs and lays the
// ink over the color. Objects on layer 1 (FX, UI in world, foliage) are drawn in color
// but have no ids: of those, only what writes depth gets a line.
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
uniform vec3 toneWarm;
uniform vec3 toneCool;
uniform sampler2D tBloom;
uniform float bloom;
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
uniform float rimAmt;
uniform vec3 rim;
uniform vec2 rimCentre;
uniform vec2 dappleOff;
uniform vec3 rimTint;
uniform float fogOn;
uniform sampler2D tVision;
uniform float visionHalf;
uniform float fogDark;
uniform float fogWash;
uniform float fogWisp;
uniform vec2 fogDrift;
uniform vec3 fogTint;
uniform float inkNew;
uniform float inkShow;
uniform sampler2D tInkG;
uniform vec4 heroAt;
uniform vec4 hero;
varying vec2 vUv;
${inkSampleGlsl}

float D(vec2 uv) { return texture2D(tDepth, uv).x; }
vec3 N(vec2 uv) { return texture2D(tNormal, uv).xyz * 2.0 - 1.0; }

void main() {
  vec3 c = texture2D(tColor, vUv).rgb;

  if (outline > 0.0 && inkNew > 0.5) {
    // The ink was worked out in its own pass (src/ink.js): lay it over the color.
    c = mix(c, outlineColor, inkAt(vUv) * outline);
    if (inkShow > 1.5) c = vec3(1.0 - inkAt(vUv));
    else if (inkShow > 0.5) {
      vec4 g = texture2D(tInkG, vUv);
      c = 0.25 + 0.6 * fract(vec3(g.r * 7.3 + g.g * 31.0, g.g * 17.0 + g.r * 3.1, g.g * 5.7 + g.r * 13.0));
    }
  } else if (outline > 0.0) {
    // The old lines (?ink=0), kept to compare: depth and normal differences.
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

    // The hunter's light (src/heropop.js): a break in the clouds that walks with each
    // hunter, so the one the player steers is never the darkest thing on screen.
    float heroD = min(length(wp.xz - heroAt.xy), length(wp.xz - heroAt.zw));
    float heroK = (1.0 - smoothstep(hero.x, hero.x + hero.y, heroD)) * hero.z;

    // Cloud shadows: slide along the sun ray down to the ground, then look up a
    // drifting cloud field. Soft, large and cool: the sky moving over the glade.
    if (cloudAmt > 0.0) {
      vec2 g = (wp.xz - sunSlide * wp.y) * cloudScale;
      float n = texture2D(tNoise, g + cloudOff).r * 0.68 + texture2D(tNoise, g * 2.3 + cloudOff * 1.6).g * 0.32;
      float cloud = smoothstep(cloudCover - cloudSoft, cloudCover + cloudSoft, n);
      c *= mix(vec3(1.0), cloudTint, cloud * cloudAmt * (1.0 - heroK));
    }

    // Rim shade: the forest's shadow over the edge of the glade, painted instead
    // of cast, so the fighting ground stays a pool of sun. It reaches further in
    // on the sun's side, its edge is broken up, and pools of sun dapple it.
    if (rimAmt > 0.0) {
      float edge = texture2D(tNoise, wp.xz * 0.021 + 0.37).r - 0.5;
      float rr = length(wp.xz - rimCentre) + edge * 5.0;
      float shade = smoothstep(rim.x, rim.x + rim.y, rr);
      float pool = smoothstep(0.56, 0.66, texture2D(tNoise, wp.xz * 0.09 + dappleOff).g);
      shade *= 1.0 - pool * rim.z * (1.0 - smoothstep(rim.x + rim.y, rim.x + rim.y + 9.0, rr));
      shade *= 1.0 - smoothstep(2.5, 6.0, wp.y); // crowns stay in the sun
      c *= mix(vec3(1.0), rimTint, shade * rimAmt * (1.0 - heroK));
    }

    c *= 1.0 + heroK * hero.w;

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
  c *= mix(vec3(1.0), mix(toneCool, toneWarm, smoothstep(0.08, 0.75, l)), splitTone);

  // Soft bloom: light that is brighter than sunlit white (creature eyes, fireflies,
  // arrows of light) spills a little. Added before the vignette and tone mapping.
  c += texture2D(tBloom, vUv).rgb * bloom;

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

// Bloom: keep what is brighter than the threshold, then blur it by walking down a
// chain of half-size targets and back up. Seven small passes, no scene pass.
const bloomFrag = /* glsl */ `
uniform sampler2D tA;
uniform sampler2D tB;
uniform vec2 texel;
uniform float threshold;
uniform int mode;
varying vec2 vUv;
vec3 box(sampler2D t, vec2 uv, float r) {
  vec2 o = texel * r;
  return 0.25 * (texture2D(t, uv + vec2(-o.x, -o.y)).rgb + texture2D(t, uv + vec2(o.x, -o.y)).rgb + texture2D(t, uv + vec2(-o.x, o.y)).rgb + texture2D(t, uv + vec2(o.x, o.y)).rgb);
}
void main() {
  vec3 c;
  if (mode == 0) {
    // Prefilter with a soft knee, measured on the brightest channel.
    c = box(tA, vUv, 1.0);
    float b = max(c.r, max(c.g, c.b));
    float knee = threshold * 0.35;
    float soft = clamp(b - threshold + knee, 0.0, 2.0 * knee);
    soft = soft * soft / (4.0 * knee + 1e-4);
    c *= max(soft, b - threshold) / max(b, 1e-4);
    c = min(c, vec3(4.0));
  } else if (mode == 1) {
    c = box(tA, vUv, 1.0);
  } else {
    c = texture2D(tA, vUv).rgb + box(tB, vUv, 0.75);
  }
  gl_FragColor = vec4(c, 1.0);
}
`;
const BLOOM_LEVELS = 4;

export class Post {
  constructor(renderer, style) {
    this.renderer = renderer;
    this.cfg = style.post;
    this.colorRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.colorRT.depthTexture = new THREE.DepthTexture(1, 1);
    this.normalRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    this.normalMat = new THREE.MeshNormalMaterial();
    // Ink (src/ink.js): part ids and normals with their own depth, then the ink itself.
    this.inkG = new THREE.WebGLRenderTarget(1, 1);
    this.inkG.depthTexture = new THREE.DepthTexture(1, 1);
    this.inkRT = new THREE.WebGLRenderTarget(1, 1, { format: THREE.RedFormat, depthBuffer: false });
    this.inkMat = createInkMaterial();
    this.inkPass = createInkPass();
    this.size = new THREE.Vector2(1, 1);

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
        // What sunlit and shaded areas are multiplied by. The time of day moves them (src/mood.js).
        toneWarm: { value: new THREE.Vector3(1.09, 1.01, 0.86) },
        toneCool: { value: new THREE.Vector3(0.92, 0.99, 1.09) },
        tBloom: { value: null },
        bloom: { value: 0 },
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
        rimAmt: { value: 0 },
        rim: { value: new THREE.Vector3(13, 4, 0.6) }, // start radius, width, dapple
        rimCentre: { value: new THREE.Vector2() },
        dappleOff: { value: new THREE.Vector2() },
        rimTint: { value: new THREE.Color('#9db0dc') },
        // The hunter's light: filled in by src/heropop.js. Radius, softness, lift, glow.
        heroAt: { value: new THREE.Vector4(1e6, 1e6, 1e6, 1e6) },
        hero: { value: new THREE.Vector4(2, 2, 0, 0) },
        // Fog of war: filled in from src/vision.js.
        fogOn: { value: 0 },
        tVision: { value: null },
        visionHalf: { value: 1 },
        fogDark: { value: FOG.dark },
        fogWash: { value: FOG.wash },
        fogWisp: { value: FOG.wisp },
        fogDrift: { value: new THREE.Vector2() },
        fogTint: { value: new THREE.Color('#d2dcff') },
        // Ink: filled in from src/ink.js.
        inkNew: { value: 1 },
        inkShow: { value: 0 },
        inkSmooth: { value: 1 },
        tInk: { value: this.inkRT.texture },
        tInkG: { value: this.inkG.texture },
        inkTexel: { value: new THREE.Vector2() },
      },
      vertexShader: vert,
      fragmentShader: frag,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
    this.vision = null; // set by the game: src/vision.js
    this.overlay = null; // set by the game: a scene drawn over the finished picture (health bars, src/fx.js)
    this.clock = createGpuClock(renderer); // null unless ?gpu=1 (src/gpuclock.js)

    const half = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.bloomDown = Array.from({ length: BLOOM_LEVELS }, half);
    this.bloomUp = Array.from({ length: BLOOM_LEVELS - 1 }, half);
    this.bloomMat = new THREE.ShaderMaterial({
      uniforms: { tA: { value: null }, tB: { value: null }, texel: { value: new THREE.Vector2() }, threshold: { value: 0.95 }, mode: { value: 0 } },
      vertexShader: vert,
      fragmentShader: bloomFrag,
      depthTest: false,
      depthWrite: false,
    });
    this.bloomQuad = new FullScreenQuad(this.bloomMat);
    this.material.uniforms.tBloom.value = this.bloomUp[0].texture;
  }

  setSize(w, h, dpr) {
    const W = Math.floor(w * dpr);
    const H = Math.floor(h * dpr);
    this.size.set(W, H);
    this.colorRT.setSize(W, H);
    this.inkG.setSize(W, H);
    this.inkRT.setSize(W, H);
    this.material.uniforms.inkTexel.value.set(1 / W, 1 / H);
    this.inkPass.material.uniforms.texel.value.set(1 / W, 1 / H);
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      const w2 = Math.max(2, W >> (i + 1));
      const h2 = Math.max(2, H >> (i + 1));
      this.bloomDown[i].setSize(w2, h2);
      if (i < BLOOM_LEVELS - 1) this.bloomUp[i].setSize(w2, h2);
    }
    this.material.uniforms.texel.value.set(1 / W, 1 / H);
    this.material.uniforms.thickness.value = this.cfg.thickness * Math.max(1, dpr * 0.75);
  }

  // world: true for the glade (fog of war applies), false for other scenes.
  render(scene, camera, world = false) {
    const clock = this.clock;
    if (!clock) return this.renderOnce(scene, camera, world);
    for (let i = 0; i < clock.repeat; i++) this.renderOnce(scene, camera, world);
    clock.frame();
  }

  renderOnce(scene, camera, world) {
    const r = this.renderer;
    const u = this.material.uniforms;
    const clock = this.clock;
    const fog = world && this.vision && FOG.on;
    const ink = INK.on && this.cfg.outline > 0;
    u.inkNew.value = ink ? 1 : 0;
    if (ink) prepareInk(scene); // before the first render, so new part ids upload with the rest
    u.worldOn.value = world ? 1 : 0;
    u.fogOn.value = fog ? this.vision.fade : 0;
    if (world) {
      camera.updateMatrixWorld();
      u.invViewProj.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    }
    if (fog) {
      clock?.mark('sight mask');
      this.vision.renderMask(r);
      u.tVision.value = this.vision.texture;
      u.visionHalf.value = this.vision.half;
      u.fogDark.value = FOG.dark;
      u.fogWash.value = FOG.wash;
      u.fogWisp.value = FOG.wisp;
    }
    camera.layers.enableAll();
    camera.layers.disable(HIDDEN_LAYER); // creatures hidden by the fog of war
    // The glade's sun draws its own shadow map first (src/shadows.js); any other
    // scene lets three draw it inside the color pass.
    const sunShadow = scene.userData.sunShadow;
    const autoMatrix = scene.matrixWorldAutoUpdate;
    if (sunShadow) {
      clock?.mark('shadow map');
      sunShadow.render(r, scene, camera, clock);
      // That call brought every world matrix up to date: the passes below reuse them.
      scene.matrixWorldAutoUpdate = false;
    } else r.shadowMap.needsUpdate = true;
    clock?.mark('color');
    r.setRenderTarget(this.colorRT);
    r.render(scene, camera);

    if (this.cfg.outline > 0) {
      clock?.mark('outline pass');
      const bg = scene.background;
      const sceneFog = scene.fog;
      scene.background = null;
      scene.fog = null;
      camera.layers.set(0);
      if (ink) {
        scene.overrideMaterial = this.inkMat;
        r.setRenderTarget(this.inkG);
        // Empty pixels: id 0, facing the eye. The clear color is multiplied by its
        // alpha on the way in, so blue 1 at alpha 0.5 lands as 0.5, 0.5.
        r.setClearColor(0x0000ff, 0.5);
      } else {
        if (this.normalRT.width !== this.size.x || this.normalRT.height !== this.size.y) this.normalRT.setSize(this.size.x, this.size.y);
        scene.overrideMaterial = this.normalMat;
        r.setRenderTarget(this.normalRT);
        r.setClearColor(0x000000, 1);
      }
      r.clear();
      r.render(scene, camera);
      r.setClearColor(0x000000, 1);
      scene.overrideMaterial = null;
      scene.background = bg;
      scene.fog = sceneFog;
      camera.layers.enableAll();
      camera.layers.disable(HIDDEN_LAYER);
      if (ink) {
        clock?.mark('ink');
        const e = this.inkPass.material.uniforms;
        const rings = inkRings(this.size.y);
        e.tG.value = this.inkG.texture;
        e.tGDepth.value = this.inkG.depthTexture;
        e.tDepth.value = this.colorRT.depthTexture;
        e.invProj.value.copy(camera.projectionMatrixInverse);
        e.inner.value = rings.inner;
        e.outer.value = rings.outer;
        e.gap.value = INK.gap;
        e.fold.value = INK.fold;
        e.loose.value = INK.loose;
        e.mixed.value = INK.mixed;
        e.cosCrease.value = Math.cos((INK.crease * Math.PI) / 180);
        e.creaseOther.value = Math.min(1, Math.max(0, INK.inner * 2 - 1));
        u.inkSmooth.value = INK.smooth ? 1 : 0;
        u.inkShow.value = INK.show;
        r.setRenderTarget(this.inkRT);
        this.inkPass.quad.render(r);
      }
    }

    scene.matrixWorldAutoUpdate = autoMatrix;
    clock?.mark('bloom');
    if (u.bloom.value > 0) this.renderBloom();
    clock?.mark('composite');
    r.setRenderTarget(null);
    this.quad.render(r);
    // Health bars go on last, over the ink outlines, the fog of war and the grade, so
    // nothing in the picture can cover or cross them.
    if (world && this.overlay && this.overlay.children.length) {
      clock?.mark('overlay');
      const auto = r.autoClear;
      r.autoClear = false;
      r.render(this.overlay, camera);
      r.autoClear = auto;
    }
    clock?.done();
  }

  renderBloom() {
    const r = this.renderer;
    const b = this.bloomMat.uniforms;
    const pass = (mode, a, bTex, target, texelOf) => {
      b.mode.value = mode;
      b.tA.value = a;
      b.tB.value = bTex;
      b.texel.value.set(1 / texelOf.width, 1 / texelOf.height);
      r.setRenderTarget(target);
      this.bloomQuad.render(r);
    };
    pass(0, this.colorRT.texture, null, this.bloomDown[0], this.colorRT);
    for (let i = 1; i < BLOOM_LEVELS; i++) pass(1, this.bloomDown[i - 1].texture, null, this.bloomDown[i], this.bloomDown[i - 1]);
    let wide = this.bloomDown[BLOOM_LEVELS - 1];
    for (let i = BLOOM_LEVELS - 2; i >= 0; i--) {
      pass(2, this.bloomDown[i].texture, wide.texture, this.bloomUp[i], wide);
      wide = this.bloomUp[i];
    }
  }
}
