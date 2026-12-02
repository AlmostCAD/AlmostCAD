// IFC models into the takeoff (round 9, #1): src/jdtakeoff/engine/ifc.js reads an IFC4 file (STEP) into the HVAC
// model, ifcTakeoff.js puts it together into the design takeoff. A made-up model written here: an air handler, a main
// joined by a coupling and turned by an elbow into a bullhead tee, a takeoff on the main's side to a VAV box, the box's
// discharge with a diffuser's runout, a return duct and a pipe to be left out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStep, parseArgs, readIfc, parseSizeText, sysOf } from '../src/jdtakeoff/engine/ifc.js';
import { takeoffFromIfc, ifcStoreys } from '../src/jdtakeoff/engine/ifcTakeoff.js';

const near = (a, b, tol = 1e-6, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}${a} != ${b}`);
import { model, M } from './fixtures/ifc-made-up.mjs';

test('STEP: arguments, strings with escapes, typed values, comments', () => {
  assert.deepEqual(parseArgs(`('It''s',$,*,.T.,#12,(1.5,-2.E-1),IFCLABEL('x'),'\\X2\\00F8\\X0\\')`), ["It's", null, '*', { enum: 'T' }, { ref: 12 }, [1.5, -0.2], { type: 'IFCLABEL', value: 'x' }, 'ø']);
  const m = parseStep("ISO-10303-21;\nDATA;\n#1= IFCWALL('a;b',$);\n/* note; */\n#2=IFCX(\n#1);\nENDSEC;");
  assert.deepEqual([...m.keys()], [1, 2]);
  assert.equal(m.get(1).args[0], 'a;b');
});

test('sizes and systems in Revit\'s words', () => {
  assert.deepEqual(parseSizeText('24"x12"'), { shape: 'rect', w: 24, d: 12 });
  assert.deepEqual(parseSizeText('10"ø'), { shape: 'round', w: 10, d: 10 });
  assert.deepEqual(parseSizeText('600x300', true), { shape: 'rect', w: 600 / 25.4, d: 300 / 25.4 });
  assert.deepEqual([sysOf('Supply Air 1'), sysOf('RA 2'), sysOf('EXHAUSTAIR'), sysOf('Outside Air'), sysOf('Domestic Cold Water')], ['SA', 'RA', 'EA', 'OA', null]);
});

test('readIfc: the storey, the units in feet, every piece with its size, system and connections; the pipe left out', () => {
  const m = readIfc(model());
  near(m.unit, 1 / M, 1e-9, 'feet per metre ');
  assert.deepEqual(m.storeys.map((s) => s.name), ['Level 1']);
  const kinds = {};
  for (const e of m.elements) kinds[e.kind] = (kinds[e.kind] || 0) + 1;
  assert.deepEqual(kinds, { equipment: 1, segment: 9, fitting: 5, vav: 1, terminal: 2 });
  const d1 = m.elements.find((e) => e.name === 'Duct 1');
  assert.deepEqual(d1.size, { shape: 'rect', w: 24, d: 12 });
  near(d1.axis.a[0], 0, 1e-6); near(d1.axis.b[0], 16, 1e-6); near(d1.axis.b[2], 10, 1e-6);
  assert.equal(d1.sys, 'SA');
  assert.deepEqual(m.elements.find((e) => e.name === 'Duct 6').size, { shape: 'round', w: 8, d: 8 });
  assert.equal(m.elements.find((e) => e.name === 'Duct 9').sys, 'RA');
  assert.equal(m.elements.find((e) => e.kind === 'vav').tag, 'VAV-1');
  assert.equal(m.links.length, 2);
  assert.ok(!m.elements.some((e) => /Pipe/.test(e.name)));
});

test('takeoffFromIfc: the duct lines, their ends, the box, the runout as the diffuser\'s feed', () => {
  const m = readIfc(model());
  assert.deepEqual(ifcStoreys(m).map((s) => [s.name, s.ducts]), [['Level 1', 9]]);
  const t = takeoffFromIfc(m, { name: 'Made-up Office' });
  const byStart = (k) => t.runs.filter((r) => r.start.k === k);
  // the main: from the unit, through the coupling (one piece), turned by the elbow, into the bullhead tee
  const main = t.runs.find((r) => r.start.k === 'unit');
  assert.equal(main.start.tag, 'AHU-1');
  assert.deepEqual(main.pts, [[0, 0], [30, 0], [30, 19]]);
  assert.deepEqual(main.sizes, [[24, 12], [18, 12]]);
  assert.deepEqual(main.zs, [10, 10]);
  assert.equal(main.end.k, 'tee');
  const outs = byStart('tee');
  assert.equal(outs.length, 2);
  assert.deepEqual(main.end.with.sort(), outs.map((r) => r.id).sort());
  // the branch off the main's side to the box's inlet, the box's discharge
  const inlet = t.runs.find((r) => r.end.k === 'vav_in');
  assert.deepEqual([inlet.start.k, inlet.start.on, inlet.end.tag, inlet.sizes[0]], ['tap', main.id, 'VAV-1', [8]]);
  const dis = t.runs.find((r) => r.start.k === 'vav_out');
  assert.deepEqual([dis.start.tag, dis.sizes[0], dis.end.k], ['VAV-1', [12, 8], 'cap']);
  assert.deepEqual(t.vavs.map((v) => [v.tag, v.xy, v.inlet]), [['VAV-1', [10, 13], 8]]);
  // the diffuser fed by its runout off the discharge; the return grille at the end of the return duct
  const dif = t.terminals.find((x) => x.sys === 'SA');
  // (round 9 #82: its tap on the discharge's side, through the takeoff - the runout started the takeoff's 6" off it)
  assert.deepEqual([dif.xy, dif.feed?.run, dif.feed?.tap], [[14, 18], dis.id, [10.5, 18]]);
  assert.match(t.air_types[dif.type].text, /Supply Diffuser/);
  assert.equal(t.air_types[dif.type].neck_in, 6);
  const ra = t.runs.find((r) => r.sys === 'RA');
  assert.deepEqual([ra.sizes[0], ra.end.k], [[20, 10], 'drop']);
  assert.equal(t.terminals.find((x) => x.sys === 'RA').tag, ra.end.grille);
  assert.deepEqual(t.units.map((u) => [u.tag, u.type]), [['AHU-1', 'AHU']]);
  assert.deepEqual(t.ifc, { elements: 18, ducts: 9, lines: 6, runouts: 1 });
  assert.deepEqual(t.flags, []);
  assert.equal(t.job, 'Made-up Office');
  // AlmostCAD's TAKEOFF takes it as a design takeoff
  assert.ok(t.runs.every((r) => r.fixed_z && r.pts.length >= 2 && r.sizes.length === r.pts.length - 1 && r.zs.length === r.sizes.length));
});

test('the Revit reader (vendor/rvt, rvt-rs built from source): it starts, reads a Revit file and writes IFC', async () => {
  const fs = await import('node:fs');
  const lib = await import('../vendor/rvt/rvt.js');
  await lib.default({ module_or_path: fs.readFileSync(new URL('../vendor/rvt/rvt_bg.wasm', import.meta.url)) });
  // rvt-rs's own synthetic fixture (Apache-2.0, test/fixtures/rvt/*.license.json): a Revit 2024 file with nothing drawn
  const bytes = new Uint8Array(fs.readFileSync(new URL('./fixtures/rvt/mep-2024.rvt', import.meta.url)));
  const meta = lib.fileMetadata(bytes);
  assert.equal(String(meta?.revit_version ?? meta?.revitVersion ?? meta?.format ?? '2024').includes('2024'), true);
  const r = lib.openRvtBytesWithDiagnosticsMode(bytes, 'scaffold');
  const ifc = lib.modelToIfcStep(r.model);
  assert.match(ifc.slice(0, 40), /ISO-10303-21/);
  assert.match(ifc, /FILE_SCHEMA\(\('IFC4'\)\)/);
  // the geometry export the app asks for reads it too: no duct in it, as the takeoff then says
  const g = readIfc(lib.modelToIfcStep(lib.openRvtBytesWithDiagnosticsMode(bytes, 'geometry').model));
  assert.deepEqual([g.elements.length, g.warnings], [0, ['No duct segments in this model']]);
});

test('(0.63.0) an IFC 4.3 model: read the same; a facility part holding the duct is its level, a facility holding it itself too', () => {
  const four = takeoffFromIfc(readIfc(model()), { name: 'Made-up Office' });
  const runs = (t) => t.runs.map((r) => [r.start.k, r.end.k, JSON.stringify(r.pts), JSON.stringify(r.sizes)]).sort();
  // the same model written as IFC 4.3, held by a building storey
  const s43 = readIfc(model({ schema: 'IFC4X3_ADD2' }));
  assert.equal(s43.schema, 'IFC4X3_ADD2');
  assert.deepEqual(runs(takeoffFromIfc(s43, { name: 'Made-up Office' })), runs(four));
  // held by a tunnel's ventilation level (an IFC 4.3 facility part)
  const part = readIfc(model({ schema: 'IFC4X3_ADD2', holder: 'part' }));
  assert.deepEqual(part.storeys.map((s) => [s.name, s.kind]), [['Tunnel Ventilation', 'Facility part']]);
  assert.deepEqual(ifcStoreys(part).map((s) => [s.name, s.ducts]), [['Tunnel Ventilation', 9]]);
  assert.ok(part.elements.every((e) => e.storey === part.storeys[0].id));
  const tp = takeoffFromIfc(part, { name: 'Made-up Tunnel' });
  assert.deepEqual(runs(tp), runs(four));
  assert.deepEqual(tp.terminals.map((t) => t.tag).sort(), four.terminals.map((t) => t.tag).sort());
  // held by the facility itself, with no part
  const fac = readIfc(model({ schema: 'IFC4X3_ADD2', holder: 'facility' }));
  assert.deepEqual(ifcStoreys(fac).map((s) => [s.name, s.kind, s.ducts]), [['Pump Station', 'Facility', 9]]);
  assert.deepEqual(runs(takeoffFromIfc(fac)), runs(four));
});

test('(0.63.0) in a model with storeys, duct the building holds itself stays on no level and joins its storey by height, as before', () => {
  const m = readIfc(model({ holder: 'storey+building' }));
  assert.deepEqual(m.storeys.map((s) => s.name), ['Level 1']);
  assert.equal(m.elements.find((e) => e.name === 'Duct 9').storey, null);
  const t = takeoffFromIfc(m, { name: 'Made-up Office' });
  const four = takeoffFromIfc(readIfc(model()), { name: 'Made-up Office' });
  assert.equal(t.runs.length, four.runs.length);
  assert.ok(t.runs.some((r) => r.sys === 'RA'), 'the return the building holds is on the storey\'s takeoff');
});
