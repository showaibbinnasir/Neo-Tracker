// Compare objects: any two asteroids or comets side by side, from the chosen agency (NASA/JPL or ESA).
// Objects come from a search (SBDB names and designations, plus the loaded list) or from the ⇄ button on
// the list. Shows size to scale, both orbits from above, every Earth close approach 1900-2200 and a table
// of physical, orbital, observational and risk figures with how A and B differ.
import { AU_KM, LD_KM, nowJd, fmtUtc, stateFromElements, earthHelio, perifocalToEcl } from './astro.js';
import { normalizeApproach, estimateDiameterKm, loadDetails } from './data.js';
import { getSource, src, onSourceChange } from './source.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const api = () => (typeof window !== 'undefined' ? window.neoApi : null);
const DEG = Math.PI / 180;
const KEY = 'neo.cmpObjects';
const ASSUMED_DENSITY = 2000; // kg/m^3, for the "if it hit" energy only
const V_ESC = 11.186; // km/s, Earth's escape speed

// ------------------------------------------------------------------------------------------------- figures
const num = (v) => { const n = typeof v === 'object' && v ? Number(v.value) : Number(v); return Number.isFinite(n) ? n : null; };

// Everything shown for one object, from SBDB- or ESA-shaped details plus its Earth approaches.
export function metrics(obj, jdNow = nowJd()) {
  const d = obj.details || {};
  const el = (d.orbit && d.orbit.elements) || {};
  const e = num(el.e), i = num(el.i);
  let a = num(el.a), q = num(el.q);
  if (a == null && q != null && e != null && e < 1) a = q / (1 - e);
  if (q == null && a != null && e != null) q = a * (1 - e);
  const Q = a != null && e != null && e < 1 ? a * (1 + e) : null;
  const periodYears = a != null && e != null && e < 1 ? Math.pow(a, 1.5) : null;
  const phys = d.phys || {};
  const H = num(phys.H) ?? num(d.esa && d.esa.H) ?? (obj.row ? obj.row.H : null);
  const albedo = num(phys.albedo);
  const measured = num(phys.diameter);
  let diameterKm = measured, dMin = null, dMax = null, diameterNote = 'measured';
  if (diameterKm == null && H != null) {
    diameterKm = estimateDiameterKm(H, albedo ?? 0.14);
    if (albedo == null) { dMin = estimateDiameterKm(H, 0.25); dMax = estimateDiameterKm(H, 0.05); diameterNote = 'estimated from H'; } else diameterNote = 'from H and albedo';
  }
  const moidAu = d.orbit && d.orbit.moid != null ? Number(d.orbit.moid) : null;
  const aps = (obj.approaches || []).slice().sort((x, y) => x.jd - y.jd);
  const next = aps.find((p) => p.jd >= jdNow) || null;
  const last = aps.filter((p) => p.jd < jdNow).at(-1) || null;
  const closest = aps.length ? aps.reduce((m, p) => (p.distKm < m.distKm ? p : m)) : null;
  const vInf = next && next.vInf ? next.vInf : closest && closest.vInf ? closest.vInf : null;
  let energyMt = null;
  if (diameterKm != null && vInf != null) {
    const r = (diameterKm * 1000) / 2, m = ASSUMED_DENSITY * (4 / 3) * Math.PI * r ** 3;
    const v = Math.sqrt(vInf ** 2 + V_ESC ** 2) * 1000;
    energyMt = (0.5 * m * v * v) / 4.184e15;
  }
  const risk = obj.risk || null;
  return {
    des: obj.des, name: obj.name || d.fullname || obj.des,
    kind: d.kind || '', isComet: /^c/.test(d.kind || '') || (obj.row && obj.row.isComet),
    classCode: d.orbitClass ? d.orbitClass.code : null, className: d.orbitClass ? d.orbitClass.name : null,
    pha: !!d.pha, neo: d.neo !== false,
    a, e, i, q, Q, periodYears, om: num(el.om), w: num(el.w), ma: num(el.ma), epoch: d.orbit ? Number(d.orbit.epoch) : null,
    H, albedo, diameterKm, dMin, dMax, diameterNote,
    rotH: num(phys.rot_per), spec: (phys.spec_T && phys.spec_T.value) || (phys.spec_B && phys.spec_B.value) || null,
    moidKm: moidAu != null ? moidAu * AU_KM : null,
    nObs: d.orbit ? d.orbit.nObs ?? null : null, firstObs: d.orbit ? d.orbit.firstObs || null : null, lastObs: d.orbit ? d.orbit.lastObs || null : null,
    condition: d.orbit && d.orbit.conditionCode != null ? String(d.orbit.conditionCode) : null,
    approaches: aps, next, last, closest, nWithin1LD: aps.filter((p) => p.distKm <= LD_KM).length,
    vInf, energyMt, risk, demo: !!d.demo,
  };
}

// How A differs from B, in words. kind: 'ratio' (sizes), 'diff' (plain units), 'closer' (distances), 'later'.
export function contrast(a, b, kind, unit = '', digits = 2) {
  if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) return '';
  if (kind === 'ratio') {
    if (a === b) return 'same';
    const big = a > b ? 'A' : 'B', r = Math.max(a, b) / Math.min(a, b);
    return Number.isFinite(r) ? `${big} ${r >= 10 ? r.toFixed(0) : r.toFixed(1)}× larger` : '';
  }
  if (kind === 'closer') {
    if (a === b) return 'same';
    const near = a < b ? 'A' : 'B', r = Math.max(a, b) / Math.max(1e-9, Math.min(a, b));
    return `${near} ${r >= 10 ? r.toFixed(0) : r.toFixed(1)}× closer`;
  }
  const dlt = b - a;
  if (Math.abs(dlt) < 10 ** -digits / 2) return 'same';
  return `B ${dlt > 0 ? '+' : '−'}${Math.abs(dlt).toFixed(digits)}${unit}`;
}

// Orbit as a top-down (ecliptic x, y) polyline in au.
export function orbitPath(m, n = 240) {
  if (m.a == null || m.e == null || m.e >= 1 || m.i == null || m.om == null || m.w == null) return [];
  const b = m.a * Math.sqrt(1 - m.e * m.e), pts = [];
  for (let k = 0; k <= n; k++) {
    const E = (2 * Math.PI * k) / n;
    const p = perifocalToEcl(m.a * (Math.cos(E) - m.e), b * Math.sin(E), m.om * DEG, m.i * DEG, m.w * DEG);
    pts.push([p[0], p[1]]);
  }
  return pts;
}

export function positionNow(m, jd = nowJd()) {
  if (m.a == null || m.e == null || m.e >= 1 || m.ma == null || !m.epoch) return null;
  try { const s = stateFromElements({ a: m.a, e: m.e, i: m.i, om: m.om, w: m.w, ma: m.ma, epoch: m.epoch }, jd); return [s.p[0] / AU_KM, s.p[1] / AU_KM]; } catch (_) { return null; }
}

// A familiar thing about as big as d (km), for a sense of scale.
const REFS = [
  ['a double-decker bus', 0.011], ['a blue whale', 0.03], ['the Statue of Liberty', 0.093], ['a football pitch', 0.105],
  ['the Eiffel Tower', 0.33], ['the Burj Khalifa', 0.83], ['Central Park (long side)', 4.0], ['Mount Everest (height)', 8.85],
  ['Greater London (width)', 50],
];
export function sizeReference(dKm) {
  if (!(dKm > 0)) return null;
  let best = REFS[0];
  for (const r of REFS) if (Math.abs(Math.log(r[1] / dKm)) < Math.abs(Math.log(best[1] / dKm))) best = r;
  return { name: best[0], km: best[1], ratio: dKm / best[1] };
}

// ------------------------------------------------------------------------------------------------- loading
const slots = [null, null];
let getRows = () => [], toast = () => {}, gen = 0;

function save() { try { localStorage.setItem(KEY, JSON.stringify(slots.map((s) => (s ? { des: s.des, name: s.name } : null)))); } catch (_) { /* ignore */ } }
function restore() { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return Array.isArray(v) ? v : [null, null]; } catch (_) { return [null, null]; } }
const compactId = (des) => { const s = String(des || '').trim().replace(/^\((\d+)\).*$/, '$1'); if (/^\d{4}\s+[A-Z]{1,2}\d*$/.test(s)) return s.replace(/\s+/g, ''); if (/^\d+(\s|$)/.test(s)) return s.split(/\s+/)[0]; return s.replace(/\s+/g, ''); };

async function loadObject(des, name) {
  const a = api();
  const row = getRows().find((r) => r.des === des) || null;
  const obj = { des, name: name || (row && row.name) || des, row, source: getSource(), details: null, approaches: [], risk: null, warn: [] };
  if (!a || (row && row.demo)) {
    if (!row) throw new Error('No connection, and the object is not in the loaded list.');
    obj.details = await loadDetails(row);
    obj.approaches = [row];
    obj.warn.push('Demonstration data');
    return obj;
  }
  if (getSource() === 'esa') {
    const res = await a.esa.object(compactId(des));
    if (!res.ok) throw new Error(`ESA has no record of ${des}: ${res.error}. ESA's catalogue covers near-Earth objects only.`);
    obj.details = res.data;
    const cl = (res.data.esa && res.data.esa.clolin) || [];
    obj.approaches = cl.filter((c) => c.body === 'EARTH').map((c) => ({ jd: c.jd, distKm: c.nomAu * AU_KM, distLD: (c.nomAu * AU_KM) / LD_KM, distMinKm: c.minAu * AU_KM, vRel: null, vInf: null }));
    if (row && row.vInf) for (const p of obj.approaches) if (Math.abs(p.jd - row.jd) < 2) { p.vRel = row.vRel; p.vInf = row.vInf; }
    const rk = res.data.esa && res.data.esa.risk;
    obj.risk = rk && rk.listed !== false && (rk.ipCum != null || rk.ipMax != null) ? { listed: true, ip: rk.ipCum ?? rk.ipMax, ps: rk.psCum ?? rk.psMax, ts: rk.ts, source: 'ESA risk list' } : { listed: false, source: 'ESA risk list' };
    return obj;
  }
  const [d, ca, sn] = await Promise.all([a.sbdbLookup(des), a.closeApproaches({ des, distMaxAu: 0.2 }), a.sentry ? a.sentry(des) : Promise.resolve({ ok: false })]);
  if (!d.ok) {
    if (row) { obj.details = await loadDetails(row); obj.warn.push(`JPL lookup failed (${d.error}); figures from the list only`); } else throw new Error(`JPL could not find ${des}: ${d.error}`);
  } else obj.details = d.data;
  obj.name = (d.ok && d.data.fullname) || obj.name;
  obj.approaches = ca.ok ? ca.data.rows.filter((r) => !r.body || r.body === 'Earth').map((r) => normalizeApproach({ ...r, source: 'nasa' })) : row ? [row] : [];
  if (sn.ok) {
    const s = sn.data;
    if (s.listed && s.summary) obj.risk = { listed: true, ip: Number(s.summary.ip), ps: Number(s.summary.ps_cum), ts: s.summary.ts_max != null ? Number(s.summary.ts_max) : null, nImp: Number(s.summary.n_imp), source: 'JPL Sentry' };
    else obj.risk = { listed: false, removed: s.removed, source: 'JPL Sentry' };
  }
  return obj;
}

export async function setSlot(k, des, name) {
  const my = ++gen;
  slots[k] = { des, name: name || des, loading: true };
  save(); render();
  try {
    const obj = await loadObject(des, name);
    if (slots[k] && slots[k].des === des) { slots[k] = { ...obj, loading: false }; save(); }
  } catch (e) {
    if (slots[k] && slots[k].des === des) slots[k] = { des, name: name || des, loading: false, error: e.message };
  }
  if (my) render();
}

// From the list's ⇄ button: first empty slot, otherwise replace B.
export function addToCompare(row) {
  if (slots[0] && slots[0].des === row.des) return 0;
  if (slots[1] && slots[1].des === row.des) return 1;
  const k = !slots[0] ? 0 : !slots[1] ? 1 : 1;
  setSlot(k, row.des, row.name);
  toast(`${row.name} added to Compare as ${k === 0 ? 'A' : 'B'}`, 2500);
  return k;
}

// ------------------------------------------------------------------------------------------------- search
let searchTimer = null;
async function search(k, q) {
  const box = $(`#oc-sug-${k}`);
  const t = q.trim().toLowerCase();
  if (t.length < 2) { box.hidden = true; return; }
  const local = getRows().filter((r) => r.name.toLowerCase().includes(t) || r.des.toLowerCase().includes(t)).slice(0, 8).map((r) => ({ des: r.des, name: r.name, note: 'in the list' }));
  const draw = (remote, busy, err) => {
    const seen = new Set(local.map((m) => m.des));
    const all = [...local, ...remote.filter((m) => !seen.has(m.des))];
    box.innerHTML = (all.length ? all.map((m) => `<button type="button" data-des="${esc(m.des)}" data-name="${esc(m.name)}"><b>${esc(m.name)}</b>${m.note ? `<i>${esc(m.note)}</i>` : ''}</button>`).join('') : '')
      + (busy ? '<div class="oc-note">Searching JPL\u2019s small-body database\u2026</div>' : '') + (err ? `<div class="oc-note">${esc(err)}</div>` : '')
      + (!all.length && !busy && !err ? '<div class="oc-note">No match. Try a number (99942), a name (Apophis) or a designation (2024 MK).</div>' : '');
    box.hidden = false;
    box.querySelectorAll('button').forEach((b) => b.addEventListener('mousedown', (ev) => { ev.preventDefault(); pick(k, b.dataset.des, b.dataset.name); }));
  };
  const a = api();
  if (!a || !a.sbdbSearch) { draw([], false, local.length ? '' : 'Search beyond the list needs a connection.'); return; }
  draw([], true);
  const res = await a.sbdbSearch(q.trim());
  if ($(`#oc-q-${k}`).value.trim().toLowerCase() !== t) return;
  draw(res.ok ? res.data.matches : [], false, res.ok ? '' : `Search failed: ${res.error}`);
}
function pick(k, des, name) {
  $(`#oc-sug-${k}`).hidden = true;
  $(`#oc-q-${k}`).value = '';
  setSlot(k, des, name);
}

// ------------------------------------------------------------------------------------------------- drawing
const fmt = (v, d = 2) => (v == null || !Number.isFinite(v) ? '—' : Math.abs(v) >= 1e4 ? Math.round(v).toLocaleString('en-GB') : v.toFixed(d));
const fmtKmS = (km) => (km == null ? '—' : km < 1 ? `${Math.round(km * 1000)} m` : km < 100 ? `${km.toFixed(2)} km` : `${Math.round(km).toLocaleString('en-GB')} km`);
const fmtDist = (km) => (km == null ? '—' : `${fmtKmS(km)} (${(km / LD_KM).toFixed(km < LD_KM ? 3 : 2)} LD)`);
const fmtIp = (p) => (!(p > 0) ? '—' : p >= 1e-3 ? `${(p * 100).toFixed(3)}%` : `1 in ${Math.round(1 / p).toLocaleString('en-GB')}`);
const fmtE = (mt) => (mt == null ? '—' : mt < 1e-3 ? `${(mt * 1e6).toFixed(0)} t TNT` : mt < 1 ? `${(mt * 1000).toFixed(1)} kt TNT` : `${fmt(mt, 1)} Mt TNT`);
const date = (jd) => fmtUtc(jd).slice(0, 10);

function sizeSvg(A, B) {
  const items = [A, B].filter((m) => m && m.diameterKm);
  if (!items.length) return '<p class="muted">No size known.</p>';
  const max = Math.max(...items.map((m) => m.diameterKm)), W = 520, H = 250, R = 84;
  const ref = sizeReference(max);
  const cx = [150, 370];
  let s = `<svg class="oc-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Sizes to scale">`;
  [A, B].forEach((m, k) => {
    if (!m || !m.diameterKm) return;
    const r = Math.max(1.2, (m.diameterKm / max) * R);
    s += `<circle cx="${cx[k]}" cy="${96}" r="${r}" class="oc-body ${k ? 'b' : 'a'}"><title>${esc(m.name)}: ${fmtKmS(m.diameterKm)}</title></circle>`;
    s += `<text x="${cx[k]}" y="200" text-anchor="middle" class="oc-lbl">${k ? 'B' : 'A'} · ${fmtKmS(m.diameterKm)}${m.diameterNote !== 'measured' ? '*' : ''}</text>`;
  });
  if (ref) {
    const w = (ref.km / max) * 2 * R;
    if (w > 4 && w < 400) s += `<line x1="${W / 2 - w / 2}" x2="${W / 2 + w / 2}" y1="226" y2="226" class="oc-ref"/><line x1="${W / 2 - w / 2}" x2="${W / 2 - w / 2}" y1="221" y2="231" class="oc-ref"/><line x1="${W / 2 + w / 2}" x2="${W / 2 + w / 2}" y1="221" y2="231" class="oc-ref"/><text x="${W / 2}" y="246" text-anchor="middle" class="oc-lbl dim">↔ ${esc(ref.name)}, same scale</text>`;
  }
  return `${s}</svg>`;
}

function orbitSvg(A, B, jd) {
  const ms = [A, B].filter(Boolean);
  const paths = ms.map((m) => orbitPath(m));
  const reach = Math.max(1.7, ...ms.map((m) => (m.Q != null ? Math.min(m.Q, 60) : 0)));
  const S = 170 / reach, C = 190;
  const P = ([x, y]) => `${(C + x * S).toFixed(1)},${(C - y * S).toFixed(1)}`;
  let s = `<svg class="oc-svg" viewBox="0 0 380 380" role="img" aria-label="Orbits seen from above the plane of Earth's orbit">`;
  for (const [r, n] of [[0.387, 'Mercury'], [0.723, 'Venus'], [1, 'Earth'], [1.524, 'Mars'], [5.2, 'Jupiter']]) {
    if (r * S > 186) continue;
    s += `<circle cx="${C}" cy="${C}" r="${(r * S).toFixed(1)}" class="oc-planet${n === 'Earth' ? ' earth' : ''}"><title>${n}'s orbit</title></circle>`;
  }
  const ep = earthHelio(jd).p.map((v) => v / AU_KM);
  s += `<circle cx="${C}" cy="${C}" r="4" class="oc-sun"/><circle cx="${(C + ep[0] * S).toFixed(1)}" cy="${(C - ep[1] * S).toFixed(1)}" r="3.5" class="oc-earth"><title>Earth today</title></circle>`;
  [A, B].forEach((m, k) => {
    if (!m) return;
    const pts = orbitPath(m);
    if (pts.length) s += `<polyline points="${pts.map(P).join(' ')}" class="oc-orbit ${k ? 'b' : 'a'}"><title>${esc(m.name)}</title></polyline>`;
    const now = positionNow(m, jd);
    if (now && Math.hypot(...now) < reach * 1.1) s += `<circle cx="${(C + now[0] * S).toFixed(1)}" cy="${(C - now[1] * S).toFixed(1)}" r="4" class="oc-dot ${k ? 'b' : 'a'}"><title>${esc(m.name)} today</title></circle><text x="${(C + now[0] * S + 7).toFixed(1)}" y="${(C - now[1] * S + 4).toFixed(1)}" class="oc-lbl">${k ? 'B' : 'A'}</text>`;
  });
  const open = ms.filter((m) => m.e != null && m.e >= 1);
  s += `<text x="8" y="372" class="oc-lbl dim">Grey rings: planets' orbits · dots: positions today${open.length ? ' · open orbit not drawn' : ''}</text>`;
  return `${s}</svg>`;
}

function approachSvg(A, B, jd) {
  const all = [A, B].filter(Boolean).flatMap((m) => m.approaches);
  if (!all.length) return '<p class="muted">No Earth approaches listed.</p>';
  const W = 720, H = 240, L = 56, Rm = 14, T = 14, Bm = 34;
  const y0 = Math.min(...all.map((p) => p.jd)), y1 = Math.max(...all.map((p) => p.jd), jd + 365);
  const yr = (j) => 2000 + (j - 2451545) / 365.25;
  const xa = yr(y0), xb = yr(y1);
  const X = (j) => L + ((yr(j) - xa) / Math.max(1, xb - xa)) * (W - L - Rm);
  const lo = Math.log10(Math.max(0.005, Math.min(...all.map((p) => p.distLD || p.distKm / LD_KM)) * 0.7)), hi = Math.log10(Math.max(2, ...all.map((p) => p.distLD || p.distKm / LD_KM)) * 1.3);
  const Y = (ld) => T + ((hi - Math.log10(ld)) / (hi - lo)) * (H - T - Bm);
  let s = `<svg class="oc-svg wide" viewBox="0 0 ${W} ${H}" role="img" aria-label="Earth close approaches over time">`;
  for (let p = Math.ceil(lo); p <= Math.floor(hi); p++) { const v = 10 ** p; s += `<line x1="${L}" x2="${W - Rm}" y1="${Y(v)}" y2="${Y(v)}" class="oc-grid"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" class="oc-lbl dim">${v >= 1 ? v : v.toFixed(-p)} LD</text>`; }
  if (1 >= 10 ** lo && 1 <= 10 ** hi) s += `<text x="${W - Rm}" y="${Y(1) - 4}" text-anchor="end" class="oc-lbl dim">Moon's distance</text>`;
  const step = xb - xa > 150 ? 50 : xb - xa > 60 ? 20 : xb - xa > 20 ? 5 : 1;
  for (let yv = Math.ceil(xa / step) * step; yv <= xb; yv += step) { const j = 2451545 + (yv - 2000) * 365.25; s += `<text x="${X(j)}" y="${H - 12}" text-anchor="middle" class="oc-lbl dim">${yv}</text>`; }
  s += `<line x1="${X(jd)}" x2="${X(jd)}" y1="${T}" y2="${H - Bm}" class="oc-now"/><text x="${X(jd) + 4}" y="${T + 10}" class="oc-lbl dim">today</text>`;
  [A, B].forEach((m, k) => {
    if (!m) return;
    for (const p of m.approaches) {
      const ld = p.distLD || p.distKm / LD_KM;
      s += `<circle cx="${X(p.jd).toFixed(1)}" cy="${Y(ld).toFixed(1)}" r="${p === m.closest ? 5 : 3.2}" class="oc-dot ${k ? 'b' : 'a'}${p.jd < jd ? ' past' : ''}"><title>${k ? 'B' : 'A'} ${esc(m.name)}: ${date(p.jd)}, ${fmtDist(p.distKm)}</title></circle>`;
    }
  });
  return `${s}</svg>`;
}

function rowsHtml(A, B) {
  const r = (label, a, b, c = '', tip = '') => `<tr><td${tip ? ` class="term" data-tip-text="${esc(tip)}"` : ''}>${label}</td><td>${a}</td><td>${b}</td><td class="oc-c">${c}</td></tr>`;
  const v = (m, f) => (m ? f(m) : '—');
  const g = (m, k) => (m ? m[k] : null);
  const sec = (t) => `<tr class="oc-sec"><td colspan="4">${t}</td></tr>`;
  const riskTxt = (m) => (!m.risk ? '—' : m.risk.listed ? `${fmtIp(m.risk.ip)} · Palermo ${fmt(m.risk.ps, 2)}${m.risk.ts != null ? ` · Torino ${m.risk.ts}` : ''}` : 'Not on the list');
  return [
    sec('Size and surface'),
    r('Diameter', v(A, (m) => `${fmtKmS(m.diameterKm)}${m.dMin ? ` <span class="muted">(${fmtKmS(m.dMin)}–${fmtKmS(m.dMax)})</span>` : ''}`), v(B, (m) => `${fmtKmS(m.diameterKm)}${m.dMin ? ` <span class="muted">(${fmtKmS(m.dMin)}–${fmtKmS(m.dMax)})</span>` : ''}`), contrast(g(A, 'diameterKm'), g(B, 'diameterKm'), 'ratio'), 'Measured where known; otherwise estimated from H, with the range for albedo 0.25 to 0.05.'),
    r('Absolute magnitude H', v(A, (m) => fmt(m.H, 2)), v(B, (m) => fmt(m.H, 2)), contrast(g(A, 'H'), g(B, 'H'), 'diff', '', 2), 'Brightness at a standard distance; lower means bigger or more reflective.'),
    r('Albedo', v(A, (m) => fmt(m.albedo, 3)), v(B, (m) => fmt(m.albedo, 3)), contrast(g(A, 'albedo'), g(B, 'albedo'), 'diff', '', 3)),
    r('Rotation period', v(A, (m) => (m.rotH ? `${fmt(m.rotH, 2)} h` : '—')), v(B, (m) => (m.rotH ? `${fmt(m.rotH, 2)} h` : '—')), contrast(g(A, 'rotH'), g(B, 'rotH'), 'diff', ' h', 2)),
    r('Spectral type', v(A, (m) => esc(m.spec || '—')), v(B, (m) => esc(m.spec || '—'))),
    sec('Orbit around the Sun'),
    r('Orbit class', v(A, (m) => `${esc(m.className || m.classCode || '—')}${m.pha ? ' <span class="badge pha">PHA</span>' : ''}`), v(B, (m) => `${esc(m.className || m.classCode || '—')}${m.pha ? ' <span class="badge pha">PHA</span>' : ''}`), A && B ? (A.classCode === B.classCode ? 'same' : 'different') : ''),
    r('Semi-major axis a', v(A, (m) => `${fmt(m.a, 4)} au`), v(B, (m) => `${fmt(m.a, 4)} au`), contrast(g(A, 'a'), g(B, 'a'), 'diff', ' au', 4), 'Average distance from the Sun; Earth is 1 au.'),
    r('Eccentricity e', v(A, (m) => fmt(m.e, 4)), v(B, (m) => fmt(m.e, 4)), contrast(g(A, 'e'), g(B, 'e'), 'diff', '', 4), '0 is a circle; closer to 1 is more stretched.'),
    r('Inclination i', v(A, (m) => `${fmt(m.i, 2)}°`), v(B, (m) => `${fmt(m.i, 2)}°`), contrast(g(A, 'i'), g(B, 'i'), 'diff', '°', 2), "Tilt to the plane of Earth's orbit."),
    r('Closest to the Sun q', v(A, (m) => `${fmt(m.q, 3)} au`), v(B, (m) => `${fmt(m.q, 3)} au`), contrast(g(A, 'q'), g(B, 'q'), 'diff', ' au', 3)),
    r('Farthest from the Sun Q', v(A, (m) => `${fmt(m.Q, 3)} au`), v(B, (m) => `${fmt(m.Q, 3)} au`), contrast(g(A, 'Q'), g(B, 'Q'), 'diff', ' au', 3)),
    r('Orbital period', v(A, (m) => (m.periodYears ? `${fmt(m.periodYears, 2)} yr (${Math.round(m.periodYears * 365.25)} d)` : '—')), v(B, (m) => (m.periodYears ? `${fmt(m.periodYears, 2)} yr (${Math.round(m.periodYears * 365.25)} d)` : '—')), contrast(g(A, 'periodYears'), g(B, 'periodYears'), 'diff', ' yr', 2)),
    r('Closest possible to Earth\u2019s orbit (MOID)', v(A, (m) => fmtDist(m.moidKm)), v(B, (m) => fmtDist(m.moidKm)), contrast(g(A, 'moidKm'), g(B, 'moidKm'), 'closer'), 'Minimum Orbit Intersection Distance: how close the two orbits come, wherever the planets are.'),
    sec('Earth close approaches (1900–2200)'),
    r('Next approach', v(A, (m) => (m.next ? `${date(m.next.jd)} · ${fmtDist(m.next.distKm)}` : 'none listed')), v(B, (m) => (m.next ? `${date(m.next.jd)} · ${fmtDist(m.next.distKm)}` : 'none listed')), A && B && A.next && B.next ? (A.next.jd < B.next.jd ? 'A comes first' : 'B comes first') : ''),
    r('Closest approach on record', v(A, (m) => (m.closest ? `${date(m.closest.jd)} · ${fmtDist(m.closest.distKm)}` : '—')), v(B, (m) => (m.closest ? `${date(m.closest.jd)} · ${fmtDist(m.closest.distKm)}` : '—')), contrast(A && A.closest && A.closest.distKm, B && B.closest && B.closest.distKm, 'closer')),
    r('Speed at that approach', v(A, (m) => (m.closest && m.closest.vRel ? `${fmt(m.closest.vRel, 2)} km/s` : '—')), v(B, (m) => (m.closest && m.closest.vRel ? `${fmt(m.closest.vRel, 2)} km/s` : '—')), contrast(A && A.closest && A.closest.vRel, B && B.closest && B.closest.vRel, 'diff', ' km/s', 2)),
    r('Approaches within 0.2 au', v(A, (m) => m.approaches.length), v(B, (m) => m.approaches.length)),
    r('Approaches inside the Moon\u2019s distance', v(A, (m) => m.nWithin1LD), v(B, (m) => m.nWithin1LD)),
    sec('Impact risk and how well it is known'),
    r('Impact monitoring', v(A, riskTxt), v(B, riskTxt), '', 'Cumulative impact probability, Palermo and Torino scales from the chosen agency\u2019s impact monitoring.'),
    r('Energy if it hit (hypothetical)', v(A, (m) => fmtE(m.energyMt)), v(B, (m) => fmtE(m.energyMt)), contrast(g(A, 'energyMt'), g(B, 'energyMt'), 'ratio'), `Illustration only: a sphere of the diameter shown, density ${ASSUMED_DENSITY} kg/m\u00b3, arriving at its approach speed plus Earth's pull. Not a prediction.`),
    r('Observations used', v(A, (m) => (m.nObs != null ? m.nObs : '—')), v(B, (m) => (m.nObs != null ? m.nObs : '—'))),
    r('Observed from–to', v(A, (m) => (m.firstObs ? `${esc(m.firstObs)} → ${esc(m.lastObs || '?')}` : '—')), v(B, (m) => (m.firstObs ? `${esc(m.firstObs)} → ${esc(m.lastObs || '?')}` : '—'))),
    r('Orbit quality (condition code)', v(A, (m) => esc(m.condition ?? '—')), v(B, (m) => esc(m.condition ?? '—')), '', '0 is the best-known orbit, 9 the least.'),
  ].join('');
}

function summary(A, B) {
  if (!A || !B) return '';
  const bits = [];
  const c = contrast(A.diameterKm, B.diameterKm, 'ratio');
  if (c && c !== 'same') { const big = A.diameterKm > B.diameterKm ? A : B, small = big === A ? B : A; bits.push(`${esc(big.name)} is about ${(big.diameterKm / small.diameterKm).toFixed(big.diameterKm / small.diameterKm >= 10 ? 0 : 1)} times wider than ${esc(small.name)}`); }
  if (A.closest && B.closest) { const n = A.closest.distKm < B.closest.distKm ? A : B; bits.push(`${esc(n.name)} has the closer recorded pass (${fmtDist(n.closest.distKm)} on ${date(n.closest.jd)})`); }
  if (A.next && B.next) { const f = A.next.jd < B.next.jd ? A : B; bits.push(`${esc(f.name)} returns first, on ${date(f.next.jd)}`); }
  if (A.periodYears && B.periodYears) bits.push(`their years last ${fmt(A.periodYears, 2)} and ${fmt(B.periodYears, 2)} Earth years`);
  return bits.length ? `<p class="oc-summary">${bits.join('; ')}.</p>` : '';
}

function slotHtml(k) {
  const s = slots[k], tag = k ? 'B' : 'A';
  let body;
  if (!s) body = '<div class="oc-empty">Empty. Search above, or press <b>⇄</b> on any object in the list.</div>';
  else if (s.loading || s.pending) body = `<div class="oc-empty">Loading ${esc(s.name)} from ${esc(src().long)}\u2026</div>`;
  else if (s.error) body = `<div class="oc-empty err">${esc(s.error)}</div>`;
  else {
    const m = metrics(s);
    body = `<div class="oc-head"><b>${esc(m.name)}</b><span>${esc(m.className || m.classCode || (m.isComet ? 'Comet' : 'Asteroid'))}${m.pha ? ' <span class="badge pha">PHA</span>' : ''}${m.demo ? ' <span class="badge demo">DEMO</span>' : ''}</span>
      <span class="muted">${fmtKmS(m.diameterKm)} across${m.diameterNote !== 'measured' ? ' (est.)' : ''} · ${m.next ? `next pass ${date(m.next.jd)}` : 'no upcoming pass listed'}</span>${s.warn && s.warn.length ? `<span class="muted">${esc(s.warn.join('; '))}</span>` : ''}</div>`;
  }
  return `<div class="oc-slot ${k ? 'b' : 'a'}"><div class="oc-tag">${tag}</div>
    <div class="oc-search"><input id="oc-q-${k}" type="search" placeholder="Search name or designation (e.g. Apophis, 2024 MK)" autocomplete="off" spellcheck="false" aria-label="Search object ${tag}"><div class="oc-sug" id="oc-sug-${k}" hidden></div></div>
    ${body}${s ? `<button class="btn oc-clear" data-k="${k}" title="Remove ${tag}">\u2715</button>` : ''}</div>`;
}

export let lastObjects = null;
function render() {
  const el = $('#oc-body');
  if (!el) return;
  $('#oc-slots').innerHTML = `${slotHtml(0)}<button class="btn oc-swap" id="oc-swap" title="Swap A and B">\u21c4</button>${slotHtml(1)}`;
  for (const k of [0, 1]) {
    const inp = $(`#oc-q-${k}`);
    inp.addEventListener('input', () => { clearTimeout(searchTimer); const q = inp.value; searchTimer = setTimeout(() => search(k, q), 350); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(searchTimer); const first = $(`#oc-sug-${k} button`); if (first && !$(`#oc-sug-${k}`).hidden) pick(k, first.dataset.des, first.dataset.name); else if (inp.value.trim()) pick(k, inp.value.trim()); } if (e.key === 'Escape') $(`#oc-sug-${k}`).hidden = true; });
    inp.addEventListener('blur', () => setTimeout(() => { const b = $(`#oc-sug-${k}`); if (b) b.hidden = true; }, 150));
  }
  document.querySelectorAll('.oc-clear').forEach((b) => b.addEventListener('click', () => { slots[Number(b.dataset.k)] = null; save(); render(); }));
  $('#oc-swap').addEventListener('click', () => { slots.reverse(); save(); render(); });
  const ready = slots.map((s) => (s && !s.loading && !s.error && s.details ? metrics(s) : null));
  const [A, B] = ready;
  lastObjects = A || B ? { A, B, source: src().long, at: new Date().toISOString() } : null;
  if (!A && !B) { el.innerHTML = ''; return; }
  const jd = nowJd();
  el.innerHTML = `${summary(A, B)}
    <div class="ps-grid oc-grid">
      <article class="ps-card"><header><h3>Size, to scale</h3></header>${sizeSvg(A, B)}<p class="muted">* estimated from brightness (H); the true size can be about 2\u00d7 either way.</p></article>
      <article class="ps-card"><header><h3>Orbits from above</h3></header>${orbitSvg(A, B, jd)}</article>
      <article class="ps-card wide"><header><h3>Every Earth close approach, 1900\u20132200</h3></header>${approachSvg(A, B, jd)}<p class="muted">Distance on a log scale in lunar distances (LD); larger dots mark each object's closest pass. Listed within 0.2 au (NASA) or as published by ESA.</p></article>
      <article class="ps-card wide"><header><h3>Side by side</h3><span class="ps-verdict chance">${esc(src().long)}</span></header>
        <div class="acc-table-wrap"><table class="el acc-table oc-table"><thead><tr><th></th><th class="a">A \u00b7 ${esc(A ? A.name : '—')}</th><th class="b">B \u00b7 ${esc(B ? B.name : '—')}</th><th>Difference</th></tr></thead><tbody>${rowsHtml(A, B)}</tbody></table></div>
      </article>
    </div>`;
  if (window.__annotate) window.__annotate(el);
}

export function initObjects(opts) {
  getRows = opts.getRows || getRows;
  toast = opts.toast || toast;
  const saved = restore();
  saved.forEach((s, k) => { if (s && s.des) slots[k] = { des: s.des, name: s.name, pending: true }; });
  onSourceChange(() => { slots.forEach((s, k) => { if (s && s.des) slots[k] = { des: s.des, name: s.name, pending: true }; }); if (started) reloadPending(); });
}
let started = false;
function reloadPending() { slots.forEach((s, k) => { if (s && s.pending) setSlot(k, s.des, s.name); }); render(); }
export function onObjectsTabShown() { started = true; reloadPending(); render(); }
