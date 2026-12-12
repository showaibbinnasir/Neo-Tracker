// Launch screen: the real night sky (Hipparcos stars and the Milky Way around Orion, Taurus and Gemini),
// turning slowly about the celestial pole, with shooting stars; the arrow (or Enter / →) warps into the app.
import { decodeStars, bvToRgb } from './sky.js';
import { MW_GRID } from './sky-data.js';

const D2R = Math.PI / 180;
const VIEW = { ra: 108, dec: 10, fov: 100 }; // centre of the launch view and horizontal field (degrees)
let SKY = null;
function skyStars() {
  if (SKY) return SKY;
  SKY = decodeStars().filter((s) => s.mag <= 6.3).map((s) => {
    const a = s.ra * D2R, d = s.dec * D2R;
    const c = bvToRgb(s.bv).map((v) => Math.round(v * 255)).join(',');
    return { v: [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)], mag: s.mag, c };
  });
  return SKY;
}
function mwGrid() {
  const bin = atob(MW_GRID); const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
export function initLauncher({ onEnter }) {
  const root = document.getElementById('launcher');
  // Reopened from the tray or a notification: go straight to the app.
  if (new URLSearchParams(location.search).get('skipLauncher')) {
    root.remove();
    return { setStatus() {} };
  }
  const cv = root.querySelector('canvas');
  const g = cv.getContext('2d');
  const btn = document.getElementById('launch-go');
  const status = document.getElementById('launch-status');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.body.classList.add('launching');

  let W = 0, H = 0, dpr = 1;
  let stars = [], band = null, proj = null, unproj = null, pivot = [0, 0];
  const shooters = [];
  let nextShoot = performance.now() + 900;
  let warp = 0, leaving = false, raf = 0;

  function resize() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = root.clientWidth; H = root.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
    // Stereographic projection of the sky centred on VIEW; east is to the left, as when facing the sky.
    const a0 = VIEW.ra * D2R, d0 = VIEW.dec * D2R;
    const C = [Math.cos(d0) * Math.cos(a0), Math.cos(d0) * Math.sin(a0), Math.sin(d0)];
    const E = [-Math.sin(a0), Math.cos(a0), 0];
    const N = [-Math.sin(d0) * Math.cos(a0), -Math.sin(d0) * Math.sin(a0), Math.cos(d0)];
    const S = (W / 2) / (2 * Math.tan((VIEW.fov / 2) * D2R / 2));
    proj = (v) => {
      const z = v[0] * C[0] + v[1] * C[1] + v[2] * C[2]; if (z < -0.3) return null;
      const k = 2 / (1 + z);
      return [W / 2 - (v[0] * E[0] + v[1] * E[1] + v[2] * E[2]) * k * S, H / 2 - (v[0] * N[0] + v[1] * N[1] + v[2] * N[2]) * k * S];
    };
    unproj = (x, y) => {
      const X = -(x - W / 2) / S, Y = -(y - H / 2) / S, r2 = X * X + Y * Y, z = (4 - r2) / (4 + r2), f = (1 + z) / 2;
      return [C[0] * z + (E[0] * X + N[0] * Y) * f, C[1] * z + (E[1] * X + N[1] * Y) * f, C[2] * z + (E[2] * X + N[2] * Y) * f];
    };
    pivot = proj([0, 0, 1]);
    stars = [];
    for (const st of skyStars()) {
      const p = proj(st.v); if (!p) continue;
      const m = st.mag;
      stars.push({
        x0: p[0], y0: p[1], x: p[0], y: p[1], c: st.c,
        r: 0.45 + 3.0 * Math.pow(10, -0.2 * (m + 1)),
        a0: Math.min(1, Math.max(0.3, Math.pow(10, -0.4 * (m - 5)))),
        bright: m < 2.2, layer: m < 2.5 ? 2 : m < 4.5 ? 1 : 0,
        tw: 0.6 + Math.random() * 2.4, ph: Math.random() * 6.28,
      });
    }
    band = makeBand();
  }

  // Milky Way from the real outline catalogue, projected once into a canvas twice the screen size
  // (so it can turn with the stars) at quarter resolution.
  function makeBand() {
    if (!W || !H) return null;
    const grid = mwGrid();
    const bw = Math.ceil(W / 2), bh = Math.ceil(H / 2);
    const c = document.createElement('canvas'); c.width = bw; c.height = bh;
    const x = c.getContext('2d'), img = x.createImageData(bw, bh);
    for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) {
      const v = unproj(-W / 2 + (i + 0.5) * 4, -H / 2 + (j + 0.5) * 4);
      const n = Math.hypot(v[0], v[1], v[2]);
      const ra = Math.atan2(v[1], v[0]) / D2R, dec = Math.asin(v[2] / n) / D2R;
      // bilinear sample of the 1° grid (RA wraps)
      const fx = ra + 179.5, fy = Math.min(178.999, Math.max(0, 89.5 - dec));
      const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const at = (xx, yy) => grid[yy * 360 + ((xx % 360) + 360) % 360];
      const val = ((at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty) / 255;
      const o = (j * bw + i) * 4;
      img.data[o] = 150; img.data[o + 1] = 175; img.data[o + 2] = 235; img.data[o + 3] = Math.round(Math.pow(val, 1.2) * 58);
    }
    x.putImageData(img, 0, 0);
    return c;
  }

  function spawnShooter() {
    const fromTop = Math.random() < 0.6;
    const x = fromTop ? Math.random() * W * 0.8 + W * 0.1 : -40;
    const y = fromTop ? -20 : Math.random() * H * 0.45;
    const ang = (fromTop ? 0.45 : 0.18) + Math.random() * 0.35; // radians below horizontal
    const speed = 900 + Math.random() * 700; // px/s
    shooters.push({ x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, life: 0, max: 0.7 + Math.random() * 0.6, len: 120 + Math.random() * 140 });
  }

  let last = performance.now();
  function frame(t) {
    const dt = Math.min((t - last) / 1000, 0.05); last = t;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // sky
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#02040b'); sky.addColorStop(0.6, '#050a1a'); sky.addColorStop(1, '#0b1630');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    // The sky turns about the celestial pole, slowly, swinging back after a few minutes.
    const turn = reduced ? 0 : 0.22 * Math.sin(t / 1000 / 150);
    const cs = Math.cos(turn), sn = Math.sin(turn);
    g.save(); g.translate(pivot[0], pivot[1]); g.rotate(turn); g.translate(-pivot[0], -pivot[1]);
    if (band) { g.globalAlpha = 1 - warp; g.imageSmoothingQuality = 'high'; g.drawImage(band, -W / 2, -H / 2, W * 2, H * 2); g.globalAlpha = 1; }
    g.restore();

    // stars (slow drift; streak outward during warp)
    const cx = W / 2, cy = H / 2, ts = t / 1000;
    for (const s of stars) {
      const dx0 = s.x0 - pivot[0], dy0 = s.y0 - pivot[1];
      s.x = pivot[0] + dx0 * cs - dy0 * sn; s.y = pivot[1] + dx0 * sn + dy0 * cs;
      if (s.x < -4 || s.x > W + 4 || s.y < -4 || s.y > H + 4) { if (warp === 0) continue; }
      const a = s.a0 * (reduced ? 0.95 : 0.78 + 0.22 * Math.sin(ts * s.tw + s.ph));
      if (warp > 0) {
        const dx = s.x - cx, dy = s.y - cy, k = 1 + warp * warp * 6 * [0.6, 1, 1.6][s.layer];
        g.strokeStyle = `rgba(${s.c},${Math.min(1, a + warp)})`; g.lineWidth = s.r;
        g.beginPath(); g.moveTo(cx + dx * (1 + (k - 1) * 0.55), cy + dy * (1 + (k - 1) * 0.55)); g.lineTo(cx + dx * k, cy + dy * k); g.stroke();
      } else {
        g.fillStyle = `rgba(${s.c},${a})`;
        g.beginPath(); g.arc(s.x, s.y, s.r, 0, 6.283); g.fill();
        if (s.bright) { g.fillStyle = `rgba(${s.c},0.08)`; g.beginPath(); g.arc(s.x, s.y, s.r * 4, 0, 6.283); g.fill(); }
      }
    }

    // shooting stars
    if (!reduced && !leaving && t > nextShoot) { spawnShooter(); nextShoot = t + 1600 + Math.random() * 3200; }
    for (let i = shooters.length - 1; i >= 0; i--) {
      const s = shooters[i]; s.life += dt; s.x += s.vx * dt; s.y += s.vy * dt;
      const p = s.life / s.max; if (p >= 1) { shooters.splice(i, 1); continue; }
      const fade = p < 0.15 ? p / 0.15 : 1 - (p - 0.15) / 0.85;
      const n = Math.hypot(s.vx, s.vy), tx = s.x - (s.vx / n) * s.len, ty = s.y - (s.vy / n) * s.len;
      const grd = g.createLinearGradient(s.x, s.y, tx, ty);
      grd.addColorStop(0, `rgba(255,255,255,${0.95 * fade})`); grd.addColorStop(0.25, `rgba(180,220,255,${0.45 * fade})`); grd.addColorStop(1, 'rgba(120,180,255,0)');
      g.strokeStyle = grd; g.lineWidth = 2; g.lineCap = 'round';
      g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(tx, ty); g.stroke();
      g.fillStyle = `rgba(255,255,255,${fade})`; g.beginPath(); g.arc(s.x, s.y, 1.6, 0, 6.283); g.fill();
    }
    if (leaving) warp = Math.min(1, warp + dt * 1.6);
    raf = requestAnimationFrame(frame);
  }

  function enter() {
    if (leaving) return;
    leaving = true;
    root.classList.add('leaving');
    btn.disabled = true;
    setTimeout(() => {
      document.body.classList.remove('launching');
      root.classList.add('gone');
      onEnter && onEnter();
      setTimeout(() => { cancelAnimationFrame(raf); root.remove(); }, 700);
    }, reduced ? 50 : 650);
  }

  btn.addEventListener('click', enter);
  window.addEventListener('keydown', function onKey(e) {
    if (leaving) { window.removeEventListener('keydown', onKey); return; }
    if (e.key === 'Enter' || e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); enter(); }
  });
  new ResizeObserver(resize).observe(root);
  resize();
  raf = requestAnimationFrame(frame);

  // Live status line (data loads in the background while the launcher is showing).
  return {
    setStatus(text, ready) { status.textContent = text; status.classList.toggle('ready', !!ready); },
  };
}
