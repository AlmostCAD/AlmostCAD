// TAKEOFF through the real desktop shell (Electron JDCAD, throw-away profile): what only the desktop app does with a
// takeoff's sheet, because it reads files by path.
//   - a takeoff opened from its file finds its sheet PDF next to it: the drawing set at the takeoff's page, or the
//     sheet's own one-page PDF
//   - a set next to the takeoff that does not say which page is left alone (never the cover sheet by default)
//   - a takeoff read from another page of the set under it turns the sheet to its own page (the set read again from
//     where it was opened); when the set has moved, it says which page to open instead
//   - the takeoff tool refuses a set when no page is said: it asks which page has the plan
//   - no console errors
// The drawing sets are made here (a cover, a schedule sheet and the sample's plan); no job data.
//   xvfb-run -a node e2e/electron-takeoff.mjs        (needs `node build.mjs` first)
//   JDCAD_APP_PATH=release/AlmostCAD-win32-x64/resources/app.asar xvfb-run -a node e2e/electron-takeoff.mjs   (the packaged app)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const { PDFDocument, rgb, StandardFonts } = require('@cantoo/pdf-lib');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9600 + Math.floor(Math.random() * 150);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const SAMPLE = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/fixtures/takeoff-sample.json'), 'utf8'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-e2e-takeoff-'));
const profile = path.join(work, 'profile');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };

/** A drawing set: cover M-000, schedules M-601, the plan M-101 (the sample's duct at 1/8" = 1'-0", plan 0,0 at 72,72). */
async function makeSet({ only = null } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const sheet = (title, num) => {
    const pg = doc.addPage([2592, 1728]);
    pg.drawRectangle({ x: 36, y: 36, width: 2520, height: 1656, borderColor: rgb(0, 0, 0), borderWidth: 2 });
    pg.drawText(title, { x: 2000, y: 100, size: 18, font });
    pg.drawText(num, { x: 2380, y: 60, size: 36, font });
    return pg;
  };
  if (!only) {
    sheet('COVER SHEET', 'M-000').drawText('SAMPLE BUILDING', { x: 600, y: 900, size: 96, font });
    sheet('SCHEDULES', 'M-601').drawText('VAV SCHEDULE', { x: 300, y: 1400, size: 36, font });
  }
  const plan = sheet('FIRST FLOOR HVAC PLAN', 'M-101');
  for (const r of SAMPLE.runs) for (let i = 0; i < r.pts.length - 1; i++) {
    const a = [72 + r.pts[i][0] * 9, 72 + r.pts[i][1] * 9], b = [72 + r.pts[i + 1][0] * 9, 72 + r.pts[i + 1][1] * 9];
    plan.drawLine({ start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] }, thickness: 6, color: rgb(0.1, 0.1, 0.1) });
  }
  return doc.save();
}
const SET = await makeSet();
const ONE = await makeSet({ only: 'M-101' });
/** A job folder with these files (name -> bytes or an object written as JSON). */
const folder = (name, files) => {
  const dir = path.join(work, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, v] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), v instanceof Uint8Array ? v : JSON.stringify(v, null, 1));
  return dir;
};
const onPage3 = { ...SAMPLE, sheet: { ...SAMPLE.sheet, file: 'Sample Set.pdf', page: 3 } };
const noPage = { ...SAMPLE, sheet: { name: 'M-101', file: 'Sample Set.pdf', scale: SAMPLE.sheet.scale, origin_pt: SAMPLE.sheet.origin_pt } };
const jobA = folder('job A', { 'Sample Set.pdf': SET, 'sample takeoff.json': onPage3 });
const jobB = folder('job B', { 'M-101.pdf': ONE, 'sample takeoff.json': onPage3 });
const jobC = folder('job C', { 'Sample Set.pdf': SET, 'sample takeoff.json': noPage });

const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP], {
  env: { ...process.env, JDCAD_USER_DATA: profile, XDG_CONFIG_HOME: path.join(profile, 'xdg') },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
proc.stdout.on('data', (d) => { log += d; });
proc.stderr.on('data', (d) => { log += d; });
let browser = null;
try {
  let up = false;
  for (let i = 0; i < 120 && !up; i++) { try { up = (await fetch(`http://127.0.0.1:${CDP}/json/version`)).ok; } catch { /* not yet */ } if (!up) await sleep(500); }
  if (!check(up, 'Electron JDCAD started')) throw new Error(log.slice(-1500));
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`);
  const ctx = browser.contexts()[0];
  // the hub: AlmostCAD's page loads behind the loading screen; open its tab so it shows (and renders) like a user's would
  const pageOf = async (re) => { for (let i = 0; i < 240; i++) { const p = ctx.pages().find((x) => re.test(x.url())); if (p) return p; await sleep(250); } throw new Error(`no page ${re}`); };
  const hubPage = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  await hubPage.waitForFunction(() => !!window.jdhub, null, { timeout: 60000 });
  await hubPage.evaluate(() => window.jdhub.open('jdcad'));
  const page = await pageOf(/^app:\/\/jdcad\/index\.html/);
  const logs = [];
  // (Electron's own security notice of an unpackaged app is not the program's: it says it does not show once packaged)
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/^%cElectron Security Warning/.test(m.text())) logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  await page.waitForFunction(() => window.jdcad && !document.getElementById('app').classList.contains('booting'), null, { timeout: 120000 });
  // every toast shown, kept (they go away on their own)
  await page.evaluate(() => {
    window.__toasts = [];
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList?.contains('toast')) window.__toasts.push(n.textContent.replace(/\s+/g, ' ').trim()); })
      .observe(document.body, { childList: true, subtree: true });
  });
  const toasts = () => page.evaluate(() => window.__toasts.splice(0));
  const call = (p) => page.evaluate((q) => window.jdcad.automation.call('takeoff', q), p);
  const sheetNow = () => page.evaluate(() => {
    const s = window.jdcad.doc.data.takeoff?.sheet;
    return s ? { name: s.name, file: s.file, page: s.srcPage, count: s.srcCount, path: s.path || null, o: s.originPt.map((v) => Math.round(v * 100) / 100), ppf: s.ptPerFt } : null;
  });
  // the document's sheet is the one on screen (a new sheet is drawn behind the old one, which stays meanwhile)
  const drawn = () => page.waitForFunction(() => window.jdcad.takeoffWs.sheetDrawn && !!window.jdcad.takeoffWs.sheet.mesh?.material?.map?.image?.width, null, { timeout: 60000 }).then(() => true).catch(() => false);
  const remove = async () => { await call({ action: 'remove' }); await toasts(); };

  // ---------------------------------------------------------------- the set next to the takeoff, at its page
  let r = await call({ action: 'load', path: path.join(jobA, 'sample takeoff.json'), play: false });
  check(r.ok && /found next to the takeoff file/.test(r.result.sheet_note || ''), `the takeoff opened from its file finds its drawing set next to it (${r.ok ? r.result.sheet_note : r.error})`);
  let s = await sheetNow();
  check(s?.file === 'Sample Set.pdf' && s.page === 3 && s.count === 3 && s.name === 'M-101' && s.path === path.join(jobA, 'Sample Set.pdf'), `page 3 of the 3 (the plan, not the cover) is under it, and where the set is is kept (${JSON.stringify(s)})`);
  check(s?.o.join() === '72,72' && s.ppf === 9 && r.result.sheet?.pages === 3, `at the takeoff's place and scale; the tool says page ${r.result.sheet?.page} of ${r.result.sheet?.pages}`);
  check(await drawn(), 'and it is drawn');
  check((await toasts()).some((t) => /M-101 is under the takeoff \(Sample Set\.pdf, page 3\)/.test(t)), 'the user is told which sheet was put under the takeoff');

  // ---------------------------------------------------------------- the sheet's own one-page PDF next to it
  await remove();
  r = await call({ action: 'load', path: path.join(jobB, 'sample takeoff.json'), play: false });
  s = await sheetNow();
  check(r.ok && r.result.sheet_note && s?.file === 'M-101.pdf' && s.page === 1 && s.count === 1 && s.o.join() === '72,72', `no set there: M-101.pdf next to it is its sheet (${JSON.stringify(s)})`);
  check(await drawn(), 'and it is drawn');

  // ---------------------------------------------------------------- a set next to a takeoff that names no page
  await remove();
  r = await call({ action: 'load', path: path.join(jobC, 'sample takeoff.json'), play: false });
  check(r.ok && !r.result.sheet_note && (await sheetNow()) === null, `a set next to a takeoff that does not say which page: left alone, no cover sheet put under it (${r.ok ? r.result.sheet_note || 'no note' : r.error})`);

  // ---------------------------------------------------------------- the takeoff tool: a set needs its page
  await remove();
  r = await call({ action: 'sheet', path: path.join(jobA, 'Sample Set.pdf') });
  check(!r.ok && /3 pages: say which one has the plan \(page 1 to 3\)/.test(r.error || ''), `the tool refuses a set with no page said (${r.ok ? 'opened' : r.error})`);
  check((await sheetNow()) === null, 'and puts nothing under');

  // ---------------------------------------------------------------- the cover sheet under it, then the takeoff
  r = await call({ action: 'sheet', path: path.join(jobA, 'Sample Set.pdf'), page: 1, scale: '1/8" = 1\'-0"', origin_pt: [72, 72] });
  s = await sheetNow();
  check(r.ok && s?.page === 1 && s.count === 3, `the cover sheet (page 1 of 3) opened on purpose (${r.ok ? JSON.stringify(s) : r.error})`);
  await drawn();
  await toasts();
  r = await call({ action: 'load', takeoff: onPage3, play: false });
  await page.waitForFunction(() => window.jdcad.doc.data.takeoff?.sheet?.srcPage === 3 && window.jdcad.takeoffWs.sheetDrawn, null, { timeout: 60000 }).catch(() => {});
  s = await sheetNow();
  check(r.ok && /now the page of its drawing set/.test(r.result.sheet_note || '') && s?.page === 3 && s.name === 'M-101' && s.o.join() === '72,72', `a takeoff read from page 3 turns the sheet to page 3 by itself (${r.ok ? r.result.sheet_note : r.error}; ${JSON.stringify(s)})`);
  check(await drawn(), 'and page 3 is the page on screen');
  check((await toasts()).some((t) => /The sheet under the takeoff is now page 3 of Sample Set\.pdf \(M-101\): the page the takeoff was read from/.test(t)), 'the user is told the sheet turned to the takeoff\'s page');

  // ---------------------------------------------------------------- the set moved: said, not done
  await remove();
  r = await call({ action: 'sheet', path: path.join(jobA, 'Sample Set.pdf'), page: 1 });
  await drawn();
  fs.renameSync(path.join(jobA, 'Sample Set.pdf'), path.join(jobA, 'Sample Set (old).pdf'));
  await toasts();
  r = await call({ action: 'load', takeoff: onPage3, play: false });
  s = await sheetNow();
  check(r.ok && /another page of its drawing set/.test(r.result.sheet_note || '') && s?.page === 1, `the set moved: the sheet stays page 1 (${r.ok ? r.result.sheet_note : r.error}; ${JSON.stringify(s)})`);
  check((await toasts()).some((t) => /read from page 3 of Sample Set\.pdf \(M-101\); the sheet under it is page 1\. SHEETS > Open Sheet and pick page 3/.test(t)), 'and the user is told which page to open');
  fs.renameSync(path.join(jobA, 'Sample Set (old).pdf'), path.join(jobA, 'Sample Set.pdf'));

  check(!logs.length, `no console errors${logs.length ? `: ${logs.slice(0, 3).join(' / ')}` : ''}`);
} catch (e) {
  console.log(`FAIL threw: ${e.stack || e}`);
  failed++;
} finally {
  await browser?.close().catch(() => {});
  // (the desktop app answers a plain kill with its close flow: killed outright, as the other desktop tests do)
  try { proc.kill('SIGKILL'); } catch { /* gone */ }
  await new Promise((r) => { if (proc.exitCode !== null) r(); else { proc.once('exit', r); setTimeout(r, 8000); } });
  try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (e) { console.log(`(the temp folder ${work} stays: ${e.code})`); }
  console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASSED');
  process.exitCode = failed ? 1 : 0;
}
