// Shop drawing sheets (0.64.0, the first update of the shop drawing round): the big sheet sizes standing on end, the two
// title strips and their blocks (trade coordination, notes, revisions, key plan, disclaimer), feet-and-inches dimensions,
// a job cut into the sheets it takes at a scale (with match lines and drawing numbers that count on), the key plan, a
// duct plan's background (an architect's sheet read as all architecture), and what a sheet draws of it (SVG and DXF).
// Made-up data throughout.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SHEET_SIZES, sheetDims, sizeName, newDrawing, newSheet, buildSheet, BACK_TEXT_MAX } from '../src/drawings/model.js';
import { templateFromDrawing, applyTemplate } from '../src/drawings/drawtemplate.js';
import { dimTextString } from '../src/drawings/dimtext.js';
import { checkLayout, hasField, blockItem, revisionRows, wrapWords, cellRects, layoutItems, TRADES, DISCLAIMER } from '../src/drawings/titleblock.js';
import { SHOP_SHEETS, SHOP_SCALES, shopStyle, shopTiles, dwgNoAt, keyPlanOf, PLAN_MARGIN } from '../src/drawings/shopstrips.js';
import { groupOfClass, backgroundOf, onPlan, BACK_GROUPS, SHEET_GROUPS } from '../src/drawings/sheetbg.js';
import { LAYER_INDEX } from '../src/jdtakeoff/engine/layers.js';
import { wholeOf, planBox, PLAN_PAD, PLAN_PAD_MIN } from '../src/drawings/views.js';
import { renderSheetSVG, drawingArea, titleBlockRect } from '../src/drawings/render.js';
import { sheetToDXFReport, SHEET_LAYERS } from '../src/drawings/dxf.js';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel } from '../src/takeoff/geometry.js';
import { planItems, planCurves, planExtent } from '../src/drawings/ductplan.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const SAMPLE = JSON.parse(fs.readFileSync(new URL('./fixtures/takeoff-sample.json', import.meta.url), 'utf8'));
const sampleItems = () => planItems(buildModel(normalizeJob(SAMPLE, { standards: STD }), { standards: STD }));

// ───────────────────────────── paper ─────────────────────────────

test('the architectural sheets, and a sheet standing on end', () => {
  assert.deepEqual([SHEET_SIZES['ARCH-D'].w, SHEET_SIZES['ARCH-D'].h], [36, 24]);
  assert.deepEqual([SHEET_SIZES['ARCH-E1'].w, SHEET_SIZES['ARCH-E1'].h], [42, 30]);
  assert.deepEqual([SHEET_SIZES['ARCH-E'].w, SHEET_SIZES['ARCH-E'].h], [48, 36]);
  assert.deepEqual(sheetDims('ARCH-E', 'portrait'), { w: 36, h: 48 });
  assert.deepEqual(sheetDims('ARCH-E1'), { w: 42, h: 30 });
  assert.deepEqual(sheetDims('nonsense'), { w: SHEET_SIZES.B.w, h: SHEET_SIZES.B.h });
  assert.equal(sizeName('ARCH-E1'), SHEET_SIZES['ARCH-E1'].name);
  const dw = newDrawing({ size: 'ARCH-E', orient: 'portrait' });
  assert.equal(dw.orient, 'portrait');
  assert.deepEqual([dw.w, dw.h], [36, 48]);
  assert.equal(newDrawing({ size: 'ARCH-E' }).orient, undefined, 'landscape is the plain sheet (no orient kept)');
});

test('a drawing template keeps its sheet standing on end', () => {
  const dw = newDrawing({ size: 'ARCH-E', orient: 'portrait' });
  const data = templateFromDrawing(dw, dw.sheets[0]);
  assert.equal(data.size, 'ARCH-E');
  assert.equal(data.orient, 'portrait');
  const a = applyTemplate(data, {});
  assert.deepEqual([a.size, a.orient, a.w, a.h], ['ARCH-E', 'portrait', 36, 48]);
  const flat = applyTemplate(templateFromDrawing(newDrawing({ size: 'ARCH-E1' }), null), {});
  assert.deepEqual([flat.orient, flat.w, flat.h], ['landscape', 42, 30]);
});

test('dimensions in feet and inches past a foot', () => {
  assert.equal(dimTextString(124.5, { style: 'ftin', denom: 16 }), '10\'-4 1/2"');
  assert.equal(dimTextString(12, { style: 'ftin', denom: 16 }), '1\'-0"');
  assert.equal(dimTextString(6.25, { style: 'ftin', denom: 16 }), '6 1/4"');
  assert.equal(shopStyle().dim, 'ftin');
  assert.equal(shopStyle().scaleForm, 'arch');
});

// ───────────────────────────── the title strips ─────────────────────────────

test('the two shop title strips: their blocks, each kept by the layout check', () => {
  for (const [k, s] of Object.entries(SHOP_SHEETS)) {
    const l = checkLayout(s.titleBlock);
    assert.ok(l, k);
    assert.equal(l.w, s.titleBlock.w);
    assert.equal(l.h, s.titleBlock.h);
    for (const f of ['trades', 'notes', 'revisions', 'keyplan', 'disclaimer', 'logo', 'project', 'title', 'drawn', 'scale', 'date', 'code', 'dwgNo']) assert.ok(hasField(l, f), `${k} has ${f}`);
    // it fits inside the border of its paper
    const { w, h } = sheetDims(s.size, s.orient);
    const tb = titleBlockRect({ w, h, titleBlock: l });
    assert.ok(tb.x >= 0.375 - 1e-9 && tb.y >= 0.375 - 1e-9 && tb.x + tb.w <= w - 0.375 + 1e-9 && tb.y + tb.h <= h - 0.375 + 1e-9, `${k} inside the border`);
  }
  // the bottom strip's blocks keep their widths (weights, not clamped to one size): the revisions the widest
  const l = checkLayout(SHOP_SHEETS.bottom.titleBlock);
  const rects = cellRects(l, { x: 0, y: 0, w: l.w, h: l.h });
  const width = (f) => rects.find((r) => r.cell.field === f).rect.w;
  assert.ok(width('revisions') > 8 && width('trades') > 6 && width('keyplan') < 4, `widths ${['trades', 'revisions', 'keyplan'].map(width)}`);
  // the side strip lies down the paper's right, the drawing area left of it
  const side = { ...sheetDims('ARCH-E1', 'landscape'), titleBlock: checkLayout(SHOP_SHEETS.side.titleBlock) };
  const area = drawingArea(side), tb = titleBlockRect(side);
  assert.ok(Math.abs(area.x + area.w - tb.x) < 1e-6 && area.h > 28, `area ${JSON.stringify(area)}`);
  const bottom = { ...sheetDims('ARCH-E', 'portrait'), titleBlock: l };
  const a2 = drawingArea(bottom), tb2 = titleBlockRect(bottom);
  assert.ok(Math.abs(a2.y + a2.h - tb2.y) < 1e-6 && a2.w > 35, `area ${JSON.stringify(a2)}`);
});

test('the blocks: trade coordination, notes, revisions, disclaimer - across, and turned only in a slender cell', () => {
  const r = { x: 1, y: 2, w: 6, h: 3.4 };
  const t = { company: 'MADE-UP SHEET METAL CO', notes: '1. ALL DUCT DIMENSIONS ARE CLEAR INSIDE.\n2. SEAL ALL JOINTS.', revisions: '1 | 11/3/26 | ISSUED FOR REVIEW | JD\n2 | 11/9/26 | REVISED PER RFI 12 | JD' };
  const tr = blockItem({ field: 'trades' }, r, t);
  assert.equal(tr.kind, 'grid');
  const words = tr.texts.map((x) => x.text);
  for (const w of TRADES) assert.ok(words.includes(w), w);
  assert.ok(words.includes('MADE-UP SHEET METAL CO'), 'the shop\'s own row carries its company');
  assert.ok(tr.texts.every((x) => x.angle === 0), 'reads across');
  assert.ok(tr.texts.every((x) => x.x >= r.x - 1e-9 && x.x <= r.x + r.w && x.y >= r.y && x.y <= r.y + r.h + 1e-9), 'inside its cell');
  const nt = blockItem({ field: 'notes' }, r, t);
  assert.ok(nt.texts.some((x) => x.text.startsWith('1. ALL DUCT')) && nt.texts.some((x) => x.text.startsWith('2. SEAL')));
  const rv = blockItem({ field: 'revisions' }, r, t);
  const rw = rv.texts.map((x) => x.text);
  for (const w of ['NO.', 'DATE', 'DESCRIPTION', 'BY', 'ISSUED FOR REVIEW', 'REVISED PER RFI 12', '11/9/26']) assert.ok(rw.includes(w), w);
  assert.deepEqual(revisionRows('1 | 1/2/26 | A | JD\n\n2|x|B'), [{ no: '1', date: '1/2/26', desc: 'A', by: 'JD' }, { no: '2', date: 'x', desc: 'B', by: '' }]);
  // the disclaimer: its placeholder until your own words, wrapped inside the cell
  const ds = blockItem({ field: 'disclaimer' }, { x: 0, y: 0, w: 3.37, h: 3.4 }, {});
  const body = ds.texts.slice(1);
  assert.equal(body.map((x) => x.text).join(' '), DISCLAIMER);
  assert.ok(body.length >= 2, 'wrapped to lines');
  for (const x of body) assert.ok(x.text.length * 0.64 * x.size <= 3.37 - 0.12 + 1e-6, `"${x.text}" fits`);
  const own = blockItem({ field: 'disclaimer', text: 'OUR WORDS' }, { x: 0, y: 0, w: 3.37, h: 3.4 }, {});
  assert.equal(own.texts.slice(1).map((x) => x.text).join(' '), 'OUR WORDS');
  // a cell down the side of a sheet reads across; one much taller than wide reads up
  assert.ok(blockItem({ field: 'notes' }, { x: 0, y: 0, w: 4.25, h: 5.8 }, t).texts.every((x) => x.angle === 0));
  assert.ok(blockItem({ field: 'notes' }, { x: 0, y: 0, w: 2, h: 8 }, t).texts.every((x) => x.angle === -90));
  // (a line holds 4 letters at the least)
  assert.deepEqual(wrapWords('A BB CCC', 1, 4 * 0.64 + 0.01), ['A BB', 'CCC']);
  assert.deepEqual(wrapWords('SEAL ALL JOINTS AIRTIGHT\nPAINT', 1, 10 * 0.64 + 0.01), ['SEAL ALL', 'JOINTS', 'AIRTIGHT', 'PAINT']);
});

test('the key plan: the job\'s duct by its outlines, every sheet\'s area, this one hatched, north up', () => {
  const r = { x: 10, y: 1, w: 3.31, h: 3.4 };
  const kp = { ext: [0, 0, 400, 200], polys: [[0, 0, 400, 0, 400, 20, 0, 20, 0, 0], [380, 0, 400, 0, 400, 200, 380, 200, 380, 0]], areas: [[0, 0, 200, 200], [200, 0, 400, 200]], mine: [[200, 0, 400, 200]] };
  const it = blockItem({ field: 'keyplan' }, r, { keyplan: kp });
  assert.equal(it.texts[0].text, 'KEY PLAN');
  assert.equal(it.polys.length, 2);
  // inside the cell, the main along the bottom (north up: plan y 0 is the paper's lowest)
  const ys = it.polys[0].filter((_, i) => i % 2);
  const xs = it.polys.flat().filter((_, i) => i % 2 === 0);
  assert.ok(Math.min(...xs) >= r.x && Math.max(...xs) <= r.x + r.w, 'inside across');
  assert.ok(Math.max(...ys) > r.y + r.h / 2, 'the main low in the cell');
  assert.equal(it.bold.length, 8, 'two areas outlined');
  // the hatch: inside this sheet's area (the right half)
  const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
  assert.ok(it.lines.length > 5 && it.lines.every((l) => l[0] >= mid - 1e-6 && l[2] >= mid - 1e-6), 'this sheet\'s half hatched');
  // with no key plan data: the title alone
  const empty = blockItem({ field: 'keyplan' }, r, {});
  assert.equal(empty.texts.length, 1);
  assert.ok(!empty.polys && !empty.bold);
  // from a takeoff's plan: the duct, boxes and units by their outlines (no air devices)
  const items = sampleItems();
  const k2 = keyPlanOf(items);
  assert.ok(k2.polys.length > 10 && k2.polys.every((p) => p.length >= 8 && p[0] === p[p.length - 2] && p[1] === p[p.length - 1]), 'closed outlines');
  assert.equal(k2.polys.length, items.filter((x) => x.hides).reduce((s, x) => s + x.feet.length, 0));
});

// ───────────────────────────── a job on sheets ─────────────────────────────

test('a job cut into the sheets it takes at a scale, with match lines and numbers that count on', () => {
  const area = { w: 35.25, h: 43.85 };
  // 100' x 40' at 1/4": one sheet
  let t = shopTiles([0, 0, 1200, 480], area, 1 / 48);
  assert.equal(t.length, 1);
  assert.deepEqual(t[0].match, []);
  // 250' x 40' at 1/4": 35.25 - 0.8 = 34.45" of paper = 1653.6" of plan a sheet: two across
  t = shopTiles([0, 0, 3000, 480], area, 1 / 48);
  assert.equal(t.length, 2);
  assert.deepEqual(t.map((x) => [x.col, x.row]), [[0, 0], [1, 0]]);
  assert.deepEqual(t[0].match, [{ side: 'right', to: 1 }]);
  assert.deepEqual(t[1].match, [{ side: 'left', to: 0 }]);
  const w0 = t[0].box[2] - t[0].box[0];
  assert.ok(w0 * (1 / 48) <= area.w - 2 * PLAN_MARGIN.side + 1e-9, 'each fits its sheet');
  assert.equal(t[0].box[2], t[1].box[0], 'side by side, no gap');
  // an L: the empty corner is no sheet, and the top row comes first (2047" of plan a sheet tall: two rows)
  const has = (b) => !(b[0] >= 1500 && b[1] >= 1500);
  t = shopTiles([0, 0, 3000, 3000], area, 1 / 48, { has, pad: 0 });
  assert.equal(t.length, 3);
  assert.deepEqual(t.map((x) => [x.col, x.row]), [[0, 0], [0, 1], [1, 1]]);
  assert.deepEqual(t[0].match, [{ side: 'bottom', to: 1 }]);
  assert.deepEqual(t[1].match, [{ side: 'right', to: 2 }, { side: 'top', to: 0 }]);
  // numbers
  assert.equal(dwgNoAt('SD-101', 0, 3), 'SD-101');
  assert.equal(dwgNoAt('SD-101', 2, 3), 'SD-103');
  assert.equal(dwgNoAt('M-09', 1, 3), 'M-10');
  assert.equal(dwgNoAt('M-009', 1, 3), 'M-010');
  assert.equal(dwgNoAt('SD', 0, 1), 'SD');
  assert.equal(dwgNoAt('SD', 1, 3), 'SD-2');
  assert.equal(dwgNoAt('', 1, 3), '2');
  assert.deepEqual(SHOP_SCALES.map(([v]) => 1 / v), [48, 96, 64, 32, 24]);
});

test('what an uncropped plan shows: 5 ft round the duct, no further than its plan view, 2 ft at least', () => {
  assert.deepEqual(wholeOf([0, 0, 100, 50]), [-PLAN_PAD, -PLAN_PAD, 100 + PLAN_PAD, 50 + PLAN_PAD]);
  // a plan view reaching 30" past the duct on the left, 10" on the right: 30 there, 24 (at least) here
  assert.deepEqual(wholeOf([0, 0, 100, 50], [-30, -100, 110, 200]), [-30, -PLAN_PAD, 100 + PLAN_PAD_MIN, 50 + PLAN_PAD]);
  assert.equal(wholeOf(null), null);
  assert.deepEqual(planBox({ crop: [1, 2, 3, 4] }, [0, 0, 9, 9]), [1, 2, 3, 4]);
  assert.deepEqual(planBox({ crop: [3, 2, 1, 4] }, [0, 0, 9, 9]), [0, 0, 9, 9], 'a crop with no size is none');
  assert.deepEqual(planBox({}, [0, 0, 9, 9]), [0, 0, 9, 9]);
});

// ───────────────────────────── the background ─────────────────────────────

test('an architect\'s sheet read as all architecture: its heavy lines its walls, its words kept, the title block\'s not', () => {
  assert.equal(groupOfClass('heavy'), null, 'the takeoff\'s own sheet: heavy lines are not architecture');
  assert.equal(groupOfClass('heavy', true), 'wall');
  assert.equal(groupOfClass('pipe', true), 'other');
  assert.equal(groupOfClass('sheet.titleblock', true), null);
  assert.equal(groupOfClass('dim'), null, 'the engineer\'s dimensions are not kept');
  assert.ok(BACK_GROUPS.some(([g]) => g === 'text') && !SHEET_GROUPS.some(([g]) => g === 'text' || g === 'dim'), 'other words and dimensions only for an architect\'s sheet');
  assert.equal(groupOfClass('dim', true), 'dim');
  const C = (id) => LAYER_INDEX.get(id);
  const page = {
    pg: {
      paths: [{ s: 0, n: 1, c0: 0, nc: 0 }, { s: 1, n: 1, c0: 0, nc: 0, dash: [3, 2] }, { s: 2, n: 1, c0: 0, nc: 0, paint: 'f' }, { s: 3, n: 1, c0: 0, nc: 0 }],
      segs: [{ x1: 0, y1: 0, x2: 100, y2: 0 }, { x1: 0, y1: 10, x2: 100, y2: 10 }, { x1: 0, y1: 20, x2: 100, y2: 20 }, { x1: 0, y1: 30, x2: 100, y2: 30 }],
      curves: [],
    },
    words: [{ t: 'OFFICE', size: 6, a0: 10, n: 50 }, { t: 'A-101', size: 8, a0: 500, n: 20 }, { t: '10\'-0"', size: 6, a0: 40, n: 60 }],
  };
  const sorted = { paths: Uint8Array.from([C('heavy'), C('hidden'), C('arch.fixture'), C('sheet.border')]), words: Uint8Array.from([C('text.note'), C('sheet.titleblock'), C('text.dim')]) };
  const arch = backgroundOf(page, sorted, { arch: true });
  assert.deepEqual(arch.lines.map((l) => [l.g, l.dash]), [['wall', false], ['other', true]], 'the walls and dashes; no fill, no border');
  assert.deepEqual(arch.words.map((w) => [w.g, w.t]), [['text', 'OFFICE'], ['dim', '10\'-0"']], 'its words; a dimension\'s in its own group; not the title block\'s');
  const own = backgroundOf(page, sorted);
  assert.deepEqual(own.lines.map((l) => l.g), ['fixture'], 'the takeoff\'s sheet keeps only what it read as architecture');
  assert.equal(own.words.length, 0);
  // through a placement, in plan inches, only what is in the box
  const cal = { originPt: [0, 0], ptPerFt: 9, rotationDeg: 0 };
  const pl = onPlan(arch, cal, { box: [-1, -1, 200, 5] });
  assert.equal(pl.lines.length, 1);
  assert.deepEqual(pl.lines[0].map((v) => Math.round(v * 1000) / 1000), [0, 0, 133.333, 0]);
  assert.equal(pl.dashed.length, 0, 'the dashed line is outside the box');
});

// ───────────────────────────── a sheet with a duct plan ─────────────────────────────

function shopSheet() {
  const dw = newDrawing({ size: 'ARCH-E', orient: 'portrait', heading: '', style: shopStyle() });
  dw.shop = true;
  dw.titleBlock = checkLayout(SHOP_SHEETS.bottom.titleBlock);
  const s2 = newSheet(2);
  dw.sheets.push(s2);
  dw.sheets[0].title = { title: 'LEVEL 1', dwgNo: 'SD-101' };
  s2.title = { title: 'LEVEL 1', dwgNo: 'SD-102' };
  const items = sampleItems();
  const ext = planExtent(items);
  const mid = (ext[0] + ext[2]) / 2;
  const left = [ext[0] - 24, ext[1] - 24, mid, ext[3] + 24], right = [mid, ext[1] - 24, ext[2] + 24, ext[3] + 24];
  const v1 = { id: 'v1', type: 'plan', scale: 1 / 48, at: [18, 22], crop: left, ref2: [(left[0] + left[2]) / 2, (left[1] + left[3]) / 2], label: 'DUCTWORK PLAN', showScale: true, match: [{ side: 'right', sheet: s2.id }] };
  const v2 = { id: 'v2', type: 'plan', scale: 1 / 48, at: [18, 22], crop: right, ref2: [(right[0] + right[2]) / 2, (right[1] + right[3]) / 2], label: 'DUCTWORK PLAN', showScale: true, match: [{ side: 'left', sheet: dw.sheets[0].id }] };
  dw.sheets[0].views.push(v1);
  s2.views.push(v2);
  // the view data views.js gives a plan (its duct, a background word, the match line and its words)
  const cv = planCurves(items, { box: left });
  const key = keyPlanOf(items);
  const data = {
    center: v1.ref2, bbox: left, frame: null, plan: true, key, whole: [ext[0] - 24, ext[1] - 24, ext[2] + 24, ext[3] + 24],
    curves: { visible: cv.duct, hidden: cv.hidden, tangent: [], bend: [], hatch: [], thin: cv.thin, cap: cv.cap, symbol: cv.symbol, symdash: cv.symdash, device: cv.device, flex: cv.flex, back: [[left[0], left[1], left[2], left[1]]], match: [[left[2], left[1], left[2], left[3]]] },
    texts: [{ t: 'CONFERENCE', x: left[0] + 100, y: left[1] + 100, size: 18, ang: 0, kind: 'back' }, { t: 'MATCH LINE - SEE SD-102', x: left[2] - 14, y: (left[1] + left[3]) / 2, size: 7.68, ang: -90, kind: 'match' }],
    circles: [], bodies: [], notes: [],
  };
  return { dw, data, left, right };
}

test('a shop sheet: its plan, the background\'s words no taller than a room name, the match line, the key plan', () => {
  const { dw, data, left, right } = shopSheet();
  const m = buildSheet(dw, 0, { views: new Map([['v1', data]]) });
  assert.equal(m.w, 36);
  assert.equal(m.h, 48);
  assert.equal(m.title.scale, '1/4" = 1\'-0"');
  assert.equal(m.title.dwgNo, 'SD-101');
  const v = m.views[0];
  assert.ok(v.curves.visible.length > 5 && v.curves.match.length === 1 && v.curves.back.length === 1);
  const back = v.texts.find((t) => t.kind === 'back'), match = v.texts.find((t) => t.kind === 'match');
  // 18" letters at 1/4" would be 3/8" tall: made the tallest a background's words are, about their middle
  assert.equal(back.size, BACK_TEXT_MAX);
  const was = data.texts[0], X = (p) => 18 + (p - data.center[0]) / 48;
  assert.ok(back.x > X(was.x) && back.x < X(was.x) + (18 / 48) * 0.55 * 10, 'moved toward its middle');
  assert.ok(Math.abs(match.size - 0.16) < 1e-9 && match.ang === -90);
  // the key plan: the job's outlines, both sheets' areas, this one's hatched
  assert.deepEqual(m.title.keyplan.areas, [left, right]);
  assert.deepEqual(m.title.keyplan.mine, [left]);
  assert.ok(m.title.keyplan.polys.length > 10);
  const svg = renderSheetSVG(m);
  assert.ok(svg.includes('MATCH LINE - SEE SD-102') && /class="matchtext"/.test(svg) && /class="backtext"/.test(svg));
  assert.ok(svg.includes('KEY PLAN') && svg.includes('RECORD OF TRADE COORDINATION') && svg.includes('DRAWING REVISIONS'));
  const dxf = sheetToDXFReport(m);
  for (const layer of ['MATCHLINE', 'BACKGROUND', 'BACKGROUND-TEXT', 'DUCT-FITTING']) assert.ok(SHEET_LAYERS.some((l) => l.name === layer) && dxf.text.includes(`\n${layer}\n`), layer);
  assert.ok(dxf.text.includes('MATCH LINE - SEE SD-102'));
  // the second sheet's own number in its strip, the key plan hatching its own half
  const m2 = buildSheet(dw, 1, { views: new Map([['v2', { ...data, bbox: right, center: dw.sheets[1].views[0].ref2 }]]) });
  assert.equal(m2.title.dwgNo, 'SD-102');
  assert.deepEqual(m2.title.keyplan.mine, [right]);
});

test('one sheet showing the whole job: its key plan points out no area', () => {
  const { dw, data } = shopSheet();
  dw.sheets.pop();
  const v = dw.sheets[0].views[0];
  delete v.crop; delete v.match;
  const m = buildSheet(dw, 0, { views: new Map([['v1', { ...data, bbox: data.whole }]]) });
  assert.deepEqual(m.title.keyplan.areas, []);
  assert.deepEqual(m.title.keyplan.mine, []);
  assert.ok(m.title.keyplan.polys.length > 10);
});

test('the title strip lays its blocks out in the cells of the layout', () => {
  const l = checkLayout(SHOP_SHEETS.side.titleBlock);
  const tb = titleBlockRect({ w: 42, h: 30, titleBlock: l });
  const items = layoutItems(tb, { project: 'OWNER\nJOB\nCITY', title: 'LEVEL 1', notes: 'NOTE', revisions: '1 | d | x | y' }, l, (label, x, y, w, h, values) => ({ kind: 'cell', label, values, rect: { x, y, w, h } }), () => 0.1);
  const grids = items.filter((x) => x.kind === 'grid').map((x) => x.field);
  assert.deepEqual(grids, ['trades', 'notes', 'revisions', 'keyplan', 'disclaimer']);
  const job = items.find((x) => x.kind === 'cell' && x.label === 'JOB TITLE');
  assert.deepEqual(job.values, ['OWNER', 'JOB', 'CITY'], 'a job title of several lines keeps them');
});

test('a sheet\'s background as the engine reads it: the takeoff\'s sheet its walls and room names, an architect\'s its whole drawing', async () => {
  const { pageBackground } = await import('../src/takeoff/pdfsheet.js');
  const set = new Uint8Array(fs.readFileSync(new URL('./fixtures/jdtakeoff/sample-set.pdf', import.meta.url)));
  const own = await pageBackground(set, 2);
  const words = own.words.map((w) => w.t);
  for (const w of ['OFFICE', 'CONFERENCE', 'CORRIDOR', '101', '104']) assert.ok(words.includes(w), w);
  assert.ok(own.words.every((w) => w.g === 'room'), 'the room names alone (no duct sizes, tags or notes)');
  assert.ok(!words.some((w) => /SA|VAV|TYP|M-101/.test(w)), `none of the engineer's words (${words.join(' ')})`);
  assert.ok(own.lines.length >= 4 && own.lines.every((l) => l.g === 'other'), 'the rooms\' screened outlines');
  // the architect's ceiling plan of the same rooms: its heavy walls, its ceiling grid and lights, its words
  const rcp = new Uint8Array(fs.readFileSync(new URL('./fixtures/jdtakeoff/arch-rcp.pdf', import.meta.url)));
  const arch = await pageBackground(rcp, 1, { arch: true });
  const by = (g) => arch.lines.filter((l) => l.g === g).length;
  assert.ok(by('wall') >= 9, `the cut walls (${by('wall')})`);
  assert.ok(by('other') > 200, `the ceiling grid, lights and doors (${by('other')})`);
  const aw = arch.words.map((w) => w.t);
  for (const w of ['OFFICE', 'CONFERENCE', 'ACT', 'GYP']) assert.ok(aw.includes(w), w);
  assert.ok(arch.words.some((w) => w.g === 'dim' && w.t === '9\'-0"'), 'the ceiling heights (taken for dimensions: their own group)');
  assert.ok(!aw.includes('A-121'), 'not the title block\'s');
  // read as the takeoff's own sheet instead, an architect's black walls are no architecture
  const asOwn = await pageBackground(rcp, 1);
  assert.ok(asOwn.lines.filter((l) => l.g === 'wall').length === 0);
});
