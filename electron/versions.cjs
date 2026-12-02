'use strict';
/**
 * Version history on the user's own drive (0.113.0 c114v): the versions folder of a design file. The rules (numbering,
 * pruning, promote, milestones) are the renderer's (src/doc/versions.js); this module only finds the folder and reads and
 * writes the few names a versions folder holds (v<n>.ac3d, v<n>.png, versions.json). Pure Node (tests run it).
 *
 *   folderFor(designPath, { folder, platform, readIndex }) -> the versions folder:
 *     no folder set:  "<the design's folder>\<name>.versions" (hidden on Windows)
 *     a folder set (Preferences > Versions):  "<folder>\<name>.versions", or "<folder>\<name>-<8 hex>.versions" when that
 *     one already holds another design's versions (two designs of the same name in different folders)
 *   new VersionStore({ writeAtomic, hide, user }) -> list / keep / write / read (each takes { path, folder })
 */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const INDEX_NAME = 'versions.json';
const STORE_NAME = /^(v[1-9]\d{0,6}\.(ac3d|png)|versions\.json)$/;
const DESIGN_EXT = /\.(ac3d|jdcad)$/i;
/** The biggest picture kept (a small picture of the model is a few kilobytes). */
const THUMB_MAX = 2 * 1048576;
/** The biggest design read back (as the hub's own file reads). */
const DESIGN_MAX = 512 * 1048576;

function P(platform) { return platform === 'win32' ? path.win32 : path.posix; }

/** A design file's path as given, checked: absolute, a design file (.ac3d or .jdcad), no NUL. */
function designPath(p, platform = process.platform) {
  const X = P(platform);
  if (typeof p !== 'string' || !p || p.includes('\0') || !X.isAbsolute(p)) throw new TypeError('versions: the design must be an absolute path');
  if (!DESIGN_EXT.test(p)) throw new TypeError('versions: only a design file (.ac3d, .jdcad) has versions');
  return X.resolve(p);
}

const sameFile = (a, b, platform) => (platform === 'win32' ? String(a).toLowerCase() === String(b).toLowerCase() : a === b);

/** The versions folder of a design file (see the top). readIndex(dir) -> the parsed index there or null. */
function folderFor(p, { folder = '', platform = process.platform, readIndex = null } = {}) {
  const X = P(platform);
  const file = designPath(p, platform);
  const name = X.basename(file).replace(DESIGN_EXT, '');
  const set = typeof folder === 'string' ? folder.trim() : '';
  if (!set) return X.join(X.dirname(file), `${name}.versions`);
  if (set.includes('\0') || !X.isAbsolute(set)) throw new TypeError('Preferences > Versions: the versions folder must be a full path (C:\\...)');
  const plain = X.join(X.resolve(set), `${name}.versions`);
  const ix = readIndex ? readIndex(plain) : null;
  if (!ix || !ix.file || sameFile(X.resolve(ix.file), file, platform)) return plain;
  const tag = crypto.createHash('sha256').update(platform === 'win32' ? file.toLowerCase() : file).digest('hex').slice(0, 8);
  return X.join(X.resolve(set), `${name}-${tag}.versions`);
}

function readIndexSync(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, INDEX_NAME), 'utf8')); } catch { return null; }
}

function checkName(name) {
  if (typeof name !== 'string' || !STORE_NAME.test(name)) throw new TypeError(`versions: "${String(name).slice(0, 40)}" is not a versions-folder name`);
  return name;
}

const PNG_URL = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/;

class VersionStore {
  /** writeAtomic(file, data); hide(dir) marks a new folder hidden (Windows); user: who saves (the Windows user name). */
  constructor({ writeAtomic, hide = null, user = '', platform = process.platform } = {}) {
    this.writeAtomic = writeAtomic || ((f, d) => fsp.writeFile(f, d));
    this.hide = hide;
    this.user = user;
    this.platform = platform;
  }

  dir({ path: p, folder = '' }) {
    return folderFor(p, { folder, platform: this.platform, readIndex: readIndexSync });
  }

  async ensure(dir, folderSet) {
    if (fs.existsSync(dir)) return;
    await fsp.mkdir(dir, { recursive: true });
    // beside the design, the folder is hidden (a folder of its own choosing is the person's to see)
    if (!folderSet && this.hide) { try { await this.hide(dir); } catch { /* shown: still works */ } }
  }

  /**
   * -> { dir, exists (the design file is there), mtime, size, user, index (as read, or null), thumbs: { 'v3.png':
   * data URL } }
   */
  async list(o = {}) {
    const file = designPath(o.path, this.platform);
    const dir = this.dir(o);
    let st = null;
    try { st = await fsp.stat(file); } catch { st = null; }
    const index = readIndexSync(dir);
    const thumbs = {};
    let names = [];
    try { names = await fsp.readdir(dir); } catch { names = []; }
    for (const n of names) {
      if (!/^v[1-9]\d{0,6}\.png$/.test(n)) continue;
      try {
        const buf = await fsp.readFile(path.join(dir, n));
        if (buf.length <= THUMB_MAX) thumbs[n] = `data:image/png;base64,${buf.toString('base64')}`;
      } catch { /* a picture that cannot be read: the row shows none */ }
    }
    return { dir, exists: !!st?.isFile(), mtime: st ? st.mtimeMs : 0, size: st ? st.size : 0, user: this.user, index, thumbs };
  }

  /** The design file as it is now kept as version n (before it is replaced). -> { kept, dir } */
  async keep(o = {}) {
    const file = designPath(o.path, this.platform);
    const n = o.n;
    if (!Number.isInteger(n) || n < 1 || n > 9999999) throw new TypeError('versions: a version number is a whole number from 1');
    const dir = this.dir(o);
    if (!fs.existsSync(file)) return { kept: false, dir };
    await this.ensure(dir, !!String(o.folder || '').trim());
    const data = await fsp.readFile(file);
    await this.writeAtomic(path.join(dir, `v${n}.ac3d`), data);
    return { kept: true, dir };
  }

  /**
   * Writes files ({ name, text } or { name, dataUrl } a PNG, or { name, copy: '<another name in the folder>' }), takes
   * `remove` names away, then writes the index (last: a stop part way leaves the old index pointing at files still
   * there). -> { dir, written: n, removed: n }
   */
  async write(o = {}) {
    designPath(o.path, this.platform);
    const dir = this.dir(o);
    await this.ensure(dir, !!String(o.folder || '').trim());
    let written = 0, removed = 0;
    for (const f of Array.isArray(o.files) ? o.files : []) {
      const target = path.join(dir, checkName(f?.name));
      if (typeof f.copy === 'string') {
        const from = path.join(dir, checkName(f.copy));
        if (fs.existsSync(from)) { await this.writeAtomic(target, await fsp.readFile(from)); written++; }
        continue;
      }
      if (typeof f.dataUrl === 'string') {
        const m = PNG_URL.exec(f.dataUrl);
        if (!m || !f.name.endsWith('.png')) throw new TypeError('versions: a picture is a PNG data URL');
        const buf = Buffer.from(m[1], 'base64');
        if (buf.length > THUMB_MAX) throw new RangeError('versions: the picture is too big');
        await this.writeAtomic(target, buf);
        written++;
        continue;
      }
      if (typeof f.text !== 'string' || !f.name.endsWith('.ac3d')) throw new TypeError('versions: a version is design text');
      await this.writeAtomic(target, f.text);
      written++;
    }
    for (const n of Array.isArray(o.remove) ? o.remove : []) {
      checkName(n);
      if (n === INDEX_NAME) continue;
      try { await fsp.rm(path.join(dir, n), { force: true }); removed++; } catch { /* gone already */ }
    }
    if (o.index !== undefined) {
      if (!o.index || typeof o.index !== 'object') throw new TypeError('versions: the index is an object');
      await this.writeAtomic(path.join(dir, INDEX_NAME), JSON.stringify(o.index, null, 1));
    }
    return { dir, written, removed };
  }

  /** A version's design text (name 'v3.ac3d'), or the design file itself (name 'latest'). -> { text } */
  async read(o = {}) {
    const file = designPath(o.path, this.platform);
    const target = o.name === 'latest' ? file : path.join(this.dir(o), checkName(o.name));
    if (!target.endsWith('.ac3d') && !target.toLowerCase().endsWith('.jdcad')) throw new TypeError('versions: only a design is read back');
    const st = await fsp.stat(target).catch(() => null);
    if (!st) throw new Error(o.name === 'latest' ? `${path.basename(file)} is not there any more` : `${o.name} is not in the versions folder any more`);
    if (st.size > DESIGN_MAX) throw new RangeError('versions: the design is too big to read');
    return { text: (await fsp.readFile(target, 'utf8')).replace(/^\uFEFF/, '') };
  }
}

/** Marks a folder hidden on Windows (attrib +h); elsewhere nothing (a name starting with a dot hides one there). */
function hideOnWindows(execFile) {
  return (dir) => new Promise((resolve) => {
    if (process.platform !== 'win32') { resolve(false); return; }
    execFile('attrib', ['+h', dir], { windowsHide: true }, (err) => resolve(!err));
  });
}

/** The ipc handlers ('versions:list' / 'versions:keep' / 'versions:write' / 'versions:read') on `handle`. */
function registerVersions(handle, store) {
  const obj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
  handle('versions:list', (e, o) => store.list(obj(o)));
  handle('versions:keep', (e, o) => store.keep(obj(o)));
  handle('versions:write', (e, o) => store.write(obj(o)));
  handle('versions:read', (e, o) => store.read(obj(o)));
}

module.exports = { VersionStore, folderFor, designPath, registerVersions, hideOnWindows, STORE_NAME, INDEX_NAME };
