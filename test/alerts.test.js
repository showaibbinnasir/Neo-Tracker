const test = require('node:test');
const assert = require('node:assert/strict');
const { decide } = require('../main/alerts-logic.js');

const cfg = { thresholdLD: 1, remind24h: true, remind1h: true, notifyRevisions: true };
const NOW = 2461390.0;
const row = (des, dt, ld, extra = {}) => ({ des, name: des, jd: NOW + dt, distLD: ld, distKm: ld * 384400, vRel: 10, diameterM: 20, diameterEstimated: true, ...extra });

test('first run: one summary, no flood', () => {
  const { notes, state } = decide(null, [row('A', 3, 0.5), row('B', 5, 0.8), row('C', 2, 4)], NOW, cfg);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].kind, 'summary');
  assert.match(notes[0].title, /Watching 2 close approaches within 1 LD/);
  assert.deepEqual(Object.keys(state.seen).sort(), ['A', 'B']);
});

test('new object within threshold is announced once', () => {
  const s0 = decide(null, [row('A', 3, 0.5)], NOW, cfg).state;
  const r1 = decide(s0, [row('A', 3, 0.5), row('N', 4, 0.3)], NOW, cfg);
  assert.deepEqual(r1.notes.map((n) => [n.kind, n.des]), [['new', 'N']]);
  const r2 = decide(r1.state, [row('A', 3, 0.5), row('N', 4, 0.3)], NOW + 0.1, cfg);
  assert.equal(r2.notes.length, 0);
});

test('objects outside the threshold are ignored', () => {
  const s0 = decide(null, [], NOW, cfg).state;
  assert.equal(decide(s0, [row('F', 2, 3)], NOW, cfg).notes.length, 0);
});

test('distance and time revisions', () => {
  const s0 = decide(null, [row('A', 3, 0.5)], NOW, cfg).state;
  const small = decide(s0, [row('A', 3, 0.53)], NOW, cfg);
  assert.equal(small.notes.length, 0, '6 % change is not a revision');
  const big = decide(small.state, [row('A', 3, 0.3)], NOW, cfg);
  assert.equal(big.notes[0].kind, 'revised');
  assert.match(big.notes[0].body, /0\.53 → 0\.30 LD/);
  const t = decide(big.state, [row('A', 3.2, 0.3)], NOW, cfg);
  assert.match(t.notes[0].body, /time moved by 4\.8 h/);
  const off = decide(big.state, [row('A', 3, 0.1)], NOW, { ...cfg, notifyRevisions: false });
  assert.equal(off.notes.length, 0);
});

test('24 h and 1 h reminders fire once each', () => {
  let s = decide(null, [row('A', 3, 0.5)], NOW, cfg).state;
  let r = decide(s, [row('A', 3, 0.5)], NOW + 2.2, cfg);          // 0.8 d left
  assert.deepEqual(r.notes.map((n) => n.kind), ['remind24']);
  r = decide(r.state, [row('A', 3, 0.5)], NOW + 2.5, cfg);          // still 12 h left
  assert.equal(r.notes.length, 0);
  r = decide(r.state, [row('A', 3, 0.5)], NOW + 3 - 0.5 / 24, cfg); // 30 min left
  assert.deepEqual(r.notes.map((n) => n.kind), ['remind1']);
  r = decide(r.state, [row('A', 3, 0.5)], NOW + 3 - 0.2 / 24, cfg);
  assert.equal(r.notes.length, 0);
});

test('a new object already within a day does not get a duplicate 24 h reminder', () => {
  const s0 = decide(null, [], NOW, cfg).state;
  const r1 = decide(s0, [row('Z', 0.5, 0.2)], NOW, cfg);
  assert.deepEqual(r1.notes.map((n) => n.kind), ['new']);
  const r2 = decide(r1.state, [row('Z', 0.5, 0.2)], NOW + 0.1, cfg);
  assert.equal(r2.notes.length, 0);
});

test('old passes are forgotten after 7 days; a new pass of the same object is new', () => {
  const s0 = decide(null, [row('A', 1, 0.5)], NOW, cfg).state;
  const later = decide(s0, [row('A', 400, 0.5)], NOW + 10, cfg);
  assert.equal(later.notes[0].kind, 'new');
});
