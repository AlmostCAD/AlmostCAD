// AlmostTakeoff's tab through real Electron (throw-away profile; made-up sets from test/fixtures/jdtakeoff):
//   - Home: the AlmostTakeoff tile opens like the others, with its recent sets; a recent set opens in its tab and is read
//   - the review is kept in the profile (jdtakeoff/reviews) as it is done
//   - Ask AI through the real bridge to a stand-in LM Studio on this PC (its port in AlmostTakeoff's settings)
//   - To AlmostCAD TAKEOFF: the takeoff written beside the set, AlmostCAD's tab comes up with it open in TAKEOFF and its sheet
//     found next to it
//   - To JDuctCAM: JDuctCAM started from its folder (a stand-in), the job read and saved there, opened in its tab
//   - a character no font of the set names, learned from the same font installed (~/.fonts) into the glyph library
//   - the tab closed and opened again; no page errors
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-jdtakeoff.mjs       (needs `node build.mjs` first)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-takeoff-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-takeoff-work-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const answers = async (port) => { try { return (await fetch(`http://127.0.0.1:${port}/api/options`)).ok; } catch { return false; } };
const until = async (fn, ms = 30000, step = 200) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };

// the sets and the font "installed" on this PC
const SET = path.join(work, 'Sample Set.pdf');
const GLYPHS = path.join(work, 'Glyph Set.pdf');
fs.copyFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.pdf'), SET);
fs.copyFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/glyph-set.pdf'), GLYPHS);
fs.mkdirSync(path.join(work, '.fonts'));
fs.copyFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/TestSans-mini.ttf'), path.join(work, '.fonts', 'testsans.ttf'));
// a stand-in JDuctCAM where the hub knows to start it from
const JD_PORT = await freePort();
const mockDir = path.join(work, 'JDuctCAM-test');
fs.mkdirSync(mockDir);
fs.copyFileSync(path.join(ROOT, 'e2e/fixtures/mock-jductcam/ductcam_ui.py'), path.join(mockDir, 'ductcam_ui.py'));
// a stand-in LM Studio: its models, and an answer read from the picture it is sent
const asked = [];
// 0.100: how the stand-in answers a streaming question: 'json' (a server that does not stream: the whole answer), 'sse' (the answer in
// pieces, server-sent events), 'hold' (one piece, then silence: the connection stays open until the page drops it)
let lmMode = 'json';
let heldClosed = 0;
const lm = http.createServer((req, res) => {
  let data = '';
  req.on('data', (c) => { data += c; });
  req.on('end', () => {
    const body = data ? JSON.parse(data) : null;
    let out;
    if (req.url === '/v1/models') out = { data: [{ id: 'text-embedding-nomic' }, { id: 'qwen/qwen3-vl-8b' }] };
    // LM Studio's own list (0.37.1: only loaded models are offered): the VL loaded, the embedding model too
    else if (req.url === '/api/v1/models') out = { models: [{ type: 'llm', key: 'qwen/qwen3-vl-8b', loaded_instances: [{ id: 'qwen/qwen3-vl-8b' }] }, { type: 'embedding', key: 'text-embedding-nomic', loaded_instances: [{ id: 'text-embedding-nomic' }] }] };
    else if (body?.stream && lmMode !== 'json') {
      asked.push(body);
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const tool = (args) => `data: ${JSON.stringify({ model: body.model, choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'answer', arguments: args } }] } }] })}\n\n`;
      const pieces = lmMode === 'hold' ? ['{"values":{"tag":"VAV-2","space_served":"103 CONF'] : ['{"values":{"tag":"VAV-2","space_served":"103 CONF', 'ERENCE","cooling_cfm_max":"660"},', '"sure":true,"note":"streamed"}'];
      res.on('close', () => { if (lmMode === 'hold') heldClosed++; });
      let i = 0;
      const next = () => {
        if (i < pieces.length) { res.write(tool(pieces[i++])); setTimeout(next, 150); return; }
        if (lmMode === 'sse') res.end('data: [DONE]\n\n');
      };
      next();
      return;
    } else {
      asked.push(body);
      out = { model: body.model, choices: [{ message: { content: JSON.stringify({ values: { tag: 'VAV-2', space_served: '103 CONFERENCE', cooling_cfm_max: '650', cooling_cfm_min: '250', inlet_dia_in: '8', notes: '1-3' }, sure: true, note: 'clear' }) } }] };
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(out));
  });
});
await new Promise((r) => lm.listen(0, '127.0.0.1', r));
const LM_PORT = lm.address().port;
// the profile: AlmostCAD's settings, the hub's (JDuctCAM's folder), AlmostTakeoff's (a recent set, LM Studio's port)
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark', jductcamPort: JD_PORT }));
fs.writeFileSync(path.join(profile, 'hub.json'), JSON.stringify({ showHome: true, jductcamFolder: mockDir }));
fs.mkdirSync(path.join(profile, 'jdtakeoff'));
fs.writeFileSync(path.join(profile, 'jdtakeoff', 'recent.json'), JSON.stringify([{ path: SET, name: 'Sample Set.pdf', time: Date.now() }]));
fs.writeFileSync(path.join(profile, 'jdtakeoff', 'prefs.json'), JSON.stringify({ aiPort: LM_PORT, aiIdleSec: 1 }));

const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP], { env: { ...process.env, JDCAD_USER_DATA: profile, HOME: work }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
proc.stdout.on('data', (d) => { log += d; });
proc.stderr.on('data', (d) => { log += d; });

let browser = null;
const logs = [];
try {
  for (let i = 0; i < 120 && !browser; i++) { await sleep(250); try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`); } catch { /* not yet */ } }
  if (!check(!!browser, 'Electron AlmostCAD started')) throw new Error(log.slice(-1500));
  const ctx = browser.contexts()[0];
  const watch = (p) => {
    p.emulateMedia({ colorScheme: 'no-override' }).catch(() => {});
    p.on('console', (m) => { if (m.type() === 'error') logs.push(`[${p.url().slice(0, 40)}] ${m.text()}`); });
    p.on('pageerror', (e) => logs.push(`[pageerror ${p.url().slice(0, 40)}] ${e.message}`));
  };
  ctx.pages().forEach(watch);
  ctx.on('page', watch);
  const pageOf = async (re, ms = 60000) => until(() => ctx.pages().find((x) => re.test(x.url())) || null, ms, 150);
  const hub = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  const cad = await pageOf(/^app:\/\/jdcad\/index\.html/);
  check(!!hub && !!cad, 'the hub and AlmostCAD\'s page');
  const state = () => hub.evaluate(() => window.jdhub.state());
  await hub.waitForFunction(() => document.querySelector('#hub-home.on') && document.querySelectorAll('.home-nav-row[data-program]').length === 5, null, { timeout: 90000 });
  await until(async () => !(await state()).loading, 90000, 150);

  // ── Home: the program row, its Start card and its recent set ──
  await hub.waitForFunction(() => /Sample Set\.pdf/.test(document.querySelector('.home-file[data-program="takeoff"]')?.textContent || ''), null, { timeout: 10000 }).catch(() => {});
  const tile = await hub.evaluate(() => {
    const t = document.querySelector('.home-nav-row[data-program="takeoff"]');
    const f = [...document.querySelectorAll('.home-file[data-program="takeoff"]')];
    return { off: t.disabled, status: t.title, card: !!document.querySelector('.home-card-btn[data-start="takeoff"]'), rows: f.map((r) => [r.querySelector('.home-file-name').textContent, r.title]) };
  });
  check(!tile.off && tile.card && /Ready/.test(tile.status), `AlmostTakeoff is a program row and a Start card like the others (${JSON.stringify(tile)})`);
  check(tile.rows.length === 1 && tile.rows[0][0] === 'Sample Set.pdf' && tile.rows[0][1] === SET, 'its recent set is in the file list');
  await hub.click('.home-file[data-program="takeoff"]');
  const tk = await pageOf(/^app:\/\/jdcad\/jdtakeoff\/index\.html/, 30000);
  check(!!tk, 'the set opens in the AlmostTakeoff tab');
  await tk.waitForFunction(() => window.jdtakeoff?.model && !document.querySelector('.jp-busy'), null, { timeout: 120000 });
  let s = await state();
  const prog = s.programs.find((p) => p.id === 'takeoff');
  check(s.active === 'takeoff' && s.tabs.includes('takeoff') && prog.state === 'running', `its tab shows (${s.active}, [${s.tabs}], ${prog.state})`);
  check(prog.title === 'Sample Set.pdf', `the tab is named after the set (${prog.title})`);
  const tabTip = await hub.evaluate(() => document.querySelector('.doc-tab[data-program="takeoff"]')?.getAttribute('title'));
  check(tabTip === 'AlmostTakeoff: Sample Set.pdf', `the tab's tip (${tabTip})`);
  const read = await tk.evaluate(() => ({ lists: window.jdtakeoff.model.lists.map((l) => l.id).join(','), theme: document.documentElement.dataset.theme, isDesktop: window.jdtakeoff.host.isDesktop }));
  check(read.lists === 's0,s1,s2,devices,runs,vavs,rooms' && read.isDesktop && read.theme === 'dark', `read through the desktop bridge (${read.lists})`);

  // ── the review is kept in the profile as it is done ──
  await tk.keyboard.press('n');
  await sleep(400);
  await tk.keyboard.press('a');
  const reviewFile = await until(() => { const d = path.join(profile, 'jdtakeoff', 'reviews'); return fs.existsSync(d) && fs.readdirSync(d).find((f) => /^[0-9a-f]{20}\.json$/.test(f)); }, 10000);
  const review = reviewFile ? JSON.parse(fs.readFileSync(path.join(profile, 'jdtakeoff', 'reviews', reviewFile), 'utf8')) : null;
  check(review && Object.values(review.items).some((it) => it.s === 'accepted'), `the review is kept (${reviewFile})`);

  // ── Ask AI: the stand-in LM Studio on the port in AlmostTakeoff's settings ──
  await tk.evaluate(() => window.jdtakeoff.pickRow('s2:VAV-2'));
  await sleep(500);
  await tk.evaluate(() => { window.jdtakeoff.run('ask'); });
  await tk.waitForSelector('.jp-dlg', { timeout: 20000 });
  await sleep(300);
  const dlg = await tk.evaluate(() => ({ model: document.querySelector('.jp-dlg select.jp-input').value, status: document.querySelector('.jp-dlg .jp-field small')?.textContent }));
  // 0.37.1: the list is what LM Studio has loaded, language models only (the embedding model is not offered and not counted)
  check(dlg.model === 'qwen/qwen3-vl-8b' && new RegExp(`port ${LM_PORT}: 1 model$`).test(dlg.status.trim()), `LM Studio's loaded language models through the bridge (${dlg.status})`);
  await tk.click('.jp-dlg .jp-btn.primary');
  await tk.waitForSelector('.jp-dlg .jp-reply', { timeout: 30000 });
  const a = asked[0];
  check(a && a.model === 'qwen/qwen3-vl-8b' && a.tools?.[0]?.function?.name === 'answer' && a.tools[0].function.parameters?.type === 'object' && a.tool_choice === 'required' && !a.response_format, 'asked with the answer\'s form as a tool the model must call (0.36: a thinking model answers that way)');
  check(/^data:image\/png;base64,/.test(a?.messages?.[1]?.content?.find((c) => c.type === 'image_url')?.image_url?.url || ''), 'with the picture of the row');
  await tk.click('.jp-dlg .jp-btn.primary'); // Use This Answer
  await sleep(500);
  const used = await tk.evaluate(() => window.jdtakeoff.review.items['s2:VAV-2']);
  check(used?.ai?.model === 'qwen/qwen3-vl-8b' && used.cells?.cooling_cfm_max === '650', 'its answer is in the row (to check)');

  // ── 0.100: the same question streamed through the real chain: the words as written, Stop, a quiet model, the conversation ──
  check(a.stream === true, 'it asked LM Studio to stream; a server that answers whole (this stand-in at first) still gave its answer');
  const askAgain = async (question) => {
    await tk.evaluate(() => { window.jdtakeoff.pickRow('s2:VAV-2'); window.jdtakeoff.run('ask'); });
    await tk.waitForSelector('.jp-dlg textarea', { timeout: 20000 });
    await tk.fill('.jp-dlg textarea', question);
    await tk.click('.jp-dlg .jp-btn.primary');
  };
  const dialogBack = () => tk.waitForFunction(() => document.querySelector('.jp-dlg-head span')?.textContent === 'Ask AI' && !document.querySelector('.jp-busy'), null, { timeout: 20000 });
  lmMode = 'sse';
  await askAgain('Which size is the inlet?');
  await tk.waitForFunction(() => /Space Served: 103 CONF/.test(document.querySelector('.jp-busy .tk-live')?.textContent || ''), null, { timeout: 20000 });
  const lv = await tk.evaluate(() => document.querySelector('.jp-busy .tk-live').textContent);
  check(!/[{"]/.test(lv) && /^Tag: VAV-2/.test(lv), `the words show while LM Studio is still writing (${JSON.stringify(lv)})`);
  await dialogBack();
  const follow = asked.at(-1);
  check(follow.stream === true && follow.messages.length === 4 && follow.messages[1].role === 'user' && follow.messages[2].role === 'assistant' && /Cooling CFM \/ Max: 650/.test(follow.messages[2].content) && Array.isArray(follow.messages[3].content), 'the follow-up carries the earlier question and answer; the picture and row stay with the new question');
  check(await tk.evaluate(() => { const t = [...document.querySelectorAll('.jp-dlg .jp-reply-text')].map((x) => x.textContent); return t.length === 4 && /Cooling CFM \/ Max: 660/.test(t[3]) && /Note: streamed/.test(t[3]); }), 'the streamed answer is in the thread, whole');
  lmMode = 'hold';
  await tk.fill('.jp-dlg textarea', 'Hold on');
  await tk.click('.jp-dlg-btns .jp-btn:has-text("Ask Again")');
  await tk.waitForFunction(() => /Space Served: 103 CONF/.test(document.querySelector('.jp-busy .tk-live')?.textContent || ''), null, { timeout: 20000 });
  const closedBefore = heldClosed;
  await tk.click('.jp-busy .jp-btn');
  await dialogBack();
  check(await tk.evaluate(() => /· stopped$/.test([...document.querySelectorAll('.jp-dlg .jp-reply-head')].at(-1).textContent) && /Space Served: 103 CONF/.test([...document.querySelectorAll('.jp-dlg .jp-reply-text')].at(-1).textContent)), 'Stop keeps the words so far in the thread, marked stopped');
  check(!!(await until(() => heldClosed > closedBefore, 5000)), 'Stop drops the connection to LM Studio');
  await tk.fill('.jp-dlg textarea', 'Are you there?');
  await tk.click('.jp-dlg .jp-btn.primary');
  await dialogBack();
  check(await tk.evaluate(() => [...document.querySelectorAll('.jp-dlg small')].some((s) => /went quiet: nothing came from it for 1 second\. What it wrote so far is kept above/.test(s.textContent)) && /· the model went quiet$/.test([...document.querySelectorAll('.jp-dlg .jp-reply-head')].at(-1).textContent)), 'a model gone quiet is said in words, the words so far kept (idle limit from the settings)');
  // 0.100: the "give up" seconds are the suite's (ai.json idleSec, Preferences > Local AI); AlmostTakeoff's old hidden aiIdleSec was read once into it
  const aiJson = path.join(profile, 'ai.json');
  const shared = JSON.parse(fs.readFileSync(aiJson, 'utf8'));
  check(shared.idleSec === 1 && !('aiIdleSec' in JSON.parse(fs.readFileSync(path.join(profile, 'jdtakeoff', 'prefs.json'), 'utf8'))), `the old aiIdleSec (1) was read once into ai.json and dropped from AlmostTakeoff's own settings (${shared.idleSec})`);
  fs.writeFileSync(aiJson, JSON.stringify({ ...shared, idleSec: 2 }));
  await tk.fill('.jp-dlg textarea', 'Still there?');
  await tk.click('.jp-dlg .jp-btn.primary');
  await dialogBack();
  check(await tk.evaluate(() => [...document.querySelectorAll('.jp-dlg small')].some((s) => /nothing came from it for 2 seconds/.test(s.textContent))), 'Ask AI follows the shared Give up after setting (changed to 2 seconds in ai.json)');
  await tk.click('.jp-dlg-btns .jp-btn:has-text("Start Over")');
  await tk.waitForFunction(() => document.querySelector('.jp-dlg-head span')?.textContent === 'Start over?', null, { timeout: 5000 });
  await tk.click('.jp-dlg .jp-btn.primary');
  await tk.waitForFunction(() => /No answers yet/.test(document.querySelector('.jp-dlg .jp-thread')?.textContent || ''), null, { timeout: 5000 });
  lmMode = 'json';
  await tk.click('.jp-dlg .jp-btn.primary');
  await dialogBack();
  check(asked.at(-1).messages.length === 2, 'after Start Over a question goes with no earlier turns');
  await tk.click('.jp-dlg-btns .jp-btn:has-text("Cancel")');
  await sleep(300);

  // ── To AlmostCAD TAKEOFF ──
  // every toast the page shows, kept (a toast can be gone by the time AlmostCAD has drawn the sheet the test waits for)
  await tk.evaluate(() => {
    window.__toasts = [];
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) for (const t of [n, ...n.querySelectorAll('.jp-toast')]) if (t.classList?.contains('jp-toast')) window.__toasts.push(t.textContent); })
      .observe(document.body, { childList: true, subtree: true });
  });
  await tk.evaluate(() => { window.jdtakeoff.run('to-jdcad'); });
  const tkFile = path.join(work, 'Sample Set M-101 HVAC - FLOOR PLAN.takeoff.json');
  check(!!(await until(() => fs.existsSync(tkFile), 30000)), 'the takeoff is written beside the set');
  // (the sheet comes a moment after the takeoff: wait for both)
  const inCad = await until(() => cad.evaluate(() => { const a = window.jdcad; return a.workspace === 'takeoff' && a.takeoffWs?.job && a.takeoffWs.data?.sheet && a.takeoffWs.sheetNote ? { name: a.takeoffWs.job.name, total: a.takeoffWs.total, note: a.takeoffWs.sheetNote, sheet: a.takeoffWs.data.sheet.file || '', page: a.takeoffWs.data.sheet.srcPage } : null; }).catch(() => null), 60000, 300);
  check(!!inCad && inCad.total > 5, `AlmostCAD opens it in TAKEOFF (${JSON.stringify(inCad)})`);
  check(inCad?.note === 'found' && inCad.sheet === 'Sample Set.pdf' && inCad.page === 2, 'its sheet is found next to it: the page it was read from');
  s = await state();
  check(s.active === 'jdcad', `AlmostCAD's tab comes up (${s.active})`);
  const toast1 = await until(() => tk.evaluate(() => window.__toasts.find((t) => /Sent to AlmostCAD TAKEOFF/.test(t)) || null), 15000);
  check(!!toast1 && /saved as Sample Set M-101 HVAC - FLOOR PLAN\.takeoff\.json/.test(toast1), `AlmostTakeoff says so (${toast1})`);
  const sent = JSON.parse(fs.readFileSync(tkFile, 'utf8'));
  check(sent.schedules?.vav?.find((v) => v.tag === 'VAV-2')?.confidence === 'review', 'the AI\'s answer goes as not yet checked');

  // ── To JDuctCAM: started from its folder, the job saved and opened there ──
  await tk.evaluate(() => { window.jdtakeoff.run('to-jductcam'); });
  const saved = await until(() => { const d = path.join(mockDir, 'saved'); return fs.existsSync(d) && fs.readdirSync(d)[0]; }, 60000, 300);
  check(saved === 'Sample Set M-101 HVAC - FLOOR PLAN.json', `JDuctCAM saved the job (${saved})`);
  check(await answers(JD_PORT), 'JDuctCAM was started for it');
  const jd = await pageOf(new RegExp(`^http://127\\.0\\.0\\.1:${JD_PORT}/`), 30000);
  const opened = jd ? await until(() => jd.evaluate(() => window.openedJob || null).catch(() => null), 20000) : null;
  check(opened === 'Sample Set M-101 HVAC - FLOOR PLAN', `and opened it in its tab (${opened})`);
  const job = saved ? JSON.parse(fs.readFileSync(path.join(mockDir, 'saved', saved), 'utf8')) : null;
  check(job?.engine?.items?.length > 10 && job.engine.items.every((it) => it.type), `the job's fitting items (${job?.engine?.items?.length})`);
  const toast2 = await until(() => tk.evaluate(() => window.__toasts.find((t) => /Sent to AlmostCAM/.test(t)) || null), 15000);
  check(!!toast2 && /pieces read/.test(toast2), `AlmostTakeoff says so (${toast2})`);
  // sent again: the name is taken, so it is saved as "… 2"
  await tk.evaluate(() => { window.jdtakeoff.run('to-jductcam'); });
  check(!!(await until(() => fs.existsSync(path.join(mockDir, 'saved', 'Sample Set M-101 HVAC - FLOOR PLAN 2.json')), 30000)), 'sent again: saved under a new name, nothing written over');

  // ── a character no font names, learned from the same font installed here ──
  await tk.waitForFunction(() => !document.querySelector('.jp-busy'), null, { timeout: 60000 });
  await hub.evaluate(() => window.jdhub.open('takeoff'));
  await tk.evaluate((p) => window.jdtakeoff.openPath(p), GLYPHS);
  await tk.waitForFunction(() => window.jdtakeoff.set?.name === 'Glyph Set.pdf' && !document.querySelector('.jp-busy'), null, { timeout: 120000 });
  const lib = JSON.parse(fs.readFileSync(path.join(profile, 'jdtakeoff', 'glyphs.json'), 'utf8'));
  check(Object.values(lib).includes('Σ'), `learned into the glyph library (${JSON.stringify(lib)})`);
  check(await tk.evaluate(() => !window.jdtakeoff.model.listOf.get('glyphs')), 'and read: nothing is left unread');

  // ── closed and opened again ──
  await hub.evaluate(() => window.jdhub.close('takeoff'));
  await sleep(600);
  s = await state();
  check(!s.tabs.includes('takeoff') && !ctx.pages().some((p) => /jdtakeoff\/index\.html/.test(p.url())), 'its tab closes (nothing to save: the review is kept as it goes)');
  await hub.evaluate(() => window.jdhub.open('takeoff'));
  const tk2 = await pageOf(/^app:\/\/jdcad\/jdtakeoff\/index\.html/, 30000);
  await tk2?.waitForFunction(() => window.jdtakeoff && document.querySelectorAll('.jp-recent-item').length >= 2, null, { timeout: 20000 }).catch(() => {});
  const rec = tk2 ? await tk2.evaluate(() => [...document.querySelectorAll('.jp-recent-item span:not(.jp-ico)')].map((x) => x.textContent)) : [];
  check(JSON.stringify(rec) === '["Glyph Set.pdf","Sample Set.pdf"]', `opened again: the recent sets, newest first (${rec})`);

  // ── (0.61.0) a DWG drawing read by AlmostTakeoff itself: the made-up sample set as a DWG (no ODA File Converter here),
  // its sheets as its DXF's; (#89) an R12 one converted by LibreDWG (JDCAD_DWG2DXF: a dwg2dxf built for this machine;
  // JDCAD_E2E_DWG_OLD: an R11 / R12 DWG to open); the ODA converter's command is in READ ──
  const cmds = tk2 ? await tk2.evaluate(() => window.jdtakeoff.paletteCommands().map((c) => c.id)) : [];
  check(cmds.includes('get-oda'), 'READ has Get the ODA File Converter');
  if (tk2) {
    await tk2.evaluate(() => {
      window.__toasts = []; window.__busy = [];
      new MutationObserver((ms) => {
        const b = document.querySelector('.jp-busy'); if (b) window.__busy.push(b.textContent);
        for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) for (const t of [n, ...n.querySelectorAll('.jp-toast')]) if (t.classList?.contains('jp-toast')) window.__toasts.push(t.textContent);
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    const D = path.join(work, 'Plan Drawing.dwg');
    fs.copyFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.dwg'), D);
    await tk2.evaluate((p) => window.jdtakeoff.openPath(p), D);
    await tk2.waitForFunction(() => window.jdtakeoff.set?.name === 'Plan Drawing.dwg' && !document.querySelector('.jp-busy'), null, { timeout: 120000 });
    const st = await tk2.evaluate(() => ({ by: window.jdtakeoff.set.converted?.by, version: window.jdtakeoff.set.converted?.version, sheets: window.jdtakeoff.model?.sheets.map((x) => `${x.number} ${x.kind}`), pdf: window.jdtakeoff.sheetPdf?.name, toasts: window.__toasts.slice(), busy: [...new Set(window.__busy)] }));
    check(st.by === 'builtin' && st.version === 'AutoCAD 2018', `read by AlmostTakeoff's own DWG reader, no converter run (${st.by}, ${st.version})`);
    check(JSON.stringify(st.sheets) === '["M-001 legend","M-101 plan","M-601 schedule"]', `the sheets its DXF has (${JSON.stringify(st.sheets)})`);
    check(st.busy.some((t) => /Reading the DWG drawing/.test(t)) && st.busy.some((t) => /Plotting the DWG drawing's sheets/.test(t)) && !st.busy.some((t) => /Converting/.test(t)), `the busy line says it reads the DWG, then plots it (${st.busy.slice(0, 4).join(' | ')})`);
    check(st.pdf === 'Plan Drawing (from DWG).pdf', `its plotted sheets go with a takeoff as "(from DWG)" (${st.pdf})`);
    const said = st.toasts.find((t) => /Read 3 sheets/.test(t)) || '';
    check(/Read from DWG \(AutoCAD 2018 format\) by AlmostTakeoff's own DWG reader\./.test(said) && !/LibreDWG|ODA/.test(said), `it says what read it (${said.slice(0, 200)})`);
    const panel = await tk2.evaluate(() => document.querySelector('.jp-chest-sec small')?.textContent || '');
    check(/\(DWG, AutoCAD 2018 format, read by AlmostTakeoff\)/.test(panel), `the sheets list says so (${panel})`);
    await tk2.evaluate(() => { window.__toasts = []; window.jdtakeoff.run('reread'); });
    await sleep(500);
    await tk2.waitForFunction(() => !document.querySelector('.jp-busy'), null, { timeout: 120000 });
    const again = await tk2.evaluate(() => window.__toasts.find((t) => /Read from DWG/.test(t)) || '');
    check(/by AlmostTakeoff's own DWG reader/.test(again), `read again the same way (${again.slice(0, 120)})`);
    if (process.env.JDCAD_DWG2DXF && process.env.JDCAD_E2E_DWG_OLD && fs.existsSync(process.env.JDCAD_E2E_DWG_OLD)) {
      const O = path.join(work, 'Old Plan.dwg');
      fs.copyFileSync(process.env.JDCAD_E2E_DWG_OLD, O);
      await tk2.evaluate(() => { window.__toasts = []; });
      await tk2.evaluate((p) => window.jdtakeoff.openPath(p), O);
      await tk2.waitForFunction(() => window.jdtakeoff.set?.name === 'Old Plan.dwg' && !document.querySelector('.jp-busy'), null, { timeout: 120000 });
      const o = await tk2.evaluate(() => ({ by: window.jdtakeoff.set.converted?.by, sheets: window.jdtakeoff.model?.sheets.length, toasts: window.__toasts.slice() }));
      check(o.by === 'libredwg' && o.sheets >= 1, `an R12 drawing: converted by LibreDWG (${o.by}, ${o.sheets} sheet(s))`);
      const s2 = o.toasts.find((t) => /Converted from DWG by LibreDWG/.test(t)) || '';
      check(/get the ODA File Converter \(READ > ODA Converter\)/.test(s2), `it says LibreDWG made it, and once where the exact converter is (${s2.slice(0, 160)})`);
    } else console.log('SKIP the R12 DWG (JDCAD_DWG2DXF and JDCAD_E2E_DWG_OLD not set)');
  }

  const pageErrors = logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|example\.com/.test(l));
  check(pageErrors.length === 0, `no page errors (${pageErrors.slice(0, 5).join(' | ')})`);
} catch (err) {
  check(false, `driver: ${err.stack || err}`);
  console.log(log.slice(-3000));
} finally {
  await browser?.close().catch(() => {});
  proc.kill();
  lm.close();
  await sleep(500);
  // AlmostCAD stops the JDuctCAM it started when its window closes (e2e/electron-hub.mjs checks that); killed here, it
  // cannot, so the stand-in is told to stop
  if (await answers(JD_PORT)) await fetch(`http://127.0.0.1:${JD_PORT}/api/quit`).catch(() => {});
  let up = true;
  for (let i = 0; i < 20 && up; i++) { await sleep(250); up = await answers(JD_PORT); }
  if (up) console.log(`WARN the stand-in JDuctCAM on ${JD_PORT} is still up`);
}
console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
