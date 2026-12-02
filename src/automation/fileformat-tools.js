// (0.113.0 c114i) The AI tools' side of the file formats round: export iges / brep / stl / 3mf / obj (with the mesh
// refinement) and document open of a STEP, IGES, BREP, STL, OBJ or 3MF file (a new design holding it). Insert CAD File,
// Insert STEP, Insert Mesh and Convert Mesh are add_feature commands (their dialogs' inputs: file, units, assembly,
// up, center, x, y, z, bodies, close, maxHole, keep, flat).
import { AutomationError } from './paths.js';
import { host } from '../io/host.js';
import { FORMATS, formatOf, isUnit } from '../io/formats.js';
import { meshFileData, REFINEMENT, fileRecord, openForeign, MESH_FILE_UNIT } from '../commands/fileformats.js';

export const NEW_EXPORT_FORMATS = ['iges', 'brep', 'stl', '3mf', 'obj'];
export const FOREIGN_EXTS = Object.entries(FORMATS).filter(([id]) => id !== 'design').flatMap(([, f]) => f.ext.map((x) => `.${x}`));
const fail = (msg) => { throw new AutomationError(msg); };
const EXTS = { iges: ['.igs', '.iges'], brep: ['.brep', '.brp'], stl: ['.stl'], '3mf': ['.3mf'], obj: ['.obj'] };

/**
 * The file an export of one of the new formats writes: { data, exts, extra }. ids: the bodies (default every one shown).
 */
export async function exportData(app, { format, ids, units, refinement = 'medium', deviation, normal_deviation, stl_format = 'binary', structure = 'bodies' }, { bodyName }) {
  const index = app.doc.marker - 1;
  if (format === 'iges' || format === 'brep') {
    const solids = ids.filter((id) => app.vp.bodies.get(id)?.kind !== 'mesh');
    const meshes = ids.length - solids.length;
    if (!solids.length) fail('Mesh bodies are written as stl, obj or 3mf (Convert Mesh makes a solid of one for iges / brep / step)');
    const unit = format === 'iges' ? (units === 'mm' ? 'mm' : 'in') : 'mm';
    const r = format === 'iges'
      ? await app.kernel.call('exportIGES', { index, ids: solids, unit, name: app.doc.name, names: Object.fromEntries(solids.map((id) => [id, bodyName(app, id)])) })
      : await app.kernel.call('exportBREP', { index, ids: solids });
    return { data: r.text, exts: EXTS[format], extra: { bodies: solids.map((id) => bodyName(app, id)), units: unit, ...(meshes ? { left_out: `${meshes} mesh bod${meshes === 1 ? 'y' : 'ies'} (write them as stl, obj or 3mf)` } : {}) } };
  }
  // an STL or OBJ carries no unit: written in the unit Insert Mesh reads one in (millimeters), so it comes back its size
  const unit = units ?? MESH_FILE_UNIT;
  if (!isUnit(unit) || unit === 'um') fail('units: in, mm, cm, m or ft');
  let dev, ang;
  if (refinement === 'custom') {
    dev = Number(deviation); ang = Number(normal_deviation ?? 10);
    if (!(dev > 0)) fail('deviation: the surface deviation in inches (more than 0) for refinement custom');
    if (!(ang > 0 && ang <= 90)) fail('normal_deviation: degrees, more than 0 and at most 90');
  } else if (Object.hasOwn(REFINEMENT, refinement)) ({ dev, ang } = REFINEMENT[refinement]);
  else fail('refinement: coarse, medium, fine or custom');
  if (stl_format !== 'binary' && stl_format !== 'ascii') fail('stl_format: binary or ascii');
  if (structure !== 'bodies' && structure !== 'components') fail('structure: bodies or components');
  const out = await meshFileData(app, { format, ids, unit, dev, ang, binary: stl_format !== 'ascii', structure });
  return { data: out.data, exts: EXTS[format], extra: { bodies: ids.map((id) => bodyName(app, id)), triangles: out.triangles, units: unit, refinement } };
}

/** document open of a CAD file or mesh: a new design (a tab of its own) holding it, not saved yet. */
export async function openForeignPath(app, file) {
  let f;
  try { f = await host.openPath(file); } catch (e) { fail(`${file}: ${e.message || e}`); }
  const r = fileRecord(f);
  await openForeign(app, r, { byAutomation: true }); // (0.118.0) an STL or OBJ in mm, as said, not the last unit picked
  return { format: formatOf(file) };
}
