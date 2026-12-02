// A riser standing alone (round 7): a drawing's "R/A DUCT UP TO RTU-1" standing in the ceiling, open below - TAKEOFF
// had only a riser at the end of a level duct (an elbow up), so it was taken off with a level duct and a turn that are
// not there. A duct line's end made "Riser alone (open below)": the line is only that riser, from the ceiling up.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob, jobToDesign, runLength } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { runChecks } from '../src/takeoff/checks.js';
import { setEnd, endKind } from '../src/takeoff/edit.js';
import { jductcamFromJob } from '../src/takeoff/jductcam.js';

const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
// (feet in, inches in the job) a 30x12 return line R drawn 2 ft north where the riser stands; a supply main M with a
// branch B tapped on it
const D = () => normalizeJob({
  job: 'Alone', z: { ceil: 9, joist: 13 },
  runs: [
    { id: 'R', sys: 'RA', pts: [[10, 10], [10, 12]], sizes: [[30, 12]], start: { k: 'open' }, end: { k: 'riser', tag: 'RTU-1', note: 'up' } },
    { id: 'M', sys: 'SA', pts: [[0, 0], [20, 0]], sizes: [[20, 12]], start: { k: 'cap' }, end: { k: 'cap' } },
    { id: 'B', sys: 'SA', pts: [[5, 0], [5, -6]], sizes: [[10, 8]], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } },
  ],
}, { standards: STD });
const solved = (j) => solveHeights(j, { standards: STD }).job;
const model = (j) => buildModel(solved(j), { standards: STD });
const run = (j, id) => j.runs.find((r) => r.id === id);

test('a duct line\'s end made a riser alone: only the riser, on the end\'s spot from the ceiling up; its foot open on purpose', () => {
  const j = D();
  assert.ok(setEnd(j, { run: 'R', which: 'end' }, 'alone').ok);
  const r = run(j, 'R');
  assert.equal(endKind(r.end), 'alone');
  assert.equal(endKind(r.start), 'ended', 'its foot: open on purpose');
  assert.equal(r.end.tag, 'RTU-1', 'still up to its unit');
  const m = model(j);
  const mine = m.pieces.filter((p) => p.run === 'R');
  assert.equal(mine.length, 1, `one piece: ${mine.map((p) => p.kind).join(', ')}`);
  const p = mine[0];
  assert.equal(p.kind, 'straight');
  assert.ok(p.riser && p.alone);
  const ceiling = j.heights?.ceiling ?? 108;
  assert.deepEqual(p.a.map(Math.round), [120, 144, ceiling + 3], 'its foot in the ceiling, on the end\'s spot');
  assert.equal(Math.round(p.b[0]), 120);
  assert.equal(Math.round(p.b[1]), 144);
  assert.ok(p.b[2] > p.a[2] + 12, 'up to the level above');
  assert.deepEqual([p.size.w, p.size.d], [30, 12]);
  // its width across the line (the line runs north: the 30 lies east-west)
  assert.ok(Math.abs(Math.abs(p.wdir[0]) - 1) < 1e-9, 'the 30 across the line');
  const ends = m.ends.filter((e) => e.run === 'R');
  assert.deepEqual(ends.map((e) => [e.which, e.kind]).sort(), [['end', 'riser'], ['start', 'open']]);
  // no problem for its open foot (on purpose); its riser to RTU-1 as any riser's
  const probs = runChecks(solved(j), m, { standards: STD });
  assert.ok(!probs.some((q) => q.sev !== 'info' && (q.items || []).includes('run:R') && /open/i.test(q.text)), probs.filter((q) => (q.items || []).includes('run:R')).map((q) => q.text).join(' | '));
  assert.ok(probs.some((q) => q.text === 'R is open below'), 'noted as open below');
  // the list's length: up from the ceiling
  assert.equal(Math.round(runLength(r, j)), Math.round(p.b[2] - p.a[2]));
});

test('a riser alone is saved and opened again as one; made a riser (up) again, its level duct and turn come back', () => {
  const j = D();
  setEnd(j, { run: 'R', which: 'end' }, 'alone');
  const again = normalizeJob(jobToDesign(j), { standards: STD });
  assert.equal(endKind(run(again, 'R').end), 'alone');
  assert.equal(endKind(run(again, 'R').start), 'ended');
  assert.ok(setEnd(again, { run: 'R', which: 'end' }, 'riser').ok);
  const kinds = model(again).pieces.filter((p) => p.run === 'R').map((p) => p.kind);
  assert.ok(kinds.includes('elbow'), `the turn up again: ${kinds.join(', ')}`);
});

test('a riser alone: its foot kept as it was said (a cap, at existing duct); refused on a line joined at its other end', () => {
  const j = D();
  setEnd(j, { run: 'R', which: 'start' }, 'cap');
  assert.ok(setEnd(j, { run: 'R', which: 'end' }, 'alone').ok);
  assert.equal(run(j, 'R').start.k, 'cap', 'a capped foot stays capped');
  const m = model(j);
  const cap = m.pieces.find((p) => p.run === 'R' && p.kind === 'cap');
  assert.ok(cap, 'the cap at its foot');
  assert.deepEqual(cap.axis, [0, 0, -1], 'facing down');
  setEnd(j, { run: 'R', which: 'start' }, 'existing');
  assert.equal(model(j).ends.find((e) => e.run === 'R' && e.which === 'start').kind, 'existing', 'its foot on existing duct');
  // B is tapped on M at its start: not a riser standing alone
  const res = setEnd(j, { run: 'B', which: 'end' }, 'alone');
  assert.equal(res.ok, false);
  assert.match(res.why, /stands by itself.*disconnect/i);
});

test('a riser alone goes to AlmostCAM as its straight duct up, nothing else', () => {
  const j = D();
  setEnd(j, { run: 'R', which: 'end' }, 'alone');
  const out = jductcamFromJob(solved(j), { standards: STD });
  const items = (out.items || out.job?.items || []).filter((x) => x.piece === 'R');
  assert.ok(items.length >= 1, JSON.stringify(out).slice(0, 300));
  assert.ok(items.every((x) => x.type === 'straight_rect' && x.width === 30 && x.depth === 12), JSON.stringify(items));
  const total = items.reduce((s, x) => s + x.length * (x.qty || 1), 0);
  const p = model(j).pieces.find((q) => q.run === 'R');
  assert.ok(Math.abs(total - (p.b[2] - p.a[2])) < 0.5, `${total} is the riser's ${p.b[2] - p.a[2]}`);
});

test('a riser seen from straight above shows its top as sheets draw a duct going up: an X for supply, one diagonal (up to the right) for return', async () => {
  const { pieceGeometry } = await import('../src/takeoff/render.js');
  const j = D();
  assert.ok(setEnd(j, { run: 'R', which: 'end' }, 'alone').ok);
  // M's end made a riser (an elbow up): a supply riser
  assert.ok(setEnd(j, { run: 'M', which: 'end' }, 'riser').ok);
  const m = model(j);
  const tops = (p) => pieceGeometry(p).slice(1);
  const ra = m.pieces.find((p) => p.run === 'R' && p.riser);
  const sa = m.pieces.find((p) => p.run === 'M' && p.riser);
  assert.ok(ra && sa, 'both risers built');
  // (the tube, then its top: a plate and the symbol's bars)
  assert.deepEqual(tops(ra).map((g) => g.mat), ['duct', 'joint'], 'return: the top and one diagonal');
  assert.deepEqual(tops(sa).map((g) => g.mat), ['duct', 'joint', 'joint'], 'supply: the top and an X');
  // all of it at the riser's top, where a view from above sees it
  const zTop = Math.max(ra.a[2], ra.b[2]);
  for (const g of tops(ra)) {
    g.geo.computeBoundingBox();
    const bb = g.geo.boundingBox;
    assert.ok(Math.abs(bb.max.z - zTop) < 1 && bb.min.z > zTop - 1, `at the top (${bb.min.z}..${bb.max.z} vs ${zTop})`);
  }
  // the return's diagonal runs up to the right in plan (south-west to north-east), as the sheets draw it
  const bar = tops(ra)[1].geo;
  const pos = bar.attributes.position;
  let best = null;
  for (let i = 0; i < pos.count; i++) for (let k = 0; k < pos.count; k++) {
    const dx = pos.getX(k) - pos.getX(i), dy = pos.getY(k) - pos.getY(i), L = Math.hypot(dx, dy);
    if (!best || L > best.L) best = { L, dx, dy };
  }
  assert.ok(best.dx * best.dy > 0, `up to the right (${best.dx.toFixed(1)}, ${best.dy.toFixed(1)})`);
  // a level straight is not touched
  const lvl = m.pieces.find((p) => p.run === 'B' && p.kind === 'straight');
  assert.equal(pieceGeometry(lvl).length, 1);
});
