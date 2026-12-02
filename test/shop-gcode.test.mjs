import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGcode, contoursOf, arcPoints, analyzeProgram, stateAt, pointOnMove } from '../src/shop/gcode.js';

const TAU = Math.PI * 2;
const near = (a, b, tol = 1e-9, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a}`);
const nearPt = (p, q, tol = 1e-9, msg = '') => {
  near(p[0], q[0], tol, `${msg} x:`);
  near(p[1], q[1], tol, `${msg} y:`);
};
const chk = (a, id) => a.checks.find((c) => c.id === id);
const SHEET = { x: 0, y: 0, w: 120, h: 60 }; // the "60 x 120" sheet: 120 along X, 60 along Y

/** Join program lines; an item may be [label, text] to remember its (1-based) line number. */
function build(items) {
  const lines = [];
  const at = {};
  for (const it of items) {
    if (Array.isArray(it)) {
      at[it[0]] = lines.length + 1;
      lines.push(it[1]);
    } else lines.push(it);
  }
  return { text: `${lines.join('\n')}\n`, at };
}

// The compact production way: no spaces, 3 decimals, F225, holes first (CCW), then the outline (CW), separation cut, park.
const HEADER = ['G90', 'G70', 'F225'];
const HOLE = ['G00X3.000Y3.000', ['holePierce', 'M03'], ['holeCut', 'G03I1.000J0.000'], 'M05']; // 2" round hole, centre (4, 3)
const OUTLINE = [ // 10 x 6 with a 2 x 2 notch in the right side, clockwise
  'G00X0.000Y0.000', ['outPierce', 'M03'], 'G01X0.000Y6.000', 'G01X10.000Y6.000', 'G01X10.000Y4.000', 'G01X8.000Y4.000',
  'G01X8.000Y2.000', 'G01X10.000Y2.000', 'G01X10.000Y0.000', 'G01X0.000Y0.000', 'M05',
];
const SEP = ['G00X118.375Y0.000', ['sepPierce', 'M03'], ['sepCut', 'G01X118.375Y60.000'], 'M05'];
const PARK = ['G00X120.000Y0.000', ['end', 'M30']];
const OUTLINE_LEN = 6 + 10 + 2 + 2 + 2 + 2 + 2 + 10;

test('Compact program: moves, contours, parts, stats and the checks', () => {
  const { text, at } = build([...HEADER, ...HOLE, ...OUTLINE, ...SEP, ...PARK]);
  const p = parseGcode(text);
  assert.deepEqual(p.warnings, []);
  assert.equal(p.units, 'in');
  assert.equal(p.feedSet, true);
  assert.equal(p.dialect, 'compact');
  assert.equal(p.lines, text.split('\n').length - 1);
  const kinds = p.moves.filter((m) => m.type === 'move').map((m) => m.kind);
  assert.deepEqual(kinds, ['rapid', 'cut', 'rapid', ...Array(8).fill('cut'), 'rapid', 'cut', 'rapid']);
  assert.deepEqual(p.moves.map((m) => m.type).filter((t) => t !== 'move'), ['pierce', 'torchOff', 'pierce', 'torchOff', 'pierce', 'torchOff', 'end']);
  assert.equal(p.moves[p.moves.length - 1].line, at.end);
  // the full circle: one block, ends where it starts
  const circle = p.moves.find((m) => m.line === at.holeCut);
  assert.equal(circle.kind, 'cut');
  near(Math.abs(circle.arc.sweep), TAU, 1e-12);
  assert.equal(circle.arc.cw, false);
  near(circle.length, Math.PI * 2, 1e-6);
  nearPt(circle.from, [3, 3]);
  nearPt(circle.to, [3, 3]);
  nearPt([circle.arc.cx, circle.arc.cy], [4, 3]);
  near(circle.arc.r, 1);
  assert.equal(circle.feed, 225);
  assert.equal(circle.torch, true);
  const pierce = p.moves.find((m) => m.type === 'pierce' && m.line === at.holePierce);
  nearPt(pierce.at, [3, 3]);

  const a = analyzeProgram(p, { sheet: SHEET });
  // contours: the hole (CCW), the outline (CW), the open separation cut
  assert.equal(a.contours.length, 3);
  assert.deepEqual(a.contours.map((c) => c.closed), [true, true, false]);
  assert.deepEqual(a.contours.map((c) => c.dir), ['ccw', 'cw', null]);
  assert.deepEqual(a.contours.map((c) => c.id), [0, 1, 2]);
  near(a.contours[1].area, -(60 - 4), 1e-9);
  near(a.contours[1].length, OUTLINE_LEN, 1e-9);
  assert.equal(a.contours[1].firstLine, at.outPierce);
  assert.equal(a.contours[0].firstLine, at.holePierce);
  assert.equal(a.contours[0].lastLine, at.holeCut);
  assert.ok(a.contours[0].area > 3.1 && a.contours[0].area < Math.PI);
  assert.ok(a.contours[0].points.length >= 9);
  assert.deepEqual(a.contours[2].start, [118.375, 0]);
  assert.deepEqual(a.contours[2].end, [118.375, 60]);
  assert.deepEqual(a.contours[1].bbox, { minX: 0, minY: 0, maxX: 10, maxY: 6 });
  assert.deepEqual(a.parts, [{ outer: 1, holes: [0] }]);
  // stats
  const cutLength = TAU + OUTLINE_LEN + 60;
  near(a.stats.cutLength, cutLength, 1e-9);
  near(a.stats.rapidLength, 2 * Math.hypot(3, 3) + 118.375 + Math.hypot(1.625, 60), 1e-9);
  assert.equal(a.stats.travelLength, 0);
  assert.equal(a.stats.pierces, 3);
  assert.equal(a.stats.contours, 3);
  assert.equal(a.stats.parts, 1);
  assert.equal(a.stats.holes, 1);
  assert.equal(a.stats.open, 1);
  assert.deepEqual(a.stats.extents, { minX: 0, minY: 0, maxX: 118.375, maxY: 60 });
  near(a.stats.time.cut, (cutLength / 225) * 60, 1e-9);
  near(a.stats.time.rapid, (a.stats.rapidLength / 1000) * 60, 1e-9);
  near(a.stats.time.pierce, 1.5, 1e-12);
  assert.equal(a.stats.time.travel, 0);
  assert.equal(a.stats.time.dwell, 0);
  near(a.stats.time.total, a.stats.time.cut + a.stats.time.rapid + 1.5, 1e-9);
  // checks: all eleven, in order
  assert.deepEqual(a.checks.map((c) => c.id), ['reading', 'on-sheet', 'torch-rapid', 'holes-first', 'rapid-over-cut', 'open', 'double-cut', 'separation', 'lead-ins', 'feed', 'units']);
  assert.equal(chk(a, 'reading').sev, 'ok');
  assert.equal(chk(a, 'reading').title, 'Every line read');
  for (const c of a.checks) {
    assert.ok(['ok', 'info', 'warn', 'error'].includes(c.sev), c.id);
    assert.equal(typeof c.title, 'string');
    assert.equal(typeof c.text, 'string');
    assert.ok(Array.isArray(c.lines));
    assert.equal(typeof c.count, 'number');
  }
  assert.equal(chk(a, 'on-sheet').sev, 'ok');
  assert.equal(chk(a, 'on-sheet').title, 'Every cut is on the sheet');
  assert.equal(chk(a, 'torch-rapid').sev, 'ok');
  assert.equal(chk(a, 'holes-first').sev, 'ok');
  assert.equal(chk(a, 'holes-first').title, 'Holes cut before outlines');
  assert.equal(chk(a, 'rapid-over-cut').sev, 'ok');
  assert.equal(chk(a, 'open').sev, 'ok');
  assert.equal(chk(a, 'double-cut').sev, 'ok');
  const sep = chk(a, 'separation');
  assert.equal(sep.sev, 'info');
  assert.equal(sep.title, 'Separation cut at X=118.375');
  assert.equal(sep.count, 1);
  assert.deepEqual(sep.lines, [at.sepPierce]);
  nearPt(sep.at, [118.375, 30]);
  const lead = chk(a, 'lead-ins');
  assert.equal(lead.sev, 'info');
  assert.match(lead.title, /no lead-ins/);
  assert.equal(chk(a, 'feed').sev, 'ok');
  assert.equal(chk(a, 'feed').title, 'Feed F225 (in/min)');
  assert.equal(chk(a, 'units').sev, 'ok');
  assert.equal(chk(a, 'units').title, 'Inch program');
  // no sheet: the sheet check is only information
  const b = analyzeProgram(p, {});
  assert.equal(chk(b, 'on-sheet').sev, 'info');
  assert.match(chk(b, 'on-sheet').title, /No sheet size/);
  assert.equal(chk(b, 'separation').sev, 'info'); // full program height
  assert.equal(chk(b, 'separation').title, 'Separation cut at X=118.375');
});

test('holes-first: a hole cut after its outline warns with the hole line', () => {
  const { text, at } = build([...HEADER, ...OUTLINE, ...HOLE, ...SEP, ...PARK]);
  const a = analyzeProgram(parseGcode(text), { sheet: SHEET });
  assert.deepEqual(a.parts, [{ outer: 0, holes: [1] }]);
  const c = chk(a, 'holes-first');
  assert.equal(c.sev, 'warn');
  assert.equal(c.title, 'Hole cut after its part');
  assert.deepEqual(c.lines, [at.holePierce]);
  assert.equal(c.count, 1);
  assert.match(c.text, new RegExp(`^Line ${at.holePierce} cuts a hole after the part around it is already free`));
  nearPt(c.at, [3, 3]);
  // the same file with the hole first is fine
  const ok = analyzeProgram(parseGcode(build([...HEADER, ...HOLE, ...OUTLINE, ...PARK]).text), { sheet: SHEET });
  assert.equal(chk(ok, 'holes-first').sev, 'ok');
});

// Three small parts: C (left), A (middle, 10 x 6), B (a triangle on the right). The head goes C -> B across A.
const partC = ['G00X-10.000Y0.000', 'M03', 'G01X-10.000Y6.000', 'G01X-4.000Y6.000', 'G01X-4.000Y0.000', 'G01X-10.000Y0.000', 'M05'];
const partA = ['G00X0.000Y0.000', 'M03', 'G01X0.000Y6.000', 'G01X10.000Y6.000', 'G01X10.000Y0.000', 'G01X0.000Y0.000', 'M05'];
const partB = [['bPierce', 'G00X20.000Y3.000'], 'M03', 'G01X20.000Y6.000', 'G01X25.000Y6.000', 'G01X20.000Y3.000', 'M05'];

test('rapid-over-cut: a rapid across a part that is already cut free warns', () => {
  const { text, at } = build([...HEADER, ...partA, ...partC, ...partB, 'M30']);
  const a = analyzeProgram(parseGcode(text), {});
  const c = chk(a, 'rapid-over-cut');
  assert.equal(c.sev, 'warn');
  assert.equal(c.title, 'Rapid over a cut part');
  assert.equal(c.count, 1);
  assert.deepEqual(c.lines, [at.bPierce]); // the G00 from C's last point to B's pierce
  assert.equal(c.text.split(' moves the head')[0], `Line ${at.bPierce}`);   // the rapid's own line
  assert.match(c.text, /^Line \d+ moves the head over a part that is already cut free \(tip-up risk\)/);
  // the path (-10,0) -> (20,3) enters part A at x = 0 (y = 1) : the pin is in the middle of the stretch inside
  nearPt(c.at, [5, 1.5], 1e-9);
});

test('rapid-over-cut: a rapid that only leaves the part it just cut is fine', () => {
  const leave = analyzeProgram(parseGcode(build([...HEADER, ...partA, 'G00X-5.000Y-5.000', 'M30']).text), {});
  assert.equal(chk(leave, 'rapid-over-cut').sev, 'ok');
  assert.equal(chk(leave, 'rapid-over-cut').title, 'No rapids over cut parts');
  // it starts on the outline it just cut (within 0.05"), so that part is ignored even when the line grazes the inside
  const graze = analyzeProgram(parseGcode(build([...HEADER, ...partA, 'G00X12.000Y3.000', 'M30']).text), {});
  assert.equal(chk(graze, 'rapid-over-cut').sev, 'ok');
  // a part that is not cut free yet does not count: the same crossing before part A is cut
  const early = analyzeProgram(parseGcode(build([...HEADER, 'G00X-10.000Y3.000', 'G00X20.000Y3.000', ...partA, 'M30']).text), {});
  assert.equal(chk(early, 'rapid-over-cut').sev, 'ok');
  // the same crossing after part A is cut, from a point that is not on its outline, is flagged
  const late = analyzeProgram(parseGcode(build([...HEADER, ...partA, 'G00X-10.000Y3.000', 'G00X20.000Y3.000', 'M30']).text), {});
  assert.equal(chk(late, 'rapid-over-cut').sev, 'warn');
  // a travel (G01 torch off) across a free part is flagged like a rapid
  const travel = analyzeProgram(parseGcode(build([...HEADER, ...partA, 'G00X-3.000Y3.000', 'G01X8.000Y3.000', 'M30']).text), {});
  assert.equal(chk(travel, 'rapid-over-cut').sev, 'warn');
  assert.equal(chk(travel, 'rapid-over-cut').count, 1);
});

test('on-sheet: a cut beyond x=120 is an error at the right line', () => {
  const { text, at } = build([
    ...HEADER, 'G00X115.000Y0.000', 'M03', 'G01X115.000Y6.000', ['over1', 'G01X125.000Y6.000'], ['over2', 'G01X125.000Y0.000'], ['over3', 'G01X115.000Y0.000'], 'M05', 'G00X0.000Y0.000', 'M30',
  ]);
  const a = analyzeProgram(parseGcode(text), { sheet: SHEET });
  const c = chk(a, 'on-sheet');
  assert.equal(c.sev, 'error');
  assert.equal(c.title, 'Cuts run off the sheet');
  assert.equal(c.count, 3);
  assert.deepEqual(c.lines, [at.over1, at.over2, at.over3]);
  assert.equal(c.text.startsWith(`3 cuts leave the 60" x 120" sheet (first at line ${at.over1})`), true, c.text);
  nearPt(c.at, [125, 6]);
  // the park move at x=120 is a rapid with the torch off: not a cut, not checked; and a cut exactly on the edge is fine
  const edge = analyzeProgram(parseGcode(build([...HEADER, 'G00X119.000Y0.000', 'M03', 'G01X120.000Y0.000', 'G01X120.000Y60.000', 'M05', 'G00X130.000Y0.000', 'M30']).text), { sheet: SHEET });
  assert.equal(chk(edge, 'on-sheet').sev, 'ok');
  // a sheet that does not start at the origin
  const moved = analyzeProgram(parseGcode(build([...HEADER, 'G00X1.000Y1.000', 'M03', 'G01X5.000Y1.000', 'M05', 'M30']).text), { sheet: { x: 2, y: 0, w: 50, h: 30 } });
  assert.equal(chk(moved, 'on-sheet').sev, 'error');
  assert.equal(chk(moved, 'on-sheet').count, 1);
});

test('torch-rapid: G00 with the torch on is an error', () => {
  const { text, at } = build([...HEADER, 'G00X1.000Y1.000', 'M03', ['bad', 'G00X5.000Y1.000'], 'G01X5.000Y4.000', 'M05', 'M30']);
  const p = parseGcode(text);
  const rapid = p.moves.find((m) => m.line === at.bad);
  assert.equal(rapid.kind, 'rapid');
  assert.equal(rapid.torch, true);
  const a = analyzeProgram(p, { sheet: SHEET });
  const c = chk(a, 'torch-rapid');
  assert.equal(c.sev, 'error');
  assert.equal(c.title, 'Rapid with the torch on');
  assert.deepEqual(c.lines, [at.bad]);
  assert.equal(c.count, 1);
  nearPt(c.at, [1, 1]);
  // a rapid with the torch on is not counted as cut length
  near(a.stats.cutLength, 3, 1e-12);
  near(a.stats.rapidLength, Math.hypot(1, 1) + 4, 1e-12);
});

// The same three parts in both dialects: a 2" hole, a 10 x 6 outline with a rounded corner (R2), and a 270 degree "pac-man".
const COMPACT_ARCS = build([
  'G90', 'G70', 'F225',
  'G00X3.000Y3.000', 'M03', 'G03I1.000J0.000', 'M05',
  'G00X0.000Y0.000', 'M03', 'G01X0.000Y6.000', 'G01X8.000Y6.000', 'G02X10.000Y4.000I0.000J-2.000', 'G01X10.000Y0.000', 'G01X0.000Y0.000', 'M05',
  'G00X23.000Y3.000', 'M03', 'G02X20.000Y6.000I-3.000J0.000', 'G01X20.000Y3.000', 'G01X23.000Y3.000', 'M05',
  'G00X120.000Y0.000', 'M30',
]).text;
const POST_ARCS = build([
  'F325', 'G70', 'G90', 'G17',
  'G00 X3.0000 Y3.0000', 'M03', 'G03 X5.0000 Y3.0000 R1.0000', 'G03 X3.0000 Y3.0000 R1.0000', 'M05',
  'G00 X0.0000 Y0.0000', 'M03', 'G01 Y6.0000', 'G01 X8.0000', 'G02 X10.0000 Y4.0000 R2.0000', 'G01 Y0.0000', 'G01 X0.0000', 'M05',
  'G00 X23.0000 Y3.0000', 'M03', 'G02 X20.0000 Y6.0000 R-3.0000', 'G01 Y3.0000', 'G01 X23.0000', 'M05',
  'G00 X120.0000 Y0.0000', 'M30',
]).text;

test('Spaced post (spaces, 4 decimals, R arcs, modal axes) gives the same geometry as the compact I/J program', () => {
  const f = parseGcode(COMPACT_ARCS);
  const u = parseGcode(POST_ARCS);
  assert.equal(f.dialect, 'compact');
  assert.equal(u.dialect, 'cam');
  assert.deepEqual(u.warnings, []);
  assert.equal(u.feedSet, true);
  const cu = u.moves.find((m) => m.type === 'move' && m.kind === 'cut');
  assert.equal(cu.feed, 325);
  const af = analyzeProgram(f, { sheet: SHEET });
  const au = analyzeProgram(u, { sheet: SHEET });
  assert.equal(af.contours.length, 3);
  assert.equal(au.contours.length, 3);
  near(au.stats.cutLength, af.stats.cutLength, 1e-4);
  near(au.stats.rapidLength, af.stats.rapidLength, 1e-4);
  assert.equal(au.stats.pierces, af.stats.pierces);
  assert.deepEqual(au.parts, af.parts);
  for (let i = 0; i < 3; i++) {
    const cf = af.contours[i];
    const cu2 = au.contours[i];
    nearPt(cu2.start, cf.start, 1e-4, `contour ${i} start`);
    nearPt(cu2.end, cf.end, 1e-4, `contour ${i} end`);
    near(cu2.length, cf.length, 1e-4, `contour ${i} length`);
    near(cu2.bbox.minX, cf.bbox.minX, 1e-4);
    near(cu2.bbox.maxX, cf.bbox.maxX, 1e-4);
    near(cu2.bbox.minY, cf.bbox.minY, 1e-4);
    near(cu2.bbox.maxY, cf.bbox.maxY, 1e-4);
    assert.equal(cu2.closed, cf.closed);
    assert.equal(cu2.dir, cf.dir);
    near(cu2.area, cf.area, 1e-3, `contour ${i} area`);
  }
  // the negative R arc is the 270 degree one, clockwise, around (20, 3)
  const pac = u.moves.find((m) => m.type === 'move' && m.arc && m.arc.r === 3);
  assert.ok(pac, 'arc with r=3');
  near(pac.arc.sweep, -1.5 * Math.PI, 1e-9);
  assert.equal(pac.arc.cw, true);
  nearPt([pac.arc.cx, pac.arc.cy], [20, 3], 1e-9);
  nearPt(pac.to, [20, 6]);
  // the two 180 degree R arcs of the hole: a half circle each, centre (4, 3), counter-clockwise
  const halves = u.moves.filter((m) => m.type === 'move' && m.arc && m.arc.r === 1);
  assert.equal(halves.length, 2);
  for (const h of halves) {
    near(h.arc.sweep, Math.PI, 1e-9);
    nearPt([h.arc.cx, h.arc.cy], [4, 3], 1e-9);
  }
  near(halves[0].length + halves[1].length, Math.PI * 2, 1e-9);
  // the rounded corner: R2 clockwise quarter around (8, 4)
  const fillet = u.moves.find((m) => m.type === 'move' && m.arc && m.arc.r === 2);
  near(fillet.arc.sweep, -Math.PI / 2, 1e-9);
  nearPt([fillet.arc.cx, fillet.arc.cy], [8, 4], 1e-9);
  nearPt(fillet.from, [8, 6]);
  nearPt(fillet.to, [10, 4]);
  // the modal axes: "G01 Y6.0000" keeps X
  const up = u.moves.find((m) => m.type === 'move' && m.kind === 'cut' && m.to[1] === 6 && m.from[1] === 0);
  nearPt(up.from, [0, 0]);
  nearPt(up.to, [0, 6]);
});

test('R arcs: counter-clockwise short and long arcs match the I/J form; impossible ones warn', () => {
  // counter-clockwise quarter from (5,0) to (0,5) around the origin: R5 short, R-5 would be the long way (270 degrees)
  const short = parseGcode('G90 G70 F100\nG00 X5 Y0\nM03\nG03 X0 Y5 R5\nM05\n').moves.find((m) => m.arc);
  near(short.arc.sweep, Math.PI / 2, 1e-9);
  nearPt([short.arc.cx, short.arc.cy], [0, 0], 1e-9);
  const long = parseGcode('G90 G70 F100\nG00 X5 Y0\nM03\nG03 X0 Y5 R-5\nM05\n').moves.find((m) => m.arc);
  near(long.arc.sweep, 1.5 * Math.PI, 1e-9);
  nearPt([long.arc.cx, long.arc.cy], [5, 5], 1e-9);
  near(long.length, 5 * 1.5 * Math.PI, 1e-9);
  const ij = parseGcode('G90 G70 F100\nG00 X5 Y0\nM03\nG03 X0 Y5 I-5 J0\nM05\n').moves.find((m) => m.arc);
  near(ij.arc.sweep, short.arc.sweep, 1e-12);
  // an R arc that ends where it starts cannot be a full circle: warned and skipped
  const full = parseGcode('G90 G70 F100\nG00 X3 Y3\nM03\nG03 X3 Y3 R1\nM05\n');
  assert.equal(full.warnings.length, 1);
  assert.equal(full.warnings[0].line, 4);
  assert.equal(full.moves.filter((m) => m.type === 'move' && m.kind === 'cut').length, 0);
  // a radius a little short of half the chord reads as a half circle (rounded numbers), a wild one warns
  const rounded = parseGcode('G00 X0 Y0\nM03\nG02 X4.0001 Y0 R2\nM05\n');
  assert.deepEqual(rounded.warnings, []);
  near(rounded.moves.find((m) => m.arc).arc.sweep, -Math.PI, 1e-6);
  const wild = parseGcode('G00 X0 Y0\nM03\nG02 X10 Y0 R2\nM05\n');
  assert.equal(wild.warnings.length, 1);
});

test('I/J arc whose radius differs between start and end warns, uses the start radius and ends at the programmed point', () => {
  const p = parseGcode('G90 G70 F100\nG00X10.000Y0.000\nM03\nG02X0.000Y-10.050I-10.000J0.000\nM05\n');
  assert.equal(p.warnings.length, 1);
  assert.equal(p.warnings[0].line, 4);
  assert.match(p.warnings[0].text, /0\.050/);
  const m = p.moves.find((x) => x.arc);
  near(m.arc.r, 10, 1e-12);
  assert.deepEqual(m.to, [0, -10.05]);
  // within 0.01": no warning
  const ok = parseGcode('G90 G70 F100\nG00X10.000Y0.000\nM03\nG02X0.000Y-10.005I-10.000J0.000\nM05\n');
  assert.deepEqual(ok.warnings, []);
});

test('millimetre program is read in inches', () => {
  const p = parseGcode(build(['G21', 'G90', 'F5715', 'G00X25.400Y25.400', 'M03', 'G01X279.400Y25.400', 'G03X279.400Y25.400I-25.400J0.000', 'M05', 'M30']).text);
  assert.equal(p.units, 'mm');
  assert.deepEqual(p.warnings, []);
  const rapid = p.moves.find((m) => m.type === 'move' && m.kind === 'rapid');
  nearPt(rapid.to, [1, 1], 1e-9);
  const line = p.moves.find((m) => m.type === 'move' && m.kind === 'cut' && !m.arc);
  nearPt(line.to, [11, 1], 1e-9);
  near(line.length, 10, 1e-9);
  near(line.feed, 225, 1e-9);
  const circle = p.moves.find((m) => m.arc);
  near(circle.arc.r, 1, 1e-9);
  near(circle.length, TAU, 1e-9);
  nearPt([circle.arc.cx, circle.arc.cy], [10, 1], 1e-9);
  const a = analyzeProgram(p, {});
  assert.equal(chk(a, 'units').sev, 'info');
  assert.equal(chk(a, 'units').title, 'Millimetre program (G21/G71): read and shown in inches');
  near(a.stats.cutLength, 10 + TAU, 1e-9);
  assert.equal(chk(a, 'feed').title, 'Feed F225 (in/min)');
  // G71 is millimetres too, G70 / G20 inches
  assert.equal(parseGcode('G71\nG00X25.4Y0\n').units, 'mm');
  assert.equal(parseGcode('G20\nG00X1Y0\n').units, 'in');
  assert.equal(parseGcode('G00X1Y0\n').units, 'in');
});

test('syntax: N numbers, comments, % lines, lowercase, G90G70 on one line, modal X/Y, G91 incremental', () => {
  const src = [
    '%', // 1
    '(TEST PROGRAM (nested) one)', // 2
    'N10 G90 G70 ; absolute, inches', // 3
    'N20 f225', // 4
    'N30 g00 x1.000 y1.000', // 5
    'N40 m03 (torch on)', // 6
    'N50 g01 x11.000', // 7
    'N60 y6.000', // 8
    'N70 G91', // 9
    'N80 g01 x-10.000', // 10
    'N90 y-5.000', // 11
    'N100 g90g70', // 12
    'M05 ; torch off (G01 X99 is only a comment)', // 13
    'G00 X0 Y0', // 14
    'M30', // 15
    '%', // 16
  ].join('\r\n');
  const p = parseGcode(src);
  assert.deepEqual(p.warnings, []);
  assert.equal(p.lines, 16);
  assert.equal(p.feedSet, true);
  const mv = p.moves.filter((m) => m.type === 'move');
  assert.deepEqual(mv.map((m) => [m.kind, m.line]), [['rapid', 5], ['cut', 7], ['cut', 8], ['cut', 10], ['cut', 11], ['rapid', 14]]);
  assert.deepEqual(mv.map((m) => m.to), [[1, 1], [11, 1], [11, 6], [1, 6], [1, 1], [0, 0]]);
  assert.deepEqual(mv.map((m) => m.length), [Math.hypot(1, 1), 10, 5, 10, 5, Math.hypot(1, 1)]);
  assert.equal(p.moves.find((m) => m.type === 'pierce').line, 6);
  assert.deepEqual(p.moves.find((m) => m.type === 'pierce').at, [1, 1]);
  assert.equal(p.moves.find((m) => m.type === 'torchOff').line, 13);
  assert.equal(p.moves[p.moves.length - 1].type, 'end');
  assert.equal(p.moves[p.moves.length - 1].line, 15);
  const a = analyzeProgram(p, {});
  assert.equal(a.contours.length, 1);
  assert.equal(a.contours[0].closed, true);
  assert.equal(a.contours[0].dir, 'ccw');
  near(a.contours[0].area, 50, 1e-9);
  assert.equal(a.contours[0].firstLine, 6);
  assert.equal(a.contours[0].lastLine, 11);
});

test('syntax: M07 / M08, M02, G04 dwell, torch code options, Z words, planes and compensation', () => {
  const p = parseGcode('G90 G70 F100\nG00 X1 Y1 Z0.5\nM07\nG04 P1.5\nG01 X5 Y1 Z0\nM08\nM02\n');
  assert.deepEqual(p.warnings, []);
  assert.deepEqual(p.moves.map((m) => m.type), ['move', 'pierce', 'dwell', 'move', 'torchOff', 'end']);
  assert.equal(p.moves[2].seconds, 1.5);
  assert.equal(p.moves[3].kind, 'cut');
  assert.equal(p.moves[5].line, 7);
  assert.equal(parseGcode('G04 X2\n').moves[0].seconds, 2);
  // own torch codes
  const own = parseGcode('G00 X1 Y1\nM10\nG01 X5 Y1\nM11\n', { torchOn: ['M10'], torchOff: ['M11'] });
  assert.deepEqual(own.warnings, []);
  assert.deepEqual(own.moves.map((m) => m.type), ['move', 'pierce', 'move', 'torchOff']);
  assert.equal(own.moves[2].kind, 'cut');
  // M04 turns the torch on too; M3 means M03
  assert.equal(parseGcode('M4\nG01 X1\n').moves[0].type, 'pierce');
  assert.equal(parseGcode('M3\nG01 X1\n').moves[0].type, 'pierce');
  // planes and cutter compensation are warned, once each, and the path is still read
  const q = parseGcode('G18\nG41 D1\nG00 X1 Y1\nG42\nG41\nG19\nG17\nG40\nG01 X3 Y1\n');
  assert.deepEqual(q.warnings.map((w) => w.line), [1, 2, 4, 6]);
  assert.match(q.warnings[0].text, /G18/);
  assert.match(q.warnings[1].text, /G41/);
  assert.match(q.warnings[2].text, /G42/);
  assert.match(q.warnings[3].text, /G19/);
  assert.equal(q.moves.filter((m) => m.type === 'move').length, 2);
  // the torch still on at the end gets a torchOff and a warning
  const left = parseGcode('G00 X1 Y1\nM03\nG01 X5 Y1\nM30\n');
  assert.equal(left.warnings.length, 1);
  assert.deepEqual(left.moves.map((m) => m.type), ['move', 'pierce', 'move', 'torchOff', 'end']);
  // G90.1 absolute arc centres
  const abs = parseGcode('G90.1\nG00 X5 Y0\nM03\nG03 X0 Y5 I0 J0\nM05\n');
  assert.deepEqual(abs.warnings, []);
  const arc = abs.moves.find((m) => m.arc);
  near(arc.arc.sweep, Math.PI / 2, 1e-12);
  nearPt([arc.arc.cx, arc.arc.cy], [0, 0]);
});

test('unknown words warn once each and parsing goes on; text after M30 warns once', () => {
  const src = ['G90 G70 F100', 'Q5', 'G00 X1 Y1 Q5', 'Q6', 'M03', 'G01 X5 Y1', 'M99', 'M05', 'M30', '%', '(after the end)', 'G01 X7 Y7', 'G01 X8 Y8', ''].join('\n');
  const p = parseGcode(src);
  assert.equal(p.warnings.length, 4);
  assert.deepEqual(p.warnings.map((w) => w.line), [2, 4, 7, 12]);
  assert.match(p.warnings[0].text, /Q5/);
  assert.match(p.warnings[1].text, /Q6/);
  assert.match(p.warnings[2].text, /M99/);
  assert.match(p.warnings[3].text, /after the end/i);
  assert.equal(p.moves.filter((m) => m.type === 'move').length, 2);
  assert.equal(p.moves[p.moves.length - 1].type, 'end');
  // garbage is a warning, not a throw
  assert.doesNotThrow(() => parseGcode('#1 = 5\nG01 X[1+2]\n??\nG1 X\n'));
  const junk = parseGcode('#1 = 5\nG01 X[1+2]\n');
  assert.ok(junk.warnings.length >= 1);
  assert.deepEqual(parseGcode('').moves, []);
  assert.equal(parseGcode('').lines, 0);
  assert.deepEqual(parseGcode(null).moves, []);
  // a G92 or work offset is not read as a move
  const g = parseGcode('G92 X5 Y5\nG00 X1 Y1\n');
  assert.equal(g.moves.length, 1);
  assert.equal(g.warnings.length, 1);
  assert.match(g.warnings[0].text, /G92/);
  // a move before any G00 / G01 is read as a rapid, once
  const bare = parseGcode('X5 Y5\nX6 Y6\n');
  assert.equal(bare.moves[0].kind, 'rapid');
  assert.equal(bare.warnings.length, 1);
});

test('reading: what the reader could not use is a check of its own; a file with no move is an error', () => {
  // the unknown words and the text after M30: a warning that names the lines, pinned where the first one is
  const src = ['G90 G70 F100', 'Q5', 'G00 X1 Y1 Q5', 'Q6', 'M03', 'G01 X5 Y1', 'M99', 'M05', 'M30', '%', '(after the end)', 'G01 X7 Y7', ''].join('\n');
  const a = analyzeProgram(parseGcode(src), {});
  const r = chk(a, 'reading');
  assert.equal(r.sev, 'warn');
  assert.equal(r.title, '4 notes on reading the program');
  assert.deepEqual(r.lines, [2, 4, 7, 12]);
  assert.equal(r.count, 4);
  assert.equal(r.text, 'Line 2: Unknown word Q5: ignored; line 4: Unknown word Q6: ignored; line 7: Unknown word M99: ignored; line 12: Text after the end of the program (M30) was not read.');
  // one note: the title is the note itself; cutter compensation only informs
  const comp = analyzeProgram(parseGcode('G90 G70 F100\nG41\nG00 X1 Y1\nM03\nG01 X5 Y1\nM05\nM30\n'), {});
  assert.equal(chk(comp, 'reading').sev, 'info');
  assert.equal(chk(comp, 'reading').title, 'Line 2: G41 cutter compensation is not applied: the path is drawn as programmed');
  // text that is not G-code, a comment alone, nothing at all: no move to play is an error, with what was not read
  const hello = analyzeProgram(parseGcode('hello world'), {});
  assert.equal(chk(hello, 'reading').sev, 'error');
  assert.equal(chk(hello, 'reading').title, 'No moves: nothing to cut');
  assert.match(chk(hello, 'reading').text, /is it a cutting program\? Line 1: Could not read "(HELLO WORLD|ELLO WORLD)/);
  for (const t of ['(just a comment)', '', '{"a": 1}']) assert.equal(chk(analyzeProgram(parseGcode(t), {}), 'reading').sev, 'error', JSON.stringify(t));
});

test('no F word: feed warns, times are null, the timeline is nominal; an override gives times', () => {
  const src = build(['G90', 'G70', 'G00X0.000Y0.000', 'M03', 'G01X10.000Y0.000', 'M05', 'G00X0.000Y5.000', 'M30']).text;
  const p = parseGcode(src);
  assert.equal(p.feedSet, false);
  assert.equal(p.moves.find((m) => m.kind === 'cut').feed, 0);
  const a = analyzeProgram(p, { sheet: SHEET });
  const f = chk(a, 'feed');
  assert.equal(f.sev, 'warn');
  assert.equal(f.title, 'No feed rate');
  assert.equal(f.text, 'The file sets no F word: times are not known. Enter a feed in the check to get times.');
  assert.equal(a.stats.time.total, null);
  assert.equal(a.stats.time.cut, null);
  assert.equal(a.stats.time.travel, 0); // no travel moves at all: nothing unknown
  near(a.stats.time.rapid, (Math.hypot(10, 5) / 1000) * 60, 1e-12); // the first G00 does not move
  assert.equal(a.timeline.nominal, true);
  // nominal 100 in/min: the 10" cut takes 6 s, the pierce 0.5 s, the rapid 11.18" at 1000 in/min
  const cutEntry = a.timeline.find((e) => p.moves[e.i].kind === 'cut');
  near(cutEntry.t1 - cutEntry.t0, 6, 1e-12);
  // with a feed given: times are known and the timeline is real
  const b = analyzeProgram(p, { sheet: SHEET, feed: 200 });
  near(b.stats.time.cut, 3, 1e-12);
  assert.ok(b.stats.time.total > 3);
  assert.equal(b.timeline.nominal, false);
  assert.equal(chk(b, 'feed').sev, 'ok');
  assert.equal(chk(b, 'feed').title, 'Feed F200 (in/min)');
  // an F word that comes after a cut: warn with that line
  const late = analyzeProgram(parseGcode('G00 X0 Y0\nM03\nG01 X5 Y0\nF150\nG01 X5 Y5\nM05\n'), {});
  assert.equal(chk(late, 'feed').sev, 'warn');
  assert.match(chk(late, 'feed').text, /^Line 3 cuts before/);
  assert.equal(late.stats.time.total, null);
  // two feeds in one file are both named
  const two = analyzeProgram(parseGcode('F100\nG00 X0 Y0\nM03\nG01 X5 Y0\nF150\nG01 X5 Y5\nM05\n'), {});
  assert.equal(chk(two, 'feed').title, 'Feeds F100, F150 (in/min)');
  near(two.stats.time.cut, (5 / 100) * 60 + (5 / 150) * 60, 1e-12);
  // rapid speed and pierce time options
  const c = analyzeProgram(parseGcode('F100\nG00 X10 Y0\nM03\nG01 X10 Y10\nM05\nG04 P2\n'), { rapidSpeed: 600, pierceTime: 1.25 });
  near(c.stats.time.rapid, 1, 1e-12);
  near(c.stats.time.pierce, 1.25, 1e-12);
  near(c.stats.time.cut, 6, 1e-12);
  near(c.stats.time.dwell, 2, 1e-12);
  near(c.stats.time.total, 1 + 1.25 + 6 + 2, 1e-12);
});

test('stateAt: start, mid-cut, during a pierce, in a dwell, after the end', () => {
  const p = parseGcode('G90 G70 F120\nG00 X10 Y0\nM03\nG01 X10 Y10\nM05\nG00 X0 Y0\nM30\n');
  const a = analyzeProgram(p, { rapidSpeed: 600, pierceTime: 0.5 });
  // entries: rapid 0-1 s, pierce 1-1.5, cut 1.5-6.5 (10" at 120 in/min = 5 s), rapid 6.5-7.914
  assert.deepEqual(a.timeline.map((e) => e.i), [0, 1, 2, 4]);
  near(a.timeline[0].t1, 1, 1e-12);
  near(a.timeline[2].t1, 6.5, 1e-12);
  near(a.timeline.total, 6.5 + Math.hypot(10, 10) / 10, 1e-12);
  const s0 = stateAt(a, 0);
  nearPt(s0.pos, [0, 0]);
  assert.equal(s0.torch, false);
  assert.equal(s0.i, 0);
  assert.equal(s0.frac, 0);
  assert.equal(s0.doneCount, 0);
  const s1 = stateAt(a, 0.5);
  nearPt(s1.pos, [5, 0]);
  near(s1.frac, 0.5, 1e-12);
  const sp = stateAt(a, 1.2); // pierce
  nearPt(sp.pos, [10, 0]);
  assert.equal(sp.torch, true);
  assert.equal(sp.i, 1);
  near(sp.frac, 0.4, 1e-12);
  assert.equal(sp.doneCount, 1);
  const sc = stateAt(a, 4); // mid-way through the cut
  nearPt(sc.pos, [10, 5], 1e-9);
  assert.equal(sc.torch, true);
  assert.equal(sc.i, 2);
  near(sc.frac, 0.5, 1e-12);
  assert.equal(sc.doneCount, 2);
  const sr = stateAt(a, 7);
  assert.equal(sr.torch, false);
  assert.equal(sr.i, 4);
  assert.equal(sr.doneCount, 3);
  assert.ok(sr.pos[0] < 10 && sr.pos[1] < 10);
  const end = stateAt(a, 1000);
  nearPt(end.pos, [0, 0]);
  assert.equal(end.torch, false);
  assert.equal(end.doneCount, a.timeline.length);
  assert.equal(end.frac, 1);
  assert.equal(end.i, 4);
  nearPt(stateAt(a, -5).pos, [0, 0]);
  assert.equal(stateAt(a, NaN).doneCount, 0);
  // a boundary belongs to the next entry
  assert.equal(stateAt(a, 1).i, 1);
  assert.equal(stateAt(a, 1).doneCount, 1);
  // a dwell after the pierce: the machine holds still with the torch on
  const d = analyzeProgram(parseGcode('F60\nG00 X4 Y3\nM03\nG04 P2\nG01 X4 Y8\nM05\nM30\n'), { rapidSpeed: 300, pierceTime: 0.5 });
  const sd = stateAt(d, 1 + 0.5 + 1); // rapid 1 s, pierce .5 s, then 1 s into the 2 s dwell
  nearPt(sd.pos, [4, 3]);
  assert.equal(sd.torch, true);
  near(sd.frac, 0.5, 1e-12);
  assert.equal(d.moves[sd.i].type, 'dwell');
  // an empty program
  const none = stateAt(analyzeProgram(parseGcode(''), {}), 3);
  assert.deepEqual(none, { pos: [0, 0], torch: false, i: -1, frac: 0, doneCount: 0 });
});

test('pointOnMove: a line, and a clockwise quarter circle', () => {
  const p = parseGcode('F100\nG00 X0 Y0\nM03\nG01 X10 Y5\nM05\nG00 X1 Y0\nM03\nG02 X0 Y-1 I-1 J0\nM05\n');
  const line = p.moves.find((m) => m.type === 'move' && m.kind === 'cut' && !m.arc);
  nearPt(pointOnMove(line, 0), [0, 0]);
  nearPt(pointOnMove(line, 0.25), [2.5, 1.25]);
  nearPt(pointOnMove(line, 1), [10, 5]);
  nearPt(pointOnMove(line, 2), [10, 5]); // clamped
  nearPt(pointOnMove(line, -1), [0, 0]);
  const arc = p.moves.find((m) => m.arc);
  assert.equal(arc.arc.cw, true);
  near(arc.arc.sweep, -Math.PI / 2, 1e-12);
  nearPt(pointOnMove(arc, 0), [1, 0]);
  nearPt(pointOnMove(arc, 0.5), [Math.SQRT1_2, -Math.SQRT1_2], 1e-9);
  nearPt(pointOnMove(arc, 1), [0, -1], 1e-9);
  nearPt(pointOnMove(arc, 1 / 3), [Math.cos(-Math.PI / 6), Math.sin(-Math.PI / 6)], 1e-9);
  // a full circle starts and ends at the same point and passes the opposite side at 0.5
  const c = parseGcode('G00 X3 Y3\nM03\nG03 I1 J0\nM05\n').moves.find((m) => m.arc);
  nearPt(pointOnMove(c, 0.5), [5, 3], 1e-9);
  nearPt(pointOnMove(c, 0.25), [4, 2], 1e-9); // counter-clockwise from the west: next is the south
});

test('arcPoints: chord error within tolerance, both ends, at least 8 segments for a circle', () => {
  const circle = parseGcode('G00 X0 Y0\nM03\nG03 I0.01 J0\nM05\n').moves.find((m) => m.arc);
  assert.ok(arcPoints(circle.from, circle.arc).length >= 9, 'tiny circle still has 8 segments');
  const big = parseGcode('G00 X30 Y0\nM03\nG03 X-30 Y0 I-30 J0\nM05\n').moves.find((m) => m.arc);
  const pts = arcPoints(big.from, big.arc, 0.005);
  nearPt(pts[0], [30, 0]);
  nearPt(pts[pts.length - 1], [-30, 0], 1e-9);
  for (let i = 0; i + 1 < pts.length; i++) {
    const mid = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2];
    const sag = 30 - Math.hypot(mid[0], mid[1]);
    assert.ok(sag <= 0.005 + 1e-9, `chord error ${sag}`);
    near(Math.hypot(pts[i][0], pts[i][1]), 30, 1e-9);
  }
  assert.ok(pts.length > 20);
  // a finer tolerance gives more points
  assert.ok(arcPoints(big.from, big.arc, 0.0005).length > pts.length);
});

test('open: a cut that does not close warns with the gap in the text', () => {
  const { text, at } = build(['F225', 'G00X0.000Y0.000', ['pierce', 'M03'], 'G01X0.000Y5.000', 'G01X10.000Y5.000', 'G01X10.000Y0.000', 'G01X0.420Y0.000', 'M05', 'M30']);
  const a = analyzeProgram(parseGcode(text), { sheet: SHEET });
  const c = chk(a, 'open');
  assert.equal(c.sev, 'warn');
  assert.equal(c.title, 'Cut does not close');
  assert.equal(c.text.startsWith(`The cut at line ${at.pierce} ends 0.42" from where it started`), true, c.text);
  assert.deepEqual(c.lines, [at.pierce]);
  assert.equal(c.count, 1);
  nearPt(c.at, [0.42, 0]);
  assert.equal(a.stats.open, 1);
  assert.equal(a.contours[0].closed, false);
  assert.equal(a.contours[0].dir, null);
  assert.deepEqual(a.parts, []);
  assert.equal(chk(a, 'separation').title, 'No separation cut');
  assert.equal(chk(a, 'separation').sev, 'ok');
  // within 0.01" it counts as closed
  const closed = analyzeProgram(parseGcode(build(['F225', 'G00X0Y0', 'M03', 'G01X0Y5', 'G01X10Y5', 'G01X10Y0', 'G01X0.005Y0', 'M05', 'M30']).text), {});
  assert.equal(closed.contours[0].closed, true);
  assert.equal(chk(closed, 'open').sev, 'ok');
  // a full-height straight cut to the right of the parts is a separation cut, not an open cut; to their left it is open
  const part = ['G00X20.000Y0.000', 'M03', 'G01X20.000Y6.000', 'G01X30.000Y6.000', 'G01X30.000Y0.000', 'G01X20.000Y0.000', 'M05'];
  const right = analyzeProgram(parseGcode(build(['F225', ...part, 'G00X50.000Y0.000', 'M03', 'G01X50.000Y59.700', 'M05', 'M30']).text), { sheet: SHEET });
  assert.equal(chk(right, 'separation').title, 'Separation cut at X=50.000');
  assert.equal(chk(right, 'open').sev, 'ok');
  const left = analyzeProgram(parseGcode(build(['F225', ...part, 'G00X5.000Y0.000', 'M03', 'G01X5.000Y60.000', 'M05', 'M30']).text), { sheet: SHEET });
  assert.equal(chk(left, 'separation').title, 'No separation cut');
  assert.equal(chk(left, 'open').sev, 'warn');
  // a vertical cut that is too short for the sheet is an open cut as well
  const short = analyzeProgram(parseGcode(build(['F225', ...part, 'G00X50.000Y0.000', 'M03', 'G01X50.000Y40.000', 'M05', 'M30']).text), { sheet: SHEET });
  assert.equal(chk(short, 'separation').sev, 'ok');
  assert.equal(chk(short, 'open').sev, 'warn');
});

test('rapid-over-cut on concave outlines: the notch of an L is outside the material, its arm is not', () => {
  // an L: 10 x 10 with the 6 x 6 corner x > 4, y > 4 missing; clockwise
  const L = ['F225', 'G00X0.000Y0.000', 'M03', 'G01X0.000Y10.000', 'G01X4.000Y10.000', 'G01X4.000Y4.000', 'G01X10.000Y4.000', 'G01X10.000Y0.000', 'G01X0.000Y0.000', 'M05'];
  // out of the corner, then across the notch (x 12 -> 5 at y = 8 never touches the L)
  const notch = analyzeProgram(parseGcode(build([...L, 'G00X12.000Y8.000', 'G00X5.000Y8.000', 'M30']).text), {});
  assert.equal(notch.contours[0].dir, 'cw');
  near(notch.contours[0].area, -64, 1e-9);
  assert.equal(chk(notch, 'rapid-over-cut').sev, 'ok');
  // the same rapid ending at x = 2 runs 2" through the arm of the L
  const { text, at } = build([...L, 'G00X12.000Y8.000', ['arm', 'G00X2.000Y8.000'], 'M30']);
  const arm = analyzeProgram(parseGcode(text), {});
  const c = chk(arm, 'rapid-over-cut');
  assert.equal(c.sev, 'warn');
  assert.deepEqual(c.lines, [at.arm]);
  assert.equal(c.count, 1);
  nearPt(c.at, [3, 8], 1e-9);
  // across both arms and the notch in one go: y = 2 from x = 12 to x = -2 runs 10" inside (the foot is full width)
  const through = analyzeProgram(parseGcode(build([...L, 'G00X12.000Y2.000', 'G00X-2.000Y2.000', 'M30']).text), {});
  assert.equal(chk(through, 'rapid-over-cut').sev, 'warn');
  // a rapid that dips just 0.2" into the L is under the 0.25" limit
  const dip = analyzeProgram(parseGcode(build([...L, 'G00X12.000Y8.000', 'G00X3.800Y8.000', 'M30']).text), {});
  assert.equal(chk(dip, 'rapid-over-cut').sev, 'ok');
});

test('rapid-over-cut on an elbow cheek made of arcs: the hollow is outside the material', () => {
  // quarter ring between R4 and R10 around the origin, counter-clockwise, ends where it starts at (4, 0)
  const ring = ['F225', 'G00X4.000Y0.000', 'M03', 'G01X10.000Y0.000', 'G03X0.000Y10.000I-10.000J0.000', 'G01X0.000Y4.000', 'G02X4.000Y0.000I0.000J-4.000', 'M05'];
  const hollow = analyzeProgram(parseGcode(build([...ring, 'G00X1.000Y1.000', 'G00X2.500Y2.500', 'M30']).text), {});
  const c0 = hollow.contours[0];
  assert.equal(c0.closed, true);
  assert.equal(c0.dir, 'ccw');
  near(c0.area, (Math.PI / 4) * (100 - 16), 0.1);
  assert.deepEqual(c0.bbox, { minX: 0, minY: 0, maxX: 10, maxY: 10 });
  near(c0.length, 6 + 5 * Math.PI + 6 + 2 * Math.PI, 1e-9);
  assert.equal(chk(hollow, 'rapid-over-cut').sev, 'ok');
  // out through the ring: from (1, 1) to (7, 7) runs from R4 to R9.9 inside the material
  const { text, at } = build([...ring, 'G00X1.000Y1.000', ['out', 'G00X7.000Y7.000'], 'M30']);
  const out = analyzeProgram(parseGcode(text), {});
  const c = chk(out, 'rapid-over-cut');
  assert.equal(c.sev, 'warn');
  assert.deepEqual(c.lines, [at.out]);
  const r = Math.hypot(...c.at);
  assert.ok(Math.abs(c.at[0] - c.at[1]) < 1e-9);
  assert.ok(r > 6.8 && r < 7.1, `pin at radius ${r}`);
});

test('double-cut: the same line, or the same circle, cut twice', () => {
  const twice = build(['F225', 'G00X0.000Y0.000', ['first', 'M03'], 'G01X10.000Y0.000', 'M05', 'G00X0.000Y0.000', 'M03', ['again', 'G01X10.000Y0.000'], 'M05', 'M30']);
  const a = analyzeProgram(parseGcode(twice.text), {});
  const c = chk(a, 'double-cut');
  assert.equal(c.sev, 'warn');
  assert.equal(c.title, 'Cut twice');
  assert.equal(c.count, 1);
  assert.deepEqual(c.lines, [twice.at.first + 1, twice.at.again]);
  nearPt(c.at, [5, 0]);
  assert.match(c.text, /10"/);
  // a second cut along only 0.2" of the first is fine, and so is a crossing cut
  const short = analyzeProgram(parseGcode(build(['F225', 'G00X0Y0', 'M03', 'G01X10Y0', 'M05', 'G00X0Y0', 'M03', 'G01X0.2Y0', 'M05', 'G00X5Y-3', 'M03', 'G01X5Y3', 'M05', 'M30']).text), {});
  assert.equal(chk(short, 'double-cut').sev, 'ok');
  // a circle cut twice, the second time the other way round from the opposite side
  const circles = analyzeProgram(parseGcode(build(['F225', 'G00X3Y3', 'M03', 'G03I1J0', 'M05', 'G00X5Y3', 'M03', 'G02I-1J0', 'M05', 'M30']).text), {});
  assert.equal(chk(circles, 'double-cut').sev, 'warn');
  assert.equal(chk(circles, 'double-cut').count, 1);
  // two different circles side by side are fine, and so are touching parts that share only a corner
  const apart = analyzeProgram(parseGcode(build(['F225', 'G00X3Y3', 'M03', 'G03I1J0', 'M05', 'G00X8Y3', 'M03', 'G03I1J0', 'M05', 'M30']).text), {});
  assert.equal(chk(apart, 'double-cut').sev, 'ok');
  // the outline of the main test program has no doubled lines either
  const main = analyzeProgram(parseGcode(build([...HEADER, ...HOLE, ...OUTLINE, ...SEP, ...PARK]).text), { sheet: SHEET });
  assert.equal(chk(main, 'double-cut').sev, 'ok');
});

test('lead-ins: a pierce away from the loop is a lead-in and the cut is not "open"', () => {
  const { text } = build(['F225', 'G00X5.000Y-2.000', 'M03', 'G01X5.000Y0.000', 'G01X10.000Y0.000', 'G01X10.000Y5.000', 'G01X5.000Y5.000', 'G01X5.000Y0.000', 'M05', 'M30']);
  const a = analyzeProgram(parseGcode(text), {});
  assert.equal(a.contours[0].closed, false);
  assert.equal(chk(a, 'lead-ins').sev, 'ok');
  assert.equal(chk(a, 'lead-ins').title, 'Lead-ins in the file');
  assert.equal(chk(a, 'lead-ins').count, 1);
  assert.equal(chk(a, 'open').sev, 'ok');
  // a plain closed square has none
  const plain = analyzeProgram(parseGcode(build(['F225', 'G00X5Y0', 'M03', 'G01X10Y0', 'G01X10Y5', 'G01X5Y5', 'G01X5Y0', 'M05', 'M30']).text), {});
  assert.equal(chk(plain, 'lead-ins').sev, 'info');
  // lead-ins on a hole and its outline: both cuts end where their lead-in ends, but the parts are still found
  const HOLE_LI = ['G00X10.000Y8.500', ['holeOn', 'M03'], 'G01X10.000Y9.000', 'G03I0.000J1.000', 'M05'];
  const OUT_LI = ['G00X-2.000Y-2.000', ['outOn', 'M03'], 'G01X0.000Y0.000', 'G01X0.000Y20.000', 'G01X20.000Y20.000', 'G01X20.000Y0.000', 'G01X0.000Y0.000', 'M05'];
  const li = analyzeProgram(parseGcode(build(['F225', ...HOLE_LI, ...OUT_LI, 'M30']).text), {});
  assert.deepEqual(li.contours.map((c) => c.closed), [false, false]);
  assert.deepEqual(li.parts, [{ outer: 1, holes: [0] }]);
  assert.equal(li.stats.open, 0);
  assert.equal(li.stats.parts, 1);
  assert.equal(chk(li, 'open').sev, 'ok');
  assert.equal(chk(li, 'lead-ins').count, 2);
  assert.equal(chk(li, 'holes-first').sev, 'ok');
  const late = build(['F225', ...OUT_LI, ...HOLE_LI, 'M30']);
  const lateA = analyzeProgram(parseGcode(late.text), {});
  assert.equal(chk(lateA, 'holes-first').sev, 'warn');
  assert.deepEqual(chk(lateA, 'holes-first').lines, [late.at.holeOn]);
  // and a rapid across the freed part, from a point that is not on its outline, is still caught
  const over = analyzeProgram(parseGcode(build(['F225', ...HOLE_LI, ...OUT_LI, 'G00X-5.000Y10.000', 'G00X25.000Y10.000', 'M30']).text), {});
  assert.equal(chk(over, 'rapid-over-cut').sev, 'warn');
});

test('parts and holes: nesting, smallest container, a part inside a hole is a part again', () => {
  const sq = (x0, y0, x1, y1, ccw) => (ccw
    ? [`G00X${x0}Y${y0}`, 'M03', `G01X${x1}Y${y0}`, `G01X${x1}Y${y1}`, `G01X${x0}Y${y1}`, `G01X${x0}Y${y0}`, 'M05']
    : [`G00X${x0}Y${y0}`, 'M03', `G01X${x0}Y${y1}`, `G01X${x1}Y${y1}`, `G01X${x1}Y${y0}`, `G01X${x0}Y${y0}`, 'M05']);
  const text = build(['F225', ...sq(9, 9, 11, 11, true), ...sq(8, 8, 12, 12, false), ...sq(5, 5, 15, 15, true), ...sq(0, 0, 20, 20, false), ...sq(31, 1, 33, 3, true), ...sq(30, 0, 34, 4, false), 'M30']).text;
  const a = analyzeProgram(parseGcode(text), {});
  assert.equal(a.contours.length, 6);
  const key = (p) => `${p.outer}:${p.holes.join(',')}`;
  assert.deepEqual(a.parts.map(key).sort(), ['1:0', '3:2', '5:4']);
  assert.equal(a.stats.parts, 3);
  assert.equal(a.stats.holes, 3);
  // every hole is cut before the outline of its own part (the island is cut before the hole it sits in): fine
  assert.equal(chk(a, 'holes-first').sev, 'ok');
  // extents of a full circle and of a half circle
  const circle = analyzeProgram(parseGcode('F100\nG00 X3 Y3\nM03\nG03 I1 J0\nM05\n'), {});
  assert.deepEqual(Object.keys(circle.stats.extents), ['minX', 'minY', 'maxX', 'maxY']);
  near(circle.stats.extents.minX, 3, 1e-9);
  near(circle.stats.extents.maxX, 5, 1e-9);
  near(circle.stats.extents.minY, 2, 1e-9);
  near(circle.stats.extents.maxY, 4, 1e-9);
  const half = analyzeProgram(parseGcode('F100\nG00 X3 Y3\nM03\nG02 X5 Y3 I1 J0\nM05\n'), {}); // clockwise over the top
  near(half.stats.extents.maxY, 4, 1e-9);
  near(half.stats.extents.minY, 3, 1e-9);
});

test('contoursOf works on any moves list and ignores torch-off travel', () => {
  const p = parseGcode('F100\nG00 X0 Y0\nM03\nG01 X4 Y0\nG01 X4 Y3\nM05\nG01 X0 Y3\nM03\nG01 X0 Y0\nM05\n');
  const cs = contoursOf(p.moves);
  assert.equal(cs.length, 2);
  assert.deepEqual(cs[0].moves.length, 2);
  nearPt(cs[0].end, [4, 3]);
  nearPt(cs[1].start, [0, 3]);
  assert.equal(p.moves.filter((m) => m.kind === 'travel').length, 1);
  const a = analyzeProgram(p, {});
  near(a.stats.travelLength, 4, 1e-12);
  near(a.stats.cutLength, 4 + 3 + 3, 1e-12);
  near(a.stats.time.travel, (4 / 100) * 60, 1e-12);
  assert.deepEqual(contoursOf([]), []);
});
