// 0.118.0 round 2 (B8x, modeling), through the real AI tools and the GUI, on a made-up 12 x 6 x 1/2 base plate with
// two 5/8 heavy hex structural bolts and nuts:
//   1. component paste_new of a nut moved 10 in: one more body, the new nut 10 in over; every bolt stays one whole body
//      (the pasted Hole step cut every bolt standing in its holes in two: head and shank); one undo takes it back;
//   2. an argument a tool does not take is refused with what it takes and the key it most likely meant (edit_sketch
//      add_geometry: nothing added), for any tool (component componant);
//   3. a hole at points "all" drills a point added to its sketch later (re-read at each rebuild) and lists only the plate
//      as changed; the Hole dialog shows All Sketch Points on, right under Sketch Points; turned off by hand the holes
//      stay where they are and a later point gets none; turned on by hand with one point picked, every point is picked;
//   4. component new with two bodies makes ONE component holding both; from_bodies with two makes two, and says so;
//   5. a linked copy's body keeps its part's name: get_body by that name is refused naming each id, get_body by id
//      answers, get_state shows the id beside the shared name; in a list of bodies (appearance bodies) the name is
//      both bodies, and the answer says how many it matched.
import { launch } from './harness.mjs';

const h = await launch({ width: 1600, height: 960 });
const { page, check, near } = h;
const wait = (ms) => page.waitForTimeout(ms);
const close = (a, b, tol) => Number.isFinite(a) && Math.abs(a - b) <= tol;
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
// calls made wrong on purpose (test/argcheck.test.mjs reads every call made through call / ok)
const wrongCall = call;
const bodyId = async (name) => (await bodies()).find((b) => b.name === name)?.id;
const sketchId = (name) => page.evaluate((n) => window.jdcad.doc.features.find((f) => f.type === 'sketch' && f.name === n)?.id, name);
const ok = async (m, p, label = m) => { const r = await call(m, p); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const bodies = () => page.evaluate(() => { const a = window.jdcad; return (a.bodyList || []).filter((b) => a.vp.bodies.has(b.id)).map((b) => ({ id: b.id, name: a.doc.bodyState(b.id).name, comp: b.comp || null })); });
const volumeOf = (id) => page.evaluate(async (b) => { const a = window.jdcad; return (await a.kernel.call('massProps', { index: a.doc.marker - 1, bodyId: b })).volume; }, id);
const bboxOf = (id) => page.evaluate(async (b) => { const a = window.jdcad; return (await a.kernel.call('massProps', { index: a.doc.marker - 1, bodyId: b })).bbox; }, id);
const holesOf = (name) => page.evaluate((n) => { const a = window.jdcad; const f = a.doc.features.find((x) => x.name === n); return (a.regen.status.get(f.id)?.result?.holes || []).map((x) => x.p.map((v) => Math.round(v * 1000) / 1000)); }, name);
const stepOf = (name) => page.evaluate((n) => JSON.parse(JSON.stringify(window.jdcad.doc.features.find((x) => x.name === n))), name);
const undoN = () => page.evaluate(() => window.jdcad.doc.history.undoStack.length);
const dlgRow = (label) => page.locator('.cmd-dialog .drow', { has: page.locator(':scope > label', { hasText: new RegExp(`^${label}$`) }) }).first();
const okDlg = async () => { await page.click('.cmd-dialog .fpanel-foot .btn.primary'); await wait(800); await settle(); };

try {
  // ---------------------------------------------------------------- the plate, its holes, bolts and nuts
  const sk = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [0, 0], size: [12, 6] }, { type: 'point', id: 'h1', at: [2, 3] }, { type: 'point', id: 'h2', at: [10, 3] }] }, 'a 12 x 6 plate sketch with two hole points');
  const ex = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk.sketch }, d1: '1/2 in', op: 'new' } }, 'the 1/2 plate');
  const plate = await bodyId(ex.bodies_created[0]);
  await ok('add_feature', { command: 'hole', inputs: { points: { sketch: sk.sketch, points: ['h1', 'h2'] }, dia: '11/16 in', extent: 'all' } }, 'two 11/16 holes');
  for (const x of [2, 10]) await ok('add_feature', { command: 'part.insert', inputs: { part: '5/8-11 x 1-1/2 a325 structural bolt', at: { body: plate, edge: { near: [x + 11 / 32, 3, 0.5] } }, nut: 'heavy' } }, `a structural bolt and heavy nut at x ${x}`);
  let bs = await bodies();
  const hw = bs.filter((b) => b.id !== plate);
  check(hw.length === 4, `two bolts and two nuts (${hw.map((b) => b.name).join(', ')})`);
  const fb = await ok('component', { action: 'from_bodies', bodies: hw.map((b) => b.id) }, 'each bolt and nut its own component');
  check(fb?.made?.length === 4 && /own/.test(fb?.note || ''), `from_bodies of several: one each, and it says so (${fb?.note})`);
  const boltIds = hw.filter((b) => /Bolt/.test(b.name)).map((b) => b.id);
  const boltV = await volumeOf(boltIds[0]);
  const nutC = fb.made.find((c) => /Nut/.test(c) && !/\(2\)/.test(c));
  const nut0 = hw.find((b) => /Nut/.test(b.name) && !/\(2\)/.test(b.name));
  const nutBox = await bboxOf(nut0.id);

  // ---------------------------------------------------------------- 1. Paste New of a nut
  bs = await bodies();
  const n0 = bs.length, u0 = await undoN();
  const pn = await ok('component', { action: 'paste_new', component: nutC, move: [0, 10, 0] }, 'paste_new of a nut, moved 10 in');
  bs = await bodies();
  check(bs.length === n0 + 1, `one more body, the nut (${n0} -> ${bs.length})`);
  const newNut = bs.find((b) => !hw.some((x) => x.id === b.id) && b.id !== plate);
  const nb = newNut ? await bboxOf(newNut.id) : null;
  check(nb && close(nb.min[1], nutBox.min[1] + 10, 1e-4) && close(nb.min[0], nutBox.min[0], 1e-4) && close(nb.min[2], nutBox.min[2], 1e-4), `the new nut sits 10 in over in Y (${nb?.min?.map((v) => v.toFixed(3))})`);
  check(/\(1\):1$/.test(pn?.pasted?.[0] || ''), `the pasted component is "<nut> (1):1" (${pn?.pasted})`);
  for (const id of boltIds) {
    check(bs.filter((b) => b.id === id || b.id.startsWith(`${id}~`)).length === 1, `bolt ${id} is still one body`);
    near(await volumeOf(id), boltV, 1e-6, `bolt ${id} is whole (volume)`);
  }
  const names = bs.map((b) => b.name);
  check(new Set(names).size === names.length, `no two bodies share a name (${names.join(' | ')})`);
  const pastedHole = (await page.evaluate(() => window.jdcad.doc.features.filter((f) => f.type === 'hole').map((f) => ({ name: f.name, targets: f.targets || null }))))[1];
  check(pastedHole?.targets?.length === 1, `the pasted Hole is held to the pasted plate (${JSON.stringify(pastedHole)})`);
  check(await undoN() === u0 + 2, 'the paste and its move: two undo steps');
  await ok('undo', { steps: 2 });
  check((await bodies()).length === n0, 'undo twice: as it was');

  // ---------------------------------------------------------------- 2. an unknown argument
  const sk1 = await sketchId(sk.sketch);
  const ents0 = await page.evaluate((id) => Object.keys(window.jdcad.doc.feature(id).sk.ents).length, sk1);
  const bad = await wrongCall('edit_sketch', { sketch: sk.sketch, add_geometry: [{ type: 'point', id: 'h9', at: [6, 1] }] });
  check(!bad.ok && /unknown argument "add_geometry" \(did you mean "geometry"\?\)/.test(bad.error) && /edit_sketch takes: .*geometry/.test(bad.error), `edit_sketch add_geometry is refused, naming geometry (${bad.error?.slice(0, 160)})`);
  check(await page.evaluate((id) => Object.keys(window.jdcad.doc.feature(id).sk.ents).length, sk1) === ents0, 'and nothing was added to the sketch');
  const bad2 = await wrongCall('component', { action: 'rename', componant: nutC, name: 'X' });
  check(!bad2.ok && /"componant" \(did you mean "component"\?\)/.test(bad2.error), `any tool: component componant is refused (${bad2.error?.slice(0, 120)})`);

  // ---------------------------------------------------------------- 3. hole points "all"
  // a separate made-up part: a 10 x 4 x 1/4 deck on a C4x5.4 channel along its far edge (clear of the holes)
  const sk2 = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'd', corner: [0, 20], size: [10, 4] }, { type: 'point', id: 'a', at: [2, 21] }, { type: 'point', id: 'b', at: [5, 21] }] }, 'a deck sketch with two points');
  const ex2 = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk2.sketch }, d1: '1/4 in', op: 'new' } }, 'the 1/4 deck');
  await ok('rename', { body: ex2.bodies_created[0], name: 'Deck' });
  const deck = await bodyId('Deck');
  const sk2id = await sketchId(sk2.sketch);
  await ok('add_feature', { command: 'fr.insert', inputs: { section: 'C4x5.4', startX: '0 in', startY: '23.5 in', startZ: '-4 in', direction: '+X', length: '10 in' } }, 'a C4x5.4 under the far edge');
  const hAll = await ok('add_feature', { command: 'hole', inputs: { points: { sketch: sk2.sketch, points: 'all' }, dia: '13/16 in', extent: 'all' }, name: 'DeckHoles' }, 'holes at "all" the deck sketch\'s points');
  check(JSON.stringify((await stepOf('DeckHoles')).points) === JSON.stringify([{ kind: 'sketchPoint', sketch: sk2id, all: true }]), `the step keeps "all" (${JSON.stringify((await stepOf('DeckHoles')).points)})`);
  check((await holesOf('DeckHoles')).length === 2, 'two holes');
  check(JSON.stringify(hAll?.bodies_modified || []) === '["Deck"]', `only the deck changed (${hAll?.bodies_modified})`);
  const v2 = await volumeOf(deck);
  await ok('edit_sketch', { sketch: sk2.sketch, geometry: [{ type: 'point', id: 'c', at: [8, 21] }] }, 'a third point added to the sketch');
  const h3 = await holesOf('DeckHoles');
  check(h3.length === 3 && h3.some((p) => close(p[0], 8, 1e-6) && close(p[1], 21, 1e-6)), `the third point got its hole at the next rebuild (${JSON.stringify(h3)})`);
  near(await volumeOf(deck), v2 - Math.PI * (13 / 32) ** 2 * 0.25, 1e-4, 'the deck lost one more 13/16 hole');
  const ed = await ok('edit_feature', { feature: 'DeckHoles', inputs: { dia: '7/8 in' } }, 'the holes made 7/8');
  check(JSON.stringify(ed?.bodies_modified || []) === '["Deck"]', `the edit lists only the deck as changed (${ed?.bodies_modified})`);
  check((await stepOf('DeckHoles')).points[0]?.all === true, 'and still keeps "all"');

  // the GUI: All Sketch Points shows on, right under Sketch Points
  await page.evaluate(() => { const a = window.jdcad; a.editFeature(a.doc.features.find((x) => x.name === 'DeckHoles').id); });
  await page.waitForSelector('.cmd-dialog', { timeout: 15000 });
  await wait(500);
  const rows = await page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .drow')].filter((r) => r.offsetParent).map((r) => r.querySelector(':scope > label')?.textContent?.trim()).filter(Boolean));
  const iP = rows.indexOf('Sketch Points');
  check(iP >= 0 && rows[iP + 1] === 'All Sketch Points', `All Sketch Points is the row right under Sketch Points (${rows.slice(0, 5).join(' | ')})`);
  const box = dlgRow('All Sketch Points').locator('input[type=checkbox]');
  check(await box.isChecked(), 'and it is on');
  check(/3 selected/.test(await dlgRow('Sketch Points').innerText()), `the three points are picked (${await dlgRow('Sketch Points').innerText()})`);
  await box.click(); await wait(300);
  await okDlg();
  const st = await stepOf('DeckHoles');
  check(st.points.length === 3 && st.points.every((p) => p.id && !p.all), `turned off by hand: the three points one by one (${JSON.stringify(st.points)})`);
  await ok('edit_sketch', { sketch: sk2.sketch, geometry: [{ type: 'point', id: 'e', at: [9, 22] }] }, 'a fourth point');
  check((await holesOf('DeckHoles')).length === 3, 'no hole for it now');
  // turned on by hand in a new Hole with one point picked: every point of that sketch
  await page.evaluate(() => window.jdcad.runCommand('hole'));
  await page.waitForSelector('.cmd-dialog', { timeout: 15000 });
  await wait(400);
  await dlgRow('All Sketch Points').locator('input[type=checkbox]').click(); await wait(200);
  await page.evaluate((sid) => { const c = window.jdcad.command; const id = Object.entries(window.jdcad.doc.feature(sid).sk.ents).find(([, e]) => e.t === 'point' && Math.abs(e.x - 2) < 1e-6 && Math.abs(e.y - 21) < 1e-6)[0]; c.pts.add({ kind: 'sketchPoint', sketch: sid, id, key: `${sid}:${id}` }); }, sk2id);
  await wait(400);
  check(/4 selected/.test(await dlgRow('Sketch Points').innerText()), `one point picked with All Sketch Points on picks all four (${await dlgRow('Sketch Points').innerText()})`);
  await page.evaluate(() => { const c = window.jdcad.command; c.ext.value = 'all'; c.changed('extent'); });
  await okDlg();
  const gui = await page.evaluate(() => { const a = window.jdcad; const f = a.doc.features.filter((x) => x.type === 'hole').at(-1); return { points: f.points, n: a.regen.status.get(f.id)?.result?.holes?.length }; });
  check(gui.points.length === 1 && gui.points[0].all === true && gui.n === 4, `kept as all, four holes (${JSON.stringify(gui)})`);
  await ok('undo', { steps: 1 });
  // the AI's points named one by one turn it off
  await ok('edit_feature', { feature: 'DeckHoles', inputs: { points: { sketch: sk2.sketch, points: 'all' } } }, 'DeckHoles back to all');
  check((await holesOf('DeckHoles')).length === 4, 'all four points drilled');
  await ok('edit_feature', { feature: 'DeckHoles', inputs: { points: { sketch: sk2.sketch, points: ['a', 'b'] } } }, 'DeckHoles at two points named');
  check((await stepOf('DeckHoles')).points.every((p) => !p.all) && (await holesOf('DeckHoles')).length === 2, 'points named: one by one, two holes');

  // ---------------------------------------------------------------- 4. one component of two bodies
  const sk3 = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'l', corner: [0, 40], size: [3, 2] }, { type: 'rectangle', id: 'r', corner: [5, 40], size: [3, 2] }] });
  const ex3 = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk3.sketch, region: 'all' }, d1: '3/8 in', op: 'new' } }, 'two lugs');
  const lugs = [];
  for (const n of ex3.bodies_created) lugs.push(await bodyId(n));
  check(lugs.length === 2, 'two bodies');
  const nc = await ok('component', { action: 'new', bodies: lugs, name: 'Lugs' }, 'component new with both');
  const where = await page.evaluate((ids) => ids.map((id) => window.jdcad.compLabel(window.jdcad.compOfBody(id))), lugs);
  check(nc?.made === 'Lugs:1' && where.every((w) => w === 'Lugs:1'), `one component, Lugs:1, holding both (${nc?.made}; ${where.join(', ')})`);
  check((await page.evaluate(() => window.jdcad.doc.features.at(-1).type)) === 'component', 'made by a New Component step, as the GUI makes it');

  // ---------------------------------------------------------------- 5. a linked copy's body name
  await ok('component', { action: 'paste', component: nutC, move: [0, -8, 0] }, 'a linked copy of a nut');
  const nutName = nut0.name;
  const amb = await call('get_body', { body: nutName });
  const both = (await bodies()).filter((b) => b.name === nutName).map((b) => b.id);
  check(both.length === 2, `the copy's body keeps the part's name (${both.join(', ')})`);
  check(!amb.ok && both.every((id) => amb.error.includes(id)) && /give the one you mean as "<component>\/<body>" or by its id/.test(amb.error), `get_body by the shared name is refused with both ids (${amb.error?.slice(0, 200)})`);
  const copyComp = await page.evaluate((id) => window.jdcad.compLabel(window.jdcad.compOfBody(id)), both[1]);
  check(amb.error?.includes(`"${copyComp}/${nutName}"`), `the refusal names each as "<component>/<body>" (${copyComp}/${nutName})`);
  const gp = await ok('get_body', { body: `${copyComp}/${nutName}` }, 'get_body by "<component>/<body>"');
  check(gp?.id === both[1], `the path finds the copy's body (${gp?.id})`);
  const gb = await ok('get_body', { body: both[1] }, 'get_body by id');
  check(gb?.id === both[1] && /:2$/.test(gb?.component || ''), `it answers for that body, in the copy (${gb?.component})`);
  const rows5 = (await ok('get_state')).bodies.filter((b) => b.name === nutName);
  check(rows5.length === 2 && rows5.every((r) => both.includes(r.id)), 'get_state shows each id beside the shared name');
  check((await ok('get_state')).bodies.find((b) => b.name === 'Deck')?.id === undefined, 'a name of its own needs no id');
  // in a list of bodies the shared name is every body that has it (as the GUI acts on the part), and the answer says so
  const ap = await ok('appearance', { action: 'set', appearance: 'Steel - Satin', bodies: [nutName] }, 'appearance on the shared name, in a list');
  check(ap?.name_matched?.[0]?.bodies === 2 && /all 2 were used/.test(ap?.name_matched?.[0]?.note || ''), `it says both bodies were used (${JSON.stringify(ap?.name_matched)})`);
  const looks = await page.evaluate((ids) => ids.map((id) => window.jdcad.appearanceOfBody(id)?.id), both);
  check(looks[0] && looks[0] === looks[1], `both bodies got it (${looks.join(', ')})`);
  const one = await ok('appearance', { action: 'set', appearance: 'Steel - Satin', bodies: ['Deck'] }, 'appearance on a name of its own');
  check(one && one.name_matched === undefined, 'a name of one body: nothing to say');

  // (the software GL's own performance notes are not the app's)
  const errs = h.logs.filter((l) => !/GL Driver Message/.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' / ')}` : ''}`);
} catch (e) {
  check(false, `flow149 crashed: ${e.stack || e}`);
}
await h.close();
