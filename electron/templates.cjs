'use strict';
/**
 * Your own templates (0.35.0): one file per template in a folder the user can see, back up and hand to someone,
 * Documents\AlmostCAD\Templates\<kind folder>\<name>.actemplate - the same library for every program of the suite.
 * Pure Node (no Electron) for node:test; register() wires one program's channels (`<prefix>templates:*`).
 *
 * A template file is JSON (src/io/templates.js makes and checks it, its copy in AlmostPDF too):
 *   { format: 'almost-template', version: 1, kind, name, description, created, modified, program, preview (a small
 *     PNG data URL), data (the kind's own: an AlmostPDF page set as base64 PDF, an AlmostCAD sheet, a design...) }
 *
 * Kinds and their folders: pdf (PDF Pages), drawing (Drawings), design (Designs), takeoff (Takeoff Exports).
 */
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');

const EXT = '.actemplate';
const MAX_BYTES = 200 * 1024 * 1024;
const KINDS = { pdf: 'PDF Pages', drawing: 'Drawings', design: 'Designs', takeoff: 'Takeoff Exports' };
const WINDOWS_DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])$/i;

/** A template's name as a file name Windows takes ("<name>.actemplate"). */
function fileNameFor(name) {
  let base = String(name ?? '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 100);
  if (!base) base = 'Template';
  if (base.startsWith('.') || WINDOWS_DEVICE.test(base.split('.')[0].trim())) base = `_${base}`;
  return `${base}${EXT}`;
}

function kindDir(root, kind) {
  if (!Object.prototype.hasOwnProperty.call(KINDS, kind)) throw new TypeError(`templates: unknown kind "${kind}"`);
  return path.join(root, KINDS[kind]);
}

/** The absolute path of a template file in its kind's folder: a bare "<name>.actemplate", nothing else. */
function resolveFile(root, kind, file) {
  const f = String(file ?? '');
  if (!f || f !== path.basename(f) || f.includes('..') || !f.toLowerCase().endsWith(EXT)) throw new TypeError(`templates: not a template file "${f}"`);
  return path.join(kindDir(root, kind), f);
}

/** A template file's JSON checked (enough for the list; the program checks its own data). */
function check(t, kind) {
  if (!t || typeof t !== 'object' || t.format !== 'almost-template') throw new Error('not an AlmostCAD template file');
  if (kind && t.kind !== kind) throw new Error(`this is a template for ${t.kind === 'pdf' ? 'AlmostPDF' : t.kind}, not here`);
  if (typeof t.name !== 'string' || !t.name.trim()) throw new Error('the template has no name');
  return t;
}

/** Every template of a kind: [{ file, name, description, modified, created, size, preview, program }], by name. */
async function list(root, kind) {
  const dir = kindDir(root, kind);
  let names = [];
  try { names = await fsp.readdir(dir); } catch { return { folder: dir, items: [], problems: [] }; }
  const items = [];
  const problems = [];
  for (const file of names.filter((n) => n.toLowerCase().endsWith(EXT)).sort((a, b) => a.localeCompare(b))) {
    try {
      const p = path.join(dir, file);
      const st = await fsp.stat(p);
      if (!st.isFile() || st.size > MAX_BYTES) continue;
      const t = check(JSON.parse(await fsp.readFile(p, 'utf8')), kind);
      items.push({ file, name: t.name, description: String(t.description || ''), created: t.created || '', modified: t.modified || '', program: t.program || '', preview: typeof t.preview === 'string' && t.preview.startsWith('data:image/') ? t.preview : '', size: st.size });
    } catch (err) {
      problems.push({ file, error: String(err.message || err) });
    }
  }
  return { folder: dir, items, problems };
}

async function read(root, kind, file) {
  const p = resolveFile(root, kind, file);
  const st = await fsp.stat(p);
  if (st.size > MAX_BYTES) throw new Error('the template file is too big');
  return check(JSON.parse(await fsp.readFile(p, 'utf8')), kind);
}

async function writeAtomic(p, text) {
  await fsp.mkdir(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmp, text);
  await fsp.rename(tmp, p);
}

/**
 * Saves a template: a new name gets its own file; a name taken refuses ({ exists: true, file }) unless `overwrite`
 * (the same file replaced) - or `file` names the one being changed (Rename / Update).
 */
async function save(root, t, { overwrite = false, file = null } = {}) {
  check(t);
  const text = JSON.stringify(t);
  if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('the template is too big (over 200 MB)');
  const dir = kindDir(root, t.kind);
  const want = fileNameFor(t.name);
  const target = path.join(dir, want);
  if (file) {
    const old = resolveFile(root, t.kind, file);
    if (old.toLowerCase() !== target.toLowerCase() && fs.existsSync(target) && !overwrite) return { exists: true, file: want };
    await writeAtomic(target, text);
    if (old.toLowerCase() !== target.toLowerCase() && fs.existsSync(old)) await fsp.unlink(old);
    return { file: want, path: target };
  }
  if (fs.existsSync(target) && !overwrite) return { exists: true, file: want };
  await writeAtomic(target, text);
  return { file: want, path: target };
}

/** A free file name in the folder for a template brought in ("Name (2).actemplate"). */
function freeName(dir, file) {
  let to = path.join(dir, file);
  for (let k = 2; fs.existsSync(to); k++) to = path.join(dir, file.replace(new RegExp(`\\${EXT}$`, 'i'), ` (${k})${EXT}`));
  return to;
}

/**
 * The IPC handlers of one program: `${prefix}templates:list|read|save|delete|import|export|folder`. deps: { ipcMain,
 * shell, dialog, root() (the Templates folder), trusted(event), parent(event) (the window for dialogs), showOpen,
 * showSave (smoke-mode stand-ins) }.
 */
function register({ ipcMain, shell, root, trusted, parent, showOpen, showSave, prefix = '' }) {
  const h = (name, fn) => ipcMain.handle(`${prefix}templates:${name}`, async (event, ...args) => {
    if (!trusted(event)) throw new Error(`${prefix}templates:${name}: untrusted sender`);
    return fn(event, ...args);
  });
  const o = (v) => (v && typeof v === 'object' ? v : {});
  h('list', (e, kind) => list(root(), String(kind)));
  h('read', (e, kind, file) => read(root(), String(kind), String(file)));
  h('save', (e, t, opts) => save(root(), t, { overwrite: !!o(opts).overwrite, file: o(opts).file ? String(o(opts).file) : null }));
  h('delete', async (e, kind, file) => {
    const p = resolveFile(root(), String(kind), String(file));
    await fsp.access(p);
    // never gone for good: the Recycle Bin, else a Deleted folder beside them
    try {
      await shell.trashItem(p);
      return { trashed: true };
    } catch {
      const bin = path.join(path.dirname(p), 'Deleted');
      await fsp.mkdir(bin, { recursive: true });
      await fsp.rename(p, freeName(bin, path.basename(p)));
      return { trashed: false };
    }
  });
  h('import', async (e, kind) => {
    const k = String(kind);
    const r = await showOpen(parent(e), { title: 'Bring In a Template', properties: ['openFile', 'multiSelections'], filters: [{ name: 'AlmostCAD template (*.actemplate)', extensions: ['actemplate'] }] });
    if (!r || r.canceled || !r.filePaths?.length) return { files: [] };
    const files = [];
    const errors = [];
    for (const src of r.filePaths) {
      try {
        const st = await fsp.stat(src);
        if (st.size > MAX_BYTES) throw new Error('too big');
        check(JSON.parse(await fsp.readFile(src, 'utf8')), k);
        const to = freeName(kindDir(root(), k), path.basename(src).toLowerCase().endsWith(EXT) ? path.basename(src) : `${path.basename(src)}${EXT}`);
        await fsp.mkdir(path.dirname(to), { recursive: true });
        await fsp.copyFile(src, to);
        files.push(path.basename(to));
      } catch (err) {
        errors.push(`${path.basename(src)}: ${err.message || err}`);
      }
    }
    return { files, errors };
  });
  h('export', async (e, kind, file) => {
    const p = resolveFile(root(), String(kind), String(file));
    const r = await showSave(parent(e), { title: 'Save a Copy of the Template', defaultPath: path.basename(p), filters: [{ name: 'AlmostCAD template (*.actemplate)', extensions: ['actemplate'] }] });
    if (!r || r.canceled || !r.filePath) return null;
    await fsp.copyFile(p, r.filePath);
    return { path: r.filePath };
  });
  h('folder', async (e, kind) => {
    const dir = kindDir(root(), String(kind));
    await fsp.mkdir(dir, { recursive: true });
    const err = await shell.openPath(dir);
    return { folder: dir, opened: !err };
  });
}

module.exports = { EXT, KINDS, fileNameFor, resolveFile, kindDir, check, list, read, save, register };
