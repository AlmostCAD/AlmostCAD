// A duct turning down at its end (round 7): the plan's turn box or round turn drawn with dashed lines is a drop, not a
// riser up - TAKEOFF showed one as "Riser (up)" and built it up to the roof. Read from the symbol (an X drawn as short
// strokes with gaps is dashed too), kept a drop through the takeoff's devices, and an older takeoff's "Duct down"
// riser opens as a drop.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { endSymbol } from '../src/jdtakeoff/engine/endsymbols.js';
import { connectTerminals } from '../src/jdtakeoff/engine/exports.js';
import { normalizeJob, readingOrder } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));

// a 12" round duct ending at (100, 100), running east (1/8" scale: 9 points a foot, so 9 points wide); its end drawn as
// its section - a circle in the duct's pen - with an X in the symbol pen, solid or in strokes with a gap at the middle
// (half: the end drawn as the duct's walls running on to the round's middle and half a round past it, the X across the
// whole round - the way a 12" supply turning down into a shaft was drawn)
function roundEnd({ strokes, half = false }) {
  const segs = [], paths = [];
  const line = (x1, y1, x2, y2, w) => { paths.push({ w, dash: false }); segs.push({ x1, y1, x2, y2, p: paths.length - 1 }); };
  const c = half ? [102.2, 100] : [104.5, 100], r = 4.5;
  for (let i = 0; i < 24; i++) {
    const a0 = (i * 15) * Math.PI / 180, a1 = ((i + 1) * 15) * Math.PI / 180;
    if (half && Math.cos((a0 + a1) / 2) < 0) continue;
    line(c[0] + r * Math.cos(a0), c[1] + r * Math.sin(a0), c[0] + r * Math.cos(a1), c[1] + r * Math.sin(a1), 1.2);
  }
  if (half) { line(80, 95.5, c[0], 95.5, 1.2); line(80, 104.5, c[0], 104.5, 1.2); }
  const k = r * Math.SQRT1_2;
  for (const [sx, sy] of [[1, 1], [1, -1]]) {
    const a = [c[0] - sx * k, c[1] - sy * k], b = [c[0] + sx * k, c[1] + sy * k];
    if (!strokes) { line(a[0], a[1], b[0], b[1], 0.84); continue; }
    // two strokes, a gap of about 1.7 points at the middle
    const m = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    line(...a, ...m(0.4), 0.84);
    line(...m(0.6), ...b, 0.84);
  }
  const index = { query: () => segs.map((_, i) => i) };
  return { end: { p: [100, 100], out: [1, 0], d: 9 }, ctx: { segs, index, paths } };
}

test('a round turn with a solid X is a duct turning up; its X drawn in strokes with a gap is a duct turning down', () => {
  const up = roundEnd({ strokes: false });
  const a = endSymbol(up.end, up.ctx);
  assert.equal(a?.kind, 'turn');
  assert.equal(a.up, true);
  const down = roundEnd({ strokes: true });
  const b = endSymbol(down.end, down.ctx);
  assert.equal(b?.kind, 'turn');
  assert.equal(b.up, false, 'the X in strokes with gaps between them: dashed, the duct turns down');
  const halfDown = roundEnd({ strokes: true, half: true });
  const c = endSymbol(halfDown.end, halfDown.ctx);
  assert.equal(c?.kind, 'turn');
  assert.equal(c.up, false, 'half a round drawn, the X across the whole round in strokes: down');
  const halfUp = roundEnd({ strokes: false, half: true });
  assert.equal(endSymbol(halfUp.end, halfUp.ctx)?.up, true, 'and with a solid X: up');
});

test('a duct turning down stays a drop on its own end: a device\'s drop at its other end still reaches the device', () => {
  const runs = [
    // a supply run from a diffuser (its drop at the start) to where the duct turns down
    { id: 'SA-1', sys: 'SA', pts: [[0, 0], [20, 0]], sizes: [[12, 8]], start: { k: 'drop', grille: 'D-1' }, end: { k: 'drop', note: 'Duct down' }, confidence: 'confirmed' },
    // a supply main turning down at its start, capped at its end
    { id: 'SA-2', sys: 'SA', pts: [[0, 10], [30, 10]], sizes: [[16, 10]], start: { k: 'drop', note: 'Duct down' }, end: { k: 'cap' }, confidence: 'confirmed' },
  ];
  const terminals = [{ tag: 'D-1', type: 'A', sys: 'SA', xy: [0, 0] }];
  const out = connectTerminals(runs, terminals, { A: { service: 'SA', type: 'CEILING DIFFUSER' } });
  const sa1 = out.runs.find((r) => r.id === 'SA-1');
  assert.deepEqual(sa1.pts, [[20, 0], [0, 0]], 'turned so the diffuser is at its end');
  assert.deepEqual(sa1.start, { k: 'drop', note: 'Duct down' });
  assert.deepEqual(terminals[0].feed, { run: 'SA-1', tap: [0, 0], path: [] }, 'the diffuser fed on its end');
  const sa2 = out.runs.find((r) => r.id === 'SA-2');
  assert.deepEqual(sa2.pts, [[0, 10], [30, 10]], 'a run turning down at its start keeps its way');
});

test('an older takeoff\'s "Duct down" riser opens as a drop; a drop with no grille is a main\'s turn, read first', () => {
  const j = normalizeJob({
    job: 'old', z: { ceil: 9, joist: 12 },
    runs: [
      { id: 'RA-1', sys: 'RA', pts: [[0, 0], [0, 30]], sizes: ['14x14'], start: { k: 'riser', note: 'Duct down' }, end: { k: 'cap' } },
      { id: 'RA-2', sys: 'RA', pts: [[10, 0], [10, 30]], sizes: ['12x12'], start: { k: 'open' }, end: { k: 'cap' } },
      { id: 'SA-1', sys: 'SA', pts: [[5, 0], [5, 30]], sizes: [[12]], start: { k: 'riser', note: 'Duct up' }, end: { k: 'riser', note: 'Keynote 2: duct down to the floor below' } },
    ],
    terminals: [],
  }, { standards: STD });
  const run = (id) => j.runs.find((r) => r.id === id);
  assert.deepEqual(run('RA-1').start, { k: 'drop', note: 'Duct down' });
  assert.equal(run('SA-1').start.k, 'riser', 'a duct up stays a riser');
  assert.equal(run('SA-1').end.k, 'riser', 'a riser that says more than "Duct down" is left as it is');
  const order = readingOrder(j).filter((o) => o.kind === 'run').map((o) => o.id);
  assert.ok(order.indexOf('RA-1') < order.indexOf('RA-2'), `the main turning down first: ${order}`);
  // built down from the duct, not up to the roof
  const m = buildModel(j, { standards: STD });
  // (round 7: the turn down is an elbow of its own - with no more room than to the ceiling, the drop is that elbow)
  const drop = m.pieces.find((p) => p.run === 'RA-1' && (p.drop || p.dropTurn));
  assert.ok(drop, 'a drop piece');
  const zs = drop.kind === 'elbow' ? [(drop.start || drop.at)[2], (drop.end || drop.at)[2]] : [drop.a[2], drop.b[2]];
  const top = Math.max(...m.pieces.filter((p) => p.run === 'RA-1' && !p.drop && p.a).map((p) => p.a[2]));
  assert.ok(Math.max(...zs) <= top + 7 + 0.01, 'from the duct down, not up to the structure');
  assert.ok(Math.min(...zs) < top - 7, 'below it');
  assert.ok(!m.pieces.some((p) => p.run === 'RA-1' && p.riser), 'no riser up');
});
