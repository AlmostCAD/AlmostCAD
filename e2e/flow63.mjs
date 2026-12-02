// Moving faces with Move/Copy (#86): a 6 x 4 x 1 plate with a 1" hole; Move/Copy, Move Object = Faces (Create Copy
// not offered), the hole's wall picked, Translate 2" along X: the hole moves (same volume, the plate closed where it
// was); the timeline's Move edits back to Faces; the end of the plate pulled out 1" along its normal; a flat face turned:
// the dialog says it cannot yet; Translate's Direction = Pick Direction along the Y axis; undo; no console errors.
import { launch } from './harness.mjs';
import { steps } from './steps.mjs';

const h = await launch();
const { page, check, near } = h;
const S = steps(page);
const bodyIds = () => page.evaluate(() => [...window.jdcad.vp.bodies.keys()]);
const vol = (id) => page.evaluate(async (id) => { const a = window.jdcad; return (await a.kernel.call('massProps', { index: a.doc.marker - 1, bodyId: id })).volume; }, id);
/** A face of a body by where its middle is (the shown mesh), optionally by which way it faces (nz, or nx). */
const faceNear = (bodyId, p, test = null) => page.evaluate(([bodyId, p, test]) => {
  const b = window.jdcad.vp.bodies.get(bodyId); const d = b.data; let best = null;
  for (let fi = 0; fi < d.faceRanges.length / 2; fi++) {
    const s = d.faceRanges[fi * 2], c = d.faceRanges[fi * 2 + 1]; if (s < 0) continue;
    let cx = 0, cy = 0, cz = 0, n = 0, nx = 0, nz = 0;
    for (let k = s; k < s + c; k++) { const vi = d.indices[k]; cx += d.positions[vi * 3]; cy += d.positions[vi * 3 + 1]; cz += d.positions[vi * 3 + 2]; nx += d.normals[vi * 3]; nz += d.normals[vi * 3 + 2]; n++; }
    cx /= n; cy /= n; cz /= n; nx /= n; nz /= n;
    if (test === 'side' && Math.abs(nz) > 0.05) continue;
    if (test === '+x' && nx < 0.95) continue;
    const dd = Math.hypot(cx - p[0], cy - p[1], cz - p[2]);
    if (!best || dd < best.d) best = { i: fi, d: dd, c: [cx, cy, cz] };
  }
  return best;
}, [bodyId, p, test]);
const msg = () => page.evaluate(() => document.querySelector('.cmd-dialog .msg')?.textContent || '');
const rows = () => page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .drow')].filter((r) => r.style.display !== 'none').map((r) => r.querySelector(':scope > label')?.textContent || ''));
const settle = () => page.waitForFunction(() => { const a = window.jdcad; return a.doc.features.every((f) => a.regen.status.get(f.id)?.status); }, null, { timeout: 30000 }).catch(() => {});

try {
  // the plate with its hole: a rectangle and a circle in one sketch, extruded 1"
  await S.run('sketch.create'); await page.waitForTimeout(250);
  await S.click([4, 3, 0]); await page.waitForTimeout(700);
  await page.evaluate(() => {
    const ed = window.jdcad.sketch, sk = ed.sk;
    ed.begin('plate');
    const P = (x, y) => { const id = `p${++sk.seq}`; sk.ents[id] = { t: 'point', x, y }; return id; };
    const L = (a, b) => { const id = `l${++sk.seq}`; sk.ents[id] = { t: 'line', p1: a, p2: b, cons: false }; return id; };
    const a = P(0, 0), b = P(6, 0), c = P(6, 4), d = P(0, 4);
    L(a, b); L(b, c); L(c, d); L(d, a);
    const cc = P(2, 2); sk.ents[`c${++sk.seq}`] = { t: 'circle', c: cc, r: 0.5, cons: false };
    ed.solve();
  });
  await S.run('sketch.finish'); await page.waitForTimeout(700);
  await S.run('extrude'); await page.waitForTimeout(300);
  await S.click([5, 3, 0]); await page.waitForTimeout(400);
  await S.setField('Distance', '1');
  await S.ok(); await settle();
  const [plate] = await bodyIds();
  const v0 = await vol(plate);
  near(v0, 24 - Math.PI * 0.25, 1e-6, 'a 6 x 4 x 1 plate with a 1" hole');

  // ── Move Object = Faces: the hole's wall ──
  await S.run('move'); await page.waitForSelector('.cmd-dialog');
  await S.setSelect('Move Object', 'faces');
  const r1 = await rows();
  check(r1.includes('Faces') && !r1.includes('Bodies') && !r1.includes('Create Copy'), `Faces: the Faces box, no Create Copy (${r1.join(', ')})`);
  const wall = await faceNear(plate, [2, 2.5, 0.5], 'side');
  check(!!wall && wall.d < 0.6, `the hole's wall found (${wall?.c})`);
  await page.evaluate(([bodyId, i]) => window.jdcad.command.dlg.pickItem({ kind: 'face', bodyId, i, p: [2, 2.5, 0.5] }), [plate, wall.i]);
  await page.click('.cmd-dialog .drow:has(label[title="Move Type"]) button[title="Translate"]');
  await page.waitForTimeout(200);
  await S.setField('X Distance', '2');
  await page.waitForTimeout(1500);
  await S.ok(); await settle();
  const feats = await page.evaluate(() => window.jdcad.doc.features.map((f) => `${f.type}:${window.jdcad.regen.status.get(f.id)?.status}`));
  check(feats.at(-1) === 'move:ok', `the Move is in the timeline, ok (${feats.join(', ')})`);
  near(await vol(plate), v0, 1e-6, 'the same volume: the hole moved, not filled');
  const moved = await faceNear(plate, [4, 2.5, 0.5], 'side');
  const old = await faceNear(plate, [2, 2.5, 0.5], 'side');
  check(moved && moved.d < 0.6, `the hole's wall at x = 4 (${moved?.c})`);
  check(!old || old.d > 1, `nothing left at x = 2 (${old?.c})`);
  await h.shot('flow63_hole_moved');

  // ── the Move edits back to Faces ──
  await page.evaluate(() => { const a = window.jdcad; a.editFeature(a.doc.features.at(-1).id); });
  await page.waitForSelector('.cmd-dialog');
  const ed = await page.evaluate(() => ({ obj: document.querySelector('.cmd-dialog .drow:has(label[title="Move Object"]) select')?.value, faces: document.querySelector('.cmd-dialog .drow:has(label[title="Faces"]) .si-text')?.textContent }));
  check(ed.obj === 'faces' && /1 selected/.test(ed.faces || ''), `Edit: Move Object = Faces, the wall still picked (${JSON.stringify(ed)})`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);

  // ── the plate's end pulled out along its normal ──
  await S.run('move'); await page.waitForSelector('.cmd-dialog');
  await S.setSelect('Move Object', 'faces');
  const end = await faceNear(plate, [6, 2, 0.5], '+x');
  await page.evaluate(([bodyId, i]) => window.jdcad.command.dlg.pickItem({ kind: 'face', bodyId, i, p: [6, 2, 0.5] }), [plate, end.i]);
  await page.click('.cmd-dialog .drow:has(label[title="Move Type"]) button[title="Translate"]');
  await S.setField('X Distance', '1');
  await page.waitForTimeout(1200);
  await S.ok(); await settle();
  near(await vol(plate), v0 + 4, 1e-6, 'the end pulled out 1": 4 cubic inches more');

  // ── a flat face turned: not yet, and said so ──
  await S.run('move'); await page.waitForSelector('.cmd-dialog');
  await S.setSelect('Move Object', 'faces');
  const end2 = await faceNear(plate, [7, 2, 0.5], '+x');
  await page.evaluate(([bodyId, i]) => window.jdcad.command.dlg.pickItem({ kind: 'face', bodyId, i, p: [7, 2, 0.5] }), [plate, end2.i]);
  await S.setField('Z Angle', '10');
  await page.waitForTimeout(1500);
  const m2 = await msg();
  check(/Turning this face is not possible yet/.test(m2), `turning a flat face: said it cannot yet (${m2})`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);

  // ── Translate's Direction: Pick Direction along the Y axis moves the whole plate 1" along Y ──
  const yBefore = await page.evaluate(async (id) => { const a = window.jdcad; return (await a.kernel.call('massProps', { index: a.doc.marker - 1, bodyId: id })).bbox.min[1]; }, plate);
  await page.evaluate((id) => window.jdcad.setSelection([{ kind: 'body', bodyId: id }]), plate);
  await S.run('move'); await page.waitForSelector('.cmd-dialog');
  await page.click('.cmd-dialog .drow:has(label[title="Move Type"]) button[title="Translate"]');
  await S.setSelect('Direction', 'pick');
  const r3 = await rows();
  check(r3.includes('Direction') && r3.includes('Along') && r3.includes('Distance') && !r3.includes('X Distance'), `Pick Direction: Along and one Distance (${r3.join(', ')})`);
  await page.evaluate(() => window.jdcad.command.dirAxis.set([{ kind: 'axis', ref: { kind: 'origin', name: 'Y' }, key: 'axis:origin:Y' }]));
  await S.setField('Distance', '1');
  await page.waitForTimeout(1000);
  await S.ok(); await settle();
  const yAfter = await page.evaluate(async (id) => { const a = window.jdcad; return (await a.kernel.call('massProps', { index: a.doc.marker - 1, bodyId: id })).bbox.min[1]; }, plate);
  near(yAfter - yBefore, 1, 1e-6, 'Pick Direction: 1" along Y');
  await page.evaluate(() => window.jdcad.undo()); await settle();

  // ── undo ──
  await page.evaluate(() => window.jdcad.undo()); await settle();
  near(await vol(plate), v0, 1e-6, 'undo: the pull undone');

  check(h.logs.filter((l) => !/Turning this face/.test(l)).length === 0, `no console errors${h.logs.length ? `: ${h.logs.slice(0, 3).join(' / ')}` : ''}`);
} catch (err) {
  check(false, `flow63 crashed: ${err.message}`);
}
await h.close();
