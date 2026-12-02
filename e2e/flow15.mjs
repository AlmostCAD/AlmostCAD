// Window frame (0.5.2): in a 1063 x 568 window (about 1050 x 530 inside) every window moves by its
// title bar and resizes by its edges and corners, rows never stack on each other, the app layout never runs past the
// window, windows open again where (and as big as) they were left, Reset puts them all back, and a smaller app window
// pulls them back inside. Kinds: modal windows (Bill of Materials, Preferences), command dialogs (Insert Part, Extrude),
// floating panels (BROWSER, SLIDERS, SKETCH PALETTE) and the info cards.
import { launch } from './harness.mjs';

const W = 1050, H = 530;
const h = await launch({ width: W, height: H });
const { page, check } = h;
const call = (m, p = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [m, p]);
const ok = async (m, p, label = m) => { const r = await call(m, p); check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`); return r.ok ? r.result : null; };
const rect = (sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right), b: Math.round(r.bottom) }; }, sel);
/** Drag from the middle of `sel` (or a point inside it) by (dx, dy). */
async function drag(sel, dx, dy, at = null) {
  const r = await rect(sel);
  const x = at ? r.x + at[0] : r.x + r.w / 2, y = at ? r.y + at[1] : r.y + r.h / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(80);
}
/** Text drawn over other text or over a field inside a window (the evaluated value inside its value box excepted). */
const overlaps = (sel) => page.evaluate((s) => {
  const w = document.querySelector(s);
  const inter = (a, b) => ({ l: Math.max(a.left, b.left), t: Math.max(a.top, b.top), r: Math.min(a.right, b.right), b: Math.min(a.bottom, b.bottom) });
  const clipOf = (el) => { let c = { left: -1e9, top: -1e9, right: 1e9, bottom: 1e9 }; for (let p = el; p && p !== document.body; p = p.parentElement) { const st = getComputedStyle(p); if (st.overflowX !== 'visible' || st.overflowY !== 'visible') { const r = p.getBoundingClientRect(); const x = inter(c, r); c = { left: x.l, top: x.t, right: x.r, bottom: x.b }; } if (p === w) break; } return c; };
  const boxes = [];
  const tw = document.createTreeWalker(w, NodeFilter.SHOW_TEXT);
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    if (!n.textContent.trim() || !n.parentElement.getClientRects().length) continue;
    const rg = document.createRange(); rg.selectNodeContents(n);
    for (const r of rg.getClientRects()) { const x = inter(r, clipOf(n.parentElement)); if (x.r - x.l > 1 && x.b - x.t > 1) boxes.push({ el: n.parentElement, x, t: n.textContent.trim().slice(0, 30) }); }
  }
  for (const el of w.querySelectorAll('input:not([type=checkbox]), select, button')) {
    if (!el.getClientRects().length) continue;
    const x = inter(el.getBoundingClientRect(), clipOf(el));
    if (x.r - x.l > 1 && x.b - x.t > 1) boxes.push({ el, x, t: `[${el.tagName}]` });
  }
  const out = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const A = boxes[i], B = boxes[j];
    if (A.el === B.el || A.el.contains(B.el) || B.el.contains(A.el)) continue;
    const vb = A.el.closest('.valbox'); if (vb && vb === B.el.closest('.valbox')) continue;
    const x = inter({ left: A.x.l, top: A.x.t, right: A.x.r, bottom: A.x.b }, { left: B.x.l, top: B.x.t, right: B.x.r, bottom: B.x.b });
    if (x.r - x.l > 2 && x.b - x.t > 2) out.push(`${A.t} / ${B.t}`);
  }
  return out;
}, sel);
const eq1 = (a, b) => Math.abs(a - b) <= 1;
const mem = () => page.evaluate(() => JSON.parse(JSON.stringify(window.jdcad.prefs.windows || {})));
const closeTop = () => page.evaluate(() => [...document.querySelectorAll('.modal-back')].pop()?.querySelector('.modal-head .fp-btn')?.click());

try {
  // ---------------------------------------------------------------- the app fits the window
  const lay = await page.evaluate(() => ({ app: document.getElementById('app').scrollWidth, canvas: document.getElementById('canvas-wrap').getBoundingClientRect().right, rib: (() => { const p = document.querySelector('.tb-panels'); return { sw: p.scrollWidth, cw: p.clientWidth, ox: getComputedStyle(p).overflowX }; })() }));
  check(lay.app <= W && lay.canvas <= W, `the app is never wider than its window (${lay.app}, canvas to ${Math.round(lay.canvas)})`);
  check(lay.rib.ox === 'auto', `the ribbon scrolls sideways when the window is too narrow (${JSON.stringify(lay.rib)})`);
  if (lay.rib.sw > lay.rib.cw) {
    await page.evaluate(() => { const p = document.querySelector('.tb-panels'); p.scrollLeft = p.scrollWidth; });
    const last = await page.evaluate(() => { const g = [...document.querySelectorAll('.tb-panels .tb-group')].pop().getBoundingClientRect(); return g.right <= innerWidth + 1; });
    check(last, 'scrolled to the end, the last ribbon group is all on screen');
    await page.evaluate(() => { document.querySelector('.tb-panels').scrollLeft = 0; });
  }
  // a model to work on
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'q', corner: 'origin', size: [6, 4] }, { type: 'circle', id: 'h', center: [3, 2], diameter: 0.406, dimension: false }] });
  const plate = (await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1/2 in', op: 'new' } }))?.bodies_created?.[0];
  await ok('add_feature', { command: 'part.insert', inputs: { part: '3/8-16 x 1 hex cap screw', at: { body: plate, edge: { near: [3.203, 2, 0.5] } }, fit: true, nut: 'hex' } }, 'a bolt');
  await page.evaluate(() => window.jdcad.automation.settle());

  // ---------------------------------------------------------------- command dialogs: no stacked rows, move, resize, remember
  await page.evaluate(() => { window.jdcad.runCommand('part.insert'); });
  await page.waitForSelector('.cmd-dialog', { timeout: 10000 });
  await page.waitForTimeout(400);
  let ov = await overlaps('.cmd-dialog');
  check(!ov.length, `Insert Part at this window size: no row drawn over another (${ov.slice(0, 3).join('; ')})`);
  const body = await page.evaluate(() => { const b = document.querySelector('.cmd-dialog .fpanel-body'); return { sh: b.scrollHeight, ch: b.clientHeight }; });
  check(body.sh > body.ch, `the dialog's rows scroll instead (${body.sh} > ${body.ch})`);
  const foot = await rect('.cmd-dialog .fpanel-foot');
  check(foot.b <= H, 'OK and Cancel stay on screen');
  const d0 = await rect('.cmd-dialog');
  await drag('.cmd-dialog .fpanel-head', -300, 40, [60, 14]);
  const d1 = await rect('.cmd-dialog');
  check(d1.x === d0.x - 300 && d1.y === d0.y + 40, `the title bar moves the dialog (${d1.x - d0.x}, ${d1.y - d0.y})`);
  await drag('.cmd-dialog > .wf-e', 120, 0);
  await drag('.cmd-dialog > .wf-s', 0, -60);
  const d2 = await rect('.cmd-dialog');
  check(d2.w === d1.w + 120 && d2.h === d1.h - 60 && d2.x === d1.x && d2.y === d1.y, `the right and bottom edges resize it (${d2.w - d1.w} wider, ${d2.h - d1.h} taller)`);
  ov = await overlaps('.cmd-dialog');
  check(!ov.length, `resized: still nothing stacked (${ov.slice(0, 3).join('; ')})`);
  await drag('.cmd-dialog > .wf-se', -2000, -2000);
  const d3 = await rect('.cmd-dialog');
  check(d3.w === 240 && d3.h === 120, `never smaller than 240 x 120 (${d3.w} x ${d3.h})`);
  await drag('.cmd-dialog > .wf-se', 140, 200);
  const dSized = await rect('.cmd-dialog');
  check(await page.evaluate(() => !!document.querySelector('.cmd-dialog > .wf-grip')), 'the dialog shows the corner grip');
  await page.evaluate(() => window.jdcad.cancelCommand());
  await page.waitForTimeout(200);
  check(await page.evaluate(() => !document.querySelector('.cmd-dialog')), 'Cancel closes it');
  // another command opens where this one was left; Insert Part comes back at the size it was left
  await page.evaluate(() => { window.jdcad.runCommand('extrude'); });
  await page.waitForSelector('.cmd-dialog', { timeout: 10000 });
  const e1 = await rect('.cmd-dialog');
  check(e1.x === dSized.x && e1.y === dSized.y, `the next command dialog opens where the last was left (${e1.x}, ${e1.y})`);
  check(e1.w !== dSized.w, 'with its own size');
  await page.evaluate(() => window.jdcad.cancelCommand());
  await page.evaluate(() => { window.jdcad.runCommand('part.insert'); });
  await page.waitForSelector('.cmd-dialog', { timeout: 10000 });
  const p2 = await rect('.cmd-dialog');
  check(p2.w === dSized.w && p2.h === dSized.h, `Insert Part opens again at the size it was left (${p2.w} x ${p2.h})`);
  await page.evaluate(() => window.jdcad.cancelCommand());
  const m1 = await mem();
  check(m1.command && Number.isFinite(m1.command.x) && m1['command:INSERT PART']?.w === dSized.w, `remembered in the preferences (${JSON.stringify({ command: m1.command, part: m1['command:INSERT PART'] })})`);

  // ---------------------------------------------------------------- a modal window: move, resize from the left, remember
  await page.evaluate(() => { window.jdcad.runCommand('bom'); });
  await page.waitForSelector('.modal .mh-title', { timeout: 10000 });
  await page.waitForTimeout(300);
  const b0 = await rect('.modal');
  check(b0.x >= 0 && b0.r <= W && b0.y >= 0 && b0.b <= H, `the Bill of Materials fits the window (${JSON.stringify(b0)})`);
  await drag('.modal .modal-head', -40, 30, [80, 18]);
  const b1 = await rect('.modal');
  check(b1.x === Math.max(0, b0.x - 40) && b1.y === b0.y + 30, `the title bar moves it (${b1.x - b0.x}, ${b1.y - b0.y})`);
  await drag('.modal > .wf-n', 0, -25);
  const b2 = await rect('.modal');
  check(eq1(b2.y, b1.y - 25) && eq1(b2.b, b1.b), `the top edge resizes it upward, the bottom stays (${b2.y}, ${b2.b})`);
  const tbl0 = await page.evaluate(() => document.querySelector('.modal .cl-scroll').getBoundingClientRect().height);
  await drag('.modal > .wf-s', 0, 2000);
  const tbl1 = await page.evaluate(() => document.querySelector('.modal .cl-scroll').getBoundingClientRect().height);
  const b3 = await rect('.modal');
  check(b3.b <= H && tbl1 > tbl0, `taller (to the bottom of the window), the table gets the room (${Math.round(tbl0)} -> ${Math.round(tbl1)})`);
  ov = await overlaps('.modal');
  check(!ov.length, `nothing stacked in the resized window (${ov.slice(0, 3).join('; ')})`);
  await closeTop();
  await page.waitForTimeout(150);
  await page.evaluate(() => { window.jdcad.runCommand('bom'); });
  await page.waitForSelector('.modal .mh-title', { timeout: 10000 });
  await page.waitForTimeout(300);
  const b4 = await rect('.modal');
  check(b4.x === b3.x && b4.y === b3.y && b4.w === b3.w && b4.h === b3.h, `opens again where and as big as it was left (${JSON.stringify(b4)})`);
  await closeTop();

  // ---------------------------------------------------------------- Preferences: grows with its window; Reset
  await page.evaluate(() => { window.jdcad.runCommand('prefs'); });
  await page.waitForSelector('.prefs-nav', { timeout: 5000 });
  const pr0 = await rect('.modal');
  check(pr0.b <= H, `Preferences fits this window (${pr0.h} tall)`);
  const pg0 = await rect('.prefs');
  await drag('.modal > .wf-w', -60, 0);
  await drag('.modal > .wf-s', 0, 20);
  const pg1 = await rect('.prefs');
  check(pg1.w > pg0.w, `wider, the pages get wider (${pg0.w} -> ${pg1.w})`);
  ov = await overlaps('.modal');
  check(!ov.length, `nothing stacked in Preferences (${ov.slice(0, 3).join('; ')})`);
  const before = Object.keys(await mem()).length;
  await page.evaluate(() => [...document.querySelectorAll('.prefs-page button')].find((b) => /Reset sizes and positions/.test(b.textContent)).click());
  await page.waitForTimeout(200);
  const after = await mem();
  check(before >= 3 && !Object.keys(after).length, `Reset sizes and positions forgets every window (${before} -> ${Object.keys(after).length})`);
  const pr1 = await rect('.modal');
  check(Math.abs(pr1.x + pr1.w / 2 - W / 2) <= 2, `and puts the open ones back (Preferences centred again: ${pr1.x}..${pr1.r})`);
  await closeTop();
  await page.evaluate(() => { window.jdcad.runCommand('extrude'); });
  await page.waitForSelector('.cmd-dialog', { timeout: 10000 });
  const e2 = await rect('.cmd-dialog');
  check(e2.x !== dSized.x, `command dialogs open in their default spot again (${e2.x})`);
  await page.evaluate(() => window.jdcad.cancelCommand());

  // ---------------------------------------------------------------- the part card
  await page.evaluate(() => { const a = window.jdcad; const b = [...a.vp.bodies.values()].find((x) => x.meta?.part?.role === 'part'); a.setSelection([{ kind: 'body', bodyId: b.id }]); });
  await page.waitForSelector('.part-card', { timeout: 5000 });
  const room0 = await page.evaluate(() => document.getElementById('canvas-wrap').style.getPropertyValue('--card-room'));
  const c0 = await rect('.part-card');
  await drag('.part-card .fc-head', 300, -40, [30, 12]);
  const c1 = await rect('.part-card');
  const room1 = await page.evaluate(() => document.getElementById('canvas-wrap').style.getPropertyValue('--card-room'));
  check(eq1(c1.x, c0.x + 300) && eq1(c1.y, c0.y - 40), `the part card moves by its title bar (${c1.x - c0.x}, ${c1.y - c0.y})`);
  check(!!room0 && !room1, `moved away, it no longer pushes the BROWSER up (${room0} -> "${room1}")`);
  await drag('.part-card > .wf-n', 0, 60);
  const c2 = await rect('.part-card');
  const scroll = await page.evaluate(() => { const b = document.querySelector('.part-card .wf-body'); return b.scrollHeight > b.clientHeight && getComputedStyle(b).overflowY === 'auto'; });
  check(eq1(c2.h, c1.h - 60) && scroll, `shorter, its contents scroll (${c2.h})`);
  await page.evaluate(() => window.jdcad.setSelection([]));

  // ---------------------------------------------------------------- panels: BROWSER, SLIDERS, SKETCH PALETTE
  const br0 = await rect('#browser');
  await drag('#browser .fpanel-head', 30, 20, [40, 14]);
  await drag('#browser > .wf-e', 60, 0);
  const br1 = await rect('#browser');
  check(br1.x === br0.x + 30 && br1.y === br0.y + 20 && br1.w === br0.w + 60, `the BROWSER moves and resizes (${JSON.stringify(br1)})`);
  await page.evaluate(() => { window.jdcad.runCommand('motion.sliders'); });
  await page.waitForTimeout(300);
  const sl0 = await rect('#sliders');
  check(sl0 && sl0.r <= W && sl0.b <= H, `the SLIDERS panel opens on screen (${JSON.stringify(sl0)})`);
  await drag('#sliders .fpanel-head', -200, -30, [40, 14]);
  const sl1 = await rect('#sliders');
  check(sl1.x === sl0.x - 200 && sl1.y === sl0.y - 30, 'and moves by its title bar');
  await page.evaluate(() => { window.jdcad.runCommand('motion.sliders'); });
  await page.evaluate(() => { window.jdcad.runCommand('sketch.create'); });
  await page.waitForTimeout(300);
  await page.mouse.click(W / 2, H / 2 + 40);
  await page.waitForSelector('#sketch-palette', { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(400);
  const sp = await rect('#sketch-palette');
  const cv = await rect('#canvas-wrap');
  check(sp && sp.b <= cv.b && sp.r <= cv.r, `the SKETCH PALETTE stays inside the view (${JSON.stringify(sp)}, view to ${cv.b})`);
  ov = await overlaps('#sketch-palette');
  check(!ov.length, `nothing stacked in the palette (${ov.slice(0, 3).join('; ')})`);
  await page.evaluate(async () => { const a = window.jdcad; if (a.mode === 'sketch') await a.exitSketchMode(false); });

  // ---------------------------------------------------------------- a card resized in place keeps its room; the window in use is on top
  await page.evaluate(() => { window.jdcad.runCommand('prefs'); });
  await page.waitForSelector('.prefs-nav', { timeout: 5000 });
  await page.evaluate(() => [...document.querySelectorAll('.prefs-page button')].find((b) => /Reset sizes and positions/.test(b.textContent)).click());
  await closeTop();
  await page.evaluate(() => { const a = window.jdcad; a.setSelection([]); const b = [...a.vp.bodies.values()].find((x) => x.meta?.part?.role === 'part'); a.setSelection([{ kind: 'body', bodyId: b.id }]); });
  await page.waitForSelector('.part-card', { timeout: 5000 });
  await page.waitForTimeout(200);
  await drag('.part-card > .wf-e', 40, 0);
  const roomR = await page.evaluate(() => document.getElementById('canvas-wrap').style.getPropertyValue('--card-room'));
  check(!!roomR, `a card made wider where it is still keeps the BROWSER above it (${roomR})`);
  const zCard = await page.evaluate(() => getComputedStyle(document.querySelector('.part-card')).zIndex);
  const hb = await rect('#browser .fpanel-head');
  await page.mouse.click(hb.x + 40, hb.y + 14);
  const zBr = await page.evaluate(() => ({ br: getComputedStyle(document.getElementById('browser')).zIndex, card: getComputedStyle(document.querySelector('.part-card')).zIndex }));
  await page.evaluate(() => { window.jdcad.runCommand('extrude'); });
  await page.waitForSelector('.cmd-dialog', { timeout: 10000 });
  const z = await page.evaluate(() => ({ dlg: getComputedStyle(document.querySelector('.cmd-dialog')).zIndex, br: getComputedStyle(document.getElementById('browser')).zIndex, hint: getComputedStyle(document.getElementById('hint')).zIndex }));
  check(zCard === '7' && zBr.br === '7' && zBr.card === '5', `the window in use is on top (card ${zCard}; BROWSER clicked: ${zBr.br}, card back to ${zBr.card})`);
  check(z.dlg === '7' && z.br === '6', `a window just opened goes on top (dialog ${z.dlg}, BROWSER back to ${z.br})`);
  check(+z.hint > +z.dlg, `the view's hint stays over the windows (${z.hint})`);
  await page.evaluate(() => window.jdcad.cancelCommand());
  await page.evaluate(() => window.jdcad.setSelection([]));

  // ---------------------------------------------------------------- a smaller app window pulls windows back inside
  await page.evaluate(() => { window.jdcad.runCommand('bom'); });
  await page.waitForSelector('.modal .mh-title', { timeout: 10000 });
  await drag('.modal .modal-head', 400, 0, [80, 18]);
  await page.setViewportSize({ width: 900, height: 480 });
  await page.waitForTimeout(300);
  const s1 = await rect('.modal');
  check(s1.x >= 0 && s1.r <= 900 && s1.b <= 480, `the app window got smaller: the window is back inside (${JSON.stringify(s1)})`);
  await closeTop();
  check(!h.logs.filter((l) => !/ERR_CONNECTION_REFUSED/.test(l)).length, `no console errors (${h.logs.slice(0, 3).join(' | ')})`);
} catch (e) { check(false, `flow threw: ${e.stack || e}`); } finally { await h.close(); }
