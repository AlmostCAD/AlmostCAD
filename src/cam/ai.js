// The AI control's `cam` tool: the MANUFACTURE workspace by words - setups (machine, WCS, stock, model, fixtures),
// tools, operations with their main fields, generate, simulate (played to the end: collisions, cycle time, the stock
// left against the model), post (the program text and its check, or a file) and the setup sheet. Every change to the
// design's machining data is one undo step; My Tools are the shop's settings.
import { resolveItems } from '../automation/refs.js';
import { AutomationError, checkPath } from '../automation/paths.js';
import { setupsOf, setupOf, opOf, docTool, OP_FIELDS, OP_TYPES, OP_WORDS, OP_TOOLS, isTurnOp, machineOf, ALL_MACHINES, MATERIALS, COOLANTS, HEIGHT_FROM, newOp, newSetup, opNumbers } from './doc.js';
import { addSetup, editSetup, removeSetup, addOp, editOp, removeOps, setSuppressed, moveOp, generate, programText, writeProgram, setupSheetJob, printJob, programOf, setupContext, pickTool, keepRemovedTools } from './actions.js';
import { libraryTools, camPrefs, toolProblem, toolWords, TYPE_WORDS } from './tools.js';
import { POSTS } from './post.js';
import { timeline, MillSim, TurnSim, compareMill, compareTurn, cornerReach, simProgram } from './sim.js';
import { CAM } from './workspace.js';
import { BOX_LEVELS, BOX_SPOTS, TURN_ORIGINS } from './model.js';

const fail = (m) => { throw new AutomationError(m); };
const r4 = (v) => (Number.isFinite(v) ? Math.round(v * 10000) / 10000 : v);
const r1 = (v) => Math.round(v * 10) / 10;
export const CAM_ACTIONS = ['state', 'open', 'close', 'fields', 'tools', 'save_tool', 'remove_tool', 'create_setup', 'edit_setup', 'delete_setup', 'add_operation', 'edit_operation', 'delete_operation', 'suppress', 'move_operation', 'generate', 'simulate', 'post', 'setup_sheet'];

function setupByRef(app, ref) {
  const all = setupsOf(app.doc.data);
  if (!all.length) fail('No setup yet: action "create_setup" first');
  if (ref === undefined || ref === null || ref === '') { if (all.length === 1) return all[0]; fail(`setup: name one of ${all.map((s) => `"${s.name}"`).join(', ')}`); }
  const k = String(ref).trim().toLowerCase();
  const s = all.find((x) => x.id === ref || x.name.toLowerCase() === k);
  if (!s) fail(`setup: no setup "${ref}" (state lists them)`);
  return s;
}
function opByRef(app, ref) {
  const k = String(ref ?? '').trim().toLowerCase();
  for (const s of setupsOf(app.doc.data)) { const o = s.ops.find((x) => x.id === ref || x.name.toLowerCase() === k); if (o) return { setup: s, op: o }; }
  fail(`operation: no operation "${ref}" (state lists them)`);
}
/** A tool by its id, "T3" / 3 (its number in the library, the kind the operation takes), or its description. */
function toolRef(app, ref, type) {
  if (ref === undefined || ref === null || ref === '') return null;
  const kind = isTurnOp(type) ? 'turn' : 'mill';
  const lib = libraryTools(app.prefs, kind);
  const s = String(ref).trim();
  const num = /^T?(\d+)$/i.exec(s);
  const fits = (t) => !type || (OP_TOOLS[type] || []).includes(t.type);
  const hit = lib.find((t) => t.id === s) || (num ? lib.filter(fits).find((t) => t.number === Number(num[1])) || lib.find((t) => t.number === Number(num[1])) : null) || lib.find((t) => (t.desc || '').toLowerCase() === s.toLowerCase());
  if (!hit) fail(`tool: no ${kind === 'turn' ? 'turning' : 'milling'} tool "${ref}" (action "tools" lists them)`);
  if (type && !fits(hit)) fail(`tool: ${OP_WORDS[type]} takes ${(OP_TOOLS[type] || []).map((t) => TYPE_WORDS[t]).join(' or ')}, not a ${TYPE_WORDS[hit.type]}`);
  return hit.id;
}
const bodiesOf = async (app, list, what) => (await resolveItems(app, list || [], { accept: new Set(['body']), what })).map((i) => i.bodyId);

/** Setup fields from words: kind, machine, post, material, wcs, stock, model, fixtures, program. */
async function setupFields(app, o, kind, current = null) {
  const f = {};
  if (o.name !== undefined) f.name = String(o.name);
  if (o.machine !== undefined) { const m = ALL_MACHINES.find((x) => x.id === o.machine || x.name.toLowerCase() === String(o.machine).toLowerCase()); if (!m || (m.kind === 'turn') !== (kind === 'turn')) fail(`machine: one of ${ALL_MACHINES.filter((x) => (x.kind === 'turn') === (kind === 'turn')).map((x) => x.id).join(', ')}`); f.machine = m.id; f.post = m.post; }
  if (o.post !== undefined) { const p = POSTS.find((x) => x.id === o.post); if (!p || (p.kind === 'turn') !== (kind === 'turn')) fail(`post: one of ${POSTS.filter((x) => (x.kind === 'turn') === (kind === 'turn')).map((x) => x.id).join(', ')}`); f.post = p.id; }
  if (o.material !== undefined) { if (!MATERIALS.some((m) => m.id === o.material)) fail(`material: one of ${MATERIALS.map((m) => m.id).join(', ')}`); f.material = o.material; }
  if (o.program_number !== undefined) { const n = Math.round(Number(o.program_number)); if (!(n >= 1 && n <= 9999)) fail('program_number: 1 to 9999'); f.programNumber = n; }
  if (o.program_name !== undefined) f.programName = String(o.program_name);
  const w = o.wcs || {};
  if (Object.keys(w).length) {
    f.wcs = {};
    if (w.z_axis !== undefined) { if (!['+Z', '-Z', '+Y', '-Y', '+X', '-X'].includes(w.z_axis)) fail('wcs.z_axis: +Z, -Z, +Y, -Y, +X or -X'); f.wcs.zAxis = w.z_axis; }
    // 0.118: a word not in the list was kept and the default used without a word
    const turn = kind === 'turn';
    const origins = turn ? Object.keys(TURN_ORIGINS) : ['stock', 'model'];
    if (w.origin !== undefined) { if (!origins.includes(w.origin)) fail(`wcs.origin: one of ${origins.join(', ')}${turn ? ' (a lathe)' : ' (the stock\'s or the model\'s box)'}`); f.wcs.origin = w.origin; }
    if (turn && (w.level !== undefined || w.point !== undefined)) fail(`wcs.${w.level !== undefined ? 'level' : 'point'}: a lathe's origin is on the spindle's axis: set wcs.origin (${origins.join(', ')})`);
    if (w.level !== undefined) { if (!Object.hasOwn(BOX_LEVELS, w.level)) fail(`wcs.level: one of ${Object.keys(BOX_LEVELS).join(', ')}`); f.wcs.level = w.level; }
    if (w.point !== undefined) { if (!Object.hasOwn(BOX_SPOTS, w.point)) fail(`wcs.point: one of ${Object.keys(BOX_SPOTS).join(', ')}`); f.wcs.spot = w.point; }
    if (w.flip_x !== undefined) f.wcs.flipX = !!w.flip_x;
    if (w.offset !== undefined) { const n = Math.round(Number(w.offset)); if (!(n >= 54 && n <= 59)) fail('wcs.offset: 54 to 59 (G54..G59)'); f.wcs.offset = n; }
  }
  const st = o.stock || {};
  if (Object.keys(st).length) {
    f.stock = {};
    if (st.mode !== undefined) {
      if (kind === 'turn' && st.mode !== 'cylinder') fail('stock.mode: a lathe\'s stock is a bar: cylinder (set its diameter, radial, front and back)');
      if (!['box', 'cylinder', 'body'].includes(st.mode)) fail('stock.mode: one of box, cylinder, body');
    }
    for (const k of ['mode', 'side', 'top', 'bottom', 'radial', 'front', 'back', 'diameter']) if (st[k] !== undefined) f.stock[k] = typeof st[k] === 'number' ? `${st[k]} in` : String(st[k]);
    if (st.body !== undefined) f.stock.body = (await bodiesOf(app, [st.body], 'stock.body'))[0];
    if (st.mode === 'body' && !f.stock.body && !current?.stock?.body) fail('stock.body: name the body the stock is (stock mode body)');
  }
  if (o.model !== undefined) f.model = await bodiesOf(app, o.model, 'model');
  if (o.fixtures !== undefined) f.fixtures = await bodiesOf(app, o.fixtures, 'fixtures');
  if (o.placement) f.place = { ...(o.placement.x !== undefined ? { x: Number(o.placement.x) } : {}), ...(o.placement.y !== undefined ? { y: Number(o.placement.y) } : {}), ...(o.placement.z_table !== undefined ? { zTable: `${Number(o.placement.z_table)} in` } : {}) };
  return f;
}

/** A setup with fields given over it (what the stock, model and origin would be), for a check before it is made. */
const withFields = (s, f) => ({ ...s, ...(f.wcs ? { wcs: { ...s.wcs, ...f.wcs } } : {}), ...(f.stock ? { stock: { ...s.stock, ...f.stock } } : {}), ...(f.model ? { model: f.model } : {}), ...(f.fixtures ? { fixtures: f.fixtures } : {}) });

/**
 * (0.118.1 B9) A lathe's bar thinner than the part (stock diameter 0.9 for a 1.0625 flange) is refused: the passes
 * started inside the part and nothing said so. A setup that cannot be worked out yet (no model) is left to say so later.
 */
async function refuseThinBar(app, setup) {
  if (!(Number(setup.stock?.diameter) > 0) && !String(setup.stock?.diameter ?? '').trim()) return;
  let c;
  try { c = await setupContext(app, setup, { grid: false }); } catch { return; }
  const st = c.wcs?.stock;
  if (!(st?.partR > 0) || !(st.r > 0)) return;
  if (st.r < st.partR - 1e-4) fail(`stock.diameter: ${r4(2 * st.r)} in is thinner than the part, whose largest diameter is ${r4(2 * st.partR)} in: give a bar at least that big (${r4(2 * st.partR + 0.125)} in leaves 1/16 in to turn off), or leave diameter out for the part's size plus radial. Nothing was changed`);
}

/** An operation's fields from words: params by field key (numbers in inches / degrees, or expressions), picks, heights. */
async function opFields(app, type, o) {
  const fields = OP_FIELDS[type] || [];
  const params = {};
  for (const [k, v] of Object.entries(o.params || {})) {
    const f = fields.find((x) => x.key === k);
    if (!f) fail(`params.${k}: ${OP_WORDS[type]} has ${fields.filter((x) => x.kind !== 'faces' && x.kind !== 'edges').map((x) => x.key).join(', ')}`);
    if (f.kind === 'choice' && !Object.hasOwn(f.options, v)) fail(`params.${k}: one of ${Object.keys(f.options).join(', ')}`);
    if (f.kind === 'bool') params[k] = !!v;
    else if (f.kind === 'choice' || f.kind === 'text') params[k] = String(v);
    else if (typeof v === 'number') params[k] = f.kind === 'angle' ? `${v} deg` : f.kind === 'count' ? String(v) : `${v} in`;
    else params[k] = String(v);
  }
  for (const [key, kind] of [['faces', 'face'], ['edges', 'edge']]) {
    if (o[key] === undefined) continue;
    if (!fields.some((f) => f.key === key)) fail(`${key}: ${OP_WORDS[type]} takes no ${key}`);
    const items = await resolveItems(app, o[key], { accept: new Set([kind]), what: key });
    params[key] = [];
    for (const it of items) params[key].push(await app.refFor(it, app.doc.marker - 1));
    if (key === 'faces' && fields.some((f) => f.key === 'region') && !o.params?.region) params.region = 'faces';
    if (key === 'faces' && fields.some((f) => f.key === 'holes') && !o.params?.holes) params.holes = 'faces';
    if (key === 'edges' && fields.some((f) => f.key === 'geometry') && !o.params?.geometry) params.geometry = 'edges';
  }
  if (o.heights) {
    const H = {};
    for (const [k, h] of Object.entries(o.heights)) {
      if (!['clearance', 'retract', 'feed', 'top', 'bottom'].includes(k)) fail(`heights.${k}: clearance, retract, feed, top or bottom`);
      if (h.from !== undefined && !Object.hasOwn(HEIGHT_FROM, h.from) && h.from !== 'retract') fail(`heights.${k}.from: one of ${Object.keys(HEIGHT_FROM).join(', ')}`);
      H[k] = { ...(h.from ? { from: h.from } : {}), offset: typeof h.offset === 'number' ? `${h.offset} in` : String(h.offset ?? '0 in') };
    }
    params.heights = H;
  }
  const feeds = {};
  for (const k of ['rpm', 'feed', 'sfm', 'ipr']) if (o.feeds?.[k] !== undefined) feeds[k] = Number(o.feeds[k]);
  if (o.coolant !== undefined && !Object.hasOwn(COOLANTS, o.coolant)) fail(`coolant: one of ${Object.keys(COOLANTS).join(', ')}`);
  return { params, feeds };
}

/**
 * The operation as it would be kept, its numbers worked out before anything changes (0.121): a number out of its range
 * or past the machine's limits is refused in the dialog's words, nothing is added.
 */
function checkNumbers(app, setup, type, op, toolId) {
  const tool = pickTool(app, type, toolId);
  if (!tool) fail('No tool in the library fits: add one (Tool Library)');
  try { opNumbers({ ...op, type }, setup, tool, machineOf(setup.machine, setup.kind), app.prefs, (t, k) => app.doc.evalExpr(t, k)); } catch (e) { fail(e.message); }
}

function opState(app, s, o) {
  const w = app.camWs;
  const st = w?.statusOf(o) || { s: 'none', words: '' };
  const r = w?.paths.get(o.id)?.result;
  const t = docTool(app.doc.data, o.tool);
  return {
    name: o.name, type: o.type, type_words: OP_WORDS[o.type], tool: t ? { id: t.id, number: t.number, words: toolWords(t) } : null, suppressed: !!o.suppressed, coolant: o.coolant,
    status: st.s, status_words: st.words, ...(r ? { time_s: r1(r.stats?.time || 0), moves: r.moves.length, warnings: r.warnings } : {}),
    params: Object.fromEntries(Object.entries(o.params || {}).filter(([k]) => k !== 'faces' && k !== 'edges').map(([k, v]) => [k, v])),
    ...(o.params?.faces?.length ? { faces: o.params.faces.length } : {}), ...(o.params?.edges?.length ? { edges: o.params.edges.length } : {}),
    feeds: o.feeds || {},
  };
}

export async function camTool(api, o = {}) {
  const app = api.app;
  const action = o.action || 'state';
  if (!CAM_ACTIONS.includes(action)) fail(`action: one of ${CAM_ACTIONS.join(', ')}`);
  // reading leaves the person where they are; anything else waits for an open dialog or sketch to be finished first
  if (['state', 'fields', 'tools'].includes(action)) await api.settle();
  else await api.prepare({ design: false });
  if (action === 'open') { await app.setWorkspace(CAM); return { workspace: CAM }; }
  if (action === 'close') { if (app.workspace === CAM) await app.setWorkspace('design'); return { workspace: app.workspace }; }
  if (action === 'fields') {
    const type = o.type;
    if (!OP_TYPES.includes(type)) fail(`type: one of ${OP_TYPES.join(', ')}`);
    return { type, words: OP_WORDS[type], tools: OP_TOOLS[type], fields: (OP_FIELDS[type] || []).map((f) => ({ key: f.key, label: f.label, kind: f.kind, ...(f.options ? { options: f.options } : {}), default: f.def(null), ...(f.tip ? { tip: f.tip } : {}) })), heights: isTurnOp(type) ? null : { from: Object.keys(HEIGHT_FROM) } };
  }
  if (action === 'state') {
    const out = { workspace: app.workspace, setups: [] };
    for (const s of setupsOf(app.doc.data)) {
      let stock = null;
      try { const c = await setupContext(app, s, { grid: false }); const b = c.wcs.stock.box; stock = s.kind === 'turn' ? { diameter: r4(2 * c.wcs.stock.r), length: r4(b.z1 - b.z0) } : { x: r4(b.x1 - b.x0), y: r4(b.y1 - b.y0), z: r4(b.z1 - b.z0) }; } catch (e) { stock = { error: e.message }; }
      out.setups.push({ name: s.name, kind: s.kind, machine: s.machine, post: s.post, material: s.material, program_number: s.programNumber, program_name: s.programName, wcs: s.wcs, stock_size: stock, stock: s.stock, model: s.model.map((id) => app.doc.bodyState?.(id)?.name || id), fixtures: s.fixtures.map((id) => app.doc.bodyState?.(id)?.name || id), operations: s.ops.map((op) => opState(app, s, op)) });
    }
    return out;
  }
  if (action === 'tools') {
    const kind = o.kind === 'turn' ? 'turn' : o.kind === 'mill' ? 'mill' : null;
    return { tools: libraryTools(app.prefs, kind).map((t) => ({ id: t.id, number: t.number, type: t.type, words: toolWords(t), library: t.lib === 'mine' ? 'My Tools' : 'sample', ...(t.d ? { d: t.d } : {}), ...(t.flutes ? { flutes: t.flutes } : {}), ...(t.noseR ? { nose_r: t.noseR } : {}), ...(t.width ? { width: t.width } : {}) })) };
  }
  if (action === 'save_tool') {
    const t = { ...(o.tool || {}) };
    if (!t.id) t.id = `tool${Date.now().toString(36)}`;
    const p = toolProblem(t);
    if (p) fail(`tool: ${p}`);
    const c = camPrefs(app.prefs);
    const tools = c.tools.filter((x) => x.id !== t.id);
    tools.push(t);
    app.prefs.camTools = { tools, feeds: c.feeds };
    if (o.feeds && typeof o.feeds === 'object') app.prefs.camTools.feeds[t.id] = o.feeds;
    app.savePrefs();
    return { saved: t.id, my_tools: tools.length };
  }
  if (action === 'remove_tool') {
    const c = camPrefs(app.prefs);
    if (!c.tools.some((x) => x.id === o.tool)) fail(`tool: no tool "${o.tool}" in My Tools`);
    // the open design's operations that run it keep the tool and its feeds and speeds (0.118: they fell back to the table)
    const kept = keepRemovedTools(app, [o.tool]);
    app.prefs.camTools = { tools: c.tools.filter((x) => x.id !== o.tool), feeds: Object.fromEntries(Object.entries(c.feeds).filter(([k]) => k !== o.tool)) };
    app.savePrefs();
    return { removed: o.tool, ...(kept.length ? { kept_in_operations: kept, note: 'These operations keep the tool and its feeds and speeds in this design' } : {}) };
  }
  if (app.workspace !== CAM) await app.setWorkspace(CAM);
  if (action === 'create_setup') {
    const kind = o.kind === 'turn' ? 'turn' : 'mill';
    const f = await setupFields(app, o, kind);
    if (kind === 'turn') await refuseThinBar(app, withFields(newSetup('turn', { id: 'probe' }), f));
    const s = addSetup(app, kind, f);
    try { await setupContext(app, s, { grid: false }); } catch (e) { fail(`The setup was made but cannot be worked out: ${e.message}`); }
    app.camWs.pickSetup(s.id);
    return { setup: s.name };
  }
  if (action === 'edit_setup') {
    const s = setupByRef(app, o.setup);
    const f = await setupFields(app, o, s.kind, s);
    if (s.kind === 'turn') await refuseThinBar(app, withFields(s, f));
    editSetup(app, s.id, f);
    return { setup: setupOf(app.doc.data, s.id).name };
  }
  if (action === 'delete_setup') { const s = setupByRef(app, o.setup); removeSetup(app, s.id); return { deleted: s.name }; }
  if (action === 'add_operation') {
    const type = o.type;
    if (!OP_TYPES.includes(type)) fail(`type: one of ${OP_TYPES.join(', ')}`);
    const s = setupByRef(app, o.setup);
    const { params, feeds } = await opFields(app, type, o);
    const toolId = toolRef(app, o.tool, type);
    { const probe = newOp(type, pickTool(app, type, toolId), { id: 'probe' }); checkNumbers(app, s, type, { ...probe, params: { ...probe.params, ...params }, feeds }, toolId); }
    let op;
    try { op = addOp(app, s.id, type, { tool: toolId, params, feeds, coolant: o.coolant || null, name: o.name || null }); } catch (e) { if (e instanceof AutomationError) throw e; fail(e.message); }
    let res = null;
    if (o.generate !== false) res = (await generate(app, s.id, { ops: [op.id], force: true }))[0];
    app.camWs.pickOp(op.id);
    return { operation: op.name, ...(res ? (res.error ? { error: res.error } : { time_s: r1(res.result.stats.time), moves: res.result.moves.length, warnings: res.result.warnings, ...(res.result.errors?.length ? { errors: res.result.errors } : {}), info: res.result.info }) : {}) };
  }
  if (action === 'edit_operation') {
    const { setup, op } = opByRef(app, o.operation);
    const { params, feeds } = await opFields(app, op.type, o);
    const toolId = o.tool !== undefined ? toolRef(app, o.tool, op.type) : op.tool;
    checkNumbers(app, setup, op.type, { ...op, params: { ...op.params, ...params }, feeds: { ...op.feeds, ...feeds } }, toolId);
    editOp(app, op.id, { tool: o.tool !== undefined ? toolRef(app, o.tool, op.type) : undefined, params, feeds, coolant: o.coolant || null, name: o.name || null });
    const res = (await generate(app, setup.id, { ops: [op.id], force: true }))[0];
    return { operation: opOf(app.doc.data, op.id).op.name, ...(res.error ? { error: res.error } : { time_s: r1(res.result.stats.time), moves: res.result.moves.length, warnings: res.result.warnings, ...(res.result.errors?.length ? { errors: res.result.errors } : {}) }) };
  }
  if (action === 'delete_operation') { const { op } = opByRef(app, o.operation); removeOps(app, [op.id]); return { deleted: op.name }; }
  if (action === 'suppress') { const { op } = opByRef(app, o.operation); setSuppressed(app, [op.id], o.on !== false); return { operation: op.name, suppressed: o.on !== false }; }
  if (action === 'move_operation') { const { op } = opByRef(app, o.operation); moveOp(app, op.id, Math.round(Number(o.by) || 0)); return { operation: op.name }; }
  if (action === 'generate') {
    const s = setupByRef(app, o.setup);
    const ops = o.operations ? [].concat(o.operations).map((x) => opByRef(app, x).op.id) : null;
    const res = await generate(app, s.id, { ops, force: !!o.force });
    return { setup: s.name, operations: res.map((r) => ({ name: r.op.name, ...(r.error ? { error: r.error } : { time_s: r1(r.result.stats.time), moves: r.result.moves.length, warnings: r.result.warnings, ...(r.result.errors?.length ? { errors: r.result.errors } : {}) }) })), total_time_s: r1(res.reduce((t, r) => t + (r.result?.stats?.time || 0), 0)) };
  }
  if (action === 'simulate') {
    const s = setupByRef(app, o.setup);
    const ops = o.operations ? [].concat(o.operations).map((x) => opByRef(app, x).op.id) : null;
    const items = (await programOf(app, s.id)).filter((it) => !ops || ops.includes(it.op.id));
    if (!items.length) fail('Nothing to simulate: the setup has no toolpath');
    const { ctx, sn } = await setupContext(app, s);
    const machine = machineOf(s.machine, s.kind);
    const lathe = s.kind === 'turn';
    const program = simProgram(items, { lathe });
    const tl = timeline(program, machine, { lathe });
    const eng = (lathe ? new TurnSim(ctx, machine) : new MillSim(ctx, machine, sn.place)).run(tl, program);
    const leave = o.leave ?? 0;
    const minR = cornerReach(items, lathe);
    const cmp = lathe ? compareTurn(ctx, eng, { leave, skip: items.filter((i) => i.type === 'tthread' && i.info?.zone).map((i) => i.info.zone), wall: minR }) : compareMill(ctx, eng.S, { leave, wall: minR + ctx.g.res, Sg: eng.Sg });
    if (o.show) await app.camWs.simulate(s.id, ops);
    return {
      setup: s.name, cycle_time_s: r1(tl.duration), operations: items.map((i) => ({ name: i.name, time_s: r1(i.stats?.time || 0) })),
      collisions: eng.events.map((e) => ({ kind: e.kind, operation: items[e.op]?.name, at: e.at, t_s: r1(e.t), text: e.text })),
      stock_left: lathe ? { samples: cmp.samples, within_pct: r1((cmp.within / Math.max(1, cmp.samples)) * 100), away_from_shoulders_pct: r1((cmp.withinAway / Math.max(1, cmp.samplesAway)) * 100), max_over: r4(cmp.maxOver), max_under: r4(cmp.maxUnder), parted: cmp.parted !== null, tol: cmp.tol }
        : { samples: cmp.samples, within_pct: r1((cmp.within / Math.max(1, cmp.samples)) * 100), away_from_walls_pct: r1((cmp.withinAway / Math.max(1, cmp.samplesAway)) * 100), max_over: r4(cmp.maxOver), max_over_away_from_walls: r4(cmp.maxOverAway), max_gouge: r4(cmp.maxGouge), tol: cmp.tol, leave },
    };
  }
  if (action === 'post') {
    const s = setupByRef(app, o.setup);
    if (o.post !== undefined && !POSTS.some((p) => p.id === o.post)) fail(`post: one of ${POSTS.map((p) => p.id).join(', ')}`);
    if (o.units !== undefined && o.units !== 'in') fail('units: the programs are written in inches (G20)');
    const opts = { post: o.post || null, units: 'in', programNumber: o.program_number ?? null, name: o.program_name ?? null };
    if (o.path) {
      const pp = POSTS.find((p) => p.id === (o.post || s.post));
      const path = checkPath(o.path, [...new Set([`.${pp?.ext || 'nc'}`, '.nc', '.ngc', '.tap', '.txt'])]);
      let r;
      try { r = await writeProgram(app, s.id, { ...opts, path, overwrite: !!o.overwrite, withErrors: !!o.save_with_errors }); } catch (e) {
        if (e.checkFailed) fail(`${e.message}. Not written: fix the operations, or post again with save_with_errors true`);
        if (!e.exportFailed) fail(e.message);   // a refusal in words (no post, nothing to post, GRBL and G41), not a fault
        throw e;
      }
      return { path: r.path, checks: r.check.checks, cycle_time_s: r1(r.check.time), warnings: r.warnings };
    }
    let r;
    try { r = await programText(app, s.id, opts); } catch (e) { if (e instanceof AutomationError) throw e; fail(e.message); }
    const max = Math.max(1000, Math.min(400000, Number(o.max_chars) || 60000));
    return { post: r.post.id, lines: r.text.split('\n').length - 1, text: r.text.length > max ? `${r.text.slice(0, max)}\n(… ${r.text.length - max} more characters)` : r.text, checks: r.check.checks, cycle_time_s: r1(r.check.time), warnings: r.warnings };
  }
  if (action === 'setup_sheet') {
    const s = setupByRef(app, o.setup);
    const path = checkPath(o.path, ['.pdf']);
    const job = await setupSheetJob(app, s.id);
    return { path: await printJob(job, { path, overwrite: !!o.overwrite }) };
  }
  fail(`action "${action}" is not handled`);
}
