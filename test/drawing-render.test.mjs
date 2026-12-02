// Tests for src/drawings/dimtext.js (dimension number formatting) and src/drawings/render.js (SVG sheet builders).
// Every expected value is derived by hand from the sheet spec (paper inches, origin top-left, y down), not from the
// implementation. The SVG is parsed with a small regex-free well-formedness checker (below) and inspected as a tree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fracParts, dimText, dimTextString, angleText, parseDimText, partsToString } from '../src/drawings/dimtext.js';
import {
  renderSheetSVG, layoutDim, layoutMark, stackedText, tableSize, truncateText, drawingArea, drawingSideArea, titleBlockRect, TITLE_BLOCK,
  fmt, esc,
} from '../src/drawings/render.js';

// ───────────────────────────── helpers ─────────────────────────────

const near = (a, b, eps = 1e-4, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} expected ${b}, got ${a}`);
const nearPt = (p, q, eps = 1e-4, msg = '') => {
  near(p[0], q[0], eps, `${msg}.x`);
  near(p[1], q[1], eps, `${msg}.y`);
};

const isNameChar = (c) =>
  (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c === '-' || c === '_' || c === ':' || c === '.';

/** Replace the five predefined XML entities and numeric references; any other `&` is an error. */
function decodeEntities(s, fail) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '&') {
      out += s[i];
      continue;
    }
    const end = s.indexOf(';', i);
    if (end < 0) fail('unterminated entity');
    const name = s.slice(i + 1, end);
    const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
    if (name in named) {
      out += named[name];
    } else if (name[0] === '#' && name.length > 1) {
      out += String.fromCodePoint(name[1] === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10));
    } else {
      fail(`unknown entity &${name};`);
    }
    i = end;
  }
  return out;
}

/**
 * Minimal XML parser that doubles as a well-formedness check: matched tags, a single root, double-quoted unique
 * attributes, no raw `<` or `>` in attribute values or text, only valid entities. Returns {name, attrs, children, text}.
 */
function parseXml(src) {
  let i = 0;
  const stack = [];
  let root = null;
  const fail = (msg) => {
    throw new Error(`XML error at ${i}: ${msg} near "${src.slice(Math.max(0, i - 40), i + 40)}"`);
  };
  while (i < src.length) {
    if (src[i] !== '<') {
      const next = src.indexOf('<', i);
      const raw = src.slice(i, next < 0 ? src.length : next);
      if (raw.includes('>')) fail('raw > in text');
      if (stack.length) stack[stack.length - 1].text += decodeEntities(raw, fail);
      else if (raw.trim() !== '') fail('text outside the root element');
      i += raw.length;
      continue;
    }
    if (src[i + 1] === '/') {
      const end = src.indexOf('>', i);
      if (end < 0) fail('unterminated closing tag');
      const name = src.slice(i + 2, end);
      const top = stack.pop();
      if (!top || top.name !== name) fail(`mismatched </${name}>`);
      i = end + 1;
      continue;
    }
    let j = i + 1;
    while (j < src.length && isNameChar(src[j])) j++;
    const node = { name: src.slice(i + 1, j), attrs: {}, children: [], text: '' };
    if (!node.name) fail('empty tag name');
    let selfClosed = false;
    for (;;) {
      while (src[j] === ' ') j++;
      if (src[j] === '>') {
        j++;
        break;
      }
      if (src[j] === '/' && src[j + 1] === '>') {
        selfClosed = true;
        j += 2;
        break;
      }
      let k = j;
      while (k < src.length && isNameChar(src[k])) k++;
      if (k === j) fail('bad attribute name');
      const attrName = src.slice(j, k);
      if (src[k] !== '=' || src[k + 1] !== '"') fail(`attribute ${attrName} must be name="value"`);
      const close = src.indexOf('"', k + 2);
      if (close < 0) fail('unterminated attribute value');
      const raw = src.slice(k + 2, close);
      if (raw.includes('<') || raw.includes('>')) fail(`raw < or > in attribute ${attrName}`);
      if (attrName in node.attrs) fail(`duplicate attribute ${attrName}`);
      node.attrs[attrName] = decodeEntities(raw, fail);
      j = close + 1;
    }
    if (stack.length) stack[stack.length - 1].children.push(node);
    else if (root) fail('more than one root element');
    else root = node;
    if (!selfClosed) stack.push(node);
    i = j;
  }
  if (stack.length) fail(`unclosed <${stack[stack.length - 1].name}>`);
  if (!root) fail('no root element');
  return root;
}

const walk = (n, fn) => {
  fn(n);
  for (const c of n.children) walk(c, fn);
};
const all = (n, pred) => {
  const out = [];
  walk(n, (x) => {
    if (pred(x)) out.push(x);
  });
  return out;
};
const one = (n, pred, what) => {
  const r = all(n, pred);
  assert.equal(r.length, 1, `${what}: expected exactly one match, got ${r.length}`);
  return r[0];
};
const hasClass = (n, c) => (n.attrs.class || '').split(' ').includes(c);
/** All elements named `name` (optionally with class `cls`) under n. */
const els = (n, name, cls) => all(n, (x) => x.name === name && (cls === undefined || hasClass(x, cls)));
const grp = (root, kind, id) =>
  one(root, (x) => x.name === 'g' && x.attrs['data-kind'] === kind && (id === undefined || x.attrs['data-id'] === id), `<g ${kind} ${id}>`);
const num = (n, k) => Number(n.attrs[k]);
const texts = (n) => els(n, 'text').map((t) => t.text);
/** The numeric [x1, y1, x2, y2] of a <line>. */
const seg = (n) => [num(n, 'x1'), num(n, 'y1'), num(n, 'x2'), num(n, 'y2')];
const pts = (n) => n.attrs.points.split(' ').map((p) => p.split(',').map(Number));
const parse = (svg) => parseXml(svg);
/** The listed attributes of a node as an array of strings. */
const attrsOf = (n, ...keys) => keys.map((k) => n.attrs[k]);
/** The listed attributes of a node as numbers. */
const numsOf = (n, ...keys) => keys.map((k) => Number(n.attrs[k]));

const BAD_OUTPUT = /NaN|undefined|Infinity|null|[0-9]e[+-]?[0-9]/;

/** A representative sheet; tests tweak copies of it. */
function sampleSheet() {
  return {
    w: 17,
    h: 11,
    heading: 'JOB 1042 FAN SKID',
    title: {
      project: 'JOB 1042', title: 'FAN SKID', approved: '', checked: '', drawn: 'Sam Drafter', date: '10/2/2026', size: 'B',
      code: '', dwgNo: '', rev: '', scale: '1:12', weight: '', sheet: '1/3', company: 'Shop Co', logo: '',
    },
    views: [
      {
        id: 'v1', label: 'FRONT VIEW', sublabel: 'SCALE 1:12', labelAt: [4, 8.4], clip: null,
        curves: {
          visible: [[1, 2, 7, 2, 7, 7, 1, 7, 1, 2]], hidden: [[2, 3, 6, 3]], tangent: [[1, 4.5, 7, 4.5]], bend: [[3, 2, 3, 7]],
          hatch: [[2, 5, 4, 5, 4, 6.5, 2, 6.5]],
        },
      },
    ],
    dims: [],
    notes: [],
    balloons: [],
    tables: [],
  };
}

// ───────────────────────────── dimtext.js ─────────────────────────────

test('fracParts: rounds to the nearest 1/denom and reduces', () => {
  assert.deepEqual(fracParts(10.6875), { neg: false, whole: 10, num: 11, den: 16 });
  assert.deepEqual(fracParts(0.5), { neg: false, whole: 0, num: 1, den: 2 });
  assert.deepEqual(fracParts(0.5, 16), { neg: false, whole: 0, num: 1, den: 2 }); // 8/16 -> 1/2
  assert.deepEqual(fracParts(0.75), { neg: false, whole: 0, num: 3, den: 4 });
  assert.deepEqual(fracParts(2.25), { neg: false, whole: 2, num: 1, den: 4 });
  assert.deepEqual(fracParts(36.0625), { neg: false, whole: 36, num: 1, den: 16 });
  const carried = fracParts(2.99999); // rounds up into the next whole inch
  assert.equal(carried.whole, 3);
  assert.equal(carried.num, 0);
  assert.equal(fracParts(24).num, 0);
  assert.equal(fracParts(24).whole, 24);
  assert.deepEqual(fracParts(0.3), { neg: false, whole: 0, num: 5, den: 16 }); // 0.3 * 16 = 4.8 -> 5/16
  assert.deepEqual(fracParts(0.03125), { neg: false, whole: 0, num: 1, den: 16 }); // tie rounds up
  assert.deepEqual(fracParts(40.375), { neg: false, whole: 40, num: 3, den: 8 });
});

test('fracParts: finer denominators, negatives, errors', () => {
  assert.deepEqual(fracParts(34.6875, 32), { neg: false, whole: 34, num: 11, den: 16 });
  assert.deepEqual(fracParts(0.03125, 32), { neg: false, whole: 0, num: 1, den: 32 });
  assert.deepEqual(fracParts(1 / 128, 64), { neg: false, whole: 0, num: 1, den: 64 });
  assert.deepEqual(fracParts(-1.5), { neg: true, whole: 1, num: 1, den: 2 });
  assert.equal(fracParts(-0.001).neg, false); // rounds to zero: never a negative zero
  assert.equal(fracParts(-0.001).whole, 0);
  assert.throws(() => fracParts(NaN), RangeError);
  assert.throws(() => fracParts(Infinity), RangeError);
  assert.throws(() => fracParts(1, 0), RangeError);
  assert.throws(() => fracParts(1, 2.5), RangeError);
});

test('dimText: parts for bare, in and mark styles, prefixes', () => {
  assert.deepEqual(dimText(10.6875), { prefix: '', whole: '10', num: '11', den: '16', suffix: '' });
  assert.deepEqual(dimText(0.5), { prefix: '', whole: '', num: '1', den: '2', suffix: '' }); // whole is '' for a pure fraction
  assert.deepEqual(dimText(2.99999), { prefix: '', whole: '3', num: '', den: '', suffix: '' });
  assert.deepEqual(dimText(24, { style: 'in' }), { prefix: '', whole: '24', num: '', den: '', suffix: 'in' });
  assert.deepEqual(dimText(36.0625, { style: 'in' }), { prefix: '', whole: '36', num: '1', den: '16', suffix: 'in' });
  assert.deepEqual(dimText(5, { style: 'mark' }), { prefix: '', whole: '5', num: '', den: '', suffix: '"' });
  assert.deepEqual(dimText(2.5, { prefix: 'Ø' }), { prefix: 'Ø', whole: '2', num: '1', den: '2', suffix: '' });
  assert.deepEqual(dimText(0, {}), { prefix: '', whole: '0', num: '', den: '', suffix: '' });
  assert.deepEqual(dimText(-0.25), { prefix: '-', whole: '', num: '1', den: '4', suffix: '' });
  assert.deepEqual(dimText(45.5625, { denom: 32 }), { prefix: '', whole: '45', num: '9', den: '16', suffix: '' });
  assert.throws(() => dimText(1, { style: 'bogus' }), RangeError);
  assert.throws(() => dimText(1, { style: 'toString' }), RangeError); // inherited keys are not styles
});

test('dimTextString: plain one-line forms', () => {
  assert.equal(dimTextString(10.6875), '10 11/16');
  assert.equal(dimTextString(0.5, { style: 'in' }), '1/2in');
  assert.equal(dimTextString(2.5, { prefix: 'Ø' }), 'Ø2 1/2');
  assert.equal(dimTextString(2.99999), '3');
  assert.equal(dimTextString(36.0625, { style: 'in' }), '36 1/16in');
  assert.equal(dimTextString(24, { style: 'in' }), '24in');
  assert.equal(dimTextString(3.25, { style: 'mark' }), '3 1/4"');
  assert.equal(dimTextString(1.5, { prefix: 'R' }), 'R1 1/2');
  assert.equal(dimTextString(34.6875), '34 11/16');
  assert.equal(dimTextString(45.5625), '45 9/16');
  assert.equal(dimTextString(40.375), '40 3/8');
  assert.equal(dimTextString(-2.5), '-2 1/2');
});

test('parseDimText / partsToString round-trip; free text is left alone', () => {
  for (const s of ['10 11/16', '1/2in', 'Ø2 1/2', '24in', '36 1/16in', '3"', 'R3/4', '-1/2', '250', '34 11/16 TYP', '3 SIDE TYP']) {
    const p = parseDimText(s);
    assert.ok(p, s);
    assert.equal(partsToString(p), s);
  }
  assert.deepEqual(parseDimText('Ø2 1/2'), { prefix: 'Ø', whole: '2', num: '1', den: '2', suffix: '' });
  // text after the number rides along as the suffix, so a note can stay attached to a stacked dimension
  assert.deepEqual(parseDimText('34 11/16 (Spaced no more than 10" apart)'), {
    prefix: '', whole: '34', num: '11', den: '16', suffix: ' (Spaced no more than 10" apart)',
  });
  assert.deepEqual(parseDimText('1/2in TYP'), { prefix: '', whole: '', num: '1', den: '2', suffix: 'in TYP' });
  for (const s of ['TYP', '10.5', '12.5 TYP', '(Spaced no more than 10" apart)', '', ' 5', '5 ', '5\nTYP', 'Ø']) {
    assert.equal(parseDimText(s), null, JSON.stringify(s));
  }
  assert.equal(parseDimText(5), null);
  assert.equal(partsToString({ prefix: 'Ø', whole: '2' }), 'Ø2');
});

test('angleText: rounded to `decimals` places, trailing zeros kept (Display Trailing Zeros on)', () => {
  assert.equal(angleText(45), '45°');
  assert.equal(angleText(44.6), '45°');
  assert.equal(angleText(22.5), '23°');
  assert.equal(angleText(22.5, 1), '22.5°');
  assert.equal(angleText(45, 2), '45.00°');
  assert.equal(angleText(44.96, 1), '45.0°');
  assert.equal(angleText(30.25, 1), '30.3°');
  assert.equal(angleText(-30.04, 1), '-30.0°');
  assert.equal(angleText(30.1234, 6), '30.123400°');
  assert.equal(angleText(-0.0001), '0°');
  assert.equal(angleText(90), '90°');
  assert.equal(angleText(100), '100°');
  assert.throws(() => angleText(NaN), RangeError);
});

// ───────────────────────────── sheet, frame, title block, heading ─────────────────────────────

test('sheet: root svg, well-formed XML, no NaN / exponents, pure, size from sheet.w/h', () => {
  const svg = renderSheetSVG(sampleSheet());
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="17in" height="11in" viewBox="0 0 17 11">'));
  assert.ok(svg.endsWith('</svg>'));
  const root = parse(svg);
  assert.equal(root.name, 'svg');
  assert.ok(!BAD_OUTPUT.test(svg), 'no NaN / undefined / Infinity / null / exponent in the output');
  assert.equal(renderSheetSVG(sampleSheet()), svg, 'same input, same output');
  const small = renderSheetSVG({ w: 11, h: 8.5, heading: '', title: {} });
  assert.ok(small.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="11in" height="8.5in" viewBox="0 0 11 8.5">'));
  assert.equal(all(parse(small), (n) => n.attrs['data-kind'] === 'heading').length, 0, 'heading "" draws none');
});

test('sheet: invalid sizes and non-objects are rejected', () => {
  assert.throws(() => renderSheetSVG(null), TypeError);
  assert.throws(() => renderSheetSVG({ w: 0, h: 11 }), RangeError);
  assert.throws(() => renderSheetSVG({ w: 17, h: NaN }), RangeError);
  assert.ok(renderSheetSVG({}).startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="17in" height="11in"')); // ANSI B by default
});

test('frame: border inset 0.375 with a 0.02 stroke and four inward centre tick arrows', () => {
  const root = parse(renderSheetSVG(sampleSheet()));
  const border = one(root, (n) => n.attrs['data-kind'] === 'border', 'border');
  assert.deepEqual(['x', 'y', 'width', 'height'].map((k) => num(border, k)), [0.375, 0.375, 16.25, 10.25]);
  assert.equal(border.attrs['stroke-width'], '0.02');
  assert.equal(border.attrs.fill, 'none');
  assert.equal(border.attrs.stroke, '#000');
  const ticks = all(root, (n) => n.attrs['data-kind'] === 'centertick');
  assert.equal(ticks.length, 4);
  // edge -> [axis, edge coordinate, midpoint along the edge, inward sign]
  const edges = { top: ['y', 0.375, 8.5, 1], bottom: ['y', 10.625, 8.5, -1], left: ['x', 0.375, 5.5, 1], right: ['x', 16.625, 5.5, -1] };
  for (const [edge, [axis, at, mid, inward]] of Object.entries(edges)) {
    const tick = ticks.find((t) => t.attrs['data-edge'] === edge);
    assert.ok(tick, `a tick on the ${edge} edge`);
    assert.equal(tick.name, 'polygon');
    assert.equal(tick.attrs.fill, '#000');
    const p = pts(tick);
    assert.equal(p.length, 3);
    const ai = axis === 'x' ? 0 : 1; // coordinate across the edge
    const bi = 1 - ai; // coordinate along the edge
    const base = p.filter((q) => Math.abs(q[ai] - at) < 1e-9);
    const apex = p.filter((q) => Math.abs(q[ai] - at) >= 1e-9);
    assert.equal(base.length, 2, `${edge}: two base points on the border`);
    assert.equal(apex.length, 1, `${edge}: one apex`);
    near((base[0][bi] + base[1][bi]) / 2, mid, 1e-9, `${edge} base centre`);
    near(apex[0][bi], mid, 1e-9, `${edge} apex on the midline`);
    near((apex[0][ai] - at) * inward, 0.15, 1e-9, `${edge} apex 0.15 inside the border`);
  }
});

test('title block: 7.5 x 1.6 bottom-right, 12 labelled cells with their values, blanks left blank', () => {
  assert.deepEqual({ ...TITLE_BLOCK }, { x: 9.125, y: 9.025, w: 7.5, h: 1.6 });
  assert.deepEqual(titleBlockRect({ w: 17, h: 11 }), { ...TITLE_BLOCK });
  const root = parse(renderSheetSVG(sampleSheet()));
  const tb = grp(root, 'titleblock');
  const outline = one(tb, (n) => hasClass(n, 'outline'), 'outline');
  assert.deepEqual(['x', 'y', 'width', 'height'].map((k) => num(outline, k)), [9.125, 9.025, 7.5, 1.6]);
  near(num(outline, 'x') + num(outline, 'width'), 16.625, 1e-9); // flush with the border's right edge
  near(num(outline, 'y') + num(outline, 'height'), 10.625, 1e-9); // and bottom edge
  const labels = ['PROJECT', 'TITLE', 'APPROVED', 'CHECKED', 'DRAWN', 'SIZE', 'CODE', 'DWG NO', 'REV', 'SCALE', 'WEIGHT', 'SHEET'];
  const cells = els(tb, 'g').filter((g) => g.attrs['data-field']);
  assert.deepEqual(cells.map((c) => c.attrs['data-field']).sort(), [...labels].sort());
  const cell = (name) => cells.find((c) => c.attrs['data-field'] === name);
  const want = {
    PROJECT: ['JOB 1042'], TITLE: ['FAN SKID'], APPROVED: [], CHECKED: [], DRAWN: ['Sam Drafter', '10/2/2026'], SIZE: ['B'],
    CODE: [], 'DWG NO': [], REV: [], SCALE: ['1:12'], WEIGHT: [], SHEET: ['1/3'],
  };
  for (const label of labels) {
    const t = els(cell(label), 'text');
    assert.equal(t[0].text, label, `${label}: the label comes first`);
    near(num(t[0], 'font-size'), 0.06, 1e-9, `${label} label size`);
    assert.deepEqual(t.slice(1).map((x) => x.text), want[label], `${label} value`);
    for (const v of t.slice(1)) assert.ok(num(v, 'font-size') >= 0.11 - 1e-9 && num(v, 'font-size') <= 0.16 + 1e-9, `${label} value size`);
    // the label sits in the top-left corner of its cell, the value below it
    const box = cell(label).children[0];
    assert.equal(box.name, 'rect');
    assert.ok(num(t[0], 'x') - num(box, 'x') < 0.1 && num(t[0], 'y') - num(box, 'y') < 0.12, `${label} label top-left`);
    for (const v of t.slice(1)) assert.ok(num(v, 'y') > num(t[0], 'y'), `${label} value below its label`);
  }
  near(num(els(cell('TITLE'), 'text')[1], 'font-size'), 0.16, 1e-9); // TITLE value is the larger text
  // geometry: left column 2.2 wide with three equal rows; right column 3.0 wide in four rows
  const rect = (name) => ['x', 'y', 'width', 'height'].map((k) => num(cell(name).children[0], k));
  const third = 1.6 / 3;
  for (const [i, name] of ['APPROVED', 'CHECKED', 'DRAWN'].entries()) {
    const r = rect(name);
    near(r[0], 9.125);
    near(r[2], 2.2);
    near(r[1], 9.025 + i * third);
    near(r[3], third);
  }
  for (const name of ['PROJECT', 'TITLE']) {
    near(rect(name)[0], 13.625);
    near(rect(name)[2], 3.0);
  }
  const rowSum = (names) => names.reduce((s, n) => s + rect(n)[2], 0);
  near(rowSum(['SIZE', 'CODE', 'DWG NO', 'REV']), 3.0);
  near(rowSum(['SCALE', 'WEIGHT', 'SHEET']), 3.0);
  near(rect('SIZE')[0], 13.625);
  near(rect('SCALE')[0], 13.625);
  near(rect('CODE')[0], rect('SIZE')[0] + rect('SIZE')[2]);
  near(rect('REV')[0] + rect('REV')[2], 16.625);
  near(rect('SHEET')[0] + rect('SHEET')[2], 16.625);
  near(rect('REV')[1], rect('SIZE')[1]);
  assert.ok(rect('SCALE')[1] > rect('SIZE')[1] && rect('SIZE')[1] > rect('TITLE')[1] && rect('TITLE')[1] > rect('PROJECT')[1]);
  near(rect('SCALE')[1] + rect('SCALE')[3], 10.625); // the last row ends at the border
  // company under the (empty) logo cell, in the middle column; no logo image when title.logo is empty
  const company = els(tb, 'text').find((t) => t.text === 'Shop Co');
  assert.ok(company);
  near(num(company, 'font-size'), 0.1, 1e-9);
  assert.ok(num(company, 'x') > 11.325 && num(company, 'x') < 13.625);
  assert.equal(els(tb, 'image').length, 0);
});

test('title block: logo is an <image> fitted in the middle cell above the company name', () => {
  const sheet = sampleSheet();
  sheet.title.logo = 'data:image/png;base64,iVBORw0KGgo=';
  const tb = grp(parse(renderSheetSVG(sheet)), 'titleblock');
  const img = one(tb, (n) => n.name === 'image', 'image');
  assert.equal(img.attrs.href, 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(img.attrs.preserveAspectRatio, 'xMidYMid meet');
  assert.ok(num(img, 'x') >= 11.325 && num(img, 'x') + num(img, 'width') <= 13.625, 'inside the 2.3" middle column');
  assert.ok(num(img, 'y') >= 9.025 && num(img, 'y') + num(img, 'height') <= 10.625, 'inside the block');
  const company = els(tb, 'text').find((t) => t.text === 'Shop Co');
  assert.ok(num(img, 'y') + num(img, 'height') <= num(company, 'y'), 'company text sits under the logo');
  // an empty company draws nothing
  sheet.title.company = '';
  assert.ok(!els(grp(parse(renderSheetSVG(sheet)), 'titleblock'), 'text').some((t) => t.text === 'Shop Co'));
});

test('heading: centred bold 0.28 text with an explicit underline sized 0.6 x size x chars', () => {
  const root = parse(renderSheetSVG(sampleSheet()));
  const h = grp(root, 'heading');
  const t = one(h, (n) => n.name === 'text', 'heading text');
  assert.equal(t.text, 'JOB 1042 FAN SKID');
  assert.equal(t.attrs['text-anchor'], 'middle');
  assert.equal(t.attrs['font-weight'], 'bold');
  near(num(t, 'x'), 8.5);
  near(num(t, 'y'), 0.85);
  near(num(t, 'font-size'), 0.28, 1e-9);
  const u = seg(one(h, (n) => n.name === 'line', 'underline'));
  const width = 0.6 * 0.28 * 'JOB 1042 FAN SKID'.length;
  near(u[0], 8.5 - width / 2);
  near(u[2], 8.5 + width / 2);
  assert.equal(u[1], u[3]);
  assert.ok(u[1] > 0.85 && u[1] < 0.95, 'just below the baseline');
  // no heading -> no heading group
  const none = sampleSheet();
  none.heading = '';
  assert.equal(all(parse(renderSheetSVG(none)), (n) => n.attrs['data-kind'] === 'heading').length, 0);
  // a long heading shrinks to stay inside the border instead of overrunning it
  const long = sampleSheet();
  long.heading = 'X'.repeat(100); // 0.6 * 0.28 * 100 = 16.8" would not fit between the border lines
  const lh = grp(parse(renderSheetSVG(long)), 'heading');
  assert.ok(num(one(lh, (n) => n.name === 'text', 'text'), 'font-size') < 0.28);
  const lu = seg(one(lh, (n) => n.name === 'line', 'line'));
  assert.ok(lu[0] > 0.375 && lu[2] < 16.625);
});

test('drawingArea: the free area above the title block, below the heading; plus the strip left of the title block', () => {
  assert.deepEqual(drawingArea({ w: 17, h: 11, heading: 'X' }), { x: 0.375, y: 1.1, w: 16.25, h: 7.925 });
  assert.deepEqual(drawingArea({ w: 17, h: 11, heading: '' }), { x: 0.375, y: 0.375, w: 16.25, h: 8.65 });
  assert.deepEqual(drawingArea({}), { x: 0.375, y: 0.375, w: 16.25, h: 8.65 }, 'ANSI B by default');
  assert.deepEqual(drawingSideArea({ w: 17, h: 11 }), { x: 0.375, y: 9.025, w: 8.75, h: 1.6 });
  // neither overlaps the title block, and together with it they tile the inside of the border
  const area = drawingArea({ w: 17, h: 11 });
  const side = drawingSideArea({ w: 17, h: 11 });
  assert.ok(area.y + area.h <= TITLE_BLOCK.y + 1e-9);
  assert.ok(side.x + side.w <= TITLE_BLOCK.x + 1e-9);
  near(area.h * area.w + side.h * side.w + TITLE_BLOCK.w * TITLE_BLOCK.h, 16.25 * 10.25, 1e-9);
  assert.deepEqual(drawingArea({ w: 11, h: 8.5 }), { x: 0.375, y: 0.375, w: 10.25, h: 6.15 });
  assert.deepEqual(titleBlockRect({ w: 11, h: 8.5 }), { x: 3.125, y: 6.525, w: 7.5, h: 1.6 });
});

// ───────────────────────────── views ─────────────────────────────

const sheetWith = (extra) => ({ ...sampleSheet(), views: [], ...extra });
const render = (extra, opts) => {
  const svg = renderSheetSVG(sheetWith(extra), opts);
  return { svg, root: parse(svg) };
};

test('view: visible / hidden / tangent / bend / hatch curves with the shop line weights', () => {
  const root = parse(renderSheetSVG(sampleSheet()));
  const v = grp(root, 'view', 'v1');
  const path = (cls) => one(v, (n) => n.name === 'path' && hasClass(n, cls), cls);
  const vis = path('visible');
  assert.equal(vis.attrs.d, 'M1 2L7 2L7 7L1 7L1 2');
  assert.deepEqual(
    [vis.attrs.stroke, vis.attrs['stroke-width'], vis.attrs.fill, vis.attrs['stroke-linejoin'], vis.attrs['stroke-linecap']],
    ['#000', '0.012', 'none', 'round', 'round'],
  );
  assert.equal(vis.attrs['stroke-dasharray'], undefined, 'visible curves are solid');
  const hid = path('hidden');
  assert.equal(hid.attrs.d, 'M2 3L6 3');
  assert.deepEqual(attrsOf(hid, 'stroke', 'stroke-width', 'stroke-dasharray', 'fill'), ['#000', '0.008', '0.08 0.04', 'none']);
  const tan = path('tangent');
  assert.deepEqual([tan.attrs.stroke, tan.attrs['stroke-width'], tan.attrs['stroke-dasharray']], ['#888', '0.006', undefined]);
  const bend = path('bend');
  assert.equal(bend.attrs.d, 'M3 2L3 7');
  assert.deepEqual(attrsOf(bend, 'stroke', 'stroke-width', 'stroke-dasharray'), ['#1a7f37', '0.008', '0.12 0.05 0.02 0.05']);
  const hatch = path('hatch');
  assert.equal(hatch.attrs.d, 'M2 5L4 5L4 6.5L2 6.5Z');
  assert.equal(hatch.attrs.fill, 'url(#jd-hatch)');
  assert.deepEqual([hatch.attrs.stroke, hatch.attrs['stroke-width']], ['#000', '0.01']);
  // the 45 degree hatch pattern (0.1" spacing, 0.005" lines) is defined once, in <defs>
  const defs = one(root, (n) => n.name === 'defs', 'defs');
  const pat = one(defs, (n) => n.name === 'pattern', 'pattern');
  assert.equal(pat.attrs.id, 'jd-hatch');
  assert.deepEqual(attrsOf(pat, 'patternUnits', 'width', 'height', 'patternTransform'), ['userSpaceOnUse', '0.1', '0.1', 'rotate(45)']);
  assert.equal(one(pat, (n) => n.name === 'line', 'pattern line').attrs['stroke-width'], '0.005');
});

test('view: several polylines share one path; degenerate and non-finite input is skipped', () => {
  const sheet = sampleSheet();
  sheet.views[0].curves = {
    visible: [[0, 0, 1, 1], [5, 5], [], [1, NaN, 2, 2, 3, 3], null], hidden: [], tangent: [], bend: [], hatch: [[0, 0, 1, 0]],
  };
  const svg = renderSheetSVG(sheet);
  assert.ok(!BAD_OUTPUT.test(svg));
  const v = grp(parse(svg), 'view', 'v1');
  assert.equal(one(v, (n) => hasClass(n, 'visible'), 'visible').attrs.d, 'M0 0L1 1M2 2L3 3');
  assert.equal(els(v, 'path', 'hidden').length + els(v, 'path', 'tangent').length + els(v, 'path', 'bend').length, 0);
  assert.equal(els(v, 'path', 'hatch').length, 0, 'a 2-point "polygon" is not a polygon');
  assert.equal(all(parse(svg), (n) => n.name === 'pattern').length, 1, 'the pattern exists even when nothing uses it');
});

test('view: label is centred, underlined at its width; the sublabel is smaller and not underlined', () => {
  const v = grp(parse(renderSheetSVG(sampleSheet())), 'view', 'v1');
  const label = els(v, 'text').find((t) => t.text === 'FRONT VIEW');
  assert.deepEqual([num(label, 'x'), num(label, 'y'), num(label, 'font-size'), label.attrs['text-anchor']], [4, 8.4, 0.14, 'middle']);
  const underlines = els(v, 'line', 'underline');
  assert.equal(underlines.length, 1);
  const u = seg(underlines[0]);
  const width = 0.6 * 0.14 * 'FRONT VIEW'.length;
  near(u[0], 4 - width / 2);
  near(u[2], 4 + width / 2);
  assert.equal(u[1], u[3]);
  assert.ok(u[1] > 8.4 && u[1] < 8.5);
  const sub = els(v, 'text').find((t) => t.text === 'SCALE 1:12');
  assert.deepEqual([num(sub, 'x'), num(sub, 'font-size'), sub.attrs['text-anchor']], [4, 0.11, 'middle']);
  assert.ok(num(sub, 'y') > u[1], 'the sublabel is below the underline');
  // no label, no text
  const bare = sampleSheet();
  Object.assign(bare.views[0], { label: '', sublabel: '' });
  const bv = grp(parse(renderSheetSVG(bare)), 'view', 'v1');
  assert.equal(els(bv, 'text').length + els(bv, 'line').length, 0);
});

test('view: circular clip applies to the curves and the circle itself is drawn at 0.012', () => {
  const detail = (id) => ({
    id, label: 'DETAIL A', sublabel: 'SCALE 4" = 1\'-0"', labelAt: [12, 6.5], clip: { cx: 12, cy: 4.5, r: 1.5 },
    curves: { visible: [[10.5, 4.5, 13.5, 4.5]], hidden: [], tangent: [], bend: [], hatch: [] },
  });
  const { root } = render({ views: [detail('d1'), detail('d2')] });
  const clips = all(root, (n) => n.name === 'clipPath');
  assert.equal(clips.length, 1, 'two views with the same circle share one clipPath definition');
  const cc = clips[0].children[0];
  assert.deepEqual([cc.name, num(cc, 'cx'), num(cc, 'cy'), num(cc, 'r')], ['circle', 12, 4.5, 1.5]);
  const v = grp(root, 'view', 'd1');
  const wrap = one(v, (n) => n.name === 'g' && n.attrs['clip-path'] !== undefined, 'clip wrapper');
  assert.equal(wrap.attrs['clip-path'], `url(#${clips[0].attrs.id})`);
  assert.equal(els(wrap, 'path', 'visible').length, 1, 'the curves are inside the clipped group');
  const ring = one(v, (n) => n.name === 'circle' && hasClass(n, 'clip'), 'clip circle');
  assert.deepEqual([...numsOf(ring, 'cx', 'cy', 'r'), ...attrsOf(ring, 'fill', 'stroke-width')], [12, 4.5, 1.5, 'none', '0.012']);
  assert.equal(all(wrap, (n) => n === ring).length, 0, 'the circle outline is not clipped by itself');
  const hit = one(v, (n) => hasClass(n, 'hit'), 'hit');
  assert.deepEqual(['x', 'y', 'width', 'height'].map((k) => num(hit, k)), [10.5, 3, 3, 3]);
  assert.ok(els(v, 'text').some((t) => t.text === 'SCALE 4" = 1\'-0"'), 'quotes survive the XML round trip');
  const other = render({ views: [{ ...detail('d3'), clip: { cx: 5, cy: 5, r: 1 } }, detail('d1')] });
  assert.equal(all(other.root, (n) => n.name === 'clipPath').length, 2);
  assert.equal(new Set(all(other.root, (n) => n.name === 'clipPath').map((n) => n.attrs.id)).size, 2, 'different circles, different ids');
});

test('view: hit rectangle covers the curve bounds (screen only)', () => {
  const v = grp(parse(renderSheetSVG(sampleSheet())), 'view', 'v1');
  const hit = one(v, (n) => hasClass(n, 'hit'), 'hit');
  assert.equal(hit.name, 'rect');
  assert.deepEqual(['x', 'y', 'width', 'height'].map((k) => num(hit, k)), [1, 2, 6, 5]);
  assert.equal(hit.attrs.fill, 'transparent');
  assert.equal(hit.attrs['pointer-events'], 'all');
  assert.equal(v.children[0], hit, 'the hit rect sits below the curves inside the group');
});

// ───────────────────────────── linear dimensions ─────────────────────────────

const FRACT = { prefix: '', whole: '36', num: '1', den: '16', suffix: 'in' };
/** Distance of point p from the infinite line through s[0..1] -> s[2..3]. */
const lineDist = (p, s) => Math.abs((s[2] - s[0]) * (s[1] - p[1]) - (s[0] - p[0]) * (s[3] - s[1])) / Math.hypot(s[2] - s[0], s[3] - s[1]);

test('linear h dim: the dimension line is at y = at[1]; extension lines keep a 1/16 gap and run 1/8 past it', () => {
  for (const atY of [1.5, 3]) { // above and below the measured points (y = 2)
    const dim = { id: 'd1', kind: 'linear', orient: 'h', a: [1, 2], b: [7, 2], at: [4, atY], text: FRACT };
    const lay = layoutDim(dim);
    assert.deepEqual(lay.dimLine, [1, atY, 7, atY]);
    const s = atY < 2 ? -1 : 1; // direction measured point -> dimension line
    assert.equal(lay.ext.length, 2);
    [1, 7].forEach((x, i) => {
      const e = lay.ext[i];
      assert.deepEqual([e[0], e[2]], [x, x], 'extension lines are vertical');
      near(e[1], 2 + s * 0.0625, 1e-12, 'starts 1/16" from the measured point');
      near(e[3], atY + s * 0.125, 1e-12, 'ends 1/8" past the dimension line');
    });
    assert.equal(lay.outside, false);
    assert.equal(lay.length, 6);
    // and the SVG says the same
    const { root, svg } = render({ dims: [dim] });
    assert.ok(!BAD_OUTPUT.test(svg));
    const g = grp(root, 'dim', 'd1');
    const dl = one(g, (n) => n.name === 'line' && hasClass(n, 'dim'), 'dimension line');
    assert.deepEqual(seg(dl), [1, atY, 7, atY]);
    assert.deepEqual([dl.attrs.stroke, dl.attrs['stroke-width']], ['#000', '0.007']);
    const ext = els(g, 'line', 'ext').map(seg);
    assert.equal(ext.length, 2);
    ext.forEach((e, i) => lay.ext[i].forEach((v, k) => near(e[k], v, 1e-4)));
    assert.ok(els(g, 'line', 'ext').every((n) => n.attrs['stroke-width'] === '0.007' && n.attrs.stroke === '#000'));
  }
});

test('linear dim: filled arrowheads 0.125 long and 0.04 half-width, tips on the extension lines, pointing outward when they fit', () => {
  const dim = { id: 'd1', kind: 'linear', orient: 'h', a: [1, 2], b: [7, 2], at: [4, 1.5], text: '24in' };
  const g = grp(render({ dims: [dim] }).root, 'dim', 'd1');
  const arrows = els(g, 'polygon', 'arrow');
  assert.equal(arrows.length, 2);
  const tips = [[1, 1.5], [7, 1.5]];
  arrows.forEach((ar, i) => {
    assert.equal(ar.attrs.fill, '#000');
    const [tip, b1, b2] = pts(ar);
    nearPt(tip, tips[i], 1e-4, `arrow ${i} tip`);
    const base = [(b1[0] + b2[0]) / 2, (b1[1] + b2[1]) / 2];
    near(Math.hypot(base[0] - tip[0], base[1] - tip[1]), 0.125, 1e-3, 'length');
    near(Math.hypot(b1[0] - b2[0], b1[1] - b2[1]) / 2, 0.04, 1e-3, 'half-width');
    assert.ok(Math.abs(b1[1] - b2[1]) > 0.07, 'the base is perpendicular to the dimension line');
    assert.ok((base[0] - tip[0]) * (i === 0 ? 1 : -1) > 0, 'the body lies between the extension lines');
  });
});

test('linear dim: fits -> arrows inside, text centred above the line; the boundary is text width + 0.3', () => {
  const dim = (len) => ({ kind: 'linear', orient: 'h', a: [0, 0], b: [len, 0], at: [len / 2, 1], text: '24in' });
  const w = layoutDim(dim(5)).text.width;
  near(w, 4 * 0.55 * 0.125, 1e-4); // '24in' = 4 characters at 0.55 x 0.125
  assert.equal(layoutDim(dim(w + 0.3 + 0.01)).outside, false);
  assert.equal(layoutDim(dim(w + 0.3 - 0.01)).outside, true);
  const lay = layoutDim(dim(5));
  assert.equal(lay.text.anchor, 'middle');
  near(lay.text.x, 2.5);
  assert.ok(lay.text.y < 1 && lay.text.y > 1 - 0.1, 'baseline just above the dimension line');
  assert.equal(lay.text.angle, 0);
});

test('linear dim text: true stacked fraction - whole at full height, numerator over denominator at 0.6x with a bar', () => {
  const dim = { id: 'd1', kind: 'linear', orient: 'h', a: [1, 2], b: [7, 2], at: [4, 1.5], text: FRACT };
  const g = grp(render({ dims: [dim] }).root, 'dim', 'd1');
  const tg = one(g, (n) => n.name === 'g' && hasClass(n, 'dimtext'), 'dimtext');
  assert.equal(tg.attrs['data-text'], '36 1/16in');
  const t = els(tg, 'text');
  assert.deepEqual(t.map((x) => x.text), ['36', '1', '16', 'in']);
  const [whole, numer, denom, suffix] = t;
  assert.deepEqual([whole, suffix].map((x) => num(x, 'font-size')), [0.125, 0.125]);
  assert.deepEqual([numer, denom].map((x) => num(x, 'font-size')), [0.075, 0.075]); // 0.6 x
  const bar = one(tg, (n) => n.name === 'line', 'fraction bar');
  const [bx1, by1, bx2, by2] = seg(bar);
  assert.equal(by1, by2);
  assert.ok(num(numer, 'y') < by1 && by1 < num(denom, 'y'), 'numerator above the bar, denominator below it');
  assert.equal(num(numer, 'x'), num(denom, 'x'), 'stacked on one centre line');
  near((bx1 + bx2) / 2, num(numer, 'x'), 1e-3);
  assert.ok(num(whole, 'x') < bx1 && bx2 < num(suffix, 'x'), 'whole, then fraction, then suffix, left to right');
  assert.equal(num(whole, 'y'), num(suffix, 'y'), 'same baseline');
  assert.ok(by1 < num(whole, 'y') && by1 > num(whole, 'y') - 0.125, 'the bar sits at mid height of the whole number');
  const lineY = 1.5;
  assert.ok(num(whole, 'y') < lineY && num(denom, 'y') < lineY, 'all text above the dimension line');
  // centred on x = 4
  const width = stackedText(0, 0, FRACT, 0.125, 'start').width;
  near(num(whole, 'x') + width / 2, 4, 1e-3);
  const full = grp(render({ dims: [dim] }).root, 'dim', 'd1');
  assert.equal(full.children.some((c) => c.name === 'text'), false, 'the text lives in the dimtext group');
});

test('linear dim: a plain dimension string is parsed into a stacked fraction; free text stays plain', () => {
  const hdim = (text) => ({ id: 'd1', kind: 'linear', orient: 'h', a: [0, 0], b: [6, 0], at: [3, 1], text });
  const stacked = grp(render({ dims: [hdim('10 11/16')] }).root, 'dim', 'd1');
  assert.deepEqual(texts(stacked), ['10', '11', '16']);
  const plain = grp(render({ dims: [hdim('3 SIDE TYP')] }).root, 'dim', 'd1');
  assert.deepEqual(texts(plain), ['3 SIDE TYP']);
  const unit = grp(render({ dims: [hdim('24in')] }).root, 'dim', 'd1');
  assert.deepEqual(texts(unit), ['24in'], 'no fraction: one text run');
  const noted = grp(render({ dims: [hdim('34 11/16 TYP')] }).root, 'dim', 'd1');
  assert.deepEqual(texts(noted), ['34', '11', '16', 'TYP'], 'the note after a stacked fraction stays attached');
  assert.equal(one(noted, (n) => hasClass(n, 'dimtext'), 'text').attrs['data-text'], '34 11/16 TYP');
  assert.deepEqual(texts(grp(render({ dims: [hdim('3 SIDE TYP')] }).root, 'dim', 'd1')), ['3 SIDE TYP']);
});

test('linear h dim: reversed a/b measure the same; too short -> arrows outside pointing in, text beyond b', () => {
  // (0.118.0 c118d) the words fit between the lines but the arrows do not: the words stay between, the arrows flip out
  const mid = layoutDim({ kind: 'linear', orient: 'h', a: [1, 2], b: [1.4, 2], at: [1.2, 1.4], text: '10 11/16' });
  assert.equal(mid.outside, true); assert.equal(mid.textOut, false); assert.equal(mid.text.anchor, 'middle');
  // too short for the words too: they go beyond b (0.15" for 10 11/16)
  const fwd = layoutDim({ kind: 'linear', orient: 'h', a: [1, 2], b: [1.15, 2], at: [1.075, 1.4], text: '10 11/16' });
  assert.equal(fwd.outside, true);
  assert.deepEqual(fwd.dimLine, [1, 1.4, 1.15, 1.4]);
  assert.equal(fwd.stubs.length, 2);
  const [aArrow, bArrow] = fwd.arrows;
  nearPt(aArrow.tip, [1, 1.4]);
  nearPt(bArrow.tip, [1.15, 1.4]);
  nearPt(aArrow.dir, [1, 0], 1e-12, 'a-side arrow points toward b');
  nearPt(bArrow.dir, [-1, 0], 1e-12, 'b-side arrow points toward a');
  assert.ok(aArrow.pts[2] < 1 && bArrow.pts[2] > 1.15, 'the arrow bodies are outside the extension lines');
  assert.equal(fwd.text.anchor, 'start');
  assert.ok(fwd.text.x > 1.15 + 0.125, 'text starts beyond b, clear of its arrow');
  near(fwd.text.y, 1.4 + 0.36 * 0.125, 1e-9); // centred on the dimension line
  const rev = layoutDim({ kind: 'linear', orient: 'h', a: [1.15, 2], b: [1, 2], at: [1.075, 1.4], text: '10 11/16' });
  assert.equal(rev.outside, true);
  assert.equal(rev.text.anchor, 'end');
  assert.ok(rev.text.x < 1 - 0.125, 'beyond b, which is now on the left');
  const long = layoutDim({ kind: 'linear', orient: 'h', a: [7, 2], b: [1, 2], at: [4, 1.5], text: '24in' });
  assert.equal(long.outside, false);
  assert.deepEqual(long.dimLine, [7, 1.5, 1, 1.5]);
  assert.equal(long.text.anchor, 'middle');
  assert.equal(long.text.angle, 0, 'right-to-left measuring still reads left-to-right');
  assert.equal(long.length, 6);
});

test('linear v dim: the dimension line is at x = at[0]; text reads from the right (rotated -90), left of the line', () => {
  for (const atX of [0.5, 1.5]) { // left and right of the measured points (x = 1)
    const dim = { id: 'd2', kind: 'linear', orient: 'v', a: [1, 2], b: [1, 7], at: [atX, 4.5], text: '10 11/16' };
    const lay = layoutDim(dim);
    assert.deepEqual(lay.dimLine, [atX, 2, atX, 7]);
    const s = atX < 1 ? -1 : 1;
    lay.ext.forEach((e, i) => {
      const y = [2, 7][i];
      assert.deepEqual([e[1], e[3]], [y, y], 'extension lines are horizontal');
      near(e[0], 1 + s * 0.0625, 1e-12);
      near(e[2], atX + s * 0.125, 1e-12);
    });
    assert.equal(lay.text.angle, -90);
    nearPt([lay.text.x, lay.text.y], [atX - 0.05, 4.5], 1e-9);
    const g = grp(render({ dims: [dim] }).root, 'dim', 'd2');
    const rotated = one(g, (n) => n.name === 'g' && n.attrs.transform !== undefined, 'rotated text');
    assert.equal(rotated.attrs.transform, `translate(${fmt(atX - 0.05)} 4.5) rotate(-90)`);
    assert.deepEqual(seg(one(g, (n) => hasClass(n, 'dim'), 'dim line')), [atX, 2, atX, 7]);
  }
  // measured downward or upward, the text still reads bottom-to-top
  assert.equal(layoutDim({ kind: 'linear', orient: 'v', a: [1, 7], b: [1, 2], at: [0.5, 4.5], text: '5' }).text.angle, -90);
  // short -> outside, beyond b
  const short = layoutDim({ kind: 'linear', orient: 'v', a: [1, 2], b: [1, 2.08], at: [0.5, 2.04], text: '3/8' });
  assert.equal(short.outside, true);
  assert.ok(short.text.y > 2.08 + 0.125, 'beyond b (below it)');
  assert.equal(short.text.anchor, 'end', 'reading upward, the text ends at the anchor so it extends further down');
});

test('linear aligned dim: parallel to a->b, through at, text never upside down', () => {
  const a = [0, 0];
  const b = [3, 3];
  const at = [2, 1];
  const lay = layoutDim({ kind: 'linear', orient: 'aligned', a, b, at, text: '24in' });
  const [x1, y1, x2, y2] = lay.dimLine;
  near(Math.atan2(y2 - y1, x2 - x1), Math.PI / 4, 1e-12, 'parallel to a->b');
  near(lineDist(at, lay.dimLine), 0, 1e-12, 'the dimension line passes through at');
  nearPt([x1, y1], [0.5, -0.5]);
  nearPt([x2, y2], [3.5, 2.5]);
  near(lay.length, Math.hypot(3, 3), 1e-12);
  // extension lines are perpendicular to a->b; gap 1/16 from the points, 1/8 past the dimension line
  lay.ext.forEach((e, i) => {
    const m = [a, b][i];
    const p = [[x1, y1], [x2, y2]][i];
    near((e[2] - e[0]) * 1 + (e[3] - e[1]) * 1, 0, 1e-12, 'perpendicular');
    near(Math.hypot(e[0] - m[0], e[1] - m[1]), 0.0625, 1e-12);
    near(Math.hypot(e[2] - p[0], e[3] - p[1]), 0.125, 1e-12);
  });
  assert.equal(lay.text.angle, 45);
  // every direction of the same segment keeps the text upright (angle in [-90, 90))
  const directions = [
    [[0, 0], [3, 3]], [[3, 3], [0, 0]], [[0, 3], [3, 0]], [[3, 0], [0, 3]], [[0, 0], [3, 0.001]], [[0, 0], [-3, -0.001]],
  ];
  for (const [p, q] of directions) {
    const L = layoutDim({ kind: 'linear', orient: 'aligned', a: p, b: q, at: [1.5, 1.5], text: '24in' });
    assert.ok(L.text.angle >= -90 && L.text.angle < 90, `angle ${L.text.angle} for ${p} -> ${q}`);
    const rad = (L.text.angle * Math.PI) / 180;
    const dir = [q[0] - p[0], q[1] - p[1]];
    near(Math.abs(Math.cos(rad) * dir[1] - Math.sin(rad) * dir[0]) / Math.hypot(...dir), 0, 1e-9, 'text runs along the dimension line');
    assert.ok(Math.cos(rad) > -1e-9, 'reading direction points right (or exactly up)');
  }
  assert.equal(layoutDim({ kind: 'linear', orient: 'aligned', a: [0, 3], b: [3, 0], at: [1, 1], text: '2' }).text.angle, -45);
  // the SVG rotates the text by that angle about its anchor, above the line
  const g = grp(render({ dims: [{ id: 'a1', kind: 'linear', orient: 'aligned', a, b, at, text: '24in' }] }).root, 'dim', 'a1');
  const rot = one(g, (n) => n.name === 'g' && n.attrs.transform !== undefined, 'rotated text');
  assert.ok(rot.attrs.transform.endsWith('rotate(45)'), rot.attrs.transform);
});

// ───────────────────────────── diameter, radius, angular ─────────────────────────────

test('diameter dim: leader from the circle edge (on the ray c->at) to at, arrow touching the circle, 0.2 shoulder, text after it', () => {
  const dim = { id: 'r1', kind: 'diameter', c: [5, 5], r: 1, at: [7, 3], text: 'Ø2 1/2' };
  const lay = layoutDim(dim);
  const E = [5 + Math.SQRT1_2, 5 - Math.SQRT1_2]; // on the circle, on the ray from c toward at
  nearPt(lay.leader.slice(0, 2), E, 1e-9, 'leader start');
  nearPt(lay.leader.slice(2), [7, 3], 1e-9, 'leader end');
  near(Math.hypot(lay.leader[0] - 5, lay.leader[1] - 5), 1, 1e-9, 'start is on the circle');
  assert.equal(lay.arrows.length, 1);
  nearPt(lay.arrows[0].tip, E, 1e-9, 'the arrowhead touches the circle');
  nearPt(lay.arrows[0].dir, [-Math.SQRT1_2, Math.SQRT1_2], 1e-9, 'and points at it');
  assert.deepEqual(lay.shoulder, [7, 3, 7.2, 3], 'horizontal 0.2" shoulder at `at`, toward the text');
  assert.equal(lay.text.anchor, 'start');
  assert.equal(lay.text.angle, 0);
  assert.ok(lay.text.x > 7.2 && lay.text.x < 7.3, 'the text follows the shoulder');
  near(lay.text.y, 3 + 0.36 * 0.125, 1e-9);
  assert.deepEqual(lay.segments.map((s) => s.role), ['leader', 'shoulder']);
  // rendered: Ø is part of the text, the fraction stacks
  const g = grp(render({ dims: [dim] }).root, 'dim', 'r1');
  assert.deepEqual(seg(one(g, (n) => hasClass(n, 'leader'), 'leader')).map((v) => Math.round(v * 1e4) / 1e4), [5.7071, 4.2929, 7, 3]);
  assert.deepEqual(seg(one(g, (n) => hasClass(n, 'shoulder'), 'shoulder')), [7, 3, 7.2, 3]);
  assert.equal(els(g, 'polygon', 'arrow').length, 1);
  assert.deepEqual(texts(g), ['Ø2', '1', '2']);
  assert.equal(one(g, (n) => hasClass(n, 'dimtext'), 'text').attrs['data-text'], 'Ø2 1/2');
});

test('radius dim: a target to the left puts the shoulder and text on the left; a target inside the circle still touches the edge', () => {
  const left = layoutDim({ kind: 'radius', c: [5, 5], r: 1, at: [3, 6.5], text: 'R3/4' });
  nearPt(left.leader.slice(0, 2), [4.2, 5.6], 1e-9);
  assert.deepEqual(left.shoulder, [3, 6.5, 2.8, 6.5]);
  assert.equal(left.text.anchor, 'end');
  assert.ok(left.text.x < 2.8);
  const inside = layoutDim({ kind: 'radius', c: [13, 5], r: 0.8, at: [13.2, 5.2], text: 'R3/4' });
  near(Math.hypot(inside.leader[0] - 13, inside.leader[1] - 5), 0.8, 1e-9, 'the leader still starts on the circle');
  nearPt(inside.arrows[0].tip, inside.leader.slice(0, 2), 1e-12);
  assert.ok(inside.arrows[0].dir[0] > 0 && inside.arrows[0].dir[1] > 0, 'pointing outward at the edge from inside');
  assert.ok(inside.arrows[0].pts.every(Number.isFinite));
});

test('angular dim: arc about c from c->a to c->b through `at`, radius |at - c|, arrows at both ends, text at the arc middle', () => {
  const dim = { id: 'g1', kind: 'angular', c: [0, 0], a: [2, 0], b: [0, 2], at: [1.2, 1.2], text: '90°' };
  const lay = layoutDim(dim);
  const R = Math.hypot(1.2, 1.2);
  near(lay.arc.r, R, 1e-12);
  nearPt(lay.arc.c, [0, 0]);
  near(lay.arc.sweep, Math.PI / 2, 1e-12);
  nearPt(lay.arc.p0, [R, 0], 1e-9);
  nearPt(lay.arc.p1, [0, R], 1e-9);
  assert.equal(lay.arc.d, `M${fmt(R)} 0A${fmt(R)} ${fmt(R)} 0 0 1 0 ${fmt(R)}`);
  assert.equal(lay.ext.length, 0, 'the arc stops short of a and b: no extension lines');
  assert.equal(lay.arrows.length, 2);
  nearPt(lay.arrows[0].tip, lay.arc.p0, 1e-9);
  nearPt(lay.arrows[1].tip, lay.arc.p1, 1e-9);
  nearPt(lay.arrows[0].dir, [0, -1], 0.05, 'arrow at the start points away along the arc tangent');
  nearPt(lay.arrows[1].dir, [-1, 0], 0.05, 'arrow at the end points away along the arc tangent');
  assert.equal(lay.outside, false);
  // the text box is centred on the 45 degree ray, outside the arc
  const cs = lay.text.corners;
  const centre = [(cs[0] + cs[2] + cs[4] + cs[6]) / 4, (cs[1] + cs[3] + cs[5] + cs[7]) / 4];
  near(Math.atan2(centre[1], centre[0]), Math.PI / 4, 1e-9, 'at the arc middle');
  assert.ok(Math.hypot(centre[0], centre[1]) > R, 'beyond the arc, not on it');
  assert.equal(lay.text.angle, 0);
  // `at` on the other side picks the reflex angle
  const reflex = layoutDim({ ...dim, at: [1.2, -1.2], text: '270°' });
  near(reflex.arc.sweep, (3 * Math.PI) / 2, 1e-12);
  assert.ok(reflex.arc.d.includes(' 0 1 1 '), 'large-arc flag set');
  nearPt(reflex.arc.p0, [0, R], 1e-9, 'runs from the b ray round to the a ray');
  nearPt(reflex.arc.p1, [R, 0], 1e-9);
  // rendered: one arc path, two arrowheads, the stacked-fraction-free text
  const g = grp(render({ dims: [dim] }).root, 'dim', 'g1');
  assert.equal(one(g, (n) => n.name === 'path' && hasClass(n, 'arc'), 'arc').attrs.d, lay.arc.d);
  assert.equal(els(g, 'polygon', 'arrow').length, 2);
  assert.deepEqual(texts(g), ['90°']);
});

test('angular dim: extension rays when the arc lies past the a / b points; arrows go outside on a tiny angle', () => {
  const far = layoutDim({ kind: 'angular', c: [0, 0], a: [1, 0], b: [0, 1], at: [2, 2], text: '90°' });
  const R = Math.hypot(2, 2);
  assert.equal(far.ext.length, 2);
  nearPt(far.ext[0].slice(0, 2), [1.0625, 0], 1e-12, 'a ray starts 1/16 past a');
  nearPt(far.ext[0].slice(2), [R + 0.125, 0], 1e-12, 'and ends 1/8 past the arc');
  nearPt(far.ext[1].slice(0, 2), [0, 1.0625], 1e-12);
  nearPt(far.ext[1].slice(2), [0, R + 0.125], 1e-12);
  const oneRay = layoutDim({ kind: 'angular', c: [0, 0], a: [3, 0], b: [0, 1], at: [2, 2], text: '90°' });
  assert.equal(oneRay.ext.length, 1, 'only the b ray needs one');
  const tiny = layoutDim({ kind: 'angular', c: [0, 0], a: [2, 0], b: [2, 0.1], at: [2.5, 0.05], text: '3°' });
  assert.equal(tiny.outside, true);
  assert.equal(tiny.arcExt.length, 2);
  nearPt(tiny.arrows[0].tip, tiny.arc.p0, 1e-9);
  nearPt(tiny.arrows[1].tip, tiny.arc.p1, 1e-9);
  assert.ok(tiny.arrows[0].dir[1] > 0.9, 'the start arrow points along the arc, toward the other end');
  assert.ok(tiny.arrows[1].dir[1] < -0.9, 'the end arrow points back toward the start');
});

test('layoutDim: result shape (segments, bbox, hit rectangles) and undrawable dims', () => {
  const lay = layoutDim({ kind: 'linear', orient: 'h', a: [1, 2], b: [7, 2], at: [4, 1.5], text: '24in' });
  assert.deepEqual(lay.segments.map((s) => s.role), ['ext', 'ext', 'dim']);
  assert.equal(lay.segments[2].p, lay.dimLine);
  assert.ok(lay.bbox[0] <= 1 && lay.bbox[2] >= 7 && lay.bbox[1] < 1.4 && lay.bbox[3] >= 2 - 0.0625);
  assert.equal(lay.hits.length, 2, 'one rectangle around the lines, one around the text');
  const [lineBox, textBox] = lay.hits;
  assert.ok(lineBox[0] < 1 && lineBox[2] > 7 && lineBox[1] < 1.5 && lineBox[3] > 1.5);
  assert.ok(textBox[0] < 4 && textBox[2] > 4 && textBox[3] < 1.55);
  const bad = [
    null, undefined, 5, 'x', {}, { kind: 'bogus' },
    { kind: 'linear', a: [0, 0], b: [NaN, 1], at: [0, 0], text: '1' },
    { kind: 'linear', a: [0, 0], b: [1, 1], text: '1' },
    { kind: 'diameter', c: [0, 0], r: NaN, at: [1, 1], text: 'x' },
    { kind: 'radius', c: [0, 0], r: 1, at: [Infinity, 1], text: 'x' },
    { kind: 'angular', c: [0, 0], a: [0, 0], b: [1, 0], at: [1, 1], text: 'x' },
    { kind: 'angular', c: [0, 0], a: [1, 0], b: [2, 0], at: [1, 1], text: 'x' },
  ];
  for (const d of bad) assert.equal(layoutDim(d), null, JSON.stringify(d));
  const { svg, root } = render({
    dims: [
      ...bad.filter((d) => d && typeof d === 'object').map((d, i) => ({ ...d, id: `bad${i}` })),
      { id: 'ok', kind: 'linear', orient: 'h', a: [0, 0], b: [4, 0], at: [2, 1], text: '4' },
    ],
  });
  assert.ok(!BAD_OUTPUT.test(svg));
  assert.equal(all(root, (n) => n.attrs['data-kind'] === 'dim').length, 1, 'only the drawable dimension is emitted');
  // degenerate but drawable: a and b coincide along the axis
  const zero = layoutDim({ kind: 'linear', orient: 'h', a: [2, 0], b: [2, 0], at: [2, 1], text: '0' });
  assert.equal(zero.outside, true);
  assert.ok(zero.arrows.every((a) => a.pts.every(Number.isFinite)));
});

// ───────────────────────────── stacked text ─────────────────────────────

test('stackedText: svg + estimated width, anchors, stacking, colour, escaping', () => {
  const parts = { prefix: '', whole: '10', num: '11', den: '16', suffix: '' };
  const r = stackedText(10, 5, parts, 0.125, 'start');
  assert.equal(typeof r.svg, 'string');
  const root = parse(`<g>${r.svg}</g>`);
  const t = els(root, 'text');
  assert.deepEqual(t.map((x) => x.text), ['10', '11', '16']);
  assert.deepEqual([num(t[0], 'x'), num(t[0], 'y'), num(t[0], 'font-size')], [10, 5, 0.125]);
  assert.deepEqual([num(t[1], 'font-size'), num(t[2], 'font-size')], [0.075, 0.075]);
  assert.equal(num(t[1], 'x'), num(t[2], 'x'));
  const bar = seg(one(root, (n) => n.name === 'line', 'bar'));
  assert.ok(num(t[1], 'y') < bar[1] && bar[1] < num(t[2], 'y'));
  near(r.width, 2 * 0.55 * 0.125 + 0.12 * 0.125 + (2 * 0.55 * 0.075 + 0.04 * 0.125), 1e-4); // whole + gap + fraction
  // anchors shift the text by the width
  const x0 = (anchor) => num(els(parse(`<g>${stackedText(10, 5, parts, 0.125, anchor).svg}</g>`), 'text')[0], 'x');
  near(x0('middle'), 10 - r.width / 2, 1e-4);
  near(x0('end'), 10 - r.width, 1e-4);
  // a pure fraction has no whole-number text; the suffix follows the bar
  const half = parse(`<g>${stackedText(0, 0, { prefix: '', whole: '', num: '1', den: '2', suffix: 'in' }, 0.125).svg}</g>`);
  assert.deepEqual(texts(half), ['1', '2', 'in']);
  // no fraction: one run, real text-anchor
  const plain = stackedText(3, 4, '24in', 0.125, 'middle');
  const pt = els(parse(`<g>${plain.svg}</g>`), 'text');
  assert.equal(pt.length, 1);
  assert.deepEqual([pt[0].text, pt[0].attrs['text-anchor'], num(pt[0], 'x'), num(pt[0], 'y')], ['24in', 'middle', 3, 4]);
  near(plain.width, 4 * 0.55 * 0.125, 1e-4);
  // the size scales everything, colour applies to text and bar
  const big = parse(`<g>${stackedText(0, 0, '1/2', 0.25, 'start', '#1f7ac0').svg}</g>`);
  assert.deepEqual(els(big, 'text').map((x) => num(x, 'font-size')), [0.15, 0.15]);
  assert.ok(els(big, 'text').every((x) => x.attrs.fill === '#1f7ac0'));
  assert.equal(one(big, (n) => n.name === 'line', 'bar').attrs.stroke, '#1f7ac0');
  // trailing text keeps a space-sized gap (SVG drops a leading space, so the layout adds it)
  const typ = stackedText(0, 0, '34 11/16 TYP', 0.125, 'start');
  near(typ.width, 2 * 0.06875 + 0.015 + 0.0875 + 0.0375 + 3 * 0.06875, 1e-4);
  const typText = els(parse(`<g>${typ.svg}</g>`), 'text');
  assert.equal(typText[typText.length - 1].text, 'TYP');
  assert.ok(num(typText[typText.length - 1], 'x') > num(typText[1], 'x') + 0.04, 'clear of the fraction');
  // defaults, empty and hostile input
  assert.equal(num(els(parse(`<g>${stackedText(0, 0, '5').svg}</g>`), 'text')[0], 'font-size'), 0.125);
  assert.equal(stackedText(0, 0, '').width, 0);
  assert.deepEqual(texts(parse(`<g>${stackedText(0, 0, 'a<b&c').svg}</g>`)), ['a<b&c']);
  assert.equal(stackedText(0, 0, { whole: 3, num: 1, den: 2 }).svg.includes('data-text="3 1/2"'), true, 'numbers are accepted');
});

// ───────────────────────────── notes, balloons, tables ─────────────────────────────

test('note: multi-line text at 1.4x line spacing in the note colour; no leader means no leader line', () => {
  const note = { id: 'n1', x: 2, y: 3, text: 'one\ntwo\nthree', leader: null, color: '#d00000', size: 0.125, align: 'start' };
  const g = grp(render({ notes: [note] }).root, 'note', 'n1');
  const t = els(g, 'text');
  assert.deepEqual(t.map((x) => x.text), ['one', 'two', 'three']);
  [3, 3 + 0.175, 3 + 0.35].forEach((y, i) => near(num(t[i], 'y'), y, 1e-9, `line ${i}`));
  assert.ok(t.every((x) => num(x, 'x') === 2 && num(x, 'font-size') === 0.125 && x.attrs.fill === '#d00000'));
  assert.ok(t.every((x) => x.attrs['text-anchor'] === undefined), 'start-aligned');
  assert.equal(els(g, 'line').length + els(g, 'polygon').length, 0);
  // defaults: size 0.125, black; middle alignment; blank lines keep their space; CR LF splits too
  const dflt = grp(render({ notes: [{ id: 'n2', x: 5, y: 5, text: 'a\n\nb', align: 'middle' }] }).root, 'note', 'n2');
  const dt = els(dflt, 'text');
  assert.deepEqual(dt.map((x) => x.text), ['a', 'b']);
  assert.deepEqual([num(dt[1], 'y'), ...attrsOf(dt[0], 'text-anchor', 'fill'), num(dt[0], 'font-size')], [5.35, 'middle', '#000', 0.125]);
  assert.deepEqual(texts(grp(render({ notes: [{ id: 'n3', x: 1, y: 1, text: 'a\r\nb' }] }).root, 'note', 'n3')), ['a', 'b']);
  // a free note keeps its asterisk; a larger size scales the line spacing
  const freeText = ['*Approximate weight of all components: 80-90 lbs.', '*cold/mixed air'];
  const free = grp(render({ notes: [{ id: 'n4', x: 1, y: 1, text: freeText.join('\n'), size: 0.2 }] }).root, 'note', 'n4');
  assert.deepEqual(texts(free), freeText);
  near(num(els(free, 'text')[1], 'y') - num(els(free, 'text')[0], 'y'), 0.28, 1e-9);
});

test('note leader: leaves the side of the note nearest the target and ends in an arrowhead on the target', () => {
  const base = { id: 'n1', x: 5, y: 5, text: 'ABCDEFGH', size: 0.125, color: '#000', align: 'start' };
  const cases = [
    ['right', [9, 5.05], (s) => s[0] > 5.55 && Math.abs(s[1] - 5.0) < 0.1],
    ['left', [1, 5], (s) => s[0] < 5 && Math.abs(s[1] - 5.0) < 0.1],
    ['above', [5.3, 1], (s) => s[1] < 4.9 && s[0] > 5 && s[0] < 5.55],
    ['below', [5.3, 9], (s) => s[1] > 5.0 && s[0] > 5 && s[0] < 5.55],
  ];
  for (const [name, target, startsOnSide] of cases) {
    const g = grp(render({ notes: [{ ...base, leader: target }] }).root, 'note', 'n1');
    const ln = seg(one(g, (n) => n.name === 'line' && hasClass(n, 'leader'), `${name} leader`));
    assert.ok(startsOnSide(ln.slice(0, 2)), `${name}: starts on that side of the note, got ${ln}`);
    nearPt(ln.slice(2), target, 1e-4, `${name}: ends on the target`);
    const [tip, b1, b2] = pts(one(g, (n) => n.name === 'polygon', `${name} arrow`));
    nearPt(tip, target, 1e-4, `${name}: arrow tip`);
    near(Math.hypot((b1[0] + b2[0]) / 2 - tip[0], (b1[1] + b2[1]) / 2 - tip[1]), 0.125, 1e-3, `${name}: arrow length`);
    // the arrow points along the leader (away from the note)
    const dir = [tip[0] - ln[0], tip[1] - ln[1]];
    const back = [(b1[0] + b2[0]) / 2 - tip[0], (b1[1] + b2[1]) / 2 - tip[1]];
    assert.ok(dir[0] * back[0] + dir[1] * back[1] < 0, `${name}: arrow points away from the note`);
  }
});

test('balloon: white circle r 0.18 (0.01 stroke) with the number centred; leader from the edge ending in a 0.02 dot', () => {
  const g = grp(render({ balloons: [{ id: 'b1', x: 5, y: 5, text: '12', leader: [3, 3] }] }).root, 'balloon', 'b1');
  const bubble = one(g, (n) => n.name === 'circle' && hasClass(n, 'bubble'), 'bubble');
  const bubbleAttrs = [...numsOf(bubble, 'cx', 'cy', 'r'), ...attrsOf(bubble, 'fill', 'stroke', 'stroke-width')];
  assert.deepEqual(bubbleAttrs, [5, 5, 0.18, '#fff', '#000', '0.01']);
  const label = one(g, (n) => n.name === 'text', 'number');
  assert.deepEqual([label.text, label.attrs['text-anchor'], num(label, 'x')], ['12', 'middle', 5]);
  assert.ok(num(label, 'y') > 5 && num(label, 'y') < 5.1, 'vertically centred on the circle');
  const ln = seg(one(g, (n) => n.name === 'line', 'leader'));
  nearPt(ln.slice(0, 2), [5 - 0.18 * Math.SQRT1_2, 5 - 0.18 * Math.SQRT1_2], 1e-4, 'starts on the circle edge');
  nearPt(ln.slice(2), [3, 3]);
  const dot = one(g, (n) => n.name === 'circle' && hasClass(n, 'dot'), 'dot');
  assert.deepEqual([num(dot, 'cx'), num(dot, 'cy'), num(dot, 'r'), dot.attrs.fill], [3, 3, 0.02, '#000']);
  // order: leader and dot are drawn before the circle so the white fill covers the line's start
  const order = g.children.filter((c) => c.name !== 'rect').map((c) => c.attrs.class);
  assert.ok(order.indexOf('bubble') > order.indexOf('leader'));
  // custom radius, no leader, a leader inside the circle (dot only)
  const big = grp(render({ balloons: [{ id: 'b2', x: 1, y: 1, r: 0.3, text: '7' }] }).root, 'balloon', 'b2');
  assert.equal(num(one(big, (n) => hasClass(n, 'bubble'), 'bubble'), 'r'), 0.3);
  assert.equal(els(big, 'line').length + els(big, 'circle', 'dot').length, 0);
  const inner = grp(render({ balloons: [{ id: 'b3', x: 1, y: 1, text: '7', leader: [1.05, 1] }] }).root, 'balloon', 'b3');
  assert.equal(els(inner, 'line').length, 0);
  assert.equal(els(inner, 'circle', 'dot').length, 1);
  // three digits still fit: the number shrinks instead of overrunning the circle
  const wide = grp(render({ balloons: [{ id: 'b4', x: 1, y: 1, text: '1234' }] }).root, 'balloon', 'b4');
  assert.ok(0.55 * num(one(wide, (n) => n.name === 'text', 'number'), 'font-size') * 4 <= 2 * 0.18);
});

const PARTS = {
  id: 't1', x: 10, y: 1, title: 'PARTS LIST',
  columns: [
    { key: 'item', label: 'ITEM', w: 0.5, align: 'center' },
    { key: 'qty', label: 'QTY', w: 0.5, align: 'center' },
    { key: 'desc', label: 'PART NAME', w: 2.5, align: 'left' },
    { key: 'len', label: 'LENGTH', w: 1, align: 'right' },
  ],
  rows: [{ item: 1, qty: 2, desc: 'ANSI_AISC C6X13', len: 'L=250"' }, { item: 2, qty: 4, desc: '3/16" PLATE' }],
};

test('table: title row, header row, data rows; 0.1 text padded 0.05, aligned per column; 0.008 grid', () => {
  assert.deepEqual(tableSize(PARTS), { w: 4.5, h: 0.88 });
  assert.deepEqual(tableSize({ ...PARTS, title: '' }), { w: 4.5, h: 0.66 }, 'no title row without a title');
  assert.deepEqual(tableSize({ ...PARTS, rowH: 0.3 }), { w: 4.5, h: 1.2 });
  assert.deepEqual(tableSize({ columns: [], rows: [] }), { w: 0, h: 0.22 });
  assert.deepEqual(tableSize(null), { w: 0, h: 0.22 });
  const g = grp(render({ tables: [PARTS] }).root, 'table', 't1');
  const frame = one(g, (n) => n.name === 'rect' && hasClass(n, 'frame'), 'frame');
  assert.deepEqual(['x', 'y', 'width', 'height'].map((k) => num(frame, k)), [10, 1, 4.5, 0.88]);
  assert.deepEqual([frame.attrs.fill, frame.attrs['stroke-width']], ['#fff', '0.008']);
  const t = els(g, 'text');
  assert.deepEqual(t.map((x) => x.text), [
    'PARTS LIST', 'ITEM', 'QTY', 'PART NAME', 'LENGTH', '1', '2', 'ANSI_AISC C6X13', 'L=250"', '2', '4', '3/16" PLATE',
  ]);
  assert.ok(t.every((x) => num(x, 'font-size') === 0.1));
  // title: bold, centred over the whole width, in the first row
  assert.deepEqual([t[0].attrs['font-weight'], t[0].attrs['text-anchor'], num(t[0], 'x')], ['bold', 'middle', 12.25]);
  assert.ok(num(t[0], 'y') > 1 && num(t[0], 'y') < 1.22);
  // header: bold, one row lower
  assert.ok(t.slice(1, 5).every((x) => x.attrs['font-weight'] === 'bold'));
  assert.ok(t.slice(5).every((x) => x.attrs['font-weight'] === undefined));
  near(num(t[1], 'y'), 1.22 + 0.11 + 0.036, 1e-9);
  // alignment and padding: centre of the column / left + 0.05 / right - 0.05
  assert.deepEqual([num(t[5], 'x'), t[5].attrs['text-anchor']], [10.25, 'middle']);
  assert.deepEqual([num(t[6], 'x'), t[6].attrs['text-anchor']], [10.75, 'middle']);
  assert.deepEqual([num(t[7], 'x'), t[7].attrs['text-anchor']], [11.05, undefined]);
  assert.deepEqual([num(t[8], 'x'), t[8].attrs['text-anchor']], [14.45, 'end']);
  // rows step by the row height; a missing key leaves the cell empty
  near(num(t[10], 'y') - num(t[5], 'y'), 0.22, 1e-9);
  near(num(t[5], 'y'), 1.44 + 0.11 + 0.036, 1e-9);
  // grid
  const grid = one(g, (n) => n.name === 'path' && hasClass(n, 'grid'), 'grid');
  assert.deepEqual([grid.attrs['stroke-width'], grid.attrs.fill], ['0.008', 'none']);
  for (const piece of ['M10 1.22H14.5', 'M10 1.44H14.5', 'M10 1.66H14.5', 'M10.5 1.22V1.88', 'M11 1.22V1.88', 'M13.5 1.22V1.88']) {
    assert.ok(grid.attrs.d.includes(piece), `grid has ${piece}: ${grid.attrs.d}`);
  }
  assert.equal(grid.attrs.d.split('M').length - 1, 6, 'nothing else: 3 horizontal rules and 3 column rules');
  // rowH changes everything
  const tall = grp(render({ tables: [{ ...PARTS, rowH: 0.3 }] }).root, 'table', 't1');
  assert.equal(num(one(tall, (n) => hasClass(n, 'frame'), 'frame'), 'height'), 1.2);
});

test('table: sheet-metal style (no material column, no title) and sloppy rows', () => {
  const t = {
    id: 't2', x: 1, y: 1, title: '',
    columns: [
      { key: 'item', label: 'ITEM', w: 0.5, align: 'center' },
      { key: 'qty', label: 'QTY', w: 0.5, align: 'center' },
      { key: 'name', label: 'PART NAME', w: 2 },
    ],
    rows: [{ item: 1, qty: 2, name: 'LOCKING TAB' }, { item: 2, qty: 1, name: 'LOCKING TAB (1)' }, null, {}, { constructor: 'x' }],
  };
  const g = grp(render({ tables: [t] }).root, 'table', 't2');
  assert.deepEqual(texts(g).slice(0, 5), ['ITEM', 'QTY', 'PART NAME', '1', '2']);
  assert.equal(texts(g).length, 3 + 3 + 3, 'blank rows and inherited keys draw no text');
  near(num(one(g, (n) => hasClass(n, 'frame'), 'frame'), 'height'), 0.22 * 6, 1e-9);
});

test('table: a long title or header is cut with an ellipsis (0.55 x size per character); a long cell wraps (0.118.0)', () => {
  assert.equal(truncateText('HELLO', 0.1, 0.5), 'HELLO');
  assert.equal(truncateText('ABCDEFGHIJKL', 0.1, 0.55), 'ABCDEFGHI…'); // 10 characters fit
  assert.equal(truncateText('ABCDEFGHIJ', 0.1, 0.55), 'ABCDEFGHIJ');
  assert.equal(truncateText('abc', 0.1, 0.06), '…');
  assert.equal(truncateText('abc', 0.1, 0.05), '');
  assert.equal(truncateText('abc', 0.1, NaN), '');
  assert.equal(truncateText(12345, 0.1, 1), '12345');
  const long = 'X'.repeat(100);
  const g = grp(render({ tables: [{ ...PARTS, rows: [{ item: 1, qty: 2, desc: long, len: long }] }] }).root, 'table', 't1');
  const cells = texts(g);
  // (0.118.0) a word wider than its column breaks inside it, at the font's own widths (an X is .667 of the size): 100 X in
  // a 2.5 column = 35 + 35 + 30, in a 1.0 column 13 a line
  assert.deepEqual(cells.filter((s) => /^X+$/.test(s) && s.length > 20).map((s) => s.length), [35, 35, 30]);
  assert.ok(cells.every((s) => !s.includes('…')));
  assert.equal(cells.filter((s) => /^X+$/.test(s) && s.length === 13).length, 7, 'column 1.0 wide: 13 a line, 7 lines and 9 left');
});

// ───────────────────────────── escaping, selection, print, robustness ─────────────────────────────

test('XML escaping: < & > " \' in notes, labels, cells, title block fields, ids and the logo URL', () => {
  const nasty = '<&>"\'';
  const escaped = '&lt;&amp;&gt;&quot;&apos;';
  assert.equal(esc(nasty), escaped);
  assert.equal(esc(null), '');
  assert.equal(esc('a\u0001b\u0000c\uFFFEd\uD800e'), 'abcde', 'characters XML cannot carry are dropped');
  assert.equal(esc('😀'), '😀', 'a valid surrogate pair is kept');
  const sheet = sampleSheet();
  sheet.heading = `H ${nasty}`;
  const logo = 'data:image/svg+xml;utf8,<svg a="1" b=\'2\'>&amp;</svg>';
  Object.assign(sheet.title, { project: nasty, company: nasty, drawn: nasty, logo });
  Object.assign(sheet.views[0], { id: 'v"1', label: nasty, sublabel: nasty });
  sheet.notes = [{ id: 'n"1', x: 8, y: 6, text: `a ${nasty} b\n<second>`, leader: [7, 5] }];
  sheet.dims = [{ id: 'd<1', kind: 'linear', orient: 'h', a: [0, 0], b: [4, 0], at: [2, 1], text: `${nasty} TYP` }];
  sheet.balloons = [{ id: 'b&1', x: 3, y: 3, text: nasty, leader: [2, 2] }];
  sheet.tables = [{ id: 't1', x: 10, y: 1, title: nasty, columns: [{ key: 'k', label: nasty, w: 3 }], rows: [{ k: nasty }] }];
  const svg = renderSheetSVG(sheet);
  const root = parse(svg); // throws unless the output is well-formed XML
  assert.ok(svg.includes(escaped));
  assert.ok(!svg.includes('<&>'), 'no raw markup characters from user text');
  assert.deepEqual(texts(grp(root, 'note', 'n"1')), [`a ${nasty} b`, '<second>']);
  assert.ok(texts(grp(root, 'heading')).includes(`H ${nasty}`));
  assert.deepEqual(texts(grp(root, 'view', 'v"1')).slice(-2), [nasty, nasty]);
  assert.deepEqual(texts(grp(root, 'dim', 'd<1')), [`${nasty} TYP`]);
  assert.deepEqual(texts(grp(root, 'balloon', 'b&1')), [nasty]);
  assert.deepEqual(texts(grp(root, 'table', 't1')), [nasty, nasty, nasty]);
  const tb = grp(root, 'titleblock');
  assert.ok(texts(tb).includes(nasty));
  assert.equal(one(tb, (n) => n.name === 'image', 'logo').attrs.href, logo);
  // a hostile colour cannot break out of the attribute
  const evil = grp(render({ notes: [{ id: 'n', x: 1, y: 1, text: 'x', color: '"/><script>alert(1)</script>' }] }).root, 'note', 'n');
  assert.equal(els(evil, 'text')[0].attrs.fill, '#000');
});

test('selection: sel / hov classes and colours; fills that were none stay none; others untouched', () => {
  const extra = {
    views: sampleSheet().views,
    dims: [
      { id: 'd1', kind: 'linear', orient: 'h', a: [0, 0], b: [4, 0], at: [2, 1], text: '3 1/2' },
      { id: 'd2', kind: 'angular', c: [9, 9], a: [11, 9], b: [9, 11], at: [10.2, 10.2], text: '90°' },
    ],
    notes: [
      { id: 'n1', x: 8, y: 6, text: 'red', color: '#d00000', leader: [7, 5] },
      { id: 'n2', x: 8, y: 7, text: 'red too', color: '#d00000' },
    ],
    balloons: [{ id: 'b1', x: 5, y: 5, text: '1', leader: [4, 4] }],
    tables: [PARTS],
  };
  const { root } = render(extra, { selected: ['d1', 'n1', 'b1', 't1'], hover: 'v1' });
  const BLUE = '#1f7ac0';
  const paints = (g) => {
    const out = [];
    walk(g, (n) => {
      for (const k of ['stroke', 'fill']) {
        const v = n.attrs[k];
        if (v !== undefined && v !== 'none' && v !== 'transparent') out.push(v);
      }
    });
    return out;
  };
  const d1 = grp(root, 'dim', 'd1');
  assert.equal(d1.attrs.class, 'sel');
  assert.equal(d1.attrs.opacity, undefined);
  assert.ok(paints(d1).length > 4 && paints(d1).every((c) => c === BLUE), `d1 paints: ${paints(d1)}`);
  assert.ok(els(d1, 'line', 'dim').every((l) => l.attrs.stroke === BLUE));
  assert.ok(els(d1, 'text').every((t) => t.attrs.fill === BLUE));
  assert.ok(els(d1, 'polygon').every((p) => p.attrs.fill === BLUE && p.attrs.stroke === 'none'));
  assert.equal(grp(root, 'dim', 'd2').attrs.class, undefined);
  assert.ok(paints(grp(root, 'dim', 'd2')).every((c) => c === '#000'));
  const n1 = grp(root, 'note', 'n1');
  assert.ok(els(n1, 'text').every((t) => t.attrs.fill === BLUE), 'selected overrides the red note colour');
  assert.ok(els(grp(root, 'note', 'n2'), 'text').every((t) => t.attrs.fill === '#d00000'));
  const b1 = grp(root, 'balloon', 'b1');
  assert.equal(b1.attrs.class, 'sel');
  assert.equal(one(b1, (n) => hasClass(n, 'bubble'), 'bubble').attrs.fill, '#fff', 'white fills stay white');
  assert.equal(one(b1, (n) => hasClass(n, 'bubble'), 'bubble').attrs.stroke, BLUE);
  assert.equal(grp(root, 'table', 't1').attrs.class, 'sel');
  const v1 = grp(root, 'view', 'v1');
  assert.equal(v1.attrs.class, 'hov');
  assert.equal(v1.attrs.opacity, '0.7');
  const HOVER = '#2f8fd8';
  for (const cls of ['visible', 'hidden', 'bend', 'tangent']) {
    const p = one(v1, (n) => n.name === 'path' && hasClass(n, cls), cls);
    assert.equal(p.attrs.stroke, HOVER, cls);
    assert.equal(p.attrs.fill, 'none', `${cls}: fill none stays none`);
  }
  const hatch = one(v1, (n) => hasClass(n, 'hatch'), 'hatch');
  assert.equal(hatch.attrs.fill, 'url(#jd-hatch-hov)');
  const pat = one(root, (n) => n.name === 'pattern' && n.attrs.id === 'jd-hatch-hov', 'hover hatch pattern');
  assert.equal(one(pat, (n) => n.name === 'line', 'pattern line').attrs.stroke, HOVER);
  assert.ok(texts(v1).length === 2 && els(v1, 'text').every((t) => t.attrs.fill === HOVER));
  // frame and title block are never styled
  assert.ok(paints(grp(root, 'titleblock')).every((c) => c === '#000'));
  // both at once: selected wins the colour, no hover fade
  const both = grp(render({ dims: extra.dims }, { selected: ['d1'], hover: 'd1' }).root, 'dim', 'd1');
  assert.equal(both.attrs.class, 'sel hov');
  assert.equal(both.attrs.opacity, undefined);
  assert.ok(els(both, 'line', 'dim').every((l) => l.attrs.stroke === BLUE));
  // hover alone on a dimension; selected can be any iterable; unknown ids are harmless
  assert.equal(grp(render({ dims: extra.dims }, { selected: 'd1' }).root, 'dim', 'd1').attrs.class, 'sel', 'a lone id string works');
  const hovered = grp(render({ dims: extra.dims }, { hover: 'd2', selected: new Set(['nope']) }).root, 'dim', 'd2');
  assert.deepEqual([hovered.attrs.class, hovered.attrs.opacity], ['hov', '0.7']);
  assert.ok(els(hovered, 'path', 'arc').every((p) => p.attrs.stroke === HOVER));
});

test('hit rectangles: every selectable group has an invisible hit area on screen', () => {
  const sheet = sampleSheet();
  sheet.dims = [{ id: 'd1', kind: 'linear', orient: 'h', a: [0, 0], b: [4, 0], at: [2, 1], text: '3 1/2' }];
  sheet.notes = [{ id: 'n1', x: 8, y: 6, text: 'note', leader: [7, 5] }];
  sheet.balloons = [{ id: 'b1', x: 5, y: 5, text: '1', leader: [4, 4] }];
  sheet.tables = [PARTS];
  const root = parse(renderSheetSVG(sheet));
  for (const [kind, id] of [['view', 'v1'], ['dim', 'd1'], ['note', 'n1'], ['balloon', 'b1'], ['table', 't1']]) {
    const hits = els(grp(root, kind, id), 'rect', 'hit');
    assert.ok(hits.length >= 1, `${kind} has a hit rect`);
    for (const h of hits) {
      assert.deepEqual([h.attrs.fill, h.attrs['pointer-events']], ['transparent', 'all']);
      assert.ok(num(h, 'width') > 0 && num(h, 'height') > 0);
    }
  }
  // the dim's rectangles hug its line and its text rather than the whole extension-line box
  const dimHits = els(grp(root, 'dim', 'd1'), 'rect', 'hit');
  assert.equal(dimHits.length, 2);
  assert.ok(num(dimHits[0], 'height') < 0.3, 'a strip around the dimension line');
});

test('forPrint: no sel / hov styling and no hit rectangles', () => {
  const sheet = sampleSheet();
  sheet.dims = [{ id: 'd1', kind: 'linear', orient: 'h', a: [0, 0], b: [4, 0], at: [2, 1], text: '3 1/2' }];
  sheet.notes = [{ id: 'n1', x: 8, y: 6, text: 'note', leader: [7, 5], color: '#d00000' }];
  sheet.balloons = [{ id: 'b1', x: 5, y: 5, text: '1', leader: [4, 4] }];
  sheet.tables = [PARTS];
  const opts = { selected: ['d1', 'n1', 'b1', 't1', 'v1'], hover: 'v1' };
  const screen = renderSheetSVG(sheet, opts);
  const print = renderSheetSVG(sheet, { ...opts, forPrint: true });
  assert.ok(screen.includes('class="hit"') && screen.includes('class="sel"'));
  const root = parse(print);
  assert.ok(!print.includes('class="hit"'));
  assert.equal(all(root, (n) => hasClass(n, 'hit') || hasClass(n, 'sel') || hasClass(n, 'hov')).length, 0);
  assert.ok(!print.includes('#1f7ac0') && !print.includes('#2f8fd8') && !print.includes('opacity') && !print.includes('jd-hatch-'));
  assert.equal(renderSheetSVG(sheet, { forPrint: true }), print, 'selection options are ignored when printing');
  assert.ok(els(grp(root, 'note', 'n1'), 'text').every((t) => t.attrs.fill === '#d00000'), 'content colours stay');
  assert.equal(all(root, (n) => n.attrs['data-kind'] === 'view').length, 1, 'the content is all there');
});

test('numbers: 4 decimals, no exponent notation, no -0, non-finite becomes 0', () => {
  const rows = [
    [1 / 3, '0.3333'], [2 / 3, '0.6667'], [12, '12'], [0.5, '0.5'], [-0.25, '-0.25'], [1e-7, '0'], [-1e-7, '0'], [-0, '0'],
    [0.00004, '0'], [0.00005, '0.0001'], [123456789.123456, '123456789.1235'], [NaN, '0'], [Infinity, '0'], ['abc', '0'], [undefined, '0'],
    [1e21, '0'], [0.1 + 0.2, '0.3'], [16.625, '16.625'], [9.025, '9.025'],
  ];
  for (const [v, want] of rows) assert.equal(fmt(v), want, String(v));
  const sheet = sampleSheet();
  sheet.views[0].curves.visible = [[1 / 3, 2 / 3, Math.PI, Math.E, 1e-9, 1e-5, 123.456789, -1e-9]];
  sheet.dims = [
    { id: 'a', kind: 'linear', orient: 'aligned', a: [1 / 3, 1 / 7], b: [Math.PI, Math.E], at: [2, 1 / 9], text: '24in' },
    { id: 'b', kind: 'angular', c: [1 / 3, 1 / 3], a: [3, 1 / 7], b: [1 / 9, 3], at: [2.1234567, 2.7654321], text: '45°' },
    { id: 'c', kind: 'diameter', c: [Math.PI, Math.E], r: 1 / 3, at: [5.55555555, 1.11111111], text: 'Ø2' },
  ];
  const svg = renderSheetSVG(sheet);
  parse(svg);
  assert.ok(!/[0-9]\.[0-9]{5,}/.test(svg), `more than 4 decimals somewhere: ${svg.match(/[0-9]*\.[0-9]{5,}/)}`);
  assert.ok(!/[0-9]e[+-]?[0-9]/.test(svg), 'exponent notation');
  assert.ok(!svg.includes('-0 ') && !svg.includes('="-0"') && !svg.includes('-0,') && !svg.includes('-0"'), 'negative zero');
  assert.ok(!BAD_OUTPUT.test(svg));
});

test('garbage input never leaks NaN / undefined, never throws, and the output stays well-formed', () => {
  const sheet = {
    w: 17, h: 11, heading: undefined, title: null,
    views: [
      {
        id: 'v', curves: { visible: [[NaN, 1, 2, Infinity, 3, 3, 4, 4]], hatch: 'oops' }, clip: { cx: NaN, cy: 0, r: 1 },
        labelAt: [NaN, 1], label: 'L',
      },
      null, 5, 'str', { id: 'empty' }, { id: 'clip0', clip: { cx: 1, cy: 1, r: -2 }, curves: null },
    ],
    dims: [
      { id: 'd1', kind: 'linear', orient: 'weird', a: [0, 0], b: [4, 0], at: [2, 1] },
      { id: 'd2', kind: 'diameter', c: [0, 0], r: Infinity, at: [1, 1], text: 'x' },
      { id: 'd3', kind: 'linear', orient: 'h', a: [0, 0], b: [4, 0], at: [2, 1], text: { whole: undefined, num: null, den: NaN } },
      { id: 'd4', kind: 'radius', c: [1, 1], r: 0, at: [1, 1], text: 'R0' },
    ],
    notes: [
      { id: 'n', x: NaN, y: 1, text: 'x' },
      { id: 'n2', x: 1, y: 1, leader: [NaN, 1], color: 'url(javascript:alert(1))' },
      { id: 'n3', x: 1, y: 1, text: 42, leader: [1, 1] },
    ],
    balloons: [{ id: 'b', x: 1, y: 1, r: -2, text: 7, leader: [Infinity, 0] }, { id: 'b2', x: 1, y: 1 }],
    tables: [{ id: 't', x: 1, y: 1, columns: [{ key: 'a', w: NaN }, null], rows: [null, { a: undefined }] }, { id: 't2', x: NaN, y: 0 }],
  };
  const svg = renderSheetSVG(sheet);
  parse(svg);
  assert.ok(!BAD_OUTPUT.test(svg), svg.match(/.{30}(NaN|undefined|Infinity|null).{30}/)?.[0]);
  const root = parse(svg);
  assert.equal(grp(root, 'note', 'n2').children.filter((c) => c.name === 'text').length, 0, 'a note without text draws no text');
  const skipped = all(root, (n) => n.attrs['data-kind'] === 'note' && n.attrs['data-id'] === 'n');
  assert.equal(skipped.length, 0, 'a non-finite position is skipped');
  assert.deepEqual(texts(grp(root, 'note', 'n3')), ['42']);
  assert.deepEqual(texts(grp(root, 'view', 'v')), ['L']);
});

test('other sheet sizes: the frame and title block follow the paper, bottom-right', () => {
  const root = parse(renderSheetSVG({ w: 11, h: 8.5, heading: 'LETTER', title: { project: 'P' } }));
  const border = one(root, (n) => n.attrs['data-kind'] === 'border', 'border');
  assert.deepEqual(['x', 'y', 'width', 'height'].map((k) => num(border, k)), [0.375, 0.375, 10.25, 7.75]);
  const outline = one(grp(root, 'titleblock'), (n) => hasClass(n, 'outline'), 'outline');
  assert.deepEqual(['x', 'y', 'width', 'height'].map((k) => num(outline, k)), [3.125, 6.525, 7.5, 1.6]);
  const ticks = all(root, (n) => n.attrs['data-kind'] === 'centertick');
  assert.equal(ticks.length, 4);
  assert.ok(pts(ticks.find((t) => t.attrs['data-edge'] === 'top')).some(([x, y]) => x === 5.5 && Math.abs(y - 0.525) < 1e-9));
  assert.equal(grp(root, 'heading').children[0].attrs.x, '5.5', 'the heading is centred on the paper');
});

// ───────────────────────────── marks: section / detail / centermark / centerline ─────────────────────────────

const SECTION = { id: 's1', kind: 'section', a: [2, 3], b: [6, 3], dir: [0, 1], label: 'A' };
/** Arrowhead polygon -> {tip, back (middle of the base), halfWidth, length}. */
const arrowInfo = (n) => {
  const [tip, b1, b2] = pts(n);
  const back = [(b1[0] + b2[0]) / 2, (b1[1] + b2[1]) / 2];
  return { tip, back, halfWidth: Math.hypot(b1[0] - b2[0], b1[1] - b2[1]) / 2, length: Math.hypot(back[0] - tip[0], back[1] - tip[1]) };
};

test('section mark: thin chain line, 0.3 heavy ends, 0.4 shafts ending in 0.16 x 0.05 arrowheads, one group per mark', () => {
  const { root, svg } = render({ marks: [SECTION] });
  const g = grp(root, 'mark', 's1');
  assert.ok(!BAD_OUTPUT.test(svg));
  // the chain line runs the whole a -> b length, thin and dashed
  const chain = one(g, (n) => n.name === 'line' && hasClass(n, 'chain'), 'chain line');
  assert.deepEqual(seg(chain), [2, 3, 6, 3]);
  assert.deepEqual(attrsOf(chain, 'stroke-width', 'stroke-dasharray', 'stroke'), ['0.012', '0.6 0.08 0.1 0.08', '#000']);
  // heavy solid ends, 0.3 long, one at each end and running inwards along the line
  const heavy = els(g, 'line', 'heavy');
  assert.equal(heavy.length, 2);
  assert.ok(heavy.every((l) => l.attrs['stroke-width'] === '0.028' && l.attrs['stroke-dasharray'] === undefined));
  assert.deepEqual(heavy.map(seg), [[2, 3, 2.3, 3], [6, 3, 5.7, 3]]);
  // a 0.014 shaft from each end E to E + dir * 0.4 (dir = [0, 1] = down the sheet)
  const shafts = els(g, 'line', 'shaft');
  assert.deepEqual(shafts.map(seg), [[2, 3, 2, 3.4], [6, 3, 6, 3.4]]);
  assert.ok(shafts.every((l) => l.attrs['stroke-width'] === '0.014' && l.attrs['stroke-dasharray'] === undefined));
  // arrowheads: tip at E + dir * 0.4, pointing along dir, 0.16 long, 0.05 half-width, filled
  const arrows = els(g, 'polygon', 'arrow');
  assert.equal(arrows.length, 2);
  [[2, 3.4], [6, 3.4]].forEach((tipAt, i) => {
    const a = arrowInfo(arrows[i]);
    nearPt(a.tip, tipAt, 1e-9, `arrow ${i} tip`);
    near(a.length, 0.16, 1e-9, `arrow ${i} length`);
    near(a.halfWidth, 0.05, 1e-9, `arrow ${i} half-width`);
    nearPt(a.back, [tipAt[0], tipAt[1] - 0.16], 1e-9, `arrow ${i} points straight along dir, base back towards the line`);
    assert.deepEqual([arrows[i].attrs.fill, arrows[i].attrs.stroke], ['#000', 'none']);
  });
  assert.equal(els(g, 'line').length, 5, 'chain + 2 heavy ends + 2 shafts, nothing else');
  assert.equal(els(g, 'circle').length, 0);
});

test('section mark: the letter is centred 0.62 from each end along dir (just past the arrowhead), bold 0.22, never rotated', () => {
  const g = grp(render({ marks: [SECTION] }).root, 'mark', 's1');
  const letters = els(g, 'text');
  assert.deepEqual(letters.map((t) => t.text), ['A', 'A']);
  assert.ok(letters.every((t) => t.attrs['font-weight'] === 'bold' && t.attrs['text-anchor'] === 'middle' && num(t, 'font-size') === 0.22));
  assert.ok(all(g, (n) => n.attrs.transform !== undefined).length === 0, 'no rotation / transform anywhere in the mark');
  [[2, 3], [6, 3]].forEach((end, i) => {
    // visual centre = end + dir * 0.62; the baseline is 0.08 below the centre so the glyph looks centred
    near(num(letters[i], 'x'), end[0], 1e-9, `letter ${i} x`);
    near(num(letters[i], 'y'), end[1] + 0.62 + 0.08, 1e-9, `letter ${i} baseline`);
    // the glyph (cap height ~0.72 x size above the baseline) starts below the arrow tip, so it never touches it
    assert.ok(num(letters[i], 'y') - 0.72 * 0.22 > end[1] + 0.4 + 0.05, `letter ${i} clears the tip of the arrow`);
  });
  // an empty label draws no letters; a numeric label is stringified
  assert.equal(els(grp(render({ marks: [{ ...SECTION, label: '' }] }).root, 'mark', 's1'), 'text').length, 0);
  assert.deepEqual(texts(grp(render({ marks: [{ ...SECTION, label: 7 }] }).root, 'mark', 's1')), ['7', '7']);
  // dir pointing up the sheet: tips and letters go up, the letters still read upright (no rotation)
  const up = layoutMark({ ...SECTION, dir: [0, -1] });
  nearPt(up.arrows[0].tip, [2, 2.6], 1e-9);
  nearPt([up.texts[0].x, up.texts[0].y], [2, 3 - 0.62 + 0.08], 1e-9);
});

test('section mark: any direction works - tips at E + dir * 0.4, arrows along dir, labels at E + dir * 0.62', () => {
  const dir = [0.8, -0.6]; // unit, perpendicular to a -> b = (3, 4)
  const a = [2, 2];
  const b = [5, 6];
  const L = layoutMark({ id: 's', kind: 'section', a, b, dir, label: 'C' });
  assert.equal(L.kind, 'section');
  assert.deepEqual(L.segments.map((s) => s.role), ['chain', 'heavy', 'heavy', 'shaft', 'shaft']);
  assert.deepEqual(L.segments.map((s) => s.w), [0.012, 0.028, 0.028, 0.014, 0.014]);
  assert.deepEqual(L.segments.map((s) => s.dash), ['0.6 0.08 0.1 0.08', null, null, null, null]);
  assert.equal(L.arrows.length, 2);
  assert.equal(L.texts.length, 2);
  [a, b].forEach((p, i) => {
    const tip = [p[0] + dir[0] * 0.4, p[1] + dir[1] * 0.4];
    nearPt(L.arrows[i].tip, tip, 1e-9, `arrow ${i} tip`);
    nearPt(L.arrows[i].dir, dir, 1e-9, `arrow ${i} dir`);
    nearPt(L.segments[3 + i].p.slice(0, 2), p, 1e-9, `shaft ${i} starts on the line end`);
    nearPt(L.segments[3 + i].p.slice(2), tip, 1e-9, `shaft ${i} ends on the arrow tip`);
    const ar = L.arrows[i].pts;
    nearPt(ar.slice(0, 2), tip, 1e-9);
    const back = [(ar[2] + ar[4]) / 2, (ar[3] + ar[5]) / 2];
    near((back[0] - tip[0]) * dir[0] + (back[1] - tip[1]) * dir[1], -0.16, 1e-9, `arrow ${i} is 0.16 long, base towards the line`);
    near(Math.hypot(ar[2] - ar[4], ar[3] - ar[5]) / 2, 0.05, 1e-9, `arrow ${i} half-width`);
    near((ar[2] - back[0]) * dir[0] + (ar[3] - back[1]) * dir[1], 0, 1e-9, `arrow ${i} base is square to dir`);
    nearPt([L.texts[i].x, L.texts[i].y - 0.08], [p[0] + dir[0] * 0.62, p[1] + dir[1] * 0.62], 1e-9, `letter ${i} centre`);
    assert.deepEqual([L.texts[i].text, L.texts[i].size, L.texts[i].anchor, L.texts[i].bold], ['C', 0.22, 'middle', true]);
  });
  // heavy ends run inwards along the line, 0.3 long: a (2,2) -> b (5,6) has direction (0.6, 0.8)
  nearPt(L.segments[1].p.slice(2), [2 + 0.3 * 0.6, 2 + 0.3 * 0.8], 1e-9);
  nearPt(L.segments[2].p.slice(2), [5 - 0.3 * 0.6, 6 - 0.3 * 0.8], 1e-9);
  // a line shorter than 0.6 clamps the heavy ends to half its length instead of overshooting
  const short = layoutMark({ kind: 'section', a: [0, 0], b: [0.4, 0], dir: [0, 1], label: 'S' });
  assert.deepEqual([short.segments[1].p, short.segments[2].p], [[0, 0, 0.2, 0], [0.4, 0, 0.2, 0]]);
});

test('section mark: dir is normalised and reduced to its part perpendicular to a -> b', () => {
  const base = { kind: 'section', a: [0, 0], b: [4, 0], label: 'D' };
  // not unit: [0, 5] -> down the sheet, tips 0.4 away
  nearPt(layoutMark({ ...base, dir: [0, 5] }).arrows[0].tip, [0, 0.4], 1e-9);
  // not perpendicular: [3, 4] along a horizontal line keeps only its [0, 4] part
  const skew = layoutMark({ ...base, dir: [3, 4] });
  nearPt(skew.arrows[0].tip, [0, 0.4], 1e-9);
  nearPt(skew.arrows[1].tip, [4, 0.4], 1e-9);
  nearPt(skew.arrows[0].dir, [0, 1], 1e-9);
  // the viewing direction can point either way, and a slanted line works the same
  nearPt(layoutMark({ ...base, dir: [1, -0.5] }).arrows[0].tip, [0, -0.4], 1e-9);
  const slanted = layoutMark({ kind: 'section', a: [0, 0], b: [3, 4], dir: [1, 0], label: 'E' }); // [1, 0] - ([1,0].e) e
  const e = [0.6, 0.8];
  const perp = [1 - 0.6 * e[0], 0 - 0.6 * e[1]]; // (0.64, -0.48)
  const pl = Math.hypot(perp[0], perp[1]);
  nearPt(slanted.arrows[0].dir, [perp[0] / pl, perp[1] / pl], 1e-9);
  nearPt(slanted.arrows[0].tip, [0.4 * perp[0] / pl, 0.4 * perp[1] / pl], 1e-9);
  // a dir along the line has no perpendicular part: nothing to draw
  assert.equal(layoutMark({ ...base, dir: [1, 0] }), null);
  assert.equal(layoutMark({ ...base, dir: [-2, 0] }), null);
  assert.equal(layoutMark({ ...base, dir: [1, 1e-9] }), null);
});

test('section mark: degenerate input (a == b, zero dir, dir along the line, non-finite, unknown kind) draws nothing', () => {
  const bad = [
    { ...SECTION, b: [2, 3] },
    { ...SECTION, dir: [0, 0] },
    { ...SECTION, dir: [4, 0] },
    { ...SECTION, dir: undefined },
    { ...SECTION, dir: [NaN, 1] },
    { ...SECTION, dir: 'down' },
    { ...SECTION, a: [2, NaN] },
    { ...SECTION, b: [Infinity, 3] },
    { ...SECTION, a: 'x' },
    { ...SECTION, a: [-1e308, 0], b: [1e308, 0] },
    { ...SECTION, kind: 'sectionn' },
  ];
  for (const m of bad) {
    assert.equal(layoutMark(m), null, JSON.stringify(m));
    const { svg } = render({ marks: [m] });
    assert.ok(!svg.includes('data-kind="mark"'), `${JSON.stringify(m)} draws no group`);
    assert.ok(!BAD_OUTPUT.test(svg));
  }
  assert.equal(layoutMark(null), null);
  assert.equal(layoutMark(undefined), null);
  assert.equal(layoutMark(5), null);
  assert.equal(layoutMark('section'), null);
  assert.equal(layoutMark({}), null);
});

test('marks: finite input so large that the laid-out geometry or its bounding box overflows draws nothing', () => {
  const big = Number.MAX_VALUE;
  const bad = [
    { id: 'd', kind: 'detail', cx: big, cy: 4, r: 1e300, label: 'B' }, // cx + r overflows (only the bounding box notices)
    { id: 'd', kind: 'detail', cx: 4, cy: big, r: 1e300 },
    { id: 'd', kind: 'detail', cx: -big, cy: 4, r: 1e300 },
    { id: 'c', kind: 'centermark', cx: big, cy: 4, size: 1e308 }, // a cross arm overflows
    { id: 'c', kind: 'centermark', cx: 4, cy: -big, size: big },
    { id: 's', kind: 'section', a: [-big, 0], b: [big, 0], dir: [0, 1] },
  ];
  for (const m of bad) {
    assert.equal(layoutMark(m), null, JSON.stringify(m));
    const { svg } = render({ marks: [m] });
    assert.ok(!svg.includes('data-kind="mark"'), `${JSON.stringify(m)} draws no group`);
    assert.ok(!BAD_OUTPUT.test(svg));
  }
  // every number that does come out of layoutMark is finite
  for (const m of [{ kind: 'centerline', a: [-big, 0], b: [big, 0] }, { kind: 'detail', cx: 4, cy: 4, r: big, label: 'B' }]) {
    const L = layoutMark(m);
    assert.ok(L && L.bbox.every(Number.isFinite), JSON.stringify(m));
  }
});

test('detail mark: dashed circle (0.012, no fill) with its bold 0.22 letter outside the circle, upper right unless `at` is given', () => {
  const m = { id: 'd1', kind: 'detail', cx: 5, cy: 4, r: 1.5, label: 'B' };
  const g = grp(render({ marks: [m] }).root, 'mark', 'd1');
  const c = one(g, (n) => n.name === 'circle', 'detail circle');
  assert.deepEqual(numsOf(c, 'cx', 'cy', 'r'), [5, 4, 1.5]);
  assert.deepEqual(attrsOf(c, 'fill', 'stroke', 'stroke-width', 'stroke-dasharray'), ['none', '#000', '0.012', '0.25 0.06 0.06 0.06']);
  assert.equal(els(g, 'line').length + els(g, 'polygon').length, 0, 'nothing but the circle and the letter');
  const t = one(g, (n) => n.name === 'text', 'letter');
  assert.deepEqual([t.text, t.attrs['font-weight'], t.attrs['text-anchor'], num(t, 'font-size')], ['B', 'bold', 'middle', 0.22]);
  assert.equal(t.attrs.transform, undefined, 'never rotated');
  // default spot: centre of the letter at (cx + 0.7071 r + 0.18, cy - 0.7071 r - 0.08), baseline 0.08 lower
  const centre = [5 + 0.7071 * 1.5 + 0.18, 4 - 0.7071 * 1.5 - 0.08];
  nearPt([num(t, 'x'), num(t, 'y')], [centre[0], centre[1] + 0.08], 1e-4, 'default letter');
  assert.ok(Math.hypot(centre[0] - 5, centre[1] - 4) > 1.5 + 0.1, 'the letter centre is outside the circle');
  assert.ok(centre[0] > 5 && centre[1] < 4, 'upper right of the circle');
  // the same holds for small and large circles (the corner of the glyph box nearest the circle is still outside)
  for (const r of [0.2, 0.5, 3]) {
    const L = layoutMark({ kind: 'detail', cx: 0, cy: 0, r, label: 'X' });
    const t0 = L.texts[0];
    const corner = [t0.x - 0.08, t0.y]; // lower-left corner of the 0.22 glyph box: on the baseline, half a glyph left of the centre
    assert.ok(Math.hypot(corner[0], corner[1]) > r, `r=${r}: the glyph clears the circle`);
    nearPt([t0.x, t0.y - 0.08], [0.7071 * r + 0.18, -0.7071 * r - 0.08], 1e-9, `r=${r}: default centre`);
  }
  // `at` puts the letter's visual centre there
  const placed = grp(render({ marks: [{ ...m, at: [9, 1] }] }).root, 'mark', 'd1');
  const pt = one(placed, (n) => n.name === 'text', 'letter');
  nearPt([num(pt, 'x'), num(pt, 'y')], [9, 1.08], 1e-9, 'letter at `at`');
  // no label -> circle only; a bad `at` falls back to the default spot
  assert.equal(els(grp(render({ marks: [{ ...m, label: '' }] }).root, 'mark', 'd1'), 'text').length, 0);
  const fb = layoutMark({ ...m, at: [NaN, 1] });
  nearPt([fb.texts[0].x, fb.texts[0].y], [centre[0], centre[1] + 0.08], 1e-9, 'bad `at` falls back');
  // degenerate: no radius / negative / non-finite
  for (const bad of [{ ...m, r: 0 }, { ...m, r: -1 }, { ...m, r: NaN }, { ...m, cx: Infinity }, { ...m, cy: undefined }]) {
    assert.equal(layoutMark(bad), null, JSON.stringify(bad));
    assert.ok(!render({ marks: [bad] }).svg.includes('data-kind="mark"'));
  }
  const L = layoutMark(m);
  assert.deepEqual(L.circles, [{ cx: 5, cy: 4, r: 1.5, role: 'detail', w: 0.012, dash: '0.25 0.06 0.06 0.06' }]);
  assert.deepEqual(L.bbox.slice(0, 2), [3.5, 2.5], 'the bbox covers the circle');
  assert.ok(L.bbox[2] >= 6.5 && L.bbox[1] <= 2.5, 'and the letter');
});

test('centermark: a + of two lines of length `size` (default 0.25) centred on the point, 0.007 stroke', () => {
  const g = grp(render({ marks: [{ id: 'c1', kind: 'centermark', cx: 3, cy: 4 }] }).root, 'mark', 'c1');
  const ls = els(g, 'line');
  assert.equal(ls.length, 2);
  assert.deepEqual(ls.map(seg), [[2.875, 4, 3.125, 4], [3, 3.875, 3, 4.125]]);
  assert.ok(ls.every((l) => l.attrs['stroke-width'] === '0.007' && l.attrs['stroke-dasharray'] === undefined && l.attrs.stroke === '#000'));
  assert.equal(els(g, 'text').length + els(g, 'circle').length + els(g, 'polygon').length, 0);
  const big = layoutMark({ kind: 'centermark', cx: 3, cy: 4, size: 1 });
  assert.deepEqual(big.segments.map((s) => s.p), [[2.5, 4, 3.5, 4], [3, 3.5, 3, 4.5]]);
  assert.deepEqual(big.segments.map((s) => [s.role, s.w, s.dash]), [['cross', 0.007, null], ['cross', 0.007, null]]);
  assert.deepEqual(big.bbox, [2.5, 3.5, 3.5, 4.5]);
  for (const bad of [{ size: 0 }, { size: -1 }, { size: NaN }, { size: 'big' }, { size: null }, { cx: NaN }, { cy: Infinity }]) {
    assert.equal(layoutMark({ kind: 'centermark', cx: 3, cy: 4, ...bad }), null, JSON.stringify(bad));
  }
});

test('centerline: a thin chain line a -> b (0.007, dash 0.5 0.06 0.1 0.06)', () => {
  const g = grp(render({ marks: [{ id: 'l1', kind: 'centerline', a: [1, 2], b: [5, 2.5] }] }).root, 'mark', 'l1');
  const l = one(g, (n) => n.name === 'line', 'line');
  assert.deepEqual(seg(l), [1, 2, 5, 2.5]);
  assert.deepEqual(attrsOf(l, 'stroke', 'stroke-width', 'stroke-dasharray'), ['#000', '0.007', '0.5 0.06 0.1 0.06']);
  const others = all(g, (n) => n.name !== 'g' && n.name !== 'line' && !hasClass(n, 'hit'));
  assert.equal(others.length, 0, 'nothing but the line (and its hit area)');
  assert.equal(layoutMark({ kind: 'centerline', a: [1, 1], b: [1, 1] }), null, 'a == b');
  assert.equal(layoutMark({ kind: 'centerline', a: [1, 1], b: [NaN, 1] }), null);
  assert.equal(layoutMark({ kind: 'centerline', a: [1, 1] }), null);
});

test('marks: screen hit rectangle (forPrint has none), sel / hov styling, and the draw order', () => {
  const marks = [
    SECTION,
    { id: 'd1', kind: 'detail', cx: 9, cy: 4, r: 1, label: 'B' },
    { id: 'c1', kind: 'centermark', cx: 12, cy: 4 },
    { id: 'l1', kind: 'centerline', a: [1, 8], b: [7, 8] },
  ];
  const extra = {
    views: sampleSheet().views, marks, tables: [PARTS], balloons: [{ id: 'b1', x: 5, y: 5, text: '1', leader: [4, 4] }],
    dims: [{ id: 'dm', kind: 'linear', orient: 'h', a: [0, 0], b: [4, 0], at: [2, 1], text: '3 1/2' }],
    notes: [{ id: 'n1', x: 8, y: 6, text: 'n' }],
  };
  const screen = render(extra, { selected: ['s1'], hover: 'd1' });
  for (const m of marks) {
    const g = grp(screen.root, 'mark', m.id);
    const hits = els(g, 'rect', 'hit');
    assert.equal(hits.length, 1, `${m.id} has one hit rect`);
    assert.deepEqual([hits[0].attrs.fill, hits[0].attrs['pointer-events']], ['transparent', 'all']);
    assert.ok(num(hits[0], 'width') > 0 && num(hits[0], 'height') > 0);
    assert.equal(g.children[0], hits[0], 'the hit rect comes first, like the other groups');
  }
  // the hit rect covers the geometry: the section's whole line, both arrows and both letters
  const h = els(grp(screen.root, 'mark', 's1'), 'rect', 'hit')[0];
  assert.ok(num(h, 'x') <= 2 && num(h, 'x') + num(h, 'width') >= 6 && num(h, 'y') <= 3 && num(h, 'y') + num(h, 'height') >= 3.7);
  // selection: class sel, everything painted #1f7ac0 (arrow fills included); hover: class hov, 0.7 opacity, #2f8fd8
  const sel = grp(screen.root, 'mark', 's1');
  assert.equal(sel.attrs.class, 'sel');
  assert.equal(sel.attrs.opacity, undefined);
  assert.ok(els(sel, 'line').every((l) => l.attrs.stroke === '#1f7ac0'));
  assert.ok(els(sel, 'polygon').every((p) => p.attrs.fill === '#1f7ac0' && p.attrs.stroke === 'none'));
  assert.ok(els(sel, 'text').every((t) => t.attrs.fill === '#1f7ac0'));
  const hov = grp(screen.root, 'mark', 'd1');
  assert.deepEqual([hov.attrs.class, hov.attrs.opacity], ['hov', '0.7']);
  assert.equal(one(hov, (n) => n.name === 'circle', 'circle').attrs.stroke, '#2f8fd8');
  assert.equal(one(hov, (n) => n.name === 'circle', 'circle').attrs.fill, 'none', 'fill none stays none');
  // an unselected mark is plain black with no class
  const plain = grp(screen.root, 'mark', 'c1');
  assert.equal(plain.attrs.class, undefined);
  assert.ok(els(plain, 'line').every((l) => l.attrs.stroke === '#000'));
  // forPrint: no hit rects, no selection / hover styling at all
  const print = render(extra, { selected: ['s1', 'c1'], hover: 'd1', forPrint: true });
  assert.ok(!print.svg.includes('class="hit"') && !print.svg.includes('#1f7ac0') && !print.svg.includes('#2f8fd8'));
  assert.equal(all(print.root, (n) => hasClass(n, 'hit') || hasClass(n, 'sel') || hasClass(n, 'hov')).length, 0);
  for (const m of marks) {
    assert.equal(all(grp(print.root, 'mark', m.id), (n) => n.name === 'rect').length, 0, `${m.id}: no rect when printing`);
  }
  assert.equal(grp(print.root, 'mark', 's1').attrs.class, undefined);
  assert.equal(grp(print.root, 'mark', 'd1').attrs.opacity, undefined);
  // order in the document: views, then marks, then tables, dims, notes, balloons
  const order = [];
  walk(screen.root, (n) => {
    const k = n.attrs['data-kind'];
    if (['view', 'mark', 'table', 'dim', 'note', 'balloon'].includes(k) && !order.includes(k)) order.push(k);
  });
  assert.deepEqual(order, ['view', 'mark', 'table', 'dim', 'note', 'balloon']);
  const ids = all(screen.root, (n) => n.attrs['data-kind'] === 'mark').map((n) => n.attrs['data-id']);
  assert.deepEqual(ids, ['s1', 'd1', 'c1', 'l1'], 'in array order');
});

test('marks: optional, robust against garbage, and the rest of the sheet still renders', () => {
  assert.equal(renderSheetSVG({ ...sampleSheet() }), renderSheetSVG({ ...sampleSheet(), marks: [] }), 'no marks = same output as before');
  assert.equal(renderSheetSVG({ ...sampleSheet() }), renderSheetSVG({ ...sampleSheet(), marks: undefined }));
  const messy = [
    null, 5, 'x', [], { id: 'nokind' }, { id: 'u', kind: 'weird' }, { id: 's', kind: 'section', a: [0, 0], b: [NaN, 1], dir: [0, 1] },
    { id: 'p', kind: 'section', a: [0, 0], b: [4, 0], dir: [1, 0] }, { id: 'd', kind: 'detail', cx: 1, cy: 1, r: Infinity },
    { id: 'ok', kind: 'centermark', cx: 2, cy: 2 },
  ];
  const { svg, root } = render({ marks: messy, notes: [{ id: 'n', x: 1, y: 1, text: 'still here' }] });
  assert.ok(!BAD_OUTPUT.test(svg));
  assert.deepEqual(all(root, (n) => n.attrs['data-kind'] === 'mark').map((n) => n.attrs['data-id']), ['ok']);
  assert.deepEqual(texts(grp(root, 'note', 'n')), ['still here']);
  assert.equal(renderSheetSVG({ ...sampleSheet(), marks: 'oops' }), renderSheetSVG(sampleSheet()), 'marks that is not an array is ignored');
  // ids and labels are escaped like everywhere else
  const nasty = '<&>"\'';
  const esc1 = render({
    marks: [{ id: 'm"<1', kind: 'detail', cx: 3, cy: 3, r: 1, label: nasty }, { ...SECTION, id: 'm&2', label: nasty }],
  });
  assert.deepEqual(texts(grp(esc1.root, 'mark', 'm"<1')), [nasty]);
  assert.deepEqual(texts(grp(esc1.root, 'mark', 'm&2')), [nasty, nasty]);
  assert.ok(!esc1.svg.includes('<&>'));
});

test('marks: a label is text or a finite number; NaN, objects and booleans give no letter (and never print as text)', () => {
  const lettersOf = (label) => texts(grp(render({ marks: [{ ...SECTION, id: 'm', label }] }).root, 'mark', 'm'));
  assert.deepEqual(lettersOf('A'), ['A', 'A']);
  assert.deepEqual(lettersOf(3), ['3', '3']);
  for (const bad of [NaN, Infinity, -Infinity, {}, [], [1], true, false, null, undefined, () => 1, 5n]) {
    assert.deepEqual(lettersOf(bad), [], `label ${typeof bad}: ${typeof bad === 'function' ? 'fn' : String(bad)}`);
  }
  const d = render({ marks: [{ id: 'd', kind: 'detail', cx: 3, cy: 3, r: 1, label: NaN }] });
  assert.equal(els(grp(d.root, 'mark', 'd'), 'circle').length, 1, 'the circle is still drawn');
  assert.deepEqual(texts(grp(d.root, 'mark', 'd')), []);
  assert.ok(!BAD_OUTPUT.test(d.svg));
});

test('layoutMark: result shape, role / width / dash on every drawn thing and a bounding box that holds all the geometry', () => {
  const marks = [
    SECTION, { kind: 'detail', cx: 5, cy: 5, r: 2, label: 'B' }, { kind: 'centermark', cx: 1, cy: 1 },
    { kind: 'centerline', a: [0, 0], b: [3, 1] },
  ];
  for (const m of marks) {
    const L = layoutMark(m);
    assert.deepEqual(Object.keys(L).sort(), ['arrows', 'bbox', 'circles', 'kind', 'segments', 'texts']);
    assert.equal(L.kind, m.kind);
    assert.ok(L.segments.every((s) => s.p.length === 4 && s.p.every(Number.isFinite) && typeof s.role === 'string'));
    assert.ok(L.segments.every((s) => s.w > 0 && (s.dash === null || typeof s.dash === 'string')));
    assert.ok(L.circles.every((c) => c.w > 0 && typeof c.role === 'string' && (c.dash === null || typeof c.dash === 'string')));
    const [x0, y0, x1, y1] = L.bbox;
    const inside = (x, y) => x >= x0 - 1e-9 && x <= x1 + 1e-9 && y >= y0 - 1e-9 && y <= y1 + 1e-9;
    for (const s of L.segments) assert.ok(inside(s.p[0], s.p[1]) && inside(s.p[2], s.p[3]));
    for (const ar of L.arrows) for (let i = 0; i < 6; i += 2) assert.ok(inside(ar.pts[i], ar.pts[i + 1]));
    for (const c of L.circles) assert.ok(inside(c.cx - c.r, c.cy - c.r) && inside(c.cx + c.r, c.cy + c.r));
    for (const t of L.texts) assert.ok(inside(t.x, t.y) && Number.isFinite(t.size) && t.size > 0);
    assert.deepEqual(layoutMark(m), L, 'pure: the same input gives the same data');
  }
  const counts = (m) => {
    const L = layoutMark(m);
    return [L.segments.length, L.arrows.length, L.circles.length, L.texts.length];
  };
  assert.deepEqual(counts(marks[0]), [5, 2, 0, 2]);
  assert.deepEqual(counts(marks[1]), [0, 0, 1, 1]);
  assert.deepEqual(counts(marks[2]), [2, 0, 0, 0]);
  assert.deepEqual(counts(marks[3]), [1, 0, 0, 0]);
  const frozen = Object.freeze({ id: 'f', kind: 'centerline', a: Object.freeze([0, 0]), b: Object.freeze([1, 0]) });
  assert.ok(layoutMark(frozen), 'inputs are only read');
  const dirIn = Object.freeze([0, 1]);
  const fs = layoutMark(Object.freeze({ ...SECTION, dir: dirIn }));
  fs.arrows[0].dir[1] = 5; // the result owns its arrays: changing it never reaches the input or the other arrow
  assert.deepEqual(dirIn, [0, 1]);
  assert.equal(fs.arrows[1].dir[1], 1);
});

test('(0.118.0) a 62-character parts list description wraps inside DESCRIPTION, its row and the table grow, nothing crosses a column edge', async () => {
  const { tableLayout: TL, tableSize: TS, textWidth: TW, tableRowHeights } = await import('../src/drawings/render.js');
  const { partsColumns } = await import('../src/drawings/model.js');
  // (in capitals: 3.88 in of Arial at 0.1, more than the 3.5 the 3.6 DESCRIPTION column holds; the 0.55 estimate said 3.41)
  const desc = 'HEAVY HEX STRUCTURAL BOLT ASSEMBLY, HARDENED WASHERS HEAVY NUT';
  assert.equal(desc.length, 62);
  const base = { x: 10, y: 1, title: 'PARTS LIST', columns: partsColumns('structural'), rowH: 0.22 };
  const short = { ...base, rows: [{ item: 1, qty: 4, desc: 'LIFTING LUG', material: 'A36' }] };
  const long = { ...base, rows: [{ item: 1, qty: 4, desc, material: 'A325 HDG' }, { item: 2, qty: 4, desc: 'LIFTING LUG', material: 'A36' }] };
  const L = TL(long);
  const cols = long.columns;
  const edges = []; let x = long.x;
  for (const c of cols) { edges.push([x, x + c.w, c]); x += c.w; }
  // every text of a data row inside its own column (its padding kept)
  const body = L.texts.filter((t) => !t.bold);
  for (const t of body) {
    const w = TW(t.text, t.size);
    const left = t.anchor === 'middle' ? t.x - w / 2 : t.anchor === 'end' ? t.x - w : t.x;
    const [x0, x1] = edges.find(([a, b]) => t.x >= a - 1e-9 && t.x <= b + 1e-9);
    assert.ok(left >= x0 - 1e-9 && left + w <= x1 + 1e-9, `"${t.text}" from ${left.toFixed(3)} to ${(left + w).toFixed(3)} inside ${x0} to ${x1}`);
  }
  const lines = body.filter((t) => desc.includes(t.text) && t.text.length > 3);
  assert.ok(lines.length >= 2 && lines.map((t) => t.text).join(' ') === desc, `the description in lines: ${lines.map((t) => t.text).join(' | ')}`);
  // its row grows by a line each; the second row starts lower; the table is that much taller
  const [h1, h2] = tableRowHeights(long);
  assert.ok(h1 > 0.22 && Math.abs(h1 - (0.22 + (lines.length - 1) * 0.125)) < 1e-9 && h2 === 0.22, `row heights ${h1}, ${h2}`);
  assert.ok(Math.abs(TS(long).h - (TS(short).h + 0.22 + (h1 - 0.22))) < 1e-9, 'the table grows by the extra lines');
  assert.ok(Math.abs(L.frameH - TS(long).h) < 1e-9);
  // a table docked on the title block grows upward and still clears it (model.js: y = at - h)
  const lug = L.texts.find((t) => t.text === 'LIFTING LUG');
  assert.ok(lug.y > Math.max(...lines.map((t) => t.y)), 'the next row below the wrapped one');
});
