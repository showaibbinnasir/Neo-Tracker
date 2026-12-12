import test from 'node:test';
import assert from 'node:assert/strict';
const { gammaQ, chiSquare, ksTest, propZ, analyze, moonElongation } = await import('../src/pattern.js').catch(async (e) => { throw e; });

test('gammaQ matches known chi-square tail values', () => {
  assert.ok(Math.abs(gammaQ(2.5, 11.07 / 2) - 0.05) < 0.001); // chi2 dof 5, 95%
  assert.ok(Math.abs(gammaQ(0.5, 3.841 / 2) - 0.05) < 0.001); // dof 1
});
test('chiSquare of identical counts is p=1', () => { assert.equal(chiSquare([5, 5, 5], [5, 5, 5]).p, 1); });
test('KS: uniform sample fits uniform CDF', () => {
  const v = Array.from({ length: 200 }, (_, i) => (i + 0.5) / 200);
  assert.ok(ksTest(v, (x) => x).p > 0.9);
  assert.ok(ksTest(v.map((x) => x * x), (x) => x).p < 0.01);
});
test('propZ detects 60% vs 29%', () => { const r = propZ(60, 100, 290, 1000); assert.ok(r.z > 5 && r.p < 1e-6); });
test('moon elongation: full Moon 2026-12-24 ~180°, new Moon 2026-12-09 ~0°', () => {
  assert.ok(moonElongation(2461398.96) > 170);
  assert.ok(moonElongation(2461384.5) < 15);
});
test('analyze runs on the bundled snapshot', async () => {
  const S = (await import('../src/pattern-snapshot.js')).default;
  const end = 2461384.5;
  const R = analyze({ passes: S.passes, orbits: S.orbits, pop: S.population, maxLD: 1, startJd: end - 365, endJd: end });
  assert.equal(R.n, 176);
  assert.ok(R.moon.p < 0.05, 'moon phase bias found');
  assert.ok(R.dist.inner > 0.35);
  assert.ok(R.orbit.tilt.share > 0.5 && R.orbit.tilt.p < 1e-6);
  assert.ok(R.orbit.cls[2].share < 0.05);
  assert.equal(R.lead.n, 54);
});
