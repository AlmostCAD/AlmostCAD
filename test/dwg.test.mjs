// DWG drawings for AlmostTakeoff (#89, electron/dwg.cjs): converted to DXF by the ODA File Converter when it is on the PC,
// else (0.61.0) read by AlmostTakeoff's own DWG reader from R13 on (the DWG handed over as itself), else - older, or when
// the page asks - by LibreDWG's dwg2dxf (it comes with AlmostCAD); the ODA converter got by downloading its installer and
// starting it. The converters here are stand-ins that write what the real ones write; made-up drawings.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const dwg = require('../electron/dwg.cjs');
const { readSet } = require('../electron/jdtakeoff.cjs');

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dwgtest-'));
const DXF = '999\nmade-up drawing\n0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1032\n0\nENDSEC\n0\nEOF\n';
function aDwg(dir, name = 'M-101.dwg', head = 'AC1032') {
  const f = path.join(dir, name);
  fs.writeFileSync(f, Buffer.concat([Buffer.from(head, 'latin1'), Buffer.alloc(200)]));
  return f;
}
// what the real converters do with their arguments
const libreRun = ({ code = 0, write = true, calls = [] } = {}) => async (cmd, args) => {
  calls.push({ cmd, args });
  if (write) fs.writeFileSync(args[args.indexOf('-o') + 1], DXF);
  return { code, stdout: '', stderr: write ? '' : 'ERROR 0x800 decoding the drawing' };
};
const odaRun = ({ ok = true, calls = [] } = {}) => async (cmd, args) => {
  calls.push({ cmd, args });
  const [inDir, outDir] = args;
  for (const n of fs.readdirSync(inDir)) {
    if (ok) fs.writeFileSync(path.join(outDir, n.replace(/\.dwg$/i, '.dxf')), DXF);
    else fs.writeFileSync(path.join(outDir, n.replace(/\.dwg$/i, '.dwg.err')), 'Error: File is not a drawing\n');
  }
  return { code: 0, stdout: '', stderr: '' };
};

test('the ODA File Converter is found in Program Files\\ODA: the newest one installed', () => {
  const root = tmpDir();
  for (const v of ['ODAFileConverter 25.12.0', 'ODAFileConverter 26.4.0', 'ODAFileConverter 26.10.1', 'Other 99']) {
    fs.mkdirSync(path.join(root, 'ODA', v), { recursive: true });
    fs.writeFileSync(path.join(root, 'ODA', v, v.startsWith('ODA') ? 'ODAFileConverter.exe' : 'x.exe'), 'MZ');
  }
  assert.equal(dwg.findOda({ env: { ProgramFiles: root } }), path.join(root, 'ODA', 'ODAFileConverter 26.10.1', 'ODAFileConverter.exe'));
  assert.equal(dwg.findOda({ env: { ProgramFiles: tmpDir() } }), null);
  // a folder with no program in it does not count
  fs.mkdirSync(path.join(root, 'ODA', 'ODAFileConverter 27.0.0'));
  assert.match(dwg.findOda({ env: { ProgramFiles: root } }), /26\.10\.1/);
});

test('LibreDWG is found in the install\'s resources\\dwg (or where JDCAD_DWG2DXF says)', () => {
  const res = tmpDir();
  const exe = process.platform === 'win32' ? 'dwg2dxf.exe' : 'dwg2dxf';
  assert.equal(dwg.libreDwg({ resources: res, appRoot: tmpDir(), env: {} }), null);
  fs.mkdirSync(path.join(res, 'dwg'));
  fs.writeFileSync(path.join(res, 'dwg', exe), 'MZ');
  assert.equal(dwg.libreDwg({ resources: res, appRoot: tmpDir(), env: {} }), path.join(res, 'dwg', exe));
  const other = path.join(tmpDir(), 'mine');
  fs.writeFileSync(other, 'x');
  assert.equal(dwg.libreDwg({ resources: res, env: { JDCAD_DWG2DXF: other } }), other);
});

test('a DWG converts by the ODA File Converter when it is there: a folder of its own, out to DXF, audited', async () => {
  const dir = tmpDir(), calls = [];
  const file = aDwg(dir);
  const r = await dwg.convertDwg(file, { oda: 'C:/ODA/ODAFileConverter.exe', libre: '/x/dwg2dxf', tmp: dir, run: odaRun({ calls }) });
  assert.equal(r.by, 'oda');
  assert.equal(new TextDecoder().decode(r.bytes), DXF);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args.slice(2), ['ACAD2018', 'DXF', '0', '1', '*.DWG']);
  assert.notEqual(calls[0].args[0], dir); // never the drawing's own folder: a copy of it alone
  // its temporary folder is gone
  assert.deepEqual(fs.readdirSync(dir), ['M-101.dwg']);
});

test('without the ODA converter LibreDWG converts it; its warnings are said, not taken for a failure', async () => {
  const dir = tmpDir(), calls = [];
  const file = aDwg(dir, 'Plan.DWG');
  let r = await dwg.convertDwg(file, { oda: null, libre: '/x/dwg2dxf', tmp: dir, run: libreRun({ calls }) });
  assert.equal(r.by, 'libredwg');
  assert.equal(r.name, 'Plan.dxf');
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(calls[0].args.slice(0, 2), ['-y', '-o']);
  assert.equal(calls[0].args[3], file);
  r = await dwg.convertDwg(file, { libre: '/x/dwg2dxf', tmp: dir, run: libreRun({ code: 1 }) });
  assert.equal(r.by, 'libredwg');
  assert.match(r.warnings[0], /finished with warnings/);
});

test('when the ODA converter cannot convert it LibreDWG is tried, and both failing says why', async () => {
  const dir = tmpDir();
  const file = aDwg(dir);
  const both = async (cmd, args) => (/ODA/.test(cmd) ? odaRun({ ok: false })(cmd, args) : libreRun()(cmd, args));
  const r = await dwg.convertDwg(file, { oda: 'C:/ODA/ODAFileConverter.exe', libre: '/x/dwg2dxf', tmp: dir, run: both });
  assert.equal(r.by, 'libredwg');
  assert.match(r.warnings[0], /ODA File Converter could not convert it \(Error: File is not a drawing\)/);
  const none = async (cmd, args) => (/ODA/.test(cmd) ? odaRun({ ok: false })(cmd, args) : libreRun({ write: false, code: 2 })(cmd, args));
  await assert.rejects(dwg.convertDwg(file, { oda: 'C:/ODA/ODAFileConverter.exe', libre: '/x/dwg2dxf', tmp: dir, run: none }), /could not be converted: Error: File is not a drawing; ERROR 0x800/);
  assert.deepEqual(fs.readdirSync(dir), ['M-101.dwg']);
});

test('a file that is no DWG, or no converter at all, is said plainly', async () => {
  const dir = tmpDir();
  const notDwg = aDwg(dir, 'fake.dwg', '%PDF-1');
  await assert.rejects(dwg.convertDwg(notDwg, { libre: '/x/dwg2dxf', tmp: dir, run: libreRun() }), /not a DWG drawing/);
  await assert.rejects(dwg.convertDwg(aDwg(dir), { tmp: dir, run: libreRun() }), /No DWG converter was found: get the ODA File Converter/);
  // the old drawings' headers count (R2.10 to R12: "AC2.10", "AC1009")
  assert.ok(dwg.isDwg(Buffer.from('AC1009xx')) && dwg.isDwg(Buffer.from('AC2.10xx')) && !dwg.isDwg(Buffer.from('ACAD12')));
});

test('a drawing set opened by its path: an R13-2018 .dwg comes as itself for AlmostTakeoff\'s own reader; an older one converted', async () => {
  const dir = tmpDir();
  // (0.61.0) no ODA converter: the DWG's own bytes, read by the page (LibreDWG not run)
  const file = aDwg(dir);
  const calls = [];
  const f = await readSet(file, { dwg: { oda: null, libre: '/x/dwg2dxf', tmp: dir, run: libreRun({ calls }) } });
  assert.equal(f.name, 'M-101.dwg');
  assert.equal(f.path, file);
  assert.equal(Buffer.from(f.bytes).subarray(0, 6).toString('latin1'), 'AC1032');
  assert.equal(f.bytes.length, 206);
  assert.deepEqual(f.converted, { from: 'dwg', by: 'builtin', warnings: [] });
  assert.equal(calls.length, 0);
  // an R12 drawing: LibreDWG converts it
  const old = aDwg(dir, 'OLD.dwg', 'AC1009');
  const g = await readSet(old, { dwg: { oda: null, libre: '/x/dwg2dxf', tmp: dir, run: libreRun({ calls }) } });
  assert.equal(new TextDecoder().decode(g.bytes), DXF);
  assert.deepEqual(g.converted, { from: 'dwg', by: 'libredwg', warnings: [] });
  // the page's own reader could not read it: LibreDWG converts it when asked (and only LibreDWG)
  const h = await readSet(file, { via: 'libredwg', dwg: { oda: '/x/ODAFileConverter', libre: '/x/dwg2dxf', tmp: dir, run: libreRun({ calls }) } });
  assert.deepEqual(h.converted, { from: 'dwg', by: 'libredwg', warnings: [] });
  assert.equal(calls.at(-1).cmd, '/x/dwg2dxf');
  await assert.rejects(readSet(file, { via: 'libredwg', dwg: { oda: null, libre: null, tmp: dir } }), /LibreDWG, the converter that comes with AlmostCAD, is not in this install/);
  await assert.rejects(readSet(path.join(dir, 'x.dwf')), /not a drawing set \(PDF, DXF, DWG\)/);
});

test('with the ODA converter it converts every DWG; when it fails, an R13-2018 DWG is read by AlmostTakeoff itself', async () => {
  const dir = tmpDir();
  const file = aDwg(dir);
  const f = await readSet(file, { dwg: { oda: '/x/ODAFileConverter', libre: '/x/dwg2dxf', tmp: dir, run: odaRun() } });
  assert.equal(new TextDecoder().decode(f.bytes), DXF);
  assert.deepEqual(f.converted, { from: 'dwg', by: 'oda', warnings: [] });
  // ODA fails: the DWG itself, with why (LibreDWG is not run for one the own reader reads)
  const calls = [];
  const g = await readSet(file, { dwg: { oda: '/x/ODAFileConverter', libre: '/x/dwg2dxf', tmp: dir, run: odaRun({ ok: false, calls }) } });
  assert.equal(g.converted.by, 'builtin');
  assert.match(g.converted.warnings[0], /^The ODA File Converter could not convert it \(Error: File is not a drawing\): AlmostTakeoff read it itself$/);
  assert.equal(calls.length, 1);
  assert.equal(Buffer.from(g.bytes).subarray(0, 6).toString('latin1'), 'AC1032');
  // an R12 one with ODA failing: LibreDWG, as before
  const old = aDwg(dir, 'OLD.dwg', 'AC1009');
  const both = [];
  const run = async (cmd, args) => (cmd === '/x/dwg2dxf' ? libreRun({ calls: both })(cmd, args) : odaRun({ ok: false, calls: both })(cmd, args));
  const h = await readSet(old, { dwg: { oda: '/x/ODAFileConverter', libre: '/x/dwg2dxf', tmp: dir, run } });
  assert.equal(h.converted.by, 'libredwg');
  assert.equal(both.length, 2);
  assert.ok(dwg.builtInReads(Buffer.from('AC1012xx')) && dwg.builtInReads(Buffer.from('AC1032xx')) && !dwg.builtInReads(Buffer.from('AC1009xx')) && !dwg.builtInReads(Buffer.from('AC1040xx')));
});

test('getting the ODA File Converter: its installer downloaded and started; anything else opens its page', async () => {
  const MSI = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 1, 2, 3]);
  const dir = tmpDir();
  let opened = null, asked = null;
  let r = await dwg.getOda({ download: async (u) => { asked = u; return MSI; }, open: async (f) => { opened = f; return ''; }, tmp: dir });
  assert.equal(asked, dwg.ODA_MSI_URL);
  assert.deepEqual(r, { started: true, file: path.join(dir, 'ODAFileConverter.msi') });
  assert.equal(opened, r.file);
  assert.deepEqual([...fs.readFileSync(r.file)], [...MSI]);
  r = await dwg.getOda({ download: async () => Buffer.from('<!doctype html><title>Sign in</title>'), open: async () => '', tmp: dir });
  assert.deepEqual(r, { page: true, why: 'the download was not the installer' });
  r = await dwg.getOda({ download: async () => { throw new Error('HTTP 503'); }, open: async () => '', tmp: dir });
  assert.match(r.why, /did not work \(HTTP 503\)/);
  r = await dwg.getOda({ download: async () => MSI, open: async () => 'No application is associated', tmp: dir });
  assert.match(r.why, /could not be started \(No application is associated\)/);
  assert.match(dwg.ODA_MSI_URL, /^https:\/\/www\.opendesign\.com\//);
});
