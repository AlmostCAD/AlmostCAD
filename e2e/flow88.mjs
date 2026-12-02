// Dimensions, update D4 (0.80.0, item D of the shop drawing roadmap: ordinate, arc length, dimension space, dimension
// break, dimension grips), as a user on the made-up sample set (test/fixtures/jdtakeoff/sample-set.pdf: M-101 read by
// AlmostTakeoff's engine, its shop drawing made by New Shop Drawing):
//   - DRAWING > DIMENSIONS: Ordinate Dimension on the ribbon, the rest in its menu; the ribbon still fits; DOR, DJL
//   - Ordinate Dimension: an origin on a duct's end, its 0, two more points lined up (one click each), one step each
//   - Arc Length: the radius elbow's center line - its length, standing on the elbow
//   - Jogged Linear and Remove Jog; Dimension Space of three from a base; Dimension Break (Auto) and Remove Breaks
//   - a dimension's grips: its line dragged, its words slid along (Reset Text Position), an extension line's end dragged
//     onto a duct's end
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
const run = async (id, a) => { await page.evaluate(([i, x]) => { window.jdcad.runCommand(i, x); }, [id, a]); await wait(250); };
const settle = async () => { await wait(300); await page.waitForFunction(() => !window.jdcad.drawingWs._refreshing, null, { timeout: 30000 }); await wait(250); };
const lastStep = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const tool = () => ws(() => window.jdcad.drawingWs.tool?.id || null);
const keys = async (s) => { for (const c of s) { await page.keyboard.type(c); await wait(60); } };
const dims = () => ws(() => JSON.parse(JSON.stringify(window.jdcad.drawingWs.sheet.dims)));
const dimOf = (id) => ws((i) => JSON.parse(JSON.stringify(window.jdcad.drawingWs.sheet.dims.find((d) => d.id === i) || null)), id);
const paperDim = (id) => ws((i) => JSON.parse(JSON.stringify(window.jdcad.drawingWs.model.dims.find((d) => d.id === i) || null)), id);
const pick = (ids) => ws((list) => { window.jdcad.drawingWs.selectIds(list); }, ids);
const client = (q) => ws((qq) => window.jdcad.drawingWs.toClient(qq), q);
const P = (p) => ws((pp) => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'); return w.xfs.get(v.id).P(pp); }, p);
const menuLabels = () => ws(() => [...document.querySelectorAll('.menu .menu-item')].map((r) => r.textContent.trim()));
const clickMenu = (label) => ws((l) => { const r = [...document.querySelectorAll('.menu .menu-item')].find((x) => x.textContent.trim() === l); r?.dispatchEvent(new MouseEvent('click', { bubbles: true })); return !!r; }, label);
const esc = async (n = 1) => { for (let i = 0; i < n; i++) { await page.keyboard.press('Escape'); await wait(150); } };
/** A dimension's words as inches: 109'-1 5/16" or 25 1/8 (the drawing's style). */
const num = (t) => {
  if (!t || typeof t !== 'object') return Number(t);
  const m = /^(?:(\d+)'-)?(\d+)?$/.exec(String(t.whole || '0').trim());
  const ft = m?.[1] ? Number(m[1]) : 0, inch = m?.[2] ? Number(m[2]) : 0;
  return ft * 12 + inch + (t.num && t.den ? Number(t.num) / Number(t.den) : 0);
};
const zoomAt = async (q, span = 3) => { await ws(([qq, s]) => window.jdcad.drawingWs.zoomToPaper(qq, s), [q, span]); await settle(); };
const click = async (c) => { await page.mouse.move(c.x, c.y, { steps: 3 }); await wait(150); await page.mouse.click(c.x, c.y); await wait(250); };
/** The view zoomed until plan points all sit inside the sheet's window (clear of the browser and a dialog). */
const zoomTo = (pts) => ws((list) => {
  const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), X = w.xfs.get(v.id);
  const xs = list.map((p) => X.P(p)), c = [(Math.min(...xs.map((q) => q[0])) + Math.max(...xs.map((q) => q[0]))) / 2, (Math.min(...xs.map((q) => q[1])) + Math.max(...xs.map((q) => q[1]))) / 2];
  let span = 2.5;
  for (let i = 0; i < 14; i++) {
    w.zoomToPaper(c, span);
    const r = w.wrap.getBoundingClientRect();
    if (list.every((p) => { const C = w.toClient(X.P(p)); return C.x > r.left + 300 && C.x < r.right - 380 && C.y > r.top + 90 && C.y < r.bottom - 130; })) break;
    span *= 1.35;
  }
}, pts);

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
  const grp = await ws(() => { const g = [...document.querySelectorAll('.tb-group')].find((x) => x.dataset.group === 'DIMENSIONS' && x.offsetParent); return g ? [...g.querySelectorAll('[data-cmd]')].map((b) => b.dataset.cmd) : null; });
  check(!!grp && grp.includes('dw.dimOrdinate'), `DRAWING > DIMENSIONS: Ordinate Dimension (${grp})`);
  check(await ws(() => ['dw.dimArc', 'dw.dimJog', 'dw.dimSpace', 'dw.dimBreak'].every((c) => window.jdcad.cmds.get(c))), 'Arc Length, Jogged Linear, Dimension Space, Dimension Break are there');
  const fit = await ws(() => { const p = document.querySelector('.tb-panels'); return p ? [p.scrollWidth, p.clientWidth] : null; });
  check(!!fit && fit[0] <= fit[1] + 1, `the DRAWING tab's ribbon fits (${fit})`);

  // the sample's first supply run, along its straight
  const pts = await ws(() => JSON.parse(JSON.stringify(window.jdcad.takeoffWs.job.runs.find((r) => r.id === 'SA-1').pts)));
  const p0 = pts[0], p1 = pts[1];
  const along = (t) => [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t];
  await zoomTo([p0, p1]);
  await settle();
  const P0 = await P(p0), P1 = await P(p1);
  const level = Math.abs(P1[0] - P0[0]) >= Math.abs(P1[1] - P0[1]);

  // ── Ordinate Dimension: the run's end as the origin, its 0, then its bend and a point along it ──
  await run('dw.dimOrdinate');
  check((await tool()) === 'dw.dimOrdinate', 'Ordinate Dimension runs');
  const n0 = (await dims()).length;
  await click(await client(P0));
  // its 0: up the paper from a level run (it measures across), to its side from a plumb one (up and down)
  await click(await client(level ? [P0[0], P0[1] - 0.6] : [P0[0] - 0.6, P0[1]]));
  await click(await client(P1));
  await click(await client(await P(along(0.5))));
  await settle();
  let D = (await dims()).slice(n0);
  check(D.length === 3 && D.every((d) => d.kind === 'ordinate') && (await lastStep()) === 'Ordinate Dimension', `three ordinates, one step each (${D.map((d) => d.kind)}; ${await lastStep()})`);
  check(D.every((d) => d.axis === (level ? 'x' : 'y')), `measuring ${level ? 'across' : 'up and down'} (${D.map((d) => d.axis)})`);
  check(D[0].a?.vtx?.run === 'SA-1' && D[0].o?.vtx?.run === 'SA-1', 'standing on the duct\'s end');
  const pd = await Promise.all(D.map((d) => paperDim(d.id)));
  const k = level ? 0 : 1;
  check(num(pd[0]?.text) === 0, `its origin reads 0 (${JSON.stringify(pd[0]?.text)})`);
  check(Math.abs(num(pd[1]?.text) - Math.abs(p1[k] - p0[k])) < 1 / 16 + 1e-6, `the bend: its distance from the origin (${JSON.stringify(pd[1]?.text)} for ${Math.abs(p1[k] - p0[k]).toFixed(3)})`);
  const wordsLine = (x) => (level ? x.at[1] : x.at[0]);
  check(Math.abs(wordsLine(pd[1]) - wordsLine(pd[0])) < 1e-6 && Math.abs(wordsLine(pd[2]) - wordsLine(pd[0])) < 1e-6, 'their words lined up');
  await esc(2);
  check((await tool()) === null, 'Esc ends it');
  if (process.env.SHOTS) { await zoomAt(await P(along(0.5)), 5); await h.shot('flow88-ordinate'); await zoomTo([p0, p1]); }
  await page.mouse.move(400, 500);
  await keys('dor');
  await wait(800);
  check((await tool()) === 'dw.dimOrdinate', 'DOR: Ordinate Dimension');
  await esc(2);

  // an ordinate's Edit: its way
  await run('drawing.editItem', { id: D[1].id });
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'EDIT DIMENSION'), null, { timeout: 10000 });
  const rows = await ws(() => [...document.querySelectorAll('.modal .drow > label')].map((l) => l.textContent));
  check(rows.includes('Measure') && !rows.includes('Direction'), `its Edit has Measure (${rows.join(', ')})`);
  await ws((want) => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'EDIT DIMENSION'); const r = [...m.querySelectorAll('.drow')].find((x) => x.querySelector('label')?.textContent === 'Measure'); const sel = r.querySelector('select'); sel.value = want; sel.dispatchEvent(new Event('change', { bubbles: true })); [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === 'OK')?.click(); }, level ? 'y' : 'x');
  await settle();
  check((await dimOf(D[1].id))?.axis === (level ? 'y' : 'x') && (await lastStep()) === 'Edit dimension', 'Measure changed in its Edit');
  await ws(() => window.jdcad.runCommand('undo'));
  await settle();

  // ── Arc Length: the radius elbow's center line ──
  const el = await ws(() => { const Pt = window.jdcad.drawingWs.engine.planOfTakeoff(); const p = Pt.model.pieces.find((q) => q.kind === 'elbow' && !q.mitered && Math.abs(q.axis[2]) > 0.9); return p ? { c: [p.center[0], p.center[1]], from: p.from, angle: p.angle, s: Math.sign(p.axis[2]), R: p.R, run: p.run, w: p.size.w } : null; });
  check(!!el, 'the sample has a radius elbow');
  if (el) {
    const a0 = Math.atan2(el.from[1], el.from[0]), am = a0 + (el.s * el.angle) / 2;
    const mid = [el.c[0] + el.R * Math.cos(am), el.c[1] + el.R * Math.sin(am)];
    const out = [el.c[0] + (el.R + el.w + 30) * Math.cos(am), el.c[1] + (el.R + el.w + 30) * Math.sin(am)];
    await zoomTo([el.c, mid, out]);
    await settle();
    await run('dw.dimArc');
    check((await tool()) === 'dw.dimArc', 'Arc Length runs');
    await click(await client(await P(mid)));
    if (process.env.SHOTS) { const o = await client(await P(out)); await page.mouse.move(o.x, o.y, { steps: 3 }); await wait(300); await h.shot('flow88-arclen'); }
    await click(await client(await P(out)));
    await settle();
    const A = (await dims()).at(-1);
    check(A?.kind === 'arclen' && A.a?.vtx?.run === el.run && A.a?.side === 'c' && (await lastStep()) === 'Arc Length', `an arc length standing on the elbow's center line (${JSON.stringify({ kind: A?.kind, a: A?.a })})`);
    const pa = await paperDim(A.id);
    check(Math.abs(num(pa?.text) - el.R * el.angle) < 1 / 16 + 1e-6, `its length along the arc (${JSON.stringify(pa?.text)} for ${(el.R * el.angle).toFixed(3)})`);
    await esc(2);
    await zoomTo([p0, p1]);
    await settle();
  }

  // ── three dimensions along the run, for Jog, Space, Break and the grips ──
  const vid = await ws(() => window.jdcad.drawingWs.sheet.views.find((x) => x.type === 'plan').id);
  const qa = along(0.15), qb = along(0.6);
  const ids = await ws(async ([v, a, b, lvl]) => {
    const w = window.jdcad.drawingWs, view = w.sheet.views.find((x) => x.id === v), X = w.xfs.get(v);
    const pa = X.P(a), pb = X.P(b), mid = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2];
    const out = [];
    await w.edit('Three dimensions', (d, s) => {
      for (const [i, o] of [[1, 0.5], [2, 0.8], [3, 1.4]]) {
        const at = lvl ? [mid[0], mid[1] - o] : [mid[0] - o, mid[1]];
        const id = `dd${i}`;
        s.dims.push({ id, kind: 'linear', view: v, orient: lvl ? 'h' : 'v', a: { p: [...a] }, b: { p: [...b] }, off: [at[0] - view.at[0], at[1] - view.at[1]] });
        out.push(id);
      }
    }, { recompute: false });
    return out;
  }, [vid, qa, qb, level]);
  await settle();
  const [dA, dB, dC] = ids;
  /** A paper point on a dimension's line, t of the way from its a side. */
  const onLine = async (id, t) => { const x = await paperDim(id); const pa = level ? [x.a[0], x.at[1]] : [x.at[0], x.a[1]], pb = level ? [x.b[0], x.at[1]] : [x.at[0], x.b[1]]; return [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t]; };

  // ── Jogged Linear ──
  await run('dw.dimJog');
  check((await tool()) === 'dw.dimJog', 'Jogged Linear runs');
  await click(await client(await onLine(dA, 0.3)));
  await settle();
  check(Math.abs(((await dimOf(dA))?.jog ?? -1) - 0.3) < 0.03 && (await lastStep()) === 'Jogged Linear', `the jog where it was clicked (${(await dimOf(dA))?.jog})`);
  await esc(1);
  await zoomAt(await onLine(dA, 0.75));
  const cj = await client(await onLine(dA, 0.75));
  await page.mouse.click(cj.x, cj.y, { button: 'right' });
  await wait(300);
  const mj = await menuLabels();
  if (process.env.SHOTS) await h.shot('flow88-jogmenu');
  check(mj.includes('Remove Jog'), `its right-click: Remove Jog (${mj.join(', ')}; hit ${await ws(() => [...window.jdcad.drawingWs.sel].join(','))} at ${JSON.stringify(await onLine(dA, 0.75))})`);
  await clickMenu('Remove Jog');
  await settle();
  check((await dimOf(dA))?.jog === undefined && (await lastStep()) === 'Remove Jog', 'Remove Jog');
  await esc(1);
  await zoomTo([p0, p1]);
  await settle();

  // ── Dimension Space: the three picked, the nearest one the base ──
  await pick(ids);
  await run('dw.dimSpace');
  check((await tool()) === 'dw.dimSpace', 'Dimension Space runs');
  await click(await client(await onLine(dA, 0.5)));
  await settle();
  const L3 = await Promise.all(ids.map(async (i) => wordsLine(await paperDim(i))));
  check(Math.abs(Math.abs(L3[1] - L3[0]) - 0.375) < 1e-3 && Math.abs(Math.abs(L3[2] - L3[0]) - 0.75) < 1e-3 && (await lastStep()) === 'Dimension Space', `3/8" apart out from the base (${L3.map((x) => x.toFixed(3)).join(', ')})`);
  await esc(2);

  // ── Dimension Break: the middle one broken where lines cross it; Remove Breaks ──
  await pick([dB]);
  await run('dw.dimBreak');
  await settle();
  const B = await dimOf(dB), pB = await paperDim(dB);
  check(B?.brk?.auto === true && (await lastStep()) === 'Dimension Break', `Auto on the one picked (${JSON.stringify(B?.brk)})`);
  check(Array.isArray(pB?.gaps) && pB.gaps.length >= 2, `its lines broken where the duct and the nearer dimension cross them (${pB?.gaps?.length})`);
  if (process.env.SHOTS) { await esc(2); await pick([]); await zoomAt(await onLine(dB, 0.02), 2.5); await h.shot('flow88-break'); await zoomTo([p0, p1]); }
  await esc(2);
  await zoomAt(await onLine(dB, 0.5));
  const cb = await client(await onLine(dB, 0.5));
  await page.mouse.click(cb.x, cb.y, { button: 'right' });
  await wait(300);
  const mb = await menuLabels();
  check(mb.includes('Remove Breaks'), `its right-click: Remove Breaks (${mb.join(', ')}; hit ${await ws(() => [...window.jdcad.drawingWs.sel].join(','))})`);
  await clickMenu('Remove Breaks');
  await settle();
  check((await dimOf(dB))?.brk === undefined && !(await paperDim(dB))?.gaps, 'Remove Breaks');
  await esc(1);
  await zoomTo([p0, p1]);
  await settle();
  // Manual: two points of your own on its line
  await pick([]);
  await run('dw.dimBreak');
  await ws(() => { const b = [...document.querySelectorAll('.cmd-dialog button, .cmd-dialog .seg-btn, .cmd-dialog [data-value]')].find((x) => x.textContent.trim() === 'Manual'); b?.click(); });
  await wait(200);
  await click(await client(await onLine(dB, 0.4)));
  await click(await client(await onLine(dB, 0.45)));
  await settle();
  const mB = await dimOf(dB), gB = (await paperDim(dB))?.gaps || [];
  check(mB?.brk?.manual?.length === 1 && mB.brk.auto === false && gB.length === 1 && gB[0].role === 'dim' && Math.abs(gB[0].t0 - 0.4) < 0.02 && Math.abs(gB[0].t1 - 0.45) < 0.02, `Manual: a gap between the two points (${JSON.stringify(mB?.brk)})`);
  await esc(2);

  // ── a dimension's grips ──
  await pick([dA]);
  await settle();
  const end0 = await onLine(dA, 0);
  const ce = await client(end0);
  await page.mouse.move(ce.x, ce.y, { steps: 3 });
  await wait(200);
  check(await ws(() => window.jdcad.drawingWs.dimGripHover?.key === 'line'), 'the dimension line\'s grip lights under the pointer');
  if (process.env.SHOTS) { await zoomAt(await onLine(dA, 0.1), 3); await h.shot('flow88-grips'); await zoomTo([p0, p1]); await page.mouse.move(ce.x, ce.y, { steps: 2 }); await wait(200); }
  const offA = (await dimOf(dA)).off;
  await page.mouse.down();
  await page.mouse.move(ce.x + (level ? 0 : -30), ce.y + (level ? -30 : 0), { steps: 5 });
  await page.mouse.up();
  await settle();
  const offB = (await dimOf(dA)).off;
  check((await lastStep()) === 'Grip: Dimension line' && (level ? Math.abs(offB[0] - offA[0]) < 1e-9 && offB[1] < offA[1] : Math.abs(offB[1] - offA[1]) < 1e-9 && offB[0] < offA[0]), `the line dragged out, square to itself (${offA} -> ${offB})`);
  // its words slid along it
  const xA = await paperDim(dA);
  const mid = await onLine(dA, 0.5);
  const tq = level ? [mid[0], mid[1] - 0.05 - 0.35 * 0.125] : [mid[0] - 0.05 - 0.35 * 0.125, mid[1]];
  const ct = await client(tq);
  await page.mouse.move(ct.x, ct.y, { steps: 3 });
  await wait(200);
  check(await ws(() => window.jdcad.drawingWs.dimGripHover?.key === 'text'), 'its words\' grip lights');
  await page.mouse.down();
  await page.mouse.move(ct.x + (level ? 50 : 0), ct.y + (level ? 0 : -50), { steps: 5 });
  await page.mouse.up();
  await settle();
  const tA = await dimOf(dA);
  check(Number.isFinite(tA?.tpos) && Math.abs(tA.tpos - 0.5) > 0.05 && (await lastStep()) === 'Grip: Dimension text', `its words slid along its line (${tA?.tpos})`);
  await page.mouse.click(ct.x + (level ? 50 : 0), ct.y + (level ? 0 : -50), { button: 'right' });
  await wait(300);
  check((await menuLabels()).includes('Reset Text Position'), 'its right-click: Reset Text Position');
  await clickMenu('Reset Text Position');
  await settle();
  check((await dimOf(dA))?.tpos === undefined, 'Reset Text Position');
  // an extension line's end dragged onto the run's end: it stands on it
  await pick([dA]);
  await settle();
  const xa = await paperDim(dA);
  const ca = await client(xa.a), c0 = await client(P0);
  await page.mouse.move(ca.x, ca.y, { steps: 3 });
  await wait(200);
  check(await ws(() => window.jdcad.drawingWs.dimGripHover?.key === 'a'), 'an extension line\'s end grip lights');
  await page.mouse.down();
  await page.mouse.move(c0.x, c0.y, { steps: 6 });
  await wait(200);
  await page.mouse.up();
  await settle();
  const aA = await dimOf(dA);
  check(aA?.a?.vtx?.run === 'SA-1' && aA.a.vtx.i === 0 && (await lastStep()) === 'Grip: Extension line', `its end on the run's end (${JSON.stringify(aA?.a)})`);
  check(Math.abs(num((await paperDim(dA)).text) - Math.abs(qb[k] - p0[k])) < 1 / 16 + 1e-6, `it measures from there (${JSON.stringify((await paperDim(dA)).text)})`);
  check(Math.abs(xa.at[level ? 1 : 0] - (await paperDim(dA)).at[level ? 1 : 0]) < 1e-9, 'its line stayed where it was');

  // ── undo takes back the last ──
  await ws(() => window.jdcad.runCommand('undo'));
  await settle();
  check(!(await dimOf(dA))?.a?.vtx, 'Undo: the end back where it was');

  const errs = h.logs.filter((l) => !/favicon|DevTools|WebGL|GPU stall|Download the React/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow88 threw: ${e?.stack || e}`);
}
await h.close();
