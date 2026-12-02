// Dimensions on the plan, update D1 (0.77.0, item D of the shop drawing roadmap: dimensions snap to the duct's
// centerline and walls and to the background's walls and grid lines, for locating duct in the field), as a user on the made-up sample set (test/fixtures/jdtakeoff/
// sample-set.pdf: M-101 read by AlmostTakeoff's engine, its shop drawing made by New Shop Drawing):
//   - DRAWING > DIMENSIONS: Dimension, Continue, Quick Dimension (Baseline in the menu); DIM, DCO, DBA, QDIM typed
//   - Dimension on a duct plan: the pointer names what it snaps to ("SA-1 center line", "... wall"); two parallel duct
//     center lines give the distance square across them, anchored to both ducts
//   - the duct moved in TAKEOFF: the dimension follows it and measures the new distance; the duct deleted: the dimension
//     keeps its place and is lost (orphaned); Undo brings it back
//   - Continue and Baseline from it to another parallel line; Quick Dimension across the plan's parallel center lines (one
//     undo step); a wall; no console errors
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
const steps = () => ws(() => window.jdcad.doc.history.undoStack.length);
const lastStep = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const tool = () => ws(() => window.jdcad.drawingWs.tool?.id || null);
const dims = () => ws(() => JSON.parse(JSON.stringify(window.jdcad.drawingWs.sheet.dims)));
const modelDim = (id) => ws((i) => { const d = window.jdcad.drawingWs.model?.dims?.find((x) => x.id === i); return d ? { text: d.text, a: d.a, b: d.b, at: d.at } : null; }, id);
const keys = async (s) => { for (const c of s) { await page.keyboard.type(c); await wait(60); } };
/** The screen point of a plan point on the sheet's duct plan. */
const scr = (p) => ws((pp) => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), X = w.xfs.get(v.id); return w.toClient(X.P(pp)); }, p);
const overlayText = () => ws(() => [...document.querySelectorAll('svg text')].map((t) => t.textContent).filter((t) => / center line| wall|Grid line|Wall/.test(t)));
const toDrawing = async () => { await ws(() => window.jdcad.setWorkspace('drawing')); await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.sheet, null, { timeout: 15000 }); await settle(); };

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

  // ── DRAWING > DIMENSIONS ──
  const grp = await ws(() => { const g = [...document.querySelectorAll('.tb-group')].find((x) => x.dataset.group === 'DIMENSIONS' && x.offsetParent); return g ? [...g.querySelectorAll('[data-cmd]')].map((b) => b.dataset.cmd) : null; });
  check(!!grp && ['dw.dim', 'dw.dimContinue', 'dw.quickDim'].every((c) => grp.includes(c)), `the DIMENSIONS group: Dimension, Continue, Quick Dimension (${grp})`);
  check(await ws(() => !!window.jdcad.cmds.get('dw.dimBaseline')), 'Baseline is a command (the DIMENSIONS menu)');

  // two parallel straights of the plan, both inside its crop, side by side
  const pair = await ws(() => {
    const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), d = w.viewData.get(v.id), b = d.bbox;
    const inside = (p) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];
    const segs = [];
    for (const r of window.jdcad.takeoffWs.job.runs) {
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const a = r.pts[i], c = r.pts[i + 1], L = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (L < 60 || !inside(a) || !inside(c)) continue;
        const up = Math.abs(c[0] - a[0]) < 0.01, level = Math.abs(c[1] - a[1]) < 0.01;
        if (up || level) segs.push({ run: r.id, i, a, b: c, up, w: r.segs[i]?.size?.w || 0 });
      }
    }
    for (const s1 of segs) for (const s2 of segs) {
      if (s1 === s2 || s1.up !== s2.up || s1.run === s2.run) continue;
      const k = s1.up ? 0 : 1, o = 1 - k;
      const gap = Math.abs(s1.a[k] - s2.a[k]);
      const lo = Math.max(Math.min(s1.a[o], s1.b[o]), Math.min(s2.a[o], s2.b[o])), hi = Math.min(Math.max(s1.a[o], s1.b[o]), Math.max(s2.a[o], s2.b[o]));
      if (!(gap > 36 && gap < 300 && hi - lo > 24)) continue;
      // (a spot along them clear of the plan's points: ends, bends, taps, devices)
      const pts = [...window.jdcad.takeoffWs.job.runs.flatMap((r) => r.pts), ...(window.jdcad.takeoffWs.job.terminals || []).map((t) => t.xy), ...(window.jdcad.takeoffWs.job.vavs || []).map((t) => t.xy)].filter(Boolean);
      let best = null, bd = -1;
      for (let f = 0.15; f <= 0.85; f += 0.05) {
        const m = lo + (hi - lo) * f;
        const near = Math.min(...pts.map((p) => Math.min(Math.abs(p[o] - m) + (Math.abs(p[k] - s1.a[k]) < 30 ? 0 : 1e6), Math.abs(p[o] - m) + (Math.abs(p[k] - s2.a[k]) < 30 ? 0 : 1e6))));
        if (near > bd) { bd = near; best = m; }
      }
      return { s1, s2, k, o, mid: best, gap, clear: bd };
    }
    return null;
  });
  check(!!pair, `two parallel straights side by side on the plan (${pair?.s1.run}, ${pair?.s2.run}: ${pair?.gap}" apart)`);
  const at = (s, m) => (pair.k === 0 ? [s.a[0], m] : [m, s.a[1]]);
  // zoom in round them so a pick is a pick
  // (zoomed round the two, both well inside the sheet's window, clear of the panels)
  await ws(([pa, pb, gap]) => {
    const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), X = w.xfs.get(v.id);
    const c = X.P([(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2]);
    let span = Math.max(2.5, gap * (X.s || 1 / 48) * 1.6);
    for (let i = 0; i < 12; i++) {
      w.zoomToPaper(c, span);
      const r = w.wrap.getBoundingClientRect(), A = w.toClient(X.P(pa)), B = w.toClient(X.P(pb));
      const okp = (P) => P.x > r.left + 300 && P.x < r.right - 380 && P.y > r.top + 80 && P.y < r.bottom - 120;
      if (okp(A) && okp(B)) break;
      span *= 1.35;
    }
  }, [at(pair.s1, pair.mid), at(pair.s2, pair.mid), pair.gap]);
  await settle();

  // ── Dimension: center line to center line ──
  await run('dw.dim');
  check((await tool()) === 'dw.dim', 'Dimension runs');
  const p1 = await scr(at(pair.s1, pair.mid)), p2 = await scr(at(pair.s2, pair.mid));
  await page.mouse.move(p1.x, p1.y, { steps: 3 });
  await wait(200);
  const words1 = await overlayText();
  check(words1.some((t) => t === `${pair.s1.run} center line`), `the pointer names the snap (${words1.join(', ')})`);
  if (process.env.SHOTS) await h.shot('flow85-snap');
  await page.mouse.click(p1.x, p1.y);
  await wait(200);
  await page.mouse.move(p2.x, p2.y, { steps: 3 });
  await wait(200);
  await page.mouse.click(p2.x, p2.y);
  await wait(200);
  const place = pair.k === 0 ? { x: (p1.x + p2.x) / 2, y: p1.y - 60 } : { x: p1.x - 60, y: (p1.y + p2.y) / 2 };
  await page.mouse.move(place.x, place.y, { steps: 3 });
  await wait(150);
  const n0 = await steps();
  await page.mouse.click(place.x, place.y);
  await settle();
  let D = await dims();
  const d1 = D.at(-1);
  check((await steps()) === n0 + 1 && (await lastStep()) === 'Dimension', `one undo step (${await lastStep()})`);
  check(d1?.par === true && d1.a?.duct?.run === pair.s1.run && d1.b?.duct?.run === pair.s2.run && d1.a.duct.side === 0, `square across two parallel center lines, anchored to both ducts (${JSON.stringify({ par: d1?.par, a: d1?.a?.duct, b: d1?.b?.duct })})`);
  let md = await modelDim(d1.id);
  const txt = (t) => (typeof t === 'string' ? t : JSON.stringify(t));
  check(!!md && Math.abs(Math.abs(d1.b.p[pair.k] - d1.a.p[pair.k]) - pair.gap) < 0.01, `it measures the distance across: ${pair.gap}" (${txt(md?.text)})`);
  await page.keyboard.press('Escape');
  await wait(150);

  // ── the duct moved in TAKEOFF: the dimension follows ──
  const mv = pair.k === 0 ? [18, 0, 0] : [0, 18, 0];
  const res = await call('takeoff', { action: 'edit', op: 'move', pieces: [{ run: pair.s2.run, kind: 'line' }], distance: mv });
  check(res?.ok, `${pair.s2.run} moved 18" in TAKEOFF (${res?.ok ? 'ok' : res?.error})`);
  await toDrawing();
  D = await dims();
  const d1b = D.find((x) => x.id === d1.id);
  const moved = Math.abs(d1b.b.p[pair.k] - d1.b.p[pair.k]);
  md = await modelDim(d1.id);
  check(Math.abs(moved - 18) < 0.01, `the dimension's end followed the duct 18" (${moved.toFixed(2)}")`);
  const newGap = Math.abs(d1b.b.p[pair.k] - d1b.a.p[pair.k]);
  check(Math.abs(newGap - Math.abs(pair.gap + (pair.s2.a[pair.k] > pair.s1.a[pair.k] ? 18 : -18))) < 0.01, `and measures the new distance (${newGap}": ${txt(md?.text)})`);

  // ── Continue and Baseline ──
  const findThird = () => ws(([pr]) => {
    const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), d = w.viewData.get(v.id), b = d.bbox;
    for (const r of window.jdcad.takeoffWs.job.runs) {
      if (r.id === pr.s1.run || r.id === pr.s2.run) continue;
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const a = r.pts[i], c = r.pts[i + 1];
        const up = Math.abs(c[0] - a[0]) < 0.01, level = Math.abs(c[1] - a[1]) < 0.01;
        if (pr.s1.up ? !up : !level) continue;
        const o = pr.o;
        const lo = Math.min(a[o], c[o]), hi = Math.max(a[o], c[o]);
        if (lo <= pr.mid && hi >= pr.mid && a[pr.k] > b[pr.k] && a[pr.k] < b[pr.k + 2]) return { run: r.id, a, b: c };
      }
    }
    return null;
  }, [pair]);
  let third = await findThird();
  if (!third) {
    // (a third duct drawn parallel, 5 ft past the second, across the spot)
    const s2k = pair.s2.a[pair.k] + 18 * Math.sign(pair.s2.a[pair.k] - pair.s1.a[pair.k] || 1), dir = Math.sign(pair.s2.a[pair.k] - pair.s1.a[pair.k]) || 1;
    const kx = s2k + dir * 60;
    const pts = pair.k === 0 ? [[kx, pair.mid - 48], [kx, pair.mid + 48]] : [[pair.mid - 48, kx], [pair.mid + 48, kx]];
    const r3 = await call('takeoff', { action: 'edit', op: 'duct', points: pts, size: '10x8', system: 'SA' });
    check(r3?.ok, `a third duct drawn parallel, 5 ft past the second (${r3?.ok ? 'ok' : r3?.error})`);
    await toDrawing();
    third = await findThird();
  }
  if (third) {
    await run('dw.dimContinue');
    check((await tool()) === 'dw.dimContinue', 'Continue goes on from the last dimension');
    const p3 = await scr(pair.k === 0 ? [third.a[0], pair.mid] : [pair.mid, third.a[1]]);
    await page.mouse.move(p3.x, p3.y, { steps: 3 });
    await wait(200);
    const nc = await steps();
    await page.mouse.click(p3.x, p3.y);
    await settle();
    D = await dims();
    const dc = D.at(-1);
    check((await steps()) === nc + 1 && dc.par && dc.b.duct?.run === third.run && dc.a.duct?.run === pair.s2.run, `Continue: ${pair.s2.run} to ${third.run}, on (${await lastStep()})`);
    const mc = await modelDim(dc.id), m1 = await modelDim(d1.id);
    const across = pair.k === 0 ? 1 : 0;
    check(mc && m1 && Math.abs(mc.at[across] - m1.at[across]) < 1e-6, `on the same dimension line (${mc?.at?.[across]} / ${m1?.at?.[across]})`);
    await page.keyboard.press('Escape');
    await wait(150);
    await run('dw.dimBaseline');
    await page.mouse.move(p3.x, p3.y, { steps: 3 });
    await wait(200);
    await page.mouse.click(p3.x, p3.y);
    await settle();
    D = await dims();
    const db = D.at(-1);
    const mb = await modelDim(db.id), mcc = await modelDim(dc.id);
    const out = mb && mcc ? Math.abs(mb.at[across] - mcc.at[across]) : NaN;
    check(db.par && db.a.duct?.run === dc.a.duct?.run && db.b.duct?.run === third.run && (await lastStep()) === 'Baseline Dimension', `Baseline: from the last dimension's first line to ${third.run} (${db.a.duct?.run || db.a.g || '?'} -> ${db.b.duct?.run})`);
    check(Math.abs(out - 0.375) < 1e-6, `3/8" further out on the paper (${out})`);
    await page.keyboard.press('Escape');
    await wait(150);
  } else check(false, 'a third parallel line to go on to');

  // ── Quick Dimension ──
  await keys('qdim');
  await wait(700);
  check((await tool()) === 'dw.quickDim', `QDIM typed: Quick Dimension (${await tool()})`);
  const q0 = await scr(pair.k === 0 ? [Math.min(pair.s1.a[0], pair.s2.a[0]) - 24, pair.mid - 6] : [pair.mid - 6, Math.min(pair.s1.a[1], pair.s2.a[1]) - 24]);
  const q1 = await scr(pair.k === 0 ? [Math.max(pair.s1.a[0], pair.s2.a[0]) + 42, pair.mid + 6] : [pair.mid + 6, Math.max(pair.s1.a[1], pair.s2.a[1]) + 42]);
  await page.mouse.move(q0.x, q0.y); await page.mouse.click(q0.x, q0.y); await wait(150);
  await page.mouse.move(q1.x, q1.y, { steps: 3 }); await page.mouse.click(q1.x, q1.y); await wait(250);
  const nq = await steps(), cq = (await dims()).length;
  const qp = pair.k === 0 ? { x: (q0.x + q1.x) / 2, y: Math.min(q0.y, q1.y) - 90 } : { x: Math.min(q0.x, q1.x) - 90, y: (q0.y + q1.y) / 2 };
  await page.mouse.move(qp.x, qp.y, { steps: 3 }); await wait(150);
  await page.mouse.click(qp.x, qp.y);
  await settle();
  D = await dims();
  const made = D.slice(cq);
  if (process.env.SHOTS) { await ws(([pa]) => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), X = w.xfs.get(v.id); w.zoomToPaper(X.P(pa), 9); }, [at(pair.s1, pair.mid)]); await wait(500); await h.shot('flow85-strings'); }
  check((await steps()) === nq + 1 && (await lastStep()) === 'Quick Dimension' && made.length >= 1 && made.every((x) => x.par), `Quick Dimension: a string of ${made.length}, one undo step (${await lastStep()})`);
  check(made.some((x) => x.a.duct?.run === pair.s1.run || x.b.duct?.run === pair.s1.run), 'across the center lines in the box');
  await page.keyboard.press('Escape');
  await wait(150);

  // ── a wall ──
  await run('dw.dim');
  const wallPt = pair.k === 0 ? [pair.s1.a[0] + (pair.s1.w || 0) / 2, pair.mid + 10] : [pair.mid + 10, pair.s1.a[1] + (pair.s1.w || 0) / 2];
  const pw = await scr(wallPt);
  await page.mouse.move(pw.x, pw.y, { steps: 3 });
  await wait(200);
  const words2 = await overlayText();
  check(words2.some((t) => t === `${pair.s1.run} wall`), `a duct's wall is named too (${words2.join(', ')})`);
  await page.keyboard.press('Escape');
  await wait(150);

  // ── the duct deleted: the dimension is lost, and comes back with Undo ──
  const del = await call('takeoff', { action: 'edit', op: 'delete', pieces: [{ run: pair.s2.run, kind: 'line' }] });
  check(del?.ok, `${pair.s2.run} deleted in TAKEOFF`);
  await toDrawing();
  const lost = await ws((id) => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'); return !!w.viewData.get(v.id)?.orphans?.has(id); }, d1.id);
  check(lost, 'its dimension is lost (orphaned), and keeps its place');
  check(!!(await dims()).find((x) => x.id === d1.id), 'it is not deleted');
  await ws(() => window.jdcad.setWorkspace('takeoff'));
  await wait(300);
  await page.keyboard.press('Control+z');
  await wait(400);
  await toDrawing();
  const back = await ws((id) => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'); return !w.viewData.get(v.id)?.orphans?.has(id); }, d1.id);
  check(back, 'Undo in TAKEOFF: the duct and its dimension are back');

  const errs = h.logs.filter((l) => !/favicon|DevTools|WebGL|GPU stall|Download the React/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow85 threw: ${e?.stack || e}`);
}
await h.close();
