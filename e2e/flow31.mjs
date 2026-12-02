// 0.15.2 dimension precision, changed (1/16 and whole degrees unless changed):
//  - Preferences > Drawing: Linear / Angular Dimension Precision for new drawings
//  - a drawing's Document Settings: the browser node (its settings, a click opens the dialog), the dialog, the SHEET menu;
//    every dimension without a precision of its own follows; one undo step
//  - a dimension's own Linear / Angular Precision in its dialog (double-click it); right-click > Restore puts it back
//  - the same through automation: create_drawing linear_precision / angular_precision; drawing_dimensions settings,
//    precision, restore; list says each dimension's precision and where it comes from
import { launch } from './harness.mjs';

const h = await launch({ width: 1600, height: 960 });
const { page, check } = h;
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
const ok = async (m, p, label = m) => { const r = await call(m, p); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const bad = async (m, p, re, label) => { const r = await call(m, p); check(!r.ok && re.test(r.error || ''), `${label} (${r.ok ? 'it did not fail' : r.error})`); };
const menuItems = () => page.evaluate(() => [...document.querySelectorAll('.menu .menu-item, .menu .menu-sep')].map((m) => (m.classList.contains('menu-sep') ? '---' : m.querySelector('.mi-label')?.textContent.trim())));
const menuClick = (label) => page.locator('.menu .menu-item', { has: page.locator(`.mi-label:text-is("${label}")`) }).first().click();
const closeMenus = () => page.keyboard.press('Escape');
// the open window: title, rows (label -> select options and value), labels cut short
const dialog = () => page.evaluate(() => {
  const m = [...document.querySelectorAll('.modal')].pop();
  if (!m) return null;
  const rows = [...m.querySelectorAll('.drow')].map((r) => {
    const lab = r.querySelector('label'), s = r.querySelector('select');
    return { label: lab?.textContent.trim(), clipped: lab ? lab.scrollWidth > lab.clientWidth + 1 : false, options: s ? [...s.options].map((o) => o.textContent) : null, value: s ? s.value : null, text: s ? s.selectedOptions[0]?.textContent : null };
  });
  return { title: m.querySelector('.mh-title')?.textContent, rows };
});
const pick = (label, text) => page.evaluate(([l, t]) => {
  const m = [...document.querySelectorAll('.modal')].pop();
  const r = [...m.querySelectorAll('.drow')].find((x) => x.querySelector('label')?.textContent.trim() === l);
  const s = r.querySelector('select');
  s.value = [...s.options].find((o) => o.textContent === t).value;
  s.dispatchEvent(new Event('change'));
}, [label, text]);
const press = async (label) => {
  await page.evaluate((l) => [...[...document.querySelectorAll('.modal')].pop().querySelectorAll('.modal-foot button')].find((b) => b.textContent.trim() === l).click(), label);
  await page.waitForTimeout(250);
};
const modalOpen = () => page.evaluate(() => document.querySelectorAll('.modal').length);
const lastUndo = () => page.evaluate(() => window.jdcad.doc.history.undoStack.at(-1)?.label);
const undo = async () => { await page.evaluate(() => window.jdcad.undo()); await page.waitForTimeout(300); };
const dims = async (dw = 'Plate') => (await ok('drawing_dimensions', { action: 'list', drawing: dw }, 'list'))?.dimensions || [];
const find = (list, re) => list.find((d) => re.test(`${d.kind}|${d.direction || ''}|${d.text}`));
const tree = () => page.evaluate(() => [...document.querySelectorAll('#browser .tree-row')].map((r) => ({ text: r.querySelector('.tn')?.textContent, pad: parseFloat(r.style.paddingLeft), clipped: (() => { const n = r.querySelector('.tn'); return n ? n.scrollWidth > n.clientWidth + 1 : false; })() })));
// a dimension on the sheet, by its record: the middle of its text on screen
const dimAt = (id) => page.evaluate((i) => {
  const g = document.querySelector(`#dw-wrap g[data-kind="dim"][data-id="${i}"], g[data-kind="dim"][data-id="${i}"]`);
  const t = g?.querySelector('text') || g;
  if (!t) return null;
  const r = t.getBoundingClientRect();
  return [r.x + r.width / 2, r.y + r.height / 2];
}, id);
const dimId = (index) => page.evaluate((n) => window.jdcad.drawingWs.sheet.dims[n - 1]?.id, index);

try {
  // ---------------------------------------------------------------- the design's Document Settings > Units: a real double-click
  await page.evaluate(() => { const r = [...document.querySelectorAll('#browser .tree-row')].find((x) => x.querySelector('.tn')?.textContent === 'Document Settings'); r.querySelector('.tw').click(); });
  await page.waitForTimeout(150);
  const uxy = await page.evaluate(() => { const r = [...document.querySelectorAll('#browser .tree-row')].find((e) => e.querySelector('.tn')?.textContent.startsWith('Units:')); const b = r.querySelector('.tn').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
  await page.mouse.dblclick(uxy[0], uxy[1]);
  await page.waitForTimeout(600);
  const ut = await page.evaluate(() => [...document.querySelectorAll('.modal .mh-title')].map((x) => x.textContent));
  check(ut.length === 1 && /UNITS/.test(ut[0]), `a double-click on the design's Units row leaves its dialog open (${ut})`);
  await press('Cancel');
  // a press outside a window still closes it
  await page.evaluate(() => { const r = [...document.querySelectorAll('#browser .tree-row')].find((e) => e.querySelector('.tn')?.textContent.startsWith('Units:')); r.click(); });
  await page.waitForTimeout(700);
  await page.mouse.click(1500, 900);
  await page.waitForTimeout(200);
  check(await modalOpen() === 0, 'a press outside a window closes it');

  // ---------------------------------------------------------------- Preferences > Drawing
  await page.evaluate(() => { window.jdcad.runCommand('prefs'); });
  await page.waitForSelector('.modal .prefs-nav', { timeout: 10000 });
  const nav = await page.evaluate(() => [...document.querySelectorAll('.modal .prefs-nav > div')].map((d) => d.textContent.trim()));
  const iU = nav.indexOf('Units & Display'), iD = nav.indexOf('Drawing'), iDu = nav.indexOf('Duct');
  check(iD === iU + 1 && iDu === iD + 1, `a Drawing page between Units & Display and Duct (${nav.join(', ')})`);
  await page.evaluate(() => [...document.querySelectorAll('.modal .prefs-nav > div')].find((d) => d.textContent.trim() === 'Drawing').click());
  await page.waitForTimeout(150);
  const heads = await page.evaluate(() => [...document.querySelectorAll('.modal .prefs-page h3')].map((x) => x.textContent));
  check(JSON.stringify(heads) === '["Default for new drawings"]', `its heading (${heads})`);
  let dl = await dialog();
  let lin = dl.rows.find((r) => r.label === 'Linear Dimension Precision'), ang = dl.rows.find((r) => r.label === 'Angular Dimension Precision');
  check(lin && ang && dl.rows.length === 2, `Linear and Angular Dimension Precision rows (${dl.rows.map((r) => r.label)})`);
  check(lin?.options.join(',') === '1/2,1/4,1/8,1/16,1/32,1/64,1/128' && lin.text === '1/16', `linear: the list, 1/16 to start (${lin?.options} | ${lin?.text})`);
  check(ang?.options.join(',') === '0,0.1,0.12,0.123,0.1234,0.12345,0.123456,0.1234567,0.12345678' && ang.text === '0', `angular: the list, 0 to start (${ang?.options} | ${ang?.text})`);
  check(dl.rows.every((r) => !r.clipped), 'no label cut short');
  await pick('Linear Dimension Precision', '1/32');
  await pick('Angular Dimension Precision', '0.12');
  await press('OK');
  const prefs = await page.evaluate(() => [window.jdcad.prefs.drawingDenom, window.jdcad.prefs.drawingAngDecimals]);
  check(prefs[0] === 32 && prefs[1] === 2, `OK keeps them in the preferences (${prefs})`);

  // ---------------------------------------------------------------- a plate: a new drawing starts with them
  await ok('create_sketch', {
    plane: 'XY',
    geometry: [
      { type: 'rectangle', id: 'r', corner: 'origin', size: [10.66, 4] },
      { type: 'circle', id: 'h1', center: [2, 2], diameter: 0.41 },
    ],
  }, 'plate sketch');
  const ex = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1/2 in', op: 'new' } }, 'plate');
  await ok('rename', { body: ex?.bodies_created?.[0], name: 'Plate' });
  await ok('create_drawing', { name: 'Plate', base_view: 'top', top: false, side: true, iso: false, dimensions: true, new_drawing: true }, 'drawing with dimensions'); // 0.28: a drawing named Plate (the default would be the design's drawing with a Plate sheet)
  let st = await ok('get_state');
  let dws = st?.drawings?.find((d) => d.name === 'Plate');
  check(dws?.linear_precision === '1/32' && dws?.angular_precision === '0.12', `the new drawing takes Preferences > Drawing (${JSON.stringify(dws)})`);
  let l = await dims();
  console.log(l.map((d) => `${d.index}|${d.view}|${d.kind}|${d.direction || ''}|${d.text}|${d.precision}|${d.precision_from}`).join('\n'));
  let width = find(l, /^linear\|horizontal\|10 /), hole = find(l, /^diameter\|/);
  check(width?.text === '10 21/32' && width.precision === '1/32' && width.precision_from === 'document', `the width to 1/32 from the document (${JSON.stringify(width)})`);
  check(hole?.text === 'Ø13/32' && hole.precision === '1/64' && hole.precision_from === 'dimension', `the hole size reads to 1/64 of its own (${JSON.stringify(hole)})`);
  // back to 1/16 and whole degrees for new drawings
  await page.evaluate(() => { window.jdcad.runCommand('prefs'); });
  await page.waitForSelector('.modal .prefs-nav', { timeout: 10000 });
  await page.evaluate(() => [...document.querySelectorAll('.modal .prefs-nav > div')].find((d) => d.textContent.trim() === 'Drawing').click());
  await page.waitForTimeout(150);
  await pick('Linear Dimension Precision', '1/16');
  await pick('Angular Dimension Precision', '0');
  await press('OK');
  check(JSON.stringify(await page.evaluate(() => [window.jdcad.prefs.drawingDenom, window.jdcad.prefs.drawingAngDecimals])) === '[16,0]', 'the preferences back on 1/16 and 0');
  st = await ok('get_state');
  check(st?.drawings?.find((d) => d.name === 'Plate')?.linear_precision === '1/32', 'the preference does not change a drawing already made (new drawings only)');

  // ---------------------------------------------------------------- the browser's Document Settings node
  let tr = await tree();
  const iRoot = tr.findIndex((r) => r.text === 'Plate');
  check(tr[iRoot + 1]?.text === 'Document Settings' && tr[iRoot + 1].pad > tr[iRoot].pad && tr[iRoot + 2]?.text === 'Sheets', `Document Settings under the drawing, before Sheets (${tr.slice(iRoot, iRoot + 3).map((r) => r.text)})`);
  await page.evaluate(() => { const r = [...document.querySelectorAll('#browser .tree-row')].find((x) => x.querySelector('.tn')?.textContent === 'Document Settings'); r.querySelector('.tw').click(); });
  await page.waitForTimeout(150);
  tr = await tree();
  const iS = tr.findIndex((r) => r.text === 'Document Settings');
  check(tr[iS + 1]?.text === 'Linear Precision: 1/32' && tr[iS + 2]?.text === 'Angular Precision: 0.12', `opened, it shows the drawing's precisions (${tr.slice(iS + 1, iS + 3).map((r) => r.text)})`);
  check(tr[iS + 1]?.pad > tr[iS].pad && tr[iS + 3]?.text === 'Sheets', 'one level down, then Sheets');
  check(!tr[iS + 1]?.clipped && !tr[iS + 2]?.clipped, 'their text is not cut short');
  // a click on a setting opens the Document Settings dialog
  await page.evaluate(() => [...document.querySelectorAll('#browser .tree-row')].find((x) => x.querySelector('.tn')?.textContent.startsWith('Linear Precision')).click());
  await page.waitForTimeout(250);
  dl = await dialog();
  check(dl?.title === 'DOCUMENT SETTINGS', `a click opens DOCUMENT SETTINGS (${dl?.title})`);
  lin = dl.rows.find((r) => r.label === 'Linear Precision'); ang = dl.rows.find((r) => r.label === 'Angular Precision');
  const labels = dl.rows.map((r) => r.label);
  check(labels.indexOf('Angular Precision') === labels.indexOf('Linear Precision') + 1 && !labels.includes('Fractions to'), `Linear Precision, then Angular Precision (${labels})`);
  check(lin?.options.join(',') === '1/2,1/4,1/8,1/16,1/32,1/64,1/128' && lin.text === '1/32', `Linear Precision: the list, the drawing's 1/32 (${lin?.text})`);
  check(ang?.options.join(',') === '0,0.1,0.12,0.123,0.1234,0.12345,0.123456,0.1234567,0.12345678' && ang.text === '0.12', `Angular Precision: the drawing's 0.12 (${ang?.text})`);
  check(dl.rows.every((r) => !r.clipped), `no label cut short (${dl.rows.filter((r) => r.clipped).map((r) => r.label)})`);
  // a real double-click on a setting opens it once and leaves it open (its second press does not close it)
  await press('Cancel');
  const rowXY = (t) => page.evaluate((x) => { const r = [...document.querySelectorAll('#browser .tree-row')].find((e) => e.querySelector('.tn')?.textContent.startsWith(x)); const b = r.querySelector('.tn').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }, t);
  let xy = await rowXY('Angular Precision');
  await page.mouse.dblclick(xy[0], xy[1]);
  await page.waitForTimeout(600);
  let titles = await page.evaluate(() => [...document.querySelectorAll('.modal .mh-title')].map((x) => x.textContent));
  check(JSON.stringify(titles) === '["DOCUMENT SETTINGS"]', `a double-click on a setting leaves one dialog open (${titles})`);
  // Cancel changes nothing
  const undos = await page.evaluate(() => window.jdcad.doc.history.undoStack.length);
  await pick('Linear Precision', '1/4');
  await press('Cancel');
  check(await modalOpen() === 0 && await page.evaluate(() => window.jdcad.doc.history.undoStack.length) === undos, 'Cancel closes it and changes nothing');
  check(find(await dims(), /^linear\|horizontal\|10 /)?.text === '10 21/32', 'the width still to 1/32');
  // OK: one undo step, the dimensions follow
  // a double-click on the node opens it too (the node's Change Document Settings)
  await page.evaluate(() => [...document.querySelectorAll('#browser .tree-row')].find((x) => x.querySelector('.tn')?.textContent === 'Document Settings').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
  await page.waitForTimeout(250);
  check((await dialog())?.title === 'DOCUMENT SETTINGS', 'a double-click on the Document Settings node opens it');
  await pick('Linear Precision', '1/16');
  await pick('Angular Precision', '0');
  await press('OK');
  check(await lastUndo() === 'Document settings' && await page.evaluate(() => window.jdcad.doc.history.undoStack.length) === undos + 1, `OK is one undo step "Document settings" (${await lastUndo()})`);
  l = await dims();
  width = find(l, /^linear\|horizontal\|10 /); hole = find(l, /^diameter\|/);
  check(width?.text === '10 11/16' && width.precision === '1/16', `the width follows to 1/16: 10 11/16 (${width?.text})`);
  check(hole?.text === 'Ø13/32', `the hole keeps its own 1/64 (${hole?.text})`);
  tr = await tree();
  check(tr.some((r) => r.text === 'Linear Precision: 1/16') && tr.some((r) => r.text === 'Angular Precision: 0'), 'the browser shows the new settings');
  await undo();
  check(find(await dims(), /^linear\|horizontal\|10 /)?.text === '10 21/32', 'undo puts the drawing back on 1/32');
  await page.evaluate(() => window.jdcad.redo());
  await page.waitForTimeout(300);
  check(find(await dims(), /^linear\|horizontal\|10 /)?.text === '10 11/16', 'redo: 1/16 again');
  // the projection angle: projected views named by where they look from follow it (first angle: the view right of the
  // top view looks from the left); undo puts the names back
  const labelsNow = () => page.evaluate(() => window.jdcad.drawingWs.sheet.views.map((v) => v.label));
  const before = await labelsNow();
  await page.evaluate(() => { window.jdcad.runCommand('dw.settings'); });
  await page.waitForTimeout(250);
  await pick('Projection', 'First angle');
  await press('OK');
  const first = await labelsNow();
  check(JSON.stringify(before) === '["TOP VIEW","SIDE VIEW"]' && JSON.stringify(first) === '["TOP VIEW","LEFT SIDE VIEW"]', `first angle renames the side view (${before} -> ${first})`);
  await undo();
  check(JSON.stringify(await labelsNow()) === JSON.stringify(before), `undo: third angle names again (${await labelsNow()})`);
  // the drawing's right-click menu and the SHEET menu open it by its name
  await page.evaluate(() => { const r = [...document.querySelectorAll('#browser .tree-row')].find((x) => x.querySelector('.tn')?.textContent === 'Plate'); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 100, clientY: 100 })); });
  await page.waitForTimeout(150);
  let mi = await menuItems();
  check(mi.includes('Document Settings…') && !mi.includes('Drawing Settings…'), `the drawing's menu: Document Settings… (${mi})`);
  await menuClick('Document Settings…');
  await page.waitForTimeout(250);
  check((await dialog())?.title === 'DOCUMENT SETTINGS', 'it opens the dialog');
  await press('Cancel');
  await page.locator('.tb-group[data-group="SHEET"] .tb-group-label').click();
  await page.waitForTimeout(150);
  mi = await menuItems();
  check(mi.includes('Document Settings'), `SHEET menu: Document Settings (${mi})`);
  await closeMenus();

  // ---------------------------------------------------------------- a dimension's own precision (double-click it)
  const wIdx = width.index;
  const wId = await dimId(wIdx);
  let at = await dimAt(wId);
  check(!!at, 'the width is on the sheet');
  await page.mouse.dblclick(at[0], at[1]);
  await page.waitForTimeout(300);
  dl = await dialog();
  check(dl?.title === 'EDIT DIMENSION', `double-click opens EDIT DIMENSION (${dl?.title})`);
  const lp = dl?.rows.find((r) => r.label === 'Linear Precision');
  check(lp?.options.join(',') === 'Document (1/16),1/2,1/4,1/8,1/16,1/32,1/64,1/128' && lp.text === 'Document (1/16)', `Linear Precision: follows the document first (${lp?.options} | ${lp?.text})`);
  check(dl?.rows.find((r) => r.label === 'Units')?.options[0] === 'Document (bare)', 'Units: Document (bare) first');
  check(!dl?.rows.some((r) => r.label === 'Angular Precision'), 'a length has no Angular Precision row');
  check(dl?.rows.every((r) => !r.clipped), `EDIT DIMENSION: no label cut short (${dl?.rows.filter((r) => r.clipped).map((r) => r.label)})`);
  await pick('Linear Precision', '1/32');
  await press('OK');
  check(await lastUndo() === 'Edit dimension', 'one undo step');
  l = await dims();
  check(l[wIdx - 1]?.text === '10 21/32' && l[wIdx - 1].precision_from === 'dimension', `its own 1/32 over the document's 1/16 (${JSON.stringify(l[wIdx - 1])})`);
  check(find(l, /^linear\|vertical\|/)?.precision === '1/16', 'the others still follow the document');
  // the document moving does not move a dimension with its own
  await ok('drawing_dimensions', { action: 'settings', drawing: 'Plate', linear_precision: '1/8' }, 'settings 1/8');
  l = await dims();
  check(l[wIdx - 1]?.text === '10 21/32', `with the document at 1/8 the width keeps its own 1/32 (${l[wIdx - 1]?.text})`);
  await undo();
  // right-click > Restore puts it back on the document
  at = await dimAt(wId);
  await page.mouse.click(at[0], at[1], { button: 'right' });
  await page.waitForTimeout(250);
  mi = await menuItems();
  const iE = mi.indexOf('Edit…'), iR = mi.indexOf('Restore');
  // (0.118.0 c118d: a length's menu has Flip Arrows and Text on a Leader after Restore, before the separator)
  check(iE >= 0 && iR === iE + 1 && mi[iR + 1] === 'Flip Arrows' && mi[iR + 2] === 'Text on a Leader' && mi[iR + 3] === '---', `the dimension's menu: Edit…, Restore, Flip Arrows, Text on a Leader, then the separator (${mi})`);
  const icon = await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item')].find((m) => m.querySelector('.mi-label')?.textContent.trim() === 'Restore')?.querySelector('svg, .icon, i')?.outerHTML.slice(0, 60));
  check(!!icon, `Restore has its icon (${icon})`);
  await menuClick('Restore');
  await page.waitForTimeout(300);
  check(await lastUndo() === 'Restore dimension', `one undo step "Restore dimension" (${await lastUndo()})`);
  l = await dims();
  check(l[wIdx - 1]?.text === '10 11/16' && l[wIdx - 1].precision_from === 'document', `back on the document: 10 11/16 (${l[wIdx - 1]?.text})`);
  // a dimension that follows the document already has no Restore
  at = await dimAt(wId);
  await page.mouse.click(at[0], at[1], { button: 'right' });
  await page.waitForTimeout(250);
  mi = await menuItems();
  check(mi.includes('Edit…') && !mi.includes('Restore'), `no Restore on a dimension that follows the document (${mi})`);
  await closeMenus();
  // a view has none either
  const vId = await page.evaluate(() => window.jdcad.drawingWs.sheet.views[0].id);
  await page.evaluate((i) => window.jdcad.drawingWs.contextMenu({ target: document.body, clientX: 300, clientY: 300, preventDefault() {} }, null, i), vId);
  await page.waitForTimeout(150);
  mi = await menuItems();
  check(mi.includes('Projected View') && !mi.includes('Restore'), `no Restore on a view (${mi.slice(0, 4)})`);
  await closeMenus();

  // ---------------------------------------------------------------- an angular dimension: Angular Precision
  await page.evaluate(async () => {
    const w = window.jdcad.drawingWs, v = w.sheet.views[0], X = w.xfs.get(v.id);
    const t = Math.tan((30.1234 * Math.PI) / 180), q = X.P([3, 0.6]);
    await w.edit('Dimension', (d, s) => { s.dims.push({ id: 'dAngle31', kind: 'angular', view: v.id, lines: [[{ p: [0, 0] }, { p: [4, 0] }], [{ p: [0, 0] }, { p: [4, 4 * t] }]], off: [q[0] - v.at[0], q[1] - v.at[1]] }); }, { recompute: false });
  });
  l = await dims();
  let an = l.find((d) => d.kind === 'angular');
  check(an?.text === '30°' && an.precision === '0' && an.precision_from === 'document', `an angle to the document's whole degrees (${JSON.stringify(an)})`);
  await ok('drawing_dimensions', { action: 'settings', drawing: 'Plate', angular_precision: '0.12' }, 'settings 0.12');
  an = (await dims()).find((d) => d.kind === 'angular');
  check(an?.text === '30.12°' && an.precision === '0.12', `the document to 0.12: 30.12° (${an?.text})`);
  at = await dimAt('dAngle31');
  await page.mouse.dblclick(at[0], at[1]);
  await page.waitForTimeout(300);
  dl = await dialog();
  const ap = dl?.rows.find((r) => r.label === 'Angular Precision');
  check(ap?.options.join(',') === 'Document (0.12),0,0.1,0.12,0.123,0.1234,0.12345,0.123456,0.1234567,0.12345678' && ap.text === 'Document (0.12)', `an angle's dialog: Angular Precision, the document first (${ap?.options})`);
  check(!dl?.rows.some((r) => r.label === 'Linear Precision'), 'and no Linear Precision');
  check(dl?.rows.every((r) => !r.clipped), `an angle's EDIT DIMENSION: no label cut short (${dl?.rows.filter((r) => r.clipped).map((r) => r.label)})`);
  await pick('Angular Precision', '0.123');
  await press('OK');
  an = (await dims()).find((d) => d.kind === 'angular');
  check(an?.text === '30.123°' && an.precision_from === 'dimension', `its own 0.123: 30.123° (${an?.text})`);
  await page.mouse.dblclick(at[0], at[1]);
  await page.waitForTimeout(300);
  check((await dialog())?.rows.find((r) => r.label === 'Angular Precision')?.text === '0.123', 'the dialog shows its own');
  await pick('Angular Precision', 'Document (0.12)');
  await press('OK');
  an = (await dims()).find((d) => d.kind === 'angular');
  check(an?.text === '30.12°' && an.precision_from === 'document', `picking Document (…) puts it back (${an?.text})`);

  // ---------------------------------------------------------------- automation: precision, restore, add, settings
  l = await dims();
  const vIdx = find(l, /^linear\|vertical\|/).index;
  let r = await ok('drawing_dimensions', { action: 'precision', drawing: 'Plate', dims: [wIdx], linear_precision: '1/2' }, 'precision 1/2 on the width');
  check(r?.changed === 1 && r.dimensions[wIdx - 1].text === '10 1/2' && r.dimensions[wIdx - 1].precision_from === 'dimension', `the width to its own 1/2: 10 1/2 (${r?.dimensions?.[wIdx - 1]?.text})`);
  r = await ok('drawing_dimensions', { action: 'precision', drawing: 'Plate', dims: [wIdx, vIdx], linear_precision: '1/128', angular_precision: '0.1' }, 'precision on two');
  check(r?.changed === 2 && r.dimensions[wIdx - 1].text === '10 21/32' && await lastUndo() === 'Edit dimensions', `two at once, one undo step (${r?.dimensions?.[wIdx - 1]?.text}, ${await lastUndo()})`);
  await bad('drawing_dimensions', { action: 'precision', drawing: 'Plate', dims: [wIdx], linear_precision: '1/3' }, /1\/2, 1\/4, 1\/8, 1\/16, 1\/32, 1\/64, 1\/128/, 'a precision not in the list is refused');
  await bad('drawing_dimensions', { action: 'precision', drawing: 'Plate', dims: [99], linear_precision: '1/8' }, /index in "list"/, 'a dimension that is not there is refused');
  await bad('drawing_dimensions', { action: 'precision', drawing: 'Plate', dims: [wIdx], angular_precision: '0.1' }, /takes that precision/, 'an angular precision for a length is refused');
  r = await ok('drawing_dimensions', { action: 'restore', drawing: 'Plate', dims: [wIdx] }, 'restore the width');
  check(r?.restored === 1 && r.dimensions[wIdx - 1].text === '10 11/16' && await lastUndo() === 'Restore dimension', `restore: back on the document (${r?.dimensions?.[wIdx - 1]?.text})`);
  r = await ok('drawing_dimensions', { action: 'restore', drawing: 'Plate' }, 'restore all');
  hole = find(r?.dimensions || [], /^diameter\|/);
  check(r?.restored >= 2 && hole?.text === 'Ø7/16' && r.dimensions.every((d) => d.precision_from === 'document'), `restore all: every one on the document, the hole to 1/16 Ø7/16 (${r?.restored}, ${hole?.text})`);
  r = await ok('drawing_dimensions', { action: 'restore', drawing: 'Plate' }, 'restore again');
  check(r?.restored === 0, 'nothing more to restore (no undo step)');
  const view0 = (await ok('drawing_dimensions', { action: 'list', drawing: 'Plate' }))?.dimensions?.[0]?.view;
  r = await ok('drawing_dimensions', { action: 'add', drawing: 'Plate', dims: [
    { view: view0, type: 'linear', a: [0, 0, 0.5], b: [10.66, 0, 0.5], direction: 'horizontal', side: 'above', offset: 0.9, precision: '1/64' },
    { view: view0, type: 'diameter', at: [2, 2, 0.5], precision: '1/8' },
  ] }, 'add with their own precision');
  const added = r?.dimensions?.slice(-2) || [];
  check(added[0]?.text === '10 21/32' && added[0].precision === '1/64' && added[0].precision_from === 'dimension', `a length added to 1/64 (${added[0]?.text})`);
  check(added[1]?.text === 'Ø3/8' && added[1].precision === '1/8', `a hole added to 1/8: Ø3/8 (${added[1]?.text})`);
  r = await ok('drawing_dimensions', { action: 'add', drawing: 'Plate', dims: [{ view: view0, type: 'diameter', at: [2, 2, 0.5] }] }, 'a hole added without one');
  check(r?.dimensions?.at(-1)?.text === 'Ø13/32' && r.dimensions.at(-1).precision === '1/64', 'a hole size reads to 1/64 unless given');
  r = await ok('drawing_dimensions', { action: 'settings', drawing: 'Plate' }, 'settings without values');
  check(r?.document_settings?.linear_precision === '1/16' && r.document_settings.angular_precision === '0.12', `settings without values reports them (${JSON.stringify(r?.document_settings)})`);
  r = await ok('drawing_dimensions', { action: 'settings', drawing: 'Plate', linear_precision: 64, angular_precision: 3 }, 'settings as numbers');
  check(r?.document_settings?.linear_precision === '1/64' && r.document_settings.angular_precision === '0.123', `numbers work too: 64 and 3 places (${JSON.stringify(r?.document_settings)})`);
  await bad('drawing_dimensions', { action: 'settings', drawing: 'Plate', angular_precision: '9' }, /0 to 8/, 'nine places is refused');
  // the longest settings still read whole in the browser
  await ok('drawing_dimensions', { action: 'settings', drawing: 'Plate', linear_precision: '1/128', angular_precision: '0.12345678' }, 'settings, the longest');
  tr = await tree();
  const longest = tr.filter((x) => /^(Linear|Angular) Precision: /.test(x.text));
  check(longest.length === 2 && longest.every((x) => !x.clipped) && longest[1].text === 'Angular Precision: 0.12345678', `1/128 and 0.12345678 not cut short (${longest.map((x) => x.text)})`);
  await bad('drawing_dimensions', { action: 'nonsense', drawing: 'Plate' }, /settings, precision or restore/, 'the actions are listed');

  // ---------------------------------------------------------------- create_drawing with its own precisions
  await ok('create_drawing', { name: 'Plate coarse', base_view: 'top', top: false, side: false, iso: false, linear_precision: '1/8', angular_precision: '0.1' }, 'a drawing to 1/8 and 0.1');
  st = await ok('get_state');
  dws = st?.drawings?.find((d) => d.name === 'Plate coarse');
  check(dws?.linear_precision === '1/8' && dws.angular_precision === '0.1', `create_drawing linear_precision / angular_precision (${JSON.stringify(dws)})`);
  await bad('create_drawing', { name: 'x', linear_precision: '1/100' }, /one of 1\/2/, 'create_drawing refuses 1/100');
  await bad('create_drawing', { name: 'x', angular_precision: '0.1x' }, /decimal places/, 'create_drawing refuses 0.1x');
  // a new one by hand (New Drawing) takes the preferences: 1/16 and 0
  await ok('create_drawing', { name: 'Plate default', base_view: 'top', top: false, side: false, iso: false, new_drawing: true }, 'a drawing with the defaults'); // 0.28: a drawing of its own (a sheet would take Plate's)
  dws = (await ok('get_state'))?.drawings?.find((d) => d.name === 'Plate default');
  check(dws?.linear_precision === '1/16' && dws.angular_precision === '0', `1/16 and 0 from the preferences (${JSON.stringify(dws)})`);

  const errs = h.logs.filter((x) => /\[pageerror\]|Uncaught/.test(x));
  check(errs.length === 0, `no page errors (${errs.slice(0, 2).join(' | ')})`);
} catch (e) {
  check(false, `flow31 threw: ${e.stack || e.message}`);
} finally {
  await h.close();
}
