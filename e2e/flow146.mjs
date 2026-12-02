// 0.118.0 B6: the AI-skill writers' MANUFACTURE and modeling bugs, through the real tools and the Tool Library.
//   - a made-up plate 6 x 4 x 1 with a sharp-cornered 2 x 1.5 pocket 1/2 deep
//   - cam create_setup: a WCS point, origin, level or a stock mode not in the list is refused with the list (it was
//     kept and the default used)
//   - a 2D Contour on the pocket's walls, the control's compensation and the computer's: no gouge in Generate or
//     Simulate, the pass comes on in the middle of a side (it started on the front-left corner and cut the wall)
//   - post on GRBL with the control's compensation: refused with the fix; a .pdf path: each kind named once
//   - the setup sheet reads "Z up (+Z)" (it read "Z Z up (+Z)")
//   - a My Tools tool removed (AI and the Tool Library's Delete): the operations that run it keep its feeds (same time)
//   - describe_command derive / insert.design: answered at once with the tool that takes a path (it hung on a file
//     window)
//   - document open of a .pdf: every kind that opens is named
//   - config_list: each configuration's part number with its own values
import { launch } from './harness.mjs';

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
const dlgTitle = async () => { await page.waitForFunction(() => !!document.querySelector('.cmd-dialog .fp-title'), null, { timeout: 15000 }).catch(() => {}); return ev(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim() || null); };
const row = (label) => `.cmd-dialog .drow:has(> label[title="${label}"])`;
const pick = (label, value) => page.selectOption(`${row(label)} select`, value);
const toasts = [];
await page.exposeFunction('noteToast', (t) => toasts.push(t));
await ev(() => new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList?.contains('toast')) window.noteToast(n.textContent); }).observe(document.body, { childList: true, subtree: true }));
const desk = () => ev(() => {
  window.__files = []; window.__prints = [];
  const own = {
    writeFile: async ({ path, data }) => { window.__files.push({ path, data }); return { path, size: data.length }; },
    printPdfTo: async (job) => { window.__prints.push(job); return { path: job.path, size: job.html.length }; },
  };
  window.jdcadHost = new Proxy({}, { get: (_t, k) => own[k] || (async () => null) });
});
const browserAgain = () => ev(() => { delete window.jdcadHost; });
const errOf = (r) => r.error || (r.ok ? '' : JSON.stringify(r));
// the pocket's walls where the program is (the stock's top front-left corner: the 1/8 side stock)
const W = { x0: 0.875, x1: 2.875, y0: 1.375, y1: 2.875 };
const movesOf = (name) => ev((n) => { const w = window.jdcad.camWs; const op = window.jdcad.doc.data.cam.setups.flatMap((s) => s.ops).find((o) => o.name === n); return JSON.parse(JSON.stringify(w.paths.get(op.id)?.result?.moves || [])); }, name);

try {
  // ---------------------------------------------------------------- the made-up plate
  const sk = await call('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', corner: [0, 0], size: [6, 4] }, { type: 'rectangle', corner: [0.75, 1.25], size: [2, 1.5] }] });
  const regions = sk.result?.regions || [];
  const outer = regions.reduce((a, r, i) => (r.area > (regions[a]?.area ?? -1) ? i : a), 0);
  const pocket = regions.findIndex((r) => Math.abs(r.area - 3) < 1e-6);
  const e1 = await call('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1', region: outer }, d1: '1 in', op: 'new' } });
  const e2 = await call('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1', region: pocket }, d1: '1/2 in', op: 'join' } });
  check(sk.ok && e1.ok && e2.ok && pocket >= 0, `a plate with a 1/2" deep sharp-cornered pocket (${errOf(sk) || errOf(e1) || errOf(e2)})`);

  // ---------------------------------------------------------------- 20: setup words checked
  const bad = [
    [{ wcs: { point: 'middle-left' } }, /^wcs\.point: one of front-left, front, front-right, left, center, right, back-left, back, back-right$/],
    [{ wcs: { level: 'upper' } }, /^wcs\.level: one of top, middle, bottom$/],
    [{ wcs: { origin: 'part' } }, /^wcs\.origin: one of stock, model/],
    [{ stock: { mode: 'cube' } }, /^stock\.mode: one of box, cylinder, body$/],
    [{ stock: { mode: 'body' } }, /^stock\.body: name the body the stock is/],
  ];
  for (const [o, re] of bad) {
    const r = await call('cam', { action: 'create_setup', ...o });
    check(!r.ok && re.test(r.error), `create_setup ${JSON.stringify(o)} refused with the list (${r.error})`);
  }
  const lathe = await call('cam', { action: 'create_setup', kind: 'turn', wcs: { level: 'top' } });
  check(!lathe.ok && /wcs\.level: a lathe's origin is on the spindle's axis: set wcs\.origin \(model-front, stock-front, model-back\)/.test(lathe.error), `a lathe has no box level (${lathe.error})`);
  check((await ev(() => window.jdcad.doc.data.cam?.setups?.length || 0)) === 0, 'nothing kept from the refused calls');
  const su = await call('cam', { action: 'create_setup', name: 'Plate', wcs: { point: 'front-left', level: 'top' }, stock: { mode: 'box', side: 0.125, top: 0.05, bottom: 0 } });
  check(su.ok, `the setup made (${errOf(su)})`);

  // ---------------------------------------------------------------- 17: contour on the pocket's walls, both compensations
  const floor = [{ body: 'Body1', face: { normal: [0, 0, 1], near: [1.75, 2, 0.5] } }];
  for (const comp of ['control', 'computer']) {
    const name = `Walls ${comp}`;
    const r = await call('cam', { action: 'add_operation', setup: 'Plate', type: 'contour2d', tool: 'em-250', faces: floor, params: { comp }, name });
    check(r.ok && !r.result.errors && r.result.moves > 0, `${name}: generated with no move into the model (${errOf(r) || JSON.stringify(r.result.errors)})`);
    const mv = await movesOf(name);
    const i = mv.findIndex((m) => m.f === 'cut');
    const p = mv[i - 1] || {};
    const corner = Math.min(...[[W.x0, W.y0], [W.x1, W.y0], [W.x0, W.y1], [W.x1, W.y1]].map(([x, y]) => Math.hypot(p.x - x, p.y - y)));
    check(i > 0 && corner > 0.5, `${name}: the pass comes on mid-side, ${corner.toFixed(3)}" from the nearest corner (at ${p.x?.toFixed(3)}, ${p.y?.toFixed(3)})`);
    const inside = mv.filter((m) => m.k === 'feed' && m.z < -0.4).every((m) => m.x > W.x0 - 1e-3 && m.x < W.x1 + 1e-3 && m.y > W.y0 - 1e-3 && m.y < W.y1 + 1e-3);
    check(inside, `${name}: every move at the floor inside the pocket`);
  }
  const sim = await call('cam', { action: 'simulate', setup: 'Plate' });
  const gouges = (sim.result?.collisions || []).filter((c) => c.kind === 'gouge');
  check(sim.ok && gouges.length === 0 && sim.result.stock_left.max_gouge <= 0.002, `Simulate: no gouge, most gouged ${sim.result?.stock_left?.max_gouge} (${JSON.stringify(gouges.slice(0, 2))})`);

  // ---------------------------------------------------------------- 18 and 21: the posts
  const grbl = await call('cam', { action: 'post', setup: 'Plate', post: 'grbl' });
  check(!grbl.ok && /The GRBL \(router\) post has no cutter compensation \(G41 \/ G42\): Walls control has Compensation set to In control or Wear\. Set Compensation to In computer, or pick another post/.test(grbl.error), `GRBL refuses the control's compensation with the fix (${grbl.error})`);
  const fanuc = await call('cam', { action: 'post', setup: 'Plate', post: 'fanuc' });
  check(fanuc.ok && /G41 D03/.test(fanuc.result.text), 'Fanuc writes G41');
  const pdf = await call('cam', { action: 'post', setup: 'Plate', path: 'C:\\Jobs\\plate.pdf' });
  check(!pdf.ok && pdf.error === 'path: a .nc or .ngc or .tap or .txt file (not .pdf)', `the path refusal names each kind once (${pdf.error})`);
  await desk();
  const sheet = await call('cam', { action: 'setup_sheet', setup: 'Plate', path: 'C:\\Jobs\\plate.pdf' });
  const job = (await ev(() => window.__prints))[0];
  check(sheet.ok && /Z up \(\+Z\)/.test(job?.html || '') && !/Z Z up/.test(job?.html || ''), `the setup sheet says "Z up (+Z)" once (${errOf(sheet)})`);
  await browserAgain();

  // ---------------------------------------------------------------- 19: a tool taken out of My Tools
  const mk = (id, number) => ({ id, number, type: 'flat', desc: `Flat end mill ${number}`, d: 0.25, flutes: 3, fluteLen: 0.75, len: 2.5, stickout: 1.25, corner: 0, material: 'carbide', holder: 'collet' });
  const s1 = await call('cam', { action: 'save_tool', tool: mk('mytool1', 7), feeds: { aluminum: { sfm: 300, chip: 0.0005 } } });
  const o1 = await call('cam', { action: 'add_operation', setup: 'Plate', type: 'contour2d', tool: 'mytool1', faces: floor, name: 'Slow walls' });
  const t1 = o1.result?.time_s;
  check(s1.ok && o1.ok && t1 > 0, `an operation on a My Tools tool with its own feeds (${t1} s; ${errOf(s1) || errOf(o1)})`);
  const rm = await call('cam', { action: 'remove_tool', tool: 'mytool1' });
  check(rm.ok && rm.result.kept_in_operations?.includes('Slow walls'), `remove_tool says which operations keep it (${JSON.stringify(rm.result || rm.error)})`);
  const g = await call('cam', { action: 'generate', setup: 'Plate', operations: ['Slow walls'], force: true });
  const t2 = g.result?.operations?.[0]?.time_s;
  check(g.ok && t2 === t1, `generated again: the same time, its own feeds kept (${t1} s -> ${t2} s; it fell to the table's before)`);
  check(await ev(() => !!window.jdcad.doc.data.cam.tools.mytool1?.feeds?.aluminum), 'the design\'s copy of the tool holds its feeds');
  // the same from the Tool Library's Delete
  await call('cam', { action: 'save_tool', tool: mk('mytool2', 8), feeds: { aluminum: { sfm: 280, chip: 0.0006 } } });
  const o2 = await call('cam', { action: 'add_operation', setup: 'Plate', type: 'contour2d', tool: 'mytool2', faces: floor, name: 'Second walls' });
  await ev(() => window.jdcad.setWorkspace('manufacture'));
  await wait(400);
  await page.click('.tb-big[data-cmd="cam.tools"], .tb-btn[data-cmd="cam.tools"]');
  await wait(500);
  check(await dlgTitle() === 'TOOL LIBRARY', 'the Tool Library opens');
  await pick('Tool', 'mine:mytool2');
  await wait(200);
  await page.click('.cmd-dialog button:has-text("Delete")');
  await wait(200);
  await page.click('.cmd-dialog .fpanel-foot .btn.primary');
  await wait(800);
  check(toasts.some((t) => /^My Tools saved: 0 tools\. Second walls keeps its tool and feeds in this design$/.test(t)), `the toast says Second walls keeps its tool (${toasts.slice(-1)})`);
  const g2 = await call('cam', { action: 'generate', setup: 'Plate', operations: ['Second walls'], force: true });
  check(o2.ok && g2.result?.operations?.[0]?.time_s === o2.result.time_s, `Second walls runs as before (${o2.result?.time_s} s -> ${g2.result?.operations?.[0]?.time_s} s)`);
  await ev(() => window.jdcad.setWorkspace('design'));
  await wait(300);

  // ---------------------------------------------------------------- 24: describe_command on a command that asks for a file
  for (const [command, re] of [['derive', /Derive asks for a design file in a file window before its dialog opens, so it cannot be opened here: use the component tool's action "derive" \(path/], ['insert.design', /use the component tool's action "insert_design" \(path/]]) {
    const t0 = Date.now();
    const r = await Promise.race([call('describe_command', { command }), new Promise((res) => setTimeout(() => res({ ok: false, error: 'no answer in 20 s' }), 20000))]);
    check(!r.ok && re.test(r.error) && Date.now() - t0 < 15000, `describe_command ${command}: answered at once (${r.error})`);
  }
  const st = await call('get_state');
  check(st.ok, 'the next call answers (nothing left waiting on a file window)');

  // ---------------------------------------------------------------- 29: open a PDF
  const op = await call('document', { action: 'open', path: 'C:\\Jobs\\set.pdf' });
  check(!op.ok && /^path: a \.pdf file does not open as a design\. Open a design \(\.ac3d, \.jdcad\) or a STEP, IGES, BREP, STL, OBJ or 3MF file; a PDF drawing set opens in AlmostPDF \(the almostpdf tool\)$/.test(op.error), `document open .pdf names every kind that opens (${op.error})`);

  // ---------------------------------------------------------------- 30: each row's own part number
  await call('set_parameter', { name: 'W', expression: '24 in' });
  await call('document', { action: 'config_add' });
  const col = await call('document', { action: 'config_column', aspect: 'parameter', targets: ['W'] });
  await call('document', { action: 'config_add', name: 'Wide' });
  await call('document', { action: 'config_set', name: 'Wide', cells: { W: '36 in', 'part number': 'P-{W}' } });
  const first = await ev(() => window.jdcad.doc.data.configs.rows[0].name);
  await call('document', { action: 'config_set', name: first, column: 'part number', value: 'P-{W}' });
  const list = await call('document', { action: 'config_list' });
  const pns = (list.result?.configurations || []).map((r) => r.part_number_now);
  check(col.ok && list.ok && pns.join(',') === 'P-24,P-36', `config_list: each row's part number with its own W (${pns.join(', ')}; ${errOf(col) || errOf(list)})`);

  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools|GPU stall|WebGL/.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (err) {
  check(false, `driver: ${err.stack || err}`);
  console.log(h.logs.slice(0, 5).join('\n'));
} finally {
  await h.close();
}
