import test from 'node:test';
import assert from 'node:assert/strict';
import { metrics, contrast, orbitPath, sizeReference, positionNow } from '../src/objects.js';

const apophis = { des: '99942', name: '99942 Apophis', details: {
  kind: 'an', pha: true, neo: true, orbitClass: { code: 'ATE', name: 'Aten' },
  orbit: { epoch: 2461000.5, moid: 0.000256, nObs: 9000, firstObs: '2004-03-15', lastObs: '2026-06-01', conditionCode: '0',
    elements: { a: 0.9224, e: 0.1911, i: 3.34, om: 203.9, w: 126.6, ma: 100 } },
  phys: { H: { value: '19.09' }, diameter: { value: '0.34' }, albedo: { value: '0.35' }, rot_per: { value: '30.56' } } },
  approaches: [{ jd: 2462240.4, distKm: 38012, distLD: 38012 / 384400, vRel: 7.42, vInf: 5.84 }, { jd: 2454000, distKm: 4.0e6, distLD: 10.4, vRel: 5, vInf: 4 }] };
const small = { des: '2024 MK', name: '2024 MK', details: { orbit: { epoch: 2460400.5, moid: 0.0017, elements: { a: 2.2, e: 0.54, i: 8.4, om: 277.9, w: 13.2, ma: 327 } }, phys: { H: { value: '22.3' } } },
  approaches: [{ jd: 2460491.07, distKm: 295420, distLD: 0.768, vRel: 9.37, vInf: 9.2 }] };

test('metrics: orbit, size and approaches', () => {
  const m = metrics(apophis, 2461390);
  assert.ok(Math.abs(m.q - 0.9224 * (1 - 0.1911)) < 1e-9);
  assert.ok(Math.abs(m.Q - 0.9224 * 1.1911) < 1e-9);
  assert.ok(Math.abs(m.periodYears - Math.pow(0.9224, 1.5)) < 1e-9);
  assert.equal(m.diameterKm, 0.34);
  assert.equal(m.diameterNote, 'measured');
  assert.equal(m.next.jd, 2462240.4); // 13 April 2029
  assert.equal(m.closest.distKm, 38012);
  assert.equal(m.nWithin1LD, 1);
  assert.ok(m.moidKm > 38000 && m.moidKm < 38400);
  // 0.34 km, 2000 kg/m3, sqrt(5.84^2 + 11.19^2) km/s -> roughly 1,000 Mt
  assert.ok(m.energyMt > 500 && m.energyMt < 2000, String(m.energyMt));
  const s = metrics(small, 2461390);
  assert.equal(s.diameterNote, 'estimated from H');
  assert.ok(s.dMin < s.diameterKm && s.diameterKm < s.dMax);
  assert.equal(s.next, null);
});

test('contrast wording', () => {
  assert.equal(contrast(0.34, 0.034, 'ratio'), 'A 10× larger');
  assert.equal(contrast(2, 3, 'ratio'), 'B 1.5× larger');
  assert.equal(contrast(38012, 295420, 'closer'), 'A 7.8× closer');
  assert.equal(contrast(1, 1.5, 'diff', ' au', 2), 'B +0.50 au');
  assert.equal(contrast(null, 2, 'ratio'), '');
});

test('orbit drawing and position', () => {
  const earthLike = { a: 1, e: 0, i: 0, om: 0, w: 0, ma: 0, epoch: 2451545 };
  const pts = orbitPath(earthLike);
  assert.ok(pts.every(([x, y]) => Math.abs(Math.hypot(x, y) - 1) < 1e-9));
  const m = metrics(apophis);
  const p = orbitPath(m);
  const r = p.map(([x, y]) => Math.hypot(x, y));
  assert.ok(Math.min(...r) > m.q * 0.99 && Math.max(...r) < m.Q * 1.01);
  const now = positionNow(m, 2461390);
  assert.ok(now && Math.hypot(...now) > m.q * 0.99 && Math.hypot(...now) < m.Q * 1.01);
  assert.deepEqual(orbitPath({ a: null }), []);
});

test('size reference', () => {
  assert.equal(sizeReference(0.34).name, 'the Eiffel Tower');
  assert.equal(sizeReference(0.012).name, 'a double-decker bus');
  assert.equal(sizeReference(0), null);
});
