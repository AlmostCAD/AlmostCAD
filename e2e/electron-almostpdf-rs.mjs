// The new AlmostPDF (Rust, WebAssembly) as a preview in the AlmostPDF tab, through real Electron (throw-away profile, a made-up PDF):
//   1. the classic AlmostPDF is the default; Ctrl+K over it offers "Use the New AlmostPDF (Preview)" and not the other way round;
//      the pick closes the tab and opens AlmostPDF again on the new engine (hub.json keeps the choice); the tab says "(Preview)"
//   2. the preview: the page runs under the hub's policy (no console errors), says it is ready, opens the PDF the hub hands it
//      (a 36" x 24" sheet), lists its commands in Ctrl+K and runs one from there
//   3. a change makes it unsaved (the hub's close question names the file; Cancel keeps it); Save from Ctrl+K and Ctrl+S write the
//      file that was opened (no dialog; it still starts %PDF and changed); the hub's own Save on the close question does too
//   4. Save As goes through the hub's dialog (a stub answers it): cancelled = nothing written; picked = that file, the title
//      follows, the opened file stays as it was, later saves go to the new file
//   5. AI control reaches the preview: state lists the person's file (not opened by AI control), open opens the sheet, find
//      gives its words in _paper inches, close closes it
//   5c. (0.126.0) AI control adds a Cloud+, a revision delta and two symbols, sets Question, a sheet number and title, a scale
//      zone with rescale (a length in it re-measured) and removes it, reads it all back where it was put (a symbol at its real
//      size on a page with a scale, its paper size on one without); saved, the file carries them the classic AlmostPDF's way
//      and opened again they read back the same; the program's own tool.list has the fields AI control sends
//   5b. Show me rings a button of the new program; unsaved work gets a recovery copy when another tab shows, Don't Save takes it away
//   6. switching back: unsaved work asks the normal question (Cancel keeps the preview, Don't Save switches); the classic page returns
//   The Save and question dialogs are answered by the test run's own stubs (JDCAD_SAVE_PICK_FILE, JDCAD_MESSAGE_PICK_FILE).
//   needs the new AlmostPDF's web build in dist/:  APDF_WEB_DIR=<its dist/web> node build.mjs   then
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-almostpdf-rs.mjs        (without it the suite says SKIP)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { PDFDocument, StandardFonts, PDFName, PDFArray } from '@cantoo/pdf-lib';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
// JDCAD_APP_PATH=<release app.asar>: run the packaged app (the ship's check) instead of this checkout
const APP_DIR = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
// (this run has no GPU: the program's canvas needs a software one)
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
// JDCAD_SHOTS=<folder>: a whole-window picture of the preview with the sheet open, for a look by eye
const SHOTS = process.env.JDCAD_SHOTS ? path.resolve(process.env.JDCAD_SHOTS) : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 150) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };

if (!process.env.JDCAD_APP_PATH && !fs.existsSync(path.join(ROOT, 'dist', 'almostpdf-rs', 'host.html'))) {
  console.log('SKIP the new AlmostPDF is not in dist/ (APDF_WEB_DIR=<its web build> node build.mjs)');
  process.exit(0);
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-apdfrs-'));
const profile = path.join(work, 'profile');
fs.mkdirSync(profile);
const files = path.join(work, 'files');
fs.mkdirSync(files);
// a made-up drawing sheet: 36" x 24", one line of text
const PDF = path.join(files, 'Plan Sheet.pdf');
const FLAT = path.join(files, 'Flat Sheet.pdf'); // the same sheet, never turned (AI control's find on an unturned page)
for (const f of [PDF, FLAT]) {
  const d = await PDFDocument.create();
  const pg = d.addPage([36 * 72, 24 * 72]);
  const font = await d.embedFont(StandardFonts.Helvetica);
  pg.drawText('Level 1 supply duct layout', { x: 144, y: 900, size: 48, font });
  fs.writeFileSync(f, await d.save());
}
/**
 * Where "supply duct" can be on the sheet as shown at `rot` degrees (its /Rotate), [x0, y0, x1, y1] _paper inches from the
 * top-left: unturned, the words are 2" to 12" from the left, their line 10.5" to 11.8" down (baseline 900 pt up a 24" page); a
 * turn moves them, so an answer for another turn falls outside.
 */
function wordsBox(rot) {
  const [W, H] = [36, 24];
  const [u0, u1, v0, v1] = [2, 12, 10.5, 11.8];
  const r = ((rot % 360) + 360) % 360;
  if (r === 90) return [H - v1, u0, H - v0, u1];
  if (r === 180) return [W - u1, H - v1, W - u0, H - v0];
  if (r === 270) return [v0, W - u1, v1, W - u0];
  return [u0, v0, u1, v1];
}
// (0.126.0) a two-sheet set for the shop markups, the Question status, a sheet title and a scale zone
const MARK = path.join(files, 'Markup Sheet.pdf');
{
  const d = await PDFDocument.create();
  const font = await d.embedFont(StandardFonts.Helvetica);
  for (const t of ['First floor ductwork', 'Second floor ductwork']) d.addPage([36 * 72, 24 * 72]).drawText(t, { x: 144, y: 1500, size: 36, font });
  fs.writeFileSync(MARK, await d.save());
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const inBox = (b, r) => Array.isArray(b) && b.length === 4 && b[0] >= r[0] && b[1] >= r[1] && b[2] <= r[2] && b[3] <= r[3] && b[0] < b[2] && b[1] < b[3];
const SAVE_AS = path.join(files, 'Saved Copy.pdf');
const TAKEOFF = path.join(files, 'Takeoff.json');
const PICK = path.join(work, 'save-pick.txt'); // what the next Save dialog answers (a path, or CANCEL)
const MSG = path.join(work, 'message-pick.txt'); // which button the next question is answered with
const ASKED = `${MSG}.asked`; // the questions, as they were put
fs.writeFileSync(PICK, 'CANCEL');
fs.writeFileSync(MSG, '2');
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark' }));
fs.writeFileSync(path.join(profile, 'hub.json'), JSON.stringify({ showHome: true }));
const infoFile = path.join(profile, 'automation.json');
const bridgeScript = path.join(profile, 'mcp', 'jdcad-mcp.cjs');

const sha = (f) => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex');
const startsPdf = (f) => fs.readFileSync(f).subarray(0, 5).toString('latin1') === '%PDF-';
const rotation = async (f) => (await PDFDocument.load(fs.readFileSync(f))).getPage(0).getRotation().angle;
const asked = () => { try { return fs.readFileSync(ASKED, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const readInfo = () => { try { return JSON.parse(fs.readFileSync(infoFile, 'utf8')); } catch { return null; } };

const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP_DIR], {
  env: { ...process.env, JDCAD_USER_DATA: profile, JDCAD_SAVE_PICK_FILE: PICK, JDCAD_MESSAGE_PICK_FILE: MSG, JDCAD_DOCUMENTS_DIR: path.join(profile, 'Documents'), HOME: work, XDG_CONFIG_HOME: path.join(profile, 'xdg') },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
proc.stdout.on('data', (x) => { log += x; });
proc.stderr.on('data', (x) => { log += x; });

let browser = null;
let client = null;
const errors = [];
try {
  for (let i = 0; i < 120 && !browser; i++) { await sleep(250); try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`); } catch { /* not yet */ } }
  if (!check(!!browser, 'Electron AlmostCAD started')) throw new Error(log.slice(-1500));
  const ctx = browser.contexts()[0];
  const watch = (p) => {
    p.emulateMedia({ colorScheme: 'no-override' }).catch(() => {});
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`[${p.url().slice(0, 50)}] ${m.text().slice(0, 300)}`); });
    p.on('pageerror', (e) => errors.push(`[pageerror ${p.url().slice(0, 50)}] ${String(e.message).slice(0, 300)}`));
  };
  ctx.pages().forEach(watch);
  ctx.on('page', watch);
  const pageOf = async (re, ms = 60000) => until(() => ctx.pages().find((x) => re.test(x.url()) && !x.isClosed()) || null, ms);
  const hub = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  const state = () => hub.evaluate(() => window.jdhub.state());
  await until(async () => !(await state()).loading, 90000);
  const prog = async () => (await state()).programs.find((p) => p.id === 'jdpdf');
  const hubJson = () => { try { return JSON.parse(fs.readFileSync(path.join(profile, 'hub.json'), 'utf8')); } catch { return {}; } };

  // the palette (Ctrl+K), as electron-palette.mjs drives it
  let pal = null;
  const openPalette = async () => {
    await hub.evaluate(() => window.jdhub.palette());
    pal = pal || await pageOf(/^app:\/\/jdcad\/palette\.html/, 20000);
    await until(async () => (await state()).palette, 10000);
    await pal.waitForFunction(() => window.palette && document.activeElement?.tagName === 'INPUT', null, { timeout: 10000 });
    await sleep(150);
  };
  const ps = () => pal.evaluate(() => window.palette.state());
  const type = async (q) => { await pal.fill('input', q); await sleep(150); return ps(); };
  /** Ctrl+K, a search, Enter on the first row (when it is `label`): -> { s: the rows found, ran } */
  const run = async (query, label) => {
    await openPalette();
    const s = await type(query);
    if (s.rows[0]?.label !== label) { await pal.keyboard.press('Escape'); return { s, ran: false }; }
    await pal.keyboard.press('Enter');
    await until(async () => !(await state()).palette, 10000);
    return { s, ran: true };
  };
  // the program answers window.pdfcraft calls when it draws a frame: a Shift key-up wakes it (as the host page does)
  const appCall = (frame) => (expr, arg) => frame.evaluate(async ([e, a]) => {
    const w = document.getElementById('pdfcraft');
    const p = Promise.resolve(new Function('arg', `return (${e})`)(a));
    const t = setInterval(() => w.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', bubbles: true })), 100);
    try { return await p; } finally { clearInterval(t); }
  }, [expr, arg]);

  // ── 1. the classic AlmostPDF is the default; the palette offers the new one ──
  await hub.evaluate(() => window.jdhub.open('jdpdf'));
  const classic = await pageOf(/^app:\/\/jdcad\/jdpdf\/index\.html/);
  check(!!classic && (await prog()).name === 'AlmostPDF' && hubJson().pdfEngine !== 'preview', 'AlmostPDF opens the classic page by default, named AlmostPDF');
  await classic.waitForFunction(() => !!window.jdpdf, null, { timeout: 30000 });
  await openPalette();
  let s = await type('almostpdf');
  const useNew = s.rows.find((r) => r.label === 'Use the New AlmostPDF (Preview)');
  check(!!useNew && useNew.enabled && !s.rows.some((r) => r.label === 'Use the Classic AlmostPDF'), `over the classic one only the new one is offered (${s.rows.slice(0, 4).map((r) => r.label)})`);
  await pal.keyboard.press('Escape');
  const sw = await run('new almostpdf', 'Use the New AlmostPDF (Preview)');
  check(sw.ran, 'Enter on "Use the New AlmostPDF (Preview)"');
  const host = await pageOf(/^app:\/\/jdcad\/almostpdf-rs\/host\.html/, 60000);
  check(!!host && !!(await until(() => classic.isClosed(), 10000)), 'the classic page went and AlmostPDF opened again on the host page of the new one');
  check(!!(await until(() => hubJson().pdfEngine === 'preview', 5000)), `hub.json keeps the choice (${hubJson().pdfEngine})`);
  check((await prog()).name === 'AlmostPDF (Preview)', `the tab says AlmostPDF (Preview) (${(await prog()).name})`);
  check(!!(await until(async () => (await prog()).state === 'running', 60000)), 'the new AlmostPDF said it is ready (the tab is running)');
  // 0.124.0 showed a black tab: the kit's page rule painted the host's #ui over the whole program
  const onTop = await host.evaluate(() => { const at = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return at ? at.id || at.tagName : null; });
  check(onTop === 'app', `the program itself fills the tab: nothing of the host page is over it (${onTop})`);
  const fr = await until(() => host.frames().find((f) => /almostpdf-rs\/index\.html/.test(f.url())), 20000);
  check(!!fr && /host=parent/.test(fr.url()) && /control/.test(fr.url()), `it runs in the iframe of the host page (${fr && fr.url()})`);
  const app = appCall(fr);

  // ── 2. the preview opens a PDF the hub hands it ──
  await hub.evaluate((f) => window.jdhub.open('jdpdf', { file: f }), PDF);
  check(!!(await until(async () => (await prog()).title === 'Plan Sheet.pdf', 30000)), `the file opened: the document's title is its name (${(await prog()).title})`);
  check(!!(await until(() => hub.evaluate(async () => ((await window.jdhub.recent('jdpdf')) || []).some((r) => r.name === 'Plan Sheet.pdf')), 15000)), 'the file is on AlmostPDF\'s recent list');
  const cmds = (await app('window.pdfcraft.commands()')).commands;
  check(cmds.length > 100 && ['file.save', 'file.save_as', 'page.rotate'].every((id) => cmds.some((c) => c.id === id)), `the program lists its commands (${cmds.length})`);
  const di = await app('window.pdfcraft.docInspect({})');
  const pr = di.active.pages_on_screen[0].rect; // where the page is drawn: its proportions are the sheet's, 36" x 24"
  check(di.documents.length === 1 && di.documents[0].name === 'Plan Sheet.pdf' && di.documents[0].pages === 1 && !di.documents[0].dirty && Math.abs((pr[2] - pr[0]) / (pr[3] - pr[1]) - 1.5) < 0.01, `the sheet is open, one page of 36" x 24" proportions, not changed (${JSON.stringify(di.documents[0])}, ${(pr[2] - pr[0]).toFixed(0)} x ${(pr[3] - pr[1]).toFixed(0)} px)`);
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await sleep(1500); execFileSync('import', ['-window', 'root', path.join(SHOTS, 'almostpdf-preview-open.png')]); }
  await openPalette();
  s = await type('rotate pages');
  const rotRow = s.rows.find((r) => r.label === 'Rotate pages clockwise');
  check(!!rotRow && rotRow.enabled, `Ctrl+K lists the program's commands (${s.rows.slice(0, 3).map((r) => r.label)})`);
  s = await type('sheet');
  const sheetRow = s.rows.find((r) => r.label === 'Sheet numbers and titles\u2026');
  check(!!sheetRow && sheetRow.enabled && s.rows.indexOf(sheetRow) < 3, `Ctrl+K "sheet" offers Sheet numbers and titles\u2026 near the top (${s.rows.slice(0, 3).map((r) => r.label)})`);
  s = await type('classic almostpdf');
  check(s.rows[0]?.label === 'Use the Classic AlmostPDF' && !s.rows.some((r) => r.label === 'Use the New AlmostPDF (Preview)'), `over the preview only the classic one is offered (${s.rows.slice(0, 3).map((r) => r.label)})`);
  await pal.keyboard.press('Escape');
  const stat0 = sha(PDF);
  const r1 = await run('rotate pages clockwise', 'Rotate pages clockwise');
  check(r1.ran, 'Ctrl+K ran "Rotate pages clockwise" in the new program');

  // ── 3. unsaved work; Save writes the opened file ──
  fs.writeFileSync(MSG, '2'); // Cancel
  await hub.evaluate(() => window.jdhub.close('jdpdf'));
  await until(() => asked().length > 0, 20000);
  await sleep(500);
  check(asked().join('|') === 'Save changes to Plan Sheet.pdf?' && (await state()).tabs.includes('jdpdf') && !host.isClosed(), `the close question names the file; Cancel keeps the tab (${asked()})`);
  fs.writeFileSync(PICK, 'CANCEL'); // a dialog would be refused: a Save that wrote the file asked for none
  const r2 = await run('save', 'Save');
  check(r2.ran && !!(await until(() => sha(PDF) !== stat0, 20000)), `Ctrl+K Save writes the file that was opened, with no dialog (${r2.s.rows.slice(0, 3).map((r) => r.label)})`);
  const sha1 = sha(PDF);
  check(startsPdf(PDF) && (await rotation(PDF)) === 90, `it still starts %PDF and the page is turned (${await rotation(PDF)} degrees)`);
  // a later save: the program posts it itself; Ctrl+S in its window
  await run('rotate pages clockwise', 'Rotate pages clockwise');
  await sleep(1500);
  await fr.evaluate(() => { window.focus(); document.getElementById('pdfcraft').focus(); });
  await host.keyboard.press('Control+s');
  check(!!(await until(() => sha(PDF) !== sha1, 20000)) && (await rotation(PDF)) === 180, `Ctrl+S saves it again, to the same file (${await rotation(PDF)} degrees)`);
  // the hub's own Save, on the close question
  await run('rotate pages clockwise', 'Rotate pages clockwise');
  await sleep(1500);
  const sha2 = sha(PDF);
  fs.writeFileSync(MSG, '0'); // Save
  fs.rmSync(ASKED, { force: true });
  await hub.evaluate(() => window.jdhub.close('jdpdf'));
  check(!!(await until(async () => !(await state()).tabs.includes('jdpdf'), 30000)) && asked().join('|') === 'Save changes to Plan Sheet.pdf?', 'the close question\'s Save saved the file and the tab closed');
  check(sha(PDF) !== sha2 && startsPdf(PDF) && (await rotation(PDF)) === 270, `the file holds the change (${await rotation(PDF)} degrees)`);

  // ── 4. Save As through the hub's dialog ──
  await hub.evaluate(() => window.jdhub.open('jdpdf'));
  const host2 = await pageOf(/^app:\/\/jdcad\/almostpdf-rs\/host\.html/, 60000);
  check(!!host2 && (await prog()).name === 'AlmostPDF (Preview)', 'AlmostPDF opens on the preview again (the choice is kept)');
  await until(async () => (await prog()).state === 'running', 60000);
  const fr2 = await until(() => host2.frames().find((f) => /almostpdf-rs\/index\.html/.test(f.url())), 20000);
  const app2 = appCall(fr2);
  await hub.evaluate((f) => window.jdhub.open('jdpdf', { file: f }), PDF);
  await until(async () => (await prog()).title === 'Plan Sheet.pdf', 30000);
  const orig = sha(PDF);
  await run('rotate pages clockwise', 'Rotate pages clockwise');
  await sleep(1500);
  fs.writeFileSync(PICK, 'CANCEL');
  await app2('window.pdfcraft.execute("file.save_as", {})');
  await sleep(2500);
  check(!fs.existsSync(SAVE_AS) && sha(PDF) === orig, 'Save As with the dialog cancelled writes nothing');
  fs.writeFileSync(PICK, SAVE_AS);
  await app2('window.pdfcraft.execute("file.save_as", {})');
  check(!!(await until(() => fs.existsSync(SAVE_AS), 20000)) && startsPdf(SAVE_AS) && sha(PDF) === orig, 'Save As with a file picked writes that file; the opened one stays as it was');
  check(!!(await until(async () => (await prog()).title === 'Saved Copy.pdf', 15000)), `the document's title follows (${(await prog()).title})`);
  const copy1 = sha(SAVE_AS);
  await run('rotate pages clockwise', 'Rotate pages clockwise');
  await sleep(1500);
  await fr2.evaluate(() => { window.focus(); document.getElementById('pdfcraft').focus(); });
  await host2.keyboard.press('Control+s');
  check(!!(await until(() => sha(SAVE_AS) !== copy1, 20000)) && sha(PDF) === orig, 'a later Save goes to the new file, not the opened one');
  // the takeoff export saves through the hub's Save box too (the web build once showed "Couldn't show the file picker")
  fs.writeFileSync(PICK, TAKEOFF);
  await app2('window.pdfcraft.execute("measure.export_takeoff", {})');
  const tk = await until(() => { try { return JSON.parse(fs.readFileSync(TAKEOFF, 'utf8')); } catch { return null; } }, 20000);
  check(!!tk && tk.format === 'jdpdf-takeoff' && tk.version === 1 && Array.isArray(tk.items), `Export Takeoff writes the takeoff file picked in the hub's Save box (${tk ? `${tk.format} v${tk.version}, ${tk.items?.length} items` : 'nothing written'})`);

  // ── 5. AI control ──
  const info = await until(() => { const i = readInfo(); return i?.enabled && i.port ? i : null; }, 30000, 250);
  if (check(!!info && fs.existsSync(bridgeScript), 'the AI control endpoint is up')) {
    client = new Client({ name: 'electron-almostpdf-rs-test', version: '1.0.0' });
    await client.connect(new StdioClientTransport({ command: ELECTRON, args: [bridgeScript], stderr: 'pipe', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', JDCAD_AUTOMATION_FILE: infoFile } }));
    const pdfAi = async (args) => {
      const r = await client.callTool({ name: 'almostpdf', arguments: args }, undefined, { timeout: 90000 });
      const t = (r.content || []).find((c) => c.type === 'text');
      // (the bridge answers a refusal as its words, a result as its JSON)
      if (r.isError) return { error: t ? t.text : JSON.stringify(r), result: null };
      try { return { error: null, result: JSON.parse(t ? t.text : 'null') }; } catch { return { error: `not JSON: ${t ? t.text : ''}`, result: null }; }
    };
    // state: the file the person opened is listed, nothing of what is in it (AI control did not open it)
    const st = await pdfAi({ action: 'state' });
    const mine = st.result && Array.isArray(st.result.files) ? st.result.files.find((f) => f.name === 'Saved Copy.pdf') : null;
    check(!st.error && !!mine && mine.ai === 'not opened by AI control' && mine.path === undefined, `AI control's state lists the open file, not opened by AI control (${JSON.stringify(st).slice(0, 200)})`);
    // open the sheet, then find its words: places in _paper inches from the top-left as shown
    const op = await pdfAi({ action: 'open', path: PDF });
    check(!op.error && op.result?.opened?.name === 'Plan Sheet.pdf' && op.result.opened.ai === 'clear', `AI control opens the sheet in the preview (${JSON.stringify(op).slice(0, 200)})`);
    // (the sheet was saved turned: its words are where its own /Rotate shows them)
    const turned = await rotation(PDF);
    const fd = await pdfAi({ action: 'find', text: 'supply duct' });
    const hit = fd.result?.hits?.[0];
    check(turned !== 0 && !fd.error && fd.result.total === 1 && hit?.page === 1 && /supply duct layout/.test(hit.line) && inBox(hit.box_paper, wordsBox(turned)),
      `find gives the words' page, line and box in inches, on the page turned ${turned} degrees (${JSON.stringify(fd).slice(0, 240)}; inside ${JSON.stringify(wordsBox(turned))})`);
    const cl = await pdfAi({ action: 'close' });
    check(!cl.error && cl.result?.closed === 'Plan Sheet.pdf', `AI control closes the sheet it opened (${JSON.stringify(cl).slice(0, 160)})`);
    // the same words on a sheet never turned
    const of = await pdfAi({ action: 'open', path: FLAT });
    const ff = await pdfAi({ action: 'find', text: 'supply duct' });
    const fh = ff.result?.hits?.[0];
    check(!of.error && of.result?.opened?.name === 'Flat Sheet.pdf' && !ff.error && ff.result.total === 1 && inBox(fh?.box_paper, wordsBox(0)),
      `on an unturned sheet find gives the box as drawn (${JSON.stringify(ff).slice(0, 200)}; inside ${JSON.stringify(wordsBox(0))})`);
    const cf = await pdfAi({ action: 'close' });
    const left = await pdfAi({ action: 'state' });
    check(!cf.error && cf.result?.closed === 'Flat Sheet.pdf' && left.result?.files?.length === 1 && left.result.files[0].name === 'Saved Copy.pdf',
      `closing it leaves the person's own document open (${JSON.stringify(left).slice(0, 200)})`);

    // ── 5c. (0.126.0) the shop markups, Question, sheet titles and scale zones through AI control ──
    // the program's own schemas carry what AI control sends
    const tl = await app2('window.pdfcraft.request("tool.list", {})');
    const props = (n) => ((tl && tl.tools) || []).find((t) => t.name === n)?.input_schema?.properties || null;
    const ca = props('comment_add');
    check(!!ca && ['cloudplus', 'delta', 'symbol'].every((k) => ca.type.enum.includes(k)) && ['points', 'rect', 'contents', 'at', 'symbol', 'font_size', 'fill', 'width', 'color'].every((k) => k in ca),
      `tool.list: comment_add makes cloudplus, delta and symbol with points, rect, contents, at, symbol (${ca && ca.type.enum.slice(-3)})`);
    check(!!props('comment_set_status')?.status?.enum?.includes('question'), 'tool.list: comment_set_status takes question');
    check(['sheet_number', 'title'].every((k) => k in (props('sheet_set') || {})), 'tool.list: sheet_set takes sheet_number and title');
    check(['zone', 'name'].every((k) => k in (props('measure_zone_remove') || {})) && !!props('measure_zones') && 'rescale' in (props('measure_scale') || {}), 'tool.list: measure_zones, measure_zone_remove (zone or name) and measure_scale\'s rescale');
    check(!!props('symbol_list') && 'contents' in (props('comment_edit') || {}), 'tool.list: symbol_list, and comment_edit takes contents');
    const mo = await pdfAi({ action: 'open', path: MARK });
    check(!mo.error && mo.result?.opened?.name === 'Markup Sheet.pdf' && mo.result.opened.pages === 2, `AI control opens the two-sheet set (${JSON.stringify(mo).slice(0, 160)})`);
    const sc = await pdfAi({ action: 'scale', op: 'set', pages: [1], scale: '1/4" = 1\'-0"' });
    const ml = await pdfAi({ action: 'measure', op: 'length', page: 1, pts_paper: [[22, 4], [26, 4]], color: '#e0201b' });
    check(!sc.error && !ml.error && ml.result?.measured?.measure?.words === '16\'-0"', `sheet 1 at 1/4" = 1'-0": a 4" line measures 16'-0" (${JSON.stringify(ml).slice(0, 200)})`);
    check(String(ml.result?.measured?.color || '').toLowerCase() === '#e0201b', `the length takes the color asked for, as in the classic (${ml.result?.measured?.color})`);
    // a Cloud+ round [2, 2]-[8, 6] with its words in a box at [10, 3]-[15, 4]: its box holds both
    const cp = await pdfAi({ action: 'markup', op: 'add', type: 'cloudplus', page: 1, pts_paper: [[2, 2], [8, 2], [8, 6], [2, 6]], rect_paper: [10, 3, 15, 4], text: 'FIELD VERIFY' });
    const cb = cp.result?.added?.box_paper;
    check(!cp.error && cp.result.added.type === 'cloudplus' && cb && cb[0] > 1.4 && cb[0] <= 2.05 && cb[1] > 1.4 && cb[1] <= 2.05 && cb[2] >= 14.95 && cb[2] < 15.6 && cb[3] >= 5.95 && cb[3] < 6.6,
      `a Cloud+: its box holds the cloud and its words, where they were drawn (${JSON.stringify(cp).slice(0, 260)})`);
    const dl = await pdfAi({ action: 'markup', op: 'add', type: 'delta', page: 1, at_paper: [20, 12], text: '2' });
    const db = dl.result?.added?.box_paper;
    check(!dl.error && dl.result.added.type === 'delta' && dl.result.added.text === '2' && db && near((db[0] + db[2]) / 2, 20, 0.03) && near((db[1] + db[3]) / 2, 12, 0.05) && db[2] - db[0] > 0.25 && db[2] - db[0] < 0.4,
      `a revision delta "2" centred at [20, 12], about 23 x 20 points (${JSON.stringify(dl).slice(0, 220)})`);
    // a fire damper is 12" real: at 1/4" = 1'-0" it is 1/4" on the sheet; on sheet 2 (no scale) its paper size, 0.4"
    const dmp = await pdfAi({ action: 'markup', op: 'add', type: 'symbol', page: 1, stamp: 'fire-damper', at_paper: [12, 16] });
    const dmb = dmp.result?.added?.box_paper;
    check(!dmp.error && dmp.result.added.type === 'symbol' && dmp.result.added.stamp === 'fire-damper' && dmb && near(dmb[2] - dmb[0], 0.25, 0.02) && near(dmb[3] - dmb[1], 0.25, 0.02) && near((dmb[0] + dmb[2]) / 2, 12, 0.02) && near((dmb[1] + dmb[3]) / 2, 16, 0.02),
      `a fire damper at its real size, 1/4" at 1/4" = 1'-0", centred where it was put (${JSON.stringify(dmp).slice(0, 220)})`);
    const dmp2 = await pdfAi({ action: 'markup', op: 'add', type: 'symbol', page: 2, stamp: 'fire-damper', at_paper: [12, 16] });
    const db2 = dmp2.result?.added?.box_paper;
    check(!dmp2.error && db2 && near(db2[2] - db2[0], 0.4, 0.02) && near((db2[0] + db2[2]) / 2, 12, 0.02), `on a sheet with no scale, its paper size, 0.4" (${JSON.stringify(db2)})`);
    const sy = await pdfAi({ action: 'read', lists: ['symbols'], page: 1 });
    const syFd = sy.result?.symbols?.find((x) => x.id === 'fire-damper');
    check(!sy.error && sy.result.symbols.length >= 10 && syFd && syFd.to_scale === true && near(syFd.size_paper[0], 0.25, 0.005) && sy.result.symbols_note === undefined,
      `read symbols: the shop's symbols, sized for the sheet (${sy.result?.symbols?.length} symbols; ${JSON.stringify(syFd)})`);
    const qs = await pdfAi({ action: 'markup', op: 'status', ids: [cp.result?.added?.id], status: 'Question' });
    check(!qs.error && qs.result?.status === 'Question', `the Question status (${JSON.stringify(qs).slice(0, 160)})`);
    const ed = await pdfAi({ action: 'markup', op: 'edit', id: cp.result?.added?.id, text: 'FIELD VERIFY ALL' });
    check(!ed.error && ed.result?.edited?.text === 'FIELD VERIFY ALL', `a Cloud+'s words change with edit (${JSON.stringify(ed).slice(0, 160)})`);
    const sh = await pdfAi({ action: 'sheets', page: 1, number: 'M-101', title: 'FIRST FLOOR DUCTWORK' });
    check(!sh.error && sh.result?.sheet === 'M-101' && sh.result.title === 'FIRST FLOOR DUCTWORK', `a sheet number and title (${JSON.stringify(sh).slice(0, 160)})`);
    const tw = await pdfAi({ action: 'sheets', page: 2, number: 'M-101' });
    check(!!tw.error && /M-101 already/.test(tw.error), `a number another sheet carries is refused (${tw.error})`);
    // a zone over the length, re-measured at 1/2" = 1'-0": the 4" line reads 8'-0" now
    const zn = await pdfAi({ action: 'scale', op: 'zone', page: 1, box_paper: [20, 2, 30, 10], name: 'ENLARGED PLAN', scale: '1/2" = 1\'-0"', rescale: true });
    const zb = zn.result?.zone?.box_paper;
    check(!zn.error && /^z\d+$/.test(zn.result.zone.id || '') && zn.result.rescaled === true && zn.result.remeasured === 1 && zb && [20, 2, 30, 10].every((v, i) => near(zb[i], v, 0.01)),
      `a scale zone with rescale: its id, its box, one measurement re-measured (${JSON.stringify(zn).slice(0, 240)})`);
    const after = await pdfAi({ action: 'read', lists: ['markups', 'scales', 'pages'] });
    const len = after.result?.markups?.find((m) => m.type === 'm-length');
    const sc1 = after.result?.scales?.find((x) => x.page === 1);
    check(!after.error && len?.measure?.words === '8\'-0"', `the length is re-measured at the zone's scale (${JSON.stringify(len?.measure)})`);
    check(!!sc1 && /1\/4/.test(sc1.scale) && sc1.zones.length === 1 && sc1.zones[0].id === zn.result?.zone?.id && sc1.zones[0].name === 'ENLARGED PLAN' && /1\/2/.test(sc1.zones[0].scale) && after.result.scales_note === undefined,
      `read scales lists the page's scale and its zone (${JSON.stringify(sc1)})`);
    const rz = await pdfAi({ action: 'scale', op: 'remove_zone', page: 1, id: zn.result?.zone?.id });
    const gone = await pdfAi({ action: 'read', lists: ['scales', 'markups'] });
    check(!rz.error && rz.result?.removed_zone === zn.result?.zone?.id && gone.result?.scales?.find((x) => x.page === 1)?.zones?.length === 0 && gone.result.markups.find((m) => m.type === 'm-length')?.measure?.words === '8\'-0"',
      `remove_zone takes it off; the length keeps the scale it was measured at (${JSON.stringify(rz).slice(0, 160)})`);
    /** What read gives for the set: the shop markups' kinds, pages, boxes and statuses, the sheets' numbers and titles. */
    const summary = (r) => ({
      marks: (r.result?.markups || []).filter((m) => ['cloudplus', 'delta', 'symbol'].includes(m.type)).map((m) => ({ type: m.type, page: m.page, box: (m.box_paper || []).map((v) => Math.round(v * 20) / 20), status: m.status, text: m.text || '' })),
      sheets: (r.result?.pages || []).map((pg) => [pg.sheet, pg.title]),
    });
    const before = summary(await pdfAi({ action: 'read', lists: ['markups', 'pages'] }));
    check(before.marks.length === 4 && before.marks.find((m) => m.type === 'cloudplus')?.status === 'Question' && JSON.stringify(before.sheets) === JSON.stringify([['M-101', 'FIRST FLOOR DUCTWORK'], [null, null]]),
      `read gives the Cloud+ (Question), the delta and the two symbols, and the sheet's number and title (${JSON.stringify(before).slice(0, 400)})`);
    // saved (the person said so) and opened again: the same
    const sv = await pdfAi({ action: 'save', confirmed_by_person: true });
    check(!sv.error && sv.result?.saved === MARK, `saved over the set, as the person said (${JSON.stringify(sv).slice(0, 160)})`);
    const cm = await pdfAi({ action: 'close', file: 'Markup Sheet.pdf' });
    check(!cm.error && cm.result?.closed === 'Markup Sheet.pdf' && !cm.result.files.some((f) => f.name === 'Markup Sheet.pdf'), `closed right after the save, with nothing unsaved (${JSON.stringify(cm).slice(0, 160)})`);
    // the file carries them as the classic AlmostPDF keeps its own: each with its /JDPDF data, the title on the page
    const saved = await PDFDocument.load(fs.readFileSync(MARK));
    const kept = [];
    for (const pg of saved.getPages()) {
      const annots = pg.node.lookup(PDFName.of('Annots'), PDFArray);
      for (const ref of annots ? annots.asArray() : []) {
        const raw = saved.context.lookup(ref).get(PDFName.of('JDPDF'));
        if (raw && typeof raw.decodeText === 'function') { try { kept.push(JSON.parse(raw.decodeText())); } catch { /* not ours */ } }
      }
    }
    const titleRaw = saved.getPage(0).node.get(PDFName.of('JDPDF_Title'));
    const keptCloud = kept.find((j) => j.type === 'cloudplus');
    check(['cloudplus', 'delta', 'symbol'].every((t) => kept.some((j) => j.type === t)) && kept.filter((j) => j.type === 'symbol').every((j) => j.symbolId === 'fire-damper') && keptCloud?.text === 'FIELD VERIFY ALL' && keptCloud?.status === 'Question' && kept.find((j) => j.type === 'delta')?.text === '2',
      `the saved file keeps them the classic AlmostPDF's way (${JSON.stringify(kept.map((j) => [j.type, j.text, j.status || '', j.symbolId || '']))})`);
    // the length too, with its color and the zone's scale it was re-measured at (1/2" = 1'-0": a third of a real inch to the point): the classic AlmostPDF opens it as its own measurement
    const keptLen = kept.find((j) => j.type === 'm-length');
    check(String(keptLen?.color || '').toLowerCase() === '#e0201b' && Math.abs((keptLen?.scale?.ratio ?? 0) - 1 / 3) < 1e-6 && keptLen?.pts?.length === 4 && !Number.isNaN(Date.parse(keptLen?.modified)) && !keptLen?.comment,
      `the saved length is the classic AlmostPDF's own measurement (${JSON.stringify(keptLen).slice(0, 300)})`);
    check(!!titleRaw && titleRaw.decodeText() === 'FIRST FLOOR DUCTWORK', `the sheet title is kept on the page (${titleRaw && titleRaw.decodeText()})`);
    const mo2 = await pdfAi({ action: 'open', path: MARK });
    const reread = summary(await pdfAi({ action: 'read', lists: ['markups', 'pages'] }));
    check(!mo2.error && mo2.result?.opened?.file !== mo.result?.opened?.file && mo2.result.opened.unsaved === false && JSON.stringify(reread) === JSON.stringify(before), `opened again, they read back the same (${JSON.stringify(reread).slice(0, 400)})`);
    const cm2 = await pdfAi({ action: 'close', file: 'Markup Sheet.pdf' });
    check(!cm2.error, `closed again (${JSON.stringify(cm2).slice(0, 120)})`);
  }

  // ── 5b. Show me, and the recovery copy of unsaved work ──
  await hub.evaluate(() => window.jdhub.help({ mode: 'panel' }));
  const helpPage = await pageOf(/^app:\/\/jdcad\/help\/index\.html/, 20000);
  await helpPage.waitForFunction(() => !!window.jdhelp, null, { timeout: 20000 });
  const sm = await helpPage.evaluate(() => window.jdhelp.showMe('jdpdf', 'undo', 'Undo'));
  const tip = await until(() => host2.evaluate(() => [...document.body.children].find((e) => e.getAttribute('role') === 'status')?.textContent || ''), 5000);
  check(sm?.ok && /Undo/.test(tip || ''), `Show me rings Undo in the new AlmostPDF, with its callout (${JSON.stringify(sm)} ${tip})`);
  const smNo = await helpPage.evaluate(() => window.jdhelp.showMe('jdpdf', 'cloud-plus', 'Cloud+'));
  check(smNo && smNo.ok === false && /^Show me can't point to Cloud\+ in the new AlmostPDF/.test(smNo.reason || ''), `a command it does not have says so (${JSON.stringify(smNo)})`);
  await hub.evaluate(() => window.jdhub.help({ mode: 'toggle' }));
  await run('rotate pages clockwise', 'Rotate pages clockwise');
  await sleep(1500);
  const pdfRec = path.join(profile, 'xdg', 'JD PDF', 'recovery');
  const recMeta = () => { try { return fs.readdirSync(pdfRec).filter((n) => n.endsWith('.meta.json')).map((n) => JSON.parse(fs.readFileSync(path.join(pdfRec, n), 'utf8'))).find((m) => m.name === 'Saved Copy.pdf') || null; } catch { return null; } };
  await hub.evaluate(() => window.jdhub.home());
  const rm = await until(recMeta, 20000);
  check(!!rm && rm.path === SAVE_AS, `another tab shown: the unsaved PDF's recovery copy is written, saving back to its file (${JSON.stringify(rm)})`);
  await hub.evaluate(() => window.jdhub.open('jdpdf'));
  await until(async () => (await prog()).state === 'running', 30000);

  // ── 6. back to the classic one ──
  await run('rotate pages clockwise', 'Rotate pages clockwise');
  await sleep(1500);
  fs.rmSync(ASKED, { force: true });
  fs.writeFileSync(MSG, '2'); // Cancel
  const rc = await run('classic almostpdf', 'Use the Classic AlmostPDF');
  await until(() => asked().length > 0, 20000);
  await sleep(600);
  check(rc.ran && asked().join('|') === 'Save changes to Saved Copy.pdf?' && (await prog()).name === 'AlmostPDF (Preview)' && hubJson().pdfEngine === 'preview' && !host2.isClosed(), `switching with unsaved work asks the close question; Cancel keeps the preview (${asked()})`);
  fs.writeFileSync(MSG, '1'); // Don't Save
  await run('classic almostpdf', 'Use the Classic AlmostPDF');
  const classic2 = await pageOf(/^app:\/\/jdcad\/jdpdf\/index\.html/, 60000);
  check(!!(await until(() => !recMeta(), 15000)), 'Don\'t Save takes the recovery copy away');
  check(!!classic2 && !!(await until(() => host2.isClosed(), 10000)) && (await prog()).name === 'AlmostPDF' && !!(await until(() => hubJson().pdfEngine === 'classic', 5000)), 'Don\'t Save: the classic AlmostPDF is back, named AlmostPDF, and hub.json keeps it');
  await classic2.waitForFunction(() => !!window.jdpdf, null, { timeout: 30000 });
  await openPalette();
  s = await type('almostpdf');
  check(s.rows.some((r) => r.label === 'Use the New AlmostPDF (Preview)') && !s.rows.some((r) => r.label === 'Use the Classic AlmostPDF'), 'the palette offers the new one again');
  await pal.keyboard.press('Escape');

  // ── the page policy ──
  const bad = errors.filter((l) => !/favicon|ERR_CONNECTION_REFUSED/.test(l));
  check(bad.length === 0, `no console errors in any page (${bad.slice(0, 3).join(' | ')})`);
  check(!errors.some((l) => /Content Security Policy|Refused to/.test(l)), 'none of them from the page policy');
} catch (err) {
  failed++;
  console.log(`FAIL ${err.stack || err}`);
  console.log(log.slice(-1500));
} finally {
  await client?.close().catch(() => {});
  await browser?.close().catch(() => {});
  proc.kill();
}
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
