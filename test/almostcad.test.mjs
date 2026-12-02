// AlmostCAD (the rebrand): the settings copy, the two file types, the installer that replaces JDCAD, Claude's entry.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrate = require('../electron/migrate.cjs');
const auto = require('../electron/automation.cjs');
const hub = require('../electron/hub.cjs');
const main = require('../electron/main.cjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ac-'));
const put = (dir, rel, text = 'x') => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };

// ───────────────────────────── the settings copy ─────────────────────────────

test('migrate: the old folder is copied (not moved), Chromium caches are left out, a log line says what was copied', () => {
  const root = tmp();
  const oldDir = path.join(root, 'JDCAD');
  const newDir = path.join(root, 'AlmostCAD');
  for (const f of ['prefs.json', 'hub.json', 'recent.json', 'window-state.json', 'autosave/a.jdcad', 'jdtakeoff/glyphs.json', 'jdtakeoff/reviews/r1.json',
    'backups/0.26.0/prefs.json', 'automation.json', 'Local Storage/leveldb/000003.log', 'IndexedDB/app_0.indexeddb.leveldb/x', 'Session Storage/y', 'blob_storage/z',
    'Cache/junk', 'Code Cache/js/junk', 'GPUCache/junk', 'DawnCache/junk', 'GrShaderCache/junk', 'ShaderCache/junk', 'SingletonLock']) put(oldDir, f, f);
  const r = migrate.migrateUserData({ oldDir, newDir });
  assert.equal(r.migrated, true);
  for (const f of ['prefs.json', 'hub.json', 'recent.json', 'window-state.json', 'autosave/a.jdcad', 'jdtakeoff/glyphs.json', 'jdtakeoff/reviews/r1.json',
    'backups/0.26.0/prefs.json', 'automation.json', 'Local Storage/leveldb/000003.log', 'IndexedDB/app_0.indexeddb.leveldb/x', 'Session Storage/y', 'blob_storage/z']) {
    assert.equal(fs.readFileSync(path.join(newDir, f), 'utf8'), f, `${f} copied`);
  }
  for (const f of ['Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'GrShaderCache', 'ShaderCache', 'SingletonLock']) assert.ok(!fs.existsSync(path.join(newDir, f)), `${f} left out`);
  assert.ok(fs.existsSync(path.join(oldDir, 'Cache/junk')) && fs.existsSync(path.join(oldDir, 'prefs.json')), 'the old folder is untouched');
  assert.match(fs.readFileSync(path.join(newDir, 'migrate.log'), 'utf8'), /settings carried over from .*JDCAD: \d+ files/);
});

test('migrate: only once, only when the new folder has no settings yet, never over a file, never when there is nothing to copy', () => {
  const root = tmp();
  const oldDir = path.join(root, 'old');
  const newDir = path.join(root, 'new');
  assert.equal(migrate.migrateUserData({ oldDir, newDir }).reason, 'there is no older settings folder');
  put(oldDir, 'prefs.json', 'old');
  put(newDir, 'hub.json', 'mine');
  assert.equal(migrate.migrateUserData({ oldDir, newDir }).migrated, false, 'a hub.json already there = it has its own settings');
  assert.ok(!fs.existsSync(path.join(newDir, 'prefs.json')));
  fs.rmSync(path.join(newDir, 'hub.json'));
  put(newDir, 'window-state.json', 'new'); put(oldDir, 'window-state.json', 'old');
  assert.equal(migrate.migrateUserData({ oldDir, newDir }).migrated, true);
  assert.equal(fs.readFileSync(path.join(newDir, 'window-state.json'), 'utf8'), 'new', 'a file already there is not overwritten');
  assert.equal(migrate.migrateUserData({ oldDir, newDir }).migrated, false, 'the second start copies nothing');
  assert.equal(migrate.migrateUserData({ oldDir: newDir, newDir }).migrated, false);
});

test('migrate: My Appearances and My Environments carry over to Documents\\AlmostCAD, the old ones stay', () => {
  const root = tmp();
  put(root, 'JDcad/My Appearances/Red.json', '{}');
  put(root, 'JDcad/My Environments/sky.hdr', 'hdr');
  put(root, 'JDcad/Other/keep.txt', 'k');
  const r = migrate.migrateDocuments({ oldRoot: path.join(root, 'JDcad'), newRoot: path.join(root, 'AlmostCAD'), logDir: path.join(root, 'ud') });
  assert.deepEqual(r.folders, ['My Appearances', 'My Environments']);
  assert.ok(fs.existsSync(path.join(root, 'AlmostCAD/My Appearances/Red.json')) && fs.existsSync(path.join(root, 'AlmostCAD/My Environments/sky.hdr')));
  assert.ok(!fs.existsSync(path.join(root, 'AlmostCAD/Other')));
  assert.ok(fs.existsSync(path.join(root, 'JDcad/My Appearances/Red.json')));
  assert.match(fs.readFileSync(path.join(root, 'ud/migrate.log'), 'utf8'), /documents carried over/);
  put(root, 'JDcad/My Appearances/Blue.json', '{}');
  assert.equal(migrate.migrateDocuments({ oldRoot: path.join(root, 'JDcad'), newRoot: path.join(root, 'AlmostCAD') }).migrated, false, 'folders that already have things are not filled again');
});

test('migrate plan: a packaged run uses the real folders, a dev run only the test variables', () => {
  const p = migrate.planMigration({ isPackaged: true, env: {}, appData: 'A', userData: path.join('A', 'AlmostCAD'), documents: 'D' });
  assert.deepEqual(p, { user: { oldDir: path.join('A', 'JDCAD'), newDir: path.join('A', 'AlmostCAD') }, docs: { oldRoot: path.join('D', 'JDcad'), newRoot: path.join('D', 'AlmostCAD') }, vector: { oldDir: path.join('A', 'JD Vector'), newDir: path.join('A', 'AlmostCAD', 'jdvector') } });
  assert.deepEqual(migrate.planMigration({ isPackaged: false, env: {}, appData: 'A', userData: 'U', documents: 'D' }), { user: null, docs: null, vector: null });
  const t = migrate.planMigration({ isPackaged: false, env: { JDCAD_MIGRATE_FROM: '/o', JDCAD_MIGRATE_DOCS_FROM: '/od', JDCAD_DOCUMENTS_DIR: '/nd' }, appData: 'A', userData: '/u', documents: 'D' });
  assert.deepEqual([t.user.oldDir, t.user.newDir, t.docs.oldRoot, t.docs.newRoot], [path.resolve('/o'), '/u', path.resolve('/od'), path.join(path.resolve('/nd'), 'AlmostCAD')]);
  const res = migrate.runMigration({ user: { oldDir: path.join(tmp(), 'none'), newDir: tmp() }, docs: null });
  assert.equal(res.user.migrated, false, 'a missing old folder is no error');
});

test('migrate vector: AlmostVector copies prefs, recent and autosave from the standalone folder once, never overwrites, skips the window state', () => {
  const root = tmp();
  const oldDir = path.join(root, 'JD Vector');
  const newDir = path.join(root, 'AlmostCAD', 'jdvector');
  fs.mkdirSync(path.join(oldDir, 'autosave'), { recursive: true });
  fs.writeFileSync(path.join(oldDir, 'prefs.json'), '{"jdvector":{"lastDir":"C:\\parts"}}');
  fs.writeFileSync(path.join(oldDir, 'recent.json'), '[]');
  fs.writeFileSync(path.join(oldDir, 'window-state.json'), '{"x":1}');
  fs.writeFileSync(path.join(oldDir, 'autosave', 'Plate.jdv'), '{}');
  const r = migrate.migrateVector({ oldDir, newDir, logDir: path.join(root, 'AlmostCAD') });
  assert.equal(r.migrated, true);
  assert.deepEqual(fs.readdirSync(newDir).sort(), ['autosave', 'prefs.json', 'recent.json']);
  assert.ok(fs.existsSync(path.join(newDir, 'autosave', 'Plate.jdv')));
  assert.ok(fs.existsSync(path.join(oldDir, 'window-state.json')) && fs.existsSync(path.join(oldDir, 'prefs.json')), 'the old folder is left as it was');
  assert.match(fs.readFileSync(path.join(root, 'AlmostCAD', 'migrate.log'), 'utf8'), /AlmostVector settings carried over/);
  // once: a second run (its own settings now there) copies nothing, and an edited file is never overwritten
  fs.writeFileSync(path.join(newDir, 'prefs.json'), '{"mine":1}');
  assert.equal(migrate.migrateVector({ oldDir, newDir }).migrated, false);
  assert.equal(fs.readFileSync(path.join(newDir, 'prefs.json'), 'utf8'), '{"mine":1}');
  assert.equal(migrate.migrateVector({ oldDir: path.join(root, 'none'), newDir: path.join(root, 'other') }).migrated, false, 'no older folder is no error');
  assert.equal(migrate.runMigration({ user: null, docs: null, vector: { oldDir, newDir } }).vector.migrated, false);
});

// ───────────────────────────── the two file types ─────────────────────────────

test('files: .ac3d and .jdcad both open (command line, second launch, Home) in the CAD program; autosaves of both kinds are read', () => {
  assert.equal(hub.programForFile('C:\\x\\Roof.ac3d'), 'jdcad');
  assert.equal(hub.programForFile('C:\\x\\Roof.JDCAD'), 'jdcad');
  assert.equal(hub.programForFile('a.pdf'), 'jdpdf');
  const r = hub.routeOpenPaths(['AlmostCAD.exe', '--x', 'a.ac3d', 'b.jdcad', 'c.pdf', 'd.dxf'], '/w');
  assert.deepEqual(r.jdvector, [path.resolve('/w', 'd.dxf')], '.dxf goes to AlmostVector');
  assert.deepEqual(r.jdcad, [path.resolve('/w', 'a.ac3d'), path.resolve('/w', 'b.jdcad')]);
  assert.deepEqual(main.pickOpenPaths(['AlmostCAD.exe', 'a.ac3d', 'b.jdcad', 'n.txt'], '/w'), [path.resolve('/w', 'a.ac3d'), path.resolve('/w', 'b.jdcad')]);
  assert.equal(main.DESIGN_FILTER.name, 'AlmostCAD Design (*.ac3d)');
  assert.equal(main.OPEN_FILTER.name, 'AlmostCAD Design (*.ac3d;*.jdcad)');
  assert.deepEqual(main.OPEN_FILTER.extensions, ['ac3d', 'jdcad']);
  assert.equal(main.autosaveIdOf('doc-1.ac3d'), 'doc-1');
  assert.equal(main.autosaveIdOf('doc-1.jdcad'), 'doc-1');
  assert.equal(main.autosaveIdOf('doc-1.ac3d.tmp'), '');
  assert.equal(main.autosaveIdOf('.hidden.ac3d'), '');
  assert.equal(main.mimeFor('x.ac3d'), 'application/json; charset=utf-8');
});

test('files: names, filters and the Save As default (renderer rules)', async () => {
  const f = await import('../src/io/designfile.js');
  assert.equal(f.designName('C:\\Jobs\\Roof Curb.jdcad'), 'Roof Curb');
  assert.equal(f.designName('/a/Roof Curb.AC3D'), 'Roof Curb');
  assert.equal(f.designName('Smith.Co'), 'Smith.Co');
  assert.equal(f.saveAsName('Roof Curb'), 'Roof Curb.ac3d', 'a design opened from a .jdcad is offered as .ac3d with the same base name');
  assert.equal(f.saveAsName(''), 'Untitled.ac3d');
  assert.ok(f.isDesignFile('a.ac3d') && f.isDesignFile('a.jdcad') && !f.isDesignFile('a.step'));
  assert.equal(f.SAVE_FILTER.name, 'AlmostCAD Design (*.ac3d)');
  assert.equal(f.OPEN_FILTER.name, 'AlmostCAD Design (*.ac3d;*.jdcad)');
  const host = await import('../src/io/host.js');
  assert.equal(host.DESIGN_FILTER, f.SAVE_FILTER);
  assert.equal(host.ensureExtension('part', [host.DESIGN_FILTER]), 'part.ac3d');
  assert.equal(host.acceptFromFilters([host.OPEN_FILTER]), '.ac3d,.jdcad');
  // Save keeps the file it came from: a design saved writes doc.path whatever its extension; one never saved (and Save
  // As) asks with the .ac3d name. (0.112: saving moved to src/app/documents.js with the design tabs, saveDoc for any
  // tab: checked by what it does, not where the code sits)
  const { installDocuments } = await import('../src/app/documents.js');
  class Fake {}
  installDocuments(Fake);
  const calls = [];
  const keep = { saveFile: host.host.saveFile, saveFileAs: host.host.saveFileAs, addRecent: host.host.addRecent };
  Object.assign(host.host, {
    saveFile: async (o) => { calls.push(['save', o.path]); return o.path; },
    saveFileAs: async (o) => { calls.push(['saveAs', o.defaultName]); return { path: 'C:\\Jobs\\Roof Curb.ac3d', name: 'Roof Curb.ac3d' }; },
    addRecent: async () => {},
  });
  try {
    const doc = { path: 'C:\\Jobs\\Roof Curb.jdcad', name: 'Roof Curb', data: { id: 'd1', name: 'Roof Curb' }, dirty: true, serialize: () => '{}' };
    const app = Object.assign(new Fake(), { doc, docs: [doc], setTitle() {}, clearRecovery() {} });
    assert.equal(await app.save(), true);
    assert.deepEqual(calls.at(-1), ['save', 'C:\\Jobs\\Roof Curb.jdcad'], 'Save writes the .jdcad it came from');
    assert.equal(doc.dirty, false);
    await app.saveAs();
    assert.deepEqual(calls.at(-1), ['saveAs', 'Roof Curb.ac3d'], 'Save As offers .ac3d');
    assert.equal(doc.path, 'C:\\Jobs\\Roof Curb.ac3d');
    const fresh = { path: null, name: 'Untitled', data: { id: 'd2', name: 'Untitled' }, dirty: true, serialize: () => '{}' };
    app.doc = fresh;
    await app.save();
    assert.deepEqual(calls.at(-1), ['saveAs', 'Untitled.ac3d'], 'never saved: Save asks where');
  } finally {
    Object.assign(host.host, keep);
  }
  const { Doc } = await import('../src/doc/document.js');
  assert.equal(Doc.parse(new Doc().serialize()).data.format, 'jdcad', 'the format id inside the file stays, so old and new files read alike');
});

// ───────────────────────────── the installer ─────────────────────────────

test('installer: AlmostCAD names, a new app id, file types, and the script that removes the older JDCAD', async () => {
  const { installerConfig, APP_ID, OLD_APP_ID } = await import('../tools/build-installer.mjs');
  assert.equal(APP_ID, 'com.jdfab.almostcad');
  assert.equal(OLD_APP_ID, 'com.jdfab.jdcad');
  assert.equal(main.APP_USER_MODEL_ID, APP_ID, 'the running app and the installer use one id');
  const c = installerConfig({ electronVersion: '44.5.1' });
  assert.equal(c.appId, APP_ID);
  assert.equal(c.productName, 'AlmostCAD');
  assert.equal(c.executableName, 'AlmostCAD');
  assert.equal(c.nsis.shortcutName, 'AlmostCAD');
  assert.equal(c.nsis.uninstallDisplayName, 'AlmostCAD');
  assert.equal(c.nsis.artifactName, 'AlmostCAD-Setup-${version}.${ext}');
  assert.equal(c.nsis.deleteAppDataOnUninstall, false);
  assert.deepEqual(c.fileAssociations.map((a) => [a.ext, a.description]), [['ac3d', 'AlmostCAD Design'], ['jdcad', 'AlmostCAD Design (older)'], ['jdv', 'AlmostVector Drawing']]); // never .pdf / .svg / .dxf: those are Open with only (test/installer-assoc.test.mjs)
  for (const a of c.fileAssociations) assert.ok(fs.existsSync(path.join(ROOT, 'assets', a.icon)), 'the program icon');
  assert.ok(fs.existsSync(path.join(ROOT, c.nsis.include)), 'the include script exists');
  const nsh = fs.readFileSync(path.join(ROOT, c.nsis.include), 'utf8');
  assert.match(nsh, /!macro customInstall/);
  assert.match(nsh, /Programs\\JDCAD\\Uninstall JDCAD\.exe/);
  assert.match(nsh, /\/S \/KEEP_APP_DATA \/currentuser --updated _\?=/);
  assert.ok(!/delete-app-data/.test(nsh.replace(/;[^\n]*/g, '')), 'the old settings are never deleted');
  assert.match(nsh, /StrCpy \$INSTDIR "\$R2\\AlmostCAD"/);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'jdcad');
  assert.equal(pkg.productName, 'AlmostCAD', 'userData = %APPDATA%\\AlmostCAD');
});

// ───────────────────────────── Claude Desktop's entry follows the move ─────────────────────────────

test('claude config: an entry of the old JDCAD install is pointed at AlmostCAD when AI control is on, and only then', async () => {
  const dir = tmp();
  const oldEntry = { command: 'C:\\Users\\j\\AppData\\Local\\Programs\\JDCAD\\JDCAD.exe', args: ['C:\\Users\\j\\AppData\\Roaming\\JDCAD\\mcp\\jdcad-mcp.cjs'], env: { ELECTRON_RUN_AS_NODE: '1', JDCAD_AUTOMATION_FILE: 'C:\\Users\\j\\AppData\\Roaming\\JDCAD\\automation.json' } };
  const mk = (name, cfg) => { const f = path.join(dir, name, 'claude_desktop_config.json'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(cfg)); return f; };
  const withEntry = mk('a', { mcpServers: { jdcad: oldEntry, other: { command: 'x' } }, theme: 1 });
  const without = mk('b', { mcpServers: { other: { command: 'x' } } });
  const missing = path.join(dir, 'c', 'claude_desktop_config.json');
  const entry = auto.bridgeEntry({ exe: 'C:\\Users\\j\\AppData\\Local\\Programs\\AlmostCAD\\AlmostCAD.exe', script: 'C:\\Users\\j\\AppData\\Roaming\\AlmostCAD\\mcp\\jdcad-mcp.cjs', infoFile: 'C:\\Users\\j\\AppData\\Roaming\\AlmostCAD\\automation.json' });
  assert.deepEqual(await auto.refreshClaudeEntries({ enabled: false, files: [withEntry], entry }), [], 'AI control off: nothing touched');
  assert.deepEqual(JSON.parse(fs.readFileSync(withEntry, 'utf8')).mcpServers.jdcad, oldEntry);
  const r = await auto.refreshClaudeEntries({ enabled: true, files: [withEntry, without, missing], entry });
  assert.equal(r.length, 1);
  assert.equal(r[0].changed, true);
  assert.ok(fs.existsSync(r[0].backup), 'the old file is kept');
  const cfg = JSON.parse(fs.readFileSync(withEntry, 'utf8'));
  assert.deepEqual(cfg.mcpServers.jdcad, entry);
  assert.deepEqual(cfg.mcpServers.other, { command: 'x' });
  assert.equal(cfg.theme, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(without, 'utf8')).mcpServers, { other: { command: 'x' } }, 'never added where he did not add it');
  assert.deepEqual(await auto.refreshClaudeEntries({ enabled: true, files: [withEntry], entry }), [], 'already current');
  fs.writeFileSync(without, '{ broken');
  assert.match((await auto.refreshClaudeEntries({ enabled: true, files: [without], entry }))[0].error, /./, 'a broken file is reported, not thrown');
});

test('names: the user-facing program names are the Almost... ones', () => {
  assert.deepEqual(hub.PROGRAMS.map((p) => p.name), ['AlmostCAD', 'AlmostCAM', 'AlmostTakeoff', 'AlmostPDF', 'AlmostVector']);
  assert.deepEqual(hub.PROGRAMS.map((p) => p.id), ['jdcad', 'jductcam', 'takeoff', 'jdpdf', 'jdvector'], 'ids are internal and stay');
});
