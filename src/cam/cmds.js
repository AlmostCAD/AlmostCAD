// The MANUFACTURE workspace's dialogs, written the way CUT's are (src/cut/cmds.js): FeatureCommand dialogs with no
// timeline step; what they keep is the design's machining data (doc.data.cam), one undo step (app.editState). The
// Tool Library changes the shop's own tools (a setting, not an undo step).
//   Setup / Turning Setup     the machine, the WCS, the stock, the model and fixtures, the program, previewed live
//   every operation           TOOL, GEOMETRY, HEIGHTS, PASSES and LINKING (the fields in src/cam/doc.js OP_FIELDS); the
//                             toolpath worked out in the worker and drawn while the dialog is open
//   Tool Library              the sample library and My Tools: sizes, holders, feeds and speeds per material
//   Post Process              the post, the program number and name, the units; the program checked before it is written
import { FeatureCommand, inputError, restorePicks, storedRef } from '../commands/feature.js';
import { h, toast, ask } from '../ui/dom.js';
import { uid } from '../core/events.js';
import { OP_FIELDS, OP_TOOLS, OP_WORDS, HEIGHT_FROM, COOLANTS, MACHINES, machineOf, setupOf, opOf, docTool, defaultHeights, isTurnOp, newOp, opNumbers, setupNumbers, MATERIALS, fieldProblem, feedProblem } from './doc.js';
import { libraryTools, toolById, toolWords, feedsFor, TYPE_WORDS, MILL_TYPES, TURN_TYPES, camPrefs, toolProblem, normTool, isTurnType, TOOLS } from './tools.js';
import { addSetup, editSetup, addOp, editOp, pickTool, setupContext, modelBodies, writeProgram, programText, previewPath, keepRemovedTools } from './actions.js';
import { wcsOf, AXIS_WORDS, BOX_LEVELS, BOX_SPOTS, TURN_ORIGINS } from './model.js';
import { POSTS } from './post.js';
import { clockWords } from './sheet.js';

const wsOf = (app) => app.camWs;
const opts = (o) => Object.entries(o).map(([value, label]) => ({ value, label }));
const BODY = new Set(['body']);
const FACE = new Set(['face']);
const EDGE = new Set(['edge']);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** The base of MANUFACTURE's dialogs: no timeline step; picks show as DESIGN shows them. */
class CamDialog extends FeatureCommand {
  constructor(app, def) { super(app, def, null); }
  async cancel() { this.cleanup(); }
  cleanup() {
    const w = wsOf(this.app);
    if (w && (w.preview || w.previewSetup)) { w.preview = null; w.previewSetup = null; w.refresh(); }
    super.cleanup();
  }
}

// ------------------------------------------------------------------ Setup
export class SetupCmd extends CamDialog {
  get editItem() { const id = this.args?.setup; return id ? setupOf(this.app.doc.data, id) : null; }
  get kind() { return this.editItem?.kind || this.def.kind || 'mill'; }
  get title() { return this.editItem ? 'EDIT SETUP' : this.kind === 'turn' ? 'TURNING SETUP' : 'SETUP'; }
  async build(d) {
    const s = this.editItem;
    const turn = this.kind === 'turn';
    const machines = turn ? MACHINES.lathes : MACHINES.mills;
    d.group('MACHINE');
    this.name = d.text('name', 'Name', s?.name || '', { placeholder: 'Setup1' });
    this.machine = d.dropdown('machine', 'Machine', machines.map((m) => ({ value: m.id, label: m.name })), s?.machine || machines[0].id);
    this.post = d.dropdown('post', 'Post', POSTS.filter((p) => p.kind === (turn ? 'turn' : 'mill')).map((p) => ({ value: p.id, label: p.name })), s?.post || machineOf(this.machine.value, this.kind).post);
    this.machine.onChange = () => { this.post.value = machineOf(this.machine.value, this.kind).post; this.machineInfo(); };
    this.mInfo = d.info('');
    this.material = d.dropdown('material', 'Material', MATERIALS.map((m) => ({ value: m.id, label: m.name })), s?.material || 'aluminum');
    d.endGroup();
    d.group('WORK COORDINATE SYSTEM');
    const w = s?.wcs || {};
    this.zAxis = d.dropdown('zAxis', turn ? 'Spindle Axis' : 'Tool Axis (Z)', opts(AXIS_WORDS), w.zAxis || '+Z');
    if (turn) this.origin = d.dropdown('origin', 'Origin', opts(TURN_ORIGINS), w.origin || 'model-front');
    else {
      this.origin = d.dropdown('origin', 'Origin', [{ value: 'stock', label: 'Stock box point' }, { value: 'model', label: 'Model box point' }], w.origin || 'stock');
      this.level = d.dropdown('level', 'Box Level', opts(BOX_LEVELS), w.level || 'top');
      this.spot = d.dropdown('spot', 'Box Point', opts(BOX_SPOTS), w.spot || 'front-left');
      this.flipX = d.check('flipX', 'Flip X Axis', !!w.flipX);
    }
    this.offset = d.dropdown('offset', 'Work Offset', [54, 55, 56, 57, 58, 59].map((v) => ({ value: String(v), label: `G${v}` })), String(w.offset || 54));
    d.endGroup();
    d.group('MODEL');
    this.model = d.selection('model', 'Model', { filter: BODY, multi: true, min: 0, prompt: 'Select the bodies to machine (none: every body)', describe: (it) => plural(it.length, 'body').replace('bodys', 'bodies') });
    this.fixtures = d.selection('fixtures', 'Fixtures', { filter: BODY, multi: true, min: 0, prompt: 'Select the vise jaws, clamps or fixtures to miss', describe: (it) => plural(it.length, 'body').replace('bodys', 'bodies') });
    d.endGroup();
    d.group('STOCK');
    const st = s?.stock || {};
    if (turn) {
      this.diameter = d.text('diameter', 'Bar Diameter', st.diameter || '', { placeholder: 'From the model' });
      this.radial = d.value('radial', 'Radial Offset', { kind: 'length', expr: st.radial || '0.0625 in' });
      this.front = d.value('front', 'Front Offset', { kind: 'length', expr: st.front || '0.05 in' });
      this.back = d.value('back', 'Back Offset (Grip)', { kind: 'length', expr: st.back || '1.5 in' });
    } else {
      this.mode = d.dropdown('mode', 'Mode', [{ value: 'box', label: 'Relative size box' }, { value: 'cylinder', label: 'Relative size cylinder' }, { value: 'body', label: 'From a body' }], st.mode || 'box');
      this.side = d.value('side', 'Side Offset', { kind: 'length', expr: st.side || '0.0625 in' });
      this.top = d.value('top', 'Top Offset', { kind: 'length', expr: st.top || '0.05 in' });
      this.bottom = d.value('bottom', 'Bottom Offset', { kind: 'length', expr: st.bottom || '0 in' });
      this.radial = d.value('radial', 'Radial Offset', { kind: 'length', expr: st.radial || '0.0625 in' });
      this.stockBody = d.selection('stockBody', 'Stock Body', { filter: BODY, multi: false, min: 1, prompt: 'Select the body the stock is' });
      const showMode = () => {
        const m = this.mode.value;
        d.show('side', m === 'box'); d.show('top', m !== 'body'); d.show('bottom', m !== 'body'); d.show('radial', m === 'cylinder'); d.show('stockBody', m === 'body');
        if (m === 'body') d.activateSelection(this.stockBody);
        else if (d.activeSel === this.stockBody) d.activateSelection(this.model);
      };
      this.mode.onChange = showMode;
      showMode();
      d.endGroup();
      d.group('MACHINE PLACEMENT', { collapsed: true });
      this.px = d.value('px', 'WCS at Machine X', { kind: 'length', expr: `${s?.place?.x ?? machineOf(this.machine.value).home?.x ?? 0} in` });
      this.py = d.value('py', 'WCS at Machine Y', { kind: 'length', expr: `${s?.place?.y ?? machineOf(this.machine.value).home?.y ?? 0} in` });
      this.pz = d.value('pz', 'WCS Above the Table', { kind: 'length', expr: s?.place?.zTable || '2 in' });
    }
    d.endGroup();
    d.group('PROGRAM');
    this.number = d.value('number', 'Program Number', { kind: 'count', expr: String(s?.programNumber ?? (turn ? 2001 : 1001)) });
    this.comment = d.text('comment', 'Program Name', s?.programName || '', { placeholder: 'The design and setup name' });
    d.endGroup();
    this.status = d.info('');
    this.machineInfo();
    if (s) {
      this.model.set((s.model || []).map((id) => ({ kind: 'body', bodyId: id })));
      this.fixtures.set((s.fixtures || []).map((id) => ({ kind: 'body', bodyId: id })));
      if (s.stock?.body && this.stockBody) this.stockBody.set([{ kind: 'body', bodyId: s.stock.body }]);
    }
  }
  machineInfo() {
    const m = machineOf(this.machine.value, this.kind);
    this.mInfo.textContent = this.kind === 'turn' ? `X ${m.travel.x}" (radius), Z ${m.travel.z}", ${m.maxRpm} rpm, ${m.stations} stations` : `Travel ${m.travel.x}" x ${m.travel.y}" x ${m.travel.z}", ${m.maxRpm} rpm, ${m.pockets ? `${m.pockets} tools` : 'tools changed by hand'}`;
  }
  takesBodies() { return true; }
  fields() {
    const turn = this.kind === 'turn';
    const f = {
      name: this.name.value.trim() || undefined, machine: this.machine.value, post: this.post.value, material: this.material.value,
      programNumber: Math.round(this.number.value), programName: this.comment.value.trim(),
      wcs: turn ? { zAxis: this.zAxis.value, origin: this.origin.value, offset: Number(this.offset.value) } : { zAxis: this.zAxis.value, origin: this.origin.value, level: this.level.value, spot: this.spot.value, flipX: this.flipX.value, offset: Number(this.offset.value) },
      model: this.model.items.map((i) => i.bodyId), fixtures: this.fixtures.items.map((i) => i.bodyId),
    };
    if (turn) f.stock = { mode: 'cylinder', diameter: this.diameter.value.trim(), radial: this.radial.expr, front: this.front.expr, back: this.back.expr };
    else {
      f.stock = { mode: this.mode.value, side: this.side.expr, top: this.top.expr, bottom: this.bottom.expr, radial: this.radial.expr, body: this.mode.value === 'body' ? this.stockBody.items[0]?.bodyId || null : null };
      f.place = { x: this.px.value, y: this.py.value, zTable: this.pz.expr };
    }
    return f;
  }
  problem() {
    if (this.kind !== 'turn' && this.mode?.value === 'body' && !this.stockBody?.items.length) return 'Select the body the stock is';
    if (!(this.number?.value >= 1 && this.number.value <= 9999)) return 'Program number: 1 to 9999';
    return null;
  }
  async changed() {
    if (!this.dlg) return;
    this.dlg.message(this.problem() || '');
    const tok = (this._tok = (this._tok || 0) + 1);
    const w = wsOf(this.app);
    try {
      const f = this.fields();
      const base = this.editItem || { kind: this.kind, ops: [], wcs: {}, stock: {}, place: {} };
      const probe = setupNumbers({ ...base, ...f, wcs: { ...base.wcs, ...f.wcs }, stock: { ...base.stock, ...f.stock }, place: { ...base.place, ...(f.place || {}) } }, (t, k) => this.app.doc.evalExpr(t, k));
      const bodies = await modelBodies(this.app);
      if (tok !== this._tok) return;
      const wc = wcsOf(probe, bodies);
      w.previewSetup = { wcs: wc };
      const b = wc.stock.box;
      let jawWords = '';
      if (this.kind === 'turn') {
        // the chuck's jaws hold the bar behind the part, as much of it as they are long (0.121): said here, and a warning
        // when they hold all of it - the passes that run past the part's back and the part off reach them
        const ch = machineOf(probe.machine || base.machine, 'turn').chuck;
        const back = wc.box.z0 - b.z0;
        if (ch) {
          const grip = Math.min(ch.jawLength || 1, back);
          jawWords = ` · the jaws hold ${this.app.fmtLen(grip)}`;
          if (back - grip < 0.25) this.dlg.message(`The chuck's jaws hold all ${this.app.fmtLen(back)} of bar behind the part: a part off and the passes past its back run into them. Make Back Offset (Grip) at least ${this.app.fmtLen((ch.jawLength || 1) + 0.25)}`, 'warn');
        }
      }
      this.status.textContent = this.kind === 'turn' ? `Bar ${this.app.fmtLen(2 * wc.stock.r)} x ${this.app.fmtLen(b.z1 - b.z0)} · part ${this.app.fmtLen(wc.box.z1 - wc.box.z0)} long${jawWords}` : `Stock ${this.app.fmtLen(b.x1 - b.x0)} x ${this.app.fmtLen(b.y1 - b.y0)} x ${this.app.fmtLen(b.z1 - b.z0)}`;
      if (this.editItem) w.current = this.editItem.id;
      w.refresh();
    } catch (e) { if (tok === this._tok) { this.status.textContent = ''; this.dlg.message(e.message, 'warn'); } }
  }
  async commit() {
    const p = this.problem();
    if (p) throw inputError(p);
    const f = this.fields();
    const app = this.app;
    try {
      const probe = setupNumbers({ kind: this.kind, ...f, place: f.place || {} }, (t, k) => app.doc.evalExpr(t, k));
      wcsOf(probe, await modelBodies(app));
    } catch (e) { throw inputError(e.message); }
    if (this.editItem) editSetup(app, this.editItem.id, f);
    else { const s = addSetup(app, this.kind, f); wsOf(app).pickSetup(s.id); }
    this.cleanup();
  }
}

// ------------------------------------------------------------------ the operations
export class OpCmd extends CamDialog {
  get editHit() { const id = this.args?.op; return id ? opOf(this.app.doc.data, id) : null; }
  get type() { return this.editHit?.op.type || this.def.opType; }
  get title() { return this.editHit ? `EDIT ${OP_WORDS[this.type].toUpperCase()}` : OP_WORDS[this.type].toUpperCase(); }
  async start() {
    const app = this.app;
    const w = wsOf(app);
    // the setup it goes in: the one picked, else a new one of its kind made first
    const turn = isTurnOp(this.type);
    if (!this.editHit) {
      let s = w.setup();
      if (s && (s.kind === 'turn') !== turn) s = w.setups().find((x) => (x.kind === 'turn') === turn) || null;
      if (!s) { toast(`No ${turn ? 'turning' : 'milling'} setup yet: make one first (${turn ? 'TURNING > SETUP > Turning Setup' : 'MILLING > SETUP > Setup'})`, 'info', 5000); return; }
      this.setupId = s.id;
    } else this.setupId = this.editHit.setup.id;
    w.current = this.setupId;
    await super.start();
  }
  async build(d) {
    const app = this.app;
    const op = this.editHit?.op || null;
    const setup = setupOf(app.doc.data, this.setupId);
    const kind = isTurnOp(this.type) ? 'turn' : 'mill';
    const allowed = OP_TOOLS[this.type] || [];
    const lib = libraryTools(app.prefs, kind).filter((t) => allowed.includes(t.type));
    const own = op ? docTool(app.doc.data, op.tool) : null;
    const toolList = [...(own && !lib.some((t) => t.id === own.id) ? [{ ...own, lib: 'design' }] : []), ...lib];
    this.toolList = toolList;
    const tool0 = own || pickTool(app, this.type);
    this.tool0 = tool0;
    const params = op ? { ...op.params } : newOp(this.type, tool0, { id: 'x' }).params;
    this.params = params;
    d.group('TOOL');
    this.tool = d.dropdown('tool', 'Tool', toolList.map((t) => ({ value: t.id, label: `${toolWords(t)}${t.lib === 'mine' ? ' (My Tools)' : ''}` })), tool0?.id || '');
    this.coolant = d.dropdown('coolant', 'Coolant', opts(COOLANTS), op?.coolant || 'flood');
    const lf = feedsFor(tool0, setup.material, machineOf(setup.machine, setup.kind), app.prefs);
    if (kind === 'turn') {
      this.sfm = d.value('sfm', 'Surface Speed (SFM)', { kind: 'count', expr: String(op?.feeds?.sfm || Math.round(lf?.sfm || 500)) });
      this.ipr = d.value('ipr', 'Feed per Rev', { kind: 'count', expr: String(op?.feeds?.ipr || lf?.ipr || 0.008) });
    } else {
      this.rpm = d.value('rpm', 'Spindle Speed (rpm)', { kind: 'count', expr: String(op?.feeds?.rpm || lf?.rpm || 1000) });
      this.feed = d.value('feedrate', 'Cutting Feed (in/min)', { kind: 'count', expr: String(op?.feeds?.feed || lf?.feed || 10) });
    }
    this.libFeeds = lf;
    this.feedInfo = d.info('');
    this.tool.onChange = () => this.toolChanged();
    d.endGroup();
    // the operation's own fields by group
    this.inputs = {};
    const groups = ['GEOMETRY', 'HEIGHTS', 'PASSES', 'LINKING'];
    const fields = OP_FIELDS[this.type] || [];
    for (const g of groups) {
      const fs = fields.filter((f) => (f.group || 'PASSES') === g);
      if (!fs.length && !(g === 'HEIGHTS' && kind === 'mill')) continue;
      d.group(g);
      if (g === 'HEIGHTS' && kind === 'mill') this.heightRows(d, params.heights || defaultHeights(this.type));
      for (const f of fs) this.inputs[f.key] = this.field(d, f, params[f.key] ?? f.def(tool0));
      d.endGroup();
    }
    this.name = d.text('opname', 'Name', op?.name || '', { placeholder: OP_WORDS[this.type] });
    this.status = d.info('');
    this.visibility();
    // picked faces and edges back in their boxes
    for (const f of fields) if ((f.kind === 'faces' || f.kind === 'edges') && params[f.key]?.length) await restorePicks(this, this.inputs[f.key], params[f.key]);
    this.toolChanged(false);
  }
  heightRows(d, H) {
    const from = (id, label, v, list) => d.dropdown(id, `${label} From`, list.map((k) => ({ value: k, label: HEIGHT_FROM[k] })), v.from);
    const all = ['stockTop', 'stockBottom', 'modelTop', 'modelBottom', 'origin'];
    this.hClear = d.value('hClear', 'Clearance Above Retract', { kind: 'length', expr: H.clearance?.offset ?? '0.4 in' });
    this.hRetFrom = from('hRetFrom', 'Retract Height', H.retract || { from: 'stockTop' }, all);
    this.hRet = d.value('hRet', 'Retract Offset', { kind: 'length', expr: H.retract?.offset ?? '0.2 in' });
    this.hFeed = d.value('hFeed', 'Feed Height Above Top', { kind: 'length', expr: H.feed?.offset ?? '0.1 in' });
    this.hTopFrom = from('hTopFrom', 'Top Height', H.top || { from: 'stockTop' }, all);
    this.hTop = d.value('hTop', 'Top Offset', { kind: 'length', expr: H.top?.offset ?? '0 in' });
    this.hBotFrom = from('hBotFrom', 'Bottom Height', H.bottom || { from: 'selection' }, ['selection', ...all]);
    this.hBot = d.value('hBot', 'Bottom Offset', { kind: 'length', expr: H.bottom?.offset ?? '0 in' });
  }
  heights() {
    if (!this.hClear) return null;
    return { clearance: { from: 'retract', offset: this.hClear.expr }, retract: { from: this.hRetFrom.value, offset: this.hRet.expr }, feed: { offset: this.hFeed.expr }, top: { from: this.hTopFrom.value, offset: this.hTop.expr }, bottom: { from: this.hBotFrom.value, offset: this.hBot.expr } };
  }
  field(d, f, v) {
    if (f.kind === 'bool') return d.check(f.key, f.label, !!v);
    if (f.kind === 'choice') return d.dropdown(f.key, f.label, opts(f.options), v);
    if (f.kind === 'text') return d.text(f.key, f.label, v || '', { placeholder: f.tip?.split(';').pop().trim() || '' });
    if (f.kind === 'faces') return d.selection(f.key, f.label, { filter: FACE, multi: true, min: 0, prompt: f.prompt || 'Select faces', describe: (it) => plural(it.length, 'face') });
    if (f.kind === 'edges') return d.selection(f.key, f.label, { filter: EDGE, multi: true, min: 0, prompt: f.prompt || 'Select edges', describe: (it) => plural(it.length, 'edge') });
    // a length that may be left blank (the model's own) is a text box
    if (v === '' && f.kind === 'length') return d.text(f.key, f.label, '', { placeholder: f.tip?.replace(/^Blank: /, '') || '' });
    // a tolerance, a stock to leave and the other thousandths: their fraction hint said 0" for 0.001" (0.121) - the box
    // shows the decimal the person typed, no fraction beside it
    const small = f.kind === 'length' && (f.key === 'tolerance' || /^leave|Stock$|^tipOffset$|^breakthrough$|^firstCut$|^pastCenter$|^overrun$/.test(f.key));
    return d.value(f.key, f.label, { kind: f.kind === 'angle' ? 'angle' : f.kind === 'count' ? 'count' : 'length', expr: String(v), ...(small ? { hint: false } : {}) });
  }
  /** What each field reads now (the fields' 'when' worked out on these). */
  values() {
    const p = {};
    for (const [k, inp] of Object.entries(this.inputs)) {
      if (inp.type === 'value') p[k] = inp.expr;
      else if (inp.type === 'selection') p[k] = inp.items;
      else p[k] = inp.value;
    }
    return p;
  }
  visibility() {
    const p = this.values();
    for (const f of OP_FIELDS[this.type] || []) this.dlg.show(f.key, !f.when || f.when(p));
    // a pick box put away takes no picks: the first one shown (or none) is the active one
    const act = this.dlg.activeSel;
    if (!act || act.row?.style.display === 'none') {
      const next = [...this.dlg.inputs.values()].find((i) => i.type === 'selection' && i.row?.style.display !== 'none') || null;
      if (next !== act) this.dlg.activateSelection(next);
    }
  }
  toolChanged(refill = true) {
    const app = this.app;
    const setup = setupOf(app.doc.data, this.setupId);
    const t = this.toolList.find((x) => x.id === this.tool.value) || this.tool0;
    const lf = feedsFor(t, setup.material, machineOf(setup.machine, setup.kind), app.prefs);
    this.libFeeds = lf;
    if (refill && lf) {
      if (this.rpm) { this.rpm.setExpr(String(lf.rpm)); this.feed.setExpr(String(lf.feed)); }
      if (this.sfm) { this.sfm.setExpr(String(Math.round(lf.sfm))); this.ipr.setExpr(String(lf.ipr)); }
    }
    if (lf) this.feedInfo.textContent = isTurnType(t.type) ? `Library: ${Math.round(lf.sfm)} SFM, ${lf.ipr} in/rev${lf.css ? `, up to ${lf.maxRpm} rpm` : ''}` : `Library: ${lf.rpm} rpm, ${lf.feed} in/min${lf.chip ? ` (${lf.chip.toFixed(4)}" a tooth)` : ''}, plunge ${lf.plunge} in/min`;
  }
  /** The operation record as the dialog has it (picks as stored references). */
  async record() {
    const app = this.app;
    const p = this.values();
    for (const f of OP_FIELDS[this.type] || []) {
      if (f.kind !== 'faces' && f.kind !== 'edges') continue;
      const refs = [];
      for (const it of p[f.key] || []) refs.push(it.sig ? storedRef({ ...it, body: it.body || it.bodyId }) : await app.refFor(it, app.doc.marker - 1));
      p[f.key] = refs;
    }
    const hgt = this.heights();
    if (hgt) p.heights = hgt;
    const lf = this.libFeeds || {};
    const feeds = {};
    const differ = (inp, lib) => inp && Number.isFinite(inp.value) && Math.abs(inp.value - (lib ?? NaN)) > 1e-6;
    if (differ(this.rpm, lf.rpm)) feeds.rpm = this.rpm.value;
    if (differ(this.feed, lf.feed)) feeds.feed = this.feed.value;
    if (differ(this.sfm, Math.round(lf.sfm))) feeds.sfm = this.sfm.value;
    if (differ(this.ipr, lf.ipr)) feeds.ipr = this.ipr.value;
    return { params: p, feeds, tool: this.tool.value, coolant: this.coolant.value, name: this.name.value.trim() || null };
  }
  problem() {
    if (!this.tool?.value) return 'No tool fits: add one in the Tool Library';
    const ev = (t, k) => this.app.doc.evalExpr(t, k);
    for (const f of OP_FIELDS[this.type] || []) {
      const inp = this.inputs?.[f.key];
      if (inp?.type === 'value' && inp.row?.style.display !== 'none' && !inp.ok) return `${f.label}: not a value`;
      // the range each field keeps to (the same words the AI's tool gets)
      if (inp?.type === 'value' && inp.row?.style.display !== 'none') {
        let v = null;
        try { v = ev(String(inp.expr), f.kind === 'angle' ? 'angle' : f.kind === 'count' ? 'count' : 'length'); } catch { v = null; }
        const bad = v === null ? null : fieldProblem(f, v);
        if (bad) return bad;
      }
    }
    const setup = setupOf(this.app.doc.data, this.setupId);
    const num = (inp) => (inp && Number.isFinite(inp.value) ? inp.value : null);
    if (setup) return feedProblem({ rpm: num(this.rpm), feed: num(this.feed), sfm: num(this.sfm), ipr: num(this.ipr) }, machineOf(setup.machine, setup.kind), setup.kind === 'turn');
    return null;
  }
  async changed(id) {
    if (!this.dlg) return;
    this.visibility();
    this.dlg.message(this.problem() || '');
    clearTimeout(this._t);
    this._t = setTimeout(() => this.preview(), 350);
  }
  /** The toolpath as the dialog has it, worked out and drawn (not kept). */
  async preview() {
    const app = this.app;
    const tok = (this._ptok = (this._ptok || 0) + 1);
    if (this.problem()) return;
    try {
      const setup = setupOf(app.doc.data, this.setupId);
      const rec = await this.record();
      const op = { ...(this.editHit?.op || newOp(this.type, this.tool0, { id: 'preview' })), ...rec, params: { ...rec.params } };
      const tool = this.toolList.find((t) => t.id === rec.tool) || this.tool0;
      this.status.textContent = 'Working out the toolpath…';
      const r = await previewPath(app, setup, op, tool);
      if (tok !== this._ptok || !this.dlg) return;
      const w = wsOf(app);
      w.preview = { moves: r.moves, lathe: setup.kind === 'turn' };
      w.draw();
      this.status.textContent = `${clockWords(r.stats.time)} · ${plural(r.moves.length, 'move')}${r.warnings.length ? ` · ${r.warnings.join('. ')}` : ''}`;
      if (r.errors?.length) this.dlg.message(r.errors[0], 'error');
      else this.dlg.message(r.warnings.length && !r.moves.some((m) => m.k === 'feed' || m.k === 'cycle') ? r.warnings[0] : '', 'warn');
    } catch (e) { if (tok === this._ptok && this.dlg) { this.status.textContent = ''; this.dlg.message(e.message, 'error'); } }
  }
  async commit() {
    const p = this.problem();
    if (p) throw inputError(p);
    const app = this.app;
    const rec = await this.record();
    try {
      // the numbers must work out before the operation is kept
      const setup = setupOf(app.doc.data, this.setupId);
      const tool = this.toolList.find((t) => t.id === rec.tool) || this.tool0;
      opNumbers({ ...rec, type: this.type }, setup, tool, machineOf(setup.machine, setup.kind), app.prefs, (t, k) => app.doc.evalExpr(t, k));
    } catch (e) { throw inputError(e.message); }
    const w = wsOf(app);
    let id;
    if (this.editHit) { id = this.editHit.op.id; editOp(app, id, rec); }
    else id = addOp(app, this.setupId, this.type, rec).id;
    this.cleanup();
    w.pickOp(id);
    // its toolpath worked out at once, as the dialog showed it
    app.runCommand('cam.generate', { ops: [id], quiet: true });
  }
}

// ------------------------------------------------------------------ Tool Library
export class ToolLibraryCmd extends CamDialog {
  get title() { return 'TOOL LIBRARY'; }
  async build(d) {
    const app = this.app;
    this.mine = camPrefs(app.prefs).tools.map((t) => ({ ...t }));
    this.feeds = JSON.parse(JSON.stringify(camPrefs(app.prefs).feeds));
    this.kind = d.dropdown('kind', 'Library', [{ value: 'mill', label: 'Milling tools' }, { value: 'turn', label: 'Turning tools' }], 'mill');
    this.pick = d.dropdown('pick', 'Tool', [], '');
    const btns = h('div', { class: 'btn-row' },
      h('button', { class: 'btn small', onclick: () => this.copy() }, 'Copy to My Tools'),
      h('button', { class: 'btn small', onclick: () => this.newTool() }, 'New Tool'),
      this.delBtn = h('button', { class: 'btn small', onclick: () => this.remove() }, 'Delete'));
    d.custom(btns);
    this.where = d.info('');
    d.group('TOOL');
    this.f = {
      number: d.value('number', 'Number', { kind: 'count', expr: '1' }),
      type: d.dropdown('type', 'Type', opts(MILL_TYPES), 'flat'),
      desc: d.text('desc', 'Description', ''),
      d: d.value('d', 'Diameter', { kind: 'length', expr: '0.25 in' }),
      corner: d.value('corner', 'Corner Radius', { kind: 'length', expr: '0 in' }),
      flutes: d.value('flutes', 'Flutes', { kind: 'count', expr: '3' }),
      fluteLen: d.value('fluteLen', 'Flute Length', { kind: 'length', expr: '0.75 in' }),
      stickout: d.value('stickout', 'Stickout', { kind: 'length', expr: '1.25 in' }),
      tip: d.value('tip', 'Tip Angle', { kind: 'angle', expr: '118 deg' }),
      noseR: d.value('noseR', 'Nose Radius', { kind: 'length', expr: '0.03125 in' }),
      width: d.value('width', 'Blade Width', { kind: 'length', expr: '0.125 in' }),
      trail: d.value('trail', 'Trailing Angle', { kind: 'angle', expr: '5 deg' }),
      material: d.dropdown('tmat', 'Tool Material', [{ value: 'carbide', label: 'Carbide' }, { value: 'hss', label: 'High speed steel' }], 'carbide'),
    };
    d.endGroup();
    d.group('FEEDS AND SPEEDS');
    this.mat = d.dropdown('mat', 'Material', MATERIALS.map((m) => ({ value: m.id, label: m.name })), 'aluminum');
    this.sfm = d.value('sfm2', 'Surface Speed (SFM)', { kind: 'count', expr: '0' });
    this.chip = d.value('chip', 'Chip Load (in/tooth)', { kind: 'count', expr: '0' });
    this.feedWords = d.info('');
    d.endGroup();
    this.kind.onChange = () => { this.fillList(); this.show(); };
    this.pick.onChange = () => this.show();
    this.mat.onChange = () => this.showFeeds();
    for (const [k, inp] of Object.entries(this.f)) inp.onChange = () => this.take(k);
    this.sfm.onChange = this.chip.onChange = () => this.takeFeeds();
    this.fillList();
    this.show();
  }
  all() { return [...this.mine.map((t) => normTool(t, 'mine')), ...[...TOOLS.mill, ...TOOLS.turn].map((t) => normTool(t, 'sample'))].filter((t) => t.kind === this.kind.value); }
  current() { return this.all().find((t) => `${t.lib}:${t.id}` === this.pick.value) || null; }
  fillList(select = null) {
    const list = this.all();
    const o = list.map((t) => ({ value: `${t.lib}:${t.id}`, label: `${toolWords(t)}${t.lib === 'mine' ? ' (My Tools)' : ''}` }));
    this.pick.el.replaceChildren(...o.map((x) => h('option', { value: x.value }, x.label)));
    this.pick.options = o;
    this.pick.value = select || o[0]?.value || '';
  }
  show() {
    const t = this.current();
    const mine = t?.lib === 'mine';
    this.delBtn.disabled = !mine;
    this.where.textContent = !t ? '' : mine ? 'My Tools: kept on this PC, changes saved with OK.' : 'The sample library: copy a tool to My Tools to change it.';
    const turn = this.kind.value === 'turn';
    this.f.type.el.replaceChildren(...opts(turn ? TURN_TYPES : MILL_TYPES).map((x) => h('option', { value: x.value }, x.label)));
    if (!t) return;
    this._filling = true;
    this.f.number.expr = String(t.number);
    this.f.type.value = t.type;
    this.f.desc.value = t.desc || '';
    for (const k of ['d', 'corner', 'fluteLen', 'stickout', 'noseR', 'width']) this.f[k].expr = `${t[k] ?? 0} in`;
    this.f.flutes.expr = String(t.flutes ?? 0);
    this.f.tip.expr = `${t.tip ?? 118} deg`;
    this.f.trail.expr = `${t.trail ?? 5} deg`;
    this.f.material.value = t.material || 'carbide';
    for (const inp of Object.values(this.f)) { if (inp.el) inp.el.disabled = !mine; }
    const showOf = { d: !turn || t.type === 'ldrill', corner: !turn, flutes: !turn, fluteLen: !turn, stickout: !turn, tip: !turn ? ['drill', 'spot', 'chamfer', 'threadmill'].includes(t.type) : ['ldrill', 'lthread'].includes(t.type), noseR: turn, width: turn && ['groove', 'part'].includes(t.type), trail: turn && ['turn', 'finish'].includes(t.type) };
    for (const [k, v] of Object.entries(showOf)) this.dlg.show(k, v);
    this._filling = false;
    this.showFeeds();
  }
  showFeeds() {
    const t = this.current();
    if (!t) return;
    const lf = feedsFor(t, this.mat.value, null, { camTools: { tools: this.mine, feeds: this.feeds } });
    this._filling = true;
    this.sfm.expr = String(Math.round(lf.sfm || 0));
    this.chip.expr = String(lf.chip ?? lf.ipr ?? 0);
    this._filling = false;
    const mine = t.lib === 'mine';
    this.sfm.el.disabled = this.chip.el.disabled = !mine;
    this.feedWords.textContent = isTurnType(t.type) ? `${lf.css ? 'Constant surface speed' : `${lf.rpm} rpm`}, ${lf.ipr} in/rev` : `${lf.rpm} rpm, ${lf.feed} in/min on a machine with no limits${lf.own ? ' (My Tools numbers)' : ''}`;
    this.dlg.show('chip', true);
  }
  take(k) {
    if (this._filling) return;
    const t = this.current();
    if (!t || t.lib !== 'mine') return;
    const rec = this.mine.find((x) => x.id === t.id);
    const inp = this.f[k];
    if (k === 'type' || k === 'material') rec[k] = inp.value;
    else if (k === 'desc') rec.desc = inp.value;
    else if (k === 'number' || k === 'flutes') rec[k] = Math.round(inp.value);
    else rec[k] = inp.value;
    if (k === 'type') this.show();
  }
  takeFeeds() {
    if (this._filling) return;
    const t = this.current();
    if (!t || t.lib !== 'mine') return;
    const m = this.mat.value;
    const row = ((this.feeds[t.id] ||= {})[m] ||= {});
    if (Number.isFinite(this.sfm.value) && this.sfm.value > 0) row.sfm = this.sfm.value;
    if (Number.isFinite(this.chip.value) && this.chip.value > 0) row[isTurnType(t.type) ? 'ipr' : 'chip'] = this.chip.value;
    this.showFeeds();
  }
  copy() {
    const t = this.current();
    if (!t) return;
    const { lib, kind, ...rest } = t;
    const holderKey = Object.entries(TOOLS.holders).find(([, v]) => v.d === t.holder?.d && v.len === t.holder?.len)?.[0];
    const id = uid('tool');
    const used = new Set(this.mine.map((x) => x.number));
    let n = t.number; while (used.has(n)) n++;
    this.mine.push({ ...rest, id, number: n, desc: `${t.desc || TYPE_WORDS[t.type]}`, holder: holderKey || rest.holder });
    this.fillList(`mine:${id}`);
    this.show();
  }
  newTool() {
    const turn = this.kind.value === 'turn';
    const id = uid('tool');
    const used = new Set(this.mine.map((x) => x.number));
    let n = 1; while (used.has(n)) n++;
    this.mine.push(turn ? { id, number: n, type: 'turn', desc: 'Turning tool', noseR: 0.03125, kappa: 95, trail: 5, material: 'carbide' } : { id, number: n, type: 'flat', desc: 'Flat end mill', d: 0.25, flutes: 3, fluteLen: 0.75, len: 2.5, stickout: 1.25, corner: 0, material: 'carbide', holder: 'collet' });
    this.fillList(`mine:${id}`);
    this.show();
  }
  remove() {
    const t = this.current();
    if (!t || t.lib !== 'mine') return;
    this.mine = this.mine.filter((x) => x.id !== t.id);
    delete this.feeds[t.id];
    this.fillList();
    this.show();
  }
  problem() {
    for (const t of this.mine) { const p = toolProblem(t); if (p) return `${t.desc || `T${t.number}`}: ${p}`; }
    return null;
  }
  async commit() {
    const p = this.problem();
    if (p) throw inputError(p);
    // tools taken out: the open design's operations that run them keep them and their feeds and speeds (0.118)
    const gone = camPrefs(this.app.prefs).tools.filter((t) => !this.mine.some((x) => x.id === t.id)).map((t) => t.id);
    const kept = gone.length ? keepRemovedTools(this.app, gone) : [];
    this.app.prefs.camTools = { tools: this.mine, feeds: this.feeds };
    this.app.savePrefs();
    this.cleanup();
    toast(`My Tools saved: ${plural(this.mine.length, 'tool')}${kept.length ? `. ${kept.join(', ')} ${kept.length === 1 ? 'keeps its' : 'keep their'} tool and feeds in this design` : ''}`, 'ok', kept.length ? 5000 : 2500);
  }
}

// ------------------------------------------------------------------ Post Process
export class PostCmd extends CamDialog {
  get title() { return 'POST PROCESS'; }
  async start() {
    const w = wsOf(this.app);
    if (!w.setups().length) { toast('No setup to post: make a setup and its operations first', 'info', 4000); return; }
    await super.start();
  }
  async build(d) {
    const w = wsOf(this.app);
    const s0 = setupOf(this.app.doc.data, this.args?.setup) || w.setup();
    this.setup = d.dropdown('setup', 'Setup', w.setups().map((s) => ({ value: s.id, label: s.name })), s0.id);
    this.post = d.dropdown('post', 'Post', [], s0.post);
    this.number = d.value('number', 'Program Number', { kind: 'count', expr: String(s0.programNumber) });
    this.name = d.text('pname', 'Program Name', s0.programName || '', { placeholder: `${this.app.doc.name} ${s0.name}` });
    this.status = d.info('');
    this.setup.onChange = () => this.fillPosts();
    this.fillPosts();
  }
  fillPosts() {
    const s = setupOf(this.app.doc.data, this.setup.value);
    const list = POSTS.filter((p) => p.kind === s.kind).map((p) => ({ value: p.id, label: p.name }));
    this.post.el.replaceChildren(...list.map((x) => h('option', { value: x.value }, x.label)));
    this.post.value = s.post;
    this.number.setExpr(String(s.programNumber));
    this.name.el.placeholder = `${this.app.doc.name} ${s.name}`;
    this.name.value = s.programName || '';
  }
  problem() { return this.number && !(this.number.value >= 1 && this.number.value <= 9999) ? 'Program number: 1 to 9999' : null; }
  async changed() { if (this.dlg) this.dlg.message(this.problem() || ''); }
  async commit() {
    const p = this.problem();
    if (p) throw inputError(p);
    const app = this.app;
    const s = setupOf(app.doc.data, this.setup.value);
    this.status.textContent = 'Generating and checking the program…';
    let r;
    const opts = { post: this.post.value, programNumber: Math.round(this.number.value), name: this.name.value.trim() || null };
    try {
      r = await writeProgram(app, s.id, opts);
    } catch (e) {
      this.status.textContent = '';
      if (e.exportFailed) { toast(`Export failed: ${e.message}`, 'error', 6000); return; }
      if (!e.checkFailed) throw inputError(e.message);
      // the check found errors: saved only when the person says so
      const k = await ask('Save the program anyway?', `${e.message}. A program that cuts into the part, rapids into the stock or runs into the holder breaks a tool or scraps the part on the machine.`, [{ key: 'save', label: 'Save Anyway' }, { key: 'cancel', label: 'Cancel', primary: true }]);
      if (k !== 'save') { wsOf(app).lastCheck = { setup: s.id, check: e.check, path: null }; throw inputError(e.message); }
      try { r = await writeProgram(app, s.id, { ...opts, withErrors: true }); } catch (e2) { if (e2.exportFailed) { toast(`Export failed: ${e2.message}`, 'error', 6000); return; } throw inputError(e2.message); }
    }
    this.cleanup();
    if (!r.path) return;
    const errs = r.check.checks.filter((c) => c.sev === 'error');
    const warns = r.check.checks.filter((c) => c.sev === 'warn');
    if (errs.length) toast(`Program saved: ${r.path}. The check found ${plural(errs.length, 'problem')}: ${errs[0].text}`, 'warn', 9000);
    else toast(`Program saved: ${r.path}${warns.length ? ` (${plural(warns.length, 'note')}: ${warns[0].text})` : ''}`, 'ok', 5000);
    wsOf(app).lastCheck = { setup: s.id, check: r.check, path: r.path };
  }
}
export { programText };
