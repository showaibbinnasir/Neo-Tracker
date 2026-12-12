import test from 'node:test';
import assert from 'node:assert/strict';
const { raDecToEcl, bvToRgb, decodeStars } = await import('../src/sky.js');

test('north ecliptic pole (RA 270°, Dec 66.56°) maps to +Z', () => {
  const v = raDecToEcl(270, 66.5607);
  assert.ok(Math.abs(v[2] - 1) < 1e-6);
});
test('vernal equinox stays on +X', () => { assert.deepEqual(raDecToEcl(0, 0).map((x) => +x.toFixed(9)), [1, 0, 0]); });
test('catalogue decodes: 41k stars, brightest first is Sirius', () => {
  const s = decodeStars();
  assert.ok(s.length > 40000);
  assert.ok(Math.abs(s[0].ra - 101.287) < 0.01 && Math.abs(s[0].dec + 16.716) < 0.01 && s[0].mag < -1.4);
  assert.ok(s.every((x, i) => i === 0 || x.mag >= s[i - 1].mag - 1e-9));
});
test('B-V colours: blue-white hot stars, orange cool stars', () => {
  const hot = bvToRgb(-0.2), cool = bvToRgb(1.6);
  assert.ok(hot[2] > hot[0]); assert.ok(cool[0] > cool[2]);
});
