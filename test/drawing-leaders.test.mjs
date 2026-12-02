// A duct label's leader as a person sets it (ductlabels.js, 0.79.0, update D3): off though the label sits away, on though
// it sits close, its end free where it was put, a bend in it; on the paper, in the picture and in the DXF as one line or
// two. Made-up takeoffs (feet in, inches out).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { shopPieces, shopParts, numberSheets } from '../src/drawings/shoppieces.js';
import { placeLabels } from '../src/drawings/ductlabels.js';
import { plabelLayout, leaderSegs } from '../src/drawings/render.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const jobOf = (o) => normalizeJob({ job: 'Made-up', source: 'test', joint_len_in: 60, z: { ceil: 9, joist: 14 }, levels: { L1: 0, Roof: 14 }, air_types: [], rooms: [], vavs: [], terminals: [], collars: [], ...o }, { standards: STD });
const MAIN = { id: 'M', sys: 'SA', pts: [[0, 0], [20, 0], [40, 0]], sizes: [[24, 14], [18, 10]], zs: [10.5, 128 / 12], start: { k: 'cap' }, end: { k: 'cap' } };
const shop = (() => { const job = jobOf({ runs: [MAIN] }); const m = buildModel(job, { standards: STD }); return { pieces: shopPieces(m, job, { standards: STD }), parts: shopParts(m, job) }; })();
const numbers = numberSheets(shop.pieces, [{ id: 's1', boxes: [null] }], {}).s1 || {};
const place = (overrides) => placeLabels({ pieces: shop.pieces, parts: shop.parts, numbers, box: [-200, -200, 800, 300], sc: 1 / 48, overrides });
const st = shop.pieces.find((p) => p.kind === 'straight');
const id = `n:${st.id}`;
const near = (p, q, t = 1e-6) => Math.abs(p[0] - q[0]) <= t && Math.abs(p[1] - q[1]) <= t;

test('a leader off though the label sits away; on though it sits close', () => {
  const away = place({ [id]: { at: [0, 60] } }).labels.find((L) => L.id === id);
  assert.ok(away.leader, 'moved away: a leader, as always');
  const off = place({ [id]: { at: [0, 60], ldr: 'off' } }).labels.find((L) => L.id === id);
  assert.equal(off.leader, null, 'Leader off: none');
  const close = place({ [id]: { at: [0, 20] } }).labels.find((L) => L.id === id);
  assert.equal(close.leader, null, 'right beside what it names: none');
  const on = place({ [id]: { at: [0, 20], ldr: 'on' } }).labels.find((L) => L.id === id);
  assert.ok(on.leader, 'Leader on: one though it sits close');
  assert.ok(Math.abs(on.leader[3] - 12) < 1e-6, `to the duct's side facing it (${on.leader})`);
  // touching what it names (its box over the duct's side): none, even with Leader On
  const touch = place({ [id]: { at: [0, 12 + on.h / 4], ldr: 'on' } }).labels.find((L) => L.id === id);
  assert.equal(touch.leader, null, `touching its duct: none (${touch.leader})`);
});

test('a free end where it was put; a bend in the leader', () => {
  const free = place({ [id]: { at: [0, 60], end: [st.at[0] + 30, 5] } }).labels.find((L) => L.id === id);
  assert.ok(near([free.leader[2], free.leader[3]], [st.at[0] + 30, 5]), `its end where it was put (${free.leader})`);
  assert.equal(free.free, true);
  const bent = place({ [id]: { at: [0, 60], elbow: [st.at[0] - 30, 40] } }).labels.find((L) => L.id === id);
  assert.deepEqual(bent.elbow, [st.at[0] - 30, 40]);
  assert.ok(bent.leader[1] < bent.c[1], 'it leaves the label toward its bend (below it)');
  assert.ok(Math.abs(bent.leader[3] - 12) < 1e-6, 'and ends on the duct\'s side');
  const both = place({ [id]: { at: [0, 60], elbow: [st.at[0] - 30, 40], end: [st.at[0] - 40, 0] } }).labels.find((L) => L.id === id);
  assert.ok(near([both.leader[2], both.leader[3]], [st.at[0] - 40, 0]) && both.elbow && both.free);
});

test('on the paper: one line, or two through the bend', () => {
  const P = plabelLayout({ id, kind: 'num', x: 2, y: 2, w: 0.2, h: 0.2, th: 0.09, ang: 0, lines: ['3'], circle: { r: 0.1, w: 0.2, text: '3' }, leader: [2, 2.1, 3, 3], elbow: [2, 3] });
  assert.deepEqual(leaderSegs(P), [[2, 2.1, 2, 3], [2, 3, 3, 3]]);
  assert.deepEqual(P.dot && [P.dot.cx, P.dot.cy], [3, 3], 'the dot at its end');
  const one = plabelLayout({ id, kind: 'num', x: 2, y: 2, w: 0.2, h: 0.2, th: 0.09, ang: 0, lines: ['3'], circle: { r: 0.1, w: 0.2, text: '3' }, leader: [2, 2.1, 3, 3] });
  assert.deepEqual(leaderSegs(one), [[2, 2.1, 3, 3]]);
  assert.deepEqual(leaderSegs({ leader: null }), []);
});
