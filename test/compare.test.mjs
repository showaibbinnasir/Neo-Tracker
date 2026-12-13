import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/compare.js';

test('CAD time sigma strings', () => {
  assert.equal(C.cadSigmaMinutes('00:12'), 12);
  assert.equal(C.cadSigmaMinutes('1_02:30'), 1590);
  assert.equal(C.cadSigmaMinutes('< 00:01'), 0.5);
  assert.equal(C.cadSigmaMinutes(null), null);
});

test('designations match across agencies', () => {
  assert.equal(C.compactId('2024 MK'), '2024MK');
  assert.equal(C.compactId('99942 Apophis'), '99942');
  assert.equal(C.compactId('(99942) Apophis'), '99942');
});

test('passes are matched by object and time', () => {
  const n = [{ des: '2024 MK', jd: 100 }, { des: '2025 AB', jd: 200 }, { des: 'P/2019 LD2', jd: 300 }];
  const e = [{ des: '2024 MK', esaId: '2024MK', jd: 100.001 }, { des: '2025 AB', esaId: '2025AB', jd: 210 }, { des: '2026 XA1', esaId: '2026XA1', jd: 400 }];
  const m = C.matchPasses(n, e);
  assert.equal(m.matched.length, 1);
  assert.equal(m.onlyNasa.length, 2);
  assert.equal(m.onlyEsa.length, 2);
});

test('stats', () => {
  const s = C.stats([1, -2, 3, NaN]);
  assert.equal(s.n, 3); assert.equal(s.median, 1); assert.equal(s.maxAbs, 3);
});

test('risk lists', () => {
  const r = C.compareRisk([{ des: '2000 SG344', ip: 1e-3, ps: -2.8, ts: 0 }, { des: '2010 RF12', ip: 0.1, ps: -2.9, ts: 0 }],
    [{ id: '2000SG344', ipCum: 2e-3, psCum: -2.6, ts: 0 }, { id: '2023DW', ipCum: 1e-6, psCum: -6 }]);
  assert.equal(r.nBoth, 1); assert.equal(r.onlyN.length, 1); assert.equal(r.onlyE.length, 1);
  assert.ok(Math.abs(r.pairs[0].logRatio - Math.log10(2)) < 1e-12);
  assert.equal(r.pairs[0].tsAgree, true);
});

test('2024 MK: NASA and ESA agree within their uncertainties', () => {
  const R = C.loadReference();
  R.summary = C.summarize(R);
  const p = R.passes[0];
  assert.ok(Math.abs(p.ddKm) < 2, `distance differs by ${p.ddKm} km`);
  assert.ok(Math.abs(p.dtS) < 2, `time differs by ${p.dtS} s after UTC->TDB`);
  assert.ok(Math.abs(p.z) <= 3);
  assert.equal(p.dv, null); // ESA speed not in the fixture: no fake difference
  assert.ok(Math.abs(R.orbits[0].els.a.rel) < 1e-6);
  assert.ok(R.paths[0].sep.maxAbs < 60);
  assert.equal(R.summary.within3, 1);
  const md = C.reportMarkdown({ ...R, ranAt: '2026-12-13T00:00:00Z' });
  assert.match(md, /# NASA vs ESA/);
  assert.match(md, /2024 MK/);
});

import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { buildEsaTrajectory } from '../src/data.js';
import { ESA_REF } from '../src/accuracy-reference.js';
const require = createRequire(import.meta.url);

test('orbits are compared at a common epoch', () => {
  const api = require('../main/api.js');
  const hz = api._test.parseElements(readFileSync(new URL('./fixtures/horizons-elements-2024MK.txt', import.meta.url), 'utf8'));
  const k0 = ESA_REF.ke0, k1 = ESA_REF.ke1, jd0 = k0.mjd + 2400000.5, jd1 = k1.mjd + 2400000.5;
  const esaOrbit = (k, jd) => ({ des: '2024 MK', orbitClass: { code: 'APO' }, pha: true, orbit: { epoch: jd, elements: { a: k.kep[0], e: k.kep[1], i: k.kep[2], om: k.kep[3], w: k.kep[4], ma: k.kep[5] }, elementList: [] } });
  const nasa = { des: '2024 MK', orbitClass: { code: 'APO' }, pha: true, orbit: { epoch: jd1, elements: {}, elementList: [] } };
  const passJd = 2460491.07;
  // Without a common epoch the object is left out, not compared as published.
  assert.equal(C.compareOrbit(nasa, esaOrbit(k0, jd0), null, passJd).method, 'none');
  // With JPL's orbit integrated to ESA's pre-encounter epoch, the two agree to the digits in the fixture...
  const o = C.compareOrbit(nasa, esaOrbit(k0, jd0), hz, passJd);
  assert.equal(o.method, 'horizons');
  assert.equal(o.crosses, true);
  assert.ok(Math.abs(o.els.a.rel) < 1e-5 && Math.abs(o.els.i.diff) < 1e-3, JSON.stringify(o.els.a));
  // ...whereas the flyby itself changed a by over 1%: why mismatched epochs gave large differences.
  assert.ok(Math.abs(k1.kep[0] - k0.kep[0]) / k0.kep[0] > 0.01);
});

test('ESA path rebuild handles very close passes (>180° swept)', () => {
  const mu = 398600.4418, D = 180 / Math.PI, OB = 23.4392911 / D, rp = 11740, vinf = 5, ca = 2461000.5;
  const a = mu / (vinf * vinf), e = 1 + rp / a, n = Math.sqrt(mu / a ** 3);
  const pos = (jd) => { const M = n * (jd - ca) * 86400; let H = Math.asinh(M / e); for (let k = 0; k < 80; k++) H -= (e * Math.sinh(H) - H - M) / (e * Math.cosh(H) - 1); return [a * (e - Math.cosh(H)) * 0.8, a * Math.sqrt(e * e - 1) * Math.sinh(H), a * (e - Math.cosh(H)) * 0.6]; };
  const rows = [], truth = [];
  for (let k = -48; k <= 48; k++) {
    const jd = ca + k / 48, r = pos(jd); truth.push(r);
    const ye = r[1] * Math.cos(OB) - r[2] * Math.sin(OB), ze = r[1] * Math.sin(OB) + r[2] * Math.cos(OB);
    rows.push({ jd, ra: (Math.atan2(ye, r[0]) * D + 360) % 360, dec: Math.asin(ze / Math.hypot(r[0], ye, ze)) * D });
  }
  const t = buildEsaTrajectory(rows, ca, rp, Math.sqrt(vinf * vinf + 2 * mu / rp));
  const err = Math.max(...t.samples.map((s, k) => Math.hypot(...s.p.map((x, j) => x - truth[k][j]))));
  assert.ok(err < 1, `path error ${err} km`);
});
