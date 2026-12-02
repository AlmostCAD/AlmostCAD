// The work pilot (2026-10-31): the work edition (cloud AI switched off for good, electron/edition.cjs), the installer
// that builds it (tools/build-installer.mjs --edition work), and AlmostCAM's own program carried in the installer for
// PCs with no AlmostCAM folder (electron/jductcam.cjs bundledExe / bundledEnv / stopProcess).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ed = require('../electron/edition.cjs');
const jd = require('../electron/jductcam.cjs');
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('the edition: baked into the packaged package.json; the environment can only make a copy the work one', () => {
  assert.equal(ed.editionOf(null, {}), 'home');
  assert.equal(ed.editionOf({ name: 'jdcad' }, {}), 'home');
  assert.equal(ed.editionOf({ almostcad: { edition: 'work' } }, {}), 'work');
  assert.equal(ed.editionOf({}, { JDCAD_EDITION: 'work' }), 'work', 'a dev run tries the work version');
  assert.equal(ed.editionOf({}, { JDCAD_EDITION: ' WORK ' }), 'work');
  assert.equal(ed.editionOf({ almostcad: { edition: 'work' } }, { JDCAD_EDITION: 'home' }), 'work', 'nothing turns a work copy back');
  assert.equal(ed.editionOf({ almostcad: { edition: 'other' } }, { JDCAD_EDITION: 'x' }), 'home');
  assert.deepEqual(ed.features('work'), { edition: 'work', cloudAi: false });
  assert.deepEqual(ed.features('home'), { edition: 'home', cloudAi: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jdedition-'));
  assert.equal(ed.readPackage(dir), null);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'jdcad', almostcad: { edition: 'work' } }));
  assert.equal(ed.editionOf(ed.readPackage(dir), {}), 'work');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a work copy never lets cloud AI in: no endpoint, no bridge script, Claude Desktop left alone, the switch refused', () => {
  const main = read('electron/main.cjs');
  assert.match(main, /const FEATURES = edition\.features\(edition\.editionOf\(edition\.readPackage\(app\.getAppPath\(\)\), process\.env\)\)/);
  const init = main.slice(main.indexOf('async function initAutomation()'), main.indexOf('/** What Claude Desktop needs to start the bridge. */'));
  // the very first thing it does: before the endpoint is made, the bridge script copied out or Claude Desktop's files read
  const stop = init.indexOf('if (!FEATURES.cloudAi)');
  assert.ok(stop > 0 && stop < init.indexOf('createAutomationServer') && stop < init.indexOf('installBridgeScript') && stop < init.indexOf('refreshClaudeEntries'));
  assert.match(init.slice(stop, init.indexOf('createAutomationServer')), /return;/);
  const status = main.slice(main.indexOf('function automationStatus()'));
  assert.ok(status.indexOf('if (!FEATURES.cloudAi) return { available: false, locked: true') < status.indexOf('claudeConfigFiles()'), 'a work copy does not even read Claude Desktop\'s settings');
  const install = main.slice(main.indexOf('async function installInClaude()'));
  assert.ok(install.indexOf('if (!FEATURES.cloudAi) throw') < install.indexOf('addToClaudeConfig'));
  const setEnabled = main.slice(main.indexOf("handle('automation:setEnabled'"));
  assert.ok(setEnabled.indexOf('if (!FEATURES.cloudAi) throw') < setEnabled.indexOf('ai.start()'));
  // the pages are told which copy this is (About says "work version")
  assert.match(main, /version: app\.getVersion\(\), edition: FEATURES\.edition,/);
  assert.match(read('src/app.js'), /info\.edition === 'work' \? ' \(work version\)' : ''/);
  // Preferences > AI Control: locked off, nothing offered for Claude Desktop
  const prefs = read('src/ui/prefs.js');
  const page = prefs.slice(prefs.indexOf('function aiControlPage(p)'), prefs.indexOf('function localAiPage'));
  const locked = page.slice(page.indexOf('if (st.locked)'), page.indexOf('if (!st.available)'));
  assert.match(locked, /cb\.checked = false;\s*cb\.disabled = true;/);
  assert.match(locked, /return;/);
  assert.ok(page.indexOf('if (st.locked)') < page.indexOf('Add to Claude Desktop'), 'the Add to Claude Desktop button is never drawn for a work copy');
});

test('the installer builds the work version apart: its own folder and name, the edition baked in, a work address needed', async () => {
  const { installerConfig, DEFAULT_FEED, outputOf, artifactOf } = await import('../tools/build-installer.mjs');
  const home = installerConfig({ electronVersion: '44.5.1' });
  assert.equal(home.directories.output, 'release/installer');
  assert.equal(home.nsis.artifactName, 'AlmostCAD-Setup-${version}.${ext}');
  assert.deepEqual(home.extraMetadata, { dependencies: {} }, 'the home copy is unchanged');
  assert.deepEqual(home.extraResources.map((r) => r.to), ['licenses/LICENSE', 'licenses/NOTICE', 'licenses/TRADEMARKS.md', 'licenses/THIRD-PARTY-NOTICES.txt'], 'only the license files are carried (resources\\licenses)');
  assert.throws(() => installerConfig({ electronVersion: '1', edition: 'work' }), /work build needs --feed/);
  assert.throws(() => installerConfig({ electronVersion: '1', edition: 'work', feed: DEFAULT_FEED }), /work download address/);
  assert.throws(() => installerConfig({ electronVersion: '1', edition: 'shop' }), /home or work/);
  const work = installerConfig({ electronVersion: '44.5.1', edition: 'work', feed: 'https://example.invalid/almostcad/', almostcamDir: '/x/dist' });
  assert.equal(work.directories.output, outputOf('work'));
  assert.equal(outputOf('work'), 'release/installer-work');
  assert.equal(work.nsis.artifactName, artifactOf('work'));
  assert.equal(artifactOf('work'), 'AlmostCAD-Work-Setup-${version}.${ext}');
  assert.deepEqual(work.extraMetadata, { dependencies: {}, almostcad: { edition: 'work' } });
  assert.equal(work.publish[0].url, 'https://example.invalid/almostcad/');
  assert.equal(work.appId, home.appId, 'one program: the same id, the same install folder');
  assert.deepEqual(work.extraResources.filter((r) => !r.to.startsWith('licenses/')), [{ from: '/x/dist', to: 'almostcam', filter: ['JDuctCAM.exe'] }], 'only the exe is carried (and the license files)');
  // what the installed copy reads is exactly what the edition module looks for
  assert.equal(ed.editionOf({ name: 'jdcad', ...work.extraMetadata }, {}), 'work');
  assert.equal(ed.editionOf({ name: 'jdcad', ...home.extraMetadata }, {}), 'home');
});

test('the carried AlmostCAM: found in resources, run as it is with its files in the user\'s folders, stopped as a tree', async () => {
  const res = fs.mkdtempSync(path.join(os.tmpdir(), 'jdres-'));
  assert.equal(jd.bundledExe(res, 'win32'), null);
  assert.equal(jd.bundledExe('', 'win32'), null);
  fs.mkdirSync(path.join(res, 'almostcam'));
  const exe = path.join(res, 'almostcam', 'JDuctCAM.exe');
  fs.writeFileSync(exe, 'MZ stand-in');
  assert.equal(jd.bundledExe(res, 'win32'), exe);
  assert.equal(jd.bundledExe(res, 'linux'), null, 'the Windows program on Windows (a stand-in "JDuctCAM" elsewhere: the tests)');
  const env = jd.bundledEnv({ userData: path.join('U', 'AlmostCAD'), documents: path.join('D', 'Documents') });
  assert.deepEqual(env, { JDUCTCAM_DATA_DIR: path.join('U', 'AlmostCAD', 'almostcam'), JDUCTCAM_OUT_DIR: path.join('D', 'Documents', 'AlmostCAM') });
  // never its own folder: an update replaces that
  assert.ok(!env.JDUCTCAM_DATA_DIR.startsWith(res) && !env.JDUCTCAM_OUT_DIR.startsWith(res));

  const calls = [];
  const fakeSpawn = (cmd, args, opts) => { calls.push([cmd, args, opts]); const c = new EventEmitter(); c.pid = 5150; c.unref = () => {}; return c; };
  const data = path.join(res, 'data');
  const r = await jd.launch({ folder: null, program: exe, env, cwd: data, port: 8474, python: 'python' }, { spawnFn: fakeSpawn, platform: 'win32' });
  assert.equal(r.pid, 5150);
  assert.equal(calls[0][0], exe, 'the program itself, not Python');
  assert.deepEqual(calls[0][1], ['--port', '8474', '--no-browser']);
  assert.equal(calls[0][2].cwd, data);
  assert.equal(calls[0][2].detached, true);
  assert.equal(calls[0][2].windowsHide, true);
  assert.equal(calls[0][2].env.JDUCTCAM_DATA_DIR, env.JDUCTCAM_DATA_DIR);
  assert.equal(calls[0][2].env.JDUCTCAM_OUT_DIR, env.JDUCTCAM_OUT_DIR);
  assert.equal(calls[0][2].env.PATH, process.env.PATH, 'the rest of the environment is kept');
  // the folder launch is unchanged: no env of its own
  const dir = path.join(res, 'src');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'ductcam_ui.py'), '# stand-in');
  await jd.launch({ folder: dir, port: 8474 }, { spawnFn: fakeSpawn, platform: 'win32' });
  assert.deepEqual(calls[1][1], ['ductcam_ui.py', '--port', '8474', '--no-browser']);
  assert.equal(calls[1][2].env, undefined);
  await assert.rejects(jd.launch({ program: path.join(res, 'nope.exe') }, { spawnFn: fakeSpawn }), /program is missing/);
  await assert.rejects(jd.launch({ program: exe, port: 0 }, { spawnFn: fakeSpawn }), /port must be/);

  // stopping: the carried one-file program's whole tree on Windows; a plain kill otherwise
  const ran = [];
  const killed = [];
  const okTaskkill = (cmd, args) => { ran.push([cmd, args]); return { status: 0 }; };
  assert.equal(jd.stopProcess(5150, { tree: true, platform: 'win32', spawnSyncFn: okTaskkill, killFn: (p) => killed.push(p) }), true);
  assert.deepEqual(ran[0], ['taskkill', ['/PID', '5150', '/T', '/F']]);
  assert.deepEqual(killed, []);
  const badTaskkill = () => ({ status: 128 });
  assert.equal(jd.stopProcess(5150, { tree: true, platform: 'win32', spawnSyncFn: badTaskkill, killFn: (p) => killed.push(p) }), true);
  assert.deepEqual(killed, [5150], 'taskkill failing falls back to the plain kill');
  assert.equal(jd.stopProcess(77, { tree: false, platform: 'win32', spawnSyncFn: okTaskkill, killFn: (p) => killed.push(p) }), true);
  assert.deepEqual(killed, [5150, 77]);
  assert.equal(ran.length, 1, 'the Python server (no tree) is killed as before');
  assert.equal(jd.stopProcess(0), false);
  assert.equal(jd.stopProcess(9, { killFn: () => { throw new Error('gone'); } }), false);

  // the hub uses it when no AlmostCAM folder is found, and stops it as a tree
  const main = read('electron/main.cjs');
  // (c132) through camStartPlan (the classic engine's branch; the tab start carries it, the page's launch does not)
  assert.match(main, /const program = folder \|\| !carriedClassic \? null : jductcam\.bundledExe\(\(!app\.isPackaged && process\.env\.JDCAD_ALMOSTCAM_RESOURCES\) \|\| process\.resourcesPath\);/);
  assert.match(main, /if \(!folder && !program\) return \{ engine, missing: true \};/);
  assert.match(main, /if \(plan\.missing\) return setProgram\('jductcam', 'missing'/);
  assert.match(main, /jductcam\.stopProcess\(pid, \{ tree \}\)/);
  fs.rmSync(res, { recursive: true, force: true });
});

test('Home says which copy this is', () => {
  assert.match(read('src/hub/hub.js'), /state\.edition === 'work' \? ' \(work version\)' : ''/);
  assert.match(read('electron/main.cjs'), /version: app\.getVersion\(\),\n\s+edition: FEATURES\.edition,/);
});

test('0.87.0 AlmostTakeoff\'s AI control: the work edition answers the work words to every action, and the main process hands it the edition', async () => {
  const tc = require('../electron/takeoffcall.cjs');
  const called = [];
  const call = tc.createTakeoffCall({
    features: ed.features('work'), workWords: ed.WORK_WORDS,
    askPage: async () => { called.push('page'); return { ok: true, value: { ok: true, result: {} } }; },
    takeoffWc: () => ({}), ensureTakeoff: async () => { called.push('start'); return true; }, showTakeoff: () => called.push('front'),
  });
  for (const action of tc.ACTIONS) assert.deepEqual(await call({ action, path: '/a/b.pdf' }), { ok: false, error: ed.WORK_WORDS }, action);
  assert.deepEqual(called, [], 'nothing is started, asked or shown');
  const main = read('electron/main.cjs');
  assert.match(main, /createTakeoffCall\(\{\s*features: FEATURES,\s*workWords: edition\.WORK_WORDS/);
  assert.match(main, /method === 'almosttakeoff' \? callTakeoff\(params\)/);
  // (the endpoint itself is not started in the work edition: the tool cannot even be listed)
  assert.match(main, /if \(!FEATURES\.cloudAi\) \{[\s\S]{0,200}automation/i);
});
