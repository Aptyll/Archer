import * as THREE from 'three';

// Each art style is a bundle of: palette, material factory, geometry detail,
// lighting and a post-processing grade. The game code never hardcodes a color.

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
  lowpoly: {
    id: 'lowpoly',
    label: 'Low-poly flat',
    blurb: 'Faceted shapes, flat shading and crisp shadows. Clean, readable, a little bit diorama.',
    background: '#2f5528',
    detail: 0.45,
    jitter: 0.18,
    treeKinds: ['pine', 'ico', 'pine'],
    rockKind: 'facet',
    hemi: ['#e4f4ff', '#5b4a35', 1.15],
    sun: ['#fff0d2', 2.7],
    sunDir: [-0.55, 1, 0.35],
    shadowRadius: 1,
    exposure: 1.0,
    fog: null,
    post: { outline: 0, thickness: 1, outlineColor: '#000000', vignette: 0.22, saturation: 1.08, warmth: 0.02 },
    palette: {
      floor: '#3f6b35', floor2: '#2f5528', canopy: '#2f7a3a', canopy2: '#3f9440', stump: '#9a6a3c', stumpTop: '#e0b878', mushCap: '#a46bff', mushStem: '#f4ead2', mushDot: '#ffffff', spitter: '#c44bbd', spitterLip: '#7a2a6e', thorn: '#ff5a1f', firefly: '#7ff6ff', playerFx: '#bff8ff', danger: '#ff5a1f', moss: '#6aa84f',
      grass: '#86c050', grass2: '#6aa840', dirt: '#c9a774', plaza: '#c9c2b2', plazaEdge: '#a39b8b',
      cliff: '#9b7f5c', cliff2: '#7c6447', water: '#3fb0d8', foam: '#e8fbff',
      rock: '#a3a8ad', wood: '#8a5a2e', leaf: '#4f9e38', leaf2: '#78c043',
      tunic: '#7a5a3a', hood: '#2f7d47', cape: '#2a6b3e', skin: '#f3c69a', boots: '#5a3b24', belt: '#6b4423',
      bow: '#8b5426', string: '#f4ecd8', arrow: '#e9d6a8', fletch: '#f4f4f4', tip: '#6f7880',
      slime: '#7ad957', slime2: '#9b6bff', slimeBig: '#f29e38', eye: '#1b1a24',
      flowers: ['#ffe066', '#ff8fab', '#ffffff', '#9ad1ff'],
      accent: '#ffd54a', flame: '#ffb43b', dust: '#efe2c4',
    },
    material(color) {
      return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.9, metalness: 0 });
    },
  },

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

  pastel: {
    id: 'pastel',
    label: 'Soft pastel',
    blurb: 'Rounded shapes, gentle light, airy haze and a soft lilac line. Cozy storybook mood.',
    background: '#8bb98e',
    detail: 1.6,
    jitter: 0,
    treeKinds: ['lolli', 'lolli', 'blossom'],
    rockKind: 'pebble',
    hemi: ['#fff7fb', '#b9a0d6', 1.55],
    sun: ['#ffeedd', 1.9],
    sunDir: [-0.45, 1, 0.55],
    shadowRadius: 5,
    exposure: 1.0,
    fog: ['#e9dcea', 50, 92],
    post: { outline: 0.4, thickness: 1, outlineColor: '#8b6fa3', vignette: 0.28, saturation: 0.95, warmth: 0.015 },
    palette: {
      floor: '#9cc79a', floor2: '#8bb98e', canopy: '#8fcf9f', canopy2: '#f4b3c6', stump: '#d3ab92', stumpTop: '#f6e1c8', mushCap: '#cdb0ff', mushStem: '#fff6ec', mushDot: '#ffffff', spitter: '#e8a6e0', spitterLip: '#b77aae', thorn: '#ff6a3a', firefly: '#b8f6ff', playerFx: '#bff8ff', danger: '#ff5a1f', moss: '#b3dba6',
      grass: '#bde3a6', grass2: '#a5d798', dirt: '#f3d9b6', plaza: '#f1e9f4', plazaEdge: '#d8c9e3',
      cliff: '#ecc8ad', cliff2: '#d9ab92', water: '#a6dcef', foam: '#ffffff',
      rock: '#dcd5ea', wood: '#c9a08a', leaf: '#9fd9a8', leaf2: '#f7b9cb',
      tunic: '#d9b8a0', hood: '#8fcfa4', cape: '#7cbf95', skin: '#ffdcc4', boots: '#b48c7c', belt: '#c49b86',
      bow: '#d29f7c', string: '#fffaf2', arrow: '#f6e6c8', fletch: '#ffffff', tip: '#b5b9cf',
      slime: '#a8e6a0', slime2: '#c3b0ff', slimeBig: '#ffc995', eye: '#5a4a6e',
      flowers: ['#fff2a8', '#ffc2d4', '#ffffff', '#c7e4ff'],
      accent: '#fff09a', flame: '#ffd59a', dust: '#fff6ee',
    },
    material(color) {
      return new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0 });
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

// Segment count scaled by style detail (low-poly gets chunky, pastel gets round).
export const segFor = (S) => (n) => Math.max(3, Math.round(n * S.detail));
