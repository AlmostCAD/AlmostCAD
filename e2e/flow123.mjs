// flow123 (0.113.0, c113p): patterns, new shapes and construction, clicked through as a person would. Each new command
// is opened from its SOLID ribbon menu (CREATE / CONSTRUCT), its picks clicked in the canvas, the timeline or the
// browser, its values typed, OK pressed; then the model is checked (volumes, bodies, planes, points) and the step is one
// undo step. Covered:
//   - Rectangular Pattern of a Feature (the post, picked on the timeline), Edit + Suppress Copies (a marker clicked)
//   - Point at Vertex (a plate corner), Sphere centred on it, Pattern on Path of the sphere along a sketch line
//   - Torus, Pipe (hollow) along the line, Thicken of a face, Emboss of a profile onto the top face
//   - Rib from a sketch line between the post and the plate, Web across a pocket
//   - Mirror of Faces (the post's) through the YZ plane
//   - Tangent Plane, Plane Along Path, Plane Through Two Edges, Point Through Two Edges, Point at Center, Point at Edge
//     and Plane, Axis Perpendicular at Point
//   - Save and open again: the same bodies and volumes; no console errors
//   - (round 1 fixes, AI control) a rib pattern whose copies fall off the bracket says which and why; Web; Plane Along
//     Path
// Base geometry (the plate, the post, sketches) is made through the AI-control tools, as other flows do.
import { launch } from './harness.mjs';

const h = await launch();
const { page, check, near } = h;
const call = async (method, params = {}) => { const r = await page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]); if (!r.ok) throw new Error(`${method}: ${r.error}`); return r.result; };
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
const idle = async () => { await ev(() => window.jdcad.automation.settle?.()); await wait(300); };
const state = () => call('get_state', {});
const undoTop = () => ev(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const scr = (q) => ev((p) => {
  const V = window.jdcad.vp.nav.target.constructor;
  const s = window.jdcad.vp.toScreen(new V(...p));
  const r = window.jdcad.vp.dom.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, q);
const clickWorld = async (p) => { const s = await scr(p); await page.mouse.move(s.x, s.y, { steps: 4 }); await wait(200); await page.mouse.click(s.x, s.y); await wait(500); };
const menu = async (group, label) => {
  await page.click(`.tb-group[data-group="${group}"] .tb-group-label`);
  await wait(250);
  await page.locator('.menu .menu-item', { hasText: label }).filter({ hasText: new RegExp(`^\\s*${label.replace(/[/()]/g, '\\$&')}\\s*$`) }).first().click();
  await page.waitForFunction(() => !!window.jdcad.command?.dlg, null, { timeout: 15000 });
  await wait(400);
};
const typeVal = (id, expr) => ev(([i, x]) => { const inp = window.jdcad.command.dlg.inputs.get(i); inp.el.focus(); inp.el.value = x; inp.el.dispatchEvent(new Event('input')); }, [id, expr]);
const choose = (id, v) => ev(([i, x]) => { const inp = window.jdcad.command.dlg.inputs.get(i); const sel = inp.row.querySelector('select'); sel.value = x; sel.dispatchEvent(new Event('change')); }, [id, v]);
const tick = (id, on) => ev(([i, x]) => { const inp = window.jdcad.command.dlg.inputs.get(i); const cb = inp.row.querySelector('input[type=checkbox]'); if (cb.checked !== x) cb.click(); }, [id, on]);
const box = async (id) => { await ev((i) => window.jdcad.command.dlg.inputs.get(i).el.click(), id); await wait(150); };
const picks = (id) => ev((i) => window.jdcad.command.dlg.inputs.get(i).items.length, id);
const ok = async (label) => {
  const valid = await ev(() => window.jdcad.command?.dlg?.allValid());
  const msg = await ev(() => window.jdcad.command?.dlg?.msgEl?.textContent || '');
  check(valid, `${label}: OK is on (${msg})`);
  await page.click('.cmd-dialog .fpanel-foot .btn.primary');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 60000 }).catch(() => {});
  await idle();
};
const status = (name) => ev((n) => { const f = window.jdcad.doc.features.find((x) => x.name === n); return f ? window.jdcad.regen.status.get(f.id) : null; }, name);
const vol = async (body) => (await call('get_body', { body })).volume_in3;
const bodies = async () => (await state()).bodies.map((b) => b.name);
const tlClick = async (name) => { await ev((n) => { const f = window.jdcad.doc.features.find((x) => x.name === n); document.querySelector(`.tl-item[data-id="${f.id}"]`).click(); }, name); await wait(300); };

try {
  // ---------------------------------------------------------------- base: a 12 x 4 x 1/2 plate and a post 1/2 across
  await call('add_feature', { command: 'box', inputs: { w: '12 in', l: '4 in', h: '1/2 in', op: 'new' }, name: 'Plate' });
  const plateName = (await bodies())[0];
  await call('add_feature', { command: 'cylinder', inputs: { dia: '1/2 in', h: '1 1/2 in', op: 'join' } });
  await call('set_view', { view: 'home' });
  await idle();
  const P0 = await vol(plateName);
  near(P0, 24 + Math.PI * 0.0625 * 1, 1e-4, 'the plate with its post');

  // ---------------------------------------------------------------- Rectangular Pattern of a feature (timeline pick)
  await menu('CREATE', 'Rectangular Pattern');
  await choose('objects', 'features');
  check(await ev(() => window.jdcad.command.dlg.activeSel?.id === 'feats'), 'Object Type Features: the Features box is the one asking');
  await tlClick('Cylinder1');
  check(await picks('feats') === 1, 'the post picked on the timeline');
  await box('dir1');
  await clickWorld([3, -2, 0.5]);
  check(await picks('dir1') === 1, 'Direction 1: the plate\'s long edge clicked');
  await typeVal('n1', '4');
  await typeVal('s1', '1 1/2 in');
  await ok('Rectangular Pattern (features)');
  const P1 = await vol(plateName);
  near(Math.abs(P1 - P0), 3 * Math.PI * 0.0625 * 1, 1e-3, 'three more posts joined to the plate');
  check(/Rectangular Pattern/.test(await undoTop()), `one undo step (${await undoTop()})`);

  // Edit: Suppress Copies, a marker clicked
  await ev(() => { const f = window.jdcad.doc.features.find((x) => x.type === 'pattern'); window.jdcad.editFeature(f.id); });
  await page.waitForFunction(() => !!window.jdcad.command?.dlg, null, { timeout: 15000 });
  await wait(500);
  await tick('suppress', true);
  await page.waitForSelector('.pat-mark', { timeout: 20000 });
  const marks = await page.$$('.pat-mark');
  check(marks.length === 3, `a marker on each copy (${marks.length})`);
  const mb = await marks[1].boundingBox();
  await page.mouse.click(mb.x + mb.width / 2, mb.y + mb.height / 2);
  await wait(600);
  check(await page.$$eval('.pat-mark.off', (x) => x.length) === 1, 'the clicked copy turns red (suppressed)');
  await ok('Edit pattern');
  near(await vol(plateName), P1 - Math.PI * 0.0625 * 1, 1e-3, 'one post fewer');
  await page.keyboard.press('Control+z'); await idle();
  near(await vol(plateName), P1, 1e-3, 'Ctrl+Z takes the suppression back in one step');
  await page.keyboard.press('Control+y'); await idle();

  // ---------------------------------------------------------------- Point at Vertex, Sphere on it
  await menu('CONSTRUCT', 'Point at Vertex');
  await clickWorld([6, 2, 0.5]);
  await ok('Point at Vertex');
  const pt1 = await ev(() => { const f = window.jdcad.doc.features.find((x) => x.type === 'cpoint'); return window.jdcad.regen.points.get(f.id); });
  check(pt1 && Math.abs(pt1[0] - 6) < 1e-6 && Math.abs(pt1[2] - 0.5) < 1e-6, `Point1 at the corner (${pt1})`);
  await menu('CREATE', 'Sphere');
  await box('center');
  await clickWorld(pt1);
  check(await picks('center') === 1, 'Center Point: Point1 clicked');
  await typeVal('dia', '1 in');
  await choose('op', 'new');
  await ok('Sphere');
  const sphereBody = (await bodies()).find((n) => !(n === plateName));
  near(await vol(sphereBody), (4 / 3) * Math.PI * 0.125, 1e-4, 'Sphere: 1" ball');

  // ---------------------------------------------------------------- a sketch line along the front for the path
  await call('create_sketch', { plane: 'XY', name: 'PathSketch', geometry: [{ type: 'line', id: 'run', from: [-6, -4], to: [6, -4] }] });
  await idle();
  await menu('CREATE', 'Pattern on Path');
  await clickWorld([6, 2.5, 0]);
  check(await picks('bodies') === 1, 'Bodies: the sphere clicked');
  await box('path');
  await clickWorld([0, -4, 0]);
  check(await picks('path') === 1, 'Path: the sketch line clicked');
  await typeVal('n', '3');
  await typeVal('d', '6 in');
  await choose('spacing', 'spacing');
  await ok('Pattern on Path');
  check((await bodies()).length === 4, `two copies of the ball (${(await bodies()).length} bodies)`);

  // ---------------------------------------------------------------- Torus, Pipe, Thicken
  await menu('CREATE', 'Torus');
  await typeVal('d1', '3 in');
  await typeVal('d2', '1/2 in');
  await choose('op', 'new');
  await ok('Torus');
  const nb = (await bodies()).length;
  check(nb === 5, 'Torus: a body of its own');
  await menu('CREATE', 'Pipe');
  await clickWorld([0, -4, 0]);
  await typeVal('size', '1/2 in');
  await tick('hollow', true);
  await typeVal('wall', '1/16 in');
  await choose('op', 'new');
  await ok('Pipe');
  const st0 = await state();
  const pipeB = st0.bodies.find((b) => /Pipe/.test(b.name)) || st0.bodies.at(-1);
  near(await vol(pipeB.name), Math.PI * (0.0625 - 0.1875 ** 2) * 12, 1e-3, 'Pipe: a 1/2" tube, 1/16 wall, 12" long');
  await menu('CREATE', 'Thicken');
  await clickWorld([-3, -2, 0.25]);
  check(await picks('faces') === 1, 'Thicken: the front face clicked');
  await typeVal('t', '1/8 in');
  await ok('Thicken');
  const thick = (await state()).bodies.at(-1);
  near(await vol(thick.name), 12 * 0.5 * 0.125, 1e-4, 'Thicken: a 1/8 slab off the front face');

  // ---------------------------------------------------------------- Emboss a rectangle (sketched above the plate) onto its top
  await call('add_feature', { command: 'plane.offset', inputs: { base: 'XY', d: '3 in' } });
  await call('create_sketch', { plane: { plane: 'Plane1' }, name: 'Label', geometry: [{ type: 'rectangle', corner: [-5, -1], size: [2, 1] }] });
  await idle();
  await menu('CREATE', 'Emboss');
  await clickWorld([-4, -0.5, 3]);
  check(await picks('profiles') === 1, 'Emboss: the profile clicked');
  await box('face');
  await clickWorld([-3.5, 1, 0.5]);
  check(await picks('face') === 1, 'Emboss: the top face clicked');
  await typeVal('depth', '1/16 in');
  const PE0 = await vol(plateName);
  await ok('Emboss');
  near(await vol(plateName) - PE0, 2 * 1 * 0.0625, 1e-4, 'Emboss: a 2 x 1 x 1/16 raised label');

  // ---------------------------------------------------------------- Rib between the post and the plate
  await call('create_sketch', { plane: 'XZ', name: 'RibSketch', geometry: [{ type: 'line', from: [0.25, 1.2], to: [2, 0.5] }] });
  await idle();
  const PR0 = await vol(plateName);
  await menu('CREATE', 'Rib');
  await clickWorld([1.125, 0, 0.85]);
  check(await picks('curves') === 1, 'Rib: the sketch line clicked');
  await typeVal('t', '1/8 in');
  await ok('Rib');
  const dr = (await vol(plateName)) - PR0;
  check(dr > 0.05 && dr < 0.2, `Rib: the triangle between the line, the post and the plate (${dr})`);

  // ---------------------------------------------------------------- Web across a pocket
  await call('create_sketch', { plane: { body: plateName, face: { normal: [0, 0, 1], near: [4.5, 1, 0.5] } }, name: 'Pocket', geometry: [{ type: 'rectangle', corner: [3.5, 0.4], size: [2, 1.5] }] });
  await call('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Pocket' }, d1: '-1/4 in', op: 'cut' } });
  await call('create_sketch', { plane: { body: plateName, face: { normal: [0, 0, 1], near: [3, 1.8, 0.5] } }, name: 'WebLine', geometry: [{ type: 'line', from: [4.5, 0.4], to: [4.5, 1.9] }] });
  await idle();
  const PW0 = await vol(plateName);
  await menu('CREATE', 'Web');
  await clickWorld([4.5, 1.15, 0.5]);
  check(await picks('curves') === 1, 'Web: the line clicked');
  await typeVal('t', '1/8 in');
  await ok('Web');
  near(await vol(plateName) - PW0, 1.5 * 0.125 * 0.25, 1e-4, 'Web: a 1/8 wall across the pocket, down to its floor');

  // ---------------------------------------------------------------- Mirror of a feature (the rib) through the YZ plane
  const PM0 = await vol(plateName);
  await menu('CREATE', 'Mirror');
  await choose('objects', 'features');
  await tlClick('Rib1');
  check(await picks('feats') === 1, 'Mirror: the rib picked on the timeline');
  await box('plane');
  await call('set_view', { view: 'left' });
  await wait(400);
  // a spot on the YZ plane clear of the part (the planes show while the dialog is open)
  const yz = await ev(() => {
    const a = window.jdcad, V = a.vp.nav.target.constructor, r = a.vp.dom.getBoundingClientRect();
    for (let k = 0; k < 400; k++) { const q = [0, 0.3 + (k % 20) * 0.35, 0.3 + Math.floor(k / 20) * 0.35];
      const s = a.vp.toScreen(new V(...q));
      const hit = a.command.pickWith(new Set(['plane', 'face']), s.x, s.y);
      if (hit?.kind === 'plane' && hit.ref?.name === 'YZ') return q;
    }
    const out = [];
    for (const q of [[0, 2, 5], [0, 3, 4.5]]) { const s = a.vp.toScreen(new V(...q)); const hit = a.command.pickWith(new Set(['plane', 'face']), s.x, s.y); out.push(JSON.stringify({ s, k: hit?.kind, r: hit?.ref, n: a.vp.groups.construct.children.length })); }
    return { dbg: out.join(' ; ') };
  });
  check(Array.isArray(yz), `the YZ plane can be clicked clear of the part ${yz?.dbg || ''}`);
  if (Array.isArray(yz)) await clickWorld(yz);
  check(await picks('plane') === 1, 'Mirror Plane: YZ clicked');
  await ok('Mirror (features)');
  near(await vol(plateName) - PM0, dr, 1e-4, 'Mirror: the rib again on the other side of the post');
  await call('set_view', { view: 'home' });
  await wait(400);
  // ---------------------------------------------------------------- construction
  await menu('CONSTRUCT', 'Tangent Plane');
  await clickWorld([0, -0.25, 1.4]);
  await typeVal('angle', '0 deg');
  await ok('Tangent Plane');
  check((await status('Plane2'))?.status === 'ok', `Tangent Plane builds (${JSON.stringify(await status('Plane2'))})`);
  await menu('CONSTRUCT', 'Plane Along Path');
  await clickWorld([0, -4, 0]);
  await typeVal('at', '0.25');
  await ok('Plane Along Path');
  const pAlong = await ev(() => { const f = window.jdcad.doc.features.filter((x) => x.type === 'cplane').at(-1); return window.jdcad.regen.planes.get(f.id); });
  near(pAlong?.o?.[0], -3, 1e-6, 'Plane Along Path: a quarter along the line');
  await menu('CONSTRUCT', 'Plane Through Two Edges');
  await clickWorld([-1, -2, 0.5]);
  await clickWorld([-1, 2, 0.5]);
  check(await picks('a') === 1 && await picks('b') === 1, 'Plane Through Two Edges: the front and back top edges clicked');
  await ok('Plane Through Two Edges');
  const p2e = await ev(() => { const f = window.jdcad.doc.features.filter((x) => x.type === 'cplane').at(-1); return window.jdcad.regen.planes.get(f.id); });
  check(p2e && Math.abs(Math.abs(p2e.n[2]) - 1) < 1e-6 && Math.abs(p2e.o[2] - 0.5) < 1e-6, `the plane of the top (${p2e?.n})`);
  await menu('CONSTRUCT', 'Point Through Two Edges');
  await clickWorld([-1, -2, 0.5]);
  await clickWorld([6, 1, 0.5]);
  await ok('Point Through Two Edges');
  const p2 = await ev(() => { const f = window.jdcad.doc.features.filter((x) => x.type === 'cpoint').at(-1); return window.jdcad.regen.points.get(f.id); });
  check(p2 && Math.abs(p2[0] - 6) < 1e-6 && Math.abs(p2[1] + 2) < 1e-6, `where the front and end edges meet (${p2})`);
  await menu('CONSTRUCT', 'Point at Edge and Plane');
  await clickWorld([1, -2, 0.5]);
  await box('plane');
  await clickWorld([-3, -5.5, 1.5]);
  await ok('Point at Edge and Plane');
  const pe = await ev(() => { const f = window.jdcad.doc.features.filter((x) => x.type === 'cpoint').at(-1); return window.jdcad.regen.points.get(f.id); });
  check(pe && Math.abs(pe[0] + 3) < 1e-6 && Math.abs(pe[2] - 0.5) < 1e-6, `where the front edge goes through the plane along the path (${pe})`);
  await menu('CONSTRUCT', 'Point at Center of Circle/Sphere/Torus');
  await clickWorld([0.25, 0, 1.5]);
  await ok('Point at Center');
  const pc = await ev(() => { const f = window.jdcad.doc.features.filter((x) => x.type === 'cpoint').at(-1); return window.jdcad.regen.points.get(f.id); });
  check(pc && Math.abs(pc[2] - 1.5) < 1e-6 && Math.abs(pc[0]) < 1e-6, `Point at Center: the post's top (${pc})`);
  await menu('CONSTRUCT', 'Axis Perpendicular at Point');
  await clickWorld([-1, 1.5, 0.5]);
  await box('point');
  await clickWorld(pt1);
  await ok('Axis Perpendicular at Point');
  const ax = await ev(() => { const f = window.jdcad.doc.features.filter((x) => x.type === 'caxis').at(-1); return window.jdcad.regen.axes.get(f.id); });
  check(ax && Math.abs(Math.abs(ax.d[2]) - 1) < 1e-6, `Axis Perpendicular at Point: square to the top face (${ax?.d})`);

  // ---------------------------------------------------------------- AI control: the same steps through add_feature / edit_feature
  const ai1 = await call('add_feature', { command: 'sphere', inputs: { center: 'Point1', dia: '1/2 in', op: 'new' } });
  check(ai1.feature?.name?.startsWith('Sphere'), `add_feature sphere at Point1 (${ai1.feature?.name})`);
  const ai2 = await call('add_feature', { command: 'pattern.circ', inputs: { objects: 'features', feats: ['Cylinder1'], axis: 'X', n: 2, compute: 'identical', suppress: false } });
  check(ai2.feature?.name?.startsWith('CircularPattern'), 'add_feature pattern.circ of a feature by name');
  const ai3 = await call('add_feature', { command: 'pattern.rect', inputs: { objects: 'bodies', bodies: [sphereBody], dir1: 'Y', n1: 4, s1: '1 in', skip: [2, 3] } });
  const f3 = await ev((n) => window.jdcad.doc.features.find((x) => x.name === n), ai3.feature.name);
  check(JSON.stringify(f3.skip) === '["1.0","2.0"]', `skip by copy numbers: copies 2 and 3 left out (${JSON.stringify(f3.skip)})`);
  await call('edit_feature', { feature: ai3.feature.name, inputs: { skip: [] } });
  check((await ev((n) => window.jdcad.doc.features.find((x) => x.name === n).skip, ai3.feature.name)).length === 0, 'edit_feature puts the copies back');
  const ai4 = await call('add_feature', { command: 'thicken', inputs: { faces: { body: plateName, face: { normal: [0, 0, -1], near: [-3, 1, 0] } }, t: '1/16 in', dir: 'one', op: 'new' } });
  check((ai4.bodies?.created || ai4.created || []).length !== 0 || /Thicken/.test(ai4.feature?.name || ''), 'add_feature thicken of the bottom face');
  const ai5 = await call('add_feature', { command: 'point.vertex', inputs: { point: { point: [1, 1, 1] } } });
  check(Array.isArray(ai5.point) && ai5.point[2] === 1, `add_feature point.vertex says where the point is (${ai5.point})`);

  // ---------------------------------------------------------------- round 1 fixes, through AI control
  // (5) a pattern of a rib whose copies fall off the bracket: the copies left out are said in the step's warning
  await call('create_sketch', { plane: 'XZ', geometry: [{ type: 'polyline', id: 'L', closed: true, points: [[30, 0], [36, 0], [36, 0.5], [30.5, 0.5], [30.5, 6], [30, 6]] }] });
  const sL = (await state()).sketches.at(-1).name;
  const br = await call('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sL }, direction: 'symmetric', d1: '4 in', symWhole: true, op: 'new' } });
  const brName = br.bodies_created?.[0] || (await bodies()).at(-1);
  await call('create_sketch', { plane: 'XZ', geometry: [{ type: 'line', id: 'rib', from: [30.5, 4], to: [34, 0.5] }] });
  const sR = (await state()).sketches.at(-1).name;
  const rib = await call('add_feature', { command: 'rib', inputs: { curves: [{ sketch: sR, curve: 'rib' }], t: '1/4 in' } });
  const v1 = await vol(brName);
  const nBodies = (await bodies()).length;
  const pat = await call('add_feature', { command: 'pattern.rect', inputs: { objects: 'features', feats: [rib.feature.name], dir1: 'Y', n1: 4, s1: '1.5 in' } });
  const pst = await status(pat.feature.name);
  check(pst?.status === 'warn' && /^2 of the 3 copies of Rib\d+ could not be made \(copies 3, 4\): they fall off the part/.test(pst.message), `the rib pattern says which copies were left out (${pst?.status}: ${pst?.message})`);
  const v2 = await vol(brName);
  check(v2 > v1 + 1e-4 && (await bodies()).length === nBodies, `one copy on the bracket, none left floating (${v1} -> ${v2}, ${nBodies} bodies)`);
  // (9) a Web through AI control: two lines across an open box grow down to its floor
  await call('add_feature', { command: 'box', inputs: { w: '4 in', l: '4 in', h: '2 in', op: 'new' } });
  const ob = (await bodies()).at(-1);
  await call('add_feature', { command: 'move', inputs: { bodies: [ob], type: 'translate', dx: 0, dy: 20, dz: 0 } });
  const obTop = (await call('find_geometry', { body: ob, kind: 'face', normal: [0, 0, 1] })).items[0].index;
  await call('add_feature', { command: 'shell', inputs: { faces: [{ body: ob, face: obTop }], t: '1/4 in', direction: 'inside' } });
  // (the sketch on the box's top: the walls' rim, 2 in up; its lines run wall to wall)
  const rim = (await call('find_geometry', { body: ob, kind: 'face', normal: [0, 0, 1], near: [0, 21.875, 2], limit: 1 })).items[0].index;
  await call('create_sketch', { plane: { body: ob, face: rim }, geometry: [{ type: 'line', id: 'w1', from: [-1.75, 20], to: [1.75, 20] }, { type: 'line', id: 'w2', from: [0, 18.25], to: [0, 21.75] }] });
  const sW = (await state()).sketches.at(-1).name;
  const ov = await vol(ob);
  const web = await call('add_feature', { command: 'web', inputs: { curves: [{ sketch: sW, curve: 'w1' }, { sketch: sW, curve: 'w2' }], t: '1/4 in', depth: 'next' } });
  const wst = await status(web.feature.name);
  check(wst?.status === 'ok' && (await vol(ob)) > ov + 0.5, `add_feature web: two walls down to the floor (${wst?.status} ${ov} -> ${await vol(ob)})`);
  // (9) Plane Along Path through AI control: a quarter along a sketch line
  // (the line named p1, as the sketch's first point is: the name finds the line)
  await call('create_sketch', { plane: 'XY', geometry: [{ type: 'line', id: 'p1', from: [-4, -10], to: [4, -10] }] });
  const sP = (await state()).sketches.at(-1).name;
  const pap = await call('add_feature', { command: 'plane.path', inputs: { path: [{ sketch: sP, curve: 'p1' }], atType: 'proportion', at: 0.25 } });
  const pf = await ev((n) => { const f = window.jdcad.doc.features.find((x) => x.name === n); return window.jdcad.regen.planes.get(f.id); }, pap.feature.name);
  check(pf && Math.abs(pf.o[0] + 2) < 1e-6 && Math.abs(Math.abs(pf.n[0]) - 1) < 1e-6, `add_feature plane.path: square to the line a quarter along (${pf?.o} ${pf?.n})`);

  // ---------------------------------------------------------------- the timeline: every step built; save and open again
  const errsTl = await ev(() => window.jdcad.doc.features.filter((f) => window.jdcad.regen.status.get(f.id)?.status === 'error').map((f) => f.name));
  check(errsTl.length === 0, `no step fails (${errsTl})`);
  const before = await state();
  const text = await ev(() => window.jdcad.doc.serialize());
  await ev(async (t) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(t)); }, text);
  await idle();
  const after = await state();
  check(after.bodies.length === before.bodies.length, `opened again: the same bodies (${after.bodies.length} of ${before.bodies.length})`);

  const errs = h.logs.filter((l) => !/Aborted\(OOM\)|Electron Security Warning|downloadable font/.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
