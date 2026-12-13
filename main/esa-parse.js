// Parsers for ESA NEOCC (https://neo.ssa.esa.int/computer-access) plain-text products. Pure functions,
// no I/O, so they can be tested against real responses. Formats follow ESA's own reference client
// (esaneocc) and the Automated Data Access page.
'use strict';

const AU_KM = 149597870.7;
const MJD0 = 2400000.5;

// TT - UTC = (TAI - UTC) + 32.184 s. Leap-second table (IERS), start dates as JD UTC.
const LEAPS = [
  [2441317.5, 10], [2441499.5, 11], [2441683.5, 12], [2442048.5, 13], [2442413.5, 14], [2442778.5, 15],
  [2443144.5, 16], [2443509.5, 17], [2443874.5, 18], [2444239.5, 19], [2444786.5, 20], [2445151.5, 21],
  [2445516.5, 22], [2446247.5, 23], [2447161.5, 24], [2447892.5, 25], [2448257.5, 26], [2448804.5, 27],
  [2449169.5, 28], [2449534.5, 29], [2450083.5, 30], [2450630.5, 31], [2451179.5, 32], [2453736.5, 33],
  [2454832.5, 34], [2456109.5, 35], [2457204.5, 36], [2457754.5, 37],
];
function ttMinusUtcSeconds(jdUtc) {
  let d = 10;
  for (const [jd, s] of LEAPS) if (jdUtc >= jd) d = s;
  return d + 32.184;
}
// TDB differs from TT by under 2 ms; treated as equal here.
const utcToTdb = (jdUtc) => jdUtc + ttMinusUtcSeconds(jdUtc) / 86400;
const tdbToUtc = (jdTdb) => jdTdb - ttMinusUtcSeconds(jdTdb) / 86400;

// "2024MK" -> "2024 MK", "2026WN4" -> "2026 WN4"; numbered objects unchanged.
function pretty(id) {
  const m = /^(\d{4})([A-Z]{1,2}\d*)$/.exec(String(id).trim());
  return m ? `${m[1]} ${m[2]}` : String(id).trim();
}
// ESA file names use compact designations: "2024 MK" -> "2024MK", "(99942) Apophis" -> "99942".
function compact(des) {
  const s = String(des).trim().replace(/^\((\d+)\).*$/, '$1');
  if (/^\d{4}\s+[A-Z]{1,2}\d*$/.test(s)) return s.replace(/\s+/g, ''); // provisional: "2024 MK"
  if (/^\d+(\s|$)/.test(s)) return s.split(/\s+/)[0]; // numbered: "99942 Apophis"
  return s.replace(/\s+/g, '');
}

function calToJd(y, mo, d) { // Gregorian calendar date (d may be fractional) -> JD
  const a = Math.floor((14 - mo) / 12), yy = y + 4800 - a, m = mo + 12 * a - 3;
  const jdn = Math.floor(d) + Math.floor((153 * m + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
  return jdn - 0.5 + (d - Math.floor(d));
}

// ---- close-approach lists (esa_upcoming_close_app, esa_recent_close_app) ------------------------
// Line 1 "Last Update: ...", three header lines, then pipe-separated rows:
// Num/des. Name | Date | Miss km | au | LD | Diameter m | * | H | Max bright | Rel. vel km/s | CAI
function parseCloseList(text) {
  const out = [];
  let updated = null;
  for (const line of String(text).split(/\r?\n/)) {
    if (/^Last Update/i.test(line)) { updated = line.replace(/^Last Update:\s*/i, '').trim(); continue; }
    const f = line.split('|').map((s) => s.trim());
    if (f.length < 10) continue;
    const dm = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(f[1]);
    if (!dm) continue;
    const timeKnown = dm[4] != null;
    const dayFrac = timeKnown ? (Number(dm[4]) + Number(dm[5]) / 60) / 24 : 0.5;
    const jdUtc = calToJd(+dm[1], +dm[2], +dm[3] + dayFrac);
    const name = f[0];
    const id = name.split(/\s+/)[0];
    const num = (x) => { const v = Number(String(x).replace(/[^0-9eE+.-]/g, '')); return Number.isFinite(v) ? v : null; };
    out.push({
      id, des: pretty(id), fullname: name, jdUtc, jd: utcToTdb(jdUtc), timeKnown, date: f[1],
      distKm: num(f[2]), distAu: num(f[3]), distLD: num(f[4]),
      diameterM: num(f[5]), diameterEstimated: f[6] === '*', h: num(f[7]), maxMag: num(f[8]), vRel: num(f[9]),
      cai: f.length > 10 ? num(f[10]) : null,
    });
  }
  return { updated, rows: out };
}

// ---- one object's close approaches (<id>.clolin) ------------------------------------------------
// TIME SCALE = 'UTC'; rows: BODY CALENDAR-TIME MJD-TIME TIME-UNCERT. NOM.-DISTANCE MIN.-POSS.-DIST.
// DIST.-UNCERT. STRETCH WIDTH PROBABILITY  (distances in au, times in days)
function parseClolin(text) {
  const rows = [];
  for (const line of String(text).split(/\r?\n/)) {
    const t = line.trim().split(/\s+/);
    if (t.length < 7 || !/^[A-Z]+$/.test(t[0]) || !/^\d{4}\/\d{2}\/\d{2}/.test(t[1])) continue;
    const mjd = Number(t[2]);
    if (!Number.isFinite(mjd)) continue;
    const jdUtc = mjd + MJD0;
    rows.push({
      body: t[0], calendar: t[1], jdUtc, jd: utcToTdb(jdUtc), timeUncertDays: Number(t[3]),
      nomAu: Number(t[4]), minAu: Number(t[5]), uncertAu: Number(t[6]),
      stretch: t[7] != null ? Number(t[7]) : null, width: t[8] != null ? Number(t[8]) : null,
      probability: t[9] != null ? Number(t[9]) : null,
    });
  }
  return rows;
}

// ---- orbit files (<id>.ke0 / .ke1, OEF2.0, ECLM J2000, TDT) -------------------------------------
// KEP a e i node peri M; MJD epoch TDT; MAG H G; '! NAME value' derived quantities; 7 COV lines holding the
// 21 upper-triangle entries of the 6x6 covariance in row order (a, e, i, node, peri, M; au and degrees).
function parseOef(text) {
  const lines = String(text).split(/\r?\n/);
  const r = { kep: null, epochJd: null, mag: null, derived: {}, cov: [], cor: [] };
  for (const raw of lines) {
    const line = raw.trim();
    const t = line.split(/\s+/);
    if (t[0] === 'KEP') r.kep = t.slice(1, 7).map(Number);
    else if (t[0] === 'MJD') r.epochJd = Number(t[1]) + MJD0;
    else if (t[0] === 'MAG') r.mag = t.slice(1, 3).map(Number);
    else if (t[0] === 'COV') r.cov.push(...t.slice(1).map(Number));
    else if (t[0] === 'COR') r.cor.push(...t.slice(1).map(Number));
    else if (t[0] === '!' && t.length >= 3 && /^[A-Z_]+$/.test(t[1])) r.derived[t[1]] = t.slice(2).join(' ');
  }
  if (!r.kep || r.kep.length !== 6 || !Number.isFinite(r.epochJd)) return null;
  const [a, e, i, om, w, ma] = r.kep;
  const elements = { a, e, i, om, w, ma, epoch: r.epochJd, q: a * (1 - e), ad: a * (1 + e) };
  const per = Number(r.derived.PERIOD);
  if (Number.isFinite(per)) { elements.per = per; elements.n = 360 / per; }
  let covariance = null;
  if (r.cov.length >= 21) {
    const M = Array.from({ length: 6 }, () => new Array(6).fill(0));
    let k = 0;
    for (let row = 0; row < 6; row++) for (let col = row; col < 6; col++) { M[row][col] = r.cov[k]; M[col][row] = r.cov[k]; k++; }
    covariance = { epoch: r.epochJd, labels: ['a', 'e', 'i', 'node', 'peri', 'M'], matrix: M, elements: { a, e, i, om, w, ma } };
  }
  const flag = (x) => (x == null ? null : /^T/i.test(x));
  return {
    elements, covariance, H: r.mag ? r.mag[0] : null, G: r.mag ? r.mag[1] : null,
    moid: Number.isFinite(Number(r.derived.MOID)) ? Number(r.derived.MOID) : null,
    pha: flag(r.derived.PHA), orbType: r.derived.ORB_TYPE || null,
    uPar: Number.isFinite(Number(r.derived.U_PAR)) ? Number(r.derived.U_PAR) : null,
    vInfHelio: Number.isFinite(Number(r.derived.VINFTY)) ? Number(r.derived.VINFTY) : null,
    anode: Number(r.derived.ANODE), dnode: Number(r.derived.DNODE),
  };
}

// ---- physical properties (<id>.phypro) ----------------------------------------------------------
// "Property, value, unit, [ref]" lines, then a REFERENCES section ("[n], source, citation...").
function parsePhypro(text) {
  const props = [];
  const refs = {};
  let inRefs = false;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^REFERENCES/i.test(line)) { inRefs = true; continue; }
    if (inRefs) {
      const m = /^\[(\d+)\]\s*,\s*([^,]*),\s*(.*)$/.exec(line);
      if (m) refs[m[1]] = { source: m[2].trim(), text: m[3].replace(/<[^>]+>/g, '').trim() };
      continue;
    }
    const f = line.split(',').map((s) => s.trim());
    if (f.length < 3) continue;
    const ref = (f[f.length - 1].match(/\[?(\d+)\]?/) || [])[1] || null;
    const value = f[1];
    const unit = f.length >= 5 ? f.slice(2, f.length - 1).join(', ') : f[2];
    props.push({ name: f[0], value, unit: unit === '-' ? '' : unit, ref });
  }
  for (const p of props) if (p.ref && refs[p.ref]) p.source = refs[p.ref].source;
  return { props, refs };
}

// ---- risk list (esa_risk_list) -------------------------------------------------------------------
// Num/des. Name | Diameter m | * | VI max date/time | IP max | PS max | TS | Vel km/s | Years | IP cum | PS cum
function parseRiskList(text) {
  const rows = [];
  for (const line of String(text).split(/\r?\n/)) {
    const f = line.split('|').map((s) => s.trim());
    if (f.length < 8 || !/^\d{4}-\d{2}-\d{2}/.test(f[3])) continue;
    const num = (x) => { const v = Number(x); return Number.isFinite(v) ? v : null; };
    const yrs = /^(\d{4})\s*-\s*(\d{4})$/.exec(f[8] || '');
    rows.push({
      id: f[0].split(/\s+/)[0], name: f[0], diameterM: num(f[1]), diameterEstimated: f[2] === '*', viDate: f[3],
      ipMax: num(f[4]), psMax: num(f[5]), ts: num(f[6]), velKms: num(f[7]),
      firstYear: yrs ? +yrs[1] : null, lastYear: yrs ? +yrs[2] : null,
      ipCum: f.length > 9 ? num(f[9]) : null, psCum: f.length > 10 ? num(f[10]) : null,
    });
  }
  return rows;
}

// ---- geocentric ephemerides (PSDB-portlet/ephemerides?...&oc=500) --------------------------------
// Rows: "dd Mon yyyy  hour  MJD(UTC)  RA h m s  DEC d ' "  Mag ... R Delta ..." (Delta in au, 3 decimals).
function parseEphemerides(text) {
  const rows = [];
  const re = /^\s*\d{1,2}\s+[A-Za-z]{3}\s+\d{4}\s+[\d.]+\s+(\d{5}\.\d+)\s+(\d{1,2})\s+(\d{1,2})\s+([\d.]+)\s+([+-]?)\s*(\d{1,2})\s+(\d{1,2})\s+([\d.]+)/;
  for (const line of String(text).split(/\r?\n/)) {
    const m = re.exec(line);
    if (!m) continue;
    const jdUtc = Number(m[1]) + MJD0;
    const ra = (Number(m[2]) + Number(m[3]) / 60 + Number(m[4]) / 3600) * 15;
    const dec = (m[5] === '-' ? -1 : 1) * (Number(m[6]) + Number(m[7]) / 60 + Number(m[8]) / 3600);
    rows.push({ jdUtc, jd: utcToTdb(jdUtc), ra, dec });
  }
  return rows;
}

// ---- NEA catalogue (neo_kc.cat): Name, Epoch MJD, a, e, i, node, peri, M, H, G, non-grav flag ------
function parseCatalogue(text) {
  const rows = [];
  let body = false;
  for (const raw of String(text).split(/\r?\n/)) {
    if (!body) { if (/END_OF_HEADER/.test(raw)) body = true; continue; }
    const t = raw.trim().replace(/^'|'(?=\s)/g, '').split(/\s+/);
    if (t.length < 9) continue;
    const a = Number(t[2]), e = Number(t[3]), i = Number(t[4]);
    if (![a, e, i].every(Number.isFinite)) continue;
    rows.push({ id: t[0].replace(/'/g, ''), a, e, i, H: Number(t[8]) });
  }
  return rows;
}

// Orbit class from a, e (au): standard near-Earth definitions.
function neoClass(a, e) {
  const q = a * (1 - e), Q = a * (1 + e);
  if (a < 1 && Q < 0.983) return 'IEO';
  if (a < 1) return 'ATE';
  if (q < 1.017) return 'APO';
  if (q < 1.3) return 'AMO';
  return 'OTHER';
}

module.exports = {
  AU_KM, utcToTdb, tdbToUtc, ttMinusUtcSeconds, pretty, compact, calToJd,
  parseCloseList, parseClolin, parseOef, parsePhypro, parseRiskList, parseEphemerides, parseCatalogue, neoClass,
};
