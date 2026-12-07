// Wallpaper and showcase stills through the ?capture=1 hook, with a free camera.
// node tools/wallpaper.mjs <baseUrl> <outDir> [shot,shot,...]
// Each shot is rendered at 1920 x 1080 CSS pixels and device scale 2 (3840 x 2160), the way
// the game draws on a 4K desktop. The 2560 x 1440 copy is made from it with ffmpeg.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');
const [base = 'http://localhost:5173/', out = 'shots', only] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const shots = (await import(path.resolve(process.env.SHOTS || 'tools/wallpaper-shots.mjs'))).default;

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

async function run(name, sc) {
  const t0 = Date.now();
  const [w, h] = sc.size || [1920, 1080];
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: process.env.DRAFT ? 1 : sc.dpr || 2 });
  page.on('pageerror', (e) => console.log(name, 'pageerror', e.message));
  page.on('console', (m) => m.type() === 'error' && console.log(name, 'console', m.text()));
  await page.addInitScript((seed) => {
    let s = seed;
    Math.random = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  }, sc.seed || 20261207);
  await page.goto(`${base}?capture=1&warmup=0&${sc.query || ''}`);
  await page.waitForFunction(() => !!window.__cap);
  await page.addStyleTag({ content: `#fps, #dev, .lil-gui { display: none !important; } ${sc.css || ''}` });
  await page.evaluate(`(${sc.setup.toString()})()`);
  await page.evaluate(() => window.__cap.snapCamera());
  if (sc.aim) {
    // Aim along the direction to the target, at a point that is surely on screen.
    const [mx, my] = await page.evaluate(([x, z]) => {
      const c = window.__cap;
      const [hx, hy] = c.screen(c.player.pos.x, c.player.pos.z);
      const [tx, ty] = c.screen(x, z);
      const d = Math.hypot(tx - hx, ty - hy) || 1;
      const k = Math.min(1, (innerHeight * 0.3) / d);
      return [hx + (tx - hx) * k, hy + (ty - hy) * k];
    }, sc.aim);
    await page.mouse.move(mx, my);
    if (sc.draw) await page.mouse.down();
  }
  // Step the world so wind, fireflies and animation are mid-motion, then pose the camera.
  const steps = sc.seconds ?? 1.2;
  const clicks = [...(sc.clicks || [])];
  const stepH = sc.clicks ? 0.05 : 0.2;
  for (let t = 0; t < steps - 1e-6; t += stepH) {
    while (clicks.length && t >= clicks[0][0]) {
      const [, what] = clicks.shift();
      if (what === 'up') await page.mouse.up();
      else await page.mouse.down();
    }
    await page.evaluate((dt) => window.__cap.step(dt, 1 / 60), Math.min(stepH, steps - t));
    if (sc.during) await page.evaluate(`(${sc.during.toString()})(${t})`);
  }
  if (sc.cam) {
    await page.evaluate((c) => {
      const { camera, THREE, world, vision } = window.__cap;
      const D = Math.PI / 180;
      const pitch = c.pitch * D;
      const yaw = (45 + (c.yaw || 0)) * D;
      const look = (c.look.length === 2 ? new THREE.Vector3(c.look[0], 0, c.look[1]) : new THREE.Vector3(c.look[0], c.look[1], c.look[2]));
      const dist = 60;
      camera.position.set(look.x + Math.sin(yaw) * Math.cos(pitch) * dist, look.y + Math.sin(pitch) * dist, look.z + Math.cos(yaw) * Math.cos(pitch) * dist);
      camera.lookAt(look);
      camera.zoom = c.zoom || 1;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      world.foliage.uniforms.uCutWide.value = c.clear ?? 0;
      vision.fade = c.fog ?? 0;
      // Fireflies and pollen are sized in screen pixels for the play view (zoom 1). Scale them
      // with the zoom so they keep the size they have in the game next to the world.
      window.__cap.scene.traverse((o) => { if (o.isPoints && !o.userData.wpSized) { o.material.size *= c.zoom || 1; o.userData.wpSized = true; } });
    }, sc.cam);
  }
  // Low cameras look through the near side of the forest. Hide tall things (trees, big
  // rocks) that stand between the camera and the look point, more than `cull` metres closer.
  if (sc.cam && sc.cam.cull !== undefined) {
    const n = await page.evaluate((c) => {
      const { camera, THREE, scene, hunters, enemies } = window.__cap;
      const D = Math.PI / 180;
      const yaw = (45 + (c.yaw || 0)) * D;
      const pitch = c.pitch * D;
      const toCam = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      const look = (c.look.length === 2 ? new THREE.Vector3(c.look[0], 0, c.look[1]) : new THREE.Vector3(c.look[0], c.look[1], c.look[2]));
      const keep = new Set();
      for (const h of hunters) h.rig.root.traverse((o) => keep.add(o));
      for (const e of enemies) e.group?.traverse((o) => keep.add(o));
      for (const m of window.__cap.party.members) m.hero.g.traverse((o) => keep.add(o));
      const near = (p) => p.clone().sub(look).dot(toCam) > c.cull;
      // On screen, with a margin: only things in the frame need to go.
      const onScreen = (p, r) => {
        const v = p.clone().project(camera);
        const m = (r * camera.zoom) / camera.top + 0.1;
        return Math.abs(v.x) < 1 + m && Math.abs(v.y) < 1 + m * 2;
      };
      let hidden = 0;
      const m4 = new THREE.Matrix4();
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      const pos = new THREE.Vector3();
      scene.updateMatrixWorld(true);
      scene.traverse((o) => {
        if (keep.has(o)) return;
        if (o.isInstancedMesh && /^trees-/.test(o.name)) {
          for (let i = 0; i < o.count; i++) {
            o.getMatrixAt(i, m4);
            pos.setFromMatrixPosition(m4).applyMatrix4(o.matrixWorld);
            const pts = [0, 3, 6, 9, 12].map((y) => pos.clone().add(new THREE.Vector3(0, y, 0)));
            if (pts.some(near) && pts.some((q) => onScreen(q, 5))) {
              o.setMatrixAt(i, zero);
              hidden++;
            }
          }
          o.instanceMatrix.needsUpdate = true;
          o.computeBoundingSphere?.();
        } else if (o.isMesh && !o.isInstancedMesh && o.visible) {
          if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
          const b = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
          const size = b.getSize(new THREE.Vector3());
          if (b.max.y < 1.6 || size.x > 30 || size.z > 30) return; // low things and the ground stay
          const ctr = b.getCenter(new THREE.Vector3());
          if (near(ctr) && onScreen(ctr, size.length() / 2)) {
            // Hide the whole prop (a cover tree is a trunk and a crown), not one part of it.
            let top = o;
            while (top.parent && top.parent !== scene) {
              const pb = new THREE.Box3().setFromObject(top.parent);
              const ps = pb.getSize(new THREE.Vector3());
              if (ps.x > 14 || ps.z > 14) break;
              top = top.parent;
            }
            top.visible = false;
            hidden++;
          }
        }
      });
      return hidden;
    }, sc.cam);
    console.log(name, 'hid', n, 'near objects');
  }
  if (sc.before) await page.evaluate(`(${sc.before.toString()})()`);
  // Two renders: the first lets shadow maps and sight masks catch up with the pose.
  await page.evaluate(() => { const c = window.__cap; c.post.render(c.scene, c.camera, true); c.post.render(c.scene, c.camera, true); });
  if (sc.settle) await page.waitForTimeout(sc.settle); // CSS fades (banners) run on real time
  const png = path.join(out, process.env.DRAFT ? `${name}.png` : `${name}-3840x2160.png`);
  await page.screenshot({ path: png });
  await page.close();
  if (!sc.noSmall && !process.env.DRAFT) {
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', png, '-vf', 'scale=2560:1440:flags=lanczos', path.join(out, `${name}-2560x1440.png`)]);
  }
  console.log(name, ((Date.now() - t0) / 1000).toFixed(0), 's');
}

for (const [name, sc] of Object.entries(shots)) {
  if (only && !only.split(',').includes(name)) continue;
  try {
    await run(name, sc);
  } catch (e) {
    console.log(name, 'FAILED', e.message.split('\n')[0]);
  }
}
await browser.close();
