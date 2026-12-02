// Shop drawings print full size (0.64.0), through real Electron (throw-away profile): the made-up sample set's takeoff
// with its sheet, New Shop Drawing's two sheets - ARCH E standing with the strip along the bottom, ARCH E1 lying with it
// down the right - each written as a PDF by Export PDF's own print job (printToPDF): every page 36 x 48 standing, or
// 42 x 30 lying, the duct plan and the strip in it, (0.65.0) its labels, and (0.67.0) a bookmark for each sheet. Then
// (0.94.0) the duct's IFC loaded back as another trade's model and clash-checked (the main process's file read and the
// meshing worker, which only the packaged app can prove: the ship runs this suite against the asar).
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-shopdrawing.mjs       (needs `node build.mjs` first)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-shop-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-shop-work-'));
const docs = path.join(work, 'Documents');
fs.mkdirSync(docs);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 150) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark' }));
fs.writeFileSync(path.join(profile, 'hub.json'), JSON.stringify({ showHome: true }));

// the takeoff AlmostTakeoff reads off the sample set's plan (page 2)
const SET = fs.readFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.pdf'));
const R = await readSet(new Uint8Array(SET), { pdfjs });
const T = designTakeoff(R, R.plans.find((p) => p.page === 2), { file: 'Sample Set.pdf' });
try { await R.set?.close?.(); } catch { /* let go */ }

/** pdfinfo's page sizes of a PDF: ["2592 x 3456", ...] (points). */
const sizes = (file) => {
  const out = execFileSync('pdfinfo', ['-f', '1', '-l', '99', file], { encoding: 'utf8' });
  return [...out.matchAll(/Page\s+\d+ size:\s+([\d.]+) x ([\d.]+) pts/g)].map((m) => `${Math.round(+m[1])} x ${Math.round(+m[2])}`);
};

const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP], { env: { ...process.env, JDCAD_USER_DATA: profile, JDCAD_DOCUMENTS_DIR: docs, HOME: work, XDG_CONFIG_HOME: path.join(work, '.config') }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
proc.stdout.on('data', (x) => { log += x; });
proc.stderr.on('data', (x) => { log += x; });
let browser = null;
try {
  for (let i = 0; i < 120 && !browser; i++) { await sleep(250); try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`); } catch { /* not yet */ } }
  if (!check(!!browser, 'Electron AlmostCAD started')) throw new Error(log.slice(-1500));
  const ctx = browser.contexts()[0];
  const pageOf = async (re, ms = 60000) => until(() => ctx.pages().find((x) => re.test(x.url())) || null, ms);
  const hub = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  const cad = await pageOf(/^app:\/\/jdcad\/index\.html/);
  await until(async () => !(await hub.evaluate(() => window.jdhub.state())).loading, 90000);
  await cad.waitForFunction(() => window.jdcadHost && window.jdcad?.doc, null, { timeout: 60000 });
  await hub.evaluate(() => window.jdhub.open('jdcad'));
  const call = (m, p) => cad.evaluate(([a, b]) => window.jdcad.automation.call(a, b), [m, p]);

  // ── the takeoff and its sheet ──
  await cad.evaluate(() => { window.jdcad.runCommand('takeoff.open'); });
  await sleep(600);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'the takeoff opens in TAKEOFF');
  await cad.evaluate(async (b64) => {
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    await window.jdcad.takeoffWs.openSheet(bytes, { file: 'Sample Set.pdf', page: 2 });
  }, SET.toString('base64'));
  await call('takeoff', { action: 'all' });
  await sleep(500);

  for (const [sheet, scale, want, label] of [['bottom', 1 / 48, '2592 x 3456', '36 x 48 standing'], ['side', 1 / 24, '3024 x 2160', '42 x 30 lying']]) {
    await cad.evaluate(() => { window.jdcad.runCommand('drawing.newShop'); });
    await cad.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'NEW SHOP DRAWING'), null, { timeout: 20000 });
    await cad.evaluate(([sh, sc]) => {
      const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'NEW SHOP DRAWING');
      const sel = m.querySelectorAll('select');
      sel[0].value = sh; sel[0].dispatchEvent(new Event('change'));
      sel[1].value = String(sc); sel[1].dispatchEvent(new Event('change'));
      [...m.querySelectorAll('.modal-foot button')].find((b) => b.textContent === 'OK').click();
    }, [sheet, scale]);
    await cad.waitForFunction((sh) => window.jdcad.drawingWs?.drawing?.shop && window.jdcad.drawingWs.drawing.size === (sh === 'bottom' ? 'ARCH-E' : 'ARCH-E1'), sheet, { timeout: 30000 });
    // the sheet's architecture read before printing (the print job waits for it too)
    await cad.waitForFunction(() => { const w = window.jdcad.drawingWs; return [...(w.viewData?.values() || [])].every((d) => d && !d.bgPending); }, null, { timeout: 60000 });
    const n = await cad.evaluate(() => window.jdcad.drawingWs.drawing.sheets.length);
    const file = path.join(work, `shop-${sheet}.pdf`);
    const t0 = Date.now();
    const r = await call('export_drawing', { format: 'pdf', path: file, overwrite: true });
    check(r.ok && fs.existsSync(file), `Export PDF writes ${path.basename(file)}${r.ok ? '' : `: ${r.error}`} (${((Date.now() - t0) / 1000).toFixed(1)} s, ${fs.existsSync(file) ? Math.round(fs.statSync(file).size / 1024) : 0} KB)`);
    const s = sizes(file);
    check(s.length === n && s.every((x) => x === want), `${n} page${n === 1 ? '' : 's'} ${label} (${s.join(', ')})`);
    const text = execFileSync('pdftotext', [file, '-'], { encoding: 'utf8' });
    check(/RECORD OF TRADE COORDINATION/.test(text) && /DUCTWORK PLAN/.test(text) && (n === 1 || /MATCH LINE - SEE SD-10\d/.test(text)), 'the strip and the duct plan are in it');
    // (0.65.0) and the duct labels: sizes with their heights, lengths, piece numbers
    check(/T=\d+'-\d/.test(text) && /B=\d+'-\d/.test(text) && /\b60"/.test(text), 'the duct labels print (T= / B= heights, 60" lengths)');
    // (0.67.0) bookmarked by sheet: each page's drawing number (and title) in the PDF's outline, pointing at its page
    const task = pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), isEvalSupported: false });
    const pdoc = await task.promise;
    const ol = (await pdoc.getOutline()) || [];
    const pagesOf = [];
    for (const o of ol) {
      const dest = typeof o.dest === 'string' ? await pdoc.getDestination(o.dest) : o.dest;
      pagesOf.push(Array.isArray(dest) && dest[0] ? (await pdoc.getPageIndex(dest[0])) + 1 : 0);
    }
    check(ol.length === n && ol.every((o, i) => /^SD-10\d/.test(o.title) && pagesOf[i] === i + 1), `bookmarked by sheet (${ol.map((o, i) => `${o.title} -> page ${pagesOf[i]}`).join(' | ')})`);
    await task.destroy();
  }

  // ── (0.94.0) another trade's model, the way the packaged app reads one: the duct written as IFC, loaded back (the
  // main process reads the file, a worker meshes it), its mechanical trade shown, the clash check finding the duct
  // inside its own copy, and the model removed ──
  {
    const ifc = path.join(work, 'duct-model.ifc');
    let r = await call('takeoff', { action: 'ifc', path: ifc, overwrite: true });
    check(r.ok && fs.existsSync(ifc), `Export IFC writes the duct${r.ok ? ` (${r.result.elements} elements)` : `: ${r.error}`}`);
    const t0 = Date.now();
    r = await call('takeoff', { action: 'load_model', path: ifc });
    const m = r.ok ? r.result.model : null;
    check(m?.loaded && m.elements >= 1 && m.trades?.mechanical?.shown === false, `load_model reads it back${m ? ` (${m.elements} elements, ${((Date.now() - t0) / 1000).toFixed(1)} s; mechanical put away)` : `: ${r.error}`}`);
    r = await call('takeoff', { action: 'show_model', trades: { mechanical: true } });
    check(r.ok && r.result.model?.trades?.mechanical?.shown === true, `show_model shows its mechanical trade${r.ok ? '' : `: ${r.error}`}`);
    r = await call('takeoff', { action: 'clash_check', clearance: 0 });
    check(r.ok && r.result.hits >= 1 && r.result.clashes?.[0]?.kind === 'hit' && r.result.clashes[0].element?.trade === 'mechanical', `clash_check: the duct hits its own copy (${r.ok ? `${r.result.hits} hits` : r.error})`);
    r = await call('takeoff', { action: 'remove_model', model: 'duct-model' });
    check(r.ok && r.result.removed === 'duct-model' && r.result.models.length === 0, `remove_model takes it out${r.ok ? '' : `: ${r.error}`}`);
  }
} catch (e) {
  console.log('FAIL exception', e);
  failed++;
} finally {
  // (the design is unsaved: Electron's close would wait on its Save question - the app is ended outright)
  try { proc.kill('SIGKILL'); } catch { /* gone */ }
  try { await Promise.race([browser?.close(), sleep(3000)]); } catch { /* gone */ }
  await new Promise((r) => { if (proc.exitCode !== null) r(); else { proc.once('exit', r); setTimeout(r, 8000); } });
  for (const dir of [work, profile]) { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (e) { console.log(`(the temp folder ${dir} stays: ${e.code})`); } }
  if (failed) { console.log(`FAILED CHECKS: ${failed}`); process.exitCode = 1; }
  process.exit(process.exitCode || 0);
}
