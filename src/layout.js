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
//     camera and the fight, and nothing sits under the front tree line (v below -8).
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
export const stage = (u, v) => ({ x: (u - v) * Math.SQRT1_2, z: (-u - v) * Math.SQRT1_2 });

// Three candidate layouts (Noah picks one, 12/7). `?layout=ring` or `?layout=giant`
// shows another one in game; the default is `grove`.
export const LAYOUTS = {
  // Zones with different characters: boulders and a log on the left, the tall
  // grove at the back right, an open meadow in front.
  grove: {
    name: 'Grove and rocks',
    about: 'Four different corners: rocks on the left, tall trees back right, open meadow in front. Two fallen logs act as mirrors.',
    cover: [
      // ---- Inner posts: one roll from the stage, low so they never hide the fight ----
      { id: 'old stump', kind: 'stump', u: -4.4, v: -3.6, size: 0.8, job: 'Boar post for the stage, front left.' },
      { id: 'near stump', kind: 'stump', u: 5.9, v: -2.4, size: 0.65, job: 'Boar post for the stage, front right.' },
      { id: 'bank stone', kind: 'rock', u: -2.2, v: 6.2, size: 1.3, rot: 0.4, job: 'The big boulder behind the stage: the widest round bank and slam surface.' },
      // ---- The rocks, left: boulders that break thorn lines, gaps between them, and a log ----
      { id: 'west boulder', kind: 'rock', u: -10.0, v: -2.8, size: 1.1, rot: 5.1, job: 'Bank and slam surface below the open lane. Blocks thorns.' },
      { id: 'gap rock', kind: 'rock', u: -7.2, v: -6.2, size: 0.75, rot: 2.2, job: 'Makes two gaps, with the west boulder and with the old stump. Run through one and the pack follows in a line.' },
      { id: 'west log', kind: 'log', u: -8.6, v: 4.6, size: 4.2, rot: 60, job: 'A fallen log facing the stage: its flat side is a mirror. Shoot past a creature into the log and the arrow comes back into its back.' },
      // ---- The grove, back right: tall cover whose shadows fall away from the stage ----
      { id: 'far pine', kind: 'tree', species: 'pine', u: -1.2, v: 12.2, size: 1.3, rot: 4.0, job: 'Tall cover at the back edge, behind the bank stone.' },
      { id: 'north oak', kind: 'tree', species: 'oak', u: 5.2, v: 10.6, size: 1.4, rot: 0.6, job: 'Tall cover for the back right approach.' },
      { id: 'east oak', kind: 'tree', species: 'oak', u: 11.0, v: 7.0, size: 1.3, rot: 2.1, job: 'Tall cover on the right. Forms a gap with the east boulder.' },
      { id: 'east boulder', kind: 'rock', u: 8.9, v: 3.4, size: 1.15, rot: 2.6, job: 'Bank surface above the open lane on the right.' },
      // ---- The meadow, front: open ground and long shots ---------------------------
      { id: 'east log', kind: 'log', u: 6.6, v: -6.4, size: 4.2, rot: 46, job: 'The second mirror, in the meadow. A boar that rams it is stunned, and a pack has to split around it.' },
    ],
    zones: [
      { name: 'the stage', u: 0, v: 0 },
      { name: 'the rocks', u: -11.4, v: 8.0 },
      { name: 'the grove', u: 10.6, v: 10.6 },
      { name: 'the meadow', u: 0.4, v: -10.4 },
      { name: 'open lane', u: -12.6, v: 1.0 },
      { name: 'open lane', u: 12.8, v: -1.0 },
    ],
  },

  // A formal trial ground: six pieces in a ring around the stage, with an avenue
  // through it. The same play is on offer in every direction.
  ring: {
    name: 'Stone ring',
    about: 'A ring of three boulders and three stumps around the stage, with an open avenue through it. Even, readable, the same in every direction.',
    cover: [
      { id: 'crown stone', kind: 'rock', u: 0, v: 7.8, size: 1.3, rot: 0.4, job: 'The tallest stone, at the head of the ring. Bank and slam surface, blocks thorns.' },
      { id: 'left stone', kind: 'rock', u: -6.1, v: 5.0, size: 1.1, rot: 5.1, job: 'Ring stone, back left. Bank surface, blocks thorns.' },
      { id: 'right stone', kind: 'rock', u: 6.1, v: 5.0, size: 1.1, rot: 2.6, job: 'Ring stone, back right. Bank surface, blocks thorns.' },
      { id: 'left stump', kind: 'stump', u: -6.0, v: -4.9, size: 0.8, job: 'Ring post, front left. Low boar post.' },
      { id: 'right stump', kind: 'stump', u: 6.0, v: -4.9, size: 0.8, job: 'Ring post, front right. Low boar post.' },
      { id: 'foot stump', kind: 'stump', u: 0, v: -7.4, size: 0.7, job: 'Ring post at the foot of the ring. Low, so the front stays clear.' },
      { id: 'far oak', kind: 'tree', species: 'oak', u: 3.4, v: 12.4, size: 1.4, rot: 0.6, job: 'Tall cover outside the ring, behind the crown stone.' },
      { id: 'east pine', kind: 'tree', species: 'pine', u: 10.6, v: 7.6, size: 1.3, rot: 2.1, job: 'Tall cover outside the ring, on the right.' },
    ],
    zones: [
      { name: 'the stage', u: 0, v: 0 },
      { name: 'the avenue', u: -11.8, v: 0.8 },
      { name: 'the avenue', u: 11.8, v: -0.8 },
      { name: 'the ring', u: -9.6, v: 7.6 },
    ],
  },

  // One landmark: a huge fallen trunk across the back left. It is a wall for
  // walkers and thorns and a 9 m mirror for arrows; the fight flows around its ends.
  giant: {
    name: 'Fallen giant',
    about: 'One huge fallen trunk walls off the back left: a 9 m mirror for arrows that creatures must walk around. Few other pieces, wide open on the right and in front.',
    cover: [
      { id: 'the giant', kind: 'log', u: -3.4, v: 5.6, size: 9, rot: 40, thick: 0.7, job: 'The fallen giant. Creatures and thorns cannot cross it, so they come around its two ends. Its flat side is the longest mirror in the glade.' },
      { id: "giant's stump", kind: 'stump', u: 3.2, v: 11.0, size: 0.9, job: 'Where the giant broke off. Makes a gap with the trunk\'s upper end.' },
      { id: 'old stump', kind: 'stump', u: -4.4, v: -3.6, size: 0.8, job: 'Boar post for the stage, front left.' },
      { id: 'near stump', kind: 'stump', u: 5.9, v: -2.4, size: 0.65, job: 'Boar post for the stage, front right.' },
      { id: 'west boulder', kind: 'rock', u: -10.0, v: -3.0, size: 1.1, rot: 5.1, job: 'Bank and slam surface by the trunk\'s lower end. Blocks thorns.' },
      { id: 'east boulder', kind: 'rock', u: 8.9, v: 3.6, size: 1.2, rot: 2.6, job: 'The one tall stone on the open side. Bank surface, blocks thorns.' },
      { id: 'east oak', kind: 'tree', species: 'oak', u: 10.8, v: 7.4, size: 1.35, rot: 2.1, job: 'Tall cover on the right. Forms a gap with the east boulder.' },
      { id: 'meadow rock', kind: 'rock', u: 2.4, v: -7.2, size: 0.8, rot: 1.2, job: 'The only cover in the open meadow.' },
    ],
    zones: [
      { name: 'the stage', u: 0, v: 0 },
      { name: 'behind the giant', u: -8.4, v: 9.4 },
      { name: 'the meadow', u: 8.4, v: -9.0 },
      { name: 'open lane', u: -12.6, v: 1.0 },
      { name: 'open lane', u: 12.8, v: -1.0 },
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
