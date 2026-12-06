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
//   - The left to right lane through the center stays open for long shots: no piece
//     comes within 1.5 m of its middle line.
//
// Kinds and their size value:
//   tree   size = model scale. Collider 0.42 * size + 0.1. Tall: blocks thorns and sight.
//   stump  size = top radius. Collider 1.15 * size. Low: thorns fly over it.
//   rock   size = half height. Collider 1.15 * size. Blocks thorns from size 0.7 up.
export const stage = (u, v) => ({ x: (u - v) * Math.SQRT1_2, z: (-u - v) * Math.SQRT1_2 });

export const COVER = [
  // ---- Inner posts: one roll from the stage, low so they never hide the fight ----
  { id: 'old stump', kind: 'stump', u: -4.4, v: -3.6, size: 0.8, job: 'Boar post for the stage, front left.' },
  { id: 'near stump', kind: 'stump', u: 5.9, v: -2.4, size: 0.65, job: 'Boar post for the stage, front right.' },
  { id: 'bank stone', kind: 'rock', u: -2.2, v: 6.2, size: 1.3, rot: 0.4, job: 'The big boulder behind the stage: the widest bank and slam surface. Lure a shelled creature past it, then bounce an arrow into its back.' },
  // ---- The rocks, left: boulders that break thorn lines, with gaps between them ----
  { id: 'west boulder', kind: 'rock', u: -10.0, v: -2.8, size: 1.1, rot: 5.1, job: 'Bank and slam surface below the open lane. Blocks thorns.' },
  { id: 'gap rock', kind: 'rock', u: -7.2, v: -6.2, size: 0.75, rot: 2.2, job: 'Makes two gaps, with the west boulder and with the old stump. Run through one and the pack follows in a line.' },
  { id: 'north rock', kind: 'rock', u: -8.6, v: 4.8, size: 0.95, rot: 1.2, job: 'Bank surface above the open lane. Blocks thorns.' },
  // ---- The grove, back right: tall cover whose shadows fall away from the stage ----
  { id: 'far pine', kind: 'tree', species: 'pine', u: -1.2, v: 12.2, size: 1.3, rot: 4.0, job: 'Tall cover at the back edge, behind the bank stone.' },
  { id: 'north oak', kind: 'tree', species: 'oak', u: 5.2, v: 10.6, size: 1.4, rot: 0.6, job: 'Tall cover for the back right approach.' },
  { id: 'east oak', kind: 'tree', species: 'oak', u: 11.0, v: 7.0, size: 1.3, rot: 2.1, job: 'Tall cover on the right. Forms a gap with the east boulder.' },
  { id: 'east boulder', kind: 'rock', u: 8.9, v: 3.4, size: 1.15, rot: 2.6, job: 'Bank surface above the open lane on the right.' },
  // ---- The meadow, front: open ground and long shots ---------------------------
  { id: 'meadow stump', kind: 'stump', u: 6.4, v: -7.0, size: 0.6, job: 'The only post in the open meadow. Everything else there is a clear shot.' },
];

// Names for the parts of the glade, used by the plan drawing and in talk about the map.
export const ZONES = [
  { name: 'the stage', u: 0, v: 0 },
  { name: 'the rocks', u: -11.2, v: 7.4 },
  { name: 'the grove', u: 10.6, v: 10.2 },
  { name: 'the meadow', u: 1.2, v: -10.6 },
  { name: 'open lane', u: -12.6, v: 1.0 },
  { name: 'open lane', u: 12.8, v: -1.0 },
];

// The low sun, as the layout sees it: where a tree's crown shadow lands. Keep in
// step with ATMO.sunAzimuth and ATMO.sunElevation in src/atmosphere.js.
export const SUN = { azimuth: 34, elevation: 35 };
// A cover tree of scale s is about 10.5 * s tall, and its crown is the top 55%.
export const TREE_SHAPE = { height: 10.5, crownFrom: 0.45, crownR: 2.3 };

// Collider and prop data for one piece. `sight` marks what blocks the archer's view.
export function coverPiece(p) {
  const { x, z } = stage(p.u, p.v);
  if (p.kind === 'tree') return { ...p, x, z, r: 0.42 * p.size + 0.1, h: 5, sight: true };
  if (p.kind === 'stump') return { ...p, x, z, r: p.size * 1.15, h: p.size * 1.2, sight: false };
  return { ...p, x, z, r: p.size * 1.15, h: p.size * 1.3, sight: p.size >= 1.2 };
}

export const coverPieces = (table = COVER) => table.map(coverPiece);
