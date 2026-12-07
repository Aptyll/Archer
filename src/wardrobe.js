import * as THREE from 'three';
import { createArcher } from './archer.js';
import { rangerMaterials, buildHead, buildBow, paintCape, cutLength, CAPE } from './ranger-parts.js';
import {
  CATEGORIES, CATALOG, DEFAULT_LOADOUT, findItem, getLoadout, getSlots, setPiece, setLoadout, setActiveSlot,
  randomLoadout, resolvePreview, isUnlocked, unlockText, getProgress, onLoadoutChange,
} from './loadout.js';
import { pauseMenu } from './pausemenu.js';

// The wardrobe: a full-screen customization screen laid out for mouse and keyboard.
//   left   : every slot of the loadout with its current piece, saved loadouts
//   center : the ranger on a turntable, rendered with the game's own pipeline
//   right  : the pieces for the selected slot, with real previews
// It shares the game's renderer, so what you see here is what you get in the glade.

const LOCK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor"/></svg>';
const CHECK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const POSES = [
  { id: 'idle', label: 'Idle' },
  { id: 'draw', label: 'Draw' },
  { id: 'run', label: 'Run' },
];
const LEFT_W = 316;
const RIGHT_W = 372;

export function createWardrobe({ renderer, post, S, onOpen = () => {}, onClose = () => {} }) {
  const P = S.palette;
  // The stylesheet travels with the module, so the page markup stays untouched.
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('./wardrobe.css', import.meta.url).href;
  document.head.appendChild(css);
  const el = document.createElement('div');
  el.id = 'wardrobe';
  el.className = 'hidden';
  el.innerHTML = `
    <aside class="wd-panel wd-left plaque">
      <header>
        <div>
          <div class="wd-eyebrow">The Exile</div>
          <h1>Wardrobe</h1>
        </div>
      </header>
      <nav id="wd-cats"></nav>
      <footer>
        <div class="wd-row">
          <span class="wd-lbl">Loadout</span>
          <div class="wd-slots" id="wd-slots"></div>
        </div>
        <div class="wd-row wd-actions">
          <button id="wd-random">Randomize <kbd>R</kbd></button>
          <button id="wd-reset">Reset</button>
        </div>
      </footer>
    </aside>

    <aside class="wd-panel wd-right plaque">
      <header>
        <div>
          <div class="wd-eyebrow" id="wd-group"></div>
          <h2 id="wd-cat"></h2>
        </div>
        <span class="wd-count" id="wd-count"></span>
      </header>
      <div class="wd-grid" id="wd-grid"></div>
      <div class="wd-detail">
        <div class="wd-name" id="wd-name"></div>
        <div class="wd-lore" id="wd-lore"></div>
        <div class="wd-source" id="wd-source"></div>
      </div>
      <footer>
        <button id="wd-done" class="primary">Done <kbd>Esc</kbd></button>
      </footer>
    </aside>

    <div class="wd-stage">
      <div class="wd-poses" id="wd-poses"></div>
      <button id="wd-arena" title="See the ranger at true in-game size">Arena view <kbd>V</kbd></button>
      <div class="wd-hint">Drag to turn<span></span>Scroll to zoom<span></span><kbd>W</kbd><kbd>S</kbd> slot<span></span><kbd>A</kbd><kbd>D</kbd> piece</div>
    </div>
  `;
  document.body.appendChild(el);
  const $ = (id) => el.querySelector('#' + id);

  // ---- Scene -----------------------------------------------------------------
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#101c18');
  scene.add(new THREE.HemisphereLight(...S.hemi));
  const sun = new THREE.DirectionalLight(S.sun[0], S.sun[1]);
  sun.position.set(-0.55, 1, 0.75).normalize().multiplyScalar(20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -4;
  sc.right = sc.top = 4;
  sc.near = 1;
  sc.far = 50;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);

  // A small piece of the glade to stand on, so every dye is judged against the forest.
  const stage = new THREE.Group();
  const m = (c) => S.material(c);
  const mound = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.25, 0.5, 48), m(P.floor2));
  mound.position.y = -0.25;
  const top = new THREE.Mesh(new THREE.CircleGeometry(2.05, 48), m(P.grass));
  top.rotation.x = -Math.PI / 2;
  top.position.y = 0.002;
  const path = new THREE.Mesh(new THREE.CircleGeometry(0.95, 36), m(P.dirt));
  path.rotation.x = -Math.PI / 2;
  path.position.y = 0.006;
  stage.add(mound, top, path);
  const tuft = (x, z, s) => {
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Mesh(new THREE.ConeGeometry(0.035 * s, 0.24 * s, 4), m(P.leaf));
      b.position.set(x + (i - 1) * 0.06 * s, 0.11 * s, z + (i % 2) * 0.04);
      b.rotation.z = (i - 1) * -0.35;
      stage.add(b);
    }
  };
  [[-1.5, -0.6, 1.2], [1.35, -1.0, 1], [1.7, 0.4, 0.9], [-1.1, -1.5, 1.1], [-1.75, 0.5, 0.8], [0.6, -1.75, 1]].forEach((t) => tuft(...t));
  const mush = (x, z, s) => {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05 * s, 0.065 * s, 0.16 * s, 8), m(P.mushStem));
    stem.position.set(x, 0.08 * s, z);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.15 * s, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), m(P.mushCap));
    cap.position.set(x, 0.14 * s, z);
    cap.scale.y = 0.8;
    stage.add(stem, cap);
  };
  mush(-1.35, -1.05, 1.3);
  mush(-1.62, -0.78, 0.8);
  mush(1.5, -0.55, 1);
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3, 0), m(P.rock));
  rock.position.set(1.25, 0.12, -1.3);
  rock.scale.set(1.2, 0.7, 1);
  stage.add(rock);
  stage.traverse((o) => o.isMesh && ((o.receiveShadow = true), (o.castShadow = o !== top && o !== path && o !== mound)));
  scene.add(stage);
  // Arena view swaps the mound for open glade floor at the game's exact framing.
  const field = new THREE.Mesh(new THREE.CircleGeometry(40, 8), m(P.grass));
  field.rotation.x = -Math.PI / 2;
  field.position.y = 0.001;
  field.receiveShadow = true;
  field.visible = false;
  scene.add(field);

  const preview = createArcher(S, null, resolvePreview(getLoadout()));
  scene.add(preview.root);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const view = { yaw: 0.55, pitch: 0.2, zoom: 1.42, arena: false, pose: 'idle', spin: 0 };
  const cur = { yaw: 0.55, pitch: 0.2, zoom: 1.42 };

  function frameCamera() {
    const w = innerWidth;
    const h = innerHeight;
    const half = view.arena ? 9.5 : cur.zoom;
    const upp = (2 * half) / h; // world units per pixel
    const shift = view.arena ? 0 : ((LEFT_W - RIGHT_W) / 2) * upp;
    camera.left = -half * (w / h) - shift;
    camera.right = half * (w / h) - shift;
    camera.top = half;
    camera.bottom = -half;
    camera.updateProjectionMatrix();
    const pitch = view.arena ? THREE.MathUtils.degToRad(55) : cur.pitch;
    const ty = view.arena ? 0 : THREE.MathUtils.clamp(0.82 + (1.42 - cur.zoom) * 0.62, 0.82, 1.32);
    camera.position.set(0, ty + Math.sin(pitch) * 30, Math.cos(pitch) * 30);
    camera.lookAt(0, ty, 0);
  }

  // ---- State ---------------------------------------------------------------
  let active = false;
  let cat = CATEGORIES[0].id;
  let hover = null; // { cat, id } while previewing a piece under the cursor
  let shownKey = '';
  let time = 0;
  let poseT = 0;
  let framesShown = 0;
  const air = new THREE.Vector3();

  const shownLook = () => {
    const l = getLoadout();
    if (hover) l[hover.cat] = hover.id;
    return l;
  };
  function syncPreview() {
    const l = shownLook();
    const key = JSON.stringify(l);
    if (key === shownKey) return;
    shownKey = key;
    preview.setLoadout(resolvePreview(l));
  }

  // ---- Thumbnails: real renders of each hood and bow in the current colors -------
  const thumbRT = new THREE.WebGLRenderTarget(168, 168, { samples: 4 });
  const thumbScene = new THREE.Scene();
  thumbScene.add(new THREE.HemisphereLight(...S.hemi));
  const tl = new THREE.DirectionalLight(S.sun[0], S.sun[1]);
  tl.position.set(-0.5, 1, 0.9);
  thumbScene.add(tl);
  const thumbCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  const pixels = new Uint8Array(168 * 168 * 4);
  const toSRGB = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    toSRGB[i] = Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055) * 255);
  }
  function renderThumb(canvas, object, half, center, yaw = 0.5, pitch = 0.25) {
    const mats = object.userData.mats;
    thumbScene.add(object);
    thumbCam.left = thumbCam.bottom = -half;
    thumbCam.right = thumbCam.top = half;
    thumbCam.updateProjectionMatrix();
    thumbCam.position.set(center[0] + Math.sin(yaw) * Math.cos(pitch) * 8, center[1] + Math.sin(pitch) * 8, center[2] + Math.cos(yaw) * Math.cos(pitch) * 8);
    thumbCam.lookAt(center[0], center[1], center[2]);
    const prevRT = renderer.getRenderTarget();
    const prevColor = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(thumbRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(thumbScene, thumbCam);
    renderer.readRenderTargetPixels(thumbRT, 0, 0, 168, 168, pixels);
    renderer.setRenderTarget(prevRT);
    renderer.setClearColor(prevColor, prevAlpha);
    thumbScene.remove(object);
    object.traverse((o) => o.isMesh && o.geometry.dispose());
    if (mats) mats.dispose();
    const c = canvas.getContext('2d');
    const img = c.createImageData(168, 168);
    for (let y = 0; y < 168; y++) {
      for (let x = 0; x < 168; x++) {
        const s = ((167 - y) * 168 + x) * 4;
        const d = (y * 168 + x) * 4;
        img.data[d] = toSRGB[pixels[s]];
        img.data[d + 1] = toSRGB[pixels[s + 1]];
        img.data[d + 2] = toSRGB[pixels[s + 2]];
        img.data[d + 3] = pixels[s + 3];
      }
    }
    c.putImageData(img, 0, 0);
  }
  function modelThumb(canvas, c, id) {
    const look = resolvePreview({ ...getLoadout(), [c]: id });
    const mats = rangerMaterials(S);
    let obj;
    if (c === 'hood') {
      obj = buildHead(S, mats, look);
      obj.userData.mats = mats;
      renderThumb(canvas, obj, 0.47, [0, 0.09, -0.08], 0.7, 0.2);
    } else {
      obj = buildBow(S, mats, look).group;
      obj.rotation.z = -0.5;
      obj.userData.mats = mats;
      renderThumb(canvas, obj, 0.62, [0, 0, -0.1], -1.25, 0.1);
    }
  }
  // Cape cuts and patterns are painted flat, exactly as the cloth is painted.
  const cloth = document.createElement('canvas');
  cloth.width = 128;
  cloth.height = 256;
  function clothThumb(canvas, c, id) {
    const look = resolvePreview({ ...getLoadout(), [c]: id });
    paintCape(cloth, look);
    const g = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    g.clearRect(0, 0, W, H);
    const x0 = W * 0.5;
    const y0 = H * 0.07;
    const len = H * 0.86;
    const halfTop = W * 0.21;
    const halfBot = W * 0.38;
    g.save();
    g.beginPath();
    g.moveTo(x0 - halfTop, y0);
    g.lineTo(x0 + halfTop, y0);
    for (let i = CAPE.cols - 1; i >= 0; i--) {
      const u = i / (CAPE.cols - 1);
      const l = cutLength(look.cut, u);
      const half = halfTop + (halfBot - halfTop) * Math.pow(l, 0.8);
      g.lineTo(x0 + (u * 2 - 1) * half, y0 + l * len);
    }
    g.closePath();
    g.clip();
    // Draw in strips so the cloth widens toward the hem like the real cape.
    const strips = 32;
    for (let i = 0; i < strips; i++) {
      const v = i / strips;
      const half = halfTop + (halfBot - halfTop) * Math.pow(v, 0.8);
      g.drawImage(cloth, 0, v * cloth.height, cloth.width, cloth.height / strips + 1, x0 - half, y0 + v * len, half * 2, len / strips + 1);
    }
    g.restore();
  }

  // ---- UI --------------------------------------------------------------------
  const catsEl = $('wd-cats');
  const gridEl = $('wd-grid');
  let lastGroup = '';
  for (const c of CATEGORIES) {
    if (c.group !== lastGroup) {
      const h = document.createElement('div');
      h.className = 'wd-grouphead';
      h.textContent = c.group;
      catsEl.appendChild(h);
      lastGroup = c.group;
    }
    const b = document.createElement('button');
    b.className = 'wd-cat';
    b.dataset.cat = c.id;
    b.innerHTML = `<span class="wd-catname">${c.label}</span><span class="wd-catval"></span><i class="wd-chip"></i>`;
    b.addEventListener('click', () => selectCat(c.id));
    catsEl.appendChild(b);
  }
  const posesEl = $('wd-poses');
  for (const p of POSES) {
    const b = document.createElement('button');
    b.textContent = p.label;
    b.dataset.pose = p.id;
    b.addEventListener('click', () => setPose(p.id));
    posesEl.appendChild(b);
  }
  const slotsEl = $('wd-slots');
  ['I', 'II', 'III'].forEach((n, i) => {
    const b = document.createElement('button');
    b.innerHTML = `${n}<kbd>${i + 1}</kbd>`;
    b.addEventListener('click', () => setActiveSlot(i));
    slotsEl.appendChild(b);
  });
  $('wd-random').addEventListener('click', () => setLoadout(randomLoadout()));
  $('wd-reset').addEventListener('click', () => setLoadout({ ...DEFAULT_LOADOUT }));
  $('wd-done').addEventListener('click', () => close());
  $('wd-arena').addEventListener('click', () => setArena(!view.arena));

  function setPose(id) {
    view.pose = id;
    poseT = 0;
    preview.setDraw(0, false);
    posesEl.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.pose === id));
  }
  function setArena(on) {
    view.arena = on;
    stage.visible = !on;
    field.visible = on;
    scene.background.set(on ? P.grass : '#101c18');
    el.classList.toggle('arena', on);
    $('wd-arena').classList.toggle('active', on);
  }

  function refreshCats() {
    const l = getLoadout();
    catsEl.querySelectorAll('.wd-cat').forEach((b) => {
      const item = findItem(b.dataset.cat, l[b.dataset.cat]);
      b.classList.toggle('active', b.dataset.cat === cat);
      b.querySelector('.wd-catval').textContent = item.name;
      const chip = b.querySelector('.wd-chip');
      chip.style.background = item.color || 'transparent';
      chip.classList.toggle('none', !item.color);
    });
    const s = getSlots();
    slotsEl.querySelectorAll('button').forEach((b, i) => b.classList.toggle('active', i === s.active));
  }

  function showDetail(item) {
    const equipped = getLoadout()[cat] === item.id;
    $('wd-name').textContent = item.name;
    $('wd-lore').textContent = item.lore || '';
    const src = $('wd-source');
    if (isUnlocked(item)) {
      src.className = 'wd-source' + (equipped ? ' on' : '');
      src.innerHTML = equipped ? `${CHECK}<span>Equipped</span>` : `<span>${item.unlock ? 'Trial reward, unlocked' : 'Starter piece'}</span>`;
    } else {
      src.className = 'wd-source locked';
      src.innerHTML = `${LOCK}<span>${unlockText(item)}</span><em>Best so far: level ${getProgress().bestWave}</em>`;
    }
  }

  function buildGrid() {
    const def = CATEGORIES.find((c) => c.id === cat);
    const items = CATALOG[cat];
    const l = getLoadout();
    $('wd-group').textContent = def.group;
    $('wd-cat').textContent = def.label;
    $('wd-count').textContent = `${items.filter(isUnlocked).length} / ${items.length} owned`;
    gridEl.className = 'wd-grid ' + (def.kind === 'color' ? 'colors' : 'models');
    gridEl.replaceChildren();
    for (const item of items) {
      const b = document.createElement('button');
      b.className = 'wd-tile';
      b.dataset.id = item.id;
      const open = isUnlocked(item);
      b.classList.toggle('locked', !open);
      b.classList.toggle('active', l[cat] === item.id);
      let art;
      if (def.kind === 'color') {
        art = document.createElement('i');
        art.className = 'wd-swatch';
        art.style.setProperty('--c', item.color);
      } else {
        art = document.createElement('canvas');
        art.className = 'wd-thumb';
        if (cat === 'hood' || cat === 'bow') {
          art.width = art.height = 168;
          modelThumb(art, cat, item.id);
        } else {
          art.width = 120;
          art.height = 168;
          clothThumb(art, cat, item.id);
        }
      }
      const name = document.createElement('span');
      name.className = 'wd-tilename';
      name.textContent = item.name;
      b.append(art, name);
      const badge = document.createElement('b');
      badge.className = 'wd-badge';
      badge.innerHTML = open ? CHECK : LOCK;
      b.appendChild(badge);
      b.addEventListener('pointerenter', () => {
        hover = { cat, id: item.id };
        showDetail(item);
        syncPreview();
      });
      b.addEventListener('pointerleave', () => {
        if (hover && hover.id === item.id) hover = null;
        showDetail(findItem(cat, getLoadout()[cat]));
        syncPreview();
      });
      b.addEventListener('click', () => {
        if (!setPiece(cat, item.id)) {
          b.classList.remove('deny');
          void b.offsetWidth;
          b.classList.add('deny');
        }
      });
      gridEl.appendChild(b);
    }
    showDetail(findItem(cat, l[cat]));
  }

  function selectCat(id) {
    cat = id;
    hover = null;
    refreshCats();
    buildGrid();
    syncPreview();
    // Turn the ranger so the selected slot faces the camera.
    const back = id === 'pattern' || id === 'cut';
    view.yaw = back ? Math.PI - 0.5 : id === 'bow' ? 0.9 : 0.55;
    if (id === 'hood' || id === 'skin') view.zoom = Math.min(view.zoom, 1.0);
    else view.zoom = Math.max(view.zoom, 1.42);
  }

  function step(dCat, dItem) {
    if (dCat) {
      const i = CATEGORIES.findIndex((c) => c.id === cat);
      selectCat(CATEGORIES[(i + dCat + CATEGORIES.length) % CATEGORIES.length].id);
    }
    if (dItem) {
      const items = CATALOG[cat].filter(isUnlocked);
      const i = items.findIndex((it) => it.id === getLoadout()[cat]);
      setPiece(cat, items[(i + dItem + items.length) % items.length].id);
    }
  }

  onLoadoutChange(() => {
    if (!active) return;
    refreshCats();
    buildGrid();
    syncPreview();
  });

  // ---- Input -----------------------------------------------------------------
  let drag = null;
  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', (e) => {
    if (!active) return;
    drag = { x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!active || !drag) return;
    view.yaw = drag.yaw + (e.clientX - drag.x) * 0.012;
    view.pitch = THREE.MathUtils.clamp(drag.pitch + (e.clientY - drag.y) * 0.006, 0.02, 0.95);
  });
  const endDrag = () => (drag = null);
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!active) return;
      e.preventDefault();
      view.zoom = THREE.MathUtils.clamp(view.zoom * Math.exp(e.deltaY * 0.0012), 0.62, 2.3);
    },
    { passive: false }
  );

  // Capture phase: while the wardrobe is open, no key reaches the game.
  addEventListener(
    'keydown',
    (e) => {
      const k = e.key.toLowerCase();
      if (!active) {
        if (k === 'c' && !e.repeat && !e.ctrlKey && !e.metaKey) {
          e.stopImmediatePropagation();
          open();
        }
        return;
      }
      e.stopImmediatePropagation();
      if (k === 'escape' || k === 'c' || k === 'enter') close();
      else if (k === 'w' || k === 'arrowup') step(-1, 0);
      else if (k === 's' || k === 'arrowdown' || k === 'tab') step(1, 0);
      else if (k === 'a' || k === 'arrowleft') step(0, -1);
      else if (k === 'd' || k === 'arrowright') step(0, 1);
      else if (k === 'r') setLoadout(randomLoadout());
      else if (k === 'v') setArena(!view.arena);
      else if (k === ' ') setPose(POSES[(POSES.findIndex((p) => p.id === view.pose) + 1) % POSES.length].id);
      else if (['1', '2', '3'].includes(k)) setActiveSlot(+k - 1);
      else return;
      e.preventDefault();
    },
    true
  );

  function open(startCat) {
    if (active) return;
    active = true;
    onOpen();
    document.body.classList.add('wardrobe-open');
    el.classList.remove('hidden');
    framesShown = 0;
    shownKey = '';
    hover = null;
    setPose(view.pose);
    // ?wardrobe=1 (or any unknown name) opens on the last category instead of throwing.
    selectCat(CATEGORIES.some((c) => c.id === startCat) ? startCat : cat);
  }
  function close() {
    if (!active) return;
    active = false;
    drag = null;
    document.body.classList.remove('wardrobe-open');
    el.classList.add('hidden');
    onClose();
  }

  // Entry points in the game's own menus, added here so the HUD module stays untouched:
  // a line in the pause menu (src/pausemenu.js) and a button on the end card.
  function addEntry(parent, before, label) {
    if (!parent) return;
    const b = document.createElement('button');
    b.className = 'wd-entry';
    b.innerHTML = `${label} <kbd>C</kbd>`;
    b.addEventListener('click', () => open());
    parent.insertBefore(b, before || null);
  }
  pauseMenu.add({ id: 'wardrobe', label: 'Wardrobe', key: 'C', order: 40, run: () => open() });
  addEntry(document.querySelector('#gameover .card'), null, 'Wardrobe');

  // ---- Frame -----------------------------------------------------------------
  const DRAW_TIME = 0.85;
  function frame(realDt) {
    const dt = Math.min(realDt, 1 / 30);
    time += dt;
    const kx = 1 - Math.exp(-10 * dt);
    cur.yaw += (view.yaw - cur.yaw) * kx;
    cur.pitch += (view.pitch - cur.pitch) * kx;
    cur.zoom += (view.zoom - cur.zoom) * kx;
    preview.root.rotation.y = cur.yaw;

    let speed = 0;
    let drawing = false;
    air.set(0, 0, 0);
    if (view.pose === 'run') {
      speed = 6;
      air.set(-Math.sin(cur.yaw) * 6, 0, -Math.cos(cur.yaw) * 6);
    } else if (view.pose === 'draw') {
      // Raise, draw to full, hold, loose, lower: the same timing as in the trial.
      poseT += dt;
      const t = poseT % 3.4;
      if (t < 0.35 + DRAW_TIME + 1.0) {
        drawing = true;
        preview.setDraw(Math.min(1, Math.max(0, (t - 0.35) / DRAW_TIME)), true);
      } else if (preview._drawn) {
        preview.release();
        preview.setDraw(0, false);
      }
      preview._drawn = drawing;
    }
    preview.animate(dt, { speed, drawing, roll: -1, slide: false, hurt: 0, dead: -1, t: time, air: speed ? air : null });
    frameCamera();
    post.render(scene, camera);
    if (++framesShown > 50) window.__wardrobeReady = true;
  }

  // Test and capture hooks (tools/wardrobe-shots.mjs).
  const api = {
    get active() { return active; },
    open, close, frame,
    setView(v) {
      Object.assign(view, v);
      if (v.snap) Object.assign(cur, { yaw: view.yaw, pitch: view.pitch, zoom: view.zoom });
      if (v.arena !== undefined) setArena(v.arena);
      if (v.pose) setPose(v.pose);
    },
    selectCat,
    preview,
    scene,
    S,
  };
  return api;
}
