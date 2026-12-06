<h1 align="center">Archer</h1>

<p align="center"><b>Exiled. Outnumbered. One bow.</b><br>
Survive the forest's trial and earn your way home.</p>

<p align="center">
  <a href="https://aptyll.github.io/Archer/"><img alt="Play in your browser" src="https://img.shields.io/badge/%E2%96%B6%20PLAY%20IN%20BROWSER-2f7d32?style=for-the-badge"></a>
  <img alt="Desktop: mouse and keyboard" src="https://img.shields.io/badge/desktop-mouse%20%2B%20keyboard-334155?style=for-the-badge">
  <img alt="Built with three.js" src="https://img.shields.io/badge/three.js-000000?style=for-the-badge&logo=threedotjs&logoColor=white">
</p>

<p align="center"><img src="docs/media/hero.gif" width="800" alt="The hooded ranger kites a wave of slimes, a mossy golem and a thorn spitter"></p>

<table>
  <tr>
    <td width="50%"><img src="docs/media/roll.gif" alt="Dodge roll through a pack of slimes"></td>
    <td width="50%"><img src="docs/media/charged.gif" alt="A fully drawn arrow pierces a line of slimes"></td>
  </tr>
  <tr>
    <td align="center"><b>Roll</b> through the swarm. Invulnerable mid-roll.</td>
    <td align="center"><b>Hold to draw.</b> A full draw pierces everything in line.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/media/golem.gif" alt="Dodging a mossy golem's ground slam, then bringing it down"></td>
    <td width="50%"><img src="docs/media/shot-fight.png" alt="Mid-fight with the desktop HUD"></td>
  </tr>
  <tr>
    <td align="center"><b>Read the telegraph.</b> Get out before the golem slams.</td>
    <td align="center"><b>Waves escalate.</b> Slimes swarm, golems tank, spitters snipe.</td>
  </tr>
</table>

<p align="center"><img src="docs/media/shot-glade.png" alt="The forest glade arena at wave 6"></p>

<p align="center"><img src="docs/media/styles.jpg" alt="Low-poly, toon and pastel art styles side by side"><br>
<sub>Three art styles, switch any time with <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd>: low-poly, toon (default), pastel.</sub></p>

<p align="center">
  <kbd>WASD</kbd> move &nbsp;·&nbsp; <kbd>Mouse</kbd> aim &nbsp;·&nbsp; <kbd>Hold LMB</kbd> draw &nbsp;·&nbsp; <kbd>Space</kbd> roll &nbsp;·&nbsp; <kbd>Shift</kbd> slide &nbsp;·&nbsp; <kbd>Esc</kbd> pause
</p>

---

<details>
<summary><b>All controls</b></summary>

- **WASD**: move (screen-relative)
- **Mouse**: aim
- **Hold left click**: draw the bow. Longer draw means more speed, range and damage. A full draw pierces.
- **Space**: dodge roll. One charge, short cooldown, invulnerable for most of the roll. Rolling cancels a bow draw.
- **Shift** (hold): slide. Keeps your momentum, including the speed out of a roll, and lets you draw and shoot at full speed. No invulnerability. Space rolls out of a slide.
- **Esc**: pause (shows all keybinds)
- **H**: show hitboxes
- **M**: mute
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

</details>

<details>
<summary><b>Develop</b></summary>

```sh
npm install
npm run dev      # local dev server
npm run build    # production build in dist/
```

Pushing to `main` deploys to GitHub Pages through `.github/workflows/pages.yml`.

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

**Tools** (need Playwright with Chromium):

- `node tools/capture.mjs <url> docs/media [scene,...]` re-renders every GIF and screenshot in this README, frame by frame and seeded, through the `?capture=1` hook. GIFs need `ffmpeg`; `gifsicle` shrinks them if installed.
- `node tools/shots.mjs <url> <outDir>` renders concept shots of each style (`?shot=1&zoom=N`).
- `node tools/playtest.mjs <url> <out.png>` plays the game with a scripted bot through the `?test=1` hook.

</details>
