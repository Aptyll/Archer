import { makeNoise, smooth, clamp01 } from './noise.js';
import { mulberry32 } from '../rng.js';

// The "field" answers: what is the ground like at (x, z)? Every layer (ground
// colors, grass, flowers, ferns) reads from it, so they agree with each other.
// All distances scale from the arena radius R, so a bigger map just works.
export function createField({ R, playR, centerR, props, colliders, seed = 7 }) {
  const N = makeNoise(seed);
  const rng = mulberry32(seed * 31 + 5);

  // Game trails: worn dirt paths winding in from the forest toward the center.
  const trails = [];
  const nTrails = Math.max(2, Math.round(R / 6));
  const a0 = rng() * Math.PI * 2;
  for (let i = 0; i < nTrails; i++) {
    const base = a0 + (i / nTrails) * Math.PI * 2 + (rng() - 0.5) * 0.7;
    const pts = [];
    for (let r = R + 6; r >= centerR * 0.6; r -= 0.6) {
      const a = base + (N.n2(r * 0.12, i * 13.7) - 0.5) * 1.1;
      pts.push([Math.cos(a) * r, Math.sin(a) * r, 0.42 + 0.22 * clamp01(r / R)]);
    }
    trails.push(pts);
  }

  const glade = props.filter((p) => p.kind !== 'ring');
  const ring = props.filter((p) => p.kind === 'ring');

  function pathDist(x, z) {
    let best = 1e9;
    for (const pts of trails) {
      for (let k = 0; k < pts.length - 1; k++) {
        const [ax, az, w] = pts[k];
        const [bx, bz] = pts[k + 1];
        const vx = bx - ax;
        const vz = bz - az;
        const t = clamp01(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz));
        const d = Math.hypot(x - ax - vx * t, z - az - vz * t) - w;
        if (d < best) best = d;
      }
    }
    return best;
  }

  function propNear(x, z, list, reach) {
    let v = 0;
    for (const p of list) {
      const d = Math.hypot(x - p.x, z - p.z) - p.r;
      if (d < reach) v = Math.max(v, 1 - Math.max(0, d) / reach);
    }
    return v;
  }

  function sample(x, z) {
    const r = Math.hypot(x, z);
    const n1 = N.fbm(x * 0.09, z * 0.09);
    const n2 = N.fbm(x * 0.21 + 40, z * 0.21 - 12, 2);
    const pd = pathDist(x, z + (n2 - 0.5) * 0.6);
    const center = 1 - smooth(centerR - 0.5, centerR + 0.35, r + (n2 - 0.5) * 0.9);
    const path = Math.max(1 - smooth(-0.2, 0.25, pd), center);
    const pathEdge = Math.max(1 - smooth(0.1, 0.8, pd), 1 - smooth(centerR, centerR + 0.9, r));
    const nearGlade = propNear(x, z, glade, 2.2);
    const nearRing = propNear(x, z, ring, 1.6);
    const prop = Math.max(nearGlade, nearRing * 0.8);
    const forest = smooth(R - 0.8, R + 2.6, r + (n1 - 0.5) * 3.0);
    const edge = smooth(playR * 0.5, playR + 0.6, r);
    const moss = clamp01(Math.max(nearGlade * 1.1, smooth(0.55, 0.7, n1) * (0.35 + edge * 0.6)) * (1 - path));
    const litter = clamp01((smooth(0.5, 0.75, N.fbm(x * 0.07 + 70, z * 0.07 - 30)) * (0.25 + edge * 0.9) + nearGlade * 0.45) * (1 - path));
    // How lush the vegetation is: calm center, thick edges, clumps near props.
    const lush = clamp01((0.1 + 0.8 * edge ** 1.6 + 0.6 * prop + (n1 - 0.5) * 0.55) * (1 - path * 0.9) * (1 - center));
    return { r, path, pathEdge, moss, litter, forest, lush, prop, edge, n1, n2 };
  }

  function blocked(x, z, pad = 0) {
    for (const c of colliders) if (Math.hypot(c.x - x, c.z - z) < c.r + pad) return true;
    return false;
  }

  return { R, playR, centerR, props, glade, ring, trails, sample, blocked, noise: N };
}
