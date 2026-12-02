// The folders Home lists (electron/hubfolders.cjs): types filtered, newest first, the cap, a folder that is gone or cannot be read.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const hf = require('../electron/hubfolders.cjs');
const hub = require('../electron/hub.cjs');

const make = (files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'home-folder-'));
  for (const [name, age] of files) {
    const f = path.join(dir, name);
    fs.writeFileSync(f, 'x');
    const t = new Date(Date.now() - age * 1000);
    fs.utimesSync(f, t, t);
  }
  return dir;
};

test('home folders: only the types a program opens are listed, each with its program, newest first', async () => {
  const dir = make([['plate.ac3d', 50], ['old.jdcad', 400], ['set.pdf', 10], ['bracket.dxf', 300], ['notes.txt', 5], ['model.ifc', 100], ['.hidden.pdf', 1], ['~$lock.pdf', 1]]);
  fs.mkdirSync(path.join(dir, 'inner.pdf')); // a folder named like a file is not a file
  const r = await hf.listFolder(dir);
  assert.equal(r.ok, true);
  assert.deepEqual(r.files.map((f) => [f.name, f.program]), [['set.pdf', 'jdpdf'], ['plate.ac3d', 'jdcad'], ['model.ifc', 'takeoff'], ['bracket.dxf', 'jdvector'], ['old.jdcad', 'jdcad']]);
  assert.equal(r.name, path.basename(dir));
  assert.equal(r.capped, false);
  assert.ok(r.files.every((f) => f.size === 1 && f.time > 0 && path.isAbsolute(f.path)));
  fs.rmSync(dir, { recursive: true });
});

test('home folders: a folder with more than the cap lists the newest and says it was capped', async () => {
  const dir = make(Array.from({ length: 12 }, (_, i) => [`part-${i}.ac3d`, i * 10]));
  const r = await hf.listFolder(dir, { cap: 5 });
  assert.equal(r.files.length, 5);
  assert.equal(r.capped, true);
  assert.deepEqual(r.files.map((f) => f.name), ['part-0.ac3d', 'part-1.ac3d', 'part-2.ac3d', 'part-3.ac3d', 'part-4.ac3d'], 'the newest five, whatever order the folder lists them in');
  assert.equal(hf.MAX_FILES, 200);
  fs.rmSync(dir, { recursive: true });
});

test('home folders: a missing folder and an unreadable one say so and list nothing', async () => {
  const gone = await hf.listFolder(path.join(os.tmpdir(), 'home-folder-does-not-exist'));
  assert.deepEqual([gone.ok, gone.error, gone.files.length], [false, 'missing', 0]);
  const denied = await hf.listFolder('/somewhere', { fs: { readdir: async () => { throw Object.assign(new Error('no'), { code: 'EACCES' }); } } });
  assert.deepEqual([denied.ok, denied.error], [false, 'unreadable']);
  // a file that goes while listing is just not listed
  const dir = make([['a.pdf', 5], ['b.pdf', 6]]);
  const real = await import('node:fs/promises');
  const flaky = { readdir: real.readdir, stat: async (f) => { if (f.endsWith('a.pdf')) throw new Error('gone'); return real.stat(f); } };
  assert.deepEqual((await hf.listFolder(dir, { fs: flaky })).files.map((f) => f.name), ['b.pdf']);
  fs.rmSync(dir, { recursive: true });
});

test('home folders: the settings file keeps absolute paths once, at most twelve', () => {
  const abs = path.join(os.tmpdir(), 'a');
  assert.deepEqual(hf.cleanFolders([abs, abs.toUpperCase(), 'relative/x', 5, '', null, `${abs}${path.sep}`]), [abs]);
  assert.equal(hf.cleanFolders(Array.from({ length: 30 }, (_, i) => path.join(os.tmpdir(), `f${i}`))).length, 12);
  assert.deepEqual(hf.cleanFolders('nope'), []);
  assert.deepEqual(hub.cleanHubPrefs({ folders: [abs] }).folders, [abs]);
});

test('home folders: the Open, Import and PDF choices know their types', () => {
  assert.equal(hf.programOfFile('x.STEP'), 'jdcad');
  assert.equal(hf.programOfFile('x.rvt'), 'takeoff');
  assert.equal(hf.programOfFile('x.zip'), null);
  assert.deepEqual(Object.keys(hf.FILTERS), ['open', 'import', 'pdf']);
  for (const list of Object.values(hf.FILTERS)) for (const f of list) for (const e of f.extensions) assert.ok(hf.programOfFile(`a.${e}`), `${e} has a program`);
});
