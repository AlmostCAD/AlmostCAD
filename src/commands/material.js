// MODIFY > Physical Material: what the picked bodies are made of — their colour on screen, their weight and
// the MATERIAL written in parts lists, the bill of materials and build sheets. Not a timeline feature: OK keeps it in
// the design as one undo step (doc.bodyState(id).material), nothing rebuilds. While the dialog is open the picked
// bodies show in the chosen material's colour; Cancel puts their look back. The materials: src/parts/materials.js.
import { FeatureCommand, inputError } from './feature.js';
import { materialOptions, materialById, materialColor, findMaterial } from '../parts/materials.js';

const BODY_FILTER = new Set(['body', 'face']);
const KEEP = '__keep';

export class PhysicalMaterialCmd extends FeatureCommand {
  get title() { return 'PHYSICAL MATERIAL'; }

  async build(d) {
    const app = this.app;
    this.bodies = d.selection('bodies', 'Bodies', { filter: BODY_FILTER, multi: true, prompt: 'Select bodies to give the material' });
    const pre = (this.args?.bodies || app.selection.filter((s) => s.kind === 'body').map((s) => s.bodyId));
    // the material the picked bodies already share starts in the list; bodies in different ones start on "keep each
    // body's own", so opening the dialog and pressing OK changes nothing
    const shared = [...new Set(pre.map((id) => app.doc.materialOf(id) || ''))];
    const mixed = shared.length > 1;
    this.mat = d.dropdown('material', 'Material', mixed ? [{ value: KEEP, label: 'Keep each body\'s own (they differ)' }, ...materialOptions()] : materialOptions(), mixed ? KEEP : shared[0] || '');
    // automation: the material by its name or id ("Aluminum 6061-T6", "6061-T6", "acetal", "none")
    this.mat.apply = (v) => {
      const t = String(v ?? '').trim();
      if (!t || /^none$/i.test(t)) { this.mat.value = ''; this.dlg._changed('material'); return; }
      const m = findMaterial(t);
      if (!m) throw inputError(`Material: "${t}" is not one of the materials (for example Aluminum 6061-T6, Steel 1018, Acetal (Delrin))`);
      this.mat.value = m.id;
      this.dlg._changed('material');
    };
    d.info('What the bodies are made of: their colour, their weight and the MATERIAL in parts lists and build sheets.');
    if (pre.length) this.bodies.set(pre.filter((id) => app.vp.bodies.has(id)).map((id) => ({ kind: 'body', bodyId: id })));
  }

  acceptPick(sel, it) { if (it.kind === 'face') { it.kind = 'body'; delete it.i; } return true; }
  ids() { return [...new Set(this.bodies.items.map((i) => i.bodyId))]; }

  /**
   * The picked bodies in the chosen material's colour while the dialog is open (no preview feature: nothing rebuilds);
   * they are marked by their edges only, so the colour shows.
   */
  changed() {
    if (!this.dlg) return;
    this.app.clearPreview();
    const vp = this.app.vp;
    const now = new Set(this.ids());
    const keep = this.mat?.value === KEEP;
    const c = keep ? null : materialColor(this.mat?.value);
    this.shown ||= new Set();
    for (const id of [...this.shown]) if (!now.has(id)) { this.restoreLook(id); this.shown.delete(id); }
    for (const id of now) {
      const b = vp.bodies.get(id);
      if (!b) continue;
      if (keep) this.restoreLook(id); else vp.setBodyColor(id, c ?? b.baseColor);
      this.shown.add(id);
    }
  }

  async start() {
    this.app.vp.outlineBodies = true;
    this.app.vp.refreshHighlights();
    await super.start();
  }

  cleanup() {
    this.app.vp.outlineBodies = false;
    super.cleanup();
    this.app.vp.refreshHighlights();
  }

  restoreLook(id) {
    const b = this.app.vp.bodies.get(id);
    if (b) this.app.vp.setBodyColor(id, materialColor(this.app.doc.materialOf(id)) ?? b.baseColor);
  }

  async commit() {
    const app = this.app;
    const ids = this.ids().filter((id) => app.vp.bodies.has(id));
    if (!ids.length) throw inputError('Select the bodies');
    // each body keeps its own: nothing to change
    if (this.mat.value === KEEP) { this.shown = null; this.cleanup(); return; }
    const m = materialById(this.mat.value);
    app.editState(m ? `Physical Material ${m.name}` : 'Physical Material None', (doc) => {
      for (const id of ids) {
        const st = doc.bodyState(id);
        if (m) st.material = m.id; else delete st.material;
      }
    });
    this.shown = null;
    this.cleanup();
  }

  async cancel() {
    for (const id of this.shown || []) this.restoreLook(id);
    this.shown = null;
    this.cleanup();
  }
}
