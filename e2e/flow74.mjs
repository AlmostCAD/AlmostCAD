// Issuing a shop drawing's sheets and its revision clouds (0.67.0, the shop drawing round's update 3, part 2), as a user
// would on the made-up sample set (test/fixtures/jdtakeoff/sample-set.pdf: M-101 read by AlmostTakeoff's engine):
//   - DRAWING > REVISIONS: Issue Set and Revision Cloud on the ribbon, Cloud Changes in its menu
//   - Cloud Changes before any issue says to issue first
//   - Issue Set (first): revision 1, today's date, ISSUED FOR REVIEW, every sheet checked as a first issue, no cloud
//     choice; Issue writes 1 | date | ISSUED FOR REVIEW | JD into the strip's DRAWING REVISIONS and REV, keeps what each
//     sheet shows, and prints the sheets issued as one PDF bookmarked by sheet; Undo and Redo
//   - the takeoff changed in TAKEOFF (a duct resized, one added): Issue Set lists the change, Cloud Changes clouds it with
//     revision 2 in the delta, round the new duct
//   - a cloud: double-click (its revision, its delta), drag (moves with the plan's inches), Delete and Undo; Revision Cloud
//     drawn by hand by dragging a box
//   - Issue Set revision 2 keeps the clouds looked over, writes the second line; Cloud Changes after it: nothing changed
//   - the clouds in the sheet DXF (REVISIONS, polylines of arcs); no console errors
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { launch } from './harness.mjs';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';

const SET = fs.readFileSync(new URL('../test/fixtures/jdtakeoff/sample-set.pdf', import.meta.url));
const R = await readSet(new Uint8Array(SET), { pdfjs });
const T = designTakeoff(R, R.plans.find((p) => p.page === 2), { file: 'Sample Set.pdf' });
try { await R.set?.close?.(); } catch { /* let go */ }

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const run = (id, a) => page.evaluate(([i, x]) => { window.jdcad.runCommand(i, x); }, [id, a]);
const texts = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, ' ').trim()), sel);
const inModal = (re, fn, arg) => ws(([src, f, a]) => { const m = [...document.querySelectorAll('.modal')].find((x) => new RegExp(src).test(x.querySelector('.mh-title')?.textContent || '')); return m ? new Function('m', 'a', f)(m, a) : null; }, [re.source, fn, arg]);
const press = (re, label) => inModal(re, 'const b = [...m.querySelectorAll(".modal-foot button")].find((x) => x.textContent === a); b?.click(); return !!b;', label);
const waitModal = (title) => page.waitForFunction((t) => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === t), title, { timeout: 15000 });
const modalGone = (title) => page.waitForFunction((t) => ![...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === t), title, { timeout: 15000 });
const toastHas = (re, timeout = 15000) => page.waitForFunction((src) => [...document.querySelectorAll('.toast')].some((t) => new RegExp(src).test(t.textContent)), re.source, { timeout }).then(() => true, () => false);
const bgRead = () => page.waitForFunction(() => { const w = window.jdcad.drawingWs; return w.sheet && [...(w.viewData?.values() || [])].every((d) => !d?.bgPending); }, null, { timeout: 60000 });
const svgNow = () => ws(() => window.jdcad.drawingWs.paperEl.querySelector('svg')?.outerHTML || '');
const sheetState = () => ws(() => { const w = window.jdcad.drawingWs; const d = w.drawing; return { revs: d.sheets.map((s) => s.title?.revisions || ''), rev: d.sheets.map((s) => s.title?.rev || ''), issues: (d.issues || []).map((x) => ({ rev: x.rev, sheets: x.sheets.length, pieces: Object.values(x.snap).map((sn) => Object.keys(sn.p).length) })), clouds: (w.sheet.clouds || []).map((c) => ({ id: c.id, rev: c.rev, auto: !!c.auto, view: c.view || null, delta: c.delta !== false, pts: c.pts })) }; });
/** The issue dialog's rows: [checked, sheet, what]. */
const isRows = () => inModal(/^ISSUE SET$/, 'return [...m.querySelectorAll(".ptable tr")].slice(1).map((tr) => [tr.querySelector("input").checked, tr.children[2].textContent, tr.children[3].textContent]);');
const isChecks = () => inModal(/^ISSUE SET$/, 'return [...m.querySelectorAll(".chk-row")].map((r) => [r.querySelector("input").checked, r.textContent.trim()]);');
const isFields = () => inModal(/^ISSUE SET$/, 'return [...m.querySelectorAll(".drow input.inp")].map((x) => x.value);');
const group = (name) => ws((g) => { const el = document.querySelector(`.tb-group[data-group="${g}"]`); return el ? [...el.querySelectorAll('.tb-big')].map((b) => b.dataset.cmd) : null; }, name);
const menuOf = async (name) => { await page.click(`.tb-group[data-group="${name}"] .tb-group-label`); await wait(250); const t = await texts('.menu .menu-item'); await page.keyboard.press('Escape'); await wait(150); return t; };
/** A cloud's delta, or a point on its outline, on the screen. */
const cloudOnScreen = (id, where = 'delta') => ws(([cid, w]) => {
  const g = [...document.querySelectorAll('g[data-kind="cloud"]')].find((x) => x.getAttribute('data-id') === cid);
  if (!g) return null;
  if (w === 'delta') { const d = g.querySelector('polygon.delta'); if (!d) return null; const r = d.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.62 }; }
  const p = g.querySelector('path.hit') || g.querySelector('path.cloud');
  const L = p.getTotalLength(), q = p.getPointAtLength(L * 0.3);
  const svg = p.ownerSVGElement, pt = svg.createSVGPoint(); pt.x = q.x; pt.y = q.y;
  const s = pt.matrixTransform(p.getScreenCTM());
  return { x: s.x, y: s.y };
}, [id, where]);
/** A plan point (plan inches) on the screen through the sheet's duct plan. */
const planToScreen = (x, y) => ws(([px, py]) => {
  const w = window.jdcad.drawingWs, v = w.sheet.views.find((q) => q.type === 'plan');
  const P = w.xfs.get(v.id).P([px, py]);
  const svg = w.paperEl.querySelector('svg'), pt = svg.createSVGPoint(); pt.x = P[0]; pt.y = P[1];
  const s = pt.matrixTransform(svg.getScreenCTM());
  return { x: s.x, y: s.y };
}, [x, y]);
const insidePoly = (P, q) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
// the desktop bridge's stand-in while a PDF is printed: printPdf caught, anything else Issue Set touches (its remembered
// choices, the window's title) answered with nothing
const stubPdf = () => ws(() => { window.__pdf = null; window.jdcadHost = new Proxy({ printPdf: async (o) => { window.__pdf = o; return 'C:/Users/me/Desktop/shop drawing.pdf'; } }, { get: (t, k) => (k in t ? t[k] : typeof k === 'string' && k !== 'then' ? async () => null : undefined) }); });
const takePdf = async () => { await page.waitForFunction(() => !!window.__pdf, null, { timeout: 60000 }); return ws(() => { const o = window.__pdf; window.__pdf = null; delete window.jdcadHost; return { html: o.html, outline: o.outline, name: o.defaultName }; }); };
const today = () => ws(() => { const d = new Date(); const t = (n) => String(n).padStart(2, '0'); return `${t(d.getMonth() + 1)}/${t(d.getDate())}/${t(d.getFullYear() % 100)}`; });

try {
  // ── the takeoff, its sheet, and its shop drawing ──
  await run('takeoff.open');
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'the sample set\'s takeoff opens in TAKEOFF');
  await ws(async (b64) => {
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    await window.jdcad.takeoffWs.openSheet(bytes, { file: 'Sample Set.pdf', page: 2 });
  }, SET.toString('base64'));
  await call('takeoff', { action: 'all' });
  await wait(500);
  await run('drawing.newShop');
  await waitModal('NEW SHOP DRAWING');
  await inModal(/^NEW SHOP DRAWING$/, `const ins = [...m.querySelectorAll('input.inp')]; ins[0].value = 'LEVEL 1 SUPPLY DUCTWORK'; ins[2].value = 'SD-101'; ins[2].dispatchEvent(new Event('input')); return true;`);
  await press(/^NEW SHOP DRAWING$/, 'OK');
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.drawing?.shop, null, { timeout: 30000 });
  await bgRead();
  await wait(800);
  const nSheets = await ws(() => window.jdcad.drawingWs.drawing.sheets.length);

  // ── the REVISIONS group ──
  const btns = await group('REVISIONS');
  check(btns?.join(',') === 'dw.issueSet,dw.revCloud', `REVISIONS on the ribbon: Issue Set, Revision Cloud (${btns?.join(' | ')})`);
  const items = await menuOf('REVISIONS');
  check(['Issue Set', 'Cloud Changes', 'Revision Cloud'].every((t) => items.some((x) => x.startsWith(t))), `its menu: Issue Set, Cloud Changes, Revision Cloud (${items.join(' | ')})`);
  await h.shot('flow74-ribbon');

  // ── Cloud Changes before any issue ──
  await run('dw.cloudChanges');
  check(await toastHas(/Nothing has been issued yet/), 'Cloud Changes before an issue: issue first');

  // ── Issue Set, the first ──
  await run('dw.issueSet');
  await waitModal('ISSUE SET');
  const date = await today();
  let fields = await isFields();
  check(fields[0] === '1' && fields[1] === date && fields[2] === 'ISSUED FOR REVIEW', `revision 1, today (${date}), ISSUED FOR REVIEW (${fields.slice(0, 3).join(' | ')})`);
  let rows = await isRows();
  check(rows.length === nSheets && rows.every((r) => r[0] && r[2] === 'First issue') && rows[0][1].startsWith('SD-101'), `every sheet checked as a first issue (${rows.map((r) => `${r[1]}: ${r[2]}`).join(' | ')})`);
  let chks = await isChecks();
  check(chks.length === 1 && chks[0][0] && /one PDF, bookmarked by sheet/.test(chks[0][1]), `the first issue: no cloud choice, the PDF checked (${chks.map((c) => c[1]).join(' | ')})`);
  await inModal(/^ISSUE SET$/, 'const ins = [...m.querySelectorAll(".drow input.inp")]; ins[3].value = "jd"; return true;');
  await h.shot('flow74-issue1');
  await stubPdf();
  await press(/^ISSUE SET$/, 'Issue');
  await modalGone('ISSUE SET');
  let pdf = await takePdf();
  const pages = (pdf.html.match(/<svg /g) || []).length;
  check(pages === nSheets && Array.isArray(pdf.outline) && pdf.outline.length === nSheets && pdf.outline[0] === 'SD-101 LEVEL 1 SUPPLY DUCTWORK', `the PDF: ${pages} sheet(s), bookmarked "${pdf.outline?.[0]}"`);
  check(/REV 1\.pdf$/.test(pdf.name), `named for the revision (${pdf.name})`);
  check(await toastHas(/Revision 1 issued on .*PDF saved/), 'a toast: revision 1 issued, the PDF saved');
  let st = await sheetState();
  const line1 = `1 | ${date} | ISSUED FOR REVIEW | JD`;
  check(st.revs.every((r) => r === line1) && st.rev.every((r) => r === '1'), `each sheet's DRAWING REVISIONS reads "${line1}", REV 1 (${st.revs[0]})`);
  check(st.issues.length === 1 && st.issues[0].sheets === nSheets && st.issues[0].pieces[0] > 10, `what each sheet shows is kept (${st.issues[0]?.pieces.join(', ')} pieces)`);
  let svg = await svgNow();
  check(svg.includes('>ISSUED FOR REVIEW<') && svg.includes('>DRAWING REVISIONS<'), 'the strip shows the revision line');
  // Undo and Redo
  await page.keyboard.press('Control+z');
  await wait(700);
  st = await sheetState();
  check(st.issues.length === 0 && st.revs.every((r) => !r), 'Undo takes the issue back');
  await ws(() => window.jdcad.redo());
  await wait(700);
  st = await sheetState();
  check(st.issues.length === 1 && st.revs.every((r) => r === line1), 'Redo issues it again');

  // ── the takeoff changes in TAKEOFF: a duct resized, one added ──
  const dwId = await ws(() => window.jdcad.drawingWs.drawing.id);
  const W = await ws(() => window.jdcad.drawingWs.engine.planWhole());
  const mid = [(W.ext[0] + W.ext[2]) / 2, W.ext[1] + 30];
  await ws(() => window.jdcad.setWorkspace('takeoff'));
  await wait(400);
  const runs0 = await ws(() => window.jdcad.doc.data.takeoff.job.runs.map((r) => r.id));
  const ed = await call('takeoff', { action: 'edit', op: 'duct', points: [[mid[0] - 60, mid[1]], [mid[0] + 60, mid[1]]], size: '12x8', system: 'SA', value: 120 });
  check(ed.ok, `a new duct drawn in TAKEOFF${ed.ok ? '' : `: ${ed.error}`}`);
  // a straight of another line resized
  let st1 = null, lastPcs = null;
  for (const id of runs0) {
    lastPcs = await call('takeoff', { action: 'pieces', item: `run:${id}` });
    st1 = (lastPcs.result?.pieces || []).find((p) => p.kind === 'straight' && p.size && p.size !== '20x14');
    if (st1) break;
  }
  const rz = st1 ? await call('takeoff', { action: 'edit', op: 'size', pieces: [st1.ref], size: '20x14' }) : { ok: false, error: `no straight listed (${runs0.length} lines; the last answer: ${JSON.stringify(lastPcs).slice(0, 200)})` };
  check(rz.ok, `a straight resized to 20x14${rz.ok ? '' : `: ${rz.error}`}`);
  await ws((id) => window.jdcad.drawingWs.open(id), dwId);
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing', null, { timeout: 10000 });
  await bgRead();
  await wait(900);

  // Issue Set sees it, then Cancel
  await run('dw.issueSet');
  await waitModal('ISSUE SET');
  fields = await isFields();
  rows = await isRows();
  chks = await isChecks();
  check(fields[0] === '2' && fields[2] === 'REVISED PER COMMENTS' && fields[3] === 'JD', `revision 2, REVISED PER COMMENTS, by JD as last time (${fields.join(' | ')})`);
  check(rows[0][0] && /pieces?: .*(changed|added).* since revision 1/.test(rows[0][2]), `the sheet lists what changed since revision 1 (${rows[0][2]})`);
  check(chks.some((c) => c[0] && /^Cloud what changed on the sheets issued/.test(c[1])), `Cloud what changed offered and checked (${chks.map((c) => `${c[0] ? '[x]' : '[ ]'} ${c[1]}`).join(' | ')})`);
  await h.shot('flow74-issue2-dialog');
  await press(/^ISSUE SET$/, 'Cancel');
  await modalGone('ISSUE SET');

  // ── Cloud Changes ──
  await run('dw.cloudChanges');
  check(await toastHas(/clouds? on one sheet round what changed .*revision 2 in the deltas/), 'Cloud Changes: clouds with revision 2 in the deltas');
  st = await sheetState();
  check(st.clouds.length >= 1 && st.clouds.every((c) => c.auto && c.rev === '2' && c.view), `${st.clouds.length} cloud(s) on the duct plan, revision 2`);
  check(st.clouds.some((c) => insidePoly(c.pts, mid)), 'a cloud round the new duct');
  svg = await svgNow();
  check((svg.match(/data-kind="cloud"/g) || []).length === st.clouds.length && svg.includes('class="cloud"') && svg.includes('class="delta"') && /class="rev"[^>]*>2</.test(svg), 'drawn on the sheet: scallops, a delta, the revision');
  await h.shot('flow74-clouds');
  // a close look at a cloud, as a user would zoom in
  const zoomAt = async (x, y, k) => { await ws(([a, b, f]) => { const w = window.jdcad.drawingWs, r = w.wrap.getBoundingClientRect(); w.zoomBy(f, a - r.left, b - r.top); }, [x, y, k]); await wait(600); };
  const fitBack = async () => { await ws(() => window.jdcad.drawingWs.fit()); await wait(500); };
  let z = await cloudOnScreen(st.clouds.find((c) => insidePoly(c.pts, mid)).id, 'delta');
  await zoomAt(z.x, z.y + 40, 7);
  await h.shot('flow74-clouds-zoom');
  await fitBack();

  // a cloud's own dialog: no delta
  const c0 = st.clouds[0];
  let s = await cloudOnScreen(c0.id, 'delta');
  await page.mouse.dblclick(s.x, s.y);
  await waitModal('REVISION CLOUD');
  const cv = await inModal(/^REVISION CLOUD$/, 'return [m.querySelector("input.inp").value, m.querySelector(".chk-row input").checked];');
  check(cv[0] === '2' && cv[1] === true, `double-click: REVISION CLOUD with its revision and its delta (${cv.join(', ')})`);
  await h.shot('flow74-cloud-dialog');
  await inModal(/^REVISION CLOUD$/, 'm.querySelector(".chk-row input").checked = false; return true;');
  await press(/^REVISION CLOUD$/, 'OK');
  await modalGone('REVISION CLOUD');
  await wait(500);
  st = await sheetState();
  let c1 = st.clouds.find((c) => c.id === c0.id);
  check(c1 && !c1.delta && !c1.auto, 'the delta off; the cloud is now the person\'s (Cloud Changes leaves it be)');
  // drag it by its outline
  s = await cloudOnScreen(c0.id, 'outline');
  await page.mouse.move(s.x, s.y);
  await page.mouse.down();
  await page.mouse.move(s.x + 25, s.y + 15, { steps: 5 });
  await page.mouse.move(s.x + 50, s.y + 30, { steps: 5 });
  await page.mouse.up();
  await wait(500);
  st = await sheetState();
  c1 = st.clouds.find((c) => c.id === c0.id);
  const dx = c1.pts[0][0] - c0.pts[0][0], dy = c1.pts[0][1] - c0.pts[0][1];
  check(dx > 1 && dy < -1, `dragged: it moves in the plan's inches (${dx.toFixed(1)}", ${dy.toFixed(1)}")`);

  // Revision Cloud by hand: drag a box on the plan
  await run('dw.revCloud');
  await wait(200);
  const a = await planToScreen(W.ext[0] + 24, W.ext[3] - 24), b = await planToScreen(W.ext[0] + 96, W.ext[3] - 72);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  await wait(500);
  await page.keyboard.press('Escape');
  await wait(200);
  st = await sheetState();
  const hand = st.clouds.find((c) => !c.auto && c.id !== c0.id);
  check(!!hand && hand.rev === '2' && hand.view && hand.delta, `Revision Cloud: a cloud by hand on the plan, revision 2 (${JSON.stringify(hand && { rev: hand.rev, view: !!hand.view })})`);
  // Delete and Undo
  s = await cloudOnScreen(hand.id, 'delta');
  await page.mouse.click(s.x, s.y);
  await wait(200);
  await page.keyboard.press('Delete');
  await wait(500);
  check(!(await sheetState()).clouds.some((c) => c.id === hand.id), 'Delete takes a cloud off');
  await page.keyboard.press('Control+z');
  await wait(600);
  check((await sheetState()).clouds.some((c) => c.id === hand.id), 'Undo puts it back');

  // ── Issue Set, revision 2: the clouds looked over are kept ──
  await run('dw.issueSet');
  await waitModal('ISSUE SET');
  chks = await isChecks();
  check(chks.some((c) => !c[0] && /^Cloud what changed again/.test(c[1])), `the clouds looked over are kept: "Cloud what changed again" unchecked (${chks.map((c) => `${c[0] ? '[x]' : '[ ]'} ${c[1]}`).join(' | ')})`);
  await stubPdf();
  await press(/^ISSUE SET$/, 'Issue');
  await modalGone('ISSUE SET');
  pdf = await takePdf();
  check(/REV 2\.pdf$/.test(pdf.name) && pdf.html.includes('class="cloud"') && pdf.html.includes('class="delta"'), 'the revision 2 PDF has the clouds');
  st = await sheetState();
  const line2 = `2 | ${date} | REVISED PER COMMENTS | JD`;
  check(st.revs[0] === `${line1}\n${line2}` && st.rev[0] === '2', `DRAWING REVISIONS: two lines, REV 2 (${st.revs[0].replace(/\n/g, ' / ')})`);
  check(st.issues.length === 2 && st.clouds.length >= 2 && st.clouds.every((c) => c.rev === '2'), `the clouds stay with revision 2 (${st.clouds.length})`);
  svg = await svgNow();
  check(svg.includes('>REVISED PER COMMENTS<'), 'the strip shows the second line');
  // nothing changed since revision 2
  await run('dw.cloudChanges');
  check(await toastHas(/Nothing has changed since the last issue/), 'Cloud Changes after it: nothing has changed');
  check((await sheetState()).clouds.length === st.clouds.length, 'revision 2\'s clouds stay on the sheet');
  await h.shot('flow74-issued2');
  // the strip's revisions, close up
  z = await ws(() => { const t = [...document.querySelectorAll('[data-kind="titleblock"] text')].find((e) => e.textContent === 'DRAWING REVISIONS'); if (!t) return null; const r = t.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  if (z) { await zoomAt(z.x, z.y + 12, 9); await h.shot('flow74-strip-zoom'); await fitBack(); }

  // ── the DXF ──
  const dl = page.waitForEvent('download', { timeout: 20000 });
  await run('dw.exportDxf');
  const file = await dl;
  const dxf = fs.readFileSync(await file.path(), 'utf8');
  // the DXF's group code / value pairs: each POLYLINE on REVISIONS and the bulges (42) of its vertices
  const ln = dxf.split(/\r\n/);
  const pairs = [];
  for (let i = 0; i + 1 < ln.length; i += 2) pairs.push([ln[i].trim(), ln[i + 1]]);
  let polys = 0, bulged = 0;
  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i][0] !== '0' || pairs[i][1] !== 'POLYLINE') continue;
    let j = i + 1, layer = '';
    for (; j < pairs.length && pairs[j][0] !== '0'; j++) if (pairs[j][0] === '8') layer = pairs[j][1];
    if (layer !== 'REVISIONS') continue;
    // its vertices up to SEQEND
    let b = 0;
    for (; j < pairs.length && !(pairs[j][0] === '0' && pairs[j][1] === 'SEQEND'); j++) if (pairs[j][0] === '42' && Math.abs(Number(pairs[j][1])) > 0.4) b++;
    polys++;
    if (b > 4) bulged++;
  }
  check(polys >= 3 && bulged >= 2, `Export Sheet DXF: the clouds on REVISIONS, polylines of arcs (${polys} polylines, ${bulged} with scallops; the rest deltas)`);
  const errs = h.logs.filter((l) => /error/i.test(l) && !/favicon/.test(l));
  check(!errs.length, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  console.error(e);
  console.error(h.logs.slice(-6).join('\n'));
  check(false, `exception: ${e?.message || e}`);
}
await h.close();
