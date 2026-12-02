// (0.113.0 c114i) Files from other CAD programs and meshes, as a user:
//   - the ribbon: DESIGN's MESH tab (after DUCT:  Insert Mesh, Convert Mesh, the mesh exports), SOLID > INSERT and EXPORT's new rows
//   - Export IGES… of a plate with a hole, then Insert CAD File… of that file: the INSERT CAD FILE dialog reads it, the
//     plate comes back with the same volume, its hole a true circle; one undo step
//   - Insert Mesh… of an STL drawn in millimeters: INSERT MESH says what it holds, Units changes the size, OK makes a
//     mesh body in the browser's Meshes folder; Edit Feature from the timeline changes its units
//   - Convert Mesh from the body's right-click menu: a solid of six faces; undo / redo; the AI's add_feature mesh.convert
//   - Export 3MF… (Refinement Fine, Save…) and Export STL… (Custom deviation): files that read back
//   - File > Open… of a STEP assembly: a new design tab with its components named and placed; a dropped OBJ opens too
//   - save and reopen: the mesh and the file kept in the design
//   - no console errors
import { launch } from './harness.mjs';
import { writeSTL, writeOBJ, readMeshFile } from '../src/io/meshfiles.js';
import { meshStats } from '../src/io/meshops.js';
import { stepAssembly } from '../test/helpers/stepasm.mjs';

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const wait = (ms) => page.waitForTimeout(ms);
const ev = (fn, arg) => page.evaluate(fn, arg);
const title = () => ev(() => [...document.querySelectorAll('.cmd-dialog .fp-title')].map((t) => t.textContent.trim()).join('|'));
const waitDialog = (t) => page.waitForFunction((x) => [...document.querySelectorAll('.cmd-dialog .fp-title')].some((m) => m.textContent.trim() === x), t, { timeout: 30000 });
const dialogText = () => ev(() => document.querySelector('.cmd-dialog')?.textContent || '');
const clickOK = () => page.click('.cmd-dialog .btn.primary');
const feats = () => ev(() => window.jdcad.doc.features.map((f) => ({ id: f.id, type: f.type, format: f.format || null, units: f.units || null, name: f.name })));
const bodies = () => ev(() => [...window.jdcad.vp.bodies.values()].map((b) => ({ id: b.id, kind: b.kind, name: b.name, comp: window.jdcad.compOfBody(b.id) })));
const undoTop = () => ev(() => window.jdcad.doc.history?.undoStack?.at(-1)?.label || window.jdcad.history?.undoStack?.at(-1)?.label || '');
const kernel = (m, p) => ev(([a, b]) => window.jdcad.kernel.call(a, { index: window.jdcad.doc.marker - 1, ...b }), [m, p]);
const settle = () => ev(() => window.jdcad.automation.settle?.());
/** Run a command that asks for a file and hand it the bytes. */
async function withFile(cmd, name, data, runner = null) {
  const chooser = page.waitForEvent('filechooser', { timeout: 20000 });
  await ev(([c]) => { if (c === '__open') window.jdcad.openDocument(); else window.jdcad.runCommand(c); }, [cmd]);
  const fc = await chooser;
  await fc.setFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(data) });
  if (runner) await runner();
}
/** Run a command that downloads a file and get its bytes. */
async function download(fn) {
  const dl = page.waitForEvent('download', { timeout: 30000 });
  await fn();
  const d = await dl;
  const chunks = [];
  for await (const c of await d.createReadStream()) chunks.push(c);
  return { name: d.suggestedFilename(), bytes: Buffer.concat(chunks) };
}
const setSelect = (prop, value) => ev(([p, v]) => { const el = window.jdcad.command[p].el; el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }, [prop, value]);

try {
  // ---------------------------------------------------------------- the ribbon
  const tabs = await ev(() => window.jdcad.workspaces.design.tabs.map((t) => t.id));
  check(tabs.indexOf('mesh') === tabs.indexOf('duct') + 1 && tabs.at(-1) === 'utilities', `DESIGN's MESH tab after DUCT, before UTILITIES (${tabs.join(', ')})`);
  const meshTab = await ev(() => window.jdcad.workspaces.design.tabs.find((t) => t.id === 'mesh').groups.map((g) => `${g.label}: ${g.menu.join(' ')}`));
  // (c120m) the MESH tools added PREPARE and MODIFY's rows
  check(meshTab.join(' / ') === 'INSERT: insert.mesh insert.cad / PREPARE: mesh.repair mesh.groups mesh.remesh mesh.reduce / MODIFY: mesh.planeCut mesh.eraseFill mesh.smooth mesh.shell mesh.close mesh.reverse mesh.separate mesh.combine mesh.convert / INSPECT: measure section / EXPORT: export.3mf export.stl export.obj', `MESH: ${meshTab.join(' / ')}`);
  const solid = await ev(() => Object.fromEntries(window.jdcad.workspaces.design.tabs.find((t) => t.id === 'solid').groups.map((g) => [g.label, g.menu])));
  check(['insert.step', 'insert.cad', 'insert.mesh'].every((x) => solid.INSERT.includes(x)), `SOLID > INSERT: ${solid.INSERT.join(', ')}`);
  check(['export.step', 'export.iges', 'export.brep', 'export.stl', 'export.3mf', 'export.obj'].every((x) => solid.EXPORT.includes(x)), `SOLID > EXPORT: ${solid.EXPORT.join(', ')}`);
  const labels = await ev(() => ['insert.cad', 'insert.step', 'insert.mesh', 'mesh.convert', 'export.iges', 'export.brep', 'export.3mf', 'export.obj', 'export.stl'].map((id) => window.jdcad.cmds.get(id)?.label));
  check(labels.join('|') === 'Insert CAD File…|Insert STEP…|Insert Mesh…|Convert Mesh|Export IGES…|Export BREP…|Export 3MF…|Export OBJ…|Export STL…', `labels: ${labels.join(' | ')}`);

  // ---------------------------------------------------------------- Export IGES, then Insert CAD File of it
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [0, 0], size: [6, 3] }, { type: 'circle', id: 'h', center: [1.5, 1.5], diameter: 0.75 }] });
  const plate = (await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1/2 in', op: 'new' } }, 'a plate with a 3/4" hole'))?.bodies_created?.[0];
  const plateId = await ev((n) => [...window.jdcad.vp.bodies.values()].find((b) => b.name === n)?.id, plate);
  const v0 = (await kernel('massProps', { bodyId: plateId })).volume;
  const iges = await download(() => ev(() => { window.jdcad.runCommand('export.iges'); }));
  check(/\.igs$/.test(iges.name) && /S0000001/.test(iges.bytes.toString('latin1').slice(72, 80)), `Export IGES… downloads an IGES file (${iges.name}, ${iges.bytes.length} bytes)`);
  const nBefore = (await feats()).length;
  await withFile('insert.cad', 'Plate Back.igs', iges.bytes);
  await waitDialog('INSERT CAD FILE');
  await page.waitForFunction(() => /Plate Back\.igs: 1 solid/.test(document.querySelector('.cmd-dialog')?.textContent || ''), null, { timeout: 30000 }).catch(() => {});
  const dt = await dialogText();
  check(/Plate Back\.igs: 1 solid, 6.*x 3.*x 1\/2/.test(dt), `INSERT CAD FILE says what the file holds (${dt.slice(0, 160)})`);
  check(await ev(() => window.jdcad.command.units.row.offsetParent !== null && window.jdcad.command.units.el.options[0].textContent.startsWith('From File')), 'IGES: Units shows, From File first');
  check(await ev(() => window.jdcad.command.assembly.row.offsetParent === null), 'Keep Assembly Structure is hidden for IGES');
  await clickOK();
  await settle(); await wait(500);
  const f1 = (await feats()).at(-1);
  check((await feats()).length === nBefore + 1 && f1.type === 'import' && f1.format === 'iges' && f1.units === 'file', `one import step, format iges (${JSON.stringify(f1)})`);
  check(/Insert CAD File/.test(await undoTop()), `one undo step "Insert CAD File" (${await undoTop()})`);
  const back = (await bodies()).find((b) => b.id === f1.id);
  check(!!back, 'the plate came back as a body');
  const v1 = back ? (await kernel('massProps', { bodyId: back.id })).volume : 0;
  check(Math.abs(v1 - v0) < 1e-6, `the same volume (${v1} vs ${v0})`);
  const circles = back ? (await kernel('topoSigs', { bodyId: back.id })).edges.filter((e) => e.t === 'CIRCLE').length : 0;
  check(circles === 2, `its hole's edges are circles again (${circles})`);
  // (0.114.0) the same file inserted again: a body of its own name
  await withFile('insert.cad', 'Plate Back.igs', iges.bytes);
  await waitDialog('INSERT CAD FILE');
  await page.waitForFunction(() => /Plate Back\.igs: 1 solid/.test(document.querySelector('.cmd-dialog')?.textContent || ''), null, { timeout: 30000 }).catch(() => {});
  await clickOK();
  await settle(); await wait(500);
  const twice = (await bodies()).filter((b) => /^Plate Back/.test(b.name)).map((b) => b.name).sort();
  check(twice.join('|') === 'Plate Back|Plate Back (2)', `two inserts of one file: two body names (${twice.join(' | ')})`);
  await ev(() => window.jdcad.undo()); await settle();
  // the step edits again with its dialog
  await ev((id) => window.jdcad.editFeature(id), f1.id);
  await waitDialog('EDIT INSERT CAD FILE');
  check(true, 'Edit Feature opens EDIT INSERT CAD FILE (the command\'s name, as every edit)');
  await page.click('.cmd-dialog .btn:not(.primary)');
  await wait(400);

  // ---------------------------------------------------------------- Insert Mesh (an STL in millimeters)
  const P = [[0, 0, 0], [25.4, 0, 0], [25.4, 25.4, 0], [0, 25.4, 0], [0, 0, 25.4], [25.4, 0, 25.4], [25.4, 25.4, 25.4], [0, 25.4, 25.4]].map(([x, y, z]) => [x + 254, y, z]);
  const F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  const cube = { name: 'Block', pos: new Float32Array(P.flat()), idx: new Uint32Array(F.flat()) };
  await withFile('insert.mesh', 'Block.stl', writeSTL([cube], { binary: true }));
  await waitDialog('INSERT MESH');
  await wait(300);
  const mt = await dialogText();
  check(/Block\.stl: 12 triangles, closed, 1.*x 1.*x 1/.test(mt), `INSERT MESH: 12 triangles, closed, 1 x 1 x 1 in mm (${mt.slice(0, 200)})`);
  check(await ev(() => window.jdcad.command.units.value === 'mm' && window.jdcad.command.up.value === 'z'), 'Units Millimeter and Z Up to start');
  await clickOK();
  await settle(); await wait(500);
  let mesh = (await bodies()).find((b) => b.kind === 'mesh');
  check(!!mesh && mesh.name === 'Block', `a mesh body "Block" (${JSON.stringify(mesh)})`);
  const mbox = mesh ? (await kernel('massProps', { bodyId: mesh.id })) : null;
  check(mbox && Math.abs(mbox.volume - 1) < 1e-4 && Math.abs(mbox.bbox.min[0] - 10) < 1e-4, `1 cubic inch, 10" along X (${JSON.stringify(mbox?.bbox)})`);
  const folder = await ev(() => { const rows = [...document.querySelectorAll('.tree-row')]; const i = rows.findIndex((r) => r.textContent.trim() === 'Meshes'); return i < 0 ? null : rows[i + 1]?.textContent.trim(); });
  check(folder === 'Block', `the browser's Meshes folder holds Block (${folder})`);
  const st = await call('get_state');
  check(st.ok && JSON.stringify(st.result).includes('"mesh"'), 'get_state lists the mesh body with kind mesh');
  // (0.114.0) what a mesh body cannot do is said, with the way to do it
  const fm = await call('add_feature', { command: 'fillet', inputs: { edges: { body: 'Block', edges: { parallel: [0, 0, 1] } }, r: '0.1 in' } });
  check(!fm.ok && /Block is a mesh body.*Convert Mesh/.test(fm.error), `a fillet on a mesh body says it is a mesh (${fm.error})`);
  const sm = await call('export', { format: 'step', path: 'C:\\Users\\me\\Mesh only.step', bodies: ['Block'] });
  check(!sm.ok && /Mesh bodies are not written to STEP.*Convert Mesh/.test(sm.error), `export step of a mesh alone says why and how (${sm.error})`);
  const both = await call('export', { format: 'step', path: 'C:\\Users\\me\\Both.step', bodies: ['Block', plate] });
  check(both.ok && both.result.bodies.join() === plate && both.result.left_out?.bodies?.join() === 'Block', `export step with a mesh among the bodies: the mesh is left out and listed (${JSON.stringify(both.ok ? both.result : both.error)})`);
  // Edit: units to inches makes it 25.4 x
  const meshF = (await feats()).find((f) => f.type === 'mesh');
  await ev((id) => window.jdcad.editFeature(id), meshF.id);
  await waitDialog('EDIT INSERT MESH');
  await setSelect('units', 'in');
  await wait(300);
  await clickOK();
  await settle(); await wait(500);
  const big = (await kernel('massProps', { bodyId: mesh.id })).bbox;
  check(Math.abs(big.max[2] - 25.4) < 1e-3, `edited to Inch: 25.4" tall (${big.max[2]})`);
  check(/Edit /.test(await undoTop()), `the edit is one undo step (${await undoTop()})`);
  await ev(() => window.jdcad.undo()); await settle(); await wait(400);
  const small = (await kernel('massProps', { bodyId: mesh.id })).bbox;
  check(Math.abs(small.max[2] - 1) < 1e-4, `undo: 1" again (${small.max[2]})`);

  // ---------------------------------------------------------------- Convert Mesh from the right-click menu
  await ev((id) => window.jdcad.runWith('mesh.convert', [{ kind: 'body', bodyId: id }]), mesh.id);
  await waitDialog('CONVERT MESH');
  await wait(400);
  const ct = await dialogText();
  check(/12 triangles, closed/.test(ct), `CONVERT MESH says 12 triangles, closed (${ct.slice(0, 160)})`);
  check(await ev(() => window.jdcad.command.maxHole.row.offsetParent === null), 'Largest Hole hidden until Close Small Holes is on');
  await clickOK();
  await settle(); await wait(500);
  const conv = (await feats()).at(-1);
  const solidB = (await bodies()).find((b) => b.id === conv.id);
  check(conv.type === 'meshsolid' && solidB?.kind === 'solid' && !(await bodies()).some((b) => b.kind === 'mesh'), `a solid took the mesh's place (${JSON.stringify(conv)})`);
  const faces = solidB ? (await kernel('topoSigs', { bodyId: solidB.id })).faces.length : 0;
  check(faces === 6, `six flat faces (${faces})`);
  await ev(() => window.jdcad.undo()); await settle(); await wait(400);
  check((await bodies()).some((b) => b.kind === 'mesh'), 'undo: the mesh is back');
  const r = await call('add_feature', { command: 'mesh.convert', inputs: { bodies: ['Block'], keep: true } });
  check(r.ok, `add_feature mesh.convert (${r.ok ? '' : r.error})`);
  await settle();
  check((await bodies()).filter((b) => b.kind === 'mesh').length === 1 && (await feats()).at(-1).type === 'meshsolid', 'Keep Mesh: the mesh stays beside the solid');

  // ---------------------------------------------------------------- Export 3MF and STL
  await ev(() => { window.jdcad.setSelection([]); window.jdcad.runCommand('export.3mf'); });
  await waitDialog('EXPORT 3MF');
  check(await ev(() => window.jdcad.command.unit.value === 'mm' && window.jdcad.command.refine.value === 'medium'), 'EXPORT 3MF: Millimeter, Medium');
  await setSelect('refine', 'fine');
  await page.waitForFunction(() => /bodies, [\d,]+ triangles/.test(document.querySelector('.cmd-dialog')?.textContent || ''), null, { timeout: 20000 }).catch(() => {});
  check(/4 bodies, [\d,]+ triangles/.test(await dialogText()), `the note says what the file will hold (${(await dialogText()).match(/\d+ bod[^,]*, [\d,]+ triangles/)?.[0]})`);
  const m3 = await download(() => clickOK());
  const read3 = await readMeshFile(m3.name, new Uint8Array(m3.bytes));
  check(/\.3mf$/.test(m3.name) && read3.unit === 'mm' && read3.objects.length === 4 && read3.objects.some((o) => o.name === 'Plate Back'), `a 3MF in millimeters with 4 objects, named as the bodies (${read3.objects.map((o) => o.name).join(', ')})`);
  const block3 = read3.objects.find((o) => o.name === 'Block');
  check(!!block3 && Math.abs(meshStats(block3).volume - 16387.064) < 0.1, `the mesh body at its size in mm³ (${block3 && meshStats(block3).volume})`);
  await ev(() => window.jdcad.runCommand('export.stl'));
  await waitDialog('EXPORT STL');
  // an STL carries no unit: written in millimeters, the unit Insert Mesh reads one in, its size said in inches
  check(await ev(() => window.jdcad.command.unit.value === 'mm'), `EXPORT STL: Millimeter, as Insert Mesh reads it (${await ev(() => window.jdcad.command.unit.value)})`);
  await page.waitForFunction(() => /triangles, [^,]*"/.test(document.querySelector('.cmd-dialog')?.textContent || ''), null, { timeout: 20000 }).catch(() => {});
  check(/triangles, [^,]*" x [^,]*" x [^,]*"/.test(await dialogText()), `the note gives the size in inches (${(await dialogText()).match(/triangles, [^O]*/)?.[0]})`);
  await setSelect('refine', 'custom');
  await wait(300);
  check(await ev(() => window.jdcad.command.dev.row.offsetParent !== null && window.jdcad.command.ang.row.offsetParent !== null), 'Custom shows Surface Deviation and Normal Deviation');
  const stl = await download(() => clickOK());
  const readS = await readMeshFile(stl.name, new Uint8Array(stl.bytes));
  check(readS.objects[0].idx.length > 0 && stl.bytes.length === 84 + 50 * (stl.bytes.readUInt32LE(80)), `a binary STL (${stl.bytes.length} bytes)`);

  // ---------------------------------------------------------------- File > Open of a STEP assembly
  const parts = await ev(async () => {
    const app = window.jdcad;
    const ids = [...app.vp.bodies.values()].filter((b) => b.kind === 'solid').map((b) => b.id);
    const out = [];
    for (const id of ids.slice(0, 2)) out.push((await app.kernel.call('exportSTEP', { index: app.doc.marker - 1, ids: [id] })).text);
    return out;
  });
  const asm = stepAssembly('Gate Assembly', [{ name: 'Gate Plate', text: parts[0] }, { name: 'Gate Block', text: parts[1] }], [{ part: 0, at: [0, 0, 0] }, { part: 1, at: [0, 0, 5] }, { part: 1, at: [0, 0, 10] }]);
  const tabs0 = await ev(() => window.jdcad.docs.length);
  await withFile('__open', 'Gate Assembly.step', asm);
  await page.waitForFunction((n) => window.jdcad.docs.length === n + 1 && window.jdcad.compList?.length >= 4, tabs0, { timeout: 40000 }).catch(() => {});
  await settle();
  const comps = await ev(() => (window.jdcad.compList || []).map((c) => window.jdcad.compName(c.id)));
  check(await ev(() => window.jdcad.doc.name) === 'Gate Assembly', `a new design named Gate Assembly (${await ev(() => window.jdcad.doc.name)})`);
  check(comps.join('|') === 'Gate Assembly|Gate Plate|Gate Block|Gate Block (2)', `its components named the way the file names them (${comps.join(' | ')})`);
  check(await ev(() => window.jdcad.doc.dirty && !window.jdcad.doc.path), 'not saved yet');

  // ---------------------------------------------------------------- a dropped OBJ opens too
  const obj = writeOBJ([{ ...cube, name: 'Dropped Block' }]);
  await ev(async (text) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], 'Dropped.obj'));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, obj);
  await page.waitForFunction(() => window.jdcad.doc.name === 'Dropped' && [...window.jdcad.vp.bodies.values()].some((b) => b.kind === 'mesh'), null, { timeout: 30000 }).catch(() => {});
  check(await ev(() => window.jdcad.doc.name === 'Dropped' && [...window.jdcad.vp.bodies.values()].some((b) => b.kind === 'mesh' && b.name === 'Dropped')), 'a dropped OBJ opens as a new design with its mesh, named after the file');

  // ---------------------------------------------------------------- save and reopen
  const text = await ev(() => window.jdcad.doc.serialize());
  await ev((t) => window.jdcad.openDocument({ text: t, name: 'Reopened.ac3d', path: null }), text);
  await settle(); await wait(500);
  check(await ev(() => window.jdcad.doc.name === 'Reopened' && [...window.jdcad.vp.bodies.values()].some((b) => b.kind === 'mesh' && b.name === 'Dropped')), 'saved and reopened: the mesh is kept inside the design');

  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools|Download the React/.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
