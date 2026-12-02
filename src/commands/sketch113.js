// --- 0.113.0 c113s: the SKETCH tab's new commands ---
// CREATE: Ellipse, Elliptical Arc, Conic Curve, Control Point Spline, Midpoint Line, Text; MODIFY: Explode Text;
// CONSTRAINTS: AutoConstrain, Under-Constrained List; the Sketch Palette's AutoConstrain on Finish (finishAuto).
// Text and AutoConstrain are dialogs that work in the sketch like Move/Copy: the preview is the sketch itself, OK is one
// undo step in the sketch, Cancel / Esc puts it back as it was.
import { CommandDialog } from '../ui/dialog.js';
import { h, toast } from '../ui/dom.js';
import { Tool, exprFor } from '../sketch/tools.js';
import { EllipseTool, EllipseArcTool, ConicTool, ControlSplineTool, MidpointLineTool } from '../sketch/tools2.js';
import { makeText, updateText, textOptions, explodeText, TEXT_DEFAULTS } from '../sketch/textmake.js';
import { fontChoices, fontFor, BUILTIN_FONT } from '../sketch/fonts.js';
import { textFiller } from '../sketch/textfields.js'; // 0.114.0: {Name} fields
import { planAutoConstrain, applyAutoPlan, AUTO_KINDS, AUTO_DEFAULTS } from '../sketch/autoconstrain.js';
import { UnderPanel } from '../sketch/underpanel.js';

const sketchOnly = (app) => app.mode === 'sketch';
const tool = (Cls) => (app) => { app.sketch.setTool(new Cls(app.sketch)); };

// ======================================================================== Text
const TYPES = [{ value: 'single', label: 'Single Line' }, { value: 'multi', label: 'Multi-Line' }];
const ALIGN = [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' }];
const VALIGN = [{ value: 'top', label: 'Top' }, { value: 'middle', label: 'Middle' }, { value: 'bottom', label: 'Bottom' }];

export class TextCmd {
  constructor(app, editId = null) {
    this.app = app;
    this.ed = app.sketch;
    this.sk = this.ed.sk;
    this.id = 'sk.text';
    this.editId = editId;
    this.inSketch = true;
    this.at = null;       // the first corner / the start of the text (sketch u, v)
    this.corner2 = null;  // the opposite corner (multi-line)
    this.atPoint = null;  // a sketch point the start landed on
    this.cursor = null;
    this.font = null;
    this.problem = null;
  }

  get hint() {
    if (this.editId) return 'Change the text, then OK';
    if (!this.at) return this.type?.value === 'multi' ? 'Click the first corner of the text frame' : 'Click where the text starts';
    if (this.type?.value === 'multi' && !this.corner2) return 'Click the opposite corner of the text frame';
    return 'Change the text, then OK';
  }

  async start() {
    const app = this.app, ed = this.ed;
    ed.setTool(null);
    this.snap = ed._snap();
    const o = this.editId ? textOptions(this.sk, this.editId) : { ...TEXT_DEFAULTS, ...(app.prefs.sketchText || {}) };
    if (this.editId && !o) { toast('That text is gone', 'warn'); return; }
    let families = [BUILTIN_FONT];
    try { families = await fontChoices(); } catch { /* the carried font only */ }
    if (!families.includes(o.family)) families.push(o.family);
    const d = this.dlg = new CommandDialog(app, { title: 'TEXT', icon: 'sketch-text', onOK: () => this.commit(), onCancel: () => this.cancel() });
    this.type = d.seg('type', 'Type', TYPES, o.mode);
    this.ta = h('textarea', { class: 'inp sk-text-box', rows: 3, spellcheck: 'false', 'aria-label': 'Text' });
    this.ta.value = o.text;
    this.ta.addEventListener('input', () => this.changed('text'));
    this.ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      // Enter makes a new line in a multi-line text; Ctrl+Enter (or Enter in a single line) is OK
      if (e.key === 'Enter' && (e.ctrlKey || this.type.value !== 'multi')) { e.preventDefault(); if (this.dlg.allValid()) this.dlg.ok(); }
      if (e.key === 'Escape') { e.preventDefault(); this.dlg.cancel(); }
    });
    this.taRow = d.custom(this.ta, 'Text');
    this.fontIn = d.dropdown('font', 'Font', families.map((f) => ({ value: f, label: f })), o.family);
    this.bold = d.check('bold', 'Bold', !!o.bold);
    this.italic = d.check('italic', 'Italic', !!o.italic);
    this.height = d.value('height', 'Height', { kind: 'length', expr: this.editId && this.sk.ents[this.editId]?.hp ? (app.doc.param(this.sk.ents[this.editId].hp)?.expr || app.fmtLen(o.height)) : app.fmtLen(o.height) });
    this.spacing = d.value('spacing', 'Character Spacing', { kind: 'scalar', expr: String(o.spacing || 0) });
    this.angle = d.value('angle', 'Angle', { kind: 'angle', expr: `${+(+o.angle || 0).toFixed(4)} deg` });
    this.align = d.seg('align', 'Horizontal Alignment', ALIGN, o.align);
    this.valign = d.seg('valign', 'Vertical Alignment', VALIGN, o.valign);
    this.fit = d.check('fit', 'Fit to Frame', o.fit !== false);
    this.note = d.info('');
    d.blocked = () => this.problem;
    d.onChange((id) => this.changed(id));
    if (this.editId) this.placed = true;
    app.setCommand(this);
    this.layout();
    await this.loadFont();
    setTimeout(() => { this.ta.focus(); this.ta.select(); }, 0);
  }

  layout() {
    const multi = this.type.value === 'multi';
    for (const id of ['align', 'valign', 'fit']) this.dlg.show(id, multi);
    this.taRow.querySelector('textarea').rows = multi ? 4 : 1;
    this.note.textContent = multi
      ? 'Enter starts a new line. Character Spacing is a percent of the height. The text sits in its frame; Fit to Frame makes it smaller when it does not fit. {Name} shows parameter Name\'s value.'
      : 'Character Spacing is a percent of the height. The text sits on the bottom of its frame, which fits the letters. {Name} shows parameter Name\'s value.';
    this.app.updateHint();
  }

  async loadFont() {
    const want = `${this.fontIn.value}|${this.bold.value}|${this.italic.value}`;
    this._want = want;
    try {
      const f = await fontFor(this.fontIn.value, { bold: this.bold.value, italic: this.italic.value });
      if (this._want !== want) return;
      this.font = f;
      this.fontNote = f.boldMissing ? 'This font has no bold of its own: the regular letters are used.' : f.italicMade ? 'This font has no italic of its own: the letters are leaned.' : '';
    } catch (e) {
      if (this._want !== want) return;
      this.font = null;
      this.fontNote = '';
      this.fontError = e.message || String(e);
    }
    this.refresh();
  }

  changed(id) {
    if (id === 'type') {
      // a frame for a multi-line text placed as a single line: as wide as the text, three lines high
      if (this.type.value === 'multi' && this.at && !this.corner2 && !this.editId) {
        const hgt = this.height.ok ? this.height.value : 0.25;
        this.corner2 = [this.at[0] + Math.max(hgt * 8, 1), this.at[1] + hgt * 4];
      }
      this.layout();
    }
    if (id === 'font' || id === 'bold' || id === 'italic') { this.fontError = null; this.loadFont(); return; }
    this.refresh();
  }

  /** The dialog's values as text options (null with the reason in this.problem). */
  opts() {
    if (!this.height.ok || !(this.height.value > 0)) return this.fail('Height: give a length greater than zero');
    if (!this.spacing.ok) return this.fail('Character Spacing: give a number (a percent of the height)');
    if (!this.angle.ok) return this.fail('Angle: give an angle');
    const text = this.ta.value;
    if (!text.trim()) return this.fail('Type the text');
    if (this.fontError) return this.fail(this.fontError);
    if (!this.font) return this.fail('Reading the font…');
    return { mode: this.type.value, text, family: this.fontIn.value, bold: this.bold.value, italic: this.italic.value, height: this.height.value, spacing: this.spacing.value, angle: this.angle.value, align: this.align.value, valign: this.valign.value, fit: this.fit.value };
  }
  fail(msg) { this.problem = msg; return null; }

  /** The preview: the sketch as the command opened, with the text as the dialog has it. */
  refresh() {
    const ed = this.ed;
    this.problem = null;
    ed._restore(this.snap);
    const o = this.opts();
    if (o) {
      try { this.apply(o); } catch (e) { this.problem = e.message || String(e); }
    }
    // not placed yet: OK waits for the clicks the hint asks for (no error for that)
    const placed = !!this.editId || (!!this.at && (this.type.value !== 'multi' || !!this.corner2));
    const shown = this.problem;
    if (!placed) this.problem = this.problem || 'Place the text in the sketch';
    if (shown) this.dlg.message(shown, 'error');
    else if (this.fontNote) this.dlg.message(this.fontNote, 'info');
    else this.dlg.message('');
    this.dlg.refresh();
    ed.solve({ analyze: false });
  }

  /** 0.114.0: the design's {Name} filler: a field shows its parameter's value in the preview too. */
  get fields() { return textFiller(this.app.doc); }

  /** The text put in the sketch (the preview and OK alike). */
  apply(o) {
    if (this.editId) return updateText(this.sk, this.editId, o, this.font, { fields: this.fields });
    if (!this.at) return null;
    if (o.mode === 'multi' && !this.corner2) return null;
    return makeText(this.sk, { ...o, at: this.at, corner2: this.corner2, atPoint: this.atPoint }, this.font, { fields: this.fields });
  }

  pointerDown() { return false; }
  pointerUp() { return false; }
  pointerMove(info) {
    this.ed.showCoords(info);
    if (this.editId || (this.at && (this.type.value !== 'multi' || this.corner2))) return true;
    // the preview riding on the pointer is never snapped to: the sketch as it was first
    this.ed._restore(this.snap);
    const s = this.ed.snap(info.x, info.y, this.at ? { from: this.at } : {});
    if (!s) return true;
    // before the text is placed it rides on the pointer (the frame's corner follows it for a multi-line text)
    if (!this.at && this.type.value !== 'multi') this.previewAt(s.uv);
    else if (this.at) this.previewFrame(s.uv);
    return true;
  }
  previewAt(uv) {
    const o = this.opts();
    this.ed._restore(this.snap);
    if (o) { try { makeText(this.sk, { ...o, at: uv }, this.font, { fields: this.fields }); } catch { /* shown on the click */ } }
    this.ed.solve({ analyze: false });
  }
  previewFrame(uv) {
    const o = this.opts();
    this.ed._restore(this.snap);
    if (o && Math.abs(uv[0] - this.at[0]) > 1e-6 && Math.abs(uv[1] - this.at[1]) > 1e-6) { try { makeText(this.sk, { ...o, mode: 'multi', at: this.at, corner2: uv }, this.font, { fields: this.fields }); } catch { /* not yet */ } }
    this.ed.solve({ analyze: false });
  }
  click(info) {
    if (this.editId) return true;
    this.ed._restore(this.snap);
    const s = this.ed.snap(info.x, info.y, this.at ? { from: this.at } : {});
    if (!s) { this.refresh(); return true; }
    if (!this.at) {
      this.at = s.uv.slice();
      this.atPoint = s.point && !this.sk.ents[s.point]?.origin ? s.point : null;
    } else if (this.type.value === 'multi' && !this.corner2) {
      // (said in the dialog, as its other notices are; kept until the next click)
      if (Math.abs(s.uv[0] - this.at[0]) < 1e-6 || Math.abs(s.uv[1] - this.at[1]) < 1e-6) { this.refresh(); this.dlg.message('Click the opposite corner away from the first', 'warn'); return true; }
      this.corner2 = s.uv.slice();
    } else { this.refresh(); return true; }
    this.refresh();
    this.app.updateHint();
    return true;
  }
  dblclick() { return true; }
  key() { return false; }
  async enter() { if (this.dlg?.allValid()) await this.dlg.ok(); }

  commit() {
    const ed = this.ed, app = this.app;
    const o = this.opts();
    if (!o) throw new Error(this.problem || 'The text is not ready');
    ed._restore(this.snap);
    ed.begin(this.editId ? 'Edit text' : 'Text');
    const id = this.apply(o);
    if (!id) { ed.undoStack.pop(); throw new Error('Place the text in the sketch'); }
    // its height is a parameter of the design (Parameters lists it; the field took an expression)
    const e = this.sk.ents[id];
    if (e.hp && app.doc.param(e.hp)) { app.doc.param(e.hp).expr = this.height.expr; app.doc._paramCache = null; } else e.hp = app.doc.newParam(this.height.expr, 'length', ed.feature.id, 'Text height');
    app.prefs.sketchText = { mode: o.mode, family: o.family, bold: o.bold, italic: o.italic, height: o.height, spacing: o.spacing, align: o.align, valign: o.valign, fit: o.fit };
    app.savePrefs?.();
    this.finish();
    ed.sel.clear();
    ed.solve();
  }
  cancel() {
    this.ed._restore(this.snap);
    this.finish();
    this.ed.solve();
    this.dlg?.close();
  }
  finish() { if (this.app.command === this) this.app.endCommand(); }
}

// ======================================================================== Explode Text
class ExplodeTextTool extends Tool {
  constructor(ed) { super(ed, 'sk.explodeText', 'Select a text to turn into lines and curves.'); }
  pointerMove(info) {
    const hit = this.ed.pickEntity(info.x, info.y, { points: false });
    const hk = hit && this.sk.ents[hit.id]?.t === 'text' ? `e:${hit.id}` : null;
    if (hk !== this.ed.hover) { this.ed.hover = hk; this.ed.render(); }
  }
  click(info) {
    const hit = this.ed.pickEntity(info.x, info.y, { points: false });
    if (!hit || this.sk.ents[hit.id]?.t !== 'text') { toast('Select a text', 'info'); return true; }
    explodeTexts(this.app, [hit.id]);
    this.done();
    return true;
  }
}
/** Explode Text on texts of the open sketch: one undo step. -> how many curves were made. */
export function explodeTexts(app, ids) {
  const ed = app.sketch;
  ed.begin('Explode text');
  let n = 0;
  for (const id of ids) {
    const r = explodeText(ed.sk, id);
    n += r.ids.length;
    for (const p of r.removedParams) if (p) app.doc.deleteParam(p);
  }
  ed.sel.clear();
  ed.solve();
  toast(`${ids.length === 1 ? 'The text is' : `${ids.length} texts are`} now ${n} ${n === 1 ? 'curve' : 'lines and curves'}`, 'info');
  return n;
}

// ======================================================================== AutoConstrain
const KIND_LABELS = { coincident: 'Coincident', concentric: 'Concentric', horizontalVertical: 'Horizontal/Vertical', midpoint: 'Midpoint', tangent: 'Tangent', perpendicular: 'Perpendicular', parallel: 'Parallel', equal: 'Equal' };

export class AutoConstrainCmd {
  constructor(app) {
    this.app = app;
    this.ed = app.sketch;
    this.sk = this.ed.sk;
    this.id = 'sk.autoConstrain';
    this.inSketch = true;
    this.skip = new Set();
    this.plan = null;
  }
  get hint() { return 'Untick what should not be added, then OK'; }
  start() {
    const app = this.app, ed = this.ed;
    ed.setTool(null);
    this.snap = ed._snap();
    const P = app.prefs.autoConstrain || {};
    const d = this.dlg = new CommandDialog(app, { title: 'AUTOCONSTRAIN', icon: 'sketch-autoconstrain', onOK: () => this.commit(), onCancel: () => this.cancel() });
    this.tol = d.value('tol', 'Tolerance', { kind: 'length', expr: P.tolExpr || '1/64 in' });
    this.angTol = d.value('angTol', 'Angle Tolerance', { kind: 'angle', expr: P.angExpr || `${AUTO_DEFAULTS.angTol} deg` });
    d.group('CONSTRAINTS');
    this.kinds = AUTO_KINDS.map((k) => d.check(`k_${k}`, KIND_LABELS[k], !(P.off || []).includes(k)));
    d.endGroup();
    this.dims = d.check('dims', 'Add Dimensions', P.dims !== false);
    this.summary = d.info('');
    this.list = h('div', { class: 'ac-list', role: 'list' });
    d.custom(this.list);
    d.blocked = () => this.problem;
    d.onChange(() => this.refresh());
    app.setCommand(this);
    this.refresh();
  }
  options() {
    return { tol: this.tol.value, angTol: this.angTol.value, kinds: new Set(AUTO_KINDS.filter((k, i) => this.kinds[i].value)), dims: this.dims.value, skip: this.skip };
  }
  refresh() {
    const ed = this.ed;
    this.problem = null;
    ed._restore(this.snap);
    if (!this.tol.ok || !(this.tol.value > 0)) this.problem = 'Tolerance: give a length greater than zero';
    else if (!this.angTol.ok || !(this.angTol.value > 0) || this.angTol.value >= 45) this.problem = 'Angle Tolerance: give an angle above 0 and below 45 degrees';
    this.plan = null;
    if (!this.problem) {
      try { this.plan = planAutoConstrain(this.sk, ed.dimValue, this.options()); } catch (e) { this.problem = e.message || String(e); }
    }
    if (this.plan) applyAutoPlan(this.sk, this.plan, (v, kind) => this.app.doc.newParam(exprFor(this.app, v, kind), kind, ed.feature.id));
    this.dlg.message(this.problem || '');
    this.renderList();
    this.dlg.refresh();
    ed.solve();
  }
  renderList() {
    const p = this.plan;
    this.list.replaceChildren();
    if (!p) { this.summary.textContent = ''; return; }
    const nc = p.items.filter((i) => !i.off).length, nd = p.dims.filter((i) => !i.off).length;
    const left = p.dofAfter;
    this.summary.textContent = nc + nd
      ? `Adds ${nc} ${nc === 1 ? 'constraint' : 'constraints'} and ${nd} ${nd === 1 ? 'dimension' : 'dimensions'}. ${left === 0 ? 'The sketch is then fully defined.' : `${left} ${left === 1 ? 'degree' : 'degrees'} of freedom left.`}`
      : (p.dofBefore === 0 ? 'The sketch is already fully defined.' : 'Nothing found within the tolerance: try a larger one.');
    for (const it of [...p.items, ...p.dims]) {
      const cb = h('input', { type: 'checkbox', 'aria-label': it.words });
      cb.checked = !it.off;
      cb.addEventListener('change', () => { if (cb.checked) this.skip.delete(it.key); else this.skip.add(it.key); this.refresh(); });
      const row = h('label', { class: 'chk ac-row', role: 'listitem', title: it.words }, cb, h('span', null, it.words));
      row.addEventListener('pointerenter', () => this.lightUp(it));
      row.addEventListener('pointerleave', () => this.lightUp(null));
      this.list.append(row);
    }
  }
  lightUp(it) {
    const ed = this.ed;
    ed.sel.clear();
    if (it) for (const id of [it.a, it.b, it.d?.a, it.d?.b]) if (id && ed.sk.ents[id]) ed.sel.add(`e:${id}`);
    ed.render();
  }
  pointerDown() { return false; }
  pointerUp() { return false; }
  pointerMove(info) { this.ed.showCoords(info); return true; }
  click() { return true; }
  dblclick() { return true; }
  key() { return false; }
  async enter() { if (this.dlg?.allValid()) await this.dlg.ok(); }
  commit() {
    const ed = this.ed, app = this.app;
    const o = this.options();
    ed._restore(this.snap);
    ed.begin('AutoConstrain');
    const plan = planAutoConstrain(this.sk, ed.dimValue, o);
    const r = applyAutoPlan(this.sk, plan, (v, kind) => app.doc.newParam(exprFor(app, v, kind), kind, ed.feature.id));
    if (!r.constraints && !r.dims) ed.undoStack.pop();
    app.prefs.autoConstrain = { tolExpr: this.tol.expr, angExpr: this.angTol.expr, off: AUTO_KINDS.filter((k, i) => !this.kinds[i].value), dims: this.dims.value };
    app.savePrefs?.();
    if (this.app.command === this) this.app.endCommand();
    ed.sel.clear();
    ed.solve();
    toast(`AutoConstrain added ${r.constraints} ${r.constraints === 1 ? 'constraint' : 'constraints'} and ${r.dims} ${r.dims === 1 ? 'dimension' : 'dimensions'}`, 'info');
  }
  cancel() {
    this.ed._restore(this.snap);
    if (this.app.command === this) this.app.endCommand();
    this.ed.sel.clear();
    this.ed.solve();
    this.dlg?.close();
  }
}

// ======================================================================== the commands
const textPicked = (app) => (app.sketch ? app.sketch.selectedIds().ents.filter((id) => app.sketch.sk.ents[id]?.t === 'text') : []);

export const SKETCH113_COMMANDS = [
  { id: 'sk.ellipse', label: 'Ellipse', icon: 'dl-ellipse', context: 'sketch', enabled: sketchOnly, tip: 'Draw an ellipse: its center, the end of one axis, then how wide the other way.', words: ['oval'], run: tool(EllipseTool) },
  { id: 'sk.ellipseArc', label: 'Elliptical Arc', icon: 'dl-ellipse-arc', context: 'sketch', enabled: sketchOnly, tip: 'Draw part of an ellipse: its center, its axes, then where the arc starts and ends (counterclockwise).', words: ['partial ellipse', 'oval arc'], run: tool(EllipseArcTool) },
  { id: 'sk.conic', label: 'Conic Curve', icon: 'sketch-conic', context: 'sketch', enabled: sketchOnly, tip: 'Draw a conic curve: two ends and a shoulder point; Rho (0.05 to 0.95) sets how full it is. Double-click it later to change Rho.', words: ['rho curve'], run: tool(ConicTool) },
  { id: 'sk.cspline', label: 'Control Point Spline', icon: 'sketch-cspline', context: 'sketch', enabled: sketchOnly, tip: 'Draw a smooth spline by its control points (degree 3). Click the first point to close it; drag a control point to reshape it.', words: ['control vertex spline', 'cv spline'], run: tool(ControlSplineTool) },
  { id: 'sk.lineMid', label: 'Midpoint Line', icon: 'sketch-line-mid', context: 'sketch', enabled: sketchOnly, tip: 'Draw a line from its midpoint out to both sides.', words: ['center line', 'centered line'], run: tool(MidpointLineTool) },
  {
    id: 'sk.text', label: 'Text', icon: 'sketch-text', context: 'sketch', enabled: sketchOnly,
    tip: 'Write text in the sketch: its letters make profiles to extrude, cut or emboss. Double-click a text to change it.', words: ['lettering', 'engrave', 'label text'],
    run: async (app, args) => {
      const id = args?.edit || (textPicked(app).length === 1 ? textPicked(app)[0] : null);
      const cmd = new TextCmd(app, id && app.sketch.sk.ents[id]?.t === 'text' ? id : null);
      await cmd.start();
      return cmd;
    },
  },
  {
    id: 'sk.explodeText', label: 'Explode Text', icon: 'sketch-text-explode', context: 'sketch', enabled: sketchOnly,
    tip: 'Turn a text into sketch lines and curves (each letter\'s outline), to change them one by one.', words: ['text to curves', 'text to lines'],
    run: (app) => { const picked = textPicked(app); if (picked.length) explodeTexts(app, picked); else app.sketch.setTool(new ExplodeTextTool(app.sketch)); },
  },
  {
    id: 'sk.autoConstrain', label: 'AutoConstrain', icon: 'sketch-autoconstrain', context: 'sketch', enabled: sketchOnly,
    tip: 'Add the constraints the sketch nearly keeps (within a tolerance) and, if you want, the dimensions that fully define it. The list shows each before OK.', words: ['auto constrain', 'fully define', 'add constraints'],
    run: (app) => { const c = new AutoConstrainCmd(app); c.start(); return c; },
  },
  {
    id: 'sk.underList', label: 'Under-Constrained List', icon: 'sketch-under', context: 'sketch', enabled: sketchOnly,
    tip: 'A list of every sketch curve and point that can still move. Click one to select it.', words: ['not fully constrained', 'degrees of freedom', 'what can move'],
    run: (app) => { const ed = app.sketch; ed.underPanel ||= new UnderPanel(app, ed); ed.underPanel.toggle(); },
  },
];
