// SIMULATION's other studies (c117s), driven as a person would, on a made-up steel bar 12 x 2 x 1 in:
//   - New Study's dialog: Static Stress of Solid bodies; the browser shows its type, its Bodies, Supports, Loads, Mesh
//   - Supports: the bar's end face picked in the canvas, Fixed (its tint on the face); Force: the top face, 120 lb down;
//     Ctrl+Z takes the force back, Ctrl+Y puts it back; Mesh Settings: a custom size
//   - Solve: the SOLVING window with its progress bar, RESULTS with the legend (Safety factor), the panel's least
//     safety factor; the tip's sag against the hand calculation (w L⁴ / 8 EI, a uniform load on a cantilever);
//     Stress and Displacement with their legends; Probe tags a value; Animate swings the deformed shape
//   - out of date after a change, Solve Again; Cancel during a solve stops it
//   - Modal Frequencies: its supports, Solve, the modes in the panel, Mode 2 picked, the legend's Hz
//   - Thermal: an applied temperature and convection, Solve, Temperature and Heat Flux
//   - Shape Optimization: Preserve Region, Solve, the shape and its Threshold, Export Shape (an STL download)
//   - Compare: the static and the modal study side by side; Report… is on; back to DESIGN puts the bodies back
//   - AI control: new_study with a type, add_support / add_force on faces, solve, state, probe, compare
import { launch } from './harness.mjs';

const h = await launch();
const { page, check, near } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
const texts = (sel) => ev((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.trim()), sel);
const tree = () => texts('#browser .tree-row');
const study = () => ev(() => { const s = window.jdcad.doc.data.simulation; return s ? JSON.parse(JSON.stringify(s.studies.find((x) => x.id === s.active) || s.studies[0])) : null; });
const dlgTitle = () => ev(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim() || null);
const screenOf = (p) => ev((q) => { const vp = window.jdcad.vp; const s = vp.toScreen(q); const r = vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
const clickAt = async (p) => { const s = await screenOf(p); await page.mouse.move(s.x, s.y); await wait(150); await page.mouse.click(s.x, s.y); await wait(300); };
const ribbon = async (id) => { await page.click(`.tb-big[data-cmd="${id}"]`); await wait(500); };
const ok = async () => { await page.click('.cmd-dialog .fpanel-foot .btn.primary'); await wait(800); };
const rowOf = (label) => `.cmd-dialog .drow:has(> label:text-is("${label}"))`;
const setValue = async (label, v) => { await page.fill(`${rowOf(label)} input`, String(v)); await wait(150); };
const setSelect = async (label, v) => { await page.selectOption(`${rowOf(label)} select`, v); await wait(200); };
const solved = () => page.waitForFunction(() => !window.jdcad.simWs.solving && !!window.jdcad.simWs.run?.ok, null, { timeout: 180000 }).then(() => true).catch(() => false);
const legend = () => ev(() => document.querySelector('.sim-legend .sim-lg-title')?.textContent || null);
const panel = () => ev(() => document.querySelector('#sim-results')?.textContent || '');
const undoLabel = () => ev(() => window.jdcad.doc.history.undoStack.at(-1)?.label);
/** The simulation tool: its answer, the call checked. */
const sim = async (p, what) => { const r = await call('simulation', p); check(r.ok, `AI ${what || p.action}${r.ok ? '' : `: ${r.error}`}`); return r.result || {}; };
const rel = (a, b, share, msg) => near(a, b, share * Math.abs(b), msg);
const pressKey = async (k) => { await page.keyboard.press(k); await wait(600); };

const E = 29e6, L = 12, b = 2, t = 1, W = 120;

try {
  // ---------------------------------------------------------------- a steel bar (automation sets the stage)
  await call('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'bar', corner: 'origin', size: [L, b] }] });
  const ex = await call('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: `${t} in` } });
  check(ex.ok, `the bar: 12 x 2 x 1 in (${ex.error || ''})`);
  await call('set_view', { view: 'home' });

  await page.click('.ws-switch');
  await wait(250);
  await page.locator('.menu .menu-item', { hasText: 'SIMULATION' }).click();
  await page.waitForFunction(() => window.jdcad.workspace === 'simulation', null, { timeout: 20000 }).catch(() => {});
  const groups = await texts('.tb-group .tb-group-label');
  check(['STUDY', 'SUPPORTS', 'LOADS', 'THERMAL', 'CONTACTS', 'MESH', 'SHAPE', 'SOLVE'].every((g) => groups.includes(g)), `SETUP's groups (${groups.join(', ')})`);
  check(await ev(() => document.querySelector('.tb-big[data-cmd="sim.t.temperature"]').disabled), 'THERMAL is greyed with no thermal study');

  // ---------------------------------------------------------------- New Study: Static Stress of solid bodies
  await ribbon('sim.newStudy');
  check(await dlgTitle() === 'NEW STUDY', 'the NEW STUDY dialog');
  const types = await ev(() => [...document.querySelectorAll('.cmd-dialog select')[0].options].map((o) => o.textContent));
  check(JSON.stringify(types) === JSON.stringify(['Static Stress', 'Modal Frequencies', 'Thermal', 'Thermal Stress', 'Structural Buckling', 'Shape Optimization']), `its six types (${types})`);
  check(await ev(() => document.querySelectorAll('.cmd-dialog select')[1].value) === 'solid', 'no frame in the design: Solid bodies');
  await ok();
  let st = await study();
  check(st?.kind === 'solid' && st.type === 'static' && st.name === 'Static Stress 1', `Static Stress 1, of solid bodies (${st?.name})`);
  await wait(300);
  const tr = await tree();
  check(tr.some((x) => /^Static Stress 1/.test(x)) && tr.some((x) => /^Bodies\s*\(1\)/.test(x)) && tr.some((x) => /^Mesh: automatic/.test(x)), `the browser (${tr.join(' | ')})`);

  // ---------------------------------------------------------------- supports and a force picked on faces
  await ribbon('sim.support');
  check(await dlgTitle() === 'SUPPORTS', 'SUPPORTS');
  await clickAt([L, b / 2, t / 2]);
  check(await ev(() => document.querySelector('.cmd-dialog .selinp .si-text')?.textContent) === '1 face', 'the end face picked');
  check(await ev(() => window.jdcad.simWs.group.children.length > 0), 'its mark drawn while the dialog is open');
  await ok();
  st = await study();
  check(st.supports.length === 1 && st.supports[0].kind === 'fixed' && st.supports[0].faces[0].sig, 'a fixed support, its face kept as a reference');
  check(await undoLabel() === 'Add Fixed Support', 'one undo step: Add Fixed Support');
  await ribbon('sim.force');
  await clickAt([L / 2, b / 2, t]);
  await setValue('Force (lb)', W);
  await setSelect('Direction', 'down');
  await ok();
  st = await study();
  check(st.loads.length === 1 && st.loads[0].lb === W && st.loads[0].dir === 'down', `a ${W} lb force down on the top (${JSON.stringify(st.loads[0]?.lb)})`);
  check((await tree()).some((x) => /^Loads\s*\(1\)/.test(x)), 'Loads (1)');
  await pressKey('Control+z');
  check((await study()).loads.length === 0, 'Ctrl+Z: the force taken back');
  await pressKey('Control+y');
  check((await study()).loads.length === 1, 'Ctrl+Y: back again');
  // Escape from the canvas cancels a dialog (SIMULATION's view no longer eats the keys)
  await ribbon('sim.pressure');
  check(await dlgTitle() === 'PRESSURE', 'PRESSURE');
  await page.mouse.move(700, 600);
  await page.keyboard.press('Escape');
  await wait(500);
  check(await ev(() => !window.jdcad.command) && !(await dlgTitle()), 'Escape cancels it');
  await ribbon('sim.mesh');
  check(await dlgTitle() === 'MESH SETTINGS', 'MESH SETTINGS');
  await setSelect('Element Size', 'custom');
  await setValue('Size', '0.25');
  await ok();
  check((await study()).mesh.size === 0.25, 'a custom element size of 1/4 in');

  // ---------------------------------------------------------------- Solve: progress, results, the hand calculation
  await ribbon('sim.solve');
  const sawProgress = await page.waitForFunction(() => !!document.querySelector('.modal .sim-prog'), null, { timeout: 15000 }).then(() => true).catch(() => false);
  check(sawProgress, 'the SOLVING window with its progress bar');
  check(await solved(), 'solved');
  await wait(800);
  check(await ev(() => window.jdcad.tab) === 'simResults', 'RESULTS');
  check(await legend() === 'Safety factor', `the legend: Safety factor (${await legend()})`);
  check(/Least safety factor/.test(await panel()) && /MESH AND SOLVE/.test(await panel()), 'the panel: the least safety factor, the mesh and the solve');
  const sm = await ev(() => window.jdcad.simWs.run.summary);
  // a cantilever 12 in long, 2 wide, 1 deep, 120 lb spread along its top: its tip sags w L⁴ / 8 E I (and a little shear)
  const I = (b * t ** 3) / 12, sag = ((W / L) * L ** 4) / (8 * E * I);
  rel(sm.maxMove, sag, 0.08, 'the tip sags w L⁴ / 8 EI');
  rel(sm.maxVm, (W * L / 2) * (t / 2) / I, 0.25, 'the most stress near the wall about M c / I');
  check(await ev(() => window.jdcad.simWs.view.resGroup.children.length >= 1 && !window.jdcad.vp.groups.bodies.visible), 'the coloured mesh drawn, the body put out of sight');
  await ribbon('sim.result.stress');
  check(/Von Mises stress \(ksi\)/.test(await legend()), `Stress: ${await legend()}`);
  await ribbon('sim.result.deflection');
  check(/Displacement \(in\)/.test(await legend()), `Displacement: ${await legend()}`);
  await ribbon('sim.probe');
  await clickAt([1, b / 2, t]);
  check(await ev(() => document.querySelectorAll('.sim-probe').length) === 1, `a probe tag (${await ev(() => document.querySelector('.sim-probe')?.textContent)})`);
  await ribbon('sim.probe');
  check(await ev(() => document.querySelectorAll('.sim-probe').length) === 0, 'Probe off takes the tags off');
  // a dialog opened and cancelled over the results leaves the body out of sight (no body on top of the colours)
  await ev(() => { window.jdcad.runCommand('sim.newStudy'); });
  await wait(600);
  await page.mouse.move(700, 600);
  await page.keyboard.press('Escape');
  await wait(500);
  check(await ev(() => !window.jdcad.command && !window.jdcad.vp.groups.bodies.visible && window.jdcad.simWs.view.resGroup.visible), 'a dialog cancelled over the results: still only the results shown');
  await ribbon('sim.animate');
  const f0 = await ev(() => window.jdcad.simWs.view.frames || 0);
  await wait(1200);
  check(await ev(() => window.jdcad.simWs.view.frames || 0) > f0, 'Animate swings the deformed shape');
  await ribbon('sim.animate');
  check(await ev(() => !document.querySelector('.tb-big[data-cmd="sim.report"]').disabled), 'Report… is on');

  // ---------------------------------------------------------------- out of date; Solve Again; Cancel
  await ev(() => window.jdcad.runCommand('sim.ownWeight'));
  await wait(500);
  check(/Out of date/.test(await panel()), 'a change: out of date');
  await page.locator('#sim-results button', { hasText: 'Solve Again' }).click();
  const prog2 = await page.waitForFunction(() => !!document.querySelector('.modal .sim-prog'), null, { timeout: 15000 }).then(() => true).catch(() => false);
  if (prog2) { await page.locator('.modal .modal-foot .btn', { hasText: 'Cancel' }).click(); await wait(800); }
  check(prog2 && await ev(() => !window.jdcad.simWs.solving && !document.querySelector('.modal .sim-prog')), 'Cancel stops the solve');
  await page.locator('#sim-results button', { hasText: 'Solve Again' }).click();
  await wait(500);
  check(await solved() && await ev(() => !window.jdcad.simWs.stale), 'Solve Again: up to date');

  // ---------------------------------------------------------------- Modal Frequencies
  await ribbon('sim.finish');
  await ribbon('sim.newStudy');
  await setSelect('Type', 'modal');
  await ok();
  st = await study();
  check(st.type === 'modal' && st.modes === 8, 'Modal Frequencies 1, eight modes');
  check(await ev(() => document.querySelector('.tb-big[data-cmd="sim.force"]').disabled), 'Force is greyed in a vibration study');
  await ribbon('sim.support');
  await clickAt([L, b / 2, t / 2]);
  await ok();
  await ribbon('sim.solve');
  check(await solved(), 'the modes solved');
  await wait(800);
  check(/^Mode 1: [\d.]+ Hz$/.test(await legend()), `the legend: ${await legend()}`);
  const modes = await ev(() => window.jdcad.simWs.run.modes.map((m) => m.hz));
  // the first: the bar bending through its 1 in depth, 1.875² / 2π √(EI / m L⁴)
  const m = (0.2836 / 386.089) * b * t;
  rel(modes[0], (1.8751 ** 2 / (2 * Math.PI)) * Math.sqrt((E * I) / (m * L ** 4)), 0.04, 'the first frequency by hand');
  check(modes.length === 8 && modes.every((x, i) => !i || x >= modes[i - 1] - 1e-6), 'eight, lowest first');
  await page.locator('#sim-results .tree-row', { hasText: 'Mode 2' }).click();
  await wait(500);
  check(/^Mode 2:/.test(await legend()), `Mode 2 picked: ${await legend()}`);

  // ---------------------------------------------------------------- Thermal
  await ribbon('sim.finish');
  await ribbon('sim.newStudy');
  await setSelect('Type', 'thermal');
  await ok();
  check(await ev(() => document.querySelector('.tb-big[data-cmd="sim.support"]').disabled), 'Supports greyed in a thermal study');
  await ribbon('sim.t.temperature');
  check(await dlgTitle() === 'APPLIED TEMPERATURE', 'APPLIED TEMPERATURE');
  await clickAt([L, b / 2, t / 2]);
  await setValue('Temperature (°F)', '300');
  await ok();
  await ribbon('sim.t.convection');
  await clickAt([L / 2, b / 2, t]);
  await setValue('Film coefficient (BTU/hr·ft²·°F)', '5');
  await setValue('Ambient (°F)', '70');
  await ok();
  st = await study();
  check(st.thermal.length === 2 && st.thermal[0].F === 300 && st.thermal[1].film === 5, 'a temperature and a convection');
  await ribbon('sim.solve');
  check(await solved(), 'the heat solved');
  await wait(800);
  const ts = await ev(() => window.jdcad.simWs.run.summary);
  check(ts.maxT <= 300 + 1e-6 && ts.minT > 70 && ts.minT < 300, `between the air and the hot end (${ts.minT} to ${ts.maxT})`);
  check(/^Temperature \(°F\)/.test(await legend()), `Temperature: ${await legend()}`);
  await ribbon('sim.result.flux');
  check(/^Heat flux/.test(await legend()), `Heat Flux: ${await legend()}`);

  // ---------------------------------------------------------------- Shape Optimization, set up by the AI, run here
  await ribbon('sim.finish');
  const ai = await sim({ action: 'new_study', type: 'shape', model: 'solid' });
  check(ai.study?.type === 'shape', `AI new_study shape (${JSON.stringify(ai.study?.type)})`);
  await sim({ action: 'add_support', faces: { body: 'Body1', face: { normal: [1, 0, 0] } }, kind: 'fixed' });
  await sim({ action: 'add_force', faces: { body: 'Body1', face: { normal: [-1, 0, 0] } }, force_lb: 200, direction: 'down' });
  await sim({ action: 'set_study', target: 0.4, iterations: 20 });
  await sim({ action: 'set_mesh', size: 0.4 });
  await ribbon('sim.preserve');
  check(await dlgTitle() === 'PRESERVE REGION', 'PRESERVE REGION');
  await clickAt([L / 2, b / 2, t]);
  await ok();
  check((await study()).shape.preserve.length === 1, 'a preserve region');
  const sr = await sim({ action: 'solve' });
  check(sr.study?.solved?.mass_kept > 0.35 && sr.study.solved.mass_kept < 0.45, `AI solve: the mass kept (${sr.study?.solved?.mass_kept})`);
  await wait(800);
  check(await legend() === 'Optimized shape', `the shape shown (${await legend()})`);
  const k0 = await ev(() => window.jdcad.simWs.view.keptShare());
  const th = await page.$('#sim-results .ap-slider .inp');
  await th.fill('0.8');
  await th.press('Enter');
  await wait(800);
  check(await ev(() => window.jdcad.simWs.view.keptShare()) < k0, 'a higher threshold keeps less');
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }).catch(() => null), ribbon('sim.promote')]);
  check(!!dl && /\.stl$/.test(dl.suggestedFilename()), `Export Shape: an STL (${dl?.suggestedFilename()})`);
  // (0.116.0 m116) Promote to Mesh Body: the RESULTS panel's button puts the shape in the design as a mesh body; undone
  {
    const nf = await ev(() => window.jdcad.doc.features.length);
    await page.locator('#sim-results button', { hasText: 'Promote to Mesh Body' }).click();
    await page.waitForFunction(() => [...window.jdcad.vp.bodies.values()].some((b) => b.kind === 'mesh'), null, { timeout: 60000 }).catch(() => {});
    const pm = await ev(() => { const f = window.jdcad.doc.features[window.jdcad.doc.features.length - 1]; return { n: window.jdcad.doc.features.length, type: f?.type, units: f?.units, file: f?.fileName, mesh: [...window.jdcad.vp.bodies.values()].filter((b) => b.kind === 'mesh').length }; });
    check(pm.n === nf + 1 && pm.type === 'mesh' && pm.units === 'in' && /shape$/.test(pm.file || '') && pm.mesh === 1, `Promote to Mesh Body: one mesh step, a mesh body (${JSON.stringify(pm)})`);
    check(await ev(() => [...document.querySelectorAll('.toast')].some((t) => /a mesh body in the design/.test(t.textContent))), 'Promote to Mesh Body says where it went');
    await ev(() => window.jdcad.undo());
    await page.waitForFunction((n) => window.jdcad.doc.features.length === n, nf, { timeout: 30000 }).catch(() => {});
    check(await ev(() => ![...window.jdcad.vp.bodies.values()].some((b) => b.kind === 'mesh')), 'undo takes the mesh body back out');
  }

  // ---------------------------------------------------------------- the AI's state, probe, compare
  const stt = await sim({ action: 'state' });
  check(stt.studies.length === 4 && stt.studies.some((s) => s.type === 'thermal'), 'state lists the four studies with their types');
  await sim({ action: 'activate', study: 'Static Stress 1' });
  await wait(500);
  const pr = await sim({ action: 'probe', point: [0, 1, 1], result: 'displacement' });
  check(pr.probe && pr.probe.value > 0.7 * sag, `AI probe at the free end: ${pr.probe?.text}`);
  const cmp = await sim({ action: 'compare', studies: ['Static Stress 1', 'Modal Frequencies 1'] });
  check(cmp.compare?.length === 2 && cmp.compare[1].facts.some((f) => /Hz/.test(f)), `AI compare (${JSON.stringify(cmp.compare?.map((c) => c.facts[0]))})`);

  // ---------------------------------------------------------------- Compare on screen
  await ribbon('sim.compare');
  await page.waitForFunction(() => !!document.querySelector('.sim-cmp canvas'), null, { timeout: 30000 }).catch(() => {});
  const caps = await texts('.sim-cmp-cap b');
  check(caps.length === 2, `Compare: two studies side by side (${caps.join(' | ')})`);
  await page.locator('.modal .modal-foot .btn', { hasText: 'Close' }).click();
  await wait(400);

  // ---------------------------------------------------------------- (0.116.0 m116) Moment on a solid static study
  {
    await sim({ action: 'new_study', type: 'static', model: 'solid' });
    await sim({ action: 'add_support', faces: { body: 'Body1', face: { normal: [1, 0, 0] } }, kind: 'fixed' });
    // LOADS' menu has Moment for a solid study; its dialog: faces, Moment (in·lb), Axis
    await ev(() => { if (window.jdcad.tab !== 'simSetup') window.jdcad.setTab('simSetup'); });
    await wait(400);
    await page.click('.tb-group[data-group="LOADS"] .tb-group-label').catch(() => {});
    await wait(300);
    const loadsMenu = await texts('.menu .menu-item');
    check(loadsMenu.some((t) => /^Moment/.test(t)), `LOADS' menu: Moment (${loadsMenu.join(', ')})`);
    await page.keyboard.press('Escape');
    await ev(() => { window.jdcad.runCommand('sim.moment'); });
    await page.waitForFunction(() => !!document.querySelector('.cmd-dialog'), null, { timeout: 10000 }).catch(() => {});
    check(await dlgTitle() === 'MOMENT', `the Moment dialog (${await dlgTitle()})`);
    await clickAt([0, b / 2, t / 2]);
    await page.fill('.cmd-dialog .drow:has(> label:text-is("Moment (in·lb)")) input', '300');
    await page.selectOption('.cmd-dialog .drow:has(> label:text-is("Axis")) select', '+x');
    await wait(300);
    await ok();
    const ml = (await study()).loads?.find((l) => l.kind === 'moment');
    check(ml?.inlb === 300 && ml.axis === '+x' && ml.faces.length === 1, `a Moment of 300 in·lb about +X kept (${JSON.stringify(ml && { inlb: ml.inlb, axis: ml.axis })})`);
    check(await ev(() => window.jdcad.doc.history.undoStack.at(-1)?.label) === 'Add Moment', 'one undo step: Add Moment');
    const tr116 = await tree();
    check(tr116.some((x) => /Moment 300 in·lb about \+X/.test(x)) || tr116.some((x) => /^Loads\s*\(1\)/.test(x)), `the browser's Loads (${tr116.filter((x) => /Load|Moment/.test(x)).join(' | ')})`);
    const am = await call('simulation', { action: 'add_moment', faces: { body: 'Body1', face: { normal: [-1, 0, 0] } }, moment_inlb: 50, axis: 'sideways' });
    check(!am.ok && /axis: one of/.test(am.error), `AI add_moment refuses a bad axis (${am.error})`);
    const sv = await sim({ action: 'solve' });
    check(sv.study?.solved?.max_displacement_in > 0 && sv.study.solved.least_safety_factor > 0, `the twisted bar solved (${JSON.stringify(sv.study?.solved && { sf: sv.study.solved.least_safety_factor, move: sv.study.solved.max_displacement_in })})`);
  }

  // ---------------------------------------------------------------- back to DESIGN
  await page.click('.ws-switch');
  await wait(250);
  await page.locator('.menu .menu-item', { hasText: 'DESIGN' }).first().click(); // (c117g: GENERATIVE DESIGN is in the menu too)
  await wait(800);
  check(await ev(() => window.jdcad.workspace === 'design' && window.jdcad.vp.groups.bodies.visible && [...window.jdcad.vp.bodies.values()].every((x) => x.group.visible) && !window.jdcad.simWs.view.resGroup.visible), 'back in DESIGN: the bodies shown, no result mesh');

  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools/.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
