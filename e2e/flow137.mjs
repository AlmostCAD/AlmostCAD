// (c120m) The MESH tools and the PRINT workspace, as a user:
//   - MESH: the tab's PREPARE and MODIFY rows; a broken STL dropped in (loose triangles, a hole, a crumb): Repair from the
//     body's right-click menu says what it found, OK closes it (one undo step, Edit Feature again, suppress); Reduce by
//     its dialog; Plane Cut split with dowel pins, Shell with a drain hole, Smooth, Remesh, Generate Face Groups, Erase
//     and Fill, Separate, Combine, Make Closed Mesh, Reverse Normal through add_feature; Convert Mesh, Method Prismatic,
//     by its dialog: a solid of six flat faces; save and reopen keeps every step
//   - PRINT: after CUT in the workspace menu; Print Settings; Add Parts (a box and a T-shaped mesh) arranged apart;
//     Orientation (Automatic); Supports (tree) light the overhangs while open; Slice: the layers, the estimate and the
//     G-code check in the panel, the layer slider; Export G-code (checked again here: loops closed, extrusion, on the
//     bed, retracts) and the 3MF project (placement and settings inside); a part too big for the bed: Check says so and
//     Split for Bed cuts it in two with pins; the print tool's slice / estimate; undo; save and reopen
//   - no console errors
import { launch } from './harness.mjs';
import { writeSTL } from '../src/io/meshfiles.js';
import { checkGcode } from '../src/print/gcode.js';
import { readZip } from '../src/io/zip.js';
import PROFILES from '../src/print/profiles.json' with { type: 'json' };

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => { const r = await call(method, params); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const wait = (ms) => page.waitForTimeout(ms);
const ev = (fn, arg) => page.evaluate(fn, arg);
const settle = () => ev(() => window.jdcad.automation.settle?.());
const waitDialog = (t) => page.waitForFunction((x) => [...document.querySelectorAll('.cmd-dialog .fp-title')].some((m) => m.textContent.trim() === x), t, { timeout: 30000 });
const dialogMsg = () => ev(() => document.querySelector('.cmd-dialog .msg')?.textContent || '');
const clickOK = () => page.click('.cmd-dialog .btn.primary');
const feats = () => ev(() => window.jdcad.doc.features.map((f) => ({ id: f.id, type: f.type, name: f.name, suppressed: !!f.suppressed })));
const meshBodies = () => ev(() => [...window.jdcad.vp.bodies.values()].filter((b) => b.kind === 'mesh').map((b) => ({ id: b.id, name: b.name, tris: b.meta?.mesh?.triangles, closed: b.meta?.mesh?.closed, holes: b.meta?.mesh?.holes })));
const undoTop = () => ev(() => window.jdcad.doc.history?.undoStack?.at(-1)?.label || '');
const setVal = (prop, v) => ev(([p, x]) => { const i = window.jdcad.command[p]; i.setExpr(x); }, [prop, v]);
const setSelect = (prop, value) => ev(([p, v]) => { const el = window.jdcad.command[p].el; el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }, [prop, value]);
async function download(fn) {
  const dl = page.waitForEvent('download', { timeout: 120000 });
  await fn();
  const d = await dl;
  const chunks = [];
  for await (const c of await d.createReadStream()) chunks.push(c);
  return { name: d.suggestedFilename(), bytes: Buffer.concat(chunks) };
}
async function drop(name, bytes) {
  await ev(([n, b]) => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(b)], n)); window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }, [name, [...bytes]]);
  await page.waitForFunction((n) => window.jdcad.doc.name === n && [...window.jdcad.vp.bodies.values()].some((b) => b.kind === 'mesh'), name.replace(/\.[^.]+$/, ''), { timeout: 60000 });
  await settle();
}
const box = (sx, sy, sz, o = [0, 0, 0]) => {
  const P = [[0, 0, 0], [sx, 0, 0], [sx, sy, 0], [0, sy, 0], [0, 0, sz], [sx, 0, sz], [sx, sy, sz], [0, sy, sz]].map((p) => p.map((v, i) => v + o[i]));
  const F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return { pos: new Float32Array(P.flat()), idx: new Uint32Array(F.flat()) };
};
/** A mesh written as loose triangles (each its own corners): what a broken STL looks like once read. */
function loose(m, skip = []) {
  const pos = [], idx = [];
  for (let t = 0; t < m.idx.length / 3; t++) { if (skip.includes(t)) continue; for (let k = 0; k < 3; k++) { const v = m.idx[t * 3 + k]; idx.push(pos.length / 3); pos.push(m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]); } }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
}
const merge = (a, b) => ({ pos: new Float32Array([...a.pos, ...b.pos]), idx: new Uint32Array([...a.idx, ...[...b.idx].map((v) => v + a.pos.length / 3)]) });

try {
  // ---------------------------------------------------------------- MESH: the ribbon
  const meshTab = await ev(() => window.jdcad.workspaces.design.tabs.find((t) => t.id === 'mesh').groups.map((g) => `${g.label}: ${g.buttons.join(' ')}`));
  check(meshTab.join(' / ') === 'INSERT: insert.mesh / PREPARE: mesh.repair mesh.groups mesh.remesh mesh.reduce / MODIFY: mesh.planeCut mesh.eraseFill mesh.shell mesh.convert / INSPECT: measure section / EXPORT: export.3mf export.stl', `MESH tab: ${meshTab.join(' / ')}`);
  const words = await ev(() => ['mesh.repair', 'mesh.reduce', 'mesh.planeCut', 'print.slice'].map((id) => !!window.jdcad.cmds.get(id)?.words?.length));
  check(words.every(Boolean), 'the new commands carry their Ctrl+K words');

  // ---------------------------------------------------------------- a broken STL: Repair by its dialog
  // a 40 mm cube (STL in mm) as loose triangles, one gone (a hole), and a crumb beside it
  const cube = box(40, 40, 40);
  const broken = merge(loose(cube, [3]), box(0.5, 0.5, 0.5, [80, 0, 0]));
  await drop('Broken Part.stl', writeSTL([{ ...broken, name: 'Broken Part' }], { binary: true }));
  const [m0] = await meshBodies();
  check(m0 && !m0.closed, `the dropped mesh is open (${JSON.stringify(m0)})`);
  await ev((id) => { window.jdcad.runWith('mesh.repair', [{ kind: 'body', bodyId: id }]); }, m0.id);
  await waitDialog('REPAIR');
  await page.waitForFunction(() => /hole filled/.test(document.querySelector('.cmd-dialog .msg')?.textContent || ''), null, { timeout: 60000 }).catch(() => {});
  const rep = await dialogMsg();
  check(/1 small piece removed/.test(rep) && /1 hole filled/.test(rep) && /; closed$/.test(rep), `Repair says what it found: "${rep}"`);
  await clickOK();
  await settle(); await wait(300);
  const m1 = (await meshBodies())[0];
  check(m1.closed && m1.tris === 12, `repaired: closed, 12 triangles (${JSON.stringify(m1)})`);
  check(await undoTop() === 'Repair', `one undo step "Repair" (${await undoTop()})`);
  check((await feats()).some((f) => f.type === 'meshrepair'), 'Repair is on the timeline');
  // Edit Feature: the dialog opens with its options; turn Fill Holes off -> the mesh is open again
  const repId = (await feats()).find((f) => f.type === 'meshrepair').id;
  await ev((id) => { window.jdcad.editFeature(id); }, repId);
  await waitDialog('EDIT REPAIR');
  await ev(() => { const c = window.jdcad.command.holes; c.el.querySelector('input')?.click?.() ?? c.el.click(); });
  await wait(300);
  await clickOK(); await settle(); await wait(300);
  check(!(await meshBodies())[0].closed, 'edited without Fill Holes: open again');
  await ev(() => window.jdcad.undo()); await settle(); await wait(300);
  check((await meshBodies())[0].closed, 'undo: closed again');
  await ok('suppress_features', { features: [repId], suppressed: true });
  check(!(await meshBodies())[0].closed, 'suppressed: the mesh as dropped');
  await ok('suppress_features', { features: [repId], suppressed: false });

  // ---------------------------------------------------------------- Remesh (finer) then Reduce by its dialog
  const body = { body: 'Broken Part' };
  const rem = await ok('add_feature', { command: 'mesh.remesh', inputs: { bodies: body, edge: '0.25 in', iterations: 2 } }, 'Remesh by add_feature');
  check(/triangles -> [\d,]+ triangles/.test(rem?.report || ''), `add_feature answers with Remesh's counts (${rem?.report})`);
  const gf = await ok('get_feature', { feature: (await feats()).find((f) => f.type === 'meshrepair').name }, 'get_feature on Repair');
  check(/closed/.test(gf?.report || '') && gf?.report_bodies?.[0]?.closed === true, `get_feature answers with Repair's report (${gf?.report})`);
  const fine = (await meshBodies())[0];
  check(fine.tris > 100 && fine.closed, `remeshed: ${fine.tris} triangles, closed`);
  await ev(() => { window.jdcad.setSelection([]); window.jdcad.runCommand('mesh.reduce'); });
  await waitDialog('REDUCE');
  await ev(() => { const id = [...window.jdcad.vp.bodies.values()].find((b) => b.kind === 'mesh').id; window.jdcad.command.bodies.set([{ kind: 'body', bodyId: id }]); });
  await setVal('percent', '50');
  await wait(800);
  await clickOK(); await settle(); await wait(300);
  const half = (await meshBodies())[0];
  check(half.tris <= Math.ceil(fine.tris / 2) + 2 && half.tris >= fine.tris / 2 - 4 && half.closed, `Reduce 50%: ${fine.tris} -> ${half.tris}`);

  // ---------------------------------------------------------------- Plane Cut with pins, then the other tools
  await ok('add_feature', { command: 'mesh.planeCut', inputs: { bodies: body, plane: 'XY', offset: '0.75 in', cutType: 'split', fill: true, pins: 2, pinDia: '0.2 in', pinDepth: '0.3 in', pinGap: '0.005 in' } }, 'Plane Cut split with dowel pins');
  let ms = await meshBodies();
  check(ms.length === 4 && ms.every((m) => m.closed), `two closed halves and two pins: ${ms.map((m) => `${m.name}${m.closed ? '' : ' (open)'}`).join(', ')}`);
  // Plane Cut can be edited: by the AI's edit_feature, and by Edit Feature's dialog (OK puts the timeline back at its end)
  const cutF = (await feats()).find((f) => f.type === 'meshcut');
  await ok('edit_feature', { feature: cutF.name, inputs: { offset: '0.7 in' } }, 'edit_feature on Plane Cut');
  check(await undoTop() === `Edit ${cutF.name}`, `the edit is one undo step (${await undoTop()})`);
  ms = await meshBodies();
  check(ms.length === 4 && ms.every((m) => m.closed), `edited: still two closed halves and two pins (${ms.length})`);
  const nFeats = (await feats()).length;
  await ev((id) => { window.jdcad.editFeature(id); }, cutF.id);
  await waitDialog('EDIT PLANE CUT');
  check(await ev(() => window.jdcad.command?.plane?.items?.length === 1 && window.jdcad.command.type.value === 'split'), 'Edit Feature opens with its plane and Cut Type');
  await clickOK(); await settle(); await wait(300);
  check(await ev(() => window.jdcad.doc.marker) === nFeats && (await meshBodies()).length === 4, `after Edit Feature's OK the timeline is at its end with both halves and the pins (${await ev(() => window.jdcad.doc.marker)} of ${nFeats})`);
  await ok('add_feature', { command: 'mesh.combine', inputs: { bodies: [{ body: 'Broken Part' }, { body: 'Broken Part (2)' }] } }, 'Combine the halves');
  await ok('add_feature', { command: 'mesh.separate', inputs: { bodies: body } }, 'Separate them again');
  ms = await meshBodies();
  check(ms.length === 4, `separated: ${ms.length} mesh bodies`);
  await ok('add_feature', { command: 'mesh.groups', inputs: { bodies: body, angle: '20 deg' } }, 'Generate Face Groups');
  await ok('add_feature', { command: 'mesh.smooth', inputs: { bodies: { body: 'Dowel Pin 1' }, iterations: 2, strength: 0.3 } }, 'Smooth');
  await ok('add_feature', { command: 'mesh.reverse', inputs: { bodies: { body: 'Dowel Pin 2' } } }, 'Reverse Normal');
  await ok('add_feature', { command: 'mesh.reverse', inputs: { bodies: { body: 'Dowel Pin 2' } } }, 'Reverse Normal back');
  await ok('add_feature', { command: 'mesh.shell', inputs: { bodies: body, thickness: '0.08 in', direction: 'inside', hole_points: [[0.7874, 0.7874, 0]], holeDia: '0.25 in' } }, 'Shell with a drain hole');
  const shelled = (await meshBodies()).find((m) => m.name === 'Broken Part');
  check(shelled.closed, 'the shell is closed, the drain hole lined through the wall');
  await ok('add_feature', { command: 'mesh.eraseFill', inputs: { bodies: { body: 'Broken Part (2)' }, points: [[0.7874, 0.7874, 1.5748]], select: 'group', fill: true } }, 'Erase and Fill the top');
  await ok('add_feature', { command: 'mesh.close', inputs: { bodies: { body: 'Broken Part (2)' } } }, 'Make Closed Mesh');
  check((await meshBodies()).find((m) => m.name === 'Broken Part (2)').closed, 'still closed');

  // ---------------------------------------------------------------- Convert Mesh, Method Prismatic, by its dialog
  await drop('Block.stl', writeSTL([{ ...box(50, 30, 20), name: 'Block' }], { binary: true }));
  await ev(() => { const id = [...window.jdcad.vp.bodies.values()].find((b) => b.kind === 'mesh').id; window.jdcad.runWith('mesh.convert', [{ kind: 'body', bodyId: id }]); });
  await waitDialog('CONVERT MESH');
  await setSelect('method', 'prismatic');
  await wait(800);
  await clickOK(); await settle(); await wait(300);
  const solid = await ev(() => { const b = [...window.jdcad.vp.bodies.values()].find((x) => x.kind !== 'mesh'); return b ? { id: b.id, name: b.name } : null; });
  check(!!solid, 'Prismatic made a solid');
  const faces = solid ? await ev((id) => window.jdcad.kernel.call('topoSigs', { index: window.jdcad.doc.marker - 1, bodyId: id }).then((r) => r.faces.length), solid.id) : 0;
  check(faces === 6, `six flat faces (${faces})`);
  check((await feats()).find((f) => f.type === 'meshsolid')?.id && await ev(() => window.jdcad.doc.features.find((f) => f.type === 'meshsolid').method === 'prismatic'), 'its step keeps Method Prismatic');

  // ---------------------------------------------------------------- PRINT
  const wsOrder = await ev(() => Object.keys(window.jdcad.workspaces));
  check(wsOrder.indexOf('printing') === wsOrder.indexOf('cutting') + 1, `PRINT right after CUT (${wsOrder.join(', ')})`);
  // a new design: a block and a T-shaped mesh (overhangs both sides), in mm
  const tee = merge(box(10, 10, 20, [15, 0, 0]), box(40, 10, 4, [0, 0, 20]));
  await drop('Tee.stl', writeSTL([{ ...tee, name: 'Tee' }], { binary: true }));
  await ok('add_feature', { command: 'box', inputs: { w: '1 in', l: '1 in', h: '0.5 in', op: 'new' } }, 'a block to print');
  await ev(() => window.jdcad.setWorkspace('printing'));
  await wait(500);
  await ev(() => { window.jdcad.runCommand('print.settings'); });
  await waitDialog('PRINT SETTINGS');
  await setVal('infill', '20');
  await setSelect('pattern', 'gyroid');
  const units = await ev(() => { const c = window.jdcad.command; return { skirt: c.skirtDist.expr, brim: c.brim.expr, line: document.querySelector('.cmd-dialog')?.innerText || '' }; });
  check(/ in$/.test(units.skirt) && / in$/.test(units.brim) && /Layer 0\.008 in/.test(units.line), `Print Settings: Skirt Distance and Brim Width in inches, the layer's inches shown (${units.skirt}, ${units.brim})`);
  check(await ev(() => window.jdcad.cmds.get('print.gcode').label === 'Export G-code' && window.jdcad.cmds.get('print.3mf').label === 'Export 3MF Project'), 'the export buttons are labelled without the dots');
  await clickOK(); await wait(300);
  check(await undoTop() === 'Print settings', `Print Settings: one undo step (${await undoTop()})`);
  await ev(() => { window.jdcad.setSelection([...window.jdcad.vp.bodies.values()].map((b) => ({ kind: 'body', bodyId: b.id }))); window.jdcad.runCommand('print.addParts'); });
  await waitDialog('ADD PARTS');
  await clickOK();
  await page.waitForFunction(() => (window.jdcad.printWs.parts || []).length === 2, null, { timeout: 60000 }).catch(() => {});
  const st = (await ok('print', { action: 'state' }, 'print state')) || {};
  check(st.parts?.length === 2 && st.parts.every((p) => p.plate === 1), `two parts on plate 1 (${JSON.stringify(st.parts?.map((p) => [p.body, p.x_mm, p.y_mm]))})`);
  const chk0 = (await ok('print', { action: 'check' })) || {};
  check(!chk0.checks?.some((c) => /overlap/.test(c.text)), 'arranged apart (no overlap)');
  check(chk0.checks?.some((c) => /overhangs past 50 deg/.test(c.text)), 'the T overhangs with supports off: said');
  await ev(() => { window.jdcad.runCommand('print.orient', { parts: [window.jdcad.printWs.parts.find((p) => p.name === 'Tee').id] }); });
  await waitDialog('ORIENTATION');
  await page.waitForFunction(() => /support .* cm/.test(document.querySelector('.cmd-dialog')?.textContent || ''), null, { timeout: 60000 }).catch(() => {});
  check(await ev(() => !!window.jdcad.printWs.previewParts), 'Orientation previews the turn on the bed');
  await clickOK(); await wait(500);
  check(/^Orient/.test(await undoTop()), `Orientation: one undo step (${await undoTop()})`);
  await ev(() => window.jdcad.undo()); await wait(300);
  await ev(() => { window.jdcad.runCommand('print.supports'); });
  await waitDialog('SUPPORTS');
  await wait(800);
  check(await ev(() => window.jdcad.printWs.overhangPreview === 50), 'Supports lights the overhangs while open');
  await clickOK(); await wait(300);
  check(await ev(() => window.jdcad.printWs.overhangPreview === null), 'and lets them go after');
  // Slice runs in its own worker: the page answers while it runs, and Cancel stops it leaving no slice
  await ev(() => { window.jdcad.runCommand('print.slice'); });
  await page.waitForFunction(() => !!window.jdcad.printWs.slicing, null, { timeout: 30000 });
  const t0 = Date.now();
  const answered = await ev(() => { let n = 0; for (let i = 0; i < 1e5; i++) n += i; return n > 0 && !!document.querySelector('#print-panel .pr-progress'); });
  const lag = Date.now() - t0;
  check(answered && lag < 1500, `the page answers while slicing, its progress shown (${lag} ms)`);
  await ev(() => { [...document.querySelectorAll('#print-panel button')].find((b) => b.textContent.trim() === 'Cancel')?.click(); });
  await page.waitForFunction(() => !window.jdcad.printWs.slicing, null, { timeout: 30000 });
  check(await ev(() => !window.jdcad.printWs.sliced), 'Cancel: the slice stopped, nothing sliced');
  // Slice
  await ev(() => { document.querySelectorAll('.toast').forEach((t) => t.remove()); window.jdcad.runCommand('print.slice'); });
  await page.waitForFunction(() => (window.jdcad.printWs.sliced || document.querySelector('.toast.warn')) && !window.jdcad.printWs.slicing, null, { timeout: 300000 });
  check(await ev(() => !!window.jdcad.printWs.sliced), `sliced (${await ev(() => document.querySelector('.toast.warn')?.textContent || '')} ${JSON.stringify((await call('print', { action: 'state' })).result?.parts?.map((p) => [p.body, p.x_mm, p.y_mm, p.turn_deg, p.size_mm]))})`);
  await wait(500);
  const panel = await ev(() => document.querySelector('#print-panel')?.textContent || '');
  check(/Time/.test(panel) && /Weight/.test(panel) && /Passed/.test(panel), `the panel shows the estimate and the G-code check (${panel.slice(0, 200)})`);
  check(/Filament\s*\d+'-\d/.test(panel) && /0\.2 mm \(0\.008 in\)/.test(panel) && /\d g \([\d.]+ oz\)/.test(panel), `the panel in feet and inches, mm with inches beside (${panel.replace(/\s+/g, ' ').slice(0, 400)})`);
  const sl = await ev(() => ({ layers: window.jdcad.printWs.sliced.slice.layers.length, types: [...new Set(window.jdcad.printWs.sliced.slice.layers.flatMap((l) => l.paths.map((p) => p.type)))] }));
  check(sl.layers > 50 && ['wall-outer', 'wall-inner', 'infill', 'support', 'skirt'].every((t) => sl.types.includes(t)), `sliced: ${sl.layers} layers, ${sl.types.join(', ')}`);
  await ev(() => { const s = document.querySelector('.pr-slider'); s.value = '10'; s.dispatchEvent(new Event('input')); });
  const layerWords = await ev(() => document.querySelector('.pr-layer')?.textContent || '');
  check(/Layer 10 of .* z [\d /]+" \([\d.]+ mm\)/.test(layerWords), `the slider shows layer 10, its height in inches (${layerWords})`);
  const est = (await ok('print', { action: 'estimate' }, 'print estimate')) || {};
  check(est.gcode_check?.ok && est.grams > 0 && est.time_s > 0, `estimate: ${est.time}, ${est.grams} g, $${est.cost}`);
  // Export G-code, checked again here
  const g = await download(() => ev(() => { window.jdcad.runCommand('print.gcode'); }));
  const text = g.bytes.toString('utf8');
  const gc = checkGcode(text, { printer: PROFILES.printers[0], material: PROFILES.materials[0] });
  check(/\.gcode$/.test(g.name) && gc.ok && gc.loopsOpen === 0 && gc.outside === 0 && gc.travelsNoRetract === 0 && gc.maxFlowDev < 0.01, `G-code passes its check (${g.name}: ${gc.layers} layers, ${gc.loopsClosed} loops closed, problems: ${gc.problems.join('; ') || 'none'})`);
  check(/^PRINT_START EXTRUDER=215 BED=60$/m.test(text) && /^PRINT_END$/m.test(text) && /^M83/m.test(text), 'PRINT_START with the first layer\'s temperatures, PRINT_END, relative extrusion');
  // the 3MF project
  const z = await download(() => ev(() => { window.jdcad.runCommand('print.3mf'); }));
  const entries = readZip(new Uint8Array(z.bytes));
  const names = entries.map((e) => e.name);
  check(names.includes('3D/3dmodel.model') && names.includes('Metadata/print_settings.json'), `3MF project: ${names.join(', ')}`);
  const modelEntry = entries.find((e) => e.name === '3D/3dmodel.model');
  const model = new TextDecoder().decode(modelEntry.data);
  check((model.match(/<item objectid="\d+" transform="/g) || []).length === 2, 'each part placed by its build item\'s transform');
  // a part too big for the bed: Check says so, Split for Bed cuts it with pins
  await drop('Long Rail.stl', writeSTL([{ ...box(500, 40, 20), name: 'Long Rail' }], { binary: true }));
  await ev(() => window.jdcad.setWorkspace('printing'));
  await ok('print', { action: 'add_parts', bodies: { body: 'Long Rail' } }, 'the long rail on the plate');
  const stR = (await ok('print', { action: 'state' })) || {};
  check(stR.parts?.find((p) => p.body === 'Long Rail')?.plate === stR.current_plate, `the rail too big for the bed stays on the plate shown (${JSON.stringify(stR.parts?.map((p) => [p.body, p.plate]))}, plate ${stR.current_plate} shown)`);
  const chk = (await ok('print', { action: 'check' })) || {};
  check(chk.checks?.some((c) => c.fix === 'split' && /bigger than/.test(c.text)), 'Check: bigger than the build volume, fix split');
  const sl2 = await call('print', { action: 'slice' });
  check(!sl2.ok && /bigger than/.test(sl2.error || ''), `Slice refuses while it is on the plate (${sl2.ok ? 'sliced' : sl2.error})`);
  const featsBefore = (await feats()).length;
  const partsBefore = JSON.stringify(stR.parts?.map((p) => p.body));
  const sp = await ok('print', { action: 'split', part: 'Long Rail', pins: 2 }, 'Split for Bed');
  check(/cut in two/.test(sp?.done || '') && /dowel pins/.test(sp?.done || ''), `split: ${sp?.done}`);
  const st2 = (await ok('print', { action: 'state' })) || {};
  check(st2.parts?.length >= 4 && st2.parts.every((p) => !p.size_mm || (p.size_mm[0] <= 300 && p.size_mm[1] <= 300)), `the halves and pins fit the bed (${JSON.stringify(st2.parts?.map((p) => p.size_mm))})`);
  // one undo takes back the cut and the plate's change together; redo brings both
  check(await undoTop() === 'Split for Bed', `Split for Bed is one undo step (${await undoTop()})`);
  await ev(() => window.jdcad.undo()); await settle(); await wait(300);
  const stU = (await ok('print', { action: 'state' })) || {};
  check((await feats()).length === featsBefore && JSON.stringify(stU.parts?.map((p) => p.body)) === partsBefore && stU.parts.every((p) => !p.missing), `one undo: the rail whole and on the plate again (${JSON.stringify(stU.parts?.map((p) => [p.body, p.missing]))})`);
  await ev(() => window.jdcad.redo()); await settle(); await wait(300);
  check(JSON.stringify(((await ok('print', { action: 'state' })) || {}).parts?.map((p) => p.body)) === JSON.stringify(st2.parts?.map((p) => p.body)), 'redo: cut and on the plates again');
  const moveOff = await call('print', { action: 'move_part', part: 'Long Rail', x: 400 });
  check(!moveOff.ok && /off the .*bed/.test(moveOff.error || ''), `move_part off the bed is refused (${moveOff.ok ? 'accepted' : moveOff.error})`);
  // a turn that changes the footprint stands the part back inside the bed (a half pushed to the edge, then turned)
  const half0 = st2.parts.find((p) => p.body === 'Long Rail');
  await ok('print', { action: 'move_part', part: 'Long Rail', x: 300 - half0.size_mm[0] / 2 - 0.5 }, 'a half at the bed\'s right edge');
  await ok('print', { action: 'orient', parts: ['Long Rail'], angles: [0, 0, half0.turn_deg[2] + 90] }, 'the half turned a quarter');
  const halfT = ((await ok('print', { action: 'state' })) || {}).parts?.find((p) => p.body === 'Long Rail');
  const edge = await ev(() => window.jdcad.doc.data.print.settings.edge ?? 5);
  check(halfT && Math.abs(halfT.size_mm[0] - half0.size_mm[1]) < 1 && halfT.x_mm - halfT.size_mm[0] / 2 >= edge - 0.2 && halfT.x_mm + halfT.size_mm[0] / 2 <= 300 - edge + 0.2 && halfT.y_mm - halfT.size_mm[1] / 2 >= edge - 0.2 && halfT.y_mm + halfT.size_mm[1] / 2 <= 300 - edge + 0.2, `turned: inside the bed's margin ${edge} mm (${JSON.stringify(halfT)} from ${JSON.stringify(half0)})`);
  // save and reopen keeps the print setup
  const stS = (await ok('print', { action: 'state' })) || {};
  const saved = await ev(() => window.jdcad.doc.serialize());
  await ev((t) => window.jdcad.openDocument({ text: t, name: 'Reopened.ac3d', path: null }), saved);
  await settle(); await wait(800);
  const st3 = (await ok('print', { action: 'state' }, 'state after reopening')) || {};
  check(st3.parts?.length === stS.parts?.length && JSON.stringify(st3.parts?.map((p) => [p.body, p.x_mm, p.y_mm])) === JSON.stringify(stS.parts?.map((p) => [p.body, p.x_mm, p.y_mm])) && JSON.stringify(st3.settings) === JSON.stringify(stS.settings), `saved and reopened: the plate and its settings kept (${st3.parts?.length} parts)`);

  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools|Download the React|GPU stall|swiftshader/i.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
