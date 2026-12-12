// Accuracy and uncertainty checks against real JPL responses (test/fixtures, fetched 2026-12-12).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { parseCovariance } = require('../main/api.js')._test;
const { compareMoon, compareEarth, compareObject } = await import('../src/accuracy.js');
const { monteCarlo, cholesky } = await import('../src/uncertainty.js');
const { findClosest, AU_KM } = await import('../src/astro.js');
const { nearestElements } = await import('../src/data.js');
const fx = (n) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url)));
const MK = fx('2024MK.json');
const samples = MK.horizons.map((r) => ({ jd: r[0], p: r.slice(1, 4), v: r.slice(4, 7) }));
const details = { orbit: { elements: MK.sbdb.elements, epoch: MK.sbdb.epoch }, covariance: parseCovariance(MK.sbdb.covariance) };

test('Moon formula within 10 arcmin and 1,000 km of Horizons', () => {
  const r = compareMoon(fx('horizons-moon-2026-01.json').rows);
  assert.ok(r.arcmin.max < 10, `max ${r.arcmin.max}`);
  assert.ok(r.km.max < 1000, `max ${r.km.max}`);
});
test('Earth: barycentre formula within 60 arcsec; Earth-centre correction applied', () => {
  const f = fx('horizons-earth-2026.json'); const r = compareEarth(f.earth399, f.emb3);
  assert.ok(r.sunArcsec.max < 60);
  // The corrected Earth centre should be about as good as the barycentre formula itself.
  assert.ok(Math.abs(r.earth.max - r.emb.max) < 200);
});
test('covariance parses to the published sigmas (2024 MK)', () => {
  const c = details.covariance; const sig = (i) => Math.sqrt(c.matrix[i][i]);
  assert.deepEqual(c.labels, ['e', 'q', 'tp', 'node', 'peri', 'i']);
  assert.ok(Math.abs(sig(0) / 3.20460936198659e-09 - 1) < 1e-6);
  assert.ok(Math.abs(sig(2) / 4.67419612163765e-06 - 1) < 1e-6);
  assert.equal(c.elements.om, 277.9006650829971);
});
test('Cholesky reproduces the matrix', () => {
  const M = details.covariance.matrix, L = cholesky(M);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
    let s = 0; for (let k = 0; k < 6; k++) s += L[i][k] * L[j][k];
    assert.ok(Math.abs(s - M[i][j]) <= 1e-9 * Math.sqrt(M[i][i] * M[j][j]) + 1e-30);
  }
});
test('closest-approach search matches CAD to < 1 s and < 10 m (from hourly Horizons data)', () => {
  const r = compareObject({ des: '2024 MK', cad: MK.cad, samples, details });
  assert.ok(Math.abs(r.dtS) < 1, `dt ${r.dtS}`);
  assert.ok(Math.abs(r.ddKm) < 0.01, `dd ${r.ddKm}`);
});
test('Monte Carlo 3-sigma range agrees with CAD within 30 %', () => {
  const ca = findClosest(samples);
  const mc = monteCarlo({ cov: details.covariance, elements: details.orbit.elements, ca, n: 2000, seed: 't' });
  const ratio = (mc.hi3 - mc.lo3) / ((MK.cad.dist_max - MK.cad.dist_min) * AU_KM);
  assert.ok(ratio > 0.7 && ratio < 1.3, `ratio ${ratio}`);
  assert.equal(mc.hits, 0);
  const again = monteCarlo({ cov: details.covariance, elements: details.orbit.elements, ca, n: 2000, seed: 't' });
  assert.equal(again.sd, mc.sd, 'seeded runs are reproducible');
});
test('Kepler fallback picks the element set dated nearer the pass', () => {
  const el = nearestElements(details, MK.cad.jd);
  assert.equal(el.om, 277.9006650829971); // the 2023 solution-epoch set, not the 2026 standard epoch
  const r = compareObject({ des: '2024 MK', cad: MK.cad, samples, details });
  assert.ok(r.kepNearKm < r.kepStdKm / 10);
});
