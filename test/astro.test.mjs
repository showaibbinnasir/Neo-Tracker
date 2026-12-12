import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as A from '../src/astro.js';

const require = createRequire(import.meta.url);
const api = require('../main/api.js');

test('Earth is ~1 au from the Sun and moves ~29.8 km/s', () => {
  for (const jd of [2451545, 2460000, 2461383]) {
    const s = A.earthHelio(jd);
    const r = A.vlen(s.p) / A.AU_KM;
    assert.ok(r > 0.983 && r < 1.017, `r=${r}`);
    const v = A.vlen(s.v);
    assert.ok(v > 29.2 && v < 30.4, `v=${v}`);
  }
});

test('Earth near perihelion in early January', () => {
  const jan = A.vlen(A.earthHelio(A.dateToJd(new Date('2026-01-03T00:00:00Z'))).p);
  const jul = A.vlen(A.earthHelio(A.dateToJd(new Date('2026-07-04T00:00:00Z'))).p);
  assert.ok(jan < jul);
});

test('Sun direction at March equinox points to ~+X (lon 0)', () => {
  const d = A.sunDirection(A.dateToJd(new Date('2026-03-20T14:46:00Z')));
  const lon = Math.atan2(d[1], d[0]) / A.DEG;
  assert.ok(Math.abs(lon) < 1.0, `lon=${lon}`);
});

test('Moon distance is in 356k-407k km range', () => {
  for (let jd = 2461000; jd < 2461060; jd += 1.7) {
    const r = A.vlen(A.moonGeo(jd));
    assert.ok(r > 355000 && r < 408000, `r=${r}`);
  }
});

test('Full moon 2026-01-03: Moon opposite the Sun', () => {
  const jd = A.dateToJd(new Date('2026-01-03T10:03:00Z'));
  const m = A.vnorm(A.moonGeo(jd)); const s = A.sunDirection(jd);
  assert.ok(A.vdot(m, s) < -0.98, `dot=${A.vdot(m, s)}`);
});

test('Kepler state round trip: circular orbit speed', () => {
  const s = A.stateFromElements({ e: 0, a: 1, i: 0, om: 0, w: 0, ma: 0, epoch: 2451545 }, 2451545);
  assert.ok(Math.abs(A.vlen(s.v) - 29.78) < 0.05);
});

test('Hyperbolic orbit solver converges', () => {
  const s = A.stateFromElements({ e: 1.2, q: 1, i: 10, om: 20, w: 30, tp: 2451545 }, 2451600);
  assert.ok(isFinite(s.p[0]) && A.vlen(s.p) > A.AU_KM);
});

test('Hermite interpolation reproduces a straight line exactly', () => {
  const v = [10, -5, 2];
  const samples = [0, 1, 2, 3].map((k) => ({ jd: 2460000 + k / 24, p: A.vscale(v, k * 3600), v }));
  const q = A.sampleAt(samples, 2460000 + 1.5 / 24);
  assert.ok(Math.abs(q.p[0] - 10 * 5400) < 1e-6);
});

test('findClosest locates minimum of a flyby', () => {
  const v = [10, 0, 0], b = [0, 20000, 0];
  const samples = [];
  for (let k = -24; k <= 24; k++) samples.push({ jd: 2460000 + k / 24, p: A.vadd(b, A.vscale(v, k * 3600 + 1234)), v });
  const ca = A.findClosest(samples);
  assert.ok(Math.abs(ca.dist - 20000) < 1, `dist=${ca.dist}`);
  assert.ok(Math.abs((ca.jd - 2460000) * 86400 + 1234) < 1, `t=${(ca.jd - 2460000) * 86400}`);
});

test('GMST at J2000 = 280.46°', () => {
  assert.ok(Math.abs(A.gmst(2451545) / A.DEG - 280.46061837) < 1e-6);
});

test('RA/Dec of +X is 0h, 0°', () => {
  const r = A.eclToRaDec([1, 0, 0]);
  assert.ok(Math.abs(r.ra) < 1e-9 && Math.abs(r.dec) < 1e-9);
});

test('Horizons CSV vector parser', () => {
  const txt = `header\n$$SOE\n2461383.500000000, A.D. 2026-Dec-08 00:00:00.0000,  1.0E+05,  2.0E+05, -3.0E+03,  1.1E+01, -2.0E+00,  3.0E-01,\n2461383.513888889, A.D. 2026-Dec-08 00:20:00.0000,  1.1E+05,  2.0E+05, -3.0E+03,  1.1E+01, -2.0E+00,  3.0E-01,\n2461383.527777778, A.D. 2026-Dec-08 00:40:00.0000,  1.2E+05,  2.0E+05, -3.0E+03,  1.1E+01, -2.0E+00,  3.0E-01,\n2461383.541666667, A.D. 2026-Dec-08 01:00:00.0000,  1.3E+05,  2.0E+05, -3.0E+03,  1.1E+01, -2.0E+00,  3.0E-01,\n$$EOE\nfooter`;
  const s = api._test.parseVectors(txt);
  assert.equal(s.length, 4);
  assert.deepEqual(s[0].p, [1e5, 2e5, -3e3]);
  assert.deepEqual(s[0].v, [11, -2, 0.3]);
});

test('Horizons COMMAND formatting', () => {
  assert.equal(api._test.horizonsCommand('433'), "'433;'");
  assert.equal(api._test.horizonsCommand('2024 YR4'), "'DES=2024 YR4;'");
  assert.equal(api._test.horizonsCommand('P/2019 LD2', 'cu'), "'DES=P/2019 LD2;CAP;'");
  assert.equal(api._test.jdToCal(2451545.0), '2000-01-01 12:00:00');
});

test('Kepler fallback is anchored to the CAD distance and time', async () => {
  const { keplerTrajectory } = await import('../src/data.js');
  const jd = 2461400.5;
  const e = A.earthHelio(jd);
  // Build an orbit that passes near Earth: take Earth's state, nudge position & velocity.
  const el = { e: 0.3, a: 1.2, i: 5, om: 80, w: 120, ma: 10, epoch: jd };
  const ap = { jd, distKm: 250000 };
  const s = keplerTrajectory(ap, el, jd - 3, jd + 3);
  const ca = A.findClosest(s);
  assert.ok(Math.abs(ca.dist - 250000) < 2000, `dist=${ca.dist}`);
  assert.ok(e && s.length > 100);
});

test('Flyby trajectory has the requested perigee', async () => {
  const { flybyTrajectory } = await import('../src/data.js');
  const s = flybyTrajectory(2461400.5, 20000, 8, [1, 0, 0], [0, 1, 0]);
  const ca = A.findClosest(s);
  assert.ok(Math.abs(ca.dist - 20000) < 5, `dist=${ca.dist}`);
  assert.ok(Math.abs(ca.jd - 2461400.5) < 1e-3);
});

test('Update version comparison', () => {
  const { cmpVersions: cmp } = require('../main/version.js');
  assert.ok(cmp('1.10.0', '1.9.9') > 0);
  assert.equal(cmp('v1.1.0', '1.1.0'), 0);
  assert.ok(cmp('1.1.0', '1.1.1') < 0);
});

test('Assistant: markdown, step labels and tool schema', async () => {
  const { _test, TOOLS } = await import('../src/assistant.js');
  const html = _test.md('**Bold** text\n- one\n- two\n\n1. first');
  assert.ok(html.includes('<b>Bold</b>') && html.includes('<ul><li>one</li><li>two</li></ul>') && html.includes('<ol><li>first</li></ol>'));
  assert.ok(!_test.md('<script>x</script>').includes('<script>'));
  assert.match(_test.stepLabel('set_camera', { mode: 'cockpit' }), /cockpit/);
  const names = TOOLS.map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
  for (const t of TOOLS) { assert.equal(t.input_schema.type, 'object'); assert.ok(t.description.length > 20); }
});
