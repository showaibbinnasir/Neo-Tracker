// Astronomy helpers. Pure functions, no DOM, no three.js (unit tested in Node).
// Frame: geocentric (or heliocentric where stated) ecliptic J2000, km, km/s, JD (TDB).

export const DEG = Math.PI / 180;
export const AU_KM = 149597870.7;
export const LD_KM = 384400;
export const EARTH_R = 6371.0;
export const MOON_R = 1737.4;
export const GM_SUN = 1.32712440018e11; // km^3/s^2
export const OBLIQUITY = 23.4392911 * DEG;
export const J2000 = 2451545.0;
export const DAY_S = 86400;

// ---- time ------------------------------------------------------------------
export const jdToDate = (jd) => new Date((jd - 2440587.5) * 86400e3);
export const dateToJd = (d) => d.getTime() / 86400e3 + 2440587.5;
export const nowJd = () => dateToJd(new Date());

export function fmtUtc(jd, withSeconds = false) {
  const s = jdToDate(jd).toISOString();
  return s.slice(0, 10) + ' ' + s.slice(11, withSeconds ? 19 : 16) + ' UTC';
}

// TDB (the scene's clock, as JPL and ESA give it) to UTC: TT - UTC = leap seconds + 32.184 s.
const LEAP_JD = [2441317.5, 2441499.5, 2441683.5, 2442048.5, 2442413.5, 2442778.5, 2443144.5, 2443509.5, 2443874.5, 2444239.5, 2444786.5, 2445151.5, 2445516.5, 2446247.5, 2447161.5, 2447892.5, 2448257.5, 2448804.5, 2449169.5, 2449534.5, 2450083.5, 2450630.5, 2451179.5, 2453736.5, 2454832.5, 2456109.5, 2457204.5, 2457754.5];
export function tdbToUtcJd(jd) {
  let n = 9; for (const j of LEAP_JD) if (jd >= j) n++;
  return jd - (n + 32.184) / 86400;
}

export function fmtDuration(days) {
  const sign = days < 0 ? '-' : '+';
  let s = Math.abs(days) * 86400;
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  const pad = (n) => String(n).padStart(2, '0');
  return `${sign}${d > 0 ? d + 'd ' : ''}${pad(h)}:${pad(m)}:${pad(Math.floor(s))}`;
}

// Greenwich mean sidereal time, radians.
export function gmst(jd) {
  const d = jd - J2000;
  const deg = 280.46061837 + 360.98564736629 * d;
  return (((deg % 360) + 360) % 360) * DEG;
}

// ---- vectors ---------------------------------------------------------------
export const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const vadd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const vscale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const vlen = (a) => Math.hypot(a[0], a[1], a[2]);
export const vnorm = (a) => { const l = vlen(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// Ecliptic J2000 -> equatorial J2000, then RA/Dec in degrees.
export function eclToRaDec(p) {
  const [x, y, z] = p;
  const ye = y * Math.cos(OBLIQUITY) - z * Math.sin(OBLIQUITY);
  const ze = y * Math.sin(OBLIQUITY) + z * Math.cos(OBLIQUITY);
  let ra = Math.atan2(ye, x) / DEG; if (ra < 0) ra += 360;
  const dec = Math.atan2(ze, Math.hypot(x, ye)) / DEG;
  return { ra, dec };
}

export function fmtRa(raDeg) {
  const h = raDeg / 15; const hh = Math.floor(h); const mm = Math.floor((h - hh) * 60);
  const ss = ((h - hh) * 60 - mm) * 60;
  return `${hh}h ${String(mm).padStart(2, '0')}m ${ss.toFixed(1).padStart(4, '0')}s`;
}
export function fmtDec(dec) {
  const s = dec < 0 ? '-' : '+'; const a = Math.abs(dec);
  const d = Math.floor(a); const m = Math.floor((a - d) * 60); const sec = ((a - d) * 60 - m) * 60;
  return `${s}${d}° ${String(m).padStart(2, '0')}′ ${sec.toFixed(0).padStart(2, '0')}″`;
}

// ---- Kepler ----------------------------------------------------------------
export function solveKeplerE(M, e) {
  let E = e < 0.8 ? M : Math.PI;
  for (let k = 0; k < 50; k++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d; if (Math.abs(d) < 1e-13) break;
  }
  return E;
}
export function solveKeplerH(M, e) {
  let H = Math.asinh(M / e);
  for (let k = 0; k < 60; k++) {
    const d = (e * Math.sinh(H) - H - M) / (e * Math.cosh(H) - 1);
    H -= d; if (Math.abs(d) < 1e-13) break;
  }
  return H;
}

// Rotate perifocal (x,y) into ecliptic using om (node), i, w (all radians).
export function perifocalToEcl(xp, yp, om, i, w) {
  const cO = Math.cos(om), sO = Math.sin(om), ci = Math.cos(i), si = Math.sin(i), cw = Math.cos(w), sw = Math.sin(w);
  const x = (cO * cw - sO * sw * ci) * xp + (-cO * sw - sO * cw * ci) * yp;
  const y = (sO * cw + cO * sw * ci) * xp + (-sO * sw + cO * cw * ci) * yp;
  const z = (sw * si) * xp + (cw * si) * yp;
  return [x, y, z];
}

// Heliocentric state from SBDB-style elements: {e, a(au), q(au), i, om, w (deg), ma (deg), epoch (JD), tp (JD)}.
export function stateFromElements(el, jd, gm = GM_SUN) {
  const e = el.e;
  const i = el.i * DEG, om = el.om * DEG, w = el.w * DEG;
  let xp, yp, vxp, vyp;
  if (e < 1) {
    const a = (el.a ?? el.q / (1 - e)) * AU_KM;
    const n = Math.sqrt(gm / (a * a * a)); // rad/s
    let M;
    if (el.ma != null && el.epoch) M = el.ma * DEG + n * (jd - el.epoch) * DAY_S;
    else M = n * (jd - el.tp) * DAY_S;
    M = ((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const E = solveKeplerE(M, e);
    const b = a * Math.sqrt(1 - e * e);
    xp = a * (Math.cos(E) - e); yp = b * Math.sin(E);
    const Edot = n / (1 - e * Math.cos(E));
    vxp = -a * Math.sin(E) * Edot; vyp = b * Math.cos(E) * Edot;
  } else {
    const q = el.q * AU_KM;
    const a = q / (e - 1); // positive
    const n = Math.sqrt(gm / (a * a * a));
    const M = n * (jd - el.tp) * DAY_S;
    const H = solveKeplerH(M, e);
    const b = a * Math.sqrt(e * e - 1);
    xp = a * (e - Math.cosh(H)); yp = b * Math.sinh(H);
    const Hdot = n / (e * Math.cosh(H) - 1);
    vxp = -a * Math.sinh(H) * Hdot; vyp = b * Math.cosh(H) * Hdot;
  }
  return { p: perifocalToEcl(xp, yp, om, i, w), v: perifocalToEcl(vxp, vyp, om, i, w) };
}

// Earth (Earth-Moon barycentre) heliocentric, Standish/JPL approximate elements (valid 1800-2050).
export function earthHelio(jd) {
  const T = (jd - J2000) / 36525;
  const a = 1.00000261 + 0.00000562 * T;
  const e = 0.01671123 - 0.00004392 * T;
  const I = -0.00001531 - 0.01294668 * T;
  const L = 100.46457166 + 35999.37244981 * T;
  const varpi = 102.93768193 + 0.32327364 * T;
  const Om = 0.0;
  const w = varpi - Om;
  const M = L - varpi;
  const el = { e, a, i: I, om: Om, w, ma: ((M % 360) + 360) % 360, epoch: jd };
  return stateFromElements(el, jd);
}

// Unit vector from Earth toward the Sun (geocentric ecliptic).
// Earth's centre (not the Earth-Moon barycentre): EMB minus the Moon's offset scaled by the mass ratio
// (Earth/Moon = 81.30057, so the barycentre sits 1/82.30057 of the way to the Moon).
export const EMB_MOON_FRACTION = 1 / 82.30057;
export function earthCentreHelio(jd) {
  const emb = earthHelio(jd), m = moonGeo(jd);
  return { p: vsub(emb.p, vscale(m, EMB_MOON_FRACTION)), v: emb.v };
}

export function sunDirection(jd) { return vnorm(vscale(earthHelio(jd).p, -1)); }

// Moon geocentric position (km), low precision (~0.3°), after P. Schlyter.
export function moonGeo(jd) {
  const d = jd - 2451543.5;
  const N = (125.1228 - 0.0529538083 * d) * DEG;
  const i = 5.1454 * DEG;
  const w = (318.0634 + 0.1643573223 * d) * DEG;
  const a = 60.2666;
  const e = 0.0549;
  const M = (115.3654 + 13.0649929509 * d) * DEG;
  const E = solveKeplerE(((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), e);
  const xv = a * (Math.cos(E) - e), yv = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const v = Math.atan2(yv, xv); let r = Math.hypot(xv, yv);
  const xh = r * (Math.cos(N) * Math.cos(v + w) - Math.sin(N) * Math.sin(v + w) * Math.cos(i));
  const yh = r * (Math.sin(N) * Math.cos(v + w) + Math.cos(N) * Math.sin(v + w) * Math.cos(i));
  const zh = r * Math.sin(v + w) * Math.sin(i);
  let lon = Math.atan2(yh, xh), lat = Math.atan2(zh, Math.hypot(xh, yh));
  // perturbations
  const Ms = (356.0470 + 0.9856002585 * d) * DEG;
  const ws = (282.9404 + 4.70935e-5 * d) * DEG;
  const Ls = Ms + ws, Lm = M + w + N, D = Lm - Ls, F = Lm - N;
  lon += (-1.274 * Math.sin(M - 2 * D) + 0.658 * Math.sin(2 * D) - 0.186 * Math.sin(Ms)
    - 0.059 * Math.sin(2 * M - 2 * D) - 0.057 * Math.sin(M - 2 * D + Ms) + 0.053 * Math.sin(M + 2 * D)
    + 0.046 * Math.sin(2 * D - Ms) + 0.041 * Math.sin(M - Ms) - 0.035 * Math.sin(D)
    - 0.031 * Math.sin(M + Ms) - 0.015 * Math.sin(2 * F - 2 * D) + 0.011 * Math.sin(M - 4 * D)) * DEG;
  lat += (-0.173 * Math.sin(F - 2 * D) - 0.055 * Math.sin(M - F - 2 * D) - 0.046 * Math.sin(M + F - 2 * D)
    + 0.033 * Math.sin(F + 2 * D) + 0.017 * Math.sin(2 * M + F)) * DEG;
  r += -0.58 * Math.cos(M - 2 * D) - 0.46 * Math.cos(2 * D);
  lon -= 3.82394e-5 * d * DEG; // precess ecliptic-of-date -> J2000
  const rk = r * 6378.137;
  return [rk * Math.cos(lat) * Math.cos(lon), rk * Math.cos(lat) * Math.sin(lon), rk * Math.sin(lat)];
}

// ---- interpolation ---------------------------------------------------------
// samples: [{jd, p:[..], v:[..]}] sorted by jd, v in km/s. Cubic Hermite on position.
export function sampleAt(samples, jd) {
  const n = samples.length;
  if (jd <= samples[0].jd) return extrap(samples[0], jd);
  if (jd >= samples[n - 1].jd) return extrap(samples[n - 1], jd);
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (samples[mid].jd <= jd) lo = mid; else hi = mid; }
  const A = samples[lo], B = samples[hi];
  const h = (B.jd - A.jd) * DAY_S;
  const t = (jd - A.jd) * DAY_S / h;
  const t2 = t * t, t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
  const d00 = (6 * t2 - 6 * t) / h, d10 = (3 * t2 - 4 * t + 1), d01 = (-6 * t2 + 6 * t) / h, d11 = (3 * t2 - 2 * t);
  const p = [0, 1, 2].map((k) => h00 * A.p[k] + h10 * h * A.v[k] + h01 * B.p[k] + h11 * h * B.v[k]);
  const v = [0, 1, 2].map((k) => d00 * A.p[k] + d10 * A.v[k] + d01 * B.p[k] + d11 * B.v[k]);
  return { p, v };
}
function extrap(s, jd) { const dt = (jd - s.jd) * DAY_S; return { p: vadd(s.p, vscale(s.v, dt)), v: s.v.slice() }; }

// Find time of minimum |p| near samples (golden-section refine around the best sample).
export function findClosest(samples) {
  let best = 0;
  for (let k = 1; k < samples.length; k++) if (vlen(samples[k].p) < vlen(samples[best].p)) best = k;
  let a = samples[Math.max(0, best - 1)].jd, b = samples[Math.min(samples.length - 1, best + 1)].jd;
  const g = (Math.sqrt(5) - 1) / 2;
  const f = (jd) => vlen(sampleAt(samples, jd).p);
  let c = b - g * (b - a), d = a + g * (b - a);
  for (let k = 0; k < 80; k++) {
    if (f(c) < f(d)) b = d; else a = c;
    c = b - g * (b - a); d = a + g * (b - a);
  }
  const jd = (a + b) / 2;
  return { jd, dist: f(jd), ...sampleAt(samples, jd) };
}

// Deterministic PRNG from a string seed.
export function rng(seedStr) {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) { h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let s = h >>> 0;
  return () => { s += 0x6D2B79F5; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
