// What a crash left, offered back by the new AlmostPDF preview, through real Electron (throw-away profile, the made-up sample set):
//   a recovery copy in AlmostPDF's recovery folder whose writer is gone is offered when the preview starts (RECOVER UNSAVED WORK
//   over the program); Open Recovered opens it in the program, unsaved (the hub's close question names it; Cancel keeps it); Don't
//   Save takes the copy away. A copy another running program keeps is left alone.
//   needs the new AlmostPDF's web build in dist/:  APDF_WEB_DIR=<its dist/web> node build.mjs   then
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-preview-recovery.mjs        (without it the suite says SKIP)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP_DIR = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const DEAD_PID = 2 ** 22 - 3; // no process has it
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 200) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };

if (!process.env.JDCAD_APP_PATH && !fs.existsSync(path.join(ROOT, 'dist', 'almostpdf-rs', 'host.html'))) {
  console.log('SKIP the new AlmostPDF is not in dist/ (APDF_WEB_DIR=<its web build> node build.mjs)');
  process.exit(0);
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-prevrec-'));
const profile = path.join(work, 'profile');
fs.mkdirSync(profile);
const MSG = path.join(work, 'message-pick.txt');
const ASKED = `${MSG}.asked`;
fs.writeFileSync(MSG, '2');
fs.writeFileSync(path.join(profile, 'hub.json'), JSON.stringify({ showHome: true, pdfEngine: 'preview', enginesChosen: true }));
const asked = () => { try { return fs.readFileSync(ASKED, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
// what a crash left: a PDF never saved (its writer gone), and one another running program keeps (this test's own pid)
const rec = path.join(profile, 'xdg', 'JD PDF', 'recovery');
fs.mkdirSync(rec, { recursive: true });
const bytes = fs.readFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.pdf'));
fs.writeFileSync(path.join(rec, 'pdf-crash-1.pdf'), bytes);
fs.writeFileSync(path.join(rec, 'pdf-crash-1.meta.json'), JSON.stringify({ name: 'Markups.pdf', path: '', time: Date.now() - 30000, pid: DEAD_PID }));
fs.writeFileSync(path.join(rec, 'pdf-live-1.pdf'), bytes);
fs.writeFileSync(path.join(rec, 'pdf-live-1.meta.json'), JSON.stringify({ name: 'Open elsewhere.pdf', path: '', time: Date.now(), pid: process.pid }));

const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP_DIR], {
  env: { ...process.env, JDCAD_USER_DATA: profile, JDCAD_MESSAGE_PICK_FILE: MSG, JDCAD_DOCUMENTS_DIR: path.join(profile, 'Documents'), HOME: work, XDG_CONFIG_HOME: path.join(profile, 'xdg') },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
proc.stdout.on('data', (x) => { log += x; });
proc.stderr.on('data', (x) => { log += x; });

let browser = null;
try {
  for (let i = 0; i < 120 && !browser; i++) { await sleep(250); try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`); } catch { /* not yet */ } }
  if (!check(!!browser, 'Electron AlmostCAD started')) throw new Error(log.slice(-1500));
  const ctx = browser.contexts()[0];
  const pageOf = async (re, ms = 60000) => until(() => ctx.pages().find((x) => re.test(x.url()) && !x.isClosed()) || null, ms);
  const hub = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  const state = () => hub.evaluate(() => window.jdhub.state());
  await until(async () => !(await state()).loading, 90000);
  const prog = async () => (await state()).programs.find((p) => p.id === 'jdpdf');
  await hub.evaluate(() => window.jdhub.open('jdpdf'));
  const host = await pageOf(/^app:\/\/jdcad\/almostpdf-rs\/host\.html/, 60000);
  await until(async () => (await prog())?.state === 'running', 90000);
  const fr = await until(() => host.frames().find((f) => /almostpdf-rs\/index\.html/.test(f.url())), 20000);
  const docs = () => fr.evaluate(async () => {
    const w = document.getElementById('pdfcraft');
    const t = setInterval(() => w.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', bubbles: true })), 100);
    try { return (await window.pdfcraft.docInspect({})).documents || []; } catch { return []; } finally { clearInterval(t); }
  });

  const rows = await until(() => host.evaluate(() => [...document.querySelectorAll('.jp-rec-row .jp-rec-name')].map((e) => e.textContent)), 30000);
  check(!!rows && rows.length === 1 && rows[0] === 'Markups.pdf', `RECOVER UNSAVED WORK offers the copy a crash left, not the one another program keeps (${JSON.stringify(rows)})`);
  check(fs.existsSync(path.join(rec, 'pdf-live-1.pdf')), 'the copy another program keeps is left alone');
  await host.evaluate(() => document.querySelector('.jp-rec-row .jp-btn.primary').click());
  const opened = await until(async () => (await docs()).find((d) => d.name === 'Markups.pdf'), 30000, 500);
  check(!!opened, `Open Recovered opens the copy in the new AlmostPDF (${JSON.stringify(opened)})`);
  check(!(await host.evaluate(() => !!document.querySelector('.jp-rec-row'))), 'the dialog closes with its last row');
  // unsaved, although the program took it for unchanged: the close question names it
  fs.writeFileSync(MSG, '2'); // Cancel
  await hub.evaluate(() => window.jdhub.close('jdpdf'));
  await until(() => asked().length > 0, 20000);
  await sleep(500);
  check(asked().join('|') === 'Save changes to Markups.pdf?' && (await state()).tabs.includes('jdpdf'), `the recovered work is unsaved: the close question names it; Cancel keeps it (${asked()})`);
  check(fs.existsSync(path.join(rec, 'pdf-crash-1.pdf')), 'its copy stays while it is not saved');
  fs.rmSync(ASKED, { force: true });
  fs.writeFileSync(MSG, '1'); // Don't Save
  await hub.evaluate(() => window.jdhub.close('jdpdf'));
  check(!!(await until(async () => !(await state()).tabs.includes('jdpdf'), 30000)), 'Don\'t Save closes the tab');
  check(!!(await until(() => !fs.existsSync(path.join(rec, 'pdf-crash-1.pdf')), 15000)), 'and takes the recovered copy away');
} catch (err) {
  failed++;
  console.log(`FAIL ${err.stack || err}`);
} finally {
  try { await browser?.close(); } catch { /* gone */ }
  proc.kill('SIGKILL');
  fs.rmSync(work, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
