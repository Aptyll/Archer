// The trial track: the whole run as one row of beads at the top of the screen.
//   one bead per wave, a diamond for a guardian wave
//   a wave already cleared is a filled bead (cyan, gold for a guardian)
//   the wave being fought is a ring with its numeral and one segment per creature;
//   a segment lights as each creature falls
//   between waves, an arc sweeps around the next bead to count down the rest
// No words: a count is segments, a countdown is a sweep, a guardian is a diamond.

const PITCH = 24; // distance between small beads
const R0 = 5; // small bead radius
const R = 18; // current wave ring radius
const BIG = R * 2 + 16; // room the current bead takes on the rail
const H = R * 2 + 14;
const MAX_SEGMENTS = 24; // past this the ring is one smooth arc

const diamond = (cx, cy, s, cls) =>
  `<rect class="${cls}" x="${cx - s}" y="${cy - s}" width="${s * 2}" height="${s * 2}" transform="rotate(45 ${cx} ${cy})"/>`;

export class TrialTrack {
  // el: container element. guardians: array of booleans, one per wave.
  constructor(el) {
    this.el = el;
    this.key = '';
    this.lit = -1;
    this.sweepK = -1;
    this.segs = [];
    this.sweep = null;
    this.smooth = null;
  }

  // wave: 0 before the first wave. total and killed: creatures in the current wave.
  // rest: 0..1 through the pause before the next wave, or -1 while fighting.
  // base: what to add to a bead's place for its numeral (10 in the second world, so
  // its beads read 11 to 20).
  update({ guardians, wave, total, killed, rest, base = 0 }) {
    const n = guardians.length;
    const segN = total > MAX_SEGMENTS ? 0 : Math.max(1, total);
    const key = `${n}|${wave}|${base}|${segN}|${guardians.map((g) => (g ? 1 : 0)).join('')}`;
    if (key !== this.key) {
      this.key = key;
      this.build(guardians, wave, segN, base);
      this.lit = -1;
      this.sweepK = -1;
    }
    if (killed !== this.lit) {
      this.lit = killed;
      this.segs.forEach((s, i) => s.classList.toggle('on', i < killed));
      if (this.smooth) {
        const c = this.smoothLen;
        this.smooth.style.strokeDasharray = `${c * Math.min(1, killed / Math.max(1, total))} ${c}`;
      }
    }
    if (this.sweep) {
      const k = rest < 0 ? 0 : Math.min(1, rest);
      if (Math.abs(k - this.sweepK) > 0.004) {
        this.sweepK = k;
        this.sweep.style.strokeDasharray = `${this.sweepLen * k} ${this.sweepLen}`;
        this.sweep.parentNode.style.opacity = k > 0 ? 1 : 0;
      }
    }
  }

  build(guardians, wave, segN, base = 0) {
    const n = guardians.length;
    const cy = H / 2;
    const xs = [];
    let x = 6;
    for (let w = 1; w <= n; w++) {
      const half = (w === wave ? BIG : PITCH) / 2;
      xs.push(x + half);
      x += half * 2;
    }
    const W = x + 6;
    const doneTo = wave > 0 ? xs[Math.min(wave, n) - 1] : xs[0];
    let s = `<line class="tt-rail-ink" x1="${xs[0]}" y1="${cy}" x2="${xs[n - 1]}" y2="${cy}"/>`;
    s += `<line class="tt-rail" x1="${xs[0]}" y1="${cy}" x2="${xs[n - 1]}" y2="${cy}"/>`;
    s += `<line class="tt-rail-done" x1="${xs[0]}" y1="${cy}" x2="${doneTo}" y2="${cy}"/>`;
    for (let w = 1; w <= n; w++) {
      const cx = xs[w - 1];
      const g = guardians[w - 1];
      if (w !== wave) {
        const cls = `tt-bead${w < wave ? ' done' : ''}${g ? ' g' : ''}`;
        s += g ? diamond(cx, cy, R0 * 1.2, cls) : `<circle class="${cls}" cx="${cx}" cy="${cy}" r="${R0}"/>`;
        if (w === wave + 1) {
          // The rest countdown sweeps around the next bead.
          const rr = R0 + 5.5;
          this.sweepLen = 2 * Math.PI * rr;
          s += `<g class="tt-sweep" style="opacity:0"><circle class="ink" cx="${cx}" cy="${cy}" r="${rr}"/><circle class="arc" cx="${cx}" cy="${cy}" r="${rr}" transform="rotate(-90 ${cx} ${cy})"/></g>`;
        }
        continue;
      }
      // The wave being fought: a dark disc (a diamond frame on a guardian wave), the
      // creature ring and the numeral.
      if (g) {
        const d = (R + 6) * 0.74;
        s += diamond(cx, cy, d, 'tt-cur-ink') + diamond(cx, cy, d, 'tt-cur-frame');
      } else {
        s += `<circle class="tt-cur-disc" cx="${cx}" cy="${cy}" r="${R + 3}"/>`;
      }
      const rr = R - 2.5;
      const c = 2 * Math.PI * rr;
      const ring = `cx="${cx}" cy="${cy}" r="${rr}" transform="rotate(-90 ${cx} ${cy})"`;
      if (segN > 0) {
        const gap = segN > 1 ? Math.min(3, (c / segN) * 0.3) : 0;
        const seg = c / segN - gap;
        for (let i = 0; i < segN; i++) {
          s += `<circle class="tt-seg${g ? ' g' : ''}" ${ring} stroke-dasharray="${seg} ${c - seg}" stroke-dashoffset="${-(i * (seg + gap) + gap / 2)}"/>`;
        }
      } else {
        this.smoothLen = c;
        s += `<circle class="tt-seg" ${ring}/><circle class="tt-seg on smooth${g ? ' g' : ''}" ${ring} stroke-dasharray="0 ${c}"/>`;
      }
      s += `<text class="tt-num${g ? ' g' : ''}" x="${cx}" y="${cy + 6.5}" text-anchor="middle">${w + base}</text>`;
    }
    this.el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${s}</svg>`;
    this.segs = segN > 0 ? [...this.el.querySelectorAll('.tt-seg')] : [];
    this.smooth = segN > 0 ? null : this.el.querySelector('.tt-seg.smooth');
    this.sweep = this.el.querySelector('.tt-sweep .arc');
  }
}
