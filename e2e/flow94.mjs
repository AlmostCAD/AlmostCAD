// Hangers, the shop drawing plan's update 5, part 1 (0.91.0; the roadmap's "Hangers and supports": lay the hangers out
// along the duct at the shop's spacing from SMACNA's tables, size each one, rods up to the structure, a hanger schedule
// and the counts in the takeoff list), as a user on the made-up sample set (its takeoff over its sheet) - no job's data:
//   TAKEOFF
//   - MODIFY > HANGERS: Lay Out Hangers (button), one undo step; every built duct line hung, a hanger within 2 ft of each
//     elbow; the browser's Hangers row counts them and its eye hides them; DISPLAY's Hangers too
//   - a hanger clicked in 3D: PROPERTIES (TRAPEZE HANGER: duct line, duct, rods and their lengths, strut, load, spacing,
//     placed); Along the line typed moves it there (placed by hand from then on); Delete deletes it and the check flags
//     the gap with its fix; Lay Out Again on the line puts it right, the hand-placed one kept
//   - Add Hanger: a click on a duct puts one there (the tool stays on; Esc stops)
//   - a duct line lengthened: its hangers laid out again by themselves
//   - the takeoff list's Hangers group; the CSV's hanger section
//   - Hanger Settings…: Preferences > Takeoff Standards opens at Hangers; the shop's spacing changed, laid out again at it
//   DRAWING
//   - DUCT > HANGERS: Show Hangers on the shop drawing's plan (a trapeze across its duct, a dot a rod), with Rod Lengths;
//     Edit View's Hangers; TABLES > Hanger Schedule (a row a kind, SMACNA's notes), and it follows the takeoff
//   - a hanger clicked on the sheet: its PROPERTIES; Add Hanger on the sheet
//   the AI: takeoff hangers / layout_hangers / add_hanger / move_hanger / delete_hanger, drawing_sheet table "hangers" and
//   edit_view hangers; no console errors (Save Takeoff keeping them: test/takeoff-hangers.test.mjs)
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { launch } from './harness.mjs';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';
import { FIXTURE } from '../test/helpers/hanger-tables.mjs';

const SET = fs.readFileSync(new URL('../test/fixtures/jdtakeoff/sample-set.pdf', import.meta.url));
const R = await readSet(new Uint8Array(SET), { pdfjs });
const T = designTakeoff(R, R.plans.find((p) => p.page === 2), { file: 'Sample Set.pdf' });
try { await R.set?.close?.(); } catch { /* let go */ }

const h = await launch({ hangerTables: false }); // a shop that has not entered its hanger tables yet
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const run = async (id, a) => { await page.evaluate(([i, x]) => { window.jdcad.runCommand(i, x); }, [id, a]); await wait(200); };
const settle = async () => { await wait(300); await page.waitForFunction(() => !window.jdcad.drawingWs._refreshing, null, { timeout: 30000 }); await wait(250); };
const undoTop = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const steps = () => ws(() => window.jdcad.doc.history.undoStack.length);
const hangers = () => ws(() => { const w = window.jdcad.takeoffWs; return { items: (w.job.hangers?.items || []).map((x) => ({ ...x })), list: w.hangerList.map((x) => ({ id: x.id, label: x.label, run: x.run, s: x.s, type: x.type, special: x.special || null, hand: x.hand })) }; });
const propsTitle = () => ws(() => document.querySelector('#takeoff-props .dgroup-head')?.textContent || '');
const propsText = () => ws(() => document.querySelector('#takeoff-props')?.innerText || '');
const setProp = async (label, text) => {
  const ok = await ws((l) => { const r = [...document.querySelectorAll('#takeoff-props .drow')].find((x) => x.querySelector('label')?.textContent === l); if (!r) return false; r.querySelector('.inp').setAttribute('data-t', '1'); return true; }, label);
  if (!ok) return false;
  await page.fill('#takeoff-props .inp[data-t="1"]', text);
  await page.press('#takeoff-props .inp[data-t="1"]', 'Enter');
  await ws(() => document.querySelector('#takeoff-props .inp[data-t="1"]')?.removeAttribute('data-t'));
  await wait(500);
  return true;
};
const toastText = () => ws(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '));
// a point in the takeoff's 3D, on the screen
const scr = (p) => ws((q) => { const V = window.jdcad.vp.nav.target.constructor; const s = window.jdcad.vp.toScreen(new V(...q)); const r = window.jdcad.vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
const clickAt = async (p) => { await page.mouse.move(p.x, p.y); await wait(150); await page.mouse.click(p.x, p.y); await wait(400); };
// the view close on a point (radius inches)
const lookAt = (p, rad = 48) => ws(([q, r]) => { const vp = window.jdcad.vp; const V = vp.nav.target.constructor; vp.nav.fitSphere(new V(...q), r); vp.requestRender?.(); }, [p, rad]);
const treeRow = (label) => ws((l) => { const r = [...document.querySelectorAll('.tree-row')].find((x) => x.querySelector('.tn')?.textContent === l && x.offsetParent); return r ? { badge: r.querySelector('.badge')?.textContent || '', vis: !r.querySelector('.vis')?.classList.contains('off') } : null; }, label);

try {
  // ═══════════════ TAKEOFF ═══════════════
  await run('takeoff.open');
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'the sample set\'s takeoff opens in TAKEOFF');
  await ws(async (b64) => {
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    await window.jdcad.takeoffWs.openSheet(bytes, { file: 'Sample Set.pdf', page: 2 });
  }, SET.toString('base64'));
  await call('takeoff', { action: 'all' });
  await wait(600);
  // (before: no hangers, the commands that need them off)
  const r0 = await call('takeoff', { action: 'hangers' });
  check(r0.ok && r0.result.count === 0 && /No hangers are laid out yet/.test(r0.result.note), `the AI: none laid out yet (${r0.result?.note?.slice(0, 50)})`);
  check(await ws(() => !window.jdcad.cmds.get('takeoff.hangersShow').enabled(window.jdcad)), 'Hangers (show) waits for a layout');
  check((await treeRow('Hangers')) === null, 'no Hangers row in the browser yet');

  // ── no hanger tables yet: the tools say so in plain words; the Hanger Tables window takes them in (Import, Save) ──
  {
    const toastNow = () => ws(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '));
    await run('takeoff.layoutHangers');
    check(/Enter your shop's hanger tables/.test(await toastNow()), `Lay Out Hangers refuses with no tables, in words (${(await toastNow()).slice(0, 90)})`);
    check((await hangers()).items.length === 0, 'and lays nothing out');
    const r = await call('takeoff', { action: 'layout_hangers' });
    check(!r.ok && /hanger tables/i.test(r.error || ''), `the AI is refused the same way (${(r.error || '').slice(0, 70)})`);
    await run('takeoff.hangerTables');
    const dlg = () => ws(() => { const m = [...document.querySelectorAll('.ht-modal')].pop(); return m ? { status: m.querySelector('.ht-status')?.textContent, tabs: [...m.querySelectorAll('.ht-tabs button')].map((b) => b.textContent), title: m.querySelector('.mh-title')?.textContent } : null; });
    let d = await dlg();
    check(d?.title === 'HANGER TABLES' && /No hanger tables yet/.test(d.status), `the Hanger Tables window opens and says none are in (${d?.status?.slice(0, 50)})`);
    check(d?.tabs?.join() === 'Rectangular,Round,Loads,Trapeze,Struts,Gauges and limits', `its tabs: ${d?.tabs}`);
    // a save with nothing typed is refused in a sentence, and the window stays
    await page.click('.ht-modal .modal-foot .btn.primary');
    await wait(300);
    check(await ws(() => !!document.querySelector('.ht-modal') && !!document.querySelector('.ht-problems')?.textContent.trim()), 'Save with nothing typed: the window says what is missing and stays');
    // Import: the file picker takes a hanger tables file
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.ht-modal .dw-inline .btn:has-text("Import")')]);
    await chooser.setFiles({ name: 'hanger-tables.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(FIXTURE)) });
    await wait(500);
    check(await ws(() => !document.querySelector('.ht-problems')?.textContent.trim()), 'Import: the file reads with no complaint');
    check(await ws(() => document.querySelectorAll('.ht-modal .ht-grid tbody tr, .ht-modal .ht-grid tr').length > 3), 'the Rectangular tab now holds the rows');
    await page.click('.ht-modal .ht-tabs button:has-text("Gauges and limits")');
    await wait(200);
    check(await ws(() => [...document.querySelectorAll('.ht-modal .ht-pane input')].some((i) => i.value === String(0.5))), 'the limits tab shows what was imported');
    await page.click('.ht-modal .modal-foot .btn.primary');
    await wait(500);
    check(/Hanger tables saved/.test(await toastNow()) && !(await ws(() => document.querySelector('.ht-modal'))), 'Save keeps them and closes the window');
    check(await ws(() => JSON.parse(JSON.parse(localStorage.getItem('jdcad.shopTable.hanger-tables.json'))).format === 'almostcad-hanger-tables'), 'they are kept in the settings (the page\'s storage here)');
    await run('takeoff.hangerTables');
    d = await dlg();
    check(/in force/.test(d?.status || ''), 'reopened, the window says they are in force');
    await page.keyboard.press('Escape');
    await wait(200);
    await page.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 20000 }); // (the messages above are gone before Lay Out Hangers speaks)
  }

  // ── MODIFY > HANGERS ──
  await ws(() => { const t = [...document.querySelectorAll('.tb-tabs .tb-tab')].find((x) => x.textContent === 'MODIFY'); t?.click(); });
  await wait(300);
  const grp = await ws(() => { const g = document.querySelector('.tb-group[data-group="HANGERS"]'); return g ? [...g.querySelectorAll('[data-cmd]')].map((b) => b.dataset.cmd) : null; });
  check(grp?.join() === 'takeoff.layoutHangers,takeoff.addHanger', `MODIFY > HANGERS: Lay Out Hangers, Add Hanger (${grp})`);
  await page.click('.tb-group[data-group="HANGERS"] .tb-group-label');
  await wait(250);
  const menu = await ws(() => [...document.querySelectorAll('.menu .menu-item')].map((r) => r.textContent.trim()));
  check(['Lay Out Hangers', 'Add Hanger', 'Hangers', 'Hanger Settings…'].every((w) => menu.some((t) => t.startsWith(w))), `its menu: ${menu.join(' | ')}`);
  await page.keyboard.press('Escape'); await wait(200);

  const s0 = await steps();
  await page.click('.tb-group[data-group="HANGERS"] [data-cmd="takeoff.layoutHangers"]');
  await wait(1200);
  let H = await hangers();
  const lines = await ws(() => { const w = window.jdcad.takeoffWs; return w.job.runs.filter((r) => !r.leftOut && w.isBuilt(`run:${r.id}`)).map((r) => r.id); });
  check(H.items.length > 10 && H.list.length === H.items.length, `Lay Out Hangers: ${H.items.length} hangers`);
  check((await steps()) === s0 + 1 && (await undoTop()) === 'Lay Out Hangers', `one undo step (${await undoTop()})`);
  check(/^\d+ hangers? on \d+ duct lines?/.test(await toastText()), `it says how many (${(await toastText()).slice(0, 80)})`);
  const hungLines = new Set(H.items.map((x) => x.run));
  check(lines.filter((id) => hungLines.has(id)).length >= lines.length * 0.6, `the built duct lines are hung (${hungLines.size} of ${lines.length}: a short runout held by its main needs none)`);
  // within 2 ft of each elbow (hangers.js windows): the check finds none missing after a fresh layout
  const P0 = await call('takeoff', { action: 'problems', kinds: ['hangers'] });
  check(P0.ok && !P0.result.problems.some((p) => /no hanger within 2 ft of an elbow|between hangers on/.test(p.text)), `no elbow without one near it, no gap past the spacing (${P0.result?.problems?.map((p) => p.text).slice(0, 3).join(' | ')})`);
  let row = await treeRow('Hangers');
  check(row && row.badge === String(H.items.length) && row.vis, `the browser's Hangers row counts them (${row?.badge})`);
  check(await ws(() => window.jdcad.takeoffWs.scene.hangers.children.length) === H.items.length, 'each drawn in 3D');
  await h.shot('flow94-takeoff');
  // its eye hides them, and DISPLAY's Hangers shows them again
  await ws(() => { const r = [...document.querySelectorAll('.tree-row')].find((x) => x.querySelector('.tn')?.textContent === 'Hangers' && x.offsetParent); r.querySelector('.vis').click(); });
  await wait(300);
  check(await ws(() => !window.jdcad.takeoffWs.scene.hangers.visible) && !(await treeRow('Hangers')).vis, 'the eye hides them');
  await run('takeoff.hangersShow');
  check(await ws(() => window.jdcad.takeoffWs.scene.hangers.visible), 'Hangers shows them again');

  // ── a hanger clicked: PROPERTIES ──
  const tr = await ws(() => { const w = window.jdcad.takeoffWs; const hp = w.hangerList.find((x) => x.type === 'trapeze' && !x.special && !x.hand && x.rods.length === 2); return hp ? { id: hp.id, label: hp.label, run: hp.run, s: hp.s, rod: [hp.rods[0].xy[0], hp.rods[0].xy[1], (hp.top + hp.rods[0].top) / 2], at: hp.at } : null; });
  check(!!tr, `a trapeze hanger to pick (${tr?.label} on ${tr?.run})`);
  await lookAt(tr.rod, 30);
  await wait(500);
  await clickAt(await scr(tr.rod));
  check((await propsTitle()).startsWith('TRAPEZE HANGER'), `clicked: PROPERTIES says TRAPEZE HANGER (${await propsTitle()})`);
  const pt = await propsText();
  check([tr.label, tr.run, 'Rods', 'Spacing', 'Placed'].every((w) => pt.includes(w)) && /strut/.test(pt) && /1\/4"|3\/8"/.test(pt), `its duct line, rods, strut, spacing (${pt.replace(/\s+/g, ' ').slice(0, 160)})`);
  await h.shot('flow94-props');
  // Along the line: typed, it moves there and is placed by hand
  const to = Math.round(tr.s + 18);
  check(await setProp('Along the line', String(to)), 'Along the line typed');
  H = await hangers();
  const moved = H.items.find((x) => x.id === tr.id);
  check(moved && Math.abs(moved.s - to) < 0.3 && moved.hand, `it moved to ${to} in., placed by hand (${moved?.s}, ${moved?.hand})`);
  check(/^Move H-\d+$/.test(await undoTop()), `one undo step (${await undoTop()})`);
  // Delete: it goes; the check flags the gap with Lay Out Hangers as its fix
  const beforeDel = H.items.length;
  const victims = H.list.filter((x) => x.run === tr.run && !x.hand).slice(1, 3).map((x) => x.id);
  await ws((ids) => { const m = window.jdcad.takeoffWs.mod; m.setPicks(ids.map((id) => ({ key: `hanger:${id}`, ref: { hanger: id } }))); }, victims);
  await wait(300);
  const pt2 = await propsText();
  check((await propsTitle()) === 'HANGERS' && /Picked\s*2/.test(pt2) && pt2.includes(tr.run), `two picked: PROPERTIES of both (${pt2.replace(/\s+/g, ' ').slice(0, 80)})`);
  await page.keyboard.press('Delete');
  await wait(800);
  H = await hangers();
  check(H.items.length === beforeDel - 2 && (await undoTop()) === 'Delete 2 hangers', `Delete: two gone, one undo step (${await undoTop()})`);
  const gap = (await call('takeoff', { action: 'problems', kinds: ['hangers'] })).result.problems.find((p) => new RegExp(`between hangers on ${tr.run}`).test(p.text));
  check(!!gap, `the check flags the gap (${gap?.text})`);
  // Lay Out Again from its PROPERTIES puts it right, the hand-placed one kept
  await ws((id) => { const m = window.jdcad.takeoffWs.mod; m.setPicks([{ key: `hanger:${id}`, ref: { hanger: id } }]); }, tr.id);
  await wait(300);
  await ws(() => [...document.querySelectorAll('#takeoff-props button')].find((b) => b.textContent.includes('Lay Out Again'))?.click());
  await wait(1000);
  H = await hangers();
  check(H.items.some((x) => x.id === tr.id && x.hand && Math.abs(x.s - to) < 0.3), 'Lay Out Again: the hand-placed one kept where it was put');
  check(!(await call('takeoff', { action: 'problems', kinds: ['hangers'] })).result.problems.some((p) => new RegExp(`between hangers on ${tr.run}`).test(p.text)), 'and the gap is gone');
  await page.keyboard.press('Escape'); await wait(200);

  // ── Add Hanger: a click on a duct ──
  const st = await ws(() => { const w = window.jdcad.takeoffWs; for (const k of w.order) { if (!k.startsWith('run:')) continue; const p = w.tm.item(k).pieces.find((x) => x.kind === 'straight' && !x.riser && !x.drop && Math.hypot(x.b[0] - x.a[0], x.b[1] - x.a[1]) > 72); if (p) return { run: p.run, at: p.a.map((a, i) => a + (p.b[i] - a) * 0.5), top: p.a[2] + (p.size.d || p.size.w) / 2 }; } return null; });
  check(!!st, `a straight to hang (${st?.run})`);
  const n0 = (await hangers()).items.length;
  await run('takeoff.addHanger');
  check(/Click on a duct where a hanger goes/.test(await ws(() => document.querySelector('#hint, .hint, .status-hint')?.textContent || window.jdcad.takeoffWs.mod.tool?.hintText || '')), 'Add Hanger asks for a click on a duct');
  await lookAt([st.at[0], st.at[1], st.at[2]], 60);
  await wait(500);
  await clickAt(await scr([st.at[0], st.at[1], st.top]));
  H = await hangers();
  const added = H.items.find((x) => x.hand && x.run === st.run && !(x.id === tr.id));
  check(H.items.length === n0 + 1 && added, `a click puts one there, placed by hand (${added?.id})`);
  check(/^Hanger on /.test(await undoTop()), `one undo step (${await undoTop()})`);
  check(await ws(() => !!window.jdcad.takeoffWs.mod.tool), 'the tool stays on for the next one');
  await page.keyboard.press('Escape'); await wait(300);
  check(await ws(() => !window.jdcad.takeoffWs.mod.tool), 'Esc stops it');

  // ── a duct line edited: its hangers laid out again by themselves ──
  // (a line's last straight lengthened 10 ft at its far end: PROPERTIES > Length, the AI's edit length)
  const longLine = await ws(() => {
    const w = window.jdcad.takeoffWs;
    for (const r of w.job.runs) {
      if (!['cap', 'open'].includes(r.end?.k) || w.job.hangers.items.some((x) => x.run === r.id && x.hand) || !w.job.hangers.items.some((x) => x.run === r.id)) continue;
      const pcs = w.tm.item(`run:${r.id}`)?.pieces || [];
      const last = [...pcs].reverse().find((x) => x.kind === 'straight' && !x.riser && !x.drop);
      if (last) return { id: r.id, seg: last.seg, len: Math.hypot(last.b[0] - last.a[0], last.b[1] - last.a[1]) };
    }
    return null;
  });
  if (check(!!longLine, `a duct line with a free end to lengthen (${longLine?.id})`)) {
    const before = (await hangers()).items.filter((x) => x.run === longLine.id).map((x) => x.s);
    const r = await call('takeoff', { action: 'pieces', item: `run:${longLine.id}` });
    const ref = r.result?.pieces?.filter((x) => x.kind === 'straight').at(-1)?.ref;
    const e = await call('takeoff', { action: 'edit', op: 'length', pieces: [ref], value: Math.round(longLine.len + 120) });
    await wait(900);
    const after = (await hangers()).items.filter((x) => x.run === longLine.id).map((x) => x.s).sort((a, b) => a - b);
    check(e.ok && after.length >= before.length && after.at(-1) > Math.max(...before) + 60, `${longLine.id} 10 ft longer: its hangers laid out again to its new end by themselves (${e.error || `${before.length} → ${after.length}, last at ${Math.round(after.at(-1))} in.`})`);
  }

  // ── the takeoff list and the CSV ──
  const list = await ws(() => { const w = window.jdcad.takeoffWs; return w.listRows ? w.listRows() : null; });
  const L2 = await call('takeoff', { action: 'state' });
  check(L2.ok, 'state');
  const csv = await ws(() => window.jdcad.takeoffWs.csvText());
  check(/\r\nHangers,Trapeze,/.test(csv) && /\r\nHangers,Threaded rod,/.test(csv), 'the takeoff list: the Hangers group (trapezes, rod)');
  check(/\r\nHanger,Line,Along the line,Duct,Hanger,Rod,Rod lengths,Trapeze or strap,Load \(lb\),Note\r\nH-1,/.test(csv), 'the CSV: a row a hanger for the crew');
  void list;

  // ── Hanger Settings…: Preferences at Hangers; the spacing changed ──
  await run('takeoff.hangerSettings');
  await page.waitForFunction(() => !!document.querySelector('.modal [data-sec="hangers"]'), null, { timeout: 10000 });
  await wait(600);
  const vis = await ws(() => { const s = document.querySelector('.modal [data-sec="hangers"]'); const b = s.closest('.modal-body, .prefs-body, .modal').getBoundingClientRect(); const r = s.getBoundingClientRect(); return r.top >= b.top - 2 && r.top < b.bottom; });
  check(vis, 'Hanger Settings… opens Takeoff Standards at Hangers');
  await h.shot('flow94-settings');
  // (Rectangular spacing: SMACNA Table 5-1's columns, 10, 8, 5 or 4 ft)
  const opts = await ws(() => { const r = [...document.querySelectorAll('.modal .drow')].find((x) => x.querySelector('label')?.textContent === 'Rectangular spacing'); const s = r?.querySelector('select'); if (!s) return null; const o = [...s.options].map((x) => x.value); s.value = '5'; s.dispatchEvent(new Event('change')); return o; });
  check(opts?.join() === '10,8,5,4', `Rectangular spacing: Table 5-1's columns (${opts})`);
  await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'PREFERENCES'); [...m.querySelectorAll('.modal-foot button')].find((b) => b.textContent.trim() === 'OK')?.click(); });
  await wait(900);
  check(await ws(() => window.jdcad.prefs?.takeoff?.std?.hangers?.rectSpacingFt === 5 && window.jdcad.takeoffWs.std?.hangers?.rectSpacingFt === 5), 'set to 5 ft: kept in Takeoff Standards');
  await page.click('.tb-group[data-group="HANGERS"] [data-cmd="takeoff.layoutHangers"]');
  await wait(1200);
  const five = await call('takeoff', { action: 'hangers' });
  const gaps5 = (() => { const by = {}; for (const x of five.result?.hangers || []) (by[x.line] ||= []).push(x); return Object.values(by).flatMap((l) => l.filter((x) => x.type !== 'band').sort((a, b) => a.along_in - b.along_in).slice(1).map((x, i, a) => x.along_in - (i ? a[i - 1] : l.filter((y) => y.type !== 'band').sort((p, q) => p.along_in - q.along_in)[0]).along_in)); })();
  check(five.ok && five.result.rules.rectangular.spacing_in === 60 && gaps5.every((g) => g <= 60.5) && !five.result.problems.some((p) => /between hangers/.test(p.text)), `laid out again at 5 ft (${five.result?.rules?.rectangular?.spacing_in} in.; the widest gap ${Math.max(...gaps5)} in.)`);

  // ── the AI ──
  const A = await call('takeoff', { action: 'hangers', item: `run:${tr.run}` });
  const one = A.result?.hangers?.find((x) => x.id === tr.id);
  check(A.ok && A.result.hangers.every((x) => x.line === tr.run) && one?.placed_by_hand && one.type === 'trapeze' && one.rods.length === 2 && one.rods.every((r) => /"$/.test(r.diameter) && r.length_in > 0) && one.trapeze?.member && one.load_lb > 0, `the AI lists a line's hangers (${JSON.stringify(one)?.slice(0, 180)})`);
  check(/SMACNA/.test(A.result.note) && A.result.rules.round.type === 'band', 'with the rules and where they come from');
  const ad = await call('takeoff', { action: 'add_hanger', item: `run:${tr.run}`, value: 30 });
  check(ad.ok && ad.result.added?.placed_by_hand && Math.abs(ad.result.added.along_in - 30) < 0.3, `add_hanger at 30 in. along (${ad.error || ad.result.added?.hanger})`);
  const far = await call('takeoff', { action: 'add_hanger', item: `run:${tr.run}`, point: [tr.at[0] + 400, tr.at[1] + 400] });
  check(!far.ok && /inches off/.test(far.error), `a point far off the line refused (${far.error?.slice(0, 70)})`);
  const mv = await call('takeoff', { action: 'move_hanger', key: ad.result.added.hanger, value: 40 });
  check(mv.ok && Math.abs(mv.result.moved.along_in - 40) < 0.3, `move_hanger (${mv.error || mv.result.moved.along_in})`);
  const off = await call('takeoff', { action: 'move_hanger', key: ad.result.added.hanger, value: 99999 });
  check(!off.ok && /is off/.test(off.error), `off the line's end refused (${off.error?.slice(0, 60)})`);
  const dl = await call('takeoff', { action: 'delete_hanger', key: mv.result.moved.hanger });
  check(dl.ok && dl.result.deleted && !(await hangers()).items.some((x) => x.id === ad.result.added.id), `delete_hanger (${dl.error || dl.result.deleted})`);
  const nope = await call('takeoff', { action: 'delete_hanger', key: 'H-9999' });
  check(!nope.ok && /no hanger of the takeoff/.test(nope.error), 'an unknown hanger refused');
  const lay = await call('takeoff', { action: 'layout_hangers', item: `run:${tr.run}` });
  check(lay.ok && lay.result.lines === 1 && lay.result.hung > 0 && lay.result.hangers.every((x) => x.line === tr.run), `layout_hangers on one line (${lay.error || lay.result.hung})`);
  check(lay.result.hung === (await hangers()).items.filter((x) => x.run === tr.run).length, 'its answer counts that line\'s');

  // ═══════════════ DRAWING ═══════════════
  await run('drawing.newShop');
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === 'NEW SHOP DRAWING'), null, { timeout: 15000 });
  await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'NEW SHOP DRAWING'); [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === 'OK')?.click(); });
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.drawing?.shop, null, { timeout: 30000 });
  await page.waitForFunction(() => { const w = window.jdcad.drawingWs; return w.sheet && [...(w.viewData?.values() || [])].every((d) => !d?.bgPending); }, null, { timeout: 60000 });
  await settle();
  // (the plan's symbol lines: the hangers drawn join them; its texts: the rod lengths)
  const plan = () => ws(() => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.type === 'plan'); const d = w.viewData.get(v.id); return { id: v.id, hangers: v.hangers || 'off', symbols: (d?.curves?.symbol || []).length, texts: (d?.texts || []).filter((t) => t.kind === 'hanger').length }; });
  let PL = await plan();
  const sym0 = PL.symbols;
  check(PL.hangers === 'off' && PL.texts === 0, 'a new shop drawing\'s plan: hangers not shown');
  await page.locator('.tb-tab', { hasText: 'DUCT' }).first().click(); await wait(250);
  const dg = await ws(() => { const g = document.querySelector('.tb-group[data-group="HANGERS"]'); return g ? [...g.querySelectorAll('[data-cmd]')].map((b) => b.dataset.cmd) : null; });
  check(dg?.join() === 'dw.layoutHangers,dw.addHanger,dw.hangersShow', `DUCT > HANGERS: Lay Out Hangers, Add Hanger, Show Hangers (${dg})`);
  await page.click('.tb-group[data-group="HANGERS"] [data-cmd="dw.hangersShow"]');
  await settle();
  PL = await plan();
  const nh = (await hangers()).items.length;
  check(PL.hangers === 'on' && PL.symbols >= sym0 + nh && PL.texts === 0, `Show Hangers: each drawn on the plan (${PL.symbols - sym0} lines for ${nh} hangers: a strut or band and a ring a rod)`);
  check((await undoTop()) === 'Show Hangers', 'its undo step');
  await run('dw.hangerLengths');
  await settle();
  PL = await plan();
  check(PL.hangers === 'lengths' && PL.texts > 0, `with Rod Lengths: a length beside each (${PL.texts})`);
  const svg = await ws(() => ({ texts: document.querySelectorAll('#dw-svg .hangertext, .dw-sheet .hangertext, svg .hangertext').length }));
  check(svg.texts > 0, `drawn on the sheet (${svg.texts} lengths)`);
  // Edit View has Hangers
  await run('drawing.editItem', { id: PL.id });
  await page.waitForFunction(() => [...document.querySelectorAll('.modal .mh-title')].some((x) => /^EDIT VIEW/.test(x.textContent)), null, { timeout: 10000 }).catch(() => {});
  const ev = await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => /EDIT VIEW/.test(x.querySelector('.mh-title')?.textContent || '')); if (!m) return null; const r = [...m.querySelectorAll('.drow, .prow, tr, label')].find((x) => /^Hangers/.test(x.textContent.trim())); const s = r?.querySelector('select') || r?.parentElement?.querySelector('select'); return s ? { value: s.value, options: [...s.options].map((o) => o.value) } : { found: !!r }; });
  check(ev?.value === 'lengths' && ev.options.join() === 'off,on,lengths', `Edit View's Hangers (${JSON.stringify(ev)})`);
  await ws(() => { const m = [...document.querySelectorAll('.modal')].at(-1); [...(m?.querySelectorAll('.modal-foot button') || [])].find((b) => b.textContent.trim() === 'Cancel')?.click(); });
  await wait(300);
  // TABLES > Hanger Schedule
  await run('dw.hangerSchedule');
  await wait(300);
  await ws(() => { const w = window.jdcad.drawingWs; const t = w.tool; if (t?.down) t.down([20, 2]); });
  await settle();
  const tb = await ws(() => { const w = window.jdcad.drawingWs; const t = w.sheet.tables.find((x) => x.kind === 'hangers'); const m = w.sheetModel().tables.find((x) => x.id === t?.id); return t ? { id: t.id, title: m?.title, rows: (m?.rows || []).map((r) => r.duct), note: m?.note || '' } : null; });
  check(tb && tb.title === 'HANGER SCHEDULE' && tb.rows.length >= 1 && /RECTANGULAR|ROUND/.test(tb.rows[0]) && /SMACNA/.test(tb.note), `TABLES > Hanger Schedule placed (${tb?.rows?.join(' | ')})`);
  check(/^Hanger schedule$/i.test(await undoTop()), `one undo step (${await undoTop()})`);
  await h.shot('flow94-sheet');
  // the AI: one a sheet; edit_view hangers
  const t2 = await call('drawing_sheet', { action: 'table', kind: 'hangers' });
  check(!t2.ok && /has a hanger schedule already/.test(t2.error), `the AI: a second one refused (${t2.error?.slice(0, 60)})`);
  const e1 = await call('drawing_sheet', { action: 'edit_view', view: PL.id, hangers: 'on' });
  check(e1.ok && e1.result.changed && e1.result.view.hangers === 'on', `edit_view hangers "on" (${e1.error || e1.result.view.hangers})`);
  const e2 = await call('drawing_sheet', { action: 'edit_view', view: PL.id, hangers: 'sideways' });
  check(!e2.ok && /"off", "on"/.test(e2.error), 'a wrong value refused');
  await settle();
  // the schedule follows the takeoff: the shop's spacing back to 8 ft and laid out again, its rows say 8'-0"
  const rowsOf = () => ws((id) => (window.jdcad.drawingWs.sheetModel().tables.find((x) => x.id === id)?.rows || []).map((r) => `${r.duct}|${r.spacing}|${r.count}`), tb.id);
  const before = await rowsOf();
  check(before.some((r) => /^RECTANGULAR.*\|5'-0" MAX\|/.test(r)), `its rectangular rows at 5 ft (${before.join(' ; ')})`);
  await ws(() => { const p = window.jdcad.prefs; p.takeoff = { ...(p.takeoff || {}), std: { ...(p.takeoff?.std || {}), hangers: { ...(p.takeoff?.std?.hangers || {}), rectSpacingFt: 8 } } }; window.jdcad.applyPrefs(); });
  await wait(500);
  await page.locator('.tb-tab', { hasText: 'DUCT' }).first().click(); await wait(250);
  await page.click('.tb-group[data-group="HANGERS"] [data-cmd="dw.layoutHangers"]');
  await settle();
  const after = await rowsOf();
  check(after.some((r) => /^RECTANGULAR.*\|8'-0" MAX\|/.test(r)) && !after.some((r) => /5'-0" MAX/.test(r)), `DUCT > HANGERS > Lay Out Hangers at 8 ft: the schedule follows (${after.join(' ; ')})`);
  check((await undoTop()) === 'Lay Out Hangers', 'one undo step, the takeoff\'s');

  // a hanger clicked on the sheet: its PROPERTIES
  const hs = await ws(() => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.type === 'plan'); const X = w.xfs.get(v.id); const hp = window.jdcad.takeoffWs.hangerList.find((x) => x.type === 'trapeze' && !x.off); if (!hp || !X) return null; const P = X.P([hp.at[0], hp.at[1]]); w.zoomToPaper(P, 2.5); return { id: hp.id, label: hp.label, xy: hp.at.slice(0, 2), n: hp.axis ? [-hp.axis[1], hp.axis[0]] : [0, 1], half: (hp.member?.len || 20) / 2 }; });
  check(!!hs, `a hanger on the sheet (${hs?.label})`);
  await wait(600);
  // a point on its strut line, past the duct's side: [xy + n * (half)] in plan
  const sp = await ws((q) => { const w = window.jdcad.drawingWs; const v = w.sheet.views.find((x) => x.type === 'plan'); const X = w.xfs.get(v.id); const p = [q.xy[0] + q.n[0] * (q.half + 1), q.xy[1] + q.n[1] * (q.half + 1)]; return w.toClient(X.P(p)); }, hs);
  if (check(!!sp, 'its strut\'s end on the screen')) {
    await page.mouse.move(sp.x, sp.y); await wait(200); await page.mouse.click(sp.x, sp.y); await wait(600);
    const pick = await ws(() => (window.jdcad.takeoffWs.mod.picks || []).map((p) => p.key));
    const title = await ws(() => [...document.querySelectorAll('.dgroup-head')].map((x) => x.textContent).find((t) => /HANGER/.test(t)) || '');
    check(pick.some((k) => k === `hanger:${hs.id}`) && /TRAPEZE HANGER/.test(title), `clicked on the sheet: the hanger picked, its PROPERTIES (${pick.join(',')}; ${title})`);
    await h.shot('flow94-sheet-pick');
    // its tip names it
    await page.mouse.move(sp.x + 1, sp.y); await wait(900);
    const tip = await ws(() => { const n = [...document.querySelectorAll('.tt-title')].find((x) => x.closest('.show')); return n ? `${n.textContent} | ${n.parentElement.querySelector('.tt-desc')?.textContent || ''}` : ''; });
    check(new RegExp(`^${hs.label} · Trapeze hanger \\| on \\S+ · `).test(tip), `pointed at: its tip names it (${tip})`);
    // Delete on the sheet deletes it
    const n1 = (await hangers()).items.length;
    await page.keyboard.press('Delete'); await wait(800);
    check((await hangers()).items.length === n1 - 1 && !(await hangers()).items.some((x) => x.id === hs.id) && /^Delete H-\d+$/.test(await undoTop()), `Delete on the sheet: it goes, one undo step (${await undoTop()})`);
    await page.keyboard.press('Control+z'); await wait(800);
    check((await hangers()).items.some((x) => x.id === hs.id), 'Undo brings it back');
    await page.keyboard.press('Escape'); await wait(200);
  }

  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools|Download the React|GPU stall|swiftshader|WebGL/i.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
