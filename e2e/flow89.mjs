// Speed-ups, update E1 (0.81.0, item E of the shop drawing roadmap: Match Properties copies one piece's size, height
// and system onto others (MA), Select All Instances picks every piece of a size on the sheet (SA)), as a user on the
// made-up sample set (test/fixtures/jdtakeoff/sample-set.pdf: M-101 read by AlmostTakeoff's engine, its shop drawing made by
// New Shop Drawing):
//   - Select All Instances (Visible in View, SA) and In Entire Project: every straight of the picked one's size
//   - a duct piece's right-click: Select All Instances, Match Properties (Duct)
//   - Match Properties (Duct): a straight's size, bottom and system onto a straight of another line, one undo step; the
//     piece picked when it starts is the one to match, and Whole Line changes a whole line; MA on the sheet with nothing
//     picked starts it, on the DRAFT tab it is the drafting's Match Properties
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
const steps = () => ws(() => window.jdcad.doc.history.undoStack.length);
const tool = () => ws(() => window.jdcad.drawingWs.tool?.id || null);
const keys = async (s) => { for (const c of s) { await page.keyboard.type(c); await wait(60); } };
const picks = () => ws(() => JSON.parse(JSON.stringify(window.jdcad.takeoffWs.mod.picks)));
const setPicks = (list) => ws((l) => { window.jdcad.takeoffWs.mod.setPicks(l); }, list);
const runs = () => ws(() => JSON.parse(JSON.stringify(window.jdcad.takeoffWs.job.runs.map((r) => ({ id: r.id, sys: r.sys, pts: r.pts, segs: r.segs.map((s) => ({ size: s.size, z: s.z })) })))));
const P = (p) => ws((pp) => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'); return w.xfs.get(v.id).P(pp); }, p);
const client = (q) => ws((qq) => window.jdcad.drawingWs.toClient(qq), q);
const menuLabels = () => ws(() => [...document.querySelectorAll('.menu .menu-item')].map((r) => r.textContent.trim()));
const esc = async (n = 1) => { for (let i = 0; i < n; i++) { await page.keyboard.press('Escape'); await wait(150); } };
const sz = (s) => `${s.w}x${s.d ?? ''}${s.shape || ''}`;
const mid = (r, i) => [(r.pts[i][0] + r.pts[i + 1][0]) / 2, (r.pts[i][1] + r.pts[i + 1][1]) / 2];
const zoomTo = (pts) => ws((list) => {
  const w = window.jdcad.drawingWs, v = w.sheet.views.find((x) => x.type === 'plan'), X = w.xfs.get(v.id);
  const xs = list.map((p) => X.P(p)), c = [(Math.min(...xs.map((q) => q[0])) + Math.max(...xs.map((q) => q[0]))) / 2, (Math.min(...xs.map((q) => q[1])) + Math.max(...xs.map((q) => q[1]))) / 2];
  let span = 2.5;
  for (let i = 0; i < 14; i++) {
    w.zoomToPaper(c, span);
    const r = w.wrap.getBoundingClientRect();
    if (list.every((p) => { const C = w.toClient(X.P(p)); return C.x > r.left + 300 && C.x < r.right - 540 && C.y > r.top + 90 && C.y < r.bottom - 130; })) break;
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
  await ws(() => window.jdcad.setTab('dwduct'));
  await wait(300);
  check(await ws(() => ['dw.ductMatch', 'dw.selectAllInstances', 'dw.selectAllInstancesProject'].every((c) => window.jdcad.cmds.get(c))), 'Match Properties (Duct) and Select All Instances are there');

  // ── Select All Instances: every straight of the picked one's size on the sheet ──
  let R0 = await runs();
  const A = R0.find((r) => r.id === 'SA-1');
  await setPicks([{ key: 'run:SA-1', ref: { run: 'SA-1', kind: 'straight', seg: 0 } }]);
  await settle();
  const want = await ws((s) => {
    const w = window.jdcad.drawingWs, job = window.jdcad.takeoffWs.job;
    const on = (bb) => w.sheet.views.some((v) => { const b = v.type === 'plan' && w.viewData.get(v.id)?.bbox; return Array.isArray(b) && Array.isArray(bb) && bb[0] <= b[2] && bb[2] >= b[0] && bb[1] <= b[3] && bb[3] >= b[1]; });
    return (w.ductTargets() || []).filter((t) => t.ref.kind === 'straight' && on(t.bb)).filter((t) => { const sg = job.runs.find((r) => r.id === t.ref.run)?.segs[t.ref.seg]; return sg && `${sg.size.w}x${sg.size.d ?? ''}${sg.size.shape || ''}` === s; }).length;
  }, sz(A.segs[0].size));
  await run('dw.selectAllInstances');
  await settle();
  let K = await picks();
  check(K.length === want && want > 1 && K.every((p) => p.ref.kind === 'straight'), `every ${sz(A.segs[0].size)} straight on the sheet picked (${K.length} of ${want})`);
  await run('dw.selectAllInstancesProject');
  await settle();
  const K2 = await picks();
  check(K2.length >= K.length && K2.every((p) => p.ref.kind === 'straight'), `In Entire Project: ${K2.length}`);
  // SA typed with one picked
  await setPicks([{ key: 'run:SA-1', ref: { run: 'SA-1', kind: 'straight', seg: 0 } }]);
  await settle();
  await page.mouse.move(700, 500);
  await keys('sa');
  await wait(900);
  check((await picks()).length === want, `SA: Select All Instances (${(await picks()).length})`);

  // ── the right-click on a piece ──
  await zoomTo([A.pts[0], A.pts[1]]);
  await settle();
  const ca = await client(await P(mid(A, 0)));
  await page.mouse.click(ca.x, ca.y, { button: 'right' });
  await wait(350);
  const ml = await menuLabels();
  check(ml.some((t) => t.startsWith('Select All Instances')) && ml.some((t) => t.startsWith('Match Properties (Duct)')), `a piece's right-click: Select All Instances, Match Properties (Duct) (${ml.slice(-6).join(', ')})`);
  await esc(1);

  // ── Match Properties: a straight of SA-1 onto one of another line of another size ──
  R0 = await runs();
  const src = R0.find((r) => r.id === 'SA-1');
  const tgt = R0.find((r) => r.id !== 'SA-1' && r.segs.some((s) => sz(s.size) !== sz(src.segs[0].size)) && r.pts.length >= 2 && Math.hypot(r.pts[1][0] - r.pts[0][0], r.pts[1][1] - r.pts[0][1]) > 48);
  check(!!tgt, `another line of another size to change (${tgt?.id})`);
  if (tgt) {
    const ti = tgt.segs.findIndex((s) => sz(s.size) !== sz(src.segs[0].size));
    await setPicks([]);
    await zoomTo([mid(src, 0), mid(tgt, ti)]);
    await settle();
    await run('dw.ductMatch');
    check((await tool()) === 'dw.ductMatch', 'Match Properties (Duct) runs');
    const cs = await client(await P(mid(src, 0))), ct = await client(await P(mid(tgt, ti)));
    await page.mouse.move(cs.x, cs.y, { steps: 3 });
    await wait(150);
    await page.mouse.click(cs.x, cs.y);
    await wait(300);
    const n0 = await steps();
    await page.mouse.move(ct.x, ct.y, { steps: 3 });
    await wait(150);
    if (process.env.SHOTS) await h.shot('flow89-match');
    await page.mouse.click(ct.x, ct.y);
    await settle();
    const R1 = await runs();
    const t1 = R1.find((r) => r.id === tgt.id) || R1.find((r) => r.pts.length === tgt.pts.length && r.pts.every((p, i) => Math.hypot(p[0] - tgt.pts[i][0], p[1] - tgt.pts[i][1]) < 1e-6));
    const s1 = R1.find((r) => r.id === 'SA-1');
    check((await steps()) === n0 + 1 && /^Match Properties/.test(await lastStep()), `one undo step (${await lastStep()})`);
    check(!!t1 && sz(t1.segs[ti].size) === sz(s1.segs[0].size), `its size now ${sz(s1.segs[0].size)} (${t1 ? sz(t1.segs[ti].size) : '?'})`);
    check(!!t1 && t1.sys === s1.sys, `its system now ${s1.sys} (${t1?.sys})`);
    const bot = (r, i) => r.segs[i].z - (r.segs[i].size.d ?? r.segs[i].size.w) / 2;
    check(!!t1 && Math.abs(bot(t1, ti) - bot(s1, 0)) < 1 / 16 + 1e-6, `its bottom at the source's (${t1 ? bot(t1, ti).toFixed(2) : '?'} vs ${bot(s1, 0).toFixed(2)})`);
    await esc(2);
    check((await tool()) === null, 'Esc twice ends it');
    await ws(() => window.jdcad.runCommand('undo'));
    await settle();
    const R2 = await runs();
    const t2 = R2.find((r) => r.id === tgt.id);
    check(!!t2 && sz(t2.segs[ti].size) === sz(tgt.segs[ti].size) && t2.sys === tgt.sys, 'Undo: as it was');

    // ── one piece picked when it starts is the one to match; Whole Line changes the clicked piece's whole line ──
    const len = (r, i) => Math.hypot(r.pts[i + 1][0] - r.pts[i][0], r.pts[i + 1][1] - r.pts[i][1]);
    const tl = R2.find((r) => r.id !== 'SA-1' && r.segs.length >= 2 && r.segs.some((s) => sz(s.size) !== sz(src.segs[0].size)) && r.segs.some((_, i) => len(r, i) > 48));
    check(!!tl, `a line of more than one straight to change whole (${tl?.id})`);
    if (tl) {
      const li = tl.segs.findIndex((_, i) => len(tl, i) > 48);
      await setPicks([{ key: 'run:SA-1', ref: { run: 'SA-1', kind: 'straight', seg: 0 } }]);
      await zoomTo([mid(src, 0), mid(tl, li)]);
      await settle();
      await run('dw.ductMatch');
      const said = await ws(() => document.querySelector('.cmd-dialog')?.textContent || '');
      check(/Matching SA-1:/.test(said), `the piece picked when it starts is the one to match (${said.match(/Matching[^.]*\./)?.[0] || said.slice(-60)})`);
      await ws(() => { const row = [...document.querySelectorAll('.cmd-dialog .drow')].find((r) => r.querySelector('label')?.textContent === 'Whole Line'); row?.querySelector('input[type=checkbox]')?.click(); });
      await wait(200);
      check(await ws(() => window.jdcad.drawingWs.matchPrefs?.line === true), 'Whole Line ticked');
      const n1 = await steps();
      const cl = await client(await P(mid(tl, li)));
      const under = await ws((c) => { const el = document.elementFromPoint(c.x, c.y); return el?.closest('.cmd-dialog') ? 'the window' : el?.closest('#dw-wrap, .dw-wrap') ? 'the sheet' : (el?.className?.baseVal ?? el?.className ?? el?.tagName ?? '?'); }, cl);
      check(under !== 'the window', `the piece to click is not under the MATCH PROPERTIES window (${under})`);
      await page.mouse.move(cl.x, cl.y, { steps: 3 });
      await wait(150);
      await page.mouse.click(cl.x, cl.y);
      await settle();
      const R3 = await runs();
      const s3 = R3.find((r) => r.id === 'SA-1');
      const t3 = R3.find((r) => r.id === tl.id) || R3.find((r) => r.pts.length === tl.pts.length && r.pts.every((p, i) => Math.hypot(p[0] - tl.pts[i][0], p[1] - tl.pts[i][1]) < 1e-6));
      const said2 = await ws(() => [...document.querySelectorAll('#toasts .toast')].map((t) => t.textContent).join(' | '));
      const hit2 = await ws((q) => { const h = window.jdcad.drawingWs.ductAt(q); return h ? JSON.stringify(h.ref) : 'nothing'; }, await P(mid(tl, li)));
      check((await steps()) === n1 + 1, `Whole Line: one undo step (${await lastStep()}; the click hit ${hit2}; said: ${said2.slice(-240)})`);
      check(!!t3 && t3.segs.every((s) => sz(s.size) === sz(s3.segs[0].size)), `Whole Line: every straight of ${tl.id} now ${sz(s3.segs[0].size)} (${t3 ? t3.segs.map((s) => sz(s.size)).join(', ') : '?'})`);
      await ws(() => { const row = [...document.querySelectorAll('.cmd-dialog .drow')].find((r) => r.querySelector('label')?.textContent === 'Whole Line'); row?.querySelector('input[type=checkbox]')?.click(); });
      await esc(2);
      check((await tool()) === null, 'Esc twice ends it');
      // (only what Match made: an undo with nothing of its own would take the shop drawing away)
      if ((await steps()) > n1) { await ws(() => window.jdcad.runCommand('undo')); await settle(); }
    }
  }

  // ── MA: the duct's on the sheet, the drafting's on the DRAFT tab ──
  await setPicks([]);
  await settle();
  await page.mouse.move(700, 500);
  await keys('ma');
  await wait(900);
  check((await tool()) === 'dw.ductMatch', `MA with nothing picked: Match Properties (Duct) (${await tool()})`);
  await esc(2);
  await ws(() => window.jdcad.setTab('dwdraft'));
  await wait(300);
  await page.mouse.move(700, 500);
  await keys('ma');
  await wait(900);
  check((await tool()) === 'dw.dm.match', `MA on the DRAFT tab: the drafting's Match Properties (${await tool()})`);
  await esc(2);

  const errs = h.logs.filter((l) => !/favicon|DevTools|WebGL|GPU stall|Download the React/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow89 threw: ${e?.stack || e}`);
}
await h.close();
