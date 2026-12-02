// Read the spec (0.90.0): the spec reader (specread.js) over made-up specification sections written in the shapes specs
// use (test/fixtures/spec: a duct schedule label by label, a static-pressure class list, sentences, a table, the 1995
// numbers, and other trades' sections whose words look like duct words), laid out as pages - and the same pages as a
// PDF read back by the PDF text reader (spectext.js, AlmostTakeoff's engine), which must read the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { layoutSpec, specText as fixture, specPdf } from './fixtures/specfix.mjs';
import { readSpec, findingWords, findingWhat, pressuresIn, rangeIn, inRange, sealsIn, leakagesIn, flexIn, damperIn, gaugeIn, hangerIn, sideIn, systemsIn, sectionNo, ftIn, plain } from '../src/drawings/specread.js';
import { specText } from '../src/drawings/spectext.js';

const read = (name, o) => readSpec(layoutSpec(fixture(name), o));
const sys = (r) => r.findings.filter((f) => f.kind === 'system');
const one = (r, k) => { const l = r.findings.filter((f) => f.kind === k); assert.equal(l.length, 1, `one ${k} finding`); return l[0]; };

test('pressures in water gauge, the ways specs write them, with their sign', () => {
  const p = (t) => pressuresIn(t).map((x) => [x.v, x.sign]);
  assert.deepEqual(p('Pressure Class: Positive 2-inch wg (500 Pa).'), [[2, 1]]);
  assert.deepEqual(p('constructed for 2" w.g. static pressure'), [[2, null]]);
  assert.deepEqual(p('+/- 1-inch w.g.'), [[1, 0]]);
  assert.deepEqual(p('Positive or negative 2-inch wg'), [[2, 0]]);
  assert.deepEqual(p('Negative 1-inch wg (250 Pa)'), [[1, -1]]);
  assert.deepEqual(p('4 inches water gauge'), [[4, null]]);
  assert.deepEqual(p('1/2-inch wg'), [[0.5, null]]);
  assert.deepEqual(p('built to a 2-inch pressure class'), [[2, null]]);
  assert.deepEqual(p('negative 750 Pa'), [[3, -1]]);
  assert.deepEqual(p('-2 in. wg'), [[2, -1]]);
  assert.deepEqual(p(plain('2\u201d W.C.')), [[2, null]], 'a curly inch mark, made plain');
  assert.deepEqual(p('fan static pressure 2.5'), [], 'no unit: no pressure');
});

test('pressure ranges: over, and up, and under, from-to, and the 1985 names', () => {
  assert.deepEqual(rangeIn('above 3-inch wg'), { gt: 3 });
  assert.deepEqual(rangeIn('a pressure class of 2-inch wg or more'), { ge: 2 });
  assert.deepEqual(rangeIn('2" w.g. and under'), { le: 2 });
  assert.deepEqual(rangeIn('lower than and equal to 2-inch wg'), { le: 2 });
  assert.deepEqual(rangeIn('from 2- to 10-inch wg'), { ge: 2, le: 10 });
  assert.deepEqual(rangeIn('all medium pressure duct'), { gt: 2, le: 6 });
  assert.deepEqual(rangeIn('low pressure duct'), { le: 2 });
  assert.equal(rangeIn('Pressure Class: Positive 2-inch wg'), null);
  assert.equal(inRange({ gt: 2 }, -3), true);
  assert.equal(inRange({ gt: 2 }, 2), false);
  assert.equal(inRange({ ge: 2, le: 10 }, 2), true);
  assert.equal(inRange(null, 7), true);
});

test('seal and leakage classes; a seal class defined is not one asked for', () => {
  assert.deepEqual(sealsIn('Minimum SMACNA Seal Class: A.').map((s) => [s.cls, s.def]), [['A', false]]);
  assert.deepEqual(sealsIn("seal class 'B'").map((s) => s.cls), ['B']);
  assert.deepEqual(sealsIn('sealed to Class C').map((s) => s.cls), ['C']);
  assert.deepEqual(sealsIn('Seal Class A: all transverse joints, longitudinal seams and duct wall penetrations').map((s) => s.def), [true]);
  assert.deepEqual(sealsIn('Seal Class: A (all joints and seams)').map((s) => s.def), [false]);
  const l = (t) => leakagesIn(t).map((x) => [x.cls, x.shapes, x.range]);
  assert.deepEqual(l('SMACNA Leakage Class for Round and Flat Oval: 6.'), [['6', ['round', 'oval'], null]]);
  assert.deepEqual(l('SMACNA Leakage Class for Rectangular: 12.'), [['12', ['rect'], null]]);
  assert.deepEqual(l('Leakage Class 4 (rectangular), 2 (round)'), [['4', ['rect'], null], ['2', ['round'], null]]);
  assert.deepEqual(l('CL = 6'), [['6', [], null]]);
  assert.deepEqual(l('Leakage Class 3 for round and flat-oval ducts and Leakage Class 6 for rectangular ducts.'), [['3', ['round', 'oval'], null], ['6', ['rect'], null]]);
  assert.deepEqual(l('Leakage Classification 3 for round and flat-oval ducts, 12 for rectangular ducts in pressure classes lower than and equal to 2-inch wg, and 6 for pressure classes from 2- to 10-inch wg.'),
    [['3', ['round', 'oval'], null], ['12', ['rect'], { le: 2 }], ['6', [], { ge: 2, le: 10 }]]);
});

test('flex length, dampers and gauges; other trades\' words are not read as duct', () => {
  assert.equal(flexIn("Flexible duct shall not exceed 8' in length."), 8);
  assert.equal(flexIn("maximum of 4' runs of flexible duct"), 4);
  assert.equal(flexIn('Flex duct runouts shall be no more than 5\'-0" in length.'), 5);
  assert.equal(flexIn('Maximum flex duct length: 60 inches'), 5);
  assert.equal(flexIn('flexible duct, 1.5 m maximum'), 4.921);
  assert.equal(flexIn('Flexible metal conduit: 6 feet maximum length'), null);
  assert.deepEqual(damperIn('Provide volume dampers at each branch takeoff.'), { runouts: true, branches: true });
  assert.deepEqual(damperIn('Do not install volume dampers at diffusers; install them at the branch take-off.'), { runouts: true, branches: true });
  assert.deepEqual(damperIn('Install volume dampers in all branch ducts to diffusers, registers and grilles.'), { runouts: true, branches: false });
  assert.deepEqual(damperIn('Dampers shall be installed at the take-off of each runout with a locking quadrant: manual volume dampers.'), { runouts: true, branches: false });
  assert.equal(damperIn('Volume dampers: opposed blade, galvanized.'), null);
  assert.equal(damperIn('Do not install volume dampers in duct downstream of the terminal units.'), null);
  assert.equal(gaugeIn('Minimum duct gauge shall be 24.'), '24');
  assert.equal(gaugeIn('No duct shall be made lighter than 26 gauge.'), '26');
  assert.equal(gaugeIn('galvanized steel, 0.0276 inch (24 gauge) minimum'), '24');
  assert.equal(gaugeIn('Hangers: 18 gauge straps'), null);
  assert.equal(gaugeIn('Steel studs: 20 gauge minimum at door frames.'), null);
});

test('systems and their side of the VAV boxes', () => {
  assert.deepEqual(systemsIn('Supply ductwork downstream of VAV terminal units, return and exhaust ductwork').map((s) => s.sys), ['SA', 'RA', 'EA']);
  assert.deepEqual(systemsIn('Outdoor-Air (Not Filtered, Heated, or Cooled) Ducts:').map((s) => s.sys), ['OA']);
  assert.deepEqual(systemsIn('All ductwork').map((s) => s.sys), ['ALL']);
  assert.deepEqual(sideIn('Ducts Connected to Variable-Air-Volume Air-Handling Units:'), { side: 'up', other: null });
  assert.deepEqual(sideIn('Ducts Downstream of Terminal Units:'), { side: 'down', other: null });
  assert.deepEqual(sideIn('Ducts Connected to Fan Coil Units, Heat Pumps, and Terminal Units:'), { side: 'down', other: null });
  assert.deepEqual(sideIn('Ducts Connected to Constant-Volume Air-Handling Units:'), { side: 'cv', other: null });
  assert.deepEqual(sideIn('Supply ducts between the supply fan and the VAV boxes'), { side: 'up', other: null });
  assert.deepEqual(sideIn('Supply Ducts (except in Mechanical Equipment Rooms)'), { side: null, other: null });
  assert.equal(sideIn('Supply Ducts (in mechanical equipment rooms)').other, 'mechanical equipment rooms');
  assert.equal(sideIn('Ducts Connected to Commercial Kitchen Hoods').other, 'Kitchen');
  assert.equal(sectionNo('233113'), '23 31 13');
  assert.equal(sectionNo('15890'), '15890');
  assert.equal(ftIn(5), "5'-0\"");
});

test('a duct schedule written label by label: each system its classes, with its page and the spec\'s own page number', () => {
  const r = read('a-schedule.txt');
  assert.deepEqual(r.sections.map((s) => [s.no, s.title, s.read]), [['23 31 13', 'METAL DUCTS', true], ['23 33 00', 'AIR DUCT ACCESSORIES', true], ['23 33 46', 'FLEXIBLE DUCTS', true]]);
  const s = sys(r).map((f) => [f.sys, f.side, f.other, findingWords(f)]);
  assert.deepEqual(s, [
    ['SA', 'down', null, '1" W.C. · seal A · leakage rect. 12, round 6, flat oval 6'],
    ['SA', 'up', null, '3" W.C. · seal A · leakage rect. 6, round 3, flat oval 3'],
    ['RA', null, null, '±2" W.C. · seal A · leakage rect. 12, round 6, flat oval 6'],
    ['EA', null, null, '-1" W.C. · seal B · leakage rect. 24, round 12, flat oval 12'],
    ['OA', null, null, '±2" W.C. · seal A · leakage rect. 12, round 6, flat oval 6'],
  ]);
  const up = sys(r)[1];
  assert.equal(up.page, 1);
  assert.equal(up.label, '23 31 13 - 1');
  assert.equal(up.section, '23 31 13 METAL DUCTS');
  assert.match(up.text, /Supply Ducts: › 2\. Ducts Connected to Variable-Air-Volume Air-Handling Units: › a\. Pressure Class: Positive 3-inch wg/);
  assert.ok(up.boxes.length >= 4 && up.boxes.every((b) => b.n >= 1 && b.box.length === 4), 'the lines it was read from');
  const t = one(r, 'test');
  assert.deepEqual(t.scopes, [{ sys: null, side: null, range: { gt: 3 }, percent: 50 }, { sys: 'SA', side: null, range: { ge: 2 }, percent: 25 }, { sys: 'RA', side: null, range: { ge: 2 }, percent: 25 }]);
  assert.deepEqual(t.pressure, { how: 'class' });
  assert.ok(t.notes.some((n) => /insulated or concealed/.test(n)));
  assert.equal(one(r, 'flex').ft, 5);
  assert.equal(one(r, 'flex').label, '23 33 46 - 1');
  assert.deepEqual([one(r, 'damper').runouts, one(r, 'damper').branches], [true, true]);
  // the lightest gauge for all duct, and the kitchen hood's own (a system the table has no row for)
  const g = r.findings.filter((f) => f.kind === 'gauge');
  assert.deepEqual(g.map((f) => [f.gauge, f.other]), [['26', null], ['16', 'Kitchen']]);
  // the submittal's list and the headings are not "found, not read"
  assert.deepEqual(r.said, []);
});

test('a static-pressure class list, seal classes by range, a leakage class sentence, a test at a pressure', () => {
  const r = read('b-classes.txt');
  assert.deepEqual(sys(r).map((f) => [f.sys, f.side, f.other, findingWords(f)]), [
    ['SA', 'up', null, '2" W.C.'], ['SA', 'down', null, '1" W.C.'], ['SA', null, 'mechanical equipment rooms', '3" W.C.'],
    ['RA', null, null, '-1" W.C.'], ['EA', null, null, '-1" W.C.'], ['TA', null, null, '1/2" W.C.'],
    ['ALL', null, null, 'leakage rect. 6, round 3, flat oval 3'],
  ]);
  const sc = one(r, 'scoped');
  assert.equal(sc.what, 'seal');
  assert.deepEqual(sc.rules.map((x) => [x.value, x.range, x.rest]), [['A', { gt: 2 }, false], ['B', null, true]]);
  const t = one(r, 'test');
  assert.deepEqual(t.scopes, [{ sys: 'SA', side: 'up', range: null, percent: null }]);
  assert.deepEqual(t.pressure, { how: 'value', v: 3 });
});

test('sentences: several systems in one, seal classes by range in two clauses, flex and dampers', () => {
  const r = read('c-prose.txt');
  assert.deepEqual(sys(r).map((f) => [f.sys, f.side, findingWords(f)]), [['SA', 'up', '4" W.C.'], ['SA', 'down', '1" W.C.'], ['RA', null, '-1" W.C.'], ['EA', null, '-1" W.C.'], ['ALL', null, 'leakage 3']]);
  const sc = one(r, 'scoped');
  assert.deepEqual(sc.rules.map((x) => [x.value, x.range]), [['C', { le: 2 }], ['A', { gt: 2 }]]);
  assert.equal(one(r, 'flex').ft, 8);
  assert.deepEqual([one(r, 'damper').runouts, one(r, 'damper').branches], [true, true]);
});

test('a duct construction schedule as a table: each row\'s columns', () => {
  const r = read('d-table.txt');
  assert.deepEqual(r.findings.map((f) => [f.kind, f.sys, f.side, findingWords(f)]), [
    ['system', 'SA', 'up', '4" W.C. · seal A · leakage rect. 6, round 3'],
    ['system', 'SA', 'down', '2" W.C. · seal A · leakage rect. 12, round 6'],
    ['system', 'RA', null, '-2" W.C. · seal A · leakage rect. 12, round 6'],
    ['system', 'EA', null, '-2" W.C. · seal A · leakage rect. 12, round 6'],
    ['system', 'OA', null, '-1" W.C. · seal B · leakage rect. 24, round 12'],
  ]);
});

test('a 1995-numbered section: a gauge table by width for low pressure, the medium pressure supply, a pressure test', () => {
  const r = read('e-1995.txt');
  assert.deepEqual(r.sections.map((s) => [s.no, s.read]), [['15890', true]]);
  const g = one(r, 'gauges');
  assert.deepEqual(g.rows, [{ upTo: 12, gauge: '26' }, { upTo: 30, gauge: '24' }, { upTo: 54, gauge: '22' }, { upTo: 84, gauge: '20' }, { upTo: Infinity, gauge: '18' }]);
  assert.deepEqual(g.range, { le: 2 });
  assert.deepEqual(sys(r).map((f) => [f.sys, f.side, findingWords(f)]), [['SA', 'up', '4" W.C. · seal A']]);
  assert.deepEqual(one(r, 'scoped').rules.map((x) => [x.value, x.range]), [['B', { le: 2 }]]);
  assert.equal(one(r, 'flex').ft, 6);
  assert.deepEqual([one(r, 'damper').runouts, one(r, 'damper').branches], [true, false]);
  const t = one(r, 'test');
  assert.deepEqual(t.scopes, [{ sys: null, side: null, range: { gt: 2, le: 6 }, percent: null }]);
  assert.deepEqual(t.pressure, { how: 'value', v: 6 });
  assert.ok(t.notes.some((n) => /5 percent/.test(n)));
});

test('other trades\' sections: valve classes, pressure gauges, conduit, studs, a fan\'s static pressure - nothing', () => {
  const r = read('n-noise.txt');
  assert.deepEqual(r.sections.map((s) => [s.no, s.read]), [['22 11 16', false], ['23 05 19', false], ['26 05 33', false], ['09 21 16', false], ['23 34 16', true]]);
  assert.deepEqual(r.findings, []);
  assert.deepEqual(r.said, []);
});

test('a PDF with no section numbers is read whole', () => {
  const bare = fixture('c-prose.txt').split('\n').filter((l) => !/^(SECTION|END OF SECTION)/.test(l)).join('\n');
  const pages = layoutSpec(bare);
  const r = readSpec(pages);
  assert.deepEqual(r.sections, []);
  assert.deepEqual(r.read, [1]);
  assert.equal(sys(r).length, 5);
});

test('the same sections as a PDF, read by the PDF text reader (the engine\'s), read the same', async () => {
  for (const name of ['a-schedule.txt', 'b-classes.txt', 'c-prose.txt', 'd-table.txt', 'e-1995.txt', 'n-noise.txt']) {
    const bytes = await specPdf(fixture(name));
    const t = await specText(bytes, { pdfjs });
    assert.equal(t.pages.length, layoutSpec(fixture(name)).length, name);
    assert.deepEqual(t.scanned, []);
    const key = (f) => `${f.kind}|${f.sys || ''}|${f.side || ''}|${findingWords(f)}|${f.page}|${f.label}`;
    assert.deepEqual(readSpec(t.pages).findings.map(key), read(name).findings.map(key), name);
    // lines are in points from the page's top left, y down
    const l = t.pages[0].lines.find((x) => /^SECTION/.test(x.t));
    assert.ok(l.y0 < 100 && l.y1 > l.y0 && l.x0 >= 70 && l.x0 < 80, `${name}: the heading near the top left`);
  }
});

test('(0.91.0) the hanger spacing: by duct shape, in feet, inches or metres - never a rule about where one goes', () => {
  assert.deepEqual(hangerIn('Hangers shall be spaced not more than 10\'-0" on center.'), { ft: 10 });
  assert.deepEqual(hangerIn('Rectangular ducts shall be supported at intervals not exceeding 8 feet; round ducts at intervals not exceeding 12 feet.'), { ft: 8, roundFt: 12 });
  assert.deepEqual(hangerIn('Space hangers for rectangular duct not more than 8 ft apart, and for round duct not more than 12 ft apart.'), { ft: 8, roundFt: 12 });
  assert.deepEqual(hangerIn('Hangers: maximum spacing 8\'-0" o.c. for rectangular duct, 10\'-0" o.c. for round duct.'), { ft: 8, roundFt: 10 }, 'the shape after the figure');
  assert.deepEqual(hangerIn('Round duct shall be supported at 12 feet on center maximum.'), { roundFt: 12 });
  assert.deepEqual(hangerIn('Duct hangers: 1 inch wide, 18 gauge galvanized strap, spaced 8 feet maximum.'), { ft: 8 }, 'the strap\'s width is no spacing');
  assert.deepEqual(hangerIn('Ductwork shall be supported every 10 ft.'), { ft: 10 });
  assert.deepEqual(hangerIn('Install hangers at 10-foot intervals maximum.'), { ft: 10 });
  assert.deepEqual(hangerIn('Maximum hanger spacing: 8 feet.'), { ft: 8 });
  assert.deepEqual(hangerIn('Support horizontal ducts at a maximum spacing of 96 inches.'), { ft: 8 });
  assert.deepEqual(hangerIn('Support ducts from the building structure with hangers spaced a maximum of 2.4 m (8 ft) apart.'), { ft: 8 }, 'the feet in brackets after the metres');
  assert.deepEqual(hangerIn('Locate hangers within 2 feet of each change of direction and at a maximum of 10 feet on center.'), { ft: 10 });
  // where one goes, a riser, flex, a pipe, SMACNA's own table: no spacing
  assert.equal(hangerIn('Install hangers and supports within 24 inches of each elbow and within 48 inches of each branch intersection.'), null);
  assert.equal(hangerIn('Provide hangers no more than 3 feet from each fitting.'), null);
  assert.equal(hangerIn('Support vertical ducts with steel angles at each floor and at a maximum intervals of 16 feet.'), null);
  assert.equal(hangerIn('Support flexible duct at 4 ft intervals maximum.'), null);
  assert.equal(hangerIn('Pipe hangers shall be spaced 10 feet on center.'), null);
  assert.equal(hangerIn('Hanger Spacing: Comply with SMACNA Table 5-1 and Table 5-2 for maximum hanger spacing.'), null);
  // flexible duct's supports are no flex length
  assert.equal(flexIn('Support flexible duct with 1-1/2 inch wide straps at intervals not exceeding 4 feet.'), null);
  assert.equal(flexIn("Flexible duct shall not exceed 8' in length."), 8);
});

test('(0.91.0) a spec\'s hanger section: the spacing read with its page, a spacing it could not read listed', () => {
  const r = read('f-hangers.txt');
  const h = one(r, 'hangers');
  assert.deepEqual([h.ft, h.roundFt, h.page, h.label], [8, 10, 1, '23 31 13 - 1']);
  assert.equal(findingWords(h), 'Hangers 8\'-0" apart at most (round duct 10\'-0")');
  assert.equal(findingWhat(h), 'Hanger spacing');
  assert.match(h.text, /Hanger spacing: rectangular duct shall be supported at intervals not exceeding 8 feet/);
  assert.ok(!r.findings.some((f) => f.kind === 'flex'), 'the flex straps\' spacing is no flex length');
  assert.deepEqual(r.said.map((x) => [x.kind, x.label]), [['flex', '23 31 13 - 1'], ['hangers', '23 33 00 - 1']]);
  assert.match(r.said[1].text, /Space duct hangers as SMACNA's Table 5-1 lists/);
  // (the other fixtures have no hanger spacing)
  for (const f of ['a-schedule.txt', 'b-classes.txt', 'c-prose.txt', 'd-table.txt', 'e-1995.txt', 'n-noise.txt']) assert.ok(!read(f).findings.some((x) => x.kind === 'hangers'), f);
});
