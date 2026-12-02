// TAKEOFF workspace (0.14.0), what the independent verifier found, kept from coming back:
//   - a takeoff removed, replaced or undone leaves none of its findings, rings or tags behind (UI and tool)
//   - the TAKEOFF panel is there again after DESIGN and back; a folded panel stays folded; its tick tells the truth
//   - the "Reading" tag follows Step / ← and goes on Home / End / Undo; → at the end reads nothing
//   - Previous Problem with nothing picked goes to the last one; a second click on a tree problem lets go
//   - Play pressed at the end, and the tool's step with a count, are one Undo step at most; Undo while it plays takes
//     the run back
//   - the status line says what is read from the first beat; the list marks the item read last
//   - every check turned off: nothing claims every check passed; a takeoff still being read: "so far"
//   - the document's units changed in DESIGN: the tags and the panel speak them at once
//   - a VAV box or a diffuser picked in 3D shows its row in the browser
//   - Takeoff Standards: the flex box reads 1/2 and 1 1/2 as feet; numbers with their unit and fractions are read
//   - the takeoff tool: state / problems leave the user in DESIGN; its clear errors stay out of the console; odd inputs
//     are refused
//   - no console errors
import fs from 'node:fs';
import { launch } from './harness.mjs';

const SAMPLE = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-sample.json', import.meta.url), 'utf8'));
const ENGINE = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-engine-sample.json', import.meta.url), 'utf8'));

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const refused = async (method, params, re, label) => {
  const r = await call(method, params);
  check(!r.ok && re.test(r.error || ''), `${label} (${r.ok ? 'accepted' : r.error})`);
};
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const texts = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, ' ').trim()), sel);
/** What is left of the takeoff's findings on screen and in the workspace. */
const leftovers = () => ws(() => {
  const w = window.jdcad.takeoffWs;
  return { problems: w.problems.length, tags: document.querySelectorAll('#overlay .tk-tag:not(.now)').length, rings: w.scene.marks.children.length };
});
const undoLen = () => ws(() => window.jdcad.doc.history.undoStack.length);
const panelShown = () => ws(() => document.getElementById('takeoff-panel').style.display !== 'none');
const nowTag = () => ws(() => document.querySelector('#overlay .tk-tag.now .sl-name')?.textContent || null);

try {
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(400);
  await ok('takeoff', { action: 'load', takeoff: SAMPLE, play: false }, 'load the sample');
  await ok('takeoff', { action: 'all' }, 'build it all');
  await wait(300);
  check((await leftovers()).problems === 17, 'the sample\'s 17 findings');

  // ---------------------------------------------------------------- nothing of a removed / replaced takeoff stays
  await ws(() => { window.jdcad.runCommand('takeoff.remove'); });
  await wait(300);
  await ws(() => [...document.querySelectorAll('.modal-foot .btn')].find((b) => b.textContent === 'Remove Takeoff').click());
  await wait(400);
  let left = await leftovers();
  check(left.problems === 0 && left.tags === 0 && left.rings === 0, `Remove Takeoff: no findings, tags or rings left (${JSON.stringify(left)})`);
  const st0 = await ok('takeoff', { action: 'state' }, 'state after Remove');
  check(st0?.problems?.errors === 0 && st0.problems.warnings === 0 && st0.problems.notes === 0, `the tool's tally is empty (${JSON.stringify(st0?.problems)})`);
  await page.mouse.click(800, 500);
  await page.keyboard.press('Control+z');
  await wait(500);
  check((await leftovers()).problems === 17, 'Undo brings the takeoff back with its findings');
  await page.keyboard.press('Control+y');
  await wait(500);
  left = await leftovers();
  check(left.problems === 0 && left.tags === 0, `Redo removes it again, nothing left (${JSON.stringify(left)})`);
  await page.keyboard.press('Control+z');
  await wait(500);
  // a new takeoff over a built one starts clean
  const ld = await ok('takeoff', { action: 'load', takeoff: ENGINE, play: false }, 'load the engine sample over the built one');
  left = await leftovers();
  check(left.problems === 0 && left.tags === 0 && ld?.problems?.errors === 0 && ld.problems.warnings === 0, `a new takeoff, nothing read: no old findings (${JSON.stringify(left)}, ${JSON.stringify(ld?.problems)})`);
  check(!(await texts('#takeoff-panel .tk-counts')).join(' ').match(/[1-9]\d* problems/), `the panel's counts are its own (${(await texts('#takeoff-panel .tk-counts')).join(' ')})`);
  await ok('takeoff', { action: 'load', takeoff: SAMPLE, play: false }, 'the sample again');
  await ok('takeoff', { action: 'all' }, 'all of it');
  await wait(300);

  // ---------------------------------------------------------------- the panel: DESIGN and back, folded, its tick
  await ws(() => window.jdcad.setWorkspace('design'));
  await wait(300);
  await ws(() => window.jdcad.setWorkspace('takeoff'));
  await wait(500);
  check(await panelShown(), 'back from DESIGN: the panel is there again');
  check(await ws(() => !window.jdcad.takeoffWs.panelClosed), 'and its Takeoff Panel tick says so (on)');
  await ws(() => document.querySelector('#takeoff-panel .fp-btn[title="Collapse"]').click());
  await wait(150);
  await ws(() => { const w = window.jdcad.takeoffWs; w.nextProblem(1); });
  await wait(300);
  check(await ws(() => document.getElementById('takeoff-panel').classList.contains('collapsed')), 'a folded panel stays folded when Next Problem goes on');
  await ws(() => { window.jdcad.takeoffWs.select('run:SA-M'); });
  await wait(200);
  check(await ws(() => document.getElementById('takeoff-panel').classList.contains('collapsed')), 'and when something is picked');
  await ws(() => document.querySelector('#takeoff-panel .fp-btn[title="Collapse"]').click());
  await ws(() => window.jdcad.takeoffWs.select(null));

  // ---------------------------------------------------------------- the Reading tag
  await ws(() => window.jdcad.takeoffWs.startOver());
  await wait(200);
  check((await nowTag()) === null, 'Reset: no "Reading" tag');
  for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowRight'); await wait(120); }
  check(/^Reading "IN-1"/.test((await nowTag()) || ''), `three steps: the tag on the third item (${await nowTag()})`);
  await page.keyboard.press('ArrowLeft');
  await wait(200);
  check(/^Reading "SA-M"/.test((await nowTag()) || ''), `←: the tag on the item now read last (${await nowTag()})`);
  await page.keyboard.press('End');
  await wait(300);
  check((await nowTag()) === null && !(await ws(() => window.jdcad.takeoffWs.sheet.reading)), 'End: no tag, no outline');
  const u0 = await undoLen();
  await page.keyboard.press('ArrowRight');
  await wait(300);
  check((await nowTag()) === null && (await undoLen()) === u0, '→ with all read: no tag, no Undo step');
  await page.keyboard.press('Home');
  await wait(200);
  await page.keyboard.press('ArrowRight');
  await wait(300);
  await page.keyboard.press('Control+z');
  await wait(400);
  check((await nowTag()) === null, 'Undo of a step: no tag left behind');

  // ---------------------------------------------------------------- Play at the end, the tool's step, Undo while it plays
  await page.keyboard.press('End');
  await wait(300);
  const u1 = await undoLen();
  await ws(() => window.jdcad.takeoffWs.setSpeed(16));
  await page.keyboard.press(' ');
  await page.waitForFunction(() => window.jdcad.takeoffWs.player.playing, null, { timeout: 3000 });
  const firstStatus = (await texts('#takeoff-panel .bs-where'))[0] || '';
  check(/reading RTU-1/.test(firstStatus), `the status says what is read from the first beat (${firstStatus})`);
  await page.waitForFunction(() => !window.jdcad.takeoffWs.player.playing, null, { timeout: 15000 });
  await wait(600);
  check((await undoLen()) - u1 <= 1, `Play pressed at the end is one Undo step at most (${(await undoLen()) - u1})`);
  await ok('takeoff', { action: 'restart' }, 'restart');
  const u2 = await undoLen();
  await ok('takeoff', { action: 'step', count: 5 }, 'step 5');
  check((await undoLen()) - u2 === 1, `the tool's step 5 is one Undo step (${(await undoLen()) - u2})`);
  await page.keyboard.press('Control+z');
  await wait(400);
  check(await ws(() => window.jdcad.takeoffWs.shown === 0), 'one Undo takes the five back');
  await ws(() => { const w = window.jdcad.takeoffWs; w.filter = 'all'; w.renderPanel(); });
  const rows = await ws(() => [...document.querySelectorAll('#takeoff-panel .sp-steps .tree-row')].findIndex((r) => r.classList.contains('selected')));
  check(rows === -1 && (await texts('#takeoff-panel .sp-steps .tree-row')).length === 19, 'the All list, nothing read: no row marked');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await wait(300);
  check(await ws(() => [...document.querySelectorAll('#takeoff-panel .sp-steps .tree-row')].findIndex((r) => r.classList.contains('selected'))) === 1, 'the list marks the item read last');
  await ws(() => window.jdcad.takeoffWs.setSpeed(1));
  await page.keyboard.press(' ');
  // (until it has read on past where it started: 1.6 s was too short on a busy machine - it had read nothing yet)
  await page.waitForFunction(() => window.jdcad.takeoffWs.shown > 2 && window.jdcad.takeoffWs.player.playing, null, { timeout: 10000 }).catch(() => {});
  const during = await ws(() => window.jdcad.takeoffWs.shown);
  await page.keyboard.press('Control+z');
  await wait(500);
  check(await ws(() => !window.jdcad.takeoffWs.player.playing && window.jdcad.takeoffWs.shown === 2), `Undo while it plays takes the run back (was ${during}, now 2)`);

  // ---------------------------------------------------------------- problems: Previous with none picked, the tree
  await ws(() => window.jdcad.takeoffWs.buildAll());
  await wait(300);
  await ws(() => { window.jdcad.takeoffWs.goToProblem(null); window.jdcad.runCommand('takeoff.prev'); });
  await wait(300);
  const last = await ws(() => { const w = window.jdcad.takeoffWs; const real = w.problems.filter((p) => p.sev !== 'info'); return { picked: w.pickedProblem, last: real.at(-1).key }; });
  check(last.picked === last.last, `Previous Problem with none picked goes to the last (${last.picked})`);
  await ws(() => { const r = [...document.querySelectorAll('#browser .tree-row.tk-prob')].find((x) => x.classList.contains('selected')); r?.click(); });
  await wait(300);
  check(await ws(() => window.jdcad.takeoffWs.pickedProblem === null), 'a second click on the picked problem in the tree lets go');

  // ---------------------------------------------------------------- the words when nothing is found
  await ws(() => { window.jdcad.prefs.takeoff = { checks: { connection: false, ceiling: false, clash: false, airflow: false, count: false } }; window.jdcad.emit('prefs'); });
  await wait(400);
  await ws(() => { const w = window.jdcad.takeoffWs; w.filter = 'problems'; w.renderPanel(); window.jdcad.runCommand('takeoff.check'); });
  await wait(300);
  const offWords = [...await texts('#takeoff-panel .tk-list .sl-hint'), ...await texts('.toast')].join(' | ');
  check(/Every check is turned off/.test(offWords) && !/every check pass/.test(offWords), `every check off: it says so, not that they passed (${offWords})`);
  await ws(() => { window.jdcad.prefs.takeoff = {}; window.jdcad.emit('prefs'); });
  await wait(400);

  // ---------------------------------------------------------------- units changed in DESIGN
  const tagBefore = (await texts('#overlay .tk-tag:not(.now)')).find((t) => /structure/.test(t)) || '';
  await ws(() => window.jdcad.setWorkspace('design'));
  await wait(300);
  await ws(() => { const app = window.jdcad; app.doc.data.settings.displayFormat = 'decimal'; app.emit('display'); });
  await ws(() => window.jdcad.setWorkspace('takeoff'));
  await wait(500);
  const tagAfter = (await texts('#overlay .tk-tag:not(.now)')).find((t) => /structure/.test(t)) || '';
  check(/ in\b/.test(tagAfter) && tagAfter !== tagBefore, `decimal inches: the tags speak them at once (${tagAfter})`);
  await ws(() => { const app = window.jdcad; app.doc.data.settings.displayFormat = 'fractional'; app.emit('display'); });
  await wait(300);

  // ---------------------------------------------------------------- a VAV box picked in 3D shows its row in the browser
  await ws(() => { const b = window.jdcad.browser; b.open.tkVav_SA = false; b.render(); window.jdcad.takeoffWs.select('vav:VAV-1'); });
  await wait(300);
  check((await texts('#browser .tree-row.selected .tn')).includes('VAV-1'), 'a VAV box picked: its browser row is there and picked');
  await ws(() => window.jdcad.takeoffWs.select(null));

  // ---------------------------------------------------------------- Takeoff Standards: feet and numbers as the shop writes them
  await ws(() => { window.jdcad.runCommand('takeoff.standards'); });
  await wait(500);
  const typed = await ws(() => {
    const box = (start) => [...document.querySelectorAll('.prefs-page .drow')].find((r) => r.querySelector('label')?.textContent.startsWith(start)).querySelector('input');
    const put = (start, v) => { const i = box(start); i.value = v; i.dispatchEvent(new Event('input')); return !i.classList.contains('bad'); };
    return { flex: put('Longest flex', '1 1/2'), fpm: put('Supply ahead of boxes', '2400 fpm'), deg: put('Transition getting bigger', '25°'), elbow: put('Radius elbow, rectangular', '1 1/2'), joint: put('Straight duct between joints', '2') };
  });
  check(typed.flex && typed.fpm && typed.deg && typed.elbow && !typed.joint, `read as typed: 1 1/2 (flex), 2400 fpm, 25°, 1 1/2; a 2" joint refused (${JSON.stringify(typed)})`);
  await ws(() => [...document.querySelectorAll('.modal-foot .btn')].find((b) => b.textContent === 'OK').click());
  await wait(500);
  const std = await ws(() => window.jdcad.prefs.takeoff?.std);
  check(std?.flexMaxFt?.value === 1.5 && std?.velocityFpm?.supplyUpstream === 2400 && std?.transitionDeg?.diverging === 25 && std?.elbowRadius?.rect === 1.5 && !std?.jointIn, `kept: 1.5 ft of flex, 2400 fpm, 25°, 1.5 (${JSON.stringify(std)})`);
  await ws(() => { window.jdcad.prefs.takeoff = {}; window.jdcad.emit('prefs'); });
  await wait(300);

  // ---------------------------------------------------------------- the takeoff tool
  await ws(() => window.jdcad.setWorkspace('design'));
  await wait(300);
  await ok('takeoff', { action: 'state' }, 'state from DESIGN');
  await ok('takeoff', { action: 'problems' }, 'problems from DESIGN');
  check(await ws(() => window.jdcad.workspace === 'design'), 'reading the state leaves the user in DESIGN');
  const logsBefore = h.logs.length;
  await refused('takeoff', { action: 'sheet', path: 'C:\\sheets\\M-101.pdf' }, /desktop app/, 'a sheet by its path in the browser: a clear error');
  await refused('takeoff', { action: 'load', path: 'C:\\jobs\\job.json' }, /desktop app/, 'a takeoff by its path in the browser: a clear error');
  check(h.logs.length === logsBefore, `and no console error for them (${h.logs.slice(logsBefore).join(' | ')})`);
  await refused('takeoff', { action: 'seek', count: null }, /count/, 'seek with no count is refused');
  await refused('takeoff', { action: 'problems', kinds: 'clash' }, /kinds/, 'kinds as a text is refused');
  await refused('takeoff', { action: 'problems', kinds: ['bogus'] }, /kinds/, 'an unknown kind is refused');
  await refused('takeoff', { action: 'load', takeoff: SAMPLE, play: 'false' }, /play/, 'play as a text is refused');
  await refused('takeoff', { action: 'load', takeoff: { runs: [{ id: 'A', pts: [[0, 0]], sizes: [[12, 10]] }] } }, /Nothing in this takeoff to build/, 'a takeoff with nothing to build is refused');

  check(!h.logs.length, `no console errors${h.logs.length ? `: ${h.logs.slice(0, 3).join(' / ')}` : ''}`);
} catch (e) {
  console.log(`FAIL threw: ${e.stack || e}`);
  process.exitCode = 1;
} finally {
  await h.close();
}
