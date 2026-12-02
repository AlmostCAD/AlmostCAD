// Shop drawings, part 2: a steel frame drawing (structural parts list ITEM / QTY / DESCRIPTION / MATERIAL, bare
// dimension numbers), a sheet metal flat pattern view with bend lines and notes, a JDuctCAM duct flat patterns view
// (stand-in JDuctCAM), the PDF export (every sheet as a 17 x 11 page), and undoing New Drawing.
import fs from 'node:fs';
import http from 'node:http';
import { launch } from './harness.mjs';
import { steps } from './steps.mjs';

// ---- stand-in JDuctCAM (blanks only)
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' }); res.end(JSON.stringify(obj)); };
    if (req.method === 'OPTIONS') { send(204, {}); return; }
    if (req.url === '/api/options') { send(200, { version: 'mock-1', supported_types: ['straight_rect'], license: { status: 'licensed' }, ends: [], seams: [], weights: {}, profile: { neutral: false } }); return; }
    // a JDuctCAM of 0.24's time also answers its fitting list (JDcad asks for it when it finds JDuctCAM running)
    if (req.url === '/api/fittings') { send(200, { version: 'mock-1', fittings: [{ type: 'straight_rect', label: 'Rect straight', shape: 'rect', mark: '', gap2: false, fields: [{ role: 'w', key: 'width', label: 'Width', required: true }, { role: 'd', key: 'depth', label: 'Depth', required: true }, { role: 'l', key: 'length', label: 'Length', required: true }], defaults: [], copy: [], words: [], generic: [] }] }); return; }
    if (req.url === '/api/blank') {
      const it = JSON.parse(body);
      const W = (it.width || 10) + (it.depth || 6) + 3.25, H = (it.length || 12) + 2.25;
      send(200, { blanks: [
        { name: 'L1', W, H, pts: [[0, 0], [W, 0], [W, H], [0, H]], bends: [[W * 0.6, 0, W * 0.6, H]] },
        { name: 'L2', W, H, pts: [[0, 0], [W, 0], [W, H - 1], [W - 1, H], [0, H]], bends: [[W * 0.4, 0, W * 0.4, H]] }], warnings: [] });
      return;
    }
    send(404, { error: 'no route' });
  });
});
await new Promise((r) => mock.listen(8474, '127.0.0.1', r));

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
const client = (q) => page.evaluate((q) => window.jdcad.drawingWs.toClient(q), q);
const clickPaper = async (q) => {
  const c = await client(q);
  await page.mouse.move(c.x - 6, c.y - 4); await page.waitForTimeout(40);
  await page.mouse.move(c.x, c.y); await page.waitForTimeout(120);
  await page.mouse.click(c.x, c.y);
  await page.waitForTimeout(200);
};
const svgText = () => page.evaluate(() => window.jdcad.drawingWs.paperEl.innerHTML);
const preselectPlane = (ref) => page.evaluate((ref) => window.jdcad.setSelection([{ kind: 'plane', ref, key: `plane:${ref.kind}:${ref.name || ref.id}` }]), ref);
const rectSketch = async (plane, w, l, at = [4, 3, 0]) => {
  await preselectPlane(plane);
  await S.run('sketch.create'); await page.waitForTimeout(700);
  // make sure the spot is on screen
  await page.evaluate((at) => { const nav = window.jdcad.vp.nav; const V3 = nav.target.constructor; nav.fitSphere(new V3(at[0], at[1], at[2]), 12); window.jdcad.vp.requestRender(); }, at);
  await page.waitForTimeout(400);
  await S.run('sk.rect'); await S.click([at[0] - 2, at[1] - 1.5, at[2]]); await S.click([at[0] + 1, at[1] + 0.5, at[2]]); await page.keyboard.press('Escape');
  await page.evaluate(([w, l]) => {
    const ed = window.jdcad.sketch; const sk = ed.sk;
    const lines = Object.entries(sk.ents).filter(([, e]) => e.t === 'line');
    const hl = lines.find(([k]) => sk.cons.some((c) => c.t === 'horizontal' && c.a === k));
    const vl = lines.find(([k]) => sk.cons.some((c) => c.t === 'vertical' && c.a === k));
    ed.begin('dims');
    sk.dims.push({ id: 'dW', t: 'distance', a: hl[0], param: window.jdcad.doc.newParam(`${w} in`, 'length', ed.feature.id) }, { id: 'dH', t: 'distance', a: vl[0], param: window.jdcad.doc.newParam(`${l} in`, 'length', ed.feature.id) });
    ed.solve();
  }, [w, l]);
  await S.run('sketch.finish'); await page.waitForTimeout(700);
};

try {
  // ------------------------------------------------------------ steel: 48 x 36 HSS top frame, mitered
  await page.evaluate(() => window.jdcad.setTab('steel'));
  await rectSketch({ kind: 'origin', name: 'XY' }, 48, 36);
  await S.iso(); await page.evaluate(() => window.jdcad.vp.fitAll()); await page.waitForTimeout(300);
  const sk = await page.evaluate(() => window.jdcad.doc.features.filter((f) => f.type === 'sketch').pop().sk);
  const pts = Object.values(sk.ents).filter((e) => e.t === 'point');
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  await S.run('fr.insert'); await page.waitForTimeout(400);
  for (const p of [[(x0 + x1) / 2, y0, 0], [x1, (y0 + y1) / 2, 0], [(x0 + x1) / 2, y1, 0], [x0, (y0 + y1) / 2, 0]]) await S.click(p);
  await page.waitForFunction(() => window.jdcad.vp.groups.preview.children.length >= 4 && !window.jdcad._previewBusy, null, { timeout: 20000 }).catch(() => console.log('(frame preview slow)'));
  await S.ok(); await settle();
  const frameBodies = await page.evaluate(() => [...window.jdcad.vp.bodies.values()].filter((b) => b.kind === 'frame' || b.member).length);
  check(frameBodies === 4, `four frame members (${frameBodies})`);

  // ------------------------------------------------------------ drawing of the frame
  await page.evaluate(() => window.jdcad.setSelection([...window.jdcad.vp.bodies.keys()].map((id) => ({ kind: 'body', bodyId: id }))));
  await S.run('drawing.new'); await page.waitForTimeout(400);
  await page.fill('.modal .drow:has(label:text-is("Project")) input', 'JOB 1042');
  await page.fill('.modal .drow:has(label:text-is("Title")) input', 'Fan Skid');
  const dimStyle = await page.inputValue('.modal .drow:has(label:text-is("Dimensions")) select');
  check(dimStyle === 'bare', `a steel design defaults to bare dimension numbers (${dimStyle})`);
  await page.click('.modal .btn.primary');
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.sheet?.views.length >= 4, null, { timeout: 60000 });
  await idle(1500);
  const svg = await svgText();
  check(/DESCRIPTION/.test(svg) && /MATERIAL/.test(svg) && />STEEL</.test(svg), 'structural parts list: ITEM / QTY / DESCRIPTION / MATERIAL with STEEL');
  check(/HSS[0-9X./]+ L=\d+/.test(svg), `member callouts carry their length (${(svg.match(/HSS[0-9X./]+ L=[^<]{0,12}/) || [''])[0]})`);
  // a length dimension in the top view reads a bare number
  const topId = await page.evaluate(() => window.jdcad.drawingWs.sheet.views.find((v) => v.label === 'TOP VIEW').id);
  const tp = await page.evaluate((v) => window.jdcad.drawingWs.snaps.pts.filter((s) => s.view === v && s.body && s.code !== 2).map((s) => ({ q: s.q, p: s.p })), topId);
  const vmin = Math.min(...tp.map((s) => s.p[1]));
  const row = tp.filter((s) => Math.abs(s.p[1] - vmin) < 1e-3).sort((a, b) => a.p[0] - b.p[0]);
  await S.run('dw.dim'); await page.waitForTimeout(200);
  await clickPaper(row[0].q); await clickPaper(row[row.length - 1].q);
  await clickPaper([(row[0].q[0] + row[row.length - 1].q[0]) / 2, row[0].q[1] + 0.5]);
  await idle(); await page.keyboard.press('Escape');
  const dt = await page.evaluate(() => [...window.jdcad.drawingWs.paperEl.querySelectorAll('g[data-kind="dim"] .dimtext')].map((g) => g.getAttribute('data-text')));
  check(dt.length === 1 && /^\d+( \d+\/\d+)?$/.test(dt[0]), `structural dimension is a bare number (${dt})`);
  await h.shot('f10_frame_sheet');

  // ------------------------------------------------------------ back to the design: a sheet metal part and a straight duct
  await page.evaluate(() => window.jdcad.setWorkspace('design')); await page.waitForTimeout(500);
  await page.evaluate(() => window.jdcad.setTab('sheet'));
  await rectSketch({ kind: 'origin', name: 'XY' }, 6, 4, [80, 3, 0]);
  await S.iso(); await page.evaluate(() => window.jdcad.vp.fitAll()); await page.waitForTimeout(300);
  const skId = await page.evaluate(() => window.jdcad.doc.features.filter((f) => f.type === 'sketch').pop().id);
  await S.run('sm.flange'); await page.waitForTimeout(300);
  const region = await page.evaluate((id) => { const s = window.jdcad.regen.sketches.get(id); return s?.regions?.[0]?.key; }, skId);
  await page.evaluate(([sketch, key]) => window.jdcad.command.dlg.pickItem({ kind: 'profile', sketch, key }), [skId, region]);
  await page.waitForTimeout(600);
  await S.ok(); await settle();
  const sheetBody = await page.evaluate(() => [...window.jdcad.vp.bodies.values()].find((b) => b.kind === 'sheet')?.id);
  check(!!sheetBody, 'sheet metal base flange');
  // edge flange on one long edge so the flat has a bend
  const T = await page.evaluate((id) => window.jdcad.bodyList.find((b) => b.id === id).meta.sheet.T, sheetBody);
  const edge = await page.evaluate(([bodyId, p]) => {
    const d = window.jdcad.vp.bodies.get(bodyId).data; let best = null;
    for (let ei = 0; ei < d.edgeRanges.length / 2; ei++) {
      const s = d.edgeRanges[ei * 2], c = d.edgeRanges[ei * 2 + 1]; if (s < 0) continue;
      const a = [d.edgePositions[s * 3], d.edgePositions[s * 3 + 1], d.edgePositions[s * 3 + 2]];
      const e = [d.edgePositions[(s + c - 1) * 3], d.edgePositions[(s + c - 1) * 3 + 1], d.edgePositions[(s + c - 1) * 3 + 2]];
      const m = [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2, (a[2] + e[2]) / 2];
      const dd = Math.hypot(m[0] - p[0], m[1] - p[1], m[2] - p[2]);
      if (!best || dd < best.d) best = { i: ei, d: dd };
    }
    return best;
  }, [sheetBody, await page.evaluate(([id, T]) => {
    const sk = window.jdcad.doc.features.find((f) => f.id === id).sk;
    const ps = Object.values(sk.ents).filter((e) => e.t === 'point');
    const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
    return [Math.max(...xs), (Math.min(...ys) + Math.max(...ys)) / 2, T];
  }, [skId, T])]);
  const bb = await page.evaluate((id) => { const b = window.jdcad.vp.bodies.get(id); const box = new (b.group.position.constructor)(); void box; return null; }, sheetBody);
  void bb;
  await S.run('sm.flange'); await page.waitForTimeout(300);
  await page.evaluate(([bodyId, i]) => window.jdcad.command.dlg.pickItem({ kind: 'edge', bodyId, i }), [sheetBody, edge.i]);
  await page.waitForTimeout(800);
  await S.ok(); await settle();
  // a straight duct for the JDuctCAM flat patterns view
  await page.evaluate(() => window.jdcad.setTab('duct'));
  await S.run('duct.straight'); await page.waitForTimeout(500); await S.setField('Length', '24 in'); await S.ok(); await settle();

  // ------------------------------------------------------------ sheet 2: flat pattern view + duct flat patterns view
  await page.evaluate(() => window.jdcad.runCommand('drawing.open', { id: window.jdcad.doc.data.drawings[0].id }));
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing', null, { timeout: 30000 });
  await idle(1200);
  await S.run('dw.newSheet'); await idle();
  await page.evaluate((id) => window.jdcad.setSelection([{ kind: 'body', bodyId: id }]), sheetBody);
  await S.run('dv.flat'); await page.waitForTimeout(1200);
  await clickPaper([4.5, 3.5]); await page.waitForTimeout(400);
  await page.click('.cmd-dialog .btn.primary'); await idle(800);
  let views = await page.evaluate(() => window.jdcad.drawingWs.sheet.views.map((v) => ({ type: v.type, label: v.label })));
  check(views.some((v) => v.type === 'flat'), 'flat pattern view placed');
  const flatData = await page.evaluate(() => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.type === 'flat'); const d = w.viewData.get(v.id); return d && { vis: d.curves.visible.length, bend: d.curves.bend.length, notes: (d.notes || []).map((n) => n.text), err: d.error }; });
  check(flatData && flatData.vis >= 1 && flatData.bend >= 1 && /UP|DN/.test(flatData.notes.join()), `flat pattern has outline, bend line and bend note (${JSON.stringify(flatData)})`);
  await page.evaluate(() => window.jdcad.setSelection([]));
  await S.run('dv.blank'); await page.waitForTimeout(1500);
  await clickPaper([11.5, 3.5]); await page.waitForTimeout(400);
  await page.click('.cmd-dialog .btn.primary'); await idle(1000);
  views = await page.evaluate(() => window.jdcad.drawingWs.sheet.views.map((v) => ({ type: v.type, label: v.label, cache: !!v.blank?.cache })));
  const bv = views.find((v) => v.type === 'blank');
  check(bv && bv.cache && /FLAT PATTERNS/.test(bv.label), `duct flat patterns view from JDuctCAM, kept in the drawing (${JSON.stringify(bv)})`);
  const svg2 = await svgText();
  check(/L1/.test(svg2) && /L2/.test(svg2), 'blank names under the pieces');
  await h.shot('f10_flat_sheet');

  // ------------------------------------------------------------ sheet 3: Base View (iso) by hand, then a projected view off a front base view
  await S.run('dw.newSheet'); await idle();
  await S.run('dv.base'); await page.waitForTimeout(1200);
  await page.selectOption('.cmd-dialog .drow:has(label[title="Orientation"]) select', 'front');
  await page.waitForTimeout(1200);
  await clickPaper([5, 4.5]); await page.waitForTimeout(500);
  await h.shot('f10_base_dialog');
  await page.click('.cmd-dialog .btn.primary'); await idle(800);
  let s3 = await page.evaluate(() => window.jdcad.drawingWs.sheet.views.map((v) => ({ id: v.id, type: v.type, label: v.label, at: v.at, ref3: !!v.ref3 })));
  check(s3.length === 1 && s3[0].type === 'base' && s3[0].label === 'FRONT VIEW' && Math.abs(s3[0].at[0] - 5) < 1e-6 && s3[0].ref3, `base view placed where clicked, pinned (${JSON.stringify(s3)})`);
  await S.run('dv.projected', { parent: s3[0].id }); await page.waitForTimeout(300);
  await page.mouse.move(0, 0);
  const pc = await client([11, 4.6]);
  await page.mouse.move(pc.x - 20, pc.y); await page.waitForTimeout(1500);
  await page.mouse.move(pc.x, pc.y); await page.waitForTimeout(1200);
  await clickPaper([11, 4.6]); await idle(600);
  const tc = await client([5, 1.9]);
  await page.mouse.move(tc.x, tc.y + 15); await page.waitForTimeout(1500);
  await page.mouse.move(tc.x, tc.y); await page.waitForTimeout(1200);
  await clickPaper([5, 1.9]); await idle(600);
  await page.keyboard.press('Enter'); await idle(600);
  s3 = await page.evaluate(() => window.jdcad.drawingWs.sheet.views.map((v) => ({ type: v.type, side: v.side, label: v.label, at: v.at })));
  const right = s3.find((v) => v.side === 'right'), topv = s3.find((v) => v.side === 'top');
  const base3 = s3.find((v) => v.type === 'base');
  check(!!right && Math.abs(right.at[1] - base3.at[1]) < 1e-12 && right.label === 'SIDE VIEW', `projected side view aligned with the base view (${JSON.stringify(right)})`);
  check(!!topv && Math.abs(topv.at[0] - base3.at[0]) < 1e-12 && topv.label === 'TOP VIEW', `projected top view aligned above it (${JSON.stringify(topv)})`);
  check(await page.evaluate(() => !window.jdcad.command), 'Enter finished the projected view command');
  await h.shot('f10_projected');

  // ------------------------------------------------------------ PDF export: every sheet a 17 x 11 page (desktop bridge stand-in)
  await page.evaluate(() => { window.__pdf = null; window.jdcadHost = { printPdf: async (o) => { window.__pdf = o; return 'C:/Users/me/Desktop/drawing.pdf'; } }; });
  await S.run('dw.exportPdf');
  await page.waitForFunction(() => !!window.__pdf, null, { timeout: 60000 });
  const pdf = await page.evaluate(() => { const o = window.__pdf; delete window.jdcadHost; return { html: o.html, pageSize: o.pageSize, landscape: o.landscape, margins: o.margins, name: o.defaultName }; });
  const pages = (pdf.html.match(/<svg /g) || []).length;
  check(pages === 3 && /@page\{size:17in 11in;margin:0\}/.test(pdf.html), `PDF html: ${pages} sheets, 17 x 11 pages`);
  check(pdf.pageSize.width === 431800 && pdf.pageSize.height === 279400 && pdf.margins.top === 0, 'PDF page size in microns, no margins');
  check(!/class="hit"/.test(pdf.html) && !/dw-hov/.test(pdf.html), 'print output has no UI hit areas');
  fs.writeFileSync('scratch/shots/f10_print.html', pdf.html);

  // ------------------------------------------------------------ undo New Drawing (and the sheet edits) brings the design back
  for (let i = 0; i < 40; i++) {
    const n = await page.evaluate(() => (window.jdcad.doc.data.drawings || []).length);
    if (!n) break;
    await page.keyboard.press('Control+z'); await page.waitForTimeout(600);
  }
  await page.waitForTimeout(800);
  const after = await page.evaluate(() => ({ ws: window.jdcad.workspace, n: (window.jdcad.doc.data.drawings || []).length, bodies: window.jdcad.vp.bodies.size }));
  // the drawing was made before the sheet metal part and the duct, so undoing it also takes those back (linear undo)
  check(after.n === 0 && after.ws === 'design' && after.bodies === 4, `undo removed the drawing and returned to the design (${JSON.stringify(after)})`);
} catch (e) {
  console.error(e);
  ok = false;
  await h.shot('f10_error').catch(() => {});
}
const errs = h.logs.filter((l) => /error/i.test(l) && !/favicon/.test(l));
if (errs.length) console.log(errs.join('\n'));
check(!errs.length, 'no console errors');
await h.close();
mock.close();
console.log(ok ? 'FLOW10 OK' : 'FLOW10 FAILED');
if (!ok) process.exitCode = 1; // a failed flow fails the run
process.exit(ok ? 0 : 1);
