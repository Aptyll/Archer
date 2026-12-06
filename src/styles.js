import * as THREE from 'three';

// The art style (toon with ink outlines): palette, material factory, geometry
// detail, lighting and a post-processing grade. Game code never hardcodes a color.

function toonRamp(levels) {
  const data = new Uint8Array(levels.length * 4);
  levels.forEach((v, i) => data.set([v, v, v, 255], i * 4));
  const tex = new THREE.DataTexture(data, levels.length, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

let ramp = null;
const getRamp = () => (ramp ??= toonRamp([110, 185, 255]));

export const STYLES = {
  toon: {
    id: 'toon',
    label: 'Toon with outlines',
    blurb: 'Banded cel shading, ink outlines and punchy saturated color. Cartoon-y and very readable.',
    background: '#24703c',
    detail: 1,
    jitter: 0,
    treeKinds: ['puff', 'puff', 'pine'],
    rockKind: 'chunky',
    hemi: ['#ffffff', '#6a5a8a', 0.9],
    sun: ['#fff6e0', 2.4],
    sunDir: [-0.5, 1, 0.45],
    shadowRadius: 1,
    exposure: 1.0,
    fog: null,
    post: { outline: 1, thickness: 1.25, outlineColor: '#1e1b2e', vignette: 0.2, saturation: 1.0, warmth: 0.0 },
    palette: {
      floor: '#2f8a4a', floor2: '#24703c', canopy: '#25a050', canopy2: '#5fcf4a', stump: '#a86a3a', stumpTop: '#f2c98a', mushCap: '#9d5cff', mushStem: '#fff3dc', mushDot: '#ffffff', spitter: '#d65ad0', spitterLip: '#7d2f78', thorn: '#ff5a1f', firefly: '#6ff0ff', playerFx: '#bff8ff', danger: '#ff5a1f', moss: '#5cc85a',
      grass: '#78c95c', grass2: '#62b452', dirt: '#d9b47e', plaza: '#d8d2e6', plazaEdge: '#a69fbd',
      cliff: '#b98a5e', cliff2: '#8e6544', water: '#2fb4f5', foam: '#ffffff',
      rock: '#9aa3b8', wood: '#9a5d34', leaf: '#3fbf5a', leaf2: '#8fe04a',
      tunic: '#8a5a36', hood: '#2fa05a', cape: '#24804a', skin: '#ffcfa0', boots: '#5b3626', belt: '#7a4526',
      bow: '#a8602c', string: '#fff6e0', arrow: '#f2dcae', fletch: '#ffffff', tip: '#7c8aa0',
      slime: '#5fe05a', slime2: '#b07bff', slimeBig: '#ff9a3c', eye: '#1e1b2e',
      flowers: ['#ffe14d', '#ff6fa8', '#ffffff', '#6fd0ff'],
      accent: '#ffe14d', flame: '#ffb02e', dust: '#fff3d6',
    },
    material(color) {
      return new THREE.MeshToonMaterial({ color, gradientMap: getRamp() });
    },
  },
};

export function matCache(S) {
  const cache = new Map();
  return (color) => {
    if (!cache.has(color)) cache.set(color, S.material(color));
    return cache.get(color);
  };
}

// Segment count scaled by the style's detail level.
export const segFor = (S) => (n) => Math.max(3, Math.round(n * S.detail));
