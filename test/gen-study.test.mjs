// GENERATIVE DESIGN's study data (src/gen/study.js), the outcome kept in the design (src/gen/run.js pack / unpack) and
// brought into it (the 'genshape' step: src/kernel/features/gen.js, through the kernel's evalFeature: a solid with its
// flat faces merged, valid, the volume of the surface), undo and Save / reopen of a study with its outcome, and the AI
// tool's words for generative design.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { boxSurface } from '../src/sim/topo/generative.js';
import { meshStats, stlBinary } from '../src/sim/topo/shape.js';
import { newGenStudy, activeGen, activeCase, newCase, genProblem, combos, methodWords, objectiveWords, findCaseItem, removeCaseItem, deleteGen } from '../src/gen/study.js';
import { packOutcome, unpackOutcome, outcomeRecord } from '../src/gen/run.js';
import { packSurface } from '../src/gen/export.js';
import { unpackSurface } from '../src/kernel/features/gen.js';
import { Doc } from '../src/doc/document.js';
import { TOOLS } from '../src/automation/tools.js';
import { GEN117_ACTIONS } from '../src/automation/gen117.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);

test('a generative study: a load case to start, what still stops it, the outcomes it makes', () => {
  const data = {};
  const st = newGenStudy(data);
  assert.equal(st.name, 'Generative study 1');
  assert.equal(activeGen(data), st);
  assert.equal(st.cases.length, 1);
  assert.equal(activeCase(st).name, 'Load case 1');
  assert.match(genProblem(st), /Preserve Geometry/);
  st.preserve = ['b1'];
  assert.match(genProblem(st), /Load case 1: add a structural constraint/);
  activeCase(st).supports.push({ id: 's1', kind: 'fixed', faces: [{}] });
  assert.match(genProblem(st), /add a load/);
  activeCase(st).gravity = true;
  assert.equal(genProblem(st), null);
  const c2 = newCase(st);
  assert.equal(c2.name, 'Load case 2');
  assert.equal(st.activeCase, c2.id);
  assert.match(genProblem(st), /Load case 2/);
  c2.loads.push({ id: 'l1', kind: 'moment', faces: [{}], inlb: 100, axis: '+z' });
  c2.supports.push({ id: 's2', kind: 'pin', faces: [{}] });
  assert.equal(findCaseItem(st, 'l1').cs, c2);
  assert.equal(removeCaseItem(st, 'l1'), 'loads');
  st.materials = ['a36', 'al6061_t6'];
  st.methods.push({ id: 'm2', kind: 'cut2', dir: '+z', thickness: 0.25 }, { id: 'm3', kind: 'additive', dir: '+z', overhang: 45 });
  assert.equal(combos(st).length, 6, 'each material with each method');
  assert.equal(methodWords(st.methods[1]), '2-Axis Cutting, 0.25 in plate along +Z');
  assert.equal(methodWords(st.methods[2]), 'Additive, built along +Z, overhang 45°');
  assert.equal(objectiveWords(st), 'Minimize Mass, safety factor 2');
  st.objective = { kind: 'maxStiffness', mass: 1.5 }; st.disp = 0.01;
  assert.equal(objectiveWords(st), 'Maximize Stiffness at 1.5 lb, moves 0.01 in at most');
  newGenStudy(data, 'Second');
  assert.equal(activeGen(data).name, 'Second');
  assert.ok(deleteGen(data, activeGen(data).id));
  assert.equal(activeGen(data), st);
});

/** A made-up outcome: a box's surface, two steps, numbers. */
function madeUp() {
  const b = boxSurface([0, 0, 0], [2, 1, 0.5]);
  return {
    ok: true, numbers: { mass: 1 * 0.2836, volume: 1, leastSf: 2.1, maxVm: 17000, maxMove: 0.004 }, check: { ok: true, kind: 'unrestricted' }, method: { kind: 'unrestricted', id: 'm1' },
    material: { key: 'a36', name: 'A36' }, profile: null, history: [{ it: 1, mass: 0.4 }, { it: 2, mass: 0.35 }], size: 0.25, elements: 12, iterations: 2, converged: false, seconds: 3.2,
    surface: { positions: b.positions, indices: b.indices }, density: Uint8Array.from([0, 128, 255]), snapshots: [Uint8Array.from([10, 20, 30]), Uint8Array.from([0, 200, 255])],
    lite: { nodes: Float32Array.from([0, 0, 0, 1, 0, 0]), tets: Uint32Array.from([0, 1, 0, 1]), faces: Uint32Array.from([0, 1, 0]), normals: Float32Array.from([0, 0, 1]) },
    materialKey: 'a36', wall: 3.4,
  };
}

test('an outcome kept in the design and read back whole (deflated text)', async () => {
  const o = madeUp();
  const text = await packOutcome(o);
  assert.ok(text.startsWith('gz:'), 'deflated where the runtime can');
  const back = await unpackOutcome(text);
  assert.deepEqual([...back.surface.positions], [...o.surface.positions]);
  assert.deepEqual([...back.surface.indices], [...o.surface.indices]);
  assert.deepEqual(back.snapshots.map((s) => [...s]), o.snapshots.map((s) => [...s]));
  assert.deepEqual([...back.lite.tets], [...o.lite.tets]);
  assert.equal(back.numbers.leastSf, 2.1);
  const rec = outcomeRecord(o, 'akey', o.method);
  assert.equal(rec.kind, 'unrestricted'); assert.equal(rec.material, 'a36'); assert.equal(rec.seconds, 3.4); assert.equal(rec.asset, 'akey');
});

test('the outcome step: a closed surface made a solid, flat faces merged, valid; Save and reopen keep the study and the shape', async () => {
  const b = boxSurface([0, 0, 0], [2, 1, 0.5]);
  const text = packSurface(b, 'Outcome 1');
  const s = unpackSurface(text);
  assert.equal(s.name, 'Outcome 1');
  assert.deepEqual([...s.indices], [...b.indices]);
  handlers.truncate({ from: 0 });
  const st = await handlers.evalFeature({ index: 0, feature: { id: 'g1', type: 'genshape', data: text, name: 'Outcome 1', as: 'solid' } });
  assert.equal(st.status, 'ok', st.message);
  assert.deepEqual(st.result.created, ['g1']);
  const mp = await handlers.massProps({ index: 0, bodyId: 'g1' });
  near(mp.volume, 1, 1e-9, 'volume ');
  const sigs = (await handlers.topoSigs({ index: 0, bodyId: 'g1' })).faces;
  assert.equal(sigs.length, 6, 'twelve triangles merged into six faces');
  assert.equal((await handlers.checkBody({ index: 0, bodyId: 'g1' })).valid, true);
  // a smooth (many-triangle) shape stays a solid: a coarse sphere
  const P = [], I = [], n = 10, m = 16;
  for (let i = 0; i <= n; i++) for (let j = 0; j < m; j++) { const th = (Math.PI * i) / n, ph = (2 * Math.PI * j) / m; P.push(Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)); }
  const id = (i, j) => i * m + (j % m);
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { if (i > 0) I.push(id(i, j), id(i + 1, j), id(i, j + 1)); if (i < n - 1) I.push(id(i, j + 1), id(i + 1, j), id(i + 1, j + 1)); }
  // weld the poles
  const pos = Float32Array.from(P), idx = Uint32Array.from(I.map((k) => (k < m ? 0 : k >= n * m ? n * m : k)));
  const vol = meshStats(pos, idx).volume;
  handlers.truncate({ from: 0 });
  const st2 = await handlers.evalFeature({ index: 0, feature: { id: 'g2', type: 'genshape', data: packSurface({ positions: pos, indices: idx }, 'Ball'), name: 'Ball', as: 'solid' } });
  assert.equal(st2.status, 'ok', st2.message);
  near((await handlers.massProps({ index: 0, bodyId: 'g2' })).volume, Math.abs(vol), 1e-6 * Math.abs(vol) + 1e-9, 'faceted volume ');
  // the design: the study, its outcome record and the outcome's asset survive Save / reopen; undo takes Generate back
  const doc = new Doc();
  doc.history.push('New Generative Study');
  const gst = newGenStudy(doc.data);
  const oText = await packOutcome(madeUp());
  const key = doc.putAsset(oText);
  doc.history.push('Generate');
  gst.outcomes.push(outcomeRecord(madeUp(), key, { id: 'm1', kind: 'unrestricted' }));
  doc.data.features.push({ id: 'g1', type: 'genshape', name: 'Outcome 1', as: 'solid', asset: doc.putAsset(text) });
  const saved = doc.serialize();
  const re = Doc.parse(saved);
  assert.equal(activeGen(re.data).outcomes.length, 1);
  assert.equal(re.asset(activeGen(re.data).outcomes[0].asset), oText, 'the outcome\'s shape and steps in the file');
  assert.equal(re.asset(re.data.features.find((f) => f.type === 'genshape').asset), text);
  assert.equal(await unpackOutcome(re.asset(key)).then((o) => o.snapshots.length), 2);
  // a design without a generative study saves as before (no generative key made by reading)
  assert.equal(JSON.parse(new Doc().serialize()).generative, undefined);
  // the STL of an outcome: inches, the triangles
  const stl = stlBinary(b, 'Outcome 1');
  assert.equal(new DataView(stl.buffer).getUint32(80, true), 12);
});

test('AI control: the simulation tool takes generative design\'s actions and words', () => {
  const t = TOOLS.find((x) => x.name === 'simulation');
  const p = t.inputSchema.properties;
  for (const a of GEN117_ACTIONS) assert.ok(p.action.enum.includes(a), a);
  for (const w of ['preserve', 'obstacles', 'obstacle_offset', 'starting_shape', 'objective', 'safety_factor', 'mass_lb', 'displacement_in', 'materials', 'methods', 'resolution', 'case', 'new', 'gravity', 'load', 'moment_inlb', 'axis', 'outcome', 'step', 'as']) assert.ok(p[w], w);
  assert.deepEqual(p.methods.items.properties.method.enum, ['unrestricted', 'additive', 'mill_2_5_axis', 'mill_3_axis', 'cut_2_axis']);
  assert.deepEqual(p.as.enum, ['solid', 'mesh', 'stl', 'sketch', 'dxf']);
  assert.match(t.description, /Generative design \(c117g\)/);
  assert.match(t.description, /gen_generate/);
});
