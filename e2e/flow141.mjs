// 0.118.0 B3: bodies hidden in one drawing view. A made-up 6 ft x 4 ft steel skid (two 4 x 4 rails, a 1/4 in deck
// 75 in long): EDIT VIEW > Bodies hides the deck in the FRONT view - the view's top edge drops by the deck's thickness on
// the paper and the view stays put, the views projected from it follow, the deck's dimension is kept but not drawn
// (drawing_dimensions list says hidden_with_body), the browser row says "(1 hidden)"; the ISO view ticks the deck back
// on (a list of its own) and the parts list lists the deck again only then; right-click on the deck in the ISO view >
// Hide in This View, then Show All in View, one undo step each with undo / redo; the DXF leaves the hidden deck's
// dimension out; save and reopen keep it; no console errors.
import { launch } from './harness.mjs';
import fs from 'node:fs';

const h = await launch({ width: 1600, height: 960 });
const { page, check, near } = h;
const wait = (ms) => page.waitForTimeout(ms);
const ev = (fn, arg) => page.evaluate(fn, arg);
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
const ok = async (m, p, label = m) => { const r = await call(m, p); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const lastUndo = () => ev(() => window.jdcad.doc.history.undoStack.at(-1)?.label);
const settle = async () => { await wait(300); await ev(async () => { const w = window.jdcad.drawingWs; while (w._refreshing) await w._refreshing; }); await wait(300); };
const viewOf = (label) => ev((l) => { const v = window.jdcad.drawingWs.sheet.views.find((x) => x.label === l); return v ? JSON.parse(JSON.stringify(v)) : null; }, label);
const shownIn = (label) => ev((l) => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.label === l); return (w.viewData.get(v?.id)?.bodies || []).map((b) => b.id).sort(); }, label);
const rectOf = (label) => ev((l) => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.label === l); return v ? w.viewRect(v) : null; }, label);
const partsRows = () => ev(() => { const w = window.jdcad.drawingWs; const t = w.model.tables.find((x) => (x.kind || 'parts') === 'parts' || x.rows); return (t?.rows || []).map((r) => r.desc || r.name || r.cells?.join('|') || JSON.stringify(r)); });
const openEdit = async (label) => {
  await ev((l) => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.label === l); window.jdcad.runCommand('drawing.editItem', { id: v.id }); }, label);
  await page.waitForSelector('.modal .dw-edit', { timeout: 8000 }).catch(() => {});
};
const editRows = () => ev(() => [...document.querySelectorAll('.modal .dw-edit .drow > label')].map((l) => l.textContent));
const pickRows = () => ev(() => [...document.querySelectorAll('.modal .dw-edit .cfg-picklist .cfg-pick')].map((r) => ({ name: r.querySelector('span')?.textContent, on: r.querySelector('input').checked, off: r.querySelector('input').disabled, note: r.querySelector('.cfg-kind')?.textContent || '' })));
const bodiesSum = () => ev(() => { const row = [...document.querySelectorAll('.modal .dw-edit .drow')].find((r) => r.querySelector(':scope > label')?.textContent === 'Bodies'); return row?.querySelector('.dw-sub')?.textContent || ''; });
const tick = (name) => page.locator('.modal .dw-edit .cfg-picklist .cfg-pick', { has: page.locator('span', { hasText: new RegExp(`^${name}$`) }) }).locator('input').click();
/** A right-click on the paper at a point of a body in a view (its own snap point farthest from the other bodies'). */
const rightClickOn = async (label, bodyId) => {
  const at = await ev(([l, id]) => {
    const w = window.jdcad.drawingWs;
    const v = w.sheet.views.find((x) => x.label === l);
    const mine = w.snaps.pts.filter((s) => s.view === v.id && s.body === id);
    const others = w.snaps.pts.filter((s) => s.view === v.id && s.body !== id);
    let best = null, bd = -1;
    for (const s of mine) { const d = Math.min(9, ...others.map((o) => Math.hypot(o.q[0] - s.q[0], o.q[1] - s.q[1]))); if (d > bd) { bd = d; best = s.q; } }
    const r = w.paperEl.getBoundingClientRect();
    return best ? { x: r.left + best[0] * r.width / w.drawing.w, y: r.top + best[1] * r.height / w.drawing.h, clear: bd } : null;
  }, [label, bodyId]);
  if (!at) return null;
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await page.waitForSelector('.menu', { timeout: 5000 }).catch(() => {});
  await wait(200);
  return at;
};
const menuLabels = () => ev(() => [...document.querySelectorAll('.menu-item')].filter((e) => e.offsetParent).map((e) => e.querySelector('.mi-label')?.textContent || ''));
const clickMenu = (text) => ev((t) => { const it = [...document.querySelectorAll('.menu-item')].find((e) => e.offsetParent && e.textContent.includes(t)); if (it) it.click(); return !!it; }, text);

try {
  // ---------------------------------------------------------------- a made-up skid: the deck first (Body1), two rails under it
  const sk = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'd', corner: [-1.5, 0], size: [75, 48] }] }, 'the deck\'s outline');
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk?.sketch }, d1: '1/4 in', op: 'new' } }, 'the 1/4 in deck');
  const sk2 = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'r1', corner: [0, 0], size: [72, 4] }, { type: 'rectangle', id: 'r2', corner: [0, 44], size: [72, 4] }] }, 'the rails\' outlines');
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk2?.sketch }, d1: '-4 in', op: 'new' } }, 'two 4 x 4 rails under it');
  const bodies = await ev(() => [...window.jdcad.vp.bodies.values()].map((b) => ({ id: b.id, name: window.jdcad.doc.bodyState(b.id)?.name || b.name })));
  check(bodies.length === 3, `three bodies (${bodies.map((b) => b.name).join(', ')})`);
  const deck = bodies[0]?.id, deckName = bodies[0]?.name;
  const rail = bodies[1]?.id;
  await ok('create_drawing', { name: 'Skid', top: true, side: true, iso: true, parts_list: true }, 'the skid\'s drawing');
  await settle();
  const labels = await ev(() => window.jdcad.drawingWs.sheet.views.map((v) => v.label));
  check(['FRONT VIEW', 'TOP VIEW', 'SIDE VIEW', 'ISO VIEW'].every((l) => labels.includes(l)), `front, top, side, iso (${labels})`);
  check(JSON.stringify(await shownIn('FRONT VIEW')) === JSON.stringify(bodies.map((b) => b.id).sort()), 'FRONT shows all three');
  const parts0 = await partsRows();
  // the deck's length on the front view (75: no other edge is that long)
  const dim = await ok('drawing_dimensions', { action: 'add', dims: [{ view: 'FRONT VIEW', type: 'linear', a: [-1.5, 0, 0.25], b: [73.5, 0, 0.25], direction: 'horizontal', side: 'above' }] }, 'the deck\'s 75 on FRONT');
  void dim;
  await settle();
  const dimText = async () => ev(() => window.jdcad.drawingWs.model.dims.map((d) => (typeof d.text === 'string' ? d.text : Object.values(d.text || {}).join(''))));
  check((await dimText()).some((t) => /75/.test(t)), `the 75 is drawn (${await dimText()})`);
  const r0 = await rectOf('FRONT VIEW');
  const scale = await ev(() => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.label === 'FRONT VIEW'); return w.xfs.get(v.id).s; });

  // ---------------------------------------------------------------- EDIT VIEW > Bodies on FRONT: the deck hidden
  await openEdit('FRONT VIEW');
  const rows = await editRows();
  check(rows.indexOf('Bodies') === rows.indexOf('Tangent edges') + 1 && rows.indexOf('Bodies') < rows.indexOf('Label'), `a Bodies row after Tangent edges, before Label (${rows.join(', ')})`);
  const pr = await pickRows();
  check(pr.length === 3 && pr.every((r) => r.on && !r.off), `its list: every body, ticked (${JSON.stringify(pr)})`);
  check((await bodiesSum()) === '3 of 3 shown', `the row says 3 of 3 shown (${await bodiesSum()})`);
  await tick(deckName);
  check((await bodiesSum()) === '2 of 3 shown', `unticked: 2 of 3 shown (${await bodiesSum()})`);
  check((await pickRows()).find((r) => r.name === deckName)?.note === '1 annotation kept, not drawn', `the deck's row says its dimension is kept (${(await pickRows()).find((r) => r.name === deckName)?.note})`);
  const n0 = await ev(() => window.jdcad.doc.history.undoStack.length);
  await page.click('.modal .modal-foot .btn.primary');
  await settle();
  check(JSON.stringify((await viewOf('FRONT VIEW'))?.hideBodies) === JSON.stringify([deck]), `stored on the view: hideBodies [${(await viewOf('FRONT VIEW'))?.hideBodies}]`);
  check((await lastUndo()) === 'Edit view' && (await ev(() => window.jdcad.doc.history.undoStack.length)) === n0 + 1, `one undo step (${await lastUndo()})`);
  check(!(await shownIn('FRONT VIEW')).includes(deck), 'FRONT draws no deck');
  for (const l of ['TOP VIEW', 'SIDE VIEW', 'ISO VIEW']) check(!(await shownIn(l)).includes(deck) && (await shownIn(l)).includes(rail), `${l}, projected from it, follows (no deck, the rails)`);
  check(await ev((id) => window.jdcad.vp.bodies.get(id)?.visible !== false, deck), 'the deck is still shown in DESIGN');
  const r1 = await rectOf('FRONT VIEW');
  near(r1[1] - r0[1], 0.25 * scale, 0.004, 'on the paper the view\'s top edge drops by the deck (1/4 in at the view\'s scale)');
  near(r1[3], r0[3], 0.004, 'its bottom edge stays put (the view does not jump)');
  check(!(await dimText()).some((t) => /75/.test(t)), 'the deck\'s 75 is not drawn');
  check(await ev(() => window.jdcad.drawingWs.sheet.dims.length === 1), 'it is kept in the sheet');
  const list = await ok('drawing_dimensions', { action: 'list' }, 'drawing_dimensions list');
  check(list?.dimensions?.[0]?.hidden_with_body === true || list?.dims?.[0]?.hidden_with_body === true || JSON.stringify(list).includes('"hidden_with_body":true'), `list says hidden_with_body (${JSON.stringify(list).slice(0, 220)})`);
  const brow = await ev(() => [...document.querySelectorAll('.tree-row')].map((r) => r.textContent).find((t) => t.includes('FRONT VIEW')) || '');
  check(brow.includes('FRONT VIEW (1 hidden)'), `the browser's row says so (${brow})`);
  const parts1 = await partsRows();
  check(parts1.length === parts0.length - 1, `hidden in every view: the deck leaves the parts list (${parts0.length} -> ${parts1.length})`);
  // undo / redo
  await ev(() => window.jdcad.undo()); await settle();
  check((await viewOf('FRONT VIEW'))?.hideBodies === undefined && (await shownIn('FRONT VIEW')).includes(deck), 'undo: the deck is back on FRONT');
  await ev(() => window.jdcad.redo()); await settle();
  check(JSON.stringify((await viewOf('FRONT VIEW'))?.hideBodies) === JSON.stringify([deck]) && !(await shownIn('FRONT VIEW')).includes(deck), 'redo: hidden again');

  // ---------------------------------------------------------------- ISO ticks the deck back on: a list of its own
  await openEdit('ISO VIEW');
  check((await bodiesSum()) === '2 of 3 shown (as the parent view)', `ISO follows its parent (${await bodiesSum()})`);
  check((await pickRows()).find((r) => r.name === deckName)?.on === false, 'the deck unticked there');
  await tick(deckName);
  await page.click('.modal .modal-foot .btn.primary');
  await settle();
  check(JSON.stringify((await viewOf('ISO VIEW'))?.hideBodies) === '[]', `ISO has a list of its own: none hidden (${JSON.stringify((await viewOf('ISO VIEW'))?.hideBodies)})`);
  check((await shownIn('ISO VIEW')).includes(deck) && !(await shownIn('TOP VIEW')).includes(deck), 'ISO draws the deck, TOP still does not');
  check((await partsRows()).length === parts0.length, 'shown in one view: the deck is listed again');

  // ---------------------------------------------------------------- right-click > Hide in This View / Show All in View
  const at = await rightClickOn('ISO VIEW', deck);
  check(!!at, `a right-click on the deck in ISO (${JSON.stringify(at)})`);
  const m1 = await menuLabels();
  check(m1.some((t) => /Hide in This View/.test(t)) && !m1.some((t) => /Show All in View/.test(t)), `the menu offers Hide in This View, no Show All yet (${m1.join(' | ')})`);
  await clickMenu('Hide in This View');
  await settle();
  check(JSON.stringify((await viewOf('ISO VIEW'))?.hideBodies) === JSON.stringify([deck]) && !(await shownIn('ISO VIEW')).includes(deck), 'the deck hidden in ISO');
  check((await lastUndo()) === 'Hide in this view', `one undo step (${await lastUndo()})`);
  await rightClickOn('ISO VIEW', rail);
  const m2 = await menuLabels();
  check(m2.some((t) => /Show All in View/.test(t)), `now Show All in View (${m2.join(' | ')})`);
  await clickMenu('Show All in View');
  await settle();
  check(JSON.stringify((await viewOf('ISO VIEW'))?.hideBodies) === '[]' && (await shownIn('ISO VIEW')).includes(deck), 'Show All in View: the deck back in ISO');
  check((await lastUndo()) === 'Show all in view', `one undo step (${await lastUndo()})`);
  await ev(() => window.jdcad.undo()); await settle();
  check(!(await shownIn('ISO VIEW')).includes(deck), 'undo: hidden again');
  await ev(() => window.jdcad.redo()); await settle();
  check((await shownIn('ISO VIEW')).includes(deck), 'redo: shown');

  // ---------------------------------------------------------------- the DXF: the hidden deck's dimension left out
  {
    const file = '/tmp/flow141-skid.dxf';
    const dl = page.waitForEvent('download', { timeout: 20000 });
    const r = await call('export_drawing', { format: 'dxf', path: file, overwrite: true });
    const f = await dl.catch(() => null);
    const t = r?.ok && f ? fs.readFileSync(await f.path(), 'utf8').replace(/\r\n/g, '\n') : '';
    check(t.length > 0, `a DXF (${JSON.stringify(r).slice(0, 160)})`);
    check(!/\n\s*1\n[^\n]*75[^\n]*\n/.test(t.slice(t.indexOf('ENTITIES'))), 'it has no 75 (the deck\'s dimension, its body hidden in FRONT)');
    // shown again in FRONT: the 75 is in the DXF
    await ev(() => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.label === 'FRONT VIEW'); return w.edit('Edit view', () => { v.hideBodies = []; }); });
    await settle();
    const dl2 = page.waitForEvent('download', { timeout: 20000 });
    const r2 = await call('export_drawing', { format: 'dxf', path: file, overwrite: true });
    const f2 = await dl2.catch(() => null);
    const t2 = r2?.ok && f2 ? fs.readFileSync(await f2.path(), 'utf8').replace(/\r\n/g, '\n') : '';
    check(/\n\s*1\n[^\n]*75[^\n]*\n/.test(t2.slice(t2.indexOf('ENTITIES'))), 'the deck shown in FRONT: its 75 is in the DXF');
    await ev(() => window.jdcad.undo()); await settle();
  }

  // ---------------------------------------------------------------- save and reopen
  const saved = await ev(() => window.jdcad.doc.serialize());
  await ev(async (t) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(t)); }, saved);
  await wait(1200);
  const dwId = await ev(() => window.jdcad.doc.data.drawings?.[0]?.id);
  await ev(async (id) => { await window.jdcad.drawingWs.open(id, 0); }, dwId);
  await settle();
  check(JSON.stringify((await viewOf('FRONT VIEW'))?.hideBodies) === JSON.stringify([deck]) && JSON.stringify((await viewOf('ISO VIEW'))?.hideBodies) === '[]', 'reopened: FRONT hides the deck, ISO has its own list');
  check(!(await shownIn('FRONT VIEW')).includes(deck) && !(await shownIn('TOP VIEW')).includes(deck) && (await shownIn('ISO VIEW')).includes(deck), 'reopened: drawn the same');
  check(!(await dimText()).some((t) => /75/.test(t)), 'reopened: the 75 still not drawn');

  const errs = h.logs.filter((l) => !/favicon|DevTools|WebGL|GPU stall|Download the React/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow141 threw: ${e.stack || e}`);
}
await h.close();
