// Live sliders: a small gantry (rail, gantry on X, carriage on Y riding on it, a way cover whose length follows X)
// built through the automation API, then jogged by hand in the Sliders panel: slider drag (one undo step, the rows are
// not rebuilt under the pointer), typed targets that glide (held inside the travel), Home / Center, arrow-key nudges,
// the corner readout, pinned parameters (pin menu, drag, slider range, unpin, rename, save + reopen), blocked states
// (command, sketch), rolled-back axes, the row menus (Set Home Here, Go Home, Edit Feature), a rotary axis, closing and
// reopening.
import { launch } from './harness.mjs';

const h = await launch();
const { page, check, near } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const idle = () => page.evaluate(() => window.jdcad.live.idle());
const param = (n) => page.evaluate((x) => window.jdcad.doc.paramValue(x), n);
const undoDepth = () => page.evaluate(() => window.jdcad.doc.history.undoStack.length);
const bbox = async (body) => (await ok('get_body', { body }, `get_body ${body}`))?.bbox;
const rows = () => page.evaluate(() => [...document.querySelectorAll('#sliders .sl-row')].map((r) => ({
  axis: r.dataset.axis || null, param: r.dataset.param || null, off: r.classList.contains('off'),
  letterClass: r.querySelector('.sl-letter')?.className || null, num: r.querySelector('.inp').value,
  range: { min: +r.querySelector('input[type=range]').min, max: +r.querySelector('input[type=range]').max, value: +r.querySelector('input[type=range]').value },
})));
const panelText = () => page.evaluate(() => document.querySelector('#sliders .fpanel-body')?.innerText || '');
const visible = () => page.evaluate(() => { const el = document.getElementById('sliders'); return !!el && getComputedStyle(el).display !== 'none'; });

/** Drag a row's slider from its thumb to a fraction of the track (real mouse). */
async function drag(sel, frac) {
  const box = await page.locator(sel).boundingBox();
  const at = await page.locator(sel).evaluate((r) => (+r.value - +r.min) / (+r.max - +r.min));
  const thumb = 8; // half the native thumb's travel inset
  const x0 = box.x + thumb + at * (box.width - 2 * thumb), y = box.y + box.height / 2;
  const x1 = box.x + thumb + frac * (box.width - 2 * thumb);
  await page.mouse.move(x0, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) { await page.mouse.move(x0 + ((x1 - x0) * i) / 12, y); await page.waitForTimeout(25); }
  await page.mouse.up();
  await idle();
}

try {
  // ---------------------------------------------------------------- ribbon
  const groups = await page.evaluate(() => [...document.querySelectorAll('.tb-group-label')].map((e) => e.textContent.trim()));
  check(groups.includes('MOTION'), `MOTION group on the SOLID tab (${groups.join(', ')})`);
  check(await page.locator('.tb-big[data-cmd="motion.axis"]').count() === 1 && await page.locator('.tb-big[data-cmd="motion.sliders"]').count() === 1, 'Machine Axis and Sliders buttons');
  check(!(await visible()), 'Sliders panel closed at first');

  // ---------------------------------------------------------------- the gantry (automation)
  await ok('set_parameter', { name: 'L', expression: '40 in', comment: 'rail length' });
  const box = async (name, corner, size, offset, dist) => {
    await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: name, corner, size }] }, `sketch ${name}`);
    const sk = (await ok('get_state'))?.sketches?.at(-1)?.name;
    const r = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk }, ...(offset ? { start: 'offset', offset } : {}), d1: dist, op: 'new' } }, `extrude ${name}`);
    return r?.bodies_created?.[0];
  };
  const rail = await box('rail', 'origin', ['L', 4], 0, 2); // anchored at the origin: a longer rail grows to +X
  const gantry = await box('gantry', [0, -1], [4, 6], 2, 4);
  const carriage = await box('carriage', [0.5, 0], [3, 2], 6, 1.5);
  check(!!rail && !!gantry && !!carriage, `three bodies (${rail}, ${gantry}, ${carriage})`);

  const ax = await ok('add_feature', { command: 'motion.axis', inputs: { bodies: [{ body: gantry }, { body: carriage }], kind: 'linear', axis: 'X', letter: 'X', pos: 0, min: 0, max: 'L - 4 in', home: 0 } }, 'X axis');
  check(ax?.feature?.name === 'X Axis' && ax.feature.status === 'ok', `X Axis ok (${ax?.feature?.name} ${ax?.feature?.status})`);
  check(await visible(), 'a new machine axis opens the Sliders panel');
  const ay = await ok('add_feature', { command: 'motion.axis', inputs: { bodies: [{ body: carriage }], kind: 'linear', axis: 'Y', letter: 'Y', pos: 0, min: 0, max: 3, home: 0 } }, 'Y axis');
  check(ay?.feature?.name === 'Y Axis', 'Y Axis');
  // the way cover runs from the gantry's front face to the end of the rail: its length follows X
  await ok('create_sketch', {
    plane: 'XY',
    geometry: [{ type: 'rectangle', id: 'cover', corner: [4, 0.5], size: [36, 3], dimension: false }],
    dimensions: [
      { a: 'origin', b: 'cover.p1', type: 'horizontal', value: '4 in + X' },
      { a: 'origin', b: 'cover.p2', type: 'horizontal', value: 'L' },
      { a: 'origin', b: 'cover.p1', type: 'vertical', value: 0.5 },
      { a: 'cover.left', value: 3 },
    ],
  }, 'way cover sketch');
  const coverSk = (await ok('get_state'))?.sketches?.at(-1)?.name;
  const cv = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: coverSk }, start: 'offset', offset: 2, d1: 0.5, op: 'new' } }, 'way cover');
  const cover = cv?.bodies_created?.[0];

  let st = await ok('get_state');
  const axes = st?.machine_axes || [];
  check(axes.length === 2 && axes[0].axis === 'X' && axes[1].axis === 'Y', `get_state machine_axes X, Y (${axes.map((a) => a.axis)})`);
  check(axes[0]?.travel?.join() === '0,36' && axes[0].unit === 'in' && axes[0].moves.length === 2, `X travel 0..36 in, moves 2 bodies (${JSON.stringify(axes[0])})`);

  // ---------------------------------------------------------------- rows
  let rs = await rows();
  check(rs.length === 2 && rs[0].axis === 'X' && rs[1].axis === 'Y', `two axis rows (${rs.map((r) => r.axis)})`);
  check(/c-red/.test(rs[0].letterClass) && /c-green/.test(rs[1].letterClass), `X red, Y green (${rs.map((r) => r.letterClass)})`);
  check(rs[0].range.min === 0 && rs[0].range.max === 36 && rs[0].num === '0"', `X slider over the travel, value 0" (${JSON.stringify(rs[0])})`);
  check((await panelText()).includes('No parameters pinned yet'), 'PARAMETERS empty hint');
  await h.shot('flow12_panel');

  // ---------------------------------------------------------------- drag X: one undo step, live model, rows kept
  await page.evaluate(() => { document.querySelector('#sliders .sl-row[data-axis="X"] input[type=range]').dataset.mark = 'same'; });
  const before = await undoDepth();
  await drag('#sliders .sl-row[data-axis="X"] input[type=range]', 0.5);
  const x1 = await param('X');
  check(x1 > 14 && x1 < 22, `X dragged to the middle (${x1})`);
  check(Math.abs(x1 * 16 - Math.round(x1 * 16)) < 1e-9, `X lands on a 1/16" step (${x1})`);
  check(await undoDepth() === before + 1, 'the whole drag is one undo step');
  check(await page.evaluate(() => document.querySelector('#sliders .sl-row[data-axis="X"] input[type=range]')?.dataset.mark === 'same'), 'the row was not rebuilt under the pointer');
  let g = await bbox(gantry), c = await bbox(carriage), w = await bbox(cover);
  near(g?.min[0], x1, 1e-6, 'gantry followed X');
  near(c?.min[0], x1 + 0.5, 1e-6, 'carriage rides on the gantry');
  near(w?.size[0], 36 - x1, 1e-6, 'way cover length = 36 - X');
  near((await bbox(rail))?.min[0], 0, 1e-9, 'rail stays');
  const label = await page.evaluate(() => window.jdcad.doc.history.undoStack.at(-1).label);
  check(label === 'Jog X', `undo step named "Jog X" (${label})`);
  const ro = await page.evaluate(() => document.getElementById('coords').textContent);
  check(/^X .+ {3}Y 0"$/.test(ro), `corner readout shows the axes (${ro})`);
  await page.waitForTimeout(1800);
  check(await page.evaluate(() => document.getElementById('coords').textContent) === '', 'readout clears after the move');

  await page.evaluate(() => window.jdcad.undo());
  await idle();
  near(await param('X'), 0, 1e-12, 'undo puts X back');
  near((await bbox(gantry))?.min[0], 0, 1e-6, 'undo puts the gantry back');
  check((await rows())[0].num === '0"', 'the value box follows undo');
  await page.evaluate(() => window.jdcad.redo());
  await idle();
  near(await param('X'), x1, 1e-12, 'redo');

  // ---------------------------------------------------------------- typed values glide, held inside the travel
  const xNum = page.locator('#sliders .sl-row[data-axis="X"] .inp');
  await xNum.click();
  await xNum.fill('30');
  // every value X takes on its way, watched in the page (software GL draws slowly: a fixed wait can land before the
  // glide's first frame)
  await page.evaluate(() => {
    window.__xs = [];
    const watch = () => { window.__xs.push(window.jdcad.doc.paramValue('X')); if (window.__xs.length < 400 && !window.__xsStop) requestAnimationFrame(watch); };
    window.__xsStop = false;
    requestAnimationFrame(watch);
  });
  await xNum.press('Enter');
  await idle();
  const xs = await page.evaluate(() => { window.__xsStop = true; return window.__xs; });
  const mid = xs.find((v) => v > x1 + 1e-6 && v < 30 - 1e-6);
  check(mid !== undefined, `typed value glides (mid-way ${mid})`);
  await idle();
  near(await param('X'), 30, 1e-9, 'X = 30 after the glide');
  near((await bbox(gantry))?.min[0], 30, 1e-6, 'gantry at 30');
  near((await bbox(cover))?.size[0], 6, 1e-6, 'way cover 6" long');
  check(await page.evaluate(() => window.jdcad.doc.history.undoStack.at(-1).label) === 'Move X', 'one undo step "Move X"');
  await xNum.click();
  await xNum.fill('50 in');
  await xNum.press('Enter');
  await idle();
  near(await param('X'), 36, 1e-9, 'a value past the travel stops at the end (36)');
  check(await page.evaluate(() => [...document.querySelectorAll('.toast')].some((t) => /stops at the end of its travel/.test(t.textContent))), 'toast says it stopped at the travel');
  await xNum.click();
  await xNum.fill('12 +');
  await xNum.press('Enter');
  check(await xNum.evaluate((e) => e.classList.contains('bad') && document.activeElement === e), 'a bad entry is marked and keeps the focus');
  await xNum.press('Escape');
  check(await xNum.evaluate((e) => !e.classList.contains('bad') && e.value === '36"' && document.activeElement !== e), 'Escape puts the value back');

  // ---------------------------------------------------------------- Home / Center / arrow nudge
  await page.click('#sliders button:has-text("Center")');
  await idle();
  near(await param('X'), 18, 1e-9, 'Center: X = 18');
  near(await param('Y'), 1.5, 1e-9, 'Center: Y = 1.5');
  check(await page.evaluate(() => window.jdcad.doc.history.undoStack.at(-1).label) === 'Center Axes', 'Center is one undo step');
  const yNum = page.locator('#sliders .sl-row[data-axis="Y"] .inp');
  await yNum.click();
  await yNum.press('ArrowUp');
  near(await param('Y'), 1.5625, 1e-9, 'ArrowUp nudges Y by 1/16"');
  await yNum.press('Shift+ArrowDown');
  near(await param('Y'), 0.5625, 1e-9, 'Shift+ArrowDown nudges by 1"');
  await yNum.press('Escape');
  await idle();
  near((await bbox(carriage))?.min[1], 0.5625, 1e-6, 'carriage followed Y');
  await page.click('#sliders button:has-text("Home")');
  await idle();
  near(await param('X'), 0, 1e-9, 'Home: X = 0');
  near(await param('Y'), 0, 1e-9, 'Home: Y = 0');

  // ---------------------------------------------------------------- row menu: Set Home Here, Go Home, Edit Feature
  await xNum.click(); await xNum.fill('10'); await xNum.press('Enter'); await idle();
  await page.click('#sliders .sl-row[data-axis="X"] .sl-letter', { button: 'right' });
  check(await page.locator('.menu .mi-label', { hasText: 'Set Home Here' }).count() === 1, 'axis row menu');
  await page.click('.menu .menu-item:has-text("Set Home Here")');
  await idle();
  const homeName = await page.evaluate(() => window.jdcad.doc.features.find((f) => f.type === 'maxis' && f.letter === 'X').homeParam);
  near(await param(homeName), 10, 1e-9, 'Set Home Here stores X home = 10');
  await xNum.click(); await xNum.fill('25'); await xNum.press('Enter'); await idle();
  await page.click('#sliders .sl-row[data-axis="X"] .sl-letter', { button: 'right' });
  await page.click('.menu .menu-item:has-text("Go Home")');
  await idle();
  near(await param('X'), 10, 1e-9, 'Go Home returns X to 10');
  near(await param('Y'), 0, 1e-9, 'Go Home leaves Y alone');
  await page.click('#sliders .sl-row[data-axis="Y"] .sl-letter', { button: 'right' });
  await page.click('.menu .menu-item:has-text("Edit Feature")');
  // (the dialog, waited for: 300 ms was too short once on a busy machine, the next check saw it)
  await page.waitForFunction(() => window.jdcad.command?.dlg?.el?.textContent.includes('EDIT MACHINE AXIS'), null, { timeout: 5000 }).catch(() => {});
  check(await page.evaluate(() => window.jdcad.command?.dlg?.el?.textContent.includes('EDIT MACHINE AXIS')), 'Edit Feature opens the Machine Axis dialog');
  const dlgLabels = await page.evaluate(() => [...window.jdcad.command.dlg.el.querySelectorAll('.drow > label')].filter((l) => l.parentElement.style.display !== 'none').map((l) => l.textContent));
  check(dlgLabels.join() === 'Moving Bodies,Axis,Type,Axis Name,Position,Travel Min,Travel Max,Home', `dialog inputs in order (${dlgLabels})`);

  // ---------------------------------------------------------------- blocked while a command / sketch is open
  check(/Finish or cancel the open command/.test(await panelText()) && (await rows()).length === 0, 'blocked while the dialog is open');
  await page.evaluate(() => window.jdcad.cancelCommand());
  await page.waitForTimeout(100);
  check((await rows()).length === 2, 'rows back after Cancel');
  await page.evaluate(() => window.jdcad.editSketch(window.jdcad.doc.features[0].id));
  await page.waitForTimeout(400);
  check(/Finish the sketch/.test(await panelText()), 'blocked in a sketch');
  await page.evaluate(() => window.jdcad.exitSketchMode(true));
  await idle();
  check((await rows()).length === 2, 'rows back after the sketch');

  // ---------------------------------------------------------------- a rolled-back axis is shown, not jogged
  const yIdx = await page.evaluate(() => window.jdcad.doc.features.findIndex((f) => f.type === 'maxis' && f.letter === 'Y'));
  await page.evaluate(async (i) => { const a = window.jdcad; a.doc.setMarker(i); await a.regenerate(i); }, yIdx);
  rs = await rows();
  check(rs[1]?.off === true && rs[0]?.off === false, 'Y rolled back: its row is dimmed');
  check(await page.locator('#sliders .sl-row[data-axis="Y"] input[type=range]').isDisabled(), 'and its slider is disabled');
  await page.evaluate(async () => { const a = window.jdcad; a.doc.setMarker(a.doc.features.length); await a.regenerate(0); });
  await idle();

  // ---------------------------------------------------------------- pinned parameters
  await page.click('#sliders button:has-text("Pin Parameter")');
  const pinItems = await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item .mi-label, .menu .menu-head')].map((e) => e.textContent));
  check(pinItems[0] === 'User parameters' && pinItems[1] === 'L', `pin menu lists L first (${pinItems.slice(0, 4)})`);
  check(!pinItems.includes('X') && !pinItems.includes('Y'), 'axis positions are not offered (they have their own rows)');
  check(!pinItems.some((t) => /^Axis X /.test(t)), 'nor the axes\' travel / home');
  await page.click('.menu .menu-item:has(.mi-label:text-is("L"))');
  await page.waitForTimeout(100);
  rs = await rows();
  const lRow = rs.find((r) => r.param === 'L');
  check(!!lRow && lRow.range.min === 0 && lRow.range.max === 80 && lRow.num === '40"', `L pinned with 0..80 (${JSON.stringify(lRow)})`);
  check(await page.evaluate(() => JSON.stringify(window.jdcad.doc.data.sliders)) === JSON.stringify([{ param: 'L', min: 0, max: 80, step: 0.0625 }]), 'pin stored in the design');
  check(await page.evaluate(() => window.jdcad.doc.history.undoStack.at(-1).label) === 'Pin L', 'pinning is undoable');
  const d0 = await undoDepth();
  await drag('#sliders .sl-row[data-param="L"] input[type=range]', 0.75);
  const L1 = await param('L');
  check(L1 > 55 && L1 < 65, `L dragged to ~60 (${L1})`);
  check(await undoDepth() === d0 + 1, 'L drag is one undo step');
  near((await bbox(rail))?.size[0], L1, 1e-6, 'rail follows L');
  near((await bbox(rail))?.min[0], 0, 1e-6, 'rail still starts at the origin');
  near((await bbox(cover))?.size[0], L1 - 4 - (await param('X')), 1e-6, 'way cover follows L and X');
  check((await rows()).find((r) => r.axis === 'X').range.max === L1 - 4, 'X travel (L - 4) follows L');
  await h.shot('flow12_pinned');

  // slider range dialog
  await page.click('#sliders .sl-row[data-param="L"] label', { button: 'right' });
  await page.click('.menu .menu-item:has-text("Slider Range")');
  await page.waitForSelector('.modal');
  check(await page.locator('.modal .mh-title').textContent() === 'SLIDER RANGE — L', 'Slider range dialog');
  const fields = page.locator('.modal .drow .inp');
  await fields.nth(0).fill('30');
  await fields.nth(1).fill('20');
  await page.click('.modal .btn.primary');
  check(await page.locator('.modal').count() === 1, 'Maximum below Minimum keeps the dialog open');
  await fields.nth(1).fill('5 ft');
  await fields.nth(2).fill('1/2');
  await fields.nth(2).press('Enter');
  await page.waitForTimeout(100);
  check(await page.locator('.modal').count() === 0, 'Enter applies the range');
  check(JSON.stringify((await page.evaluate(() => window.jdcad.doc.data.sliders))[0]) === JSON.stringify({ param: 'L', min: 30, max: 60, step: 0.5 }), 'range stored (30..60, step 1/2)');
  const lr = (await rows()).find((r) => r.param === 'L');
  check(lr.range.min === 30 && lr.range.max === 60, 'slider uses the new range');

  // rename follows; save + reopen keeps the pin; unpin
  await page.evaluate(async () => { const a = window.jdcad; await a.commit('Rename parameter', (d) => d.renameParam('L', 'RailL'), 0); });
  await idle();
  check((await rows()).some((r) => r.param === 'RailL'), 'the pin follows a renamed parameter');
  const text = await page.evaluate(() => window.jdcad.doc.serialize());
  await page.evaluate(async (t) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(t)); }, text);
  await idle();
  rs = await rows();
  check(rs.length === 3 && rs[2].param === 'RailL', `pins and axes come back with the design (${rs.map((r) => r.axis || r.param)})`);
  await page.click('#sliders .sl-row[data-param="RailL"] label', { button: 'right' });
  await page.click('.menu .menu-item:has-text("Unpin")');
  await page.waitForTimeout(100);
  check((await rows()).length === 2 && (await panelText()).includes('No parameters pinned yet'), 'Unpin');

  // ---------------------------------------------------------------- a rotary axis: degrees, orange A, angle box
  const aa = await ok('add_feature', { command: 'motion.axis', inputs: { bodies: [{ body: carriage }], kind: 'rotary', axis: 'Z', letter: 'A', posA: 0, minA: -90, maxA: 90, homeA: 0 } }, 'A axis (rotary)');
  check(aa?.feature?.name === 'A Axis', 'A Axis');
  rs = await rows();
  const aRow = rs.find((r) => r.axis === 'A');
  check(!!aRow && /c-orange/.test(aRow.letterClass) && aRow.num === '0.0°' && aRow.range.min === -90 && aRow.range.max === 90, `rotary row: orange A, 0.0°, -90..90 (${JSON.stringify(aRow)})`);
  const aNum = page.locator('#sliders .sl-row[data-axis="A"] .inp');
  await aNum.click(); await aNum.fill('90 deg'); await aNum.press('Enter'); await idle();
  near(await param('A'), 90, 1e-9, 'A turned to 90°');
  const cb = await bbox(carriage);
  near(cb?.size[0], 2, 1e-5, 'carriage turned a quarter (its 3 x 2 footprint is now 2 x 3)');
  st = await ok('get_state');
  check(st?.machine_axes?.[2]?.unit === 'deg' && st.machine_axes[2].kind === 'rotary', 'get_state: A is rotary, in degrees');
  await h.shot('flow12_rotary');
  await page.evaluate(async () => { await window.jdcad.undo(); await window.jdcad.undo(); });
  await idle();
  check((await rows()).length === 2, 'undo removes the A axis again');

  // ---------------------------------------------------------------- automatic names follow the Type and the axis
  await page.evaluate(() => window.jdcad.runCommand('motion.axis'));
  await page.waitForTimeout(300);
  const nameNow = () => page.evaluate(() => window.jdcad.command.dlg.get('letter').value);
  check(await nameNow() === 'Z', `next free slide name: Z (${await nameNow()})`);
  await page.evaluate(() => { const d = window.jdcad.command.dlg; d.get('kind').value = 'rotary'; d._changed('kind'); });
  check(await nameNow() === 'A', `rotary about X: A (${await nameNow()})`);
  await page.evaluate(() => { const c = window.jdcad.command; c.axis.set([{ kind: 'axis', ref: { kind: 'origin', name: 'Z' }, key: 'axis:origin:Z' }]); });
  check(await nameNow() === 'C', `rotary about Z: C (${await nameNow()})`);
  await page.locator('.cmd-dialog .drow:has(label:text-is("Axis Name")) .inp').fill('Turntable');
  await page.evaluate(() => { const d = window.jdcad.command.dlg; d.get('kind').value = 'linear'; d._changed('kind'); });
  check(await nameNow() === 'Turntable', 'a typed name is kept when the Type changes');
  await page.evaluate(() => window.jdcad.cancelCommand());

  // ---------------------------------------------------------------- close / reopen, theme
  await page.click('#sliders .fp-btn[title="Close"]');
  check(!(await visible()) && await page.evaluate(() => window.jdcad.prefs.slidersOpen === false), 'Close hides the panel (remembered)');
  await page.click('.tb-big[data-cmd="motion.sliders"]');
  check(await visible() && await page.evaluate(() => window.jdcad.prefs.slidersOpen === true), 'the Sliders button shows it again');
  await page.click('#sliders .fp-btn[title="Collapse"]');
  check(await page.evaluate(() => document.getElementById('sliders').classList.contains('collapsed')), 'collapse');
  await page.click('.tb-big[data-cmd="motion.sliders"]');
  check(await page.evaluate(() => !document.getElementById('sliders').classList.contains('collapsed')) && await visible(), 'the Sliders button expands a collapsed panel');
  await page.click('#sliders button:has-text("Pin Parameter")');
  await page.click('.menu .menu-item:has(.mi-label:text-is("RailL"))');
  await page.evaluate(() => { const a = window.jdcad; a.prefs.theme = 'light'; a.applyTheme(); });
  await page.waitForTimeout(200);
  await h.shot('flow12_light');
  await page.evaluate(() => { const a = window.jdcad; a.prefs.theme = 'dark'; a.applyTheme(); });

  check(h.logs.filter((l) => !/favicon/.test(l)).length === 0, `no console errors (${h.logs.join(' | ').slice(0, 400)})`);
} catch (e) {
  console.error(e);
  check(false, `flow12 crashed: ${e.message}`);
} finally {
  await h.close();
}
