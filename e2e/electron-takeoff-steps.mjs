// AlmostTakeoff's step bar (round 136) through real Electron (throw-away profile; the made-up sample set):
//   1 Open Set - 2 Check Rows (n left) - 3 Pick Sheets - 4 Send to [3D takeoff in AlmostCAD] [Auto shop drawing]
//   - the bar is on screen with no set open (step 1 current), and after the set is read step 2 counts the rows to check
//   - Pick Sheets: a box per sheet, none picked is refused, the picks are kept in the review
//   - Auto shop drawing with rows still to check ("Send anyway"): the takeoff lands in TAKEOFF, every item is built, the shop
//     drawing is made in DRAWING, and ONE Undo takes all of it back
//   - Check rows walks the rows to none left; step 2 is done and step 4 loses its "Send anyway" note
//   - 3D takeoff in AlmostCAD: the takeoff lands in TAKEOFF; sent again, AlmostCAD asks New Design / Replace It and the
//     answer is followed
//   - a made-up set with two plan sheets (two-plans.pdf): both picked, one send; the first asks the New Design / Replace It
//     question once, the second sheet opens in a design of its own with no second question
//   - the steps are commands (the palette lists them under STEPS), and the buttons have names and states for a screen reader
// Screenshots of the bar in each state go to $SHOTS (default /tmp/tk4-shots).
//   xvfb-run -n 79 -s "-screen 0 1600x900x24" node e2e/electron-takeoff-steps.mjs     (needs `node build.mjs` first)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = Number(process.env.CDP) || 9400 + Math.floor(Math.random() * 400);
const SHOTS = process.env.SHOTS || '/tmp/tk4-shots';
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-steps-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-steps-work-'));
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 200) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };

const SET = path.join(work, 'Sample Set.pdf');
const TWO = path.join(work, 'Two Plans.pdf');
fs.copyFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/two-plans.pdf'), TWO);
fs.copyFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.pdf'), SET);
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark' }));
fs.writeFileSync(path.join(profile, 'hub.json'), JSON.stringify({ showHome: true }));
fs.mkdirSync(path.join(profile, 'jdtakeoff'));
fs.writeFileSync(path.join(profile, 'jdtakeoff', 'recent.json'), JSON.stringify([{ path: SET, name: 'Sample Set.pdf', time: Date.now() }]));

const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP], { env: { ...process.env, JDCAD_USER_DATA: profile, HOME: work }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
proc.stdout.on('data', (d) => { log += d; });
proc.stderr.on('data', (d) => { log += d; });

let browser = null;
const logs = [];
try {
  for (let i = 0; i < 120 && !browser; i++) { await sleep(250); try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`); } catch { /* not yet */ } }
  if (!check(!!browser, 'Electron AlmostCAD started')) throw new Error(log.slice(-1500));
  const ctx = browser.contexts()[0];
  const watch = (p) => {
    p.emulateMedia({ colorScheme: 'no-override' }).catch(() => {});
    p.on('console', (m) => { if (m.type() === 'error') logs.push(`[${p.url().slice(0, 40)}] ${m.text()}`); });
    p.on('pageerror', (e) => logs.push(`[pageerror ${p.url().slice(0, 40)}] ${e.message}`));
  };
  ctx.pages().forEach(watch);
  ctx.on('page', watch);
  const pageOf = async (re, ms = 60000) => until(() => ctx.pages().find((x) => re.test(x.url())) || null, ms, 150);
  const hub = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  const cad = await pageOf(/^app:\/\/jdcad\/index\.html/);
  check(!!hub && !!cad, 'the hub and AlmostCAD\'s page');
  const state = () => hub.evaluate(() => window.jdhub.state());
  await hub.waitForFunction(() => document.querySelector('#hub-home.on') && document.querySelectorAll('.home-nav-row[data-program]').length === 5, null, { timeout: 90000 });
  await until(async () => !(await state()).loading, 90000, 150);

  // ── no set open: the bar is there, step 1 is the current step ──
  await hub.evaluate(() => window.jdhub.open('takeoff'));
  const tk = await pageOf(/^app:\/\/jdcad\/jdtakeoff\/index\.html/, 60000);
  check(!!tk, 'the AlmostTakeoff tab');
  await tk.waitForSelector('.tk-steps', { timeout: 30000 });
  const bar = () => tk.evaluate(() => [...document.querySelectorAll('.tk-step')].map((li) => ({
    step: li.dataset.step, state: li.dataset.state, current: li.getAttribute('aria-current'),
    buttons: [...li.querySelectorAll('button')].map((b) => ({ cmd: b.dataset.cmd, text: b.textContent.trim(), name: b.getAttribute('aria-label'), disabled: b.getAttribute('aria-disabled') === 'true', focusable: !b.disabled, desc: document.getElementById(b.getAttribute('aria-describedby') || '-')?.textContent || '', primary: b.classList.contains('primary'), title: b.title })),
    note: li.querySelector('.tk-step-note')?.textContent || '',
    word: li.querySelector('.tk-step-state')?.textContent || '',
  })));
  const by = (b, id) => b.find((x) => x.step === id);
  const shot = async (name, page = tk) => { await sleep(1500); await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
  // the same bar on the light theme: the screenshot, and the contrast of every word on it (4.5:1)
  const lightShot = async (name) => {
    await tk.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    await sleep(600);
    const worst = await tk.evaluate(() => {
      const lum = (c) => { const v = c.match(/[\d.]+/g).slice(0, 3).map(Number).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
      const bg = lum(getComputedStyle(document.querySelector('.tk-steps')).backgroundColor);
      let min = 99, who = '';
      for (const e of document.querySelectorAll('.tk-step-state, .tk-step-note, .tk-step-n, .tk-step-to')) {
        if (!e.textContent.trim()) continue;
        const l = lum(getComputedStyle(e).color); const r = (Math.max(l, bg) + 0.05) / (Math.min(l, bg) + 0.05);
        if (r < min) { min = r; who = e.className + ':' + e.textContent.trim().slice(0, 20); }
      }
      return { min: Math.round(min * 100) / 100, who };
    });
    await tk.screenshot({ path: path.join(SHOTS, `${name}.png`) });
    check(worst.min >= 4.5, `light theme: every word on the bar has 4.5:1 or more (lowest ${worst.min}, ${worst.who})`);
    await tk.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await sleep(300);
  };
  // the bar at 1280 and 1024 px wide: one row, every button in its place (the same x whatever the notes say), nothing off the window
  const full = await tk.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const sizeTo = async (w) => { await tk.setViewportSize(w === 'full' ? full : { width: w, height: full.height }); await sleep(900); };
  const where = () => tk.evaluate(() => ({ w: innerWidth, items: [...document.querySelectorAll('.tk-steps button')].map((x) => { const r = x.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right)]; }), over: document.documentElement.scrollWidth > innerWidth }));
  const narrow = {};
  const narrowCheck = async (tag, compare) => {
    for (const w of [1280, 1024]) {
      await sizeTo(w);
      const p = await where();
      const oneRow = p.items.every((x) => Math.abs(x[1] - p.items[0][1]) <= 1);
      const inside = p.items.every((x) => x[2] <= p.w);
      check(oneRow && inside && !p.over, `${w}px wide: the bar is one row, every button inside the window`);
      if (compare) check(JSON.stringify(narrow[w].map((x) => [x[0], x[1]])) === JSON.stringify(p.items.map((x) => [x[0], x[1]])), `${w}px wide: no button moved between "rows left" and "all checked" (${JSON.stringify(narrow[w].map((x) => x[0]))} / ${JSON.stringify(p.items.map((x) => x[0]))})`);
      else narrow[w] = p.items;
      await shot(`${tag}-${w}`);
      await lightShot(`${tag}-light-${w}`);
    }
    await sizeTo('full');
  };
  let b = await bar();
  check(b.length === 4 && b.map((x) => x.step).join() === 'open,check,pick,send', 'four steps in order');
  check(by(b, 'open').state === 'current' && by(b, 'open').current === 'step' && by(b, 'open').buttons[0].primary && !by(b, 'open').buttons[0].disabled, 'no set open: step 1 is current and can be pressed');
  check(['check', 'pick', 'send'].every((id) => by(b, id).state === 'waiting' && by(b, id).buttons.every((x) => x.disabled && x.focusable && x.desc)) && by(b, 'check').word === 'Not yet', 'the steps after it are waiting: still focusable (aria-disabled), each with its reason as its description, and the state in words');
  check(await tk.evaluate(() => !!document.querySelector('.tk-steps[role="group"][aria-label]') && !!document.querySelector('ol.tk-steps-list')), 'the bar is a labelled group holding an ordered list');
  await shot('01-no-set');

  // ── open the set (step 1) ──
  await tk.evaluate((p) => window.jdtakeoff.openPath(p), SET);
  await tk.waitForFunction(() => window.jdtakeoff?.model && !document.querySelector('.jp-busy'), null, { timeout: 120000 });
  await sleep(500);
  b = await bar();
  check(by(b, 'open').state === 'done' && by(b, 'open').word === 'Done' && /Sample Set\.pdf/.test(by(b, 'open').note), `step 1 done, the set's name beside it (${by(b, 'open').note})`);
  const nLeft = Number((/\((\d+) left\)/.exec(by(b, 'check').buttons[0].text) || [])[1]);
  check(by(b, 'check').state === 'current' && nLeft > 0, `step 2 is current and counts the rows left (${by(b, 'check').buttons[0].text})`);
  check(by(b, 'check').buttons[0].name.startsWith('Check Rows') && /current step/.test(by(b, 'check').buttons[0].name), `its accessible name starts with its label and says its state (${by(b, 'check').buttons[0].name})`);
  const sendNote = by(b, 'send').note;
  check(new RegExp(`Send anyway: ${nLeft} rows? still to check`).test(sendNote) && by(b, 'send').buttons.every((x) => !x.disabled), `step 4 never blocks: ${sendNote}`);
  check(by(b, 'pick').state === 'waiting' && by(b, 'pick').note === '1 of 1 sheet', `step 3 waits, every sheet picked from the start (${by(b, 'pick').note})`);
  await shot('02-set-open-rows-left');
  await lightShot('02-light-rows-left');
  await narrowCheck('08-narrow-rows-left', false);

  // ── step 3: Pick Sheets ──
  await tk.click('.tk-step[data-step="pick"] button');
  await tk.waitForSelector('.jp-dlg', { timeout: 10000 });
  const dlg = await tk.evaluate(() => ({ title: document.querySelector('.jp-dlg-head span').textContent, boxes: [...document.querySelectorAll('.jp-dlg input[type=checkbox]')].map((x) => x.checked), text: document.querySelector('.jp-dlg-body').textContent }));
  check(dlg.title === 'Pick Sheets' && dlg.boxes.length === 1 && dlg.boxes.every(Boolean) && /M-101/.test(dlg.text), `a box for each sheet, all picked (${dlg.boxes}; ${dlg.text.slice(0, 90)})`);
  await shot('03-pick-sheets');
  await tk.click('.jp-dlg .jp-btn:has-text("Select None")');
  await tk.click('.jp-dlg-btns .jp-btn.primary');
  const err = await tk.evaluate(() => document.querySelector('.jp-dlg-err')?.textContent || '');
  check(/Pick at least one sheet/.test(err), `none picked is refused (${err})`);
  await tk.click('.jp-dlg .jp-btn:has-text("Select All")');
  await tk.click('.jp-dlg-btns .jp-btn.primary');
  await tk.waitForFunction(() => !document.querySelector('.jp-dlg'), null, { timeout: 5000 });
  check(await tk.evaluate(() => Array.isArray(window.jdtakeoff.review.sendPicks) && window.jdtakeoff.review.sendPicks.length === 1), 'the picks are kept with the review');

  // ── the steps are commands: Ctrl+K lists them under STEPS ──
  const pal = await tk.evaluate(() => window.jdtakeoff.paletteCommands().filter((r) => r.where === 'STEPS').map((r) => [r.id, r.label, r.enabled]));
  check(pal.length === 5 && pal.every((r) => r[2]) && pal[4][1] === 'Step 4: Send to Auto Shop Drawing', `the palette lists the steps (${pal.map((r) => r[0])})`);

  // ── step 4, Auto shop drawing, with rows still to check ("Send anyway") ──
  await tk.evaluate(() => { window.__toasts = []; new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) for (const t of [n, ...n.querySelectorAll('.jp-toast')]) if (t.classList?.contains('jp-toast')) window.__toasts.push(t.textContent); }).observe(document.body, { childList: true, subtree: true }); });
  // some history already in AlmostCAD's design: the send must add exactly one step to it
  await cad.evaluate(() => { const d = window.jdcad.doc; d.history.push('Earlier edit'); });
  const undoBefore = await cad.evaluate(() => window.jdcad.doc.history.undoStack.length);
  await tk.click('.tk-step[data-step="send"] button[data-cmd="step-shop"]');
  const made = await until(() => cad.evaluate(() => { const a = window.jdcad; const d = (a.doc.data.drawings || [])[0]; const w = a.takeoffWs; return d && d.shop && w.job ? { ws: a.workspace, sheets: d.sheets.length, views: d.sheets[0].views.length, shown: w.shown, total: w.total, undo: a.doc.history.undoStack.length, dwg: d.name } : null; }), 90000, 500);
  check(!!made && made.total > 5 && made.shown === made.total, `the takeoff is in TAKEOFF with every item built, and the shop drawing is made (${JSON.stringify(made)})`);
  check(made?.undo === undoBefore + 1, `the send and the drawing are ONE history step on top of what was there (${undoBefore} -> ${made?.undo})`);
  check(made?.ws === 'drawing' && made.views >= 1, 'AlmostCAD shows the DRAWING workspace with its plan view');
  const toast1 = await until(() => tk.evaluate(() => window.__toasts.find((t) => /^Sent .* to AlmostCAD TAKEOFF/.test(t)) || null), 20000);
  check(!!toast1 && new RegExp(`${nLeft} rows? still to check, sent as not yet checked`).test(toast1) && /shop drawing is made/.test(toast1), `AlmostTakeoff says it, with the rows left (${toast1})`);
  await shot('04-after-shop-send-cad', cad);
  // one Undo takes the open, the build and the drawing back
  await cad.evaluate(async () => { await window.jdcad.undo(); });
  const undone = await cad.evaluate(() => ({ job: !!window.jdcad.doc.data.takeoff?.job, drawings: (window.jdcad.doc.data.drawings || []).length, steps: window.jdcad.doc.history.undoStack.length }));
  check(!undone.job && undone.drawings === 0 && undone.steps === undoBefore, `ONE Undo takes the takeoff and the shop drawing back (${JSON.stringify(undone)})`);

  // ── Check rows to none left ──
  await hub.evaluate(() => window.jdhub.open('takeoff'));
  await sleep(500);
  for (let i = 0; i < 200; i++) {
    const t = (await bar()).find((x) => x.step === 'check').buttons[0];
    if (!/left/.test(t.text)) break;
    await tk.click('.tk-step[data-step="check"] button');
    await sleep(120);
    if (!(await tk.evaluate(() => !!window.jdtakeoff.row()))) continue;
    await tk.evaluate(() => window.jdtakeoff.run('accept'));
    await sleep(120);
  }
  b = await bar();
  check(by(b, 'check').state === 'done' && by(b, 'check').buttons[0].text === 'Check Rows' && !by(b, 'check').buttons[0].disabled && by(b, 'check').word === 'Done' && by(b, 'check').note === 'All checked', 'step 2 done at none left (word "Done", "All checked", button still pressable)');
  check(by(b, 'pick').state === 'done' && by(b, 'send').state === 'current' && by(b, 'send').note === '' && by(b, 'send').buttons[0].primary, 'step 3 done, step 4 is current with no "Send anyway" note');
  await shot('05-all-checked');
  await lightShot('05-light-all-checked');
  await narrowCheck('09-narrow-all-checked', true);

  // ── step 4, 3D takeoff: it lands in TAKEOFF; sent again, AlmostCAD asks ──
  await tk.evaluate(() => { window.__toasts = []; });
  await tk.click('.tk-step[data-step="send"] button[data-cmd="step-takeoff"]');
  const inCad = await until(() => cad.evaluate(() => { const a = window.jdcad; const w = a.takeoffWs; return a.workspace === 'takeoff' && w.job && w.total ? { total: w.total, drawings: (a.doc.data.drawings || []).length } : null; }), 60000, 300);
  check(!!inCad && inCad.drawings === 0, `3D takeoff in AlmostCAD: the takeoff lands in TAKEOFF (${JSON.stringify(inCad)})`);
  const toast2 = await until(() => tk.evaluate(() => window.__toasts.find((t) => /^Sent .* to AlmostCAD TAKEOFF/.test(t)) || null), 20000);
  check(!!toast2 && !/still to check/.test(toast2), `AlmostTakeoff says so (${toast2})`);
  await hub.evaluate(() => window.jdhub.open('takeoff'));
  await tk.evaluate(() => { window.__toasts = []; });
  await tk.click('.tk-step[data-step="send"] button[data-cmd="step-takeoff"]');
  await cad.waitForSelector('.modal-back', { timeout: 30000 });
  const q = await cad.evaluate(() => ({ title: document.querySelector('.modal-back .mh-title')?.textContent, btns: [...document.querySelectorAll('.modal-back button')].map((x) => x.textContent) }));
  check(q.title === 'A takeoff is open' && q.btns.includes('New Design') && q.btns.includes('Replace It'), `a takeoff is open: AlmostCAD asks (${JSON.stringify(q)})`);
  await shot('06-question-in-cad', cad);
  const docsBefore = await cad.evaluate(() => (window.jdcad.docs || []).length);
  await cad.click('.modal-back button:has-text("New Design")');
  const toast3 = await until(() => tk.evaluate(() => window.__toasts.find((t) => /^Sent .* to AlmostCAD TAKEOFF/.test(t)) || null), 30000);
  check(!!toast3, `the send finishes after the answer (${toast3})`);
  const after = await cad.evaluate(() => ({ job: !!window.jdcad.takeoffWs.job, docs: (window.jdcad.docs || []).length }));
  check(after.job && after.docs === docsBefore + 1, `New Design: the takeoff opened in a design of its own (${JSON.stringify([docsBefore, after])})`);

  // ── two plan sheets, one send: the question once, the second sheet in a design of its own ──
  await hub.evaluate(() => window.jdhub.open('takeoff'));
  await tk.evaluate((p) => window.jdtakeoff.openPath(p), TWO);
  await tk.waitForFunction(() => window.jdtakeoff.set?.name === 'Two Plans.pdf' && !document.querySelector('.jp-busy'), null, { timeout: 120000 });
  await sleep(500);
  b = await bar();
  check(by(b, 'pick').note === '2 of 2 sheets', `two sheets found, both picked (${by(b, 'pick').note})`);
  await shot('07-two-sheets');
  const docs0 = await cad.evaluate(() => (window.jdcad.docs || []).length);
  await tk.evaluate(() => { window.__toasts = []; });
  await tk.click('.tk-step[data-step="send"] button[data-cmd="step-takeoff"]');
  await cad.waitForSelector('.modal-back', { timeout: 30000 });
  await cad.click('.modal-back button:has-text("New Design")');
  const toast4 = await until(() => tk.evaluate(() => window.__toasts.find((t) => /^Sent 2 sheets to AlmostCAD TAKEOFF/.test(t)) || null), 90000);
  check(!!toast4, `both sheets sent (${toast4})`);
  const two = await cad.evaluate(() => ({ docs: (window.jdcad.docs || []).length, modal: !!document.querySelector('.modal-back'), names: (window.jdcad.docs || []).map((d) => d.name) }));
  check(two.docs === docs0 + 2 && !two.modal, `the first sheet asked once (New Design); the second opened in a design of its own with no second question (${JSON.stringify([docs0, two])})`);
  const jobs = await cad.evaluate(() => (window.jdcad.docs || []).slice(-2).map((d) => d.data.takeoff?.job?.name || null));
  check(jobs.length === 2 && jobs.every(Boolean) && jobs[0] !== jobs[1], `each design holds its own sheet's takeoff (${JSON.stringify(jobs)})`);

  const pageErrors = logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED|example\.com/.test(l));
  check(pageErrors.length === 0, `no page errors (${pageErrors.slice(0, 5).join(' | ')})`);
} catch (err) {
  check(false, `driver: ${err.stack || err}`);
  console.log(log.slice(-3000));
} finally {
  await browser?.close().catch(() => {});
  proc.kill();
  await sleep(500);
}
console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
