// Read Spec's two steps as the dialog and AI control both run them (0.90.0): a spec PDF's bytes read into findings
// (spectext.js through AlmostCAD's PDF bundle, then specread.js), and Accept - the plan (specapply.js) put into the takeoff
// job's standards and every construction table of the drawings as one undo step.
//
//   readSpecBytes(bytes, { name, onPage, stop }) -> read (specread.js readSpec's, with scanned, unknown, ocrd - the pages
//       read by OCR, their findings marked ocr - and stoppedAt)
//   acceptSpec(app, read, { choices, note, file }) -> { plan, out: { tables, cells }, label } | { plan, nothing: true }
import { specPdfText } from '../sheet/underlay.js';
import { readSpec } from './specread.js';
import { planSpec, applySpec } from './specapply.js';

const today = () => new Date().toISOString().slice(0, 10);

/** A spec PDF read (see the header). */
export async function readSpecBytes(bytes, { name = 'Spec.pdf', onPage = null, stop = null } = {}) {
  const t = await specPdfText(bytes, { onPage, stop });
  const r = readSpec(t.pages, { name });
  r.scanned = t.scanned;
  r.unknown = t.unknown;
  // (what OCR read is marked: the person checks it against the page)
  r.ocrd = t.ocrd || [];
  const byOcr = new Set(r.ocrd);
  for (const f of r.findings) if (f.boxes.some((b) => byOcr.has(b.n))) f.ocr = true;
  if (stop?.()) r.stoppedAt = t.pages.length;
  return r;
}

/** Accept (see the header): one undo step "Accept from <file>". */
export async function acceptSpec(app, read, { choices = {}, note, file = '' } = {}) {
  const tw = app.takeoffWs;
  if (!tw?.job) throw new Error("Read Spec keeps what is accepted in the takeoff's standards: the design has no takeoff");
  const plan = planSpec(read, { job: tw.job, data: app.doc.data, choices: { ...choices, ...(typeof note === 'string' ? { note } : {}) } });
  if (!plan.changes) return { plan, nothing: true };
  const label = `Accept from ${file || 'the spec'}`;
  let out = { tables: 0, cells: 0 };
  tw.edit(label, (t, data) => {
    const job = JSON.parse(JSON.stringify(t.job));
    out = applySpec(job, data, plan, { file, at: today() });
    t.job = job;
  });
  tw.fromDoc();
  app.drawingWs?.ductEdited?.();
  return { plan, out, label };
}
