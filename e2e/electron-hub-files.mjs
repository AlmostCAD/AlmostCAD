// The AlmostCAD hub through real Electron, part 2: files handed over at start-up and by a second launch, and JDuctCAM's
// server stopping on its own.
//  1. A design saved through AlmostCAD (AI control, no dialog) -> start-up with that .jdcad + a .pdf: after the loading
//     screen both tabs are open with their files and AlmostCAD (the first file's program) shows.
//  2. "Show this screen" off with AlmostPDF last, start-up with a .jdcad: AlmostCAD shows, not AlmostPDF.
//  3. A .pdf handed over by a second launch while the loading screen is up: its tab waits behind the loading screen,
//     then AlmostPDF shows with the file.
//  4. JDuctCAM: a server that stops as it starts says why at once (not after the 25 s wait); one that stops later shows
//     "JDuctCAM stopped" with what it printed and starts again with Try Again; closing the window while its checklist
//     window is open quits the whole app and stops the server.
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-hub-files.mjs       (needs `node build.mjs` first)
//   JDCAD_APP_PATH=release/AlmostCAD-win32-x64/resources/app.asar ...                (the packaged app)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { PDFDocument } from '@cantoo/pdf-lib';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-hubfiles-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const answers = async (port) => { try { return (await fetch(`http://127.0.0.1:${port}/api/options`)).ok; } catch { return false; } };
const until = async (fn, ms, step = 150) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };

const JD_PORT = await freePort();
const mockDir = path.join(work, 'JDuctCAM-test');
fs.mkdirSync(mockDir);
fs.copyFileSync(path.join(ROOT, 'e2e/fixtures/mock-jductcam/ductcam_ui.py'), path.join(mockDir, 'ductcam_ui.py'));
const pdfFile = path.join(work, 'Sample Set.pdf');
{
  const d = await PDFDocument.create();
  const pg = d.addPage([2448, 1584]);
  // a little drawing on it, for Edit Objects (section 1b)
  pg.drawLine({ start: { x: 200, y: 200 }, end: { x: 1400, y: 200 }, thickness: 3 });
  pg.drawRectangle({ x: 300, y: 400, width: 600, height: 300, borderWidth: 3 });
  fs.writeFileSync(pdfFile, await d.save());
}
const design = path.join(work, 'Roof curb.jdcad');

/** A profile folder with AlmostCAD's settings (dark, JDuctCAM on the test port in the stand-in's folder) and the hub's. */
function profile(hubJson = null) {
  const dir = fs.mkdtempSync(path.join(work, 'profile-'));
  fs.writeFileSync(path.join(dir, 'prefs.json'), JSON.stringify({ theme: 'dark', jductcamPort: JD_PORT, jductcamFolder: mockDir }));
  if (hubJson) fs.writeFileSync(path.join(dir, 'hub.json'), JSON.stringify(hubJson));
  return dir;
}

const running = [];
/** Starts AlmostCAD with `args` on a profile; resolves with the CDP connection and page finders. */
async function launch(dir, args = [], { cdp = true } = {}) {
  const port = 9400 + Math.floor(Math.random() * 500);
  const proc = spawn(ELECTRON, [...FLAGS, ...(cdp ? [`--remote-debugging-port=${port}`] : []), APP, ...args], { cwd: work, env: { ...process.env, JDCAD_USER_DATA: dir, HOME: work }, stdio: ['ignore', 'pipe', 'pipe'] });
  const app = { proc, dir, log: '', exit: null, browser: null, errors: [] };
  proc.stdout.on('data', (d) => { app.log += d; });
  proc.stderr.on('data', (d) => { app.log += d; });
  proc.on('exit', (code) => { app.exit = code ?? 'signal'; });
  running.push(app);
  if (!cdp) return app;
  for (let i = 0; i < 160 && !app.browser && app.exit === null; i++) { await sleep(150); try { app.browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); } catch { /* not yet */ } }
  if (!app.browser) throw new Error(`Electron did not start: ${app.log.slice(-1500)}`);
  app.ctx = app.browser.contexts()[0];
  const watch = (p) => {
    p.emulateMedia({ colorScheme: 'no-override' }).catch(() => {});
    p.on('console', (m) => { if (m.type() === 'error') app.errors.push(`[${p.url().slice(0, 40)}] ${m.text()}`); });
    p.on('pageerror', (e) => app.errors.push(`[pageerror ${p.url().slice(0, 40)}] ${e.message}`));
  };
  app.ctx.pages().forEach(watch);
  app.ctx.on('page', watch);
  app.pageOf = (re, ms = 60000) => until(() => app.ctx.pages().find((x) => re.test(x.url()) && !x.isClosed()), ms);
  app.splashPage = () => app.ctx.pages().find((p) => /splash\.html/.test(p.url()) && !p.isClosed()) || null;
  app.hub = await app.pageOf(/^app:\/\/jdcad\/hub\.html/);
  app.state = () => app.hub.evaluate(() => window.jdhub.state());
  return app;
}
/** Waits for the loading screen to go (the main window then shows). */
async function afterSplash(app) {
  await app.pageOf(/^app:\/\/jdcad\/splash\.html/, 15000);
  await until(async () => !(await app.state()).loading, 90000);
  await sleep(400);
}
async function quit(app) {
  await app.browser?.close().catch(() => {});
  if (app.exit === null) app.proc.kill();
  await until(() => app.exit !== null, 5000);
}
const pageErrors = (app) => app.errors.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|example\.com/.test(l));

try {
  // ── 1a. a design to hand over, saved through AlmostCAD itself ──
  {
    const app = await launch(profile());
    await afterSplash(app);
    await app.hub.evaluate(() => window.jdhub.open('jdcad'));
    const cad = await app.pageOf(/^app:\/\/jdcad\/index\.html/);
    await cad.waitForFunction(() => !!window.jdcad?.automation, null, { timeout: 60000 });
    const r1 = await cad.evaluate(() => window.jdcad.automation.call('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: 'origin', size: [10, 5] }] }));
    const r2 = await cad.evaluate(() => window.jdcad.automation.call('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1/2 in' } }));
    const r3 = await cad.evaluate((p) => window.jdcad.automation.call('document', { action: 'save', path: p }), design);
    check(r1.ok && r2.ok && r3.ok && fs.existsSync(design), `a design saved through AlmostCAD (${[r1, r2, r3].map((r) => (r.ok ? 'ok' : r.error)).join(', ')})`);
    // (0.113.0 c114v) every Save keeps the version it replaces: a second save keeps the first as v1 in the hidden folder beside it
    const r4 = await cad.evaluate(() => window.jdcad.automation.call('document', { action: 'save', description: 'second' }));
    const vdir = path.join(path.dirname(design), `${path.basename(design).replace(/\.(ac3d|jdcad)$/i, '')}.versions`);
    const vix = (() => { try { return JSON.parse(fs.readFileSync(path.join(vdir, 'versions.json'), 'utf8')); } catch { return null; } })();
    check(r4.ok && fs.existsSync(path.join(vdir, 'v1.ac3d')) && vix?.latest?.n === 2 && vix.latest.desc === 'second' && fs.existsSync(path.join(vdir, 'v2.png')), `the second save keeps v1 beside the design, with the picture of v2 (${r4.ok ? JSON.stringify(vix?.latest) : r4.error})`);
    const vlist = await cad.evaluate(() => window.jdcad.automation.call('document', { action: 'versions' }));
    check(vlist.ok && vlist.result.versions.map((x) => x.version).join(',') === '2,1' && vlist.result.folder === vdir, `document versions through the desktop's versions folder (${vlist.ok ? JSON.stringify(vlist.result.versions.map((x) => x.version)) : vlist.error})`);
    // Home keeps its recent rows current: a file a program adds while Home shows appears without leaving Home
    await app.hub.evaluate(() => window.jdhub.home());
    const other = path.join(work, 'Second curb.jdcad');
    fs.copyFileSync(design, other);
    await sleep(500);
    await cad.evaluate((p) => window.jdcadHost.addRecent(p), other);
    const row = await until(() => app.hub.evaluate(() => {
      const t = document.querySelector('.home-file[data-program="jdcad"] .home-file-name')?.textContent || '';
      return /Second curb/.test(t) ? t : null;
    }), 8000);
    check(!!row, `Home's file list has a file added while Home shows (${row})`);
    // (0.68.0) one file taken off the recent files : Home drops its row
    await cad.evaluate((p) => window.jdcadHost.removeRecent(p), other);
    const gone = await until(() => app.hub.evaluate(() => {
      const t = [...document.querySelectorAll('.home-file[data-program="jdcad"] .home-file-name')].map((x) => x.textContent).join(' | ');
      return /Second curb/.test(t) ? null : (t || 'no rows');
    }), 8000);
    check(!!gone, `a file taken off the recent files leaves Home's file list (${gone})`);
    // AlmostPDF with nothing open: the window title names it once
    await app.hub.evaluate(() => window.jdhub.open('jdpdf'));
    const pdf = await app.pageOf(/^app:\/\/jdcad\/jdpdf\/index\.html/);
    await pdf.waitForFunction(() => !!window.jdpdf, null, { timeout: 30000 });
    check(pageErrors(app).length === 0, `no page errors (${pageErrors(app).slice(0, 3).join(' | ')})`);
    await quit(app);
  }

  // ── 1b. start-up with the .jdcad and a .pdf: both tabs, AlmostCAD (the first file) shows, each with its file ──
  {
    const dir1b = profile();
    const app = await launch(dir1b, [design, pdfFile]);
    const early = await app.state();
    await afterSplash(app);
    const s = await app.state();
    check(early.loading && early.active === 'home', `while loading, nothing shows yet (${early.active})`);
    check(!!(await until(() => !app.splashPage(), 15000)), 'the loading screen\'s window is gone soon after (hidden at once, destroyed once AlmostCAD has drawn)');
    check(s.active === 'jdcad' && s.tabs.join() === 'jdcad,jdpdf', `after the loading screen: [${s.tabs}], showing ${s.active}`);
    const cad = await app.pageOf(/^app:\/\/jdcad\/index\.html/);
    const name = await until(() => cad.evaluate(() => window.jdcad?.doc?.name === 'Roof curb' && window.jdcad.doc.name), 30000);
    check(name === 'Roof curb', `AlmostCAD has the design open (${name})`);
    check(await cad.evaluate(() => document.visibilityState) === 'visible', 'AlmostCAD\'s page is the one on screen');
    // (0.112.0) a second design double-clicked (a second launch hands it over): it opens in a tab of its own beside the
    // first; the same file again brings its tab up
    const other2 = path.join(work, 'Second curb.jdcad');
    if (!fs.existsSync(other2)) fs.copyFileSync(design, other2);
    for (const f of [other2, design]) {
      const second = await launch(dir1b, [f], { cdp: false });
      await until(() => second.exit !== null, 20000);
      check(second.exit === 0, `a second launch with ${path.basename(f)} hands it over and quits (exit ${second.exit})`);
      const want = f === other2 ? 'Second curb' : 'Roof curb';
      await until(() => cad.evaluate((w) => window.jdcad.doc.name === w && !window.jdcad.docSwitch, want), 30000);
    }
    const tabs = await cad.evaluate(() => ({ names: window.jdcad.docs.map((d) => d.name), shown: window.jdcad.doc.name, row: [...document.querySelectorAll('#appbar .ab-tabs .doc-tab .dt-name')].map((x) => x.textContent) }));
    check(tabs.names.join() === 'Roof curb,Second curb' && tabs.row.join() === 'Roof curb,Second curb' && tabs.shown === 'Roof curb', `the second file opened in a tab of its own; the first, handed over again, brought its tab up (${JSON.stringify(tabs)})`);
    const pdf = await app.pageOf(/^app:\/\/jdcad\/jdpdf\/index\.html/);
    const docs = await until(() => pdf.evaluate(() => window.jdpdf?.workspace?.docs?.length === 1 && window.jdpdf.workspace.docs[0].name), 30000);
    check(/Sample Set/.test(String(docs)), `AlmostPDF has the PDF open behind it (${docs})`);
    // (0.110.0) AlmostPDF's Edit Objects in the hub: the page index runs in a module worker loaded from app:// beside
    // pdf.worker.js (build.mjs bundles it), and with it the page's own drawing can be selected
    await app.hub.evaluate(() => window.jdhub.open('jdpdf'));
    await until(() => pdf.evaluate(() => document.visibilityState === 'visible'), 15000);
    await pdf.evaluate(() => window.jdpdf.workspace.run('edit-objects'));
    // pointing at the page is what indexes it (the hover's hit test asks for it): ask for the first page the same way
    const asked = await pdf.evaluate(() => { const w = window.jdpdf.workspace; return w.editpdf.ensure(w.doc.pages[0].id).then(() => 'ok', (e) => String(e?.message || e)); });
    const indexed = await until(() => pdf.evaluate(() => window.jdpdf.workspace.editpdf?.cur?.count || 0), 30000);
    const state = await pdf.evaluate(() => { const w = window.jdpdf.workspace; const ep = w.editpdf; return { tool: w.tool?.id, client: !!ep?.client, inline: ep?.client?.inline, cur: ep?.cur ? ep.cur.count : null }; });
    check(indexed > 0 && state.inline === false, `Edit Objects reads the page's own drawing in the hub, in its worker (${asked}, ${JSON.stringify(state)})`);
    check(pageErrors(app).length === 0, `no page errors (${pageErrors(app).slice(0, 3).join(' | ')})`);
    await quit(app);
  }

  // ── 2. "Show this screen" off, AlmostPDF last: a .jdcad handed over still shows AlmostCAD ──
  {
    const app = await launch(profile({ showHome: false, lastProgram: 'jdpdf' }), [design]);
    await afterSplash(app);
    const s = await app.state();
    check(s.active === 'jdcad' && s.tabs.join() === 'jdcad', `the design's program shows, not the last one: [${s.tabs}], showing ${s.active}`);
    await quit(app);
  }

  // ── 3. a .pdf from a second launch while the loading screen is up ──
  {
    const dir = profile();
    const app = await launch(dir);
    await app.pageOf(/^app:\/\/jdcad\/splash\.html/, 15000);
    const second = await launch(dir, [pdfFile], { cdp: false });
    await until(() => second.exit !== null, 20000);
    check(second.exit === 0, `the second launch hands the file over and quits (exit ${second.exit})`);
    // (whether the main window is mapped cannot be read from here: scratch/verify/hub/v07_startup_args.mjs D checks it)
    const st = await app.state();
    const during = st.loading ? st : null;
    check(!during || (during.active === 'home' && during.tabs.includes('jdpdf')), `while the loading screen is up the PDF's tab waits behind it (${during ? `[${during.tabs}], showing ${during.active}` : 'the loading screen had already gone'})`);
    await afterSplash(app);
    const s = await app.state();
    check(s.active === 'jdpdf' && s.tabs.join() === 'jdpdf', `AlmostPDF shows once loaded: [${s.tabs}], showing ${s.active}`);
    const pdf = await app.pageOf(/^app:\/\/jdcad\/jdpdf\/index\.html/);
    const n = await until(() => pdf.evaluate(() => window.jdpdf?.workspace?.docs?.length), 30000);
    check(n === 1, `with the PDF open (${n})`);
    await quit(app);
  }

  // ── 3b. (0.109.0) AlmostVector's files: a .svg and a .dxf at start-up open in its tab with the CAD design in its own; a .jdv from a second launch ──
  {
    const svg = path.join(work, 'Cover.svg');
    fs.writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" width="4in" height="3in" viewBox="0 0 4 3"><rect x="0.5" y="0.5" width="3" height="2" fill="none" stroke="#000" stroke-width="0.01"/></svg>');
    const dxf = path.join(work, 'Gusset.dxf');
    fs.writeFileSync(dxf, ['0', 'SECTION', '2', 'ENTITIES', '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '4', '21', '0', '0', 'LINE', '8', '0', '10', '4', '20', '0', '11', '4', '21', '3', '0', 'ENDSEC', '0', 'EOF', ''].join('\n'));
    const dir = profile();
    const app = await launch(dir, [design, svg, dxf]);
    await afterSplash(app);
    const s = await app.state();
    check(s.active === 'jdcad' && s.tabs.join() === 'jdcad,jdvector', `a design and two drawings at start-up: [${s.tabs}], the first file's program (${s.active}) shows`);
    const vec = await app.pageOf(/^app:\/\/jdcad\/jdvector\/index\.html/);
    await vec.waitForFunction(() => !!window.jdvector, null, { timeout: 60000 });
    const t = await until(async () => { const p = (await app.state()).programs.find((x) => x.id === 'jdvector'); return /Gusset|Cover/.test(p.title) ? p.title : null; }, 30000);
    check(!!t, `AlmostVector has a drawing open behind it (${t})`);
    check(pageErrors(app).length === 0, `no page errors (${pageErrors(app).slice(0, 3).join(' | ')})`);
    await quit(app);
  }

  // ── 4. JDuctCAM's server stopping on its own, and the window closing with its checklist window open ──
  {
    const app = await launch(profile());
    await afterSplash(app);
    // a. it stops as it starts (a missing Python module, say): the reason shows at once
    fs.writeFileSync(path.join(mockDir, 'fail_now'), '');
    const t0 = Date.now();
    await app.hub.evaluate(() => window.jdhub.open('jductcam'));
    const err = await until(() => app.hub.evaluate(() => {
      const t = document.querySelector('#hub-wait.on .wait-title')?.textContent || '';
      return /could not start/.test(t) ? [t, [...document.querySelectorAll('#hub-wait .wait-msg')].map((m) => m.textContent)[0]] : null;
    }), 20000);
    const secs = (Date.now() - t0) / 1000;
    check(!!err && secs < 8, `"could not start" after ${secs.toFixed(1)} s, not after the 25 s wait`);
    check(/stopped as it started \(exit code 1\): ModuleNotFoundError: No module named 'shapely'/.test(err?.[1] || ''), `it says why: ${err?.[1]}`);
    let logText = '';
    try { logText = fs.readFileSync(path.join(app.dir, 'jductcam.log'), 'utf8'); } catch { /* none */ }
    check(/Traceback[\s\S]*ModuleNotFoundError/.test(logText), `its output went to jductcam.log in AlmostCAD's settings folder (${JSON.stringify(logText.slice(0, 80))})`);
    // b. Try Again once it is fixed: it runs; then it stops on its own: "JDuctCAM stopped" with its last words
    fs.rmSync(path.join(mockDir, 'fail_now'));
    await app.hub.click('#hub-wait .btn.primary');
    const jd = await app.pageOf(new RegExp(`^http://127\\.0\\.0\\.1:${JD_PORT}/`), 30000);
    await until(async () => (await app.state()).programs.find((p) => p.id === 'jductcam').state === 'running', 20000);
    check(!!jd && await answers(JD_PORT), 'Try Again starts it');
    const bg = await jd.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
    check(true, `(its page's own background: ${bg}; the tab is white under it, as in a browser)`);
    await fetch(`http://127.0.0.1:${JD_PORT}/api/quit`).catch(() => {});
    const stopped = await until(() => app.hub.evaluate(() => {
      const t = document.querySelector('#hub-wait.on .wait-title')?.textContent || '';
      return t === 'AlmostCAM stopped' ? { msg: document.querySelector('#hub-wait .wait-msg').textContent, btns: [...document.querySelectorAll('#hub-wait .btn')].map((b) => [b.textContent, b.classList.contains('primary')]), dot: document.querySelector('.doc-tab[data-program="jductcam"] .jd-dot')?.className } : null;
    }), 15000);
    check(stopped?.msg === 'AlmostCAM stopped (exit code 3): stopping on request', `the tab says it stopped: ${JSON.stringify(stopped)}`);
    check(JSON.stringify(stopped?.btns) === '[["Try Again",true]]' && stopped?.dot === 'jd-dot off', 'with Try Again, and a red dot on its tab');
    check(!app.ctx.pages().some((p) => p.url().startsWith(`http://127.0.0.1:${JD_PORT}/`) && !p.isClosed()), 'its dead page is gone from the tab');
    await app.hub.click('#hub-wait .btn.primary');
    const jd2 = await app.pageOf(new RegExp(`^http://127\\.0\\.0\\.1:${JD_PORT}/`), 30000);
    check(!!jd2 && !!(await until(() => answers(JD_PORT), 15000)), 'Try Again starts it again');
    // c. its checklist window open, then the main window closes: the whole app quits and the server stops
    await until(async () => (await app.state()).programs.find((p) => p.id === 'jductcam').state === 'running', 20000);
    await jd2.click('#check');
    const checklist = await app.pageOf(/first_cut_checklist/, 10000);
    check(!!checklist, 'its checklist window is open');
    await app.hub.evaluate(() => window.close()).catch(() => {});
    const gone = await until(() => app.exit !== null, 20000);
    check(!!gone && app.exit === 0, `closing the main window quits AlmostCAD with the checklist window open (exit ${app.exit})`);
    check((await until(async () => !(await answers(JD_PORT)), 8000)) === true, 'and the server it started stopped');
    await quit(app);
  }
} catch (err) {
  check(false, `driver: ${err.stack || err}`);
  for (const a of running) console.log(a.log.slice(-1500));
} finally {
  for (const a of running) if (a.exit === null) { try { a.proc.kill(); } catch { /* gone */ } }
  await sleep(500);
  if (await answers(JD_PORT)) console.log(`WARN the stand-in JDuctCAM on ${JD_PORT} is still up`);
}
console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
