// (0.118.0 c118v) A part drawing laid out through AI control (the drawing_layout tool, drawing_symbols' aux_view, create_drawing's
// heading) through the real chain: Electron AlmostCAD (throw-away profile) -> its loopback endpoint -> the MCP bridge Electron runs as
// Node. A made-up 6 ft x 4 ft steel skid with a 1/4 in deck; every action of drawing_layout, checked WHERE it lands on the drawn sheet
// (the SVG the DRAWING workspace shows: view places, scales, captions, the SCALE line, balloons, the note, the title block and logo);
// each write ONE undo step, a refusal changes nothing and says the fix; then the GUI's side of the same fields (Edit's Scale under
// label for a section, the text window's Bold, Base View's Contents).
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-drawing-layout.mjs       (needs `node build.mjs` first)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { freeSpot } from '../src/drawings/layoutops.js';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-dwlay-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-dwlay-work-'));
const docs = path.join(work, 'Documents');
fs.mkdirSync(docs);
const logoFile = path.join(work, 'shop logo.png');
fs.writeFileSync(logoFile, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
const infoFile = path.join(profile, 'automation.json');
const script = path.join(profile, 'mcp', 'jdcad-mcp.cjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 200) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };
const readInfo = () => { try { return JSON.parse(fs.readFileSync(infoFile, 'utf8')); } catch { return null; } };
const near = (a, b, e = 0.02) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= e;
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark' }));
fs.writeFileSync(path.join(profile, 'hub.json'), JSON.stringify({ showHome: true }));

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

  const client = new Client({ name: 'electron-drawing-layout-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: ELECTRON, args: [script], stderr: 'pipe', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', JDCAD_AUTOMATION_FILE: infoFile } }));
  const tool = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 240000 });
    const text = r.content.find((c) => c.type === 'text')?.text;
    if (r.isError) return { ok: false, error: text };
    let result = null;
    try { result = text ? JSON.parse(text) : null; } catch { result = text; }
    return { ok: true, result };
  };
  const undoDepth = () => cad.evaluate(() => window.jdcad.doc.history.undoStack.length);
  const lastUndo = () => cad.evaluate(() => window.jdcad.doc.history.undoStack.at(-1)?.label);
  const dl = (args) => tool('drawing_layout', args);
  const step = async (label, args, expect = () => true, { name = 'drawing_layout', undo = null } = {}) => {
    const d0 = await undoDepth();
    const x = await tool(name, args);
    const d1 = await undoDepth();
    const good = x.ok && expect(x.result);
    check(good && d1 === d0 + 1 && (!undo || (await lastUndo()) === undo), `${label}${x.ok ? '' : ` (${x.error})`} - one undo step${undo ? ` "${undo}"` : ''}`);
    if (x.ok && !good) console.log('   answer: ' + JSON.stringify(x.result).slice(0, 900));
    return x.ok ? x.result : null;
  };
  const refuse = async (args, re, what, name = 'drawing_layout') => { const d0 = await undoDepth(); const x = await tool(name, args); check(!x.ok && re.test(x.error) && (await undoDepth()) === d0, `${what}: ${(x.error || JSON.stringify(x.result)).slice(0, 170)}`); return x; };
  // what the DRAWING workspace drew: a view's lines box, its caption words; balloons, notes, the heading, the title block
  const drawn = () => cad.evaluate(() => {
    const w = window.jdcad.drawingWs;
    const svg = w.paperEl.querySelector('svg');
    const box = (el) => { try { const b = el.getBBox(); return [b.x, b.y, b.x + b.width, b.y + b.height]; } catch { return null; } };
    const views = {};
    for (const g of svg.querySelectorAll('g[data-kind="view"][data-id]')) {
      const id = g.getAttribute('data-id');
      const vis = g.querySelector('path.visible');
      views[id] = { lines: vis ? box(vis) : null, texts: [...g.querySelectorAll(':scope > text')].map((t) => ({ text: t.textContent, x: Number(t.getAttribute('x')), y: Number(t.getAttribute('y')) })) };
    }
    const balloons = [...svg.querySelectorAll('g[data-kind="balloon"]')].map((g) => { const c = g.querySelector('circle.bubble'); return { id: g.getAttribute('data-id'), cx: Number(c?.getAttribute('cx')), cy: Number(c?.getAttribute('cy')), text: g.querySelector('text')?.textContent }; });
    const notes = [...svg.querySelectorAll('g[data-kind="note"]')].map((g) => ({ id: g.getAttribute('data-id'), lines: [...g.querySelectorAll('text')].map((t) => ({ text: t.textContent, x: Number(t.getAttribute('x')), y: Number(t.getAttribute('y')), size: Number(t.getAttribute('font-size')), bold: t.getAttribute('font-weight') === 'bold' })) }));
    const tb = svg.querySelector('g[data-kind="titleblock"]');
    const texts = [...svg.querySelectorAll('text')].map((t) => t.textContent);
    return { views, balloons, notes, tbTexts: tb ? [...tb.querySelectorAll('text')].map((t) => t.textContent) : [], tbImage: !!tb?.querySelector('image'), texts };
  });
  const stored = (id) => cad.evaluate((vid) => JSON.parse(JSON.stringify(window.jdcad.drawingWs.sheet.views.find((v) => v.id === vid) || null)), id);
  const viewByLabel = async (label) => (await dl({ action: 'list' })).result.views.find((v) => v.label === label);

  // ── 1. listed; nothing to work on yet ──
  const { tools } = await client.listTools();
  const t = tools.find((x) => x.name === 'drawing_layout');
  check(tools.length === 65 /* 50 + 0.113.0: scripts, drawing_symbols, scene_light, render_to_file, storyboard, publish_video, surface_analysis, form; 0.116.0: cut; 0.117.0: print, cam; 0.118.0: drawing_layout; the bridge +2; 0.125.0: almostvector */ && !!t && t.inputSchema.properties.action.enum.length === 7, `drawing_layout is listed (${tools.length} tools)`);
  await refuse({ action: 'list' }, /no drawings \(create_drawing makes one\)/, 'no drawing yet');

  // ── 2. a made-up skid: a 72 x 48 x 4 frame and a 1/4 deck on it ──
  let r = await tool('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'f', corner: [0, 0], size: [72, 48] }] });
  r = await tool('add_feature', { command: 'extrude', inputs: { profiles: { sketch: r.result.sketch }, d1: '4 in', op: 'new' } });
  await tool('rename', { body: 'Body1', name: 'Skid Frame' });
  await tool('add_feature', { command: 'plane.offset', inputs: { plane: 'XY', d: '4 in' }, name: 'Up4' });
  r = await tool('create_sketch', { plane: { plane: 'Up4' }, geometry: [{ type: 'rectangle', id: 'd', corner: [0, 0], size: [72, 48] }] });
  r = await tool('add_feature', { command: 'extrude', inputs: { profiles: { sketch: r.result.sketch }, d1: '1/4 in', op: 'new' } });
  await tool('rename', { body: 'Body2', name: 'Deck' });
  const st = await tool('get_state');
  check(st.ok && st.result.bodies.map((b) => b.name).join(',') === 'Skid Frame,Deck', 'the skid: Skid Frame and Deck');

  // ── 3. create_drawing: the heading does not repeat the project ──
  r = await tool('create_drawing', { name: 'Skid', project: 'P1', title: 'P1 SKID 03', parts_list: true });
  check(r.ok, `create_drawing${r.ok ? '' : `: ${r.error}`}`);
  let D = await drawn();
  check(D.texts.includes('P1 SKID 03') && !D.texts.some((x) => /P1 P1/.test(x)), `the heading reads P1 SKID 03, not P1 P1 SKID 03 (${D.texts.filter((x) => /SKID/.test(x)).join(' | ')})`);

  // ── 4. list ──
  let L = (await dl({ action: 'list' })).result;
  check(L.views.length === 4 && L.views.map((v) => v.label).join(',') === 'FRONT VIEW,TOP VIEW,SIDE VIEW,ISO VIEW', `list: the four views (${L.views.map((v) => v.label)})`);
  const front = L.views[0];
  check(front.kind === 'base' && front.orientation === 'front' && Array.isArray(front.at_paper) && /^1:/.test(front.scale) && front.scale_own === true && front.children.length === 3, `list: FRONT VIEW base, at ${front.at_paper}, ${front.scale}, children ${front.children}`);
  check(L.views[1].parent?.label === 'FRONT VIEW' && L.views[1].direction === 'top' && L.views[1].scale_own === false, 'list: TOP VIEW projected off FRONT VIEW, its scale the parent\'s');
  check(L.title_block.project === 'P1' && L.title_block.title === 'P1 SKID 03' && L.title_block.heading === 'P1 SKID 03' && L.title_block.scale_auto === true, `list: the title block (${JSON.stringify(L.title_block).slice(0, 200)})`);
  check(L.parts_list.length === 2 && L.parts_list.every((x) => x.item && x.qty === 1), `list: the parts list (${JSON.stringify(L.parts_list)})`);
  check(Array.isArray(L.drawing_area_paper) && L.paper === '17 x 11 in', 'list: the paper and its drawing area');

  // ── 5. refusals change nothing ──
  await refuse({ action: 'dance' }, /action: list, add_view/, 'an unknown action lists the actions');
  await refuse({ action: 'edit_view', view: 'TOP VIEW', scale: '1:8' }, /takes FRONT VIEW's scale.*change FRONT VIEW's/, 'a projected view\'s scale says to change its parent\'s');
  await refuse({ action: 'edit_view', view: 'NOPE', scale: '1:8' }, /not a view of this sheet \(FRONT VIEW/, 'a view that is not there lists the views');
  await refuse({ action: 'edit_view', view: 'FRONT VIEW', scale: 'huge' }, /scale: a scale such as "1:4"/, 'a scale that is no scale');
  await refuse({ action: 'edit_view', view: 'FRONT VIEW' }, /Nothing to change/, 'nothing to change');
  await refuse({ action: 'edit_view', view: 'FRONT VIEW', at_paper: [16.5, 5] }, /would run off the 17 x 11 sheet/, 'a place off the sheet');
  await refuse({ action: 'delete_view', view: 'FRONT VIEW' }, /TOP VIEW, SIDE VIEW, ISO VIEW depend on FRONT VIEW: pass with_dependents: true/, 'deleting a parent asks for with_dependents');
  await refuse({ action: 'add_view', kind: 'section', parent: 'TOP VIEW', look: 'left' }, /through .* or plane/, 'a section with no cut line');
  await refuse({ action: 'add_view', kind: 'section', parent: 'TOP VIEW', plane: { point: [36, 24, 2], normal: [0, 0, 1] }, look: 'left' }, /edge on/, 'a cutting plane the view does not see edge on');
  await refuse({ action: 'add_view', kind: 'section', parent: 'TOP VIEW', plane: { point: [36, 24, 2], normal: [1, 0, 0] }, look: 'up' }, /along the cut line/, 'a section looking along its line');
  await refuse({ action: 'add_view', kind: 'projected', parent: 'FRONT VIEW', direction: 'sideways' }, /direction: where it goes/, 'a projected view with no side');
  await refuse({ action: 'add_view', kind: 'base', bodies: ['Nope'] }, /bodies\[0\]: No body named "Nope"/, 'a base view of a body that is not there');
  await refuse({ action: 'note', text: 'X', at_paper: [1, 1], height: 0.3 }, /height: .*0\.1, 0\.125, 0\.18, 0\.25, 0\.5/, 'a note height the Text window does not offer');
  await refuse({ action: 'title_block', fields: { colour: 'red' } }, /fields\.colour: not a title block field/, 'a title block field that is not one');
  await refuse({ action: 'balloon', view: 'FRONT VIEW', item: 9 }, /item: 9 is not a row of the parts list \(1, 2\)/, 'a balloon for an item that is not there');

  // ── 6. edit_view: scale and place; the child views follow; a lined-up view keeps to its line ──
  await step('FRONT VIEW to 1:24', { action: 'edit_view', view: 'FRONT VIEW', scale: '1:24' }, (x) => x.view.scale === '1:24' && x.children.every((c) => c.kind === 'detail' || c.scale === '1:24'), { undo: 'Edit view' });
  const before = (await dl({ action: 'list' })).result.views;
  const fr0 = before[0], top0 = before[1], side0 = before[2];
  await step('FRONT VIEW moved to 4, 7.25', { action: 'edit_view', view: 'FRONT VIEW', at_paper: [4, 7.25] }, (x) => near(x.view.at_paper[0], 4) && near(x.view.at_paper[1], 7.25));
  let after = (await dl({ action: 'list' })).result.views;
  const dx = 4 - fr0.at_paper[0], dy = 7.25 - fr0.at_paper[1];
  check(near(after[1].at_paper[0], top0.at_paper[0] + dx) && near(after[1].at_paper[1], top0.at_paper[1] + dy) && near(after[2].at_paper[0], side0.at_paper[0] + dx) && near(after[2].at_paper[1], side0.at_paper[1] + dy), 'its projected views moved with it, as a drag moves them');
  D = await drawn();
  const fl = D.views[fr0.id].lines;
  check(fl && near((fl[0] + fl[2]) / 2, 4, 0.05) && near(fl[2] - fl[0], 72 / 24, 0.03), `drawn: FRONT VIEW's lines centered at x 4, 72" wide at 1:24 = 3" (${fl?.map((v) => v.toFixed(3))})`);
  const sideMove = await step('SIDE VIEW moved: it stays in line with FRONT VIEW', { action: 'edit_view', view: 'SIDE VIEW', at_paper: [11.5, 3] }, (x) => near(x.view.at_paper[0], 11.5) && near(x.view.at_paper[1], 7.25) && /kept in line/.test(x.note || ''));
  void sideMove;

  // ── 7. add_view: a base view of the frame only, a projected view off it, a section through a plane, a detail ──
  const plan = await step('a base view of the frame only (FRAMING PLAN) at 8.5, 3.5', { action: 'add_view', kind: 'base', orientation: 'top', bodies: ['Skid Frame'], label: 'FRAMING PLAN', at_paper: [8.5, 3.5], scale: '1:24' }, (x) => x.view.kind === 'base' && x.view.bodies.join() === 'Skid Frame' && near(x.view.at_paper[0], 8.5), { undo: 'Base View' });
  D = await drawn();
  const pl = D.views[plan.added];
  check(pl && near((pl.lines[0] + pl.lines[2]) / 2, 8.5, 0.05) && near((pl.lines[1] + pl.lines[3]) / 2, 3.5, 0.05) && near(pl.lines[2] - pl.lines[0], 3, 0.03) && near(pl.lines[3] - pl.lines[1], 2, 0.03), `drawn: FRAMING PLAN 3" x 2" about 8.5, 3.5 (${pl?.lines?.map((v) => v.toFixed(3))})`);
  check(pl.texts.some((x) => x.text === 'FRAMING PLAN' && near(x.x, 8.5, 0.05) && (x.y > pl.lines[3] || x.y < pl.lines[1])), `drawn: its caption FRAMING PLAN centered under or over it (${JSON.stringify(pl.texts)})`);
  const proj = await step('a projected view off FRAMING PLAN, below it, placed by itself', { action: 'add_view', kind: 'projected', parent: 'FRAMING PLAN', direction: 'bottom' }, (x) => x.view.kind === 'projected' && x.view.bodies.join() === 'Skid Frame' && near(x.view.at_paper[0], 8.5), { undo: 'Projected View' });
  check(proj && proj.view.at_paper[1] > 3.5 + 1, `it sits below its parent, lined up (${proj?.view.at_paper})`);
  check((await stored(proj.added)).bodies?.join() === (await stored(plan.added)).bodies?.join(), 'it shows its parent\'s bodies (stored on the view)');
  const sec = await step('a section through the plane x = 36 of FRAMING PLAN, looking left', { action: 'add_view', kind: 'section', parent: 'FRAMING PLAN', plane: { point: [36, 24, 2], normal: [1, 0, 0] }, look: 'left' }, (x) => x.view.kind === 'section' && x.view.section.letter === 'A' && x.view.label === 'SECTION A-A' && near(x.view.at_paper[1], 3.5), { undo: 'Section View' });
  check(sec && sec.view.at_paper[0] > 8.5 + 1.5, `it goes on the side it is looked from (right of the plan), in line (${sec?.view.at_paper})`);
  D = await drawn();
  check(D.views[sec.added].texts.map((x) => x.text).join('|') === 'SECTION A-A|SCALE 1:24', `drawn: SECTION A-A with its SCALE line (${D.views[sec.added].texts.map((x) => x.text)})`);
  const s1 = await stored(sec.added);
  check(Math.abs(s1.section.a[0] - 36) < 1e-6 && Math.abs(s1.section.b[0] - 36) < 1e-6 && s1.section.toward[0] > 36, `stored as the Section View command stores it: a line at x 36, seen from its right (${JSON.stringify(s1.section)})`);
  const det = await step('DETAIL B of the frame\'s corner, at 2.5, 9', { action: 'add_view', kind: 'detail', parent: 'FRONT VIEW', center: [0, 0, 2], radius: 3, at_paper: [2.5, 9] }, (x) => x.view.kind === 'detail' && x.view.detail.letter === 'B' && x.view.label === 'DETAIL B' && near(x.view.at_paper[0], 2.5) && x.view.scale_own, { undo: 'Detail View' });
  check(det && /^1:[0-9]+$/.test(det.view.scale) && det.view.scale_number >= 2 / 24 - 1e-9, `the detail is drawn bigger than its parent (${det?.view.scale})`);

  // ── 8. labels: the text, the SCALE line on its own, where the label sits ──
  await step('the SCALE line off under SECTION A-A (its label stays)', { action: 'edit_view', view: 'SECTION A-A', show_scale: false }, (x) => x.view.show_scale === false && x.view.show_label === true);
  D = await drawn();
  check(D.views[sec.added].texts.map((x) => x.text).join('|') === 'SECTION A-A', `drawn: SECTION A-A without its SCALE line (${D.views[sec.added].texts.map((x) => x.text)})`);
  await step('the label moved: 0, 1.5 under DETAIL B\'s place; new words', { action: 'edit_view', view: 'DETAIL B', label_at: [0, 1.5], label: 'DETAIL B CORNER' }, (x) => x.view.label_offset?.join() === '0,1.5');
  D = await drawn();
  const dlab = D.views[det.added].texts.find((x) => x.text === 'DETAIL B CORNER');
  check(dlab && near(dlab.x, 2.5) && near(dlab.y, 10.5, 0.05), `drawn: DETAIL B CORNER at 2.5, 10.5 (${JSON.stringify(D.views[det.added].texts)})`);
  check((await stored(det.added)).labelOff?.join() === '0,1.5', 'stored as a drag stores it (labelOff)');
  await step('the label back where AlmostCAD puts it', { action: 'edit_view', view: 'DETAIL B CORNER', label_at: 'auto' }, (x) => x.view.label_offset === null);
  const same = await tool('drawing_layout', { action: 'edit_view', view: 'DETAIL B CORNER', label_at: 'auto' });
  check(same.ok && same.result.unchanged === true, 'the same again: unchanged, no undo step');

  // ── 9. per-view hidden bodies ──
  await step('TOP VIEW leaves the deck out', { action: 'edit_view', view: 'TOP VIEW', hide_bodies: ['Deck'] }, (x) => x.view.hidden_bodies.map((b) => b.name).join() === 'Deck');
  const tv = await stored(top0.id);
  const deckId = await cad.evaluate(() => [...window.jdcad.vp.bodies.keys()].find((id) => window.jdcad.doc.bodyState(id).name === 'Deck'));
  check(JSON.stringify(tv.hideBodies) === JSON.stringify([deckId]), `stored on the view as hideBodies: [bodyId] (${JSON.stringify(tv.hideBodies)})`);
  const allH = await step('every body of TOP VIEW hidden: allowed, as in the GUI, and said', { action: 'edit_view', view: 'TOP VIEW', hide_bodies: ['Skid Frame'] }, (x) => /every body TOP VIEW shows is hidden/.test(x.note || '') && x.view.error && /Every body is hidden/.test(x.view.error));
  void allH;
  await step('the frame shown again', { action: 'edit_view', view: 'TOP VIEW', show_bodies: ['Skid Frame'] }, (x) => x.view.hidden_bodies.map((b) => b.name).join() === 'Deck' && x.view.hidden_list === 'its own');
  // a parent's change: SIDE VIEW (no list of its own) follows FRONT VIEW live; TOP VIEW's own list agreed (Deck hidden) and keeps it
  await step('FRONT VIEW leaves the deck out', { action: 'edit_view', view: 'FRONT VIEW', hide_bodies: ['Deck'] }, (x) => x.view.hidden_list === 'its own');
  let LL = (await dl({ action: 'list' })).result.views;
  const sideNow = LL.find((v) => v.label === 'SIDE VIEW');
  check(sideNow.hidden_list === 'from its parent' && sideNow.hidden_bodies.map((b) => b.name).join() === 'Deck', `SIDE VIEW follows FRONT VIEW: Deck left out, from its parent (${JSON.stringify(sideNow.hidden_bodies)} ${sideNow.hidden_list})`);
  await step('FRONT VIEW shows all again', { action: 'edit_view', view: 'FRONT VIEW', show_bodies: 'all' }, (x) => x.view.hidden_bodies.length === 0);
  LL = (await dl({ action: 'list' })).result.views;
  check(LL.find((v) => v.label === 'SIDE VIEW').hidden_bodies.length === 0 && LL.find((v) => v.label === 'TOP VIEW').hidden_bodies.length === 0, 'the change carried on: SIDE VIEW follows, TOP VIEW (which agreed) shows the deck again');
  await step('TOP VIEW leaves the deck out again', { action: 'edit_view', view: 'TOP VIEW', hide_bodies: ['Deck'] }, (x) => x.view.hidden_bodies.map((b) => b.name).join() === 'Deck');
  const topDrawn = await cad.evaluate(([vid, did]) => { const d = window.jdcad.drawingWs.viewData.get(vid); return { n: d?.bodies?.length, deck: !!d?.bodies?.some((b) => b.id === did) }; }, [top0.id, deckId]);
  check(topDrawn.n === 1 && !topDrawn.deck, `drawn: TOP VIEW is drawn from the frame alone (${JSON.stringify(topDrawn)})`);
  await refuse({ action: 'edit_view', view: 'FRAMING PLAN', hide_bodies: ['Deck'] }, /Deck is not in FRAMING PLAN \(it shows Skid Frame\)/, 'a body the view does not show');
  await refuse({ action: 'edit_view', view: 'DETAIL B CORNER', hide_bodies: ['Deck'] }, /detail view shows its parent's lines/, 'hiding in a detail view');
  check(await cad.evaluate(() => JSON.stringify(window.jdcad.doc.data.drawings).includes('"hideBodies"')), 'it is in the design file\'s data');

  // ── 10. balloons ──
  const b1 = await step('a balloon for item 1 on SIDE VIEW at 13.5, 6', { action: 'balloon', view: 'SIDE VIEW', item: 1, at_paper: [13.5, 6] }, (x) => x.balloons.length === 1, { undo: 'Balloon' });
  D = await drawn();
  const bl = D.balloons.find((x) => x.id === b1.added);
  check(bl && near(bl.cx, 13.5) && near(bl.cy, 6) && bl.text === '1', `drawn: balloon 1 at 13.5, 6 (${JSON.stringify(bl)})`);
  await step('its words overridden, then moved', { action: 'balloon', op: 'edit', id: b1.added, text: '1A', at_paper: [14, 5.5] }, (x) => x.balloons[0].text === '1A' && near(x.balloons[0].at_paper[0], 14), { undo: 'Edit balloon' });
  const auto = await step('Auto Balloon on FRONT VIEW', { action: 'balloon', op: 'auto', view: 'FRONT VIEW' }, (x) => x.added === 2 && x.balloons.length === 3, { undo: 'Auto Balloon' });
  check(auto?.balloons.filter((x) => x.view === 'FRONT VIEW').map((x) => x.item).sort().join() === '1,2', 'one balloon a parts list row');
  await step('a balloon deleted', { action: 'balloon', op: 'delete', ids: [b1.added] }, (x) => x.removed === 1 && x.balloons.length === 2, { undo: 'Delete' });

  // ── 11. the title block and the logo ──
  await step('Drawn, Date, a typed Scale', { action: 'title_block', fields: { drawn: 'AB', date: '11/24/2026', scale: '1:24 (U.N.O.)' } }, (x) => x.title_block.drawn === 'AB' && x.title_block.scale === '1:24 (U.N.O.)' && x.title_block.scale_auto === false, { undo: 'Title block' });
  D = await drawn();
  check(D.tbTexts.includes('AB') && D.tbTexts.includes('11/24/2026') && D.tbTexts.includes('1:24 (U.N.O.)'), `drawn: the title block shows AB, 11/24/2026, 1:24 (U.N.O.) (${D.tbTexts.join(' | ').slice(0, 300)})`);
  await step('Scale back on auto; a new title: the heading follows it', { action: 'title_block', fields: { scale: 'auto', title: 'SKID 03 FRAME' } }, (x) => x.title_block.scale_auto === true && x.title_block.heading === 'P1 SKID 03 FRAME');
  const d0 = await undoDepth();
  r = await dl({ action: 'title_block', fields: { logo: logoFile, company: 'MADE-UP SHOP' } });
  check(r.ok && /a picture/.test(r.result.title_block.logo) && r.result.title_block.company === 'MADE-UP SHOP' && (await undoDepth()) === d0, `the logo from a .png on this PC, kept in the preferences as the Title Block window keeps it (no undo step) (${r.ok ? r.result.title_block.logo : r.error})`);
  check(await cad.evaluate(() => /^data:image\/png;base64,/.test(window.jdcad.prefs.drawingLogo)), 'prefs.drawingLogo is the picture');
  D = await drawn();
  check(D.tbImage && D.tbTexts.includes('MADE-UP SHOP'), 'drawn: the logo and the company in the title block');
  await refuse({ action: 'title_block', fields: { logo: path.join(work, 'missing.png') } }, /fields\.logo: missing\.png was not found/, 'a logo file that is not there');
  await refuse({ action: 'title_block', fields: { logo: path.join(work, 'notes.txt') } }, /fields\.logo: an absolute path to a \.png, \.jpg or \.svg/, 'a logo that is no picture');
  r = await dl({ action: 'title_block', fields: { logo: '' } });
  check(r.ok && r.result.title_block.logo === null && !(await drawn()).tbImage, 'logo "" takes it off');

  // ── 12. a free note: a bold heading ──
  const n1 = await step('a bold note, two lines, 1/4 tall at 0.75, 1.6', { action: 'note', text: 'FRAMING PLAN\nDECK NOT SHOWN', at_paper: [0.75, 1.6], height: 0.25, bold: true }, (x) => x.notes.length === 1 && x.notes[0].bold === true, { undo: 'Text' });
  D = await drawn();
  const nn = D.notes.find((x) => x.id === n1.added);
  check(nn && nn.lines.length === 2 && nn.lines[0].text === 'FRAMING PLAN' && near(nn.lines[0].x, 0.75) && near(nn.lines[0].size, 0.25) && nn.lines.every((x) => x.bold), `drawn: two bold lines from 0.75 (${JSON.stringify(nn?.lines)})`);
  await step('the note edited: plain, red', { action: 'note', op: 'edit', id: n1.added, bold: false, color: 'red' }, (x) => x.notes[0].bold === false && x.notes[0].color === 'red', { undo: 'Edit text' });

  // ── 13. aux_view: no room is said with the views in its way; made room for with edit_view and its own scale ──
  const big = await tool('drawing_layout', { action: 'add_view', kind: 'base', orientation: 'front', scale: '1:4' });
  check(!big.ok && /no room on the sheet for the base view .*move .*\(edit_view at_paper\) or scale/.test(big.error), `a base view too big for the room left is refused, naming views to move or scale (${(big.error || '').slice(0, 220)})`);
  const aux0 = await tool('drawing_symbols', { action: 'aux_view', view: 'FRONT VIEW', edge: [[0, 0, 4], [72, 0, 4]], side: 'above', scale: '1:2' });
  check(!aux0.ok && /no room .*AUXILIARY|auxiliary view .*at 1:2.*: .*drawing_layout edit_view/.test(aux0.error), `an auxiliary view with no room says which views to move or scale (${(aux0.error || '').slice(0, 260)})`);
  const aux1 = await tool('drawing_symbols', { action: 'aux_view', view: 'FRONT VIEW', edge: [[0, 0, 4], [72, 0, 4]], side: 'below', scale: '1:48' });
  check(!aux1.ok && /in its way: DETAIL B CORNER\): move DETAIL B CORNER or scale it down \(drawing_layout edit_view/.test(aux1.error), `below FRONT VIEW the detail is in the way, and it is named (${(aux1.error || '').slice(0, 200)})`);
  // room made with edit_view: the detail moved to a free spot found from list's boxes (top right first)
  const LX = (await dl({ action: 'list' })).result;
  const obs = [...LX.views.filter((v) => v.label !== 'DETAIL B CORNER').map((v) => v.box_paper), LX.title_block_paper, ...LX.tables.map((x) => x.box_paper).filter(Boolean), [0, 0, 6, 2.4] /* the note */];
  const detBox = LX.views.find((v) => v.label === 'DETAIL B CORNER').box_paper;
  const spot = freeSpot({ bounds: LX.drawing_area_paper, obstacles: obs, size: [detBox[2] - detBox[0], detBox[3] - detBox[1] + 0.6], prefer: [15, 2.5], gap: 0.3 });
  check(!!spot, `a free spot for the detail (${spot})`);
  await step('DETAIL B CORNER moved out of the way', { action: 'edit_view', view: 'DETAIL B CORNER', at_paper: [spot[0], spot[1] - 0.3] }, (x) => near(x.view.at_paper[0], spot[0]));
  const aux = await step('then the auxiliary view at 1:48 of its own goes below FRONT VIEW', { action: 'aux_view', view: 'FRONT VIEW', edge: [[0, 0, 4], [72, 0, 4]], side: 'below', scale: '1:48' }, (x) => x.view.scale === '1:48' && x.view.at_paper[1] > 7.25, { name: 'drawing_symbols', undo: 'Auxiliary view' });
  const ax = await stored(aux.added);
  check(Math.abs(ax.scale - 1 / 48) < 1e-9 && ax.parent === fr0.id, 'stored with its own scale');
  await step('its scale back on its parent\'s', { action: 'edit_view', view: aux.added, scale: 'parent' }, (x) => x.view.scale === '1:24' && x.view.scale_own === false);
  // Auto Balloon with the auxiliary view right under FRONT VIEW: every balloon clear of every other view, the title block,
  // the parts list and the notes; their leaders kept off the other views
  {
    const fb = (await dl({ action: 'list' })).result.balloons.filter((x) => x.view === 'FRONT VIEW').map((x) => x.id);
    if (fb.length) await dl({ action: 'balloon', op: 'delete', ids: fb });
    const ab = await step('Auto Balloon on FRONT VIEW, the auxiliary view under it', { action: 'balloon', op: 'auto', view: 'FRONT VIEW' }, (x) => x.added === 2, { undo: 'Auto Balloon' });
    const LB = (await dl({ action: 'list' })).result;
    const fr = LB.views.find((v) => v.label === 'FRONT VIEW');
    const others = LB.views.filter((v) => v.label !== 'FRONT VIEW').map((v) => ({ label: v.label, box: v.box_paper }));
    const fixed = [{ label: 'the title block', box: LB.title_block_paper }, ...LB.tables.filter((x) => x.box_paper).map((x) => ({ label: x.title || 'a table', box: x.box_paper }))];
    const noteBoxes = await cad.evaluate(() => [...window.jdcad.drawingWs.paperEl.querySelectorAll('svg g[data-kind="note"]')].map((g) => { const b = g.getBBox(); return [b.x, b.y, b.x + b.width, b.y + b.height]; }));
    const mine = LB.balloons.filter((x) => x.view === 'FRONT VIEW');
    D = await drawn();
    const hits = [];
    for (const b of mine) {
      const c = D.balloons.find((x) => x.id === b.id);
      const bb = [c.cx - 0.18, c.cy - 0.18, c.cx + 0.18, c.cy + 0.18];
      for (const o of [...others, ...fixed, ...noteBoxes.map((box) => ({ label: 'a note', box }))]) if (!(bb[2] <= o.box[0] || o.box[2] <= bb[0] || bb[3] <= o.box[1] || o.box[3] <= bb[1])) hits.push(`${b.item} on ${o.label}`);
    }
    check(ab && mine.length === 2 && hits.length === 0, `drawn: each balloon clear of every other view, the title block, the parts list and the notes (${mine.map((b) => `${b.item}@${b.at_paper}`).join(' ')}${hits.length ? `; on: ${hits.join(', ')}` : ''})`);
    const aux2 = LB.views.find((v) => v.id === aux.added);
    check(!!aux2 && aux2.at_paper[1] > fr.at_paper[1] && aux2.box_paper[0] < fr.at_paper[0] && aux2.box_paper[2] > fr.at_paper[0], `(the auxiliary view stands right under FRONT VIEW, where its balloons first went: ${aux2?.box_paper})`);
  }

  // ── 14. delete_view ──
  const del = await step('FRAMING PLAN deleted with its projected view and section', { action: 'delete_view', view: 'FRAMING PLAN', with_dependents: true }, (x) => x.deleted.length === 3 && !x.views.includes('FRAMING PLAN') && !x.views.includes('SECTION A-A'), { undo: 'Delete' });
  void del;

  // ── 15. undo takes one call back ──
  r = await tool('undo');
  check(r.ok && (await viewByLabel('FRAMING PLAN')) && (await viewByLabel('SECTION A-A')), `undo brings the three views back (${JSON.stringify(r.result?.undone)})`);

  // ── 16. the GUI's side of the same fields ──
  await cad.evaluate((id) => { window.jdcad.runCommand('drawing.editItem', { id }); }, sec.added);
  await cad.waitForSelector('.modal .dw-edit', { timeout: 8000 });
  const rows = await cad.evaluate(() => [...document.querySelectorAll('.modal .dw-edit .drow')].map((r) => ({ label: r.querySelector(':scope > label')?.textContent, check: r.querySelector('input[type=checkbox]')?.checked ?? null })));
  const sRow = rows.find((x) => x.label === 'Scale under label');
  check(sRow && sRow.check === false && rows.some((x) => x.label === 'Show label' && x.check === true), `Edit on the section: Show label on, Scale under label off as the AI left it (${JSON.stringify(rows.map((x) => x.label))})`);
  await cad.evaluate(() => { const r = [...document.querySelectorAll('.modal .dw-edit .drow')].find((x) => x.querySelector(':scope > label')?.textContent === 'Scale under label'); r.querySelector('input').click(); });
  await cad.evaluate(() => document.querySelector('.modal .modal-foot .btn.primary').click());
  await until(async () => (await stored(sec.added))?.showScale === true, 8000);
  D = await drawn();
  check((await stored(sec.added)).showScale === true && D.views[sec.added].texts.some((x) => x.text === 'SCALE 1:24'), 'the GUI switch turns the SCALE line back on');
  await cad.evaluate((id) => { window.jdcad.runCommand('drawing.editItem', { id }); }, aux.added);
  await cad.waitForSelector('.modal .dw-edit', { timeout: 8000 });
  const auxRows = await cad.evaluate(() => [...document.querySelectorAll('.modal .dw-edit .drow')].map((r) => ({ label: r.querySelector(':scope > label')?.textContent, value: r.querySelector('input.inp')?.value ?? null, ph: r.querySelector('input.inp')?.placeholder ?? null })));
  const sc = auxRows.find((x) => x.label === 'Scale');
  check(sc && sc.value === '' && /1:24 \(from the parent view\)/.test(sc.ph) && auxRows.some((x) => x.label === 'Scale under label'), `Edit on the auxiliary view: a Scale box of its own, blank = the parent's (${JSON.stringify(sc)})`);
  await cad.evaluate(() => { const r = [...document.querySelectorAll('.modal .dw-edit .drow')].find((x) => x.querySelector(':scope > label')?.textContent === 'Scale'); const i = r.querySelector('input.inp'); i.value = '1:48'; i.dispatchEvent(new Event('input')); });
  await cad.evaluate(() => document.querySelector('.modal .modal-foot .btn.primary').click());
  await until(async () => Math.abs(((await stored(aux.added))?.scale || 0) - 1 / 48) < 1e-9, 8000);
  check(Math.abs((await stored(aux.added)).scale - 1 / 48) < 1e-9, 'the GUI gives it its own scale');
  await cad.evaluate((id) => { window.jdcad.runCommand('drawing.editItem', { id }); }, n1.added);
  await cad.waitForSelector('.modal .dw-note-dlg', { timeout: 8000 });
  const noteRows = await cad.evaluate(() => [...document.querySelectorAll('.modal .dw-note-dlg .drow')].map((r) => ({ label: r.querySelector(':scope > label')?.textContent, check: r.querySelector('input[type=checkbox]')?.checked ?? null })));
  check(noteRows.some((x) => x.label === 'Bold' && x.check === false), `the text window has Bold (off for the note made plain) (${JSON.stringify(noteRows.map((x) => x.label))})`);
  await cad.evaluate(() => { const r = [...document.querySelectorAll('.modal .dw-note-dlg .drow')].find((x) => x.querySelector(':scope > label')?.textContent === 'Bold'); r.querySelector('input').click(); });
  await cad.evaluate(() => document.querySelector('.modal .modal-foot .btn.primary').click());
  await until(async () => cad.evaluate((id) => window.jdcad.drawingWs.sheet.notes.find((n) => n.id === id)?.bold === true, n1.added), 8000);
  D = await drawn();
  check(D.notes.find((x) => x.id === n1.added)?.lines.every((x) => x.bold), 'Bold in the window draws it bold');
  await cad.evaluate(() => { window.jdcad.runCommand('dv.base'); });
  await cad.waitForSelector('.cmd-dialog', { timeout: 8000 });
  const contents = await cad.evaluate(() => { const r = [...document.querySelectorAll('.cmd-dialog .drow')].find((x) => x.querySelector(':scope > label')?.textContent === 'Contents'); const s = r?.querySelector('select'); return s ? [...s.options].map((o) => o.textContent) : null; });
  check(contents && contents[0] === 'The sheet\'s bodies' && contents.includes('Skid Frame (body)') && contents.includes('Deck (body)'), `Base View has Contents: the sheet's bodies, each body (${JSON.stringify(contents)})`);
  await cad.evaluate(() => window.jdcad.cancelCommand());

  const errs = logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|automation drawing_|Electron Security Warning/.test(l));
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
