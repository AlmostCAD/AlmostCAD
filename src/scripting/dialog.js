// Scripts and add-ins (0.113.0 c115a): almost.ui.dialog - a dialog an add-in describes with field specs, built with the
// app's own command dialog (src/ui/dialog.js CommandDialog through FeatureCommand: value boxes that take expressions and
// parameters, lists, check boxes, text, selection boxes that pick in the canvas like every command's). OK hands the
// values back to the add-in; Cancel (or Escape, or another command) hands back null. An add-in's validate(values) runs
// in its sandbox as the person types: its words go in the message slot and OK stays off while it has any.
import { FeatureCommand } from '../commands/feature.js';

/** Field types and what each becomes. */
export const FIELD_TYPES = Object.freeze(['length', 'angle', 'count', 'number', 'choice', 'check', 'text', 'selection']);
const VALUE_KIND = { length: 'length', angle: 'angle', count: 'count', number: 'scalar' };
/** What a selection field may pick (the canvas kinds). "body" also takes a click on a face (the whole body). */
export const SELECT_KINDS = Object.freeze(['face', 'edge', 'vertex', 'body', 'sketchCurve', 'sketchPoint', 'profile', 'plane', 'axis']);
const VALIDATE_WAIT_MS = 120;

/** A field spec checked: a plain-words error for the add-in's author. */
export function checkFields(fields) {
  if (!Array.isArray(fields) || !fields.length) throw new Error('almost.ui.dialog: "fields" is a list of { id, label, type }');
  const seen = new Set();
  return fields.map((f, i) => {
    const what = `almost.ui.dialog fields[${i}]`;
    if (!f || typeof f !== 'object') throw new Error(`${what}: { id, label, type }`);
    const id = String(f.id ?? '');
    if (!/^[A-Za-z_$][\w$]*$/.test(id) || id === '$expr') throw new Error(`${what}: "id" is a name like "diameter"`);
    if (seen.has(id)) throw new Error(`${what}: two fields are called "${id}"`);
    seen.add(id);
    const type = String(f.type ?? 'text');
    if (!FIELD_TYPES.includes(type)) throw new Error(`${what}: "type" is one of ${FIELD_TYPES.join(', ')} (not "${type}")`);
    const out = { id, type, label: String(f.label ?? id).slice(0, 40), tip: f.tooltip ? String(f.tooltip).slice(0, 200) : '' };
    if (type === 'choice') {
      const opts = [].concat(f.options ?? []).map((o) => (o && typeof o === 'object' ? { value: String(o.value), label: String(o.label ?? o.value) } : { value: String(o), label: String(o) }));
      if (!opts.length) throw new Error(`${what}: a choice needs "options"`);
      out.options = opts;
      out.value = f.value !== undefined && opts.some((o) => o.value === String(f.value)) ? String(f.value) : opts[0].value;
    } else if (type === 'check') out.value = !!f.value;
    else if (type === 'text') out.value = String(f.value ?? '');
    else if (type === 'selection') {
      const kinds = [].concat(f.select ?? ['face']).map(String);
      for (const k of kinds) if (!SELECT_KINDS.includes(k)) throw new Error(`${what}: "select" takes ${SELECT_KINDS.join(', ')} (not "${k}")`);
      out.kinds = kinds;
      out.multi = !!f.multiple;
      out.min = f.optional ? 0 : Math.max(1, Number(f.min) || 1);
      out.prompt = String(f.prompt || `Select ${kinds.map((k) => (k === 'sketchCurve' ? 'sketch curves' : k === 'sketchPoint' ? 'sketch points' : `${k}s`)).join(' or ')}`).slice(0, 59);
    } else {
      // a number: an expression (parameters and units allowed), its default as text or a number in inches / degrees
      const unit = type === 'length' ? ' in' : type === 'angle' ? ' deg' : '';
      out.value = f.value === undefined ? (type === 'count' ? '1' : `0${unit}`) : typeof f.value === 'number' ? `${f.value}${unit}` : String(f.value);
    }
    return out;
  });
}

/** The dialog as a command (picking, hover, Escape, the hint pill: FeatureCommand's). */
export class AddInDialog extends FeatureCommand {
  constructor(app, spec, { validate = null, icon = 'addin' } = {}) {
    super(app, { id: 'addin.dialog', label: String(spec.title || 'Add-in').slice(0, 60), icon });
    this.spec = spec;
    this.fields = checkFields(spec.fields);
    this.validateFn = validate;    // (values) -> Promise<string | null>
    this.problemText = null;
    this.done = new Promise((r) => { this.resolve = r; });
  }

  get title() { return this.def.label.toUpperCase(); }
  problem() { return this.problemText; }

  async build(d) {
    if (this.spec.okLabel) d.okBtn.textContent = String(this.spec.okLabel).slice(0, 24);
    for (const f of this.fields) {
      let inp;
      if (VALUE_KIND[f.type]) inp = d.value(f.id, f.label, { kind: VALUE_KIND[f.type], expr: f.value });
      else if (f.type === 'choice') inp = d.dropdown(f.id, f.label, f.options, f.value);
      else if (f.type === 'check') inp = d.check(f.id, f.label, f.value);
      else if (f.type === 'text') inp = d.text(f.id, f.label, f.value);
      else {
        const filter = new Set(f.kinds.includes('body') ? [...f.kinds, 'face'] : f.kinds);
        inp = d.selection(f.id, f.label, { filter, multi: f.multi, prompt: f.prompt, min: f.min });
        inp.wantsBody = f.kinds.includes('body') && !f.kinds.includes('face');
      }
      if (f.tip) inp.row?.setAttribute('title', f.tip);
    }
    if (this.spec.note) d.info('').textContent = String(this.spec.note).slice(0, 400);
  }

  /** A face clicked for a box that takes bodies (and not faces) is its body, as Assign / Explode do. */
  acceptPick(sel, it) {
    if (sel.wantsBody && it.kind === 'face') { it.kind = 'body'; delete it.i; }
    return true;
  }
  takesBodies(sel) { return !!sel?.filter?.has('body'); }

  docForm() { return null; }

  /** The values as the add-in gets them: numbers in inches / degrees, picks as references, $expr = what was typed. */
  async values() {
    const { refOfItem } = await import('./host.js');
    const out = {}, expr = {};
    let topo = null;
    for (const f of this.fields) {
      const inp = this.dlg.get(f.id);
      if (VALUE_KIND[f.type]) { out[f.id] = f.type === 'count' ? Math.round(inp.value) : inp.value; expr[f.id] = inp.expr; }
      else if (f.type === 'selection') {
        const refs = [];
        for (const it of inp.items) {
          let sigs = null;
          if ((it.kind === 'face' || it.kind === 'edge') && it.bodyId) {
            try {
              if (!topo) { const { Topology } = await import('../automation/refs.js'); topo = new Topology(this.app); }
              sigs = await topo.sigs(it.bodyId);
            } catch { sigs = null; }
          }
          const r = refOfItem(this.app, it, sigs);
          if (r !== null) refs.push(r);
        }
        out[f.id] = refs;
      } else out[f.id] = inp.value;
    }
    out.$expr = expr;
    return out;
  }

  /** Plain values for the add-in's validate (no kernel calls: it runs as the person types); a selection's picks as [{ kind }]. */
  quickValues() {
    const out = {};
    for (const f of this.fields) {
      const inp = this.dlg.get(f.id);
      if (VALUE_KIND[f.type]) out[f.id] = inp.ok ? (f.type === 'count' ? Math.round(inp.value) : inp.value) : null;
      else if (f.type === 'selection') out[f.id] = inp.items.map((it) => ({ kind: it.kind }));
      else out[f.id] = inp.value;
    }
    return out;
  }

  changed() {
    if (!this.dlg) return;
    if (!this.validateFn) { this.dlg.message(''); return; }
    clearTimeout(this._vt);
    this._vt = setTimeout(() => this.runValidate(), VALIDATE_WAIT_MS);
  }

  async runValidate() {
    const tok = (this._vtok = (this._vtok || 0) + 1);
    let msg = null;
    try { msg = await this.validateFn(this.quickValues()); } catch (e) { msg = e?.message || String(e); }
    if (tok !== this._vtok || !this.dlg) return;
    this.problemText = msg || null;
    this.dlg.message(this.problemText || '', 'error');
    this.dlg.refresh();
  }

  async enter() { if (this.dlg?.allValid()) await this.dlg.ok(); }

  async commit() {
    // the add-in's own last word first (a value typed and OK pressed at once)
    if (this.validateFn) { clearTimeout(this._vt); await this.runValidate(); if (this.problemText) throw Object.assign(new Error(this.problemText), { userInput: true }); }
    const v = await this.values();
    this.cleanup();
    this.resolve(v);
  }

  async cancel() {
    clearTimeout(this._vt);
    this.cleanup();
    this.resolve(null);
  }
}
