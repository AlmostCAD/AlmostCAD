// Tests for src/io/dxf.js — DXF writer (R12 default, R2000) and reader.
// Expected values are derived independently of the implementation (Bernstein polynomials, the ellipse
// equation, hand-computed INSERT transforms, frozen reference values from ezdxf 1.4.4).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeDXF, readDXF, explodeBulges, entitiesToCurves, toCRLF, bulgeToArc, fmtReal } from '../src/io/dxf.js';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

// ───────────────────────────── helpers ─────────────────────────────

const near = (a, b, eps = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} expected ${b}, got ${a} (|diff| = ${Math.abs(a - b)})`);
const nearPt = (p, q, eps = 1e-6, msg = '') => {
  near(p[0], q[0], eps, `${msg}.x`);
  near(p[1], q[1], eps, `${msg}.y`);
};
/** sweep of a CCW arc a0 -> a1 in [0, 2PI) */
const sweepOf = (a0, a1) => ((a1 - a0) % TAU + TAU) % TAU;
const arcPoint = (e, a) => [e.c[0] + e.r * Math.cos(a), e.c[1] + e.r * Math.sin(a)];

/** Build DXF text from a flat list: code, value, code, value ... */
const dxf = (...g) => {
  assert.equal(g.length % 2, 0, 'dxf() needs code/value pairs');
  let s = '';
  for (let i = 0; i < g.length; i += 2) s += `${g[i]}\n${g[i + 1]}\n`;
  return s;
};
const ent = (type, ...g) => dxf(0, type, ...g);
const entitiesFile = (...ents) => dxf(0, 'SECTION', 2, 'ENTITIES') + ents.join('') + dxf(0, 'ENDSEC', 0, 'EOF');
const withHeader = (insunits, body) => dxf(0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, insunits, 0, 'ENDSEC') + body;

/** Independent mini-parser for what the writer emits: header vars + records with their groups. */
function parseDxf(text) {
  const lines = text.split('\n');
  assert.equal(lines.pop(), '', 'output must end with a newline');
  assert.equal(lines.length % 2, 0, 'code/value lines must pair up');
  const out = { header: {}, recs: [], sectionNames: [], lines };
  let sec = null;
  let rec = null;
  let hv = null;
  for (let i = 0; i < lines.length; i += 2) {
    const code = Number(lines[i]);
    assert.ok(/^ {0,2}\d+$/.test(lines[i]), `bad group code line "${lines[i]}"`);
    const val = lines[i + 1];
    if (code === 0) {
      // SECTION / ENDSEC / EOF delimit the sections and belong to none of them
      const structural = val === 'SECTION' || val === 'ENDSEC' || val === 'EOF';
      rec = { sec: structural ? null : sec, type: val, g: [] };
      out.recs.push(rec);
      if (val === 'SECTION') sec = '?';
      else if (val === 'ENDSEC') sec = null;
      continue;
    }
    if (sec === '?' && code === 2) {
      // the first group after SECTION is its name (later 2-groups, e.g. $DIMSTYLE's, are ordinary values)
      sec = val;
      out.sectionNames.push(val);
      continue;
    }
    if (sec === 'HEADER' && code === 9) {
      hv = val;
      out.header[hv] = [];
      continue;
    }
    if (sec === 'HEADER' && hv) {
      out.header[hv].push([code, val]);
      continue;
    }
    rec.g.push([code, val]);
  }
  return out;
}
const gget = (rec, code) => rec.g.find((x) => x[0] === code)?.[1];
const gall = (rec, code) => rec.g.filter((x) => x[0] === code).map((x) => x[1]);
const recsOf = (d, sec, type) => d.recs.filter((r) => r.sec === sec && r.type === type);
const tableRec = (d, name) => d.recs.find((r) => r.type === 'TABLE' && gget(r, 2) === name);
const isNumericCode = (c) => !([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 100, 102, 105].includes(c) || (c >= 330 && c <= 369) || (c >= 390 && c <= 399));

/** Every numeric group value is plain fixed notation with <= 6 decimals; no NaN, Infinity, exponent or "-0" anywhere. */
function assertCleanNumbers(out, tag = '') {
  assert.ok(!/NaN|Infinity/.test(out), `${tag} no NaN/Infinity text`);
  const lines = out.split('\n');
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i]);
    if (!isNumericCode(code)) continue;
    const v = lines[i + 1];
    assert.ok(/^-?\d+(\.\d{1,6})?$/.test(v), `${tag} group ${code} value "${v}" must be fixed-notation with <= 6 decimals`);
    assert.ok(!/^-0(\.0+)?$/.test(v), `${tag} group ${code} value "${v}" must not be negative zero`);
  }
}

/** A document with every entity type on three layers (plus one undeclared layer). */
const sampleDoc = (over = {}) => ({
  units: 'in',
  layers: [
    { name: 'CUT', color: 1 },
    { name: 'HOLES', color: 3 },
    { name: 'MARK', color: 5, linetype: 'DASHED' },
  ],
  entities: [
    { type: 'LINE', layer: 'CUT', a: [0, 0], b: [10.5, 0.25] },
    { type: 'LINE', layer: 'CUT', a: [10.5, 0.25], b: [10.5, 6.125] },
    { type: 'CIRCLE', layer: 'HOLES', c: [2.5, 3.25], r: 0.375 },
    { type: 'CIRCLE', layer: 'HOLES', c: [1 / 3, 2 / 3], r: 7 / 3 },
    { type: 'ARC', layer: 'CUT', c: [5, 5], r: 2, start: 30, end: 120 },
    { type: 'ARC', layer: 'CUT', c: [5, 5], r: 2.5, start: 300, end: 60 },
    { type: 'POLYLINE', layer: 'CUT', pts: [[0, 8], [4, 8], [4, 9], [0, 9]], bulges: [0, 1, 0, 1], closed: true },
    { type: 'POLYLINE', layer: 'MARK', pts: [[1, 1], [2, 3], [5, 2.5]], bulges: [0.5, -0.25, 0], closed: false },
    { type: 'TEXT', layer: 'MARK', p: [1, 10], h: 0.25, text: 'PART 17A', rot: 15, align: 'center' },
    { type: 'TEXT', layer: 'MARK', p: [2, 11], h: 0.125, text: 'right', align: 'right' },
    { type: 'TEXT', layer: 'NOTES', p: [2, 12], h: 0.125, text: 'left' },
    { type: 'POINT', layer: 'MARK', p: [3, 3] },
  ],
  ...over,
});

/** Compare reader output with the sampleDoc input (coordinates in `k` x the doc's units). */
function assertRoundTrip(doc, r, k = 1) {
  assert.equal(r.entities.length, doc.entities.length);
  doc.entities.forEach((src, i) => {
    const e = r.entities[i];
    const tag = `entities[${i}] ${src.type}`;
    assert.equal(e.layer, src.layer, `${tag} layer`);
    switch (src.type) {
      case 'LINE':
        assert.equal(e.type, 'line');
        nearPt(e.a, [src.a[0] * k, src.a[1] * k], 1e-6, tag);
        nearPt(e.b, [src.b[0] * k, src.b[1] * k], 1e-6, tag);
        break;
      case 'CIRCLE':
        assert.equal(e.type, 'circle');
        nearPt(e.c, [src.c[0] * k, src.c[1] * k], 1e-6, tag);
        near(e.r, src.r * k, 1e-6, `${tag}.r`);
        break;
      case 'ARC':
        assert.equal(e.type, 'arc');
        nearPt(e.c, [src.c[0] * k, src.c[1] * k], 1e-6, tag);
        near(e.r, src.r * k, 1e-6, `${tag}.r`);
        near(e.a0, src.start * DEG, 1e-7, `${tag}.a0`);
        near(e.a1, src.end * DEG, 1e-7, `${tag}.a1`);
        break;
      case 'POLYLINE':
        assert.equal(e.type, 'polyline');
        assert.equal(e.closed, src.closed);
        assert.equal(e.pts.length, src.pts.length);
        src.pts.forEach((p, j) => {
          nearPt(e.pts[j], [p[0] * k, p[1] * k], 1e-6, `${tag}.pts[${j}]`);
          near(e.bulges[j], src.closed || j < src.pts.length - 1 ? src.bulges[j] : 0, 1e-6, `${tag}.bulges[${j}]`);
        });
        break;
      case 'TEXT':
        assert.equal(e.type, 'text');
        assert.equal(e.text, src.text);
        nearPt(e.p, [src.p[0] * k, src.p[1] * k], 1e-6, tag);
        near(e.h, src.h * k, 1e-6, `${tag}.h`);
        near(e.rot, (src.rot || 0) * DEG, 1e-7, `${tag}.rot`);
        assert.equal(e.align, src.align || 'left');
        break;
      case 'POINT':
        assert.equal(e.type, 'point');
        nearPt(e.p, [src.p[0] * k, src.p[1] * k], 1e-6, tag);
        break;
    }
  });
}

// ───────────────────────────── writer: R12 structure ─────────────────────────────

test('R12 is the default: header, section order, version, EOF, LF line endings', () => {
  const out = writeDXF(sampleDoc());
  const d = parseDxf(out);
  assert.equal(d.header.$ACADVER[0][1], 'AC1009');
  assert.deepEqual(d.sectionNames, ['HEADER', 'TABLES', 'BLOCKS', 'ENTITIES']);
  assert.equal(d.recs.at(-1).type, 'EOF');
  assert.ok(out.endsWith('  0\nEOF\n'));
  assert.ok(!out.includes('\r'), 'writer must use bare LF (toCRLF converts on demand)');
  assert.equal(writeDXF(sampleDoc({ version: 'R12' })), out, "explicit version 'R12' equals the default");
  assert.equal(parseDxf(writeDXF(sampleDoc({ version: 'AC1009' }))).header.$ACADVER[0][1], 'AC1009');
});

test('R12: BLOCKS section is present but empty', () => {
  const d = parseDxf(writeDXF(sampleDoc()));
  assert.ok(d.sectionNames.includes('BLOCKS'));
  assert.equal(recsOf(d, 'BLOCKS', 'BLOCK').length, 0);
  assert.equal(d.recs.filter((r) => r.sec === 'BLOCKS').length, 0, 'no records inside BLOCKS');
});

test('R12: LAYER table count matches and lists every used layer plus layer 0', () => {
  const d = parseDxf(writeDXF(sampleDoc()));
  const layers = recsOf(d, 'TABLES', 'LAYER');
  const names = layers.map((r) => gget(r, 2));
  assert.equal(Number(gget(tableRec(d, 'LAYER'), 70)), layers.length, 'table group 70 = number of entries');
  assert.deepEqual(names, ['0', 'CUT', 'HOLES', 'MARK', 'NOTES'], 'layer 0 first, declared in order, then used-but-undeclared');
  const by = Object.fromEntries(layers.map((r) => [gget(r, 2), r]));
  assert.equal(gget(by.CUT, 62), '1');
  assert.equal(gget(by.HOLES, 62), '3');
  assert.equal(gget(by.MARK, 6), 'DASHED');
  assert.equal(gget(by.NOTES, 62), '7', 'undeclared layers default to color 7');
  assert.equal(gget(by.NOTES, 6), 'CONTINUOUS');
  const used = new Set(d.recs.filter((r) => r.sec === 'ENTITIES').map((r) => gget(r, 8)).filter(Boolean));
  for (const n of used) assert.ok(names.includes(n), `entity layer ${n} must be in the LAYER table`);
});

test('R12: linetype definitions (inch and metric) and STANDARD text style', () => {
  const inch = parseDxf(writeDXF({ units: 'in', entities: [] }));
  const lt = Object.fromEntries(recsOf(inch, 'TABLES', 'LTYPE').map((r) => [gget(r, 2), r]));
  assert.deepEqual(Object.keys(lt), ['CONTINUOUS', 'DASHED', 'CENTER']);
  assert.equal(Number(gget(tableRec(inch, 'LTYPE'), 70)), 3);
  assert.equal(gget(lt.CONTINUOUS, 73), '0');
  assert.equal(gget(lt.DASHED, 73), '2');
  assert.deepEqual(gall(lt.DASHED, 49).map(Number), [0.5, -0.25]);
  assert.equal(Number(gget(lt.DASHED, 40)), 0.75);
  assert.deepEqual(gall(lt.CENTER, 49).map(Number), [1.25, -0.25, 0.25, -0.25]);
  assert.equal(Number(gget(lt.CENTER, 40)), 2);
  const style = recsOf(inch, 'TABLES', 'STYLE');
  assert.equal(style.length, 1);
  assert.equal(gget(style[0], 2), 'STANDARD');

  const mm = parseDxf(writeDXF({ units: 'mm', entities: [] }));
  const lm = Object.fromEntries(recsOf(mm, 'TABLES', 'LTYPE').map((r) => [gget(r, 2), r]));
  assert.deepEqual(gall(lm.DASHED, 49).map(Number), [12.7, -6.35]);
  assert.equal(Number(gget(lm.DASHED, 40)), 19.05);
  assert.equal(Number(gget(lm.CENTER, 40)), 50.8);
});

test('R12: $INSUNITS / $MEASUREMENT follow the document units', () => {
  const inch = parseDxf(writeDXF({ units: 'in', entities: [] }));
  assert.equal(inch.header.$INSUNITS[0][1], '1');
  assert.equal(inch.header.$MEASUREMENT[0][1], '0');
  const mm = parseDxf(writeDXF({ units: 'mm', entities: [] }));
  assert.equal(mm.header.$INSUNITS[0][1], '4');
  assert.equal(mm.header.$MEASUREMENT[0][1], '1');
  assert.equal(parseDxf(writeDXF({ entities: [] })).header.$INSUNITS[0][1], '1', 'units default to inches');
});

test('R12: $EXTMIN/$EXTMAX come from the entities (arcs and bulges use true extents, not vertices)', () => {
  const d = parseDxf(
    writeDXF({
      units: 'in',
      entities: [
        { type: 'LINE', layer: '0', a: [-1, 2], b: [3, 4] },
        { type: 'ARC', layer: '0', c: [10, 10], r: 5, start: 0, end: 90 },
        { type: 'CIRCLE', layer: '0', c: [-10, -10], r: 2 },
        { type: 'POLYLINE', layer: '0', pts: [[20, 0], [20, 4]], bulges: [1, 0], closed: false }, // semicircle bulging to +x
      ],
    }),
  );
  const pt = (v) => v.filter(([c]) => c === 10 || c === 20).map(([, x]) => Number(x));
  assert.deepEqual(pt(d.header.$EXTMIN), [-12, -12]);
  assert.deepEqual(pt(d.header.$EXTMAX), [22, 15]);

  const wide = parseDxf(writeDXF({ units: 'in', entities: [{ type: 'ARC', layer: '0', c: [0, 0], r: 3, start: 100, end: 260 }] }));
  const lo = pt(wide.header.$EXTMIN);
  const hi = pt(wide.header.$EXTMAX);
  near(lo[0], -3, 1e-6, 'leftmost point of the arc is at 180 deg');
  near(hi[0], 3 * Math.cos(100 * DEG), 1e-6);
  near(hi[1], 3 * Math.sin(100 * DEG), 1e-6);
  near(lo[1], 3 * Math.sin(260 * DEG), 1e-6);
});

test('R12: empty document is valid and has finite extents', () => {
  const out = writeDXF({ units: 'in', entities: [] });
  const d = parseDxf(out);
  assert.equal(gget(recsOf(d, 'TABLES', 'LAYER')[0], 2), '0');
  assert.deepEqual(d.header.$EXTMIN.map(([, v]) => Number(v)), [0, 0, 0]);
  assertCleanNumbers(out, 'empty R12');
  const r = readDXF(out);
  assert.equal(r.entities.length, 0);
  assert.equal(r.units, 'in');
});

test('R12: entities are emitted with the expected DXF groups', () => {
  const d = parseDxf(writeDXF(sampleDoc()));
  const ents = d.recs.filter((r) => r.sec === 'ENTITIES');
  const types = ents.map((r) => r.type);
  assert.deepEqual(types, ['LINE', 'LINE', 'CIRCLE', 'CIRCLE', 'ARC', 'ARC', 'POLYLINE', 'VERTEX', 'VERTEX', 'VERTEX', 'VERTEX', 'SEQEND', 'POLYLINE', 'VERTEX', 'VERTEX', 'VERTEX', 'SEQEND', 'TEXT', 'TEXT', 'TEXT', 'POINT']);
  const poly = ents.find((r) => r.type === 'POLYLINE');
  assert.equal(gget(poly, 66), '1', 'vertices-follow flag');
  assert.equal(gget(poly, 70), '1', 'closed flag');
  const verts = ents.filter((r) => r.type === 'VERTEX').slice(0, 4);
  assert.deepEqual(verts.map((v) => gget(v, 42) ?? null), [null, '1.0', null, '1.0'], 'bulge group only where non-zero');
  const open = ents.filter((r) => r.type === 'POLYLINE')[1];
  assert.equal(gget(open, 70), '0');
  const text = ents.filter((r) => r.type === 'TEXT');
  assert.equal(gget(text[0], 72), '1', 'centre justification');
  assert.equal(gget(text[0], 11), gget(text[0], 10), 'alignment point equals the anchor');
  assert.equal(gget(text[0], 50), '15.0');
  assert.equal(gget(text[1], 72), '2', 'right justification');
  assert.equal(gget(text[2], 72), undefined, 'left-aligned text needs no justification groups');
  assert.equal(gget(text[2], 11), undefined);
  for (const r of ents) if (['LINE', 'CIRCLE', 'ARC', 'POINT', 'TEXT'].includes(r.type)) assert.equal(gget(r, 30), '0.0', `${r.type} carries an explicit z`);
});

// ───────────────────────────── writer: numbers, text, layers ─────────────────────────────

test('fmtReal: at most 6 decimals, fixed notation, no -0', () => {
  const cases = [
    [0, '0.0'], [-0, '0.0'], [1, '1.0'], [-1.5, '-1.5'], [10, '10.0'], [1 / 3, '0.333333'], [2 / 3, '0.666667'],
    [1e-7, '0.0'], [-1e-7, '0.0'], [0.1 + 0.2, '0.3'], [123456789.123456789, '123456789.123457'],
    [1e15, '1000000000000000.0'], [-250.125, '-250.125'], [0.000001, '0.000001'], [1e20, '100000000000000000000.0'],
  ];
  for (const [n, s] of cases) assert.equal(fmtReal(n), s, `fmtReal(${n})`);
  assert.throws(() => fmtReal(NaN), /non-finite/);
  assert.throws(() => fmtReal(Infinity), /non-finite/);
  assert.throws(() => fmtReal(-Infinity), /non-finite/);
  assert.throws(() => fmtReal(1e21), /out of range/);
  assert.throws(() => fmtReal('1'), /non-finite/);
});

test('output never contains NaN, Infinity, exponents, -0 or more than 6 decimals', () => {
  const nasty = {
    units: 'mm',
    entities: [
      { type: 'LINE', layer: '0', a: [-0, 1e-9], b: [1e-7, -1e-7] },
      { type: 'CIRCLE', layer: '0', c: [123456.7890123456, -0.0000004], r: 1e-3 },
      { type: 'ARC', layer: '0', c: [1 / 3, 2 / 3], r: 1e6 + 1 / 7, start: -1e-9, end: 359.9999996 },
      { type: 'POLYLINE', layer: '0', pts: [[1e-12, 0], [1e9, 1e-12], [3.0000004, -2.9999996]], bulges: [1e-9, 123456.123456789, 0], closed: true },
      { type: 'TEXT', layer: '0', p: [-0, -0], h: 1e-4, text: 'x', rot: -1e-12 },
    ],
  };
  for (const version of ['R12', 'R2000']) {
    const out = writeDXF({ ...nasty, version });
    parseDxf(out); // pairs up cleanly and ends with a newline
    assertCleanNumbers(out, version);
    assert.ok(readDXF(out).entities.length >= 4, 'and it still reads back');
  }
  assertCleanNumbers(writeDXF(sampleDoc()), 'sample R12');
  assertCleanNumbers(writeDXF(sampleDoc({ version: 'R2000', units: 'mm' })), 'sample R2000 mm');
});

test('group codes are right-aligned to width 3 in the DXF way, values are unpadded', () => {
  const out = writeDXF(sampleDoc());
  const lines = out.split('\n');
  for (let i = 0; i < lines.length - 1; i += 2) {
    assert.equal(lines[i], String(Number(lines[i])).padStart(3, ' '), `code line ${i}`);
    assert.equal(lines[i + 1], lines[i + 1].trim(), `value line ${i + 1} must not carry padding`);
  }
  assert.equal(lines.slice(0, 4).join('|'), '  0|SECTION|  2|HEADER');
});

test('output is deterministic and the input document is not mutated', () => {
  const doc = sampleDoc();
  const before = JSON.stringify(doc);
  const a = writeDXF(doc);
  const b = writeDXF(doc);
  assert.equal(a, b);
  assert.equal(JSON.stringify(doc), before);
  assert.equal(writeDXF({ ...doc, version: 'R2000' }), writeDXF({ ...doc, version: 'R2000' }));
});

test('toCRLF converts every line ending exactly once and reads back identically', () => {
  assert.equal(toCRLF('a\nb\r\nc\rd'), 'a\r\nb\r\nc\r\nd');
  assert.equal(toCRLF(toCRLF('a\nb\n')), 'a\r\nb\r\n', 'idempotent');
  const out = writeDXF(sampleDoc());
  const crlf = toCRLF(out);
  assert.ok(crlf.includes('\r\n') && !/[^\r]\n/.test(crlf));
  assert.deepEqual(readDXF(crlf).entities, readDXF(out).entities);
  assert.equal(crlf.replace(/\r\n/g, '\n'), out);
});

test('invalid documents are rejected loudly instead of writing garbage', () => {
  const line = (a, b) => ({ type: 'LINE', layer: '0', a, b });
  assert.throws(() => writeDXF(null), TypeError);
  assert.throws(() => writeDXF({ units: 'cm', entities: [] }), /units/);
  assert.throws(() => writeDXF({ units: 'in', version: 'R14', entities: [] }), /version/);
  assert.throws(() => writeDXF({ units: 'in', entities: [line([NaN, 0], [1, 1])] }), /finite/);
  assert.throws(() => writeDXF({ units: 'in', entities: [line([0, 0], [Infinity, 1])] }), /finite/);
  assert.throws(() => writeDXF({ units: 'in', entities: [line([0, 0], null)] }), /\[x, y\]/);
  assert.throws(() => writeDXF({ units: 'in', entities: [line('0', 1)] }), TypeError);
  assert.throws(() => writeDXF({ units: 'in', entities: [{ type: 'SPLINE', layer: '0' }] }), /unsupported entity type/);
  assert.throws(() => writeDXF({ units: 'in', entities: [{ type: 'CIRCLE', layer: '0', c: [0, 0], r: NaN }] }), /finite/);
  assert.throws(() => writeDXF({ units: 'in', entities: [{ type: 'TEXT', layer: '0', p: [0, 0], h: 0, text: 'a' }] }), /h must be > 0/);
  assert.throws(() => writeDXF({ units: 'in', entities: [{ type: 'POLYLINE', layer: '0', pts: 'nope' }] }), /pts/);
  assert.throws(() => writeDXF({ units: 'in', entities: 'nope' }), /entities/);
  assert.throws(() => writeDXF({ units: 'in', layers: [null], entities: [] }), /layers\[0\]/);
});

test('degenerate entities are dropped, not written', () => {
  const doc = {
    units: 'in',
    entities: [
      { type: 'CIRCLE', layer: '0', c: [0, 0], r: 0 },
      { type: 'CIRCLE', layer: '0', c: [0, 0], r: -2 },
      { type: 'ARC', layer: '0', c: [0, 0], r: 1, start: 30, end: 30 },
      { type: 'ARC', layer: '0', c: [0, 0], r: 0, start: 0, end: 90 },
      { type: 'POLYLINE', layer: '0', pts: [[1, 1]], closed: false },
      { type: 'TEXT', layer: '0', p: [0, 0], h: 1, text: '   ' },
      { type: 'LINE', layer: '0', a: [0, 0], b: [1, 0] },
    ],
  };
  const d = parseDxf(writeDXF(doc));
  assert.deepEqual(d.recs.filter((r) => r.sec === 'ENTITIES').map((r) => r.type), ['LINE']);
});

test('ARC angles are normalised to [0, 360); a full sweep becomes a CIRCLE', () => {
  const d = parseDxf(
    writeDXF({
      units: 'in',
      entities: [
        { type: 'ARC', layer: '0', c: [0, 0], r: 1, start: -90, end: 90 },
        { type: 'ARC', layer: '0', c: [0, 0], r: 1, start: 725, end: 790 },
        { type: 'ARC', layer: '0', c: [0, 0], r: 1, start: 0, end: 360 },
        { type: 'ARC', layer: '0', c: [0, 0], r: 1, start: 45, end: -315 },
        { type: 'ARC', layer: '0', c: [0, 0], r: 1, start: 10, end: 359.9999996 }, // rounds to 360 -> 0
      ],
    }),
  );
  const ents = d.recs.filter((r) => r.sec === 'ENTITIES');
  assert.deepEqual(ents.map((r) => r.type), ['ARC', 'ARC', 'CIRCLE', 'CIRCLE', 'ARC']);
  assert.deepEqual([gget(ents[0], 50), gget(ents[0], 51)], ['270.0', '90.0']);
  assert.deepEqual([gget(ents[1], 50), gget(ents[1], 51)], ['5.0', '70.0']);
  assert.deepEqual([gget(ents[4], 50), gget(ents[4], 51)], ['10.0', '0.0']);
  for (const r of ents.filter((e) => e.type === 'ARC')) {
    assert.ok(Number(gget(r, 50)) >= 0 && Number(gget(r, 50)) < 360);
    assert.ok(Number(gget(r, 51)) >= 0 && Number(gget(r, 51)) < 360);
  }
});

test('layer names: sanitised, unique, case-insensitive; colors and linetypes validated', () => {
  const doc = {
    units: 'in',
    layers: [
      { name: 'cut', color: 1 },
      { name: 'Bad/Name:1*?', color: 0 },
      { name: 'X'.repeat(40), color: 300, linetype: 'center' },
      { name: 'ZZ', color: 12.5, linetype: 'WEIRD' },
      { name: 'caf\u00e9', color: 255 },
    ],
    entities: [
      { type: 'POINT', layer: 'CUT', p: [0, 0] }, // same layer as 'cut'
      { type: 'POINT', layer: '', p: [0, 0] }, // empty -> layer 0
      { type: 'POINT', layer: undefined, p: [0, 0] },
      { type: 'POINT', layer: 'A<B', p: [0, 0] },
      { type: 'POINT', layer: 'A>B', p: [0, 0] }, // sanitises to the same text as 'A<B' -> must stay a distinct layer
    ],
  };
  const d = parseDxf(writeDXF(doc));
  const layers = recsOf(d, 'TABLES', 'LAYER');
  const names = layers.map((r) => gget(r, 2));
  assert.deepEqual(names.slice(0, 5), ['0', 'cut', 'Bad_Name_1__', 'X'.repeat(31), 'ZZ']);
  assert.equal(names[5], 'cafe');
  assert.equal(new Set(names.map((n) => n.toUpperCase())).size, names.length, 'names unique case-insensitively');
  assert.deepEqual(names.slice(6), ['A_B', 'A_B_2']);
  for (const n of names) assert.ok(!/[<>/\\":;?*|=`,]/.test(n) && n.length <= 31, `legal R12 layer name: ${n}`);
  const col = Object.fromEntries(layers.map((r) => [gget(r, 2), gget(r, 62)]));
  assert.equal(col.cut, '1');
  assert.equal(col.Bad_Name_1__, '7', 'color 0 (BYBLOCK) is not valid for a layer');
  assert.equal(col['X'.repeat(31)], '7', 'color > 255 is invalid');
  assert.equal(col.ZZ, '7', 'non-integer color is invalid');
  assert.equal(col.cafe, '255');
  const lt = Object.fromEntries(layers.map((r) => [gget(r, 2), gget(r, 6)]));
  assert.equal(lt['X'.repeat(31)], 'CENTER', 'linetype names are case-insensitive');
  assert.equal(lt.ZZ, 'CONTINUOUS', 'unknown linetype falls back to CONTINUOUS');
  const pointLayers = d.recs.filter((r) => r.type === 'POINT').map((r) => gget(r, 8));
  assert.deepEqual(pointLayers, ['cut', '0', '0', 'A_B', 'A_B_2']);
  // R2000 allows long names
  const long = parseDxf(writeDXF({ units: 'in', version: 'R2000', layers: [{ name: 'L'.repeat(40) }], entities: [] }));
  assert.ok(recsOf(long, 'TABLES', 'LAYER').some((r) => gget(r, 2) === 'L'.repeat(40)));
});

test('text is encoded as ASCII (DXF %% codes and \\U+XXXX) and decodes back', () => {
  const texts = ['45\u00b0 \u00b10.5 \u00d812', 'caf\u00e9 \u00fcber', 'two\nlines', 'tab\there', 'back\\U+0041slash', '100%'];
  const d = parseDxf(writeDXF({ units: 'in', entities: texts.map((text, i) => ({ type: 'TEXT', layer: '0', p: [0, i], h: 0.2, text })) }));
  const raw = d.recs.filter((r) => r.type === 'TEXT').map((r) => gget(r, 1));
  assert.equal(raw[0], '45%%d %%p0.5 %%c12');
  assert.equal(raw[1], 'caf\\U+00E9 \\U+00FCber');
  assert.equal(raw[2], 'two lines', 'newlines cannot live in a TEXT value');
  assert.equal(raw[3], 'tab here');
  for (const s of raw) assert.ok(/^[\x20-\x7e]*$/.test(s), `ASCII only: ${s}`);
  const back = readDXF(writeDXF({ units: 'in', entities: texts.map((text, i) => ({ type: 'TEXT', layer: '0', p: [0, i], h: 0.2, text })) })).entities.map((e) => e.text);
  assert.deepEqual(back, ['45\u00b0 \u00b10.5 \u00d812', 'caf\u00e9 \u00fcber', 'two lines', 'tab here', 'back\\U+0041slash', '100%']);
  const long = readDXF(writeDXF({ units: 'in', entities: [{ type: 'TEXT', layer: '0', p: [0, 0], h: 1, text: 'y'.repeat(400) }] })).entities[0].text;
  assert.equal(long.length, 255, 'TEXT values are limited to 255 characters');
});

// ───────────────────────────── round trips ─────────────────────────────

test('round trip (R12): every entity type on 3 layers survives write -> read', () => {
  const doc = sampleDoc();
  const r = readDXF(writeDXF(doc));
  assertRoundTrip(doc, r);
  assert.equal(r.units, 'in');
  assert.equal(r.scaleToInches, 1);
  assert.deepEqual(r.warnings, []);
  for (const n of ['CUT', 'HOLES', 'MARK', 'NOTES', '0']) assert.ok(r.layers.includes(n), `layer ${n} present`);
  assert.equal(r.layerInfo.CUT.color, 1);
  assert.equal(r.layerInfo.HOLES.color, 3);
  assert.equal(r.layerInfo.MARK.linetype, 'DASHED');
});

test('round trip (R2000): same entities, LWPOLYLINE instead of POLYLINE', () => {
  const doc = sampleDoc();
  const out = writeDXF({ ...doc, version: 'R2000' });
  const r = readDXF(out);
  assertRoundTrip(doc, r);
  assert.equal(r.units, 'in');
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.entities, readDXF(writeDXF(doc)).entities, 'R12 and R2000 read back identically');
  const d = parseDxf(out);
  assert.equal(d.recs.filter((x) => x.type === 'POLYLINE' || x.type === 'VERTEX' || x.type === 'SEQEND').length, 0);
  assert.equal(d.recs.filter((x) => x.type === 'LWPOLYLINE').length, 2);
});

test('round trip in millimetres: scaleToInches is 1/25.4 and coordinates are converted', () => {
  const doc = sampleDoc({ units: 'mm' });
  for (const version of ['R12', 'R2000']) {
    const r = readDXF(writeDXF({ ...doc, version }));
    assert.equal(r.units, 'mm');
    assert.equal(r.scaleToInches, 1 / 25.4);
    assertRoundTrip(doc, r, 1 / 25.4);
  }
  const big = readDXF(writeDXF({ units: 'mm', entities: [{ type: 'LINE', layer: '0', a: [0, 0], b: [254, 25.4] }, { type: 'CIRCLE', layer: '0', c: [25.4, 50.8], r: 12.7 }] }));
  nearPt(big.entities[0].b, [10, 1], 1e-9);
  nearPt(big.entities[1].c, [1, 2], 1e-9);
  near(big.entities[1].r, 0.5, 1e-9);
});

test('round trip keeps 6-decimal precision for awkward values', () => {
  const doc = { units: 'in', entities: [{ type: 'LINE', layer: '0', a: [1 / 3, -2 / 3], b: [Math.PI, -Math.E] }, { type: 'ARC', layer: '0', c: [Math.SQRT2, 0.1], r: 7 / 3, start: 33.3333333, end: 200.7654321 }] };
  const r = readDXF(writeDXF(doc));
  nearPt(r.entities[0].a, [1 / 3, -2 / 3], 5e-7);
  nearPt(r.entities[0].b, [Math.PI, -Math.E], 5e-7);
  nearPt(r.entities[1].c, [Math.SQRT2, 0.1], 5e-7);
  near(r.entities[1].a0, 33.3333333 * DEG, 1e-8);
  near(r.entities[1].a1, 200.7654321 * DEG, 1e-8);
});

test('the reader gives the same result for UTF-8 bytes as for a string, and falls back to windows-1252', () => {
  const doc = sampleDoc();
  const text = writeDXF(doc);
  assert.deepEqual(readDXF(Buffer.from(text, 'utf8')).entities, readDXF(text).entities);
  assert.deepEqual(readDXF(new Uint8Array(Buffer.from(text, 'utf8')).buffer).entities, readDXF(text).entities);
  const latin = Buffer.from(entitiesFile(ent('TEXT', 8, '0', 10, 0, 20, 0, 40, 1, 1, 'caf\u00e9')), 'latin1');
  assert.equal(readDXF(latin).entities[0].text, 'caf\u00e9');
  assert.throws(() => readDXF(42), TypeError);
  assert.throws(() => readDXF(null), TypeError);
});

// ───────────────────────────── R2000 structure ─────────────────────────────

test('R2000: valid minimal AC1015 structure with handles, classes, objects and block records', () => {
  const out = writeDXF(sampleDoc({ version: 'R2000' }));
  const d = parseDxf(out);
  assert.equal(d.header.$ACADVER[0][1], 'AC1015');
  assert.deepEqual(d.sectionNames, ['HEADER', 'CLASSES', 'TABLES', 'BLOCKS', 'ENTITIES', 'OBJECTS']);
  assert.equal(d.recs.at(-1).type, 'EOF');
  assert.equal(d.header.$INSUNITS[0][1], '1');
  assert.equal(d.header.$MEASUREMENT[0][1], '0');
  assert.ok(d.header.$HANDSEED, 'HANDSEED is mandatory when handles are used');

  // tables
  const tables = d.recs.filter((r) => r.type === 'TABLE').map((r) => gget(r, 2));
  assert.deepEqual(tables, ['VPORT', 'LTYPE', 'LAYER', 'STYLE', 'VIEW', 'UCS', 'APPID', 'DIMSTYLE', 'BLOCK_RECORD']);
  for (const t of d.recs.filter((r) => r.type === 'TABLE')) {
    const n = d.recs.filter((r) => r.sec === 'TABLES' && r.type === gget(t, 2)).length;
    assert.equal(Number(gget(t, 70)), n, `${gget(t, 2)} table count`);
    assert.equal(gget(t, 330), '0');
    assert.ok(gall(t, 100).includes('AcDbSymbolTable'));
  }
  const brs = recsOf(d, 'TABLES', 'BLOCK_RECORD');
  assert.deepEqual(brs.map((r) => gget(r, 2)), ['*Model_Space', '*Paper_Space']);
  assert.deepEqual(recsOf(d, 'TABLES', 'LTYPE').map((r) => gget(r, 2)), ['ByBlock', 'ByLayer', 'Continuous', 'DASHED', 'CENTER']);
  assert.equal(gget(recsOf(d, 'TABLES', 'APPID')[0], 2), 'ACAD');
  assert.equal(recsOf(d, 'TABLES', 'DIMSTYLE').length, 1);
  assert.deepEqual(recsOf(d, 'BLOCKS', 'BLOCK').map((r) => gget(r, 2)), ['*Model_Space', '*Paper_Space']);
  assert.equal(recsOf(d, 'BLOCKS', 'ENDBLK').length, 2);

  // classes cover the non-built-in object types we write
  const classes = recsOf(d, 'CLASSES', 'CLASS').map((r) => gget(r, 1));
  for (const t of new Set(d.recs.filter((r) => r.sec === 'OBJECTS').map((r) => r.type))) {
    if (['DICTIONARY', 'MLINESTYLE'].includes(t)) continue;
    assert.ok(classes.includes(t), `CLASS record for ${t}`);
  }
  // objects
  const objs = d.recs.filter((r) => r.sec === 'OBJECTS');
  assert.equal(objs[0].type, 'DICTIONARY');
  assert.equal(gget(objs[0], 330), '0', 'root dictionary has no owner');
  const dictNames = new Set(objs.flatMap((r) => gall(r, 3)));
  for (const n of ['ACAD_GROUP', 'ACAD_LAYOUT', 'ACAD_MLINESTYLE', 'ACAD_PLOTSETTINGS', 'ACAD_PLOTSTYLENAME', 'Model', 'Layout1']) assert.ok(dictNames.has(n), `dictionary entry ${n}`);
  assert.deepEqual(objs.filter((r) => r.type === 'LAYOUT').map((r) => gall(r, 1).at(-1)), ['Model', 'Layout1']);
});

test('R2000: handles are unique hex, every reference resolves, $HANDSEED is above all handles', () => {
  const d = parseDxf(writeDXF(sampleDoc({ version: 'R2000' })));
  const handles = new Map();
  for (const r of d.recs) {
    const h = r.type === 'DIMSTYLE' ? gget(r, 105) : gget(r, 5);
    if (h === undefined) continue;
    if (['SECTION', 'ENDSEC', 'EOF', 'CLASS'].includes(r.type)) continue;
    assert.ok(/^[0-9A-F]+$/.test(h), `handle ${h} must be upper-case hex`);
    assert.ok(!handles.has(h), `duplicate handle ${h} (${r.type} vs ${handles.get(h)?.type})`);
    handles.set(h, r);
  }
  // header $HANDSEED
  const seed = parseInt(d.header.$HANDSEED[0][1], 16);
  const maxHandle = Math.max(...[...handles.keys()].map((h) => parseInt(h, 16)));
  assert.ok(seed > maxHandle, `$HANDSEED ${seed.toString(16)} must exceed the largest handle ${maxHandle.toString(16)}`);
  // pointers: owners (330), hard/soft pointers (340, 350, 390) must exist
  for (const r of d.recs) {
    for (const [c, v] of r.g) {
      if ([330, 340, 350, 390].includes(c) && v !== '0') {
        assert.ok(handles.has(v), `${r.type}: group ${c} points to unknown handle ${v}`);
      }
    }
  }
  // every table record is owned by its table; entities by the model-space block record
  const modelBR = recsOf(d, 'TABLES', 'BLOCK_RECORD').find((r) => gget(r, 2) === '*Model_Space');
  const modelHandle = gget(modelBR, 5);
  for (const r of d.recs.filter((x) => x.sec === 'ENTITIES')) assert.equal(gget(r, 330), modelHandle, `${r.type} owner`);
  for (const t of d.recs.filter((x) => x.type === 'TABLE')) {
    const th = gget(t, 5);
    for (const rec of d.recs.filter((x) => x.sec === 'TABLES' && x.type === gget(t, 2))) assert.equal(gget(rec, 330), th, `${rec.type} owner`);
  }
  // LAYER records reference an existing plot style placeholder and linetype names exist
  const ltNames = new Set(recsOf(d, 'TABLES', 'LTYPE').map((r) => gget(r, 2).toUpperCase()));
  for (const l of recsOf(d, 'TABLES', 'LAYER')) assert.ok(ltNames.has(gget(l, 6).toUpperCase()), `layer ${gget(l, 2)} linetype ${gget(l, 6)}`);
  // entity subclass markers
  const byType = (t) => d.recs.find((r) => r.sec === 'ENTITIES' && r.type === t);
  assert.deepEqual(gall(byType('LINE'), 100), ['AcDbEntity', 'AcDbLine']);
  assert.deepEqual(gall(byType('ARC'), 100), ['AcDbEntity', 'AcDbCircle', 'AcDbArc']);
  assert.deepEqual(gall(byType('LWPOLYLINE'), 100), ['AcDbEntity', 'AcDbPolyline']);
  assert.deepEqual(gall(byType('TEXT'), 100), ['AcDbEntity', 'AcDbText', 'AcDbText']);
  assert.deepEqual(gall(byType('POINT'), 100), ['AcDbEntity', 'AcDbPoint']);
});

test('R2000: LWPOLYLINE groups (count, closed flag, per-vertex bulge) and mm settings', () => {
  const d = parseDxf(writeDXF(sampleDoc({ version: 'R2000', units: 'mm' })));
  const lw = d.recs.filter((r) => r.type === 'LWPOLYLINE');
  assert.equal(gget(lw[0], 90), '4');
  assert.equal(gget(lw[0], 70), '1');
  assert.deepEqual(gall(lw[0], 42), ['1.0', '1.0']);
  assert.equal(gget(lw[1], 90), '3');
  assert.equal(gget(lw[1], 70), '0');
  assert.deepEqual(gall(lw[1], 42), ['0.5', '-0.25'], 'the last bulge of an open polyline is not written');
  assert.equal(d.header.$INSUNITS[0][1], '4');
  assert.equal(d.header.$MEASUREMENT[0][1], '1');
});

test('R2000: empty documents are valid and read back empty', () => {
  for (const units of ['in', 'mm']) {
    const out = writeDXF({ units, version: 'R2000', entities: [] });
    const d = parseDxf(out);
    assert.equal(d.recs.filter((r) => r.sec === 'ENTITIES').length, 0);
    assert.equal(readDXF(out).entities.length, 0);
  }
});

// ───────────────────────────── reader: LWPOLYLINE / POLYLINE ─────────────────────────────

test('LWPOLYLINE with bulge and closed flag (hand-written)', () => {
  const r = readDXF(entitiesFile(ent('LWPOLYLINE', 8, 'PART', 90, 3, 70, 1, 38, 12.5, 10, 0, 20, 0, 42, 1, 10, 4, 20, 0, 10, 4, 20, 2, 42, -0.5)));
  assert.equal(r.entities.length, 1);
  const e = r.entities[0];
  assert.equal(e.type, 'polyline');
  assert.equal(e.layer, 'PART');
  assert.equal(e.closed, true);
  assert.deepEqual(e.pts, [[0, 0], [4, 0], [4, 2]], 'elevation (38) is ignored');
  assert.deepEqual(e.bulges, [1, 0, -0.5]);
  const parts = explodeBulges(e);
  assert.deepEqual(parts.map((p) => p.type), ['arc', 'line', 'arc'], 'closing segment 3 -> 1 carries the last bulge');
  const open = readDXF(entitiesFile(ent('LWPOLYLINE', 8, '0', 90, 2, 70, 0, 10, 0, 20, 0, 10, 1, 20, 1)));
  assert.equal(open.entities[0].closed, false);
  assert.deepEqual(open.entities[0].bulges, [0, 0]);
});

test('POLYLINE + VERTEX + SEQEND with bulges, lowercase keywords, CRLF and stray whitespace', () => {
  const text = [
    '  0', 'section', '  2', 'entities', '  0', 'polyline', '  8', ' Frame ', ' 66', '     1', ' 70', '     1',
    '  0', 'vertex', '  8', 'Frame', ' 10', '0.0', ' 20', '0.0', ' 42', '0.5',
    '  0', 'vertex', '  8', 'Frame', ' 10', '6.0 ', ' 20', ' 0.0',
    '  0', 'vertex', '  8', 'Frame', ' 10', '6', ' 20', '3', ' 70', '0',
    '  0', 'seqend', '  8', 'Frame',
    '  0', 'line', '  8', 'Frame', ' 10', '0', ' 20', '0', ' 11', '1', ' 21', '1',
    '  0', 'endsec', '  0', 'eof', '',
  ].join('\r\n');
  const r = readDXF(text);
  assert.equal(r.entities.length, 2);
  const [pl, ln] = r.entities;
  assert.equal(pl.type, 'polyline');
  assert.equal(pl.layer, 'Frame');
  assert.equal(pl.closed, true);
  assert.deepEqual(pl.pts, [[0, 0], [6, 0], [6, 3]]);
  assert.deepEqual(pl.bulges, [0.5, 0, 0]);
  assert.equal(ln.type, 'line');
  assert.deepEqual(r.warnings, ['No usable $INSUNITS in file; assuming in']);
});

test('POLYLINE flavours: 3D polylines are flattened, meshes dropped, spline frame vertices skipped', () => {
  const body =
    ent('POLYLINE', 8, 'A', 66, 1, 70, 8) + ent('VERTEX', 8, 'A', 10, 0, 20, 0, 30, 5, 70, 32) + ent('VERTEX', 8, 'A', 10, 1, 20, 1, 30, 9, 70, 32) + ent('SEQEND', 8, 'A') +
    ent('POLYLINE', 8, 'B', 66, 1, 70, 16, 71, 2, 72, 2) + ent('VERTEX', 8, 'B', 10, 0, 20, 0, 30, 0, 70, 64) + ent('SEQEND', 8, 'B') +
    ent('POLYLINE', 8, 'C', 66, 1, 70, 4) + ent('VERTEX', 8, 'C', 10, 0, 20, 0, 70, 16) + ent('VERTEX', 8, 'C', 10, 1, 20, 0, 70, 8) + ent('VERTEX', 8, 'C', 10, 2, 20, 1, 70, 8) + ent('VERTEX', 8, 'C', 10, 9, 20, 9, 70, 16) + ent('SEQEND', 8, 'C');
  const r = readDXF(entitiesFile(body));
  assert.equal(r.entities.length, 2);
  assert.deepEqual(r.entities[0].pts, [[0, 0], [1, 1]]);
  assert.deepEqual(r.entities[1].pts, [[1, 0], [2, 1]], 'frame control points (flag 16) are not part of the curve');
  assert.ok(r.warnings.includes('3D polyline flattened to XY'));
  assert.ok(r.warnings.includes('ignored polygon/polyface mesh'));
});

// ───────────────────────────── reader: SPLINE ─────────────────────────────

const bez = (P, t) => {
  const u = 1 - t;
  return [0, 1].map((c) => u * u * u * P[0][c] + 3 * u * u * t * P[1][c] + 3 * u * t * t * P[2][c] + t * t * t * P[3][c]);
};
const splineGroups = (ctrl, knots, deg, flags, weights) => [
  8, 'S', 70, flags, 71, deg, 72, knots.length, 73, ctrl.length, 74, 0,
  ...knots.flatMap((k) => [40, k]),
  ...(weights ? weights.flatMap((w) => [41, w]) : []),
  ...ctrl.flatMap(([x, y]) => [10, x, 20, y, 30, 0]),
];

test('SPLINE: clamped cubic, 4 control points -> endpoints match, interior is the Bezier curve', () => {
  const P = [[0, 0], [1, 2], [3, 2], [4, 0]];
  const r = readDXF(entitiesFile(ent('SPLINE', ...splineGroups(P, [0, 0, 0, 0, 1, 1, 1, 1], 3, 8))));
  assert.equal(r.entities.length, 1);
  const e = r.entities[0];
  assert.equal(e.type, 'polyline');
  assert.equal(e.closed, false);
  assert.equal(e.pts.length, 65, '64 segments per knot span');
  assert.deepEqual(e.bulges, e.pts.map(() => 0));
  assert.deepEqual(e.pts[0], [0, 0], 'first sample is exactly the first control point');
  assert.deepEqual(e.pts.at(-1), [4, 0], 'last sample is exactly the last control point');
  for (const i of [1, 8, 16, 32, 47, 63]) nearPt(e.pts[i], bez(P, i / 64), 1e-12, `sample ${i}`);
  nearPt(e.pts[32], [2, 1.5], 1e-12);
  for (const q of e.pts) assert.ok(q[0] >= 0 && q[0] <= 4 && q[1] >= 0 && q[1] <= 2, 'curve stays in the control hull box');
  assert.deepEqual(r.warnings, ['No usable $INSUNITS in file; assuming in']);
});

/** Independent B-spline evaluation: C(u) = sum N[i,p](u) P[i] with the Cox-de Boor recursion (u in [U[p], U[n+1]]). */
function coxDeBoor(P, U, p, u) {
  const N = (i, k) => {
    if (k === 0) {
      const last = i === U.length - p - 2; // the right end of the domain belongs to the last non-empty span
      return (U[i] <= u && u < U[i + 1]) || (last && u === U[i + 1]) ? 1 : 0;
    }
    const l = U[i + k] - U[i];
    const r = U[i + k + 1] - U[i + 1];
    return (l > 0 ? ((u - U[i]) / l) * N(i, k - 1) : 0) + (r > 0 ? ((U[i + k + 1] - u) / r) * N(i + 1, k - 1) : 0);
  };
  return [0, 1].map((c) => P.reduce((s, q, i) => s + N(i, p) * q[c], 0));
}

test('SPLINE: multi-span cubic is sampled per knot span and matches an independent Cox-de Boor evaluation', () => {
  // clamped cubic, 6 control points, knot spans [0,1/3] [1/3,2/3] [2/3,1]
  const P = [[0, 0], [1, 3], [3, 3], [4, 0], [6, -2], [8, 1]];
  const U = [0, 0, 0, 0, 1 / 3, 2 / 3, 1, 1, 1, 1];
  const e = readDXF(entitiesFile(ent('SPLINE', ...splineGroups(P, U, 3, 8)))).entities[0];
  assert.equal(e.pts.length, 3 * 64 + 1, '64 segments per span, joints not duplicated');
  assert.deepEqual(e.pts[0], P[0]);
  assert.deepEqual(e.pts.at(-1), P[5]);
  // the samples are uniform in u here (every span has the same length), so sample i sits at u = i / 192
  for (let i = 0; i < e.pts.length; i++) nearPt(e.pts[i], coxDeBoor(P, U, 3, i / 192), 1e-12, `sample ${i}`);
  // hand-computed joints: at u = 1/3 only N1..N3 are non-zero, with values 1/4, 7/12, 1/6 (the curve is symmetric about u = 1/2)
  nearPt(e.pts[64], [(1 / 4) * 1 + (7 / 12) * 3 + (1 / 6) * 4, (1 / 4) * 3 + (7 / 12) * 3 + (1 / 6) * 0], 1e-12, 'joint u = 1/3');
  nearPt(e.pts[64], [8 / 3, 5 / 2], 1e-12);
  nearPt(e.pts[128], [13 / 3, 0], 1e-12, 'joint u = 2/3');
});

test('SPLINE: rational quadratic quarter circle lies on the circle', () => {
  const w = Math.SQRT1_2;
  const r = readDXF(entitiesFile(ent('SPLINE', ...splineGroups([[1, 0], [1, 1], [0, 1]], [0, 0, 0, 1, 1, 1], 2, 12, [1, w, 1]))));
  const e = r.entities[0];
  assert.equal(e.pts.length, 65);
  for (const q of e.pts) near(Math.hypot(q[0], q[1]), 1, 1e-12, 'radius');
  assert.deepEqual(e.pts[0], [1, 0]);
  assert.deepEqual(e.pts.at(-1), [0, 1]);
  nearPt(e.pts[32], [Math.SQRT1_2, Math.SQRT1_2], 1e-12, 'mid point on the diagonal');
});

test('SPLINE: closed periodic spline is evaluated over its true domain and closes on itself', () => {
  const base = [[0, 0], [2, 0], [3, 2], [1, 3], [-1, 2]];
  const ctrl = [...base, ...base.slice(0, 3)];
  const knots = Array.from({ length: ctrl.length + 4 }, (_, i) => i);
  const r = readDXF(entitiesFile(ent('SPLINE', ...splineGroups(ctrl, knots, 3, 11))));
  const e = r.entities[0];
  assert.equal(e.closed, true);
  assert.equal(e.pts.length, 5 * 64, 'five spans, duplicated end point removed');
  // uniform cubic B-spline at the start of the domain: (P0 + 4*P1 + P2)/6 = (0+8+3)/6, (0+0+2)/6
  nearPt(e.pts[0], [11 / 6, 2 / 6], 1e-12);
});

test('SPLINE: missing or broken knot vector falls back to clamped-uniform with a warning', () => {
  const P = [[0, 0], [1, 2], [3, 2], [4, 0]];
  const none = readDXF(entitiesFile(ent('SPLINE', 8, 'S', 70, 8, 71, 3, ...P.flatMap(([x, y]) => [10, x, 20, y, 30, 0]))));
  const e = none.entities[0];
  assert.deepEqual(e.pts[0], [0, 0]);
  assert.deepEqual(e.pts.at(-1), [4, 0]);
  nearPt(e.pts[32], [2, 1.5], 1e-12, 'same Bezier as the proper clamped knot vector');
  assert.ok(none.warnings.some((w) => /knot vector/.test(w)));
  const bad = readDXF(entitiesFile(ent('SPLINE', ...splineGroups(P, [0, 0, 1, 0, 1, 1, 1, 1], 3, 8))));
  assert.ok(bad.warnings.some((w) => /knot vector/.test(w)));
  assert.equal(bad.entities.length, 1);
  const lowDeg = readDXF(entitiesFile(ent('SPLINE', ...splineGroups(P.slice(0, 2), [0, 0, 0, 0, 1, 1, 1, 1], 3, 8))));
  assert.deepEqual(lowDeg.entities[0].pts[0], [0, 0], 'degree is reduced when there are too few control points');
  assert.deepEqual(lowDeg.entities[0].pts.at(-1), [1, 2]);
});

test('SPLINE: fit points only -> CAD-style natural cubic through every fit point (ezdxf reference values)', () => {
  const fitSpline = (fit, extra = []) => entitiesFile(ent('SPLINE', 8, 'S', 70, 1064 & ~1024, 71, 3, ...extra, 74, fit.length, ...fit.flatMap(([x, y]) => [11, x, 21, y, 31, 0])));
  const fit = [[0, 0], [1, 1], [2, 0], [3, 1]];
  const r = readDXF(fitSpline(fit));
  const e = r.entities[0];
  for (const f of fit) assert.ok(e.pts.some((q) => Math.hypot(q[0] - f[0], q[1] - f[1]) < 1e-9), `passes through ${f}`);
  assert.deepEqual(e.pts[0], [0, 0]);
  assert.deepEqual(e.pts.at(-1), [3, 1]);
  // values from ezdxf.math.fit_points_to_cad_cv (chord parameterisation, C2, zero end curvature) at the interval mid-parameters
  nearPt(e.pts[32], [0.5, 0.75], 1e-9);
  nearPt(e.pts[96], [1.5, 0.5], 1e-9);
  nearPt(e.pts[160], [2.5, 0.25], 1e-9);
  assert.ok(r.warnings.some((w) => /fit points only/.test(w)));

  // with start/end tangents the end conditions are clamped to them
  const fit2 = [[0, 0], [2, 1], [4, 0], [6, 2], [8, 0]];
  const t = readDXF(fitSpline(fit2, [12, 0, 22, 1, 32, 0, 13, 1, 23, -1, 33, 0])).entities[0];
  nearPt(t.pts[32], [0.6767343409, 0.8593237709], 1e-9);
  nearPt(t.pts[96], [3.1163282954, 0.3804321288], 1e-9);
  nearPt(t.pts[160], [5.0146967012, 1.0003543756], 1e-9);
  nearPt(t.pts[224], [6.9970606598, 1.2999291249], 1e-9);
});

test('SPLINE: degenerate inputs are dropped with a warning, control points win over fit points', () => {
  const r = readDXF(entitiesFile(ent('SPLINE', 8, 'S', 70, 0), ent('SPLINE', 8, 'S', 70, 0, 74, 2, 11, 1, 21, 1, 11, 1, 21, 1)));
  assert.equal(r.entities.length, 0);
  assert.ok(r.warnings.some((w) => /without control or fit points/.test(w)));
  assert.ok(r.warnings.some((w) => /fit points coincide/.test(w)));
  const P = [[0, 0], [1, 2], [3, 2], [4, 0]];
  const both = readDXF(entitiesFile(ent('SPLINE', ...splineGroups(P, [0, 0, 0, 0, 1, 1, 1, 1], 3, 8), 11, 9, 21, 9, 31, 0, 11, 8, 21, 8, 31, 0))).entities[0];
  nearPt(both.pts[32], [2, 1.5], 1e-12, 'fit points are ignored when control points exist');
});

/** Largest distance from the true Bezier curve (sampled 4x finer than the polyline) to the polyline's own chords. */
function maxChordDeviation(pts, P) {
  const N = pts.length - 1;
  let worst = 0;
  for (let i = 0; i < N; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    const len2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
    for (const s of [0.25, 0.5, 0.75]) {
      const q = bez(P, (i + s) / N);
      const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / len2));
      worst = Math.max(worst, Math.hypot(q[0] - (a[0] + t * (b[0] - a[0])), q[1] - (a[1] + t * (b[1] - a[1]))));
    }
  }
  return worst;
}

test('SPLINE: sampling honours opts.splineSamples / opts.chordTol and refines until the chord tolerance holds', () => {
  const P = [[0, 0], [1, 2], [3, 2], [4, 0]];
  const text = entitiesFile(ent('SPLINE', ...splineGroups(P, [0, 0, 0, 0, 1, 1, 1, 1], 3, 8)));
  // a generous tolerance keeps exactly the requested minimum number of samples per span
  assert.equal(readDXF(text, { splineSamples: 16, chordTol: 1 }).entities[0].pts.length, 17);
  assert.equal(readDXF(text, { splineSamples: 5.4, chordTol: 1 }).entities[0].pts.length, 6, 'rounded to a whole number');
  // invalid values fall back to the defaults (64 samples per span)
  for (const bad of [1, 0, -5, NaN, 'abc', Infinity]) {
    assert.equal(readDXF(text, { splineSamples: bad }).entities[0].pts.length, 65, `splineSamples ${bad}`);
  }
  // a tight tolerance refines (doubling) and the polyline really is that close to the curve
  const fine = readDXF(text, { splineSamples: 16, chordTol: 1e-5 }).entities[0];
  assert.ok(fine.pts.length > 17 && (fine.pts.length - 1) % 16 === 0, `refined to ${fine.pts.length} points`);
  assert.ok(maxChordDeviation(fine.pts, P) <= 1e-5 + 1e-9, `deviation ${maxChordDeviation(fine.pts, P)}`);
  // a huge, strongly curved spline needs more than the default 64 samples to stay within the default 0.01 in
  const big = [[0, 0], [500, 1000], [1500, 1000], [2000, 0]];
  const dense = readDXF(entitiesFile(ent('SPLINE', ...splineGroups(big, [0, 0, 0, 0, 1, 1, 1, 1], 3, 8)))).entities[0];
  assert.ok(dense.pts.length > 65, `refined (${dense.pts.length} points)`);
  assert.ok(maxChordDeviation(dense.pts, big) <= 0.01 + 1e-9, `deviation ${maxChordDeviation(dense.pts, big)}`);
  // the tolerance is in inches: the same drawing in mm (INSUNITS 4) is refined to the same inch tolerance
  const mm = readDXF(withHeader(4, entitiesFile(ent('SPLINE', ...splineGroups(big.map(([x, y]) => [x * 25.4, y * 25.4]), [0, 0, 0, 0, 1, 1, 1, 1], 3, 8))))).entities[0];
  assert.ok(maxChordDeviation(mm.pts, big) <= 0.01 + 1e-9, `mm deviation ${maxChordDeviation(mm.pts, big)}`);
});

// ───────────────────────────── reader: ELLIPSE ─────────────────────────────

/** value of the ellipse equation u^2 + v^2 for point q (should be exactly 1 on the curve) */
function ellipseEq(q, c, major, ratio) {
  const a = Math.hypot(major[0], major[1]);
  const ux = major[0] / a;
  const uy = major[1] / a;
  const dx = q[0] - c[0];
  const dy = q[1] - c[1];
  const u = (dx * ux + dy * uy) / a;
  const v = (-dx * uy + dy * ux) / (a * ratio);
  return u * u + v * v;
}

test('ELLIPSE full: closed polyline, >= 64 samples, every point satisfies the ellipse equation', () => {
  const c = [5, 3];
  const major = [2, 1.5];
  const ratio = 0.6;
  const r = readDXF(entitiesFile(ent('ELLIPSE', 8, 'E', 10, c[0], 20, c[1], 30, 0, 11, major[0], 21, major[1], 31, 0, 210, 0, 220, 0, 230, 1, 40, ratio, 41, 0, 42, TAU)));
  assert.equal(r.entities.length, 1);
  const e = r.entities[0];
  assert.equal(e.type, 'polyline');
  assert.equal(e.layer, 'E');
  assert.equal(e.closed, true);
  assert.ok(e.pts.length >= 64, `sample count ${e.pts.length}`);
  assert.equal(e.bulges.length, e.pts.length);
  for (const q of e.pts) near(ellipseEq(q, c, major, ratio), 1, 1e-6, 'ellipse equation');
  nearPt(e.pts[0], [c[0] + major[0], c[1] + major[1]], 1e-12, 'first sample is the major-axis end');
  assert.notDeepEqual(e.pts[0], e.pts.at(-1), 'closed polyline does not repeat its first point');
  // chord sagitta is within the default 0.01 in tolerance
  let worst = 0;
  for (let i = 0; i < e.pts.length; i++) {
    const a = e.pts[i];
    const b = e.pts[(i + 1) % e.pts.length];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    worst = Math.max(worst, Math.abs(ellipseEq(mid, c, major, ratio) - 1));
  }
  assert.ok(worst < 0.01, `midpoints stay near the curve (${worst})`);
  // default parameters (no 41/42) mean a full ellipse too
  const dflt = readDXF(entitiesFile(ent('ELLIPSE', 8, 'E', 10, 0, 20, 0, 11, 3, 21, 0, 40, 0.5))).entities[0];
  assert.equal(dflt.closed, true);
  assert.ok(dflt.pts.length >= 64);
  for (const q of dflt.pts) near(ellipseEq(q, [0, 0], [3, 0], 0.5), 1, 1e-9);
});

test('ELLIPSE: partial arcs are open, end points exact, -Z extrusion reverses the sweep direction', () => {
  const part = (extra = []) => entitiesFile(ent('ELLIPSE', 8, 'E', 10, 5, 20, 3, 30, 0, 11, 2, 21, 1.5, 31, 0, ...extra, 40, 0.6, 41, 0, 42, Math.PI / 2));
  const e = readDXF(part()).entities[0];
  assert.equal(e.closed, false);
  assert.ok(e.pts.length >= 17);
  nearPt(e.pts[0], [7, 4.5], 1e-12);
  // major unit (0.8, 0.6); minor semi-axis = 0.6 * 2.5 = 1.5 along (-0.6, 0.8)
  nearPt(e.pts.at(-1), [5 - 0.9, 3 + 1.2], 1e-12);
  const flipped = readDXF(part([210, 0, 220, 0, 230, -1])).entities[0];
  nearPt(flipped.pts[0], [7, 4.5], 1e-12);
  nearPt(flipped.pts.at(-1), [5 + 0.9, 3 - 1.2], 1e-12, 'mirrored plane: parameter runs the other way');
  // end parameter below the start wraps by 2PI
  const wrap = readDXF(entitiesFile(ent('ELLIPSE', 8, 'E', 10, 0, 20, 0, 11, 1, 21, 0, 40, 1, 41, 5, 42, 1))).entities[0];
  assert.equal(wrap.closed, false);
  nearPt(wrap.pts[0], [Math.cos(5), Math.sin(5)], 1e-12);
  nearPt(wrap.pts.at(-1), [Math.cos(1), Math.sin(1)], 1e-12);
  // tilted plane / degenerate ellipses are rejected with a warning
  const bad = readDXF(entitiesFile(ent('ELLIPSE', 8, 'E', 10, 0, 20, 0, 11, 1, 21, 0, 40, 1, 210, 0, 220, 1, 230, 0), ent('ELLIPSE', 8, 'E', 10, 0, 20, 0, 11, 0, 21, 0, 40, 1)));
  assert.equal(bad.entities.length, 0);
  assert.equal(bad.warnings.filter((w) => /ELLIPSE/.test(w)).length, 2);
});

test('ELLIPSE: an end parameter that is 2*PI rounded to 6 digits still closes; ratio above 1 stays within the chord tolerance', () => {
  // real files (other CAD programs) write 6.283185 for 2*PI: the ellipse is full, not an open arc with a 1e-5 gap
  const rounded = readDXF(entitiesFile(ent('ELLIPSE', 8, 'E', 10, 3, 20, 4, 11, 2, 21, 0, 40, 0.5, 41, 0, 42, 6.283185))).entities[0];
  assert.equal(rounded.closed, true);
  assert.ok(rounded.pts.length >= 64);
  nearPt(rounded.pts[0], [5, 4], 1e-12);
  for (const q of rounded.pts) near(ellipseEq(q, [3, 4], [2, 0], 0.5), 1, 1e-9);
  // a genuine arc of 359.9 degrees is still an open arc
  const almost = readDXF(entitiesFile(ent('ELLIPSE', 8, 'E', 10, 0, 20, 0, 11, 2, 21, 0, 40, 0.5, 41, 0, 42, 359.9 * DEG))).entities[0];
  assert.equal(almost.closed, false);
  // out-of-spec ratio > 1 (the minor axis is the longer one) is taken literally; sampling follows the longer axis
  const c = [10, 10];
  const major = [10, 10];
  const ratio = 1.986299;
  const odd = readDXF(entitiesFile(ent('ELLIPSE', 8, 'E', 10, c[0], 20, c[1], 11, major[0], 21, major[1], 40, ratio, 41, 0, 42, TAU))).entities[0];
  assert.equal(odd.closed, true);
  const a = Math.hypot(...major);
  const unit = [major[0] / a, major[1] / a];
  const minor = [-unit[1] * ratio * a, unit[0] * ratio * a];
  const at = (t) => [c[0] + Math.cos(t) * major[0] + Math.sin(t) * minor[0], c[1] + Math.cos(t) * major[1] + Math.sin(t) * minor[1]];
  const n = odd.pts.length;
  let sag = 0;
  for (let i = 0; i < n; i++) {
    nearPt(odd.pts[i], at((TAU * i) / n), 1e-9, `vertex ${i} lies at its parameter`);
    const [p, q] = [odd.pts[i], odd.pts[(i + 1) % n]];
    for (let k = 1; k < 10; k++) {
      const x = at((TAU * (i + k / 10)) / n);
      const len2 = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2;
      const t = Math.max(0, Math.min(1, ((x[0] - p[0]) * (q[0] - p[0]) + (x[1] - p[1]) * (q[1] - p[1])) / len2));
      sag = Math.max(sag, Math.hypot(x[0] - p[0] - t * (q[0] - p[0]), x[1] - p[1] - t * (q[1] - p[1])));
    }
  }
  assert.ok(sag <= 0.01 + 1e-9, `chord deviation ${sag} exceeds the 0.01 in tolerance`);
});

// ───────────────────────────── reader: INSERT / BLOCKS ─────────────────────────────

const block = (name, base, ...ents) => ent('BLOCK', 8, '0', 2, name, 70, 0, 10, base[0], 20, base[1], 30, 0, 3, name) + ents.join('') + ent('ENDBLK', 8, '0');
const withBlocks = (blocks, entities) => dxf(0, 'SECTION', 2, 'BLOCKS') + blocks.join('') + dxf(0, 'ENDSEC') + dxf(0, 'SECTION', 2, 'ENTITIES') + entities.join('') + dxf(0, 'ENDSEC', 0, 'EOF');

test('INSERT with rotation 90 and scale 2 (hand-computed)', () => {
  const b = block(
    'B', [0, 0],
    ent('LINE', 8, '0', 10, 0, 20, 0, 11, 1, 21, 0),
    ent('CIRCLE', 8, 'HOLES', 10, 1, 20, 1, 40, 0.5),
    ent('ARC', 8, '0', 10, 0, 20, 0, 40, 1, 50, 0, 51, 90),
    ent('POINT', 8, '0', 10, 1, 20, 0),
    ent('TEXT', 8, '0', 10, 1, 20, 0, 40, 0.25, 1, 'tag', 50, 10),
  );
  const r = readDXF(withBlocks([b], [ent('INSERT', 8, 'PART', 2, 'B', 10, 10, 20, 20, 41, 2, 42, 2, 43, 2, 50, 90)]));
  assert.equal(r.entities.length, 5);
  const [line, circle, arc, point, text] = r.entities;
  // line (0,0)-(1,0) -> scale 2 -> (0,0)-(2,0) -> rotate 90 -> (0,0)-(0,2) -> +(10,20)
  assert.equal(line.type, 'line');
  nearPt(line.a, [10, 20], 1e-12);
  nearPt(line.b, [10, 22], 1e-12);
  assert.equal(line.layer, 'PART', 'layer-0 entities inherit the INSERT layer');
  // circle centre (1,1) -> (2,2) -> (-2,2) -> (8,22), radius 1
  assert.equal(circle.type, 'circle');
  nearPt(circle.c, [8, 22], 1e-12);
  near(circle.r, 1, 1e-12);
  assert.equal(circle.layer, 'HOLES', 'entities on other layers keep their layer');
  // arc centre (0,0) -> (10,20), radius 2, angles +90 deg
  assert.equal(arc.type, 'arc');
  nearPt(arc.c, [10, 20], 1e-12);
  near(arc.r, 2, 1e-12);
  near(arc.a0, Math.PI / 2, 1e-12);
  near(arc.a1, Math.PI, 1e-12);
  assert.equal(arc.layer, 'PART');
  nearPt(point.p, [10, 22], 1e-12);
  nearPt(text.p, [10, 22], 1e-12);
  near(text.h, 0.5, 1e-12);
  near(text.rot, (10 + 90) * DEG, 1e-12);
  assert.deepEqual(r.warnings, ['No usable $INSUNITS in file; assuming in']);
});

test('INSERT: block base point, defaults (no scale/rotation), case-insensitive block names', () => {
  const b = block('Plate', [5, 5], ent('LINE', 8, '0', 10, 5, 20, 5, 11, 6, 21, 5));
  const r = readDXF(withBlocks([b], [ent('INSERT', 8, '0', 2, 'PLATE', 10, 0, 20, 0), ent('INSERT', 8, '0', 2, 'plate', 10, 3, 20, 4)]));
  assert.equal(r.entities.length, 2);
  assert.deepEqual([r.entities[0].a, r.entities[0].b], [[0, 0], [1, 0]]);
  assert.deepEqual([r.entities[1].a, r.entities[1].b], [[3, 4], [4, 4]]);
});

test('INSERT: nested blocks compose their transforms', () => {
  const inner = block('B', [0, 0], ent('CIRCLE', 8, '0', 10, 0, 20, 0, 40, 0.25));
  const outer = block('A', [0, 0], ent('LINE', 8, '0', 10, 0, 20, 0, 11, 1, 21, 0), ent('INSERT', 8, '0', 2, 'B', 10, 2, 20, 0));
  const r = readDXF(withBlocks([inner, outer], [ent('INSERT', 8, 'TOP', 2, 'A', 10, 10, 20, 10, 41, 2, 42, 2, 50, 90)]));
  assert.equal(r.entities.length, 2);
  const circle = r.entities.find((e) => e.type === 'circle');
  // (0,0) in B -> (2,0) in A -> x2 -> (4,0) -> rot 90 -> (0,4) -> +(10,10)
  nearPt(circle.c, [10, 14], 1e-12);
  near(circle.r, 0.5, 1e-12);
  assert.equal(circle.layer, 'TOP', 'layer 0 propagates through nested inserts');
});

test('INSERT: negative scale mirrors arcs (centre, angles and direction)', () => {
  const b = block('B', [0, 0], ent('ARC', 8, '0', 10, 1, 20, 0, 40, 1, 50, 0, 51, 90), ent('LWPOLYLINE', 8, '0', 90, 3, 70, 0, 10, 0, 20, 0, 42, 0.5, 10, 2, 20, 0, 10, 2, 20, 2));
  const r = readDXF(withBlocks([b], [ent('INSERT', 8, '0', 2, 'B', 10, 0, 20, 0, 41, -1, 42, 1)]));
  const arc = r.entities[0];
  nearPt(arc.c, [-1, 0], 1e-12);
  // original arc runs (2,0) -> (1,1); mirrored it runs (-2,0) -> (-1,1), still counter-clockwise from a0 to a1
  nearPt(arcPoint(arc, arc.a0), [-1, 1], 1e-12, 'a0 is the mirrored end point');
  nearPt(arcPoint(arc, arc.a1), [-2, 0], 1e-12, 'a1 is the mirrored start point');
  near(sweepOf(arc.a0, arc.a1), Math.PI / 2, 1e-12);
  const poly = r.entities[1];
  assert.deepEqual(poly.pts, [[0, 0], [-2, 0], [-2, 2]]);
  assert.deepEqual(poly.bulges, [-0.5, 0, 0], 'a mirror reverses the arc direction, so bulges change sign');
});

test('INSERT: non-uniform scale turns circles and bulges into sampled polylines', () => {
  const b = block('B', [0, 0], ent('CIRCLE', 8, '0', 10, 0, 20, 0, 40, 1), ent('LWPOLYLINE', 8, '0', 90, 2, 70, 0, 10, 1, 20, 0, 42, 1, 10, -1, 20, 0));
  const r = readDXF(withBlocks([b], [ent('INSERT', 8, '0', 2, 'B', 10, 0, 20, 0, 41, 2, 42, 1)]));
  const [ell, half] = r.entities;
  assert.equal(ell.type, 'polyline');
  assert.equal(ell.closed, true);
  assert.ok(ell.pts.length >= 64);
  for (const q of ell.pts) near((q[0] / 2) ** 2 + q[1] ** 2, 1, 1e-9, 'ellipse a=2, b=1');
  assert.equal(half.type, 'polyline');
  assert.equal(half.closed, false);
  assert.ok(half.pts.length > 16);
  for (const q of half.pts) near((q[0] / 2) ** 2 + q[1] ** 2, 1, 1e-9, 'stretched semicircle');
  assert.deepEqual(half.pts[0], [2, 0]);
  nearPt(half.pts.at(-1), [-2, 0], 1e-12);
  assert.ok(half.bulges.every((x) => x === 0));
});

test('INSERT arrays (rows/columns) offset along the rotated axes', () => {
  const b = block('P', [0, 0], ent('POINT', 8, '0', 10, 0, 20, 0));
  const plain = readDXF(withBlocks([b], [ent('INSERT', 8, '0', 2, 'P', 10, 1, 20, 2, 70, 3, 71, 2, 44, 5, 45, 7)]));
  assert.deepEqual(plain.entities.map((e) => e.p), [[1, 2], [6, 2], [11, 2], [1, 9], [6, 9], [11, 9]]);
  const rot = readDXF(withBlocks([b], [ent('INSERT', 8, '0', 2, 'P', 10, 0, 20, 0, 50, 90, 70, 2, 71, 2, 44, 5, 45, 7)]));
  const pts = rot.entities.map((e) => e.p).map(([x, y]) => [Math.round(x * 1e9) / 1e9, Math.round(y * 1e9) / 1e9]);
  assert.deepEqual(pts, [[0, 0], [0, 5], [-7, 0], [-7, 5]]);
});

test('INSERT: undefined and recursive blocks are reported, never loop; model/paper space bodies are ignored', () => {
  const a = block('A', [0, 0], ent('LINE', 8, '0', 10, 0, 20, 0, 11, 1, 21, 0), ent('INSERT', 8, '0', 2, 'B', 10, 0, 20, 0));
  const b = block('B', [0, 0], ent('POINT', 8, '0', 10, 0, 20, 0), ent('INSERT', 8, '0', 2, 'A', 10, 0, 20, 0));
  const self = block('SELF', [0, 0], ent('INSERT', 8, '0', 2, 'SELF', 10, 0, 20, 0));
  const ms = block('*Model_Space', [0, 0], ent('LINE', 8, '0', 10, 0, 20, 0, 11, 9, 21, 9));
  const ps = block('*Paper_Space', [0, 0], ent('LINE', 8, '0', 10, 0, 20, 0, 11, 8, 21, 8));
  const r = readDXF(withBlocks([a, b, self, ms, ps], [ent('INSERT', 8, '0', 2, 'A', 10, 0, 20, 0), ent('INSERT', 8, '0', 2, 'SELF', 10, 0, 20, 0), ent('INSERT', 8, '0', 2, 'NOPE', 10, 0, 20, 0), ent('INSERT', 8, '0', 2, '*Model_Space', 10, 0, 20, 0)]));
  assert.deepEqual(r.entities.map((e) => e.type), ['line', 'point'], 'one expansion of A and B, then the cycle is cut');
  assert.ok(r.warnings.some((w) => /recursive/.test(w)));
  assert.ok(r.warnings.some((w) => /undefined block "NOPE"/.test(w)));
  assert.ok(!r.entities.some((e) => e.type === 'line' && (e.b[0] === 9 || e.b[0] === 8)), 'space blocks never leak geometry');
});

test('INSERT followed by ATTRIB/SEQEND does not disturb the entities after it', () => {
  const b = block('B', [0, 0], ent('POINT', 8, '0', 10, 0, 20, 0));
  const r = readDXF(withBlocks([b], [ent('INSERT', 8, '0', 2, 'B', 66, 1, 10, 1, 20, 1), ent('ATTRIB', 8, '0', 10, 1, 20, 1, 40, 1, 1, 'X', 2, 'TAG'), ent('SEQEND', 8, '0'), ent('LINE', 8, '0', 10, 0, 20, 0, 11, 2, 21, 2)]));
  assert.deepEqual(r.entities.map((e) => e.type), ['point', 'line']);
  assert.deepEqual(r.warnings, ['No usable $INSUNITS in file; assuming in']);
});

// ───────────────────────────── reader: OCS / extrusion ─────────────────────────────

test('mirrored entities (extrusion -Z) are flipped into world coordinates', () => {
  const r = readDXF(
    entitiesFile(
      ent('ARC', 8, 'M', 10, 5, 20, 5, 40, 2, 50, 20, 51, 100, 210, 0, 220, 0, 230, -1),
      ent('CIRCLE', 8, 'M', 10, 7, 20, 3, 40, 1.5, 230, -1),
      ent('LWPOLYLINE', 8, 'M', 90, 3, 70, 0, 10, 0, 20, 0, 42, 0.5, 10, 2, 20, 0, 10, 2, 20, 2, 210, 0, 220, 0, 230, -1),
      ent('POLYLINE', 8, 'M', 66, 1, 70, 0, 230, -1) + ent('VERTEX', 8, 'M', 10, 1, 20, 1, 42, 1) + ent('VERTEX', 8, 'M', 10, 3, 20, 1) + ent('SEQEND', 8, 'M'),
      ent('TEXT', 8, 'M', 10, 4, 20, 2, 40, 1, 1, 'mirror', 50, 30, 230, -1),
    ),
  );
  const [arc, circle, lw, pl, text] = r.entities;
  nearPt(arc.c, [-5, 5], 1e-12);
  // OCS arc 20..100 deg about (5,5): start (5+2cos20, ..) -> world x flips; the world arc runs CCW from the old end to the old start
  nearPt(arcPoint(arc, arc.a0), [-(5 + 2 * Math.cos(100 * DEG)), 5 + 2 * Math.sin(100 * DEG)], 1e-12, 'a0');
  nearPt(arcPoint(arc, arc.a1), [-(5 + 2 * Math.cos(20 * DEG)), 5 + 2 * Math.sin(20 * DEG)], 1e-12, 'a1');
  near(sweepOf(arc.a0, arc.a1), 80 * DEG, 1e-12);
  nearPt(circle.c, [-7, 3], 1e-12);
  assert.deepEqual(lw.pts, [[0, 0], [-2, 0], [-2, 2]]);
  assert.deepEqual(lw.bulges, [-0.5, 0, 0]);
  assert.deepEqual(pl.pts, [[-1, 1], [-3, 1]]);
  assert.deepEqual(pl.bulges, [-1, 0]);
  nearPt(text.p, [-4, 2], 1e-12);
  near(text.rot, Math.PI - 30 * DEG, 1e-12);
});

test('entities in a tilted plane cannot be flattened and are reported', () => {
  const r = readDXF(entitiesFile(ent('CIRCLE', 8, '0', 10, 0, 20, 0, 40, 1, 210, 0, 220, 1, 230, 0), ent('LINE', 8, '0', 10, 0, 20, 0, 11, 1, 21, 1)));
  assert.deepEqual(r.entities.map((e) => e.type), ['line']);
  assert.ok(r.warnings.some((w) => /CIRCLE in a tilted plane/.test(w)));
});

// ───────────────────────────── reader: units, layers, text, robustness ─────────────────────────────

test('units: $INSUNITS selects the conversion factor', () => {
  const body = entitiesFile(ent('LINE', 8, '0', 10, 0, 20, 0, 11, 25.4, 21, 0));
  const table = [[1, 'in', 1], [2, 'ft', 12], [4, 'mm', 1 / 25.4], [5, 'cm', 1 / 2.54], [6, 'm', 1 / 0.0254], [9, 'mil', 0.001], [10, 'yd', 36]];
  for (const [code, name, k] of table) {
    const r = readDXF(withHeader(code, body));
    assert.equal(r.units, name, `INSUNITS ${code}`);
    assert.equal(r.scaleToInches, k);
    near(r.entities[0].b[0], 25.4 * k, 1e-9, `INSUNITS ${code} coordinate`);
    assert.deepEqual(r.warnings, []);
  }
  const mm = readDXF(withHeader(4, body));
  near(mm.entities[0].b[0], 1, 1e-12, '25.4 mm is one inch');
});

test('units: missing or zero $INSUNITS -> unknown, assumeUnits / forceUnits override', () => {
  const body = entitiesFile(ent('LINE', 8, '0', 10, 0, 20, 0, 11, 25.4, 21, 0), ent('TEXT', 8, '0', 10, 0, 20, 0, 40, 2.54, 1, 'x'));
  for (const text of [body, withHeader(0, body)]) {
    const r = readDXF(text);
    assert.equal(r.units, 'unknown');
    assert.equal(r.scaleToInches, 1);
    assert.deepEqual(r.warnings, ['No usable $INSUNITS in file; assuming in']);
    assert.equal(r.entities[0].b[0], 25.4);
    const mm = readDXF(text, { assumeUnits: 'mm' });
    assert.equal(mm.units, 'unknown', 'the file does not declare units');
    assert.equal(mm.scaleToInches, 1 / 25.4);
    near(mm.entities[0].b[0], 1, 1e-12);
    near(mm.entities[1].h, 0.1, 1e-12, 'text height is a length too');
    assert.deepEqual(mm.warnings, ['No usable $INSUNITS in file; assuming mm']);
    assert.equal(readDXF(text, { assumeUnits: 'bogus' }).scaleToInches, 1);
  }
  const declared = withHeader(1, body);
  assert.equal(readDXF(declared, { assumeUnits: 'mm' }).scaleToInches, 1, 'assumeUnits never overrides a declared unit');
  const forced = readDXF(declared, { forceUnits: 'mm' });
  assert.equal(forced.units, 'mm');
  assert.equal(forced.scaleToInches, 1 / 25.4);
  assert.deepEqual(forced.warnings, []);
});

test('units apply to arcs, polylines, splines and ellipses but never to angles or bulges', () => {
  const r = readDXF(withHeader(4, entitiesFile(
    ent('ARC', 8, '0', 10, 25.4, 20, 50.8, 40, 12.7, 50, 10, 51, 80),
    ent('LWPOLYLINE', 8, '0', 90, 2, 70, 0, 10, 0, 20, 0, 42, 0.75, 10, 25.4, 20, 25.4),
    ent('ELLIPSE', 8, '0', 10, 0, 20, 0, 11, 254, 21, 0, 40, 0.5),
  )));
  const [arc, poly, ell] = r.entities;
  nearPt(arc.c, [1, 2], 1e-12);
  near(arc.r, 0.5, 1e-12);
  near(arc.a0, 10 * DEG, 1e-12);
  near(arc.a1, 80 * DEG, 1e-12);
  assert.deepEqual(poly.pts, [[0, 0], [1, 1]]);
  assert.equal(poly.bulges[0], 0.75);
  nearPt(ell.pts[0], [10, 0], 1e-12);
  assert.ok(ell.pts.every((q) => Math.abs(ellipseEq(q, [0, 0], [10, 0], 0.5) - 1) < 1e-9));
});

test('LAYER table: names, colors, flags; entity layers match the table case-insensitively', () => {
  const tables = dxf(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, 3,
    0, 'LAYER', 2, 'Cut', 70, 0, 62, 1, 6, 'CONTINUOUS',
    0, 'LAYER', 2, 'HIDDEN', 70, 5, 62, -3, 6, 'DASHED',
    0, 'LAYER', 2, 'Empty', 70, 0, 62, 7, 6, 'CONTINUOUS',
    0, 'ENDTAB', 0, 'ENDSEC');
  const r = readDXF(tables + entitiesFile(ent('LINE', 8, 'CUT', 10, 0, 20, 0, 11, 1, 21, 0), ent('POINT', 8, 'cut', 10, 0, 20, 0), ent('POINT', 8, 'Newlayer', 10, 0, 20, 0)));
  assert.deepEqual(r.layers, ['Cut', 'HIDDEN', 'Empty', 'Newlayer']);
  assert.deepEqual(r.entities.map((e) => e.layer), ['Cut', 'Cut', 'Newlayer']);
  assert.deepEqual(r.layerInfo.Cut, { color: 1, linetype: 'CONTINUOUS', off: false, frozen: false, locked: false });
  assert.deepEqual(r.layerInfo.HIDDEN, { color: 3, linetype: 'DASHED', off: true, frozen: true, locked: true });
  assert.deepEqual(r.layerInfo.Newlayer, { color: 7, linetype: 'CONTINUOUS', off: false, frozen: false, locked: false });
});

test('TEXT / MTEXT: content, anchor, height; special codes and MTEXT formatting are decoded', () => {
  const r = readDXF(entitiesFile(
    ent('TEXT', 8, 'T', 10, 1, 20, 2, 40, 0.25, 1, 'SIZE 45%%d %%p0.5 \\U+00C9 %%%'),
    ent('TEXT', 8, 'T', 10, 0, 20, 0, 40, 0.5, 1, 'centred', 50, 90, 72, 1, 11, 3, 21, 4),
    ent('TEXT', 8, 'T', 10, 0, 20, 0, 40, 0.5, 1, 'right', 72, 2, 73, 2, 11, 7, 21, 8),
    ent('TEXT', 8, 'T', 10, 1, 20, 1, 40, 0.5, 1, 'fit', 72, 5, 11, 9, 21, 9),
    ent('MTEXT', 8, 'T', 10, 2, 20, 3, 40, 0.2, 71, 5, 3, '{\\fArial|b0|i0;Hello} ', 1, 'wor\\Pld \\S1/2; \\C1;red\\L underline\\l \\\\ \\{x\\}'),
    ent('MTEXT', 8, 'T', 10, 0, 20, 0, 40, 0.2, 71, 3, 11, 0, 21, 1, 1, 'up'),
    ent('TEXT', 8, 'T', 10, 0, 20, 0, 40, 1, 1, ''),
  ));
  assert.equal(r.entities.length, 6, 'empty text is dropped');
  const [t1, t2, t3, t4, m1, m2] = r.entities;
  assert.equal(t1.text, 'SIZE 45\u00b0 \u00b10.5 \u00c9 %');
  assert.deepEqual(t1.p, [1, 2]);
  assert.equal(t1.h, 0.25);
  assert.equal(t1.align, 'left');
  assert.deepEqual(t2.p, [3, 4], 'justified text is anchored at the alignment point');
  assert.equal(t2.align, 'center');
  near(t2.rot, Math.PI / 2, 1e-12);
  assert.deepEqual(t3.p, [7, 8]);
  assert.equal(t3.align, 'right');
  assert.deepEqual(t4.p, [1, 1], 'aligned/fit text keeps its first point');
  assert.equal(m1.text, 'Hello wor\nld 1/2 red underline \\ {x}');
  assert.deepEqual(m1.p, [2, 3]);
  assert.equal(m1.align, 'center');
  assert.equal(m1.h, 0.2);
  assert.equal(m2.align, 'right');
  near(m2.rot, Math.PI / 2, 1e-12, 'MTEXT direction vector gives the rotation');
});

test('POINT, paper-space and invisible entities, unsupported types are counted in warnings', () => {
  const r = readDXF(entitiesFile(
    ent('POINT', 8, 'P', 10, 3, 20, 4),
    ent('LINE', 8, 'P', 67, 1, 10, 0, 20, 0, 11, 1, 21, 1),
    ent('LINE', 8, 'P', 60, 1, 10, 0, 20, 0, 11, 2, 21, 2),
    ent('DIMENSION', 8, 'P', 2, '*D1'), ent('DIMENSION', 8, 'P', 2, '*D2'),
    ent('HATCH', 8, 'P'),
    ent('CIRCLE', 8, 'P', 10, 0, 20, 0, 40, 0),
  ));
  assert.deepEqual(r.entities.map((e) => e.type), ['point']);
  assert.deepEqual(r.entities[0].p, [3, 4]);
  assert.ok(r.warnings.includes('ignored DIMENSION (x2)'));
  assert.ok(r.warnings.includes('ignored HATCH'));
  assert.ok(r.warnings.includes('ignored paper-space LINE'));
  assert.ok(r.warnings.includes('ignored invisible LINE'));
  assert.ok(r.warnings.includes('ignored arc/circle with non-positive radius'));
});

test('ARC: wrap-around, full sweep as circle, degenerate arcs dropped', () => {
  const r = readDXF(entitiesFile(
    ent('ARC', 8, '0', 10, 0, 20, 0, 40, 1, 50, 270, 51, 90), // wraps through 0
    ent('ARC', 8, '0', 10, 0, 20, 0, 40, 1, 50, 0, 51, 360), // full sweep
    ent('ARC', 8, '0', 10, 0, 20, 0, 40, 1, 50, -90, 51, 270), // same angle written differently: full circle too
    ent('ARC', 8, '0', 10, 0, 20, 0, 40, 1, 50, 45, 51, 45), // identical angles: zero length
    ent('ARC', 8, '0', 10, 0, 20, 0, 40, 1, 50, -30, 51, 400), // out-of-range angles are taken modulo 360
  ));
  assert.deepEqual(r.entities.map((e) => e.type), ['arc', 'circle', 'circle', 'arc']);
  const [wrap, , , odd] = r.entities;
  near(wrap.a0, 1.5 * Math.PI, 1e-12);
  near(wrap.a1, 0.5 * Math.PI, 1e-12);
  near(sweepOf(wrap.a0, wrap.a1), Math.PI, 1e-12);
  assert.ok(odd.a0 >= 0 && odd.a0 < TAU && odd.a1 >= 0 && odd.a1 < TAU, 'angles are normalised');
  near(odd.a0, 330 * DEG, 1e-12);
  near(odd.a1, 40 * DEG, 1e-12);
  assert.ok(r.warnings.includes('ignored zero-length arc'));
});

test('ARC: sweeps that fall short of a full turn only by rounding are circles, real arcs stay arcs', () => {
  const arc = (s, e) => ent('ARC', 8, '0', 10, 0, 20, 0, 40, 1, 50, s, 51, e);
  const r = readDXF(entitiesFile(
    arc(0, 359.9999999), // 6-7 digit rounding of 360
    arc(10, 369.9995), // 5e-4 degrees short of a full turn (< 1e-5 rad)
    arc(0, 359.99), // 0.01 degrees short: a real arc with a tiny gap
    arc(10, 10.0003), // tiny but real arc, must not turn into a circle
    arc(0, 720), // two full turns
  ));
  assert.deepEqual(r.entities.map((e) => e.type), ['circle', 'circle', 'arc', 'arc', 'circle']);
  near(sweepOf(r.entities[2].a0, r.entities[2].a1), 359.99 * DEG, 1e-9);
  near(sweepOf(r.entities[3].a0, r.entities[3].a1), 0.0003 * DEG, 1e-12);
});

test('robustness: whitespace, lowercase, missing sections/terminators, junk and empty input never throw', () => {
  // no SECTION wrapper at all: a bare entity list
  const bare = readDXF(dxf(0, 'LINE', 8, 'A', 10, 0, 20, 0, 11, 3, 21, 4, 0, 'CIRCLE', 8, 'A', 10, 1, 20, 1, 40, 2, 0, 'EOF', 0, ''));
  assert.deepEqual(bare.entities.map((e) => e.type), ['line', 'circle']);
  assert.ok(bare.warnings.some((w) => /no SECTION/.test(w)));
  assert.ok(!bare.warnings.some((w) => /EOF/.test(w)));
  // truncated: no ENDSEC, no EOF, and the last group code has no value line
  const cut = readDXF('0\nSECTION\n2\nENTITIES\n0\nLINE\n8\nA\n10\n0\n20\n0\n11\n1\n21\n1\n0\nCIRCLE\n8\nA\n10\n1\n20\n1\n40\n2\n62');
  assert.deepEqual(cut.entities.map((e) => e.type), ['line', 'circle']);
  assert.equal(cut.entities[1].r, 2);
  // blank lines at the end, leading BOM, tabs and spaces around values
  const messy = readDXF('\uFEFF\n\n' + ['0', 'SECTION', '2', 'ENTITIES', '0', 'LINE', '8', '\tA\t', '10', ' 1.5 ', '20', '\t2', '11', '3', '21', '4', '0', 'ENDSEC', '0', 'EOF', '', '', ''].join('\n'));
  assert.deepEqual(messy.entities[0].a, [1.5, 2]);
  assert.equal(messy.entities[0].layer, 'A');
  // a section without ENDSEC followed by another SECTION
  const noEnd = readDXF(dxf(0, 'SECTION', 2, 'ENTITIES', 0, 'LINE', 8, '0', 10, 0, 20, 0, 11, 1, 21, 1) + dxf(0, 'SECTION', 2, 'OBJECTS', 0, 'DICTIONARY', 5, 'A', 0, 'ENDSEC', 0, 'EOF'));
  assert.equal(noEnd.entities.length, 1);
  // non-numeric group codes are skipped with a warning
  const junk = readDXF('0\nSECTION\n2\nENTITIES\nthis is not DXF\n0\nLINE\n8\n0\n10\n0\n20\n0\n11\n5\n21\n5\n0\nENDSEC\n0\nEOF\n');
  assert.equal(junk.entities.length, 1);
  assert.ok(junk.warnings.some((w) => /malformed/.test(w)));
  // non-numeric coordinates fall back to 0 instead of NaN
  const nan = readDXF(entitiesFile(ent('LINE', 8, '0', 10, 'abc', 20, '', 11, '1e1', 21, '1D1')));
  assert.deepEqual([nan.entities[0].a, nan.entities[0].b], [[0, 0], [10, 10]]);
  // completely empty / garbage / binary input
  for (const text of ['', '   \n  \n', 'hello world', '\u0000\u0001\u0002']) {
    const r = readDXF(text);
    assert.deepEqual(r.entities, []);
    assert.deepEqual(r.layers, []);
    assert.ok(r.warnings.length > 0 || text.trim() === '', `warns about unreadable input: ${JSON.stringify(text)}`);
  }
  const bin = readDXF('AutoCAD Binary DXF\r\n\u001a\u0000junk');
  assert.deepEqual(bin.entities, []);
  assert.ok(bin.warnings.some((w) => /Binary DXF/.test(w)));
});

test('hardening: absurd or non-finite numbers never hang the reader or leak NaN/Infinity/-0 into the result', () => {
  // an ELLIPSE end parameter of -1e308 once sent the wrap-around loop spinning forever
  const ell = readDXF(entitiesFile(ent('ELLIPSE', 8, 'E', 10, 0, 20, 0, 11, 2, 21, 0, 40, 0.5, 41, 1, 42, -1e308)));
  assert.equal(ell.entities.length, 1);
  for (const q of ell.entities[0].pts) near(ellipseEq(q, [0, 0], [2, 0], 0.5), 1, 1e-6, 'still on the ellipse');
  // 1e999 parses to Infinity: such coordinates fall back to 0 like any other unreadable number
  const lw = readDXF(entitiesFile(ent('LWPOLYLINE', 8, '0', 90, 2, 70, 0, 10, 0, 20, '1e999', 10, '-1e999', 20, 5, 42, '1e999')));
  assert.deepEqual(lw.entities[0].pts, [[0, 0], [0, 5]]);
  assert.deepEqual(lw.entities[0].bulges, [0, 0]);
  // an infinite fit point is skipped; the rest still makes a spline through the remaining points
  const sp = readDXF(entitiesFile(ent('SPLINE', 8, 'S', 70, 0, 71, 3, 74, 4, 11, 0, 21, 0, 11, '1e999', 21, 0, 11, 1, 21, 1, 11, 2, 21, 0))).entities[0];
  assert.ok(sp.pts.every((q) => Number.isFinite(q[0]) && Number.isFinite(q[1])));
  assert.ok(sp.pts.some((q) => Math.hypot(q[0] - 1, q[1] - 1) < 1e-9), 'passes through the fit point (1, 1)');
  // overflow in a transform drops that entity with a warning and leaves its neighbours alone
  const b = block('B', [0, 0], ent('LINE', 8, '0', 10, 0, 20, 0, 11, 1e300, 21, 0));
  const over = readDXF(withBlocks([b], [ent('INSERT', 8, '0', 2, 'B', 10, 0, 20, 0, 41, 1e300, 42, 1e300), ent('LINE', 8, '0', 10, 0, 20, 0, 11, 1, 21, 1)]));
  assert.deepEqual(over.entities.map((e) => e.type), ['line']);
  assert.ok(over.warnings.some((w) => /out-of-range/.test(w)));
  // negative zero in angles, rotations and heights is normalised
  const nzr = readDXF(entitiesFile(ent('ARC', 8, '0', 10, 0, 20, 0, 40, 1, 50, '-0', 51, 90), ent('TEXT', 8, '0', 10, 0, 20, 0, 40, '-0', 1, 'x', 50, '-0')));
  assert.ok(Object.is(nzr.entities[0].a0, 0), 'arc start angle');
  assert.ok(Object.is(nzr.entities[1].rot, 0), 'text rotation');
  assert.ok(Object.is(nzr.entities[1].h, 0), 'text height');
});

test('hardening: block bombs (huge arrays, deep fan-out) are cut off with a warning instead of exhausting memory', () => {
  // 32767 x 32767 instances of a block that emits nothing: counted instances stop the loops
  const nothing = block('E', [0, 0], ent('DIMENSION', 8, '0'));
  const arr = readDXF(withBlocks([nothing], [ent('INSERT', 8, '0', 2, 'E', 10, 0, 20, 0, 70, 32767, 71, 32767, 44, 1, 45, 1)]));
  assert.equal(arr.entities.length, 0);
  assert.ok(arr.warnings.some((w) => /truncated/.test(w)));
  // fan-out: 10 inserts per level over 8 levels = 10^8 leaf instances
  const levels = [];
  for (let k = 0; k < 8; k++) levels.push(block(`L${k}`, [0, 0], ...Array.from({ length: 10 }, () => ent('INSERT', 8, '0', 2, `L${k + 1}`, 10, 0, 20, 0))));
  levels.push(block('L8', [0, 0], ent('DIMENSION', 8, '0')));
  const fan = readDXF(withBlocks(levels, [ent('INSERT', 8, '0', 2, 'L0', 10, 0, 20, 0)]));
  assert.equal(fan.entities.length, 0);
  assert.ok(fan.warnings.some((w) => /truncated/.test(w)));
});

test('reader output is plain data: fresh objects, no -0, finite numbers', () => {
  // a mirrored INSERT multiplies zero coordinates by -1: the result must still be +0
  const b = block('B', [0, 0], ent('LINE', 8, '0', 10, 0, 20, 0, 11, 1, 21, 0), ent('LWPOLYLINE', 8, '0', 90, 2, 70, 0, 10, 0, 20, 0, 42, 0, 10, 1, 20, 0));
  const mirrored = ent('INSERT', 8, '0', 2, 'B', 10, 0, 20, 0, 41, -1, 42, 1);
  const r = readDXF(withBlocks([b], [mirrored, mirrored]));
  assert.equal(r.entities.length, 4);
  assert.notEqual(r.entities[0].a, r.entities[2].a, 'each INSERT instance has its own arrays');
  r.entities[0].a[0] = 99;
  assert.notEqual(r.entities[2].a[0], 99, 'mutating one result does not touch another');
  const walk = (v) => {
    if (typeof v === 'number') {
      assert.ok(Number.isFinite(v));
      assert.ok(!Object.is(v, -0), 'no negative zero in output');
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(readDXF(withBlocks([b], [mirrored])).entities);
  assert.deepEqual(readDXF(withBlocks([b], [mirrored])).entities[0].a, [0, 0]);
});

// ───────────────────────────── explodeBulges / bulgeToArc ─────────────────────────────

test('explodeBulges: closed slot (bulge 1 = semicircles) -> 2 lines + 2 arcs with correct radius and centres', () => {
  const slot = { type: 'polyline', pts: [[0, 0], [4, 0], [4, 1], [0, 1]], bulges: [0, 1, 0, 1], closed: true, layer: 'CUT' };
  const parts = explodeBulges(slot);
  assert.equal(parts.length, 4);
  assert.deepEqual(parts.map((p) => p.type), ['line', 'arc', 'line', 'arc']);
  assert.ok(parts.every((p) => p.layer === 'CUT'));
  assert.deepEqual([parts[0].a, parts[0].b], [[0, 0], [4, 0]]);
  assert.deepEqual([parts[2].a, parts[2].b], [[4, 1], [0, 1]]);
  const [right, left] = [parts[1], parts[3]];
  assert.deepEqual(right.c, [4, 0.5]);
  assert.deepEqual(left.c, [0, 0.5]);
  near(right.r, 0.5, 1e-12);
  near(left.r, 0.5, 1e-12);
  near(sweepOf(right.a0, right.a1), Math.PI, 1e-12);
  near(sweepOf(left.a0, left.a1), Math.PI, 1e-12);
  // the right-hand semicircle bulges toward +x, the left-hand one toward -x
  nearPt(arcPoint(right, right.a0 + Math.PI / 2), [4.5, 0.5], 1e-12);
  nearPt(arcPoint(left, left.a0 + Math.PI / 2), [-0.5, 0.5], 1e-12);
  // arcs connect the polyline vertices
  nearPt(arcPoint(right, right.a0), [4, 0], 1e-12);
  nearPt(arcPoint(right, right.a1), [4, 1], 1e-12);
  nearPt(arcPoint(left, left.a0), [0, 1], 1e-12);
  nearPt(arcPoint(left, left.a1), [0, 0], 1e-12);
  // written to DXF and back, the slot explodes the same way
  const rt = readDXF(writeDXF({ units: 'in', entities: [{ type: 'POLYLINE', layer: 'CUT', pts: slot.pts, bulges: slot.bulges, closed: true }] })).entities[0];
  assert.deepEqual(explodeBulges(rt).map((p) => p.type), ['line', 'arc', 'line', 'arc']);
});

test('explodeBulges / bulgeToArc geometry: quarter, three-quarter, negative and tiny bulges', () => {
  // quarter circle: bulge = tan(pi/8), chord (1,0) -> (0,1) -> centre origin, r 1
  const q = bulgeToArc([1, 0], [0, 1], Math.tan(Math.PI / 8));
  nearPt(q.c, [0, 0], 1e-12);
  near(q.r, 1, 1e-12);
  near(q.a0, 0, 1e-12);
  near(q.a1, Math.PI / 2, 1e-12);
  near(q.sweep, Math.PI / 2, 1e-12);
  // 270 degree arc on the same chord: bulge = tan(3pi/8); centre moves to the other side (1,1)
  const t = bulgeToArc([1, 0], [0, 1], Math.tan((3 * Math.PI) / 8));
  nearPt(t.c, [1, 1], 1e-12);
  near(t.r, 1, 1e-12);
  near(t.sweep, 1.5 * Math.PI, 1e-12);
  near(sweepOf(t.a0, t.a1), 1.5 * Math.PI, 1e-12);
  nearPt(arcPoint(t, t.a0), [1, 0], 1e-12);
  nearPt(arcPoint(t, t.a1), [0, 1], 1e-12);
  // negative bulge: clockwise, so the arc lies on the other side of the chord
  const n = bulgeToArc([0, 0], [2, 0], -1);
  nearPt(n.c, [1, 0], 1e-12);
  nearPt(arcPoint(n, n.a0 + n.sweep / 2), [1, 1], 1e-12);
  const p = bulgeToArc([0, 0], [2, 0], 1);
  nearPt(arcPoint(p, p.a0 + p.sweep / 2), [1, -1], 1e-12);
  // degenerate input
  assert.equal(bulgeToArc([1, 1], [1, 1], 1), null);
  assert.equal(bulgeToArc([0, 0], [1, 0], 0), null);
  assert.equal(bulgeToArc([0, 0], [1, 0], NaN), null);
  // radius formula: r = L / (2 sin(theta/2)) for an arbitrary bulge and chord
  const b = 0.7;
  const arc = bulgeToArc([0, 0], [3, 4], b);
  near(arc.r, 5 / (2 * Math.sin((4 * Math.atan(b)) / 2)), 1e-12);
  nearPt(arcPoint(arc, arc.a0), [0, 0], 1e-12);
  nearPt(arcPoint(arc, arc.a1), [3, 4], 1e-12);
});

test('explodeBulges: open polylines have no closing segment, last bulge ignored, zero-length segments dropped', () => {
  const open = explodeBulges({ pts: [[0, 0], [1, 0], [1, 1]], bulges: [0, 1, 5], closed: false, layer: 'A' });
  assert.deepEqual(open.map((p) => p.type), ['line', 'arc']);
  const closed = explodeBulges({ pts: [[0, 0], [1, 0], [1, 1]], bulges: [0, 0, 0], closed: true, layer: 'A' });
  assert.deepEqual(closed.map((p) => p.type), ['line', 'line', 'line']);
  assert.deepEqual([closed[2].a, closed[2].b], [[1, 1], [0, 0]]);
  const dup = explodeBulges({ pts: [[0, 0], [0, 0], [2, 0]], bulges: [1, 0, 0], closed: false, layer: 'A' });
  assert.deepEqual(dup.map((p) => p.type), ['line'], 'the zero-length first segment (even with a bulge) disappears');
  assert.deepEqual(explodeBulges({ pts: [], closed: true }), []);
  assert.deepEqual(explodeBulges({ pts: [[0, 0]], closed: false }), []);
  // missing bulges array is fine
  assert.equal(explodeBulges({ pts: [[0, 0], [1, 0]], closed: false }).length, 1);
  // no negative zero in the produced lines
  const z = explodeBulges({ pts: [[-0, -0], [1, 0]], closed: false })[0];
  assert.ok(!Object.is(z.a[0], -0) && !Object.is(z.a[1], -0));
});

// ───────────────────────────── entitiesToCurves ─────────────────────────────

test('entitiesToCurves keeps line/arc/circle/polyline, drops points, text and degenerate curves', () => {
  const input = [
    { type: 'line', a: [0, 0], b: [1, 0], layer: 'A' },
    { type: 'line', a: [1, 1], b: [1, 1], layer: 'A' },
    { type: 'line', a: [0, 0], b: [NaN, 1], layer: 'A' },
    { type: 'circle', c: [0, 0], r: 2, layer: 'A' },
    { type: 'circle', c: [0, 0], r: 0, layer: 'A' },
    { type: 'arc', c: [0, 0], r: 1, a0: 0, a1: 1, layer: 'B' },
    { type: 'arc', c: [0, 0], r: 1, a0: 1, a1: 1, layer: 'B' },
    { type: 'arc', c: [0, 0], r: -1, a0: 0, a1: 1, layer: 'B' },
    { type: 'polyline', pts: [[0, 0], [1, 0], [1, 1]], bulges: [0, 0.5, 0], closed: false, layer: 'C' },
    { type: 'polyline', pts: [[0, 0]], bulges: [0], closed: false, layer: 'C' },
    { type: 'polyline', pts: [[0, 0], [1, 'x']], bulges: [0, 0], closed: false, layer: 'C' },
    { type: 'point', p: [0, 0], layer: 'D' },
    { type: 'text', p: [0, 0], text: 'x', h: 1, layer: 'D' },
    null,
    { type: 'spline' },
  ];
  const out = entitiesToCurves(input);
  assert.deepEqual(out.map((e) => e.type), ['line', 'circle', 'arc', 'polyline']);
  assert.deepEqual(out.map((e) => e.layer), ['A', 'A', 'B', 'C']);
  // fresh copies
  out[0].a[0] = 42;
  assert.equal(input[0].a[0], 0);
  out[3].pts[0][0] = 42;
  assert.equal(input[8].pts[0][0], 0);
  // missing bulges are filled in
  const filled = entitiesToCurves([{ type: 'polyline', pts: [[0, 0], [1, 0]], closed: true, layer: 'Z' }])[0];
  assert.deepEqual(filled.bulges, [0, 0]);
  assert.equal(filled.closed, true);
  assert.deepEqual(entitiesToCurves([]), []);
  assert.deepEqual(entitiesToCurves(undefined), []);
});

test('entitiesToCurves on reader output: splines and ellipses arrive as polylines; explode option yields lines and arcs', () => {
  const text = entitiesFile(
    ent('LINE', 8, 'L', 10, 0, 20, 0, 11, 5, 21, 0),
    ent('POINT', 8, 'L', 10, 1, 20, 1),
    ent('TEXT', 8, 'L', 10, 1, 20, 1, 40, 1, 1, 'note'),
    ent('ELLIPSE', 8, 'E', 10, 0, 20, 0, 11, 2, 21, 0, 40, 0.5),
    ent('LWPOLYLINE', 8, 'P', 90, 4, 70, 1, 10, 0, 20, 0, 10, 4, 20, 0, 42, 1, 10, 4, 20, 1, 10, 0, 20, 1, 42, 1),
  );
  const r = readDXF(text);
  assert.deepEqual(r.entities.map((e) => e.type), ['line', 'point', 'text', 'polyline', 'polyline']);
  const curves = entitiesToCurves(r.entities);
  assert.deepEqual(curves.map((e) => e.type), ['line', 'polyline', 'polyline']);
  const flat = entitiesToCurves(r.entities, { explode: true });
  const kinds = flat.map((e) => e.type);
  assert.equal(kinds.filter((k) => k === 'arc').length, 2, 'the slot contributes two arcs');
  assert.ok(kinds.every((k) => k === 'line' || k === 'arc'));
  assert.ok(flat.length > 60, 'the sampled ellipse became many short lines');
});

// ───────────────────────────── end-to-end: a realistic cut part ─────────────────────────────

test('end to end: duct flange-style part (outline with slot, holes, centre marks, labels) in mm', () => {
  const doc = {
    units: 'mm',
    layers: [{ name: 'CUT', color: 1 }, { name: 'MARK', color: 3, linetype: 'DASHED' }],
    entities: [
      { type: 'POLYLINE', layer: 'CUT', pts: [[0, 0], [300, 0], [300, 150], [0, 150]], closed: true },
      { type: 'POLYLINE', layer: 'CUT', pts: [[50, 60], [100, 60], [100, 90], [50, 90]], bulges: [0, 1, 0, 1], closed: true },
      ...[[20, 20], [280, 20], [280, 130], [20, 130]].map((c) => ({ type: 'CIRCLE', layer: 'CUT', c, r: 4.5 })),
      { type: 'LINE', layer: 'MARK', a: [150, 0], b: [150, 150] },
      { type: 'TEXT', layer: 'MARK', p: [150, 75], h: 8, text: 'FL-300x150 \u00d812', align: 'center' },
      { type: 'POINT', layer: 'MARK', p: [150, 75] },
    ],
  };
  for (const version of ['R12', 'R2000']) {
    const r = readDXF(toCRLF(writeDXF({ ...doc, version })));
    assert.equal(r.units, 'mm');
    assert.deepEqual(r.warnings, []);
    const curves = entitiesToCurves(r.entities, { explode: true });
    assert.equal(curves.filter((e) => e.type === 'circle').length, 4);
    assert.equal(curves.filter((e) => e.type === 'arc').length, 2);
    assert.equal(curves.filter((e) => e.type === 'line').length, 4 + 2 + 1);
    const outline = r.entities[0];
    nearPt(outline.pts[2], [300 / 25.4, 150 / 25.4], 1e-6);
    assert.equal(r.entities.find((e) => e.type === 'text').text, 'FL-300x150 \u00d812');
  }
});
