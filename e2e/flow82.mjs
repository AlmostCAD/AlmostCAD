// The Shop Drawing Check on the sheet, update C1 (0.74.0, item C of the shop drawing roadmap: see and clear
// problems on the sheet), as a user on the made-up sample set (test/fixtures/jdtakeoff/sample-set.pdf: M-101 read by
// AlmostTakeoff's engine, its shop drawing made by New Shop Drawing):
//   - DRAWING > DUCT > CHECK: Shop Drawing Check opens the SHOP DRAWING CHECK panel over the sheet; its counts line, its
//     rows (errors, warnings, notes) and the checks that passed
//   - a row goes to its spot (the sheet zooms), picks what it is about (TAKEOFF's PROPERTIES on the sheet) and shows its
//     words and fix; a ring marks each problem on the sheet (overlay only)
//   - the fixes: Cap It on an open end, Make It .. ga with a gauge schedule set, Turn Labels On, Add a Volume Damper when
//     the notes call for dampers in every runout; each one undo step, the list checked again
//   - Next Problem; Show Disconnects (signs on the open ends, off again); the gauge schedule in Takeoff Standards; the
//     panel shut when DRAWING is left; no console errors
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
const settle = async () => { await wait(300); await page.waitForFunction(() => !window.jdcad.drawingWs._refreshing && !window.jdcad.drawingWs.check.busy, null, { timeout: 30000 }); await wait(250); };
const probs = () => ws(() => window.jdcad.drawingWs.check.problems.map((p) => ({ key: p.key, kind: p.kind, sev: p.sev, text: p.text, fix: p.fix, sheet: p.sheet, view: p.view, at: p.at })));
const panel = () => ws(() => { const p = document.querySelector('#dw-check'); return p ? { shown: p.style.display !== 'none', title: p.querySelector('.fp-title')?.textContent || '', rows: p.querySelectorAll('.sp-check').length, finds: p.querySelectorAll('.sp-check.finding').length, ok: p.querySelectorAll('.sp-check:not(.finding)').length, counts: p.querySelector('.tk-counts')?.textContent || '', sel: p.querySelector('.sp-check.sel .sp-text')?.textContent || '', fix: [...p.querySelectorAll('.dgroup .btn-row button')].map((b) => b.textContent) } : null; });
/** A row clicked in the panel, by its problem key. */
const clickRow = (key) => ws((k) => {
  const w = window.jdcad.drawingWs, i = w.check.problems.findIndex((p) => p.key === k);
  const el = document.querySelectorAll('#dw-check .sp-check.finding')[i];
  el?.click();
  return !!el;
}, key);
const clickFix = (label) => ws((l) => { const b = [...document.querySelectorAll('#dw-check .dgroup .btn-row button')].find((x) => x.textContent === l); b?.click(); return !!b; }, label);
const steps = () => ws(() => window.jdcad.doc.history.undoStack.length);
const lastStep = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const job = () => ws(() => JSON.parse(JSON.stringify(window.jdcad.takeoffWs.job)));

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
  await run('drawing.newShop');
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'NEW SHOP DRAWING'), null, { timeout: 15000 });
  await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'NEW SHOP DRAWING'); [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === 'OK')?.click(); });
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.drawing?.shop, null, { timeout: 30000 });
  await page.waitForFunction(() => { const w = window.jdcad.drawingWs; return w.sheet && [...(w.viewData?.values() || [])].every((d) => !d?.bgPending); }, null, { timeout: 60000 });
  await settle();

  // ── DRAWING > DUCT > CHECK ──
  await page.locator('.tb-tab', { hasText: 'DUCT' }).first().click(); await wait(250);
  const grp = await ws(() => { const g = [...document.querySelectorAll('.tb-group')].find((x) => x.dataset.group === 'CHECK' && x.offsetParent); return g ? [...g.querySelectorAll('[data-cmd]')].map((b) => b.dataset.cmd) : null; });
  check(!!grp && grp.includes('dw.check') && grp.includes('dw.nextProblem') && grp.includes('dw.showDisconnects'), `the DUCT tab has a CHECK group: Shop Drawing Check, Next Problem, Show Disconnects (${grp})`);
  await run('dw.check');
  await settle();
  let P = await panel();
  check(P?.shown && P.title === 'SHOP DRAWING CHECK', `Shop Drawing Check opens its panel (${P?.title})`);
  let list = await probs();
  check(list.length > 0 && P.finds === list.length, `its rows: what the check found (${list.length}: ${[...new Set(list.map((p) => p.kind))].join(', ')})`);
  check(/problem|checks out/.test(P.counts), `the counts line over the list (${P.counts})`);
  check(P.ok > 0, `the checks that found nothing are listed, with the check mark (${P.ok})`);
  const order = list.map((p) => ({ error: 0, warn: 1, info: 2 })[p.sev]);
  check(order.every((v, i) => !i || v >= order[i - 1]), 'errors first, then the warnings, then the notes');
  check(list.some((p) => p.key === 'gauge:none'), 'with no gauge schedule: the note "No gauge schedule yet"');

  // ── a row: its spot, what it is about picked, its words and fix; the rings ──
  const onSheet = list.find((p) => p.sheet && p.at && p.sev !== 'info' && p.fix?.do !== 'pickLabel');
  if (onSheet) {
    const z0 = await ws(() => window.jdcad.drawingWs.zoom);
    check(await clickRow(onSheet.key), `a row clicked (${onSheet.text})`);
    await settle();
    const z1 = await ws(() => window.jdcad.drawingWs.zoom);
    const picks = await ws(() => window.jdcad.takeoffWs.mod.picks.map((p) => p.key));
    P = await panel();
    check(z1 > z0 * 1.2, `the sheet zooms to its spot (${z0.toFixed(2)} -> ${z1.toFixed(2)})`);
    check(picks.length > 0, `what it is about is picked (${picks.slice(0, 3).join(', ')})`);
    check(!!P.sel, `the row stays lit (${P.sel})`);
    const rings = await ws(() => [...window.jdcad.drawingWs.overlay.querySelectorAll('circle')].filter((c) => ['#e0533f', '#e7b416'].includes(c.getAttribute('stroke'))).length);
    check(rings > 0, `rings mark the problems on the sheet (${rings})`);
    await clickRow(onSheet.key);
    await settle();
    check(!(await panel()).sel, 'a second click lets the row go');
  } else check(false, 'a problem on the sheet to go to');

  // ── Cap It on an open end ──
  list = await probs();
  const open = list.find((p) => p.fix?.do === 'cap');
  if (open) {
    const n0 = await steps();
    await clickRow(open.key);
    await settle();
    check((await panel()).fix.includes('Cap It'), 'an open end\'s row offers Cap It');
    await clickFix('Cap It');
    await settle();
    const j = await job();
    const r = j.runs.find((x) => x.id === open.fix.run);
    check(r?.[open.fix.which]?.k === 'cap', `Cap It caps the end (${open.fix.run}'s ${open.fix.which}: ${r?.[open.fix.which]?.k})`);
    check(await steps() === n0 + 1, `one undo step (${await lastStep()})`);
    check(!(await probs()).some((p) => p.key === open.key), 'the list is checked again: the row is gone');
  } else check(true, 'the sample set has no open end to cap (nothing to fix)');

  // ── the gauge schedule (Takeoff Standards) and Make It .. ga ──
  await ws(() => { const a = window.jdcad; a.prefs.takeoff ||= {}; a.prefs.takeoff.gauges = { 1: '16', 2: '16' }; });
  await run('dw.check');
  await settle();
  list = await probs();
  const g = list.find((p) => p.kind === 'gauge' && p.fix?.do === 'gauge');
  check(!list.some((p) => p.key === 'gauge:none') && !!g, `with a schedule: the pieces thinner than it are listed (${g?.text})`);
  if (g) {
    await clickRow(g.key);
    await settle();
    check((await panel()).fix.includes(g.fix.label), `its fix: ${g.fix.label}`);
    await clickFix(g.fix.label);
    await settle();
    const j = await job();
    const r = j.runs.find((x) => x.id === g.fix.run);
    const has = JSON.stringify(r || {});
    check(/"gauge":"16"/.test(has), `Make It 16 ga: ${g.key.startsWith('gauge:line:') ? 'the line' : 'the piece'} is 16 ga now (${(has.match(/"fab":\{[^}]*\}/) || [''])[0]})`);
    check(!(await probs()).some((p) => p.key === g.key), 'and its row is gone');
  }
  await ws(() => { delete window.jdcad.prefs.takeoff.gauges; });

  // ── a plan's labels off: Turn Labels On ──
  const vid = await ws(() => window.jdcad.drawingWs.sheet.views.find((v) => v.type === 'plan')?.id || null);
  await ws(async (id) => { const w = window.jdcad.drawingWs; await w.edit('Labels Off', () => { w.sheet.views.find((v) => v.id === id).labels = false; }); }, vid);
  await run('dw.check');
  await settle();
  list = await probs();
  const off = list.find((p) => p.key === `labelsoff:${vid}`);
  check(!!off && off.fix?.label === 'Turn Labels On', `labels off: "${off?.text}", with Turn Labels On`);
  if (off) {
    await clickRow(off.key);
    await settle();
    await clickFix('Turn Labels On');
    await settle();
    check(await ws((id) => window.jdcad.drawingWs.sheet.views.find((v) => v.id === id)?.labels !== false, vid), 'Turn Labels On: the plan\'s labels are on again');
    check(!(await probs()).some((p) => p.key === off.key), 'and the row is gone');
  }

  // ── the notes call for a damper in every runout: Add a Volume Damper ──
  await ws(() => { window.jdcad.takeoffWs.job.vdRunouts = true; });
  await run('dw.check');
  await settle();
  list = await probs();
  const vd = list.find((p) => p.kind === 'damper');
  if (vd) {
    await clickRow(vd.key);
    await settle();
    await clickFix('Add a Volume Damper');
    await settle();
    const j = await job();
    check(j.terminals.find((t) => t.tag === vd.fix.tag)?.vd === true, `Add a Volume Damper: ${vd.fix.tag} has its damper`);
    check(!(await probs()).some((p) => p.key === vd.key), 'and the row is gone');
  } else check(await ws(() => window.jdcad.drawingWs.check.passed.some((x) => x.kind === 'damper')), 'every runout already has its damper: the passed row says so');

  // ── Next Problem ──
  const before = (await panel()).sel;
  await run('dw.nextProblem');
  await settle();
  const after = (await panel()).sel;
  check(!!after && after !== before, `Next Problem goes to the next one (${after})`);

  // ── Show Disconnects ──
  const signs = () => ws(() => [...window.jdcad.drawingWs.overlay.querySelectorAll('path')].filter((p) => p.getAttribute('fill') === '#e7b416').length);
  await run('dw.showDisconnects');
  await wait(300);
  const nOpen = await ws(() => window.jdcad.drawingWs.check.openEnds().length);
  const lit = await ws(() => document.querySelector('[data-cmd="dw.showDisconnects"]')?.classList.contains('active'));
  check(await signs() === nOpen && lit, `Show Disconnects: a sign on each open end of the sheet (${nOpen}), its button lit`);
  await run('dw.showDisconnects');
  await wait(300);
  check(await signs() === 0, 'again: the signs go');

  // ── the gauge schedule in Takeoff Standards: the note's Set It Up opens it ──
  list = await probs();
  check(list.some((p) => p.key === 'gauge:none'), 'the schedule taken out: the note again');
  await clickRow('gauge:none');
  await settle();
  check(await clickFix('Set It Up'), 'its fix: Set It Up');
  await page.waitForFunction(() => [...document.querySelectorAll('.drow > label')].some((l) => /W\.C\. class$/.test(l.textContent)), null, { timeout: 10000 });
  const rowsG = await ws(() => [...document.querySelectorAll('.drow > label')].filter((l) => /W\.C\. class$/.test(l.textContent)).map((l) => l.textContent));
  check(rowsG.length === 7 && rowsG[0] === '1/2" W.C. class', `Takeoff Standards has a gauge line for each pressure class (${rowsG.join(', ')})`);
  const bad = await ws(() => {
    const row = [...document.querySelectorAll('.drow')].find((r) => r.querySelector(':scope > label')?.textContent === '2" W.C. class');
    const i = row.querySelector('input');
    i.value = '24 to 30, 22'; i.dispatchEvent(new Event('input'));
    const ok = !i.classList.contains('bad');
    i.value = '24 to 30, 22 to 20'; i.dispatchEvent(new Event('input'));
    return { ok, bad: i.classList.contains('bad') };
  });
  check(bad.ok && bad.bad, 'a line that reads is taken, one that does not is marked');
  await page.keyboard.press('Escape'); await wait(300);

  // ── the panel shut when DRAWING is left ──
  await ws(() => window.jdcad.setWorkspace('design'));
  await wait(400);
  check(!(await panel()).shown, 'leaving DRAWING puts the panel away');

  const errs = h.logs.filter((l) => !/favicon|DevTools|WebGL|GPU stall|Download the React/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow82 threw: ${e.stack || e}`);
}
await h.close();
