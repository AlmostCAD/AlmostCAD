// (0.113.0 c114i) The file formats round in the geometry engine: IGES out and back in (exact: planes, cylinders and
// circles come back as themselves), BREP, a STEP assembly as components with names and placements, mesh bodies
// (Insert Mesh: units, Y up, centered; measured, projected, moved, deleted, put in a component), Convert Mesh (faces
// merged where flat, open meshes refused or closed), mesh export at a deviation, and the document side (resolvers,
// save and reopen, undo of one step). Made-up parts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { packMeshes, writeSTL, readMeshFile } from '../src/io/meshfiles.js';
import { meshStats } from '../src/io/meshops.js';
import { parseIges, igesWriter } from '../src/io/iges.js';
import { readStepAssembly } from '../src/io/stepAssembly.js';
import { Doc, History } from '../src/doc/document.js';
import { resolveFeature } from '../src/doc/resolve.js';
import '../src/doc/formatResolvers.js';
import { stepAssembly } from './helpers/stepasm.mjs';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const XY = ORIGIN_FRAMES.XY;
const near = (a, b, tol = 1e-6, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}${a} != ${b}`);
const rect = (w, h, x0 = 0, y0 = 0) => [{ type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] }, { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] }];
const circ = (r, c) => [{ type: 'arc', c, r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c, r, a0: Math.PI, a1: 2 * Math.PI, ccw: true }];
const plate = (id, w = 4, h = 2, t = 0.5, holes = []) => ({ id, type: 'extrude', profiles: [{ frame: XY, region: { outer: rect(w, h), holes: holes.map((x) => circ(x.d / 2, x.c)) } }], mode: 'one', ext1: 'distance', d1: t });
const cyl = (id, r, h, c) => ({ id, type: 'primitive', shape: 'cylinder', frame: XY, r, h, center: c, op: 'new' });
async function run(features) {
  handlers.truncate({ from: 0 });
  const out = [];
  for (let i = 0; i < features.length; i++) out.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return out;
}
const vol = (i, id) => handlers.massProps({ index: i, bodyId: id }).volume;
const types = (i, id) => handlers.topoSigs({ index: i, bodyId: id }).faces.map((f) => f.t).sort().join(',');
const cube = (s = 1) => {
  const P = [[0, 0, 0], [s, 0, 0], [s, s, 0], [0, s, 0], [0, 0, s], [s, 0, s], [s, s, s], [0, s, s]];
  const F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return { name: 'Cube', pos: new Float32Array(P.flat()), idx: new Uint32Array(F.flat()) };
};
const meshData = (m = cube(), unit = null) => packMeshes({ format: 'stl', unit, objects: [m] });

test('IGES: a plate with a hole and a round bar go out and come back exact, as planes, cylinders and circles', async () => {
  const st = await run([plate('p1', 4, 2, 0.5, [{ d: 1, c: [1, 1] }]), cyl('c1', 0.75, 3, [6, 1])]);
  assert.ok(st.every((s) => s.status === 'ok'));
  const { text } = handlers.exportIGES({ index: 1, names: { p1: 'Plate', c1: 'Bar' } });
  const file = parseIges(text);
  assert.equal(file.global.unitName, 'IN');
  const counts = {};
  for (const e of file.entities.values()) counts[e.type] = (counts[e.type] || 0) + 1;
  assert.equal(counts[144], 10, 'a trimmed surface per face (7 + 3)');
  assert.ok(counts[128] === 10 && counts[142] >= 11 && counts[126] > 0 && counts[102] > 0);
  assert.ok([...file.entities.values()].filter((e) => e.type === 144).every((e) => !e.dependent));
  const info = await handlers.inspectCad({ text, format: 'iges' });
  assert.equal(info.solids, 2);
  assert.equal(info.skipped, 0);
  const r = await handlers.evalFeature({ index: 2, feature: { id: 'i1', type: 'import', format: 'iges', data: text, units: 'file', name: 'Back', fileName: 'Back' } });
  assert.equal(r.status, 'ok', r.message);
  assert.deepEqual(r.result.created, ['i1', 'i1~1']);
  near(vol(2, 'i1'), vol(1, 'p1'), 1e-6, 'plate ');
  near(vol(2, 'i1~1'), vol(1, 'c1'), 1e-6, 'bar ');
  assert.equal(types(2, 'i1'), types(1, 'p1'));
  assert.equal(types(2, 'i1~1'), types(1, 'c1'));
  assert.ok((await handlers.checkBody({ index: 2, bodyId: 'i1' })).valid);
  // the hole's edge is a circle again
  assert.ok(handlers.topoSigs({ index: 2, bodyId: 'i1' }).edges.some((e) => e.t === 'CIRCLE' && Math.abs(e.r - 0.5) < 1e-9));
  // written in millimeters: read back the same size
  const mm = handlers.exportIGES({ index: 1, unit: 'mm' }).text;
  assert.equal(parseIges(mm).global.unitName, 'MM');
  const r2 = await handlers.evalFeature({ index: 2, feature: { id: 'i2', type: 'import', format: 'iges', data: mm, units: 'file', name: 'MM' } });
  near(vol(2, 'i2'), vol(1, 'p1'), 1e-5);
  // a file of curves only says so
  const w = igesWriter({ name: 'Curves' });
  w.curve({ deg: 1, knots: [0, 0, 1, 1], poles: [[0, 0, 0], [1, 0, 0]], weights: [1, 1] });
  await assert.rejects(handlers.inspectCad({ text: w.text().replace(/00010000D/g, '00000000D'), format: 'iges' }), /no surfaces or solids/);
});

test('IGES: a part with rounded edges (cylinders and spheres at its corners) reads back to its volume', async () => {
  const st = await run([plate('p1', 3, 3, 1)]);
  // the four top edges rounded (tori where they meet the corners' cylinders... and a shell)
  const n = handlers.topoSigs({ index: 0, bodyId: 'p1' }).edges.length;
  const up = [];
  for (let i = 0; i < n; i++) { const { sig } = handlers.sig({ index: 0, bodyId: 'p1', kind: 'edge', i }); if (sig.t === 'LINE' && Math.abs(sig.s[2] - 1) < 1e-9 && Math.abs(sig.e[2] - 1) < 1e-9) up.push({ kind: 'edge', body: 'p1', sig }); }
  assert.equal(up.length, 4);
  const fl = await handlers.evalFeature({ index: 1, feature: { id: 'f1', type: 'fillet', edges: up, r: 0.25 } });
  assert.equal(fl.status, 'ok', fl.message);
  const v1 = vol(1, 'p1');
  const { text } = handlers.exportIGES({ index: 1 });
  const r = await handlers.evalFeature({ index: 2, feature: { id: 'i1', type: 'import', format: 'iges', data: text, units: 'file', name: 'Back' } });
  assert.equal(r.status, 'ok', r.message);
  // OpenCascade's quick volume of B-spline faces is a little off: within a tenth of a percent
  near(vol(2, 'i1'), v1, 2e-3 * v1);
  assert.ok(st[0].status === 'ok');
});

test('IGES (round 2 fix): a ball, a ring, a dome, half a ring, a cone and a filleted plate with a rounded hole come back as closed solids', async () => {
  const XZ = ORIGIN_FRAMES.XZ;
  const edgesWhere = (i, id, pred) => {
    const n = handlers.topoSigs({ index: i, bodyId: id }).edges.length;
    const out = [];
    for (let k = 0; k < n; k++) { const { sig } = handlers.sig({ index: i, bodyId: id, kind: 'edge', i: k }); if (pred(sig)) out.push({ kind: 'edge', body: id, sig }); }
    return out;
  };
  const cases = {
    ball: [{ id: 's', type: 'sphere', frame: XY, d: 3, op: 'new' }],
    ring: [{ id: 's', type: 'torus', frame: XY, d1: 4, d2: 1, op: 'new' }],
    dome: [{ id: 's', type: 'sphere', frame: XY, d: 3, op: 'new' }, { id: 'b', type: 'primitive', shape: 'cylinder', frame: XY, r: 3, h: 3, center: [0, 0], op: 'cut', targets: ['s'] }],
    halfRing: [{ id: 's', type: 'torus', frame: XY, d1: 4, d2: 1, op: 'new' }, { id: 'b', type: 'primitive', shape: 'cylinder', frame: XY, r: 5, h: 3, center: [0, 0], op: 'cut', targets: ['s'] }],
    cone: [{ id: 's', type: 'revolve', profiles: [{ frame: XZ, region: { outer: [{ type: 'line', a: [0, 0], b: [2, 0] }, { type: 'line', a: [2, 0], b: [0, 3] }, { type: 'line', a: [0, 3], b: [0, 0] }], holes: [] } }], axis: { kind: 'line', o: [0, 0, 0], d: [0, 0, 1] }, mode: 'full', angle1: 360, op: 'new' }],
    plate: [{ ...plate('s', 6, 4, 0.5, [{ d: 1, c: [3, 2] }]) }],
  };
  for (const [what, feats] of Object.entries(cases)) {
    let st = await run(feats);
    let last = feats.length - 1;
    if (what === 'plate') {
      // the four corners rounded, then the hole's top edge (a piece of a ring)
      const corners = edgesWhere(0, 's', (g) => g.t === 'LINE' && Math.abs(g.s[0] - g.e[0]) < 1e-9 && Math.abs(g.s[1] - g.e[1]) < 1e-9 && [0, 6].includes(Math.round(g.s[0])) && [0, 4].includes(Math.round(g.s[1])));
      assert.equal(corners.length, 4);
      st = [await handlers.evalFeature({ index: 1, feature: { id: 'f1', type: 'fillet', edges: corners, r: 0.5 } })];
      const rim = edgesWhere(1, 's', (g) => g.t === 'CIRCLE' && Math.abs(g.cc[2] - 0.5) < 1e-9 && Math.abs(g.cc[0] - 3) < 1e-9 && Math.abs(g.cc[1] - 2) < 1e-9);
      assert.equal(rim.length, 1);
      st.push(await handlers.evalFeature({ index: 2, feature: { id: 'f2', type: 'fillet', edges: rim, r: 0.125 } }));
      last = 2;
    }
    assert.ok(st.every((x) => x.status === 'ok'), `${what}: ${st.map((x) => x.message).join(' ')}`);
    const v0 = vol(last, 's');
    const kinds = types(last, 's');
    const { text } = handlers.exportIGES({ index: last, ids: ['s'], names: { s: what } });
    const info = await handlers.inspectCad({ text, format: 'iges' });
    assert.equal(info.solids, 1, `${what}: one closed solid in the file`);
    const r = await handlers.evalFeature({ index: last + 1, feature: { id: 'i1', type: 'import', format: 'iges', data: text, units: 'file', name: 'Back' } });
    assert.equal(r.status, 'ok', `${what}: ${r.message} ${(r.warnings || []).join(' ')}`);
    near(vol(last + 1, 'i1'), v0, 1e-6 * v0, `${what} volume `);
    assert.equal(types(last + 1, 'i1'), kinds, `${what}: the same kinds of faces`);
    assert.ok((await handlers.checkBody({ index: last + 1, bodyId: 'i1' })).valid, `${what}: valid`);
  }
});

test('Mesh files (round 2 fix): an STL or OBJ written without a unit is in the unit Insert Mesh reads one in, so a 3" ball comes back 3"', async () => {
  const { exportData } = await import('../src/automation/fileformat-tools.js');
  const { MESH_FILE_UNIT } = await import('../src/commands/fileformats.js');
  const { unitScale } = await import('../src/io/formats.js');
  await run([{ id: 'ball', type: 'sphere', frame: XY, d: 3, op: 'new' }]);
  const app = {
    doc: { marker: 1, name: 'Balls', bodyState: () => ({ name: 'Ball' }) },
    vp: { bodies: new Map([['ball', { kind: 'solid' }]]) },
    kernel: { call: async (name, args) => { const r = await handlers[name](args); return r?.result ?? r; } },
  };
  for (const format of ['stl', 'obj']) {
    const out = await exportData(app, { format, ids: ['ball'] }, { bodyName: () => 'Ball' });
    assert.equal(out.extra.units, MESH_FILE_UNIT, `${format}: written in ${out.extra.units}`);
    const read = await readMeshFile(`Ball.${format}`, typeof out.data === 'string' ? new TextEncoder().encode(out.data) : out.data);
    assert.equal(read.unit ?? null, null, `${format} carries no unit of its own`);
    // read back the way Insert Mesh reads a file with no unit
    const s = unitScale(MESH_FILE_UNIT);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < read.objects[0].pos.length; i += 3) { lo = Math.min(lo, read.objects[0].pos[i] * s); hi = Math.max(hi, read.objects[0].pos[i] * s); }
    near(hi - lo, 3, 1e-3, `${format}: the ball read back `);
  }
});

test('BREP: written in millimeters and read back at the size it was', async () => {
  await run([plate('p1', 4, 2, 0.5, [{ d: 1, c: [1, 1] }])]);
  const { text } = handlers.exportBREP({ index: 0 });
  assert.match(text, /CASCADE Topology/);
  const info = await handlers.inspectCad({ text, format: 'brep', units: 'mm' });
  near(info.bbox.max[0] - info.bbox.min[0], 4, 1e-6);
  const r = await handlers.evalFeature({ index: 1, feature: { id: 'b1', type: 'import', format: 'brep', data: text, units: 'mm', name: 'Brep' } });
  assert.equal(r.status, 'ok');
  near(vol(1, 'b1'), vol(0, 'p1'), 1e-9);
  // read as inches it is 25.4 times the size
  const r2 = await handlers.evalFeature({ index: 1, feature: { id: 'b2', type: 'import', format: 'brep', data: text, units: 'in', name: 'Brep' } });
  near(handlers.massProps({ index: 1, bodyId: 'b2' }).bbox.max[0], 4 * 25.4, 1e-6);
  assert.equal(r2.status, 'ok');
  await assert.rejects(handlers.inspectCad({ text: 'nothing here', format: 'brep' }), /BREP/);
});

test('STEP assembly: components named after the products, parts placed where the file puts them, a part read once', async () => {
  await run([plate('p1', 4, 2, 0.25), cyl('c1', 0.25, 1, [0, 0])]);
  const plateStep = (await handlers.exportSTEP({ index: 1, ids: ['p1'] })).text;
  const pinStep = (await handlers.exportSTEP({ index: 1, ids: ['c1'] })).text;
  const asm = stepAssembly('Bracket Assembly', [{ name: 'Base Plate', text: plateStep }, { name: 'Pin', text: pinStep }], [
    { part: 0, at: [0, 0, 0] }, { part: 1, at: [1, 1, 0.25] }, { part: 1, at: [3, 1, 0.25] },
    { part: 1, at: [10, 0, 0], z: [1, 0, 0], x: [0, 1, 0] },
  ]);
  const tree = readStepAssembly(asm);
  assert.ok(tree);
  assert.equal(tree.parts.size, 2);
  assert.equal(tree.roots[0].name, 'Bracket Assembly');
  assert.deepEqual(tree.roots[0].children.map((c) => c.node.name), ['Base Plate', 'Pin', 'Pin', 'Pin']);
  const info = await handlers.inspectCad({ text: asm, format: 'step' });
  assert.deepEqual(info.assembly, { parts: 2, instances: 4, components: 5 });
  const r = await handlers.evalFeature({ index: 2, feature: { id: 'a1', type: 'import', format: 'step', assembly: true, data: asm, units: 'file', name: 'Bracket', fileName: 'Bracket' } });
  assert.equal(r.status, 'ok', r.message);
  assert.equal(r.result.created.length, 4);
  const d = handlers.display({ index: 2, quality: 0.5 }).result;
  const comps = d.comps.filter((c) => c.id.startsWith('a1#'));
  assert.deepEqual(comps.map((c) => c.name), ['Bracket Assembly', 'Base Plate', 'Pin', 'Pin (2)', 'Pin (3)']);
  assert.ok(comps.slice(1).every((c) => c.parent === 'a1#0') && comps[0].parent === null);
  const body = (k) => d.all.find((b) => b.comp === `a1#${k}`);
  // the pins where the assembly put them (the pin was drawn at the origin), the last one turned to lie along X
  const bb = (k) => handlers.massProps({ index: 2, bodyId: body(k).id }).bbox;
  near(bb(2).min[0], 0.75, 1e-6); near(bb(2).min[2], 0.25, 1e-6); near(bb(3).min[0], 2.75, 1e-6);
  near(bb(4).max[0] - bb(4).min[0], 1, 1e-6, 'turned pin length along X ');
  near(vol(2, body(1).id), vol(1, 'p1'), 1e-6);
  assert.equal(body(2).nameHint, 'Pin');
  // the component's placement is where its part went
  near(comps[3].m[12], 3 * 1, 1e-9);
  // a file whose tree does not read right (a plain part) imports whole, as before
  const plain = await handlers.inspectCad({ text: plateStep, format: 'step' });
  assert.equal(plain.assembly, null);
});

test('Insert Mesh: a mesh body in the units asked, Y up turned to Z up, centered, drawn with the bodies', async () => {
  const st = await run([{ id: 'm1', type: 'mesh', data: meshData(cube(25.4)), units: 'mm', fileName: 'Cube' }]);
  assert.equal(st[0].status, 'ok');
  const d = handlers.display({ index: 0, quality: 1 }).result;
  const m = d.bodies.find((b) => b.id === 'm1');
  assert.equal(m.kind, 'mesh');
  assert.equal(m.nameHint, 'Cube');
  assert.deepEqual(m.meta.mesh, { triangles: 12, vertices: 8, closed: true, holes: 0, nonManifold: 0, inside_out: false });
  assert.equal(m.mesh.indices.length, 36);
  assert.deepEqual([...m.mesh.faceRanges], [0, 36]);
  near(handlers.massProps({ index: 0, bodyId: 'm1' }).volume, 1, 1e-5);
  // known tokens are not sent again
  const again = handlers.display({ index: 0, quality: 1, known: { m1: m.token } }).result.bodies.find((b) => b.id === 'm1');
  assert.ok(again.same && !again.mesh);
  // Y up and centered: a 1 x 2 x 3 box (Y the tall side in the file) stands 2 tall, its footprint on the origin
  const box = cube(1);
  box.pos = box.pos.map((v, i) => (i % 3 === 1 ? v * 2 : i % 3 === 2 ? v * 3 : v));
  const st2 = await run([{ id: 'm2', type: 'mesh', data: meshData(box), units: 'in', up: 'y', center: true, fileName: 'Box' }]);
  assert.equal(st2[0].status, 'ok');
  const b = handlers.massProps({ index: 0, bodyId: 'm2' }).bbox;
  near(b.min[2], 0); near(b.max[2], 2); near(b.min[0], -0.5); near(b.max[0], 0.5); near(b.max[1] - b.min[1], 3);
  // an open mesh says so
  const open = cube(1); open.idx = open.idx.slice(0, 30);
  const st3 = await run([{ id: 'm3', type: 'mesh', data: meshData(open), units: 'in', fileName: 'Open' }]);
  assert.equal(st3[0].status, 'warn');
  assert.match(st3[0].message, /open/);
});

test('mesh bodies measured, projected, moved, copied, put in a component and deleted', async () => {
  const st = await run([
    plate('p1', 4, 2, 0.5),
    { id: 'm1', type: 'mesh', data: meshData(cube(1)), units: 'in', fileName: 'Cube', z: 2 },
  ]);
  assert.ok(st.every((s) => s.status === 'ok'));
  const one = await handlers.measure({ index: 1, a: { kind: 'body', body: 'm1' } });
  near(one.volume, 1); near(one.area, 6);
  assert.equal(one.mesh.triangles, 12);
  const two = await handlers.measure({ index: 1, a: { kind: 'mesh', body: 'm1', p: [0.5, 0.5, 2] }, b: { kind: 'face', body: 'p1', index: handlers.topoSigs({ index: 1, bodyId: 'p1' }).faces.findIndex((f) => f.n && f.n[2] > 0.99) } });
  near(two.distance, 1.5);
  // Project: where the sketch plane cuts it (a square), else its outline
  const cut = handlers.project({ index: 2, frame: { o: [0, 0, 2.5], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] }, refs: [{ kind: 'mesh', body: 'm1', key: 'j1' }] }).curves;
  assert.equal(cut.length, 4);
  assert.ok(cut.every((c) => c.type === 'line' && c.key === 'j1'));
  const outline = handlers.project({ index: 2, frame: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] }, refs: [{ kind: 'mesh', body: 'm1', key: 'j2' }] }).curves;
  assert.ok(outline.length >= 4 && outline.every((c) => c.type === 'line'));
  // moved and copied with Move/Copy
  await handlers.evalFeature({ index: 2, feature: { id: 'mv', type: 'move', bodies: ['m1'], translate: [5, 0, 0], copy: false } });
  near(handlers.massProps({ index: 2, bodyId: 'm1' }).bbox.min[0], 5);
  const cp = await handlers.evalFeature({ index: 3, feature: { id: 'cp', type: 'move', bodies: ['m1', 'p1'], translate: [0, 5, 0], copy: true } });
  assert.ok(cp.result.created.includes('cp:m1') && cp.result.created.includes('cp:p1'), JSON.stringify(cp.result));
  // into a component of its own, then deleted
  await handlers.evalFeature({ index: 4, feature: { id: 'k', type: 'component', comps: [{ name: 'Scan', bodies: ['m1'] }] } });
  assert.equal(handlers.display({ index: 4 }).result.all.find((b) => b.id === 'm1').comp, 'k#0');
  const rm = await handlers.evalFeature({ index: 5, feature: { id: 'rm', type: 'remove', bodies: ['cp:m1'] } });
  assert.deepEqual(rm.result.removed, ['cp:m1']);
  const gone = await handlers.evalFeature({ index: 6, feature: { id: 'rc', type: 'remove', bodies: [], comps: ['k#0'] } });
  assert.ok(gone.result.removed.includes('m1'));
  assert.ok(!handlers.display({ index: 6 }).result.all.some((b) => b.kind === 'mesh'));
});

test('Convert Mesh: a closed mesh a solid of flat faces; an open one refused, or closed when asked', async () => {
  // a bar whose top is drawn with extra points: still six faces
  const P = [[0, 0, 0], [2, 0, 0], [2, 1, 0], [0, 1, 0], [0, 0, 1], [2, 0, 1], [2, 1, 1], [0, 1, 1], [1, 0, 1], [1, 1, 1]];
  const F = [[0, 2, 1], [0, 3, 2], [4, 8, 9], [4, 9, 7], [8, 5, 6], [8, 6, 9], [0, 1, 5], [0, 5, 8], [0, 8, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 9], [2, 9, 6], [3, 0, 4], [3, 4, 7]];
  const bar = { name: 'Bar', pos: new Float32Array(P.flat()), idx: new Uint32Array(F.flat()) };
  const st = await run([{ id: 'm1', type: 'mesh', data: meshData(bar), units: 'in', fileName: 'Bar' }, { id: 'cv', type: 'meshsolid', bodies: ['m1'] }]);
  assert.equal(st[1].status, 'ok', st[1].message);
  assert.deepEqual(st[1].result.created, ['cv']);
  assert.deepEqual(st[1].result.removed, ['m1']);
  near(vol(1, 'cv'), 2, 1e-9);
  const sig = handlers.topoSigs({ index: 1, bodyId: 'cv' });
  assert.equal(sig.faces.length, 6);
  assert.equal(sig.edges.length, 12);
  assert.ok((await handlers.checkBody({ index: 1, bodyId: 'cv' })).valid);
  // Keep Mesh leaves it
  const keep = await run([{ id: 'm1', type: 'mesh', data: meshData(bar), units: 'in', fileName: 'Bar' }, { id: 'cv', type: 'meshsolid', bodies: ['m1'], keep: true }]);
  assert.deepEqual(keep[1].result.removed, []);
  // a mesh drawn inside out comes out a solid the right way round
  const inv = cube(2); for (let t = 0; t < inv.idx.length; t += 3) { const s = inv.idx[t + 1]; inv.idx[t + 1] = inv.idx[t + 2]; inv.idx[t + 2] = s; }
  const st3 = await run([{ id: 'm1', type: 'mesh', data: meshData(inv), units: 'in', fileName: 'Inv' }, { id: 'cv', type: 'meshsolid', bodies: ['m1'] }]);
  near(vol(1, 'cv'), 8, 1e-9);
  assert.equal(st3[1].status, 'ok');
  // open: refused in words, or closed by Close Small Holes
  const open = cube(1); open.idx = open.idx.slice(0, 30);
  const no = await run([{ id: 'm1', type: 'mesh', data: meshData(open), units: 'in', fileName: 'Open' }, { id: 'cv', type: 'meshsolid', bodies: ['m1'] }]);
  assert.equal(no[1].status, 'error');
  assert.match(no[1].message, /open \(1 hole\).*Close Small Holes/);
  const small = await run([{ id: 'm1', type: 'mesh', data: meshData(open), units: 'in', fileName: 'Open' }, { id: 'cv', type: 'meshsolid', bodies: ['m1'], close: true, maxHole: 3 }]);
  assert.equal(small[1].status, 'error');
  assert.match(small[1].message, /bigger than 3 edges/);
  const yes = await run([{ id: 'm1', type: 'mesh', data: meshData(open), units: 'in', fileName: 'Open' }, { id: 'cv', type: 'meshsolid', bodies: ['m1'], close: true, maxHole: 8 }]);
  assert.equal(yes[1].status, 'ok', yes[1].message);
  near(vol(1, 'cv'), 1, 1e-9);
});

test('mesh export: solids tessellated at the deviation asked, welded closed; meshes as they are', async () => {
  await run([cyl('c1', 1, 2, [0, 0]), { id: 'm1', type: 'mesh', data: meshData(cube(1)), units: 'in', fileName: 'Cube', x: 5 }]);
  const coarse = handlers.exportMeshes({ index: 1, tolerance: 0.05, angularTolerance: 0.5 }).result.meshes;
  const fine = handlers.exportMeshes({ index: 1, tolerance: 0.0005, angularTolerance: 0.05 }).result.meshes;
  const c = coarse.find((m) => m.id === 'c1'), f = fine.find((m) => m.id === 'c1');
  assert.ok(f.idx.length > c.idx.length * 3, `${f.idx.length} vs ${c.idx.length}`);
  assert.ok(meshStats(f).closed, 'the tessellated solid is closed');
  near(meshStats(f).volume, Math.PI * 2, 0.01);
  assert.equal(coarse.find((m) => m.id === 'm1').idx.length, 36);
  // and an STL of them reads back
  const back = await readMeshFile('x.stl', writeSTL(fine, { binary: true }));
  assert.equal(back.objects[0].idx.length, fine.reduce((s, m) => s + m.idx.length, 0));
});

test('the document: features resolve, a design saves and reopens with its mesh and file, undo takes one step back', async () => {
  const doc = new Doc();
  const hist = new History(doc);
  const text = writeSTL([cube(10)], { binary: false });
  const file = await readMeshFile('Block.stl', new TextEncoder().encode(text));
  hist.push('Insert Mesh');
  const asset = doc.putAsset(packMeshes(file));
  doc.addFeature({ id: 'mesh1', type: 'mesh', name: 'Mesh1', asset, units: 'mm', fileName: 'Block', xParam: doc.newParam('1 in', 'length', 'mesh1') });
  hist.push('Convert Mesh');
  doc.addFeature({ id: 'cv1', type: 'meshsolid', name: 'ConvertMesh1', bodies: ['mesh1'], close: true, maxHole: 12, keep: false });
  const ctx = { doc, sketches: new Map() };
  const r = resolveFeature(ctx, doc.features[0]);
  assert.equal(r.type, 'mesh');
  assert.equal(r.x, 1);
  assert.equal(r.units, 'mm');
  assert.equal(resolveFeature(ctx, doc.features[1]).maxHole, 12);
  // saved and reopened: the mesh came with it
  const back = Doc.parse(doc.serialize());
  const r2 = resolveFeature({ doc: back, sketches: new Map() }, back.features[0]);
  assert.equal(r2.data, r.data);
  const st = await run([r2, resolveFeature({ doc: back, sketches: new Map() }, back.features[1])]);
  assert.ok(st.every((s) => s.status === 'ok'), JSON.stringify(st.map((s) => s.message)));
  near(vol(1, 'cv1'), 1000 / 25.4 ** 3, 1e-6);
  // one undo takes the convert back, the insert stays
  hist.undo();
  assert.deepEqual(doc.features.map((f) => f.type), ['mesh']);
  // an import saved before this round (no format) resolves exactly as it did
  const old = resolveFeature(ctx, { id: 'imp', type: 'import', data: 'ISO-10303-21;', units: 'file', fileName: 'Old' });
  assert.deepEqual(Object.keys(old).sort(), ['comp', 'data', 'id', 'name', 'suppressed', 'type', 'units']);
});

test('IGES from other programs: lines, arcs moved by a matrix, a plane (108), and a boundary given in the surface\'s own (u, v)', async () => {
  handlers.truncate({ from: 0 });
  const w = igesWriter({ name: 'Other' });
  // a 4 x 2 face with a round end: three lines and a half circle (an arc drawn at the origin, moved by a 124 to x = 4, y = 1)
  const L = (a, b) => w.raw(110, [...a, ...b]);
  const move = w.raw(124, [1, 0, 0, 4, 0, 1, 0, 1, 0, 0, 1, 0]);
  const arc = w.raw(100, [0, 0, 0, 0, -1, 0, 1], { matrix: move });
  const outer = w.raw(102, [4, L([0, 0, 0], [4, 0, 0]), arc, L([4, 2, 0], [0, 2, 0]), L([0, 2, 0], [0, 0, 0])]);
  const plane = w.raw(108, [0, 0, 1, 0, 0, 0, 0, 0, 0]);
  w.trimmed(plane, outer);
  // a B-spline patch 0..2 x 0..1 bounded only in its own (u, v): a triangle half of it
  const patch = w.surface({ degU: 1, degV: 1, knotsU: [0, 0, 1, 1], knotsV: [0, 0, 1, 1], poles: [[[0, 5, 0], [0, 6, 0]], [[2, 5, 0], [2, 6, 0]]], weights: [[1, 1], [1, 1]] });
  const uv = w.raw(102, [3, L([0, 0, 0], [1, 0, 0]), L([1, 0, 0], [1, 1, 0]), L([1, 1, 0], [0, 0, 0])]);
  const b = w.raw(142, [0, patch, uv, 0, 1]);
  w.raw(144, [patch, 1, 0, b], { dependent: false });
  const text = w.text();
  const info = await handlers.inspectCad({ text, format: 'iges' });
  assert.equal(info.read, 2, JSON.stringify(info));
  assert.equal(info.skipped, 0);
  near(info.bbox.max[0], 5, 1e-6, 'the arc reaches x = 5 ');
  const r = await handlers.evalFeature({ index: 0, feature: { id: 'o1', type: 'import', format: 'iges', data: text, units: 'file', name: 'Other' } });
  assert.equal(r.status, 'warn');
  assert.match(r.message, /surfaces/);
  const area = r.result.created.map((id) => handlers.massProps({ index: 0, bodyId: id }).area).reduce((s, a) => s + a, 0);
  near(area, 8 + Math.PI / 2 + 1, 1e-4, 'the faces\' area ');
});
