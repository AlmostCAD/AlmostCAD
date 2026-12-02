// (0.117.0 m117) Undo and redo rebuild only from the first step that differs (src/doc/modelChange.js, App.afterHistory,
// c120m's fix round). This checks that it never leaves a design other than a full rebuild would: random sequences of
// add / edit / suppress / delete / roll back / study edits / undo / redo over a design of sketches and solids, sheet
// metal, a FORM, a surface, mesh steps (an inserted mesh and a generative outcome as a mesh body, each with MESH tools
// on it) and a simulation study, rebuilt the way the app does (the real Regenerator, the engine's handlers), end with
// the same model - every step's status, every body's volume / area / box / face and edge counts, every mesh body's
// numbers - as the same design opened and rebuilt from nothing. Made-up parts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadTree, standIn, quiet } from './timeline/lib.mjs';
import { firstModelChange } from '../src/doc/modelChange.js';
import { registerResolvers } from '../src/doc/resolve.js';
import '../src/doc/resolve113.js';
import '../src/doc/formresolve.js';
import '../src/doc/formatResolvers.js';
import '../src/doc/meshResolvers.js';
import '../src/surface/resolve.js';
import * as C from '../src/form/cage.js';
import { packMeshes } from '../src/io/meshfiles.js';
import { packSurface } from '../src/gen/export.js';

const ROOT = path.resolve('.');
const tree = await loadTree(ROOT);
// GENERATIVE DESIGN's outcome step resolves as src/gen/index.js registers it (that module needs the page to load)
registerResolvers({
  genshape: (ctx, f) => {
    const data = f.data ?? ctx.doc.asset?.(f.asset);
    if (!data) throw new Error('The outcome\'s shape is missing from the design');
    return { id: f.id, type: 'genshape', data, name: f.name, as: f.as || 'solid' };
  },
});

/** An icosahedron split k times, radius r, centred at c: {pos, idx}. */
function sphere(r, k, c) {
  const t = (1 + Math.sqrt(5)) / 2;
  let P = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let s = 0; s < k; s++) {
    const mid = new Map(), F2 = [];
    const m = (a, b) => { const key = a < b ? `${a},${b}` : `${b},${a}`; if (!mid.has(key)) { mid.set(key, P.length); P.push(P[a].map((v, i) => (v + P[b][i]) / 2)); } return mid.get(key); };
    for (const [a, b, cc] of F) { const ab = m(a, b), bc = m(b, cc), ca = m(cc, a); F2.push([a, ab, ca], [b, bc, ab], [cc, ca, bc], [ab, bc, ca]); }
    F = F2;
  }
  P = P.map((p) => { const l = Math.hypot(...p); return p.map((v, i) => (v / l) * r + c[i]); });
  return { pos: P.flat(), idx: F.flat() };
}

/** The pool: every step of the design in its order, and the parameters each brings. */
function pool() {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'test/fixtures/timeline', f), 'utf8'));
  const solids = read('solids-0102.jdcad'), sheet = read('sheet-0102.ac3d');
  // the sheet design's parameters renamed (both designs number theirs d1...)
  const ren = (n) => `s${n}`;
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'string' && (k === 'param' || k.endsWith('Param')) && Object.hasOwn(sheet.params, v)) o[k] = ren(v);
      else walk(v);
    }
  };
  for (const f of sheet.features) walk(f);
  const params = { ...solids.params };
  for (const [n, p] of Object.entries(sheet.params)) params[ren(n)] = { ...p };
  params.surf_d = { expr: '8 in', kind: 'length', owner: 'surfex', user: false };
  params.smooth_n = { expr: '2', kind: 'count', owner: 'msmooth', user: false };
  params.reduce_pct = { expr: '50', kind: 'scalar', owner: 'mreduce', user: false };
  const cage = C.transformVerts(C.boxCage({ l: 4, w: 4, h: 3, center: [30, 0, 0] }), [0], C.moveBy([-1, 0, 0]));
  const ball = sphere(1.5, 2, [0, 30, 1.5]);
  const out = sphere(1.25, 2, [-30, 0, 1.25]);
  const features = [
    ...solids.features,
    ...sheet.features,
    { id: 'form1', type: 'form', name: 'Form1', cage, accuracy: 'standard' },
    { id: 'surfsk', type: 'sketch', name: 'SurfSketch', plane: { kind: 'origin', name: 'XZ' },
      sk: { ents: { o: { t: 'point', x: 0, y: 40 }, s: { t: 'point', x: 3, y: 40 }, e: { t: 'point', x: -3, y: 40 }, a: { t: 'arc', c: 'o', s: 's', e: 'e' } }, cons: [], dims: [], proj: [] } },
    { id: 'surfex', type: 'surfExtrude', name: 'SurfExtrude1', curves: [{ sketch: 'surfsk', id: 'a' }], edges: [], profiles: [], mode: 'symmetric', d1Param: 'surf_d', op: 'new' },
    { id: 'mesh1', type: 'mesh', name: 'Ball', data: packMeshes({ format: 'stl', unit: null, objects: [{ name: 'Ball', pos: ball.pos, idx: ball.idx }] }), units: 'in', fileName: 'Ball.stl' },
    { id: 'msmooth', type: 'meshsmooth', name: 'Smooth1', bodies: ['mesh1'], iterationsParam: 'smooth_n', strength: 0.4 },
    { id: 'mreduce', type: 'meshreduce', name: 'Reduce1', bodies: ['mesh1'], mode: 'percent', percentParam: 'reduce_pct', keepBoundary: true },
    { id: 'gen1', type: 'genshape', name: 'Outcome1', as: 'mesh', data: packSurface({ positions: out.pos, indices: out.idx }, 'Outcome1') },
    { id: 'mrepair', type: 'meshrepair', name: 'Repair1', bodies: ['gen1'] },
  ];
  return { features, params, settings: solids.settings, sheetRules: sheet.sheetRules, activeSheetRule: sheet.activeSheetRule };
}

const P = pool();
const paramsOf = (f) => [...tree.Doc.featureParams(f)];

/** A new design with the first n steps of the pool (and their parameters). */
function startDoc(n) {
  n = Math.min(n, P.features.length);
  const doc = new tree.Doc();
  doc.data.settings = { ...P.settings };
  doc.data.sheetRules = P.sheetRules;
  doc.data.activeSheetRule = P.activeSheetRule;
  doc.data.features = structuredClone(P.features.slice(0, n));
  doc.data.params = {};
  for (const f of doc.data.features) for (const p of paramsOf(f)) if (P.params[p]) doc.data.params[p] = { ...P.params[p] };
  doc.data.marker = n;
  doc.data.simulation = { studies: [] };
  return doc;
}

/** What the model is: each step's status, each body's numbers (solids and surfaces by the kernel, meshes by theirs). */
async function measure(app) {
  const doc = app.doc, h = tree.handlers;
  const steps = doc.features.map((f) => `${f.id}:${app.regen.status.get(f.id)?.status || '-'}`);
  const index = Math.min(doc.marker, doc.features.length) - 1;
  if (index < 0) return { steps, bodies: [] };
  const all = h.display({ index, quality: 0.3 }).result.all;
  const bodies = [];
  for (const b of all) {
    if (b.kind === 'mesh') { const m = h.meshNumbers({ index, bodyId: b.id }); bodies.push({ id: b.id, kind: 'mesh', tris: m.triangles, volume: m.volume, area: m.area, closed: m.closed }); continue; }
    const mp = await h.massProps({ index, bodyId: b.id });
    const ts = h.topoSigs({ index, bodyId: b.id });
    bodies.push({ id: b.id, kind: b.kind, volume: mp.volume, area: mp.area, min: mp.bbox.min, max: mp.bbox.max, faces: ts.faces.length, edges: ts.edges.length });
  }
  bodies.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { steps, bodies };
}

const close = (a, b) => Math.abs(a - b) <= 1e-6 + 1e-6 * Math.abs(b);
function same(got, want, when) {
  assert.deepEqual(got.steps, want.steps, `${when}: the steps' status`);
  assert.deepEqual(got.bodies.map((b) => `${b.id}:${b.kind}`), want.bodies.map((b) => `${b.id}:${b.kind}`), `${when}: the bodies`);
  got.bodies.forEach((g, i) => {
    const w = want.bodies[i];
    for (const k of ['volume', 'area']) assert.ok(close(g[k], w[k]), `${when} ${g.id} ${k}: ${g[k]} != ${w[k]}`);
    for (const k of ['faces', 'edges', 'tris', 'closed']) assert.equal(g[k], w[k], `${when} ${g.id} ${k}`);
    for (const k of ['min', 'max']) if (g[k]) g[k].forEach((x, j) => assert.ok(close(x, w[k][j]), `${when} ${g.id} box`));
  });
}

/** Seeded random numbers (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** The app's undo / redo (App.undo / redo + afterHistory) on the stand-in. -> whether it did anything */
async function history(app, which) {
  const doc = app.doc;
  const key = (d) => JSON.stringify([d.features, d.params, d.marker, d.settings, d.sheetRules, d.activeSheetRule, d.ductStandards, d.flatPatterns]);
  const before = key(doc.data), prev = doc.data;
  const label = doc.history[which]();
  if (!label) return false;
  if (key(doc.data) !== before) await quiet(() => app.regen.run(firstModelChange(prev, doc.data)));
  return true;
}

/** One step a person takes (the app's commit with its own `from`, or an editState that rebuilds nothing). */
async function act(app, r, log) {
  const doc = app.doc, feats = doc.data.features;
  const pick = (a) => a[Math.floor(r() * a.length)];
  const kinds = ['add', 'add', 'edit', 'edit', 'suppress', 'delete', 'roll', 'study', 'undo', 'undo', 'redo'];
  const kind = pick(kinds);
  if (kind === 'undo' || kind === 'redo') { if (await history(app, kind)) log.push(kind); return kind; }
  const commit = async (label, mutate, from) => { doc.history.push(label); mutate(); log.push(label); await quiet(() => app.regen.run(Math.max(0, from))); };
  if (kind === 'add') {
    const have = new Set(feats.map((f) => f.id));
    const next = P.features.find((f) => !have.has(f.id));
    if (!next) return kind;
    const at = doc.marker;
    await commit(`add ${next.id}`, () => {
      doc.addFeature(structuredClone(next));
      for (const p of paramsOf(next)) if (P.params[p] && !doc.data.params[p]) doc.data.params[p] = { ...P.params[p] };
      doc._paramCache = null; // (as the Doc's own parameter writes do)
    }, at);
  } else if (kind === 'edit') {
    // a parameter made 10% bigger or back (Reduce's percent and Smooth's passes are parameters too), or a step's own
    // value changed (the form's accuracy, Repair's Fill Holes)
    const names = Object.keys(doc.data.params);
    if (names.length && r() < 0.6) {
      const n = pick(names), orig = P.params[n]?.expr;
      if (!orig) return kind;
      const expr = doc.data.params[n].expr === orig ? `(${orig}) * 1.1` : orig;
      const from = doc.firstFeatureUsing([n]);
      await commit(`edit ${n}`, () => doc.setParamExpr(n, expr), from < 0 ? doc.marker : from);
    } else {
      const own = feats.map((f, i) => [f, i]).filter(([f]) => ['form', 'meshrepair'].includes(f.type));
      if (!own.length) return kind;
      const [f, i] = pick(own);
      await commit(`edit ${f.id}`, () => {
        const g = doc.data.features[i];
        if (g.type === 'form') g.accuracy = g.accuracy === 'standard' ? 'fine' : 'standard';
        else g.holes = g.holes === false;
      }, i);
    }
  } else if (kind === 'suppress' && feats.length) {
    const i = Math.floor(r() * feats.length);
    await commit(`suppress ${feats[i].id}`, () => { doc.data.features[i].suppressed = !doc.data.features[i].suppressed; }, i);
  } else if (kind === 'delete' && feats.length) {
    // mostly the last step (as a person takes one back), sometimes one in the middle (its dependents then fail)
    const i = r() < 0.6 ? feats.length - 1 : Math.floor(r() * feats.length);
    await commit(`delete ${feats[i].id}`, () => doc.removeFeature(feats[i].id), i);
  } else if (kind === 'roll' && feats.length) {
    const to = Math.floor(r() * (feats.length + 1));
    const old = doc.marker;
    await commit(`roll to ${to}`, () => { doc.data.marker = to; }, Math.min(old, to));
  } else if (kind === 'study') {
    // a simulation study changed: one undo step that rebuilds nothing (app.editState)
    doc.history.push('study');
    const s = doc.data.simulation ||= { studies: [] };
    if (s.studies.length && r() < 0.4) s.studies.pop();
    else s.studies.push({ id: `st${s.studies.length + 1}`, kind: 'solid', type: 'static', name: `Study${s.studies.length + 1}`, loads: [{ kind: 'force', lb: Math.round(r() * 500) }] });
    log.push('study');
  }
  return kind;
}

/** A design opened from its own text and rebuilt from nothing. */
async function fullRebuild(text) {
  const app = standIn(tree, tree.Doc.parse(text));
  await quiet(() => app.regen.run(0, { full: true }));
  return measure(app);
}

// (UNDO_SEEDS=a,b,c runs more sequences: the merge ran 30 of them)
const SEEDS = process.env.UNDO_SEEDS ? process.env.UNDO_SEEDS.split(',').map((s, k) => [+s, [0, 12, 20, 30][k % 4], 80]) : [[1, 0, 70], [7, 12, 70], [42, 30, 70]];
for (const [seed, n0, ops] of SEEDS) {
  test(`undo / redo from the first differing step leave the model a full rebuild makes (seed ${seed}, ${ops} random steps)`, { timeout: 900_000 }, async (t) => {
    const app = standIn(tree, startDoc(n0));
    await quiet(() => app.regen.run(0, { full: true }));
    const r = rng(seed), log = [], checks = [];
    let undos = 0;
    for (let k = 0; k < ops; k++) {
      const kind = await act(app, r, log);
      // after every undo and redo (and at the end) what the model is, to be compared with a full rebuild
      if (kind === 'undo' || kind === 'redo' || k === ops - 1) {
        undos += kind === 'undo' || kind === 'redo' ? 1 : 0;
        checks.push({ at: `${k}: ${log.slice(-4).join(' / ')}`, text: app.doc.serialize(), got: await measure(app) });
      }
    }
    // the study edits are kept in the design and taken back by undo like any step (never a rebuild)
    assert.ok(Array.isArray(app.doc.data.simulation?.studies));
    assert.ok(undos >= 5, `undo / redo ran (${undos})`);
    const seen = new Map();
    for (const c of checks) {
      if (!seen.has(c.text)) seen.set(c.text, await fullRebuild(c.text));
      same(c.got, seen.get(c.text), `seed ${seed}, after step ${c.at}`);
    }
    t.diagnostic(`seed ${seed}: ${checks.length} checks against a full rebuild, ${seen.size} distinct designs, ${undos} undo / redo`);
  });
}

test('the pool holds every kind the brief names, and the whole design builds clean from nothing', async () => {
  const app = standIn(tree, startDoc(P.features.length));
  await quiet(() => app.regen.run(0, { full: true }));
  const types = new Set(P.features.map((f) => f.type));
  for (const t of ['sketch', 'extrude', 'fillet', 'shell', 'pattern', 'smFlange', 'smHem', 'form', 'surfExtrude', 'mesh', 'meshsmooth', 'meshreduce', 'genshape', 'meshrepair']) assert.ok(types.has(t), t);
  const m = await measure(app);
  assert.deepEqual(m.steps.filter((s) => !/:(ok|warn)$/.test(s)), [], 'every step builds (a warning is a build)');
  assert.ok(m.bodies.some((b) => b.kind === 'mesh' && b.id === 'gen1'), 'the generative outcome is a mesh body the MESH tools took');
  assert.ok(m.bodies.some((b) => b.kind === 'surface'), 'a surface body');
  // the last step taken back by undo: only the end is rebuilt, and the model is the full rebuild's
  app.doc.history.push('delete mrepair');
  app.doc.removeFeature('mrepair');
  await quiet(() => app.regen.run(app.doc.features.length));
  const prev = app.doc.data;
  app.doc.history.undo();
  assert.equal(firstModelChange(prev, app.doc.data), P.features.length - 1, 'from the step that came back');
  await quiet(() => app.regen.run(firstModelChange(prev, app.doc.data)));
  same(await measure(app), await fullRebuild(app.doc.serialize()), 'undo of the last step');
});
