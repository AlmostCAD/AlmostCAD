// Tests for src/drawings/dxf.js (sheetToDXF). Every export is parsed back with readDXF (src/io/dxf.js) and checked against values
// derived by hand from the spec: the sheet model is in paper inches, origin TOP-LEFT, y DOWN; the DXF has its origin at the sheet's
// BOTTOM-LEFT with y UP, so a sheet point (x, y) on an 11" tall sheet lands at (x, 11 - y).
import { useHangerTables } from './helpers/hanger-tables.mjs';
useHangerTables(); // the hanger tables are the shop's own: these tests use made-up ones
import test from 'node:test';
import assert from 'node:assert/strict';
import { sheetToDXF, SHEET_LAYERS } from '../src/drawings/dxf.js';
import { readDXF } from '../src/io/dxf.js';
import { layoutDim, layoutMark, noteLayout, tableLayout, textWidth } from '../src/drawings/render.js';

// ───────────────────────────── helpers ─────────────────────────────

const H = 11; // the test sheets are 17 x 11
const near = (a, b, eps = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} expected ${b}, got ${a}`);
const nearPt = (p, q, eps = 1e-6, msg = '') => {
  near(p[0], q[0], eps, `${msg}.x`);
  near(p[1], q[1], eps, `${msg}.y`);
};
/** Paper point -> DXF point. */
const dx = (x, y) => [x, H - y];

const ents = (d, layer, type) => d.entities.filter((e) => e.layer === layer && (type === undefined || e.type === type));
const textsOn = (d, layer) => ents(d, layer, 'text').map((e) => e.text);
const closedTris = (d, layer) => ents(d, layer, 'polyline').filter((e) => e.closed && e.pts.length === 3);
const sameSeg = (e, p, q, eps = 1e-6) =>
  (Math.hypot(e.a[0] - p[0], e.a[1] - p[1]) <= eps && Math.hypot(e.b[0] - q[0], e.b[1] - q[1]) <= eps) ||
  (Math.hypot(e.a[0] - q[0], e.a[1] - q[1]) <= eps && Math.hypot(e.b[0] - p[0], e.b[1] - p[1]) <= eps);
const hasLine = (d, layer, p, q) => ents(d, layer, 'line').some((e) => sameSeg(e, p, q));
const findText = (d, layer, text) => {
  const t = ents(d, layer, 'text').filter((e) => e.text === text);
  assert.equal(t.length, 1, `${layer}: exactly one text "${text}" (got ${t.length})`);
  return t[0];
};
const NO_EXPORT = { include: { border: false, title: false } };
const exportAndRead = (sheet, opts) => {
  const text = sheetToDXF(sheet, opts);
  return { text, d: readDXF(text) };
};

/** Raw DXF text as [group code, value] pairs. */
function rawPairs(text) {
  const lines = text.split('\n');
  const out = [];
  for (let i = 0; i + 1 < lines.length; i += 2) out.push([parseInt(lines[i].trim(), 10), lines[i + 1]]);
  return out;
}

/** The raw LAYER table record of a layer as {group code: value}, read straight from the text. */
function rawLayer(text, name) {
  const pairs = rawPairs(text);
  let inLayers = false;
  for (let i = 0; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 0 && v === 'TABLE') inLayers = pairs[i + 1][1] === 'LAYER';
    else if (c === 0 && v === 'ENDTAB') inLayers = false;
    else if (inLayers && c === 0 && v === 'LAYER') {
      const rec = {};
      for (let j = i + 1; j < pairs.length && pairs[j][0] !== 0; j++) rec[pairs[j][0]] = pairs[j][1];
      if (rec[2] === name) return rec;
    }
  }
  return null;
}

/** Fails on NaN / Infinity text and on any real-number group (codes 10-59) that is not plain fixed notation. */
function assertCleanNumbers(text) {
  assert.ok(!/NaN|Infinity|undefined/.test(text), 'no NaN / Infinity / undefined anywhere');
  let reals = 0;
  for (const [code, value] of rawPairs(text)) {
    if (code >= 10 && code <= 59) {
      assert.match(value, /^-?\d+\.\d+$/, `group ${code} is a plain fixed-notation real (got "${value}")`);
      reals++;
    }
  }
  assert.ok(reals > 0, 'the file has real numbers to check');
}

/** Even-odd point-in-polygon, written independently of the exporter: ray casting over [[x, y], ...] rings. */
function insideEvenOdd(pt, rings) {
  let n = 0;
  for (const ring of rings) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) n++;
  }
  return n % 2 === 1;
}
const flatToRing = (f) => f.reduce((r, v, i) => (i % 2 ? (r[r.length - 1].push(v), r) : (r.push([v]), r)), []);
const ringArea = (r) => Math.abs(r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0)) / 2;

/** Distance from point p to segment a-b. */
function distSeg(p, a, b) {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const l2 = vx * vx + vy * vy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2));
  return Math.hypot(p[0] - (a[0] + t * vx), p[1] - (a[1] + t * vy));
}

// ───────────────────────────── the fixture ─────────────────────────────

/** A sheet that uses every feature (paper coordinates, y down). */
function fullSheet() {
  return {
    w: 17,
    h: 11,
    heading: 'JOB 1042 FAN SKID',
    title: {
      project: 'JOB 1042', title: 'FAN SKID', approved: 'JD', checked: 'KL', drawn: 'Sam Drafter', date: '10/2/2026', size: 'B',
      code: 'C1', dwgNo: 'D-100', rev: 'A', scale: '1:12', weight: '120 lb', sheet: '1/3', company: 'Shop Co',
      logo: 'data:image/png;base64,AAAA',
    },
    views: [
      {
        id: 'v1', label: 'FRONT VIEW', sublabel: 'SCALE 1:12', labelAt: [4, 8.4], clip: null,
        curves: {
          visible: [[1, 1, 3, 1], [1, 2, 7, 2, 7, 7, 1, 7, 1, 2]],
          hidden: [[2, 3, 6, 3]],
          tangent: [[1, 4.5, 7, 4.5]],
          bend: [[3, 2, 3, 7]],
          hatch: [[8, 2, 12, 2, 12, 6, 8, 6], [9, 3, 11, 3, 11, 5, 9, 5]], // a square with a square hole
        },
      },
      {
        id: 'v2', label: 'DETAIL B', sublabel: 'SCALE 1:2', labelAt: [14, 9.8], clip: { cx: 14, cy: 8, r: 1 },
        curves: {
          visible: [[12.5, 8, 15.5, 8], [14, 6.5, 14, 9.5], [12.5, 8.5, 15.5, 8.5, 15.5, 7.5, 12.5, 7.5]],
          hatch: [[13.5, 7.5, 14.5, 7.5, 14.5, 8.5, 13.5, 8.5]],
        },
      },
    ],
    marks: [
      { id: 'm1', kind: 'section', a: [2, 3], b: [6, 3], dir: [0, 1], label: 'A' },
      { id: 'm2', kind: 'detail', cx: 14, cy: 8, r: 1, label: 'B' },
      { id: 'm3', kind: 'centermark', cx: 12, cy: 4 },
      { id: 'm4', kind: 'centerline', a: [1, 8], b: [7, 8] },
    ],
    dims: [
      { id: 'dh', kind: 'linear', orient: 'h', a: [1, 7], b: [7, 7], at: [4, 7.6], text: '10 11/16' },
      {
        id: 'dv', kind: 'linear', orient: 'v', a: [1, 2], b: [1, 7], at: [0.6, 4],
        text: { prefix: '', whole: '36', num: '1', den: '16', suffix: 'in' },
      },
      { id: 'da', kind: 'linear', orient: 'aligned', a: [1, 2], b: [7, 7], at: [4, 3], text: '24in' },
      {
        id: 'dd', kind: 'diameter', c: [14, 8], r: 0.5, at: [15.2, 6.2],
        text: { prefix: 'Ø', whole: '2', num: '1', den: '2', suffix: '' },
      },
      { id: 'dr', kind: 'radius', c: [14, 8], r: 0.5, at: [12.8, 6.6], text: 'R1 1/4' },
      { id: 'dg', kind: 'angular', c: [5, 5], a: [8, 5], b: [5, 2], at: [7, 3], text: '90°' },
    ],
    notes: [
      { id: 'n1', x: 8, y: 8, text: 'NOTE 1\nSECOND LINE', leader: [7, 7] },
      { id: 'n2', x: 8, y: 9, text: 'RED NOTE', color: '#d00000' },
    ],
    balloons: [{ id: 'b1', x: 5, y: 9, text: '12', leader: [4.5, 8] }],
    tables: [
      {
        id: 't1', x: 10, y: 1, title: 'PARTS LIST',
        columns: [
          { key: 'item', label: 'ITEM', w: 0.5, align: 'center' }, { key: 'qty', label: 'QTY', w: 0.5, align: 'center' },
          { key: 'desc', label: 'PART NAME', w: 2.5, align: 'left' }, { key: 'len', label: 'LENGTH', w: 1, align: 'right' },
        ],
        rows: [
          { item: 1, qty: 2, desc: 'ANSI_AISC C6X13', len: 'L=250"' },
          { item: 2, qty: 4, desc: '3/16" PLATE', len: '12' },
          { item: 3, qty: 1, desc: 'A VERY LONG PART DESCRIPTION THAT CANNOT POSSIBLY FIT', len: '5' },
        ],
      },
    ],
  };
}

const FULL = exportAndRead(fullSheet());
const LAYER_NAMES = ['BORDER', 'TITLE', 'HEADING', 'VISIBLE', 'HIDDEN', 'TANGENT', 'BEND', 'HATCH', 'DIM', 'DIMTEXT', 'NOTES', 'NOTES_RED',
  'BALLOONS', 'TABLES', 'MARKS', 'VIEWLABELS'];
// (0.64.0) a duct plan's layers: always defined, fed only by a sheet with a duct plan (test/drawing-shop.test.mjs)
// (0.65.0) and its labels (test/drawing-labels.test.mjs); (0.67.0) revision clouds (test/drawing-revisions.test.mjs); (0.72.0) drafting on the sheet (test/drawing-draft.test.mjs); (0.91.0) hangers'
// rod lengths and (0.92.0) a duct section's sizes and heights (test/drawing-ductsection.test.mjs)
const PLAN_LAYER_NAMES = ['DUCT-FITTING', 'DUCT-CAP', 'DUCT-MARKS', 'DUCT-MARKS-DN', 'DEVICES', 'FLEX', 'DUCT-LINER', 'BACKGROUND', 'BACKGROUND-GRID', 'BACKGROUND-TEXT', 'MATCHLINE', 'DUCT-LABELS', 'HANGERS', 'SECTION-TEXT', 'REVISIONS',
  'DRAFT-THIN', 'DRAFT-MEDIUM', 'DRAFT-WIDE', 'DRAFT-HIDDEN', 'DRAFT-CENTER', 'DRAFT-PHANTOM', 'DRAFT-DASHED', 'DRAFT-OVERHEAD', 'DRAFT-MATCHLINE', 'DRAFT-FILL', 'DRAFT-HATCH', 'DRAFT-MASK', 'DRAFT-TEXT',
  // (0.113.0) the shop symbols, welds and break lines / trails (test/drawing-shopsyms.test.mjs)
  'SYMBOLS', 'WELDS', 'SYMBOLS-PHANTOM'];

// ───────────────────────────── file level ─────────────────────────────

test('sheetToDXF: a full sheet reads back as inches with every layer defined and no warnings', () => {
  const { d, text } = FULL;
  assert.equal(typeof text, 'string');
  assert.ok(text.startsWith('  0\nSECTION'), 'ASCII DXF');
  assert.ok(text.includes('AC1009'), 'R12 by default');
  assert.deepEqual(d.warnings, []);
  assert.equal(d.units, 'in');
  for (const name of [...LAYER_NAMES, ...PLAN_LAYER_NAMES]) assert.ok(d.layers.includes(name), `layer ${name} is defined`);
  assert.deepEqual(SHEET_LAYERS.map((l) => l.name), [...LAYER_NAMES, ...PLAN_LAYER_NAMES]);
  assert.ok(Object.isFrozen(SHEET_LAYERS));
  // every layer has something on it except the ones this sheet never feeds
  for (const name of LAYER_NAMES) assert.ok(d.entities.some((e) => e.layer === name), `layer ${name} has entities`);
});

test('sheetToDXF: layer colours (ACI) and linetypes - HIDDEN is DASHED and BEND is CENTER in the LAYER table', () => {
  const want = {
    BORDER: [7, 'CONTINUOUS'], TITLE: [7, 'CONTINUOUS'], HEADING: [7, 'CONTINUOUS'], VISIBLE: [7, 'CONTINUOUS'], HIDDEN: [8, 'DASHED'],
    TANGENT: [8, 'CONTINUOUS'], BEND: [3, 'CENTER'], HATCH: [8, 'CONTINUOUS'], DIM: [7, 'CONTINUOUS'], DIMTEXT: [7, 'CONTINUOUS'],
    NOTES: [7, 'CONTINUOUS'], NOTES_RED: [1, 'CONTINUOUS'], BALLOONS: [7, 'CONTINUOUS'], TABLES: [7, 'CONTINUOUS'],
    MARKS: [7, 'CONTINUOUS'], VIEWLABELS: [7, 'CONTINUOUS'],
  };
  for (const [name, [color, ltype]] of Object.entries(want)) {
    const rec = rawLayer(FULL.text, name);
    assert.ok(rec, `${name} has a raw LAYER record`);
    assert.equal(rec[62], String(color), `${name} colour`);
    assert.equal(rec[6], ltype, `${name} linetype in the raw text`);
    assert.deepEqual([FULL.d.layerInfo[name].color, FULL.d.layerInfo[name].linetype], [color, ltype], `${name} as the reader sees it`);
  }
  // the linetypes they name are defined in the LTYPE table
  for (const lt of ['DASHED', 'CENTER']) assert.ok(rawPairs(FULL.text).some(([c, v]) => c === 2 && v === lt), `${lt} is defined`);
  // nothing overrides the layer linetype per entity (group 6 appears only in the LTYPE-less records: LAYER table entries)
  const ent = FULL.text.slice(FULL.text.indexOf('ENTITIES'));
  assert.ok(!/\n {2}6\n/.test(ent), 'entities are BYLAYER');
});

test('sheetToDXF: no NaN, no exponent numbers, every real in plain fixed notation (R12 and R2000)', () => {
  assertCleanNumbers(FULL.text);
  const r2000 = sheetToDXF(fullSheet(), { version: 'R2000' });
  assertCleanNumbers(r2000);
  // coordinates far from the origin and tiny sizes still avoid exponent form
  const extreme = sheetToDXF({
    w: 1e8, h: 1e8, views: [{ curves: { visible: [[1e-9, 1e-9, 2e-9, 5e-9, 123456789.123456789, 5e8]] } }],
    notes: [{ x: 1e8, y: 1e-8, text: 'far', size: 1e-7 }],
  });
  assertCleanNumbers(extreme);
});

test('sheetToDXF: R2000 holds the same entities as R12', () => {
  const r2000 = sheetToDXF(fullSheet(), { version: 'R2000' });
  assert.ok(r2000.includes('AC1015'));
  const d2 = readDXF(r2000);
  assert.deepEqual(d2.warnings, []);
  assert.equal(d2.entities.length, FULL.d.entities.length);
  const key = (e) => `${e.layer}/${e.type}`;
  const count = (d) => d.entities.reduce((m, e) => m.set(key(e), (m.get(key(e)) || 0) + 1), new Map());
  assert.deepEqual([...count(d2)].sort(), [...count(FULL.d)].sort());
  assert.throws(() => sheetToDXF(fullSheet(), { version: 'R13' }), RangeError, 'an unknown version is writeDXF\'s to reject');
});

test('sheetToDXF: only a sheet that is not an object throws (TypeError)', () => {
  for (const bad of [undefined, null, 5, 'sheet', true, Symbol('s')]) assert.throws(() => sheetToDXF(bad), TypeError, String(bad));
  assert.doesNotThrow(() => sheetToDXF({}));
  assert.doesNotThrow(() => sheetToDXF([]));
  assert.doesNotThrow(() => sheetToDXF({}, null));
  assert.doesNotThrow(() => sheetToDXF({}, 'opts'));
  assert.doesNotThrow(() => sheetToDXF({}, { include: 5 }));
});

test('sheetToDXF: pure - the sheet is not modified and the same sheet gives the same file', () => {
  const sheet = fullSheet();
  const before = JSON.stringify(sheet);
  const a = sheetToDXF(sheet);
  assert.equal(JSON.stringify(sheet), before);
  assert.equal(sheetToDXF(sheet), a);
  assert.equal(sheetToDXF(fullSheet()), a);
});

// ───────────────────────────── coordinates ─────────────────────────────

test('coordinates: y is flipped about the sheet height (a visible LINE from paper (1,1) to (3,1) comes back at y = 10)', () => {
  const lines = ents(FULL.d, 'VISIBLE', 'line');
  assert.ok(lines.some((e) => sameSeg(e, [1, 10], [3, 10])), 'the LINE sits at y = 10');
  assert.ok(!lines.some((e) => sameSeg(e, [1, 1], [3, 1])), 'and not at y = 1');
  // the 5-point visible polyline stays one open polyline, flipped
  const poly = ents(FULL.d, 'VISIBLE', 'polyline').filter((e) => e.pts.length === 5);
  assert.equal(poly.length, 1);
  assert.equal(poly[0].closed, false);
  const want = [dx(1, 2), dx(7, 2), dx(7, 7), dx(1, 7), dx(1, 2)];
  poly[0].pts.forEach((p, i) => nearPt(p, want[i], 1e-6, `vertex ${i}`));
  // another sheet height moves everything with it
  const tall = readDXF(sheetToDXF({ w: 17, h: 20, views: [{ curves: { visible: [[1, 1, 3, 1]] } }] }, NO_EXPORT));
  assert.ok(hasLine(tall, 'VISIBLE', [1, 19], [3, 19]));
  // a missing or invalid height means 11
  for (const h of [undefined, 0, -3, NaN, 'tall', Infinity, 1e300]) {
    const back = readDXF(sheetToDXF({ h, views: [{ curves: { visible: [[1, 1, 3, 1]] } }] }, NO_EXPORT));
    assert.ok(hasLine(back, 'VISIBLE', [1, 10], [3, 10]), `h = ${h}`);
  }
});

test('border: the rectangle and four inward centre ticks are closed polylines on BORDER', () => {
  const polys = ents(FULL.d, 'BORDER', 'polyline');
  assert.equal(polys.length, 5);
  assert.ok(polys.every((p) => p.closed));
  const rect = polys.filter((p) => p.pts.length === 4);
  assert.equal(rect.length, 1);
  const sorted = (pts) => pts.map((p) => p.map((v) => Math.round(v * 1e4) / 1e4).join(',')).sort();
  assert.deepEqual(sorted(rect[0].pts), sorted([[0.375, 0.375], [16.625, 0.375], [16.625, 10.625], [0.375, 10.625]]));
  // ticks: 0.12 wide, 0.15 long, apex pointing into the sheet from the middle of each edge
  const ticks = polys.filter((p) => p.pts.length === 3);
  assert.equal(ticks.length, 4);
  const apexes = ticks.map((t) => {
    // the apex is the vertex not on the border line: the one farthest from the other two edges' common line
    const xs = t.pts.map((p) => p[0]);
    const ys = t.pts.map((p) => p[1]);
    const flatX = xs.filter((x) => Math.abs(x - xs[0]) < 1e-9).length === 2;
    const lone = (vals, v) => vals.filter((x) => Math.abs(x - v) < 1e-9).length === 1;
    return flatX ? t.pts.find((p) => lone(xs, p[0])) : t.pts.find((p) => lone(ys, p[1]));
  });
  const want = [[8.5, 10.475], [16.475, 5.5], [8.5, 0.525], [0.525, 5.5]];
  for (const w of want) assert.ok(apexes.some((a) => Math.hypot(a[0] - w[0], a[1] - w[1]) < 1e-6), `a tick points inward at ${w}`);
});

// ───────────────────────────── title block and heading ─────────────────────────────

test('title block: every cell is a closed polyline, labels are 0.06 high, values keep the SVG size, the logo is skipped', () => {
  const { d, text } = FULL;
  const boxes = ents(d, 'TITLE', 'polyline');
  assert.equal(boxes.length, 14, '12 field cells + the logo cell + the outline');
  assert.ok(boxes.every((b) => b.closed && b.pts.length === 4));
  const width = (b) => Math.max(...b.pts.map((p) => p[0])) - Math.min(...b.pts.map((p) => p[0]));
  const outline = boxes.find((b) => Math.abs(width(b) - 7.5) < 1e-6);
  assert.ok(outline, 'the whole block: 7.5 x 1.6 at the bottom right (paper y 9.025 .. 10.625)');
  for (const p of [[9.125, 1.975], [16.625, 1.975], [16.625, 0.375], [9.125, 0.375]]) {
    assert.ok(outline.pts.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-6), `outline corner ${p}`);
  }
  // the tiny caps labels
  const caps = ['APPROVED', 'CHECKED', 'DRAWN', 'PROJECT', 'TITLE', 'SIZE', 'CODE', 'DWG NO', 'REV', 'SCALE', 'WEIGHT', 'SHEET'];
  for (const c of caps) {
    const t = findText(d, 'TITLE', c);
    assert.equal(t.h, 0.06, `${c} label height`);
    assert.equal(t.align, 'left');
  }
  nearPt(
    findText(d, 'TITLE', 'APPROVED').p, dx(9.125 + 0.04, 9.025 + 0.08), 1e-6,
    'APPROVED label sits 0.04 / 0.08 inside its cell corner',
  );
  // values: the sizes render.js uses (0.12 default, 0.13 PROJECT, 0.16 TITLE)
  const sizes = { JD: 0.12, KL: 0.12, 'Sam Drafter': 0.12, '10/2/2026': 0.12, 'JOB 1042': 0.13, 'FAN SKID': 0.16, B: 0.12, C1: 0.12,
    'D-100': 0.12, A: 0.12, '1:12': 0.12, '120 lb': 0.12, '1/3': 0.12 };
  for (const [v, size] of Object.entries(sizes)) assert.equal(findText(d, 'TITLE', v).h, size, `value "${v}"`);
  // the company line is centred in the logo cell, the logo itself cannot be written
  const co = findText(d, 'TITLE', 'Shop Co');
  assert.equal(co.align, 'center');
  nearPt(co.p, dx(9.125 + 2.2 + 2.3 / 2, 9.025 + 1.6 - 0.12), 1e-6, 'company position');
  assert.ok(!text.includes('data:image') && !text.includes('AAAA'), 'no image data in the file');
  assert.equal(ents(d, 'TITLE', 'text').length, 12 + 13 + 1, '12 labels, 13 value lines (DRAWN holds two) and the company');
});

test('heading: bold centred text and its underline on HEADING', () => {
  const t = ents(FULL.d, 'HEADING', 'text');
  assert.equal(t.length, 1);
  assert.equal(t[0].text, 'JOB 1042 FAN SKID');
  assert.equal(t[0].align, 'center');
  assert.equal(t[0].h, 0.28);
  nearPt(t[0].p, dx(8.5, 0.85), 1e-6, 'heading anchor');
  const half = (0.6 * 0.28 * 17) / 2;
  const lines = ents(FULL.d, 'HEADING', 'line');
  assert.equal(lines.length, 1);
  assert.ok(sameSeg(lines[0], dx(8.5 - half, 0.9), dx(8.5 + half, 0.9)), 'underline 0.05 below the baseline, as wide as the text');
  // a long heading shrinks to fit inside the border; no heading, no entities
  const long = readDXF(sheetToDXF({ heading: 'X'.repeat(120) }, NO_EXPORT));
  near(ents(long, 'HEADING', 'text')[0].h, (17 - 0.75 - 0.5) / (0.6 * 120), 1e-6, '120 characters shrink to fit between the borders');
  assert.equal(ents(readDXF(sheetToDXF({ heading: '' })), 'HEADING').length, 0);
});

// ───────────────────────────── views ─────────────────────────────

test('views: visible / hidden / tangent / bend curves go to their own layers (2-point ones as LINE, longer ones as open POLYLINE)', () => {
  const { d } = FULL;
  assert.ok(hasLine(d, 'HIDDEN', dx(2, 3), dx(6, 3)));
  assert.ok(hasLine(d, 'TANGENT', dx(1, 4.5), dx(7, 4.5)));
  assert.ok(hasLine(d, 'BEND', dx(3, 2), dx(3, 7)));
  assert.equal(ents(d, 'HIDDEN').length, 1);
  assert.equal(ents(d, 'TANGENT').length, 1);
  assert.equal(ents(d, 'BEND').length, 1);
  // a 3-point curve stays one polyline with all its vertices
  const back = readDXF(sheetToDXF({ views: [{ curves: { bend: [[1, 1, 2, 3, 5, 2]] } }] }, NO_EXPORT));
  const p = ents(back, 'BEND', 'polyline');
  assert.equal(p.length, 1);
  assert.equal(p[0].closed, false);
  assert.deepEqual(p[0].pts.map((q) => q.map((v) => Math.round(v * 1e6) / 1e6)), [dx(1, 1), dx(2, 3), dx(5, 2)]);
  // repeated points collapse; a curve that is a single point draws nothing
  const dup = readDXF(sheetToDXF({ views: [{ curves: { visible: [[1, 1, 1, 1, 3, 1, 3, 1], [5, 5, 5, 5]] } }] }, NO_EXPORT));
  assert.equal(ents(dup, 'VISIBLE').length, 1);
  assert.ok(hasLine(dup, 'VISIBLE', dx(1, 1), dx(3, 1)));
});

test('views: label with its underline and the sublabel on VIEWLABELS at the SVG positions', () => {
  const { d } = FULL;
  const labels = textsOn(d, 'VIEWLABELS').sort();
  assert.deepEqual(labels, ['DETAIL B', 'FRONT VIEW', 'SCALE 1:12', 'SCALE 1:2']);
  const lab = findText(d, 'VIEWLABELS', 'FRONT VIEW');
  assert.deepEqual([lab.align, lab.h], ['center', 0.14]);
  nearPt(lab.p, dx(4, 8.4), 1e-6, 'label');
  const sub = findText(d, 'VIEWLABELS', 'SCALE 1:12');
  assert.deepEqual([sub.align, sub.h], ['center', 0.11]);
  nearPt(sub.p, dx(4, 8.4 + 0.19), 1e-6, 'sublabel sits 0.19 below the label');
  const half = (0.6 * 0.14 * 10) / 2;
  assert.ok(hasLine(d, 'VIEWLABELS', dx(4 - half, 8.4 + 0.035), dx(4 + half, 8.4 + 0.035)), 'underline 0.035 below the baseline');
  assert.equal(ents(d, 'VIEWLABELS', 'line').length, 2, 'one underline per label');
  // with no labelAt the label goes 0.35 below the view, centred
  const auto = readDXF(sheetToDXF({ views: [{ label: 'AUTO', curves: { visible: [[2, 2, 6, 2, 6, 5]] } }] }, NO_EXPORT));
  nearPt(findText(auto, 'VIEWLABELS', 'AUTO').p, dx(4, 5.35), 1e-6, 'auto label');
});

// ───────────────────────────── hatching ─────────────────────────────

/** The HATCH layer of a sheet that holds just these hatch polygons (paper coordinates, flat lists). */
function hatchOf(polys) {
  const { d } = exportAndRead({ views: [{ curves: { hatch: polys } }] }, NO_EXPORT);
  const toPaper = (p) => [p[0], H - p[1]];
  return {
    d,
    outlines: ents(d, 'HATCH', 'polyline'),
    lines: ents(d, 'HATCH', 'line').map((e) => ({
      a: e.a,
      b: e.b,
      mid: toPaper([(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2]),
      len: Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]),
    })),
  };
}

/** Checks every property of a hatch result: 45 degrees, midpoints inside the even-odd region, 0.1" spacing, length ~ area / 0.1. */
function assertHatch(polys, expectedArea, label) {
  const rings = polys.map(flatToRing);
  const { outlines, lines } = hatchOf(polys);
  assert.equal(outlines.length, polys.length, `${label}: one closed outline per polygon`);
  assert.ok(outlines.every((o) => o.closed), `${label}: outlines are closed`);
  assert.ok(lines.length > 10, `${label}: has hatch lines`);
  for (const l of lines) {
    const rise = (l.b[0] - l.a[0]) - (l.b[1] - l.a[1]);
    assert.ok(Math.abs(rise) < 1e-5 && Math.abs(l.b[0] - l.a[0]) > 1e-6, `${label}: 45 degrees, rising to the right`);
    if (l.len > 1e-3) assert.ok(insideEvenOdd(l.mid, rings), `${label}: midpoint ${l.mid} is inside the region`);
  }
  // lines are 0.1" apart across their length: x - y over sqrt(2) is constant along a line and steps by 0.1
  const levels = [...new Set(lines.map((l) => Math.round(((l.a[0] - l.a[1]) / Math.SQRT2) * 1e5)))].sort((p, q) => p - q);
  for (let i = 1; i < levels.length; i++) near(levels[i] - levels[i - 1], 1e4, 3, `${label}: spacing between line ${i - 1} and ${i}`);
  const total = lines.reduce((s, l) => s + l.len, 0);
  const want = expectedArea / 0.1;
  assert.ok(Math.abs(total - want) / want < 0.04, `${label}: total hatch length ${total.toFixed(3)} is ~ area / 0.1 = ${want.toFixed(3)}`);
  return { lines, levels };
}

test('hatch: a square with a square hole is hatched at 45 degrees, 0.1 apart, and nothing crosses the hole', () => {
  const polys = [[2, 2, 6, 2, 6, 6, 2, 6], [3, 3, 5, 3, 5, 5, 3, 5]];
  const { lines } = assertHatch(polys, 16 - 4, 'square with hole');
  const holeBox = (p) => p[0] > 3 && p[0] < 5 && p[1] > 3 && p[1] < 5;
  assert.equal(lines.filter((l) => holeBox(l.mid)).length, 0, 'no midpoint inside the hole');
  // lines through the hole are cut in two
  const levelOf = (l) => Math.round(((l.a[0] - l.a[1]) / Math.SQRT2) * 1e5);
  const byLevel = new Map();
  for (const l of lines) byLevel.set(levelOf(l), (byLevel.get(levelOf(l)) || 0) + 1);
  assert.ok([...byLevel.values()].some((n) => n === 2), 'a line crossing the hole is two pieces');
  assert.ok([...byLevel.values()].every((n) => n <= 2));
  // outline vertices are the polygons (flipped)
  const { outlines } = hatchOf(polys);
  assert.ok(outlines.some((o) => o.pts.length === 4 && o.pts.every((p) => p[0] >= 2 - 1e-9 && p[0] <= 6 + 1e-9)));
  // and the SVG pattern's phase: one line sits at x + y = sqrt(2) * (0.05 + 0.1 k) on the paper
  const onGrid = lines.every((l) => {
    const k = ((l.mid[0] + l.mid[1]) / Math.SQRT2 - 0.05) / 0.1;
    return Math.abs(k - Math.round(k)) < 1e-4;
  });
  assert.ok(onGrid, 'hatch lines sit on the same grid as the SVG hatch pattern');
});

test('hatch: concave, overlapping and 45 degree shapes follow the even-odd rule', () => {
  // an L shape
  assertHatch([[1, 1, 5, 1, 5, 3, 3, 3, 3, 5, 1, 5]], 12, 'L shape');
  // two overlapping squares: the overlap is a hole under even-odd (9 + 9 - 2 * 1)
  const overlap = [[1, 1, 4, 1, 4, 4, 1, 4], [3, 3, 6, 3, 6, 6, 3, 6]];
  const { lines } = assertHatch(overlap, 16, 'overlapping squares');
  const inOverlap = (l) => l.mid[0] > 3.02 && l.mid[0] < 3.98 && l.mid[1] > 3.02 && l.mid[1] < 3.98;
  assert.equal(lines.filter(inOverlap).length, 0, 'the overlap is empty');
  // a diamond whose edges run along the hatch direction
  assertHatch([[4, 1, 7, 4, 4, 7, 1, 4]], 18, 'diamond');
  // a polygon repeating its first point as the last one is the same polygon
  const closed = hatchOf([[2, 2, 6, 2, 6, 6, 2, 6, 2, 2]]);
  assert.equal(closed.outlines[0].pts.length, 4);
  assert.equal(closed.lines.length, hatchOf([[2, 2, 6, 2, 6, 6, 2, 6]]).lines.length);
  // clockwise and counter-clockwise give the same hatch
  assert.equal(hatchOf([[2, 6, 6, 6, 6, 2, 2, 2]]).lines.length, closed.lines.length);
});

test('hatch: a vertex lying exactly on a hatch line is counted once (no gap, no overshoot)', () => {
  // the line k = 20 has x + y = c; put the triangle's middle vertex A exactly on it
  const step = 0.1 * Math.SQRT2;
  const phase = step / 2;
  const c = phase + 20 * step;
  const A = [c / 2, c / 2];
  assert.equal(A[0] + A[1], c, 'the vertex sum is exactly the line value');
  const B = [A[0] + 2, A[1] + 0.5]; // above the line
  const C = [A[0] + 0.5, A[1] - 2]; // below the line
  const { lines } = hatchOf([[...A, ...B, ...C]]);
  const level = Math.round(((A[0] - (H - A[1])) / Math.SQRT2) * 1e5); // DXF level of that line
  const onLine = lines.filter((l) => Math.round(((l.a[0] - l.a[1]) / Math.SQRT2) * 1e5) === level);
  assert.equal(onLine.length, 1, 'exactly one piece on the line through the vertex');
  const end = [onLine[0].a, onLine[0].b].map((p) => [p[0], H - p[1]]);
  assert.ok(end.some((p) => Math.hypot(p[0] - A[0], p[1] - A[1]) < 1e-5), 'one end is the vertex itself');
  // the other end is on edge B-C
  const other = end.find((p) => Math.hypot(p[0] - A[0], p[1] - A[1]) >= 1e-5);
  assert.ok(distSeg(other, B, C) < 1e-5, 'the other end lies on the opposite edge');
  // every piece in the whole triangle sits inside it
  const ring = flatToRing([...A, ...B, ...C]);
  for (const l of lines) if (l.len > 1e-3) assert.ok(insideEvenOdd(l.mid, [ring]));
});

test('hatch: degenerate polygons draw nothing and huge ones keep their outline without a flood of lines', () => {
  assert.equal(hatchOf([[1, 1, 2, 2]]).outlines.length, 0, 'two points are not a polygon');
  assert.equal(hatchOf([[1, 1, 2, 2, 3, 3]]).lines.length, 0, 'collinear points enclose nothing');
  assert.equal(hatchOf([[1, 1, 1, 1, 1, 1, 1, 1]]).outlines.length, 0);
  const huge = hatchOf([[0, 0, 1e6, 0, 1e6, 1e6, 0, 1e6]]);
  assert.equal(huge.outlines.length, 1);
  assert.equal(huge.lines.length, 0, 'beyond the cap the region is outlined only');
});

// ───────────────────────────── detail views (clip) ─────────────────────────────

test('detail view: every curve is cut to the clip circle, which is added on VISIBLE', () => {
  const { d } = FULL;
  const circles = ents(d, 'VISIBLE', 'circle');
  assert.equal(circles.length, 1);
  nearPt(circles[0].c, dx(14, 8), 1e-6, 'clip circle centre');
  assert.equal(circles[0].r, 1);
  const centre = dx(14, 8);
  const detail = ents(d, 'VISIBLE').filter((e) => e.type !== 'circle' && (e.type === 'line' ? e.a[0] : e.pts[0][0]) > 12);
  assert.equal(detail.length, 4, 'two straight lines and the two chords of the long rectangle');
  const verts = detail.flatMap((e) => (e.type === 'line' ? [e.a, e.b] : e.pts));
  for (const p of verts) assert.ok(Math.hypot(p[0] - centre[0], p[1] - centre[1]) <= 1 + 1e-6, `vertex ${p} is inside the circle`);
  // the straight lines are cut where they cross the circle
  assert.ok(hasLine(d, 'VISIBLE', dx(13, 8), dx(15, 8)));
  assert.ok(hasLine(d, 'VISIBLE', dx(14, 7), dx(14, 9)));
  // the rectangle's top and bottom runs survive as chords (x = 14 +- sqrt(1 - 0.25)), its right side is gone
  const r = Math.sqrt(0.75);
  assert.ok(hasLine(d, 'VISIBLE', dx(14 - r, 8.5), dx(14 + r, 8.5)));
  assert.ok(hasLine(d, 'VISIBLE', dx(14 + r, 7.5), dx(14 - r, 7.5)));
  assert.ok(!detail.some((e) => e.type === 'line' && Math.abs(e.a[0] - 15.5) < 0.01), 'the part outside the circle is gone');
  // the unclipped view next to it is untouched
  assert.ok(hasLine(d, 'VISIBLE', dx(1, 1), dx(3, 1)));
  // the hatch of the detail lies inside the circle: its square is entirely inside, so it stays a closed polyline
  const sq = ents(d, 'HATCH', 'polyline').filter((p) => p.pts.every((q) => q[0] > 12));
  assert.equal(sq.length, 1);
  assert.ok(sq[0].closed && sq[0].pts.length === 4);
});

test('detail view: polylines are split where they leave and re-enter, geometry fully outside is dropped, a bad clip is ignored', () => {
  const view = (curves, clip = { cx: 5, cy: 5, r: 1 }) => ({ views: [{ clip, curves }] });
  // leaves through x = 6 and comes back along y = 5.5
  const a = readDXF(sheetToDXF(view({ visible: [[4.5, 5, 8, 5, 8, 5.5, 5, 5.5]] }), NO_EXPORT));
  const pieces = ents(a, 'VISIBLE').filter((e) => e.type !== 'circle');
  assert.equal(pieces.length, 2, 'two pieces');
  assert.ok(hasLine(a, 'VISIBLE', dx(4.5, 5), dx(6, 5)));
  const back = Math.sqrt(1 - 0.25);
  assert.ok(hasLine(a, 'VISIBLE', dx(5 + back, 5.5), dx(5, 5.5)));
  // a polyline that stays inside across several vertices is one piece with all its vertices
  const inner = readDXF(sheetToDXF(view({ visible: [[4.6, 5, 5, 5.3, 5.4, 5, 5, 4.7]] }), NO_EXPORT));
  const one = ents(inner, 'VISIBLE', 'polyline');
  assert.equal(one.length, 1);
  assert.equal(one[0].pts.length, 4);
  // one that enters through the circle, turns inside and leaves again is cut at both ends of one polyline
  const through = readDXF(sheetToDXF(view({ visible: [[3, 5, 5, 5, 5, 5.5, 7, 5.5]] }), NO_EXPORT));
  const pol = ents(through, 'VISIBLE', 'polyline');
  assert.equal(pol.length, 1);
  assert.equal(pol[0].pts.length, 4);
  nearPt(pol[0].pts[0], dx(4, 5), 1e-6, 'enters at x = 4');
  nearPt(pol[0].pts[3], dx(5 + back, 5.5), 1e-6, 'leaves at the circle');
  // completely outside, or only touching the circle: nothing
  const none = readDXF(sheetToDXF(view({ visible: [[0, 0, 1, 1], [8, 0, 8, 9], [4, 4, 6, 4]] }), NO_EXPORT));
  assert.equal(ents(none, 'VISIBLE').filter((e) => e.type !== 'circle').length, 0);
  assert.equal(ents(none, 'VISIBLE', 'circle').length, 1, 'the clip circle itself is still there');
  // a clip that is not a valid circle clips nothing and adds no circle
  for (const bad of [{ cx: 5, cy: 5, r: 0 }, { cx: 5, cy: 5, r: -1 }, { cx: NaN, cy: 5, r: 1 }, { cx: 5, cy: 5 }, 'circle']) {
    const r2 = readDXF(sheetToDXF(view({ visible: [[0, 0, 9, 0]] }, bad), NO_EXPORT));
    assert.ok(hasLine(r2, 'VISIBLE', dx(0, 0), dx(9, 0)), JSON.stringify(bad));
    assert.equal(ents(r2, 'VISIBLE', 'circle').length, 0, JSON.stringify(bad));
  }
  // hatch outlines are clipped too (open pieces), and hatch lines stay inside the circle
  const hat = readDXF(sheetToDXF(view({ hatch: [[3, 3, 7, 3, 7, 7, 3, 7]] }), NO_EXPORT));
  for (const e of ents(hat, 'HATCH')) {
    const vs = e.type === 'line' ? [e.a, e.b] : e.pts;
    for (const p of vs) assert.ok(Math.hypot(p[0] - 5, p[1] - (H - 5)) <= 1 + 1e-6);
    if (e.type === 'polyline') assert.equal(e.closed, false, 'a clipped outline is no longer closed');
  }
  assert.ok(ents(hat, 'HATCH', 'line').length > 5);
  // the polygon covers the whole circle, so the hatch fills the disk: total length ~ pi / 0.1
  const total = ents(hat, 'HATCH', 'line').reduce((s, e) => s + Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]), 0);
  assert.ok(Math.abs(total - Math.PI / 0.1) / (Math.PI / 0.1) < 0.05, `disk hatch length ${total}`);
});

/** mulberry32 */
function prng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('detail view: random polylines are clipped exactly - what is inside the circle stays, what is outside goes', () => {
  const rnd = prng(20261002);
  const clip = { cx: 8, cy: 5.5, r: 2 };
  for (let n = 0; n < 40; n++) {
    const count = 3 + Math.floor(rnd() * 6);
    const flat = [];
    for (let i = 0; i < count; i++) flat.push(3 + rnd() * 10, 1 + rnd() * 9);
    const back = readDXF(sheetToDXF({ views: [{ clip, curves: { visible: [flat] } }] }, NO_EXPORT));
    const pieces = ents(back, 'VISIBLE').filter((e) => e.type !== 'circle').map((e) => (e.type === 'line' ? [e.a, e.b] : e.pts));
    const centre = dx(clip.cx, clip.cy);
    for (const p of pieces.flat()) {
      assert.ok(Math.hypot(p[0] - centre[0], p[1] - centre[1]) <= clip.r + 1e-5, `case ${n}: a vertex outside the circle`);
    }
    const distToPieces = (q) => Math.min(Infinity, ...pieces.map((pc) => Math.min(...pc.slice(1).map((v, i) => distSeg(q, pc[i], v)))));
    for (let i = 0; i + 3 < flat.length; i += 2) {
      for (let s = 0; s <= 200; s++) {
        const t = s / 200;
        const q = dx(flat[i] + (flat[i + 2] - flat[i]) * t, flat[i + 1] + (flat[i + 3] - flat[i + 1]) * t);
        const depth = clip.r - Math.hypot(q[0] - centre[0], q[1] - centre[1]); // > 0 inside
        if (depth > 1e-3) assert.ok(distToPieces(q) < 1e-5, `case ${n}: a point inside the circle is missing from the output`);
        else if (depth < -1e-3) assert.ok(distToPieces(q) > 1e-4, `case ${n}: a point outside the circle was kept`);
      }
    }
  }
});

// ───────────────────────────── marks ─────────────────────────────

test('marks: the section mark is lines, closed triangle arrowheads and letters on MARKS, flipped', () => {
  const { d } = FULL;
  const L = layoutMark(fullSheet().marks[0]);
  // chain line, heavy ends, shafts (hand values: a = (2,3), b = (6,3), dir = down the sheet)
  assert.ok(hasLine(d, 'MARKS', dx(2, 3), dx(6, 3)), 'chain line');
  assert.ok(hasLine(d, 'MARKS', dx(2, 3), dx(2.3, 3)) && hasLine(d, 'MARKS', dx(6, 3), dx(5.7, 3)), '0.3 heavy ends');
  assert.ok(hasLine(d, 'MARKS', dx(2, 3), dx(2, 3.4)) && hasLine(d, 'MARKS', dx(6, 3), dx(6, 3.4)), '0.4 shafts');
  assert.equal(L.segments.length, 5);
  // arrowheads: closed triangles with the tip at E + dir * 0.4, 0.16 long and 0.1 wide
  const tris = closedTris(d, 'MARKS');
  assert.equal(tris.length, 2);
  [2, 6].forEach((x, i) => {
    const t = tris.find((tr) => tr.pts.some((p) => Math.abs(p[0] - x) < 1e-6 && Math.abs(p[1] - (H - 3.4)) < 1e-6));
    assert.ok(t, `arrowhead ${i} has its tip at (${x}, 3.4)`);
    const base = t.pts.filter((p) => Math.abs(p[1] - (H - 3.24)) < 1e-6);
    assert.equal(base.length, 2, 'base 0.16 back from the tip');
    near(Math.abs(base[0][0] - base[1][0]), 0.1, 1e-6, 'base width');
  });
  // letters: bold 0.22, centred 0.62 along dir from each end, baseline 0.08 lower; not rotated
  const letters = ents(d, 'MARKS', 'text').filter((t) => t.text === 'A');
  assert.equal(letters.length, 2);
  for (const [t, x] of [[letters.find((l) => l.p[0] < 4), 2], [letters.find((l) => l.p[0] > 4), 6]]) {
    nearPt(t.p, dx(x, 3.62 + 0.08), 1e-6, 'section letter');
    assert.deepEqual([t.h, t.align, t.rot], [0.22, 'center', 0]);
  }
});

test('marks: detail circle and letter, centre mark cross and centreline', () => {
  const { d } = FULL;
  const circ = ents(d, 'MARKS', 'circle');
  assert.equal(circ.length, 1);
  nearPt(circ[0].c, dx(14, 8), 1e-6, 'detail circle centre');
  assert.equal(circ[0].r, 1);
  const B = findText(d, 'MARKS', 'B');
  nearPt(B.p, dx(14 + 0.7071 + 0.18, 8 - 0.7071 - 0.08 + 0.08), 1e-6, 'detail letter');
  assert.deepEqual([B.h, B.align], [0.22, 'center']);
  assert.ok(hasLine(d, 'MARKS', dx(11.875, 4), dx(12.125, 4)) && hasLine(d, 'MARKS', dx(12, 3.875), dx(12, 4.125)), '0.25 cross');
  assert.ok(hasLine(d, 'MARKS', dx(1, 8), dx(7, 8)), 'centreline');
  // everything on MARKS is continuous (the chain pattern is not a linetype): 5 + 2 + 1 lines in all
  assert.equal(ents(d, 'MARKS', 'line').length, 8);
  assert.equal(rawLayer(FULL.text, 'MARKS')[6], 'CONTINUOUS');
  // a section pointing the other way flips its arrows
  const up = readDXF(sheetToDXF({ marks: [{ kind: 'section', a: [2, 3], b: [6, 3], dir: [0, -1], label: 'C' }] }, NO_EXPORT));
  assert.ok(hasLine(up, 'MARKS', dx(2, 3), dx(2, 2.6)));
});

test('marks: whatever layoutMark draws is what the file holds', () => {
  for (const m of fullSheet().marks) {
    const L = layoutMark(m);
    const back = readDXF(sheetToDXF({ marks: [m] }, NO_EXPORT));
    for (const s of L.segments) assert.ok(hasLine(back, 'MARKS', dx(s.p[0], s.p[1]), dx(s.p[2], s.p[3])), `${m.kind} segment ${s.role}`);
    assert.equal(ents(back, 'MARKS', 'line').length, L.segments.length, `${m.kind}: no extra lines`);
    assert.equal(closedTris(back, 'MARKS').length, L.arrows.length, `${m.kind}: arrowheads`);
    assert.equal(ents(back, 'MARKS', 'circle').length, L.circles.length);
    assert.deepEqual(textsOn(back, 'MARKS'), L.texts.map((t) => t.text));
    assert.equal(ents(back, 'MARKS').length, L.segments.length + L.arrows.length + L.circles.length + L.texts.length);
  }
});

test('marks: malformed marks are skipped and the good ones around them still export', () => {
  const marks = [
    null, 5, 'x', [], {}, { kind: 'weird' }, { kind: 'section', a: [0, 0], b: [NaN, 1], dir: [0, 1] },
    { kind: 'section', a: [0, 0], b: [3, 0], dir: [1, 0] },
    { kind: 'section', a: [1, 1], b: [1, 1], dir: [0, 1] }, { kind: 'detail', cx: 1, cy: 1, r: Infinity },
    { kind: 'detail', cx: 1, cy: 1, r: -2 },
    { kind: 'centermark', cx: NaN, cy: 0 }, { kind: 'centerline', a: [0, 0], b: [0, 0] }, { kind: 'centerline', a: [1, 1] },
    { kind: 'centermark', cx: 2, cy: 2 },
  ];
  const { d, text } = exportAndRead({ marks }, NO_EXPORT);
  assert.equal(d.entities.length, 2, 'just the one good centre mark: its two lines');
  assert.ok(hasLine(d, 'MARKS', dx(1.875, 2), dx(2.125, 2)));
  assertCleanNumbers(text);
});

// ───────────────────────────── dimensions ─────────────────────────────

test('dims: the text is ONE plain-string TEXT per dimension on DIMTEXT - no stacked fractions', () => {
  const { d } = FULL;
  const t = ents(d, 'DIMTEXT', 'text');
  assert.equal(t.length, 6, 'one TEXT per dimension');
  assert.deepEqual(t.map((e) => e.text).sort(), ['10 11/16', '24in', '36 1/16in', 'R1 1/4', 'Ø2 1/2', '90°'].sort());
  for (const e of t) {
    assert.ok(!/[\n\r]/.test(e.text) && e.text.trim() !== '');
    assert.equal(e.h, 0.125);
  }
  const stacked = ['11', '16', '1', '2'];
  assert.ok(!t.some((e) => stacked.includes(e.text)), 'no separate numerator / denominator texts');
  // the raw file stores Ø as the DXF code and the degree sign likewise; they come back as the characters
  assert.ok(FULL.text.includes('%%c2 1/2') && FULL.text.includes('90%%d'));
});

test('dims: text sits at the SVG baseline anchor with the same alignment and the angle negated', () => {
  const { d } = FULL;
  const h = findText(d, 'DIMTEXT', '10 11/16');
  nearPt(h.p, dx(4, 7.55), 1e-6, 'horizontal: 0.05 above the dimension line, centred');
  assert.deepEqual([h.align, h.rot], ['center', 0]);
  const v = findText(d, 'DIMTEXT', '36 1/16in');
  nearPt(v.p, dx(0.55, 4.5), 1e-6, 'vertical: left of the line, centred');
  assert.equal(v.align, 'center');
  near(v.rot, Math.PI / 2, 1e-6, 'vertical text reads from the bottom up in the y-up file (the SVG turns it -90)');
  const al = layoutDim(fullSheet().dims[2]).text; // aligned (1,2)-(7,7): the SVG rotates it atan2(5, 6) = 39.8 degrees clockwise
  near(al.angle, (Math.atan2(5, 6) * 180) / Math.PI, 1e-9);
  const a = findText(d, 'DIMTEXT', '24in');
  near(a.rot, -(al.angle * Math.PI) / 180, 1e-6, 'aligned: rotation is -svgAngle');
  nearPt(a.p, dx(al.x, al.y), 1e-6, 'aligned: baseline anchor');
  const dia = findText(d, 'DIMTEXT', 'Ø2 1/2');
  assert.equal(dia.align, 'left', 'text starting right of the shoulder is left aligned');
  nearPt(dia.p, dx(15.2 + 0.25, 6.2 + 0.36 * 0.125), 1e-6, 'diameter text');
  const rad = findText(d, 'DIMTEXT', 'R1 1/4');
  assert.equal(rad.align, 'right', 'text ending at the shoulder on the left is right aligned');
  nearPt(rad.p, dx(12.8 - 0.25, 6.6 + 0.36 * 0.125), 1e-6, 'radius text');
});

test('dims: every dimension line, extension line, leader and shoulder is a LINE and every arrowhead a closed triangle', () => {
  const sheet = fullSheet();
  let lines = 0;
  let arrows = 0;
  let arcs = 0;
  for (const dim of sheet.dims) {
    const L = layoutDim(dim);
    const back = readDXF(sheetToDXF({ dims: [dim] }, NO_EXPORT));
    for (const s of L.segments) assert.ok(hasLine(back, 'DIM', dx(s.p[0], s.p[1]), dx(s.p[2], s.p[3])), `${dim.id}: segment ${s.role}`);
    assert.equal(ents(back, 'DIM', 'line').length, L.segments.length, `${dim.id}: no extra lines`);
    const tris = closedTris(back, 'DIM');
    assert.equal(tris.length, L.arrows.length, `${dim.id}: arrowheads`);
    for (const ar of L.arrows) {
      const tipOf = (t) => Math.hypot(t.pts[0][0] - ar.tip[0], t.pts[0][1] - (H - ar.tip[1]));
      assert.ok(tris.some((t) => tipOf(t) < 1e-6), `${dim.id}: arrow tip at ${ar.tip}`);
    }
    assert.equal(ents(back, 'DIM', 'polyline').length, tris.length, `${dim.id}: arrowheads are the only polylines`);
    lines += L.segments.length;
    arrows += L.arrows.length;
    arcs += [L.arc, ...L.arcExt].filter(Boolean).length;
    assert.equal(ents(back, 'DIM', 'arc').length, [L.arc, ...L.arcExt].filter(Boolean).length, `${dim.id}: arcs`);
  }
  assert.equal(ents(FULL.d, 'DIM', 'line').length, lines);
  assert.equal(closedTris(FULL.d, 'DIM').length, arrows);
  assert.equal(ents(FULL.d, 'DIM', 'arc').length, arcs);
  assert.ok(lines >= 13 && arrows >= 9 && arcs === 1);
  // hand-checked: the horizontal dimension line, its two extension lines (1/16" gap, 1/8" past) and two arrowheads
  assert.ok(hasLine(FULL.d, 'DIM', dx(1, 7.6), dx(7, 7.6)));
  assert.ok(hasLine(FULL.d, 'DIM', dx(1, 7.0625), dx(1, 7.725)));
  assert.ok(hasLine(FULL.d, 'DIM', dx(7, 7.0625), dx(7, 7.725)));
});

test('dims: the angular dimension is an ARC about the vertex, counter-clockwise in the y-up file', () => {
  const arcs = ents(FULL.d, 'DIM', 'arc');
  assert.equal(arcs.length, 1);
  const [arc] = arcs;
  nearPt(arc.c, dx(5, 5), 1e-6, 'centre');
  near(arc.r, Math.hypot(2, 2), 1e-6, 'radius = distance from the vertex to `at`');
  // paper: from the ray up the sheet (north) clockwise to the ray along +x (east); in the y-up file that is east -> north CCW
  near(arc.a0, 0, 1e-6, 'starts east');
  near(arc.a1, Math.PI / 2, 1e-6, 'ends north');
  // the other way round the circle: dimension the reflex side by putting `at` on the far side
  const reflex = readDXF(sheetToDXF({ dims: [{ kind: 'angular', c: [5, 5], a: [8, 5], b: [5, 2], at: [3, 7], text: '270°' }] }, NO_EXPORT));
  const ra = ents(reflex, 'DIM', 'arc')[0];
  const sweep = (ra.a1 - ra.a0 + 2 * Math.PI) % (2 * Math.PI);
  near(sweep, (3 * Math.PI) / 2, 1e-6, 'the long way round is 270 degrees');
  // an arc whose arrows sit outside also writes the two tail arcs
  const tight = { kind: 'angular', c: [5, 5], a: [5.6, 5], b: [5.5, 4.6], at: [5.378, 4.87], text: '39°' }; // 0.4 radius, 0.27 long arc
  assert.equal([layoutDim(tight).arc, ...layoutDim(tight).arcExt].filter(Boolean).length, 3, 'the arrows do not fit: two tail arcs');
  const sm = readDXF(sheetToDXF({ dims: [tight] }, NO_EXPORT));
  assert.equal(ents(sm, 'DIM', 'arc').length, 3);
  assert.ok(
    sm.entities.filter((e) => e.type === 'arc').every((e) => Math.abs(e.r - 0.4) < 1e-3 && Math.hypot(e.c[0] - 5, e.c[1] - (H - 5)) < 1e-9),
  );
});

test('dims: plain strings stay as written, empty text writes no TEXT, malformed dims are skipped', () => {
  const dims = [
    { kind: 'linear', orient: 'h', a: [0, 0], b: [4, 0], at: [2, 1], text: 'TYP' },
    { kind: 'linear', orient: 'h', a: [0, 2], b: [4, 2], at: [2, 3], text: '34 11/16 TYP' },
    { kind: 'linear', orient: 'h', a: [0, 4], b: [4, 4], at: [2, 5], text: '10.5' },
    { kind: 'linear', orient: 'h', a: [0, 6], b: [4, 6], at: [2, 7], text: '' },
    { kind: 'linear', orient: 'h', a: [0, 8], b: [4, 8], at: [2, 9] },
    { kind: 'linear', orient: 'h', a: [NaN, 0], b: [4, 0], at: [2, 1], text: 'BAD' },
    { kind: 'diameter', c: [1, 1], r: NaN, at: [2, 2], text: 'BAD' },
    { kind: 'angular', c: [1, 1], a: [1, 1], b: [2, 2], at: [3, 3], text: 'BAD' },
    { kind: 'chord', a: [0, 0], b: [1, 1], text: 'BAD' },
    null, 5, {},
  ];
  const { d, text } = exportAndRead({ dims }, NO_EXPORT);
  assert.deepEqual(textsOn(d, 'DIMTEXT'), ['TYP', '34 11/16 TYP', '10.5']);
  assert.equal(ents(d, 'DIM', 'line').length, 5 * 3, 'five good linear dims, 3 lines each');
  assert.ok(!textsOn(d, 'DIMTEXT').includes('BAD'));
  assertCleanNumbers(text);
});

// ───────────────────────────── notes, balloons ─────────────────────────────

test('notes: one TEXT per line (1.4 x size apart), leader as a LINE with an arrowhead triangle, red notes on NOTES_RED', () => {
  const { d } = FULL;
  assert.deepEqual(textsOn(d, 'NOTES').sort(), ['NOTE 1', 'SECOND LINE']);
  const first = findText(d, 'NOTES', 'NOTE 1');
  const second = findText(d, 'NOTES', 'SECOND LINE');
  nearPt(first.p, dx(8, 8), 1e-6);
  nearPt(second.p, dx(8, 8 + 1.4 * 0.125), 1e-6, 'second line 1.4 x 0.125 below the first');
  assert.deepEqual([first.h, first.align, second.h], [0.125, 'left', 0.125]);
  // leader: ends on the target (7,7) with the arrowhead tip there
  const N = noteLayout(fullSheet().notes[0]);
  assert.ok(hasLine(d, 'NOTES', dx(N.leader.line[0], N.leader.line[1]), dx(7, 7)));
  assert.equal(ents(d, 'NOTES', 'line').length, 1);
  const tri = closedTris(d, 'NOTES');
  assert.equal(tri.length, 1);
  nearPt(tri[0].pts[0], dx(7, 7), 1e-6, 'arrowhead tip');
  // the red note
  const red = ents(d, 'NOTES_RED');
  assert.equal(red.length, 1);
  assert.equal(red[0].text, 'RED NOTE');
  nearPt(red[0].p, dx(8, 9), 1e-6);
  assert.equal(rawLayer(FULL.text, 'NOTES_RED')[62], '1', 'red is ACI 1');
  // red spellings, red leaders and a different size / alignment
  const back = readDXF(sheetToDXF({
    notes: [
      { x: 1, y: 1, text: 'a', color: '#D00000' }, { x: 1, y: 2, text: 'b', color: 'red' }, { x: 1, y: 3, text: 'c', color: '#000' },
      { x: 1, y: 4, text: 'd', color: 'blue' }, { x: 1, y: 5, text: 'e' },
      { x: 5, y: 6, text: 'f\n\ng', size: 0.2, align: 'middle', leader: [3, 6], color: '#d00000' },
    ],
  }, NO_EXPORT));
  assert.deepEqual(textsOn(back, 'NOTES_RED').sort(), ['a', 'b', 'f', 'g']);
  assert.deepEqual(textsOn(back, 'NOTES').sort(), ['c', 'd', 'e']);
  const f = findText(back, 'NOTES_RED', 'f');
  const g = findText(back, 'NOTES_RED', 'g');
  assert.deepEqual([f.h, f.align], [0.2, 'center']);
  near(f.p[1] - g.p[1], 2 * 1.4 * 0.2, 1e-6, 'a blank line keeps its space');
  assert.equal(ents(back, 'NOTES_RED', 'line').length, 1, 'the red note\'s leader is red too');
  assert.equal(closedTris(back, 'NOTES_RED').length, 1);
  assert.equal(ents(back, 'NOTES', 'line').length, 0);
});

test('balloons: circle, centred number, leader line and the small 0.02 circle on its target, all on BALLOONS', () => {
  const { d } = FULL;
  const circles = ents(d, 'BALLOONS', 'circle');
  assert.equal(circles.length, 2);
  const bubble = circles.find((c) => c.r > 0.1);
  const dot = circles.find((c) => c.r < 0.1);
  nearPt(bubble.c, dx(5, 9), 1e-6);
  near(bubble.r, 0.18, 1e-9);
  nearPt(dot.c, dx(4.5, 8), 1e-6, 'dot on the target');
  near(dot.r, 0.02, 1e-9);
  const t = findText(d, 'BALLOONS', '12');
  assert.equal(t.align, 'center');
  near(t.h, 0.15, 1e-9);
  nearPt(t.p, dx(5, 9 + 0.36 * 0.15), 1e-6, 'number centred in the circle');
  // leader from the circle edge to the target
  const lines = ents(d, 'BALLOONS', 'line');
  assert.equal(lines.length, 1);
  const len = Math.hypot(0.5, 1);
  assert.ok(sameSeg(lines[0], dx(5 - (0.5 / len) * 0.18, 9 - (1 / len) * 0.18), dx(4.5, 8)));
  // no leader: just the bubble and the number; a long number shrinks to fit
  const plain = readDXF(sheetToDXF({ balloons: [{ x: 2, y: 2, text: '1234' }, { x: 5, y: 5, text: '' }] }, NO_EXPORT));
  assert.equal(ents(plain, 'BALLOONS', 'circle').length, 2);
  assert.equal(ents(plain, 'BALLOONS', 'line').length, 0);
  assert.equal(ents(plain, 'BALLOONS', 'text').length, 1);
  assert.ok(0.55 * ents(plain, 'BALLOONS', 'text')[0].h * 4 <= 2 * 0.18 + 1e-9);
});

// ───────────────────────────── tables ─────────────────────────────

test('tables: frame, inner rules and one TEXT per line of a non-empty cell, laid out and wrapped exactly like the SVG', () => {
  const { d } = FULL;
  const sheet = fullSheet();
  const T = tableLayout(sheet.tables[0]);
  // (0.118.0: the long description wraps onto a second line, its row a line taller; before, it was cut with an ellipsis)
  assert.equal(ents(d, 'TABLES', 'text').length, 1 + 4 + 3 * 4 + 1, 'title + 4 headers + 3 rows x 4 cells + the long one\'s second line');
  assert.equal(ents(d, 'TABLES', 'text').length, T.texts.length);
  // grid: title rule, header rule, 2 row rules, 3 column rules; the frame is a closed polyline
  assert.equal(ents(d, 'TABLES', 'line').length, 4 + 3);
  for (const g of T.grid) assert.ok(hasLine(d, 'TABLES', dx(g[0], g[1]), dx(g[2], g[3])));
  const frame = ents(d, 'TABLES', 'polyline');
  assert.equal(frame.length, 1);
  assert.ok(frame[0].closed);
  const xs = frame[0].pts.map((p) => p[0]);
  const ys = frame[0].pts.map((p) => p[1]);
  assert.deepEqual([Math.min(...xs), Math.max(...xs)].map((v) => Math.round(v * 1e6) / 1e6), [10, 14.5]);
  assert.deepEqual([Math.min(...ys), Math.max(...ys)].map((v) => Math.round(v * 1e6) / 1e6), [Math.round((H - 1 - 0.22 * 5 - 0.125) * 1e6) / 1e6, H - 1]);
  // texts: order, alignment and positions as tableLayout gives them
  const got = ents(d, 'TABLES', 'text');
  T.texts.forEach((tx, i) => {
    const e = got[i];
    assert.equal(e.text, tx.text, `text ${i}`);
    assert.equal(e.align, tx.anchor === 'middle' ? 'center' : tx.anchor === 'end' ? 'right' : 'left', `align ${i}`);
    nearPt(e.p, dx(tx.x, tx.y), 1e-6, `position ${i}`);
    assert.equal(e.h, 0.1);
  });
  assert.equal(got[0].text, 'PARTS LIST');
  assert.equal(got[0].align, 'center');
  nearPt(got[0].p, dx(12.25, 1 + 0.11 + 0.036), 1e-6, 'title centred over the whole width, in the middle of its row');
  assert.deepEqual(
    got.slice(1, 5).map((e) => [e.text, e.align]),
    [['ITEM', 'center'], ['QTY', 'center'], ['PART NAME', 'left'], ['LENGTH', 'right']],
  );
  // quotes and the wrapped long description survive the DXF text encoding: two lines, each inside the 2.5 column
  const texts = got.map((e) => e.text);
  assert.ok(texts.includes('L=250"') && texts.includes('3/16" PLATE'));
  const i0 = texts.findIndex((s) => s.startsWith('A VERY LONG'));
  assert.deepEqual([texts[i0], texts[i0 + 1]], ['A VERY LONG PART DESCRIPTION THAT', 'CANNOT POSSIBLY FIT']);
  assert.ok([texts[i0], texts[i0 + 1]].every((x) => textWidth(x, 0.1) <= 2.4 && !x.includes('…')));
  // a table with no title has no title row; empty cells write nothing
  const bare = readDXF(sheetToDXF({
    tables: [{ x: 1, y: 1, columns: [{ key: 'a', label: 'A', w: 1 }, { key: 'b', label: 'B', w: 1 }], rows: [{ a: 'x' }] }],
  }, NO_EXPORT));
  assert.deepEqual(textsOn(bare, 'TABLES'), ['A', 'B', 'x']);
  assert.equal(ents(bare, 'TABLES', 'line').length, 1 + 1, 'header rule and one column rule');
});

test('tables: malformed tables are skipped', () => {
  const tables = [
    null, 5, {}, { x: NaN, y: 0, columns: [{ key: 'a', label: 'A', w: 1 }] }, { x: 0, y: 0, columns: 'oops', rows: 7 },
    { x: 0, y: 0, columns: [], rows: [] },
    { x: 1, y: 1, columns: [{ key: 'a', label: 'OK', w: 1 }], rows: [null, 5, 'row', { a: 'fine' }] },
  ];
  const { d, text } = exportAndRead({ tables }, NO_EXPORT);
  assert.deepEqual(textsOn(d, 'TABLES'), ['OK', 'fine']);
  assertCleanNumbers(text);
});

// ───────────────────────────── whole sheets, options, garbage ─────────────────────────────

test('an empty sheet {} is a valid DXF with the border and the title block', () => {
  const { d, text } = exportAndRead({});
  assert.deepEqual(d.warnings, []);
  assert.equal(d.units, 'in');
  assert.equal(ents(d, 'BORDER', 'polyline').length, 5);
  assert.equal(ents(d, 'TITLE', 'polyline').length, 14);
  assert.deepEqual(
    textsOn(d, 'TITLE').sort(),
    ['APPROVED', 'CHECKED', 'CODE', 'DRAWN', 'DWG NO', 'PROJECT', 'REV', 'SCALE', 'SHEET', 'SIZE', 'TITLE', 'WEIGHT'],
  );
  assert.equal(d.entities.length, 5 + 14 + 12, 'and nothing else');
  for (const name of LAYER_NAMES) assert.ok(d.layers.includes(name));
  assertCleanNumbers(text);
  assert.ok(text.endsWith('EOF\n'));
  // the extents in the header cover the border (a 17 x 11 sheet inset 0.375)
  const pairs = rawPairs(text);
  const at = pairs.findIndex(([c, v]) => c === 9 && v === '$EXTMAX');
  assert.equal(pairs[at + 1][1], '16.625');
  assert.equal(pairs[at + 2][1], '10.625');
});

test('options: include.border / include.title leave the border and the title block out', () => {
  const sheet = fullSheet();
  const both = readDXF(sheetToDXF(sheet, { include: { title: true, border: true } }));
  assert.equal(both.entities.length, FULL.d.entities.length, 'true / true is the default');
  const noBorder = readDXF(sheetToDXF(sheet, { include: { border: false } }));
  assert.equal(ents(noBorder, 'BORDER').length, 0);
  assert.equal(ents(noBorder, 'TITLE', 'polyline').length, 14);
  const noTitle = readDXF(sheetToDXF(sheet, { include: { title: false } }));
  assert.equal(ents(noTitle, 'TITLE').length, 0);
  assert.equal(ents(noTitle, 'BORDER', 'polyline').length, 5);
  assert.equal(ents(noTitle, 'HEADING', 'text').length, 1, 'the heading is not part of the title block');
  const neither = readDXF(sheetToDXF(sheet, NO_EXPORT));
  assert.equal(neither.entities.length, FULL.d.entities.length - 5 - 14 - 26);
  // the layers stay defined either way
  for (const name of LAYER_NAMES) assert.ok(neither.layers.includes(name));
  // an empty sheet without either is still a valid file
  const bare = readDXF(sheetToDXF({}, NO_EXPORT));
  assert.equal(bare.entities.length, 0);
  assert.equal(bare.layers.length, 1 + SHEET_LAYERS.length, 'layer 0 and the sheet\'s');
  assert.deepEqual(bare.warnings, []);
});

test('garbage in every list is skipped item by item; the good items still export and the numbers stay clean', () => {
  const sheet = {
    w: 17,
    h: 11,
    heading: 12345,
    title: 'not an object',
    views: [
      null, 7, 'view', [], {}, { curves: 5 },
      { curves: { visible: 5, hidden: 'x', tangent: [7, null, 'ab', [NaN, 1, 2], [1]], hatch: [[1, 1, 2, 2], 4] } },
      { id: 'ok', label: 'GOOD', curves: { visible: [[1, 1, NaN, 2, 3, 3], [Infinity, 0, 1, 1]] } },
      { curves: { visible: [[1e300, 0, 5, 5]] } },
      { clip: { cx: 1, cy: 1, r: -2 }, curves: { visible: [[0, 0, 1, 1]] } },
      { label: { toString() { throw new Error('boom'); } }, curves: { visible: [[8, 8, 9, 9]] } },
    ],
    marks: [{ kind: 'centermark', cx: 'a', cy: 1 }],
    dims: [{ kind: 'linear', orient: 'h', a: [0, 0], b: [Infinity, 0], at: [1, 1], text: 'X' }],
    notes: [{ x: NaN, y: 0, text: 'X' }, { x: 1, y: 1, text: 'fine' }, { x: 1e30, y: 1, text: 'huge' }],
    balloons: [{ x: 'a', y: 1, text: 'X' }, { x: 3, y: 3, r: -1, text: 'neg' }],
    tables: 'nope',
  };
  const { d, text } = exportAndRead(sheet, NO_EXPORT);
  assert.deepEqual(textsOn(d, 'HEADING'), ['12345'], 'a number heading is shown as text');
  assert.ok(hasLine(d, 'VISIBLE', dx(1, 1), dx(3, 3)), 'the NaN point drops out and its neighbours join up, as in the SVG');
  assert.ok(hasLine(d, 'VISIBLE', dx(0, 0), dx(1, 1)), 'an invalid clip circle clips nothing');
  assert.ok(!ents(d, 'VISIBLE').some((e) => e.type === 'line' && Math.abs(e.b[0] - 1e300) < 1), 'no absurd coordinates');
  assert.deepEqual(textsOn(d, 'VIEWLABELS'), ['GOOD']);
  assert.deepEqual(textsOn(d, 'NOTES'), ['fine']);
  assert.equal(ents(d, 'BALLOONS', 'circle').length, 1, 'a negative radius falls back to the default balloon');
  assert.equal(ents(d, 'MARKS').length, 0);
  assert.equal(ents(d, 'DIM').length + ents(d, 'DIMTEXT').length, 0);
  assert.equal(ents(d, 'TABLES').length, 0);
  assertCleanNumbers(text);
  // non-array lists are ignored outright
  const odd = readDXF(sheetToDXF({ views: 'v', marks: 3, dims: {}, notes: null, balloons: true, tables: undefined }, NO_EXPORT));
  assert.equal(odd.entities.length, 0);
});

test('an item that fails half way through leaves no partial geometry behind, and the next item is unaffected', () => {
  let reads = 0;
  let threw = false;
  // the first polyline counts how often it is read; the second one fails on its second read, i.e. after the first has been drawn
  const first = new Proxy([1, 1, 2, 2], {
    get(t, k) {
      if (k === '0') reads++;
      return t[k];
    },
  });
  const second = new Proxy([3, 3, 4, 4], {
    get(t, k) {
      if (k === 'length' && reads >= 2) {
        threw = true;
        throw new Error('boom');
      }
      return t[k];
    },
  });
  const sheet = { views: [{ curves: { visible: [first, second] } }], notes: [{ x: 1, y: 1, text: 'after' }] };
  const back = readDXF(sheetToDXF(sheet, NO_EXPORT));
  assert.ok(threw, 'the second polyline did fail while its view was being drawn');
  assert.equal(ents(back, 'VISIBLE').length, 0, 'the first polyline was already drawn and was taken back');
  assert.deepEqual(textsOn(back, 'NOTES'), ['after']);
});

test('typed arrays work as polylines', () => {
  const back = readDXF(sheetToDXF({
    views: [{ curves: { visible: [new Float64Array([1, 1, 3, 1]), new Float32Array([2, 2, 4, 2, 4, 4])] } }],
  }, NO_EXPORT));
  assert.ok(hasLine(back, 'VISIBLE', dx(1, 1), dx(3, 1)));
  assert.equal(ents(back, 'VISIBLE', 'polyline').length, 1);
});

test('numbers far outside any sheet are dropped instead of breaking the file', () => {
  const { d, text } = exportAndRead({
    notes: [{ x: 1, y: 1, text: 'near' }, { x: 5e9, y: 1, text: 'far' }],
    views: [{ curves: { visible: [[0, 0, 2e9, 2e9], [1, 1, 2, 2]], hatch: [[0, 0, 1e12, 0, 1e12, 1e12]] } }],
    dims: [{ kind: 'linear', orient: 'h', a: [0, 0], b: [4, 0], at: [2, 1e15], text: '1' }],
  }, NO_EXPORT);
  assert.deepEqual(textsOn(d, 'NOTES'), ['near']);
  assert.ok(hasLine(d, 'VISIBLE', dx(1, 1), dx(2, 2)));
  assert.equal(ents(d, 'VISIBLE').length, 1);
  assert.equal(ents(d, 'DIM').length, 0);
  assertCleanNumbers(text);
});

test('things too small for the file (the writer keeps 6 decimals) are dropped instead of being written as zero size', () => {
  const { d, text } = exportAndRead({
    views: [
      { clip: { cx: 14, cy: 3, r: 1e-9 }, curves: { visible: [[13, 3, 15, 3]] } },
      { curves: { visible: [[1, 1, 1 + 1e-9, 1], [1, 2, 3, 2]] } },
    ],
    marks: [{ id: 'm', kind: 'detail', cx: 2, cy: 2, r: 1e-9, label: 'A' }],
    notes: [{ x: 1, y: 1, size: 1e-9, text: 'tiny' }, { x: 1, y: 3, text: 'normal' }],
  }, NO_EXPORT);
  assert.deepEqual(d.warnings, [], 'nothing the reader would have to ignore');
  assert.equal(ents(d, 'VISIBLE').length, 1, 'only the one real line is left');
  assert.ok(hasLine(d, 'VISIBLE', dx(1, 2), dx(3, 2)));
  assert.deepEqual(textsOn(d, 'MARKS'), ['A'], 'the letter stays, the circle of radius 1e-9 does not');
  assert.equal(ents(d, 'MARKS', 'circle').length, 0);
  assert.deepEqual(textsOn(d, 'NOTES'), ['normal']);
  assert.ok(d.entities.every((e) => e.type !== 'circle' || e.r > 0));
  assertCleanNumbers(text);
});

test('properties that throw when read are treated as missing: the sheet still exports', () => {
  const nasty = {
    get w() {
      throw new Error('w');
    },
    get h() {
      throw new Error('h');
    },
    get views() {
      throw new Error('views');
    },
    get notes() {
      throw new Error('notes');
    },
    get title() {
      throw new Error('title');
    },
    heading: 'STILL HERE',
  };
  const d = readDXF(sheetToDXF(nasty));
  assert.equal(ents(d, 'BORDER', 'polyline').length, 5, 'border and 4 centre ticks on the default 17 x 11 sheet');
  assert.deepEqual(textsOn(d, 'HEADING'), ['STILL HERE']);
  const proxy = new Proxy({}, { get() { throw new Error('boom'); } });
  assert.doesNotThrow(() => sheetToDXF(proxy));
});

test('text is encoded for DXF: degree and diameter signs, quotes and non-ASCII characters read back unchanged', () => {
  const sheet = {
    notes: [{ x: 1, y: 1, text: 'Ø3/8" HOLE, 45° BEND ± 1/16 — 5×' }],
    views: [{ label: 'VIEW "A" / Ü', curves: { visible: [[1, 1, 2, 2]] } }],
  };
  const { d, text } = exportAndRead(sheet, NO_EXPORT);
  assert.deepEqual(textsOn(d, 'NOTES'), ['Ø3/8" HOLE, 45° BEND ± 1/16 — 5×']);
  assert.deepEqual(textsOn(d, 'VIEWLABELS'), ['VIEW "A" / Ü']);
  assert.ok(!/[^\x00-\x7f]/.test(text), 'the file itself is plain ASCII');
});
