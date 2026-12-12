// Data layer for the renderer: talks to window.neoApi (Electron preload), normalises records,
// builds trajectories (Horizons -> Kepler fallback -> straight-line estimate), and makes demo data.
import {
  AU_KM, LD_KM, DAY_S, GM_SUN, nowJd, fmtUtc, stateFromElements, earthHelio, earthCentreHelio, vsub, vadd, vscale, vlen, vnorm,
  vcross, findClosest, rng,
} from './astro.js';

export const HALF_WINDOW_DAYS = 3;
const api = () => (typeof window !== 'undefined' ? window.neoApi : null);
export const hasApi = () => !!api();

// ---- normalisation ---------------------------------------------------------
export function estimateDiameterKm(H, albedo = 0.14) { return (1329 / Math.sqrt(albedo)) * Math.pow(10, -H / 5); }

export function normalizeApproach(r) {
  const distAu = Number(r.dist);
  const H = r.h != null ? Number(r.h) : null;
  let diameterKm = r.diameter != null ? Number(r.diameter) : null;
  let diameterRange = null;
  let diameterEstimated = false;
  if (diameterKm == null && H != null) {
    diameterKm = estimateDiameterKm(H);
    diameterRange = [estimateDiameterKm(H, 0.25), estimateDiameterKm(H, 0.05)];
    diameterEstimated = true;
  }
  const fullname = (r.fullname || r.des || '').trim();
  return {
    des: r.des,
    fullname,
    name: fullname.replace(/^\(|\)$/g, ''),
    orbitId: r.orbit_id,
    jd: Number(r.jd),
    cd: r.cd,
    distAu,
    distKm: distAu * AU_KM,
    distLD: (distAu * AU_KM) / LD_KM,
    distMinKm: Number(r.dist_min) * AU_KM,
    distMaxKm: Number(r.dist_max) * AU_KM,
    vRel: Number(r.v_rel),
    vInf: Number(r.v_inf),
    tSigma: r.t_sigma_f,
    H,
    diameterKm,
    diameterRange,
    diameterEstimated,
    isComet: /\//.test(r.des || '') || /^[PCDXI]\//.test(fullname),
    demo: !!r.demo,
  };
}

// ---- API wrappers with demo fallback ---------------------------------------
export async function loadApproaches(opts) {
  if (!hasApi()) return { origin: 'demo', rows: demoApproaches(), note: 'Running outside the desktop app: demo data.' };
  const res = await api().closeApproaches(opts);
  if (!res.ok) return { origin: 'demo', rows: demoApproaches(), note: `Could not reach NASA/JPL (${res.error}). Showing DEMO data.` };
  return { origin: res.origin, savedAt: res.savedAt, rows: res.data.rows.map(normalizeApproach), note: res.warning || '' };
}

export async function loadDetails(ap) {
  if (ap.demo || !hasApi()) return demoDetails(ap);
  const res = await api().sbdbLookup(ap.des);
  if (!res.ok) return { error: res.error };
  return res.data;
}

// Returns {samples, source, ca:{jd, dist, p, v}, note}
export async function loadTrajectory(ap, details) {
  const startJd = ap.jd - HALF_WINDOW_DAYS, stopJd = ap.jd + HALF_WINDOW_DAYS;
  if (ap.demo || !hasApi()) return finish(demoTrajectory(ap), 'demo', 'Synthetic demo trajectory');

  const res = await api().horizonsVectors({ des: ap.des, kind: details && details.kind, startJd, stopJd, step: '20m' });
  if (res.ok && res.data.samples && res.data.samples.length > 4) {
    return finish(res.data.samples, 'horizons', res.origin === 'live' ? 'JPL Horizons vectors' : 'JPL Horizons vectors (cached)');
  }
  const why = res.ok ? 'no samples' : res.error;
  if (details && details.orbit && details.orbit.elements && details.orbit.elements.e != null) {
    try {
      return finish(keplerTrajectory(ap, nearestElements(details, ap.jd), startJd, stopJd), 'kepler',
        `Approximate: two-body orbit from SBDB elements, anchored to CAD distance (Horizons: ${why})`);
    } catch (_) { /* fall through */ }
  }
  return finish(straightTrajectory(ap), 'estimate', `Rough estimate: straight-line pass from CAD distance and speed; direction unknown (Horizons: ${why})`);
}

function finish(samples, source, note) {
  const ca = findClosest(samples);
  return { samples, source, note, ca };
}

// Two-body motion drifts fast across a close encounter, so start from whichever JPL element set is dated
// nearer the pass: the standard-epoch elements or the solution-epoch elements that come with the covariance.
export function nearestElements(details, jd) {
  const std = { ...details.orbit.elements, epoch: details.orbit.epoch };
  const c = details.covariance;
  if (c && c.elements && isFinite(c.epoch) && Math.abs(c.epoch - jd) < Math.abs(details.orbit.epoch - jd)) {
    const el = c.elements;
    if ([el.e, el.q, el.tp, el.om, el.w, el.i].every(isFinite)) return { e: el.e, q: el.q, tp: el.tp, om: el.om, w: el.w, i: el.i };
  }
  return std;
}

// ---- trajectory builders ---------------------------------------------------
export function keplerTrajectory(ap, el, startJd, stopJd, stepDays = 1 / 72) {
  const samples = [];
  for (let jd = startJd; jd <= stopJd + 1e-9; jd += stepDays) {
    const a = stateFromElements(el, jd);
    const e = earthCentreHelio(jd);
    samples.push({ jd, p: vsub(a.p, e.p), v: vsub(a.v, e.v) });
  }
  // Anchor: shift so the CA point sits at CAD's nominal distance, in the model's own direction.
  const ca = findClosest(samples);
  const corr = vsub(vscale(vnorm(ca.p), ap.distKm), ca.p);
  const dt = ap.jd - ca.jd; // also shift time so CA happens at CAD's time
  return samples.map((s) => ({ jd: s.jd + dt, p: vadd(s.p, corr), v: s.v }));
}

// Hyperbolic flyby in the plane spanned by approach direction and impact vector.
// Uses Earth gravity so the path bends correctly when very close.
export function flybyTrajectory(centerJd, rpKm, vInf, dirIn, bDir, halfDays = HALF_WINDOW_DAYS, stepDays = 1 / 72) {
  const mu = 398600.4418;
  const a = mu / (vInf * vInf);
  const e = 1 + rpKm / a;
  const xAxis = vnorm(bDir); // periapsis direction
  const yAxis = vnorm(dirIn); // velocity at periapsis
  const n = Math.sqrt(mu / (a * a * a));
  const samples = [];
  for (let jd = centerJd - halfDays; jd <= centerJd + halfDays + 1e-9; jd += stepDays) {
    const M = n * (jd - centerJd) * DAY_S;
    let H = Math.asinh(M / e);
    for (let k = 0; k < 60; k++) { const d = (e * Math.sinh(H) - H - M) / (e * Math.cosh(H) - 1); H -= d; if (Math.abs(d) < 1e-12) break; }
    const b = a * Math.sqrt(e * e - 1);
    const xp = a * (e - Math.cosh(H)), yp = b * Math.sinh(H);
    const Hd = n / (e * Math.cosh(H) - 1);
    const vx = -a * Math.sinh(H) * Hd, vy = b * Math.cosh(H) * Hd;
    samples.push({ jd, p: vadd(vscale(xAxis, xp), vscale(yAxis, yp)), v: vadd(vscale(xAxis, vx), vscale(yAxis, vy)) });
  }
  return samples;
}

function straightTrajectory(ap) {
  const r = rng(ap.des);
  const { dirIn, bDir } = randomGeometry(r);
  return flybyTrajectory(ap.jd, ap.distKm, ap.vInf || ap.vRel, dirIn, bDir);
}

function randomGeometry(r) {
  const th = r() * 2 * Math.PI, z = r() * 1.2 - 0.6;
  const dirIn = vnorm([Math.cos(th) * Math.sqrt(1 - z * z), Math.sin(th) * Math.sqrt(1 - z * z), z]);
  let tmp = vcross(dirIn, [r() - 0.5, r() - 0.5, r() - 0.5]);
  return { dirIn, bDir: vnorm(tmp) };
}

// ---- demo data -------------------------------------------------------------
const DEMO_NAMES = ['2026 XA1', '2026 WK3', '2025 YB7', '2026 VR', '2026 XF2', '2026 UQ5', '2024 ON', 'P/2026 X1 (Demo)', '2026 WD9', '2026 XM'];

export function demoApproaches() {
  const r = rng('demo-set');
  const base = Math.floor(nowJd() * 24) / 24;
  return DEMO_NAMES.map((des, k) => {
    const jd = base + 0.6 + k * 2.7 + r() * 2;
    const distLD = [0.08, 0.35, 0.9, 1.6, 2.4, 3.3, 4.8, 6.5, 8.2, 12][k] * (0.85 + r() * 0.3);
    const vRel = 4 + r() * 22;
    const H = 21 + r() * 8;
    const au = (distLD * LD_KM) / AU_KM;
    return normalizeApproach({
      des, fullname: `(${des})`, orbit_id: 'demo', jd: String(jd), cd: fmtUtc(jd).replace(' UTC', ''),
      dist: String(au), dist_min: String(au * 0.995), dist_max: String(au * 1.005),
      v_rel: vRel.toFixed(2), v_inf: (vRel * 0.995).toFixed(2), t_sigma_f: '< 00:01', h: H.toFixed(1),
      diameter: k === 6 ? '0.3' : null, demo: true,
    });
  });
}

function demoDetails(ap) {
  const r = rng(ap.des + 'det');
  const a = 0.8 + r() * 1.6, e = 0.05 + r() * 0.6;
  const comet = ap.isComet;
  const phys = {};
  if (ap.diameterKm && !ap.diameterEstimated) phys.diameter = { value: String(ap.diameterKm), units: 'km', title: 'diameter' };
  phys.rot_per = { value: (2 + r() * 20).toFixed(2), units: 'h', title: 'rotation period' };
  if (r() > 0.5) phys.extent = { value: `${(1.6 + r()).toFixed(2)}x${(1.1 + r() * 0.4).toFixed(2)}x1.0`, units: 'km', title: 'extent (ratios, demo)' };
  return {
    fullname: ap.fullname + ' — DEMO', des: ap.des, kind: comet ? 'cu' : 'au', neo: true, pha: ap.distLD < 19.5 && ap.H < 22,
    orbitClass: comet ? { code: 'JFc', name: 'Jupiter-family Comet' } : { code: a > 1 ? 'APO' : 'ATE', name: a > 1 ? 'Apollo' : 'Aten' },
    orbit: {
      epoch: ap.jd, moid: (ap.distKm / AU_KM) * 0.9, firstObs: '2026-01-01', lastObs: '2026-12-01', nObs: 42,
      conditionCode: '5', elements: { e, a, q: a * (1 - e), i: r() * 20, om: r() * 360, w: r() * 360, ma: r() * 360, per: 365.25 * Math.pow(a, 1.5) },
      elementList: [
        ['e', 'e', 'eccentricity', e.toFixed(4), null], ['a', 'a', 'semi-major axis', a.toFixed(4), 'au'],
        ['q', 'q', 'perihelion distance', (a * (1 - e)).toFixed(4), 'au'], ['i', 'i', 'inclination', (r() * 20).toFixed(3), 'deg'],
      ].map(([name, label, title, value, units]) => ({ name, label, title, value, units })),
    },
    phys,
    demo: true,
  };
}

function demoTrajectory(ap) {
  const r = rng(ap.des + 'traj');
  const { dirIn, bDir } = randomGeometry(r);
  return flybyTrajectory(ap.jd, ap.distKm, ap.vInf || ap.vRel, dirIn, bDir);
}

// ---- export ----------------------------------------------------------------
export function toCsv(rows) {
  const head = ['designation', 'name', 'close_approach_utc', 'jd_tdb', 'distance_km', 'distance_ld', 'distance_au', 'dist_min_km', 'dist_max_km', 'v_rel_km_s', 'v_inf_km_s', 'H', 'diameter_km', 'diameter_estimated'];
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = rows.map((a) => [a.des, a.name, a.cd, a.jd, a.distKm.toFixed(0), a.distLD.toFixed(3), a.distAu.toFixed(6),
    a.distMinKm.toFixed(0), a.distMaxKm.toFixed(0), a.vRel, a.vInf, a.H, a.diameterKm != null ? a.diameterKm.toFixed(4) : '', a.diameterEstimated].map(esc).join(','));
  return [head.join(','), ...lines].join('\n');
}

export const fmtKm = (km) => (km >= 1e6 ? `${(km / 1e6).toFixed(2)} M km` : `${Math.round(km).toLocaleString('en-GB')} km`);
export function fmtSize(ap) {
  if (ap.diameterKm == null) return '—';
  const m = ap.diameterKm * 1000;
  const s = m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km` : `${Math.round(m)} m`;
  return ap.diameterEstimated ? `~${s}` : s;
}
