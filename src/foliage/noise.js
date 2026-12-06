// Small deterministic noise and sampling helpers for foliage placement.
import { mulberry32 } from '../rng.js';

export function makeNoise(seed = 1) {
  const perm = new Uint8Array(512);
  const r = mulberry32(seed);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const val = new Float32Array(256).map(() => r());
  const lerp = (a, b, t) => a + (b - a) * t;
  const fade = (t) => t * t * (3 - 2 * t);
  const n2 = (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const X = xi & 255;
    const Y = yi & 255;
    const a = val[perm[X + perm[Y]]];
    const b = val[perm[X + 1 + perm[Y]]];
    const c = val[perm[X + perm[Y + 1]]];
    const d = val[perm[X + 1 + perm[Y + 1]]];
    const u = fade(xf);
    return lerp(lerp(a, b, u), lerp(c, d, u), fade(yf));
  };
  const fbm = (x, y, oct = 3) => {
    let s = 0;
    let a = 0.5;
    let f = 1;
    let norm = 0;
    for (let i = 0; i < oct; i++) {
      s += n2(x * f + i * 17.3, y * f - i * 9.1) * a;
      norm += a;
      a *= 0.5;
      f *= 2.03;
    }
    return s / norm;
  };
  return { n2, fbm };
}

export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// Dart-throwing Poisson disc inside an annulus, with an acceptance test.
export function poisson(rng, { minR, maxR, minDist, tries = 4000, accept = () => true }) {
  const out = [];
  const cell = minDist / Math.SQRT2;
  const grid = new Map();
  const key = (x, z) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  for (let i = 0; i < tries; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(minR * minR + rng() * (maxR * maxR - minR * minR));
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const cx = Math.floor(x / cell);
    const cz = Math.floor(z / cell);
    let ok = true;
    for (let dx = -2; dx <= 2 && ok; dx++)
      for (let dz = -2; dz <= 2 && ok; dz++) {
        const q = grid.get(`${cx + dx},${cz + dz}`);
        if (q && Math.hypot(q.x - x, q.z - z) < minDist) ok = false;
      }
    if (!ok || !accept(x, z, r, rng)) continue;
    const pt = { x, z, r };
    grid.set(key(x, z), pt);
    out.push(pt);
  }
  return out;
}

// Gaussian-ish offset for natural clumps.
export const gauss = (rng) => (rng() + rng() + rng() - 1.5) / 1.5;

export function shuffle(rng, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
