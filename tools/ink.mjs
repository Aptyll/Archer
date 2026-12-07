// Ink check: the outline pass of src/ink.js still finds the parts of a model and
// still puts a sane amount of ink on the picture.
//
//   npm run ink
//
// 1. Parts (no browser): simple shapes split where they should. A ball is one part,
//    a box six, two merged balls two, a boulder with shallow facets one.
// 2. Ink on a staged still of the glade (`?shot=1&ink=show:2` paints the ink alone):
//    some of the picture is ink, most is not, and the old pass (`?ink=0`) still draws.
// It cannot say whether the lines look good: `npm run outlines` makes stills for eyes.
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { inkParts } from '../src/ink.js';

let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? '  (' + detail + ')' : ''}`);
  if (!ok) failed++;
};

// ---- 1. Parts ----
const parts = (name, geo, want) => {
  const got = inkParts(geo);
  check(`parts: ${name} is ${want}`, got === want, `found ${got}`);
};
const ball = (r, x = 0) => new THREE.SphereGeometry(r, 12, 8).toNonIndexed().translate(x, 0, 0);
parts('a ball', new THREE.SphereGeometry(1, 16, 12), 1);
parts('a box', new THREE.BoxGeometry(1, 1, 1), 6);
parts('a round post (side and two ends)', new THREE.CylinderGeometry(1, 1, 2, 16), 3);
parts('a six-sided post with flat faces', new THREE.CylinderGeometry(1, 1, 2, 6).toNonIndexed(), 3);
parts('two balls merged into one mesh', mergeGeometries([ball(1), ball(0.5, 1)]), 2);
const rock = new THREE.IcosahedronGeometry(1, 0);
rock.computeVertexNormals();
parts('a faceted boulder with shallow facets', rock, 1);
parts('a ring', new THREE.TorusGeometry(1, 0.3, 8, 16), 1);
{
  const geo = new THREE.BoxGeometry(1, 1, 1);
  inkParts(geo);
  const a = geo.attributes.inkPart;
  check('parts: every vertex gets a part number', !!a && a.count === geo.attributes.position.count);
}

// ---- 2. Ink on the picture ----
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');
const { preview } = await import('vite');
const server = await preview({ logLevel: 'error', preview: { port: 4179, host: '127.0.0.1' } });
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

// Share of the picture that is dark, on a still of the ink alone (white paper, dark ink).
async function inkShare(query) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${base}?shot=1&hud=0&fog=0&atmo=cloudShade:0,rimShade:0&${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 300000, polling: 250 });
  await page.waitForTimeout(500);
  const png = await page.screenshot();
  const share = await page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
    const c = new OffscreenCanvas(img.width, img.height);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    let dark = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 300) dark++;
    return dark / (d.length / 4);
  }, png.toString('base64'));
  await page.close();
  return { share, errors };
}

try {
  const [now, off, old] = await Promise.all([inkShare('ink=show:2'), inkShare('ink=show:2,width:0.01,gap:99,fold:99,crease:179,loose:99,mixed:99'), inkShare('ink=0')]);
  check('ink: the still draws without errors', now.errors.length === 0, now.errors[0] || '');
  check('ink: some of the picture is ink', now.share > 0.004, `${(now.share * 100).toFixed(2)}% of pixels`);
  check('ink: most of the picture is not', now.share < 0.08, `${(now.share * 100).toFixed(2)}% of pixels`);
  // Health bars are dark too, so "none" is "far less", not zero.
  check('ink: no line without a gap or a crease', off.share < now.share * 0.25, `${(off.share * 100).toFixed(2)}% of pixels`);
  check('ink: the old pass (?ink=0) still draws', old.errors.length === 0, old.errors[0] || '');
} finally {
  await browser.close();
  await new Promise((res) => server.httpServer.close(res));
}

if (failed) {
  console.error(`INK FAIL: ${failed} check${failed > 1 ? 's' : ''} failed.`);
  process.exit(1);
}
console.log('Ink: all checks passed.');
