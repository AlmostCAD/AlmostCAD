'use strict';
/**
 * What the page may read and write on disk through the host (main process side). The page shows files from outside, so
 * it is treated as able to go wrong: file:read and file:write take only the kinds of file the program itself reads and
 * writes, never a program, a script, a shortcut or a settings file, and never a device or alternate data stream. A file
 * the person picked in a window (Open, Save As) is not limited by this: the window is their own choice.
 * Attachments opened from a PDF (file:openTemp) carry the internet's mark, so the program that opens them treats them
 * as from outside (Protected View, blocked macros), and the old office kinds that hold macros are not opened at all.
 * The hub (AlmostCAD's electron/jdpdf.cjs) can require this same file.
 */
const fsp = require('node:fs/promises');
const path = require('node:path');

/** What readFile opens: drawing sets and markups files, and the digital ID files Sign uses. */
const READ_TYPES = new Set(['pdf', 'fdf', 'xfdf', 'p12', 'pfx']);
/** What writeFile writes: PDFs, markups and form data, takeoff and lists, pictures of pages. */
const WRITE_TYPES = new Set(['pdf', 'fdf', 'xfdf', 'csv', 'txt', 'json', 'xml', 'png', 'jpg', 'jpeg', 'tif', 'tiff', 'gif', 'bmp', 'webp']);
/** Attachment kinds that are never opened from a PDF (they can carry macros): saved, then opened by the person. */
const TEMP_REFUSED = new Set(['doc', 'xls', 'ppt', 'dot', 'xlt', 'pot', 'pps', 'rtf']);

const extOf = (p) => path.win32.extname(path.posix.basename(String(p || ''))).slice(1).toLowerCase();

/** A plain absolute file path (no device, stream or 8.3-style tricks), normalized - else a TypeError. */
function plainPath(p, what, platform = process.platform) {
  if (typeof p !== 'string' || !p || p.includes('\0')) throw new TypeError(`${what}: absolute path required`);
  const P = platform === 'win32' ? path.win32 : path.posix;
  if (!P.isAbsolute(p)) throw new TypeError(`${what}: absolute path required`);
  if (platform === 'win32') {
    // \\?\ and \\.\ device paths, and "file.pdf:stream" alternate data streams
    if (/^\\\\[?.]\\/.test(p) || /^\/\/[?.]\//.test(p)) throw new TypeError(`${what}: not a plain file path`);
    if ((/^[a-z]:/i.test(p) ? p.slice(2) : p).includes(':')) throw new TypeError(`${what}: not a plain file path`);
  }
  const n = P.normalize(p);
  const base = P.basename(n);
  if (!base || /[. ]$/.test(base)) throw new TypeError(`${what}: not a plain file name`);
  return n;
}

/** The path readFile may open, or an Error that says why not. */
function checkRead(p, platform) {
  const n = plainPath(p, 'readFile', platform);
  const ext = extOf(n);
  if (!READ_TYPES.has(ext)) throw new Error(`${path.win32.basename(n)}: AlmostPDF opens PDF files only here`);
  return n;
}

/** The path writeFile may write, or an Error that says why not. */
function checkWrite(p, platform) {
  const n = plainPath(p, 'writeFile', platform);
  const ext = extOf(n);
  if (!WRITE_TYPES.has(ext)) throw new Error(`${path.win32.basename(n)}: AlmostPDF does not write this kind of file`);
  return n;
}

/** The attachment name made safe for a temporary file, or an Error when that kind is not opened. */
function tempName(name) {
  const base = path.win32.basename(path.posix.basename(String(name || ''))).replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 150) || 'attachment';
  return { base, ext: extOf(base), refused: TEMP_REFUSED.has(extOf(base)) };
}

/**
 * Marks a file as from the internet (Windows' Zone.Identifier stream, zone 3), so the program that opens it treats it
 * as from outside. Other systems: nothing to do. -> true when the mark was written.
 */
async function markFromInternet(file, platform = process.platform, write = fsp.writeFile) {
  if (platform !== 'win32') return false;
  try {
    await write(`${file}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=about:internet\r\n');
    return true;
  } catch {
    return false; // (a drive with no streams, FAT32: the file still opens)
  }
}

module.exports = { READ_TYPES, WRITE_TYPES, TEMP_REFUSED, checkRead, checkWrite, tempName, markFromInternet, extOf };
