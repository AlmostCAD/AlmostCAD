// Label leaders and lining up, update D3 (0.79.0, item D of the shop drawing roadmap: labels get leader grips, a
// leader on or off, and lining up several at once), as a user on the made-up sample set (test/fixtures/jdtakeoff/
// sample-set.pdf: M-101 read by AlmostTakeoff's engine, its shop drawing made by New Shop Drawing):
//   - a duct label's right-click: Leader On / Off / Auto, Attached End / Free End (checks); the commands in LABELS's menu
//   - a picked label's leader grips: its end dragged (a free end there), its middle dragged (a bend); Remove Bend
//   - a note's Add Leader and its end grip
//   - DRAWING > ALIGN: Align Left and Top, Distribute Horizontally of three labels; the right-click's Align submenu;
//     Align Along a Line (MLA); each one undo step; no console errors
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
const run = async (id, a) => { await page.evaluate(([i, x]) => { window.jdcad.runCommand(i, x); }, [id, a]); await wait(200); };
const settle = async () => { await wait(300); await page.waitForFunction(() => !window.jdcad.drawingWs._refreshing, null, { timeout: 30000 }); await wait(250); };
const lastStep = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const tool = () => ws(() => window.jdcad.drawingWs.tool?.id || null);
const toasts = () => ws(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent));
const keys = async (s) => { for (const c of s) { await page.keyboard.type(c); await wait(60); } };
const VIEW = () => ws(() => window.jdcad.drawingWs.sheet.views.find((x) => x.type === 'plan').id);
/** The built sheet's paper label (paper inches, y down). */
const paper = (id) => ws((i) => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'); const e = w.model.views.find((x) => x.id === v.id); const L = (e?.plabels || []).find((x) => x.id === i); return L ? JSON.parse(JSON.stringify(L)) : null; }, id);
const over = (id) => ws((i) => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'); return JSON.parse(JSON.stringify(v.plabels?.[i] || null)); }, id);
const pick = (ids) => ws((list) => { window.jdcad.drawingWs.selectIds(list); }, ids);
const client = (q) => ws((qq) => window.jdcad.drawingWs.toClient(qq), q);
const menuLabels = () => ws(() => [...document.querySelectorAll('.menu .menu-item')].map((r) => ({ t: r.textContent.trim(), on: r.classList.contains('checked') })));
const clickMenu = (label) => ws((l) => { const r = [...document.querySelectorAll('.menu .menu-item')].find((x) => x.textContent.trim() === l); r?.dispatchEvent(new MouseEvent('click', { bubbles: true })); return !!r; }, label);
const closeMenus = () => page.keyboard.press('Escape');

try {
  // ── the sample set's shop drawing ──
  await run('takeoff.open');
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
  await ws(() => window.jdcad.setTab('drawing'));
  await wait(300);

  // ── where the tools are ──
  const grp = await ws(() => { const g = [...document.querySelectorAll('.tb-group')].find((x) => x.dataset.group === 'ALIGN' && x.offsetParent); return g ? [...g.querySelectorAll('[data-cmd]')].map((b) => b.dataset.cmd) : null; });
  check(!!grp && ['dw.alignLeft', 'dw.alignTop', 'dw.distributeH'].every((c) => grp.includes(c)), `DRAWING > ALIGN: Align Left, Align Top, Distribute Horizontally (${grp})`);
  // the DRAWING tab's ribbon still fits the window with ALIGN on it (no scrolling to reach a group)
  const fit = await ws(() => { const p = document.querySelector('.tb-panels'); return p ? [p.scrollWidth, p.clientWidth] : null; });
  check(!!fit && fit[0] <= fit[1] + 1, `the DRAWING tab's ribbon fits (${fit})`);
  if (process.env.SHOTS) await h.shot('flow87-ribbon');
  check(await ws(() => ['dw.alignCenter', 'dw.alignRight', 'dw.alignMiddle', 'dw.alignBottom', 'dw.distributeV', 'dw.alignAlong', 'dw.labelLeaderOn', 'dw.labelLeaderOff', 'dw.labelLeaderAuto', 'dw.labelFreeEnd', 'dw.labelAttachedEnd', 'dw.labelRemoveBend'].every((c) => window.jdcad.cmds.get(c))), 'the other aligns and the leader commands are there');

  // three level piece numbers on the plan, each its own piece, inside the sheet's window once zoomed
  const nums = await ws(() => {
    const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), e = w.model.views.find((x) => x.id === v.id);
    return (e?.plabels || []).filter((L) => L.id.startsWith('n:') && Math.abs(L.ang || 0) < 1e-6).map((L) => ({ id: L.id, x: L.x, y: L.y, leader: !!L.leader }));
  });
  check(nums.length >= 3, `three level piece numbers at least (${nums.length})`);
  // the three nearest each other, the view zoomed round them
  nums.sort((a, b) => a.x - b.x);
  let three = nums.slice(0, 3), best = Infinity;
  for (let i = 0; i + 2 < nums.length; i++) { const s = nums.slice(i, i + 3), span = Math.hypot(s[2].x - s[0].x, Math.max(...s.map((q) => q.y)) - Math.min(...s.map((q) => q.y))); if (span < best) { best = span; three = s; } }
  const vid = await VIEW();
  const ids3 = three.map((t) => `pl~${vid}~${t.id}`);
  await ws((pts) => { const w = window.jdcad.drawingWs; const c = [(pts[0].x + pts[2].x) / 2, (pts[0].y + pts[2].y) / 2]; w.zoomToPaper(c, Math.max(1.5, Math.abs(pts[2].x - pts[0].x) * 2.2)); }, three);
  await settle();

  // ── a label's leader: on, off, auto ──
  const L1 = three[0].id, id1 = ids3[0];
  await pick([id1]);
  await run('dw.labelLeaderOn');
  await settle();
  check((await over(L1))?.ldr === 'on' && !!(await paper(L1))?.leader && (await lastStep()) === 'Leader On', `Leader On: it has one (${await lastStep()})`);
  await run('dw.labelLeaderOff');
  await settle();
  check((await over(L1))?.ldr === 'off' && !(await paper(L1))?.leader, 'Leader Off: none');
  // the right-click: the checks say which
  const P1 = await paper(L1);
  const c1 = await client([P1.x, P1.y]);
  await page.mouse.click(c1.x, c1.y, { button: 'right' });
  await wait(300);
  const items = await menuLabels();
  check(['Leader Auto', 'Leader On', 'Leader Off', 'Attached End', 'Free End'].every((t) => items.some((i) => i.t === t)), `its right-click: Leader Auto / On / Off, Attached End / Free End (${items.map((i) => i.t).join(', ')})`);
  check(items.find((i) => i.t === 'Leader Off')?.on && !items.find((i) => i.t === 'Leader On')?.on, 'Leader Off checked');
  await clickMenu('Leader On');
  await settle();
  check((await over(L1))?.ldr === 'on', 'Leader On from the right-click');

  // ── its grips: the end dragged (a free end), the middle dragged (a bend) ──
  await pick([id1]);
  await settle();
  let P = await paper(L1);
  const end0 = [P.leader[2], P.leader[3]];
  const ce = await client(end0);
  await page.mouse.move(ce.x, ce.y, { steps: 2 });
  await wait(200);
  check(await ws(() => !!window.jdcad.drawingWs.annoGripHover), 'the end grip lights under the pointer');
  if (process.env.SHOTS) await h.shot('flow87-grips');
  await page.mouse.down();
  await page.mouse.move(ce.x + 30, ce.y + 25, { steps: 5 });
  await page.mouse.up();
  await settle();
  P = await paper(L1);
  const o1 = await over(L1);
  check(Array.isArray(o1?.end) && P.free === true && (await lastStep()) === 'Grip: Leader end', `its end dragged: free, where it was let go (${await lastStep()})`);
  const want = await ws(([x, y]) => window.jdcad.drawingWs.paperAt({ clientX: x, clientY: y }), [ce.x + 30, ce.y + 25]);
  check(Math.hypot(P.leader[2] - want[0], P.leader[3] - want[1]) < 0.02, `the leader ends there (${P.leader.slice(2).map((v) => v.toFixed(3))} vs ${want.map((v) => v.toFixed(3))})`);
  check(Math.hypot(P.x - three[0].x, P.y - three[0].y) < 0.02, 'the label did not move');
  // the bend: the hollow grip in the leader's middle
  const mid = [(P.leader[0] + P.leader[2]) / 2, (P.leader[1] + P.leader[3]) / 2];
  const cm = await client(mid);
  await page.mouse.move(cm.x, cm.y, { steps: 2 });
  await wait(150);
  await page.mouse.down();
  await page.mouse.move(cm.x - 25, cm.y + 10, { steps: 5 });
  await page.mouse.up();
  await settle();
  P = await paper(L1);
  check(Array.isArray((await over(L1))?.elbow) && Array.isArray(P.elbow) && (await lastStep()) === 'Grip: Leader bend', `its middle dragged: a bend in the leader (${await lastStep()})`);
  if (process.env.SHOTS) await h.shot('flow87-bend');
  await run('dw.labelRemoveBend');
  await settle();
  check(!(await over(L1))?.elbow && !(await paper(L1))?.elbow, 'Remove Bend: straight again');
  await run('dw.labelAttachedEnd');
  await settle();
  check(!(await over(L1))?.end && (await paper(L1))?.free === false, 'Attached End: back on what it names');

  // ── a note's leader: Add Leader, its end grip ──
  const noteId = await ws((at) => { const w = window.jdcad.drawingWs; const id = `n${Date.now().toString(36)}`; return w.edit('Text', (d, s) => { s.notes.push({ id, text: 'SEE NOTE 4', at: [at[0], at[1]], size: 0.125 }); }, { recompute: false }).then(() => id); }, [three[2].x + 0.6, three[2].y - 0.6]);
  await settle();
  const nm = await ws((i) => window.jdcad.drawingWs.model.notes.find((x) => x.id === i), noteId);
  const cn = await client([nm.x + 0.1, nm.y - 0.04]);
  await page.mouse.click(cn.x, cn.y, { button: 'right' });
  await wait(300);
  check((await menuLabels()).some((i) => i.t === 'Add Leader'), 'a note\'s right-click: Add Leader');
  await clickMenu('Add Leader');
  await settle();
  const nl = await ws((i) => JSON.parse(JSON.stringify(window.jdcad.drawingWs.sheet.notes.find((x) => x.id === i))), noteId);
  check(Array.isArray(nl.leader) && (await lastStep()) === 'Add Leader', `it has a leader (${JSON.stringify(nl.leader)})`);
  await pick([noteId]);
  await settle();
  const nl2 = await ws((i) => window.jdcad.drawingWs.model.notes.find((x) => x.id === i).leader, noteId);
  const cl = await client(nl2);
  await page.mouse.move(cl.x, cl.y, { steps: 2 });
  await wait(150);
  await page.mouse.down();
  await page.mouse.move(cl.x - 20, cl.y + 20, { steps: 4 });
  await page.mouse.up();
  await settle();
  const nl3 = await ws((i) => window.jdcad.drawingWs.model.notes.find((x) => x.id === i).leader, noteId);
  const want2 = await ws(([x, y]) => window.jdcad.drawingWs.paperAt({ clientX: x, clientY: y }), [cl.x - 20, cl.y + 20]);
  check(Math.hypot(nl3[0] - want2[0], nl3[1] - want2[1]) < 0.02 && (await lastStep()) === 'Grip: Leader end', 'its end grip dragged: it points there');

  // ── Align Left, Align Top, Distribute Horizontally of the three numbers ──
  const box = async (lid) => { const q = await paper(lid); return [q.x - q.w / 2, q.y - q.h / 2, q.x + q.w / 2, q.y + q.h / 2]; };
  await pick(ids3);
  const B0 = await Promise.all(three.map((t) => box(t.id)));
  const sel0 = await ws(() => [...window.jdcad.drawingWs.sel]);
  await run('dw.alignTop');
  await settle();
  let B = await Promise.all(three.map((t) => box(t.id)));
  check(B.every((b) => Math.abs(b[1] - B[0][1]) < 1e-3) && (await lastStep()) === 'Align Top', `Align Top: their tops level (${B.map((b) => b[1].toFixed(3)).join(', ')}; before ${B0.map((b) => b[1].toFixed(3)).join(', ')}; picked ${sel0.length}; ${await lastStep()}; ${(await toasts()).slice(-2).join(' | ')}; at ${JSON.stringify(await Promise.all(three.map((t) => over(t.id))))})`);
  await pick(ids3);
  await run('dw.distributeH');
  await settle();
  B = (await Promise.all(three.map((t) => box(t.id)))).sort((a, b) => a[0] - b[0]);
  const g1 = B[1][0] - B[0][2], g2 = B[2][0] - B[1][2];
  check(Math.abs(g1 - g2) < 1e-3 && (await lastStep()) === 'Distribute Horizontally', `Distribute Horizontally: equal gaps (${g1.toFixed(3)}, ${g2.toFixed(3)})`);
  await pick(ids3);
  await run('dw.alignLeft');
  await settle();
  B = await Promise.all(three.map((t) => box(t.id)));
  check(B.every((b) => Math.abs(b[0] - B[0][0]) < 1e-3), `Align Left: their left sides in line (${B.map((b) => b[0].toFixed(3)).join(', ')})`);
  if (process.env.SHOTS) await h.shot('flow87-align');
  // the right-click's Align submenu
  await pick(ids3);
  const Pq = await paper(three[1].id);
  const cq = await client([Pq.x, Pq.y]);
  await page.mouse.click(cq.x, cq.y, { button: 'right' });
  await wait(300);
  const ml = await menuLabels();
  if (process.env.SHOTS) { await ws(() => { const r = [...document.querySelectorAll('.menu .menu-item')].find((x) => x.textContent.trim() === 'Align'); r?.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true })); r?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); }); await wait(400); await h.shot('flow87-menu'); }
  const under = await ws(([x, y]) => { const e = document.elementFromPoint(x, y); const r = window.jdcad.drawingWs.wrap.getBoundingClientRect(); return `${e?.tagName}.${String(e?.className?.baseVal ?? e?.className ?? '').slice(0, 40)} in [${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}]`; }, [cq.x, cq.y]);
  check(ml.some((i) => i.t === 'Align'), `two or more picked: the right-click has Align (${ml.map((i) => i.t).join(', ')}; picked ${(await ws(() => [...window.jdcad.drawingWs.sel])).length}; at ${Math.round(cq.x)},${Math.round(cq.y)} ${under})`);
  await closeMenus();
  await wait(200);

  // ── Align Along a Line (MLA) ──
  await pick(ids3);
  await page.mouse.move(cq.x + 300, cq.y + 200);
  await keys('mla');
  await wait(400);
  check((await tool()) === 'dw.alignAlong', 'MLA: Align Along a Line');
  const a = await client([B[0][0], B[0][1] + 0.6]), b = await client([B[0][0] + 1.5, B[0][1] + 0.6]);
  await page.mouse.click(a.x, a.y);
  await wait(200);
  await page.mouse.move(b.x, b.y, { steps: 3 });
  await page.mouse.click(b.x, b.y);
  await settle();
  const lineY = await ws(([x, y]) => window.jdcad.drawingWs.paperAt({ clientX: x, clientY: y })[1], [a.x, a.y]);
  const mids = await Promise.all(three.map(async (t) => { const q = await paper(t.id); return q.y; }));
  check(mids.every((y) => Math.abs(y - lineY) < 0.01) && (await lastStep()) === 'Align Along a Line', `their middles on the line (${mids.map((y) => y.toFixed(3)).join(', ')} on ${lineY.toFixed(3)})`);

  const errs = h.logs.filter((l) => !/favicon|DevTools|WebGL|GPU stall|Download the React/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow87 threw: ${e?.stack || e}`);
}
await h.close();
