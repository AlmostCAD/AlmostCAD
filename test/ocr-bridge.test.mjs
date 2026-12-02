// The hub's OCR for the new AlmostTakeoff (electron/ocr.cjs): which Tesseract it runs, the pictures it takes, Tesseract's TSV split
// back per picture, a run stopped when it takes too long, its temp folder gone afterwards; and a real run when this machine has
// Tesseract.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ocr = require('../electron/ocr.cjs');

/** A PGM picture: w x h, all `v`. */
const pgm = (w, h, v = 255) => new Uint8Array([...Buffer.from(`P5\n${w} ${h}\n255\n`), ...new Uint8Array(w * h).fill(v)]);

test('findTesseract: the one the installer carries, else one named, else the PATH (never in an installed copy)', () => {
  const has = (...files) => (p) => files.includes(p);
  const res = '/opt/AlmostCAD/resources';
  const carried = path.join(res, 'tesseract', 'tesseract');
  assert.deepEqual(ocr.findTesseract({ resources: res, env: {}, platform: 'linux', exists: has(carried, path.join(res, 'tesseract', 'tessdata')), which: () => '/usr/bin/tesseract' }), { exe: carried, tessdata: path.join(res, 'tesseract', 'tessdata') });
  assert.equal(ocr.findTesseract({ resources: res, env: {}, platform: 'win32', exists: has(path.join(res, 'tesseract', 'tesseract.exe')), which: () => null }).exe, path.join(res, 'tesseract', 'tesseract.exe'), 'tesseract.exe on Windows');
  assert.deepEqual(ocr.findTesseract({ resources: res, env: { JDCAD_TESSERACT: '/x/t/tesseract' }, platform: 'linux', exists: has('/x/t/tesseract'), which: () => null }), { exe: '/x/t/tesseract', tessdata: null });
  assert.equal(ocr.findTesseract({ resources: res, env: { JDCAD_TESSERACT: 'relative/tesseract' }, platform: 'linux', exists: () => false, which: () => null }), null, 'a relative name is not taken');
  assert.deepEqual(ocr.findTesseract({ resources: res, env: {}, platform: 'linux', exists: () => false, which: () => '/usr/bin/tesseract' }), { exe: '/usr/bin/tesseract', tessdata: null });
  assert.equal(ocr.findTesseract({ resources: res, env: {}, platform: 'linux', packaged: true, exists: () => false, which: () => '/usr/bin/tesseract' }), null, 'an installed copy uses only its own');
});

test('splitTsv: one TSV per picture, by its page number, each with the header', () => {
  const head = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext';
  const tsv = [head, '1\t1\t0\t0\t0\t0\t0\t0\t10\t10\t-1\t', '5\t1\t1\t1\t1\t1\t2\t3\t4\t5\t96\tDUCT', '5\t2\t1\t1\t1\t1\t2\t3\t4\t5\t90\tSUPPLY AIR', '5\t9\t1\t1\t1\t1\t2\t3\t4\t5\t90\tNOT MINE'].join('\n');
  const [a, b, c] = ocr.splitTsv(tsv, 3);
  assert.ok(a.startsWith(head) && a.includes('DUCT') && !a.includes('SUPPLY'));
  assert.ok(b.includes('SUPPLY AIR') && !b.includes('DUCT'));
  assert.equal(c, `${head}\n`, 'a picture with no words: the header alone');
  assert.ok(![a, b, c].some((t) => t.includes('NOT MINE')), 'a page beyond the list is nobody\'s');
});

test('checkPictures: only PGM pictures, a key, a way of reading the program knows', () => {
  assert.throws(() => ocr.checkPictures([]), /pictures/);
  assert.throws(() => ocr.checkPictures([{ key: 'ab', psm: '11', bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]) }]), /not a PGM/);
  assert.throws(() => ocr.checkPictures([{ key: 'ab', psm: '3', bytes: pgm(2, 2) }]), /segmentation/);
  assert.throws(() => ocr.checkPictures([{ key: '../x', psm: '11', bytes: pgm(2, 2) }]), /key/);
  assert.equal(ocr.checkPictures([{ key: 'ab12', psm: '7', bytes: pgm(2, 2) }]).length, 1);
});

test('readPictures: a run that takes too long is stopped, and its folder goes', { skip: process.platform === 'win32' }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ocrb-'));
  const slow = path.join(tmp, 'slow-tesseract');
  fs.writeFileSync(slow, '#!/bin/sh\nsleep 5\n', { mode: 0o755 });
  const work = path.join(tmp, 'work');
  fs.mkdirSync(work);
  await assert.rejects(ocr.readPictures({ exe: slow, tessdata: null }, [{ key: 'a1', psm: '11', bytes: pgm(4, 4) }], { tmp: work, timeout: 300 }), /took more than/);
  assert.deepEqual(fs.readdirSync(work), [], 'the pictures\' folder is gone');
  await assert.rejects(ocr.readPictures({ exe: path.join(tmp, 'none'), tessdata: null }, [{ key: 'a1', psm: '11', bytes: pgm(4, 4) }], { tmp: work }), /could not be started/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

const real = ocr.findTesseract({ resources: '', env: process.env });
test('readPictures: this machine\'s Tesseract reads a list of pictures, each answer under its own key', { skip: !real && 'no Tesseract on this machine' }, async () => {
  const pics = [{ key: 'aa', psm: '11', bytes: pgm(40, 20) }, { key: 'bb', psm: '7', bytes: pgm(30, 12) }, { key: 'cc', psm: '11', bytes: pgm(20, 20, 0) }];
  const out = await ocr.readPictures(real, pics);
  assert.deepEqual(out.map((o) => o.key), ['aa', 'bb', 'cc'], 'in the order asked');
  for (const o of out) assert.match(o.tsv, /^level\tpage_num/, 'each a TSV with its header');
});

test('installer: the Tesseract folder is checked and carried as resources\\tesseract (its program, its model, its licences)', async () => {
  const { installerConfig, checkTesseractDir } = await import('../tools/build-installer.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tessdir-'));
  assert.throws(() => checkTesseractDir(tmp), /no tesseract\.exe/);
  fs.writeFileSync(path.join(tmp, 'tesseract.exe'), 'not a program');
  assert.throws(() => checkTesseractDir(tmp), /not a Windows program/);
  fs.writeFileSync(path.join(tmp, 'tesseract.exe'), Buffer.from('MZ....'));
  assert.throws(() => checkTesseractDir(tmp), /eng\.traineddata/);
  fs.mkdirSync(path.join(tmp, 'tessdata'));
  fs.writeFileSync(path.join(tmp, 'tessdata', 'eng.traineddata'), 'x');
  assert.throws(() => checkTesseractDir(tmp), /licences/);
  fs.mkdirSync(path.join(tmp, 'licences'));
  for (const f of ['tesseract-LICENSE.txt', 'leptonica-license.txt', 'zlib-LICENSE.txt', 'tessdata_fast-LICENSE.txt']) fs.writeFileSync(path.join(tmp, 'licences', f), 'x');
  assert.equal(checkTesseractDir(tmp), tmp);
  const c = installerConfig({ electronVersion: '44.5.1', tesseractDir: tmp });
  assert.deepEqual(c.extraResources.find((r) => r.to === 'tesseract'), { from: tmp, to: 'tesseract', filter: ['tesseract.exe', 'tessdata/**/*', 'licences/**/*'] });
  assert.equal(installerConfig({ electronVersion: '44.5.1' }).extraResources.find((r) => r.to === 'tesseract'), undefined, 'none named: none carried (the build itself refuses that without --no-ocr)');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('the notices name what the installer carries for OCR', () => {
  const t = fs.readFileSync(new URL('../src/jdtakeoff/THIRD-PARTY.txt', import.meta.url), 'utf8');
  for (const w of ['Tesseract', '5.5.4', 'Leptonica', '1.87.0', 'zlib', '1.3.2', 'tessdata_fast 4.1.0', 'resources\\tesseract']) assert.ok(t.includes(w), w);
});
