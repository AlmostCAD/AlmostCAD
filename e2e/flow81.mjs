// Modify drafting, snaps and measure on the sheet, update B4 (0.73.0), as a user on the made-up sample set
// (test/fixtures/jdtakeoff/sample-set.pdf: M-101 read by AlmostTakeoff's engine, its shop drawing made by New Shop
// Drawing), on a blank sheet of it and on its duct plan:
//   - the DRAFT tab's MODIFY, TRIM and MEASURE; the drafting aids at the bottom right (GRID SNAP ORTHO POLAR OSNAP OTRACK DYN)
//     and their F keys; the Drafting Settings
//   - the snap overrides (SM), Tab through the snaps; ORTHO; the grid snap; the duct's own snaps on the plan
//   - Trim (TM) and Extend (EX); Move (MV) picking in the tool; Copy (CO, multiple); Rotate (RO, a typed angle); Mirror
//     (MM) about a drafting line; Scale (RE); Offset (OF); Array (AR); Fillet (FL); Chamfer (CHA); Break at Point (SL);
//     Split with Gap; Join (JO); Explode; Stretch; Lengthen (LEN); Match Properties (MA); Edit Polyline (PE); Overkill;
//     Trim/Extend to Corner (TR); Pin (PN) and Unpin (UP)
//   - grips: an end dragged; Tab picks the line under another; Measure (DI) in paper inches and in real feet on the plan;
//     Linework (LW) hides a background line of the plan; one undo step each; no console errors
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
/** The tool's options window out of the way (the right side, beside the paper the flow works on). */
const parkDialog = () => ws(() => { const p = [...document.querySelectorAll('.fpanel.cmd-dialog')].pop(); if (p) { const r = window.jdcad.drawingWs.wrap.getBoundingClientRect(); p.style.left = `${Math.round(r.right - p.offsetWidth - 8)}px`; p.style.top = `${Math.round(r.top + 40)}px`; p.style.right = 'auto'; p.style.bottom = 'auto'; } return !!p; });
const run = async (id, a) => { await page.evaluate(([i, x]) => { window.jdcad.runCommand(i, x); }, [id, a]); await wait(120); await parkDialog(); };
const settle = async () => { await wait(300); await page.waitForFunction(() => !window.jdcad.drawingWs._refreshing, null, { timeout: 30000 }); await wait(200); };
const drafts = () => ws(() => JSON.parse(JSON.stringify(window.jdcad.drawingWs.sheet.drafts || [])));
const lastStep = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const steps = () => ws(() => window.jdcad.doc.history.undoStack.length);
const toolId = () => ws(() => window.jdcad.drawingWs.tool?.id || null);
const hint = () => ws(() => window.jdcad.ui.hint.textContent || '');
const status = () => ws(() => Object.fromEntries([...document.querySelectorAll('#dw-status .ds-btn')].map((b) => [b.dataset.mode, b.classList.contains('on')])));
const scr = (q) => ws((qq) => window.jdcad.drawingWs.toClient(qq), q);
const pf = (q) => [q[0], -q[1]];
const near = (a, b, t = 0.02) => Math.abs(a - b) <= t;
const nearPt = (p, q, t = 0.02) => !!p && !!q && near(p[0], q[0], t) && near(p[1], q[1], t);
/** Paper points (inches, y down) clicked one after another (the pointer moved there first). */
const clicks = async (pts, { shift = false, gap = 120 } = {}) => {
  for (const q of pts) {
    const s = await scr(q);
    await page.mouse.move(s.x - 4, s.y - 3, { steps: 2 });
    await page.mouse.move(s.x, s.y, { steps: 2 });
    await wait(70);
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.click(s.x, s.y);
    if (shift) await page.keyboard.up('Shift');
    await wait(gap);
  }
};
const hover = async (q) => { const s = await scr(q); await page.mouse.move(s.x - 3, s.y - 2, { steps: 2 }); await page.mouse.move(s.x, s.y, { steps: 2 }); await wait(120); };
const keys = async (s, gap = 70) => { for (const c of s) { await page.keyboard.type(c); await wait(gap); } await wait(250); await parkDialog(); };
/** A key that also starts a longer one (DI and DIV, RE and REC) runs once the moment for the longer one is past. */
const keysAmb = async (s) => { await keys(s); await wait(700); await parkDialog(); };
/** An option of the tool's window: its row's input or select set (by its label). */
const field = (label, value) => ws(([l, v]) => {
  const p = [...document.querySelectorAll('.fpanel.cmd-dialog')].pop();
  const row = [...(p?.querySelectorAll('.drow') || [])].find((r) => r.querySelector(':scope > label')?.textContent === l);
  const el = row?.querySelector('input, select');
  if (!el) return false;
  if (el.type === 'checkbox') { el.checked = !!v; el.dispatchEvent(new Event('change')); } else { el.value = v; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input')); }
  return true;
}, [label, value]);
const segPick = (label) => ws((l) => { const p = [...document.querySelectorAll('.fpanel.cmd-dialog')].pop(); const b = [...(p?.querySelectorAll('.seg button') || [])].find((x) => x.textContent === l); b?.click(); return !!b; }, label);
const esc = async (n = 1) => { for (let i = 0; i < n; i++) { await page.keyboard.press('Escape'); await wait(150); } await settle(); };
/** A drafting line from a to b (paper points), either way round. */
const lineAt = (list, a, b, t = 0.02) => list.find((d) => d.kind === 'line' && ((nearPt(d.a, pf(a), t) && nearPt(d.b, pf(b), t)) || (nearPt(d.a, pf(b), t) && nearPt(d.b, pf(a), t))));
const len2 = (d) => Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]);
/** Draw lines (chain off) between pairs of paper points. */
const drawLines = async (pairs) => {
  await run('dw.dl.line'); await wait(300);
  await field('Chain', false);
  for (const [a, b] of pairs) await clicks([a, b]);
  await esc(2);
};
/** Pick drafting by clicks outside any tool (the first alone, the rest added with Shift). */
const pick = async (pts) => {
  await esc();
  for (let i = 0; i < pts.length; i++) await clicks([pts[i]], { shift: i > 0 });
  await settle();
};

try {
  // ── the sample set's shop drawing, and a blank sheet of it ──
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
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'NEW SHOP DRAWING'), null, { timeout: 15000 });
  await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'NEW SHOP DRAWING'); [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === 'OK')?.click(); });
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.drawing?.shop, null, { timeout: 30000 });
  await page.waitForFunction(() => { const w = window.jdcad.drawingWs; return w.sheet && [...(w.viewData?.values() || [])].every((d) => !d?.bgPending); }, null, { timeout: 60000 });
  await settle();
  await run('dw.newSheet');
  await settle();
  // the paper's top left 16" x 11" filling the sheet's area, clear of the browser
  await ws(() => { const w = window.jdcad.drawingWs; const r = w.wrap.getBoundingClientRect(); w.zoom = Math.min((r.width - 720) / (16 * 96), (r.height - 90) / (11 * 96)); w.pan = [320, 20]; w.applyTransform(); w.renderOverlay(); });
  await wait(300);

  // ── the DRAFT tab's MODIFY and MEASURE, the drafting aids ──
  await page.locator('.tb-tab', { hasText: 'DRAFT' }).first().click();
  await wait(300);
  const groups = await ws(() => [...document.querySelectorAll('.tb-group')].filter((g) => g.offsetParent).map((g) => g.dataset.group));
  check(groups.includes('MODIFY') && groups.includes('TRIM') && groups.includes('MEASURE'), `the DRAFT tab has MODIFY, TRIM and MEASURE (${groups.join(', ')})`);
  const cmds = await ws(() => [...window.jdcad.cmds.keys()].filter((k) => k.startsWith('dw.dm.')));
  check(cmds.length >= 35, `the drafting's modify and measure tools are commands (${cmds.length})`);
  let st = await status();
  check(Object.keys(st).join(' ') === 'grid gsnap ortho polar osnap otrack dyn' && st.osnap && st.otrack && st.dyn && !st.ortho && !st.polar && !st.grid,
    `the drafting aids at the bottom right, object snaps, tracking and dynamic input on (${JSON.stringify(st)})`);
  await page.keyboard.press('F8'); await wait(200);
  st = await status();
  check(st.ortho && !st.polar, 'F8: ORTHO on');
  await page.keyboard.press('F10'); await wait(200);
  st = await status();
  check(st.polar && !st.ortho, 'F10: POLAR on and ORTHO off (one or the other)');
  await page.keyboard.press('F10'); await wait(200);
  await page.keyboard.press('F7'); await wait(250);
  check(await ws(() => !!document.querySelector('.dw-overlay pattern#dw-grid')), 'F7: the grid shows');
  await page.keyboard.press('F7'); await wait(200);
  check(await ws(() => !document.querySelector('.dw-overlay pattern#dw-grid')), 'F7 again: it goes');
  await run('dw.draftSettings');
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'DRAFTING SETTINGS'), null, { timeout: 10000 });
  const snapsListed = await ws(() => [...document.querySelectorAll('.ds-snaps .ds-snap')].map((l) => l.textContent));
  check(snapsListed.length === 12 && snapsListed.some((t) => /Perpendicular/.test(t)) && snapsListed.some((t) => /Apparent Intersection/.test(t)), `Drafting Settings: the twelve object snaps (${snapsListed.length})`);
  await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'DRAFTING SETTINGS'); [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === 'Cancel')?.click(); });
  await wait(200);

  // ── lines to work on (paper inches, y down) ──
  const A = [[2, 2], [8, 2]], B = [[5, 1], [5, 5]], C = [[2, 4], [6, 6.5]];
  await drawLines([A, B, C]);
  let L = await drafts();
  check(!!lineAt(L, ...A) && !!lineAt(L, ...B) && !!lineAt(L, ...C), `three lines drawn (${L.length})`);

  // ── snaps: SM for the next click, Tab to the next snap ──
  await run('dw.dl.line'); await wait(300);
  await field('Chain', false);
  await hover([4.1, 5.35]);
  await keys('sm');
  check(/Midpoint only/.test(await hint()), `SM: the hint says the next click snaps to midpoints only (${(await hint()).slice(0, 90)})`);
  await clicks([[4.1, 5.35]]);
  const ctx0 = await ws(() => { const c = window.jdcad.drawingWs.tool?.ctx; return c ? { pts: c.pts, only: c.only } : null; });
  check(ctx0 && nearPt(ctx0.pts[0], pf([4, 5.25]), 0.01) && !ctx0.only, `SM: the line starts at the slanted line's middle, and the override goes after the click (${JSON.stringify(ctx0)})`);
  await esc(2);
  await run('dw.dl.line'); await wait(300);
  await hover([5.03, 1.04]);
  const s1 = await ws(() => { const c = window.jdcad.drawingWs.tool?.ctx; return c ? { kind: c.snap?.kind, n: c.snapList.length } : null; });
  await page.keyboard.press('Tab'); await wait(200);
  const s2 = await ws(() => { const c = window.jdcad.drawingWs.tool?.ctx; return c ? { kind: c.snap?.kind, n: c.snapList.length } : null; });
  check(s1?.kind === 'end' && s1.n >= 2 && s2?.kind && s2.kind !== 'end', `Tab steps to the next snap under the pointer (${s1?.kind} -> ${s2?.kind} of ${s1?.n})`);
  check(await ws(() => /Endpoint|Nearest|Perpendicular|Intersection/.test(document.querySelector('.dw-overlay').innerHTML)), 'the snap\'s name shows beside its mark');
  await esc(2);
  // ORTHO: a line drawn at a slant comes out straight
  await page.keyboard.press('F8'); await wait(150);
  await run('dw.dl.line'); await wait(300);
  await field('Chain', false);
  await clicks([[9, 8], [12, 8.6]]);
  await esc(2);
  await page.keyboard.press('F8'); await wait(150);
  L = await drafts();
  check(!!lineAt(L, [9, 8], [12, 8]), 'ORTHO (F8): a slanted click makes a straight line');
  // the grid snap: points land on the grid (1/4" on the paper)
  await page.keyboard.press('F9'); await wait(150);
  await run('dw.dl.line'); await wait(300);
  await field('Chain', false);
  await clicks([[9.07, 9.13], [12.12, 9.9]]);
  await esc(2);
  await page.keyboard.press('F9'); await wait(150);
  L = await drafts();
  check(!!lineAt(L, [9, 9.25], [12, 10], 0.001) || !!lineAt(L, [9, 9], [12, 10], 0.001), 'SNAP (F9): the clicks land on the grid');

  // ── Trim (TM) and Extend (EX) ──
  await esc();
  let n0 = await steps();
  await keys('tm');
  check(await toolId() === 'dw.dm.trim', `TM starts Trim (the DRAFT tab up) (${await toolId()})`);
  await clicks([[7, 2]]);
  await settle();
  L = await drafts();
  check(!!lineAt(L, [2, 2], [5, 2]) && !lineAt(L, ...A), 'Trim: the part of the line past the crossing is cut away');
  check(await lastStep() === 'Trim' && (await steps()) === n0 + 1, 'one undo step');
  await esc(2);
  await drawLines([[[6, 3], [6.5, 3]]]);
  await keys('ex');
  await clicks([[6.05, 3]]);
  await settle();
  L = await drafts();
  check(!!lineAt(L, [5, 3], [6.5, 3]), 'Extend (EX): the line runs on to the line it meets');
  await esc(2);

  // ── Move (MV): picked in the tool, Enter, two points ──
  await keys('mv');
  check(await toolId() === 'dw.dm.move' && /pick the drafting/.test(await hint()), 'MV with nothing picked: Move asks for the drafting');
  await clicks([[4, 5.25]]);
  await page.keyboard.press('Enter'); await wait(200);
  await clicks([[2, 4], [3, 4]]);
  await settle();
  L = await drafts();
  check(!!lineAt(L, [3, 4], [7, 6.5]) && !lineAt(L, ...C), 'Move: the line moves from its end to the point clicked');

  // ── Copy (CO), more than one ──
  await pick([[5, 5.25]]);
  const before = (await drafts()).length;
  await keys('co');
  await clicks([[3, 4], [3, 7], [3, 8]]);
  await esc(2);
  L = await drafts();
  check(L.length === before + 2 && !!lineAt(L, [3, 7], [7, 9.5]) && !!lineAt(L, [3, 8], [7, 10.5]), `Copy: two copies, one at each click (${L.length - before})`);

  // ── Rotate (RO) by a typed angle ──
  await pick([[6.2, 3]]);
  await keys('ro');
  await keys('90');
  await page.keyboard.press('Enter');
  await settle();
  L = await drafts();
  check(!!lineAt(L, [5.75, 2.25], [5.75, 3.75]), 'Rotate: 90 typed turns the line about its middle');

  // ── Mirror (MM) about a drafting line ──
  await pick([[6, 8.875]]);
  await keys('mm');
  await clicks([[5, 4.5]]);
  await settle();
  L = await drafts();
  check(!!lineAt(L, [7, 7], [3, 9.5]) && !!lineAt(L, [3, 7], [7, 9.5]), 'Mirror: a mirrored copy about the line clicked (the original kept)');

  // ── Scale (RE) ──
  await pick([[5.75, 3]]);
  await keysAmb('re');
  await field('Scale', '2');
  await clicks([[5.75, 2.25]]);
  await settle();
  L = await drafts();
  check(!!lineAt(L, [5.75, 2.25], [5.75, 5.25]), 'Scale: twice as long from the base point');

  // ── Offset (OF) ──
  await esc();
  await keys('of');
  await field('Offset', '1/2"');
  await clicks([[3.5, 1.9]]);
  await settle();
  L = await drafts();
  check(!!lineAt(L, [2, 1.5], [5, 1.5]), 'Offset: a copy 1/2" off the line, on the pointer\'s side');
  await esc(2);

  // ── Array (AR), rectangular ──
  await pick([[2.5, 1.5]]);
  const before2 = (await drafts()).length;
  await keys('ar');
  await field('Rows', '1'); await field('Columns', '3'); await field('Column Spacing', '1/4"');
  await wait(200);
  await page.keyboard.press('Enter');
  await settle();
  L = await drafts();
  check(L.length === before2 + 2 && !!lineAt(L, [2.25, 1.5], [5.25, 1.5]) && !!lineAt(L, [2.5, 1.5], [5.5, 1.5]), `Array: two more in a row 1/4" apart (${L.length - before2})`);

  // ── Fillet (FL) and Chamfer (CHA) ──
  await drawLines([[[10, 1], [14, 1]], [[10, 1.5], [10, 4]], [[11, 5], [14, 5]], [[11, 5.5], [11, 7]]]);
  await keys('fl');
  await field('Radius', '1/2"');
  await clicks([[12, 1], [10, 3]]);
  await settle();
  L = await drafts();
  const arc = L.find((d) => d.kind === 'arc' && near(d.r, 0.5, 0.01));
  check(!!arc && !!lineAt(L, [10.5, 1], [14, 1], 0.03) && !!lineAt(L, [10, 1.5], [10, 4], 0.03), 'Fillet: an arc of the radius between the two lines, the lines cut back to it');
  await esc(2);
  await keys('cha');
  await field('Distance 1', '1/2"'); await field('Distance 2', '1/2"');
  await clicks([[13, 5], [11, 6.5]]);
  await settle();
  L = await drafts();
  check(!!lineAt(L, [11.5, 5], [11, 5.5], 0.03), 'Chamfer: the corner cut off 1/2" back each way');
  await esc(2);

  // ── Break at Point (SL), Join (JO), Split with Gap ──
  await drawLines([[[8.5, 10.6], [11.5, 10.6]]]);
  await keys('sl');
  check(await toolId() === 'dw.dm.breakAt', `SL on the DRAFT tab: Break at Point (${await toolId()})`);
  await clicks([[10, 10.6]]);
  await settle();
  L = await drafts();
  check(!!lineAt(L, [8.5, 10.6], [10, 10.6]) && !!lineAt(L, [10, 10.6], [11.5, 10.6]), 'Break at Point: two lines meeting at the click');
  await esc(2);
  await pick([[9, 10.6], [11, 10.6]]);
  await keys('jo');
  await settle();
  L = await drafts();
  check(!!lineAt(L, [8.5, 10.6], [11.5, 10.6]), 'Join: the two pieces one line again');
  await run('dw.dm.splitGap'); await wait(300);
  await field('Joint Gap', '1/2"');
  await clicks([[10, 10.6]]);
  await settle();
  L = await drafts();
  check(!!lineAt(L, [8.5, 10.6], [9.75, 10.6]) && !!lineAt(L, [10.25, 10.6], [11.5, 10.6]), 'Split with Gap: a 1/2" gap round the click');
  await esc(2);

  // ── Explode: a rectangle into four lines ──
  await run('dw.dl.rect'); await wait(300);
  await clicks([[8, 4], [9, 5]]);
  await esc(2);
  await pick([[8.5, 4]]);
  await run('dw.dm.explode');
  await settle();
  L = await drafts();
  check(!!lineAt(L, [8, 4], [9, 4]) && !!lineAt(L, [9, 4], [9, 5]) && !L.some((d) => d.kind === 'pline' && d.pts.some((p) => nearPt(p, pf([8, 4])))), 'Explode: the rectangle is four lines');

  // ── Stretch: a window over one end ──
  await esc();
  await drawLines([[[12, 9], [14, 9]]]);
  await run('dw.dm.stretch'); await wait(300);
  await clicks([[14.5, 8.5], [13.5, 9.5], [14, 9], [15, 9]]);
  await settle();
  L = await drafts();
  check(!!lineAt(L, [12, 9], [15, 9]), 'Stretch: the end inside the window moves, the line stretches');

  // ── Lengthen (LEN) by a delta ──
  await esc();
  await keys('len');
  await field('Delta', '1/2"');
  await clicks([[14.9, 9]]);
  await settle();
  L = await drafts();
  check(!!lineAt(L, [12, 9], [15.5, 9]), 'Lengthen: 1/2" more at the end clicked');
  await esc(2);

  // ── Match Properties (MA) ──
  await pick([[12.5, 9]]);
  await ws(() => window.jdcad.drawingWs.edit('Line Style', (dw, sh) => { const id = [...window.jdcad.drawingWs.sel][0]; const d = sh.drafts.find((x) => x.id === id); d.style = 'wide'; d.color = '#d00000'; }, { recompute: false }));
  await settle();
  await esc();
  await keys('ma');
  await clicks([[12.5, 9], [4, 1.5]]);
  await settle();
  L = await drafts();
  const target = lineAt(L, [2, 1.5], [5, 1.5]);
  check(target?.style === 'wide' && target?.color === '#d00000', `Match Properties: the line takes the other's style and color (${target?.style} ${target?.color})`);
  await esc(2);

  // ── Edit Polyline (PE): a point added ──
  await run('dw.dl.pline'); await wait(300);
  await clicks([[8, 7], [9, 7], [9, 8]]);
  await page.keyboard.press('Enter');
  await settle();
  await esc();
  await keys('pe');
  await clicks([[8.5, 7]]);
  await settle();
  await clicks([[8.5, 7]]);
  await settle();
  L = await drafts();
  const pl = L.find((d) => d.kind === 'pline' && d.pts.some((p) => nearPt(p, pf([9, 8]))));
  check(pl?.pts.length === 4 && pl.pts.some((p) => nearPt(p, pf([8.5, 7]))), `Edit Polyline: a point added on the side clicked (${pl?.pts.length})`);
  await esc(2);

  // ── Trim/Extend to Corner (TR) ──
  await drawLines([[[12, 3], [13.5, 3]], [[14, 2.2], [14, 2.7]]]);
  await keys('tr');
  check(await toolId() === 'dw.dm.corner', `TR on the DRAFT tab: the drafting's Trim/Extend to Corner (${await toolId()})`);
  await clicks([[12.5, 3], [14, 2.4]]);
  await settle();
  L = await drafts();
  check(!!lineAt(L, [12, 3], [14, 3]) && !!lineAt(L, [14, 2.2], [14, 3]), 'Trim/Extend to Corner: both run to their corner');
  await esc(2);

  // ── Overkill: a line drawn twice ──
  await drawLines([[[12, 7.8], [15, 7.8]], [[12, 7.8], [15, 7.8]]]);
  const twice = (await drafts()).filter((d) => lineAt([d], [12, 7.8], [15, 7.8])).length;
  // Tab: the one under the other
  await esc();
  await hover([13.5, 7.8]);
  await page.keyboard.press('Tab'); await wait(200);
  check(/Tab: 2 of 2/.test(await hint()), `Tab over two lines: the second one lights (${(await hint()).slice(0, 60)})`);
  await clicks([[13.5, 7.8]]);
  await settle();
  check(await ws(() => window.jdcad.drawingWs.sel.size === 1), 'a click picks the one Tab lit');
  await esc();
  await run('dw.dm.overkill');
  await settle();
  L = await drafts();
  check(twice === 2 && L.filter((d) => lineAt([d], [12, 7.8], [15, 7.8])).length === 1, 'Overkill: the doubled line taken out');

  // ── grips: an end dragged ──
  await pick([[13, 1]]);
  const grips = await ws(() => (document.querySelector('.dw-overlay')?.innerHTML.match(/<rect /g) || []).length);
  check(grips >= 3, `the line picked shows its grips (${grips})`);
  n0 = await steps();
  const g0 = await scr([14, 1]), g1 = await scr([15, 1.5]);
  await page.mouse.move(g0.x, g0.y, { steps: 2 }); await wait(150);
  await page.mouse.down(); await page.mouse.move((g0.x + g1.x) / 2, (g0.y + g1.y) / 2, { steps: 4 }); await page.mouse.move(g1.x, g1.y, { steps: 4 }); await wait(100); await page.mouse.up();
  await settle();
  L = await drafts();
  check(!!lineAt(L, [10.5, 1], [15, 1.5], 0.03) && (await steps()) === n0 + 1, 'a grip dragged moves that end, one undo step');
  await page.keyboard.press('Control+z');
  await settle();
  L = await drafts();
  check(!!lineAt(L, [10.5, 1], [14, 1], 0.03), 'Ctrl+Z puts it back');

  // ── Pin (PN) and Unpin (UP) ──
  await pick([[12, 1]]);
  await keys('pn');
  await settle();
  check((await drafts()).some((d) => d.pinned), 'PN pins the drafting picked');
  await keys('mv');
  check(/pick the drafting/.test(await hint()), 'Move leaves the pinned drafting out');
  await esc(2);
  await pick([[12, 1]]);
  await keys('up');
  await settle();
  check(!(await drafts()).some((d) => d.pinned), 'UP unpins it');

  // ── Measure (DI) on the paper ──
  await esc();
  await keysAmb('di');
  check(await toolId() === 'dw.dm.measure', `DI starts Measure (${await toolId()})`);
  await page.keyboard.press('F3'); await wait(100);
  await clicks([[2, 10.6], [6, 10.6]]);
  const res = await ws(() => document.querySelector('.dm-result')?.textContent || '');
  check(/4"/.test(res) && /on the paper/i.test(res), `Measure on the bare paper: 4" (paper inches) (${res.slice(0, 60)})`);
  check(/Right 4"/.test(res), `Measure says which way: right 4" (${res.slice(0, 80)})`);
  const pickInside = () => ws(() => { const p = [...document.querySelectorAll('.fpanel.cmd-dialog')].pop(); const r = [...(p?.querySelectorAll('.drow') || [])].find((x) => x.querySelector(':scope > label')?.textContent === 'Pick Inside'); return r ? !!r.offsetParent : null; });
  const piDist = await pickInside();
  await field('Measure', 'area'); await wait(150);
  const piArea = await pickInside();
  await field('Measure', 'dist'); await wait(150);
  check(piDist === false && piArea === true, `Pick Inside shows for Area only (distance ${piDist}, area ${piArea})`);
  await page.keyboard.press('F3'); await wait(100);
  await esc(2);

  // ── on the duct plan: the duct's snaps, Measure in real feet, Linework ──
  await ws(() => window.jdcad.drawingWs.setSheet(0));
  await settle();
  await ws(() => window.jdcad.drawingWs.fit());
  await wait(300);
  const plan = await ws(() => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.type === 'plan'); return v ? { id: v.id, s: w.xfs.get(v.id).s } : null; });
  check(!!plan, 'the shop drawing has its duct plan');
  const ductPts = await ws(() => (window.jdcad.drawingWs.snaps.scene.pts || []).filter((p) => p.src === 'duct').length);
  check(ductPts > 0, `the duct's own snaps are on the plan: its center lines' ends, middles, air devices (${ductPts})`);
  // a point inside the plan, and one an inch to the right
  const spot = await ws(() => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.type === 'plan'); const d = w.viewData.get(v.id), X = w.xfs.get(v.id), b = d.bbox; const p = X.P([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]); return p; });
  await run('dw.dm.measure'); await wait(300);
  await page.keyboard.press('F3'); await wait(100);
  await clicks([spot, [spot[0] + 1, spot[1]]]);
  const res2 = await ws(() => document.querySelector('.dm-result')?.textContent || '');
  const feet = 1 / plan.s / 12;
  check(new RegExp(`${Math.round(feet)}'-0"`).test(res2) && !/paper/i.test(res2), `Measure on the duct plan reads real feet: an inch of paper is ${Math.round(feet)}' (${res2.slice(0, 50)})`);
  await page.keyboard.press('F3'); await wait(100);
  await esc(2);
  // a length typed for drafting on a view is real: 2' on the plan moves it 2', not 2' of paper
  {
    await page.locator('.tb-tab', { hasText: 'DRAFT' }).first().click(); await wait(200);
    await page.keyboard.press('F3'); await wait(100);
    const on = [spot[0], spot[1] + 0.2];
    const n0 = (await drafts()).length;
    await drawLines([[[spot[0] - 0.4, spot[1] + 0.2], [spot[0] + 0.4, spot[1] + 0.2]]]);
    const mine = (await drafts()).slice(n0).find((d) => d.kind === 'line');
    check(!!mine && mine.view === plan.id, `a drafting line drawn on the plan is on its view (${mine?.view})`);
    if (mine) {
      await esc(2);
      await keys('mv');
      await clicks([on]);
      await page.keyboard.press('Enter'); await wait(200);
      await clicks([on]);
      await keys("2'<0");
      await page.keyboard.press('Enter');
      await settle();
      const moved = (await drafts()).find((d) => d.id === mine.id);
      const dx = moved ? moved.a[0] - mine.a[0] : NaN, dy = moved ? moved.a[1] - mine.a[1] : NaN;
      check(near(Math.hypot(dx, dy), 24, 0.05) && near(dy, 0, 0.05), `Move on the plan: 2'<0 typed moves the drafting 2' real (${dx.toFixed(2)}", ${dy.toFixed(2)}")`);
    }
    await page.keyboard.press('F3'); await wait(100);
    await esc(2);
  }
  // Linework: a background line hidden on this sheet
  const back = await ws(() => { const w = window.jdcad.drawingWs; const l = (w.snaps.lines || []).find((x) => x.kind === 'back' && Math.hypot(x.qb[0] - x.qa[0], x.qb[1] - x.qa[1]) > 0.3); return l ? { q: [(l.qa[0] + l.qb[0]) / 2, (l.qa[1] + l.qb[1]) / 2], pi: l.pi, view: l.view } : null; });
  if (back) {
    await page.locator('.tb-tab', { hasText: 'DRAFT' }).first().click(); await wait(200);
    await keys('lw');
    await field('Line Style', 'none');
    await ws(() => window.jdcad.drawingWs.zoomBy(3, 600, 400));
    await wait(200);
    await clicks([back.q]);
    await settle();
    const lw = await ws((vid) => window.jdcad.drawingWs.sheet.views.find((v) => v.id === vid)?.linework || null, back.view);
    check(lw && Object.values(lw.back || {}).includes('none'), `Linework <Invisible lines>: the background line is hidden on this sheet (${JSON.stringify(lw).slice(0, 80)})`);
    await esc(2);
  } else check(false, 'the plan has a background line for Linework');

  const errs = h.logs.filter((l) => !/favicon|DevTools|WebGL|GPU stall|Download the React/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow81 threw: ${e.stack || e}`);
}
await h.close();
