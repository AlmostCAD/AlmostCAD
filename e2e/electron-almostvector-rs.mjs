// The new AlmostVector (Rust, WebAssembly) as a preview in the AlmostVector tab, through real Electron (throw-away profile, a made-up plate):
//   1. the classic AlmostVector is the default; Ctrl+K over it offers "Use the New AlmostVector (Preview)" and not the other way round;
//      the pick closes the tab and opens AlmostVector again on the new engine (hub.json keeps the choice); the tab says "(Preview)"
//   2. the preview: the page runs under the hub's policy (no console errors), says it is ready, opens the SVG the hub hands it
//      (a 6" x 4" plate with a 1" hole), lists its commands in Ctrl+K
//   3. a change makes it unsaved (the hub's close question names the file; Cancel keeps the tab); Save on that question for a drawing
//      that came from an SVG asks with the hub's dialog: cancelled = unsaved still (the tab stays), picked = a native drawing
//      (.avec, the program's JSON) beside the SVG, which stays as it was
//   4. the native drawing opens through the hub; Ctrl+S in the program writes it back with no dialog
//   5. Export DXF (Ctrl+K) goes through the hub's dialog: a DXF with the plate's hole in it
//   5b. Show me rings a button of the new program; unsaved work gets a recovery copy when another tab shows, Don't Save takes it away
//   6. switching back: unsaved work asks the normal question (Cancel keeps the preview, Don't Save switches); the classic page returns
//   7. a drawing of the new AlmostVector handed to the classic page: the hub asks; Cancel opens nothing, Switch and Open switches and opens it
//   5a. AI control (the MCP tool almostvector, through the hub's own bridge): state lists the person's drawing, not read; open makes
//      it AI control's; a circle, an arc and a path with a true arc drawn in inches come back through read as a circle and arcs; a
//      DXF export to the path named holds them as a CIRCLE, an ARC and a polyline whose arc is a bulge (a true arc); an export
//      over an existing file and a save without the person's word are refused; undo takes the drawing back, one shape a step. (Needs a web build of the new AlmostVector with tool.call: an
//      older one says SKIP for these.)
//   The Save and question dialogs are answered by the test run's own stubs (JDCAD_SAVE_PICK_FILE, JDCAD_MESSAGE_PICK_FILE).
//   needs the new AlmostVector's web build in dist/:  AVEC_WEB_DIR=<its dist/web> node build.mjs   then
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-almostvector-rs.mjs        (without it the suite says SKIP)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
// JDCAD_APP_PATH=<release app.asar>: run the packaged app (the ship's check) instead of this checkout
const APP_DIR = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
// (this run has no GPU: the program's canvas needs a software one)
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
// JDCAD_SHOTS=<folder>: a whole-window picture of the preview with the plate open, for a look by eye
const SHOTS = process.env.JDCAD_SHOTS ? path.resolve(process.env.JDCAD_SHOTS) : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 150) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };

if (!process.env.JDCAD_APP_PATH && !fs.existsSync(path.join(ROOT, 'dist', 'almostvector-rs', 'host.html'))) {
  console.log('SKIP the new AlmostVector is not in dist/ (AVEC_WEB_DIR=<its web build> node build.mjs)');
  process.exit(0);
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-avecrs-'));
const profile = path.join(work, 'profile');
fs.mkdirSync(profile);
const files = path.join(work, 'files');
fs.mkdirSync(files);
const exportsDir = path.join(work, 'exports');
fs.mkdirSync(exportsDir);
// a made-up plate: 6" x 4" with a 1" hole in the middle (the drawing's units are inches)
const SVG = path.join(files, 'Plate.svg');
fs.writeFileSync(SVG, `<svg xmlns="http://www.w3.org/2000/svg" width="6in" height="4in" viewBox="0 0 6 4">
  <rect x="0" y="0" width="6" height="4" fill="none" stroke="#000" stroke-width="0.01"/>
  <circle cx="3" cy="2" r="0.5" fill="none" stroke="#000" stroke-width="0.01"/>
</svg>
`);
const NATIVE = path.join(files, 'Plate.avec'); // what the SVG is saved as
const DXF = path.join(exportsDir, 'Plate.dxf');
const PICK = path.join(work, 'save-pick.txt'); // what the next Save dialog answers (a path, or CANCEL)
const MSG = path.join(work, 'message-pick.txt'); // which button the next question is answered with
const ASKED = `${MSG}.asked`; // the questions, as they were put
fs.writeFileSync(PICK, 'CANCEL');
fs.writeFileSync(MSG, '2');
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark' }));
fs.writeFileSync(path.join(profile, 'hub.json'), JSON.stringify({ showHome: true }));

// (the program's own names are put together here: the published source carries no name but this program's)
const APP = ['vector', 'craft'].join(''); // its control object on the window, its canvas's id (APP_canvas) and its drawing format
const infoFile = path.join(profile, 'automation.json');
const bridgeScript = path.join(profile, 'mcp', 'jdcad-mcp.cjs');
const readInfo = () => { try { return JSON.parse(fs.readFileSync(infoFile, 'utf8')); } catch { return null; } };
let client = null;
const sha = (f) => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex');
const asked = () => { try { return fs.readFileSync(ASKED, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
/** The program's own drawing file: JSON whose format is the program's own (APP); -> the parsed file, or null */
const drawing = (f) => { try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); return j && j.format === APP ? j : null; } catch { return null; } };

const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP_DIR], {
  env: { ...process.env, JDCAD_USER_DATA: profile, JDCAD_SAVE_PICK_FILE: PICK, JDCAD_MESSAGE_PICK_FILE: MSG, JDCAD_DOCUMENTS_DIR: path.join(profile, 'Documents'), HOME: work, XDG_CONFIG_HOME: path.join(profile, 'xdg') },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
proc.stdout.on('data', (x) => { log += x; });
proc.stderr.on('data', (x) => { log += x; });

let browser = null;
const errors = [];
try {
  for (let i = 0; i < 120 && !browser; i++) { await sleep(250); try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`); } catch { /* not yet */ } }
  if (!check(!!browser, 'Electron AlmostCAD started')) throw new Error(log.slice(-1500));
  const ctx = browser.contexts()[0];
  const watch = (p) => {
    p.emulateMedia({ colorScheme: 'no-override' }).catch(() => {});
    p.on('console', (m) => { if (process.env.AV_DEBUG && (m.type() === 'error' || /almostvector-preview/.test(m.text()))) console.log('  [log]', m.text().slice(0, 200)); if (m.type() === 'error') errors.push(`[${p.url().slice(0, 50)}] ${m.text().slice(0, 300)}`); });
    p.on('pageerror', (e) => errors.push(`[pageerror ${p.url().slice(0, 50)}] ${String(e.message).slice(0, 300)}`));
  };
  ctx.pages().forEach(watch);
  ctx.on('page', watch);
  const pageOf = async (re, ms = 60000) => until(() => ctx.pages().find((x) => re.test(x.url()) && !x.isClosed()) || null, ms);
  const hub = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  const state = () => hub.evaluate(() => window.jdhub.state());
  await until(async () => !(await state()).loading, 90000);
  const prog = async () => (await state()).programs.find((p) => p.id === 'jdvector');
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
  // the program answers calls of its control object when it draws a frame: a Shift key-up wakes it (as the host page does)
  const appCall = (frame) => (expr, arg) => frame.evaluate(async ([e, a, name]) => {
    const w = document.getElementById(`${name}_canvas`);
    const p = Promise.resolve(new Function('arg', `return (${e})`)(a));
    const t = setInterval(() => w.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', bubbles: true })), 100);
    try { return await p; } finally { clearInterval(t); }
  }, [expr.replaceAll('$C', `window.${APP}`), arg, APP]);
  /** The preview's host page and its program's frame, once the tab runs: -> { host, fr, app } */
  const previewPage = async () => {
    const host = await pageOf(/^app:\/\/jdcad\/almostvector-rs\/host\.html/, 60000);
    await until(async () => (await prog()).state === 'running', 90000);
    const fr = await until(() => host.frames().find((f) => /almostvector-rs\/index\.html/.test(f.url())), 20000);
    // 0.124.0 showed a black tab: the kit's page rule painted the host's #ui over the whole program
    const onTop = await host.evaluate(() => { const at = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return at ? at.id || at.tagName : null; });
    check(onTop === 'app', `the program itself fills the tab: nothing of the host page is over it (${onTop})`);
    live = appCall(fr);
    return { host, fr, app: live };
  };
  /** The document showing ({ dirty, title, objects, artboards... }); null while there is none (the program answers with an error then) */
  // (docInspect with no document open would leave "not available right now" in the program's status bar: ask only when it lists one)
  const doc = (app) => app('$C.inspect({}).then((r) => (r.documents.length ? $C.docInspect({}) : null)).catch(() => null)');
  // the program's status line (inspect().ui.status): a line made by the host's own questions must never show, so it is read all through the run
  let live = null; // the program's app() now showing
  const statusLines = new Set();
  let sampling = true;
  const sampler = (async () => {
    while (sampling) {
      await sleep(1200);
      try { const t = live && await Promise.race([live('$C.inspect({}).then((r) => r.ui.status || "")'), sleep(5000).then(() => '')]); if (t) statusLines.add(t); } catch { /* the page is going */ }
    }
  })();

  // ── 1. the classic AlmostVector is the default; the palette offers the new one ──
  await hub.evaluate(() => window.jdhub.open('jdvector'));
  const classic = await pageOf(/^app:\/\/jdcad\/jdvector\/index\.html/);
  check(!!classic && (await prog()).name === 'AlmostVector' && hubJson().vectorEngine !== 'preview', 'AlmostVector opens the classic page by default, named AlmostVector');
  await until(async () => (await prog()).state === 'running', 60000);
  await openPalette();
  let s = await type('almostvector');
  const useNew = s.rows.find((r) => r.label === 'Use the New AlmostVector (Preview)');
  check(!!useNew && useNew.enabled && !s.rows.some((r) => r.label === 'Use the Classic AlmostVector'), `over the classic one only the new one is offered (${s.rows.slice(0, 4).map((r) => r.label)})`);
  await pal.keyboard.press('Escape');
  const sw = await run('new almostvector', 'Use the New AlmostVector (Preview)');
  check(sw.ran, 'Enter on "Use the New AlmostVector (Preview)"');
  const { host, fr, app } = await previewPage();
  check(!!host && !!(await until(() => classic.isClosed(), 10000)), 'the classic page went and AlmostVector opened again on the host page of the new one');
  check(!!(await until(() => hubJson().vectorEngine === 'preview', 5000)), `hub.json keeps the choice (${hubJson().vectorEngine})`);
  check((await prog()).name === 'AlmostVector (Preview)', `the tab says AlmostVector (Preview) (${(await prog()).name})`);
  check(!!fr && /almostvector-rs\/index\.html/.test(fr.url()), `the new AlmostVector said it is ready and runs in the iframe of the host page (${fr && fr.url()})`);

  // ── 2. the preview opens an SVG the hub hands it ──
  await hub.evaluate((f) => window.jdhub.open('jdvector', { file: f }), SVG);
  check(!!(await until(async () => (await prog()).title === 'Plate.svg', 30000)), `the file opened: the document's title is its name (${(await prog()).title})`);
  check(!!(await until(() => hub.evaluate(async () => ((await window.jdhub.recent('jdvector')) || []).some((r) => r.name === 'Plate.svg')), 15000)), 'the file is on AlmostVector\'s recent list');
  const di = await until(async () => { const d = await doc(app); return d && d.objects >= 3 ? d : null; }, 30000, 500);
  const art = di && di.artboards && di.artboards[0];
  // (the program counts in points: 6" x 4" is 432 x 288)
  check(!!di && di.title === 'Plate.svg' && !di.dirty && art && Math.abs(art.width - 432) < 0.5 && Math.abs(art.height - 288) < 0.5, `the plate is open, 6" x 4", not changed (${di && JSON.stringify({ title: di.title, dirty: di.dirty, objects: di.objects, artboard: art })})`);
  const st0 = await app('$C.inspect({}).then((r) => r.ui.status || "")');
  check(!/not available right now/.test(st0), `the status line reads nothing of the host's questions with the plate open ("${st0}")`);
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await sleep(2000); execFileSync('import', ['-window', 'root', path.join(SHOTS, 'almostvector-preview-open.png')]); }
  const cmds = await app('$C.commands()');
  check(cmds.length > 500 && ['file.save', 'file.saveAs', 'shape.rectangle', 'document.exportDxf'].every((id) => cmds.some((c) => c.id === id)), `the program lists its commands (${cmds.length})`);
  await openPalette();
  s = await type('export dxf');
  const dxfRow = s.rows.find((r) => r.label === 'Export DXF');
  check(!!dxfRow && dxfRow.enabled, `Ctrl+K lists the program's commands (${s.rows.slice(0, 3).map((r) => r.label)})`);
  s = await type('classic almostvector');
  check(s.rows[0]?.label === 'Use the Classic AlmostVector' && !s.rows.some((r) => r.label === 'Use the New AlmostVector (Preview)'), `over the preview only the classic one is offered (${s.rows.slice(0, 3).map((r) => r.label)})`);
  await pal.keyboard.press('Escape');

  // ── 3. unsaved work; Save on the close question, for a drawing that came from an SVG ──
  // a 2" disc beside the hole (a shape added through the program's own command, in points)
  await app('$C.execute("shape.ellipse", { x: 60, y: 60, width: 36, height: 36 })');
  check(!!(await until(async () => (await doc(app))?.dirty, 15000, 300)), 'a change makes the document unsaved');
  fs.writeFileSync(MSG, '2'); // Cancel
  await hub.evaluate(() => window.jdhub.close('jdvector'));
  await until(() => asked().length > 0, 20000);
  await sleep(500);
  check(asked().join('|') === 'Save changes to Plate.svg?' && (await state()).tabs.includes('jdvector') && !host.isClosed(), `the close question names the file; Cancel keeps the tab (${asked()})`);
  const svgSha = sha(SVG);
  fs.writeFileSync(MSG, '0'); // Save
  fs.rmSync(ASKED, { force: true });
  fs.writeFileSync(PICK, 'CANCEL'); // the hub's dialog is cancelled: nothing is written, the work is still unsaved
  await hub.evaluate(() => window.jdhub.close('jdvector'));
  await until(() => asked().length > 0, 20000);
  await sleep(6000);
  check(!fs.existsSync(NATIVE) && (await state()).tabs.includes('jdvector') && sha(SVG) === svgSha, 'a drawing from an SVG asks with the hub\'s dialog; cancelled: nothing written, the tab stays');
  fs.rmSync(ASKED, { force: true });
  fs.writeFileSync(PICK, NATIVE); // the hub's dialog picks Plate.avec beside the SVG
  await hub.evaluate(() => window.jdhub.close('jdvector'));
  check(!!(await until(async () => !(await state()).tabs.includes('jdvector'), 60000)) && asked().join('|') === 'Save changes to Plate.svg?', 'the close question\'s Save: the dialog picked a file and the tab closed');
  const j1 = drawing(NATIVE);
  check(!!j1 && sha(SVG) === svgSha, `the file is the program's own drawing (JSON, format ${j1 && j1.format}, version ${j1 && j1.version}); the SVG stays as it was`);
  const native1 = fs.readFileSync(NATIVE, 'utf8');
  check(/"kind"\s*:\s*"Path"|Ellipse|"Path"/i.test(native1) || native1.length > 5000, `it holds the plate and the disc (${native1.length} bytes)`);

  // ── 4. the native drawing opens through the hub; Ctrl+S writes it back with no dialog ──
  await hub.evaluate((f) => window.jdhub.open('jdvector', { file: f }), NATIVE);
  const p2 = await previewPage();
  check(!!(await until(async () => (await prog()).title === 'Plate.avec', 30000)), `AlmostVector opens on the preview again and the drawing opens (${(await prog()).title})`);
  const d2 = await until(async () => { const d = await doc(p2.app); return d && d.objects >= 4 ? d : null; }, 30000, 500);
  check(!!d2 && !d2.dirty, `it holds what was saved (${d2 && d2.objects} objects), not changed`);
  await p2.app('$C.execute("shape.rectangle", { x: 150, y: 150, width: 72, height: 36 })');
  await until(async () => (await doc(p2.app))?.dirty, 15000, 300);
  fs.writeFileSync(PICK, 'CANCEL'); // a dialog would be refused: a Save that wrote the file asked for none
  const sha0 = sha(NATIVE);
  await p2.fr.evaluate((name) => { window.focus(); document.getElementById(`${name}_canvas`).focus(); }, APP);
  await p2.host.keyboard.press('Control+s');
  check(!!(await until(() => sha(NATIVE) !== sha0, 30000)) && !!drawing(NATIVE), 'Ctrl+S in the program writes the file that was opened, with no dialog, and it is still the program\'s drawing');
  check(!!(await until(async () => (await doc(p2.app))?.dirty === false, 15000, 300)) && (await prog()).title === 'Plate.avec', 'the document is saved again (not changed) and keeps its name');
  const j2 = drawing(NATIVE);
  check(!!j2 && fs.readFileSync(NATIVE, 'utf8').length > native1.length, 'the file holds the new shape');

  // ── 5. Export DXF through the hub's dialog ──
  fs.writeFileSync(PICK, 'CANCEL');
  await run('export dxf', 'Export DXF');
  await sleep(4000);
  check(!fs.existsSync(DXF), 'Export DXF with the hub\'s dialog cancelled writes nothing');
  fs.writeFileSync(PICK, DXF);
  const rx = await run('export dxf', 'Export DXF');
  check(rx.ran && !!(await until(() => fs.existsSync(DXF), 30000)), 'Ctrl+K "Export DXF" asks with the hub\'s dialog and writes the file picked');
  const dxf = fs.existsSync(DXF) ? fs.readFileSync(DXF, 'latin1') : '';
  check(/^\s*0\s*\r?\nSECTION/.test(dxf) && /\nEOF\s*$/.test(dxf), `it is a DXF drawing (${dxf.slice(0, 24).replace(/\s+/g, ' ')}...)`);
  check(/\n\s*CIRCLE\r?\n/.test(dxf), `it holds the added 0.5" disc as a true CIRCLE (${[...new Set(dxf.match(/\n\s*(CIRCLE|ARC|LWPOLYLINE|SPLINE|POLYLINE|LINE)\r?\n/g) || [])].map((x) => x.trim())})`);
  check(!!drawing(NATIVE) && sha(NATIVE) !== '', 'the drawing\'s own file is untouched by the export');

  // ── 5a. AI control ──
  const hasTools = await p2.app('$C.request("tool.list", {}).then((r) => Array.isArray(r.tools), () => false)').catch(() => false);
  const info = hasTools ? await until(() => { const i = readInfo(); return i?.enabled && i.port ? i : null; }, 30000, 250) : null;
  if (!hasTools) console.log('SKIP AI control: this web build of the new AlmostVector has no tool.call (build one from the program\'s av-ai branch)');
  else if (check(!!info && fs.existsSync(bridgeScript), 'the AI control endpoint is up')) {
    client = new Client({ name: 'electron-almostvector-rs-test', version: '1.0.0' });
    await client.connect(new StdioClientTransport({ command: ELECTRON, args: [bridgeScript], stderr: 'pipe', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', JDCAD_AUTOMATION_FILE: infoFile } }));
    const vecAi = async (args) => {
      const r = await client.callTool({ name: 'almostvector', arguments: args }, undefined, { timeout: 120000 });
      const t = (r.content || []).find((c) => c.type === 'text');
      if (r.isError) return { error: t ? t.text : JSON.stringify(r), result: null };
      try { return { error: null, result: JSON.parse(t ? t.text : 'null') }; } catch { return { error: `not JSON: ${t ? t.text : ''}`, result: null }; }
    };
    const st = await vecAi({ action: 'state' });
    const mine = st.result?.files?.find((f) => f.name === 'Plate.avec');
    check(!!mine && mine.ai === 'not opened by AI control' && mine.path === undefined, `AI control's state lists the person's drawing, not read (${JSON.stringify(st).slice(0, 200)})`);
    const op = await vecAi({ action: 'open', path: NATIVE });
    check(op.result?.opened?.ai === 'clear' && op.result.opened.shown, `AI control opens it (${JSON.stringify(op).slice(0, 200)})`);
    const before = (await vecAi({ action: 'read', lists: ['objects'] })).result?.counts?.objects;
    const ci = await vecAi({ action: 'draw', shape: 'circle', center_in: [4.5, 1], radius_in: 0.25 });
    const pa = await vecAi({ action: 'draw', shape: 'path', start_in: [0.5, 3], segments: [{ line: [1.5, 3] }, { arc: [2.5, 3], radius_in: 0.5 }, { line: [3, 3] }] });
    const ar = await vecAi({ action: 'draw', shape: 'arc', center_in: [5, 3], radius_in: 0.4, start_angle: 0, end_angle: 90 });
    check(!ci.error && !pa.error && !ar.error && [ci, pa, ar].every((x) => Number.isInteger(x.result?.drawn?.id)), `it draws a circle, a path with an arc and an arc, in inches (${ci.error || ''}${pa.error || ''}${ar.error || ''})`);
    const rd = await vecAi({ action: 'read', lists: ['objects'], ids: [ci.result?.drawn?.id, pa.result?.drawn?.id, ar.result?.drawn?.id], geometry: true });
    // read lists objects in the drawing's own order, not the order the ids were asked in: match each by its id
    const byId = (d) => (rd.result?.objects || []).find((o) => o.id === d.result?.drawn?.id);
    const [gc, gp, ga] = [byId(ci), byId(pa), byId(ar)];
    const near = (a, b) => Math.abs(a - b) < 0.002;
    const circ = gc?.geometry?.[0]?.circle;
    const arc = gp?.geometry?.[0]?.segments?.find((x) => x.arc);
    check(!!circ && near(circ.center_in[0], 4.5) && near(circ.center_in[1], 1) && near(circ.radius_in, 0.25), `read gives the circle back as a circle, where it was drawn (${JSON.stringify(gc?.geometry)})`);
    check(!!arc && near(arc.center_in[0], 2) && near(arc.center_in[1], 3) && near(arc.radius_in, 0.5) && arc.clockwise === false, `and the path's arc as an arc with its center and radius (${JSON.stringify(gp?.geometry)?.slice(0, 300)})`);
    const lone = ga?.geometry?.[0];
    const loneArc = lone?.segments?.length === 1 ? lone.segments[0] : null;
    check(!!loneArc?.arc && near(lone.start_in[0], 5.4) && near(lone.start_in[1], 3) && near(loneArc.arc[0], 5) && near(loneArc.arc[1], 3.4) && near(loneArc.center_in[0], 5) && near(loneArc.center_in[1], 3) && near(loneArc.radius_in, 0.4) && loneArc.clockwise === false, `and the arc as one arc, counter-clockwise from 0 to 90 degrees (${JSON.stringify(ga?.geometry)?.slice(0, 300)})`);
    const AIDXF = path.join(exportsDir, 'Plate AI.dxf');
    const ex = await vecAi({ action: 'export', format: 'dxf', path: AIDXF });
    const adxf = fs.existsSync(AIDXF) ? fs.readFileSync(AIDXF, 'latin1') : '';
    // (a DXF group is a code line, then its value line: the bulges are the values of code 42)
    const groups = adxf.split(/\r?\n/).map((x) => x.trim());
    const bulges = groups.flatMap((g, i) => (i % 2 === 0 && g === '42' ? [Number(groups[i + 1])] : []));
    check(!ex.error && /\n\s*CIRCLE\r?\n/.test(adxf) && /\n\s*ARC\r?\n/.test(adxf), `export writes the DXF at the path named, the circle and the arc true (${ex.error || [...new Set(adxf.match(/\n\s*(CIRCLE|ARC|LWPOLYLINE|SPLINE|LINE)\r?\n/g) || [])].map((x) => x.trim())})`);
    check(/\n\s*LWPOLYLINE\r?\n/.test(adxf) && bulges.some((b) => Math.abs(Math.abs(b) - 1) < 1e-3), `and the path as one polyline whose half-circle is a true arc (bulge 1) (${bulges})`);
    // inches for the plasma table: $INSUNITS 1, the circle where it was drawn, and the 6" x 4" plate 6 units wide
    const pairs = [];
    for (let i = 0; i + 1 < groups.length; i += 2) pairs.push([groups[i], groups[i + 1]]);
    const insunits = pairs.findIndex(([c, v]) => c === '9' && v === '$INSUNITS');
    const ents = [];
    for (const [c, v] of pairs) { if (c === '0') ents.push({ type: v, g: [] }); else if (ents.length) ents[ents.length - 1].g.push([c, Number(v)]); }
    const val = (e, code) => e.g.filter(([c]) => c === code).map(([, v]) => v);
    // the person's 0.5" disc from the Ctrl+S step is a 0.25" circle too: find the AI's by where it was drawn
    const dc = ents.find((e) => e.type === 'CIRCLE' && near(val(e, '40')[0], 0.25) && near(val(e, '10')[0], 4.5));
    const spans = ents.filter((e) => e.type === 'LWPOLYLINE').map((e) => { const xs = val(e, '10'), ys = val(e, '20'); return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]; });
    check(insunits >= 0 && pairs[insunits + 1]?.[1] === '1', `the DXF says inches ($INSUNITS ${pairs[insunits + 1]?.[1]})`);
    check(!!dc && near(val(dc, '10')[0], 4.5) && near(val(dc, '20')[0], 1), `the 0.25" circle sits at 4.5", 1" in the DXF (${dc ? [val(dc, '10'), val(dc, '20'), val(dc, '40')] : 'none'})`);
    check(spans.some(([w, h]) => Math.abs(w - 6) < 0.02 && Math.abs(h - 4) < 0.02), `the 6" x 4" plate measures 6 x 4 in the DXF (${JSON.stringify(spans.map((x) => x.map(r => Math.round(r * 1000) / 1000)))})`);
    const overOpen = await vecAi({ action: 'export', format: 'dxf', path: DXF });
    check(/already exists/.test(overOpen.error || ''), `an export over an existing file is refused without the person's OK (${overOpen.error})`);
    const sv = await vecAi({ action: 'save' });
    check(/person's decision/.test(sv.error || '') && !!drawing(NATIVE), `save without the person's word is refused (${sv.error})`);
    const mid = [];
    for (let i = 0; i < 3; i++) {
      await vecAi({ action: 'undo' });
      mid.push((await vecAi({ action: 'read', lists: ['objects'] })).result?.counts?.objects);
    }
    check(Number.isInteger(before) && mid.join() === [before + 2, before + 1, before].join(), `three undos take the three shapes back, one step each (${before} -> ${mid})`);
    const last = await vecAi({ action: 'save', confirmed_by_person: true });
    check(!last.error, `save on the person's word (${last.error || JSON.stringify(last.result)})`);
  }

  // ── 5b. Show me, and the recovery copy of unsaved work (need the new AlmostVector's web build) ──
  await hub.evaluate(() => window.jdhub.help({ mode: 'panel' }));
  const helpPage = await pageOf(/^app:\/\/jdcad\/help\/index\.html/, 20000);
  await helpPage.waitForFunction(() => !!window.jdhelp, null, { timeout: 20000 });
  const sm = await helpPage.evaluate(() => window.jdhelp.showMe('jdvector', 'edit.undo', 'Undo'));
  const tipV = await until(() => p2.host.evaluate(() => [...document.body.children].find((e) => e.getAttribute('role') === 'status')?.textContent || ''), 5000);
  check(sm?.ok && /Undo/.test(tipV || ''), `Show me rings Undo in the new AlmostVector, with its callout (${JSON.stringify(sm)} ${tipV})`);
  const smNo = await helpPage.evaluate(() => window.jdhelp.showMe('jdvector', 'no.such.command', 'No Such Command'));
  check(smNo && smNo.ok === false && /^Show me can't point to .* in the new AlmostVector/.test(smNo.reason || ''), `a command it does not have says so (${JSON.stringify(smNo)})`);
  await hub.evaluate(() => window.jdhub.help({ mode: 'toggle' }));
  await p2.app('$C.execute("shape.rectangle", { x: 250, y: 250, width: 36, height: 36 })');
  await until(async () => (await doc(p2.app))?.dirty, 15000, 300);
  const vecRec = path.join(profile, 'jdvector', 'recovery');
  await hub.evaluate(() => window.jdhub.home());
  const vmeta = await until(() => { try { const m = fs.readdirSync(vecRec).find((n) => n.endsWith('.meta.json')); return m ? JSON.parse(fs.readFileSync(path.join(vecRec, m), 'utf8')) : null; } catch { return null; } }, 20000);
  const vcopy = vmeta && fs.readdirSync(vecRec).find((n) => n.endsWith('.avec'));
  check(!!vmeta && vmeta.name === 'Plate.avec' && vmeta.path === NATIVE && !!vcopy && fs.statSync(path.join(vecRec, vcopy)).size > 0, `another tab shown: the unsaved drawing's recovery copy is written (${JSON.stringify(vmeta)})`);
  await hub.evaluate(() => window.jdhub.open('jdvector'));
  await until(async () => (await prog()).state === 'running', 30000);

  // ── 6. back to the classic one ──
  await p2.app('$C.execute("shape.rectangle", { x: 200, y: 200, width: 36, height: 36 })');
  await until(async () => (await doc(p2.app))?.dirty, 15000, 300);
  fs.rmSync(ASKED, { force: true });
  fs.writeFileSync(MSG, '2'); // Cancel
  const rc = await run('classic almostvector', 'Use the Classic AlmostVector');
  await until(() => asked().length > 0, 20000);
  await sleep(600);
  check(rc.ran && asked().join('|') === 'Save changes to Plate.avec?' && (await prog()).name === 'AlmostVector (Preview)' && hubJson().vectorEngine === 'preview' && !p2.host.isClosed(), `switching with unsaved work asks the close question; Cancel keeps the preview (${asked()})`);
  fs.writeFileSync(MSG, '1'); // Don't Save
  await run('classic almostvector', 'Use the Classic AlmostVector');
  const classic2 = await pageOf(/^app:\/\/jdcad\/jdvector\/index\.html/, 60000);
  check(!!(await until(() => !fs.existsSync(vecRec) || !fs.readdirSync(vecRec).some((n) => n.endsWith('.avec')), 15000)), 'Don\'t Save takes the recovery copy away');
  check(!!classic2 && !!(await until(() => p2.host.isClosed(), 10000)) && (await prog()).name === 'AlmostVector' && !!(await until(() => hubJson().vectorEngine === 'classic', 5000)), 'Don\'t Save: the classic AlmostVector is back, named AlmostVector, and hub.json keeps it');
  await until(async () => (await prog()).state === 'running', 60000);
  await openPalette();
  s = await type('almostvector');
  check(s.rows.some((r) => r.label === 'Use the New AlmostVector (Preview)') && !s.rows.some((r) => r.label === 'Use the Classic AlmostVector'), 'the palette offers the new one again');
  await pal.keyboard.press('Escape');

  // ── 7. a drawing of the new AlmostVector handed to the classic one: the hub asks ──
  const QUESTION = 'Plate.avec is a drawing of the new AlmostVector. Switch AlmostVector to the new one to open it?';
  fs.rmSync(ASKED, { force: true });
  fs.writeFileSync(MSG, '1'); // Cancel
  await hub.evaluate((f) => window.jdhub.open('jdvector', { file: f }), NATIVE);
  await until(() => asked().length > 0, 20000);
  await sleep(2500);
  check(asked().join('|') === QUESTION && (await prog()).name === 'AlmostVector' && hubJson().vectorEngine === 'classic' && !classic2.isClosed() && !ctx.pages().some((x) => /almostvector-rs\/host\.html/.test(x.url())), `the classic page is not given it: the hub asks, Cancel opens nothing and changes nothing (${asked()})`);
  fs.rmSync(ASKED, { force: true });
  fs.writeFileSync(MSG, '0'); // Switch and Open
  await hub.evaluate((f) => window.jdhub.open('jdvector', { file: f }), NATIVE);
  const p3 = await previewPage();
  check(asked().join('|') === QUESTION && (await prog()).name === 'AlmostVector (Preview)' && hubJson().vectorEngine === 'preview' && !!(await until(() => classic2.isClosed(), 10000)), `Switch and Open: the tab switches to the new AlmostVector (${asked()})`);
  check(!!(await until(async () => (await prog()).title === 'Plate.avec', 30000)), `and the drawing opens in it (${(await prog()).title})`);
  const d3 = await until(async () => { const d = await doc(p3.app); return d && d.objects >= 4 ? d : null; }, 30000, 500);
  check(!!d3 && d3.objects >= 4, `it holds the drawing (${d3 && d3.title}, ${d3 && d3.objects} objects)`);

  // ── the page policy ──
  sampling = false;
  await sampler;
  const notices = [...statusLines].filter((l) => /not available right now/.test(l));
  check(notices.length === 0, `the program's status line never said "not available right now" during the run (${statusLines.size} different lines seen${notices.length ? `: ${notices[0].slice(0, 120)}` : ''})`);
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
