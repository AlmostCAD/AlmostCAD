// 0.108.0: the drawing cue (the level / plumb colours, the Horizontal / Vertical / Perpendicular symbols, the angle arc and the
// length dimension) on TAKEOFF's duct drawing (in 3D and on a shop drawing's sheet) and BUILDING's Wall, Grid Line and Stair, as a user
// draws (made-up data only: test/fixtures/takeoff-connect.json, the sample set's M-101):
//   - TAKEOFF Duct level from a start: the leg takes the red tint, a dashed red run-on goes past the pointer, the Horizontal symbol,
//     the length and the angle as words on the dimension and the arc; plumb is green; a 90 degree turn adds the Perpendicular symbol;
//     a 45 has no red or green; the sheet duct's snap edges are not green; Esc takes it all away
//   - the same Duct on a shop drawing's sheet (DRAWING > DUCT): the cue in the sheet's overlay in the plan's X / Y
//   - BUILDING Wall: the ease onto level (no Shift), plumb, a free line, the boxes on the dimension and the arc, a typed angle below X
//     goes below it, Alt turns the ease off, Rectangle Wall has no cue, Grid Line plumb, Stair
//   JDCAD_SHOTS=<folder>: a picture of each state (E2E_THEME=light for the light theme).
import fs from 'node:fs';
import path from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { launch } from './harness.mjs';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { designTakeoff } from '../src/jdtakeoff/engine/exports.js';

const T = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-connect.json', import.meta.url), 'utf8'));
const SET = fs.readFileSync(new URL('../test/fixtures/jdtakeoff/sample-set.pdf', import.meta.url));

const h = await launch();
const { page, check } = h;
const SHOTS = process.env.JDCAD_SHOTS ? path.resolve(process.env.JDCAD_SHOTS) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const tag = process.env.E2E_THEME === 'light' ? '-light' : '';
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}${tag}.png`), timeout: 120000 }); };
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const hint = () => ws(() => document.getElementById('hint')?.textContent || '');
const RED = 0xe0533f, GREEN = 0x3aa655;

/** What a DrawLayer group (3D) shows: line colours, dashed fat lines, the symbols' kinds, the words, the hud boxes. */
const cue3 = (groupExpr) => ws((g) => {
  const grp = new Function('return ' + g)();
  const lines = [], fat = [];
  for (const c of grp.children) {
    if (c.isLine) lines.push(c.material.color.getHex());
    // the leg in the tint is a solid fat line (src/view/legcue.js LEG_TINT_PX, 2.4 px): a leg, not one of the cue's 1 px lines
    else if (c.material?.isLineMaterial && !c.material.dashed && c.material.linewidth >= 2) lines.push(c.material.color.getHex());
    else if (c.material?.isLineMaterial) fat.push({ color: c.material.color.getHex(), dashed: !!c.material.dashed });
  }
  return {
    lines, fat,
    glyphs: [...document.querySelectorAll('.cglyph.cue-glyph')].map((e) => e.dataset.kind),
    words: [...document.querySelectorAll('.cue-word')].map((e) => `${e.dataset.role}:${e.textContent}`),
    shown: [...document.querySelectorAll('.cglyph.cue-glyph,.cue-word')].filter((e) => e.getBoundingClientRect().width > 0).length,
  };
}, groupExpr);

const TK = 'window.jdcad.takeoffWs.mod.drawing.group';
const BG = 'window.jdcad.buildingWs.tools.draw.group';
/** A 3D point (inches) on screen, page pixels. */
const scr = (p) => ws((q) => {
  const V = window.jdcad.vp.nav.target.constructor;
  const s = window.jdcad.vp.toScreen(new V(...q));
  const r = window.jdcad.vp.dom.getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, p);
const clickAt = async (p) => { await page.mouse.move(p.x, p.y, { steps: 3 }); await wait(120); await page.mouse.click(p.x, p.y); await wait(250); };
const moveAt = async (p, opts = {}) => { await page.mouse.move(p.x - 30, p.y - 20, { steps: 2 }); await page.mouse.move(p.x, p.y, { steps: 3 }); await wait(opts.wait ?? 450); };
const ft = (v) => v * 12;
const has = (a, x) => a.includes(x);

try {
  // ================================================================== TAKEOFF Duct in 3D
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'load the takeoff');
  await call('takeoff', { action: 'all' });
  await wait(300);
  await ws(() => { const w = window.jdcad.takeoffWs; const V = window.jdcad.vp.nav.target.constructor; window.jdcad.vp.nav.setView(new V(0, 0, 1), new V(0, 1, 0), { instant: true, face: false }); w.fitAll(); });
  await wait(500);
  await ws(() => { const p = document.getElementById('takeoff-props'); if (p && !p.classList.contains('collapsed')) p.querySelector('.fp-btn[title="Collapse"]')?.click(); });
  await wait(150);
  const zs = await ws(() => (window.jdcad.takeoffWs.job.heights?.ceiling ?? 108) + 18);
  const P = (x, y) => scr([ft(x), ft(y), zs]);

  await ws(() => window.jdcad.runCommand('takeoff.duct'));
  await wait(300);
  await clickAt(await P(-8, -18));
  await moveAt(await P(-2, -18));
  let c = await cue3(TK);
  check(has(c.fat.map((f) => f.color), RED) && c.fat.some((f) => f.color === RED && f.dashed), `level: a dashed red run-on goes past the pointer (${JSON.stringify(c.fat)})`);
  check(has(c.lines, RED), `level: the leg being drawn is red (${c.lines.map((x) => x.toString(16))})`);
  check(c.glyphs.includes('horizontal') && c.shown === c.glyphs.length + c.words.length, `level: the Horizontal symbol and the words are on screen, not hidden by the workspace's overlay rule (${c.glyphs}, ${c.shown} shown)`);
  check(c.words.some((w) => /^length:/.test(w) && /6'/.test(w)) && c.words.some((w) => /^angle:0°$/.test(w)), `the length and the angle are words on the dimension and the arc (${c.words})`);
  check(/6'/.test(await hint()), `the hint still says the length (${await hint()})`);
  await shot('takeoff-level');
  // plumb: a 90 turn from the level leg
  await clickAt(await P(-2, -18));
  await moveAt(await P(-2, -12));
  c = await cue3(TK);
  check(c.fat.some((f) => f.color === GREEN && f.dashed) && has(c.lines, GREEN), `plumb: green run-on and leg (${JSON.stringify(c.fat)} ${c.lines.map((x) => x.toString(16))})`);
  check(c.glyphs.includes('vertical') && c.glyphs.includes('perpendicular'), `a 90 degree turn: the Vertical and the Perpendicular symbols (${c.glyphs})`);
  check(c.words.some((w) => /^angle:90°$/.test(w)), `the angle word is 90° (${c.words})`);
  await shot('takeoff-plumb-perp');
  // a 45
  await moveAt(await P(4, -12));
  c = await cue3(TK);
  check(!has(c.lines, RED) && !has(c.lines, GREEN) && !c.fat.some((f) => f.color === RED || f.color === GREEN), `a 45 degree leg: no red, no green (${JSON.stringify(c)})`);
  check(!c.glyphs.includes('horizontal') && !c.glyphs.includes('vertical'), `no Horizontal / Vertical symbol on a 45 (${c.glyphs})`);
  check(c.words.some((w) => /^angle:/.test(w)), `the arc still says its angle (${c.words})`);
  await shot('takeoff-45');
  await page.keyboard.press('Escape');
  await wait(300);
  c = await cue3(TK);
  check(c.glyphs.length === 0 && c.words.length === 0 && c.lines.length === 0 && c.fat.length === 0, `Esc: nothing of the cue is left (${JSON.stringify(c)})`);

  // Mark Rated Wall: a level wall
  await ws(() => window.jdcad.runCommand('takeoff.markWall'));
  await wait(300);
  await clickAt(await scr([ft(-8), ft(-24), 108]));
  await moveAt(await scr([ft(0), ft(-24), 108]));
  c = await cue3(TK);
  check(has(c.lines, RED) && c.glyphs.includes('horizontal'), `Mark Rated Wall: a level wall is red with its symbol (${c.glyphs})`);
  await page.keyboard.press('Escape');
  await wait(200);

  // ================================================================== BUILDING
  const BS = (x, y) => ws(([x, y]) => { const w = window.jdcad.buildingWs; const m = w.vp.toScreen([x, y, w.tools.z]); const r = w.vp.dom.getBoundingClientRect(); return { x: r.left + m.x, y: r.top + m.y }; }, [x, y]);
  const busy = async () => { await ws(() => window.jdcad.buildingWs.settled()); await wait(150); };
  await ws(() => window.jdcad.setWorkspace('building'));
  await wait(400);
  await ws(() => window.jdcad.runCommand('building.new'));
  await busy(); await wait(500);
  await ws(() => window.jdcad.buildingWs.showPlan(window.jdcad.buildingLive.view().levels[0].id));
  await wait(400);
  const boxes = () => ws(() => { const el = document.querySelector('.hud'); return el ? { onCue: el.classList.contains('on-cue'), inputs: [...el.querySelectorAll('input')].map((i) => ({ v: i.value, kind: i.dataset.kind, x: parseFloat(i.style.left), y: parseFloat(i.style.top) })) } : null; });
  await ws(() => window.jdcad.runCommand('building.wall'));
  await wait(500);
  await clickAt(await BS(0, 0));
  // 8 pixels or so off level, no Shift: eased onto it
  const p0 = await BS(120, 0);
  await moveAt({ x: p0.x, y: p0.y + 6 });
  c = await cue3(BG);
  check(has(c.lines, RED) && c.fat.some((f) => f.color === RED && f.dashed) && c.glyphs.includes('horizontal'), `Wall: 6 px off level is eased onto it: red leg, run-on, symbol (${c.glyphs} ${c.lines.map((x) => x.toString(16))})`);
  let b = await boxes();
  check(b && b.onCue && b.inputs.length === 2, `the Length and Angle boxes sit on the cue (${JSON.stringify(b)})`);
  check(b && /^0/.test(b.inputs[1].v), `the Angle box reads 0 (${b?.inputs[1].v})`);
  await shot('building-wall-level');
  // plumb after a click
  await clickAt({ x: p0.x, y: p0.y + 6 });
  const q = await BS(120, 96);
  await moveAt({ x: q.x + 5, y: q.y });
  c = await cue3(BG);
  check(has(c.lines, GREEN) && c.glyphs.includes('vertical') && c.glyphs.includes('perpendicular'), `Wall: plumb after a level wall is green with the Vertical and the Perpendicular symbols (${c.glyphs})`);
  await shot('building-wall-plumb');
  // a free line: 30 degrees
  const f = await BS(120 + 80, 96 - 46);
  await moveAt(f);
  c = await cue3(BG);
  b = await boxes();
  check(!has(c.lines, RED) && !has(c.lines, GREEN) && c.glyphs.length === 0, `a free line has no red, no green, no symbol (${c.glyphs})`);
  check(b && b.onCue && Math.abs(parseFloat(b.inputs[1].v) - 30) < 3, `the Angle box reads about 30 (${b?.inputs[1].v})`);
  // Alt: the ease is off
  await page.keyboard.down('Alt');
  const alt = await BS(120 + 90, 96 + 3 );
  await page.mouse.move(alt.x, alt.y - 2, { steps: 2 }); await page.mouse.move(alt.x, alt.y, { steps: 2 }); await wait(300);
  c = await cue3(BG);
  check(!has(c.lines, RED), `Alt: no ease, a line a few pixels off level stays free (${c.lines.map((x) => x.toString(16))})`);
  await page.keyboard.up('Alt');
  // a typed angle below X goes below it: the pointer is below the line
  const below = await BS(120 + 60, -60);
  await moveAt(below);
  await page.keyboard.press('Tab');
  await wait(100);
  for (const ch of '45') { await page.keyboard.press(ch); await wait(40); }
  await wait(300);
  const ptr = await ws(() => { const t = window.jdcad.buildingWs.tools.tool; return { a: t.pts[t.pts.length - 1], p: t.cur.p }; });
  check(ptr.p[1] < ptr.a[1], `a typed angle of 45 with the pointer below goes below (${JSON.stringify(ptr)})`);
  await shot('building-wall-typed');
  await page.keyboard.press('Escape');
  await wait(200);
  await page.keyboard.press('Escape');
  await wait(300);

  // Rectangle Wall: no cue
  await ws(() => window.jdcad.runCommand('building.wallRect'));
  await wait(500);
  await clickAt(await BS(-300, -100));
  await moveAt(await BS(-100, 40));
  c = await cue3(BG);
  check(c.glyphs.length === 0 && c.words.length === 0 && !c.fat.length, `Rectangle Wall has no cue (${JSON.stringify(c)})`);
  await page.keyboard.press('Escape'); await wait(200); await page.keyboard.press('Escape'); await wait(300);

  // Grid Line plumb
  await ws(() => window.jdcad.runCommand('building.gridLine'));
  await wait(500);
  await clickAt(await BS(-400, -200));
  const g2 = await BS(-400, 100);
  await moveAt({ x: g2.x + 6, y: g2.y });
  c = await cue3(BG);
  check(has(c.lines, GREEN) && c.glyphs.includes('vertical'), `Grid Line: plumb is green with its symbol (${c.glyphs})`);
  await shot('building-grid-plumb');
  await page.keyboard.press('Escape'); await wait(200); await page.keyboard.press('Escape'); await wait(300);

  // Stair level
  await ws(() => window.jdcad.runCommand('building.stair'));
  await wait(500);
  await clickAt(await BS(300, -200));
  const s2 = await BS(500, ((await ws(() => window.jdcad.buildingWs.tools.tool.pts[0]))[1]));
  await moveAt({ x: s2.x, y: s2.y + 5 });
  c = await cue3(BG);
  check(has(c.lines, RED) && c.glyphs.includes('horizontal'), `Stair: level is red with its symbol (${c.glyphs})`);
  await page.keyboard.press('Escape'); await wait(200); await page.keyboard.press('Escape'); await wait(300);
  c = await cue3(BG);
  check(c.glyphs.length === 0 && !c.fat.length, `Esc: BUILDING's cue is gone (${JSON.stringify(c)})`);

  // ================================================================== the same Duct on a shop drawing's sheet (DRAWING > DUCT)
  const R = await readSet(new Uint8Array(SET), { pdfjs });
  const T2 = designTakeoff(R, R.plans.find((p) => p.page === 2), { file: 'Sample Set.pdf' });
  try { await R.set?.close?.(); } catch { /* let go */ }
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(500);
  check((await call('takeoff', { action: 'load', takeoff: T2, play: false })).ok, 'the sample set\'s takeoff opens in TAKEOFF');
  await ws(async (b64) => {
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    await window.jdcad.takeoffWs.openSheet(bytes, { file: 'Sample Set.pdf', page: 2 });
  }, SET.toString('base64'));
  await call('takeoff', { action: 'all' });
  await wait(500);
  await ws(() => { window.jdcad.runCommand('drawing.newShop'); });
  await page.waitForFunction((t) => [...document.querySelectorAll('.modal .mh-title')].some((x) => x.textContent === t), 'NEW SHOP DRAWING', { timeout: 15000 });
  await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => /^NEW SHOP DRAWING$/.test(x.querySelector('.mh-title')?.textContent || '')); [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === 'OK')?.click(); });
  await page.waitForFunction(() => window.jdcad.workspace === 'drawing' && window.jdcad.drawingWs.drawing?.shop, null, { timeout: 30000 });
  await page.waitForFunction(() => { const w = window.jdcad.drawingWs; return w.sheet && [...(w.viewData?.values() || [])].every((d) => !d?.bgPending); }, null, { timeout: 60000 });
  await wait(1200);
  // the plan's frame: where plan point (x, y) is on the screen
  const SP = (x, y) => ws(([x, y]) => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((q) => q.type === 'plan'), X = w.xfs.get(v.id); return w.toClient(X.P([x, y])); }, [x, y]);
  const frame = await ws(() => { const w = window.jdcad.drawingWs, v = w.sheet.views.find((q) => q.type === 'plan'); return w.viewData.get(v.id).bbox; });
  // zoom to the plan's lower left, where nothing is drawn
  const a0 = [frame[0] + (frame[2] - frame[0]) * 0.08, frame[1] + (frame[3] - frame[1]) * 0.08];
  {
    const s = await SP(a0[0] + 200, a0[1] + 100);
    await ws(([x, y]) => { const w = window.jdcad.drawingWs, r = w.wrap.getBoundingClientRect(); w.zoomBy(2.4, x - r.left, y - r.top); }, [s.x, s.y]);
    await wait(500);
  }
  const sheetCue = () => ws(() => {
    const g = document.querySelector('.dw-host');
    const q = (sel) => [...document.querySelectorAll(`.dw-host ${sel}`)];
    return {
      run: q('.cue-run').map((e) => e.getAttribute('stroke')),
      glyphs: q('.cue-glyph').map((e) => e.dataset.kind),
      words: q('.cue-word').map((e) => `${e.dataset.role}:${e.textContent}`),
      arcs: q('.cue-arc').length, dims: q('.cue-dim').length,
      legs: q('path').map((e) => e.getAttribute('stroke')),
    };
  });
  await ws(() => window.jdcad.runCommand('dw.duct'));
  await wait(400);
  const st = await SP(a0[0] + 150, a0[1] + 100);
  await page.mouse.move(st.x - 20, st.y - 20, { steps: 2 }); await page.mouse.move(st.x, st.y, { steps: 2 }); await wait(250);
  await page.mouse.click(st.x, st.y); await wait(300);
  const lv = await SP(a0[0] + 150 + 120, a0[1] + 100);
  await moveAt(lv);
  let sc = await sheetCue();
  check(sc.run.includes('#e0533f') && sc.glyphs.includes('horizontal'), `on the sheet: level has the red run-on and the Horizontal symbol (${JSON.stringify(sc)})`);
  check(sc.words.some((w) => /^length:/.test(w)) && sc.words.some((w) => /^angle:0°$/.test(w)), `on the sheet: the length and the angle are words (${sc.words})`);
  check(sc.legs.includes('#e0533f'), `on the sheet: the leg being drawn is red (${sc.legs})`);
  await shot('sheet-level');
  await clickAt(lv);
  const pl = await SP(a0[0] + 150 + 120, a0[1] + 100 + 140); // long enough on the screen for the symbol beside its words (56 px)
  await moveAt(pl);
  sc = await sheetCue();
  check(sc.run.includes('#3aa655') && sc.glyphs.includes('vertical') && sc.glyphs.includes('perpendicular'), `on the sheet: plumb is green with the Vertical and the Perpendicular symbols (${JSON.stringify(sc.glyphs)} ${sc.run})`);
  await shot('sheet-plumb');
  const d45 = await SP(a0[0] + 150 + 120 + 70, a0[1] + 100 + 70);
  await moveAt(d45);
  sc = await sheetCue();
  check(!sc.run.length && !sc.glyphs.includes('horizontal') && !sc.glyphs.includes('vertical') && !sc.legs.includes('#e0533f') && !sc.legs.includes('#3aa655') && !sc.legs.includes('#22c55e'), `on the sheet: a 45 has no red, no green (${JSON.stringify(sc)})`);
  check(sc.arcs >= 1 && sc.dims >= 1, `on the sheet: the angle arc and the dimension are drawn (${sc.arcs}, ${sc.dims})`);
  await shot('sheet-45');
  await page.keyboard.press('Escape');
  await wait(400);
  sc = await sheetCue();
  check(!sc.run.length && !sc.glyphs.length && !sc.words.length && sc.arcs === 0, `Esc: the sheet's cue is gone (${JSON.stringify(sc)})`);

  const errs = h.logs.filter((l) => l.startsWith('[pageerror]') || /\[error\]/.test(l));
  check(!errs.length, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' / ')}` : ''}`);
} catch (e) {
  console.log(`FAIL threw: ${e.stack}`);
  process.exitCode = 1;
} finally {
  await h.close();
}
