'use strict';
/**
 * Which files a program's page may read and write through the hub (0.112, the code review): a page shows files from
 * outside (a PDF, a DXF), so it is treated as able to go wrong, and file:read / file:write take only
 *   - a file the person picked in a window (Open, Save As, Add Files), dropped on the page, or opened from Home, Open
 *     Recent, a start-up argument or an AI app's open (main hands those over itself),
 *   - a file in a folder the person picked (Folder…: Batch Process, Split into, Add Folder),
 *   - a new file beside a file the person opened (Split, Extract and Batch write next to it); the program decides which
 *     kinds may be read beside one (AlmostPDF: another PDF of the set, a link from one sheet to the next).
 * The page can never grant itself anything: grants come from the main process (its dialogs, its own hand-overs) and from
 * the preload's pathForFile (a real dropped File only). What the person picked in a window is remembered across starts
 * in the program's own settings folder (`file`), so a folder picked yesterday (the remembered output folder) still works;
 * the rest lasts while the hub runs. The kinds of file each call takes are checked apart (pdffilegate.cjs).
 * Pure Node (tests run it).
 */
const fs = require('node:fs');
const path = require('node:path');

const KEEP_MAX = 400;

class FileGrants {
  /**
   * file: where the picks are remembered ('' = nowhere); platform: path rules (win32: letter case does not count); never:
   * folders the page never reads or writes in, whatever was granted (the program's own settings: prefs, recent, this file).
   */
  constructor({ file = '', platform = process.platform, never = [] } = {}) {
    this.file = file;
    this.win = platform === 'win32';
    this.P = this.win ? path.win32 : path.posix;
    this.files = new Map(); // key -> path
    this.readOnly = new Map(); // key -> path: may be read, never written (a PDF a link the person clicked points at)
    this.folders = new Map();
    this.kept = { files: [], folders: [] };
    this.never = never.filter((d) => typeof d === 'string' && this.P.isAbsolute(d)).map((d) => this.P.resolve(d));
    if (file) this.load();
  }

  key(p) { const n = this.P.resolve(String(p)); return this.win ? n.toLowerCase() : n; }
  norm(p) {
    if (typeof p !== 'string' || !p || p.includes('\0') || !this.P.isAbsolute(p)) return null;
    return this.P.resolve(p);
  }

  load() {
    try {
      const o = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const f of Array.isArray(o.files) ? o.files : []) if (this.norm(f)) { this.files.set(this.key(f), this.norm(f)); this.kept.files.push(this.norm(f)); }
      for (const d of Array.isArray(o.folders) ? o.folders : []) if (this.norm(d)) { this.folders.set(this.key(d), this.norm(d)); this.kept.folders.push(this.norm(d)); }
    } catch { /* none yet, or unreadable: nothing remembered */ }
  }

  save() {
    if (!this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.kept, null, 1));
      fs.renameSync(tmp, this.file);
    } catch { /* the grant still holds for this run */ }
  }

  remember(list, n) {
    const k = this.key(n);
    const at = list.findIndex((x) => this.key(x) === k);
    if (at >= 0) list.splice(at, 1);
    list.unshift(n);
    list.length = Math.min(list.length, KEEP_MAX);
    this.save();
  }

  /** A file the page may read and write from now on. keep: the person picked it in a window (remembered). */
  grantFile(p, { keep = false } = {}) {
    const n = this.norm(p);
    if (!n) return null;
    this.files.set(this.key(n), n);
    if (keep) this.remember(this.kept.files, n);
    return n;
  }

  /** A file the page may read but never write, and that grants nothing beside it (a link's target, opened on a click). */
  grantRead(p) {
    const n = this.norm(p);
    if (!n) return null;
    this.readOnly.set(this.key(n), n);
    return n;
  }

  /** A folder whose files (sub-folders too) the page may read and write. */
  grantFolder(p, { keep = false } = {}) {
    const n = this.norm(p);
    if (!n) return null;
    this.folders.set(this.key(n), n);
    if (keep) this.remember(this.kept.folders, n);
    return n;
  }

  /** Whether `p` is `dir` or inside it. */
  inside(dir, p) {
    const rel = this.P.relative(this.key(dir), this.key(p));
    return rel === '' || (!!rel && !rel.startsWith('..') && !this.P.isAbsolute(rel));
  }

  /** A folder the page may list (Combine Files > Add Folder, Batch Process): a picked folder or one inside it. */
  mayList(dir) {
    const n = this.norm(dir);
    return !!n && !this.barred(n) && [...this.folders.values()].some((d) => this.inside(d, n));
  }

  /** Inside a folder the page never touches. */
  barred(n) { return this.never.some((d) => this.inside(d, n)); }

  mayRead(p) {
    const n = this.norm(p);
    if (!n || this.barred(n)) return false;
    return this.readOnly.has(this.key(n)) || this.granted(n);
  }

  /** A file granted for reading and writing, or one in a picked folder. */
  granted(n) {
    if (this.files.has(this.key(n))) return true;
    return [...this.folders.values()].some((d) => this.inside(d, n) && this.key(d) !== this.key(n));
  }

  /** In the folder of a file the person opened (a sheet of the same set beside it). */
  besideOpened(p) {
    const n = this.norm(p);
    if (!n || this.barred(n)) return false;
    const dir = this.key(this.P.dirname(n));
    return [...this.files.values()].some((f) => this.key(this.P.dirname(f)) === dir);
  }

  /** mayRead, or a new file in the folder of a file the person opened (written beside it). */
  mayWrite(p) {
    const n = this.norm(p);
    if (!n || this.barred(n)) return false;
    return this.granted(n) || this.besideOpened(n);
  }
}

module.exports = { FileGrants, KEEP_MAX };
