// NASA vs ESA comparison: the same close approaches, orbits, physical data, impact-risk assessments and
// trajectories from NASA/JPL and from ESA's NEO Coordination Centre, matched object by object, with every
// difference measured in absolute terms, relative to the NASA value, and against the two agencies'
// combined uncertainty.
import { AU_KM, LD_KM, findClosest, sampleAt, vlen, vsub, fmtUtc as fmtUtcJd, tdbToUtcJd } from './astro.js';
const fmtUtc = (jdTdb) => fmtUtcJd(tdbToUtcJd(jdTdb)); // pass times are TDB; shown in UTC
import { normalizeApproach, buildEsaTrajectory } from './data.js';
import REF, { ESA_REF } from './accuracy-reference.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const api = () => (typeof window !== 'undefined' ? window.neoApi : null);
export const ESA_LIMIT_AU = 0.05; // ESA's close-approach lists stop here

// ---------------------------------------------------------------------------------------------- statistics
export function stats(xs) {
  const v = xs.filter(Number.isFinite);
  const n = v.length;
  if (!n) return { n: 0 };
  const s = v.slice().sort((a, b) => a - b), abs = v.map(Math.abs).sort((a, b) => a - b);
  const q = (arr, p) => arr[Math.min(n - 1, Math.max(0, Math.round(p * (n - 1))))];
  const mean = v.reduce((a, b) => a + b, 0) / n;
  return { n, mean, median: q(s, 0.5), min: s[0], max: s[n - 1], medianAbs: q(abs, 0.5), p90Abs: q(abs, 0.9), maxAbs: abs[n - 1], meanAbs: abs.reduce((a, b) => a + b, 0) / n };
}
const share = (xs, f) => { const v = xs.filter((x) => x != null && Number.isFinite(x)); return v.length ? v.filter(f).length / v.length : null; };
const geoMean = (xs) => { const v = xs.filter((x) => x > 0 && Number.isFinite(x)); return v.length ? Math.exp(v.reduce((a, b) => a + Math.log(b), 0) / v.length) : null; };

// JPL CAD's 3-sigma time uncertainty: "< 00:01", "00:12" (hh:mm) or "1_02:30" (d_hh:mm) -> minutes.
export function cadSigmaMinutes(s) {
  if (!s) return null;
  const m = /^(<\s*)?(?:(\d+)_)?(\d+):(\d+)$/.exec(String(s).trim());
  if (!m) return null;
  const min = (Number(m[2] || 0) * 1440) + Number(m[3]) * 60 + Number(m[4]);
  return m[1] ? Math.max(0.5, min / 2) : min;
}

export const compactId = (des) => {
  const s = String(des || '').trim().replace(/^\((\d+)\).*$/, '$1');
  if (/^\d{4}\s+[A-Z]{1,2}\d*$/.test(s)) return s.replace(/\s+/g, '');
  if (/^\d+(\s|$)/.test(s)) return s.split(/\s+/)[0];
  return s.replace(/\s+/g, '');
};

// ---------------------------------------------------------------------------------------------- matching
// A pass in both lists = same object and closest-approach times within 2 days.
export function matchPasses(nasa, esa) {
  const byId = new Map();
  for (const e of esa) { const k = compactId(e.esaId || e.des); if (!byId.has(k)) byId.set(k, []); byId.get(k).push(e); }
  const used = new Set(), matched = [], onlyNasa = [];
  for (const n of nasa) {
    const cands = (byId.get(compactId(n.des)) || []).filter((e) => !used.has(e) && Math.abs(e.jd - n.jd) < 2);
    const e = cands.sort((a, b) => Math.abs(a.jd - n.jd) - Math.abs(b.jd - n.jd))[0];
    if (e) { used.add(e); matched.push({ n, e }); } else onlyNasa.push(n);
  }
  return { matched, onlyNasa, onlyEsa: esa.filter((e) => !used.has(e)) };
}

// ---------------------------------------------------------------------------------------------- per pass
export function comparePass(n, e) {
  const sN = (n.distMaxKm - n.distMinKm) / 6;                     // CAD gives a 3-sigma range
  const sE = e.distUncertKm != null ? e.distUncertKm : (e.distMaxKm - e.distMinKm) / 6;
  const ddKm = e.distKm - n.distKm;
  const sd = Math.sqrt(sN * sN + sE * sE);
  const tN = cadSigmaMinutes(n.tSigma), tNs = tN != null ? (tN * 60) / 3 : null; // 1 sigma, s
  const tEs = e.tSigmaDays != null ? e.tSigmaDays * 86400 : null;
  const dtS = (e.jd - n.jd) * 86400;
  const st = tNs != null && tEs != null ? Math.sqrt(tNs * tNs + tEs * tEs) : null;
  const dH = e.H != null && n.H != null ? e.H - n.H : null;
  return {
    des: n.des, name: n.name, jd: n.jd, distKm: n.distKm,
    dtS, ddKm, ddRel: ddKm / n.distKm,
    sigmaNKm: sN, sigmaEKm: sE, z: sd > 0 ? ddKm / sd : null,
    uncRatio: sN > 0 && sE > 0 ? sE / sN : null,
    tSigmaNS: tNs, tSigmaES: tEs, zt: st > 0 ? dtS / st : null, timeApprox: !!e.timeApprox,
    dv: e.vRel > 0 && n.vRel > 0 ? e.vRel - n.vRel : null,
    dvRel: e.vRel > 0 && n.vRel > 0 ? (e.vRel - n.vRel) / n.vRel : null,
    dH, sizeRatio: dH != null ? Math.pow(10, -dH / 5) : null,
  };
}

// ---------------------------------------------------------------------------------------------- orbits
const ELS = [
  ['a', 'Semi-major axis a', 'au', true], ['e', 'Eccentricity e', '', true], ['q', 'Perihelion distance q', 'au', true],
  ['i', 'Inclination i', '°', false], ['om', 'Ascending node Ω', '°', false], ['w', 'Argument of perihelion ω', '°', false],
  ['ma', 'Mean anomaly M', '°', false],
];
const sigmaOf = (list, name) => { const r = (list || []).find((x) => x.name === name); const v = r && r.sigma != null ? Number(r.sigma) : null; return Number.isFinite(v) ? v : null; };
const wrap = (d) => ((d + 540) % 360) - 180;

// Orbits must be compared at the same epoch: an asteroid's elements change with time, and across a close
// Earth encounter they change a lot. nAt (optional) is JPL's orbit integrated by Horizons to ESA's epoch.
// passJd: the close approach; if it lies between JPL's own epoch and ESA's, JPL's published sigmas no
// longer describe the uncertainty at ESA's epoch, so no sigma test is made for that object.
export function compareOrbit(nd, ed, nAt = null, passJd = null) {
  const nEpoch = Number(nd.orbit.epoch), eEpoch = Number(ed.orbit.epoch);
  const sameEpoch = Math.abs(nEpoch - eEpoch) < 0.01;
  const method = sameEpoch ? 'same' : nAt ? 'horizons' : 'none';
  const crosses = !sameEpoch && passJd != null && (passJd - nEpoch) * (passJd - eEpoch) < 0;
  const N = method === 'horizons' ? nAt : nd.orbit.elements, E = ed.orbit.elements;
  const out = { des: nd.des || ed.des, sameEpoch, method, crosses, nEpoch, eEpoch, els: {} };
  out.classAgree = String((nd.orbitClass && nd.orbitClass.code) || '').toUpperCase().slice(0, 3) === String((ed.orbitClass && ed.orbitClass.code) || '').toUpperCase().slice(0, 3);
  out.classes = [nd.orbitClass && nd.orbitClass.code, ed.orbitClass && ed.orbitClass.code];
  out.phaAgree = !!nd.pha === !!ed.pha;
  if (method === 'none') return out;
  for (const [k, , , rel] of ELS) {
    const a = Number(N[k]), b = Number(E[k]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    const d = rel ? b - a : wrap(b - a);
    const sN = crosses ? null : sigmaOf(nd.orbit.elementList, k), sE = sigmaOf(ed.orbit.elementList, k);
    const sig = sN != null && sE != null ? Math.sqrt(sN * sN + sE * sE) : null;
    out.els[k] = { nasa: a, esa: b, diff: d, rel: rel && a !== 0 ? d / a : null, z: sig ? d / sig : null, uncRatio: sN && sE ? sE / sN : null };
  }
  const mN = Number(nd.orbit.moid), mE = Number(ed.orbit.moid);
  if (sameEpoch && Number.isFinite(mN) && Number.isFinite(mE)) out.moidKm = { nasa: mN * AU_KM, esa: mE * AU_KM, diff: (mE - mN) * AU_KM, rel: mN ? (mE - mN) / mN : null };
  const hN = nd.phys && nd.phys.H ? Number(nd.phys.H.value) : null;
  const hE = ed.esa && ed.esa.H != null ? Number(ed.esa.H) : null;
  if (Number.isFinite(hN) && Number.isFinite(hE)) out.dH = hE - hN;
  return out;
}

// ---------------------------------------------------------------------------------------------- physical
const PHYS = [['diameter', 'Diameter', 'km'], ['albedo', 'Albedo', ''], ['rot_per', 'Rotation period', 'h']];
export function comparePhysical(nd, ed) {
  const out = [];
  for (const [k, label, unit] of PHYS) {
    const a = nd.phys && nd.phys[k] ? Number(nd.phys[k].value) : NaN, b = ed.phys && ed.phys[k] ? Number(ed.phys[k].value) : NaN;
    if (Number.isFinite(a) && Number.isFinite(b) && a > 0) out.push({ des: nd.des || ed.des, key: k, label, unit, nasa: a, esa: b, ratio: b / a });
  }
  const tN = nd.phys && (nd.phys.spec_B || nd.phys.spec_T), tE = ed.phys && ed.phys.spec_T;
  if (tN && tE) out.push({ des: nd.des || ed.des, key: 'tax', label: 'Taxonomy', unit: '', nasa: tN.value, esa: tE.value, same: String(tN.value)[0].toUpperCase() === String(tE.value)[0].toUpperCase() });
  return out;
}

// ---------------------------------------------------------------------------------------------- risk lists
export function compareRisk(sentryRows, esaRows) {
  const N = new Map(sentryRows.map((r) => [compactId(r.des), r]));
  const E = new Map(esaRows.map((r) => [compactId(r.id), r]));
  const both = [], onlyN = [], onlyE = [];
  for (const [k, r] of N) { if (E.has(k)) both.push({ id: k, n: r, e: E.get(k) }); else onlyN.push(r); }
  for (const [k, r] of E) if (!N.has(k)) onlyE.push(r);
  const pairs = both.map(({ id, n, e }) => {
    const ipN = n.ip, ipE = e.ipCum != null ? e.ipCum : e.ipMax;
    return {
      id, ipN, ipE, logRatio: ipN > 0 && ipE > 0 ? Math.log10(ipE / ipN) : null,
      psN: n.ps, psE: e.psCum != null ? e.psCum : e.psMax, dPs: Number.isFinite(n.ps) && (e.psCum ?? e.psMax) != null ? (e.psCum ?? e.psMax) - n.ps : null,
      tsN: n.ts, tsE: e.ts, tsAgree: n.ts != null && e.ts != null ? n.ts === e.ts : null,
    };
  }).sort((a, b) => Math.max(b.ipN || 0, b.ipE || 0) - Math.max(a.ipN || 0, a.ipE || 0));
  return { nNasa: N.size, nEsa: E.size, nBoth: both.length, pairs, onlyN: onlyN.sort((a, b) => b.ip - a.ip), onlyE: onlyE.sort((a, b) => (b.ipCum ?? b.ipMax) - (a.ipCum ?? a.ipMax)) };
}

// ---------------------------------------------------------------------------------------------- paths
export function comparePath(des, nSamples, eSamples) {
  const lo = Math.max(nSamples[0].jd, eSamples[0].jd), hi = Math.min(nSamples.at(-1).jd, eSamples.at(-1).jd);
  const d = [], rel = [];
  for (const s of eSamples) {
    if (s.jd < lo || s.jd > hi) continue;
    const p = sampleAt(nSamples, s.jd).p;
    const sep = vlen(vsub(s.p, p));
    d.push(sep); rel.push(sep / vlen(p));
  }
  const caN = findClosest(nSamples), caE = findClosest(eSamples);
  return { des, sep: stats(d), rel: stats(rel), caSepKm: vlen(vsub(caE.p, caN.p)), caDtS: (caE.jd - caN.jd) * 86400, hours: (hi - lo) * 24 };
}

// ---------------------------------------------------------------------------------------------- summary
export function summarize(R) {
  const P = R.passes;
  const S = {
    dist: stats(P.map((p) => p.ddKm)), distRel: stats(P.map((p) => p.ddRel)), z: stats(P.map((p) => p.z)),
    time: stats(P.filter((p) => !p.timeApprox).map((p) => p.dtS)), zt: stats(P.filter((p) => !p.timeApprox).map((p) => p.zt)),
    v: stats(P.map((p) => p.dv)), vRel: stats(P.map((p) => p.dvRel)), H: stats(P.map((p) => p.dH)), size: stats(P.map((p) => p.sizeRatio)),
    within3: share(P.map((p) => p.z), (z) => Math.abs(z) <= 3), within3t: share(P.filter((p) => !p.timeApprox).map((p) => p.zt), (z) => Math.abs(z) <= 3),
    uncDist: geoMean(P.map((p) => p.uncRatio)), uncTime: geoMean(P.map((p) => (p.tSigmaES && p.tSigmaNS ? p.tSigmaES / p.tSigmaNS : null))),
  };
  if (R.orbits.length) {
    S.orbit = {};
    S.orbitMethods = { same: 0, horizons: 0, none: 0, crosses: 0 };
    for (const o of R.orbits) { S.orbitMethods[o.method]++; if (o.crosses) S.orbitMethods.crosses++; }
    for (const [k] of ELS) {
      const xs = R.orbits.filter((o) => o.method !== 'none').map((o) => o.els[k]).filter(Boolean);
      S.orbit[k] = { d: stats(xs.map((x) => x.diff)), rel: stats(xs.map((x) => x.rel)), z: stats(xs.map((x) => x.z)), within3: share(xs.map((x) => x.z), (z) => Math.abs(z) <= 3), unc: geoMean(xs.map((x) => x.uncRatio)) };
    }
    S.moid = stats(R.orbits.map((o) => (o.moidKm ? o.moidKm.diff : NaN)));
    S.classAgree = share(R.orbits.map((o) => (o.classAgree ? 1 : 0)), (x) => x === 1);
    S.phaAgree = share(R.orbits.map((o) => (o.phaAgree ? 1 : 0)), (x) => x === 1);
    S.sameEpoch = share(R.orbits.map((o) => (o.sameEpoch ? 1 : 0)), (x) => x === 1);
  }
  // Passes the two agencies disagree on beyond 3 sigma, largest first.
  S.outliers = P.filter((p) => Math.abs(p.z) > 3 || Math.abs(p.zt) > 3).sort((a, b) => Math.max(Math.abs(b.z || 0), Math.abs(b.zt || 0)) - Math.max(Math.abs(a.z || 0), Math.abs(a.zt || 0)));
  if (R.paths.length) S.paths = { sep: stats(R.paths.map((p) => p.sep.median)), max: stats(R.paths.map((p) => p.sep.maxAbs)), rel: stats(R.paths.map((p) => p.rel.median)) };
  // Overall agreement: every quantity that has both agencies' uncertainty, judged at 3 sigma.
  const zs = [...P.map((p) => p.z), ...P.filter((p) => !p.timeApprox).map((p) => p.zt), ...R.orbits.flatMap((o) => Object.values(o.els).map((x) => x.z))].filter(Number.isFinite);
  S.overall = { n: zs.length, within3: zs.length ? zs.filter((z) => Math.abs(z) <= 3).length / zs.length : null, within1: zs.length ? zs.filter((z) => Math.abs(z) <= 1).length / zs.length : null };
  return S;
}

// ---------------------------------------------------------------------------------------------- loading
async function loadLive(opts, status) {
  const a = api();
  const req = { daysBack: opts.daysBack, daysAhead: opts.daysAhead, maxLD: (ESA_LIMIT_AU * AU_KM) / LD_KM };
  status('Fetching NASA/JPL and ESA close-approach lists…');
  const [n, e] = await Promise.all([a.closeApproaches(req), a.esa.closeApproaches(req)]);
  if (!n.ok) throw new Error(`NASA/JPL: ${n.error}`);
  if (!e.ok) throw new Error(`ESA: ${e.error}`);
  const nasa = n.data.rows.map((r) => normalizeApproach({ ...r, source: 'nasa' })).filter((r) => r.distAu <= ESA_LIMIT_AU);
  const esa = e.data.rows.map((r) => normalizeApproach(r));
  const m = matchPasses(nasa, esa);
  const passes = m.matched.map(({ n: x, e: y }) => comparePass(x, y));
  // Orbits and physical data for the closest matched passes.
  const pick = m.matched.slice().sort((x, y) => x.n.distKm - y.n.distKm).slice(0, opts.nOrbits);
  const orbits = [], phys = [];
  for (const [k, { n: x, e: y }] of pick.entries()) {
    status(`Orbits: ${k + 1}/${pick.length} (${x.des})…`);
    const [nd, ed] = await Promise.all([a.sbdbLookup(x.des), a.esa.object(y.esaId || y.des)]);
    if (!nd.ok || !ed.ok) continue;
    let nAt = null;
    const eEpoch = Number(ed.data.orbit.epoch);
    if (Math.abs(Number(nd.data.orbit.epoch) - eEpoch) >= 0.01 && a.horizonsElements) {
      const h = await a.horizonsElements({ des: x.des, kind: nd.data.kind, jd: eEpoch });
      if (h.ok) nAt = h.data;
    }
    orbits.push(compareOrbit(nd.data, ed.data, nAt, x.jd));
    phys.push(...comparePhysical(nd.data, ed.data));
  }
  const flagged = passes.filter((p) => Math.abs(p.z) > 3 || Math.abs(p.zt) > 3).slice(0, 10);
  for (const p of flagged) {
    const nd = await a.sbdbLookup(p.des);
    if (nd.ok && nd.data.orbit) p.nasaOrbit = { nObs: nd.data.orbit.nObs, firstObs: nd.data.orbit.firstObs, lastObs: nd.data.orbit.lastObs };
  }
  status('Impact-risk lists: JPL Sentry and ESA…');
  let risk = null;
  const [sN, sE] = await Promise.all([a.sentryAll(), a.esa.riskList()]);
  if (sN.ok && sE.ok) risk = compareRisk(sN.data.rows, sE.data.rows);
  const paths = [];
  const pathPick = m.matched.slice().sort((x, y) => x.n.distKm - y.n.distKm).slice(0, opts.nPaths);
  for (const [k, { n: x, e: y }] of pathPick.entries()) {
    status(`Trajectories: ${k + 1}/${pathPick.length} (${x.des})…`);
    const [h, eph] = await Promise.all([
      a.horizonsVectors({ des: x.des, startJd: x.jd - 1, stopJd: x.jd + 1, step: '20m' }),
      a.esa.ephemeris({ des: y.esaId || y.des, startJd: y.jd - 1, stopJd: y.jd + 1, stepMinutes: 30 }),
    ]);
    if (!h.ok || !eph.ok || h.data.samples.length < 5 || eph.data.rows.length < 5) continue;
    try { paths.push(comparePath(x.des, h.data.samples, buildEsaTrajectory(eph.data.rows, y.jd, y.distKm, y.vRel).samples)); } catch (_) { /* skip */ }
  }
  return {
    origin: 'live', nasaOrigin: n.origin, esaOrigin: e.origin, window: opts,
    counts: { nasa: nasa.length, esa: esa.length, matched: m.matched.length, onlyNasa: m.onlyNasa.length, onlyEsa: m.onlyEsa.length },
    onlyNasa: m.onlyNasa.map((r) => ({ des: r.des, jd: r.jd, distKm: r.distKm, comet: r.isComet })), onlyEsa: m.onlyEsa.map((r) => ({ des: r.des, jd: r.jd, distKm: r.distKm })),
    passes, orbits, phys, risk, paths,
  };
}

// Built-in reference: the real NASA and ESA records of 2024 MK's 29 June 2024 pass.
export function loadReference() {
  const J = REF.objects[0], E = ESA_REF;
  const tt = 69.184 / 86400;
  const nasa = normalizeApproach({ ...J.cad, source: 'nasa', fullname: '2024 MK' });
  const nom = E.clolin.nom_dist_au;
  const esa = normalizeApproach({
    des: '2024 MK', esaId: '2024MK', source: 'esa', jd: E.clolin.mjd_utc + 2400000.5 + tt, dist: nom, dist_min: E.clolin.min_dist_au, dist_max: nom + (nom - E.clolin.min_dist_au),
    v_rel: null, h: E.ke1.mag[0], t_sigma_days: E.clolin.time_uncert_d, dist_uncert: E.clolin.dist_uncert_au,
  });
  const passes = [comparePass(nasa, esa)];
  const sig = (cov, k) => Math.sqrt(cov[[0, 6, 11, 15, 18, 20][k]]);
  const [ea, ee, ei, eom, ew] = E.ke1.kep;
  const eList = [['a', ea, sig(E.ke1.cov, 0)], ['e', ee, sig(E.ke1.cov, 1)], ['i', ei, sig(E.ke1.cov, 2)], ['om', eom, sig(E.ke1.cov, 3)], ['w', ew, sig(E.ke1.cov, 4)]].map(([name, value, s]) => ({ name, value: String(value), sigma: String(s) }));
  const nd = { des: '2024 MK', pha: true, orbitClass: { code: 'APO' }, orbit: { epoch: J.sbdb.epoch, moid: J.sbdb.moid, elements: J.sbdb.elements, elementList: [] }, phys: { H: { value: J.cad.h } } };
  const ed = { des: '2024 MK', pha: E.ke1.pha, orbitClass: { code: 'APO' }, orbit: { epoch: E.ke1.mjd + 2400000.5, moid: E.ke1.moid, elements: { a: ea, e: ee, i: ei, om: eom, w: ew, q: ea * (1 - ee) }, elementList: eList }, esa: { H: E.ke1.mag[0] }, phys: {} };
  const rows = E.ephem.map((r) => ({ jd: r[0] + 2400000.5 + tt, ra: (r[1] + r[2] / 60 + r[3] / 3600) * 15, dec: r[4] * (r[5] + r[6] / 60 + r[7] / 3600) }));
  const eTraj = buildEsaTrajectory(rows, esa.jd, esa.distKm, J.cad.v_rel);
  const nSamples = J.horizons.map((r) => ({ jd: r[0], p: r.slice(1, 4), v: r.slice(4, 7) }));
  return {
    origin: 'reference', window: null,
    counts: { nasa: 1, esa: 1, matched: 1, onlyNasa: 0, onlyEsa: 0 }, onlyNasa: [], onlyEsa: [],
    passes, orbits: [compareOrbit(nd, ed)], phys: [], risk: null, paths: [comparePath('2024 MK', nSamples, eTraj.samples)],
  };
}

// ---------------------------------------------------------------------------------------------- formatting
const km = (x) => { if (!Number.isFinite(x)) return '—'; const a = Math.abs(x); return a < 1 ? `${(x * 1000).toFixed(0)} m` : a < 100 ? `${x.toFixed(2)} km` : `${Math.round(x).toLocaleString('en-GB')} km`; };
const pct = (x, d = 2) => (Number.isFinite(x) ? `${x >= 0 ? '+' : ''}${(x * 100).toFixed(d)}%` : '—');
const ppm = (x) => (Number.isFinite(x) ? `${x >= 0 ? '+' : ''}${(x * 1e6).toFixed(2)} ppm` : '—');
const rel = (x) => (!Number.isFinite(x) ? '—' : Math.abs(x) < 1e-4 ? ppm(x) : pct(x, Math.abs(x) < 0.01 ? 3 : 2));
const secs = (x) => (!Number.isFinite(x) ? '—' : Math.abs(x) < 60 ? `${x >= 0 ? '+' : ''}${x.toFixed(2)} s` : `${x >= 0 ? '+' : ''}${(x / 60).toFixed(1)} min`);
const num = (x, d = 3) => (Number.isFinite(x) ? `${x >= 0 ? '+' : ''}${x.toFixed(d)}` : '—');
const sci = (x) => (Number.isFinite(x) ? (Math.abs(x) < 1e-3 && x !== 0 ? `${x >= 0 ? '+' : ''}${x.toExponential(2)}` : num(x, 6)) : '—');
const absOf = (f) => (x) => String(f(Number.isFinite(x) ? Math.abs(x) : x)).replace(/^\+/, '');
const ratio = (x) => (Number.isFinite(x) ? `× ${x.toFixed(2)}` : '—');
const share100 = (x) => (Number.isFinite(x) ? `${(x * 100).toFixed(0)}%` : '—');
const fmtIp = (p) => (!Number.isFinite(p) || p <= 0 ? '—' : p >= 0.001 ? `${(p * 100).toFixed(3)}%` : p.toExponential(1));

function zHistogram(zs, { w = 460, h = 160, title = '' } = {}) {
  const edges = [-Infinity, -3, -2, -1, 0, 1, 2, 3, Infinity], labels = ['< −3', '−3…−2', '−2…−1', '−1…0', '0…1', '1…2', '2…3', '> 3'];
  const c = new Array(8).fill(0);
  for (const z of zs.filter(Number.isFinite)) for (let k = 0; k < 8; k++) if (z >= edges[k] && z < edges[k + 1]) { c[k]++; break; }
  const max = Math.max(1, ...c), pad = { l: 26, r: 6, t: 16, b: 24 }, bw = (w - pad.l - pad.r) / 8, ih = h - pad.t - pad.b;
  let s = `<svg class="ps-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}">`;
  c.forEach((v, k) => {
    const x = pad.l + k * bw + bw * 0.14, bh = (v / max) * ih, out = k === 0 || k === 7;
    s += `<rect x="${x}" y="${pad.t + ih - bh}" width="${bw * 0.72}" height="${bh}" class="ps-bar${out ? ' hi' : ''}"><title>${labels[k]} σ: ${v}</title></rect>`;
    if (v) s += `<text x="${x + bw * 0.36}" y="${pad.t + ih - bh - 3}" class="val" text-anchor="middle">${v}</text>`;
    s += `<text x="${x + bw * 0.36}" y="${h - 8}" class="ax" text-anchor="middle">${labels[k]}</text>`;
  });
  return `${s}<line x1="${pad.l}" x2="${w - pad.r}" y1="${pad.t + ih}" y2="${pad.t + ih}" class="grid"/></svg>`;
}

function tile(label, value, sub) { return `<div class="cmp-tile"><div class="k">${label}</div><div class="v">${value}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`; }

// ---------------------------------------------------------------------------------------------- rendering
export let lastCompare = null;

function render(R) {
  const S = R.summary, el = $('#cmp-results');
  const P = R.passes;
  const lead = P.length
    ? `Across <b>${P.length}</b> close approach${P.length === 1 ? '' : 'es'} listed by both agencies, ESA's miss distances differ from NASA's by a median of <b>${km(S.dist.medianAbs)}</b> (${rel(S.distRel.median)} of the distance), and <b>${share100(S.within3)}</b> agree within the two agencies' combined 3σ uncertainty. Closest-approach times differ by a median of <b>${absOf(secs)(S.time.medianAbs)}</b>.${S.orbit ? ` Orbits agree to a median of ${rel(S.orbit.a.rel.median)} in semi-major axis; ${share100(S.classAgree)} share the same orbit class.` : ''}${R.risk ? ` ${R.risk.nBoth} objects are on both impact-risk lists, ${R.risk.onlyN.length} only on NASA's and ${R.risk.onlyE.length} only on ESA's.` : ''}`
    : 'No close approach was found in both lists for this window.';
  const passRows = P.slice().sort((a, b) => a.jd - b.jd).map((p) => `<tr><td>${esc(p.des)}</td><td>${fmtUtc(p.jd).slice(0, 16)}</td><td>${km(p.distKm)}</td>
    <td>${p.timeApprox ? 'date only' : secs(p.dtS)}</td><td>${km(p.ddKm)}</td><td>${rel(p.ddRel)}</td><td>${Number.isFinite(p.z) ? p.z.toFixed(2) : '—'}</td>
    <td>${km(p.sigmaNKm)} / ${km(p.sigmaEKm)}</td><td>${p.dv != null ? num(p.dv, 2) : '—'}</td><td>${p.dH != null ? num(p.dH, 2) : '—'}</td></tr>`).join('');
  const qRow = (name, st, relSt, within, unit) => `<tr><td>${name}</td><td>${st.n || 0}</td><td>${unit(st.median)}</td><td>${absOf(unit)(st.medianAbs)}</td><td>${absOf(unit)(st.p90Abs)}</td><td>${relSt ? rel(relSt.median) : '—'}</td><td>${within != null ? share100(within) : '—'}</td></tr>`;
  const orbitRows = S.orbit ? ELS.map(([k, label, unit]) => {
    const o = S.orbit[k]; if (!o || !o.d.n) return '';
    const f = (x) => (unit === '°' ? `${sci(x)}°` : `${sci(x)}${unit ? ` ${unit}` : ''}`);
    return `<tr><td>${label}</td><td>${o.d.n}</td><td>${f(o.d.median)}</td><td>${absOf(f)(o.d.medianAbs)}</td><td>${o.rel.n ? rel(o.rel.median) : '—'}</td><td>${o.z.n ? o.z.medianAbs.toFixed(2) : '—'}</td><td>${o.within3 != null ? share100(o.within3) : '—'}</td><td>${o.unc ? ratio(o.unc) : '—'}</td></tr>`;
  }).join('') : '';
  const physRows = R.phys.length ? R.phys.map((x) => `<tr><td>${esc(x.des)}</td><td>${esc(x.label)}</td><td>${esc(x.nasa)}${x.unit ? ` ${x.unit}` : ''}</td><td>${esc(x.esa)}${x.unit ? ` ${x.unit}` : ''}</td><td>${x.ratio ? ratio(x.ratio) : x.same ? 'same class' : 'differs'}</td></tr>`).join('') : '';
  const riskBoth = R.risk ? R.risk.pairs.slice(0, 15).map((x) => `<tr><td>${esc(x.id)}</td><td>${fmtIp(x.ipN)}</td><td>${fmtIp(x.ipE)}</td><td>${x.logRatio != null ? ratio(Math.pow(10, x.logRatio)) : '—'}</td><td>${Number.isFinite(x.psN) ? x.psN.toFixed(2) : '—'} / ${Number.isFinite(x.psE) ? x.psE.toFixed(2) : '—'}</td><td>${x.tsN ?? '—'} / ${x.tsE ?? '—'}</td></tr>`).join('') : '';
  const pathRows = R.paths.map((p) => `<tr><td>${esc(p.des)}</td><td>${p.hours.toFixed(0)} h</td><td>${km(p.sep.median)}</td><td>${km(p.sep.maxAbs)}</td><td>${absOf(rel)(p.rel.median)}</td><td>${km(p.caSepKm)}</td><td>${secs(p.caDtS)}</td></tr>`).join('');
  const only = (arr, max = 12) => arr.slice(0, max).map((r) => `${esc(r.des)}${r.comet ? ' (comet)' : ''}`).join(', ') + (arr.length > max ? ` and ${arr.length - max} more` : '');
  el.innerHTML = `
    <article class="ps-card wide cmp-summary"><header><h3>Summary</h3><span class="ps-verdict ${S.overall.within3 == null ? 'chance' : S.overall.within3 >= 0.9 ? 'phys' : 'bias'}">${S.overall.within3 == null ? 'No uncertainties to judge' : `${share100(S.overall.within3)} agree within 3σ`}</span></header>
      <p>${lead}</p>
      <div class="cmp-tiles">
        ${tile('Passes compared', P.length, `${R.counts.nasa} NASA · ${R.counts.esa} ESA in window`)}
        ${tile('Distance, median |Δ|', km(S.dist.medianAbs), `${rel(S.distRel.median)} relative · 90% within ${km(S.dist.p90Abs)}`)}
        ${tile('Distance within 3σ', share100(S.within3), `median |z| ${S.z.n ? S.z.medianAbs.toFixed(2) : '—'}`)}
        ${tile('Time, median |Δ|', absOf(secs)(S.time.medianAbs), `${share100(S.within3t)} within 3σ`)}
        ${tile('Speed, median Δ', S.v.n ? `${num(S.v.median, 2)} km/s` : '—', S.vRel.n ? `${rel(S.vRel.median)} relative` : '')}
        ${tile('Uncertainty, ESA ÷ NASA', S.uncDist ? ratio(S.uncDist) : '—', 'distance σ, geometric mean')}
        ${tile('All checks within 3σ', share100(S.overall.within3), `${S.overall.n} value${S.overall.n === 1 ? '' : 's'} with both uncertainties · ${share100(S.overall.within1)} within 1σ`)}
      </div></article>

    <article class="ps-card"><header><h3>1 · Coverage</h3></header>
      <div class="kv">
        <div>Window</div><div>${R.window ? `${R.window.daysBack ? `past ${R.window.daysBack} days and ` : ''}next ${R.window.daysAhead} days, within 0.05 au (19.5 LD)` : '2024 MK, 29 June 2024 (built-in)'}</div>
        <div>NASA/JPL passes</div><div>${R.counts.nasa}</div><div>ESA passes</div><div>${R.counts.esa}</div>
        <div>In both</div><div><b>${R.counts.matched}</b></div><div>Only NASA</div><div>${R.counts.onlyNasa}</div><div>Only ESA</div><div>${R.counts.onlyEsa}</div>
      </div>
      <p>Matched by designation, with closest-approach times within 2 days. ESA lists asteroids only and stops at 0.05 au, so comets and passes just outside the limit (after rounding) appear only in NASA's list; ESA also lists some objects whose orbits put them just inside the limit where JPL's put them outside, and the reverse.${R.onlyNasa.length ? ` Only NASA: ${only(R.onlyNasa)}.` : ''}${R.onlyEsa.length ? ` Only ESA: ${only(R.onlyEsa)}.` : ''}</p></article>

    <article class="ps-card"><header><h3>2 · Miss distance against uncertainty</h3><span class="ps-verdict ${S.within3 >= 0.9 ? 'phys' : 'bias'}">${share100(S.within3)} within 3σ</span></header>
      ${zHistogram(P.map((p) => p.z), { title: 'Distance difference in combined sigma' })}
      <p>Each bar counts passes by how far ESA's distance is from NASA's, in units of their combined uncertainty (z = Δ ÷ √(σ_NASA² + σ_ESA²)). If both agencies were measuring the same thing with honest error bars, about 68% would fall within ±1 and 99.7% within ±3; amber bars are disagreements beyond 3σ.</p></article>

    <article class="ps-card wide"><header><h3>3 · Close approaches: how much the figures change</h3></header>
      <div class="acc-table-wrap"><table class="el acc-table"><thead><tr><th>Quantity (ESA − NASA)</th><th>N</th><th>Median Δ</th><th>Median |Δ|</th><th>90th pct |Δ|</th><th>Median relative Δ</th><th>Within 3σ</th></tr></thead><tbody>
        ${qRow('Miss distance', S.dist, S.distRel, S.within3, km)}
        ${qRow('Closest-approach time', S.time, null, S.within3t, secs)}
        ${qRow('Speed relative to Earth (km/s)', S.v, S.vRel, null, (x) => num(x, 3))}
        ${qRow('Absolute magnitude H', S.H, null, null, (x) => num(x, 2))}
        ${qRow('Implied size ratio (from H)', { ...S.size, median: S.size.median - 1, medianAbs: S.size.medianAbs - 1, p90Abs: S.size.p90Abs - 1 }, null, null, (x) => rel(x))}
      </tbody></table></div>
      <p>Relative Δ is ESA − NASA divided by NASA's value. ESA lists speed to 0.1 km/s and H to 0.1 mag, so differences below those steps are rounding. Time uses UTC → TDB with leap seconds for ESA; passes ESA lists by date only are left out of the time figures. Uncertainty ratio, ESA ÷ NASA: distance ${ratio(S.uncDist)}, time ${ratio(S.uncTime)} (NASA's CAD time uncertainty is rounded to the minute).</p>
      <details class="cmp-details"><summary>Every matched pass (${P.length})</summary><div class="acc-table-wrap"><table class="el acc-table"><thead><tr><th>Object</th><th>Closest approach (UTC)</th><th>NASA distance</th><th>Δ time</th><th>Δ distance</th><th>Relative</th><th>z</th><th>σ NASA / ESA</th><th>Δ speed</th><th>Δ H</th></tr></thead><tbody>${passRows}</tbody></table></div></details></article>

    ${S.outliers.length ? `<article class="ps-card wide"><header><h3>Disagreements beyond 3σ (${S.outliers.length})</h3></header>
      <div class="acc-table-wrap"><table class="el acc-table"><thead><tr><th>Object</th><th>Closest approach</th><th>Δ time</th><th>Δ distance</th><th>z distance / time</th><th>Δ speed</th><th>NASA orbit</th></tr></thead><tbody>
      ${S.outliers.map((p) => `<tr><td>${esc(p.des)}</td><td>${fmtUtc(p.jd).slice(0, 16)}</td><td>${secs(p.dtS)}</td><td>${km(p.ddKm)} (${rel(p.ddRel)})</td><td>${Number.isFinite(p.z) ? p.z.toFixed(1) : '—'} / ${Number.isFinite(p.zt) ? p.zt.toFixed(1) : '—'}</td><td>${p.dv != null ? `${num(p.dv, 2)} km/s` : '—'}</td><td>${p.nasaOrbit ? `${p.nasaOrbit.nObs ?? '?'} obs, ${esc(p.nasaOrbit.firstObs || '?')} → ${esc(p.nasaOrbit.lastObs || '?')}` : '—'}</td></tr>`).join('')}
      </tbody></table></div>
      <p>Differences this large usually mean the two agencies fitted different sets of observations, most often for an object found days earlier: one has newer measurements than the other. They settle as both update; check the latest orbit on each agency's site before relying on either.</p></article>` : ''}

    ${S.orbit ? `<article class="ps-card wide"><header><h3>4 · Orbits (${R.orbits.length} objects)</h3><span class="ps-verdict ${S.classAgree === 1 ? 'phys' : 'bias'}">class ${share100(S.classAgree)} · PHA ${share100(S.phaAgree)} agree</span></header>
      <div class="acc-table-wrap"><table class="el acc-table"><thead><tr><th>Element (ESA − NASA)</th><th>N</th><th>Median Δ</th><th>Median |Δ|</th><th>Median relative</th><th>Median |Δ|/σ</th><th>Within 3σ</th><th>σ ratio ESA÷NASA</th></tr></thead><tbody>${orbitRows}</tbody></table></div>
      <p>Orbits are compared at the same moment (ESA's epoch): ${S.orbitMethods.same} were published at the same epoch, ${S.orbitMethods.horizons} had JPL's orbit integrated to ESA's epoch by JPL Horizons${S.orbitMethods.none ? `, and ${S.orbitMethods.none} could not be brought to a common epoch and are left out` : ''}. Each agency's orbit is its own fit to the observations, so small differences are expected; |Δ|/σ says whether they exceed both agencies' stated uncertainties.${S.orbitMethods.crosses ? ` For ${S.orbitMethods.crosses} object${S.orbitMethods.crosses === 1 ? '' : 's'} the Earth encounter lies between the two epochs; JPL's uncertainty then no longer applies at ESA's epoch, so those are compared without a σ test.` : ''}${S.moid && S.moid.n ? ` Earth MOID (same-epoch orbits) differs by a median of ${km(S.moid.medianAbs)}.` : ''}</p></article>` : ''}

    ${physRows ? `<article class="ps-card"><header><h3>5 · Physical data</h3></header><div class="acc-table-wrap"><table class="el acc-table"><thead><tr><th>Object</th><th>Property</th><th>NASA</th><th>ESA</th><th>ESA ÷ NASA</th></tr></thead><tbody>${physRows}</tbody></table></div>
      <p>Only properties both agencies list are compared. Both draw on the same published measurements, so differences usually mean a different source was preferred.</p></article>` : ''}

    ${R.risk ? `<article class="ps-card wide"><header><h3>6 · Impact-risk lists</h3><span class="ps-verdict chance">${R.risk.nBoth} on both lists</span></header>
      <div class="kv"><div>JPL Sentry</div><div>${R.risk.nNasa} objects</div><div>ESA risk list</div><div>${R.risk.nEsa} objects</div><div>On both</div><div>${R.risk.nBoth}</div>
        <div>Impact probability, ESA ÷ NASA</div><div>median ${ratio(Math.pow(10, stats(R.risk.pairs.map((x) => x.logRatio)).median))}, 90% within ${ratio(Math.pow(10, stats(R.risk.pairs.map((x) => x.logRatio)).p90Abs))}</div>
        <div>Within a factor 2 / 10</div><div>${share100(share(R.risk.pairs.map((x) => x.logRatio), (v) => Math.abs(v) <= Math.log10(2)))} / ${share100(share(R.risk.pairs.map((x) => x.logRatio), (v) => Math.abs(v) <= 1))}</div>
        <div>Palermo scale, ESA − NASA</div><div>median ${num(stats(R.risk.pairs.map((x) => x.dPs)).median, 2)}</div>
        <div>Torino rating the same</div><div>${share100(share(R.risk.pairs.map((x) => (x.tsAgree == null ? null : x.tsAgree ? 1 : 0)), (x) => x === 1))}</div></div>
      <div class="acc-table-wrap"><table class="el acc-table"><thead><tr><th>Object</th><th>NASA impact prob.</th><th>ESA impact prob.</th><th>ESA ÷ NASA</th><th>Palermo NASA / ESA</th><th>Torino NASA / ESA</th></tr></thead><tbody>${riskBoth}</tbody></table></div>
      <p>The two systems (JPL Sentry-II and ESA Aegis) search for possible impacts independently, so small objects with short arcs often appear on one list only. Only NASA: ${R.risk.onlyN.length}; only ESA: ${R.risk.onlyE.length}.</p></article>` : ''}

    ${R.paths.length ? `<article class="ps-card wide"><header><h3>7 · Trajectories</h3></header>
      <div class="acc-table-wrap"><table class="el acc-table"><thead><tr><th>Object</th><th>Span</th><th>Median separation</th><th>Max separation</th><th>Relative to distance</th><th>At closest approach</th><th>Δ time of closest point</th></tr></thead><tbody>${pathRows}</tbody></table></div>
      <p>NASA's path is JPL Horizons' state vectors; ESA's is rebuilt by the app from ESA's sky positions and ESA's closest-approach distance (see Accuracy). The separation is the distance between the two positions at the same instant.</p></article>` : ''}

    <article class="ps-card wide"><header><h3>Method</h3></header>
      <p>Both lists are requested for the same window and limited to 0.05 au, ESA's limit. ESA times (UTC) are converted to TDB with the leap-second table; JPL times are TDB. NASA's distance σ is a sixth of CAD's 3σ range; ESA's is the distance uncertainty from the object's .clolin record. Orbits are compared at ESA's epoch, with JPL's orbit integrated there by JPL Horizons when the agencies publish different epochs; σ comes from each agency's covariance. "Within 3σ" means |Δ| ≤ 3 √(σ_NASA² + σ_ESA²). Relative changes are ESA − NASA over the NASA value; ratios are geometric means. Data: ${R.origin === 'live' ? `live (NASA ${R.nasaOrigin}, ESA ${R.esaOrigin}), ${new Date(R.ranAt).toLocaleString()}` : 'built-in reference records of 2024 MK (JPL fetched 12 Dec 2026, ESA 13 Dec 2026)'}.</p></article>`;
  if (window.__annotate) window.__annotate(el);
}

// ---------------------------------------------------------------------------------------------- report file
export function reportMarkdown(R) {
  const S = R.summary, L = [];
  L.push(`# NASA vs ESA close-approach comparison`, '', `Generated by NEO Tracker on ${new Date(R.ranAt).toISOString()} from ${R.origin === 'live' ? 'live NASA/JPL and ESA NEOCC data' : 'built-in reference records (2024 MK)'}.`, '');
  L.push('## Summary', '', `| Measure | Value |`, `|---|---|`,
    `| Passes compared | ${R.passes.length} (NASA ${R.counts.nasa}, ESA ${R.counts.esa}, only NASA ${R.counts.onlyNasa}, only ESA ${R.counts.onlyEsa}) |`,
    `| Miss distance, median ESA − NASA | ${km(S.dist.median)} (${rel(S.distRel.median)}) |`,
    `| Miss distance, median / 90th percentile |Δ| | ${km(S.dist.medianAbs)} / ${km(S.dist.p90Abs)} |`,
    `| Miss distance within combined 3σ | ${share100(S.within3)} |`,
    `| Closest-approach time, median |Δ| | ${absOf(secs)(S.time.medianAbs)} (${share100(S.within3t)} within 3σ) |`,
    `| Speed, median Δ | ${S.v.n ? `${num(S.v.median, 3)} km/s (${rel(S.vRel.median)})` : '—'} |`,
    `| H, median Δ | ${S.H.n ? num(S.H.median, 2) : '—'} mag |`,
    `| Distance uncertainty, ESA ÷ NASA | ${ratio(S.uncDist)} |`,
    `| All values with both uncertainties within 3σ | ${share100(S.overall.within3)} of ${S.overall.n} |`, '');
  if (S.orbit) {
    L.push('## Orbits', '', '| Element | N | Median Δ | Median |Δ| | Median relative | Median |Δ|/σ | Within 3σ |', '|---|---|---|---|---|---|---|');
    for (const [k, label] of ELS) { const o = S.orbit[k]; if (o && o.d.n) L.push(`| ${label} | ${o.d.n} | ${sci(o.d.median)} | ${absOf(sci)(o.d.medianAbs)} | ${o.rel.n ? rel(o.rel.median) : '—'} | ${o.z.n ? o.z.medianAbs.toFixed(2) : '—'} | ${o.within3 != null ? share100(o.within3) : '—'} |`); }
    const M = S.orbitMethods;
    L.push('', `Compared at ESA's epoch: ${M.same} published at the same epoch, ${M.horizons} with JPL's orbit integrated to ESA's epoch by JPL Horizons${M.none ? `, ${M.none} left out (no common epoch)` : ''}.${M.crosses ? ` ${M.crosses} with the Earth encounter between the two epochs are compared without a σ test.` : ''} Orbit class agreement ${share100(S.classAgree)}, PHA flag agreement ${share100(S.phaAgree)}.`, '');
  }
  if (S.outliers.length) {
    L.push('## Disagreements beyond 3σ', '', '| Object | Closest approach (UTC) | Δ time | Δ distance | z distance / time | Δ speed | NASA orbit |', '|---|---|---|---|---|---|---|');
    for (const p of S.outliers) L.push(`| ${p.des} | ${fmtUtc(p.jd)} | ${secs(p.dtS)} | ${km(p.ddKm)} (${rel(p.ddRel)}) | ${Number.isFinite(p.z) ? p.z.toFixed(1) : '—'} / ${Number.isFinite(p.zt) ? p.zt.toFixed(1) : '—'} | ${p.dv != null ? `${num(p.dv, 2)} km/s` : '—'} | ${p.nasaOrbit ? `${p.nasaOrbit.nObs ?? '?'} obs, ${p.nasaOrbit.firstObs || '?'} to ${p.nasaOrbit.lastObs || '?'}` : '—'} |`);
    L.push('', 'Usually the agencies fitted different observations (one has newer data), most often for objects found days earlier.', '');
  }
  if (R.risk) {
    const lr = stats(R.risk.pairs.map((x) => x.logRatio)), dps = stats(R.risk.pairs.map((x) => x.dPs));
    const tsSame = share(R.risk.pairs.map((x) => (x.tsAgree == null ? null : x.tsAgree ? 1 : 0)), (x) => x === 1);
    const within = (f) => share(R.risk.pairs.map((x) => x.logRatio), (v) => Math.abs(v) <= Math.log10(f));
    L.push('## Impact-risk lists', '', '| Measure | Value |', '|---|---|',
      `| Objects on JPL Sentry / ESA list / both | ${R.risk.nNasa} / ${R.risk.nEsa} / ${R.risk.nBoth} |`,
      `| Only on NASA's / only on ESA's | ${R.risk.onlyN.length} / ${R.risk.onlyE.length} |`,
      `| Impact probability ESA ÷ NASA, median | ${ratio(Math.pow(10, lr.median))} |`,
      `| Within a factor 2 / 10 | ${share100(within(2))} / ${share100(within(10))} |`,
      `| Palermo scale ESA − NASA, median | ${num(dps.median, 2)} |`,
      `| Torino rating the same | ${share100(tsSame)} |`, '',
      `The ${Math.min(25, R.risk.pairs.length)} objects with the highest impact probability on either list (the full list is in the research package's JSON):`, '',
      '| Object | NASA IP | ESA IP | ESA ÷ NASA | Palermo NASA / ESA | Torino NASA / ESA |', '|---|---|---|---|---|---|');
    for (const x of R.risk.pairs.slice(0, 25)) L.push(`| ${x.id} | ${fmtIp(x.ipN)} | ${fmtIp(x.ipE)} | ${x.logRatio != null ? ratio(Math.pow(10, x.logRatio)) : '—'} | ${Number.isFinite(x.psN) ? x.psN.toFixed(2) : '—'} / ${Number.isFinite(x.psE) ? x.psE.toFixed(2) : '—'} | ${x.tsN ?? '—'} / ${x.tsE ?? '—'} |`);
    L.push('');
  }
  if (R.paths.length) {
    L.push('## Trajectories', '', '| Object | Median separation | Max separation | At closest approach |', '|---|---|---|---|');
    for (const p of R.paths) L.push(`| ${p.des} | ${km(p.sep.median)} | ${km(p.sep.maxAbs)} | ${km(p.caSepKm)} |`);
    L.push('');
  }
  L.push('## Every matched pass', '', '| Object | Closest approach (UTC) | NASA distance | Δ time | Δ distance | Relative | z | Δ speed | Δ H |', '|---|---|---|---|---|---|---|---|---|');
  for (const p of R.passes) L.push(`| ${p.des} | ${fmtUtc(p.jd)} | ${km(p.distKm)} | ${p.timeApprox ? 'date only' : secs(p.dtS)} | ${km(p.ddKm)} | ${rel(p.ddRel)} | ${Number.isFinite(p.z) ? p.z.toFixed(2) : '—'} | ${p.dv != null ? num(p.dv, 2) : '—'} | ${p.dH != null ? num(p.dH, 2) : '—'} |`);
  L.push('', '## Method', '', 'Matched by designation with closest-approach times within 2 days; both lists limited to 0.05 au. ESA times converted from UTC to TDB with leap seconds. NASA distance σ = CAD 3σ range ÷ 6; ESA σ from the object\'s .clolin record; orbits compared at ESA\'s epoch (JPL\'s integrated there by JPL Horizons when the epochs differ), σ from each covariance. Within 3σ: |Δ| ≤ 3√(σ_NASA² + σ_ESA²). Relative change = (ESA − NASA) ÷ NASA.', '');
  return L.join('\n');
}

// ---------------------------------------------------------------------------------------------- wiring
let running = false;
export async function runCompare() {
  if (running) return; running = true;
  const status = (t) => { $('#cmp-status').textContent = t; };
  $('#cmp-run').disabled = true;
  try {
    const win = $('#cmp-window').value.split(','), opts = { daysBack: Number(win[0]), daysAhead: Number(win[1]), nOrbits: Number($('#cmp-orbits').value), nPaths: Number($('#cmp-paths').value) };
    let R;
    const a = api();
    if ($('#cmp-source').value === 'live' && a && a.esa && a.sentryAll) {
      try { R = await loadLive(opts, status); } catch (e) { R = loadReference(); R.why = e.message; }
    } else R = loadReference();
    R.ranAt = new Date().toISOString();
    R.summary = summarize(R);
    lastCompare = R;
    render(R);
    $('#cmp-note').textContent = R.origin === 'live' ? `Live data · ${new Date(R.ranAt).toLocaleString()}` : `Built-in reference: the real NASA and ESA records of 2024 MK${R.why ? ` · live comparison not possible: ${R.why}` : ''}`;
    status('Done');
  } catch (e) { status(`Failed: ${e.message}`); } finally { running = false; $('#cmp-run').disabled = false; }
}

export async function saveCompareReport(toast) {
  if (!lastCompare) { toast('Run the comparison first.', 3000); return; }
  const text = reportMarkdown(lastCompare), fileName = `NEO-Tracker_NASA-vs-ESA_${lastCompare.ranAt.slice(0, 10)}.md`;
  const a = api();
  if (a && a.saveText) {
    const r = await a.saveText({ text, fileName, title: 'Save comparison report', ext: 'md' });
    if (r.ok) toast(`Report saved: ${r.path}`, 6000); else if (!r.canceled) toast(`Could not save: ${r.error}`, 6000);
  } else {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
    const link = document.createElement('a'); link.href = url; link.download = fileName; document.body.appendChild(link); link.click(); link.remove();
  }
}

let started = false;
export function initCompare(toast) {
  $('#cmp-run').addEventListener('click', runCompare);
  $('#cmp-save').addEventListener('click', () => saveCompareReport(toast));
  for (const id of ['#cmp-window', '#cmp-source']) $(id).addEventListener('change', runCompare);
  if (!api() || !api().esa) $('#cmp-source').value = 'reference';
}
export function onCompareTabShown() { if (!started) { started = true; runCompare(); } }
