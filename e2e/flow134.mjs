// flow134 (0.113.0, c118f): surface modeling clicked through as a person would. The SURFACE tab is opened and each
// command run from its ribbon menu (CREATE / MODIFY / INSPECT), its picks clicked in the canvas or on the browser's
// rows, its values typed, OK pressed; then the model is checked (surface bodies by area, solids by volume) and the step
// is one undo step. Covered:
//   - CREATE: Extrude (an open arc), Patch (a rectangle, chain-picked; a tube's two open ends), Revolve, Sweep, Loft,
//     Ruled, Offset, Boundary Fill (cells ticked), Flat Development (+ its Export DXF menu row)
//   - MODIFY: Trim (a sketch line; the side clicked), Untrim, Extend, Unstitch, Stitch (back to a solid), Reverse
//     Normal, Thicken (a surface to a solid), Delete Face (left open)
//   - INSPECT: Zebra, Curvature Map, Curvature Comb, Draft Analysis, Isocurve Analysis, Minimum Radius: each in the
//     browser's Analysis folder, its eye hides it, a double-click edits it
//   - Edit a surface step from the timeline; save and open again (the same bodies, the analyses kept); Ctrl+K lists
//     the commands; no console errors
// Base sketches are made through the AI-control tools, as other flows do.
import { launch } from './harness.mjs';

const h = await launch();
const { page, check, near } = h;
const call = async (method, params = {}) => { const r = await page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]); if (!r.ok) throw new Error(`${method}: ${r.error}`); return r.result; };
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
const settle = async () => { await ev(() => window.jdcad.automation.settle?.()); await wait(300); };
const undoTop = () => ev(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const screen = (p) => ev((q) => { const a = window.jdcad; const s = a.vp.toScreen(q); const r = a.vp.renderer.domElement.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
async function clickAt(p) { const s = await screen(p); await page.mouse.move(s.x, s.y, { steps: 3 }); await wait(200); await page.mouse.click(s.x, s.y); await wait(500); }
async function fromMenu(group, label) {
  await page.click(`.tb-group[data-group="${group}"] .tb-group-label`);
  await wait(250);
  await page.locator('.menu .menu-item', { hasText: new RegExp(`^\\s*${label}\\s*$`) }).first().click();
  await page.waitForFunction(() => !!window.jdcad.command?.dlg, null, { timeout: 30000 });
  await wait(400);
}
const inp = (id) => `window.jdcad.command.dlg.inputs.get(${JSON.stringify(id)})`;
const typeVal = (id, expr) => ev(([i, x]) => { const n = window.jdcad.command.dlg.inputs.get(i); n.el.focus(); n.el.value = x; n.el.dispatchEvent(new Event('input')); }, [id, expr]);
const choose = (id, v) => ev(([i, x]) => { const n = window.jdcad.command.dlg.inputs.get(i); const sel = n.row.querySelector('select'); sel.value = x; sel.dispatchEvent(new Event('change')); }, [id, v]);
const tick = (id, on) => ev(([i, x]) => { const n = window.jdcad.command.dlg.inputs.get(i); const cb = n.row.querySelector('input[type=checkbox]'); if (cb.checked !== x) cb.click(); }, [id, on]);
const box = async (id) => { await ev((i) => window.jdcad.command.dlg.inputs.get(i).el.click(), id); await wait(150); };
const picks = (id) => ev((i) => window.jdcad.command.dlg.inputs.get(i).items.length, id);
void inp;
async function ok(label) {
  await page.waitForFunction(() => window.jdcad.command?.dlg?.allValid(), null, { timeout: 30000 }).catch(() => {});
  const msg = await ev(() => window.jdcad.command?.dlg?.msgEl?.textContent || '');
  check(await ev(() => !!window.jdcad.command?.dlg?.allValid()), `${label}: OK is on (${msg})`);
  await page.click('.cmd-dialog .fpanel-foot .btn.primary');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 90000 }).catch(() => {});
  await settle();
}
const lastStep = () => ev(() => { const a = window.jdcad; const f = a.doc.features[a.doc.marker - 1]; const s = a.regen.status.get(f.id); return { id: f.id, type: f.type, name: f.name, status: s?.status, message: s?.message || '', created: s?.result?.created || [], modified: s?.result?.modified || [] }; });
const props = (id) => ev(async (b) => { const a = window.jdcad; return a.kernel.call('massProps', { index: a.doc.marker - 1, bodyId: b }); }, id);
const kindOf = (id) => ev((b) => window.jdcad.bodyList.find((x) => x.id === b)?.kind, id);
const rowOf = async (id) => { const r = await ev((b) => { const el = document.querySelector(`#browser .tree-row[data-body="${b}"]`); el?.scrollIntoView({ block: 'nearest' }); const q = el?.getBoundingClientRect(); return q ? { x: q.left + q.width / 2, y: q.top + q.height / 2 } : null; }, id); return r; };
async function clickRow(id) { const r = await rowOf(id); if (r) { await page.mouse.click(r.x, r.y); await wait(400); } return !!r; }
const step = async (label, what) => {
  const s = await lastStep();
  check(s.status === 'ok' || s.status === 'warn', `${label}: built (${s.status} ${s.message})`);
  check((await undoTop()) === what, `${label}: one undo step "${await undoTop()}"`);
  return s;
};

try {
  // ---------------------------------------------------------------- sketches (made through the AI tools)
  await call('create_sketch', { plane: 'XZ', name: 'Arc', geometry: [{ type: 'arc', id: 'a', center: [0, 0], start: [3, 0], end: [-3, 0] }] });
  await call('create_sketch', { plane: 'XY', name: 'Lid', geometry: [{ type: 'rectangle', corner: [6, -2], size: [4, 4] }] });
  await call('create_sketch', { plane: 'XY', name: 'Ring', geometry: [{ type: 'circle', id: 'c', center: [16, 0], radius: 1.5 }] });
  await call('create_sketch', { plane: 'XY', name: 'Cut', geometry: [{ type: 'line', id: 'cut', from: [1.5, -6], to: [1.5, 6] }] });
  await call('create_sketch', { plane: 'XY', name: 'SwProf', geometry: [{ type: 'circle', id: 'p', center: [24, 0], radius: 0.4 }] });
  await call('create_sketch', { plane: 'XZ', name: 'SwPath', geometry: [{ type: 'line', id: 'path', from: [24, 0], to: [24, 5] }] });
  await call('add_feature', { command: 'plane.offset', inputs: { base: 'XY', d: '3 in' } });
  await call('create_sketch', { plane: 'XY', name: 'Sec1', geometry: [{ type: 'circle', id: 's1', center: [30, 0], radius: 1 }] });
  await call('create_sketch', { plane: { plane: 'Plane1' }, name: 'Sec2', geometry: [{ type: 'circle', id: 's2', center: [30, 0], radius: 2 }] });
  await call('create_sketch', { plane: 'XZ', name: 'RevS', geometry: [{ type: 'line', id: 'ax', from: [40, 0], to: [40, 4] }, { type: 'line', id: 'pr', from: [42, 0], to: [43, 3] }] });
  await call('set_view', { view: 'home' });
  await settle();

  // ---------------------------------------------------------------- the SURFACE tab
  await page.locator('.tb-tabs > *', { hasText: /^\s*SURFACE\s*$/ }).first().click();
  await wait(400);
  check(await ev(() => [...document.querySelectorAll('.tb-group')].some((g) => g.dataset.group === 'CREATE') && !!document.querySelector('[data-cmd="surf.extrude"]')), 'the SURFACE tab shows Extrude in CREATE');
  const tabs = await ev(() => [...document.querySelectorAll('.tb-tabs > *')].map((t) => t.textContent.trim()));
  check(tabs.indexOf('SURFACE') === tabs.indexOf('SOLID') + 1, `SURFACE right after SOLID (${tabs.join(' ')})`);

  // ---------------------------------------------------------------- Extrude an open arc
  await fromMenu('CREATE', 'Extrude');
  await clickAt([0, 0, 3]);
  check(await picks('profiles') === 1, 'Extrude: the arc picked');
  await choose('mode', 'symmetric');
  await typeVal('d1', '8 in');
  await ok('Extrude');
  const ex = await step('Extrude', 'Extrude');
  const arcBody = ex.created[0];
  check(await kindOf(arcBody) === 'surface', 'Extrude made a surface body');
  near((await props(arcBody)).area, Math.PI * 3 * 8, 1e-4, 'the half pipe surface\'s area');
  check(await ev((b) => document.querySelector(`#browser .tree-row[data-body="${b}"] .ti`)?.innerHTML.length > 50, arcBody), 'the surface listed with its own icon');

  // ---------------------------------------------------------------- Trim it with a sketch line, the left side clicked off
  await fromMenu('MODIFY', 'Trim');
  await clickAt([1.5, -5, 0]);
  check(await picks('tool') === 1, 'Trim: the line picked as the tool');
  await box('remove');
  await clickAt([-3 * Math.cos(Math.PI / 6), 0, 3 * Math.sin(Math.PI / 6)]);
  check(await picks('remove') === 1, 'Trim: the piece to take off clicked');
  await ok('Trim');
  await step('Trim', 'Trim');
  const trimmed = (await props(arcBody)).area;
  near(trimmed, 3 * (Math.PI / 3) * 8, 1e-3, 'the arc cut back at the line (60 degrees of it left)');
  check((await props(arcBody)).bbox.min[0] > 1.4, 'what lies left of the line went');

  // ---------------------------------------------------------------- Untrim it
  await fromMenu('MODIFY', 'Untrim');
  await clickAt([2.9, 0, Math.sqrt(9 - 2.9 * 2.9)]);
  check(await picks('faces') === 1, 'Untrim: the face picked');
  await ok('Untrim');
  await step('Untrim', 'Untrim');
  check((await props(arcBody)).area > trimmed + 1, 'the face back to its whole surface');

  // ---------------------------------------------------------------- Patch a rectangle (one click picks its chain)
  await fromMenu('CREATE', 'Patch');
  await clickAt([8, -2, 0]);
  check(await picks('boundary') === 4, `Patch: one click picks the rectangle's four lines (${await picks('boundary')})`);
  await ok('Patch');
  const pa = await step('Patch', 'Patch');
  const lid = pa.created[0];
  near((await props(lid)).area, 16, 1e-6, 'the patch fills the rectangle');

  // ---------------------------------------------------------------- Extend its right edge, Ruled off its left edge
  await fromMenu('MODIFY', 'Extend');
  await clickAt([10, 0.5, 0]);
  check(await picks('edges') === 1, 'Extend: the edge picked');
  await typeVal('d', '1 in');
  await ok('Extend');
  await step('Extend', 'Extend');
  near((await props(lid)).area, 20, 1e-4, 'the patch carried on 1 in');
  await fromMenu('CREATE', 'Ruled');
  await clickAt([6, 0.5, 0]);
  await choose('type2', 'normal');
  await typeVal('d', '1 in');
  await ok('Ruled');
  const ru = await step('Ruled', 'Ruled');
  near((await props(ru.created[0])).area, 4, 1e-4, 'a 4 x 1 strip square to the patch');

  // ---------------------------------------------------------------- Offset the patch, Thicken the offset, Reverse Normal
  await fromMenu('CREATE', 'Offset');
  await clickAt([9, 1, 0]);
  await typeVal('d', '1/2 in');
  await ok('Offset');
  const of = await step('Offset', 'Offset');
  const offBody = of.created[0];
  near(Math.abs((await props(offBody)).bbox.min[2]), 0.5, 1e-4, 'the copy 1/2 in off the patch');
  await fromMenu('MODIFY', 'Thicken');
  const oz = (await props(offBody)).bbox.min[2];
  await clickAt([9, 1, oz]);
  await typeVal('t', '1/8 in');
  await ok('Thicken');
  const th = await step('Thicken', 'Thicken');
  check(await kindOf(th.created[0]) === 'solid', 'Thicken made a solid from the surface');
  near((await props(th.created[0])).volume, (await props(offBody)).area * 0.125, 1e-4, 'a 1/8 plate the size of the surface');
  await fromMenu('MODIFY', 'Reverse Normal');
  await clickRow(offBody);
  await ok('Reverse Normal');
  await step('Reverse Normal', 'Reverse Normal');
  await ev(() => window.jdcad.undo());
  await settle();
  check(!(await ev(() => window.jdcad.doc.features.some((f) => f.type === 'reverseNormal'))), 'Ctrl+Z takes Reverse Normal back');

  // ---------------------------------------------------------------- the ring: Extrude, two patches, Boundary Fill, Flat Development
  await fromMenu('CREATE', 'Extrude');
  await clickAt([17.5, 0, 0]);
  await typeVal('d1', '4 in');
  await ok('Extrude (ring)');
  const tube = (await step('Extrude (ring)', 'Extrude')).created[0];
  // (0.116.0 m116) a tube's two open rims are edges the AI finds and picks (only its seam is left out)
  {
    const tname = await ev((b) => window.jdcad.doc.bodyState(b)?.name, tube);
    const fg = await call('find_geometry', { body: tname, kind: 'edge' });
    const list = fg.items || fg.edges || [];
    check(list.length === 2 && list.every((e) => e.type === 'CIRCLE'), `find_geometry lists the tube's two rims (${list.map((e) => e.type).join(', ')})`);
  }
  await fromMenu('CREATE', 'Patch');
  await clickAt([17.5, 0, 4]);
  await ok('Patch (top)');
  const top = (await step('Patch (top)', 'Patch')).created[0];
  await fromMenu('CREATE', 'Patch');
  await clickAt([16, -1.5, 0]);
  await ok('Patch (bottom)');
  const bottom = (await step('Patch (bottom)', 'Patch')).created[0];
  await fromMenu('CREATE', 'Boundary Fill');
  for (const id of [tube, top, bottom]) await clickRow(id);
  check(await picks('tools') === 3, `Boundary Fill: three tools from the browser (${await picks('tools')})`);
  await page.waitForFunction(() => document.querySelectorAll('.cmd-dialog .ac-list input[type=checkbox]').length > 0, null, { timeout: 60000 }).catch(() => {});
  const cells = await ev(() => document.querySelectorAll('.cmd-dialog .ac-list input[type=checkbox]').length);
  check(cells === 1, `one cell listed (${cells})`);
  await page.locator('.cmd-dialog .ac-list input[type=checkbox]').first().click();
  await wait(400);
  await ok('Boundary Fill');
  const bf = await step('Boundary Fill', 'Boundary Fill');
  near((await props(bf.created[0])).volume, Math.PI * 1.5 * 1.5 * 4, 1e-4, 'the cell made a solid');
  // (0.116.0 m116) the AI's Boundary Fill takes a solid and a construction plane as tools (it waits for the cells)
  {
    const solidName = await ev((b) => window.jdcad.doc.bodyState(b)?.name, bf.created[0]);
    const pl = (await call('add_feature', { command: 'plane.offset', inputs: { base: 'XY', d: '1 in' } }))?.feature?.name;
    let made = null, err = null;
    try { made = await call('add_feature', { command: 'surf.boundaryFill', inputs: { tools: [solidName, pl], all: true, op: 'new' } }); } catch (e) { err = e.message; }
    const vols = [];
    for (const n of made?.bodies_created || []) vols.push((await call('get_body', { body: n })).volume_in3);
    near(vols.reduce((a, v) => a + v, 0), Math.PI * 1.5 * 1.5 * 4, 1e-3, `AI Boundary Fill of a solid cut by a plane: its two cells filled (${vols.join(' + ') || err}) `);
    const cellsN = await ev((n) => window.jdcad.kernel.call('surfaceAnalysis', { index: window.jdcad.doc.marker - 1, what: 'cells', tools: window.jdcad.doc.data.features.filter((f) => f.type === 'boundaryFill').at(-1)?.tools || [] }).then((r) => r.cells.length).catch(() => -1), null);
    check(cellsN === 2, `the plane splits the solid into two cells (${cellsN})`);
    if (made) { await ev(() => window.jdcad.undo()); await settle(); }
    await ev(() => window.jdcad.undo()); await settle();
  }
  await fromMenu('CREATE', 'Flat Development');
  await clickRow(tube);
  await ok('Flat Development');
  const fd = await step('Flat Development', 'Flat Development');
  const fb = (await props(fd.created[0])).bbox;
  near(fb.max[0] - fb.min[0], 2 * Math.PI * 1.5, 1e-4, 'the tube rolled out: its circumference');
  near(fb.max[2] - fb.min[2], 0, 1e-9, 'laid flat on XY');
  const menuRows = await ev(async (b) => { const a = window.jdcad; return a.bodyMenuExtras.flatMap((fn) => fn(b, a.bodyList.find((x) => x.id === b)) || []).map((r) => r.label).filter(Boolean); }, fd.created[0]);
  check(menuRows.includes('Export DXF…'), `the flat piece's menu has Export DXF… (${menuRows})`);
  // (0.116.0 m116) the dialog's Layout (Cross by default); the DXF in LINE entities; the AI's flat_dxf takes the flat piece
  check(await ev(() => window.jdcad.doc.data.features.filter((f) => f.type === 'developSurface').at(-1)?.layout) === 'cross', 'Flat Development: Layout Cross by default');
  const fdx = await ev((b) => window.jdcad.flatSurfaceDXF(b).then((r) => r.counts), fd.created[0]);
  check(fdx.LINE >= 4 && !fdx.POLYLINE, `the flat piece's DXF: LINE entities, no point chains (${JSON.stringify(fdx)})`);
  {
    const fname = await ev((b) => window.jdcad.doc.bodyState(b)?.name, fd.created[0]);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }).catch(() => null), call('export', { format: 'flat_dxf', body: fname, path: 'C:\\temp\\flat-tube.dxf', overwrite: true }).catch((e) => console.log(`INFO flat_dxf: ${e.message}`))]);
    check(!!dl, `AI export flat_dxf of a Flat Development writes its DXF (${dl?.suggestedFilename()})`);
  }

  // ---------------------------------------------------------------- Sweep, Loft, Revolve
  await fromMenu('CREATE', 'Sweep');
  await clickAt([24.4, 0, 0]);
  await box('path');
  await clickAt([24, 0, 2.5]);
  await ok('Sweep');
  const sw = await step('Sweep', 'Sweep');
  near((await props(sw.created[0])).area, 2 * Math.PI * 0.4 * 5, 1e-3, 'a tube 5 in along the path');
  await fromMenu('CREATE', 'Loft');
  await clickAt([31, 0, 0]);
  await clickAt([32, 0, 3]);
  await ok('Loft');
  const lo = await step('Loft', 'Loft');
  near((await props(lo.created[0])).area, Math.PI * 3 * Math.hypot(1, 3), 1e-3, 'the loft between the circles');
  await fromMenu('CREATE', 'Revolve');
  await clickAt([42.5, 0, 1.5]);
  await box('axis');
  await clickAt([40, 0, 2]);
  await ok('Revolve');
  const rv = await step('Revolve', 'Revolve');
  near((await props(rv.created[0])).area, Math.PI * (2 + 3) * Math.hypot(1, 3), 1e-3, 'the cone revolved full');

  // ---------------------------------------------------------------- a block: Unstitch, Stitch back; another: Delete Face
  await call('create_sketch', { plane: 'XY', name: 'Blocks', geometry: [{ type: 'rectangle', corner: [48, -1], size: [2, 2] }, { type: 'rectangle', corner: [53, -1], size: [2, 2] }] });
  await call('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Blocks', region: 'all' }, d1: '2 in', op: 'new' } });
  await settle();
  const blocks = await ev(() => window.jdcad.bodyList.filter((b) => b.kind === 'solid').map((b) => b.id).slice(-2));
  await fromMenu('MODIFY', 'Unstitch');
  await clickRow(blocks[0]);
  await ok('Unstitch');
  const us = await step('Unstitch', 'Unstitch');
  const six = [...us.modified, ...us.created];
  check(six.length === 6, `Unstitch: six surfaces (${six.length})`);
  await fromMenu('MODIFY', 'Stitch');
  for (const id of six) await clickRow(id);
  check(await picks('bodies') === 6, `Stitch: the six picked from the browser (${await picks('bodies')})`);
  await ok('Stitch');
  const sti = await step('Stitch', 'Stitch');
  check(await kindOf(sti.modified[0]) === 'solid', 'Stitch closed them back into a solid');
  near((await props(sti.modified[0])).volume, 8, 1e-6, 'the block again');
  await fromMenu('MODIFY', 'Delete Face');
  await clickAt([54, 0, 2]);
  await ok('Delete Face');
  await step('Delete Face', 'Delete Face');
  check(await kindOf(blocks[1]) === 'surface', 'Delete Face left the block open, a surface');

  // ---------------------------------------------------------------- edit a surface step from the timeline
  const exId = await ev(() => window.jdcad.doc.features.find((f) => f.type === 'surfExtrude' && f.name === 'Extrude1')?.id || window.jdcad.doc.features.find((f) => f.type === 'surfExtrude').id);
  await page.dblclick(`.tl-item[data-id="${exId}"]`);
  await page.waitForFunction(() => !!window.jdcad.command?.dlg, null, { timeout: 30000 });
  await wait(500);
  check(await picks('profiles') === 1, 'Edit: the arc is in its box again');
  await typeVal('d1', '10 in');
  await ok('Edit Extrude');
  check(/^Edit /.test(await undoTop()), `the edit is one undo step (${await undoTop()})`);

  // ---------------------------------------------------------------- INSPECT: every analysis, in the Analysis folder
  const runAn = async (label, pick) => { await fromMenu('INSPECT', label); await pick(); await wait(600); await ok(label); };
  await runAn('Zebra', () => clickRow(rv.created[0]));
  await runAn('Curvature Map', () => clickRow(lo.created[0]));
  await runAn('Curvature Comb', () => clickAt([17.5, 0, 4]));
  await runAn('Draft Analysis', () => clickRow(blocks[0]));
  await runAn('Isocurve Analysis', () => clickRow(lo.created[0]));
  await runAn('Minimum Radius', () => clickRow(tube));
  const ans = await ev(() => (window.jdcad.doc.data.analyses || []).map((a) => `${a.type}:${a.name}`));
  check(ans.length === 6, `six analyses kept (${ans.join(', ')})`);
  const folder = await ev(() => [...document.querySelectorAll('#browser .tree-row')].map((r) => r.textContent.trim()));
  check(folder.includes('Analysis') && folder.includes('Zebra1') && folder.includes('MinimumRadius1'), 'the browser lists them in Analysis');
  check(await ev(() => window.jdcad.surfAnalysis.group.children.length > 0), 'the analyses are drawn');
  // the eye hides one; a double-click edits it
  await ev(() => { const r = [...document.querySelectorAll('#browser .tree-row')].find((x) => x.textContent.trim() === 'Zebra1'); r.querySelector('.vis').click(); });
  await wait(400);
  check(await ev(() => window.jdcad.doc.data.analyses.find((a) => a.name === 'Zebra1').visible === false), 'the eye hides Zebra1');
  await ev(() => { const r = [...document.querySelectorAll('#browser .tree-row')].find((x) => x.textContent.trim() === 'Isocurve1'); r.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
  await page.waitForFunction(() => !!window.jdcad.command?.dlg, null, { timeout: 30000 });
  await typeVal('nu', '3');
  await ok('Edit Isocurve');
  check(await ev(() => window.jdcad.doc.data.analyses.find((a) => a.name === 'Isocurve1').opts.nu === 3), 'the edit kept U Count 3');
  check(/Edit Isocurve1/.test(await undoTop()), `the analysis edit is one undo step (${await undoTop()})`);
  await h.shot('flow134-analyses');

  // ---------------------------------------------------------------- saved and opened again; Ctrl+K
  const before = await ev(() => window.jdcad.bodyList.map((b) => `${b.id}:${b.kind}`).sort().join(','));
  const area0 = (await props(arcBody)).area;
  const saved = await ev(() => window.jdcad.doc.serialize());
  await ev(async (t) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(t)); }, saved);
  await settle();
  const after = await ev(() => window.jdcad.bodyList.map((b) => `${b.id}:${b.kind}`).sort().join(','));
  check(after === before, 'saved and opened again: the same bodies, the same kinds');
  near((await props(arcBody)).area, area0, 1e-9, 'the surface\'s area the same');
  check(await ev(() => (window.jdcad.doc.data.analyses || []).length) === 6, 'the analyses kept');
  const failing = await ev(() => window.jdcad.doc.features.filter((f) => window.jdcad.regen.status.get(f.id)?.status === 'error').map((f) => f.name));
  check(failing.length === 0, `no step fails (${failing})`);
  const pal = await ev(() => window.__almostProgram.palette({ kind: 'list' }));
  for (const [id, where] of [['surf.extrude', 'CREATE'], ['surf.patch', 'CREATE'], ['surf.boundaryFill', 'CREATE'], ['surf.flat', 'CREATE'], ['surf.trim', 'MODIFY'], ['surf.stitch', 'MODIFY'], ['an.zebra', 'INSPECT'], ['an.minRadius', 'INSPECT']]) {
    const r = (pal || []).find((x) => x.id === id);
    // (the analyses are in SOLID's INSPECT too: the palette names the first place)
    check(!!r && (r.where.includes(`SURFACE › ${where}`) || (where === 'INSPECT' && r.where.includes('› INSPECT'))), `Ctrl+K lists ${id} at ${r?.where}`);
  }

  // (0.116.0 m116) the AI's curves "all" of a rectangle is one closed boundary for Patch and one section for Loft (Chain
  // Curves on: the chain is not toggled back out by its next curve); surface_analysis edit keeps options not given and
  // refuses numbers out of range
  {
    await call('create_sketch', { plane: 'XY', name: 'R116a', geometry: [{ type: 'rectangle', corner: [40, 0], size: [3, 2] }] });
    let pr = null, perr = null;
    try { pr = await call('add_feature', { command: 'surf.patch', inputs: { boundary: { sketch: 'R116a', curves: 'all' } } }); } catch (e) { perr = e.message; }
    check(!!pr?.bodies_created?.length, `AI Patch of a rectangle by curves "all" (${perr || pr?.bodies_created})`);
    if (pr?.bodies_created?.[0]) near((await call('get_body', { body: pr.bodies_created[0] })).surface_area_in2, 6, 1e-6, 'its area 3 x 2 ');
    const p116 = (await call('add_feature', { command: 'plane.offset', inputs: { base: 'XY', d: '3 in' } }))?.feature?.name;
    await call('create_sketch', { plane: { plane: p116 }, name: 'R116b', geometry: [{ type: 'rectangle', corner: [40, 0], size: [3, 2] }] });
    let lr = null, lerr = null;
    try { lr = await call('add_feature', { command: 'surf.loft', inputs: { sections: [{ sketch: 'R116a', curves: 'all' }, { sketch: 'R116b', curves: 'all' }] } }); } catch (e) { lerr = e.message; }
    check(!!lr?.bodies_created?.length, `AI Loft takes each rectangle's curves "all" as a section (${lerr || lr?.bodies_created})`);
    if (lr?.bodies_created?.[0]) near((await call('get_body', { body: lr.bodies_created[0] })).surface_area_in2, 2 * (3 + 2) * 3, 1e-4, 'the loft\'s four walls ');
    const z = await call('surface_analysis', { action: 'add', type: 'zebra', bodies: [pr?.bodies_created?.[0] || arcBody], options: { density: 40 } });
    const zn = z.analysis?.name || z.name;
    const ze = await call('surface_analysis', { action: 'edit', name: zn, options: { direction: 'vertical' } });
    check((ze.analysis?.options || ze.options)?.density === 40, `surface_analysis edit keeps density 40 when only the direction changes (${JSON.stringify(ze.analysis?.options || ze.options)})`);
    let dr = null;
    try { await call('surface_analysis', { action: 'add', type: 'draft', bodies: [arcBody], options: { angle: 95 } }); } catch (e) { dr = e.message; }
    check(/0 to 89/.test(dr || ''), `a draft angle of 95 refused with the range (${dr})`);
    await call('surface_analysis', { action: 'delete', name: zn });
  }

  const errs = h.logs.filter((l) => /\[(error|pageerror)\]/.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `flow134 stopped: ${e.stack || e}`);
  console.log(h.logs.slice(-10).join('\n'));
} finally {
  await h.close();
}
