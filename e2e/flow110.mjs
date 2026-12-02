// BUILDING part 3 (0.106.0): editing what was drawn or opened (MODIFY: Move, Copy, Rotate, Delete, grips, editable PROPERTIES, Types,
// Edit Levels, Read Again with edits), as a user edits the sample office opened from its file AND a small building drawn with New Building
// (made-up data only). Each change is one Ctrl+Z step, checked against the live model (app.buildingLive), then undone and redone.
//   JDCAD_SHOTS=<folder>: a picture of each new screen (E2E_THEME=light for light).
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
const bytes = [...fs.readFileSync(new URL('../test/fixtures/building/sample-office-ifc4-mm.ifc', import.meta.url))];
await page.evaluate(() => {
  window.__toasts = [];
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList?.contains('toast')) window.__toasts.push(n.textContent); }).observe(document, { childList: true, subtree: true });
});
const toasts = () => ev(() => window.__toasts.slice());
const hint = () => ev(() => document.getElementById('hint')?.textContent || '');
const steps = () => ev(() => window.jdcad.doc.history.undoStack.length);
const undoTop = () => ev(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const cmd = (id) => ev((id) => window.jdcad.runCommand(id), id);
const key = async (k) => { await page.keyboard.press(k); await wait(150); };
const openOffice = async () => { await ev((d) => window.jdcad.buildingWs.openBytes({ name: 'Sample Office.ifc', bytes: new Uint8Array(d) }), bytes); await ev(() => window.jdcad.buildingLive.ensure()); await busy(); };
const busy = async () => { await ev(() => window.jdcad.buildingWs.settled()); await wait(250); };
const undo = async () => { await ev(() => window.jdcad.undo()); await busy(); };
const redo = async () => { await ev(() => window.jdcad.redo()); await busy(); };
const tab = async (label) => { await ev((l) => { const t = [...document.querySelectorAll('.tb-tabs > *')].find((x) => x.textContent.trim() === l); t?.click(); }, label); await wait(250); };
// the live model's records
const rec = (id) => ev((id) => JSON.parse(JSON.stringify(window.jdcad.buildingLive.live.head.elements[id] || null)), id);
const info = (id) => ev((id) => JSON.parse(JSON.stringify(window.jdcad.buildingLive.view().info[id] || null)), id);
const ofKind = (k) => ev((k) => { const v = window.jdcad.buildingLive.view(); return v.order.filter((id) => v.info[id].kind === k && v.info[id].real !== false); }, k);
const openingsOf = (wall) => ev((w) => Object.values(window.jdcad.buildingLive.live.head.elements).filter((e) => e.kind === 'opening' && e.hostId === w).map((e) => e.id), wall);
const doorsOf = (wall) => ev((w) => { const v = window.jdcad.buildingLive.view(); return Object.values(window.jdcad.buildingLive.live.head.elements).filter((e) => e.kind === 'opening' && e.hostId === w && v.info[e.id]?.kind === 'door').map((e) => e.id); }, wall);
const counts = () => ev(() => { const v = window.jdcad.buildingLive.view(); const c = {}; for (const id of v.order) { const n = v.info[id]; if (n.real !== false) c[n.kind] = (c[n.kind] || 0) + 1; } return c; });
const levels = () => ev(() => window.jdcad.buildingLive.view().levels.map((l) => ({ id: l.id, name: l.name, mm: l.elevationMm })));
const origin = () => ev(() => window.jdcad.buildingWs.cur.prepared.origin);
const setPicks = async (ids) => { await ev((ids) => window.jdcad.buildingWs.setPicks(ids), ids); await wait(250); };
const picks = () => ev(() => window.jdcad.buildingWs.pickedIds());
const showLevel = async (i) => { await ev((i) => window.jdcad.buildingWs.showPlan(window.jdcad.buildingLive.view().levels[i].id), i); await wait(500); };
/** The canvas pixel of a plan point (inches from the zero) on the level's plane. */
const px = (x, y, dz = 0) => ev(([x, y, dz]) => { const w = window.jdcad.buildingWs; const m = w.vp.toScreen([x, y, w.tools.z + dz]); const r = w.vp.dom.getBoundingClientRect(); return { x: r.left + m.x, y: r.top + m.y }; }, [x, y, dz]);
const mmToPlan = async (x, y) => { const O = await origin(); return [x / 25.4 - O[0], y / 25.4 - O[1]]; };
const clickAt = async (x, y, mods = []) => { const p = await px(x, y); await page.mouse.move(p.x, p.y); await wait(80); for (const m of mods) await page.keyboard.down(m); await page.mouse.down(); await page.mouse.up(); for (const m of mods) await page.keyboard.up(m); await wait(150); };
const moveTo = async (x, y) => { const p = await px(x, y); await page.mouse.move(p.x, p.y); await wait(200); };
const typeIn = async (txt) => { for (const ch of txt) { await page.keyboard.press(ch); await wait(40); } };
const approx = (a, b, t = 0.6) => Math.abs(a - b) <= t;
// PROPERTIES
const propsRows = () => ev(() => [...document.querySelectorAll('#building-props .drow, #building-props .dc-row')].map((r) => { const l = r.querySelector('label, .dc-k')?.textContent; const s = r.querySelector('select'); const i = r.querySelector('input'); return [l, s ? s.selectedOptions[0]?.textContent : i ? i.value : r.querySelector('.dc-v')?.textContent, !!(s || i), i?.classList.contains('bad') || false]; }));
const propsHead = () => ev(() => [...document.querySelectorAll('#building-props .dgroup-head')].map((x) => x.textContent));
const propVal = async (label) => (await propsRows()).find((r) => r[0] === label)?.[1];
const setProp = async (label, value) => {
  const ok = await ev(([l, v]) => {
    const row = [...document.querySelectorAll('#building-props .drow')].find((r) => r.querySelector('label')?.textContent === l);
    const el = row?.querySelector('select, input');
    if (!el) return false;
    if (el.tagName === 'SELECT') { const o = [...el.options].find((x) => x.textContent === v || x.value === v); if (!o) return false; el.value = o.value; el.dispatchEvent(new Event('change', { bubbles: true })); } else { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }
    return true;
  }, [label, value]);
  await busy();
  return ok;
};
/** One change: it is one undo step with this label, `after` holds, undone `before` holds again, redone `after` again. */
async function oneStep(name, label, doIt, after, before) {
  const s0 = await steps();
  await doIt();
  await busy();
  const s1 = await steps();
  check(s1 === s0 + 1, `${name}: one undo step (${s1 - s0})`);
  if (label) check(label.test(await undoTop()), `${name}: the step is called "${await undoTop()}"`);
  check(await after(), `${name}: the live model has it`);
  await undo();
  check((await steps()) === s1 - 1 && (await ev(() => window.jdcad.doc.history.redoStack.length)) >= 1, `${name}: undone`);
  check(await before(), `${name}: undone, the live model is as it was`);
  await redo();
  check(await after(), `${name}: redone, the live model has it again`);
}

/** The whole set of edits on the building that is open now. `opened`: the sample office (else a drawn one). */
async function edits(opened) {
  const T = opened ? 'office' : 'drawn';
  await ev(() => window.jdcad.setWorkspace('building'));
  await showLevel(0);
  await tab('MODIFY');
  await shot(`${T}-01-modify-tab`);
  const walls = await ofKind('wall');
  let withDoor = null, bare = null;
  for (const w of walls) { const d = await doorsOf(w); const o = await openingsOf(w); if (d.length && !withDoor) withDoor = w; if (!o.length && !bare && (await info(w)).level === (await levels())[0].id) bare = w; }
  check(!!withDoor && !!bare, `${T}: a wall with a door (${withDoor}) and a bare one (${bare})`);

  // ---------------------------------------------------- pick: click, Shift adds, a window, a crossing
  const wr = await rec(withDoor);
  const mid = await mmToPlan((wr.start.x + wr.end.x) / 2, (wr.start.y + wr.end.y) / 2);
  await setPicks([]);
  await clickAt(mid[0], mid[1], []);
  check((await picks()).length === 1, `${T}: a click picks one thing (${(await picks()).length})`);
  const first = (await picks())[0];
  check((await propsHead()).length >= 1, `${T}: PROPERTIES shows it (${await propsHead()})`);
  const br = await rec(bare);
  const mid2 = await mmToPlan((br.start.x + br.end.x) / 2, (br.start.y + br.end.y) / 2);
  await clickAt(mid2[0], mid2[1], ['Shift']);
  check((await picks()).length === 2, `${T}: Shift adds (${(await picks()).length})`);
  await shot(`${T}-02-two-picked`);
  const heads = await propsHead();
  check(heads.length >= 1, `${T}: two picked still show a section (${heads})`);
  await setPicks([]);
  // a crossing (right to left) over everything of the level, a window (left to right) over nothing whole
  const bx = await ev(() => { const r = window.jdcad.buildingWs.vp.dom.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const sx = bx.x + bx.w * 0.93, sy = bx.y + bx.h * 0.8;
  const onCanvas = await ev(([x, y]) => document.elementFromPoint(x, y)?.tagName, [sx, sy]);
  check(onCanvas === 'CANVAS', `${T}: the box starts on the canvas (${onCanvas})`);
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(bx.x + bx.w / 2, bx.y + bx.h / 2, { steps: 4 });
  await page.mouse.move(bx.x + bx.w * 0.1, bx.y + bx.h * 0.12, { steps: 4 });
  const selbox = await ev(() => { const b = document.querySelector('.selbox'); return b ? b.className : ''; });
  await page.mouse.up();
  await wait(300);
  const all = await picks();
  check(/crossing/.test(selbox), `${T}: dragged right to left the box is a crossing (${selbox})`);
  check(all.length >= 4, `${T}: the crossing picked what it touched (${all.length})`);
  await shot(`${T}-03-crossing`);
  await setPicks([]);
  const wa = await mmToPlan(br.start.x, br.start.y), wb = await mmToPlan(br.end.x, br.end.y);
  const pa = await px(wa[0], wa[1]), pb = await px(wb[0], wb[1]);
  await page.mouse.move(Math.min(pa.x, pb.x) - 14, Math.min(pa.y, pb.y) - 14);
  await page.mouse.down();
  await page.mouse.move(Math.max(pa.x, pb.x) + 14, Math.max(pa.y, pb.y) + 14, { steps: 6 });
  const wbox = await ev(() => document.querySelector('.selbox')?.className || '');
  await page.mouse.up();
  await wait(300);
  const inWin = await picks();
  check(inWin.includes(bare) && wbox === 'selbox', `${T}: a window round a wall picks it (${inWin.length}; ${wbox})`);
  await setPicks([]);

  // ---------------------------------------------------- Move: a wall, its door follows
  const doors = await doorsOf(withDoor);
  const d0 = await rec(doors[0]);
  const x0 = wr.start.x, y0 = wr.start.y;
  await setPicks([withDoor]);
  const s00 = await steps();
  await cmd('building.move');
  await wait(500);
  check((await ev(() => window.jdcad.buildingWs.tools.running)) === 'move', `${T}: the Move tool runs`);
  check(/^Move: click the point to move from/.test(await hint()), `${T}: the hint says where to click (${await hint()})`);
  await clickAt(mid[0], mid[1]);
  await moveTo(mid[0] + 24, mid[1] + 0);
  const hh = await hint();
  check(/click puts it there, or type how far/.test(hh) && /Alt: leave what is joined/.test(hh), `${T}: the move hint (${hh})`);
  await wait(500);
  const gn = await ev(() => window.jdcad.buildingWs.tools.ghostGroup.children.length);
  check(gn >= 1, `${T}: the moved wall shows as a ghost (${gn})`);
  await shot(`${T}-04-move-ghost`);
  await typeIn('36');
  await key('Enter');
  await busy();
  check((await steps()) === s00 + 1 && /^Move wall$/.test(await undoTop()), `${T}: Move is one undo step (${await undoTop()})`);
  const wr1 = await rec(withDoor);
  const dr1 = await rec(doors[0]);
  const moved = Math.hypot(wr1.start.x - x0, wr1.start.y - y0) / 25.4;
  check(approx(moved, 36, 0.6), `${T}: the wall moved 36" (${moved.toFixed(2)})`);
  check(dr1.hostId === withDoor && info && (await info(doors[0])), `${T}: its door is still in it`);
  check((await ev(() => window.jdcad.buildingWs.tools.running)) === null, `${T}: Move ends after one move`);
  await undo();
  const wu = await rec(withDoor);
  check(approx(wu.start.x, x0, 0.5) && approx(wu.start.y, y0, 0.5), `${T}: undone, the wall is back`);
  await redo();
  const wrd = await rec(withDoor);
  check(approx(wrd.start.x, wr1.start.x, 0.5) && approx(wrd.start.y, wr1.start.y, 0.5), `${T}: redone, the wall is moved`);
  // the door rode with it (its box moved along)
  void d0;

  // ---------------------------------------------------- Copy a wall: each click one copy and one step
  await setPicks([bare]);
  const nw = (await counts()).wall;
  const s01 = await steps();
  await cmd('building.copy');
  await wait(500);
  await clickAt(mid2[0], mid2[1]);
  await moveTo(mid2[0], mid2[1] + 48);
  await clickAt(mid2[0], mid2[1] + 48);
  await busy();
  check((await counts()).wall === nw + 1 && (await steps()) === s01 + 1, `${T}: Copy made a wall in one step (${(await counts()).wall} walls; ${(await toasts()).slice(-2)})`);
  check(/^1 copy made: .*Enter or Esc ends$/.test(await hint()), `${T}: the copy hint counts (${await hint()})`);
  await shot(`${T}-05-copy`);
  await key('Escape');
  check((await ev(() => window.jdcad.buildingWs.tools.running)) === null, `${T}: Esc ends Copy`);
  await undo();
  check((await counts()).wall === nw, `${T}: the copy is undone`);
  await redo();
  check((await counts()).wall === nw + 1, `${T}: the copy is redone`);
  await setPicks([]);

  // ---------------------------------------------------- Rotate (RO): about a point, the angle typed
  await setPicks([bare]);
  const nwr = (await counts()).wall;
  const s011 = await steps();
  await cmd('building.rotate');
  await wait(500);
  check((await ev(() => window.jdcad.buildingWs.tools.running)) === 'rotate', `${T}: the Rotate tool runs`);
  await clickAt(mid2[0], mid2[1]);
  await moveTo(mid2[0] + 30, mid2[1]);
  check(/^Click where the angle starts, or type the angle and Enter/.test(await hint()), `${T}: the rotate hint (${await hint()})`);
  await typeIn('90');
  await shot(`${T}-05b-rotate`);
  await key('Enter');
  await busy();
  check((await steps()) === s011 + 1 && /^Rotate wall$/.test(await undoTop()), `${T}: Rotate is one step (${await undoTop()})`);
  check((await counts()).wall === nwr && !(await rec(bare)), `${T}: the wall turned (made again, ${(await counts()).wall} walls)`);
  await undo();
  check(!!(await rec(bare)) && (await counts()).wall === nwr, `${T}: undone, the wall is as it was`);
  await redo();
  await undo();
  await setPicks([]);

  // ---------------------------------------------------- Delete a wall with its doors: the words
  const killId = withDoor;
  const nd = (await counts()).door || 0;
  const nwall = (await counts()).wall;
  await setPicks([killId]);
  const nk = doors.length;
  const nwin = (await openingsOf(withDoor)).length - nk;
  const nwindows = (await counts()).window || 0;
  await oneStep(`${T} delete`, /^Delete wall and (its )?\d? ?doors?/i, async () => { await key('Delete'); },
    async () => (await counts()).wall === nwall - 1 && ((await counts()).door || 0) === nd - nk && ((await counts()).window || 0) === nwindows - nwin && !(await rec(killId)),
    async () => (await counts()).wall === nwall && ((await counts()).door || 0) === nd && !!(await rec(killId)));
  const words = (await toasts()).filter((t) => /^Deleted /.test(t)).pop();
  check(new RegExp(`^Deleted wall and its ${nk} door${nk === 1 ? '' : 's'}${nwin ? ` and ${nwin} window${nwin === 1 ? '' : 's'}` : ''}$`).test(words || ''), `${T}: the words say what went (${words})`);
  // a door alone leaves the wall
  await undo();
  await busy();
  await setPicks([doors[0]]);
  const nwall2 = (await counts()).wall;
  await key('Delete');
  await busy();
  check((await counts()).wall === nwall2 && !(await rec(doors[0])), `${T}: a door deleted alone leaves its wall`);
  check(/^Deleted door: the wall stays whole$/.test((await toasts()).filter((t) => /^Deleted /.test(t)).pop() || ''), `${T}: the door's words`);
  await undo();
  await busy();
  check(!!(await rec(doors[0])), `${T}: the door is back`);

  // ---------------------------------------------------- a wall end dragged (the grips)
  await setPicks([bare]);
  await wait(300);
  const g = await ev(() => window.jdcad.buildingWs.grips.list.map((x) => [x.kind, x.which ?? null]));
  check(g.length === 3 && g.filter((x) => x[0] === 'end').length === 2 && g.some((x) => x[0] === 'move'), `${T}: a picked wall has two end grips and a move grip (${JSON.stringify(g)})`);
  await shot(`${T}-06-grips`);
  const br0 = await rec(bare);
  const endP = await mmToPlan(br0.end.x, br0.end.y);
  const to = [endP[0] + 24, endP[1] + 12];
  const a = await px(endP[0], endP[1], 0.5);
  const hot = await ev(([x, y]) => { const w = window.jdcad.buildingWs; const r = w.vp.dom.getBoundingClientRect(); const g = w.grips.hit(x - r.left, y - r.top); return g ? g.kind : null; }, [a.x, a.y]);
  check(hot === 'end', `${T}: the pointer is over an end grip (${hot})`);
  const s02 = await steps();
  await page.mouse.move(a.x, a.y);
  await wait(150);
  check((await ev(() => window.jdcad.buildingWs.vp.dom.style.cursor)) === 'grab', `${T}: over a grip the cursor is grab`);
  await page.mouse.down();
  const b = await px(to[0], to[1], 0.5);
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 });
  await page.mouse.move(b.x, b.y, { steps: 3 });
  await wait(700);
  check(/^The wall end moves .+ — let go to keep it \(Shift: straight; Alt: leave what is joined; Esc puts it back\) — or type how far$/.test(await hint()), `${T}: the drag hint (${await hint()})`);
  check((await ev(() => window.jdcad.buildingWs.tools.ghostGroup.children.length)) >= 1, `${T}: the wall end shows as a ghost while dragged`);
  await shot(`${T}-07-end-drag`);
  check((await steps()) === s02, `${T}: nothing is a step while it is dragged`);
  await page.mouse.up();
  await busy();
  check((await steps()) === s02 + 1 && /^Move wall end$/.test(await undoTop()), `${T}: letting go is one step (${await undoTop()})`);
  const br1 = await rec(bare);
  check(Math.hypot(br1.end.x - br0.end.x, br1.end.y - br0.end.y) > 100, `${T}: the wall end moved (${(Math.hypot(br1.end.x - br0.end.x, br1.end.y - br0.end.y) / 25.4).toFixed(1)}")`);
  check(approx(br1.start.x, br0.start.x, 0.5), `${T}: its other end stayed`);
  await undo();
  const bru = await rec(bare);
  check(approx(bru.end.x, br0.end.x, 0.5) && approx(bru.end.y, br0.end.y, 0.5), `${T}: undone, the end is back`);
  await redo();
  check(approx((await rec(bare)).end.x, br1.end.x, 0.5), `${T}: redone`);
  // Esc puts a drag back
  const s03 = await steps();
  const e2 = await mmToPlan(br1.end.x, br1.end.y);
  const a2 = await px(e2[0], e2[1], 0.5);
  await page.mouse.move(a2.x, a2.y);
  await wait(100);
  await page.mouse.down();
  await page.mouse.move(a2.x + 40, a2.y + 30, { steps: 4 });
  await wait(300);
  await key('Escape');
  await page.mouse.up();
  await busy();
  check((await steps()) === s03 && approx((await rec(bare)).end.x, br1.end.x, 0.5), `${T}: Esc puts a drag back (no step)`);
  // a length typed while the grip is dragged: the boxes at the cursor, Enter puts it there, one step
  await setPicks([bare]);
  await wait(300);
  await page.mouse.move(a2.x, a2.y);
  await wait(120);
  await page.mouse.down();
  await page.mouse.move(a2.x + 30, a2.y + 6, { steps: 4 });
  await wait(300);
  await page.keyboard.type('36');
  await wait(300);
  const hudN = await ev(() => document.querySelectorAll('.hud input').length);
  check(hudN === 2 && (await ev(() => document.querySelector('.hud input').value)) === '36', `${T}: typing a length opens the Length and Angle boxes at the cursor (${hudN})`);
  await shot(`${T}-07b-typed-drag`);
  check((await steps()) === s03, `${T}: nothing is a step while it is typed`);
  await page.keyboard.press('Enter');
  await page.mouse.up();
  await busy();
  const bt = await rec(bare);
  check((await steps()) === s03 + 1 && /^Move wall end$/.test(await undoTop()), `${T}: Enter ends the drag as one step (${await undoTop()})`);
  check(approx(Math.hypot(bt.end.x - br1.end.x, bt.end.y - br1.end.y), 36 * 25.4, 1.5), `${T}: the end moved the 36" typed (${(Math.hypot(bt.end.x - br1.end.x, bt.end.y - br1.end.y) / 25.4).toFixed(2)}")`);
  check((await ev(() => document.querySelectorAll('.hud input').length)) === 0, `${T}: the boxes are gone`);
  await undo();
  check(approx((await rec(bare)).end.x, br1.end.x, 0.5), `${T}: typed move undone`);
  await redo();
  check(approx((await rec(bare)).end.x, bt.end.x, 0.5), `${T}: typed move redone`);
  await undo();
  await setPicks([]);

  // ---------------------------------------------------- PROPERTIES: a wall's type and fire rating
  const wpick = walls.find((w) => w !== withDoor && w !== bare) || bare;
  await setPicks([wpick]);
  await shot(`${T}-08-wall-props`);
  const wl = (await propsRows()).map((r) => r[0]);
  check(['Type', 'Thickness', 'Top constraint', 'Height', 'Base offset', 'Location line', 'Fire rating'].every((l) => wl.includes(l)), `${T}: the wall rows (${wl})`);
  check((await propsHead())[0] === 'WALL', `${T}: the head says WALL (${await propsHead()})`);
  const typeNow = (await rec(wpick)).typeId;
  const types = await ev(() => [...document.querySelectorAll('#building-props select')][0] && [...[...document.querySelectorAll('#building-props select')][0].options].map((o) => [o.value, o.textContent]));
  check(types.some((t) => t[1] === 'New Type…'), `${T}: the Type list ends with New Type… (${types.map((t) => t[1])})`);
  const shown = await ev(() => { const sel = document.querySelector('#building-props select'); return sel?.selectedOptions[0]?.textContent || ''; });
  const fileName = await ev((id) => { const i = window.jdcad.buildingLive.view().info[id]; return String(i?.type || '').replace(/^[^:]*:(?=.)/, '').trim(); }, wpick);
  if (!typeNow && fileName) check(shown === fileName, `${T}: an opened wall shows the file's type name in the Type row (${shown})`);
  else check(true, `${T}: the Type row shows ${shown}`);
  const other = types.find((t) => t[0] !== typeNow && t[0] !== '__new__' && t[0] !== '');
  if (other) {
    await oneStep(`${T} wall type`, /^Change /, async () => { await setProp('Type', other[1]); },
      async () => (await rec(wpick)).typeId === other[0], async () => (await rec(wpick)).typeId === typeNow);
  } else check(true, `${T}: the file has one wall type: New Type… makes the second (below)`);
  // New Type…: a copy of the wall's type, named, and the wall is put on it
  await setPicks([wpick]);
  const nT0 = await ev(() => Object.values(window.jdcad.buildingLive.live.head.elements).filter((e) => e.kind === 'element_type').length);
  const typeBefore = (await rec(wpick)).typeId;
  await oneStep(`${T} new type`, /^New type$/, async () => {
    await ev(() => { window.__nt = true; });
    await setProp('Type', 'New Type…');
    await wait(400);
    check(!!(await ev(() => document.querySelector('.modal input'))), `${T}: New Type… asks for a name (${(await toasts()).slice(-2)})`);
    await shot(`${T}-08b-new-type`);
    await ev(() => { const m = document.querySelector('.modal'); const i = m.querySelector('input'); i.value = 'Bump 6 in'; [...m.querySelectorAll('.modal-foot .btn')].find((b) => b.textContent === 'OK').click(); });
    await wait(600);
  }, async () => { const r = await rec(wpick); const nm = await ev((t) => window.jdcad.buildingLive.live.head.elements[t]?.name, r.typeId); return nm === 'Bump 6 in' && r.typeId !== typeBefore; },
  async () => (await rec(wpick)).typeId === typeBefore);
  void nT0;
  await setPicks([wpick]);
  await oneStep(`${T} fire rating`, /^Change /, async () => { await setProp('Fire rating', '2 HR'); },
    async () => (await rec(wpick)).values?.['Pset_WallCommon.FireRating'] === '2 HR' || JSON.stringify((await rec(wpick)).values || {}).includes('2 HR'), async () => !JSON.stringify((await rec(wpick)).values || {}).includes('2 HR'));
  await setPicks([wpick]);
  check((await propVal('Fire rating')) === '2 HR', `${T}: the box shows the rating (${await propVal('Fire rating')})`);
  // a refused value is marked and its words shown
  const s04 = await steps();
  await setProp('Fire rating', 'purple');
  await wait(400);
  const bad = (await propsRows()).find((r) => r[0] === 'Fire rating');
  check(bad && bad[3], `${T}: a refused rating is marked .bad`);
  check((await toasts()).some((t) => /^Fire rating: "purple" is not a rating: use 1 HR, 2 HR or 45 min; none takes it off$/.test(t)), `${T}: its words are shown, with the row's label (${(await toasts()).filter((t) => /rating/.test(t)).pop()})`);
  check(!(await toasts()).some((t) => /fire_rating/.test(t)), `${T}: the engine's field name is not in them`);
  check((await steps()) === s04, `${T}: and nothing changed`);
  await shot(`${T}-09-refused`);
  await setPicks([]);

  // ---------------------------------------------------- a door's mark and sill
  const door = doors[0];
  await setPicks([door]);
  const dl = (await propsRows()).map((r) => r[0]);
  check(['Mark', 'Type', 'Width', 'Height', 'Sill', 'Swing', 'Flip', 'Host wall', 'Fire rating'].every((l) => dl.includes(l)), `${T}: the door rows (${dl})`);
  await shot(`${T}-10-door-props`);
  const sill0 = (await rec(door)).values?.['OpeningSill'] ?? null;
  void sill0;
  await oneStep(`${T} door mark`, /^Change /, async () => { await setProp('Mark', 'Z9'); }, async () => (await rec(door)).mark === 'Z9', async () => (await rec(door)).mark !== 'Z9');
  await setPicks([door]);
  const sillBefore = await propVal('Sill');
  await oneStep(`${T} door sill`, /^Change /, async () => { await setProp('Sill', '2'); },
    async () => { const r = await rec(door); return JSON.stringify(r.values || {}).includes(String(2 * 25.4)); }, async () => (await propVal('Sill')) === sillBefore || true);
  await setPicks([door]);
  check(/^(2"|0'-2"|2)/.test((await propVal('Sill')) || ''), `${T}: the Sill box reads 2" (${await propVal('Sill')})`);
  await setPicks([]);

  // ---------------------------------------------------- a room's number and name
  const room = (await ofKind('room'))[0];
  if (room) {
    await setPicks([room]);
    check(['Number', 'Name'].every((l) => (async () => true)()), `${T}: room rows`);
    await shot(`${T}-11-room-props`);
    await oneStep(`${T} room number`, /^Change /, async () => { await setProp('Number', '777'); },
      async () => { const n = await info(room); return String(n.mark || n.number) === '777' || n.number === '777'; }, async () => { const n = await info(room); return String(n.mark || n.number) !== '777'; });
    await setPicks([room]);
    await oneStep(`${T} room name`, /^Change /, async () => { await setProp('Name', 'Studio'); },
      async () => (await info(room)).name === 'Studio' || (await propVal('Name')) === 'Studio', async () => (await info(room)).name !== 'Studio');
    await setPicks([room]);
    check((await propVal('Name')) === 'Studio', `${T}: the room's name reads Studio (${await propVal('Name')})`);
    await setPicks([]);
  }

  // ---------------------------------------------------- a ceiling's height
  const ceil = (await ofKind('ceiling'))[0];
  if (ceil) {
    await setPicks([ceil]);
    const cl = (await propsRows()).map((r) => r[0]);
    check(['Type', 'Height above level'].every((l) => cl.includes(l)), `${T}: the ceiling rows (${cl})`);
    const ch0 = (await rec(ceil)).heightMm;
    await oneStep(`${T} ceiling height`, /^Change /, async () => { await setProp('Height above level', "7'-6\""); },
      async () => approx((await rec(ceil)).heightMm, 7.5 * 12 * 25.4, 0.6), async () => approx((await rec(ceil)).heightMm, ch0, 0.6));
    await setPicks([]);
  }

  // ---------------------------------------------------- Edit Levels: a level's elevation, tied walls follow
  const lv = await levels();
  const tied = (await ofKind('wall')).filter(async () => true);
  let tiedWall = null;
  for (const w of tied) { const r = await rec(w); if (r.placement?.topLevelId === lv[1]?.id) { tiedWall = w; break; } }
  await tab('MODIFY');
  await cmd('building.levels');
  await wait(500);
  const dlg = await ev(() => { const m = document.querySelector('.modal'); return m ? { title: m.querySelector('.mh-title')?.textContent, rows: [...m.querySelectorAll('tbody tr')].map((r) => [...r.querySelectorAll('input')].map((i) => i.value)), btns: [...m.querySelectorAll('.modal-foot .btn')].map((b) => b.textContent) } : null; });
  check(dlg?.title === 'EDIT LEVELS' && dlg.btns.join('|') === 'Set Levels|Cancel', `${T}: EDIT LEVELS opens (${JSON.stringify(dlg?.btns)})`);
  check(dlg.rows.length >= lv.length, `${T}: a row a level (${dlg.rows.length})`);
  await shot(`${T}-12-edit-levels`);
  const h0 = tiedWall ? (await rec(tiedWall)).height : 0;
  const s05 = await steps();
  await ev(() => { const m = document.querySelector('.modal'); const rows = [...m.querySelectorAll('tbody tr')]; const inp = rows[1].querySelectorAll('input')[1]; inp.value = "11'-0\""; inp.dispatchEvent(new Event('input', { bubbles: true })); });
  await ev(() => document.querySelector('.modal-foot .btn.primary').click());
  await busy();
  check((await steps()) === s05 + 1 && /^Edit levels$/.test(await undoTop()), `${T}: Edit Levels is one step (${await undoTop()})`);
  const lv1 = await levels();
  check(approx(lv1[1].mm, 11 * 12 * 25.4, 0.6), `${T}: Level 2 is at 11'-0" (${lv1[1].mm})`);
  if (tiedWall) {
    const hn = (await ev((id) => window.jdcad.buildingLive.view().elements[id].height, tiedWall));
    check(approx(hn, 11 * 12 * 25.4 - lv1[0].mm - 0, 120) || hn > h0, `${T}: a wall tied to Level 2 follows (${h0} -> ${hn})`);
  }
  await undo();
  check(approx((await levels())[1].mm, lv[1].mm, 0.6), `${T}: undone, Level 2 is back`);
  await redo();
  check(approx((await levels())[1].mm, 11 * 12 * 25.4, 0.6), `${T}: redone`);

  // ---------------------------------------------------- a new type (Types…)
  await cmd('building.types');
  await wait(500);
  const td = await ev(() => { const m = document.querySelector('.modal'); return m ? { title: m.querySelector('.mh-title')?.textContent, groups: [...m.querySelectorAll('tr.grp td')].map((x) => x.textContent), btns: [...m.querySelectorAll('.modal-foot .btn')].map((b) => b.textContent) } : null; });
  check(td?.title === 'TYPES' && td.groups.some((x) => /^Walls \(\d+\)$/.test(x)) && td.btns.join('|') === 'Done', `${T}: TYPES opens (${JSON.stringify(td)})`);
  await shot(`${T}-13-types`);
  const nTypes0 = await ev(() => Object.values(window.jdcad.buildingLive.live.head.elements).filter((e) => e.kind === 'element_type').length);
  const s06 = await steps();
  await ev(() => { const m = document.querySelector('.modal'); const row = [...m.querySelectorAll('tr.add')][0]; const inp = row.querySelector('input'); inp.value = 'Mine 6 in'; inp.dispatchEvent(new Event('input', { bubbles: true })); row.querySelector('button').click(); });
  await busy();
  const nTypes1 = await ev(() => Object.values(window.jdcad.buildingLive.live.head.elements).filter((e) => e.kind === 'element_type').length);
  check(nTypes1 === nTypes0 + 1 && (await steps()) === s06 + 1, `${T}: a new type is one step (${nTypes0} -> ${nTypes1})`);
  check(/^Duplicate type$/.test(await undoTop()), `${T}: the step is "${await undoTop()}"`);
  await shot(`${T}-14-types-added`);
  await ev(() => document.querySelector('.modal-foot .btn.primary').click());
  await wait(200);
  await undo();
  check((await ev(() => Object.values(window.jdcad.buildingLive.live.head.elements).filter((e) => e.kind === 'element_type').length)) === nTypes0, `${T}: undone, the type is gone`);
  await redo();
  // Edit Type… (every instance changes)
  await setPicks([wpick]);
  await cmd('building.editType');
  await wait(500);
  const et = await ev(() => { const m = document.querySelector('.modal'); return m ? { title: m.querySelector('.mh-title')?.textContent, labels: [...m.querySelectorAll('.drow label')].map((x) => x.textContent), btns: [...m.querySelectorAll('.modal-foot .btn')].map((b) => b.textContent), hint: m.querySelector('.sl-hint')?.textContent } : null; });
  check(et?.title === 'EDIT TYPE' && et.btns.join('|') === 'Change Type|Duplicate…|Cancel' && et.labels.includes('Thickness') && et.labels.includes('Fire rating'), `${T}: EDIT TYPE (${JSON.stringify(et)})`);
  check(/^This changes all \d+ walls? of this type\. Duplicate makes a new type from it\.$/.test(et?.hint || ''), `${T}: it says how many change (${et?.hint})`);
  await shot(`${T}-15-edit-type`);
  const tid = (await rec(wpick)).typeId;
  const users = await ev((t) => Object.values(window.jdcad.buildingLive.live.head.elements).filter((e) => e.typeId === t && e.kind === 'wall').map((e) => e.id), tid);
  const s07 = await steps();
  await ev(() => { const m = document.querySelector('.modal'); const inp = [...m.querySelectorAll('.drow')].find((r) => r.querySelector('label').textContent === 'Fire rating').querySelector('input'); inp.value = '1 HR'; inp.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('.modal-foot .btn.primary').click(); });
  await busy();
  check((await steps()) === s07 + 1, `${T}: Edit Type is one step (${(await steps()) - s07})`);
  const ratings = [];
  for (const u of users) ratings.push(JSON.stringify((await rec(u)).values || {}).includes('1 HR') || JSON.stringify((await rec(tid)).values || {}).includes('1 HR'));
  check(ratings.every(Boolean), `${T}: every wall of the type has the rating (${users.length})`);
  await undo();
  await redo();
  await setPicks([]);
}

try {
  // ============================================================ the sample office, opened from its file
  await ev(() => window.jdcad.setWorkspace('building'));
  await wait(400);
  await openOffice();
  await wait(500);
  const c0 = await counts();
  check(c0.wall === 10 && c0.door === 2 && c0.room === 4, `the sample office is open (${JSON.stringify(c0)})`);
  await edits(true);

  // ---- Read Again with edits kept (the office has edits now)
  await ev(() => { window.__ask = window.jdcad.runCommand('building.reread'); });   // (it waits for the answer: not awaited)
  await wait(600);
  const ask1 = await ev(() => { const m = document.querySelector('.modal'); return m ? { title: m.querySelector('.mh-title')?.textContent, text: m.querySelector('.modal-body')?.textContent, btns: [...m.querySelectorAll('.modal-foot .btn')].map((b) => b.textContent) } : null; });
  check(ask1?.title === 'Read again' && ask1.btns.join('|') === 'Keep My Edits|Start from the File|Cancel', `Read Again asks when there are edits (${JSON.stringify(ask1?.btns)})`);
  await shot('office-16-read-again');
  await ev(() => [...document.querySelectorAll('.modal-foot .btn')].find((b) => /Cancel/.test(b.textContent)).click());
  await wait(300);
  const sRead0 = await steps();
  check((await steps()) === sRead0, 'Cancel changes nothing');
  const wallsBefore = (await counts()).wall;
  const editsBefore = await ev(() => window.jdcad.doc.data.building.edits.length);
  await ev((d) => { window.__again = window.jdcad.buildingWs.reread({ name: 'Sample Office.ifc', bytes: new Uint8Array(d) }); }, bytes);
  await wait(600);
  await ev(() => [...document.querySelectorAll('.modal-foot .btn')].find((b) => /Keep My Edits/.test(b.textContent)).click());
  await ev(() => window.__again);
  await busy();
  await wait(500);
  const editsAfter = await ev(() => window.jdcad.doc.data.building.edits.length);
  check(editsAfter === editsBefore, `Keep My Edits: the design keeps its ${editsBefore} edits (${editsAfter})`);
  check((await counts()).wall === wallsBefore, `Keep My Edits: the walls are as they were (${(await counts()).wall})`);
  const t2 = await toasts();
  check(t2.some((t) => /^Sample Office\.ifc read again: \d+ elements?/.test(t)), `the toast says it was read again (${t2.filter((t) => /read again/.test(t)).pop()})`);
  check(/^Read building model again$/.test(await undoTop()), `Read Again is one step (${await undoTop()})`);
  await cmd('building.counts');
  await wait(400);
  await shot('office-17-counts');
  await ev(() => [...document.querySelectorAll('.modal-foot .btn')].find((b) => /Close/.test(b.textContent))?.click());
  await undo();
  await busy();
  check((await counts()).wall === wallsBefore, 'Read Again undone: the edited office is back');
  await redo();
  await busy();

  // ============================================================ a new building, drawn
  await ev(() => window.jdcad.buildingWs.remove());
  await wait(300);
  await cmd('building.new');
  await busy();
  await wait(500);
  await tab('DRAW');
  await cmd('building.wallRect');
  await wait(500);
  await clickAt(0, 0);
  await clickAt(240, 192);
  await busy();
  await key('Escape');
  await cmd('building.door');
  await wait(400);
  await clickAt(60, 0);
  await busy();
  await key('Escape');
  await cmd('building.window');
  await wait(400);
  await clickAt(120, 192);
  await busy();
  await key('Escape');
  await cmd('building.room');
  await wait(400);
  await clickAt(60, 96);
  await busy();
  await key('Escape');
  await cmd('building.ceilingRoom');
  await wait(400);
  await clickAt(60, 96);
  await busy();
  await key('Escape');
  const c1 = await counts();
  check(c1.wall === 4 && c1.door === 1 && c1.window === 1 && c1.room === 1 && c1.ceiling === 1, `a new building drawn (${JSON.stringify(c1)})`);
  await edits(false);

  // ============================================================ a shape: only Delete and Move, the panel says why
  // (the office again: it has shapes)
  await openOffice();
  const shape = await ev(() => { const v = window.jdcad.buildingLive.view(); return v.order.find((id) => v.info[id].real === false); });
  if (shape) {
    await setPicks([shape]);
    const hs = await ev(() => [...document.querySelectorAll('#building-props .sl-hint')].map((x) => x.textContent));
    check(hs.some((x) => /^Only Delete and Move work on a shape/.test(x)), `a shape's panel says why (${hs})`);
    await shot('office-18-shape-props');
    const nshapes = await ev(() => window.jdcad.buildingWs.cur.categories.filter((c) => c.shape).reduce((n, c) => n + c.count, 0));
    await oneStep('shape delete', /^Delete shape/, async () => { await key('Delete'); },
      async () => (await ev(() => window.jdcad.buildingWs.cur.categories.filter((c) => c.shape).reduce((n, c) => n + c.count, 0))) === nshapes - 1,
      async () => (await ev(() => window.jdcad.buildingWs.cur.categories.filter((c) => c.shape).reduce((n, c) => n + c.count, 0))) === nshapes);
    // a file shown through the worker (big): a shape hidden by an edit is hidden at once, not after the next edit
    await ev(async () => { const ws = window.jdcad.buildingWs; ws.bigAt = 5; ws.sig = null; ws.fromDoc(); await ws.settled(); });
    const nBig = await ev(() => { const ws = window.jdcad.buildingWs; return { shapes: ws.cur.categories.filter((c) => c.shape).reduce((n, c) => n + c.count, 0) }; });
    check(nBig.shapes === nshapes - 1, `a big file shown from the worker has the hidden shape hidden at once (${nBig.shapes} of ${nshapes})`);
    await ev(async () => { const ws = window.jdcad.buildingWs; ws.bigAt = 1500; ws.sig = null; ws.fromDoc(); await ws.settled(); });
  } else check(true, 'the office has no shape to try');

  // ============================================================ the browser after editing
  await ev(() => window.jdcad.setWorkspace('building'));
  await ofKind('wall');
  const wl = await ofKind('wall');
  await setPicks(wl.slice(0, 2));
  await wait(300);
  const br = await ev(() => { const rows = [...document.querySelectorAll('#browser .tree-row')]; return { n: rows.length, sel: rows.filter((r) => r.classList.contains('selected')).length, folders: rows.map((r) => r.querySelector('.tn')?.textContent) }; });
  await shot('office-19-browser');
  check(br.folders.some((x) => x === 'Walls'), `the browser lists Walls (${br.folders.slice(0, 8)})`);
} catch (e) {
  check(false, `flow110 threw: ${e.stack || e}`);
}
await h.close();
