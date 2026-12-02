// Steel frames: a 48 x 36 HSS stand — mitered top frame (Insert Frame corners), four legs butted under the rails
// (Trim to Member), shortened for the plates, base plates with holes, a gusset, the cut list window + CSV, an edit
// of the top frame to butt corners, and the printable cut list sheet.
import fs from 'node:fs';
import { launch } from './harness.mjs';
import { steps } from './steps.mjs';
import { groupCutList, cutListHTML } from '../src/frames/cutlist.js';

const h = await launch();
const { page } = h;
const S = steps(page);
fs.mkdirSync('scratch/shots', { recursive: true });
const st = () => page.evaluate(() => { const a = window.jdcad; return { mode: a.mode, feats: a.doc.features.map((f) => `${f.type}:${a.regen.status.get(f.id)?.status || '?'}${a.regen.status.get(f.id)?.message ? `(${a.regen.status.get(f.id).message})` : ''}`), bodies: a.vp.bodies.size }; });
const cut = () => page.evaluate(() => (window.jdcad.cutList || []).map((r) => `${r.name}|${r.label}|${r.length.toFixed(4)}|${r.angle0}/${r.angle1}|${r.weight.toFixed(2)}`));
const settle = async (ms = 900) => {
  await page.waitForTimeout(ms);
  await page.waitForFunction(() => !window.jdcad.regen.running && !window.jdcad.command, null, { timeout: 60000 }).catch(() => {});
  await page.evaluate(() => window.jdcad.refreshCutList());
};
const preselectPlane = (ref) => page.evaluate((ref) => window.jdcad.setSelection([{ kind: 'plane', ref, key: `plane:${ref.kind}:${ref.name || ref.id}` }]), ref);
/** Add fixed lines to the open sketch: [[u0, v0], [u1, v1]] in sketch coordinates. Returns line ids. */
const addLines = (lines) => page.evaluate((lines) => {
  const ed = window.jdcad.sketch; const sk = ed.sk; ed.begin('lines');
  const P = (x, y) => { sk.seq = (sk.seq || 0) + 1; const id = `p${sk.seq}`; sk.ents[id] = { t: 'point', x, y, fixed: true }; return id; };
  const ids = [];
  for (const [a, b] of lines) { const pa = P(...a), pb = P(...b); sk.seq += 1; const id = `l${sk.seq}`; sk.ents[id] = { t: 'line', p1: pa, p2: pb, cons: false }; ids.push(id); }
  ed.solve();
  return { sketch: ed.feature.id, ids };
}, lines);
const pick = (item) => page.evaluate((it) => window.jdcad.command.dlg.pickItem(it), item);
const activate = (id) => page.evaluate((id) => window.jdcad.command.dlg.inputs.get(id).activate(), id);
const lastFeature = () => page.evaluate(() => window.jdcad.doc.features[window.jdcad.doc.features.length - 1].id);
const fit = () => page.evaluate(() => window.jdcad.vp.fitAll());
let ok = true;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) ok = false; };

try {
  await page.evaluate(() => window.jdcad.setTab('steel'));
  await page.waitForTimeout(300);
  await h.shot('f6_tab');

  // ---- top frame sketch: 48 x 36 rectangle on XY (rectangle tool + dimensions)
  await preselectPlane({ kind: 'origin', name: 'XY' });
  await S.run('sketch.create'); await page.waitForTimeout(700);
  await S.run('sk.rect'); await S.click([0, 0, 0]); await S.click([5, 3, 0]); await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const ed = window.jdcad.sketch; const sk = ed.sk;
    const lines = Object.entries(sk.ents).filter(([, e]) => e.t === 'line');
    const hl = lines.find(([k]) => sk.cons.some((c) => c.t === 'horizontal' && c.a === k));
    const vl = lines.find(([k]) => sk.cons.some((c) => c.t === 'vertical' && c.a === k));
    ed.begin('dims');
    sk.dims.push({ id: 'dW', t: 'distance', a: hl[0], param: window.jdcad.doc.newParam('48 in', 'length', ed.feature.id) }, { id: 'dH', t: 'distance', a: vl[0], param: window.jdcad.doc.newParam('36 in', 'length', ed.feature.id) });
    ed.solve();
  });
  await S.run('sketch.finish'); await page.waitForTimeout(700);
  await S.iso(); await fit(); await page.waitForTimeout(300);

  // ---- Insert Frame on the four lines (real clicks on the lines), HSS 3x3x3/16, mitered corners
  await S.run('fr.insert'); await page.waitForTimeout(400);
  for (const p of [[24, 0, 0], [48, 18, 0], [24, 36, 0], [0, 18, 0]]) await S.click(p);
  await page.waitForFunction(() => window.jdcad.vp.groups.preview.children.length >= 4 && !window.jdcad._previewBusy, null, { timeout: 20000 }).catch(() => console.log('preview did not show 4 members'));
  await page.waitForTimeout(300);
  const desc = await page.textContent('.cmd-dialog .selinp .si-text');
  check(/4 members/.test(desc), `path selection shows "${desc}"`);
  await h.shot('f6_insert_dialog');
  await S.ok(); await settle();
  const topId = await lastFeature();
  console.log('top frame', JSON.stringify(await st()));
  let rows = await cut();
  console.log(rows.join('\n'));
  check(rows.length === 4 && rows.filter((r) => r.includes('|51.0000|45/45')).length === 2 && rows.filter((r) => r.includes('|39.0000|45/45')).length === 2, 'top frame: 2 x 51" and 2 x 39" long point, 45° both ends');
  await h.shot('f6_top_frame');

  // ---- legs: front pair on XZ, back pair on a plane offset 36" (XZ normal is -Y, so -36 moves to y = 36)
  await preselectPlane({ kind: 'origin', name: 'XZ' });
  await S.run('sketch.create'); await page.waitForTimeout(700);
  const front = await addLines([[[0, 0], [0, -30]], [[48, 0], [48, -30]]]);
  await S.run('sketch.finish'); await page.waitForTimeout(600);
  await S.run('plane.offset'); await page.waitForTimeout(300);
  await pick({ kind: 'plane', ref: { kind: 'origin', name: 'XZ' }, key: 'plane:origin:XZ' });
  await S.setField('Distance', '-36 in');
  await S.ok();
  const cplane = await lastFeature();
  await preselectPlane({ kind: 'cplane', id: cplane });
  await S.run('sketch.create'); await page.waitForTimeout(700);
  const back = await addLines([[[0, 0], [0, -30]], [[48, 0], [48, -30]]]);
  await S.run('sketch.finish'); await page.waitForTimeout(600);
  await S.iso(); await fit();
  await S.run('fr.insert'); await page.waitForTimeout(400);
  for (const s of [front, back]) for (const id of s.ids) await pick({ kind: 'sketchCurve', sketch: s.sketch, id, t: 'line', key: `${s.sketch}:${id}` });
  await page.waitForTimeout(1000);
  await S.ok(); await settle();
  const legsId = await lastFeature();
  const legs = [1, 2, 3, 4].map((k) => `${legsId}_m${k}`);
  const rails = [1, 2, 3, 4].map((k) => `${topId}_m${k}`);
  console.log('legs', JSON.stringify(await st()));

  // ---- Trim to Member: front legs under the front rail, back legs under the back rail
  for (const [members, target] of [[[legs[0], legs[1]], rails[0]], [[legs[2], legs[3]], rails[2]]]) {
    await S.run('fr.trimTo'); await page.waitForTimeout(300);
    for (const b of members) await pick({ kind: 'body', bodyId: b });
    await activate('target');
    await pick({ kind: 'body', bodyId: target });
    await page.waitForTimeout(800);
    await S.ok(); await settle(600);
  }
  rows = await cut();
  check(rows.filter((r) => r.includes('|28.5000|0/0')).length === 4, 'legs trimmed to the rail bottoms: 4 x 28 1/2" square');

  // ---- shorten the legs at the floor for the 1/2" plates (pick near the bottom end)
  await S.run('fr.length'); await page.waitForTimeout(300);
  for (const b of legs) await pick({ kind: 'body', bodyId: b, p: [0, 0, -29] });
  await S.setField('Distance', '-1/2 in');
  await S.ok(); await settle(600);
  rows = await cut();
  check(rows.filter((r) => r.includes('|28.0000|0/0')).length === 4, 'legs shortened 1/2" at the floor: 4 x 28"');

  // ---- base plates (6 x 6 x 1/2, 4 holes 9/16 at 1" edge) under each leg
  const legXY = [[0, 0], [48, 0], [0, 36], [48, 36]];
  for (let k = 0; k < 4; k++) {
    await S.run('fr.plate'); await page.waitForTimeout(300);
    await pick({ kind: 'body', bodyId: legs[k], p: [legXY[k][0], legXY[k][1], -29] });
    await S.setField('Width', '6 in'); await S.setField('Length', '6 in');
    await S.setField('Hole Diameter', '9/16 in'); await S.setField('Edge Distance', '1 in');
    await S.ok(); await settle(500);
  }
  // ---- gusset between the front-left leg and the front rail
  await S.run('fr.gusset'); await page.waitForTimeout(300);
  await pick({ kind: 'body', bodyId: legs[0] }); await pick({ kind: 'body', bodyId: rails[0] });
  await S.setField('Leg 1', '4 in'); await S.setField('Leg 2', '4 in');
  await S.ok(); await settle();
  console.log('stand', JSON.stringify(await st()));
  rows = await cut();
  console.log(rows.join('\n'));
  check(rows.filter((r) => r.includes('PL 1/2 x 6 x 6')).length === 4, 'four 1/2 x 6 x 6 base plates');
  check(rows.some((r) => /gusset/.test(r)), 'gusset in the cut list');
  const plateIds = await page.evaluate(() => window.jdcad.cutList.filter((r) => r.kind === 'plate' && !/gusset/.test(r.label)).map((r) => r.bodyId));
  const bb = await page.evaluate(async (ids) => { const a = window.jdcad; return Promise.all(ids.map(async (id) => (await a.kernel.call('massProps', { index: a.doc.marker - 1, bodyId: id })).bbox)); }, [legs[0], plateIds[0]]);
  check(Math.abs(bb[0].min[2] + 29.5) < 1e-6 && Math.abs(bb[0].max[2] + 1.5) < 1e-6, `front-left leg spans z ${bb[0].min[2].toFixed(3)}..${bb[0].max[2].toFixed(3)} (rail bottom to the plate)`);
  check(Math.abs(bb[1].min[2] + 30) < 1e-6 && Math.abs(bb[1].max[2] + 29.5) < 1e-6, `base plate spans z ${bb[1].min[2].toFixed(3)}..${bb[1].max[2].toFixed(3)}`);
  await S.iso(); await fit(); await page.waitForTimeout(400);
  await h.shot('f6_stand');

  // ---- browser cut list folder
  const folder = await page.textContent('#browser');
  check(/Cut List \(13\)/.test(folder), 'browser shows "Cut List (13)"');

  // ---- cut list window, select an item, CSV export
  await S.run('fr.cutlist'); await page.waitForTimeout(700);
  const nRows = await page.$$eval('.cutlist .cl-table:not(.cl-stock) tbody tr', (r) => r.length);
  check(nRows === 5, `cut list window groups 13 pieces into ${nRows} items`);
  await page.click('.cutlist .cl-table:not(.cl-stock) tbody tr:nth-child(1)'); await page.waitForTimeout(400);
  const selN = await page.evaluate(() => window.jdcad.selection.length);
  check(selN === 2, `clicking item 1 selects its ${selN} bodies`);
  await h.shot('f6_cutlist');
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.click('.cutlist-modal .modal-foot button:text("Export CSV…")')]);
  const csvPath = 'scratch/shots/f6_cutlist.csv';
  await dl.saveAs(csvPath);
  const csv = fs.readFileSync(csvPath, 'utf8');
  console.log(csv);
  check(/HSS3x3x3\/16|HSS3X3X3\/16/i.test(csv) && /Stock/.test(csv), 'CSV has the members and the stock plan');
  // printable sheet: the same HTML host.printPdf gets, rendered in its own page
  const liveRows = await page.evaluate(() => window.jdcad.cutList);
  const sheet = cutListHTML(groupCutList(liveRows), { docName: 'CRAH stand (e2e)', stick: 240, kerf: 0.125 });
  const pp = await h.browser.contexts()[0].newPage();
  await pp.setViewportSize({ width: 1100, height: 850 });
  await pp.setContent(sheet); await pp.waitForTimeout(300);
  await pp.screenshot({ path: 'scratch/shots/f6_print.png' });
  await pp.close();
  await page.click('.cutlist-modal .modal-foot button:text("Close")'); await page.waitForTimeout(300);

  // ---- edit the top frame: butt corners, long members run through
  await page.evaluate((id) => window.jdcad.editFeature(id), topId); await page.waitForTimeout(800);
  await S.setSelect('Corners', 'butt-long');
  await S.ok(); await settle(1200);
  rows = await cut();
  check(rows.filter((r) => r.includes('|51.0000|0/0')).length === 2 && rows.filter((r) => r.includes('|33.0000|0/0')).length === 2, 'edited to butt corners: 2 x 51" + 2 x 33" square');
  console.log('after edit', JSON.stringify(await st()));
  await S.iso(); await fit(); await page.waitForTimeout(300);
  await h.shot('f6_stand_butt');
  // close-up of a corner from above
  await page.evaluate(() => { const app = window.jdcad; const T = app.vp.nav.target.constructor; app.vp.nav.setView(new T(0.6, -1, 0.8), new T(0, 0, 1), { face: false }); app.vp.nav.fitSphere(new T(0, 0, -3), 9); });
  await page.waitForTimeout(400);
  await h.shot('f6_corner');
} catch (e) {
  ok = false;
  console.error('FLOW ERROR', e);
  await h.shot('f6_error').catch(() => {});
} finally {
  console.log(h.logs.filter((l) => !/DevTools|favicon/.test(l)).join('\n'));
  console.log(ok ? 'FLOW6 OK' : 'FLOW6 FAILED');
  if (!ok) process.exitCode = 1; // a thrown flow fails the run (it printed FAILED with exit 0 before)
  await h.close();
}
