// The new AlmostTakeoff (Rust, WebAssembly) as a preview in the AlmostTakeoff tab, through real Electron (throw-away profile, the
// made-up sample set):
//   1. with the classic AlmostTakeoff as this run's default (JDCAD_ENGINE_DEFAULT=classic), Ctrl+K over it offers "Use the New
//      AlmostTakeoff (Preview)" and not the other way round; the pick opens AlmostTakeoff again on the new engine (hub.json keeps the
//      choice, takeoffChosen); the tab says "(Preview)"; the program itself fills the tab (elementFromPoint)
//   2. the sample set opened from Home's recent row route (the hub hands its path over): the host page reads it through the hub, the
//      program reads it and lists it; it is on AlmostTakeoff's recent list; the program's own Open asks the hub's Open dialog
//   3. a row accepted: the review file "<set>.review.json" is written beside the set with the row accepted; closing the tab asks
//      nothing; opened again, the answer is read back from that file
//   4. Export CSV (Ctrl+K, and the program's own export) goes through the hub's Save box: cancelled writes nothing, picked writes
//      the takeoff list
//   5. AI control (the MCP tool almosttakeoff through the hub's own bridge): state, to_check, accept, save beside the set, export to
//      a path (never over a file)
//   6. switching back and forth: Use the Classic AlmostTakeoff brings the classic page back (hub.json keeps it); the new one again
//   (round 7) the row in 3. is accepted by a real click on the program's Accept button (the review records the person's answer,
//   not AI's); Help's Show me rings a button of the program; two sets of one name from two folders keep their own review files;
//   OCR in the hub: a made-up sheet whose notes are drawn as strokes is read by the hub's Tesseract (this machine's, when
//   `tesseract` is on the PATH: else that check says SKIP) and the set's notes say so
//   (round 8) Send to AlmostCAM from the program's own button, as the classic sends it: a stand-in AlmostCAM (JDuctCAM) started
//   from its folder saves the job; AI control's send to almostcam too; a made-up building model (IFC) opens in the new one (no
//   fallback to the classic): its levels in a tab of its own, a level sent to AlmostCAD TAKEOFF and to AlmostCAM by the program's
//   buttons, its CSV through the hub's Save box
//   (round 11) Ask AI and AI Fill through the hub's own Local AI channel to a stand-in LM Studio (its port in AlmostTakeoff's
//   settings, as the classic's test has it): the program's question (a picture of the row outlined, the strict schema as the
//   tool `answer`), Use This Answer putting its values in the row as AI's (kept beside the set with the row's thread), AI Fill
//   asking every row still to check on the sheet; F1 over the program's Next to Check opens its page, over the sheet the REVIEW
//   area; Ctrl+W closes the set shown
//   The Save and Open dialogs are answered by the run's own stubs (JDCAD_SAVE_PICK_FILE, JDCAD_OPEN_PICK_FILE).
//   needs the new AlmostTakeoff's web build in dist/:  TKRS_WEB_DIR=<its trunk dist> node build.mjs   then
//   JDCAD_ENGINE_DEFAULT=classic xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-almosttakeoff-rs.mjs   (without it: SKIP)
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { strokeSheetPdf } from './fixtures/stroke-sheet.mjs';
import { model as madeUpIfc } from '../test/fixtures/ifc-made-up.mjs';
import net from 'node:net';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP_DIR = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
// JDCAD_SHOTS=<folder>: whole-window pictures of the preview with the set open, for a look by eye
const SHOTS = process.env.JDCAD_SHOTS ? path.resolve(process.env.JDCAD_SHOTS) : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 150) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };

if (!process.env.JDCAD_APP_PATH && !fs.existsSync(path.join(ROOT, 'dist', 'almosttakeoff-rs', 'host.html'))) {
  console.log('SKIP the new AlmostTakeoff is not in dist/ (TKRS_WEB_DIR=<its trunk dist> node build.mjs)');
  process.exit(0);
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-atkrs-'));
const profile = path.join(work, 'profile');
fs.mkdirSync(profile);
const files = path.join(work, 'files');
fs.mkdirSync(files);
const SET = path.join(files, 'Sample Set.pdf'); // the made-up sample set
fs.copyFileSync(path.join(ROOT, 'test', 'fixtures', 'jdtakeoff', 'sample-set.pdf'), SET);
const REVIEW = `${SET}.review.json`;
const CSV = path.join(files, 'Sample Set takeoff.csv');
const PICK = path.join(work, 'save-pick.txt'); // what the next Save dialog answers (a path, or CANCEL)
const OPEN = path.join(work, 'open-pick.txt'); // what the next Open dialog answers
const MSG = path.join(work, 'message-pick.txt');
const ASKED = `${MSG}.asked`;
fs.writeFileSync(PICK, 'CANCEL');
fs.writeFileSync(OPEN, 'CANCEL');
fs.writeFileSync(MSG, '1');
// a stand-in AlmostCAM (JDuctCAM) where the hub knows to start it from
const freePort = () => new Promise((resolve) => { const sv = net.createServer(); sv.listen(0, '127.0.0.1', () => { const p = sv.address().port; sv.close(() => resolve(p)); }); });
const answers = async (port) => { try { return (await fetch(`http://127.0.0.1:${port}/api/options`)).ok; } catch { return false; } };
const JD_PORT = await freePort();
// a stand-in LM Studio (round 11): its models (an embedding model the program leaves out, a picture reader), and an answer that
// fills every value the question's schema asks for with a made-up value of its kind
const lmAsked = [];
const lm = http.createServer((req, res) => {
  let data = '';
  req.on('data', (c) => { data += c; });
  req.on('end', () => {
    const body = data ? JSON.parse(data) : null;
    let out;
    if (req.url === '/v1/models') out = { data: [{ id: 'text-embedding-made-up' }, { id: 'qwen/qwen3-vl-8b' }] };
    else if (req.url === '/api/v1/models') out = { models: [{ type: 'llm', key: 'qwen/qwen3-vl-8b', loaded_instances: [{ id: 'qwen/qwen3-vl-8b' }] }, { type: 'embedding', key: 'text-embedding-made-up', loaded_instances: [{ id: 'text-embedding-made-up' }] }] };
    else {
      lmAsked.push(body);
      const keys = Object.keys(body?.tools?.[0]?.function?.parameters?.properties?.values?.properties || {});
      const made = (k) => (/size/i.test(k) ? '12x10' : /cfm/i.test(k) ? '250' : /sys/i.test(k) ? 'supply' : 'MADE UP');
      out = { model: body?.model, choices: [{ message: { content: JSON.stringify({ values: Object.fromEntries(keys.map((k) => [k, made(k)])), sure: true, note: 'made up' }) } }] };
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(out));
  });
});
await new Promise((r) => lm.listen(0, '127.0.0.1', r));
const LM_PORT = lm.address().port;
const mockDir = path.join(work, 'JDuctCAM-test');
fs.mkdirSync(mockDir);
fs.copyFileSync(path.join(ROOT, 'e2e/fixtures/mock-jductcam/ductcam_ui.py'), path.join(mockDir, 'ductcam_ui.py'));
const savedJobs = () => { try { return fs.readdirSync(path.join(mockDir, 'saved')); } catch { return []; } };
// a made-up building model (test/fixtures/ifc-made-up.mjs: an air handler, a main, a tee, a VAV box, a diffuser, a return)
const MODEL = path.join(files, 'Made-up Office.ifc');
fs.writeFileSync(MODEL, madeUpIfc());
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark', jductcamPort: JD_PORT }));
fs.writeFileSync(path.join(profile, 'hub.json'), JSON.stringify({ showHome: true, jductcamFolder: mockDir }));
fs.mkdirSync(path.join(profile, 'jdtakeoff'), { recursive: true });
fs.writeFileSync(path.join(profile, 'jdtakeoff', 'prefs.json'), JSON.stringify({ aiPort: LM_PORT }));
const asked = () => { try { return fs.readFileSync(ASKED, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const review = () => { try { return JSON.parse(fs.readFileSync(REVIEW, 'utf8')); } catch { return null; } };
const infoFile = path.join(profile, 'automation.json');
const bridgeScript = path.join(profile, 'mcp', 'jdcad-mcp.cjs');
const readInfo = () => { try { return JSON.parse(fs.readFileSync(infoFile, 'utf8')); } catch { return null; } };
let client = null;

const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP_DIR], {
  env: { ...process.env, JDCAD_ENGINE_DEFAULT: process.env.JDCAD_ENGINE_DEFAULT || 'classic', JDCAD_USER_DATA: profile, JDCAD_SAVE_PICK_FILE: PICK, JDCAD_OPEN_PICK_FILE: OPEN, JDCAD_MESSAGE_PICK_FILE: MSG, JDCAD_DOCUMENTS_DIR: path.join(profile, 'Documents'), HOME: work, XDG_CONFIG_HOME: path.join(profile, 'xdg') },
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
    p.on('console', (m) => { if (process.env.AT_DEBUG) console.log('  [log]', m.type(), m.text().slice(0, 200)); if (m.type() === 'error') errors.push(`[${p.url().slice(0, 50)}] ${m.text().slice(0, 300)}`); });
    p.on('pageerror', (e) => errors.push(`[pageerror ${p.url().slice(0, 50)}] ${String(e.message).slice(0, 300)}`));
  };
  ctx.pages().forEach(watch);
  ctx.on('page', watch);
  const pageOf = async (re, ms = 60000) => until(() => ctx.pages().find((x) => re.test(x.url()) && !x.isClosed()) || null, ms);
  const hub = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  const state = () => hub.evaluate(() => window.jdhub.state());
  await until(async () => !(await state()).loading, 90000);
  const prog = async () => (await state()).programs.find((p) => p.id === 'takeoff');
  const hubJson = () => { try { return JSON.parse(fs.readFileSync(path.join(profile, 'hub.json'), 'utf8')); } catch { return {}; } };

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
  const run = async (query, label) => {
    await openPalette();
    const s = await type(query);
    if (s.rows[0]?.label !== label) { await pal.keyboard.press('Escape'); return { s, ran: false }; }
    await pal.keyboard.press('Enter');
    await until(async () => !(await state()).palette, 10000);
    return { s, ran: true };
  };
  /** A call of the program's control channel in its frame (a Shift key-up keeps its frames coming, as the host page does). */
  const appCall = (frame) => (method, params) => frame.evaluate(async ([m, p]) => {
    const c = document.getElementById('almosttakeoff');
    const t = setInterval(() => c.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', bubbles: true })), 100);
    try { return await window.almosttakeoff.request(m, p); } finally { clearInterval(t); }
  }, [method, params]);
  /** The preview's host page and its program's frame, once the tab runs. */
  const previewPage = async () => {
    const host = await pageOf(/^app:\/\/jdcad\/almosttakeoff-rs\/host\.html/, 60000);
    await until(async () => (await prog()).state === 'running', 90000);
    const fr = await until(() => host.frames().find((f) => /almosttakeoff-rs\/index\.html/.test(f.url())), 20000);
    const onTop = await host.evaluate(() => { const at = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return at ? at.id || at.tagName : null; });
    check(onTop === 'app', `the program itself fills the tab: nothing of the host page is over it (${onTop})`);
    return { host, fr, app: appCall(fr) };
  };
  /** Waits until the program has read what it was handed: -> its state. */
  const readDone = (app, name, ms = 90000) => until(async () => { const st = await app('state', {}).catch(() => null); return st && !st.reading && (st.sets || []).some((s) => s.name === name) ? st : null; }, ms, 400);
  /** A real click on a button of the program (where it drew it: ui.find), through the host page's mouse. -> its place or null */
  const clickButton = async (pg, name, row) => {
    const found = await pg.app('ui.find', row ? { name, row } : { name });
    const w = found && found.widgets && found.widgets[0];
    if (!w || !w.enabled) return null;
    const ui = await pg.app('ui.inspect', {});
    const box = await pg.host.evaluate(() => { const r = document.getElementById('app').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width }; });
    const k = box.w / ui.window[0];
    const [x, y, ww, hh] = w.rect;
    await pg.host.mouse.click(box.x + (x + ww / 2) * k, box.y + (y + hh / 2) * k);
    return w;
  };

  // ── 1. the classic AlmostTakeoff is this run's default; the palette offers the new one ──
  await hub.evaluate(() => window.jdhub.open('takeoff'));
  const classic = await pageOf(/^app:\/\/jdcad\/jdtakeoff\/index\.html/);
  check(!!classic && (await prog()).name === 'AlmostTakeoff', 'AlmostTakeoff opens the classic page (this run\'s default), named AlmostTakeoff');
  await until(async () => (await prog()).state === 'running', 60000);
  await openPalette();
  let s = await type('almosttakeoff');
  check(s.rows.some((r) => r.label === 'Use the New AlmostTakeoff (Preview)' && r.enabled) && !s.rows.some((r) => r.label === 'Use the Classic AlmostTakeoff'), `over the classic one only the new one is offered (${s.rows.slice(0, 4).map((r) => r.label)})`);
  await pal.keyboard.press('Escape');
  const sw = await run('new almosttakeoff', 'Use the New AlmostTakeoff (Preview)');
  check(sw.ran, 'Enter on "Use the New AlmostTakeoff (Preview)"');
  const p1 = await previewPage();
  check(!!(await until(() => classic.isClosed(), 10000)), 'the classic page went and AlmostTakeoff opened again on the host page of the new one');
  check(!!(await until(() => hubJson().takeoffEngine === 'preview' && hubJson().takeoffChosen === true, 5000)), `hub.json keeps the choice (${hubJson().takeoffEngine}, chosen ${hubJson().takeoffChosen})`);
  check((await prog()).name === 'AlmostTakeoff (Preview)', `the tab says AlmostTakeoff (Preview) (${(await prog()).name})`);
  check(!!p1.fr && /host=parent/.test(p1.fr.url()) && /control/.test(p1.fr.url()), `the new AlmostTakeoff runs in the iframe of the host page with its control channel (${p1.fr && p1.fr.url()})`);

  // ── 2. a set handed over by the hub (Home's recent rows, Ctrl+K's recent files, a folder's row) ──
  await hub.evaluate((f) => window.jdhub.open('takeoff', { file: f }), SET);
  const st1 = await readDone(p1.app, 'Sample Set.pdf');
  const set1 = st1 && st1.sets.find((x) => x.name === 'Sample Set.pdf');
  check(!!set1 && set1.sheets === 3 && set1.to_check >= 1 && !set1.dirty, `the set is read in the program: its sheets, its rows to check, nothing changed (${JSON.stringify(set1)})`);
  check(!!(await until(async () => (await prog()).title === 'Sample Set.pdf', 15000)), `the tab's title is the set's name (${(await prog()).title})`);
  check(!!(await until(() => hub.evaluate(async () => ((await window.jdhub.recent('takeoff')) || []).some((r) => r.name === 'Sample Set.pdf')), 15000)), 'the set is on AlmostTakeoff\'s recent list (Home lists it)');
  check(!fs.existsSync(REVIEW), 'nothing is written beside the set while nothing changed');
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await sleep(2500); execFileSync('import', ['-window', 'root', path.join(SHOTS, 'almosttakeoff-preview-open.png')]); }
  // the program's own Open: it asks the host (almosttakeoff:pick), which asks the hub's Open Drawing Set dialog
  fs.writeFileSync(OPEN, SET);
  await p1.fr.evaluate(() => parent.postMessage({ type: 'almosttakeoff:pick' }, location.origin));
  // (the set picked again is read again in place of the first: wait for it, a new id, not the state before the pick)
  const st1b = await until(async () => { const st = await p1.app('state', {}).catch(() => null); return st && !st.reading && st.sets.length === 1 && st.sets[0].id !== set1.id ? st : null; }, 90000, 400);
  check(!!st1b && st1b.sets.length === 1, `the program's Open goes through the hub's dialog; the same set picked again replaces it (${st1b && st1b.sets.length} open)`);
  fs.writeFileSync(OPEN, 'CANCEL');

  // ── 3. a row accepted: its answer beside the set at once, and read back ──
  const tc = await p1.app('tool.call', { name: 'to_check', args: {} });
  const row = tc.to_check && tc.to_check[0];
  // the person's own click on the row's Accept button in the program (where it drew it)
  const clicked = row ? await clickButton(p1, 'Accept', row.id) : null;
  check(!!clicked, `the row's Accept button is on screen and pressed (${row && row.id}: ${JSON.stringify(clicked)})`);
  const rv = await until(() => { const r = review(); return r && r.items && r.items[row.id] && r.items[row.id].s === 'accepted' ? r : null; }, 20000, 300);
  check(!!rv, `the review file is written beside the set at once, with the row accepted (${REVIEW})`);
  const mine = rv && rv.items[row.id];
  check(!!mine && !mine.ai && !mine.by, `it is the person's answer, not AI's (${JSON.stringify(mine)})`);
  check(!!(await until(async () => { const st = await p1.app('state', {}); return st.dirty === false; }, 10000, 300)), 'the program has nothing left unsaved');
  fs.rmSync(ASKED, { force: true });
  await hub.evaluate(() => window.jdhub.close('takeoff'));
  check(!!(await until(async () => !(await state()).tabs.includes('takeoff'), 20000)) && asked().length === 0, `the tab closes and asks nothing: the answers are on disk (${asked()})`);
  await hub.evaluate((f) => window.jdhub.open('takeoff', { file: f }), SET);
  const p2 = await previewPage();
  const st2 = await readDone(p2.app, 'Sample Set.pdf');
  const back = st2 ? await p2.app('tool.call', { name: 'row', args: { id: row.id } }).catch((e) => ({ error: String(e) })) : null;
  check(!!back && JSON.stringify(back).includes('accepted') && st2.sets[0].to_check === set1.to_check - 1, `opened again, the answer is read back from the file beside the set (${JSON.stringify(back).slice(0, 160)})`);
  if (SHOTS) {
    await p2.app('execute', { command: 'view.sheet', params: { sheet: 'M-101' } });
    await sleep(3500);
    execFileSync('import', ['-window', 'root', path.join(SHOTS, 'almosttakeoff-preview-plan.png')]);
  }

  // ── Help's Show me in the new AlmostTakeoff ──
  await hub.evaluate(() => window.jdhub.help({ mode: 'panel' }));
  const helpPage = await pageOf(/^app:\/\/jdcad\/help\/index\.html/, 20000);
  await helpPage.waitForFunction(() => !!window.jdhelp, null, { timeout: 20000 });
  const sm = await helpPage.evaluate(() => window.jdhelp.showMe('takeoff', 'export.csv', 'Export CSV'));
  const tip = await until(() => p2.host.evaluate(() => [...document.body.children].find((e) => e.getAttribute('role') === 'status')?.textContent || ''), 5000);
  check(sm?.ok && /Export CSV/.test(tip || ''), `Show me rings Export CSV in the new AlmostTakeoff, with its callout (${JSON.stringify(sm)} ${tip})`);
  const smNo = await helpPage.evaluate(() => window.jdhelp.showMe('takeoff', 'no.such.command', 'No Such Command'));
  check(smNo && smNo.ok === false && /^Show me can't point to No Such Command in the new AlmostTakeoff/.test(smNo.reason || '') && !/no\.such\.command/.test(smNo.reason || ''), `a command it does not have says so, by its name, never its id (${JSON.stringify(smNo)})`);
  // a row's own button (round 9): Help's Edit… page lights Fix on the row being looked at, its list scrolled to it
  await p2.app('execute', { command: 'review.show', params: { row: row.id } });
  const rowCmds = await p2.app('commands', {});
  const editCmd = (rowCmds.commands || []).find((c) => c.id === 'review.edit');
  check(editCmd?.row === row.id && editCmd.label === 'Fix…' && editCmd.keys === 'F2', `the row commands name the row they act on (${JSON.stringify(editCmd)})`);
  await sleep(600);
  const smFix = await helpPage.evaluate(() => window.jdhelp.showMe('takeoff', 'edit', 'Edit…'));
  const tipFix = await until(() => p2.host.evaluate(() => { const t = [...document.body.children].find((e) => e.getAttribute('role') === 'status')?.textContent || ''; return /Fix/.test(t) ? t : ''; }), 5000);
  check(smFix?.ok && /Fix/.test(tipFix || ''), `Show me for Help's Edit… rings the picked row's Fix (${JSON.stringify(smFix)} ${tipFix})`);
  const smNext = await helpPage.evaluate(() => window.jdhelp.showMe('takeoff', 'next', 'Next to Check'));
  check(smNext?.ok === true, `Show me for Next to Check rings the toolbar's (${JSON.stringify(smNext)})`);
  // (round 10) the classic's Read a Duct Plan, Compare and Export Layouts: their buttons in the new one
  for (const [id, label] of [['plan', 'Read a Duct Plan…'], ['compare', 'Compare With Earlier Set…'], ['csv-layouts', 'Export Layouts…']]) {
    const sm = await helpPage.evaluate(([i, l]) => window.jdhelp.showMe('takeoff', i, l), [id, label]);
    check(sm?.ok === true, `Show me for ${label} rings the toolbar's (${JSON.stringify(sm)})`);
  }
  await hub.evaluate(() => window.jdhub.help({ mode: 'toggle' }));
  await p2.app('execute', { command: 'view.sheet', params: { sheet: 'M-101' } });
  await sleep(400);
  const cadBtn = await p2.app('ui.find', { name: 'Send to AlmostCAD' });
  check(cadBtn.widgets?.length === 1 && cadBtn.widgets[0].enabled === true, `the program shows Send to AlmostCAD in the hub, on a sheet with a plan (${JSON.stringify(cadBtn)})`);

  // ── Send to AlmostCAM from the program's own button, as the classic sends it ──
  await p2.host.evaluate(() => {
    window.__toasts = [];
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) for (const t of [n, ...n.querySelectorAll('.jp-toast')]) if (t.classList?.contains('jp-toast')) window.__toasts.push(t.textContent); })
      .observe(document.body, { childList: true, subtree: true });
  });
  const toastLike = (re, ms = 30000) => until(() => p2.host.evaluate((src) => window.__toasts.find((t) => new RegExp(src).test(t)) || null, re.source), ms);
  await p2.app('execute', { command: 'view.sheet', params: { sheet: 'M-101' } });
  await sleep(800);
  const sendBtn = await clickButton(p2, 'Send to AlmostCAM');
  check(!!sendBtn, `the program shows Send to AlmostCAM in the hub and it is pressed (${JSON.stringify(sendBtn)})`);
  const camSaved = await until(() => savedJobs().find((f) => /M-101/.test(f)) || null, 90000, 300);
  check(camSaved === 'Sample Set M-101 HVAC - FLOOR PLAN.json', `AlmostCAM (the stand-in) saved the job under the classic's name (${camSaved})`);
  check(await answers(JD_PORT), 'AlmostCAM was started for it');
  const camJob = camSaved ? JSON.parse(fs.readFileSync(path.join(mockDir, 'saved', camSaved), 'utf8')) : null;
  check(camJob?.engine?.items?.length > 10 && camJob.engine.items.every((it) => it.type), `the job's fitting items, as the classic makes them (${camJob?.engine?.items?.length})`);
  const camToast = await toastLike(/Sent to AlmostCAM as job/);
  check(!!camToast && /pieces read/.test(camToast), `the hub says so in the classic's words (${camToast})`);
  // (AlmostCAM's tab came up with the job: AlmostTakeoff's again, for what follows)
  await hub.evaluate(() => window.jdhub.open('takeoff'));
  await until(async () => (await state()).active === 'takeoff', 15000);
  await sleep(800);
  const noCut = await p2.app('almostcam_parts', { sheet: 'M-999' }).catch((e) => ({ refused: String(e.message || e) }));
  check(/No sheet M-999|M-999/.test(JSON.stringify(noCut)), `a sheet the set has not is refused (${JSON.stringify(noCut).slice(0, 120)})`);

  // ── 4. Export CSV through the hub's Save box ──
  fs.writeFileSync(PICK, 'CANCEL');
  const e1 = await run('export csv', 'Export CSV');
  await sleep(2500);
  check(e1.ran && !fs.existsSync(CSV), `Ctrl+K "Export CSV" with the hub's dialog cancelled writes nothing (${e1.s.rows.slice(0, 3).map((r) => r.label)})`);
  fs.writeFileSync(PICK, CSV);
  await run('export csv', 'Export CSV');
  const csv = await until(() => (fs.existsSync(CSV) ? fs.readFileSync(CSV, 'utf8') : ''), 20000);
  check(!!csv && csv.charCodeAt(0) === 0xfeff && /VAV-1/.test(csv), `picked: the takeoff list is written there (${(csv || '').slice(1, 60).replace(/\s+/g, ' ')}...)`);
  // the program's own export buttons hand the file to the host (almosttakeoff:save): the hub's Save box again
  const CSV2 = path.join(files, 'From the button.csv');
  fs.writeFileSync(PICK, CSV2);
  await p2.fr.evaluate(() => { const b = new TextEncoder().encode('﻿Tag\r\nVAV-1\r\n'); parent.postMessage({ type: 'almosttakeoff:save', name: 'Sample Set takeoff.csv', bytes: b.buffer, saveAs: true }, location.origin, [b.buffer]); });
  check(!!(await until(() => fs.existsSync(CSV2), 15000)), 'an export the program hands over goes through the hub\'s Save box');

  // (round 10) Compare With Earlier Set through the hub's Open dialog: the set itself as its own earlier set changed nothing
  fs.writeFileSync(OPEN, SET);
  const cmp = await run('compare with earlier set', 'Compare With Earlier Set');
  const cmpToast = await toastLike(/Nothing changed since Sample Set\.pdf/, 60000);
  check(cmp.ran && !!cmpToast, `Ctrl+K "Compare With Earlier Set" reads the set picked in the hub's dialog and says what changed (${cmpToast})`);
  const cmpState = await p2.app('commands', {});
  check((cmpState.commands || []).some((c) => c.id === 'plan.read' && c.label === 'Read a Duct Plan…' && c.enabled), 'Read a Duct Plan is a Ctrl+K row of the new one');

  // ── 5. AI control through the hub's own bridge ──
  const info = await until(() => { const i = readInfo(); return i?.enabled && i.port ? i : null; }, 30000, 250);
  if (check(!!info && fs.existsSync(bridgeScript), 'the AI control endpoint is up')) {
    client = new Client({ name: 'electron-almosttakeoff-rs-test', version: '1.0.0' });
    await client.connect(new StdioClientTransport({ command: ELECTRON, args: [bridgeScript], stderr: 'pipe', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', JDCAD_AUTOMATION_FILE: infoFile } }));
    const tk = async (args) => {
      const r = await client.callTool({ name: 'almosttakeoff', arguments: args }, undefined, { timeout: 120000 });
      const t = (r.content || []).find((c) => c.type === 'text');
      if (r.isError) return { error: t ? t.text : JSON.stringify(r), result: null };
      try { return { error: null, result: JSON.parse(t ? t.text : 'null') }; } catch { return { error: `not JSON: ${t ? t.text : ''}`, result: null }; }
    };
    const a0 = await tk({ action: 'state' });
    check(!a0.error && JSON.stringify(a0.result).includes('Sample Set.pdf'), `state lists the open set (${JSON.stringify(a0).slice(0, 200)})`);
    const again = await tk({ action: 'open', path: SET });
    check(again.result?.state === 'open', `open of the set already open brings it forward, it is not read again (${JSON.stringify(again).slice(0, 160)})`);
    const lists = await tk({ action: 'lists' });
    const sched = (lists.result?.lists || []).find((l) => /^s\d/.test(l.id));
    const rows = sched ? await tk({ action: 'rows', list: sched.id }) : null;
    const pick = rows?.result?.rows?.find((r) => r.status !== 'accepted');
    const ac = pick ? await tk({ action: 'accept', ids: [pick.id], read: rows.result.read }) : null;
    check(!!ac && !ac.error && ac.result.accepted === 1, `AI control accepts a schedule row (${pick && pick.id}: ${JSON.stringify(ac).slice(0, 160)})`);
    const sv = await tk({ action: 'save' });
    check(!sv.error && sv.result.saved === true && !!(await until(() => review()?.items?.[pick.id], 10000)), `save: the review beside the set holds AI control's answer (${JSON.stringify(sv).slice(0, 160)})`);
    const AICSV = path.join(files, 'AI takeoff.csv');
    const ex = await tk({ action: 'export', format: 'csv', path: AICSV });
    check(!ex.error && fs.existsSync(AICSV) && /VAV-1/.test(fs.readFileSync(AICSV, 'utf8')), `export writes the CSV at the path named (${ex.error || ''})`);
    const over = await tk({ action: 'export', format: 'csv', path: AICSV });
    check(/already exists/.test(over.error || ''), `an export over an existing file is refused (${over.error})`);
    const cam = await tk({ action: 'send', to: 'almostcam', sheet: 'M-101' });
    check(!cam.error && cam.result?.sent === 'almostcam' && cam.result.pieces > 10, `AI control sends the sheet to AlmostCAM (${JSON.stringify(cam).slice(0, 200)})`);
    check(!!(await until(() => savedJobs().includes('Sample Set M-101 HVAC - FLOOR PLAN 2.json'), 60000, 300)), `saved again under a new name, nothing written over (${savedJobs()})`);
    const camNo = await tk({ action: 'send', to: 'almostcam', sheet: 'M-001' });
    check(!!camNo.error && !/^undefined/.test(camNo.error), `a sheet with no duct run is refused in words (${camNo.error})`);
  }

  // ── two sets of one name from two folders: each keeps its own review file ──
  const OTHER = path.join(files, 'Other job', 'Sample Set.pdf');
  fs.mkdirSync(path.dirname(OTHER));
  fs.copyFileSync(SET, OTHER);
  await hub.evaluate((f) => window.jdhub.open('takeoff', { file: f }), OTHER);
  const two = await until(async () => { const st = await p2.app('state', {}).catch(() => null); return st && !st.reading && st.sets.length === 2 ? st : null; }, 90000, 400);
  check(!!two && two.sets.map((x) => x.path).sort().join('|') === [OTHER, SET].sort().join('|'), `both sets are open, each its own (${two && two.sets.map((x) => x.path)})`);
  const before = fs.readFileSync(REVIEW, 'utf8');
  const tc2 = await p2.app('tool.call', { name: 'to_check', args: {} });
  const row2 = tc2.to_check && tc2.to_check[0];
  if (row2) await clickButton(p2, 'Accept', row2.id);
  const otherReview = await until(() => { try { const r = JSON.parse(fs.readFileSync(`${OTHER}.review.json`, 'utf8')); return r.items?.[row2.id]?.s === 'accepted' ? r : null; } catch { return null; } }, 20000, 300);
  check(!!otherReview && fs.readFileSync(REVIEW, 'utf8') === before, 'the answer in the second one is kept beside it, and the first one\'s file is untouched');

  // ── OCR in the hub ──
  const STROKES = path.join(files, 'Stroke Notes.pdf');
  fs.writeFileSync(STROKES, strokeSheetPdf());
  let tess = '';
  try { tess = execFileSync('sh', ['-c', 'command -v tesseract'], { encoding: 'utf8' }).trim(); } catch { /* none */ }
  await hub.evaluate((f) => window.jdhub.open('takeoff', { file: f }), STROKES);
  const st3 = await readDone(p2.app, 'Stroke Notes.pdf', 240000);
  const fl = st3 ? await p2.app('tool.call', { name: 'flags', args: {} }) : null;
  const flagText = JSON.stringify(fl || {});
  if (!tess) {
    console.log('SKIP OCR read by the hub: no tesseract on this machine');
    check(!!st3 && /need OCR/.test(flagText), `without Tesseract the set's notes say the sheet needs OCR (${flagText.slice(0, 200)})`);
  } else {
    check(!!st3 && /OCR read the text of/.test(flagText), `the hub's Tesseract read the stroke notes (${flagText.slice(0, 240)})`);
  }
  if (SHOTS) { await sleep(2500); execFileSync('import', ['-window', 'root', path.join(SHOTS, 'almosttakeoff-preview-ocr.png')]); }

  // ── a building model opens in the new AlmostTakeoff: its levels, sent on by the program's buttons ──
  await hub.evaluate((f) => window.jdhub.open('takeoff', { file: f }), MODEL);
  const ms = await until(async () => { const st = await p2.app('state', {}).catch(() => null); return st && (st.models || []).some((m) => m.name === 'Made-up Office.ifc') ? st : null; }, 60000, 400);
  const mdl = ms && ms.models.find((m) => m.name === 'Made-up Office.ifc');
  check(!!mdl && ms.shown === mdl.id && mdl.levels.length >= 1 && mdl.levels[0].lines >= 3 && mdl.levels[0].devices >= 2, `the model opens in a tab of its own, its level's duct lines and air devices listed (${JSON.stringify(mdl && mdl.levels)})`);
  check(!ctx.pages().some((x) => /jdtakeoff\/index\.html/.test(x.url()) && !x.isClosed()), 'no fallback to the classic AlmostTakeoff: its page is not loaded');
  if (SHOTS) { await sleep(2500); execFileSync('import', ['-window', 'root', path.join(SHOTS, 'almosttakeoff-preview-model.png')]); }
  const lvName = mdl ? mdl.levels[0].name : '';
  const toCad = await clickButton(p2, 'To AlmostCAD', lvName);
  check(!!toCad, `the level's To AlmostCAD is on screen and pressed (${JSON.stringify(toCad)})`);
  const cadToast = await toastLike(/Sent to AlmostCAD TAKEOFF|could not open it|Not sent to AlmostCAD/, 60000);
  check(!!cadToast && /^Sent to AlmostCAD TAKEOFF: \d+ duct lines?, \d+ air devices?/.test(cadToast), `the level goes to AlmostCAD TAKEOFF, in the classic's words (${cadToast})`);
  check(!!(await until(async () => (await state()).active === 'jdcad', 30000)), 'AlmostCAD\'s tab comes up with it');
  await hub.evaluate(() => window.jdhub.open('takeoff'));
  await sleep(1200);
  const toCam = await clickButton(p2, 'To AlmostCAM', lvName);
  check(!!toCam, 'the level\'s To AlmostCAM is pressed');
  const modelJob = await until(() => savedJobs().find((f) => /^Made-up Office/.test(f)) || null, 60000, 300);
  check(!!modelJob, `AlmostCAM saved the level's job (${modelJob})`);
  const mj = modelJob ? JSON.parse(fs.readFileSync(path.join(mockDir, 'saved', modelJob), 'utf8')) : null;
  check(mj?.engine?.items?.length >= 3, `its pieces (${mj?.engine?.items?.length})`);
  await hub.evaluate(() => window.jdhub.open('takeoff'));
  await until(async () => (await state()).active === 'takeoff', 15000);
  await sleep(800);
  const MCSV = path.join(files, 'Made-up Office level.csv');
  fs.writeFileSync(PICK, MCSV);
  await clickButton(p2, 'CSV', lvName);
  const mcsv = await until(() => (fs.existsSync(MCSV) ? fs.readFileSync(MCSV, 'utf8') : ''), 20000);
  check(!!mcsv && mcsv.charCodeAt(0) === 0xfeff && /^\uFEFFKind,Name,System,Size/.test(mcsv) && /\r\nDuct,/.test(mcsv), `the level's CSV through the hub's Save box (${(mcsv || '').slice(1, 70).replace(/\s+/g, ' ')})`);
  fs.writeFileSync(PICK, 'CANCEL');
  const closedModel = await p2.app('close', { model: mdl ? mdl.id : '' }).catch((e) => ({ error: String(e) }));
  check(!!closedModel && closedModel.closed === (mdl && mdl.id), `the model's tab closes (${JSON.stringify(closedModel)})`);

  // ── (round 11) Ask AI and AI Fill through the hub's LM Studio channel, F1's context, Ctrl+W ──
  await hub.evaluate(() => window.jdhub.open('takeoff'));
  await until(async () => (await state()).active === 'takeoff', 15000);
  await sleep(800);
  /** The program's button of exactly this name (ui.find also finds names that start with it). */
  const exact = async (pg, name) => { const f = await pg.app('ui.find', { name }).catch(() => null); return ((f && f.widgets) || []).find((w) => w.name === name && w.enabled) || null; };
  const clickAt = async (pg, w) => {
    const ui = await pg.app('ui.inspect', {});
    const box = await pg.host.evaluate(() => { const r = document.getElementById('app').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width }; });
    const k = box.w / ui.window[0];
    const [x, y, ww, hh] = w.rect;
    await pg.host.mouse.click(box.x + (x + ww / 2) * k, box.y + (y + hh / 2) * k);
  };
  // a fresh copy of the sample set: the one opened first has nothing left to check by now (its two rows were answered)
  const SET11 = path.join(files, 'Round 11', 'Sample Set.pdf');
  fs.mkdirSync(path.dirname(SET11));
  fs.copyFileSync(SET, SET11);
  const REVIEW11 = `${SET11}.review.json`;
  await hub.evaluate((f) => window.jdhub.open('takeoff', { file: f }), SET11);
  const st11 = await until(async () => { const st = await p2.app('state', {}).catch(() => null); return st && !st.reading && (st.sets || []).some((x) => x.path === SET11) ? st : null; }, 90000, 400);
  const set11 = ((st11 && st11.sets) || []).find((x) => x.path === SET11);
  check(!!set11, `a fresh copy of the sample set is open in the new AlmostTakeoff (${((st11 && st11.sets) || []).map((x) => x.path)})`);
  if (set11) await p2.app('tool.call', { name: 'switch', args: { set: set11.id } }).catch(() => {});
  const nx = await p2.app('execute', { command: 'review.next' }).catch((e) => ({ error: String(e) }));
  check(!!nx && !!nx.row, `Next to Check picks a row to check (${JSON.stringify(nx)})`);
  await p2.app('execute', { command: 'review.ask_ai', params: { row: nx.row } }).catch((e) => console.log('ask ai:', e));
  const askBtn = await until(() => exact(p2, 'Ask'), 30000, 300);
  check(!!askBtn, 'Ask AI opens on the row, its models asked of the hub');
  const asked0 = lmAsked.length;
  // Ask is on screen as the window opens, before the hub has said which models LM Studio has and before the row's picture is
  // made: a click then only says to load a model. Click it again (where it is drawn now) until the question goes.
  const q = await until(async () => {
    if (lmAsked.length > asked0) return lmAsked[lmAsked.length - 1];
    const b = await exact(p2, 'Ask');
    if (b) await clickAt(p2, b);
    await sleep(1500);
    return lmAsked.length > asked0 ? lmAsked[lmAsked.length - 1] : null;
  }, 60000, 300);
  const pic = q?.messages?.at(-1)?.content?.[1]?.image_url?.url || '';
  check(!!q && q.model === 'qwen/qwen3-vl-8b' && q.tools?.[0]?.function?.name === 'answer' && q.tool_choice === 'required' && /^data:image\/png;base64,iVBOR/.test(pic), `the question goes to LM Studio through the hub: the picture reader (not the embedding model), the schema as the tool answer, the picture as a PNG (${q && q.model}, ${pic.slice(0, 40)})`);
  const useBtn = await until(() => exact(p2, 'Use This Answer'), 30000, 300);
  check(!!useBtn, 'the answer comes back: Use This Answer');
  if (useBtn) await clickAt(p2, useBtn);
  const rvAi = await until(() => { try { const r = JSON.parse(fs.readFileSync(REVIEW11, 'utf8')); return r.items?.[nx.row]?.ai && r.threads?.[nx.row]?.length ? r : null; } catch { return null; } }, 20000, 300);
  check(!!rvAi && rvAi.items[nx.row].ai.model === 'qwen/qwen3-vl-8b' && rvAi.items[nx.row].s === 'edited' && !rvAi.items[nx.row].by, `the answer is in the row as AI's (to check until Accept), with its question and answer, kept beside the set (${JSON.stringify(rvAi && rvAi.items[nx.row])})`);
  const prefs11 = JSON.parse(fs.readFileSync(path.join(profile, 'jdtakeoff', 'prefs.json'), 'utf8'));
  check(prefs11.aiModel === 'qwen/qwen3-vl-8b', `the model picked is kept in AlmostTakeoff's settings (${prefs11.aiModel})`);
  // AI Fill: every row still to check on the sheet shown
  const tc11 = await p2.app('tool.call', { name: 'to_check', args: {} }).catch(() => null);
  const toFill = ((tc11 && tc11.to_check) || []).length;
  const beforeFill = fs.readFileSync(REVIEW11, 'utf8');
  await p2.app('execute', { command: 'review.ai_fill' }).catch((e) => console.log('ai fill:', e));
  const startBtn = await until(() => exact(p2, 'Start'), 30000, 300);
  check(!!startBtn, 'AI Fill opens on the sheet shown');
  const before2 = lmAsked.length;
  if (startBtn) await clickAt(p2, startBtn);
  const filled = await until(async () => !(await exact(p2, 'Start')) && !(await exact(p2, 'Stop')) && lmAsked.length > before2, 120000, 400);
  check(!!filled, `AI Fill asked the sheet's rows one at a time and finished (${lmAsked.length - before2} asked)`);
  const rvFill = await until(() => { try { const r = JSON.parse(fs.readFileSync(REVIEW11, 'utf8')); const t = fs.readFileSync(REVIEW11, 'utf8'); return t !== beforeFill && Object.values(r.items || {}).some((it) => it.ai) ? r : null; } catch { return null; } }, 20000, 300);
  check(!!rvFill && lmAsked.length - before2 >= 1, `AI Fill's answers are in their rows as AI's (${rvFill ? Object.values(rvFill.items).filter((it) => it.ai).length : 0} rows; ${lmAsked.length - before2} asked of ${toFill} to check in the set)`);
  // F1 over the program's Next to Check, then over the sheet
  const nextBtn = await exact(p2, 'Next to Check');
  if (nextBtn) {
    const ui = await p2.app('ui.inspect', {});
    const box = await p2.host.evaluate(() => { const r = document.getElementById('app').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
    const k = box.w / ui.window[0];
    await p2.host.mouse.move(box.x + (nextBtn.rect[0] + nextBtn.rect[2] / 2) * k, box.y + (nextBtn.rect[1] + nextBtn.rect[3] / 2) * k);
    await sleep(500);
    await hub.evaluate(() => window.jdhub.help({ mode: 'panel' }));
    const hp = await pageOf(/^app:\/\/jdcad\/help\/index\.html/, 20000);
    const onNext = await until(() => hp.evaluate(() => document.querySelector('.hp-h1')?.textContent || '').then((t) => (/next to check/i.test(t) ? t : null)), 10000);
    check(!!onNext, `F1 over the program's Next to Check opens its page (${onNext})`);
    await hub.evaluate(() => window.jdhub.help({ mode: 'toggle' }));
    await until(async () => (await state()).help.mode === 'off', 10000);
    await sleep(600);
    // the sheet: what the program says is under the pointer (help_context) is asked when F1 is pressed, so the pointer must
    // have reached the program's frame first; tried again a little aside when Help opened on something else
    const box2 = await p2.host.evaluate(() => { const r = document.getElementById('app').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
    let where = null;
    let seen = '';
    for (let i = 0; i < 3 && !where; i++) {
      await p2.host.mouse.move(box2.x + box2.w / 2 - 40 * i, box2.y + box2.h / 2 - 10, { steps: 4 });
      await p2.host.mouse.move(box2.x + box2.w / 2 - 40 * i, box2.y + box2.h / 2, { steps: 4 });
      await until(async () => { const c = await p2.app('help_context', {}).catch(() => null); return c && c.area ? c : null; }, 5000, 250);
      await hub.evaluate(() => window.jdhub.help({ mode: 'panel' }));
      where = await until(() => hp.evaluate(() => document.querySelector('.hp-where')?.textContent || '').then((t) => (/REVIEW/.test(t) ? t : null)), 6000);
      if (!where) seen = await hp.evaluate(() => `${document.querySelector('.hp-h1')?.textContent || ''} | ${document.querySelector('.hp-where')?.textContent || ''}`).catch(() => '');
      await hub.evaluate(() => window.jdhub.help({ mode: 'toggle' }));
      await until(async () => (await state()).help.mode === 'off', 10000);
      await sleep(400);
    }
    check(!!where, `F1 over the sheet opens Help on the REVIEW area (${where || `it showed: ${seen}`})`);
  } else check(false, 'Next to Check is on the toolbar');
  // Ctrl+W closes the set shown (its answers are on disk)
  await p2.host.evaluate(() => document.getElementById('app').contentWindow.document.getElementById('almosttakeoff').focus());
  await p2.host.keyboard.press('Control+w');
  const closed11 = await until(async () => { const st = await p2.app('state', {}); return !(st.sets || []).some((x) => x.path === SET11); }, 10000, 300);
  check(!!closed11, 'Ctrl+W closes the set shown');

  // ── 6. switching back and forth ──
  await openPalette();
  s = await type('classic almosttakeoff');
  check(s.rows[0]?.label === 'Use the Classic AlmostTakeoff' && !s.rows.some((r) => r.label === 'Use the New AlmostTakeoff (Preview)'), `over the preview only the classic one is offered (${s.rows.slice(0, 3).map((r) => r.label)})`);
  await pal.keyboard.press('Escape');
  fs.rmSync(ASKED, { force: true });
  await run('classic almosttakeoff', 'Use the Classic AlmostTakeoff');
  const classic2 = await pageOf(/^app:\/\/jdcad\/jdtakeoff\/index\.html/, 60000);
  check(!!classic2 && !!(await until(() => p2.host.isClosed(), 10000)) && (await prog()).name === 'AlmostTakeoff' && !!(await until(() => hubJson().takeoffEngine === 'classic', 5000)) && asked().length === 0, 'the classic AlmostTakeoff is back with no question, named AlmostTakeoff, and hub.json keeps it');
  await until(async () => (await prog()).state === 'running', 60000);
  await run('new almosttakeoff', 'Use the New AlmostTakeoff (Preview)');
  const p3 = await previewPage();
  const named3 = await until(async () => (await prog()).name === 'AlmostTakeoff (Preview)', 15000);
  check(!!p3.host && !!named3 && !!(await until(() => hubJson().takeoffEngine === 'preview', 5000)), `and the new one again (${(await prog()).name}, ${hubJson().takeoffEngine})`);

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
  proc.kill('SIGKILL');
  lm.close();
}
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
