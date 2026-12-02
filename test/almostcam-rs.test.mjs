// (c132) AlmostCAM on its new engine (Rust, a preview): `almostcam serve` started by the hub on a folder or on the page the
// installer carries (resources/almostcam-rs/), chosen in Preferences > Duct > AlmostCAM engine (the classic Python engine
// stays the default), carried by the installer only when the engine is there.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const jd = require('../electron/jductcam.cjs');
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), n));

test('camEngineOf: the person\'s choice, else the default (the classic engine unless a test run asks)', () => {
  assert.equal(jd.camEngineOf(undefined), 'classic');
  assert.equal(jd.camEngineOf(''), 'classic');
  assert.equal(jd.camEngineOf('preview'), 'preview');
  assert.equal(jd.camEngineOf('classic', 'preview'), 'classic', 'a choice wins over the default');
  assert.equal(jd.camEngineOf('rust'), 'classic', 'junk is no choice');
  assert.equal(jd.camEngineOf('', 'preview'), 'preview');
  assert.equal(jd.camEngineOf('', 'junk'), 'classic');
});

test('bundledServe: the carried engine with the page beside it, else nothing', () => {
  const res = tmp('camrs-res-');
  assert.equal(jd.bundledServe(res, 'win32'), null);
  assert.equal(jd.bundledServe('', 'win32'), null);
  const root = path.join(res, 'almostcam-rs');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'almostcam.exe'), 'MZ stand-in');
  assert.equal(jd.bundledServe(res, 'win32'), null, 'no page: not offered');
  fs.mkdirSync(path.join(root, 'ui'));
  fs.writeFileSync(path.join(root, 'ui', 'index.html'), '<!doctype html>');
  assert.deepEqual(jd.bundledServe(res, 'win32'), { exe: path.join(root, 'almostcam.exe'), root });
  assert.equal(jd.bundledServe(res, 'linux'), null, 'the Windows program on Windows (a stand-in "almostcam" elsewhere: the tests)');
  fs.writeFileSync(path.join(root, 'almostcam'), '#!/bin/sh');
  assert.deepEqual(jd.bundledServe(res, 'linux'), { exe: path.join(root, 'almostcam'), root });
  // the same folders as the carried classic program: its saved jobs, profile and stores carry over
  const f = jd.bundledFolders({ userData: path.join('U', 'AlmostCAD'), documents: path.join('D', 'Documents') });
  const env = jd.bundledEnv({ userData: path.join('U', 'AlmostCAD'), documents: path.join('D', 'Documents') });
  assert.deepEqual([f.data, f.out], [env.JDUCTCAM_DATA_DIR, env.JDUCTCAM_OUT_DIR]);
  fs.rmSync(res, { recursive: true, force: true });
});

test('launch on the new engine: almostcam serve on a folder, or on the carried page with the user\'s folders', async () => {
  const res = tmp('camrs-launch-');
  const exe = path.join(res, 'almostcam.exe');
  fs.writeFileSync(exe, 'MZ stand-in');
  const folder = path.join(res, 'AlmostCAM');
  fs.mkdirSync(path.join(folder, 'ui'), { recursive: true });
  const calls = [];
  const fakeSpawn = (cmd, args, opts) => { calls.push([cmd, args, opts]); const c = new EventEmitter(); c.pid = 4242; c.unref = () => {}; return c; };
  await assert.rejects(jd.launch({ serve: exe, root: folder, port: 8474 }, { spawnFn: fakeSpawn }), /page \(ui.index\.html\) is not in/);
  fs.writeFileSync(path.join(folder, 'ui', 'index.html'), '<!doctype html>');
  await assert.rejects(jd.launch({ serve: path.join(res, 'nope.exe'), root: folder }, { spawnFn: fakeSpawn }), /new engine is missing/);
  assert.equal(calls.length, 0, 'nothing started on a refusal');
  // folder mode: the folder is the program folder, its own data and out (as the classic server in its folder)
  const r = await jd.launch({ serve: exe, root: folder, port: 8474, python: 'python' }, { spawnFn: fakeSpawn, platform: 'win32' });
  assert.equal(r.pid, 4242);
  assert.equal(calls[0][0], exe, 'the engine itself, never Python');
  assert.deepEqual(calls[0][1], ['serve', '--root', folder, '--port', '8474', '--no-browser']);
  assert.equal(calls[0][2].cwd, folder);
  assert.equal(calls[0][2].detached, true);
  assert.equal(calls[0][2].windowsHide, true);
  // carried mode: --data / --out to the same folders the carried JDuctCAM.exe uses
  const data = path.join(res, 'U', 'almostcam');
  const out = path.join(res, 'D', 'AlmostCAM');
  await jd.launch({ serve: exe, root: folder, data, out, cwd: data, port: 9001 }, { spawnFn: fakeSpawn, platform: 'win32' });
  assert.deepEqual(calls[1][1], ['serve', '--root', folder, '--port', '9001', '--no-browser', '--data', data, '--out', out]);
  assert.equal(calls[1][2].cwd, data);
  assert.deepEqual(jd.serveArgs({ root: 'R', port: 1 }), ['serve', '--root', 'R', '--port', '1', '--no-browser']);
  fs.rmSync(res, { recursive: true, force: true });
});

test('launchFolder for the new engine: a folder with the page (ui/index.html), saved first, else the one found', () => {
  const home = tmp('camrs-home-');
  const saved = tmp('camrs-saved-');
  assert.equal(jd.launchFolder([saved], home, jd.PAGE_FILE), null);
  fs.mkdirSync(path.join(saved, 'ui'));
  fs.writeFileSync(path.join(saved, 'ui', 'index.html'), '');
  assert.equal(jd.launchFolder([saved], home, jd.PAGE_FILE), saved);
  assert.equal(jd.launchFolder([saved], home), null, 'the classic engine still needs ductcam_ui.py');
  const found = path.join(home, 'Desktop', 'DuctCAM');
  fs.mkdirSync(path.join(found, 'ui'), { recursive: true });
  fs.writeFileSync(path.join(found, 'ui', 'index.html'), '');
  assert.equal(jd.launchFolder([], home, jd.PAGE_FILE), found);
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(saved, { recursive: true, force: true });
});

test('the hub: the engine from Preferences (classic by default), the new one only when carried, said in the tab, stopped as one process', () => {
  const main = read('electron/main.cjs');
  assert.match(main, /const CAM_ENGINE_DEFAULT = !app\.isPackaged && process\.env\.JDCAD_CAM_ENGINE_DEFAULT === 'preview' \? 'preview' : 'classic';/, 'an installed copy defaults to the classic engine');
  assert.match(main, /jductcam\.camEngineOf\(cadPrefs\.jductcamEngine, CAM_ENGINE_DEFAULT\) === 'preview' && serve \? 'preview' : 'classic'/, 'the new engine only when carried');
  assert.match(main, /\(p\.id === 'jductcam' && state\.jductcam\.engine === 'preview'\)/, 'the tab says (Preview)');
  assert.match(main, /carried: !!plan\.program, engine: plan\.engine/, 'only the classic one-file program is stopped as a tree');
  assert.match(main, /almostcamNew: !!camServeProgram\(\), almostcamEngineDefault: CAM_ENGINE_DEFAULT/, 'app:info tells Preferences');
  const prefs = read('src/ui/prefs.js');
  assert.match(prefs, /row\('AlmostCAM engine', select\(\[\['classic', 'Classic'\], \['preview', 'New \(preview\)'\]\]/);
  assert.match(prefs, /if \(!info \|\| !info\.almostcamNew\) return;/, 'not offered when the engine is not carried');
});

test('installer: the new engine carried as resources/almostcam-rs (its program and its page) when it is there, else left out', async () => {
  const { installerConfig, checkAlmostcamRsDir, almostcamRsDirOf } = await import('../tools/build-installer.mjs');
  const root = tmp('camrs-root-');
  assert.equal(almostcamRsDirOf({ root }), '', 'no vendor/almostcam-rs: the build goes on without it');
  const d = path.join(root, 'vendor', 'almostcam-rs');
  fs.mkdirSync(d, { recursive: true });
  assert.equal(almostcamRsDirOf({ root }), '', 'an empty folder: not there yet');
  assert.throws(() => almostcamRsDirOf({ root, arg: d }), /no almostcam\.exe/, 'a folder named must hold it');
  fs.writeFileSync(path.join(d, 'almostcam.exe'), 'not a program');
  assert.throws(() => checkAlmostcamRsDir(d), /not a Windows program/);
  fs.writeFileSync(path.join(d, 'almostcam.exe'), Buffer.from('MZ....'));
  assert.throws(() => almostcamRsDirOf({ root }), /no ui.index\.html/, 'the engine without its page is refused');
  fs.mkdirSync(path.join(d, 'ui'));
  fs.writeFileSync(path.join(d, 'ui', 'index.html'), '<!doctype html>');
  assert.equal(almostcamRsDirOf({ root }), d);
  assert.equal(almostcamRsDirOf({ root: '/nowhere', env: d }), d, 'JDCAD_ALMOSTCAM_RS_DIR names it');
  const c = installerConfig({ electronVersion: '44.5.1', almostcamRsDir: d });
  assert.deepEqual(c.extraResources.filter((r) => r.to !== 'licenses' && !r.to.startsWith('licenses/')), [{ from: d, to: 'almostcam-rs', filter: ['almostcam.exe', 'ui/**/*', 'licenses/**/*'] }]);
  assert.deepEqual(installerConfig({ electronVersion: '44.5.1' }).extraResources.map((r) => r.to), ['licenses/LICENSE', 'licenses/NOTICE', 'licenses/TRADEMARKS.md', 'licenses/THIRD-PARTY-NOTICES.txt'], 'none: only the licenses are carried');
  // where it lands is where the hub looks for it
  const res = path.join(root, 'resources');
  fs.mkdirSync(path.join(res, 'almostcam-rs', 'ui'), { recursive: true });
  fs.copyFileSync(path.join(d, 'almostcam.exe'), path.join(res, 'almostcam-rs', 'almostcam.exe'));
  fs.copyFileSync(path.join(d, 'ui', 'index.html'), path.join(res, 'almostcam-rs', 'ui', 'index.html'));
  assert.ok(jd.bundledServe(res, 'win32'));
  assert.match(read('.gitignore'), /^vendor\/almostcam-rs\/$/m, 'the engine is never committed');
  fs.rmSync(root, { recursive: true, force: true });
});
