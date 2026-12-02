// The file types of an AlmostCAD design (pure; the desktop shell's electron/main.cjs keeps the same two extensions).
//   .ac3d    what a new design saves as ("AlmostCAD Design")
//   .jdcad   what JDcad saved: still opened, and a design opened from one saves back to that same file; Save As offers .ac3d
// Both hold the same JSON (format id 'jdcad', see src/doc/document.js: it never changes, so old files keep opening).

export const DESIGN_EXT = '.ac3d';
export const OLD_DESIGN_EXT = '.jdcad';
export const DESIGN_EXTS = [DESIGN_EXT, OLD_DESIGN_EXT];

/** Save As: new designs are .ac3d. */
export const SAVE_FILTER = { name: 'AlmostCAD Design (*.ac3d)', extensions: ['ac3d'] };
/** Open: both kinds. */
export const OPEN_FILTER = { name: 'AlmostCAD Design (*.ac3d;*.jdcad)', extensions: ['ac3d', 'jdcad'] };

const lastPart = (p) => String(p ?? '').split(/[\\/]/).pop();

/** True for a name or path that ends in .ac3d or .jdcad (any case). */
export const isDesignFile = (name) => DESIGN_EXTS.some((e) => String(name ?? '').toLowerCase().endsWith(e));

/** The design's name from a file name or path: directory and a .ac3d / .jdcad ending dropped ("C:\\x\\Roof Curb.jdcad" -> "Roof Curb"). */
export function designName(fileOrName) {
  const n = lastPart(fileOrName);
  const ext = DESIGN_EXTS.find((e) => n.toLowerCase().endsWith(e));
  return ext ? n.slice(0, -ext.length) : n;
}

/** What Save As offers as the file name: the design's name with .ac3d (also for a design that was opened from a .jdcad). */
export const saveAsName = (docName) => `${designName(docName) || 'Untitled'}${DESIGN_EXT}`;
