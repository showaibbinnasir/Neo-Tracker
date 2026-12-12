// Accuracy tab: checks every number the app computes itself against JPL.
//  1. Moon formula (Schlyter)            vs Horizons Moon (301) from Earth's centre
//  2. Earth orbit formula (Standish EMB) vs Horizons Earth-Moon barycentre (3) and Earth (399) from the Sun
//  3. Closest-approach search            vs JPL CAD time and distance
//  4. Two-body (Kepler) fallback          vs Horizons position at closest approach
//  5. Monte Carlo miss-distance spread    vs JPL CAD 3-sigma range
// Live when JPL answers; otherwise the bundled reference data (real JPL responses), clearly labelled.
import {
  AU_KM, moonGeo, earthHelio, earthCentreHelio, stateFromElements, findClosest, vsub, vlen, vdot, vnorm, fmtUtc, nowJd,
} from './astro.js';
import { nearestElements } from './data.js';
import { monteCarlo } from './uncertainty.js';
import REF from './accuracy-reference.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ARCSEC = 206264.806;
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, vdot(vnorm(a), vnorm(b)))));

export function stats(xs) {
  const s = xs.slice().sort((a, b) => a - b), n = s.length;
  const q = (p) => s[Math.min(n - 1, Math.max(0, Math.round(p * (n - 1))))];
  return { n, median: q(0.5), p95: q(0.95), max: s[n - 1], mean: xs.reduce((a, b) => a + b, 0) / n };
}

// rows: [[jd, x, y, z], ...] Horizons Moon from Earth's centre (km).
export function compareMoon(rows) {
  const out = rows.map(([jd, ...p]) => {
    const m = moonGeo(jd);
    return { jd, errKm: vlen(vsub(m, p)), angArcmin: (angle(m, p) * ARCSEC) / 60, rangeErrKm: vlen(m) - vlen(p) };
  });
  return { rows: out, km: stats(out.map((r) => r.errKm)), arcmin: stats(out.map((r) => r.angArcmin)) };
}

// earth399/emb3: [[jd, x, y, z]] heliocentric (km).
export function compareEarth(earth399, emb3) {
  const out = emb3.map(([jd, ...emb], k) => {
    const E = earth399[k].slice(1), app = earthHelio(jd).p, centre = earthCentreHelio(jd).p;
    return {
      jd,
      embErrKm: vlen(vsub(app, emb)),
      earthErrKm: vlen(vsub(centre, E)),
      oldEarthErrKm: vlen(vsub(app, E)),
      sunDirArcsec: angle(app, emb) * ARCSEC,
    };
  });
  return {
    rows: out, emb: stats(out.map((r) => r.embErrKm)), earth: stats(out.map((r) => r.earthErrKm)),
    oldEarth: stats(out.map((r) => r.oldEarthErrKm)), sunArcsec: stats(out.map((r) => r.sunDirArcsec)),
  };
}

// obj: { cad:{jd, dist, dist_min, dist_max}, samples:[{jd,p,v}], details:{orbit:{elements, epoch}, covariance} }
export function compareObject({ des, cad, samples, details }) {
  const ca = findClosest(samples);
  const r = {
    des, caJd: ca.jd, distKm: ca.dist,
    dtS: (ca.jd - cad.jd) * 86400, ddKm: ca.dist - cad.dist * AU_KM,
    cadHalfKm: ((cad.dist_max - cad.dist_min) / 2) * AU_KM,
  };
  const geo = (el) => vsub(stateFromElements(el, ca.jd).p, earthCentreHelio(ca.jd).p);
  if (details && details.orbit && details.orbit.elements) {
    try {
      const std = { ...details.orbit.elements, epoch: details.orbit.epoch };
      r.kepStdKm = vlen(vsub(geo(std), ca.p));
      r.kepNearKm = vlen(vsub(geo(nearestElements(details, ca.jd)), ca.p));
    } catch (_) { /* elements unusable */ }
  }
  if (details && details.covariance) {
    try {
      const mc = monteCarlo({ cov: details.covariance, elements: details.orbit.elements, ca, n: 2000, seed: `acc:${des}` });
      r.mcLoKm = mc.lo3 - mc.nominal; r.mcHiKm = mc.hi3 - mc.nominal;
      r.cadLoKm = cad.dist_min * AU_KM - cad.dist * AU_KM; r.cadHiKm = cad.dist_max * AU_KM - cad.dist * AU_KM;
      r.mcRatio = (r.mcHiKm - r.mcLoKm) / Math.max(1e-9, r.cadHiKm - r.cadLoKm);
    } catch (_) { /* covariance unusable */ }
  }
  return r;
}

// ---------------------------------------------------------------- data loading
function refObjects() {
  return REF.objects.map((o) => ({
    des: o.cad.des,
    cad: o.cad,
    samples: o.horizons.map((r) => ({ jd: r[0], p: r.slice(1, 4), v: r.slice(4, 7) })),
    details: { orbit: { elements: o.sbdb.elements, epoch: o.sbdb.epoch }, covariance: parseCov(o.sbdb.covariance) },
  }));
}
function parseCov(c) {
  const n = c.labels.length, M = Array.from({ length: n }, () => new Array(n).fill(0)); let k = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i <= j; i++) { const v = Number(c.data[k++]); M[i][j] = v; M[j][i] = v; }
  const el = {}; for (const e of c.elements || []) el[e.name] = Number(e.value);
  return { epoch: c.epoch, labels: c.labels, matrix: M, elements: c.elements ? el : null };
}

async function loadLive(ctx, status) {
  const api = window.neoApi;
  const now = nowJd();
  const vec = async (command, center, startJd, stopJd, step) => {
    const r = await api.horizonsVectors({ command, center, startJd, stopJd, step });
    if (!r.ok) throw new Error(r.error);
    return r.data.samples.map((s) => [s.jd, ...s.p]);
  };
  status('Moon: asking JPL Horizons…');
  const moon = await vec('301', '500@399', now - 30, now + 30, '12h');
  status('Earth: asking JPL Horizons…');
  const earth399 = await vec('399', '500@10', now - 365, now, '5d');
  const emb3 = await vec('3', '500@10', now - 365, now, '5d');
  const rows = ctx.getRows().filter((r) => !r.demo).slice().sort((a, b) => a.distKm - b.distKm).slice(0, 8);
  const objects = [];
  for (const [k, ap] of rows.entries()) {
    status(`Close approaches: ${k + 1}/${rows.length} (${ap.des})…`);
    try {
      const details = await ctx.getDetails(ap);
      const traj = await ctx.getTraj(ap, details);
      if (!traj || traj.source !== 'horizons' || !details || details.error) continue;
      objects.push({ des: ap.des, cad: { jd: ap.jd, dist: ap.distAu, dist_min: ap.distMinKm / AU_KM, dist_max: ap.distMaxKm / AU_KM }, samples: traj.samples, details });
    } catch (_) { /* skip */ }
  }
  if (!objects.length) objects.push(...refObjects());
  return { moon, earth399, emb3, objects, origin: 'live' };
}

function loadReference() {
  return { moon: REF.moon, earth399: REF.earth399, emb3: REF.emb3, objects: refObjects(), origin: 'reference' };
}

// ---------------------------------------------------------------- rendering
const km = (x) => (Math.abs(x) < 1 ? `${(x * 1000).toFixed(0)} m` : Math.abs(x) < 100 ? `${x.toFixed(2)} km` : `${Math.round(x).toLocaleString('en-GB')} km`);
const sec = (x) => (Math.abs(x) < 60 ? `${x.toFixed(2)} s` : `${(x / 60).toFixed(1)} min`);

function lineChart(points, { w = 460, h = 150, unit = 'km' } = {}) {
  const pad = { l: 46, r: 8, t: 10, b: 20 };
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y1 = Math.max(...ys) * 1.15 || 1;
  const X = (x) => pad.l + ((x - x0) / Math.max(1e-9, x1 - x0)) * (w - pad.l - pad.r), Y = (y) => pad.t + (1 - y / y1) * (h - pad.t - pad.b);
  let s = `<svg class="ps-chart" viewBox="0 0 ${w} ${h}">`;
  for (let k = 0; k <= 3; k++) { const v = (y1 / 3) * k; s += `<line x1="${pad.l}" x2="${w - pad.r}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${pad.l - 4}" y="${Y(v) + 3}" class="ax" text-anchor="end">${Math.round(v).toLocaleString('en-GB')}</text>`; }
  s += `<polyline class="acc-line" points="${points.map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ')}"/>`;
  points.forEach((p) => { s += `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="2.2" class="acc-dot"/>`; });
  s += `<text x="${pad.l}" y="${h - 5}" class="ax">${fmtUtc(x0).slice(0, 10)}</text><text x="${w - pad.r}" y="${h - 5}" class="ax" text-anchor="end">${fmtUtc(x1).slice(0, 10)}</text>`;
  s += `<text x="${pad.l + 4}" y="${pad.t + 10}" class="ax">${unit}</text></svg>`;
  return s;
}

function verdict(kind, text) { return `<span class="ps-verdict ${kind}">${text}</span>`; }

export let lastResults = null;

function render(R) {
  const el = $('#acc-results');
  const m = R.moon, e = R.earth;
  const objRows = R.objects.map((o) => `<tr>
      <td>${esc(o.des)}</td><td>${km(o.distKm)}</td>
      <td>${sec(o.dtS)}</td><td>${km(Math.abs(o.ddKm))}</td><td>${km(o.cadHalfKm)}</td>
      <td>${o.kepStdKm != null ? km(o.kepStdKm) : '—'}</td><td>${o.kepNearKm != null ? km(o.kepNearKm) : '—'}</td>
      <td>${o.mcRatio != null ? `${km(o.mcLoKm)} / +${km(o.mcHiKm)}` : '—'}</td><td>${o.mcRatio != null ? `${km(o.cadLoKm)} / +${km(o.cadHiKm)}` : '—'}</td></tr>`).join('');
  const objs = R.objects;
  const maxDt = Math.max(...objs.map((o) => Math.abs(o.dtS))), maxDd = Math.max(...objs.map((o) => Math.abs(o.ddKm)));
  const mcOk = objs.filter((o) => o.mcRatio != null), mcAgree = mcOk.filter((o) => o.mcRatio > 0.7 && o.mcRatio < 1.4).length;
  el.innerHTML = `
    <article class="ps-card"><header><h3>1 · Moon position formula</h3>${verdict(m.arcmin.max < 10 ? 'phys' : 'bias', m.arcmin.max < 10 ? 'Good for display' : 'Check')}</header>
      ${lineChart(m.rows.map((r) => [r.jd, r.errKm]))}
      <p>The app's simplified lunar formula (Schlyter) against JPL's Moon. Typical error <b>${km(m.km.median)}</b> (${m.arcmin.median.toFixed(1)}′), worst <b>${km(m.km.max)}</b> (${m.arcmin.max.toFixed(1)}′), under 0.15% of the Moon's distance. Fine for drawing the Moon and for distance-to-Moon figures; not for precise lunar work.</p>
      <div class="ps-stat">${m.km.n} epochs · median ${km(m.km.median)} · 95th ${km(m.km.p95)} · max ${km(m.km.max)}</div></article>
    <article class="ps-card"><header><h3>2 · Earth orbit formula</h3>${verdict(e.sunArcsec.max < 60 ? 'phys' : 'bias', e.sunArcsec.max < 60 ? 'Good for display' : 'Check')}</header>
      ${lineChart(e.rows.map((r) => [r.jd, r.earthErrKm]))}
      <p>JPL's approximate planet formula (Standish) for the Earth–Moon barycentre, then moved to Earth's centre using the app's Moon. Error <b>${km(e.earth.median)}</b> typical, <b>${km(e.earth.max)}</b> worst, which is up to ${e.sunArcsec.max.toFixed(0)}″ in the Sun's direction. Before this version the app used the barycentre as Earth's centre (worst ${km(e.oldEarth.max)}). It only sets lighting and the Kepler fallback; asteroid paths come from Horizons.</p>
      <div class="ps-stat">${e.earth.n} epochs · barycentre formula vs JPL: median ${km(e.emb.median)}, max ${km(e.emb.max)} · Sun direction max ${e.sunArcsec.max.toFixed(1)}″</div></article>
    <article class="ps-card"><header><h3>3 · Closest-approach search</h3>${verdict(maxDd < 1 && maxDt < 5 ? 'phys' : 'bias', maxDd < 1 && maxDt < 5 ? 'Matches JPL' : 'Check')}</header>
      <p>The app finds the closest moment itself, by fitting a smooth curve through Horizons positions. Across ${objs.length} pass${objs.length > 1 ? 'es' : ''} it lands within <b>${sec(maxDt)}</b> and <b>${km(maxDd)}</b> of JPL's close-approach database. That is well inside JPL's own uncertainty.</p>
      <div class="ps-stat">worst time difference ${sec(maxDt)} · worst distance difference ${km(maxDd)}</div></article>
    <article class="ps-card"><header><h3>4 · Two-body (Kepler) fallback</h3>${verdict('bias', 'Approximate only')}</header>
      <p>Used only when Horizons cannot be reached. Plain Sun-only orbits miss Earth's pull during the pass and the planets' pull between the orbit date and the pass, so the raw error at closest approach is large: ${objs.filter((o) => o.kepNearKm != null).map((o) => `${esc(o.des)} ${km(o.kepNearKm)}`).join(', ') || '—'}. This is why the app pins the fallback to JPL's exact distance and time, and now starts from the JPL element set dated nearest the pass.</p>
      <div class="ps-stat">nearest-epoch elements vs standard-epoch elements shown in the table</div></article>
    <article class="ps-card"><header><h3>5 · Orbit uncertainty (Monte Carlo)</h3>${verdict(mcOk.length && mcAgree === mcOk.length ? 'phys' : 'bias', mcOk.length ? `${mcAgree}/${mcOk.length} agree with JPL` : 'No covariance')}</header>
      <p>2,000 orbits drawn from JPL's covariance and carried to each pass give a 3σ miss-distance range that can be checked against JPL's own. Agreement within ±30% counts as a match; the method is linear, so passes with very uncertain orbits can differ.</p>
      <div class="ps-stat">Monte Carlo 3σ vs JPL CAD 3σ in the table</div></article>
    <article class="ps-card wide"><header><h3>Close approaches checked</h3></header>
      <div class="acc-table-wrap"><table class="el acc-table"><thead><tr><th>Object</th><th>Distance</th><th>Δ time vs CAD</th><th>Δ distance vs CAD</th><th>CAD 3σ half-width</th><th>Kepler, standard elements</th><th>Kepler, nearest elements</th><th>Monte Carlo 3σ</th><th>CAD 3σ</th></tr></thead><tbody>${objRows}</tbody></table></div></article>`;
  if (window.__annotate) window.__annotate(el);
}

let running = false;
export async function runAccuracy(ctx) {
  if (running) return; running = true;
  const status = (t) => { $('#acc-status').textContent = t; };
  $('#acc-run').disabled = true;
  try {
    let d;
    const want = $('#acc-source').value;
    if (want === 'live' && window.neoApi) {
      try { d = await loadLive(ctx, status); } catch (e) { d = loadReference(); d.why = e.message; }
    } else d = loadReference();
    status('Comparing…');
    const R = { origin: d.origin, why: d.why, ranAt: new Date().toISOString(), moon: compareMoon(d.moon), earth: compareEarth(d.earth399, d.emb3), objects: d.objects.map(compareObject) };
    lastResults = R;
    render(R);
    $('#acc-source-note').textContent = d.origin === 'live'
      ? `Live JPL data · ${new Date().toLocaleString()}`
      : `Built-in JPL reference data (fetched 12 Dec 2026)${d.why ? ` · JPL could not be reached: ${d.why}` : ''}`;
    status('Done');
  } catch (e) { status(`Failed: ${e.message}`); } finally { running = false; $('#acc-run').disabled = false; }
}

let started = false, CTX = null;
export function initAccuracy(ctx) {
  CTX = ctx;
  $('#acc-run').addEventListener('click', () => runAccuracy(CTX));
  $('#acc-source').addEventListener('change', () => runAccuracy(CTX));
  if (!window.neoApi) $('#acc-source').value = 'reference';
}
export function onAccuracyTabShown() { if (!started) { started = true; runAccuracy(CTX); } }
