// Issuing a shop drawing's sheets and clouding what changed (0.67.0): the next revision's number, the revision lines the
// strip's DRAWING REVISIONS block reads, what a sheet showed when it was issued, what changed since (a piece resized,
// moved, added, taken out; an air device's words), and the clouds round the changes on the paper and in the DXF.
// Made-up takeoffs (feet in, inches out).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { shopPieces, shopParts } from '../src/drawings/shoppieces.js';
import { revDate, nextRevision, revisionLine, withRevision, sheetSnapshot, lastIssueOf, sheetChanges, changeWords, cloudOutlines, cloudArcs, cloudPath, cloudBulges, deltaCorners } from '../src/drawings/revisions.js';
import { buildSheet, newDrawing, newSheet } from '../src/drawings/model.js';
import { renderSheetSVG, cloudDelta } from '../src/drawings/render.js';
import { sheetToDXF } from '../src/drawings/dxf.js';
import { readDXF } from '../src/io/dxf.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const jobOf = (o) => normalizeJob({ job: 'Made-up', source: 'test', joint_len_in: 60, z: { ceil: 9, joist: 14 }, levels: { L1: 0, Roof: 14 }, air_types: [], rooms: [], vavs: [], terminals: [], collars: [], ...o }, { standards: STD });
const MAIN = { id: 'M', sys: 'SA', pts: [[0, 0], [20, 0], [40, 0]], sizes: [[24, 14], [18, 10]], zs: [10.5, 128 / 12], start: { k: 'cap' }, end: { k: 'cap' } };
const B = { id: 'B', sys: 'SA', pts: [[10, 0], [10, 15]], sizes: [[10, 8]], zs: [10.5], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } };
const C = { id: 'C', sys: 'SA', pts: [[30, 0], [30, -12]], sizes: [[10, 8]], zs: [10.5], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } };
const shopOf = (job) => { const m = buildModel(job, { standards: STD }); return { pieces: shopPieces(m, job, { standards: STD }), parts: shopParts(m, job) }; };
const clone = (o) => JSON.parse(JSON.stringify(o));
const WHOLE = [null];

test('revision lines are written the way the strip reads them, the next revision one on from the last', () => {
  assert.equal(revDate(new Date(2026, 10, 3)), '11/03/26');
  assert.equal(revDate(new Date(2027, 0, 9)), '01/09/27');
  assert.equal(revisionLine({ rev: 2, date: '11/03/26', desc: 'revised per comments', by: 'jd' }), '2 | 11/03/26 | REVISED PER COMMENTS | JD');
  assert.equal(revisionLine({ rev: '1', date: 'x', desc: 'A | B\nC', by: '' }), '1 | x | A B C | ', 'a bar or a line break typed in the words cannot split the line');
  // the first issue, then one on from the highest issued or typed
  assert.equal(nextRevision({ sheets: [{ title: {} }] }), '1');
  assert.equal(nextRevision({ issues: [{ rev: '1' }], sheets: [] }), '2');
  assert.equal(nextRevision({ sheets: [{ title: { revisions: '1 | 10/01/26 | ISSUED FOR REVIEW | JD\n3 | 10/20/26 | REVISED | JD' } }] }), '4', 'a revision typed in Title Block counts');
  assert.equal(nextRevision({ issues: [{ rev: '0' }], sheets: [] }), '1');
  assert.equal(nextRevision({ issues: [{ rev: 'A' }], sheets: [] }), 'B', 'letters go on as letters');
  assert.equal(nextRevision({ issues: [{ rev: 'Z' }], sheets: [] }), 'AA');
  assert.equal(nextRevision({ sheets: [{ title: { revisions: 'B | 10/01/26 | X | JD' } }] }), 'C');
  // a line for a revision already there is replaced in its place; others are added at the end
  const t = '1 | 10/01/26 | ISSUED FOR REVIEW | JD';
  assert.equal(withRevision(t, '2 | 11/03/26 | REVISED | JD'), `${t}\n2 | 11/03/26 | REVISED | JD`);
  assert.equal(withRevision(`${t}\n2 | 11/01/26 | X | JD`, '2 | 11/03/26 | REVISED | JD'), `${t}\n2 | 11/03/26 | REVISED | JD`);
  assert.equal(withRevision('', t), t);
});

test('a sheet keeps what it shows: the pieces and devices in its plans\' crops, their words and where they lie', () => {
  const { pieces, parts } = shopOf(jobOf({ runs: [MAIN, B, C] }));
  const all = sheetSnapshot(pieces, parts, {}, WHOLE);
  assert.equal(Object.keys(all.p).length, pieces.length, 'an uncropped plan shows the whole job');
  // a crop round the west half (plan inches): branch C (at 30 ft) is on another sheet
  const west = sheetSnapshot(pieces, parts, {}, [[-60, -200, 20 * 12, 200]]);
  assert.ok(Object.keys(west.p).length > 0 && Object.keys(west.p).length < pieces.length);
  assert.ok(!Object.keys(west.p).some((id) => pieces.find((p) => p.id === id).run === 'C'), 'a piece outside the crop is not on the sheet');
  assert.deepEqual(sheetSnapshot(pieces, parts, {}, []).p, {}, 'a sheet with no duct plan shows none');
  // its number and words
  const st = pieces.find((p) => p.kind === 'straight' && p.run === 'B');
  const r = sheetSnapshot(pieces, parts, { [st.id]: 7 }, WHOLE).p[st.id];
  assert.equal(r[0], 7);
  assert.match(r[1], /^straight\|10x8\|/);
  assert.equal(lastIssueOf({ issues: [{ rev: '1', snap: { s1: all } }, { rev: '2', snap: { s2: all } }] }, 's1').rev, '1', 'a sheet left out of the last issue compares with the one before');
  assert.equal(lastIssueOf({ issues: [] }, 's1'), null);
});

test('what changed since the issue: a piece resized, a branch taken out, one added, one moved; nothing when nothing did', () => {
  const job = jobOf({ runs: [MAIN, B, C] });
  const a = shopOf(job);
  const was = sheetSnapshot(a.pieces, a.parts, {}, WHOLE);
  assert.deepEqual(sheetChanges(was, sheetSnapshot(a.pieces, a.parts, {}, WHOLE)), [], 'the same sheet: no change');
  assert.equal(changeWords([]), '');
  // branch B 12x8 now
  const B2 = clone(B); B2.sizes = [[12, 8]];
  const b = shopOf(jobOf({ runs: [MAIN, B2, C] }));
  const ch = sheetChanges(was, sheetSnapshot(b.pieces, b.parts, {}, WHOLE));
  assert.ok(ch.length > 0 && ch.every((c) => c.what === 'changed'), 'the resized branch\'s pieces changed');
  assert.ok(ch.every((c) => b.pieces.find((p) => p.id === c.id).run === 'B'), 'only the resized branch');
  assert.ok(ch.every((c) => c.boxes.length === 1), 'not moved: clouded where it is');
  // branch C taken out
  const c = shopOf(jobOf({ runs: [MAIN, B] }));
  const gone = sheetChanges(was, sheetSnapshot(c.pieces, c.parts, {}, WHOLE));
  assert.ok(gone.some((x) => x.what === 'removed' && a.pieces.find((p) => p.id === x.id)?.run === 'C'), 'a piece taken out is clouded where it was');
  // branch D added
  const D = { id: 'D', sys: 'SA', pts: [[35, 0], [35, 10]], sizes: [[8, 6]], zs: [10.5], start: { k: 'tap', on: 'M' }, end: { k: 'cap' } };
  const d = shopOf(jobOf({ runs: [MAIN, B, C, D] }));
  const add = sheetChanges(was, sheetSnapshot(d.pieces, d.parts, {}, WHOLE));
  assert.ok(add.some((x) => x.what === 'added' && d.pieces.find((p) => p.id === x.id)?.run === 'D'));
  assert.match(changeWords(add), /added/);
  // branch B moved 3 ft east: clouded where it was and where it is
  const B3 = clone(B); B3.pts = [[13, 0], [13, 15]];
  const e = shopOf(jobOf({ runs: [MAIN, B3, C] }));
  const mv = sheetChanges(was, sheetSnapshot(e.pieces, e.parts, {}, WHOLE)).filter((x) => x.what === 'changed' && e.pieces.find((p) => p.id === x.id)?.run === 'B' && e.pieces.find((p) => p.id === x.id)?.kind === 'straight');
  assert.ok(mv.length && mv.every((x) => x.boxes.length === 2), 'a moved piece: two boxes');
  // an air device's words
  const dev = (lines, at = [100, 100]) => ({ key: 'g1', kind: 'device', at, hx: 12, hy: 12, lines });
  const s1 = sheetSnapshot([], [dev(['A', '10"ø', '350CFM'])], {}, WHOLE), s2 = sheetSnapshot([], [dev(['A', '10"ø', '400CFM'])], {}, WHOLE);
  assert.deepEqual(sheetChanges(s1, s2).map((x) => [x.id, x.what, !!x.part]), [['g1', 'changed', true]]);
  assert.deepEqual(sheetChanges(s1, sheetSnapshot([], [dev(['A', '10"ø', '350CFM'], [100.1, 100])], {}, WHOLE)), [], 'a tenth of an inch is no move');
});

/** Whether a point lies inside a convex polygon (either way round). */
const insideConvex = (P, q) => {
  let sgn = 0;
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length];
    const c = (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]);
    if (Math.abs(c) < 1e-6) continue;
    if (sgn === 0) sgn = Math.sign(c); else if (Math.sign(c) !== sgn) return false;
  }
  return true;
};

test('clouds: changes near each other share one, far apart each get their own; each cloud holds its boxes and grows past them', () => {
  const box = (x, y, hw = 10, hh = 5, ang = 0) => ({ c: [x, y], hw, hh, ang });
  const two = cloudOutlines([box(0, 0), box(30, 0)], { pad: 6, join: 24 });
  assert.equal(two.length, 1, 'ten inches apart: one cloud');
  const far = cloudOutlines([box(0, 0), box(300, 0)], { pad: 6, join: 24 });
  assert.equal(far.length, 2, 'twenty-five feet apart: two clouds');
  const turned = cloudOutlines([box(0, 0, 30, 5, Math.PI / 4)], { pad: 6 })[0];
  for (const q of [[21.2, 21.2], [-21.2, -21.2], [0, 0]]) assert.ok(insideConvex(turned.pts, q), `a turned piece's corner ${q} is inside its cloud`);
  assert.ok(!insideConvex(turned.pts, [21.2, -21.2]), 'the cloud follows the turned piece, not its square');
  // the delta at the upper right of the cloud (y up)
  const one = cloudOutlines([box(0, 0)], { pad: 6 })[0];
  assert.deepEqual(one.tag, [16, 11]);
  assert.deepEqual(cloudOutlines([], {}), []);
});

test('a cloud\'s scallops bulge out whichever way its outline runs, on the paper and in the DXF', () => {
  const sq = [[0, 0], [2, 0], [2, 1], [0, 1]];
  const arcs = cloudArcs(sq, { arc: 0.3 });
  assert.equal(arcs.length, 7 + 3 + 7 + 3, 'each edge cut into chords about 0.3" long');
  assert.ok(arcs.every((s) => s.sweep === 1), 'clockwise on the paper: swept clockwise, bulging out');
  assert.ok(cloudArcs(sq.slice().reverse(), { arc: 0.3 }).every((s) => s.sweep === 0), 'the other way round: the other sweep');
  const d = cloudPath(arcs);
  assert.match(d, /^M0 0A/);
  assert.match(d, /Z$/);
  assert.equal((d.match(/A/g) || []).length, arcs.length);
  // the arc's middle lies outside the square (y down: the first edge's scallops bulge up, to y < 0)
  const s = arcs[0], mx = (s.a[0] + s.b[0]) / 2, ch = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
  const sag = s.r - Math.sqrt(s.r * s.r - (ch / 2) ** 2);
  assert.ok(sag > 0.05 && sag < ch, `a scallop stands ${sag.toFixed(3)}" off its chord`);
  assert.ok(mx > 0);
  const v = cloudBulges([[0, 0], [2, 0], [2, 1], [0, 1]], { arc: 0.3 });
  assert.equal(v.length, 20);
  assert.ok(v.every((p) => Math.abs(p[2] - 0.5359) < 1e-3), 'counterclockwise (y up): bulges of +0.536, out to the right');
  assert.ok(cloudBulges([[0, 0], [0, 1], [2, 1], [2, 0]], { arc: 0.3 }).every((p) => p[2] < 0), 'clockwise: the other sign');
  const tri = deltaCorners([1, 1], 0.3);
  assert.ok(tri[0][1] < tri[1][1] && Math.abs(tri[1][0] - tri[2][0] - 0.3) < 1e-9, 'a delta points up, its base 0.3" long');
});

test('on the sheet: a cloud on a duct plan moves with it, one on the paper stays; scallops and delta in the SVG and the DXF', () => {
  const dw = newDrawing({ size: 'ARCH-E1', orient: 'landscape' });
  const sh = dw.sheets[0] || (dw.sheets.push(newSheet(1)), dw.sheets[0]);
  // a duct plan at 1/4" = 1'-0": its middle (plan inches 480, 240) at the paper's (20, 12)
  sh.views.push({ id: 'v1', type: 'plan', at: [20, 12], scale: 1 / 48, ref2: [480, 240] });
  sh.clouds = [
    { id: 'c1', rev: '2', auto: true, view: 'v1', pts: [[432, 192], [528, 192], [528, 288], [432, 288]], tag: [528, 288] },
    { id: 'c2', rev: '3', pts: [[2, 2], [4, 2], [4, 3], [2, 3]], tag: [4, 2], delta: false },
    { id: 'c3', rev: '2', view: 'gone', pts: [[0, 0], [1, 0], [1, 1]] },
  ];
  const data = { views: new Map([['v1', { center: [480, 240], bbox: [0, 0, 960, 480], curves: {}, plan: true }]]), parts: new Map(), items: new Map() };
  const m = buildSheet(dw, 0, data);
  assert.equal(m.clouds.length, 2, 'a cloud on a view no longer there is left out');
  const c1 = m.clouds.find((c) => c.id === 'c1');
  assert.deepEqual(c1.pts.map((p) => p.map((v) => Math.round(v * 1000) / 1000)), [[19, 13], [21, 13], [21, 11], [19, 11]], 'plan inches through the view: 48" a paper inch, the plan\'s up the paper\'s up');
  assert.deepEqual(c1.tag.map((v) => Math.round(v * 1000) / 1000), [21, 11]);
  assert.equal(m.clouds.find((c) => c.id === 'c2').tag, null, 'its delta turned off');
  const D = cloudDelta(c1);
  assert.ok(D.pts.length === 6 && D.c[0] > 21 && D.c[1] < 11 && D.text === '2', 'the delta stands off the upper right corner');
  // the view moved: the cloud with it
  sh.views[0].at = [22, 12];
  assert.equal(Math.round(buildSheet(dw, 0, data).clouds.find((c) => c.id === 'c1').pts[0][0] * 1000) / 1000, 21);
  sh.views[0].at = [20, 12];
  const svg = renderSheetSVG(m, { selected: ['c1'] });
  assert.equal((svg.match(/data-kind="cloud"/g) || []).length, 2);
  assert.ok(/<g data-kind="cloud" data-id="c1" class="sel">/.test(svg), 'picked like any sheet item');
  assert.ok(svg.includes('class="hit"') && /pointer-events="stroke"/.test(svg), 'picked by its outline, never its inside');
  assert.equal((svg.match(/class="delta"/g) || []).length, 1, 'one delta: the other cloud\'s is off');
  assert.ok(/class="rev"[^>]*>2</.test(svg));
  const print = renderSheetSVG(m, { forPrint: true });
  assert.ok(print.includes('class="cloud"') && !/data-kind="cloud"[^]*class="hit"/.test(print), 'printed without its pick band');
  const dxf = sheetToDXF(m);
  const R = readDXF(dxf);
  const onRev = R.entities.filter((e) => e.layer === 'REVISIONS');
  assert.ok(R.layers.includes('REVISIONS'));
  const clouds = onRev.filter((e) => e.type === 'polyline' && e.closed && e.bulges.some((b) => Math.abs(b) > 0.4));
  assert.equal(clouds.length, 2, 'each cloud a closed polyline of arcs');
  assert.ok(clouds.every((e) => e.bulges.every((b) => Math.abs(Math.abs(b) - 0.5359) < 1e-3)), 'every scallop the same arc');
  assert.ok(onRev.some((e) => e.type === 'text' && e.text === '2'), 'the delta\'s revision');
  // the scallops bulge out: an arc's middle lies outside the cloud's outline (paper y flipped to the DXF's)
  const poly = c1.pts.map((p) => [p[0], m.h - p[1]]);
  const e = clouds.find((x) => Math.abs(x.pts[0][0] - poly[0][0]) < 1e-6 && Math.abs(x.pts[0][1] - poly[0][1]) < 1e-6);
  assert.ok(e, 'the plan cloud starts at its first corner');
  const [p0, p1] = [e.pts[0], e.pts[1]], b = e.bulges[0];
  const mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2, L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  const sag = (b * L) / 2, nx = -(p1[1] - p0[1]) / L, ny = (p1[0] - p0[0]) / L;
  // a positive bulge runs counterclockwise: its middle on the chord's right, at -n
  const q = [mx - nx * sag, my - ny * sag];
  const inside = q[0] > 19 && q[0] < 21 && q[1] > m.h - 13 && q[1] < m.h - 11;
  assert.ok(!inside, `the first scallop's middle (${q.map((v) => v.toFixed(3))}) is outside the cloud`);
});
