// Parts library (Stage 11): ribbon buttons; find_part; Insert Part through automation (fit to the hole, the fastener
// stack); the browser's Hardware folder; the part info card (facts, hole fit, weight, supplier menu); fit follows a
// thicker plate; the Insert Part dialog by hand (a hole edge picked in the viewport, the Fitted line, family / size /
// type / material changes and the rows they hide, OK); editing an Insert Part; undo / redo; the Bill of Materials
// window (sections, shop weights, row selection, CSV) and bill_of_materials / bom_csv; T-slot and strut frames; the
// drawing parts list's hardware rows; save + reopen; light theme.
import { launch } from './harness.mjs';

const h = await launch();
const { page, check, near } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const scr = (p) => page.evaluate((p) => { const s = window.jdcad.vp.toScreen(p); const r = window.jdcad.vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
const parts = () => page.evaluate(() => [...window.jdcad.vp.bodies.entries()].filter(([, b]) => b.meta?.part).map(([id, b]) => ({ id, ...b.meta.part })));
const cardText = () => page.evaluate(() => document.querySelector('.part-card')?.innerText || null);
const tree = () => page.evaluate(() => [...document.querySelectorAll('#browser .tree-row')].map((r) => ({ name: r.querySelector('.tn')?.textContent, body: r.dataset.body || null, sel: r.classList.contains('selected') })));
/** Visible dialog rows by label (a row inside a hidden group counts as hidden). */
const rowsShown = () => page.evaluate(() => [...document.querySelectorAll('.cmd-dialog .drow')].filter((r) => r.style.display !== 'none' && !(r.closest('.dgroup')?.style.display === 'none')).map((r) => r.querySelector(':scope > label')?.textContent || '(picker)'));
const fitted = () => page.evaluate(() => { const el = [...document.querySelectorAll('.cmd-dialog .fpanel-body > div')].find((d) => /^Fitted/.test(d.textContent)); return el && el.style.display !== 'none' ? el.textContent : null; });
const picker = (sel, value) => page.evaluate(([s, v]) => { const el = document.querySelector(`.part-picker ${s}`); el.value = v; el.dispatchEvent(new Event('change')); }, [sel, value]);
const optionsOf = (label) => page.evaluate((l) => { const r = [...document.querySelectorAll('.cmd-dialog .drow')].find((x) => x.querySelector(':scope > label')?.textContent === l); return r ? [...r.querySelectorAll('option')].map((o) => o.textContent) : null; }, label);
const preview = () => page.waitForTimeout(1200);
/** Press OK and wait for the command to finish and the model to rebuild. */
const pressOK = async () => {
  await page.click('.cmd-dialog .btn.primary');
  await page.waitForFunction(() => !window.jdcad.command, null, { timeout: 30000 }).catch(() => {});
  await settle();
};

try {
  // ---------------------------------------------------------------- ribbon
  check(await page.locator('.tb-big[data-cmd="part.insert"]').count() === 1, 'Insert Part button on the SOLID tab');
  check(await page.locator('.tb-big[data-cmd="bom"]').count() >= 1, 'Bill of Materials button');
  const insertGroup = await page.evaluate(() => { const b = document.querySelector('.tb-big[data-cmd="part.insert"]'); return b?.closest('.tb-group')?.querySelector('.tb-group-label')?.textContent.trim(); });
  check(/INSERT/.test(insertGroup || ''), `Insert Part sits in INSERT (${insertGroup})`);

  // ---------------------------------------------------------------- find_part
  const fp = await ok('find_part', { query: '1/2-13 x 2 grade 8 bolt' });
  check(fp?.matches?.[0]?.part === '1/2-13 x 2 Hex Cap Screw, Grade 8 yellow zinc' && fp.matches[0].facts.Standard === 'ASME B18.2.1', `find_part: ${fp?.matches?.[0]?.part}`);
  const none = await ok('find_part', { query: 'purple elephant' });
  check(none?.matches?.length === 0 && /Hex Cap Screw/.test(none.note), 'find_part with no match lists the library');

  // ---------------------------------------------------------------- a plate with holes, screws through it (automation)
  await ok('set_parameter', { name: 'T', expression: '1/2 in', comment: 'plate thickness' });
  const sk = await ok('create_sketch', {
    plane: 'XY',
    geometry: [
      { type: 'rectangle', id: 'plate', corner: 'origin', size: [6, 4] },
      ...[[1, 1], [5, 1], [1, 3], [5, 3]].map(([x, y], i) => ({ type: 'circle', id: `h${i}`, center: [x, y], diameter: 0.281, dimension: i === 0 })),
      { type: 'circle', id: 'big', center: [3, 2], diameter: 0.406 },
    ],
  }, 'plate sketch');
  const ext = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk?.sketch }, d1: 'T', op: 'new' } }, 'plate');
  const plate = ext?.bodies_created?.[0];
  const holeAt = (x, y, z = 0.5) => ({ body: plate, edge: { near: [x + 0.1405, y, z] } }); // the hole seam sits there: never matched
  const ins = await ok('add_feature', {
    command: 'part.insert',
    inputs: { part: '1/4-20 x 1 hex cap screw', at: [[1, 1], [5, 1], [1, 3], [5, 3]].map(([x, y]) => holeAt(x, y)), fit: true, headWasher: 'sae', nut: 'hex', nutWasher: 'sae', lock: true },
  }, 'Insert Part (automation)');
  check(ins?.feature?.name === 'Hex Cap Screw1' && ins.feature.status === 'ok', `feature ${ins?.feature?.name} ${ins?.feature?.status}`);
  check(ins?.bodies_created?.length === 20, `20 bodies: 4 x (washer, screw, washer, lock washer, nut) (${ins?.bodies_created?.length})`);
  let ps = await parts();
  const screw = ps.find((p) => p.role === 'part');
  check(screw?.size === '1/4-20' && screw.length === 1.25 && Math.abs(screw.grip - 0.5) < 1e-3 && Math.abs(screw.hole - 0.281) < 1e-6, `fitted 1/4-20 x 1-1/4 through 1/2" (${screw?.size} x ${screw?.length}, grip ${screw?.grip})`);
  check(ps.filter((p) => p.role === 'nut').length === 4 && ps.filter((p) => p.role === 'lock').length === 4 && ps.filter((p) => p.role === 'washer').length === 8, 'stack: 4 nuts, 4 lock washers, 8 washers');
  const bad = await call('add_feature', { command: 'part.insert', inputs: { part: 'purple elephant', at: holeAt(1, 1) } });
  check(!bad.ok && /nothing in the library matches/.test(bad.error), `unknown part refused (${bad.error})`);

  // ---------------------------------------------------------------- browser: the Hardware folder
  let t = await tree();
  check(t.some((r) => r.name === 'Hardware (20)') && !t.some((r) => /Hex Cap Screw/.test(r.name || '')), 'Hardware (20) folder, closed at first');
  await page.evaluate(() => [...document.querySelectorAll('#browser .tree-row')].find((r) => r.textContent.includes('Hardware ('))?.querySelector('.tw')?.click());
  t = await tree();
  check(t.filter((r) => r.body && /Hex Cap Screw|Washer|Nut/.test(r.name)).length === 20, 'the folder lists the 20 parts');

  // ---------------------------------------------------------------- the info card
  await page.evaluate((id) => window.jdcad.setSelection([{ kind: 'body', bodyId: id }]), screw.id);
  await page.waitForTimeout(200);
  t = await tree();
  check(t.filter((r) => r.sel).length === 1 && t.find((r) => r.sel)?.body === screw.id, 'one browser row marked (by body, not by name)');
  let card = await cardText();
  check(!!card && card.startsWith('HEX CAP SCREW'), 'card head: HEX CAP SCREW');
  for (const s of ['1/4-20 x 1-1/4 Hex Cap Screw', 'ASME B18.2.1 · Grade 5 steel, zinc plated', '7/16" across flats, 5/32" high', '#7 (.2010")', 'Hole .281": normal fit for 1/4-20 · clamps 1/2"', '0.022 lb each · 4 in this design']) {
    check(card?.includes(s), `card: ${s}`);
  }
  await page.click('.part-card .dc-link');
  const menu = await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item .mi-label')].map((e) => e.textContent));
  check(['McMaster-Carr', 'Fastenal', 'Grainger', 'Copy Description'].every((x) => menu.includes(x)), `supplier menu (${menu.join(', ')})`);
  await page.keyboard.press('Escape');
  await h.shot('flow13_card');
  const nut = ps.find((p) => p.role === 'nut');
  await page.evaluate((id) => window.jdcad.setSelection([{ kind: 'body', bodyId: id }]), nut.id);
  card = await cardText();
  check(card?.startsWith('HEX NUT') && !card.includes('Hole '), 'a nut: its own card, no hole line');
  await page.evaluate((id) => window.jdcad.setSelection([{ kind: 'body', bodyId: id }]), plate ? await page.evaluate((n) => [...window.jdcad.vp.bodies.keys()].find((k) => window.jdcad.doc.bodyState(k).name === n), plate) : null);
  check(await cardText() === null, 'no card on the plate');

  // ---------------------------------------------------------------- fit follows the material
  await ok('set_parameter', { name: 'T', expression: '1 in' });
  await settle();
  ps = await parts();
  const s1 = ps.find((p) => p.role === 'part');
  check(s1?.length === 1.75 && Math.abs(s1.grip - 1) < 1e-3, `a 1" plate takes 1/4-20 x 1-3/4 (${s1?.length}, grip ${s1?.grip})`);
  const nutZ = await page.evaluate((id) => window.jdcad.vp.bodies.get(id)?.mesh.geometry.boundingBox.max.z, ps.find((p) => p.role === 'nut').id);
  near(nutZ, -0.065 - 0.062, 2e-3, 'the nut stack stays under the plate');
  const names = () => page.evaluate(() => [...window.jdcad.vp.bodies.keys()].map((k) => window.jdcad.doc.bodyState(k).name));
  // (0.86.0) four of a kind are named apart: "<name>", "<name> (2)" ... (the bill of materials still counts them as one part)
  const kind = (base) => (n) => n === base || new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(\\d+\\)$`).test(n);
  const longer = (await names()).filter(kind('1/4-20 x 1-3/4 Hex Cap Screw, Grade 5 zinc'));
  check(longer.length === 4 && new Set(longer).size === 4, `the screws' names follow the longer screw, each its own (${longer.join(' | ')})`);
  // a name typed by hand stays
  await page.evaluate((id) => window.jdcad.editState('Rename body', (dc) => { dc.bodyState(id).name = 'Corner bolt'; }), ps.find((p) => p.role === 'part').id);
  await ok('set_parameter', { name: 'T', expression: '1/2 in' });
  await settle();
  const nm = await names();
  const back = nm.filter(kind('1/4-20 x 1-1/4 Hex Cap Screw, Grade 5 zinc'));
  check(nm.includes('Corner bolt') && back.length === 3 && new Set(back).size === 3, `a renamed screw keeps its name; the others follow back (${back.join(' | ')})`);
  await page.evaluate(() => window.jdcad.undo()); await settle(); // the parameter
  await page.evaluate(() => window.jdcad.undo()); await settle(); // the rename
  check(!(await names()).includes('Corner bolt'), 'undo takes the rename back');
  await ok('set_parameter', { name: 'T', expression: '1/2 in' });
  await settle();

  // ---------------------------------------------------------------- the dialog by hand
  const c = await scr([3, 2, 0.5]);
  await page.mouse.move(c.x, c.y);
  for (let i = 0; i < 7; i++) { await page.mouse.wheel(0, -240); await page.waitForTimeout(50); }
  await page.waitForTimeout(300);
  await page.evaluate(() => window.jdcad.setSelection([]));
  await page.click('.tb-big[data-cmd="part.insert"]');
  await page.waitForTimeout(500);
  check(await page.evaluate(() => document.querySelector('.cmd-dialog .fp-title')?.textContent) === 'Insert Part' || await page.evaluate(() => /INSERT PART/i.test(document.querySelector('.cmd-dialog .fp-title')?.textContent || '')), 'INSERT PART dialog');
  let shown = await rowsShown();
  // nothing placed by hand yet (tool calls are not remembered): the default part, no stack; nothing picked, so (0.107.0) it
  // would go in free: POSITION shows, its Length shows (no hole to fit), Fit to Hole and Anchor to Part do not apply
  check(JSON.stringify(shown) === JSON.stringify(['Placement', 'X', 'Y', 'Z', 'Points Along', '(picker)', 'Length', 'Material', 'Under Head', 'Nut', 'Flip Direction', 'Rotation', 'Offset']), `rows for a cap screw without a nut, nothing picked (${shown.join(', ')})`);
  check(await page.evaluate(() => document.querySelector('.part-picker select').value) === 'hex_cap_screw' && await page.evaluate(() => document.querySelector('.part-picker .sp-sizes').value) === '3/8-16', 'the default part (the tool call above is not remembered)');
  const setDrop = (id, v) => page.evaluate(([id, v]) => { const d = window.jdcad.command.dlg; const inp = d.get(id); inp.el.value = v; inp.value = v; d._changed(id); }, [id, v]);
  await setDrop('headWasher', 'sae');
  await setDrop('nut', 'hex');
  shown = await rowsShown();
  check(shown.includes('Under Nut') && shown.includes('Lock Washer'), 'a nut brings Under Nut and Lock Washer');
  await setDrop('nutWasher', 'sae');
  await page.evaluate(() => { const d = window.jdcad.command.dlg; d.get('lock').value = true; d._changed('lock'); });
  check(/Select holes, faces or sketch points/.test(await page.evaluate(() => document.querySelector('.cmd-dialog .drow')?.textContent || '')), 'the placement prompt');
  // pick the 0.406 hole's top edge
  const ang = 2.3;
  const e = await scr([3 + 0.203 * Math.cos(ang), 2 + 0.203 * Math.sin(ang), 0.5]);
  await page.mouse.move(e.x, e.y);
  await page.waitForTimeout(150);
  await page.mouse.click(e.x, e.y);
  await preview();
  const picked = await page.evaluate(() => window.jdcad.command?.at?.items?.map((i) => i.kind));
  check(JSON.stringify(picked) === '["edge"]', `a hole edge picked in the viewport (${JSON.stringify(picked)})`);
  // (the preview can take longer than 1.2 s on a loaded machine: wait for the Fitted line up to 6 s)
  for (let i = 0; i < 24 && !(await fitted()); i++) await page.waitForTimeout(250);
  check(await fitted() === 'Fitted: 3/8-16 x 1-1/4', `Fitted line (${await fitted()})`);
  await h.shot('flow13_dialog');
  // a nut: no fit, no stack; Type for sizes that have a jam nut
  await picker('select', 'hex_nut');
  await preview();
  shown = await rowsShown();
  check(!shown.includes('Fit to Hole') && !shown.includes('Under Head') && shown.includes('Type') && shown.includes('Material'), `hex nut rows (${shown.join(', ')})`);
  check(await fitted() === null, 'no Fitted line for a nut');
  check(JSON.stringify(await optionsOf('Type')) === '["Regular","Jam"]', 'Regular / Jam');
  await page.fill('.part-picker input', '#10');
  check(JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.part-picker .sp-sizes option')].map((o) => o.value))) === '["#10-24","#10-32"]' || (await page.evaluate(() => [...document.querySelectorAll('.part-picker .sp-sizes option')].every((o) => o.value.startsWith('#10')))), 'the filter narrows the sizes');
  await picker('.sp-sizes', '#10-24');
  await preview();
  check(!(await rowsShown()).includes('Type'), 'a #10 nut has no jam nut: Type hidden');
  // a rivet: one material (hidden), fit on
  await picker('select', 'blind_rivet');
  await preview();
  shown = await rowsShown();
  check(!shown.includes('Material') && shown.includes('Fit to Hole') && !shown.includes('Length'), `rivet rows (${shown.join(', ')})`);
  check(/^Fitted: 1\/4 rivet, grip/.test(await fitted() || ''), `the .406 hole is oversize for every rivet: the largest, flagged (${await fitted()})`);
  const warn = await page.evaluate(() => window.jdcad.command.dlg.msgEl.textContent);
  check(/oversize for a 1\/4 rivet/.test(warn), `oversize warning (${warn})`);
  // back to a cap screw, Grade 8
  await picker('select', 'hex_cap_screw');
  await picker('.sp-sizes', '3/8-16');
  await preview();
  check(JSON.stringify(await optionsOf('Material')) === '["Grade 5, zinc","Grade 8, yellow zinc","18-8 stainless","Steel, zinc","Plain steel"]', 'cap screw materials (plain and zinc-plated steel since 0.118.0)');
  await page.evaluate(() => { const d = window.jdcad.command.dlg; d.get('material').value = 'steel_gr8'; d.get('material').el.value = 'steel_gr8'; d._changed('material'); });
  // Fit to Hole off: Length appears
  await page.evaluate(() => { const d = window.jdcad.command.dlg; d.get('fit').value = false; d._changed('fit'); });
  check((await rowsShown()).includes('Length') && await fitted() === null, 'Fit to Hole off: Length shows, no Fitted line');
  await page.evaluate(() => { const d = window.jdcad.command.dlg; d.get('fit').value = true; d._changed('fit'); });
  await preview();
  await pressOK();
  ps = await parts();
  check(ps.length === 25, `OK adds a screw with its stack (${ps.length} parts)`);
  const s2 = ps.find((p) => p.role === 'part' && p.size === '3/8-16');
  check(s2?.material === 'steel_gr8' && s2.length === 1.25, `3/8-16 x 1-1/4 Grade 8 (${s2?.material} ${s2?.length})`);
  const f2 = await page.evaluate(() => window.jdcad.doc.features.at(-1));
  check(f2.type === 'part' && f2.name === 'Hex Cap Screw2' && await page.evaluate((f) => window.jdcad.timelineIconFor(f), f2) === 'pt-bolt', `timeline: ${f2.name} with the bolt icon`);

  // ---------------------------------------------------------------- edit it: no nut
  await page.evaluate((id) => window.jdcad.editFeature(id), f2.id);
  await page.waitForTimeout(700);
  check(await page.evaluate(() => window.jdcad.command?.mat?.value) === 'steel_gr8' && (await page.evaluate(() => window.jdcad.command?.at?.items?.length)) === 1, 'the edit dialog has the part and its place');
  await page.evaluate(() => { const d = window.jdcad.command.dlg; d.get('nut').value = 'none'; d.get('nut').el.value = 'none'; d._changed('nut'); });
  shown = await rowsShown();
  check(!shown.includes('Under Nut') && !shown.includes('Lock Washer'), 'Nut None hides Under Nut and Lock Washer');
  await preview();
  await pressOK();
  check((await parts()).length === 22, `no nut: the screw and its head washer (${(await parts()).length})`);
  await page.evaluate(() => window.jdcad.undo()); await settle();
  check((await parts()).length === 25, 'undo brings the nut back');
  await page.evaluate(() => window.jdcad.redo()); await settle();
  check((await parts()).length === 22, 'redo');

  // ---------------------------------------------------------------- a nut by hand keeps Fit to Hole remembered for screws
  await page.click('.tb-big[data-cmd="part.insert"]');
  await page.waitForTimeout(500);
  await picker('select', 'hex_nut');
  await page.evaluate(() => { const c = window.jdcad.command; const b = [...window.jdcad.vp.bodies.keys()].find((k) => window.jdcad.doc.bodyState(k).name === 'Body1'); c.at.set([{ kind: 'face', bodyId: b, i: 0, p: [3, 0, 0.25] }]); });
  await preview();
  await pressOK();
  const mem = await page.evaluate(() => window.jdcad.prefs.partSpec);
  check(mem?.family === 'hex_nut' && mem.fit === true && mem.stack?.nut === 'none', `a nut does not switch Fit to Hole off (${JSON.stringify({ fit: mem?.fit, stack: mem?.stack })})`);
  await page.evaluate(() => window.jdcad.undo()); await settle();

  // ---------------------------------------------------------------- tool calls start from the defaults and leave the remembered part alone
  const before13 = await page.evaluate(() => JSON.stringify(window.jdcad.prefs.partSpec));
  const plain = await ok('add_feature', { command: 'part.insert', inputs: { part: '3/8-16 x 1 hex cap screw', at: { body: 'Body1', face: { near: [3, 0.5, 0.5] } }, material: 'grade 8' } }, 'a screw by a tool call');
  check(plain?.bodies_created?.length === 1, `no stack unless asked (${plain?.bodies_created?.length} bodies)`);
  const centre = (id) => page.evaluate((id) => { const b = window.jdcad.vp.bodies.get(id).mesh.geometry.boundingBox; return [(b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2]; }, id);
  let pl = null;
  for (const p of (await parts()).filter((x) => x.size === '3/8-16' && x.role === 'part')) { const c2 = await centre(p.id); if (Math.abs(c2[0] - 3) < 0.01 && Math.abs(c2[1] - 0.5) < 0.01) pl = p; }
  check(pl?.material === 'steel_gr8', `material in words, seated at the face point it was given (${pl?.material})`);
  check(await page.evaluate(() => JSON.stringify(window.jdcad.prefs.partSpec)) === before13, 'the remembered part is untouched');
  const ny = await call('add_feature', { command: 'part.insert', inputs: { part: 'nylock nut 1/4', at: holeAt(1, 1) } });
  check(!ny.ok && /no nylon-insert/.test(ny.error), `a part the library lacks is refused (${ny.error})`);
  const guess = await call('add_feature', { command: 'part.insert', inputs: { part: 'hex nut', at: holeAt(1, 1) } });
  check(!guess.ok && /no size given/.test(guess.error), `a guess is not placed quietly (${guess.error})`);
  await page.evaluate(() => window.jdcad.undo()); await settle();

  // ---------------------------------------------------------------- T-slot and strut frames
  const fsk = await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'fr', corner: [0, 10], size: [24, 18] }, { type: 'line', id: 'st', from: [0, 40], to: [36, 40] }] }, 'frame sketch');
  const fr = await ok('add_feature', { command: 'fr.insert', inputs: { path: ['fr.bottom', 'fr.right', 'fr.top', 'fr.left'].map((n) => ({ sketch: fsk?.sketch, curve: fsk?.names?.[n] })), section: '1515', corners: 'miter' } }, 'T-slot frame');
  check(fr?.bodies_created?.length === 4 && fr.bodies_created[0].startsWith('1515 T-SLOT'), `four 1515 T-SLOT members (${fr?.bodies_created?.[0]})`);
  const sf = await ok('add_feature', { command: 'fr.insert', inputs: { path: { sketch: fsk?.sketch, curve: fsk?.names?.st }, section: 'p1000t' } }, 'punched strut');
  check(sf?.bodies_created?.[0]?.startsWith('P1000T STRUT'), `P1000T STRUT (${sf?.bodies_created?.[0]})`);
  const cl = await ok('cut_list');
  const strutRow = cl?.items?.find((i) => i.section === 'P1000T STRUT');
  check(strutRow?.length === 36 && Math.abs(strutRow.weight_each_lb - 5.55) < 0.01, `strut 36" at 1.85 lb/ft (${strutRow?.weight_each_lb})`);
  // a frame changed to another size: its members' names follow
  await ok('edit_feature', { feature: 'Frame1', inputs: { section: '1010' } }, 'frame to 1010');
  let fnames = (await ok('get_state'))?.bodies?.map((b) => b.name) || [];
  check(fnames.filter((n) => /^1010 T-SLOT \(\d\)$/.test(n)).length === 4 && !fnames.some((n) => n.startsWith('1515')), `members renamed 1010 T-SLOT (${fnames.filter((n) => /T-SLOT/.test(n)).join(', ')})`);
  await ok('edit_feature', { feature: 'Frame1', inputs: { section: '1515' } }, 'frame back to 1515');

  // ---------------------------------------------------------------- bill of materials
  const bom = await ok('bill_of_materials');
  const sec = Object.fromEntries((bom?.sections || []).map((s) => [s.section, s.items]));
  check(JSON.stringify(Object.keys(sec)) === '["FRAMING","HARDWARE","OTHER BODIES"]', `sections (${Object.keys(sec).join(', ')})`);
  check(sec.FRAMING?.some((r) => r.description === '1515 T-SLOT' && r.material === 'Aluminum') && sec.FRAMING.some((r) => r.description === 'P1000T STRUT' && r.material === 'Steel'), 'framing: aluminum T-slot, steel strut');
  const hw = sec.HARDWARE || [];
  check(hw[0]?.description === '1/4-20 x 1-1/4 Hex Cap Screw, Grade 5 zinc' && hw[0].qty === 4, `screws first (${hw[0]?.description} x ${hw[0]?.qty})`);
  check(hw.some((r) => r.description === '3/8-16 x 1-1/4 Hex Cap Screw, Grade 8 yellow zinc' && r.qty === 1), 'the Grade 8 screw');
  check(hw.reduce((a, r) => a + r.qty, 0) === 22, 'hardware pieces = parts in the model');
  await page.click('.tb-big[data-cmd="bom"]');
  await page.waitForTimeout(800);
  const win = await page.evaluate(() => ({
    title: document.querySelector('.modal-back.nonmodal .mh-title')?.textContent,
    groups: [...document.querySelectorAll('.cutlist.bom tr.grp td')].map((x) => x.textContent),
    sum: document.querySelector('.cutlist.bom .cl-sum')?.innerText,
    washer: [...document.querySelectorAll('.cutlist.bom tbody tr:not(.grp)')].find((r) => /Flat Washer \(SAE\)/.test(r.textContent))?.querySelectorAll('td')[5]?.textContent,
    fits: (() => { const s = document.querySelector('.cutlist.bom .cl-scroll'); return s.scrollWidth <= s.clientWidth; })(),
  }));
  check(win.title === 'BILL OF MATERIALS', `window title (${win.title})`);
  // hardware: 1/4-20 screws, the 3/8-16 Grade 8 screw, 1/4 nuts, 1/4 and 3/8 SAE washers, 1/4 lock washers
  check(JSON.stringify(win.groups) === JSON.stringify(['FRAMING (3)', 'HARDWARE (6)', 'OTHER BODIES (1)']), `group rows (${win.groups.join(' | ')})`);
  check(/hardware/.test(win.sum || '') && /lb/.test(win.sum || ''), `summary (${win.sum?.replace(/\n/g, ' ')})`);
  check(/^0\.00\d$/.test(win.washer || ''), `a washer weighs three places (${win.washer})`);
  check(win.fits, 'the table fits the window');
  await h.shot('flow13_bom');
  const rowSel = async (re) => page.evaluate((s) => { const r = [...document.querySelectorAll('.cutlist.bom tbody tr:not(.grp)')].find((x) => new RegExp(s).test(x.textContent)); r?.click(); return window.jdcad.selection.length; }, re);
  const busy = await call('get_state');
  check(busy.ok, 'tool calls work while the Bill of Materials stays open');
  check(await rowSel('1/4-20 x 1-1/4 Hex Cap Screw') === 4, 'a row click selects its 4 screws');
  check(await rowSel('1/4-20 x 1-1/4 Hex Cap Screw') === 0, 'a second click clears');
  const dl = page.waitForEvent('download', { timeout: 10000 });
  await page.click('.modal .btn:has-text("Export CSV")');
  const file = await dl.catch(() => null);
  const csv = file ? await (await import('node:fs/promises')).readFile(await file.path(), 'utf8') : '';
  check(file?.suggestedFilename() === 'Untitled BOM.csv' && csv.charCodeAt(0) === 0xFEFF && csv.includes('HARDWARE,1,4,') === false && csv.includes('HARDWARE') && csv.includes('1/4-20 x 1-1/4 Hex Cap Screw'), `BOM CSV download (${file?.suggestedFilename()})`);
  // renames follow
  await page.evaluate(async () => { const a = window.jdcad; const id = [...a.vp.bodies.keys()].find((k) => a.doc.bodyState(k).name === 'Body1'); a.editState('Rename body', (dc) => { dc.bodyState(id).name = 'Base Plate'; }); });
  await page.waitForTimeout(700);
  check(await page.evaluate(() => [...document.querySelectorAll('.cutlist.bom tbody tr')].some((r) => r.textContent.includes('Base Plate'))), 'a renamed body shows in the open window');
  await page.click('.modal .btn:has-text("Close")');
  check(await page.evaluate(() => !document.querySelector('.cutlist.bom')), 'Close');
  const dl2 = page.waitForEvent('download', { timeout: 10000 });
  const exp = await ok('export', { format: 'bom_csv', path: 'C:\\temp\\bom.csv' }, 'bom_csv export');
  const f2d = await dl2.catch(() => null);
  check(exp?.items === bom.totals.items && f2d?.suggestedFilename() === 'bom.csv', `bom_csv (${exp?.items} items)`);

  // ---------------------------------------------------------------- drawing parts list: hardware last
  await ok('create_drawing', { name: 'Plate assembly', parts_list: true, iso: false, side: false });
  const dl3 = page.waitForEvent('download', { timeout: 15000 });
  await ok('export_drawing', { format: 'dxf', path: 'C:\\temp\\plate.dxf' });
  const dxfFile = await dl3.catch(() => null);
  const dxf = dxfFile ? await (await import('node:fs/promises')).readFile(await dxfFile.path(), 'utf8') : '';
  const iScrew = dxf.indexOf('HEX CAP SCREW 1/4-20 X 1-1/4 GRADE 5 ZINC'), iStrut = dxf.indexOf('P1000T STRUT');
  check(iScrew > 0 && dxf.includes('FLAT WASHER SAE 1/4 ZINC') && dxf.includes('ALUMINUM'), 'the parts list has the hardware rows and the T-slot is aluminum');
  check(iStrut > 0, 'the strut is in the parts list');
  await page.evaluate(() => window.jdcad.setWorkspace('design'));
  await page.waitForTimeout(400);

  // ---------------------------------------------------------------- save + reopen
  const before = (await parts()).length;
  const text = await page.evaluate(() => window.jdcad.doc.serialize());
  await page.evaluate(async (tx) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(tx)); }, text);
  await settle();
  const after = await parts();
  check(after.length === before && after.some((p) => p.size === '3/8-16' && p.material === 'steel_gr8'), `the parts come back with the design (${after.length})`);

  // ---------------------------------------------------------------- light theme
  await page.evaluate((id) => window.jdcad.setSelection([{ kind: 'body', bodyId: id }]), after.find((p) => p.role === 'part').id);
  await page.evaluate(() => { const a = window.jdcad; a.prefs.theme = 'light'; a.applyTheme(); });
  await page.waitForTimeout(200);
  await h.shot('flow13_light');
  await page.evaluate(() => { const a = window.jdcad; a.prefs.theme = 'dark'; a.applyTheme(); });

  check(h.logs.filter((l) => !/favicon/.test(l)).length === 0, `no console errors (${h.logs.join(' | ').slice(0, 600)})`);
} catch (e) {
  console.error(e);
  check(false, `flow13 crashed: ${e.message}`);
} finally {
  await h.close();
}
