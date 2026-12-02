// SHOP workspace (0.13.0): the independent verifier's defects, each played the way it was found, and how they behave now.
//   - a hidden machine stays hidden after a reload (the layout keeps it)
//   - the machines' name tags let the mouse through (wheel zoom, pick under a tag)
//   - a machine moved onto another, off the floor or turned into its neighbour is refused (the shop tool, R); Arrange
//     in Rows with two of each machine leaves none on another
//   - text that is not G-code is refused by the shop tool; a program's unread words are a check of its own
//   - the beading rule puts a wide duct through the beader, right after the cut
//   - picking another piece stops the job flow; Shop Machines' main cutter changes the routes at once
//   - a simulation follows its machine: Shop Machines OK starts it again on the new table (its sheet and numbers),
//     Arrange in Rows starts the Bend Sequence again on the moved brake, Undo of the machine closes its simulation
//   - a simulation closed while it still loads leaves nothing behind (no panel over DESIGN, no sheet on the table)
//   - no console errors
import { launch } from './harness.mjs';

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
/** A call the app must refuse, with words matching re. */
const refused = async (method, params, re, label) => {
  const r = await call(method, params);
  check(!r.ok && re.test(r.error || ''), `${label} (${r.ok ? 'accepted' : r.error})`);
};
const wait = (ms) => page.waitForTimeout(ms);
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const ws = (fn, arg) => page.evaluate(fn, arg);
const texts = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, ' ').trim()), sel);
/** Every toast shown since the flow started (a toast can time out while a long run plays on a busy machine). */
const toasts = () => page.evaluate(() => [...new Set([...(window.__toasts || []), ...[...document.querySelectorAll('.toast')].map((e) => e.textContent.replace(/\s+/g, ' ').trim())])]);
const pose = (id) => ws((mid) => { const m = window.jdcad.shopWs.layout.machines.find((x) => x.id === mid); return m ? { x: m.x, y: m.y, rot: m.rot || 0 } : null; }, id);

try {
  // every toast is noted as it shows (installed for every load: the flow reloads the page)
  const noteToasts = () => {
    window.__toasts = [];
    const seen = (el) => window.__toasts.push(el.textContent.replace(/\s+/g, ' ').trim());
    new MutationObserver((ms) => {
      for (const m of ms) for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.matches('.toast')) seen(n);
        n.querySelectorAll?.('.toast').forEach(seen);
      }
    }).observe(document, { childList: true, subtree: true });
  };
  await page.addInitScript(noteToasts);
  await page.evaluate(noteToasts);
  // ---------------------------------------------------------------- a hidden machine stays hidden after a reload
  await page.evaluate(() => window.jdcad.setWorkspace('shop'));
  await wait(1200);
  await ws(() => window.jdcad.shopWs.setMachineHidden('beader', true));
  await wait(200);
  check(await ws(() => window.jdcad.prefs.shop.machines.find((m) => m.id === 'beader')?.hidden === true), 'hiding the beader is saved with the layout');
  await page.reload();
  await page.waitForFunction(() => window.jdcad && !document.getElementById('app').classList.contains('booting'), null, { timeout: 60000 });
  await wait(600);
  await page.evaluate(() => window.jdcad.setWorkspace('shop'));
  await wait(1200);
  check(await ws(() => { const w = window.jdcad.shopWs; return w.layout.machines.find((m) => m.id === 'beader')?.hidden === true && w.floor.model('beader').group.visible === false; }), 'after a reload the beader is still hidden');
  await ws(() => window.jdcad.shopWs.setMachineHidden('beader', false));
  await wait(200);

  // ---------------------------------------------------------------- the name tags let the mouse through
  const tag = await ws(() => {
    const el = [...document.querySelectorAll('#overlay .shop-lbl')].find((e) => getComputedStyle(e).visibility !== 'hidden' && e.offsetParent !== null);
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    return { pe: getComputedStyle(el).pointerEvents, x, y, under: document.elementFromPoint(x, y)?.tagName };
  });
  check(tag.pe === 'none' && tag.under === 'CANVAS', `a name tag lets the mouse through to the 3D view (${tag.pe}, ${tag.under})`);
  const d0 = await ws(() => window.jdcad.vp.nav.dist);
  await page.mouse.move(tag.x, tag.y);
  await page.mouse.wheel(0, -240);
  await wait(400);
  const d1 = await ws(() => window.jdcad.vp.nav.dist);
  check(d1 < d0, `the wheel over a name tag zooms (${Math.round(d0)} -> ${Math.round(d1)})`);
  await page.evaluate(() => window.jdcad.shopWs.overview());
  await wait(300);

  // ---------------------------------------------------------------- refused: onto another machine, off the floor
  const plasma0 = await pose('plasma'), shear0 = await pose('shear');
  await refused('shop', { action: 'move_machine', machine: 'shear', x: plasma0.x, y: plasma0.y }, /would stand on the plasma table/, 'the shop tool will not put the shear on the plasma table');
  await refused('shop', { action: 'move_machine', machine: 'shear', x: -5000, y: 100 }, /off the floor/, 'nor 5000" in front of the floor');
  await refused('shop', { action: 'move_machine', machine: 'shear', x: 400, y: 99999 }, /off the floor/, 'nor 8333 ft back');
  await refused('shop', { action: 'move_machine', machine: 'shear', x: 400 }, /x and y together/, 'x without y is a clear error');
  await refused('shop', { action: 'add_machine', type: 'brake', x: plasma0.x, y: plasma0.y }, /would stand on the plasma table/, 'a machine is not added on top of another');
  check(JSON.stringify(await pose('shear')) === JSON.stringify(shear0), 'the shear stayed where it stood');
  const named = await ok('shop', { action: 'move_machine', machine: 'Shear', rot: 0 }, 'the shop tool finds a machine by its name in shop words');
  check(!!named, 'and moves it');
  // the brake right in front of the shear (1" apart), then turned a quarter turn: it would reach into the shear
  const spot = await ws(() => {
    const w = window.jdcad.shopWs, b = w.footprintOf('brake'), s = w.footprintOf('shear'), sh = w.layout.machines.find((m) => m.id === 'shear');
    return { x: sh.x + (s.x0 + s.x1) / 2 - (b.x0 + b.x1) / 2, y: sh.y + s.y0 - 1 - b.y1 };
  });
  const brake0 = await pose('brake');
  await ok('shop', { action: 'move_machine', machine: 'brake', x: spot.x, y: spot.y }, 'the brake moves in front of the shear');
  const turned = await ws(() => window.jdcad.shopWs.rotateMachine('brake'));
  check(turned === false && (await pose('brake')).rot === 0, 'turning it there is refused');
  check((await toasts()).some((t) => /No room to turn it here: the press brake would stand on the (shear|beader|edger|rolls|pittsburgh|TDC machine)/.test(t)), `and says why (${(await toasts()).slice(-1)})`);
  await ok('shop', { action: 'move_machine', machine: 'brake', x: brake0.x, y: brake0.y, rot: brake0.rot }, 'the brake goes back');

  // ---------------------------------------------------------------- Arrange in Rows with two of every machine
  const types = await ws(() => window.jdcad.shopWs.layout.machines.map((m) => m.type));
  for (const type of types) await call('shop', { action: 'add_machine', type });
  check(await ws(() => window.jdcad.shopWs.layout.machines.length === 24), '24 machines: two of each');
  await page.evaluate(() => window.jdcad.runCommand('shop.arrange'));
  await wait(400);
  const arranged = await ws(() => {
    const w = window.jdcad.shopWs, L = w.layout;
    const spots = new Set(L.machines.map((m) => `${Math.round(m.x)},${Math.round(m.y)}`));
    return { bad: w.badIds.size, spots: spots.size, n: L.machines.length };
  });
  check(arranged.bad === 0 && arranged.spots === 24, `Arrange in Rows: every machine in a place of its own, none on another (${JSON.stringify(arranged)})`);
  for (let i = 0; i < 13; i++) await ws(() => window.jdcad.shopWs.history.undo());
  await wait(300);
  check(await ws(() => window.jdcad.shopWs.layout.machines.length === 12), 'Undo takes the twelve back off');

  // ---------------------------------------------------------------- not G-code: refused; unread words: a check
  await refused('shop', { action: 'toolpath', program: 'hello world' }, /No moves: nothing to cut/, 'text that is not a cutting program is refused');
  await refused('shop', { action: 'toolpath', program: '(just a comment)\n' }, /No moves/, 'so is a file with only a comment');
  check(await ws(() => !window.jdcad.shopWs.sim), 'and no Toolpath Check is left open');
  const prog = await ok('shop', { action: 'toolpath', program: 'G90 G70 F100\nQ5\nG00 X1 Y1\nM03\nG01 X5 Y1\nG01 X5 Y5\nG01 X1 Y5\nG01 X1 Y1\nM05\nM30\n' }, 'a program with a word the reader does not know');
  const reading = prog?.simulation?.checks?.[0];
  check(reading?.severity === 'warn' && /Line 2: Unknown word Q5: ignored/.test(reading.text), `its first check names the line it could not read (${JSON.stringify(reading)})`);
  await ok('shop', { action: 'stop' }, 'stop');

  // ---------------------------------------------------------------- the design's pieces: a U part, a wide and a narrow duct
  await ok('shop', { action: 'close' }, 'back to DESIGN');
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: 'origin', size: [24, 10] }] }, 'blank sketch');
  await ok('add_feature', { command: 'sm.flange', inputs: { sel: { sketch: 'Sketch1' }, rule: 'galv-20' } }, 'base flange 20 ga');
  const T = 0.0359;
  for (const near of [[12, 0, T], [12, 10, T]]) {
    const body = await page.evaluate(() => window.jdcad.bodyList.find((b) => b.kind === 'sheet').id);
    await ok('add_feature', { command: 'sm.flange', inputs: { sel: { body, edge: { near } }, height: '2 in' } }, `flange at y ${near[1]}`);
  }
  await ok('add_feature', { command: 'duct.straight', inputs: { conn: { point: [0, 40, 0] }, dir: '+X', W: 30, D: 14, L: 60 } }, 'a 30 x 14 x 60 duct');
  await ok('add_feature', { command: 'duct.straight', inputs: { conn: { point: [0, 80, 0] }, dir: '+X', W: 20, D: 12, L: 48 } }, 'a 20 x 12 x 48 duct');
  await settle();
  const st = await ok('shop', { action: 'state' }, 'the shop with three pieces');
  const routes = (st?.pieces || []).map((p) => p.route);
  const wide = routes.find((r) => r.includes('Beads')), narrow = routes.filter((r) => !r.includes('Beads') && r.includes('Pittsburgh'));
  check(!!wide && wide[1] === 'Beads' && wide.indexOf('Beads') < wide.indexOf('Press brake'), `the 30" x 60" duct goes to the beader right after the cut (${wide?.join(' > ')})`);
  check(narrow.length === 1, `the 20" x 48" one does not (${narrow[0]?.join(' > ')})`);
  check(routes.every((r) => !r.includes('TDC flanges') || r.indexOf('TDC flanges') < r.indexOf('Press brake')), 'TDC flanges come before the brake');

  // ---------------------------------------------------------------- picking another piece stops the flow
  await ws(() => window.jdcad.shopWs.setPiece(0));
  await ws(() => { window.jdcad.shopWs.playFlow(); });
  await wait(1500);
  check(await ws(() => !!window.jdcad.shopWs.flowRun), 'the flow plays the first piece');
  await ws(() => window.jdcad.shopWs.setPiece(1));                  // what a click on another piece's row does
  await wait(600);
  check(await ws(() => !window.jdcad.shopWs.flowRun && window.jdcad.shopWs.pieceIdx !== 0), 'picking another piece stops it');
  await ok('shop', { action: 'stop' }, 'stop');

  // ---------------------------------------------------------------- Shop Machines: the main cutter, a bigger table
  await ws(() => window.jdcad.shopWs.setPiece(0));
  await ws(() => window.jdcad.shopWs.simulate('plasma'));
  await wait(1500);
  check(await ws(() => window.jdcad.shopWs.sim?.constructor.id === 'toolpath'), 'the Toolpath Check is open on the plasma table');
  await ws(() => {
    const app = window.jdcad;
    app.prefs.fab = { ...(app.prefs.fab || {}), cutting: { plasma: { x: 144, y: 72, on: true } } };
    app.applyPrefs();
  });
  await wait(2500);
  const after = await ws(() => {
    const w = window.jdcad.shopWs, s = w.sim;
    return { sim: s?.constructor.id, sameModel: s ? s.model === w.floor.model('plasma') : false, inScene: s ? s.objects.filter((o) => o.parent === w.floor.model('plasma').group).length : 0,
      machine: [...document.querySelectorAll('#shop-toolpath .dc-row')].find((r) => r.textContent.startsWith('Machine'))?.textContent, grid: window.jdcad.vp.showGrid };
  });
  check(after.sim === 'toolpath' && after.sameModel && after.inScene >= 3, `Shop Machines OK starts the check again on the new table, its sheet and cuts on it (${JSON.stringify(after)})`);
  check(/6' x 12'/.test(after.machine || ''), `its Machine row has the new size (${after.machine})`);
  check(after.grid === false, 'the design grid stays away in SHOP');
  await ws(() => {
    const app = window.jdcad;
    app.prefs.fab = { ...(app.prefs.fab || {}), cutting: { plasma: { x: 144, y: 72, on: false }, laser: { x: 240, y: 60, on: true } } };
    app.applyPrefs();
  });
  await wait(1500);
  const routes2 = (await ok('shop', { action: 'state' }, 'state after the laser became the main cutter'))?.pieces.map((p) => p.route[0]) || [];
  check(routes2.length === 3 && routes2.every((r) => r === 'Cut · laser'), `the routes cut on the laser at once (${routes2.join(', ')})`);
  await ws(() => { const app = window.jdcad; app.prefs.fab = {}; app.applyPrefs(); });
  await wait(1200);
  await ok('shop', { action: 'stop' }, 'stop');

  // ---------------------------------------------------------------- Bend Sequence, then Arrange in Rows: it follows the brake
  await ok('shop', { action: 'move_machine', machine: 'brake', x: (await pose('brake')).x + 48, y: (await pose('brake')).y }, 'the brake moved 4 ft');
  const sheetIdx = await ws(() => window.jdcad.shopWs.pieces.findIndex((p) => p.kind === 'sheet'));
  await ws((i) => window.jdcad.shopWs.setPiece(i), sheetIdx);
  await ws(() => window.jdcad.shopWs.simulate('brake'));
  await wait(2500);
  check(await ws(() => window.jdcad.shopWs.sim?.constructor.id === 'bend'), 'the Bend Sequence is open');
  await ws(() => { const p = window.jdcad.shopWs.player; p.seek(p.duration * 0.4); });
  await page.evaluate(() => window.jdcad.runCommand('shop.arrange'));
  await wait(3000);
  const bent = await ws(() => {
    const w = window.jdcad.shopWs, s = w.sim, g = w.floor.model('brake').group;
    return { sim: s?.constructor.id, on: s ? s.objects.length > 0 && s.objects.every((o) => o.parent === g) : false, t: Math.round(w.player.t * 10) / 10, d: Math.round(w.player.duration * 10) / 10 };
  });
  check(bent.sim === 'bend' && bent.on && bent.t > 0, `after Arrange in Rows the part is still on the moved brake, at the same moment (${JSON.stringify(bent)})`);
  await ok('shop', { action: 'stop' }, 'stop');

  // ---------------------------------------------------------------- Undo of the machine a simulation plays
  await page.evaluate(() => window.jdcad.runCommand('shop.add.plasma'));
  await wait(300);
  const p2 = await ws(() => window.jdcad.shopWs.sel);
  await ws((id) => window.jdcad.shopWs.simulate(id), p2);
  await wait(1800);
  check(await ws((id) => window.jdcad.shopWs.sim?.machineId === id, p2), `the check plays on the second plasma table (${p2})`);
  await page.evaluate(() => window.jdcad.undo());                   // what Ctrl+Z does in SHOP
  await wait(600);
  const undone = await ws((id) => ({ machine: !!window.jdcad.shopWs.floor.model(id), sim: !!window.jdcad.shopWs.sim, panel: document.getElementById('shop-toolpath')?.style.display }), p2);
  check(!undone.machine && !undone.sim && undone.panel === 'none', `Undo takes the table away and its check with it (${JSON.stringify(undone)})`);
  await ws(() => { const p = window.jdcad.shopWs.player; p.play(); p.seek(5); });

  // ---------------------------------------------------------------- the job flow and a floor that changes under it
  await ws((i) => window.jdcad.shopWs.setPiece(i), sheetIdx);
  await ws(() => { window.jdcad.shopWs.playFlow(); });
  for (let i = 0; i < 60 && (await ws(() => window.jdcad.shopWs.sim?.constructor.id)) !== 'toolpath'; i++) await wait(250);
  await wait(800);
  await page.evaluate(() => window.jdcad.runCommand('shop.arrange'));
  await wait(1500);
  const goesOn = await ws(() => ({ flow: !!window.jdcad.shopWs.flowRun, step: window.jdcad.shopWs.flowRun?.i, sim: window.jdcad.shopWs.sim?.constructor.id }));
  check(goesOn.flow && goesOn.step === 0 && goesOn.sim === 'toolpath', `Arrange in Rows in the middle of the flow: the flow goes on from its step (${JSON.stringify(goesOn)})`);
  const seen = new Set();
  for (let i = 0; i < 360 && (await ws(() => !!window.jdcad.shopWs.flowRun)); i++) { seen.add(await ws(() => window.jdcad.shopWs.sim?.constructor.id)); await wait(500); }
  check(seen.has('bend') && seen.has('weld'), `and plays the brake and the welding table after it (${[...seen].join(', ')})`);
  // the brake taken off the floor: its step is said and skipped, and not ticked at the end
  await ok('shop', { action: 'remove_machine', machine: 'brake' }, 'the press brake taken off the floor');
  await ws(() => { window.jdcad.shopWs.playFlow(); });
  for (let i = 0; i < 360 && (await ws(() => !!window.jdcad.shopWs.flowRun)); i++) await wait(500);
  const ticks = await ws(() => [...document.querySelectorAll('#shop-bar .sb-chip')].map((c) => `${c.textContent.trim()}:${c.querySelector('.sb-done') ? 'done' : c.disabled ? 'off' : 'todo'}`));
  check(ticks.join(' | ') === 'Cut · plasma:done | Press brake:off | Weld + assemble:done', `a step with no machine is not ticked done (${ticks.join(' | ')})`);
  check((await toasts()).some((t) => /No press brake on the floor/.test(t)), 'and the flow said so');
  await ws(() => window.jdcad.shopWs.history.undo());
  await wait(300);
  // a hidden machine plays nothing: its chip says so, its simulation is refused
  await ws(() => window.jdcad.shopWs.setMachineHidden('plasma', true));
  await wait(300);
  const hid = await ws(() => { const c = document.querySelector('#shop-bar .sb-chip'); return { off: c?.disabled, tip: c?.title || c?.getAttribute('aria-label') || '' }; });
  const opened = await ws(() => window.jdcad.shopWs.simulate('plasma'));
  check(hid.off === true && opened === false && !(await ws(() => window.jdcad.shopWs.sim)), `a hidden plasma table: its chip is off and it does not play (${JSON.stringify(hid)})`);
  check((await toasts()).some((t) => /The plasma table is hidden — show it first/.test(t)), 'and says it is hidden');
  await ws(() => window.jdcad.shopWs.setMachineHidden('plasma', false));
  await wait(300);
  // Reset Layout with a simulation open: it follows its machine
  await ws((i) => window.jdcad.shopWs.setPiece(i), sheetIdx);
  await ws(() => window.jdcad.shopWs.simulate('brake'));
  await wait(2000);
  await ok('shop', { action: 'move_machine', machine: 'brake', x: (await pose('brake')).x + 96, y: (await pose('brake')).y }, 'the brake moved 8 ft');
  await wait(2000);
  await page.evaluate(() => { window.jdcad.runCommand('shop.resetLayout'); });
  await page.locator('.modal button', { hasText: 'Reset Layout' }).click();
  await wait(2500);
  check(await ws(() => window.jdcad.shopWs.sim?.constructor.id === 'bend' && window.jdcad.shopWs.sim.objects.every((o) => o.parent === window.jdcad.shopWs.floor.model('brake').group)), 'Reset Layout: the Bend Sequence goes on with the brake in its row');
  await ok('shop', { action: 'stop' }, 'stop');

  // ---------------------------------------------------------------- closed while it loads: nothing left behind
  await ws(() => {
    const k = window.jdcad.kernel, call0 = k.call.bind(k);
    window.__slowKernel = call0;
    k.call = async (...a) => { if (a[0] === 'flatPattern') await new Promise((r) => setTimeout(r, 2500)); return call0(...a); };
  });
  await ws((i) => window.jdcad.shopWs.setPiece(i), sheetIdx);
  await ws(() => { window.jdcad.shopWs.simulate('plasma'); });
  await wait(300);
  await page.evaluate(() => window.jdcad.setWorkspace('design'));
  await wait(3500);
  const stray = await ws(() => ({ panel: document.getElementById('shop-toolpath')?.style.display, sim: !!window.jdcad.shopWs.sim, loaded: window.jdcad.shopWs.player.loaded, ws: window.jdcad.workspace }));
  check(stray.ws === 'design' && stray.panel === 'none' && !stray.sim && !stray.loaded, `a check closed while it loaded leaves no panel over DESIGN (${JSON.stringify(stray)})`);
  await ws(() => { window.jdcad.kernel.call = window.__slowKernel; });
  await page.evaluate(() => window.jdcad.setWorkspace('shop'));
  await wait(1200);
  check(await ws(() => window.jdcad.shopWs.floor.model('plasma').group.children.filter((o) => o.name === 'sheet').length === 0), 'and no sheet on the plasma table');
  await ok('shop', { action: 'close' }, 'back to DESIGN');

  const errs = h.logs.filter((l) => !/ERR_CONNECTION_REFUSED|127\.0\.0\.1:8474/.test(l));
  check(errs.length === 0, `no console errors or warnings${errs.length ? `: ${errs.slice(0, 5).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `exception: ${e.stack || e}`);
} finally {
  await h.close();
}
