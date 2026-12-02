// A section through the takeoff on a shop drawing's duct plan (0.92.0, src/drawings/ductsection.js): the duct the cut
// line crosses as its section (an X for supply, one diagonal for the rest) at its height, with its size and bottom; what
// stands behind the cut, to the section's depth, as it is seen (a main along the cut by its walls and joints), what
// stands behind something nearer left out; the ceiling and the structure across it; the hangers' rods up to the
// structure; the cut line on its plan (model.js), the AI's section (sheetops.js sectionCut, viewRow). Made-up takeoffs
// (feet in, inches out).
import { useHangerTables } from './helpers/hanger-tables.mjs';
useHangerTables(); // the hanger tables are the shop's own: these tests use made-up ones
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { layoutHangers, hangerParts } from '../src/takeoff/hangers.js';
import { planCurves, planItems } from '../src/drawings/ductplan.js';
import { sectionFrame, sectionItems, sectionCuts, turnModel, flipped, TURN_POINTS, TURN_DIRS, SECTION_DEPTH } from '../src/drawings/ductsection.js';
import { buildSheet, newDrawing, newSheet, nextLetter } from '../src/drawings/model.js';
import { sectionCut, sectionEdit, lookWords, viewRow } from '../src/drawings/sheetops.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const jobOf = (o) => normalizeJob({ job: 'Made-up', source: 'test', joint_len_in: 60, z: { ceil: 9, joist: 14 }, levels: { L1: 0, Roof: 14 }, air_types: [], rooms: [], vavs: [], terminals: [], collars: [], ...o }, { standards: STD });
// a 24x14 supply main and a 20x12 return main running east, 4 ft apart, at 10'-6"
const MAINS = [
  { id: 'S-1', sys: 'SA', pts: [[0, 0], [30, 0]], sizes: [[24, 14]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' } },
  { id: 'R-1', sys: 'RA', pts: [[0, 4], [30, 4]], sizes: [[20, 12]], zs: [10.5], start: { k: 'cap' }, end: { k: 'cap' } },
];
const setup = (runs = MAINS) => { const job = jobOf({ runs }); return { job, model: buildModel(job, { standards: STD }) }; };
const pts = (l) => { const o = []; for (let k = 0; k + 1 < l.pts.length; k += 2) o.push([l.pts[k], l.pts[k + 1]]); return o; };
const span = (list, i) => [Math.min(...list.map((p) => p[i])), Math.max(...list.map((p) => p[i]))];
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
// across the mains at x = 10 ft, looked from the west (so it looks east): x runs south, from the line's north end
const ACROSS = { a: [120, -60], b: [120, 120], toward: [60, 30] };

test('the frame: x along the line (the view looking to its left), y the height, z toward the viewer; a turn, never a mirror', () => {
  const F = sectionFrame(ACROSS);
  assert.deepEqual(F.look.map((v) => Math.round(v) + 0), [1, 0], 'looked from the west it looks east');
  assert.equal(F.L, 180);
  // looking east, south is on the right: x runs south from the north end
  assert.deepEqual(F.o, [120, 120]);
  assert.deepEqual(F.X([120, 0, 126]).map((v) => Math.round(v * 1e6) / 1e6 + 0), [120, 126, 0], 'on the line: z 0, height kept');
  assert.ok(F.X([150, 0, 126])[2] < 0, 'east of the line (where it looks) is behind the cut');
  // a proper turn: the turned axes keep their handedness (x cross y = z)
  const [ex, ey] = [F.D([1, 0, 0]), F.D([0, 1, 0])], ez = F.D([0, 0, 1]);
  const cr = [ex[1] * ey[2] - ex[2] * ey[1], ex[2] * ey[0] - ex[0] * ey[2], ex[0] * ey[1] - ex[1] * ey[0]];
  assert.ok(cr.every((v, i) => near(v, ez[i])), `${cr} vs ${ez}`);
  assert.deepEqual(F.up, [0, 1, 0]);
  assert.equal(sectionFrame({ a: [0, 0], b: [0.5, 0] }), null, 'a line under an inch is no section');
  // looked from the east instead: it looks west, x runs north from the south end
  const G = sectionFrame(flipped(ACROSS));
  assert.deepEqual(G.look.map((v) => Math.round(v) + 0), [-1, 0]);
  assert.deepEqual(G.o, [120, -60]);
});

test('a cut across a supply main: its section at its height with an X, its size and its bottom beside it', () => {
  const { job, model } = setup();
  const S = sectionItems(job, model, ACROSS, { standards: STD, sc: 1 / 48 });
  const sa = S.items.find((it) => it.key === 'run:S-1' && it.cut);
  assert.ok(sa, 'the supply main is cut');
  assert.equal(sa.vertical, true);
  const box = pts(sa.lines.find((l) => l.cls === 'duct'));
  // 24" wide across the section (x 108 to 132: 10 ft south of the north end), 14" deep about 10'-6"
  assert.deepEqual(span(box, 0).map(Math.round), [108, 132]);
  assert.deepEqual(span(box, 1).map(Math.round), [119, 133]);
  assert.equal(sa.lines.filter((l) => l.cls === 'symbol').length, 2, 'supply: an X');
  const ra = S.items.find((it) => it.key === 'run:R-1' && it.cut);
  assert.equal(ra.lines.filter((l) => l.cls === 'symbol').length, 1, 'return: one diagonal');
  // the cuts, left to right, with their heights
  assert.deepEqual(S.cuts.map((c) => [c.run, Math.round(c.bottom), Math.round(c.top)]), [['R-1', 120, 132], ['S-1', 119, 133]]);
  const words = S.texts.map((t) => t.t);
  for (const w of ['24x14', 'B=9\'-11"', '20x12', 'B=10\'-0"', 'CEILING 9\'-0"', 'STRUCTURE 14\'-0"']) assert.ok(words.includes(w), `${w} in ${words}`);
  assert.ok(S.texts.every((t) => t.kind === 'section'));
  // the size sits beside its duct, clear of it
  const sz = S.texts.find((t) => t.t === '24x14');
  assert.ok(sz.x > 132 || sz.x + 5 * 0.6 * sz.size < 108 || sz.y > 133 || sz.y < 119, `24x14 at ${sz.x}, ${sz.y} is off its duct`);
  // no labels when they are off
  assert.deepEqual(sectionItems(job, model, ACROSS, { standards: STD, labels: false }).texts, []);
});

test('the ceiling and the structure across the section; the box from under the ceiling to over the structure', () => {
  const { job, model } = setup();
  const S = sectionItems(job, model, ACROSS, { standards: STD, sc: 1 / 48 });
  assert.deepEqual(S.heights, { ceiling: 108, structure: 168, exposed: false });
  const level = (y) => S.back.find((l) => l.length === 4 && near(l[1], y) && near(l[3], y) && near(l[0], 0) && near(l[2], 180));
  assert.ok(level(108), 'the ceiling across the cut\'s length');
  assert.ok(level(168), 'the structure across it');
  assert.ok(S.back.filter((l) => l[1] === 168 && l[3] > 168).length > 10, 'with its deck\'s slashes over it');
  assert.ok(S.box[1] <= 108 - 12 && S.box[3] >= 168 + 12 && S.box[0] === 0 && S.box[2] === 180, `${S.box}`);
  // no ceiling (the duct in sight): the structure alone
  const { model: m2 } = setup();
  const exposed = jobOf({ runs: MAINS, heights: { exposed: true } });
  const E = sectionItems({ ...exposed, heights: { ...exposed.heights, exposed: true } }, m2, ACROSS, { standards: STD });
  assert.equal(E.heights.ceiling, null);
  assert.ok(!E.texts.some((t) => t.t.startsWith('CEILING')));
});

test('a cut along a main: its walls and joints as seen, to the section\'s depth; what stands behind it left out', () => {
  const { job, model } = setup();
  // 4 ft south of the supply main, looking north (from the south), the whole length
  const ALONG = { a: [-24, -48], b: [384, -48], toward: [180, -300] };
  const S = sectionItems(job, model, ALONG, { standards: STD });
  assert.equal(S.cuts.length, 0, 'it cuts nothing');
  const sa = S.items.find((it) => it.key === 'run:S-1' && it.kind === 'straight');
  const walls = sa.lines.filter((l) => l.cls === 'duct').map(pts);
  assert.equal(walls.length, 2);
  // its walls at its bottom and its top, the run's length long (from x 24: the line starts 2 ft west of it)
  assert.deepEqual(walls.map((w) => Math.round(w[0][1])).sort(), [119, 133]);
  assert.deepEqual(span(walls[0], 0).map(Math.round), [24, 384]);
  // its joints across it every 5 ft, its depth tall
  const joints = S.items.filter((it) => it.kind === 'joint' && it.key === 'run:S-1');
  assert.equal(joints.length, 5);
  for (const j of joints) assert.deepEqual(span(pts(j.lines[0]), 1).map(Math.round), [119, 133]);
  // the return main 4 ft further back stands right behind it: hidden, so it is not drawn (the section shows what is seen)
  const cv = planCurves(S.items, { box: S.box });
  assert.ok(cv.hidden.length > 0, 'the return main is behind the supply main');
  assert.equal(cv.duct.length, 2, 'only the supply main\'s walls are seen');
  // 3 ft deep: the return main (8 ft back) is past it, and not even hidden
  const shallow = sectionItems(job, model, { ...ALONG, depth: 36 + 24 }, { standards: STD });
  assert.ok(!shallow.items.some((it) => it.key === 'run:R-1'), 'past the depth');
  assert.ok(shallow.items.some((it) => it.key === 'run:S-1'), 'the supply main is within it');
  // a duct in front of the cut line is never drawn
  const past = sectionItems(job, model, { a: [-24, 24], b: [384, 24], toward: [180, -300] }, { standards: STD });
  assert.ok(!past.items.some((it) => it.key === 'run:S-1' && it.kind === 'straight' && !it.cut), 'the supply main is in front of a line between the mains');
  assert.ok(past.items.some((it) => it.key === 'run:R-1'), 'the return main behind it is');
});

test('a cut at an angle: the section is as wide as the duct crossed at that angle', () => {
  const { job, model } = setup([MAINS[0]]);
  // 30 degrees off square to the main
  const a = [120 - 60 * Math.tan(Math.PI / 6), -60], b = [120 + 120 * Math.tan(Math.PI / 6), 120];
  const S = sectionItems(job, model, { a, b, toward: [0, 60] }, { standards: STD });
  const c = S.cuts[0];
  assert.ok(c, 'it cuts the main');
  assert.ok(near(c.x[1] - c.x[0], 24 / Math.cos(Math.PI / 6), 0.01), `${c.x[1] - c.x[0]} vs ${24 / Math.cos(Math.PI / 6)}`);
  assert.ok(near(c.bottom, 119) && near(c.top, 133));
});

test('a cut a little off square still shows the cut duct and its X; well off square, the duct is seen from its side', () => {
  const { job, model } = setup([MAINS[0]]);
  const cutAt = (deg) => { const t = Math.tan((deg * Math.PI) / 180); return { a: [120 - 60 * t, -60], b: [120 + 120 * t, 120], toward: [0, 60] }; };
  for (const deg of [0.5, 10, 25]) {
    const S = sectionItems(job, model, cutAt(deg), { standards: STD });
    const sa = S.items.find((it) => it.key === 'run:S-1' && it.cut);
    assert.ok(sa, `${deg} degrees off square: the main is cut`);
    assert.equal(sa.lines.filter((l) => l.cls === 'symbol').length, 2, `${deg}: its X`);
    // its silhouette runs back along it: wider than its section by the slant over the depth (24" + 120" x sin)
    const xs = sa.lines.filter((l) => l.cls === 'duct').flatMap((l) => pts(l).map((q) => q[0]));
    const wide = Math.max(...xs) - Math.min(...xs);
    assert.ok(wide >= 24 - 0.5 && wide <= 24 / Math.cos((deg * Math.PI) / 180) + 120 * Math.sin((deg * Math.PI) / 180) + 1, `${deg}: ${wide}`);
    assert.ok(S.texts.some((t) => t.t === '24x14'), `${deg}: its size`);
  }
  for (const deg of [45, 60]) {
    const S = sectionItems(job, model, cutAt(deg), { standards: STD });
    assert.ok(!S.items.some((it) => it.key === 'run:S-1' && it.cut), `${deg}: seen from its side, no X`);
    const st = S.items.filter((it) => it.key === 'run:S-1' && it.kind === 'straight');
    assert.ok(st.length && st.every((it) => it.lines.some((l) => l.cls === 'duct')), `${deg}: its walls`);
    assert.ok(S.texts.some((t) => t.t === '24x14') && S.cuts.length === 1, `${deg}: still its size and bottom`);
  }
});

test('the hangers: each rod in the slab a line up to the structure, a trapeze\'s member under its duct', () => {
  const STD2 = { ...STD, hangers: { ...STD.hangers } };
  const job = normalizeJob({ job: 'Hangers', z: { ceil: 9, joist: 12 }, runs: [{ id: 'M', sys: 'SA', pts: [[0, 0], [40, 0]], sizes: [[24, 12]], start: { k: 'cap' }, end: { k: 'cap' } }] }, { standards: STD2 });
  const model = buildModel(job, { standards: STD2 });
  const parts = hangerParts(job, model, layoutHangers(job, model, STD2), STD2);
  const trap = parts.find((p) => p.type === 'trapeze');
  assert.ok(trap, 'a trapeze on the 24x12 main');
  // along the main, 3 ft south of it, looking north: every hanger's near rod
  const S = sectionItems(job, model, { a: [-12, -36], b: [492, -36], toward: [240, -300] }, { standards: STD2, hangers: parts });
  const hangers = S.items.filter((it) => it.kind === 'hanger');
  assert.deepEqual([...new Set(hangers.map((it) => it.hanger))].sort(), parts.map((p) => p.id).sort(), 'every hanger');
  const H = hangers.filter((it) => it.hanger === trap.id);
  const rods = H.flatMap((it) => it.lines).filter((l) => l.pts.length === 4 && near(l.pts[0], l.pts[2]));
  assert.equal(rods.length, 2, 'its two rods (one each side of the duct, one behind the other)');
  for (const r of rods) assert.ok(near(Math.max(r.pts[1], r.pts[3]), trap.structure), 'up to the structure');
  assert.equal(new Set(H.filter((it) => it.lines[0].pts.length === 4).map((it) => it.z[1])).size, 2, 'each rod as near as it stands');
  // its member: an outline under the duct
  const member = H.flatMap((it) => it.lines).find((l) => l.pts.length > 4);
  assert.ok(member && span(pts(member), 1)[1] <= trap.bottom + 1e-6, 'under the duct');
  // the rod behind the duct is hidden by it where they cross (and so not drawn)
  const cv = planCurves(S.items, { box: S.box });
  assert.ok(cv.hidden.length > 0);
  // hangers off: none
  assert.equal(sectionItems(job, model, { a: [-12, -36], b: [492, -36], toward: [240, -300] }, { standards: STD2 }).items.filter((it) => it.kind === 'hanger').length, 0);
});

test('turnModel turns every point and way of the model\'s pieces and parts', () => {
  const { model } = setup();
  const F = sectionFrame(ACROSS);
  const T = turnModel(model, F);
  const isV = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number');
  const known = new Set([...TURN_POINTS, ...TURN_DIRS, 'path', 'inlets', 'ports', 'shoe', 'mount', 'rotDir']);
  for (const list of [model.pieces, model.parts]) {
    for (const p of list) for (const [k, v] of Object.entries(p)) if (isV(v) || (Array.isArray(v) && isV(v[0]))) assert.ok(known.has(k), `${p.kind}.${k} is turned`);
  }
  assert.equal(T.pieces.length, model.pieces.length);
  const s0 = model.pieces.findIndex((p) => p.kind === 'straight');
  assert.deepEqual(T.pieces[s0].a, F.X(model.pieces[s0].a));
  assert.ok(model.pieces[s0].a !== T.pieces[s0].a, 'the model itself is left as it is');
  // the plan of the model is drawn as before (no slab)
  assert.equal(planItems(model).length, planItems(model, {}).length);
});

test('the cut line on its plan: the letter at its ends, the arrows the way it looks; the view SECTION A-A at its scale', () => {
  const dw = newDrawing({ name: 'Shop', size: 'D', style: { scaleForm: 'arch' } });
  const sh = dw.sheets[0];
  const plan = { id: 'vp', type: 'plan', at: [10, 8], scale: 1 / 48, ref2: [180, 0] };
  const sec = { id: 'vs', type: 'ductsection', parent: 'vp', at: [20, 8], scale: 1 / 48, cut: { ...ACROSS, letter: nextLetter(dw), depth: SECTION_DEPTH }, label: null };
  sh.views.push(plan, sec);
  assert.equal(nextLetter(dw), 'B', 'the section\'s letter is taken');
  const data = { views: new Map([['vp', { plan: true, center: [180, 0], bbox: [0, -60, 360, 60], curves: {} }], ['vs', { dsec: true, center: [90, 130], bbox: [0, 96, 180, 180], curves: { visible: [[0, 120, 180, 120]] } }]]) };
  const out = buildSheet(dw, 0, data);
  const mark = out.marks.find((m) => m.id === 'vs:cut');
  assert.ok(mark, 'the cut line is on the plan');
  assert.equal(mark.kind, 'section');
  assert.equal(mark.label, 'A');
  // on the paper: the plan's x [120] at 1/4" is 10 + (120 - 180) / 48 in; it looks east: to the paper's right
  assert.ok(near(mark.a[0], 10 + (120 - 180) / 48) && near(mark.b[0], mark.a[0]));
  assert.deepEqual(mark.dir.map((v) => Math.round(v)), [1, 0]);
  const e = out.views.find((v) => v.id === 'vs');
  assert.equal(e.label, 'SECTION A-A');
  assert.equal(e.sublabel, 'SCALE 1/4" = 1\'-0"');
  assert.ok(Array.isArray(e.area), 'its frame on the paper (its label goes under it)');
});

test('the AI\'s section: a line and the way it looks, refused along the line, too short or too deep; its row', () => {
  const c = sectionCut({ a: [0, 0], b: [0, 240], look: 'east', letter: 'B' });
  assert.deepEqual(c.cut.toward, [-240, 120], 'looked from the west');
  assert.equal(c.cut.letter, 'B');
  assert.equal(c.cut.depth, SECTION_DEPTH);
  assert.deepEqual(sectionFrame(c.cut).look.map((v) => Math.round(v) + 0), [1, 0]);
  assert.equal(lookWords(sectionFrame(sectionCut({ a: [0, 0], b: [240, 0], look: 'left' }).cut).look), 'north');
  assert.match(sectionCut({ a: [0, 0], b: [0, 240], look: 'north' }).why, /runs along the line .* west or east/);
  assert.match(sectionCut({ a: [0, 0], b: [0, 6], look: 'east' }).why, /a foot long at least/);
  assert.match(sectionCut({ a: [0, 0], b: [0, 240], look: 'east', depth: 5000 }).why, /depth_in/);
  assert.match(sectionCut({ a: [0], b: [0, 240] }).why, /a_plan/);
  // Edit View / edit_view: the other way, deeper, no hangers, a new letter in its label too
  const v = { id: 'vs', type: 'ductsection', parent: 'vp', scale: 1 / 48, cut: { ...c.cut }, label: 'SECTION B-B' };
  sectionEdit(v, { flip: true, depth: 240, hangers: false, letter: 'C' });
  assert.deepEqual(sectionFrame(v.cut).look.map((v2) => Math.round(v2) + 0), [-1, 0]);
  assert.equal(v.cut.depth, 240);
  assert.equal(v.hangers, false);
  assert.equal(v.label, 'SECTION C-C');
  sectionEdit(v, { hangers: true });
  assert.equal(v.hangers, undefined);
  const row = viewRow({ views: [v] }, v, { cuts: [{ run: 'S-1', size: { shape: 'rect', w: 24, d: 14 }, top: 133, bottom: 119, mid: 120 }], heights: { ceiling: 108, structure: 168 } });
  assert.equal(row.type, 'ductsection');
  assert.equal(row.section.letter, 'C');
  assert.equal(row.section.looks, 'west');
  assert.equal(row.section.depth_in, 240);
  assert.equal(row.section.hangers, 'on');
  assert.deepEqual(row.cuts, [{ run: 'S-1', size: '24x14', top_in: 133, bottom_in: 119, at_section_in: 120 }]);
  assert.deepEqual(row.heights, { ceiling_in: 108, structure_in: 168 });
  assert.equal(row.scale, '1/4" = 1\'-0"');
});

test('sectionCuts reads each level straight crossing the line between its ends', () => {
  const { model } = setup();
  const F = sectionFrame(ACROSS);
  const cuts = sectionCuts(model, F);
  assert.deepEqual(cuts.map((c) => c.run), ['R-1', 'S-1']);
  // a line short of the mains cuts nothing
  assert.deepEqual(sectionCuts(model, sectionFrame({ a: [120, 100], b: [120, 200], toward: [60, 150] })), []);
});
