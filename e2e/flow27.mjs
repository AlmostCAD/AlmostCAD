// 0.15.0 mechanism tools: Physical Material (dialog, colour, weight, BOM, undo), driven machine axes (a jaw that
// follows the handle: greyed in the Sliders panel, skipped by Home), Motion Study (dialog with its add row and checks,
// the MOTION row in the Sliders panel: scrub, typed place, Play / Pause, right-click menu; one undo step each), Crash
// Check (a lever swung into a post: found with when and how much, the design put back after, a click shows that
// moment), the automation tools (physical_material, motion, crash_check), a renamed axis followed, save + reopen.
import { launch } from './harness.mjs';

const h = await launch({ width: 1600, height: 960 });
const { page, check, near } = h;
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
const ok = async (m, p, label = m) => { const r = await call(m, p); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const idle = () => page.evaluate(async () => { await window.jdcad.live.idle(); await window.jdcad.automation.settle(); });
const pv = (n) => page.evaluate((n) => window.jdcad.doc.paramValue(n), n);
const undoLabel = () => page.evaluate(() => window.jdcad.doc.history.undoStack.at(-1)?.label ?? null);
const shot = async (name) => { if (process.env.SHOTS) await h.shot(name); };
const lastToast = () => page.evaluate(() => [...document.querySelectorAll('#toasts .toast')].pop()?.textContent || '');

try {
  // ---------------------------------------------------------------- the model: a post, a slide, a lever, a jaw
  const box = async (name, corner, size, dist) => {
    await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: name, corner, size }] }, `sketch ${name}`);
    const sk = (await ok('get_state'))?.sketches?.at(-1)?.name;
    const r = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk }, d1: dist, op: 'new' } }, `extrude ${name}`);
    const id = r?.bodies_created?.[0];
    await ok('rename', { body: id, name }, `name ${name}`);
    return name;
  };
  await box('Post', [7.5, 1], [1, 1], 3);
  await box('Slide', [0, 1.5], [3, 1], 1);
  await box('Lever', [3, 1.5], [0.25, 4], 0.5);
  await box('Jaw', [0, 3], [0.5, 0.5], 0.5);

  // ---------------------------------------------------------------- Physical Material: the dialog
  const color = (name) => page.evaluate((n) => { const a = window.jdcad; const id = [...a.vp.bodies.keys()].find((k) => a.doc.bodyState(k).name === n); return a.vp.bodies.get(id)?.color; }, name);
  const slideBase = await color('Slide');
  await page.evaluate(() => { const a = window.jdcad; const id = [...a.vp.bodies.keys()].find((k) => a.doc.bodyState(k).name === 'Slide'); a.setSelection([{ kind: 'body', bodyId: id }]); a.runCommand('material'); });
  await page.waitForSelector('.cmd-dialog', { timeout: 10000 });
  const title = await page.evaluate(() => document.querySelector('.cmd-dialog .fp-title, .cmd-dialog .fpanel-head')?.textContent || '');
  check(/PHYSICAL MATERIAL/.test(title), `the Physical Material dialog (${title.trim().slice(0, 40)})`);
  const opts = await page.evaluate(() => [...document.querySelectorAll('.cmd-dialog select option')].map((o) => o.textContent));
  check(opts[0] === 'None (default look)' && opts.includes('Aluminum 6061-T6') && opts.includes('Acetal (Delrin)'), `the materials list: None first (${opts.length} entries)`);
  await page.evaluate(() => { const s = [...document.querySelectorAll('.cmd-dialog select')].find((x) => [...x.options].some((o) => o.value === 'al6061')); s.value = 'al6061'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(150);
  await shot('flow27-material-dialog');
  check(await color('Slide') === 0xb9c1ca, 'the slide shows in aluminum while the dialog is open');
  await page.evaluate(() => document.querySelector('.cmd-dialog .btn.primary').click());
  await page.waitForFunction(() => !document.querySelector('.cmd-dialog'), null, { timeout: 10000 });
  check(await page.evaluate(() => { const a = window.jdcad; const id = [...a.vp.bodies.keys()].find((k) => a.doc.bodyState(k).name === 'Slide'); return a.doc.bodyState(id).material; }) === 'al6061', 'OK keeps the material in the design');
  check(/Physical Material Aluminum 6061-T6/.test(await undoLabel() || ''), `one undo step (${await undoLabel()})`);
  const body = await ok('get_body', { body: 'Slide' });
  check(body?.material === 'Aluminum 6061-T6' && Math.abs(body.weight_lb - 3 * 0.0975) < 1e-3, `get_body: material and weight (${body?.material}, ${body?.weight_lb} lb)`);
  await page.evaluate(() => window.jdcad.undo());
  await page.waitForTimeout(200);
  check(await color('Slide') === slideBase, 'undo puts its own look back');
  await page.evaluate(() => window.jdcad.redo());
  await page.waitForTimeout(200);
  check(await color('Slide') === 0xb9c1ca, 'redo shows the aluminum again');
  // the dialog's Cancel puts the look back
  await page.evaluate(() => { const a = window.jdcad; const id = [...a.vp.bodies.keys()].find((k) => a.doc.bodyState(k).name === 'Post'); a.setSelection([{ kind: 'body', bodyId: id }]); a.runCommand('material'); });
  await page.waitForSelector('.cmd-dialog', { timeout: 10000 });
  const postBase = await color('Post');
  await page.evaluate(() => { const s = [...document.querySelectorAll('.cmd-dialog select')].find((x) => [...x.options].some((o) => o.value === 'vinyl_red')); s.value = 'vinyl_red'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(100);
  check(await color('Post') === 0xc62a32, 'the post previews red');
  await page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .btn')].find((b) => b.textContent.trim() === 'Cancel').click());
  await page.waitForFunction(() => !document.querySelector('.cmd-dialog'), null, { timeout: 10000 });
  check(await color('Post') === postBase, 'Cancel puts the post\'s look back');
  // automation: list, set by words, none
  const list = await ok('physical_material', { action: 'list' });
  check(list?.materials?.length >= 20 && list.materials.some((m) => m.name === 'Steel 1018, cold rolled'), `physical_material list (${list?.materials?.length})`);
  const set = await ok('physical_material', { bodies: ['Lever', 'Jaw'], material: '4140' });
  check(set?.material === 'Steel 4140' && set.bodies.length === 2, `physical_material set by a few words (${set?.material})`);
  const bad = await call('physical_material', { bodies: ['Lever'], material: 'stainless' });
  check(!bad.ok && /not one of the materials/.test(bad.error), `an unclear material is refused (${bad.error})`);
  const bom = await ok('bill_of_materials');
  const bomText = JSON.stringify(bom);
  check(/Aluminum 6061-T6/.test(bomText) && /Steel 4140/.test(bomText), 'the bill of materials names the materials');

  // ---------------------------------------------------------------- machine axes: Insert, Handle (on the slide's edge), SA following Handle
  const ins = await ok('add_feature', { command: 'motion.axis', inputs: { bodies: [{ body: 'Slide' }, { body: 'Lever' }, { body: 'Jaw' }], kind: 'linear', axis: 'X', letter: 'Insert', pos: 0, min: 0, max: 4, home: 0 } }, 'Insert axis');
  check(ins?.feature?.status === 'ok', `Insert axis ok (${ins?.feature?.status})`);
  const hd = await ok('add_feature', { command: 'motion.axis', inputs: { bodies: [{ body: 'Lever' }], kind: 'rotary', axis: { body: 'Slide', edge: { near: [3, 1.5, 0.5] } }, letter: 'Handle', posA: 0, minA: -120, maxA: 30, homeA: 0 } }, 'Handle axis');
  check(hd?.feature?.status === 'ok', `Handle axis ok (${hd?.feature?.status} ${hd?.feature?.message || ''})`);
  const sa = await ok('add_feature', { command: 'motion.axis', inputs: { bodies: [{ body: 'Jaw' }], kind: 'linear', axis: 'Y', letter: 'SA', pos: 'Handle / -90 deg * 1 in', min: -2, max: 2, home: 0 } }, 'SA axis');
  check(sa?.feature?.status === 'ok', `SA axis ok (${sa?.feature?.status})`);
  await idle();
  const st0 = await ok('get_state');
  const saRow = st0?.machine_axes?.find((a) => a.axis === 'SA');
  check(saRow?.follows === 'Handle / -90 deg * 1 in', `get_state: SA follows the handle (${saRow?.follows})`);

  // the Sliders panel: SA greyed with why
  await page.evaluate(() => window.jdcad.sliders.setOpen(true));
  await page.waitForTimeout(200);
  const saUi = await page.evaluate(() => { const r = document.querySelector('#sliders .sl-row[data-axis="SA"]'); return r && { off: r.classList.contains('off'), dis: r.querySelector('input[type=range]').disabled && r.querySelector('.inp').disabled, tip: r.querySelector('label').title }; });
  check(saUi?.off && saUi.dis && /SA = Handle \/ -90 deg \* 1 in \(it follows other parameters; change those instead\)/.test(saUi.tip), `SA row greyed with why (${JSON.stringify(saUi)})`);
  const hint = await page.evaluate(() => [...document.querySelectorAll('#sliders .dgroup')].find((g) => g.querySelector('.dgroup-head')?.textContent === 'MOTION')?.querySelector('.sl-hint')?.textContent);
  check(hint === 'No motion study yet — make one with Motion Study on the SOLID tab.', `MOTION group's empty hint (${hint})`);
  const order = await page.evaluate(() => [...document.querySelectorAll('#sliders .dgroup-head')].map((e) => e.textContent));
  check(JSON.stringify(order) === JSON.stringify(['MACHINE AXES', 'MOTION', 'PARAMETERS', 'EXPLODE', 'FOLD']), `MOTION right after the axes (${order})`);

  // the ribbon: Motion Study beside Machine Axis
  const motionBtns = await page.evaluate(() => [...document.querySelector('.tb-big[data-cmd="motion.axis"]').closest('.tb-group').querySelectorAll('.tb-big')].map((b) => b.dataset.cmd));
  check(JSON.stringify(motionBtns) === JSON.stringify(['motion.axis', 'motion.study', 'motion.explode', 'motion.sliders', 'motion.build']), `MOTION group buttons (${motionBtns})`);

  // ---------------------------------------------------------------- Motion Study dialog
  await page.click('.tb-big[data-cmd="motion.study"]');
  await page.waitForSelector('.modal .ms-dlg', { timeout: 10000 });
  const mTitle = await page.evaluate(() => document.querySelector('.modal .mh-title').textContent);
  check(mTitle === 'MOTION STUDY — Motion1', `a new study's title (${mTitle})`);
  const axesOffered = await page.evaluate(() => [...document.querySelector('.ms-dlg tr:last-child select').options].map((o) => o.value));
  check(axesOffered.includes('Insert') && axesOffered.includes('Handle') && !axesOffered.includes('SA'), `the axes offered: the ones that can be moved (${axesOffered})`);
  await page.fill('.ms-dlg .drow:nth-of-type(1) .inp', 'Install');
  await page.fill('.ms-dlg .drow:nth-of-type(2) .inp', '1.5');
  check(await page.evaluate(() => document.querySelector('.modal .mh-title').textContent) === 'MOTION STUDY — Install', 'the title follows the name as it is typed');
  const addStep = async (axis, from, to, time) => {
    await page.selectOption('.ms-dlg tr:last-child select', axis);
    await page.fill('.ms-dlg tr:last-child input[aria-label="New step from"]', from);
    await page.fill('.ms-dlg tr:last-child input[aria-label="New step to"]', to);
    await page.fill('.ms-dlg tr:last-child input[aria-label="New step time"]', time);
    await page.click('.ms-dlg tr:last-child button');
  };
  await addStep('Insert', '0 in', '2 in', '40');
  await addStep('Handle', '0 deg', '-90 deg', '60 %');
  const rowsN = await page.evaluate(() => document.querySelectorAll('.ms-dlg tbody tr, .ms-dlg table tr').length);
  check(rowsN === 4, `head + two steps + the add row (${rowsN})`);
  const hintText = await page.evaluate(() => document.querySelector('.ms-hint').textContent);
  check(/1\) 0\.6 s, 2\) 0\.9 s/.test(hintText), `the hint gives each step's seconds (${hintText.slice(-40)})`);
  await shot('flow27-motion-study-dialog');
  // a bad value: OK keeps the window open and marks the field
  await page.fill('.ms-dlg table tr:nth-child(3) input[aria-label="To"]', 'abc');
  await page.click('.modal .modal-foot .btn.primary');
  await page.waitForTimeout(200);
  const badState = await page.evaluate(() => ({ open: !!document.querySelector('.ms-dlg'), bad: document.querySelector('.ms-dlg table tr:nth-child(3) input[aria-label="To"]').classList.contains('bad') }));
  check(badState.open && badState.bad, `a bad To is marked and the window stays (${JSON.stringify(badState)})`);
  check(/Step 2: To "abc"/.test(await lastToast()), `the message says which (${await lastToast()})`);
  await page.fill('.ms-dlg table tr:nth-child(3) input[aria-label="To"]', '-90 deg');
  await page.click('.modal .modal-foot .btn.primary');
  await page.waitForFunction(() => !document.querySelector('.ms-dlg'), null, { timeout: 5000 });
  check(/Motion Study Install/.test(await undoLabel() || ''), `the study is one undo step (${await undoLabel()})`);

  // ---------------------------------------------------------------- the MOTION row
  const row = () => page.evaluate(() => { const r = document.querySelector('#sliders .sl-row[data-motion]'); return r && { name: r.querySelector('label').textContent, tip: r.querySelector('label').title, val: r.querySelector('.inp').value, range: Number(r.querySelector('input[type=range]').value), off: r.classList.contains('off') }; });
  let r0 = await row();
  check(r0?.name === 'Install' && r0.val === '0 %' && !r0.off, `the study's row (${JSON.stringify(r0)})`);
  check(/Insert 0 in → 2 in \(40 %\), then Handle 0 deg → -90 deg \(60 %\); 1\.5 s/.test(r0?.tip || ''), `its tooltip says the steps (${r0?.tip})`);
  const btns = await page.evaluate(() => [...document.querySelector('#sliders .sl-row[data-motion]').nextElementSibling.querySelectorAll('button')].map((b) => b.textContent.trim()));
  check(JSON.stringify(btns) === JSON.stringify(['Play', 'Crash Check', 'Chart']), `Play, Crash Check and Chart under it (${btns})`);
  await shot('flow27-sliders-motion');
  // scrub: drag the slider to the middle (one undo step)
  const rr = await page.evaluate(() => { const e = document.querySelector('#sliders .sl-row[data-motion] input[type=range]').getBoundingClientRect(); return { x: e.left, y: e.top + e.height / 2, w: e.width }; });
  await page.mouse.move(rr.x + 2, rr.y); await page.mouse.down();
  await page.mouse.move(rr.x + rr.w * 0.3, rr.y, { steps: 6 }); await page.mouse.move(rr.x + rr.w * 0.5, rr.y, { steps: 6 });
  await page.mouse.up();
  await idle();
  const tMid = await page.evaluate(() => { const a = window.jdcad; return a.motion.tNow(a.motion.get('Install')); });
  near(await pv('Insert'), 2, 1e-6, 'past 40 % the bar is all the way in');
  near(await pv('Handle'), -90 * (tMid - 0.4) / 0.6, 1e-3, 'the handle part way over');
  near(await pv('SA'), (await pv('Handle')) / -90, 1e-6, 'the jaw follows the handle');
  check(await undoLabel() === 'Move Install', `the drag is one undo step (${await undoLabel()})`);
  // typed place: 100 % glides there
  await page.fill('#sliders .sl-row[data-motion] .inp', '100');
  await page.press('#sliders .sl-row[data-motion] .inp', 'Enter');
  await page.waitForTimeout(1200);
  await idle();
  near(await pv('Handle'), -90, 1e-6, 'typed 100 %: the handle over');
  r0 = await row();
  check(r0.val === '100 %', `the box says 100 % (${r0.val})`);
  // Home skips the following axis
  await page.evaluate(() => [...document.querySelectorAll('#sliders .btn-row button')].find((b) => b.textContent.trim() === 'Home').click());
  await page.waitForTimeout(1200);
  await idle();
  near(await pv('Insert'), 0, 1e-6, 'Home: the bar out');
  near(await pv('Handle'), 0, 1e-6, 'Home: the handle back');
  check(await page.evaluate(() => window.jdcad.doc.data.params.SA.expr) === 'Handle / -90 deg * 1 in', 'Home leaves SA following the handle');
  r0 = await row();
  check(r0.val === '0 %', `back at 0 % (${r0.val})`);
  // Play, then Pause part way, then Play to the end. The study is 1.5 s long: the pause is clicked in the page the
  // moment the play is under way (round trips from the test on a loaded machine took the play to its end first)
  await page.evaluate(() => document.querySelector('#sliders button[data-play]').click());
  const playing = await page.evaluate(() => new Promise((resolve) => {
    const t0 = performance.now();
    const tick = () => {
      if ((window.jdcad.motion.playing?.t || 0) > 0.05 || performance.now() - t0 > 5000) {
        const b = document.querySelector('#sliders button[data-play]');
        const text = b.textContent.trim();
        b.click();
        resolve(text);
        return;
      }
      setTimeout(tick, 5);
    };
    tick();
  }));
  check(playing === 'Pause', `Play turns into Pause while it plays (${playing})`);
  await idle();
  const tP = await page.evaluate(() => { const a = window.jdcad; return a.motion.tNow(a.motion.get('Install')); });
  check(tP > 0.02 && tP < 0.98, `paused part way (${tP})`);
  check(await undoLabel() === 'Play Install', `the play is one undo step (${await undoLabel()})`);
  check(await page.evaluate(() => document.querySelector('#sliders button[data-play]').textContent.trim()) === 'Play', 'Pause turns back into Play');
  await page.evaluate(() => document.querySelector('#sliders button[data-play]').click());
  await page.waitForFunction(() => !window.jdcad.motion.playing, null, { timeout: 8000 });
  await idle();
  near(await pv('Handle'), -90, 1e-6, 'played to the end');
  // a slider grabbed during a play stops it
  await page.evaluate(() => window.jdcad.motion.play('Install'));
  await page.waitForTimeout(150);
  const ar = await page.evaluate(() => { const e = document.querySelector('#sliders .sl-row[data-axis="Insert"] input[type=range]').getBoundingClientRect(); return { x: e.left + e.width * 0.25, y: e.top + e.height / 2 }; });
  await page.mouse.move(ar.x, ar.y); await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(100);
  check(!(await page.evaluate(() => window.jdcad.motion.playing)), 'grabbing another slider stops the play');
  await idle();
  // right-click menu
  await page.click('#sliders .sl-row[data-motion] label', { button: 'right' });
  const menu = await page.evaluate(() => [...document.querySelectorAll('.menu .mi, .ctx-menu .mi, .menu-item')].map((e) => e.textContent.trim()).filter(Boolean));
  check(menu.some((t) => /Edit Motion Study/.test(t)) && menu.some((t) => /Crash Check/.test(t)) && menu.some((t) => /Delete Motion Study/.test(t)), `right-click: Edit, Crash Check, Delete (${menu.join(' | ')})`);
  await page.keyboard.press('Escape');

  // ---------------------------------------------------------------- Crash Check
  await ok('motion', { action: 'move', name: 'Install', at: 30 });
  const before = { Insert: await pv('Insert'), Handle: await pv('Handle'), dirty: await page.evaluate(() => window.jdcad.doc.dirty), undo: await undoLabel() };
  await page.evaluate(() => [...document.querySelectorAll('#sliders .btn-row button')].find((b) => b.textContent.trim() === 'Crash Check').click());
  await page.waitForSelector('.modal .crash', { timeout: 10000 });
  await page.waitForFunction(() => /positions checked/.test(document.querySelector('.modal .crash .cl-sum')?.textContent || ''), null, { timeout: 180000 });
  const sum = await page.evaluate(() => document.querySelector('.modal .crash .cl-sum').textContent);
  // 61 places, and more in between where a part moved further than it is thick (nothing passes through unseen)
  const placesRun = Number(/(\d+) positions checked/.exec(sum)?.[1]);
  check(/1 crash/.test(sum) && /4 parts/.test(sum) && placesRun >= 61, `the summary (${sum})`);
  const crashRows = await page.evaluate(() => [...document.querySelectorAll('.modal .crash tbody tr:has(.fab-sev.error)')].map((tr) => [...tr.cells].map((c) => c.textContent.trim())));
  check(crashRows.length === 1 && crashRows[0][0] === 'Lever → Post' && /–100 % of Install$/.test(crashRows[0][1]) && /in³ overlap$/.test(crashRows[0][2]), `the crash (${JSON.stringify(crashRows)})`);
  const after = { Insert: await pv('Insert'), Handle: await pv('Handle'), dirty: await page.evaluate(() => window.jdcad.doc.dirty), undo: await undoLabel() };
  check(JSON.stringify(after) === JSON.stringify(before), `the design is put back as it was, nothing to undo (${JSON.stringify(after)})`);
  await shot('flow27-crash-check');
  const why = await page.evaluate(() => document.querySelector('.modal .crash .fab-why').textContent);
  check(new RegExp(`Ran Install through ${placesRun} positions`).test(why) && /not crashes/.test(why), `WHY says how it ran (${why.slice(0, 80)})`);
  // a click: the two parts selected, the study at the worst moment, the spot pinned
  await page.click('.modal .crash tbody tr');
  await page.waitForTimeout(1300);
  await idle();
  await shot('flow27-crash-selected');
  const selN = await page.evaluate(() => window.jdcad.selection.length);
  check(selN === 2, `the two parts selected (${selN})`);
  check(await page.evaluate(() => !!document.querySelector('#overlay .fab-pin')), 'the spot is pinned');
  const tw = await page.evaluate(() => { const a = window.jdcad; return a.motion.tNow(a.motion.get('Install')); });
  check(tw > 0.6, `the study shown at the crash (${tw})`);
  check(await undoLabel() === 'Move Install', `showing the moment is one undo step (${await undoLabel()})`);
  await page.click('.modal .crash tbody tr');
  await page.waitForTimeout(150);
  check(await page.evaluate(() => !document.querySelector('#overlay .fab-pin') && window.jdcad.selection.length === 0), 'a second click lets go');
  // double-click: zoomed to the spot, beside the window (not under it)
  await page.dblclick('.modal .crash tbody tr');
  await page.waitForTimeout(1500);
  await idle();
  const seen = await page.evaluate(() => {
    const pin = document.querySelector('#overlay .fab-pin')?.getBoundingClientRect();
    const w = document.querySelector('.modal.crash-modal').getBoundingClientRect();
    const sl = document.getElementById('sliders').getBoundingClientRect();
    const out = (r) => pin.right < r.left || pin.left > r.right || pin.bottom < r.top || pin.top > r.bottom;
    return pin ? { clear: out(w) && out(sl), pin: [Math.round(pin.left), Math.round(pin.top)], w: [Math.round(w.left), Math.round(w.top), Math.round(w.right), Math.round(w.bottom)] } : null;
  });
  check(seen?.clear, `double-click shows the spot beside the window and the Sliders panel (${JSON.stringify(seen)})`);
  if (process.env.SHOTS) await h.shot('flow27-crash-zoomed');
  await page.click('.modal .crash tbody tr');
  await page.waitForTimeout(150);
  await page.evaluate(() => [...document.querySelectorAll('.modal .modal-foot .btn')].find((b) => b.textContent.trim() === 'Close').click());

  // ---------------------------------------------------------------- automation: motion + crash_check
  const ml = await ok('motion', { action: 'list' });
  check(ml?.motion_studies?.length === 1 && ml.motion_studies[0].steps[1].seconds === 0.9, `motion list (${JSON.stringify(ml?.motion_studies?.[0]?.steps)})`);
  // a new study opens the Sliders panel (where it lives); changing one leaves the panel as the user has it
  await page.evaluate(() => window.jdcad.sliders.setOpen(false));
  const ms = await ok('motion', { action: 'set', name: 'Swing', seconds: 1, steps: [{ axis: 'Handle Axis', from: '0 deg', to: '-45 deg', time: 1 }, { axis: 'Insert', from: '0 in', to: '1 in', time: 1, with_previous: true }] });
  check(ms?.made && ms.motion_study.steps[1].with_previous === true, `motion set by the axis's feature name (${JSON.stringify(ms?.motion_study?.steps)})`);
  check(await page.evaluate(() => window.jdcad.sliders.open), 'a new study opens the Sliders panel');
  await page.evaluate(() => window.jdcad.sliders.setOpen(false));
  const ms2 = await ok('motion', { action: 'set', name: 'Swing', seconds: 1, steps: [{ axis: 'Handle Axis', from: '0 deg', to: '-45 deg', time: 1 }, { axis: 'Insert', from: '0 in', to: '1 in', time: 1, with_previous: true }] });
  check(ms2 && !ms2.made && !(await page.evaluate(() => window.jdcad.sliders.open)), 'changing a study leaves the panel closed');
  await page.evaluate(() => window.jdcad.sliders.setOpen(true));
  const badSet = await call('motion', { action: 'set', name: 'Bad', steps: [{ axis: 'SA', from: '0 in', to: '1 in' }] });
  check(!badSet.ok && /SA follows other parameters/.test(badSet.error), `a following axis cannot be a step (${badSet.error})`);
  const mv = await ok('motion', { action: 'move', name: 'Swing', at: 100 });
  check(mv?.axes?.find((a) => a.axis === 'Handle')?.position === -45 && mv.axes.find((a) => a.axis === 'Insert').position === 1, `motion move (${JSON.stringify(mv?.axes)})`);
  const pl = await ok('motion', { action: 'play', name: 'Swing' });
  check(pl?.played === true && pl.motion_study.at_percent === 100, `motion play waits for the end (${pl?.played}, ${pl?.motion_study?.at_percent})`);
  const cc = await ok('crash_check', { name: 'Swing', positions: 11 });
  check(cc?.positions_checked >= 11 && cc.crashes.length === 0, `crash_check: the short swing hits nothing (${cc?.positions_checked} places, ${JSON.stringify(cc?.crashes)})`);
  const cc2 = await ok('crash_check', { name: 'Install' });
  check(cc2?.crashes?.length === 1 && cc2.crashes[0].parts.join() === 'Lever,Post' && cc2.crashes[0].to_percent === 100 && cc2.crashes[0].overlap_in3 > 0.01, `crash_check: Install (${JSON.stringify(cc2?.crashes)})`);

  // ---------------------------------------------------------------- undo / redo of a study, a renamed axis, delete
  await ok('motion', { action: 'delete', name: 'Swing' });
  await page.evaluate(() => window.jdcad.undo());
  await page.waitForTimeout(200);
  check(await page.evaluate(() => document.querySelectorAll('#sliders .sl-row[data-motion]').length) === 2, 'undo brings the deleted study back');
  await page.evaluate(() => window.jdcad.redo());
  await page.waitForTimeout(200);
  check(await page.evaluate(() => document.querySelectorAll('#sliders .sl-row[data-motion]').length) === 1, 'redo deletes it again');
  await ok('edit_feature', { feature: 'Insert Axis', inputs: { letter: 'Ins' } }, 'rename the Insert axis');
  await idle();
  const ren = await page.evaluate(() => window.jdcad.motion.get('Install').steps[0].param);
  check(ren === 'Ins', `the study follows the renamed axis (${ren})`);
  check(!(await page.evaluate(() => document.querySelector('#sliders .sl-row[data-motion]').classList.contains('off'))), 'and still runs');

  // ---------------------------------------------------------------- save + reopen keeps studies and materials
  await page.evaluate(async () => { const a = window.jdcad; const text = a.doc.serialize(); await a.loadDoc(a.doc.constructor.parse(text)); });
  await idle();
  const re = await page.evaluate(() => ({ studies: window.jdcad.motion.list().map((m) => m.name), row: document.querySelector('#sliders .sl-row[data-motion] label')?.textContent }));
  check(re.studies.join() === 'Install' && re.row === 'Install', `reopened: the study is there (${JSON.stringify(re)})`);
  check(await color('Slide') === 0xb9c1ca && await color('Lever') === 0x80878f, 'reopened: the materials show');

  const errs = h.logs.filter((l) => !/Electron Security Warning|favicon|DevTools/.test(l));
  check(!errs.length, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `flow27 threw: ${e.stack || e}`);
} finally {
  await h.close();
}
