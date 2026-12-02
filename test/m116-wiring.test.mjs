// (0.116.0 m116) The round 5-7 merge's wiring between branches, in the geometry engine and the commands that use it:
//   - SIMULATION's Promote to Mesh Body (src/sim/promote.js): the shape put in as the mesh import's own step, a mesh body
//     that Convert Mesh makes a solid;
//   - GENERATIVE DESIGN's Export Outcome as Mesh Body (features/gen.js genshape as 'mesh'): offered now that Convert Mesh
//     is in the build, a real mesh body of the step's component, convertible;
//   - FORM + SURFACE: an open form finishes as a surface body (test/form-kernel.test.mjs has the kernel's side).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { shapeAsset, promoteMesh, promotable } from '../src/sim/promote.js';
import { packSurface, exportKinds, hasMeshBodies } from '../src/gen/export.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

/** A closed L-shaped block 3 x 2 x 1/2 (an L of area 4): 20 triangles, wound outward. */
function lBlock() {
  const L = [[0, 0], [3, 0], [3, 1], [1, 1], [1, 2], [0, 2]], t = 0.5, n = L.length;
  const pos = [...L.flatMap(([x, y]) => [x, y, 0]), ...L.flatMap(([x, y]) => [x, y, t])];
  const idx = [];
  for (let k = 1; k + 1 < n; k++) { idx.push(0, k + 1, k); idx.push(n, n + k, n + k + 1); }
  for (let k = 0; k < n; k++) { const a = k, b = (k + 1) % n; idx.push(a, b, n + b, a, n + b, n + a); }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}
async function run(features) {
  handlers.truncate({ from: 0 });
  const st = [];
  for (let i = 0; i < features.length; i++) st.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return st;
}
const meshesAt = (index) => handlers.display({ index }).result.all.filter((b) => b.kind === 'mesh');

test('Promote to Mesh Body: the shape as the mesh import\'s step is a mesh body in inches; Convert Mesh makes it a solid of the shape\'s volume', async () => {
  const data = shapeAsset(lBlock(), 'Study1 shape');
  const st = await run([{ id: 'm', type: 'mesh', data, units: 'in', up: 'z', center: false, fileName: 'Study1 shape' }, { id: 'c', type: 'meshsolid', bodies: ['m'] }]);
  assert.equal(st[0].status, 'ok', st[0].message);
  const m = meshesAt(0);
  assert.equal(m.length, 1, 'one mesh body after the promote step');
  assert.equal(m[0].nameHint, 'Study1 shape');
  assert.equal(m[0].meta.mesh.closed, true);
  assert.equal(st[1].status, 'ok', st[1].message);
  const p = handlers.massProps({ index: 1, bodyId: 'c' });
  assert.ok(Math.abs(p.volume - 2) < 1e-6, `volume ${p.volume}`);
  assert.equal(meshesAt(1).length, 0, 'the solid takes the mesh body\'s place');
});

test('Promote to Mesh Body (the command\'s part): one commit of a mesh step at the marker; refused in words with nothing solved', async () => {
  const feats = [];
  const doc = {
    marker: 3, data: { simulation: { active: 's1', studies: [{ id: 's1', name: 'Bracket study' }] } },
    nextName: (b) => `${b}1`, putAsset: (t) => { doc.asset = t; return 'k1'; }, addFeature: (f) => feats.push(f),
  };
  let commits = 0, at = null, label = null;
  const app = { doc, simWs: { run: { ok: true, shape: lBlock() }, view: {} }, commit: async (l, fn, from) => { commits++; label = l; at = from; fn(doc); } };
  assert.equal(promotable(app).why, undefined);
  const r = await promoteMesh(app);
  assert.equal(commits, 1);
  assert.equal(at, 3);
  assert.match(label, /^Promote /);
  assert.equal(feats.length, 1);
  const f = feats[0];
  assert.equal(f.type, 'mesh');
  assert.equal(f.units, 'in');
  assert.equal(f.asset, 'k1');
  assert.equal(f.fileName, r.body);
  assert.ok(JSON.parse(doc.asset).acmesh === 1, 'the asset is the mesh import\'s packed mesh');
  const r2 = await promoteMesh(app, { name: 'Lighter bracket' });
  assert.equal(r2.body, 'Lighter bracket');
  const none = { doc, simWs: { run: { ok: true, shape: null }, view: {} }, commit: async () => { throw new Error('no commit'); } };
  await assert.rejects(promoteMesh(none), /Solve a Shape Optimization study first/);
});

test('Export Outcome as Mesh Body: offered when Convert Mesh is in the build; the outcome a mesh body of its component, convertible', async () => {
  const withMesh = { cmds: new Map([['mesh.convert', {}]]) };
  assert.equal(hasMeshBodies(withMesh), true);
  assert.deepEqual(exportKinds(withMesh, { kind: 'free' }), ['solid', 'mesh', 'stl']);
  assert.deepEqual(exportKinds({ cmds: new Map() }, { kind: 'free' }), ['solid', 'stl']);
  const data = packSurface(lBlock(), 'Outcome 3');
  // made inside a component: the mesh body belongs to it
  const st = await run([
    { id: 'cp', type: 'component', comps: [{ name: 'Gen', bodies: [] }] },
    { id: 'g', type: 'genshape', data, name: 'Outcome 3', as: 'mesh', comp: 'cp#0' },
    { id: 'c', type: 'meshsolid', bodies: ['g'] },
  ]);
  assert.equal(st[1].status, 'ok', st[1].message);
  assert.deepEqual(st[1].warnings || [], [], 'no "not in this build" warning');
  const m = meshesAt(1);
  assert.equal(m.length, 1);
  assert.equal(m[0].id, 'g');
  assert.equal(st[0].status, 'ok', st[0].message);
  assert.equal(m[0].comp, 'cp#0', 'the mesh body is in the component the step was made in');
  assert.equal(st[2].status, 'ok', st[2].message);
  assert.ok(Math.abs(handlers.massProps({ index: 2, bodyId: 'c' }).volume - 2) < 1e-6);
  // as Solid it is a solid straight away
  const st2 = await run([{ id: 'g', type: 'genshape', data, name: 'Outcome 3', as: 'solid' }]);
  assert.equal(st2[0].status, 'ok', st2[0].message);
  assert.ok(Math.abs(handlers.massProps({ index: 0, bodyId: 'g' }).volume - 2) < 1e-6);
  assert.equal(meshesAt(0).length, 0);
});

test('Ctrl+K tells the surface commands from the solid ones by their place (help/generated/commands.json is the palette\'s list)', async () => {
  const fs = await import('node:fs');
  const rows = JSON.parse(fs.readFileSync(new URL('../help/generated/commands.json', import.meta.url), 'utf8')).programs.jdcad;
  const by = new Map(rows.map((r) => [r.id, r]));
  for (const [s, d] of [['surf.extrude', 'extrude'], ['surf.revolve', 'revolve'], ['surf.sweep', 'sweep'], ['surf.loft', 'loft']]) {
    assert.equal(by.get(s)?.label, by.get(d)?.label, `${s} shares ${d}'s name`);
    assert.match(by.get(s).where, /SURFACE/);
    assert.notEqual(by.get(s).where, by.get(d).where);
  }
  assert.match(by.get('sim.promoteMesh')?.where || '', /SIMULATION › RESULTS › REPORT/);
});
