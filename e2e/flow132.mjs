// CUT (0.116.0), part 2: cutting programs, driven as a person would.
//   - a 16 ga sheet metal part with a round hole and rounded corners, a plate, nested (galvanized on coil: the starting
//     library's coil row)
//   - PROGRAM: Cut Machines shows the plasma's dialect and feeds; the laser "not set up"; the shop's own feed for 16 ga
//     galvanized typed in and kept
//   - Write Programs: a folder picked, a .cnc per sheet written; each in the locked dialect - G90 G70, one F (the shop's
//     feed), X Y on every move at three decimals, M03 on a contour vertex, arcs G02 / G03 with I J, the round hole as
//     one block, holes before outlines, the separation cut last on coil, park X120 Y0, M30, no kerf compensation
//   - the laser: a nest for it writes nothing, in words
//   - Toolpath Check: the sheet's program plays on the plasma table in SHOP; its checks pass (holes first, no rapids
//     over cut parts, nothing open); SHOP's Cut the Piece plays the same program for the part in the bar
//   - Export Nest DXF (a file a sheet, the sheet, the cuts with their arcs), Sheet Report (a page a sheet: its picture,
//     the parts and counts, utilization, the program's name) and Part Labels (a label a part cut), through the print
//   - Bend Sequence from the part's row: SHOP's brake plays the part's bends
//   - the AI's cut tool: the program text, the report to a path; no console errors
import { launch } from './harness.mjs';
import { readDXF } from '../src/io/dxf.js';

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
const texts = (sel) => ev((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.trim()), sel);
const dlgTitle = () => ev(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim() || null);
const ribbon = async (id) => { await page.click(`.tb-big[data-cmd="${id}"]`); await wait(500); };
const ok = async () => { await page.click('.cmd-dialog .fpanel-foot .btn.primary'); await wait(600); };
const row = (label) => `.cmd-dialog .drow:has(> label[title="${label}"])`;
const pick = (label, value) => page.selectOption(`${row(label)} select`, value);
const cut = () => ev(() => JSON.parse(JSON.stringify(window.jdcad.doc.data.cut || null)));
const toasts = [];
await page.exposeFunction('noteToast', (t) => toasts.push(t));
await ev(() => new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList?.contains('toast')) window.noteToast(n.textContent); }).observe(document.body, { childList: true, subtree: true }));
/** The desktop's file calls, caught: what is written and printed. */
const desk = () => ev(() => {
  window.__files = []; window.__prints = [];
  const own = {
    pickFolder: async () => 'C:\\Users\\me\\Jobs\\Cut',
    writeFile: async ({ path, data }) => { window.__files.push({ path, data }); return { path, size: data.length }; },
    printPdf: async (job) => { window.__prints.push(job); return `C:\\Users\\me\\Jobs\\${job.defaultName}`; },
    printPdfTo: async (job) => { window.__prints.push(job); return { path: job.path, size: job.html.length }; },
  };
  window.jdcadHost = new Proxy({}, { get: (_t, k) => own[k] || (async () => null) });
});
const browserAgain = () => ev(() => { delete window.jdcadHost; });

const MOVE = /^(G00|G01)X-?\d+\.\d{3}Y-?\d+\.\d{3}$/;
const ARC = /^(G02|G03)X-?\d+\.\d{3}Y-?\d+\.\d{3}I-?\d+\.\d{3}J-?\d+\.\d{3}$/;
const CIRCLE = /^(G02|G03)I-?\d+\.\d{3}J-?\d+\.\d{3}$/;

try {
  // ---------------------------------------------------------------- a part with a round hole and rounded corners
  await call('create_sketch', { plane: 'XY', geometry: [
    { type: 'line', id: 'l1', from: [1, 0], to: [11, 0] }, { type: 'arc', center: [11, 1], start: [11, 0], end: [12, 1] },
    { type: 'line', from: [12, 1], to: [12, 8] }, { type: 'line', from: [12, 8], to: [0, 8] },
    { type: 'line', from: [0, 8], to: [0, 1] }, { type: 'arc', center: [1, 1], start: [0, 1], end: [1, 0] },
    { type: 'circle', center: [6, 4], radius: 1.5 },
  ] });
  const base = await call('add_feature', { command: 'sm.flange', inputs: { sel: { sketch: 'Sketch1' }, rule: 'galv-16' } });
  const fl = await call('add_feature', { command: 'sm.flange', inputs: { sel: { body: base.result?.bodies_created?.[0], edge: { near: [6, 8, 0.0598] } }, height: '1 in' } });
  check(base.ok && fl.ok, `a 16 ga part 12 x 8 with two rounded corners, a 3" hole and a 1" flange (${base.error || fl.error || ''})`);
  await call('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', corner: [30, 0], size: [8, 5] }] });
  await call('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch2' }, d1: '1/4 in', op: 'new' } });
  const add = await call('cut', { action: 'add_parts', parts: [{ from: 'Body1', quantity: 5, name: 'Cover' }, { from: 'Body2', quantity: 2, material: 'Carbon steel plate', name: 'Base Plate' }] });
  check(add.ok && add.result.added.length === 2, `two parts added through the tool (${add.error || ''})`);
  const nest = await call('cut', { action: 'nest', time_limit_s: 1, tries: 2 });
  check(nest.ok && nest.result.nests.length === 2, `two nests (${nest.error || ''})`);
  const galv = nest.result.nests.find((n) => /Galvanized/.test(n.nest));
  check(galv?.sheets[0].kind === 'coil', `the galvanized parts on coil, cut to length (${galv?.sheets[0].stock})`);

  // ---------------------------------------------------------------- PROGRAM: Cut Machines
  await page.click('.tb-tabs .tb-tab:has-text("PROGRAM")');
  await wait(300);
  const groups = await texts('.tb-group .tb-group-label');
  check(['MACHINE', 'PROGRAMS', 'EXPORT', 'STOCK'].every((g) => groups.includes(g)), `PROGRAM's groups (${groups.join(', ')})`);
  await ribbon('cut.machines');
  check(await dlgTitle() === 'CUT MACHINES', 'Cut Machines opens');
  let words = await ev(() => document.querySelector('.cmd-dialog').textContent);
  check(/Plasma dialect: G90 G70, one feed, pierce on a corner, arcs with I J, park at X120 Y0/.test(words), 'the plasma\'s dialect said');
  check(await ev(() => document.querySelector('.cmd-dialog .drow:has(> label[title="Lead-ins / Lead-outs"]) input').checked) === false, 'lead-ins off on the plasma');
  await pick('Machine', 'laser');
  await wait(300);
  words = await ev(() => document.querySelector('.cmd-dialog').textContent);
  check(/Not set up: its post .* is not chosen yet/.test(words), 'the laser: not set up, in words');
  await pick('Machine', 'plasma');
  await wait(300);
  const feedRow = page.locator('.cut-feed-row', { hasText: '16 ga' }).locator('input');
  check(await feedRow.inputValue() === '175', `16 ga galvanized: the data file's feed (${await feedRow.inputValue()})`);
  await feedRow.fill('190');
  await ok();
  check(JSON.stringify(await ev(() => window.jdcad.prefs.cutMachines.plasma.feeds.galv.find((r) => Math.abs(r[0] - 0.0598) < 1e-6))) === '[0.0598,190]', 'the shop\'s feed kept');

  // ---------------------------------------------------------------- Write Programs
  await desk();
  await ribbon('cut.programs');
  await wait(800);
  const files = await ev(() => window.__files);
  await browserAgain();
  check(files.length === 2 && files.every((f) => /^C:\\Users\\me\\Jobs\\Cut\\Untitled .* S1\.cnc$/.test(f.path)), `a .cnc per sheet into the folder (${files.map((f) => f.path).join(', ')})`);
  check(toasts.some((t) => /2 programs saved: C:\\Users\\me\\Jobs\\Cut\\/.test(t)), `said (${toasts.slice(-1)})`);
  const prog = files.find((f) => /Galvanized/.test(f.path)).data.trim().split('\n');
  check(JSON.stringify(prog.slice(0, 3)) === '["G90","G70","F190"]', `G90 G70 and one feed, the shop's (${prog.slice(0, 3)})`);
  check(prog.filter((l) => /F\d/.test(l)).length === 1, 'one F word');
  const body = prog.slice(3, -2);
  check(body.every((l) => l === 'M03' || l === 'M05' || MOVE.test(l) || ARC.test(l) || CIRCLE.test(l)), `every line a move with X Y at three decimals, an arc with I J, or M03 / M05 (${body.find((l) => !(l === 'M03' || l === 'M05' || MOVE.test(l) || ARC.test(l) || CIRCLE.test(l)))})`);
  check(body.filter((l) => CIRCLE.test(l) && l.startsWith('G03')).length === 5, 'each part\'s round hole: one G03 block with no end point, counter-clockwise');
  check(body.filter((l) => /^G02X/.test(l)).length >= 10, `the rounded corners: G02 arcs (clockwise outlines), 2 a part at least (${body.filter((l) => /^G02X/.test(l)).length})`);
  check(JSON.stringify(prog.slice(-2)) === '["G00X120.000Y0.000","M30"]', `park X120 Y0, M30 (${prog.slice(-2)})`);
  check(!/G4[0-2]/.test(prog.join(' ')), 'no kerf compensation');
  const sepAt = prog.length - 6;
  check(/^G00X\d+\.\d{3}Y0\.000$/.test(prog[sepAt]) && prog[sepAt + 1] === 'M03' && /^G01X\d+\.\d{3}Y60\.000$/.test(prog[sepAt + 2]), `the separation cut across the coil last (${prog.slice(sepAt, sepAt + 4).join(' ')})`);
  // holes before outlines: each part's G03 hole comes before its outline's first G02
  const firstHole = body.findIndex((l) => CIRCLE.test(l)), firstArc = body.findIndex((l) => /^G02X/.test(l));
  check(firstHole >= 0 && firstHole < firstArc, 'a part\'s hole is cut before its outline');
  // the pierce is a vertex of the contour it starts
  const m3 = body.indexOf('M03');
  const start = body[m3 - 1].slice(3);
  let e = m3 + 1; while (body[e] !== 'M05') e++;
  check(CIRCLE.test(body[m3 + 1]) || body[e - 1].includes(start), 'pierced on a vertex of the contour, closed there');

  // ---------------------------------------------------------------- the laser writes nothing until it is set up
  const ln = await call('cut', { action: 'nest', nest: 'Carbon steel plate 1/4"', machine: 'laser', time_limit_s: 1, tries: 1 });
  check(ln.ok, `the plate nested for the laser (${ln.error || ''})`);
  const lw = await call('cut', { action: 'write_programs', nests: ['Carbon steel plate 1/4"'], folder: 'C:\\Users\\me\\Jobs\\Cut' });
  check(!lw.ok && /Laser table .* has no post chosen yet: set it up before it writes programs/.test(lw.error), `refused in words (${lw.error})`);

  // ---------------------------------------------------------------- Toolpath Check: the program plays on the table
  await page.click('.tb-tabs .tb-tab:has-text("PROGRAM")').catch(() => {});
  await ev((id) => { const w = window.jdcad.cutWs; w.picked = []; w.current = id; }, (await cut()).nests.find((n) => n.material === 'galv').id);
  await ribbon('cut.toolpath');
  await page.waitForFunction(() => window.jdcad.workspace === 'shop' && !!window.jdcad.shopWs.sim, null, { timeout: 60000 }).catch(() => {});
  let rep = await ev(() => window.jdcad.shopWs.report().simulation);
  check(rep?.kind === 'TOOLPATH CHECK', `Toolpath Check opens in SHOP (${rep?.kind})`);
  const bad = (rep?.checks || []).filter((c) => c.severity === 'error' || c.severity === 'warn');
  check(rep && !bad.length, `its checks pass (${bad.map((c) => c.text).join(' | ')})`);
  check(Object.values(rep?.facts || {}).some((v) => /5 parts|\b5\b/.test(v)), `it reads the 5 parts (${JSON.stringify(rep?.facts)})`);
  // SHOP's Cut the Piece plays the same program for the part in the bar
  await ev(() => window.jdcad.shopWs.closeSim());
  await wait(400);
  await ev(() => window.jdcad.runCommand('shop.cutPiece'));
  await page.waitForFunction(() => !!window.jdcad.shopWs.sim, null, { timeout: 60000 }).catch(() => {});
  rep = await ev(() => window.jdcad.shopWs.report().simulation);
  check(/Galvanized steel 16 ga S1\.cnc · Plasma/.test(rep?.facts?.File || ''), `Cut the Piece: the CUT program of the sheet the part is nested on, read as Plasma (${rep?.facts?.File})`);
  await ev(() => window.jdcad.shopWs.closeSim());

  // ---------------------------------------------------------------- back in CUT: Export Nest DXF, Sheet Report, Part Labels
  await page.click('.ws-switch');
  await wait(300);
  await page.locator('.menu .menu-item', { hasText: /^CUT$/ }).first().click();
  await page.waitForFunction(() => window.jdcad.workspace === 'cutting', null, { timeout: 20000 }).catch(() => {});
  await page.click('.tb-tabs .tb-tab:has-text("PROGRAM")');
  await wait(300);
  await desk();
  await ribbon('cut.exportDxf');
  await wait(600);
  const dx = await ev(() => window.__files);
  check(dx.length === 2 && dx.every((f) => f.path.endsWith('.dxf')), `a nest DXF a sheet (${dx.map((f) => f.path).join(', ')})`);
  const parsed = readDXF(dx.find((f) => /Galvanized/.test(f.path)).data);
  check(parsed.entities.some((x) => x.layer === 'SHEET') && parsed.entities.filter((x) => x.layer === 'CUT' && x.type === 'circle').length === 5 && parsed.entities.some((x) => x.layer === 'CUT' && x.type === 'polyline' && x.bulges.some((b) => b !== 0)), 'the sheet, the holes as circles, the outlines with their arcs');
  await ribbon('cut.report');
  await wait(800);
  let prints = await ev(() => window.__prints);
  const job = prints[prints.length - 1];
  check(job && job.sheets === 2 && /SHEET REPORT/.test(job.html) && /Utilization/.test(job.html) && /Galvanized steel 16 ga S1\.cnc/.test(job.html) && /<td>Cover<\/td><td class="n">5<\/td>/.test(job.html) && /<svg/.test(job.html), 'Sheet Report: a page a sheet with its picture, the parts and counts, utilization, the program\'s name');
  check(job.landscape === true && job.pageSize.width === 279400, 'Letter, lying');
  await ribbon('cut.labels');
  await wait(600);
  prints = await ev(() => window.__prints);
  const lab = prints[prints.length - 1];
  check(lab && lab.labels === 7 && /Cover/.test(lab.html) && /Base Plate/.test(lab.html) && /Qty 5/.test(lab.html), `Part Labels: a label a part cut, 7 (${lab?.labels})`);
  // the AI's way: the report to a path
  const ar = await call('cut', { action: 'report', path: 'C:\\Users\\me\\Jobs\\Cut\\report.pdf' });
  check(ar.ok && ar.result.path === 'C:\\Users\\me\\Jobs\\Cut\\report.pdf' && ar.result.pages === 2, `the report through the tool (${ar.error || JSON.stringify(ar.result)})`);
  await browserAgain();
  const pr = await call('cut', { action: 'program', nest: 'Galvanized steel 16 ga', sheet: 1 });
  check(pr.ok && pr.result.feed === 190 && /^G90\nG70\nF190\n/.test(pr.result.program), 'the program through the tool');

  // ---------------------------------------------------------------- Bend Sequence from the part's row
  await page.locator('#browser .tree-row', { hasText: 'Cover' }).first().click({ button: 'right' });
  await wait(300);
  await page.locator('.menu .menu-item', { hasText: 'Bend Sequence' }).first().click();
  await page.waitForFunction(() => window.jdcad.workspace === 'shop' && !!window.jdcad.shopWs.sim, null, { timeout: 60000 }).catch(() => {});
  rep = await ev(() => window.jdcad.shopWs.report());
  check(rep.simulation?.kind === 'BEND SEQUENCE' && rep.pieces.find((p) => p.in_bar)?.name === 'Body1', `the brake's bend sequence of the part (${rep.simulation?.kind}, ${rep.pieces.find((p) => p.in_bar)?.name})`);
  await ev(() => window.jdcad.shopWs.closeSim());
  await h.shot('flow132_cut_program');

  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools/.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (err) {
  check(false, `driver: ${err.stack || err}`);
} finally {
  await h.close();
}
