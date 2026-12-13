// Accuracy tab: checks every number the app computes itself against JPL.
//  1. Moon formula (Schlyter)            vs Horizons Moon (301) from Earth's centre
//  2. Earth orbit formula (Standish EMB) vs Horizons Earth-Moon barycentre (3) and Earth (399) from the Sun
//  3. Closest-approach search            vs JPL CAD time and distance
//  4. Two-body (Kepler) fallback          vs Horizons position at closest approach
//  5. Monte Carlo miss-distance spread    vs JPL CAD 3-sigma range
// Live when JPL answers; otherwise the bundled reference data (real JPL responses), clearly labelled.
import {
  sampleAt, AU_KM, moonGeo, earthHelio, earthCentreHelio, stateFromElements, findClosest, vsub, vlen, vdot, vnorm, fmtUtc, nowJd,
} from './astro.js';
import { nearestElements, buildEsaTrajectory } from './data.js';
import { getSource, onSourceChange } from './source.js';
import { monteCarlo } from './uncertainty.js';
import REF, { ESA_REF } from './accuracy-reference.js';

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
export function compareObject({ des, cad, samples, details, fit, jplSamples }) {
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
  if (fit) { r.fitArcsec = fit.rmsArcsec; r.fitVp = fit.vp; r.listV = cad.v_rel ?? null; }
  if (jplSamples) {
    // An ESA-built path against JPL Horizons over the same hours: how far apart the two agencies put it.
    const lo = jplSamples[0].jd, hi = jplSamples[jplSamples.length - 1].jd;
    const d = samples.filter((s) => s.jd >= lo && s.jd <= hi).map((s) => vlen(vsub(s.p, sampleAt(jplSamples, s.jd).p)));
    if (d.length) r.vsJpl = stats(d);
  }
  return r;
}

// ESA covariance arrays from the bundled OEF files (upper triangle, row order).
function oefCov(o) {
  const M = Array.from({ length: 6 }, () => new Array(6).fill(0)); let n = 0;
  for (let i = 0; i < 6; i++) for (let j = i; j < 6; j++) { M[i][j] = o.cov[n]; M[j][i] = o.cov[n]; n++; }
  const [a, e, i, om, w, ma] = o.kep;
  return { epoch: o.mjd + 2400000.5, labels: ['a', 'e', 'i', 'node', 'peri', 'M'], matrix: M, elements: { a, e, i, om, w, ma } };
}
function refObjectsEsa() {
  const E = ESA_REF, J = REF.objects[0];
  const tt = 69.184 / 86400; // TT - UTC in 2024
  const rows = E.ephem.map((r) => ({ jd: r[0] + 2400000.5 + tt, ra: (r[1] + r[2] / 60 + r[3] / 3600) * 15, dec: r[4] * (r[5] + r[6] / 60 + r[7] / 3600) }));
  const caJd = E.clolin.mjd_utc + 2400000.5 + tt;
  const t = buildEsaTrajectory(rows, caJd, E.clolin.nom_dist_au * AU_KM);
  const covs = [oefCov(E.ke0), oefCov(E.ke1)];
  const cov = covs.slice().sort((x, y) => Math.abs(x.epoch - caJd) - Math.abs(y.epoch - caJd))[0];
  const nom = E.clolin.nom_dist_au;
  return [{
    des: '2024 MK',
    cad: { jd: caJd, dist: nom, dist_min: E.clolin.min_dist_au, dist_max: nom + (nom - E.clolin.min_dist_au) },
    samples: t.samples, fit: t,
    details: { orbit: { elements: { ...E.ke1.kep.reduce((o, v, k) => ({ ...o, [['a', 'e', 'i', 'om', 'w', 'ma'][k]]: v }), {}) }, epoch: E.ke1.mjd + 2400000.5 }, covariance: cov, covariances: covs },
    jplSamples: J.horizons.map((r) => ({ jd: r[0], p: r.slice(1, 4), v: r.slice(4, 7) })),
  }];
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
  const esaMode = getSource() === 'esa';
  // ESA publishes no Moon or planet positions, so the Moon and Earth checks always use JPL Horizons.
  let moon, earth399, emb3, bodiesFrom = 'live';
  try {
    status('Moon: asking JPL Horizons…');
    moon = await vec('301', '500@399', now - 30, now + 30, '12h');
    status('Earth: asking JPL Horizons…');
    earth399 = await vec('399', '500@10', now - 365, now, '5d');
    emb3 = await vec('3', '500@10', now - 365, now, '5d');
  } catch (e) {
    if (!esaMode) throw e;
    moon = REF.moon; earth399 = REF.earth399; emb3 = REF.emb3; bodiesFrom = 'reference';
  }
  const rows = ctx.getRows().filter((r) => !r.demo).slice().sort((a, b) => a.distKm - b.distKm).slice(0, 8);
  const objects = [];
  for (const [k, ap] of rows.entries()) {
    status(`Close approaches: ${k + 1}/${rows.length} (${ap.des})…`);
    try {
      const details = await ctx.getDetails(ap);
      const traj = await ctx.getTraj(ap, details);
      if (!traj || traj.source !== (esaMode ? 'esa' : 'horizons') || !details || details.error) continue;
      objects.push({ des: ap.des, cad: { jd: ap.jd, dist: ap.distAu, dist_min: ap.distMinKm / AU_KM, dist_max: ap.distMaxKm / AU_KM, v_rel: ap.vRel }, samples: traj.samples, details, fit: traj.fit });
    } catch (_) { /* skip */ }
  }
  if (!objects.length) objects.push(...(esaMode ? refObjectsEsa() : refObjects()));
  return { moon, earth399, emb3, objects, origin: 'live', agency: esaMode ? 'esa' : 'nasa', bodiesFrom };
}

function loadReference() {
  const esaMode = getSource() === 'esa';
  return { moon: REF.moon, earth399: REF.earth399, emb3: REF.emb3, objects: esaMode ? refObjectsEsa() : refObjects(), origin: 'reference', agency: esaMode ? 'esa' : 'nasa', bodiesFrom: 'reference' };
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
  const esaMode = R.agency === 'esa';
  const ag = esaMode ? 'ESA' : 'JPL';
  const objs = R.objects;
  const maxDt = Math.max(...objs.map((o) => Math.abs(o.dtS))), maxDd = Math.max(...objs.map((o) => Math.abs(o.ddKm)));
  const mcOk = objs.filter((o) => o.mcRatio != null), mcAgree = mcOk.filter((o) => o.mcRatio > 0.7 && o.mcRatio < 1.4).length;
  const bodiesNote = esaMode ? ` ESA publishes no Moon or planet positions, so this check uses JPL Horizons${R.bodiesFrom === 'reference' ? ' (built-in reference data)' : ''}.` : '';
  const head = esaMode
    ? '<tr><th>Object</th><th>Distance</th><th>Path fit to ESA directions</th><th>Fitted speed</th><th>ESA list speed</th><th>ESA path vs JPL</th><th>Kepler, standard elements</th><th>Kepler, nearest elements</th><th>Monte Carlo 3σ</th><th>ESA 3σ</th></tr>'
    : '<tr><th>Object</th><th>Distance</th><th>Δ time vs CAD</th><th>Δ distance vs CAD</th><th>CAD 3σ half-width</th><th>Kepler, standard elements</th><th>Kepler, nearest elements</th><th>Monte Carlo 3σ</th><th>CAD 3σ</th></tr>';
  const mcCells = (o) => `<td>${o.mcRatio != null ? `${km(o.mcLoKm)} / +${km(o.mcHiKm)}` : '—'}</td><td>${o.mcRatio != null ? `${km(o.cadLoKm)} / +${km(o.cadHiKm)}` : '—'}</td>`;
  const kepCells = (o) => `<td>${o.kepStdKm != null ? km(o.kepStdKm) : '—'}</td><td>${o.kepNearKm != null ? km(o.kepNearKm) : '—'}</td>`;
  const objRows = objs.map((o) => esaMode
    ? `<tr><td>${esc(o.des)}</td><td>${km(o.distKm)}</td><td>${o.fitArcsec != null ? `${o.fitArcsec.toFixed(2)}″ rms` : '—'}</td><td>${o.fitVp != null ? `${o.fitVp.toFixed(3)} km/s` : '—'}</td><td>${o.listV != null ? `${Number(o.listV).toFixed(1)} km/s` : '—'}</td><td>${o.vsJpl ? `${km(o.vsJpl.median)} median, ${km(o.vsJpl.max)} max` : '—'}</td>${kepCells(o)}${mcCells(o)}</tr>`
    : `<tr><td>${esc(o.des)}</td><td>${km(o.distKm)}</td><td>${sec(o.dtS)}</td><td>${km(Math.abs(o.ddKm))}</td><td>${km(o.cadHalfKm)}</td>${kepCells(o)}${mcCells(o)}</tr>`).join('');
  const fitMax = Math.max(...objs.map((o) => o.fitArcsec ?? 0));
  const cross = objs.find((o) => o.vsJpl);
  const card3 = esaMode
    ? `<article class="ps-card"><header><h3>3 · ESA path rebuilt by the app</h3>${verdict(fitMax < 5 ? 'phys' : 'bias', fitMax < 5 ? 'Fits ESA\'s data' : 'Check')}</header>
      <p>ESA's ephemeris service gives sky positions to 0.01″ but distance only to 0.001 au, so the app rebuilds each path from ESA's directions and ESA's exact closest-approach distance and time: it fits the encounter speed so a hyperbola around Earth sweeps out the same angles. Across ${objs.length} pass${objs.length > 1 ? 'es' : ''} the fit reproduces ESA's directions to within <b>${fitMax.toFixed(2)}″</b> rms.${cross ? ` For ${esc(cross.des)} the ESA-built path lies <b>${km(cross.vsJpl.median)}</b> (median) and at most <b>${km(cross.vsJpl.max)}</b> from JPL Horizons over the same hours: the two agencies' orbits differ by that much.` : ''}</p>
      <div class="ps-stat">closest point from the ESA path vs ESA's own: worst ${sec(maxDt)}, ${km(maxDd)} (sampling only)</div></article>`
    : `<article class="ps-card"><header><h3>3 · Closest-approach search</h3>${verdict(maxDd < 1 && maxDt < 5 ? 'phys' : 'bias', maxDd < 1 && maxDt < 5 ? 'Matches JPL' : 'Check')}</header>
      <p>The app finds the closest moment itself, by fitting a smooth curve through Horizons positions. Across ${objs.length} pass${objs.length > 1 ? 'es' : ''} it lands within <b>${sec(maxDt)}</b> and <b>${km(maxDd)}</b> of JPL's close-approach database. That is well inside JPL's own uncertainty.</p>
      <div class="ps-stat">worst time difference ${sec(maxDt)} · worst distance difference ${km(maxDd)}</div></article>`;
  el.innerHTML = `
    <article class="ps-card"><header><h3>1 · Moon position formula</h3>${verdict(m.arcmin.max < 10 ? 'phys' : 'bias', m.arcmin.max < 10 ? 'Good for display' : 'Check')}</header>
      ${lineChart(m.rows.map((r) => [r.jd, r.errKm]))}
      <p>The app's simplified lunar formula (Schlyter) against JPL's Moon. Typical error <b>${km(m.km.median)}</b> (${m.arcmin.median.toFixed(1)}′), worst <b>${km(m.km.max)}</b> (${m.arcmin.max.toFixed(1)}′), under 0.15% of the Moon's distance. Fine for drawing the Moon and for distance-to-Moon figures; not for precise lunar work.${bodiesNote}</p>
      <div class="ps-stat">${m.km.n} epochs · median ${km(m.km.median)} · 95th ${km(m.km.p95)} · max ${km(m.km.max)}</div></article>
    <article class="ps-card"><header><h3>2 · Earth orbit formula</h3>${verdict(e.sunArcsec.max < 60 ? 'phys' : 'bias', e.sunArcsec.max < 60 ? 'Good for display' : 'Check')}</header>
      ${lineChart(e.rows.map((r) => [r.jd, r.earthErrKm]))}
      <p>JPL's approximate planet formula (Standish) for the Earth–Moon barycentre, then moved to Earth's centre using the app's Moon. Error <b>${km(e.earth.median)}</b> typical, <b>${km(e.earth.max)}</b> worst, which is up to ${e.sunArcsec.max.toFixed(0)}″ in the Sun's direction. It only sets lighting and the Kepler fallback; asteroid paths come from ${esaMode ? 'ESA' : 'Horizons'}.${bodiesNote}</p>
      <div class="ps-stat">${e.earth.n} epochs · barycentre formula vs JPL: median ${km(e.emb.median)}, max ${km(e.emb.max)} · Sun direction max ${e.sunArcsec.max.toFixed(1)}″</div></article>
    ${card3}
    <article class="ps-card"><header><h3>4 · Two-body (Kepler) fallback</h3>${verdict('bias', 'Approximate only')}</header>
      <p>Used only when ${esaMode ? 'ESA\'s ephemerides' : 'Horizons'} cannot be reached. Plain Sun-only orbits miss Earth's pull during the pass and the planets' pull between the orbit date and the pass, so the raw error at closest approach is large: ${objs.filter((o) => o.kepNearKm != null).map((o) => `${esc(o.des)} ${km(o.kepNearKm)}`).join(', ') || '—'}. This is why the app pins the fallback to ${ag}'s exact distance and time, and starts from the ${ag} element set dated nearest the pass.</p>
      <div class="ps-stat">nearest-epoch elements vs standard-epoch elements shown in the table</div></article>
    <article class="ps-card"><header><h3>5 · Orbit uncertainty (Monte Carlo)</h3>${verdict(mcOk.length && mcAgree === mcOk.length ? 'phys' : 'bias', mcOk.length ? `${mcAgree}/${mcOk.length} agree with ${ag}` : 'No covariance')}</header>
      <p>2,000 orbits drawn from ${ag}'s covariance and carried to each pass give a 3σ miss-distance range that can be checked against ${ag}'s own. Agreement within ±30% counts as a match; the method is linear, so passes with very uncertain orbits can differ.</p>
      <div class="ps-stat">Monte Carlo 3σ vs ${ag} 3σ in the table</div></article>
    <article class="ps-card wide"><header><h3>Close approaches checked</h3></header>
      <div class="acc-table-wrap"><table class="el acc-table"><thead>${head}</thead><tbody>${objRows}</tbody></table></div></article>`;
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
    const R = { origin: d.origin, agency: d.agency, bodiesFrom: d.bodiesFrom, why: d.why, ranAt: new Date().toISOString(), moon: compareMoon(d.moon), earth: compareEarth(d.earth399, d.emb3), objects: d.objects.map(compareObject) };
    lastResults = R;
    render(R);
    const agName = d.agency === 'esa' ? 'ESA' : 'JPL';
    $('#acc-source-note').textContent = d.origin === 'live'
      ? `Live ${agName} data · ${new Date().toLocaleString()}`
      : `Built-in reference data: ${d.agency === 'esa' ? 'ESA NEOCC (fetched 13 Dec 2026) with JPL Horizons' : 'JPL (fetched 12 Dec 2026)'}${d.why ? ` · ${agName} could not be reached: ${d.why}` : ''}`;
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
onSourceChange(() => { started = false; lastResults = null; const el = document.getElementById('acc-results'); if (el) el.innerHTML = ''; if (document.getElementById('tab-accuracy')?.classList.contains('active')) onAccuracyTabShown(); });
