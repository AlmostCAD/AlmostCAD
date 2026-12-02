// (0.116.0 m116) SIMULATION > RESULTS > REPORT > Promote to Mesh Body: a Shape Optimization's smoothed shape (as the
// RESULTS panel's Threshold shows it) put in the design as a mesh body. It is the mesh import's own step (type 'mesh',
// the triangles kept as a design asset in inches, src/kernel/features/meshes.js): the browser's Meshes folder shows it,
// Convert Mesh makes it a solid, Move/Copy and Delete take it, the timeline edits it as Insert Mesh. One undo step.
// Export Shape… (the STL file) stays beside it.
import { packMeshes } from '../io/meshfiles.js';
import { uid } from '../core/events.js';
import { activeStudy } from './doc.js';

/** The shape a promote would take: {surface, study} or null with why. */
export function promotable(app) {
  const ws = app.simWs, run = ws?.run;
  if (!run?.ok || !run.shape) return { why: 'Solve a Shape Optimization study first' };
  const surface = ws.view?.surface || run.shape;
  if (!surface?.indices?.length) return { why: 'The shape at this threshold has no triangles: lower the Threshold' };
  return { surface, study: activeStudy(app.doc.data) };
}

/** The packed mesh asset of a shape surface ({positions, indices} in inches). */
export function shapeAsset(surface, name) {
  return packMeshes({ format: 'stl', unit: 'in', objects: [{ name, pos: Float32Array.from(surface.positions), idx: Uint32Array.from(surface.indices) }] });
}

/** Promote: -> { feature, body } (the new step's id and the mesh body's name). Throws in words when there is no shape. */
export async function promoteMesh(app, { name = null } = {}) {
  const p = promotable(app);
  if (p.why) throw new Error(p.why);
  const nm = String(name || `${p.study?.name || 'Study'} shape`).trim() || 'Shape';
  let fid = null;
  await app.commit(`Promote ${nm}`, (doc) => {
    const f = { id: uid('mesh'), type: 'mesh', name: doc.nextName('Mesh'), asset: doc.putAsset(shapeAsset(p.surface, nm)), units: 'in', up: 'z', center: false, fileName: nm, fromStudy: p.study?.id || null };
    doc.addFeature(f);
    fid = f.id;
  }, app.doc.marker);
  return { feature: fid, body: nm };
}
