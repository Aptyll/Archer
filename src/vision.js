import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// Fog of war (Noah, 6 December): only ground the hunter can see is shown.
//
// Sight is a radius around the hunter, and tall cover casts a sight shadow
// behind it. With two hunters on one device (src/coop.js) both see for the party:
// ground is shown when either of them can see it. Hidden ground stays on screen, dim and cool, but creatures, their
// health bars and their shots are not drawn there. Attack warnings in the
// danger color are always drawn, so danger stays readable.
//
// Two halves that use the same math:
//   CPU: `visibility(x, z)` and `seen(obj, x, z, pad)` decide what is drawn.
//   GPU: a small world-space mask (red: sight with cover shadows, green: radius
//        only) that src/post.js samples to dim hidden ground.

// Feel values, shown in the tuning panel (Fog of war).
export const FOG = {
  on: true,
  radius: 10, // metres the hunter sees
  soft: 2.4, // width of the soft edge, inside the radius
  dark: 0.32, // how dark hidden ground gets
  wash: 0.35, // how much color hidden ground loses
  wisp: 0.6, // how much drifting mist breaks up the edge
  reveal: 10, // how fast the fog rolls back as you move, per second
};
const q = new URLSearchParams(location.search);
if (q.get('fog') === '0') FOG.on = false;
if (q.has('sight')) FOG.radius = parseFloat(q.get('sight')) || FOG.radius;

const MAX_BLOCKERS = 24;
const SIZE = 256;
const HIDDEN_LAYER = 31; // post.js keeps this layer out of every camera pass

const smooth = (a, b, x) => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

const maskFrag = /* glsl */ `
uniform sampler2D tPrev;
uniform vec2 eye;
uniform vec2 eye2;
uniform float eyes;
uniform float radius;
uniform float soft;
uniform float half_;
uniform float blend;
uniform vec3 blockers[${MAX_BLOCKERS}];
uniform int blockerCount;
varying vec2 vUv;
// What one hunter standing at 'at' sees of the point p: x with cover shadows, y the radius only.
vec2 sight(vec2 p, vec2 at) {
  vec2 d = p - at;
  float dist = length(d);
  float open = 1.0 - smoothstep(radius - soft, radius, dist);
  float lit = open;
  for (int i = 0; i < ${MAX_BLOCKERS}; i++) {
    if (i >= blockerCount) break;
    vec3 b = blockers[i];
    vec2 oc = b.xy - at;
    float t = dot(oc, d) / max(dot(d, d), 1e-4);
    // Distance from the blocker's centre to the sight line, and how far the
    // point lies beyond the blocker along that line.
    float off = length(oc - d * clamp(t, 0.0, 1.0));
    float beyond = smoothstep(0.0, b.z, (1.0 - t) * dist);
    // The blocker itself stays in sight: you see the rock, not what is behind it.
    float self = smoothstep(b.z * 0.7, b.z * 1.35, length(p - b.xy));
    lit *= 1.0 - (1.0 - smoothstep(b.z * 0.72, b.z * 1.02, off)) * beyond * self;
  }
  return vec2(lit, open);
}
void main() {
  vec2 p = (vUv * 2.0 - 1.0) * half_;
  vec2 target = sight(p, eye);
  if (eyes > 1.5) target = max(target, sight(p, eye2));
  gl_FragColor = vec4(mix(texture2D(tPrev, vUv).rg, target, blend), 0.0, 1.0);
}
`;
const vert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

/**
 * colliders: [{ x, z, r, h, sight? }]. A piece blocks sight when `sight` is true,
 * or, when the layout does not say, when it is tall enough to stop a thorn (h > 0.9).
 */
export function createVision({ colliders, half, dangerColor }) {
  const blockers = () => colliders.filter((c) => (c.sight !== undefined ? c.sight : c.h > 0.9)).slice(0, MAX_BLOCKERS);
  const eye = new THREE.Vector2(0, 0);
  const eye2 = new THREE.Vector2(0, 0); // the second hunter, when there is one
  let eyes = 1;
  const danger = new THREE.Color(dangerColor);

  // ---- CPU ------------------------------------------------------------------
  let fade = 1; // 0 lifts the fog for a moment (title shot, cutscene), 1 is normal
  function visibility(x, z, pad = 0) {
    if (!FOG.on || fade < 0.5) return 1;
    const v = from(eye, x, z, pad);
    return eyes > 1 ? Math.max(v, from(eye2, x, z, pad)) : v;
  }
  function from(eye, x, z, pad) {
    const dx = x - eye.x;
    const dz = z - eye.y;
    const dist = Math.hypot(dx, dz);
    let lit = 1 - smooth(FOG.radius - FOG.soft, FOG.radius, dist - pad);
    if (lit <= 0) return 0;
    for (const b of blockers()) {
      const ox = b.x - eye.x;
      const oz = b.z - eye.y;
      const t = (ox * dx + oz * dz) / Math.max(dist * dist, 1e-4);
      const tc = Math.min(1, Math.max(0, t));
      const off = Math.hypot(ox - dx * tc, oz - dz * tc);
      const beyond = smooth(0, b.r, (1 - t) * dist);
      const self = smooth(b.r * 0.7, b.r * 1.35, Math.hypot(x - b.x, z - b.z));
      lit *= 1 - (1 - smooth(b.r * 0.72, b.r * 1.02, off + pad * 0.5)) * beyond * self;
    }
    return lit;
  }

  // Is this thing drawn? With a little hysteresis so nothing flickers on the edge.
  const state = new WeakMap();
  function seen(obj, x, z, pad = 0) {
    if (!FOG.on || fade < 0.5) return true;
    const v = visibility(x, z, pad);
    const was = state.get(obj) ?? false;
    const now = was ? v > 0.14 : v > 0.3;
    if (now !== was) state.set(obj, now);
    return now;
  }

  // Hide or show everything under `group` except attack warnings (flat meshes in
  // the danger color). Uses a camera layer, so it never fights the creature's own
  // use of `.visible`.
  const isWarning = (o) => {
    const m = o.material;
    return !!m && !Array.isArray(m) && m.isMeshBasicMaterial && m.color.equals(danger);
  };
  function setHidden(group, hidden) {
    if ((group.userData.fogHidden ?? false) === hidden) return;
    group.userData.fogHidden = hidden;
    group.traverse((o) => {
      if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite) || isWarning(o)) return;
      if (hidden) {
        if (o.userData.fogMask === undefined) o.userData.fogMask = o.layers.mask;
        o.layers.set(HIDDEN_LAYER);
      } else if (o.userData.fogMask !== undefined) {
        o.layers.mask = o.userData.fogMask;
        o.userData.fogMask = undefined;
      }
    });
  }

  // ---- GPU mask -----------------------------------------------------------------
  const mkRT = () => new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  let rtA = mkRT();
  let rtB = mkRT();
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      tPrev: { value: null },
      eye: { value: eye },
      eye2: { value: eye2 },
      eyes: { value: 1 },
      radius: { value: FOG.radius },
      soft: { value: FOG.soft },
      half_: { value: half },
      blend: { value: 1 },
      blockers: { value: Array.from({ length: MAX_BLOCKERS }, () => new THREE.Vector3()) },
      blockerCount: { value: 0 },
    },
    vertexShader: vert,
    fragmentShader: maskFrag,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new FullScreenQuad(mat);
  let first = true;
  let last = 0;

  return {
    half,
    // Lift the fog (0) or bring it back (1); values between fade the dimming.
    get fade() {
      return fade;
    },
    set fade(k) {
      fade = Math.min(1, Math.max(0, k));
    },
    visibility,
    seen,
    setHidden,
    get texture() {
      return rtA.texture;
    },
    // Where the hunter stands, and the second hunter when there is one. Call once
    // per simulation step.
    update(x, z, x2, z2) {
      eye.set(x, z);
      eyes = x2 === undefined ? 1 : 2;
      if (eyes > 1) eye2.set(x2, z2);
    },
    // Draw this frame's mask. Called by post.js right before it is sampled.
    renderMask(renderer) {
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const u = mat.uniforms;
      const list = blockers();
      list.forEach((b, i) => u.blockers.value[i].set(b.x, b.z, b.r));
      u.blockerCount.value = list.length;
      u.radius.value = FOG.radius;
      u.soft.value = FOG.soft;
      u.eyes.value = eyes;
      u.blend.value = first ? 1 : 1 - Math.exp(-FOG.reveal * dt);
      u.tPrev.value = rtA.texture;
      first = false;
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(rtB);
      quad.render(renderer);
      renderer.setRenderTarget(prev);
      [rtA, rtB] = [rtB, rtA];
    },
    // Stills: skip the roll-back and show the settled mask.
    snap() {
      first = true;
    },
    gui(root) {
      const f = root.addFolder('Fog of war');
      f.add(FOG, 'on');
      f.add(FOG, 'radius', 4, 20, 0.25);
      f.add(FOG, 'soft', 0.2, 6, 0.1);
      f.add(FOG, 'dark', 0, 0.9, 0.02);
      f.add(FOG, 'wash', 0, 1, 0.02);
      f.add(FOG, 'wisp', 0, 1.5, 0.05);
      f.add(FOG, 'reveal', 1, 30, 0.5);
      return f;
    },
  };
}

export { HIDDEN_LAYER };
