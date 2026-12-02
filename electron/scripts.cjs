'use strict';
/**
 * Scripts and add-ins (0.113.0 c115a): the person's own JavaScript, <user data>\Scripts and AddIns\<name>\ (a
 * manifest.json and its .js; src/scripting/manifest.js reads them). Pure Node (no Electron) for node:test; register()
 * wires the page's `scripts:*` channels. The page runs the code in its own sandbox: nothing here runs a script.
 *   list        every folder with its manifest.json text (null when it has none)
 *   read/write  a file inside one folder (a plain relative name: never outside it)
 *   create      a new folder with its first files (refused when the name is taken)
 *   remove      the folder to the Recycle Bin (else a "Removed" folder beside them): never gone for good
 *   edit        the file in the person's editor: JDCAD_SCRIPT_EDITOR, else on Windows the file type's Edit verb (a .js
 *               file's Open would RUN it under Windows Script Host), else Notepad
 *   seed        the sample add-ins, each once ever (seeded.json remembers: a sample removed stays removed)
 *   fetch       an add-in the person allowed the network: one http(s) request from here, 10 MB / 30 s at most
 */
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');

const FOLDER = 'Scripts and AddIns';
const SEEDED = '.seeded.json';
const MAX_FILE = 5 * 1024 * 1024;
const MAX_FETCH = 10 * 1024 * 1024;
const FETCH_MS = 30000;
const NAME_OK = /^[A-Za-z0-9][A-Za-z0-9 _.()+-]{0,63}$/;
const WINDOWS_DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9]|lpt[0-9])$/i;

function checkName(name) {
  const s = String(name ?? '').trim();
  if (!NAME_OK.test(s) || /\.$|\.\./.test(s) || WINDOWS_DEVICE.test(s.split('.')[0].trim())) throw new Error(`"${s}" is not a script name`);
  return s;
}

/** A file in a script's folder: a relative name that stays inside it. */
function fileIn(root, name, file) {
  const dir = path.join(root, checkName(name));
  const f = String(file ?? '');
  if (!f || f.includes('\0') || path.isAbsolute(f) || /^[A-Za-z]:/.test(f)) throw new Error(`"${f}" is not a file of ${name}`);
  const p = path.resolve(dir, f);
  if (!p.startsWith(path.resolve(dir) + path.sep)) throw new Error(`"${f}" is outside ${name}'s folder`);
  return p;
}

async function list(root) {
  await fsp.mkdir(root, { recursive: true });
  const out = [];
  for (const ent of await fsp.readdir(root, { withFileTypes: true })) {
    if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
    let manifest = null;
    try { manifest = await fsp.readFile(path.join(root, ent.name, 'manifest.json'), 'utf8'); } catch { manifest = null; }
    out.push({ name: ent.name, dir: path.join(root, ent.name), manifest });
  }
  out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return { folder: root, items: out };
}

async function read(root, { name, file }) {
  const p = fileIn(root, name, file);
  const st = await fsp.stat(p);
  if (st.size > MAX_FILE) throw new Error(`${file} is bigger than 5 MB`);
  return { path: p, text: (await fsp.readFile(p, 'utf8')).replace(/^﻿/, '') };
}

async function write(root, { name, file, text }) {
  const p = fileIn(root, name, file);
  const t = String(text ?? '');
  if (Buffer.byteLength(t, 'utf8') > MAX_FILE) throw new Error(`${file}: more than 5 MB`);
  await fsp.mkdir(path.dirname(p), { recursive: true });
  const tmp = `${p}.saving`;
  await fsp.writeFile(tmp, t, 'utf8');
  await fsp.rename(tmp, p);
  return { path: p };
}

async function create(root, { name, files }) {
  const n = checkName(name);
  await fsp.mkdir(root, { recursive: true });
  const dir = path.join(root, n);
  const taken = (await fsp.readdir(root)).some((x) => x.toLowerCase() === n.toLowerCase());
  if (taken) return { exists: true, dir };
  await fsp.mkdir(dir);
  for (const [f, text] of Object.entries(files && typeof files === 'object' ? files : {})) await write(root, { name: n, file: f, text });
  return { created: true, dir };
}

async function remove(root, { name }, shell) {
  const dir = path.join(root, checkName(name));
  await fsp.access(dir);
  try {
    if (!shell?.trashItem) throw new Error('no Recycle Bin');
    await shell.trashItem(dir);
    return { trashed: true, path: dir };
  } catch {
    const bin = path.join(root, '.Removed');
    await fsp.mkdir(bin, { recursive: true });
    let to = path.join(bin, path.basename(dir));
    for (let k = 2; fs.existsSync(to); k++) to = path.join(bin, `${path.basename(dir)} (${k})`);
    await fsp.rename(dir, to);
    return { trashed: false, path: dir, movedTo: to };
  }
}

/** The samples not put in before (seeded.json), each written unless a folder of its name is there. */
async function seed(root, { samples }) {
  await fsp.mkdir(root, { recursive: true });
  const memo = path.join(root, SEEDED);
  let done = [];
  try { done = JSON.parse(await fsp.readFile(memo, 'utf8')); } catch { done = []; }
  if (!Array.isArray(done)) done = [];
  const added = [];
  for (const s of Array.isArray(samples) ? samples : []) {
    const n = checkName(s?.name);
    if (done.includes(n)) continue;
    const r = await create(root, { name: n, files: s.files });
    if (r.created) added.push(n);
    done.push(n);
  }
  await fsp.writeFile(memo, JSON.stringify(done), 'utf8');
  return { added };
}

/** How the person's editor is started for a file: { cmd, args, then } (then: the next try when it fails). */
function editorCommand(file, { platform = process.platform, env = process.env } = {}) {
  if (env.JDCAD_SCRIPT_EDITOR) return { cmd: env.JDCAD_SCRIPT_EDITOR, args: [file] };
  if (platform === 'win32') {
    const q = `'${String(file).replace(/'/g, "''")}'`;
    return { cmd: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-Command', `Start-Process -FilePath ${q} -Verb Edit`], then: { cmd: 'notepad.exe', args: [file] } };
  }
  if (platform === 'darwin') return { cmd: 'open', args: ['-t', file] };
  return { cmd: 'xdg-open', args: [file] };
}

function startEditor(file, spawn, opts) {
  const run = (c) => new Promise((resolve) => {
    let child;
    try { child = spawn(c.cmd, c.args, { detached: true, stdio: 'ignore', windowsHide: true }); } catch { resolve(false); return; }
    let settled = false;
    const done = (ok) => { if (!settled) { settled = true; resolve(ok); } };
    child.once('error', () => done(false));
    // the Edit verb's PowerShell ends at once (0 = an editor started); an editor itself keeps running
    child.once('exit', (code) => done(code === 0));
    setTimeout(() => { done(true); try { child.unref(); } catch { /* gone */ } }, 4000);
  });
  return (async () => {
    let c = editorCommand(file, opts);
    while (c) {
      if (await run(c)) return { opened: true, path: file };
      c = c.then;
    }
    return { opened: false, path: file };
  })();
}

/** One request for an add-in that may use the network. */
async function fetchFor({ url, method = 'GET', headers = {}, body } = {}, doFetch = globalThis.fetch) {
  const u = new URL(String(url));
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('only http:// and https:// addresses');
  const m = String(method).toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(m)) throw new Error(`method ${m} is not one AlmostCAD sends`);
  const h = {};
  for (const [k, v] of Object.entries(headers && typeof headers === 'object' ? headers : {})) h[String(k)] = String(v);
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), FETCH_MS);
  try {
    const r = await doFetch(u.href, { method: m, headers: h, body: m === 'GET' || m === 'HEAD' ? undefined : (typeof body === 'string' ? body : undefined), signal: ctl.signal, redirect: 'follow' });
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_FETCH) throw new Error('the answer is bigger than 10 MB');
    const hs = {};
    r.headers.forEach((v, k) => { hs[k] = v; });
    return { status: r.status, ok: r.ok, headers: hs, text: buf.toString('utf8') };
  } catch (e) {
    throw new Error(e?.name === 'AbortError' ? `${u.host} did not answer in 30 s` : `${u.host}: ${e.message || e}`);
  } finally { clearTimeout(t); }
}

function register({ ipcMain, shell, root, trusted, spawn }) {
  const h = (name, fn) => ipcMain.handle(`scripts:${name}`, async (event, arg) => {
    if (!trusted(event)) throw new Error(`scripts:${name}: untrusted sender`);
    return fn(arg && typeof arg === 'object' ? arg : {});
  });
  h('list', () => list(root()));
  h('read', (o) => read(root(), o));
  h('write', (o) => write(root(), o));
  h('create', (o) => create(root(), o));
  h('remove', (o) => remove(root(), o, shell));
  h('edit', (o) => startEditor(fileIn(root(), o.name, o.file), spawn));
  h('folder', async (o) => {
    const dir = o.name ? path.join(root(), checkName(o.name)) : root();
    await fsp.mkdir(root(), { recursive: true });
    const err = await shell.openPath(dir);
    return { opened: !err, path: dir, ...(err ? { error: err } : {}) };
  });
  h('seed', (o) => seed(root(), o));
  h('fetch', (o) => fetchFor(o));
}

module.exports = { FOLDER, list, read, write, create, remove, seed, editorCommand, startEditor, fetchFor, fileIn, checkName, register };
