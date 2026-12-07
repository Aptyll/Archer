import * as THREE from 'three';

// Edge arrows: a small arrow on the screen edge for every creature that is out of
// view, placed where it will come in and pointing at it. They replace the round map:
// the camera already shows most of the glade, so the only question a map answered
// was "what is coming that I cannot see", and an arrow answers it where the eyes are.
// Parchment for creatures, gold and larger for a guardian.
// The fog of war decides what the hunter knows: a creature the fog hides gets no
// arrow, so an arrow only appears for a creature in sight but off screen (zoomed in,
// or near a screen edge). `throughFog` lets the arrows sense hidden creatures too;
// it is off by default and sits in the tuning panel so the two can be compared.

export const EDGE = {
  on: true,
  throughFog: false,
};

const PAD = 26; // distance from the screen edge, px
const CENTER_HALF = 280; // half width of the HUD strips at top and bottom center
const TOP_CLEAR = 112; // arrows stay below the run strip and the guardian bar
const BOTTOM_CLEAR = 84; // and above the hunter cluster
const ARROW = '<svg viewBox="-11 -11 22 22"><path d="M9 0 L-5 -8 L-1.5 0 L-5 8 Z"/></svg>';

export class EdgeArrows {
  constructor(layer) {
    this.layer = layer;
    this.pool = [];
    this.v = new THREE.Vector3();
  }

  update(enemies, camera) {
    if (!EDGE.on) {
      for (const d of this.pool) d.style.display = 'none';
      return;
    }
    const w = innerWidth;
    const h = innerHeight;
    // Pixels per world unit on screen, for an orthographic camera.
    const ppu = camera.isOrthographicCamera ? (h * camera.zoom) / (camera.top - camera.bottom) : 50;
    let n = 0;
    for (const e of enemies) {
      if (e.dying >= 0 || e.dead || e.practice) continue;
      if (!EDGE.throughFog && e.group?.userData.fogHidden) continue;
      this.v.set(e.pos.x, 0.5, e.pos.z).project(camera);
      const x = (this.v.x * 0.5 + 0.5) * w;
      const y = (-this.v.y * 0.5 + 0.5) * h;
      // Out of view only once most of its body has left the screen.
      const m = (e.r || 0.5) * ppu * 0.6;
      if (x > -m && x < w + m && y > -m && y < h + m) continue;
      const ax = Math.min(w - PAD, Math.max(PAD, x));
      let ay = Math.min(h - PAD, Math.max(PAD, y));
      if (Math.abs(ax - w / 2) < CENTER_HALF) ay = Math.min(h - BOTTOM_CLEAR, Math.max(TOP_CLEAR, ay));
      const deg = (Math.atan2(y - ay, x - ax) * 180) / Math.PI;
      let d = this.pool[n];
      if (!d) {
        d = document.createElement('div');
        d.className = 'edge-arrow';
        d.innerHTML = ARROW;
        this.layer.appendChild(d);
        this.pool.push(d);
      }
      const guardian = !!e.guardian;
      if (d.guardian !== guardian) {
        d.guardian = guardian;
        d.classList.toggle('g', guardian);
      }
      d.style.display = '';
      d.style.transform = `translate(${ax.toFixed(1)}px, ${ay.toFixed(1)}px) rotate(${deg.toFixed(1)}deg)${guardian ? ' scale(1.35)' : ''}`;
      n++;
    }
    for (let i = n; i < this.pool.length; i++) this.pool[i].style.display = 'none';
  }
}

// Tuning panel folder.
export function edgeGui(gui) {
  const f = gui.addFolder('Edge arrows');
  f.add(EDGE, 'on');
  f.add(EDGE, 'throughFog').name('sense through fog');
  return f;
}
