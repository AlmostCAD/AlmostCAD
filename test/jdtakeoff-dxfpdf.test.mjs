// A DXF drawing read as a drawing set (#89): plotted as a PDF with its layers (dxfpdf.js), then read by the engine as
// any set is. The made-up sample set written both ways (tools/jdtakeoff-fixtures.py, sample-set.pdf and --dxf
// sample-set.dxf: the plan in model space through a viewport at 1/8" = 1'-0") reads the same from either; what only a
// DXF can say (its layouts' names, its viewports' scales, its layers, the drawings it points at) is used and said.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isDxf, dxfText, dxfToPdf } from '../src/jdtakeoff/engine/dxfpdf.js';

const fixture = (f) => new Uint8Array(fs.readFileSync(new URL(`./fixtures/jdtakeoff/${f}`, import.meta.url)));
const D = (...rows) => `${rows.flat().map(String).join('\n')}\n`;
const bytesOf = (s) => new TextEncoder().encode(s);
let engine = null;
const load = async () => (engine ||= { pdfjs: await import('pdfjs-dist/legacy/build/pdf.mjs'), ...(await import('../src/jdtakeoff/engine/index.js')) });

test('a DXF is told by its text; its code page and version say how to read it; a binary DXF is refused with the way out', () => {
  assert.equal(isDxf(fixture('sample-set.dxf')), true);
  assert.equal(isDxf(fixture('sample-set.pdf')), false);
  assert.equal(isDxf(bytesOf('999\r\ndxfrw 0.6\r\n  0\r\nSECTION\r\n  2\r\nHEADER\r\n')), true, 'a comment first');
  assert.equal(isDxf(bytesOf('AutoCAD Binary DXF\r\n\x1a\0')), true);
  assert.throws(() => dxfText(bytesOf('AutoCAD Binary DXF\r\n\x1a\0')), /binary DXF: save the drawing as an ASCII DXF/);
  // a DXF of release 2000 in ANSI_1252: byte 0xD8 is Ø; release 2007 on: UTF-8
  const old = new Uint8Array([...bytesOf('0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1015\n9\n$DWGCODEPAGE\n3\nANSI_1252\n0\nENDSEC\n0\nEOF\n12"'), 0xd8]);
  assert.ok(dxfText(old).endsWith('12"Ø'));
  const utf = bytesOf('0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1032\n0\nENDSEC\n0\nEOF\n12"Ø');
  assert.ok(dxfText(utf).endsWith('12"Ø'));
});

test('the plot: one page a sheet, a PDF layer for each drawing layer, the text live', async () => {
  const { pdfjs } = await load();
  const out = await dxfToPdf(fixture('sample-set.dxf'), { title: 'sample-set.dxf' });
  assert.deepEqual(out.pages.map((p) => p.name), ['M-001', 'M-101', 'M-601']);
  assert.deepEqual(out.pages.map((p) => p.views.length), [0, 1, 0], 'M-101\'s viewport');
  assert.equal(out.pages[1].views[0].scale, '1/8" = 1\'-0"');
  assert.ok(Math.abs(out.pages[1].views[0].ptPerFt - 9) < 1e-6, 'its scale from the viewport\'s own numbers');
  assert.equal(out.weights, true);
  assert.ok(out.layers.includes('M-HVAC-DUCT') && out.layers.includes('A-WALL') && !out.layers.includes('VIEWPORT'), `the layers drawn (${out.layers})`);
  const task = pdfjs.getDocument({ data: out.bytes.slice(), verbosity: 0 });
  const doc = await task.promise;
  assert.equal(doc.numPages, 3);
  const page = await doc.getPage(2);
  assert.deepEqual(page.view, [0, 0, 2448, 1584], '34" x 22"');
  const text = (await page.getTextContent()).items.map((i) => i.str).join(' ');
  assert.ok(/16"x12" SA/.test(text) && /M-101/.test(text) && /10"Ø/.test(text), `live text (${text.slice(0, 120)}...)`);
  const cfg = await doc.getOptionalContentConfig();
  const names = [...cfg].map(([, g]) => g.name);
  assert.ok(names.includes('M-HVAC-DUCT') && names.includes('A-WALL'), `the PDF's layers (${names})`);
  // the same drawing plots the same PDF
  const again = await dxfToPdf(fixture('sample-set.dxf'), { title: 'sample-set.dxf' });
  assert.equal(Buffer.compare(Buffer.from(again.bytes), Buffer.from(out.bytes)), 0);
  await task.destroy();
});

test('the sample set reads the same from its DXF as from its PDF', async () => {
  const { pdfjs, readSet } = await load();
  const a = await readSet(fixture('sample-set.pdf'), { pdfjs });
  const b = await readSet(fixture('sample-set.dxf'), { pdfjs });
  try {
    assert.ok(b.dxf && b.dxf.pdf.length > 1000, 'the PDF it was plotted as, kept with the reading');
    const sheet = (s) => ({ number: s.number, title: s.title, kind: s.kind, views: (s.views || []).map((v) => [v.title, v.scale, v.ptPerFt]) });
    assert.deepEqual(b.sheets.map(sheet), a.sheets.map(sheet));
    const sched = (s) => ({ kind: s.kind, title: s.title, rows: s.rows.map((r) => [r.tag, JSON.stringify(r.values)]) });
    assert.deepEqual(b.schedules.map(sched), a.schedules.map(sched));
    assert.deepEqual(b.airTypes, a.airTypes);
    assert.equal(b.plans.length, a.plans.length);
    const r1 = (v) => Math.round(v * 10) / 10;
    const plan = (p) => ({
      sheet: p.sheet, view: p.view, ptPerFt: p.ptPerFt,
      rooms: p.rooms.map((r) => [r.number, r.name]),
      devices: p.devices.map((d) => [d.letter, d.cfm, d.diag, r1(d.cx), r1(d.cy)]),
      vavs: (p.vavs || []).map((v) => [v.tag]),
      runs: p.runs.map((r) => [r.sys, JSON.stringify(r.size), r.pts?.length]),
    });
    assert.deepEqual(b.plans.map(plan), a.plans.map(plan));
    assert.ok(b.plans[0].runs.length >= 3 && b.plans[0].devices.length >= 4, 'a real reading, not two empty ones');
    // only the PDF's text was dead (its fonts' glyphs read it); the DXF's is the drawing's own
    assert.ok(a.flags.some((f) => /no character map/.test(f)) && !b.flags.some((f) => /no character map/.test(f)));
  } finally {
    await a.close(); await b.close();
  }
});

/** A one-sheet drawing: layout "Layout1" holding a viewport at 1/8" onto model space's duct, and no title block. */
function bareSheet({ weights = true, xref = false } = {}) {
  const L = (name, lw) => [0, 'LAYER', 2, name, 70, 0, 62, 7, 6, 'CONTINUOUS', 370, weights ? lw : -3];
  const line = (layer, x1, y1, x2, y2) => [0, 'LINE', 8, layer, 10, x1, 20, y1, 11, x2, 21, y2];
  const model = [];
  // a 12" duct 40 ft long, a 10" branch off it 12 ft long (model inches)
  model.push(...line('M-HVAC-DUCT', 0, 0, 480, 0), ...line('M-HVAC-DUCT', 0, 12, 200, 12), ...line('M-HVAC-DUCT', 210, 12, 480, 12));
  model.push(...line('M-HVAC-DUCT', 200, 12, 200, 156), ...line('M-HVAC-DUCT', 210, 12, 210, 156));
  model.push(0, 'TEXT', 8, 'M-HVAC-ANNO', 10, 300, 20, 20, 40, 6, 1, '12"x10"', 0, 'TEXT', 8, 'M-HVAC-ANNO', 10, 220, 20, 90, 40, 6, 1, '10"x8"');
  return D(
    0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1015', 9, '$INSUNITS', 70, 1, 0, 'ENDSEC',
    0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', ...L('M-HVAC-DUCT', 50), ...L('M-HVAC-ANNO', 18), ...L('VP', 25), 0, 'ENDTAB', 0, 'ENDSEC',
    0, 'SECTION', 2, 'BLOCKS', 0, 'BLOCK', 330, 'R9', 2, '*Paper_Space', 10, 0, 20, 0, 0, 'ENDBLK',
    ...(xref ? [0, 'BLOCK', 2, 'XREF-ARCH', 70, 4, 1, '..\\backgrounds\\A-101.dwg', 10, 0, 20, 0, 0, 'ENDBLK'] : []), 0, 'ENDSEC',
    0, 'SECTION', 2, 'ENTITIES', ...model,
    ...(xref ? [0, 'INSERT', 8, '0', 2, 'XREF-ARCH', 10, 0, 20, 0] : []),
    0, 'LWPOLYLINE', 8, 'VP', 67, 1, 410, 'Layout1', 90, 4, 70, 1, 10, 0.5, 20, 0.5, 10, 16.5, 20, 0.5, 10, 16.5, 20, 10.5, 10, 0.5, 20, 10.5,
    0, 'VIEWPORT', 8, 'VP', 67, 1, 410, 'Layout1', 10, 8.5, 20, 5.5, 40, 16, 41, 10, 12, 240, 22, 60, 45, 960, 68, 2, 69, 2,
    0, 'ENDSEC',
    0, 'SECTION', 2, 'OBJECTS', 0, 'LAYOUT', 100, 'AcDbPlotSettings', 1, '', 100, 'AcDbLayout', 1, 'Layout1', 71, 1, 10, 0, 20, 0, 11, 17, 21, 11, 330, 'R9', 0, 'ENDSEC',
    0, 'EOF',
  );
}

test('what only the DXF says: a sheet with no title block is named by its layout, its viewport gives the scale, its duct layers make it a plan', async () => {
  const { pdfjs, readSet } = await load();
  const r = await readSet(bytesOf(bareSheet()), { pdfjs });
  try {
    const s = r.sheets[0];
    assert.equal(s.number, 'Layout1');
    assert.equal(s.numberFrom, 'layout');
    assert.equal(s.kind, 'plan', 'its duct layers inside a scaled view');
    assert.equal(s.views.length, 1);
    assert.equal(s.views[0].scale, '1/8" = 1\'-0"');
    assert.equal(r.plans.length, 1, 'the view read for its duct');
    assert.ok(r.plans[0].runs.length >= 1, `duct runs read (${r.plans[0].runs.length})`);
    assert.ok(r.flags.some((f) => /Layout1: no sheet number was found/.test(f)), r.flags.join(' / '));
  } finally { await r.close(); }
});

test('a drawing with no weights of its own, and one pointing at others: plotted with pens by layer, and said', async () => {
  const { pdfjs, readSet } = await load();
  const r = await readSet(bytesOf(bareSheet({ weights: false, xref: true })), { pdfjs });
  try {
    assert.equal(r.dxf.weights, false);
    assert.ok(r.flags.some((f) => /gives its lines no weights of their own: it was plotted with pens by layer/.test(f)));
    assert.ok(r.flags.some((f) => /points at another drawing it does not hold \(A-101\.dwg\)/.test(f)), r.flags.join(' / '));
    assert.ok(r.plans[0].runs.length >= 1, 'the duct still read: its layer\'s pen is the heavy one');
  } finally { await r.close(); }
});

test('a drawing with no layouts: its model plotted at 1/8" = 1\'-0" and read as a plan view', async () => {
  const { pdfjs, readSet } = await load();
  const text = bareSheet().replace(/0\nLWPOLYLINE\n8\nVP\n67\n1[\s\S]*?(?=0\nENDSEC\n0\nSECTION\n2\nOBJECTS)/, '').replace(/0\nSECTION\n2\nOBJECTS[\s\S]*?0\nENDSEC\n/, '');
  const r = await readSet(bytesOf(text), { pdfjs });
  try {
    assert.equal(r.pages, 1);
    assert.equal(r.sheets[0].views[0].title, 'Model');
    assert.equal(r.sheets[0].views[0].ptPerFt, 9);
    assert.equal(r.sheets[0].kind, 'plan');
    assert.ok(r.plans[0].runs.length >= 1);
  } finally { await r.close(); }
});

test('an R12 drawing (no layouts) whose paper space holds the sheet plots that sheet on its paper limits', async () => {
  const { dxfPages } = await import('../src/jdtakeoff/engine/dxfpage.js');
  const line = (x1, y1, x2, y2) => [0, 'LINE', 8, 'BORDER', 67, 1, 10, x1, 20, y1, 11, x2, 21, y2];
  const text = D(
    0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$PLIMMIN', 10, 0, 20, 0, 9, '$PLIMMAX', 10, 36, 20, 24, 0, 'ENDSEC',
    0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 0, 'LAYER', 2, 'BORDER', 70, 0, 62, 7, 6, 'CONTINUOUS', 0, 'ENDTAB', 0, 'ENDSEC',
    0, 'SECTION', 2, 'ENTITIES', ...line(1, 1, 35, 1), ...line(35, 1, 35, 23), ...line(35, 23, 1, 23), ...line(1, 23, 1, 1),
    0, 'TEXT', 8, 'BORDER', 67, 1, 10, 28, 20, 2, 40, 0.25, 1, 'M-101', 0, 'ENDSEC', 0, 'EOF',
  );
  const pages = dxfPages(text);
  assert.equal(pages.length, 1);
  assert.equal(pages[0].name, 'Paper space');
  // the paper limits are the sheet: 36" x 24"
  assert.deepEqual(pages[0].page.view.map((v) => Math.round(v)), [0, 0, 2592, 1728]);
});
