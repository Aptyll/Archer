# Archer: working notes for every thread

Singleplayer arena-survival archer in three.js and Vite. An exiled hunter survives the
forest's trial in a round glade. Live at https://aptyll.github.io/Archer/ (deploys on
every push to `main`).

## Commands

```sh
npm install
npm run dev      # local dev server
npm run build    # production build in dist/
npm run smoke    # build, boot in a headless browser, bot plays 60 simulated seconds
npm run perf     # draw calls and triangles per frame (not frame rate)
npm run mechanics  # one scripted check per combat mechanic (needs the bot hook)
npm run trial    # the first world from level one to its clear, and the bird comes (structure, not difficulty)
npm run launch   # a fresh visit with no test hook reaches level 1 (title, warm-up, first level)
npm run touch    # touch controls on an emulated phone: sticks, draw and release, buttons, pinch
npm run gamepad  # a simulated controller plays through every controller rule
npm run layout   # checks the hand-placed cover against its rules, scores it, draws it top-down
npm run coop     # two hunters on one device: join, own input, down and pick-up, shared camera, whole run
npm run warmup   # the first-run warm-up can be finished: five steps, the guarded target, Enter skips
npm run settings # the settings page: each row applies and is remembered, with mouse, controller and touch
npm run pause    # the pause menu: its lines and pages, the trial ladder, arrow keys, controller, phone
npm run sound    # renders every sound effect and music mood offline and measures it (levels, tuning, tells)
npm run samelook # the render path in use against the experimental one (?fast=1), pixel by pixel (about 10 minutes, run by hand)
npm run rules    # the trial's difficulty rules do what they say, for the hunter and the AI teammates
npm run ink      # the ink outline pass finds the parts of a model and puts a sane amount of ink on the picture
npm run outlines # stills for eyes: staged views with the old lines and the new, as side-by-side close-ups (run by hand)
npm run perks    # pick 1 of 3 perks after each wave: the pick opens, pauses, and every perk does what it says
npm run firstlook  # pictures of what a new player sees, title to the second world, on one sheet (a few minutes, run by hand, then look)
npm run mood     # the light follows the run: morning to dusk over the waves, a hush for guardians, a calm after a wave
npm run abilities # one scripted check per ability, the shared rules, choosing, the real keys and the skill book
npm run worlds   # past level ten: the bird's flight, the world swap, the chop objective, levels 11 to 21
npm run heroes   # the party heroes' motion: one skinned body each, every action reaches its moment once, blows land with the swing
```

`npm run smoke` takes a few seconds and exits 1 when the game is broken (page error,
console error, simulation stuck, nothing killable). Run it before every push. It cannot judge feel or frame rate.

`npm run perf` reports render cost that is the same on every machine. On 6 December
the empty glade cost 538 draw calls and 438,000 triangles per frame before the foliage
pass, 714 draw calls and 1,300,000 triangles after foliage, canopy cutaway and the new
ranger rig, and 377 draw calls once the static mushrooms, stumps and rocks were merged
into one mesh per material (`bakeStatic` in `src/world.js`). The ranger is 78 meshes
(about 230 draw calls), and each enemy adds about 15 draw calls. The scene is rendered three times
per frame (4096 px shadow map, color pass, id pass for the ink outlines), so every
new mesh costs three draw calls. Prefer InstancedMesh and merged geometry for anything
repeated, and run `npm run perf` before and after adding world detail.

Speed work must not change the picture (Noah, 7 December: the game has to run better
at the same visual detail; lowering settings is not the answer). `npm run samelook`
is the proof: it loads staged stills twice, once with `?fast=0` (the path the game
draws with) and once with `?fast=1` (the experiments in src/shadows.js), with fixed
dice and a clock that counts frames, and compares every pixel.
`node tools/samelook.mjs A B` compares any two query strings, and `OUT=dir` writes the
stills and a difference image.

Same picture is half of the proof. The other half is time on a real graphics card:
`?gpu=1` shows milliseconds per render pass. The cloud's software renderer is not a
stand-in: on 7 December the shadow experiments made it about a tenth faster, and the
same build was slower on a real card (RTX 2070 at 1920 x 901: 2.5 ms a frame with
`?fast=1`, 2.3 ms with `?fast=0`). So they are off by default. A cheaper render path
goes behind a switch in `FAST`, off, and is turned on by default only with the
samelook table and `?gpu=1` numbers from a real card in the pull request. That card
drew the frame in about the same time at one 64th of the pixels, so on a strong card
the cost is draw calls and fixed passes, not pixels; a weak card has not been measured.

`npm run mechanics` plays one scripted scenario per combat mechanic (shot tiers,
perfect window, steady hold, pierce, weak points, ricochet, wall slam, bow curve, nock
beat, bodies fly, slime lunge, focus, beetle shell, boar charge, fog of war, lead aim, guard
and opening) through the
real draw-and-release input and compares the outcome with the design numbers. It needs
`window.__g` and a spawn helper (`g.spawn` or `window.__spawn`) under `?test=1`. Run it before every merge. When you add
or change a mechanic on purpose, update its check in `tools/mechanics.mjs` in the same
change.

`npm run trial` plays the first world in about ten seconds: the player is kept unharmed
and each level is cleared with `window.__killAll`, so it proves that ten levels start in
order, every pack spawns, a guardian arrives on levels 4, 6, 8 and 10, level ten clears
the trial, the clear is saved, and the run does not end there: the bird comes for the
party. Run it before every merge. It says nothing about difficulty; `tools/bots.mjs`
measures that.

`npm run launch` opens the plain address in a fresh browser with no saved data and no
`?test=1`, clicks, presses Enter like a new player, and waits in real time until the HUD
announces level 1. It is the only check that sees what a first visit shows (a title, the
warm-up), so anything that is skipped under `?test` is covered here and nowhere else.
If you change how a run begins, keep Enter working as "begin" and "skip", or update
`tools/launch.mjs` in the same change. Run it before every merge.

`npm run firstlook` is how a first impression is looked at where nobody can play. It
writes numbered pictures and one sheet (`firstlook/sheet.png`) of what a new player
sees: the title, the first seconds, the warm-up, wave 1 and the bow being drawn on a
fresh visit with no test hook, then a fight, the pause menu, the first guardian, the
death card, the first perk pick, the final chest of a world, the bird flight and world
two, with the party, gear and perks on. It judges
nothing and fails nothing: open the pictures. Three things it showed on 7 December that
no check had: a teammate and its name tag standing on the hunter, the party panels on
the title shot, and a draw ring that was missing from the picture of the bow being
drawn (it blinked off every other frame). Run it after a change to anything a first
visit shows, and look at the pictures before and after.

`npm run touch` plays the touch controls on an emulated phone with real multi-touch
events: the move stick, hold and drag to draw and fire, an arrow let go on the run flying
where the thumb aimed, the cancel, the aim help (a hold with no drag aims at the nearest
creature in sight, a dragged aim is pulled part of the way, nothing for hidden creatures),
Roll, Slide, pinch zoom, the teammate badges that replace the frames on touch, and that a
desktop visit gets no touch controls or phone settings and keeps its frames. Run it before merging a change in its area. It cannot judge feel or frame rate on a real phone.
`QUERY=quality=mobile node tools/perf.mjs` reports render cost under the phone preset.

`npm run gamepad` puts a fake standard gamepad behind `navigator.getGamepads` and drives
the real game with it: analog run, stick aim (screen direction, camera pitch taken
out), triggers with hair release, roll and slide edges, aim assist (partial pull, never
backward, nothing for hidden creatures or the mouse), hand-over to and from the mouse,
rumble, zoom, pause, the button highlight in menus, unplugging, the end card, the title
and the key hints. Run it before merging a change in its area. It checks rules, not how a thumbstick
feels: nobody in the cloud can hold a controller. When you change input, the pad
layout or a menu's keys on purpose, update `tools/gamepad.mjs` in the same change.

`npm run coop` checks the second hunter (local co-op, `src/coop.js`): it joins in its own
input slot, moves, draws and rolls only from its own device, creatures hunt it, a fallen
hunter is picked up by the other, the run ends when both are down, the one camera keeps
both on screen, the fog of war sees for both, a second hunter takes one bot's place, two
hunters can play the whole trial, and leaving puts the solo game back. Player 2 is driven
through a virtual input source, and then through two fake gamepads behind the real
Gamepad API (one controller with keyboard and mouse, and two controllers), so it needs
no controller. Run it before every merge.

`npm run warmup` forces the first-run warm-up (`?test=1&warmup=1`) and plays its five
steps through the real keyboard and mouse: move, hit the straw target, a full draw, roll,
then the guarded target, which only chips from the front and ends the lesson from behind.
It also checks that both targets stand in clear view, on a desktop and on a phone-sized
screen, where the panel sits at the top.
Every other check skips the warm-up, so this is the only one that notices when a step can
no longer be finished. Run it before merging a change in its area. If you change the guard rule, the
open ring, the roll or the draw on purpose, run it.

`npm run pause` opens the pause menu (the quiet list, `src/pausemenu.js`) and checks its
lines and their order, that a module can add its own line, that a page opens beside the
list and Escape closes it before it resumes, that the trial ladder picks the next run,
that the controls show as a picture per device, and that the arrow keys with Enter, a
controller and a phone-sized touch screen can use it. Run it before merging a change in
its area. `node tools/pause.mjs --shots <dir>` saves a picture of every screen, which is the only
way to see it from the cloud. A new screen that should be reachable in a run is a line:
`pauseMenu.add({...})` from the module that owns it (see the top of `src/pausemenu.js`),
never an edit to the menu.

`npm run settings` opens the settings page from the pause menu and checks that each row
does what it says (volume, mute, screen shake, teammate chat, replaying the warm-up), that
the values survive a reload, that Escape goes back one screen at a time, and that a
controller's highlight and a phone-sized touch screen can use it. Run it before merging a change in its area. A new setting is a row: `settings.add({...})` from the module that owns the
option (see the top of `src/settings.js`), not a new screen. The settings are one page of
the pause menu.

`npm run sound` is how sound is checked where nobody can hear it. It renders every sound
effect and every music mood of every style through the game's real mix into an
OfflineAudioContext and reads the numbers: nothing silent, nothing clipping, the bow
grows with the draw, a guard chip is duller and quieter than a hit through an opening,
every creature tell rises toward the strike and no two tells have the same spectrum, the
band's instruments are in tune, combat is louder than calm, ducking and the pause muffle
work. Then it plays the live game and checks that the music's mood follows it (calm,
combat, guardian, lose), that a wind-up plays its tell and that the volume settings hold.
It prints peak and loudness for everything, which is what levels are set from. Run it before merging a change in its area. `node tools/sound.mjs --clips <dir>` also writes listenable files (one
clip per music style, a sheet of the sound effects). It cannot say whether anything sounds
good: that is for Noah's ears. A new sound effect gets a line in `CUES` in
`tools/sound.mjs`; a new creature gets its tell in `tellOf` in `src/soundscape.js`.
`npm run abilities` casts every ability in the pool (`src/abilities.js`) in its own staged
scene and compares what happened with the numbers in `ABIL` as they are in the build, so
tuning a number never breaks it. Then the shared rules (cooldown, press buffer, no cast
mid-roll, a cast does not break a draw, the perfect-hit refund), the rules of choosing
(which slot takes what, a swap, a change mid-fight starts on cooldown, the choice is
saved), the second hunter, and in real time the keys Q, E, R and K, the skill book with
mouse and keys, a reload, R on the end card, and that no cast builds a shader (every
effect's shader is built behind the opening veil). A new ability gets a scene there. If you
change how an arrow hits, stuns, knockback, the roll or the end card's keys, run it.

`npm run rules` turns each difficulty rule of the trial by hand (`RULES` in
`src/trial.js`: creature damage, creature health, teammate healing, how well the tank
holds creatures, pick-ups per run, healing between waves) with the AI teammates on and
checks what it did. It checks the rule, not today's value. Run it before merging a change in its area.
For a measurement, `?rules=hurt:1,pickups:3` overrides rules under `?test=1`.

`npm run mood` plays the whole trial and reads what the light and wind were told
(`src/mood.js`): the run begins in the morning and the last wave is fought at dusk, the
sun moves on with every wave and crosses the sky, the wind dies and a cloud covers the
sun before a guardian, the sky stays dark and the wind blows hard while it lives, and
the glade brightens when a wave is cleared or a guardian falls. It checks that the
mood follows the run, not how it looks. If you change how
waves, rests or guardians are counted (a new wave table, a new world), run it. The day
is one per world: a level past the table is a stage of the next world's day, and a newly
loaded world begins in the morning at once (`worldKey`, or call `mood.newDay()` under
the loading screen).

`npm run worlds` follows the run past level ten in simulated time, in three scripted
runs. The flight: the clear is saved, the bird flies every phase in order (`call, land,
board, lift, load, arrive, alight, leave`), nothing can hurt the party on the way, the
world is swapped under the loading screen, level 11 begins in the next world with the
play view back, and a restart puts the first world back. Skipping: the real Enter key
jumps to the loading screen and then to the ground. The elder tree: the axe works only
at the trunk, drawing the bow or a hit rests it, creatures keep arriving, the cut ends
the level, levels 11 to 20 pass with guardians on 14, 16, 18 and 20, the tree falls on
level 20 and clears the grove, the bird returns to a deeper glade for level 21, and a
fall there ends the run on the end card. Run it before every merge that touches
`updateWaves`, `restart`, the end card, the camera or the fog of war. It checks rules,
not how the flight looks or how chopping feels. A new world gets its own run here.

`npm run ink` checks the ink outlines (`src/ink.js`) where nobody can look: simple shapes
split into the right parts (a ball is one, a box six, two merged balls two), a staged
still carries some ink and not too much, turning every rule off removes the lines, and the
old pass (`?ink=0`) still draws. Run it before merging a change to the outlines, post.js or how models are built. Whether the lines look
good is for eyes: `npm run outlines` writes before and after close-ups of staged views
(`BASE=http://localhost:5173/` adds the hero and creature viewers of the dev server;
`A=ink=0 B=ink=width:3` compares any two settings).

How a model gets its lines (nothing to tag): each mesh on layer 0 is split into parts by
its own geometry. A separate shape, or an edge sharper than `INK.hard` (62 degrees) with
split normals, starts a new part. A line is drawn where one part stands at least
`INK.gap` (7 cm) in front of another, where two parts meet at more than `INK.crease`
(28 degrees), and where a part folds over itself. So: a patch that should read as paint
(moss, a stripe) sits less than 7 cm proud of its surface and gets no line; a detail that
should be inked is its own shape or has a hard edge. Smooth shading keeps a round shape
one part however few triangles it has. A custom vertex shader is not seen by this pass
(it draws with its own material), as before.

`npm run heroes` checks the party heroes' motion (`src/hero-anim.js`) where nobody can
watch it: each of the six classes is one skinned body, a hero that follows the ranger
moves its legs, every action of every class reaches its moment exactly once and leaves
no broken bone, a second action started over the first loses neither moment, a tank's
blow and a healer's spell land at the swing's moment and not at its start, a hero who
falls drops the blow it was swinging, lies down and gets up when picked up, new
parties leave nothing behind in the scene, and a teammate that waits or regroups stands
clear of the hunter on the screen. Run it when you change a clip, the rig, how the
party starts an action, or where a teammate goes when it has nothing to fight. It cannot say whether the motion looks good: watch
`/tools/heroes.html` under `npm run dev` for that (`?move=4.8`, `?play=attack&every=1.4`,
`?down=1`).

## Landing work

- There is no CI (Noah, 7 December: he does not want it). GitHub only builds and deploys
  `main` to Pages (`.github/workflows/pages.yml`); it runs none of the checks. The checks
  in `tools/` are run by hand: the merging thread runs smoke, trial, mechanics, launch,
  coop, gamepad, touch, warmup, settings, pause, rules, abilities and worlds before every push to `main`. Do not add
  a workflow that runs tests.
- Run `npm run smoke` before you push. Nothing on GitHub checks it: a broken `main` deploys broken.
- Keep changes small and rebase on the latest `main` right before you push. Several
  threads work in this repository at the same time.
- `src/main.js` is the shared hot file (loop, input, player, waves, damage, camera).
  Keep edits there as small as you can. A new system goes in its own module and is
  wired in with a few lines.
- There can be two hunters (local co-op). In `src/main.js` nothing about "the player" is
  a module variable any more: state, rig, aim and input buffers hang off a hunter in
  `hunters`, and `updateHunter` is one body that runs for each. Inside it, `player`,
  `archer`, `aimDir` and helpers such as `rolling()` already mean the hunter being
  updated, so write there as before. Outside it, a function that acts on a hunter takes
  one (`damagePlayer(amount, from, by, hunter)`, `fireArrow(hunter)`); with none given it
  means the first. Anything that hits "the player" in an area loops over `hunters`.
- Never skip or weaken the smoke check to get green. Fix the game.
- Before you start building, fetch `main` and read its log. It changes several times
  an hour, and an hour-old picture of it is wrong.
- If you change the `?test=1` hook (`window.__sim`), keep its return fields
  (`aim, wave, score, hp, enemies, over, kinds`): the smoke check reads them.

## Decisions that bind all work

- There is no finish line (Noah, 7 December): this is a hobby project, made for fun,
  and its scope is expected to grow. Do not hold, sequence or park work for a finish
  line. The checks above are what let many things land without breaking the live game.
- The run is endless (Noah, 7 December; this replaces "ten waves with an ending"). Waves
  are called levels. Ten levels make a world, each world has its own objective, and when
  a world's tenth level is cleared a bird carries the party to the next one, so
  `state.wave` keeps counting (11, 12, ...). The run ends only when the party falls.
  Clearing level ten still clears the trial tier (record, unlock) on the spot. Never
  assume `state.wave <= 10`: use `stageOf(level)` (1 to 10) and `worldIndex(level)` from
  `src/worlds.js`, and `waveAt(level)` from `src/trial.js` for a level's table entry.
- Art style is toon with ink outlines. Competitive desktop game: precise mouse and
  keyboard, tight timings, dense but clean HUD. Not mobile-style.
- Phones and tablets are a second input and quality path (`src/touch.js`,
  `src/quality.js`), never a redesign: desktop stays the primary experience and nothing
  done for touch may change what a desktop visit sees, draws or how it controls.
- Devices report through `src/input.js` (touch, gamepads, a second player). Do not add
  key or pointer handling for a new device to `src/main.js`; register a source.
- Orange-red is reserved for danger (enemy shots, telegraphs, enemy eyes and cores).
  Player effects are cool white, cyan and white-gold. Foliage stays in muted cool greens.
- Fog of war (Noah, 6 December): only ground the hunter can see is shown, and tall
  cover blocks sight. Creatures, their health bars and their shots are not drawn in
  hidden ground; orange-red attack warnings always are. Bots and the checks read game
  state, not the screen, so bot balance numbers do not include the fog.
- The pause menu is a quiet list (Noah picked it from three concepts, 7 December): no
  panel, carved serif words in a column on the left of the dimmed glade, an arrow marks
  the choice, the fight stays in view. The title is bare, so the pause menu is the only
  way to the wardrobe, abilities, gear, records, controls and settings: every such screen is a line
  in it (`pauseMenu.add`). Records are a ladder of wave beads and controls are a picture,
  not tables of text.
- No em dashes in any text: UI, comments, docs, commit messages.
- Feel is tuned by Noah in the tuning panel (backquote key). Add new feel values to
  `TUNE` and the panel instead of hard-coding them.

## Map of the code

| File | What it holds |
| --- | --- |
| `src/main.js` | Game loop, input, hunters (the player, and a second one in co-op), bow draw, waves, damage, camera, test hooks |
| `src/coop.js`, `src/coop.css` | Local co-op: a second hunter on a second controller (its View button sends `join`, the same button leaves), player 2's look and draw ring, a ring under each hunter, the mark over a downed hunter, and the one shared camera (looks between the hunters, widens until both fit, then a leash). Values in `COOP` (panel: Two hunters). `?coop=1` starts with the second hunter in |
| `src/styles.js` | The toon art style: palette, materials, lighting, post settings |
| `src/post.js` | The frame's passes and the final composite: lays the ink over the color, grade, vignette, tone mapping. For the glade it also rebuilds world position from depth to draw cloud shadows and the fog of war, with no extra scene pass |
| `src/ink.js` | Ink outlines. Layer 0 is drawn once more into an id buffer (which part of which mesh, and its normal); one screen pass inks a pixel where another part covers it, where two parts meet at an angle, or where a part folds over itself; the line sits on the far side of the edge at one width (a share of the picture's height), inner lines a little lighter, then the ink alone is smoothed (FXAA). Parts are found from each geometry on first sight (`inkParts`, attribute `inkPart`). Things on layer 1 that write depth (tree crowns, trunks) have no id and get lines from depth alone. Values in `INK` (panel: Ink outlines) |
| `src/atmosphere.js` | The glade's light and sky: one warm low sun with soft shadows, cool sky fill, split-tone grade, cloud shadows that drift downwind, the painted rim shade under the tree line (the forest ring casts no real shadow, or tall trees would darken half the glade), soft bloom. Values in `ATMO`, tuned in the panel (Atmosphere); `?atmo=key:value,...` overrides them for stills |
| `src/mood.js` | The forest answers the trial, with values that already exist and no added render cost: a day passes over the waves (`DAY`: morning, midday, afternoon, dusk; the sun moves on during the rest between waves, so shadows swing round and the light changes color; the afternoon key is `ATMO` itself), a hush before a guardian (the wind dies, a cloud covers the sun, then wind and dark while it lives), a calm when a wave is cleared or a guardian falls (clouds part, the glade brightens). It lays its values over `ATMO` and hands them to `atmo.apply`, scales the wind through `WIND_MOOD` and the fireflies through `FIREFLIES.glow`. Values in `MOOD` and `DAY` (panel: Day and mood, with buttons to try the hush and the calm) |
| `src/shadows.js` | Holds the sun's soft-shadow filter shader (`SHADOW.taps` is the sample count), and four experiments that draw the same shadows for less work, all OFF by default because they did not pay on a real card: a cover map so fragments in plain sun or deep shade skip the 12 filter samples, drawing only the casters the view can see, cheaper sample math, and drawing the shadow map ahead of the scene. `FAST` switches each (`?fast=1` turns all on). With `once` on, every light in the glade scene must be on layer 30 (createSunShadow does this for the lights that exist when it is called) |
| `src/gpuclock.js` | `?gpu=1`: milliseconds on the graphics card per render pass, shown in a corner and in `window.__gpu`. `?gpu=4` renders each frame four times for steadier numbers on a strong card |
| `src/vision.js` | Fog of war: what the hunter can see (a radius, minus sight shadows behind cover with `sight: true` or `h > 0.9`), which creatures, bars and shots are drawn, and the sight mask that post.js dims hidden ground with. Values in `FOG` (panel: Fog of war). `vision.fade = 0` lifts it for a title shot or cutscene |
| `src/world.js` | Glade, cover colliders, grass, mushrooms, fireflies. `createStage` holds one built world per id and swaps them: it shows one, hides the rest and refills the one shared `colliders` array in place, so every system keeps its reference. `world.def` is the world being played, `world.elder` its great tree if it has one |
| `src/worlds.js` | Data only: the worlds a run passes through (`WORLDS`: the glade, the elder tree), each with its objective (`slay` or `chop`), its name and loading-card lines, its own level table and cover, plus `worldIndex`, `stageOf`, `firstLevel`, and `DEPTH`, how much harder each further world is (panel: Worlds). Worlds repeat in order once the list runs out. A new world is an entry here, cover for it, and its objective's module |
| `src/elder.js` | The chop objective: a hunter standing at the elder tree's trunk chops by itself (not while drawing, rolling, sliding or running; a hit rests the axe), each level needs more strokes, the stroke ring on the ground, and the fall on the world's last level. Values in `CHOP` (panel: Worlds). The tree's model is `makeElderTree` in `src/trees.js` |
| `src/journey.js`, `src/journey.css` | The flight between worlds, on game time: the bird calls, lands, everyone hops on, it lifts off, a loading card names the next world (the swap happens under it), it lands there, everyone hops off. Black bars, fog of war lifted, wider camera, nobody can be hurt. Enter or confirm skips. Values in `JOURNEY` (panel: Worlds). Presentation only: the game hands it actors and a `load()` |
| `src/bird.js` | Looks and wing motion of the great bird: three candidate looks while Noah chooses (`owl`, the default, `jay`, `wren`; `?bird=`), seats on its back. View them at `/tools/bird.html` under `npm run dev` |
| `src/layout.js` | The arena's size (`GLADE_R`, `PLAY_R`; never hard-code them) and the hand-placed cover table: where each tree, stump, boulder and fallen log stands and what it is for. Data only. Run `npm run layout` after editing it |
| `src/archer.js` | Ranger model and animation, in the Storybook proportions Noah picked (7 December): a big head, a broad short body, short sturdy legs. Parts come from `src/ranger-parts.js`, the look from a loadout (`src/loadout.js`). A ranger who is down in a party lies down (the fall pose) until picked up |
| `src/hero-parts.js` | Looks only for the six party classes (Shieldbearer, Thornknight, Stonefist, Hedge Druid, Songweaver, Herbalist), Storybook style. A hero is built from loose pieces, each tagged with the bone it follows (`B('head')`), then baked into ONE skinned mesh plus one unlit skinned mesh for what glows, so twenty joints cost what a statue did. `heroLook(S, classId)` returns the root, the rig (bones, anchors such as the weapon's tip) and `dispose`. View them at `/tools/heroes.html` under `npm run dev` |
| `src/hero-anim.js` | Motion for the party heroes, put together every frame from layers: a walk that becomes a run timed by the ground covered, lean and turn, breathing and blinking, a ready stance, one hand-keyed clip per action and class (`CLIPS`: attacks, taunt, roar, casts, emotes), a flinch, falling and lying down, getting up, and loose ends on springs. `anim.play(name, { hit })` calls `hit` at the clip's moment: the party's blows and spells land there, not at the start. Values in `HERO_ANIM` (panel: Hero motion). The play camera looks down from above, so poses keep the head up |
| `src/hero-fx.js` | Effects for the heroes, unlit on layer 1 (one draw each, no shadow, no ink): instanced flat shapes that face the camera (sparkles, plus signs, music notes), a ribbon behind a swung weapon, a star where a blow lands, rings, a shield bubble, a healing circle. `HERO_FX.amount` scales them |
| `src/enemies.js`, `src/slime.js`, `src/beasts.js` | Slimes, mossy golem, thorn spitter, tusk boar, bark beetle |
| `src/creature-parts.js` | Looks only for every creature (slimes, golem, spitter, boar, beetle, guardians): merged, vertex painted meshes and their materials, all in the simple round style Noah chose. View them at `/tools/creatures.html` under `npm run dev` |
| `src/trial.js` | The first world's ten levels (the wave table; `waveAt(level)` reads any world's), how hard it is (`RULES`: creature damage and health, teammate healing, how well the tank holds creatures, pick-ups per run, healing between waves; panel: Trial rules), tiers that add one rule each, and per-tier bests. Trial I is meant to be a real challenge from the first wave (Noah, 7 December) |
| `src/foliage/` | Ground layers, grass, flowers, ferns, vines, ambient life |
| `src/combat.js` | Decided core combat rules: nock beat, guard and opening (chip values, open ring), creatures lead their aim, slime lunge, where creatures appear (`spawnSpot`: out of sight, 14 to 17 m from the archer), the order a wave arrives in (`arrivalPlan`: tough creatures first, then the slimes as one pack) and pack spawns, bodies fly |
| `src/lab.js` | Core-fun lab switches (L panel), off by default. Decided experiments graduate to `src/combat.js` |
| `tools/bots.mjs`, `tools/scenarios.mjs` | Strategy bots and single-mechanic probes for balance numbers |
| `src/camzoom.js` | Mouse wheel zoom (and pinch zoom through `zoomBy`): scales the ortho view between `ZOOM_TUNE.min` and `max` (never `camera.zoom`, which the title owns), eased, remembered in `archer.zoom` |
| `src/input.js` | The one device layer: sources with player slots, a merged read per frame (move and aim as ground vectors, held draw and slide), edge presses (`roll`, `slide`, `pause`, `confirm`, `cancelDraw`, `order1` to `order3`, `tierPrev`, `tierNext`), `input.cursor` for the draw ring, a feedback bus for rumble. Keyboard and mouse stay in main.js and are folded in by `readInput` |
| `src/touch.js`, `src/touch.css` | Touch controls (twin stick): left side moves, hold on the right draws, lift fires, thumb back to the start cancels; a hold with no drag aims at the nearest creature in sight and a dragged aim gets a light pull toward a creature near its line (Noah, 7 December: shooting was a little hard on a phone); Roll, Slide, orders, pause and full screen buttons; three ability buttons above Roll (a tap casts at the nearest creature in sight, a drag aims and the lift casts) and a skill book button; two fingers on one side pinch to zoom; the phone layout of menus, cards and the wardrobe. The aim is written in `touch.step` (once per simulation step), never in a frame tick: an arrow leaves on the step after the thumb lifts. Values in `TOUCH` (panel: Touch controls). `MOBILE` is true on phones and tablets |
| `src/matemarks.js` | Teammates on touch (Noah, 7 December: the frames were in the way): no frames and no chat log; name and health ride over each teammate, and one out of view or down gets a round badge (role mark, health as a ring, an arrow on the screen edge, the seconds left when down). Desktop keeps the frames. Values in `MATES` |
| `src/quality.js` | Render quality presets: `high` (desktop, unchanged) and `mobile` (lower resolution with a pixel budget, resolution that follows the frame rate, 2048 shadow map with 6 taps, no bloom, low foliage on a first visit) |
| `src/camzoom.js` | Mouse wheel zoom: scales the ortho view between `ZOOM_TUNE.min` and `max` (never `camera.zoom`, which the title owns), eased, remembered in `archer.zoom` |
| `src/gamepad.js` | Controllers (Gamepad API, standard mapping): one source of `src/input.js` per physical pad. Left stick moves, right stick aims, RT draws, LB or A rolls, LT or B slides, X, RB and Y cast the abilities on Q, E and R, Start pauses, d-pad up and down zoom, R3 and d-pad left and right give party orders; from the pause menu X opens gear and R3 the skill book. Light aim assist for the stick only (`assistPull`), rumble, and in menus a button sends the key that screen already listens for (`MENU`). Values in `PAD` (panel: Controller) |
| `src/padui.js` | What a controller changes on screen: `<kbd>` key hints show the pad's buttons while a pad is in use (`RULES` maps a key to a button), and screens made of buttons get a highlight the d-pad moves and A presses |
| `src/wind.js` | The one wind field (direction, gusts, travelling fronts) for grass, trees and clouds: `windAt` in GLSL and in JavaScript |
| `src/fx.js` | Particles, arrows with swept hit tests, floating HP bars. Every health bar is cut into segments of a fixed amount of health (Noah, 7 December): `HP_SEG` holds the health per segment (hunter and party 20, creatures 1, guardians 5) and the guardian bar and party frames read it too. Pass `max` and `seg` to `HpBar` for a new bar. Bars are drawn last, over the finished picture (`barOverlay`, a small scene `post.js` draws after the composite), so no model, ink outline or effect covers them; `bar.fit(model)` then `bar.floatY` puts a bar over the top of a hunter or hero whatever its build |
| `src/hud.js`, `src/style.css` | Screen HUD, the host of the pause menu, run summary. During play the screen is almost bare (Noah, 6 December): a guardian's name and health at the top while one lives, the draw ring at the cursor, health and roll on the bar over the hunter, three small ability icons at the bottom center (`src/abilities.js`), no other bar at the bottom, no map, no aim line and no bounce preview (Noah, 7 December: arrows still ricochet, the path is not drawn). Damage numbers and other popups are sized in em from one base on `#floaters` (`POPUP.size` in the panel). Theme tokens (wood plaques, brass edges, Cinzel headings) live at the top of style.css: reuse them for menus and cards |
| `src/pausemenu.js`, `src/pausemenu.css` | The pause menu, a quiet list: lines are registered (`pauseMenu.add`: `run` for a screen of its own, `page` for an element shown beside the list; `order` places it), so each module brings its own. Built in: Resume, Restart run, Records (the trial ladder: a row per tier with a bead per wave, a click or Q and E picks the next run) and Controls (a picture for keyboard, controller or touch; `pauseMenu.bind` adds a line under it). The wardrobe, the skill book (Abilities), gear and settings add theirs, and the title shot adds Back to title. The run line shows the ten levels of the world the run is in. The column scales itself to the window's height (`pauseMenu.fit`), so a longer list still fits. On a window under 1000 px wide or a phone a page takes the list's place and gets a Back button. Every line is a plain button, so no code per device |
| `src/trialtrack.js` | The trial track: a bead per wave, diamonds for guardians, the current wave as a ring with one segment per creature, a sweep for the rest between waves. It shows under the wave banner between waves and as a wave begins, then leaves |
| `src/edge-arrows.js` | Arrows on the screen edge that point at creatures in sight but out of view. They respect the fog of war; `EDGE` holds the switches (tuning panel, Edge arrows) |
| `src/guardians.js` | Named guardians and the guardian bar |
| `src/party.js`, `src/party.css` | Co-op party: two randomized AI heroes (tank, healer) per run, threat tables, telegraph-reading bots, downed and revive, orders 1 to 3, pings, emotes, chat lines. It treats hunters (humans) and bots alike as actors: a second hunter takes one bot's place, and its rules run for two hunters even with no bots. Bots are off under `?test=1` unless `?party=1`; `?party=0` turns them off. It tells each hero's motion what the hero is doing (`animate`) and starts actions with `m.anim.play`; `party.cast = { tank, healer }` before `reset` picks the classes for a still or a clip. A spot where a teammate stands and waits (idle, regroup, hold) goes through `standClear`, which moves it sideways out of every hunter's column on the screen (`PARTY.clearSide`, `PARTY.clearDepth`), so no body or name tag rests on a hunter or on its bar; give a new waiting spot the same call |
| `src/gear.js`, `src/gearui.js` | Gear: six slots, item level, rarity, effects, guardian chests, final chest, gear screen (I), saved as `archer-gear`. Off under `?test=1` unless `?gear=1` |
| `src/perks.js` | Perks: pick 1 of 3 after every cleared wave, for this run only, shared by every hunter (Split Arrows, Sunfire Tips, Seedburst, Keen Edge, Quickdraw, Ricochet, Heartpiercer, Heartwood, Sap Drinker, Fleet Foot, Moss Ward). Hooks sit next to the gear hooks in main.js; stats fold into `applyGear`. The pick waits for any chest and pauses the run. Off under `?test=1` unless `?perks=1`. No orange-red: fire is white-gold |
| `src/audio.js` | Synthesized sound effects and the mix (WebAudio, no sample files). Buses: `master` (the Volume setting, M mutes), `sfxBus` and `musicBus` (Effects and Music, `sfx.setBus`, kept in `archer-mix`), a limiter, one shared echo. Loud moments duck the music (`sfx.duck`), a pause muffles it. A cue takes a `pos` to be panned and softened by distance. Cues: the bow by draw level (`release`), hits by kind (`hit`: clean, full draw, perfect, weak point, guard chip, opening, deflect), `pop`, `slam`, creature tells (`tell`), `down`, `revive`, `chest`, `loot`, menu sounds (`ui`). Values in `SOUND` (panel: Sound, with a button per cue). An envelope's gain must start at 0 (`g.gain.value = 0`) or its first sample leaks at full level |
| `src/music.js` | The soundtrack: notes in code, played by a small synthesized band (plucked string, pad, whistle, horn, bass, bell, drums) on a look-ahead clock. The game sets a mood (`calm`, `combat`, `guardian`, `win`, `lose`) and an intensity; calm and combat share a chord loop so a fight is layers coming in, a guardian and the end of a run move to their own loop on the next bar, and `sting` marks the joins. Three styles while Noah chooses: `hearth` (folk, the default), `still` (ambient), `drums` (driving); `MUSIC.style` in the panel or `?music=` |
| `src/soundscape.js` | Reads the game and drives the sound: the music's mood, intensity and stingers, creature tells (it watches each creature for a wind-up beginning, `tellOf`, so creature code has no sound calls), where a sound is on screen (`sfx.locate`), birds between fights, button clicks, the Music and Effects rows in Settings. Called once per frame (`frame`) and once per step (`step`) |
| `src/abilities.js`, `src/abilities.css` | Abilities (Noah, 7 December: a wide variety, Diablo style, the player chooses): the pool (`POOL`: ten skills for Q or E, four ultimates for R), every number (`ABIL`, panel: Abilities), the casts (`CAST`), cooldowns per hunter (`h.abil`), the three pips over a hunter's health bar and the three icons at the bottom of the screen (`ABIL.pips`, `ABIL.bar`). One kit for the device, kept in `archer-abilities`. Rules: a cast is instant and does not break a draw, no cast mid-roll (a press is buffered), a perfect arrow that lands shortens running cooldowns, area effects ignore guard, an ability changed mid-fight starts on cooldown, locked in the warm-up. Devices send `ability1` to `ability3`. A new ability is an entry in `POOL`, its numbers in `ABIL`, its cast in `CAST`, a scene in `tools/abilities.mjs` and a line for any new sound in `tools/sound.mjs`. One of each kind of effect mesh exists hidden from the start so `src/prewarm.js` builds its shader behind the opening veil; a new kind of effect material needs its hidden one there too. Creatures expose `interrupt()` (their wind-up is called off by a pin or a gust); a new creature with a wind-up should have one |
| `src/skillbook.js` | The skill book (K, the Abilities line of the pause menu, R3 from the pause menu on a controller, or its touch button): three slots and a card per ability; click a card to put it on the chosen slot, or press Q, E or R over a card. Pauses the run. All plain buttons, so every device works. While it is open no key reaches the game |
| `src/settings.js`, `src/settings.css` | Settings: one page of the pause menu. Rows are registered (`settings.add`: a range, a switch or an action; kept in `archer-settings`), so each module brings its own options. Built in: volume, screen shake (`OPTIONS.shake`), full screen, teammate chat, play the warm-up again. Every control is a plain button, so the mouse, touch, Tab and the controller's highlight all work with no code per device |
| `src/flow.js`, `src/store.js` | First-run warm-up (five steps: move, shoot, full draw, roll, then a straw target that guards its front and opens from behind) and one-time hints, safe localStorage wrapper. A creature with an `opens(side)` function is guarded by its own rule (`isOpen` in main.js asks it first) |
| `src/opening.js`, `src/opening.css` | The first and the last ten seconds. Title shot, fade from black, camera settle into the play view, HUD arriving in stages. The ending shot: when the run ends the camera moves in low on the hunter who fell last (left third, as on the title), the world runs slow (`opening.pace`), creatures keep a ring off the bodies (`opening.standBack`), health bars and damage numbers leave, and the end card arrives a moment later on the right (`opening.cardDelay`; `body.ending` rules in opening.css). `opening.replay(reset)` cuts to black and shows the title again (the quiet "Back to title" line on the end card). Values in `OPENING` (panel: Title shot, Ending shot). Presentation only; all of it is skipped under `?test` and the other tool hooks, where the end card keeps its short 450 ms beat |
| `src/prewarm.js` | Smooth first frames: one frame drawn behind the opening's black veil with everything shown (hidden bars, the party, one of each creature, a thorn, both practice targets, nothing culled), so every shader and model is built before the player sees anything. A new kind of creature is covered through `ENEMY_TYPES`; anything else that first appears mid-play (a new effect mesh with its own material) should be added to `guests`. Runs with the title; `?warm=1` forces it, `?warm=0` turns it off |
| `src/heropop.js` | The hunter's light: within a few metres of each hunter the cloud shadow and the forest's painted shade are lifted and the ground is a touch brighter (two uniforms and four lines in the composite shader of `src/post.js`), and hunters take no cast shade, as creatures do. It keeps the figure the player steers from being the darkest thing on screen. Values in `HERO` (panel: Hunter's light) |
| `tools/smoke.mjs` | The smoke check |
| `tools/perf.mjs` | Draw-call and triangle report, optional budget limits |
| `tools/mechanics.mjs` | Scripted check per combat mechanic |
| `tools/trial.mjs` | Full-run check: level one to the trial's clear, and the bird comes |
| `tools/worlds.mjs` | Worlds check: the flight, the world swap, the chop objective, levels 11 to 21, restart and the end card out there |
| `tools/layout.mjs` | Checks the layout rules, scores the cover for the plays it offers and draws it top-down (no browser needed for the numbers) |
| `tools/launch.mjs` | Launch check: a fresh visit without test hooks reaches level 1 |
| `tools/firstlook.mjs` | First look (`npm run firstlook`, run by hand): a storyboard of what a new player sees, as pictures and one sheet |
| `tools/touch.mjs` | Touch check: real multi-touch on an emulated phone; `--shot file.png` saves a picture |
| `tools/gamepad.mjs` | Controller check: a simulated pad through the real Gamepad API path |
| `tools/coop.mjs` | Two-hunter check: one scripted scenario per co-op rule, the whole trial with two hunters, and both riding the bird to level 11 |
| `tools/warmup.mjs` | Warm-up check: the five first-run steps through real input, and Enter as skip |
| `tools/settings.mjs` | Settings check: every row applies and persists; mouse, controller and phone |
| `tools/pause.mjs` | Pause menu check: lines, pages, the trial ladder, arrow keys, controller and phone; `--shots <dir>` saves pictures |
| `tools/sound.mjs` | Sound check: offline renders of every cue and music mood, measured; the live mood follows the game; `--clips <dir>` writes files to listen to |
| `tools/samelook.mjs` | Same-look check (`npm run samelook`, run by hand): the render path in use (`?fast=0`) against the experimental one (`?fast=1`) on seven staged views, pixel by pixel |
| `tools/rules.mjs` | Trial rules check: each difficulty rule, turned by hand, with the AI teammates on |
| `tools/mood.mjs` | Mood check: the hour, the hush and the calm follow the run through the whole trial |
| `tools/ink.mjs` | Ink check: parts of simple shapes, and the share of ink on a staged still |
| `tools/outlines.mjs` | Outline stills (`npm run outlines`, run by hand): staged views with two ink settings, cut into side-by-side close-ups |
| `share/`, `tools/share.mjs` | What a shared link and a phone's home screen show: `share/og.jpg` (the title shot at 1200 x 630, named in the `og:` tags of `index.html` by the live site's full address) and `share/icon-180.png`. `vite.config.js` copies the folder into the build unchanged, so the address also works when the raw source is served. `npm run share` renders the picture again; do it when the title or the hunter's look changes |
| `tools/opening.mjs` | Opening check (`npm run opening`, about a minute, run by hand): title, begin, staged HUD, restart, that no shader is built between the title and the first creature, the ending shot (camera in, creatures off the body, the card a moment later, restart hands the camera back) and the way back to the title, from the end card and from the pause menu's last line |
| `tools/abilities.mjs` | Ability check: a staged scene per ability, the shared and choosing rules, the real keys, the skill book, the end card |
| `tools/heroes.mjs` | Hero motion check: the six party heroes' rig, actions and their moments, falling and getting up |
| `tools/bots.mjs` | Seeded bots that play the trial and report balance numbers |
| `tools/wallpaper.mjs`, `tools/wallpaper-shots.mjs` | Showcase stills at 3840 x 2160 and 2560 x 1440 through `?capture=1`: a free camera (pitch, yaw, zoom, look point), near trees hidden for low angles, fireflies kept at their in-game size, the real post chain (rim shade, clouds, bars). `node tools/wallpaper.mjs <devUrl> <outDir> [shot,...]`, `DRAFT=1` for quick 1080p drafts. Shots are data in wallpaper-shots.mjs |
| `tools/playtest.mjs`, `tools/shots.mjs` | Longer bot run with a screenshot, style renders |

URL hooks: `?test=1` exposes `window.__sim(seconds)`, `?shot=1&zoom=N` stages a still,
`?hud=0` hides the HUD, `?fog=0` turns the fog of war off and `?sight=N` sets its radius
in metres, `?atmo=cloudShade:0` removes cloud shadows (use both for clean model stills),
`?hour=0` to `?hour=1` holds a time of day (0 morning, 0.36 midday, 0.68 afternoon, 1 dusk; a still shows
the morning unless told otherwise), `?mood=0` turns the day, hush and calm off, and on a still `?hush=1` stages the
hush before a guardian, `?hush=2` the dark while it lives and `?calm=1` the calm after a wave,
`?touch=1` forces the touch controls and phone settings on and `?touch=0` off,
`?quality=mobile` or `?quality=high` forces a render preset,
`?fast=1` turns on the shadow experiments in src/shadows.js and `?fast=fold:1` or
`?fast=cover:1,once:1` single ones (off by default), `?fast=cover:1,once:1,show:1` paints
black where the soft-shadow samples are still paid, `?gpu=1` shows milliseconds per render pass,
`?title=0` skips the title shot, `?title=1` forces it and `?title=hold` freezes it for a
still, `?warm=1` forces the shader warm-up frame (src/prewarm.js) and `?warm=0` turns it off, `?coop=1` starts with a second hunter (no controller needed; nothing drives it),
`?music=hearth`, `?music=still` or `?music=drums` picks the music style, `?ink=0` draws the old outlines, `?ink=width:3,crease:40` overrides ink values, `?ink=show:1` paints each part in its own color and `?ink=show:2` shows the ink alone, `?rules=hurt:1,allyHeal:1` overrides the trial's difficulty rules under `?test=1`,
`?wave=N` starts a practice run at level N (any level, so `?wave=20` is the tree's last
cut) and `?world=N` at the first level of world N (`?world=2` is the elder tree),
`?bird=owl`, `?bird=jay` or `?bird=wren` picks the bird's look. There is one art style (toon); the old `?style` switch is gone.

## Cloud workspace notes

- Playwright and Chromium are preinstalled in Claude cloud sessions. Do not add
  Playwright to `package.json`.
- Asset sites (kenney.nl, opengameart.org, freesound.org) and CDNs are not reachable
  from the cloud workspace. GitHub and npm are.
- Headless runs use software rendering, so frame rate measured there means nothing.
