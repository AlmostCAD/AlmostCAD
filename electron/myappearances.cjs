'use strict';
/**
 * My Appearances (0.18, the library of your own finishes): one file per finish in a folder the user can see,
 * Documents\JDcad\My Appearances\<name>.json, so the user can back them up, take them to another PC or hand one to someone.
 * Pure Node (no Electron), so node:test runs it; main.cjs wires it to the renderer (appearances:*) and moves a deleted
 * one to the Recycle Bin.
 *
 *   list(dir) -> {folder, items: [{file, record}], problems: [{file, error}]}   every .json there, sorted by name; a
 *     missing folder is an empty library (it is made on the first save)
 *   save(dir, record) -> {folder, file, path}   one at a time, written atomically; a finish already there (the same id)
 *     keeps its file (renamed since: the file keeps its first name),
 *     a new one is named after it ("<name>.json", "<name> (2).json" when another finish has that name)
 *   resolveFile(dir, file) -> absolute path of a finish's file in the folder (a bare "<name>.json", nothing else)
 *   fileNameFor(name) -> a file name Windows accepts
 * The renderer checks every record it reads (src/render/appearanceLayers.js cleanRecord); this side keeps the files
 * sane: JSON objects with an id and a name, at most 64 KB.
 */
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');

const MAX_BYTES = 64 * 1024;
const SCHEMA = 'jdcad.appearance/1';
const ID = /^[a-z0-9][a-z0-9._-]{0,79}$/i;
const WINDOWS_DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])$/i;

/**
 * A finish's name as a file name: characters Windows refuses become "-", no trailing dots or spaces, never a device
 * name (CON, CON.txt, COM1.a.b ... Windows reads only the part before the first dot), never a leading dot (".125
 * Galv" would be a hidden file this folder's list skips: it becomes "_.125 Galv").
 */
function fileNameFor(name) {
  let base = String(name ?? '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 100);
  if (!base) base = 'Appearance';
  if (base.startsWith('.') || WINDOWS_DEVICE.test(base.split('.')[0].trim())) base = `_${base}`;
  return `${base}.json`;
}

/** The absolute path of a finish's file in the folder: a bare "<name>.json" (no folders, no "..") or it throws. */
function resolveFile(dir, file) {
  const f = String(file ?? '');
  if (!f || f !== path.basename(f) || f.includes('\\') || f.includes('/') || !/\.json$/i.test(f) || f.startsWith('.')) throw new TypeError('not a My Appearances file name');
  return path.join(dir, f);
}

async function readRecord(file) {
  const st = await fsp.stat(file);
  if (!st.isFile()) throw new Error('not a file');
  if (st.size > MAX_BYTES) throw new Error('too large for an appearance');
  const text = (await fsp.readFile(file, 'utf8')).replace(/^﻿/, '');
  const o = JSON.parse(text);
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('not an appearance');
  const rec = o.appearance && typeof o.appearance === 'object' ? o.appearance : o;
  if (typeof rec.id !== 'string' || !ID.test(rec.id) || typeof rec.name !== 'string' || !rec.name.trim()) throw new Error('an appearance needs an id and a name');
  return rec;
}

async function list(dir) {
  let names;
  try {
    names = await fsp.readdir(dir);
  } catch {
    return { folder: dir, items: [], problems: [] };
  }
  const items = [], problems = [];
  for (const file of names.sort((a, b) => a.localeCompare(b))) {
    if (!/\.json$/i.test(file) || file.startsWith('.')) continue;   // also the .tmp files of an interrupted write
    try {
      items.push({ file, record: await readRecord(path.join(dir, file)) });
    } catch (e) {
      problems.push({ file, error: e.message || String(e) });
    }
  }
  return { folder: dir, items, problems };
}

let tmpCounter = 0;
async function writeAtomic(file, text) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${(tmpCounter++).toString(36)}.tmp`);
  try {
    await fsp.writeFile(tmp, text);
    await fsp.rename(tmp, file);
  } catch (e) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

// one save at a time: two new finishes with one name must not both take the same free file name
let saving = Promise.resolve();
function save(dir, record) {
  const run = saving.then(() => saveNow(dir, record));
  saving = run.catch(() => {});
  return run;
}

async function saveNow(dir, record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw new TypeError('record must be an appearance');
  if (typeof record.id !== 'string' || !ID.test(record.id)) throw new TypeError('record.id must be letters, digits, ".", "_" or "-"');
  if (typeof record.name !== 'string' || !record.name.trim()) throw new TypeError('record.name is missing');
  const text = JSON.stringify({ schema: SCHEMA, appearance: record }, null, 2);
  if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('That appearance is too large to keep');
  await fsp.mkdir(dir, { recursive: true });
  const { items } = await list(dir);
  // the same finish: its own file again; a new one: its name, numbered past the names other finishes have
  let file = items.find((it) => it.record.id === record.id)?.file;
  if (!file) {
    const taken = new Set((await fsp.readdir(dir)).map((n) => n.toLowerCase()));
    const first = fileNameFor(record.name);
    file = first;
    for (let k = 2; taken.has(file.toLowerCase()); k++) file = first.replace(/\.json$/i, ` (${k}).json`);
  }
  const full = path.join(dir, file);
  await writeAtomic(full, text);
  return { folder: dir, file, path: full };
}

module.exports = { list, save, resolveFile, fileNameFor, SCHEMA };
