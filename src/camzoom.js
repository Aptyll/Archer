// Mouse wheel zoom (and pinch zoom, through zoomBy) for the arena camera. It scales the orthographic view (how much of
// the glade fits on screen), never camera.zoom, which the title animation owns.
// The choice is remembered between visits.
import { store } from './store.js';

export const ZOOM_TUNE = {
  min: 0.75, // closest: 75% of the default view
  max: 1.45, // farthest: 145% of the default view
  step: 0.1, // one wheel notch changes the view by about 10%
  easeK: 12, // how fast the view eases to the wheel's goal (higher is snappier)
};

// initial: the view a first visit starts at (a phone starts closer than a desktop).
export function createCamZoom({ isBlocked, initial = 1 }) {
  const saved = parseFloat(store.get('archer.zoom'));
  let goal = Number.isFinite(saved) ? saved : initial;
  let cur = goal;
  const clamp = (v) => Math.min(ZOOM_TUNE.max, Math.max(ZOOM_TUNE.min, v));
  goal = cur = clamp(goal);
  let saveT = 0;

  addEventListener(
    'wheel',
    (e) => {
      // The wardrobe and the tuning panel handle their own wheel.
      if (e.defaultPrevented || isBlocked() || e.target.closest?.('.lil-gui')) return;
      e.preventDefault();
      // Trackpads send many small deltas, a wheel sends about 100 per notch.
      const notches = Math.max(-3, Math.min(3, e.deltaY / 100));
      goal = clamp(goal * Math.exp(notches * Math.log1p(ZOOM_TUNE.step)));
      saveT = 0.5;
    },
    { passive: false }
  );

  return {
    get value() {
      return cur;
    },
    // Pinch: scale the view by a factor (below 1 is closer).
    zoomBy(mult) {
      if (isBlocked() || !(mult > 0)) return;
      goal = clamp(goal * mult);
      saveT = 0.5;
    },
    // One wheel notch from another device (a controller's d-pad). Negative zooms in.
    nudge(notches) {
      if (isBlocked()) return;
      goal = clamp(goal * Math.exp(notches * Math.log1p(ZOOM_TUNE.step)));
      saveT = 0.5;
    },
    // Returns true when the view changed and the projection needs rebuilding.
    update(dt) {
      goal = clamp(goal);
      if (saveT > 0 && (saveT -= dt) <= 0) store.set('archer.zoom', goal.toFixed(3));
      if (Math.abs(goal - cur) < 1e-4) {
        if (cur === goal) return false;
        cur = goal;
        return true;
      }
      cur += (goal - cur) * (1 - Math.exp(-ZOOM_TUNE.easeK * dt));
      return true;
    },
    gui(gui) {
      const f = gui.addFolder('Zoom (mouse wheel)');
      f.add(ZOOM_TUNE, 'min', 0.4, 1, 0.01);
      f.add(ZOOM_TUNE, 'max', 1, 2.5, 0.01);
      f.add(ZOOM_TUNE, 'step', 0.02, 0.3, 0.01);
      f.add(ZOOM_TUNE, 'easeK', 2, 40, 0.5);
      return f;
    },
  };
}
