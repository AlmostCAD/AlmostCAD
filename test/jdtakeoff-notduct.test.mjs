// Engine 1.11 (0.42.0): double lines that pair like a duct but are not one - pipes drawn side by side in the duct's pen
// (a pipe's size or service on them, or one side dashed) and the boxes round a room's or a tag's name
// (src/jdtakeoff/engine/notduct.js) - and a device tag's letters as its system when no schedule line matches, with a
// tree split about evenly deciding nothing (systems.js). Made-up geometry only, at 1/8" = 1'-0" (9 points a foot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { wallsOf, pairWalls, stretchesOf } from '../src/jdtakeoff/engine/ducts.js';
import { pipeText, pipeLabelOf, oneSideDashed, closedBox, tagBoxOf, notDuct, notDuctFlags, cabinetsOf } from '../src/jdtakeoff/engine/notduct.js';
import { assignSystems, sysOfTag } from '../src/jdtakeoff/engine/systems.js';
import { classifyPage, LAYER_IDS } from '../src/jdtakeoff/engine/layers.js';
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';

const ppf = 9;
const seg = (x1, y1, x2, y2) => ({ x1, y1, x2, y2 });

// a stretch along x from (x0, y) to (x1, y), wIn wide, with its two walls given as pieces [[u0, u1], ...] (below, above)
function stretch(x0, x1, y, wIn, below = [[x0, x1]], above = [[x0, x1]], extra = {}) {
  const dPt = (wIn / 12) * ppf;
  const face = (u0, u1, rho) => ({ dir: [1, 0], nrm: [0, 1], rho, u0, u1 });
  const faces = [...below.map(([u0, u1]) => face(u0, u1, y - dPt / 2)), ...above.map(([u0, u1]) => face(u0, u1, y + dPt / 2))];
  return { a: [x0, y], b: [x1, y], dir: [1, 0], nrm: [0, 1], u0: x0, u1: x1, rho: y, theta: 0, wIn, dPt, size: null, bands: [{ faces, rungWalls: [] }], ...extra };
}
// a line of text the way the page's lines are (centre, box, size)
const text = (t, cx, cy, size = 4) => ({ t, cx, cy, x0: cx - t.length * size * 0.3, x1: cx + t.length * size * 0.3, y0: cy - size / 2, y1: cy + size / 2, size, ang: 0 });
const dashes = (x0, x1, len, gap) => { const out = []; for (let u = x0; u + len <= x1; u += len + gap) out.push([u, u + len]); return out; };

test('a pipe\'s label is its size and service, a fraction of an inch, or a service alone - never a duct size', () => {
  for (const t of ['1 1/2" HWS', '3/4" CHWR', '2" HWS', '1-1/2" CHWR', '1/2"', '3/4"', 'HWR', 'DTS', '4" CD', '1 1/2" Ø HWR']) assert.ok(pipeText(t), t);
  for (const t of ['12"x10" SA', '24x12', '12"Ø', '10" ROUND', '30" ROUND SA', 'RTU-1', 'K2', '2.14', 'S3', '150', '1/2" GYP. BD.', '3/4" PIPE SLEEVE', '3/16" = 1\'-0"', '2"', 'GAS', '']) assert.ok(!pipeText(t), t);
});

test('a double line with a pipe\'s label on it, beside it or at its leader\'s end is a pipe', () => {
  // a 6" double line (4.5 points) along y = 100
  const st = stretch(0, 90, 100, 6);
  assert.equal(pipeLabelOf(st, [{ l: text('3/4" CHWR', 45, 106), at: null }]), '3/4" CHWR', 'just beside it');
  assert.equal(pipeLabelOf(st, [{ l: text('1 1/2" HWS', 45, 100), at: null }]), '1 1/2" HWS', 'on it');
  assert.equal(pipeLabelOf(st, [{ l: text('1 1/2" HWS', 45, 130), at: [40, 101] }]), '1 1/2" HWS', 'its leader ends on it');
  assert.equal(pipeLabelOf(st, [{ l: text('1 1/2" HWS', 45, 130), at: [40, 120] }]), null, 'a leader ending elsewhere');
  assert.equal(pipeLabelOf(st, [{ l: text('1 1/2" HWS', 45, 125), at: null }]), null, 'too far off');
  assert.equal(pipeLabelOf(st, [{ l: text('2" HWS', 140, 100), at: null }]), null, 'past its end');
});

test('one side dashed and the other solid is two pipes; a duct\'s walls are drawn alike', () => {
  // a supply drawn solid with its return dashed beside it: 6-point dashes, 3-point gaps
  assert.ok(oneSideDashed(stretch(0, 90, 100, 8, [[0, 90]], dashes(0, 90, 6, 3))), 'solid below, dashed above');
  assert.ok(oneSideDashed(stretch(0, 90, 100, 8, dashes(0, 90, 6, 3), [[0, 90]])), 'dashed below, solid above');
  assert.ok(!oneSideDashed(stretch(0, 90, 100, 8)), 'both solid: a duct');
  assert.ok(!oneSideDashed(stretch(0, 90, 100, 8, dashes(0, 90, 6, 3), dashes(0, 90, 6, 3))), 'both dashed: a duct drawn hidden');
  // a wall broken by taps and crossings: pieces of all lengths are no dash pattern
  assert.ok(!oneSideDashed(stretch(0, 90, 100, 8, [[0, 90]], [[0, 12], [15, 17], [20, 45], [48, 55], [58, 90]])), 'a broken wall is not dashed');
  // three dashes are not enough to call a pattern
  assert.ok(!oneSideDashed(stretch(0, 30, 100, 8, [[0, 30]], dashes(0, 26, 6, 3))), 'too few dashes');
});

test('a short closed box with a room\'s or a tag\'s name inside is a tag\'s box, read from the drawn lines', () => {
  // a 2'-6" x 12" box (22.5 x 9 points) closed at both ends, "K2" inside
  const segs = [seg(0, 0, 22.5, 0), seg(0, 9, 22.5, 9), seg(0, 0, 0, 9), seg(22.5, 0, 22.5, 9)];
  const walls = wallsOf(segs);
  const bands = pairWalls(walls, { minPt: (3.5 / 12) * ppf, maxPt: (100 / 12) * ppf, segs });
  const st = stretchesOf(bands, { ptPerFt: ppf }).find((s) => Math.abs(Math.sin(s.theta)) < 0.01);
  assert.ok(st, 'the box\'s long sides pair like a 12" duct');
  assert.ok(closedBox(st), 'closed at both ends');
  assert.equal(tagBoxOf(st, [text('K2', 11, 4.5)], ppf), 'K2');
  assert.equal(tagBoxOf(st, [text('2.14', 11, 4.5)], ppf), '2.14');
  assert.equal(tagBoxOf(st, [text('B215A', 11, 4.5)], ppf), 'B215A');
  assert.equal(tagBoxOf(st, [text('12x10', 11, 4.5)], ppf), null, 'a duct size inside: a duct');
  assert.equal(tagBoxOf(st, [text('SUPPLY AIR', 11, 4.5)], ppf), null, 'words are no tag');
  assert.equal(tagBoxOf(st, [text('K2', 40, 4.5)], ppf), null, 'the name outside the box');
  // a unit's or a VAV box's tag inside: the unit's box or the box's casing, other rules' to read
  assert.equal(tagBoxOf(st, [text('EF-1', 11, 4.5)], ppf, (t) => t === 'EF-1'), null, 'an equipment tag');
  assert.equal(tagBoxOf(st, [text('EF1', 11, 4.5)], ppf, (t) => t === 'EF-1'), 'EF1', 'a name only like one');
  // open at one end: a duct's end with a tag beside it
  const open = stretchesOf(pairWalls(wallsOf(segs.slice(0, 3)), { minPt: (3.5 / 12) * ppf, maxPt: (100 / 12) * ppf, segs: segs.slice(0, 3) }), { ptPerFt: ppf }).find((s) => Math.abs(Math.sin(s.theta)) < 0.01);
  assert.ok(open && !closedBox(open), 'open at one end');
  assert.equal(tagBoxOf(open, [text('K2', 11, 4.5)], ppf), null);
});

test('a box longer than 5 ft or wider than 30" is no tag\'s box', () => {
  // a stretch along y = 100 closed by a line across it at each end
  const boxed = (x1, wIn) => {
    const st = stretch(0, x1, 100, wIn);
    st.bands[0].rungWalls = [0, x1].map((x) => ({ dir: [0, 1], nrm: [-1, 0], rho: -x, u0: 100 - st.dPt / 2, u1: 100 + st.dPt / 2 }));
    return st;
  };
  const ok = boxed(4 * ppf, 12);
  assert.ok(closedBox(ok));
  assert.equal(tagBoxOf(ok, [text('K2', 18, 100)], ppf), 'K2', '4 ft x 12"');
  assert.equal(tagBoxOf(boxed(6 * ppf, 12), [text('K2', 27, 100)], ppf), null, '6 ft long');
  assert.equal(tagBoxOf(boxed(4 * ppf, 36), [text('K2', 18, 100)], ppf), null, '36" wide');
  assert.ok(!closedBox(stretch(0, 36, 100, 12)), 'no lines across it: open');
});

test('notDuct leaves out pipes and tag boxes, never a stretch with a duct size, and keeps the order', () => {
  const duct = stretch(0, 90, 100, 12);
  const sized = { ...stretch(0, 90, 200, 6), size: { w: 6, d: 6, shape: 'rect' } };
  const pipe = stretch(0, 90, 300, 4.8);
  const dashed = stretch(0, 90, 400, 8, [[0, 90]], dashes(0, 90, 6, 3));
  const lbl = [{ l: text('3/4" HWR', 45, 204), at: null }, { l: text('1" CWS', 45, 304), at: null }];
  const { keep, out } = notDuct([duct, sized, pipe, dashed], { pipeLbls: lbl, lines: [], ptPerFt: ppf });
  assert.deepEqual(keep, [duct, sized], 'the duct and the sized one stay, in order');
  assert.deepEqual(out.map((x) => [x.kind, x.why, x.text]), [['pipe', 'label', '1" CWS'], ['pipe', 'dashed', '']]);
  assert.deepEqual(out[0].a, [0, 300]);
  assert.equal(out[0].wIn, 4.8);
});

test('the takeoff names what was left out, with the labels read as examples', () => {
  const x = (kind, why, text) => ({ kind, why, text, a: [0, 0], b: [9, 0], dPt: 4, wIn: 5 });
  assert.deepEqual(notDuctFlags([]), []);
  assert.deepEqual(notDuctFlags([x('pipe', 'label', '3/4" HWR'), x('pipe', 'label', '1" CWS'), x('pipe', 'label', '3/4" HWR')]), ['3 double lines with a pipe size or service (3/4" HWR, 1" CWS) on them left out: piping, not duct.']);
  assert.deepEqual(notDuctFlags([x('pipe', 'dashed', '')]), ['1 double line with one side dashed and the other solid left out: two pipes, not duct.']);
  assert.deepEqual(notDuctFlags([x('tag', 'box', 'K2')]), ['1 small box with a room or tag name (K2) inside left out: a tag, not duct.']);
  const many = ['K2', 'K3', 'K4', 'K5'].map((t) => x('tag', 'box', t));
  assert.deepEqual(notDuctFlags(many), ['4 small boxes with a room or tag name (K2, K3, K4, K5) inside left out: tags, not duct.']);
  assert.deepEqual(notDuctFlags([x('unit', 'cabinet', ''), x('unit', 'cabinet', '')]), ['2 closed boxes with no size, connected to nothing, left out: a unit or a cabinet (a unit ventilator, a fan coil) drawn in the duct\'s pen, not duct.']);
});

test('a device tag\'s letters give its system when no schedule line matches', () => {
  for (const t of ['S', 'S3', 'SD-1', 'SG2', 'SR', 'CD-3', 'LD1']) assert.equal(sysOfTag(t), 'SA', t);
  for (const t of ['R', 'R4', 'RG-1', 'RR', 'RD2']) assert.equal(sysOfTag(t), 'RA', t);
  for (const t of ['E', 'E1', 'EG-2', 'ER', 'EX1']) assert.equal(sysOfTag(t), 'EA', t);
  for (const t of ['T', 'T1', 'TG', 'TR-2']) assert.equal(sysOfTag(t), 'TA', t);
  // (round 7: a type mark with two numbers - S2-4 supply, E3-1 exhaust, R2-2 return grilles)
  for (const [t, s] of [['S2-4', 'SA'], ['S3-1', 'SA'], ['E3-1', 'EA'], ['R2-2', 'RA'], ['T2-1', 'TA']]) assert.equal(sysOfTag(t), s, t);
  for (const t of ['A', 'B', 'D', 'X', 'X1-1', 'S2-4-1', 'VAV-1', '', null, undefined]) assert.equal(sysOfTag(t), null, String(t));
});

let n = 0;
const run = (o = {}) => ({ id: `r${++n}`, sysL: null, sysC: null, startL: null, endL: null, raw: { stretches: [n * 10] }, lenFt: o.lenFt ?? 10, ...o });
const tapInto = (main) => ({ kind: 'tap', stretch: main.raw.stretches[0] });
const setUp = (runs, dev = new Map()) => {
  const runOfStretch = new Map();
  for (const r of runs) for (const s of r.raw.stretches) runOfStretch.set(s, r);
  return assignSystems(runs, { runOfStretch, devSys: (r) => dev.get(r) || null, vavLike: () => false });
};

test('a tag\'s letters are as strong as a schedule line: the run takes them, and a main that disagrees is flagged by the tag', () => {
  const r = run();
  setUp([r], new Map([[r, { sys: 'RA', how: 'tag', tag: 'R4' }]]));
  assert.equal(r.sys, 'RA');
  assert.equal(r.sysWhy.from, 'tag');
  assert.equal(r.sysStrong, 'RA');
  const main = run({ sysL: 'RA', lenFt: 60 });
  const branch = run();
  branch.startL = tapInto(main);
  setUp([main, branch], new Map([[branch, { sys: 'SA', how: 'tag', tag: 'S3' }]]));
  assert.equal(branch.sys, 'RA', 'the main still decides');
  assert.match(branch.sysFlags.join(' '), /its device's tag \(S3\) reads supply; it branches off \{main\}, return: check the tap/);
});

test('a tree split about evenly decides nothing: its runs keep what they have of their own, flagged', () => {
  // an unlabelled main with two return grilles and two supply diffusers (by their tags) on branches: 4 to 4
  const main = run({ lenFt: 50 });
  const kids = [run(), run(), run(), run()];
  for (const k of kids) k.startL = tapInto(main);
  const dev = new Map([[kids[0], { sys: 'RA', how: 'tag', tag: 'R1' }], [kids[1], { sys: 'RA', how: 'tag', tag: 'R1' }], [kids[2], { sys: 'SA', how: 'tag', tag: 'S1' }], [kids[3], { sys: 'SA', how: 'tag', tag: 'S1' }]]);
  setUp([main, ...kids], dev);
  assert.deepEqual(kids.map((k) => k.sys), ['RA', 'RA', 'SA', 'SA'], 'each branch keeps its own tag');
  assert.equal(main.sysWhy.from, 'default', 'the main takes no vote');
  assert.equal(main.sysStrong, null);
  assert.match(main.sysFlags.join(' '), /close call \(.+\); it is supply by default/);
  // a run in such a tree with only a neighbor's carried system, or only its device's symbol, keeps that, flagged
  const m3 = run({ lenFt: 50 });
  const k3 = [run(), run(), run({ sysC: 'RA' }), run()];
  for (const k of k3) k.startL = tapInto(m3);
  setUp([m3, ...k3], new Map([[k3[0], { sys: 'RA', how: 'tag', tag: 'R1' }], [k3[1], { sys: 'SA', how: 'tag', tag: 'S1' }], [k3[3], { sys: 'SA', how: 'symbol' }]]));
  assert.equal(k3[2].sys, 'RA');
  assert.match(k3[2].sysFlags.join(' '), /close call \(.+\); a neighbor carried return$/);
  assert.equal(k3[3].sys, 'SA');
  assert.match(k3[3].sysFlags.join(' '), /close call \(.+\); its device's symbol reads supply$/);
  // a clear majority still votes: 3 return to 1 supply
  const m2 = run({ lenFt: 50 });
  const k2 = [run(), run(), run(), run()];
  for (const k of k2) k.startL = tapInto(m2);
  setUp([m2, ...k2], new Map(k2.map((k, i) => [k, i < 3 ? { sys: 'RA', how: 'device' } : { sys: 'SA', how: 'symbol' }])));
  assert.equal(m2.sys, 'RA');
  assert.equal(m2.sysWhy.from, 'tree');
  assert.deepEqual(m2.sysFlags, []);
});

test('on the sheet\'s layers, a double line left out as a pipe is piping and a tag\'s box is a tag - not duct the engine missed', () => {
  const pg = { view: [0, 0, 600, 400], paths: [], segs: [], curves: [], glyphs: [], images: [] };
  const line = (x1, y1, x2, y2, w = 1.2) => { const pi = pg.paths.length; pg.paths.push({ s: pg.segs.length, n: 1, c0: 0, nc: 0, closed: false, paint: 's', w, color: '#000000', fill: null, dash: null, oc: null }); pg.segs.push({ x1, y1, x2, y2, p: pi }); return pi; };
  // a pipe pair along y = 300 (3 points apart), a tag's box at (500..522, 50..59) with K2 inside, a stray duct-pen line
  const p1 = line(100, 298.5, 400, 298.5), p2 = line(100, 301.5, 400, 301.5);
  const b1 = line(500, 50, 522, 50), b2 = line(500, 59, 522, 59), b3 = line(500, 50, 500, 59);
  const stray = line(100, 100, 400, 100);
  const words = [{ t: 'K2', cx: 511, cy: 54.5, x0: 509, x1: 513, y0: 53, y1: 56, size: 3, ang: 0, dx: 1, dy: 0, gi: [] }];
  const plan = { region: [0, 0, 600, 400], ptPerFt: 12, ductWidth: 1.2, devices: [], tags: [], labels: [], rooms: [], vavs: [], keyed: [], marks: [], equipment: [], vavPlaces: [],
    notDuct: [{ kind: 'pipe', why: 'label', text: '1" CWS', a: [100, 300], b: [400, 300], dPt: 3, wIn: 3 }, { kind: 'tag', why: 'box', text: 'K2', a: [500, 54.5], b: [522, 54.5], dPt: 9, wIn: 9 }] };
  const L = classifyPage({ n: 1, pg, words, lines: [], sheet: { views: [], titleBox: null, numberBox: null } }, { plans: [plan], designs: [{ runs: [] }] });
  assert.equal(LAYER_IDS[L.paths[p1]], 'pipe');
  assert.equal(LAYER_IDS[L.paths[p2]], 'pipe');
  for (const pi of [b1, b2, b3]) assert.equal(LAYER_IDS[L.paths[pi]], 'tag');
  assert.equal(LAYER_IDS[L.words[0]], 'tag');
  assert.equal(LAYER_IDS[L.paths[stray]], 'duct.unread', 'a duct-pen line near nothing is still the engine\'s miss');
});

test('grilles counted from their tags alone read the tag\'s letters the same way, when no schedule line says', () => {
  // two R4 grilles (TYP 2) and a Q7 whose symbols were not found; no air device schedule
  const tags = [{ letter: 'R4', cfm: 150, typ: 2, devices: [], flags: [], cx: 500, cy: 500, r: 8, leader: null }, { letter: 'Q7', cfm: 90, typ: 1, devices: [], flags: [], cx: 900, cy: 500, r: 8, leader: null }];
  const plan = { page: 1, sheet: 'M-101', view: { title: 'PLAN', scale: '1/4" = 1\'-0"', x0: 0, y0: 0, x1: 2000, y1: 2000 }, ptPerFt: 18, region: [0, 0, 2000, 2000], rooms: [], devices: [], tags, vavs: [], stretches: [], links: [], runs: [], marks: [], keyed: [], flags: [] };
  const R = { sheets: [{ n: 1, number: 'M-101', w: 2000, h: 2000, frame: { shown: [1, 0, 0, 1, 0, 0], rotate: 0 } }], airTypes: {}, takeoffSchedules: {}, schedules: [] };
  const d = designTakeoff(R, plan);
  assert.deepEqual(d.terminals.map((t) => [t.type, t.sys]), [['R4', 'RA'], ['R4', 'RA'], ['Q7', 'SA']]);
});

test('a weak supply run renamed by the grille counted from its tag at its end says so in its note', () => {
  const ppf = 9;
  const R12 = { shape: 'rect', w: 12, d: 10 };
  const st = (a, b) => ({ a, b, wIn: 12, dPt: 9, size: R12, sizeFrom: 'label' });
  const dev = (letter, cx, cy, diag) => ({ letter, cx, cy, x0: cx - 9, y0: cy - 9, x1: cx + 9, y1: cy + 9, cfm: 250, how: 'leader', flags: [], diag });
  // a main with three branches: one to a return grille, one to a supply diffuser (2 to 2: a close call), one ending
  // open a foot from an R4 grille whose symbol was not found
  const plan = {
    page: 2, sheet: 'M-101', view: { title: 'FLOOR PLAN', scale: '1/8" = 1\'-0"' }, ptPerFt: ppf, region: [0, 0, 2000, 2000], flags: [], rooms: [], vavs: [],
    stretches: [st([0, 300], [300, 300]), st([50, 300], [50, 380]), st([150, 300], [150, 380]), st([250, 300], [250, 380])],
    runs: [
      { stretches: [0], parts: [[0]], pts: [[0, 300], [300, 300]], sizes: [R12], start: { kind: 'cap' }, end: { kind: 'cap' } },
      { stretches: [1], parts: [[1]], pts: [[50, 300], [50, 380]], sizes: [R12], start: { kind: 'tap', stretch: 0 }, end: { kind: 'device', device: 0 } },
      { stretches: [2], parts: [[2]], pts: [[150, 300], [150, 380]], sizes: [R12], start: { kind: 'tap', stretch: 0 }, end: { kind: 'device', device: 1 } },
      { stretches: [3], parts: [[3]], pts: [[250, 300], [250, 380]], sizes: [R12], start: { kind: 'tap', stretch: 0 }, end: { kind: 'open' } },
    ],
    devices: [dev('D', 50, 390, 'one'), dev('B', 150, 390, 'x')],
    tags: [{ letter: 'R4', cfm: 150, typ: 1, devices: [], flags: [], cx: 250, cy: 380 + ppf, r: 8, leader: null }],
  };
  const air = { D: { service: 'RA', neckIn: null, faceIn: null }, B: { service: 'SA', neckIn: null, faceIn: null } };
  const d = designTakeoff({ airTypes: air, takeoffSchedules: {} }, plan, {});
  const renamed = d.runs.find((r) => r.end.k === 'drop' && r.end.grille === 'R4-1');
  assert.ok(renamed, 'the open end drops to the R4 grille');
  assert.equal(renamed.sys, 'RA');
  assert.equal(renamed.note, 'system: its device (R4-1, counted from its tag) is return');
  assert.equal(renamed.sys_from, 'tag', 'its system from the grille tag\'s letters');
  assert.ok(!d.runs.some((r) => '_sizeNote' in r), 'nothing kept for the build');
});

// round 7 (a school's corridor pipes): a pipe broken by its own labels, a size that only agrees by its depth, and a
// wide double line made with a pipe's line
test('a long pipe broken by its labels is still solid beside its dashed return', () => {
  // 80-point solid pieces with 12-point gaps where the labels are, along 400 points; the return dashed
  const solid = [[0, 80], [92, 172], [184, 264], [276, 356], [368, 400]];
  assert.ok(oneSideDashed(stretch(0, 400, 100, 7, solid, dashes(0, 400, 6, 3))), 'solid in pieces, dashed beside');
});

test('a size shown by its depth does not outweigh a pipe\'s label on the double line; one shown by its width does', () => {
  const lbl = [{ l: text('1 1/2" DTS', 200, 100), at: null }];
  const byDepth = stretch(0, 400, 100, 7, [[0, 400]], [[0, 400]], { size: { shape: 'rect', w: 27, d: 6 }, sizeByDepth: true });
  const byWidth = stretch(0, 400, 200, 7, [[0, 400]], [[0, 400]], { size: { shape: 'rect', w: 7, d: 6 } });
  const res = notDuct([byDepth, byWidth], { pipeLbls: lbl.concat([{ l: text('1 1/2" DTS', 200, 200), at: null }]), lines: [], ptPerFt: ppf });
  assert.deepEqual(res.keep, [byWidth]);
  assert.equal(res.out[0].why, 'label');
});

test('a wide unlabelled double line made with a pipe\'s line is left out; one round a unit\'s tag is the units\' rule\'s', () => {
  // the pipe pair along y = 100 (one solid line at 97.4, its dashed return at 102.6), and an 86" "duct" made with the
  // pipe's upper line and a wall 64.5 points above it
  const pipe = stretch(0, 400, 100, 7, [[0, 400]], dashes(0, 400, 6, 3));
  const up = pipe.bands[0].faces.find((f) => f.rho > 100);
  const wide = { ...stretch(150, 250, 134.85, 86), bands: [{ faces: [up, { dir: [1, 0], nrm: [0, 1], rho: 167.1, u0: 150, u1: 250 }], rungWalls: [] }] };
  let res = notDuct([pipe, wide], { pipeLbls: [], lines: [], ptPerFt: ppf });
  assert.deepEqual(res.keep, []);
  assert.deepEqual(res.out.map((o) => o.why), ['dashed', 'beside']);
  // with a unit's tag inside it, it is kept for leaveOutUnits (which takes it and what is drawn inside it out)
  res = notDuct([pipe, wide], { pipeLbls: [], lines: [text('ACCU-1', 200, 134)], ptPerFt: ppf, isEquipTag: (t) => t === 'ACCU-1' });
  assert.deepEqual(res.keep, [wide]);
});

test('a size label goes to the duct drawn its width before a closer double line drawn its depth', async () => {
  const { labelStretches } = await import('../src/jdtakeoff/engine/ducts.js');
  // an FCU's 27x6 duct (27" = 20.25 points wide) along y = 120, and a 7" pipe pair along y = 100; the label between,
  // 8 points off the pipes and 20 off the duct's centre line
  const duct = stretch(40, 120, 120, 27);
  const pipes = stretch(0, 400, 100, 7);
  const out = labelStretches([duct, pipes], [{ text: '27"x6"', x: 98, y: 108, ang: 0, size: 9.5, at: null }], { ptPerFt: ppf });
  assert.deepEqual(out[0].size, { shape: 'rect', w: 27, d: 6 });
  assert.equal(out[1].size, null);
  // with no duct drawn its width nearby, a neck drawn on its side still takes it (by its depth)
  const alone = labelStretches([stretch(0, 400, 100, 7)], [{ text: '27"x6"', x: 98, y: 108, ang: 0, size: 9.5, at: null }], { ptPerFt: ppf });
  assert.equal(alone[0].size.w, 27);
  assert.equal(alone[0].sizeByDepth, true);
});

test('a solid line whose dashed partner paired with it dash by dash is two pipes, not a row of short ducts', () => {
  // one solid face along y = 97.15 shared by six short stretches, each made with one 9-point dash above it
  const solid = { dir: [1, 0], nrm: [0, 1], rho: 97.15, u0: 0, u1: 108 };
  const row = [];
  for (let i = 0; i < 6; i++) {
    const u0 = i * 18, u1 = u0 + 9;
    const dash = { dir: [1, 0], nrm: [0, 1], rho: 102.85, u0, u1 };
    row.push({ ...stretch(u0, u1, 100, 7.6), bands: [{ faces: [solid, dash], rungWalls: [] }] });
  }
  const res = notDuct(row, { pipeLbls: [], lines: [], ptPerFt: ppf });
  assert.equal(res.keep.length, 0);
  assert.ok(res.out.every((o) => o.kind === 'pipe' && o.why === 'dashed'));
  // two of them alone are not enough to call it
  assert.equal(notDuct(row.slice(0, 2), { pipeLbls: [], lines: [], ptPerFt: ppf }).keep.length, 2);
});

test('a long closed box with no size that nothing links to is a cabinet; a duct, a short box or a linked one is not', () => {
  // closed by a line across it at each end, as a unit ventilator's cabinet is drawn
  const boxed = (x0, x1, y, wIn, extra = {}) => {
    const st = stretch(x0, x1, y, wIn, [[x0, x1]], [[x0, x1]], extra);
    st.bands[0].rungWalls = [x0, x1].map((x) => ({ dir: [0, 1], nrm: [-1, 0], rho: -x, u0: y - st.dPt / 2, u1: y + st.dPt / 2 }));
    return st;
  };
  const cab = boxed(0, 8 * ppf, 100, 12); // 8 ft x 12": a unit ventilator along a wall
  const linked = boxed(0, 8 * ppf, 200, 12); // the same box, but a duct taps it
  const capped = boxed(0, 8 * ppf, 300, 12); // the same box with only a cap and an open end read on it
  const short = boxed(0, 2 * ppf, 400, 12); // 2 ft: under 3 ft
  const sized = boxed(0, 8 * ppf, 500, 12, { size: { shape: 'rect', w: 12, d: 10 } }); // a duct size on it
  const byDepth = boxed(0, 8 * ppf, 600, 12, { size: { shape: 'rect', w: 27, d: 12 }, sizeByDepth: true }); // a size only by its depth
  const open = stretch(0, 8 * ppf, 700, 12); // no lines across its ends
  const st = [cab, linked, capped, short, sized, byDepth, open];
  const links = [
    { kind: 'tap', from: { s: 6 }, to: null, stretch: 1 },
    { kind: 'cap', from: { s: 2 }, to: null }, { kind: 'open', from: { s: 2 }, to: null },
  ];
  assert.deepEqual(cabinetsOf(st, links, ppf), [0, 2, 5]);
  assert.deepEqual(cabinetsOf(st, [...links, { kind: 'elbow', from: { s: 0 }, to: { s: 5 } }], ppf), [2], 'an elbow joins two of them: ducts');
  assert.deepEqual(cabinetsOf([{ ...cab, vav: 'V-1' }], [], ppf), [], 'a VAV box\'s duct');
});
