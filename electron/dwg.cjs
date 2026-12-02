'use strict';
/**
 * DWG drawings for AlmostTakeoff (#89; 0.61.0 "DWG built in"): which program reads a DWG.
 *
 *   - The ODA File Converter (free, from the Open Design Alliance; the user installs it - "Get the ODA File
 *     Converter" downloads its installer and starts it, and the user accepts ODA's license there) is used when it is on the PC:
 *     it reads every DWG version exactly. Its DXF is read as any DXF is.
 *   - Otherwise (0.61.0) AlmostTakeoff reads the DWG itself (src/jdtakeoff/engine/dwg.js, CadCraft's cc-dwg reader):
 *     AutoCAD R13 (1994) to the 2018 format - what jdtakeoff.cjs readSet hands the page is the DWG's own bytes.
 *   - LibreDWG's dwg2dxf, which ships with AlmostCAD (GPLv3, a program of its own run on the file: its license and source
 *     are in the install folder's resources\dwg), converts what the built-in reader does not read: a DWG older than R13
 *     (R11, R12: pieces may be missing - the ODA converter reads those exactly), or one the built-in reader fails on.
 *
 * Nothing here deletes anything but its own temporary folder.
 *
 *   findOda({ env, fs }) -> path of ODAFileConverter.exe (the newest installed) | null
 *   libreDwg({ resources, appRoot, env, fs }) -> path of dwg2dxf(.exe) | null
 *   converters(opts) -> { oda, libre }
 *   convertDwg(file, { oda, libre, tmp, run, fs }) -> Promise<{ bytes: Uint8Array, by: 'oda' | 'libredwg', name, warnings }>
 *   builtInReads(head) -> whether AlmostTakeoff's own reader reads a DWG starting with these bytes (R13 to 2018)
 *   getOda({ download, open, tmp }) -> Promise<{ started: true, file } | { page: true, why }>
 */
const nodeFs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

/** Where the ODA File Converter's installer is (a fixed name on ODA's free downloads page; it is always the newest). */
const ODA_MSI_URL = 'https://www.opendesign.com/guestfiles/get?filename=ODAFileConverter_QT6_vc16_amd64dll.msi';
/** ODA's download page (opened in the browser when the installer could not be fetched). */
const ODA_PAGE_URL = 'https://www.opendesign.com/guestfiles/oda_file_converter';
const BY_WORD = { oda: 'the ODA File Converter', libredwg: 'LibreDWG (the free converter that comes with AlmostCAD)' };

/** The version in a folder name ("ODAFileConverter 26.4.0" -> [26, 4, 0]). */
const versionOf = (name) => (String(name).match(/(\d+(?:\.\d+)*)\s*$/)?.[1] || '0').split('.').map(Number);
const newer = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d > 0; } return false; };

/** The ODA File Converter on this PC: an env override, else the newest Program Files\ODA\ODAFileConverter* folder. */
function findOda({ env = process.env, fs = nodeFs } = {}) {
  if (env.JDCAD_ODA) return fs.existsSync(env.JDCAD_ODA) ? env.JDCAD_ODA : null;
  const roots = [env.ProgramFiles, env['ProgramW6432'], env['ProgramFiles(x86)']].filter(Boolean).map((r) => path.join(r, 'ODA'));
  let best = null;
  for (const root of [...new Set(roots)]) {
    let names = [];
    try { names = fs.readdirSync(root); } catch { continue; }
    for (const n of names) {
      if (!/^ODAFileConverter/i.test(n)) continue;
      const exe = path.join(root, n, 'ODAFileConverter.exe');
      if (!fs.existsSync(exe)) continue;
      const v = versionOf(n);
      if (!best || newer(v, best.v)) best = { exe, v };
    }
  }
  return best ? best.exe : null;
}

/** LibreDWG's dwg2dxf: an env override, the installed app's resources\dwg, or vendor/libredwg in a source tree. */
function libreDwg({ resources = process.resourcesPath, appRoot = path.join(__dirname, '..'), env = process.env, fs = nodeFs } = {}) {
  if (env.JDCAD_DWG2DXF) return fs.existsSync(env.JDCAD_DWG2DXF) ? env.JDCAD_DWG2DXF : null;
  const exe = process.platform === 'win32' ? 'dwg2dxf.exe' : 'dwg2dxf';
  for (const dir of [resources && path.join(resources, 'dwg'), path.join(appRoot, 'vendor', 'libredwg')].filter(Boolean)) {
    const p = path.join(dir, exe);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

const converters = (opts = {}) => ({ oda: findOda(opts), libre: libreDwg(opts) });

/** Runs a program (no shell): -> { code, stdout, stderr } (never throws for a non-zero exit). */
function runProgram(cmd, args, { timeout = 180000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err && (err.code === 'ENOENT' || err.code === 'EACCES')) return reject(new Error(`${path.basename(cmd)} could not be started (${err.code})`));
      if (err && err.killed) return reject(new Error(`${path.basename(cmd)} took more than ${Math.round(timeout / 1000)} s and was stopped`));
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

/** Whether bytes start like a DWG ("AC1015"...; R2.x-R12 "AC10xx"/"AC2.10"). */
const isDwg = (b) => b && b.length >= 6 && b[0] === 0x41 && b[1] === 0x43 && /^AC[0-9.]{4}$/.test(Buffer.from(b.subarray(0, 6)).toString('latin1'));
/** (0.61.0) The DWG versions AlmostTakeoff's own reader reads (engine/dwg.js FAMILIES): R13 (AC1012) to 2018 (AC1032). */
const BUILT_IN = new Set(['AC1012', 'AC1014', 'AC1015', 'AC1018', 'AC1021', 'AC1024', 'AC1027', 'AC1032']);
const builtInReads = (b) => isDwg(b) && BUILT_IN.has(Buffer.from(b.subarray(0, 6)).toString('latin1'));

/**
 * A DWG converted to DXF in a folder of its own under tmp (gone afterwards): the ODA converter when there is one, else
 * LibreDWG; when the ODA converter fails, LibreDWG is tried. -> { bytes, by, name, warnings }
 */
async function convertDwg(file, { oda = null, libre = null, tmp = os.tmpdir(), run = runProgram, fs = nodeFs } = {}) {
  const head = Buffer.alloc(6);
  const fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, head, 0, 6, 0); } finally { fs.closeSync(fd); }
  if (!isDwg(head)) throw new Error(`${path.basename(file)} is not a DWG drawing (it does not start the way a DWG does)`);
  if (!oda && !libre) throw new Error('No DWG converter was found: get the ODA File Converter (READ > ODA Converter), or reinstall AlmostCAD to bring back the one that comes with it');
  const work = fs.mkdtempSync(path.join(tmp, 'almost-dwg-'));
  const stem = path.basename(file).replace(/\.dwg$/i, '');
  const errors = [];
  try {
    const tries = [oda && 'oda', libre && 'libredwg'].filter(Boolean);
    for (const by of tries) {
      const out = path.join(work, by);
      fs.mkdirSync(out, { recursive: true });
      let dxf = null, warnings = [];
      try {
        if (by === 'oda') {
          // ODA converts a folder: the drawing alone in one of its own, out to DXF (AutoCAD 2018 text DXF, audited)
          const inDir = path.join(work, 'in');
          fs.mkdirSync(inDir, { recursive: true });
          fs.copyFileSync(file, path.join(inDir, `${stem}.dwg`));
          const r = await run(oda, [inDir, out, 'ACAD2018', 'DXF', '0', '1', '*.DWG']);
          dxf = path.join(out, `${stem}.dxf`);
          if (!fs.existsSync(dxf)) {
            const err = fs.readdirSync(out).find((n) => /\.err$/i.test(n));
            throw new Error((err ? fs.readFileSync(path.join(out, err), 'utf8').trim().split(/\r?\n/).slice(0, 3).join(' ') : '') || r.stderr.trim().split(/\r?\n/)[0] || `it wrote no DXF (exit ${r.code})`);
          }
        } else {
          dxf = path.join(out, `${stem}.dxf`);
          const r = await run(libre, ['-y', '-o', dxf, file]);
          if (!fs.existsSync(dxf) || fs.statSync(dxf).size < 64) throw new Error(r.stderr.trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || `it wrote no DXF (exit ${r.code})`);
          // (it writes the DXF and says so when it met objects it does not know: a warning, not a failure)
          if (r.code !== 0) warnings.push(`LibreDWG finished with warnings (exit ${r.code}): check the sheets against the drawing`);
        }
        const buf = fs.readFileSync(dxf);
        if (errors.length) warnings.unshift(`The ODA File Converter could not convert it (${errors[0]}): LibreDWG did`);
        return { bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), by, name: `${stem}.dxf`, warnings };
      } catch (e) {
        errors.push(String(e?.message || e));
      }
    }
    throw new Error(`${path.basename(file)} could not be converted: ${errors.join('; ')}`);
  } finally {
    try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* the temp folder stays: harmless */ }
  }
}

/** An MSI starts with the compound-file header D0 CF 11 E0 A1 B1 1A E1. */
const isMsi = (b) => b && b.length > 8 && [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((x, i) => b[i] === x);

/**
 * Gets the ODA File Converter: its installer downloaded (download(url) -> Promise<Buffer>) to tmp and started
 * (open(file) -> Promise<string error | ''>, Electron's shell.openPath) - the person installs it and accepts ODA's license
 * there. When the download fails or is not an installer: { page: true, why } (the caller opens ODA_PAGE_URL).
 */
async function getOda({ download, open, tmp = os.tmpdir(), fs = nodeFs } = {}) {
  let buf;
  try { buf = await download(ODA_MSI_URL); } catch (e) { return { page: true, why: `the download did not work (${e?.message || e})` }; }
  if (!isMsi(buf)) return { page: true, why: 'the download was not the installer' };
  const file = path.join(tmp, 'ODAFileConverter.msi');
  fs.writeFileSync(file, buf);
  const err = await open(file);
  if (err) return { page: true, why: `its installer could not be started (${err})` };
  return { started: true, file };
}

module.exports = { findOda, libreDwg, converters, convertDwg, getOda, runProgram, isDwg, builtInReads, isMsi, ODA_MSI_URL, ODA_PAGE_URL, BY_WORD };
