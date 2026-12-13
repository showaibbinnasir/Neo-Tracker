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
