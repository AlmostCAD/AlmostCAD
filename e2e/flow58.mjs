// Building models into the takeoff (round 9, #1) in the browser: a made-up IFC model (test/fixtures/ifc-made-up.mjs)
// opened in AlmostCAD's TAKEOFF builds its duct lines, box, diffuser and grille (heights from the model, set); the Revit (.rvt)
// reader starts in its worker and reads rvt-rs's synthetic Revit file (no duct in it: it says so); AlmostTakeoff opens
// the IFC into its Building Model window (the level drawn from above) and sends the level to AlmostCAD and to AlmostCAM;
// (0.63.0) the same model written as IFC 4.3, its duct held by a tunnel's ventilation level (a facility part), opens in
// both with that level; (0.101.0) .rvt ducts at their real size: a Revit model (.rvt) with ducts (the .rvt reader's decoder
// stood in for, e2e/fixtures/rvt-stand-in.mjs: the reader's worker and rvt-rs's own writer read it) - a 24x12 main
// turning 30 degrees into a 16x10, a round branch off its side turning 135, a flat oval return, a sloped duct, a stub
// wider than it is long - comes in at its real .rvt size in both, the one duct with no connector placed from its box, and
// both say how many; no console errors.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { launch } from './harness.mjs';
import { model } from '../test/fixtures/ifc-made-up.mjs';
import { standInRvtReader, REVIT_DUCTS_BYTES } from './fixtures/rvt-stand-in.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ifcText = model();
const ifc43 = model({ schema: 'IFC4X3_ADD2', holder: 'part' });
const rvtBytes = [...fs.readFileSync(path.join(ROOT, 'test/fixtures/rvt/mep-2024.rvt'))];

// ---------------------------------------------------------------- AlmostCAD TAKEOFF
const h = await launch({ width: 1400, height: 860 });
const { page, check } = h;
await standInRvtReader(page.context());
const ws = (fn, arg) => page.evaluate(fn, arg);
let failedAll = 0;
// (0.101.0) what the made-up .rvt file's level must come in as (feet; the takeoff in inches)
const ang = (a, b) => (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
try {
  await ws(() => window.jdcad.setWorkspace('takeoff'));
  await page.waitForTimeout(500);
  await ws(async (text) => { await window.jdcad.takeoffWs.openModelFile({ name: 'Made-up Office.ifc', path: '', bytes: new TextEncoder().encode(text) }); }, ifcText);
  await page.waitForFunction(() => window.jdcad.takeoffWs.job, null, { timeout: 30000 });
  const job = await ws(() => { const j = window.jdcad.takeoffWs.job; return { name: j.name, runs: j.runs.map((r) => [r.id, r.start.k, r.end.k, r.fixedZ, r.segs.map((s) => s.z)]), vavs: j.vavs.map((v) => v.tag), terms: j.terminals.map((t) => [t.tag, t.sys, !!t.feed]), units: j.equipment.map((e) => e.tag) }; });
  check(job.name === 'Made-up Office Level 1', `named after the file and its level (${job.name})`);
  check(job.runs.length === 6 && job.runs.every((r) => r[3]), `six duct lines, their heights set from the model (${JSON.stringify(job.runs.map((r) => r.slice(0, 4)))})`);
  check(job.runs.some((r) => r[1] === 'unit' && r[2] === 'tee') && job.runs.some((r) => r[1] === 'tap' && r[2] === 'vav_in') && job.runs.some((r) => r[1] === 'vav_out'), 'the main from the unit into its tee, the branch to the box\'s inlet, the box\'s discharge');
  check(job.runs.every((r) => r[4].every((z) => Math.abs(z - 120) < 0.01)), `at 10' to their center lines (${JSON.stringify(job.runs.map((r) => r[4]))})`);
  check(JSON.stringify(job.vavs) === '["VAV-1"]' && job.units.includes('AHU-1'), `the box and the unit (${job.vavs}, ${job.units})`);
  check(job.terms.length === 2 && job.terms.some((t) => t[1] === 'SA' && t[2]), `the diffuser fed by its runout, the return grille (${JSON.stringify(job.terms)})`);
  // it builds: let the player run it through
  await ws(() => { window.jdcad.takeoffWs.buildAll(); });
  await page.waitForFunction(() => window.jdcad.takeoffWs.shown >= window.jdcad.takeoffWs.total && !window.jdcad.takeoffWs.player.playing, null, { timeout: 120000 }).catch(() => {});
  const built = await ws(() => ({ shown: window.jdcad.takeoffWs.shown, total: window.jdcad.takeoffWs.total, items: window.jdcad.takeoffWs.scene?.items?.size || 0, problems: window.jdcad.takeoffWs.problems.filter((p) => p.sev === 'error').map((p) => p.text) }));
  check(built.shown === built.total && built.items > 0, `built in 3D (${built.shown} of ${built.total}, ${built.items} items)`);
  check(!built.problems.length, `no errors in its checks (${JSON.stringify(built.problems)})`);
  // (0.63.0) the IFC 4.3 model: its tunnel's ventilation level is the level
  // (a takeoff is open: AlmostCAD asks where the new one goes - Replace It, as a user would)
  await ws((text) => { window.jdcad.takeoffWs.openModelFile({ name: 'Made-up Tunnel.ifc', path: '', bytes: new TextEncoder().encode(text) }); }, ifc43);
  await page.locator('.modal .modal-foot button', { hasText: 'Replace It' }).click({ timeout: 15000 }).catch(() => {});
  await page.waitForFunction(() => window.jdcad.takeoffWs.job?.name === 'Made-up Tunnel Tunnel Ventilation', null, { timeout: 30000 }).catch(() => {});
  const j43 = await ws(() => { const j = window.jdcad.takeoffWs.job; return { name: j.name, runs: j.runs.length, vavs: j.vavs.map((v) => v.tag), units: j.equipment.map((e) => e.tag) }; });
  check(j43.name === 'Made-up Tunnel Tunnel Ventilation' && j43.runs === 6 && j43.vavs[0] === 'VAV-1' && j43.units.includes('AHU-1'), `an IFC 4.3 model: its facility part's duct, named after it (${JSON.stringify(j43)})`);
  await h.shot('flow58_takeoff');
  // (0.101.0) an .rvt file with ducts, through the .rvt reader's worker: its ducts at their real size
  await ws((b) => { window.jdcad.takeoffWs.openModelFile({ name: 'Made-up Rvt Ducts.rvt', path: '', bytes: new Uint8Array(b) }); }, [...REVIT_DUCTS_BYTES]);
  await page.locator('.modal .modal-foot button', { hasText: 'Replace It' }).click({ timeout: 60000 }).catch(() => {});
  await page.waitForFunction(() => window.jdcad.takeoffWs.job?.name === 'Made-up Rvt Ducts Level 1', null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(300);
  const rj = await ws(() => { const j = window.jdcad.takeoffWs.job; return { name: j?.name, runs: (j?.runs || []).map((r) => ({ id: r.id, sys: r.sys, pts: r.pts, sizes: r.segs.map((s) => [s.size.shape, s.size.w, s.size.d]) })), flags: j?.flags || [], toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ') }; });
  check(/Made-up Rvt Ducts Level 1: 6 duct lines, 0 air devices, 0 boxes read from the Revit file; 8 of 9 ducts at their Revit size, 1 from its box only/.test(rj.toasts), `the message: how many ducts came in at their Revit size (${rj.toasts.slice(-160)})`);
  const main = rj.runs.find((r) => JSON.stringify(r.sizes) === JSON.stringify([['rect', 24, 12], ['rect', 24, 12], ['rect', 16, 10]]));
  check(main && main.pts.length === 4 && Math.abs(main.pts[1][0] - 20.402 * 12) < 0.2 && Math.abs(main.pts[1][1]) < 0.2 && Math.abs(ang(main.pts[1], main.pts[2]) - 30) < 0.1 && Math.abs(ang(main.pts[2], main.pts[3]) - 30) < 0.1, `the main: 24x12 along x, turned 30 degrees at 24x12, then 16x10 (${JSON.stringify(main || rj.runs.map((r) => r.sizes))})`);
  const branch = rj.runs.find((r) => r.sizes.every((s) => s[0] === 'round'));
  check(branch && JSON.stringify(branch.sizes) === JSON.stringify([['round', 12, 12], ['round', 12, 12]]) && Math.abs(ang(branch.pts[1], branch.pts[2]) - 135) < 0.1, `the 12" round branch, turned 135 degrees (${JSON.stringify(branch)})`);
  check(rj.runs.some((r) => r.sys === 'RA' && JSON.stringify(r.sizes) === JSON.stringify([['oval', 30, 14]])), 'the 30x14 flat oval return');
  check(rj.runs.some((r) => JSON.stringify(r.sizes) === JSON.stringify([['rect', 12, 8]])) && rj.runs.some((r) => JSON.stringify(r.sizes) === JSON.stringify([['rect', 30, 10]]) && Math.abs(Math.abs(r.pts[1][1] - r.pts[0][1]) - 18) < 0.01), 'the sloped 12x8, the 30x10 stub along y (1\'-6")');
  check(rj.runs.some((r) => JSON.stringify(r.sizes) === JSON.stringify([['rect', 16, 10]]) && Math.hypot(r.pts[1][0] - r.pts[0][0], r.pts[1][1] - r.pts[0][1]) > 80), 'the duct with no connector placed: its line from its box, its size the file\'s own 16x10 (0.101.1: its saved Width and Height)');
  check(rj.flags.includes('8 of the 9 ducts came in at their Revit size, worked out from their connectors and the box Revit keeps for each (2 round and 1 flat oval, as Revit says).') && rj.flags.includes('Sizes read from Revit\'s own Width, Height and Diameter on 9 ducts.') && rj.flags.some((f) => /^1 duct came in from its box only \(SA-\d\): the file places neither of its connectors/.test(f)), `CHECKS' reading notes say it (${JSON.stringify(rj.flags).slice(0, 200)})`); // the .rvt reader's words
  await ws(() => { window.jdcad.takeoffWs.buildAll(); });
  await page.waitForFunction(() => window.jdcad.takeoffWs.shown >= window.jdcad.takeoffWs.total && !window.jdcad.takeoffWs.player.playing, null, { timeout: 120000 }).catch(() => {});
  const rb = await ws(() => ({ shown: window.jdcad.takeoffWs.shown, total: window.jdcad.takeoffWs.total, items: window.jdcad.takeoffWs.scene?.items?.size || 0 }));
  check(rb.shown === rb.total && rb.items > 0, `it builds in 3D (${rb.shown} of ${rb.total}, ${rb.items} items)`);
  await h.shot('flow58_takeoff_rvt');
  // the Revit reader in its worker: rvt-rs's synthetic Revit 2024 file has nothing drawn in it
  await ws(async (b) => { await window.jdcad.takeoffWs.openModelFile({ name: 'mep-2024.rvt', path: '', bytes: new Uint8Array(b) }); }, rvtBytes);
  await page.waitForFunction(() => /no duct in this model/.test(document.querySelector('#toasts')?.textContent || ''), null, { timeout: 60000 }).catch(() => {});
  const t = await ws(() => document.querySelector('#toasts')?.textContent || '');
  check(/mep-2024\.rvt: no duct in this model/.test(t) && !/could not start|stopped/.test(t), `the Revit reader read the file and found no duct in it (${t.slice(-160)})`);
  if (h.logs.length) console.log(h.logs.join('\n'));
  check(!h.logs.filter((l) => !/GPU stall|swiftshader|WebGL/i.test(l)).length, 'AlmostCAD: no console errors');
} catch (e) {
  console.log('FAIL exception', e.stack || e);
  failedAll++;
} finally {
  await h.close();
}

// ---------------------------------------------------------------- AlmostTakeoff
const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const port = 8475 + Math.floor(Math.random() * 400);
const server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 400));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
const ck = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
try {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 860 }, colorScheme: 'dark' });
  await standInRvtReader(ctx);
  const tp = await ctx.newPage();
  const logs = [];
  tp.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
  tp.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  await tp.route('**/__fixture/**', (route) => { const u = decodeURIComponent(route.request().url()); route.fulfill({ status: 200, body: /Revit Ducts/.test(u) ? REVIT_DUCTS_BYTES : /Tunnel/.test(u) ? ifc43 : ifcText, contentType: 'application/octet-stream' }); });
  await tp.addInitScript({ path: path.join(ROOT, 'e2e/fixtures/jdtakeoff-host.js') });
  await tp.goto(`http://127.0.0.1:${port}/jdtakeoff/index.html`);
  await tp.waitForFunction(() => window.jdtakeoff && window.__mock.ready, null, { timeout: 30000 });
  await tp.evaluate(() => { window.jdtakeoff.openPath('C:\\Jobs\\Made-up Office.ifc'); });
  await tp.waitForSelector('.tk-model tbody tr', { timeout: 60000 });
  const rows = await tp.evaluate(() => [...document.querySelectorAll('.tk-model tbody tr')].map((tr) => [...tr.cells].slice(0, 5).map((c) => c.textContent.trim())));
  ck(JSON.stringify(rows) === JSON.stringify([['Level 1', '6', '2', '1', '1']]), `the Building Model window: the level with its lines, devices, box and unit (${JSON.stringify(rows)})`);
  // (round 9 #82) the level drawn from above under the list, its row picked
  const plan = await tp.evaluate(() => { const s = document.querySelector('.tk-model-plan svg'); return s ? { ducts: s.querySelectorAll('.tk-plan-duct').length, devs: s.querySelectorAll('.tk-plan-dev').length, boxes: s.querySelectorAll('.tk-plan-box').length, units: s.querySelectorAll('.tk-plan-unit').length, feeds: s.querySelectorAll('.tk-plan-feed').length, w: s.getBoundingClientRect().width, h: s.getBoundingClientRect().height, picked: document.querySelectorAll('.tk-model tbody tr.selected').length, keys: [...document.querySelectorAll('.tk-model-key')].map((k) => k.textContent) } : null; });
  ck(plan && plan.ducts >= 6 && plan.devs === 2 && plan.boxes === 1 && plan.units === 1 && plan.feeds === 1 && plan.w > 300 && plan.h > 200 && plan.picked === 1, `the level drawn from above: its duct, devices, box, unit and runout (${JSON.stringify(plan)})`);
  ck(JSON.stringify(plan?.keys) === JSON.stringify(['Supply', 'Return']), `with the systems it shows (${JSON.stringify(plan?.keys)})`);
  await tp.screenshot({ path: path.join(ROOT, 'scratch/shots/flow58_model_plan.png') });
  await tp.click('.tk-model tbody tr button:text-is("To AlmostCAD")');
  await tp.waitForFunction(() => window.__mock.lastTakeoff, null, { timeout: 15000 }).catch(() => {});
  const sent = await tp.evaluate(() => window.__mock.lastTakeoff);
  ck(sent?.name === 'Made-up Office Level 1' && sent.json?.runs?.length === 6 && sent.setPath === 'C:\\Jobs\\Made-up Office.ifc', `To AlmostCAD sends the level's takeoff beside the model (${sent?.name}, ${sent?.json?.runs?.length})`);
  await tp.click('.tk-model tbody tr button:text-is("To AlmostCAM")');
  await tp.waitForFunction(() => window.__mock.calls.some((c) => c[0] === 'sendJductcam'), null, { timeout: 15000 }).catch(() => {});
  ck(await tp.evaluate(() => window.__mock.calls.some((c) => c[0] === 'sendJductcam' && c[1] === 'Made-up Office Level 1')), 'To AlmostCAM makes a job of it');
  await tp.click('.tk-model tbody tr button:text-is("CSV")');
  await tp.waitForFunction(() => window.__mock.lastExport, null, { timeout: 15000 }).catch(() => {});
  const csv = await tp.evaluate(() => String(window.__mock.lastExport?.data || ''));
  ck(/^\uFEFFKind,Name,System,Size/.test(csv) && /\r\nDuct,SA-1,SA,24×12,30\.00,10,/.test(csv) && /\r\nVAV box,VAV-1,SA,"8"" inlet"/.test(csv), `the CSV (${JSON.stringify(csv.slice(0, 160))})`);
  // (0.63.0) the IFC 4.3 model in the Building Model window
  await tp.locator('button', { hasText: /^Close$/ }).last().click().catch(() => {});
  await tp.waitForTimeout(300);
  await tp.evaluate(() => { window.jdtakeoff.openPath('C:\\Jobs\\Made-up Tunnel.ifc'); });
  await tp.waitForFunction(() => [...document.querySelectorAll('.tk-model tbody tr td:first-child')].some((td) => /Tunnel Ventilation/.test(td.textContent)), null, { timeout: 60000 }).catch(() => {});
  const r43 = await tp.evaluate(() => ({ rows: [...document.querySelectorAll('.tk-model tbody tr')].map((tr) => [...tr.cells].slice(0, 5).map((c) => c.textContent.trim())), said: [...document.querySelectorAll('.jp-form p')].map((p) => p.textContent).filter((t) => /Read from the/.test(t)).at(-1) || '' }));
  ck(JSON.stringify(r43.rows.at(-1)) === JSON.stringify(['Tunnel Ventilation (facility part)', '6', '2', '1', '1']), `an IFC 4.3 model: its facility part as the level, with what it holds (${JSON.stringify(r43.rows)})`);
  ck(/^Read from the IFC model \(IFC 4\.3\):/.test(r43.said), `the window says it is IFC 4.3 (${r43.said.slice(0, 60)})`);
  await tp.screenshot({ path: path.join(ROOT, 'scratch/shots/flow58_ifc43.png') });
  // (0.101.0) the .rvt file with ducts: the window says how many came in at their real size, draws them so
  await tp.locator('button', { hasText: /^Close$/ }).last().click().catch(() => {});
  await tp.waitForTimeout(300);
  await tp.evaluate(() => { window.jdtakeoff.openPath('C:\\Jobs\\Made-up Revit Ducts.rvt'); });
  await tp.waitForFunction(() => [...document.querySelectorAll('.jp-form p')].some((p) => /Read from the Revit file/.test(p.textContent)), null, { timeout: 90000 }).catch(() => {}); // the .rvt reader's words
  const rv = await tp.evaluate(() => ({
    said: [...document.querySelectorAll('.jp-form p')].map((p) => p.textContent).filter((t) => /Read from the/.test(t)).at(-1) || '',
    rows: [...document.querySelectorAll('.tk-model tbody tr')].map((tr) => [...tr.cells].slice(0, 5).map((c) => c.textContent.trim())),
    notes: [...document.querySelectorAll('.tk-model-notes li')].map((li) => li.textContent),
    lines: [...document.querySelectorAll('.tk-model-plan .tk-plan-duct')].map((l) => ({ a: [+l.getAttribute('x1'), -l.getAttribute('y1')], b: [+l.getAttribute('x2'), -l.getAttribute('y2')], w: +l.getAttribute('stroke-width'), tip: l.querySelector('title')?.textContent || '' })),
  }));
  ck(rv.said === 'Read from the Revit file: the duct of each level put together into a takeoff (8 of 9 ducts at their Revit size, 1 from its box only). Send a level to AlmostCAD to build it in 3D and check it there.', `the window says how many came in at their Revit size (${rv.said})`); // the .rvt reader's words
  ck(JSON.stringify(rv.rows) === JSON.stringify([['Level 1', '6', '0', '0', '0']]), `its level (${JSON.stringify(rv.rows)})`);
  ck(rv.notes[0] === '8 of the 9 ducts came in at their Revit size, worked out from their connectors and the box Revit keeps for each (2 round and 1 flat oval, as Revit says).' && rv.notes[1] === 'Sizes read from Revit\'s own Width, Height and Diameter on 9 ducts.' && /^1 duct came in from its box only \(SA-\d\): /.test(rv.notes[2] || '') && /fittings as boxes/.test(rv.notes[3] || ''), `and in its notes (${JSON.stringify(rv.notes).slice(0, 240)})`); // the .rvt reader's words
  const boxId = /\((SA-\d)\)/.exec(rv.notes[2] || '')?.[1];
  ck(boxId && rv.lines.some((l) => l.tip.startsWith(`${boxId} `) && Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]) > 6.5), `the line named is the one drawn as its box (${boxId})`);
  const turned = rv.lines.find((l) => l.w === 2 && Math.abs(ang(l.a, l.b) - 30) < 0.2);
  ck(turned && / 24x12$/.test(turned.tip) && Math.abs(turned.a[0] - 20.402) < 0.01, `the main's turned length drawn 24" wide on its line, 30 degrees (${JSON.stringify(turned || rv.lines.map((l) => [l.w, l.tip]))})`);
  ck(rv.lines.some((l) => / 12Ø$/.test(l.tip) && Math.abs(Math.abs(ang(l.a, l.b)) - 135) < 0.2) && rv.lines.some((l) => / 30x14 FO$/.test(l.tip)), 'the round branch\'s turned length (12Ø, 135 degrees) and the flat oval (30x14 FO)');
  await tp.screenshot({ path: path.join(ROOT, 'scratch/shots/flow58_rvt_ducts.png') });
  if (logs.length) console.log(logs.join('\n'));
  ck(!logs.length, 'AlmostTakeoff: no console errors');
} catch (e) {
  console.log('FAIL exception', e.stack || e);
  failed++;
} finally {
  await browser.close();
  server.kill();
}
if (failed || failedAll) process.exitCode = 1;
