// Duct labels on a shop drawing (0.65.0, the shop drawing round's second update), as a user would use them on the
// made-up sample set (test/fixtures/jdtakeoff/sample-set.pdf: M-101 read by AlmostTakeoff's engine):
//   - New Shop Drawing labels the plan: every piece its circled number (1, 2, 3... in air-flow order, kept in the sheet),
//     lengths inside the duct, each run's size with T= / B=, end caps HEAD, air devices their type / neck / CFM, the
//     boxes' tags - none on another, none on the duct
//   - drag a label (it stays there, the others make room), double-click a size to retype it (and Reset), double-click a
//     number to give its piece another, right-click Rotate 90° / Reset Label, Delete hides one, Show Hidden Labels
//   - Label Style: letter height and which show; Edit View turns a plan's labels off
//   - an edit in TAKEOFF keeps the numbers (a new piece takes the next); Renumber Pieces numbers in order again; Undo
//   - Send to AlmostCAM's job carries the sheet's numbers; Export Sheet DXF has DUCT-LABELS; the PDF prints them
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
/** Starts a command (not waiting for the window it opens). */
const run = (id, a) => page.evaluate(([i, x]) => { window.jdcad.runCommand(i, x); }, [id, a]);
const texts = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, ' ').trim()), sel);
const inModal = (re, fn, arg) => ws(([src, f, a]) => { const m = [...document.querySelectorAll('.modal')].find((x) => new RegExp(src).test(x.querySelector('.mh-title')?.textContent || '')); return m ? new Function('m', 'a', f)(m, a) : null; }, [re.source, fn, arg]);
const press = (re, label) => inModal(re, 'const b = [...m.querySelectorAll(".modal-foot button")].find((x) => x.textContent === a); b?.click(); return !!b;', label);
const waitModal = (title) => page.waitForFunction((t) => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === t), title, { timeout: 15000 });
const toast = () => texts('.toast');
const bgRead = () => page.waitForFunction(() => { const w = window.jdcad.drawingWs; return w.sheet && [...(w.viewData?.values() || [])].every((d) => !d?.bgPending); }, null, { timeout: 60000 });
/** The open sheet's plan: its labels as placed (plan inches) and the sheet's numbers. */
const labels = () => ws(() => {
  const w = window.jdcad.drawingWs;
  const v = w.sheet.views.find((x) => x.type === 'plan');
  const d = v && w.viewData?.get(v.id);
  return d ? { view: v.id, crowded: d.crowded, numbers: d.numbers, list: (d.labels || []).map((L) => ({ id: L.id, kind: L.kind, c: L.c, w: L.w, h: L.h, ang: L.ang, th: L.th, text: [L.circle?.text, ...(L.lines || [])].filter(Boolean).join(' '), lines: L.lines, leader: !!L.leader, edited: !!L.edited, stale: !!L.stale, inside: !!L.inside, piece: L.piece || null })) } : null;
});
/** A label's group on the screen: its middle in client pixels. */
const onScreen = (id) => ws((lid) => {
  const g = [...document.querySelectorAll('#dw-paper g[data-kind="plabel"], .dw-paper g[data-kind="plabel"], g[data-kind="plabel"]')].find((x) => x.getAttribute('data-id').endsWith(`~${lid}`));
  if (!g) return null;
  const r = (g.querySelector('rect.hit') || g).getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
}, id);
const overlap = (a, b) => Math.abs(a.c[0] - b.c[0]) * 2 < (a.ang || b.ang ? Math.max(a.w, a.h) + Math.max(b.w, b.h) : a.w + b.w) - 1e-6 && Math.abs(a.c[1] - b.c[1]) * 2 < (a.ang || b.ang ? Math.max(a.w, a.h) + Math.max(b.w, b.h) : a.h + b.h) - 1e-6;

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

  // ── the labels ──
  let L = await labels();
  check(L && L.list.length > 40, `the plan is labelled (${L?.list.length} labels)`);
  const nums = L.list.filter((x) => x.kind === 'num');
  const stored = await ws(() => window.jdcad.drawingWs.sheet.pieceNos || null);
  check(stored && Object.keys(stored).length === Object.keys(L.numbers).length && Object.keys(stored).length > 20, `every piece numbered, kept in the sheet (${stored ? Object.keys(stored).length : 0})`);
  const values = Object.values(stored).sort((a, b) => a - b);
  check(values[0] === 1 && values.every((n, i) => n === i + 1), `numbered 1 to ${values.length}`);
  check(nums.some((x) => /^1( |$)/.test(x.text)), 'piece 1 is on the sheet');
  check(L.list.some((x) => x.kind === 'len' && x.text === '60"'), 'lengths inside the duct (60")');
  check(nums.filter((x) => x.inside).length >= 10, `a straight's number inside the duct beside its length (${nums.filter((x) => x.inside).length})`);
  const sizes = L.list.filter((x) => x.kind === 'size');
  check(sizes.length >= 4 && sizes.every((x) => x.lines.length === 3 && /^T=\d+'-/.test(x.lines[1]) && /^B=\d+'-/.test(x.lines[2])), `each run's size with T= and B= (${sizes.map((x) => x.text).slice(0, 4).join(' | ')})`);
  check(sizes.some((x) => /^16x12 /.test(x.text)), 'the main\'s 16x12');
  check(nums.some((x) => / HEAD$/.test(x.text)), 'the main\'s end cap says HEAD');
  const dev = L.list.filter((x) => x.kind === 'dev');
  check(dev.length >= 4 && dev.some((x) => /CFM$/.test(x.lines[x.lines.length - 1])), `the air devices: type, neck, CFM (${dev.map((x) => x.text).slice(0, 3).join(' | ')})`);
  check(L.list.some((x) => x.kind === 'tag' && /^VAV/.test(x.text)), 'the box\'s tag');
  check(L.crowded === 0, 'every label found a clear spot');
  let clash = 0;
  for (let i = 0; i < L.list.length; i++) for (let j = i + 1; j < L.list.length; j++) if (!L.list[i].ang && !L.list[j].ang && overlap(L.list[i], L.list[j])) clash++;
  check(clash === 0, `no label on another (${clash})`);
  check(Math.abs(nums[0].th - 3 / 32 * 48) < 1e-6, '3/32" letters at 1/4" = 1\'-0"');
  let svg = await ws(() => window.jdcad.drawingWs.paperEl.querySelector('svg')?.outerHTML || '');
  check((svg.match(/data-kind="plabel"/g) || []).length === L.list.length, 'drawn on the sheet');
  await h.shot('flow72-labels');
  // a close look: zoomed in round the main's size
  {
    const z = await onScreen(sizes.find((x) => /^16x12 /.test(x.text)).id);
    await ws(([x, y]) => { const w = window.jdcad.drawingWs, r = w.wrap.getBoundingClientRect(); w.zoomBy(6, x - r.left, y - r.top); }, [z.x, z.y]);
    await wait(600);
    await h.shot('flow72-zoom');
    await ws(() => window.jdcad.drawingWs.fit());
    await wait(400);
  }

  // ── drag a size label ──
  const sz = sizes.find((x) => /^16x12 /.test(x.text));
  let s = await onScreen(sz.id);
  check(!!s, 'the size label is on the screen');
  await page.mouse.move(s.x, s.y);
  await page.mouse.down();
  await page.mouse.move(s.x + 40, s.y + 30, { steps: 6 });
  await page.mouse.up();
  await wait(700);
  let ov = await ws((id) => window.jdcad.drawingWs.sheet.views.find((v) => v.type === 'plan').plabels?.[id] || null, sz.id);
  check(ov && Array.isArray(ov.at), `dragged: kept where it was let go (${JSON.stringify(ov)})`);
  L = await labels();
  const moved = L.list.find((x) => x.id === sz.id);
  check(moved && moved.edited && Math.abs(moved.c[0] - sz.c[0]) > 5, 'it sits there');
  check(await ws(() => window.jdcad.doc.history.undoStack.at(-1).label === 'Move'), 'one Undo step');
  await page.keyboard.press('Control+z');
  await wait(700);
  L = await labels();
  check(!L.list.find((x) => x.id === sz.id).edited, 'Undo puts it back');

  // ── double-click a size: retype it ──
  s = await onScreen(sz.id);
  await page.mouse.dblclick(s.x, s.y);
  await waitModal('LABEL');
  const lab = await inModal(/^LABEL$/, 'return { value: m.querySelector("textarea").value, hint: m.querySelector(".sl-hint").textContent, buttons: [...m.querySelectorAll(".modal-foot button")].map((b) => b.textContent) };');
  check(/^16x12\nT=/.test(lab.value) && /The takeoff says: 16x12/.test(lab.hint) && lab.buttons.includes('Reset to the Takeoff\'s'), `its words to retype (${JSON.stringify(lab).slice(0, 140)})`);
  await h.shot('flow72-label-dialog');
  await inModal(/^LABEL$/, 'const t = m.querySelector("textarea"); t.value = "16x12 EXISTING"; t.dispatchEvent(new Event("input")); return true;');
  await press(/^LABEL$/, 'OK');
  await wait(700);
  L = await labels();
  check(L.list.find((x) => x.id === sz.id)?.text === '16x12 EXISTING', 'it says what was typed');
  s = await onScreen(sz.id);
  await page.mouse.dblclick(s.x, s.y);
  await waitModal('LABEL');
  await press(/^LABEL$/, 'Reset to the Takeoff\'s');
  await wait(700);
  L = await labels();
  check(/^16x12 T=/.test(L.list.find((x) => x.id === sz.id)?.text || ''), 'Reset to the Takeoff\'s puts the takeoff\'s words back');

  // ── double-click a number: give its piece another ──
  const n5 = L.list.find((x) => x.kind === 'num' && /^5( |$)/.test(x.text));
  // as a user would: zoomed in round it first (with the whole sheet showing, a number inside the duct is a pixel beside
  // its length)
  s = await onScreen(n5.id);
  await ws(([x, y]) => { const w = window.jdcad.drawingWs, r = w.wrap.getBoundingClientRect(); w.zoomBy(10, x - r.left, y - r.top); }, [s.x, s.y]);
  await wait(600);
  s = await onScreen(n5.id);
  await page.mouse.dblclick(s.x, s.y);
  await waitModal('PIECE NUMBER');
  await h.shot('flow72-piece-number');
  await inModal(/^PIECE NUMBER$/, 'const i = m.querySelector("input"); i.value = "95"; return true;');
  await press(/^PIECE NUMBER$/, 'OK');
  await wait(700);
  check(await ws((p) => window.jdcad.drawingWs.sheet.pieceNos[p] === 95, n5.piece), 'its piece is 95 on this sheet');
  L = await labels();
  check(L.list.some((x) => x.id === n5.id && /^95/.test(x.text)), 'and its label says 95');
  await ws(() => window.jdcad.drawingWs.fit());
  await wait(400);

  // ── right-click a label: Rotate 90°, Reset Label; Delete hides one ──
  const any = L.list.find((x) => x.kind === 'dev');
  s = await onScreen(any.id);
  await page.mouse.click(s.x, s.y, { button: 'right' });
  await wait(300);
  const menu = await texts('.menu .menu-item');
  check(menu.some((t) => /Rotate 90°/.test(t)) && menu.some((t) => /^Edit/.test(t)) && menu.some((t) => /Delete/.test(t)), `its right-click menu (${menu.join(', ')})`);
  await page.locator('.menu .menu-item', { hasText: 'Rotate 90°' }).first().click();
  await wait(700);
  L = await labels();
  check(L.list.find((x) => x.id === any.id)?.ang === 90, 'turned 90°');
  s = await onScreen(any.id);
  await page.mouse.click(s.x, s.y, { button: 'right' });
  await wait(300);
  await page.locator('.menu .menu-item', { hasText: 'Reset Label' }).first().click();
  await wait(700);
  L = await labels();
  check(!L.list.find((x) => x.id === any.id)?.ang, 'Reset Label: as AlmostCAD placed it');
  s = await onScreen(any.id);
  await page.mouse.click(s.x, s.y);
  await wait(200);
  await page.keyboard.press('Delete');
  await wait(700);
  L = await labels();
  check(!L.list.some((x) => x.id === any.id), 'Delete hides it');
  await run('dw.showLabels');
  await wait(800);
  L = await labels();
  check(L.list.some((x) => x.id === any.id) && (await toast()).some((t) => /1 label shown again/.test(t)), 'Show Hidden Labels brings it back');

  // ── the ribbon's LABELS: Label Style ──
  const grp = await ws(() => { const b = document.querySelector('.tb-big[data-cmd="dw.renumber"]'); return b ? b.closest('.tb-group')?.querySelector('.tb-group-label')?.textContent.trim() : null; });
  check(grp === 'LABELS', `DRAWING > LABELS has Renumber Pieces (${grp})`);
  await run('dw.labelStyle');
  await waitModal('LABEL STYLE');
  const st = await inModal(/^LABEL STYLE$/, 'return { size: m.querySelector("select").selectedOptions[0].textContent, shows: [...m.querySelectorAll(".chk-row span")].map((x) => x.textContent) };');
  check(st.size === '3/32"' && st.shows.length === 8 && st.shows[0] === 'Piece numbers' && st.shows[7] === 'Inside the duct, beside the length, where they fit', `letter height 3/32", what shows, numbers inside (${st.shows.join(', ')})`);
  await h.shot('flow72-label-style');
  await inModal(/^LABEL STYLE$/, 'const s = m.querySelector("select"); s.value = String(1 / 8); const cbs = [...m.querySelectorAll(".chk-row")]; const h = cbs.find((c) => /heights/.test(c.textContent)).querySelector("input"); h.checked = false; cbs.find((c) => /Inside the duct/.test(c.textContent)).querySelector("input").checked = false; return true;');
  await press(/^LABEL STYLE$/, 'OK');
  await wait(900);
  L = await labels();
  check(L.list.filter((x) => x.kind === 'size').every((x) => x.lines.length === 1), 'no heights');
  check(!L.list.some((x) => x.inside) && L.list.filter((x) => x.kind === 'num').length >= nums.length, 'every number beside the duct');
  check(Math.abs(L.list.find((x) => x.kind === 'num').th - 1 / 8 * 48) < 1e-6, '1/8" letters');
  check(await ws(() => window.jdcad.drawingWs.drawing.style.labels?.text === 0.125), 'kept in the drawing\'s style');
  await page.keyboard.press('Control+z');
  await wait(800);

  // ── an edit in TAKEOFF keeps the numbers; a new piece takes the next ──
  const before = await ws(() => ({ ...window.jdcad.drawingWs.sheet.pieceNos }));
  const max = Math.max(...Object.values(before).filter(Number.isFinite));
  const mid = await ws(() => { const W = window.jdcad.drawingWs.engine.planWhole(); return [(W.ext[0] + W.ext[2]) / 2, W.ext[1] + 30]; });
  const dwId = await ws(() => window.jdcad.drawingWs.drawing.id);
  await ws(() => window.jdcad.setWorkspace('takeoff'));
  await wait(400);
  const ed = await call('takeoff', { action: 'edit', op: 'duct', points: [[mid[0] - 60, mid[1]], [mid[0] + 60, mid[1]]], size: '12x8', system: 'SA', value: 120 });
  check(ed.ok, `a new duct drawn in TAKEOFF${ed.ok ? '' : `: ${ed.error}`}`);
  const after = await ws(() => ({ ...window.jdcad.drawingWs.drawing.sheets[0].pieceNos }));
  const keptAll = Object.entries(before).every(([id, n]) => after[id] === undefined || after[id] === n);
  const fresh = Object.entries(after).filter(([id]) => before[id] === undefined).map(([, n]) => n).sort((a, b) => a - b);
  check(keptAll, 'every number stays with its piece');
  check(fresh.length >= 1 && fresh[0] === max + 1, `the new duct's pieces take the next numbers (${fresh.join(', ')} after ${max})`);
  check(await ws(() => { const u = window.jdcad.doc.history.undoStack.at(-1); return !!u; }), 'in the edit\'s own Undo step');
  // its AlmostCAM job carries the sheet's numbers
  const cam = await ws(() => window.jdcad.takeoffWs.jductcamDoc());
  const numbered = cam.items.filter((it) => it.drawing === 'SD-101');
  check(numbered.length >= Object.keys(after).length * 0.8 && numbered.every((it) => /^SD-101-\d+[A-Z]? /.test(it.name)), `Send to AlmostCAM: the pieces by their numbers (${numbered.length} items, ${numbered.slice(0, 3).map((it) => it.name).join(', ')})`);
  check(numbered.some((it) => it.piece === '95'), 'the number typed for a piece goes too');
  await ws((id) => window.jdcad.drawingWs.open(id), dwId);
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing', null, { timeout: 10000 });
  await bgRead();
  await wait(600);

  // ── Renumber Pieces ──
  await run('dw.renumber');
  await waitModal('RENUMBER PIECES');
  const rn = await inModal(/^RENUMBER PIECES$/, 'return [...m.querySelector("select").options].map((o) => o.textContent);');
  check(rn[0].startsWith('This sheet') && rn[1].startsWith('Every sheet'), `this sheet or every sheet (${rn.join(' | ')})`);
  await h.shot('flow72-renumber');
  await press(/^RENUMBER PIECES$/, 'OK');
  await wait(800);
  const re = await ws(() => Object.values(window.jdcad.drawingWs.sheet.pieceNos).sort((a, b) => a - b));
  check(re.every((n, i) => n === i + 1) && !re.includes(95), `1 to ${re.length} again`);

  // ── Edit View: labels off ──
  const vid = await ws(() => window.jdcad.drawingWs.sheet.views.find((v) => v.type === 'plan').id);
  await run('drawing.editItem', { id: vid });
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => /^EDIT VIEW/.test(x.textContent)), null, { timeout: 15000 });
  const evl = await inModal(/^EDIT VIEW/, 'return [...m.querySelectorAll(".drow > label")].map((l) => l.textContent);');
  check(evl.includes('Labels'), 'Edit View has Labels');
  await h.shot('flow72-edit-view');
  await inModal(/^EDIT VIEW/, 'const r = [...m.querySelectorAll(".drow")].find((x) => x.querySelector("label")?.textContent === "Labels"); r.querySelector("input[type=checkbox]").checked = false; return true;');
  await press(/^EDIT VIEW/, 'OK');
  await wait(800);
  L = await labels();
  check(L.list.length === 0, 'off: no labels');
  await page.keyboard.press('Control+z');
  await wait(800);
  L = await labels();
  check(L.list.length > 40, 'Undo: back');

  // ── the DXF ──
  const dl = page.waitForEvent('download', { timeout: 20000 });
  await run('dw.exportDxf');
  const file = await dl;
  const dxf = fs.readFileSync(await file.path(), 'utf8');
  check(dxf.includes('\r\nDUCT-LABELS\r\n') && dxf.split('\r\nDUCT-LABELS\r\n').length - 1 > L.list.length && dxf.includes('\r\nHEAD\r\n'), 'Export Sheet DXF: the labels on DUCT-LABELS');
  svg = await ws(() => window.jdcad.drawingWs.paperEl.querySelector('svg')?.outerHTML || '');
  check(svg.includes('>HEAD<'), 'the sheet says HEAD');
  await h.shot('flow72-end');
  const errs = h.logs.filter((l) => /error/i.test(l) && !/favicon/.test(l));
  check(!errs.length, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  console.error(e);
  check(false, `exception: ${e?.message || e}`);
}
await h.close();
