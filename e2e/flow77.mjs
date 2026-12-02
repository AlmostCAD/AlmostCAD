// Fix it on the sheet, update A (0.69.0: fixing issues in the 2D drawing space), as a user on the made-up sample set (test/fixtures/jdtakeoff/sample-set.pdf:
// M-101 read by AlmostTakeoff's engine, its shop drawing made by New Shop Drawing):
//   - pointing at a duct piece on the Duct Plan lights it and a tooltip says its number on the sheet, what it is, its size,
//     length and T= / B=; the status line says Tab; a click picks it and TAKEOFF's PROPERTIES shows on the sheet
//   - Tab: its whole line; Ctrl+click adds and takes away; a box left to right / right to left; Esc lets go; a click off
//     the duct picks the view itself, which then drags as before
//   - PROPERTIES' Size changes the takeoff (one undo step) and the sheet's labels follow
//   - the right-click: Properties, Split Here, Add Volume Damper Here, Delete, the plan's own Crop Duct Plan; an air
//     device's Rotate 90°; each one undo step
//   - Delete, the DE and SL keys (Split Duct, a click on the duct); MODIFY > Split Duct
//   - a size label retyped: the run's stretch takes the size (one undo step, the label the takeoff's again); B= retyped
//     the height; words stay words; a straight's last piece retyped: the straight changes; a full joint: refused
//   - PROPERTIES' Move: TAKEOFF opens with what is picked, the Move tool on
//   - no console errors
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
const bgRead = () => page.waitForFunction(() => { const w = window.jdcad.drawingWs; return w.sheet && [...(w.viewData?.values() || [])].every((d) => !d?.bgPending); }, null, { timeout: 60000 });
const lastStep = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const steps = () => ws(() => window.jdcad.doc.history.undoStack.length);
const picks = () => ws(() => window.jdcad.takeoffWs.mod.picks);
const lit = () => ws(() => document.querySelectorAll('.dw-duct-lit path').length);
const props = () => ws(() => { const p = document.getElementById('takeoff-props'); return p && p.style.display !== 'none' ? (p.querySelector('.dgroup-head')?.textContent || '') : null; });
const segs = (id) => ws((rid) => window.jdcad.takeoffWs.job.runs.find((r) => r.id === rid)?.segs.map((s) => `${s.size.w}x${s.size.d}@${Math.round((s.z ?? 0) * 100) / 100}`) || null, id);
const runOf = (id) => ws((rid) => { const r = window.jdcad.takeoffWs.job.runs.find((x) => x.id === rid); return r ? { n: r.pts.length, acc: (r.acc || []).length, pts: r.pts } : null; }, id);
const menu = () => texts('.menu .menu-item .mi-label');
const clickMenu = async (label) => { await page.locator('.menu .menu-item', { hasText: label }).first().click(); };
const settle = async () => { await wait(400); await page.waitForFunction(() => !window.jdcad.drawingWs._refreshing, null, { timeout: 30000 }); await wait(300); };
/** A spot on a piece no label covers, on the screen ({ key, ref } or the first of a kind): { x, y, ref, key }. */
const spot = (sel) => ws((s) => {
  const w = window.jdcad.drawingWs, T = w.engine.pickOfTakeoff(), v = w.sheet.views.find((x) => x.type === 'plan'), X = w.xfs.get(v.id);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const t = T.find((x) => !x.joint && (s.ref ? x.key === s.key && same(x.ref, s.ref) : s.part ? x.ref.part === s.part : x.ref.kind === s.kind && (!s.run || x.ref.run === s.run)));
  if (!t) return null;
  const wide = t.bb[2] - t.bb[0] >= t.bb[3] - t.bb[1];
  for (const f of [0.5, 0.35, 0.65, 0.2, 0.8, 0.42, 0.58, 0.28, 0.72, 0.12, 0.88, 0.06, 0.94]) {
    for (const g of [0.5, 0.3, 0.7]) {
      const c = wide ? [t.bb[0] + f * (t.bb[2] - t.bb[0]), t.bb[1] + g * (t.bb[3] - t.bb[1])] : [t.bb[0] + g * (t.bb[2] - t.bb[0]), t.bb[1] + f * (t.bb[3] - t.bb[1])];
      const q = X.P(c), sc = w.toClient(q);
      const el = document.elementFromPoint(sc.x, sc.y);
      if (el && !el.closest('g[data-kind="plabel"]') && w.ductAt(q)?.target === t) return { x: sc.x, y: sc.y, key: t.key, ref: t.ref, at: c };
    }
  }
  return null;
}, sel);
/** The open sheet's duct labels. */
const labels = () => ws(() => {
  const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), d = w.viewData?.get(v.id);
  return (d?.labels || []).map((L) => ({ id: L.id, kind: L.kind, text: [L.circle?.text, ...(L.lines || [])].filter(Boolean).join(' '), lines: L.lines, piece: L.piece || null, edited: !!L.edited }));
});
const labelAt = (id) => ws((lid) => {
  const g = [...document.querySelectorAll('g[data-kind="plabel"]')].find((x) => x.getAttribute('data-id').endsWith(`~${lid}`));
  if (!g) return null;
  const r = (g.querySelector('rect.hit') || g).getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, id);
const hover = async (s) => { await page.mouse.move(s.x - 25, s.y - 10); await wait(80); await page.mouse.move(s.x, s.y, { steps: 3 }); await wait(250); };
const undo = async () => { await page.keyboard.press('Control+z'); await settle(); };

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
  await press(/^NEW SHOP DRAWING$/, 'OK');
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.drawing?.shop, null, { timeout: 30000 });
  await bgRead();
  await settle();
  // closer: the main and its branches fill the window
  {
    const s = await spot({ key: 'run:SA-1', ref: { run: 'SA-1', kind: 'straight', seg: 0 } });
    await ws(([x, y]) => { const w = window.jdcad.drawingWs, r = w.wrap.getBoundingClientRect(); w.zoomBy(3.2, x - r.left, y - r.top); }, [s.x, s.y]);
    await wait(500);
  }

  // ── pointing at a piece: it lights, a tooltip says what it is ──
  const MAIN = { key: 'run:SA-1', ref: { run: 'SA-1', kind: 'straight', seg: 0 } };
  let s = await spot(MAIN);
  check(!!s, 'a spot on the main\'s straight clear of its labels');
  await hover(s);
  check(await ws(() => !!window.jdcad.drawingWs.ductHov && window.jdcad.drawingWs.ductHov.key === 'run:SA-1'), 'pointing at it: it is the piece under the pointer');
  check(await lit() > 0, `it lights on the sheet (${await lit()} lines)`);
  await page.waitForSelector('#tooltip.show', { timeout: 3000 }).catch(() => {});
  const tip = await ws(() => ({ title: document.querySelector('#tooltip.show .tt-title')?.textContent || '', desc: document.querySelector('#tooltip.show .tt-desc')?.textContent || '' }));
  check(/^\d+ · SA-1 straight$/.test(tip.title) && /^16x12 · 60" · T=11'-11" · B=10'-11"$/.test(tip.desc), `the tooltip: its number, name, size, length, T= / B= (${tip.title} | ${tip.desc})`);
  check(/^Click picks this fitting · Tab: the whole duct line/.test(await ws(() => window.jdcad.ui.hint.textContent.trim())), 'the status line: click picks it, Tab its whole line');
  await h.shot('flow77-hover');

  // ── a click picks it: PROPERTIES on the sheet ──
  await page.mouse.click(s.x, s.y);
  await wait(400);
  let P = await picks();
  check(P.length === 1 && P[0].ref.kind === 'straight' && P[0].ref.run === 'SA-1', `a click picks it (${JSON.stringify(P)})`);
  check(await props() === 'STRAIGHT', 'TAKEOFF\'s PROPERTIES shows it on the sheet');
  check(await ws(() => window.jdcad.drawingWs.sel.size === 0), 'the view itself is not picked');
  await h.shot('flow77-picked');
  // Tab: the whole line
  await hover(s);
  await page.keyboard.press('Tab');
  await wait(200);
  check(/^Click picks the duct line/.test(await ws(() => window.jdcad.ui.hint.textContent.trim())), 'Tab: the line');
  await page.mouse.click(s.x, s.y);
  await wait(400);
  P = await picks();
  check(P.length === 1 && P[0].ref.kind === 'line' && P[0].ref.run === 'SA-1', 'a click picks the whole line');
  check(await props() === 'DUCT LINE', 'PROPERTIES: the duct line');
  // Ctrl+click adds, again takes away
  const BR = await spot({ kind: 'straight', run: 'SA-3' });
  await hover(BR);
  await page.keyboard.down('Control'); await page.mouse.click(BR.x, BR.y); await page.keyboard.up('Control');
  await wait(300);
  P = await picks();
  check(P.length === 2 && P.some((p) => p.ref.run === 'SA-3'), 'Ctrl+click adds a branch');
  check(await props() === 'PICKED', 'PROPERTIES: what is picked together');
  await page.keyboard.down('Control'); await page.mouse.click(BR.x, BR.y); await page.keyboard.up('Control');
  await wait(300);
  check((await picks()).length === 1, 'Ctrl+click again takes it away');
  // Esc lets go
  await page.keyboard.press('Escape');
  await wait(300);
  check((await picks()).length === 0 && await props() === null, 'Esc: nothing picked, PROPERTIES away');

  // ── a box: left to right takes what is inside it, right to left what it touches ──
  {
    const a = await ws(() => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), X = w.xfs.get(v.id); const r = w.wrap.getBoundingClientRect(); return { p: w.toClient(X.P([1290, 1150])), q: w.toClient(X.P([1380, 1230])), wrap: [r.left, r.top, r.right, r.bottom] }; });
    // round the second branch's end and its diffuser (plan inches): drag left to right
    await page.mouse.move(a.p.x, a.p.y); await page.mouse.down();
    await page.mouse.move((a.p.x + a.q.x) / 2, (a.p.y + a.q.y) / 2, { steps: 4 }); await page.mouse.move(a.q.x, a.q.y, { steps: 4 });
    await page.mouse.up();
    await wait(400);
    const win = await picks();
    check(win.length >= 1 && win.every((p) => p.key === 'run:SA-4' || p.key === 'terminal:A-2'), `a window takes what is whole inside it (${win.map((p) => `${p.key}:${p.ref.kind || p.ref.part}`).join(', ')})`);
    await page.keyboard.press('Escape');
    await page.mouse.move(a.q.x, a.q.y); await page.mouse.down();
    await page.mouse.move((a.p.x + a.q.x) / 2, (a.p.y + a.q.y) / 2, { steps: 4 }); await page.mouse.move(a.p.x, a.p.y, { steps: 4 });
    await page.mouse.up();
    await wait(400);
    const cross = await picks();
    check(cross.length > win.length && cross.some((p) => p.ref.kind === 'straight' && p.ref.run === 'SA-4'), `crossing takes what it touches too (${cross.length} pieces)`);
    await h.shot('flow77-box');
    await page.keyboard.press('Escape');
    await wait(200);
  }

  // ── a click off the duct picks the view itself; it drags as before ──
  {
    const off = await ws(() => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), X = w.xfs.get(v.id); for (const c of [[1000, 1150], [600, 1250], [1500, 900], [900, 900]]) { const q = X.P(c); if (!w.ductAt(q)) { const sc = w.toClient(q); const el = document.elementFromPoint(sc.x, sc.y); if (el && !el.closest('g[data-kind="plabel"]')) return sc; } } return null; });
    await page.mouse.click(off.x, off.y);
    await wait(300);
    const vid = await ws(() => window.jdcad.drawingWs.sheet.views.find((x) => x.type === 'plan').id);
    check(await ws((id) => window.jdcad.drawingWs.sel.has(id), vid), 'a click off the duct picks the duct plan view');
    const at0 = await ws(() => window.jdcad.drawingWs.sheet.views.find((x) => x.type === 'plan').at.slice());
    const n0 = await steps();
    await page.mouse.move(off.x, off.y); await page.mouse.down();
    await page.mouse.move(off.x + 30, off.y + 12, { steps: 5 }); await page.mouse.up();
    await wait(400);
    const at1 = await ws(() => window.jdcad.drawingWs.sheet.views.find((x) => x.type === 'plan').at.slice());
    check(Math.abs(at1[0] - at0[0]) > 0.05 && await lastStep() === 'Move' && await steps() === n0 + 1, 'picked, it drags: the view moves (one undo step)');
    await undo();
    await page.keyboard.press('Escape');
  }

  // ── PROPERTIES' Size: the takeoff changes, the sheet follows ──
  s = await spot(MAIN);
  await hover(s);
  await page.mouse.click(s.x, s.y);
  await wait(300);
  const n1 = await steps();
  check(await ws(() => { const inp = [...document.querySelectorAll('#takeoff-props .drow')].find((r) => r.querySelector('label')?.textContent === 'Size')?.querySelector('input'); if (!inp) return false; inp.value = '18x12'; inp.dispatchEvent(new Event('change')); return true; }), 'PROPERTIES has its Size');
  await settle();
  check((await segs('SA-1'))[0].startsWith('18x12') && await lastStep() === 'Size of SA-1 straight' && await steps() === n1 + 1, `the takeoff's straight is 18x12 (one undo step: ${await lastStep()})`);
  check((await labels()).some((L) => L.kind === 'size' && /^18x12 /.test(L.text)), 'the sheet\'s size label says 18x12');
  check(await lit() > 0 && (await picks()).length === 1, 'it stays picked and lit');
  await undo();
  check((await segs('SA-1'))[0].startsWith('16x12'), 'Undo: 16x12 again');

  // ── the right-click: the fixes ──
  s = await spot(MAIN);
  await hover(s);
  await page.mouse.click(s.x, s.y, { button: 'right' });
  await wait(300);
  let M = await menu();
  check(['Properties', 'Select Line', 'Split Here', 'Add Volume Damper Here', 'Add Accessory Here', 'Delete', 'Crop Duct Plan', 'Renumber Pieces'].every((x) => M.includes(x)), `its right-click (${M.join(' | ')})`);
  check(await ws(() => [...document.querySelectorAll('.menu .menu-item')].find((r) => r.textContent.includes('Split Here'))?.querySelector('.mi-key')?.textContent === 'SL'), 'Split Here says its key, SL');
  await h.shot('flow77-menu');
  const pts0 = (await runOf('SA-1')).n;
  await clickMenu('Split Here');
  await settle();
  check((await runOf('SA-1')).n === pts0 + 1 && await lastStep() === 'Split SA-1', 'Split Here: a joint the size or height can change at, where it was clicked');
  await undo();
  check((await runOf('SA-1')).n === pts0, 'Undo');
  s = await spot(MAIN);
  await hover(s);
  await page.mouse.click(s.x, s.y, { button: 'right' });
  await wait(300);
  await clickMenu('Add Volume Damper Here');
  await settle();
  P = await picks();
  check((await runOf('SA-1')).acc === 1 && P.length === 1 && P[0].ref.kind === 'accessory', `Add Volume Damper Here: the damper in the duct, picked (${await lastStep()})`);
  check((await labels()).some((L) => /\bVD\b/.test(L.text)), 'the sheet labels it VD');
  await h.shot('flow77-damper');
  await undo();
  check((await runOf('SA-1')).acc === 0, 'Undo');
  // an air device: Rotate 90°
  const dv = await spot({ part: 'device' });
  check(!!dv, 'an air device clear of its duct');
  await hover(dv);
  await page.mouse.click(dv.x, dv.y, { button: 'right' });
  await wait(300);
  M = await menu();
  check(M.includes('Rotate 90°') && M.includes('Rotate 90° Clockwise'), `an air device's right-click turns it (${M.join(' | ')})`);
  await clickMenu('Rotate 90°');
  await settle();
  const rot = await ws((tag) => window.jdcad.takeoffWs.job.terminals.find((t) => t.tag === tag)?.rot ?? 0, dv.ref.terminal);
  check(Math.abs(rot - 90) < 1e-6 && /^Rotate .* 90°$/.test(await lastStep()), `turned 90° (${rot}, ${await lastStep()})`);
  await undo();

  // ── Delete, DE, SL ──
  const BR2 = await spot({ kind: 'straight', run: 'SA-3' });
  await hover(BR2);
  await page.mouse.click(BR2.x, BR2.y);
  await wait(300);
  await page.keyboard.press('Delete');
  await settle();
  check(/^Delete SA-3/.test(await lastStep()), `Delete deletes it from the takeoff (${await lastStep()})`);
  await undo();
  const BR3 = await spot({ kind: 'straight', run: 'SA-3' });
  await hover(BR3);
  await page.mouse.click(BR3.x, BR3.y);
  await wait(300);
  await page.keyboard.press('d');
  await page.keyboard.press('e');
  await settle();
  check(/^Delete SA-3/.test(await lastStep()) && await ws(() => !window.jdcad.command), `DE deletes it, and D's Dimension goes away again (${await lastStep()})`);
  await undo();
  await page.keyboard.press('s');
  await page.keyboard.press('l');
  await wait(300);
  check(await ws(() => window.jdcad.drawingWs.tool?.id === 'dw.ductSplit') && /^Click on a straight duct where it splits/.test(await ws(() => window.jdcad.ui.hint.textContent.trim())) && await ws(() => !document.getElementById('toolbox')), 'SL: Split Duct asks for a click on a straight (S opened no toolbox)');
  await page.keyboard.press('Escape');
  await wait(200);
  check(await ws(() => !window.jdcad.drawingWs.tool), 'Esc stops it');
  await run('dw.ductSplit');
  await wait(200);
  s = await spot(MAIN);
  await page.mouse.move(s.x - 15, s.y); await page.mouse.move(s.x, s.y, { steps: 2 });
  await wait(150);
  check(await ws(() => document.querySelector('.dw-overlay line[stroke="#d9822b"]') !== null), 'MODIFY > Split Duct: a mark across the duct where it would split');
  await h.shot('flow77-split');
  await page.mouse.click(s.x, s.y);
  await settle();
  check(await lastStep() === 'Split SA-1' && (await runOf('SA-1')).n === pts0 + 1, 'a click splits it there');
  await undo();

  // ── labels retyped: the duct itself changes ──
  let L = await labels();
  const sz = L.find((x) => x.kind === 'size' && /^16x12 /.test(x.text));
  let ls = await labelAt(sz.id);
  await page.mouse.move(ls.x, ls.y);
  await wait(250);
  check(await lit() > 0, 'pointing at a size label lights the duct it names');
  await page.mouse.dblclick(ls.x, ls.y);
  await waitModal('LABEL');
  check(/the duct itself changes in the takeoff/.test(await inModal(/^LABEL$/, 'return m.querySelector(".sl-hint").textContent;')), 'the label\'s box says a new size, T= or B= changes the duct');
  await inModal(/^LABEL$/, 'const t = m.querySelector("textarea"); const ls = t.value.split(String.fromCharCode(10)); ls[0] = "20x12"; t.value = ls.join(String.fromCharCode(10)); t.dispatchEvent(new Event("input")); return true;');
  const n2 = await steps();
  await press(/^LABEL$/, 'OK');
  await settle();
  check((await segs('SA-1')).every((x) => x.startsWith('20x12')) && await lastStep() === 'Size of SA-1' && await steps() === n2 + 1, `the run's stretch is 20x12 (${(await segs('SA-1')).join(', ')}; one undo step)`);
  L = await labels();
  check(L.filter((x) => x.kind === 'size' && /^20x12 /.test(x.text)).length >= 1 && !L.some((x) => x.kind === 'size' && x.edited), 'its labels say 20x12, the takeoff\'s words (nothing typed kept)');
  await h.shot('flow77-label-size');
  await undo();
  check((await segs('SA-1')).every((x) => x.startsWith('16x12')), 'Undo');
  L = await labels();
  ls = await labelAt(L.find((x) => x.kind === 'size' && /^16x12 /.test(x.text)).id);
  await page.mouse.dblclick(ls.x, ls.y);
  await waitModal('LABEL');
  await inModal(/^LABEL$/, 'const t = m.querySelector("textarea"); const ls = t.value.split(String.fromCharCode(10)); ls[2] = a; t.value = ls.join(String.fromCharCode(10)); t.dispatchEvent(new Event("input")); return true;', 'B=10\'-0"');
  await press(/^LABEL$/, 'OK');
  await settle();
  check((await segs('SA-1')).every((x) => x.endsWith('@126')) && await lastStep() === 'Height of SA-1', `B=10'-0": the main's bottom at 10'-0" (${(await segs('SA-1')).join(', ')})`);
  check((await labels()).some((x) => x.kind === 'size' && x.text === '16x12 T=11\'-0" B=10\'-0"'), 'its label says so');
  await undo();
  L = await labels();
  ls = await labelAt(L.find((x) => x.kind === 'size' && /^16x12 /.test(x.text)).id);
  await page.mouse.dblclick(ls.x, ls.y);
  await waitModal('LABEL');
  await inModal(/^LABEL$/, 'const t = m.querySelector("textarea"); t.value = "16x12 EXISTING"; t.dispatchEvent(new Event("input")); return true;');
  await press(/^LABEL$/, 'OK');
  await settle();
  check(await lastStep() === 'Edit label' && (await segs('SA-1')).every((x) => x.startsWith('16x12')), 'words stay words: the label says them, the duct is as it was');
  await undo();
  // a straight's last piece: its length; a full joint: refused
  L = await labels();
  const lens = L.filter((x) => x.kind === 'len' && x.piece?.startsWith('run:SA-6|straight|0|'));
  const last = lens.find((x) => x.text !== '60"'), full = lens.find((x) => x.text === '60"');
  check(!!last && !!full, `SA-6's straight: full joints and the piece left (${lens.map((x) => x.text).join(', ')})`);
  const p0 = (await runOf('SA-6')).pts;
  const L0 = Math.hypot(p0[1][0] - p0[0][0], p0[1][1] - p0[0][1]);
  ls = await labelAt(last.id);
  await page.mouse.dblclick(ls.x, ls.y);
  await waitModal('LABEL');
  await inModal(/^LABEL$/, 'const t = m.querySelector("textarea"); t.value = "48\\""; t.dispatchEvent(new Event("input")); return true;');
  await press(/^LABEL$/, 'OK');
  await settle();
  const p1 = (await runOf('SA-6')).pts;
  const L1 = Math.hypot(p1[1][0] - p1[0][0], p1[1][1] - p1[0][1]);
  const was = Number(/^(\d+(?: \d+\/\d+)?)/.exec(last.text)[1].split(' ').reduce((a, x) => a + (x.includes('/') ? x.split('/')[0] / x.split('/')[1] : +x), 0));
  check(Math.abs(L0 - L1 - (was - 48)) < 0.1 && await lastStep() === 'Length of SA-6 straight', `the last piece 48": the straight ${Math.round((L0 - L1) * 100) / 100}" shorter (${await lastStep()})`);
  check((await labels()).some((x) => x.kind === 'len' && x.text === '48"' && x.piece?.startsWith('run:SA-6|straight|0|')), 'its label says 48"');
  await undo();
  const n3 = await steps();
  ls = await labelAt(full.id);
  await page.mouse.dblclick(ls.x, ls.y);
  await waitModal('LABEL');
  await inModal(/^LABEL$/, 'const t = m.querySelector("textarea"); t.value = "50\\""; t.dispatchEvent(new Event("input")); return true;');
  await press(/^LABEL$/, 'OK');
  await settle();
  const said = await texts('.toast');
  check(await steps() === n3 && said.some((t) => /A full joint is 60" long/.test(t)), 'a full joint retyped: refused, and why');

  // ── PROPERTIES' Move: (0.71.0, update B2) the sheet's own Move starts, with the straight picked; TAKEOFF stays shut ──
  s = await spot(MAIN);
  await hover(s);
  await page.mouse.click(s.x, s.y);
  await wait(300);
  await ws(() => [...document.querySelectorAll('#takeoff-props button')].find((b) => b.textContent === 'Move')?.click());
  await wait(800);
  P = await picks();
  check(P.length === 1 && P[0].ref.run === 'SA-1' && await ws(() => window.jdcad.workspace === 'drawing' && window.jdcad.takeoffWs.mod.tool?.kind === 'move2d'),
    'Move: the sheet\'s Move starts with the straight picked (TAKEOFF stays shut)');
  await page.keyboard.press('Escape');
  await wait(300);
  await settle();
  check(await ws(() => window.jdcad.workspace === 'drawing') && await props() === 'STRAIGHT' && await lit() > 0, 'Esc: still on the sheet, still picked, PROPERTIES there');

  const errs = h.logs.filter((l) => !/favicon|DevTools|WebGL|GPU stall|Download the React/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow77 threw: ${e.stack || e}`);
}
await h.close();
