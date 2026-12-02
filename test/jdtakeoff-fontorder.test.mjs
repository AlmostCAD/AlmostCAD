// Fonts that name nothing, in an order of their own (engine/fontorder.js): the TrueType Roman fonts of a CAD plot and a printer
// driver's re-embedded fonts keep the standard Macintosh order with a glyph or two taken out or put in, so the Mac order
// reads them shifted. The engine finds the shift from the text itself - English letter pairs, else the digits' shapes -
// and reads the marks by their shapes; a page read before a later page told its font's order is read again.
// Fixture: order-set.pdf (tools/jdtakeoff-fontorder-fixtures.py), every word in it made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { letterScore, shapeOf, solveOrder } from '../src/jdtakeoff/engine/fontorder.js';
import { STANDARD_MAC_CHARS } from '../src/jdtakeoff/engine/stdglyphs.js';
import { openSet } from '../src/jdtakeoff/engine/setread.js';
import { readSet } from '../src/jdtakeoff/engine/index.js';

const FIX = new URL('./fixtures/jdtakeoff/order-set.pdf', import.meta.url);

test('letterScore: English letters read far better than the same text shifted by one', () => {
  const a = letterScore('PROVIDE MANUAL VOLUME DAMPERS IN ALL BRANCH DUCTS');
  const b = letterScore('QSPWJEF NBOVBM WPMVNF EBNQFST JO BMM CSBODI EVDUT');
  assert.ok(a.n > 40 && a.n === b.n);
  assert.ok(a.score - b.score > 1.5, `${a.score} vs ${b.score}`);
  assert.deepEqual(letterScore('12 34 X'), { score: 0, n: 0 }, 'no word of two letters: nothing to say');
});

test('shapeOf: the marks a box says (cap height 700)', () => {
  const H = 700;
  const box = (nc, x0, y0, x1, y1) => ({ nc, x0, y0, x1, y1 });
  assert.equal(shapeOf(box(0, 0, 0, 0, 0), H), 'space');
  assert.equal(shapeOf(box(1, 90, 0, 180, 100), H), 'dot');
  assert.equal(shapeOf(box(1, 90, -140, 180, 100), H), 'comma');
  assert.equal(shapeOf(box(1, 60, 260, 300, 330), H), 'dash');
  assert.equal(shapeOf(box(2, 50, 170, 530, 490), H), 'equals');
  assert.equal(shapeOf(box(2, 60, 460, 300, 700), H), 'top2', 'a double quote: two marks at the top');
  assert.equal(shapeOf(box(1, 60, 460, 140, 700), H), 'top1', 'an apostrophe');
  assert.equal(shapeOf(box(2, 90, 0, 180, 500), H), 'colon');
  assert.equal(shapeOf(box(2, 90, -140, 180, 500), H), 'semicolon');
  assert.equal(shapeOf(box(1, 40, 0, 600, 700), H), 'other', 'a letter or a symbol: told by the order, not the shape');
});

// a made-up font: the Mac order with `edit` applied to its glyph list; boxes by kind of character
const MACN = STANDARD_MAC_CHARS.length;
function fakeFont(edit, { footedOne = false } = {}) {
  const order = edit(Array.from({ length: MACN }, (_, i) => (i === 3 ? ' ' : STANDARD_MAC_CHARS[i] || `#${i}`)));
  const gidOf = new Map();
  order.forEach((c, gid) => { if (!gidOf.has(c)) gidOf.set(c, gid); });
  const NC = { 0: 2, 4: 2, 6: 2, 8: 3, 9: 2, A: 2, B: 3, D: 2, O: 2, P: 2, Q: 2, R: 2 };
  const box = (gid) => {
    const c = order[gid];
    if (c === ' ') return { nc: 0, x0: 0, y0: 0, x1: 0, y1: 0 };
    if (c === '.') return { nc: 1, x0: 90, y0: 0, x1: 180, y1: 100 };
    if (c === ',') return { nc: 1, x0: 90, y0: -140, x1: 180, y1: 100 };
    if (c === '-') return { nc: 1, x0: 60, y0: 260, x1: 300, y1: 330 };
    if (c === '"') return { nc: 2, x0: 60, y0: 460, x1: 300, y1: 700 };
    if (c === "'") return { nc: 1, x0: 60, y0: 460, x1: 140, y1: 700 };
    if (c === ':') return { nc: 2, x0: 90, y0: 0, x1: 180, y1: 500 };
    if (c === '1' && !footedOne) return { nc: 1, x0: 200, y0: 0, x1: 330, y1: 700 };
    return { nc: NC[c] || 1, x0: 40, y0: 0, x1: 520, y1: 700 };
  };
  const enc = (text) => [...text].map((c) => gidOf.get(c));
  const runsOf = (text) => text.split(' ').map((w) => enc(w));
  const usesOf = (text) => { const m = new Map(); for (const g of enc(text.replace(/ /g, ''))) m.set(g, (m.get(g) || 0) + 1); return m; };
  return { order, box, enc, runsOf, usesOf, empty: (gid) => order[gid] === ' ' };
}
const read = (font, sol, text) => font.enc(text).map((g) => (font.order[g] === ' ' ? ' ' : sol.chars.get(g) ?? '?')).join('');

test('solveOrder: the hyphen moved out (letters one before their Mac place): told by the letters, every mark read', () => {
  const font = fakeFont((o) => { o.splice(16, 1); o.splice(167, 0, '-'); return o; });
  const text = 'PROVIDE MANUAL VOLUME DAMPERS IN ALL BRANCH DUCTS. SIZES 12"x10" ARE CLEAR INSIDE: SEE NOTE 4 - TYPICAL';
  const sol = solveOrder({ uses: font.usesOf(text), runs: font.runsOf(text), box: font.box, empty: font.empty });
  assert.equal(sol.k, 1);
  assert.equal(sol.by, 'letters');
  assert.equal(read(font, sol, text.replace(/ /g, '')), text.replace(/ /g, ''));
});

test('solveOrder: three glyphs put in before the digits: told by the letters, the marks either side by their shapes', () => {
  const font = fakeFont((o) => { o.splice(6, 0, '¤1', '¤2', '¤3'); return o; });
  const text = "COORDINATE WITH THE CEILING HEIGHTS, 9'-0\" TYPICAL. EXHAUST DOWN TO FAN";
  const sol = solveOrder({ uses: font.usesOf(text), runs: font.runsOf(text), box: font.box, empty: font.empty });
  assert.equal(sol.k, -3);
  assert.equal(read(font, sol, text.replace(/ /g, '')), text.replace(/ /g, ''));
});

test('solveOrder: the Mac order itself is verified and left alone; too little text says nothing', () => {
  const mac = fakeFont((o) => o);
  const text = 'PROVIDE MANUAL VOLUME DAMPERS IN ALL BRANCH DUCTS';
  assert.deepEqual(solveOrder({ uses: mac.usesOf(text), runs: mac.runsOf(text), box: mac.box, empty: mac.empty }), { k: 0, by: 'letters', chars: null });
  const shifted = fakeFont((o) => { o.splice(16, 1); return o; });
  assert.equal(solveOrder({ uses: shifted.usesOf('KEY PLAN'), runs: shifted.runsOf('KEY PLAN'), box: shifted.box, empty: shifted.empty }), null, 'a few letters: never guessed');
});

test('solveOrder: a font kept for the sheet number is told by its digits once they say one shift only', () => {
  const edit = (o) => { o.splice(6, 0, '¤1', '¤2', '¤3'); o.splice(o.indexOf('-'), 1); return o; }; // digits two after
  const one = 'M101';
  const narrow = fakeFont(edit);
  assert.equal(solveOrder({ uses: narrow.usesOf(one), runs: narrow.runsOf(one), box: narrow.box, empty: narrow.empty })?.k, -2, 'a narrow 1 and a ringed 0: only 0 1');
  const font = fakeFont(edit, { footedOne: true });
  assert.equal(solveOrder({ uses: font.usesOf(one), runs: font.runsOf(one), box: font.box, empty: font.empty }), null, 'a 1 on a foot: 0 1 or 6 7');
  const two = 'M101 M102 M103';
  const sol = solveOrder({ uses: font.usesOf(two), runs: font.runsOf(two), box: font.box, empty: font.empty });
  assert.equal(sol.k, -2);
  assert.equal(sol.by, 'digits');
  assert.equal(read(font, sol, 'M103'), 'M103');
  // a shift found before reads the glyphs of a later page
  assert.equal(read(font, solveOrder({ uses: font.usesOf('M208'), box: font.box, empty: font.empty, k: -2 }), 'M208'), 'M208');
});

test('a set in fonts of their own orders reads exactly; the sheet read before its number font was told is read again', async () => {
  const bytes = new Uint8Array(fs.readFileSync(FIX));
  const set = await openSet(bytes, { pdfjs });
  const p1 = await set.page(1);
  const p2 = await set.page(2);
  const lines = p1.lines.map((l) => l.t);
  for (const want of [
    'GENERAL NOTES:',
    '1. PROVIDE MANUAL VOLUME DAMPERS IN ALL BRANCH DUCTS.',
    '2. ALL DUCT SIZES ARE CLEAR INSIDE DIMENSIONS, SEE SPECIFICATIONS.',
    '3. 12"x10" SUPPLY DUCT UP TO ROOF; 8" EXHAUST DOWN TO FAN.',
    '4. COORDINATE WITH THE CEILING HEIGHTS: 9\'-0" TYPICAL.',
    'MECHANICAL FLOOR PLAN - NEW WORK',
    'PROJECT NO. 2318.04, ISSUED FOR BID',
    'SCALE: 1/4" = 1\'-0"',
  ]) assert.ok(lines.includes(want), `read: ${want}\n(${lines.join(' | ')})`);
  const fonts = Object.fromEntries(p1.fonts.map((f) => [f.name.split('+')[1], f]));
  assert.deepEqual(fonts.TestOrderA.order, { k: 1, by: 'letters' });
  assert.deepEqual(fonts.TestOrderB.order, { k: -2, by: 'letters' });
  assert.equal(fonts.TestNumbers.order, undefined, 'the first sheet alone: its number font not told yet');
  assert.equal(p2.sheet.number, 'M102', 'the second sheet tells it (its digits with the first sheet\'s)');
  assert.deepEqual(set.rereads(), [1]);
  set.forget(1);
  assert.equal((await set.page(1)).sheet.number, 'M101');
  // readSet does that itself
  const R = await readSet(bytes, { pdfjs });
  assert.deepEqual(R.sheets.map((s) => [s.number, s.title, s.kind]), [['M101', 'MECHANICAL FLOOR PLAN - NEW WORK', 'plan'], ['M102', 'MECHANICAL SCHEDULES', 'schedule']]);
  assert.deepEqual(R.sheets[0].views.map((v) => [v.title, v.scale]), [['HVAC FLOOR PLAN - NEW WORK', '1/4" = 1\'-0"']]);
  assert.equal(R.unknownGlyphs.length, 0);
});
