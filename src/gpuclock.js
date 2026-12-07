// GPU clock: how many milliseconds the graphics card spends in each render pass.
//
//   ?gpu=1   a small readout in the top left corner, and window.__gpu for tools
//   ?gpu=4   the same, with every frame rendered 4 times, so a strong card is kept
//            busy enough for steady numbers (the times shown are still per render)
//
// Cloud sessions have no graphics card, so this is how a real machine reports what
// a change costs: open the game with ?gpu=1, then again with ?gpu=1&fast=0 (the old
// render path, see src/shadows.js), and compare the two readouts.
//
// It uses the browser's timer queries (Chrome and Edge have them, Firefox and
// Safari do not; there the readout shows frame rate only). Off unless asked for:
// without ?gpu nothing here runs.

const q = new URLSearchParams(location.search).get('gpu');
export const GPU_REPEAT = q ? Math.max(1, Math.min(16, parseInt(q, 10) || 1)) : 0;

export function createGpuClock(renderer) {
  if (!GPU_REPEAT) return null;
  const gl = renderer.getContext();
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const card = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown card';
  const sums = new Map(); // pass name -> { ms, n } since the last readout
  const shown = {}; // pass name -> ms per render, last readout
  const pending = [];
  let open = null;
  let frames = 0;
  let renders = 0;
  let since = performance.now();

  const el = document.createElement('pre');
  el.id = 'gpu-clock';
  el.style.cssText = 'position:fixed;left:8px;top:8px;z-index:9999;margin:0;padding:8px 10px;font:12px/1.35 ui-monospace,Menlo,Consolas,monospace;color:#e8f6ff;background:rgba(10,14,24,.82);border-radius:6px;pointer-events:none;white-space:pre';
  document.body.appendChild(el);

  function close() {
    if (!open) return;
    gl.endQuery(ext.TIME_ELAPSED_EXT);
    pending.push(open);
    open = null;
  }

  const api = {
    repeat: GPU_REPEAT,
    // Start timing a pass; ends the one before it.
    mark(name) {
      if (!ext) return;
      close();
      const query = gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
      open = { query, name };
    },
    // One whole render is done.
    done() {
      if (ext) close();
      renders++;
    },
    // Once per displayed frame: collect finished queries, refresh the readout twice a second.
    frame() {
      frames++;
      if (ext) {
        const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
        while (pending.length && gl.getQueryParameter(pending[0].query, gl.QUERY_RESULT_AVAILABLE)) {
          const p = pending.shift();
          if (!disjoint) {
            const s = sums.get(p.name) || { ms: 0, n: 0 };
            s.ms += gl.getQueryParameter(p.query, gl.QUERY_RESULT) / 1e6;
            s.n++;
            sums.set(p.name, s);
          }
          gl.deleteQuery(p.query);
        }
      }
      const now = performance.now();
      if (now - since < 500) return;
      const fps = (frames * 1000) / (now - since);
      let total = 0;
      const lines = [];
      for (const [name, s] of sums) {
        const ms = s.n ? s.ms / s.n : 0;
        shown[name] = +ms.toFixed(3);
        total += ms;
        lines.push(`${name.padEnd(13)}${ms.toFixed(2).padStart(7)} ms`);
      }
      sums.clear();
      const size = `${renderer.domElement.width} x ${renderer.domElement.height}`;
      const head = `${fps.toFixed(0)} frames a second, ${size}${GPU_REPEAT > 1 ? `, ${GPU_REPEAT} renders a frame` : ''}`;
      el.textContent = ext
        ? `${head}\n${lines.join('\n')}\n${'one render'.padEnd(13)}${total.toFixed(2).padStart(7)} ms on the card\n${card}`
        : `${head}\nThis browser has no GPU timers (use Chrome or Edge).\n${card}`;
      window.__gpu = { fps: +fps.toFixed(1), total: +total.toFixed(3), passes: { ...shown }, size, card, repeat: GPU_REPEAT, timers: !!ext };
      frames = 0;
      renders = 0;
      since = now;
    },
  };
  return api;
}
