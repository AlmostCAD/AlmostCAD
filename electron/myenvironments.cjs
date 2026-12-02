'use strict';
/**
 * My Environments (0.19, Scene Settings > Attach Custom Environment): the .hdr / .exr panoramas the user attaches,
 * one file each in a folder the user can see, Documents\JDcad\My Environments\<name>.hdr|.exr — kept exactly as picked, so the user
 * can back them up, take them to another PC or use them elsewhere. Pure Node (no Electron), so node:test runs it;
 * main.cjs wires it to the renderer (environments:*) and moves a deleted one to the Recycle Bin.
 *
 *   list(dir) -> {folder, items: [{file, size, mtime}], problems: []}   every .hdr / .exr there, sorted by name; a missing
 *     folder is an empty library (it is made on the first add)
 *   add(dir, name, bytes) -> {folder, file, path}   one at a time, written atomically; named after the picked file
 *     ("<name>.hdr", "<name> (2).hdr" when the name is taken), never a name Windows refuses or hides
 *   read(dir, file) -> Buffer    resolveFile(dir, file) -> the absolute path of a file in the folder (a bare name, nothing else)
 *   readPicked(absPath) -> {path, name, bytes}   a .hdr / .exr anywhere (the AI tool's attach by path)
 * The renderer reads every picture before it is added (src/render/envfile.js) and refuses one that is not a panorama.
 */
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');

const MAX_BYTES = 256 * 1024 * 1024;
const EXT = /\.(hdr|exr)$/i;
const WINDOWS_DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])$/i;

/** A picked file's name as a My Environments file name (keeps .hdr / .exr; anything else counts as .hdr). */
function fileNameFor(name) {
  const m = /^(.*?)(\.(?:hdr|exr))?$/i.exec(String(name ?? '').trim());
  const ext = (m[2] || '.hdr').toLowerCase();
  let base = m[1].replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 100);
  if (!base) base = 'Environment';
  if (base.startsWith('.') || WINDOWS_DEVICE.test(base.split('.')[0].trim())) base = `_${base}`;
  return `${base}${ext}`;
}

/**
 * The absolute path of a file in the folder: a bare "<name>.hdr" / ".exr" (no folders, no "..", no name Windows keeps for
 * a device: "CON.hdr" is the console there) or it throws.
 */
function resolveFile(dir, file) {
  const f = String(file ?? '');
  if (!f || f !== path.basename(f) || f.includes('\\') || f.includes('/') || !EXT.test(f) || f.startsWith('.')) throw new TypeError('not a My Environments file name');
  if (WINDOWS_DEVICE.test(f.split('.')[0].trim())) throw new TypeError('not a My Environments file name');
  return path.join(dir, f);
}

async function list(dir) {
  let names;
  try {
    names = await fsp.readdir(dir);
  } catch {
    return { folder: dir, items: [], problems: [] };
  }
  const items = [];
  for (const file of names.sort((a, b) => a.localeCompare(b))) {
    // also the .tmp files of an interrupted write; a device's name (placed there by hand) is never one of them
    if (!EXT.test(file) || file.startsWith('.') || WINDOWS_DEVICE.test(file.split('.')[0].trim())) continue;
    try {
      const st = await fsp.stat(path.join(dir, file));
      if (st.isFile()) items.push({ file, size: st.size, mtime: st.mtimeMs });
    } catch { /* gone meanwhile */ }
  }
  return { folder: dir, items, problems: [] };
}

const toBuffer = (bytes) => {
  if (Buffer.isBuffer(bytes)) return bytes;
  if (bytes instanceof Uint8Array) return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes instanceof ArrayBuffer) return Buffer.from(bytes);
  throw new TypeError('bytes must be the picture\'s bytes');
};

let tmpCounter = 0;
async function writeAtomic(file, buf) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${(tmpCounter++).toString(36)}.tmp`);
  try {
    await fsp.writeFile(tmp, buf);
    await fsp.rename(tmp, file);
  } catch (e) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

// one add at a time: two pictures with one name must not both take the same free file name
let adding = Promise.resolve();
function add(dir, name, bytes) {
  const run = adding.then(() => addNow(dir, name, bytes));
  adding = run.catch(() => {});
  return run;
}

async function addNow(dir, name, bytes) {
  const buf = toBuffer(bytes);
  if (!buf.length) throw new Error('The picture is empty');
  if (buf.length > MAX_BYTES) throw new Error(`The picture is larger than ${MAX_BYTES / 1048576} MB`);
  await fsp.mkdir(dir, { recursive: true });
  const taken = new Set((await fsp.readdir(dir)).map((n) => n.toLowerCase()));
  const first = fileNameFor(name);
  let file = first;
  for (let k = 2; taken.has(file.toLowerCase()); k++) file = first.replace(EXT, ` (${k})$&`);
  const full = path.join(dir, file);
  await writeAtomic(full, buf);
  return { folder: dir, file, path: full };
}

async function read(dir, file) {
  const full = resolveFile(dir, file);
  const st = await fsp.stat(full);
  if (!st.isFile()) throw new Error('not a file');
  if (st.size > MAX_BYTES) throw new Error(`larger than ${MAX_BYTES / 1048576} MB`);
  return fsp.readFile(full);
}

/** A picture anywhere on this PC (an absolute path to a .hdr or .exr): {path, name, bytes}. */
async function readPicked(absPath) {
  const p = String(absPath ?? '');
  if (!path.isAbsolute(p)) throw new TypeError('the path must be a full path (C:\\…\\name.hdr)');
  if (!EXT.test(p)) throw new TypeError('an environment is a .hdr or .exr picture');
  let st;
  try {
    st = await fsp.stat(p);
  } catch (e) {
    throw new Error(e.code === 'ENOENT' ? 'there is no such file' : `it could not be opened (${e.code || e.message})`);
  }
  if (!st.isFile()) throw new Error('not a file');
  if (st.size > MAX_BYTES) throw new Error(`larger than ${MAX_BYTES / 1048576} MB`);
  return { path: p, name: path.basename(p), bytes: await fsp.readFile(p) };
}

module.exports = { list, add, read, readPicked, resolveFile, fileNameFor, MAX_BYTES };
