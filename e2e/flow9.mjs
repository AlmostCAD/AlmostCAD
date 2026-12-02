// Shop drawings: a duct run -> New Drawing from Design (front / top / side / iso + parts list on ANSI B), dimensions
// that follow the design (length, diameter, angle), section and detail views, auto balloons, text and leader notes,
// title block, sheets (new + divider), drag / undo without regeneration, the design edit flowing into the drawing,
// and DXF export of the sheet.
import fs from 'node:fs';
import { launch } from './harness.mjs';
import { steps } from './steps.mjs';

const h = await launch({ width: 1700, height: 1000 });
const { page } = h;
const S = steps(page);
fs.mkdirSync('scratch/shots', { recursive: true });
let ok = true;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) ok = false; };
const settle = async (ms = 900) => {
  await page.waitForTimeout(ms);
  await page.waitForFunction(() => !window.jdcad.regen.running && !window.jdcad.command, null, { timeout: 60000 }).catch(() => {});
};
const idle = async (ms = 400) => {
  await page.waitForTimeout(ms);
  await page.waitForFunction(() => !window.jdcad.drawingWs._refreshing, null, { timeout: 60000 }).catch(() => {});
};
const lastFeature = () => page.evaluate(() => window.jdcad.doc.features[window.jdcad.doc.features.length - 1].id);
const W = () => page.evaluate(() => { const w = window.jdcad.drawingWs; return { views: w.sheet.views.map((v) => ({ id: v.id, type: v.type, label: v.label, at: v.at })), dims: w.sheet.dims.length, notes: w.sheet.notes.length, balloons: w.sheet.balloons.length, tables: w.sheet.tables.length, sheets: w.drawing.sheets.length, sheet: w.sheetIdx }; });
const viewId = async (label) => (await W()).views.find((v) => v.label === label)?.id;
const client = (q) => page.evaluate((q) => window.jdcad.drawingWs.toClient(q), q);
const clickPaper = async (q, opts = {}) => {
  const c = await client(q);
  await page.mouse.move(c.x - 6, c.y - 4); await page.waitForTimeout(40);
  await page.mouse.move(c.x, c.y); await page.waitForTimeout(80);
  await page.mouse.click(c.x, c.y, opts);
  await page.waitForTimeout(150);
};
const movePaper = async (q) => { const c = await client(q); await page.mouse.move(c.x, c.y); await page.waitForTimeout(250); };
/** Associative snap points (paper) of a view, optionally of one body. */
const snaps = (view, body = null) => page.evaluate(([view, body]) => window.jdcad.drawingWs.snaps.pts
  .filter((s) => s.view === view && s.body && (!body || s.body === body)).map((s) => ({ q: s.q, p: s.p, code: s.code, body: s.body })), [view, body]);
const circles = (view) => page.evaluate((view) => window.jdcad.drawingWs.snaps.circles.filter((c) => c.view === view).map((c) => ({ q: c.q, rq: c.rq, r: c.r, body: c.body })), view);
const svgText = () => page.evaluate(() => window.jdcad.drawingWs.paperEl.innerHTML);
const dimTexts = () => page.evaluate(() => [...window.jdcad.drawingWs.paperEl.querySelectorAll('g[data-kind="dim"] .dimtext')].map((g) => g.getAttribute('data-text')));

try {
  // ------------------------------------------------------------ the design: a duct run ending in round duct
  await page.evaluate(() => window.jdcad.setTab('duct'));
  await S.run('duct.straight'); await page.waitForTimeout(500); await S.ok(); await settle();
  const s1 = await lastFeature();
  await S.run('duct.radiusElbow'); await page.waitForTimeout(600); await S.ok(); await settle();
  await S.run('duct.straight'); await page.waitForTimeout(500); await S.setField('Length', '36 in'); await S.ok(); await settle();
  await S.run('duct.transition'); await page.waitForTimeout(500); await S.setField('Width B', '14 in'); await S.setField('Depth B', '8 in'); await S.ok(); await settle();
  await S.run('duct.sqToRound'); await page.waitForTimeout(500); await S.setField('Round Dia', '10 in'); await S.ok(); await settle();
  await S.run('duct.roundStraight'); await page.waitForTimeout(500); await S.setField('Length', '36 in'); await S.ok(); await settle();
  const nb = await page.evaluate(() => window.jdcad.vp.bodies.size);
  check(nb === 6, `six fittings in the run (${nb})`);

  // ------------------------------------------------------------ New Drawing from Design
  await S.run('drawing.new'); await page.waitForTimeout(400);
  await page.fill('.modal .drow:has(label:text-is("Project")) input', 'JOB 2075');
  await page.fill('.modal .drow:has(label:text-is("Title")) input', 'Supply Run SR-1');
  await h.shot('f9_new_dialog');
  await page.click('.modal .btn.primary');
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.sheet?.views.length >= 4, null, { timeout: 60000 });
  await idle(1500);
  await h.shot('f9_sheet');
  let w = await W();
  check(w.views.map((v) => v.label).join(',') === 'FRONT VIEW,TOP VIEW,SIDE VIEW,ISO VIEW', `standard views placed (${w.views.map((v) => v.label)})`);
  check(w.tables === 1, 'parts list on the sheet');
  const svg0 = await svgText();
  check(svg0.includes('JOB 2075 SUPPLY RUN SR-1'), 'heading = PROJECT + TITLE in caps');
  check(/>B</.test(svg0) && />1\/1</.test(svg0), 'title block: size B, sheet 1/1 (Drawn left blank)');
  check(/Square to Round/.test(svg0) && /Round Duct/.test(svg0), 'parts list names the fittings');
  // views do not overlap each other or the parts list / title block
  const rects = await page.evaluate(() => {
    const w = window.jdcad.drawingWs;
    const out = w.sheet.views.map((v) => ({ id: v.label, r: w.viewRect(v) }));
    for (const g of w.paperEl.querySelectorAll('g[data-kind="table"], g[data-kind="titleblock"]')) { const b = g.getBBox(); out.push({ id: g.getAttribute('data-kind'), r: [b.x, b.y, b.x + b.width, b.y + b.height] }); }
    return out;
  });
  let overlap = null;
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i].r, b = rects[j].r;
    if (rects[i].id === 'titleblock' && rects[j].id === 'table') continue;
    if (a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]) overlap = `${rects[i].id} / ${rects[j].id}`;
  }
  check(!overlap, `nothing overlaps on the sheet${overlap ? ` (${overlap})` : ''}`);

  // ------------------------------------------------------------ dimension the first straight's length in the top view
  const topId = await viewId('TOP VIEW');
  const frontId = await viewId('FRONT VIEW');
  let tp = await snaps(topId, s1);
  const vmin = Math.min(...tp.map((s) => s.p[1]));
  const bottom = tp.filter((s) => Math.abs(s.p[1] - vmin) < 1e-3 && s.code !== 2).sort((a, b) => a.p[0] - b.p[0]);
  const pa = bottom[0], pb = bottom[bottom.length - 1];
  check(pb && Math.abs(pb.p[0] - pa.p[0] - 48) < 0.01, `top view shows the 48" straight (${pb && (pb.p[0] - pa.p[0]).toFixed(3)})`);
  await S.run('dw.dim'); await page.waitForTimeout(200);
  await clickPaper(pa.q);
  await clickPaper(pb.q);
  await movePaper([(pa.q[0] + pb.q[0]) / 2, pa.q[1] + 0.6]);
  await h.shot('f9_dim_preview');
  await clickPaper([(pa.q[0] + pb.q[0]) / 2, pa.q[1] + 0.6]);
  await idle();
  // diameter of the round duct end in the front view
  const fc = (await circles(frontId)).filter((c) => c.body).sort((a, b) => b.r - a.r);
  check(fc.length > 0 && Math.abs(fc[0].r - 5) < 0.1, `front view sees the round duct end as a true circle (r ${fc[0]?.r?.toFixed(4)})`);
  if (fc.length) {
    const c = fc[0];
    // zoom in on the small circle first, like on the real sheet
    await page.evaluate((q) => { const w = window.jdcad.drawingWs; const cl = w.toClient(q); const r = w.wrap.getBoundingClientRect(); w.zoomBy(4, cl.x - r.left, cl.y - r.top); }, c.q);
    await page.waitForTimeout(300);
    // a spot on the rim away from every snap point
    const allPts = await page.evaluate((v) => window.jdcad.drawingWs.snaps.pts.filter((s) => s.view === v).map((s) => s.q), frontId);
    let best = null, bd = -1;
    for (let a = 0; a < 360; a += 7.5) {
      const p = [c.q[0] + c.rq * Math.cos(a * Math.PI / 180), c.q[1] - c.rq * Math.sin(a * Math.PI / 180)];
      const d = Math.min(...allPts.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1])));
      if (d > bd) { bd = d; best = p; }
    }
    await clickPaper(best);
    await clickPaper([c.q[0] + c.rq + 0.35, c.q[1] - c.rq - 0.25]);
    await idle();
    await page.evaluate(() => window.jdcad.drawingWs.fit());
  }
  await page.keyboard.press('Escape'); await idle(300);
  // an angle between two edges that meet in the top view (the transition's taper)
  const pair = await page.evaluate((v) => {
    const L = window.jdcad.drawingWs.snaps.lines.filter((l) => l.view === v);
    let best = null;
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const a = L[i], b = L[j];
      const da = [a.qb[0] - a.qa[0], a.qb[1] - a.qa[1]], db = [b.qb[0] - b.qa[0], b.qb[1] - b.qa[1]];
      const la = Math.hypot(...da), lb = Math.hypot(...db);
      if (la < 0.25 || lb < 0.25) continue;
      const ang = Math.acos(Math.min(1, Math.abs(da[0] * db[0] + da[1] * db[1]) / la / lb)) * 180 / Math.PI;
      if (ang < 8 || ang > 80) continue;
      const ends = [[a.qa, b.qa, a.qb, b.qb], [a.qa, b.qb, a.qb, b.qa], [a.qb, b.qa, a.qa, b.qb], [a.qb, b.qb, a.qa, b.qa]];
      const sh = ends.find(([p, q]) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-3);
      if (!sh) continue;
      // pick each edge a third of the way along (the middle is a midpoint snap)
      const at = (l, t) => [l.qa[0] + (l.qb[0] - l.qa[0]) * t, l.qa[1] + (l.qb[1] - l.qa[1]) * t];
      // text inside the sharp angle: from the shared vertex along the bisector of the two edges' directions
      const v = sh[0];
      const u1 = [sh[2][0] - v[0], sh[2][1] - v[1]], u2 = [sh[3][0] - v[0], sh[3][1] - v[1]];
      const n1 = Math.hypot(...u1), n2 = Math.hypot(...u2);
      const dotu = (u1[0] * u2[0] + u1[1] * u2[1]) / n1 / n2;
      const s1 = dotu < 0 ? -1 : 1; // the sharp angle is between u2 and (s1 * u1)
      const bis = [s1 * u1[0] / n1 + u2[0] / n2, s1 * u1[1] / n1 + u2[1] / n2];
      const bl = Math.hypot(...bis);
      const txt = [v[0] + bis[0] / bl * 0.9, v[1] + bis[1] / bl * 0.9];
      if (!best || la + lb > best.len) best = { a: at(a, 0.3), b: at(b, 0.3), ang, len: la + lb, txt };
    }
    return best;
  }, topId);
  check(!!pair, `found two edges meeting at an angle (${pair?.ang?.toFixed(2)}°)`);
  if (pair) {
    // zoom in so the edge midpoints pick the edges, not nearby points
    await page.evaluate((q) => { const w = window.jdcad.drawingWs; const cl = w.toClient(q); const r = w.wrap.getBoundingClientRect(); w.zoomBy(3, cl.x - r.left, cl.y - r.top); }, pair.a);
    await page.waitForTimeout(300);
    await S.run('dw.dim'); await page.waitForTimeout(200);
    await clickPaper(pair.a); await clickPaper(pair.b);
    await clickPaper(pair.txt);
    await idle(); await page.keyboard.press('Escape'); await idle(300);
    await page.evaluate(() => window.jdcad.drawingWs.fit());
  }
  // a center mark on the round duct end
  if (fc.length) {
    await S.run('dw.centermark'); await page.waitForTimeout(200);
    await page.evaluate((q) => { const w = window.jdcad.drawingWs; const cl = w.toClient(q); const r = w.wrap.getBoundingClientRect(); w.zoomBy(4, cl.x - r.left, cl.y - r.top); }, fc[0].q);
    await page.waitForTimeout(300);
    const c = fc[0];
    const allPts = await page.evaluate((v) => window.jdcad.drawingWs.snaps.pts.filter((s) => s.view === v).map((s) => s.q), frontId);
    let best = null, bd = -1;
    for (let a = 0; a < 360; a += 7.5) {
      const p = [c.q[0] + c.rq * Math.cos(a * Math.PI / 180), c.q[1] - c.rq * Math.sin(a * Math.PI / 180)];
      const d = Math.min(...allPts.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1])));
      if (d > bd) { bd = d; best = p; }
    }
    await clickPaper(best); await idle();
    await page.keyboard.press('Escape'); await idle(300);
    await page.evaluate(() => window.jdcad.drawingWs.fit());
    check(await page.evaluate(() => (window.jdcad.drawingWs.sheet.marks || []).some((m) => m.kind === 'centermark')), 'center mark on the round end');
  }
  w = await W();
  check(w.dims === 3, `three dimensions (${w.dims})`);
  const angText = (await dimTexts()).find((t) => /°/.test(t)) || await page.evaluate(() => [...window.jdcad.drawingWs.paperEl.querySelectorAll('g[data-kind="dim"] text')].map((t) => t.textContent).find((t) => /°/.test(t)));
  check(!!angText && pair && Math.abs(parseFloat(angText) - Math.round(pair.ang)) <= 1, `angle dimension reads ${angText} (${pair?.ang?.toFixed(1)}°)`);
  let dt = await dimTexts();
  check(dt.some((t) => /^48\s*in$|^48in$/.test(t)), `length reads 48in (${dt})`);
  check(dt.some((t) => /Ø10/.test(t)), `diameter reads Ø10 (${dt})`);
  await h.shot('f9_dims');

  // ------------------------------------------------------------ section view through the top view, detail view on the front
  const topView = (await W()).views.find((v) => v.id === topId);
  const xMid = (pa.q[0] + pb.q[0]) / 2;
  await page.evaluate((id) => { const w = window.jdcad.drawingWs; w.sel.clear(); w.sel.add(id); w.render(); }, topId);
  await S.run('dv.section'); await page.waitForTimeout(300);
  const tr = await page.evaluate((id) => window.jdcad.drawingWs.viewRect(window.jdcad.drawingWs.item(id).obj), topId);
  await clickPaper([xMid, tr[1] - 0.3]);
  await clickPaper([xMid, tr[3] + 0.3]);
  await movePaper([xMid + 2.5, topView.at[1] + 0.2]);
  await page.waitForTimeout(1500);
  await movePaper([xMid + 2.6, topView.at[1]]);
  await page.waitForTimeout(800);
  await clickPaper([Math.min(15.5, xMid + 2.6), topView.at[1]]);
  await idle(1500);
  w = await W();
  const sec = w.views.find((v) => v.type === 'section');
  check(!!sec && sec.label === 'SECTION A-A', `section view A-A placed (${sec?.label})`);
  const secData = await page.evaluate((id) => { const d = window.jdcad.drawingWs.viewData.get(id); return d && { hatch: d.curves.hatch.length, vis: d.curves.visible.length, err: d.error }; }, sec?.id);
  check(secData && secData.hatch > 0 && !secData.err, `section hatches the cut duct walls (${JSON.stringify(secData)})`);
  // detail around the round duct in the front view
  const frontRect = await page.evaluate((id) => window.jdcad.drawingWs.viewRect(window.jdcad.drawingWs.item(id).obj), frontId);
  await S.run('dv.detail', { parent: frontId }); await page.waitForTimeout(300);
  const cc = fc[0]?.q || [(frontRect[0] + frontRect[2]) / 2, (frontRect[1] + frontRect[3]) / 2];
  await clickPaper(cc);
  await clickPaper([cc[0] + (fc[0]?.rq || 0.4) * 1.4, cc[1]]);
  await clickPaper([2.2, 3.2]);
  await idle(1200);
  w = await W();
  const det = w.views.find((v) => v.type === 'detail');
  check(!!det && det.label === 'DETAIL B', `detail view B placed (${det?.label})`);
  await h.shot('f9_section_detail');

  // ------------------------------------------------------------ auto balloons on the iso view, a leader note, free text
  const isoId = await viewId('ISO VIEW');
  await S.run('dw.autoBalloon', { view: isoId }); await idle(1500);
  w = await W();
  check(w.balloons >= 5, `auto balloons on the iso view (${w.balloons})`);
  const bal = await page.evaluate(() => [...window.jdcad.drawingWs.paperEl.querySelectorAll('g[data-kind="balloon"] text')].map((t) => t.textContent));
  check(bal.length >= 5 && bal.every((t) => /^\d+$/.test(t)), `balloons carry parts list item numbers (${bal})`);
  await S.run('dw.leader'); await page.waitForTimeout(200);
  const ip = await snaps(isoId);
  await clickPaper(ip[0].q);
  await clickPaper([ip[0].q[0] + 1.2, ip[0].q[1] - 0.8]);
  await page.waitForSelector('.modal textarea');
  await page.fill('.modal textarea', 'Seal all transverse joints');
  await page.click('.modal .btn.primary'); await idle();
  await page.keyboard.press('Escape');
  await S.run('dw.text'); await page.waitForTimeout(200);
  await clickPaper([1.0, 9.6]);
  await page.waitForSelector('.modal textarea');
  await page.fill('.modal textarea', '*Approximate weight of all components: 80-90 lbs.');
  await page.click('.modal .btn.primary'); await idle();
  await page.keyboard.press('Escape');
  w = await W();
  check(w.notes === 2, `leader note and free note (${w.notes})`);
  await h.shot('f9_annotated');

  // ------------------------------------------------------------ drag a view: its projected children stay aligned; undo restores without regenerating
  const fv0 = (await W()).views.find((v) => v.id === frontId).at;
  const tv0 = (await W()).views.find((v) => v.id === topId).at;
  const regens0 = await page.evaluate(() => { window.__regens = 0; window.jdcad.on('regen', () => { window.__regens++; }); return 0; });
  void regens0;
  const fcl = await client(fv0);
  await page.mouse.move(fcl.x, fcl.y); await page.mouse.down(); await page.waitForTimeout(80);
  await page.mouse.move(fcl.x + 40, fcl.y + 20, { steps: 6 }); await page.mouse.up(); await idle();
  const fv1 = (await W()).views.find((v) => v.id === frontId).at;
  const tv1 = (await W()).views.find((v) => v.id === topId).at;
  check(Math.abs(fv1[0] - fv0[0]) > 0.1 && Math.abs((tv1[0] - tv0[0]) - (fv1[0] - fv0[0])) < 1e-9, 'dragging the front view carries the top view along');
  await page.keyboard.press('Control+z'); await idle(600);
  const fv2 = (await W()).views.find((v) => v.id === frontId).at;
  check(Math.abs(fv2[0] - fv0[0]) < 1e-9, 'undo puts the view back');
  check(await page.evaluate(() => window.__regens === 0), 'drawing undo did not regenerate the model');

  // ------------------------------------------------------------ title block dialog
  await S.run('drawing.titleBlock'); await page.waitForSelector('.modal .dw-tb-dlg');
  await page.fill('.modal .drow:has(label:text-is("Dwg no")) input', 'SR-1');
  await page.fill('.modal .drow:has(label:text-is("Company")) input', 'JD Sheet Metal');
  await h.shot('f9_titleblock_dialog');
  await page.click('.modal .btn.primary'); await idle();
  const svg1 = await svgText();
  check(svg1.includes('SR-1') && svg1.includes('JD Sheet Metal'), 'title block fields saved (DWG NO, company)');

  // ------------------------------------------------------------ the design changes: 48" -> 60", the drawing follows
  await page.evaluate(() => window.jdcad.setWorkspace('design')); await page.waitForTimeout(500);
  await page.evaluate((id) => window.jdcad.editFeature(id), s1); await page.waitForTimeout(700);
  await S.setField('Length', '60 in');
  await S.ok(); await settle(1500);
  await page.evaluate((id) => window.jdcad.runCommand('drawing.open', { id }), (await page.evaluate(() => window.jdcad.doc.data.drawings[0].id)));
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing', null, { timeout: 30000 });
  await idle(2500);
  dt = await dimTexts();
  check(dt.some((t) => /^60\s*in$|^60in$/.test(t)), `the length dimension follows the design: ${dt}`);
  check(dt.some((t) => /Ø10/.test(t)), `the diameter dimension is still attached (${dt})`);
  await h.shot('f9_after_edit');

  // ------------------------------------------------------------ sheets: new sheet with a flat... divider sheet
  await S.run('dw.newSheet'); await idle();
  await S.run('dw.dividerSheet'); await page.waitForSelector('.modal'); await page.click('.modal .btn.primary'); await idle();
  w = await W();
  check(w.sheets === 3 && w.sheet === 2, `three sheets, divider is current (${w.sheets}, ${w.sheet})`);
  const svg2 = await svgText();
  check(svg2.includes('PRODUCT DATA BELOW') && svg2.includes('3/3') && svg2.includes('JOB 2075 SUPPLY RUN SR-1'), 'divider sheet: big text, SHEET 3/3, heading repeated');
  await h.shot('f9_divider');

  // ------------------------------------------------------------ save -> reopen: the drawing comes back with the design
  const nViews = await page.evaluate(() => window.jdcad.drawingWs.drawing.sheets[0].views.length);
  const saved = await page.evaluate(() => window.jdcad.doc.serialize());
  await page.evaluate(async (text) => { window.jdcad.doc.dirty = false; await window.jdcad.openDocument({ name: 'reopened.jdcad', text }); }, saved);
  await settle(1500);
  // (0.112.0) it opens in a tab of its own, in the workspace it was saved in (DRAWING here); before, the closing
  // workspace's switch back to DESIGN ran late and wrote DESIGN onto the design just opened
  check(await page.evaluate(() => window.jdcad.workspace === 'drawing' && window.jdcad.doc.data.drawings.length === 1 && window.jdcad.docs.length === 2), 'reopened design carries its drawing (in a tab of its own, in DRAWING where it was saved)');
  await page.evaluate(() => window.jdcad.runCommand('drawing.open', { id: window.jdcad.doc.data.drawings[0].id }));
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing', null, { timeout: 30000 });
  await idle(2500);
  w = await W();
  check(w.sheets === 3 && w.sheet === 0 && w.views.length === nViews, `reopened drawing: 3 sheets, ${w.views.length}/${nViews} views on sheet 1`);
  dt = await dimTexts();
  check(dt.some((t) => /^60\s*in$|^60in$/.test(t)), `dimensions after reopening (${dt})`);
  await h.shot('f9_reopened');

  // ------------------------------------------------------------ DXF export of sheet 1 (browser download)
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), S.run('dw.exportDxf')]);
  const dxfPath = `scratch/shots/f9_sheet1.dxf`;
  await dl.saveAs(dxfPath);
  const dxf = fs.readFileSync(dxfPath, 'utf8');
  check(/VISIBLE/.test(dxf) && /DIMTEXT/.test(dxf) && /HIDDEN/.test(dxf) && /BALLOONS/.test(dxf), `sheet DXF has its layers (${(dxf.length / 1024).toFixed(0)} kB)`);
  await h.shot('f9_final');
} catch (e) {
  console.error(e);
  ok = false;
  await h.shot('f9_error').catch(() => {});
}
const errs = h.logs.filter((l) => /error/i.test(l) && !/favicon/.test(l));
if (errs.length) console.log(errs.join('\n'));
check(!errs.length, 'no console errors');
await h.close();
console.log(ok ? 'FLOW9 OK' : 'FLOW9 FAILED');
if (!ok) process.exitCode = 1; // a failed flow fails the run
process.exit(ok ? 0 : 1);
