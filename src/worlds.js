// Worlds: the run never ends. Every ten levels the party flies on to another part
// of the forest (Noah, 7 December), and each world has its own objective.
//
//   levels  1 to 10   The Glade        slay: clear each wave of creatures
//   levels 11 to 20   The Elder Tree   chop: cut through the great trunk while creatures come
//   levels 21 to 30   The Glade again, one world deeper, and so on without end
//
// A level is what the game used to call a wave: `state.wave` keeps counting past ten.
// To add a world, add an entry to WORLDS. Data only: tools can import this file
// without a browser.

export const WORLD_LEN = 10; // levels in a world

// The objective of a world decides what ends a level:
//   slay  every creature of the wave is dead (the trial as it always was)
//   chop  the level's cut of the elder tree is finished; creatures left alive stay
//
// A chop world's level: `pack` arrives when the level starts (tough creatures first,
// like any wave), and a slime pack of `adds` arrives every `every` seconds for as long
// as the cut takes. The longer the axe rests, the fuller the grove gets.
const ELDER_LEVELS = [
  { pack: { beetle: 1, small: 3 }, adds: 3, every: 13, line: 'The first cut' },
  { pack: { boar: 1, purple: 2, small: 2 }, adds: 3, every: 12, line: 'The grove stirs' },
  { pack: { spitter: 1, beetle: 1, purple: 3 }, adds: 3, every: 12, line: 'Thorns among the roots' },
  { pack: { razortusk: 1, small: 3 }, adds: 3, every: 13, line: 'Razortusk guards the roots', guardian: true },
  { pack: { golem: 1, boar: 1, purple: 3 }, adds: 4, every: 12, line: 'Sap runs' },
  { pack: { widow: 1, purple: 3 }, adds: 3, every: 13, line: 'The Briar Widow descends', guardian: true },
  { pack: { boar: 2, spitter: 1, purple: 3 }, adds: 4, every: 11, line: 'The trunk groans' },
  { pack: { gloop: 1, beetle: 1, small: 3 }, adds: 3, every: 13, line: 'Mother Gloop wakes', guardian: true },
  { pack: { golem: 1, beetle: 1, spitter: 1, purple: 3 }, adds: 4, every: 11, line: 'Heartwood' },
  { pack: { ironbark: 1, boar: 1, purple: 4 }, adds: 4, every: 12, line: 'Ironbark defends the elder', guardian: true },
];

export const WORLDS = [
  {
    id: 'glade',
    name: 'The Glade',
    objective: 'slay',
    goal: 'Clear every wave',
    cleared: 'The forest lets you pass',
    // waves: the trial's own table (WAVES in src/trial.js)
  },
  {
    id: 'elder',
    name: 'The Elder Tree',
    objective: 'chop',
    goal: 'Fell the elder tree',
    how: 'Stand at the trunk to chop. Drawing the bow rests the axe.',
    cleared: 'The elder tree falls',
    waves: ELDER_LEVELS,
    seed: 2024, // its own forest ring and ground
    centerR: 4.6, // worn ground around the trunk, where the chopping happens
    // Where the party stands when it arrives (stage coordinates: u right, v up the screen).
    start: { u: 0, v: -8.5 },
    // Stumps of trees felled before this one, boulders, and the elder tree in the middle.
    cover: [
      { id: 'elder tree', kind: 'elder', u: 0, v: 0, size: 2.3, job: 'The objective. A wall in the middle of every fight: boars ram it, sight stops at it.' },
      { id: 'front stump', kind: 'stump', u: -6.4, v: -5.6, size: 0.85, job: 'Boar post beside the front chopping ground.' },
      { id: 'right stump', kind: 'stump', u: 7.2, v: -3.4, size: 0.75, job: 'Boar post, front right.' },
      { id: 'back stump', kind: 'stump', u: -8.6, v: 6.6, size: 0.8, job: 'Low cover behind the tree on the left.' },
      { id: 'far stump', kind: 'stump', u: 6.2, v: 9.4, size: 0.9, job: 'Low cover behind the tree on the right.' },
      { id: 'meadow stump', kind: 'stump', u: 1.4, v: -15.2, size: 0.7, job: 'The one post in the front meadow.' },
      { id: 'east stump', kind: 'stump', u: 14.6, v: 2.6, size: 0.8, job: 'Post on the right lane.' },
      { id: 'felled log', kind: 'log', u: -12.2, v: -8.6, size: 5.4, rot: 28, job: 'A trunk felled earlier: a mirror for bank shots toward the tree.' },
      { id: 'split log', kind: 'log', u: 12.4, v: -11.0, size: 4.6, rot: -34, job: 'Second mirror, front right. A pack splits around it.' },
      { id: 'west boulder', kind: 'rock', u: -15.4, v: 3.2, size: 1.3, rot: 2.1, job: 'Tall stone on the left lane: breaks thorn lines.' },
      { id: 'north boulder', kind: 'rock', u: -3.6, v: 13.8, size: 1.2, rot: 4.4, job: 'Bank and slam surface behind the tree.' },
      { id: 'east boulder', kind: 'rock', u: 17.2, v: -3.8, size: 0.95, rot: 0.7, job: 'Outer rock on the right.' },
      { id: 'low rock', kind: 'rock', u: -18.6, v: -6.4, size: 0.8, rot: 3.0, job: 'Outer rock on the left of the meadow.' },
      { id: 'back pine', kind: 'tree', species: 'pine', u: -11.6, v: 16.4, size: 1.3, rot: 1.2, job: 'Tall cover at the back left.' },
      { id: 'back oak', kind: 'tree', species: 'oak', u: 12.8, v: 15.6, size: 1.35, rot: 2.6, job: 'Tall cover at the back right.' },
    ],
  },
];

// Which world a level belongs to, how deep the run is, and the level's place in its world.
export const worldIndex = (level) => Math.floor((Math.max(1, level) - 1) / WORLD_LEN); // 0 for levels 1 to 10
export const worldOf = (level) => WORLDS[worldIndex(level) % WORLDS.length];
export const stageOf = (level) => ((Math.max(1, level) - 1) % WORLD_LEN) + 1; // 1 to 10
export const firstLevel = (index) => index * WORLD_LEN + 1;
export const isLastOfWorld = (level) => stageOf(level) === WORLD_LEN;

// How much harder each world is than the one before (tuning panel: Worlds). Applied on
// top of the tier's rules, once per world of depth.
export const DEPTH = {
  hurt: 0.15, // creature damage, added per world
  tough: 0.2, // health of creatures that are not slimes, added per world
  count: 0.1, // more slimes, added per world
};
export function deepen(mods, index) {
  if (index <= 0) return mods;
  return {
    ...mods,
    hurt: mods.hurt * (1 + DEPTH.hurt * index),
    tough: mods.tough * (1 + DEPTH.tough * index),
    countMul: mods.countMul * (1 + DEPTH.count * index),
  };
}
