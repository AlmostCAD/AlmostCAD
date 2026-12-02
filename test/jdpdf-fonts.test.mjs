// AlmostPDF 0.6.0 (Edit PDF, text): the hub's two font calls - the list of the system's font files and the bytes of ONE listed
// file. Made-up fonts (a name table, an OS/2 and a head table: no outlines), in a fake fonts folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const hub = require('../electron/jdpdf.cjs');

const be16 = (n) => [(n >> 8) & 255, n & 255];
const be32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
const utf16 = (s) => [...s].flatMap((c) => be16(c.charCodeAt(0)));

/** One sfnt's table list [tag, bytes] placed after a directory at `base` (the offsets are absolute in the file). */
function sfntTables(base, tables) {
  const n = tables.length;
  let off = base + 12 + 16 * n;
  const dir = [...be32(0x00010000), ...be16(n), 0, 0, 0, 0, 0, 0];
  const body = [];
  for (const [tag, bytes] of tables) {
    dir.push(...ascii(tag), 0, 0, 0, 0, ...be32(off), ...be32(bytes.length));
    body.push(...bytes);
    off += bytes.length;
  }
  return [...dir, ...body];
}
function nameTable(family, style, ps) {
  const recs = [[1, family], [2, style], [6, ps]];
  const strs = recs.map(([, s]) => utf16(s));
  let so = 0;
  const hdr = [...be16(0), ...be16(recs.length), ...be16(6 + 12 * recs.length)];
  recs.forEach(([id], i) => { hdr.push(...be16(3), ...be16(1), ...be16(0x409), ...be16(id), ...be16(strs[i].length), ...be16(so)); so += strs[i].length; });
  return [...hdr, ...strs.flat()];
}
const headTable = (macStyle) => { const t = new Array(54).fill(0); t[18] = 0x08; t[44] = macStyle >> 8; t[45] = macStyle & 255; return t; };
const os2Table = (weight, sel) => { const t = new Array(78).fill(0); t[4] = weight >> 8; t[5] = weight & 255; t[62] = sel >> 8; t[63] = sel & 255; return t; };
const fakeFont = (family, style, ps, weight, sel) => Uint8Array.from(sfntTables(0, [['OS/2', os2Table(weight, sel)], ['head', headTable(0)], ['name', nameTable(family, style, ps)]]));

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jdpdf-fonts-'));
  fs.writeFileSync(path.join(dir, 'Alpha-Regular.ttf'), fakeFont('Alpha Sans', 'Regular', 'AlphaSans-Regular', 400, 0x40));
  fs.writeFileSync(path.join(dir, 'Alpha-BoldItalic.otf'), fakeFont('Alpha Sans', 'Bold Italic', 'AlphaSans-BoldItalic', 700, 0x21));
  fs.writeFileSync(path.join(dir, 'readme.txt'), 'not a font');
  fs.writeFileSync(path.join(dir, 'broken.ttf'), 'garbage that is no font at all');
  // a collection of two fonts: ttcf header, then two directories each pointing at its own tables
  const a = sfntTables(0, []);
  void a;
  const t1 = [['OS/2', os2Table(400, 0x40)], ['head', headTable(0)], ['name', nameTable('Beta Serif', 'Regular', 'BetaSerif-Regular')]];
  const t2 = [['OS/2', os2Table(700, 0x20)], ['head', headTable(1)], ['name', nameTable('Beta Serif', 'Bold', 'BetaSerif-Bold')]];
  const head = [...ascii('ttcf'), ...be32(0x00010000), ...be32(2), ...be32(20), ...be32(0)];
  const f1 = sfntTables(20, t1);
  const second = 20 + f1.length;
  head.splice(16, 4, ...be32(second));
  const f2 = sfntTables(second, t2);
  fs.writeFileSync(path.join(dir, 'Beta.ttc'), Uint8Array.from([...head, ...f1, ...f2]));
  return dir;
}

test('fonts:list reads family, style, bold / italic from the name, OS/2 and head tables of TTF, OTF and TTC files', () => {
  const dir = folder();
  try {
    const list = hub.listFonts([dir]);
    const names = list.map((f) => `${f.family}|${f.style}|${f.bold ? 'B' : ''}${f.italic ? 'I' : ''}|${path.basename(f.path)}|${f.index}`);
    assert.deepEqual(names, ['Alpha Sans|Regular||Alpha-Regular.ttf|0', 'Alpha Sans|Bold Italic|BI|Alpha-BoldItalic.otf|0', 'Beta Serif|Regular||Beta.ttc|0', 'Beta Serif|Bold|B|Beta.ttc|1']);
    assert.equal(list[3].psName, 'BetaSerif-Bold');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('fonts:read answers the bytes of ONE listed file and nothing else (an unlisted path, a relative path and a NUL are refused)', async () => {
  const dir = folder();
  const outside = path.join(os.tmpdir(), `jdpdf-outside-${process.pid}.ttf`);
  fs.writeFileSync(outside, fakeFont('Gamma', 'Regular', 'Gamma-Regular', 400, 0x40));
  try {
    const h = hub.makeFontHandlers([dir]);
    const list = await h.list();
    const bytes = await h.read(list[0].path);
    assert.deepEqual([...bytes], [...fs.readFileSync(list[0].path)]);
    await assert.rejects(h.read(outside), /not in the font list/);
    await assert.rejects(h.read('Alpha-Regular.ttf'), /not in the font list/);
    await assert.rejects(h.read(path.join(dir, 'readme.txt')), /not in the font list/);
    await assert.rejects(h.read(`${list[0].path}\0.txt`), /listed font path/);
    await assert.rejects(h.read(42), /listed font path/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(outside, { force: true }); }
});

test('fontDirs: Windows system and per-user folders; JDPDF_FONT_DIRS replaces them; a missing folder lists nothing', () => {
  assert.deepEqual(hub.fontDirs({ WINDIR: 'C:\\Windows', LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local' }, 'win32'), [path.join('C:\\Windows', 'Fonts'), path.join('C:\\Users\\x\\AppData\\Local', 'Microsoft', 'Windows', 'Fonts')]);
  assert.deepEqual(hub.fontDirs({ JDPDF_FONT_DIRS: ['/a', '/b'].join(path.delimiter) }, 'win32'), ['/a', '/b']);
  assert.deepEqual(hub.listFonts(['/no/such/folder']), []);
});

test('the page bridge offers host.fonts.list and host.fonts.read, and no way to name a path of its own', () => {
  const pre = fs.readFileSync(new URL('../electron/jdpdf-preload.cjs', import.meta.url), 'utf8');
  assert.match(pre, /fonts: \{ list: .*invoke\('fonts:list'.*read: \(p\) => invoke\('fonts:read', String\(p \|\| ''\)\)/s);
  const main = fs.readFileSync(new URL('../electron/jdpdf.cjs', import.meta.url), 'utf8');
  assert.match(main, /handle\('fonts:list'/);
  assert.match(main, /handle\('fonts:read'/);
});
