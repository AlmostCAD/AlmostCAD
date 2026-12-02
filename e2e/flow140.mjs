// 0.115.0 merge (rounds 3 and 4), the follow-ups as a person meets them: a round hole cut by Extrude offered to Hole and
// Thread Note and listed in the Hole Table; a weld symbol's and a hole table's Edit is the drawing's EDIT window (OK /
// Cancel, one undo step); the Tolerance dialog's words (Tolerance, Hole / Shaft) and the inch fits RC9 ... FN5; the
// STORYBOARD panel's Close (ANIMATION stays usable; entering again opens it); Record Animation and Publish Video both
// say Frame Rate; ADD-INS' menu ends on a command, not a line; the scripts window walks its rows with Up / Down; no
// console errors.
import { launch } from './harness.mjs';

const h = await launch({ width: 1600, height: 960 });
const { page, check } = h;
const wait = (ms) => page.waitForTimeout(ms);
const ev = (fn, arg) => page.evaluate(fn, arg);
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
const ok = async (m, p, label = m) => { const r = await call(m, p); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const lastUndo = () => ev(() => window.jdcad.doc.history.undoStack.at(-1)?.label);
const modalRows = () => ev(() => [...document.querySelectorAll('.modal .dw-edit .drow > label')].map((l) => l.textContent));
const modalTitle = () => ev(() => [...document.querySelectorAll('.modal .mh-title')].pop()?.textContent || '');

try {
  // ---------------------------------------------------------------- a plate with a round hole cut by Extrude
  const sk = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [0, 0], size: [6, 4] }] }, 'a 6 x 4 plate');
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk?.sketch }, d1: '1/2 in', op: 'new' } }, 'the plate, 1/2 thick');
  const sk2 = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'circle', id: 'c', center: [2, 2], diameter: 0.5 }, { type: 'circle', id: 'c2', center: [4.5, 2], diameter: 0.5 }] }, 'two 1/2 circles');
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk2?.sketch }, ext1: 'all', op: 'cut' } }, 'cut through by Extrude');
  await ok('create_drawing', { name: 'Plate' }, 'the plate\'s drawing');
  await wait(1500);
  const views = await ev(() => window.jdcad.drawingWs.sheet.views.map((v) => v.label));
  const top = views.find((l) => /TOP/i.test(l)) || views[0];
  const holes = await ok('drawing_symbols', { action: 'holes', view: top }, 'drawing_symbols holes');
  check(holes?.holes?.length === 2 && holes.holes.every((x) => Math.abs(x.dia - 0.5) < 1e-6 && x.through), `the round cuts are holes, THRU (${JSON.stringify(holes?.holes?.map((x) => [x.dia, x.through, x.seen]))})`);
  const note = await ok('drawing_symbols', { action: 'hole_note', view: top, hole: holes?.holes?.[0]?.center, fields: { count: 'all' } }, 'a Hole and Thread Note on a cut hole');
  const noteText = note?.symbols?.find((s) => s.id === note.added)?.text || '';
  check(/2X/.test(noteText) && /\.500|1\/2/.test(noteText) && /THRU/.test(noteText), `its words: 2X, its size, THRU (${noteText})`);
  const tbl = await ok('drawing_symbols', { action: 'hole_table', view: top, origin: [0, 0, 0.5], at_paper: [1, 1] }, 'a Hole Table of the cut holes');
  const rows = await ev(() => { const w = window.jdcad.drawingWs; const t = w.sheet.tables.find((x) => x.kind === 'holes'); return w.model.tables.find((x) => x.id === t?.id)?.rows?.length || 0; });
  check(rows >= 2, `the table lists them (${rows} rows)`);
  void tbl;

  // ---------------------------------------------------------------- Edit: the drawing's EDIT window
  const weld = await ok('drawing_symbols', { action: 'weld', view: top, point: [6, 2, 0.5], fields: { arrow: { type: 'fillet', size: '1/4' }, tail: 'GMAW' } }, 'a weld symbol');
  const n0 = await ev(() => window.jdcad.doc.history.undoStack.length);
  await ev((id) => { window.jdcad.runCommand('drawing.editItem', { id }); }, weld?.added);
  await page.waitForSelector('.modal .dw-edit', { timeout: 8000 }).catch(() => {});
  check((await modalTitle()) === 'EDIT WELD SYMBOL' && !(await ev(() => !!document.querySelector('.cmd-dialog'))), `Edit opens the EDIT window, not a command dialog (${await modalTitle()})`);
  const wr = await modalRows();
  check(wr.includes('Weld') && wr.includes('Tail Note') && wr.includes('Reference Line'), `its rows are the dialog's (${wr.slice(0, 6).join(', ')} ...)`);
  await page.locator('.modal .dw-edit .drow', { has: page.locator(':scope > label', { hasText: /^Tail Note$/ }) }).locator('input').fill('SMAW');
  await page.click('.modal .modal-foot .btn.primary');
  await wait(600);
  check(await ev((id) => window.jdcad.drawingWs.sheet.dims.find((d) => d.id === id)?.tail === 'SMAW', weld?.added), 'OK: the tail note changed');
  check((await lastUndo()) === 'Edit weld symbol' && (await ev(() => window.jdcad.doc.history.undoStack.length)) === n0 + 1, `one undo step (${await lastUndo()})`);
  await ev((id) => { window.jdcad.runCommand('drawing.editItem', { id }); }, weld?.added);
  await page.waitForSelector('.modal .dw-edit', { timeout: 8000 }).catch(() => {});
  await page.locator('.modal .dw-edit .drow', { has: page.locator(':scope > label', { hasText: /^Tail Note$/ }) }).locator('input').fill('nothing');
  await page.locator('.modal .modal-foot .btn', { hasText: 'Cancel' }).click();
  await wait(400);
  check(await ev((id) => window.jdcad.drawingWs.sheet.dims.find((d) => d.id === id)?.tail === 'SMAW', weld?.added), 'Cancel leaves it as it was');
  const tid = await ev(() => window.jdcad.drawingWs.sheet.tables.find((x) => x.kind === 'holes')?.id);
  await ev((id) => { window.jdcad.runCommand('drawing.editItem', { id }); }, tid);
  await page.waitForSelector('.modal .dw-edit', { timeout: 8000 }).catch(() => {});
  check((await modalTitle()) === 'EDIT HOLE TABLE' && JSON.stringify(await modalRows()) === JSON.stringify(['Title', 'Group by Size', 'Precision']), `the hole table's EDIT window (${await modalRows()})`);
  await page.locator('.modal .dw-edit .drow', { has: page.locator(':scope > label', { hasText: /^Title$/ }) }).locator('input').fill('HOLES');
  await page.click('.modal .modal-foot .btn.primary');
  await wait(500);
  check(await ev(() => window.jdcad.drawingWs.sheet.tables.find((x) => x.kind === 'holes')?.title === 'HOLES') && (await lastUndo()) === 'Edit hole table', 'OK: its title, one undo step');

  // ---------------------------------------------------------------- Tolerance's words and the inch fits
  await ok('drawing_dimensions', { action: 'auto' }, 'dimensions');
  await wait(600);
  const dimId = await ev(() => window.jdcad.drawingWs.sheet.dims.find((d) => d.kind === 'linear')?.id);
  await ev((id) => { const w = window.jdcad.drawingWs; w.sel.clear(); w.sel.add(id); window.jdcad.runCommand('dw.tolerance'); }, dimId);
  await page.waitForSelector('.cmd-dialog', { timeout: 8000 }).catch(() => {});
  const tl = await ev(() => [...document.querySelectorAll('.cmd-dialog .drow > label')].map((l) => l.textContent));
  check(tl[0] === 'Tolerance' && !tl.includes('Type'), `the first row is Tolerance (${tl.join(', ')})`);
  const fits = await ev(() => [...document.querySelectorAll('.cmd-dialog .drow select option')].map((o) => o.value));
  check(['RC9', 'LC10', 'LC11', 'FN1', 'FN3', 'FN5'].every((k) => fits.includes(k)), 'the Fit list has RC9, LC10, LC11, FN1, FN3 and FN5');
  const mem = await ev(() => [...document.querySelectorAll('.cmd-dialog .seg button')].map((b) => b.title));
  check(mem.includes('Hole') && mem.includes('Shaft'), `Fit Member: Hole / Shaft (${mem})`);
  await page.keyboard.press('Escape');
  await wait(400);
  await ev(() => window.jdcad.setWorkspace('design'));
  await wait(800);

  // ---------------------------------------------------------------- Frame Rate in both video dialogs
  await ev(() => { window.jdcad.runCommand('motion.record'); });
  await wait(800);
  const rec = await ev(() => [...document.querySelectorAll('.modal .ms-dlg .drow > label')].map((l) => l.textContent));
  const recOk = rec.includes('Frame Rate') || (await ev(() => /study/i.test(document.querySelector('.toast:last-child')?.textContent || '')));
  check(recOk && !rec.includes('Frames per second'), `Record Animation says Frame Rate (${rec.join(', ') || 'no study: refused'})`);
  await page.keyboard.press('Escape');
  await wait(300);
  await ev(() => { window.jdcad.runCommand('anim.publish'); });
  await page.waitForSelector('.modal .ms-dlg', { timeout: 8000 }).catch(() => {});
  const pub = await ev(() => [...document.querySelectorAll('.modal .ms-dlg .drow > label')].map((l) => l.textContent));
  const hint = await ev(() => document.querySelector('.modal .ms-dlg .sl-hint')?.textContent || '');
  check(pub.includes('Frame Rate') && / × /.test(hint) && !/\d x \d/.test(hint), `Publish Video says Frame Rate; its hint reads W × H (${pub.join(', ')}: ${hint})`);
  await page.keyboard.press('Escape');
  await wait(300);

  // ---------------------------------------------------------------- the STORYBOARD panel's Close
  await ev(() => window.jdcad.setWorkspace('animation'));
  await page.waitForFunction(() => window.jdcad.workspace === 'animation', null, { timeout: 15000 }).catch(() => {});
  await wait(500);
  check(await ev(() => getComputedStyle(document.getElementById('storyboard')).display !== 'none'), 'ANIMATION: the STORYBOARD panel');
  await page.click('#storyboard .fpanel-head .fp-btn[title="Close"]');
  await wait(300);
  check(await ev(() => getComputedStyle(document.getElementById('storyboard')).display === 'none' && window.jdcad.workspace === 'animation'), 'Close hides it; ANIMATION stays');
  check(await ev(() => window.jdcad.cmds.get('anim.transform')?.enabled?.(window.jdcad) !== false), 'its commands still run');
  await ev(() => window.jdcad.setWorkspace('design'));
  await wait(500);
  await ev(() => window.jdcad.setWorkspace('animation'));
  await wait(800);
  check(await ev(() => getComputedStyle(document.getElementById('storyboard')).display !== 'none'), 'entering ANIMATION again opens it');
  await ev(() => window.jdcad.setWorkspace('design'));
  await wait(800);

  // ---------------------------------------------------------------- ADD-INS: no line at the menu's end; Up / Down in the window
  await ev(() => window.jdcad.setTab('utilities'));
  await wait(300);
  await page.click('.tb-group[data-group="ADD-INS"] .tb-group-label');
  await wait(300);
  const last = await ev(() => { const m = [...document.querySelectorAll('.menu')].pop(); const kids = m ? [...m.children] : []; return kids.length ? kids[kids.length - 1].className : ''; });
  check(last && !/sep/.test(last), `the ADD-INS menu ends on a command (${last})`);
  await page.keyboard.press('Escape');
  await ev(() => { window.jdcad.runCommand('scripts.dialog'); });
  await page.waitForSelector('.sa-window', { timeout: 5000 }).catch(() => {});
  await page.click('.sa-window .sa-tabs [data-tab="addin"]');
  await wait(300);
  await page.locator('.sa-window .sa-row').first().focus();
  await page.keyboard.press('ArrowDown');
  await wait(200);
  check(await ev(() => document.activeElement?.dataset?.name === 'Plate Marker' && document.querySelector('.sa-window .sa-row.on')?.dataset.name === 'Plate Marker'), 'Down: the next row, picked');
  await page.keyboard.press('ArrowUp');
  await wait(200);
  check(await ev(() => document.querySelector('.sa-window .sa-row.on')?.dataset.name === 'Bolt Circle'), 'Up: back to the first');
  check(await ev(() => [...document.querySelectorAll('.sa-window .sa-row')].every((r) => r.classList.contains('off') === (r.getAttribute('aria-disabled') === 'true'))), 'a grayed row says so to a screen reader (aria-disabled), the others do not');
  await page.click('.sa-window .modal-foot .btn.primary');

  const errs = h.logs.filter((l) => !/Insecure Content-Security-Policy|DevTools|GPU stall|swiftshader|WebGL/i.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  console.error(e);
  check(false, `flow140 threw: ${e.message}`);
}
await h.close();
