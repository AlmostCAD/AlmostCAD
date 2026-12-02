/**
 * JDCAD desktop shell: the JDuctCAM bridge. JDuctCAM (the shop's cutting program) serves its API on 127.0.0.1; the
 * renderer cannot call it directly (different origin), so the shell does: GET/POST to /api/* on the loopback only,
 * find the JDuctCAM folder, and start `python ductcam_ui.py --no-browser` there - or, on a PC with no AlmostCAM folder
 * (the work pilot's PCs, no Python installed), the JDuctCAM.exe the installer carries (its own Python inside: built by
 * AlmostCAM's Build Release.bat, `node tools/build-installer.mjs --almostcam <it>`), its files kept in the user's own
 * folders. Pure Node (testable with node:test).
 *
 * (c132) AlmostCAM can also run on its new engine (Rust, a preview): the `almostcam serve` program serves the same page and
 * answers every call the page makes. Preferences > Duct > AlmostCAM engine picks it (the classic Python one stays the
 * default). Folder mode runs `almostcam serve --root <folder>`; carried mode runs the installer's
 * resources/almostcam-rs/almostcam(.exe) with the page's ui/ beside it, its files in the same folders as the carried
 * JDuctCAM.exe's (bundledFolders). Without the carried program the choice is not offered.
 */
'use strict';
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { spawn, spawnSync } = require('node:child_process');

const MAX_BODY = 16 * 1024 * 1024;
const MAX_RESPONSE = 64 * 1024 * 1024;
const API_PATH = /^\/api\/[A-Za-z0-9_\-/.]*(\?[A-Za-z0-9_\-.=&%/]*)?$/;

/** Validate a renderer request -> {port, method, path, data}. */
function checkRequest(o) {
  const opts = o && typeof o === 'object' ? o : {};
  const port = Number(opts.port ?? 8474);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('AlmostCAM port must be 1..65535');
  const method = String(opts.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'POST') throw new Error('AlmostCAM requests are GET or POST');
  const p = String(opts.path || '');
  if (!API_PATH.test(p) || p.includes('..')) throw new Error('AlmostCAM request path must be an /api/ path');
  const data = opts.body === undefined || method === 'GET' ? null : JSON.stringify(opts.body);
  if (data && Buffer.byteLength(data) > MAX_BODY) throw new Error('AlmostCAM request is too large');
  return { port, method, path: p, data };
}

/** One request to the local JDuctCAM -> {ok, status, json?, text?, error?} (never throws for network errors). */
function jdRequest(o, { timeoutMs = 60000 } = {}) {
  const { port, method, path: p, data } = checkRequest(o);
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const req = http.request({
      host: '127.0.0.1', port, method, path: p, timeout: timeoutMs, agent: false, // no keep-alive: JDuctCAM restarts between calls
      headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {},
    }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > MAX_RESPONSE) { req.destroy(); finish({ ok: false, status: res.statusCode || 0, error: 'AlmostCAM response too large' }); return; }
        chunks.push(c);
      });
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        const ctype = String(res.headers['content-type'] || '');
        let json = null;
        if (/json/i.test(ctype) || /^\s*[{[]/.test(text)) { try { json = JSON.parse(text); } catch { json = null; } }
        const status = res.statusCode || 0;
        finish(json !== null ? { ok: status >= 200 && status < 300, status, json } : { ok: status >= 200 && status < 300, status, text: text.slice(0, 200000) });
      });
    });
    req.on('timeout', () => { req.destroy(); finish({ ok: false, status: 0, error: 'AlmostCAM did not answer in time' }); });
    req.on('error', (e) => finish({ ok: false, status: 0, error: e && e.code === 'ECONNREFUSED' ? 'not running' : String((e && e.message) || e) }));
    if (data) req.write(data);
    req.end();
  });
}

/** Folders JDuctCAM usually lives in, for a home directory. */
function candidateFolders(home) {
  const roots = [path.join(home, 'OneDrive', 'Desktop'), path.join(home, 'Desktop'), path.join(home, 'Documents'), home];
  const out = [];
  for (const r of roots) for (const sub of [['DuctCAM', 'DuctCAM'], ['DuctCAM'], ['JDuctCAM'], ['JDuctCAM', 'DuctCAM']]) out.push(path.join(r, ...sub));
  return out;
}

/** Which engine AlmostCAM runs on: 'preview' (the new one) or 'classic' (Python); anything else is the default. */
function camEngineOf(setting, def = 'classic') {
  if (setting === 'preview' || setting === 'classic') return setting;
  return def === 'preview' ? 'preview' : 'classic';
}

/** The page's own file in a folder: the new engine serves the folder that holds it (as the classic one does). */
const PAGE_FILE = path.join('ui', 'index.html');

/**
 * The new AlmostCAM the installer carries (resources/almostcam-rs/almostcam(.exe), the page's ui/ beside it) ->
 * { exe, root } or null (not carried, or carried without its page).
 */
function bundledServe(resourcesPath, platform = process.platform) {
  if (!resourcesPath || typeof resourcesPath !== 'string') return null;
  const root = path.join(resourcesPath, 'almostcam-rs');
  const exe = path.join(root, platform === 'win32' ? 'almostcam.exe' : 'almostcam');
  try { return fs.statSync(exe).isFile() && fs.statSync(path.join(root, PAGE_FILE)).isFile() ? { exe, root } : null; } catch { return null; }
}

/** The command line of the new engine: `serve --root <folder> --port N --no-browser` (+ --data / --out in carried mode). */
function serveArgs({ root, port, data = '', out = '' }) {
  return ['serve', '--root', root, '--port', String(port), '--no-browser', ...(data ? ['--data', data] : []), ...(out ? ['--out', out] : [])];
}

/** The AlmostCAM program the installer carries (resources/almostcam/JDuctCAM.exe), or null. */
function bundledExe(resourcesPath, platform = process.platform) {
  if (!resourcesPath || typeof resourcesPath !== 'string') return null;
  const f = path.join(resourcesPath, 'almostcam', platform === 'win32' ? 'JDuctCAM.exe' : 'JDuctCAM');
  try { return fs.statSync(f).isFile() ? f : null; } catch { return null; }
}

/**
 * Where the carried program keeps its files - never its own folder, which every update replaces: its settings, saved
 * jobs, shop standards and log in the hub's settings folder (userData/almostcam, AlmostCAM's hosted mode,
 * JDUCTCAM_DATA_DIR), the cut programs it writes in Documents\AlmostCAM (JDUCTCAM_OUT_DIR), where a person finds them.
 */
function bundledEnv({ userData, documents }) {
  const f = bundledFolders({ userData, documents });
  return { JDUCTCAM_DATA_DIR: f.data, JDUCTCAM_OUT_DIR: f.out };
}

/** The carried program's folders (both engines use the same ones, so saved jobs, profile and stores carry over). */
function bundledFolders({ userData, documents }) {
  return { data: path.join(userData, 'almostcam'), out: path.join(documents, 'AlmostCAM') };
}

/** First folder holding `marker` (ductcam_ui.py: the classic program; ui/index.html: the page the new engine serves), or null. */
function findFolder(candidates, marker = 'ductcam_ui.py') {
  for (const c of candidates) {
    try { if (fs.statSync(path.join(c, marker)).isFile()) return c; } catch { /* not here */ }
  }
  return null;
}

/**
 * Start JDuctCAM detached (no browser) -> {pid} once it has run 400 ms. Rejects when the folder has no ductcam_ui.py,
 * python is missing (code ENOENT) or it stops before that (code EXITED, with its exit code and last line).
 * program: the carried JDuctCAM.exe instead of a folder (run as it is, in `cwd`, with `env` added: bundledEnv).
 * serve: the new engine's program (almostcam serve) instead: run with --root `root` (the folder, or the carried program's
 * own folder with the page's ui/) and, in carried mode, --data `data` / --out `out`; in `cwd` (default: `root`).
 * logFile: where its output goes (emptied first); onExit({code, signal, line}): it stopped later on its own or was stopped.
 */
function launch({ folder, program = '', serve = '', root = '', data = '', out = '', cwd = '', env = null, port = 8474, python = '', logFile = '' } = {}, { spawnFn = spawn, platform = process.platform, onExit = null } = {}) {
  const prt = Number(port);
  let exe;
  let args;
  let dir;
  if (serve) {
    if (typeof serve !== 'string' || !fs.existsSync(serve)) return Promise.reject(new Error(`AlmostCAM's new engine is missing (${serve})`));
    if (typeof root !== 'string' || !root || !fs.existsSync(path.join(root, PAGE_FILE))) return Promise.reject(new Error(`AlmostCAM's page (ui${path.sep}index.html) is not in ${root || 'the folder'}`));
    exe = serve;
    args = serveArgs({ root: path.resolve(root), port: prt, data, out });
    dir = cwd && typeof cwd === 'string' ? cwd : path.resolve(root);
  } else if (program) {
    if (typeof program !== 'string' || !fs.existsSync(program)) return Promise.reject(new Error(`AlmostCAM's program is missing (${program})`));
    exe = program;
    args = ['--port', String(prt), '--no-browser'];
    dir = cwd && typeof cwd === 'string' ? cwd : path.dirname(program);
  } else {
    if (typeof folder !== 'string' || !folder) return Promise.reject(new Error('AlmostCAM folder is not set'));
    dir = path.resolve(folder);
    if (!fs.existsSync(path.join(dir, 'ductcam_ui.py'))) return Promise.reject(new Error(`ductcam_ui.py is not in ${dir}`));
    exe = python && typeof python === 'string' ? python : (platform === 'win32' ? 'python' : 'python3');
    args = ['ductcam_ui.py', '--port', String(prt), '--no-browser'];
  }
  if (!Number.isInteger(prt) || prt < 1 || prt > 65535) return Promise.reject(new Error('AlmostCAM port must be 1..65535'));
  const childEnv = env && typeof env === 'object' ? { ...process.env, ...env } : undefined;
  return new Promise((resolve, reject) => {
    let child;
    let out = null; // its output goes to logFile (a file, never a pipe: it must not hang or break when JDcad is gone)
    try {
      if (logFile) {
        try { out = fs.openSync(logFile, 'w'); } catch { out = null; }
      }
      child = spawnFn(exe, args, { cwd: dir, detached: true, stdio: out === null ? 'ignore' : ['ignore', out, out], windowsHide: true, ...(childEnv ? { env: childEnv } : {}) });
    } catch (e) {
      reject(e);
      return;
    } finally {
      if (out !== null) { try { fs.closeSync(out); } catch { /* the child keeps its own copy */ } }
    }
    let settled = false;
    child.once('error', (e) => {
      if (settled) return;
      settled = true;
      reject(Object.assign(new Error(`Could not start ${exe}: ${e.message || e}`), { code: e && e.code }));
    });
    child.once('exit', (code, signal) => {
      const x = { code, signal, line: lastLogLine(logFile) };
      if (!settled) {
        // it stopped before it got going: say why (9009 = Windows found no such program, e.g. no Python installed)
        settled = true;
        reject(Object.assign(new Error(stoppedWords('AlmostCAM stopped as it started', x)), { code: code === 9009 ? 'ENOENT' : 'EXITED', exit: x }));
        return;
      }
      if (typeof onExit === 'function') onExit(x);
    });
    setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.unref(); } catch { /* */ }
      resolve({ pid: child.pid || 0 });
    }, 400);
  });
}

/**
 * Stops a server the hub started. The carried JDuctCAM.exe is a one-file program: the process started unpacks it and
 * runs it as a second process of the same file, so on Windows the whole tree goes (taskkill /T) - else the second one
 * keeps the port, runs on after AlmostCAD is closed and holds the file an update must replace.
 */
function stopProcess(pid, { tree = false, platform = process.platform, killFn = process.kill, spawnSyncFn = spawnSync } = {}) {
  if (!pid) return false;
  if (tree && platform === 'win32') {
    try {
      const r = spawnSyncFn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 5000 });
      if (r && r.status === 0) return true;
    } catch { /* fall through to the plain kill */ }
  }
  try { killFn(pid); return true; } catch { return false; }
}

/** The last non-empty line of a log (what a Python program that stops prints last), at most `max` characters; '' if none. */
function lastLogLine(file, max = 300) {
  if (!file) return '';
  try {
    const size = fs.statSync(file).size;
    const n = Math.min(size, 8192);
    if (!n) return '';
    const buf = Buffer.alloc(n);
    const fd = fs.openSync(file, 'r');
    try { fs.readSync(fd, buf, 0, n, size - n); } finally { fs.closeSync(fd); }
    const lines = buf.toString('utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return (lines[lines.length - 1] || '').slice(0, max);
  } catch {
    return '';
  }
}

/** "<what> (exit code 1): <its last line>" / "<what> (stopped by SIGTERM)". */
function stoppedWords(what, x) {
  const e = x || {};
  const how = e.signal ? `stopped by ${e.signal}` : `exit code ${e.code ?? '?'}`;
  return `${what} (${how})${e.line ? `: ${e.line}` : ''}`;
}

/**
 * (0.112) The Python that starts AlmostCAM: only from AlmostCAD's own saved settings (Preferences > Duct > Python) or the
 * default, never from a page, and only a Python program (python, python3, pythonw, py, python3.12 ... with or without
 * .exe, a full path allowed). -> { python } or { error } in plain words.
 */
function pythonOf(setting, platform = process.platform) {
  const s = typeof setting === 'string' ? setting.trim() : '';
  if (!s) return { python: platform === 'win32' ? 'python' : 'python3' };
  const base = s.split(/[\\/]/).pop();
  if (!/^(python|pythonw|py)(\d+(\.\d+)*)?(\.exe)?$/i.test(base)) return { error: `Preferences > Duct > Python must name the Python program (python.exe), not "${base}"` };
  return { python: s };
}

/**
 * The AlmostCAM folder AlmostCAD starts: the first of the saved folders that holds `marker`, else the one found
 * (ductcam_ui.py for the classic engine; ui/index.html for the new one, which serves any folder with the page).
 */
function launchFolder(saved, home, marker = 'ductcam_ui.py') {
  return (saved || []).find((f) => typeof f === 'string' && f && fs.existsSync(path.join(f, marker))) || findFolder(candidateFolders(home), marker);
}

module.exports = {
  pythonOf, launchFolder, checkRequest, jdRequest, candidateFolders, findFolder, bundledExe, bundledEnv, bundledFolders, bundledServe, serveArgs, camEngineOf,
  PAGE_FILE, launch, stopProcess, lastLogLine, stoppedWords, API_PATH,
};
