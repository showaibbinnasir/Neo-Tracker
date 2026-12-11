// 2D path map: trajectories of all loaded objects around Earth, in one of three projections.
import { EARTH_R, LD_KM, moonGeo, sampleAt, vlen, fmtUtc } from './astro.js';

const PROJ = {
  top: { name: 'Top (ecliptic plane)', f: (p) => [p[0], p[1]], axes: ['X → vernal equinox', 'Y'] },
  side: { name: 'Side (X–Z)', f: (p) => [p[0], p[2]], axes: ['X', 'Z → ecliptic north'] },
  front: { name: 'Front (Y–Z)', f: (p) => [p[1], p[2]], axes: ['Y', 'Z → ecliptic north'] },
};
const PALETTE = ['#5fd4e6', '#f2a03d', '#9ff3ff', '#5fe0a2', '#ff6a4d', '#c4a7ff', '#7fb3ff', '#ffd27a', '#3fb7c9', '#ff9e7a', '#b5f0d4', '#e8c14f'];
const MONO = "'Share Tech Mono', Consolas, monospace";

export class PathView {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.proj = 'top';
    this.scale = null; // px per km
    this.pan = [0, 0];
    this.items = []; // {ap, traj, color}
    this.selected = null;
    this.onSelect = null;
    this.active = false;

    new ResizeObserver(() => this.draw()).observe(canvas.parentElement);
    if (document.fonts) document.fonts.ready.then(() => this.draw());
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const k = e.deltaY > 0 ? 0.85 : 1 / 0.85;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left - rect.width / 2 - this.pan[0];
      const my = e.clientY - rect.top - rect.height / 2 - this.pan[1];
      this.pan[0] -= mx * (k - 1); this.pan[1] -= my * (k - 1);
      this.scale *= k; this.draw();
    }, { passive: false });
    let drag = null, moved = false;
    canvas.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; moved = false; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      if (drag) {
        const dx = e.clientX - drag[0], dy = e.clientY - drag[1];
        if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
        this.pan[0] += dx; this.pan[1] += dy; drag = [e.clientX, e.clientY]; this.draw();
      } else this._hover(e);
    });
    canvas.addEventListener('pointerup', (e) => { if (!moved) this._click(e); drag = null; });
  }

  setActive(on) { this.active = on; if (on) this.draw(); }
  setProjection(p) { this.proj = p; this.draw(); }
  setItems(items) { this.items = items.map((it, k) => ({ ...it, color: PALETTE[k % PALETTE.length] })); this.draw(); }
  setSelected(des) { this.selected = des; this.draw(); }
  fit(onlySelected = false) {
    const list = onlySelected && this.selected ? this.items.filter((i) => i.ap.des === this.selected) : this.items;
    let maxR = LD_KM * 1.2;
    for (const it of list) maxR = Math.max(maxR, it.traj.ca.dist * (list.length === 1 ? 3 : 1.35));
    maxR = Math.min(maxR, LD_KM * 60);
    const { w, h } = this._size();
    this.scale = (Math.min(w, h) * 0.45) / maxR; this.pan = [0, 0]; this.draw();
  }

  _size() { const r = this.cv.parentElement.getBoundingClientRect(); return { w: r.width, h: r.height }; }
  _toScreen(p2) { const { w, h } = this._size(); return [w / 2 + this.pan[0] + p2[0] * this.scale, h / 2 + this.pan[1] - p2[1] * this.scale]; }

  draw() {
    if (!this.active) return;
    const { w, h } = this._size();
    const dpr = window.devicePixelRatio || 1;
    if (this.cv.width !== Math.round(w * dpr) || this.cv.height !== Math.round(h * dpr)) {
      this.cv.width = Math.round(w * dpr); this.cv.height = Math.round(h * dpr);
      this.cv.style.width = w + 'px'; this.cv.style.height = h + 'px';
    }
    if (!this.scale) { this.fit(); return; }
    const g = this.ctx; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#04080b'; g.fillRect(0, 0, w, h);
    // HUD grid: fine 24px grid, brighter every 5th line, anchored to the pan so it moves with the map
    const step = 24, ox = ((w / 2 + this.pan[0]) % step + step) % step, oy = ((h / 2 + this.pan[1]) % step + step) % step;
    for (let x = ox, k = 0; x < w; x += step, k++) { g.fillStyle = (Math.round((x - w / 2 - this.pan[0]) / step) % 5 === 0) ? 'rgba(95,212,230,0.07)' : 'rgba(95,212,230,0.03)'; g.fillRect(Math.round(x), 0, 1, h); }
    for (let y = oy; y < h; y += step) { g.fillStyle = (Math.round((y - h / 2 - this.pan[1]) / step) % 5 === 0) ? 'rgba(95,212,230,0.07)' : 'rgba(95,212,230,0.03)'; g.fillRect(0, Math.round(y), w, 1); }
    const P = PROJ[this.proj].f;

    // distance rings in LD
    const [cx, cy] = this._toScreen([0, 0]);
    g.font = `11px ${MONO}`; g.textAlign = 'left';
    for (const ld of niceRings(Math.max(w, h) / 2 / this.scale / LD_KM)) {
      const r = ld * LD_KM * this.scale;
      g.strokeStyle = 'rgba(95,212,230,0.22)'; g.setLineDash([2, 5]); g.lineWidth = 1;
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      g.fillStyle = 'rgba(127,179,189,0.85)'; g.fillText(`${ld} LD`, cx + r * 0.707 + 3, cy - r * 0.707 - 3);
    }

    // Moon orbit around the selected (or first) object's CA date
    const ref = this.items.find((i) => i.ap.des === this.selected) || this.items[0];
    const jdRef = ref ? ref.traj.ca.jd : null;
    if (jdRef) {
      g.strokeStyle = 'rgba(200,220,225,0.35)'; g.lineWidth = 1; g.beginPath();
      for (let k = 0; k <= 200; k++) { const s = this._toScreen(P(moonGeo(jdRef - 13.7 + (27.4 * k) / 200))); k ? g.lineTo(...s) : g.moveTo(...s); }
      g.stroke();
      const m = this._toScreen(P(moonGeo(jdRef)));
      g.fillStyle = '#c9ccd4'; g.beginPath(); g.arc(m[0], m[1], Math.max(2.5, 1737 * this.scale), 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(200,220,225,0.85)'; g.font = `10.5px ${MONO}`; g.fillText('MOON', m[0] + 6, m[1] - 6);
    }

    // paths
    this._hits = [];
    const placed = [];
    { const er0 = Math.max(4, EARTH_R * this.scale) + 7; placed.push([cx - er0 - 66, cy - 20, 60, 20]); } // keep clear of the EARTH label (left of Earth)
    const selIt = this.items.find((i) => i.ap.des === this.selected);
    if (selIt) { const c = this._toScreen(P(selIt.traj.ca.p)); placed.push([c[0] + 6, c[1] - 16, 190, 30]); }
    const sorted = [...this.items].sort((a, b) => (a.ap.des === this.selected) - (b.ap.des === this.selected));
    for (const it of sorted) {
      const sel = it.ap.des === this.selected;
      const dim = this.selected && !sel;
      const s = it.traj.samples;
      g.strokeStyle = it.color; g.globalAlpha = dim ? 0.35 : 1; g.lineWidth = sel ? 2.6 : 1.5;
      g.beginPath();
      const step = Math.max(1, Math.floor(s.length / 600));
      for (let k = 0; k < s.length; k += step) { const q = this._toScreen(P(s[k].p)); k ? g.lineTo(...q) : g.moveTo(...q); }
      g.stroke();
      // direction arrow at 75% along the path
      const k1 = Math.floor(s.length * 0.75), k0 = k1 - 2;
      if (k0 > 0) arrow(g, this._toScreen(P(s[k0].p)), this._toScreen(P(s[k1].p)), it.color);
      // closest-approach marker
      const ca = this._toScreen(P(it.traj.ca.p));
      g.fillStyle = it.color; g.beginPath(); g.arc(ca[0], ca[1], sel ? 5 : 3.5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = it.color; g.setLineDash([2, 4]); g.beginPath(); g.moveTo(cx, cy); g.lineTo(...ca); g.stroke(); g.setLineDash([]);
      g.globalAlpha = dim ? 0.5 : 1;
      // label placement: skip labels that would overlap ones already drawn (selected is drawn last and always shown)
      const box = [ca[0] + 6, ca[1] - 16, 190, 30];
      this._hits.push({ des: it.ap.des, x: ca[0], y: ca[1], it });
      if (!sel && placed.some((b) => overlap(b, box))) { g.globalAlpha = 1; continue; }
      if (!sel) placed.push(box);
      g.fillStyle = sel ? '#ffffff' : '#d3eef3'; g.font = sel ? `12.5px ${MONO}` : `11px ${MONO}`;
      g.fillText(`${it.ap.name}`, ca[0] + 8, ca[1] - 4);
      g.fillStyle = 'rgba(127,179,189,0.9)'; g.font = `10px ${MONO}`;
      g.fillText(`${(it.traj.ca.dist / LD_KM).toFixed(2)} LD · ${fmtUtc(it.traj.ca.jd).slice(0, 16)}`, ca[0] + 8, ca[1] + 9);
      g.globalAlpha = 1;
    }

    // Earth (true scale, min 4px)
    const er = Math.max(4, EARTH_R * this.scale);
    const grd = g.createRadialGradient(cx - er * 0.3, cy - er * 0.3, er * 0.1, cx, cy, er);
    grd.addColorStop(0, '#9ff3ff'); grd.addColorStop(1, '#165a68');
    g.fillStyle = grd; g.beginPath(); g.arc(cx, cy, er, 0, Math.PI * 2); g.fill();
    // Earth reticle
    g.strokeStyle = 'rgba(159,243,255,0.8)'; g.lineWidth = 1;
    const rr = er + 7;
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; g.beginPath(); g.arc(cx, cy, rr, a - 0.35, a + 0.35); g.stroke(); }
    g.beginPath(); g.moveTo(cx - rr - 8, cy); g.lineTo(cx - rr - 2, cy); g.moveTo(cx + rr + 2, cy); g.lineTo(cx + rr + 8, cy);
    g.moveTo(cx, cy - rr - 8); g.lineTo(cx, cy - rr - 2); g.moveTo(cx, cy + rr + 2); g.lineTo(cx, cy + rr + 8); g.stroke();
    g.fillStyle = '#9ff3ff'; g.font = `11px ${MONO}`; g.textAlign = 'right'; g.fillText('EARTH', cx - rr - 10, cy - 6); g.textAlign = 'left';

    // legend / axes
    g.fillStyle = 'rgba(127,179,189,0.85)'; g.font = `10.5px ${MONO}`;
    g.fillText(`${PROJ[this.proj].name}  ·  horizontal: ${PROJ[this.proj].axes[0]}  ·  vertical: ${PROJ[this.proj].axes[1]}`, 12, h - 12);
    g.textAlign = 'right';
    g.fillText(`${this.items.length} path${this.items.length === 1 ? '' : 's'} · scroll to zoom · drag to pan · click a marker to select`, w - 12, h - 12);
    if (!this.items.length) {
      g.textAlign = 'center'; g.fillStyle = 'rgba(159,243,255,0.85)'; g.font = `13px ${MONO}`;
      g.fillText('No paths loaded yet. Select objects in the list or press "Load all paths".', w / 2, h / 2 - 40);
    }
    g.textAlign = 'left';
  }

  _pick(e) {
    const r = this.cv.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = 14;
    for (const h of this._hits || []) { const d = Math.hypot(h.x - x, h.y - y); if (d < bd) { bd = d; best = h; } }
    return best;
  }
  _hover(e) { this.cv.style.cursor = this._pick(e) ? 'pointer' : 'grab'; }
  _click(e) { const h = this._pick(e); if (h && this.onSelect) this.onSelect(h.des); }
}

function overlap(a, b) { return a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]; }

function niceRings(maxLD) {
  const cands = [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50];
  return cands.filter((c) => c <= maxLD * 1.4 && c >= maxLD / 40);
}

function arrow(g, a, b, color) {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  g.fillStyle = color; g.beginPath();
  g.moveTo(b[0], b[1]);
  g.lineTo(b[0] - 9 * Math.cos(ang - 0.4), b[1] - 9 * Math.sin(ang - 0.4));
  g.lineTo(b[0] - 9 * Math.cos(ang + 0.4), b[1] - 9 * Math.sin(ang + 0.4));
  g.closePath(); g.fill();
}
