// AlmostTakeoff's OCR through real Electron (throw-away profile; the made-up sets of tools/jdtakeoff-ocr-fixtures.py):
// a set whose letters are drawn as outlines and a scanned one opened in the AlmostTakeoff tab are read with Tesseract
// from the program's own files (dist/jdtakeoff/ocr: worker, core, English data — nothing fetched): the sheet index, the
// schedule, the plan's tag with its CFM and its duct sizes; the sheets say they were read by OCR; the scanned set's
// schedule too, its rules read from the picture. (engine 1.20) Three bad PDFs built here from the made-up sets
// (test/jdtakeoff-badpdf.mjs): the scanned set drawn turned on its pages (read and shown the right way up), the sample
// set with its title blocks' text layer broken (read by OCR in its places), and a scanned schedule with tight cells
// (every cell right). No page errors.
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-ocr.mjs       (needs `node build.mjs` first)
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
const CDP = 9400 + Math.floor(Math.random() * 400);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-ocr-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-ocr-work-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 200) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };

const OUTL = path.join(work, 'Outlined Set.pdf');
const SCAN = path.join(work, 'Scanned Set.pdf');
fs.copyFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/ocr-outlines-set.pdf'), OUTL);
fs.copyFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/ocr-scan-set.pdf'), SCAN);
// (engine 1.20) the bad PDFs, built from the made-up sets
const BAD = await import(new URL('../test/jdtakeoff-badpdf.mjs', import.meta.url).href);
const TURNED = path.join(work, 'Turned Scan.pdf');
const BROKEN = path.join(work, 'Broken Layer Set.pdf');
const TIGHT = path.join(work, 'Tight Schedule.pdf');
fs.writeFileSync(TURNED, await BAD.turnedSheets(BAD.fixture('ocr-scan-set.pdf'), 90));
fs.writeFileSync(BROKEN, await BAD.scrambledMaps(BAD.fixture('sample-set.pdf'), { fonts: /^Helvetica$/, to: BAD.privateUse }));
fs.writeFileSync(TIGHT, await BAD.tightSchedule());
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark' }));
fs.writeFileSync(path.join(profile, 'hub.json'), JSON.stringify({ showHome: true }));

// no network at all for the pages: anything fetched from outside would fail the run
const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, '--proxy-server=http://127.0.0.1:9', APP], { env: { ...process.env, JDCAD_USER_DATA: profile, HOME: work, XDG_CONFIG_HOME: path.join(work, '.config') }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
proc.stdout.on('data', (x) => { log += x; });
proc.stderr.on('data', (x) => { log += x; });

let browser = null;
const logs = [];
const requests = [];
try {
  for (let i = 0; i < 120 && !browser; i++) { await sleep(250); try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`); } catch { /* not yet */ } }
  if (!check(!!browser, 'Electron AlmostCAD started')) throw new Error(log.slice(-1500));
  const ctx = browser.contexts()[0];
  const watch = (p) => {
    p.on('console', (m) => { if (m.type() === 'error') logs.push(`[${p.url().slice(0, 40)}] ${m.text()}`); });
    p.on("pageerror", (e) => logs.push(`[pageerror ${p.url().slice(0, 40)}] ${e.stack || e.message}`));
    p.on('request', (r) => requests.push(r.url()));
  };
  ctx.pages().forEach(watch);
  ctx.on('page', watch);
  const pageOf = async (re, ms = 60000) => until(() => ctx.pages().find((x) => re.test(x.url())) || null, ms, 150);
  const hub = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  await until(async () => !(await hub.evaluate(() => window.jdhub.state())).loading, 90000);

  await hub.evaluate((f) => window.jdhub.open('takeoff', { file: f }), OUTL);
  const tk = await pageOf(/^app:\/\/jdcad\/jdtakeoff\/index\.html/, 30000);
  await tk.waitForFunction(() => window.jdtakeoff?.model && !document.querySelector('.jp-busy'), null, { timeout: 300000 }).catch(async (e) => { console.log('debug', await tk.evaluate(() => document.querySelector('.jp-busy')?.textContent + ' / ' + [...document.querySelectorAll('.jp-toast')].map((t) => t.textContent).join('; ')), logs.join(' || ').slice(0, 2000)); throw e; });
  const a = await tk.evaluate(() => {
    const app = window.jdtakeoff;
    const r = app.result;
    const sched = r.schedules.find((s) => s.kind === 'air_device');
    const dev = r.plans[0]?.devices.find((d) => d.letter === 'A');
    const sizes = (r.plans[0]?.stretches || []).filter((s) => s.size).map((s) => `${s.size.w}x${s.size.d}`);
    const tip = document.querySelector('.tk-sheet')?.title || '';
    return { numbers: r.sheets.map((s) => s.number), ocr: r.sheets.map((s) => s.ocr), flags: r.flags, schedA: sched?.rows.find((x) => x.tag === 'A')?.values?.max_cfm, dev: dev ? [dev.letter, dev.cfm] : null, sizes, tip };
  });
  check(JSON.stringify(a.numbers) === '["M-102","M-602"]', `the sheet index from OCR (${a.numbers})`);
  check(a.ocr.every((o) => o?.done && o.why === 'outlines' && o.words > 10), `each sheet read by OCR (${JSON.stringify(a.ocr)})`);
  check(a.flags.some((f) => /^OCR read the text of M-102, M-602/.test(f)), `the read says so (${a.flags.join(' | ')})`);
  check(a.schedA === 190, `the air device schedule's A: 190 cfm (${a.schedA})`);
  check(JSON.stringify(a.dev) === '["A",150]', `the plan's tag A with its 150 cfm (${a.dev})`);
  check(a.sizes.includes('14x10') && a.sizes.includes('10x8'), `the duct sizes, the one up the sheet too (${a.sizes})`);
  check(/read by OCR, \d+ words/.test(a.tip), `the sheet's row says it was read by OCR (${a.tip.split('\n').slice(-2).join(' / ')})`);

  await hub.evaluate((f) => window.jdhub.open('takeoff', { file: f }), SCAN);
  await tk.waitForFunction(() => window.jdtakeoff?.set?.name === 'Scanned Set.pdf' && window.jdtakeoff.model && !document.querySelector('.jp-busy'), null, { timeout: 300000 });
  const b = await tk.evaluate(() => ({ numbers: window.jdtakeoff.result.sheets.map((s) => s.number), why: window.jdtakeoff.result.sheets.map((s) => s.ocr?.why), schedA: window.jdtakeoff.result.schedules.find((s) => s.kind === 'air_device')?.rows.find((x) => x.tag === 'A')?.values?.max_cfm }));
  check(JSON.stringify(b.numbers) === '["M-102","M-602"]' && b.why.every((w) => w === 'scan'), `a scanned set: its sheet index from OCR (${JSON.stringify(b)})`);
  // (the schedule's rules are pixels: read from the picture pdf.js decoded - in the app a bitmap, read through a canvas)
  check(b.schedA === 190, `a scanned set: its air device schedule, the rules read from the picture (A: ${b.schedA} cfm)`);

  // (engine 1.20) the scanned set drawn turned on its pages, no /Rotate: OCR finds its way up, the sheet shows upright
  const opened = async (file, name) => {
    await hub.evaluate((f) => window.jdhub.open('takeoff', { file: f }), file);
    await tk.waitForFunction((nm) => window.jdtakeoff?.set?.name === nm && window.jdtakeoff.model && !document.querySelector('.jp-busy'), name, { timeout: 300000 });
  };
  await opened(TURNED, 'Turned Scan.pdf');
  await tk.waitForFunction(() => window.jdtakeoff.view?.pg && window.jdtakeoff.view.W > 0, null, { timeout: 30000 });
  const t = await tk.evaluate(() => {
    const app = window.jdtakeoff, r = app.result;
    return {
      sheets: r.sheets.map((s) => [s.number, s.turned || 0, s.frame.rotate]), flags: r.flags,
      schedA: r.schedules.find((s) => s.kind === 'air_device')?.rows.find((x) => x.tag === 'A')?.values?.max_cfm,
      rot: app.view.rot, W: app.view.W, H: app.view.H, tip: document.querySelector('.tk-sheet')?.title || '',
      hint: [...document.querySelectorAll('.jp-st-hint')].map((e) => e.textContent).join(' | '),
    };
  });
  check(JSON.stringify(t.sheets) === '[["M-102",90,90],["M-602",90,90]]', `a sheet drawn turned on its page: found by OCR and read the right way up (${JSON.stringify(t.sheets)})`);
  check(t.flags.includes('M-102, M-602 are drawn turned on the page (its text running up the page): read the right way up.'), `the read says so (${t.flags.join(' | ')})`);
  check(t.schedA === 190, `its schedule read upright (A: ${t.schedA} cfm)`);
  check(t.rot === 90 && t.W > t.H, `the sheet is shown the right way up (turned ${t.rot}, ${Math.round(t.W)} x ${Math.round(t.H)})`);
  check(/drawn turned on its page \(its text running up the page\): read the right way up/.test(t.tip) && /turned on its page: read upright/.test(t.hint) && !/drawn turned/.test(t.hint), `the sheet's row and the status bar say it (${t.tip.split('\n').slice(-1)} / ${t.hint})`);

  // (engine 1.20) the sample set with its title blocks' text layer broken (private-use characters): set aside, read by OCR
  await opened(BROKEN, 'Broken Layer Set.pdf');
  const k = await tk.evaluate(() => {
    const r = window.jdtakeoff.result;
    return { sheets: r.sheets.map((s) => [s.number, s.title]), why: r.sheets.map((s) => s.ocr?.why), flags: r.flags, scheds: r.schedules.length, devs: r.plans[0]?.devices.length, tip: document.querySelector('.tk-sheet')?.title || '' };
  });
  check(JSON.stringify(k.sheets.map((s) => s[0])) === '["M-001","M-101","M-601"]' && k.sheets[1][1] === 'HVAC - FLOOR PLAN', `a broken text layer: the title blocks read by OCR in its places (${JSON.stringify(k.sheets)})`);
  check(k.why.every((w) => w === 'broken') && k.flags.some((f) => /^M-101: its text layer does not match the letters drawn \(characters that do not belong in text\): set aside, its places read by OCR/.test(f)), `the read says so (${k.flags.join(' | ')})`);
  check(k.scheds === 3 && k.devs === 5, `the rest of the set read as before (${k.scheds} schedules, ${k.devs} devices)`);
  check(/its text layer does not match the letters drawn: read by OCR/.test(k.tip), `the sheet's row says it (${k.tip.split('\n').slice(-1)})`);

  // (engine 1.20) a scanned schedule with tight cells: every cell read right, no rule read as a letter
  await opened(TIGHT, 'Tight Schedule.pdf');
  const g = await tk.evaluate(() => window.jdtakeoff.result.schedules.find((s) => s.kind === 'air_device')?.rows.map((x) => Object.values(x.cells).join(' ')));
  const want = BAD.TIGHT_ROWS.slice(1).map((row) => row.join(' '));
  check(JSON.stringify(g) === JSON.stringify(want), `a schedule with tight cells read cell by cell (${JSON.stringify(g)})`);

  const outside = requests.filter((u) => !/^(app|data|blob|devtools|chrome-extension):/.test(u));
  check(outside.length === 0, `nothing fetched from outside (${outside.slice(0, 3)})`);
  const pageErrors = logs.filter((l) => !/favicon/.test(l));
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
