// Fab check and fab package (Stage 12): the ribbon buttons; fab_check through automation; the Fab Check window (summary,
// part groups, a row selects its parts and pins the spot, the WHY text and its sources menu, double-click zooms into the
// open view, the title bar drags the window); the window follows the model (a parameter change clears a finding);
// Preferences > Shop Machines from the window (a plasma table the blank does not fit, then a bigger laser table: on
// order, then in use); Print / PDF; Fab Package (the
// errors prompt, then one zip in a browser: DXFs, lists, report, STEP); export fab_package; Close; light theme.
import fs from 'node:fs/promises';
import { launch } from './harness.mjs';
import { readZip } from '../src/io/zip.js';

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const rowsText = () => page.evaluate(() => [...document.querySelectorAll('.fab-modal tbody tr')].map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
const summaryText = () => page.evaluate(() => document.querySelector('.fab-modal .cl-sum')?.innerText.replace(/\s+/g, ' ').trim());
const waitRows = (fn, ms = 20000) => page.waitForFunction(fn, null, { timeout: ms }).then(() => true).catch(() => false);

try {
  // ---------------------------------------------------------------- ribbon
  for (const tab of ['solid', 'sheet', 'steel', 'duct', 'utilities']) {
    await page.evaluate((t) => window.jdcad.setTab(t), tab);
    const has = await page.evaluate(() => ({ check: !!document.querySelector('.tb-big[data-cmd="fab.check"]'), pkg: !!document.querySelector('.tb-big[data-cmd="fab.package"]') }));
    check(has.check, `Fab Check button on ${tab.toUpperCase()}`);
    if (tab !== 'duct') check(has.pkg, `Fab Package button on ${tab.toUpperCase()}`);
  }
  await page.evaluate(() => window.jdcad.setTab('solid'));
  const group = await page.evaluate(() => document.querySelector('.tb-big[data-cmd="fab.check"]')?.closest('.tb-group')?.querySelector('.tb-group-label')?.textContent.trim());
  check(/INSPECT/.test(group || ''), `Fab Check sits in INSPECT (${group})`);

  // ---------------------------------------------------------------- the model: a sheet metal part with a short flange and a hole near it
  await ok('set_parameter', { name: 'H', expression: '0.3 in', comment: 'flange height' });
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: 'origin', size: [10, 6] }, { type: 'circle', id: 'h', center: [9.62, 3], diameter: 0.25 }] }, 'blank sketch');
  const base = await ok('add_feature', { command: 'sm.flange', inputs: { sel: { sketch: 'Sketch1' }, rule: 'galv-16' } }, 'base flange 16 ga');
  const sheet = base?.bodies_created?.[0];
  const T = 0.0598;
  await ok('add_feature', { command: 'sm.flange', inputs: { sel: { body: sheet, edge: { near: [10, 3, T] } }, height: 'H' } }, 'flange H');
  // a bolted plate beside it: a 1/2-13 bolt hole 0.6 from the edge, two bolts 1.25 apart
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'q', corner: [20, 0], size: [6, 4] },
    { type: 'circle', id: 'a', center: [20.6, 2], diameter: 0.5625 }, { type: 'circle', id: 'b', center: [23, 2], diameter: 0.5625 }, { type: 'circle', id: 'c', center: [24.25, 2], diameter: 0.5625 }] }, 'plate sketch');
  const ext = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch2' }, d1: '1/2 in', op: 'new' } }, 'plate');
  const plate = ext?.bodies_created?.[0];
  for (const x of [20.6, 23, 24.25]) {
    await ok('add_feature', { command: 'part.insert', inputs: { part: '1/2-13 x 1-1/2 hex cap screw', at: { body: plate, edge: { near: [x + 0.28125, 2, 0.5] } }, fit: true, nut: 'hex', headWasher: 'sae', nutWasher: 'sae' } }, `bolt at ${x}`);
  }
  // and a block that runs into the plate
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'r', corner: [25, 3], size: [3, 3] }] }, 'block sketch');
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch3' }, d1: '1 in', op: 'new' } }, 'block');
  await settle();
  await page.evaluate(() => window.jdcad.vp.fitAll());

  // ---------------------------------------------------------------- fab_check (automation)
  const fc = await ok('fab_check');
  const has = (re) => fc?.findings.some((f) => re.test(`${f.check}: ${f.what_to_fix}`));
  check(fc?.summary.parts_checked >= 3 && fc.summary.press_brake_die.startsWith('estimated'), `fab_check summary (${JSON.stringify(fc?.summary)})`);
  check(has(/Flange too short to bend: Flange at bend 1 is 0\.300"/), 'short flange found');
  check(has(/Hole too close to a bend/), 'hole near the bend found');
  check(has(/Bolt hole too close to the edge \(AISC\): .*0\.600"/) && has(/Bolts too close together/), 'AISC edge distance and spacing found');
  check(fc?.findings.some((f) => f.check === 'Parts run into each other' && f.severity === 'error' && f.parts.length === 2), 'the block running into the plate is found');
  check(fc?.findings.every((f) => !f.at || f.at.length === 3), 'findings say where');
  check(fc?.not_checked.length === 3, `machines not entered yet (${fc?.not_checked.join('; ')})`);

  // ---------------------------------------------------------------- the window
  await page.click('.tb-big[data-cmd="fab.check"]');
  await page.waitForSelector('.fab-modal', { timeout: 30000 });
  check(await page.evaluate(() => document.querySelector('.fab-modal .mh-title')?.textContent) === 'FAB CHECK', 'window title');
  check(await page.evaluate(() => document.querySelector('.fab-modal')?.closest('.modal-back')?.classList.contains('nonmodal')), 'non-modal (the model stays usable)');
  const sum = await summaryText();
  check(sum === `${fc.summary.errors} error${fc.summary.errors === 1 ? '' : 's'} ${fc.summary.warnings} warning${fc.summary.warnings === 1 ? '' : 's'} ${fc.summary.parts_checked} parts checked`, `summary (${sum})`);
  const rows = await rowsText();
  // a finding goes under the first part it names (the overlap under the plate it runs into)
  check(rows.filter((r) => /\(\d+\)$/.test(r)).length === 2, `part groups (${rows.filter((r) => /\(\d+\)$/.test(r)).join(' | ')})`);
  check(rows.findIndex((r) => /Parts run into each other/.test(r)) < rows.findIndex((r) => /Flange too short/.test(r)), 'parts with errors come first');
  const win0 = await page.evaluate(() => { const r = document.querySelector('.fab-modal').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: window.innerHeight }; });
  check(win0.bottom <= win0.h - 90 && win0.top > win0.h * 0.25, `opens low, clear of the navigation bar (${Math.round(win0.top)}..${Math.round(win0.bottom)})`);
  // a row: select, pin, why
  const clickRow = (re) => page.evaluate((s) => { const r = [...document.querySelectorAll('.fab-modal tbody tr:not(.grp)')].find((x) => new RegExp(s).test(x.textContent)); r?.click(); return !!r; }, re);
  check(await clickRow('Flange too short'), 'flange row');
  const st1 = await page.evaluate(() => ({ sel: document.querySelectorAll('.fab-modal tr.sel').length, bodies: window.jdcad.selection.length, pins: document.querySelectorAll('.fab-pin').length, why: document.querySelector('.fab-why').innerText }));
  check(st1.sel === 1 && st1.bodies === 1 && st1.pins === 1, `a row selects its part and pins the spot (${JSON.stringify({ ...st1, why: undefined })})`);
  check(/^Flange too short to bend\. A flange has to reach across the die/.test(st1.why) && /Sources \(\d+\)/.test(st1.why), 'WHY explains the rule and offers its sources');
  await page.click('.fab-why .fab-src .btn');
  const menu = await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item')].map((x) => x.textContent));
  check(menu.length >= 5 && menu.some((t) => /Fabricator/.test(t)), `sources menu (${menu.length} sources)`);
  await page.keyboard.press('Escape');
  const esc = await page.evaluate(() => ({ menu: document.querySelectorAll('.menu').length, win: !!document.querySelector('.fab-modal'), focus: document.activeElement?.tagName }));
  check(!esc.menu && esc.win, `Escape closes the sources menu, not the window (${JSON.stringify(esc)})`);
  // double-click zooms into the open part of the view
  const cam0 = await page.evaluate(() => window.jdcad.vp.nav.target.toArray());
  const rowBox = await page.evaluate(() => { const r = [...document.querySelectorAll('.fab-modal tbody tr:not(.grp)')].find((x) => /Hole too close to a bend/.test(x.textContent)).getBoundingClientRect(); return { x: r.left + 40, y: r.top + r.height / 2 }; });
  await page.mouse.dblclick(rowBox.x, rowBox.y);
  // the pin follows on the next rendered frame (software GL can take a while)
  await page.waitForFunction(() => { const p = document.querySelector('.fab-pin')?.getBoundingClientRect(); const w = document.querySelector('.fab-modal').getBoundingClientRect(); return p && !(p.left >= w.left && p.right <= w.right && p.top >= w.top && p.bottom <= w.bottom); }, null, { timeout: 5000 }).catch(() => {});
  const z = await page.evaluate(() => {
    const a = window.jdcad;
    const pin = document.querySelector('.fab-pin').getBoundingClientRect();
    const w = document.querySelector('.fab-modal').getBoundingClientRect();
    return { target: a.vp.nav.target.toArray(), sel: document.querySelector('.fab-modal tr.sel')?.textContent || '', pinIn: pin.left >= w.left && pin.right <= w.right && pin.top >= w.top && pin.bottom <= w.bottom, pinOnCanvas: pin.top > 120 && pin.bottom < window.innerHeight - 40, pin: [Math.round(pin.left), Math.round(pin.top)], win: [Math.round(w.left), Math.round(w.top), Math.round(w.right), Math.round(w.bottom)] };
  });
  check(/Hole too close to a bend/.test(z.sel) && z.target.some((v, i) => Math.abs(v - cam0[i]) > 1e-3), 'double-click selects the row and zooms');
  check(!z.pinIn && z.pinOnCanvas, `the pin lands in the open view, not under the window (${JSON.stringify(z)})`);
  await h.shot('flow14_window');
  // the title bar drags the window
  const hb = await page.locator('.fab-modal .modal-head').boundingBox();
  await page.mouse.move(hb.x + 120, hb.y + 15); await page.mouse.down(); await page.mouse.move(hb.x - 80, hb.y - 185, { steps: 6 }); await page.mouse.up();
  const hb2 = await page.locator('.fab-modal .modal-head').boundingBox();
  check(Math.round(hb2.x - hb.x) === -200 && Math.round(hb2.y - hb.y) === -200, `title bar drags the window (${Math.round(hb2.x - hb.x)}, ${Math.round(hb2.y - hb.y)})`);

  // ---------------------------------------------------------------- follows the model
  check(await call('get_state').then((r) => r.ok), 'tool calls work while the window stays open');
  await ok('set_parameter', { name: 'H', expression: '1 in' }, 'flange height 1"');
  check(await waitRows(() => ![...document.querySelectorAll('.fab-modal tbody tr')].some((r) => /Flange too short/.test(r.textContent))), 'a taller flange clears the finding in the open window');
  check((await rowsText()).some((r) => /Hole too close to a bend/.test(r)), 'the other findings stay');

  // ---------------------------------------------------------------- Re-check says so while it runs
  await page.click('.fab-modal .btn:has-text("Re-check")');
  check(/Checking the design/.test(await summaryText()), 'Re-check: the summary says it is checking');
  check(await waitRows(() => /\d+ errors?/.test(document.querySelector('.fab-modal .cl-sum').innerText)), 'and comes back with the counts');
  check(await page.evaluate(() => [...document.querySelectorAll('.fab-modal .fab-sev')].every((x) => ['Error', 'Warning', 'Note'].includes(x.title))), 'severity icons say what they are');

  // ---------------------------------------------------------------- Shop Machines from the window
  await page.click('.fab-notes .btn');
  await page.waitForSelector('.prefs-nav', { timeout: 5000 });
  check(await page.evaluate(() => document.querySelector('.prefs-nav .on')?.textContent) === 'Shop Machines', 'Shop Machines… opens that page of Preferences');
  await page.keyboard.press('Escape');
  check(await page.evaluate(() => !document.querySelector('.prefs-nav') && !!document.querySelector('.fab-modal')), 'Escape closes Preferences alone (the window under it stays)');
  await page.click('.fab-notes .btn');
  await page.waitForSelector('.prefs-nav', { timeout: 5000 });
  const inputs = page.locator('.prefs-page input.inp');
  const inUse = page.locator('.prefs-page label.chk input'); // plasma, laser, turret punch
  const heads = await page.evaluate(() => [...document.querySelectorAll('.prefs-page h3')].map((x) => x.textContent).join(' | '));
  // the cutting machines, the brake and the shear, then the duct machines the SHOP workspace plays (0.13.0)
  check(heads === 'Plasma table | Laser table | Turret punch | Press brake | Shear | TDC machine | Pittsburgh machine | Edger | Beader | Rolls | Welding table | Spot welder', `a section per cutting machine, then the brake, the shear and the duct machines (${heads})`);
  check(!(await inUse.nth(0).isChecked()), 'In use stays off until a size is entered');
  await inputs.nth(0).fill('8'); await inputs.nth(1).fill('8');
  check(await inUse.nth(0).isChecked(), 'entering the plasma table size ticks In use');
  await page.click('.modal-foot .btn.primary:has-text("OK")');
  check(await waitRows(() => [...document.querySelectorAll('.fab-modal tbody tr')].some((r) => /Too big for the plasma table/.test(r.textContent))), 'an 8" x 8" table: the blanks no longer fit (the window checks again)');
  check(await page.evaluate(() => JSON.stringify(window.jdcad.prefs.fab.cutting)) === '{"plasma":{"x":8,"y":8}}', 'the table is saved in the shop preferences');
  check(await page.evaluate(() => !/cutting table/.test(document.querySelector('.fab-notes').innerText)), 'the note no longer lists the cutting table as not entered');
  // a 20' x 5' laser table on order: entered, In use unticked
  await page.click('.fab-notes .btn');
  await page.waitForSelector('.prefs-nav', { timeout: 5000 });
  // the plasma table's rows are length, width, rapid speed, pierce time: the laser's length and width come next
  await inputs.nth(4).fill("20'"); await inputs.nth(5).fill("5'");
  await inUse.nth(1).uncheck();
  await page.click('.modal-foot .btn.primary:has-text("OK")');
  check(await waitRows(() => [...document.querySelectorAll('.fab-modal tbody tr')].some((r) => /Too big for the plasma table/.test(r.textContent) && /it fits the laser table once it's in use/.test(r.textContent))), 'a laser not in use yet: the blank is still too big, and the finding says the laser would take it');
  check(await page.evaluate(() => JSON.stringify(window.jdcad.prefs.fab.cutting.laser)) === '{"x":240,"y":60,"on":false}', 'the laser keeps its numbers, out of the checks');
  // the laser in use: the blank goes to it with a note
  await page.click('.fab-notes .btn');
  await page.waitForSelector('.prefs-nav', { timeout: 5000 });
  check(await inUse.nth(0).isChecked() && !(await inUse.nth(1).isChecked()), 'In use shows what was saved');
  await inUse.nth(1).check();
  await page.click('.modal-foot .btn.primary:has-text("OK")');
  check(await waitRows(() => { const t = [...document.querySelectorAll('.fab-modal tbody tr')].map((r) => r.textContent); return t.some((x) => /Cut it on the laser table/.test(x)) && !t.some((x) => /Too big for the plasma table/.test(x)); }), 'the laser in use: a note sends the blank to the laser table');

  // ---------------------------------------------------------------- Print / PDF (a browser opens the print view)
  const popup = page.waitForEvent('popup', { timeout: 10000 }).catch(() => null);
  await page.click('.fab-modal .btn:has-text("Print / PDF")');
  const pop = await popup;
  const popText = pop ? await pop.evaluate(() => document.body.innerText).catch(() => '') : '';
  check(/FAB CHECK/.test(popText) && /WHY/.test(popText) && /Sources:/.test(popText), 'Print / PDF: the report with the rules and sources');
  await pop?.close().catch(() => {});

  // ---------------------------------------------------------------- Fab Package (browser: one zip)
  await page.click('.fab-modal .btn:has-text("Fab Package")');
  await page.waitForSelector('.modal .mh-title:has-text("FAB PACKAGE")', { timeout: 30000 });
  check(/found \d+ errors? the shop can't make/.test(await page.evaluate(() => [...document.querySelectorAll('.modal')].pop().innerText)), 'errors found: the package asks first');
  const dl = page.waitForEvent('download', { timeout: 60000 });
  await page.click('.modal .btn:has-text("Make Package")');
  const zipFile = await dl.catch(() => null);
  const zip = zipFile ? readZip(new Uint8Array(await fs.readFile(await zipFile.path()))) : [];
  const names = zip.map((f) => f.name);
  check(zipFile?.suggestedFilename() === 'Untitled - Fab Package.zip' && zip.every((f) => f.crcOk), `package zip (${zipFile?.suggestedFilename()}, ${names.length} files)`);
  check(names.filter((n) => /^DXF\/.*\.dxf$/.test(n)).length === 3, `DXFs: the sheet metal part and two plates (${names.filter((n) => n.startsWith('DXF/')).join(', ')})`);
  check(names.includes('DXF/Body1 - 16 ga Galvanized steel - QTY 1.dxf'), 'the flat pattern is named with gauge, material and quantity');
  check(['Bill of Materials.csv', 'Bill of Materials.html', 'Fab Check.html', 'Untitled.step'].every((n) => names.includes(n)), 'BOM, printable report and STEP');
  const report = new TextDecoder().decode(zip.find((f) => f.name === 'Fab Check.html')?.data || new Uint8Array());
  check(/PACKAGE/.test(report) && report.includes('Untitled.step') && /Parts run into each other/.test(report), 'the report lists the findings and the package contents');
  const flat = new TextDecoder().decode(zip.find((f) => f.name === 'DXF/Body1 - 16 ga Galvanized steel - QTY 1.dxf')?.data || new Uint8Array());
  check(/OUTER_PROFILES/.test(flat) && /BEND_UP|BEND_DOWN/.test(flat), 'the DXF has the outline and the bend line');

  // ---------------------------------------------------------------- export fab_package (automation, browser: zip)
  const dl2 = page.waitForEvent('download', { timeout: 60000 });
  const exp = await ok('export', { format: 'fab_package', path: 'C:\\Jobs\\Untitled - Fab Package' }, 'export fab_package');
  const z2 = await dl2.catch(() => null);
  check(z2?.suggestedFilename() === 'Untitled - Fab Package.zip' && exp?.files.length === names.length && exp.fab_check.errors >= 1, `export fab_package (${exp?.files?.length} files)`);
  const bad = await call('export', { format: 'fab_package', path: 'Jobs' });
  check(!bad.ok && /absolute path/.test(bad.error), 'a relative folder is refused');

  // ---------------------------------------------------------------- close
  await page.click('.fab-modal .btn:has-text("Close")');
  check(await page.evaluate(() => !document.querySelector('.fab-modal') && !document.querySelector('.fab-pin') && window.jdcad.selection.length === 0), 'Close: window, pin and selection gone');
  // nothing to check: no window
  await page.evaluate(() => { for (const id of window.jdcad.vp.bodies.keys()) window.jdcad.setBodyVisible?.(id, false); });

  // ---------------------------------------------------------------- light theme
  await page.evaluate(() => { const a = window.jdcad; for (const id of a.vp.bodies.keys()) a.setBodyVisible?.(id, true); a.prefs.theme = 'light'; a.applyTheme(); a.runCommand('fab.check'); });
  await page.waitForSelector('.fab-modal', { timeout: 30000 });
  await page.evaluate(() => [...document.querySelectorAll('.fab-modal tbody tr:not(.grp)')][0]?.click());
  await page.waitForTimeout(200);
  await h.shot('flow14_light');
  await page.click('.fab-modal .btn:has-text("Close")');
  await page.evaluate(() => { const a = window.jdcad; a.prefs.theme = 'dark'; a.applyTheme(); });

  check(h.logs.filter((l) => !/favicon/.test(l)).length === 0, `no console errors (${h.logs.join(' | ').slice(0, 800)})`);
} catch (e) {
  console.error(e);
  check(false, `flow14 crashed: ${e.message}`);
} finally {
  await h.close();
}
