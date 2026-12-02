// Copy and Paste between designs (round 9, src/doc/clipboard.js): the steps that make what is picked, with what they
// use, pasted at the end of another design's timeline with new ids; what a pasted step also made goes again; parameters
// renamed into the design they land in; components, names, materials, appearances, files and rules go along.
// Made-up designs only; the kernel runs the steps for real.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { Doc, emptyDocData } from '../src/doc/document.js';
import { copyClip, pasteClip, extrasOf, idPattern } from '../src/doc/clipboard.js';

await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });

const XY = ORIGIN_FRAMES.XY;
const near = (a, b, tol = 1e-6, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}${a} != ${b}`);
const rectLoop = (w, h, x0 = 0, y0 = 0) => [
  { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
  { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] },
];
const plate = (id, w, h, t, { x0 = 0, y0 = 0, z0 = 0, comp, op = 'new', name } = {}) => ({
  id, type: 'extrude', name: name || 'Extrude1', ...(comp !== undefined ? { comp } : {}), op, profiles: [{ frame: { ...XY, o: [0, 0, z0] }, region: { outer: rectLoop(w, h, x0, y0), holes: [] } }],
  mode: 'one', ext1: 'distance', d1: t,
});
const newComp = (id, comps, parent = null) => ({ id, type: 'component', name: 'Component1', parent, comp: parent, comps });

/** Run a design's steps in the kernel: the regenerator's status map, the bodies and components there are after. */
async function run(features) {
  handlers.truncate({ from: 0 });
  const status = new Map();
  for (let i = 0; i < features.length; i++) {
    const r = await handlers.evalFeature({ index: i, feature: features[i] });
    status.set(features[i].id, r);
  }
  const d = handlers.display({ index: features.length - 1, quality: 0.5 }).result;
  const bad = [...status.values()].filter((s) => s.status === 'error');
  assert.equal(bad.length, 0, bad.map((s) => s.message).join('; '));
  return { status, bodies: d.all, comps: d.comps || [], n: features.length };
}
const volume = async (index, id) => (await handlers.massProps({ index, bodyId: id })).volume;
const bboxOf = async (index, id) => { const b = (await handlers.massProps({ index, bodyId: id })).bbox; return [...b.min, ...b.max]; };
const docOf = (features, extra = {}) => { const data = { ...emptyDocData('Src'), features, marker: features.length, ...extra }; return new Doc(data); };
const clipOf = (doc, r, pick, look = {}) => copyClip({ data: doc.data, assets: doc.assets, status: r.status, bodies: r.bodies, comps: r.comps, pick, look, name: doc.name });
let seq = 0;
const ids = () => (p) => `${p}_new${++seq}`;

test('idPattern: whole ids only (a body or component id carries its step id)', () => {
  const re = idPattern(['ab_1', 'ab_12']);
  assert.deepEqual('ab_1 ab_12 ab_1~2 m_9:ab_12 ab_1#0 xab_1 ab_123'.match(re), ['ab_1', 'ab_12', 'ab_1', 'ab_12', 'ab_1']);
});

test('a body made by a cut: its step, the tool body\'s step and the Combine come; the paste lands at the end of another design', async () => {
  const src = docOf([
    plate('a_1', 4, 2, 1, { name: 'Extrude1' }),
    plate('b_1', 6, 6, 1, { x0: 10, name: 'Extrude2' }),
    plate('t_1', 2, 2, 3, { x0: 12, y0: 2, z0: -1, name: 'Extrude3' }),
    { id: 'c_1', type: 'combine', name: 'Combine1', target: 'b_1', tools: ['t_1'], op: 'cut' },
  ]);
  const r = await run(src.features);
  const want = await volume(r.n - 1, 'b_1');
  near(want, 36 - 4, 1e-6, 'the cut plate ');
  const clip = clipOf(src, r, { bodies: ['b_1'], comps: [] });
  assert.equal(clip.error, undefined);
  assert.deepEqual(clip.steps.map((f) => f.id), ['b_1', 't_1', 'c_1'], 'its steps, in order; the other plate stays');
  // the design it goes into has steps of its own (and their names)
  const dst = docOf([plate('x_1', 1, 1, 1, { x0: -10, name: 'Extrude1' })], { counters: { Extrude: 1 } });
  const res = pasteClip(dst, clip, { uid: ids() });
  assert.equal(res.first, 1);
  assert.equal(dst.features.length, 4);
  assert.deepEqual(dst.features.slice(1).map((f) => f.name), ['Extrude2', 'Extrude3', 'Combine1'], 'named in this design\'s numbering');
  const nb = res.bodies[0];
  assert.ok(nb !== 'b_1' && nb.startsWith('b_new'), `a new id (${nb})`);
  const cut = dst.features.at(-1);
  assert.equal(cut.target, nb);
  assert.equal(cut.tools[0], res.fids.get('t_1'), 'the Combine uses the pasted tool');
  const r2 = await run(dst.features);
  near(await volume(r2.n - 1, nb), want, 1e-6, 'the pasted plate ');
  assert.deepEqual(extrasOf(res, r2.bodies, r2.comps), { bodies: [], comps: [] }, 'the tool was used up: nothing else came');
  assert.deepEqual(r2.bodies.map((b) => b.id).sort(), [nb, 'x_1'].sort());
});

test('a copy made by Move/Copy: its source comes too, and is taken away again after the paste', async () => {
  const src = docOf([
    plate('p_1', 3, 1, 0.5),
    { id: 'm_1', type: 'move', name: 'Move1', bodies: ['p_1'], copy: true, translate: [0, 5, 0] },
  ]);
  const r = await run(src.features);
  const copyId = r.bodies.find((b) => b.id !== 'p_1').id;
  const box = await bboxOf(r.n - 1, copyId);
  const clip = clipOf(src, r, { bodies: [copyId], comps: [] });
  assert.deepEqual(clip.steps.map((f) => f.id), ['p_1', 'm_1']);
  const dst = docOf([]);
  const res = pasteClip(dst, clip, { uid: ids() });
  const r2 = await run(dst.features);
  const extra = extrasOf(res, r2.bodies, r2.comps);
  assert.deepEqual(extra.bodies, [res.fids.get('p_1')], 'the plate it was copied from is not wanted');
  dst.addFeature({ id: 'rm_1', type: 'remove', name: 'Remove1', bodies: extra.bodies, comps: extra.comps });
  const r3 = await run(dst.features);
  assert.deepEqual(r3.bodies.map((b) => b.id), res.bodies);
  const b3 = await bboxOf(r3.n - 1, res.bodies[0]);
  box.forEach((v, k) => near(b3[k], v, 1e-6, `bbox[${k}] `));
});

test('a component: its bodies, the ones inside it, what rides on them; pasted in the active component', async () => {
  const src = docOf([
    plate('a_1', 4, 2, 1),
    plate('b_1', 1, 1, 1, { x0: 6 }),
    newComp('c_1', [{ name: 'Bracket', bodies: ['a_1'] }]),
    plate('d_1', 1, 1, 1, { x0: 10, comp: 'c_1#0' }),
    newComp('e_1', [{ name: 'Inner', bodies: [] }], 'c_1#0'),
    plate('f_1', 1, 1, 1, { x0: 14, comp: 'e_1#0' }),
    plate('g_1', 1, 1, 1, { x0: 20 }),
  ], { comps: { 'c_1#0': { name: 'Bracket', appearance: 'paint.red' } } });
  const r = await run(src.features);
  const clip = clipOf(src, r, { bodies: [], comps: ['c_1#0'] }, { record: (id) => (id === 'paint.red' ? { id, name: 'Red' } : null) });
  assert.deepEqual(clip.keepComps.sort(), ['c_1#0', 'e_1#0']);
  assert.deepEqual(clip.keepBodies.sort(), ['a_1', 'd_1', 'f_1']);
  assert.deepEqual(clip.steps.map((f) => f.id), ['a_1', 'c_1', 'd_1', 'e_1', 'f_1'], 'b and g are not part of it');
  assert.equal(clip.comps['c_1#0'].appearance, 'paint.red');
  assert.deepEqual(Object.keys(clip.appearances), ['paint.red']);
  // the design it lands in has a component active
  const dst = docOf([newComp('z_1', [{ name: 'Frame', bodies: [] }])]);
  const res = pasteClip(dst, clip, { activeComp: 'z_1#0', uid: ids() });
  const nc = res.fids.get('c_1') + '#0';
  assert.equal(dst.data.comps[nc].appearance, 'paint.red', 'the component keeps its look');
  assert.equal(dst.data.appearances['paint.red'].name, 'Red', 'and the design gets its copy of the appearance');
  const r2 = await run(dst.features);
  const comps = Object.fromEntries(r2.comps.map((c) => [c.id, c]));
  assert.equal(comps[nc].name, 'Bracket');
  assert.equal(comps[nc].parent, 'z_1#0', 'pasted into the active component');
  assert.equal(comps[res.fids.get('e_1') + '#0'].parent, nc, 'the one inside it stays inside it');
  const where = Object.fromEntries(r2.bodies.map((b) => [b.id, b.comp]));
  assert.equal(where[res.fids.get('a_1')], nc);
  assert.equal(where[res.fids.get('f_1')], res.fids.get('e_1') + '#0');
  assert.deepEqual(extrasOf(res, r2.bodies, r2.comps), { bodies: [], comps: [] });
});

test('a component made from several bodies: the bodies not copied come and go again; riders come along', async () => {
  const src = docOf([
    plate('a_1', 4, 2, 1),
    plate('b_1', 1, 1, 1, { x0: 6 }),
    plate('h_1', 0.5, 0.5, 0.5, { z0: 1 }),
    { id: 'an_1', type: 'anchor', name: 'Anchor1', parts: ['h_1'], to: 'a_1' },
    newComp('c_1', [{ name: 'A', bodies: ['a_1'] }, { name: 'B', bodies: ['b_1'] }]),
  ]);
  const r = await run(src.features);
  const clip = clipOf(src, r, { bodies: ['a_1'], comps: [] });
  assert.ok(clip.keepBodies.includes('h_1'), 'the body riding on it comes along');
  assert.ok(clip.steps.some((f) => f.id === 'b_1'), 'the component step needs the other body');
  const dst = docOf([]);
  const res = pasteClip(dst, clip, { uid: ids() });
  const r2 = await run(dst.features);
  const extra = extrasOf(res, r2.bodies, r2.comps);
  assert.deepEqual(extra.comps, [res.fids.get('c_1') + '#1'], 'component B is not wanted (its body goes with it)');
  assert.deepEqual(extra.bodies, [], '');
  dst.addFeature({ id: 'rm_2', type: 'remove', name: 'Remove1', bodies: extra.bodies, comps: extra.comps });
  const r3 = await run(dst.features);
  assert.deepEqual(r3.bodies.map((b) => b.id).sort(), [res.fids.get('a_1'), res.fids.get('h_1')].sort());
  assert.equal(r3.bodies.find((b) => b.id === res.fids.get('h_1')).anchor, res.fids.get('a_1'), 'it still rides on it');
});

test('parameters: model ones get new names, a user one of another value is renamed, of the same value shared', () => {
  const f1 = { id: 'e_1', type: 'extrude', name: 'Extrude1', distParam: 'd1', dims: { W: 'd2' } };
  const src = docOf([f1], {
    params: {
      d1: { expr: 'w * 2', kind: 'length', owner: 'e_1', user: false },
      d2: { expr: 'h + d1', kind: 'length', owner: 'e_1', user: false },
      w: { expr: '3 in', kind: 'length', owner: null, user: true },
      h: { expr: '1 in', kind: 'length', owner: null, user: true },
      unused: { expr: '9 in', kind: 'length', owner: null, user: true },
    },
    paramSeq: 2,
  });
  const status = new Map([['e_1', { status: 'ok', result: { created: ['e_1'], modified: [], removed: [] } }]]);
  const clip = copyClip({ data: src.data, assets: src.assets, status, bodies: [{ id: 'e_1' }], comps: [], pick: { bodies: ['e_1'] }, name: 'Src' });
  assert.deepEqual(Object.keys(clip.params).sort(), ['d1', 'd2', 'h', 'w'], 'only what the steps use');
  const dst = docOf([], {
    params: { d1: { expr: '5 in', kind: 'length', owner: 'zz', user: false }, w: { expr: '5 in', kind: 'length', owner: null, user: true }, h: { expr: '1 in', kind: 'length', owner: null, user: true } },
    paramSeq: 1,
  });
  pasteClip(dst, clip, { uid: ids() });
  const f = dst.features[0];
  assert.equal(f.distParam, 'd2');
  assert.equal(f.dims.W, 'd3');
  const P = dst.data.params;
  assert.equal(P.d1.expr, '5 in', 'this design\'s own d1 is left alone');
  assert.equal(P.d2.expr, 'w_2 * 2');
  assert.equal(P.d3.expr, 'h + d2', 'expressions follow the new names (no chain)');
  assert.equal(P.d2.owner, f.id);
  assert.equal(P.w_2.expr, '3 in');
  assert.equal(P.w.expr, '5 in');
  assert.equal(Object.keys(P).filter((k) => k.startsWith('h')).length, 1, 'h is the same here: shared');
  near(dst.paramValue('d3'), 1 + 6, 1e-9, 'd3 = h + d2 ');
});

test('what a body is called and how it looks, its file and its sheet metal rule come along', () => {
  const src = docOf([
    { id: 'i_1', type: 'import', name: 'Import1', asset: 'k1', units: 'file' },
    { id: 'f_1', type: 'flange', name: 'Flange1', base: { body: 'i_1' } },
  ], {
    bodies: { i_1: { name: 'Bracket', visible: true, faceAppearances: [{ ref: { kind: 'face', body: 'i_1', sig: 's' }, appearance: 'paint.blue' }] }, other: { name: 'Body7', autoName: 'Body7', visible: true } },
    sheetRules: [{ id: 'rule_a', name: '18 ga' }, { id: 'rule_b', name: '16 ga' }],
    activeSheetRule: 'rule_a',
  });
  src.assets.set('k1', 'ISO-10303-21;...');
  const status = new Map([['i_1', { result: { created: ['i_1'], modified: [], removed: [] } }], ['f_1', { result: { created: [], modified: ['i_1'], removed: [] } }]]);
  const look = { appearance: () => ({ id: 'paint.green', source: 'top', at: null }), material: () => 'steel.galv', record: (id) => ({ id }) };
  const clip = copyClip({ data: src.data, assets: src.assets, status, bodies: [{ id: 'i_1' }], comps: [], pick: { bodies: ['i_1'] }, look, sheet: { types: new Set(['flange']), activeRule: 'rule_a' }, name: 'Src' });
  assert.equal(clip.steps[1].rule, 'rule_a', 'the rule it was made with');
  assert.deepEqual(clip.rules.map((r) => r.id), ['rule_a']);
  assert.deepEqual(Object.keys(clip.assets), ['k1']);
  assert.equal(clip.bodies.i_1.appearance, 'paint.green', 'the look it took from the design is set on it');
  assert.equal(clip.bodies.i_1.material, 'steel.galv');
  const dst = docOf([]);
  const res = pasteClip(dst, clip, { uid: ids() });
  const nb = res.bodies[0];
  assert.equal(dst.data.bodies[nb].name, 'Bracket');
  assert.equal(dst.data.bodies[nb].faceAppearances[0].ref.body, nb, 'face looks follow the new id');
  assert.equal(dst.asset('k1'), 'ISO-10303-21;...');
  assert.equal(dst.data.sheetRules[0].id, 'rule_a');
  assert.equal(dst.features[1].base.body, nb);
  assert.ok(dst.data.appearances['paint.blue'] && dst.data.appearances['paint.green']);
});

test('a component with a change made on its linked copy (#88): that step is left out and said (it was made where the copy stood)', async () => {
  const src = docOf([
    plate('a_1', 4, 2, 1, { name: 'Extrude1' }),
    newComp('c_1', [{ name: 'Bracket', bodies: ['a_1'] }]),
    { id: 'l_1', type: 'link', name: 'Bracket:2', of: 'c_1#0', n: 2, parent: null, comp: null },
    { id: 'm_1', type: 'move', name: 'Move1', bodies: [], comps: ['l_1#0'], copy: false, translate: [10, 0, 0] },
    // a hole cut through the copy (where it stands): the bracket gets it
    { ...plate('h_1', 1, 1, 2, { x0: 11.5, y0: 0.5, z0: -0.5, op: 'cut', name: 'Extrude2' }) },
  ]);
  const r = await run(src.features);
  assert.deepEqual(r.status.get('h_1').result.through, ['l_1#0'], 'the cut changed the bracket through its copy');
  near(await volume(r.n - 1, 'a_1'), 7, 1e-6, 'the bracket has the hole ');
  const clip = clipOf(src, r, { bodies: [], comps: ['c_1#0'] });
  assert.equal(clip.error, undefined);
  assert.deepEqual(clip.steps.map((f) => f.id), ['a_1', 'c_1'], 'the steps that made it here; not the copy, not the cut made on it');
  assert.deepEqual(clip.viaCopies, ['h_1'], 'the cut made on the copy, said');
});

test('a hole that cut what it reached, pasted beside its plate: it cuts only the pasted plate, never a bolt standing in a hole (0.118.0 B8x)', async () => {
  // a 4 x 2 x 1/2 plate, two 11/16 holes through it, a 5/8 "bolt" standing in each (made after the holes), and a
  // second plate the holes also went through
  const holes = { id: 'h_1', type: 'hole', name: 'Hole1', dia: 0.6875, through: true, points: [{ p: [1, 1, 0], d: [0, 0, 1], key: 'a' }, { p: [3, 1, 0], d: [0, 0, 1], key: 'b' }] };
  const bolt = (id, x) => ({ id, type: 'primitive', name: 'Cylinder1', shape: 'cylinder', r: 0.3125, h: 2, center: [x, 1], frame: { ...XY, o: [0, 0, -0.75] }, op: 'new' });
  const src = docOf([
    plate('a_1', 4, 2, 0.5, { name: 'Extrude1' }),
    plate('u_1', 4, 2, 0.25, { z0: 0.5, name: 'Extrude2' }),
    holes,
    bolt('b_1', 1), bolt('b_2', 3),
  ]);
  const r = await run(src.features);
  assert.deepEqual([...r.status.get('h_1').result.modified].sort(), ['a_1', 'u_1'], 'the holes went through both plates');
  const boltV = await volume(r.n - 1, 'b_1');
  const clip = clipOf(src, r, { bodies: ['a_1'], comps: [] });
  assert.deepEqual(clip.steps.map((f) => f.id), ['a_1', 'u_1', 'h_1'], 'the other plate the holes reached comes too');
  assert.deepEqual([...clip.steps.at(-1).targets].sort(), ['a_1', 'u_1'], 'the copied hole is pinned to what it cut');
  assert.equal(src.features[2].targets, undefined, 'the design\'s own hole is left as it was');
  // pasted into the same design, at the end of its timeline: where the bolts stand now
  const res = pasteClip(src, clip, { uid: ids() });
  const pasted = src.features.at(-1);
  assert.deepEqual([...pasted.targets].sort(), [res.fids.get('a_1'), res.fids.get('u_1')].sort(), 'pinned to the pasted plates');
  const r2 = await run(src.features);
  assert.equal(r2.status.get(pasted.id).result.modified.length, 2, 'it cut the two pasted plates');
  assert.equal(r2.bodies.filter((b) => /^b_[12]/.test(b.id)).length, 2, 'each bolt is still one body');
  near(await volume(r2.n - 1, 'b_1'), boltV, 1e-9, 'bolt 1 is whole ');
  near(await volume(r2.n - 1, 'b_2'), boltV, 1e-9, 'bolt 2 is whole ');
  near(await volume(r2.n - 1, res.bodies[0]), await volume(r2.n - 1, 'a_1'), 1e-9, 'the pasted plate has its holes ');
  assert.deepEqual(extrasOf(res, r2.bodies, r2.comps).bodies, [res.fids.get('u_1')], 'the other plate goes again after the paste');
});

test('nothing to copy', () => {
  const src = docOf([plate('a_1', 1, 1, 1)]);
  const r = copyClip({ data: src.data, status: new Map(), bodies: [], comps: [], pick: { bodies: [] } });
  assert.match(r.error, /Pick bodies or components/);
  assert.throws(() => pasteClip(docOf([]), null), /Nothing to paste/);
});
