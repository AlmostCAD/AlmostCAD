// flow128 (0.113.0, c114c): configurations, clicked through as a person would. Covered:
//   - UTILITIES > CONFIGURE > Configure: the CONFIGURATIONS window and the browser's Configuration row
//   - Add Column > Parameters… (W, H) and Feature Suppression… (the post); Add Configuration twice; names, cells and a
//     part number typed into the grid; the post ticked off in one row
//   - switching from the window's radio and from the browser's list: the model rebuilt at each size (volumes); one undo
//     step takes a switch back
//   - an edit made outside the table (Change Parameters) asks: All Configurations changes every row
//   - Rules: W in 24..34 stops a switch to the 36 row and says which row and why
//   - Paste Rows (the paste box): a row added from tab separated text
//   - Export Configurations…: STEP and STL of every configuration (one download each, named after the row)
//   - a text parameter in a part number ({PN})
//   - Insert Design… (SOLID > INSERT) of the saved design into a new one at 30x14; the component's menu switches it to
//     24x12; the bill of materials lists it with its part number
//   - AI control: document config_list / config_add / config_set / config_switch, component configuration, export
//     configurations, get_state's configuration
//   - Save and open again: the table and the active configuration kept; no console errors
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from './harness.mjs';

const h = await launch();
const { page, check, near } = h;
const call = async (method, params = {}) => { const r = await page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]); if (!r.ok) throw new Error(`${method}: ${r.error}`); return r.result; };
const callRaw = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
const idle = async () => { await ev(() => window.jdcad.automation.settle?.()); await ev(() => window.jdcad.regen.running); await wait(400); };
const undoTop = () => ev(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const vol = async (body) => (await call('get_body', { body })).volume_in3;
const tab = async (label) => { await page.locator('.tb-tabs > *', { hasText: label }).first().click(); await wait(300); };
const menuItem = async (label) => { await page.locator('.menu .menu-item', { hasText: label }).first().click(); await wait(300); };
const groupMenu = async (group, label) => { await page.click(`.tb-group[data-group="${group}"] .tb-group-label`); await wait(250); await menuItem(label); };
const win = '.modal:has(.cfg-dlg)';
const cell = (row, k) => page.locator(`${win} tbody tr`).nth(row).locator('td').nth(k);
const typeIn = async (loc, text) => { await loc.click(); await loc.fill(text); await loc.press('Enter'); await idle(); };
const active = () => ev(() => { const t = window.jdcad.doc.data.configs; return t.rows.find((r) => r.id === t.active)?.name; });
const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'f128-'));
const downloads = [];
page.on('download', (d) => downloads.push(d.suggestedFilename()));

try {
  // ---------------------------------------------------------------- base: a W x H x 1/2 plate with a post on it
  await call('set_parameter', { name: 'W', expression: '24 in' });
  await call('set_parameter', { name: 'H', expression: '12 in' });
  await call('add_feature', { command: 'box', inputs: { w: 'W', l: 'H', h: '1/2 in', op: 'new' }, name: 'Plate' });
  const plate = (await call('get_state')).bodies[0].name;
  await call('add_feature', { command: 'cylinder', inputs: { dia: '2 in', h: '2 in', op: 'join' } });
  await call('set_view', { view: 'home' });
  await idle();
  const POST = Math.PI * 1.5; // the post stands 1 1/2 in above the plate
  near(await vol(plate), 24 * 12 * 0.5 + POST, 1e-3, 'the 24 x 12 plate with its post');

  // ---------------------------------------------------------------- Configure: the window and the browser's row
  await tab('UTILITIES');
  await page.click('[data-cmd="config.configure"]');
  await page.waitForSelector(win, { timeout: 15000 });
  check(await page.locator(`${win} .mh-title`).textContent() === 'CONFIGURATIONS', 'the CONFIGURATIONS window opens');
  check(/Configure design/.test(await undoTop()), `Configure is one undo step (${await undoTop()})`);
  check(await page.locator('.tree-row.cfg-row select').count() === 1, 'the browser shows the Configuration row with its list');

  // Add Column > Parameters…: W and H
  await page.locator(`${win} .cfg-bar button`, { hasText: 'Add Column' }).click();
  await menuItem('Parameters…');
  await page.waitForSelector('.modal:has(.cfg-pickdlg)');
  check(await page.locator('.modal:has(.cfg-pickdlg) .mh-title').textContent() === 'ADD COLUMNS' && /Select the parameters/.test(await page.locator('.modal:has(.cfg-pickdlg) .sl-hint').textContent()), 'ADD COLUMNS, the kind said in its prompt');
  for (const n of ['W', 'H']) await page.locator('.modal:has(.cfg-pickdlg) label.cfg-pick', { has: page.locator('span', { hasText: new RegExp(`^${n}$`) }) }).locator('input').check();
  await page.locator('.modal:has(.cfg-pickdlg) .modal-foot .btn.primary').click();
  await wait(300);
  // Add Column > Feature Suppression…: the post
  await page.locator(`${win} .cfg-bar button`, { hasText: 'Add Column' }).click();
  await menuItem('Feature Suppression…');
  await page.waitForSelector('.modal:has(.cfg-pickdlg)');
  await page.locator('.modal:has(.cfg-pickdlg) label.cfg-pick', { hasText: 'Cylinder1' }).locator('input').check();
  await page.locator('.modal:has(.cfg-pickdlg) .modal-foot .btn.primary').click();
  await wait(300);
  const heads = await page.locator(`${win} thead .cfg-colname`).allTextContents();
  check(JSON.stringify(heads) === '["W","H","Cylinder1"]', `three columns: W, H, Cylinder1 (${heads})`);

  // two more configurations, named and sized in the grid
  for (let k = 0; k < 2; k++) { await page.locator(`${win} .cfg-bar button`, { hasText: 'Add Configuration' }).click(); await wait(300); }
  check(await page.locator(`${win} tbody tr`).count() === 3, 'three configurations');
  const trash = await page.locator(`${win} tbody tr .cfg-namecell button[aria-label^="Delete"]`).evaluateAll((bs) => bs.map((b) => b.disabled));
  check(JSON.stringify(trash) === '[true,false,false]', `each row has its Delete button, off on the Default and active one (${JSON.stringify(trash)})`);
  await typeIn(cell(0, 1).locator('input.cfg-name'), '24x12');
  await typeIn(cell(1, 1).locator('input.cfg-name'), '30x14');
  await typeIn(cell(2, 1).locator('input.cfg-name'), '36x18 plain');
  await typeIn(cell(0, 2).locator('input'), 'PL-{W}x{H}');
  await typeIn(cell(1, 4).locator('input'), '30 in');
  await typeIn(cell(1, 5).locator('input'), '14 in');
  await typeIn(cell(2, 4).locator('input'), '36 in');
  await typeIn(cell(2, 5).locator('input'), '18 in');
  await cell(2, 6).locator('input[type=checkbox]').uncheck();
  await idle();
  const rows = await ev(() => window.jdcad.doc.data.configs.rows.map((r) => [r.name, ...Object.values(r.cells)]));
  check(JSON.stringify(rows) === JSON.stringify([['24x12', '24 in', '12 in', true], ['30x14', '30 in', '14 in', true], ['36x18 plain', '36 in', '18 in', false]]), `the table as typed (${JSON.stringify(rows)})`);
  near(await vol(plate), 24 * 12 * 0.5 + POST, 1e-3, 'typing other rows leaves the active one (and the model) as it was');
  const bad = cell(1, 4).locator('input');
  await bad.click(); await bad.fill('30 mice'); await bad.press('Enter'); await wait(500);
  check(await bad.evaluate((e) => e.classList.contains('bad')), 'a value that does not work out is marked and refused');
  check(await ev(() => window.jdcad.doc.data.configs.rows[1].cells[window.jdcad.doc.data.configs.columns[0].id]) === '30 in', 'the refused value is not kept');
  await page.keyboard.press('Escape').catch(() => {});
  await wait(200);
  if (!(await page.locator(win).count())) { await page.click('[data-cmd="config.configure"]'); await page.waitForSelector(win); }

  // ---------------------------------------------------------------- switching: the radio, the browser list, undo
  await cell(1, 0).locator('input[type=radio]').check();
  await idle();
  check(await active() === '30x14', 'the radio makes 30x14 active');
  near(await vol(plate), 30 * 14 * 0.5 + POST, 1e-3, '30x14 rebuilt');
  check(/Configuration 30x14/.test(await undoTop()), `a switch is one undo step (${await undoTop()})`);
  await page.locator('.tree-row.cfg-row select').selectOption({ label: '36x18 plain' });
  await idle();
  check(await active() === '36x18 plain', 'the browser list makes 36x18 plain active');
  near(await vol(plate), 36 * 18 * 0.5, 1e-3, '36x18 plain rebuilt without its post');
  await ev(() => window.jdcad.undo());
  await idle();
  check(await active() === '30x14', 'Undo takes the switch back');
  near(await vol(plate), 30 * 14 * 0.5 + POST, 1e-3, '30x14 again after Undo');
  check(await ev(() => window.jdcad.regen.status.get(window.jdcad.doc.features.find((f) => f.name === 'Cylinder1').id)?.status !== 'suppressed'), 'the post computed again');

  // ---------------------------------------------------------------- an edit outside the table asks: All Configurations
  await ev(() => { window.jdcad.runCommand('parameters'); });
  await page.waitForSelector('.modal .ptable');
  const wRow = page.locator('.modal .ptable tr', { has: page.locator('input[value="W"]') }).first();
  const wExpr = wRow.locator('td').nth(1).locator('input');
  await wExpr.fill('31 in'); await wExpr.press('Enter');
  await page.waitForSelector('.modal .mh-title:text("Change configured values")', { timeout: 30000 });
  await page.locator('.modal:has(.mh-title:text("Change configured values")) .btn', { hasText: 'All Configurations' }).click();
  await wait(500);
  const ws = await ev(() => { const t = window.jdcad.doc.data.configs; return t.rows.map((r) => r.cells[t.columns[0].id]); });
  check(JSON.stringify(ws) === '["31 in","31 in","31 in"]', `All Configurations: W is 31 in in every row (${ws})`);
  await page.locator('.modal:has(.ptable) .modal-foot .btn', { hasText: 'Done' }).click().catch(() => {});
  await wait(300);
  // put the widths back through the AI's config_set (one row at a time)
  await call('document', { action: 'config_set', name: '24x12', column: 'W', value: '24 in' });
  await call('document', { action: 'config_set', name: '30x14', column: 'W', value: '30 in' });
  await call('document', { action: 'config_set', name: '36x18 plain', cells: { W: '36 in' } });
  await idle();
  near(await vol(plate), 30 * 14 * 0.5 + POST, 1e-3, 'config_set on the active row rebuilds it (30x14)');

  // ---------------------------------------------------------------- rules: a range that stops a switch
  if (!(await page.locator(win).count())) { await tab('UTILITIES'); await page.click('[data-cmd="config.configure"]'); await page.waitForSelector(win); }
  await page.locator(`${win} .cfg-bar button`, { hasText: /^ Rules$/ }).click();
  await page.waitForSelector('.modal textarea.cfg-rules');
  await page.fill('.modal textarea.cfg-rules', 'W in 24..34');
  await page.locator('.modal:has(textarea.cfg-rules) .modal-foot .btn', { hasText: 'Check' }).click();
  await wait(300);
  const fail1 = await page.locator('.modal .cfg-out .cfg-fail').first().textContent();
  check(/Rule 1 \(W in 24\.\.34\) fails on 36x18 plain: W is 3'?.*not in/.test(fail1), `Check names the row and why (${fail1})`);
  await page.locator('.modal:has(textarea.cfg-rules) .modal-foot .btn.primary').click();
  await wait(300);
  await page.locator('.tree-row.cfg-row select').selectOption({ label: '36x18 plain' });
  await idle();
  check(await active() === '30x14', 'a configuration that breaks a rule is not switched to');
  const failToast = await page.locator('.toast.error').last().textContent().catch(() => '');
  check(/fails on 36x18 plain/.test(failToast), `the toast says which row and why (${failToast})`);
  const sw = await callRaw('document', { action: 'config_switch', name: '36x18 plain' });
  check(!sw.ok && /fails on 36x18 plain/.test(sw.error), `config_switch refuses it too (${sw.error})`);
  await call('document', { action: 'config_rules', rules: [] });

  // ---------------------------------------------------------------- a configuration that breaks the model says where
  await call('document', { action: 'config_add', name: 'Zero', copy_of: '30x14' });
  await call('document', { action: 'config_set', name: 'Zero', column: 'W', value: '0 in' });
  const zs = await callRaw('document', { action: 'config_switch', name: 'Zero' });
  check(zs.ok && zs.result.active === 'Zero' && zs.result.failing_steps?.some((x) => x.feature === 'Plate' && x.message), `config_switch answers the steps that fail and why (${JSON.stringify(zs.ok ? zs.result.failing_steps : zs.error)})`);
  await call('document', { action: 'config_switch', name: '30x14' });
  await idle();
  await ev(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
  await ev(() => window.jdcad.switchConfigUI('Zero'));
  await idle();
  const zt = await page.locator('.toast.warn').last().textContent().catch(() => '');
  check(/Configuration Zero: \d+ steps? fails?: Plate/.test(zt), `the switch in the window says which steps fail (${zt})`);
  await ev(() => window.jdcad.switchConfigUI('30x14'));
  await idle();
  await call('document', { action: 'config_delete', name: 'Zero' });

  // ---------------------------------------------------------------- Paste Rows (the paste box: the clipboard is not readable here)
  await page.locator(`${win} .cfg-bar button`, { hasText: 'Paste Rows' }).click();
  await page.waitForSelector('.modal .mh-title:text("PASTE ROWS")', { timeout: 15000 });
  await page.fill('.modal:has(.mh-title:text("PASTE ROWS")) textarea', 'Name\tW\tH\tCylinder1\n42x20\t42 in\t20 in\tOff\n');
  await page.locator('.modal:has(.mh-title:text("PASTE ROWS")) .modal-foot .btn.primary').click();
  await idle();
  check(await ev(() => window.jdcad.doc.data.configs.rows.map((r) => r.name).join()) === '24x12,30x14,36x18 plain,42x20', 'Paste Rows added 42x20');

  // ---------------------------------------------------------------- a text parameter in a part number
  await call('set_parameter', { name: 'PN', expression: "'PL-' + W + 'x' + H", kind: 'text' });
  await call('document', { action: 'config_set', name: '30x14', column: 'Part Number', value: '{PN}' });
  const list = await call('document', { action: 'config_list' });
  check(list.configurations.find((r) => r.name === '30x14').part_number_now === 'PL-30x14', `{PN} in a part number reads PL-30x14 (${JSON.stringify(list.configurations[1])})`);
  check(list.drawing_table?.columns?.[0] === 'CONFIGURATION', 'config_list hands the drawing table through');

  // ---------------------------------------------------------------- Export Configurations… (STEP and STL of each row)
  await page.keyboard.press('Escape').catch(() => {});
  await wait(200);
  await groupMenu('CONFIGURE', 'Export Configurations…');
  await page.waitForSelector('.modal .mh-title:text("EXPORT CONFIGURATIONS")');
  await page.locator('.modal:has(.mh-title:text("EXPORT CONFIGURATIONS")) label.chk-row', { hasText: 'STL' }).locator('input').check();
  const n0 = downloads.length;
  await page.locator('.modal:has(.mh-title:text("EXPORT CONFIGURATIONS")) .modal-foot .btn.primary').click();
  await page.waitForFunction(() => !window.jdcad._cfgExporting, null, { timeout: 240000 }).catch(() => {});
  await wait(800);
  const got = downloads.slice(n0);
  check(got.length === 8, `8 files: STEP and STL of 4 configurations (${got.join(', ')})`);
  check(got.includes('Untitled 36x18 plain.step') || got.some((f) => /36x18 plain\.step$/.test(f)), 'named after the design and the configuration');
  check(await active() === '30x14', 'the design went back to the configuration it showed');
  near(await vol(plate), 30 * 14 * 0.5 + POST, 1e-3, '30x14 rebuilt after the export');
  check(await ev(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '') !== 'Export', 'the export made no undo step');

  // ---------------------------------------------------------------- save, then open again: the table and its active row
  const text = await ev(() => window.jdcad.doc.serialize());
  const file = path.join(tmp, 'Plate.ac3d');
  fs.writeFileSync(file, text);
  await ev(async (t) => { const a = window.jdcad; await a.loadDoc(a.doc.constructor.parse(t)); }, text);
  await idle();
  check(await active() === '30x14', 'opened again: 30x14 active');
  check(await ev(() => window.jdcad.doc.data.configs.rows.length) === 4, 'opened again: four configurations');
  const gs = await call('get_state');
  check(gs.configuration?.active === '30x14' && gs.configuration.configurations.length === 4, `get_state reports the active configuration (${JSON.stringify(gs.configuration)})`);

  // ---------------------------------------------------------------- Insert Design… into a new design, per instance
  await ev(() => window.jdcad.newDocument());
  await idle();
  await tab('SOLID');
  const chooser = page.waitForEvent('filechooser', { timeout: 15000 });
  await groupMenu('INSERT', 'Insert Design…');
  await (await chooser).setFiles(file);
  await page.waitForSelector('.modal .mh-title:text("INSERT DESIGN")', { timeout: 15000 });
  const opts = await page.locator('.modal:has(.mh-title:text("INSERT DESIGN")) select option').allTextContents();
  check(opts[0] === '24x12 (Default)', `the configurations to pick from, the Default marked (${opts})`);
  await page.locator('.modal:has(.mh-title:text("INSERT DESIGN")) select').selectOption({ label: '30x14' });
  await page.locator('.modal:has(.mh-title:text("INSERT DESIGN")) .modal-foot .btn.primary').click();
  await idle();
  const gs2 = await call('get_state');
  const ins = gs2.configuration?.inserted_designs?.[0];
  check(ins?.design === 'Plate' && ins.configuration === '30x14', `the instance went in at 30x14 (${JSON.stringify(ins)})`);
  check(/Insert Plate/.test(await undoTop()), `Insert Design is one undo step (${await undoTop()})`);
  const body2 = gs2.bodies[0].name;
  near(await vol(body2), 30 * 14 * 0.5 + POST, 1e-3, 'the inserted plate is 30 x 14');
  // the component's right-click menu switches it
  const compRow = page.locator('.tree-row[data-comp]:not([data-comp=""])').first();
  await compRow.click({ button: 'right' });
  await wait(300);
  await menuItem('Configuration: 24x12');
  await idle();
  near(await vol(body2), 24 * 12 * 0.5 + POST, 1e-3, 'the component menu switched the instance to 24x12');
  // AI: the instance to 36x18 plain, then the bill of materials
  await call('component', { action: 'configuration', component: ins.component, configuration: '36x18 plain' });
  await idle();
  near(await vol(body2), 36 * 18 * 0.5, 1e-3, 'component configuration: 36x18 plain, its post off');
  await call('component', { action: 'configuration', component: ins.component, configuration: '30x14' });
  const bom = await call('bill_of_materials');
  const rowsB = JSON.stringify(bom);
  check(/PL-30x14/.test(rowsB), `the bill of materials lists the instance with its part number (${rowsB.slice(0, 300)})`);
  // a second instance through the AI
  // a design read by its path needs the desktop app (this page is a plain browser): said in words; the same insert
  // the tool makes, from the file's text
  const aiRef = await callRaw('component', { action: 'insert_configured', path: file, configuration: '42x20' });
  check(!aiRef.ok && /needs the desktop app/.test(aiRef.error), `insert_configured by path in a browser says why (${aiRef.error})`);
  const ai = await ev((t) => window.jdcad.insertDesignText(t, { name: 'Plate', row: '42x20' }), text);
  check(ai.configuration === '42x20', `a second instance at 42x20 (${JSON.stringify(ai)})`);
  await idle();

  // ---------------------------------------------------------------- AI: a table made here, a column, export to a folder
  await call('document', { action: 'config_add' });
  await call('document', { action: 'config_column', aspect: 'component_config', targets: [ins.component] });
  await call('document', { action: 'config_add', name: 'Small' });
  await call('document', { action: 'config_set', name: 'Small', column: `${ins.component} Configuration`, value: '24x12' });
  await call('document', { action: 'config_switch', name: 'Small' });
  await idle();
  // two instances now each hold a Body1: the name alone is refused, with each one's "<component>/<body>" (0.118.0)
  const amb = await callRaw('get_body', { body: body2 });
  const firstPath = `${gs2.bodies[0].component}/${body2}`;
  check(!amb.ok && amb.error.includes(`"${firstPath}"`), `get_body by the shared name says each component path (${amb.error?.slice(0, 160)})`);
  near(await vol(firstPath), 24 * 12 * 0.5 + POST, 1e-3, 'this design\'s table switches the inserted instance (Component Configuration column)');
  const n1 = downloads.length;
  const ex = await call('export', { format: 'configurations', path: tmp, files: ['step'] });
  await wait(800);
  check(ex.files.length === 2 && downloads.length - n1 === 2, `export configurations: one STEP each (${ex.files})`);

  // the Zero configuration's plate fails on purpose (a box with no width): its warning is expected
  const errs = h.logs.filter((l) => !/Aborted\(OOM\)|Electron Security Warning|downloadable font|\[feature\] primitive Error|GPU stall|swiftshader|WebGL/i.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
  await h.close();
}
