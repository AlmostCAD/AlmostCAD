// (0.113.0 c119t) FORM mode: Create Form (SOLID > CREATE) opens an empty form; double-clicking a Form step in the
// timeline (Edit Feature) opens that one again, the timeline rolled back to just before it. While a form is open the
// toolbar shows only the FORM tab; its tools change the cage with undo steps of their own (Ctrl+Z inside the form);
// Finish Form makes the form ONE timeline step ("Form" / "Edit Form1"), the kernel turning it into a body, and says how
// long that took and how close the body is to the smooth surface. A form with open edges is a surface body where the
// program has surface bodies; otherwise Finish Form says what to do and the form stays open.
import { uid } from '../core/events.js';
import { toast, ask } from '../ui/dom.js';
import { WORKSPACES } from '../commands/index.js';
import { FORM_COMMANDS, FORM_TAB } from '../commands/form.js';
import { FormEditor } from './editor.js';
import * as C from './cage.js';
import '../doc/formresolve.js';
import '../automation/form.js'; // the AI control's form tool

/** Are surface bodies there (the SURFACE tab)? An open form becomes one; without them it must be closed. */
const surfacesHere = (app) => app.cmds.has('surf.stitch');

function installFormMode(P) {
P.enterFormMode = async function (f = null) {
  if (this.mode === 'form') { if (!(await this.exitFormMode(true))) return false; }
  if (this.mode === 'sketch') await this.exitSketchMode(true);
  if (this.mode === 'flat') await this.exitFlatPattern?.();
  await this.cancelCommand();
  if (this.workspace !== 'design') await this.setWorkspace('design');
  const doc = this.doc;
  this._formMarker = undefined;
  if (f) {
    this._formMarker = doc.marker;
    const k = doc.featureIndex(f.id);
    if (doc.marker !== k) { doc.setMarker(k); await this.regenerate(k); }
  }
  this.setSelection([]);
  this.vp.setHover(null);
  this._tabBeforeMode = this.tab;
  this.mode = 'form';
  this.form = new FormEditor(this, { feature: f, cage: f?.cage });
  this.renderToolbar();
  this.emit('mode', 'form');
  this.updateHint();
  return true;
};

/**
 * Leave the form. keep: the change becomes the timeline step (a new Form, or the edit of the one opened). Returns false
 * when it stays open (a closed form is needed and the person was told what to do).
 */
P.exitFormMode = async function (keep = true, { quiet = false } = {}) {
  if (this.mode !== 'form' || !this.form) return true;
  const ed = this.form;
  if (this.command) await this.cancelCommand();
  if (keep && ed.changed && !ed.empty && !surfacesHere(this) && !C.isClosed(ed.cage)) {
    const n = C.openEdges(ed.cage).length;
    const msg = `The form has ${n} open edge${n === 1 ? '' : 's'}: a body must be closed. Close it with Fill Hole, Bridge or Weld Vertices, or give it a thickness with Thicken.`;
    if (quiet) throw Object.assign(new Error(msg), { userInput: true });
    const r = await ask('Finish form', `${msg}`, [{ key: 'stay', label: 'Keep Editing', primary: true }, { key: 'discard', label: 'Discard Changes' }]);
    if (r !== 'discard') return false;
    keep = false;
  }
  ed.dispose();
  this.form = null;
  this.mode = 'model';
  if (this._tabBeforeMode) this.tab = this._tabBeforeMode;
  this._tabBeforeMode = null;
  this.renderToolbar();
  this.emit('mode', 'model');
  const doc = this.doc;
  const saved = this._formMarker;
  this._formMarker = undefined;
  let made = null;
  if (ed.feature) {
    const fid = ed.feature.id;
    if (keep && ed.changed) {
      await this.commit(`Edit ${ed.feature.name}`, (d) => {
        const f = d.feature(fid);
        f.cage = C.cloneCage(ed.cage);
        f.accuracy = ed.accuracy;
        if (saved !== undefined) d.setMarker(Math.max(saved, d.featureIndex(fid) + 1));
      }, fid, { snapshotMarker: saved });
      made = fid;
    } else if (saved !== undefined) {
      doc.setMarker(saved);
      await this.regenerate(doc.featureIndex(fid));
    }
  } else if (keep && !ed.empty) {
    const id = uid('form');
    await this.commit('Form', (d) => { d.addFeature({ id, type: 'form', name: d.nextName('Form'), cage: C.cloneCage(ed.cage), accuracy: ed.accuracy }); }, doc.marker);
    made = id;
  } else if (keep && !quiet) toast('The form was empty: nothing was added', 'info', 3000);
  this.updateHint();
  if (made && !quiet) this.reportForm(made);
  return true;
};

/** The facts of a Form step's conversion (time, patches, how close to the smooth surface), or its error. */
P.formStats = function (fid) {
  const st = this.regen?.status.get(fid);
  const body = (this.bodyList || []).find((b) => b.id === fid || String(b.id).startsWith(`${fid}~`));
  return { status: st?.status || 'ok', message: st?.message || '', form: body?.meta?.form || null, body: body?.id || null };
};
P.reportForm = function (fid) {
  const f = this.doc.feature(fid);
  const s = this.formStats(fid);
  if (s.status === 'error') { toast(`${f?.name || 'Form'}: ${s.message}`, 'error', 7000); return; }
  if (!s.form) return;
  const m = s.form;
  toast(`${f.name}: ${m.patches} patches in ${m.ms} ms, within ${this.fmtDec(m.maxDev, 4)} of the smooth surface${m.closed ? '' : ' (a surface: it has open edges)'}`, 'ok', 5000);
};

}

/** Create Form, Finish Form and the FORM tab. */
export function registerForm(app) {
  installFormMode(app.constructor.prototype);
  app.register([
    {
      id: 'form.create', label: 'Create Form', icon: 'form-create', context: 'model', enabled: (a) => a.workspace === 'design', noRepeat: true, edits: 'form',
      words: ['freeform', 'sculpt', 'subdivision', 'smooth body', 'organic'],
      tip: 'Open a form: shape a smooth body from a cage of faces you push and pull (Box, Sphere... then Edit Form). Finish Form makes it a body, one step in the timeline.',
      run: async (a, args) => { if (await a.enterFormMode(args?.edit || null) && !args?.edit) a.updateHint(); },
    },
    {
      id: 'form.finish', label: 'Finish Form', icon: 'form-finish', context: 'form', finish: true, noRepeat: true, enabled: (a) => a.mode === 'form',
      reason: (a) => (a.mode === 'form' ? null : 'Only while a form is open'),
      tip: 'Make the form a body and go back to the model: the form is one step in the timeline (double-click it to edit it again).',
      run: (a) => a.exitFormMode(true),
    },
    ...FORM_COMMANDS,
  ]);
  WORKSPACES.design.modeTabs = { ...(WORKSPACES.design.modeTabs || {}), form: FORM_TAB };
  // SOLID > CREATE carries Create Form (after Create Sketch, where a person who used the other program looks for it)
  const solid = WORKSPACES.design.tabs.find((t) => t.id === 'solid');
  const create = solid?.groups.find((g) => g.label === 'CREATE');
  if (create && !create.menu.includes('form.create')) create.menu.splice(create.menu.indexOf('sketch.create') + 1, 0, 'form.create');
  app.markingRings = app.markingRings || {};
  app.markingRings.form = { ring: ['form.finish', 'form.edit', 'form.insertEdge', 'form.crease', 'undo', 'redo', 'form.selLoop', 'form.display'], list: ['form.edit', 'form.subdivide', 'form.fillHole', 'form.finish'] };
  app.on('formSelection', () => app.updateHint());
  app.on('formChanged', () => { app.updateHint(); app.refreshToolbarState(); });
  // another design shown: an open form is put away (its changes asked about by leaveDoc first)
  app.on('docLoaded', () => { if (app.mode === 'form' && app.form) { app.form.dispose(); app.form = null; app.mode = 'model'; app.renderToolbar(); app.emit('mode', 'model'); } });
  app.on('theme', () => app.form?.redraw());
}
