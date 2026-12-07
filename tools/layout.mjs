// Scores a cover layout for the plays it offers, and draws it top-down.
//   node tools/layout.mjs [outDir=tools/out]      (npm run layout)
// Checks every layout in src/layout.js against the layout rules (exits 1 when one
// is broken), prints one row per measure for the old random layout and for each
// candidate, and writes layout-<name>.svg (and .png when Playwright is installed).
//
// The numbers are geometry only: no browser, no bots, the same on every machine.
// They say how often a play is on offer from where an archer usually stands, not
// how hard the game is. Use tools/bots.mjs for that.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { LAYOUTS, SUN, TREE_SHAPE, GLADE_R, PLAY_R, coverPieces, coverColliders, bounceNormal, stage } from '../src/layout.js';

export { GLADE_R, PLAY_R };
const RANGE = 26; // full-draw reach
const PLAYER_R = 0.42;
const ARROW_R = 0.06;

// The cover main had before the hand layout: nine pieces from a seeded random pass,
// in the first 17 m glade. Kept for reference; its scores do not compare across arena sizes.
export const LEGACY = [
  { kind: 'tree', x: 7.25, z: -8.58, r: 0.69, h: 5, sight: true },
  { kind: 'tree', x: 10.27, z: -1.68, r: 0.65, h: 5, sight: true },
  { kind: 'tree', x: -1.75, z: -11.22, r: 0.65, h: 5, sight: true },
  { kind: 'stump', x: 8.03, z: 6.12, r: 0.72, h: 0.75 },
  { kind: 'stump', x: -8.35, z: 6.96, r: 0.77, h: 0.8 },
  { kind: 'stump', x: -6.45, z: -7.14, r: 0.65, h: 0.68 },
  { kind: 'rock', x: 1.46, z: -6.77, r: 0.76, h: 0.86 },
  { kind: 'rock', x: -3.95, z: 10.53, r: 0.8, h: 0.9, sight: true },
  { kind: 'rock', x: -11.03, z: 0.6, r: 0.8, h: 0.9, sight: true },
];

// ---- Geometry ----------------------------------------------------------------
// Distance along a ray (unit dx, dz) to a circle, or Infinity. Starts inside count as a miss.
function rayCircle(ox, oz, dx, dz, cx, cz, r) {
  const fx = ox - cx;
  const fz = oz - cz;
  const b = fx * dx + fz * dz;
  const c = fx * fx + fz * fz - r * r;
  if (c <= 0) return Infinity;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t > 0 ? t : Infinity;
}

// Is the straight path from a to b crossed by any piece that passes `ok`? `pad` widens the pieces.
function blocked(ax, az, bx, bz, cols, pad = 0, ok = null, stopShort = 0) {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 1e-6) return false;
  const dx = (bx - ax) / len;
  const dz = (bz - az) / len;
  for (const c of cols) {
    if (ok && !ok(c)) continue;
    if (rayCircle(ax, az, dx, dz, c.x, c.z, c.r + pad) < len - stopShort) return true;
  }
  return false;
}

const inCover = (x, z, cols, pad) => cols.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + pad);

function grid(maxR, step, keep) {
  const out = [];
  const n = Math.ceil(maxR / step);
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      // Offset rows so the samples do not line up with the pieces.
      const x = (i + 0.37) * step;
      const z = (j + 0.21) * step;
      if (Math.hypot(x, z) <= maxR && keep(x, z)) out.push({ x, z });
    }
  }
  return out;
}

// Where an archer can get to before a boar's aim locks or a thorn lands: about 0.4 s of running.
const STEP_OUT = 2.4;
function reachable(p, cols) {
  const out = [p];
  for (const d of [STEP_OUT / 2, STEP_OUT]) {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const x = p.x + Math.cos(a) * d;
      const z = p.z + Math.sin(a) * d;
      if (Math.hypot(x, z) < PLAY_R - PLAYER_R && !inCover(x, z, cols, PLAYER_R)) out.push({ x, z });
    }
  }
  return out;
}

// ---- Measures ----------------------------------------------------------------
export function score(cols) {
  // Where the archer stands: the inner 9 m, where kiting happens.
  const P = grid(9, 1.5, (x, z) => !inCover(x, z, cols, PLAYER_R));
  // Where a creature can be on its way in.
  const E = grid(12.5, 1.5, (x, z) => !inCover(x, z, cols, 0.8));
  const S = grid(13.5, 2, (x, z) => Math.hypot(x, z) >= 6 && !inCover(x, z, cols, 1.2));
  const m = {};

  // Cover within reach.
  const dist = P.map((p) => Math.min(...cols.map((c) => Math.hypot(c.x - p.x, c.z - p.z) - c.r)) - PLAYER_R);
  m.coverWithin3m = dist.filter((d) => d <= 3).length / P.length;
  m.meanDistToCover = dist.reduce((a, b) => a + b, 0) / P.length;
  m.clearCenterRadius = Math.min(...cols.map((c) => Math.hypot(c.x, c.z) - c.r));

  // Open lanes: a clear line of fire from the archer to the rim.
  let open = 0;
  let lanes = 0;
  for (const p of P) {
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2;
      lanes++;
      if (!blocked(p.x, p.z, Math.cos(a) * (PLAY_R - 0.5), Math.sin(a) * (PLAY_R - 0.5), cols, ARROW_R)) open++;
    }
  }
  m.openLanes = open / lanes;
  // The same from the stage itself (the inner 4 m), where a wave is met.
  let sOpen = 0;
  let sLanes = 0;
  for (const p of P) {
    if (Math.hypot(p.x, p.z) > 4) continue;
    for (let k = 0; k < 96; k++) {
      const a = (k / 96) * Math.PI * 2;
      sLanes++;
      if (!blocked(p.x, p.z, Math.cos(a) * (PLAY_R - 0.5), Math.sin(a) * (PLAY_R - 0.5), cols, ARROW_R)) sOpen++;
    }
  }
  m.stageOpen = sOpen / sLanes;

  // Boar bait: a boar 8 m away locks its lane on the archer. Can the archer be
  // standing where that lane runs into cover first?
  let bait = 0;
  let boars = 0;
  for (const p of P) {
    const spots = reachable(p, cols);
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const bx = p.x + Math.cos(a) * 8;
      const bz = p.z + Math.sin(a) * 8;
      if (Math.hypot(bx, bz) > PLAY_R - 1 || inCover(bx, bz, cols, 0.8)) continue;
      boars++;
      if (spots.some((q) => blocked(bx, bz, q.x, q.z, cols, 0.6, (c) => c.h > 0.5, 0.6 + PLAYER_R))) bait++;
    }
  }
  m.boarBait = bait / boars;

  // Thorn shelter: tall cover the archer can step behind when a spitter fires.
  let shelter = 0;
  let spits = 0;
  for (const p of P) {
    const spots = reachable(p, cols);
    for (const s of S) {
      if (Math.hypot(s.x - p.x, s.z - p.z) < 7) continue;
      spits++;
      if (spots.some((q) => blocked(s.x, s.z, q.x, q.z, cols, 0.15, (c) => c.h > 0.9))) shelter++;
    }
  }
  m.thornShelter = shelter / spits;

  // Wall slam and bank shots, over every archer and creature pair.
  let pairs = 0;
  let slamGolem = 0;
  let slamBeast = 0;
  let bankBack = 0;
  let bankFlank = 0;
  let bankEasy = 0;
  let backDeg = 0;
  const STEP = 0.25; // degrees between test rays
  const RE = 0.6 + ARROW_R; // a beetle-sized hurtbox
  for (const p of P) {
    // Every aim that bounces: where it leaves the cover, which way, and how far it flies.
    const bounces = [];
    for (let a = 0; a < 360; a += STEP) {
      const dx = Math.cos((a * Math.PI) / 180);
      const dz = Math.sin((a * Math.PI) / 180);
      let t1 = RANGE;
      let hit = null;
      for (const c of cols) {
        const t = rayCircle(p.x, p.z, dx, dz, c.x, c.z, c.r);
        if (t < t1) { t1 = t; hit = c; }
      }
      if (!hit) continue;
      const hx = p.x + dx * t1;
      const hz = p.z + dz * t1;
      const [nx, nz] = bounceNormal(hit, hx, hz);
      const dot = dx * nx + dz * nz;
      const rx = dx - 2 * dot * nx;
      const rz = dz - 2 * dot * nz;
      // A bank shot gets some reach back (see ArrowSystem in src/fx.js).
      let len = RANGE - Math.min(t1, RANGE * 0.4);
      for (const c of cols) if (c !== hit && !(hit.kind === 'log' && c.id === hit.id)) len = Math.min(len, rayCircle(hx, hz, rx, rz, c.x, c.z, c.r));
      bounces.push({ dx, dz, t1, hx, hz, rx, rz, len });
    }
    for (const e of E) {
      const ex = e.x - p.x;
      const ez = e.z - p.z;
      const d = Math.hypot(ex, ez);
      if (d < 3 || d > 13) continue;
      pairs++;
      const ux = ex / d;
      const uz = ez / d;
      // Wall slam: a perfect shot knocks the creature straight back. Does it meet cover?
      if (!blocked(p.x, p.z, e.x, e.z, cols, ARROW_R)) {
        if (blocked(e.x, e.z, e.x + ux * 0.85, e.z + uz * 0.85, cols, 0.76, null, -0.01)) slamGolem++;
        if (blocked(e.x, e.z, e.x + ux * 1.7, e.z + uz * 1.7, cols, 0.55, null, -0.01)) slamBeast++;
      }
      // Bank shot: the creature faces the archer. Count the aims whose bounce reaches
      // its back (arrow flying the way it faces) or at least gets around its shell.
      let back = 0;
      let flank = 0;
      for (const b of bounces) {
        if (rayCircle(p.x, p.z, b.dx, b.dz, e.x, e.z, RE) < b.t1) continue; // a direct hit, not a bank
        if (rayCircle(b.hx, b.hz, b.rx, b.rz, e.x, e.z, RE) > b.len) continue;
        const side = -(b.rx * ux + b.rz * uz);
        if (side >= 0.45) back++;
        if (side >= -0.3) flank++;
      }
      // On offer means an aim window of at least 1.5 degrees: findable with the bounce preview.
      if (back * STEP >= 1.5) bankBack++;
      if (back * STEP >= 4) bankEasy++;
      if (flank * STEP >= 1.5) bankFlank++;
      backDeg += back * STEP;
    }
  }
  m.slamGolem = slamGolem / pairs;
  m.slamBeast = slamBeast / pairs;
  m.bankBack = bankBack / pairs;
  m.bankFlank = bankFlank / pairs;
  m.bankEasy = bankEasy / pairs;
  m.bankBackWindowDeg = backDeg / pairs;

  // Sight: how much of a 10 m view the tall pieces hide (for the fog of war).
  let hidden = 0;
  for (const p of P) {
    for (let a = 0; a < 360; a += 2) {
      const dx = Math.cos((a * Math.PI) / 180);
      const dz = Math.sin((a * Math.PI) / 180);
      let t = 10;
      for (const c of cols) if (c.sight) t = Math.min(t, rayCircle(p.x, p.z, dx, dz, c.x, c.z, c.r));
      hidden += (100 - t * t) / 100;
    }
  }
  m.sightHidden = hidden / (P.length * 180);

  // Gates: pairs of pieces a pack has to squeeze between (1.5 to 3.5 m of clear ground).
  const gatePairs = new Set();
  for (let i = 0; i < cols.length; i++) {
    for (let j = i + 1; j < cols.length; j++) {
      if (cols[i].kind === 'log' && cols[j].id === cols[i].id) continue;
      const gap = Math.hypot(cols[i].x - cols[j].x, cols[i].z - cols[j].z) - cols[i].r - cols[j].r;
      if (gap >= 1.5 && gap <= 3.5) gatePairs.add(`${cols[i].id ?? i}|${cols[j].id ?? j}`);
    }
  }
  m.gates = gatePairs.size;
  m.pieces = new Set(cols.map((c, i) => (c.kind === 'log' ? c.id : i))).size;
  return m;
}

// ---- Rules --------------------------------------------------------------------
// World x, z back to stage u, v (screen right, screen up).
const toStage = (x, z) => ({ u: (x - z) * Math.SQRT1_2, v: (-x - z) * Math.SQRT1_2 });

// Where a tree's crown shadow lands, in stage coordinates: a capsule from a to b.
export function crownShadow(c) {
  const { u, v } = toStage(c.x, c.z);
  const scale = c.size || 1.3;
  const reach = (TREE_SHAPE.height * scale) / Math.tan((SUN.elevation * Math.PI) / 180);
  const du = Math.cos((SUN.azimuth * Math.PI) / 180);
  const dv = -Math.sin((SUN.azimuth * Math.PI) / 180);
  const k0 = reach * TREE_SHAPE.crownFrom;
  return { a: { u: u + du * k0, v: v + dv * k0 }, b: { u: u + du * reach, v: v + dv * reach }, r: TREE_SHAPE.crownR * scale };
}

// The layout rules from src/layout.js as checks. Returns one line per broken rule.
export function rules(cols) {
  const out = [];
  const name = (c, i) => c.id || `${c.kind} ${i + 1}`;
  cols.forEach((c, i) => {
    const { u, v } = toStage(c.x, c.z);
    const d = Math.hypot(c.x, c.z);
    if (d - c.r < 4.6) out.push(`${name(c, i)} stands on the stage (${(d - c.r).toFixed(1)} m from the center)`);
    if (d + c.r > PLAY_R - 1.8) out.push(`${name(c, i)} leaves less than 1.8 m between it and the rim`);
    if (Math.abs(v) - c.r < 1.5) out.push(`${name(c, i)} stands in the open left to right lane`);
    if (v < -(PLAY_R - 7.6)) out.push(`${name(c, i)} sits under the front tree line (v ${v.toFixed(1)})`);
    if (c.kind === 'tree') {
      if (v < 2) out.push(`${name(c, i)} is a tall tree in the front half (v ${v.toFixed(1)})`);
      // Distance from the center to the shadow capsule.
      const s = crownShadow(c);
      const abu = s.b.u - s.a.u;
      const abv = s.b.v - s.a.v;
      const t = Math.max(0, Math.min(1, -(s.a.u * abu + s.a.v * abv) / (abu * abu + abv * abv)));
      const near = Math.hypot(s.a.u + abu * t, s.a.v + abv * t) - s.r;
      if (near < 4.5) out.push(`${name(c, i)} throws its crown shadow on the stage (${Math.max(0, near).toFixed(1)} m from the center)`);
    }
    for (let j = i + 1; j < cols.length; j++) {
      if (c.kind === 'log' && cols[j].id === c.id) continue;
      const gap = Math.hypot(c.x - cols[j].x, c.z - cols[j].z) - c.r - cols[j].r;
      if (gap < 1.7) out.push(`${name(c, i)} and ${name(cols[j], j)} are ${gap.toFixed(1)} m apart: too tight for a golem (1.7 m)`);
    }
  });
  // A log reports each broken rule once, not once per circle.
  return [...new Set(out.map((line) => line.replace(/ \([^)]*\)| are [\d.]+ m apart/, (m0) => m0)))];
}

export const ROWS = [
  ['pieces', 'Cover pieces', (v) => String(v)],
  ['clearCenterRadius', 'Clear stage radius', (v) => v.toFixed(1) + ' m'],
  ['stageOpen', 'Open lines of fire from the stage', pct],
  ['openLanes', 'Open lines of fire from anywhere', pct],
  ['coverWithin3m', 'Cover within 3 m of the archer', pct],
  ['boarBait', 'Boar charges that can be baited into cover', pct],
  ['thornShelter', 'Thorn lines that can be broken', pct],
  ['slamGolem', 'Wall slam on offer (golem)', pct],
  ['slamBeast', 'Wall slam on offer (boar, beetle)', pct],
  ['bankBack', 'Bank shot to the back on offer', pct],
  ['bankFlank', 'Bank shot around a shell on offer', pct],
  ['bankEasy', 'Easy back bank on offer (4 degree window)', pct],
  ['bankBackWindowDeg', 'Mean aim window for a back bank', (v) => v.toFixed(2) + ' deg'],
  ['gates', 'Squeeze gates between pieces', (v) => String(v)],
  ['sightHidden', 'View hidden by tall cover (10 m)', pct],
];
function pct(v) {
  return (v * 100).toFixed(1) + '%';
}

export function table(named) {
  const names = Object.keys(named);
  const scores = names.map((n) => score(named[n]));
  const w = 44;
  const lines = [''.padEnd(w) + names.map((n) => n.padStart(12)).join('')];
  for (const [key, label, fmt] of ROWS) lines.push(label.padEnd(w) + scores.map((s) => fmt(s[key]).padStart(12)).join(''));
  return { text: lines.join('\n'), scores };
}

// ---- Drawing -----------------------------------------------------------------

export function drawPlan(cols, { title = '', size = 760, labels = true, extras = '', zones = [] } = {}) {
  const k = (size / 2 - 30) / (GLADE_R + 2.5);
  const X = (u) => (size / 2 + u * k).toFixed(1);
  const Y = (v) => (size / 2 - v * k).toFixed(1);
  const out = [];
  out.push(`<rect width="${size}" height="${size}" fill="#16231c"/>`);
  out.push(`<circle cx="${size / 2}" cy="${size / 2}" r="${(GLADE_R + 2.2) * k}" fill="#1d3226"/>`);
  out.push(`<circle cx="${size / 2}" cy="${size / 2}" r="${GLADE_R * k}" fill="#3f6a45"/>`);
  out.push(`<circle cx="${size / 2}" cy="${size / 2}" r="${PLAY_R * k}" fill="#5a8a55" stroke="#d8b46a" stroke-opacity="0.55" stroke-width="1.5" stroke-dasharray="6 6"/>`);
  out.push(`<circle cx="${size / 2}" cy="${size / 2}" r="${5 * k}" fill="#6f9f62" stroke="#e9e2c8" stroke-opacity="0.5" stroke-width="1.2"/>`);
  // What one screen shows when the archer stands in the center, and how far the archer sees.
  out.push(`<rect x="${X(-16.9)}" y="${Y(11.6)}" width="${(33.8 * k).toFixed(1)}" height="${(23.2 * k).toFixed(1)}" fill="none" stroke="#f3ecd6" stroke-opacity="0.3" stroke-width="1.2" stroke-dasharray="3 5"/>`);
  out.push(`<text x="${X(-16.5)}" y="${(+Y(11.6) + 15).toFixed(1)}" font-size="11.5" fill="#f3ecd6" fill-opacity="0.6">one screen</text>`);
  out.push(extras);
  // Crown shadows of the cover trees: long, and thrown to the right and down.
  for (const c of cols) {
    if (c.kind !== 'tree') continue;
    const sh = crownShadow(c);
    out.push(`<line x1="${X(sh.a.u)}" y1="${Y(sh.a.v)}" x2="${X(sh.b.u)}" y2="${Y(sh.b.v)}" stroke="#12251a" stroke-opacity="0.38" stroke-width="${(sh.r * 2 * k).toFixed(1)}" stroke-linecap="round"/>`);
  }
  // Number pieces, not circles: a log is one piece with its label on the middle circle.
  const num = new Map();
  const mid = new Map();
  cols.forEach((c, i) => {
    const key = c.kind === 'log' ? c.id : i;
    if (!num.has(key)) num.set(key, num.size + 1);
    if (c.kind === 'log' && (!mid.has(key) || Math.abs(c.t) < Math.abs(mid.get(key).t))) mid.set(key, c);
  });
  const sorted = cols
    .map((c, i) => ({ ...c, n: num.get(c.kind === 'log' ? c.id : i), tag: c.kind !== 'log' || mid.get(c.id) === c, ...toStage(c.x, c.z) }))
    .sort((a, b) => b.v - a.v);
  for (const c of sorted) {
    const cx = X(c.u);
    const cy = Y(c.v);
    const r = (c.r * k).toFixed(1);
    if (c.kind === 'tree') {
      out.push(`<circle cx="${cx}" cy="${cy}" r="${(2.3 * k).toFixed(1)}" fill="#1f4a2e" fill-opacity="0.5" stroke="#16321f" stroke-width="1"/>`);
      out.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="#6b4a2e" stroke="#20160e" stroke-width="2"/>`);
    } else if (c.kind === 'stump') {
      out.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="#a37a4e" stroke="#20160e" stroke-width="2"/>`);
      out.push(`<circle cx="${cx}" cy="${cy}" r="${(c.r * k * 0.55).toFixed(1)}" fill="none" stroke="#6b4a2e" stroke-width="1.2"/>`);
    } else if (c.kind === 'log') {
      out.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="#8a633c"/>`);
    } else {
      out.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="#8d979a" stroke="#1c2022" stroke-width="2"/>`);
      out.push(`<ellipse cx="${cx}" cy="${(+cy - c.r * k * 0.25).toFixed(1)}" rx="${(c.r * k * 0.6).toFixed(1)}" ry="${(c.r * k * 0.35).toFixed(1)}" fill="#6f9a5c" fill-opacity="0.8"/>`);
    }
    if (labels && c.tag) {
      const ly = +cy - Math.max(c.r * k, 8) - 7;
      out.push(`<circle cx="${cx}" cy="${ly.toFixed(1)}" r="10" fill="#f3ecd6" stroke="#20160e" stroke-width="1.2"/>`);
      out.push(`<text x="${cx}" y="${(ly + 4).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="700" fill="#20160e">${c.n}</text>`);
    }
  }
  for (const zn of zones) out.push(`<text x="${X(zn.u)}" y="${Y(zn.v)}" text-anchor="middle" font-size="14" font-style="italic" fill="#f3ecd6" fill-opacity="0.85">${zn.name}</text>`);
  if (title) out.push(`<text x="22" y="36" font-size="22" font-weight="700" fill="#f3ecd6">${title}</text>`);
  out.push(`<text x="${size / 2}" y="${size - 12}" text-anchor="middle" font-size="13" fill="#b9c7b0">camera looks in from this side</text>`);
  return out.join('\n');
}

export const svgDoc = (w, h, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Georgia, 'Times New Roman', serif">\n${body}\n</svg>\n`;

export async function toPng(svgPath, pngPath, w, h) {
  let chromium;
  try {
    const { createRequire } = await import('node:module');
    ({ chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright'));
  } catch {
    return false;
  }
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await page.goto(pathToFileURL(svgPath).href);
  await page.screenshot({ path: pngPath });
  await browser.close();
  return true;
}

// ---- Command line ------------------------------------------------------------
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');

// One layout as a picture: the plan, what each piece is for, and its scores.
function sheet(layout, cols, pieces, s, size = 760) {
  const rowH = 23;
  const W = size;
  const legendTop = size + 64;
  const scoreTop = legendTop + pieces.length * rowH + 44;
  const H = scoreTop + ROWS.length * rowH + 24;
  const parts = [
    `<rect width="${W}" height="${H}" fill="#16231c"/>`,
    drawPlan(cols, { title: layout.name, size, zones: layout.zones || [] }),
    `<text x="24" y="${size + 30}" font-size="17" font-weight="700" fill="#f3ecd6">What each piece is for</text>`,
  ];
  pieces.forEach((c, i) => {
    const y = legendTop + i * rowH;
    parts.push(`<circle cx="34" cy="${y - 5}" r="10" fill="#f3ecd6"/><text x="34" y="${y - 1}" text-anchor="middle" font-size="12" font-weight="700" fill="#20160e">${i + 1}</text>`);
    let job = c.job.split('. ')[0].replace(/\.$/, '');
    if (job.length > 78) job = job.slice(0, 76) + '…';
    parts.push(`<text x="54" y="${y}" font-size="13.5" fill="#e6dfc8"><tspan font-weight="700">${esc(c.id)}</tspan>  ${esc(job)}</text>`);
  });
  parts.push(`<text x="24" y="${scoreTop - 26}" font-size="17" font-weight="700" fill="#f3ecd6">How often a play is on offer</text>`);
  ROWS.forEach(([key, label, fmt], i) => {
    const y = scoreTop + i * rowH;
    parts.push(`<text x="24" y="${y}" font-size="13.5" fill="#e6dfc8">${esc(label)}</text>`);
    parts.push(`<text x="${W - 30}" y="${y}" font-size="13.5" font-weight="700" fill="#f3ecd6" text-anchor="end">${fmt(s[key])}</text>`);
  });
  return { w: W, h: H, body: parts.join('\n') };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = process.argv[2] || 'tools/out';
  fs.mkdirSync(out, { recursive: true });
  const names = Object.keys(LAYOUTS);
  const named = {};
  for (const n of names) named[n] = coverColliders(LAYOUTS[n].cover);
  const { text, scores } = table(named);
  console.log(text);
  let bad = false;
  for (const n of names) {
    const broken = rules(named[n]);
    console.log(broken.length ? `\n${n}: rules broken:\n  ` + broken.join('\n  ') : `\n${n}: all rules kept.`);
    if (broken.length) bad = true;
  }
  if (bad) process.exitCode = 1;
  for (const [k, n] of names.entries()) {
    const pieces = coverPieces(LAYOUTS[n].cover);
    console.log(`\n${LAYOUTS[n].name} (stage u right, v up; collider radius):`);
    pieces.forEach((c, i) => console.log(`${String(i + 1).padStart(2)}  ${c.id.padEnd(14)} ${c.kind.padEnd(6)} u ${c.u.toFixed(1).padStart(6)} v ${c.v.toFixed(1).padStart(6)}   r ${c.r.toFixed(2)}  ${c.job}`));
    const sh = sheet(LAYOUTS[n], named[n], pieces, scores[k]);
    const svgPath = `${out}/layout-${n}.svg`;
    fs.writeFileSync(svgPath, svgDoc(sh.w, sh.h, sh.body));
    await toPng(fs.realpathSync(svgPath), `${out}/layout-${n}.png`, sh.w, sh.h);
  }
  const ok = fs.existsSync(`${out}/layout-${names[0]}.png`);
  console.log(`\nWrote ${out}/layout-<name>.svg${ok ? ' and .png' : ' (no Playwright here, so no PNG)'} for: ${names.join(', ')}`);
}

export { stage };
