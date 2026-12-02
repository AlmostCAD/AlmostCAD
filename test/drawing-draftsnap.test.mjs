// Update B4 (0.73.0): the sheet's object snaps (draftsnap.js) and the pointer's drafting aids (draftinput.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { snapCandidates, perpFeet, tangentPoints, extensionAt, parallelAt, apparentAt, SNAP_KINDS, SNAP_IDS, OVERRIDE_KEYS, defaultSnaps } from '../src/drawings/draftsnap.js';
import { orthoAt, polarAt, gridAt, trackAt, paperAngle, MODES, MODE_KEYS, defaultModes, POLAR_INCS } from '../src/drawings/draftinput.js';

const near = (a, b, t = 1e-6) => Math.abs(a - b) <= t;
const nearPt = (p, q, t = 1e-6) => near(p[0], q[0], t) && near(p[1], q[1], t);
const line = (a, b, id) => ({ el: { t: 'line', a, b }, id });

test('the snaps listed: twelve, the override keys typed', () => {
  assert.equal(SNAP_KINDS.length, 12);
  assert.deepEqual(SNAP_IDS.slice(0, 3), ['end', 'mid', 'center']);
  for (const k of ['SE', 'SM', 'SI', 'SC', 'SP', 'ST', 'SN', 'SQ', 'SX']) assert.ok(SNAP_KINDS.some((s) => s.key === k), k);
  assert.equal(OVERRIDE_KEYS.O, 'off');
  assert.equal(OVERRIDE_KEYS.S, 'clear');
  assert.ok(Object.values(defaultSnaps()).every(Boolean));
});

test('a line end beats the line under it; the midpoint; a crossing; nothing far off', () => {
  const scene = {
    pts: [{ q: [0, 0], kind: 'end', id: 'a' }, { q: [10, 0], kind: 'end', id: 'a' }, { q: [5, 0], kind: 'mid', id: 'a' }],
    elems: [line([0, 0], [10, 0], 'a'), line([7, -3], [7, 3], 'b')],
  };
  let c = snapCandidates(scene, [9.97, 0.01], { tol: 0.1 });
  assert.equal(c[0].kind, 'end');
  assert.ok(nearPt(c[0].q, [10, 0]));
  assert.ok(c.some((x) => x.kind === 'near'), 'the line itself is there too, for Tab');
  c = snapCandidates(scene, [5.03, 0], { tol: 0.1 });
  assert.equal(c[0].kind, 'mid');
  c = snapCandidates(scene, [7.04, 0.03], { tol: 0.1 });
  assert.equal(c[0].kind, 'inter');
  assert.ok(nearPt(c[0].q, [7, 0]));
  assert.equal(snapCandidates(scene, [3, 2], { tol: 0.1 }).length, 0);
  // one snap a place: the end, not an intersection of the line's two pieces there too
  const twoPieces = { pts: [{ q: [10, 0], kind: 'end' }], elems: [line([0, 0], [10, 0]), line([10, 0], [10, 5])] };
  c = snapCandidates(twoPieces, [10.01, 0.01], { tol: 0.1 });
  assert.equal(c.filter((x) => nearPt(x.q, [10, 0], 1e-6)).length, 1);
  assert.equal(c[0].kind, 'end');
});

test('overrides: only that snap; SO none; a snap turned off; what is being edited left out', () => {
  const scene = { pts: [{ q: [0, 0], kind: 'end', id: 'a' }, { q: [0.05, 0], kind: 'mid', id: 'b' }], elems: [line([-1, 0], [1, 0], 'a')] };
  assert.equal(snapCandidates(scene, [0.03, 0], { tol: 0.1, only: 'mid' })[0].kind, 'mid');
  assert.ok(snapCandidates(scene, [0.03, 0], { tol: 0.1, only: 'mid' }).every((c) => c.kind === 'mid'));
  assert.equal(snapCandidates(scene, [0.03, 0], { tol: 0.1, only: 'off' }).length, 0);
  assert.ok(snapCandidates(scene, [0.01, 0], { tol: 0.1, kinds: { end: false } }).every((c) => c.kind !== 'end'));
  assert.ok(snapCandidates(scene, [0.01, 0], { tol: 0.1, skip: 'a' }).every((c) => c.id !== 'a'));
});

test('perpendicular and tangent from the point drawn from', () => {
  assert.ok(nearPt(perpFeet([3, 4], { t: 'line', a: [0, 0], b: [10, 0] })[0], [3, 0]));
  assert.ok(nearPt(perpFeet([-2, 4], { t: 'line', a: [0, 0], b: [10, 0] })[0], [-2, 0]), 'past the end: on its line');
  const feet = perpFeet([5, 0], { t: 'circle', c: [0, 0], r: 2 });
  assert.equal(feet.length, 2);
  assert.ok(feet.some((f) => nearPt(f, [2, 0])) && feet.some((f) => nearPt(f, [-2, 0])));
  const t = tangentPoints([4, 0], { t: 'circle', c: [0, 0], r: 2 });
  assert.equal(t.length, 2);
  for (const p of t) assert.ok(near((p[0] - 4) * p[0] + p[1] * p[1], 0, 1e-9), 'the radius square to the tangent');
  assert.ok(near(t[0][0], 1) && near(Math.abs(t[0][1]), Math.sqrt(3)));
  assert.equal(tangentPoints([1, 0], { t: 'circle', c: [0, 0], r: 2 }).length, 0, 'none from inside');
  // an upper half arc keeps the upper tangent only
  assert.equal(tangentPoints([4, 0], { t: 'arc', c: [0, 0], r: 2, a0: 0, da: Math.PI }).length, 1);
  // in the snaps: SP picks the foot wherever the pointer is on the line
  const scene = { pts: [], elems: [line([0, 0], [10, 0], 'L')] };
  const c = snapCandidates(scene, [8, 0.02], { tol: 0.1, from: [3, 4], only: 'perp' });
  assert.equal(c.length, 1);
  assert.ok(nearPt(c[0].q, [3, 0]));
  const tan = snapCandidates({ pts: [], elems: [{ el: { t: 'circle', c: [0, 0], r: 2 } }] }, [1, 1.7], { tol: 0.1, from: [4, 0], only: 'tan' });
  assert.equal(tan.length, 2);
  assert.ok(near(tan[0].q[1], Math.sqrt(3)), 'the nearer tangent first');
});

test('extension, parallel and apparent intersection from the curves the pointer rested on', () => {
  const L = { t: 'line', a: [0, 0], b: [4, 0] };
  const x = extensionAt(L, [6, 0.03], 0.1);
  assert.ok(x && nearPt(x.p, [6, 0]) && nearPt(x.guide.a, [4, 0]));
  assert.equal(extensionAt(L, [2, 0.03], 0.1), null, 'on the line itself: no extension');
  assert.equal(extensionAt(L, [6, 0.5], 0.1), null);
  const arc = { t: 'arc', c: [0, 0], r: 2, a0: 0, da: Math.PI / 2 };
  const xa = extensionAt(arc, [-2.02, 0.05], 0.1);
  assert.ok(xa && Math.abs(Math.hypot(...xa.p) - 2) < 1e-9, 'round the arc\'s circle');
  const par = parallelAt([0, 5], L, [3, 5.04], 0.1);
  assert.ok(par && nearPt(par.p, [3, 5]));
  assert.equal(parallelAt([0, 5], L, [3, 6], 0.1), null);
  const ap = apparentAt({ t: 'line', a: [0, 0], b: [1, 0] }, { t: 'line', a: [3, 1], b: [3, 2] });
  assert.equal(ap.length, 1);
  assert.ok(nearPt(ap[0], [3, 0]));
  assert.equal(apparentAt({ t: 'line', a: [0, 0], b: [4, 0] }, { t: 'line', a: [3, -1], b: [3, 1] }).length, 0, 'a real crossing is Intersection\'s');
  const scene = { pts: [], elems: [] };
  const acquired = [{ el: { t: 'line', a: [0, 0], b: [1, 0] }, id: 'a' }, { el: { t: 'line', a: [3, 1], b: [3, 2] }, id: 'b' }];
  const c = snapCandidates(scene, [3.03, 0.02], { tol: 0.1, acquired });
  assert.equal(c[0].kind, 'appint');
  assert.ok(c.some((s) => s.kind === 'ext'));
  const cp = snapCandidates(scene, [2, 5.05], { tol: 0.1, acquired: [acquired[0]], from: [0, 5] });
  assert.equal(cp[0].kind, 'par');
});

test('the drafting aids: ortho, polar, grid, tracking; the modes and their keys', () => {
  assert.equal(MODES.length, 7);
  assert.equal(MODE_KEYS.F8, 'ortho');
  assert.equal(MODE_KEYS.F12, 'dyn');
  assert.equal(MODE_KEYS.F3, 'osnap');
  assert.deepEqual(defaultModes(), { grid: false, gsnap: false, ortho: false, polar: false, osnap: true, otrack: true, dyn: true });
  assert.ok(POLAR_INCS.includes(45) && POLAR_INCS.includes(22.5));
  assert.deepEqual(orthoAt([1, 1], [5, 1.8]), [5, 1]);
  assert.deepEqual(orthoAt([1, 1], [1.5, 4]), [1, 4]);
  // paper y runs down: up the page is 90 degrees
  assert.ok(near(paperAngle([0, 0], [0, -1]), 90));
  assert.ok(near(paperAngle([0, 0], [-1, 0]), 180));
  const p = polarAt([0, 0], [3, -3.05], 45, 0.1);
  assert.ok(p && p.ang === 45 && nearPt(p.p, [3.025, -3.025], 1e-9));
  assert.equal(polarAt([0, 0], [3, -2], 45, 0.1), null, 'between the angles: no polar');
  const p30 = polarAt([0, 0], [Math.cos(Math.PI / 6) * 4, -Math.sin(Math.PI / 6) * 4 + 0.02], 30, 0.1);
  assert.ok(p30 && p30.ang === 30);
  assert.deepEqual(gridAt([0.3, 0.62], 0.25), [0.25, 0.5]);
  assert.deepEqual(gridAt([1.1, 1.1], 0.5, [0.1, 0.1]), [1.1, 1.1]);
  const t1 = trackAt([5, 2.04], { tracks: [[1, 2]], tol: 0.1 });
  assert.ok(t1 && nearPt(t1.p, [5, 2]) && t1.how === 'track');
  const t2 = trackAt([4.05, 2.06], { tracks: [[1, 2], [4, 7]], tol: 0.1 });
  assert.ok(t2 && nearPt(t2.p, [4, 2]) && t2.how === 'track2' && t2.guides.length === 2);
  assert.equal(trackAt([3, 3], { tracks: [[1, 2]], tol: 0.1 }), null);
});
