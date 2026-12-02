// (0.113.0 c118f) The kernel side of surface bodies: every SURFACE step built from made-up curves and parts, measured
// against areas and volumes worked by hand, each body passing the validity gate (an open shell's own), plus the
// analyses' answers (curvature, isocurves, combs, the tightest radius), Boundary Fill's cells, the flat development's
// outline, solid steps leaving surfaces alone, and surfaces as tools for Split Body and Replace Face.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
const L = (a, b) => ({ type: 'line', a, b });
const XY = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] };
async function run(fs) {
  handlers.truncate({ from: 0 });
  const out = [];
  for (let i = 0; i < fs.length; i++) out.push(await handlers.evalFeature({ index: i, feature: fs[i] }));
  return out;
}
const ok = (st) => st.forEach((s, i) => assert.ok(s.status === 'ok' || s.status === 'warn', `step ${i}: ${s.status} ${s.message}`));
const clean = (st) => st.forEach((s, i) => assert.equal(s.status, 'ok', `step ${i}: ${s.message}`));
const kinds = (i) => Object.fromEntries(handlers.display({ index: i, quality: 0.5 }).result.all.map((b) => [b.id, b.kind]));
const props = (i, id) => handlers.massProps({ index: i, bodyId: id });
const valid = (i, id) => assert.ok(handlers.checkBody({ index: i, bodyId: id }).valid, `${id} valid`);
const edgeRefs = (i, body, pred) => handlers.topoSigs({ index: i, bodyId: body }).edges.filter(pred).map((sig) => ({ kind: 'edge', body, sig }));
const faceRefs = (i, body, pred = () => true) => handlers.topoSigs({ index: i, bodyId: body }).faces.filter(pred).map((sig) => ({ kind: 'face', body, sig }));
const square = (z = 0, s = 2) => [L([0, 0, z], [s, 0, z]), L([s, 0, z], [s, s, z]), L([s, s, z], [0, s, z]), L([0, s, z], [0, 0, z])];
const tube = { id: 'sq', type: 'surfExtrude', chains: [{ segs: square(), n: [0, 0, 1] }], mode: 'one', d1: 2, op: 'new' };
const cyl = { id: 'cy', type: 'surfExtrude', chains: [{ segs: [{ type: 'circle', c: [0, 0, 0], r: 1, n: [0, 0, 1] }], n: [0, 0, 1] }], mode: 'one', d1: 4, op: 'new' };
const sheet = { id: 'sh', type: 'surfExtrude', chains: [{ segs: [L([0, 0, 0], [4, 0, 0])], n: [0, 0, 1] }], mode: 'one', d1: 2, op: 'new' };
const xPlane = (x) => ({ kind: 'frame', frame: { o: [x, 0, 0], x: [0, 1, 0], y: [0, 0, 1], n: [1, 0, 0] } });

test('Extrude of open curves makes a surface body: its area, no volume, a valid open shell, Symmetric and Two Sides', async () => {
  const st = await run([{ id: 'e', type: 'surfExtrude', chains: [{ segs: [L([0, 0, 0], [4, 0, 0]), L([4, 0, 0], [4, 3, 0])], n: [0, 0, 1] }], mode: 'one', d1: 2, op: 'new' }]);
  clean(st);
  assert.equal(kinds(0).e, 'surface');
  const p = props(0, 'e');
  near(p.area, 14, 1e-9); assert.equal(p.volume, 0); assert.ok(p.surface);
  valid(0, 'e');
  const st2 = await run([{ ...sheet, mode: 'symmetric', d1: 2 }]);
  clean(st2);
  near(props(0, 'sh').bbox.min[2], -1, 1e-6, 'symmetric: half each way ');
  const st3 = await run([{ ...sheet, mode: 'two', d1: 2, d2: 1 }]);
  clean(st3);
  near(props(0, 'sh').area, 12, 1e-9);
});

test('Revolve, Sweep and Loft surfaces: areas against the cone and cylinder formulas', async () => {
  let st = await run([{ id: 'r', type: 'surfRevolve', chains: [{ segs: [L([1, 0, 0], [2, 0, 3])], n: [0, -1, 0] }], axis: { kind: 'origin', name: 'Z' }, mode: 'full', op: 'new' }]);
  clean(st);
  near(props(0, 'r').area, Math.PI * 3 * Math.hypot(1, 3), 1e-6, 'cone frustum ');
  st = await run([{ id: 'r', type: 'surfRevolve', chains: [{ segs: [L([1, 0, 0], [1, 0, 2])], n: [0, -1, 0] }], axis: { kind: 'origin', name: 'Z' }, mode: 'angle', angle1: 90, op: 'new' }]);
  clean(st);
  near(props(0, 'r').area, (Math.PI / 2) * 2, 1e-6, 'a quarter cylinder ');
  st = await run([{ id: 's', type: 'surfSweep', chains: [{ segs: [{ type: 'circle', c: [0, 0, 0], r: 0.5, n: [0, 0, 1] }] }], path: { chains: [{ segs: [L([0, 0, 0], [0, 0, 5])] }] }, orientation: 'perpendicular', op: 'new' }]);
  clean(st);
  near(props(0, 's').area, Math.PI * 5, 1e-6);
  st = await run([{ id: 'l', type: 'surfLoft', sections: [{ chains: [{ segs: [{ type: 'circle', c: [0, 0, 0], r: 1, n: [0, 0, 1] }] }] }, { chains: [{ segs: [{ type: 'circle', c: [0, 0, 3], r: 2, n: [0, 0, 1] }] }] }], op: 'new' }]);
  clean(st);
  near(props(0, 'l').area, Math.PI * 3 * Math.hypot(1, 3), 1e-6, 'loft of two circles = the frustum ');
  // a rail: the sections run along a curved rail
  st = await run([{ id: 'l', type: 'surfLoft', sections: [{ chains: [{ segs: [{ type: 'circle', c: [0, 0, 0], r: 0.5, n: [0, 0, 1] }] }] }, { chains: [{ segs: [{ type: 'circle', c: [0, 0, 4], r: 0.5, n: [0, 0, 1] }] }] }], rails: [{ chains: [{ segs: [L([0, 0, 0], [0, 0, 4])] }] }], op: 'new' }]);
  clean(st);
  near(props(0, 'l').area, Math.PI * 4, 1e-4, 'loft along a rail ');
  for (const id of ['l']) valid(0, id);
});

test('Patch: a flat loop of sketch lines, and the open top of a tube filled tangent then stitched shut into a solid', async () => {
  let st = await run([{ id: 'p', type: 'patch', chains: [{ segs: square(0, 2) }], continuity: 'connected', op: 'new' }]);
  clean(st);
  near(props(0, 'p').area, 4, 1e-6);
  st = await run([tube]);
  const top = edgeRefs(0, 'sq', (e) => Math.abs(e.m?.[2] - 2) < 1e-6);
  const bot = edgeRefs(0, 'sq', (e) => Math.abs(e.m?.[2]) < 1e-6);
  assert.equal(top.length, 4);
  st = await run([tube, { id: 'pt', type: 'patch', edges: top, continuity: 'tangent', op: 'new' }]);
  ok(st);
  st = await run([tube, { id: 'pt', type: 'patch', edges: top, continuity: 'connected', op: 'new' }, { id: 'pb', type: 'patch', edges: bot, continuity: 'connected', op: 'new' },
    { id: 'st', type: 'stitch', bodies: ['sq', 'pt', 'pb'], tol: 0.001, solid: true }]);
  clean(st);
  assert.deepEqual(kinds(3), { sq: 'solid' });
  near(props(3, 'sq').volume, 8, 1e-9, 'a 2 in cube ');
  valid(3, 'sq');
  // an open loop is refused in words
  st = await run([{ id: 'p', type: 'patch', chains: [{ segs: square(0, 2).slice(0, 3) }], continuity: 'connected', op: 'new' }]);
  assert.equal(st[0].status, 'error');
  assert.match(st[0].message, /does not close/);
});

test('Ruled strips off a tube\'s top edges (Tangent goes up, Normal goes across), and Offset of its faces', async () => {
  await run([tube]);
  const top = edgeRefs(0, 'sq', (e) => Math.abs(e.m?.[2] - 2) < 1e-6);
  let st = await run([tube, { id: 'ru', type: 'ruled', edges: top, type2: 'tangent', d: 1, angle: 0, op: 'new' }]);
  clean(st);
  near(props(1, 'ru').area, 8, 1e-6);
  near(props(1, 'ru').bbox.max[2], 3, 1e-6, 'tangent: carried on up ');
  st = await run([tube, { id: 'ru', type: 'ruled', edges: top, type2: 'normal', d: 0.5, angle: 0, op: 'new' }]);
  clean(st);
  near(props(1, 'ru').bbox.max[2] - props(1, 'ru').bbox.min[2], 0, 1e-6, 'normal: flat, square to the walls ');
  st = await run([tube, { id: 'ru', type: 'ruled', edges: top, type2: 'direction', dirRef: { kind: 'origin', name: 'Z' }, d: 1, op: 'new' }]);
  clean(st);
  near(props(1, 'ru').bbox.max[2], 3, 1e-6);
  // the tube's walls face in (their front is inside): +1/2 in makes a 1 in square tube, -1/2 a 3 in one; the corners meet
  st = await run([tube, { id: 'of', type: 'offsetSurf', faces: faceRefs(0, 'sq'), d: 0.5, op: 'new' }]);
  clean(st);
  near(props(1, 'of').area, 4 * 1 * 2, 1e-6, 'in 1/2 in: ');
  st = await run([tube, { id: 'of', type: 'offsetSurf', faces: faceRefs(0, 'sq'), d: 0.5, flip: true, op: 'new' }]);
  clean(st);
  near(props(1, 'of').area, 4 * 3 * 2, 1e-6, 'flipped, out 1/2 in: ');
});

test('Boundary Fill: the cell a cylinder surface and two planes close off, as a solid (and Remove Tools)', async () => {
  await run([cyl]);
  const pl = (z) => ({ kind: 'plane', plane: { kind: 'frame', frame: { ...XY, o: [0, 0, z] } } });
  const tools = [{ kind: 'body', body: 'cy' }, pl(1), pl(3)];
  const cells = handlers.surfaceAnalysis({ index: 0, what: 'cells', tools }).cells;
  assert.equal(cells.length, 1);
  near(cells[0].v, Math.PI * 2, 1e-6);
  let st = await run([cyl, { id: 'bf', type: 'boundaryFill', tools, cells: [cells[0].inside], op: 'new' }]);
  clean(st);
  assert.equal(kinds(1).bf, 'solid');
  near(props(1, 'bf').volume, Math.PI * 2, 1e-6);
  st = await run([cyl, { id: 'bf', type: 'boundaryFill', tools, all: true, removeTools: true, op: 'new' }]);
  clean(st);
  assert.deepEqual(Object.keys(kinds(1)), ['bf']);
  st = await run([cyl, { id: 'bf', type: 'boundaryFill', tools: [pl(1)], all: true, op: 'new' }]);
  assert.equal(st[1].status, 'error');
  assert.match(st[1].message, /close off no space|meet all round/);
});

test('Trim with a plane (the clicked side goes; no pick: the pieces shown), Untrim back, Extend three ways', async () => {
  const trim = (remove) => ({ id: 'tr', type: 'trim', bodies: remove.length ? ['sh'] : [], tool: { kind: 'plane', plane: xPlane(1) }, remove });
  let st = await run([sheet, trim([[0.5, 0, 1]])]);
  clean(st);
  near(props(1, 'sh').area, 6, 1e-6);
  near(props(1, 'sh').bbox.min[0], 1, 1e-6, 'the left piece went ');
  st = await run([sheet, trim([])]);
  assert.equal(st[1].status, 'warn');
  near(props(1, 'sh').area, 8, 1e-6, 'preview: still all there, in pieces ');
  await run([sheet, trim([[0.5, 0, 1]])]);
  const f = faceRefs(1, 'sh');
  st = await run([sheet, trim([[0.5, 0, 1]]), { id: 'ut', type: 'untrim', faces: f, loop: 'all', extend: 1 }]);
  clean(st);
  near(props(2, 'sh').bbox.min[0], 0, 1e-6, 'untrim: the plane carried 1 in past the face ');
  const right = edgeRefs(0, 'sh', (e) => Math.abs(e.m[0] - 4) < 1e-6);
  for (const [t, box] of [['natural', [5, 0, 2]], ['tangent', [5, 0, 2]], ['perpendicular', [4, 1, 2]]]) {
    st = await run([sheet, { id: 'ex', type: 'extend', edges: right, d: 1, extType: t }]);
    clean(st);
    near(props(1, 'sh').area, 10, 1e-6, `${t}: `);
    const b = props(1, 'sh').bbox.max;
    box.forEach((v, k) => near(Math.abs(b[k]), v, 1e-5, `${t} box ${k}: `));
    valid(1, 'sh');
  }
});

test('Unstitch a box into six surfaces, Reverse Normal, Delete Face open and healed, solid steps leave surfaces alone', async () => {
  const box = { id: 'b', type: 'primitive', shape: 'box', plane: { kind: 'origin', name: 'XY' }, w: 1, l: 1, h: 1, p0: [0, 0], op: 'new' };
  let st = await run([box, { id: 'us', type: 'unstitch', bodies: ['b'], each: true }]);
  clean(st);
  assert.equal(Object.values(kinds(1)).filter((k) => k === 'surface').length, 6);
  st = await run([box, { id: 'us', type: 'unstitch', bodies: ['b'], each: false }, { id: 'rv', type: 'reverseNormal', bodies: ['b'] }]);
  clean(st);
  assert.deepEqual(kinds(2), { b: 'surface' });
  near(props(2, 'b').area, 6, 1e-9);
  const top = faceRefs(0, 'b', (s) => s.n && s.n[2] > 0.9);
  st = await run([box, { id: 'df', type: 'deleteFace', faces: top, heal: false }]);
  clean(st);
  assert.equal(kinds(1).b, 'surface');
  near(props(1, 'b').area, 5, 1e-9);
  st = await run([box, { id: 'df', type: 'deleteFace', faces: top, heal: true }]);
  clean(st);
  assert.equal(kinds(1).b, 'solid');
  near(props(1, 'b').volume, 1, 1e-9, 'a flat opening closed flat: the cube again ');
  // a cut through a surface takes nothing off it (solid steps leave surfaces alone)
  st = await run([sheet, { id: 'c', type: 'primitive', shape: 'box', plane: { kind: 'origin', name: 'XY' }, w: 1, l: 1, h: 4, p0: [1.5, -0.5], op: 'cut' }]);
  near(props(1, 'sh').area, 8, 1e-9);
});

test('Thicken a surface into a solid; Split Body with a surface; Replace Face to a surface', async () => {
  await run([cyl]);
  let st = await run([cyl, { id: 'th', type: 'thicken', faces: faceRefs(0, 'cy'), t: 0.1, dir: 'one', op: 'new' }]);
  clean(st);
  assert.equal(kinds(1).th, 'solid');
  const v = props(1, 'th').volume;
  assert.ok(Math.abs(v - Math.PI * (1.21 - 1) * 4) < 1e-6 || Math.abs(v - Math.PI * (1 - 0.81) * 4) < 1e-6, `a tube 0.1 thick (${v})`);
  // a box split by a bent surface (two faces, a roof): three pieces, the volume kept
  const bent = { id: 'bs', type: 'surfExtrude', chains: [{ segs: [L([-1, -1, 0.5], [1.5, 1.5, 0.5]), L([1.5, 1.5, 0.5], [4, -1, 0.5])], n: [0, 0, 1] }], mode: 'symmetric', d1: 6, dirRef: { kind: 'origin', name: 'XZ' }, op: 'new' };
  const box = { id: 'b', type: 'primitive', shape: 'box', plane: { kind: 'origin', name: 'XY' }, w: 3, l: 1, h: 1, p0: [0, -0.5], op: 'new' };
  st = await run([box, { ...bent, chains: [{ segs: [L([-1, 0, -1], [1.5, 0, 2]), L([1.5, 0, 2], [4, 0, -1])], n: [0, -1, 0] }], dirRef: null }]);
  clean(st);
  const f0 = faceRefs(1, 'bs')[0];
  st = await run([box, { ...bent, chains: [{ segs: [L([-1, 0, -1], [1.5, 0, 2]), L([1.5, 0, 2], [4, 0, -1])], n: [0, -1, 0] }], dirRef: null }, { id: 'sp', type: 'splitbody', bodies: ['b'], tool: { kind: 'face', ref: f0 }, extend: true }]);
  clean(st);
  const ids = Object.entries(kinds(2)).filter(([, k]) => k === 'solid').map(([id]) => id);
  assert.equal(ids.length, 3, 'the roof crosses the box top twice: the part under it and the two corners above');
  near(ids.reduce((a, id) => a + props(2, id).volume, 0), 3, 1e-6);
  // Replace Face: the top of a 1 in block carried up to a flat sheet surface at 2 in
  const blk = { id: 'k', type: 'primitive', shape: 'box', plane: { kind: 'origin', name: 'XY' }, w: 1, l: 1, h: 1, p0: [0, 0], op: 'new' };
  const lid = { id: 'lid', type: 'patch', chains: [{ segs: square(2, 3).map((s) => ({ ...s, a: s.a.map((x, k) => (k < 2 ? x - 1 : x)), b: s.b.map((x, k) => (k < 2 ? x - 1 : x)) })) }], continuity: 'connected', op: 'new' };
  await run([blk, lid]);
  const top = faceRefs(1, 'k', (s) => s.n && s.n[2] > 0.9);
  const lidFace = faceRefs(1, 'lid')[0];
  st = await run([blk, lid, { id: 'rf', type: 'replaceface', faces: top, target: { kind: 'face', ref: lidFace }, tangentChain: false }]);
  clean(st);
  near(props(2, 'k').volume, 2, 1e-6, 'grown up to the surface ');
  // a surface through the block: cut back to it
  const low = { ...lid, chains: [{ segs: lid.chains[0].segs.map((g) => ({ ...g, a: [g.a[0], g.a[1], 0.5], b: [g.b[0], g.b[1], 0.5] })) }] };
  await run([blk, low]);
  st = await run([blk, low, { id: 'rf', type: 'replaceface', faces: top, target: { kind: 'face', ref: faceRefs(1, 'lid')[0] }, tangentChain: false }]);
  clean(st);
  near(props(2, 'k').volume, 0.5, 1e-6, 'cut back to the surface ');
  valid(2, 'k');
});

test('Convert to Sheet Metal on a thickened surface (an L with a 1/2 in bend): one bend, the flat length by the K factor', async () => {
  const T = 0.0598, K = 0.44, r = 0.5, s2 = Math.SQRT1_2;
  const RULE = { name: '14 ga', T, K, R: T, reliefShape: 'round', reliefW: T, reliefD: T * 0.5, cornerShape: 'none', cornerSize: 0.25, miterGap: T, hemGap: 0.01 };
  const prof = [L([0, 0, 4], [0, 0, r]), { type: 'arc', s: [0, 0, r], m: [r - r * s2, 0, r - r * s2], e: [r, 0, 0] }, L([r, 0, 0], [4, 0, 0])];
  const surf = { id: 'L', type: 'surfExtrude', chains: [{ segs: prof, n: [0, -1, 0] }], mode: 'one', d1: 6, op: 'new' };
  await run([surf]);
  const th = { id: 'th', type: 'thicken', faces: faceRefs(0, 'L'), t: T, dir: 'one', op: 'new' };
  let st = await run([surf, th]);
  clean(st);
  valid(1, 'th');
  const types = handlers.topoSigs({ index: 1, bodyId: 'th' }).faces.map((f) => f.t);
  assert.equal(types.filter((t) => t === 'CYLINDRE').length, 2, 'the bend stays two round faces');
  const broad = faceRefs(1, 'th', (f) => f.t === 'PLANE' && f.n && Math.abs(f.n[2]) > 0.99 && f.a > 5);
  st = await run([surf, th, { id: 'cv', type: 'smConvert', face: broad[0], rule: RULE }]);
  clean(st);
  assert.equal(kinds(2).th, 'sheet');
  const fp = handlers.flatPattern({ index: 2, bodyId: 'th', mesh: false });
  const d = fp.result || fp;
  assert.equal(d.bends.length, 1);
  assert.deepEqual(d.warnings, []);
  const rIn = r - T;
  near(Math.max(d.size.w, d.size.h), 2 * (4 - r) + (Math.PI / 2) * (rIn + K * T), 1e-6, 'flat length: two legs and the bend allowance ');
});

test('Flat Development: a cylinder, a half cone and a rectangular duct laid out flat exactly; refused for a sphere', async () => {
  let st = await run([cyl, { id: 'fd', type: 'developSurface', body: 'cy' }]);
  clean(st);
  near(props(1, 'fd').area, 2 * Math.PI * 4, 1e-6, 'cylinder: circumference x height ');
  const b = props(1, 'fd').bbox;
  near(b.max[0] - b.min[0], 2 * Math.PI, 1e-6);
  near(b.max[2] - b.min[2], 0, 1e-9, 'flat on XY ');
  const cone = { id: 'co', type: 'surfRevolve', chains: [{ segs: [L([1, 0, 0], [2, 0, 3])], n: [0, -1, 0] }], axis: { kind: 'origin', name: 'Z' }, mode: 'angle', angle1: 180, op: 'new' };
  st = await run([cone, { id: 'fd', type: 'developSurface', body: 'co' }]);
  clean(st);
  near(props(1, 'fd').area, props(0, 'co').area, 1e-6, 'the cone keeps its area flat ');
  const duct = { id: 'du', type: 'surfExtrude', chains: [{ segs: [L([0, 0, 0], [2, 0, 0]), L([2, 0, 0], [2, 1, 0]), L([2, 1, 0], [0, 1, 0]), L([0, 1, 0], [0, 0, 0])], n: [0, 0, 1] }], mode: 'one', d1: 3, op: 'new' };
  st = await run([duct, { id: 'fd', type: 'developSurface', body: 'du' }]);
  clean(st);
  const db = props(1, 'fd').bbox;
  near(db.max[0] - db.min[0], 6, 1e-6, 'the stretchout: 2 + 1 + 2 + 1 ');
  near(db.max[1] - db.min[1], 3, 1e-6);
  const fo = handlers.surfaceAnalysis({ index: 1, what: 'flat', bodyId: 'fd' });
  assert.equal(fo.bends.length, 3, 'three corner lines');
  assert.equal(fo.outline.length, 10);
  st = await run([{ id: 'sp', type: 'surfRevolve', chains: [{ segs: [{ type: 'arc', s: [0, 0, -1], m: [1, 0, 0], e: [0, 0, 1] }], n: [0, -1, 0] }], axis: { kind: 'origin', name: 'Z' }, mode: 'full', op: 'new' }, { id: 'fd', type: 'developSurface', body: 'sp' }]);
  assert.equal(st[1].status, 'error');
  assert.match(st[1].message, /spherical/);
});

test('analyses: curvature of a cylinder (1 / r on its side), its isocurves, the comb of its circle, the tightest radius', async () => {
  await run([cyl]);
  const c = handlers.surfaceAnalysis({ index: 0, what: 'curvature', bodyId: 'cy', quality: 0.5 }).result;
  assert.equal(c.k1.length, c.mesh.positions.length / 3);
  near(Math.max(...[...c.k1].map(Math.abs)), 1, 1e-6);
  near(c.minRadius.r, 1, 1e-6);
  const iso = handlers.surfaceAnalysis({ index: 0, what: 'iso', bodyId: 'cy', nu: 4, nv: 3 }).lines;
  assert.ok(iso.length >= 7, `${iso.length} isocurves`);
  const circles = edgeRefs(0, 'cy', (e) => e.t === 'CIRCLE');
  const comb = handlers.surfaceAnalysis({ index: 0, what: 'comb', edges: circles, n: 10 }).combs;
  assert.equal(comb.length, 2);
  for (const q of comb[0]) { near(q.k, 1, 1e-9); near(Math.hypot(...q.p.map((x, k) => x + q.n[k])) - Math.hypot(...q.p), -1, 1e-6, 'toward the center '); }
  await run([sheet]);
  assert.equal(handlers.surfaceAnalysis({ index: 0, what: 'minRadius', bodyId: 'sh' }).minRadius, null, 'a flat sheet bends nowhere');
});

test('surfaces export to STEP as shells (open shell entities), with solids beside them', async () => {
  await run([sheet]);
  const { text } = await handlers.exportSTEP({ index: 0, ids: null });
  assert.match(text, /OPEN_SHELL|SHELL_BASED_SURFACE_MODEL/);
});

// 0.116.0 m116: Flat Development as the shop cuts it: an open tray lays out as a cross (its sides off its bottom, the
// corners cut) or, asked, a strip; a cone's arcs and circles come out as true arcs (the flat piece's edges and the DXF)
test('Flat Development of an open tray: Cross (8 x 7, corners cut) by default, Strip (14 x 5) when asked; a step from before keeps its layout', async () => {
  const tray = { id: 't', type: 'primitive', shape: 'box', plane: { kind: 'origin', name: 'XY' }, w: 4, l: 3, h: 2, p0: [0, 0], op: 'new' };
  await run([tray]);
  const top = faceRefs(0, 't', (s) => s.n && s.n[2] > 0.9);
  const size = (i) => { const b = props(i, 'fd').bbox; return [b.max[0] - b.min[0], b.max[1] - b.min[1]].sort((a, c) => c - a); };
  let st = await run([tray, { id: 'df', type: 'deleteFace', faces: top, heal: false }, { id: 'fd', type: 'developSurface', body: 't', layout: 'cross' }]);
  clean(st);
  near(props(2, 'fd').area, 40, 1e-6, 'the tray keeps its area ');
  let s = size(2);
  near(s[0], 8, 1e-6, 'cross: 2 + 4 + 2 '); near(s[1], 7, 1e-6, 'cross: 2 + 3 + 2 ');
  let fo = handlers.surfaceAnalysis({ index: 2, what: 'flat', bodyId: 'fd' });
  const len = (e) => Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]);
  const bend = fo.entities.filter((e) => e.layer === 'BEND'), cut = fo.entities.filter((e) => e.layer === 'CUT');
  assert.ok(fo.entities.every((e) => e.type === 'LINE'), 'all straight: LINE entities');
  near(bend.reduce((a, e) => a + len(e), 0), 14, 1e-6, 'four bend lines round the bottom: 4 + 3 + 4 + 3 ');
  near(cut.reduce((a, e) => a + len(e), 0), 30, 1e-6, 'the cross\'s outline ');
  st = await run([tray, { id: 'df', type: 'deleteFace', faces: top, heal: false }, { id: 'fd', type: 'developSurface', body: 't', layout: 'strip' }]);
  clean(st);
  s = size(2);
  near(s[0], 14, 1e-6, 'strip: 4 + 3 + 4 + 3 '); near(s[1], 5, 1e-6, 'strip: 2 + 3 ');
  fo = handlers.surfaceAnalysis({ index: 2, what: 'flat', bodyId: 'fd' });
  assert.equal(fo.entities.filter((e) => e.layer === 'BEND').length, 4, 'three corners and the bottom\'s fold');
  // (0.118.1 B9) drawn the other way round (3 wide, 4 long): the bottom still hangs off a long side, 14 x 5 (it came out
  // 14 x 6, off a short side, as the faces' order fell)
  const tray2 = { ...tray, w: 3, l: 4 };
  await run([tray2]);
  const top2 = faceRefs(0, 't', (q) => q.n && q.n[2] > 0.9);
  st = await run([tray2, { id: 'df', type: 'deleteFace', faces: top2, heal: false }, { id: 'fd', type: 'developSurface', body: 't', layout: 'strip' }]);
  clean(st);
  s = size(2);
  near(s[0], 14, 1e-6, 'strip of the 3 x 4 tray: 3 + 4 + 3 + 4 '); near(s[1], 5, 1e-6, 'strip of the 3 x 4 tray: 2 + 3 ');
});

test('Flat Development of a frustum: the outline\'s arcs are ARC entities (true arcs on the flat piece), its length exact', async () => {
  const fr = { id: 'f', type: 'surfRevolve', chains: [{ segs: [L([2, 0, 0], [3, 0, 3])], n: [0, -1, 0] }], axis: { kind: 'origin', name: 'Z' }, mode: 'full', op: 'new' };
  const st = await run([fr, { id: 'fd', type: 'developSurface', body: 'f', layout: 'cross' }]);
  clean(st);
  const s = Math.hypot(1, 3);
  near(props(1, 'fd').area, Math.PI * 5 * s, 1e-6, 'developable: the area kept ');
  const fo = handlers.surfaceAnalysis({ index: 1, what: 'flat', bodyId: 'fd' });
  const cut = fo.entities.filter((e) => e.layer === 'CUT');
  const arcs = cut.filter((e) => e.type === 'ARC');
  assert.equal(arcs.length, 2, `two arcs (${cut.map((e) => e.type).join(', ')})`);
  assert.ok(!cut.some((e) => e.type === 'POLYLINE'), 'no point chains');
  const radii = arcs.map((e) => e.r).sort((a, b) => a - b);
  near(radii[0], 2 * s, 1e-6, 'inner radius: slant to the small end ');
  near(radii[1], 3 * s, 1e-6, 'outer radius ');
  const L2 = cut.reduce((a, e) => a + (e.type === 'ARC' ? (e.r * ((((e.end - e.start) % 360) + 360) % 360) * Math.PI) / 180 : Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1])), 0);
  near(L2, 2 * Math.PI * 3 + 2 * Math.PI * 2 + 2 * s, 1e-5, 'the cut length ');
  const types = handlers.topoSigs({ index: 1, bodyId: 'fd' }).edges.map((e) => e.t);
  assert.ok(types.filter((t) => t === 'CIRCLE').length >= 2, `the flat piece's own edges are circles (${types.join(', ')})`);
});

// 0.116.0 m116: Delete Face with Heal on a round between flat faces gives the sharp edge back (the flat faces carried
// on until they meet), not a bulging patch
test('Delete Face with Heal on a 1/2 in fillet of a 4 in cube: the 64 in3 cube with 6 faces; a concave round: the sharp inside corner', async () => {
  const cube = { id: 'b', type: 'primitive', shape: 'box', plane: { kind: 'origin', name: 'XY' }, w: 4, l: 4, h: 4, p0: [0, 0], op: 'new' };
  await run([cube]);
  const mid = (e) => [0, 1, 2].map((k) => (e.s[k] + e.e[k]) / 2);
  const edge = handlers.topoSigs({ index: 0, bodyId: 'b' }).edges.find((e) => Math.abs(mid(e)[2] - 4) < 1e-6 && Math.abs(mid(e)[0] - 4) < 1e-6);
  assert.ok(edge, 'the top right edge');
  const fil = { id: 'f', type: 'fillet', edges: [{ kind: 'edge', body: 'b', sig: edge }], r: 0.5 };
  let st = await run([cube, fil]);
  clean(st);
  near(props(1, 'b').volume, 64 - 0.25 * (1 - Math.PI / 4) * 4, 1e-6, 'filleted ');
  const round = faceRefs(1, 'b', (f) => f.t === 'CYLINDRE');
  assert.equal(round.length, 1);
  st = await run([cube, fil, { id: 'df', type: 'deleteFace', faces: round, heal: true }]);
  clean(st);
  near(props(2, 'b').volume, 64, 1e-6, 'healed: the cube again ');
  assert.equal(handlers.topoSigs({ index: 2, bodyId: 'b' }).faces.length, 6, 'six faces');
  const bb = props(2, 'b').bbox;
  for (let k = 0; k < 3; k++) near(bb.max[k] - bb.min[k], 4, 1e-6, `size ${'xyz'[k]} `);
  valid(2, 'b');
  // an L of two blocks with a round in its inside corner: healed, the round's material goes and the corner is sharp
  const a1 = { id: 'l', type: 'primitive', shape: 'box', plane: { kind: 'origin', name: 'XY' }, w: 4, l: 2, h: 1, p0: [0, 0], op: 'new' };
  const a2 = { id: 'l2', type: 'primitive', shape: 'box', plane: { kind: 'origin', name: 'XY' }, w: 1, l: 2, h: 4, p0: [0, 0], op: 'join' };
  await run([a1, a2]);
  const v0 = props(1, 'l').volume;
  const inner = handlers.topoSigs({ index: 1, bodyId: 'l' }).edges.find((e) => Math.abs(mid(e)[0] - 1) < 1e-6 && Math.abs(mid(e)[2] - 1) < 1e-6);
  assert.ok(inner, 'the inside corner edge');
  const fil2 = { id: 'f2', type: 'fillet', edges: [{ kind: 'edge', body: 'l', sig: inner }], r: 0.5 };
  st = await run([a1, a2, fil2]);
  clean(st);
  assert.ok(props(2, 'l').volume > v0 + 1e-3, 'the inside round adds material');
  const round2 = faceRefs(2, 'l', (f) => f.t === 'CYLINDRE');
  st = await run([a1, a2, fil2, { id: 'df', type: 'deleteFace', faces: round2, heal: true }]);
  clean(st);
  near(props(3, 'l').volume, v0, 1e-6, 'healed: the L again ');
  valid(3, 'l');
});

// 0.116.0 m116: an open edge of a curved surface (a tube's rim) is an edge to pick; only a seam (the face's own join) is not
import { isSeam as isSeam116 } from '../src/automation/refs.js';
test('edge signatures tell a seam (the closing line of a round face) from an open rim; the AI picks the rims', async () => {
  await run([cyl]);
  const edges = handlers.topoSigs({ index: 0, bodyId: 'cy' }).edges;
  const rims = edges.filter((e) => e.t === 'CIRCLE'), seams = edges.filter((e) => e.t === 'LINE');
  assert.equal(rims.length, 2);
  assert.ok(rims.every((e) => e.open && !e.seam && !isSeam116(e)), 'the two rims are open edges, pickable');
  assert.ok(seams.length === 1 && seams[0].seam && isSeam116(seams[0]), 'the line down the tube is its seam');
  // a solid cylinder's seam is still a seam; its rims join two faces
  const solid = { id: 'c2', type: 'primitive', shape: 'cylinder', plane: { kind: 'origin', name: 'XY' }, r: 1, d: 2, h: 3, p0: [5, 0], op: 'new' };
  await run([solid]);
  const e2 = handlers.topoSigs({ index: 0, bodyId: 'c2' }).edges;
  assert.ok(e2.filter((e) => e.t === 'LINE').every((e) => isSeam116(e)) && e2.filter((e) => e.t === 'CIRCLE').every((e) => !isSeam116(e)));
  // a signature saved before the mark keeps the old rule
  assert.equal(isSeam116({ t: 'LINE', f: [{ t: 'CYLINDRE' }] }), true);
});

// (0.118.0) a sketch profile's hole kept; two closed loops picked together refused (each filled as one odd face before)
test('0.118.0 Patch: a profile with a hole is filled with its hole; two closed loops at once are refused with the fix', async () => {
  const R = (w, h, x0 = 0, y0 = 0) => [L([x0, y0], [x0 + w, y0]), L([x0 + w, y0], [x0 + w, y0 + h]), L([x0 + w, y0 + h], [x0, y0 + h]), L([x0, y0 + h], [x0, y0])];
  let st = await run([{ id: 'p', type: 'patch', profiles: [{ frame: XY, region: { outer: R(4, 4), holes: [R(1, 1, 1.5, 1.5)] } }], continuity: 'connected', op: 'new' }]);
  clean(st);
  near(props(0, 'p').area, 15, 1e-6, 'a 4 x 4 less its 1 x 1 hole ');
  st = await run([{ id: 'p', type: 'patch', chains: [{ segs: square(0, 2) }, { segs: square(0, 1).map((s) => ({ ...s, a: s.a.map((x, k) => (k < 2 ? x + 5 : x)), b: s.b.map((x, k) => (k < 2 ? x + 5 : x)) })) }], continuity: 'connected', op: 'new' }]);
  assert.equal(st[0].status, 'error');
  assert.match(st[0].message, /The boundary is 2 closed loops: Patch fills one loop/);
});
