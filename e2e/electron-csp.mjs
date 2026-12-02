// The hub's pages under their Content Security Policy, through real Electron (throw-away profile, made-up files; 0.112):
//   1. every page the hub shows - Home, AlmostCAD, AlmostPDF, AlmostVector, AlmostTakeoff, Help, the Ctrl+K palette - is
//      served with the policy and runs under it: eval refused (AlmostCAD's page alone allows it: its sketch solver's glue),
//      a markup's injected onerror never runs, the page works
//   2. AlmostPDF's tab opens a scanned PDF handed over by the hub and runs Recognize Text (OCR) under the policy: the
//      Tesseract worker, its WebAssembly and English data load from the program's own files and the words are found
//   3. the AlmostPDF tab reads only files it was given: a file:read of another file is refused, a dropped one's grant
//      comes only through the preload
//   4. no "Refused to ..." Content Security Policy message and no page error anywhere in the run
//   xvfb-run -a -s "-screen 0 1600x900x24" node e2e/electron-csp.mjs       (needs `node build.mjs` first)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = process.env.JDCAD_APP_PATH ? path.resolve(process.env.JDCAD_APP_PATH) : ROOT;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const CDP = 9400 + Math.floor(Math.random() * 400);
const FLAGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-csp-profile-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-csp-work-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failed++; return !!cond; };
const until = async (fn, ms = 30000, step = 200) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(step)) { const v = await fn(); if (v) return v; } return null; };

const SCAN = path.join(work, 'Scanned Sheet.pdf');
fs.copyFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/ocr-scan-set.pdf'), SCAN);
const OTHER = path.join(work, 'elsewhere', 'Not Given.pdf');
fs.mkdirSync(path.dirname(OTHER));
fs.copyFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.pdf'), OTHER);
// a spec in another folder that a sheet links to, and a link's script beside it
const LINKED = path.join(work, 'specs', 'Spec Linked.pdf');
fs.mkdirSync(path.dirname(LINKED));
fs.copyFileSync(path.join(ROOT, 'test/fixtures/jdtakeoff/sample-set.pdf'), LINKED);
const LINKBAT = path.join(work, 'specs', 'run.bat');
fs.writeFileSync(LINKBAT, 'echo x');
fs.copyFileSync(LINKED, path.join(work, 'specs', 'Other.pdf'));
fs.writeFileSync(path.join(profile, 'prefs.json'), JSON.stringify({ theme: 'dark' }));
fs.writeFileSync(path.join(profile, 'hub.json'), JSON.stringify({ showHome: true }));

// no network for the pages: anything fetched from outside fails
const proc = spawn(ELECTRON, [...FLAGS, `--remote-debugging-port=${CDP}`, '--proxy-server=http://127.0.0.1:9', APP], { env: { ...process.env, JDCAD_USER_DATA: profile, HOME: work, XDG_CONFIG_HOME: path.join(work, '.config'), JDCAD_DOCUMENTS_DIR: path.join(work, 'Documents') }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
proc.stdout.on('data', (x) => { log += x; });
proc.stderr.on('data', (x) => { log += x; });

let browser = null;
const errors = [];
const cspMessages = [];
const headers = new Map();
try {
  for (let i = 0; i < 120 && !browser; i++) { await sleep(250); try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`); } catch { /* not yet */ } }
  if (!check(!!browser, 'Electron AlmostCAD started')) throw new Error(log.slice(-1500));
  const ctx = browser.contexts()[0];
  const watch = (p) => {
    p.on('console', (m) => {
      const t = m.text();
      if (/Content Security Policy|Refused to (load|execute|evaluate|apply|connect|create|frame)/i.test(t)) cspMessages.push(`[${p.url().slice(0, 50)}] ${t}`);
      else if (m.type() === 'error' && !/favicon|Electron Security Warning/.test(t)) errors.push(`[${p.url().slice(0, 50)}] ${t}`);
    });
    p.on('pageerror', (e) => errors.push(`[pageerror ${p.url().slice(0, 50)}] ${e.stack || e.message}`));
  };
  ctx.pages().forEach(watch);
  ctx.on('page', watch);
  const pageOf = async (re, ms = 60000) => until(() => ctx.pages().find((x) => re.test(x.url())) || null, ms, 150);
  const hub = await pageOf(/^app:\/\/jdcad\/hub\.html/);
  await until(async () => !(await hub.evaluate(() => window.jdhub.state())).loading, 90000);

  /** The policy holds in a page: eval refused, an injected inline handler never runs, its own script still answers. */
  const holds = async (p, name, { evalOk = false } = {}) => {
    const r = await p.evaluate(async () => {
      // (from a task of the page's own: DevTools' evaluate itself may eval whatever the policy says)
      const evalWord = await new Promise((res) => setTimeout(() => { try { (0, eval)('1'); res('ran'); } catch (e) { res(e.name); } }, 0));
      let violations = 0;
      document.addEventListener('securitypolicyviolation', () => { violations++; });
      const box = document.createElement('div');
      box.innerHTML = '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" onload="window.__inline_ran = 1" onerror="window.__inline_ran = 1">';
      document.body.append(box);
      await new Promise((res) => setTimeout(res, 400));
      box.remove();
      // the policy the page was served with (the app:// handler's header)
      const header = await fetch(location.href.replace(/[?#].*$/, '')).then((x) => x.headers.get('content-security-policy') || '', () => '');
      return { evalWord, inline: !!window.__inline_ran, violations, header };
    });
    headers.set(p.url().replace(/[?#].*$/, ''), r.header);
    check(r.evalWord === (evalOk ? 'ran' : 'EvalError') && !r.inline && r.violations >= 1, `${name}: runs under the policy (eval ${r.evalWord}, an injected onload/onerror ${r.inline ? 'RAN' : 'never runs'}, ${r.violations} violation reported)`);
    // the expected violations above are this check's own: they leave the console list
    await sleep(200);
    for (let i = cspMessages.length - 1; i >= 0; i--) if (/evaluate|inline event handler|'unsafe-eval'|unsafe-inline/i.test(cspMessages[i]) && cspMessages[i].includes(p.url().slice(0, 50))) cspMessages.splice(i, 1);
    return r;
  };

  // 1. Home and AlmostCAD
  await holds(hub, 'Home');
  await hub.evaluate(() => window.jdhub.open('jdcad'));
  const cad = await pageOf(/^app:\/\/jdcad\/index\.html/, 90000);
  await cad.waitForFunction(() => window.jdcad && typeof window.jdcad.runCommand === 'function', null, { timeout: 90000 });
  await holds(cad, 'AlmostCAD (its sketch solver\'s glue may eval)', { evalOk: true });
  // AlmostCAD still builds (its geometry engine's worker and WebAssembly under the page's policy)
  const built = await cad.evaluate(async () => {
    const a = window.jdcad.automation;
    const s = await a.call('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: 'origin', size: [4, 2] }] });
    if (!s.ok) return s;
    return a.call('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1/2 in' } });
  });
  check(built?.ok === true, `AlmostCAD sketches and extrudes (its geometry engine's worker and WebAssembly) under the policy (${built?.ok ? 'ok' : JSON.stringify(built).slice(0, 200)})`);

  // 2. AlmostPDF: a scanned sheet handed over by the hub, then Recognize Text
  await hub.evaluate((f) => window.jdhub.open('jdpdf', { file: f }), SCAN);
  const pdf = await pageOf(/^app:\/\/jdcad\/jdpdf\/index\.html/, 60000);
  await pdf.waitForFunction(() => window.jdpdf?.workspace?.doc?.name === 'Scanned Sheet.pdf' && window.jdpdf.workspace.doc.pages.length > 0, null, { timeout: 90000 })
    .catch(async (e) => { console.log('debug', await pdf.evaluate(() => JSON.stringify({ docs: (window.jdpdf?.workspace?.docs || []).map((d) => [d.name, d.pages?.length]), doc: window.jdpdf?.workspace?.doc?.name, toasts: [...document.querySelectorAll('.jp-toast, .jp-dlg')].map((x) => x.textContent) }))); throw e; });
  await holds(pdf, 'AlmostPDF');
  await pdf.evaluate(() => { window.jdpdf.workspace.run('ocr'); });
  await pdf.waitForSelector('.jp-dlg .jp-dlg-btns .jp-btn.primary', { timeout: 15000 });
  // the first page only (a scan of a sheet): quicker on this machine
  await pdf.evaluate(() => { const i = document.querySelector('.jp-dlg .jp-input'); i.value = '1'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await pdf.evaluate(() => document.querySelector('.jp-dlg .jp-dlg-btns .jp-btn.primary').click());
  const toastText = await until(async () => pdf.evaluate(() => [...document.querySelectorAll('.jp-toast')].map((t) => t.textContent).find((t) => /Recognized text on|No words were found|could not/.test(t)) || (document.querySelector('.jp-dlg')?.textContent.match(/could not (start|be read)[^]*/)?.[0]) || null), 300000, 500);
  check(/Recognized text on 1 page \((\d+) words/.test(toastText || '') && Number(/\((\d+) words/.exec(toastText)[1]) > 10, `Recognize Text reads the scan under the policy (${toastText})`);
  // (the reader's worker, WebAssembly and English data are the program's own files: the pages have no network in this run)

  // 3. the page reads only files it was given
  const refused = await pdf.evaluate(async (p) => { try { await window.jdpdfHost.readFile(p); return 'read'; } catch (e) { return e.message; } }, OTHER);
  check(/only files you opened, picked or dropped/.test(refused), `a file the person never opened is refused (${refused})`);
  const given = await pdf.evaluate(async (p) => { try { return (await window.jdpdfHost.readFile(p)).name; } catch (e) { return e.message; } }, SCAN);
  check(given === 'Scanned Sheet.pdf', `the file the hub handed over reads (${given})`);
  const fake = await pdf.evaluate(async (p) => { const r = window.jdpdfHost.pathForFile(new File(['x'], 'Not Given.pdf')); try { await window.jdpdfHost.readFile(p); return `${r} / read`; } catch (e) { return `${r} / refused`; } }, OTHER);
  check(fake === 'null / refused', `a File made by the page has no path and grants nothing (${fake})`);
  const bat = await pdf.evaluate(async (dir) => { try { await window.jdpdfHost.writeFile({ path: `${dir}/run.bat`, data: new TextEncoder().encode('x') }); return 'written'; } catch (e) { return e.message; } }, path.dirname(SCAN));
  check(/does not write this kind of file/.test(bat) && !fs.existsSync(path.join(path.dirname(SCAN), 'run.bat')), `a script is never written, even beside an opened file (${bat})`);

  // 3b. a link the person clicks: a PDF in another folder opens (one real click on the link question's Open); a link to a
  //     .bat opens nothing; with no click the same PDF stays refused
  const docNames = () => pdf.evaluate(() => window.jdpdf.workspace.docs.map((d) => d.name));
  const noClick = await pdf.evaluate(async (p) => { try { await window.jdpdfHost.readFile(p); return 'read'; } catch (e) { return e.message; } }, LINKED);
  check(/only files you opened/.test(noClick), `a linked PDF is not read without the person's click (${noClick})`);
  await pdf.evaluate((u) => { window.jdpdf.workspace.followLink({ target: { url: u } }); }, pathToFileURL(LINKED).href);
  await pdf.waitForSelector('.jp-dlg .jp-dlg-btns .jp-btn.primary', { timeout: 15000 });
  const asked = await pdf.evaluate(() => document.querySelector('.jp-dlg').textContent);
  await pdf.click('.jp-dlg .jp-dlg-btns .jp-btn.primary'); // the person's own click (input the OS sends)
  const opened = await until(async () => (await docNames()).includes('Spec Linked.pdf'), 30000);
  check(/Spec Linked\.pdf/.test(asked) && !!opened, `a link to a PDF in another folder opens on the person's click (${(await docNames()).join(', ')})`);
  const before = (await docNames()).length;
  await pdf.evaluate((u) => { window.jdpdf.workspace.followLink({ target: { url: u } }); }, pathToFileURL(LINKBAT).href);
  await pdf.waitForSelector('.jp-dlg', { timeout: 15000 });
  const said = await pdf.evaluate(() => document.querySelector('.jp-dlg').textContent);
  await pdf.click('.jp-dlg .jp-dlg-btns .jp-btn.primary');
  await sleep(1500);
  check(/can be a program/.test(said) && (await docNames()).length === before, `a link to a .bat does nothing (${said.slice(0, 90)}…)`);
  await sleep(3500); // past the moment of the click: a read now has no click of its own
  const after = await pdf.evaluate(async (p) => { try { await window.jdpdfHost.readFile(p); return 'read'; } catch (e) { return e.message; } }, path.join(path.dirname(LINKED), 'Other.pdf'));
  check(/only files you opened/.test(after), `a click opens one file at its moment: another PDF beside it without a click of its own is refused (${after.slice(0, 80)})`);

  // 4. AlmostVector, AlmostTakeoff, Help and the palette
  for (const [id, re, name, ready] of [
    ['jdvector', /^app:\/\/jdcad\/jdvector\/index\.html/, 'AlmostVector', () => !!document.querySelector('canvas, svg')],
    ['takeoff', /^app:\/\/jdcad\/jdtakeoff\/index\.html/, 'AlmostTakeoff', () => !!window.jdtakeoff],
  ]) {
    await hub.evaluate((i) => window.jdhub.open(i), id);
    const p = await pageOf(re, 60000);
    await p.waitForFunction(ready, null, { timeout: 60000 });
    await holds(p, name);
  }
  await hub.evaluate(() => window.jdhub.help({ mode: 'tab' }));
  const help = await pageOf(/^app:\/\/jdcad\/help\/index\.html/, 60000);
  await help.waitForFunction(() => document.body.textContent.length > 50, null, { timeout: 60000 });
  await holds(help, 'Help');
  await hub.evaluate(() => window.jdhub.palette());
  const pal = await pageOf(/^app:\/\/jdcad\/palette\.html/, 30000);
  await pal.waitForFunction(() => !!document.querySelector('input'), null, { timeout: 30000 });
  await holds(pal, 'the Ctrl+K palette');

  const served = [...headers.entries()].filter(([u]) => /^app:/.test(u));
  check(served.length >= 6 && served.every(([, v]) => /script-src 'self' 'wasm-unsafe-eval'/.test(v) && /object-src 'none'/.test(v)), `every page came with the policy (${served.map(([u, v]) => `${u.replace('app://jdcad/', '')}${v ? '' : ' NONE'}`).join(', ')})`);
  check(cspMessages.length === 0, `no page was refused anything it needs (${cspMessages.slice(0, 4).join(' | ')})`);
  check(errors.length === 0, `no page errors (${errors.slice(0, 4).join(' | ')})`);
} catch (err) {
  check(false, `driver: ${err.stack || err}`);
  console.log('policy messages:', cspMessages.slice(0, 8).join('\n  '));
  console.log('errors:', errors.slice(0, 8).join('\n  '));
  console.log(log.slice(-3000));
} finally {
  await browser?.close().catch(() => {});
  proc.kill('SIGKILL');
  await sleep(500);
  for (const d of [profile, work]) fs.rmSync(d, { recursive: true, force: true });
}
console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
