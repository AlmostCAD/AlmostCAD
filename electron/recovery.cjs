'use strict';
/**
 * Recovery copies of unsaved work (the e-hub batch): every program of the hub keeps a copy of each document with
 * unsaved changes in a folder of its own — AlmostCAD in userData/autosave (<id>.ac3d, older <id>.jdcad), AlmostPDF in
 * its settings folder's recovery/ (%APPDATA%\JD PDF\recovery, <id>.pdf: shared with the standalone AlmostPDF),
 * AlmostTakeoff in userData/jdtakeoff/recovery (<id>.json: the set, its review, where it was) — written every 60 s while there is
 * something new and when another tab is shown, always through a temp file and a rename. Beside each copy a
 * <id>.meta.json says what it is: { name, path (the file it was last saved to, '' = never saved), time, ...extra }.
 * A clean save or close takes the copy away, so what is found at the next start is work a crash (or a kill) left: the
 * program asks per document — open the recovered copy, open the last saved file, or discard. Each meta also names the
 * process that wrote it (pid): a copy another running program keeps up to date (the standalone AlmostPDF and the hub's
 * PDF tab share a folder) is not offered — only those whose writer is gone.
 *
 * Pure enough for node:test: the store is a folder and a writer.
 */
const fsp = require('node:fs/promises');
const path = require('node:path');

const RECOVERY_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const WINDOWS_DEVICE_NAME = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
const META = '.meta.json';
const MAX_META_TEXT = 1000;

/** An id usable as a file name, or a TypeError. */
function checkId(id) {
  if (typeof id !== 'string' || !RECOVERY_ID.test(id) || WINDOWS_DEVICE_NAME.test(id)) throw new TypeError('recovery id must match [A-Za-z0-9][A-Za-z0-9._-]{0,79}');
  return id;
}

/** What a page may say about a copy: short strings and numbers only (nothing else reaches the file). */
function cleanMeta(meta) {
  const out = {};
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return out;
  for (const [k, v] of Object.entries(meta)) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,30}$/.test(k) || k === 'time' || k === 'pid' || k === 'exe') continue;
    if (typeof v === 'string') out[k] = v.slice(0, MAX_META_TEXT);
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v;
  }
  return out;
}

/**
 * The program file name of a running process ('AlmostCAD.exe', 'node'), or null when it cannot be told. Windows asks
 * tasklist, Linux reads /proc, macOS asks ps.
 */
function processImage(pid, platform = process.platform) {
  try {
    if (platform === 'win32') {
      const out = require('node:child_process').execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true, timeout: 4000 });
      const m = /^"([^"]+)","(\d+)"/m.exec(out);
      return m && Number(m[2]) === pid ? m[1] : null;
    }
    if (platform === 'linux') return path.basename(require('node:fs').readlinkSync(`/proc/${pid}/exe`));
    const out = require('node:child_process').execFileSync('ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf8', timeout: 4000 }).trim();
    return out ? path.basename(out) : null;
  } catch {
    return null;
  }
}

/**
 * Whether the program that wrote a copy is still running: its pid is there (signal 0 only asks) and - when the copy
 * names its program (`exe`, since 0.112) - that pid is still that program. After a crash Windows gives pids out again:
 * a copy whose pid now belongs to another program was hidden for good before. A program that cannot be told (no access)
 * counts as the writer (the copy waits rather than being offered twice).
 */
function pidAlive(pid, exe = '', imageOf = processImage) {
  try {
    process.kill(pid, 0);
  } catch (err) {
    if (!(err && err.code === 'EPERM')) return false; // EPERM: there, but not ours to signal
  }
  if (typeof exe !== 'string' || !exe) return true;
  const img = imageOf(pid);
  return img === null || img.toLowerCase() === exe.toLowerCase();
}

async function plainWrite(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, data);
  await fsp.rename(tmp, file);
}

class RecoveryStore {
  /**
   * dir: the folder; ext: the copy's extension ('.pdf'); oldExts: extensions still read (and removed with it);
   * writeAtomic(file, data): the program's own writer (temp file, fsync, rename) — a plain temp + rename by default.
   */
  constructor(dir, { ext, oldExts = [], writeAtomic = plainWrite, pid = process.pid, alive = pidAlive, exe = path.basename(process.execPath) } = {}) {
    if (!ext || !ext.startsWith('.')) throw new TypeError('RecoveryStore: ext like ".pdf" required');
    this.dir = dir;
    this.ext = ext;
    this.exts = [ext, ...oldExts];
    this.writeAtomic = writeAtomic;
    this.pid = pid;
    this.alive = alive;
    this.exe = exe;
  }

  /** The id of a copy's file name ('' when it is not one: a meta file, a temp file, something else). */
  idOf(name) {
    const n = String(name || '');
    if (n.toLowerCase().endsWith(META)) return ''; // a copy's meta (a .json copy's too)
    const e = this.exts.find((x) => n.toLowerCase().endsWith(x));
    const id = e ? n.slice(0, -e.length) : '';
    return RECOVERY_ID.test(id) && !WINDOWS_DEVICE_NAME.test(id) ? id : '';
  }

  /** Writes a copy and its meta (the copy first: a meta never names a copy that is not there). -> {id, time, size}. */
  async write(id, data, meta = {}) {
    checkId(id);
    const time = Date.now();
    await fsp.mkdir(this.dir, { recursive: true });
    await this.writeAtomic(path.join(this.dir, `${id}${this.ext}`), data);
    for (const e of this.exts.slice(1)) await fsp.rm(path.join(this.dir, `${id}${e}`), { force: true }).catch(() => {});
    await this.writeAtomic(path.join(this.dir, `${id}${META}`), JSON.stringify({ ...cleanMeta(meta), time, pid: this.pid, exe: this.exe }));
    return { id, time, size: typeof data === 'string' ? Buffer.byteLength(data) : data.byteLength };
  }

  /** The meta of a copy ({} when it has none: a copy written before metas, or a meta that did not get written). */
  async meta(id) {
    try {
      const m = JSON.parse(await fsp.readFile(path.join(this.dir, `${checkId(id)}${META}`), 'utf8'));
      return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
    } catch {
      return {};
    }
  }

  /**
   * Every copy, newest first: [{id, time, size, file, name, path, ...meta}] (+ data as a Buffer with {data: true},
   * text with {text: true}). Two copies of one id (an old extension): the newer.
   */
  async list({ data = false, text = false, all = false } = {}) {
    let names;
    try {
      names = await fsp.readdir(this.dir);
    } catch {
      return [];
    }
    const byId = new Map();
    for (const n of names) {
      const id = this.idOf(n);
      if (!id) continue;
      try {
        const file = path.join(this.dir, n);
        const st = await fsp.stat(file);
        if (!st.isFile()) continue;
        const cur = byId.get(id);
        if (!cur || st.mtimeMs > cur.time) byId.set(id, { id, time: st.mtimeMs, size: st.size, file });
      } catch {
        /* vanished: skip */
      }
    }
    const out = [];
    for (const e of byId.values()) {
      const m = await this.meta(e.id);
      // kept up to date by another program that is still running: not left by a crash (all: true lists it anyway)
      if (!all && Number.isInteger(m.pid) && m.pid !== this.pid && this.alive(m.pid, typeof m.exe === 'string' ? m.exe : '')) continue;
      const row = { ...m, ...e, name: typeof m.name === 'string' ? m.name : '', path: typeof m.path === 'string' ? m.path : '' };
      if (data || text) {
        try {
          const buf = await fsp.readFile(e.file);
          if (text) row.text = buf.toString('utf8').replace(/^﻿/, '');
          else row.data = buf;
        } catch {
          continue;
        }
      }
      out.push(row);
    }
    return out.sort((a, b) => b.time - a.time);
  }

  /** One copy: {id, data (Buffer), ...meta} or null. */
  async read(id) {
    checkId(id);
    const rows = await this.list({ all: true });
    const r = rows.find((x) => x.id === id);
    if (!r) return null;
    try {
      return { ...r, data: await fsp.readFile(r.file) };
    } catch {
      return null;
    }
  }

  /** Takes a copy (every extension) and its meta away. */
  async clear(id) {
    checkId(id);
    for (const e of [...this.exts, META]) await fsp.rm(path.join(this.dir, `${id}${e}`), { force: true });
    return true;
  }
}

module.exports = { RecoveryStore, RECOVERY_ID, checkId, cleanMeta, pidAlive, processImage };
