// The motion tools of round 9 by hand: a slide on a machine axis runs past a post 1/8" away, on a rail it rides on.
// Crash Check's Clearance finds the close call (not the rail it touches all the way), a click shows that moment, a
// smaller clearance finds none, Export CSV saves the report; the Motion Chart draws the axis with the close call on
// it and a click in it moves the study (one undo step); a drag on the slide in the canvas moves it only along its axis
// and stops at its travel (one undo step); Record Animation saves a looping GIF and puts the design back; the menus;
// no console errors.
import fs from 'node:fs';
import { launch } from './harness.mjs';

const h = await launch({ width: 1400, height: 860 });
const { page, check, near } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const X = () => page.evaluate(() => window.jdcad.doc.paramValue(window.jdcad.doc.features.find((f) => f.type === 'maxis').posParam));
const undoLen = () => page.evaluate(() => window.jdcad.doc.history.undoStack.length);
const rows = () => page.evaluate(() => [...document.querySelectorAll('.modal .crash tbody tr')].map((tr) => [...tr.cells].map((c) => c.textContent.trim())));
const waitCheck = () => page.waitForFunction(() => /positions checked/.test(document.querySelector('.modal .crash .cl-sum')?.textContent || '') && !document.querySelector('.modal .crash .fab-busy'), null, { timeout: 180000 });

try {
  // ---------------------------------------------------------------- a slide, a post beside its path, its rail
  const box = async (name, corner, size, dist) => {
    await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: name, corner, size }] }, `sketch ${name}`);
    const sk = (await ok('get_state'))?.sketches?.at(-1)?.name;
    const r = await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: sk }, d1: dist, op: 'new' } }, `extrude ${name}`);
    await ok('rename', { body: r?.bodies_created?.[0], name }, `name ${name}`);
  };
  await box('Slide', [0, 0], [2, 1], 1);
  await box('Post', [6, 1.125], [1, 1], 4);
  await box('Rail', [0, -1], [10, 1], 1);
  await ok('add_feature', { command: 'motion.axis', inputs: { bodies: [{ body: 'Slide' }], kind: 'linear', axis: 'X', letter: 'X', pos: 0, min: 0, max: 8, home: 0 } }, 'the X axis');
  await ok('motion', { action: 'set', name: 'Run', seconds: 2, steps: [{ axis: 'X', from: '0 in', to: '8 in', time: 1 }] }, 'the study');
  await ok('set_view', { view: 'top' });

  // ---------------------------------------------------------------- the MOTION menu
  const menu = await page.evaluate(() => window.jdcad.workspaces.design.tabs.find((t) => t.id === 'solid').groups.find((g) => g.label === 'MOTION').menu);
  check(menu.includes('motion.chart') && menu.includes('motion.record') && menu.indexOf('motion.chart') === menu.indexOf('motion.crash') + 1, `MOTION menu: Crash Check, Motion Chart, Record Animation… (${menu})`);

  // ---------------------------------------------------------------- Crash Check with the Clearance
  const dirty0 = await page.evaluate(() => window.jdcad.doc.dirty);
  const u0 = await undoLen();
  await page.evaluate(() => window.jdcad.runCommand('motion.crash'));
  await page.waitForSelector('.modal .crash', { timeout: 10000 });
  await waitCheck();
  const clr = await page.evaluate(() => document.querySelector('.modal .crash .cl-clear')?.value);
  check(clr === '1/4"' || /1\/4/.test(clr || ''), `Clearance starts at 1/4" (${clr})`);
  const sum = await page.evaluate(() => document.querySelector('.modal .crash .cl-sum').textContent);
  check(/0 crashes/.test(sum) && /1 close call/.test(sum), `the summary: no crash, one close call (${sum})`);
  let r = await rows();
  check(r.length === 1 && r[0][0] === 'Slide ↔ Post' && /closest at 50 % of Run/.test(r[0][1]) && /1\/8" apart/.test(r[0][2]), `the close call: the slide 1/8" from the post, not the rail it rides on (${JSON.stringify(r)})`);
  check(await X() === 0 && (await undoLen()) === u0 && (await page.evaluate(() => window.jdcad.doc.dirty)) === dirty0, 'the design is put back as it was, nothing to undo');
  await page.click('.modal .crash tbody tr');
  await page.waitForTimeout(1500);
  await settle();
  near(await X(), 4, 1e-6, 'a click shows that moment: X at 4');
  const why = await page.evaluate(() => document.querySelector('.modal .crash .fab-why').textContent);
  check(/Slide comes within 1\/8" of Post/.test(why) && /Closest at 50 % of Run \(1 s\)/.test(why), `WHY says it (${why.slice(0, 120)})`);
  check(await page.evaluate(() => !!document.querySelector('.fab-pin.warn')), 'the spot is pinned');
  await h.shot('flow57_clearance');
  // a smaller clearance asks for none (and is remembered)
  await page.fill('.modal .crash .cl-clear', '1/16');
  await page.press('.modal .crash .cl-clear', 'Enter');
  await page.waitForTimeout(300);
  await waitCheck();
  r = await rows();
  check(r.length === 1 && /No crashes/.test(r[0][0]), `at 1/16" nothing comes that close (${JSON.stringify(r)})`);
  check(await page.evaluate(() => window.jdcad.prefs.crashClearance) === 0.0625, 'the clearance is remembered');
  await page.fill('.modal .crash .cl-clear', '1/4 in');
  await page.press('.modal .crash .cl-clear', 'Enter');
  await page.waitForTimeout(300);
  await waitCheck();
  // Export CSV…: the clearance report
  const dl = page.waitForEvent('download', { timeout: 15000 });
  await page.click('.modal .crash ~ * .btn:text-is("Export CSV…"), .modal:has(.crash) .btn:text-is("Export CSV…")');
  const csvFile = await dl;
  const csv = fs.readFileSync(await csvFile.path(), 'utf8');
  check(/^﻿?Kind,Part,Other part/.test(csv) && /\r\nClose,Slide,Post,,,50,1,,"1\/8""",0\.1250\r\n/.test(csv), `the CSV (${JSON.stringify(csv.slice(0, 200))})`);
  await page.click('.modal:has(.crash) .btn.primary');

  // ---------------------------------------------------------------- Motion Chart
  await page.evaluate(() => window.jdcad.runCommand('motion.chart'));
  await page.waitForSelector('.modal .mc', { timeout: 10000 });
  const mc = await page.evaluate(() => ({ title: document.querySelector('.modal:has(.mc) .mh-title')?.textContent, strips: document.querySelectorAll('.mc-strip').length, lines: document.querySelectorAll('.mc-line').length, close: document.querySelectorAll('.mc-close').length, name: document.querySelector('.mc-name')?.textContent, read: document.querySelector('.mc-read').textContent }));
  check(/MOTION CHART — Run/.test(mc.title) && mc.strips === 1 && mc.lines === 1 && mc.name === 'X', `one strip for X (${JSON.stringify(mc)})`);
  check(mc.close === 1, 'the close call marked on it');
  check(/^1 s — X 4"/.test(mc.read), `the playhead where the study stands (${mc.read})`);
  const u1 = await undoLen();
  const box3 = await page.evaluate(() => { const r = document.querySelector('.mc-svg').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  // three quarters of the plot (the plot starts 74 / 600 across and ends 14 / 600 from the right)
  const px = box3.x + box3.w * ((74 + 0.75 * (600 - 74 - 14)) / 600);
  await page.mouse.click(px, box3.y + box3.h * 0.4);
  await page.waitForTimeout(300);
  await settle();
  near(await X(), 6, 0.02, 'a click at 1.5 s moves the study there: X at 6');
  check(await undoLen() === u1 + 1, 'one undo step');
  await page.click('.modal:has(.mc) .seg button:text-is("Speed")');
  const sp = await page.evaluate(() => document.querySelector('.mc-tick')?.textContent);
  check(/\/s$/.test(sp || ''), `Speed shows per second (${sp})`);
  await h.shot('flow57_chart');
  await page.click('.modal:has(.mc) .btn.primary');
  await ok('undo', {});
  await ok('motion', { action: 'move', name: 'Run', at: 0 });
  await settle();

  // ---------------------------------------------------------------- drag the slide along its axis
  const u2 = await undoLen();
  const s0 = await page.evaluate(() => { const a = window.jdcad; const s = a.vp.toScreen([1, 0.5, 1]); const r = a.vp.dom.getBoundingClientRect(); const s2 = a.vp.toScreen([2, 0.5, 1]); return { x: r.left + s.x, y: r.top + s.y, perIn: s2.x - s.x }; });
  await page.mouse.move(s0.x, s0.y);
  await page.mouse.down();
  // 3 inches along X and some across: only X moves
  for (let k = 1; k <= 10; k++) { await page.mouse.move(s0.x + (3 * s0.perIn * k) / 10, s0.y + 4 * k); await page.waitForTimeout(40); }
  await page.waitForTimeout(400);
  near(await X(), 3, 1 / 16 + 1e-6, 'dragged 3" along X: the axis follows (to 1/16")');
  // far past its travel
  for (let k = 1; k <= 6; k++) { await page.mouse.move(s0.x + (3 + 3 * k) * s0.perIn, s0.y); await page.waitForTimeout(40); }
  await page.waitForTimeout(400);
  const hint = await page.evaluate(() => document.getElementById('hint')?.textContent || document.querySelector('.hint, #status-hint')?.textContent || '');
  near(await X(), 8, 1e-9, 'it stops at the end of its travel');
  check(/Dragging X: 8"/.test(hint) && /end of its travel/.test(hint), `the hint says it (${hint})`);
  await page.mouse.up();
  await settle();
  check(await undoLen() === u2 + 1, 'the whole drag is one undo step');
  const post = await ok('get_body', { body: 'Post' });
  check(JSON.stringify(post?.bbox.min) === JSON.stringify([6, 1.125, 0]), 'the post stayed where it was');
  await ok('undo', {});
  near(await X(), 0, 1e-9, 'Ctrl+Z puts it back');

  // ---------------------------------------------------------------- Record Animation
  const dirty1 = await page.evaluate(() => window.jdcad.doc.dirty);
  const u3 = await undoLen();
  await page.evaluate(() => window.jdcad.runCommand('motion.record'));
  await page.waitForSelector('.modal .ms-dlg select[aria-label="Width"]', { timeout: 10000 });
  await page.selectOption('.modal .ms-dlg select[aria-label="Width"]', '480');
  await page.selectOption('.modal .ms-dlg select[aria-label="Frame Rate"]', '10');
  const hint2 = await page.evaluate(() => document.querySelector('.modal .ms-dlg .sl-hint').textContent);
  check(/^21 frames of 480 × \d+, 2 s, looping/.test(hint2), `the plan (${hint2.slice(0, 60)})`);
  const gifDl = page.waitForEvent('download', { timeout: 120000 });
  await page.click('.modal:has(.ms-dlg select[aria-label="Width"]) .btn.primary');
  const gif = fs.readFileSync(await (await gifDl).path());
  const frames = [...gif.keys()].filter((i) => gif[i] === 0x21 && gif[i + 1] === 0xf9 && gif[i + 2] === 4).length;
  check(gif.subarray(0, 6).toString() === 'GIF89a' && gif.readUInt16LE(6) === 480 && gif.includes(Buffer.from('NETSCAPE2.0')), `a looping GIF 480 wide (${gif.length} bytes)`);
  check(frames === 21, `21 frames (${frames})`);
  await settle();
  check(await X() === 0 && (await undoLen()) === u3 && (await page.evaluate(() => window.jdcad.doc.dirty)) === dirty1, 'the design is put back, nothing to undo');
  check(/Animation saved/.test(await page.evaluate(() => document.querySelector('#toasts')?.textContent || '')), 'it says it saved');

  if (h.logs.length) console.log(h.logs.join('\n'));
  check(!h.logs.length, 'no console errors');
} catch (e) {
  console.log('FAIL exception', e.stack || e);
  process.exitCode = 1;
} finally {
  await h.close();
}
