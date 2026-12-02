// Autosave and crash recovery through real Electron (throw-away profile, made-up files): what a crash left in each
// program's recovery folder is offered when that program starts, and the copies follow the work.
//   - AlmostCAD: RECOVER UNSAVED WORK lists each design a crash left (its name, its last saved file); Open Recovered opens each in a tab of its own,
//     it unsaved with that file as its own, a save takes the copy away; a change and another tab shown writes a copy
//   - AlmostPDF (%APPDATA%\JD PDF\recovery): a copy a running program keeps up to date is not offered, one whose writer is
//     gone is; Open Recovered opens it unsaved; another tab shown writes its copy anew (this program's)
//   - AlmostTakeoff (userData/jdtakeoff/recovery): the set that was open is offered; Open Recovered opens it on the row
//     it was on; closing the tab cleanly takes the copy away
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-recovery.mjs       (needs `node build.mjs` first)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const { reviewKey } = require('../electron/jdtakeoff.cjs');
const { Doc } = await import('../src/doc/document.js');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-recovery-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-recovery-work-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 200) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };
const DEAD_PID = 2 ** 22 - 3; // no process has it (pid_max is 4194304 at most)

// ── what a crash left ──
// AlmostCAD: a design saved once as Bracket.ac3d, then changed and not saved again
const saved = new Doc();
saved.data.name = 'Bracket';
const SAVED_FILE = path.join(work, 'Bracket.ac3d');
fs.writeFileSync(SAVED_FILE, saved.serialize());
const changed = Doc.parse(saved.serialize());
changed.data.params.recovered_len = { expr: '12 in', user: true, unit: 'in' };
const CAD_ID = saved.data.id;
const cadDir = path.join(profile, 'autosave');
fs.mkdirSync(cadDir, { recursive: true });
fs.writeFileSync(path.join(cadDir, `${CAD_ID}.ac3d`), changed.serialize());
fs.writeFileSync(path.join(cadDir, `${CAD_ID}.meta.json`), JSON.stringify({ name: 'Bracket', path: SAVED_FILE, time: Date.now() - 60000, pid: DEAD_PID }));
// (0.112.0) and a second design open in its own tab, never saved: each comes back in a tab of its own
const gusset = new Doc();
gusset.data.name = 'Gusset';
gusset.data.params.gusset_len = { expr: '6 in', user: true, unit: 'in' };
const GUS_ID = gusset.data.id;
fs.writeFileSync(path.join(cadDir, `${GUS_ID}.ac3d`), gusset.serialize());
fs.writeFileSync(path.join(cadDir, `${GUS_ID}.meta.json`), JSON.stringify({ name: 'Gusset', path: '', time: Date.now() - 30000, pid: DEAD_PID }));
// AlmostPDF: a file never saved (its writer gone), and one another running program keeps (this test's own pid)
const pdfDir = path.join(work, '.config', 'JD PDF', 'recovery');
fs.mkdirSync(pdfDir, { recursive: true });
const pdfBytes = fs.readFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.pdf'));
fs.writeFileSync(path.join(pdfDir, 'pdf-crash-1.pdf'), pdfBytes);
fs.writeFileSync(path.join(pdfDir, 'pdf-crash-1.meta.json'), JSON.stringify({ name: 'Markups.pdf', path: '', time: Date.now() - 30000, pid: DEAD_PID }));
fs.writeFileSync(path.join(pdfDir, 'pdf-live-1.pdf'), pdfBytes);
fs.writeFileSync(path.join(pdfDir, 'pdf-live-1.meta.json'), JSON.stringify({ name: 'Open elsewhere.pdf', path: '', time: Date.now(), pid: process.pid }));
// AlmostTakeoff: the set that was open, on a row of its schedule
const SET = path.join(work, 'Sample Set.pdf');
fs.copyFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.pdf'), SET);
const st = fs.statSync(SET);
const KEY = reviewKey(SET, st.size, st.mtimeMs);
const tkDir = path.join(profile, 'jdtakeoff', 'recovery');
fs.mkdirSync(tkDir, { recursive: true });
const review = { v: 1, engine: '', items: { 's2:VAV-2': { s: 'accepted', t: new Date().toISOString() } }, threads: {} };
fs.writeFileSync(path.join(tkDir, `takeoff-${KEY}.json`), JSON.stringify({ v: 1, set: { path: SET, name: 'Sample Set.pdf', size: st.size, mtime: st.mtimeMs }, key: KEY, review, list: 's2', row: 's2:VAV-2', sheet: null }));
fs.writeFileSync(path.join(tkDir, `takeoff-${KEY}.meta.json`), JSON.stringify({ name: 'Sample Set.pdf', path: SET, time: Date.now() - 90000, pid: DEAD_PID }));
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark' }));
fs.writeFileSync(path.join(profile, 'hub.json'), JSON.stringify({ showHome: true }));

const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP], { env: { ...process.env, JDCAD_USER_DATA: profile, HOME: work, XDG_CONFIG_HOME: path.join(work, '.config') }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
proc.stdout.on('data', (d) => { log += d; });
proc.stderr.on('data', (d) => { log += d; });

let browser = null;
const logs = [];
try {
  for (let i = 0; i < 120 && !browser; i++) { await sleep(250); try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`); } catch { /* not yet */ } }
  if (!check(!!browser, 'Electron AlmostCAD started')) throw new Error(log.slice(-1500));
  const ctx = browser.contexts()[0];
  const watch = (p) => {
    p.emulateMedia({ colorScheme: 'no-override' }).catch(() => {});
    p.on('console', (m) => { if (m.type() === 'error') logs.push(`[${p.url().slice(0, 40)}] ${m.text()}`); });
    p.on('pageerror', (e) => logs.push(`[pageerror ${p.url().slice(0, 40)}] ${e.message}`));
  };
  ctx.pages().forEach(watch);
  ctx.on('page', watch);
  const pageOf = async (re, ms = 60000) => until(() => ctx.pages().find((x) => re.test(x.url())) || null, ms, 150);
  const hub = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  const cad = await pageOf(/^app:\/\/jdcad\/index\.html/);
  check(!!hub && !!cad, 'the hub and AlmostCAD\'s page');
  await until(async () => !(await hub.evaluate(() => window.jdhub.state())).loading, 90000, 150);

  // ── AlmostCAD ──
  await hub.evaluate(() => window.jdhub.open('jdcad'));
  await cad.waitForSelector('.rec-modal .rec-row', { timeout: 30000 });
  await cad.waitForFunction(() => document.querySelectorAll('.rec-modal .rec-row').length === 2, null, { timeout: 10000 }).catch(() => {});
  const rows = await cad.evaluate(() => ({ title: document.querySelector('.rec-modal .mh-title').textContent, rows: [...document.querySelectorAll('.rec-modal .rec-row')].map((r) => [r.querySelector('.rec-name').textContent, r.querySelector('.rec-sub').textContent, [...r.querySelectorAll('button')].map((b) => `${b.textContent}${b.disabled ? ' (off)' : ''}`)]), foot: [...document.querySelectorAll('.rec-modal .modal-foot button')].map((b) => b.textContent) }));
  const row = { ...rows, rows: rows.rows.filter((r) => r[0] === 'Bracket') };
  check(rows.title === 'RECOVER UNSAVED WORK' && rows.rows.length === 2 && rows.rows.map((r) => r[0]).sort().join() === 'Bracket,Gusset', `AlmostCAD offers both designs a crash left (${JSON.stringify(rows.rows.map((r) => r[0]))})`);
  check(row.rows[0][1].includes(SAVED_FILE) && /^Recovered (Today|Yesterday) /.test(row.rows[0][1]), 'with when it was kept and its last saved file');
  check(JSON.stringify(row.rows[0][2]) === '["Open Recovered","Open Last Saved","Discard"]' && JSON.stringify(row.foot) === '["Later"]', 'its three choices, Later at the foot');
  // (0.112.0) Open Recovered on each: each in a tab of its own; the list stays up until both are done
  await cad.locator('.rec-modal .rec-row').filter({ has: cad.locator('.rec-name:text-is("Bracket")') }).locator('.btn.primary').click();
  await cad.waitForFunction(() => window.jdcad.doc.name === 'Bracket' && !window.jdcad.docSwitch, null, { timeout: 20000 });
  check(await cad.evaluate(() => document.querySelectorAll('.rec-modal .rec-row').length === 1), 'the list stays up with the other design');
  await cad.locator('.rec-modal .rec-row').filter({ has: cad.locator('.rec-name:text-is("Gusset")') }).locator('.btn.primary').click();
  await cad.waitForFunction(() => !document.querySelector('.rec-modal') && window.jdcad.doc.name === 'Gusset' && !window.jdcad.docSwitch, null, { timeout: 20000 });
  const tabs = await cad.evaluate(() => ({ docs: window.jdcad.docs.map((d) => [d.name, d.dirty]), row: [...document.querySelectorAll('#appbar .ab-tabs .doc-tab .dt-name')].map((x) => x.textContent) }));
  check(JSON.stringify(tabs.docs) === '[["Bracket",true],["Gusset",true]]' && tabs.row.join() === 'Bracket*,Gusset*', `each recovered design in a tab of its own, unsaved (${JSON.stringify(tabs)})`);
  check(await cad.evaluate(() => !!window.jdcad.doc.data.params?.gusset_len && !window.jdcad.doc.path), 'the gusset: its recovered change, never saved');
  await cad.evaluate(() => { const a = window.jdcad; return a.activateDoc(a.docs.find((d) => d.name === 'Bracket')); });
  const opened = await cad.evaluate(() => ({ dirty: window.jdcad.doc.dirty, path: window.jdcad.doc.path, p: !!window.jdcad.doc.data.params?.recovered_len }));
  check(opened.dirty && opened.p && opened.path === SAVED_FILE, `Open Recovered: the recovered design, unsaved, saving to its file (${JSON.stringify(opened)})`);
  check(fs.existsSync(path.join(cadDir, `${CAD_ID}.ac3d`)), 'its copy stays until it is saved');
  await cad.evaluate(() => window.jdcad.save());
  await until(() => !fs.existsSync(path.join(cadDir, `${CAD_ID}.ac3d`)) && !fs.existsSync(path.join(cadDir, `${CAD_ID}.meta.json`)), 20000); // both go (the meta after the copy)
  check(!fs.existsSync(path.join(cadDir, `${CAD_ID}.ac3d`)) && !fs.existsSync(path.join(cadDir, `${CAD_ID}.meta.json`)), 'saved: the copy and its meta are gone');
  check(/recovered_len/.test(fs.readFileSync(SAVED_FILE, 'utf8')), 'the recovered change is in the saved file');
  // a change, then another tab: the copy is written at once
  await cad.evaluate(() => window.jdcad.editState('Rename', (d) => { d.data.name = 'Bracket B'; }));
  check(await cad.evaluate(() => window.jdcad.doc.dirty), 'a change makes it unsaved');
  await hub.evaluate(() => window.jdhub.home());
  const meta = await until(() => { const f = path.join(cadDir, `${CAD_ID}.meta.json`); return fs.existsSync(f) && JSON.parse(fs.readFileSync(f, 'utf8')); }, 10000);
  check(meta && meta.name === 'Bracket B' && meta.path === SAVED_FILE && meta.pid !== DEAD_PID, `another tab shown: its copy is written (${JSON.stringify(meta)})`);
  const gmeta = await until(() => { const f = path.join(cadDir, `${GUS_ID}.meta.json`); const m = fs.existsSync(f) && JSON.parse(fs.readFileSync(f, 'utf8')); return m && m.pid !== DEAD_PID && m; }, 10000);
  check(gmeta && gmeta.name === 'Gusset', `and the other open design's copy too, by this program (${JSON.stringify(gmeta)})`);
  // a save through the AI tools (the `document` tool) takes the copy away too, as Ctrl+S does
  const sv = await cad.evaluate(() => window.jdcad.automation.call('document', { action: 'save' }));
  check(sv.ok && !!(await until(() => !fs.existsSync(path.join(cadDir, `${CAD_ID}.ac3d`)) && !fs.existsSync(path.join(cadDir, `${CAD_ID}.meta.json`)), 20000)), `the document tool's save: the copy is gone (${JSON.stringify(sv).slice(0, 120)})`);

  // ── AlmostPDF ──
  await hub.evaluate(() => window.jdhub.open('jdpdf'));
  const pdf = await pageOf(/^app:\/\/jdcad\/jdpdf\/index\.html/, 30000);
  await pdf.waitForSelector('.jp-rec-dlg .jp-rec-row', { timeout: 30000 });
  const prows = await pdf.evaluate(() => [...document.querySelectorAll('.jp-rec-dlg .jp-rec-row')].map((r) => [r.querySelector('.jp-rec-name').textContent, r.querySelector('.jp-rec-sub').textContent, [...r.querySelectorAll('button')].map((b) => `${b.textContent}${b.disabled ? ' (off)' : ''}`)]));
  check(prows.length === 1 && prows[0][0] === 'Markups.pdf' && /Never saved$/.test(prows[0][1]), `AlmostPDF offers the file whose writer is gone, not the one kept by a running program (${JSON.stringify(prows)})`);
  check(JSON.stringify(prows[0][2]) === '["Open Recovered","Open Last Saved (off)","Discard"]', 'never saved: no last saved file to open');
  await pdf.click('.jp-rec-dlg .jp-rec-row .jp-btn.primary');
  await pdf.waitForFunction(() => !document.querySelector('.jp-rec-dlg') && window.jdpdf.workspace.docs.length === 1, null, { timeout: 30000 });
  const pdoc = await pdf.evaluate(() => { const d = window.jdpdf.workspace.docs[0]; return { name: d.name, dirty: d.dirty, recId: d.recId }; });
  check(pdoc.name === 'Markups.pdf' && pdoc.dirty && pdoc.recId === 'pdf-crash-1', `Open Recovered: the file, unsaved, keeping its copy (${JSON.stringify(pdoc)})`);
  await hub.evaluate(() => window.jdhub.home());
  const pmeta = await until(() => { const m = JSON.parse(fs.readFileSync(path.join(pdfDir, 'pdf-crash-1.meta.json'), 'utf8')); return m.pid !== DEAD_PID && m; }, 15000);
  check(pmeta && pmeta.name === 'Markups.pdf', `another tab shown: its copy is written anew by this program (${JSON.stringify(pmeta)})`);
  check(fs.existsSync(path.join(pdfDir, 'pdf-live-1.pdf')), 'the copy another program keeps is left alone');

  // ── AlmostTakeoff ──
  await hub.evaluate(() => window.jdhub.open('takeoff'));
  const tk = await pageOf(/^app:\/\/jdcad\/jdtakeoff\/index\.html/, 30000);
  await tk.waitForSelector('.jp-rec-dlg .jp-rec-row', { timeout: 30000 });
  const trow = await tk.evaluate(() => [...document.querySelectorAll('.jp-rec-dlg .jp-rec-row')].map((r) => [r.querySelector('.jp-rec-name').textContent, r.querySelector('.jp-rec-sub').textContent]));
  check(trow.length === 1 && trow[0][0] === 'Sample Set.pdf' && trow[0][1].includes(SET), `AlmostTakeoff offers the set that was open (${JSON.stringify(trow)})`);
  await tk.click('.jp-rec-dlg .jp-rec-row .jp-btn.primary');
  await tk.waitForFunction(() => window.jdtakeoff?.model && !document.querySelector('.jp-busy') && !document.querySelector('.jp-rec-dlg'), null, { timeout: 120000 })
    .catch(async (e) => { console.log('takeoff:', await tk.evaluate(() => JSON.stringify({ model: !!window.jdtakeoff?.model, busy: document.querySelector('.jp-busy')?.textContent, dlg: !!document.querySelector('.jp-rec-dlg'), toasts: [...document.querySelectorAll('.jp-toast')].map((t) => t.textContent) }))); throw e; });
  await tk.waitForFunction(() => window.jdtakeoff.rowId === 's2:VAV-2', null, { timeout: 10000 }).catch(() => {});
  const tstate = await tk.evaluate(() => ({ row: window.jdtakeoff.rowId, set: window.jdtakeoff.set?.name, acc: window.jdtakeoff.review?.items?.['s2:VAV-2']?.s }));
  check(tstate.set === 'Sample Set.pdf' && tstate.row === 's2:VAV-2' && tstate.acc === 'accepted', `Open Recovered: the set with its review, on the row it was on (${JSON.stringify(tstate)})`);
  await hub.evaluate(() => window.jdhub.home());
  const tfile = path.join(tkDir, `takeoff-${KEY}.json`);
  check(!!(await until(() => fs.existsSync(tfile), 10000)), 'another tab shown: its copy is kept');
  await hub.evaluate(() => window.jdhub.close('takeoff'));
  check(!!(await until(() => !fs.existsSync(tfile), 10000)), 'its tab closed cleanly: the copy is gone');

  const pageErrors = logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED/.test(l));
  check(pageErrors.length === 0, `no page errors (${pageErrors.slice(0, 5).join(' | ')})`);
} catch (err) {
  check(false, `driver: ${err.stack || err}`);
  console.log(log.slice(-3000));
} finally {
  await browser?.close().catch(() => {});
  proc.kill('SIGKILL');
  await sleep(500);
}
console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
