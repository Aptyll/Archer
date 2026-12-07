// Co-op party (Noah, 12/7): the ranger is the DPS, and each run two randomized AI heroes
// join: one tank, one healer. Each rolls a class, a personality, a skill level matched to
// the tier, a player-style name and colors, so parties feel like people you queued with.
//
// Hunters are the humans (main.js's player objects, `isPlayer`). There can be two on one
// device (src/coop.js). A second hunter takes a bot's place, so the party stays at
// three, and every rule below treats hunters and bots alike as "actors".
//
// Rules here:
//  - Threat: enemies attack whoever holds the most threat (WoW style). Slimes ignore it
//    and go for the nearest party member. Taunts force a target for a few seconds.
//  - Bots read telegraphs: any orange-red danger decal they have seen for longer than
//    their reaction time is a zone to step out of.
//  - Downed and revive: 0 HP puts a member down for 12 s. Stand next to them to revive.
//    A downed hunter's clock only runs while no other hunter is standing.
//  - Orders: 1 focus the creature under the cursor, 2 regroup on me, 3 hold here.
//  - Human touches: pings, emotes, short chat lines (can be turned off).
import * as THREE from 'three';
import { heroLook } from './hero-parts.js';
import { createHeroAnim, HERO_ANIM } from './hero-anim.js';
import { createHeroFx, HERO_FX } from './hero-fx.js';
import { store } from './store.js';
import { HpBar, HP_SEG } from './fx.js';

export const PARTY = {
  enemyHpMul: 1.5, // non-slime creatures are tougher in a party
  downTime: 12,
  reviveTime: 1.8,
  reviveRange: 1.6,
  reviveHp: 0.4,
  orderTime: 8,
  tauntTime: 4,
  // Where a teammate may not stand and wait, measured from a hunter on the screen: closer
  // than clearSide to its left or right while less than clearDepth in front of it or
  // behind it. A body there, or the name and bar over it, lands on the hunter or on the
  // hunter's own bar.
  clearSide: 1.6,
  clearDepth: 2.4,
};

const SLIMES = new Set(['small', 'purple', 'big']);

// ---------------------------------------------------------------------------
// The hero pool
// ---------------------------------------------------------------------------
export const CLASSES = {
  shieldbearer: { role: 'tank', name: 'Shieldbearer', hp: 170, speed: 4.6, dmg: 1.0, atk: 0.9, armor: 0.4, color: '#5d7fa6', trim: '#d8d2c0', prop: 'shield' },
  thornknight: { role: 'tank', name: 'Thornknight', hp: 155, speed: 4.6, dmg: 1.0, atk: 0.9, armor: 0.3, thorns: 2, leech: 3, color: '#4f7a46', trim: '#a8d68a', prop: 'thorns' },
  stonefist: { role: 'tank', name: 'Stonefist', hp: 145, speed: 4.9, dmg: 1.5, atk: 1.1, armor: 0.25, knock: 8, color: '#8a7d6a', trim: '#e4d8bc', prop: 'fists' },
  druid: { role: 'healer', name: 'Hedge Druid', hp: 90, speed: 5.1, color: '#5f8f6a', trim: '#cfe9b0', prop: 'staff', heal: 'orb' },
  songweaver: { role: 'healer', name: 'Songweaver', hp: 85, speed: 5.2, color: '#6d6aa8', trim: '#d9d4ff', prop: 'lyre', heal: 'shield' },
  herbalist: { role: 'healer', name: 'Herbalist', hp: 95, speed: 5.5, color: '#8a6f4a', trim: '#e9e0b0', prop: 'satchel', heal: 'potion' },
};
export const PERSONALITIES = {
  vanguard: { name: 'Vanguard', react: -0.05, margin: 0.15, chat: 1.2, emote: 0.8, push: 1.3 },
  anchor: { name: 'Anchor', react: 0, margin: 0.45, chat: 0.6, emote: 0.5, push: 1 },
  guardian: { name: 'Guardian', react: 0, margin: 0.35, chat: 0.9, emote: 0.7, push: 0.9, protect: true },
  showboat: { name: 'Showboat', react: -0.03, margin: 0.1, chat: 1.5, emote: 2, push: 1.2, risky: true },
};
const HANDLES = [
  'quietoak', 'Brann_the_Wall', 'fenfeather', 'mosslord', 'ashwick', 'tallpine', 'Rook', 'hollyhock', 'birchbark', 'Wrenly',
  'stonepaw', 'xXthornXx', 'Marrow', 'oakenshield', 'littlefern', 'Bramblejack', 'Tamsin', 'grimmoss', 'pebble', 'Hale',
  'willowisp', 'sundew', 'Kael_', 'mapleleaf', 'Dunmore', 'fernsong', 'Ivy', 'rootbeard', 'Corwin', 'acornknight',
];
const LINES = {
  greet: ['hi', 'yo', 'hey all', 'glhf', 'lets go', 'o/', 'hey', 'ready'],
  guardian: ['big one', 'boss up', 'here we go', 'watch the slam', 'on me', 'focus it'],
  pull: ['easy, its on you', 'let me hold it', 'slow down a sec', 'careful, aggro', 'taunting'],
  nice: ['nice shot', 'clean', 'wow', 'huge', 'nice', 'sniped'],
  down: ['im down', 'help', 'rip', 'down!', 'res pls'],
  thanks: ['ty', 'thanks', 'saved', 'ty!', 'clutch'],
  reviving: ['got you', 'on my way', 'hang on', 'rezzing'],
  wave: ['next', 'ez', 'nice', 'clean wave', 'keep going'],
  win: ['gg', 'gg wp', 'ggs', 'that was fun', 'again?'],
  lose: ['gg', 'unlucky', 'close one', 'one more?', 'rough'],
  order: ['on it', 'ok', 'got it', 'omw', 'k'],
  heal: ['heals up', 'topping you off', 'healing'],
};
const EMOTES = { wave: 'waves', bow: 'bows', cheer: 'cheers', dance: 'dances', point: 'points', shrug: 'shrugs', flex: 'flexes' };

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const box = new THREE.Box3();

// ---------------------------------------------------------------------------
// The party
// ---------------------------------------------------------------------------
export function createParty({ scene, S, camera, hudEl, active = true }) {
  const dangerHex = new THREE.Color(S.palette.danger).getHex();
  const members = [];
  const shots = []; // healer orbs, potions, bolts
  const pings = [];
  const seen = new Map(); // telegraph mesh uuid -> time first seen
  let zones = [];
  let zoneT = 0;
  let time = 0;
  let chatGlobalT = 0;
  let focus = null;
  let regroupT = 0;
  let hold = null;
  let hunters = []; // the humans: main.js's player objects
  let botsWanted = active ? 2 : 0;
  let enabled = true; // false for stills: no party at all
  let regroupOn = null;
  let tier = 1;
  let chatOn = store.get('archer-botchat') !== '0';
  const pickups = new Map(); // hunter -> times picked up this run

  // ---- DOM: party frames, chat, name tags, bubbles. ----
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('./party.css', import.meta.url).href;
  document.head.appendChild(css);
  const root = document.createElement('div');
  root.className = 'party-ui';
  root.innerHTML = '<div class="party-frames"></div><div class="party-orders"><kbd>1</kbd>Focus<kbd>2</kbd>Regroup<kbd>3</kbd>Hold<kbd>I</kbd>Gear</div><div class="party-chat"></div><div class="party-tags"></div>';
  hudEl.appendChild(root);
  const framesEl = root.querySelector('.party-frames');
  const chatEl = root.querySelector('.party-chat');
  const tagsEl = root.querySelector('.party-tags');
  const ordersEl = root.querySelector('.party-orders');
  root.style.display = active ? '' : 'none';

  // What the heroes' motion throws off: ribbons, sparkles, rings (src/hero-fx.js).
  const hfx = createHeroFx(scene, camera);
  const dustColor = S.palette.dust || '#fff3d6';
  const footDust = (p) => party.fx?.burst(tmp2.set(p.x, 0.06, p.z), dustColor, 2, { speed: 0.9, up: 0.7, size: 0.09, life: 0.4 });
  const _at = new THREE.Vector3();
  const _zero = new THREE.Vector3();

  const pingGeo = new THREE.RingGeometry(0.7, 0.85, 32);
  const shotGeo = new THREE.SphereGeometry(0.13, 8, 6);
  const potGeo = new THREE.SphereGeometry(0.16, 8, 6);

  function say(m, kind, force = false, vars = {}) {
    if (!chatOn || !m) return;
    const P = PERSONALITIES[m.pers];
    if (!force && (time < chatGlobalT || time < m.chatT || Math.random() > 0.55 * P.chat)) return;
    let line = pick(LINES[kind]);
    for (const k in vars) line = line.replace(`{${k}}`, vars[k]);
    chatGlobalT = time + 2.2;
    m.chatT = time + 6;
    const d = document.createElement('div');
    d.className = 'pc-line';
    d.innerHTML = `<b style="color:${CLASSES[m.cls].trim}">${m.name}</b>: ${line}`;
    chatEl.appendChild(d);
    while (chatEl.children.length > 6) chatEl.firstChild.remove();
    setTimeout(() => d.classList.add('old'), 7000);
    setTimeout(() => d.remove(), 9000);
    bubble(m, line);
  }
  function bubble(m, text, emote = false) {
    m.bubble.textContent = emote ? `*${text}*` : text;
    m.bubble.classList.toggle('emote', emote);
    m.bubbleT = 2.4;
  }
  function emote(m, kind) {
    const P = PERSONALITIES[m.pers];
    if (Math.random() > 0.6 * P.emote) return;
    bubble(m, EMOTES[kind], true);
    m.anim.play(kind);
  }
  function ping(pos, color = '#7fe0d2') {
    const mesh = new THREE.Mesh(pingGeo, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, fog: false }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(pos.x, 0.08, pos.z);
    mesh.layers.set(1);
    scene.add(mesh);
    pings.push({ mesh, age: 0 });
  }

  function makeMember(role, used) {
    const clsIds = Object.keys(CLASSES).filter((k) => CLASSES[k].role === role);
    // party.cast = { tank: 'stonefist', healer: 'druid' } picks the classes (for stills and clips).
    const cls = (party.cast && clsIds.includes(party.cast[role]) && party.cast[role]) || pick(clsIds);
    const C = CLASSES[cls];
    const pers = pick(Object.keys(PERSONALITIES));
    let name = pick(HANDLES);
    while (used.has(name)) name = pick(HANDLES);
    used.add(name);
    const hero = heroLook(S, cls); // looks live in src/hero-parts.js
    scene.add(hero.g);
    const tag = document.createElement('div');
    tag.className = 'party-tag';
    tag.innerHTML = `<span class="pt-role ${role}"></span>${name}<div class="pt-bubble"></div>`;
    tagsEl.appendChild(tag);
    const P = PERSONALITIES[pers];
    const react = Math.max(0.18, 0.45 - 0.08 * (tier - 1) + P.react);
    const m = {
      isAlly: true, role, cls, pers, name, hero, tag, bubble: tag.querySelector('.pt-bubble'), bubbleT: 0,
      pos: hero.g.position, vel: new THREE.Vector3(), yaw: 0, r: 0.42,
      hp: C.hp, maxHp: C.hp, down: false, out: false, downT: 0, invuln: 0, shield: 0, hot: 0, hotT: 0,
      react, think: Math.random() * 0.2, goal: new THREE.Vector3(), target: null,
      cd: { atk: 0, taunt: 0, roar: 2, heal: 0, ring: 4, bolt: 1 }, chatT: 0, revive: null,
      anim: createHeroAnim(hero, { fx: hfx, dust: footDust }), faceAt: null, faceT: 0, moteT: 0,
      bar: new HpBar(scene, { width: 0.95, height: 0.09, color: '#7fe0d2', seg: 'hunter', max: C.hp }),
    };
    m.bar.fit(hero.g); // the bar floats over this hero's top, whatever its build (fx.js)
    return m;
  }

  function drop(m) {
    scene.remove(m.hero.g);
    m.anim.dispose();
    m.hero.dispose();
    m.bar.dispose(scene);
    m.tag.remove();
  }
  function clear() {
    for (const m of members) drop(m);
    hfx.clear();
    members.length = 0;
    for (const s of shots) scene.remove(s.mesh);
    shots.length = 0;
    for (const p of pings) scene.remove(p.mesh);
    pings.length = 0;
    seen.clear();
    zones = [];
    focus = null;
    regroupT = 0;
    hold = null;
    regroupOn = null;
    for (const h of hunters) h.rez = 0;
  }

  // The party is three: every hunter past the first takes a bot's place.
  const botCount = () => (enabled ? Math.max(0, Math.min(botsWanted, 3 - Math.max(1, hunters.length))) : 0);
  function refresh() {
    party.active = enabled && (botsWanted > 0 || hunters.length > 1);
    root.style.display = party.active ? '' : 'none';
    ordersEl.style.display = members.length ? '' : 'none';
  }
  // Who is playing. Call when a hunter joins or leaves; a bot steps out for a new hunter
  // right away, and comes back with the next run when one leaves.
  function setHunters(list) {
    hunters = list;
    for (const h of hunters) h.isPlayer = true;
    for (const e of party.enemies || []) e.tgtT = 0; // nobody keeps hunting a hunter who left
    const extra = members.length - botCount();
    for (let i = 0; i < extra; i++) {
      const m = members.splice(Math.floor(Math.random() * members.length), 1)[0];
      drop(m);
      for (const e of party.enemies || []) if (e.threat) e.threat.delete(m);
    }
    if (extra > 0) renderFrames();
    refresh();
  }
  // How much tougher non-slime creatures are: the full bonus at a party of three.
  const hpMul = () => (party.active ? 1 + ((PARTY.enemyHpMul - 1) * (Math.max(1, hunters.length) + members.length - 1)) / 2 : 1);

  // A new party for every run: one tank, one healer (one of the two with two hunters).
  function reset(newTier = 1) {
    clear();
    tier = newTier;
    pickups.clear();
    refresh();
    const n = botCount();
    if (!party.active || !n) return renderFrames();
    const used = new Set();
    const roles = n >= 2 ? ['tank', 'healer'] : [Math.random() < 0.5 ? 'tank' : 'healer'];
    for (const role of roles) {
      const m = makeMember(role, used);
      members.push(m);
      // Both start behind the hunter as the camera sees it (the view looks along -x, -z),
      // one to each side, so the hunter is the figure in front on the title and at the
      // start of a run and no name tag lands on it.
      if (role === 'tank') m.pos.set(-2.05, 0, 0.8);
      else m.pos.set(0.8, 0, -2.05);
    }
    refresh();
    renderFrames();
    chatEl.innerHTML = '';
    // They say hello once they have "loaded in".
    setTimeout(() => {
      for (const m of members) {
        if (Math.random() < 0.7) say(m, 'greet');
        emote(m, 'wave');
      }
    }, 1200 + Math.random() * 1200);
  }

  function renderFrames() {
    framesEl.innerHTML = members.map((m, i) => {
      const C = CLASSES[m.cls];
      return `<div class="pf" data-i="${i}"><div class="pf-top"><span class="pt-role ${m.role}"></span><b>${m.name}</b><i>${C.name} · ${PERSONALITIES[m.pers].name}</i></div><div class="pf-bar"><div class="pf-fill"></div><div class="pf-shield"></div><div class="hp-ticks" style="--seg: ${(HP_SEG.hunter / C.hp) * 100}%"></div></div><div class="pf-state"></div></div>`;
    }).join('');
    members.forEach((m, i) => {
      const el = framesEl.children[i];
      m.frame = { el, fill: el.querySelector('.pf-fill'), shield: el.querySelector('.pf-shield'), state: el.querySelector('.pf-state') };
    });
  }

  const alive = (a) => a && !a.down && !a.downed;
  // Everyone who can still fight: standing hunters, then standing bots.
  const actors = () => {
    const out = [];
    for (const h of hunters) if (!h.downed) out.push(h);
    for (const m of members) if (!m.down) out.push(m);
    return out;
  };
  const near = (a, b, d) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) < d;
  // The hunter a bot plays around: the standing one closest to `pos`.
  const lead = (pos, fallback) => nearest(hunters.filter((h) => !h.downed), pos) || hunters[0] || fallback;

  // ---- Threat ----
  function addThreat(e, actor, amount) {
    if (!party.active || !e || e.dead || e.dying >= 0) return;
    if (!e.threat) e.threat = new Map();
    e.threat.set(actor, (e.threat.get(actor) || 0) + amount);
  }
  function topThreat(e, list) {
    let best = null;
    let bv = 0;
    if (!e.threat) return null;
    for (const a of list) {
      const v = e.threat.get(a) || 0;
      if (v > bv) {
        bv = v;
        best = a;
      }
    }
    return best;
  }
  function taunt(e, by) {
    if (!e.threat) e.threat = new Map();
    let max = 0;
    for (const v of e.threat.values()) max = Math.max(max, v);
    e.threat.set(by, max * 1.1 + 2);
    e.tauntBy = by;
    e.tauntT = PARTY.tauntTime;
  }
  function nearest(list, pos) {
    let best = null;
    let bd = 1e9;
    for (const a of list) {
      const d = (a.pos.x - pos.x) ** 2 + (a.pos.z - pos.z) ** 2;
      if (d < bd) {
        bd = d;
        best = a;
      }
    }
    return best;
  }
  // Who this creature attacks right now.
  function targetFor(e, player) {
    if (e.tgtT > 0 && e.tgt && alive(e.tgt)) return e.tgt;
    const list = actors();
    if (!list.length) return hunters[0] || player;
    let t = null;
    if (e.tauntT > 0 && list.includes(e.tauntBy)) t = e.tauntBy;
    else if (SLIMES.has(e.typeId)) t = nearest(list, e.pos);
    else t = topThreat(e, list) || nearest(list, e.pos);
    e.tgt = t;
    e.tgtT = 0.3;
    return t;
  }
  // Each creature gets its own view of the world: "the player" is whoever it hunts.
  function ctxFor(e, base, hurt) {
    if (!party.active) return base;
    const t = targetFor(e, base.player);
    if (!e._pctx) e._pctx = Object.create(base);
    const c = e._pctx;
    c.player = t;
    c.hurtPlayer = t.isPlayer ? (amount, from, by) => base.hurtPlayer(amount, from, by, t) : (amount, from, by) => damage(t, amount, from, by);
    return c;
  }

  // ---- Damage, healing, down ----
  function damage(m, amount, from, by = '') {
    if (!m || !m.isAlly || m.down || m.invuln > 0) return;
    const C = CLASSES[m.cls];
    let a = amount * party.rules.hurt * (1 - (C.armor || 0));
    if (m.shield > 0) {
      const s = Math.min(m.shield, a);
      m.shield -= s;
      a -= s;
    }
    m.hp = Math.max(0, m.hp - a);
    m.invuln = 0.35;
    m.hurtT = 1;
    m.anim.play('hit', { from });
    hfx.pop(_at.set(m.pos.x, 0.75, m.pos.z), '#ffffff', 0.36);
    if (from) {
      tmp.set(m.pos.x - from.x, 0, m.pos.z - from.z).normalize();
      m.vel.addScaledVector(tmp, 6);
    }
    if (C.thorns && from) party.onThorns?.(from, C.thorns, m);
    if (m.hp <= 0) goDown(m);
  }
  function goDown(m) {
    m.down = true;
    m.downT = PARTY.downTime;
    m.revive = null;
    party.fx?.burst(tmp2.set(m.pos.x, 0.15, m.pos.z), dustColor, 9, { speed: 2.4, up: 1.4, size: 0.13, life: 0.5 });
    say(m, 'down', true);
    for (const e of party.enemies || []) if (e.threat) e.threat.delete(m);
  }
  function heal(target, amount, healer) {
    if (!target) return 0;
    if (healer) amount *= party.rules.allyHeal; // the tier's rule (src/trial.js)
    if (target.isPlayer) {
      if (target.downed) return 0;
      return party.healPlayer(amount, target);
    }
    if (target.down) return 0;
    const before = target.hp;
    target.hp = Math.min(target.maxHp, target.hp + amount);
    const got = target.hp - before;
    if (got > 0 && healer) for (const e of party.enemies || []) if (e.threat && e.threat.size) addThreat(e, healer, got * 0.5 / Math.max(1, (party.enemies || []).length));
    return got;
  }
  function frac(a) {
    if (a.isPlayer) return a.downed ? 0 : a.hp / party.playerMax(a);
    return a.down ? 0 : a.hp / a.maxHp;
  }

  // A hunter at 0 HP goes down instead of dying, while someone can still pick them up:
  // another hunter or a bot. main.js sets `downed` when this says yes.
  function tryDownPlayer(h = hunters[0]) {
    if (!party.active || !h || !actors().some((a) => a !== h)) return false;
    // The tier's rule (src/trial.js): each hunter has this many pick-ups in a run, then a
    // fall is final.
    if ((pickups.get(h) || 0) >= party.rules.pickups) return false;
    pickups.set(h, (pickups.get(h) || 0) + 1);
    h.downT = PARTY.downTime;
    h.rez = 0;
    for (const e of party.enemies || []) if (e.threat) e.threat.delete(h);
    const m = members.find((x) => x.role === 'healer' && !x.down) || members.find((x) => !x.down);
    if (m) say(m, 'reviving', true);
    return true;
  }

  // ---- Telegraphs: the orange-red decals on the ground ----
  function scanZones(enemies) {
    const list = [];
    const visit = (o) => {
      if (o.isMesh && o.visible && o.material && o.material.isMeshBasicMaterial && o.material.color && o.material.color.getHex() === dangerHex && (o.material.opacity ?? 1) > 0.12) list.push(o);
    };
    for (const e of enemies) if (e.group) e.group.traverse(visit);
    for (const o of scene.children) if (o.isMesh) visit(o);
    const now = new Set();
    zones = [];
    for (const o of list) {
      now.add(o.uuid);
      if (!seen.has(o.uuid)) seen.set(o.uuid, time);
      box.setFromObject(o);
      if (box.max.y > 1.4) continue; // eyes and cores float; decals lie on the ground
      zones.push({ id: o.uuid, minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z, t0: seen.get(o.uuid) });
    }
    for (const k of [...seen.keys()]) if (!now.has(k)) seen.delete(k);
  }
  // The zone this bot knows about and stands in, if any (with its personal margin).
  function threatZone(m, x, z, extra = 0) {
    const P = PERSONALITIES[m.pers];
    const mg = m.r + P.margin + extra;
    for (const zn of zones) {
      if (time - zn.t0 < m.react + (P.risky && Math.random() < 0.1 ? 0.3 : 0)) continue;
      if (x > zn.minX - mg && x < zn.maxX + mg && z > zn.minZ - mg && z < zn.maxZ + mg) return { zn, mg };
    }
    return null;
  }
  function escapeFrom(hit, x, z, out) {
    const { zn, mg } = hit;
    const opts = [
      [zn.minX - mg - 0.3, z],
      [zn.maxX + mg + 0.3, z],
      [x, zn.minZ - mg - 0.3],
      [x, zn.maxZ + mg + 0.3],
    ];
    let best = opts[0];
    let bd = 1e9;
    for (const o of opts) {
      const d = (o[0] - x) ** 2 + (o[1] - z) ** 2 + (o[0] ** 2 + o[1] ** 2 > 100 ? 50 : 0);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    out.set(best[0], 0, best[1]);
  }

  // ---- Projectiles from healers (and their weak bolts) ----
  function launch(kind, from, to, onArrive, color) {
    const mesh = new THREE.Mesh(kind === 'potion' ? potGeo : shotGeo, new THREE.MeshBasicMaterial({ color, toneMapped: false }));
    mesh.position.copy(from); // the staff's light or the throwing hand
    mesh.layers.set(1);
    scene.add(mesh);
    shots.push({ mesh, to, kind, onArrive, color, t: 0, from: mesh.position.clone(), speed: kind === 'potion' ? 9 : 13 });
    hfx.sparkle(from, color, 5, { speed: 1.4, size: 0.08, life: 0.3 });
  }

  // ---- Brains ----
  function liveEnemies(enemies) {
    return enemies.filter((e) => !e.dead && !(e.dying >= 0) && (e.spawn === undefined || e.spawn >= 0.6) && !e.practice);
  }

  // A spot to stand and wait is moved sideways out of every hunter's column on the screen
  // (the view looks along -x, -z, so screen right is (1, -1) and screen up is (-1, -1)).
  // The tank keeps to the left and the healer to the right unless the spot is already
  // well to one side. Spots to fight from or to pick someone up from are left alone.
  function standClear(m, goal) {
    for (const h of hunters) {
      const dx = goal.x - h.pos.x;
      const dz = goal.z - h.pos.z;
      const r = (dx - dz) * Math.SQRT1_2;
      const u = (-dx - dz) * Math.SQRT1_2;
      if (Math.abs(u) >= PARTY.clearDepth || Math.abs(r) >= PARTY.clearSide) continue;
      const side = r > 0.8 ? 1 : r < -0.8 ? -1 : m.role === 'tank' ? -1 : 1;
      const push = (side * PARTY.clearSide - r) * Math.SQRT1_2;
      goal.x += push;
      goal.z -= push;
    }
    return goal;
  }

  function thinkTank(m, ctx, foes) {
    const C = CLASSES[m.cls];
    const healer = members.find((x) => x.role === 'healer');
    let tgt = null;
    if (focus && focus.e && !focus.e.dead && !(focus.e.dying >= 0)) tgt = focus.e;
    // Peel: anything hitting the healer or a downed-player rescuer gets taunted.
    if (m.cd.taunt <= 0) {
      const onHealer = foes.find((e) => !SLIMES.has(e.typeId) && e.tgt === healer && healer && !healer.down);
      const offTank = foes.filter((e) => !SLIMES.has(e.typeId) && e.tgt && e.tgt !== m).sort((a, b) => (b.guardian ? 1 : 0) - (a.guardian ? 1 : 0))[0];
      const t = onHealer || offTank;
      if (t && Math.hypot(t.pos.x - m.pos.x, t.pos.z - m.pos.z) < 9) {
        taunt(t, m);
        m.cd.taunt = 7 / party.rules.hold;
        const clang = () => hfx.pop(m.hero.rig.at('tip', _at), '#fff3c4', 0.34);
        m.anim.play('taunt', { hit: clang, mark: clang });
        hfx.ring(m.pos, '#7fe0d2', 0.5, 2.4, 0.45);
        ping(t.pos);
        bubble(m, 'Taunt!', true);
        if (t.tgt && t.tgt.isPlayer && Math.random() < 0.5) say(m, 'pull');
        tgt = tgt || t;
      }
    }
    if (m.cd.roar <= 0) {
      const near = foes.filter((e) => Math.hypot(e.pos.x - m.pos.x, e.pos.z - m.pos.z) < 6.5 && e.tgt !== m);
      if (near.length >= 3) {
        for (const e of near) taunt(e, m);
        m.anim.play('roar', {
          hit: () => {
            hfx.ring(m.pos, '#7fe0d2', 0.6, 6.5, 0.6);
            hfx.ring(m.pos, '#ffffff', 0.4, 4, 0.45, { opacity: 0.6 });
          },
        });
        m.cd.roar = 14;
        bubble(m, 'Roar', true);
        ping(m.pos);
      }
    }
    if (!tgt) {
      // Guardians and tough creatures first, then whatever is chasing a teammate.
      const tough = foes.filter((e) => !SLIMES.has(e.typeId));
      const pool = tough.length ? tough : foes;
      let best = null;
      let bs = -1e9;
      for (const e of pool) {
        const d = Math.hypot(e.pos.x - m.pos.x, e.pos.z - m.pos.z);
        const s = (e.guardian ? 30 : 0) + (e.tgt && e.tgt !== m ? 8 : 0) - d;
        if (s > bs) {
          bs = s;
          best = e;
        }
      }
      tgt = best;
    }
    m.target = tgt;
    if (tgt) {
      // Stand on the far side so the creature turns its back on the ranger.
      const player = lead(tgt.pos, ctx.player);
      tmp.set(tgt.pos.x - player.pos.x, 0, tgt.pos.z - player.pos.z);
      if (tmp.lengthSq() < 0.01) tmp.set(1, 0, 0);
      tmp.normalize().multiplyScalar((tgt.r || 0.6) + 0.75);
      m.goal.set(tgt.pos.x + tmp.x, 0, tgt.pos.z + tmp.z);
      // Close enough to swing: go straight in instead of circling.
      const d = Math.hypot(tgt.pos.x - m.pos.x, tgt.pos.z - m.pos.z);
      if (d < (tgt.r || 0.6) + 1.4) m.goal.lerp(tgt.pos, 0.2);
    } else {
      // Nothing to fight: stay a step ahead of the ranger toward the middle.
      const player = lead(m.pos, ctx.player);
      standClear(m, m.goal.set(player.pos.x * 0.8 - 1.4, 0, player.pos.z * 0.8 - 1));
    }
    void C;
  }

  function thinkHealer(m, ctx, foes) {
    const C = CLASSES[m.cls];
    const all = [...hunters, ...members];
    // Revive first, if it is safe.
    const downed = hunters.filter((h) => h.downed);
    for (const x of members) if (x !== m && x.down && !x.out) downed.push(x);
    let rez = null;
    for (const d of downed) {
      const unsafe = foes.some((e) => Math.hypot(e.pos.x - d.pos.x, e.pos.z - d.pos.z) < 2.2) || threatZone(m, d.pos.x, d.pos.z);
      if (!unsafe) {
        rez = d;
        break;
      }
    }
    if (rez) {
      m.goal.set(rez.pos.x + 0.9, 0, rez.pos.z + 0.4);
      m.rezTarget = rez;
    } else {
      m.rezTarget = null;
      // Keep the group in reach but stay away from the fight.
      const tank = members.find((x) => x.role === 'tank' && !x.down);
      const player = lead(m.pos, ctx.player);
      const anchor = PERSONALITIES[m.pers].protect || !tank ? player.pos : tmp2.copy(player.pos).lerp(tank.pos, 0.35);
      let ax = 0;
      let az = 0;
      for (const e of foes) {
        const dx = anchor.x - e.pos.x;
        const dz = anchor.z - e.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        if (d < 9) {
          ax += (dx / d) * (9 - d);
          az += (dz / d) * (9 - d);
        }
      }
      const l = Math.hypot(ax, az);
      const back = 3.6;
      if (l > 0.01) m.goal.set(anchor.x + (ax / l) * back, 0, anchor.z + (az / l) * back);
      // Nothing near: wait at the hunter's side (screen right, a step back), never between
      // the hunter and the camera, where the healer and its name tag would cover the hunter.
      else m.goal.set(anchor.x + 1.2, 0, anchor.z - 2);
      // The anchor is not always the hunter, so either spot can still land on one.
      standClear(m, m.goal);
    }
    // Heal whoever needs it most. Pre-heal anyone standing in a known telegraph.
    let worst = null;
    let wf = 1;
    for (const a of all) {
      if (a === m && m.down) continue;
      if (a.down || a.downed) continue;
      let f = frac(a);
      if (threatZone(m, a.pos.x, a.pos.z, -0.2)) f -= 0.25;
      if (f < wf) {
        wf = f;
        worst = a;
      }
    }
    if (m.cd.heal <= 0 && worst && wf < 0.8) {
      const dist = Math.hypot(worst.pos.x - m.pos.x, worst.pos.z - m.pos.z);
      if (dist < 11) {
        // The heal leaves at the cast's moment (src/hero-anim.js), from the staff or the hand.
        const glow = m.hero.rig.glowColor;
        m.faceAt = worst;
        m.faceT = 0.6;
        if (C.heal === 'orb') {
          m.anim.play('cast', {
            hit: () => launch('orb', m.hero.rig.at('cast', _at), worst, () => {
              heal(worst, 14, m);
              hfx.healed(worst.pos, glow, true);
              if (worst.isAlly) {
                worst.hot = 4 * party.rules.allyHeal;
                worst.hotT = 3;
              } else party.hotPlayer(4 * party.rules.allyHeal, 3, worst);
            }, '#c9f5b0'),
          });
          m.cd.heal = 1.8;
        } else if (C.heal === 'shield') {
          m.anim.play('cast', {
            hit: () => {
              if (worst.isAlly) worst.shield = Math.max(worst.shield, 25 * party.rules.allyHeal);
              else party.shieldPlayer(25 * party.rules.allyHeal, worst);
              heal(worst, 8, m);
              ping(worst.pos, '#d9d4ff');
              hfx.notes(m.hero.rig.at('cast', _at), [glow, '#f0c860', '#ffffff'], 4);
              hfx.bubble(worst, glow);
              hfx.healed(worst.pos, glow);
            },
          });
          m.cd.heal = 3.2;
        } else {
          const at = worst.pos.clone();
          m.anim.play('cast', {
            hit: () => launch('potion', m.hero.rig.at('cast', _at), at, () => {
              for (const a of all) if (Math.hypot(a.pos.x - at.x, a.pos.z - at.z) < 2.6 && heal(a, 18, m) > 0) hfx.healed(a.pos, glow);
              party.fx?.burst(new THREE.Vector3(at.x, 0.4, at.z), '#d8f5a0', 14, { speed: 3, up: 2, size: 0.1, life: 0.5 });
              hfx.ring(at, glow, 0.4, 2.6, 0.45);
            }, '#e9e0b0'),
          });
          m.cd.heal = 2.4;
        }
        if (worst.isPlayer && Math.random() < 0.15) say(m, 'heal');
      }
    }
    // Druid ring when several are hurt.
    if (C.heal === 'orb' && m.cd.ring <= 0) {
      const hurt = all.filter((a) => !a.down && !a.downed && frac(a) < 0.75);
      if (hurt.length >= 2) {
        m.cd.ring = 11;
        const c = hurt.reduce((v, a) => v.add(a.pos), new THREE.Vector3()).multiplyScalar(1 / hurt.length);
        m.anim.play('ring', {
          hit: () => {
            party.rings.push({ x: c.x, z: c.z, t: 4, healer: m });
            hfx.zone(c.x, c.z, 3, 4, '#c9f5b0');
            ping(c, '#c9f5b0');
          },
        });
      }
    }
    // Chip damage when nothing needs healing.
    if (m.cd.bolt <= 0 && wf > 0.85 && foes.length) {
      const e = (focus && focus.e && !focus.e.dead ? focus.e : null) || nearest(foes, m.pos);
      if (e && Math.hypot(e.pos.x - m.pos.x, e.pos.z - m.pos.z) < 10) {
        m.faceAt = e;
        m.faceT = 0.45;
        m.anim.play('bolt', {
          hit: () => launch('bolt', m.hero.rig.at('tip', _at), e, () => {
            if (!e.dead && !(e.dying >= 0)) {
              party.hitEnemy(e, 0.6, m);
              addThreat(e, m, 0.6);
              hfx.pop(_at.set(e.pos.x, 0.7, e.pos.z), CLASSES[m.cls].trim, 0.3);
            }
          }, CLASSES[m.cls].trim),
        });
        m.cd.bolt = 1.7;
      }
    }
  }

  // ---- Per-frame ----
  function update(dt, ctx) {
    if (!party.active) return;
    time += dt;
    const { enemies, collide, playR } = ctx;
    if (ctx.hunters && ctx.hunters !== hunters) setHunters(ctx.hunters);
    party.enemies = enemies;
    const foes = liveEnemies(enemies);
    for (const e of enemies) {
      if (e.tauntT > 0) e.tauntT -= dt;
      if (e.tgtT > 0) e.tgtT -= dt;
    }
    zoneT -= dt;
    if (zoneT <= 0) {
      zoneT = 0.1;
      scanZones(enemies);
    }
    if (focus && (focus.t -= dt) <= 0) focus = null;
    if (regroupT > 0) regroupT -= dt;
    if (hold && (hold.t -= dt) <= 0) hold = null;

    // Hunters who are down. Anyone standing next to one picks them up: the other hunter
    // or a bot. The clock only runs while no hunter is on their feet.
    const hunterUp = hunters.some((h) => !h.downed);
    for (const h of hunters) {
      if (!h.downed) continue;
      if (!hunterUp) h.downT -= dt;
      const rescuer = actors().find((a) => near(a, h, PARTY.reviveRange));
      if (rescuer) {
        h.rez = (h.rez || 0) + dt;
        if (h.rez >= PARTY.reviveTime) {
          h.rez = 0;
          party.revivePlayer(PARTY.reviveHp, h);
          hfx.revived(h.pos);
          if (rescuer.isAlly) say(rescuer, 'reviving');
        }
      } else if (h.rez) h.rez = Math.max(0, h.rez - dt * 0.5);
    }
    // The run is lost when no hunter stands and nobody can reach one in time.
    if (hunters.length && hunters.every((h) => h.downed) && (!members.some((m) => !m.down) || hunters.every((h) => h.downT <= 0))) {
      for (const h of hunters) h.rez = 0;
      party.wipe();
    }

    for (const m of members) {
      const C = CLASSES[m.cls];
      for (const k in m.cd) m.cd[k] -= dt;
      m.invuln = Math.max(0, m.invuln - dt);
      m.hurtT = Math.max(0, (m.hurtT || 0) - dt * 4);
      if (m.hotT > 0) {
        m.hotT -= dt;
        heal(m, m.hot * dt, null);
      }
      if (m.down) {
        if (!m.out) {
          m.downT -= dt;
          // Revived by the ranger standing close, or by a healer bot.
          const byPlayer = hunters.some((h) => !h.downed && near(h, m, PARTY.reviveRange));
          const byBot = members.some((x) => x !== m && !x.down && x.rezTarget === m && Math.hypot(x.pos.x - m.pos.x, x.pos.z - m.pos.z) < PARTY.reviveRange);
          if (byPlayer || byBot) m.rez = (m.rez || 0) + dt;
          else if (m.rez) m.rez = Math.max(0, m.rez - dt * 0.5);
          if (m.rez >= PARTY.reviveTime) {
            m.down = false;
            m.rez = 0;
            m.hp = m.maxHp * PARTY.reviveHp;
            m.invuln = 1.2;
            hfx.revived(m.pos);
            say(m, 'thanks', true);
            if (byPlayer) emote(m, 'bow');
          } else if (m.downT <= 0) m.out = true;
        }
        m.vel.set(0, 0, 0);
        animate(m, dt);
        continue;
      }
      m.think -= dt;
      if (m.think <= 0) {
        m.think = 0.18 + Math.random() * 0.06;
        if (m.role === 'tank') thinkTank(m, ctx, foes);
        else thinkHealer(m, ctx, foes);
        // Orders win over the plan, but never over a telegraph.
        if (regroupT > 0) {
          const on = regroupOn && !regroupOn.downed ? regroupOn : lead(m.pos, ctx.player);
          standClear(m, m.goal.set(on.pos.x + (m.role === 'tank' ? -1.3 : 1.3), 0, on.pos.z + 1));
        }
        if (hold) standClear(m, m.goal.set(hold.pos.x + (m.role === 'tank' ? -0.8 : 0.8), 0, hold.pos.z));
        const hit = threatZone(m, m.pos.x, m.pos.z);
        if (hit) escapeFrom(hit, m.pos.x, m.pos.z, m.goal);
        else {
          const g = threatZone(m, m.goal.x, m.goal.z);
          if (g) escapeFrom(g, m.goal.x, m.goal.z, m.goal);
        }
        // Idle between waves: drift and fidget.
        if (!foes.length && hunterUp && Math.random() < 0.02) emote(m, pick(['shrug', 'flex', 'point']));
      }
      // Move.
      tmp.set(m.goal.x - m.pos.x, 0, m.goal.z - m.pos.z);
      const d = tmp.length();
      const speed = C.speed * (threatZone(m, m.pos.x, m.pos.z) ? 1.25 : 1);
      if (d > 0.25) tmp.multiplyScalar(Math.min(speed, d * 4) / d);
      else tmp.set(0, 0, 0);
      m.vel.lerp(tmp, 1 - Math.exp(-12 * dt));
      m.pos.addScaledVector(m.vel, dt);
      // Do not stand inside creatures.
      for (const e of foes) {
        const dx = m.pos.x - e.pos.x;
        const dz = m.pos.z - e.pos.z;
        const dd = Math.hypot(dx, dz);
        const min = (e.r || 0.5) + m.r;
        if (dd < min && dd > 1e-4) {
          m.pos.x += (dx / dd) * (min - dd);
          m.pos.z += (dz / dd) * (min - dd);
        }
      }
      collide(m.pos, m.r);
      const pd = Math.hypot(m.pos.x, m.pos.z);
      if (pd > playR - m.r) m.pos.multiplyScalar((playR - m.r) / pd);
      // Face the target while fighting, else the way we walk.
      const face = m.role === 'tank' && m.target ? m.target.pos : null;
      m.faceT -= dt;
      if (face) m.yaw = Math.atan2(face.x - m.pos.x, face.z - m.pos.z);
      else if (m.faceT > 0 && m.faceAt) m.yaw = Math.atan2(m.faceAt.pos.x - m.pos.x, m.faceAt.pos.z - m.pos.z); // turned to whoever the spell is for
      else if (m.vel.lengthSq() > 0.3) m.yaw = Math.atan2(m.vel.x, m.vel.z);
      // Tank swings.
      if (m.role === 'tank' && m.target && m.cd.atk <= 0) {
        const e = m.target;
        const reach = (e.r || 0.6) + 1.15;
        if (!e.dead && !(e.dying >= 0) && Math.hypot(e.pos.x - m.pos.x, e.pos.z - m.pos.z) < reach) {
          m.cd.atk = C.atk;
          const dmg = C.dmg * (1 + 0.1 * (tier - 1));
          // The blow lands when the swing does (src/hero-anim.js), if the creature is
          // still there to be hit.
          m.anim.play('attack', {
            hit: () => {
              const dx = e.pos.x - m.pos.x;
              const dz = e.pos.z - m.pos.z;
              const d = Math.hypot(dx, dz) || 1;
              if (e.dead || e.dying >= 0 || d > reach + 1) return;
              const er = (e.r || 0.6) * 0.7;
              hfx.pop(_at.set(e.pos.x - (dx / d) * er, 0.65, e.pos.z - (dz / d) * er), '#fff0b8', 0.5 + (C.knock ? 0.2 : 0));
              party.hitEnemy(e, dmg, m, C.knock ? tmp2.set(dx, 0, dz).normalize().multiplyScalar(C.knock) : null);
              addThreat(e, m, dmg * 3 * party.rules.hold);
              if (C.leech) heal(m, C.leech, null);
            },
          });
        }
      }
      // Reviving pose.
      if (m.rezTarget && Math.hypot(m.rezTarget.pos.x - m.pos.x, m.rezTarget.pos.z - m.pos.z) < PARTY.reviveRange) m.yaw = Math.atan2(m.rezTarget.pos.x - m.pos.x, m.rezTarget.pos.z - m.pos.z);
      animate(m, dt);
    }

    // Druid rings.
    for (let i = party.rings.length - 1; i >= 0; i--) {
      const r = party.rings[i];
      r.t -= dt;
      for (const a of [...hunters, ...members]) if (Math.hypot(a.pos.x - r.x, a.pos.z - r.z) < 3) heal(a, 6 * dt, r.healer);
      if (Math.random() < dt * 20) party.fx?.burst(new THREE.Vector3(r.x + (Math.random() - 0.5) * 5, 0.2, r.z + (Math.random() - 0.5) * 5), '#c9f5b0', 1, { speed: 0.3, up: 1.5, size: 0.08, life: 0.7, gravity: -1 });
      if (r.t <= 0) party.rings.splice(i, 1);
    }

    // Projectiles.
    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i];
      const to = s.to.pos || s.to;
      tmp.set(to.x - s.mesh.position.x, (s.kind === 'potion' ? 0.3 : 1.1) - s.mesh.position.y, to.z - s.mesh.position.z);
      const d = tmp.length();
      s.t += dt;
      if (d < 0.35 || s.t > 2) {
        if (s.t <= 2) s.onArrive();
        scene.remove(s.mesh);
        s.mesh.material.dispose();
        shots.splice(i, 1);
        continue;
      }
      s.mesh.position.addScaledVector(tmp, Math.min(1, (s.speed * dt) / d));
      if (Math.random() < dt * 45) hfx.shape('star', s.mesh.position, _zero, s.color, 0.07, 0.3, { spin: 3 });
      if (s.kind === 'potion') s.mesh.position.y += Math.sin(Math.min(1, s.t * 2) * Math.PI) * dt * 3;
    }
    for (let i = pings.length - 1; i >= 0; i--) {
      const p = pings[i];
      p.age += dt;
      const k = p.age / 0.9;
      p.mesh.scale.setScalar(0.6 + k * 0.8);
      p.mesh.material.opacity = 1 - k;
      if (k >= 1) {
        scene.remove(p.mesh);
        p.mesh.material.dispose();
        pings.splice(i, 1);
      }
    }
    hfx.update(dt);
  }

  // Motion lives in src/hero-anim.js. This says what the hero is doing: how fast it
  // goes, where it faces, what it looks at, and whether it kneels over someone.
  const animState = { vx: 0, vz: 0, yaw: 0, down: false, combat: false, channel: false, look: null };
  function animate(m, dt) {
    const st = animState;
    st.vx = m.vel.x;
    st.vz = m.vel.z;
    st.yaw = m.yaw;
    st.down = m.down;
    const rez = !m.down && m.rezTarget && Math.hypot(m.rezTarget.pos.x - m.pos.x, m.rezTarget.pos.z - m.pos.z) < PARTY.reviveRange ? m.rezTarget : null;
    st.channel = !!rez;
    const tgt = m.target && !m.target.dead && !(m.target.dying >= 0) ? m.target : null;
    st.combat = m.role === 'tank' ? !!tgt && Math.hypot(tgt.pos.x - m.pos.x, tgt.pos.z - m.pos.z) < 6 : (party.enemies || []).some((e) => !e.dead && !(e.dying >= 0) && !e.practice);
    let look = rez || (m.faceT > 0 ? m.faceAt : null) || tgt;
    if (!look) {
      const h = nearest(hunters.filter((x) => !x.downed), m.pos);
      if (h && Math.hypot(h.pos.x - m.pos.x, h.pos.z - m.pos.z) < 6) look = h;
    }
    st.look = look ? look.pos : null;
    m.anim.update(dt, st);
    // Light flows from the staff to the one being picked up.
    if (rez && (m.moteT -= dt) <= 0) {
      m.moteT = 0.07;
      m.hero.rig.at('tip', _at);
      hfx.shape('star', _at, tmp2.set((Math.random() - 0.5) * 2, 1.2, (Math.random() - 0.5) * 2), m.hero.rig.glowColor || '#bff8ff', 0.08, 0.55, { home: new THREE.Vector3(rez.pos.x, 0.4, rez.pos.z), pull: 26, drag: 3 });
    }
    m.hero.ring.material.opacity = m.down ? 0.25 + Math.sin(time * 6) * 0.15 : 0.55;
  }

  // HUD bits: bars above heads, name tags, frames.
  const v = new THREE.Vector3();
  function updateHud(dt, quiet = false) {
    if (!party.active) return;
    tagsEl.style.display = quiet ? 'none' : '';
    for (const m of members) {
      m.bar.set(m.down ? 0 : m.hp / m.maxHp);
      m.bar.update(dt, m.pos, m.bar.floatY, camera);
      v.set(m.pos.x, m.bar.floatY + 0.3, m.pos.z).project(camera);
      const x = (v.x * 0.5 + 0.5) * innerWidth;
      const y = (-v.y * 0.5 + 0.5) * innerHeight;
      m.tag.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px)`;
      m.bubbleT -= dt;
      m.bubble.classList.toggle('show', m.bubbleT > 0);
      if (m.frame) {
        m.frame.fill.style.width = `${m.down ? 0 : (m.hp / m.maxHp) * 100}%`;
        m.frame.shield.style.width = `${Math.min(100, (m.shield / m.maxHp) * 100)}%`;
        m.frame.el.classList.toggle('down', m.down);
        m.frame.state.textContent = m.down ? (m.out ? 'Out until the level ends' : m.rez ? `Reviving ${Math.round((m.rez / PARTY.reviveTime) * 100)}%` : `Down ${Math.ceil(m.downT)} s, stand next to them`) : '';
      }
    }
  }

  // ---- Orders ----
  function order(n, aim, enemies, player) {
    if (!party.active || !members.length) return;
    const talker = pick(members.filter((m) => !m.down)) || members[0];
    if (n === 1) {
      const foes = liveEnemies(enemies);
      const e = nearest(foes, aim);
      if (!e || Math.hypot(e.pos.x - aim.x, e.pos.z - aim.z) > 3.5) return;
      focus = { e, t: PARTY.orderTime };
      regroupT = 0;
      hold = null;
      ping(e.pos, '#bff8ff');
    } else if (n === 2) {
      regroupT = PARTY.orderTime;
      regroupOn = player;
      hold = null;
      ping(player.pos, '#bff8ff');
    } else if (n === 3) {
      hold = { pos: new THREE.Vector3(aim.x, 0, aim.z), t: PARTY.orderTime };
      regroupT = 0;
      ping(hold.pos, '#bff8ff');
    }
    if (Math.random() < 0.6) say(talker, 'order', true);
  }

  // ---- Events ----
  function onWaveClear() {
    // A hunter still down when the glade falls quiet gets back up.
    for (const h of hunters) if (h.downed) party.revivePlayer(PARTY.reviveHp, h);
    for (const m of members) {
      if (m.down) {
        m.down = false;
        m.out = false;
        m.rez = 0;
        m.hp = m.maxHp * 0.5;
        hfx.revived(m.pos);
      } else m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.3);
      m.shield = 0;
    }
    const m = pick(members);
    if (m && Math.random() < 0.35) say(m, 'wave');
    if (m && Math.random() < 0.3) emote(m, pick(['cheer', 'flex', 'dance']));
  }
  function onGuardian(e) {
    const m = members.find((x) => x.role === 'tank') || members[0];
    if (m) say(m, 'guardian', true, { g: e.guardian?.name || 'boss' });
  }
  function onGuardianKill() {
    for (const m of members) if (!m.down) emote(m, Math.random() < 0.5 ? 'cheer' : 'bow');
  }
  function onPerfectKill() {
    const m = pick(members.filter((x) => !x.down));
    if (m && Math.random() < 0.35) say(m, 'nice');
  }
  function onEnd(won) {
    for (const m of members) {
      if (Math.random() < 0.8) {
        m.chatT = 0;
        chatGlobalT = 0;
        say(m, won ? 'win' : 'lose', true);
      }
      if (won) emote(m, 'dance');
    }
  }

  // ---- Area damage from creatures ----
  function areaHit(p, radius, dmg, by) {
    for (const m of members) if (!m.down && Math.hypot(m.pos.x - p.x, m.pos.z - p.z) < radius + 0.3) damage(m, dmg, p, by);
  }
  function segHit(p0, p1, dmg, segCircle) {
    for (const m of members) if (!m.down && segCircle(p0, p1, m.pos.x, m.pos.z, 0.4) >= 0) {
      damage(m, dmg, p1, 'a thorn');
      return true;
    }
    return false;
  }
  function contact(e) {
    if (!e.canHurt || !e.canHurt()) return;
    const reach = (e.hurtbox ? e.hurtbox().r * 0.85 : e.r) + 0.32;
    for (const m of members) {
      if (m.down) continue;
      const dx = m.pos.x - e.pos.x;
      const dz = m.pos.z - e.pos.z;
      if (dx * dx + dz * dz < reach * reach) damage(m, e.type.contact || 15, e.pos, e.type.label);
    }
  }

  function setChat(on) {
    chatOn = on;
    store.set('archer-botchat', on ? '1' : '0');
    if (!on) chatEl.innerHTML = '';
  }
  function setActive(on) {
    enabled = on;
    refresh();
    if (!on) clear();
  }

  const party = {
    active, members, rings: [], enemies: null, fx: null, cast: null,
    reset, update, updateHud, targetFor, ctxFor, addThreat, damage, areaHit, segHit, contact, tryDownPlayer, order,
    onWaveClear, onGuardian, onGuardianKill, onPerfectKill, onEnd, setChat, setActive, setHunters, hpMul,
    get chatOn() { return chatOn; },
    // Tuning panel: how the heroes move and how much their effects throw off.
    gui(root) {
      const f = root.addFolder('Hero motion');
      f.add(HERO_ANIM, 'cadence', 0.6, 1.6, 0.05);
      f.add(HERO_ANIM, 'bob', 0, 2, 0.05);
      f.add(HERO_ANIM, 'lean', 0, 2, 0.05);
      f.add(HERO_ANIM, 'swing', 0, 2, 0.05);
      f.add(HERO_ANIM, 'spring', 0, 2, 0.05);
      f.add(HERO_ANIM, 'turn', 4, 30, 1);
      f.add(HERO_FX, 'amount', 0, 2, 0.1);
      f.add(HERO_FX, 'trail', 0, 0.4, 0.01);
      f.close();
      return f;
    },
    // The tier's rules that reach the party, set by main.js for each run.
    rules: { hurt: 1, allyHeal: 1, pickups: Infinity, hold: 1 },
    pickupsLeft: (h = hunters[0]) => Math.max(0, party.rules.pickups - (pickups.get(h) || 0)),
    get hunters() { return hunters; },
    // Filled in by main.js. Each takes the hunter it is for as its last argument:
    // healPlayer(amount, h), hotPlayer(perSec, secs, h), shieldPlayer(amount, h),
    // revivePlayer(frac, h), playerMax(h).
    hitEnemy: () => {}, healPlayer: () => 0, hotPlayer: () => {}, shieldPlayer: () => {}, revivePlayer: () => {}, wipe: () => {}, playerMax: () => 100, onThorns: null,
  };
  return party;
}
