'use strict';
/**
 * The PDF files of a folder and its sub-folders (Batch Process, AlmostPDF 0.7.0): `listPdfsDeep(dir)` -> [{ path, name, size,
 * folder }] - folder = the sub-folder it is in, relative to dir ('' for dir itself); each folder's own files first (by name,
 * numbers in order), then its sub-folders. Links to folders are not followed (no loops); 8 folders deep and 5000 files at most.
 * Plain Node (no Electron), so the hub's electron/jdpdf.cjs can require the same file, and a Node test can run it.
 */
const fsp = require('node:fs/promises');
const path = require('node:path');

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });

async function listPdfsDeep(dir, { maxDepth = 8, maxFiles = 5000 } = {}) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) throw new TypeError('listPdfsDeep: absolute folder required');
  const out = [];
  async function walk(d, rel, depth) {
    let entries;
    try {
      entries = (await fsp.readdir(d, { withFileTypes: true })).sort(byName);
    } catch {
      return; // a folder that cannot be read is passed over
    }
    for (const e of entries) {
      if (out.length >= maxFiles) return;
      if (!e.isFile() || path.extname(e.name).toLowerCase() !== '.pdf') continue;
      const full = path.join(d, e.name);
      try {
        out.push({ path: full, name: e.name, size: (await fsp.stat(full)).size, folder: rel });
      } catch { /* gone */ }
    }
    if (depth >= maxDepth) return;
    for (const e of entries) if (e.isDirectory() && out.length < maxFiles) await walk(path.join(d, e.name), rel ? path.join(rel, e.name) : e.name, depth + 1);
  }
  await walk(dir, '', 0);
  return out;
}

module.exports = { listPdfsDeep };
