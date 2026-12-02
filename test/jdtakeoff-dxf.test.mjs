// Reading DXF drawings (#89): the group-code reader (sections, layers, styles, blocks, entities, layouts; MTEXT's
// formatting and %% codes; polylines with bulges; inserts with attributes; hatch loops; viewports' frozen layers and
// outlines; outside references), and a sheet drawn as the engine's page (its paper space, the viewport's model at
// 1/8" = 1'-0", clipped; layer names as the page's layers; exact text set in Helvetica; the plot's colours and pens).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDxf, mtextPlain, specialChars, dxfPairs } from '../src/jdtakeoff/engine/dxf.js';
import { dxfPages, aciColor, clipSeg, clipToRegion, plotColor, penClass, plotChar } from '../src/jdtakeoff/engine/dxfpage.js';

/** A small DXF written by hand: code / value lines. */
const D = (...rows) => `${rows.flat().map(String).join('\n')}\n`;
/** An entity: its single fields first, then the fields given as lists one vertex at a time (10, 20, 42; 10, 20, 42; ...) the way a DXF writes them. */
const ent = (type, fields) => {
  const all = Object.entries(fields);
  const one = all.filter(([, v]) => !Array.isArray(v)).flatMap(([c, v]) => [c, v]);
  const lists = all.filter(([, v]) => Array.isArray(v));
  const n = Math.max(0, ...lists.map(([, v]) => v.length));
  const per = Array.from({ length: n }, (_, i) => lists.flatMap(([c, v]) => [c, v[i]]));
  return [0, type, ...one, ...per.flat()];
};

function sampleSheet() {
  return D(
    0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1015', 9, '$MEASUREMENT', 70, 0, 9, '$INSUNITS', 70, 1, 0, 'ENDSEC',
    0, 'SECTION', 2, 'TABLES',
    0, 'TABLE', 2, 'LAYER',
    0, 'LAYER', 2, 'M-HVAC-DUCT', 70, 0, 62, 7, 6, 'CONTINUOUS', 370, 50,
    0, 'LAYER', 2, 'A-WALL', 70, 0, 62, 8, 6, 'CONTINUOUS', 370, 18,
    0, 'LAYER', 2, 'A-FURN', 70, 1, 62, 3, 6, 'CONTINUOUS',
    0, 'LAYER', 2, 'G-ANNO', 70, 0, 62, 7, 6, 'CONTINUOUS',
    0, 'ENDTAB',
    0, 'TABLE', 2, 'STYLE', 0, 'STYLE', 2, 'ROMANS', 3, 'romans.shx', 41, 1, 0, 'ENDTAB',
    0, 'ENDSEC',
    0, 'SECTION', 2, 'BLOCKS',
    0, 'BLOCK', 5, 'B1', 330, 'R9', 2, '*Paper_Space', 10, 0, 20, 0, 0, 'ENDBLK',
    0, 'BLOCK', 5, 'B2', 330, 'R10', 2, 'TAG', 10, 0, 20, 0,
    ...ent('CIRCLE', { 8: 0, 10: 0, 20: 0, 40: 6 }),
    ...ent('ATTDEF', { 8: 0, 10: -3, 20: -2, 40: 4, 1: 'X', 2: 'TYPE', 70: 0 }),
    0, 'ENDBLK',
    0, 'ENDSEC',
    0, 'SECTION', 2, 'ENTITIES',
    // model space: a 12" duct 20 ft long, its size, a wall to the side, a frozen layer, a tag with its type
    ...ent('LINE', { 8: 'M-HVAC-DUCT', 10: 0, 20: 0, 11: 240, 21: 0 }),
    ...ent('LINE', { 8: 'M-HVAC-DUCT', 10: 0, 20: 12, 11: 240, 21: 12 }),
    ...ent('TEXT', { 8: 'M-HVAC-DUCT', 10: 100, 20: 20, 40: 9, 1: '12x10', 7: 'ROMANS' }),
    ...ent('LINE', { 8: 'A-WALL', 10: -2000, 20: 100, 11: 3000, 21: 100 }),
    ...ent('LINE', { 8: 'A-FURN', 10: 10, 20: 50, 11: 20, 21: 50 }),
    ...ent('INSERT', { 8: 'G-ANNO', 66: 1, 2: 'TAG', 10: 200, 20: 60, 41: 1, 42: 1, 50: 0 }),
    ...ent('ATTRIB', { 8: 'G-ANNO', 10: 197, 20: 58, 40: 4, 1: 'S-1', 2: 'TYPE', 70: 0 }),
    0, 'SEQEND',
    // a polyline with a half-circle end (bulge 1)
    ...ent('LWPOLYLINE', { 8: 'M-HVAC-DUCT', 90: 3, 70: 0, 10: [0, 100, 100], 20: [-40, -40, -20], 42: [0, 1, 0] }),
    // paper space: the sheet's border, its number, the viewport of the plan at 1/8" = 1'-0"
    ...ent('LWPOLYLINE', { 8: 'G-ANNO', 67: 1, 410: 'M-101', 90: 4, 70: 1, 10: [0, 36, 36, 0], 20: [0, 0, 24, 24] }),
    ...ent('MTEXT', { 8: 'G-ANNO', 67: 1, 410: 'M-101', 10: 30, 20: 3, 40: 0.5, 71: 1, 1: '{\\fArial|b1;M-101}\\PHVAC PLAN %%c' }),
    ...ent('VIEWPORT', { 8: '0', 67: 1, 410: 'M-101', 10: 18, 20: 12, 40: 36, 41: 24, 68: 1, 69: 1 }),
    ...ent('VIEWPORT', { 8: '0', 67: 1, 410: 'M-101', 10: 18, 20: 12, 40: 30, 41: 20, 68: 2, 69: 2, 12: 120, 22: 6, 45: 1920, 51: 0 }),
    0, 'ENDSEC',
    0, 'SECTION', 2, 'OBJECTS',
    0, 'LAYOUT', 5, 'L1', 100, 'AcDbPlotSettings', 1, '', 100, 'AcDbLayout', 1, 'M-101', 71, 1, 10, 0, 20, 0, 11, 36, 21, 24, 330, 'R9',
    0, 'LAYOUT', 5, 'L0', 100, 'AcDbPlotSettings', 1, '', 100, 'AcDbLayout', 1, 'Model', 71, 0, 330, 'R1',
    0, 'ENDSEC',
    0, 'EOF',
  );
}

test('the reader: pairs, sections, layers and styles, blocks, entities, layouts', () => {
  assert.deepEqual(dxfPairs('0\r\nSECTION\r\n2\r\nHEADER\r\n'), [[0, 'SECTION'], [2, 'HEADER']]);
  const d = parseDxf(sampleSheet());
  assert.equal(d.header.$ACADVER, 'AC1015');
  assert.equal(d.header.$MEASUREMENT, 0);
  assert.deepEqual(d.layers.get('M-HVAC-DUCT'), { name: 'M-HVAC-DUCT', color: 7, trueColor: null, off: false, frozen: false, plot: true, linetype: 'CONTINUOUS', lineweight: 50, handle: '' });
  assert.equal(d.layers.get('A-FURN').frozen, true);
  assert.equal(d.styles.get('ROMANS').font, 'romans.shx');
  assert.equal(d.blocks.get('TAG').entities.length, 2);
  assert.equal(d.blocks.get('*Paper_Space').record, 'R9');
  const ins = d.entities.find((e) => e.type === 'INSERT');
  assert.equal(ins.block, 'TAG');
  assert.deepEqual(ins.attribs.map((a) => a.text), ['S-1'], 'the attribute under its insert (up to SEQEND)');
  const lw = d.entities.find((e) => e.type === 'LWPOLYLINE' && e.paper === 0);
  assert.deepEqual(lw.pts, [[0, -40, 0], [100, -40, 1], [100, -20, 0]]);
  assert.deepEqual(d.layouts.map((l) => l.name), ['Model', 'M-101'], 'by their order');
  assert.equal(d.layouts[1].blockRecord, 'R9');
  const mt = d.entities.find((e) => e.type === 'MTEXT');
  assert.equal(mt.text, 'M-101\nHVAC PLAN \u00D8', 'formatting out, \\P a new line, %%c the diameter mark (as an exported DXF writes it)');
});

test('MTEXT and %% codes', () => {
  assert.equal(mtextPlain('{\\fArial|b0|i0|c0|p34;24\\H0.7x;x14}'), '24x14');
  assert.equal(mtextPlain('A\\PB\\~C'), 'A\nB C');
  assert.equal(mtextPlain('\\S1/2;" DIA'), '1/2" DIA');
  assert.equal(mtextPlain('\\LUNDERLINED\\l'), 'UNDERLINED');
  assert.equal(specialChars('90%%d %%p1/16 %%c8'), '90\u00B0 \u00B11/16 \u00D88');
  assert.equal(specialChars('\\U+00B0F'), '\u00B0F');
  assert.equal(specialChars('12"\\U+2205 and 8"\u2300'), '12"\u00D8 and 8"\u00D8', 'every diameter mark is Ø (the size labels read it)');
});

test('a sheet drawn as the engine\'s page: the viewport\'s model at 1/8", clipped; layers; exact text', () => {
  const pages = dxfPages(sampleSheet());
  assert.equal(pages.length, 1, 'one sheet: the paper-space layout (Model is not a sheet)');
  const { name, page } = pages[0];
  assert.equal(name, 'M-101');
  assert.deepEqual(page.view, [0, 0, 36 * 72, 24 * 72], 'the sheet in points: 36" x 24"');
  // the duct's walls: model (0, 0) -> paper (18 - 120/96, 12 - 6/96) inches; 12" apart in the model = 9 pt on the sheet
  // (the duct's 20 ft walls are 2 1/2" long on the sheet: 180 pt; the polyline's straight piece is shorter)
  const duct = page.segs.filter((s) => page.paths[s.p].oc === 'M-HVAC-DUCT' && Math.abs(s.y1 - s.y2) < 1e-9 && Math.abs(Math.abs(s.x2 - s.x1) - 180) < 1e-6);
  assert.equal(duct.length, 2);
  const ys = duct.map((s) => s.y1).sort((a, b) => a - b);
  assert.ok(Math.abs(ys[1] - ys[0] - 9) < 1e-9, `the duct drawn 9 pt wide (${ys})`);
  assert.ok(Math.abs(Math.min(duct[0].x1, duct[0].x2) - (18 - 120 / 96) * 72) < 1e-6, 'its start where the viewport puts it');
  assert.ok(Math.abs(page.paths[duct[0].p].w - (0.5 * 72) / 25.4) < 1e-9, 'its layer\'s lineweight (0.50 mm) in points');
  // the wall runs off the viewport both ways: clipped to the viewport's box
  const wall = page.segs.filter((s) => page.paths[s.p].oc === 'A-WALL');
  assert.equal(wall.length, 1);
  assert.ok(Math.abs(Math.min(wall[0].x1, wall[0].x2) - 3 * 72) < 1e-6 && Math.abs(Math.max(wall[0].x1, wall[0].x2) - 33 * 72) < 1e-6, 'clipped at the viewport\'s sides (3" and 33")');
  assert.equal(page.paths[wall[0].p].color, '#808080', 'colour 8: grey');
  // a frozen layer is not drawn
  assert.ok(!page.paths.some((p) => p.oc === 'A-FURN'), 'A-FURN is frozen');
  // the text: exact, on its layer, in a font that reads live
  const words = (oc) => page.glyphs.filter((g) => g.oc === oc).map((g) => g.u).join('');
  assert.equal(words('M-HVAC-DUCT'), '12x10');
  assert.ok(words('G-ANNO').includes('S-1'), `the tag's attribute (${words('G-ANNO')})`);
  assert.ok(words('G-ANNO').includes('M-101') && words('G-ANNO').includes('HVAC PLAN'), 'the sheet number and title from paper space');
  const g = page.glyphs.find((x) => x.u === '1' && x.oc === 'M-HVAC-DUCT');
  assert.ok(Math.abs(g.size * 0.718 - (9 / 96) * 72) < 1e-9, 'a 9" model text: its capitals 6.75 pt tall on the sheet (Helvetica\'s capitals are 0.718 of its size)');
  assert.deepEqual([g.dx, g.dy], [1, 0]);
  assert.equal(page.fonts[g.f].type, 'DXF');
  // the tag's circle (a block) through the viewport: Bezier curves on the insert's layer
  assert.ok(page.curves.some((c) => page.paths[c.p].oc === 'G-ANNO'), 'the tag circle drawn');
  // the bulge: a half circle as curves on the duct layer
  assert.ok(page.curves.filter((c) => page.paths[c.p].oc === 'M-HVAC-DUCT').length >= 2, 'the polyline\'s arc');
});

test('colours and clipping helpers', () => {
  assert.equal(aciColor(1), '#ff0000');
  assert.equal(aciColor(7), '#000000');
  assert.equal(aciColor(250), '#333333');
  assert.match(aciColor(30), /^#[0-9a-f]{6}$/);
  assert.deepEqual(clipSeg([-1, 0, 2, 0], [0, -1, 1, 1]), [0, 0, 1, 0]);
  assert.equal(clipSeg([2, 2, 3, 3], [0, 0, 1, 1]), null);
});

test('a drawing with no sheets: one page of its model space', () => {
  const t = D(0, 'SECTION', 2, 'ENTITIES', ...ent('LINE', { 8: 'L1', 10: 0, 20: 0, 11: 10, 21: 5 }), 0, 'ENDSEC', 0, 'EOF');
  const pages = dxfPages(t);
  assert.equal(pages.length, 1);
  assert.equal(pages[0].name, 'Model');
  // (with a margin round it as a sheet has: a tenth of its size and half an inch)
  const v = pages[0].page.view;
  assert.ok(Math.abs(v[2] - (7.5 + 2 * (0.75 + 36))) < 1e-9 && Math.abs(v[3] - (3.75 + 2 * (0.75 + 36))) < 1e-9, `plotted at 1/8" = 1'-0": 10" is 7.5 pt (${v})`);
  const line = pages[0].page.segs[0];
  assert.ok(Math.abs(line.x2 - line.x1 - 7.5) < 1e-9 && Math.abs(line.x1 - 36.75) < 1e-9);
  assert.equal(pages[0].page.viewports[0].ptPerFt, 9);
  const mm = dxfPages(D(0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES', ...ent('LINE', { 8: 'L1', 10: 0, 20: 0, 11: 3048, 21: 0 }), ...ent('LINE', { 8: 'L1', 10: 0, 20: 0, 11: 0, 21: 1 }), 0, 'ENDSEC', 0, 'EOF'));
  const seg = mm[0].page.segs.find((x) => x.y1 === x.y2);
  assert.ok(Math.abs(seg.x2 - seg.x1 - 90) < 1e-9, 'a model in millimetres: 10 ft (3048 mm) is 90 pt at 1/8"');
});

/** A sheet (layout S-1, 10" x 10" or as given) with these paper-space entities, these model entities, these layers. */
function sheetOf({ paper = [], model = [], layers = [], blocks = [], header = [], limits = [0, 0, 10, 10] } = {}) {
  return D(
    0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1015', 9, '$INSUNITS', 70, 1, ...header, 0, 'ENDSEC',
    0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', ...layers, 0, 'ENDTAB', 0, 'ENDSEC',
    0, 'SECTION', 2, 'BLOCKS', 0, 'BLOCK', 5, 'B1', 330, 'R9', 2, '*Paper_Space', 10, 0, 20, 0, 0, 'ENDBLK', ...blocks, 0, 'ENDSEC',
    0, 'SECTION', 2, 'ENTITIES', ...model, ...paper, 0, 'ENDSEC',
    0, 'SECTION', 2, 'OBJECTS',
    0, 'LAYOUT', 5, 'L1', 100, 'AcDbPlotSettings', 1, '', 100, 'AcDbLayout', 1, 'S-1', 71, 1, 10, limits[0], 20, limits[1], 11, limits[2], 21, limits[3], 330, 'R9',
    0, 'ENDSEC', 0, 'EOF',
  );
}
const P = (fields) => ({ 67: 1, 410: 'S-1', ...fields });

test('a layout kept in its own block (not the one open when the drawing was saved): a sheet of its own, in order', () => {
  const t = D(
    0, 'SECTION', 2, 'BLOCKS',
    0, 'BLOCK', 5, 'B1', 330, 'R9', 2, '*Paper_Space', 10, 0, 20, 0, 0, 'ENDBLK',
    0, 'BLOCK', 5, 'B3', 330, 'R11', 2, '*Paper_Space0', 10, 0, 20, 0,
    ...ent('LWPOLYLINE', { 8: 'G-ANNO', 67: 1, 90: 4, 70: 1, 10: [0, 34, 34, 0], 20: [0, 0, 22, 22] }),
    ...ent('TEXT', { 8: 'G-ANNO', 67: 1, 10: 30, 20: 1, 40: 0.5, 1: 'M-102' }),
    0, 'ENDBLK', 0, 'ENDSEC',
    0, 'SECTION', 2, 'ENTITIES',
    ...ent('LWPOLYLINE', { 8: 'G-ANNO', 67: 1, 410: 'M-101', 90: 4, 70: 1, 10: [0, 34, 34, 0], 20: [0, 0, 22, 22] }),
    ...ent('TEXT', { 8: 'G-ANNO', 67: 1, 410: 'M-101', 10: 30, 20: 1, 40: 0.5, 1: 'M-101' }),
    0, 'ENDSEC',
    0, 'SECTION', 2, 'OBJECTS',
    0, 'LAYOUT', 5, 'L2', 100, 'AcDbPlotSettings', 1, '', 100, 'AcDbLayout', 1, 'M-102', 71, 2, 330, 'R11',
    0, 'LAYOUT', 5, 'L1', 100, 'AcDbPlotSettings', 1, '', 100, 'AcDbLayout', 1, 'M-101', 71, 1, 330, 'R9',
    0, 'ENDSEC', 0, 'EOF',
  );
  const pages = dxfPages(t);
  assert.deepEqual(pages.map((p) => p.name), ['M-101', 'M-102']);
  const words = (pg) => pg.glyphs.map((g) => g.u).join('');
  assert.equal(words(pages[0].page), 'M-101');
  assert.equal(words(pages[1].page), 'M-102', 'the second sheet from its *Paper_Space0 block');
});

test('a viewport clipped to an outline, with a layer frozen in it', () => {
  const layers = [0, 'LAYER', 5, 'A1', 2, 'A', 70, 0, 62, 7, 6, 'CONTINUOUS', 370, 25, 0, 'LAYER', 5, 'B1', 2, 'B', 70, 0, 62, 7, 6, 'CONTINUOUS', 370, 50];
  const model = [...ent('LINE', { 8: 'A', 10: 0, 20: 0, 11: 960, 21: 0 }), ...ent('LINE', { 8: 'B', 10: 0, 20: 96, 11: 960, 21: 96 })];
  const vp = (frozen) => [
    // the clip outline: a triangle (1, 1) (11, 1) (1, 11) on the sheet
    ...ent('LWPOLYLINE', P({ 5: 'C1', 8: 'VP', 90: 3, 70: 1, 10: [1, 11, 1], 20: [1, 1, 11] })),
    ...ent('VIEWPORT', P({ 8: 'VP', 10: 6, 20: 6, 40: 10, 41: 10, 12: 480, 22: 48, 45: 960, 68: 2, 69: 2, 90: 65536, 340: 'C1', ...(frozen ? { 341: 'B1' } : {}) })),
  ];
  const segs = (frozen) => {
    const pg = dxfPages(sheetOf({ layers, model, paper: vp(frozen), limits: [0, 0, 12, 12] }))[0].page;
    return { A: pg.segs.filter((s) => pg.paths[s.p].oc === 'A'), B: pg.segs.filter((s) => pg.paths[s.p].oc === 'B'), pg };
  };
  const a = segs(true);
  // A at model y 0 -> the sheet's y 5.5"; the triangle's long side (x + y = 12) cuts it at x 6.5"
  assert.equal(a.A.length, 1);
  assert.deepEqual([a.A[0].x1, a.A[0].y1, a.A[0].x2, a.A[0].y2].map((v) => Math.round(v * 1000) / 1000), [72, 396, 468, 396], 'clipped to the outline, not the box');
  assert.equal(a.B.length, 0, 'B is frozen in the viewport');
  assert.deepEqual(a.pg.viewports[0].frozen, ['B']);
  assert.ok(a.pg.viewports[0].poly?.length === 3);
  const b = segs(false);
  assert.equal(b.B.length, 1, 'not frozen: drawn');
  // (B at model y 96 -> the sheet's y 6.5": inside the triangle up to x 5.5")
  assert.ok(Math.abs(Math.max(b.B[0].x1, b.B[0].x2) - 5.5 * 72) < 1e-6);
});

test('a hatch: its boundary loops (polyline and edges), not its elevation or seed points; a solid one is filled', () => {
  const hatch = [0, 'HATCH', 8, 'H', 10, 0, 20, 0, 30, 0, 210, 0, 220, 0, 230, 1, 2, 'SOLID', 70, 1, 71, 0, 91, 2,
    92, 2, 72, 0, 73, 1, 93, 4, 10, 0, 20, 0, 10, 10, 20, 0, 10, 10, 20, 10, 10, 0, 20, 10, 97, 0,
    92, 1, 93, 4, 72, 1, 10, 2, 20, 2, 11, 4, 21, 2, 72, 1, 10, 4, 20, 2, 11, 4, 21, 4, 72, 1, 10, 4, 20, 4, 11, 2, 21, 4, 72, 1, 10, 2, 20, 4, 11, 2, 21, 2, 97, 0,
    75, 0, 76, 1, 98, 1, 10, 5, 20, 5];
  const d = parseDxf(D(0, 'SECTION', 2, 'ENTITIES', ...hatch, 0, 'ENDSEC', 0, 'EOF'));
  const h = d.entities[0];
  assert.equal(h.solid, true);
  assert.equal(h.pattern, 'SOLID');
  assert.deepEqual(h.loops, [[[0, 0], [10, 0], [10, 10], [0, 10]], [[2, 2], [4, 2], [4, 4], [2, 4], [2, 2]]]);
  const pg = dxfPages(D(0, 'SECTION', 2, 'ENTITIES', ...hatch, 0, 'ENDSEC', 0, 'EOF'))[0].page;
  assert.equal(pg.paths.length, 1);
  assert.equal(pg.paths[0].paint, 'f');
  assert.equal(pg.paths[0].n, 8, 'both loops in one fill (the edge loop closes on its first point: no line of no length)');
  // an arc edge: a quarter circle as points along it
  const arc = parseDxf(D(0, 'SECTION', 2, 'ENTITIES', 0, 'HATCH', 8, 'H', 2, 'ANSI31', 70, 0, 91, 1,
    92, 1, 93, 2, 72, 1, 10, 0, 20, 0, 11, 1, 21, 0, 72, 2, 10, 0, 20, 0, 40, 1, 50, 0, 51, 90, 73, 1, 97, 0, 75, 0, 98, 0, 0, 'ENDSEC', 0, 'EOF')).entities[0];
  assert.equal(arc.solid, false);
  const last = arc.loops[0].at(-1);
  assert.ok(Math.abs(last[0]) < 1e-9 && Math.abs(last[1] - 1) < 1e-9, `the arc ends at 90 degrees (${last})`);
  assert.ok(arc.loops[0].every(([x, y]) => Math.hypot(x, y) <= 1 + 1e-9));
});

test('the plot: every colour black, greys and the architecture screened, pens by layer when the drawing has none', () => {
  const L = (name, color, extra = []) => [0, 'LAYER', 2, name, 70, 0, 62, color, 6, 'CONTINUOUS', 370, -3, ...extra];
  const layers = [...L('M-HVAC-SUPP', 2), ...L('M-HVAC-CDFF', 3), ...L('M-HVAC-ANNO', 4), ...L('A-WALL', 1), ...L('X-OTHER', 9),
    ...L('OFF', -7), ...L('NOPLOT', 7, [290, 0]), ...L('Defpoints', 7)];
  const model = ['M-HVAC-SUPP', 'M-HVAC-CDFF', 'M-HVAC-ANNO', 'A-WALL', 'X-OTHER', 'OFF', 'NOPLOT', 'Defpoints'].flatMap((n, i) => ent('LINE', { 8: n, 10: 0, 20: i * 10, 11: 100, 21: i * 10 }));
  model.push(...ent('LINE', { 8: 'X-OTHER', 420: 0xff0000, 10: 0, 20: 90, 11: 100, 21: 90 }), ...ent('LINE', { 8: 'X-OTHER', 420: 0x808080, 10: 0, 20: 100, 11: 100, 21: 100 }));
  const pages = dxfPages(D(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', ...layers, 0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES', ...model, 0, 'ENDSEC', 0, 'EOF'));
  assert.equal(pages.weights, false, 'no weights of its own');
  const pg = pages[0].page;
  const pen = (n, k = 0) => { const ps = pg.paths.filter((p) => p.oc === n); return ps[k] && { w: Math.round(ps[k].w * 1000) / 1000, color: ps[k].color }; };
  assert.deepEqual(pen('M-HVAC-SUPP'), { w: 1.2, color: '#000000' }, 'duct: heavy, black (yellow on screen)');
  assert.deepEqual(pen('M-HVAC-CDFF'), { w: 0.84, color: '#000000' }, 'air devices: a step finer');
  assert.deepEqual(pen('M-HVAC-ANNO'), { w: 0.24, color: '#000000' }, 'notes: fine');
  assert.deepEqual(pen('A-WALL'), { w: 0.24, color: '#979797' }, 'the architecture: fine, screened');
  assert.deepEqual(pen('X-OTHER'), { w: 0.709, color: '#c0c0c0' }, 'colour 9: its grey; the default 0.25 mm');
  assert.equal(pen('X-OTHER', 1).color, '#000000', 'a red true colour: black');
  assert.equal(pen('X-OTHER', 2).color, '#808080', 'a grey true colour: its grey');
  for (const n of ['OFF', 'NOPLOT', 'Defpoints']) assert.ok(!pg.paths.some((p) => p.oc === n), `${n} is not plotted`);
  assert.equal(plotColor(7, null, 'M-HVAC-DUCT'), '#000000');
  assert.equal(plotColor(7, null, 'ARCH|A-WALL'), '#979797', 'an outside reference\'s architecture layer');
  assert.equal(penClass('ARCH$0$A-DOOR'), 'arch');
  assert.equal(penClass('M-HVAC-RGRL'), 'device');
  assert.equal(plotChar('\u2300'), '?', 'a character the standard font cannot write');
  assert.equal(plotChar('\u00D8'), '\u00D8');
});

test('text set where a DXF sets it: alignments, fit, MTEXT wrapped at its width', () => {
  const T = (s, fields) => ent('TEXT', P({ 8: 'T', 40: 0.718, 1: s, ...fields }));
  const paper = [
    ...T('AB', { 10: 1, 20: 1 }),
    ...T('CD', { 10: 0, 20: 0, 11: 5, 21: 5, 72: 1 }),
    ...T('EF', { 10: 0, 20: 0, 11: 9, 21: 2, 72: 2 }),
    ...T('GH', { 10: 0, 20: 0, 11: 5, 21: 8, 72: 4 }),
    ...T('JK', { 10: 0, 20: 0, 11: 1, 21: 9, 72: 0, 73: 3 }),
    ...T('AB', { 8: 'FIT', 10: 1, 20: 6, 11: 4, 21: 6, 72: 5 }),
    ...ent('MTEXT', P({ 8: 'M', 10: 1, 20: 9.5, 40: 0.718, 41: 3.5, 71: 1, 1: 'AAA BBB CCC' })),
  ];
  const pg = dxfPages(sheetOf({ paper }))[0].page;
  const at = (ch, oc = 'T') => { const g = pg.glyphs.find((x) => x.u === ch && x.oc === oc); return g && [Math.round(g.x * 1000) / 1000, Math.round(g.y * 1000) / 1000]; };
  const A = 0.667 * 72; // Helvetica's A (and B, E, F...) at 72 pt
  assert.deepEqual(at('A'), [72, 72], 'left on its baseline: the text\'s capitals 0.718" tall make a 72 pt font');
  assert.deepEqual(at('B'), [Math.round((72 + A) * 1000) / 1000, 72]);
  assert.deepEqual(at('C'), [Math.round((360 - (0.722 + 0.722) * 36) * 1000) / 1000, 360], 'centred on its second point');
  assert.deepEqual(at('E'), [Math.round((648 - (0.667 + 0.611) * 72) * 1000) / 1000, 144], 'right');
  assert.deepEqual(at('G'), [Math.round((360 - (0.778 + 0.722) * 36) * 1000) / 1000, Math.round((576 - 72 * 0.718 / 2) * 1000) / 1000], 'middle: centred both ways');
  assert.deepEqual(at('J'), [72, Math.round((648 - 72 * 0.718) * 1000) / 1000], 'top: its capitals hang from the point');
  const fit = pg.glyphs.filter((g) => g.oc === 'FIT');
  assert.ok(Math.abs(fit[1].x - 180) < 1e-6, `fit: stretched between its points (B at ${fit[1].x})`);
  const fitRun = pg.texts.find((t) => t.oc === 'FIT');
  assert.ok(Math.abs(fitRun.wf - 216 / (2 * A)) < 1e-9, 'its width factor as the line\'s horizontal scaling');
  const rows = [...new Set(pg.glyphs.filter((g) => g.oc === 'M').map((g) => Math.round(g.y * 1000) / 1000))];
  assert.equal(rows.length, 3, `MTEXT wrapped into three lines (${rows})`);
  assert.ok(Math.abs(rows[0] - (684 - 72 * 0.718)) < 1e-6 && Math.abs(rows[0] - rows[1] - (5 / 3) * 0.718 * 72) < 1e-6, 'its first baseline under its top, the lines 5/3 of the height apart');
  assert.deepEqual(pg.texts.filter((t) => t.oc === 'M').map((t) => t.s), ['AAA', 'BBB', 'CCC']);
});

test('clipping to an outline that turns back on itself; outside references named', () => {
  const U = { box: [0, 0, 10, 10], poly: [[0, 0], [10, 0], [10, 10], [7, 10], [7, 3], [3, 3], [3, 10], [0, 10]] };
  assert.deepEqual(clipToRegion([-1, 6, 11, 6], U), [[0, 6, 3, 6], [7, 6, 10, 6]], 'two pieces across a U');
  assert.deepEqual(clipToRegion([-1, 1, 11, 1], U), [[0, 1, 10, 1]]);
  assert.deepEqual(clipToRegion([5, 5, 5, 9], U), [], 'in the U\'s gap');
  const pages = dxfPages(D(0, 'SECTION', 2, 'BLOCKS', 0, 'BLOCK', 2, 'ARCH', 70, 4, 1, 'C:\\jobs\\A-FP01.dwg', 10, 0, 20, 0, 0, 'ENDBLK', 0, 'ENDSEC',
    0, 'SECTION', 2, 'ENTITIES', ...ent('INSERT', { 8: '0', 2: 'ARCH', 10: 0, 20: 0 }), ...ent('LINE', { 8: 'M', 10: 0, 20: 0, 11: 10, 21: 0 }), ...ent('LINE', { 8: 'M', 10: 0, 20: 0, 11: 0, 21: 10 }), 0, 'ENDSEC', 0, 'EOF'));
  assert.deepEqual(pages.xrefs, ['C:\\jobs\\A-FP01.dwg']);
});

test('a table (its drawn block), a leader and a multileader (its text, its leader and landing) are drawn', () => {
  const blocks = [0, 'BLOCK', 2, '*T1', 70, 1, 10, 0, 20, 0,
    ...ent('LWPOLYLINE', { 8: 'M-SCHD', 90: 4, 70: 1, 10: [0, 4, 4, 0], 20: [0, 0, -1, -1] }),
    ...ent('MTEXT', { 8: 'M-SCHD', 10: 0.1, 20: -0.1, 40: 0.15, 71: 1, 1: 'VAV-1' }),
    0, 'ENDBLK'];
  const mleader = [0, 'MULTILEADER', 8, 'M-ANNO', 300, 'CONTEXT_DATA{', 40, 1, 10, 0, 20, 0, 30, 0, 41, 0.15, 290, 1,
    304, '{\\fArial|b0;12"x10"}', 12, 6, 22, 3, 32, 0, 13, 1, 23, 0, 33, 0, 43, 0, 171, 1,
    302, 'LEADER{', 290, 1, 291, 1, 10, 5.5, 20, 2.9, 30, 0, 11, 1, 21, 0, 31, 0, 90, 0, 40, 0.25,
    304, 'LEADER_LINE{', 10, 4, 20, 2, 30, 0, 91, 0, 305, '}', 303, '}', 301, '}'];
  const paper = [
    ...ent('ACAD_TABLE', P({ 8: 'M-SCHD', 2: '*T1', 10: 1, 20: 9, 11: 1, 21: 0 })),
    ...ent('LEADER', P({ 8: 'M-ANNO', 71: 1, 76: 3, 10: [1, 2, 3], 20: [1, 2, 2] })),
    ...mleader, 67, 1, 410, 'S-1',
  ];
  // (the multileader's 67 / 410 after its context data is still its own: entity fields are read wherever they sit)
  const pg = dxfPages(sheetOf({ paper, blocks }))[0].page;
  const words = (oc) => pg.glyphs.filter((g) => g.oc === oc).map((g) => g.u).join('');
  assert.equal(words('M-SCHD'), 'VAV-1', 'the table\'s text from its block');
  const box = pg.segs.filter((sg) => pg.paths[sg.p].oc === 'M-SCHD');
  assert.equal(box.length, 4);
  assert.ok(box.some((sg) => Math.abs(sg.x1 - 72) < 1e-6 && Math.abs(sg.y1 - 9 * 72) < 1e-6), 'placed at its insertion point');
  const lead = pg.paths.filter((p) => p.oc === 'M-ANNO');
  assert.equal(lead.length, 2, 'the leader and the multileader\'s one leader line');
  assert.equal(words('M-ANNO'), '12"x10"', 'the multileader\'s text, its formatting out');
  const ml = pg.segs.filter((sg) => pg.paths[sg.p] === lead[1]);
  assert.equal(ml.length, 2, 'from its arrow to its last point, then its landing');
  assert.ok(Math.abs(ml[1].x2 - (5.5 + 0.25) * 72) < 1e-6, 'the landing: the dogleg times its length');
  const g = pg.glyphs.find((x) => x.oc === 'M-ANNO');
  assert.ok(Math.abs(g.x - 6 * 72) < 1e-6 && Math.abs(g.y - (3 - 0.15) * 72) < 1e-6, `its text at its place, top left (${g.x}, ${g.y})`);
});
