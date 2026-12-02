// (0.113.0 c114i) The files AlmostCAD opens, inserts and writes besides its own designs: solid CAD files (STEP, IGES,
// BREP) and meshes (STL, OBJ, 3MF). Pure: the File > Open and Insert dialogs, drag and drop, the hub's routing and the
// AI tools all ask this one table.
//
//   formatOf(name)       -> 'design' | 'step' | 'iges' | 'brep' | 'stl' | 'obj' | '3mf' | null
//   kindOf(name)         -> 'design' | 'cad' | 'mesh' | null
//   isBinaryFormat(name) -> true when the file is read as bytes (STL may be binary, 3MF is a zip)
//   OPENABLE_FILTER, CAD_FILTER, MESH_FILTER, STEP_FILTER, IGES_FILTER, BREP_FILTER (file dialog filters)
//   LENGTH_UNITS, unitScale(unit) (inches per one unit), unitWord(unit)

export const FORMATS = Object.freeze({
  design: { label: 'AlmostCAD Design', kind: 'design', ext: ['ac3d', 'jdcad'] },
  step: { label: 'STEP', kind: 'cad', ext: ['step', 'stp'] },
  iges: { label: 'IGES', kind: 'cad', ext: ['igs', 'iges'] },
  brep: { label: 'BREP', kind: 'cad', ext: ['brep', 'brp'] },
  stl: { label: 'STL', kind: 'mesh', ext: ['stl'], binary: true },
  obj: { label: 'OBJ', kind: 'mesh', ext: ['obj'] },
  '3mf': { label: '3MF', kind: 'mesh', ext: ['3mf'], binary: true },
});

const BY_EXT = new Map(Object.entries(FORMATS).flatMap(([id, f]) => f.ext.map((x) => [x, id])));

export const extOf = (name) => {
  const m = /\.([A-Za-z0-9]+)$/.exec(String(name ?? '').trim());
  return m ? m[1].toLowerCase() : '';
};
export const formatOf = (name) => BY_EXT.get(extOf(name)) || null;
export const kindOf = (name) => FORMATS[formatOf(name)]?.kind || null;
export const isBinaryFormat = (name) => !!FORMATS[formatOf(name)]?.binary;
/** A file AlmostCAD opens (a design, a CAD file or a mesh). */
export const isOpenable = (name) => !!formatOf(name);

const filterOf = (label, ids) => {
  const ext = ids.flatMap((id) => FORMATS[id].ext);
  return { name: `${label} (${ext.map((x) => `*.${x}`).join(', ')})`, extensions: ext };
};
export const OPENABLE_FILTER = filterOf('All AlmostCAD files', Object.keys(FORMATS));
export const CAD_FILTER = filterOf('CAD files', ['step', 'iges', 'brep']);
export const MESH_FILTER = filterOf('Meshes', ['stl', 'obj', '3mf']);
export const STEP_FILTER = filterOf('STEP', ['step']);
export const IGES_FILTER = filterOf('IGES', ['iges']);
export const BREP_FILTER = filterOf('BREP', ['brep']);
export const STL_FILTER = filterOf('STL', ['stl']);
export const OBJ_FILTER = filterOf('OBJ', ['obj']);
export const THREEMF_FILTER = filterOf('3MF', ['3mf']);

/** Length units a file without units of its own can be read in (and a mesh written in): inches per one unit. */
export const LENGTH_UNITS = Object.freeze({ in: 1, ft: 12, mm: 1 / 25.4, cm: 1 / 2.54, m: 1 / 0.0254, um: 1 / 25400 });
export const UNIT_WORDS = Object.freeze({ in: 'Inch', ft: 'Foot', mm: 'Millimeter', cm: 'Centimeter', m: 'Meter', um: 'Micron' });
export const unitScale = (u) => LENGTH_UNITS[u] ?? 1;
export const unitWord = (u) => UNIT_WORDS[u] || u;
export const isUnit = (u) => Object.hasOwn(LENGTH_UNITS, u);
/** The dialogs' unit options, in the order a person reads them. */
export const UNIT_OPTIONS = Object.freeze(['mm', 'cm', 'm', 'in', 'ft'].map((u) => ({ value: u, label: UNIT_WORDS[u] })));

/** A file's name without its extension (what a body, component or design is called after it). */
export const stem = (name) => String(name ?? '').split(/[\\/]/).pop().replace(/\.[^.]+$/, '') || 'Import';
