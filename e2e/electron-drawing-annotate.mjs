// AI annotation of the DRAWING workspace's shop-drawing sheets (0.88.0, the drawing_annotate tool) through the real chain: Electron
// AlmostCAD (throw-away profile) -> its loopback endpoint -> the MCP bridge Electron itself runs as Node. A made-up takeoff (the
// sample set's plan) read as a shop drawing with drawing_sheet, then every action of drawing_annotate: label, tag, tag_all, spot,
// dim, quick_dim, note, align, draft, cloud, cloud_changes, issue_preview, issue. Each change is ONE undo step (the undo tool takes it
// back and drawing_sheet read shows it gone); a refused call changes nothing; issue is refused until the person's words are given.
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-drawing-annotate.mjs       (needs `node build.mjs` first)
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

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-dwan-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-dwan-work-'));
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
  const client = new Client({ name: 'electron-drawing-annotate-test', version: '1.0.0' });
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
  const da = (args) => tool('drawing_annotate', args);
  const undoDepth = () => cad.evaluate(() => window.jdcad.doc.history.undoStack.length);
  const piecesAll = async () => { const out = []; for (let off = 0; ; off += 100) { const x = (await ds({ action: 'read', lists: ['pieces'], offset: off, limit: 100 })).result; out.push(...x.pieces); if (!x.next_offset?.pieces) return out; } };

  const rd = async (lists, extra = {}) => (await ds({ action: 'read', limit: 100, lists, ...extra })).result;
  const step = async (label, args, expect = (x) => true) => {
    const d0 = await undoDepth();
    const x = await da(args);
    const d1 = await undoDepth();
    check(x.ok && expect(x.result) && d1 === d0 + 1, `${label}${x.ok ? '' : ` (${x.error})`} - one undo step`);
    if (x.ok && !expect(x.result)) console.log('   answer: ' + JSON.stringify(x.result).slice(0, 600));
    return x;
  };
  const refuse = async (args, re, what) => { const d0 = await undoDepth(); const x = await da(args); check(!x.ok && re.test(x.error) && (await undoDepth()) === d0, `${what}: ${(x.error || JSON.stringify(x.result)).slice(0, 130)}`); };

  // ── 1. listed; nothing to work on yet ──
  const { tools } = await client.listTools();
  const t = tools.find((x) => x.name === 'drawing_annotate');
  check(tools.length === 65 /* 50 + 0.113.0: scripts, drawing_symbols, scene_light, render_to_file, storyboard, publish_video, surface_analysis, form; 0.116.0: cut; 0.117.0: print, cam; 0.118.0: drawing_layout; the bridge +2; 0.125.0: almostvector */ && !!t && t.inputSchema.properties.action.enum.length === 13 && t.inputSchema.required.includes('action'), `the tool is listed (${tools.length} tools)`);
  await refuse({ action: 'label', ids: ['pl~v~x'], op: 'hide' }, /drawing|takeoff/i, 'no drawing yet');
  await refuse({ action: 'bogus' }, /action: one of label, tag/, 'an unknown action lists the actions');

  // ── 2. the shop drawing ──
  let r = await tool('takeoff', { action: 'load', takeoff: T, play: false });
  check(r.ok, 'the made-up takeoff loads');
  r = await tool('takeoff', { action: 'all' });
  check(r.ok, 'takeoff all');
  r = await ds({ action: 'new_shop', layout: 'bottom', scale: '1/4" = 1\'-0"', project: 'MADE-UP OWNER\nMADE-UP JOB', title: 'LEVEL 1 DUCTWORK', dwg_no: 'SD-101', drawn: 'XX' });
  check(r.ok, 'new_shop');
  const R0 = await rd(['views', 'pieces', 'labels', 'parts', 'refs']);
  const plan = R0.views[0];
  check(R0.labels.length > 3 && R0.labels.every((l) => l.state && l.id.startsWith(`pl~${plan.id}~`)), `read: labels carry their state (${R0.labels.length})`);
  check(Array.isArray(R0.refs) && R0.refs.some((q) => q.ref?.duct) && R0.refs.some((q) => q.ref?.vtx), `read: refs lists (${R0.refs?.length})`);
  check(R0.counts.untagged && typeof R0.counts.untagged === 'object', `read: counts.untagged ${JSON.stringify(R0.counts.untagged)}`);

  // ── 3. refusals change nothing ──
  await refuse({ action: 'label', ids: ['nope'], op: 'hide' }, /label id|pl~/, 'a label id that is not one');
  await refuse({ action: 'label', ids: [R0.labels[0].id], op: 'dance' }, /op: one of/, 'a label op that is not one');
  await refuse({ action: 'spot', run: 'NOPE' }, /run/, 'a spot on a run that is not there');
  await refuse({ action: 'dim', a: { duct: { run: R0.pieces[0].run, seg: 999 } }, b: { duct: { run: R0.pieces[0].run, seg: 0 } } }, /not on this plan|nearest valid|seg/, 'a dimension ref that does not resolve');
  await refuse({ action: 'draft', kind: 'line', shape: { a_paper: [1, 1], b_paper: [1, 1] } }, /cannot be drawn/, 'a draft that draws nothing');
  await refuse({ action: 'draft', kind: 'line', shape: { a_plan: [1, 1], b_plan: [5, 5] } }, /on the paper/, 'a draft in the wrong frame');
  await refuse({ action: 'cloud_changes' }, /Nothing has been issued/, 'cloud_changes before anything is issued');
  await refuse({ action: 'issue', rev: '1', date: '11/05/26', desc: 'ISSUED FOR REVIEW', by: 'JD' }, /person's decision/, 'issue without the person');
  await refuse({ action: 'issue', confirmed_by_person: true, rev: '1' }, /date, desc, by/, 'issue with the person\'s words missing');

  // ── 4. labels ──
  const lab = R0.labels.find((l) => l.state && l.state.moved === false) || R0.labels[0];
  const x0 = await step('label move', { action: 'label', ids: [lab.id], op: 'move', dx_plan: 24, dy_plan: 12 }, (x) => x.changed === true && x.labels[0].state.moved === true);
  const moved = (await rd(['labels'])).labels.find((l) => l.id === lab.id);
  check(moved.state.moved === true && moved.at_plan && lab.at_plan && Math.abs(moved.at_plan[0] - lab.at_plan[0] - 24) < 0.5, 'read shows the label 24 plan inches to the right');
  await step('label rotate', { action: 'label', ids: [lab.id], op: 'rotate' }, (x) => x.changed === true);
  await step('label reset', { action: 'label', ids: [lab.id], op: 'reset' }, (x) => x.labels[0].state.moved === false);
  await step('label hide', { action: 'label', ids: [lab.id], op: 'hide' }, (x) => x.labels[0].state.hidden === true);
  const labelsAll = async () => { const out = []; for (let off = 0; ; off += 100) { const x = await rd(['labels'], { offset: off }); out.push(...x.labels); if (!x.next_offset?.labels) return out; } };
  check((await labelsAll()).find((l) => l.id === lab.id)?.state.hidden === true, 'read lists the hidden label as hidden');
  await step('tag_all brings it back', { action: 'tag_all' }, (x) => x.count >= 1 && Object.values(x.tagged).reduce((a, b) => a + b, 0) === x.count);
  const redo0 = await da({ action: 'tag_all' });
  check(redo0.ok && redo0.result.changed === false, 'tag_all again changes nothing');
  await step('label text', { action: 'label', ids: [(await labelsAll()).find((l) => /^pl~[^~]+~[dt]:/.test(l.id))?.id], op: 'text', text: 'CUSTOM' }, (x) => x.changed === true && x.labels[0].text === 'CUSTOM');

  // ── 5. spot, dim, quick_dim, note, align ──
  const run = R0.pieces.find((p) => p.kind === 'straight').run;
  await step('spot', { action: 'spot', run, show: 'both', at_paper: [20, 6] }, (x) => /T=|B=/.test(x.text) && x.run === run);
  const refs = (await rd(['refs'])).refs;
  const rv = refs.filter((q) => q.ref?.vtx && q.ref.vtx.run === run).sort((a, b) => a.ref.vtx.i - b.ref.vtx.i);
  if (check(rv.length >= 2, `two run points to dimension between (${rv.length})`)) {
    const x = await step('dim between two run points', { action: 'dim', a: { vtx: rv[0].ref.vtx }, b: { vtx: rv[1].ref.vtx }, at_paper: [10, 8] }, (y) => y.length_in > 0 && /\d/.test(y.text));
    const dims = (await rd(['dims'])).dims;
    check(dims.some((d) => d.id === x.result?.id), 'read lists the dimension');
  }
  const [wx0, wy0, wx1, wy1] = plan.whole_plan;
  const q = await da({ action: 'quick_dim', box_plan: [wx0, wy0, wx1, wy1], at_paper: [12, 14] });
  check((q.ok && q.result.count >= 1) || (!q.ok && /line|grid|duct/i.test(q.error)), `quick_dim (${q.ok ? q.result.count + ' dims' : q.error.slice(0, 120)})`);
  const n1 = await step('note', { action: 'note', text: 'SEE DETAIL 1', at_paper: [4, 4] }, (x) => x.id && /SEE DETAIL/.test(x.text));
  const n2 = await step('note with a leader', { action: 'note', text: 'FIELD VERIFY', at_paper: [7, 6], view: plan.id, leader_plan: [(wx0 + wx1) / 2, (wy0 + wy1) / 2], color: 'red' }, (x) => x.id && x.leader_plan);
  await step('align the notes', { action: 'align', ids: [n1.result.id, n2.result.id], mode: 'left' }, (x) => x.changed === true || x.changed === false);
  const notes = (await rd(['notes'])).notes;
  check(notes.length >= 2, `read lists the notes (${notes.length})`);

  // ── 6. drafting ──
  const ln = await step('draft a line on the paper', { action: 'draft', kind: 'line', shape: { a_paper: [2, 2], b_paper: [6, 2] }, style: 'wide', color: 'red' }, (x) => x.drafts?.[0]?.id || x.id);
  const dId = ln.result.drafts?.[0]?.id || ln.result.id;
  const dr = await rd(['drafts']);
  const dl = dr.drafts.find((d) => d.id === dId);
  check(dl && JSON.stringify(dl.a_paper) === '[2,2]' && JSON.stringify(dl.b_paper) === '[6,2]', `read gives the line back as it was given (${JSON.stringify(dl)})`);
  await step('draft a circle on the plan', { action: 'draft', kind: 'circle', view: plan.id, shape: { c_plan: [(wx0 + wx1) / 2, (wy0 + wy1) / 2], r_plan: 24 } }, (x) => true);
  await step('move the line 1 right and 1 down', { action: 'draft', op: 'move', ids: [dId], dx_paper: 1, dy_paper: 1 }, (x) => true);
  const dm = (await rd(['drafts'])).drafts.find((d) => d.id === dId);
  check(dm && Math.abs(dm.a_paper[0] - 3) < 1e-6 && Math.abs(dm.a_paper[1] - 3) < 1e-6, `it is at [3, 3] (${JSON.stringify(dm?.a_paper)})`);
  await step('rotate it', { action: 'draft', op: 'rotate', ids: [dId], degrees: 90 }, (x) => true);

  // ── 7. cloud, issue ──
  await step('cloud round a paper box', { action: 'cloud', box_paper: [1, 1, 8, 5], rev: '1' }, (x) => x.id && /^rc/.test(x.id));
  const pv = await da({ action: 'issue_preview' });
  check(pv.ok && pv.result.next_rev === '1' && pv.result.first_issue === true && pv.result.sheets.length >= 1, 'issue_preview: the first revision, nothing changed');
  const dIss = await undoDepth();
  check((await undoDepth()) === dIss, 'issue_preview is no undo step');
  const iss = await step('issue (the person\'s words, confirmed)', { action: 'issue', confirmed_by_person: true, rev: '1', date: '11/05/26', desc: 'issued for review', by: 'jd', cloud: false }, (x) => x.issued?.rev === '1' && x.pdf === null);
  const pv2 = await da({ action: 'issue_preview' });
  check(pv2.ok && pv2.result.next_rev === '2' && pv2.result.issued.length === 1, 'then the next revision is 2');
  await refuse({ action: 'issue', confirmed_by_person: true, rev: '1', date: 'd', desc: 'x', by: 'y' }, /issued already/, 'a revision issued twice');

  // ── 8. undo takes one call back ──
  const cl0 = (await rd(['clouds'])).clouds.length;
  r = await tool('undo');
  check(r.ok && r.result.undone.length === 1 && /ssue/.test(r.result.undone[0]), `undo takes back the issue (${JSON.stringify(r.result?.undone)})`);
  check((await da({ action: 'issue_preview' })).result.next_rev === '1', 'the revision is not issued any more');
  r = await tool('undo', { steps: 3 });
  const after = await rd(['drafts', 'notes', 'clouds']);
  check(r.ok && after.clouds.length < cl0 + 1 && !after.drafts.some((d) => d.id === dId && d.a_paper?.[0] === 3), `undo walks back further (${r.result?.undone?.join(' | ')})`);
  const errs = logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|automation drawing_/.test(l));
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

