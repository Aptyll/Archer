// The glade's cover, placed by hand. Every piece has a job in the fight, written
// next to it. Edit this table to change the arena; nothing here is random.
//
// Positions are in stage coordinates, the way the arena looks on screen:
//   u = metres to the right, v = metres up the screen (away from the camera).
// The camera's yaw is fixed at 45 degrees, so stage() turns them into world x, z.
//
// The rules the layout follows (`node tools/layout.mjs` checks them and scores the plays):
//   - The stage: nothing stands within 5 m of the center. The fight starts there.
//   - The stage stays in the sun. Trees are 12 to 16 m tall and the sun is low and
//     from the left, so a tree's crown throws its shadow 9 to 20 m to the right and
//     down the screen. Trees stand at the back and on the right, where that shadow
//     falls off the stage. On the left, boulders do the work of tall cover.
//   - Low pieces in front, tall pieces at the back: nothing tall stands between the
//     camera and the fight, and nothing sits under the front tree line (the front
//     7.6 m of the glade, where the forest's crowns hide the ground).
//   - The glade is larger than one screen and the archer sees 10 m, so each side
//     has its own character: you can tell where you are by what stands around you.
//   - Inner posts sit one roll from the stage: cover to put between you and a boar.
//   - Large round boulders stand on the approach lanes. A large radius makes a
//     bank shot predictable, and a creature walking past one can be slammed into it.
//   - Two fallen logs lie with a flat side toward the stage: mirrors for bank shots
//     into a creature's back. They are low, so thorns and sight pass over them.
//   - The left to right lane through the center stays open for long shots: no piece
//     comes within 1.5 m of its middle line.
//
// Kinds and their size value:
//   tree   size = model scale. Collider 0.42 * size + 0.1. Tall: blocks thorns and sight.
//   stump  size = top radius. Collider 1.15 * size. Low: thorns fly over it.
//   rock   size = half height. Collider 1.15 * size. Blocks thorns from size 0.7 up.
//   log    size = length, rot = heading on screen in degrees, thick = radius (0.45).
//          Low: thorns fly over a normal log. Its long sides are flat: the mirror
//          for bank shots. A thick one (the fallen giant) blocks thorns too.
// The arena's size. Everything else scales from these (the forest ring, the ground,
// the minimap, spawns, the fog of war's mask), so a different size is one number.
// 25.5 m since 12/7: Noah asked for an arena half again as large as the first 17 m glade.
export const GLADE_R = 25.5; // where the forest begins
export const PLAY_R = GLADE_R - 1.4; // how far the archer and the creatures can walk
export const CENTER_R = 2.4; // the worn spot the archer starts on

export const stage = (u, v) => ({ x: (u - v) * Math.SQRT1_2, z: (-u - v) * Math.SQRT1_2 });

// Three candidate layouts (Noah picks one, 12/7). `?layout=ring` or `?layout=giant`
// shows another one in game; the default is `grove`.
export const LAYOUTS = {
  // Districts with different characters: boulders and a log on the left, a tall
  // grove at the back right, an open meadow in front.
  grove: {
    name: 'Grove and rocks',
    about: 'Four different corners: a boulder field on the left, a grove of tall trees back right, an open meadow in front. Two fallen logs act as mirrors.',
    cover: [
      // ---- Inner posts: one roll from the stage, low so they never hide the fight ----
      { id: 'old stump', kind: 'stump', u: -5.4, v: -4.4, size: 0.8, job: 'Boar post for the stage, front left.' },
      { id: 'near stump', kind: 'stump', u: 6.8, v: -3.0, size: 0.7, job: 'Boar post for the stage, front right.' },
      { id: 'bank stone', kind: 'rock', u: -2.6, v: 7.6, size: 1.4, rot: 0.4, job: 'The big boulder behind the stage: the widest round bank and slam surface.' },
      // ---- The rocks, left: boulders that break thorn lines, gaps between them, and a log ----
      { id: 'west boulder', kind: 'rock', u: -13.2, v: -3.6, size: 1.25, rot: 5.1, job: 'Bank and slam surface below the open lane. Blocks thorns.' },
      { id: 'gap rock', kind: 'rock', u: -9.6, v: -8.2, size: 0.8, rot: 2.2, job: 'Makes two gaps, with the west boulder and with the old stump. Run through one and the pack follows in a line.' },
      { id: 'west log', kind: 'log', u: -11.0, v: 6.2, size: 5, rot: 60, job: 'A fallen log facing the stage: its flat side is a mirror. Shoot past a creature into the log and the arrow comes back into its back.' },
      { id: 'sentinel', kind: 'rock', u: -16.4, v: 11.2, size: 1.5, rot: 1.3, job: 'The tallest stone of the boulder field, far left. A landmark in the fog and a wall to fight around.' },
      { id: 'low rock', kind: 'rock', u: -19.0, v: 3.4, size: 0.85, rot: 3.3, job: 'Outer rock by the west lane. Makes a gap with the sentinel.' },
      // ---- The grove, back right: tall cover whose shadows fall away from the stage ----
      { id: 'far pine', kind: 'tree', species: 'pine', u: -2.0, v: 17.0, size: 1.3, rot: 4.0, job: 'Tall cover at the back edge, behind the bank stone.' },
      { id: 'north oak', kind: 'tree', species: 'oak', u: 6.6, v: 14.6, size: 1.4, rot: 0.6, job: 'The grove: tall cover for the back right approach.' },
      { id: 'grove birch', kind: 'tree', species: 'birch', u: 12.4, v: 17.2, size: 1.25, rot: 3.1, job: 'The grove: trunks to weave between, so a pack strings out behind you.' },
      { id: 'east oak', kind: 'tree', species: 'oak', u: 15.4, v: 10.0, size: 1.3, rot: 2.1, job: 'The grove: tall cover on the right. Forms a gap with the east boulder.' },
      { id: 'east boulder', kind: 'rock', u: 11.6, v: 4.6, size: 1.2, rot: 2.6, job: 'Bank surface above the open lane on the right.' },
      // ---- The meadow, front: open ground and long shots ---------------------------
      { id: 'east log', kind: 'log', u: 9.0, v: -9.0, size: 5, rot: 46, job: 'The second mirror, in the meadow. A boar that rams it is stunned, and a pack has to split around it.' },
      { id: 'meadow stump', kind: 'stump', u: -1.6, v: -13.4, size: 0.75, job: 'The one post in the front meadow. Low, so the view stays clear.' },
      { id: 'meadow rock', kind: 'rock', u: 17.6, v: -6.2, size: 0.9, rot: 0.9, job: 'Outer rock on the right of the meadow. Blocks thorns.' },
    ],
    zones: [
      { name: 'the stage', u: 0, v: 0 },
      { name: 'the rocks', u: -13.6, v: 15.6 },
      { name: 'the grove', u: 11.0, v: 12.6 },
      { name: 'the meadow', u: 4.4, v: -15.6 },
      { name: 'open lane', u: -19.6, v: 0.6 },
      { name: 'open lane', u: 19.6, v: -0.6 },
    ],
  },

  // A formal trial ground: two rings of stones and stumps around the stage, with
  // an avenue through them. The same play is on offer in every direction.
  ring: {
    name: 'Stone ring',
    about: 'Two rings of standing stones and stumps around the stage, with an open avenue through them. Even, readable, the same in every direction.',
    cover: [
      // ---- Inner ring, 10 m out: stones at the back, low stumps in front ----
      { id: 'crown stone', kind: 'rock', u: 0, v: 10.0, size: 1.5, rot: 0.4, job: 'The tallest stone, at the head of the inner ring. Bank and slam surface, blocks thorns.' },
      { id: 'left stone', kind: 'rock', u: -8.0, v: 6.2, size: 1.2, rot: 5.1, job: 'Inner ring, back left. Bank surface, blocks thorns.' },
      { id: 'right stone', kind: 'rock', u: 8.0, v: 6.2, size: 1.2, rot: 2.6, job: 'Inner ring, back right. Bank surface, blocks thorns.' },
      { id: 'left stump', kind: 'stump', u: -8.0, v: -6.2, size: 0.8, job: 'Inner ring, front left. Low boar post.' },
      { id: 'right stump', kind: 'stump', u: 8.0, v: -6.2, size: 0.8, job: 'Inner ring, front right. Low boar post.' },
      { id: 'foot stump', kind: 'stump', u: 0, v: -9.6, size: 0.7, job: 'Inner ring, at the foot. Low, so the front stays clear.' },
      // ---- Outer ring, 18 m out, set in the gaps of the inner ring ----
      { id: 'west gate', kind: 'rock', u: -16.4, v: 7.2, size: 1.3, rot: 1.9, job: 'Outer ring, beside the avenue on the left. Blocks thorns, bank surface.' },
      { id: 'east gate', kind: 'rock', u: 16.4, v: 7.2, size: 1.3, rot: 4.4, job: 'Outer ring, beside the avenue on the right. Blocks thorns, bank surface.' },
      { id: 'far pine', kind: 'tree', species: 'pine', u: -7.4, v: 16.6, size: 1.3, rot: 4.0, job: 'Outer ring, back left. Tall cover.' },
      { id: 'far oak', kind: 'tree', species: 'oak', u: 7.4, v: 16.6, size: 1.4, rot: 0.6, job: 'Outer ring, back right. Tall cover.' },
      { id: 'west post', kind: 'stump', u: -14.6, v: -10.4, size: 0.85, job: 'Outer ring, front left. Low boar post for the outer ground.' },
      { id: 'east post', kind: 'stump', u: 14.6, v: -10.4, size: 0.85, job: 'Outer ring, front right. Low boar post for the outer ground.' },
    ],
    zones: [
      { name: 'the stage', u: 0, v: 0 },
      { name: 'the avenue', u: -19.2, v: 0.6 },
      { name: 'the avenue', u: 19.2, v: -0.6 },
      { name: 'inner ring', u: -4.6, v: 12.6 },
      { name: 'outer ring', u: -16.6, v: 12.4 },
    ],
  },

  // One landmark: a huge tree that fell across the back left and broke in two.
  // It is a wall for walkers and thorns and a long mirror for arrows; the fight
  // flows around its ends and through the break.
  giant: {
    name: 'Fallen giant',
    about: 'One huge fallen tree, broken in two, walls off the back left: a 13 m mirror for arrows that creatures must walk around. Few other pieces, wide open on the right and in front.',
    cover: [
      { id: 'the giant', kind: 'log', u: -4.6, v: 8.6, size: 13, rot: 40, thick: 0.75, job: 'The fallen giant. Creatures and thorns cannot cross it, so they come around its ends. Its flat side is the longest mirror in the glade.' },
      { id: "giant's top", kind: 'log', u: -15.6, v: 3.4, size: 4.6, rot: 12, thick: 0.55, job: 'The top of the giant, broken off where it hit the ground. The break is a gate: run through it and the pack follows in a line.' },
      { id: "giant's stump", kind: 'stump', u: 3.6, v: 16.4, size: 1.0, job: 'Where the giant broke off. Makes a gap with the trunk\'s upper end.' },
      { id: 'old stump', kind: 'stump', u: -5.4, v: -4.4, size: 0.8, job: 'Boar post for the stage, front left.' },
      { id: 'near stump', kind: 'stump', u: 6.8, v: -3.0, size: 0.7, job: 'Boar post for the stage, front right.' },
      { id: 'hidden stone', kind: 'rock', u: -13.0, v: 14.6, size: 1.2, rot: 5.1, job: 'The one stone behind the giant: cover for the far side of the wall.' },
      { id: 'west boulder', kind: 'rock', u: -13.6, v: -5.6, size: 1.25, rot: 5.1, job: 'Bank and slam surface below the giant\'s top. Blocks thorns.' },
      { id: 'east boulder', kind: 'rock', u: 12.0, v: 5.0, size: 1.4, rot: 2.6, job: 'The tall stone on the open side. Bank surface, blocks thorns.' },
      { id: 'east oak', kind: 'tree', species: 'oak', u: 16.0, v: 11.0, size: 1.35, rot: 2.1, job: 'Tall cover on the right. Forms a gap with the east boulder.' },
      { id: 'meadow rock', kind: 'rock', u: 3.0, v: -11.0, size: 0.9, rot: 1.2, job: 'Cover in the open front meadow.' },
      { id: 'meadow stump', kind: 'stump', u: 15.4, v: -8.0, size: 0.75, job: 'Low post on the right of the meadow.' },
    ],
    zones: [
      { name: 'the stage', u: 0, v: 0 },
      { name: 'behind the giant', u: -9.6, v: 18.4 },
      { name: 'the break', u: -11.6, v: 6.4 },
      { name: 'the meadow', u: 9.4, v: -14.4 },
      { name: 'open lane', u: -19.6, v: -0.9 },
      { name: 'open lane', u: 19.6, v: -0.6 },
    ],
  },
};

// The layout the game ships.
export const COVER = LAYOUTS.grove.cover;
export const ZONES = LAYOUTS.grove.zones;

// The low sun, as the layout sees it: where a tree's crown shadow lands. Keep in
// step with ATMO.sunAzimuth and ATMO.sunElevation in src/atmosphere.js.
export const SUN = { azimuth: 34, elevation: 35 };
// A cover tree of scale s is about 10.5 * s tall, and its crown is the top 55%.
export const TREE_SHAPE = { height: 10.5, crownFrom: 0.45, crownR: 2.3 };

// A fallen log is a row of overlapping circles along its axis, so everything that
// already understands round cover (movement, charges, the minimap) understands a
// log. Each circle also carries the log's side normal (nx, nz): arrows bounce off
// the long sides as off a flat wall, which makes a bank shot a clean mirror.
export const LOG = { r: 0.45, step: 0.3 }; // a log is as tall as it is thick: 0.9 m, so thorns (above 0.9) fly over it
function logCircles(p) {
  const c = stage(p.u, p.v);
  // rot is the log's heading on screen in degrees: 0 lies left to right.
  const a = ((p.rot || 0) * Math.PI) / 180;
  const e = stage(Math.cos(a), Math.sin(a)); // unit axis in world x, z
  const r = p.thick || LOG.r;
  const half = p.size / 2 - r;
  const n = Math.max(1, Math.round((half * 2) / LOG.step));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = -half + (i / n) * half * 2;
    out.push({ x: c.x + e.x * t, z: c.z + e.z * t, r, h: r * 2, kind: 'log', id: p.id, sight: false, nx: -e.z, nz: e.x, ax: e.x, az: e.z, t, half, cap: i === 0 ? -1 : i === n ? 1 : 0 });
  }
  return out;
}

// Collider and prop data for one piece. `sight` marks what blocks the archer's view.
// `circles` are its colliders: one for a round piece, a row for a log.
export function coverPiece(p) {
  const { x, z } = stage(p.u, p.v);
  let c;
  if (p.kind === 'log') return { ...p, x, z, r: p.size / 2, h: (p.thick || LOG.r) * 2, sight: false, circles: logCircles(p) };
  if (p.kind === 'tree') c = { ...p, x, z, r: 0.42 * p.size + 0.1, h: 5, sight: true };
  // The elder tree (src/worlds.js): size is its trunk's radius at walking height.
  else if (p.kind === 'elder') c = { ...p, x, z, r: p.size, h: 30, sight: true };
  else if (p.kind === 'stump') c = { ...p, x, z, r: p.size * 1.15, h: p.size * 1.2, sight: false };
  else c = { ...p, x, z, r: p.size * 1.15, h: p.size * 1.3, sight: p.size >= 1.2 };
  c.circles = [{ x, z, r: c.r, h: c.h, kind: c.kind, id: c.id, sight: c.sight, size: p.size }];
  return c;
}

export const coverPieces = (table = COVER) => table.map(coverPiece);
// Every collider of the layout, logs unrolled into their circles.
export const coverColliders = (table = COVER) => coverPieces(table).flatMap((p) => p.circles);

// The surface normal an arrow bounces off where it touches cover at (hx, hz).
// Round cover: straight out from its center. A log's long side: the log's flat
// side normal, facing the arrow, so the bounce is a mirror. The round ends of a
// log bounce like round cover.
export function bounceNormal(c, hx, hz) {
  let nx = hx - c.x;
  let nz = hz - c.z;
  const l = Math.hypot(nx, nz) || 1;
  nx /= l;
  nz /= l;
  if (c.nx !== undefined) {
    const outward = (nx * c.ax + nz * c.az) * c.cap; // > 0 on the outer half of an end circle
    if (!(c.cap && outward > 0.5)) {
      const side = nx * c.nx + nz * c.nz >= 0 ? 1 : -1;
      nx = c.nx * side;
      nz = c.nz * side;
    }
  }
  return [nx, nz];
}

// A walker pressed against a log (circle c of it) that stands between it and its
// target: which way along the log is the shorter way around? Returns a unit
// [dx, dz] along the log, or null when the log is not in the way.
export function logDetour(c, pos, target) {
  if (c.nx === undefined) return null;
  // The log's middle, and both sides of its long axis.
  const mx = c.x - c.ax * c.t;
  const mz = c.z - c.az * c.t;
  const sp = (pos.x - mx) * c.nx + (pos.z - mz) * c.nz;
  const st = (target.x - mx) * c.nx + (target.z - mz) * c.nz;
  if (sp * st >= 0) return null; // same side: the log is beside the path, not across it
  // Where the straight path crosses the log's axis, measured along the log.
  const k = sp / (sp - st);
  const cross = (pos.x + (target.x - pos.x) * k - mx) * c.ax + (pos.z + (target.z - pos.z) * k - mz) * c.az;
  const reach = c.half + c.r + 0.5;
  if (Math.abs(cross) > reach) return null;
  // Path length around each end.
  const around = (sign) => {
    const ex = mx + c.ax * reach * sign;
    const ez = mz + c.az * reach * sign;
    return Math.hypot(ex - pos.x, ez - pos.z) + Math.hypot(target.x - ex, target.z - ez);
  };
  const sign = around(1) <= around(-1) ? 1 : -1;
  return [c.ax * sign, c.az * sign];
}
