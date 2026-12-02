// Tests for AlmostTakeoff's damper and access panel marks: a fire damper's triangle and the line it sits on (one per duct
// the line crosses), the hooked volume damper line (only across a duct, only square to it), an access panel's leader,
// the same marks at 1/4" = 1'-0", and the notes that ask for a damper in every runout. Made-up geometry only: a
// duct along x with its walls drawn, at 1/8" = 1'-0" (9 points a foot) unless said.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readMarks, dampersInRunouts } from '../src/jdtakeoff/engine/marks.js';

const PEN = { paint: 's', w: 0.84, color: '#000000', dash: false };
const FINE = { paint: 's', w: 0.24, color: '#000000', dash: false };
const WALL = { paint: 's', w: 1.2, color: '#000000', dash: false };
const seg = (x1, y1, x2, y2, p = 0) => ({ x1, y1, x2, y2, p });

// a triangle of side `side`, its point at (x, y), the flat side `up` (+1: above the point, -1: below)
const triangle = (x, y, side, up) => {
  const h = side * Math.sqrt(3) / 2;
  return [seg(x, y, x - side / 2, y + up * h), seg(x - side / 2, y + up * h, x + side / 2, y + up * h), seg(x + side / 2, y + up * h, x, y)];
};
const word = (t, cx, cy, size = 8) => ({ t, cx, cy, x0: cx - t.length * 2.2, x1: cx + t.length * 2.2, y0: cy - size / 2, y1: cy + size / 2, size, ang: 0 });
const page = (segs, words = []) => ({ pg: { view: [0, 0, 400, 300], paths: [PEN, FINE, WALL], segs }, words, lines: [] });
const duct = (id, y, w = 8, x0 = 0, x1 = 100) => ({ id, a: [x0, y], b: [x1, y], dPt: w });
const walls = (y, w = 8, x0 = 0, x1 = 100) => [seg(x0, y - w / 2, x1, y - w / 2, 2), seg(x0, y + w / 2, x1, y + w / 2, 2)];
const plan = { region: [-20, -40, 200, 120] };

// a volume damper line across a duct at x, `over` points past each wall, with its hook on the top end
const vdLine = (x, y, w, over, k = 1) => [seg(x, y - w / 2 - over, x, y + w / 2 + over), seg(x, y + w / 2 + over, x + 2.3 * k, y + w / 2 + over)];

test('fire damper: a word and a triangle on a line across one duct is one fd on it', () => {
  const segs = [...walls(0), ...triangle(50, 7, 6, 1), seg(50, 7, 50, -7)];
  const marks = readMarks(page(segs, [word('FD', 60, 14)]), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] });
  assert.equal(marks.length, 1);
  assert.deepEqual({ kind: marks[0].kind, stretch: marks[0].stretch, how: marks[0].how, conf: marks[0].conf, text: marks[0].text }, { kind: 'fd', stretch: 's1', how: 'label', conf: 'confirmed', text: 'FD' });
  assert.ok(Math.abs(marks[0].at[0] - 50) < 0.5 && Math.abs(marks[0].at[1]) < 0.5, `on the centreline at x = 50: ${marks[0].at}`);
});

test('fire damper: one line across two ducts, a triangle and a word at each end: one fd on each duct', () => {
  const segs = [...walls(0), ...walls(20), ...triangle(50, 27, 6, 1), ...triangle(50, -7, 6, -1), seg(50, -7, 50, 27)];
  const words = [word('FD', 62, 34), word('FD', 62, -14)];
  const marks = readMarks(page(segs, words), plan, { ptPerFt: 9, stretches: [duct('s1', 0), duct('s2', 20)] });
  assert.deepEqual(marks.map((m) => m.stretch).sort(), ['s1', 's2']);
  assert.ok(marks.every((m) => m.kind === 'fd' && m.conf === 'confirmed'));
});

test('fire damper: a triangle with no word is a symbol to review; a word with no triangle takes the nearest duct', () => {
  const sym = readMarks(page([...walls(0), ...triangle(50, 7, 6, 1), seg(50, 7, 50, -7)]), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] });
  assert.deepEqual(sym.map((m) => [m.kind, m.how, m.conf, m.text]), [['fd', 'symbol', 'review', '']]);
  const lab = readMarks(page(walls(0), [word('F.D.', 30, 15)]), plan, { ptPerFt: 9, stretches: [duct('s1', 0), duct('s2', 60)] });
  assert.deepEqual(lab.map((m) => [m.kind, m.stretch, m.how, m.conf]), [['fd', 's1', 'label', 'review']]);
  const far = readMarks(page(walls(0), [word('FD', 30, 90)]), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] });
  assert.equal(far.length, 0, 'a word more than 3 ft from any duct is not on one');
});

test('volume damper: a hooked line across a duct is one vd at the centre; twice drawn is still one', () => {
  const segs = [...walls(0), ...vdLine(30, 0, 8, 3)];
  const marks = readMarks(page(segs), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] });
  assert.equal(marks.length, 1);
  assert.deepEqual([marks[0].kind, marks[0].how, marks[0].conf, marks[0].stretch], ['vd', 'symbol', 'confirmed', 's1']);
  assert.ok(Math.abs(marks[0].at[0] - 30) < 0.5 && Math.abs(marks[0].at[1]) < 0.5);
  const twice = readMarks(page([...segs, ...vdLine(30, 0, 8, 3)]), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] });
  assert.equal(twice.length, 1);
});

test('volume damper: the same line with no duct under it, or lying along the duct, is nothing', () => {
  const line = vdLine(30, 0, 8, 3);
  assert.equal(readMarks(page(line), plan, { ptPerFt: 9, stretches: [duct('s1', 80)] }).length, 0, 'no duct under it');
  assert.equal(readMarks(page(line), plan, { ptPerFt: 9, stretches: [] }).length, 0, 'no ducts at all');
  // along the duct: a line as long as one across (14) lying on the centreline, with its hook square to it
  const along = [seg(20, 0, 34, 0), seg(34, 0, 34, 2.3)];
  assert.equal(readMarks(page([...walls(0), ...along]), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] }).length, 0);
  // a line across with no hook, or one that stops at the walls (an end of a fitting): not reported
  assert.equal(readMarks(page([...walls(0), seg(30, -7, 30, 7)]), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] }).length, 0);
  assert.equal(readMarks(page([...walls(0), ...vdLine(30, 0, 8, 0)]), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] }).length, 0);
  // a hooked line off to one side of the duct, not centred on it
  assert.equal(readMarks(page([...walls(0), ...vdLine(30, 9, 8, 3)]), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] }).length, 0);
});

test('volume damper: the line that carries a fire damper triangle is not a volume damper', () => {
  const segs = [...walls(0), ...triangle(50, 7, 6, 1), seg(50, 7, 50, -7), seg(50, -7, 52.3, -7)];
  const marks = readMarks(page(segs), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] });
  assert.deepEqual(marks.map((m) => m.kind), ['fd']);
});

test('volume damper: a word beside the symbol confirms it; a word alone stands for review; BDD is a backdraft damper', () => {
  const segs = [...walls(0), ...vdLine(30, 0, 8, 3)];
  const withWord = readMarks(page(segs, [word('MVD', 36, 12)]), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] });
  assert.deepEqual(withWord.map((m) => [m.kind, m.how, m.conf, m.text]), [['vd', 'label', 'confirmed', 'MVD']]);
  const alone = readMarks(page(walls(0), [word('VD', 70, 12), word('BDD', 20, -12)]), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] });
  assert.deepEqual(alone.map((m) => [m.kind, m.conf]).sort(), [['bdd', 'review'], ['vd', 'review']]);
});

test('the same marks at 1/4" = 1\'-0" (18 points a foot): sizes scale', () => {
  const k = 2;
  const stretches = [duct('s1', 0, 16, 0, 200), duct('s2', 40, 16, 0, 200)];
  const wall = [...walls(0, 16, 0, 200), ...walls(40, 16, 0, 200)];
  const fd = [...triangle(50, 14, 12, 1), seg(50, 14, 50, -14)];
  const vd = vdLine(120, 0, 16, 6, k);
  const marks = readMarks(page([...wall, ...fd, ...vd], [word('FD', 66, 28)]), { region: [-20, -60, 300, 120] }, { ptPerFt: 18, stretches });
  assert.deepEqual(marks.map((m) => [m.kind, m.stretch, m.conf]).sort(), [['fd', 's1', 'confirmed'], ['vd', 's1', 'confirmed']]);
  // the small (1/8") symbol is not a symbol at this scale
  const small = readMarks(page([...walls(0, 16, 0, 200), ...vdLine(120, 0, 16, 3)]), { region: [-20, -60, 300, 120] }, { ptPerFt: 18, stretches: [duct('s1', 0, 16, 0, 200)] });
  assert.equal(small.length, 0);
});

test('access panel: text with a leader that ends on a duct puts it there; with no leader, the nearest duct to review', () => {
  const lead = [seg(60, 27, 60, 2, 1)];
  const w = word('AP', 60, 32);
  const m = readMarks(page([...walls(0), ...lead], [w]), plan, { ptPerFt: 9, stretches: [duct('s1', 0), duct('s2', 45)] });
  assert.equal(m.length, 1);
  assert.deepEqual([m[0].kind, m[0].stretch, m[0].how, m[0].conf, m[0].text], ['ap', 's1', 'label', 'confirmed', 'AP']);
  assert.ok(Math.abs(m[0].at[0] - 60) < 0.5 && Math.abs(m[0].at[1]) < 0.5);
  const none = readMarks(page(walls(0), [word('AP', 60, 18)]), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] });
  assert.deepEqual(none.map((x) => [x.kind, x.stretch, x.conf]), [['ap', 's1', 'review']]);
  // "ACCESS DOOR" is two words on one line
  const a = word('ACCESS', 56, 18), b = word('DOOR', 78, 18);
  const pg = page(walls(0), [a, b]);
  pg.lines = [{ t: 'ACCESS DOOR', words: [a, b], cx: 67, cy: 18, size: 8, ang: 0 }];
  const door = readMarks(pg, plan, { ptPerFt: 9, stretches: [duct('s1', 0)] });
  assert.deepEqual(door.map((x) => [x.kind, x.text]), [['ap', 'ACCESS DOOR']]);
});

test('marks outside the view are not counted', () => {
  const segs = [...walls(0), ...vdLine(30, 0, 8, 3)];
  assert.equal(readMarks(page(segs), { region: [60, -40, 200, 120] }, { ptPerFt: 9, stretches: [duct('s1', 0)] }).length, 0);
});

test('notes that ask for a volume damper in every runout', () => {
  const yes = [
    ['PROVIDE MANUAL VOLUME DAMPERS IN ALL RUN-OUTS TO DIFFUSERS.'],
    ['PROVIDE MANUAL VOLUME DAMPERS IN ALL RUNOUTS TO DIFFUSERS'],
    ['ALL BRANCH DUCTS SHALL HAVE', 'VOLUME DAMPERS.'],
    ['1. PROVIDE FIRE DAMPERS AT RATED WALLS. 2. PROVIDE A VOLUME DAMPER IN EACH RUN OUT.'],
    ['provide volume dampers at every run-', 'out'].join(''),
    ['VOLUME DAMPERS SHALL BE PROVIDED AT ALL BRANCH TAKE-OFFS'],
  ];
  for (const t of yes) assert.equal(dampersInRunouts(Array.isArray(t) ? t : [t]), true, JSON.stringify(t));
  const no = [
    ['PROVIDE FIRE DAMPERS WHERE DUCTS PASS THROUGH RATED WALLS.'],
    ['VOLUME DAMPERS ARE NOT REQUIRED IN RUNOUTS TO DIFFUSERS.'],
    ['PROVIDE A VOLUME DAMPER AT EACH VAV BOX INLET.'],
    ['RUNOUTS TO DIFFUSERS SHALL BE THE SAME SIZE AS THE NECK.'],
    [],
    [''],
  ];
  for (const t of no) assert.equal(dampersInRunouts(t), false, JSON.stringify(t));
});

test('smoke and combination dampers: the fire damper\'s triangle with SD or FSD beside it is that damper; MOD alone is a motorized damper to review (round 7)', () => {
  const tri = [...walls(0), ...triangle(50, 7, 6, 1), seg(50, 7, 50, -7)];
  const sd = readMarks(page(tri, [word('SD', 60, 14)]), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] });
  assert.deepEqual(sd.map((m) => [m.kind, m.conf, m.text]), [['sd', 'confirmed', 'SD']]);
  const fsd = readMarks(page(tri, [word('FSD', 60, 14)]), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] });
  assert.deepEqual(fsd.map((m) => [m.kind, m.conf]), [['fsd', 'confirmed']]);
  const fd = readMarks(page(tri, [word('F.D.', 60, 14)]), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] });
  assert.deepEqual(fd.map((m) => m.kind), ['fd']);
  const mod = readMarks(page(walls(0), [word('MOD', 40, 12)]), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] });
  assert.deepEqual(mod.map((m) => [m.kind, m.how, m.conf, m.stretch]), [['md', 'label', 'review', 's1']]);
});

test('a duct coil\'s tag HC-1 (or an electric duct heater\'s EDH-1) beside a duct is that coil on it, to review (round 7)', () => {
  const hc = readMarks(page(walls(0), [word('HC-1', 40, 12)]), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] });
  assert.deepEqual(hc.map((m) => [m.kind, m.how, m.conf, m.stretch, m.text]), [['hc', 'label', 'review', 's1', 'HC-1']]);
  const edh = readMarks(page(walls(0), [word('EDH-2', 40, 12)]), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] });
  assert.deepEqual(edh.map((m) => m.kind), ['edh']);
  // not a coil: a keynote, a heat pump's tag
  assert.equal(readMarks(page(walls(0), [word('HP-1', 40, 12)]), plan, { ptPerFt: 9, stretches: [duct('s1', 0)] }).length, 0);
});
