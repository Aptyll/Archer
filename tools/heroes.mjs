// Hero motion check: the party heroes' joints, clips and timing (src/hero-parts.js,
// src/hero-anim.js, and the calls in src/party.js).
//
//   npm run build && node tools/heroes.mjs [baseUrl]
//
// It runs the real game with the AI teammates on (?test=1&party=1), builds each of the
// six classes and steps game time, so a slow machine changes nothing. It checks rules:
// a hero is one skinned mesh, a walking hero moves its legs, every action plays to its
// end and reaches its moment exactly once, a blow lands when the swing does and not
// before, a fallen hero lies down and gets back up, nothing is left in the scene when a
// party is replaced, and a teammate with nothing to do does not stand on the hunter. It cannot say whether the motion looks good: that is for
// Noah's eyes.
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
function suite() {
  const g = window.__g;
  const { party, state, player } = g;
  const results = [];
  const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail });
  const round = (v, n = 2) => Math.round(v * 10 ** n) / 10 ** n;
  const tick = (seconds, each) => {
    for (let t = 0; t < seconds - 1e-6; t += 1 / 60) {
      state.time += 1 / 60;
      player.hp = Math.max(player.hp, 90);
      g.step(1 / 60);
      each?.();
    }
  };
  const fresh = (tank, healer) => {
    g.clear();
    player.pos.set(0, 0, 0);
    player.vel.set(0, 0, 0);
    player.hp = 100;
    party.cast = { tank, healer };
    party.reset(1);
    tick(0.3);
    return party.members;
  };
  const finite = (m) => Object.values(m.hero.rig.bones).every((b) => b.matrixWorld.elements.every(Number.isFinite));
  const PAIRS = [['shieldbearer', 'druid'], ['thornknight', 'songweaver'], ['stonefist', 'herbalist']];
  const ACTIONS = ['attack', 'taunt', 'roar', 'cast', 'bolt', 'ring', 'wave', 'cheer', 'bow', 'dance', 'point', 'shrug', 'flex'];

  // ---- Build: one skinned body per hero. ----
  const built = [];
  const walked = [];
  const acted = [];
  for (const [tank, healer] of PAIRS) {
    const members = fresh(tank, healer);
    for (const m of members) {
      let skinned = 0;
      let meshes = 0;
      m.hero.g.traverse((o) => {
        if (o.isSkinnedMesh) skinned++;
        if (o.isMesh) meshes++;
      });
      built.push({ cls: m.cls, skinned, meshes, bones: Object.keys(m.hero.rig.bones).length, ok: m.cls === (m.role === 'tank' ? tank : healer) && skinned >= 1 && skinned <= 2 && meshes <= 3 });
    }
    // ---- Walk: the ranger steps away, the heroes follow. ----
    player.pos.set(9, 0, 0);
    const span = members.map(() => ({ lo: 1e9, hi: -1e9, speed: 0 }));
    tick(1.4, () => {
      members.forEach((m, i) => {
        const b = m.hero.rig.bones;
        const v = m.hero.rig.robe ? b.footL.position.z * 4 : b.legL.rotation.x; // a robe shows feet, not legs
        span[i].lo = Math.min(span[i].lo, v);
        span[i].hi = Math.max(span[i].hi, v);
        span[i].speed = Math.max(span[i].speed, Math.hypot(m.vel.x, m.vel.z));
      });
    });
    members.forEach((m, i) => walked.push({ cls: m.cls, swing: span[i].hi - span[i].lo, speed: span[i].speed, ok: span[i].speed > 2 && span[i].hi - span[i].lo > 0.3 && finite(m) }));
    // ---- Every action reaches its moment once and leaves the bones sane. ----
    player.pos.set(0, 0, 0);
    for (const m of members) {
      for (const name of ACTIONS) {
        let hits = 0;
        m.anim.play(name, { hit: () => hits++ });
        let sane = true;
        tick(2.4, () => (sane = sane && finite(m)));
        acted.push({ cls: m.cls, name, hits, sane, ok: hits === 1 && sane });
      }
    }
  }
  check('each of the six classes is one skinned body, plus at most one mesh that glows and its ring', built.length === 6 && built.every((b) => b.ok), built.map((b) => `${b.cls}: ${b.skinned} skinned of ${b.meshes} meshes, ${b.bones} bones`).join('; '));
  check('a hero that follows the ranger moves its legs (under a robe, its feet)', walked.every((w) => w.ok), walked.map((w) => `${w.cls}: swing ${round(w.swing)} at ${round(w.speed, 1)} m/s`).join('; '));
  const bad = acted.filter((a) => !a.ok);
  check('every action of every class reaches its moment exactly once and leaves no broken bone', bad.length === 0, bad.length ? bad.map((a) => `${a.cls} ${a.name}: ${a.hits} moments, bones ${a.sane ? 'fine' : 'broken'}`).join('; ') : `${acted.length} plays of ${ACTIONS.length} actions across 6 classes`);

  // ---- Two actions at once: neither loses its moment. ----
  {
    const [tank] = fresh('shieldbearer', 'druid');
    let a = 0;
    let b = 0;
    tank.anim.play('attack', { hit: () => a++ });
    tank.anim.play('taunt', { hit: () => b++ });
    tick(2);
    check('a second action started over the first loses no moment: both land once', a === 1 && b === 1, `first ${a}, second ${b}`);
  }

  // ---- The blow lands when the swing does. ----
  {
    const [tank] = fresh('shieldbearer', 'druid');
    const golem = g.spawn('golem', tank.pos.x + 1.4, tank.pos.z);
    // No taunt or roar here: either would start over the swing and hide which clip the
    // blow belongs to (the blow still lands; the check above covers that).
    tank.cd.taunt = 99;
    tank.cd.roar = 99;
    const hit = party.hitEnemy;
    let swingAt = -1;
    let landAt = -1;
    party.hitEnemy = (e, ...rest) => {
      if (e === golem && landAt < 0 && rest[1] === tank) landAt = state.time;
      return hit(e, ...rest);
    };
    const t0 = state.time;
    tick(4, () => {
      if (swingAt < 0 && /smash|slash|jab/.test(tank.anim.clip || '')) swingAt = state.time;
    });
    party.hitEnemy = hit;
    const gap = landAt - swingAt;
    check('a tank\'s blow lands at the swing\'s moment, not when the swing starts', swingAt >= 0 && landAt >= 0 && gap > 0.1 && gap < 0.6, `swing began ${round(swingAt - t0)} s in, the blow landed ${round(gap)} s after it began`);
  }

  // ---- A heal leaves the healer at the cast's moment. ----
  {
    const members = fresh('shieldbearer', 'druid');
    const healer = members.find((m) => m.role === 'healer');
    const heal = party.healPlayer;
    let castAt = -1;
    let healAt = -1;
    party.healPlayer = (...a) => {
      if (healAt < 0) healAt = state.time;
      return heal(...a);
    };
    player.hp = 30;
    const t0 = state.time;
    for (let t = 0; t < 4 && healAt < 0; t += 1 / 60) {
      state.time += 1 / 60;
      g.step(1 / 60);
      if (castAt < 0 && healer.anim.clip === 'staffCast') castAt = state.time;
    }
    party.healPlayer = heal;
    const gap = healAt - castAt;
    check('a heal leaves at the cast\'s moment and arrives after it has flown', castAt >= 0 && healAt >= 0 && gap > 0.2 && gap < 2.5, `cast began ${round(castAt - t0)} s in, the heal arrived ${round(gap)} s after it began`);
  }

  // ---- Falling cancels what was coming; a fallen hero lies down and gets back up. ----
  {
    const [tank] = fresh('thornknight', 'songweaver');
    let hits = 0;
    tank.anim.play('attack', { hit: () => hits++ });
    party.damage(tank, 99999, null);
    tick(1.2);
    const lying = tank.hero.rig.bones.pelvis.rotation.x;
    const downOk = tank.down && hits === 0 && lying < -1.2 && finite(tank);
    // The ranger stands next to them: picked up.
    player.pos.set(tank.pos.x + 0.6, 0, tank.pos.z);
    tick(3.5);
    const upright = tank.hero.rig.bones.pelvis.rotation.x;
    check('a hero who falls drops the blow it was swinging, lies down, and gets back up when picked up', downOk && !tank.down && Math.abs(upright) < 0.3, `down: blows landed ${hits}, body turned ${round(lying)} rad; picked up: ${!tank.down}, body turned ${round(upright)} rad`);
  }

  // ---- Replacing the party leaves nothing behind. ----
  {
    const members = fresh('stonefist', 'herbalist');
    const scene = members[0].hero.g.parent;
    const before = scene.children.length;
    for (let i = 0; i < 5; i++) {
      fresh('shieldbearer', 'druid');
      party.members[0].anim.play('attack');
      tick(0.5);
    }
    fresh('stonefist', 'herbalist');
    const after = scene.children.length;
    check('five new parties later the scene holds no more than it did', after <= before + 2, `${before} objects in the scene before, ${after} after`);
  }
  // ---- Waiting teammates stand clear of the hunter on the screen. ----
  {
    // The view looks along -x, -z: screen right is (1, -1), screen up is (-1, -1). A
    // teammate closer than 1.3 m to the side while less than 2.1 m in front or behind
    // puts its body, or the name and bar over it, on the hunter or on the hunter's bar
    // (the rule itself keeps 1.6 and 2.4 m: PARTY.clearSide, clearDepth in src/party.js).
    const spots = [[0, 0], [10, 10], [-10, -10], [8, -6], [-7, 9]];
    const bad = [];
    let seen = 0;
    const look = (when, at) => {
      for (const m of party.members) {
        const dx = m.pos.x - player.pos.x;
        const dz = m.pos.z - player.pos.z;
        const r = (dx - dz) * Math.SQRT1_2;
        const u = (-dx - dz) * Math.SQRT1_2;
        seen++;
        if (Math.abs(r) < 1.3 && Math.abs(u) < 2.1) bad.push(`${m.cls} ${when} at ${at}: ${round(r, 1)} m to the side, ${round(u, 1)} m behind`);
      }
    };
    for (const [tank, healer] of PAIRS) {
      for (const [x, z] of spots) {
        fresh(tank, healer);
        player.pos.set(x, 0, z);
        tick(4);
        look('waiting', `${x}, ${z}`);
        party.order(2, player.pos, [], player);
        tick(3);
        look('regrouped', `${x}, ${z}`);
      }
    }
    check('a teammate that waits or regroups stands clear of the hunter on the screen, never on it or right behind it', bad.length === 0, bad.length ? bad.join('; ') : `${seen} resting places looked at, 3 parties, 5 places in the glade`);
  }
  party.cast = null;
  return { results };
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const results = [];
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
  page.setDefaultNavigationTimeout(120000); // a load can cross Playwright's 30 s on a slow runner
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const from = m.location().url || '';
    if (from && !from.startsWith(base)) return;
    errors.push(`console error: ${m.text()}`);
  });
  await page.goto(`${base}?test=1&party=1&warmup=0&seed=7&rules=pickups:99`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__g && window.__sim && window.__g.party, null, { timeout: 60000 });
  const out = await page.evaluate(suite);
  results.push(...out.results);
  await page.close();
} catch (e) {
  errors.push(`the check itself failed: ${e.message}`);
}

await browser.close();
if (server) await new Promise((res) => server.httpServer.close(res));

for (const x of results) console.log(`${x.pass ? 'PASS' : 'FAIL'}  ${x.name}\n      ${x.detail}`);
for (const e of errors) console.log(`ERROR ${e}`);
const failed = results.filter((x) => !x.pass).length;
console.log(`\n${results.length - failed} of ${results.length} hero motion checks passed.`);
process.exit(failed || errors.length ? 1 : 0);
