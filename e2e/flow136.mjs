// GENERATIVE DESIGN (c117g), driven as a person would, on a made-up wall bracket: a wall pad (0.5 x 1 x 3 in), a load
// pad 5 in out (0.5 x 1 x 1, z 1..2) and a clearance block between them:
//   - the workspace menu: GENERATIVE DESIGN after SIMULATION; DEFINE's groups; New Generative Study; the browser
//   - Preserve Geometry (the two pads picked in the canvas, tinted), Obstacle Geometry with its offset
//   - Structural Constraints (Fixed on the wall pad's top face) and Force (200 lb down on the load pad's top), one undo
//     step each (Ctrl+Z / Ctrl+Y); a second load case with a Moment and gravity; the active case's radio
//   - Objectives, Manufacturing (2-Axis Cutting added beside Unrestricted), Study Materials, Study Settings (Coarse)
//   - Generate: the panel's run rows and progress, the shape converging in the canvas, Cancel (nothing kept), Generate
//     again to the end: two outcomes kept (one undo step), the browser's Outcomes
//   - EXPLORE: the gallery (pictures with mass, safety factor, stress, displacement, time), sort, the scatter plot, the
//     iteration slider, two compared side by side, Show in Canvas
//   - Export Outcome: Solid Body (a timeline step and a body), STL (a download), the 2-axis outcome's Sketch Profile
//     (a sketch and its extrude) and DXF (a download of true arcs)
//   - (c1181s) an outcome that yields or misses its mass target: the caption, the facts, the browser row, the AI
//   - AI control: gen_state, gen_outcomes, gen_export; back to DESIGN
import { launch } from './harness.mjs';

const h = await launch();
const { page, check, near } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
const texts = (sel) => ev((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.trim()), sel);
const tree = () => texts('#browser .tree-row');
const study = () => ev(() => { const g = window.jdcad.doc.data.generative; return g ? JSON.parse(JSON.stringify(g.studies.find((x) => x.id === g.active) || g.studies[0])) : null; });
const dlgTitle = () => ev(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim() || null);
const screenOf = (p) => ev((q) => { const vp = window.jdcad.vp; const s = vp.toScreen(q); const r = vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
const clickAt = async (p, mods = []) => { const s = await screenOf(p); await page.mouse.move(s.x, s.y); await wait(150); for (const m of mods) await page.keyboard.down(m); await page.mouse.click(s.x, s.y); for (const m of mods) await page.keyboard.up(m); await wait(300); };
const ribbon = async (id) => { await page.click(`.tb-big[data-cmd="${id}"]`); await wait(500); };
const ok = async () => { await page.click('.cmd-dialog .fpanel-foot .btn.primary'); await wait(800); };
const rowOf = (label) => `.cmd-dialog .drow:has(> label:text-is("${label}"))`;
const setValue = async (label, v) => { await page.fill(`${rowOf(label)} input`, String(v)); await wait(150); };
const setSelect = async (label, v) => { await page.selectOption(`${rowOf(label)} select`, v); await wait(250); };
const undoLabel = () => ev(() => window.jdcad.doc.history.undoStack.at(-1)?.label);
const panel = () => ev(() => document.querySelector('#gen-panel')?.textContent || '');
const gen = async (p, what) => { const r = await call('simulation', p); check(r.ok, `AI ${what || p.action}${r.ok ? '' : `: ${r.error}`}`); return r.result || {}; };
const pressKey = async (k) => { await page.keyboard.press(k); await wait(600); };

try {
  // ---------------------------------------------------------------- the bracket's bodies (automation sets the stage)
  const body = async (corner, size, d, start = 0) => {
    const r = await call('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', corner, size }] });
    const sk = r.result?.sketch || r.result?.name;
    const ex = await call('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk }, d1: `${d} in`, ...(start ? { start: 'offset', offset: `${start} in` } : {}), op: 'new' } });
    return ex.ok;
  };
  check(await body([0, 0], [0.5, 1], 3), 'the wall pad');
  check(await body([5.5, 0], [0.5, 1], 1, 1), 'the load pad');
  check(await body([2.6, -0.5], [0.8, 2], 0.8, 1.1), 'the clearance block');
  const ids = await ev(() => window.jdcad.bodyList.map((b) => b.id));
  check(ids.length === 3, `three bodies (${ids.length})`);
  await call('set_view', { view: 'home' });

  await page.click('.ws-switch');
  await wait(250);
  const wsMenu = await texts('.menu .menu-item');
  const si = wsMenu.findIndex((t) => /SIMULATION/.test(t)), gi = wsMenu.findIndex((t) => /GENERATIVE DESIGN/.test(t));
  check(si >= 0 && gi === si + 1, `GENERATIVE DESIGN right after SIMULATION (${wsMenu.join(', ')})`);
  await page.locator('.menu .menu-item', { hasText: 'GENERATIVE DESIGN' }).click();
  await page.waitForFunction(() => window.jdcad.workspace === 'generative', null, { timeout: 20000 }).catch(() => {});
  const groups = await texts('.tb-group .tb-group-label');
  check(['STUDY', 'DESIGN SPACE', 'LOAD CASES', 'DESIGN CRITERIA', 'MATERIALS', 'GENERATE'].every((g) => groups.includes(g)), `DEFINE's groups (${groups.join(', ')})`);
  check(await ev(() => document.querySelector('.tb-big[data-cmd="gen.preserve"]').disabled), 'Preserve Geometry greyed with no study');

  // ---------------------------------------------------------------- New Generative Study
  await ribbon('gen.newStudy');
  let st = await study();
  check(st?.name === 'Generative study 1' && st.cases.length === 1, `Generative study 1 with Load case 1 (${st?.name})`);
  check(await undoLabel() === 'New Generative Study', 'one undo step');
  check(/Add Preserve Geometry/.test(await panel()), 'the GENERATE panel says what is missing');
  check(await ev(() => document.querySelector('#gen-panel .btn.primary')?.disabled === true), 'its Generate button is greyed');

  // ---------------------------------------------------------------- Preserve Geometry, Obstacle Geometry
  await ribbon('gen.preserve');
  check(await dlgTitle() === 'PRESERVE GEOMETRY', 'PRESERVE GEOMETRY');
  await clickAt([0.25, 0.5, 2.5]);
  await clickAt([5.75, 0.5, 1.5]);
  check(await ev(() => document.querySelector('.cmd-dialog .selinp .si-text')?.textContent) === '2 bodies', 'two bodies picked');
  check(await ev(() => window.jdcad.genWs.group.children.length > 0), 'tinted while the dialog is open');
  await ok();
  st = await study();
  check(st.preserve.length === 2, 'two preserve bodies kept');
  await ribbon('gen.obstacle');
  await clickAt([3, 0.5, 1.9]);
  await setValue('Offset', '0.05');
  await ok();
  st = await study();
  check(st.obstacles.length === 1 && Math.abs(st.offset - 0.05) < 1e-9, `the obstacle and its offset (${st.offset})`);
  // a preserve body is refused as an obstacle
  await ribbon('gen.obstacle');
  await clickAt([0.25, 0.5, 2.5]);
  check(await ev(() => document.querySelector('.cmd-dialog .selinp .si-text')?.textContent) === '1 body', 'a preserve body is not taken as an obstacle');
  await pressKey('Escape');

  // ---------------------------------------------------------------- a constraint and a force in Load case 1
  await ribbon('gen.support');
  check(await dlgTitle() === 'STRUCTURAL CONSTRAINTS', 'STRUCTURAL CONSTRAINTS');
  await clickAt([0.25, 0.5, 3]);
  await ok();
  st = await study();
  check(st.cases[0].supports.length === 1 && st.cases[0].supports[0].kind === 'fixed', 'Fixed on the wall pad\'s top face (it hangs from it)');
  await ribbon('gen.force');
  await clickAt([5.75, 0.5, 2]);
  await setValue('Force (lb)', '200');
  await ok();
  st = await study();
  check(st.cases[0].loads[0]?.lb === 200 && st.cases[0].loads[0].dir === 'down', '200 lb down on the load pad\'s top');
  check(await undoLabel() === 'Add Force', 'one undo step: Add Force');
  await pressKey('Control+z');
  check((await study()).cases[0].loads.length === 0, 'Ctrl+Z takes it back');
  await pressKey('Control+y');
  check((await study()).cases[0].loads.length === 1, 'Ctrl+Y puts it back');
  check(await ev(() => window.jdcad.genWs.group.children.length >= 3), 'the marks on the faces');

  // ---------------------------------------------------------------- a second load case: a constraint, a moment, gravity
  await ribbon('gen.case');
  st = await study();
  check(st.cases.length === 2 && st.activeCase === st.cases[1].id, 'Load case 2, active');
  const sup = (await study()).cases[0].supports[0];
  const gs = await call('get_state');
  const wallName = gs.result?.bodies?.[0]?.name;
  await gen({ action: 'gen_add_constraint', kind: 'fixed', faces: { body: wallName, face: { normal: [0, 0, 1] } } }, `gen_add_constraint on Load case 2 (${wallName})`);
  void sup;
  // (0.116.0 m116) the AI refuses what the dialogs refuse: a preserve body as an obstacle in a later gen_set, and a
  // constraint or a load on an obstacle's face
  {
    const blockName = gs.result?.bodies?.[2]?.name;
    const asObst = await call('simulation', { action: 'gen_set', obstacles: [blockName, wallName] });
    check(!asObst.ok && /Preserve Geometry already/.test(asObst.error), `gen_set: a preserve body refused as an obstacle (${asObst.error || 'ACCEPTED'})`);
    const onObst = await call('simulation', { action: 'gen_add_constraint', kind: 'fixed', faces: { body: blockName, face: { normal: [0, 0, 1] } } });
    check(!onObst.ok && /Obstacle Geometry/.test(onObst.error), `gen_add_constraint on an obstacle's face refused (${onObst.error || 'ACCEPTED'})`);
    const ldObst = await call('simulation', { action: 'gen_add_load', load: 'force', force_lb: 10, faces: { body: blockName, face: { normal: [0, 0, 1] } } });
    check(!ldObst.ok && /Obstacle Geometry/.test(ldObst.error), `gen_add_load on an obstacle's face refused (${ldObst.error || 'ACCEPTED'})`);
  }
  await ribbon('gen.moment');
  check(await dlgTitle() === 'MOMENT', 'MOMENT');
  await clickAt([6, 0.5, 1.5]);
  await setValue('Moment (in·lb)', '150');
  await setSelect('Axis', '+y');
  await ok();
  await ribbon('gen.gravity');
  st = await study();
  check(st.cases[1].loads[0]?.kind === 'moment' && st.cases[1].loads[0].inlb === 150 && st.cases[1].gravity, 'the moment and gravity in Load case 2');
  await wait(300);
  const tr = await tree();
  check(tr.some((x) => /^Load Cases\s*\(2\)/.test(x)) && tr.some((x) => /^Design Space\s*\(3\)/.test(x)), `the browser (${tr.slice(0, 14).join(' | ')})`);

  // ---------------------------------------------------------------- design criteria, materials, settings
  await ribbon('gen.objectives');
  const objs = await ev(() => [...document.querySelectorAll('.cmd-dialog select')[0].options].map((o) => o.textContent));
  check(JSON.stringify(objs) === JSON.stringify(['Minimize Mass', 'Maximize Stiffness']), `Objectives (${objs})`);
  // (the flow aims at a mass: no safety factor search after the steps, so the two runs stay short on a shared PC)
  await setSelect('Objective', 'maxStiffness');
  await setValue('Mass target (lb)', '1.5');
  await ok();
  check((await study()).objective.kind === 'maxStiffness' && (await study()).objective.mass === 1.5, 'Maximize Stiffness at 1.5 lb');
  await ribbon('gen.mfg');
  const meths = await ev(() => [...document.querySelectorAll('.cmd-dialog select')[0].options].map((o) => o.textContent));
  check(JSON.stringify(meths) === JSON.stringify(['Unrestricted', 'Additive', '2.5-Axis Milling', '3-Axis Milling', '2-Axis Cutting']), `the methods (${meths})`);
  await setSelect('Method', 'cut2');
  await setSelect('Direction', '+y');
  await setValue('Thickness', '1');
  check(await ev(() => { const l = [...document.querySelectorAll('.cmd-dialog .drow > label')].find((x) => x.textContent.trim() === 'Overhang Angle'); return !!l && !l.parentElement.offsetParent; }), 'Overhang Angle hidden for 2-Axis Cutting');
  await ok();
  st = await study();
  check(st.methods.length === 2 && st.methods[1].kind === 'cut2' && st.methods[1].thickness === 1, '2-Axis Cutting beside Unrestricted');
  await ribbon('gen.materials');
  await ok();
  await ribbon('gen.settings');
  await setSelect('Resolution', 'coarse');
  // (0.116.0 m116: 20 steps; a 2-axis plate whose run had not joined its load pad yet is joined through the field and
  // checked - before 0.116.0 it got estimated numbers for a shape in two pieces)
  await setValue('Steps (most)', '20');
  await ok();
  st = await study();
  check(st.resolution === 'coarse' && st.iterations === 20, 'Coarse, 20 steps');
  check(/2 outcomes/.test(await panel()), 'the panel: 1 material x 2 methods = 2 outcomes');

  // ---------------------------------------------------------------- Generate, Cancel, Generate
  await page.click('#gen-panel .btn.primary');
  await page.waitForFunction(() => document.querySelectorAll('#gen-panel .gen-run').length === 2, null, { timeout: 20000 }).catch(() => {});
  check((await texts('#gen-panel .gen-run-name')).length === 2, 'two run rows with their bars');
  await page.waitForFunction(() => [...window.jdcad.genWs.live.values()].some((l) => l.lite && l.density), null, { timeout: 900000 }).catch(() => {});
  check(await ev(() => [...window.jdcad.genWs.live.values()].some((l) => l.lite && l.density)), 'the first steps heard (the shape converging)');
  await page.locator('#gen-panel .btn', { hasText: 'Cancel' }).click();
  await page.waitForFunction(() => !window.jdcad.genWs.running, null, { timeout: 30000 }).catch(() => {});
  check(!(await ev(() => window.jdcad.genWs.running)) && (await study()).outcomes.length === 0, 'Cancel: the runs stop, nothing half done is kept');
  await page.click('#gen-panel .btn.primary');
  await page.waitForFunction(() => window.jdcad.genWs.running, null, { timeout: 20000 }).catch(() => {});
  await page.waitForFunction(() => !!window.jdcad.genWs.live.size && window.jdcad.genWs.group.children.some((c) => c.isMesh && c.renderOrder === 4), null, { timeout: 300000 }).catch(() => {});
  check(await ev(() => window.jdcad.genWs.group.children.some((c) => c.isMesh && c.renderOrder === 4)), 'the converging shape drawn in the canvas');
  await page.waitForFunction(() => !window.jdcad.genWs.running && (window.jdcad.doc.data.generative.studies[0].outcomes || []).length > 0, null, { timeout: 1500000 }).catch(() => {});
  st = await study();
  check(st.outcomes.length === 2, `two outcomes kept (${st.outcomes.length}; ${JSON.stringify([...(await ev(() => [...window.jdcad.genWs.runs.values()].map((r) => r.error || r.status)))])})`);
  check(await undoLabel() === 'Generate', 'one undo step: Generate');
  // (0.116.0 m116) an outcome whose shape came apart is marked failed with why and has no numbers (it was given estimated ones)
  // (a preserve body the run had not joined yet is joined through the field before the check: numbers.joined says so)
  for (const o of st.outcomes) check(o.numbers.mass > 0 && o.numbers.leastSf > 0 && !o.numbers.failed && o.seconds > 0, `${o.kind}: ${o.numbers.mass?.toFixed(3)} lb, ${o.numbers.failed ? `failed: ${o.numbers.failed}` : `safety factor ${o.numbers.leastSf?.toFixed(2)}`}, ${o.seconds} s`);
  check(st.outcomes.some((o) => o.numbers.leastSf > 0 && o.numbers.checkSize > 0), 'an outcome checked, with the element size of its check');
  await wait(300);
  check((await tree()).some((x) => /^Outcomes\s*\(2\)/.test(x)), 'the browser\'s Outcomes (2)');

  // ---------------------------------------------------------------- EXPLORE
  await page.click('.tb-tabs > *:has-text("EXPLORE")');
  await wait(500);
  await ribbon('gen.explore');
  await page.waitForFunction(() => document.querySelectorAll('.gen-gallery .tk-page').length === 2, null, { timeout: 60000 }).catch(() => {});
  const caps = await texts('.gen-gallery .tk-page-cap');
  check(caps.length === 2 && caps.every((c) => / lb( \(off target\))? · SF /.test(c) && / s$/.test(c)), `the gallery's pictures with their numbers (${caps.join(' | ')})`);
  check(await ev(() => [...document.querySelectorAll('.gen-gallery .tk-page-pic')].every((i) => i.tagName === 'IMG' && i.src.startsWith('data:image/png'))), 'each outcome\'s picture');
  await page.selectOption('.gen-explore select[aria-label="Sort by"]', 'sf');
  await wait(300);
  await page.selectOption('.gen-explore select[aria-label="View"]', 'scatter');
  await wait(300);
  check(await ev(() => getComputedStyle(document.querySelector('.gen-plot')).display !== 'none' && getComputedStyle(document.querySelector('.gen-gallery')).display === 'none'), 'the scatter plot in place of the gallery');
  await page.selectOption('.gen-explore select[aria-label="View"]', 'gallery');
  await wait(300);
  await page.locator('.gen-gallery .tk-page').nth(0).click();
  await wait(300);
  const max = await ev(() => +document.querySelector('.gen-slider').max);
  check(max >= 6, `the iteration slider (${max})`);
  await page.fill('.gen-slider', '2');
  await page.dispatchEvent('.gen-slider', 'input');
  await wait(500);
  check(/^Step 2 of/.test(await ev(() => document.querySelector('.gen-slider-words').textContent)), 'step 2 of the run shown');
  await ev(() => document.querySelectorAll('.gen-gallery .tk-page')[1].dispatchEvent(new MouseEvent('click', { ctrlKey: true, bubbles: true })));
  await wait(500);
  check((await texts('.gen-explore .sim-cmp-cap b')).filter(Boolean).length === 2, 'two outcomes side by side');
  await page.locator('.gen-gallery .tk-page').nth(0).click();
  await wait(300);
  await page.locator('.gen-explore .btn', { hasText: 'Show in Canvas' }).click();
  await wait(500);
  await page.locator('.modal .modal-foot .btn', { hasText: 'Close' }).click();
  await wait(400);
  check(await ev(() => !!window.jdcad.genWs.shown && window.jdcad.genWs.group.children.some((c) => c.isMesh && c.renderOrder === 4)), 'the outcome shown in the canvas');

  // ---------------------------------------------------------------- (c1181s) an outcome that yields or misses its mass
  // target says so: its numbers made those of a Maximize Stiffness outcome asked 1.2 lb that came out 1.854 lb at SF 0.058
  // (moving 0.33 in), then put back. The gallery's caption, the facts' first rows (above Mass), the browser row's mark and
  // tip, and the AI's answer
  const bad = await ev(() => {
    const o = window.jdcad.doc.data.generative.studies[0].outcomes.find((x) => !x.numbers.failed) || window.jdcad.doc.data.generative.studies[0].outcomes[0];
    const was = JSON.stringify(o.numbers);
    delete o.numbers.failed;
    Object.assign(o.numbers, { leastSf: 0.058, maxMove: 0.33, mass: 1.854, massAsked: 1.2 });
    window.jdcad.browser.render();
    return { id: o.id, was };
  });
  // (the Outcomes folder open)
  if (!(await ev(() => [...document.querySelectorAll('#browser .tree-row')].some((x) => /SF 0\.058/.test(x.title || ''))))) { await page.locator('#browser .tree-row', { hasText: /^Outcomes/ }).first().locator('.tw').click(); await wait(300); }
  const outRow = await ev((id) => { const rows = [...document.querySelectorAll('#browser .tree-row')]; const r = rows.find((x) => /SF 0\.058/.test(x.title || '')); return r ? { text: r.textContent.trim(), err: !!r.querySelector('.tstatus'), title: r.title } : null; }, bad.id);
  check(!!outRow && outRow.err && /Yields: SF 0\.058 is under 1/.test(outRow.title) && /Target mass missed: 1\.854 lb, 55% over the 1\.2 lb asked/.test(outRow.title), `the browser's outcome row: marked, its tip says it yields and misses the mass (${outRow?.title})`);
  await ribbon('gen.explore');
  await page.waitForFunction(() => document.querySelectorAll('.gen-gallery .tk-page').length === 2, null, { timeout: 60000 }).catch(() => {});
  const badCap = await ev((id) => document.querySelector(`.gen-gallery .tk-page[data-id="${id}"] .tk-page-cap`)?.textContent || '', bad.id);
  check(/1\.854 lb \(off target\) · SF 0\.06 \(yields\)/.test(badCap), `the gallery's caption: off target, yields (${badCap})`);
  await page.locator(`.gen-gallery .tk-page[data-id="${bad.id}"]`).click();
  await wait(400);
  const keys = await texts('.gen-facts .dc-row .dc-k');
  const vals = await texts('.gen-facts .dc-row .dc-v');
  check(keys[0] === 'Yields' && /^SF 0\.058 is under 1: it yields under .+ \(moves 0\.33 in\)\. Do not make it as is: raise the mass target or use a finer resolution$/.test(vals[0]), `the facts: Yields first (${keys[0]}: ${vals[0]})`);
  check(/^Target mass 1\.2/.test(keys[1]) && /^missed: 1\.854 lb, 55% over the 1\.2 lb asked/.test(vals[1]) && keys[2] === 'Mass', `then Target mass ... missed, above Mass (${keys.slice(0, 3).join(' | ')}: ${vals[1]})`);
  check(/\(yields\)$/.test(vals[keys.indexOf('Safety factor')] || ''), `the safety factor row: (yields) (${vals[keys.indexOf('Safety factor')]})`);
  await page.locator('.modal .modal-foot .btn', { hasText: 'Close' }).click();
  await wait(400);
  const lb = await gen({ action: 'gen_outcomes' });
  const ob = lb.outcomes?.find((o) => o.id === bad.id);
  check(/^SF 0\.058 is under 1/.test(ob?.yields || '') && /^1\.854 lb, 55% over/.test(ob?.mass_target_missed || '') && ob?.warnings?.length === 2, `gen_outcomes: yields, mass_target_missed and the warnings (${JSON.stringify(ob?.warnings)})`);
  await ev(({ id, was }) => { const o = window.jdcad.doc.data.generative.studies[0].outcomes.find((x) => x.id === id); o.numbers = JSON.parse(was); window.jdcad.browser.render(); }, bad);

  // ---------------------------------------------------------------- Export Outcome
  const recs = (await study()).outcomes;
  const cutRec = recs.find((r) => r.kind === 'cut2'), freeRec = recs.find((r) => r.kind === 'unrestricted');
  const nFeat = await ev(() => window.jdcad.doc.data.features.length);
  await page.evaluate((id) => { window.jdcad.runCommand('gen.export', { outcome: id }); }, freeRec.id);
  await page.waitForFunction(() => !!document.querySelector('.cmd-dialog'), null, { timeout: 10000 }).catch(() => {});
  check(await dlgTitle() === 'EXPORT OUTCOME', 'EXPORT OUTCOME');
  const greyed = await ev(() => { const l = [...document.querySelectorAll('.cmd-dialog .drow > label')].find((x) => x.textContent.trim() === 'Export As'); return [...(l?.parentElement.querySelector('select')?.options || [])].filter((o) => o.disabled).map((o) => o.value).join(','); });
  check(greyed.includes('sketch') && greyed.includes('dxf'), `Sketch Profile and DXF greyed for an unrestricted outcome (${greyed})`);
  await ok();
  await page.waitForFunction((n) => window.jdcad.doc.data.features.length > n && !!window.jdcad.doc.data.features.find((f) => f.type === 'genshape'), nFeat, { timeout: 120000 }).catch(() => {});
  const gf = await ev(() => window.jdcad.doc.data.features.find((f) => f.type === 'genshape'));
  check(!!gf && gf.asset, 'Solid Body: a timeline step holding the shape');
  await page.waitForFunction((id) => window.jdcad.bodyList.some((b) => b.id === id), gf?.id, { timeout: 180000 }).catch(() => {});
  check(await ev((id) => window.jdcad.bodyList.some((b) => b.id === id), gf?.id), `and a body of the design (${await ev(() => document.querySelector('#toasts')?.textContent || '')})`);
  await page.evaluate((id) => { window.jdcad.runCommand('gen.export', { outcome: id, as: 'stl' }); }, freeRec.id);
  await page.waitForFunction(() => !!document.querySelector('.cmd-dialog'), null, { timeout: 10000 }).catch(() => {});
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }).catch(() => null), ok()]);
  check(!!dl && /\.stl$/.test(dl.suggestedFilename()), `STL File: a download (${dl?.suggestedFilename()})`);
  await page.evaluate((id) => { window.jdcad.runCommand('gen.export', { outcome: id, as: 'sketch' }); }, cutRec.id);
  await page.waitForFunction(() => !!document.querySelector('.cmd-dialog'), null, { timeout: 10000 }).catch(() => {});
  await ok();
  await page.waitForFunction(() => window.jdcad.genWs.lastExport?.as === 'sketch', null, { timeout: 120000 }).catch(() => {});
  const plate = await ev(() => { const f = window.jdcad.doc.data.features; return { sk: f.filter((x) => x.type === 'sketch').at(-1), ex: f.find((x) => x.type === 'extrude' && /plate/i.test(x.name)) }; });
  check(!!plate.sk && !!plate.ex, `Sketch Profile: a sketch and its extrude (${plate.sk?.name}, ${plate.ex?.name}; ${JSON.stringify(await ev(() => window.jdcad.genWs.lastExport || null))})`);
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 30000 }).catch(() => {});
  const curves = plate.sk ? Object.values(plate.sk.sk.ents).filter((e) => ['line', 'arc', 'circle'].includes(e.t)).length : 0;
  check(curves >= 3, `its lines and arcs (${curves})`);
  await page.evaluate((id) => { window.jdcad.runCommand('gen.export', { outcome: id, as: 'dxf' }); }, cutRec.id);
  await page.waitForFunction(() => !!document.querySelector('.cmd-dialog'), null, { timeout: 10000 }).catch(() => {});
  const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }).catch(() => null), ok()]);
  check(!!dl2 && /\.dxf$/.test(dl2.suggestedFilename()), `DXF File: a download (${dl2?.suggestedFilename()})`);
  if (dl2) { const p = await dl2.path(); const txt = p ? (await import('node:fs')).readFileSync(p, 'utf8') : ''; check(/\nLINE\r?\n|\nARC\r?\n|\nCIRCLE\r?\n/.test(txt) && /\nCUT\r?\n/.test(txt), 'the DXF: lines and arcs on layer CUT'); }

  // ---------------------------------------------------------------- AI control
  const s1 = await gen({ action: 'gen_state' });
  check(s1.generative?.load_cases?.length === 2 && s1.generative.outcomes === 2, 'gen_state: two load cases, two outcomes');
  const lo = await gen({ action: 'gen_outcomes' });
  check(lo.outcomes?.length === 2 && lo.outcomes.every((o) => o.mass_lb > 0 && o.safety_factor > 0 && o.checked_on_element_size_in > 0 && !o.failed), `gen_outcomes with their numbers, the 2-axis plate's too (${JSON.stringify(lo.outcomes?.map((o) => [o.method, o.mass_lb, o.safety_factor, o.failed || o.checked_on_element_size_in]))})`);
  check(lo.outcomes?.find((o) => /2-Axis/.test(o.method))?.export_as.includes('dxf'), 'a 2-axis outcome exports as DXF');
  const ex2 = await call('simulation', { action: 'gen_export', outcome: cutRec.id, as: 'dxf' });
  check(!ex2.ok && /path/.test(ex2.error), 'gen_export DXF asks for a path');

  // ---------------------------------------------------------------- back to DESIGN
  await page.click('.ws-switch');
  await wait(250);
  await page.locator('.menu .menu-item', { hasText: 'DESIGN' }).first().click();
  await wait(800);
  check(await ev(() => window.jdcad.workspace === 'design' && !window.jdcad.genWs.group.visible), 'back in DESIGN, the generative marks put away');

  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools/.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
