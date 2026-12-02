// STEP files in their own units (0.10). OpenCascade reads a STEP into millimetres unless told otherwise, and JDCAD's
// numbers are inches: a file is read with xstep.cascade.unit = INCH so a part drawn in inches or in millimetres comes
// in at its real size. Insert STEP features saved before 0.10 read the numbers as they are (`units: 'raw'`), so an old
// design keeps what it had. The setting is process-wide: set for the read, put back after it.
import { R } from './occ.js';

let seq = 0;

/** A STEP text as one shape, in inches ('file': the file's own unit converted; 'raw': its numbers taken as inches). */
export function readStep(text, { units = 'file' } = {}) {
  if (!text || typeof text !== 'string') throw new Error('Missing STEP data');
  const oc = R.getOC();
  const name = `/jdcad-read-${++seq}.step`;
  oc.FS.writeFile(name, new TextEncoder().encode(text));
  const reader = new oc.STEPControl_Reader();
  // the unit can only be set once a reader exists; 'raw' keeps OCCT's millimetre default (the pre-0.10 behaviour)
  oc.Interface_Static.SetCVal('xstep.cascade.unit', units === 'raw' ? 'MM' : 'INCH');
  try {
    if (reader.ReadFile(name) !== oc.IFSelect_ReturnStatus.IFSelect_RetDone) throw new Error('Not a readable STEP file');
    const progress = new oc.Message_ProgressRange();
    reader.TransferRoots(progress);
    progress.delete?.();
    const one = reader.OneShape();
    if (!one || one.IsNull()) throw new Error('The STEP file has no shape in it');
    return R.cast(one);
  } finally {
    oc.Interface_Static.SetCVal('xstep.cascade.unit', 'MM');
    reader.delete();
    try { oc.FS.unlink(name); } catch { /* gone */ }
  }
}

/** A STEP text of shapes [{shape, name}] whose numbers are inches, labelled inches (so other programs read it right). */
export async function writeStep(shapes) {
  const blob = R.exportSTEP(shapes, { unit: 'INCH', modelUnit: 'INCH' });
  try { return await blob.text(); } finally { R.getOC().Interface_Static.SetCVal('xstep.cascade.unit', 'MM'); }
}
