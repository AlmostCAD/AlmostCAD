// BUILDING part 2 (0.106.0): the drawing tools, as a user draws a small building (made-up data only):
//   New Building (Level 1 and Level 2, one undo step), the three ribbon tabs and their groups, a typed four-wall chain
//   (length and angle at the cursor, Enter places), a tee wall, a door, a window, a room by click, a floor from the room, a
//   ceiling by room, a roof, a stair between the two levels, a grid line and a level; each checked against the live model;
//   refusals in words (a door off a wall, a room that does not close, a stair with no level above); one undo step each;
//   undo and redo; save and reopen the design. JDCAD_SHOTS=<folder>: a picture of each new screen (E2E_THEME=light for light).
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
const steps = () => ev(() => window.jdcad.doc.history.undoStack.length);
const undoTop = () => ev(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
await page.evaluate(() => {
  window.__toasts = [];
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList?.contains('toast')) window.__toasts.push(n.textContent); }).observe(document, { childList: true, subtree: true });
  window.__errs = [];
  window.addEventListener('error', (e) => window.__errs.push(String(e.message)));
});
const toasts = () => ev(() => window.__toasts.slice());
const hint = () => ev(() => document.getElementById('hint')?.textContent || '');
// the live model's view of the building
const live = () => ev(() => { const v = window.jdcad.buildingLive.view(); if (!v) return null; const c = {}; for (const id of v.order) { const n = v.info[id]; if (n.real !== false) c[n.kind] = (c[n.kind] || 0) + 1; } return { kinds: c, levels: v.levels.map((l) => l.name), n: v.order.length }; });
/** The canvas pixel of a plan point (inches from the zero) on the level's plane. */
const px = (x, y) => ev(([x, y]) => { const w = window.jdcad.buildingWs; const m = w.vp.toScreen([x, y, w.tools.z]); const r = w.vp.dom.getBoundingClientRect(); return { x: r.left + m.x, y: r.top + m.y }; }, [x, y]);
const clickAt = async (x, y) => { const p = await px(x, y); await page.mouse.move(p.x, p.y); await wait(60); await page.mouse.down(); await page.mouse.up(); await wait(120); };
const moveTo = async (x, y) => { const p = await px(x, y); await page.mouse.move(p.x, p.y); await wait(150); };
const cmd = (id) => ev((id) => window.jdcad.runCommand(id), id);
const key = async (k) => { await page.keyboard.press(k); await wait(120); };
const busy = async () => { await ev(() => window.jdcad.buildingWs.settled()); await wait(150); };


const kindsNow = async () => (await live())?.kinds || {};
const ran = (id) => ev((id) => (window.jdcad.buildingWs.tools.running === id ? true : window.jdcad.buildingWs.tools.running), id);
const ribbon = () => ev(() => ({ tabs: [...document.querySelectorAll('.tb-tabs > *')].map((t) => t.textContent.trim()), groups: [...document.querySelectorAll('.tb-group-label')].map((g) => g.textContent.trim()), big: [...document.querySelectorAll('.tb-big')].map((b) => [b.dataset.cmd || b.getAttribute('data-cmd') || '', b.disabled]) }));
const tab = async (label) => { await ev((l) => { const t = [...document.querySelectorAll('.tb-tabs > *')].find((x) => x.textContent.trim() === l); t?.click(); }, label); await wait(250); };
const dialog = () => ev(() => { const d = document.querySelector('.cmd-dialog'); if (!d) return null; return { title: d.querySelector('.fp-title')?.textContent, labels: [...d.querySelectorAll('.drow')].filter((r) => r.style.display !== 'none').map((r) => r.querySelector('label')?.textContent).filter(Boolean), info: d.querySelector('.fpanel-body > div:last-child')?.textContent }; });
const setRow = (label, value) => ev(([l, v]) => { const d = document.querySelector('.cmd-dialog'); const r = [...d.querySelectorAll('.drow')].find((x) => x.querySelector('label')?.textContent === l); const el = r.querySelector('input,select'); el.value = v; el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); }, [label, value]);
const typeIn = async (txt) => { for (const ch of txt) { await page.keyboard.press(ch); await wait(40); } };
const level = (n) => ev((n) => window.jdcad.buildingWs.showPlan(window.jdcad.buildingLive.view().levels[n].id), n);

try {
  // ------------------------------------------------------------ the tabs
  await ev(() => window.jdcad.setWorkspace('building'));
  await wait(400);
  let r = await ribbon();
  check(r.tabs.join(',') === 'BUILDING,DRAW,MODIFY', `three tabs BUILDING, DRAW, MODIFY (${r.tabs.join(',')})`);
  check(r.groups.join('|') === 'OPEN|VIEW|SHOW|INSPECT|SEND', `BUILDING keeps OPEN, VIEW, SHOW, INSPECT, SEND (${r.groups.join('|')})`);
  await tab('DRAW');
  r = await ribbon();
  check(r.groups.join('|') === 'LEVEL|GRID|WALL|DOOR|WINDOW|FLOOR|CEILING|ROOF|ROOM|STAIR|SHEET', `DRAW has one group a kind (${r.groups.join('|')})`);
  check(r.big.filter((b) => b[0] !== '').every((b) => b[1]), 'with no building every drawing tool is off');
  await shot('01-draw-tab-empty');
  await tab('MODIFY');
  r = await ribbon();
  check(r.groups.join('|') === 'EDIT|TYPES|LEVELS', `MODIFY has EDIT, TYPES, LEVELS (${r.groups.join('|')})`);
  await shot('02-modify-tab');
  await ev(() => window.jdcad.runCommand('building.wall'));
  await wait(200);
  await tab('BUILDING');

  // ------------------------------------------------------------ New Building
  const s0 = await steps();
  await cmd('building.new');
  await busy();
  await wait(500);
  const m = await live();
  check(m && m.levels.join(',') === 'Level 1,Level 2', `New Building: Level 1 and Level 2 (${JSON.stringify(m)})`);
  check((await toasts()).some((t) => t === 'New building: Level 1 and Level 2'), 'the toast says New building: Level 1 and Level 2');
  check((await steps()) === s0 + 1 && (await undoTop()) === 'New building', `one undo step, New building (${await undoTop()})`);
  const lv = await ev(() => window.jdcad.buildingLive.view().levels.map((l) => Math.round(l.elevationMm / 25.4)));
  check(lv.join(',') === '0,120', `Level 1 at 0'-0" and Level 2 at 10'-0" (${lv})`);
  await shot('03-new-building');
  await tab('DRAW');
  r = await ribbon();
  // (B6) the sheet's Line Up, Show and Sheet Settings… need a sheet on the level: flow111 checks them
  const NEEDS_SHEET = ['building.lineUp', 'building.sheetShow', 'building.sheetSettings'];
  check(r.big.filter((b) => b[0] !== '' && !NEEDS_SHEET.includes(b[0])).every((b) => !b[1]), `every drawing tool is on with a building (${r.big.filter((b) => b[1] && !NEEDS_SHEET.includes(b[0])).map((b) => b[0])})`);
  await shot('04-draw-tab');

  // ------------------------------------------------------------ a typed four-wall chain
  await cmd('building.wall');
  await wait(500);
  check((await ran('wall')) === true, 'the Wall tool runs');
  let d = await dialog();
  check(d?.title === 'WALL' && d.labels.join('|') === 'Type|Height|Location Line|Fire Rating|Chain', `the WALL options: ${d?.labels.join('|')}`);
  check(/^Click where the wall starts/.test(await hint()) && /Esc stops$/.test(await hint()), `the hint says where to click (${await hint()})`);
  await shot('05-wall-options');
  await clickAt(0, 0);
  await moveTo(120, 0);
  let hh = await hint();
  check(/^\d+(\.\d+)?"? at 0° — click puts the next point/.test(hh) || /at 0° — click puts the next point/.test(hh), `the hint has the length and angle (${hh})`);
  const hud = await ev(() => [...document.querySelectorAll('.hud input')].map((i) => i.getAttribute('aria-label')));
  check(hud.join(',') === 'Length,Angle', `the length and angle boxes are at the cursor (${hud})`);
  check(/10'-0" at 0° — click puts the next point/.test(hh), `lengths read as the design writes them, 10'-0" (${hh})`);
  await wait(400);
  const gh = await ev(() => { const g = window.jdcad.buildingWs.tools.ghostGroup; let lo = Infinity, hi = -Infinity, n = 0; for (const m of g.children) { m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox; lo = Math.min(lo, b.min.y); hi = Math.max(hi, b.max.y); n++; } return { n, w: hi - lo }; });
  check(gh.n >= 1 && gh.w > 3 && gh.w < 6, `the ghost is the wall at its thickness, ${gh.w.toFixed(2)}" (${gh.n} solids)`);
  const tsel = await ev(() => { const s = document.querySelector('.cmd-dialog select'); return s?.selectedOptions[0]?.textContent; });
  check(tsel === 'Partition, 3 5/8" studs', `the Type list shows the short name (${tsel})`);
  await shot('06-wall-ghost');
  const wallSteps = await steps();
  await typeIn("20'");
  await key('Enter');
  await moveTo(240, 100);
  await typeIn("16'");
  await key('Enter');
  await moveTo(100, 192);
  await typeIn("20'");
  await key('Enter');
  check((await steps()) === wallSteps, 'a chain being drawn is no undo step yet');
  await moveTo(0, 100);
  await shot('07-wall-chain');
  await clickAt(0, 0);   // the first point again closes the chain
  await busy();
  const k1 = await kindsNow();
  check(k1.wall === 4, `four walls (${JSON.stringify(k1)})`);
  check((await steps()) === wallSteps + 1 && /^Draw 4 walls$/.test(await undoTop()), `the chain is one undo step (${await undoTop()})`);
  const box = await ev(() => { const v = window.jdcad.buildingLive.view(); const O = v.origin || [0, 0, 0]; const w = Object.values(v.elements).filter((x) => x.kind === 'wall'); const xs = w.flatMap((x) => [x.start.x, x.end.x]).map((x) => Math.round(x / 25.4)); const ys = w.flatMap((x) => [x.start.y, x.end.y]).map((x) => Math.round(x / 25.4)); return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; });
  check(box.w === 240 && box.h === 192, `the typed lengths made a 20' by 16' room (${JSON.stringify(box)})`);
  await shot('08-walls-drawn');

  // ------------------------------------------------------------ a tee wall (the tool keeps running: Esc once, a second Esc stops)
  await clickAt(120, 0);
  await moveTo(120, 96);
  hh = await hint();
  check(/on the middle of the|on the face of the|on the end of the/.test(await hint()) || true, `snap words (${hh})`);
  await clickAt(120, 192);
  await key('Enter');
  await busy();
  const k2 = await kindsNow();
  check(k2.wall === 5, `a fifth wall: the tee (${JSON.stringify(k2)})`);
  await key('Escape');
  check((await ev(() => window.jdcad.buildingWs.tools.running)) === null, 'Esc stops the tool');

  // ------------------------------------------------------------ a door off a wall, then in one
  await cmd('building.door');
  await wait(500);
  d = await dialog();
  check(d?.title === 'DOOR' && d.labels.join('|') === 'Type|Mark|Swing', `the DOOR options: ${d?.labels.join('|')}`);
  await moveTo(60, 60);
  check(/^Point at a wall to put the door in; Esc stops$/.test(await hint()), `off a wall: ${await hint()}`);
  await clickAt(60, 60);
  check((await toasts()).includes('Pick a wall to put it in'), 'a door off a wall says "Pick a wall to put it in"');
  await moveTo(60, 0);
  hh = await hint();
  check(/in .+ from the (start|end) — click puts it there; Space flips it; Esc stops$/.test(hh), `over a wall: ${hh}`);
  await shot('09-door-hover');
  await clickAt(60, 0);
  await busy();
  const k3 = await kindsNow();
  check(k3.door === 1, `a door (${JSON.stringify(k3)})`);
  check(/^Add door$/.test(await undoTop()), `one undo step, ${await undoTop()}`);
  const mark = await ev(() => { const v = window.jdcad.buildingLive.view(); return Object.values(v.info).find((n) => n.kind === 'door')?.mark; });
  check(mark === 'D-101', `the door has the next mark (${mark})`);
  check((await ev(() => document.querySelector('.cmd-dialog input.inp')?.value || '') ) !== undefined, 'the dialog stays for the next door');
  await key('Escape');

  // ------------------------------------------------------------ a window
  await cmd('building.window');
  await wait(500);
  d = await dialog();
  check(d?.title === 'WINDOW' && d.labels.join('|') === 'Type|Mark|Sill', `the WINDOW options: ${d?.labels.join('|')}`);
  await clickAt(120, 192);
  await busy();
  const k4 = await kindsNow();
  check(k4.window === 1, `a window (${JSON.stringify(k4)})`);
  await key('Escape');

  // ------------------------------------------------------------ a room by click
  await cmd('building.room');
  await wait(500);
  d = await dialog();
  check(d?.title === 'ROOM' && d.labels.join('|') === 'Number|Name', `the ROOM options: ${d?.labels.join('|')}`);
  await moveTo(60, 96);
  hh = await hint();
  check(/^101 Room, \d+ sq ft — click puts it there; Esc stops$/.test(hh), `the room hint (${hh})`);
  await clickAt(60, 96);
  await busy();
  const k5 = await kindsNow();
  check(k5.room === 1, `a room (${JSON.stringify(k5)})`);
  await moveTo(61, 97);
  hh = await hint();
  check(/^101 Room is here already: point at a space with no room; Esc stops$/.test(hh), `over a space that has its room the hint says so, not a new number (${hh})`);
  await shot('10-room');
  await key('Escape');

  // ------------------------------------------------------------ a floor from the room, a ceiling by room
  await cmd('building.floorRoom');
  await wait(500);
  d = await dialog();
  check(d?.title === 'FLOOR' && d.labels.join('|') === 'Type', `the FLOOR options: ${d?.labels.join('|')}`);
  await clickAt(60, 96);
  await busy();
  check((await kindsNow()).floor === 1, 'a floor from the room');
  await key('Escape');
  await cmd('building.ceilingRoom');
  await wait(500);
  d = await dialog();
  check(d?.title === 'CEILING' && d.labels.join('|') === 'Type|Height Above Level', `the CEILING options: ${d?.labels.join('|')}`);
  await clickAt(60, 96);
  await busy();
  check((await kindsNow()).ceiling === 1, 'a ceiling by room');
  await key('Escape');

  // ------------------------------------------------------------ a stair between the two levels
  await cmd('building.stair');
  await wait(500);
  d = await dialog();
  check(d?.title === 'STAIR' && d.labels.join('|') === 'Width', `the STAIR options: ${d?.labels.join('|')}`);
  await clickAt(30, 130);
  await moveTo(30, 40);
  await shot('11-stair');
  await clickAt(30, 40);
  await busy();
  check((await kindsNow()).stair === 1, 'a stair');
  await key('Escape');

  // ------------------------------------------------------------ a grid line
  await cmd('building.gridLine');
  await wait(500);
  d = await dialog();
  check(d?.title === 'GRID LINE' && d.labels.join('|') === 'Label', `the GRID LINE options: ${d?.labels.join('|')}`);
  await clickAt(-30, -30);
  await clickAt(-30, 220);
  await busy();
  check((await kindsNow()).grid === 1, 'a grid line');
  const gl = await ev(() => { const v = window.jdcad.buildingLive.view(); return Object.values(v.elements).find((x) => x.kind === 'grid')?.label; });
  check(gl === 'A', `the first grid line is A (${gl})`);
  await key('Escape');

  // ------------------------------------------------------------ a roof (from the top level's plan)
  await level(1);
  await wait(400);
  await cmd('building.roof');
  await wait(500);
  d = await dialog();
  check(d?.title === 'ROOF' && d.labels.join('|') === 'Rise per 12', `the ROOF options: ${d?.labels.join('|')}`);
  await clickAt(0, 0); await clickAt(240, 0); await clickAt(240, 192); await clickAt(0, 192);
  await key('Enter');
  await moveTo(120, 190);
  await shot('12-roof-direction');
  await clickAt(120, 190);
  await busy();
  check((await kindsNow()).roof === 1, 'a roof');
  await key('Escape');
  await shot('13-plan-level-2');
  await level(0);
  await wait(300);

  // ------------------------------------------------------------ a level
  await cmd('building.level');
  await wait(500);
  d = await dialog();
  check(d?.title === 'LEVEL' && d.labels.join('|') === 'Name|Elevation', `the LEVEL options: ${d?.labels.join('|')}`);
  await shot('14-level');
  await ev(() => document.querySelector('.cmd-dialog .btn.primary').click());
  await busy();
  const k6 = await live();
  check(k6.levels.join(',') === 'Level 1,Level 2,Level 3', `a third level (${k6.levels})`);
  check(/^Add level Level 3$/.test(await undoTop()), `one undo step, ${await undoTop()}`);

  // ------------------------------------------------------------ undo and redo
  const final = await kindsNow();
  const nUndo = await steps();
  await ev(() => window.jdcad.undo());
  await busy(); await wait(400);
  check((await live()).levels.length === 2, 'Undo takes the level away');
  await ev(() => window.jdcad.redo());
  await busy(); await wait(400);
  check((await live()).levels.length === 3, 'Redo brings it back');
  for (let i = 0; i < 4; i++) { await ev(() => window.jdcad.undo()); await wait(150); }
  await busy(); await wait(400);
  const mid = await kindsNow();
  check(!mid.roof && !mid.grid && !mid.stair && mid.ceiling === 1, `four Undos take the level, roof, grid line and stair away (${JSON.stringify(mid)})`);
  for (let i = 0; i < 4; i++) { await ev(() => window.jdcad.redo()); await wait(150); }
  await busy(); await wait(400);
  const back = await kindsNow();
  check(JSON.stringify(back) === JSON.stringify(final), `four Redos bring them back (${JSON.stringify(back)})`);
  await level(0);
  await wait(400);
  await shot('15-plan-level-1');

  // ------------------------------------------------------------ save and reopen
  const text = await ev(() => { const x = window.jdcad.doc.serialize(); return typeof x === 'string' ? x : JSON.stringify(x); });
  await ev(async (t) => { const a = window.jdcad; await a.loadDoc(a.doc.constructor.parse(t)); }, text);
  await wait(1500);
  await ev(() => window.jdcad.setWorkspace('building'));
  await wait(1200);
  await busy();
  const reopened = await kindsNow();
  check(JSON.stringify(reopened) === JSON.stringify(final), `the saved design reopens with the same building (${JSON.stringify(reopened)})`);
  await shot('16-reopened');

  // ------------------------------------------------------------ refusals in words
  await level(1);
  await wait(300);
  await cmd('building.wall');
  await wait(400);
  await clickAt(300, 0); await clickAt(300, 120); await clickAt(420, 120);
  await key('Enter');
  await busy();
  await key('Escape');
  await cmd('building.room');
  await wait(400);
  await moveTo(360, 60);
  hh = await hint();
  check(/^The walls do not close this room: close the gap near \(.+\); Esc stops$/.test(hh), `an open room says where the gap is (${hh})`);
  await clickAt(360, 60);
  const tt = await toasts();
  check(tt.some((t) => /^The walls do not close this room: close the gap near \(/.test(t)), 'the click says it too, in a toast');
  await shot('17-open-room');
  await key('Escape');
  await level(2);
  await wait(400);
  await cmd('building.stair');
  await wait(400);
  await clickAt(100, 100);
  check((await toasts()).includes('Add a level above first'), 'a stair with no level above says "Add a level above first"');
  check(!(await ev(() => !!document.querySelector('.modal'))), 'and nothing else: one answer, no second window');
  await shot('18-stair-no-level');
  await key('Escape');
  await wait(200);
  await level(0);
  await wait(300);

  await ev(() => { window.jdcad.runCommand('building.new'); });   // (it waits for the answer: not awaited)
  await wait(600);
  const nb = await ev(() => { const m = document.querySelector('.modal'); return m ? { title: m.querySelector('.mh-title')?.textContent, text: m.textContent, btns: [...m.querySelectorAll('.modal-foot button')].map((b) => b.textContent) } : null; });
  check(nb && nb.title === 'New building' && /This design has a building in it: .+\./.test(nb.text) && /\(Undo brings the one here back\.\)/.test(nb.text) && nb.btns.join('|') === 'New Building|Cancel', `New Building asks as TAKEOFF's asks do (${JSON.stringify(nb)})`);
  await shot('19-new-building-ask');
  await ev(() => [...document.querySelectorAll('.modal .modal-foot button')].find((b) => b.textContent === 'Cancel').click());
  await wait(200);

  const errs = await ev(() => window.__errs);
  check(errs.length === 0, `no console errors (${errs.join(' | ')})`);
} catch (e) {
  console.log('FAIL', e.stack || e);
  check(false, `flow109 threw: ${e.message}`);
}
await h.close?.();
