// Design templates (0.35.0; a template creator for users to make their own custom templates and
// save them for later): a design kept as a starting point - its features, parameters, settings, sheet
// metal rules, appearances - and New from Template opening a copy of it as a new design. User parameters you pick are
// asked for each time (a duct's Width, Depth and Length), so the copy comes out the size this job needs.
//
// A template's data (kind 'design', src/io/templates.js): { design: the design file's text (Doc.serialize),
//   ask: [{ name, expr, comment }] the user parameters asked for, units }.
import { h, modal, toast } from '../ui/dom.js';
import { Doc } from '../doc/document.js';
import { uid } from '../core/events.js';
import { templateLibrary, saveTemplate, canvasPreview } from '../ui/templatelib.js';

const KIND = 'design';

/** The template's data from a design (pure: the parameters to ask for by name). */
export function designTemplateData(doc, ask = []) {
  const params = doc.data.params || {};
  return {
    design: doc.serialize(),
    ask: ask.filter((n) => params[n]?.user).map((n) => ({ name: n, expr: String(params[n].expr), comment: String(params[n].comment || '') })),
    units: doc.data.settings?.units || 'in',
  };
}

/**
 * A new design from a template's data (pure): a copy with a new id and no file, named `name`, with the asked
 * parameters set to `values` (an expression each: "24 in", "W / 2"). Throws in words when a value is not understood.
 */
export function designFromTemplate(data, name, values = {}) {
  if (typeof data?.design !== 'string') throw new Error('The template has no design in it');
  const doc = Doc.parse(data.design);
  const now = new Date().toISOString();
  Object.assign(doc.data, { id: uid('doc'), name: String(name || 'Untitled'), created: now, modified: now });
  for (const a of data.ask || []) {
    const v = values[a.name];
    if (v === undefined || String(v).trim() === '' || String(v).trim() === a.expr) continue;
    const p = doc.param(a.name);
    if (!p?.user) continue;
    const was = doc.paramValue(a.name);
    doc.setUserParam(a.name, String(v).trim(), p.kind, p.comment || '');
    const now = doc.paramValue(a.name);
    if (!Number.isFinite(now)) throw new Error(`${a.name}: "${v}" is not understood`);
    // a size that was more than nothing stays more than nothing (0 or less breaks the shapes it drives)
    if (p.kind === 'length' && was > 0 && !(now > 0)) throw new Error(`${a.name} must be more than 0`);
  }
  doc.path = null;
  doc.dirty = true;
  return doc;
}

/** File > Save as Template: the design open, a name, a few words, the parameters to ask for. */
export async function saveDesignTemplateCmd(app) {
  const doc = app.doc;
  if (!doc.data.features.length) { toast('The design is empty: make something first', 'info'); return null; }
  const users = Object.entries(doc.data.params).filter(([, p]) => p.user);
  const name = h('input', { class: 'inp', value: doc.name === 'Untitled' ? '' : doc.name, maxlength: 100, placeholder: 'e.g. Rectangular plenum' });
  const about = h('textarea', { class: 'inp', rows: 2, placeholder: 'What it is for (shows under its name)' });
  const boxes = users.map(([n, p]) => { const i = h('input', { type: 'checkbox' }); i.checked = true; return { n, i, el: h('label', { class: 'chk-row' }, i, h('span', null, `${n} = ${p.expr}${p.comment ? `  (${p.comment})` : ''}`)) }; });
  const row = (label, el) => h('div', { class: 'drow' }, h('label', null, label), el);
  const body = h('div', { class: 'dw-edit' },
    row('Name', name), row('Description', about),
    users.length
      ? h('div', null, h('div', { class: 'tbd-cap' }, 'ASK FOR THESE WHEN IT IS USED'), h('div', { class: 'tpl-asks' }, boxes.map((b) => b.el)))
      : h('div', { class: 'dw-tip' }, 'Tip: user parameters (Modify > Change Parameters) can be asked for each time the template is used, so the new design comes out the size you type.'),
    h('div', { class: 'dw-tip' }, 'The whole design is kept: its timeline, sketches, parameters, sheet metal rules, appearances and drawings. File > New from Template opens a copy.'));
  let ok = false;
  await new Promise((resolve) => modal({
    title: 'SAVE AS DESIGN TEMPLATE', width: 520, body,
    buttons: [{ label: 'Save Template', primary: true, action: () => { if (!name.value.trim()) { toast('Give the template a name', 'info'); return false; } ok = true; } }, { label: 'Cancel' }],
    onClose: resolve,
  }));
  if (!ok) return null;
  try {
    await app.captureBeforeChange?.();
    app.vp?.render?.();
    const data = designTemplateData(doc, boxes.filter((b) => b.i.checked).map((b) => b.n));
    const file = await saveTemplate({ kind: KIND, name: name.value, description: about.value.trim(), program: 'AlmostCAD', preview: canvasPreview(app.vp?.renderer?.domElement, 240), data });
    if (file) toast(`Design template "${name.value.trim()}" saved: File > New from Template opens a copy`, 'ok', 5000);
    return file;
  } catch (e) {
    console.error(e);
    toast(`The template was not saved: ${e.message || e}`, 'error', 6000);
    return null;
  }
}

/** Asks for the template's parameters (`last`: what was typed before, kept when a value was not understood): resolves { name, values } or null. */
function askValues(t, last = null) {
  return new Promise((resolve) => {
    const name = h('input', { class: 'inp', value: last?.name ?? t.name, maxlength: 100 });
    const boxes = Object.fromEntries((t.data.ask || []).map((a) => [a.name, h('input', { class: 'inp', value: last?.values?.[a.name] ?? a.expr })]));
    const row = (label, el, tip) => h('div', { class: 'drow', title: tip || '' }, h('label', null, label), el);
    let out = null;
    modal({
      title: 'NEW FROM TEMPLATE', width: 460,
      body: h('div', { class: 'dw-edit' }, row('Design name', name),
        ...(t.data.ask || []).map((a) => row(a.name, boxes[a.name], a.comment)),
        h('div', { class: 'dw-tip' }, (t.data.ask || []).length ? 'Values like 24 in, 2 ft, 610 mm or an expression (Width / 2).' : 'A copy of the template opens as a new design.')),
      buttons: [{ label: 'Create', primary: true, action: () => { out = { name: name.value.trim() || t.name, values: Object.fromEntries(Object.entries(boxes).map(([k, b]) => [k, b.value])) }; } }, { label: 'Cancel' }],
      onClose: () => resolve(out),
    });
  });
}

/** File > New from Template: pick one, answer its questions, a new design opens. */
export async function newFromDesignTemplateCmd(app) {
  const t = await templateLibrary(KIND, 'pick', {
    title: 'NEW FROM TEMPLATE', okLabel: 'Next',
    emptyText: 'No design templates yet. Open or make a design to start from, then File > Save as Template.',
  });
  if (!t) return null;
  let last = null;
  for (;;) {
    const a = await askValues(t, last);
    last = a;
    if (!a) return null;
    try {
      const doc = designFromTemplate(t.data, a.name, a.values);
      // (0.112.0) in a tab of its own
      doc.dirty = true;
      doc.edited = true;
      await app.addDoc(doc);
      app.setTitle?.();
      toast(`New design "${doc.name}" from the template: save it to keep it`, 'ok', 4000);
      return doc;
    } catch (e) {
      toast(e.message || String(e), 'error', 6000);
    }
  }
}
