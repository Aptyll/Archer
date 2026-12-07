import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// The sun's soft shadows, drawn the same but for less work. EXPERIMENTS, OFF BY
// DEFAULT: every part below draws the same picture (tools/samelook.mjs), but on
// the one real graphics card measured so far (RTX 2070, 1920 x 901, 7 December)
// the frame took 2.5 ms with all of them on against 2.3 ms with them off. The
// cover map cost 0.42 ms to build and saved about as much in the color pass, and
// drawing the shadow map ahead of the scene cost about 0.15 ms. Turn a part on by
// default only with `?gpu=1` numbers from a real card that say it pays.
//
// The look is fixed elsewhere (src/atmosphere.js: map size, softness, bias). The
// parts remove work that cannot change a pixel:
//
//   cover  Most of the screen is either in plain sun or deep inside a shadow, and
//          there all 12 filter samples return the same answer. A small map (one
//          cell per 8 x 8 shadow texels) stores the nearest and the farthest depth
//          found anywhere a filter could reach from that cell. A fragment in front
//          of the nearest is lit, one behind the farthest is in shadow, and only
//          the rest (the soft edges) pays for the 12 samples. The test is
//          conservative, so the result is the one the full filter gives.
//   fit    Objects whose shadow falls outside what the view can see are not
//          drawn into the shadow map. The shadow camera and its matrix are not
//          changed, so what is drawn is the same bit for bit. (No scissor: a
//          scissored clear is a slow path on Direct3D and cost 0.18 ms.)
//   fold   The 12 sample offsets are constants turned once per pixel, in place of
//          a sine and a cosine per sample. Same disk, same turn.
//   once   The shadow map is drawn ahead of the scene's passes (the cover map
//          needs it there), and the three passes of a frame share one update of
//          the scene's world matrices in place of three (src/post.js).
//
// `?fast=1` turns all four on, `?fast=fold:1` or `?fast=cover:1,once:1` turns on
// single parts, `?fast=0` (the default) is the path the game has always drawn
// with. tools/samelook.mjs compares `?fast=0` with `?fast=1` pixel by pixel.

export const FAST = { cover: false, fit: false, fold: false, once: false, show: false };
// Samples in the soft-shadow filter. Baked into the shader: set it before the
// first material compiles (a quality preset may lower it; 12 is the look Noah has).
export const SHADOW = { taps: 12 };

{
  const q = new URLSearchParams(location.search).get('fast');
  if (q === '1') FAST.cover = FAST.fit = FAST.fold = FAST.once = true;
  else
    for (const pair of (q || '').split(',')) {
      const [k, v] = pair.split(':');
      if (k in FAST) FAST[k] = v !== '0';
    }
  // The cover map is built from a shadow map drawn ahead of the scene.
  if (!FAST.once) FAST.cover = false;
  // ?fast=show:1 paints black wherever the 12 samples are still paid.
  if (!FAST.cover) FAST.show = false;
}

// Lights and nothing else are on this layer, so one render call with a camera
// that sees only this layer draws the shadow map and no scene.
const SUN_LAYER = 30;
const CELL = 8; // shadow texels per cover cell, each way
const MAX_REACH = 4; // most cells a filter may reach across (covers a 30 texel radius)

const GOLDEN = 2.399963229728653;
const f = (n) => {
  const s = String(n);
  return /[.e]/.test(s) ? s : s + '.0';
};

function taps(n, lod) {
  const list = [];
  for (let i = 0; i < n; i++) {
    let off;
    if (FAST.fold) {
      // vogelDiskSample(i, n, phi) with the constant part worked out here.
      const r = Math.sqrt((i + 0.5) / n);
      const x = Math.cos(i * GOLDEN) * r;
      const y = Math.sin(i * GOLDEN) * r;
      off = `vec2( ${f(x)} * rot.x - ${f(y)} * rot.y, ${f(x)} * rot.y + ${f(y)} * rot.x )`;
    } else off = `vogelDiskSample( ${i}, ${n}, phi )`;
    const at = `vec3( shadowCoord.xy + ${off} * radius, shadowCoord.z )`;
    list.push(lod ? `textureLod( shadowMap, ${at}, 0.0 )` : `texture( shadowMap, ${at} )`);
  }
  return list.join(' +\n\t\t\t\t\t');
}

// three's PCF filter takes 5 samples, which turns to grain once the penumbra is
// wide. The glade's sun wants a wide, clean penumbra: SHADOW.taps samples on the
// same disk. Applied once, before any material compiles.
let patched = false;
export function patchShadowShaders() {
  if (patched) return;
  patched = true;
  const C = THREE.ShaderChunk;
  const src = C.shadowmap_pars_fragment;
  const n = SHADOW.taps;

  if (!FAST.cover && !FAST.fold) {
    // The old path, kept for comparisons: swap the 5 samples for n, nothing else.
    const a = src.indexOf('shadow = (', src.indexOf('float getShadow( sampler2DShadow shadowMap'));
    const b = src.indexOf(') * 0.2;', a);
    if (a < 0 || b < 0) return; // three changed its filter: keep the stock one
    C.shadowmap_pars_fragment = src.slice(0, a) + `shadow = ( ${taps(n, false)} ) / ${f(n)};` + src.slice(b + ') * 0.2;'.length);
    return;
  }

  const a = src.indexOf('float getShadow( sampler2DShadow shadowMap');
  const b = src.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )', a);
  const call = 'getShadow( directionalShadowMap[ i ],';
  if (a < 0 || b < 0 || (FAST.cover && !C.lights_fragment_begin.includes(call))) {
    // three changed its shadow code: fall back to the old path.
    FAST.cover = FAST.fold = false;
    patched = false;
    return patchShadowShaders();
  }
  // Samples use textureLod: the shadow map has one level, so the value is the
  // same, and a sample that needs no screen derivatives can sit in a real branch
  // (Direct3D would otherwise run both sides of the branch).
  const filter = /* glsl */ `
		${FAST.cover ? 'uniform highp sampler2D sunCover;' : ''}

		float archerSoftShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, vec2 cover ) {

			float shadow = 1.0;

			shadowCoord.xyz /= shadowCoord.w;

			#ifdef USE_REVERSED_DEPTH_BUFFER

				shadowCoord.z -= shadowBias;

			#else

				shadowCoord.z += shadowBias;

			#endif

			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
			bool frustumTest = inFrustum && shadowCoord.z <= 1.0;

			#ifdef USE_REVERSED_DEPTH_BUFFER

				bool lit = false;
				bool dark = false;

			#else

				// cover.x: the nearest depth any sample from here could read.
				// cover.y: one minus the farthest. Zero in both means "unknown".
				bool lit = shadowCoord.z + 1e-6 <= cover.x;
				bool dark = ( 1.0 - shadowCoord.z ) + 1e-6 < cover.y;

			#endif

			if ( frustumTest ) {

				if ( lit ) {

					shadow = 1.0;

				} else if ( dark ) {

					shadow = 0.0;

				} else {

					vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
					vec2 radius = shadowRadius * texelSize;

					// Interleaved gradient noise turns the sample disk per pixel.
					float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
					${FAST.fold ? 'vec2 rot = vec2( cos( phi ), sin( phi ) );' : ''}

					shadow = (
					${taps(n, true)}
					) / ${f(n)};

				}

			}

			${FAST.show ? 'return ( !frustumTest || lit || dark ) ? 1.0 : 0.0;' : ''}
			return mix( 1.0, shadow, shadowIntensity );

		}

		float getShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {

			return archerSoftShadow( shadowMap, shadowMapSize, shadowIntensity, shadowBias, shadowRadius, shadowCoord, vec2( 0.0 ) );

		}
		${
      FAST.cover
        ? /* glsl */ `
		// The first directional light is the sun, and the cover map is made from its shadow map.
		float archerCoveredShadow( int index, sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {

			vec2 cover = index == 0 ? textureLod( sunCover, shadowCoord.xy / shadowCoord.w, 0.0 ).rg : vec2( 0.0 );
			return archerSoftShadow( shadowMap, shadowMapSize, shadowIntensity, shadowBias, shadowRadius, shadowCoord, cover );

		}`
        : ''
    }

	`;
  C.shadowmap_pars_fragment = src.slice(0, a) + filter + src.slice(b);
  if (!FAST.cover) return;
  // Only the PCF filter knows the cover map; any other shadow type keeps its own lookup.
  C.shadowmap_pars_fragment =
    '#if defined( SHADOWMAP_TYPE_PCF )\n#define sunShadow archerCoveredShadow\n#else\n#define sunShadow( i, a, b, c, d, e, g ) getShadow( a, b, c, d, e, g )\n#endif\n' + C.shadowmap_pars_fragment;
  C.lights_fragment_begin = C.lights_fragment_begin.replace(call, 'sunShadow( UNROLLED_LOOP_INDEX, directionalShadowMap[ i ],');
  // Every built-in lit material gets the uniform; its value is set per scene below.
  for (const lib of Object.values(THREE.ShaderLib)) if (lib.uniforms && lib.uniforms.directionalShadowMatrix) lib.uniforms.sunCover = { value: null };
  // A lit material that is not built in (a ShaderMaterial with lights) gets it on
  // first use: a sampler without a value would share a texture unit with the
  // shadow map, and the browser then refuses to draw.
  THREE.Material.prototype.onBeforeRender = function (renderer, scene) {
    const props = renderer.properties.get(this);
    const u = props.uniforms;
    if (!u) return;
    if (!u.sunCover) {
      if (!this.lights) return;
      u.sunCover = { value: null };
      props.uniformsList = null;
    }
    u.sunCover.value = (scene && scene.userData.sunCover) || null;
  };
}

const reduceFrag = /* glsl */ `
precision highp float;
precision highp sampler2D;
uniform sampler2D tDepth;
uniform vec2 uTop;
void main() {
  ivec2 base = ivec2( gl_FragCoord.xy ) * ${CELL};
  ivec2 top = ivec2( uTop );
  float near = 1.0;
  float far = 0.0;
  for ( int y = 0; y < ${CELL}; y ++ ) {
    for ( int x = 0; x < ${CELL}; x ++ ) {
      float d = texelFetch( tDepth, min( base + ivec2( x, y ), top ), 0 ).r;
      near = min( near, d );
      far = max( far, d );
    }
  }
  gl_FragColor = vec4( near, 1.0 - far, 0.0, 1.0 );
}
`;

// Both channels are "smallest wins": nearest depth, and one minus farthest depth.
const spreadFrag = /* glsl */ `
precision highp float;
precision highp sampler2D;
uniform sampler2D tSrc;
uniform vec2 uTop;
uniform vec2 uDir;
uniform int uReach;
void main() {
  ivec2 p = ivec2( gl_FragCoord.xy );
  ivec2 top = ivec2( uTop );
  ivec2 dir = ivec2( uDir );
  vec2 m = vec2( 1.0 );
  for ( int i = - ${MAX_REACH}; i <= ${MAX_REACH}; i ++ ) {
    if ( i < - uReach || i > uReach ) continue;
    m = min( m, texelFetch( tSrc, clamp( p + dir * i, ivec2( 0 ), top ), 0 ).rg );
  }
  gl_FragColor = vec4( m, 0.0, 1.0 );
}
`;
const quadVert = /* glsl */ `void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;

const _corner = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _p = new THREE.Vector3();
const _proj = new THREE.Matrix4();
const _box = new THREE.Box3();
const _clear = new THREE.Color();

/**
 * Takes over drawing the sun's shadow map for one scene.
 * Set the shadow camera's bounds and map size first: they stay the authority for
 * how sharp the shadow is (`bounds` below copies them).
 * Each frame, before the scene is drawn: sunShadow.render(renderer, scene, camera).
 */
export function createSunShadow(scene, sun) {
  const shadow = sun.shadow;
  const sc = shadow.camera;
  const bounds = { left: sc.left, right: sc.right, bottom: sc.bottom, top: sc.top };
  // In shadow texels: the part of the map that is drawn this frame.
  const rect = { x: 0, y: 0, w: 0, h: 0 };
  const blank = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  let span = null; // lowest and highest point of the scene; it only ever grows
  let spanAge = 0;
  let cover = null;
  let coverOk = FAST.cover;

  scene.traverse((o) => o.isLight && o.layers.enable(SUN_LAYER));

  const canFit = () => {
    const pow2 = (v) => (v & (v - 1)) === 0;
    return FAST.fit && typeof shadow.getFrustum === 'function' && pow2(shadow.mapSize.x) && pow2(shadow.mapSize.y);
  };

  // What the view can see, as a rectangle of shadow texels. The view is a box
  // (the camera is orthographic) cut off at the lowest and highest thing in the
  // scene; its eight corners are measured in the light's own frame.
  function fit(camera) {
    const W = shadow.mapSize.x;
    const H = shadow.mapSize.y;
    rect.x = rect.y = 0;
    rect.w = W;
    rect.h = H;
    if (!canFit() || !camera.isOrthographicCamera) return;
    camera.getWorldDirection(_dir);
    if (_dir.y > -0.05) return; // looking along the ground: the view has no end
    // Measured again every couple of seconds, in case something taller is built.
    if (!span || ++spanAge >= 120) {
      spanAge = 0;
      _box.setFromObject(scene);
      const lo = Math.min(-0.5, _box.min.y - 0.5);
      const hi = _box.max.y + 2;
      span = span ? { lo: Math.min(span.lo, lo), hi: Math.max(span.hi, hi) } : { lo, hi };
    }
    const tx = (bounds.right - bounds.left) / W;
    const ty = (bounds.top - bounds.bottom) / H;
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (let i = 0; i < 4; i++) {
      _corner.set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, 0).unproject(camera);
      for (const y of [span.lo, span.hi]) {
        _p.copy(_corner).addScaledVector(_dir, (y - _corner.y) / _dir.y).applyMatrix4(sc.matrixWorldInverse);
        const u = (_p.x - bounds.left) / tx;
        const v = (_p.y - bounds.bottom) / ty;
        u0 = Math.min(u0, u);
        u1 = Math.max(u1, u);
        v0 = Math.min(v0, v);
        v1 = Math.max(v1, v);
      }
    }
    // Room for the filter's reach, the normal-offset lookups, and a texel of slack.
    const pad = shadow.radius + 2.5 + shadow.normalBias / Math.min(tx, ty);
    const lo = (v) => Math.floor((v - pad) / CELL) * CELL;
    const hi = (v) => Math.ceil((v + pad) / CELL) * CELL;
    const x0 = Math.max(0, lo(u0));
    const y0 = Math.max(0, lo(v0));
    const x1 = Math.min(W, hi(u1));
    const y1 = Math.min(H, hi(v1));
    if (x1 <= x0 || y1 <= y0) return; // the view is off the map: draw it all, as before
    rect.x = x0;
    rect.y = y0;
    rect.w = x1 - x0;
    rect.h = y1 - y0;
  }

  // three sets up the shadow camera and its matrix exactly as before, so every
  // depth written and every lookup is the same number, bit for bit. Then the
  // test that decides which objects are drawn into the map is narrowed to the
  // rectangle. Texels outside it may still be written; nothing reads them.
  if (canFit()) {
    const whole = shadow.updateMatrices.bind(shadow);
    shadow.updateMatrices = function (light, camera) {
      whole(light);
      fit(camera);
      const W = this.mapSize.x;
      const H = this.mapSize.y;
      if (rect.w >= W && rect.h >= H) return;
      const tx = (bounds.right - bounds.left) / W;
      const ty = (bounds.top - bounds.bottom) / H;
      _proj.makeOrthographic(
        bounds.left + rect.x * tx,
        bounds.left + (rect.x + rect.w) * tx,
        bounds.bottom + (rect.y + rect.h) * ty,
        bounds.bottom + rect.y * ty,
        sc.near,
        sc.far,
        sc.coordinateSystem,
        sc.reversedDepth,
      );
      _proj.multiply(sc.matrixWorldInverse);
      this.getFrustum().setFromProjectionMatrix(_proj, sc.coordinateSystem, sc.reversedDepth);
    };
  }

  function makeCover(renderer) {
    const gl = renderer.getContext();
    if (!renderer.capabilities.isWebGL2 && !gl.createSampler) return null;
    if (!renderer.extensions.has('EXT_color_buffer_float') || renderer.state.buffers.depth.getReversed()) return null;
    const target = () => {
      const t = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, format: THREE.RGFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      t.texture.generateMipmaps = false;
      return t;
    };
    const mat = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: quadVert, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    // The shadow map is set up for compare lookups. This sampler reads its plain depth.
    const raw = gl.createSampler();
    gl.samplerParameteri(raw, gl.TEXTURE_COMPARE_MODE, gl.NONE);
    gl.samplerParameteri(raw, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.samplerParameteri(raw, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.samplerParameteri(raw, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.samplerParameteri(raw, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return {
      gl,
      raw,
      a: target(),
      b: target(),
      out: target(),
      reduce: mat(reduceFrag, { tDepth: { value: null }, uTop: { value: new THREE.Vector2() } }),
      spread: mat(spreadFrag, { tSrc: { value: null }, uTop: { value: new THREE.Vector2() }, uDir: { value: new THREE.Vector2() }, uReach: { value: 1 } }),
      quad: new FullScreenQuad(null),
    };
  }

  function drawCover(renderer) {
    if (!cover) {
      cover = makeCover(renderer);
      if (!cover) {
        coverOk = false;
        return;
      }
    }
    const { gl, raw, a, b, out, reduce, spread, quad } = cover;
    const W = Math.ceil(shadow.mapSize.x / CELL);
    const H = Math.ceil(shadow.mapSize.y / CELL);
    for (const t of [a, b, out]) if (t.width !== W || t.height !== H) t.setSize(W, H);
    // Cells of the drawn rectangle. Everything else is cleared to "unknown".
    const cx = Math.floor(rect.x / CELL);
    const cy = Math.floor(rect.y / CELL);
    const cw = Math.ceil((rect.x + rect.w) / CELL) - cx;
    const ch = Math.ceil((rect.y + rect.h) / CELL) - cy;
    // A sample lands up to `radius` texels away and reads one more texel beyond.
    const reach = Math.min(MAX_REACH, Math.ceil((shadow.radius + 1.5) / CELL));
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(_clear);
    renderer.setClearColor(0x000000, 0);
    const pass = (target, material) => {
      target.viewport.set(cx, cy, cw, ch);
      renderer.setRenderTarget(target);
      renderer.clear();
      quad.material = material;
      quad.render(renderer);
    };
    reduce.uniforms.tDepth.value = shadow.map.depthTexture;
    reduce.uniforms.uTop.value.set(shadow.mapSize.x - 1, shadow.mapSize.y - 1);
    gl.bindSampler(0, raw);
    pass(a, reduce);
    gl.bindSampler(0, null);
    if (!cover.checked) {
      // The plain-depth sampler was bound to texture unit 0, where three puts a
      // material's first texture. Make sure of it once; if a later three puts it
      // elsewhere, go without the cover map instead of reading the wrong thing.
      cover.checked = true;
      const program = renderer.properties.get(reduce).currentProgram?.program;
      const at = program && gl.getUniformLocation(program, 'tDepth');
      if (!at || gl.getUniform(program, at) !== 0) {
        coverOk = false;
        scene.userData.sunCover = null;
        renderer.setClearColor(_clear, alpha);
        return;
      }
    }
    spread.uniforms.uTop.value.set(W - 1, H - 1);
    spread.uniforms.uReach.value = reach;
    spread.uniforms.tSrc.value = a.texture;
    spread.uniforms.uDir.value.set(1, 0);
    pass(b, spread);
    spread.uniforms.tSrc.value = b.texture;
    spread.uniforms.uDir.value.set(0, 1);
    pass(out, spread);
    renderer.setClearColor(_clear, alpha);
    scene.userData.sunCover = out.texture;
  }

  const api = {
    bounds,
    rect,
    get cover() {
      return scene.userData.sunCover || null;
    },
    // Draws the shadow map (and its cover map) for this frame. The scene's own
    // render calls then reuse it: renderer.shadowMap.autoUpdate must be off.
    render(renderer, scn, camera, clock) {
      const target = renderer.getRenderTarget();
      const mask = camera.layers.mask;
      rect.x = rect.y = 0;
      rect.w = shadow.mapSize.x;
      rect.h = shadow.mapSize.y;
      camera.layers.set(SUN_LAYER);
      renderer.shadowMap.needsUpdate = true;
      renderer.setRenderTarget(blank);
      renderer.render(scn, camera);
      camera.layers.mask = mask;
      if (coverOk && shadow.map) {
        clock?.mark('shadow cover');
        drawCover(renderer);
      } else scene.userData.sunCover = null;
      renderer.setRenderTarget(target);
    },
  };
  // Without `once`, three draws the shadow map inside the color pass, as it did.
  if (FAST.once) scene.userData.sunShadow = api;
  return api;
}
