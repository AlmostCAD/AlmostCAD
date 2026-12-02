// Insert McMaster-Carr Part (0.10), with a stand-in for the desktop shell's Downloads folder (no file is ever fetched
// from McMaster-Carr: the STEP files are made here, catalog style — millimetres, drawn along Y, off the origin):
// the ribbon (beside Insert Part); the dialog by hand — Part Number, Open on McMaster-Carr (the part's page in the web
// browser), waiting for the download, the file arriving (Got it, the number and description from its name, the rows
// that place it), a hole edge picked in the viewport, the preview, OK; the part in Bodies > Hardware, named, anchored,
// seated in the hole; a download already in the folder found from the number; Choose File… with a zip and with a file
// that is not a STEP; the info card (View on McMaster-Carr); the bill of materials; edit (description, offset);
// automation (describe_command, add_feature by number or by file, the refusal that asks the user to download it);
// undo / redo; save + reopen; light theme.
import path from 'node:path';
import zlib from 'node:zlib';
import { launch } from './harness.mjs';
import { initOCC } from '../src/kernel/occ.js';
import { crc32 } from '../src/io/zip.js';
import * as F from './mcm-fixtures.mjs';

await initOCC(path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm'));
const SHCS = await F.stepOf(F.shcs(), { axis: 'Y', move: [3, 1, -2], unit: 'MM' });
const NUT = await F.stepOf(F.hexNut(), { unit: 'MM' });
const PIN = await F.stepOf(F.pin(), { axis: 'X' });
const SHCS_NAME = '91251A540_Black-Oxide Alloy Steel Socket Head Screw.STEP';

/** A zip with one deflated entry (as Windows and browsers make them). */
function deflatedZip(name, text) {
  const data = Buffer.from(text), comp = zlib.deflateRawSync(data), nm = Buffer.from(name), crc = crc32(new Uint8Array(data));
  const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8);
  head.writeUInt32LE(crc, 14); head.writeUInt32LE(comp.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(nm.length, 26);
  const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(8, 10);
  cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(comp.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(nm.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + nm.length, 12); end.writeUInt32LE(30 + nm.length + comp.length, 16);
  return [...Buffer.concat([head, nm, comp, cen, nm, end])];
}
const NUT_ZIP = deflatedZip('94895A029_Zinc-Plated Steel Hex Nut.STEP', NUT);

const h = await launch();
const { page, check, near } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const scr = (p) => page.evaluate((p) => { const s = window.jdcad.vp.toScreen(p); const r = window.jdcad.vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
const mcmParts = () => page.evaluate(() => [...window.jdcad.vp.bodies.entries()].filter(([, b]) => b.meta?.part?.family === 'mcmaster').map(([id, b]) => ({ id, name: window.jdcad.doc.bodyState(id).name || b.name, ...b.meta.part })));
/** The dialog's visible rows, top to bottom: a row's label, else its text (buttons, the info and status lines). */
const rows = () => page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .fpanel-body > *')].filter((r) => r.style.display !== 'none').map((r) => r.querySelector(':scope > label')?.textContent || r.querySelector(':scope > .dgroup-head')?.textContent.trim() || r.textContent.trim()));
const status = () => page.evaluate(() => { const r = [...document.querySelectorAll('.cmd-dialog .fpanel-body > div:not(.drow):not(.dgroup)')].filter((d) => d.style.display !== 'none').pop(); return r?.textContent || ''; });
const message = () => page.evaluate(() => { const m = document.querySelector('.cmd-dialog .msg'); return m && m.parentElement && m.style.display !== 'none' ? m.textContent : ''; });
const okOff = () => page.evaluate(() => document.querySelector('.cmd-dialog .btn.primary').disabled);
const gotIt = () => page.waitForFunction(() => /Got it/.test(document.querySelector('.cmd-dialog')?.innerText || ''), null, { timeout: 20000 }).then(() => true).catch(() => false);
const preview = () => page.waitForTimeout(1200);
const pressOK = async () => {
  await page.click('.cmd-dialog .btn.primary');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 30000 }).catch(() => {});
  await settle();
};
const box = (id) => page.evaluate(async (id) => (await window.jdcad.kernel.call('massProps', { index: window.jdcad.doc.marker - 1, bodyId: id })).bbox, id);
/** Click a hole's top edge in the viewport (a point on the circle, off the seam). */
const clickEdge = async (cx, cy, r, z = 0.5, ang = 2.3) => {
  const e = await scr([cx + r * Math.cos(ang), cy + r * Math.sin(ang), z]);
  await page.mouse.move(e.x, e.y);
  await page.waitForTimeout(150);
  await page.mouse.click(e.x, e.y);
  await page.waitForTimeout(250);
};

try {
  // ---------------------------------------------------------------- the desktop shell's stand-in (Downloads folder)
  await page.evaluate(([shcs, zip]) => {
    const files = new Map();
    window.__opened = [];
    window.__watching = 0;
    const enc = new TextEncoder();
    const stub = {};
    for (const n of ['openFile', 'openPath', 'saveFile', 'saveFileAs', 'pickFolder', 'fileExists', 'getRecent', 'addRecent', 'clearRecent', 'getPrefs', 'setPrefs', 'autosaveWrite', 'autosaveList', 'autosaveClear', 'appInfo', 'showItemInFolder', 'setTitle', 'setDirty', 'automationStatus', 'automationSetEnabled', 'automationInstallClaude', 'onAutomationCall', 'jductcamRequest', 'jductcamFind', 'jductcamLaunch', 'onOpenFile', 'onRequestDirtyState', 'onRequestSave', 'onRecoveryRequest', 'onPaletteRequest', 'rendererReady', 'printPdf', 'exportFile', 'writeFile', 'printPdfTo']) stub[n] = async () => null;
    stub.openExternal = async (u) => { window.__opened.push(u); return true; };
    stub.cadDownloads = async ({ match } = {}) => [...files.values()].filter((f) => !match || f.name.toLowerCase().includes(String(match).toLowerCase())).sort((a, b) => b.mtime - a.mtime).map(({ path: p, name, size, mtime }) => ({ path: p, name, size, mtime }));
    stub.watchCadDownloads = async () => { window.__watching++; return { folder: 'C:\\Users\\me\\Downloads' }; };
    stub.unwatchCadDownloads = async () => { window.__watching--; return true; };
    stub.onCadDownload = (cb) => { window.__cadCb = cb; return () => { if (window.__cadCb === cb) window.__cadCb = null; }; };
    stub.readCadFile = async (p) => { const f = [...files.values()].find((x) => x.path.toLowerCase() === String(p).toLowerCase()); if (!f) throw new Error(`ENOENT: no such file, open '${p}'`); return { path: f.path, name: f.name, bytes: enc.encode(f.text) }; };
    stub.importFile = async () => window.__choose?.() ?? null;
    window.__put = (name, text) => { const f = { path: `C:\\Users\\me\\Downloads\\${name}`, name, size: text.length, mtime: Date.now(), text }; files.set(name, f); return f; };
    window.__download = (name, text) => { const f = window.__put(name, text); window.__cadCb?.({ path: f.path, name, size: f.size, mtime: f.mtime }); };
    window.__SHCS = shcs;
    window.__ZIP = new Uint8Array(zip);
    window.jdcadHost = stub;
  }, [SHCS, NUT_ZIP]);

  // ---------------------------------------------------------------- ribbon
  const insert = await page.evaluate(() => {
    const b = document.querySelector('.tb-big[data-cmd="mcm.insert"]');
    const grp = b?.closest('.tb-group');
    return { group: grp?.querySelector('.tb-group-label')?.textContent.trim(), order: grp ? [...grp.querySelectorAll('.tb-big')].map((x) => x.dataset.cmd) : [], title: b?.title || b?.getAttribute('aria-label') || '' };
  });
  check(/INSERT/.test(insert.group || ''), `Insert McMaster-Carr Part sits in INSERT (${insert.group})`);
  // (0.95.0) the Parts Library sits between them: Insert Part, Parts Library, Insert McMaster-Carr Part
  check(insert.order.indexOf('mcm.insert') === insert.order.indexOf('part.insert') + 2 && insert.order[insert.order.indexOf('part.insert') + 1] === 'part.library', `after Insert Part and the Parts Library (${insert.order.join(', ')})`);

  // ---------------------------------------------------------------- a plate with four 0.266 holes
  const sk = await ok('create_sketch', {
    plane: 'XY',
    geometry: [{ type: 'rectangle', id: 'plate', corner: 'origin', size: [6, 4] }, ...[[1, 1], [5, 1], [1, 3], [5, 3]].map(([x, y], i) => ({ type: 'circle', id: `h${i}`, center: [x, y], diameter: 0.266 }))],
  }, 'plate sketch');
  const ext = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk?.sketch }, d1: '1/2 in', op: 'new' } }, 'plate');
  const plate = ext?.bodies_created?.[0];
  const c = await scr([3, 2, 0.5]);
  await page.mouse.move(c.x, c.y);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -240); await page.waitForTimeout(50); }
  await page.waitForTimeout(300);

  // ---------------------------------------------------------------- the dialog by hand
  await page.evaluate(() => window.jdcad.setSelection([]));
  await page.click('.tb-big[data-cmd="mcm.insert"]');
  await page.waitForSelector('.cmd-dialog');
  await page.waitForTimeout(300);
  check(await page.evaluate(() => document.querySelector('.cmd-dialog .fp-title')?.textContent) === 'INSERT MCMASTER-CARR PART', 'INSERT MCMASTER-CARR PART dialog');
  let shown = await rows();
  check(shown.length === 3 && shown[0] === 'Part Number' && shown[1] === 'Open on McMaster-CarrChoose File…' && /^Your web browser opens that part's page\. Download the 3-D STEP there; AlmostCAD picks it up from your Downloads folder\.$/.test(shown[2]),
    `before a file: Part Number, the two buttons, the info line (${shown.join(' | ')})`);
  check(await okOff(), 'OK is off without a file');
  check(await page.evaluate(() => window.jdcad.command.dlg.activeSel === null), 'no hidden input takes clicks before the file');
  check(await page.evaluate(() => window.__watching) === 1, 'the Downloads folder is watched while the dialog is open');
  await page.fill('.cmd-dialog input.inp', '91251a540');
  await page.waitForTimeout(700);
  // (0.113.0) under load the Downloads lookup answers later than 700 ms: wait for the line, up to 10 s
  await page.waitForFunction(() => /not in your Downloads folder yet/.test([...document.querySelectorAll('.cmd-dialog .fpanel-body > div:not(.drow):not(.dgroup)')].filter((d) => d.style.display !== 'none').pop()?.textContent || ''), null, { timeout: 10000 }).catch(() => {});
  check(/^91251A540 is not in your Downloads folder yet: Open on McMaster-Carr and download the 3-D STEP\.$/.test(await status()), `a number not downloaded yet (${await status()})`);
  await page.fill('.cmd-dialog input.inp', '');
  await page.waitForTimeout(900);
  check(/^Your web browser opens/.test(await status()), `the number cleared: nothing waited for (the info line is the last: ${await status()})`);
  await page.fill('.cmd-dialog input.inp', '91251a540');
  await page.waitForTimeout(900);
  await page.click('.cmd-dialog button:has-text("Open on McMaster-Carr")');
  await page.waitForTimeout(200);
  check(JSON.stringify(await page.evaluate(() => window.__opened)) === '["https://www.mcmaster.com/91251A540/"]', 'Open on McMaster-Carr opens the part\'s page in the web browser');
  check(/^Waiting for the 3-D STEP of 91251A540 in your Downloads folder…$/.test(await status()), `waiting (${await status()})`);
  await h.shot('flow20_waiting');
  // the download finishes in the browser: the folder watcher hands it over
  await page.evaluate((n) => window.__download(n, window.__SHCS), SHCS_NAME);
  check(await gotIt(), 'the download is picked up');
  check(await status() === `Got it: ${SHCS_NAME} · 1/4" dia × 1" long`, `Got it line (${await status()})`);
  check(await page.evaluate(() => window.jdcad.command.dlg.get('partNumber').value) === '91251A540', 'the number written the catalog\'s way');
  check(await page.evaluate(() => window.jdcad.command.dlg.get('description').value) === 'Black-Oxide Alloy Steel Socket Head Screw', 'the description from the file name');
  shown = await rows();
  check(JSON.stringify(shown.slice(4)) === JSON.stringify(['Description', 'Placement', 'POSITION', 'Flip Direction', 'Rotation', 'Offset']), `with a file and nothing picked: the rows that place it free (${shown.slice(4).join(', ')})`);
  check(await page.evaluate(() => window.jdcad.command.dlg.get('anchor').value) === true, 'Anchor to Part kept on, for when a hole is picked');
  check(await page.evaluate(() => window.jdcad.command.dlg.activeSel?.id) === 'at', 'Placement takes the clicks once the file is in');
  check(!(await okOff()), 'OK is on without a placement: the part would go in free (0.107.0)');
  check(/Select holes, faces or sketch points/.test(await page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .drow')].find((r) => r.querySelector(':scope > label')?.textContent === 'Placement')?.textContent || '')), 'the placement prompt');
  await h.shot('flow20_got_it');
  await clickEdge(1, 1, 0.133);
  await preview();
  const picked = await page.evaluate(() => window.jdcad.command?.at?.items?.map((i) => i.kind));
  check(JSON.stringify(picked) === '["edge"]', `a hole edge picked in the viewport (${JSON.stringify(picked)})`);
  check(await page.evaluate(() => window.jdcad.vp.groups.preview.children.length > 0 && window.jdcad.previewBodies.some((b) => b.meta?.part?.pn === '91251A540')), 'a preview of the part');
  check(!(await okOff()), 'OK on with a file and a placement');
  await h.shot('flow20_dialog');
  await pressOK();
  let ps = await mcmParts();
  check(ps.length === 1 && ps[0].name === '91251A540 Black-Oxide Alloy Steel Socket Head Screw', `the part, named (${ps.map((p) => p.name).join(', ')})`);
  let b = await box(ps[0].id);
  near(b.min[2], -0.5, 3e-3, 'shank through the plate');
  near(b.max[2], 0.75, 3e-3, 'head on the plate');
  near((b.min[0] + b.max[0]) / 2, 1, 3e-3, 'in the hole (x)');
  const f1 = await page.evaluate(() => { const f = window.jdcad.doc.features.at(-1); return { name: f.name, type: f.type, pn: f.pn, asset: f.asset, data: f.data, file: f.fileName, desc: f.desc }; });
  check(f1.type === 'mcm' && f1.name === '91251A540' && f1.pn === '91251A540' && f1.data === undefined && /^a/.test(f1.asset || ''), `the timeline step (${JSON.stringify({ ...f1, asset: !!f1.asset })})`);
  check(await page.evaluate(() => !!window.jdcad.doc.asset(window.jdcad.doc.features.at(-1).asset)), 'the STEP kept once in the design');
  check(await page.evaluate(() => !JSON.stringify(window.jdcad.doc.data).includes('ISO-10303')), 'not in the undo steps');
  check(await page.evaluate(() => window.__watching) === 0, 'the folder is no longer watched after OK');
  const tl = await page.evaluate(() => [...document.querySelectorAll('#timeline .tl-item')].at(-1)?.innerHTML || '');
  check(tl.includes('<svg') && tl.length > 1000, 'a timeline icon');
  await page.evaluate(() => [...document.querySelectorAll('#browser .tree-row')].find((r) => r.textContent.includes('Hardware ('))?.querySelector('.tw')?.click());
  await page.waitForTimeout(200);
  const hw = await page.evaluate(() => [...document.querySelectorAll('#browser .tree-row')].map((r) => r.querySelector('.tn')?.textContent || ''));
  check(hw.includes('Hardware (1)') && hw.includes('91251A540 Black-Oxide Alloy Steel Socket Head Screw'), `Bodies > Hardware (${hw.filter((x) => /Hardware|91251/.test(x)).join(' | ')})`);
  let st = await ok('get_state', {});
  const row = st?.bodies?.find((x) => x.name === '91251A540 Black-Oxide Alloy Steel Socket Head Screw');
  check(row?.rides_on === 'Body1', `anchored to the plate (rides_on ${row?.rides_on})`);

  // ---------------------------------------------------------------- a download already in the folder; two holes
  await page.evaluate(() => window.jdcad.setSelection([]));
  await page.click('.tb-big[data-cmd="mcm.insert"]');
  await page.waitForSelector('.cmd-dialog');
  await page.fill('.cmd-dialog input.inp', '91251A540');
  check(await gotIt(), 'typing a number already downloaded finds the file');
  await clickEdge(5, 1, 0.133);
  await clickEdge(5, 3, 0.133);
  await preview();
  check(await page.evaluate(() => window.jdcad.command?.at?.items?.length) === 2, 'two holes');
  await pressOK();
  ps = await mcmParts();
  check(ps.length === 3, `three parts now (${ps.length})`);
  check(await page.evaluate(() => window.jdcad.doc.features.at(-1).name) === '91251A540 (1)', 'the second step named apart');
  check(await page.evaluate(() => new Set(window.jdcad.doc.features.filter((f) => f.type === 'mcm').map((f) => f.asset)).size) === 1, 'one file kept for both');

  // ---------------------------------------------------------------- Choose File…: a zip, then a file that is not a STEP
  await page.evaluate(() => window.jdcad.setSelection([]));
  await page.click('.tb-big[data-cmd="mcm.insert"]');
  await page.waitForSelector('.cmd-dialog');
  await page.evaluate(() => { window.__choose = () => ({ path: 'C:\\parts\\nut.zip', name: 'nut.zip', bytes: window.__ZIP }); });
  await page.click('.cmd-dialog button:has-text("Choose File…")');
  check(await gotIt(), 'a zip chosen');
  check(/^Got it: 94895A029_Zinc-Plated Steel Hex Nut\.STEP · 7\/16" across flats × 7\/32" thick$/.test(await status()), `its STEP read from the zip (${await status()})`);
  check(await page.evaluate(() => window.jdcad.command.dlg.get('partNumber').value) === '94895A029', 'the zip\'s number');
  await page.evaluate(() => { window.__choose = () => ({ path: 'C:\\parts\\notes.step', name: 'notes.step', bytes: new TextEncoder().encode('just some notes') }); });
  await page.click('.cmd-dialog button:has-text("Choose File…")');
  // (the refusal comes after the file is read and tried as a STEP: on a loaded machine that is past 500 ms)
  await page.waitForFunction(() => { const m = document.querySelector('.cmd-dialog .msg'); return !!(m && m.style.display !== 'none' && m.textContent); }, null, { timeout: 10000 }).catch(() => {});
  check(/^Could not read notes\.step: This is not a STEP file\. Download the part's 3-D STEP \(or its zip\) and use that\.$/.test(await message()), `a file that is not a STEP is refused, and what to do (${await message()})`);
  check(/^Got it: 94895A029/.test(await status()), 'the file already in stays');
  // another number typed over a file that carries its own: the file stays, OK stays off until they agree
  await clickEdge(1, 3, 0.133);
  await preview();
  check(!(await okOff()), 'OK on: the file and a placement');
  await page.fill('.cmd-dialog input.inp', '94895A031');
  await page.waitForTimeout(900);
  check(await message() === 'This file is 94895A029, not 94895A031: download the 3-D STEP of 94895A031, or type 94895A029 back' && await okOff(), `a number that is not the file's: said, OK off (${await message()})`);
  check(/^Got it: 94895A029/.test(await status()) && (await rows()).includes('Placement'), 'the file and its placement stay');
  check(await page.evaluate(() => window.jdcad.vp.groups.preview.children.length) === 0, 'no preview under the wrong number');
  await page.click('.cmd-dialog button:has-text("Open on McMaster-Carr")');
  await page.waitForTimeout(300);
  check((await page.evaluate(() => window.__opened)).at(-1) === 'https://www.mcmaster.com/94895A031/' && /^This file is 94895A029/.test(await message()), 'Open on McMaster-Carr goes to the typed number; the reason OK is off stays');
  await page.fill('.cmd-dialog input.inp', '94895A029');
  await page.waitForTimeout(900);
  check(await message() === '' && !(await okOff()), 'the number put back: OK on again');
  // the nut on the plate (it is wider than the hole)
  await page.evaluate(() => { const d = window.jdcad.command.dlg; d.get('anchor').value = false; d._changed('anchor'); });
  await pressOK();
  ps = await mcmParts();
  const nut = ps.find((p) => p.pn === '94895A029');
  check(!!nut && nut.name === '94895A029 Zinc-Plated Steel Hex Nut', `the nut (${nut?.name})`);
  if (nut) { b = await box(nut.id); near(b.min[2], 0.5, 3e-3, 'a nut sits on the plate'); near(b.max[2], 0.5 + 7 / 32, 3e-3, 'nut thickness'); }
  st = await ok('get_state', {});
  check(!st?.bodies?.find((x) => x.name === '94895A029 Zinc-Plated Steel Hex Nut')?.rides_on, 'Anchor to Part off: it rides on nothing');
  check(await page.evaluate(() => window.jdcad.prefs.mcmaster?.anchor) === false, 'Anchor to Part remembered off');
  await page.evaluate(() => window.jdcad.setSelection([]));
  await page.click('.tb-big[data-cmd="mcm.insert"]');
  await page.waitForSelector('.cmd-dialog');
  check(await page.evaluate(() => window.jdcad.command.dlg.get('anchor').value) === false, 'the next one opens with it off');
  await page.evaluate(() => { const d = window.jdcad.command.dlg; d.get('anchor').value = true; d._changed('anchor'); });
  await page.click('.cmd-dialog .btn:has-text("Cancel")');
  await page.waitForTimeout(200);
  check(await page.evaluate(() => window.__watching) === 0, 'Cancel stops watching the folder');

  // ---------------------------------------------------------------- the info card
  const screwId = ps.find((p) => p.pn === '91251A540').id;
  await page.evaluate((id) => window.jdcad.setSelection([{ kind: 'body', bodyId: id }]), screwId);
  await page.waitForTimeout(300);
  const card = await page.evaluate(() => document.querySelector('.part-card')?.innerText || '');
  check(/MCMASTER-CARR/.test(card) && card.includes('Black-Oxide Alloy Steel Socket Head Screw') && card.includes('McMaster-Carr 91251A540 · Alloy steel, black oxide'), `card: what it is (${card.replace(/\n/g, ' | ')})`);
  check(/Size\s*1\/4" dia × 1" long/.test(card) && /Hole \.266"/.test(card) && /lb each · 3 in this design/.test(card), 'card: size, hole, weight, how many');
  await page.click('.part-card .dc-link');
  await page.waitForTimeout(200);
  const items = await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item')].map((x) => x.textContent.trim()));
  check(JSON.stringify(items) === JSON.stringify(['Open on McMaster-Carr', 'Copy Description']) && await page.evaluate(() => document.querySelector('.menu .menu-head')?.textContent) === '91251A540', `card menu: its number, Open on McMaster-Carr, Copy Description (${items.join(', ')})`);
  await page.click('.menu .menu-item:has-text("Open on McMaster-Carr")');
  await page.waitForTimeout(200);
  check((await page.evaluate(() => window.__opened)).at(-1) === 'https://www.mcmaster.com/91251A540/', 'Open on McMaster-Carr (the card) opens its page');
  await h.shot('flow20_card');
  await page.evaluate(() => window.jdcad.setSelection([]));

  // ---------------------------------------------------------------- the bill of materials
  const bom = await ok('bill_of_materials', {});
  const hwRows = bom?.sections?.find((s) => s.section === 'HARDWARE')?.items || [];
  const screwRow = hwRows.find((r) => r.description === 'Black-Oxide Alloy Steel Socket Head Screw');
  check(screwRow?.qty === 3 && screwRow.detail === 'McMaster-Carr 91251A540' && screwRow.material === 'Alloy steel, black oxide' && screwRow.weight_each_lb > 0.02, `BOM: the screws with their number and weight (${JSON.stringify(screwRow)})`);
  await page.click('.tb-big[data-cmd="bom"]');
  await page.waitForTimeout(900);
  const win = await page.evaluate(() => [...document.querySelectorAll('.cutlist.bom tbody tr:not(.grp)')].map((r) => [...r.querySelectorAll('td')].map((x) => x.textContent)));
  const screwTr = win.find((r) => r.some((x) => x === 'Black-Oxide Alloy Steel Socket Head Screw'));
  check(!!screwTr && screwTr.includes('McMaster-Carr 91251A540') && screwTr.includes('Alloy steel, black oxide') && screwTr.includes('3'), `BOM window row (${JSON.stringify(screwTr)})`);
  const nutTr = win.find((r) => r.some((x) => x === 'Zinc-Plated Steel Hex Nut'));
  check(!!nutTr && nutTr.includes('McMaster-Carr 94895A029') && nutTr.includes('Steel, zinc plated'), `the nut's row (${JSON.stringify(nutTr)})`);
  await h.shot('flow20_bom');
  await page.click('.modal .btn:has-text("Close")');

  // ---------------------------------------------------------------- edit
  const fid = await page.evaluate(() => window.jdcad.doc.features.find((f) => f.type === 'mcm').id);
  await page.evaluate((id) => { window.jdcad.editFeature(id); }, fid);
  await page.waitForSelector('.cmd-dialog');
  check(await gotIt(), 'edit: the file is there');
  check(await page.evaluate(() => document.querySelector('.cmd-dialog .fp-title')?.textContent) === 'EDIT INSERT MCMASTER-CARR PART', 'EDIT dialog');
  check(await status() === `Got it: ${SHCS_NAME} · 1/4" dia × 1" long`, `edit: Got it (${await status()})`);
  await page.evaluate(() => { const d = window.jdcad.command.dlg; d.get('description').value = 'SHCS'; d._changed('description'); d.get('offset').setExpr('1/4 in'); d._changed('offset'); });
  await preview();
  await pressOK();
  ps = await mcmParts();
  const edited = ps.find((p) => p.id.startsWith(fid));
  check(edited?.name === '91251A540 SHCS', `edit renames (${edited?.name})`);
  b = await box(edited.id);
  near(b.max[2], 1.0, 3e-3, 'edit: offset 1/4');

  // ---------------------------------------------------------------- automation
  const desc = await ok('describe_command', { command: 'mcm.insert' });
  const ids = (desc?.inputs || []).map((i) => i.id);
  check(['partNumber', 'description', 'at', 'flip', 'angle', 'offset', 'anchor', 'file'].every((x) => ids.includes(x)), `describe_command inputs (${ids.join(', ')})`);
  const add = await ok('add_feature', { command: 'mcm.insert', inputs: { partNumber: '91251A540', at: { body: plate, edge: { near: [1 + 0.133 * Math.cos(2.3), 3 + 0.133 * Math.sin(2.3), 0.5] } } } }, 'add_feature by number');
  check(add?.feature?.name === '91251A540 (2)' && add.bodies_created?.length === 1, `placed by number (${add?.feature?.name})`);
  const refused = await call('add_feature', { command: 'mcm.insert', inputs: { partNumber: '1234K56', at: { body: plate, edge: { near: [1 + 0.133 * Math.cos(2.3), 3 + 0.133 * Math.sin(2.3), 0.5] } } } });
  check(!refused.ok && /No STEP file for 1234K56 in the Downloads folder: ask /.test(refused.error || ''), `a number not downloaded: asks for the download (${refused.error})`);
  check(await page.evaluate(() => !window.jdcad.command), 'the refused dialog is closed');
  await page.evaluate((t) => window.__put('6325K12_Steel Dowel Pin.STEP', t), PIN);
  const byFile = await ok('add_feature', { command: 'mcm.insert', inputs: { file: 'C:\\Users\\me\\Downloads\\6325K12_Steel Dowel Pin.STEP', at: { body: plate, face: { normal: [0, 0, 1] } } } }, 'add_feature by file');
  check(byFile?.feature?.name === '6325K12', `the pin by its file (${byFile?.feature?.name})`);
  const both = await call('add_feature', { command: 'mcm.insert', inputs: { partNumber: '91251A540', file: 'C:\\Users\\me\\Downloads\\6325K12_Steel Dowel Pin.STEP', at: { body: plate, face: { normal: [0, 0, 1] } } } });
  check(!both.ok && /^file: 6325K12_Steel Dowel Pin\.STEP is 6325K12, not 91251A540/.test(both.error || ''), `a number that is not the file's is refused (${both.error})`);
  const noFile = await call('add_feature', { command: 'mcm.insert', inputs: { file: 'C:\\Users\\me\\Downloads\\missing.step' } });
  check(!noFile.ok && /^file: ENOENT/.test(noFile.error || ''), `a missing file (${noFile.error})`);

  // ---------------------------------------------------------------- undo / redo
  const n0 = (await mcmParts()).length;
  await page.evaluate(() => window.jdcad.undo()); await settle();
  check((await mcmParts()).length === n0 - 1, 'undo takes the last part back');
  await page.evaluate(() => window.jdcad.redo()); await settle();
  check((await mcmParts()).length === n0, 'redo puts it back');

  // ---------------------------------------------------------------- save + reopen
  const text = await page.evaluate(() => window.jdcad.doc.serialize());
  check(JSON.parse(text).assets && Object.keys(JSON.parse(text).assets).length === 3, 'the saved design carries its three files');
  await page.evaluate(async (tx) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(tx)); }, text);
  await settle();
  const back = await mcmParts();
  check(back.length === n0 && back.some((p) => p.name === '91251A540 SHCS') && back.some((p) => p.pn === '6325K12'), `the parts come back with the design (${back.length})`);

  // ---------------------------------------------------------------- light theme
  await page.evaluate(() => { const a = window.jdcad; a.prefs.theme = 'light'; a.applyTheme(); });
  await page.evaluate(() => window.jdcad.setSelection([]));
  await page.click('.tb-big[data-cmd="mcm.insert"]');
  await page.waitForSelector('.cmd-dialog');
  await page.fill('.cmd-dialog input.inp', '91251A540');
  await gotIt();
  await h.shot('flow20_light');
  await page.click('.cmd-dialog .btn:has-text("Cancel")');
  await page.evaluate(() => { const a = window.jdcad; a.prefs.theme = 'dark'; a.applyTheme(); });

  check(h.logs.filter((l) => !/favicon/.test(l)).length === 0, `no console errors (${h.logs.join(' | ').slice(0, 800)})`);
} catch (e) {
  console.error(e);
  check(false, `flow20 crashed: ${e.message}`);
} finally {
  await h.close();
}
