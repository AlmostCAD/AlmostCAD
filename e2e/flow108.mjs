// BUILDING (0.105.0): an architect's model as real elements, as a user on the made-up sample office
// (test/fixtures/building/sample-office-ifc4-mm.ifc; the same office in feet and IFC2x3 reads alike):
//   - the workspace menu has BUILDING right after TAKEOFF; its first tab (BUILDING; DRAW and MODIFY come after) has OPEN, VIEW, SHOW, INSPECT, SEND; with nothing
//     open the panel says what to do and the commands that need a model are off
//   - Open Building Model… (the file handed over as the picker would): the toast says what was read, the browser has
//     Levels, Walls, Doors, Windows ... Rooms and Shapes with their counts, one undo step 'Open building model'
//   - a click in the canvas on a wall, a door and a room: PROPERTIES shows Type / Thickness / Height ..., Mark / Size /
//     Host wall, Number / Area / Ceiling; a shape says it is one and why
//   - a level's plan: the cut at the cut height, the room tags "202 / NAME / n sq ft" and the door marks; Cut Height… (one
//     undo step); 3D again
//   - an eye puts a kind away (one undo step) and Undo brings it back; furniture starts hidden
//   - Counts… says real / shape / total and the notes; Export Element List… makes the CSV
//   - Save, then reopen with the source file moved away: the building shows and PROPERTIES reads the same
//   - a file that is not IFC or RVT and one with nothing to read are refused in words; Remove (one undo step)
//   - no console errors
// JDCAD_SHOTS=<folder>: pictures of the screens (the dark theme; E2E_THEME=light for the light one).
import path from 'node:path';
import fs from 'node:fs';
import { launch } from './harness.mjs';

const h = await launch();
const { page, check } = h;
const SHOTS = process.env.JDCAD_SHOTS ? path.resolve(process.env.JDCAD_SHOTS) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const tag = process.env.E2E_THEME === 'light' ? '-light' : '';
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}${tag}.png`), timeout: 120000 }); };
const wait = (ms) => page.waitForTimeout(ms);
const ev = (fn, arg) => page.evaluate(fn, arg);
const FIX = new URL('../test/fixtures/building/sample-office-ifc4-mm.ifc', import.meta.url);
const bytes = [...fs.readFileSync(FIX)];
const undoTop = () => ev(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const steps = () => ev(() => window.jdcad.doc.history.undoStack.length);
// toasts the page showed (a recorder survives a reload; the page's first toast counts twice in a batch: count elements)
await page.evaluate(() => {
  window.__toasts = [];
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList?.contains('toast')) window.__toasts.push(n.textContent); }).observe(document, { childList: true, subtree: true });
});
const toasts = () => ev(() => window.__toasts.slice());
const rows = () => ev(() => [...document.querySelectorAll('#browser .tree-row, .browser .tree-row')].map((r) => ({ name: r.querySelector('.tn')?.textContent || '', badge: r.querySelector('.badge')?.textContent || '', vis: r.querySelector('.vis') ? !r.querySelector('.vis').classList.contains('off') : null, icon: r.querySelector('.ti use, .ti')?.getAttribute?.('data-icon') || '' })));
const row = async (name) => (await rows()).find((r) => r.name === name);
// (rows that can be edited, 0.106.0 part B3, are boxes: read by their label and what they hold)
const props = () => ev(() => {
  const p = document.getElementById('building-props');
  if (!p || p.style.display === 'none') return null;
  return { title: p.querySelector('.fp-title')?.textContent, heads: [...p.querySelectorAll('.dgroup-head')].map((x) => x.textContent), rows: Object.fromEntries([...[...p.querySelectorAll('.dc-row')].map((r) => [r.querySelector('.dc-k').textContent, r.querySelector('.dc-v').textContent]), ...[...p.querySelectorAll('.drow')].map((r) => [r.querySelector('label')?.textContent, r.querySelector('select')?.selectedOptions[0]?.textContent ?? r.querySelector('input')?.value ?? r.querySelector('.dc-v')?.textContent]).filter((x) => x[0])]), hints: [...p.querySelectorAll('.sl-hint')].map((x) => x.textContent) };
});
const win = (title) => ev((t) => {
  const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === t);
  if (!m) return null;
  return { rows: [...m.querySelectorAll('.drow')].filter((r) => r.querySelector('.dc-v')).map((r) => [r.querySelector('label').textContent, r.querySelector('.dc-v').textContent]), hints: [...m.querySelectorAll('.sl-hint')].map((x) => x.textContent), buttons: [...m.querySelectorAll('.modal-foot button')].map((b) => b.textContent), labels: [...m.querySelectorAll('.drow label')].map((l) => l.textContent), input: m.querySelector('input')?.value };
}, title);
const press = (title, label) => ev(([t, l]) => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === t); const b = [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === l); b?.click(); return !!b; }, [title, label]);
const openIt = (name = 'Sample Office.ifc', data = bytes) => ev(([n, d]) => window.jdcad.buildingWs.openBytes({ name: n, bytes: new Uint8Array(d) }), [name, data]);
/** The canvas pixel of an element's middle (its mesh box, in view). */
const screenOf = (id) => ev((id) => {
  const w = window.jdcad.buildingWs, c = w.cur, k = c.index.get(id), e = c.prepared.elements[k], O = c.prepared.origin;
  const m = w.vp.toScreen([(e.box.min[0] + e.box.max[0]) / 2 - O[0], (e.box.min[1] + e.box.max[1]) / 2 - O[1], (e.box.min[2] + e.box.max[2]) / 2 - O[2]]);
  const r = w.vp.dom.getBoundingClientRect();
  return { x: r.left + m.x, y: r.top + m.y, ok: m.x > 0 && m.y > 0 && m.x < r.width && m.y < r.height };
}, id);
const idOf = (kind, textMatch = '') => ev(([k, t]) => { const w = window.jdcad.buildingWs; const b = w.building; return b.order.find((id) => b.info[id].kind === k && b.info[id].real !== false && (!t || JSON.stringify(b.info[id]).includes(t))) || null; }, [kind, textMatch]);

try {
  // ------------------------------------------------------------ the workspace menu and the tab
  await ev(() => window.jdcad.setWorkspace('building'));
  await wait(500);
  const wsNames = await ev(() => window.jdcad.workspaceMenu().map((x) => x.label));
  check(wsNames.indexOf('BUILDING') === wsNames.indexOf('TAKEOFF') + 1, `BUILDING right after TAKEOFF (${wsNames.join(', ')})`);
  const tab = await ev(() => ({ tabs: [...document.querySelectorAll('.tb-tabs > *')].map((t) => t.textContent.trim()), groups: [...document.querySelectorAll('.tb-group-label')].map((g) => g.textContent.trim()), big: [...document.querySelectorAll('.tb-big')].map((b) => [b.dataset.cmd, b.disabled]) }));
  check(tab.tabs.includes('BUILDING') && tab.groups.join('|') === 'OPEN|VIEW|SHOW|INSPECT|SEND', `the BUILDING tab has OPEN, VIEW, SHOW, INSPECT, SEND (${tab.tabs.join(',')}; ${tab.groups.join('|')})`);
  check(tab.big.find((b) => b[0] === 'building.open') && tab.big.find((b) => b[0] === 'building.open')[1] === false && tab.big.find((b) => b[0] === 'building.new')[1] === false && tab.big.filter((b) => b[0] !== 'building.open' && b[0] !== 'building.new').every((b) => b[1]), 'with nothing open only Open Building Model… and New Building are on');
  const empty = await ev(() => { const p = document.getElementById('building-panel'); return { shown: p && p.style.display !== 'none', title: p?.querySelector('.fp-title')?.textContent, hint: p?.querySelector('.sl-hint')?.textContent, btn: p?.querySelector('.btn')?.textContent }; });
  check(empty.shown && empty.title === 'BUILDING' && /^Open an architect's model/.test(empty.hint) && empty.btn === 'Open Building Model…', `the empty state says what to do (${JSON.stringify(empty)})`);
  check(!!(await row('No building model')), 'the browser says "No building model"');
  await shot('01-empty');

  // ------------------------------------------------------------ open
  const before = await steps();
  const wait0 = ev(() => window.jdcad.buildingWs.openBytes);
  void wait0;
  const reading = openIt();
  await wait(60);
  const during = await ev(() => ({ has: !!window.jdcad.buildingWs.reading, panel: document.getElementById('building-panel')?.querySelector('.sl-hint')?.textContent || '', t: [...document.querySelectorAll('.toast')].map((x) => x.textContent) }));
  const res = await reading;
  check(!!res && /real|built/.test(res.summary), `the file is read (${res?.summary})`);
  if (during.has) { check(/^Reading Sample Office\.ifc/.test(during.panel) && during.t.some((x) => /^Reading Sample Office\.ifc… \(Esc stops it\)/.test(x)), `while it reads: the panel and the toast say so (${during.panel.slice(0, 60)})`); await shot('02-reading'); }
  await wait(800);
  const tt = await toasts();
  check(tt.some((x) => /^.+: \d+ elements \(\d+ walls?, /.test(x) && /rooms?/.test(x) && /shapes?/.test(x)), `the toast says what was read (${tt.filter((x) => /elements \(/.test(x)).join(' | ')})`);
  if (SHOTS) await shot('02b-done-toast');
  check((await steps()) === before + 1 && (await undoTop()) === 'Open building model', `one undo step, "Open building model" (${await undoTop()})`);
  check((await ev(() => document.getElementById('building-panel').style.display)) === 'none', 'the empty panel is gone');
  const r1 = await rows();
  const names = r1.map((r) => r.name);
  check(['Levels', 'Walls', 'Doors', 'Windows', 'Rooms', 'Shapes'].every((n) => names.includes(n)), `the browser has Levels, Walls, Doors, Windows, Rooms, Shapes (${names.join(', ')})`);
  const counts = await ev(() => Object.fromEntries(window.jdcad.buildingWs.building.report.kinds.map((k) => [k.kind, k])));
  check((await row('Walls')).badge === String(counts.wall.real) && Number(counts.wall.real) >= 9, `Walls shows its count (${(await row('Walls')).badge})`);
  check((await row('Rooms')).badge === String(counts.room.real), `Rooms shows its count (${(await row('Rooms')).badge})`);
  const lv = await ev(() => window.jdcad.buildingWs.building.levels.map((l) => l.name));
  check(lv.length === 3 && lv.every((n) => r1.some((r) => r.name === n)), `three levels listed (${lv.join(', ')})`);
  const shapesFolder = await row('Shapes');
  check(!!shapesFolder && Number(shapesFolder.badge.replace(/,/g, '')) > 0, `Shapes has a count (${shapesFolder?.badge})`);
  await shot('03-3d');

  // ------------------------------------------------------------ clicks (3D: the roof over everything; the plan: what is cut)
  const clickOn = async (id) => {
    await ev((id) => window.jdcad.buildingWs.fitElement(id), id);
    await wait(250);
    const p = await screenOf(id);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down(); await page.mouse.up();
    await wait(400);
    return p;
  };
  const roofId = await idOf('roof');
  await clickOn(roofId);
  let p = await props();
  check(!!p && /^Roof/i.test(p.heads[0] || '') && 'Thickness' in p.rows && 'Area' in p.rows, `a click in 3D on the roof: ${p?.heads[0]} (${Object.keys(p?.rows || {}).join(', ')})`);
  await shot('04-roof');
  const planOf = async (id) => { await ev((id) => { const w = window.jdcad.buildingWs; w.showPlan(w.building.info[id].level); }, id); await wait(700); };
  const wallId = await ev(() => { const b = window.jdcad.buildingWs.building; const hosts = new Set(b.order.map((id) => b.info[id].hostId).filter(Boolean)); const ok = (id) => b.info[id].kind === 'wall' && b.info[id].real && !hosts.has(id); return b.order.find((id) => ok(id) && b.info[id].fire) || b.order.find(ok); });
  await planOf(wallId);
  await clickOn(wallId);
  p = await props();
  const pickedNow = await ev(() => window.jdcad.buildingWs.picked);
  check(pickedNow === wallId && /^Wall/i.test(p?.heads[0] || ''), `a click on a wall in the plan opens PROPERTIES for a wall (${p?.heads[0]})`);
  check(['Type', 'Thickness', 'Height', 'Level', 'Length'].every((k) => k in (p?.rows || {})), `wall rows: ${Object.keys(p?.rows || {}).join(', ')}`);
  check(/["']/.test(p?.rows.Thickness || '') && /["']/.test(p?.rows.Height || ''), `thickness and height in the app's length words (${p?.rows.Thickness}, ${p?.rows.Height})`);
  await shot('05-wall');
  // (fix round 2) a wall of an odd thickness reads true: W2 is 7 1/4", the W1 partition 4 7/8" (not rounded to the half inch)
  for (const [mark, want] of [['310005', `0'-7 1/4"`], ['410005', `0'-4 7/8"`]]) {
    const wid = await ev((mark) => { const b = window.jdcad.buildingWs.building; return b.order.find((id) => b.info[id].kind === 'wall' && b.info[id].mark === mark); }, mark);
    await planOf(wid);
    await ev((id) => window.jdcad.buildingWs.pick(id), wid);
    await wait(400);
    const wp = await props();
    check(wp?.rows.Thickness === want, `wall ${mark}: Thickness reads ${want} (${wp?.rows.Thickness})`);
    // (0.106.0 B3) right after opening, an architect's wall is editable: a Type list and a Thickness box, never "delete it and draw it again"
    const edBoxes = await ev(() => { const q = document.getElementById('building-props'); const rows = [...q.querySelectorAll('.drow')]; const has = (l, tag) => rows.some((r) => r.querySelector('label')?.textContent === l && r.querySelector(tag)); return { type: has('Type', 'select'), thick: has('Thickness', 'input') || has('Thickness', 'select'), words: [...q.querySelectorAll('.sl-hint')].map((x) => x.textContent).find((t) => /delete it and draw it again/.test(t)) || '' }; });
    check(edBoxes.type && !edBoxes.words, `wall ${mark}, just opened: Type is a list and no "draw it again" words (${JSON.stringify(edBoxes)})`);
    if (mark === '310005') await shot('05b-wall-w2');
  }
  const doorId = await idOf('door');
  await planOf(doorId);
  await clickOn(doorId);
  p = await props();
  check(!!p && /^Door/i.test(p.heads[0] || '') && 'Mark' in p.rows && ('Size' in p.rows || ('Width' in p.rows && 'Height' in p.rows)) && 'Host wall' in p.rows, `a door: ${p?.heads[0]} (${Object.keys(p?.rows || {}).join(', ')})`);
  const dsize = p?.rows.Size || (p?.rows.Width && p?.rows.Height ? `${p.rows.Width} x ${p.rows.Height}` : '');   // (the rows that can be edited show the width and the height apart)
  check(/x/.test(dsize), `door size (${dsize})`);
  await shot('06-door');
  const roomId = await idOf('room');
  await planOf(roomId);
  await clickOn(roomId);
  p = await props();
  check(!!p && /^Room/i.test(p.heads[0] || '') && 'Number' in p.rows && 'Name' in p.rows && 'Area' in p.rows && 'Ceiling' in p.rows, `a room: ${p?.heads[0]} (${Object.keys(p?.rows || {}).join(', ')})`);
  check(/sq ft/.test(p?.rows.Area || ''), `room area in sq ft (${p?.rows.Area})`);
  await shot('07-room');
  await ev(() => window.jdcad.buildingWs.show3d());
  await wait(500);
  const shapeId = await ev(() => { const b = window.jdcad.buildingWs.building; return b.order.find((id) => b.info[id].real === false && !/FURNISH|FURNITURE/i.test(b.info[id].ifc)) || null; });
  if (shapeId) {
    await ev((id) => window.jdcad.buildingWs.pick(id), shapeId);
    await wait(300);
    p = await props();
    check(!!p && 'IFC class' in p.rows && /shape/i.test(p.hints.join(' ')), `a shape says it is one (${Object.keys(p?.rows || {}).join(', ')}; ${p?.hints[0]})`);
    await shot('08-shape');
  } else check(false, 'the sample has a shape');
  // a browser row picks too
  await ev(() => { document.querySelector('.tree-row[data-key="bd:wall"] .tw')?.click(); });
  await wait(300);
  const wallRows = await ev(() => document.querySelectorAll('.tree-row[data-bd-id]').length);
  check(wallRows > 0, `Walls opens its rows (${wallRows})`);
  await shot('09-browser-open');

  // ------------------------------------------------------------ an eye
  const s0 = await steps();
  await ev(() => document.querySelector('.tree-row[data-key="bd:door"] .vis')?.click());
  await wait(300);
  check((await steps()) === s0 + 1 && /^Hide doors/.test(await undoTop()), `an eye is one undo step (${await undoTop()})`);
  check((await row('Doors')).vis === false, 'Doors shows its eye closed');
  const doorHidden = await ev(() => window.jdcad.buildingWs.cur.meshes.get('door').visible);
  check(doorHidden === false, 'the doors are gone from the view');
  await ev(() => window.jdcad.undo());
  await wait(400);
  check((await row('Doors')).vis === true && (await ev(() => window.jdcad.buildingWs.cur.meshes.get('door').visible)), 'Undo brings the doors back');
  const furn = await ev(() => { const w = window.jdcad.buildingWs; return [...(w.view.hidden || [])]; });
  check(furn.every((t) => /Furnish|Furniture/i.test(t)), `only furniture starts hidden (${furn.join(', ') || 'none'})`);

  // ------------------------------------------------------------ a plan
  const lvName = lv[1];
  await ev((n) => { const w = window.jdcad.buildingWs; w.showPlan(w.building.levels.find((l) => l.name === n).id); }, lvName);
  await wait(900);
  const tags = await ev(() => [...document.querySelectorAll('.bd-room-tag')].map((t) => t.innerText.replace(/\n/g, ' / ')));
  check(tags.length > 0 && tags.every((t) => /^\S+ \/ .+ \/ [\d,]+ sq ft$/.test(t)), `room tags read "number / name / n sq ft" (${tags.slice(0, 3).join(' | ')})`);
  const marks = await ev(() => [...document.querySelectorAll('.bd-mark-tag')].map((t) => t.textContent));
  check(marks.length > 0, `door and window marks (${marks.slice(0, 4).join(', ')})`);
  const planState = await ev(() => { const w = window.jdcad.buildingWs; return { mode: w.mode, clip: window.jdcad.vp.renderer.clippingPlanes.length, ortho: window.jdcad.vp.nav.orthoNow }; });
  check(planState.mode === 'plan' && planState.clip === 2 && planState.ortho, `the plan is a cut top view (${JSON.stringify(planState)})`);
  check(!!(await ev(() => document.querySelector('.tree-row.selected .tn')?.textContent === window.jdcad.buildingWs.levelInfo().name)), 'the level row is the one marked');
  await shot('10-plan');
  // Cut Height…
  await ev(() => window.jdcad.runCommand('building.cut'));
  await wait(400);
  const cd = await win('CUT HEIGHT');
  check(!!cd && cd.labels[0] === 'Cut height' && /4'-0"/.test(cd.input) && cd.buttons.join('|') === 'Set Cut Height|Cancel', `Cut Height…: ${JSON.stringify(cd)}`);
  await shot('11-cut');
  const s1 = await steps();
  await page.locator('.modal .drow input').fill('3\'-6"');
  await page.locator('.modal .modal-foot .btn.primary').click();
  await wait(500);
  check((await steps()) === s1 + 1 && (await undoTop()) === 'Cut height' && Math.abs((await ev(() => window.jdcad.buildingWs.cutMm)) - 1066.8) < 0.5, `3'-6" cut is one undo step (${await undoTop()})`);
  await ev(() => window.jdcad.runCommand('building.view3d'));
  await wait(500);
  check((await ev(() => window.jdcad.buildingWs.mode)) === '3d' && (await ev(() => window.jdcad.vp.renderer.clippingPlanes.length)) === 0, 'back to 3D, the cut let go');

  if (SHOTS) {   // the ribbon's tip of Plan and the VIEW group's menu (it lists the levels)
    await page.locator('[data-cmd="building.plan"]').first().hover();
    await wait(1200);
    await shot('19-tip-plan');
    await page.mouse.move(600, 400);
    await page.locator('.tb-group[data-group="VIEW"] .tb-group-label').first().click();
    await wait(400);
    await shot('20-view-menu');
    await page.keyboard.press('Escape');
    await wait(200);
  }

  // ------------------------------------------------------------ Counts…
  await ev(() => window.jdcad.runCommand('building.counts'));
  await wait(400);
  const cw = await win('COUNTS');
  check(!!cw && cw.rows.some((r) => r[0] === 'Walls' && /real · \d+ shapes? · \d+ in all/.test(r[1])) && cw.buttons.join('') === 'Close', `Counts…: ${JSON.stringify(cw?.rows.slice(0, 3))}`);
  check(cw.hints.some((t) => /A real element is built/.test(t)), 'Counts… says what real and shape mean');
  await shot('12-counts');
  await press('COUNTS', 'Close');

  // ------------------------------------------------------------ the element list
  const csv = await ev(() => window.jdcad.buildingWs.csvText());
  const lines = csv.split('\r\n');
  check(/^Building: Sample Office/.test(lines[0]) && lines[1].startsWith('Kind,Level,Name,Mark,Type,IFC class,Real or shape') && lines.length > 20, `the element list (${lines.length} lines; ${lines[2]})`);

  // ------------------------------------------------------------ save and reopen with the source gone
  const saved = await ev(() => window.jdcad.doc.serialize ? window.jdcad.doc.serialize() : null);
  check(!!saved, 'the design serializes with the building');
  if (saved) {
    const text = typeof saved === 'string' ? saved : JSON.stringify(saved);
    check(text.includes('"building"') && text.length > 5000, `the building is inside the file (${text.length} bytes)`);
    await ev(() => window.jdcad.buildingWs.remove());
    await wait(300);
    check(!(await ev(() => !!window.jdcad.doc.data.building)), 'Remove takes it out');
    check((await undoTop()) === 'Remove building model', 'Remove is one undo step');
    await ev(() => window.jdcad.undo());
    await wait(1500);
    check(!!(await ev(() => window.jdcad.buildingWs.building)), 'Undo brings the building back');
    const doc = await ev(() => window.jdcad.doc.serialize());
    // open the saved design as a new document (nothing of the source file is left anywhere: only the design's text goes in)
    const had = await ev(() => window.jdcad.buildingWs.building.report.summary);
    await ev(async (t) => { const a = window.jdcad; await a.loadDoc(a.doc.constructor.parse(t)); }, doc);
    await wait(2000);
    const back = await ev(() => { const w = window.jdcad.buildingWs; return { ok: !!w.building, summary: w.building?.report.summary, ws: window.jdcad.workspace }; });
    check(back.ok && back.summary === had, `the saved design shows the building without its file (${back.summary})`);
    if (back.ok) {
      await ev(() => window.jdcad.setWorkspace('building'));
      await wait(900);
      const wid = await ev(() => { const b = window.jdcad.buildingWs.building; return b.order.find((id) => b.info[id].kind === 'wall' && b.info[id].real); });
      await ev((id) => window.jdcad.buildingWs.pick(id), wid);
      await wait(400);
      const p2 = await props();
      check(!!p2 && 'Thickness' in p2.rows && 'Height' in p2.rows, `PROPERTIES reads the same after reopening (${Object.keys(p2?.rows || {}).join(', ')})`);
      await shot('13-reopened');
    }
  }

  // ------------------------------------------------------------ TAKEOFF uses the building (0.105.0, B3)
  {
    const T = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-sample.json', import.meta.url), 'utf8'));
    const call = (m, p = {}) => ev(([mm, pp]) => window.jdcad.automation.call(mm, pp), [m, p]);
    await ev(() => window.jdcad.setWorkspace('takeoff'));
    await wait(500);
    await ev(() => window.jdcad.runCommand('takeoff.open'));
    await wait(400);
    check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'TAKEOFF: a takeoff is loaded');
    await call('takeoff', { action: 'all' });
    await wait(1500);
    // the command is in CHECK > COORDINATE
    await page.locator('.tb-tab', { hasText: 'CHECK' }).first().click();
    await wait(300);
    const where = await ev(() => { const b = document.querySelector('.tb-big[data-cmd="building.toTakeoff"], .tb-sm[data-cmd="building.toTakeoff"]'); return b ? b.closest('.tb-group')?.querySelector('.tb-group-label')?.textContent.trim() : null; });
    check(where === 'COORDINATE', `CHECK > COORDINATE has Use Rooms in Takeoff (${where})`);
    // before: the Models folder has the Building row (first), with the building's name
    const bRow = async () => ev(() => [...document.querySelectorAll('.tree-row')].map((r) => r.querySelector('.tn')?.textContent || '').find((t) => /^Building:/.test(t)) || null);
    await ev(() => window.jdcad.browser.render());
    await wait(300);
    const bn = await bRow();
    check(/^Building: /.test(bn || ''), `the Models folder's first row is the building (${bn})`);
    await shot('14-takeoff-building-row');
    if (SHOTS) {
      console.log(`building row tooltip: ${await ev(() => [...document.querySelectorAll('.tree-row')].find((r) => /^Building:/.test(r.querySelector('.tn')?.textContent || ''))?.title)}`);
      await page.locator('.tb-group[data-group="COORDINATE"] .tb-group-label').first().click();
      await wait(400);
      await shot('21-coordinate-menu');
      await page.keyboard.press('Escape');
      await wait(200);
      await page.locator('[data-cmd="building.toTakeoff"]').first().hover();
      await wait(1200);
      await shot('22-tip-use-rooms');
      await page.mouse.move(600, 400);
    }
    // Use Rooms in Takeoff: the takeoff's level L1 is at 0", the building's Level 1 is there too: no question
    const s2 = await steps();
    await ev(() => window.jdcad.runCommand('building.toTakeoff'));
    await wait(1200);
    const words = (await toasts()).filter((t) => /rooms? from the building/.test(t)).slice(-1)[0] || '';
    check(/^\d+ rooms? from the building \(Level 1\): /.test(words), `the toast says what it did (${words})`);
    check((await steps()) === s2 + 1 && (await undoTop()) === 'Use rooms from the building', `one undo step (${await undoTop()})`);
    await shot('16-use-rooms-toast');
    // a takeoff that does not say its level, a building with rooms on two: the family's ask
    await ev(() => { const j = window.jdcad.takeoffWs.job; window.__lv = [j.level, j.heights.levels]; j.level = ''; j.heights.levels = {}; });
    const run = ev(() => window.jdcad.runCommand('building.toTakeoff'));
    await wait(700);
    const ask = await win('WHICH LEVEL');
    check(!!ask && ask.buttons.length >= 3 && ask.buttons.at(-1) === 'Cancel' && ask.buttons.slice(0, -1).every((b) => /\(\d+ rooms?\)$/.test(b)), `the picker asks which level (${ask?.buttons.join('|')})`);
    await shot('15-which-level');
    if (ask) await press('WHICH LEVEL', 'Cancel');
    await run;
    await wait(300);
    check((await steps()) === s2 + 1, 'Cancel changes nothing');
    await ev(() => { const j = window.jdcad.takeoffWs.job; [j.level, j.heights.levels] = window.__lv; });
    const jr = await ev(() => window.jdcad.takeoffWs.job.rooms.map((r) => ({ n: r.number, name: r.name, poly: r.poly?.length || 0, c: r.ceiling ?? null, b: !!r.fromBuilding })));
    check(jr.some((r) => r.b && r.poly >= 3), `rooms with real outlines are in the job (${JSON.stringify(jr.slice(0, 4))})`);
    check(jr.some((r) => r.b && r.c > 0), 'a room has its own ceiling');
    // a second time: merged by number, nothing doubled
    const n1 = jr.length;
    await ev(() => window.jdcad.automation.call('building', { action: 'to_takeoff', level: window.jdcad.buildingWs.building.levels[0].name }));
    const n2 = await ev(() => window.jdcad.takeoffWs.job.rooms.length);
    check(n2 === n1, `again: merged by number, no room doubled (${n1} -> ${n2})`);
    // a per-room ceiling problem: a room lower than a duct's bottom
    const rc = await ev(() => { const j = window.jdcad.takeoffWs.job; const r = j.rooms.find((x) => x.fromBuilding && x.ceiling > 0); return r ? { n: r.number, c: r.ceiling } : null; });
    check(!!rc, `a room with a ceiling to check against (${JSON.stringify(rc)})`);
    // a per-room ceiling problem: one room as big as the plan with a 25 ft ceiling; the duct lines hanging below it say so, by room
    await ev(() => { const w = window.jdcad.takeoffWs, r = w.job.rooms.find((x) => x.number === '101'); r.poly = [[-9000, -9000], [9000, -9000], [9000, 9000], [-9000, 9000]]; r.ceiling = 300; w.job.heights.exposed = false; });
    await ev(() => window.jdcad.runCommand('takeoff.check'));
    await wait(1800);
    const cp = await ev(() => window.jdcad.takeoffWs.problems.filter((p) => p.kind === 'ceiling').map((p) => `${p.text} | ${p.sub || ''}`));
    check(cp.length > 0 && cp.some((t) => /in room 101/.test(t)), `the ceiling check goes by the room's own ceiling (${cp.slice(0, 4).join(" ; ")})`);
    await shot('18-room-ceiling-problem');
    await ev(() => { const r = window.jdcad.takeoffWs.job.rooms.find((x) => x.number === '101'); r.ceiling = 108; });
    // the Building row: hide it, undo
    await ev(() => window.jdcad.browser.render());
    const b0 = await ev(() => window.jdcad.takeoffWs.models.entries[0]?.shown);
    const sb = await steps();
    await ev(() => window.jdcad.takeoffWs.models.setShown('building', false));
    await wait(300);
    check((await ev(() => window.jdcad.takeoffWs.models.entries[0]?.shown)) === false && b0 !== false, 'the Building row has its own eye');
    await ev(() => window.jdcad.takeoffWs.models.setShown('building', true));
    // the Heights dialog offers the building's ceiling
    await ev(() => window.jdcad.runCommand('takeoff.heights'));
    await wait(500);
    const hd = await ev(() => { const m = document.querySelector('.modal'); return m ? { hints: [...m.querySelectorAll('.sl-hint')].map((x) => x.textContent), rows: [...m.querySelectorAll('.drow')].map((r) => [r.querySelector('label')?.textContent, r.querySelector('input')?.type, r.textContent]), btns: [...m.querySelectorAll('.drow .btn')].length } : null; });
    const brow = hd?.rows.find((r) => r[0] === 'Building');
    check(!!brow && brow[1] === 'checkbox' && /the building's ceiling, \d+'-\d+" \(in /.test(brow[2]) && hd.btns === 0 && hd.hints.length === 1 && /each room's own ceiling/.test(hd.hints[0]), `Heights offers the building's ceiling as a check box row (${JSON.stringify(hd)})`);
    await shot('17-heights');
    // (fix round 2) the box starts ticked when Ceiling already holds the building's ceiling
    const start = await ev(() => { const m = document.querySelector('.modal'); const rows = [...m.querySelectorAll('.drow')]; const get = (n) => rows.find((r) => r.querySelector('label')?.textContent === n); return { ceiling: get('Ceiling').querySelector('input').value, text: get('Building').querySelector('span')?.textContent || '', on: get('Building').querySelector('input').checked }; });
    check(start.on === (start.text.includes(`, ${start.ceiling} (`)), `the Building box starts ticked exactly when Ceiling holds the building's ceiling (${JSON.stringify(start)})`);
    // ticking puts its height in Ceiling, clearing gives back what was typed
    const tick = await ev(() => { const m = document.querySelector('.modal'); const rows = [...m.querySelectorAll('.drow')]; const c = rows.find((r) => r.querySelector('label')?.textContent === 'Ceiling').querySelector('input'); c.value = "11'-0\""; c.dispatchEvent(new Event('input', { bubbles: true })); const before = c.value; const b = rows.find((r) => r.querySelector('label')?.textContent === 'Building').querySelector('input'); b.click(); const on = c.value; b.click(); return { before, on, off: c.value }; });
    check(tick.on !== tick.before && tick.off === tick.before, `ticking the Building box fills Ceiling, clearing it gives the typed value back (${JSON.stringify(tick)})`);
    // (fix round 2) ticking No ceiling unticks Building and gives Ceiling back what was typed
    const nc = await ev(() => { const m = document.querySelector('.modal'); const rows = [...m.querySelectorAll('.drow')]; const get = (n) => rows.find((r) => r.querySelector('label')?.textContent === n).querySelector('input'); const c = get('Ceiling'); c.value = "11'-0\""; c.dispatchEvent(new Event('input', { bubbles: true })); get('Building').click(); const on = { b: get('Building').checked, c: c.value }; get('No ceiling').click(); return { on, after: { b: get('Building').checked, c: c.value, disabled: c.disabled, none: get('No ceiling').checked } }; });
    check(nc.on.b && nc.after.b === false && nc.after.none && nc.after.disabled && nc.after.c === "11'-0\"", `ticking No ceiling unticks Building and puts back what was typed (${JSON.stringify(nc)})`);
    await ev(() => { const m = document.querySelector('.modal'); [...m.querySelectorAll('.modal-foot button')].find((b) => /Cancel|Close/.test(b.textContent))?.click(); });
    await wait(300);
    // the AI: the building tool
    const st = await call('building', { action: 'state' });
    check(st && !st.error, 'the building tool answers state');
    const bad = await call('building', { action: 'to_takeoff' });
    check(/level/i.test(JSON.stringify(bad)), 'to_takeoff with no level says to give one when there is a choice');
    await ev(() => window.jdcad.setWorkspace('building'));
    await wait(400);
  }

  // ------------------------------------------------------------ refusals
  const bad = await openIt('Notes.txt', [65, 66, 67]);
  check(bad === null && (await toasts()).some((t) => /reads IFC \(\.ifc\) or Revit \(\.rvt\) models/.test(t)), 'a file that is not IFC or RVT is refused in words');
  const empty2 = await openIt('Nothing.ifc', [...Buffer.from('ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((\'ViewDefinition [CoordinationView]\'),\'2;1\');\nFILE_NAME(\'n.ifc\',\'2026-01-01T00:00:00\',(\'\'),(\'\'),\'\',\'\',\'\');\nFILE_SCHEMA((\'IFC4\'));\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n')]);
  await wait(600);
  check(empty2 === null && (await toasts()).some((t) => /Nothing\.ifc: Nothing in this file could be shown\./.test(t) || /could not be read/.test(t)), `a file with nothing to read is refused (${(await toasts()).slice(-1)[0]})`);

  // ------------------------------------------------------------ other workspaces are untouched
  await ev(() => window.jdcad.setWorkspace('design'));
  await wait(400);
  check((await ev(() => window.jdcad.vp.groups.building.visible)) === false && (await ev(() => document.getElementById('app').classList.contains('building-mode'))) === false, 'leaving BUILDING puts DESIGN back');
  const errs = h.logs.filter((l) => !/Electron Security Warning|GPU stall|swiftshader|WebGL/i.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  console.log('FAIL flow108 crashed:', e.stack || e);
  process.exitCode = 1;
} finally {
  await h.close();
}
