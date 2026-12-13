// "Uncertainty & impact risk" card: JPL Sentry status, and a Monte Carlo of the orbit uncertainty mapped to
// the close approach (see uncertainty.js for the method), shown on the Modified Target Plane.
import { monteCarlo } from './uncertainty.js';
import { EARTH_R, AU_KM, LD_KM } from './astro.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sentryCache = new Map();
export const mcResults = new Map(); // des -> result (kept for the research export)

function fmtKmPrec(km) {
  const a = Math.abs(km);
  if (a < 1) return `${(km * 1000).toFixed(0)} m`;
  if (a < 100) return `${km.toFixed(2)} km`;
  return `${Math.round(km).toLocaleString('en-GB')} km`;
}
const fmtIp = (p) => (p >= 0.01 ? `${(p * 100).toFixed(2)}%` : `1 in ${Math.round(1 / p).toLocaleString('en-GB')}`);

async function sentryFor(des) {
  if (sentryCache.has(des)) return sentryCache.get(des);
  const api = window.neoApi;
  const r = api && api.sentry ? await api.sentry(des) : { ok: false, error: 'offline preview' };
  sentryCache.set(des, r);
  return r;
}

// ESA's risk list: one row per object with a non-zero impact probability (Aegis impact monitoring).
async function esaRiskFor(ap) {
  const key = `esa:${ap.esaId || ap.des}`;
  if (sentryCache.has(key)) return sentryCache.get(key);
  const api = window.neoApi;
  const r = api && api.esa ? await api.esa.riskList() : { ok: false, error: 'offline preview' };
  const out = r.ok ? { ok: true, row: r.data.rows.find((x) => x.id === String(ap.esaId || ap.des).replace(/\s+/g, '')) || null } : r;
  sentryCache.set(key, out);
  return out;
}

function esaRiskHtml(r, ap) {
  if (!r.ok) return `<div class="note">Could not reach ESA's risk list (${esc(r.error)}).</div>`;
  const link = `<a href="https://neo.ssa.esa.int/risk-list" class="ext" target="_blank">ESA risk list ↗</a>`;
  if (!r.row) return `<div class="risk-ok">Not on ESA's risk list: ESA's Aegis system finds no possible Earth impact in the next 100 years. ${link}</div>`;
  const x = r.row;
  return `<div class="risk-listed">On ESA's risk list ${link}</div>
    <div class="kv">
      <div>Cumulative impact probability</div><div><b>${x.ipCum != null ? fmtIp(x.ipCum) : '—'}</b></div>
      <div>Most likely impact</div><div>${esc(x.viDate)} (${x.ipMax != null ? fmtIp(x.ipMax) : '—'})</div>
      <div><abbr class="term" data-term="Palermo">Palermo scale</abbr> (cumulative / max)</div><div>${x.psCum != null ? x.psCum.toFixed(2) : '—'} / ${x.psMax != null ? x.psMax.toFixed(2) : '—'}</div>
      <div><abbr class="term" data-term="Torino">Torino scale</abbr></div><div>${x.ts != null ? x.ts : '—'}</div>
      <div>Possible impact years</div><div>${x.firstYear ?? '—'}–${x.lastYear ?? '—'}</div>
      <div>Impact speed</div><div>${x.velKms != null ? `${x.velKms} km/s` : '—'}</div>
      <div>Diameter</div><div>${x.diameterM != null ? `${x.diameterM} m${x.diameterEstimated ? ' (estimated)' : ''}` : '—'}</div>
    </div>`;
}

function sentryHtml(r, des) {
  if (!r.ok) return `<div class="note">Could not reach JPL Sentry (${esc(r.error)}).</div>`;
  const d = r.data;
  const link = `<a href="https://cneos.jpl.nasa.gov/sentry/details.html#?des=${encodeURIComponent(des)}" class="ext" target="_blank">Sentry page ↗</a>`;
  if (!d.listed) {
    return d.removed
      ? `<div class="risk-ok">Removed from JPL's impact-risk list on ${esc(d.removed.slice(0, 10))}: later observations ruled out every impact.</div>`
      : `<div class="risk-ok">Not on JPL's Sentry impact-risk list: no possible Earth impact in the next 100 years is known.</div>`;
  }
  const s = d.summary || {};
  const ip = Number(s.ip), ps = Number(s.ps_cum), ts = Number(s.ts_max);
  const top = d.impactors.slice().sort((a, b) => b.ip - a.ip)[0];
  return `<div class="risk-listed">On JPL's Sentry list ${link}</div>
    <div class="kv">
      <div>Total impact probability</div><div><b>${fmtIp(ip)}</b></div>
      <div><abbr class="term" data-term="Palermo">Palermo scale</abbr> (cumulative)</div><div>${ps.toFixed(2)}</div>
      <div><abbr class="term" data-term="Torino">Torino scale</abbr> (max)</div><div>${isFinite(ts) ? ts : '—'}</div>
      <div>Possible impacts listed</div><div>${esc(s.n_imp)}${top ? ` · most likely ${esc(top.date)} (${fmtIp(top.ip)})` : ''}</div>
      <div>Impact energy</div><div>${s.energy ? `${Number(s.energy).toPrecision(2)} Mt TNT` : '—'}</div>
    </div>`;
}

function plotMTP(r, ap) {
  const W = 420, H = 300, pad = 34;
  const pts = r.points, nom = r.nominalTP;
  let span = 0;
  for (const p of pts) span = Math.max(span, Math.abs(p[0] - nom[0]), Math.abs(p[1] - nom[1]));
  span = Math.max(span * 1.25, 1e-3);
  // If Earth's capture disc is within ~4x the cloud size, include it; otherwise show the cloud alone.
  const dE = Math.hypot(nom[0], nom[1]);
  const showEarth = dE < span * 6;
  const cx = showEarth ? nom[0] / 2 : nom[0], cy = showEarth ? nom[1] / 2 : nom[1];
  const half = showEarth ? Math.max(span, dE / 2 + r.bEarth * 1.3) : span;
  const k = Math.min((W - 2 * pad) / (2 * half * 1.4), (H - 2 * pad) / (2 * half));
  const X = (x) => W / 2 + (x - cx) * k, Y = (y) => H / 2 - (y - cy) * k;
  let s = `<svg class="mtp" viewBox="0 0 ${W} ${H}">`;
  s += `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" class="frame"/>`;
  if (showEarth) {
    s += `<circle cx="${X(0)}" cy="${Y(0)}" r="${r.bEarth * k}" class="capture"/><circle cx="${X(0)}" cy="${Y(0)}" r="${EARTH_R * k}" class="earth"/>`;
    s += `<text x="${X(0)}" y="${Y(0) + EARTH_R * k + 13}" text-anchor="middle" class="lab">Earth</text>`;
  }
  const step = Math.max(1, Math.floor(pts.length / 1500));
  for (let i = 0; i < pts.length; i += step) s += `<circle cx="${X(pts[i][0]).toFixed(1)}" cy="${Y(pts[i][1]).toFixed(1)}" r="1.3" class="clone"/>`;
  s += `<circle cx="${X(nom[0])}" cy="${Y(nom[1])}" r="3.5" class="nom"/>`;
  // scale bar
  const target = half / 2, mag = Math.pow(10, Math.floor(Math.log10(target))), bar = [1, 2, 5].map((m) => m * mag).filter((b) => b <= target).pop() || mag;
  s += `<line x1="${pad}" x2="${pad + bar * k}" y1="${H - 14}" y2="${H - 14}" class="bar"/><text x="${pad}" y="${H - 19}" class="lab">${fmtKmPrec(bar)}</text>`;
  s += `<text x="${W - 8}" y="16" text-anchor="end" class="lab">Modified Target Plane · ${esc(ap.des)}</text></svg><div class="note"><abbr class="term" data-term="Modified Target Plane">What is this plane?</abbr></div>`;
  return s;
}

export function mcHtml(r, ap) {
  const cadLo = ap.distMinKm - ap.distKm, cadHi = ap.distMaxKm - ap.distKm;
  const who = ap.source === 'esa' ? 'ESA' : 'JPL CAD';
  const mcLo = r.lo3 - r.nominal, mcHi = r.hi3 - r.nominal;
  const ratio = (mcHi - mcLo) / Math.max(1e-9, cadHi - cadLo);
  const agree = ratio > 0.7 && ratio < 1.4;
  return `${plotMTP(r, ap)}
    <div class="kv">
      <div>Clones (seeded, reproducible)</div><div>${r.n.toLocaleString('en-GB')}</div>
      <div>Miss distance, 1σ</div><div>± ${fmtKmPrec(r.sd)}</div>
      <div>Miss distance, 3σ range</div><div>${fmtKmPrec(mcLo)} to +${fmtKmPrec(mcHi)}</div>
      <div>${who} 3σ range</div><div>${fmtKmPrec(cadLo)} to +${fmtKmPrec(cadHi)} <span class="${agree ? 'ok' : 'warn'}">${agree ? '✓ agrees' : `× ${ratio.toFixed(2)}`}</span></div>
      <div>Timing, 1σ</div><div>± ${r.tSigmaS < 1 ? `${(r.tSigmaS * 1000).toFixed(0)} ms` : r.tSigmaS < 120 ? `${r.tSigmaS.toFixed(1)} s` : `${(r.tSigmaS / 60).toFixed(1)} min`}</div>
      <div>Clones hitting Earth</div><div>${r.hits} of ${r.n}</div>
      <div>Earth's capture radius</div><div>${fmtKmPrec(r.bEarth)} <span class="muted">(radius enlarged by gravity at this speed)</span></div>
      <div>Covariance epoch</div><div>${r.spanDays >= 0 ? `${r.spanDays.toFixed(0)} days before the pass` : `${(-r.spanDays).toFixed(0)} days after the pass`}</div>
    </div>
    <p class="note">Each dot is one possible orbit, drawn from ${ap.source === 'esa' ? 'ESA' : 'JPL'}'s measured uncertainty and carried to the pass. ${Math.abs(r.spanDays) > 1100 ? 'The covariance is dated more than 3 years from the pass, so treat the spread as approximate. ' : ''}The cloud is where the asteroid could cross the plane through Earth's centre, square to its path.</p>`;
}

export function riskCardHtml(ap) {
  const who = ap.source === 'esa' ? 'ESA' : 'JPL';
  return `<div class="card wide risk-card" id="risk-card"><h3>Uncertainty &amp; impact risk</h3>
    <div class="risk-grid"><div id="risk-sentry"><div class="note">Checking ${who === 'ESA' ? 'ESA\'s risk list' : 'JPL Sentry'}…</div></div>
    <div id="risk-mc"><button class="btn" id="btn-mc">Run Monte Carlo · 2,000 orbits</button>
      <p class="note">A <abbr class="term" data-term="Monte Carlo">Monte Carlo</abbr>: draws possible orbits from ${who}'s <abbr class="term" data-term="covariance">covariance</abbr> and maps them to this pass, as a check against ${who}'s own 3σ range.</p></div></div></div>`;
}

export function wireRiskCard(ap, getDet, getTraj) {
  if (ap.demo) {
    document.getElementById('risk-sentry').innerHTML = '<div class="note">Demo object: no risk data.</div>';
    document.getElementById('risk-mc').innerHTML = '<div class="note">The Monte Carlo needs a real orbit covariance, so it works on real objects only.</div>';
    return;
  } else {
    const done = (html) => { const el = document.getElementById('risk-sentry'); if (el) { el.innerHTML = html; if (window.__annotate) window.__annotate(el); } };
    if (ap.source === 'esa') esaRiskFor(ap).then((r) => done(esaRiskHtml(r, ap)));
    else sentryFor(ap.des).then((r) => done(sentryHtml(r, ap.des)));
  }
  const mcEl = document.getElementById('risk-mc');
  const show = (r) => { mcEl.innerHTML = mcHtml(r, ap); };
  if (mcResults.has(ap.des)) { show(mcResults.get(ap.des)); return; }
  document.getElementById('btn-mc').addEventListener('click', async () => {
    mcEl.innerHTML = '<div class="note">Loading orbit and covariance…</div>';
    try {
      const det = await getDet(ap), traj = await getTraj(ap, det);
      const who2 = ap.source === 'esa' ? 'ESA' : 'JPL';
      if (!det || !det.covariance) throw new Error(ap.demo ? 'demo objects have no covariance' : `${who2} has no covariance for this orbit`);
      if (!traj || !['horizons', 'esa'].includes(traj.source)) throw new Error(`needs the ${ap.source === 'esa' ? 'ESA ephemeris' : 'JPL Horizons'} trajectory (not available offline)`);
      await new Promise((res) => setTimeout(res, 10));
      const r = monteCarlo({ cov: det.covariance, elements: det.orbit.elements, ca: traj.ca, n: 2000, seed: `mc:${ap.des}` });
      r.des = ap.des; r.source = ap.source; r.cad = { distKm: ap.distKm, distMinKm: ap.distMinKm, distMaxKm: ap.distMaxKm, tSigma: ap.tSigma };
      mcResults.set(ap.des, r); show(r);
    } catch (e) { mcEl.innerHTML = `<div class="note">Monte Carlo not possible: ${esc(e.message)}.</div>`; }
  });
}

export const _units = { AU_KM, LD_KM };
