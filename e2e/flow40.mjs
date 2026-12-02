// 0.28 one drawing per design: a part's drawing goes into the design's drawing as a sheet with its own title block,
// heading and parts list (create_drawing and the New Drawing dialog's Add to); an older design with a drawing per part
// opens as one drawing (one tab); the sheets as pictures along the bottom (pick, right-click, the switch to tabs, kept in
// Preferences); the Title Block dialog edits a part's sheet's own fields; undo takes a new sheet back.
import { launch } from './harness.mjs';

const h = await launch({ width: 1600, height: 960 });
const { page, check } = h;
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
const ok = async (m, p, label = m) => { const r = await call(m, p); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const shot = async (name) => { if (process.env.SHOTS) await h.shot(name); };
const state = () => page.evaluate(() => {
  const a = window.jdcad, w = a.drawingWs;
  return {
    drawings: (a.doc.data.drawings || []).map((d) => ({ name: d.name, sheets: d.sheets.map((s) => ({ name: s.name, title: s.title?.title, heading: s.heading, bodies: s.bodies })) })),
    ws: a.workspace, sheetIdx: w.sheetIdx,
    // (0.112.0) the drawing tabs of the design shown (another open design's tabs are beside them)
    tabs: [...document.querySelectorAll('.dw-doc-tabs .doc-tab')].filter((e) => e.dataset.doc === window.jdcad.doc.data.id).map((e) => e.textContent.trim()),
    thumbs: document.querySelectorAll('#dw-sheetbar .dw-thumb').length,
    pics: document.querySelectorAll('#dw-sheetbar .dw-thumb-pic svg').length,
    picked: document.querySelector('#dw-sheetbar .dw-thumb.picked .tk-page-cap')?.textContent || null,
    sheetTabs: document.querySelectorAll('#dw-sheetbar .dw-sheet-tab').length,
    strip: document.getElementById('app').classList.contains('dw-strip'),
    pref: a.prefs.drawingSheetStrip,
  };
});

try {
  const box = async (name, corner, size, dist) => {
    await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: name, corner, size }] }, `sketch ${name}`);
    const sk = (await ok('get_state'))?.sketches?.at(-1)?.name;
    const r = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk }, d1: dist, op: 'new' } }, `extrude ${name}`);
    await ok('rename', { body: r?.bodies_created?.[0], name }, `name ${name}`);
  };
  await box('Base plate', [0, 0], [6, 4], 0.25);
  await box('Upright', [0, 0], [0.5, 4], 5);
  await box('Gusset', [3, 0], [0.25, 2], 2);

  // ---------------------------------------------------------------- create_drawing: the first makes the drawing, the next add sheets
  const r1 = await ok('create_drawing', { bodies: ['Base plate'], name: 'Base plate', project: 'STAND', title: 'Base plate' }, 'create_drawing (the first)');
  check(r1?.sheet === 'Base plate' && r1?.sheets === 1 && / Drawing$/.test(r1?.drawing || ''), `the first drawing is the design's, its sheet the part's (${r1?.drawing} / ${r1?.sheet})`);
  const r2 = await ok('create_drawing', { bodies: ['Upright'], project: 'STAND', title: 'Upright' }, 'create_drawing (a second part)');
  check(r2?.drawing === r1?.drawing && r2?.sheet_number === 2 && r2?.sheets === 2, `the second part is sheet 2 of the same drawing (${r2?.drawing}, ${r2?.sheet} ${r2?.sheet_number}/${r2?.sheets})`);
  check(r2?.sheet === 'Upright', `a sheet for one body takes the part's name (${r2?.sheet})`);
  let s = await state();
  check(s.drawings.length === 1 && s.drawings[0].sheets.length === 2, `one drawing, two sheets (${JSON.stringify(s.drawings.map((d) => d.sheets.length))})`);
  check(s.drawings[0].sheets[1].title === 'Upright' && s.drawings[0].sheets[1].heading === 'STAND UPRIGHT', `sheet 2 has its own title block and heading (${s.drawings[0].sheets[1].title}, ${s.drawings[0].sheets[1].heading})`);
  check(s.tabs.length === 1, `one drawing tab (${JSON.stringify(s.tabs)})`);
  // its title block: its own title, SHEET 2/2
  const tb = await page.evaluate(() => { const w = window.jdcad.drawingWs; return { t: w.model?.title?.title, sh: w.model?.title?.sheet, hd: w.model?.heading }; });
  check(tb.t === 'Upright' && tb.sh === '2/2' && tb.hd === 'STAND UPRIGHT', `sheet 2's title block reads Upright 2/2 (${JSON.stringify(tb)})`);
  // undo takes the sheet back
  check(await page.evaluate(() => window.jdcad.doc.history.undoStack.at(-1)?.label) === 'New sheet', 'adding a sheet is one undo step, "New sheet"');
  await page.evaluate(() => window.jdcad.undo());
  await page.waitForTimeout(400);
  s = await state();
  check(s.drawings[0].sheets.length === 1, `undo takes sheet 2 away (${s.drawings[0].sheets.length})`);
  await page.evaluate(() => window.jdcad.redo());
  await page.waitForTimeout(400);
  // new_drawing: a drawing of its own
  const r3 = await ok('create_drawing', { bodies: ['Gusset'], new_drawing: true, name: 'Gusset drawing' }, 'create_drawing new_drawing');
  s = await state();
  check(s.drawings.length === 2 && r3?.sheets === 1, `new_drawing makes a second drawing (${s.drawings.length})`);

  // ---------------------------------------------------------------- the sheet pictures
  await page.evaluate(() => window.jdcad.runCommand('drawing.open', { id: window.jdcad.doc.data.drawings[0].id }));
  await page.waitForFunction(() => document.querySelectorAll('#dw-sheetbar .dw-thumb-pic svg').length >= 2, null, { timeout: 120000 }).catch(() => {});
  s = await state();
  check(s.strip && s.thumbs === 2 && s.pics === 2, `the bottom bar shows both sheets as pictures (${s.thumbs} tiles, ${s.pics} drawn)`);
  check(s.picked === 'Base plate' || s.picked === 'Upright', `the open sheet is the picked picture (${s.picked})`);
  await shot('flow40-strip');
  await page.click('#dw-sheetbar .dw-thumb:nth-child(2)');
  await page.waitForFunction(() => window.jdcad.drawingWs.sheetIdx === 1, null, { timeout: 10000 }).catch(() => {});
  s = await state();
  check(s.sheetIdx === 1 && s.picked === 'Upright', `a click on a picture opens that sheet (${s.sheetIdx}, ${s.picked})`);
  // its right-click menu is the sheet tabs'
  await page.click('#dw-sheetbar .dw-thumb:nth-child(1)', { button: 'right' });
  const menu = await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item')].map((e) => e.textContent.trim()));
  check(menu.includes('Rename') && menu.includes('Move Right') && menu.includes('Delete Sheet'), `right-click: Rename, Move, Delete Sheet (${menu.join(', ')})`);
  await page.keyboard.press('Escape');
  // the switch: tabs, kept
  await page.click('#dw-sheetbar .dw-strip-tog');
  await page.waitForTimeout(300);
  s = await state();
  check(!s.strip && s.sheetTabs === 2 && s.thumbs === 0 && s.pref === false, `the switch shows the sheets as tabs and remembers it (${s.sheetTabs} tabs, pref ${s.pref})`);
  await page.click('#dw-sheetbar .dw-strip-tog');
  await page.waitForTimeout(300);
  s = await state();
  check(s.strip && s.thumbs === 2 && s.pref === true, 'and back to pictures');

  // ---------------------------------------------------------------- Title Block: a part's sheet's own fields
  await page.evaluate(() => window.jdcad.runCommand('drawing.titleBlock'));
  await page.waitForSelector('.modal .dw-tb-dlg', { timeout: 10000 });
  const tip = await page.evaluate(() => document.querySelector('.modal .dw-tip')?.textContent || '');
  check(/Upright's own/.test(tip), `the dialog says the fields are this sheet's own (${tip.slice(0, 60)})`);
  await page.evaluate(() => { const i = [...document.querySelectorAll('.modal .drow')].find((r) => r.querySelector('label')?.textContent === 'Rev').querySelector('input'); i.value = 'B'; document.querySelector('.modal .btn.primary').click(); });
  await page.waitForTimeout(400);
  const revs = await page.evaluate(() => window.jdcad.doc.data.drawings[0].sheets.map((x) => x.title?.rev ?? null));
  check(revs[1] === 'B' && revs[0] !== 'B', `Rev B went on sheet 2 only (${JSON.stringify(revs)})`);

  // ---------------------------------------------------------------- the New Drawing dialog: Add to
  await page.evaluate(() => { const a = window.jdcad; const id = [...a.vp.bodies.keys()].find((k) => a.doc.bodyState(k).name === 'Gusset'); a.setSelection([{ kind: 'body', bodyId: id }]); });
  await page.evaluate(() => window.jdcad.setWorkspace('design'));
  await page.waitForTimeout(300);
  await page.evaluate(() => window.jdcad.runCommand('drawing.new'));
  await page.waitForSelector('.modal .dw-new', { timeout: 10000 });
  const dlg = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.modal .dw-new .drow')];
    const row = (t) => rows.find((r) => r.querySelector('label')?.textContent === t);
    const sel = row('Add to')?.querySelector('select');
    return { add: sel ? [...sel.options].map((o) => o.textContent) : null, val: sel?.selectedIndex, name: row('Name')?.querySelector('input').value, form: row('Scale form')?.style.display, dim: row('Dimensions')?.style.display };
  });
  check(dlg.add && dlg.add[0].endsWith('(new sheet)') && dlg.add.at(-1) === 'A new drawing' && dlg.val === 0, `Add to: the design's drawings as a new sheet first, A new drawing last (${JSON.stringify(dlg.add)})`);
  check(dlg.name === 'Gusset', `Name: the picked part's (${dlg.name})`);
  check(dlg.form === 'none' && dlg.dim === 'none', 'a sheet added to a drawing takes its Scale form and Dimensions: those rows go');
  await page.evaluate(() => { const s = [...document.querySelectorAll('.modal .dw-new .drow')].find((r) => r.querySelector('label')?.textContent === 'Add to').querySelector('select'); s.value = ''; s.dispatchEvent(new Event('change')); });
  const dlg2 = await page.evaluate(() => { const rows = [...document.querySelectorAll('.modal .dw-new .drow')]; const row = (t) => rows.find((r) => r.querySelector('label')?.textContent === t); return { name: row('Name').querySelector('input').value, form: row('Scale form').style.display }; });
  check(dlg2.form === '' && /Drawing 3$/.test(dlg2.name), `A new drawing: the rows come back and the name is a drawing's (${dlg2.name})`);
  await page.evaluate(() => { const s = [...document.querySelectorAll('.modal .dw-new .drow')].find((r) => r.querySelector('label')?.textContent === 'Add to').querySelector('select'); s.selectedIndex = 0; s.dispatchEvent(new Event('change')); });
  await page.evaluate(() => document.querySelector('.modal .btn.primary').click());
  await page.waitForFunction(() => window.jdcad.doc.data.drawings[0].sheets.length === 3, null, { timeout: 60000 }).catch(() => {});
  s = await state();
  check(s.drawings[0].sheets.length === 3 && s.drawings[0].sheets[2].name === 'Gusset' && JSON.stringify(s.drawings[0].sheets[2].bodies || []).length > 2, `OK adds sheet 3, Gusset, drawing only its body (${JSON.stringify(s.drawings[0].sheets.map((x) => x.name))})`);

  // ---------------------------------------------------------------- an older design: a drawing per part opens as one
  const text = await page.evaluate(() => {
    const d = JSON.parse(window.jdcad.doc.serialize());
    d.name = 'older stand'; // a saved design carries its file's name
    const dw = d.drawings[0];
    // what 0.27 wrote: each sheet a drawing of its own
    d.drawings = dw.sheets.map((sh, i) => ({ ...dw, id: `old${i}`, name: sh.name, bodies: sh.bodies || null, title: sh.title || dw.title, heading: sh.heading ?? dw.heading, open: true, sheets: [{ ...sh, title: undefined, heading: undefined, bodies: undefined, name: 'Sheet 1' }] }));
    return JSON.stringify(d);
  });
  await page.evaluate(async (text) => { window.jdcad.doc.dirty = false; await window.jdcad.openDocument({ name: 'older stand.jdcad', text }); }, text);
  await page.waitForTimeout(800);
  s = await state();
  check(s.drawings.length === 1 && s.drawings[0].name === 'older stand Drawing', `the older design opens with one drawing (${JSON.stringify(s.drawings.map((d) => d.name))})`);
  check(JSON.stringify(s.drawings[0].sheets.map((x) => x.name)) === JSON.stringify(['Base plate', 'Upright', 'Gusset']), `its sheets are the part drawings, in order (${JSON.stringify(s.drawings[0].sheets.map((x) => x.name))})`);
  check(s.drawings[0].sheets[1].title === 'Upright', 'each keeps its title block');
  await page.evaluate(() => window.jdcad.runCommand('drawing.open', { id: window.jdcad.doc.data.drawings[0].id }));
  await page.waitForTimeout(1500);
  s = await state();
  check(s.tabs.length === 1 && s.thumbs === 3, `one drawing tab, three sheet pictures (${s.tabs.length} tabs, ${s.thumbs} pictures)`);
  await shot('flow40-older');
} catch (e) {
  check(false, `flow threw: ${e.stack || e}`);
}
const errs = h.logs.filter((l) => /\[(error|pageerror)\]/.test(l));
check(!errs.length, `no console errors (${errs.slice(0, 3).join(' | ')})`);
await h.close();
