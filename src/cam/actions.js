// MANUFACTURE (CAM): the workspace's actions on the open design - what the commands, the browser and the AI's `cam` tool
// call. The model comes from the kernel (camModel, the design after its last step); toolpaths are worked out in the
// worker (dist/cam-worker.js; inline where there is no Worker); every change to the design's data is one undo step.
//
//   addSetup(app, kind, fields) / editSetup / addOp / editOp / removeOps / setSuppressed / reorderOp
//   generate(app, setupId, { ops, force }) -> results     toolpathOf(app, opId) -> { moves, warnings, stats } | null
//   programText(app, setupId, { post, units, programNumber }) -> { text, check, warnings, name }
//   writeProgram(app, setupId, opts) -> { path, check }   setupSheetJob(app, setupId) -> print job
import { host } from '../io/host.js';
import { uid } from '../core/events.js';
import { storedRef } from '../commands/feature.js';
import { camData, setupsOf, setupOf, opOf, docTool, newSetup, newOp, opNumbers, setupNumbers, machineOf, isTurnOp, OP_TOOLS, OP_WORDS, MATERIALS } from './doc.js';
import { toolById, libraryTools, normTool, toolWords, TYPE_WORDS, gaugeLength, camPrefs } from './tools.js';
import { buildContext, wcsOf } from './model.js';
import { generateOp } from './generate.js';
import { postSetup, postOf, POSTS } from './post.js';
import { checkProgram, checkMaps } from './gcheck.js';
import { setupSheetHtml } from './sheet.js';

const ws = (app) => app.camWs;
const lastIndex = (app) => app.doc.marker - 1;
const evalOf = (app) => (text, kind) => app.doc.evalExpr(text, kind);

// ------------------------------------------------------------------ the model, per setup
/** The design's bodies as the kernel meshes them for machining (cached until the design changes). */
export async function modelBodies(app) {
  const w = ws(app);
  const key = `${app.doc.marker}|${w?.regenTick ?? 0}|${app.doc.id ?? ''}`;
  if (w?._bodies?.key === key) return w._bodies.list;
  const r = await app.kernel.call('camModel', { index: lastIndex(app) });
  const list = (r?.bodies || r?.result?.bodies || []).filter((b) => b.positions);
  if (w) w._bodies = { key, list };
  return list;
}
/** The setup's numbers and the key its context is kept by (the model and the setup's fields). */
export async function setupContext(app, setup, { grid = true } = {}) {
  const bodies = await modelBodies(app);
  const sn = setupNumbers(setup, evalOf(app));
  const key = JSON.stringify([ws(app)?._bodies?.key, sn.kind, sn.wcs, sn.stock, sn.model, sn.fixtures]);
  const w = ws(app);
  if (!grid) return { sn, bodies, key, wcs: wcsOf(sn, bodies) };
  if (w?._ctx?.key === key) return { sn, bodies, key, ctx: w._ctx.ctx };
  const ctx = buildContext(sn, bodies, { pad: padOf(app, setup) });
  if (w) w._ctx = { key, ctx };
  return { sn, bodies, key, ctx };
}
const padOf = (app, setup) => Math.max(1.25, ...setup.ops.map((o) => (docTool(app.doc.data, o.tool)?.d || 0) / 2 + 0.75));

// ------------------------------------------------------------------ the data
const change = (app, label, fn) => app.editState(label, (doc) => fn(camData(doc.data, true)));
const nextName = (list, base) => { let n = 1; while (list.some((x) => x.name === `${base}${n}`)) n++; return `${base}${n}`; };

export function addSetup(app, kind, fields = {}) {
  const id = uid('setup');
  change(app, 'New Setup', (cam) => {
    const s = newSetup(kind, { id, name: fields.name || nextName(cam.setups, 'Setup'), machine: fields.machine, material: fields.material });
    Object.assign(s, sanitizeSetup(fields, s));
    cam.setups.push(s);
  });
  return setupOf(app.doc.data, id);
}
/** Fields a person or the AI may set on a setup (anything else is left alone). */
function sanitizeSetup(f, base) {
  const out = {};
  for (const k of ['name', 'machine', 'post', 'material', 'programNumber', 'programName']) if (f[k] !== undefined) out[k] = f[k];
  if (f.wcs) out.wcs = { ...base.wcs, ...f.wcs };
  if (f.stock) out.stock = { ...base.stock, ...f.stock };
  if (f.model) out.model = f.model.slice();
  if (f.fixtures) out.fixtures = f.fixtures.slice();
  if (f.place) out.place = { ...base.place, ...f.place };
  return out;
}
export function editSetup(app, id, fields, label = 'Edit Setup') {
  change(app, label, (cam) => { const s = cam.setups.find((x) => x.id === id); if (s) Object.assign(s, sanitizeSetup(fields, s)); });
  ws(app)?.forget(id);
}
export function removeSetup(app, id) {
  const s = setupOf(app.doc.data, id);
  change(app, `Delete ${s?.name || 'Setup'}`, (cam) => { cam.setups = cam.setups.filter((x) => x.id !== id); pruneTools(cam); });
}
function pruneTools(cam) {
  const used = new Set(cam.setups.flatMap((s) => s.ops.map((o) => o.tool)));
  for (const k of Object.keys(cam.tools)) if (!used.has(k)) delete cam.tools[k];
}
/** A tool for an operation: the one asked for (the design's copy first, then the library), else the first that fits. */
export function pickTool(app, type, want = null) {
  const kind = isTurnOp(type) ? 'turn' : 'mill';
  if (want) { const t = docTool(app.doc.data, want) || toolById(app.prefs, want); if (t) return t.kind ? t : normTool(t, 'design'); }
  const types = OP_TOOLS[type] || [];
  const lib = libraryTools(app.prefs, kind);
  for (const ty of types) { const t = lib.find((x) => x.type === ty); if (t) return t; }
  return lib[0] || null;
}
export function addOp(app, setupId, type, { tool = null, params = {}, feeds = {}, coolant = null, name = null } = {}) {
  const s = setupOf(app.doc.data, setupId);
  if (!s) throw new Error('No such setup');
  if (isTurnOp(type) !== (s.kind === 'turn')) throw new Error(`${OP_WORDS[type]} is a ${isTurnOp(type) ? 'turning' : 'milling'} operation: the setup is a ${s.kind === 'turn' ? 'turning' : 'milling'} setup`);
  const t = pickTool(app, type, tool);
  if (!t) throw new Error('No tool in the library fits: add one (Tool Library)');
  const id = uid('op');
  change(app, OP_WORDS[type], (cam) => {
    const st = cam.setups.find((x) => x.id === setupId);
    const all = cam.setups.flatMap((x) => x.ops);
    const op = newOp(type, t, { id, name: name || nextName(all, OP_WORDS[type]) });
    Object.assign(op.params, params);
    op.feeds = { ...feeds };
    if (coolant) op.coolant = coolant;
    cam.tools[t.id] = stripTool(t, app.prefs);
    st.ops.push(op);
  });
  return opOf(app.doc.data, id).op;
}
/** The design's copy of a tool, with My Tools' feeds and speeds for it (kept when the tool leaves My Tools). */
const stripTool = (t, prefs = null) => {
  const { lib, ...rest } = t;
  const own = prefs ? camPrefs(prefs).feeds[t.id] : null;
  return JSON.parse(JSON.stringify(own && Object.keys(own).length ? { ...rest, feeds: own } : rest));
};
/** The operations (in every setup of the open design) that run a tool, by its id. */
export function opsUsingTool(app, id) {
  return setupsOf(app.doc.data).flatMap((s) => s.ops.filter((o) => o.tool === id).map((o) => ({ setup: s, op: o })));
}
/**
 * Tools leaving My Tools (0.118): the open design's operations that run them keep the tool and its feeds and speeds as
 * they were (the design's copy takes My Tools' numbers, one undo step). -> the operations' names
 */
export function keepRemovedTools(app, ids, prefs = app.prefs) {
  const hits = ids.flatMap((id) => opsUsingTool(app, id));
  if (!hits.length) return [];
  const mine = camPrefs(prefs);
  const want = {};
  for (const id of new Set(hits.map((h) => h.op.tool))) {
    const lib = mine.tools.find((x) => x.id === id);
    const copy = docTool(app.doc.data, id) || (lib ? stripTool(normTool(lib, 'mine')) : null);
    if (!copy) continue;
    const own = mine.feeds[id];
    want[id] = JSON.parse(JSON.stringify(own && Object.keys(own).length ? { ...copy, feeds: own } : copy));
  }
  // nothing to keep that the design has not kept already: no undo step
  if (Object.entries(want).some(([id, t]) => JSON.stringify(docTool(app.doc.data, id)) !== JSON.stringify(t))) change(app, 'Keep Tool Feeds', (cam) => { Object.assign(cam.tools, want); });
  return hits.map((h) => h.op.name);
}
export function editOp(app, opId, { tool = undefined, params = null, feeds = null, coolant = null, name = null, suppressed = undefined } = {}, label = null) {
  const hit = opOf(app.doc.data, opId);
  if (!hit) throw new Error('No such operation');
  const t = tool !== undefined ? pickTool(app, hit.op.type, tool) : null;
  change(app, label || `Edit ${hit.op.name}`, (cam) => {
    const o = cam.setups.flatMap((x) => x.ops).find((x) => x.id === opId);
    if (t) { o.tool = t.id; cam.tools[t.id] = stripTool(t, app.prefs); }
    if (params) Object.assign(o.params, params);
    if (feeds) o.feeds = { ...o.feeds, ...feeds };
    if (coolant) o.coolant = coolant;
    if (name) o.name = name;
    if (suppressed !== undefined) o.suppressed = !!suppressed;
    pruneTools(cam);
  });
  ws(app)?.forget(null, opId);
}
export function removeOps(app, ids) {
  const set = new Set(ids);
  change(app, ids.length === 1 ? `Delete ${opOf(app.doc.data, ids[0])?.op.name || 'Operation'}` : `Delete ${ids.length} Operations`, (cam) => {
    for (const s of cam.setups) s.ops = s.ops.filter((o) => !set.has(o.id));
    pruneTools(cam);
  });
}
export function setSuppressed(app, ids, on) {
  const set = new Set(ids);
  change(app, on ? 'Suppress' : 'Unsuppress', (cam) => { for (const s of cam.setups) for (const o of s.ops) if (set.has(o.id)) o.suppressed = !!on; });
}
export function moveOp(app, opId, delta) {
  change(app, 'Reorder', (cam) => {
    for (const s of cam.setups) {
      const i = s.ops.findIndex((o) => o.id === opId);
      if (i < 0) continue;
      const j = Math.max(0, Math.min(s.ops.length - 1, i + delta));
      const [o] = s.ops.splice(i, 1); s.ops.splice(j, 0, o);
    }
  });
}

// ------------------------------------------------------------------ toolpaths
let worker = null, wseq = 0;
const pending = new Map();
let workerKeys = new Set();
const hasWorker = () => typeof Worker !== 'undefined' && typeof document !== 'undefined';
function workerCall(method, args) {
  if (!worker) {
    worker = new Worker(new URL('cam-worker.js', document.baseURI), { type: 'module' });
    worker.onmessage = (e) => { const p = pending.get(e.data.id); if (!p) return; pending.delete(e.data.id); if (e.data.ok) p.resolve(e.data.result); else p.reject(Object.assign(new Error(e.data.error), { stale: !!e.data.stale })); };
    worker.onerror = (e) => { for (const p of pending.values()) p.reject(new Error(e.message || 'The toolpath worker stopped')); pending.clear(); worker = null; workerKeys = new Set(); };
  }
  const id = ++wseq;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); worker.postMessage({ id, method, args }); });
}

/** What an operation's toolpath is worked out from (its key: the same key, the same toolpath). */
export function opInput(app, setup, op) {
  const tool = docTool(app.doc.data, op.tool) || pickTool(app, op.type, op.tool);
  if (!tool) throw new Error('No tool: pick one');
  const machine = machineOf(setup.machine, setup.kind);
  const { P, feeds } = opNumbers(op, setup, tool, machine, app.prefs, evalOf(app));
  return { P, tool, feeds, machine };
}

/**
 * Work out the toolpaths of a setup's operations (the ones asked for, else every one not suppressed) that are not up
 * to date; the results are kept by the workspace (never saved). -> [{ op, result | error }]
 */
export async function generate(app, setupId, { ops = null, force = false, onProgress = null } = {}) {
  const setup = setupOf(app.doc.data, setupId);
  if (!setup) throw new Error('No such setup');
  const list = setup.ops.filter((o) => (ops ? ops.includes(o.id) : !o.suppressed));
  const w = ws(app);
  const { sn, bodies, key, ctx } = await setupContext(app, setup, { grid: !hasWorker() });
  const out = [];
  let k = 0;
  for (const op of list) {
    k++;
    onProgress?.({ k, n: list.length, op });
    let input;
    try { input = opInput(app, setup, op); } catch (e) { out.push({ op, error: e.message }); w?.setPath(op.id, { error: e.message, key: null }); continue; }
    const pkey = JSON.stringify([key, input.P, input.tool, input.feeds, input.machine.id]);
    const have = w?.paths.get(op.id);
    if (!force && have?.key === pkey && have.result) { out.push({ op, result: have.result }); continue; }
    try {
      await resolvePicksInto(app, input.P);
      const result = await runInput(app, setup, input, { sn, bodies, key, ctx });
      w?.setPath(op.id, { key: pkey, result });
      out.push({ op, result });
    } catch (e) {
      w?.setPath(op.id, { key: pkey, error: e.message || String(e) });
      out.push({ op, error: e.message || String(e) });
    }
  }
  w?.refresh();
  return out;
}
/** Faces and edges kept as references, found again on the design as it is: [{ body, face | edge }]. */
export async function resolvePicksInto(app, P) {
  for (const k of ['faces', 'edges']) {
    if (!Array.isArray(P[k]) || !P[k].length) continue;
    const refs = P[k].map((r) => (r.sig ? storedRef(r) : r));
    let found = [];
    try { found = await app.kernel.call('resolveRefs', { index: lastIndex(app), refs }); } catch { found = []; }
    P[k] = (found || []).filter(Boolean).map((x) => (k === 'faces' ? { body: x.bodyId, face: x.i } : { body: x.bodyId, edge: x.i }));
  }
}
/** One operation's toolpath worked out: in the worker (the setup's context sent once), else here. */
async function runInput(app, setup, input, { sn, bodies, key, ctx }) {
  // (0.118.1 B9) where the WCS sits in the machine (the travel a contour's leads keep inside)
  input = { ...input, place: (sn || setupNumbers(setup, evalOf(app))).place || null };
  if (!hasWorker()) return generateOp(ctx || (await setupContext(app, setup)).ctx, input.P, input.tool, input.feeds, input.machine, input.place);
  const pad = padOf(app, setup);
  if (!workerKeys.has(key)) { await workerCall('model', { key, setup: sn, bodies, pad }); workerKeys.add(key); }
  try { return await workerCall('generate', { key, ...input }); } catch (e) {
    if (!e.stale) throw e;
    await workerCall('model', { key, setup: sn, bodies, pad }); workerKeys.add(key);
    return workerCall('generate', { key, ...input });
  }
}
/** A dialog's toolpath (not kept): the operation as the dialog has it, in its setup. */
export async function previewPath(app, setup, op, tool) {
  const machine = machineOf(setup.machine, setup.kind);
  const { P, feeds } = opNumbers(op, setup, tool, machine, app.prefs, evalOf(app));
  await resolvePicksInto(app, P);
  const c = await setupContext(app, setup, { grid: !hasWorker() });
  return runInput(app, setup, { P, tool, feeds, machine }, c);
}

/** The setup's program in order: [{ op, name, type, tool, feeds, coolant, moves }] (generating what is missing). */
export async function programOf(app, setupId) {
  const setup = setupOf(app.doc.data, setupId);
  const res = await generate(app, setupId);
  const bad = res.filter((r) => r.error);
  if (bad.length) throw new Error(`${bad[0].op.name}: ${bad[0].error}`);
  return res.filter((r) => r.result.moves.length).map(({ op, result }) => {
    const { tool, feeds, P } = opInput(app, setup, op);
    return { op, name: op.name, type: op.type, tool, feeds, P, coolant: op.coolant, moves: result.moves, stats: result.stats, warnings: result.warnings, errors: result.errors || [], info: result.info };
  });
}

// ------------------------------------------------------------------ posting and checking
export async function programText(app, setupId, { post = null, units = 'in', programNumber = null, name = null } = {}) {
  const setup = setupOf(app.doc.data, setupId);
  if (!setup) throw new Error('No such setup');
  const items = await programOf(app, setupId);
  if (!items.length) throw new Error('Nothing to post: the setup has no toolpath (add an operation, or unsuppress one)');
  const pp = postOf(post || setup.post);
  if (!pp) throw new Error(`No post "${post || setup.post}"`);
  const machine = machineOf(setup.machine, setup.kind);
  const r = postSetup(setup, items, pp, { units, programNumber: programNumber ?? setup.programNumber, name: name ?? (setup.programName || `${app.doc.name} ${setup.name}`), wcs: setup.wcs?.offset || 54, machine });
  const { ctx, sn } = await setupContext(app, setup);
  const tools = [...new Map(items.map((i) => [i.tool.number, i.tool])).values()];
  const check = checkProgram(r.text, ctx, { tools, machine, place: setup.kind === 'turn' ? null : sn.place, lathe: setup.kind === 'turn', ...checkMaps(items) });
  return { text: r.text, warnings: r.warnings, check, post: pp, ext: pp.ext, items };
}
export const programFileName = (app, setup, ext) => `${safe(setup.programName || `${app.doc.name} ${setup.name}`)}.${ext}`;
const safe = (s) => String(s).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Program';

/**
 * Post a setup and write the program: to `path` (the AI), else the person picks where. -> { path, check, warnings }
 * A program its check finds errors in is not written unless asked (`withErrors`): 0.121, it was saved anyway.
 */
export async function writeProgram(app, setupId, { path = null, overwrite = false, withErrors = false, ...opts } = {}) {
  const setup = setupOf(app.doc.data, setupId);
  const r = await programText(app, setupId, opts);
  const errs = r.check.checks.filter((c) => c.sev === 'error');
  if (errs.length && !withErrors) throw Object.assign(new Error(`The program check found ${errs.length} problem${errs.length === 1 ? '' : 's'}: ${errs.slice(0, 3).map((c) => c.text).join('; ')}`), { checkFailed: true, check: r.check });
  const name = programFileName(app, setup, r.ext);
  let out;
  try {
    if (path) out = (await host.writeFile({ path, data: r.text, overwrite }))?.path || path;
    else out = await host.exportFile({ defaultName: name, data: r.text, filters: [{ name: `NC program (*.${r.ext})`, extensions: [r.ext, 'nc', 'tap', 'ngc'] }] });
  } catch (e) { throw Object.assign(new Error(e.message || String(e)), { exportFailed: true }); }
  return { path: out, check: r.check, warnings: r.warnings, text: r.text };
}

/** The setup sheet (a PDF print job): the setup, its stock and WCS, the tools, the operations and their times. */
export async function setupSheetJob(app, setupId) {
  const setup = setupOf(app.doc.data, setupId);
  if (!setup) throw new Error('No such setup');
  const items = await programOf(app, setupId);
  const { ctx } = await setupContext(app, setup);
  return setupSheetHtml({ docName: app.doc.name, setup, ctx, items, machine: machineOf(setup.machine, setup.kind), post: postOf(setup.post), material: MATERIALS.find((m) => m.id === setup.material)?.name || setup.material, fmt: decimalInches });
}
/** A length on the setup sheet: inch decimals to 0.0001 (0.121: the drawing's fractions put 1.05" stock as 1 3/64"). */
export const decimalInches = (v) => `${(Math.round(v * 10000) / 10000).toFixed(4)}"`;
export async function printJob(job, { path = null, overwrite = false } = {}) {
  if (path) return (await host.printPdfTo({ ...job, path, overwrite }))?.path || path;
  return host.printPdf(job);
}

export { toolWords, TYPE_WORDS, gaugeLength, setupsOf, setupOf, opOf, POSTS };
