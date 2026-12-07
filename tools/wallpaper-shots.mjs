// Shot list for tools/wallpaper.mjs. Positions are in screen-plane metres of the play
// view: u to screen right, v to screen top (into the glade), as in src/layout.js.
const D = Math.PI / 180;
const W = (u, v) => [0.7071 * (u - v), -0.7071 * (u + v)];
// Look point `ahead` metres into the screen and `side` metres to screen right of p,
// for a camera turned `yaw` degrees from the play yaw.
const lookFrom = (p, ahead, side, yaw = 0) => {
  const y = (45 + yaw) * D;
  return [p[0] - Math.sin(y) * ahead + Math.cos(y) * side, 0, p[1] - Math.cos(y) * ahead - Math.sin(y) * side];
};
const ACTION = '.hud-run { display: none !important; }';
const CLEAN = '#hud, .party-ui, .party-tag, .party-down, #floaters, #reticle { display: none !important; }';

// Builds a setup function for the page: ranger, party, creatures, all as data.
function stage({ hunter, party = null, foes = [], slow = 0.15, phase = 'intermission', wave = 0, total = 0 }) {
  const src = `() => {
    const c = window.__cap;
    c.player.pos.set(${hunter[0]}, 0, ${hunter[1]});
    Object.assign(c.state, ${JSON.stringify(phase === 'fight' ? { phase, wave, toSpawn: 0, waveTotal: total, score: 1640 } : { phase, phaseT: 1e9 })});
    const party = ${JSON.stringify(party)};
    c.party.members.forEach((m, i) => {
      if (!party || !party[i]) { m.hero.g.visible = false; m.bar && m.bar.dispose && m.bar.dispose(c.scene); m.pos.set(80, 0, 80); m.out = true; return; }
      m.pos.set(party[i][0], 0, party[i][1]);
    });
    for (const [k, x, z, hp] of ${JSON.stringify(foes)}) {
      const i = c.spawn(k, x, z);
      const e = c.enemies[i];
      e.spawn = 1;
      e.type = { ...e.type, speed: e.type.speed * ${slow} };
      if (hp !== undefined) { e.hp = hp; e.bar && e.bar.set(hp / e.type.hp); }
    }
  }`;
  return new Function(`return (${src})`)();
}
const noBars = () => { window.__cap.post.overlay = null; };

const P = {
  meadow: W(4, -8),
  pondE: W(19.8, 2.1), // the right pond
  pondW: W(-9.5, 17.5), // the back left pond
};

const rel = (p, du, dv) => { const [u, v] = [(p[0] - p[1]) * 0.7071, -(p[0] + p[1]) * 0.7071]; return W(u + du, v + dv); };
const Q = 'hud=0&fog=0';
const H1 = W(3, -3);
const BACK = W(4, 13); // back of the glade, in front of the grove
const G = W(-0.5, 11); // in the sun between the far pine and the oak

export default {
  // 1. The whole glade from above the tree line, everyone in the middle.
  'glade-overview': {
    query: Q, css: CLEAN, seconds: 1.6,
    setup: stage({ hunter: W(0, 0), party: [W(-1.4, 0.9), W(1.3, -1.0)] }),
    aim: W(-6, 6), draw: true,
    cam: { pitch: 44, yaw: 0, zoom: 0.5, look: W(0, 1.5), cull: 40 },
    before: noBars,
  },

  // 2. The party at the back of the glade, the grove behind them.
  'grove-party': {
    query: Q, css: CLEAN, seconds: 0.4,
    setup: stage({ hunter: G, party: [rel(G, -1.5, 0.7), rel(G, 1.5, 0.6)] }),
    aim: rel(G, -1, -8),
    cam: { pitch: 32, yaw: 0, zoom: 1.35, look: rel(G, -0.5, 4.5), cull: 30 },
    before: noBars,
  },
  // 3. The exile alone at the tree line, drawing, close.

  'exile-title': {
    query: Q, css: CLEAN, seconds: 0.7,
    setup: stage({ hunter: H1 }),
    aim: rel(H1, -8, -3), draw: true,
    cam: { pitch: 18, yaw: -8, zoom: 2.6, look: lookFrom(H1, 4.5, -2.6, -8), cull: 3 },
    before: noBars,
  },
  // 4. Standoff with a guardian at the grove.
  'standoff-ironbark': {
    query: Q, css: CLEAN, seconds: 0.7,
    setup: stage({ hunter: rel(BACK, 2.5, -5.5), foes: [['ironbark', ...rel(BACK, -3.5, -1)]], slow: 0 }),
    aim: rel(BACK, -3.5, -1), draw: true,
    cam: { pitch: 24, yaw: 14, zoom: 2.1, look: rel(BACK, -0.2, -2.6), cull: 30 },
    before: noBars,
  },
  'exile-pond': {
    query: Q, css: CLEAN, seconds: 0.7,
    setup: stage({ hunter: rel(P.pondW, 4.5, -4) }),
    aim: rel(P.pondW, -6, -6), draw: true,
    cam: { pitch: 22, yaw: -6, zoom: 2.3, look: rel(P.pondW, 2.2, -0.8), cull: 30 },
    before: noBars,
  },
  'glade-ring': {
    query: Q, css: CLEAN, seconds: 1.6,
    setup: stage({ hunter: W(0, 0), party: [W(-1.4, 0.9), W(1.3, -1.0)] }),
    aim: W(-6, 6),
    cam: { pitch: 40, yaw: 0, zoom: 0.45, look: W(0, 0), cull: 40 },
    before: noBars,
  },

  // ---- Action in the real play view: the game's camera, HUD, fog of war and bars ----
  // A pack of slimes and a golem come in; one arrow is in the air, the next draw is near full.
  'action-pack': {
    query: 'zoom=1.1', seconds: 1.9, settle: 2500, css: ACTION,
    setup: stage({ hunter: W(1, -1), phase: 'fight', wave: 5, total: 15, slow: 0.3, party: null,
      foes: [['small', ...W(-4, 4)], ['small', ...W(-5.5, 5.2)], ['purple', ...W(-3, 6)], ['small', ...W(-6.5, 3)], ['purple', ...W(-5, 7)], ['golem', ...W(-7.5, 1)], ['spitter', ...W(5, 4.5)], ['small', ...W(-2, 7.5)]] }),
    aim: W(-4, 4.5), draw: true, clicks: [[0.95, 'up'], [1.1, 'down']],
  },
  // A guardian fight with the party: the guardian's name and bar at the top.
  'action-guardian': {
    query: 'zoom=1.0', seconds: 3.0, settle: 2500, css: ACTION,
    setup: stage({ hunter: W(2, -3), phase: 'fight', wave: 6, total: 1, slow: 0.4, party: [W(-0.5, 0), W(3.5, -4.5)],
      foes: [['mossback', ...W(-2, 3.5), 38], ['small', ...W(-4, 1)], ['small', ...W(1, 5.5)]] }),
    aim: W(-2, 3.5), draw: true, clicks: [[1.5, 'up'], [1.65, 'down']],
  },
  // The co-op party holding a boar and a beetle while the hunter draws.
  'action-party': {
    query: 'zoom=1.15', seconds: 2.2, settle: 2500, css: ACTION,
    setup: stage({ hunter: W(1.5, -2.5), phase: 'fight', wave: 3, total: 9, slow: 0.4, party: [W(-1, 0.5), W(2.5, -3.6)],
      foes: [['boar', ...W(-3, 3)], ['beetle', ...W(-1, 4.5)], ['purple', ...W(-4.5, 1.5)], ['small', ...W(-3.5, 5)], ['small', ...W(0.5, 6)]] }),
    aim: W(-3, 3), draw: true, clicks: [[1.0, 'up'], [1.15, 'down']],
  },
  // Ironbark, the last guardian, in the open.
  'action-ironbark': {
    query: 'zoom=1.0', seconds: 3.4, settle: 2500, css: ACTION,
    setup: stage({ hunter: W(3, -2), phase: 'fight', wave: 10, total: 1, slow: 0.35, party: [W(0, 1), W(4, -3.5)],
      foes: [['ironbark', ...W(-2, 3), 52]] }),
    aim: W(-2, 3), draw: true, clicks: [[2.2, 'up'], [2.35, 'down']],
  },
};
