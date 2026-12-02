// Round 8 (piping and unit outlines are not read as duct around units): a unit drawn as a closed box with
// its tag written beside it (no leader) is that unit when it is one drawn on its floor (a fan coil, not a rooftop unit),
// the box unit-sized; a pipe's label written on its lines past a double line's end names it; the same pipe on past a
// break or round a turn from a labelled one is a pipe too (not from one told only by dashes); a labelled duct's wall
// paired with a line beyond it into a wider "duct" is not one. Made-up geometry and tags, at 1/8" = 1'-0".
import test from 'node:test';
import assert from 'node:assert/strict';
import { pipeLabelOf, notDuct, notDuctFlags, unitsBeside } from '../src/jdtakeoff/engine/notduct.js';

const ppf = 9;
// a stretch from (x0, y) to (x1, y) along x, or up when `up`, wIn wide, its two walls as faces; closed: lines across both ends
function stretch(x0, x1, y, wIn, { up = false, closed = false, faces = null, size = null } = {}) {
  const dPt = (wIn / 12) * ppf;
  const dir = up ? [0, 1] : [1, 0], nrm = up ? [-1, 0] : [0, 1];
  const rho = up ? -y : y; // (up: x = y here, the line's place across)
  const a = up ? [y, x0] : [x0, y], b = up ? [y, x1] : [x1, y];
  const face = (r) => ({ dir, nrm, rho: r, u0: x0, u1: x1 });
  const fs = faces || [face(rho - dPt / 2), face(rho + dPt / 2)];
  const across = (u) => ({ dir: nrm, nrm: [-dir[0], -dir[1]], rho: -u, u0: rho - dPt / 2, u1: rho + dPt / 2 });
  return { a, b, dir, nrm, u0: x0, u1: x1, rho, theta: up ? Math.PI / 2 : 0, wIn, dPt, size, bands: [{ faces: fs, rungWalls: closed ? [across(x0), across(x1)] : [] }] };
}
const text = (t, cx, cy, size = 4) => ({ t, cx, cy, x0: cx - t.length * size * 0.3, x1: cx + t.length * size * 0.3, y0: cy - size / 2, y1: cy + size / 2, size, ang: 0 });

test('a pipe\'s label written on its lines past a double line\'s end, within 4 ft, names it', () => {
  const st = stretch(100, 130, 50, 10);
  assert.equal(pipeLabelOf(st, [{ l: text('DTR', 80, 52), at: null }], ppf), 'DTR', '20 points past its start, on its lines');
  assert.equal(pipeLabelOf(st, [{ l: text('DTR', 50, 52), at: null }], ppf), null, 'more than 4 ft past it');
  assert.equal(pipeLabelOf(st, [{ l: text('DTR', 80, 60), at: null }], ppf), null, 'off its lines');
});

test('the same pipe on past a break or round a turn from a labelled one; not from one told only by dashes', () => {
  const P = stretch(0, 40, 50, 6); // labelled "2" HWS" on it
  const on = stretch(60, 90, 50, 6); // in line, 20 points on
  const turn = stretch(52, 80, 41, 6, { up: true }); // up from its end
  const duct = stretch(0, 60, 120, 14); // a duct elsewhere
  const { keep, out } = notDuct([P, on, turn, duct], { pipeLbls: [{ l: text('2" HWS', 20, 52), at: null }], lines: [], ptPerFt: ppf });
  assert.deepEqual(out.map((o) => o.why), ['label', 'in line', 'in line']);
  assert.deepEqual(keep, [duct]);
  assert.match(notDuctFlags(out).join(' | '), /2 double lines in line with a pipe left out: the same pipe past a fitting or a break/);
  // a different width, or off its line: not the same pipe
  const wide = stretch(60, 90, 50, 12), off = stretch(60, 90, 58, 6);
  assert.equal(notDuct([P, wide, off], { pipeLbls: [{ l: text('2" HWS', 20, 52), at: null }], lines: [], ptPerFt: ppf }).keep.length, 2);
  // a pipe told only by its dashes (one side broken into dashes): nothing in line with it follows
  const dashed = [0, 7, 14, 21, 28, 35].map((u) => ({ dir: [1, 0], nrm: [0, 1], rho: 50 - 2.25, u0: u, u1: u + 4 }));
  const Pd = stretch(0, 40, 50, 6, { faces: [...dashed, { dir: [1, 0], nrm: [0, 1], rho: 50 + 2.25, u0: 0, u1: 40 }] });
  const r = notDuct([Pd, stretch(60, 90, 50, 6)], { lines: [], ptPerFt: ppf });
  assert.deepEqual(r.out.map((o) => o.why), ['dashed']);
  assert.equal(r.keep.length, 1);
});

test('a labelled duct\'s wall paired with a line beyond it into a wider "duct" is no duct', () => {
  // a 23" duct (17.25 pt) at y 100, its labelled; a double line made with its lower wall and a line 24 points below
  const D = stretch(0, 90, 100, 23, { size: { shape: 'rect', w: 23, d: 8 } });
  const lower = D.bands[0].faces[0];
  const F = stretch(10, 60, lower.rho - 12, 32, { faces: [{ ...lower }, { dir: [1, 0], nrm: [0, 1], rho: lower.rho - 24, u0: 10, u1: 60 }] });
  F.bands[0].faces[0] = lower; // (the very same line)
  const r = notDuct([D, F], { lines: [], ptPerFt: ppf });
  assert.deepEqual(r.keep, [D]);
  assert.equal(r.out[0].why, 'wall');
  assert.match(notDuctFlags(r.out)[0], /made with a labelled duct's wall and a line beyond it left out/);
  // as narrow as the labelled duct (two ducts side by side on one line): kept
  const G = stretch(10, 60, lower.rho - 8, 23);
  G.bands[0].faces[0] = lower;
  assert.equal(notDuct([D, G], { lines: [], ptPerFt: ppf }).keep.length, 2);
});

test('a unit drawn as a closed box with its tag beside it (no leader) is that unit - a fan coil, not a rooftop unit', () => {
  // a 22" box 3.8 ft long (closed at both ends), its tag 2 ft past its east end; an 8" strip just above it (its collar)
  const box = () => stretch(100, 134, 50, 22, { closed: true });
  const strip = () => stretch(102, 122, 58, 8);
  const tag = (t) => ({ ...text(t, 160, 50, 6), at: null });
  let found = [], shapes = [];
  let S = [box(), strip(), stretch(0, 90, 20, 14)];
  let left = unitsBeside(S, [tag('FCU-9')], ppf, found, shapes);
  assert.deepEqual(found, ['FCU-9']);
  assert.equal(shapes[0].tag, 'FCU-9');
  assert.equal(left.length, 1, 'the box and the strip on it go; the duct away from it stays');
  // a rooftop unit's tag by a box: the box stays (its ducts are what the plan draws by its tag)
  found = [];
  assert.equal(unitsBeside([box(), strip()], [tag('RTU-9')], ppf, found).length, 2);
  // a long capped duct by a fan coil's tag is no fan coil (8 ft at most, four times its width at most)
  assert.equal(unitsBeside([stretch(100, 400, 50, 14, { closed: true })], [tag('FCU-9')], ppf, []).length, 1);
  // a tag with a leader is leaveOutUnits' to read; a tag more than 3 ft off names nothing
  assert.equal(unitsBeside([box()], [{ ...tag('FCU-9'), at: [10, 10] }], ppf, []).length, 1);
  assert.equal(unitsBeside([box()], [{ ...text('FCU-9', 190, 50, 6), at: null }], ppf, []).length, 1);
});
