// AI control of AlmostPDF through the real chain (0.89.0): Electron AlmostCAD (throw-away profile) -> its loopback endpoint ->
// the main process (electron/pdfcall.cjs) -> AlmostPDF's page, driven by the MCP bridge that Electron itself runs as Node, as
// Claude Desktop starts it. Made-up PDFs only (test/fixtures/jdtakeoff/sample-set.pdf, and one made here with a "CUI" word).
//   1. the tool is listed with its actions; state with AlmostPDF's tab closed says so and does not open it
//   2. open refused before the page is touched (no tab): a relative path, a .dwg
//   3. (0.106.1: no CUI, no question) open simply opens the PDF it names: no dialog, ai "clear" at once, the tab in front; the
//      same for a PDF with "CUI" on its first sheet, for a file with an old "(AlmostTakeoff CUI)" folder beside it and for
//      one inside a folder named so; the old-marked file is on Recent like any other
//   4. on an opened file: read, look, text, every markup kind, edit / status / reply / delete / undo / redo, measuring and
//      scale, the page tools, sheets, export (pdf, csv, takeoff, fdf), save (the person's decision), close (not with unsaved)
//   5. AlmostPDF's File menu has no CUI File and no AI Access, and no doubled line
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-pdf-ai.mjs       (needs `node build.mjs` first)
//   JDCAD_SHOTS=<folder>: pictures of the new screens, for a look by eye
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-pdfai-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-pdfai-work-'));
const xdg = path.join(profile, 'xdg');
const docs = path.join(profile, 'Documents');
const infoFile = path.join(profile, 'automation.json');
const script = path.join(profile, 'mcp', 'jdcad-mcp.cjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 200) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };
const readInfo = () => { try { return JSON.parse(fs.readFileSync(infoFile, 'utf8')); } catch { return null; } };
const SHOTS = process.env.JDCAD_SHOTS ? path.resolve(process.env.JDCAD_SHOTS) : null;
const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await sleep(400); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }).catch((e) => console.log(`(no picture ${name}: ${e.message})`)); };
const j = (v, n = 200) => (typeof v === 'string' ? v : JSON.stringify(v) || '').slice(0, n);

// ── the made-up PDFs, in a folder of their own ──
const FIXT = path.join(ROOT, 'test', 'fixtures', 'jdtakeoff', 'sample-set.pdf');
const DWG = path.join(ROOT, 'test', 'fixtures', 'jdtakeoff', 'sample-set.dwg');
const files = path.join(work, 'files');
fs.mkdirSync(files);
const F = (n) => path.join(files, n);
const SET = F('Sample Set.pdf');
const OLDMARK = F('Old Marked Set.pdf');
const BANNER = F('Banner Set.pdf');
const INSIDE_DIR = F('Folder (AlmostTakeoff CUI)');
const INSIDE = path.join(INSIDE_DIR, 'Inside Set.pdf');
const DWGF = F('Plan.dwg');
const OUT = path.join(work, 'out');
fs.mkdirSync(OUT);
fs.mkdirSync(INSIDE_DIR);
for (const f of [SET, OLDMARK, INSIDE]) fs.copyFileSync(FIXT, f);
fs.copyFileSync(DWG, DWGF);
// what an older version left beside a file that had been marked: a folder with cui.json (nothing reads it any more)
fs.mkdirSync(`${OLDMARK} (AlmostTakeoff CUI)`);
fs.writeFileSync(path.join(`${OLDMARK} (AlmostTakeoff CUI)`, 'cui.json'), JSON.stringify({ on: true }));
{
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([1224, 792]);
  page.drawText('CUI', { x: 600, y: 770, size: 12, font });
  page.drawText('MECHANICAL FLOOR PLAN', { x: 100, y: 400, size: 14, font });
  fs.writeFileSync(BANNER, await doc.save());
}

function startJDCAD() {
  const p = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP], { env: { ...process.env, JDCAD_USER_DATA: profile, HOME: work, XDG_CONFIG_HOME: xdg, JDCAD_DOCUMENTS_DIR: docs }, stdio: ['ignore', 'pipe', 'pipe'] });
  p.log = '';
  p.stdout.on('data', (d) => { p.log += d; });
  p.stderr.on('data', (d) => { p.log += d; });
  return p;
}
async function bridge() {
  const client = new Client({ name: 'electron-pdf-ai-test', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: ELECTRON, args: [script], stderr: 'pipe', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', JDCAD_AUTOMATION_FILE: infoFile } });
  await client.connect(transport);
  const call = async (args = {}) => {
    const r = await client.callTool({ name: 'almostpdf', arguments: args }, undefined, { timeout: 240000 });
    const text = r.content.find((c) => c.type === 'text')?.text;
    if (r.isError) return { ok: false, error: text };
    let result = null;
    try { result = text ? JSON.parse(text) : null; } catch { result = text; }
    return { ok: true, result, content: r.content };
  };
  return { client, call };
}

const app = startJDCAD();
let browser = null;
const logs = [];
try {
  const info = await until(() => { const i = readInfo(); return i?.enabled && i.port ? i : null; }, 60000, 250);
  if (!check(!!info, 'AI control endpoint up')) throw new Error(app.log.slice(-1500));
  for (let i = 0; i < 120 && !browser; i++) { await sleep(250); try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`); } catch { /* not yet */ } }
  const ctx = browser.contexts()[0];
  const watch = (p) => {
    p.on('console', (m) => { if (m.type() === 'error') logs.push(`[${p.url().slice(0, 40)}] ${m.text()}`); });
    p.on('pageerror', (e) => logs.push(`[pageerror ${p.url().slice(0, 40)}] ${e.message}`));
  };
  ctx.pages().forEach(watch);
  ctx.on('page', watch);
  const pageOf = async (re, ms = 60000) => until(() => ctx.pages().find((x) => re.test(x.url())) || null, ms, 150);
  const hub = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  const hubState = () => hub.evaluate(() => window.jdhub.state());
  await hub.waitForFunction(() => document.querySelector('#hub-home.on') && document.querySelectorAll('.home-nav-row[data-program]').length === 5, null, { timeout: 90000 });
  await until(async () => !(await hubState()).loading, 90000, 150);
  const { client, call } = await bridge();
  const hasPdfTab = async () => (await hubState()).tabs.includes('jdpdf') || ctx.pages().some((p) => /jdpdf\/index\.html/.test(p.url()));
  const filesOf = async () => { const x = await call({ action: 'state' }); return x.ok ? x.result.files : []; };
  const rowOf = async (name) => (await filesOf()).find((f) => f.name === name);
  const dlgTitle = (pg) => pg.evaluate(() => document.querySelector('.jp-dlg-head span')?.textContent || null);
  /** Opens a made-up PDF through AI control: no question, the answer is the file opened. */
  const openFile = async (file) => {
    const r = await call({ action: 'open', path: file });
    const pg = r.ok ? await pageOf(/^app:\/\/jdcad\/jdpdf\/index\.html/, 60000) : null;
    if (pg && !pg.__watched) { pg.__watched = true; watch(pg); }
    return { pg, r };
  };
  const SH = (action, more = {}) => call({ action, file: 'Sample Set.pdf', ...more });
  const openMenu = async (pg) => { await pg.click('.jp-filebtn'); await pg.waitForSelector('.jp-menu .jp-menu-item'); };

  // ── 1. the tool; state with the tab closed ──
  const { tools } = await client.listTools();
  const tool = tools.find((t) => t.name === 'almostpdf');
  const acts = tool?.inputSchema?.properties?.action?.enum || [];
  check(!!tool && ['state', 'open', 'close', 'read', 'look', 'find', 'text', 'markup', 'measure', 'scale', 'pages', 'sheets', 'export', 'save', 'undo', 'redo'].every((a) => acts.includes(a)), `almostpdf is listed with its actions (${tools.length} tools; ${acts.join(',')})`);
  check(tools.length === 65 /* 50 + 0.113.0: scripts, drawing_symbols, scene_light, render_to_file, storyboard, publish_video, surface_analysis, form; 0.116.0: cut; 0.117.0: print, cam; 0.118.0: drawing_layout; the bridge +2; 0.125.0: almostvector */, `the bridge lists 65 tools (${tools.length})`);
  let r = await call({ action: 'state' });
  check(r.ok && r.result.tab === 'closed', `state with AlmostPDF's tab closed answers tab closed (${j(r.result)})`);
  check(!(await hasPdfTab()), 'and does not open it');
  r = await call({ action: 'read' });
  check(!r.ok && /No PDF is open in AlmostPDF \(its tab is closed\)/.test(r.error) && !(await hasPdfTab()), `read with the tab closed says so and opens nothing (${j(r.error, 100)})`);

  // ── 2. refused before the page is touched ──
  r = await call({ action: 'open', path: 'Sample Set.pdf' });
  check(!r.ok && /must be absolute/.test(r.error), `a relative path is refused (${j(r.error, 90)})`);
  r = await call({ action: 'open', path: DWGF });
  check(!r.ok && /is not a PDF/.test(r.error), `a .dwg is refused (${j(r.error, 90)})`);
  check(!(await hasPdfTab()), 'neither opened AlmostPDF');

  // ── 3. open opens: no question, no look ──
  const first = await openFile(SET);
  const pg = first.pg;
  let r0 = first.r;
  check(r0.ok && !r0.result.checking, `open of a PDF answers at once (${j(r0.result, 200)})`);
  check(!!pg && await pg.evaluate(() => !document.querySelector('.jp-dlg')), 'no dialog is asked in AlmostPDF');
  check((await hubState()).active === 'jdpdf', 'AlmostPDF\'s tab is brought to the front');
  let row = await rowOf('Sample Set.pdf');
  check(row?.ai === 'clear' && row.pages === 3, `state shows it at once: ${j(row)}`);
  await shot(pg, 'opened-by-ai');
  for (const [file, name] of [[BANNER, 'Banner Set.pdf'], [OLDMARK, 'Old Marked Set.pdf'], [INSIDE, 'Inside Set.pdf']]) {
    const o = await openFile(file);
    check(o.r.ok && !(await pg.evaluate(() => document.querySelector('.jp-dlg'))), `${name} opens with no question (${j(o.r.result || o.r.error, 120)})`);
    row = await rowOf(name);
    check(row?.ai === 'clear' && row.pages >= 1, `${name} is answered about (${j(row)})`);
    r = await call({ action: 'read', file: name });
    check(r.ok, `${name} reads`);
    r = await call({ action: 'look', file: name });
    check(r.ok, `${name} looks`);
  }
  const recent = await pg.evaluate(() => window.jdpdfHost.getRecent());
  check(recent.some((e) => e.path === OLDMARK), 'the file with an old CUI folder beside it is on AlmostPDF\'s Recent like any other');
  const toasts = await pg.evaluate(() => [...document.querySelectorAll('.jp-toast')].map((t) => t.textContent).join(' '));
  check(!/CUI/.test(toasts), `no toast speaks of CUI (${j(toasts, 100)})`);
  // the person closes them
  await pg.evaluate(async () => { const w = window.jdpdf.workspace; for (const d of [...w.docs]) if (d.name !== 'Sample Set.pdf') await w.closeDoc(d); });
  check((await filesOf()).length === 1, '(the person closed the others)');
  r = await call({ action: 'open', path: SET });
  check(r.ok && (await filesOf()).length === 1, 'open of a file already open shows it again');

  // ── 5. on the cleared file ──
  r = await SH('read');
  const pages0 = r.result?.pages || [];
  check(r.ok && r.result.pages_total === 3 && pages0.length === 3 && Array.isArray(r.result.markups) && r.result.counts.markups === 0, `read: pages and markups (${j(pages0[0], 220)})`);
  check(pages0[0].size_in?.join('x') === '34x22' && pages0[0].scale === null, `page 1 is 34 x 22 in, no scale (${j(pages0[0])})`);
  r = await SH('read', { lists: ['stamps', 'symbols', 'scales'] });
  check(r.ok && r.result.stamps.some((s) => s.id === 'for-review') && r.result.stamps.some((s) => s.id === 'approved' && s.the_persons) && r.result.symbols.length > 0, `read: stamps (approved is the person's) and symbols`);
  r = await SH('look', { page: 1, max_px: 700 });
  const img = r.content?.find((c) => c.type === 'image');
  check(r.ok && img?.mimeType === 'image/png' && Buffer.from(img.data, 'base64').subarray(0, 4).toString('hex') === '89504e47', `look: a PNG image comes back (${j(r.result, 160)})`);
  r = await SH('text', { page: 1 });
  check(r.ok && typeof r.result.total === 'number' && r.result.page === 1, `text: lines with their places (${r.result?.total} lines; ${j(r.result?.lines?.[0], 120)})`);
  r = await SH('find', { text: 'VAV' });
  check(r.ok && typeof r.result.total === 'number', `find (${r.result?.total} hits)`);
  r = await SH('find', { text: 'LEGEND', page: 1 });
  const lg = r.result?.hits?.[0]?.box_paper;
  check(r.ok && r.result.total >= 1 && lg?.length === 4 && lg.every(Number.isFinite) && lg[2] > lg[0] && lg[3] > lg[1], `find gives each hit's place on the page (${j(r.result?.hits?.[0])})`);

  const add = (more) => SH('markup', { op: 'add', page: 1, ...more });
  const ids = {};
  r = await add({ type: 'rect', rect_paper: [1, 1, 5, 3], color: '#d62828' }); ids.rect = r.result?.added?.id;
  check(r.ok && r.result.added.type === 'rect' && r.result.added.ai === true && r.result.added.box_paper.join() === '1,1,5,3', `markup add rect (${j(r.result?.added || r.error)})`);
  r = await add({ type: 'cloud', rect_paper: [6, 1, 10, 3] }); ids.cloud = r.result?.added?.id;
  check(r.ok && r.result.added.type === 'cloud', `markup add cloud (${r.ok ? '' : r.error})`);
  r = await add({ type: 'cloudplus', pts_paper: [[11, 1], [15, 1], [15, 3], [11, 3]], rect_paper: [16, 4, 20, 5], text: 'REVISED' }); ids.cloudplus = r.result?.added?.id;
  check(r.ok && r.result.added.type === 'cloudplus' && r.result.added.text === 'REVISED', `markup add Cloud+ (${r.ok ? j(r.result.added, 120) : r.error})`);
  r = await add({ type: 'cloudplus', pts_paper: [[11, 6], [15, 6], [15, 9], [11, 9]], rect_paper: [12, 7, 14, 8], text: 'X' });
  check(!r.ok && /inside the cloud/.test(r.error), `a Cloud+ whose text box is inside its cloud is refused (${j(r.error, 90)})`);
  r = await add({ type: 'text', rect_paper: [1, 4, 7, 5.2], text: 'CHECK DUCT SIZE' }); ids.text = r.result?.added?.id;
  check(r.ok && r.result.added.type === 'text' && r.result.added.text === 'CHECK DUCT SIZE', `markup add text (${r.ok ? '' : r.error})`);
  r = await add({ type: 'callout', rect_paper: [9, 5, 14, 6.5], pts_paper: [[7, 9]], text: 'Verify VAV location' }); ids.callout = r.result?.added?.id;
  check(r.ok && r.result.added.type === 'callout', `markup add callout (${r.ok ? '' : r.error})`);
  r = await add({ type: 'note', at_paper: [16, 2], text: 'Ask the engineer' }); ids.note = r.result?.added?.id;
  check(r.ok && r.result.added.type === 'note', `markup add note (${r.ok ? '' : r.error})`);
  r = await add({ type: 'arrow', pts_paper: [[2, 10], [6, 12]] }); ids.arrow = r.result?.added?.id;
  check(r.ok && r.result.added.type === 'arrow', `markup add arrow, read back as an arrow (${r.ok ? r.result.added.type : r.error})`);
  r = await add({ type: 'stamp', stamp: 'for-review', at_paper: [22, 3] }); ids.stamp = r.result?.added?.id;
  check(r.ok && r.result.added.type === 'stamp' && r.result.added.stamp === 'for-review', `markup add stamp for-review (${r.ok ? '' : r.error})`);
  r = await add({ type: 'stamp', stamp: 'approved', at_paper: [22, 8] });
  check(!r.ok && /only the person places it/.test(r.error), `the approved stamp is refused (${j(r.error, 110)})`);
  r = await add({ type: 'symbol', stamp: 'supply-diffuser', at_paper: [26, 12] }); ids.symbol = r.result?.added?.id;
  check(r.ok && r.result.added.type === 'symbol' && r.result.added.stamp === 'supply-diffuser', `markup add symbol (${r.ok ? '' : r.error})`);
  r = await add({ type: 'highlight', text: 'SAMPLE MECHANICAL SET' });
  const hb = r.result?.added?.box_paper;
  check(r.ok && r.result.added.type === 'highlight' && hb?.length === 4 && hb.every(Number.isFinite) && hb[2] > hb[0], `markup add highlight by its words, on them (${j(hb)})`);
  r = await add({ type: 'strikeout', text: 'LEGEND' });
  const sb = r.result?.added?.box_paper;
  check(r.ok && r.result.added.type === 'strikeout' && !!sb && sb.every(Number.isFinite) && !!lg && Math.abs(sb[0] - lg[0]) < 0.05 && Math.abs(sb[2] - lg[2]) < 0.05, `markup add strike-out through the words find found (${j(sb)} vs ${j(lg)})`);
  r = await SH('read', { lists: ['markups'], page: 1 });
  check(r.ok && r.result.counts.markups === 11 && r.result.markups.every((m) => m.ai === true), `read lists the 11 markups, each ai: true (${r.result?.counts?.markups})`);
  await hub.evaluate(() => 0);
  await shot(pg, 'ai-markups');

  r = await SH('markup', { op: 'edit', id: ids.text, text: 'CHECK DUCT SIZE - 24x12', color: '#0057b8' });
  check(r.ok && r.result.edited.text === 'CHECK DUCT SIZE - 24x12' && r.result.edited.color === '#0057b8', `markup edit (${r.ok ? '' : r.error})`);
  r = await SH('markup', { op: 'status', ids: [ids.rect], status: 'Question' });
  check(r.ok && r.result.status === 'Question', `markup status (${r.ok ? '' : r.error})`);
  r = await SH('markup', { op: 'reply', id: ids.rect, text: 'Which size?' });
  check(r.ok && r.result.replied.replies === 1, `markup reply (${r.ok ? '' : r.error})`);
  r = await SH('markup', { op: 'delete', ids: [ids.cloud] });
  check(r.ok && r.result.deleted === 1, `markup delete (${r.ok ? '' : r.error})`);
  r = await SH('read', { lists: ['markups'] });
  check(r.ok && r.result.counts.markups === 10 && !r.result.markups.some((m) => m.id === ids.cloud), 'the cloud is gone');
  r = await SH('undo');
  check(r.ok && /Delete markup/.test(r.result.undone), `undo (${j(r.result || r.error, 100)})`);
  r = await SH('read', { lists: ['markups'] });
  check(r.ok && r.result.counts.markups === 11, 'the cloud is back');
  r = await SH('redo');
  check(r.ok && /Delete markup/.test(r.result.redone), `redo (${j(r.result || r.error, 100)})`);
  r = await SH('read', { lists: ['markups'] });
  check(r.ok && r.result.counts.markups === 10, 'and gone again');

  // measuring: refused with no scale; the scale set; a 10 inch paper line at 1/4" = 1'-0" is 40'-0"
  r = await SH('measure', { op: 'length', page: 1, pts_paper: [[2, 15], [12, 15]] });
  check(!r.ok && /has no scale/.test(r.error), `measure length with no scale is refused (${j(r.error, 110)})`);
  r = await SH('scale', { op: 'set', pages: [1], scale: '1/4" = 1\'-0"' });
  check(r.ok && r.result.pages.join() === '1', `scale set (${j(r.result || r.error, 140)})`);
  r = await SH('measure', { op: 'length', page: 1, pts_paper: [[2, 15], [12, 15]] });
  check(r.ok && r.result.measured.measure.words === '40\'-0"' && r.result.measured.measure.value === 480, `measure length of a 10 inch paper line = 40'-0" (${j(r.result?.measured?.measure || r.error)})`);

  // the page tools
  r = await SH('pages', { op: 'rotate', pages: [3], degrees: 90 });
  check(r.ok && r.result.rotated.join() === '3', `pages rotate (${r.ok ? '' : r.error})`);
  r = await SH('pages', { op: 'insert_blank', after: 3, size: 'letter' });
  check(r.ok && r.result.pages_total === 4 && r.result.inserted === 4, `pages insert_blank (${j(r.result || r.error, 120)})`);
  r = await SH('pages', { op: 'duplicate', pages: [1] });
  check(r.ok && r.result.pages_total === 5, `pages duplicate (${j(r.result || r.error, 120)})`);
  r = await SH('pages', { op: 'move', pages: [5], to: 2 });
  check(r.ok && r.result.pages_total === 5, `pages move (${j(r.result || r.error, 120)})`);
  r = await SH('pages', { op: 'delete', pages: [4] });
  check(r.ok && r.result.pages_total === 4, `pages delete (${j(r.result || r.error, 120)})`);
  r = await SH('pages', { op: 'delete', pages: [1, 2, 3, 4] });
  check(!r.ok && /keeps at least one page/.test(r.error), `deleting every page is refused (${j(r.error, 100)})`);
  r = await SH('sheets', { page: 1, number: 'ZZ-101', title: 'TEST PLAN' });
  check(r.ok && r.result.sheet === 'ZZ-101' && r.result.title === 'TEST PLAN', `sheets number (${j(r.result || r.error, 120)})`);
  r = await SH('read', { lists: ['pages'] });
  check(r.ok && r.result.pages[0].sheet === 'ZZ-101' && r.result.pages_total === 4, 'read shows the sheet number');

  // export: new files only
  const exp = {};
  for (const [fmt, name] of [['pdf', 'copy.pdf'], ['csv', 'marks.csv'], ['takeoff', 'meas.json'], ['fdf', 'marks.fdf']]) {
    exp[fmt] = path.join(OUT, name);
    r = await SH('export', { format: fmt, path: exp[fmt] });
    check(r.ok && fs.existsSync(exp[fmt]) && fs.statSync(exp[fmt]).size > 0, `export ${fmt} to a new file (${r.ok ? `${r.result.bytes} bytes, ${r.result.what}` : r.error})`);
  }
  check(fs.readFileSync(exp.pdf).subarray(0, 5).toString() === '%PDF-' && fs.readFileSync(exp.fdf, 'latin1').startsWith('%FDF'), 'the PDF and the FDF are what they say');
  r = await SH('export', { format: 'pdf', path: exp.pdf });
  check(!r.ok && /already exists/.test(r.error), `the same path again is refused (${j(r.error, 100)})`);
  r = await SH('export', { format: 'pdf', path: SET });
  check(!r.ok && /open file itself/.test(r.error), `the open file's own path is refused (${j(r.error, 100)})`);
  r = await SH('read');
  check(r.ok, 'read after export still answers');
  r = await call({ action: 'state' });
  check(r.ok && r.result.files.find((f) => f.name === 'Sample Set.pdf')?.unsaved === true, 'state: unsaved changes');
  r = await SH('close');
  check(!r.ok && /unsaved changes/.test(r.error), `close is refused while there are unsaved changes (${j(r.error, 100)})`);
  r = await SH('save');
  check(!r.ok && /confirmed_by_person/.test(r.error), `save is refused without confirmed_by_person (${j(r.error, 100)})`);
  const before = fs.statSync(SET).mtimeMs;
  r = await SH('save', { confirmed_by_person: true });
  check(r.ok && r.result.saved === SET && fs.statSync(SET).mtimeMs !== before, `save with confirmed_by_person writes the file (${j(r.result || r.error, 120)})`);
  r = await SH('close');
  check(r.ok && r.result.closed === 'Sample Set.pdf', `close once nothing is unsaved (${j(r.result || r.error, 100)})`);

  // ── 5. the File menu ──
  await openMenu(pg);
  const menuRows = await pg.evaluate(() => [...document.querySelectorAll('.jp-menu > *')].map((e) => (e.classList.contains('jp-menu-sep') || e.matches('hr,.sep') ? '-' : e.querySelector('.jp-menu-label')?.textContent || '?')));
  check(!menuRows.some((l) => /CUI|AI Access/.test(l)), `the File menu has no CUI File and no AI Access (${menuRows.join(' | ')})`);
  check(menuRows.every((l, i) => !(l === '-' && (menuRows[i - 1] === '-' || i === 0 || i === menuRows.length - 1))), 'and no doubled or hanging line');
  check(menuRows.includes('Close') && menuRows.includes('Preferences…'), 'Close and Preferences are still there');
  await shot(pg, 'file-menu');
  await pg.keyboard.press('Escape');

  const errs = logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED/.test(l));
  check(errs.length === 0, `no page errors (${errs.slice(0, 4).join(' | ')})`);
  await client.close();
} catch (err) {
  check(false, `driver: ${err.stack || err}`);
  console.log(app.log.slice(-3000));
} finally {
  await browser?.close().catch(() => {});
  app.kill();
  await sleep(800);
  for (const dir of [profile, work]) { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (e) { console.log(`(the temp folder ${dir} stays: ${e.code})`); } }
}
console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
