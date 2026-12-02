// (0.117.0 m117) What the round 8 merge settled: MESH tools + PRINT (c120m) and MANUFACTURE (c121c) on top of 0.116.0's
// simulation, generative design, surfaces and FORM - one workspace order (CUT, PRINT, MANUFACTURE), the AI tools counted
// once, the mesh bodies 0.116.0 makes (Promote to Mesh Body, generative's Mesh Body) taken by the MESH tab's tools, the
// release packing the new workers, one icon per name. Made-up parts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { Doc } from '../src/doc/document.js';
import { resolveFeature } from '../src/doc/resolve.js';
import '../src/doc/formatResolvers.js';
import '../src/doc/meshResolvers.js';
import { shapeAsset } from '../src/sim/promote.js';
import { packSurface } from '../src/gen/export.js';
import { TOOLS } from '../src/automation/tools.js';
import { RELEASE_FILES } from '../tools/build-installer.mjs';

const read = (p) => fs.readFileSync(path.resolve(p), 'utf8');

test('one workspace order: CUT, then PRINT, then MANUFACTURE (each inserts itself after the one before)', () => {
  const ts = read('src/toolsets.js');
  const at = (s) => ts.indexOf(`${s}(app);`);
  assert.ok(at('registerCutTools') > 0 && at('registerCutTools') < at('registerPrintTools') && at('registerPrintTools') < at('registerCamTools'), 'registered CUT, PRINT, MANUFACTURE');
  assert.match(read('src/print/index.js'), /const after = Object\.keys\(WORKSPACES\)\.includes\('cutting'\) \? 'cutting'/);
  assert.match(read('src/cam/index.js'), /const after = keys\.includes\('printing'\) \? 'printing' : keys\.includes\('cutting'\) \? 'cutting'/);
  // GENERATIVE DESIGN stays right after SIMULATION, ANIMATION after RENDER (0.116.0's order)
  assert.match(read('src/gen/index.js'), /if \(k === 'simulation'\) WORKSPACES\[GEN\] = GEN_WORKSPACE/);
});

test('the AI tools: 62 in AlmostCAD (65 on the bridge; 0.118.0: + drawing_layout; 0.125.0: + almostvector), each name once with one description', () => {
  assert.equal(TOOLS.length, 62);
  const names = TOOLS.map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
  for (const n of ['print', 'cam', 'surface_analysis', 'form', 'simulation', 'cut']) assert.equal(names.filter((x) => x === n).length, 1, n);
  for (const t of TOOLS) assert.ok(typeof t.description === 'string' && t.description.length > 20, `${t.name} has its description`);
  // every e2e bridge count agrees
  for (const f of fs.readdirSync('e2e').filter((x) => /^electron-.*\.mjs$/.test(x))) {
    for (const m of read(`e2e/${f}`).matchAll(/tools\.length === (\d+)/g)) assert.equal(+m[1], 65, `${f} counts ${m[1]}`);
  }
});

test('the mesh bodies 0.116.0 makes take the MESH tab\'s tools: Promote to Mesh Body\'s step and generative\'s Mesh Body', async () => {
  await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
  // a made-up shape: a closed box of triangles, 2 x 1 x 1 in
  const P = [[0, 0, 0], [2, 0, 0], [2, 1, 0], [0, 1, 0], [0, 0, 1], [2, 0, 1], [2, 1, 1], [0, 1, 1]].flat();
  const I = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]].flat();
  const doc = new Doc();
  const surface = { positions: P, indices: I };
  doc.data.features = [
    // Promote to Mesh Body (src/sim/promote.js): the mesh import's own step, its triangles a design asset
    { id: 'prom', type: 'mesh', name: 'Mesh1', asset: doc.putAsset(shapeAsset(surface, 'Study1 shape')), units: 'in', up: 'z', center: false, fileName: 'Study1 shape' },
    { id: 'rep', type: 'meshrepair', bodies: ['prom'] },
    { id: 'red', type: 'meshremesh', bodies: ['prom'], mode: 'uniform', edgeParam: 'edge', iterationsParam: 'passes' },
    { id: 'cut', type: 'meshcut', bodies: ['prom'], plane: { kind: 'origin', name: 'YZ' }, offsetParam: 'off', flip: false, cutType: 'split', fill: true },
  ];
  doc.data.params = { edge: { expr: '0.3 in', kind: 'length' }, passes: { expr: '2', kind: 'count' }, off: { expr: '1.05 in', kind: 'length' } };
  doc.data.marker = doc.data.features.length;
  handlers.truncate({ from: 0 });
  const ctx = { doc, sketches: new Map(), planes: new Map(), axes: new Map(), prefs: {} };
  for (const [i, f] of doc.data.features.entries()) {
    const r = await handlers.evalFeature({ index: i, feature: resolveFeature(ctx, f) });
    assert.equal(r.status, 'ok', `${f.id}: ${r.message}`);
  }
  const a = handlers.meshNumbers({ index: 3, bodyId: 'prom' }), b = handlers.meshNumbers({ index: 3, bodyId: 'cut:prom' });
  assert.ok(a.closed && b.closed, 'both halves closed');
  assert.ok(Math.abs(a.volume + b.volume - 2) < 1e-6, `the halves make the 2 in³ block (${a.volume} + ${b.volume})`);
  // GENERATIVE DESIGN's Export Outcome > Mesh Body: its mesh body is Repaired and Reduced as any other
  const gen = [
    { id: 'g1', type: 'genshape', name: 'Outcome1', as: 'mesh', data: packSurface(surface, 'Outcome1') },
    { id: 'gr', type: 'meshrepair', bodies: ['g1'] },
    { id: 'gs', type: 'meshsmooth', bodies: ['g1'], iterations: 1, strength: 0.2 },
  ];
  handlers.truncate({ from: 0 });
  for (const [i, f] of gen.entries()) {
    const r = await handlers.evalFeature({ index: i, feature: f.type === 'genshape' ? { id: f.id, type: f.type, data: f.data, name: f.name, as: 'mesh' } : resolveFeature(ctx, f) });
    assert.notEqual(r.status, 'error', `${f.id}: ${r.message}`);
  }
  assert.equal(handlers.meshNumbers({ index: 2, bodyId: 'g1' }).triangles, 12);
  // one MESH tab: the file formats make it, the MESH tools add PREPARE and MODIFY's rows to it (never a second tab)
  const ff = read('src/commands/fileformats.js'), mt = read('src/commands/meshtools.js');
  assert.equal((ff.match(/id: 'mesh', label: 'MESH'/g) || []).length, 1);
  assert.match(mt, /WORKSPACES\.design\.tabs\.find\(\(t\) => t\.id === 'mesh'\)/);
  assert.ok(!/addDesignTab\(/.test(mt), 'the MESH tools add no tab of their own');
});

test('the release packs every worker a page starts by name (app.asar takes all of dist/)', () => {
  const b = read('build.mjs');
  for (const w of ['kernel-worker.js', 'sim-worker.js', 'print-slice-worker.js', 'cam-worker.js']) {
    assert.ok(RELEASE_FILES.includes(`dist/${w}`), `the installer checks dist/${w}`);
    assert.ok(b.includes(`outfile: path.join(dist, '${w}')`), `build.mjs makes ${w}`);
  }
  assert.ok(read('src/print/actions.js').includes("new URL('print-slice-worker.js', document.baseURI)"));
  assert.ok(read('src/cam/actions.js').includes("new URL('cam-worker.js', document.baseURI)"));
});

test('icons: each name once across the merged blocks (PRINT\'s own is print-ws; print is the paper printer)', () => {
  const t = read('src/ui/icons.js');
  const keys = [...t.matchAll(/^\s+'([a-z0-9.-]+)':\s*svg\(/gm)].map((m) => m[1]);
  const twice = keys.filter((k, i) => keys.indexOf(k) !== i);
  assert.deepEqual(twice, []);
  assert.ok(keys.includes('print-ws') && keys.includes('print'));
  assert.match(read('src/print/index.js'), /label: 'PRINT', icon: 'print-ws'/);
});
