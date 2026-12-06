// Small seeded RNG so every art style shares the exact same arena layout.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash3(x, y, z) {
  const k =
    (Math.round(x * 997) * 73856093) ^
    (Math.round(y * 997) * 19349663) ^
    (Math.round(z * 997) * 83492791);
  const r = mulberry32(k >>> 0);
  return [r(), r(), r()];
}
