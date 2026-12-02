// (0.113.0 c119t) The AI control's form tool: a form made from a primitive, its cage edited by vertex, edge and face
// numbers (moves, creases, symmetry and the MODIFY tools), and finished into a body as one timeline step - the same
// Form step Create Form / Finish Form make by hand. action "get" reads a form's cage back (its numbers for the edits).
import { Automation } from './api.js';
import { uid } from '../core/events.js';
import * as C from '../form/cage.js';
import { primitiveCage, applyEdits, cageRows, fail } from '../form/aiedits.js';

export { primitiveCage, applyEdits, cageRows };
const r4 = (v) => Math.round(v * 1e4) / 1e4;

Automation.prototype.form = async function (o = {}) {
  const app = this.app;
  const action = o.action || 'get';
  const find = (name) => {
    const f = app.doc.features.find((x) => x.type === 'form' && (x.name === name || x.id === name));
    if (!f) fail(name ? `No form named "${name}" (forms: ${app.doc.features.filter((x) => x.type === 'form').map((x) => x.name).join(', ') || 'none'})` : 'feature: the form\'s name (Form1)');
    return f;
  };
  if (action === 'get') { const f = find(o.feature); return { feature: f.name, accuracy: f.accuracy || 'standard', ...cageRows(f.cage), conversion: convRow(app, f.id) }; }
  if (!['create', 'edit'].includes(action)) fail('action: create, edit or get');
  await this.prepare();
  const acc = o.accuracy;
  if (acc && !['standard', 'fine', 'finest'].includes(acc)) fail('accuracy: standard, fine or finest');
  let fid, label;
  if (action === 'create') {
    let cage = o.primitive ? primitiveCage(o) : C.emptyCage();
    cage = applyEdits(cage, o.edits);
    if (!cage.f.length) fail('The form is empty: give a primitive');
    fid = uid('form');
    label = 'Form';
    await app.commit(label, (d) => { d.addFeature({ id: fid, type: 'form', name: o.name ? String(o.name) : d.nextName('Form'), cage, accuracy: acc || 'standard' }); }, app.doc.marker);
  } else {
    const f = find(o.feature);
    fid = f.id;
    let cage = C.cleanCage(f.cage);
    if (o.primitive) { const p = primitiveCage(o); const n = cage.v.length; cage.v.push(...p.v); cage.f.push(...p.f.map((x) => x.map((i) => i + n))); }
    cage = applyEdits(cage, o.edits);
    label = `Edit ${f.name}`;
    await app.commit(label, (d) => { const g = d.feature(fid); g.cage = cage; if (acc) g.accuracy = acc; }, fid);
  }
  await this.settle();
  const st = app.regen.status.get(fid);
  const f = app.doc.feature(fid);
  if (st?.status === 'error' && !o.keep_on_error) {
    await app.undo();
    await this.settle();
    fail(`${f?.name || 'The form'} failed: ${st.message}. It was taken back, so there is nothing to undo.`);
  }
  const body = (app.bodyList || []).find((b) => b.id === fid);
  let mp = null;
  if (body) { try { mp = await app.kernel.call('massProps', { index: app.doc.marker - 1, bodyId: fid }); } catch { mp = null; } }
  return {
    feature: f.name, status: st?.status || 'ok', ...(st?.message ? { message: st.message } : {}), undo: `One undo step ("${label}")`,
    ...C.cageStats(f.cage), conversion: convRow(app, fid),
    ...(mp?.bbox ? { body: { name: app.doc.bodyState(fid).name || f.name, min: mp.bbox.min.map(r4), max: mp.bbox.max.map(r4), ...(Number.isFinite(mp.volume) && !mp.surface ? { volume_in3: r4(mp.volume) } : { area_in2: r4(mp.area || 0) }) } } : {}),
  };
};

function convRow(app, fid) {
  const m = (app.bodyList || []).find((b) => b.id === fid)?.meta?.form;
  return m ? { patches: m.patches, exact_patches: m.regular, ms: m.ms, max_deviation_in: Number(m.maxDev.toExponential(3)), closed: m.closed, accuracy: m.accuracy } : null;
}
