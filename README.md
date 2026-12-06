# Archer

A small stylized arena-survival archer game built with three.js and Vite.
You are an exiled hunter facing the forest's trial in a round glade: survive the waves to earn your way home.

## Play

- **WASD**: move (screen-relative)
- **Mouse**: aim
- **Hold left click**: draw the bow. Longer draw means more speed, range and damage. A full draw pierces.
- **Space**: dodge roll. One charge, short cooldown, invulnerable for most of the roll. Rolling cancels a bow draw.
- **Shift** (hold): slide. Keeps your momentum, including the speed out of a roll, and lets you draw and shoot at full speed. No invulnerability. Space rolls out of a slide.
- **Esc**: pause (shows all keybinds)
- **H**: show hitboxes
- **1 / 2 / 3**: switch art style (low-poly, toon with outlines, soft pastel)
- **`** (backquote): open the tuning panel for movement, bow, dash and camera values
- **R**: restart on the spot, after a run ends or from the pause menu
- **Q / E**: on the end card or the pause menu, pick the trial tier for the next run
- **Enter**: skip the first-run warm-up
- **F3**: developer overlay (FPS, art style buttons)

## The trial

A run is ten waves with an ending. Clearing Trial I unlocks Trial II, and each tier keeps every
earlier rule and adds one. Best score, best time and clears are kept per tier in the browser.
The wave table, the tier rules and the records live in `src/trial.js`. `?tier=N` and `?wave=N`
jump to a tier or a wave for testing (a run started from a later wave never sets a record).

## Develop

```sh
npm install
npm run dev      # local dev server
npm run build    # production build in dist/
```

Pushing to `main` deploys to GitHub Pages through `.github/workflows/pages.yml`.

## Layout

| File | What it holds |
| --- | --- |
| `src/main.js` | Game loop, input, player, waves, camera |
| `src/styles.js` | The three art styles: palettes, materials, lighting, post settings |
| `src/post.js` | Screen-space ink outlines, grade, vignette, tone mapping |
| `src/world.js` | Forest glade, cover pieces, grass, mushrooms, fireflies |
| `src/archer.js` | Hooded ranger model and animation: walk, aim pose, release, roll, hurt, death, cape |
| `src/enemies.js`, `src/slime.js` | Slimes, mossy golem, thorn spitter |
| `src/guardians.js` | Named guardians (Mother Gloop, Old Mossback, Briar Widow, Razortusk, Ironbark) and the top guardian bar |
| `src/beasts.js` | Tusk boar (telegraphed charge, stuns on cover) and bark beetle (front shell, soft rear) |
| `src/fx.js` | Particles, draw indicator, arrows with swept hit tests, floating HP bars |
| `src/hud.js`, `src/style.css` | Screen HUD |
| `src/trial.js` | The ten wave table, trial tiers and per-tier personal bests |
| `src/flow.js` | First-run warm-up and contextual key hints |

## Tools

- `node tools/shots.mjs <url> <outDir>` renders concept shots of each style (`?shot=1&zoom=N`).
- `node tools/playtest.mjs <url> <out.png>` plays the game with a scripted bot through the `?test=1` hook.

Both need Playwright with Chromium.
