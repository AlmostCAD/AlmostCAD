// AI control of AlmostTakeoff through the real chain (0.87.0; 0.106.1: no CUI look and no question): Electron AlmostCAD (throw-away
// profile) -> its loopback endpoint -> the main process -> AlmostTakeoff's page, driven by the MCP bridge that Electron itself runs
// as Node, as Claude Desktop starts it. Made-up sets only (test/fixtures/jdtakeoff, and some made here). The checks:
//   1. the tool is listed (63 tools on the bridge); state with the tab closed says so and does not open it
//   2. open opens the set it names, with no question: a set whose first sheet shows a CUI banner, a set beside an old
//      "(AlmostTakeoff CUI)" folder, a link to it - the tab comes up, the set is read, the AI gets its sheets; no dialog on the
//      person's screen, no answer kept; READ has no CUI Set and no AI Access
//   3. a set marked CUI by an older version: its review (and only that) is carried over into AlmostTakeoff's settings folder,
//      and the old folder is left byte for byte as it was
//   4. the made-up sample set: read in the background (state with wait), then sheets, lists, rows, row, to_check, flags,
//      snapshot (a PNG image)
//   5. accept counts as checked and shows the AI tag; fix stays to check until the person accepts it; the person's own check
//      is never overwritten; reset takes back only the AI's work; an open dialog on the person's screen is waited for
//   6. send to TAKEOFF (the takeoff beside the set, AlmostCAD in front), export CSV (never over a file without overwrite), save
//   7. close, then the tab is closed and state says so; no page errors
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-takeoff-ai.mjs       (needs `node build.mjs` first)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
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
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-tkai-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-tkai-work-'));
const xdg = path.join(profile, 'xdg');
const docs = path.join(profile, 'Documents');
const infoFile = path.join(profile, 'automation.json');
const script = path.join(profile, 'mcp', 'jdcad-mcp.cjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 200) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };
const readInfo = () => { try { return JSON.parse(fs.readFileSync(infoFile, 'utf8')); } catch { return null; } };
// JDCAD_SHOTS=<folder>: pictures of the new screens, for a look by eye (made-up sets only)
const SHOTS = process.env.JDCAD_SHOTS ? path.resolve(process.env.JDCAD_SHOTS) : null;
const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await sleep(400); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }).catch((e) => console.log(`(no picture ${name}: ${e.message})`)); };

// ── the made-up sets ──
const FIXT = path.join(ROOT, 'test', 'fixtures', 'jdtakeoff', 'sample-set.pdf');
const SET = path.join(work, 'Sample Set.pdf');
const OLD = path.join(work, 'Marked Set.pdf'); // an older version's CUI set: its folder beside it holds the review
const LINK = path.join(work, 'Link To Marked.pdf');
const BANNER = path.join(work, 'Banner Set.pdf');
fs.copyFileSync(FIXT, SET);
fs.copyFileSync(FIXT, OLD);
const OLD_DIR = `${OLD} (AlmostTakeoff CUI)`;
fs.mkdirSync(path.join(OLD_DIR, 'ocr'), { recursive: true });
fs.writeFileSync(path.join(OLD_DIR, 'cui.json'), JSON.stringify({ on: true }));
fs.writeFileSync(path.join(OLD_DIR, 'review.json'), JSON.stringify({ v: 1, engine: 0, items: { 's2:VAV-1': { s: 'accepted', t: '' } }, threads: {} }));
fs.writeFileSync(path.join(OLD_DIR, 'recovery.json'), JSON.stringify({ time: 1, text: '{}' }));
fs.writeFileSync(path.join(OLD_DIR, 'ocr', `${'b'.repeat(40)}.json`), '[]');
/** Every file under a folder, with its hash and size and time: to show the old folder is left as it was. */
const snap = (dir) => { const o = {}; const walk = (d) => { for (const n of fs.readdirSync(d).sort()) { const f = path.join(d, n); const st = fs.statSync(f); if (st.isDirectory()) { o[`${path.relative(dir, f)}/`] = 'dir'; walk(f); } else o[path.relative(dir, f)] = `${crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')} ${st.mtimeMs}`; } }; walk(dir); return o; };
const OLD_BEFORE = snap(OLD_DIR);
let linked = true;
try { fs.symlinkSync(OLD, LINK); } catch { linked = false; }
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
  const client = new Client({ name: 'electron-takeoff-ai-test', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: ELECTRON, args: [script], stderr: 'pipe', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', JDCAD_AUTOMATION_FILE: infoFile } });
  await client.connect(transport);
  const call = async (args = {}) => {
    const r = await client.callTool({ name: 'almosttakeoff', arguments: args }, undefined, { timeout: 240000 });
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

  // ── 1. the tool; state with the tab closed ──
  const { tools } = await client.listTools();
  const tool = tools.find((t) => t.name === 'almosttakeoff');
  check(tools.length === 65 /* 50 + 0.113.0: scripts, drawing_symbols, scene_light, render_to_file, storyboard, publish_video, surface_analysis, form; 0.116.0: cut; 0.117.0: print, cam; 0.118.0: drawing_layout; the bridge +2; 0.125.0: almostvector */ && !!tool && tool.inputSchema.properties.action.enum.includes('to_check') && !('pages' in tool.inputSchema.properties), `the tool is listed (${tools.length} tools)`);
  let r = await call({ action: 'state' });
  check(r.ok && r.result.tab === 'closed' && r.result.open === false, `state with the tab closed says so (${JSON.stringify(r.result)})`);
  check(!(await hubState()).tabs.includes('takeoff'), 'and does not open it');
  r = await call({ action: 'rows', list: 'devices' });
  check(!r.ok && /No drawing set is open/.test(r.error) && !(await hubState()).tabs.includes('takeoff'), 'a lookup with no set open says so and opens nothing');

  // ── 2. open opens the set it names: no question, no look for markings ──
  r = await call({ action: 'open', path: path.join(work, 'notes.txt') });
  check(!r.ok, 'a file that is not a drawing set is refused');
  check(!(await hubState()).tabs.includes('takeoff'), 'and opens nothing');
  const pending = await call({ action: 'open', path: BANNER });
  check(pending.ok && pending.result.state === 'reading' && !/CUI|marking/i.test(pending.result.message), `a set with a CUI banner on its first sheet: open returns at once, in plain words (${JSON.stringify(pending.result)})`);
  const tk = await pageOf(/^app:\/\/jdcad\/jdtakeoff\/index\.html/, 60000);
  check(!!tk, 'the tab starts');
  watch(tk);
  r = await until(async () => { const x = await call({ action: 'state', wait: 20 }); return x.ok && x.result.state !== 'reading' && !x.result.reading ? x : null; }, 120000, 100);
  check(r?.ok && r.result.open === true && r.result.name === 'Banner Set.pdf' && r.result.sheets === 1 && !('cleared' in r.result), `it is read and the AI is told about it (${JSON.stringify(r?.result).slice(0, 200)})`);
  r = await call({ action: 'sheets' });
  check(r.ok && r.result.sheets.length === 1, 'sheets answers');
  check(await tk.evaluate(() => !document.querySelector('.jp-dlg')), 'no question was put to the person');
  check(!fs.existsSync(path.join(profile, 'jdtakeoff', 'ai-sets.json')), 'no answer is kept anywhere');
  const toasts = await tk.evaluate(() => [...document.querySelectorAll('.jp-toast')].map((t) => t.textContent).join(' '));
  check(!/CUI/i.test(toasts), `the screen says nothing of markings (${toasts.slice(0, 120)})`);
  check((await hubState()).active === 'takeoff', 'the tab is in front while the AI works in it');

  // ── 3. a set marked CUI by an older version: only its review is carried over, the old folder is left alone ──
  r = await call({ action: 'open', path: OLD, replace: true });
  check(r.ok && r.result.state === 'reading', `a set beside an old CUI folder opens as any set (${JSON.stringify(r.result)})`);
  r = await until(async () => { const x = await call({ action: 'state', wait: 20 }); return x.ok && x.result.state !== 'reading' && !x.result.reading ? x : null; }, 180000, 100);
  check(r?.ok && r.result.open === true && r.result.name === 'Marked Set.pdf' && r.result.sheets === 3, `read (${JSON.stringify(r?.result).slice(0, 160)})`);
  check(await tk.evaluate(() => window.jdtakeoff.review.items['s2:VAV-1']?.s === 'accepted'), 'it came up with the review kept beside it');
  const kept = fs.readdirSync(path.join(profile, 'jdtakeoff', 'reviews'));
  check(kept.length === 1 && JSON.parse(fs.readFileSync(path.join(profile, 'jdtakeoff', 'reviews', kept[0]), 'utf8')).items['s2:VAV-1'].s === 'accepted', `the review is kept in the settings folder from then on (${kept.join()})`);
  check(JSON.stringify(snap(OLD_DIR)) === JSON.stringify(OLD_BEFORE), 'the old folder and everything in it is byte for byte as it was (cui.json, recovery copy, OCR words, review)');
  check(await until(() => { try { return JSON.parse(fs.readFileSync(path.join(profile, 'jdtakeoff', 'recent.json'), 'utf8')).some((e) => /Marked Set/.test(e.path)); } catch { return false; } }, 10000), 'the set is on Recent as any set');
  if (linked) {
    r = await call({ action: 'open', path: LINK, replace: true });
    check(r.ok, 'a link to it opens too');
    await until(async () => { const x = await call({ action: 'state', wait: 20 }); return x.ok && x.result.state !== 'reading' && !x.result.reading ? x : null; }, 180000, 100);
  }
  const cmds = await tk.evaluate(() => window.jdtakeoff.paletteCommands().map((c) => c.id));
  check(!cmds.includes('cui') && !cmds.includes('ai-allow') && cmds.includes('open') && cmds.includes('get-oda'), `READ has no CUI Set and no AI Access (${cmds.slice(0, 6).join()})`);
  await shot(tk, 'read-group');

  // ── 4. the sample set: read in the background, looked at ──
  const open = await call({ action: 'open', path: SET, replace: true });
  check(open.ok && open.result.state === 'reading', 'open returns at once');
  r = await until(async () => { const x = await call({ action: 'state', wait: 20 }); return x.ok && x.result.state !== 'reading' && !x.result.reading ? x : null; }, 180000, 100);
  check(r?.ok && r.result.open === true && r.result.name === 'Sample Set.pdf' && r.result.sheets === 3 && r.result.plan_views === 1, `read (${JSON.stringify(r?.result).slice(0, 220)})`);
  // (0.113.0) an AI open adds a tab: the sets opened before are still open, listed under sets, the front one marked
  check(Array.isArray(r.result.sets) && r.result.sets.length >= 2 && r.result.sets.filter((x) => x.active).length === 1 && r.result.sets.find((x) => x.active)?.name === 'Sample Set.pdf' && r.result.sets.some((x) => x.name === 'Marked Set.pdf'), `open added a tab: state lists the open sets (${JSON.stringify(r.result.sets)})`);
  check(await tk.evaluate((n) => document.querySelectorAll('.tk-settabs .jp-doctab').length === n, r.result.sets.length), 'the tab bar shows one tab for each set listed');
  const again = await call({ action: 'open', path: SET });
  check(again.ok && again.result.state !== 'reading' && again.result.sets.length === r.result.sets.length, `opening the set that is open brings it up: no second tab, no new reading (${JSON.stringify(again.result).slice(0, 120)})`);
  // (0.118) each set listed with its id and path; switch by id brings its tab up (the tab bar's active tab), and back by path
  const marked = r.result.sets.find((x) => x.name === 'Marked Set.pdf');
  check(r.result.sets.every((x) => /^set\d+$/.test(x.id) && typeof x.path === 'string' && x.path.length > 4), `each set has its id and path (${JSON.stringify(r.result.sets.map((x) => [x.id, x.path]))})`);
  const sw = await call({ action: 'switch', set: marked.id });
  const tabNow = () => tk.evaluate(() => document.querySelector('.tk-settabs .jp-doctab.active .jp-doctab-name')?.textContent || '');
  check(sw.ok && sw.result.sets.find((x) => x.active)?.id === marked.id && await tabNow() === 'Marked Set.pdf', `switch by id brings Marked Set.pdf's tab up (${JSON.stringify(sw.result?.sets || sw.error)})`);
  const back = await call({ action: 'switch', path: SET });
  check(back.ok && back.result.name === 'Sample Set.pdf' && await tabNow() === 'Sample Set.pdf', `switch by path brings Sample Set.pdf back (${back.error || ''})`);
  const read = r.result.read;
  r = await call({ action: 'sheets' });
  check(r.ok && r.result.sheets.map((s) => s.number).join() === 'M-001,M-101,M-601', 'sheets');
  r = await call({ action: 'lists' });
  check(r.ok && r.result.lists.some((l) => l.id === 'devices' && l.rows === 5) && r.result.read === read, 'lists');
  r = await call({ action: 'rows', list: 'devices', limit: 2 });
  check(r.ok && r.result.rows.length === 2 && r.result.next_offset === 2 && r.result.total === 5, 'rows, paged');
  r = await call({ action: 'row', id: 'p0:t:0' });
  check(r.ok && r.result.editable.map((e) => e.key).join() === 'type,cfm,room,vav', 'row: what can be changed');
  r = await call({ action: 'to_check' });
  check(r.ok && r.result.total >= 1 && r.result.to_check.every((x) => x.why?.length), `to_check: the work list (${r.result?.total})`);
  r = await call({ action: 'flags' });
  check(r.ok && r.result.sheets === 3, 'flags');
  r = await call({ action: 'snapshot', sheet: 'M-101', max_px: 800 });
  const img = r.content?.find((c) => c.type === 'image');
  check(r.ok && img?.mimeType === 'image/png' && Buffer.from(img.data, 'base64').subarray(0, 4).toString('hex') === '89504e47' && r.result.page === 2, `snapshot of a sheet: a PNG (${r.result?.width}x${r.result?.height})`);
  r = await call({ action: 'snapshot', id: 'p0:t:0' });
  check(r.ok && r.content.some((c) => c.type === 'image') && Array.isArray(r.result.box), 'snapshot of a row: outlined');
  check((await hubState()).active === 'takeoff', 'what the AI looks at is on the person\'s screen');

  // ── 5. reviewing: AI accept counts and shows the tag; fix stays to check; the person's check is theirs ──
  await tk.evaluate(() => window.jdtakeoff.pickRow('s1:EF-1').then(() => window.jdtakeoff.accept()));
  r = await call({ action: 'accept', ids: ['s2:VAV-1', 's2:VAV-2', 's1:EF-1'] });
  check(r.ok && r.result.accepted === 2 && r.result.skipped.length === 1 && /the person already/.test(r.result.skipped[0].why), `accept: two checked, the person's own check skipped (${JSON.stringify(r.result?.skipped)})`);
  let rv = await tk.evaluate(() => ({ a: window.jdtakeoff.review.items['s2:VAV-1'], p: window.jdtakeoff.review.items['s1:EF-1'] }));
  check(rv.a?.s === 'accepted' && rv.a.by === 'ai' && rv.p?.s === 'accepted' && !rv.p.by, 'stored: by ai for the AI, nothing for the person');
  await tk.evaluate(() => window.jdtakeoff.showList('vavs', {}).then(() => window.jdtakeoff.showList('s2')));
  await sleep(300);
  const badge = await tk.evaluate(() => [...document.querySelectorAll('.jp-sn-mark .tk-ai')].map((b) => b.textContent));
  check(badge.length >= 2 && badge.every((t) => t === 'AI'), `the AI tag is on the review list (${badge.length})`);
  await shot(tk, 'ai-tags');
  const sec = await tk.evaluate(() => [...document.querySelectorAll('.tk-ai-item')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
  check(sec.length >= 1, `a "Done by AI" section lists them (${sec.join(' | ')})`);
  await tk.evaluate(() => window.jdtakeoff.showList('s2', { aiOnly: true }));
  await sleep(200);
  check(await tk.evaluate(() => window.jdtakeoff.aiOnly === true), 'the list can show only what AI did');
  await shot(tk, 'ai-only');
  r = await call({ action: 'fix', id: 'p0:t:0', values: { cfm: '321' } });
  check(r.ok && r.result.status === 'check' && r.result.changed.join() === 'cfm', 'fix: the value is in, still to check');
  rv = await tk.evaluate(() => window.jdtakeoff.review.items['p0:t:0']);
  check(rv.by === 'ai' && !!rv.ai && rv.cells.cfm === '321', 'stored as from an AI, not as accepted');
  if (SHOTS) { await tk.evaluate(() => window.jdtakeoff.pickRow('p0:t:0')); await shot(tk, 'ai-fixed-row'); }
  r = await call({ action: 'accept', ids: ['p0:t:0'] });
  check(r.ok && r.result.accepted === 0 && /values are from AI/.test(r.result.skipped[0].why), 'AI cannot accept its own fix');
  r = await call({ action: 'fix', id: 'p0:t:1', values: { cfm: 'plenty' } });
  check(!r.ok && /not a number/.test(r.error), 'a bad value is refused with the reason');
  r = await call({ action: 'accept', ids: ['p0:r:0'] });
  check(!r.ok && /pass read/.test(r.error), 'a duct run id needs the read counter');
  r = await call({ action: 'accept', ids: ['p0:r:0'], read: read + 5 });
  check(!r.ok && /read again since/.test(r.error), 'a stale counter is refused');
  // a dialog open on the person's screen is waited for
  await tk.evaluate(() => { window.jdtakeoff.pickRow('s2:VAV-2').then(() => window.jdtakeoff.run('edit')); });
  await tk.waitForSelector('.jp-dlg', { timeout: 10000 });
  r = await call({ action: 'reject', ids: ['s0:A'] });
  check(!r.ok && /A dialog is open/.test(r.error), `an open dialog is waited for (${(r.error || '').slice(0, 80)})`);
  await tk.click('.jp-dlg-btns .jp-btn:text-is("Cancel")');
  r = await call({ action: 'reject', ids: ['s0:A'] });
  check(r.ok && r.result.left_out === 1, 'then reject leaves a row out');
  r = await call({ action: 'reset', ids: ['s0:A', 's1:EF-1', 'p0:t:0'] });
  check(r.ok && r.result.reset === 2 && r.result.skipped.length === 1, 'reset takes back only the AI\'s work');
  // the person accepts an AI fix himself: the tag goes
  await call({ action: 'fix', id: 'p0:t:0', values: { cfm: '321' } });
  await tk.evaluate(() => window.jdtakeoff.pickRow('p0:t:0').then(() => window.jdtakeoff.accept()));
  rv = await tk.evaluate(() => window.jdtakeoff.review.items['p0:t:0']);
  check(rv.s === 'accepted' && !rv.by, 'when the person accepts it himself the AI tag goes');

  // ── 6. send, export, save ──
  r = await call({ action: 'send', to: 'takeoff', sheet: 'M-101' });
  const tkFile = path.join(work, 'Sample Set M-101 HVAC - FLOOR PLAN.takeoff.json');
  check(r.ok && r.result.sent === 'takeoff', `send to TAKEOFF (${JSON.stringify(r.ok ? r.result : r)?.slice(0, 200)})`);
  check(!!(await until(() => fs.existsSync(tkFile), 30000)), 'the takeoff is written beside the set');
  check((await until(async () => (await hubState()).active === 'jdcad', 30000)) === true, 'AlmostCAD comes to the front');
  const csv = path.join(work, 'out.csv');
  r = await call({ action: 'export', format: 'csv', path: csv });
  check(r.ok && fs.existsSync(csv) && fs.readFileSync(csv, 'utf8').includes('VAV-1'), 'export CSV');
  r = await call({ action: 'export', format: 'csv', path: csv });
  check(!r.ok && /already exists: pass overwrite: true/.test(r.error), 'never over a file without overwrite');
  r = await call({ action: 'export', format: 'csv', path: csv, overwrite: true });
  check(r.ok, 'overwrite: true replaces it');
  r = await call({ action: 'save' });
  check(r.ok && r.result.saved === true, 'save');

  // ── 7. read again, close ──
  r = await call({ action: 'read' });
  check(r.ok && r.result.state === 'reading', 'read');
  r = await until(async () => { const x = await call({ action: 'state', wait: 20 }); return x.ok && x.result.state !== 'reading' && !x.result.reading ? x : null; }, 180000, 100);
  check(r?.ok && r.result.open === true && r.result.read === read + 1, `read again: the counter is up (${r?.result?.read})`);
  r = await call({ action: 'close' });
  check(r.ok && r.result.closed === true, 'close');
  // (0.112.0) each open added a tab: close lets go of the set on show only, and state lists the sets that are left
  r = await call({ action: 'state' });
  const left = r.ok && Array.isArray(r.result.sets) ? r.result.sets.length : 0;
  check(r.ok && (left === 0 ? r.result.open === false : r.result.open === true && r.result.sets.some((x) => x.active)), `close lets go of the set on show only (${left} left, listed under sets)`);
  for (let i = 0; i < 10 && r.ok && r.result.open; i++) { await call({ action: 'close' }); r = await call({ action: 'state' }); }
  check(r.ok && r.result.open === false, 'nothing is open once every set is closed');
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
