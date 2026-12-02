// Drawing templates (0.35.0): a title block of your own made in Title Block Layout (a field of your own, a cell split),
// its value typed in Title Block, the sheet saved as a drawing template (with a general note holding a fill-in), and
// New Drawing from Design using it: the template's title block, its field and note filled in; the library window.
import fs from 'node:fs';
import { launch } from './harness.mjs';
import { steps } from './steps.mjs';

const h = await launch({ width: 1600, height: 960 });
const { page, check } = h;
page.setDefaultTimeout(20000);
const S = steps(page);
fs.mkdirSync('scratch/shots', { recursive: true });
const settle = async (ms = 900) => {
  await page.waitForTimeout(ms);
  await page.waitForFunction(() => !window.jdcad.regen.running && !window.jdcad.command, null, { timeout: 60000 }).catch(() => {});
};
const idle = async (ms = 600) => {
  await page.waitForTimeout(ms);
  await page.waitForFunction(() => !window.jdcad.drawingWs._refreshing, null, { timeout: 60000 }).catch(() => {});
};
const svgText = () => page.evaluate(() => window.jdcad.drawingWs.paperEl.innerHTML);
const top = '.modal-back:last-child .modal';
// a command that opens a window: started, not waited for (it resolves when the window closes)
const open = (id) => page.evaluate((id) => { window.jdcad.runCommand(id); }, id);
// the web version's template library: the browser's store (src/io/webstore.js), read straight from IndexedDB
const libList = () => page.evaluate(() => new Promise((resolve) => {
  const req = indexedDB.open('almost-web-store', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('kv');
  req.onsuccess = () => {
    const out = [];
    const cur = req.result.transaction('kv').objectStore('kv').openCursor();
    cur.onsuccess = () => { const c = cur.result; if (!c) { resolve(out); return; } if (String(c.key).startsWith('almost.template.drawing.')) out.push(c.value); c.continue(); };
    cur.onerror = () => resolve(out);
  };
  req.onerror = () => resolve([]);
}));

try {
  await page.evaluate(() => window.jdcad.setTab('duct'));
  await S.run('duct.straight'); await page.waitForTimeout(500); await S.ok(); await settle();

  // ------------------------------------------------------------ a standard drawing to start from
  await open('drawing.new'); await page.waitForTimeout(500);
  check(await page.locator(`${top} .drow:has(label:text-is("Template")) select`).count() === 1, 'New Drawing has a Template choice');
  await page.fill(`${top} .drow:has(label:text-is("Project")) input`, 'JOB 1042');
  await page.click(`${top} .btn.primary`);
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.sheet?.views.length >= 1, null, { timeout: 60000 });
  await idle(1200);
  // a general note with a fill-in, placed with the Text tool's own record
  await page.evaluate(() => window.jdcad.drawingWs.edit('Text', (d, s) => { s.notes.push({ id: 'ngen', at: [1, 9.6], text: 'GENERAL NOTES:\n1. SEAL WITH [Sealant]', size: 0.125, align: 'start', color: '#000' }); }, { recompute: false }));
  await idle();

  // ------------------------------------------------------------ Title Block Layout: a field of your own
  await open('drawing.titleBlockLayout'); await page.waitForTimeout(500);
  await h.shot('f47_designer');
  check(await page.locator(`${top} .tbd-stage svg`).count() === 1, 'the designer draws the block');
  // click the APPROVED cell (top left of the block), split it across, make the new one PO NUMBER
  const st = await page.locator(`${top} .tbd-stage svg`).boundingBox();
  await page.mouse.click(st.x + st.width * 0.08, st.y + st.height * 0.2);
  await page.click(`${top} button:text-is("Split Across")`);
  await page.selectOption(`${top} .drow:has(label:text-is("Shows")) select`, 'custom');
  await page.fill(`${top} .drow:has(label:text-is("Field name")) input`, 'po number');
  await page.press(`${top} .drow:has(label:text-is("Field name")) input`, 'Tab');
  await page.waitForTimeout(200);
  await h.shot('f47_designer_po');
  const prev = await page.locator(`${top} .tbd-stage`).innerHTML();
  check(prev.includes('PO NUMBER'), 'the new cell shows PO NUMBER in the designer');
  await page.click(`${top} .btn.primary`);
  await idle(900);
  const L = await page.evaluate(() => window.jdcad.drawingWs.drawing.titleBlock);
  check(L && L.cols[0].rows[0].cells.length === 2 && L.cols[0].rows[0].cells[1].name === 'PO NUMBER', 'the drawing keeps its own title block');
  const drew = await page.waitForFunction(() => window.jdcad.drawingWs.paperEl.innerHTML.includes('PO NUMBER'), null, { timeout: 8000 }).then(() => true, () => false);
  check(drew, 'the sheet draws the field of your own');
  // undo / redo the layout
  await page.evaluate(() => window.jdcad.runCommand('undo')); await idle();
  check(!(await page.evaluate(() => window.jdcad.drawingWs.drawing.titleBlock)), 'undo puts the standard block back');
  await page.evaluate(() => window.jdcad.runCommand('redo')); await idle();
  check(!!(await page.evaluate(() => window.jdcad.drawingWs.drawing.titleBlock)), 'redo brings it again');

  // ------------------------------------------------------------ Title Block: its value
  await open('drawing.titleBlock'); await page.waitForTimeout(400);
  await h.shot('f47_titleblock_dialog');
  check(await page.locator(`${top} .drow:has(label:text-is("PO NUMBER")) input`).count() === 1, 'Title Block asks for PO NUMBER');
  await page.fill(`${top} .drow:has(label:text-is("PO NUMBER")) input`, '4471');
  await page.fill(`${top} .drow:has(label:text-is("Drawn")) input`, 'JD');
  await page.click(`${top} .btn.primary`);
  await idle(900);
  check((await svgText()).includes('4471'), 'the sheet shows the PO number');

  // ------------------------------------------------------------ Save as Drawing Template
  await open('drawing.saveTemplate'); await page.waitForTimeout(400);
  await page.fill(`${top} .drow:has(label:text-is("Name")) input`, 'Shop Sheet');
  await page.fill(`${top} .drow:has(label:text-is("Description")) textarea`, 'B size with the PO box');
  await h.shot('f47_save');
  await page.click(`${top} .btn.primary`);
  let items = [];
  for (let i = 0; i < 40 && !items.length; i++) { items = await libList(); if (!items.length) await page.waitForTimeout(250); }
  check(items?.length === 1 && items[0].name === 'Shop Sheet' && items[0].preview.startsWith('data:image/png'), `the template is in the library with a picture (${items?.map((i) => i.name)})`);

  // ------------------------------------------------------------ New Drawing from the template
  await page.evaluate(() => window.jdcad.setWorkspace('design'));
  await settle();
  await open('drawing.new'); await page.waitForTimeout(600);
  await page.selectOption(`${top} .drow:has(label:text-is("Add to")) select`, '');
  await page.selectOption(`${top} .drow:has(label:text-is("Template")) select`, 'Shop Sheet.actemplate');
  await page.waitForTimeout(500);
  await page.fill(`${top} .drow:has(label:text-is("Project")) input`, 'JOB 2075');
  check(await page.locator(`${top} .drow:has(label:text-is("PO NUMBER")) input`).inputValue() === '4471', 'PO NUMBER starts at the saved value');
  await page.fill(`${top} .drow:has(label:text-is("PO NUMBER")) input`, '5120');
  await page.fill(`${top} .drow:has(label:text-is("Sealant")) input`, 'DUCT MASTIC');
  await h.shot('f47_new_from_template');
  await page.click(`${top} .btn.primary`);
  await page.waitForFunction(() => (window.jdcad.doc.data.drawings || []).length === 2 && window.jdcad.drawingWs.sheet?.views.length >= 1, null, { timeout: 60000 });
  await idle(1500);
  await h.shot('f47_sheet_from_template');
  const d2 = await page.evaluate(() => { const d = window.jdcad.drawingWs.drawing; return { tb: !!d.titleBlock, custom: d.title.custom, drawn: d.title.drawn, notes: window.jdcad.drawingWs.sheet.notes.map((n) => n.text) }; });
  check(d2.tb && d2.custom?.['PO NUMBER'] === '5120' && d2.drawn === 'JD', `the new drawing has the template's title block, PO number and Drawn (${JSON.stringify(d2)})`);
  check(d2.notes.some((t) => t.includes('SEAL WITH DUCT MASTIC')), 'the general note came with its fill-in filled');
  const s2 = await svgText();
  check(s2.includes('5120') && s2.includes('JOB 2075'), 'the sheet shows them');

  // ------------------------------------------------------------ the library window
  await open('drawing.templates'); await page.waitForTimeout(600);
  await h.shot('f47_library');
  check(await page.locator(`${top} .tpl-card`).count() === 1, 'the library shows the template as a card');
  check((await page.locator(`${top} .tpl-info`).innerText()).includes('B size with the PO box'), 'with its description');
  await page.click(`${top} button:text-is("Delete")`);
  await page.waitForTimeout(300);
  await page.click(`${top} .btn.primary:text-is("Delete")`);
  await page.waitForTimeout(600);
  check(await page.locator(`${top} .tpl-card`).count() === 0, 'Delete removes it');
  await page.click(`${top} .btn.primary:text-is("Close")`);

  const errs = h.logs.filter((l) => /pageerror|\[error\]/.test(l));
  check(!errs.length, `no page errors (${errs.join(' | ').slice(0, 400)})`);
} catch (e) {
  console.log('FAIL exception', e);
  process.exitCode = 1;
  await h.shot('f47_error').catch(() => {});
} finally {
  await h.close();
}
