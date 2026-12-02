// Paths the AI-control tools write to (the automation API's checkPath): every file a tool writes is checked here first,
// so a tool call can only write the kinds of file that tool makes, under a name Windows accepts. Pure (tested in Node).

/** A refusal the tool returns as its answer (not a fault of the program). */
export class AutomationError extends Error {}
const fail = (msg) => { throw new AutomationError(msg); };

/** Extensions of files that are not what a tool writes (a path naming one is refused rather than given ".png" on top). */
export const OTHER_FILE_KINDS = new Set(('bmp gif tif tiff webp svg ico heic jfif png jpg jpeg pdf txt rtf doc docx xls xlsx csv json xml html htm md '
  + 'dxf dwg step stp iges igs stl obj 3mf sat x_t f3d ac3d jdcad sldprt ipt hdr exr zip 7z rar mp4 mov avi mp3 wav exe bat js py '
  + 'ifc cmd com scr msi ps1 vbs vbe wsf wsh hta lnk url reg dll cpl jar').split(' '));

/**
 * An absolute file path with one of `exts` (the first is added when the name has none of them). Refused: a relative
 * path, a folder, a Windows device name (CON, NUL, COM1 ...), a device or stream path (\\?\, \\.\, name:stream), < > : " | ? *,
 * and a name that ends in another kind of file's extension ("photo.bmp" for a PNG). Any other last part of a name is
 * the name's own ("Smith.Co" becomes "Smith.Co.png").
 */
export function checkPath(p, exts0) {
  const exts = [...new Set(exts0)];
  const s = String(p ?? '').trim();
  if (!s) fail('path: an absolute file path on this PC');
  if (/^\\\\[?.]\\/.test(s)) fail(`path: "${s}" is a device path: give a file's path (for example C:\\Users\\<you>\\Desktop\\part${exts[0]})`);
  if (!/^([a-zA-Z]:[\\/]|\\\\[^\\]|\/)/.test(s)) fail(`path: "${s}" is not absolute (for example C:\\Users\\<you>\\Desktop\\part${exts[0]})`);
  // a file, named as Windows accepts: not a folder (a path ending in \ or /), no device name (CON, NUL, COM1 …), none of
  // < > : " | ? * in its name, and no other kind of file's extension (".bmp" would become "name.bmp.png")
  if (/[\\/]$/.test(s)) fail(`path: "${s}" is a folder: give the file's name too (for example ${s}part${exts[0]})`);
  const name = s.slice(Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/')) + 1);
  if (/[<>:"|?*\u0000-\u001f]/.test(name)) fail(`path: "${name}" is not a name Windows accepts (no < > : " | ? *)`);
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.[^.]*)*$/i.test(name.replace(/[. ]+$/, ''))) fail(`path: "${name}" is a name Windows keeps for a device: choose another name`);
  if (exts.some((e) => s.toLowerCase().endsWith(e))) return s;
  const other = /\.([a-z0-9_]{1,5})$/i.exec(name);
  if (other && OTHER_FILE_KINDS.has(other[1].toLowerCase())) fail(`path: a ${exts.join(' or ')} file (not .${other[1]})`);
  return `${s}${exts[0]}`;
}
