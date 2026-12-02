// The hub's main-process rules from the 0.112 code review: AlmostCAM is started with AlmostCAD's own Python setting (never
// a program a page names), and a page's prompt() always gets an answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const jd = require('../electron/jductcam.cjs');
const hub = require('../electron/hub.cjs');
const MAIN = fs.readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8');
const PRELOAD = fs.readFileSync(new URL('../electron/preload.cjs', import.meta.url), 'utf8');

test('pythonOf: the saved setting or the default, and only a Python program', () => {
  assert.deepEqual(jd.pythonOf('', 'win32'), { python: 'python' });
  assert.deepEqual(jd.pythonOf(undefined, 'linux'), { python: 'python3' });
  for (const ok of ['python', 'python3', 'pythonw.exe', 'py', 'python3.12', 'C:\\Python312\\python.exe', '/usr/bin/python3', 'C:\\Users\\me\\AppData\\Local\\Programs\\Python\\Python312\\pythonw.exe']) {
    assert.deepEqual(jd.pythonOf(ok, 'win32'), { python: ok }, ok);
  }
  for (const bad of ['C:\\Windows\\System32\\cmd.exe', 'powershell', 'C:\\x\\python.bat', 'calc.exe', '/bin/sh', 'python.exe.lnk', 'notpython.exe']) {
    assert.match(jd.pythonOf(bad, 'win32').error || '', /must name the Python program/, bad);
  }
});

test('launchFolder: a saved folder that holds ductcam_ui.py, else the one found', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jd-home-'));
  const saved = fs.mkdtempSync(path.join(os.tmpdir(), 'jd-saved-'));
  assert.equal(jd.launchFolder([saved, ''], home), null, 'a folder without ductcam_ui.py is not one');
  fs.writeFileSync(path.join(saved, 'ductcam_ui.py'), '');
  assert.equal(jd.launchFolder(['', saved], home), saved);
  const found = path.join(home, 'Desktop', 'DuctCAM');
  fs.mkdirSync(found, { recursive: true });
  fs.writeFileSync(path.join(found, 'ductcam_ui.py'), '');
  assert.equal(jd.launchFolder([], home), found);
});

test('jductcam:launch takes only the port from the page; the hub reads the Python through pythonOf', () => {
  const h = MAIN.slice(MAIN.indexOf("handle('jductcam:launch'"), MAIN.indexOf("handle('jductcam:launch'") + 900);
  assert.match(h, /const \{ port \} = obj\(o\)/);
  assert.doesNotMatch(h, /\bpython\b[^:]*=\s*obj|folder, port, python \} = obj/);
  // (c132) the handler goes through camStartPlan (the engine Preferences picks), which reads the Python through pythonOf
  assert.match(h, /camStartPlan\(cadPrefs, \{ carriedClassic: false, cadFirst: true \}\)/);
  const plan = MAIN.slice(MAIN.indexOf('function camStartPlan('), MAIN.indexOf('function startJductcam('));
  assert.match(plan, /pythonOf\(cadPrefs\.jductcamPython\)/);
  assert.match(PRELOAD, /jductcamLaunch: \(args\) => invoke\('jductcam:launch', \{ port:/);
  assert.match(MAIN, /jductcam\.pythonOf\(cadPrefs\.jductcamPython\)/, 'the tab start too');
});

test('answerPrompt: the answer, null for a non-string, and null (never a hang) when the dialog fails', async () => {
  const tick = () => new Promise((r) => setImmediate(r));
  const e1 = {};
  hub.answerPrompt(e1, async () => 'yes');
  await tick();
  assert.equal(e1.returnValue, 'yes');
  const e2 = {};
  hub.answerPrompt(e2, async () => 42);
  await tick();
  assert.equal(e2.returnValue, null);
  const e3 = {};
  const errs = [];
  hub.answerPrompt(e3, async () => { throw new Error('window gone'); }, (err) => errs.push(err.message));
  await tick();
  assert.ok('returnValue' in e3 && e3.returnValue === null);
  assert.deepEqual(errs, ['window gone']);
  const e4 = {};
  hub.answerPrompt(e4, () => { throw new Error('sync'); });
  assert.equal(e4.returnValue, null);
  assert.match(MAIN, /ipcMain\.on\('jductcam:prompt'[\s\S]{0,400}hub\.answerPrompt\(e,/);
});

test('AI control turned off while a call is still being answered stops at once (the call is cut, not waited for)', async () => {
  const auto = require('../electron/automation.cjs');
  const http = require('node:http');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jd-auto-')), 'automation.json');
  let started;
  const going = new Promise((r) => { started = r; });
  const srv = auto.createAutomationServer({ file, call: () => { started(); return new Promise(() => {}); } }); // never answers
  const st = await srv.start();
  const { token } = JSON.parse(fs.readFileSync(file, 'utf8'));
  const req = http.request({ host: '127.0.0.1', port: st.port, path: '/call', method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } });
  const cut = new Promise((r) => { req.on('error', () => r('cut')); req.on('response', () => r('answered')); });
  req.end(JSON.stringify({ method: 'build', params: {} }));
  await going;
  const t0 = Date.now();
  const s = await srv.stop();
  assert.ok(Date.now() - t0 < 2000, `stop took ${Date.now() - t0} ms`);
  assert.equal(s.enabled, false);
  assert.equal(await cut, 'cut');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).enabled, false);
});

test('the settings size caps count bytes (a UTF-8 file), never UTF-16 units', () => {
  const VEC = fs.readFileSync(new URL('../electron/jdvector.cjs', import.meta.url), 'utf8');
  assert.match(MAIN, /Buffer\.byteLength\(json, 'utf8'\) > MAX_PREFS_BYTES/);
  assert.doesNotMatch(MAIN, /json\.length > MAX_PREFS_BYTES/);
  assert.match(VEC, /Buffer\.byteLength\(JSON\.stringify\(prefs\), 'utf8'\) > MAX_PREFS_BYTES/);
  // why: three bytes a letter for most non-Latin text (a part named in it), four for an emoji
  const s = JSON.stringify({ name: '度'.repeat(1000) });
  assert.ok(Buffer.byteLength(s, 'utf8') > 2.9 * s.length);
});

test('every hub page runs under the Content Security Policy: sent with each .html, no inline script in any page', () => {
  const csp = hub.PAGE_CSP;
  for (const d of ["default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "object-src 'none'", "base-uri 'none'", "form-action 'none'"]) assert.ok(csp.includes(d), d);
  assert.ok(!/'unsafe-eval'|'unsafe-inline'[^;]*script|script-src[^;]*'unsafe-inline'|https?:|\*/.test(csp), 'no eval, no inline script, nothing from elsewhere');
  assert.match(MAIN, /text\/html'\)\) headers\['Content-Security-Policy'\] = hub\.cspFor\(new URL\(request\.url\)\.pathname\)/);
  // AlmostCAD's own page alone also allows eval (its sketch solver's glue builds functions); every other page never
  assert.match(hub.cspFor('/index.html'), /script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval';/);
  for (const p of ['/hub.html', '/jdpdf/index.html', '/jdvector/index.html', '/jdtakeoff/index.html', '/help/index.html', '/palette.html', '/splash.html', '/prompt.html']) assert.equal(hub.cspFor(p), csp, p);
  const root = new URL('..', import.meta.url);
  for (const f of ['src/index.html', 'src/hub/hub.html', 'src/hub/splash.html', 'src/hub/prompt.html', 'src/hub/palette.html', 'src/help/ui/index.html', 'src/jdtakeoff/ui/index.html']) {
    const html = fs.readFileSync(new URL(f, root), 'utf8');
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), `${f}: an inline <script>`);
    assert.ok(!/\son[a-z]+\s*=\s*["']/i.test(html), `${f}: an inline event handler`);
  }
  const build = fs.readFileSync(new URL('build.mjs', root), 'utf8');
  for (const f of ['splash.js', 'prompt.js']) assert.ok(build.includes(`['src/hub/${f}', '${f}']`), `build.mjs copies ${f}`);
});
