// Teammates on a touch screen. Noah, 7 December: the teammate frames were in the way
// on a phone, and showing teammates should be thought about, the way phone brawlers
// do it. Those put nothing in a corner: a teammate's name and health ride over its
// head, which the party already draws. This adds the two things the frames also told:
//   - a teammate out of view gets a round badge on the screen edge, on the side they
//     are on: role mark in the middle, health as a ring, an arrow toward them;
//   - a teammate who is down gets the badge as well, at the body's feet while in view,
//     with the seconds left to reach them: the ring runs down with that time, and
//     turns to the teammate color and fills while they are being picked up.
// What a teammate says already shows in a bubble over its head, so the chat log is
// hidden on touch as well (touch.css).
// Touch only: src/touch.js owns it and a desktop visit never builds it.
import * as THREE from 'three';
import { PARTY } from './party.js';

export const MATES = {
  on: true,
  size: 36, // px across a badge
  edge: 34, // px from the screen edge to a badge's centre (room for its arrow)
  top: 100, // px kept clear at the top (corner buttons and their labels, the guardian's bar)
  low: 0.35, // share of health under which the ring blinks
};

// Bottom right corner, where Roll, Slide and the three ability buttons are: badges
// stop above it.
const CORNER_W = 200;
const CORNER_H = 210;
const v = new THREE.Vector3();

export function createMateMarks(layer) {
  const pool = [];
  const inset = { l: 0, r: 0, t: 0, b: 0 };
  // The notch and the home bar: the layer's padding is the safe area (touch.css).
  const measure = () => {
    const cs = getComputedStyle(layer);
    inset.l = parseFloat(cs.paddingLeft) || 0;
    inset.r = parseFloat(cs.paddingRight) || 0;
    inset.t = parseFloat(cs.paddingTop) || 0;
    inset.b = parseFloat(cs.paddingBottom) || 0;
  };
  measure();
  addEventListener('resize', measure);

  function make() {
    const d = document.createElement('div');
    d.className = 't-mate';
    d.innerHTML = '<i class="t-mate-arrow"></i><div class="t-mate-ring"></div><span class="pt-role"></span><b></b>';
    layer.appendChild(d);
    const rec = { el: d, arrow: d.firstChild, ring: d.children[1], role: d.children[2], num: d.children[3], cls: '', text: '', hp: -1 };
    pool.push(rec);
    return rec;
  }

  // members: the party's heroes ({ pos, hp, maxHp, role, down, out, downT, rez }).
  function update(members, camera, show = true) {
    const w = innerWidth;
    const h = innerHeight;
    let n = 0;
    if (MATES.on && show && members) {
      const half = MATES.size / 2;
      for (const m of members) {
        v.set(m.pos.x, 1, m.pos.z).project(camera);
        const x = (v.x * 0.5 + 0.5) * w;
        const y = (-v.y * 0.5 + 0.5) * h;
        // Below the screen a head and its name are the last to leave, so that edge waits for them.
        const off = x < -half || x > w + half || y < -half || y > h + half + 26;
        if (!off && !m.down) continue;
        const rec = pool[n++] || make();
        let ax = x;
        let ay = y + 44; // in view and down: under the body, clear of the name and its bubble
        if (off) {
          ax = Math.min(w - inset.r - MATES.edge, Math.max(inset.l + MATES.edge, x));
          ay = Math.min(h - inset.b - MATES.edge, Math.max(inset.t + MATES.top, y));
          if (ax > w - inset.r - CORNER_W) ay = Math.min(ay, h - inset.b - CORNER_H);
          const deg = (Math.atan2(y - ay, x - ax) * 180) / Math.PI;
          rec.arrow.style.transform = `rotate(${deg.toFixed(1)}deg) translateX(${(half + 3).toFixed(0)}px)`;
        }
        const rez = m.down && !m.out && m.rez > 0;
        const cls = `t-mate ${m.role}${off ? ' off' : ''}${m.down ? ' down' : ''}${m.out ? ' out' : ''}${rez ? ' rez' : ''}${!m.down && m.hp / m.maxHp < MATES.low ? ' low' : ''}`;
        if (cls !== rec.cls) {
          rec.el.className = rec.cls = cls;
          rec.role.className = `pt-role ${m.role}`;
        }
        // The ring: health; down, the time left to reach them, or how far the pick-up has come.
        const hp = m.down ? (m.out ? 0 : rez ? m.rez / PARTY.reviveTime : m.downT / PARTY.downTime) : m.hp / m.maxHp;
        const q = Math.round(Math.min(1, Math.max(0, hp)) * 50) / 50;
        if (q !== rec.hp) rec.el.style.setProperty('--hp', (rec.hp = q));
        const text = m.down && !m.out ? String(Math.ceil(m.downT)) : '';
        if (text !== rec.text) rec.num.textContent = rec.text = text;
        rec.el.style.display = '';
        rec.el.style.transform = `translate(${ax.toFixed(1)}px, ${ay.toFixed(1)}px)`;
      }
    }
    for (let i = n; i < pool.length; i++) pool[i].el.style.display = 'none';
  }

  return { update };
}
