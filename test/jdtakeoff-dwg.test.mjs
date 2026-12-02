// A DWG drawing read by AlmostTakeoff itself (0.61.0): CadCraft's cc-dwg reader
// (engine/ccdwg) turns it into its drawing model, engine/dwg.js puts that in the DXF reader's shape, and it is plotted
// and read as a DXF is. The made-up sample set as an AutoCAD 2018 DWG (test/fixtures/jdtakeoff/sample-set.dwg, written
// from sample-set.dxf by CadCraft's own DWG writer: tools/jdtakeoff-dwg-fixture.mjs) reads exactly as its DXF does; an
// older or a newer DWG, or a broken one, is refused with what it is (the desktop app then has LibreDWG convert it); another
// program's own objects (AutoCAD MEP's duct, say) are counted and said, never dropped without a word.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isDwg, looksDwg, dwgToDxf, modelToDxf, DWG_NAMES } from '../src/jdtakeoff/engine/dwg.js';

const fixture = (f) => new Uint8Array(fs.readFileSync(new URL(`./fixtures/jdtakeoff/${f}`, import.meta.url)));
let engine = null;
const load = async () => (engine ||= { pdfjs: await import('pdfjs-dist/legacy/build/pdf.mjs'), ...(await import('../src/jdtakeoff/engine/index.js')) });
const head = (code) => { const b = new Uint8Array(4096); for (let i = 0; i < 6; i++) b[i] = code.charCodeAt(i); return b; };

test('a DWG is told by its first six bytes: R13 to 2018 are read here, the others are DWGs this reader does not read', () => {
  assert.equal(isDwg(fixture('sample-set.dwg')), true);
  for (const c of ['AC1012', 'AC1014', 'AC1015', 'AC1018', 'AC1021', 'AC1024', 'AC1027', 'AC1032']) assert.equal(isDwg(head(c)), true, c);
  for (const c of ['AC1009', 'AC1006', 'AC2.10', 'AC1040']) { assert.equal(isDwg(head(c)), false, c); assert.equal(looksDwg(head(c)), true, c); }
  assert.equal(looksDwg(fixture('sample-set.dxf')), false);
  assert.equal(isDwg(fixture('sample-set.pdf')), false);
  assert.equal(isDwg(new Uint8Array([0x41, 0x43, 0x31])), false);
  assert.equal(DWG_NAMES.AC1032, 'AutoCAD 2018');
  assert.equal(DWG_NAMES.AC1009, 'AutoCAD R11 / R12');
});

test('the DWG model in the DXF reader\'s shape: its layers, layouts, model and sheets, text and viewports', () => {
  const r = dwgToDxf(fixture('sample-set.dwg'));
  assert.equal(r.error, undefined);
  assert.equal(r.version, 'AC1032');
  const d = r.dxf;
  assert.deepEqual(d.layouts.map((l) => l.name), ['Model', 'M-001', 'M-101', 'M-601']);
  assert.ok(d.layers.has('M-HVAC-DUCT') && d.layers.has('G-ANNO-TTLB'));
  const paper = d.entities.filter((e) => e.paper);
  assert.ok(paper.every((e) => e.layout === 'M-001'), 'the active sheet\'s entities carry its name');
  assert.ok(paper.some((e) => e.type === 'TEXT' && e.text === 'SAMPLE MECHANICAL SET'));
  assert.ok(d.entities.filter((e) => !e.paper && e.type === 'LINE').length >= 100, 'the plan in model space');
  // the other sheets are their paper blocks, each with its viewport numbered from 1 (the sheet's own)
  const m101 = [...d.blocks.values()].find((b) => b.layout === 'M-101');
  const vps = m101.entities.filter((e) => e.type === 'VIEWPORT');
  assert.ok(vps.length >= 1 && vps[0].id === 1);
  assert.deepEqual(r.undrawn, []);
});

test('the sample set reads the same from its DWG as from its DXF', async () => {
  const { pdfjs, readSet } = await load();
  const a = await readSet(fixture('sample-set.dxf'), { pdfjs });
  const steps = [];
  const b = await readSet(fixture('sample-set.dwg'), { pdfjs, onProgress: (s) => { if (!steps.includes(s)) steps.push(s); } });
  try {
    assert.deepEqual(steps.slice(0, 3), ['dwg', 'plot', 'sheets']);
    assert.deepEqual(b.dwg, { version: 'AC1032', name: 'AutoCAD 2018', notes: [], undrawn: [] });
    assert.ok(b.dxf && b.dxf.pdf.length > 1000, 'the PDF its sheets were plotted as, kept with the reading');
    const sheet = (s) => ({ number: s.number, title: s.title, kind: s.kind, views: (s.views || []).map((v) => [v.title, v.scale, v.ptPerFt]) });
    assert.deepEqual(b.sheets.map(sheet), a.sheets.map(sheet));
    const sched = (s) => ({ kind: s.kind, title: s.title, rows: s.rows.map((r) => [r.tag, JSON.stringify(r.values)]) });
    assert.deepEqual(b.schedules.map(sched), a.schedules.map(sched));
    assert.deepEqual(b.airTypes, a.airTypes);
    const r1 = (v) => Math.round(v * 10) / 10;
    const plan = (p) => ({
      sheet: p.sheet, view: p.view, ptPerFt: p.ptPerFt,
      rooms: p.rooms.map((r) => [r.number, r.name]),
      devices: p.devices.map((d) => [d.letter, d.cfm, d.diag, r1(d.cx), r1(d.cy)]),
      runs: p.runs.map((r) => [r.sys, JSON.stringify(r.size), r.pts?.length]),
    });
    assert.deepEqual(b.plans.map(plan), a.plans.map(plan));
    assert.ok(b.plans[0].runs.length >= 3 && b.plans[0].devices.length >= 4, 'a real reading, not two empty ones');
    assert.deepEqual(b.flags, a.flags);
  } finally { await a.close(); await b.close(); }
});

test('a DWG this reader does not read is refused with what it is; a broken one says the reader could not read it', async () => {
  const { pdfjs, readSet } = await load();
  await assert.rejects(readSet(head('AC1009'), { pdfjs }), (e) => e.dwg === 'old' && /an AutoCAD R11 \/ R12 drawing: AlmostTakeoff's own DWG reader reads AutoCAD R13 \(1994\) and newer/.test(e.message));
  await assert.rejects(readSet(head('AC1040'), { pdfjs }), (e) => e.dwg === 'newer' && /newer kind than AutoCAD 2018's \(AC1040\)/.test(e.message));
  // the sample DWG with everything after its file header gone
  const broken = fixture('sample-set.dwg').slice();
  broken.fill(0, 0x80);
  await assert.rejects(readSet(broken, { pdfjs }), (e) => e.dwg === 'failed' && /^AlmostTakeoff's own DWG reader could not read it \(/.test(e.message));
});

test('another program\'s own objects are counted by name (model, sheets and blocks), not drawn, and said in the flags', async () => {
  // a made-up model: a line, two AutoCAD MEP ducts and a proxy in model space, one more duct in a block
  const ent = (type, extra = {}) => ({ type, layer: 'M-DUCT', color: { index: 256 }, handle: String(Math.random()), ...extra });
  const m = {
    version: 'AC1027', header: { INSUNITS: 1 }, tables: { layers: [{ name: '0' }, { name: 'M-DUCT', color: { index: 3 } }], styles: [] },
    blocks: [
      { name: '*Model_Space', record: '1F', entities: [ent('LINE', { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }), ent('UNKNOWN', { dxfName: 'AECB_DUCT' }), ent('UNKNOWN', { dxfName: 'AECB_DUCT' }), ent('ACAD_PROXY_ENTITY')] },
      { name: '*Paper_Space', record: '1B', entities: [] },
      { name: 'RUN-1', record: '30', entities: [ent('UNKNOWN', { dxfName: 'AECB_DUCT' })] },
    ],
    layouts: [{ name: 'Model', block: '1F', tabOrder: 0 }, { name: 'Layout1', block: '1B', tabOrder: 1 }],
    report: { notes: [], counts: {}, unknown: { AECB_DUCT: 3 } },
  };
  const r = modelToDxf(m);
  assert.deepEqual(r.undrawn, [['AECB_DUCT', 3], ['ACAD_PROXY_ENTITY', 1]]);
  assert.equal(r.dxf.entities.length, 4);
  assert.deepEqual(r.dxf.entities.slice(1).map((e) => e.type), ['UNKNOWN', 'UNKNOWN', 'UNKNOWN']);
  assert.deepEqual(r.dxf.entities[0].a, [0, 0]);
  assert.deepEqual(r.dxf.entities[0].b, [10, 0]);
  assert.equal(r.dxf.layers.get('M-DUCT').color, 3);
  assert.match(r.notes.join(' '), /DWG objects not read: AECB_DUCT 3/);
});
