// (0.118.0 c118d) Dimensions through the real chain (Electron AlmostCAD, its loopback endpoint, the MCP bridge Electron runs
// as Node): a made-up base plate 24 x 12 x 1/2 with a 1/2 in hole cut exactly through it, and a 2 in round post 10 in tall
// standing beside it (x 30). The checks look at WHERE things land on the paper:
//   1. drawing_dimensions add, side above with no offset: off the plate's top (not the post's, the view's top) by 1/2",
//      the next one 3/8" further out; list reads back side and offset
//   2. ends on centerlines and edge middles: {centerline: a point on the post}, a point on the hole's axis seen from the
//      side, the middle of the plate's top edge; refusals that say how to fix them
//   3. chains: a 1/4 in step too short for its words (over its line with a leader, clear of both neighbours); a 1/2 in
//      step whose words fit but whose arrows do not (words between the extension lines, arrows flipped outside); the
//      words' grip: slid past an end, Alt-dragged onto a leader
//   4. edit: an exact offset (the paper moves to it), text_position end / a number / leader, arrows, breaks (auto: cut where
//      the row above crosses; by hand: stored as Dimension Break stores it); refusals; one undo step
//   4b. ordinate dimensions: an origin and points, the words in one row off the part; breaks; refusals; a linear add
//      with its words' place, arrows and breaks
//   5. the post moved and made taller (parameters): the dimension on its axis follows (6 -> 10), still on the model
//   6. the GUI: Dimension snapped to the post's centerline and to an edge middle, placed by clicks; EDIT DIMENSION's
//      Offset and Text Position
//   7. the hole cut exactly through the plate is THRU, starting on the plate (drawing_symbols holes)
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-dims118.mjs       (needs `node build.mjs` first)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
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
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-dim118-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-dim118-work-'));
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
  const client = new Client({ name: 'electron-dims118-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: ELECTRON, args: [script], stderr: 'pipe', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', JDCAD_AUTOMATION_FILE: infoFile } }));
  const tool = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 240000 });
    const text = r.content.find((c) => c.type === 'text')?.text;
    if (r.isError) return { ok: false, error: text };
    let result = null;
    try { result = text ? JSON.parse(text) : null; } catch { result = text; }
    return { ok: true, result };
  };
  const ok = async (name, args, what) => { const r = await tool(name, args); check(r.ok, `${what || name}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
  const dd = (args) => tool('drawing_dimensions', { drawing: 'Skid post', ...args });
  const undoDepth = () => cad.evaluate(() => window.jdcad.doc.history.undoStack.length);
  const nearly = (a, b, t = 2e-3) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= t;
  // paper places: the front view's model points (x, z) on the paper, and the sheet's paper dimensions
  const paperAt = (pts) => cad.evaluate((P) => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.label === 'FRONT VIEW'); const X = w.xfs.get(v.id); return P.map((p) => X.P(p)); }, pts);
  const paperDims = () => cad.evaluate(() => { const w = window.jdcad.drawingWs; const m = w.sheetModel(); return w.sheet.dims.map((d) => ({ id: d.id, tpos: d.tpos, tside: d.tside, b: d.b ? { kind: d.b.kind, at: d.b.at } : null, pd: m.dims.find((x) => x.id === d.id) || null })); });
  const layoutOf = (id) => cad.evaluate(async (i) => { const w = window.jdcad.drawingWs; w.render?.(); await new Promise((r) => setTimeout(r, 200)); const g = w.svg?.querySelector(`[data-kind="dim"][data-id="${i}"]`); if (!g) return null; const b = g.getBBox(); const t = [...g.querySelectorAll('text')].map((x) => { const r = x.getBBox(); return [r.x, r.y, r.x + r.width, r.y + r.height]; }); return { box: [b.x, b.y, b.x + b.width, b.y + b.height], texts: t, leaders: g.querySelectorAll('line.leader').length }; }, id);

  // ── the made-up part: a base plate with a hole cut exactly through it, a round post beside it ──
  await ok('set_parameter', { name: 'PX', expression: '30 in', comment: 'the post from the plate\'s left end' });
  await ok('set_parameter', { name: 'PH', expression: '10 in', comment: 'the post\'s height' });
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'r', corner: [0, 0], size: [24, 12], dimension: false }] }, 'plate sketch');
  const pl = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '0.5 in', op: 'new' } }, 'plate');
  await ok('rename', { body: pl?.bodies_created?.[0], name: 'Base plate' });
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'circle', id: 'h', center: [4, 6], diameter: 0.5 }] }, 'hole sketch');
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch2' }, d1: '0.5 in', op: 'cut' } }, 'the hole cut exactly through (1/2 in into a 1/2 in plate)');
  await ok('create_sketch', {
    plane: 'XY', geometry: [{ type: 'circle', id: 'p', center: [30, 6], diameter: 2 }],
    dimensions: [{ a: 'origin', b: 'p.center', type: 'horizontal', value: 'PX' }, { a: 'origin', b: 'p.center', type: 'vertical', value: '6 in' }],
  }, 'post sketch (PX from the origin, 6 in up)');
  const po = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch3' }, d1: 'PH', op: 'new' } }, 'post');
  await ok('rename', { body: po?.bodies_created?.[0], name: 'Post' });
  const cd = await ok('create_drawing', { name: 'Skid post', bodies: ['Base plate', 'Post'], base_view: 'front', top: true, side: false, iso: false, dimensions: false }, 'create_drawing');
  check(!!cd, 'the drawing is made');
  await cad.evaluate(async () => { await window.jdcad.automation.settle?.(); await window.jdcad.drawingWs.refresh(); });

  // ── 1. side above, no offset: off the plate, not off the view's top (the post) ──
  const [plateTop, postTop, plateBot, origin] = await paperAt([[0, 0.5], [30, 10], [0, 0], [0, 0]]);
  let r = await dd({ action: 'add', dims: [{ view: 'FRONT VIEW', type: 'linear', a: [0, 0, 0.5], b: [24, 0, 0.5], direction: 'horizontal', side: 'above' }] });
  check(r.ok && r.result.added === 1, `add across the plate's top (${r.ok ? r.result.added : r.error})`);
  let P = await paperDims();
  const d1 = P.at(-1);
  check(nearly(d1.pd?.at[1], plateTop[1] - 0.5), `it stands 1/2" above the plate's top on the paper (y ${d1.pd?.at[1]?.toFixed(3)} vs ${(plateTop[1] - 0.5).toFixed(3)}), not above the post (${(postTop[1] - 0.5).toFixed(3)})`);
  let L = r.result?.dimensions?.at(-1);
  check(L?.side === 'above' && nearly(L?.offset, 0.5, 1e-3) && L?.text === '24', `list: side above, offset 0.5, 24 (${JSON.stringify(L && { side: L.side, offset: L.offset, text: L.text })})`);
  r = await dd({ action: 'add', dims: [{ view: 'FRONT VIEW', type: 'linear', a: [0, 0, 0.5], b: [24, 0, 0.5], direction: 'horizontal', side: 'above' }] });
  P = await paperDims();
  check(r.ok && nearly(P.at(-1).pd?.at[1], plateTop[1] - 0.875), `the same again goes out to the next clear row, 3/8" further (${P.at(-1).pd?.at[1]?.toFixed(3)} vs ${(plateTop[1] - 0.875).toFixed(3)})`);
  r = await dd({ action: 'add', dims: [{ view: 'FRONT VIEW', type: 'linear', a: [0, 0, 0.5], b: [24, 0, 0.5], direction: 'horizontal', side: 'above', offset: 0.5 }] });
  P = await paperDims();
  check(r.ok && nearly(P.at(-1).pd?.at[1], plateTop[1] - 0.5), 'an offset given is kept exactly (1/2" from the plate)');
  await dd({ action: 'clear' });

  // ── 2. centerlines and edge middles ──
  r = await dd({ action: 'add', dims: [
    { view: 'FRONT VIEW', type: 'linear', a: [24, 0, 0], b: { centerline: [31, 6, 5] }, side: 'below', offset: 0.5 },
    { view: 'FRONT VIEW', type: 'linear', a: [0, 0, 0], b: [4, 6, 0.25], direction: 'horizontal', side: 'below', offset: 1 },
    { view: 'FRONT VIEW', type: 'linear', a: [12, 0, 0.5], b: { centerline: [30, 6, 8] }, side: 'above', offset: 0.5 },
  ] });
  const D2 = r.result?.dimensions || [];
  check(r.ok && r.result.added === 3 && !r.result.not_added, `three added (${r.ok ? JSON.stringify(r.result.not_added || 'all') : r.error})`);
  check(D2[0]?.text === '6' && D2[0]?.direction === 'horizontal' && D2[0]?.ends?.[1] === 'centerline' && D2[0]?.follows_model, `the plate's end to the post's centerline: 6, horizontal (slid level), on the centerline (${JSON.stringify(D2[0])})`);
  check(D2[1]?.text === '4' && D2[1]?.ends?.[1] === 'centerline', `to the hole's axis seen from the side: 4 (${JSON.stringify(D2[1])})`);
  check(D2[2]?.text === '18' && D2[2]?.ends?.[0] === 'edge middle' && D2[2]?.ends?.[1] === 'centerline', `the top edge's middle to the post's centerline: 18 (${JSON.stringify(D2[2])})`);
  P = await paperDims();
  const [postAxis] = await paperAt([[30, 0]]);
  check(nearly(P[0].pd?.b[0], postAxis[0]) && nearly(P[0].pd?.at[1], plateBot[1] + 0.5), `on the paper: its end on the post's axis (x ${P[0].pd?.b[0]?.toFixed(3)} vs ${postAxis[0].toFixed(3)}), 1/2" under the plate and post`);
  r = await dd({ action: 'add', dims: [{ view: 'FRONT VIEW', type: 'linear', a: [0, 0, 0], b: { centerline: [12, 6, 0.25] } }] });
  check(!r.ok && /no round post, pipe or hole of FRONT VIEW is at that point: give a point on its surface or its axis/.test(r.error || ''), `a centerline off any round thing is refused with the fix (${r.error})`);
  r = await dd({ action: 'add', dims: [{ view: 'FRONT VIEW', type: 'linear', a: [0, 0, 0], b: [24, 0, 0], direction: 'horizontal', side: 'left' }] });
  check(!r.ok && /a horizontal dimension goes above or below what it measures, not left/.test(r.error || ''), `a horizontal one to the left is refused with the fix (${r.error})`);
  await dd({ action: 'clear' });

  // ── 3. chains: a 1/4 step too short for its words; a 1/2 step whose words fit but whose arrows do not ──
  const over = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  r = await dd({ action: 'add', dims: [
    { view: 'FRONT VIEW', type: 'linear', a: [0, 0, 0], b: [3.75, 6, 0], direction: 'horizontal', side: 'below', offset: 0.5 },
    { view: 'FRONT VIEW', type: 'linear', a: [3.75, 6, 0], b: [4, 6, 0], direction: 'horizontal', side: 'below', offset: 0.5 },
    { view: 'FRONT VIEW', type: 'linear', a: [4, 6, 0], b: [24, 0, 0], direction: 'horizontal', side: 'below', offset: 0.5 },
    { view: 'FRONT VIEW', type: 'linear', a: [0, 0, 0], b: [3.75, 6, 0], direction: 'horizontal', side: 'below', offset: 1.25 },
    { view: 'FRONT VIEW', type: 'linear', a: [3.75, 6, 0], b: [4.25, 6, 0], direction: 'horizontal', side: 'below', offset: 1.25 },
    { view: 'FRONT VIEW', type: 'linear', a: [4.25, 6, 0], b: [24, 0, 0], direction: 'horizontal', side: 'below', offset: 1.25 },
  ] });
  check(r.ok && r.result.added === 6 && r.result.dimensions.map((x) => x.text).join(' ') === '3 3/4 1/4 20 3 3/4 1/2 19 3/4', `the two chains (${r.ok ? r.result.dimensions.map((x) => x.text).join(' ') : r.error})`);
  P = await paperDims();
  const mid = P[1];
  check(mid.pd?.tside === 'above', `the 1/4 step's words go over its line (${mid.pd?.tside})`);
  const lays = await Promise.all(P.map((x) => layoutOf(x.id)));
  const mt = lays[1]?.texts?.[0];
  check(!!mt && lays[1].leaders >= 1 && ![lays[0], lays[2]].some((o) => o?.texts?.some((t) => over(mt, t))), `drawn with a leader, its words clear of both neighbours' words (${JSON.stringify(mt)})`);
  check(!!mt && mt[1] > mid.pd.at[1], `under its line, away from the plate (${mt?.[1]?.toFixed(3)} > ${mid.pd?.at[1]?.toFixed(3)})`);
  const D5 = r.result.dimensions[4];
  const t5 = lays[4]?.texts || [];
  const x5 = t5.length ? [Math.min(...t5.map((t) => t[0])), Math.max(...t5.map((t) => t[2]))] : null;
  check(D5.arrows_drawn === 'outside' && D5.words_drawn === 'between' && !P[4].pd?.tside, `the 1/2 step: its words between its extension lines, its arrows flipped outside (${JSON.stringify({ arrows: D5.arrows_drawn, words: D5.words_drawn })})`);
  check(!!x5 && x5[0] > P[4].pd.a[0] && x5[1] < P[4].pd.b[0] && ![lays[3], lays[5]].some((o) => o?.texts?.some((t) => t5.some((m) => over(m, t)))), `on the paper its words lie between x ${P[4].pd?.a?.[0]?.toFixed(3)} and ${P[4].pd?.b?.[0]?.toFixed(3)} (${x5?.map((v) => v.toFixed(3))}), clear of the next dimensions' words`);

  // the GUI: the short one's words slid by their grip past its end (the line runs on under them); Alt: onto a leader
  const gripOf = (i) => cad.evaluate((id) => { const w = window.jdcad.drawingWs; w.selectIds([id]); w.render?.(); const gr = [...(w.svg?.querySelectorAll(`[data-kind="dim"][data-id="${id}"] text`) || [])].map((t) => t.getBBox()); if (!gr.length) return null; const x = (Math.min(...gr.map((b) => b.x)) + Math.max(...gr.map((b) => b.x + b.width))) / 2, y = (Math.min(...gr.map((b) => b.y)) + Math.max(...gr.map((b) => b.y + b.height))) / 2; return { c: w.toClient([x, y]), q: [x, y] }; }, i);
  await gripOf(mid.id); await sleep(400);
  let g = await gripOf(mid.id);
  if (g) {
    await cad.mouse.move(g.c.x, g.c.y, { steps: 3 });
    await sleep(250);
    const hot = await cad.evaluate(() => window.jdcad.drawingWs.dimGripHover?.key || null);
    await cad.mouse.down();
    await cad.mouse.move(g.c.x + 90, g.c.y, { steps: 6 });
    await cad.mouse.up();
    await sleep(700);
    P = await paperDims();
    const lg = await layoutOf(mid.id);
    check(hot === 'text' && P[1].tpos > 1 && !P[1].tside && lg?.texts?.[0]?.[0] > P[1].pd.b[0], `its words dragged by their grip past its end stay there (grip ${hot}, tpos ${P[1].tpos}, words at x ${lg?.texts?.[0]?.[0]?.toFixed(3)} > ${P[1].pd?.b?.[0]?.toFixed(3)})`);
  } else check(false, 'the short dimension\'s words are drawn');
  await gripOf(P[4].id); await sleep(400);
  g = await gripOf(P[4].id);
  if (g) {
    const k = await cad.evaluate(() => 96 * window.jdcad.drawingWs.zoom);
    await cad.mouse.move(g.c.x, g.c.y, { steps: 3 });
    await sleep(250);
    await cad.keyboard.down('Alt');
    await cad.mouse.down();
    await cad.mouse.move(g.c.x + 40, g.c.y + 60, { steps: 6 });
    await cad.mouse.up();
    await cad.keyboard.up('Alt');
    await sleep(700);
    P = await paperDims();
    const lg = await layoutOf(P[4].id);
    const tl = (await cad.evaluate((i) => window.jdcad.drawingWs.sheet.dims.find((d) => d.id === i)?.tlead, P[4].id)) || null;
    const lm = [(P[4].pd.a[0] + P[4].pd.b[0]) / 2, P[4].pd.at[1]];
    const want = [g.q[0] + 40 / k - lm[0], g.q[1] + 60 / k - lm[1]];
    check(!!tl && nearly(tl[0], want[0], 0.03) && nearly(tl[1], want[1], 0.03) && lg?.leaders >= 1, `Alt-dragged words go off the line onto a leader where they were dropped (${JSON.stringify(tl)} vs ${want.map((v) => v.toFixed(3))}, ${lg?.leaders} leader)`);
  } else check(false, 'the 1/2 step\'s words are drawn');

  // ── 4. edit: exact offset, words' place, arrows, breaks; refusals; one undo step ──
  const depth = await undoDepth();
  r = await dd({ action: 'edit', dims: [{ index: 1, offset: 1.75 }, { index: 2, text_position: 'end' }] });
  P = await paperDims();
  check(r.ok && r.result.changed === 2 && (await undoDepth()) === depth + 1, `edit two in one undo step (${r.ok ? r.result.changed : r.error})`);
  check(nearly(P[0].pd?.at[1], plateBot[1] + 1.75) && nearly(r.result?.dimensions?.[0]?.offset, 1.75, 1e-3), `the first moves to 1 3/4" under the plate on the paper (${P[0].pd?.at[1]?.toFixed(3)} vs ${(plateBot[1] + 1.75).toFixed(3)})`);
  check(P[1].tside === 'b' && r.result?.dimensions?.[1]?.text_position === 'end', 'the short one\'s words past its end');
  r = await dd({ action: 'edit', dims: [{ index: 2, text_position: 3 }] });
  P = await paperDims();
  const l2 = await layoutOf(P[1].id);
  check(r.ok && P[1].tpos === 3 && l2?.texts?.[0]?.[0] > P[1].pd.b[0], `text_position 3: past b, where it was put (${JSON.stringify(l2?.texts?.[0])})`);
  // the words on a leader, the arrows told, the breaks
  r = await dd({ action: 'edit', dims: [{ index: 5, text_position: 'leader', text_leader: [0.5, 0.4] }, { index: 6, arrows: 'outside' }, { index: 2, arrows: 'inside' }] });
  P = await paperDims();
  const D = r.result?.dimensions || [];
  const lm5 = [(P[4].pd.a[0] + P[4].pd.b[0]) / 2, P[4].pd.at[1]];
  check(r.ok && D[4].text_position === 'leader' && nearly(D[4].words_at[0], lm5[0] + 0.5) && nearly(D[4].words_at[1], lm5[1] + 0.4 + 0.35 * 0.125), `text_leader [0.5, 0.4]: the words' middle 1/2" right and 0.4" down from the line's middle (${JSON.stringify(D[4].words_at)})`);
  check(D[5].arrows === 'outside' && D[5].arrows_drawn === 'outside' && D[5].words_drawn === 'between' && D[1].arrows === 'inside' && D[1].arrows_drawn === 'inside', `arrows outside on a long one (words still between), inside on a short one (${D[5].arrows_drawn}/${D[5].words_drawn}, ${D[1].arrows_drawn})`);
  // the second row's extension lines cross the first row's dimension lines: broken there
  r = await dd({ action: 'edit', dims: [{ index: 6, breaks: 'auto' }, { index: 4, breaks: [{ line: 'extension', index: 2, from: 0.2, to: 0.4 }], break_size: 0.1875 }] });
  P = await paperDims();
  const brk = await cad.evaluate((ids) => ids.map((i) => window.jdcad.drawingWs.sheet.dims.find((d) => d.id === i)?.brk), [P[5].id, P[3].id]);
  check(r.ok && r.result.dimensions[5].breaks === 'auto' && r.result.dimensions[5].gaps >= 1 && (P[5].pd?.gaps || []).some((x) => x.role === 'ext'), `auto breaks: its extension line is cut where the row above crosses it (${JSON.stringify(P[5].pd?.gaps)})`);
  check(JSON.stringify(brk[1]) === JSON.stringify({ auto: false, size: 0.1875, manual: [{ role: 'ext', i: 1, t0: 0.2, t1: 0.4 }] }) && (P[3].pd?.gaps || []).some((x) => x.role === 'ext' && x.i === 1 && x.t0 === 0.2 && x.t1 === 0.4), `a break by hand stored as Dimension Break stores it, cut on the paper (${JSON.stringify(brk[1])})`);
  for (const [args, re, what] of [
    [{ index: 99, offset: 1 }, /dims\[0\]\.index: a dimension's index in "list", 1 to 6/, 'an index out of range'],
    [{ index: 1, side: 'left' }, /a horizontal dimension goes above or below what it measures, not left/, 'a side that does not go'],
    [{ index: 1, text_position: 'sideways' }, /text_position: "auto", "center", "start", "end", "above", "leader", or a number/, 'a word it does not know'],
    [{ index: 1, offset: 'far' }, /offset: paper inches out from what it measures/, 'an offset that is no number'],
    [{ index: 1, arrows: 'up' }, /arrows: "auto" .* "inside" or "outside"/, 'arrows it does not know'],
    [{ index: 1, breaks: [{ line: 'extension', index: 3, from: 0, to: 0.5 }] }, /breaks\[0\]\.index: 1 or 2/, 'a third extension line'],
    [{ index: 1, breaks: 'auto', break_size: 2 }, /break_size: paper inches, 1\/32 to 1\/2/, 'a break too wide'],
    [{ index: 1, text_position: 'center', text_leader: [1, 1] }, /text_leader: goes with text_position "leader"/, 'a leader with another place'],
  ]) {
    const d0 = await undoDepth();
    const x = await dd({ action: 'edit', dims: [args] });
    check(!x.ok && re.test(x.error || '') && (await undoDepth()) === d0, `${what} is refused, nothing changes (${x.error})`);
  }
  await cad.evaluate(() => window.jdcad.runCommand('undo'));
  await sleep(600);
  P = await paperDims();
  const brk0 = await cad.evaluate((i) => window.jdcad.drawingWs.sheet.dims.find((d) => d.id === i)?.brk || null, P[5].id);
  check(brk0 === null && P[5].pd?.gaps === undefined, 'undo takes the breaks back');
  await dd({ action: 'clear' });

  // ── 4b. ordinate dimensions: an origin and points, their words lined up off what they measure ──
  r = await dd({ action: 'add', dims: [{ view: 'FRONT VIEW', type: 'ordinate', origin: [0, 0, 0], points: [[3.75, 6, 0], [4.25, 6, 0], [24, 0, 0]], direction: 'horizontal', side: 'below', offset: 0.75 }] });
  P = await paperDims();
  const O = r.result?.dimensions || [];
  const xs = await paperAt([[0, 0], [3.75, 0], [4.25, 0], [24, 0]]);
  check(r.ok && r.result.added === 4 && O.map((x) => x.text).join(' ') === '0 3 3/4 4 1/4 24' && O.every((x) => x.kind === 'ordinate' && x.axis === 'horizontal' && x.follows_model), `four ordinates from the origin across (${r.ok ? O.map((x) => x.text).join(' ') : r.error})`);
  // (0.118.0 c118y) 3 3/4 and 4 1/4 stand too close for their words: those two spread apart about their middle (jogged
  // leaders); the others stay over their points
  const mid2 = (xs[1][0] + xs[2][0]) / 2;
  check(P.every((x, k) => nearly(x.pd?.at[1], plateBot[1] + 0.75) && nearly(x.pd?.p?.[0], xs[k][0]) && (k === 1 || k === 2 || nearly(x.pd?.at[0], xs[k][0])))
    && nearly((P[1].pd.at[0] + P[2].pd.at[0]) / 2, mid2) && P[2].pd.at[0] - P[1].pd.at[0] > Math.max(0.2, xs[2][0] - xs[1][0]),
  `on the paper: each word over its point (the two that crowd spread about their middle), all in one row 3/4" under the plate (${P.map((x) => x.pd?.at?.map((v) => v.toFixed(2)).join(',')).join(' | ')})`);
  r = await dd({ action: 'add', dims: [{ view: 'FRONT VIEW', type: 'ordinate', origin: [0, 0, 0], points: [[0, 0, 0.5]], direction: 'vertical', side: 'left', zero: false }] });
  P = await paperDims();
  check(r.ok && r.result.added === 1 && r.result.dimensions.at(-1).text === '1/2' && nearly(P.at(-1).pd?.at[0], plateBot[0] - 0.5), `a vertical one: 1/2 up, its words 1/2" left of the plate (${P.at(-1).pd?.at?.[0]?.toFixed(3)} vs ${(plateBot[0] - 0.5).toFixed(3)})`);
  r = await dd({ action: 'edit', dims: [{ index: 2, breaks: 'auto' }] });
  check(r.ok && r.result.dimensions[1].breaks === 'auto', 'an ordinate takes breaks');
  r = await dd({ action: 'edit', dims: [{ index: 2, offset: 1 }] });
  check(!r.ok && /dimension 2 is an ordinate one: offset is for linear dimensions \(breaks and break_size are for any\)/.test(r.error || ''), `an ordinate's offset by edit is refused and says what it takes (${r.error})`);
  for (const [spec, re, what] of [
    [{ type: 'ordinate', origin: [0, 0, 0], points: [[3.75, 6, 0]], direction: 'horizontal', side: 'left' }, /side: above or below/, 'a horizontal ordinate to the left'],
    [{ type: 'ordinate', points: [[3.75, 6, 0]] }, /origin: the model point/, 'no origin'],
    [{ type: 'ordinate', origin: [0, 0, 0], points: [], direction: 'horizontal' }, /points: the model points/, 'no points'],
    [{ type: 'ordinate', origin: [0, 0, 0], points: [[3.75, 6, 0]], direction: 'diagonal' }, /direction: horizontal .* or vertical/, 'a way it does not know'],
  ]) {
    const x = await dd({ action: 'add', dims: [{ view: 'FRONT VIEW', ...spec }] });
    check(!x.ok && re.test(x.error || ''), `${what} is refused with the fix (${x.error})`);
  }
  // linear add with its words' place, arrows and breaks at once
  r = await dd({ action: 'add', dims: [{ view: 'FRONT VIEW', type: 'linear', a: [0, 0, 0.5], b: [24, 0, 0.5], direction: 'horizontal', side: 'above', offset: 0.5, text_position: 0.25, arrows: 'outside', breaks: 'auto' }] });
  P = await paperDims();
  const nd = r.result?.dimensions?.at(-1);
  check(r.ok && nd.text_position === 0.25 && nd.arrows_drawn === 'outside' && nd.breaks === 'auto' && nearly(nd.words_at[0], P.at(-1).pd.a[0] + 0.25 * (P.at(-1).pd.b[0] - P.at(-1).pd.a[0])), `add with text_position 0.25, arrows outside and breaks: the words a quarter along (${JSON.stringify(nd?.words_at)})`);
  await dd({ action: 'clear' });

  // ── 5. the post moves and grows: the dimension on its axis follows ──
  r = await dd({ action: 'add', dims: [{ view: 'FRONT VIEW', type: 'linear', a: [24, 0, 0], b: { centerline: [31, 6, 5] }, side: 'below', offset: 0.5 }] });
  check(r.ok && r.result.dimensions[0].text === '6', 'the plate to the post: 6');
  await ok('set_parameter', { name: 'PX', expression: '34 in' });
  await ok('set_parameter', { name: 'PH', expression: '14 in' });
  await cad.evaluate(async () => { await window.jdcad.automation.settle?.(); await window.jdcad.drawingWs.refresh(); });
  r = await dd({ action: 'list' });
  check(r.ok && r.result.dimensions[0].text === '10' && r.result.dimensions[0].follows_model && !r.result.dimensions[0].orphaned, `the post moved 4 in and made taller: 10, still on its axis (${JSON.stringify(r.result?.dimensions?.[0])})`);
  await dd({ action: 'clear' });

  // ── 6. the GUI: Dimension snapped to the post's centerline and an edge middle ──
  const gui = await cad.evaluate(async () => {
    const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.label === 'FRONT VIEW'), X = w.xfs.get(v.id);
    const axisQ = X.P([34, 7]), midQ = X.P([12, 0.5]), cornerQ = X.P([24, 0]);
    const sa = w.snapAt(axisQ), sm = w.snapAt(midQ);
    window.jdcad.runCommand('dw.dim');
    await new Promise((r) => setTimeout(r, 300));
    const t = w.tool;
    const click = async (q) => { t.move(q); await t.down(q); };
    await click(cornerQ); await click(axisQ); await click([cornerQ[0] + 0.3, cornerQ[1] + 0.7]);
    await new Promise((r) => setTimeout(r, 400));
    const dm = w.sheet.dims.at(-1), pd = w.sheetModel().dims.find((x) => x.id === dm?.id);
    w.endTool?.();
    return { axis: sa && { type: sa.type, kind: sa.axis?.kind, u: sa.p[0] }, mid: sm && { type: sm.type, code: sm.code }, dim: dm && { b: dm.b?.kind, t: dm.b?.t, text: pd?.text, bx: pd?.b?.[0], ax: X.P([34, 0])[0] } };
  });
  check(gui.axis?.type === 'point' && gui.axis.kind === 'axis' && nearly(gui.axis.u, 34, 1e-4), `the pointer on the post's centerline snaps to it (${JSON.stringify(gui.axis)})`);
  check(gui.mid?.type === 'point' && gui.mid.code === 2, `the pointer at the top edge's middle snaps to it (${JSON.stringify(gui.mid)})`);
  check(gui.dim?.b === 'axis' && (gui.dim.text === '10' || (gui.dim.text?.whole === '10' && !gui.dim.text.num)) && nearly(gui.dim.bx, gui.dim.ax), `clicks make a dimension standing on the centerline: 10, its end on the axis (${JSON.stringify(gui.dim)})`);
  // EDIT DIMENSION: Offset and Text Position
  const id = (await paperDims()).at(-1).id;
  await cad.evaluate((i) => { window.jdcad.runCommand('drawing.editItem', { id: i }); }, id);
  await cad.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'EDIT DIMENSION'), null, { timeout: 10000 });
  const rows = await cad.evaluate(() => [...document.querySelectorAll('.modal .drow > label')].map((l) => l.textContent));
  check(rows.includes('Offset') && rows.includes('Text Position'), `EDIT DIMENSION has Offset and Text Position (${rows.join(', ')})`);
  const bad = await cad.evaluate(async () => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'EDIT DIMENSION'); const r = [...m.querySelectorAll('.drow')].find((x) => x.querySelector('label')?.textContent === 'Offset'); r.querySelector('input').value = 'far'; [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === 'OK').click(); await new Promise((q) => setTimeout(q, 400)); return { open: document.contains(m), toast: [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ') }; });
  check(bad.open && /Offset: type a length in inches/.test(bad.toast), `an offset that is no length keeps the dialog open and says what to type (${bad.toast})`);
  await cad.evaluate(async () => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'EDIT DIMENSION'); const row = (l) => [...m.querySelectorAll('.drow')].find((x) => x.querySelector('label')?.textContent === l); row('Offset').querySelector('input').value = '1'; const s = row('Text Position').querySelector('select'); s.value = 'above'; s.dispatchEvent(new Event('change', { bubbles: true })); [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === 'OK').click(); });
  await sleep(700);
  r = await dd({ action: 'list' });
  P = await paperDims();
  check(r.ok && nearly(r.result.dimensions.at(-1).offset, 1, 1e-3) && r.result.dimensions.at(-1).text_position === 'above' && nearly(P.at(-1).pd?.at[1], plateBot[1] + 1), `Offset 1 and Over the Line: on the paper 1" under the plate (${JSON.stringify(r.result?.dimensions?.at(-1))})`);

  // ── 7. the hole cut exactly through is THRU ──
  r = await tool('drawing_symbols', { action: 'holes', view: 'FRONT VIEW' });
  const hole = r.result?.holes?.[0];
  check(r.ok && hole?.through === true && hole.depth === 0 && Math.abs(hole.center[2]) < 1e-6, `the hole is THRU, starting on the plate (${JSON.stringify(hole)})`);
  void origin;
  const errs = logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|automation drawing_dimensions/.test(l));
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
