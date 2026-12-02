'use strict';
/**
 * OCR for the new AlmostTakeoff (a WebAssembly program in the AlmostTakeoff tab): the program cannot run a program, so the hub
 * runs Tesseract for it. The program hands its host page the pictures its reading asks for (PGM, each with the way it is to be
 * read: '11' sparse text, '7' one line); the page hands them here (electron/jdtakeoff.cjs 'jdtakeoff:ocr:run'); Tesseract
 * reads them - its own program, given arguments only (no shell), in a temp folder of its own, stopped when it takes too long -
 * and each picture's TSV goes back. Pure where it can be: findTesseract and splitTsv are Node-tested (test/ocr-bridge.test.mjs).
 *
 * Which Tesseract: the one the installer carries (resources\tesseract\tesseract.exe with its tessdata), else JDCAD_TESSERACT or
 * ALMOSTTAKEOFF_TESSERACT (a test or a developer: its tessdata beside it when there is one), else `tesseract` on the PATH
 * (a developer's own; never in an installed copy).
 */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const PSMS = new Set(['11', '7']);
const MAX_PICTURES = 4000; // one call
const MAX_BYTES = 1024 * 1024 * 1024; // one call's pictures together
const RUN_MS = 180000; // one Tesseract run (a few pictures read as a list)
const LANES = Math.max(1, Math.min(4, (os.cpus() || []).length || 1));

/** Where Tesseract is: { exe, tessdata } (tessdata null: its own), or null. `exists` / `which` injectable for tests. */
function findTesseract({ resources = process.resourcesPath, env = process.env, packaged = false, platform = process.platform, exists = fs.existsSync, which = whichOnPath } = {}) {
  const exeName = platform === 'win32' ? 'tesseract.exe' : 'tesseract';
  const withData = (exe) => {
    const d = path.join(path.dirname(exe), 'tessdata');
    return { exe, tessdata: exists(d) ? d : null };
  };
  if (resources) {
    const exe = path.join(resources, 'tesseract', exeName);
    if (exists(exe)) return withData(exe);
  }
  for (const v of [env.JDCAD_TESSERACT, env.ALMOSTTAKEOFF_TESSERACT]) {
    if (v && path.isAbsolute(v) && exists(v)) return withData(v);
  }
  if (packaged) return null; // (an installed copy uses only the one it carries)
  const onPath = which(exeName, env);
  return onPath ? { exe: onPath, tessdata: null } : null;
}

/** A program on the PATH (a file of that name in one of its folders), or null. */
function whichOnPath(name, env = process.env) {
  for (const dir of String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)) {
    const p = path.join(dir, name);
    try { if (fs.statSync(p).isFile()) return p; } catch { /* not here */ }
  }
  return null;
}

/** Tesseract's TSV of a list of pictures split into one TSV per picture (by its page_num, 1 up): -> [text] of n. */
function splitTsv(tsv, n) {
  const lines = String(tsv || '').split(/\r?\n/);
  const head = lines[0] && lines[0].startsWith('level') ? lines[0] : 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext';
  const out = Array.from({ length: n }, () => [head]);
  for (const line of lines) {
    const f = line.split('\t');
    if (f.length < 12 || f[0] === 'level') continue;
    const page = Number.parseInt(f[1], 10);
    if (page >= 1 && page <= n) out[page - 1].push(line);
  }
  return out.map((l) => `${l.join('\n')}\n`);
}

/** Runs a program with arguments only (no shell): -> stdout; rejects with words (its stderr) or when it takes too long. */
function run(exe, args, { cwd, timeout = RUN_MS }) {
  return new Promise((resolve, reject) => {
    execFile(exe, args, { cwd, timeout, windowsHide: true, maxBuffer: 256 * 1024 * 1024, killSignal: 'SIGKILL' }, (err, stdout, stderr) => {
      if (err && (err.code === 'ENOENT' || err.code === 'EACCES')) return reject(new Error(`Tesseract could not be started (${err.code})`));
      if (err && err.killed) return reject(new Error(`Tesseract took more than ${Math.round(timeout / 1000)} s and was stopped`));
      if (err) return reject(new Error(`Tesseract could not read the pictures: ${String(stderr || err.message).trim().split(/\r?\n/).slice(-1)[0]}`));
      resolve(String(stdout || ''));
    });
  });
}

/** Checks one call's pictures: [{ key, psm, bytes }] with PGM bytes; throws with words. */
function checkPictures(pictures) {
  if (!Array.isArray(pictures) || !pictures.length) throw new TypeError('ocr: pictures to read');
  if (pictures.length > MAX_PICTURES) throw new Error(`ocr: at most ${MAX_PICTURES} pictures at a time`);
  let total = 0;
  return pictures.map((p, i) => {
    const key = String((p && p.key) || '');
    const psm = String((p && p.psm) || '');
    const b = p && p.bytes;
    const bytes = b instanceof Uint8Array ? b : b instanceof ArrayBuffer ? new Uint8Array(b) : null;
    if (!/^[0-9a-f]{1,64}$/.test(key)) throw new TypeError(`ocr: picture ${i + 1}'s key`);
    if (!PSMS.has(psm)) throw new TypeError(`ocr: picture ${i + 1}: page segmentation 11 or 7`);
    if (!bytes || bytes.length < 8 || bytes[0] !== 0x50 || bytes[1] !== 0x35) throw new TypeError(`ocr: picture ${i + 1} is not a PGM picture`);
    total += bytes.length;
    if (total > MAX_BYTES) throw new Error('ocr: the pictures are too large together');
    return { key, psm, bytes };
  });
}

/**
 * Reads the pictures with Tesseract: -> [{ key, tsv }] in their order. They go to a temp folder of their own, are read as lists
 * (one way of reading per list, at most LANES runs at once), and the folder goes afterwards.
 */
async function readPictures(t, pictures, { tmp = os.tmpdir(), timeout = RUN_MS, lanes = LANES } = {}) {
  if (!t || !t.exe) throw new Error('no Tesseract');
  const pics = checkPictures(pictures);
  const dir = await fsp.mkdtemp(path.join(tmp, 'almosttakeoff-ocr-'));
  try {
    const out = new Array(pics.length);
    // the lists: by way of reading, each cut into at most `lanes` lists
    const jobs = [];
    for (const psm of PSMS) {
      const idx = pics.map((p, i) => (p.psm === psm ? i : -1)).filter((i) => i >= 0);
      if (!idx.length) continue;
      const per = Math.ceil(idx.length / Math.min(lanes, idx.length));
      for (let k = 0; k < idx.length; k += per) jobs.push({ psm, idx: idx.slice(k, k + per) });
    }
    await Promise.all(jobs.map(async (job, j) => {
      const list = [];
      for (const i of job.idx) {
        const f = path.join(dir, `${j}-${i}.pgm`);
        await fsp.writeFile(f, pics[i].bytes);
        list.push(f);
      }
      const lf = path.join(dir, `list-${j}.txt`);
      await fsp.writeFile(lf, `${list.join('\n')}\n`);
      const args = [...(t.tessdata ? ['--tessdata-dir', t.tessdata] : []), lf, 'stdout', '-l', 'eng', '--psm', job.psm, 'tsv'];
      const tsv = await run(t.exe, args, { cwd: dir, timeout });
      splitTsv(tsv, job.idx.length).forEach((text, k) => { out[job.idx[k]] = { key: pics[job.idx[k]].key, tsv: text }; });
    }));
    return out;
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { findTesseract, whichOnPath, splitTsv, checkPictures, readPictures, PSMS, MAX_PICTURES };
