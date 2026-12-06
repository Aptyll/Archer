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
    <td width="50%"><img src="docs/media/charged.gif" alt="A perfect shot knocks a line of slimes into each other"></td>
  </tr>
  <tr>
    <td align="center"><b>Roll</b> through the swarm. Invulnerable mid-roll.</td>
    <td align="center"><b>Release on the glint.</b> A perfect shot pierces and sends slimes bowling.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/media/golem.gif" alt="Dodging a mossy golem's ground slam, then bringing it down"></td>
    <td width="50%"><img src="docs/media/shot-fight.jpg" alt="Mid-fight with the desktop HUD"></td>
  </tr>
  <tr>
    <td align="center"><b>Read the telegraph.</b> Get out before the golem slams.</td>
    <td align="center"><b>Ten waves, four guardians.</b> Slimes swarm, golems tank, spitters snipe.</td>
  </tr>
</table>

<p align="center"><img src="docs/media/shot-glade.jpg" alt="The forest glade arena at wave 6"></p>

<p align="center">
  <kbd>WASD</kbd> move &nbsp;·&nbsp; <kbd>Mouse</kbd> aim &nbsp;·&nbsp; <kbd>Hold LMB</kbd> draw &nbsp;·&nbsp; <kbd>Space</kbd> roll &nbsp;·&nbsp; <kbd>Shift</kbd> slide &nbsp;·&nbsp; <kbd>Esc</kbd> pause
</p>


## Made with Claude

Archer is built almost entirely by AI. [Claude](https://claude.ai) (Anthropic's model, working in Claude Code) wrote the code, modeled every character and prop from three.js shapes, made the sound effects in code, designed the HUD, and made the GIFs on this page. There are no downloaded assets. My job was direction: picking options, playing every build, and saying plainly what felt wrong.

**The first prompt**

> Let's make a three.js isometric archer game.
>
> Let's get a topdown view from the camera.
>
> Let's talk/discuss.

**A few prompts that followed** (paraphrased)

1. Not true top-down. Use a high, tilted orthographic camera (50 to 60 degrees) so aiming stays clear but the world still looks 3D. WASD to move, mouse to aim, hold to draw with a power indicator. Small scope, singleplayer arena survival, focus on visuals. Show me concept art in a few art styles.
2. Think about movement, the map and level design from the classics, and ask me questions as tap cards. *(Claude offered options, I picked.)*
3. Toon with outlines looks great. *(Out of low-poly, toon and pastel concepts. This one became the whole look.)*
4. Build a respectable HUD. Forget minimal: be intentional and design something worth using. Then: design for a competitive desktop game, not mobile.
5. Improve hitboxes, add high quality animations, and change the dash to a dodge roll.
6. It's too easy and one-dimensional. Add skill expression and variety.
7. Write an in-depth prompt for lusher foliage and I'll review it before you build. *(Goal: a glade that feels alive and hand-crafted in the toon style, without hurting readability or frame rate.)*

**To copy the look:** an orthographic camera at 55 degree pitch and 45 degree yaw, toon materials with a three-step light ramp, a post pass that draws ink outlines from depth and normal edges, saturated forest greens with cool cyan fireflies, and one fiery orange-red (`#ff5a1f`) used only for things that can hurt you. The player's effects are cool white and cyan, so they never read as danger. The code for this is in `src/styles.js`, `src/post.js` and `src/world.js`.

**How we worked** (for other young AI devs)

- **Talk before you build.** The first hour was questions and choices. Ask the AI to give you options and pick from them, and turn down options you don't like.
- **Pick the look early.** Seeing three art styles side by side made the choice easy, and every later prompt could say "in the toon style".
- **Run work in parallel threads, one topic each.** Movement feel, readability, combat effects, foliage, the player model and this README each had their own Claude thread. A shared "build board" note said who was touching which files, so threads didn't overwrite each other.
- **Describe the feeling, not the code.** "Too easy", "feels like mobile", "the ground looks bare" are enough to start. If you can't explain an idea well, ask the AI to help you put it into words, then review that prompt before anything gets built.
- **Play every build.** Every push deploys to GitHub Pages. Automated checks (a smoke test, a check for each mechanic, a full-run bot) catch broken rules, but only playing it tells you whether it's fun.
- **Set a finish line.** Ours is "Trial I, polished": one ten-wave run you can clear and call fun, before any new content.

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
- **`** (backquote): open the tuning panel for movement, bow, dash and camera values
- **R**: restart on the spot, after a run ends or from the pause menu
- **Q / E**: on the end card or the pause menu, pick the trial tier for the next run
- **Enter**: skip the first-run warm-up
- **C**: wardrobe (cosmetics)
- **F3**: developer overlay (FPS, every tier)

**The trial**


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
| `src/styles.js` | The toon art style: palette, toon ramp materials, lighting, post settings |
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

- `node tools/capture.mjs <url> docs/media [scene,...]` re-renders every GIF and screenshot in this README (about 10 minutes), frame by frame and seeded, through the `?capture=1` hook. GIFs need `ffmpeg`; `gifsicle` shrinks them if installed.
- `npm run smoke`, `npm run mechanics`, `npm run trial`, `npm run perf`: the automated checks (see `CLAUDE.md`).
- `node tools/playtest.mjs <url> <out.png>` plays the game with a scripted bot through the `?test=1` hook.

</details>
