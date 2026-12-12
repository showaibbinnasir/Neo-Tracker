// Launch screen: starry night with shooting stars; the arrow (or Enter / →) warps into the app.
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
  let stars = [], band = null;
  const shooters = [];
  let nextShoot = performance.now() + 900;
  let warp = 0, leaving = false, raf = 0;

  function resize() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = root.clientWidth; H = root.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
    const n = Math.round((W * H) / 2600);
    stars = Array.from({ length: n }, () => {
      const layer = Math.random() < 0.65 ? 0 : Math.random() < 0.75 ? 1 : 2;
      const hue = Math.random();
      return {
        x: Math.random() * W, y: Math.random() * H, layer,
        r: [0.45, 0.8, 1.3][layer] * (0.7 + Math.random() * 0.6),
        tw: 0.6 + Math.random() * 2.4, ph: Math.random() * 6.28,
        c: hue > 0.9 ? '255,214,170' : hue < 0.12 ? '170,205,255' : '255,255,255',
      };
    });
    band = makeBand();
  }

  // Milky Way: soft diagonal band, drawn once.
  function makeBand() {
    const c = document.createElement('canvas'); c.width = W / 2; c.height = H / 2;
    const x = c.getContext('2d');
    x.translate(c.width / 2, c.height / 2); x.rotate(-0.42);
    const L = Math.hypot(c.width, c.height);
    for (let k = 0; k < 900; k++) {
      const px = (Math.random() - 0.5) * L, py = (Math.random() + Math.random() + Math.random() - 1.5) * c.height * 0.16;
      const r = 6 + Math.random() * 26;
      const grd = x.createRadialGradient(px, py, 0, px, py, r);
      const warm = Math.random() < 0.3;
      grd.addColorStop(0, warm ? 'rgba(255,220,190,0.045)' : 'rgba(150,180,255,0.045)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = grd; x.fillRect(px - r, py - r, 2 * r, 2 * r);
    }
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
    g.globalAlpha = 1 - warp; g.drawImage(band, 0, 0, W, H); g.globalAlpha = 1;

    // stars (slow drift; streak outward during warp)
    const cx = W / 2, cy = H / 2, ts = t / 1000;
    for (const s of stars) {
      s.x -= dt * [1.2, 2.6, 5][s.layer]; if (s.x < -2) s.x += W + 4;
      const a = reduced ? 0.85 : 0.55 + 0.45 * Math.sin(ts * s.tw + s.ph);
      if (warp > 0) {
        const dx = s.x - cx, dy = s.y - cy, k = 1 + warp * warp * 6 * [0.6, 1, 1.6][s.layer];
        g.strokeStyle = `rgba(${s.c},${Math.min(1, a + warp)})`; g.lineWidth = s.r;
        g.beginPath(); g.moveTo(cx + dx * (1 + (k - 1) * 0.55), cy + dy * (1 + (k - 1) * 0.55)); g.lineTo(cx + dx * k, cy + dy * k); g.stroke();
      } else {
        g.fillStyle = `rgba(${s.c},${a})`;
        g.beginPath(); g.arc(s.x, s.y, s.r, 0, 6.283); g.fill();
        if (s.layer === 2 && a > 0.9) { g.fillStyle = `rgba(${s.c},0.08)`; g.beginPath(); g.arc(s.x, s.y, s.r * 4, 0, 6.283); g.fill(); }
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
