// 0.118.0 (B4, parts and bodies), through the real AI tools and the GUI, checking where things land:
//   - a heavy hex structural bolt (A325) through a made-up 6 ft x 4 ft skid's 1/4 in deck: fit to its 13/16 hole, F436
//     washers and a heavy hex nut; Offset 1/4 lifts the head and its washer, the nut and its washer stay under the deck,
//     and the length grows by the offset; the drawing's parts list reads "3/4-10 x 1-3/4 HEAVY HEX STRUCTURAL BOLT, F3125
//     A325"; a cap screw's nut ("hex") is refused for a structural bolt with the choices;
//   - Insert Part with a structural bolt: FASTENER STACK offers Hardened Washer (F436) and Heavy Hex Nut, no Lock Washer,
//     and a cap screw's choices come back with a cap screw;
//   - four lifting lugs (three alike, one longer), named LIFTING LUG ... (4): one row of 3 and one of 1 in the bill of
//     materials and the drawing's parts list; a Part Number (rename part_number, and the body Properties dialog's Part
//     Number field) groups two bodies, the parts list grows a PART NUMBER column with the number in it, the BOM CSV has
//     it, undo takes it back;
//   - STEP export names each part as the browser does; interference names each body with its id and component.
import fs from 'node:fs';
import { launch } from './harness.mjs';

const h = await launch({ width: 1600, height: 960 });
const { page, check } = h;
const wait = (ms) => page.waitForTimeout(ms);
const ev = (fn, arg) => page.evaluate(fn, arg);
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
const ok = async (m, p, label = m) => { const r = await call(m, p); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const near = (a, b, tol = 2e-3) => Number.isFinite(a) && Math.abs(a - b) <= tol;

try {
  // ---------------------------------------------------------------- the deck plate and a structural bolt
  const sk = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [0, 0], size: [72, 48] }, { type: 'circle', id: 'h', center: [6, 6], diameter: 0.8125 }] }, 'a 6 ft x 4 ft deck with a 13/16 hole');
  const ex = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk?.sketch, inside: [[36, 24]] }, d1: '1/4 in', op: 'new' } }, 'the 1/4 deck plate');
  const deck = ex?.bodies_created?.[0];
  const at = { body: deck, edge: { near: [6 + 0.40625, 6, 0.25] } };
  const bad = await call('add_feature', { command: 'part.insert', inputs: { part: '3/4-10 x 2 a325 structural bolt', at, nut: 'hex' } });
  check(!bad.ok && /hex/.test(bad.error) && /heavy/.test(bad.error), `a cap screw's nut on a structural bolt is refused with the choices (${bad.error?.slice(0, 160)})`);
  const pb = await ok('add_feature', { command: 'part.insert', inputs: { part: '3/4-10 a325 structural bolt', at, fit: true, headWasher: 'f436', nut: 'heavy', nutWasher: 'f436', offset: '1/4 in' } }, 'a structural bolt with F436 washers and a heavy hex nut, Offset 1/4');
  const made = pb?.bodies_created || [];
  check(made.length === 4, `bolt, two washers and a nut (${made.join(', ')})`);
  const info = {};
  for (const b of made) info[b] = await ok('get_body', { body: b }, `get_body ${b}`);
  const ofKind = (re) => Object.values(info).filter((x) => re.test(x?.name || ''));
  const bolt = ofKind(/Structural Bolt/)[0], nut = ofKind(/Heavy Hex Nut/)[0], washers = ofKind(/Hardened Washer/);
  // the joint needs 1.483 (washer, 1/4 deck, washer, nut, 2 threads: 1-1/2 stock) plus the 1/4 lift = 1.733: the next
  // 3/4-10 stock length is 2
  check(/^3\/4-10 x 2 Heavy Hex Structural Bolt, A325/.test(bolt?.name || ''), `fit: 3/4-10, long enough for the 1/4 lift: 2 (${bolt?.name})`);
  const wT = (0.122 + 0.177) / 2, nH = 47 / 64, H = 15 / 32;
  check(near(bolt?.bbox.max[2], 0.25 + 0.25 + wT + H), `the head sits 1/4 above its washer's place: top at ${bolt?.bbox.max[2]}`);
  check(near(nut?.bbox.max[2], -wT) && near(nut?.bbox.min[2], -wT - nH), `the nut stays under the deck, under its washer (${nut?.bbox.min[2]} to ${nut?.bbox.max[2]})`);
  check(washers.length === 2 && washers.some((w) => near(w.bbox.max[2], 0)) && washers.some((w) => near(w.bbox.min[2], 0.5)), `one washer against the deck's underside, one lifted with the head (${washers.map((w) => `${w.bbox.min[2].toFixed(3)}..${w.bbox.max[2].toFixed(3)}`).join(', ')})`);
  check(/^3\/4-10 Heavy Hex Nut, A563 DH/.test(nut?.name || ''), `the nut is a 3/4-10 A563 DH heavy hex nut (${nut?.name})`);

  // ---------------------------------------------------------------- Insert Part's FASTENER STACK for a structural bolt
  await ev(() => { window.jdcad.prefs.partSpec = { family: 'structural_bolt', size: '5/8-11', length: 2, material: 'f3125_a325', stack: { headWasher: 'sae', nut: 'jam', nutWasher: 'uss', lock: true } }; window.jdcad.runCommand('part.insert'); });
  await page.waitForFunction(() => window.jdcad.command?.def?.id === 'part.insert' && document.querySelector('.cmd-dialog'), null, { timeout: 15000 }).catch(() => {});
  await wait(500);
  const stackRows = () => ev(() => {
    const rows = [...document.querySelectorAll('.cmd-dialog .drow')];
    const row = (t) => rows.find((r) => r.querySelector(':scope > label')?.textContent.trim() === t);
    const opts = (t) => [...(row(t)?.querySelectorAll('option') || [])].map((o) => o.textContent);
    const shown = (t) => { const r = row(t); return !!r && r.offsetParent !== null && getComputedStyle(r).display !== 'none'; };
    const grp = [...document.querySelectorAll('.cmd-dialog .dgroup, .cmd-dialog .dlg-group, .cmd-dialog [data-group]')].find((g) => /FASTENER STACK/.test(g.textContent));
    return { head: opts('Under Head'), nut: opts('Nut'), nutW: opts('Under Nut'), headVal: row('Under Head')?.querySelector('select')?.value, nutVal: row('Nut')?.querySelector('select')?.value, lock: shown('Lock Washer'), underNut: shown('Under Nut'), inGroup: !!grp && !!row('Nut') && grp.contains(row('Nut')) };
  });
  let s = await stackRows();
  check(JSON.stringify(s.head) === JSON.stringify(['None', 'Hardened Washer (F436)']) && JSON.stringify(s.nut) === JSON.stringify(['None', 'Heavy Hex Nut']), `a structural bolt's stack: F436 washers and a heavy hex nut (${s.head} / ${s.nut})`);
  check(JSON.stringify(s.nutW) === JSON.stringify(['None', 'Hardened Washer (F436)', 'Beveled Washer (F436)']), `Under Nut also offers the beveled washer for a tapered flange (${s.nutW})`);
  check(s.inGroup, 'the stack rows are in the FASTENER STACK group');
  check(s.headVal === 'f436' && s.nutVal === 'heavy' && s.underNut && !s.lock, `a remembered cap screw stack carried over (washer -> F436, jam nut -> heavy hex), no Lock Washer (${s.headVal}, ${s.nutVal}, lock shown ${s.lock})`);
  // a cap screw from the picker's family list: the cap screw's choices again
  await ev(() => { const sel = [...document.querySelectorAll('.cmd-dialog select')].find((x) => [...x.options].some((o) => o.value === 'hex_cap_screw')); sel.value = 'hex_cap_screw'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
  await wait(500);
  s = await stackRows();
  check(JSON.stringify(s.nut) === JSON.stringify(['None', 'Hex Nut', 'Jam Nut']) && s.nutVal === 'hex' && s.lock, `a cap screw: Hex / Jam Nut and Lock Washer back (${s.nut}, ${s.nutVal})`);
  await ev(() => window.jdcad.cancelCommand());
  await wait(300);

  // ---------------------------------------------------------------- four lifting lugs: three alike, one longer
  const lugs = [];
  for (const [x, len] of [[10, 4], [20, 4], [30, 4], [40, 4.5]]) {
    const ls = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'l', corner: [x, 60], size: [0.75, len] }] }, `a lug sketch at x ${x}`);
    const le = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: ls?.sketch }, d1: '3 in', op: 'new' } }, `lug at x ${x}`);
    lugs.push(le?.bodies_created?.[0]);
  }
  const names = ['LIFTING LUG', 'LIFTING LUG (2)', 'LIFTING LUG (3)', 'LIFTING LUG (4)'];
  for (let i = 0; i < 4; i++) await ok('rename', { body: lugs[i], name: names[i] }, `rename ${names[i]}`);
  // (bodies_created gives names: the ids from get_body)
  const lugIds = [];
  for (const n of names) lugIds.push((await ok('get_body', { body: n }, `get_body ${n}`))?.id);
  const dup = await call('rename', { body: names[1], name: 'LIFTING LUG' });
  check(!dup.ok && /already named/.test(dup.error), 'body names stay unique');
  const bomRows = async () => { const b = await ok('bill_of_materials', {}, 'bill_of_materials'); return (b?.sections || []).flatMap((x) => x.items.map((r) => ({ ...r, section: x.section }))); };
  let rows = await bomRows();
  let lugRows = rows.filter((r) => /LIFTING LUG/.test(r.description));
  check(lugRows.length === 2 && lugRows.some((r) => r.description === 'LIFTING LUG' && r.qty === 3) && lugRows.some((r) => r.description === 'LIFTING LUG (4)' && r.qty === 1), `BOM: LIFTING LUG x 3 and the longer LIFTING LUG (4) alone (${lugRows.map((r) => `${r.description} x ${r.qty}`).join('; ')})`);
  check(rows.some((r) => /HEAVY HEX|Heavy Hex Structural Bolt/.test(r.description) && r.section === 'HARDWARE'), 'the structural bolt is hardware');

  // ---------------------------------------------------------------- the drawing's parts list
  await ok('create_drawing', { name: 'Skid', parts_list: true }, 'a drawing with a parts list');
  await wait(2500);
  const partsTable = () => ev(() => {
    const w = window.jdcad.drawingWs;
    const t = w.sheet.tables.find((x) => x.kind === 'parts');
    const m = w.model.tables.find((x) => x.id === t?.id);
    return m ? { x: m.x, cols: m.columns.map((c) => ({ key: c.key, label: c.label, w: c.w })), rows: m.rows.map((r) => ({ item: r.item, qty: r.qty, desc: r.desc, pn: r.pn || '' })) } : null;
  });
  let pt = await partsTable();
  check(pt?.rows.some((r) => r.desc === 'LIFTING LUG' && r.qty === 3) && pt.rows.some((r) => r.desc === 'LIFTING LUG (4)' && r.qty === 1), `parts list: LIFTING LUG x 3, LIFTING LUG (4) x 1 (${pt?.rows.filter((r) => /LUG/.test(r.desc)).map((r) => `${r.desc} x ${r.qty}`)})`);
  check(pt?.rows.some((r) => r.desc === '3/4-10 x 2 HEAVY HEX STRUCTURAL BOLT, F3125 A325' && r.qty === 1) && pt.rows.some((r) => r.desc === '3/4-10 HEAVY HEX NUT, A563 DH') && pt.rows.some((r) => r.desc === '3/4 HARDENED WASHER, F436' && r.qty === 2), `parts list: the bolt, nut and washers in structural words (${pt?.rows.filter((r) => /HEAVY|HARDENED/.test(r.desc)).map((r) => `${r.desc} x ${r.qty}`).join('; ')})`);
  check(pt && !pt.cols.some((c) => c.key === 'pn'), 'no PART NUMBER column while no body has one');

  // ---------------------------------------------------------------- Part Number: the tool, then the Properties dialog
  const r1 = await ok('rename', { body: names[3], part_number: 'SK-104' }, 'part_number on the longer lug');
  check(r1?.part_number === 'SK-104' && r1.body === 'LIFTING LUG (4)', `the answer (${JSON.stringify(r1)})`);
  check((await ev(() => window.jdcad.doc.history.undoStack.at(-1)?.label)) === 'Set part number', 'one undo step, "Set part number"');
  // the Properties dialog on the first lug: its Part Number field
  const lug0 = lugIds[0];
  await ev((id) => { window.jdcad.bodyProperties(id); }, lug0);
  await page.waitForSelector('.modal .drow input[aria-label="Part Number"]', { timeout: 8000 }).catch(() => {});
  const dlg = await ev(() => {
    const m = [...document.querySelectorAll('.modal')].pop();
    const row = m?.querySelector('.drow');
    const txt = m?.querySelector('.modal-body > div');
    return { title: m?.querySelector('.mh-title')?.textContent, label: row?.querySelector('label')?.textContent, below: !!(row && txt && txt.getBoundingClientRect().bottom <= row.getBoundingClientRect().top + 1), buttons: [...m.querySelectorAll('.modal-foot .btn')].map((b) => b.textContent) };
  });
  check(dlg.title === 'LIFTING LUG — Properties' && dlg.label === 'Part Number' && dlg.below && JSON.stringify(dlg.buttons) === '["OK","Cancel"]', `Properties: a Part Number row under the facts, OK / Cancel (${JSON.stringify(dlg)})`);
  await page.fill('.modal .drow input[aria-label="Part Number"]', 'SK-104');
  await page.click('.modal .modal-foot .btn.primary');
  await wait(500);
  check((await ev((id) => window.jdcad.doc.partNumberOf(id), lug0)) === 'SK-104', 'OK: the part number is the body\'s');
  const gb = await ok('get_body', { body: 'LIFTING LUG' }, 'get_body');
  check(gb?.part_number === 'SK-104', `get_body says it (${gb?.part_number})`);
  rows = await bomRows();
  lugRows = rows.filter((r) => /LIFTING LUG/.test(r.description));
  check(lugRows.some((r) => r.description === 'LIFTING LUG' && r.qty === 2 && r.part_number === 'SK-104') && lugRows.some((r) => r.description === 'LIFTING LUG (2)' && r.qty === 2 && !r.part_number) && lugRows.length === 2, `BOM: the two with SK-104 one row, the other two one row (${lugRows.map((r) => `${r.description} x ${r.qty} ${r.part_number || ''}`).join('; ')})`);
  // the parts list on the sheet: a PART NUMBER column after DESCRIPTION, the number in that column's place on paper
  await ev(() => window.jdcad.drawingWs.refresh?.());
  await wait(2500);
  pt = await partsTable();
  // (no steel members: the sheet metal style's PART NAME list)
  check(JSON.stringify(pt?.cols.map((c) => c.label)) === JSON.stringify(['ITEM', 'QTY', 'PART NAME', 'PART NUMBER']), `PART NUMBER after the part name (${pt?.cols.map((c) => c.label)})`);
  const pnRow = pt?.rows.find((r) => r.pn === 'SK-104');
  check(pnRow?.qty === 2 && pnRow.desc === 'LIFTING LUG', `its row: LIFTING LUG x 2, SK-104 (${JSON.stringify(pnRow)})`);
  const x0 = pt ? pt.x + pt.cols.slice(0, 3).reduce((a, c) => a + c.w, 0) : 0, x1 = pt ? x0 + pt.cols[3].w : 0;
  const tx = await ev(() => [...document.querySelectorAll('svg text')].filter((t) => t.textContent === 'SK-104').map((t) => +t.getAttribute('x')));
  check(tx.length >= 1 && tx.every((x) => x >= x0 - 1e-6 && x <= x1 + 1e-6), `on paper the number sits in the PART NUMBER column (${tx} within ${x0.toFixed(2)} to ${x1.toFixed(2)})`);
  // undo takes the Properties' number back
  await ev(() => window.jdcad.undo());
  await wait(500);
  check((await ev((id) => window.jdcad.doc.partNumberOf(id), lug0)) === '', 'undo takes it back');
  await ev(() => window.jdcad.redo());
  await wait(300);
  const clr = await ok('rename', { body: names[3], part_number: '' }, 'part_number "" clears it');
  check(clr?.part_number === '' && clr.part_number_was === 'SK-104', `cleared (${JSON.stringify(clr)})`);
  const bad2 = await call('rename', { feature: 'Extrude1', part_number: 'X' });
  check(!bad2.ok && /only a body/.test(bad2.error), `a feature has no part number (${bad2.error})`);

  // ---------------------------------------------------------------- plain Steel, a physical material of its own
  const pm = await ok('physical_material', { action: 'set', bodies: [names[1]], material: 'steel' }, 'physical_material "steel"');
  const gb2 = await ok('get_body', { body: names[1] }, 'get_body');
  check(gb2?.material === 'Steel', `"steel" is plain Steel now (${gb2?.material}; ${JSON.stringify(pm).slice(0, 120)})`);
  await ev(() => window.jdcad.undo());
  await wait(400);

  // ---------------------------------------------------------------- STEP names and interference
  await ev(() => window.jdcad.setWorkspace?.('design'));
  await wait(800);
  const dl = page.waitForEvent('download', { timeout: 15000 });
  await ok('export', { format: 'step', path: 'C:\\temp\\skid.step', bodies: [names[0], names[3]] }, 'export STEP');
  const file = await dl.catch(() => null);
  const text = file ? fs.readFileSync(await file.path(), 'utf8') : '';
  check(/PRODUCT\('LIFTING LUG'/.test(text) && /PRODUCT\('LIFTING LUG \(4\)'/.test(text) && !/PRODUCT\('(primitive|extrude)/.test(text), `STEP parts named as the browser names them (${(text.match(/PRODUCT\('[^']*'/g) || []).join(', ')})`);
  // a box overlapping the deck, in a component of its own
  const bs = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'b', corner: [70, 46], size: [4, 4] }] }, 'a box over the deck\'s corner');
  const be = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: bs?.sketch }, d1: '1 in', op: 'new' } }, 'the box');
  const box = be?.bodies_created?.[0];
  await ok('component', { action: 'from_bodies', bodies: [box] }, 'the box in a component of its own');
  const itf = await ok('component', { action: 'interference', bodies: [deck, box] }, 'interference');
  const p = itf?.interferences?.[0];
  const deckId = (await ok('get_body', { body: deck }, 'get_body deck'))?.id;
  check(!!p && p.a_id && p.b_id && [p.a_id, p.b_id].includes(deckId) && /top level/.test([p.a_component, p.b_component].join('|')) && [p.a_component, p.b_component].some((c) => /:1$/.test(c)), `each body with its id and component (${JSON.stringify(p)})`);

  // ---------------------------------------------------------------- a long name wraps inside its column on the sheet
  // (75 capitals: 4.67 in of Arial at 0.1, wider than the 4.2 PART NAME column)
  const longName = 'HEAVY HEX STRUCTURAL BOLT ASSEMBLY WITH HARDENED WASHERS AND HEAVY HEX NUTS';
  await ok('rename', { body: names[3], name: longName }, 'a 75-character body name');
  await ev(() => window.jdcad.setWorkspace?.('drawing'));
  await wait(1500);
  await ev(() => window.jdcad.drawingWs.refresh?.());
  await wait(2500);
  pt = await partsTable();
  const ci = pt ? pt.cols.findIndex((c) => c.key === 'name' || c.key === 'desc') : -1;
  const cx0 = pt ? pt.x + pt.cols.slice(0, ci).reduce((a, c) => a + c.w, 0) : 0, cx1 = pt ? cx0 + pt.cols[ci].w : 0;
  const lineBoxes = await ev(([n]) => {
    const words = n.split(' ');
    return [...document.querySelectorAll('svg text')].filter((t) => t.textContent && words.slice(0, 2).join(' ') !== '' && n.includes(t.textContent) && t.textContent.length > 6)
      .map((t) => { const b = t.getBBox(); return { text: t.textContent, x0: b.x, x1: b.x + b.width, y: +t.getAttribute('y') }; });
  }, [longName]);
  const ys = [...new Set(lineBoxes.map((b) => b.y.toFixed(3)))];
  check(lineBoxes.length >= 2 && ys.length >= 2 && !lineBoxes.some((b) => b.text === longName), `the name in two or more lines (${lineBoxes.map((b) => b.text).join(' | ')})`);
  check(lineBoxes.every((b) => b.x0 >= cx0 - 1e-3 && b.x1 <= cx1 + 1e-3), `every line inside its column on the sheet (${lineBoxes.map((b) => `${b.x0.toFixed(2)}..${b.x1.toFixed(2)}`).join(', ')} within ${cx0.toFixed(2)}..${cx1.toFixed(2)})`);

  const errs = h.logs.filter((l) => !/Insecure Content-Security-Policy|DevTools|GL Driver Message/.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  console.error(e);
  check(false, `flow144 threw: ${e.message}`);
}
await h.close();
