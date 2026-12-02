// The suite's Help (0.34.0) through real Electron (throw-away profile, made-up files):
//   - the strip's ? docks Help on the right of AlmostCAD (its view narrower by the panel), on the workspace showing;
//     ? again closes it; Home keeps clear of it
//   - F1's context: with the pointer over Extrude, Help opens on Extrude's page (the hub asks the page what is under
//     the pointer; CDP keys never reach before-input-event, so the hub's call stands in for the key: the shell
//     self-test presses the real F1)
//   - Show me: Extrude's button ringed in AlmostCAD with its place; a group-menu command points at its group; an
//     AlmostPDF command from AlmostCAD's Help opens AlmostPDF, shows its ribbon tab and rings the button
//   - search: typing, a typo, the kind filters, Enter opens the first; did-you-mean for nonsense
//   - the Help Center: its own tab (title "Help - AlmostCAD"), the contents beside the page, Dock back, close
//   - AlmostCAD's Help menu opens the Help Center; a walkthrough's step ticks itself off when its command runs
//   - no page errors
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-help.mjs       (needs `node build.mjs` first)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-help-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-help-work-'));
const SHOTS = path.join(ROOT, 'scratch', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 150) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };

fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark' }));
fs.writeFileSync(path.join(profile, 'hub.json'), JSON.stringify({ showHome: true }));

const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP], { env: { ...process.env, JDCAD_USER_DATA: profile, HOME: work, XDG_CONFIG_HOME: path.join(work, '.config') }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
proc.stdout.on('data', (x) => { log += x; });
proc.stderr.on('data', (x) => { log += x; });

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
  const pageOf = async (re, ms = 60000) => until(() => ctx.pages().find((x) => re.test(x.url())) || null, ms);
  const hub = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  const cad = await pageOf(/^app:\/\/jdcad\/index\.html/);
  const state = () => hub.evaluate(() => window.jdhub.state());
  await until(async () => !(await state()).loading, 90000);
  await cad.waitForFunction(() => window.jdcad?.doc && window.jdcad.ui, null, { timeout: 60000 });
  await hub.evaluate(() => window.jdhub.open('jdcad'));
  await until(async () => (await state()).active === 'jdcad', 10000);
  const fullW = await cad.evaluate(() => innerWidth);

  // ── the strip's ?: docked beside AlmostCAD ──
  await hub.evaluate(() => window.jdhub.help({ mode: 'toggle' }));
  const help = await pageOf(/^app:\/\/jdcad\/help\/index\.html/, 20000);
  await help.waitForFunction(() => window.almostHelp, null, { timeout: 20000 });
  let s = await state();
  const narrowW = await until(async () => { const w = await cad.evaluate(() => innerWidth); return w < fullW ? w : 0; }, 20000);
  check(s.help.mode === 'panel' && s.help.width >= 300 && narrowW && Math.abs(fullW - narrowW - s.help.width) <= 2, `? docks Help on the right: AlmostCAD ${fullW} -> ${narrowW}px, Help ${s.help.width}px`);
  const h1 = await help.evaluate(() => ({ where: document.querySelector('.hp-where').textContent, panel: document.querySelector('.hp-root').classList.contains('panel'), hello: document.querySelector('.hp-hello-t')?.textContent }));
  check(h1.panel && h1.where === 'AlmostCAD › DESIGN' && h1.hello === 'Help for AlmostCAD', `on what you are doing: ${JSON.stringify(h1)}`);
  await hub.evaluate(() => window.jdhub.help({ mode: 'toggle' }));
  check(!!(await until(async () => (await state()).help.mode === 'off' && (await cad.evaluate(() => innerWidth)) === fullW, 20000)), '? again closes it and AlmostCAD has its width back');

  // ── F1 on what the pointer is over ──
  await cad.hover('.tb-big[data-cmd="extrude"]');
  await sleep(200);
  await hub.evaluate(() => window.jdhub.help({ mode: 'panel' }));
  const onExtrude = await until(() => help.evaluate(() => document.querySelector('.hp-h1')?.textContent === 'Extrude' && document.querySelector('.hp-cmdcard') !== null), 8000);
  check(!!onExtrude, 'F1 over Extrude opens Extrude\'s page, with the command card (its keys, where it lives, Show me)');
  await help.click('.hp-cmdcard .hp-show');
  const ring = await until(() => cad.evaluate(() => {
    const tip = [...document.body.children].find((e) => e.getAttribute('role') === 'status' && /Extrude/.test(e.textContent));
    return tip ? tip.textContent : '';
  }), 5000);
  check(/DESIGN › SOLID › CREATE/.test(ring || ''), `Show me rings Extrude in AlmostCAD with its place (${ring})`);
  await sleep(1500);
  // the whole window as it shows (CDP pictures one page only): X's own screen grab
  try { execFileSync('import', ['-window', 'root', path.join(SHOTS, 'electron-help-showme.png')]); } catch { /* no ImageMagick */ }
  // a command in a group's menu: its group is pointed at
  const sweep = await cad.evaluate(async () => {
    window.jdcad.setWorkspace('design');
    return null;
  });
  void sweep;
  const r2 = await help.evaluate(() => window.jdhelp.showMe('jdcad', 'sweep'));
  const ring2 = await cad.evaluate(() => [...document.body.children].find((e) => e.getAttribute('role') === 'status')?.textContent || '');
  check(r2?.ok && /Click CREATE, then Sweep/.test(ring2), `a menu command points at its group (${JSON.stringify(r2)} ${ring2})`);

  // ── search ──
  const type = async (q) => { await help.fill('.hp-input', q); await sleep(150); return help.evaluate(() => [...document.querySelectorAll('.hp-rrow .hp-rtitle')].map((e) => e.textContent)); };
  let titles = await type('flat patern');
  check(titles.slice(0, 3).some((t) => /^Flat patterns?$/i.test(t)), `a typo still finds the guide: "flat patern" -> ${titles.slice(0, 3).join(' | ')}`);
  titles = await type('disconnect');
  check(titles[0] === 'Disconnect', `"disconnect" -> ${titles.slice(0, 3).join(' | ')}`);
  await help.click('.hp-fchip:nth-child(3)'); // Commands
  await sleep(100);
  const kinds = await help.evaluate(() => [...document.querySelectorAll('.hp-rrow .hp-rmeta')].map((e) => e.textContent));
  check(kinds.length > 0 && kinds.every((k) => /Command/.test(k)), `the Commands filter keeps commands only (${kinds.length})`);
  await help.press('.hp-input', 'Enter');
  check(!!(await until(() => help.evaluate(() => document.querySelector('.hp-h1')?.textContent === 'Disconnect'), 3000)), 'Enter opens the first result');
  titles = await type('flnage');
  const dym = await help.evaluate(() => document.querySelector('.hp-dym')?.textContent || '');
  check(titles.includes('Flange') && /Did you mean flange\?/.test(dym), `a mistyped word: found as its nearest spelling, and said (${dym}; ${titles.slice(0, 3).join(' | ')})`);
  await type('zqxjv');
  const none = await help.evaluate(() => document.querySelector('.hp-none')?.textContent || '');
  check(/Nothing found for “zqxjv”/.test(none), `nonsense: nothing found, with what to try (${none.slice(0, 60)})`);

  // ── an AlmostPDF command from here: AlmostPDF opens beside Help, its tab shown, the button ringed ──
  titles = await type('revision cloud');
  await help.evaluate(() => { const r = [...document.querySelectorAll('.hp-rrow')].find((e) => e.querySelector('.hp-rtitle').textContent === 'Cloud' && /AlmostPDF.*Command/.test(e.querySelector('.hp-rmeta').textContent)); r?.click(); });
  if (!check(!!(await until(() => help.evaluate(() => document.querySelector('.hp-h1')?.textContent === 'Cloud' && !!document.querySelector('.hp-cmdcard .hp-show')), 3000)), `"revision cloud" finds AlmostPDF's Cloud (${titles.slice(0, 5).join(' | ')})`)) throw new Error('no Cloud page');
  await help.click('.hp-cmdcard .hp-show');
  check(!!(await until(async () => (await state()).active === 'jdpdf', 30000)), 'Show me on an AlmostPDF command opens AlmostPDF');
  const pdf = await pageOf(/^app:\/\/jdcad\/jdpdf\/index\.html/, 30000);
  const pring = await until(() => pdf.evaluate(() => [...document.body.children].find((e) => e.getAttribute('role') === 'status' && /Cloud/.test(e.textContent))?.textContent || ''), 15000);
  check(/MARKUP › SHAPES/.test(pring || ''), `and rings Cloud on its MARKUP tab (${pring})`);
  check((await state()).help.mode === 'panel', 'Help stays docked beside it');
  const where2 = await until(() => help.evaluate(() => { const w = document.querySelector('.hp-where').textContent; return /^AlmostPDF/.test(w) ? w : ''; }), 10000);
  check(!!where2 && (await help.evaluate(() => document.querySelector('.hp-h1')?.textContent)) === 'Cloud', `Help now says where you are (${where2}) and keeps its page`);

  // ── the Help Center ──
  await help.click('.hp-hbtns button:nth-child(4)'); // Open in Help Center
  s = await until(async () => { const x = await state(); return x.help.mode === 'center' && x.active === 'help' ? x : null; }, 5000);
  check(!!s, 'Open in Help Center: Help is its own tab and shows');
  const tabs = await hub.evaluate(() => [...document.querySelectorAll('.doc-tab')].map((t) => t.dataset.program));
  check(tabs.at(-1) === 'help', `its tab follows the programs' (${tabs})`);
  check(await help.evaluate(() => document.querySelector('.hp-nav').childElementCount > 5), 'the contents show beside the page');
  try { execFileSync('import', ['-window', 'root', path.join(SHOTS, 'electron-help-center.png')]); } catch { /* no ImageMagick */ }
  // a program's tab and back
  await hub.evaluate(() => window.jdhub.open('jdcad'));
  check(!!(await until(async () => (await state()).active === 'jdcad', 5000)), 'a program tab shows the program; the Help tab stays');
  await hub.evaluate(() => window.jdhub.help({ mode: 'tab' }));
  check(!!(await until(async () => (await state()).active === 'help', 5000)), 'the Help tab shows the Help Center again');
  await help.click('.hp-hbtns button:nth-child(4)'); // Dock
  check(!!(await until(async () => { const x = await state(); return x.help.mode === 'panel' && x.active === 'jdcad'; }, 5000)), 'Dock beside my work: back beside AlmostCAD');
  await help.click('.hp-hbtns button:nth-child(5)'); // close
  check(!!(await until(async () => (await state()).help.mode === 'off', 5000)), 'the close button closes it');

  // ── AlmostCAD's Help menu ──
  await cad.evaluate(() => window.jdcad.ui.btnHelp.click());
  await cad.waitForSelector('.menu .menu-item', { timeout: 5000 });
  const clicked = await cad.evaluate(() => { const it = [...document.querySelectorAll('.menu .menu-item')].find((e) => e.querySelector('.mi-label')?.textContent === 'Help Center'); it?.click(); return !!it; });
  check(clicked && !!(await until(async () => (await state()).active === 'help', 5000)), 'AlmostCAD\'s Help menu: Help Center opens');

  // ── a walkthrough: its step ticks itself off ──
  await help.evaluate(() => { window.almostHelp.openDoc('cad-walk-first-part'); window.almostHelp.startWalk('cad-walk-first-part'); });
  check(!!(await until(async () => (await state()).help.mode === 'panel', 5000)), 'a walkthrough docks Help beside the work');
  // step 1 is done when DESIGN shows: it is, so it ticks itself off and moves on
  const step2 = await until(() => help.evaluate(() => (document.querySelector('.hp-walkn')?.textContent === 'Step 2 of 8' ? 'yes' : '')), 8000);
  check(!!step2, 'step 1 (DESIGN showing) ticks itself off and the walkthrough moves to step 2');
  // the Extrude step: done when Extrude runs
  await help.evaluate(() => window.almostHelp.stepTo(5));
  await sleep(1000);
  await cad.evaluate(() => window.jdcad.runCommand('extrude'));
  const step7 = await until(() => help.evaluate(() => (document.querySelector('.hp-walkn')?.textContent === 'Step 7 of 8' ? 'yes' : '')), 8000);
  check(!!step7, 'running Extrude ticks its step off and moves on');
  try { execFileSync('import', ['-window', 'root', path.join(SHOTS, 'electron-help-walk.png')]); } catch { /* no ImageMagick */ }
  await cad.keyboard.press('Escape');
  await help.evaluate(() => window.almostHelp.stopWalk());

  const pageErrors = logs.filter((l) => !/favicon|ERR_CONNECTION_REFUSED/.test(l));
  check(pageErrors.length === 0, `no page errors (${pageErrors.slice(0, 5).join(' | ')})`);
} catch (err) {
  check(false, `driver: ${err.stack || err}`);
  console.log(log.slice(-3000));
} finally {
  await browser?.close().catch(() => {});
  proc.kill('SIGKILL');
  await sleep(500);
}
console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
