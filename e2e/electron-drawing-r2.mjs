// (0.118.0 c118y) Round 2 of the skid test, drawing side, through the real chain (Electron AlmostCAD, its loopback endpoint, the MCP
// bridge): a made-up framed 6 ft x 4 ft skid (two rails, ten cross channels, a 1/4 in deck). Checked WHERE things land on the drawn
// sheet: a section looking down goes above its cut line (third angle) and the refusal names the room it needed and where there is
// room; a section stands off its line at its own scale; the cutting line stops 1/4 in past its view with its letters inside the
// border; a detail's letter clear of the lines; edit_view's style and tangent edges; balloons whose leaders do not cross and keep
// off the dimensions; a chain on one row meeting at dots; ordinate words spread, a free origin; a new view clear of the parts list;
// then Edit View's Scale and In line with parent on a section.
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-drawing-r2.mjs       (needs `node build.mjs` first)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-dwr2-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-dwr2-work-'));
const docs = path.join(work, 'Documents');
fs.mkdirSync(docs);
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

  const client = new Client({ name: 'electron-drawing-r2-test', version: '1.0.0' });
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
  const stored = (id) => cad.evaluate((vid) => JSON.parse(JSON.stringify(window.jdcad.drawingWs.sheet.views.find((v) => v.id === vid) || null)), id);

  const meet = (a, b, gap = 0) => !(a[2] + gap <= b[0] || b[2] + gap <= a[0] || a[3] + gap <= b[1] || b[3] + gap <= a[1]);
  const cross = (a, b, c, d) => { const s = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return s(a, b, c) * s(a, b, d) < -1e-9 && s(c, d, a) * s(c, d, b) < -1e-9; };
  // the sheet as drawn: marks (lines, letters), balloons (circle, leader), dims (arrow polygons, words), tables, views
  const sheetNow = () => cad.evaluate(() => {
    const w = window.jdcad.drawingWs;
    const svg = w.paperEl.querySelector('svg');
    const bb = (el) => { try { const b = el.getBBox(); return [b.x, b.y, b.x + b.width, b.y + b.height]; } catch { return null; } };
    const num = (el, k) => Number(el.getAttribute(k));
    const marks = [...svg.querySelectorAll('g[data-kind="mark"]')].map((g) => ({ id: g.getAttribute('data-id'), chain: [...g.querySelectorAll('line.chain')].map((l) => [num(l, 'x1'), num(l, 'y1'), num(l, 'x2'), num(l, 'y2')]), circle: [...g.querySelectorAll('circle.detail')].map((c) => [num(c, 'cx'), num(c, 'cy'), num(c, 'r')])[0] || null, letters: [...g.querySelectorAll('text.label')].map((t) => ({ text: t.textContent, box: bb(t) })) }));
    const balloons = [...svg.querySelectorAll('g[data-kind="balloon"]')].map((g) => { const c = g.querySelector('circle.bubble'), l = g.querySelector('line.leader'); return { id: g.getAttribute('data-id'), c: [num(c, 'cx'), num(c, 'cy')], r: num(c, 'r'), line: l ? [num(l, 'x1'), num(l, 'y1'), num(l, 'x2'), num(l, 'y2')] : null }; });
    // a text's box on the paper, through its turn (an ordinate's words are turned)
    const tbox = (t) => {
      if (!t) return null;
      const b = t.getBBox(), m = svg.getScreenCTM().inverse().multiply(t.getScreenCTM());
      const ps = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
      const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    };
    const dims = [...svg.querySelectorAll('g[data-kind="dim"]')].map((g) => ({ id: g.getAttribute('data-id'), polys: [...g.querySelectorAll('polygon.arrow')].map((p) => p.getAttribute('points').trim().split(/\s+/).length), dimLines: [...g.querySelectorAll('line.dim')].map((l) => [num(l, 'x1'), num(l, 'y1'), num(l, 'x2'), num(l, 'y2')]), legs: g.querySelectorAll('line.leader').length, text: (() => { const bs = [...g.querySelectorAll('text')].map(tbox).filter(Boolean); return bs.length ? [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))] : null; })(), all: bb(g) }));
    const tables = [...svg.querySelectorAll('g[data-kind="table"]')].map((g) => ({ id: g.getAttribute('data-id'), box: bb(g) }));
    const views = {};
    for (const g of svg.querySelectorAll('g[data-kind="view"][data-id]')) {
      const o = w.item(g.getAttribute('data-id'))?.obj;
      if (!o) continue;
      views[o.label] = { id: o.id, rect: w.viewRect(o), caps: [...g.querySelectorAll(':scope > text')].map(bb).filter(Boolean), hatch: !!g.querySelector('path.hatch'), hidden: !!g.querySelector('path.hidden') };
    }
    return { marks, balloons, dims, tables, views };
  });
  const viewNow = async (label) => { const x = await dl({ action: 'list' }); if (!x.ok) console.log(`   list: ${x.error}`); return x.result?.views.find((v) => v.label === label); };

  // ── 1. a made-up framed skid ──
  const made = new Set();
  const plate = async (name, corner, size, z0, hgt) => {
    const pn = `Z${String(z0).replace('.', 'p')}`;
    if (z0 && !made.has(pn)) { await tool('add_feature', { command: 'plane.offset', inputs: { plane: 'XY', d: `${z0} in` }, name: pn }); made.add(pn); }
    let r = await tool('create_sketch', { plane: z0 ? { plane: pn } : 'XY', geometry: [{ type: 'rectangle', id: 'r', corner, size }] });
    r = await tool('add_feature', { command: 'extrude', inputs: { profiles: { sketch: r.result.sketch }, d1: `${hgt} in`, op: 'new' } });
    const st = await tool('get_state');
    await tool('rename', { body: st.result.bodies.at(-1).name, name });
  };
  await plate('Rail A', [0, 0], [72, 4], 0, 6);
  await plate('Rail B', [0, 44], [72, 4], 0, 6);
  for (let k = 0; k < 10; k++) await plate(`Cross ${k + 1}`, [3.5 + 7 * k, 4], [2, 40], 1, 4);
  await plate('Deck', [0, 0], [72, 48], 6, 0.25);
  const names = (await tool('get_state')).result.bodies.map((b) => b.name);
  check(names.length === 13, `the skid: ${names.length} bodies`);
  let r = await tool('create_drawing', { name: 'Skid', base_view: 'top', top: false, side: false, iso: false, parts_list: true, project: 'TEST', title: 'SKID' });
  check(r.ok, `create_drawing${r.ok ? '' : `: ${r.error}`}`);
  await step('the plan at 1:12, high on the sheet', { action: 'edit_view', view: 'TOP VIEW', label: 'PLAN WITH DECK', scale: '1:12', at_paper: [4, 3.6] }, (x) => x.view.label === 'PLAN WITH DECK', { undo: 'Edit view' });
  const plan = await viewNow('PLAN WITH DECK');

  // ── 2. a section looking down goes ABOVE its level cut line (third angle): no room there, and the refusal says so ──
  const down = await refuse({ action: 'add_view', kind: 'section', parent: 'PLAN WITH DECK', plane: { point: [36, 2, 3], normal: [0, 1, 0] }, look: 'down' }, /no room above PLAN WITH DECK for SECTION A-A \([0-9.]+" x [0-9.]+" at 1:12\).*a section looking down goes above PLAN WITH DECK \(third-angle projection.*There is room below it: look "up" puts a section there.*at_paper \[[0-9.]+,[0-9.]+\] with in_line false/, 'a section looking down with no room above the plan');
  const offer = JSON.parse(/at_paper (\[[0-9.]+,[0-9.]+\]) with in_line false/.exec(down.error || '')?.[1] || 'null');
  const secA = await step('the same section looking down, stood at the spot the refusal offered, off its line', { action: 'add_view', kind: 'section', parent: 'PLAN WITH DECK', plane: { point: [36, 2, 3], normal: [0, 1, 0] }, look: 'down', at_paper: offer, in_line: false }, (x) => x.view.in_line === false && near(x.view.at_paper[0], offer[0]) && near(x.view.at_paper[1], offer[1]) && /off its projection line/.test(x.note || ''), { undo: 'Section View' });
  check(secA && secA.view.at_paper[1] > plan.box_paper[3], `it stands below the plan as offered (${secA?.view.at_paper} under ${plan.box_paper})`);
  await dl({ action: 'delete_view', view: 'SECTION A-A' });
  const up = await step('a section looking up goes below the line, in line with the plan', { action: 'add_view', kind: 'section', parent: 'PLAN WITH DECK', plane: { point: [36, 2, 3], normal: [0, 1, 0] }, look: 'up' }, (x) => x.view.in_line === true && near(x.view.at_paper[0], plan.at_paper[0]) && x.view.at_paper[1] > plan.box_paper[3], { undo: 'Section View' });
  const secLabel = up?.view.label;

  // ── 3. the cutting line: 1/4 in past the plan's lines, its letters inside the border ──
  let S = await sheetNow();
  const cutM = S.marks.find((m) => m.id === `${up?.added}:cut`);
  const pr = S.views['PLAN WITH DECK'].rect;
  const ends = cutM?.chain[0];
  check(ends && near(Math.min(ends[0], ends[2]), pr[0] - 0.25, 0.01) && near(Math.max(ends[0], ends[2]), pr[2] + 0.25, 0.01), `drawn: the cut line runs from ${ends?.[0]} to ${ends?.[2]}, 1/4 in past the plan's ${pr[0]} .. ${pr[2]}`);
  check(cutM && cutM.letters.length === 2 && cutM.letters.every((l) => l.box[0] > 0.375 && l.box[2] < 17 - 0.375 && l.box[1] > 0.375), `drawn: both letters inside the border (${JSON.stringify(cutM?.letters.map((l) => l.box.map((v) => v.toFixed(2))))})`);

  // ── 4. a section off its line at a scale of its own; back on the line ──
  const secB = await step('a section across the skid at 1:8, stood anywhere', { action: 'add_view', kind: 'section', parent: 'PLAN WITH DECK', through: [[36.5, -1, 3], [36.5, 49, 3]], look: 'left', scale: '1:8', at_paper: [13.5, 5.5] }, (x) => x.view.scale === '1:8' && x.view.scale_own && x.view.in_line === false && near(x.view.at_paper[0], 13.5) && near(x.view.at_paper[1], 5.5), { undo: 'Section View' });
  const sB = secB && (await stored(secB.added));
  check(sB?.offLine === true && Math.abs(sB.scale - 1 / 8) < 1e-9, `stored: offLine and its own scale (${JSON.stringify({ offLine: sB?.offLine, scale: sB?.scale })})`);
  await step('edit_view in_line true slides it back onto its line', { action: 'edit_view', view: secB?.added, in_line: true }, (x) => x.view.in_line === true && near(x.view.at_paper[1], plan.at_paper[1]), { undo: 'Edit view' });
  await step('its scale back to its parent\'s', { action: 'edit_view', view: secB?.added, scale: 'parent' }, (x) => x.view.scale === '1:12' && !x.view.scale_own, { undo: 'Edit view' });
  await refuse({ action: 'edit_view', view: 'PLAN WITH DECK', in_line: false }, /in_line: only a section view/, 'in_line on a base view');
  await dl({ action: 'delete_view', view: secB?.added });

  // ── 5. a detail on the section: its letter outside the circle, off the section's lines ──
  const det = await step('a detail of the section\'s left end', { action: 'add_view', kind: 'detail', parent: secLabel, center: [4.5, 2, 3], radius: 3 }, (x) => x.view.kind === 'detail', { undo: 'Detail View' });
  S = await sheetNow();
  const dm = S.marks.find((m) => m.id === `${det?.added}:circle`);
  const L = dm?.letters[0]?.box, C = dm?.circle;
  const sr = S.views[secLabel]?.rect;
  check(L && C && Math.hypot((L[0] + L[2]) / 2 - C[0], (L[1] + L[3]) / 2 - C[1]) > C[2] && (L[3] < sr[1] || L[1] > sr[3] || L[2] < sr[0] || L[0] > sr[2]), `drawn: the detail letter (${L?.map((v) => v.toFixed(2))}) outside its circle (${C?.map((v) => v.toFixed(2))}) and off the section (${sr?.map((v) => v.toFixed(2))})`);

  // ── 6. edit_view: style and tangent edges as Edit View sets them ──
  await step('the section with hidden lines, no tangent edges', { action: 'edit_view', view: secLabel, style: 'hidden', tangent_edges: false }, (x) => x.view.style === 'hidden' && x.view.tangent_edges === false, { undo: 'Edit view' });
  const sS = await stored(up?.added);
  check(sS?.style === 'hidden' && sS?.tangent === false, `stored as Edit View stores it (style ${sS?.style}, tangent ${sS?.tangent})`);
  await refuse({ action: 'edit_view', view: secLabel, style: 'shaded' }, /style: hidden \(visible and hidden lines\) or visible/, 'a style the GUI does not have');
  await step('back to visible lines', { action: 'edit_view', view: secLabel, style: 'visible' }, (x) => x.view.style === 'visible', { undo: 'Edit view' });

  // ── 7. a framing plan at 1:28 clear of the parts list; a chain on one row; ordinates ──
  const fr = await step('FRAMING PLAN at 1:28, without the deck', { action: 'add_view', kind: 'base', orientation: 'top', label: 'FRAMING PLAN', scale: '1:28', bodies: names.filter((n) => n !== 'Deck') }, (x) => x.view.label === 'FRAMING PLAN', { undo: 'Base View' });
  S = await sheetNow();
  const parts = S.tables[0]?.box;
  check(fr && parts && !meet(S.views['FRAMING PLAN'].rect, parts, 0.25 - 1e-3), `drawn: FRAMING PLAN ${S.views['FRAMING PLAN']?.rect.map((v) => v.toFixed(2))} at least 1/4 in from the parts list ${parts?.map((v) => v.toFixed(2))}`);
  const xs = [0, ...Array.from({ length: 10 }, (_, k) => 3.5 + 7 * k)];
  const d0 = await undoDepth();
  r = await tool('drawing_dimensions', { action: 'chain', dims: [{ view: 'FRAMING PLAN', points: xs.map((x) => [x, 4, 6]), direction: 'horizontal', side: 'below', offset: 0.5 }] });
  check(r.ok && r.result.added === 10 && (await undoDepth()) === d0 + 1, `chain: 10 links, one undo step${r.ok ? '' : ` (${r.error})`}`);
  S = await sheetNow();
  const chainIds = r.ok ? (await cad.evaluate(() => window.jdcad.drawingWs.sheet.dims.slice(-10).map((d) => d.id))) : [];
  const links = S.dims.filter((d) => chainIds.includes(d.id));
  const rowsY = [...new Set(links.map((d) => d.dimLines[0]?.[1].toFixed(3)))];
  check(links.length === 10 && rowsY.length === 1, `drawn: the chain on one row (${rowsY})`);
  const dots = links.reduce((n, d) => n + d.polys.filter((k) => k === 12).length, 0), heads = links.reduce((n, d) => n + d.polys.filter((k) => k === 3).length, 0);
  check(dots === 18 && heads === 2, `drawn: dots between the links (${dots}) and arrows only at the two ends (${heads})`);
  await refuse({ action: 'chain', dims: [{ view: 'FRAMING PLAN', points: [[0, 4, 6]], direction: 'horizontal' }] }, /points: .*2 or more/, 'a chain of one point', 'drawing_dimensions');
  r = await tool('drawing_dimensions', { action: 'add', dims: [{ view: 'FRAMING PLAN', type: 'ordinate', origin: [-3, 48, 6], points: xs.slice(1).map((x) => [x, 44, 5]), direction: 'horizontal', side: 'above' }] });
  // (0.118.1 B9) origin_free: the made dimensions' indexes as list gives them (1-based), not the call's dims position
  check(r.ok && r.result.added === 11 && r.result.origin_free?.length === 11 && r.result.origin_free.every((k) => r.result.dimensions[k - 1]?.kind === 'ordinate'), `ordinates from a free model point: origin_free, as list indexes (${r.ok ? JSON.stringify(r.result.origin_free) : r.error})`);
  S = await sheetNow();
  const ordIds = await cad.evaluate(() => window.jdcad.drawingWs.sheet.dims.filter((d) => d.kind === 'ordinate').map((d) => d.id));
  const ords = S.dims.filter((d) => ordIds.includes(d.id)).map((d) => d.text).filter(Boolean).sort((a, b) => a[0] - b[0]);
  const gaps = ords.slice(1).map((b, k) => b[0] - ords[k][2]);
  check(ords.length === 11 && Math.min(...gaps) >= 0.08, `drawn: the ordinate words do not crowd (least gap ${Math.min(...gaps).toFixed(3)} in)`);
  check(ords.every((b) => !meet(b, parts, 0.05)), 'drawn: no ordinate word on the parts list');

  // ── 8. balloons: no leaders cross, none over a dimension's line or a caption where there is a way round ──
  for (const vw of ['FRAMING PLAN', 'PLAN WITH DECK']) await step(`Auto Balloon on ${vw}`, { action: 'balloon', op: 'auto', view: vw }, (x) => x.added > 0, { undo: 'Auto Balloon' });
  await step('one more balloon by hand, placed for it', { action: 'balloon', view: 'FRAMING PLAN', body: 'Cross 5' }, (x) => x.balloons.length > 0, { undo: 'Balloon' });
  S = await sheetNow();
  const lines = S.balloons.filter((b) => b.line);
  let crossing = 0;
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) if (cross(lines[i].line.slice(0, 2), lines[i].line.slice(2), lines[j].line.slice(0, 2), lines[j].line.slice(2))) crossing++;
  check(lines.length >= 6 && crossing === 0, `drawn: ${lines.length} balloon leaders, none crossing another (${crossing})`);
  const caps = Object.values(S.views).flatMap((v) => v.caps);
  const onCap = S.balloons.filter((b) => caps.some((c) => meet([b.c[0] - b.r, b.c[1] - b.r, b.c[0] + b.r, b.c[1] + b.r], c)));
  check(onCap.length === 0, `drawn: no balloon on a view's caption (${onCap.length})`);
  const dimRows = S.dims.filter((d) => chainIds.includes(d.id) || ordIds.includes(d.id)).map((d) => d.text).filter(Boolean);
  const onDims = S.balloons.filter((b) => dimRows.some((t) => meet([b.c[0] - b.r, b.c[1] - b.r, b.c[0] + b.r, b.c[1] + b.r], t)));
  check(onDims.length === 0, `drawn: no balloon on the chain's or the ordinates' words (${onDims.length})`);

  // ── 9. the GUI: Edit View on a section has its own Scale and In line with parent ──
  await cad.evaluate((id) => { window.jdcad.runCommand('drawing.editItem', { id }); }, up?.added);
  await cad.waitForSelector('.modal .dw-edit', { timeout: 8000 });
  const rows = await cad.evaluate(() => [...document.querySelectorAll('.modal .dw-edit .drow')].map((x) => ({ label: x.querySelector(':scope > label')?.textContent, input: !!x.querySelector('input.inp'), check: x.querySelector('input[type=checkbox]')?.checked ?? null })));
  check(rows.some((x) => x.label === 'Scale' && x.input) && rows.some((x) => x.label === 'In line with parent' && x.check === true), `Edit View on the section: Scale box and In line with parent (${JSON.stringify(rows.map((x) => x.label))})`);
  await cad.evaluate(() => {
    const row = (t) => [...document.querySelectorAll('.modal .dw-edit .drow')].find((x) => x.querySelector(':scope > label')?.textContent === t);
    row('In line with parent').querySelector('input').click();
    const sc = row('Scale').querySelector('input.inp'); sc.value = '1:8'; sc.dispatchEvent(new Event('input'));
    document.querySelector('.modal .modal-foot .btn.primary').click();
  });
  const sG = await until(async () => { const s = await stored(up?.added); return s?.offLine && s.scale ? s : null; }, 8000);
  check(sG?.offLine === true && Math.abs(sG.scale - 1 / 8) < 1e-9, `Edit View: off its line, its own 1:8 (${JSON.stringify({ offLine: sG?.offLine, scale: sG?.scale })})`);
  await until(async () => cad.evaluate(() => !document.querySelector('.modal .dw-edit')), 8000);
  const listed = await viewNow(secLabel);
  check(listed?.in_line === false && listed?.scale === '1:8', `drawing_layout list says so (${listed?.in_line}, ${listed?.scale})`);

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
