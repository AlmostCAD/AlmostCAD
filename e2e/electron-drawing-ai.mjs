// AI control of the DRAWING workspace's shop-drawing sheets (0.88.0, the drawing_sheet tool) through the real chain: Electron
// AlmostCAD (throw-away profile) -> its loopback endpoint -> the MCP bridge Electron itself runs as Node, as Claude Desktop
// starts it. A made-up takeoff (the sample set's plan read as the shop drawing e2e does). The checks:
//   1. the tool is listed (63 tools on the bridge); with no takeoff and no drawing: new_shop and read are refused and say what to do
//   2. the takeoff loaded without reading it all: new_shop is refused; after "all": new_shop makes the sheet(s)
//   3. read: the drawing, the views (plan, scale as text and number, crop none), the pieces with their numbers, paged
//   4. refusals change nothing: a crop with a bad box, with no duct in it, an unknown view, a table kind that needs data
//   5. crop to a smaller box: the pieces inside, which pieces leave the numbering; one undo step (undo takes it back and
//      redo puts it back)
//   6. table construction (leakage classes only from the specification), renumber, set_number (a duplicate refused),
//      edit_view, add_sheet / set_title / delete, check (paged, sheet filter), export pdf to the temp folder
//   7. undo takes back the last three changes: the crop is the old one again
//   8. (0.90.0) read_spec / accept_spec / spec: a relative path refused; the spec opened and read with no question; the findings with where they go, their pages and the
//      spec's words, the table after and the note; accept_spec with a finding unticked (one undo step); a construction
//      table placed after comes filled; nothing to accept the second time
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-drawing-ai.mjs       (needs `node build.mjs` first)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';
import { specPdf, specText } from '../test/fixtures/specfix.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-dwai-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-dwai-work-'));
const docs = path.join(work, 'Documents');
fs.mkdirSync(docs);
const infoFile = path.join(profile, 'automation.json');
const script = path.join(profile, 'mcp', 'jdcad-mcp.cjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 200) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };
const readInfo = () => { try { return JSON.parse(fs.readFileSync(infoFile, 'utf8')); } catch { return null; } };
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark' }));
fs.writeFileSync(path.join(profile, 'hub.json'), JSON.stringify({ showHome: true }));

// the takeoff AlmostTakeoff reads off the sample set's plan (page 2)
const SET = fs.readFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.pdf'));
const R = await readSet(new Uint8Array(SET), { pdfjs });
const T = designTakeoff(R, R.plans.find((p) => p.page === 2), { file: 'Sample Set.pdf' });
try { await R.set?.close?.(); } catch { /* let go */ }

const app = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP], { env: { ...process.env, JDCAD_USER_DATA: profile, JDCAD_DOCUMENTS_DIR: docs, HOME: work, XDG_CONFIG_HOME: path.join(work, '.config') }, stdio: ['ignore', 'pipe', 'pipe'] });
app.log = '';
app.stdout.on('data', (d) => { app.log += d; });
app.stderr.on('data', (d) => { app.log += d; });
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
  const cad = await pageOf(/^app:\/\/jdcad\/index\.html/);
  await hub.waitForFunction(() => document.querySelector('#hub-home.on') && document.querySelectorAll('.home-nav-row[data-program]').length === 5, null, { timeout: 90000 });
  await until(async () => !(await hub.evaluate(() => window.jdhub.state())).loading, 90000, 150);
  await cad.waitForFunction(() => window.jdcadHost && window.jdcad?.doc, null, { timeout: 60000 });
  await hub.evaluate(() => window.jdhub.open('jdcad'));

  // the MCP client: the bridge Electron runs as Node
  const client = new Client({ name: 'electron-drawing-ai-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: ELECTRON, args: [script], stderr: 'pipe', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', JDCAD_AUTOMATION_FILE: infoFile } }));
  const tool = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 240000 });
    const text = r.content.find((c) => c.type === 'text')?.text;
    if (r.isError) return { ok: false, error: text };
    let result = null;
    try { result = text ? JSON.parse(text) : null; } catch { result = text; }
    return { ok: true, result };
  };
  const ds = (args) => tool('drawing_sheet', args);
  const undoDepth = () => cad.evaluate(() => window.jdcad.doc.history.undoStack.length);
  const piecesAll = async () => { const out = []; for (let off = 0; ; off += 100) { const x = (await ds({ action: 'read', lists: ['pieces'], offset: off, limit: 100 })).result; out.push(...x.pieces); if (!x.next_offset?.pieces) return out; } };

  // ── 1. the tool; nothing to work on yet ──
  const { tools } = await client.listTools();
  const t = tools.find((x) => x.name === 'drawing_sheet');
  // (0.92.0: section, a section through the takeoff on a duct plan)
  check(tools.length === 65 /* 50 + 0.113.0: scripts, drawing_symbols, scene_light, render_to_file, storyboard, publish_video, surface_analysis, form; 0.116.0: cut; 0.117.0: print, cam; 0.118.0: drawing_layout; the bridge +2; 0.125.0: almostvector */ && !!t && t.inputSchema.properties.action.enum.length === 17 && t.inputSchema.properties.action.enum.includes('new_shop') && t.inputSchema.properties.action.enum.includes('read_spec') && t.inputSchema.properties.action.enum.includes('section'), `the tool is listed (${tools.length} tools)`);
  let r = await ds({ action: 'new_shop' });
  check(!r.ok && /The design has no takeoff: load one with the takeoff tool/.test(r.error), `new_shop with no takeoff is refused and says what to do (${(r.error || '').slice(0, 100)})`);
  r = await ds({ action: 'read' });
  check(!r.ok && /no drawing yet: new_shop makes the shop drawing/.test(r.error), 'read with no drawing says so');
  r = await ds({ action: 'bogus' });
  check(!r.ok && /action: one of read, new_shop/.test(r.error), 'an unknown action lists the actions');

  // ── 2. the takeoff, not all read, then all ──
  r = await tool('takeoff', { action: 'load', takeoff: T, play: false });
  check(r.ok, 'the made-up takeoff loads (play false)');
  r = await ds({ action: 'new_shop' });
  check(!r.ok && /call the takeoff tool with \{"action": "all"\} first/.test(r.error), `new_shop while it is not all read is refused (${(r.error || '').slice(0, 100)})`);
  check((await undoDepth()) >= 1, 'the takeoff load is on the timeline');
  const depth0 = await undoDepth();
  r = await tool('takeoff', { action: 'all' });
  check(r.ok, 'takeoff all');
  const depth1 = await undoDepth();
  r = await ds({ action: 'new_shop', layout: 'bottom', scale: '1/4" = 1\'-0"', project: 'MADE-UP OWNER\nMADE-UP JOB\nMADE-UP CITY', title: 'LEVEL 1 DUCTWORK', dwg_no: 'SD-101', drawn: 'XX' });
  check(r.ok && r.result.drawing.shop === true && r.result.sheets.length >= 1 && r.result.scale === '1/4" = 1\'-0"' && Math.abs(r.result.scale_number - 1 / 48) < 1e-6, `new_shop makes the sheets (${r.ok ? `${r.result.sheets.length} sheet(s), ${r.result.sheets.map((s) => `${s.name}: ${s.pieces_numbered} numbered`).join('; ')}` : r.error})`);
  check(r.ok && (await undoDepth()) === depth1 + 1, 'and is one undo step');
  check(r.ok && r.result.drawing.paper_in[0] === 36 && r.result.drawing.paper_in[1] === 48, 'on 36 x 48 paper');
  const sheetNames = r.result.sheets.map((s) => s.name);

  // ── 3. read ──
  r = await ds({ action: 'read' });
  const R0 = r.result;
  check(r.ok && R0.sheet.number === 1 && R0.counts.views >= 1 && R0.views[0].type === 'plan' && R0.views[0].scale === '1/4" = 1\'-0"' && R0.views[0].crop_plan === null && Array.isArray(R0.views[0].whole_plan), 'read: the plan view, its scale as text, no crop, the job\'s extent');
  const plan = R0.views[0];
  check(R0.counts.pieces > 3 && R0.pieces.length === Math.min(25, R0.counts.pieces) && R0.pieces.every((p) => p.id && p.kind && Array.isArray(p.at_plan)) && R0.pieces.some((p) => p.number >= 1), `read: pieces with run, kind, size and numbers (${R0.counts.pieces} on the sheet)`);
  check(R0.pieces.some((p) => p.kind === 'straight' && p.length_in > 0 && p.top_in != null && p.bottom_in != null && p.size), 'a straight has its length, top and bottom heights and size');
  check(R0.counts.labels > 0 && R0.labels[0].id.startsWith(`pl~${plan.id}~`), 'read: duct labels with ids pl~<view>~<label>');
  r = await ds({ action: 'read', limit: 3, lists: ['pieces', 'views'] });
  check(r.ok && r.result.pieces.length === 3 && r.result.next_offset?.pieces === 3 && !r.result.labels && !r.result.next_offset.views, 'paged: 3 pieces, next_offset 3, only the lists asked for');
  r = await ds({ action: 'read', limit: 3, offset: 3, lists: ['pieces'] });
  check(r.ok && r.result.pieces[0].id !== R0.pieces[0].id, 'the next page starts further on');
  const all0 = await piecesAll();
  check(all0.length === R0.counts.pieces, `paging all the way gives all ${all0.length}`);
  r = await ds({ action: 'read', lists: ['bogus'] });
  check(!r.ok && /lists: some of/.test(r.error), 'lists names are checked');

  // ── 4. refusals change nothing ──
  const shot = async () => JSON.stringify((await ds({ action: 'read', limit: 100 })).result);
  const before = await shot();
  const dBefore = await undoDepth();
  const refuse = async (args, re, what) => { const x = await ds(args); check(!x.ok && re.test(x.error), `${what}: ${(x.error || JSON.stringify(x.result)).slice(0, 110)}`); };
  await refuse({ action: 'crop', box_plan: [0, 0, 5, 5] }, /too small/, 'a crop box under a fifth of an inch');
  await refuse({ action: 'crop', box_plan: [100, 100, 0, 0] }, /runs backwards/, 'a crop box the wrong way round');
  await refuse({ action: 'crop', box_plan: 'all of it' }, /four numbers/, 'a crop box that is not numbers');
  await refuse({ action: 'crop', box_plan: [1e6, 1e6, 1e6 + 500, 1e6 + 500] }, /holds no duct/, 'a crop with no duct in it');
  await refuse({ action: 'crop', view: 'nope', box_plan: [0, 0, 500, 500] }, /not a view of/, 'an unknown view id');
  await refuse({ action: 'crop' }, /box_plan.*or whole: true/, 'a crop with no box');
  await refuse({ action: 'table', kind: 'construction', rows: [{ system: 'SUPPLY', rect: 'CL 6' }] }, /come only from the job's specification/, 'leakage classes without the specification');
  await refuse({ action: 'table', kind: 'parts' }, /kind: one of construction, legend, pieces, changes/, 'a table kind that is not one');
  await refuse({ action: 'set_title', approved: 'XX' }, /are the person's/, 'a signature');
  await refuse({ action: 'set_number', piece: 'nope', number: 3 }, /not in the takeoff/, 'a piece that is not there');
  await refuse({ action: 'delete', ids: ['nothing'] }, /is not an item of/, 'an item that is not there');
  await refuse({ action: 'delete', remove_sheet: true }, /has one sheet|has \d+ items? on it/, 'a sheet with content');
  await refuse({ action: 'plan_view', scale: '1/16" = 1\'-0"' }, /not a scale the duct plans are drawn at/, 'a scale that is not offered');
  await refuse({ action: 'edit_view', labels: 'yes' }, /labels: true or false/, 'a flag that is not one');
  await refuse({ action: 'export', format: 'pdf' }, /path: the absolute file path/, 'an export with no path');
  check((await shot()) === before && (await undoDepth()) === dBefore, 'every refusal left the sheet and the timeline as they were');

  // ── 5. crop to a smaller box ──
  const xs = all0.map((p) => p.at_plan[0]).sort((a, b) => a - b);
  const midX = xs[Math.floor(xs.length / 2)];
  const [wx0, wy0, , wy1] = plan.whole_plan;
  const box = [wx0, wy0, midX, wy1];
  r = await ds({ action: 'crop', view: plan.id, box_plan: box });
  const inside = all0.filter((p) => p.at_plan[0] >= box[0] && p.at_plan[0] <= box[2] && p.at_plan[1] >= box[1] && p.at_plan[1] <= box[3]);
  check(r.ok && r.result.changed === true && JSON.stringify(r.result.view.crop_plan) === JSON.stringify(box.map((x) => Math.round(x * 100) / 100)), `crop to the left half (${r.ok ? JSON.stringify(r.result.view.crop_plan) : r.error})`);
  check(r.ok && r.result.pieces_inside.count === inside.length && inside.length > 0 && inside.length < all0.length, `the answer lists the pieces inside (${r.result?.pieces_inside?.count} of ${all0.length})`);
  check(r.ok && r.result.numbering.length >= 1 && r.result.numbering[0].left > 0 && /renumber/.test(r.result.renumber_hint), `and which pieces leave the sheet's numbering (${JSON.stringify(r.result?.numbering?.[0])})`);
  check(r.ok && r.result.size_paper[0] > 0 && r.result.size_paper[1] > 0, 'the cropped size on the paper is answered');
  const afterCrop = (await ds({ action: 'read', limit: 100, lists: ['pieces', 'views'] })).result;
  check(afterCrop.counts.pieces === inside.length && afterCrop.views[0].crop_plan[2] === Math.round(midX * 100) / 100, 'read now lists only the pieces the crop holds');
  r = await ds({ action: 'crop', view: plan.id, box_plan: box });
  check(r.ok && r.result.changed === false, 'the same crop again changes nothing');
  check((await undoDepth()) === dBefore + 1, 'the crop is one undo step');
  r = await tool('undo');
  check(r.ok && r.result.undone.length === 1 && /rop/.test(r.result.undone[0]), `undo takes back the crop (${JSON.stringify(r.result?.undone)})`);
  check((await ds({ action: 'read', lists: ['views'] })).result.views[0].crop_plan === null, 'read shows the old crop (none)');
  r = await tool('redo');
  check(r.ok && (await ds({ action: 'read', lists: ['views'] })).result.views[0].crop_plan?.length === 4, 'redo puts it back');

  // ── 6. table, renumber, set_number, edit_view, sheets, check, export ──
  r = await ds({ action: 'table', kind: 'construction' });
  check(r.ok && r.result.table.kind === 'construction' && r.result.table.rows >= 1 && r.result.table.size_paper[0] > 5 && r.result.table.at_paper.length === 2 && /specification/.test(r.result.note), `table construction (${r.ok ? `${r.result.table.rows} row(s), ${r.result.placed}` : r.error})`);
  const tables = (await ds({ action: 'read', lists: ['tables'] })).result;
  check(tables.counts.tables === 1 && tables.tables[0].kind === 'construction' && tables.tables[0].rows === r.result.table.rows, 'read lists the table');
  r = await ds({ action: 'table', kind: 'construction' });
  check(!r.ok && /has a construction table already/.test(r.error) && /delete/.test(r.error), 'a second one is refused with the fix');
  r = await ds({ action: 'table', kind: 'legend', at_paper: [3, 3] });
  check(r.ok && JSON.stringify(r.result.table.at_paper) === '[3,3]', 'a legend where it was asked');
  r = await ds({ action: 'table', kind: 'pieces', at_paper: [35, 47] });
  check(!r.ok && /off the 36 x 48 in paper/.test(r.error), `a table that would run off the paper is refused (${r.ok ? JSON.stringify(r.result.table) : r.error})`);
  r = await ds({ action: 'renumber' });
  const nIn = inside.filter((p) => p.made_in_shop).length;
  check(r.ok && r.result.renumbered.length === 1 && r.result.renumbered[0].pieces === nIn, `renumber numbers the sheet again (${JSON.stringify(r.result?.renumbered)})`);
  const nums = (await ds({ action: 'read', limit: 100, lists: ['pieces'] })).result.pieces.filter((p) => p.number != null);
  check(nums.length === nIn && Math.min(...nums.map((p) => p.number)) === 1 && Math.max(...nums.map((p) => p.number)) === nIn, `numbers 1 to ${nIn}`);
  const [pa, pb] = nums;
  r = await ds({ action: 'set_number', piece: pa.id, number: pb.number });
  check(!r.ok && /is piece .* already/.test(r.error) && /allow_duplicate/.test(r.error), `a number another piece has is refused with the fix (${r.error})`);
  r = await ds({ action: 'set_number', piece: pa.id, number: `${nIn + 5}` });
  check(r.ok && r.result.number === nIn + 5 && r.result.was === pa.number, 'set_number to a free number');
  r = await ds({ action: 'set_number', piece: pa.id, number: pb.number, allow_duplicate: true });
  check(r.ok && r.result.duplicate_of === pb.id, 'allow_duplicate says which it shares with');
  r = await ds({ action: 'edit_view', view: plan.id, detail: 'coarse' });
  check(r.ok && r.result.changed === true && r.result.view.detail === 'coarse', 'edit_view: single line');
  r = await ds({ action: 'edit_view', view: plan.id, detail: 'coarse' });
  check(r.ok && r.result.changed === false, 'the same again: changed false, no undo step');
  r = await ds({ action: 'edit_view', view: plan.id, detail: 'medium' });
  check(r.ok && r.result.view.detail === 'medium', 'edit_view: back to double line');
  r = await ds({ action: 'add_sheet', name: 'Roof', title: 'ROOF DUCTWORK', dwg_no: 'SD-109' });
  check(r.ok && r.result.sheet.name === 'Roof' && r.result.sheets === sheetNames.length + 1, 'add_sheet');
  r = await ds({ action: 'set_title', title: 'ROOF DUCTWORK 2', drawn: 'YY' });
  check(r.ok && r.result.changed === true && r.result.title.title === 'ROOF DUCTWORK 2' && r.result.title.dwg_no === 'SD-109', 'set_title');
  r = await ds({ action: 'plan_view', scale: '1/8" = 1\'-0"', label: 'ROOF PLAN' });
  check(r.ok && r.result.view.scale === '1/8" = 1\'-0"' && r.result.view.type === 'plan' && r.result.fits_drawing_area === true, 'plan_view puts the takeoff on the new sheet at 1/8"');
  r = await ds({ action: 'crop', box_plan: [wx0, wy0, midX, wy1] });
  check(r.ok && r.result.changed === true, `a crop on the second sheet (${r.ok ? JSON.stringify(r.result.numbering) : r.error})`);
  r = await ds({ action: 'delete', sheet: 'Roof', ids: [(await ds({ action: 'read', sheet: 'Roof', lists: ['views'] })).result.views[0].id] });
  check(r.ok && r.result.removed.views === 1, 'delete the plan view');
  r = await ds({ action: 'delete', sheet: 'Roof', remove_sheet: true });
  check(r.ok && r.result.removed.name === 'Roof' && r.result.sheets === sheetNames.length, 'the empty sheet goes (a sheet with content would be refused)');

  r = await ds({ action: 'check', sheet: 1, limit: 2 });
  check(r.ok && Array.isArray(r.result.problems) && Array.isArray(r.result.passed) && typeof r.result.total === 'number' && r.result.counts && r.result.problems.length <= 2 && r.result.problems.every((p) => p.key && p.severity && p.text), `check: ${r.result?.total} problem(s) (${JSON.stringify(r.result?.counts)}), ${r.result?.passed?.length} passed`);
  if (r.ok && r.result.total > 2) {
    const next = await ds({ action: 'check', sheet: 1, limit: 2, offset: r.result.next_offset });
    check(next.ok && next.result.problems[0].key !== r.result.problems[0].key, 'check pages');
  }
  const pdf = path.join(work, 'shop.pdf');
  r = await ds({ action: 'export', format: 'pdf', path: pdf });
  check(r.ok && fs.existsSync(pdf) && r.result.bytes > 1000, `export pdf (${r.ok ? `${r.result.bytes} bytes` : r.error})`);
  const size = execFileSync('pdfinfo', [pdf], { encoding: 'utf8' }).match(/Page size:\s+([\d.]+) x ([\d.]+) pts/);
  check(!!size && Math.round(+size[1]) === 2592 && Math.round(+size[2]) === 3456, `36 x 48 pages (${size?.[0]})`);
  const text = execFileSync('pdftotext', [pdf, '-'], { encoding: 'utf8' });
  check(/DUCT CONSTRUCTION AND LEAKAGE CLASSES/.test(text) && /DUCTWORK PLAN/.test(text), 'the table and the plan are in the PDF');
  r = await ds({ action: 'export', format: 'pdf', path: pdf });
  check(!r.ok && /already exists/.test(r.error), 'never over a file without overwrite');

  // ── 7. undo takes the changes back, the crop with them ──
  const stepsSinceCrop = (await undoDepth()) - dBefore - 1;
  r = await tool('undo', { steps: stepsSinceCrop + 1 });
  check(r.ok && r.result.undone.some((l) => /rop duct plan/.test(l)), `undo walks back to before the crop (${r.result?.undone?.length} steps)`);
  const v1 = (await ds({ action: 'read', lists: ['views', 'tables'] })).result;
  check(v1.views[0].crop_plan === null && v1.counts.tables === 0 && v1.sheet.number === 1, 'read shows the old crop and no table');

  // ── 8. (0.90.0) the job's spec: read_spec through AlmostPDF's gates, accept_spec, spec ──
  const specFile = path.join(work, 'Made-up Spec.pdf');
  fs.writeFileSync(specFile, await specPdf(specText('a-schedule.txt')));
  r = await ds({ action: 'spec' });
  check(r.ok && r.result.spec_values.length === 0 && /no spec values yet/.test(r.result.note), 'spec: the job holds none yet');
  r = await ds({ action: 'accept_spec' });
  check(!r.ok && /call read_spec with the absolute path/.test(r.error), `accept_spec before read_spec says what to do (${(r.error || '').slice(0, 80)})`);
  r = await ds({ action: 'read_spec', path: 'Made-up Spec.pdf' });
  check(!r.ok && /must be absolute/.test(r.error), `a relative path is refused (${(r.error || '').slice(0, 80)})`);
  r = await ds({ action: 'read_spec', path: specFile });
  const S = r.result || {};
  check(r.ok && S.file === 'Made-up Spec.pdf' && S.pages === 4 && S.sections_read?.length === 3, `read_spec: the file, its pages, its sections (${r.ok ? S.sections_read.join(' | ') : r.error})`);
  const fnd = (what) => (S.findings || []).find((x) => x.what === what) || {};
  const up = fnd('Supply upstream of the VAV boxes');
  check(up.to === 'row:SUPPLY UPSTREAM OF VAV BOXES' && up.ticked && up.page === 1 && up.page_label === '23 31 13 - 1' && /Pressure Class: Positive 3-inch wg/.test(up.spec_words) && up.places.includes('all'), `a finding: where it goes, ticked, its page and the spec's words (${up.value})`);
  check(/no return row/.test(fnd('Return').left_out || ''), `return left out, saying why (${fnd('Return').left_out})`);
  check(S.table_after?.find((x) => x.system === 'SUPPLY UPSTREAM OF VAV BOXES')?.test === '3" W.C.' && /^LEAKAGE TEST PER SPECIFICATION SECTION 23 31 13/.test(S.note_under_table || ''), 'the table as accept_spec would leave it, and the note under it');
  r = await ds({ action: 'accept_spec', findings: [{ id: 'bogus' }] });
  check(!r.ok && /is not one read_spec found/.test(r.error), 'an unknown finding refused');
  const damper = fnd('Volume dampers');
  r = await ds({ action: 'accept_spec', findings: [{ id: damper.id, to: 'row:SUPPLY DOWNSTREAM OF VAV BOXES' }] });
  check(!r.ok && /to: one of "job", ""/.test(r.error), `a place not its own refused (${(r.error || '').slice(0, 80)})`);
  const d8 = await undoDepth();
  r = await ds({ action: 'accept_spec', findings: [{ id: damper.id, on: false }] });
  check(r.ok && r.result.accepted.length === 5 && !r.result.accepted.some((x) => x.what === 'Volume dampers') && (await undoDepth()) === d8 + 1, `accept_spec takes what is ticked, one undo step (${r.ok ? r.result.accepted.map((x) => x.what).join(', ') : r.error})`);
  check(r.ok && r.result.spec_values.some((x) => x.what === 'LONGEST FLEX' && x.value === '5\'-0"' && x.page === 4), 'the job holds the flex length, with its page');
  r = await ds({ action: 'spec' });
  check(r.ok && r.result.file === 'Made-up Spec.pdf' && r.result.spec_values.length >= 5, `spec: what the job holds (${r.result?.spec_values?.length})`);
  r = await ds({ action: 'table', kind: 'construction' });
  check(r.ok && /filled from the job's spec values/.test(r.result.note), 'a construction table placed now comes filled');
  const ctRows = await cad.evaluate(() => window.jdcad.drawingWs.sheet.tables.find((x) => x.kind === 'construction')?.rows);
  check(ctRows?.find((x) => x.system === 'SUPPLY UPSTREAM OF VAV BOXES')?.rect === '6', `its rows hold the spec's leakage classes (${JSON.stringify(ctRows?.[0])})`);
  r = await ds({ action: 'accept_spec', findings: [{ id: damper.id, on: false }] });
  check(!r.ok && /Nothing to accept/.test(r.error), `the same again: nothing to accept (${(r.error || '').slice(0, 60)})`);
  const errs = logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|automation drawing_sheet/.test(l));
  check(errs.length === 0, `no page errors (${errs.slice(0, 4).join(' | ')})`);
  await client.close();
} catch (err) {
  check(false, `driver: ${err.stack || err}`);
  console.log(app.log.slice(-3000));
} finally {
  try { app.kill('SIGKILL'); } catch { /* gone */ }
  try { await Promise.race([browser?.close(), sleep(3000)]); } catch { /* gone */ }
  await new Promise((r) => { if (app.exitCode !== null) r(); else { app.once('exit', r); setTimeout(r, 8000); } });
  for (const dir of [profile, work]) { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (e) { console.log(`(the temp folder ${dir} stays: ${e.code})`); } }
}
console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
