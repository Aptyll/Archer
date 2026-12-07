// Mood check: the forest answers the trial (src/mood.js).
// Nobody in the cloud can watch the light change, so this reads the numbers: the run
// begins in the morning and ends at dusk, the sun moves on with every wave and crosses
// the sky, the wind dies and a cloud covers the sun for a guardian, and the glade
// brightens when a wave is cleared or a guardian falls.
//
//   npm run build && node tools/mood.mjs [baseUrl]
//
// It plays the whole trial the way tools/trial.mjs does (the player is kept unharmed,
// each wave is cleared with window.__killAll), but lets every wave live for four
// simulated seconds so the light has time to move. It checks that the mood follows the
// run, not how it looks: that is for Noah's eyes. Exits 1 when a check fails.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');

let [base] = process.argv.slice(2);
let server = null;
if (!base) {
  const { preview } = await import('vite');
  server = await preview({ logLevel: 'error', preview: { port: 4186, host: '127.0.0.1' } });
  base = server.resolvedUrls.local[0];
}

// Runs inside the page.
function playThrough() {
  const g = window.__g;
  if (!g || !g.mood || typeof window.__killAll !== 'function') return { skipped: 'window.__g.mood or window.__killAll is missing in this build' };
  const { state, player, enemies, TUNE, mood } = g;
  const DT = 1 / 60;
  const LIMIT = 60 * 60 * 20;
  if (g.flow && g.flow.holding) g.flow.skip();
  const fights = {}; // per wave, while it is fought
  const rests = {}; // per wave, the rest after it
  let ticks = 0;
  let waveTicks = 0;
  let lastWave = 0;
  const bossAlive = () => enemies.some((e) => e.guardian && !e.dead && !(e.dying >= 0));
  // The table's last wave ends the run (the trial) or begins the flight to the next world (endless worlds).
  while (!state.over && state.phase !== 'travel' && ticks < LIMIT) {
    player.invuln = 1;
    player.hp = TUNE.maxHp;
    state.time += DT;
    g.step(DT);
    ticks++;
    const live = mood.live;
    if (state.phase === 'fight' && state.wave > 0) {
      if (state.wave !== lastWave) {
        lastWave = state.wave;
        waveTicks = 0;
        fights[state.wave] = { hourStart: mood.hour, hourEnd: 0, azimuth: 0, elevation: 0, darkBoss: 0, coverBoss: 0, quietBossMin: 9, windBossMax: 0, darkEnd: 0 };
      }
      waveTicks++;
      const f = fights[state.wave];
      f.hourEnd = mood.hour;
      f.azimuth = live.sunAzimuth;
      f.elevation = live.sunElevation;
      f.darkEnd = mood.dark;
      if (bossAlive()) {
        f.darkBoss = Math.max(f.darkBoss, mood.dark);
        f.coverBoss = Math.max(f.coverBoss, live.cloudCover);
        f.quietBossMin = Math.min(f.quietBossMin, mood.quiet);
        f.windBossMax = Math.max(f.windBossMax, mood.wind.strength);
      }
      if (state.toSpawn === 0 && enemies.length && waveTicks > 60 * 4) window.__killAll();
      if (waveTicks > 60 * 180) break;
    } else if (state.wave > 0 && state.phase === 'intermission') {
      const r = (rests[state.wave] ||= { calm: 0, quiet: 0, dark: 0, coverMin: 9, windMin: 9 });
      r.calm = Math.max(r.calm, mood.calm);
      r.quiet = Math.max(r.quiet, mood.quiet);
      r.dark = Math.max(r.dark, mood.dark);
      r.coverMin = Math.min(r.coverMin, live.cloudCover);
      r.windMin = Math.min(r.windMin, mood.wind.strength);
    }
  }
  // After the last wave: a moment more.
  for (let i = 0; i < 90; i++) {
    state.time += DT;
    g.step(DT);
  }
  const end = { hour: mood.hour, calm: mood.calm, over: state.over, won: !!state.won, travel: state.phase === 'travel' };
  // Endless worlds: ride the bird to the next world and see when its day begins.
  let next = null;
  if (end.travel) {
    const def0 = g.world.def;
    next = { loaded: false, hourAtLoad: -1, hourAtFight: -1, level: 0 };
    for (let i = 0; i < 60 * 120 && !state.over; i++) {
      player.invuln = 1;
      player.hp = TUNE.maxHp;
      state.time += DT;
      g.step(DT);
      // The mood looks at the world once a step, before the swap: it knows a step later.
      if (next.loaded && next.hourAtLoad < 0) next.hourAtLoad = mood.hour;
      if (!next.loaded && g.world.def !== def0) next.loaded = true;
      if (state.phase === 'fight' && state.wave > g.WAVES.length) {
        next.hourAtFight = mood.hour;
        next.level = state.wave;
        break;
      }
    }
  }
  // Endless worlds: a level past the table is a stage of the next world's day, and a
  // newly loaded world begins in the morning at once.
  const n = g.WAVES.length;
  const loop = { first: mood.hourOf(1), last: mood.hourOf(n), next: mood.hourOf(n + 1), nextLast: mood.hourOf(2 * n), mid: mood.hourOf(n + 4) - mood.hourOf(4) };
  mood.newDay();
  state.time += DT;
  g.step(DT);
  loop.afterNewDay = mood.hour;
  mood.tune.on = false;
  g.step(DT);
  const off = { plain: mood.shown === mood.base, wind: mood.wind.strength, gust: mood.wind.gust };
  mood.tune.on = true;
  return { fights, rests, end, off, loop, next, baseCover: mood.base.cloudCover, guardians: g.WAVES.map((w, i) => (w.guardian ? i + 1 : 0)).filter(Boolean), count: g.WAVES.length };
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 480, height: 300 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${base}?test=1&seed=7`, { waitUntil: 'load' });
await page.waitForFunction(() => typeof window.__sim === 'function', null, { timeout: 60000 });
let out;
try {
  out = await page.evaluate(playThrough);
} catch (e) {
  out = { crashed: e.message.split('\n')[0] };
}
await browser.close();
if (server) await new Promise((res) => server.httpServer.close(res));

if (out.skipped) {
  console.log(`Mood check skipped: ${out.skipped}.`);
  process.exit(0);
}
if (out.crashed) {
  console.error(`MOOD FAIL: the run crashed: ${out.crashed}`);
  process.exit(1);
}

const results = [];
const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail });
const n2 = (v) => (Math.round(v * 100) / 100).toString();
const { fights, rests, guardians, count } = out;
const waves = Array.from({ length: count }, (_, i) => i + 1);
const fought = waves.filter((w) => fights[w]);
const isGuardian = (w) => guardians.includes(w);

check('The whole trial was played', fought.length === count && ((out.end.over && out.end.won) || out.end.travel), `waves fought: ${fought.join(', ') || 'none'}; ${out.end.travel ? 'the flight to the next world began' : `won ${out.end.won}`}`);
check('The run begins in the morning', fights[1] && fights[1].hourStart < 0.05, `hour as wave 1 begins: ${fights[1] ? n2(fights[1].hourStart) : 'none'} (0 is morning)`);
const hours = fought.map((w) => fights[w].hourEnd);
check(
  'The sun moves on with every wave',
  hours.length === count && hours.every((h, i) => i === 0 || h > hours[i - 1] + 0.03),
  `hour at the end of each wave: ${hours.map(n2).join(', ')}`
);
check('The last wave is fought at dusk, and dusk holds after it', hours[count - 1] > 0.95 && out.end.hour > 0.97, `hour in wave ${count}: ${n2(hours[count - 1] ?? 0)}, after it: ${n2(out.end.hour)}`);
const az = fought.map((w) => fights[w].azimuth);
const el = fought.map((w) => fights[w].elevation);
check(
  'The sun crosses the sky and stays above the trees',
  az.length > 1 && Math.abs(az[0] - az[az.length - 1]) > 90 && el.every((e) => e > 15 && e < 75),
  `sun azimuth wave 1 to ${count}: ${n2(az[0] ?? 0)} to ${n2(az[az.length - 1] ?? 0)} degrees; elevation ${n2(Math.min(...el))} to ${n2(Math.max(...el))}`
);
const before = guardians.filter((w) => w > 1).map((w) => rests[w - 1]);
check(
  'The forest goes still before a guardian',
  before.length > 0 && before.every((r) => r && r.quiet > 0.6 && r.windMin < 0.5 && r.dark > 0.6),
  `rests before waves ${guardians.join(', ')}: quiet ${before.map((r) => (r ? n2(r.quiet) : '-')).join(', ')}; wind down to ${before.map((r) => (r ? n2(r.windMin) : '-')).join(', ')} of normal`
);
const bossWaves = guardians.map((w) => fights[w]);
check(
  'A cloud covers the sun while a guardian lives, and the wind is up',
  bossWaves.length > 0 && bossWaves.every((f) => f && f.darkBoss > 0.8 && f.coverBoss > 0.9 && f.quietBossMin < 0.3 && f.windBossMax > 1.1),
  `dark ${bossWaves.map((f) => (f ? n2(f.darkBoss) : '-')).join(', ')}; cloud cover ${bossWaves.map((f) => (f ? n2(f.coverBoss) : '-')).join(', ')}; wind up to ${bossWaves.map((f) => (f ? n2(f.windBossMax) : '-')).join(', ')} of normal`
);
const plain = fought.filter((w) => !isGuardian(w));
check(
  'No hush on a wave without a guardian',
  plain.every((w) => fights[w].darkEnd < 0.1),
  `dark at the end of waves ${plain.join(', ')}: ${plain.map((w) => n2(fights[w].darkEnd)).join(', ')}`
);
const calmRests = waves.filter((w) => rests[w] && !isGuardian(w + 1));
check(
  'The glade brightens when a wave is cleared',
  calmRests.length > 0 && calmRests.every((w) => rests[w].calm > 0.6 && rests[w].coverMin < out.baseCover * 0.6),
  `rests after waves ${calmRests.join(', ')}: calm ${calmRests.map((w) => n2(rests[w].calm)).join(', ')}; cloud cover down to ${calmRests.map((w) => n2(rests[w].coverMin)).join(', ')} (normal ${n2(out.baseCover)})`
);
const fell = guardians.filter((w) => rests[w]);
check(
  'The light comes back when a guardian falls',
  fell.length > 0 && fell.every((w) => rests[w].calm > 0.6) && out.end.calm > 0.6,
  `calm after waves ${fell.join(', ')}: ${fell.map((w) => n2(rests[w].calm)).join(', ')}; after the last wave: ${n2(out.end.calm)}`
);
check(
  'One day per world: the level after the last is a morning, and a new world starts its day at once',
  out.loop.first === 0 && out.loop.last === 1 && out.loop.next === 0 && out.loop.nextLast === 1 && out.loop.mid === 0 && out.loop.afterNewDay < 0.01,
  `hour of level 1, ${count}, ${count + 1}, ${count * 2}: ${n2(out.loop.first)}, ${n2(out.loop.last)}, ${n2(out.loop.next)}, ${n2(out.loop.nextLast)}; right after a new world: ${n2(out.loop.afterNewDay)}`
);
if (out.next)
  check(
    'The next world begins in the morning, and its day starts under the loading screen',
    out.next.loaded && out.next.hourAtLoad < 0.01 && out.next.hourAtFight < 0.05 && out.next.level === count + 1,
    `hour as the world was swapped: ${n2(out.next.hourAtLoad)}; as level ${out.next.level || '?'} begins: ${n2(out.next.hourAtFight)}`
  );
check('With the mood off the light is the panel\'s and the wind is untouched', out.off.plain && out.off.wind === 1 && out.off.gust === 1, `plain ${out.off.plain}, wind ${out.off.wind}, gusts ${out.off.gust}`);
check('No page errors', errors.length === 0, errors.slice(0, 3).join(' | ') || 'none');

let failed = 0;
for (const r of results) {
  if (!r.pass) failed++;
  console.log(`${r.pass ? 'ok  ' : 'FAIL'} ${r.name}: ${r.detail}`);
}
console.log(failed ? `MOOD FAIL: ${failed} of ${results.length} checks failed.` : `Mood check passed (${results.length} checks).`);
process.exit(failed ? 1 : 0);
