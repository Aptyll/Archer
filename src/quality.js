// Render quality presets. Desktop keeps `high`, which is exactly what the game drew
// before this file existed. Phones and tablets get `mobile`: the same picture at a
// lower cost, because a phone GPU is several times weaker and its screen is small.
// `?quality=high` or `?quality=mobile` forces one (for stills, checks and comparing).
//
// What a preset holds, and who reads it:
//   dprCap, maxPixels  main.js      render resolution: device pixels per CSS pixel, and a
//                                   ceiling on the pixels drawn per frame (big tablets)
//   adaptive           main.js      lower the resolution while the frame rate is poor
//   shadowMap          atmosphere   side of the sun's shadow map, in texels
//   shadowTaps         atmosphere   samples of the soft-shadow filter (baked into shaders)
//   bloom              atmosphere   the soft glow pass
//   foliage            foliage      ground cover density on a first visit (saved choice wins)
import { MOBILE } from './touch.js';

const PRESETS = {
  high: { name: 'high', dprCap: 2, maxPixels: Infinity, adaptive: false, shadowMap: 4096, shadowTaps: 12, bloom: true, foliage: 'high' },
  mobile: { name: 'mobile', dprCap: 1.5, maxPixels: 1.7e6, adaptive: true, shadowMap: 2048, shadowTaps: 6, bloom: false, foliage: 'low' },
};

const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const asked = params.get('quality');
export const QUALITY = { ...(PRESETS[asked] || (MOBILE ? PRESETS.mobile : PRESETS.high)) };
// Checks and stills run on software rendering: a frame-rate governor would only blur them.
if (params.has('test') || params.has('shot') || params.has('perf')) QUALITY.adaptive = false;

// ---- Adaptive resolution (mobile preset only) ----
// Phones differ by ten times in speed and this game cannot know which one it is on, so
// it watches its own frame rate: a slow stretch lowers the render resolution one step,
// a long smooth stretch raises it one step again. A step up that does not hold is not
// tried twice.
export const GOVERNOR = {
  window: 1.5, // seconds of frames per verdict
  slowFps: 42, // below this average, step down
  fastFps: 57, // above this for `patience` windows in a row, step up
  patience: 6,
  step: 0.85, // each step scales resolution by this
  floor: 0.55, // never below this share of the preset's resolution
  warmup: 3, // seconds after start that do not count (shaders compile, assets settle)
};
let scale = 1;
let ceiling = 1;
let acc = 0;
let frames = 0;
let age = 0;
let smooth = 0;

// Device pixels per CSS pixel to render at, for a canvas of w by h CSS pixels.
QUALITY.dpr = (w, h) => {
  const dpr = Math.min(window.devicePixelRatio || 1, QUALITY.dprCap);
  const budget = Math.sqrt(QUALITY.maxPixels / Math.max(1, w * h));
  return Math.max(0.5, Math.min(dpr, budget) * scale);
};

// Feed it every frame's real duration. Returns true when the resolution changed and
// the caller must resize its render targets.
QUALITY.watch = (dt) => {
  if (!QUALITY.adaptive || !(dt > 0) || dt > 0.25) return false; // paused or in the background
  age += dt;
  if (age < GOVERNOR.warmup) return false;
  acc += dt;
  frames++;
  if (acc < GOVERNOR.window) return false;
  const fps = frames / acc;
  acc = frames = 0;
  if (fps < GOVERNOR.slowFps && scale > GOVERNOR.floor) {
    // A step up that just failed: remember not to climb back there.
    if (smooth < 0) ceiling = scale;
    scale = Math.max(GOVERNOR.floor, scale * GOVERNOR.step);
    smooth = 0;
    return true;
  }
  if (fps > GOVERNOR.fastFps && scale < ceiling * GOVERNOR.step + 1e-6) {
    if (++smooth >= GOVERNOR.patience) {
      scale = Math.min(1, scale / GOVERNOR.step);
      smooth = -1; // on trial: a slow window right after this lowers the ceiling
      return true;
    }
  } else if (smooth > 0 || fps <= GOVERNOR.fastFps) smooth = 0;
  return false;
};
Object.defineProperty(QUALITY, 'scale', { get: () => scale });
