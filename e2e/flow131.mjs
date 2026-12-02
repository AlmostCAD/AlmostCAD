// CUT (0.116.0), part 1: nesting parts on sheets, driven as a person would.
//   - the workspace menu has CUT right after SHOP; NEST (PARTS, SHEETS, NEST, ARRANGE, DISPLAY) and PROGRAM
//   - the browser: Parts (0), Nests (0), Stock; the NEST panel: Add Parts
//   - Add Parts shows the design: a sheet metal part picked by a click on it (its flat pattern previewed small), 4 of
//     it; a plate picked by its top face, Carbon steel plate, its thickness from the design (1/4"); a sketch profile,
//     24 ga, rotation None - "From the design" refused first in words (a profile has no thickness); a DXF file's two
//     outlines (16 ga); after OK the nest picture again
//   - Stock Library: the coil row taken out, 48" x 96" (any material) 4 on hand
//   - Nest: the preview drawn while the dialog is open, the rotation step 45 previewed again, OK: one nest per material
//     and thickness, every part clear of the others by the part gap and inside the edge margin (checked here on the
//     outlines), the NEST panel's utilization and sheets
//   - by hand: a part dragged to an empty spot (kept, Ctrl+Z puts it back), dragged onto another (put back, said), R
//     turns a part a quarter, a part with rotation None refuses to turn, two copies swapped (Shift+click)
//   - the design changes (the flange taller): the nest is out of date in the panel and the browser, Nest Again
//   - Keep Remnants: the offcuts in the stock library; a new nest uses a remnant first
//   - Save and reopen: the parts and nests as they were; no console errors
import { launch } from './harness.mjs';
import { writeDXF } from '../src/io/dxf.js';
import { placePart, shapeOf, clash, partBox } from '../src/cut/geom.js';

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
const texts = (sel) => ev((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.trim()), sel);
const tree = () => texts('#browser .tree-row');
const dlgTitle = () => ev(() => document.querySelector('.cmd-dialog .fp-title')?.textContent.trim() || null);
const screenOf = (p) => ev((q) => { const vp = window.jdcad.vp; const s = vp.toScreen(q); const r = vp.dom.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }, p);
const clickAt = async (p, mods = []) => { const s = await screenOf(p); await page.mouse.move(s.x, s.y); await wait(150); for (const m of mods) await page.keyboard.down(m); await page.mouse.click(s.x, s.y); for (const m of mods) await page.keyboard.up(m); await wait(300); };
const ribbon = async (id) => { await page.click(`.tb-big[data-cmd="${id}"]`); await wait(400); };
const ok = async () => { await page.click('.cmd-dialog .fpanel-foot .btn.primary'); await wait(600); };
const row = (label) => `.cmd-dialog .drow:has(> label[title="${label}"])`;
const pick = (label, value) => page.selectOption(`${row(label)} select`, value);
const fillv = async (label, v) => { await page.fill(`${row(label)} input`, String(v)); await wait(150); };
const cut = () => ev(() => JSON.parse(JSON.stringify(window.jdcad.doc.data.cut || null)));
const idle = () => page.waitForFunction(() => !window.jdcad.command, null, { timeout: 60000 }).catch(() => {});
const panelText = () => ev(() => document.querySelector('#cut-nest')?.textContent || '');
const toasts = [];
await page.exposeFunction('noteToast', (t) => toasts.push(t));
await ev(() => new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList?.contains('toast')) window.noteToast(n.textContent); }).observe(document.body, { childList: true, subtree: true }));

/** The placed outlines (in each sheet's own inches) of every nest, from the page, and each part's geometry. */
async function placedOf() {
  return ev(() => {
    const w = window.jdcad.cutWs;
    return w.nests().map((n) => ({ id: n.id, key: n.key, settings: n.settings, sheets: n.sheets.map((s) => ({ stock: s.stock, length: s.length, placed: s.placed.map((q) => ({ ...q, geom: w.geomOf(q.id) })) })) }));
  });
}

try {
  // ---------------------------------------------------------------- the design: a sheet metal part, a plate, a profile
  await call('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: 'origin', size: [10, 6] }] });
  const base = await call('add_feature', { command: 'sm.flange', inputs: { sel: { sketch: 'Sketch1' }, rule: 'galv-16' } });
  const sheetBody = base.result?.bodies_created?.[0];
  const fl = await call('add_feature', { command: 'sm.flange', inputs: { sel: { body: sheetBody, edge: { near: [10, 3, 0.0598] } }, height: '1 in' } });
  check(base.ok && fl.ok, `a 16 ga sheet metal part with a flange (${base.error || fl.error || ''})`);
  await call('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', corner: [30, 0], size: [8, 5] }, { type: 'circle', center: [34, 2.5], radius: 1 }] });
  const pl = await call('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch2' }, d1: '1/4 in', op: 'new' } });
  check(pl.ok, `a 1/4" plate with a 2" hole (${pl.error || ''})`);
  await call('create_sketch', { plane: 'XY', geometry: [{ type: 'circle', center: [60, 4], radius: 4 }] });
  await call('set_view', { view: 'top' });
  await wait(500);

  // ---------------------------------------------------------------- the workspace
  await page.click('.ws-switch');
  await wait(300);
  const wsItems = await texts('.menu .menu-item .mi-label');
  check(wsItems.indexOf('CUT') === wsItems.indexOf('SHOP') + 1, `CUT right after SHOP (${wsItems.join(', ')})`);
  // (0.117.0 m117) one order for the shop's output workspaces: CUT, PRINT, MANUFACTURE
  check(wsItems.indexOf('PRINT') === wsItems.indexOf('CUT') + 1 && wsItems.indexOf('MANUFACTURE') === wsItems.indexOf('PRINT') + 1, `PRINT and MANUFACTURE right after CUT (${wsItems.join(', ')})`);
  await page.locator('.menu .menu-item', { hasText: /^CUT$/ }).first().click();
  await page.waitForFunction(() => window.jdcad.workspace === 'cutting', null, { timeout: 20000 }).catch(() => {});
  check(JSON.stringify(await texts('.tb-tabs .tb-tab')) === '["NEST","PROGRAM"]', `tabs NEST and PROGRAM (${await texts('.tb-tabs .tb-tab')})`);
  const groups = await texts('.tb-group .tb-group-label');
  check(['PARTS', 'SHEETS', 'NEST', 'ARRANGE', 'DISPLAY'].every((g) => groups.includes(g)), `NEST's groups (${groups.join(', ')})`);
  check((await tree()).some((t) => /^Parts\s*\(0\)/.test(t)) && (await tree()).some((t) => /^Nests\s*\(0\)/.test(t)) && (await tree()).some((t) => /^Stock/.test(t)), `the browser: Parts (0), Nests (0), Stock (${(await tree()).join(' | ')})`);
  check(/No parts to cut yet/.test(await panelText()), 'the NEST panel: no parts yet, Add Parts');
  check(await ev(() => !!document.querySelector('.tb-big[data-cmd="cut.nest"]')), 'Nest is on the ribbon');

  // ---------------------------------------------------------------- Add Parts: the sheet metal part, picked by a click
  await ribbon('cut.addParts');
  check(await dlgTitle() === 'ADD PARTS', 'Add Parts opens its dialog');
  check(await ev(() => window.jdcad.cutWs.show) === 'design', 'the design is shown to pick from');
  check(await ev(() => document.querySelector('.cmd-dialog .fpanel-foot .btn.primary').disabled), 'OK waits for something to cut');
  await ev(() => window.jdcad.vp.fitAll());
  await wait(400);
  await clickAt([5, 3, 0.0598]);
  check(/1 selected/.test(await ev(() => document.querySelector('.cmd-dialog .selinp')?.textContent || '')), 'a click on the sheet metal part picks it');
  await page.waitForFunction(() => document.querySelectorAll('.cut-thumb svg').length === 1, null, { timeout: 15000 }).catch(() => {});
  const thumb = await ev(() => document.querySelector('.cut-thumb')?.title || '');
  check(/^10\.\d+" x 6"|^6" x 10\.\d+"/.test(thumb), `its flat pattern previewed: ${thumb}`);
  await fillv('Quantity', 4);
  await ok();
  await idle();
  let c = await cut();
  check(c?.parts?.length === 1 && c.parts[0].src.kind === 'flat' && c.parts[0].qty === 4 && c.parts[0].gauge === '16', `the part: its flat pattern, 4 of it, 16 ga from the design (${JSON.stringify(c?.parts?.[0])})`);
  check(await ev(() => window.jdcad.cutWs.show) === 'nest', 'after OK the nest picture again');

  // ---------------------------------------------------------------- the plate by its top face
  await ribbon('cut.addParts');
  await ev(() => window.jdcad.vp.fitAll());
  await wait(400);
  await clickAt([31, 1, 0.25]);
  await pick('Material', 'cs');
  await fillv('Quantity', 3);
  await ok();
  await idle();
  c = await cut();
  const plate = c.parts.find((p) => p.src.kind === 'face');
  check(plate && plate.material === 'cs' && Math.abs(plate.T - 0.25) < 1e-9 && plate.qty === 3, `the plate: carbon steel 1/4" from the design, 3 of it (${JSON.stringify(plate)})`);

  // ---------------------------------------------------------------- a sketch profile: no thickness in the design
  await ribbon('cut.addParts');
  await ev(() => window.jdcad.vp.fitAll());
  await wait(400);
  await clickAt([60, 6.5, 0]);
  check(/1 selected/.test(await ev(() => document.querySelector('.cmd-dialog .selinp')?.textContent || '')), 'the sketch profile picked');
  await pick('Rotation', 'none');
  await fillv('Quantity', 2);
  await page.click('.cmd-dialog .fpanel-foot .btn.primary');
  await wait(800);
  const msg = await ev(() => document.querySelector('.cmd-dialog .msg')?.textContent || '');
  check(/Thickness: this part has none in the design/.test(msg), `"From the design" refused in words for a profile (${msg})`);
  await pick('Thickness', '0.0276');
  await ok();
  await idle();
  c = await cut();
  const prof = c.parts.find((p) => p.src.kind === 'profile');
  check(prof && prof.gauge === '24' && prof.grain === 'none', `the profile: 24 ga, rotation None (${JSON.stringify(prof)})`);

  // ---------------------------------------------------------------- a DXF file's outlines (any program's)
  const dxf = writeDXF({ units: 'in', layers: [{ name: '0', color: 7 }, { name: 'ETCH', color: 3 }], entities: [
    { type: 'POLYLINE', layer: '0', pts: [[0, 0], [7, 0], [0, 7]], closed: true },
    { type: 'POLYLINE', layer: '0', pts: [[20, 0], [26, 0], [26, 3], [20, 3]], bulges: [0, 1, 0, 0], closed: true },
    { type: 'LINE', layer: 'ETCH', a: [1, 1], b: [3, 1] },
  ] });
  await ribbon('cut.addParts');
  await ev((text) => { const own = { importFile: async () => ({ path: 'C:\\Users\\me\\Parts\\Gussets.dxf', name: 'Gussets.dxf', text }) }; window.jdcadHost = new Proxy({}, { get: (_t, k) => own[k] || (async () => null) }); }, dxf);
  await page.locator('.cmd-dialog .btn', { hasText: 'From DXF File…' }).click();
  await wait(600);
  await ev(() => { delete window.jdcadHost; });
  check(/Gussets\.dxf: 2 outlines/.test(await ev(() => document.querySelector('.cmd-dialog')?.textContent || '')), 'the DXF read: 2 outlines (the ETCH line a mark)');
  check(await ev(() => document.querySelectorAll('.cut-thumb svg').length) === 2, 'both previewed');
  await pick('Thickness', '0.0598');
  await ok();
  await idle();
  c = await cut();
  check(c.parts.filter((p) => p.src.kind === 'dxf').map((p) => p.name).join(',') === 'Gussets 1,Gussets 2', `the DXF parts named by the file (${c.parts.map((p) => p.name)})`);
  check((await tree()).some((t) => /^Parts\s*\(5\)/.test(t)), 'the browser: Parts (5)');

  // ---------------------------------------------------------------- Stock Library: no coil, four 48 x 96 on hand
  await ribbon('cut.stock');
  check(await dlgTitle() === 'STOCK LIBRARY', 'Stock Library opens');
  const rows = await ev(() => [...document.querySelectorAll('.cut-st-row:not(.cut-st-head)')].map((r) => [...r.querySelectorAll('select')].map((s) => s.value).join('|')));
  check(rows.length === 4 && rows[3].startsWith('coil60|galv'), `the starting library: three sheet sizes and galvanized coil (${rows.join('; ')})`);
  await page.locator('.cut-st-row:not(.cut-st-head)').nth(3).locator('button').click();
  await page.locator('.cut-st-row:not(.cut-st-head)').nth(0).locator('input').fill('4');
  await ok();
  const lib = await ev(() => window.jdcad.prefs.cutStock.library);
  check(lib.length === 3 && lib[0].size === '48x96' && lib[0].onHand === 4, `saved: no coil, 4 of 48" x 96" (${JSON.stringify(lib)})`);

  // ---------------------------------------------------------------- Nest: previewed, then kept
  await ribbon('cut.nest');
  check(await dlgTitle() === 'NEST', 'Nest opens its dialog');
  const gap = await ev(() => document.querySelector('.cmd-dialog .drow:has(> label[title="Part Gap"]) input').value);
  const margin = await ev(() => document.querySelector('.cmd-dialog .drow:has(> label[title="Edge Margin"]) input').value);
  check(/^0\.25/.test(gap) && /^0\.125/.test(margin), `the shop's defaults: part gap ${gap}, edge margin ${margin}`);
  await page.waitForFunction(() => !!window.jdcad.cutWs.preview, null, { timeout: 30000 }).catch(() => {});
  check(await ev(() => window.jdcad.cutWs.preview?.length) === 3, 'the preview: three nests (galvanized 16 ga, 24 ga, 1/4 plate) drawn while the dialog is open');
  check(await ev(() => window.jdcad.cutWs.items.length) > 0 && /Preview/.test(await panelText()), 'the preview\'s parts on the canvas, the panel says Preview');
  await pick('Rotation Step', '45');
  await page.waitForFunction(() => window.jdcad.cutWs.preview?.[0]?.settings?.step === 45, null, { timeout: 30000 }).catch(() => {});
  check(await ev(() => window.jdcad.cutWs.preview?.[0]?.settings?.step) === 45, 'Rotation Step 45: previewed again');
  await fillv('Time Limit (s)', 2);
  await page.click('.cmd-dialog .fpanel-foot .btn.primary');
  await page.waitForFunction(() => !window.jdcad.command && (window.jdcad.doc.data.cut?.nests?.length || 0) === 3, null, { timeout: 90000 }).catch(() => {});
  c = await cut();
  check(c.nests.length === 3 && c.nests.every((n) => n.sheets.length >= 1 && n.left.length === 0), `three nests, every part placed (${c.nests.map((n) => `${n.key}: ${n.sheets.length} sheet(s), left ${n.left.length}`).join('; ')})`);
  check(c.settings.step === 45 && c.settings.timeLimit === 2, 'the settings kept with the design');
  check(c.nests.every((n) => n.sheets.every((s) => s.stock.id === '48x96')), 'on the 48" x 96" sheets (no coil in the library now)');

  // every part clear of every other by the part gap, inside the edge margin, on the true outlines
  const clearAll = async () => {
    const all = await placedOf();
    let bad = 0, n = 0;
    for (const ne of all) {
      for (const s of ne.sheets) {
        const sh = s.placed.map((q) => shapeOf(placePart(q.geom, q)));
        for (let i = 0; i < sh.length; i++) {
          n++;
          const b = sh[i].box;
          if (b.x0 < 0.125 - 1e-6 || b.y0 < 0.125 - 1e-6 || b.x1 > s.stock.w - 0.125 + 1e-6 || b.y1 > s.stock.h - 0.125 + 1e-6) bad++;
          for (let j = i + 1; j < sh.length; j++) if (clash(sh[i], sh[j], ne.settings.gap)) bad++;
        }
      }
    }
    return { bad, n };
  };
  let cl = await clearAll();
  check(cl.n === 4 + 3 + 2 + 2 && cl.bad === 0, `all ${cl.n} parts clear by the part gap and inside the margin (${cl.bad} problems)`);
  check(/Utilization/.test(await panelText()) && /SHEETS/.test(await panelText()), 'the NEST panel: utilization and the sheets');
  check((await tree()).some((t) => /^Nests\s*\(3\)/.test(t)), 'the browser: Nests (3)');
  check(toasts.some((t) => /3 nests, 3 sheets/.test(t)), `said when done (${toasts.slice(-2).join(' | ')})`);

  // ---------------------------------------------------------------- by hand: drag, a refused drag, turn, swap
  const galv16 = c.nests.find((n) => n.key === 'galv|0.0598');
  await ev((id) => { window.jdcad.cutWs.current = id; window.jdcad.cutWs.refresh(); }, galv16.id);
  const itemCenter = (nestId, k, pk) => ev(([a, b, cc]) => { const it = window.jdcad.cutWs.items.find((x) => x.nestId === a && x.k === b && x.pk === cc); const bx = it.shape.box; return [(bx.x0 + bx.x1) / 2, (bx.y0 + bx.y1) / 2, 0]; }, [nestId, k, pk]);
  await ev(([id]) => window.jdcad.cutWs.focusSheet(id, 0), [galv16.id]);
  await wait(500);
  const frame = await ev((id) => window.jdcad.cutWs.frames.find((f) => f.nestId === id && f.k === 0), galv16.id);
  const k0 = galv16.sheets[0].placed.findIndex((q) => c.parts.find((p) => p.id === q.id).src.kind === 'flat');
  const from = await itemCenter(galv16.id, 0, k0);
  const to = [frame.ox + 80, frame.oy + 30, 0];
  const s1 = await screenOf(from), s2 = await screenOf(to);
  await page.mouse.move(s1.x, s1.y); await page.mouse.down(); await page.mouse.move(s1.x + 20, s1.y, { steps: 3 }); await page.mouse.move(s2.x, s2.y, { steps: 8 }); await wait(200); await page.mouse.up();
  await wait(600);
  let after = (await cut()).nests.find((n) => n.id === galv16.id).sheets[0].placed[k0];
  const was = galv16.sheets[0].placed[k0];
  check(Math.abs(after.x - was.x - (to[0] - from[0])) < 0.2 && Math.abs(after.y - was.y - (to[1] - from[1])) < 0.2, `a part dragged to an empty spot is kept there (${was.x.toFixed(2)},${was.y.toFixed(2)} -> ${after.x.toFixed(2)},${after.y.toFixed(2)})`);
  await page.keyboard.press('Control+z');
  await wait(600);
  after = (await cut()).nests.find((n) => n.id === galv16.id).sheets[0].placed[k0];
  check(Math.abs(after.x - was.x) < 1e-9 && Math.abs(after.y - was.y) < 1e-9, 'Ctrl+Z puts it back as one step');
  // onto another part: put back, and said
  const other = galv16.sheets[0].placed.findIndex((q, i) => i !== k0);
  const onto = await itemCenter(galv16.id, 0, other);
  const s3 = await screenOf(from), s4 = await screenOf(onto);
  await page.mouse.move(s3.x, s3.y); await page.mouse.down(); await page.mouse.move(s3.x + 20, s3.y, { steps: 3 }); await page.mouse.move(s4.x, s4.y, { steps: 8 }); await wait(200); await page.mouse.up();
  await wait(600);
  after = (await cut()).nests.find((n) => n.id === galv16.id).sheets[0].placed[k0];
  check(Math.abs(after.x - was.x) < 1e-9 && toasts.some((t) => /put back where it was/.test(t)), `dropped on another part: put back and said (${toasts.slice(-1)})`);
  // R turns the picked part (a quarter at the step it was nested with... 45 here) if there is room
  await clickAt(await itemCenter(galv16.id, 0, k0));
  check(await ev(() => window.jdcad.cutWs.picked.length) === 1 && /SHEET|At/.test(await panelText()), 'a click picks a part: the panel shows it');
  const a0 = (await cut()).nests.find((n) => n.id === galv16.id).sheets[0].placed[k0].a;
  await page.keyboard.press('r');
  await wait(600);
  const a1 = (await cut()).nests.find((n) => n.id === galv16.id).sheets[0].placed[k0].a;
  check(a1 !== a0 || toasts.some((t) => /cannot turn there/.test(t)), `R turns it by the step, or says why not (${a0} -> ${a1})`);
  // the profile, rotation None, refuses
  const p24 = c.nests.find((n) => n.key === 'galv|0.0276');
  await ev(([id]) => window.jdcad.cutWs.focusSheet(id, 0), [p24.id]);
  await wait(400);
  await clickAt(await itemCenter(p24.id, 0, 0));
  await page.keyboard.press('r');
  await wait(400);
  check(toasts.some((t) => /keeps its turn: its rotation rule is "None \(as drawn\)"/.test(t)), 'a part with rotation None keeps its turn, in words');
  // swap two copies of the sheet metal part (Shift+click the second)
  // two copies standing the same way (each keeps its own turn in the other's place)
  const flatCopies = galv16.sheets[0].placed.map((q, i) => [q, i]).filter(([q]) => q.id === c.parts[0].id);
  const turnOf = (a) => ((a % 180) + 180) % 180;
  const sameTurn = flatCopies.find(([q], i) => flatCopies.some(([r], j) => j !== i && turnOf(r.a) === turnOf(q.a)));
  const copies = flatCopies.filter(([q]) => turnOf(q.a) === turnOf(sameTurn[0].a)).slice(0, 2).map(([, i]) => i);
  await ev(([id]) => window.jdcad.cutWs.focusSheet(id, 0), [galv16.id]);
  await wait(400);
  await clickAt(await itemCenter(galv16.id, 0, copies[0]));
  await clickAt(await itemCenter(galv16.id, 0, copies[1]), ['Shift']);
  check(await ev(() => window.jdcad.cutWs.picked.length) === 2, 'Shift+click: two picked');
  const before = (await cut()).nests.find((n) => n.id === galv16.id).sheets[0].placed;
  await ribbon('cut.swap');
  const swapped = (await cut()).nests.find((n) => n.id === galv16.id).sheets[0].placed;
  check(swapped[copies[0]].n === before[copies[1]].n && swapped[copies[1]].n === before[copies[0]].n && Math.abs(swapped[copies[0]].x - before[copies[0]].x) < 0.01 && Math.abs(swapped[copies[0]].y - before[copies[0]].y) < 0.01, `Swap Parts: each copy where the other was (${JSON.stringify(before.map((q) => q.n))} -> ${JSON.stringify(swapped.map((q) => q.n))})`);
  cl = await clearAll();
  check(cl.bad === 0, `after the moves every part still clear (${cl.bad})`);

  // ---------------------------------------------------------------- the design changes: out of date, Nest Again
  const ed = await call('edit_feature', { feature: 'Flange2', inputs: { height: '1.5 in' } });
  check(ed.ok, `the flange made taller in the design (${ed.error || ''})`);
  // (the change was made in DESIGN) back to CUT by the workspace menu
  await page.click('.ws-switch');
  await wait(300);
  await page.locator('.menu .menu-item', { hasText: /^CUT$/ }).first().click();
  await page.waitForFunction(() => window.jdcad.workspace === 'cutting', null, { timeout: 20000 }).catch(() => {});
  await ev((id) => { window.jdcad.cutWs.current = id; window.jdcad.cutWs.refresh(); window.jdcad.browser.render(); }, galv16.id);
  await page.waitForFunction(() => /Out of date/.test(document.querySelector('#cut-nest')?.textContent || ''), null, { timeout: 30000 }).catch(() => {});
  check(/Out of date: Body1 changed in the design/.test(await panelText()), `the panel: out of date (${(await panelText()).slice(0, 120)})`);
  check(await ev((id) => !!document.querySelector(`#browser .tree-row[data-key="cutNest_${id}"] .tstatus`), galv16.id), 'the nest\'s browser row is marked');
  await page.locator('#cut-nest button', { hasText: 'Nest Again' }).click();
  await page.waitForFunction(() => !/Out of date/.test(document.querySelector('#cut-nest')?.textContent || ''), null, { timeout: 60000 }).catch(() => {});
  check(!/Out of date/.test(await panelText()), 'Nest Again: up to date');
  const g2 = await ev((id) => { const w = window.jdcad.cutWs; const pid = w.parts().find((p) => p.src.kind === 'flat').id; return w.geomOf(pid); }, null);
  const bb = partBox(g2);
  check(Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0) > 11.3, `the part follows the design: its flat pattern longer (${(bb.x1 - bb.x0).toFixed(3)} x ${(bb.y1 - bb.y0).toFixed(3)})`);

  // ---------------------------------------------------------------- Keep Remnants; a new nest uses one first
  await page.click('.tb-tabs .tb-tab:has-text("PROGRAM")');
  await wait(300);
  await ribbon('cut.remnants');
  check(await dlgTitle() === 'KEEP REMNANTS', 'Keep Remnants opens');
  await ok();
  const rem = await ev(() => window.jdcad.prefs.cutStock.remnants);
  check(rem.length >= 3 && rem.every((r) => r.w >= 12 && r.h >= 12), `an offcut of each sheet kept (${rem.map((r) => r.name).join(', ')})`);
  check((await ev(() => window.jdcad.prefs.cutStock.library[0].onHand)) < 4, 'the sheets cut came off the stock on hand');
  await call('cut', { action: 'nest', nest: 'Carbon steel plate 1/4"', time_limit_s: 1, tries: 2 });
  c = await cut();
  check(c.nests.find((n) => n.key === 'cs|0.2500').sheets[0].stock.kind === 'remnant', 'nested again: the plate\'s remnant first');

  // ---------------------------------------------------------------- Save and reopen
  const saved = await ev(() => window.jdcad.doc.serialize());
  await ev(async (t) => { const a = window.jdcad; const D = a.doc.constructor; await a.loadDoc(D.parse(t)); }, saved);
  await wait(2500);
  const re = await cut();
  check(JSON.stringify(re.parts) === JSON.stringify(c.parts) && JSON.stringify(re.nests.map((n) => n.sheets.map((s) => s.placed))) === JSON.stringify(c.nests.map((n) => n.sheets.map((s) => s.placed))), 'reopened: the parts and nests as they were');
  await ev(() => window.jdcad.cutWs.refreshGeometry(true));
  await wait(1500);
  check(await ev(() => window.jdcad.cutWs.parts().every((p) => window.jdcad.cutWs.geom.get(p.id)?.geom)), 'every part\'s outline worked out again from the reopened design (the DXF kept in it)');
  await h.shot('flow131_cut_nest');

  const errs = h.logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|DevTools/.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
