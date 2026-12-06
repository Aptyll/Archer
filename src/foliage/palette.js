import * as THREE from 'three';

// Foliage colors stay in muted cool greens and teals. No orange-red anywhere:
// that hue is reserved for danger. Flowers are pale and cool.
const TOON = {
  ground: '#5aa868',
  groundLight: '#6fb874',
  moss: '#3e9a72',
  mossDeep: '#2f8466',
  path: '#9f9c80',
  pathEdge: '#7f9f72',
  litter: '#7f9e64',
  forest: '#2a6a50',
  grass: ['#4a9e6b', '#60b574', '#80cb88'],
  grassTip: '#c4f2c0',
  tall: ['#347f62', '#4a9a70', '#5fae7e'],
  tallTip: '#a8e4b4',
  fern: ['#2c8466', '#3c9c74', '#52b07e'],
  bush: ['#358f62', '#3f9c6c', '#338770', '#48a674'],
  bushTip: '#9ad9a6',
  clover: ['#46a978', '#57b884'],
  flowers: { daisy: '#f1f7f2', bell: '#93c4ff', lavender: '#b5a4f5', star: '#86e6d4' },
  flowerCenter: '#eef0c8',
  stem: '#3d9468',
  mushCap: ['#cbbcff', '#e6f2ee'],
  mushStem: '#f2f1ea',
  vine: '#2f7c5e',
  vineLeaf: '#47a576',
  litterLeaf: ['#7f9a5a', '#6c9468', '#93a96c', '#5f8f6a'],
  driftLeaf: ['#8cc88c', '#6fb48c', '#a6cc8e'],
  pollen: '#e6fff6',
  butterfly: ['#bfe4ff', '#eef4ff', '#cbbcff'],
};

export function foliagePalette(S) {
  if (S.id !== 'pastel') return TOON;
  // Soft pastel: same hues, lifted toward white.
  const lift = (c) => '#' + new THREE.Color(c).lerp(new THREE.Color('#f4fff8'), 0.32).getHexString();
  const walk = (v) => (Array.isArray(v) ? v.map(walk) : typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : lift(v));
  return walk(TOON);
}
