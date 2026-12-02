// Steel frames, the remaining end treatments through the UI: Trim/Extend to a body face (picked in the viewport),
// Notch (cope) a beam around a column, manual Miter of two members from different features, then undo/redo.
import { launch } from './harness.mjs';
import { steps } from './steps.mjs';

const h = await launch();
const { page } = h;
const S = steps(page);
let ok = true;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) ok = false; };
const settle = async (ms = 800) => {
  await page.waitForTimeout(ms);
  await page.waitForFunction(() => !window.jdcad.regen.running && !window.jdcad.command, null, { timeout: 60000 }).catch(() => {});
  await page.evaluate(() => window.jdcad.refreshCutList());
};
const pick = (item) => page.evaluate((it) => window.jdcad.command.dlg.pickItem(it), item);
const activate = (id) => page.evaluate((id) => window.jdcad.command.dlg.inputs.get(id).activate(), id);
const lastFeature = () => page.evaluate(() => window.jdcad.doc.features[window.jdcad.doc.features.length - 1].id);
const row = (bodyId) => page.evaluate((id) => window.jdcad.cutList.find((r) => r.bodyId === id), bodyId);
const vol = (bodyId) => page.evaluate(async (id) => { const a = window.jdcad; return (await a.kernel.call('massProps', { index: a.doc.marker - 1, bodyId: id })).volume; }, bodyId);
const sketchLines = async (plane, lines) => {
  await page.evaluate((ref) => window.jdcad.setSelection([{ kind: 'plane', ref, key: `plane:${ref.kind}:${ref.name}` }]), plane);
  await S.run('sketch.create'); await page.waitForTimeout(700);
  const r = await page.evaluate((lines) => {
    const ed = window.jdcad.sketch; const sk = ed.sk; ed.begin('lines');
    const P = (x, y) => { sk.seq = (sk.seq || 0) + 1; const id = `p${sk.seq}`; sk.ents[id] = { t: 'point', x, y, fixed: true }; return id; };
    const ids = [];
    for (const [a, b] of lines) { const pa = P(...a), pb = P(...b); sk.seq += 1; const id = `l${sk.seq}`; sk.ents[id] = { t: 'line', p1: pa, p2: pb, cons: false }; ids.push(id); }
    ed.solve();
    return { sketch: ed.feature.id, ids };
  }, lines);
  await S.run('sketch.finish'); await page.waitForTimeout(600);
  return r;
};
const insertFrame = async (sk, family, size, corners = 'none') => {
  await S.run('fr.insert'); await page.waitForTimeout(400);
  for (const id of sk.ids) await pick({ kind: 'sketchCurve', sketch: sk.sketch, id, t: 'line', key: `${sk.sketch}:${id}` });
  await page.selectOption('.section-picker select.inp:not(.sp-sizes)', family); await page.waitForTimeout(200);
  await page.selectOption('.section-picker select.sp-sizes', size); await page.waitForTimeout(300);
  await S.setSelect('Corners', corners);
  await S.ok(); await settle();
  return lastFeature();
};

try {
  await page.evaluate(() => window.jdcad.setTab('steel'));
  // ---- a 10 x 10 x 2 block, and an L 3x3x1/4 post above it to extend down onto the block's top face
  await S.box(10, 10, 2);
  const blockId = await page.evaluate(() => window.jdcad.bodyList[0].id);
  const post = await sketchLines({ kind: 'origin', name: 'XZ' }, [[[5, 6], [5, 20]]]);
  const postF = await insertFrame(post, 'L', 'L3X3X1/4');
  const postId = `${postF}_m1`;
  check(Math.abs((await row(postId)).length - 14) < 1e-6, 'post inserted 14" long');
  await S.iso(); await page.evaluate(() => window.jdcad.vp.fitAll()); await page.waitForTimeout(300);
  await S.run('fr.trimFace'); await page.waitForTimeout(300);
  await pick({ kind: 'body', bodyId: postId });
  await activate('face');
  await S.click([8, 8, 2]); // the block's top face, picked in the viewport
  await page.waitForTimeout(800);
  const faceSel = await page.evaluate(() => window.jdcad.command.dlg.inputs.get('face').items[0]?.kind);
  check(faceSel === 'face', `top face picked in the viewport (${faceSel})`);
  await S.ok(); await settle();
  const r = await row(postId);
  check(Math.abs(r.length - 18) < 1e-6 && r.angle0 === 0, `post extended down to the block face: ${r.length.toFixed(4)}"`);
  await h.shot('f7_trimface');

  // ---- column W8x31 and a beam W8x18 framing into it, then cope the beam around the column
  const col = await sketchLines({ kind: 'origin', name: 'XZ' }, [[[30, 0], [30, 30]]]);
  const colF = await insertFrame(col, 'W', 'W8X31');
  const beam = await sketchLines({ kind: 'origin', name: 'XZ' }, [[[30, 26], [60, 26]]]);
  const beamF = await insertFrame(beam, 'W', 'W8X18');
  const beamId = `${beamF}_m1`, colId = `${colF}_m1`;
  const v0 = await vol(beamId);
  await S.run('fr.notch'); await page.waitForTimeout(300);
  await pick({ kind: 'body', bodyId: beamId });
  await activate('tool');
  await pick({ kind: 'body', bodyId: colId });
  await S.setField('Clearance', '1/4 in');
  await S.ok(); await settle();
  const v1 = await vol(beamId);
  check(v1 < v0 - 5, `beam coped around the column: volume ${v0.toFixed(2)} -> ${v1.toFixed(2)} in³`);
  await page.evaluate(() => { const a = window.jdcad; const T = a.vp.nav.target.constructor; a.vp.nav.setView(new T(0.7, -1, 0.5), new T(0, 0, 1), { face: false }); a.vp.nav.fitSphere(new T(32, 0, 24), 12); });
  await page.waitForTimeout(400);
  await h.shot('f7_notch');

  // ---- two separate 2x2 tubes meeting at a corner, mitered with the Miter command
  const a = await sketchLines({ kind: 'origin', name: 'XY' }, [[[0, 30], [20, 30]]]);
  const aF = await insertFrame(a, 'HSSR', 'HSS2X2X1/8');
  const b = await sketchLines({ kind: 'origin', name: 'XY' }, [[[20, 30], [20, 45]]]);
  const bF = await insertFrame(b, 'HSSR', 'HSS2X2X1/8');
  await S.run('fr.miter'); await page.waitForTimeout(300);
  await pick({ kind: 'body', bodyId: `${aF}_m1` }); await pick({ kind: 'body', bodyId: `${bF}_m1` });
  await S.ok(); await settle();
  const ra = await row(`${aF}_m1`), rb = await row(`${bF}_m1`);
  check(Math.abs(ra.length - 21) < 1e-6 && Math.abs(rb.length - 16) < 1e-6 && ra.angle1 === 45 && rb.angle0 === 45, `manual miter: ${ra.length}" / ${rb.length}" at 45°`);
  // undo / redo the miter
  await page.evaluate(() => window.jdcad.undo()); await settle(1200);
  check(Math.abs((await row(`${aF}_m1`)).length - 20) < 1e-6, 'undo restores the square end (20")');
  await page.evaluate(() => window.jdcad.redo()); await settle(1200);
  check(Math.abs((await row(`${aF}_m1`)).length - 21) < 1e-6, 'redo re-applies the miter (21")');
  const feats = await page.evaluate(() => window.jdcad.doc.features.map((f) => `${f.type}:${window.jdcad.regen.status.get(f.id)?.status}`));
  console.log(feats.join(' '));
  check(feats.every((f) => /:ok$/.test(f)), 'every feature regenerates ok');
} catch (e) {
  ok = false;
  console.error('FLOW ERROR', e);
  await h.shot('f7_error').catch(() => {});
} finally {
  console.log(h.logs.filter((l) => !/DevTools|favicon/.test(l)).join('\n'));
  console.log(ok ? 'FLOW7 OK' : 'FLOW7 FAILED');
  if (!ok) process.exitCode = 1; // a thrown flow fails the run (it printed FAILED with exit 0 before)
  await h.close();
}
