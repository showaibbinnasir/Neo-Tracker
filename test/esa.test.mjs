// ESA NEOCC parsers and the ESA trajectory/uncertainty methods, checked with real ESA data for 2024 MK
// (test/fixtures/esa-2024MK.json, fetched 2026-12-13) against JPL's record of the same pass.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const E = require('../main/esa-parse.js');
const { buildEsaTrajectory, nearestElements } = await import('../src/data.js');
const { monteCarlo } = await import('../src/uncertainty.js');
const A = await import('../src/astro.js');
const fx = (n) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url)));
const ESA = fx('esa-2024MK.json'), JPL = fx('2024MK.json');

// The .ke1 file as ESA serves it (lines reproduced from the real file).
const KE1 = `format  = 'OEF2.0'       ! file format
rectype = 'ML'           ! record type (1L/ML)
refsys  = ECLM J2000     ! default reference system
END_OF_HEADER
2024MK
! Keplerian elements: a, e, i, long. node, arg. peric., mean anomaly
 KEP   2.2045080731742841E+00 5.4217499505187594E-01 8.3856761446955 277.7845767538225 14.8850669716685 2.0963225934093521E+02
 MJD     61200.000000000 TDT
 MAG  21.907  0.150
! Non-gravitational parameters: model used, number of model parameters, dimension
 LSP   0  0    6
! PERIHELION   1.0092789195091960E+00
! APHELION   3.3997372268393722E+00
! ANODE   4.5657697572546842E-03
! DNODE   2.2864917497082886E+00
! MOID   3.8750543957684577E-03
! PERIOD   1.1955451095280182E+03
! PHA  T
! VINFTY   16.3457759436275
! U_PAR 0.1
! ORB_TYPE Apollo
! RMS    3.29618E-08   5.76725E-09   1.12559E-06   4.40646E-07   3.65824E-06   4.30534E-06
 COV   1.086479598897538E-15  1.578066385228840E-16  1.574833235831909E-14
 COV  -1.095300637511863E-14 -4.635802725477548E-14 -1.385450477132611E-13
 COV   3.326115562873880E-17  3.334368272603980E-15 -1.632344187589471E-15
 COV   4.100559789881724E-15 -2.310078735138212E-14  1.266960338418089E-12
 COV  -1.334177210018363E-13  3.819277821271355E-13 -2.304571066469776E-12
 COV   1.941692977267447E-13  4.168266923815713E-13  1.382450165622742E-12
 COV   1.338273408976497E-11  2.780543393665392E-12  1.853595337479725E-11
 COR   1.000000000000000E+00  8.301294356408664E-01  4.244653795820967E-01
`;

test('designations: compact for ESA files, spaced for display', () => {
  assert.equal(E.compact('2024 MK'), '2024MK');
  assert.equal(E.compact('99942 Apophis'), '99942');
  assert.equal(E.compact('(99942) Apophis'), '99942');
  assert.equal(E.pretty('2026WN4'), '2026 WN4');
  assert.equal(E.pretty('99942'), '99942');
});
test('UTC to TDB uses the leap-second table', () => {
  assert.ok(Math.abs(E.ttMinusUtcSeconds(2460491) - 69.184) < 1e-9);
  assert.ok(Math.abs(E.ttMinusUtcSeconds(2451545) - 64.184) < 1e-9); // 2000: 32 leap seconds
});
test('ESA and JPL closest-approach times differ only by UTC vs TDB (2024 MK)', () => {
  const esaTdb = E.utcToTdb(ESA.clolin.mjd_utc + 2400000.5);
  assert.ok(Math.abs((esaTdb - JPL.cad.jd) * 86400) < 1, `${(esaTdb - JPL.cad.jd) * 86400} s`);
});
test('OEF orbit file: elements, derived values and the covariance matrix', () => {
  const o = E.parseOef(KE1);
  assert.equal(o.elements.a, 2.2045080731742841);
  assert.equal(o.elements.epoch, 61200 + 2400000.5);
  assert.equal(o.pha, true); assert.equal(o.orbType, 'Apollo'); assert.equal(o.moid, 3.8750543957684577e-3);
  const M = o.covariance.matrix;
  // sqrt(diagonal) must equal ESA's RMS line
  const rms = [3.29618e-08, 5.76725e-09, 1.12559e-06, 4.40646e-07, 3.65824e-06, 4.30534e-06];
  rms.forEach((s, k) => assert.ok(Math.abs(Math.sqrt(M[k][k]) / s - 1) < 1e-4, `element ${k}`));
  assert.equal(M[0][5], M[5][0]);
  assert.equal(E.neoClass(o.elements.a, o.elements.e), 'APO');
});
test('clolin row parses (EARTH, 29 June 2024)', () => {
  const line = 'EARTH   2024/06/29.57499  60490.574985492  3.399814435E-07  1.974753871694371E-03  1.974750947376849E-03  9.747849669755401E-10  9.780E-10  8.918E-10  1.00E+00';
  const [r] = E.parseClolin(`TIME SCALE = 'UTC'\n BODY CALENDAR-TIME MJD-TIME TIME-UNCERT. NOM.-DISTANCE MIN.-POSS.-DIST. DIST.-UNCERT. STRETCH WIDTH PROBABILITY\n${line}`);
  assert.equal(r.body, 'EARTH'); assert.equal(r.nomAu, 1.974753871694371e-3);
  assert.ok(Math.abs((r.nomAu - r.minAu) / r.uncertAu - 3) < 0.01, 'minimum possible distance = nominal - 3 sigma');
});
test('close-approach list rows parse (pipe table)', () => {
  const txt = 'Last Update: 2026-12-05 19:23 UTC\n header 1\n header 2\n header 3\n2026DM15            | 2026-03-06 |   4712193 | 0.031499 | 12.259 |   100 | * | 22.7 | 18.4 |  7.9 | 1.133\n';
  const { rows, updated } = E.parseCloseList(txt);
  assert.equal(updated, '2026-12-05 19:23 UTC');
  assert.equal(rows.length, 1); assert.equal(rows[0].des, '2026 DM15'); assert.equal(rows[0].diameterEstimated, true);
  assert.equal(rows[0].vRel, 7.9); assert.equal(rows[0].timeKnown, false);
});
test('ephemeris rows parse, including a declination of -1 degree', () => {
  const txt = 'Ephemerides generation for: 2024MK\n\n 29 Jun 2024  8.000 60490.333333  17 56 32.247 -34 18 30.14  9.61 ...\n 29 Jun 2024 16.000 60490.666666  20 25 13.701 - 1 34 26.18  9.9 ...\n';
  const rows = E.parseEphemerides(txt);
  assert.equal(rows.length, 2);
  assert.ok(Math.abs(rows[0].ra - (17 + 56 / 60 + 32.247 / 3600) * 15) < 1e-9);
  assert.ok(Math.abs(rows[1].dec + (1 + 34 / 60 + 26.18 / 3600)) < 1e-9);
});
test('risk list rows parse', () => {
  const [r] = E.parseRiskList('Last Update: x\nh\nh\nh\n2023VD3              |   14 | * | 2034-11-08 17:08 | 2.35E-3 | -2.67 | 0 | 21.01 | 2034-2039 | 2.35E-3 | -2.67\n');
  assert.equal(r.id, '2023VD3'); assert.equal(r.ipMax, 2.35e-3); assert.equal(r.firstYear, 2034); assert.equal(r.psCum, -2.67);
});

const tt = 69.184 / 86400;
const rows = ESA.ephem.map((r) => ({ jd: r[0] + 2400000.5 + tt, ra: (r[1] + r[2] / 60 + r[3] / 3600) * 15, dec: r[4] * (r[5] + r[6] / 60 + r[7] / 3600) }));
const caJd = ESA.clolin.mjd_utc + 2400000.5 + tt;
const jplSamples = JPL.horizons.map((r) => ({ jd: r[0], p: r.slice(1, 4), v: r.slice(4, 7) }));

test('ESA-built path: speed fit matches JPL to 0.01% and stays within 50 km of JPL Horizons', () => {
  const t = buildEsaTrajectory(rows, caJd, ESA.clolin.nom_dist_au * A.AU_KM);
  assert.ok(Math.abs(t.vp / JPL.cad.v_rel - 1) < 1e-4, `vp ${t.vp}`);
  assert.ok(t.rmsArcsec < 3, `rms ${t.rmsArcsec}`);
  for (const s of t.samples) assert.ok(A.vlen(A.vsub(s.p, A.sampleAt(jplSamples, s.jd).p)) < 50);
});
test('Monte Carlo on ESA covariance (mid-arc epoch) matches ESA 3-sigma within 30 %', () => {
  const t = buildEsaTrajectory(rows, caJd, ESA.clolin.nom_dist_au * A.AU_KM);
  const ca = A.findClosest(t.samples);
  const o = E.parseOef(KE1.replace(/KEP .*/, `KEP ${ESA.ke0.kep.join(' ')}`).replace(/MJD .*/, `MJD ${ESA.ke0.mjd} TDT`).replace(/( COV .*\n){7}/, ESA.ke0.cov.reduce((s, v, k) => s + (k % 3 === 0 ? ' COV ' : ' ') + v + (k % 3 === 2 ? '\n' : ''), '')));
  const r = monteCarlo({ cov: o.covariance, elements: o.covariance.elements, ca, n: 2000, seed: 't' });
  const width = (r.hi3 - r.lo3) / (6 * ESA.clolin.dist_uncert_au * A.AU_KM);
  assert.ok(width > 0.7 && width < 1.3, `ratio ${width}`);
});
test('nearest elements: ESA mid-arc set is chosen for a past pass', () => {
  const k0 = E.parseOef(KE1.replace(/MJD .*/, 'MJD 60390.190269251 TDT'));
  const k1 = E.parseOef(KE1);
  const det = { orbit: { elements: k1.elements, epoch: k1.elements.epoch }, covariances: [k1.covariance, k0.covariance] };
  assert.equal(nearestElements(det, caJd).epoch, 60390.190269251 + 2400000.5);
});
