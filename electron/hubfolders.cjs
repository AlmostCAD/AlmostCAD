'use strict';
/**
 * The folders Home lists (the hub's own file lists): the person adds a folder, Home shows the files in it that the
 * suite opens, newest first. Pure rules and the one listing function (tested with node:test); electron/main.cjs keeps
 * the folder paths in hub.json and answers 'hub:folders'. Nothing here reads inside a file: a name, a time, a size.
 */
const path = require('node:path');
const fsp = require('node:fs/promises');
const hub = require('./hub.cjs');

/** The most files one folder lists (a folder of thousands never holds Home up) and the most folders kept. */
const MAX_FILES = 200;
const STAT_LIMIT = 5000; // a folder of tens of thousands of files is dated only this far, so Home never hangs on it
const MAX_FOLDERS = 12; // (= the settings file's cap in hub.cjs)

/** Types the suite opens that hub.programForFile does not route (AlmostTakeoff reads these only). */
const TAKEOFF_ONLY = new Set(['.dwg', '.ifc', '.rvt']);

/** Which program opens a file, by its type; null when none does (the file is not listed). */
function programOfFile(file) {
  const ext = path.extname(String(file || '')).toLowerCase();
  if (TAKEOFF_ONLY.has(ext)) return 'takeoff';
  return hub.programForFile(file);
}

/** hub.json's folders, cleaned (the same rule as the settings file's). */
const cleanFolders = (v) => hub.cleanHubPrefs({ folders: v }).folders;

/**
 * One folder's files: { path, name, ok, error, files: [{ path, name, time, size, program }], capped }. Only the folder
 * itself (not the folders inside it); only types a program opens; newest first; at most `cap` files (capped = there were
 * more). A folder that is gone says error 'missing', one that cannot be read says 'unreadable'.
 */
async function listFolder(dir, { cap = MAX_FILES, fs = fsp } = {}) {
  const res = { path: dir, name: path.basename(dir) || dir, ok: false, error: '', files: [], capped: false };
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    res.error = err && err.code === 'ENOENT' ? 'missing' : 'unreadable';
    return res;
  }
  const wanted = entries.filter((e) => e.isFile() && !e.name.startsWith('.') && !e.name.startsWith('~$') && programOfFile(e.name));
  // every file is dated before the cap is taken, so a big folder keeps its newest (dating stops at STAT_LIMIT)
  const files = [];
  for (const e of wanted.slice(0, STAT_LIMIT)) {
    const file = path.join(dir, e.name);
    try {
      const st = await fs.stat(file);
      files.push({ path: file, name: e.name, time: Math.round(st.mtimeMs), size: st.size, program: programOfFile(e.name) });
    } catch { /* gone while listing: not listed */ }
  }
  files.sort((a, b) => b.time - a.time || a.name.localeCompare(b.name));
  res.capped = files.length > cap;
  res.files = files.slice(0, cap);
  res.ok = true;
  return res;
}

/** The file types the Open and Import buttons offer, as dialog filters. */
const OPEN_FILTERS = [
  { name: 'All files AlmostCAD opens', extensions: ['ac3d', 'jdcad', 'pdf', 'jdv', 'svg', 'dxf', 'dwg', 'ifc', 'rvt', 'step', 'stp', 'igs', 'iges', 'brep', 'stl', 'obj', '3mf'] },
  { name: 'AlmostCAD Design (*.ac3d;*.jdcad)', extensions: ['ac3d', 'jdcad'] },
  { name: 'PDF (*.pdf)', extensions: ['pdf'] },
  { name: 'Vector Drawing (*.jdv;*.svg;*.dxf)', extensions: ['jdv', 'svg', 'dxf'] },
  { name: 'Drawing or Building Model (*.dwg;*.ifc;*.rvt)', extensions: ['dwg', 'ifc', 'rvt'] },
];
const IMPORT_FILTERS = [
  { name: 'CAD, Mesh and Drawing Files', extensions: ['step', 'stp', 'igs', 'iges', 'brep', 'stl', 'obj', '3mf', 'dxf', 'svg', 'dwg', 'ifc', 'rvt'] },
  { name: 'CAD Models (*.step;*.stp;*.igs;*.iges;*.brep)', extensions: ['step', 'stp', 'igs', 'iges', 'brep'] },
  { name: 'Meshes (*.stl;*.obj;*.3mf)', extensions: ['stl', 'obj', '3mf'] },
  { name: 'Drawings (*.dxf;*.svg;*.dwg)', extensions: ['dxf', 'svg', 'dwg'] },
  { name: 'Building Models (*.ifc;*.rvt)', extensions: ['ifc', 'rvt'] },
];
const PDF_FILTERS = [{ name: 'PDF (*.pdf)', extensions: ['pdf'] }];
const FILTERS = { open: OPEN_FILTERS, import: IMPORT_FILTERS, pdf: PDF_FILTERS };

module.exports = { MAX_FILES, MAX_FOLDERS, programOfFile, cleanFolders, listFolder, FILTERS };
