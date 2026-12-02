// 0.113.0 (c115d), as a person would on a part's shop drawing: a plate with a chamfered corner, a slot, two drilled holes
// and a tapped one, a block on it and an exploded arrangement. The DRAWING ribbon lists the new commands (SYMBOLS group,
// CREATE / DIMENSIONS / TEXT / TABLES menus). Hole and Thread Note on a hole (then Edit: every hole of its size, 2X);
// Weld Symbol (both sides, all around, a tail); Feature Control Frame hung on a dimension; Datum Identifier on an edge;
// Surface Texture; Edge Symbol; Chamfer Note on the chamfer's line; Tolerance (deviation) on a dimension, then Fits;
// Dimension across the slot's two arcs (its overall length); Hole Table tagged from an origin; Auxiliary View square to the
// chamfer; Break View (a dimension across it still reads the true length); Crop View; Exploded View; a field in Text;
// undo / redo as one step each; save and reopen; the drawing_symbols tool; no console errors.
import { launch } from './harness.mjs';

const h = await launch({ width: 1600, height: 960 });
const { page, check } = h;
const wait = (ms) => page.waitForTimeout(ms);
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
const ok = async (m, p, label = m) => { const r = await call(m, p); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
const run = (id, args) => page.evaluate(([id, args]) => { window.jdcad.runCommand(id, args); }, [id, args]);
const P = (q) => page.evaluate((q) => window.jdcad.drawingWs.toClient(q), q);
const clickP = async (q, { dbl = false } = {}) => {
  const c = await P(q);
  await page.mouse.move(c.x - 4, c.y - 4); await wait(50); await page.mouse.move(c.x, c.y); await wait(120);
  if (dbl) await page.mouse.dblclick(c.x, c.y); else await page.mouse.click(c.x, c.y);
  await wait(350);
};
const viewIdx = (label) => page.evaluate((l) => window.jdcad.drawingWs.sheet.views.findIndex((v) => v.label === l), label);
const VP = async (label, p) => page.evaluate(([l, p]) => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.label === l); return w.xfs.get(v.id).P(p); }, [label, p]);
const dlgRow = (label, group = null) => {
  const scope = group ? page.locator('.cmd-dialog .dgroup', { has: page.locator('.dgroup-head', { hasText: group }) }) : page.locator('.cmd-dialog');
  return scope.locator('.drow', { has: page.locator(':scope > label', { hasText: new RegExp(`^${label.replace(/[()]/g, '\\$&')}$`) }) }).first();
};
const type = async (label, v, group) => { const i = dlgRow(label, group).locator('input').first(); await i.fill(v); await wait(120); };
const choose = async (label, v, group) => { await dlgRow(label, group).locator('select').selectOption({ label: v }); await wait(150); };
const seg = async (label, b) => { await dlgRow(label).locator(`button[title="${b}"]`).click(); await wait(150); };
const tick = async (label, on, group) => { const cb = dlgRow(label, group).locator('input[type=checkbox]'); if ((await cb.isChecked()) !== on) await cb.click(); await wait(120); };
const okDlg = async () => { await page.click('.cmd-dialog .fpanel-foot .btn.primary'); await wait(800); };
const lastUndo = () => page.evaluate(() => window.jdcad.doc.history.undoStack.at(-1)?.label);
const symWords = (kind) => page.evaluate((k) => (window.jdcad.drawingWs.model.syms || []).filter((s) => s.kind === k).map((s) => s.prims.filter((p) => p.t === 'tx').map((p) => p.text).join(' ')), kind);
const sheet = () => page.evaluate(() => { const w = window.jdcad.drawingWs; return { dims: w.sheet.dims.map((d) => ({ id: d.id, kind: d.kind })), views: w.sheet.views.map((v) => ({ id: v.id, type: v.type, label: v.label, explode: !!v.explode, breaks: v.breaks?.length || 0, crop: !!v.cropShape })), tables: w.sheet.tables.map((t) => t.kind) }; });
const dimText = (id) => page.evaluate((id) => { const d = window.jdcad.drawingWs.model.dims.find((x) => x.id === id); const t = d?.text; return typeof t === 'string' ? t : t ? `${t.prefix}${t.whole}${t.num ? ` ${t.num}/${t.den}` : ''}${t.suffix}|${JSON.stringify(t.tol || null)}` : null; }, id);

try {
  // ---------------------------------------------------------------- the part
  const sk = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'polyline', id: 'plate', closed: true, points: [[0, 0], [6, 0], [6, 3.75], [5.75, 4], [0, 4]] }, { type: 'point', id: 'h1', at: [1, 1] }, { type: 'point', id: 'h2', at: [5, 1] }] }, 'a plate with a 1/4 chamfer on a corner');
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk?.sketch }, d1: '1/2 in', op: 'new' } }, 'the plate, 1/2 thick');
  await ok('add_feature', { command: 'hole', inputs: { points: { sketch: sk?.sketch, points: 'all' }, dia: '13/32 in', extent: 'all' } }, 'two 13/32 holes through');
  const sk2 = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'slot', id: 's', from: [2.5, 2.75], to: [3.5, 2.75], width: 0.5 }, { type: 'point', id: 't', at: [1, 3] }] }, 'a slot and a tapped hole\'s point');
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk2?.sketch, profile: 0 }, d1: '1/2 in', op: 'cut' } }, 'the slot cut through');
  await ok('add_feature', { command: 'hole', inputs: { points: { sketch: sk2?.sketch, points: ['t'] }, tap: 'tapped', threadType: 'unified', size: '3/8', designation: '3/8-16 UNC', extent: 'all', fullTap: true } }, 'a 3/8-16 tapped hole through');
  const sk3 = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'blk', corner: [4, 2], size: [1.5, 1] }] }, 'a block');
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk3?.sketch }, start: 'offset', offset: '1/2 in', d1: '1 in', op: 'new' } }, 'the block on the plate');
  await ok('explode', { action: 'auto' }, 'an exploded arrangement');
  await ok('create_drawing', { name: 'Plate' }, 'the plate\'s drawing');
  await wait(1500);
  await ok('drawing_dimensions', { action: 'auto' }, 'its dimensions');
  await wait(800);

  // ---------------------------------------------------------------- the ribbon
  const rib = await page.evaluate(() => {
    const g = document.querySelector('.tb-group[data-group="SYMBOLS"]');
    return { symbols: [...(g?.querySelectorAll('[data-cmd]') || [])].map((b) => b.dataset.cmd) };
  });
  check(['dw.fcf', 'dw.datum', 'dw.surface', 'dw.weld'].every((c) => rib.symbols.includes(c)), `the SYMBOLS group's buttons (${rib.symbols})`);
  await page.locator('.tb-group[data-group="CREATE"] .tb-group-label').first().click(); await wait(300);
  const createRows = await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item')].map((r) => (r.querySelector('.mi-label')?.textContent || r.textContent).trim()));
  await page.keyboard.press('Escape'); await wait(150);
  for (const l of ['Auxiliary View', 'Break View', 'Crop View', 'Exploded View']) check(createRows.includes(l), `CREATE lists ${l}`);
  const bad0 = (await sheet()).dims.length;

  // ---------------------------------------------------------------- Hole and Thread Note, then Edit: 2X
  const top = 'TOP VIEW', front = 'FRONT VIEW';
  await run('dw.holeNote'); await wait(400);
  const hq = await VP(top, [1 + 0.203125, 1]);
  await clickP(hq);
  await clickP([hq[0] - 1.4, hq[1] + 0.9]);
  await shot('130-holenote');
  await okDlg();
  check(await lastUndo() === 'Hole and thread note', 'Hole and Thread Note: one undo step');
  check((await symWords('holenote'))[0]?.replace(/\s+/g, '') === 'Ø.406THRU', `the note reads Ø.406 THRU (${await symWords('holenote')})`);
  const hn = (await sheet()).dims.find((d) => d.kind === 'holenote');
  await run('drawing.editItem', { id: hn.id }); await wait(500);
  // (0.115.0) Edit is the drawing's EDIT window (as Edit Dimension): its rows are the dialog's, a few choices a list
  await page.waitForSelector('.modal .dw-edit', { timeout: 8000 });
  check(await page.evaluate(() => [...document.querySelectorAll('.modal .mh-title')].pop()?.textContent === 'EDIT HOLE AND THREAD NOTE'), 'Edit: the EDIT HOLE AND THREAD NOTE window');
  await page.locator('.modal .dw-edit .drow', { has: page.locator(':scope > label', { hasText: /^Count$/ }) }).locator('select').selectOption({ label: 'Same Size (nX)' });
  await page.click('.modal .modal-foot .btn.primary'); await wait(800);
  check((await symWords('holenote'))[0]?.replace(/\s+/g, '') === '2XØ.406THRU', `Edit: every hole of its size, 2X (${await symWords('holenote')})`);
  check(await lastUndo() === 'Edit hole and thread note', 'the edit is one undo step');
  // the tapped hole's note: its drill, THRU and its thread from the feature
  await run('dw.holeNote'); await wait(400);
  const tq = await VP(top, [1 + 0.15, 3]);
  await clickP(tq);
  await clickP([tq[0] - 1.5, tq[1] - 0.6]);
  await okDlg();
  const tapped = (await symWords('holenote')).find((t) => /UNC/.test(t)) || '';
  check(/3\/8-16 UNC/.test(tapped) && /THRU/.test(tapped), `the tapped hole's note carries its thread (${tapped})`);

  // ---------------------------------------------------------------- Weld Symbol: both sides, all around, a tail
  await page.click('[data-cmd="dw.weld"]'); await wait(500);
  await type('Size', '5/16', 'ARROW SIDE');
  await page.locator('.cmd-dialog .dgroup-head', { hasText: 'OTHER SIDE' }).click(); await wait(200);
  await choose('Weld', 'Fillet', 'OTHER SIDE');
  await type('Size', '5/16', 'OTHER SIDE');
  await tick('Weld All Around', true);
  await type('Tail Note', 'GMAW');
  await clickP(await VP(front, [5, 0.5]));
  await clickP(await VP(front, [6.5, 2.4]));
  await shot('130-weld');
  await okDlg();
  const weld = await page.evaluate(() => window.jdcad.drawingWs.sheet.dims.find((d) => d.kind === 'weld'));
  check(weld?.arrow?.type === 'fillet' && weld?.other?.type === 'fillet' && weld.arrow.size === '5/16' && weld.allAround && weld.tail === 'GMAW' && weld.dir === 'right', `the weld symbol's record (${JSON.stringify(weld && { a: weld.arrow, o: weld.other, all: weld.allAround, tail: weld.tail, dir: weld.dir })})`);
  check((await symWords('weld'))[0]?.split(' ').filter((x) => x === '5/16').length === 2, `5/16 on both sides (${await symWords('weld')})`);
  check(await lastUndo() === 'Weld symbol', 'Weld symbol: one undo step');

  // ---------------------------------------------------------------- Feature Control Frame on a dimension
  const dim1 = await page.evaluate(() => { const w = window.jdcad.drawingWs; const d = w.model.dims.find((x) => x.kind === 'linear'); return d ? { id: d.id, at: d.at } : null; });
  await page.click('[data-cmd="dw.fcf"]'); await wait(500);
  await seg('Attach To', 'Dimension');
  await choose('Characteristic', 'Perpendicularity');
  await tick('Diameter Zone', false);
  await type('Tolerance', '.005');
  await choose('Modifier', 'None');
  await type('Primary Datum', 'A'); await type('Secondary Datum', ''); await type('Tertiary Datum', '');
  const dimHit = await page.evaluate((id) => { const w = window.jdcad.drawingWs; const g = w.paperEl.querySelector(`g[data-kind="dim"][data-id="${id}"] .dimtext`); const r = g.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, dim1.id);
  await page.mouse.move(dimHit.x, dimHit.y); await wait(150); await page.mouse.click(dimHit.x, dimHit.y); await wait(900);
  const fcf = await page.evaluate(() => window.jdcad.drawingWs.sheet.dims.find((d) => d.kind === 'fcf'));
  const fcfBox = await page.evaluate(() => { const w = window.jdcad.drawingWs; const s = w.model.syms.find((x) => x.kind === 'fcf'); return s?.bbox; });
  check(!!fcfBox && fcfBox[1] > dim1.at[1], `the frame sits under the dimension line (${fcfBox?.[1]} > ${dim1.at[1]})`);
  check(fcf?.dim === dim1.id && fcf.char === 'perpendicularity' && fcf.tol === '.005' && fcf.datums?.length === 1 && fcf.datums[0].l === 'A' && !fcf.dia && !fcf.mods, `the frame hangs on the dimension (${JSON.stringify(fcf && { dim: fcf.dim, char: fcf.char, tol: fcf.tol, dia: fcf.dia, mods: fcf.mods, datums: fcf.datums })})`);

  // ---------------------------------------------------------------- Datum Identifier on an edge; Surface Texture; Edge Symbol
  await page.click('[data-cmd="dw.datum"]'); await wait(500);
  await type('Letter', 'B');
  await clickP(await VP(front, [2, 0]));
  await clickP(await VP(front, [2, -1.2]));
  await okDlg();
  check((await symWords('datum')).includes('B'), `a datum B (${await symWords('datum')})`);
  await page.click('[data-cmd="dw.surface"]'); await wait(500);
  await type('Roughness (Ra)', '125');
  await choose('Lay', 'Perpendicular (⊥)');
  await clickP(await VP(front, [0.5, 0.5]));
  await clickP(await VP(front, [-0.8, 1.6]));
  await okDlg();
  check((await symWords('surface')).some((t) => t.includes('125')), `surface texture Ra 125 (${await symWords('surface')})`);
  await run('dw.edgeSym'); await wait(500);
  await choose('Edge', '± Either, within the size');
  await type('Size', '0.3');
  await clickP(await VP(front, [6, 0]));
  await clickP(await VP(front, [7, -1]));
  await okDlg();
  check((await symWords('edge')).some((t) => t.includes('±0.3')), `an edge symbol ±0.3 (${await symWords('edge')})`);

  // ---------------------------------------------------------------- Chamfer Note on the chamfer's line (top view)
  await run('dw.chamferNote'); await wait(500);
  await clickP(await VP(top, [5.875, 3.875]));
  await clickP(await VP(top, [7, 4.8]));
  await okDlg();
  check((await symWords('chamfer')).some((t) => t === '1/4 X 45°'), `the chamfer note reads 1/4 X 45° (${await symWords('chamfer')})`);

  // ---------------------------------------------------------------- Tolerance on a dimension: deviation, then a fit
  await page.evaluate((id) => { const w = window.jdcad.drawingWs; w.sel.clear(); w.sel.add(id); w.render(); }, dim1.id);
  await run('dw.tolerance'); await wait(500);
  await choose('Tolerance', 'Deviation');
  await type('Upper', '.005'); await type('Lower', '-.002');
  await shot('130-tolerance');
  await okDlg();
  check(/"up":"\+\.005","lo":"-\.002"/.test(await dimText(dim1.id)), `the dimension shows +.005 / -.002 (${await dimText(dim1.id)})`);
  check(await lastUndo() === 'Tolerance', 'Tolerance: one undo step');
  await run('dw.tolerance'); await wait(500);
  await choose('Tolerance', 'Fits'); await choose('Fit', 'H7/g6 (hole basis)'); await seg('Fit Member', 'Shaft'); await choose('Fit Shows', 'Class with deviations');
  await okDlg();
  check(/"cls":"H7\/g6"/.test(await dimText(dim1.id)), `a fit: H7/g6 with the shaft's deviations (${await dimText(dim1.id)})`);

  // ---------------------------------------------------------------- slot: the length across its two arcs
  const nDims = (await sheet()).dims.length;
  await run('dw.dim'); await wait(300);
  await clickP(await VP(top, [2.25, 2.75]));
  await clickP(await VP(top, [3.75, 2.75]));
  await clickP(await VP(top, [3, 4.8]));
  await page.keyboard.press('Escape'); await wait(300);
  const slot = await page.evaluate(() => { const w = window.jdcad.drawingWs; const d = w.sheet.dims.at(-1); const m = w.model.dims.find((x) => x.id === d.id); return { arcs: d.arcs, text: m?.text }; });
  check((await sheet()).dims.length === nDims + 1 && slot.arcs?.mode === 'max' && slot.text?.whole === '1' && slot.text?.num === '1' && slot.text?.den === '2', `the slot's overall length, 1 1/2 (${JSON.stringify(slot)})`);

  // ---------------------------------------------------------------- Hole Table
  await run('dw.holeTable'); await wait(400);
  await clickP(await VP(top, [3, 1.5]));
  await wait(300);
  await clickP(await VP(top, [0, 0]));
  await clickP([0.8, 7.4]);
  await okDlg();
  const ht = await page.evaluate(() => { const w = window.jdcad.drawingWs; const t = w.sheet.tables.find((x) => x.kind === 'holes'); return w.model.tables.find((x) => x.id === t?.id)?.rows || null; });
  check(ht?.length === 3, `the hole table lists the three holes (${JSON.stringify(ht)})`);
  check(ht?.some((r) => r.x === '1.000' && r.y === '1.000' && r.size === 'Ø.406' && r.depth === 'THRU') && ht?.some((r) => /3\/8-16 UNC/.test(r.thread)), 'X / Y from the corner, sizes, THRU and the thread');
  check(ht && new Set(ht.map((r) => r.tag[0])).size === 2, `tagged by size: two letters (${ht?.map((r) => r.tag)})`);

  // ---------------------------------------------------------------- Auxiliary View square to the chamfer
  const v0 = (await sheet()).views.length;
  await run('dv.aux'); await wait(300);
  await clickP(await VP(top, [3, 2]));
  await clickP(await VP(top, [5.875, 3.875]));
  await clickP(await VP(top, [9, 7]));
  await wait(1200);
  const aux = (await sheet()).views.find((v) => v.type === 'aux');
  check(!!aux && (await sheet()).views.length === v0 + 1, `an auxiliary view (${JSON.stringify(aux)})`);
  const auxDrawn = await page.evaluate((id) => (window.jdcad.drawingWs.model.views.find((v) => v.id === id)?.curves?.visible || []).length, aux?.id);
  check(auxDrawn > 0, `it is drawn (${auxDrawn} lines)`);
  check(await lastUndo() === 'Auxiliary view', 'Auxiliary view: one undo step');

  // ---------------------------------------------------------------- Break View: a dimension across it keeps the true length
  const overall = await page.evaluate(() => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.label === 'FRONT VIEW'); const d = w.model.dims.find((m) => { const s = w.sheet.dims.find((x) => x.id === m.id); return s?.view === v.id && m.kind === 'linear' && m.text?.whole === '6'; }); return d ? { id: d.id, ax: d.a[0], bx: d.b[0] } : null; });
  const clearSel = () => page.evaluate(() => { const w = window.jdcad.drawingWs; w.sel.clear(); w.render(); });
  await clearSel();
  await run('dv.break'); await wait(300);
  await clickP(await VP(front, [3, 0.25]));
  await clickP(await VP(front, [2, 0.25]));
  await clickP(await VP(front, [4, 0.25]));
  await okDlg();
  const after = await page.evaluate((id) => { const w = window.jdcad.drawingWs; const d = w.model.dims.find((m) => m.id === id); return d ? { whole: d.text?.whole, ax: d.a[0], bx: d.b[0] } : null; }, overall?.id);
  check((await sheet()).views.find((v) => v.label === front)?.breaks === 1, 'the front view has a break');
  check(!overall || (after?.whole === '6' && after.bx - after.ax < overall.bx - overall.ax - 0.1), `across the break the dimension still reads 6, drawn shorter (${JSON.stringify({ overall, after })})`);
  check((await page.evaluate(() => (window.jdcad.drawingWs.model.syms || []).filter((s) => s.kind === 'viewextra').length)) >= 1, 'its break lines are drawn');

  // ---------------------------------------------------------------- Crop View on the iso view
  await clearSel();
  await run('dv.cropView'); await wait(300);
  const iso = await page.evaluate(() => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.side === 'iso-tr'); return v ? { id: v.id, r: w.viewRect(v) } : null; });
  await clickP([(iso.r[0] + iso.r[2]) / 2, (iso.r[1] + iso.r[3]) / 2]);
  await clickP([iso.r[0] + 0.1, iso.r[1] + 0.1]);
  await clickP([(iso.r[0] + iso.r[2]) / 2, (iso.r[1] + iso.r[3]) / 2]);
  await tick('Show Boundary', true);
  await okDlg();
  check((await page.evaluate((id) => !!window.jdcad.drawingWs.sheet.views.find((v) => v.id === id)?.cropShape, iso.id)), 'the iso view is cropped');

  // ---------------------------------------------------------------- Exploded View
  await page.evaluate(() => window.jdcad.drawingWs.addSheet());
  await wait(800);
  await run('dv.exploded'); await wait(800);
  await clickP([8.5, 5]);
  await okDlg();
  await wait(1200);
  const ex = (await sheet()).views.find((v) => v.explode);
  check(!!ex, 'an exploded view on sheet 2');
  const trails = await page.evaluate(() => (window.jdcad.drawingWs.model.syms || []).filter((s) => s.kind === 'viewextra').reduce((n, s) => n + s.prims.length, 0));
  check(trails >= 1, `its trails (${trails})`);

  // ---------------------------------------------------------------- a field in Text
  await run('dw.text'); await wait(300);
  await clickP([2, 2]);
  await page.locator('.modal textarea').fill('PART ');
  await page.locator('.modal .drow', { hasText: 'Field' }).locator('select').selectOption({ label: 'Design Name' });
  await wait(150);
  await page.click('.modal .btn.primary'); await wait(600);
  await page.keyboard.press('Escape'); await wait(200);
  const note = await page.evaluate(() => { const w = window.jdcad.drawingWs; const n = w.sheet.notes.at(-1); return { raw: n?.text, shown: w.model.notes.find((x) => x.id === n?.id)?.text, name: window.jdcad.doc.name }; });
  check(note.raw === 'PART {DESIGN}' && note.shown === `PART ${note.name}`, `the field fills from the design (${JSON.stringify(note)})`);

  // ---------------------------------------------------------------- undo / redo
  await page.evaluate(() => window.jdcad.drawingWs.setSheet(0)); await wait(800);
  const before = (await sheet()).views.find((v) => v.label === front)?.breaks;
  const crop0 = (await sheet()).views.find((v) => v.crop);
  check(before === 1 && !!crop0, 'sheet 1 again: break and crop');
  // ---------------------------------------------------------------- the AI tool
  const listed = await ok('drawing_symbols', { action: 'list', sheet: 1 }, 'drawing_symbols list');
  check(listed?.symbols?.some((s) => s.kind === 'weld') && listed?.tables?.length === 1, `it lists the weld and the hole table (${listed?.symbols?.map((s) => s.kind)})`);
  const aiw = await ok('drawing_symbols', { action: 'weld', view: 'SIDE VIEW', point: [6, 2, 0.5], fields: { arrow: { type: 'v', size: '3/8', angle: '60', root: '1/8' }, field: true } }, 'drawing_symbols weld');
  check(!!aiw?.added && aiw.symbols.find((s) => s.id === aiw.added)?.text?.includes('60°'), 'the AI\'s weld: a V-groove at 60°');
  const bad = await call('drawing_symbols', { action: 'weld', view: 'SIDE VIEW', point: [6, 2, 0.5], fields: { arrow: { type: 'fillet', pitch: '6' } } });
  check(!bad.ok && /a pitch goes with a length/.test(bad.error), `a refusal says what to fix (${bad.error})`);
  await page.evaluate(() => window.jdcad.undo()); await wait(500);
  check(!(await page.evaluate(() => window.jdcad.drawingWs.sheet.dims.some((d) => d.kind === 'weld' && d.arrow?.type === 'v'))), 'undo takes the AI\'s weld away');
  await page.evaluate(() => window.jdcad.redo()); await wait(500);
  check(await page.evaluate(() => window.jdcad.drawingWs.sheet.dims.some((d) => d.kind === 'weld' && d.arrow?.type === 'v')), 'redo puts it back');

  // ---------------------------------------------------------------- save and reopen
  const st0 = await sheet();
  const syms0 = (await page.evaluate(() => (window.jdcad.drawingWs.model.syms || []).map((s) => s.kind).sort()));
  const saved = await page.evaluate(() => window.jdcad.doc.serialize());
  await page.evaluate(async (t) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(t)); }, saved);
  await wait(1500);
  const dwId = await page.evaluate(() => window.jdcad.doc.data.drawings?.[0]?.id);
  await page.evaluate(async (id) => { await window.jdcad.drawingWs.open(id, 0); }, dwId);
  await wait(2000);
  const st1 = await sheet();
  const syms1 = (await page.evaluate(() => (window.jdcad.drawingWs.model.syms || []).map((s) => s.kind).sort()));
  check(JSON.stringify(st1.dims.map((d) => d.kind)) === JSON.stringify(st0.dims.map((d) => d.kind)) && st1.views.length === st0.views.length, `reopened: the same symbols, notes and views (${st1.dims.length} / ${st1.views.length})`);
  check(JSON.stringify(syms1) === JSON.stringify(syms0), `drawn the same (${syms1})`);
  void bad0; void viewIdx;
  const errs = h.logs.filter((l) => !/Insecure Content-Security-Policy|DevTools|GPU stall|swiftshader|WebGL/i.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  console.error(e);
  check(false, `flow130 threw: ${e.message}`);
}
await h.close();
