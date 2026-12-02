// TAKEOFF's (and BUILDING's) sheet under a plan (src/takeoff/sheetsnap.js is src/sheet/snap.js since 0.106.0): see the module notes below
// two parallel lines of it - snaps to the middle between them and knows the duct's drawn width; a turn onto another
// drawn duct puts its corner where their middle lines meet. Made-up lines only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { snapIndex, snapDuct, cornerOf } from '../src/sheet/snap.js';

const near = (a, b, tol = 1e-6, what = '') => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol, `${what} ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);

test('on a duct the sheet draws: the middle of it, its way, its width', () => {
  // a 28" duct along x from 0 to 200 (its two sides), a room's walls well outside it
  const idx = snapIndex([[0, 0, 200, 0], [0, 28, 200, 28], [-50, -40, 300, -40], [-50, 90, 300, 90]]);
  const s = snapDuct(idx, [50, 10]);
  near(s.p, [50, 14], 1e-9, 'the middle');
  assert.equal(s.w, 28);
  near(s.dir, [1, 0], 1e-9, 'along it');
  assert.equal(s.edges.length, 2);
  // anywhere across it: the same middle line
  near(snapDuct(idx, [120, 27]).p, [120, 14]);
  // (between a side and a wall: the narrowest pair round the pointer - nothing nearer says otherwise)
  assert.equal(snapDuct(idx, [50, 40]).w, 62);
  // past its ends, no duct (the walls' pair is wider than a duct is)
  assert.equal(snapDuct(snapIndex([[0, 0, 200, 0], [0, 28, 200, 28]]), [250, 10]), null);
  assert.equal(snapDuct(snapIndex([[0, 0, 200, 0], [0, 28, 200, 28]]), [50, 40]), null, 'outside it: nothing');
});

test('a slanting duct, its sides drawn in pieces; dashes and strokes left out; its two sides drawn either way', () => {
  const r = Math.SQRT1_2;
  // a 20" duct at 45 degrees, each side two pieces, one side drawn the other way; a dashed line down its middle
  const side = (o, back) => { const a = [o * -r, o * r], seg = (t0, t1) => [a[0] + t0 * r, a[1] + t0 * r, a[0] + t1 * r, a[1] + t1 * r]; return back ? [seg(100, 60).slice(0), seg(60, 0)] : [seg(0, 60), seg(60, 100)]; };
  const lines = [...side(0, false), ...side(20, true).map((l) => [l[0], l[1], l[2], l[3]]), [0, 0, 100 * r - 10 * r, 100 * r + 10 * r, 1]];
  const idx = snapIndex(lines);
  const q = [30 * r - 5 * r, 30 * r + 5 * r];   // 5" off one side, 30" along it
  const s = snapDuct(idx, q);
  assert.ok(s, 'found');
  assert.ok(Math.abs(s.w - 20) < 1e-6, `20" wide (${s.w}), not the dashed middle line`);
  near(s.p, [30 * r - 10 * r, 30 * r + 10 * r], 1e-6, 'its middle line');
  assert.ok(Math.abs(Math.abs(s.dir[0] * r + s.dir[1] * r) - 1) < 1e-9, 'along 45 degrees');
  // a letter's strokes (under 3") are no duct's sides; nor a tick under a duct (shorter than half the width apart)
  assert.equal(snapDuct(snapIndex([[0, 0, 2, 0], [0, 1, 2, 1]]), [1, 0.5]), null);
  assert.equal(snapDuct(snapIndex([[0, 0, 200, 0], [40, -23, 45, -23]]), [42, -10]), null, 'a duct\'s side and a 5" stroke under it');
});

test('a turn: where two middle lines meet', () => {
  near(cornerOf({ p: [0, 14], dir: [1, 0] }, { p: [100, 50], dir: [0, 1] }), [100, 14]);
  assert.equal(cornerOf({ p: [0, 14], dir: [1, 0] }, { p: [100, 50], dir: [1, 0.01] }), null, 'about parallel: no corner');
});

test('the labels\' leaders on the sheet are no duct\'s sides: drawing does not snap between two of them (round 7)', async () => {
  const { PDFDocument, StandardFonts, rgb } = await import('@cantoo/pdf-lib');
  const { pageLines } = await import('../src/takeoff/pdfsheet.js');
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 400]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  // two notes one over the other, a leader from each straight down to what they name (20 points apart), in the duct's
  // pen
  page.drawText('16x12 OA', { x: 92, y: 300, size: 6, font, color: rgb(0, 0, 0) });
  page.drawText('16x12 OA OED', { x: 112, y: 288, size: 6, font, color: rgb(0, 0, 0) });
  page.drawLine({ start: { x: 100, y: 298 }, end: { x: 100, y: 240 }, thickness: 0.84, color: rgb(0, 0, 0) });
  page.drawLine({ start: { x: 120, y: 286 }, end: { x: 120, y: 240 }, thickness: 0.84, color: rgb(0, 0, 0) });
  // a duct elsewhere: its two sides, nothing written at their ends
  page.drawLine({ start: { x: 300, y: 100 }, end: { x: 500, y: 100 }, thickness: 0.84, color: rgb(0, 0, 0) });
  page.drawLine({ start: { x: 300, y: 118 }, end: { x: 500, y: 118 }, thickness: 0.84, color: rgb(0, 0, 0) });
  const bytes = await doc.save();
  const lines = await pageLines(new Uint8Array(bytes), 1);
  const at = (x1, y1) => lines.find((l) => Math.abs(l[0] - x1) < 0.5 && Math.abs(l[1] - y1) < 0.5) || lines.find((l) => Math.abs(l[2] - x1) < 0.5 && Math.abs(l[3] - y1) < 0.5);
  assert.equal(at(100, 298)?.[4], 2, 'a leader');
  assert.equal(at(120, 286)?.[4], 2, 'a leader');
  assert.equal(at(300, 100)?.[4], 0, 'a duct\'s side');
  assert.equal(at(300, 118)?.[4], 0, 'a duct\'s side');
  const idx = snapIndex(lines.map((l) => l.slice()));
  assert.equal(snapDuct(idx, [110, 270], { maxW: 40 }), null, 'no duct between the two leaders');
  assert.equal(snapDuct(idx, [400, 110]).w, 18, 'the duct');
});

test('with the duct\'s size known, only a drawn duct about as wide snaps (a small branch\'s turn at its drawn elbow)', () => {
  // a 6" branch along x, its sides ending at x 100 where its elbow begins; past it a pair of lines 19" apart (a grille's
  // box and a main's side) round the turn's spot
  const idx = snapIndex([[0, 0, 100, 0], [0, 6, 100, 6], [80, -8, 160, -8], [80, 11, 160, 11]]);
  const q = [110, 3];
  assert.equal(Math.round(snapDuct(idx, q).w), 19, 'free: the 19" pair');
  assert.equal(snapDuct(idx, q, { minW: 4.2, maxW: 8.4 }), null, 'a 6" duct: nothing to snap to there');
  // on the branch itself, its 6" sides
  assert.equal(snapDuct(idx, [50, 2], { minW: 4.2, maxW: 8.4 }).w, 6);
});

test('two lines across a wider duct (its joint, a light fixture\'s end under it) are no duct: the duct\'s sides snap (round 8)', () => {
  // an 80" main along x (sides at y 0 and 80, 30 ft long); a joint across it at x 100 and a fixture's end across it at
  // x 132 - each from one side to the other; the pointer between them
  const lines = [[0, 0, 360, 0], [0, 80, 360, 80], [100, 0, 100, 80], [132, 0, 132, 80]];
  const s = snapDuct(snapIndex(lines), [116, 30]);
  assert.ok(s, 'it snaps');
  assert.equal(s.w, 80, `the main's own width, not the 32" between the two lines across it (${s.w})`);
  assert.deepEqual(s.p.map((v) => Math.round(v)), [116, 40]);
  // a duct drawn as a closed box (its sides ending on its ends): its sides still snap
  const box = [[100, 0, 132, 0], [100, 80, 132, 80], [100, 0, 100, 80], [132, 0, 132, 80]];
  assert.equal(snapDuct(snapIndex(box), [116, 30])?.w, 32, 'the closed box\'s narrow way');
});
