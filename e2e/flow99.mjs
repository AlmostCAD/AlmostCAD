// SIMULATION (0.96.0): a frame study driven as a user would.
//   - the workspace menu has SIMULATION right after RENDER and ANIMATION; SETUP (STUDY, SUPPORTS, LOADS, ENDS, SOLVE) and RESULTS
//   - New Study: "Frame study 1" in the browser with Members (3), the joints drawn on the frame
//   - Supports: the two column bases picked in the canvas (the joints light), Fixed: two supports, drawn under them
//   - Force: a point picked on the beam, 6000 lb down; Spread Load: the beam picked, 50 lb/ft; Pinned Ends: the beam
//     picked near each end (both ends pinned); Own Weight on (a new study's)
//   - Solve: RESULTS with the panel (the least safety factor and why, the members), the legend (Safety factor), the
//     members coloured; the beam's moment is the simply supported beam's by hand (P a b / L + w L² / 8, its own weight
//     in w), its stress M c / I, its safety factor 50 ksi over it (A992)
//   - Stress: the legend in ksi; Deformed Shape off and on; a member picked in the panel shows its rows and lights
//   - out of date after a change (the panel says so), Solve Again; Ctrl+Z takes back study changes
//   - Finish Results: SETUP; back to DESIGN the members' own look; no console errors
import { launch } from './harness.mjs';

const h = await launch();
const { page, check, near } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
const texts = (sel) => ev((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.trim()), sel);
const tree = () => texts('#browser .tree-row');
const study = () => ev(() => { const s = window.jdcad.doc.data.simulation; return s ? s.studies.find((x) => x.id === s.active) || s.studies[0] : null; });
const dlgTitle = () => ev(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim() || null);
/** A model point's place on the page. */
const screenOf = (p) => ev((q) => { const vp = window.jdcad.vp; const s = vp.toScreen(q); const r = vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
const clickAt = async (p) => { const s = await screenOf(p); await page.mouse.move(s.x, s.y); await wait(120); await page.mouse.click(s.x, s.y); await wait(250); };
const ribbon = (id) => page.click(`.tb-big[data-cmd="${id}"]`);
const ok = async () => { await page.click('.cmd-dialog .fpanel-foot .btn.primary'); await wait(800); };

try {
  // ---------------------------------------------------------------- a portal frame (automation sets the stage)
  await call('create_sketch', { plane: 'XZ', geometry: [{ type: 'polyline', id: 'pf', points: [[0, 0], [0, 120], [240, 120], [240, 0]] }] });
  const fr = await call('add_feature', { command: 'fr.insert', inputs: { path: { sketch: 'Sketch1', curves: 'all' }, section: 'W8X31' } });
  check(fr.ok, `a portal frame: two W8X31 columns 10 ft tall, a 20 ft W8X31 beam (${fr.error || ''})`);
  await call('set_view', { view: 'front' });

  // ---------------------------------------------------------------- the workspace
  await page.click('.ws-switch');
  await wait(250);
  const wsItems = await texts('.menu .menu-item .mi-label');
  // (0.115.0) ANIMATION sits between RENDER and SIMULATION, as in the other program's workspace list
  check(wsItems.indexOf('ANIMATION') === wsItems.indexOf('RENDER') + 1 && wsItems.indexOf('SIMULATION') === wsItems.indexOf('ANIMATION') + 1, `RENDER, ANIMATION, SIMULATION in that order (${wsItems.join(', ')})`);
  await page.locator('.menu .menu-item', { hasText: 'SIMULATION' }).click();
  await page.waitForFunction(() => window.jdcad.workspace === 'simulation' && window.jdcad.simWs.members.length === 3, null, { timeout: 20000 }).catch(() => {});
  check(await ev(() => window.jdcad.workspace) === 'simulation', 'the SIMULATION workspace is shown');
  check(JSON.stringify(await texts('.tb-tabs .tb-tab')) === '["SETUP","RESULTS"]', `tabs SETUP and RESULTS (${await texts('.tb-tabs .tb-tab')})`);
  const groups = await texts('.tb-group .tb-group-label');
  check(['STUDY', 'SUPPORTS', 'LOADS', 'ENDS', 'SOLVE'].every((g) => groups.includes(g)), `SETUP's groups (${groups.join(', ')})`);
  await page.waitForFunction(() => [...document.querySelectorAll('#browser .tree-row')].some((r) => /No study yet/.test(r.textContent)), null, { timeout: 10000 }).catch(() => {});
  check((await tree()).some((t) => /No study yet/.test(t)), `the browser: no study yet (${(await tree()).join(' | ')})`);

  // ---------------------------------------------------------------- a study
  await ribbon('sim.newStudy');
  await wait(400);
  // (c117s) New Study is a dialog of study types: Static Stress of the frame members, as it opens
  check(await dlgTitle() === 'NEW STUDY', `New Study opens its dialog (${await dlgTitle()})`);
  await ok();
  check((await study())?.name === 'Frame study 1' && (await tree()).some((t) => t.startsWith('Frame study 1')), `New Study: Frame study 1 (${(await tree()).join(' | ')})`);
  check((await tree()).some((t) => /^Members\s*\(3\)/.test(t)), 'Members (3)');
  check(await ev(() => window.jdcad.simWs.group.children.length) >= 4, 'the joints are drawn on the frame');

  // ---------------------------------------------------------------- supports: the column bases picked in the canvas
  await ribbon('sim.support');
  await page.waitForFunction(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim() === 'SUPPORTS', null, { timeout: 10000 }).catch(() => {});
  check(await dlgTitle() === 'SUPPORTS', 'the SUPPORTS dialog opens');
  const base = await screenOf([0, 0, 0]);
  await page.mouse.move(base.x, base.y);
  await wait(250);
  check(await ev(() => !!window.jdcad.simWs.hoverJoint), 'the joint under the pointer lights');
  await clickAt([0, 0, 0]);
  await clickAt([240, 0, 0]);
  check(await ev(() => document.querySelector('.cmd-dialog .selinp .si-text')?.textContent) === '2 joints', 'two joints picked');
  await ok();
  let st = await study();
  check(st.supports.length === 2 && st.supports.every((s) => s.kind === 'fixed'), `two fixed supports (${JSON.stringify(st.supports.map((s) => [s.kind, s.at]))})`);
  check((await tree()).some((t) => /^Supports\s*\(2\)/.test(t)), 'Supports (2)');
  check(await ev(() => window.jdcad.doc.history.undoStack.at(-1)?.label) === 'Add Fixed Support', 'one undo step: Add Fixed Support');

  // ---------------------------------------------------------------- a force on the beam, a spread load along it
  await ribbon('sim.force');
  await wait(500);
  await clickAt([120, 0, 120]);
  await page.fill('.cmd-dialog .valbox input', '6000');
  await wait(150);
  await ok();
  st = await study();
  const P = st.loads.find((l) => l.kind === 'point');
  check(!!P && Math.abs(P.t - 0.5) < 0.05 && P.F[2] === -6000, `a 6000 lb force down on the beam near mid-span (${JSON.stringify(P)})`);
  await ribbon('sim.spread');
  await wait(500);
  await clickAt([60, 0, 120]);
  await page.fill('.cmd-dialog .valbox input', '50');
  await wait(150);
  await ok();
  st = await study();
  const W = st.loads.find((l) => l.kind === 'line');
  near(W ? -W.w[2] * 12 : NaN, 50, 1e-9, 'a 50 lb/ft spread load on the beam');
  check((await tree()).some((t) => /^Loads\s*\(2\)/.test(t)), 'Loads (2)');

  // ---------------------------------------------------------------- the beam's ends pinned (bolted)
  await ribbon('sim.ends');
  await wait(500);
  await clickAt([12, 0, 120]);
  await clickAt([228, 0, 120]);
  await ok();
  st = await study();
  check(st.ends.length === 1 && st.ends[0].end === 'both', `the beam pinned at both ends (${JSON.stringify(st.ends)})`);
  check(st.selfWeight === true && await ev(() => document.querySelector('.tb-big[data-cmd="sim.ownWeight"]')?.classList.contains('active')), 'Own Weight is on');

  // ---------------------------------------------------------------- solve
  await ribbon('sim.solve');
  await page.waitForFunction(() => window.jdcad.tab === 'simResults' && document.querySelector('#sim-results .sim-least'), null, { timeout: 20000 }).catch(() => {});
  check(await ev(() => window.jdcad.tab) === 'simResults', 'Solve opens RESULTS');
  const panel = await ev(() => ({ least: document.querySelector('#sim-results .sim-sf')?.textContent, words: document.querySelector('#sim-results .sim-least .sl-hint')?.textContent, rows: [...document.querySelectorAll('#sim-results .tree-row')].map((r) => r.textContent) }));
  check(panel.rows.length === 3 && /^Beam W8x31/i.test(panel.rows[0]), `the panel: the members, the beam first (${panel.rows.join(' | ')})`);
  check(/^Least safety factor: the beam \(W8x31\) at mid-span, bending\./i.test(panel.words || ''), `the least safety factor in words (${panel.words})`);
  check(await ev(() => document.querySelector('.sim-legend .sim-lg-title')?.textContent) === 'Safety factor', 'the legend: Safety factor');
  check(await ev(() => window.jdcad.simWs.colored.size) === 3, 'the three members coloured');
  // the beam by hand: simply supported (pinned ends), the force where it was put, the spread load and its own weight
  const hand = await ev((tP) => {
    const ws = window.jdcad.simWs, beam = ws.members.find((m) => Math.abs(m.a[2] - m.b[2]) < 1e-6);
    const sec = ws.run.sections.get(beam.bodyId), mat = ws.run.materials.get(beam.bodyId);
    const L = 240, a = tP * L, w = 50 / 12 + mat.density * sec.A;
    // the largest moment along it (the force and the spread load)
    let M = 0;
    for (let i = 0; i <= 2400; i++) {
      const x = (i / 2400) * L;
      const m = (6000 * (x <= a ? (L - a) * x : a * (L - x))) / L + (w * x * (L - x)) / 2;
      M = Math.max(M, m);
    }
    // the axis it bends about under a load straight down: the member's local axis that is level (pts: [y, z])
    const piece = ws.run.solved.members.get(ws.run.model.pieces.get(beam.bodyId)[0]);
    const zUp = Math.abs(piece.axes[2][2]) > 0.99;
    const I = zUp ? sec.Iy : sec.Iz;
    const c = Math.max(...sec.pts.map(([y, z]) => Math.abs(zUp ? z : y)));
    const r = ws.run.results.get(beam.bodyId);
    return { M, sigma: (M * c) / I, Fy: mat.Fy, got: { M: r.moment, sigma: r.sigma, sf: r.sf }, grade: mat.key, strong: zUp };
  }, P.t);
  check(hand.grade === 'a992', `the beam is A992 by its shape (${hand.grade})`);
  near(hand.got.M, hand.M, 0.005, 'the beam\'s largest moment, by hand');
  near(hand.got.sigma, hand.sigma, 0.005, 'its stress M c / I');
  near(hand.got.sf, hand.Fy / hand.sigma, 0.005, 'its safety factor 50 ksi over the stress');
  check(panel.least === String(Math.round(hand.got.sf * 100) / 100), `the panel's least safety factor is the beam's (${panel.least})`);

  // ---------------------------------------------------------------- the other results
  await ribbon('sim.result.stress');
  await wait(500);
  check(await ev(() => document.querySelector('.sim-legend .sim-lg-title')?.textContent) === 'Stress (ksi)', 'Stress: the legend in ksi');
  check(await ev(() => document.querySelector('.tb-big[data-cmd="sim.result.stress"]').classList.contains('active')), 'the Stress button is on');
  const moved = () => ev(() => window.jdcad.simWs.group.children.filter((o) => o.isLine).length);
  const m1 = await moved();
  await ribbon('sim.moved');
  await wait(400);
  const m0 = await moved();
  await ribbon('sim.moved');
  await wait(400);
  check(m1 === 3 && m0 === 0 && (await moved()) === 3, `Deformed Shape: the moved members dashed, off and on (${m1}, ${m0})`);
  // a member picked in the panel
  await page.locator('#sim-results .tree-row', { hasText: 'Column' }).first().click();
  await wait(400);
  const det = await texts('#sim-results .dc-k');
  check(det.includes('Safety factor') && det.includes('Compression') && det.includes('Buckling'), `a column's rows (${det.join(', ')})`);
  check(await ev(() => window.jdcad.selection.length === 1 && window.jdcad.selection[0].kind === 'body'), 'the column picked is lit');

  // ---------------------------------------------------------------- out of date, solve again, undo
  await ev(() => window.jdcad.runCommand('sim.ownWeight'));
  await wait(500);
  check(await ev(() => /Out of date/.test(document.querySelector('#sim-results')?.textContent || '')), 'a change makes the results out of date: the panel says so');
  await page.locator('#sim-results button', { hasText: 'Solve Again' }).click();
  await wait(1500);
  check(await ev(() => !window.jdcad.simWs.stale && !/Out of date/.test(document.querySelector('#sim-results').textContent)), 'Solve Again: up to date');
  await page.keyboard.press('Control+z');
  await wait(800);
  check((await study()).selfWeight === true, 'Ctrl+Z: own weight on again');

  // ---------------------------------------------------------------- finish
  await ribbon('sim.finish');
  await wait(500);
  check(await ev(() => window.jdcad.tab) === 'simSetup' && !(await ev(() => !!document.querySelector('.sim-legend'))), 'Finish Results: SETUP, the legend gone');
  check(await ev(() => window.jdcad.simWs.colored.size) === 0, 'SETUP shows the members\' own look');
  await page.click('.ws-switch');
  await wait(250);
  await page.locator('.menu .menu-item', { hasText: 'DESIGN' }).first().click(); // (c117g: GENERATIVE DESIGN is in the menu too)
  await wait(800);
  check(await ev(() => window.jdcad.workspace === 'design' && !window.jdcad.simWs.group.visible && [...window.jdcad.vp.bodies.values()].every((b) => !b.simColored)), 'back in DESIGN: no marks, the members as they were');

  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools/.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
