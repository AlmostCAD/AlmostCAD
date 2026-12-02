// Fetches LibreDWG's dwg2dxf for the installer (#89): the pinned Windows build from LibreDWG's own releases on GitHub,
// checked by its SHA-256, into vendor/libredwg-win64/ (not kept in git): dwg2dxf.exe and the two DLLs it needs, its
// license (COPYING, GPLv3), its README, the full source of that version (GPLv3: the source goes with the program) and
// SOURCE.txt saying what all of it is. tools/build-installer.mjs runs it when the folder is missing and puts the folder
// in the install as resources\dwg (electron/dwg.cjs runs it from there).
//   node tools/fetch-libredwg.mjs [--force]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const LIBREDWG = {
  version: '0.14.8907',
  zip: { url: 'https://github.com/LibreDWG/libredwg/releases/download/0.14.8907/libredwg-0.14.8907-win64.zip', sha256: 'd8b721ff08e96f8925e0d2b63ce430a25ab354bec397bd5c6837746e66f7ca2d' },
  source: { url: 'https://github.com/LibreDWG/libredwg/releases/download/0.14.8907/libredwg-0.14.8907.tar.xz', sha256: '35d15b3391231f6a351184498ca8711647fc178be608d53fc6b578c438651d83' },
  // what dwg2dxf.exe needs (its imports, and theirs: KERNEL32 and msvcrt come with Windows)
  files: ['dwg2dxf.exe', 'libredwg-0.dll', 'libiconv-2.dll'],
};
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DWG_DIR = path.join(ROOT, 'vendor', 'libredwg-win64');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

async function get(url) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Unpacks an archive with the system's own tools (unzip / tar; Windows 10's tar reads both). */
function unpack(archive, into, members) {
  if (/\.zip$/i.test(archive)) {
    try { execFileSync('unzip', ['-q', '-o', archive, ...members, '-d', into], { stdio: 'pipe' }); return; } catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
  execFileSync('tar', ['-xf', archive, '-C', into, ...members], { stdio: 'pipe' });
}

export async function fetchLibreDwg({ force = false, log = console.log } = {}) {
  const want = [...LIBREDWG.files, 'COPYING', 'README.txt', 'SOURCE.txt', `libredwg-${LIBREDWG.version}.tar.xz`];
  if (!force && want.every((f) => fs.existsSync(path.join(DWG_DIR, f)))) {
    const said = fs.readFileSync(path.join(DWG_DIR, 'SOURCE.txt'), 'utf8');
    if (said.includes(`LibreDWG ${LIBREDWG.version}`)) return DWG_DIR;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'libredwg-'));
  try {
    log(`[libredwg] fetching ${LIBREDWG.version} (Windows build and source)`);
    const zip = await get(LIBREDWG.zip.url);
    if (sha256(zip) !== LIBREDWG.zip.sha256) throw new Error(`the Windows build's SHA-256 is not the pinned one (${sha256(zip)})`);
    const src = await get(LIBREDWG.source.url);
    if (sha256(src) !== LIBREDWG.source.sha256) throw new Error(`the source's SHA-256 is not the pinned one (${sha256(src)})`);
    const zipFile = path.join(tmp, 'win64.zip'), srcFile = path.join(tmp, `libredwg-${LIBREDWG.version}.tar.xz`);
    fs.writeFileSync(zipFile, zip);
    fs.writeFileSync(srcFile, src);
    const out = path.join(tmp, 'out');
    fs.mkdirSync(out);
    unpack(zipFile, out, [...LIBREDWG.files, 'README.txt']);
    const top = `libredwg-${LIBREDWG.version}`;
    unpack(srcFile, out, [`${top}/COPYING`]);
    fs.renameSync(path.join(out, top, 'COPYING'), path.join(out, 'COPYING'));
    fs.rmSync(path.join(out, top), { recursive: true, force: true });
    fs.copyFileSync(srcFile, path.join(out, path.basename(srcFile)));
    fs.writeFileSync(path.join(out, 'SOURCE.txt'), [
      `LibreDWG ${LIBREDWG.version} - dwg2dxf, which AlmostTakeoff runs to convert a DWG drawing to DXF when the ODA File`,
      'Converter is not on the PC. It is a separate program: AlmostCAD runs it on the drawing and reads the DXF it writes.',
      '',
      'LibreDWG is free software from the GNU project, under the GNU General Public License version 3 (COPYING, here).',
      `Its full source for this version is here too: libredwg-${LIBREDWG.version}.tar.xz`,
      `(the same as ${LIBREDWG.source.url}).`,
      `The Windows build is LibreDWG's own: ${LIBREDWG.zip.url}`,
      '',
      'libiconv-2.dll is GNU libiconv (GNU Lesser General Public License 2.1), as it comes in that build; its source is at',
      'https://www.gnu.org/software/libiconv/.',
      '',
    ].join('\r\n'));
    for (const f of LIBREDWG.files) if (!fs.existsSync(path.join(out, f))) throw new Error(`${f} is not in the Windows build`);
    fs.rmSync(DWG_DIR, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(DWG_DIR), { recursive: true });
    fs.cpSync(out, DWG_DIR, { recursive: true });
    log(`[libredwg] ${DWG_DIR}: ${fs.readdirSync(DWG_DIR).join(', ')}`);
    return DWG_DIR;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fetchLibreDwg({ force: process.argv.includes('--force') }).catch((e) => { console.error(`[libredwg] ${e.message}`); process.exit(1); });
}
