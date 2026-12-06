# Archer

A small stylized arena-survival archer game built with three.js and Vite.
You are an exiled hunter facing the forest's trial in a round glade: survive the waves to earn your way home.

## Play

- **WASD**: move (screen-relative)
- **Mouse**: aim
- **Hold left click**: draw the bow. Longer draw means more speed, range and damage. A full draw pierces.
- **Space** (or Shift): dash. One charge, short cooldown, brief invulnerability. A bow draw keeps charging through a dash.
- **1 / 2 / 3**: switch art style (low-poly, toon with outlines, soft pastel)
- **`** (backquote): open the tuning panel for movement, bow, dash and camera values
- **R**: restart after the trial ends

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
| `src/archer.js` | Hooded ranger model, bow, flowing cape |
| `src/enemies.js`, `src/slime.js` | Slimes, mossy golem, thorn spitter |
| `src/fx.js` | Particles, draw indicator, arrows, floating HP bars, dash afterimages |
| `src/hud.js`, `src/style.css` | Screen HUD |

## Tools

- `node tools/shots.mjs <url> <outDir>` renders concept shots of each style (`?shot=1&zoom=N`).
- `node tools/playtest.mjs <url> <out.png>` plays the game with a scripted bot through the `?test=1` hook.

Both need Playwright with Chromium.
