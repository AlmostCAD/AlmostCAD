// Exploded view (Stage 13a): a welded frame, a top plate bolted on with four 1/2-13 bolts (washers and nuts) and a side
// bracket, built through the automation API, then pulled apart by hand: the Explode button and dialog (Automatic
// preview, Spacing, Cancel leaves nothing, OK is one undo step), the Sliders panel's EXPLODE row (drag, typed values,
// arrow keys, Together / Apart glides, never an undo step), picking and highlights where the bodies are shown,
// commands and sketches showing the design put together, Move with the axis arrows, Put Back, trail lines, the row
// menu, labels that follow a body, the automation tool and get_state, save + reopen, light theme and a small window.
import { launch } from './harness.mjs';

const h = await launch();
const { page, check, near } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const fails = async (method, params, re, label) => {
  const r = await call(method, params);
  check(!r.ok && re.test(r.error || ''), `${label} refused (${r.error})`);
};
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const off = (id) => page.evaluate((id) => window.jdcad.vp.bodyOffset(id), id);
const saved = () => page.evaluate(() => JSON.parse(JSON.stringify(window.jdcad.doc.data.explode ?? null)));
const amount = () => page.evaluate(() => window.jdcad.exploder.amount);
const shown = () => page.evaluate(() => window.jdcad.exploder.shown());
const undoDepth = () => page.evaluate(() => window.jdcad.doc.history.undoStack.length);
const idOf = (name) => page.evaluate((n) => [...window.jdcad.vp.bodies.keys()].find((id) => window.jdcad.doc.bodyState(id).name === n), name);
const scr = (p) => page.evaluate((p) => { const s = window.jdcad.vp.toScreen(p); const r = window.jdcad.vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
const rowsShown = () => page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .drow')].filter((r) => r.style.display !== 'none').map((r) => r.querySelector(':scope > label')?.textContent || '(?)'));
const dlgRow = (label) => page.locator('.cmd-dialog .drow').filter({ has: page.locator(`:scope > label:text-is("${label}")`) });
const pressOK = async () => {
  await page.click('.cmd-dialog .btn.primary');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 30000 }).catch(() => {});
  await settle();
};
const amountRow = () => page.evaluate(() => {
  const r = document.querySelector('#sliders .sl-row[data-explode]');
  return r ? { label: r.querySelector('label').textContent, range: +r.querySelector('input[type=range]').value, num: r.querySelector('.inp').value } : null;
});
const panelText = () => page.evaluate(() => document.querySelector('#sliders .fpanel-body')?.innerText || '');
const trails = () => page.evaluate(() => { const g = window.jdcad.vp.groups.trails; return g.children.length ? g.children[0].geometry.attributes.instanceStart.count : 0; });
/** Wait for a Together / Apart glide to end (software GL draws slowly). */
const glided = () => page.waitForFunction(() => !window.jdcad.exploder.anim, null, { timeout: 15000 }).catch(() => {});
/** Drag the EXPLODE row's slider to a fraction of its track (real mouse). */
async function drag(frac) {
  const sel = '#sliders .sl-row[data-explode] input[type=range]';
  const box = await page.locator(sel).boundingBox();
  const at = await page.locator(sel).evaluate((r) => +r.value / 100);
  const thumb = 8;
  const x0 = box.x + thumb + at * (box.width - 2 * thumb), y = box.y + box.height / 2;
  const x1 = box.x + thumb + frac * (box.width - 2 * thumb);
  await page.mouse.move(x0, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(x0 + ((x1 - x0) * i) / 10, y); await page.waitForTimeout(25); }
  await page.mouse.up();
  await page.waitForTimeout(100);
}

try {
  // ---------------------------------------------------------------- ribbon
  // (the toolbar may still be drawn again just after the app comes up: wait for the MOTION group)
  await page.waitForSelector('.tb-big[data-cmd="motion.axis"]', { timeout: 15000 }).catch(() => {});
  const motion = await page.evaluate(() => [...document.querySelector('.tb-big[data-cmd="motion.axis"]').closest('.tb-group').querySelectorAll('.tb-big')].map((b) => b.dataset.cmd));
  check(JSON.stringify(motion) === JSON.stringify(['motion.axis', 'motion.study', 'motion.explode', 'motion.sliders', 'motion.build']), `MOTION group: Machine Axis, Motion Study, Explode, Sliders, Build Steps (${motion})`);
  check(await page.evaluate(() => !!document.querySelector('.tb-big[data-cmd="motion.explode"] svg')), 'Explode has its icon');
  // nothing to pull apart yet
  await page.evaluate(() => window.jdcad.runCommand('motion.explode'));
  await page.waitForTimeout(300);
  check(await page.evaluate(() => !window.jdcad.command && /Nothing to pull apart yet/.test(document.querySelector('#toasts .toast:last-child')?.textContent || '')), 'Explode on an empty design: a note, no dialog');

  // ---------------------------------------------------------------- the assembly (automation)
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'fr', corner: 'origin', size: [36, 24] }] });
  await ok('add_feature', { command: 'fr.insert', inputs: { path: { sketch: 'Sketch1', curves: 'all' }, section: 'hss2x2x1/4', corners: 'miter' } }, 'frame');
  const holes = [[6, 0], [30, 0], [6, 24], [30, 24]];
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [-1, -1], size: [38, 26] }, ...holes.map(([x, y], i) => ({ type: 'circle', id: `h${i}`, center: [x, y], diameter: 0.5625, dimension: false }))] });
  const plateName = (await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch2' }, start: 'offset', offset: '1 in', d1: '3/8 in', op: 'new' } }, 'top plate'))?.bodies_created?.[0];
  for (const [x, y] of holes) await ok('add_feature', { command: 'part.insert', inputs: { part: '1/2-13 x 1-1/2 hex cap screw', at: { body: plateName, edge: { near: [x + 0.28125, y, 1.375] } }, fit: true, nut: 'hex', headWasher: 'sae', nutWasher: 'sae' } }, `bolt at ${x}, ${y}`);
  await ok('rename', { body: plateName, name: 'Top Plate' });
  await ok('create_sketch', { plane: 'YZ', geometry: [{ type: 'rectangle', id: 'b', corner: [8, -4], size: [8, 3] }] });
  const brName = (await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch3' }, start: 'offset', offset: '37 in', d1: '1/4 in', op: 'new' } }, 'side bracket'))?.bodies_created?.[0];
  await ok('rename', { body: brName, name: 'Bracket' });
  await ok('set_view', { view: 'iso' });
  await settle();
  const plate = await idOf('Top Plate'), bracket = await idOf('Bracket');
  const parts = await page.evaluate(() => [...window.jdcad.vp.bodies.values()].filter((b) => b.meta?.part).map((b) => ({ id: b.id, role: b.meta.part.role, host: b.meta.part.host || null })));
  check(parts.length === 16, `16 hardware bodies (${parts.length})`);
  check(parts.filter((p) => /~\dw$|~\d$/.test(p.id)).every((p) => p.host === plate), 'head side parts sit on the plate (kernel host)');
  check(parts.filter((p) => /~\d(nw|n)$/.test(p.id)).every((p) => p.host && p.host !== plate && /frame/.test(p.host)), 'nut side parts sit on a frame member');
  const screw = parts.find((p) => p.role === 'part').id, nut = parts.find((p) => p.role === 'nut').id;

  // ---------------------------------------------------------------- the dialog: Automatic preview, Spacing, Cancel
  const depth0 = await undoDepth();
  await page.click('.tb-big[data-cmd="motion.explode"]');
  await page.waitForSelector('.cmd-dialog');
  await page.waitForTimeout(300);
  check(await page.evaluate(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim()) === 'EXPLODE', 'dialog title EXPLODE');
  check(JSON.stringify(await rowsShown()) === JSON.stringify(['Bodies', 'Stays Put', 'Type', 'Spacing', 'Frame Members', 'Trail Lines']), `Automatic rows (${await rowsShown()})`);
  check(JSON.stringify(await dlgRow('Frame Members').locator('option').allTextContents()) === JSON.stringify(['One Piece', 'Separate']), 'Frame Members: One Piece / Separate');
  check(await dlgRow('Type').locator('select').inputValue() === 'auto', 'opens on Automatic (no exploded view yet)');
  check(await dlgRow('Spacing').locator('input').inputValue() === '5 3/4"', `Spacing starts at 15 % of the size (${await dlgRow('Spacing').locator('input').inputValue()})`);
  check(await page.evaluate(() => /All visible bodies/.test(document.querySelector('.cmd-dialog .selinp')?.textContent)), 'Bodies: all visible bodies unless some are picked');
  let o = await off(plate);
  near(o[2], 5.75, 1e-6, 'preview: the plate comes up off the frame by the spacing');
  near((await off(bracket))[0], 5.75, 1e-6, 'preview: the bracket comes off the side');
  check((await off(screw))[2] > o[2] + 1.5 && (await off(nut))[2] < 0, 'preview: the screw comes out above the plate, the nut drops below the frame');
  check(await saved() === null, 'nothing in the design while the dialog is open');
  check(await page.evaluate(() => window.jdcad.exploder.blocked() === null && window.jdcad.exploder.shown() === 1), 'shown fully apart in the dialog');
  await dlgRow('Spacing').locator('input').fill('0');
  await page.waitForTimeout(200);
  check(/Spacing: must be more than zero/.test(await page.evaluate(() => document.querySelector('.cmd-dialog .msg')?.textContent || '')), 'Spacing 0: the dialog says why');
  await page.click('.cmd-dialog .btn.primary');
  await page.waitForTimeout(300);
  check(await page.evaluate(() => window.jdcad.command?.id === 'motion.explode') && await saved() === null, 'Spacing 0: OK does not go through, the dialog stays open');
  await dlgRow('Spacing').locator('input').fill('3 in');
  await page.waitForTimeout(200);
  near((await off(plate))[2], 3, 1e-6, 'Spacing 3": the plate comes up 3"');
  check(await page.evaluate(() => !document.querySelector('.cmd-dialog .msg') || document.querySelector('.cmd-dialog .msg').offsetParent === null || !/Spacing/.test(document.querySelector('.cmd-dialog .msg').textContent)), 'the message goes away');
  await h.shot('flow16_dialog_auto');
  await page.click('.cmd-dialog .btn:has-text("Cancel")');
  await page.waitForTimeout(200);
  check(await saved() === null && await undoDepth() === depth0, 'Cancel: nothing saved, no undo step');
  check((await off(plate))[2] === 0, 'Cancel: the design is put together again');

  // ---------------------------------------------------------------- OK: one undo step, the Sliders panel opens on it
  check(await page.evaluate(() => getComputedStyle(document.getElementById('sliders')).display === 'none'), 'Sliders panel closed before');
  await page.click('.tb-big[data-cmd="motion.explode"]');
  await page.waitForSelector('.cmd-dialog');
  await pressOK();
  check(await undoDepth() === depth0 + 1, 'OK: one undo step');
  check(await page.evaluate(() => window.jdcad.doc.history.undoStack.at(-1).label) === 'Explode', 'named "Explode"');
  let sv = await saved();
  check(sv && Object.keys(sv.offsets).length === 18 && sv.amount === 1 && sv.trails === true && sv.gap === 5.75 && sv.frames === 'together', `saved arrangement (${sv && Object.keys(sv.offsets).length} bodies, amount ${sv?.amount}, gap ${sv?.gap})`);
  check(await page.evaluate(() => getComputedStyle(document.getElementById('sliders')).display !== 'none'), 'the first exploded view opens the Sliders panel');
  let ar = await amountRow();
  check(ar && ar.label === 'Amount' && ar.range === 100 && ar.num === '100 %', `EXPLODE row: Amount 100 % (${JSON.stringify(ar)})`);
  check(/EXPLODE/.test(await panelText()) && await page.locator('#sliders button:has-text("Together")').count() === 1 && await page.locator('#sliders button:has-text("Apart")').count() === 1, 'Together and Apart buttons');
  // one per piece that moved: the plate, the bracket and each of the 16 bolts, washers and nuts
  check(await trails() === 18, `trail lines: one per piece that moved (${await trails()})`);
  await page.evaluate(() => window.jdcad.vp.fitAll());
  await page.mouse.move(1500, 200);
  await page.waitForTimeout(300);
  await h.shot('flow16_exploded');

  // ---------------------------------------------------------------- picking where the bodies are shown
  const at = [18, 12, 1.375 + 5.75];
  const p = await scr(at);
  await page.mouse.move(p.x, p.y); await page.waitForTimeout(150);
  await page.mouse.click(p.x, p.y); await page.waitForTimeout(250);
  const sel = await page.evaluate(() => window.jdcad.selection.map((s) => ({ kind: s.kind, bodyId: s.bodyId, p: s.p })));
  // (0.11: one click picks the whole part — Body Priority is on by default)
  check(sel.length === 1 && sel[0].bodyId === plate && sel[0].kind === 'body', `a click on the plate where it is shown picks it (${JSON.stringify(sel)})`);
  near(sel[0]?.p?.[2], 1.375, 1e-4, 'the picked point is in model space');
  const hl = await page.evaluate(() => window.jdcad.vp.groups.highlight.children.map((c) => c.position.toArray()));
  check(hl.length >= 1 && Math.abs(hl[0][2] - 5.75) < 1e-6, `the highlight is drawn where the plate is shown (${JSON.stringify(hl)})`);
  // box select (window) around where the bracket is shown
  await page.evaluate(() => window.jdcad.setSelection([]));
  const b0 = await scr([38.25 + 5.75 - 0.6, 7, -5]), b1 = await scr([38.25 + 5.75 + 0.6, 17, 0.5]);
  const xs = [b0.x, b1.x], ys = [b0.y, b1.y];
  // a window starts on empty space (0.11: a press on a part is a click): from the top or the bottom left
  const free = (x, y) => page.evaluate(([x, y]) => { const a = window.jdcad, r = a.vp.dom.getBoundingClientRect(); return document.elementFromPoint(x, y) === a.vp.dom && !a.pickAt(x - r.left, y - r.top, new Set(['face', 'body'])); }, [x, y]);
  let wx0 = Math.min(...xs) - 30, wy0 = Math.min(...ys) - 30, wx1 = Math.max(...xs) + 30, wy1 = Math.max(...ys) + 30;
  if (!(await free(wx0, wy0))) [wy0, wy1] = [wy1, wy0];
  check(await free(wx0, wy0), 'the window starts on empty space');
  await page.mouse.move(wx0, wy0); await page.mouse.down();
  await page.mouse.move(wx1, wy1, { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(200);
  const boxSel = await page.evaluate(() => window.jdcad.selection.map((s) => s.bodyId));
  check(boxSel.includes(bracket), `a window around the shown bracket selects it (${boxSel.length} bodies)`);
  await page.evaluate(() => window.jdcad.setSelection([]));

  // ---------------------------------------------------------------- the EXPLODE row: drag, type, arrows, glide (no undo)
  const depth1 = await undoDepth();
  await drag(0.5);
  let t = await amount();
  check(t > 0.4 && t < 0.6, `drag to the middle (${t})`);
  near((await off(plate))[2], 5.75 * t, 1e-6, 'the plate follows the slider');
  check((await amountRow()).num === `${Math.round(t * 100)} %`, 'value box follows');
  check(await undoDepth() === depth1, 'sliding is never an undo step');
  check((await saved()).amount === t, 'the design keeps the amount');
  const num = page.locator('#sliders .sl-row[data-explode] .inp');
  await num.click(); await num.fill('25'); await num.press('Enter');
  near(await amount(), 0.25, 1e-9, 'typed 25 → 25 %');
  check((await amountRow()).num === '25 %' && (await amountRow()).range === 25, 'row shows 25 %');
  await num.click(); await num.fill('%'); await num.press('Enter');
  check(await page.evaluate(() => document.querySelector('#sliders .sl-row[data-explode] .inp').classList.contains('bad')) && Math.abs(await amount() - 0.25) < 1e-9, 'a lone % is not a number');
  await num.press('Escape');
  await num.click(); await num.fill('150'); await num.press('Enter');
  check(await page.evaluate(() => document.querySelector('#sliders .sl-row[data-explode] .inp').classList.contains('bad')), '150 is marked bad');
  await num.press('Escape');
  check((await amountRow()).num === '25 %' && !(await page.evaluate(() => document.querySelector('#sliders .sl-row[data-explode] .inp').classList.contains('bad'))), 'Escape puts it back');
  await num.click(); await num.press('ArrowUp');
  near(await amount(), 0.26, 1e-9, 'ArrowUp: one step (1 %) more');
  await num.press('Shift+ArrowDown');
  near(await amount(), 0.1, 1e-9, 'Shift+ArrowDown: 16 steps less');
  await num.press('Escape');
  // Apart glides over about a second (software GL draws few frames, so time the glide instead of sampling it)
  const glideMs = await page.evaluate(() => new Promise((res) => {
    const t0 = performance.now();
    const off = window.jdcad.on('explode', (e) => { if (e.amount === 1) { off(); res(performance.now() - t0); } });
    [...document.querySelectorAll('#sliders button')].find((b) => b.textContent.trim() === 'Apart').click();
  }));
  check(glideMs >= 850, `Apart glides there (${Math.round(glideMs)} ms)`);
  near(await amount(), 1, 1e-9, 'Apart: fully apart');
  await page.click('#sliders button:has-text("Together")');
  await glided();
  near(await amount(), 0, 1e-9, 'Together: put together');
  check((await trails()) === 0, 'no trail lines when put together');
  check(await undoDepth() === depth1, 'still no undo step');
  await page.click('#sliders button:has-text("Apart")');
  await glided();

  // ---------------------------------------------------------------- commands and sketches show it put together
  await page.evaluate(() => window.jdcad.runCommand('measure'));
  await page.waitForTimeout(200);
  check(await shown() === 0 && (await off(plate))[2] === 0, 'Measure open: put together');
  check(/Finish or cancel the open command/.test(await panelText()), 'the panel says why');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check(await shown() === 1 && (await off(plate))[2] === 5.75, 'Measure closed: apart again');
  await page.evaluate(() => window.jdcad.setSelection([{ kind: 'plane', ref: { kind: 'origin', name: 'XY' }, key: 'plane:origin:XY' }]));
  await page.evaluate(() => window.jdcad.runCommand('sketch.create'));
  await page.waitForFunction(() => window.jdcad.mode === 'sketch', null, { timeout: 10000 }).catch(() => {});
  check(await shown() === 0, 'in a sketch: put together');
  await page.evaluate(() => window.jdcad.exitSketchMode(false));
  await settle();
  check(await shown() === 1, 'sketch closed: apart again');
  if (await page.evaluate(() => window.jdcad.doc.features.at(-1).type === 'sketch' && !Object.keys(window.jdcad.doc.features.at(-1).sk.ents).some((k) => k !== '_o'))) await page.evaluate(() => window.jdcad.undo());
  await settle();

  // ---------------------------------------------------------------- Move with the arrows
  await page.evaluate((b) => window.jdcad.setSelection([{ kind: 'body', bodyId: b }]), bracket);
  await page.click('.tb-big[data-cmd="motion.explode"]');
  await page.waitForSelector('.cmd-dialog');
  await page.waitForTimeout(300);
  check(await dlgRow('Type').locator('select').inputValue() === 'move', 'picked bodies (or an exploded view) open on Move');
  check(JSON.stringify(await rowsShown()) === JSON.stringify(['Bodies', 'Type', 'X Distance', 'Y Distance', 'Z Distance', 'Trail Lines']), `Move rows (${await rowsShown()})`);
  check(await page.evaluate(() => document.querySelector('.cmd-dialog .selinp')?.textContent.includes('1 body')), 'the bracket is in Bodies');
  const arrows = await page.evaluate(() => window.jdcad.command.arrows?.map((m) => ({ c: m.color.toString(16), o: m.origin.toArray(), v: m.value })));
  check(arrows?.length === 3 && arrows.map((a) => a.c).join() === 'e0533f,3aa655,2f8fd8', `three arrows, X red / Y green / Z blue (${JSON.stringify(arrows?.map((a) => a.c))})`);
  await dlgRow('Z Distance').locator('input').fill('4 in');
  await page.waitForTimeout(200);
  o = await off(bracket);
  check(Math.abs(o[0] - 5.75) < 1e-6 && Math.abs(o[2] - 4) < 1e-6, `Z Distance 4": the bracket goes up from where it is (${o})`);
  // drag the X arrow out by its head
  const head = await page.evaluate(() => { const m = window.jdcad.command.arrows[0]; const v = m.head.position.clone(); const s = window.jdcad.vp.toScreen(v); const r = window.jdcad.vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; });
  const tail = await page.evaluate(() => { const m = window.jdcad.command.arrows[0]; const s = window.jdcad.vp.toScreen(m.origin); const r = window.jdcad.vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; });
  const dir = { x: head.x - tail.x, y: head.y - tail.y };
  const L = Math.hypot(dir.x, dir.y) || 1;
  await page.mouse.move(head.x, head.y); await page.waitForTimeout(100);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) { await page.mouse.move(head.x + (dir.x / L) * 10 * i, head.y + (dir.y / L) * 10 * i); await page.waitForTimeout(30); }
  await page.mouse.up();
  await page.waitForTimeout(200);
  const dx = await dlgRow('X Distance').locator('input').inputValue();
  o = await off(bracket);
  check(dx !== '0 in' && o[0] > 5.75 + 0.5, `dragging the X arrow moves the bracket out (${dx}, offset ${o[0]})`);
  await h.shot('flow16_move');
  const depth2 = await undoDepth();
  await pressOK();
  check(await undoDepth() === depth2 + 1 && await page.evaluate(() => window.jdcad.doc.history.undoStack.at(-1).label) === 'Move Exploded Bodies', 'OK: one undo step "Move Exploded Bodies"');
  sv = await saved();
  check(Math.abs(sv.offsets[bracket][2] - 4) < 1e-6 && sv.offsets[bracket][0] > 6, 'the move is saved');
  check(await amount() === 1, 'shown fully apart after the change');
  await page.evaluate(() => window.jdcad.undo());
  await settle();
  check(Math.abs((await saved()).offsets[bracket][2]) < 1e-9 && (await off(bracket))[2] === 0, 'undo puts the bracket back where Automatic had it');
  await page.evaluate(() => window.jdcad.redo());
  await settle();
  check(Math.abs((await off(bracket))[2] - 4) < 1e-6, 'redo');

  // ---------------------------------------------------------------- Put Back
  await page.evaluate((b) => window.jdcad.setSelection([{ kind: 'body', bodyId: b }]), bracket);
  await page.click('.tb-big[data-cmd="motion.explode"]');
  await page.waitForSelector('.cmd-dialog');
  await dlgRow('Type').locator('select').selectOption('reset');
  await page.waitForTimeout(200);
  check(JSON.stringify(await rowsShown()) === JSON.stringify(['Bodies', 'Type', 'Trail Lines']), `Put Back rows (${await rowsShown()})`);
  check((await off(bracket))[0] === 0, 'Put Back: the bracket goes home in the preview');
  near((await off(plate))[2], 5.75, 1e-6, 'the rest stay apart');
  await pressOK();
  check(!(await saved()).offsets[bracket] && await page.evaluate(() => window.jdcad.doc.history.undoStack.at(-1).label) === 'Put Back', 'Put Back saved');

  // ---------------------------------------------------------------- trail lines and the row menu
  const nTrails = await trails();
  check(nTrails > 0, `trail lines drawn (${nTrails})`);
  await page.click('#sliders .sl-row[data-explode] label', { button: 'right' });
  await page.waitForTimeout(150);
  const menu = await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item')].map((m) => m.textContent.trim()));
  check(menu.some((x) => /Edit Exploded View/.test(x)) && menu.some((x) => /Trail Lines/.test(x)) && menu.some((x) => /Delete Exploded View/.test(x)), `row menu (${menu.join(' | ')})`);
  await page.click('.menu .menu-item:has-text("Trail Lines")');
  await page.waitForTimeout(150);
  check(await trails() === 0 && (await saved()).trails === false, 'Trail Lines off');
  check(await amount() === 1, 'the amount stays');
  await page.evaluate(() => window.jdcad.undo());
  await settle();
  check(await trails() === nTrails, 'undo: trail lines back');
  // hiding a body takes its trail away
  await page.evaluate((b) => window.jdcad.setBodiesVisible([b], false), plate);
  check(await trails() === nTrails - 1, 'a hidden body has no trail line');
  await page.evaluate((b) => window.jdcad.setBodiesVisible([b], true), plate);

  // ---------------------------------------------------------------- labels and overlays that sit on a body follow it
  const lab = await page.evaluate((b) => {
    const vp = window.jdcad.vp;
    const el = document.createElement('div');
    el.className = 'fab-pin info';
    const l = vp.addLabel(el, [18, 12, 1.375], { bodyId: b });
    vp.render();
    const s = vp.toScreen([18, 12, 1.375 + vp.bodyOffset(b)[2]]);
    const out = { left: parseFloat(el.style.left), top: parseFloat(el.style.top), x: s.x, y: s.y };
    l.remove();
    return out;
  }, plate);
  check(Math.abs(lab.left - lab.x) < 0.5 && Math.abs(lab.top - lab.y) < 0.5, `a label on the plate is drawn where the plate is shown (${JSON.stringify(lab)})`);

  // ---------------------------------------------------------------- automation
  let st = await ok('get_state');
  check(st?.exploded_view?.bodies_moved === 17 && st.exploded_view.amount_percent === 100 && st.exploded_view.trail_lines === true, `get_state exploded_view (${JSON.stringify(st?.exploded_view)})`);
  let r = await ok('explode', { action: 'amount', amount: 40 });
  check(r?.amount_percent === 40 && Math.abs(await amount() - 0.4) < 1e-9, 'explode amount 40');
  check((await amountRow()).num === '40 %', 'the panel follows');
  r = await ok('explode', { action: 'move', bodies: ['Bracket'], move: [0, '2 in', 0] });
  check(Math.abs(r?.bodies_moved?.find((b) => b.body === 'Bracket')?.offset?.[1] - 2) < 1e-6 && r.amount_percent === 100, `explode move (${JSON.stringify(r?.bodies_moved?.find((b) => b.body === 'Bracket'))})`);
  r = await ok('explode', { action: 'put_back' });
  check(r?.exploded === false && await saved() === null, 'explode put_back (all): no exploded view');
  check(/No exploded view yet/.test(await panelText()), 'the panel shows the empty hint');
  r = await ok('explode', { bodies: ['Top Plate', ...parts.filter((x) => x.host === plate).map((x) => x.id)], spacing: 2, trail_lines: false });
  check(r?.exploded && r.spacing === 2 && r.trail_lines === false, `explode auto on the plate and its bolts (${r?.bodies_moved?.length} moved)`);
  check((await off(plate))[2] === 0 && (await off(screw))[2] > 1, 'the plate is the piece that stays; its screws come out');
  check(r.bodies_moved.length === 8, `only the picked bodies moved (${r.bodies_moved.length})`);
  r = await ok('explode', { stays_put: 'Top Plate', frames: 'apart' });
  check((await off(plate))[2] === 0 && (await off(bracket))[0] !== 0, 'stays_put keeps the plate where it is');
  await fails('explode', { action: 'fly' }, /action: one of/, 'a bad action');
  await fails('explode', { action: 'amount', amount: 150 }, /0 to 100/, 'amount 150');
  await fails('explode', { action: 'move', move: [1, 0, 0] }, /bodies/, 'move without bodies');
  await fails('explode', { spacing: '-2 in' }, /spacing/, 'negative spacing');
  // the dialog blocks the tool
  await page.click('.tb-big[data-cmd="motion.explode"]');
  await page.waitForSelector('.cmd-dialog');
  await fails('explode', { action: 'amount', amount: 10 }, /Explode command is open/, 'explode while the dialog is open');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // ---------------------------------------------------------------- save + reopen keeps it, at its amount
  await ok('explode', { action: 'amount', amount: 60 });
  const text = await page.evaluate(() => window.jdcad.doc.serialize());
  check(/"explode"/.test(text) && JSON.parse(text).explode.amount === 0.6, 'the file holds the exploded view and its amount');
  await page.evaluate(async (t) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(t)); }, text);
  await settle();
  await page.waitForTimeout(300);
  near(await amount(), 0.6, 1e-9, 'reopened at 60 %');
  near((await off(await idOf('Bracket')))[0], (await saved()).offsets[await idOf('Bracket')][0] * 0.6, 1e-6, 'and shown that way');

  // ---------------------------------------------------------------- Delete Exploded View
  await page.click('#sliders .sl-row[data-explode] label', { button: 'right' });
  await page.click('.menu .menu-item:has-text("Delete Exploded View")');
  await page.waitForTimeout(150);
  check(await saved() === null && (await off(await idOf('Bracket')))[0] === 0, 'Delete Exploded View');
  await page.evaluate(() => window.jdcad.undo());
  await settle();
  check(await saved() !== null && (await amountRow())?.num === '60 %', 'undo brings it back at the amount it showed');

  // ---------------------------------------------------------------- light theme + a small window
  await page.evaluate(() => { window.jdcad.prefs.theme = 'light'; window.jdcad.applyPrefs(); });
  await page.waitForTimeout(300);
  await page.click('.tb-big[data-cmd="motion.explode"]');
  await page.waitForSelector('.cmd-dialog');
  await dlgRow('Type').locator('select').selectOption('auto');
  await page.waitForTimeout(300);
  await h.shot('flow16_light');
  await page.setViewportSize({ width: 1050, height: 530 });
  await page.waitForTimeout(400);
  const fit = await page.evaluate(() => {
    const d = document.querySelector('.cmd-dialog').getBoundingClientRect();
    const cv = window.jdcad.vp.dom.getBoundingClientRect();
    const body = document.querySelector('.cmd-dialog .fpanel-body');
    return { inside: d.top >= cv.top - 1 && d.bottom <= cv.bottom + 1 && d.left >= cv.left - 1 && d.right <= cv.right + 1, scroll: body.scrollHeight > body.clientHeight + 1, h: d.height, cvh: cv.height };
  });
  check(fit.inside, `the dialog stays inside the canvas at 1050 x 530 (${JSON.stringify(fit)})`);
  await h.shot('flow16_small');
  await page.keyboard.press('Escape');
} catch (err) {
  console.log('FAIL exception', err);
  process.exitCode = 1;
} finally {
  console.log(h.logs.join('\n'));
  await h.close();
}
