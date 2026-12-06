import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// Final composite: screen-space ink outlines (depth + normal edges), color grade,
// vignette, then tone mapping and sRGB output. Objects on layer 1 (FX, UI in world)
// are drawn in color but excluded from the outline pass.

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
      },
      vertexShader: vert,
      fragmentShader: frag,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  setSize(w, h, dpr) {
    const W = Math.floor(w * dpr);
    const H = Math.floor(h * dpr);
    this.colorRT.setSize(W, H);
    this.normalRT.setSize(W, H);
    this.material.uniforms.texel.value.set(1 / W, 1 / H);
    this.material.uniforms.thickness.value = this.cfg.thickness * Math.max(1, dpr * 0.75);
  }

  render(scene, camera) {
    const r = this.renderer;
    camera.layers.enableAll();
    r.shadowMap.needsUpdate = true;
    r.setRenderTarget(this.colorRT);
    r.render(scene, camera);

    if (this.cfg.outline > 0) {
      const bg = scene.background;
      const fog = scene.fog;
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
      scene.fog = fog;
      camera.layers.enableAll();
    }

    r.setRenderTarget(null);
    this.quad.render(r);
  }
}
