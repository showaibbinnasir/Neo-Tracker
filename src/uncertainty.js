// Orbit uncertainty: Monte Carlo clones from JPL's covariance, mapped to the close approach.
//
// Method (stated in the UI and the research export):
//  1. Draw N element sets from a multivariate normal with JPL SBDB's covariance (e, q, tp, node, peri, i at
//     the covariance epoch), using a Cholesky factor and a seeded generator (reproducible).
//  2. Propagate the nominal and each clone with two-body heliocentric motion to the nominal closest-approach
//     time, and take the clone's offset in position and velocity (Earth's position cancels).
//  3. Add that offset to the nominal Earth-relative state at closest approach (JPL Horizons), and find the
//     clone's own closest approach assuming straight-line motion over the short encounter.
//  4. Project each clone on the Modified Target Plane (through Earth's centre, perpendicular to the
//     encounter velocity).
// Limits: offsets use two-body motion (planets and Earth's pull act the same on all clones to first order),
// and the encounter is treated as a straight line, so very slow or very deep encounters are approximate.
import { AU_KM, EARTH_R, DAY_S, stateFromElements, vadd, vsub, vscale, vdot, vlen, vnorm, vcross, rng } from './astro.js';

// JPL's covariance is in (e, q, tp, node, peri, i); ESA's in (a, e, i, node, peri, M) at its epoch.
const NAME = { e: 'e', q: 'q', tp: 'tp', node: 'om', om: 'om', peri: 'w', w: 'w', i: 'i', a: 'a', M: 'ma', ma: 'ma' };
const GM_EARTH = 398600.4418;

export function cholesky(M) {
  const n = M.length, L = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = M[i][j];
    for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
    if (i === j) { if (s <= 0) { if (s > -1e-30 * Math.abs(M[i][i] || 1)) s = 0; else throw new Error('Covariance is not positive definite'); } L[i][i] = Math.sqrt(s); }
    else L[i][j] = L[j][j] > 0 ? s / L[j][j] : 0;
  }
  return L;
}

export function gaussian(rand) {
  let u = 0; while (u === 0) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

// cov: { epoch, labels, matrix, elements? }, fallback: orbit elements {e,q,tp,om,w,i}
export function nominalFromCov(cov, fallback) {
  const src = cov.elements || fallback;
  const el = {};
  for (const l of cov.labels.slice(0, 6)) { const k = NAME[l]; if (!k) throw new Error(`Unknown covariance element ${l}`); el[k] = Number(src[k] ?? src[l]); }
  if ('ma' in el) el.epoch = cov.epoch; // mean anomaly is tied to the covariance epoch
  if (Object.values(el).some((v) => !isFinite(v))) throw new Error('Covariance elements incomplete');
  return el;
}

export function sampleClones(cov, nominal, n, seed = 'mc') {
  const labels = cov.labels.slice(0, 6).map((l) => NAME[l]);
  const M = cov.matrix.slice(0, 6).map((r) => r.slice(0, 6));
  const L = cholesky(M), rand = rng(seed);
  const out = [];
  for (let s = 0; s < n; s++) {
    const z = labels.map(() => gaussian(rand));
    const el = { ...nominal };
    labels.forEach((k, i) => { let d = 0; for (let j = 0; j <= i; j++) d += L[i][j] * z[j]; el[k] += d; });
    out.push(el);
  }
  return out;
}

// ca: { jd, p, v } nominal Earth-relative state at closest approach (km, km/s).
export function monteCarlo({ cov, elements, ca, n = 2000, seed = 'neo-mc' }) {
  const nominal = nominalFromCov(cov, elements);
  const s0 = stateFromElements(nominal, ca.jd);
  const clones = sampleClones(cov, nominal, n, seed);
  const V = ca.v, vhat = vnorm(V);
  // Modified Target Plane axes: e1 = ecliptic north projected off the velocity, e2 = vhat x e1.
  let e1 = vsub([0, 0, 1], vscale(vhat, vdot([0, 0, 1], vhat)));
  if (vlen(e1) < 1e-6) e1 = vsub([1, 0, 0], vscale(vhat, vhat[0]));
  e1 = vnorm(e1); const e2 = vcross(vhat, e1);
  const pts = [], dmin = [], dt = [];
  for (const el of clones) {
    const s = stateFromElements(el, ca.jd);
    const P = vadd(ca.p, vsub(s.p, s0.p)), Vc = vadd(V, vsub(s.v, s0.v));
    const t = -vdot(P, Vc) / vdot(Vc, Vc); // seconds from nominal CA time
    const Pm = vadd(P, vscale(Vc, t));
    dmin.push(vlen(Pm)); dt.push(t);
    pts.push([vdot(P, e2), vdot(P, e1)]); // position in the MTP (km)
  }
  const sorted = dmin.slice().sort((a, b) => a - b);
  const q = (p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];
  const mean = dmin.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(dmin.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  const tsd = Math.sqrt(dt.reduce((a, b) => a + b * b, 0) / n);
  // Capture radius: Earth's radius enlarged by gravitational focusing at this speed.
  const vinf2 = Math.max(1e-6, vdot(V, V) - (2 * GM_EARTH) / vlen(ca.p));
  const bEarth = EARTH_R * Math.sqrt(1 + (2 * GM_EARTH / EARTH_R) / vinf2);
  const hits = dmin.filter((d) => d < EARTH_R).length;
  return {
    n, seed, points: pts, dmin, nominal: vlen(ca.p),
    mean, sd, lo3: q(0.00135), hi3: q(0.99865), lo1: q(0.1587), hi1: q(0.8413),
    tSigmaS: tsd, bEarth, hits, covEpoch: cov.epoch, spanDays: ca.jd - cov.epoch,
    nominalTP: [vdot(ca.p, e2), vdot(ca.p, e1)],
  };
}

export const kmToAu = (km) => km / AU_KM;
export const SECONDS = DAY_S;
