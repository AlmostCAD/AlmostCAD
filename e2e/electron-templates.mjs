// Your own templates (0.35.0) through real Electron (throw-away profile and Documents folder): one library for the
// suite - a drawing template saved from AlmostCAD, a page template from AlmostPDF and an export layout from
// AlmostTakeoff land as files in Documents\AlmostCAD\Templates\<kind>, each program lists only its own kind, a name
// taken is refused, rename moves the file, delete takes it out (Recycle Bin, else a Deleted folder), and a file
// path from a page is refused.
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-templates.mjs       (needs `node build.mjs` first)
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
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-tpl-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-tpl-work-'));
const docs = path.join(work, 'Documents');
fs.mkdirSync(docs);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 150) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark' }));
fs.writeFileSync(path.join(profile, 'hub.json'), JSON.stringify({ showHome: true }));

const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, APP], { env: { ...process.env, JDCAD_USER_DATA: profile, JDCAD_DOCUMENTS_DIR: docs, HOME: work, XDG_CONFIG_HOME: path.join(work, '.config') }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
proc.stdout.on('data', (x) => { log += x; });
proc.stderr.on('data', (x) => { log += x; });
let browser = null;
const tpl = (kind, name, data) => ({ format: 'almost-template', version: 1, kind, name, description: 'test', created: '2026-10-23T00:00:00.000Z', modified: '2026-10-23T00:00:00.000Z', program: 'test', preview: '', data });
const T = path.join(docs, 'AlmostCAD', 'Templates');
try {
  for (let i = 0; i < 120 && !browser; i++) { await sleep(250); try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`); } catch { /* not yet */ } }
  if (!check(!!browser, 'Electron AlmostCAD started')) throw new Error(log.slice(-1500));
  const ctx = browser.contexts()[0];
  const pageOf = async (re, ms = 60000) => until(() => ctx.pages().find((x) => re.test(x.url())) || null, ms);
  const hub = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  const cad = await pageOf(/^app:\/\/jdcad\/index\.html/);
  await until(async () => !(await hub.evaluate(() => window.jdhub.state())).loading, 90000);
  await cad.waitForFunction(() => window.jdcadHost && window.jdcad?.doc, null, { timeout: 60000 });

  // ── AlmostCAD: a drawing template ──
  const r1 = await cad.evaluate((t) => window.jdcadHost.templatesSave(t), tpl('drawing', 'Shop Sheet', { size: 'B' }));
  check(r1.file === 'Shop Sheet.actemplate' && fs.existsSync(path.join(T, 'Drawings', 'Shop Sheet.actemplate')), `saved as a file in Templates\\Drawings (${JSON.stringify(r1)})`);
  const again = await cad.evaluate((t) => window.jdcadHost.templatesSave(t), tpl('drawing', 'Shop Sheet', { size: 'D' }));
  check(again.exists === true, 'a name taken is refused (the program asks before replacing)');
  const ren = await cad.evaluate(async (t) => window.jdcadHost.templatesSave({ ...t, name: 'Shop Sheet D' }, { file: 'Shop Sheet.actemplate' }), tpl('drawing', 'Shop Sheet', { size: 'D' }));
  check(ren.file === 'Shop Sheet D.actemplate' && !fs.existsSync(path.join(T, 'Drawings', 'Shop Sheet.actemplate')), 'rename moves the file');
  const rd = await cad.evaluate(() => window.jdcadHost.templatesRead('drawing', 'Shop Sheet D.actemplate'));
  check(rd.data.size === 'D', 'read back');
  const bad = await cad.evaluate(() => window.jdcadHost.templatesRead('drawing', '../../../evil.actemplate').then(() => 'read', (e) => String(e.message || e)));
  check(/not a template file/.test(bad), `a path from a page is refused (${bad.slice(0, 80)})`);

  // ── AlmostPDF and AlmostTakeoff: their own kinds, the same library ──
  await hub.evaluate(() => window.jdhub.open('jdpdf'));
  const pdf = await pageOf(/^app:\/\/jdcad\/jdpdf\/index\.html/);
  await pdf.waitForFunction(() => window.jdpdfHost?.templatesSave, null, { timeout: 60000 });
  const r2 = await pdf.evaluate((t) => window.jdpdfHost.templatesSave(t), tpl('pdf', 'Transmittal', { pdf: 'AA==' }));
  check(fs.existsSync(path.join(T, 'PDF Pages', r2.file)), 'AlmostPDF: Templates\\PDF Pages');
  await hub.evaluate(() => window.jdhub.open('takeoff'));
  const tk = await pageOf(/^app:\/\/jdcad\/jdtakeoff\/index\.html/);
  await tk.waitForFunction(() => window.jdtakeoffHost?.templatesSave, null, { timeout: 60000 });
  const r3 = await tk.evaluate((t) => window.jdtakeoffHost.templatesSave(t), tpl('takeoff', 'Estimate', { layout: { sections: [] } }));
  check(fs.existsSync(path.join(T, 'Takeoff Exports', r3.file)), 'AlmostTakeoff: Templates\\Takeoff Exports');
  const lists = await Promise.all([
    cad.evaluate(() => window.jdcadHost.templatesList('drawing')),
    pdf.evaluate(() => window.jdpdfHost.templatesList('pdf')),
    tk.evaluate(() => window.jdtakeoffHost.templatesList('takeoff')),
  ]);
  check(lists.map((l) => l.items.map((i) => i.name).join()).join(' | ') === 'Shop Sheet D | Transmittal | Estimate', `each lists its own kind (${lists.map((l) => l.items.map((i) => i.name))})`);
  const wrong = await cad.evaluate(() => window.jdcadHost.templatesRead('drawing', 'Transmittal.actemplate').then(() => 'read', (e) => String(e.message || e)));
  check(wrong !== 'read', 'a PDF template is not read as a drawing template');

  // ── delete: never gone for good ──
  const del = await cad.evaluate(() => window.jdcadHost.templatesDelete('drawing', 'Shop Sheet D.actemplate'));
  const where = fs.existsSync(path.join(T, 'Drawings', 'Deleted', 'Shop Sheet D.actemplate')) ? 'Deleted folder' : del.trashed ? 'Recycle Bin' : 'gone';
  check(!fs.existsSync(path.join(T, 'Drawings', 'Shop Sheet D.actemplate')) && where !== 'gone', `delete takes it out of the list (to the ${where})`);
} catch (e) {
  console.log('FAIL exception', e);
  failed++;
} finally {
  try { await browser?.close(); } catch { /* */ }
  proc.kill();
  if (failed) { console.log(`FAILED CHECKS: ${failed}`); process.exitCode = 1; }
}
