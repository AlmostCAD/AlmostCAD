// Scripts and add-ins (0.113.0 c115a), as a person uses them, in the browser (the browser's scripts store):
//   - UTILITIES has the ADD-INS group (Scripts and Add-Ins, Text Commands in its menu) after PREFERENCES; Ctrl+K
//     lists Scripts and Add-Ins with Shift+S; Shift+S on the canvas opens the window
//   - the window: Scripts and Add-Ins tabs; the two samples are add-ins, off; Plate Marker runs (sketch Text is in since
//     0.113.0: its command puts the part number as sketch text on a face, one undo step)
//   - Create… a script: the template opens in the editor; the person's code saved and Run: a parameter, a sketch and an
//     extrude, ONE undo step named after the script, what it printed in TEXT COMMANDS; one Ctrl+Z takes it all back
//   - a script with a mistake: the toast names its file and line
//   - Bolt Circle Run: its command on the ribbon; Run on Startup kept; its dialog: a face picked in the canvas, a
//     parameter in a length box, a count that makes the holes run into each other refused in the dialog's words, OK:
//     a sketch and Hole features through, ONE undo step; Escape in the dialog changes nothing
//   - TEXT COMMANDS: a line's answer, one undo step a line, Up brings the line back, an error with its line
//   - the AI's scripts tool: list, run refused without the person's word, run with it
//   - a reload: Bolt Circle starts by itself (Run on Startup); Stop takes its command off the ribbon
//   - no console errors
import { launch } from './harness.mjs';

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ev = (fn, arg) => page.evaluate(fn, arg);
const screenOf = (p) => ev((q) => { const vp = window.jdcad.vp; const s = vp.toScreen(q); const r = vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
const onCanvas = (q) => ev((pt) => document.elementFromPoint(pt.x, pt.y) === window.jdcad.vp.dom, q);
const undoLabels = () => ev(() => window.jdcad.doc.history.undoStack.map((s) => s.label));
const toasts = () => ev(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent));
const tcRows = () => ev(() => [...document.querySelectorAll('#text-commands .tc-row')].map((r) => r.textContent));
const winRows = () => ev(() => [...document.querySelectorAll('.sa-window .sa-row')].map((r) => ({ name: r.dataset.name, off: r.classList.contains('off'), on: r.classList.contains('on'), sub: r.querySelector('.rec-sub').textContent, tip: r.title })));
const saButton = (act) => `.sa-window .sa-tools [data-act="${act}"]`;
const counts = () => ev(() => ({ features: window.jdcad.doc.features.length, bodies: window.jdcad.vp.bodies.size }));
async function clickTab(id) { await page.click(`.sa-window .sa-tabs [data-tab="${id}"]`); await wait(300); }
async function pickRow(name) { await page.click(`.sa-window .sa-row[data-name="${name}"]`); await wait(150); }
/** promptText's box: type a name and press OK. */
async function answerPrompt(text) {
  const top = page.locator('.modal-back').last();
  await top.locator('.drow input.inp').waitFor({ timeout: 5000 });
  await top.locator('.drow input.inp').fill(text);
  await top.locator('.modal-foot .btn.primary').click();
}
/** The window's own editor (a browser opens no editor of the person's): the file's text replaced, Save. */
async function writeInEditor(code) {
  await page.waitForSelector('.modal.sa-editor textarea', { timeout: 8000 });
  await page.fill('.modal.sa-editor textarea', code);
  await page.click('.modal.sa-editor .modal-foot .btn.primary');
  await wait(300);
}
const rowInput = (label) => `.cmd-dialog .drow:has(> label[title="${label}"]) input`;

try {
  // ---------------------------------------------------------------- where it is
  await ev(() => window.jdcad.setTab('utilities'));
  await wait(300);
  const groups = await ev(() => [...document.querySelectorAll('.tb-group')].map((g) => g.dataset.group));
  const ad = groups.indexOf('ADD-INS'), pr = groups.indexOf('PREFERENCES');
  check(pr >= 0 && ad === pr + 1, `UTILITIES: ADD-INS after PREFERENCES (${groups.join(', ')})`);
  check(await ev(() => !!document.querySelector('.tb-group[data-group="ADD-INS"] [data-cmd="scripts.dialog"]')), 'its button: Scripts and Add-Ins');
  await page.click('.tb-group[data-group="ADD-INS"] .tb-group-label');
  await wait(200);
  const menu = await ev(() => [...document.querySelectorAll('.menu .menu-item')].map((m) => m.textContent));
  check(menu.some((t) => t.includes('Scripts and Add-Ins') && t.includes('Shift+S')) && menu.some((t) => t.includes('Text Commands')), `its menu: Scripts and Add-Ins (Shift+S), Text Commands (${menu.join(' | ')})`);
  await page.keyboard.press('Escape');
  const pal = await ev(() => window.__almostProgram.palette({ kind: 'list' }));
  const row = pal.find((r) => r.id === 'scripts.dialog');
  check(!!row && row.keys === 'Shift+S' && /UTILITIES › ADD-INS/.test(row.where) && row.enabled, `Ctrl+K: Scripts and Add-Ins, Shift+S, in UTILITIES › ADD-INS (${JSON.stringify(row)})`);
  check(pal.some((r) => r.id === 'scripts.textCommands'), 'Ctrl+K: Text Commands');

  // ---------------------------------------------------------------- Shift+S opens the window
  const vpBox = await ev(() => { const r = window.jdcad.vp.dom.getBoundingClientRect(); return { x: r.left + r.width - 120, y: r.top + r.height - 90 }; });
  await page.mouse.click(vpBox.x, vpBox.y);
  await page.keyboard.press('Shift+S');
  await page.waitForSelector('.sa-window', { timeout: 5000 }).catch(() => {});
  check(await ev(() => document.querySelector('.sa-window .mh-title')?.textContent === 'SCRIPTS AND ADD-INS'), 'Shift+S: the SCRIPTS AND ADD-INS window');
  check(await ev(() => document.querySelector('.sa-window').parentElement.classList.contains('nonmodal')), 'it stays open beside the model (nonmodal)');
  check(!(await ev(() => !!document.querySelector('#tbx, .toolbox.open'))), 'Shift+S is not the Toolbox (S)');
  const tabWords = await ev(() => [...document.querySelectorAll('.sa-window .sa-tabs [role="tab"]')].map((b) => b.textContent));
  check(tabWords.join() === 'Scripts,Add-Ins', `two tabs: ${tabWords.join(', ')}`);
  await clickTab('addin');
  let rows = await winRows();
  check(rows.map((r) => r.name).join() === 'Bolt Circle,Plate Marker', `Add-Ins: the two samples (${rows.map((r) => r.name)})`);
  check(/^Stopped · Holes evenly spaced/.test(rows[0].sub), `Bolt Circle is off (${rows[0].sub})`);
  check(!rows[1].off && !/Needs sketch Text/.test(rows[1].tip), `Plate Marker is not grayed: sketch Text is here (${rows[1].tip})`);
  await pickRow('Plate Marker');
  check(await ev((s) => !document.querySelector(s).disabled, saButton('run')), 'Plate Marker: Run is on');

  // ---------------------------------------------------------------- a script made, saved and run
  await clickTab('script');
  check(await ev(() => /No scripts yet/.test(document.querySelector('.sa-window .sa-list').textContent)), 'Scripts: none yet');
  await page.click(saButton('create'));
  await answerPrompt('Plate Maker');
  await page.waitForSelector('.modal.sa-editor textarea', { timeout: 8000 }).catch(() => {});
  const template = await ev(() => document.querySelector('.modal.sa-editor textarea')?.value || '');
  check(/Plate Maker: an AlmostCAD script/.test(template) && /async function run\(\)/.test(template), 'Create…: the template with comments opens in the editor');
  await writeInEditor(`// Plate Maker: a 6 x 4 x 1/2 plate
async function run() {
  await almost.parameters.set('PW', '6 in', 'plate width');
  const sk = await almost.sketch.create({ plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: 'origin', size: ['PW', 4] }] });
  await almost.features.add('extrude', { profiles: { sketch: sk.sketch }, d1: '1/2 in', op: 'new' });
  console.log('plate made');
  return (await almost.state()).bodies.length;
}
`);
  rows = await winRows();
  check(rows.length === 1 && rows[0].name === 'Plate Maker' && rows[0].on, 'the new script is listed and picked');
  const before = (await undoLabels()).length;
  await page.click(saButton('run'));
  await page.waitForFunction(() => window.jdcad.vp.bodies.size === 1, null, { timeout: 60000 }).catch(() => {});
  await wait(500);
  let c = await counts();
  check(c.bodies === 1 && c.features === 2, `Run: the plate (${JSON.stringify(c)})`);
  let labels = await undoLabels();
  check(labels.length === before + 1 && labels.at(-1) === 'Plate Maker', `three changes, ONE undo step named after the script (${labels.slice(before).join(', ')})`);
  check((await tcRows()).some((t) => t.includes('Plate Maker: plate made')), 'what it printed is in TEXT COMMANDS');
  check((await toasts()).some((t) => t === 'Plate Maker: 1'), 'its result in a toast');
  await page.mouse.click(vpBox.x, vpBox.y);
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => window.jdcad.vp.bodies.size === 0, null, { timeout: 30000 }).catch(() => {});
  c = await counts();
  check(c.bodies === 0 && c.features === 0 && !(await ev(() => !!window.jdcad.doc.data.params.PW)), `one Ctrl+Z takes the parameter, sketch and extrude back (${JSON.stringify(c)})`);
  await page.keyboard.press('Control+y');
  await page.waitForFunction(() => window.jdcad.vp.bodies.size === 1, null, { timeout: 30000 }).catch(() => {});

  // ---------------------------------------------------------------- a mistake names its file and line
  await page.click(saButton('create'));
  await answerPrompt('Broken One');
  await writeInEditor('// one\nasync function run() {\n  return missingThing.size;\n}\n');
  await page.click(saButton('run'));
  await wait(1500);
  check((await toasts()).some((t) => t === 'Broken One: Broken One.js, line 3: missingThing is not defined'), `the error toast names the file and line (${(await toasts()).join(' | ')})`);

  // ---------------------------------------------------------------- Bolt Circle on
  await clickTab('addin');
  await pickRow('Bolt Circle');
  await page.click(saButton('run'));
  await page.waitForSelector('[data-cmd="addin.Bolt_Circle.boltCircle"]', { timeout: 15000 }).catch(() => {});
  check(await ev(() => !!document.querySelector('.tb-group[data-group="ADD-INS"] [data-cmd="addin.Bolt_Circle.boltCircle"] svg')), 'Run: Bolt Circle\'s button on the ribbon, with its picture');
  rows = await winRows();
  check(/^Running/.test(rows[0].sub), `the row says Running (${rows[0].sub})`);
  check(await ev((s) => getComputedStyle(document.querySelector(s)).display !== 'none', saButton('stop')), 'Stop shows in place of Run');
  await page.click('.sa-window .sa-startup input');
  check(await ev(() => window.jdcad.prefs.scripts?.startup?.['Bolt Circle'] === true), 'Run on Startup kept');
  await page.click('.sa-window .modal-foot .btn.primary');
  check(!(await ev(() => !!document.querySelector('.sa-window'))), 'Close');

  // ---------------------------------------------------------------- the Bolt Circle dialog on the plate's top face
  await call('set_parameter', { name: 'BC', expression: '3 in' });
  await call('set_view', { view: 'top' });
  await wait(800);
  const n0 = (await undoLabels()).length;
  // Escape first: nothing changes
  await page.click('[data-cmd="addin.Bolt_Circle.boltCircle"]');
  await page.waitForSelector('.cmd-dialog', { timeout: 10000 });
  check(await ev(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim() === 'BOLT CIRCLE'), 'its dialog: BOLT CIRCLE');
  const labelsDlg = await ev(() => [...document.querySelectorAll('.cmd-dialog .drow > label')].map((l) => l.textContent));
  check(labelsDlg.join('|') === 'Face or Plane|Center|Bolt Circle Diameter|Hole Diameter|Number of Holes|Start Angle|Make', `its fields (${labelsDlg.join(', ')})`);
  await page.mouse.click(vpBox.x, vpBox.y - 200);
  await page.keyboard.press('Escape');
  await wait(800);
  check(!(await ev(() => !!document.querySelector('.cmd-dialog'))) && (await undoLabels()).length === n0, 'Escape: the dialog goes, nothing changed');

  await page.click('[data-cmd="addin.Bolt_Circle.boltCircle"]');
  await page.waitForSelector('.cmd-dialog', { timeout: 10000 });
  const top = await screenOf([3, 2, 0.5]);
  check(await onCanvas(top), 'the plate\'s top face is in sight');
  await page.mouse.click(top.x, top.y);
  await wait(500);
  check(await ev(() => /1 selected/.test(document.querySelector('.cmd-dialog .selinp')?.textContent || '')), 'a click on the face fills Face or Plane');
  await page.fill(rowInput('Bolt Circle Diameter'), 'BC');
  await page.fill(rowInput('Hole Diameter'), '7/16 in');
  await page.fill(rowInput('Number of Holes'), '30');
  await page.locator(rowInput('Number of Holes')).dispatchEvent('input');
  await wait(900);
  check(await ev(() => /run into each other/.test(document.querySelector('.cmd-dialog .msg')?.textContent || '') && document.querySelector('.cmd-dialog .btn.primary').disabled), 'thirty holes on a 3" circle: refused in the dialog\'s words, OK off');
  await page.fill(rowInput('Number of Holes'), '4');
  await page.locator(rowInput('Number of Holes')).dispatchEvent('input');
  await page.selectOption('.cmd-dialog .drow:has(> label[title="Make"]) select', 'holes');
  await wait(900);
  check(await ev(() => !document.querySelector('.cmd-dialog .btn.primary').disabled), 'four holes: OK on');
  const vol0 = (await call('get_body', { body: 'Body1' })).result?.volume_in3;
  await page.click('.cmd-dialog .btn.primary');
  await page.waitForFunction(() => window.jdcad.doc.features.some((f) => f.type === 'hole'), null, { timeout: 60000 }).catch(() => {});
  await wait(800);
  const vol1 = (await call('get_body', { body: 'Body1' })).result?.volume_in3;
  const holeVol = 4 * Math.PI * (7 / 32) ** 2 * 0.5;
  check(Number.isFinite(vol1) && Math.abs(vol0 - vol1 - holeVol) < 1e-3, `four 7/16 holes through the 1/2 plate (volume ${vol0} -> ${vol1}, ${holeVol.toFixed(4)} less)`);
  labels = await undoLabels();
  check(labels.length === n0 + 1 && labels.at(-1) === 'Bolt Circle', `the sketch and the holes: ONE undo step, Bolt Circle (${labels.slice(n0).join(', ')})`);
  const sk = await ev(() => window.jdcad.doc.features.filter((f) => f.type === 'sketch').at(-1)?.name);
  const sg = (await call('get_sketch', { sketch: sk })).result;
  check(!!sg && sg.dimensions?.some((d) => /BC/.test(d.expression || d.expr || '')), `the bolt circle's diameter follows the parameter BC (${JSON.stringify(sg?.dimensions?.map((d) => d.expression || d.expr))})`);
  check((await toasts()).some((t) => t === '4 holes on a BC bolt circle'), 'its toast');
  await page.mouse.click(vpBox.x, vpBox.y);
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => !window.jdcad.doc.features.some((f) => f.type === 'hole'), null, { timeout: 30000 }).catch(() => {});
  c = await counts();
  check(c.features === 2, `one Ctrl+Z takes the sketch and the holes back (${JSON.stringify(c)})`);

  // ---------------------------------------------------------------- (0.115.0) Plate Marker: sketch Text on the plate's top face
  await ev(() => { window.jdcad.runCommand('scripts.dialog'); });
  await page.waitForSelector('.sa-window', { timeout: 5000 }).catch(() => {});
  await clickTab('addin');
  await pickRow('Plate Marker');
  await page.click(saButton('run'));
  await page.waitForSelector('[data-cmd="addin.Plate_Marker.plateMarker"]', { timeout: 15000 }).catch(() => {});
  check(await ev(() => !!document.querySelector('.tb-group[data-group="ADD-INS"] [data-cmd="addin.Plate_Marker.plateMarker"]')), 'Run: Plate Marker\'s button on the ribbon');
  await page.click('.sa-window .modal-foot .btn.primary');
  await call('set_view', { view: 'top' });
  await wait(800);
  const m0 = (await undoLabels()).length;
  await page.click('[data-cmd="addin.Plate_Marker.plateMarker"]');
  await page.waitForSelector('.cmd-dialog', { timeout: 10000 });
  check(await ev(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim() === 'PLATE MARKER'), 'its dialog: PLATE MARKER');
  const top2 = await screenOf([3, 2, 0.5]);
  await page.mouse.click(top2.x, top2.y);
  await wait(500);
  check(await ev(() => /1 selected/.test(document.querySelector('.cmd-dialog .selinp')?.textContent || '')), 'a click on the top face fills Face');
  await page.fill('.cmd-dialog .drow:has(> label[title="Part Number"]) input', 'PM-7');
  await page.locator('.cmd-dialog .drow:has(> label[title="Part Number"]) input').dispatchEvent('input');
  await wait(400);
  await page.click('.cmd-dialog .btn.primary');
  await page.waitForFunction(() => window.jdcad.doc.features.some((f) => f.type === 'sketch' && Object.values(f.sk?.ents || {}).some((e) => e?.t === 'text')), null, { timeout: 60000 }).catch(() => {});
  await wait(800);
  const tx = await ev(() => {
    const f = window.jdcad.doc.features.filter((x) => x.type === 'sketch').at(-1);
    const ents = Object.values(f?.sk?.ents || {});
    const t = ents.find((e) => e?.t === 'text');
    return t ? { text: t.text, h: t.h } : null;
  });
  check(tx?.text === 'PM-7' && Math.abs((tx?.h || 0) - 0.5) < 1e-6, `Plate Marker: the part number as sketch Text, 1/2" high (${JSON.stringify(tx)})`);
  labels = await undoLabels();
  check(labels.length === m0 + 1 && labels.at(-1) === 'Plate Marker', `ONE undo step, Plate Marker (${labels.slice(m0).join(', ')})`);
  check((await toasts()).some((t) => t === 'Marked Body1 with PM-7'), `its toast (${(await toasts()).join(' | ')})`);
  await page.mouse.click(vpBox.x, vpBox.y);
  await page.keyboard.press('Control+z');
  await wait(1500);

  // ---------------------------------------------------------------- TEXT COMMANDS
  await ev(() => { window.jdcad.runCommand('scripts.textCommands'); });
  await wait(300);
  check(await ev(() => getComputedStyle(document.getElementById('text-commands')).display !== 'none' && document.querySelector('#text-commands .fp-title').textContent === 'TEXT COMMANDS'), 'Text Commands: the panel');
  const box = '#text-commands .tc-input input';
  await page.fill(box, '(await almost.state()).bodies.length');
  await page.press(box, 'Enter');
  await page.waitForFunction(() => document.querySelector('#text-commands .tc-row:last-child')?.classList.contains('tc-value'), null, { timeout: 15000 }).catch(() => {});
  check((await tcRows()).at(-1) === '1', `a line's answer: 1 body (${(await tcRows()).slice(-2).join(' | ')})`);
  const u0 = (await undoLabels()).length;
  await page.fill(box, "await almost.parameters.set('TC1', '2 in'); await almost.parameters.set('TC2', '3 in')");
  await page.press(box, 'Enter');
  await page.waitForFunction(() => !!window.jdcad.doc.data.params.TC2, null, { timeout: 15000 }).catch(() => {});
  await wait(400);
  labels = await undoLabels();
  check(labels.length === u0 + 1 && labels.at(-1) === 'Text command', `two parameters, one undo step (${labels.slice(u0).join(', ')})`);
  await page.press(box, 'ArrowUp');
  check((await ev((s) => document.querySelector(s).value, box)).startsWith("await almost.parameters.set('TC1'"), 'Up brings the line back');
  await page.fill(box, 'nope()');
  await page.press(box, 'Enter');
  await page.waitForFunction(() => document.querySelector('#text-commands .tc-row:last-child')?.classList.contains('tc-error'), null, { timeout: 15000 }).catch(() => {});
  check((await tcRows()).at(-1) === 'line 1: nope is not defined', `an error says its line (${(await tcRows()).at(-1)})`);
  await ev(() => { window.jdcad.runCommand('scripts.textCommands'); });

  // ---------------------------------------------------------------- the AI's tool
  const list = await call('scripts', { action: 'list' });
  check(list.ok && list.result.scripts.some((s) => s.name === 'Plate Maker') && list.result.add_ins.find((a) => a.name === 'Bolt Circle')?.running === true
    && !list.result.add_ins.find((a) => a.name === 'Plate Marker')?.cannot_run, `scripts list (${JSON.stringify(list.result || list.error).slice(0, 300)})`);
  const refused = await call('scripts', { action: 'run', name: 'Plate Maker' });
  check(!refused.ok && /person's decision/.test(refused.error), 'run without the person\'s word: refused');
  const ran = await call('scripts', { action: 'run', name: 'Plate Maker', confirmed_by_person: true });
  check(ran.ok && ran.result.result === 2 && ran.result.output.includes('plate made'), `run with it: a second plate, what it printed (${JSON.stringify(ran.result || ran.error).slice(0, 200)})`);

  // ---------------------------------------------------------------- a reload: Run on Startup; Stop
  await page.reload();
  await page.waitForFunction(() => window.jdcad && !document.getElementById('app').classList.contains('booting'), null, { timeout: 60000 });
  await page.waitForFunction(() => window.jdcad.scripting?.isRunning('Bolt Circle'), null, { timeout: 30000 }).catch(() => {});
  await ev(() => window.jdcad.setTab('utilities'));
  await wait(300);
  check(await ev(() => !!document.querySelector('[data-cmd="addin.Bolt_Circle.boltCircle"]')), 'after a reload Bolt Circle started by itself (Run on Startup)');
  await ev(() => { window.jdcad.runCommand('scripts.dialog'); });
  await page.waitForSelector('.sa-window', { timeout: 5000 });
  await clickTab('addin');
  await pickRow('Bolt Circle');
  await page.click(saButton('stop'));
  await wait(800);
  check(!(await ev(() => !!document.querySelector('[data-cmd="addin.Bolt_Circle.boltCircle"]'))), 'Stop: its button comes off the ribbon');
  rows = await winRows();
  check(/^Stopped/.test(rows[0].sub), 'the row says Stopped');
  await page.click('.sa-window .modal-foot .btn.primary');

  check(h.logs.length === 0, `no console errors${h.logs.length ? `: ${h.logs.join('\n')}` : ''}`);
} catch (e) {
  check(false, `flow127 threw: ${e.stack || e}`);
} finally {
  await h.close();
}
