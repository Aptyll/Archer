// What the game sounds like from moment to moment. This module reads the game's state
// and tells the music and the sound effects what is going on, so the loop in main.js
// only calls `frame` and `step`:
//
//   - the music's mood and intensity (calm between waves and behind the title, combat
//     while a wave lives, guardian, win, lose) and the stingers at the joins;
//   - creature tells: it watches every creature and plays its warning sound the moment
//     a wind-up begins, so creature code needs no sound calls of its own. A new creature
//     gets a tell by adding a line to `tellOf`;
//   - where a sound is on screen (`sfx.locate`), for panning and distance;
//   - birds between fights, a muffled band behind a menu, clicks on buttons.
import * as THREE from 'three';
import { SOUND } from './audio.js';
import { MUSIC, STYLES } from './music.js';
import { COMBAT } from './combat.js';

// [sound, seconds of wind-up] when this creature has just begun a tell, else null.
function tellOf(e) {
  switch (e.typeId) {
    case 'golem':
      return e.slam > 0 ? ['golem', 0.75] : null;
    case 'spitter':
      return e.wind > 0 ? ['spitter', 0.55] : null;
    case 'boar':
      return e.state === 'paw' ? ['boar', 0.6] : null;
    case 'beetle':
      return e.state === 'wind' ? ['beetle', 0.45] : null;
    case 'gloop':
      return e.state === 'wind' ? ['big', 0.5] : null;
    case 'mossback':
      return e.state === 'roots' || e.state === 'boulder' ? ['big', 0.7] : null;
    case 'widow':
      return e.state === 'rear' ? ['spitter', 0.55] : e.state === 'bite-wind' ? ['beetle', 0.4] : null;
    case 'ironbark':
      return e.state === 'sweep' ? ['big', 0.75] : e.state === 'slam' ? ['big', 0.9] : null;
    default:
      // Slimes of every kind: the crouch before a lunge.
      return e.lunge && e.lunge.phase === 0 ? ['slime', COMBAT.lungeTell] : null;
  }
}

export function createSoundscape({ sfx, music, state, enemies, hunters, camera, isTitle, isMenu, chestOpen, settings }) {
  const v = new THREE.Vector3();
  sfx.locate = (pos) => {
    v.set(pos.x, pos.y || 0, pos.z).project(camera);
    let d = Infinity;
    for (const h of hunters) d = Math.min(d, Math.hypot(h.pos.x - pos.x, h.pos.z - pos.z));
    return { pan: Math.max(-1, Math.min(1, v.x || 0)), gain: 1 / (1 + (d / 16) * (d / 16)) };
  };

  // Settings screen: Music and Effects sit under the overall Volume. Their values are
  // kept by src/audio.js (`archer-mix`), so the rows read and write them there.
  for (const [id, label, bus] of [['music', 'Music', 'music'], ['effects', 'Effects', 'sfx']]) {
    settings?.add({
      id, group: 'Sound', label, type: 'range',
      get: () => Math.round(sfx.getBus(bus) * 10) * 10,
      set: (v) => sfx.setBus(bus, v / 100),
      format: (v) => (v ? `${v}%` : 'Off'),
    });
  }

  let mood = 'calm';
  let wasBoss = false;
  let bossDownT = 9;
  let birdT = 3;
  let wasPaused = false;
  let wasChest = false;

  // Once per rendered frame, in every screen.
  function frame(dt) {
    if (!sfx.ready()) return;
    music.start();
    const title = isTitle();
    const menu = isMenu();
    let boss = false;
    let alive = 0;
    for (const e of enemies) {
      if (e.practice || e.dead || e.dying >= 0) continue;
      alive++;
      if (e.guardian) boss = true;
    }
    const fight = !state.over && !title && state.phase === 'fight' && state.wave > 0 && (alive > 0 || state.toSpawn > 0);
    const next = title ? 'calm' : state.phase === 'travel' ? 'win' : state.over ? 'lose' : boss ? 'guardian' : fight ? 'combat' : 'calm';
    bossDownT += dt;
    if (wasBoss && !boss && !state.over) {
      music.sting('guardianDown');
      sfx.duck(4, 0.8, 0.6);
      bossDownT = 0;
    }
    wasBoss = boss;
    if (next !== mood) {
      if (next === 'guardian') music.sting('guardian');
      else if (next === 'combat' && mood === 'calm') music.sting('waveStart');
      else if (next === 'calm' && (mood === 'combat' || mood === 'guardian') && bossDownT > 2) music.sting('waveClear');
      else if (next === 'win' || next === 'lose') music.sting(next);
      mood = next;
      music.setMood(mood);
    }
    music.setIntensity(Math.min(1, 0.2 + alive * 0.07 + state.wave * 0.035));
    music.setLevel(title ? MUSIC.title : 1);
    sfx.muffle(menu);

    if (state.paused !== wasPaused) {
      wasPaused = state.paused;
      sfx.ui(wasPaused ? 'open' : 'close');
    }
    const chest = chestOpen();
    if (chest && !wasChest) sfx.chest();
    wasChest = chest;

    // Birds answer each other while nothing is hunting you.
    if (mood === 'calm' && !menu && SOUND.ambience > 0) {
      birdT -= dt;
      if (birdT <= 0) {
        birdT = 2.5 + Math.random() * 5;
        sfx.bird(Math.random() * 1.6 - 0.8);
      }
    }
  }

  // Once per simulation step: creature tells.
  function step() {
    for (const e of enemies) {
      if (e.dead || e.dying >= 0 || e.spawn < 1) {
        e.tellSnd = null;
        continue;
      }
      const tell = tellOf(e);
      const key = tell ? `${tell[0]}:${e.state || ''}` : null;
      if (key && key !== e.tellSnd) sfx.tell(tell[0], e.pos, tell[1]);
      e.tellSnd = key;
    }
  }

  // Buttons: a tick when the pointer reaches one, a click when it is pressed.
  // The touch controls are buttons too, but they play the game; they make no menu sound.
  const menuButton = (ev) => {
    const b = ev.target.closest?.('button');
    return b && !b.closest('#touch') ? b : null;
  };
  let over = null;
  document.addEventListener('pointerover', (ev) => {
    const b = menuButton(ev);
    if (b && b !== over && ev.pointerType === 'mouse') sfx.ui('move');
    over = b;
  });
  document.addEventListener('click', (ev) => menuButton(ev) && sfx.ui('click'));

  return {
    frame,
    step,
    get mood() {
      return mood;
    },
    // Tuning panel folder (Sound): levels, the music style, and a button per cue.
    gui(root) {
      const f = root.addFolder('Sound');
      const push = () => sfx.applyTune();
      f.add(SOUND, 'music', 0, 1, 0.01).name('music volume').onChange(push);
      f.add(SOUND, 'sfx', 0, 1, 0.01).name('effects volume').onChange(push);
      f.add(MUSIC, 'style', Object.fromEntries(Object.entries(STYLES).map(([id, s]) => [s.name, id]))).name('music style').onChange((id) => music.setStyle(id));
      f.add(MUSIC, 'level', 0, 2, 0.01).name('band level').onChange(() => music.applyMix(sfx.ctx?.currentTime || 0));
      f.add(MUSIC, 'title', 0, 1, 0.01).name('level behind title');
      f.add(SOUND, 'duck', 0, 2, 0.05).name('ducking');
      f.add(SOUND, 'reverb', 0, 2, 0.05).name('echo').onChange(push);
      f.add(SOUND, 'tells', 0, 2, 0.05).name('creature tells');
      f.add(SOUND, 'ambience', 0, 2, 0.05).name('birds');
      f.add(SOUND, 'panWidth', 0, 1, 0.05).name('stereo width');
      const play = f.addFolder('Play a sound');
      const cues = {
        'bow: tap': () => sfx.release(0.2, false),
        'bow: half draw': () => sfx.release(0.6, false),
        'bow: full draw': () => sfx.release(1, false),
        'bow: perfect': () => sfx.release(1, true),
        'hit': () => sfx.hit(''),
        'hit: full draw': () => sfx.hit('crit'),
        'hit: perfect': () => sfx.hit('perfect'),
        'hit: weak point': () => sfx.hit('weak'),
        'hit: guard chip': () => sfx.hit('block'),
        'hit: opening': () => sfx.hit('crit', { open: true }),
        'hit: shell deflect': () => sfx.hit('deflect'),
        'kill: slime': () => sfx.pop(0.4),
        'kill: big': () => sfx.pop(1.2),
        'tell: slime': () => sfx.tell('slime', null, COMBAT.lungeTell),
        'tell: golem': () => sfx.tell('golem', null, 0.75),
        'tell: spitter': () => sfx.tell('spitter', null, 0.55),
        'tell: boar': () => sfx.tell('boar', null, 0.6),
        'tell: beetle': () => sfx.tell('beetle', null, 0.45),
        'tell: guardian': () => sfx.tell('big', null, 0.8),
        'slam': () => sfx.slam(),
        'hunter hurt': () => sfx.hurt(),
        'hunter down': () => sfx.down(),
        'revive': () => sfx.revive(),
        'chest': () => sfx.chest(),
        'loot: common': () => sfx.loot(0),
        'loot: legendary': () => sfx.loot(3),
        'music: wave start': () => music.sting('waveStart'),
        'music: wave clear': () => music.sting('waveClear'),
        'music: guardian': () => music.sting('guardian'),
        'music: guardian down': () => music.sting('guardianDown'),
      };
      for (const k in cues) play.add(cues, k);
      play.close();
      f.close();
    },
  };
}
