// First look: a storyboard of what a new player sees, saved as numbered pictures and
// one sheet (sheet.png) with all of them.
// The first half is the real path with no test hook and nothing saved (title, begin,
// warm-up, wave 1, drawing the bow). The second half uses ?test=1 only to reach later
// moments fast (a fight, the pause menu, the first guardian, the death card, the first
// perk pick, the final chest of a world, the bird flight, world two), with the party,
// gear and perks on as a real visit has them.
//
//   npm run firstlook            (builds, then writes firstlook/)
//   node tools/firstlook.mjs [outDir] [baseUrl]
//   FL_W=1920 FL_H=1080 FL_DPR=1 node tools/firstlook.mjs out
//
// It judges nothing and never fails a build: it makes pictures for people to judge, so
// look at them. Run it after anything that changes what a first visit shows (title,
// warm-up, HUD, party, cards). Software rendering is slow, so it takes a few minutes,
// and on the real path the game has advanced less than the wall clock says.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

let [outDir = 'firstlook', base] = process.argv.slice(2);
let server = null;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4179, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}
fs.mkdirSync(outDir, { recursive: true });
const W = +(process.env.FL_W || 1280);
const H = +(process.env.FL_H || 720);
const DPR = +(process.env.FL_DPR || 2);

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = [];
const errors = [];
const open = async (query = '') => {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR });
  // With the test hook a bot plays without the mouse, so the one-time hints ("Hold LMB
  // to draw") would show at moments no player sees them. Mark them as already shown.
  if (query.includes('test=1')) await ctx.addInitScript(() => localStorage.setItem('archer-hints', JSON.stringify(['draw', 'roll', 'full', 'open', 'abil'])));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + query, { waitUntil: 'load' });
  await page.waitForFunction(() => {
    const c = document.querySelector('canvas');
    return c && c.width > 0;
  }, null, { timeout: 60000 });
  return page;
};
const snap = async (page, name, note) => {
  const file = path.join(outDir, `${String(shots.length + 1).padStart(2, '0')}-${name}.png`);
  await page.screenshot({ path: file });
  shots.push({ file, note });
  console.log(`${file}  ${note}`);
};
const hudHas = (page, re) => page.evaluate((src) => new RegExp(src, 'i').test(document.getElementById('hud')?.textContent || ''), re);
const waitFor = async (page, fn, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await fn()) return true;
    await page.waitForTimeout(500);
  }
  return false;
};

// ---- The real path: no test hook, nothing saved, like a first visit -------------
{
  const page = await open('');
  await page.waitForTimeout(4000);
  await snap(page, 'title', 'What a first visit opens on');
  await page.mouse.click(W / 2, H / 2);
  await page.waitForTimeout(3500);
  await snap(page, 'begin', 'A few seconds after the first click');
  await page.waitForTimeout(4000);
  await snap(page, 'warmup', 'The warm-up, before any key is pressed');
  // Skip the warm-up the way its own prompt says, then wait for the first level.
  await waitFor(page, async () => {
    if (await hudHas(page, '\\b(Level|Wave)\\s*1\\b')) return true;
    await page.keyboard.press('Enter');
    return false;
  }, 90000);
  await snap(page, 'level1', 'The first level is announced');
  await page.mouse.move(W * 0.68, H * 0.38);
  await page.mouse.down();
  await page.waitForTimeout(3000);
  await snap(page, 'draw', 'Holding the mouse to draw the bow (the ring at the cursor)');
  await page.mouse.up();
  await page.context().close();
}

// ---- Later moments, reached with the test hook ---------------------------------
const sim = (page, s) => page.evaluate((sec) => window.__sim(sec), s);
const settle = (page) => page.waitForTimeout(1500);
// The hook only advances time: the hunter stands still unless something holds the
// mouse. This plays the way the smoke check does: aim at the nearest creature, draw for
// most of a second, let go, again.
const play = async (page, seconds) => {
  for (let t = 0; t < seconds; ) {
    const s = await sim(page, 0.3);
    t += 0.3;
    if (s.over) return s;
    if (!s.aim) continue;
    await page.mouse.move(Math.max(4, Math.min(W - 4, s.aim[0])), Math.max(4, Math.min(H - 4, s.aim[1])));
    await page.mouse.down();
    await sim(page, 0.8);
    await page.mouse.up();
    t += 0.8;
  }
  return sim(page, 0.05);
};
const hooked = async (query) => {
  const page = await open(query);
  await page.waitForFunction(() => typeof window.__sim === 'function');
  return page;
};
{
  const page = await hooked('?test=1&party=1&gear=1');
  await play(page, 11);
  await settle(page);
  await snap(page, 'fight', 'The first level, about eleven seconds in, a simple bot shooting the nearest creature');
  await page.keyboard.press('Escape');
  await settle(page);
  await snap(page, 'pause', 'The pause menu');
  await page.context().close();
}
{
  const page = await hooked('?test=1&party=1&gear=1&wave=4');
  await play(page, 9);
  await settle(page);
  await snap(page, 'guardian', 'The first guardian, level 4, with the party');
  // Then stand still until the run ends, to see the death card.
  await waitFor(page, async () => (await sim(page, 10)).over, 120000);
  await page.waitForTimeout(2500);
  await snap(page, 'death', 'The card after dying');
  await page.context().close();
}
{
  // A real visit has perks on: the first pick comes when wave 1 is cleared.
  const page = await hooked('?test=1&party=1&gear=1&perks=1');
  await waitFor(page, async () => {
    if (await page.evaluate(() => !!document.querySelector('.perk-ui:not(.hidden) .perk-pick'))) return true;
    await sim(page, 1.5);
    await page.evaluate(() => window.__killAll && window.__killAll());
    return false;
  }, 90000);
  await settle(page);
  await snap(page, 'perk', 'Level 1 cleared: pick one of three perks');
  await page.context().close();
}
{
  // The run is endless: clearing level 10 clears the world. Then the final chest, the
  // bird, the loading card and the first level of world two.
  const page = await hooked('?test=1&party=1&gear=1&wave=10');
  await waitFor(page, async () => {
    const s = await sim(page, 3);
    if (s.won || s.over) return true;
    await page.evaluate(() => window.__killAll && window.__killAll());
    return false;
  }, 120000);
  const chestUp = () => page.evaluate(() => !!document.querySelector('.gear-ui:not(.hidden) .chest-pick:not(.taken)'));
  await waitFor(page, async () => (await chestUp()) || ((await sim(page, 0.5)), false), 20000);
  await settle(page);
  await snap(page, 'chest', 'Level 10 cleared: a chest before the journey on');
  for (let i = 0; i < 4 && (await chestUp()); i++) {
    await page.click('.gear-ui:not(.hidden) .chest-pick:not(.taken)');
    await page.waitForTimeout(600);
  }
  const flight = () =>
    page.evaluate(() => {
      const j = window.__g && window.__g.journey;
      return { active: !!(j && j.active), phase: j ? j.phase : '', loading: !!document.querySelector('#journey.loading'), wave: window.__g.state.wave };
    });
  await waitFor(page, async () => {
    await sim(page, 0.4);
    const f = await flight();
    return f.active && (f.phase === 'board' || f.phase === 'lift');
  }, 60000);
  await settle(page);
  await snap(page, 'bird', 'The bird comes to carry the party on');
  await waitFor(page, async () => ((await sim(page, 0.4)), (await flight()).loading), 60000);
  await settle(page);
  await snap(page, 'travel', 'Between worlds');
  await waitFor(page, async () => {
    await sim(page, 1);
    const f = await flight();
    return !f.active && f.wave >= 11;
  }, 90000);
  await sim(page, 4);
  await settle(page);
  await snap(page, 'world2', 'World two begins');
  await page.context().close();
}

// ---- One sheet with every picture, in order -------------------------------------
{
  const cols = 3;
  const cellW = 640;
  const cells = shots
    .map((s, i) => {
      const data = fs.readFileSync(s.file).toString('base64');
      return `<figure><img src="data:image/png;base64,${data}"><figcaption><b>${i + 1}</b> ${s.note}</figcaption></figure>`;
    })
    .join('');
  const page = await browser.newPage({ viewport: { width: cols * cellW + (cols + 1) * 16, height: 800 }, deviceScaleFactor: 1 });
  await page.setContent(`<style>
    body { margin: 0; padding: 16px; background: #10140f; color: #e8e2cf; font: 15px/1.3 system-ui, sans-serif; }
    main { display: grid; grid-template-columns: repeat(${cols}, ${cellW}px); gap: 16px; }
    figure { margin: 0; } img { width: 100%; display: block; border-radius: 4px; }
    figcaption { padding: 6px 2px 0; } b { color: #d9b765; margin-right: 6px; }
  </style><main>${cells}</main>`);
  await page.screenshot({ path: path.join(outDir, 'sheet.png'), fullPage: true });
  await page.close();
  console.log(`${path.join(outDir, 'sheet.png')}  every picture on one sheet`);
}

await browser.close();
if (server) await new Promise((res) => server.httpServer.close(res));
if (errors.length) console.log(`Page errors seen: ${[...new Set(errors)].slice(0, 5).join(' | ')}`);
console.log(`\n${shots.length} pictures in ${outDir}/`);
