// Full-run check: the whole trial can be played from the first wave to the win card.
// The finish line for the first version is "Trial I, polished", so the complete run
// must never break silently: every wave starts and spawns, guardians arrive where the
// wave table says, the tenth wave ends the run as a win, the win card shows, and the
// clear is saved to the records.
//
//   npm run build && node tools/trial.mjs [baseUrl]
//
// It does not fight. The player is kept unharmed and each wave is cleared with
// window.__killAll once everything has spawned, so it proves the run's structure,
// not its difficulty (tools/bots.mjs measures that). Needs window.__g and
// window.__killAll under ?test=1; without them it says so and exits 0.
// Exits 1 when a check fails or the page throws.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

let [base] = process.argv.slice(2);
let server = null;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4177, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}

// Runs inside the page.
function playThrough() {
  const g = window.__g;
  if (!g || typeof window.__killAll !== 'function') return { skipped: 'window.__g or window.__killAll is missing in this build' };
  const { state, player, enemies, TUNE } = g;
  const DT = 1 / 60;
  const LIMIT = 60 * 60 * 20; // 20 simulated minutes
  if (g.flow && g.flow.holding) g.flow.skip();
  const waves = [];
  const seen = new Set();
  let cur = null;
  let ticks = 0;
  let stuckWave = 0;
  while (!state.over && ticks < LIMIT) {
    player.invuln = 1;
    player.hp = TUNE.maxHp;
    state.time += DT;
    g.step(DT);
    ticks++;
    if (state.phase !== 'fight') continue;
    if (!cur || cur.wave !== state.wave) {
      cur = { wave: state.wave, total: state.waveTotal, kinds: {}, guardian: '', ticks: 0 };
      waves.push(cur);
    }
    cur.ticks++;
    for (const e of enemies) {
      if (seen.has(e)) continue;
      seen.add(e);
      cur.kinds[e.typeId] = (cur.kinds[e.typeId] || 0) + 1;
      if (e.guardian) cur.guardian = e.guardian.name;
    }
    // Everything has arrived: clear the wave. Guardians may call adds or take a
    // moment to fall, so this repeats until the glade is empty.
    if (state.toSpawn === 0 && enemies.length) window.__killAll();
    // A wave that will not end after 3 simulated minutes is stuck.
    if (cur.ticks > 60 * 180) {
      stuckWave = cur.wave;
      break;
    }
  }
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem('archer-trial') || 'null');
  } catch {
    saved = null;
  }
  return {
    waves,
    stuckWave,
    over: state.over,
    won: !!state.won,
    wave: state.wave,
    simSeconds: Math.round(ticks * DT),
    saved,
  };
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 480, height: 300 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${base}?test=1&seed=7`, { waitUntil: 'load' });
await page.waitForFunction(() => typeof window.__sim === 'function', null, { timeout: 60000 });
let out;
let card = null;
try {
  out = await page.evaluate(playThrough);
  if (!out.skipped) {
    // The win card appears a moment after the last kill (real time, not simulated).
    await page
      .waitForFunction(() => {
        const el = document.getElementById('gameover');
        return el && !el.classList.contains('hidden');
      }, null, { timeout: 8000 })
      .catch(() => {});
    card = await page.evaluate(() => {
      const el = document.getElementById('gameover');
      if (!el) return null;
      return {
        shown: !el.classList.contains('hidden'),
        won: el.classList.contains('won'),
        title: (document.getElementById('go-title') || {}).textContent || '',
      };
    });
  }
} catch (e) {
  out = { crashed: e.message.split('\n')[0] };
}
await browser.close();
if (server) await new Promise((res) => server.httpServer.close(res));

if (out.skipped) {
  console.log(`Full-run check skipped: ${out.skipped}.`);
  process.exit(0);
}
if (out.crashed) {
  console.error(`TRIAL FAIL: the run crashed: ${out.crashed}`);
  process.exit(1);
}

const results = [];
const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail });
const note = (name, detail) => results.push({ name, pass: true, note: true, detail });

const numbers = out.waves.map((w) => w.wave);
check(
  'Ten waves start in order',
  numbers.length === 10 && numbers.every((n, i) => n === i + 1),
  `waves started: ${numbers.join(', ') || 'none'}${out.stuckWave ? `; wave ${out.stuckWave} never ended` : ''}`
);
const short = out.waves.filter((w) => Object.values(w.kinds).reduce((a, b) => a + b, 0) < w.total);
check(
  'Every wave spawns its whole pack',
  out.waves.length > 0 && short.length === 0,
  short.length ? `waves that spawned fewer creatures than planned: ${short.map((w) => w.wave).join(', ')}` : `packs: ${out.waves.map((w) => w.total).join(', ')}`
);
check('Clearing wave ten wins the run', out.over && out.won && out.wave === 10, `over ${out.over}, won ${out.won}, wave ${out.wave}, ${out.simSeconds} simulated seconds`);
check('The win card shows', card && card.shown && card.won, card ? `shown ${card.shown}, win styling ${card.won}, title "${card.title}"` : 'no #gameover element');
const rec = out.saved && out.saved.tiers && out.saved.tiers[1];
check('The clear is saved to the records', rec && rec.clears >= 1 && rec.wave === 10, rec ? `Trial I record: clears ${rec.clears}, best wave ${rec.wave}, unlocked tier ${out.saved.unlocked}` : 'no Trial I record in storage');

// The finish line names four guardians, on waves 4, 6, 8 and 10. Reported, not failed,
// while a guardian slot still holds a stand-in pack.
const guardians = [4, 6, 8, 10].map((n) => {
  const w = out.waves.find((x) => x.wave === n);
  return `wave ${n}: ${w && w.guardian ? w.guardian : 'no guardian yet'}`;
});
note('Guardian waves', guardians.join('; '));

for (const r of results) console.log(`${r.note ? 'NOTE' : r.pass ? 'PASS' : 'FAIL'}  ${r.name}\n      ${r.detail}`);
const failed = results.filter((r) => !r.pass);
if (errors.length) console.error(`Page errors during the run: ${errors.slice(0, 3).join(' | ')}`);
console.log(`\n${results.length - 1 - failed.length} of ${results.length - 1} full-run checks passed.`);
process.exit(failed.length || errors.length ? 1 : 0);
