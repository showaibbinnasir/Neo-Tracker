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
const TTL = { cad: 3 * HOUR, sbdb: 7 * 24 * HOUR, horizons: 7 * 24 * HOUR, sbdbq: 7 * 24 * HOUR, sentry: 24 * HOUR };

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

module.exports = { init, closeApproaches, sbdbLookup, sbdbQuery, horizonsVectors, sentry, clearCache, provenanceLog, cachedData, _test: { parseVectors, horizonsCommand, jdToCal, parseCovariance } };
