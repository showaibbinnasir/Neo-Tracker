// JPL API client with disk cache. Runs in the Electron main process.
// Uses Electron's net.fetch (Chromium network stack, honours Windows proxy settings)
// and falls back to Node's global fetch when run outside Electron (tests).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let netFetch = globalThis.fetch;
try { const { net } = require('electron'); if (net && net.fetch) netFetch = net.fetch.bind(net); } catch (_) { /* not in electron */ }

const CAD_URL = 'https://ssd-api.jpl.nasa.gov/cad.api';
const SBDB_URL = 'https://ssd-api.jpl.nasa.gov/sbdb.api';
const HORIZONS_URL = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const SBDB_QUERY_URL = 'https://ssd-api.jpl.nasa.gov/sbdb_query.api';
const SENTRY_URL = 'https://ssd-api.jpl.nasa.gov/sentry.api';

const HOUR = 3600e3;
const TTL = {
  cad: 3 * HOUR, sbdb: 7 * 24 * HOUR, horizons: 7 * 24 * HOUR, sbdbq: 7 * 24 * HOUR, sentry: 24 * HOUR,
  esalist: 6 * HOUR, esaobj: 24 * HOUR, esaeph: 7 * 24 * HOUR, esarisk: 24 * HOUR, esacat: 7 * 24 * HOUR, esaenc: 24 * HOUR,
};

let cacheDir = null;

function init(dir) {
  cacheDir = dir;
  fs.mkdirSync(cacheDir, { recursive: true });
}

function cachePath(kind, key) {
  const h = crypto.createHash('sha1').update(key).digest('hex').slice(0, 16);
  return path.join(cacheDir, `${kind}-${h}.json`);
}

function readCache(kind, key) {
  if (!cacheDir) return null;
  try { return JSON.parse(fs.readFileSync(cachePath(kind, key), 'utf8')); } catch (_) { return null; }
}

function writeCache(kind, key, data) {
  if (!cacheDir) return;
  try { fs.writeFileSync(cachePath(kind, key), JSON.stringify({ savedAt: Date.now(), data })); } catch (_) { /* ignore */ }
}

function clearCache() {
  if (!cacheDir) return 0;
  let n = 0;
  for (const f of fs.readdirSync(cacheDir)) { if (f.endsWith('.json')) { fs.unlinkSync(path.join(cacheDir, f)); n++; } }
  return n;
}

async function httpJson(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 45e3);
  try {
    const res = await netFetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'NEO-Tracker/1.0' } });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch (_) { throw new Error(`Bad response (${res.status}): ${text.slice(0, 200)}`); }
    if (!res.ok) throw new Error(json.message || json.error || `HTTP ${res.status}`);
    return json;
  } finally { clearTimeout(t); }
}

async function httpText(url, timeoutMs = 60e3) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await netFetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'NEO-Tracker/2.1' } });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 160)}`);
    return text;
  } finally { clearTimeout(t); }
}

// Provenance: every JPL request this session (URL, when the data was fetched, where it came from, and a
// SHA-256 of the data), so a research export can say exactly which data produced which result.
const provenance = new Map();
function note(kind, key, r) {
  if (!r.ok) return r;
  const sha256 = crypto.createHash('sha256').update(JSON.stringify(r.data)).digest('hex');
  provenance.set(key, { kind, url: key, origin: r.origin, fetchedAt: new Date(r.savedAt).toISOString(), sha256 });
  return r;
}
function provenanceLog() { return [...provenance.values()]; }
function cachedData(url) { const p = provenance.get(url); if (!p) return null; const c = readCache(p.kind, url); return c ? c.data : null; }

// Wraps a fetch with cache: fresh cache -> return; else fetch; on failure -> stale cache if any.
async function cached(kind, key, fetcher, force = false) {
  const c = readCache(kind, key);
  if (!force && c && Date.now() - c.savedAt < TTL[kind]) return note(kind, key, { ok: true, origin: 'cache', savedAt: c.savedAt, data: c.data });
  try {
    const data = await fetcher();
    writeCache(kind, key, data);
    return note(kind, key, { ok: true, origin: 'live', savedAt: Date.now(), data });
  } catch (err) {
    if (c) return note(kind, key, { ok: true, origin: 'stale-cache', savedAt: c.savedAt, data: c.data, warning: String(err.message || err) });
    return { ok: false, error: String(err.message || err) };
  }
}

// ---- Close-approach list (CAD) ---------------------------------------------
// opts: { daysAhead, daysBack, maxLD, body, limit, force }
function closeApproaches(opts = {}) {
  const p = new URLSearchParams();
  if (opts.des) {
    // Every Earth approach of one object: 1900-2200 within 0.2 au.
    p.set('des', String(opts.des));
    p.set('date-min', opts.dateMin || '1900-01-01');
    p.set('date-max', opts.dateMax || '2200-01-01');
    p.set('dist-max', String(opts.distMaxAu || 0.2));
  } else {
    const daysAhead = Math.max(1, Math.min(3650, opts.daysAhead || 60));
    if (opts.daysBack) {
      const d = new Date(Date.now() - opts.daysBack * 86400e3);
      p.set('date-min', d.toISOString().slice(0, 10));
    } else p.set('date-min', 'now');
    p.set('date-max', `+${daysAhead}`);
    p.set('dist-max', `${opts.maxLD || 20}LD`);
  }
  p.set('sort', 'date');
  p.set('diameter', 'true');
  p.set('fullname', 'true');
  if (opts.limit) p.set('limit', String(opts.limit));
  const url = `${CAD_URL}?${p.toString()}`;
  return cached('cad', url, async () => {
    const j = await httpJson(url);
    const fields = j.fields || [];
    const rows = (j.data || []).map((r) => Object.fromEntries(fields.map((f, i) => [f, r[i]])));
    return { count: j.count || 0, rows };
  }, opts.force);
}

// ---- Object details (SBDB) -------------------------------------------------
function sbdbLookup(des) {
  // full-prec: without it SBDB rounds elements to ~3 significant digits. cov=vec: full-precision covariance.
  const url = `${SBDB_URL}?${new URLSearchParams({ sstr: des, 'phys-par': '1', 'full-prec': 'true', cov: 'vec' })}`;
  return cached('sbdb', url, async () => {
    const j = await httpJson(url);
    if (j.list) throw new Error(`Ambiguous designation "${des}"`);
    const o = j.object || {};
    const orbit = j.orbit || {};
    const el = {};
    for (const e of orbit.elements || []) el[e.name] = e.value != null ? Number(e.value) : null;
    const phys = {};
    for (const pp of j.phys_par || []) phys[pp.name] = { value: pp.value, units: pp.units, title: pp.title };
    return {
      fullname: o.fullname, shortname: o.shortname, des: o.des, spkid: o.spkid, kind: o.kind,
      neo: !!o.neo, pha: !!o.pha,
      orbitClass: o.orbit_class ? { code: o.orbit_class.code, name: o.orbit_class.name } : null,
      orbit: {
        epoch: Number(orbit.epoch), moid: orbit.moid != null ? Number(orbit.moid) : null,
        firstObs: orbit.first_obs, lastObs: orbit.last_obs, nObs: orbit.n_obs_used,
        conditionCode: orbit.condition_code, elements: el,
        elementList: (orbit.elements || []).map((e) => ({ name: e.name, label: e.label, title: e.title, value: e.value, units: e.units, sigma: e.sigma })),
      },
      phys,
      covariance: parseCovariance(orbit.covariance),
    };
  });
}

// Find objects by name or designation (SBDB). A unique match returns one row; a partial one a list.
function sbdbSearch(q) {
  const s = String(q || '').trim();
  if (s.length < 2) return Promise.resolve({ ok: true, origin: 'live', data: { matches: [] } });
  const url = `${SBDB_URL}?${new URLSearchParams({ sstr: s })}`;
  return cached('sbdb', url, async () => {
    let j;
    try { j = await httpJson(url); } catch (e) {
      if (/not found|404/i.test(String(e.message))) return { matches: [] };
      throw e;
    }
    if (j.list) return { matches: j.list.slice(0, 25).map((m) => ({ des: m.pdes, name: m.name || m.pdes })) };
    if (j.object) return { matches: [{ des: j.object.des, name: j.object.fullname || j.object.des, kind: j.object.kind, neo: !!j.object.neo, pha: !!j.object.pha }] };
    return { matches: [] };
  });
}

// SBDB covariance, vector form: upper triangle, column-major: (1:1),(1:2),(2:2),(1:3),... Units au, deg, d.
function parseCovariance(c) {
  if (!c || !c.labels || !c.data) return null;
  const n = c.labels.length, M = Array.from({ length: n }, () => new Array(n).fill(0));
  let k = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i <= j; i++) { const v = Number(c.data[k++]); M[i][j] = v; M[j][i] = v; }
  let elements = null;
  if (c.elements) {
    elements = {};
    if (Array.isArray(c.elements)) for (const e of c.elements) elements[e.name] = Number(e.value);
    else for (const [kk, v] of Object.entries(c.elements)) elements[kk] = Number(v && v.value != null ? v.value : v);
  }
  return { epoch: Number(c.epoch), labels: c.labels.slice(), matrix: M, elements };
}

// ---- Impact monitoring (Sentry) -----------------------------------------------
// Every object on the Sentry list (summary mode).
function sentryAll() {
  const url = SENTRY_URL;
  return cached('sentry', url, async () => {
    const j = await httpJson(url);
    return { rows: (j.data || []).map((d) => ({ des: d.des, fullname: d.fullname, ip: Number(d.ip), ps: Number(d.ps_cum ?? d.ps), psMax: Number(d.ps_max), ts: d.ts_max != null ? Number(d.ts_max) : null, nImp: Number(d.n_imp), range: d.range, diameterKm: d.diameter != null ? Number(d.diameter) : null, vInf: d.v_inf != null ? Number(d.v_inf) : null, h: d.h != null ? Number(d.h) : null })) };
  });
}

function sentry(des) {
  const url = `${SENTRY_URL}?${new URLSearchParams({ des: String(des) })}`;
  return cached('sentry', url, async () => {
    const j = await httpJson(url);
    if (j.error) return { listed: false, removed: j.removed || null, message: j.error };
    const vi = (j.data || []).map((d) => ({ date: d.date, ip: Number(d.ip), ps: Number(d.ps), ts: d.ts != null ? Number(d.ts) : null, energy: Number(d.energy) }));
    return { listed: true, summary: j.summary, impactors: vi };
  });
}

// ---- SBDB Query (many objects / population counts) -------------------------
// q: { fields: 'pdes,class,a,e,i', group: 'neo', kind: 'a', cls: 'APO', cdata: {AND:[...]} or {OR:[...]}, limit, countOnly }
function sbdbQuery(q = {}) {
  const p = new URLSearchParams();
  p.set('fields', q.countOnly ? 'pdes' : (q.fields || 'pdes'));
  if (q.group) p.set('sb-group', q.group);
  if (q.kind) p.set('sb-kind', q.kind);
  if (q.cls) p.set('sb-class', q.cls);
  if (q.cdata) p.set('sb-cdata', JSON.stringify(q.cdata));
  if (q.countOnly) p.set('limit', '1'); else if (q.limit) p.set('limit', String(q.limit));
  const url = `${SBDB_QUERY_URL}?${p.toString()}`;
  return cached('sbdbq', url, async () => {
    const j = await httpJson(url);
    const fields = j.fields || [];
    return { count: Number(j.count || 0), rows: q.countOnly ? [] : (j.data || []).map((r) => Object.fromEntries(fields.map((f, i) => [f, r[i]]))) };
  });
}

// ---- Trajectory vectors (Horizons) -----------------------------------------
// req: { des, kind, startJd, stopJd, step }  (step like '20m')
function horizonsCommand(des, kind) {
  const d = String(des).trim();
  if (/^\d+$/.test(d)) return `'${d};'`;               // numbered asteroid
  if (kind && kind.startsWith('c')) return `'DES=${d};CAP;'`; // comet: closest apparition
  return `'DES=${d};'`;
}

function jdToCal(jd) {
  const ms = (jd - 2440587.5) * 86400e3;
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
}

function parseVectors(text) {
  const s = text.indexOf('$$SOE');
  const e = text.indexOf('$$EOE');
  if (s < 0 || e < 0) {
    const msg = text.split('\n').map((l) => l.trim()).filter(Boolean).slice(-6).join(' ');
    throw new Error(`Horizons returned no vectors. ${msg.slice(0, 300)}`);
  }
  const out = [];
  for (const line of text.slice(s + 5, e).split('\n')) {
    const parts = line.split(',').map((x) => x.trim());
    if (parts.length < 8) continue;
    const jd = Number(parts[0]);
    const nums = parts.slice(2, 8).map(Number);
    if (!isFinite(jd) || nums.some((v) => !isFinite(v))) continue;
    out.push({ jd, p: nums.slice(0, 3), v: nums.slice(3, 6) });
  }
  if (out.length < 4) throw new Error('Horizons returned too few vectors');
  return out;
}

// req.command / req.center: raw Horizons body and centre codes (e.g. '301' Moon, '399' Earth, '500@10' Sun)
// for the accuracy checks; otherwise req.des is a small body seen from Earth's centre.
function horizonsVectors(req) {
  const params = {
    format: 'json',
    COMMAND: req.command ? `'${String(req.command).replace(/'/g, '')}'` : horizonsCommand(req.des, req.kind),
    OBJ_DATA: "'NO'",
    MAKE_EPHEM: "'YES'",
    EPHEM_TYPE: "'VECTORS'",
    CENTER: `'${String(req.center || '500@399').replace(/'/g, '')}'`,
    REF_PLANE: "'ECLIPTIC'",
    REF_SYSTEM: "'ICRF'",
    START_TIME: `'${jdToCal(req.startJd)}'`,
    STOP_TIME: `'${jdToCal(req.stopJd)}'`,
    STEP_SIZE: `'${req.step || '20m'}'`,
    VEC_TABLE: "'2'",
    OUT_UNITS: "'KM-S'",
    CSV_FORMAT: "'YES'",
    VEC_LABELS: "'NO'",
  };
  const url = `${HORIZONS_URL}?${new URLSearchParams(params).toString().replace(/\+/g, "%20")}`;
  return cached('horizons', url, async () => {
    const j = await httpJson(url);
    if (j.error) throw new Error(j.error);
    return { samples: parseVectors(j.result || '') };
  });
}

// JPL's osculating heliocentric elements (ecliptic J2000) at one epoch, integrated by Horizons with all
// perturbations, so an orbit can be compared with another agency's at that agency's epoch.
function parseElements(text) {
  const blk = /\$\$SOE([\s\S]*?)\$\$EOE/.exec(String(text));
  if (!blk) throw new Error('No elements in the Horizons reply');
  const num = (k) => { const m = new RegExp(`\\b${k}\\s*=\\s*([-+0-9.Ee]+)`).exec(blk[1]); return m ? Number(m[1]) : NaN; };
  const jd = Number((/^\s*([0-9.]+)\s*=/m.exec(blk[1]) || [])[1]);
  const el = { jd, e: num('EC'), q: num('QR'), i: num('IN'), om: num('OM'), w: num('W'), tp: num('Tp'), n: num('N'), ma: num('MA'), a: num('A') };
  if (![el.e, el.i, el.om, el.w].every(Number.isFinite)) throw new Error('Could not read the Horizons elements');
  return el;
}
function horizonsElements(req) {
  const params = {
    format: 'json',
    COMMAND: horizonsCommand(req.des, req.kind),
    OBJ_DATA: "'NO'", MAKE_EPHEM: "'YES'", EPHEM_TYPE: "'ELEMENTS'", CENTER: "'500@10'",
    REF_PLANE: "'ECLIPTIC'", REF_SYSTEM: "'ICRF'", TLIST_TYPE: "'JD'", TIME_TYPE: "'TDB'",
    TLIST: `'${Number(req.jd).toFixed(9)}'`, OUT_UNITS: "'AU-D'", CSV_FORMAT: "'NO'", ELM_LABELS: "'YES'",
  };
  const url = `${HORIZONS_URL}?${new URLSearchParams(params).toString().replace(/\+/g, "%20")}`;
  return cached('horizons', url, async () => {
    const j = await httpJson(url);
    if (j.error) throw new Error(j.error);
    return parseElements(j.result || '');
  });
}

module.exports = { init, closeApproaches, sbdbLookup, sbdbSearch, sbdbQuery, horizonsVectors, horizonsElements, sentry, sentryAll, clearCache, provenanceLog, cachedData, _test: { parseElements, parseVectors, horizonsCommand, jdToCal, parseCovariance } };


// =====================================================================================================
// ESA NEO Coordination Centre (https://neo.ssa.esa.int/computer-access). Plain-text products, parsed by
// main/esa-parse.js and returned in the same shapes as the NASA/JPL functions above.
// =====================================================================================================
const esa = require('./esa-parse');
const ESA = 'https://neo.ssa.esa.int/PSDB-portlet/';
const esaFile = (f) => `${ESA}download?file=${encodeURIComponent(f).replace(/%2B/g, '+')}`;
const LD_KM = 384400;

function esaText(kind, url, force) {
  return cached(kind, url, async () => {
    const text = await httpText(url, 90e3);
    if (/Required .* (file )?is not available|Error accessing/i.test(text.slice(0, 300))) throw new Error('not available at ESA');
    return { text };
  }, force);
}

// Upcoming (next year) and recent (past 30 days) lists, within 0.05 au, merged.
async function esaLists(force) {
  const [up, rec] = await Promise.all([esaText('esalist', esaFile('esa_upcoming_close_app'), force), esaText('esalist', esaFile('esa_recent_close_app'), force)]);
  if (!up.ok && !rec.ok) return up;
  const rows = [];
  const seen = new Set();
  for (const r of [rec, up]) {
    if (!r.ok) continue;
    for (const row of esa.parseCloseList(r.data.text).rows) {
      const key = `${row.id}|${row.date}`;
      if (!seen.has(key)) { seen.add(key); rows.push(row); }
    }
  }
  const origin = [up, rec].some((r) => r.ok && r.origin === 'live') ? 'live' : (up.ok ? up.origin : rec.origin);
  return { ok: true, origin, savedAt: Math.min(up.ok ? up.savedAt : Infinity, rec.ok ? rec.savedAt : Infinity), rows, partial: !(up.ok && rec.ok) };
}

function esaClolin(id) { return esaText('esaobj', esaFile(`${id}.clolin`)); }

const fmtTimeSigma = (days) => {
  if (!Number.isFinite(days)) return null;
  const m = days * 1440;
  if (m < 1) return '< 00:01';
  const h = Math.floor(m / 60), mm = Math.round(m % 60);
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
};

// Close approaches in a window, in CAD's row shape. Each pass is refined with its <id>.clolin entry
// (exact time, its uncertainty, minimum possible distance) where ESA has one.
async function esaCloseApproaches(opts = {}) {
  const lists = await esaLists(opts.force);
  if (!lists.ok) return lists;
  const nowJd = Date.now() / 86400e3 + 2440587.5;
  const lo = nowJd - (opts.daysBack || 0), hi = nowJd + Math.max(1, opts.daysAhead || 60);
  const maxKm = (opts.maxLD || 20) * LD_KM;
  const picked = lists.rows.filter((r) => r.jd >= lo - 1 && r.jd <= hi + 1 && r.distKm <= maxKm).slice(0, 400);
  // Refine with clolin, a few at a time.
  const queue = picked.slice();
  const work = async () => {
    while (queue.length) {
      const r = queue.shift();
      const c = await esaClolin(r.id);
      if (!c.ok) continue;
      const hits = esa.parseClolin(c.data.text).filter((x) => x.body === 'EARTH');
      const best = hits.sort((a, b) => Math.abs(a.jd - r.jd) - Math.abs(b.jd - r.jd))[0];
      if (best && Math.abs(best.jd - r.jd) < 2) r.clo = best;
    }
  };
  await Promise.all(Array.from({ length: 6 }, work));
  const rows = picked.filter((r) => (r.clo ? r.clo.jd : r.jd) >= lo && (r.clo ? r.clo.jd : r.jd) <= hi).map((r) => {
    const c = r.clo;
    const distAu = c ? c.nomAu : r.distAu;
    const v = r.vRel;
    const vInf = Number.isFinite(v) ? Math.sqrt(Math.max(0, v * v - (2 * 398600.4418) / (distAu * esa.AU_KM))) : null;
    return {
      des: r.des, esaId: r.id, fullname: r.fullname, source: 'esa',
      jd: c ? c.jd : r.jd, cd: r.date, timeApprox: !c && !r.timeKnown,
      dist: distAu,
      dist_min: c ? c.minAu : distAu,
      dist_max: c ? c.nomAu + (c.nomAu - c.minAu) : distAu,
      v_rel: v, v_inf: vInf,
      t_sigma_f: c ? fmtTimeSigma(c.timeUncertDays) : null,
      t_sigma_days: c ? c.timeUncertDays : null,
      dist_uncert: c ? c.uncertAu : null,
      h: r.h,
      diameter: r.diameterM != null && !r.diameterEstimated ? r.diameterM / 1000 : null,
      maxMag: r.maxMag, cai: r.cai,
    };
  }).sort((a, b) => a.jd - b.jd);
  return { ok: true, origin: lists.origin, savedAt: lists.savedAt, data: { count: rows.length, rows }, warning: lists.partial ? 'One of ESA\'s close-approach lists could not be loaded.' : undefined };
}

async function esaRiskList() {
  const r = await esaText('esarisk', esaFile('esa_risk_list'));
  if (!r.ok) return r;
  return { ...r, data: { rows: esa.parseRiskList(r.data.text) } };
}

// One object: orbit (.ke1 near today, .ke0 mid-arc) with covariance, physical properties, close approaches,
// and its risk-list entry. Returned in SBDB's shape (plus covariances[] and esa extras).
async function esaObject(des) {
  const id = esa.compact(des);
  const [k1, k0, ph, cl, risk] = await Promise.all([
    esaText('esaobj', esaFile(`${id}.ke1`)), esaText('esaobj', esaFile(`${id}.ke0`)),
    esaText('esaobj', esaFile(`${id}.phypro`)), esaClolin(id), esaRiskList(),
  ]);
  if (!k1.ok && !k0.ok) return { ok: false, error: `ESA has no orbit for ${des} (${k1.error || 'not found'})` };
  const o1 = k1.ok ? esa.parseOef(k1.data.text) : null, o0 = k0.ok ? esa.parseOef(k0.data.text) : null;
  const o = o1 || o0;
  if (!o) return { ok: false, error: 'ESA orbit file could not be read' };
  const el = o.elements;
  const sig = (k) => (o.covariance ? Math.sqrt(o.covariance.matrix[k][k]) : null);
  const elementList = [
    ['e', 'e', 'eccentricity', el.e, '', sig(1)], ['a', 'a', 'semi-major axis', el.a, 'au', sig(0)], ['q', 'q', 'perihelion distance', el.q, 'au', null],
    ['i', 'i', 'inclination; angle with respect to x-y ecliptic plane', el.i, 'deg', sig(2)], ['om', 'node', 'longitude of the ascending node', el.om, 'deg', sig(3)],
    ['w', 'peri', 'argument of perihelion', el.w, 'deg', sig(4)], ['ma', 'M', 'mean anomaly', el.ma, 'deg', sig(5)],
    ['ad', 'Q', 'aphelion distance', el.ad, 'au', null], ['per', 'P', 'sidereal orbital period', el.per, 'd', null],
  ].filter((r) => Number.isFinite(r[3])).map(([name, label, title, value, units, sigma]) => ({ name, label, title, value: String(value), units, sigma: sigma != null ? String(sigma) : null }));
  const phys = {};
  const ESA_PHYS = { 'Rotation period': 'rot_per', Albedo: 'albedo', Diameter: 'diameter', Taxonomy: 'spec_T', 'Absolute magnitude': 'H', 'Slope parameter': 'G', Amplitude: 'lc_amp', Quality: 'rot_qual', 'Rotation direction': 'rot_dir' };
  if (ph.ok) {
    for (const p of esa.parsePhypro(ph.data.text).props) {
      if (!p.value || p.value === '-') continue;
      const key = ESA_PHYS[p.name] || p.name.replace(/\s+/g, '_').toLowerCase();
      if (phys[key]) continue;
      let value = p.value.replace(/\*+$/, '');
      let units = p.unit;
      if (key === 'diameter' && /^m$/i.test(units) && Number.isFinite(Number(value))) { value = String(Number(value) / 1000); units = 'km'; }
      if (key === 'diameter' && /-/.test(value)) continue; // a range estimated from H, not a measurement
      phys[key] = { value, units, title: p.name + (p.source ? ` (${p.source})` : '') };
    }
  }
  const covariances = [o1 && o1.covariance, o0 && o0.covariance].filter(Boolean);
  const riskRow = risk.ok ? risk.data.rows.find((r) => r.id === id) : null;
  const cls = esa.neoClass(el.a, el.e);
  const CLASS_NAMES = { APO: 'Apollo', ATE: 'Aten', AMO: 'Amor', IEO: 'Atira' };
  return {
    ok: true, origin: k1.ok ? k1.origin : k0.origin, savedAt: k1.ok ? k1.savedAt : k0.savedAt,
    data: {
      source: 'esa', esaId: id, fullname: des, shortname: des, des, kind: 'an', neo: true, pha: !!o.pha,
      orbitClass: { code: cls, name: o.orbType || CLASS_NAMES[cls] || cls },
      orbit: {
        epoch: el.epoch, moid: o.moid, firstObs: null, lastObs: null, nObs: null,
        conditionCode: o.uPar != null ? String(o.uPar) : null, elements: el, elementList,
      },
      phys, covariance: covariances[0] || null, covariances,
      esa: { orbitMidArc: o0 ? o0.elements : null, clolin: cl.ok ? esa.parseClolin(cl.data.text) : [], risk: risk.ok ? (riskRow || { listed: false }) : null, H: o.H, G: o.G },
    },
  };
}

// Geocentric sky positions from ESA's ephemeris service (UTC times, RA/Dec in degrees). The distance
// column has only 3 decimals in au, so the renderer combines these directions with ESA's exact
// closest-approach distance and time (src/data.js, esaTrajectory).
async function esaEphemeris({ des, startJd, stopJd, stepMinutes = 30 }) {
  const id = esa.compact(des);
  const iso = (jd) => new Date((esa.tdbToUtc(jd) - 2440587.5) * 86400e3).toISOString().slice(0, 16) + 'Z';
  const attempt = (step) => {
    const url = `${ESA}ephemerides?des=${encodeURIComponent(id)}&oc=500&t0=${iso(startJd)}&t1=${iso(stopJd)}&ti=${step}&tiu=minutes`;
    return cached('esaeph', url, async () => {
      const text = await httpText(url, 90e3);
      const rows = esa.parseEphemerides(text);
      if (rows.length < 5) throw new Error(text.trim().split('\n')[0].slice(0, 160) || 'no ephemeris rows');
      return { rows };
    });
  };
  let r = await attempt(stepMinutes);
  if (!r.ok) r = await attempt(stepMinutes * 2);
  return r;
}

// NEA catalogue (all near-Earth asteroids, Keplerian elements): population counts and per-object orbits.
async function esaCatalogue() {
  const r = await esaText('esacat', esaFile('neo_kc.cat'));
  if (!r.ok) return r;
  const rows = esa.parseCatalogue(r.data.text);
  const count = (f) => rows.filter(f).length;
  const cls = (x) => esa.neoClass(x.a, x.e);
  return {
    ...r,
    data: {
      population: { total: rows.length, APO: count((x) => cls(x) === 'APO'), ATE: count((x) => cls(x) === 'ATE'), AMO: count((x) => cls(x) === 'AMO'), i_lt_5: count((x) => x.i < 5), 'e_lt_0.4': count((x) => x.e < 0.4) },
      lookup: rows,
    },
  };
}
async function esaOrbits(ids) {
  const c = await esaCatalogue();
  if (!c.ok) return c;
  const want = new Set(ids.map(esa.compact));
  const rows = c.data.lookup.filter((x) => want.has(x.id)).map((x) => ({ pdes: esa.pretty(x.id), class: esa.neoClass(x.a, x.e), a: x.a, e: x.e, i: x.i, h: Number.isFinite(x.H) ? x.H : null, moid: null, first_obs: null }));
  return { ok: true, origin: c.origin, savedAt: c.savedAt, data: { rows, population: c.data.population } };
}

// Every computed Earth encounter within 0.2 au from 1950 to +100 years (close_encounter2.txt). The file
// is large, so it is streamed, filtered to Earth and the requested window, and only the result is cached.
async function esaEncounters({ daysBack = 365, daysAhead = 0, maxLD = 1, force } = {}) {
  const nowJd = Date.now() / 86400e3 + 2440587.5;
  const lo = nowJd - daysBack, hi = nowJd + daysAhead, maxAu = (maxLD * LD_KM) / esa.AU_KM;
  const url = esaFile('close_encounter2.txt');
  const key = `${url}#earth&${Math.floor(lo)}&${Math.floor(hi)}&${maxLD}`;
  return cached('esaenc', key, async () => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 300e3);
    try {
      const res = await netFetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'NEO-Tracker/2.1' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '', header = null;
      const rows = [];
      const handle = (line) => {
        const f = line.split('|').map((x) => x.trim());
        if (f.length < 6) return;
        if (!header) { if (/name/i.test(f[0]) && f.some((x) => /planet/i.test(x))) header = f.map((x) => x.toLowerCase()); return; }
        const col = (re) => header.findIndex((h) => re.test(h));
        const iP = col(/planet/), iD = col(/^date/), iDist = col(/^distance$/), iMin = col(/minimum/), iVel = col(/velocity/), iMag = col(/mag/), iTu = col(/time uncert/);
        if (!/earth/i.test(f[iP] || '')) return;
        const dm = /^(\d{4})\/(\d{2})\/(\d{2}(?:\.\d+)?)/.exec(f[iD] || '');
        if (!dm) return;
        const jdUtc = esa.calToJd(+dm[1], +dm[2], +dm[3]);
        const jd = esa.utcToTdb(jdUtc);
        const dist = Number(f[iDist]);
        if (!(jd >= lo && jd <= hi && dist <= maxAu)) return;
        rows.push({ des: esa.pretty(f[0]), esaId: f[0], jd, dist, dist_min: iMin >= 0 ? Number(f[iMin]) : dist, v_rel: iVel >= 0 ? Number(f[iVel]) : null, maxMag: iMag >= 0 ? Number(f[iMag]) : null, timeUncertDays: iTu >= 0 ? Number(f[iTu]) : null });
      };
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) { handle(buf.slice(0, nl)); buf = buf.slice(nl + 1); }
      }
      if (buf) handle(buf);
      if (!header) throw new Error('unexpected file format');
      return { rows };
    } finally { clearTimeout(t); }
  }, force);
}

module.exports.esa = { closeApproaches: esaCloseApproaches, object: esaObject, ephemeris: esaEphemeris, riskList: esaRiskList, orbits: esaOrbits, encounters: esaEncounters, catalogue: esaCatalogue };
