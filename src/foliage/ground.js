import * as THREE from 'three';

// Ground base: one plane whose vertices carry layer masks (moss, path, leaf
// litter, forest floor). The fragment shader turns them into crisp toon
// blotches with a little noise so the edges never look like a grid.
export function buildGround(S, field, FP, U) {
  const R = field.R;
  const half = R + 17;
  const step = 0.55;
  const segs = Math.ceil((half * 2) / step);
  const geo = new THREE.PlaneGeometry(half * 2, half * 2, segs, segs);
  geo.rotateX(-Math.PI / 2);
  geo.deleteAttribute('uv');
  const p = geo.attributes.position;
  const mask = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    if (Math.hypot(x, z) > R + 15) {
      mask.set([0, 0, 0, 1], i * 4);
      continue;
    }
    const s = field.sample(x, z);
    // Grassy floor only (Noah, 12/6): no moss, dirt or leaf litter. Light and
    // dark grass variation comes from the shader; the forest floor darkens the rim.
    mask.set([0, 0, 0, s.forest], i * 4);
  }
  geo.setAttribute('aMask', new THREE.BufferAttribute(mask, 4));

  const mat = S.material('#ffffff');
  if ('flatShading' in mat) mat.flatShading = false;
  const col = (k) => new THREE.Color(FP[k]);
  const GU = {
    gGround: { value: col('ground') },
    gGroundLight: { value: col('groundLight') },
    gMoss: { value: col('moss') },
    gMossDeep: { value: col('mossDeep') },
    gPath: { value: col('path') },
    gPathEdge: { value: col('pathEdge') },
    gLitter: { value: col('litter') },
    gForest: { value: col('forest') },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, GU);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aMask;\nvarying vec4 vMask;\nvarying vec2 vGW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMask = aMask;\nvGW = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec4 vMask;
varying vec2 vGW;
uniform vec3 gGround, gGroundLight, gMoss, gMossDeep, gPath, gPathEdge, gLitter, gForest;
float gHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float gNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), u.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), u.x), u.y);
}`
      )
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        `float gn = gNoise(vGW * 1.4) * 0.6 + gNoise(vGW * 3.7) * 0.4 - 0.5;
  vec3 gc = mix(gGround, gGroundLight, smoothstep(0.56, 0.6, gNoise(vGW * 0.2 + 7.0) + gn * 0.12));
  float m = smoothstep(0.42, 0.47, vMask.r + gn * 0.3);
  gc = mix(gc, gMoss, m);
  gc = mix(gc, gMossDeep, smoothstep(0.72, 0.77, vMask.r + gn * 0.3) * m);
  gc = mix(gc, gLitter, smoothstep(0.45, 0.5, vMask.b + gn * 0.3));
  gc = mix(gc, gPathEdge, smoothstep(0.34, 0.39, vMask.g + gn * 0.25));
  gc = mix(gc, gPath, smoothstep(0.66, 0.71, vMask.g + gn * 0.2));
  gc = mix(gc, gForest, smoothstep(0.45, 0.52, vMask.a + gn * 0.35));
  vec4 diffuseColor = vec4( diffuse * gc, opacity );`
      );
  };
  mat.customProgramCacheKey = () => 'fol-ground';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.position.y = 0.01;
  // Cheap forest floor beyond the detailed patch.
  const far = S.material(FP.forest);
  const farMesh = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), far);
  farMesh.rotation.x = -Math.PI / 2;
  farMesh.position.y = -0.005;
  farMesh.receiveShadow = true;
  const g = new THREE.Group();
  g.add(mesh, farMesh);
  return g;
}
