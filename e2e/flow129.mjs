// (0.113.0 c114j) Assembly upgrades, by hand: ASSEMBLE's new rows (Joint Origin, Constrain Components, Rigid Group,
// Motion Link, Enable / Disable Contact Sets, New Contact Set), INSPECT > Interference, INSERT's linked design rows,
// UTILITIES > Derive. A made-up shop fixture - a Base plate, a Block, a Cap, a Wall, a Wheel and a Pin, each a component:
// Joint Origin on the Base's top (Angle, Offset X) and a Slider joint that snaps the Block onto it by its mark; a Rigid
// Group takes the Cap along; a contact set (Block, Wall) with contact sets on stops the slide where they touch; a Motion
// Link couples the Wheel's turn to the slide (driving either drives the other); Tangent lays the Pin on the Base; Center
// puts the Cap between two faces (by AI control); Interference finds the Wall in the Base; a design inserted as a linked
// component updates with Get Latest after its file changes, then Break Link; Derive brings a sketch and a parameter;
// undo; saved and opened again; the component tool's actions; no console errors.
import { launch } from './harness.mjs';
import { steps } from './steps.mjs';

const h = await launch({ width: 1400, height: 860 });
const { page, check, near } = h;
const S = steps(page);
const ev = (fn, arg) => page.evaluate(fn, arg);
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const wait = (ms) => page.waitForTimeout(ms);
const settle = async () => { await ev(() => window.jdcad.automation.settle()); await ev(() => window.jdcad.live.idle()); };
const title = () => ev(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim() || '');
const msg = () => ev(() => { const m = window.jdcad.command?.dlg?.msgEl; return m && m.style.display !== 'none' ? m.textContent : ''; });
const typeVal = (id, expr) => ev(([i, x]) => { const inp = window.jdcad.command.dlg.inputs.get(i); inp.el.focus(); inp.el.value = x; inp.el.dispatchEvent(new Event('input')); inp.el.dispatchEvent(new Event('change')); }, [id, expr]);
const choose = (id, v) => ev(([i, x]) => { const inp = window.jdcad.command.dlg.inputs.get(i); const sel = inp.row.querySelector('select'); sel.value = x; sel.dispatchEvent(new Event('change')); }, [id, v]);
const tick = (id, on) => ev(([i, x]) => { const inp = window.jdcad.command.dlg.inputs.get(i); const cb = inp.row.querySelector('input[type=checkbox]'); if (cb.checked !== x) cb.click(); }, [id, on]);
const box = async (id) => { await ev((i) => window.jdcad.command.dlg.inputs.get(i).el.click(), id); await wait(150); };
const pressOK = async (label) => {
  await wait(300);
  const valid = await ev(() => window.jdcad.command?.dlg?.allValid());
  check(valid, `${label}: OK is on (${await msg()})`);
  await page.click('.cmd-dialog .btn.primary');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 60000 }).catch(() => {});
  await settle();
};
const bbox = async (name) => (await call('get_body', { body: name })).result?.bbox;
const param = (n) => ev((n) => window.jdcad.doc.paramValue(n), n);
const lastFeat = () => ev(() => { const f = window.jdcad.doc.features.at(-1); return f && { name: f.name, type: f.type, status: window.jdcad.regen.status.get(f.id)?.status, message: window.jdcad.regen.status.get(f.id)?.message || '' }; });
const menuRows = async (group) => {
  await page.click(`.tb-group[data-group="${group}"] .tb-group-label`);
  await wait(300);
  const rows = await ev(() => [...document.querySelectorAll('.menu .menu-item')].map((m) => ({ label: m.querySelector('.mi-label')?.textContent.trim(), off: m.getAttribute('aria-disabled') === 'true' })));
  await page.keyboard.press('Escape');
  await wait(150);
  return rows;
};
const menu = async (group, label) => {
  await page.click(`.tb-group[data-group="${group}"] .tb-group-label`);
  await wait(300);
  await page.locator('.menu .menu-item', { hasText: label }).filter({ hasText: new RegExp(`^\\s*${label}\\s*$`) }).first().click();
  await wait(500);
};
const rect = async (name, corner, size, depth) => {
  const sk = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'r', corner, size }] }, `sketch for ${name}`);
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk?.sketch || sk?.feature?.name }, d1: `${depth} in`, op: 'new' } }, `the ${name}`);
  const st = await call('get_state', {});
  const b = st.result.bodies.at(-1).name;
  await ok('rename', { body: b, name });
};
const circle = async (name, c, r, depth) => {
  const sk = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'circle', id: 'c', center: c, radius: r }] }, `sketch for ${name}`);
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk?.sketch || sk?.feature?.name }, d1: `${depth} in`, op: 'new' } }, `the ${name}`);
  const st = await call('get_state', {});
  await ok('rename', { body: st.result.bodies.at(-1).name, name });
};

try {
  // ---------------------------------------------------------------- the parts, each a component
  await rect('Base', [0, 0], [20, 10], 1);
  await rect('Block', [30, 0], [2, 2], 2);
  await rect('Cap', [40, 0], [1, 1], 1);
  await rect('Wall', [14, 0], [1, 10], 5);       // stands in the Base's top by 1 in: an interference
  await circle('Wheel', [50, 0], 1, 0.5);
  await circle('Pin', [60, 0], 0.5, 4);
  await ok('component', { action: 'from_bodies', bodies: ['Base', 'Block', 'Cap', 'Wall', 'Wheel', 'Pin'] }, 'each part its own component');
  await ok('component', { action: 'ground', component: 'Base' });
  await ok('set_view', { view: 'top' });
  await settle();

  // ---------------------------------------------------------------- the ribbon and Ctrl+K
  const asm = await menuRows('ASSEMBLE');
  const labels = asm.map((r) => r.label);
  check(['Joint', 'As-Built Joint', 'Joint Origin', 'Constrain Components', 'Rigid Group', 'Motion Link', 'Drive Joints', 'Enable Contact Sets', 'Disable Contact Sets', 'New Contact Set'].every((x) => labels.includes(x)), `ASSEMBLE's rows (${labels.join(', ')})`);
  check(asm.find((r) => r.label === 'Disable Contact Sets')?.off === true && asm.find((r) => r.label === 'Enable Contact Sets')?.off === false, 'Disable Contact Sets is greyed while they are off');
  const insp = (await menuRows('INSPECT')).map((r) => r.label);
  check(insp.includes('Interference'), `INSPECT has Interference (${insp.join(', ')})`);
  const ins = (await menuRows('INSERT')).map((r) => r.label);
  check(['Insert Linked Design', 'Get Latest', 'Break Link'].every((x) => ins.includes(x)), `INSERT has the linked design rows (${ins.join(', ')})`);
  check(await ev(() => ['joint.origin', 'constrain', 'rigidgroup', 'rigidgroup.dissolve', 'motionlink', 'contact.enable', 'contact.disable', 'contact.new', 'insert.design', 'xref.update', 'xref.break', 'derive', 'interference'].every((id) => window.jdcad.cmds.has(id))), 'every new command is registered (Ctrl+K lists them)');

  // ---------------------------------------------------------------- Joint Origin on the Base's top
  await menu('ASSEMBLE', 'Joint Origin');
  check(await title() === 'JOINT ORIGIN', `Joint Origin opens its dialog (${await title()})`);
  await S.click([10, 5, 1]);
  await page.waitForFunction(() => !!window.jdcad.command?.o2?.items[0]?.snap, null, { timeout: 15000 }).catch(() => {});
  check(await ev(() => window.jdcad.command.o2.items[0]?.what) === 'Centre of a face', 'it snaps to the centre of the top face');
  await typeVal('ox', '-6');
  await wait(400);
  check(await ev(() => window.jdcad.command._markers?.o2?.length === 3), 'its mark shows where it goes');
  await pressOK('Joint Origin');
  let lf = await lastFeat();
  check(lf?.name === 'JointOrigin1' && lf.status === 'ok', `JointOrigin1 in the timeline (${JSON.stringify(lf)})`);
  await page.waitForFunction(() => window.jdcad.jointOrigins?.length === 1, null, { timeout: 10000 }).catch(() => {});
  const jo = await ev(() => window.jdcad.jointOrigins[0]?.frame.o);
  check(!!jo && [4, 5, 1].every((v, k) => Math.abs(jo[k] - v) < 1e-6), `drawn at its place, 6 in along -X (${jo})`);
  check(await ev(() => [...document.querySelectorAll('#browser .tree-row .tn')].some((e) => e.textContent === 'JointOrigin1')), 'listed under Relationships > Joint Origins');

  // ---------------------------------------------------------------- a Slider joint snapped onto the joint origin by its mark
  await S.run('joint');
  await page.waitForFunction(() => window.jdcad.command?.id === 'joint', null, { timeout: 10000 }).catch(() => {});
  await S.click([31, 1, 2]);   // the Block's top face (from above)
  await page.waitForFunction(() => !!window.jdcad.command?.o1?.items[0]?.snap, null, { timeout: 15000 }).catch(() => {});
  const joScr = await ev(() => { const s = window.jdcad.vp.toScreen(window.jdcad.jointOrigins[0].frame.o); const r = window.jdcad.vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; });
  await page.mouse.click(joScr.x, joScr.y);
  await wait(600);
  check(/^Joint origin JointOrigin1/.test(await ev(() => window.jdcad.command.o2.items[0]?.what || '')), `the second snap is the joint origin, picked by its mark (${await ev(() => window.jdcad.command.o2.items[0]?.what)})`);
  await choose('type', 'slider');
  await choose('slide', 'X');
  await pressOK('Slider joint onto the joint origin');
  lf = await lastFeat();
  check(lf?.type === 'joint' && lf.status === 'ok', `the joint is made (${JSON.stringify(lf)})`);
  const slider = lf.name;
  let b = await bbox('Block');
  check(!!b && Math.abs((b.min[0] + b.max[0]) / 2 - 4) < 1e-4 && Math.abs((b.min[1] + b.max[1]) / 2 - 5) < 1e-4 && Math.abs(b.min[2] - 1) < 1e-4, `the Block stands on the joint origin (${b && JSON.stringify(b)})`);

  // ---------------------------------------------------------------- Rigid Group: the Cap goes with the Block
  const cap0 = await bbox('Cap');
  await menu('ASSEMBLE', 'Rigid Group');
  check(await title() === 'RIGID GROUP', 'Rigid Group opens its dialog');
  await S.click([40.5, 0.5, 1]);
  await S.click([4, 5, 3]);
  await wait(300);
  check(await ev(() => window.jdcad.command.comps.items.map((i) => i.compName).join(' · ')) === 'Cap:1 · Block:1', `the box lists the components (${await ev(() => window.jdcad.command.comps.items.map((i) => i.compName).join(' · '))})`);
  await pressOK('Rigid Group');
  check((await lastFeat())?.name === 'RigidGroup1', 'RigidGroup1 in the timeline');
  await ok('set_parameter', { name: slider, expression: '2 in' });
  await settle();
  const cap1 = await bbox('Cap');
  near(cap1.min[0] - cap0.min[0], 2 - 0, 1e-4, 'the slider moved the Block 2 in and the Cap with it');

  // ---------------------------------------------------------------- contact sets: the Block stops at the Wall
  await menu('ASSEMBLE', 'New Contact Set');
  check(await title() === 'NEW CONTACT SET', 'New Contact Set opens its dialog');
  b = await bbox('Block');
  await S.click([(b.min[0] + b.max[0]) / 2, 5, 3]);
  await S.click([14.5, 8, 5]);
  await wait(300);
  check(await ev(() => window.jdcad.command.members.items.length) === 2, 'the Block and the Wall');
  check(/off/.test(await ev(() => window.jdcad.command.note.textContent)), 'the dialog says contact sets are off');
  await pressOK('New Contact Set');
  await menu('ASSEMBLE', 'Enable Contact Sets');
  await settle();
  check(await ev(() => window.jdcad.doc.data.contactOn === true), 'Enable Contact Sets turns them on');
  await S.run('joint.drive');
  await page.waitForFunction(() => window.jdcad.command?.id === 'joint.drive', null, { timeout: 10000 }).catch(() => {});
  await choose('joint', await ev((n) => window.jdcad.doc.features.find((f) => f.name === n).id, slider));
  await typeVal('v0', '20');
  await page.click('.cmd-dialog .btn.primary');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 60000 }).catch(() => {});
  await settle();
  near(await param(slider), 9, 0.02, 'driven to 20 in, the Block stops where it touches the Wall (9 in)');
  b = await bbox('Block');
  near(b.max[0], 14, 0.02, 'its face on the Wall\'s');
  await ev(() => window.jdcad.undo()); await settle();
  near(await param(slider), 2, 1e-6, 'undo: back where it was (one step)');
  // (0.114.0) the slide's value set by its parameter stops at the Wall as well, and the answer says so
  const sp = await ok('set_parameter', { name: slider, expression: '20 in' }, 'set_parameter with contact sets on');
  await settle();
  near(await param(slider), 9, 0.02, 'set_parameter to 20 in: the Block stops where it touches the Wall');
  check(!!sp?.stopped_at_contact && /stopped at contact/.test(sp?.note || ''), `the answer says it stopped at contact (${sp?.note})`);
  await ev(() => window.jdcad.undo()); await settle();
  near(await param(slider), 2, 1e-6, 'undo: back where it was (one step)');
  await menu('ASSEMBLE', 'Disable Contact Sets');
  check(await ev(() => !window.jdcad.doc.data.contactOn), 'Disable Contact Sets turns them off');

  // ---------------------------------------------------------------- Motion Link: the Wheel's turn drives the slide
  await ok('add_feature', { command: 'joint', inputs: { o1: { body: 'Wheel', face: { normal: [0, 0, -1] } }, o2: { body: 'Base', face: { normal: [0, 0, 1] } }, oy: '3 in', type: 'revolute' } }, 'a revolute joint for the Wheel');
  const rev = (await lastFeat())?.name;
  await menu('ASSEMBLE', 'Motion Link');
  check(await title() === 'MOTION LINK', 'Motion Link opens its dialog');
  const jid = (n) => ev((n) => window.jdcad.doc.features.find((f) => f.name === n).id, n);
  await choose('j1', await jid(rev));
  await choose('j2', await jid(slider));
  await wait(300);
  const shownRows = await ev(() => [...document.querySelectorAll('.cmd-dialog .drow')].filter((r) => r.offsetParent !== null).map((r) => r.querySelector(':scope > label')?.textContent || '').filter(Boolean));
  check(shownRows.includes('Rotation') && shownRows.includes('Distance') && shownRows.includes('Offset') && shownRows.includes('Reverse'), `its rows: a rotation for the Wheel, a distance for the slide (${shownRows.join(', ')})`);
  await typeVal('a2L', '2');
  await wait(1200);
  await settle();
  near(await param(slider), 0, 1e-6, 'the preview puts the slide where the link says (the Wheel at 0: the offset)');
  await pressOK('Motion Link');
  check((await lastFeat())?.name === 'MotionLink1', 'MotionLink1 in the timeline');
  await ok('set_parameter', { name: rev, expression: '90 deg' });
  await settle();
  near(await param(slider), 0.5, 1e-6, 'a quarter turn of the Wheel slides the Block 1/2 in');
  await ev((n) => { window.jdcad.live.begin('Drag'); window.jdcad.live.set(n, 3); window.jdcad.live.end(); }, slider);
  await settle();
  near(await param(rev), 540, 1e-6, 'driving the slide to 3 in turns the Wheel one and a half turns');
  near(await param(slider), 3, 1e-6, 'and the slide is there');
  // (0.114.0) the driven slide's value set by its parameter drives the Wheel through the link (never ignored)
  const dl = await ok('set_parameter', { name: slider, expression: '1 in' }, 'set_parameter of the driven slide');
  await settle();
  near(await param(slider), 1, 1e-6, 'set_parameter of the slide to 1 in puts it there');
  near(await param(rev), 180, 1e-6, 'by turning the Wheel half a turn');
  check(dl?.driven_by === 'MotionLink1' && dl?.moved === rev && /follows/.test(dl?.note || ''), `the answer says MotionLink1 drives it (${dl?.note})`);
  await ok('set_parameter', { name: slider, expression: '3 in' });
  await settle();
  near(await param(rev), 540, 1e-6, 'back to 3 in (the Wheel at one and a half turns)');

  // ---------------------------------------------------------------- Constrain Components: Tangent lays the Pin on the Base
  await menu('ASSEMBLE', 'Constrain Components');
  check(await title() === 'CONSTRAIN COMPONENTS', 'Constrain Components opens its dialog');
  await ok('set_view', { view: 'iso' });
  await S.click([60.5, 0, 2]);          // the Pin's round side (it stands 4 in tall)
  await wait(400);
  check(await ev(() => window.jdcad.command.g1.items.length) === 1, 'the Pin\'s round face');
  if (await ev(() => window.jdcad.command.dlg.activeSel?.id) !== 'g2') await box('g2');
  await S.click([18, 2, 1]);
  await wait(1500);
  check(!(await msg()), `no complaint (${await msg()})`);
  await pressOK('Tangent');
  lf = await lastFeat();
  check(lf?.name === 'Tangent1' && lf.status === 'ok', `Tangent1 (${JSON.stringify(lf)})`);
  b = await bbox('Pin');
  near(b.min[2], 1, 1e-4, 'the Pin lies on the Base\'s top');
  near(b.max[2] - b.min[2], 1, 1e-4, 'on its side (one diameter tall)');

  // ---------------------------------------------------------------- Center by AI control: the Pin centred between the Wall's faces
  const pb = await bbox('Pin');
  const top = [(pb.min[0] + pb.max[0]) / 2, (pb.min[1] + pb.max[1]) / 2, pb.max[2]];
  const cen = await ok('add_feature', { command: 'constrain', inputs: { ctype: 'center', g1: [{ body: 'Pin', face: { near: top } }], g2: [{ body: 'Wall', face: { normal: [1, 0, 0] } }, { body: 'Wall', face: { normal: [-1, 0, 0] } }], offset: '0 in' } }, 'a Center constraint by AI control');
  check(cen?.feature?.name === 'Center1', `named by its type (${cen?.feature?.name})`);
  b = await bbox('Pin');
  near((b.min[0] + b.max[0]) / 2, 14.5, 1e-4, 'the Pin\'s axis on the Wall\'s middle');

  // ---------------------------------------------------------------- Interference: the Wall stands in the Base
  await menu('INSPECT', 'Interference');
  check(await title() === 'INTERFERENCE', 'Interference opens its dialog');
  await ok('set_view', { view: 'top' });
  await S.click([14.5, 9, 5]);
  await S.click([18, 9, 1]);
  await wait(300);
  await tick('coincident', false);
  await page.click('.cmd-dialog .btn.primary');
  await page.waitForFunction(() => !!document.querySelector('.crash-modal .cl-table tbody tr'), null, { timeout: 60000 }).catch(() => {});
  await wait(500);
  const rowsI = await ev(() => [...document.querySelectorAll('.crash-modal .cl-table tbody tr')].map((r) => r.textContent));
  check(rowsI.length === 1 && /Wall/.test(rowsI[0]) && /Base/.test(rowsI[0]) && /10\.00 in³/.test(rowsI[0]), `one interference, the Wall in the Base, 10 in³ (${rowsI.join(' | ')})`);
  check(await ev(() => window.jdcad.vp.groups.overlay.children.find((g) => g.name === 'interference')?.children.length === 1), 'its overlap solid is drawn in the canvas');
  await h.shot('flow129_interference');
  await page.click('.crash-modal .modal-foot .btn.primary');
  await wait(300);
  check(await ev(() => !window.jdcad.vp.groups.overlay.children.some((g) => g.name === 'interference')), 'Close takes the overlap solids away');

  // ---------------------------------------------------------------- a linked design: its file served in the page
  await ev(() => {
    const app = window.jdcad;
    const Doc = app.doc.constructor;
    const make = (w) => {
      const d = new Doc();
      d.data.name = 'Bracket';
      d.data.params.Width = { expr: `${w} in`, kind: 'length', owner: null, comment: 'bracket width', user: true };
      d.data.params.T = { expr: '1/2 in', kind: 'length', owner: 'b1', comment: '', user: false };
      const sk = { ents: { p1: { t: 'point', x: 0, y: 0 }, p2: { t: 'point', x: 2, y: 0 }, l1: { t: 'line', p1: 'p1', p2: 'p2' } }, cons: [], dims: [] };
      d.data.features.push({ id: 's1', type: 'sketch', name: 'Outline', plane: { kind: 'origin', name: 'XY' }, sk });
      d.data.features.push({ id: 'b1', type: 'primitive', name: 'Box1', shape: 'box', wParam: 'Width', lParam: 'T', hParam: 'T', p0: [0, 20], op: 'new' });
      d.data.marker = 2;
      d.bodyState('b1').name = 'Bracket plate';
      return d.serialize();
    };
    window.__files = { 'C:\\Users\\me\\Bracket.ac3d': make(3) };
    window.__make = make;
    app.xrefReader = async (p) => { if (!window.__files[p]) throw new Error('not found'); return { path: p, name: 'Bracket.ac3d', text: window.__files[p] }; };
    app.xrefPicker = async () => app.xrefReader('C:\\Users\\me\\Bracket.ac3d');
  });
  await menu('INSERT', 'Insert Linked Design');
  await page.waitForFunction(() => window.jdcad.command?.id === 'move', null, { timeout: 60000 }).catch(() => {});
  check(await ev(() => window.jdcad.command?.id) === 'move', 'inserted, Move/Copy opens on it');
  await page.keyboard.press('Escape');
  await settle();
  const xcomp = await ev(() => window.jdcad.components().find((c) => /^xref/.test(c.id))?.id);
  check(!!xcomp && await ev((c) => window.jdcad.compLabel(c), xcomp) === 'Bracket:1', 'a component named after the design');
  check(await ev((c) => window.jdcad.compMark114(window.jdcad.compById(c))?.icon, xcomp) === 'link', 'its browser row carries the link mark');
  near((await bbox('Bracket plate'))?.max[0] - (await bbox('Bracket plate'))?.min[0], 3, 1e-4, 'the bracket plate is 3 in wide, as in its design');
  // a cut into it is refused while linked
  const cut = await call('add_feature', { command: 'hole', inputs: {} });
  check(!cut.ok, 'nothing changes a linked body (the hole needs points: refused)');
  // the file changes: marked, then Get Latest
  await ev(() => { window.__files['C:\\Users\\me\\Bracket.ac3d'] = window.__make(4); });
  await ev(() => window.jdcad.checkLinksNow());
  await wait(500);
  check(await ev((c) => window.jdcad.compMark114(window.jdcad.compById(c))?.icon, xcomp) === 'warning', 'the change is marked on its row');
  await menu('INSERT', 'Get Latest');
  await wait(3000); await settle();
  b = await bbox('Bracket plate');
  near(b.max[0] - b.min[0], 4, 1e-4, 'Get Latest: the plate is 4 in wide now');
  check(await ev(() => window.jdcad.doc.history.undoStack.at(-1)?.label) === 'Get Latest', 'one undo step "Get Latest"');
  await ev((c) => window.jdcad.setSelection([{ kind: 'comp', comp: c, key: `comp:${c}` }]), xcomp);
  await menu('INSERT', 'Break Link');
  await settle();
  check(await ev((c) => !window.jdcad.compMark114(window.jdcad.compById(c)), xcomp), 'Break Link: no link mark');
  check(await ev(() => window.jdcad.doc.features.find((f) => f.type === 'xref').linked === false), 'the step is this design\'s own');

  // ---------------------------------------------------------------- Derive: a sketch and a parameter
  await page.click('.tb-tabs > *:has-text("UTILITIES")').catch(() => {});
  await wait(300);
  await menu('IMPORT', 'Derive');
  await page.waitForFunction(() => window.jdcad.command?.id === 'derive', null, { timeout: 60000 }).catch(() => {});
  check(await title() === 'DERIVE', `Derive opens its dialog (${await title()})`);
  const groupsD = await ev(() => [...document.querySelectorAll('.cmd-dialog .dgroup')].filter((g) => g.style.display !== 'none').map((g) => g.querySelector('.dgroup-head').textContent.trim()));
  check(JSON.stringify(groupsD) === JSON.stringify(['BODIES', 'SKETCHES', 'PARAMETERS']), `BODIES, SKETCHES, PARAMETERS (${groupsD.join(', ')})`);
  await ev(() => { const c = window.jdcad.command; c.boxes.bodies[0].box.value = false; c.boxes.sketches[0].box.value = true; c.boxes.params[0].box.value = true; });
  await page.click('.cmd-dialog .btn.primary');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 60000 }).catch(() => {});
  await settle();
  check(await ev(() => window.jdcad.doc.features.some((f) => f.type === 'derive') && window.jdcad.doc.features.some((f) => f.type === 'sketch' && f.derived)), 'a Derive step and its sketch');
  near(await param('Width'), 4, 1e-6, 'the parameter Width, 4 in as in that design');
  const dsk = await ev(() => { const f = window.jdcad.doc.features.find((x) => x.type === 'sketch' && x.derived); return f && { name: f.name, st: window.jdcad.regen.status.get(f.id)?.status, n: Object.values(f.sk.ents).filter((e) => e.t === 'line').length }; });
  check(dsk && dsk.st !== 'error' && dsk.n === 1, `the derived sketch builds, its line there (${JSON.stringify(dsk)})`);
  await page.click('.tb-tabs > *:has-text("SOLID")').catch(() => {});
  await ev(() => window.jdcad.undo()); await settle();
  check(await ev(() => !window.jdcad.doc.features.some((f) => f.type === 'derive') && !window.jdcad.doc.param('Width')), 'undo takes the Derive back as one step');

  // ---------------------------------------------------------------- AI control: the component tool's actions
  const ir = await ok('component', { action: 'interference', components: ['Wall', 'Base'] }, 'component interference');
  check(ir?.interferences?.length === 1 && Math.abs(ir.interferences[0].volume_in3 - 10) < 1e-4, `the tool finds the same (${JSON.stringify(ir?.interferences)})`);
  const cs = await ok('component', { action: 'contact_sets', enabled: true }, 'component contact_sets');
  check(cs?.contact_sets === 'on' && cs.sets.length === 1, 'contact sets on by the tool');
  const ld = await ok('component', { action: 'linked_designs' });
  check(ld?.linked_designs?.length === 1 && ld.linked_designs[0].linked === false, 'linked_designs lists the inserted design (its link broken)');
  const rg = await ok('add_feature', { command: 'rigidgroup', inputs: { comps: ['Wall', 'Pin'] } }, 'add_feature rigidgroup');
  check(rg?.feature?.name === 'RigidGroup2', 'RigidGroup2 by AI control');

  // ---------------------------------------------------------------- edit, suppress
  await ok('edit_feature', { feature: 'Tangent1', inputs: { offset: '1/4 in' } }, 'edit Tangent1\'s offset');
  const pinZ = (await bbox('Pin')).min[2];
  check(Math.abs(pinZ - 1.25) < 1e-4, `the Pin lifts 1/4 in off the Base (${pinZ})`);
  await ok('suppress_features', { features: ['MotionLink1'], suppressed: true });
  near(await param(slider), 2, 1e-6, 'MotionLink1 suppressed: the slide is back on its own value');
  await ok('suppress_features', { features: ['MotionLink1'], suppressed: false });
  near(await param(slider), 3, 1e-6, 'and linked again');
  for (const [name, want] of [['RigidGroup1', 'EDIT RIGID GROUP'], ['MotionLink1', 'EDIT MOTION LINK'], ['JointOrigin1', 'EDIT JOINT ORIGIN'], ['ContactSet1', 'EDIT NEW CONTACT SET'], ['Linked1', 'EDIT LINKED DESIGN']]) {
    await ev((n) => window.jdcad.editFeature(window.jdcad.doc.features.find((f) => f.name === n).id), name);
    await page.waitForFunction(() => !!window.jdcad.command?.dlg, null, { timeout: 30000 }).catch(() => {});
    check(await title() === want, `double-click ${name}: ${want} (${await title()})`);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 30000 }).catch(() => {});
    await settle();
  }

  // ---------------------------------------------------------------- saved and opened again
  const counts = await ev(() => ({ feats: window.jdcad.doc.features.length, bodies: window.jdcad.vp.bodies.size }));
  await ev(async () => { const app = window.jdcad; const t = app.doc.serialize(); window.__saved = t; await app.openDocument({ text: t, name: 'Fixture.ac3d', path: null }); });
  await page.waitForFunction(() => window.jdcad.doc.name === 'Fixture', null, { timeout: 60000 }).catch(() => {});
  await wait(1500); await settle();
  const after = await ev(() => ({ feats: window.jdcad.doc.features.length, bodies: window.jdcad.vp.bodies.size, bad: window.jdcad.doc.features.filter((f) => window.jdcad.regen.status.get(f.id)?.status === 'error').map((f) => f.name) }));
  check(after.feats === counts.feats && after.bodies === counts.bodies && !after.bad.length, `opened again: the same steps and bodies, none failing (${JSON.stringify(after)} vs ${JSON.stringify(counts)})`);
  near(await param(slider), 3, 1e-6, 'the linked slide is where it was');
  check(await ev(() => window.jdcad.doc.data.contactOn === true), 'contact sets still on');

  const errs = h.logs.filter((l) => !/Electron Security Warning|favicon|DevTools/.test(l));
  check(!errs.length, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `flow threw: ${e.stack || e}`);
} finally {
  await h.close();
}
