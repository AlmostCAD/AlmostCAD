// The changes from the contract drawings on the sheet, update C3 (0.76.0; item C of the shop drawing roadmap is
// update 4 done on the sheet, and update 4 also lists every change from the contract drawings, for a submittal
// letter or an RFI), as a user on the made-up sample set (test/fixtures/jdtakeoff/sample-set.pdf: M-101 read by
// AlmostTakeoff's engine, its shop drawing made by New Shop Drawing):
//   - DRAWING > DUCT > CHECK: Changes from Contract opens the CHANGES FROM CONTRACT DRAWINGS panel; nothing listed
//     before anything changed
//   - the takeoff changed in TAKEOFF (a duct resized, one taken out, one drawn, a damper put in, an air device moved, a
//     duct's system changed): the list has each, in a letter's words, numbered; the system change left out as a reading
//     fix; its counts line
//   - a row goes to its spot (the sheet zooms) and picks what it is about; the reason typed under it (one undo step,
//     saved with the drawing); Not a Change / It Is a Change (one undo step each, undone with Ctrl+Z)
//   - a blue delta on the sheet at each change while the panel is open; Copy List (the numbered list with the reasons);
//     Save CSV…; Place Table (the CHANGES FROM THE CONTRACT DRAWINGS table on the sheet, its rows the list's, in the
//     sheet's PDF too); the panel shut when DRAWING is left; no console errors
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
const run = async (id, a) => { await page.evaluate(([i, x]) => { window.jdcad.runCommand(i, x); }, [id, a]); await wait(150); };
const settle = async () => { await wait(300); await page.waitForFunction(() => !window.jdcad.drawingWs._refreshing && !window.jdcad.drawingWs.changes.busy, null, { timeout: 30000 }); await wait(250); };
const panel = () => ws(() => {
  const p = document.querySelector('#dw-changes');
  if (!p) return null;
  const secs = [...p.querySelectorAll('.dgroup')].map((g) => ({ title: g.querySelector('.dgroup-title, .dgroup-head, summary')?.textContent?.trim() || '', rows: [...g.querySelectorAll('.sp-check .sp-text')].map((x) => x.textContent) }));
  return { shown: p.style.display !== 'none', title: p.querySelector('.fp-title')?.textContent || '', counts: p.querySelector('.tk-counts')?.textContent || '', secs, rows: [...p.querySelectorAll('.sp-check .sp-text')].map((x) => x.textContent), sel: p.querySelector('.sp-check.sel .sp-text')?.textContent || '', btns: [...p.querySelectorAll('button')].map((b) => b.textContent), why: p.querySelector('.dw-chg-why')?.value ?? null };
});
const rows = () => ws(() => window.jdcad.drawingWs.changes.rows.map((r) => ({ key: r.key, group: r.group, item: r.item, what: r.what, change: r.change, why: r.why, sheet: r.sheet, items: r.items })));
/** A row clicked in the panel, by its key. */
const clickRow = (key) => ws((k) => {
  const w = window.jdcad.drawingWs, r = w.changes.rows.find((x) => x.key === k);
  if (!r) return false;
  const want = `${r.item}: ${r.what}`;
  const el = [...document.querySelectorAll('#dw-changes .sp-check')].find((x) => x.querySelector('.sp-text')?.textContent.replace(/^\d+\. /, '').startsWith(want));
  el?.click();
  return !!el;
}, key);
const clickBtn = (label) => ws((l) => { const b = [...document.querySelectorAll('#dw-changes button')].find((x) => x.textContent === l); b?.click(); return !!b; }, label);
const steps = () => ws(() => window.jdcad.doc.history.undoStack.length);
const lastStep = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const job = () => ws(() => JSON.parse(JSON.stringify(window.jdcad.takeoffWs.job)));
const toDrawing = async () => { await ws(() => window.jdcad.setWorkspace('drawing')); await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.sheet, null, { timeout: 15000 }); await wait(400); await page.waitForFunction(() => !window.jdcad.drawingWs._refreshing, null, { timeout: 30000 }); };

try {
  // ── the sample set's shop drawing ──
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
  check(!!(await ws(() => window.jdcad.takeoffWs.engineRead())), 'what AlmostTakeoff read is kept with the design');
  await run('drawing.newShop');
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'NEW SHOP DRAWING'), null, { timeout: 15000 });
  await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'NEW SHOP DRAWING'); [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === 'OK')?.click(); });
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.drawing?.shop, null, { timeout: 30000 });
  await page.waitForFunction(() => { const w = window.jdcad.drawingWs; return w.sheet && [...(w.viewData?.values() || [])].every((d) => !d?.bgPending); }, null, { timeout: 60000 });
  await settle();

  // ── DRAWING > DUCT > CHECK > Changes from Contract ──
  await page.locator('.tb-tab', { hasText: 'DUCT' }).first().click(); await wait(250);
  const grp = await ws(() => { const g = [...document.querySelectorAll('.tb-group')].find((x) => x.dataset.group === 'CHECK' && x.offsetParent); return g ? [...g.querySelectorAll('[data-cmd]')].map((b) => b.dataset.cmd) : null; });
  check(!!grp && grp.includes('dw.changes'), `the CHECK group has Changes from Contract (${grp})`);
  await run('dw.changes');
  await settle();
  let P = await panel();
  check(P?.shown && P.title === 'CHANGES FROM CONTRACT DRAWINGS', `Changes from Contract opens its panel (${P?.title})`);
  check(P.counts === 'No changes from the contract drawings' && !P.rows.length, `before anything changed: nothing listed (${P.counts}; ${P.rows.length} rows)`);

  // ── the takeoff changed in TAKEOFF ──
  const J0 = await job();
  const mid = (r, i = 0) => [(r.pts[i][0] + r.pts[i + 1][0]) / 2, (r.pts[i][1] + r.pts[i + 1][1]) / 2];
  const sized = J0.runs.filter((r) => r.segs?.length && r.segs[0].size?.shape === 'rect' && r.pts.length >= 2);
  const tapped = new Set(J0.runs.flatMap((r) => [r.start, r.end]).filter((e) => e?.on).map((e) => e.on));
  const fed = new Set((J0.terminals || []).map((t) => t.feed?.run).filter(Boolean));
  const leaf = sized.find((r) => !tapped.has(r.id) && !fed.has(r.id) && r.start?.k === 'tap') || sized.find((r) => !tapped.has(r.id) && !fed.has(r.id));
  const big = sized.find((r) => r !== leaf && Math.hypot(r.pts[1][0] - r.pts[0][0], r.pts[1][1] - r.pts[0][1]) > 48);
  const other = sized.find((r) => r !== leaf && r !== big && r.sys === 'SA');
  const dev = (J0.terminals || []).find((t) => t.xy);
  check(!!(leaf && big && other && dev), `ducts and a device to change (${leaf?.id}, ${big?.id}, ${other?.id}, ${dev?.tag})`);
  const s0 = big.segs[0].size, bigger = `${s0.w + 4}x${s0.d}`;
  const res = [];
  res.push(await call('takeoff', { action: 'edit', op: 'size', pieces: [{ run: big.id, kind: 'line' }], size: bigger }));
  res.push(await call('takeoff', { action: 'edit', op: 'delete', pieces: [{ run: leaf.id, kind: 'line' }] }));
  res.push(await call('takeoff', { action: 'edit', op: 'accessory', pieces: [{ run: big.id, kind: 'straight', seg: 0 }], point: mid(big), type: 'damper_sleeve_rect' }));
  res.push(await call('takeoff', { action: 'edit', op: 'move', pieces: [{ terminal: dev.tag }], distance: [30, 0, 0] }));
  res.push(await call('takeoff', { action: 'edit', op: 'system', pieces: [{ run: other.id, kind: 'line' }], system: 'RA' }));
  const p0 = mid(big), along = [big.pts[1][0] - big.pts[0][0], big.pts[1][1] - big.pts[0][1]], L0 = Math.hypot(...along);
  const nrm = [-along[1] / L0, along[0] / L0];
  const a = [p0[0] + nrm[0] * 60, p0[1] + nrm[1] * 60], b = [a[0] + (along[0] / L0) * 72, a[1] + (along[1] / L0) * 72];
  res.push(await call('takeoff', { action: 'edit', op: 'duct', points: [a, b], size: '10x8', system: 'SA' }));
  check(res.every((x) => x?.ok), `six edits in TAKEOFF: a duct resized, one taken out, a damper, a device moved, a system, a duct drawn (${res.map((x) => (x?.ok ? 'ok' : x?.error || JSON.stringify(x))).join(', ')})`);
  const ids0 = new Set(J0.runs.map((r) => r.id));
  const drawnId = (await job()).runs.find((r) => !ids0.has(r.id) && !r.readAs && r.pts.length === 2 && r.segs[0]?.size?.w === 10 && r.segs[0]?.size?.d === 8)?.id || null;

  // ── back on the sheet: the list ──
  await toDrawing();
  await run('dw.changes');
  await settle();
  P = await panel();
  let L = await rows();
  const byKey = (k) => L.find((r) => r.key === k);
  check(byKey(`size|${big.id}`)?.what === `resized from ${s0.w}x${s0.d} to ${bigger}` && byKey(`size|${big.id}`).change, `${big.id}: resized from ${s0.w}x${s0.d} to ${bigger} (${byKey(`size|${big.id}`)?.what})`);
  check(byKey(`removed|${leaf.id}`)?.change && /^taken out \(/.test(byKey(`removed|${leaf.id}`).what), `${leaf.id}: taken out (${byKey(`removed|${leaf.id}`)?.what})`);
  check(L.some((r) => r.group === 'acc' && /volume damper added/.test(r.what) && r.change), `the volume damper added (${L.filter((r) => r.group === 'acc').map((r) => `${r.item}: ${r.what}`).join('; ')})`);
  check(byKey(`device-moved|${dev.tag}`)?.what === 'moved 2\'-6"', `${dev.tag}: moved 2'-6" (${byKey(`device-moved|${dev.tag}`)?.what})`);
  check(L.some((r) => r.key === `added|${drawnId}` && /^added \(10x8 supply duct, 6'-0"\)$/.test(r.what) && r.change), `the duct drawn, ${drawnId}: added (${L.filter((r) => r.group === 'added').map((r) => `${r.key} ${r.what}`).join('; ')}; made ${JSON.stringify(res[5]?.made)})`);
  const sys = byKey(`system|${other.id}`);
  check(sys && sys.change === false && /^is return \(the engine read supply\)$/.test(sys.what), `${other.id}'s system: left out as a reading fix (${sys?.item}: ${sys?.what})`);
  const nCh = L.filter((r) => r.change).length, nFix = L.length - nCh;
  check(P.counts === `${nCh} change${nCh === 1 ? '' : 's'} · ${nFix} reading fix${nFix === 1 ? '' : 'es'} left out`, `the counts line (${P.counts})`);
  check(P.secs.some((s) => /^CHANGES/.test(s.title)) && P.secs.some((s) => /READING FIXES/.test(s.title)), `two lists: CHANGES, then LEFT OUT: READING FIXES (${P.secs.map((s) => s.title).join(' / ')})`);
  check(/^1\. /.test(P.secs.find((s) => /^CHANGES/.test(s.title))?.rows[0] || ''), `the changes numbered as the letter and the table number them (${P.secs.find((s) => /^CHANGES/.test(s.title))?.rows[0]})`);
  const order = L.map((r) => r.group);
  check(order.indexOf('size') < order.indexOf('removed') && order.indexOf('removed') < order.indexOf('acc') && order.indexOf('acc') < order.indexOf('device') && order.indexOf('device') < order.indexOf('system'), `in the groups' order: sizes, taken out, dampers, devices ... systems (${[...new Set(order)].join(', ')})`);

  // ── a row: its spot, what it is about picked; its reason ──
  const z0 = await ws(() => window.jdcad.drawingWs.zoom);
  check(await clickRow(`size|${big.id}`), 'the size row clicked');
  await settle();
  const picked = await ws(() => (window.jdcad.drawingWs.ductMod()?.picks || []).map((p) => p.key));
  const z1 = await ws(() => window.jdcad.drawingWs.zoom);
  check(picked.includes(`run:${big.id}`), `it picks ${big.id} (${picked.join(', ')})`);
  check(Math.abs(z1 - z0) > 1e-6, `the sheet goes to its spot (zoom ${z0.toFixed(3)} -> ${z1.toFixed(3)})`);
  P = await panel();
  check(P.why === '' && P.btns.includes('Not a Change'), `under it: a Reason box and Not a Change (${P.btns.join(', ')})`);
  const n0 = await steps();
  await page.locator('#dw-changes .dw-chg-why').fill('to clear the beam');
  await page.locator('#dw-changes .dw-chg-why').press('Enter');
  await settle();
  L = await rows();
  check(byKey(`size|${big.id}`) && L.find((r) => r.key === `size|${big.id}`).why === 'to clear the beam' && (await steps()) === n0 + 1 && (await lastStep()) === `Reason for ${big.id}`, `the reason typed: one undo step (${await lastStep()})`);
  check((await ws((k) => window.jdcad.drawingWs.drawing.changes?.why?.[k], `size|${big.id}`)) === 'to clear the beam', 'saved with the drawing');
  P = await panel();
  check(P.rows.some((t) => t.includes(`${big.id}: resized from`) && t.includes('(to clear the beam)')), 'the row shows its reason');
  if (process.env.SHOTS) await h.shot('flow84-list');

  // ── Not a Change / It Is a Change, undone ──
  check(await clickBtn('Not a Change'), 'Not a Change clicked');
  await settle();
  L = await rows();
  check(L.find((r) => r.key === `size|${big.id}`)?.change === false && (await lastStep()) === `${big.id} is not a change`, `${big.id}'s size is left out now (${await lastStep()})`);
  await page.keyboard.press('Control+z');
  await settle();
  await run('dw.changes');
  await settle();
  L = await rows();
  check(L.find((r) => r.key === `size|${big.id}`)?.change === true, 'Ctrl+Z: a change again');
  check(await clickRow(`system|${other.id}`), 'the system row (a reading fix) clicked');
  await settle();
  P = await panel();
  check(P.btns.includes('It Is a Change') && P.why === null, `a reading fix: It Is a Change, no Reason box (${P.btns.join(', ')})`);
  await clickBtn('It Is a Change');
  await settle();
  L = await rows();
  check(L.find((r) => r.key === `system|${other.id}`)?.change === true, 'marked a change: it is listed with the changes');
  await page.keyboard.press('Control+z');
  await settle();
  await run('dw.changes');
  await settle();

  // ── the deltas on the sheet ──
  const deltas = await ws(() => [...document.querySelectorAll('#dw-overlay path, .dw-overlay path, svg path')].filter((p) => (p.getAttribute('stroke') || '').toLowerCase() === '#1e88e5' && /Z$/.test(p.getAttribute('d') || '')).length);
  check(deltas > 0, `a blue delta at each change on this sheet (${deltas})`);
  if (process.env.SHOTS) { await ws(() => window.jdcad.drawingWs.fit()); await wait(600); await h.shot('flow84-deltas'); }

  // ── Copy List, Save CSV…, Place Table ──
  await ws(() => { window.__copied = null; navigator.clipboard.writeText = async (t) => { window.__copied = t; }; });
  await clickBtn('Copy List');
  await wait(300);
  const copied = await ws(() => window.__copied);
  check(/^CHANGES FROM THE CONTRACT DRAWINGS\n1\. /.test(copied || '') && copied.includes(`${big.id}: resized from ${s0.w}x${s0.d} to ${bigger}. Reason: to clear the beam`) && !copied.includes('is return'), `Copy List: the numbered changes with their reasons, not the reading fixes (${(copied || '').split('\n').length - 2} lines)`);
  const dl = page.waitForEvent('download', { timeout: 15000 });
  await clickBtn('Save CSV…');
  const file = await dl;
  const csv = fs.readFileSync(await file.path(), 'utf8');
  check(/changes from the contract drawings\.csv$/.test(file.suggestedFilename()) && /^No\.,Item,Change,Reason\n1,/.test(csv) && csv.includes('to clear the beam'), `Save CSV…: ${file.suggestedFilename()} (${csv.split('\n').length - 2} rows)`);
  const nT = await ws(() => window.jdcad.drawingWs.sheet.tables.length);
  await clickBtn('Place Table');
  await wait(300);
  const tool = await ws(() => window.jdcad.drawingWs.tool?.id || null);
  check(tool === 'dw.place.changes', `Place Table: click to place it (${tool})`);
  // (a spot on the sheet itself, no panel over it: PROPERTIES and the list float over the sheet)
  const wrap = await ws(() => {
    const w = window.jdcad.drawingWs, r = w.wrap.getBoundingClientRect();
    for (let fy = 0.3; fy <= 0.8; fy += 0.05) for (let fx = 0.1; fx <= 0.9; fx += 0.05) {
      const x = r.left + r.width * fx, y = r.top + r.height * fy, el = document.elementFromPoint(x, y);
      if (el && w.wrap.contains(el) && (el === w.overlay || el.closest('.dw-paper') || el.ownerSVGElement === w.overlay) && !el.closest('#dw-navbar')) return { x, y, el: el.tagName };
    }
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, el: 'none clear' };
  });
  await page.mouse.move(wrap.x, wrap.y);
  await page.mouse.click(wrap.x, wrap.y);
  await settle();
  const tb = await ws(() => { const w = window.jdcad.drawingWs, m = w.sheetModel(); const t = m.tables.find((x) => w.sheet.tables.find((s) => s.id === x.id)?.kind === 'changes'); return t ? { title: t.title, cols: t.columns.map((c) => c.label), rows: t.rows } : null; });
  const kinds = await ws(() => window.jdcad.drawingWs.sheet.tables.map((t) => t.kind || 'parts'));
  check((await ws(() => window.jdcad.drawingWs.sheet.tables.length)) === nT + 1 && tb?.title === 'CHANGES FROM THE CONTRACT DRAWINGS' && tb.cols.join() === 'NO.,ITEM,CHANGE,REASON', `the table on the sheet: ${tb?.title} (${tb?.cols.join(', ')}; tables ${kinds.join(', ')}; clicked on ${wrap.el}; tool ${await ws(() => window.jdcad.drawingWs.tool?.id || null)})`);
  L = await rows();
  check(tb && tb.rows.length === L.filter((r) => r.change).length && tb.rows[0].no === '1' && tb.rows.some((r) => r.reason === 'to clear the beam'), `its rows: the list's changes, numbered, with the reasons (${tb?.rows.length})`);
  const svgHas = await ws(() => { const s = document.querySelector('.dw-paper svg')?.outerHTML || ''; return s.includes('CHANGES FROM THE CONTRACT DRAWINGS') && s.includes('to clear the beam'); });
  check(svgHas, 'drawn on the sheet');
  if (process.env.SHOTS) {
    await ws(() => { const w = window.jdcad.drawingWs, t = w.sheet.tables.find((x) => x.kind === 'changes'); if (t) w.zoomToPaper([t.at[0] + 4, t.at[1] + 1], 10); });
    await wait(600);
    await h.shot('flow84-table');
  }
  // the table follows the list
  await clickRow(`size|${big.id}`);
  await settle();
  await page.locator('#dw-changes .dw-chg-why').fill('to clear the beam at grid C');
  await page.locator('#dw-changes .dw-chg-why').press('Enter');
  await settle();
  const tb2 = await ws(() => { const w = window.jdcad.drawingWs, m = w.sheetModel(); const t = m.tables.find((x) => w.sheet.tables.find((s) => s.id === x.id)?.kind === 'changes'); return t?.rows || []; });
  check(tb2.some((r) => r.reason === 'to clear the beam at grid C'), 'a reason changed: the table has it');
  // the PDF of the sheet carries the table (a model in, a page out: the print path's own sheet model)
  const pdfModel = await ws(async () => { const w = window.jdcad.drawingWs; const m = w.sheetModel(w.sheetIdx, w.viewData, w.parts, w.drawing); return m.tables.some((t) => t.title === 'CHANGES FROM THE CONTRACT DRAWINGS' && t.rows.length > 0); });
  check(pdfModel, 'the print path\'s sheet model has the table');

  // ── the panel shut when DRAWING is left ──
  await ws(() => window.jdcad.setWorkspace('takeoff'));
  await wait(400);
  P = await panel();
  check(!P?.shown, 'leaving DRAWING shuts the panel');

  const errs = h.logs.filter((l) => !/favicon|DevTools|WebGL|GPU stall|Download the React/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow84 threw: ${e?.stack || e}`);
}
await h.close();
