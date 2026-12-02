'use strict';
/**
 * AlmostCAD takes over what JDcad (JDCAD) left on the PC: the settings folder %APPDATA%\JDCAD becomes
 * %APPDATA%\AlmostCAD (Electron names it after productName) and Documents\JDcad (My Appearances, My Environments)
 * becomes Documents\AlmostCAD. Plain Node (no Electron imports) so node:test can exercise it.
 *
 *   migrateUserData({ oldDir, newDir })     COPIES oldDir into newDir, once: only when newDir has no prefs.json / hub.json
 *                                           yet and oldDir exists. Chromium's caches are left out; a file already in
 *                                           newDir is never overwritten; oldDir is never changed, moved or deleted.
 *   migrateDocuments({ oldRoot, newRoot })  COPIES "My Appearances" and "My Environments" the same way (each only when
 *                                           its new folder is missing or empty).
 *   planMigration(...)                      where electron/main.cjs gets the old / new folders from (a packaged run, or the
 *                                           test variables JDCAD_MIGRATE_FROM / JDCAD_MIGRATE_DOCS_FROM in a dev run)
 *
 *   migrateVector({ oldDir, newDir })       (0.109.0) AlmostVector's settings: %APPDATA%\JD Vector (the standalone's) -> userData\jdvector,
 *                                           prefs.json, recent.json and autosave\ only, once (when the new folder has neither
 *                                           prefs.json nor recent.json); window-state.json stays; never overwrites or deletes.
 *
 * What was copied is written as a line to <newDir>\migrate.log.
 */
const fs = require('node:fs');
const path = require('node:path');

/** Chromium's disposable caches and lock files: not copied (the new app builds its own). Compared in lower case. */
const SKIP_NAMES = new Set([
  'cache', 'code cache', 'gpucache', 'dawncache', 'grshadercache', 'shadercache', 'crashpad',
  'singletonlock', 'singletoncookie', 'singletonsocket', 'lockfile',
]);
/** The files whose presence in the new folder means "it already has its own settings". */
const SETTINGS_FILES = ['prefs.json', 'hub.json'];
/** The sub folders of Documents\JDcad that carry over. */
const DOCUMENT_FOLDERS = ['My Appearances', 'My Environments'];

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const sameFolder = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/**
 * Copies the tree `from` into `to` (created). Never overwrites a file that is already there, skips the names in
 * `skip` (at every level), follows no links. -> { files, bytes, skipped (names left out), failed (paths that did not copy) }
 */
function copyTree(from, to, { skip = SKIP_NAMES } = {}) {
  const out = { files: 0, bytes: 0, skipped: [], failed: [] };
  const walk = (src, dst) => {
    fs.mkdirSync(dst, { recursive: true });
    let entries;
    try { entries = fs.readdirSync(src, { withFileTypes: true }); } catch { out.failed.push(src); return; }
    for (const e of entries) {
      const s = path.join(src, e.name);
      const d = path.join(dst, e.name);
      if (skip.has(e.name.toLowerCase())) { out.skipped.push(e.name); continue; }
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) { walk(s, d); continue; }
      if (!e.isFile()) continue;
      try {
        fs.copyFileSync(s, d, fs.constants.COPYFILE_EXCL); // never over a file the new app already wrote
        out.files++;
        out.bytes += fs.statSync(d).size;
      } catch (err) {
        if (err.code !== 'EEXIST') out.failed.push(s);
      }
    }
  };
  walk(from, to);
  return out;
}

/** True when `dir` holds one of the settings files. */
const hasSettings = (dir) => SETTINGS_FILES.some((f) => isFile(path.join(dir, f)));

/** Appends one line to <dir>\migrate.log (errors ignored: a log must never stop the start). */
function logLine(dir, text, now = new Date()) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'migrate.log'), `${now.toISOString()} ${text}\n`);
  } catch { /* the copy matters, not its log */ }
}

const kb = (n) => `${Math.max(1, Math.round(n / 1024)).toLocaleString('en-US')} KB`;

/** Copies the old settings folder into the new one, once. -> { migrated, reason, files, bytes, skipped, failed } */
function migrateUserData({ oldDir, newDir, now = new Date() }) {
  const none = (reason) => ({ migrated: false, reason, files: 0, bytes: 0, skipped: [], failed: [] });
  if (!oldDir || !newDir) return none('no folders given');
  if (sameFolder(oldDir, newDir)) return none('the old and the new folder are the same');
  if (!isDir(oldDir)) return none('there is no older settings folder');
  if (hasSettings(newDir)) return none('the new folder already has its own settings');
  const r = copyTree(oldDir, newDir);
  logLine(newDir, `settings carried over from ${oldDir}: ${r.files} files, ${kb(r.bytes)} copied` +
    `${r.skipped.length ? `; left out: ${[...new Set(r.skipped)].join(', ')}` : ''}` +
    `${r.failed.length ? `; could not copy: ${r.failed.join(', ')}` : ''}; the old folder was left as it was`, now);
  return { migrated: true, reason: 'copied', ...r };
}

/** Copies My Appearances and My Environments from the old Documents folder, each only when its new folder is empty. */
function migrateDocuments({ oldRoot, newRoot, logDir = null, now = new Date() }) {
  const result = { migrated: false, folders: [], files: 0, bytes: 0, failed: [] };
  if (!oldRoot || !newRoot || sameFolder(oldRoot, newRoot) || !isDir(oldRoot)) return result;
  for (const name of DOCUMENT_FOLDERS) {
    const from = path.join(oldRoot, name);
    const to = path.join(newRoot, name);
    if (!isDir(from)) continue;
    if (isDir(to) && fs.readdirSync(to).length) continue; // he has already put things in the new one
    const r = copyTree(from, to, { skip: new Set() });
    result.folders.push(name);
    result.files += r.files;
    result.bytes += r.bytes;
    result.failed.push(...r.failed);
  }
  result.migrated = result.folders.length > 0;
  if (result.migrated && logDir) {
    logLine(logDir, `documents carried over from ${oldRoot} to ${newRoot}: ${result.folders.join(', ')} (${result.files} files, ${kb(result.bytes)}); the old folders were left as they were`, now);
  }
  return result;
}

/** What AlmostVector carries over from the standalone's folder (window-state.json belongs to a window the hub does not have). */
const VECTOR_ITEMS = ['prefs.json', 'recent.json', 'autosave'];

/** Copies the standalone JD Vector's settings, recent files and autosave copies into the hub's own folder, once. -> like migrateUserData */
function migrateVector({ oldDir, newDir, logDir = null, now = new Date() }) {
  const none = (reason) => ({ migrated: false, reason, files: 0, bytes: 0, skipped: [], failed: [] });
  if (!oldDir || !newDir) return none('no folders given');
  if (sameFolder(oldDir, newDir)) return none('the old and the new folder are the same');
  if (!isDir(oldDir)) return none('there is no older AlmostVector settings folder');
  if (isFile(path.join(newDir, 'prefs.json')) || isFile(path.join(newDir, 'recent.json'))) return none('the new folder already has its own settings');
  const total = { files: 0, bytes: 0, skipped: [], failed: [] };
  for (const name of VECTOR_ITEMS) {
    const from = path.join(oldDir, name);
    const to = path.join(newDir, name);
    if (isDir(from)) {
      const r = copyTree(from, to, { skip: new Set() });
      total.files += r.files; total.bytes += r.bytes; total.failed.push(...r.failed);
    } else if (isFile(from)) {
      try {
        fs.mkdirSync(newDir, { recursive: true });
        fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
        total.files++;
        total.bytes += fs.statSync(to).size;
      } catch (err) { if (err.code !== 'EEXIST') total.failed.push(from); }
    }
  }
  logLine(logDir || path.dirname(newDir), `AlmostVector settings carried over from ${oldDir} to ${newDir}: ${total.files} files, ${kb(total.bytes)} copied` +
    `${total.failed.length ? `; could not copy: ${total.failed.join(', ')}` : ''}; the old folder was left as it was`, now);
  return { migrated: total.files > 0, reason: total.files > 0 ? 'copied' : 'nothing to copy', ...total };
}

/**
 * Where to migrate from and to. A packaged run: %APPDATA%\JDCAD -> userData, Documents\JDcad -> Documents\AlmostCAD
 * (JDCAD_DOCUMENTS_DIR names another Documents folder). A dev run never touches the real folders: it migrates only when
 * JDCAD_MIGRATE_FROM (the old settings folder) and / or JDCAD_MIGRATE_DOCS_FROM (the old Documents\JDcad folder) are
 * set, into JDCAD_USER_DATA / JDCAD_DOCUMENTS_DIR. AlmostVector's settings: %APPDATA%\JD Vector -> userData\jdvector (a dev run: only
 * with JDCAD_MIGRATE_VECTOR_FROM). -> { user: {oldDir, newDir} | null, docs: {oldRoot, newRoot} | null, vector: {oldDir, newDir} | null }
 */
function planMigration({ isPackaged, env = process.env, appData, userData, documents }) {
  let user = null;
  let docs = null;
  let vector = null;
  if (isPackaged) {
    if (appData && userData) user = { oldDir: path.join(appData, 'JDCAD'), newDir: userData };
    if (appData && userData) vector = { oldDir: path.join(appData, 'JD Vector'), newDir: path.join(userData, 'jdvector') };
    const docRoot = env.JDCAD_DOCUMENTS_DIR || documents;
    if (docRoot) docs = { oldRoot: path.join(docRoot, 'JDcad'), newRoot: path.join(docRoot, 'AlmostCAD') };
  } else {
    if (env.JDCAD_MIGRATE_VECTOR_FROM && userData) vector = { oldDir: path.resolve(env.JDCAD_MIGRATE_VECTOR_FROM), newDir: path.join(userData, 'jdvector') };
    if (env.JDCAD_MIGRATE_FROM && userData) user = { oldDir: path.resolve(env.JDCAD_MIGRATE_FROM), newDir: userData };
    if (env.JDCAD_MIGRATE_DOCS_FROM && env.JDCAD_DOCUMENTS_DIR) docs = { oldRoot: path.resolve(env.JDCAD_MIGRATE_DOCS_FROM), newRoot: path.join(path.resolve(env.JDCAD_DOCUMENTS_DIR), 'AlmostCAD') };
  }
  return { user, docs, vector };
}

/** Runs the plan; never throws (a failed copy must not stop the program from starting). -> { user, docs, vector } results */
function runMigration(plan, now = new Date()) {
  const res = { user: null, docs: null, vector: null };
  try { if (plan.vector) res.vector = migrateVector({ ...plan.vector, now }); } catch (err) { res.vector = { migrated: false, reason: `failed: ${err.message}` }; }
  try { if (plan.user) res.user = migrateUserData({ ...plan.user, now }); } catch (err) { res.user = { migrated: false, reason: `failed: ${err.message}` }; }
  try {
    if (plan.docs) res.docs = migrateDocuments({ ...plan.docs, logDir: plan.user ? plan.user.newDir : null, now });
  } catch (err) { res.docs = { migrated: false, reason: `failed: ${err.message}` }; }
  return res;
}

module.exports = { SKIP_NAMES, SETTINGS_FILES, DOCUMENT_FOLDERS, copyTree, hasSettings, migrateUserData, migrateDocuments, migrateVector, planMigration, runMigration };
