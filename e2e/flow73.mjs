// A shop drawing's tables (0.66.0, the shop drawing round's update 3, part 1), as a user would use them on the made-up
// sample set (test/fixtures/jdtakeoff/sample-set.pdf: M-101 read by AlmostTakeoff's engine):
//   - DRAWING > TABLES menu: Construction Table, Label Legend, Piece List
//   - Construction Table: rows from the takeoff (supply upstream / downstream of the VAV box, SMACNA's classes when the
//     design names none, leakage classes and test pressures empty), fill them in, Seal Classes from SMACNA, Add a
//     System, a note, Place by a click; drawn with LEAKAGE CLASS over its three columns and the note under it; one Undo
//     step; double-click edits it; Construction Table again opens the sheet's own
//   - Label Legend: the words Label Style shows (a row leaves with its labels), the piece number ringed
//   - Piece List: this sheet's numbered pieces in number order; a duct added in TAKEOFF joins it
//   - Delete and Undo; Export Sheet DXF has them on TABLES; no console errors
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { launch } from './harness.mjs';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';

const SET = fs.readFileSync(new URL('../test/fixtures/jdtakeoff/sample-set.pdf', import.meta.url));
const R = await readSet(new Uint8Array(SET), { pdfjs });
const T = designTakeoff(R, R.plans.find((p) => p.page === 2), { file: 'Sample Set.pdf' });
try { await R.set?.close?.(); } catch { /* let go */ }

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const run = (id, a) => page.evaluate(([i, x]) => { window.jdcad.runCommand(i, x); }, [id, a]);
const texts = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, ' ').trim()), sel);
const inModal = (re, fn, arg) => ws(([src, f, a]) => { const m = [...document.querySelectorAll('.modal')].find((x) => new RegExp(src).test(x.querySelector('.mh-title')?.textContent || '')); return m ? new Function('m', 'a', f)(m, a) : null; }, [re.source, fn, arg]);
const press = (re, label) => inModal(re, 'const b = [...m.querySelectorAll(".modal-foot button")].find((x) => x.textContent === a); b?.click(); return !!b;', label);
const waitModal = (title) => page.waitForFunction((t) => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === t), title, { timeout: 15000 });
const modalGone = (title) => page.waitForFunction((t) => ![...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === t), title, { timeout: 15000 });
const toast = () => texts('.toast');
const bgRead = () => page.waitForFunction(() => { const w = window.jdcad.drawingWs; return w.sheet && [...(w.viewData?.values() || [])].every((d) => !d?.bgPending); }, null, { timeout: 60000 });
const svgNow = () => ws(() => window.jdcad.drawingWs.paperEl.querySelector('svg')?.outerHTML || '');
/** The dialog's rows as typed. */
const ctRows = () => inModal(/^CONSTRUCTION TABLE$/, 'return [...m.querySelectorAll(".ptable tr")].slice(1).map((tr) => [...tr.querySelectorAll("input, select")].map((x) => x.value));');
/** A paper point (inches) on the screen. */
const paperToScreen = (x, y) => ws(([px, py]) => {
  const svg = window.jdcad.drawingWs.paperEl.querySelector('svg');
  const pt = svg.createSVGPoint(); pt.x = px; pt.y = py;
  const q = pt.matrixTransform(svg.getScreenCTM());
  return { x: q.x, y: q.y };
}, [x, y]);
/** A table's group on the screen: its middle in client pixels. */
const tableOnScreen = (id) => ws((tid) => {
  const g = [...document.querySelectorAll('g[data-kind="table"]')].find((x) => x.getAttribute('data-id') === tid);
  if (!g) return null;
  const r = (g.querySelector('rect.hit') || g).getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, id);
const tablesMenu = async () => {
  await page.click('.tb-group[data-group="TABLES"] .tb-group-label');
  await wait(250);
  return texts('.menu .menu-item');
};
const pickMenu = (label) => ws((t) => { const it = [...document.querySelectorAll('.menu .menu-item')].find((e) => e.textContent.trim().startsWith(t)); it?.click(); return !!it; }, label);
const tables = () => ws(() => window.jdcad.drawingWs.sheet.tables.map((t) => ({ id: t.id, kind: t.kind, at: t.at, title: t.title, rows: t.rows, note: t.note })));

try {
  // ── the takeoff, its sheet, and its shop drawing ──
  await run('takeoff.open');
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'the sample set\'s takeoff opens in TAKEOFF');
  await ws(async (b64) => {
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    await window.jdcad.takeoffWs.openSheet(bytes, { file: 'Sample Set.pdf', page: 2 });
  }, SET.toString('base64'));
  await call('takeoff', { action: 'all' });
  await wait(500);
  await run('drawing.newShop');
  await waitModal('NEW SHOP DRAWING');
  await inModal(/^NEW SHOP DRAWING$/, `const ins = [...m.querySelectorAll('input.inp')]; ins[0].value = 'LEVEL 1 SUPPLY DUCTWORK'; ins[2].value = 'SD-101'; ins[2].dispatchEvent(new Event('input')); return true;`);
  await press(/^NEW SHOP DRAWING$/, 'OK');
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.drawing?.shop, null, { timeout: 30000 });
  await bgRead();
  await wait(800);

  // ── the TABLES menu ──
  let items = await tablesMenu();
  check(['Parts List', 'Construction Table', 'Label Legend', 'Piece List'].every((t) => items.some((x) => x.startsWith(t))), `TABLES: Parts List, Construction Table, Label Legend, Piece List (${items.join(' | ')})`);
  await h.shot('flow73-menu');

  // ── Construction Table ──
  await pickMenu('Construction Table');
  await waitModal('CONSTRUCTION TABLE');
  let rows = await ctRows();
  check(rows.length === 2 && rows[0][0] === 'SUPPLY UPSTREAM OF VAV BOXES' && rows[1][0] === 'SUPPLY DOWNSTREAM OF VAV BOXES', `a row a duct system: supply upstream and downstream of the box (${rows.map((r) => r[0]).join(' | ')})`);
  check(rows[0][1] === '2" W.C.' && rows[1][1] === '1" W.C.', `SMACNA's classes when the design names none: 2" W.C. to the box, 1" W.C. after it (${rows.map((r) => r[1]).join(', ')})`);
  check(rows[0][2] === 'C' && rows[1][2] === '', `Table 1-1's seal classes (C upstream of the box, none required after it) (${rows.map((r) => r[2] || '-').join(', ')})`);
  check(rows.every((r) => r.slice(3).every((v) => v === '')), 'leakage classes and test pressures empty: from the specification');
  await h.shot('flow73-ctable-dialog');
  // fill it in: row 1's leakage classes and test; row 2 at 3" W.C. takes Seal B from SMACNA; a return row; a note
  await inModal(/^CONSTRUCTION TABLE$/, `
    const trs = [...m.querySelectorAll('.ptable tr')].slice(1);
    const set = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
    const r1 = trs[0].querySelectorAll('input'); set(r1[2], '6'); set(r1[3], '3'); set(r1[4], '3'); set(r1[5], '4" W.C.'); set(r1[1], '4" W.C.');
    set(trs[1].querySelectorAll('input')[1], '3" W.C.');
    return true;`);
  await inModal(/^CONSTRUCTION TABLE$/, '[...m.querySelectorAll("button")].find((b) => b.textContent === "Seal Classes from SMACNA").click(); return true;');
  rows = await ctRows();
  check(rows[0][2] === 'A' && rows[1][2] === 'B', `Seal Classes from SMACNA: 4" W.C. A, 3" W.C. B (${rows.map((r) => r[2]).join(', ')})`);
  await inModal(/^CONSTRUCTION TABLE$/, '[...m.querySelectorAll("button")].find((b) => b.textContent === "Add a System").click(); return true;');
  await inModal(/^CONSTRUCTION TABLE$/, `
    const trs = [...m.querySelectorAll('.ptable tr')].slice(1);
    const ins = trs[trs.length - 1].querySelectorAll('input');
    ins[0].value = 'RETURN DUCTWORK'; ins[1].value = '-1" W.C.';
    m.querySelector('textarea').value = 'NOTE: TEST IN ACCORDANCE WITH THE SPECIFICATION AND THE SMACNA HVAC AIR DUCT LEAKAGE TEST MANUAL.';
    return true;`);
  rows = await ctRows();
  check(rows.length === 3 && rows[2][0] === 'RETURN DUCTWORK', 'Add a System: a row of its own');
  await inModal(/^CONSTRUCTION TABLE$/, '[...m.querySelectorAll("button")].find((b) => b.textContent === "Add a System").click(); return true;');
  await inModal(/^CONSTRUCTION TABLE$/, 'const trs = [...m.querySelectorAll(".ptable tr")]; trs[trs.length - 1].querySelector("button").click(); return true;');
  rows = await ctRows();
  check(rows.length === 3 && rows[2][0] === 'RETURN DUCTWORK', 'the trash button deletes a row');
  check(await inModal(/^CONSTRUCTION TABLE$/, 'return [...m.querySelectorAll(".modal-foot button")].map((b) => b.textContent).join(",") === "Place,Cancel";'), 'Place and Cancel');
  await press(/^CONSTRUCTION TABLE$/, 'Place');
  await modalGone('CONSTRUCTION TABLE');
  await wait(300);
  check(/Click to place the construction table/.test(await ws(() => window.jdcad.command?.hint || '')), 'Place: click where it goes');
  const spot = await paperToScreen(2.5, 3);
  await page.mouse.move(spot.x, spot.y);
  await wait(200);
  await h.shot('flow73-ctable-placing');
  await page.mouse.click(spot.x, spot.y);
  await wait(900);
  let tb = await tables();
  const ct = tb.find((t) => t.kind === 'construction');
  check(!!ct && Math.abs(ct.at[0] - 2.5) < 0.05 && Math.abs(ct.at[1] - 3) < 0.05, `on the sheet where it was clicked (${JSON.stringify(ct?.at)})`);
  check(ct && ct.rows.length === 3 && ct.rows[0].rect === '6' && ct.rows[0].test === '4" W.C.' && ct.rows[1].seal === 'B' && /SMACNA HVAC AIR DUCT LEAKAGE TEST MANUAL/.test(ct.note), 'what was typed is kept');
  check(await ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label === 'Construction table'), 'one Undo step');
  let svg = await svgNow();
  check(['DUCT CONSTRUCTION AND LEAKAGE CLASSES', 'LEAKAGE CLASS', 'RECT.', 'FLAT OVAL', 'RETURN DUCTWORK', '-1" W.C.'].every((w) => svg.includes(`>${w}<`)), 'drawn: its title, LEAKAGE CLASS over RECT. / ROUND / FLAT OVAL, its rows');
  check(svg.includes('>NOTE: TEST IN ACCORDANCE WITH THE SPECIFICATION AND THE'), 'the note under it');
  await h.shot('flow73-ctable');
  // double-click: its dialog with what it holds
  let s = await tableOnScreen(ct.id);
  await page.mouse.dblclick(s.x, s.y);
  await waitModal('CONSTRUCTION TABLE');
  rows = await ctRows();
  check(rows.length === 3 && rows[0][3] === '6' && rows[1][2] === 'B', 'double-click: its dialog, as typed');
  check(await inModal(/^CONSTRUCTION TABLE$/, 'return [...m.querySelectorAll(".modal-foot button")].map((b) => b.textContent).join(",") === "OK,Cancel";'), 'OK and Cancel');
  await inModal(/^CONSTRUCTION TABLE$/, `const tr = [...m.querySelectorAll('.ptable tr')][2]; tr.querySelectorAll('input')[2].value = '12'; return true;`);
  await press(/^CONSTRUCTION TABLE$/, 'OK');
  await wait(700);
  tb = await tables();
  check(tb.find((t) => t.kind === 'construction').rows[1].rect === '12', 'OK keeps the change');
  check(await ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label === 'Edit construction table'), 'its own Undo step');
  // Construction Table again: the sheet's own
  await run('dw.ctable');
  await waitModal('CONSTRUCTION TABLE');
  check(await inModal(/^CONSTRUCTION TABLE$/, 'return [...m.querySelectorAll(".modal-foot button")].some((b) => b.textContent === "OK");'), 'Construction Table again opens the sheet\'s own');
  await press(/^CONSTRUCTION TABLE$/, 'Cancel');
  await modalGone('CONSTRUCTION TABLE');
  check((await tables()).filter((t) => t.kind === 'construction').length === 1, 'still one');

  // ── Label Legend ──
  items = await tablesMenu();
  await pickMenu('Label Legend');
  await wait(300);
  const lspot = await paperToScreen(2.5, 7.5);
  await page.mouse.click(lspot.x, lspot.y);
  await wait(900);
  tb = await tables();
  const lg = tb.find((t) => t.kind === 'legend');
  check(!!lg, 'Label Legend: placed by a click');
  svg = await svgNow();
  check(['DUCT LABEL LEGEND', 'PIECE NUMBER (AS ALMOSTCAM AND THE SHOP KNOW IT)', 'T= / B=', 'TOP / BOTTOM OF DUCT ABOVE FINISHED FLOOR', 'HEAD', '4"R'].every((w) => svg.includes(w)), 'its rows: what each label word means');
  check(await ws((id) => !!document.querySelector(`g[data-kind="table"][data-id="${id}"] rect.ring`), lg.id), 'the piece number in its ring');
  // Label Style with no heights: the legend's T= / B= row leaves too
  await run('dw.labelStyle');
  await waitModal('LABEL STYLE');
  await inModal(/^LABEL STYLE$/, 'const cbs = [...m.querySelectorAll(".chk-row")]; cbs.find((c) => /heights/.test(c.textContent)).querySelector("input").checked = false; return true;');
  await press(/^LABEL STYLE$/, 'OK');
  await wait(900);
  svg = await svgNow();
  check(!svg.includes('TOP / BOTTOM OF DUCT ABOVE FINISHED FLOOR') && svg.includes('DUCT LABEL LEGEND'), 'Label Style without heights: no T= / B= row in the legend');
  await page.keyboard.press('Control+z');
  await wait(900);
  check((await svgNow()).includes('TOP / BOTTOM OF DUCT ABOVE FINISHED FLOOR'), 'Undo: back');

  // ── Piece List ──
  items = await tablesMenu();
  await pickMenu('Piece List');
  await wait(300);
  const pspot = await paperToScreen(28, 3);
  await page.mouse.click(pspot.x, pspot.y);
  await wait(900);
  tb = await tables();
  const pl = tb.find((t) => t.kind === 'pieces');
  check(!!pl, 'Piece List: placed by a click');
  // (the list as drawn: number by number down its columns, NO. / ITEM / SIZE / LENGTH again in each)
  const listed = async () => ws((id) => {
    const t = window.jdcad.drawingWs.sheetModel().tables.find((x) => x.id === id);
    const n = t ? t.columns.filter((c) => /^no\d+$/.test(c.key)).length : 0;
    const out = [];
    for (let g = 0; g < n; g++) for (const r of t.rows) if (r[`no${g}`] != null) out.push({ no: r[`no${g}`], item: r[`item${g}`], size: r[`size${g}`], len: r[`len${g}`] });
    return out;
  }, pl.id);
  const numbered = async () => ws(() => {
    const w = window.jdcad.drawingWs;
    const shop = w.engine.shopOfTakeoff();
    const nos = w.sheet.pieceNos || {};
    return shop.pieces.filter((p) => p.fab && nos[p.id] != null).length;
  });
  let pr = await listed();
  const n0 = await numbered();
  check(pr.length === n0 && n0 > 20, `every numbered piece of the sheet listed (${pr.length} of ${n0})`);
  check(await ws((id) => { const t = window.jdcad.drawingWs.sheetModel().tables.find((x) => x.id === id); return t.columns.length === 8 && t.rows.length <= 40; }, pl.id), 'a long list goes on in a second column beside the first');
  check(pr.every((r, i) => i === 0 || Number(r.no) > Number(pr[i - 1].no)), 'in number order');
  check(pr.some((r) => r.item === 'STRAIGHT' && r.size === '16x12' && r.len === '60"') && pr.some((r) => r.item === 'END CAP'), `what each is, its size and length (${pr.slice(0, 3).map((r) => `${r.no} ${r.item} ${r.size} ${r.len}`).join(' | ')})`);
  svg = await svgNow();
  check(svg.includes('>PIECE LIST<') && svg.includes('>NO.<') && svg.includes('>LENGTH<'), 'drawn on the sheet');
  await h.shot('flow73-tables');
  // a duct added in TAKEOFF joins it
  const mid = await ws(() => { const W = window.jdcad.drawingWs.engine.planWhole(); return [(W.ext[0] + W.ext[2]) / 2, W.ext[1] + 30]; });
  const dwId = await ws(() => window.jdcad.drawingWs.drawing.id);
  await ws(() => window.jdcad.setWorkspace('takeoff'));
  await wait(400);
  const ed = await call('takeoff', { action: 'edit', op: 'duct', points: [[mid[0] - 60, mid[1]], [mid[0] + 60, mid[1]]], size: '12x8', system: 'SA', value: 120 });
  check(ed.ok, `a new duct drawn in TAKEOFF${ed.ok ? '' : `: ${ed.error}`}`);
  await ws((id) => window.jdcad.drawingWs.open(id), dwId);
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing', null, { timeout: 10000 });
  await bgRead();
  await wait(900);
  pr = await listed();
  const n1 = await numbered();
  check(n1 > n0 && pr.length === n1 && pr.some((r) => r.size === '12x8'), `the new duct's pieces join the list (${n0} -> ${pr.length})`);

  // ── Delete, Undo ──
  s = await tableOnScreen(lg.id);
  await page.mouse.click(s.x, s.y);
  await wait(200);
  await page.keyboard.press('Delete');
  await wait(600);
  check(!(await tables()).some((t) => t.kind === 'legend'), 'Delete takes the legend off');
  await page.keyboard.press('Control+z');
  await wait(700);
  check((await tables()).some((t) => t.kind === 'legend'), 'Undo puts it back');

  // ── the DXF ──
  const dl = page.waitForEvent('download', { timeout: 20000 });
  await run('dw.exportDxf');
  const file = await dl;
  const dxf = fs.readFileSync(await file.path(), 'utf8');
  check(['LEAKAGE CLASS', 'RETURN DUCTWORK', 'DUCT LABEL LEGEND', 'PIECE LIST'].every((w) => dxf.includes(`\r\n${w}\r\n`)) && dxf.includes('\r\nTABLES\r\n'), 'Export Sheet DXF: the tables on TABLES');
  await h.shot('flow73-end');
  const errs = h.logs.filter((l) => /error/i.test(l) && !/favicon/.test(l));
  check(!errs.length, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
  void toast;
} catch (e) {
  console.error(e);
  check(false, `exception: ${e?.message || e}`);
}
await h.close();
