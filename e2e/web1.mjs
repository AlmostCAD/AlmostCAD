// The web version (0.31: a downloadable suite and a web version minus AlmostCAM), built here from dist/
// (tools/build-web.mjs) and served as a plain site:
//   - Home: AlmostCAD, AlmostTakeoff, AlmostPDF - no AlmostCAM; the version says web; no Check for Updates
//   - AlmostCAD in its tab: no AlmostCAM anywhere (the DUCT tab's group, its commands, Preferences' Duct page, the Duct
//     Fittings window's buttons, TAKEOFF's Send to AlmostCAM), no Updates / AI Control, no Check for Updates in Help
//   - files: Save As writes a real file (the browser's own file system stands in for the disk here: the same handles a
//     picked file has), Save writes back into it, Home's Recent opens it again; closing a tab with unsaved changes asks
//   - Ctrl+K: the palette over the program; a command found and run
//   - AlmostTakeoff: no AlmostCAM, no Ask AI; To AlmostCAD TAKEOFF opens the takeoff in AlmostCAD's tab; sent again
//     with a takeoff open there, AlmostCAD asks first (New Design / Replace It / Cancel); its reviews are kept over a
//     reload
//   - AlmostPDF: a PDF opened from a real file, saved back into it, in Recent; its recovery copies kept
//   - AlmostCAM cannot be opened; no console errors
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const { PDFDocument, StandardFonts } = require('@cantoo/pdf-lib');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'scratch', 'web-e2e');
execFileSync(process.execPath, [path.join(ROOT, 'tools', 'build-web.mjs')], { env: { ...process.env, WEB_OUT: path.relative(ROOT, SITE) }, stdio: 'inherit', cwd: ROOT });

const port = 8900 + Math.floor(Math.random() * 400);
const server = spawn(process.execPath, [path.join(ROOT, 'tools', 'serve.mjs'), SITE], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
/**
 * A bug of the test browser (Chromium 1243 in the cloud container): it crashes reading a file handle back from IndexedDB,
 * which Save into a remembered file does (and AlmostPDF's Save). Probed in a browser of its own first; where it crashes,
 * those steps are skipped and said so (Chrome and Edge read them back).
 */
async function handlesReadBack() {
  const b = await chromium.launch();
  try {
    const p = await b.newPage();
    await p.goto(`http://127.0.0.1:${port}/`);
    return await p.evaluate(async () => {
      const h = await (await navigator.storage.getDirectory()).getFileHandle('probe.txt', { create: true });
      const db = await new Promise((res, rej) => { const o = indexedDB.open('probe', 1); o.onupgradeneeded = () => o.result.createObjectStore('h'); o.onsuccess = () => res(o.result); o.onerror = () => rej(o.error); });
      await new Promise((res, rej) => { const t = db.transaction('h', 'readwrite'); t.objectStore('h').put(h, 'k'); t.oncomplete = res; t.onerror = () => rej(t.error); });
      const back = await new Promise((res, rej) => { const g = db.transaction('h', 'readonly').objectStore('h').get('k'); g.onsuccess = () => res(g.result); g.onerror = () => rej(g.error); });
      return back?.kind === 'file';
    });
  } catch {
    return false;
  } finally {
    await b.close().catch(() => {});
  }
}
const readBack = await handlesReadBack();
if (!readBack) console.log('SKIP Save into a remembered file and Recent reopening it: this test browser crashes reading a file handle back (its bug; Chrome and Edge do not)');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 920 } });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push(`[error] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed++; };
const wait = (ms) => page.waitForTimeout(ms);
const frameOf = (part) => page.frames().find((f) => f.url().includes(part));
const ready = (part) => page.waitForFunction((p) => [...document.querySelectorAll('iframe.web-view')].some((f) => f.src.includes(p) && f.contentWindow?.__almostProgram), part, { timeout: 180000 });
/** Real file handles from the browser's own file system for the pickers (a picked file's are the same kind). */
const stubPickers = (frame) => frame.evaluate(() => {
  window.showSaveFilePicker = async ({ suggestedName } = {}) => (await navigator.storage.getDirectory()).getFileHandle(window.__saveAs || suggestedName, { create: true });
  window.showOpenFilePicker = async () => [await (await navigator.storage.getDirectory()).getFileHandle(window.__openName)];
});
const opfsText = (frame, name) => frame.evaluate(async (n) => (await (await (await navigator.storage.getDirectory()).getFileHandle(n)).getFile()).text(), name);

async function samplePdf() {
  const doc = await PDFDocument.create();
  const pg = doc.addPage([612, 792]);
  pg.drawText('WEB TEST SHEET', { x: 72, y: 700, size: 18, font: await doc.embedFont(StandardFonts.Helvetica) });
  return Buffer.from(await doc.save()).toString('base64');
}

try {
  await page.goto(`http://127.0.0.1:${port}/`);
  await wait(1500);
  // ---------------------------------------------------------------- Home
  const home = await page.evaluate(() => ({
    tiles: [...document.querySelectorAll('.home-nav-row[data-program]')].map((t) => t.dataset.program),
    cards: [...document.querySelectorAll('.home-card-btn')].map((t) => t.dataset.start),
    desktopOnly: ['Add a Folder', 'Import', 'Open'].filter((w) => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === w && b.offsetParent)),
    ver: document.querySelector('.home-ver')?.textContent || '',
    check: [...document.querySelectorAll('button')].some((b) => /Check for Updates/.test(b.textContent)),
    upd: !document.querySelector('.hub-upd') || document.querySelector('.hub-upd').hidden,
  }));
  check(home.tiles.join() === 'jdcad,takeoff,jdpdf', `Home: AlmostCAD, AlmostTakeoff, AlmostPDF - no AlmostCAM (${home.tiles})`);
  check(/\(web\)/.test(home.ver) && !home.check && home.upd, `the version says web, no Check for Updates (${home.ver})`);
  check(home.cards.join() === 'jdcad,takeoff,jdpdf' && home.desktopOnly.length === 0, `Home's Start cards are the web programs' only, and the folder and file dialog buttons are not there (${home.cards}; ${home.desktopOnly})`);
  check(await page.evaluate(() => window.jdhub.open('jductcam').then(() => false, (e) => /desktop suite/.test(e.message))), 'AlmostCAM cannot be opened: it is in the desktop suite');
  await page.screenshot({ path: path.join(ROOT, 'scratch', 'shots', 'web1-home.png') });

  // ---------------------------------------------------------------- AlmostCAD: no AlmostCAM, no updates, no AI control
  await page.click('.home-nav-row[data-program="jdcad"]');
  await ready('cad.html');
  await wait(2500);
  const cad = frameOf('cad.html');
  const c1 = await cad.evaluate(async () => {
    const a = window.jdcad;
    const hidden = ['duct.jductcam', 'duct.flats', 'duct.send', 'duct.startJd', 'takeoff.jductcam', 'dv.blank'].filter((id) => a.cmds.has(id));
    a.setWorkspace('design'); a.setTab('duct');
    await new Promise((r) => setTimeout(r, 300));
    const groups = [...document.querySelectorAll('.tb-group')].map((g) => g.dataset.group);
    return { hidden, groups };
  });
  check(!c1.hidden.length, `AlmostCAM's commands are not in the web version (${c1.hidden})`);
  check(!c1.groups.includes('ALMOSTCAM') && c1.groups.includes('INSPECT'), `the DUCT tab has no AlmostCAM group (${c1.groups})`);
  await cad.evaluate(() => window.jdcad.runCommand('prefs'));
  await wait(500);
  const prefsNav = await cad.evaluate(() => [...document.querySelectorAll('.prefs-nav > div')].map((d) => d.textContent));
  check(!prefsNav.some((n) => ['Duct', 'AI Control', 'Updates'].includes(n)) && prefsNav.includes('General'), `Preferences: no Duct (AlmostCAM), AI Control or Updates page (${prefsNav})`);
  await cad.evaluate(() => [...document.querySelectorAll('.modal .btn')].find((b) => b.textContent.trim() === 'Cancel')?.click());
  await wait(300);
  await cad.evaluate(() => window.jdcad.runCommand('duct.list'));
  await wait(800);
  const dl = await cad.evaluate(() => ({ btns: [...document.querySelectorAll('.duct-list-modal .btn, .modal .btn')].map((b) => b.textContent.trim()), status: !!document.querySelector('.dl-status') }));
  check(dl.btns.join() === 'Close' && !dl.status, `Duct Fittings: the list, no AlmostCAM status or buttons (${dl.btns})`);
  await cad.evaluate(() => [...document.querySelectorAll('.modal .btn')].find((b) => b.textContent.trim() === 'Close')?.click());
  await cad.evaluate(() => window.jdcad.setWorkspace('takeoff'));
  await wait(600);
  await cad.evaluate(() => window.jdcad.setTab('build'));
  await wait(400);
  // (0.52.0) Send to Design stays inside AlmostCAD: the web version has it too (0.64.0: and New Shop Drawing)
  const send = await cad.evaluate(() => [...([...document.querySelectorAll('.tb-group')].find((g) => g.dataset.group === 'SEND')?.querySelectorAll('[data-cmd]') || [])].map((b) => b.dataset.cmd));
  check(send.join() === 'takeoff.design,drawing.newShop,takeoff.csv,takeoff.ifc,takeoff.save', `TAKEOFF's SEND: Send to Design, New Shop Drawing, the CSV, Export IFC and Save, no Send to AlmostCAM (${send.join(', ')})`);
  // (0.105.0) BUILDING works in the web version too: an architect's IFC read in the page's own worker, its walls clickable
  const office = [...fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'building', 'sample-office-ifc4-mm.ifc'))];
  await cad.evaluate(() => window.jdcad.setWorkspace('building'));
  await wait(600);
  const bd = await cad.evaluate(async (d) => {
    const a = window.jdcad, w = a.buildingWs;
    const r = await w.openBytes({ name: 'Sample Office.ifc', bytes: new Uint8Array(d) });
    const b = w.building, wall = b?.order.find((id) => b.info[id].kind === 'wall' && b.info[id].real);
    if (wall) w.pick(wall);
    return { summary: r?.summary || '', walls: b?.report.kinds.find((k) => k.kind === 'wall')?.real, rows: [...document.querySelectorAll('#building-props .dc-k')].map((x) => x.textContent), tabs: [...document.querySelectorAll('.tb-tabs > *')].map((t) => t.textContent.trim()), after: a.workspaceMenu().map((x) => x.label).join() };
  }, office);
  check(bd.walls === 10 && bd.rows.includes('Thickness') && bd.tabs.includes('BUILDING') && /TAKEOFF,BUILDING/.test(bd.after), `BUILDING in the web version: the sample office read (${bd.summary}), a wall's PROPERTIES (${bd.rows.slice(0, 4)}), ${bd.after}`);
  await cad.evaluate(() => window.jdcad.setWorkspace('design'));
  await wait(400);

  // ---------------------------------------------------------------- files: Save As, Save back, Recent
  await stubPickers(cad);
  await cad.evaluate(() => { window.__saveAs = 'Web Test.ac3d'; });
  await cad.evaluate(() => window.jdcad.automation.call('set_parameter', { name: 'web_w', expression: '10 in' }));
  await cad.evaluate(() => window.jdcad.runCommand('file.saveAs'));
  await wait(1500);
  const p1 = await cad.evaluate(() => window.jdcad.doc.path || '');
  const t1 = await opfsText(cad, 'Web Test.ac3d').catch(() => '');
  check(/^web:\d+\/Web Test\.ac3d$/.test(p1) && /web_w/.test(t1), `Save As wrote the file the browser picked, remembered (${p1}, ${t1.length} chars)`);
  if (readBack) {
    await cad.evaluate(() => window.jdcad.automation.call('set_parameter', { name: 'web_w', expression: '12 in' }));
    await cad.evaluate(() => window.jdcad.runCommand('file.save'));
    await wait(1200);
    const t2 = await opfsText(cad, 'Web Test.ac3d').catch(() => '');
    check(t2 !== t1 && /12 in/.test(t2) && (await cad.evaluate(() => window.jdcad.doc.path)) === p1, 'Save wrote back into the same file');
    await cad.evaluate(() => window.jdcad.runCommand('file.new'));
    await wait(1500);
    await page.evaluate(() => window.jdhub.home());
    await wait(1500);
    const rec = await page.evaluate(() => [...document.querySelectorAll('.home-file[data-program="jdcad"] .home-file-name')].map((b) => b.textContent));
    check(rec.includes('Web Test.ac3d'), `Home's Recent has it (${rec})`);
    await page.click('.home-file[data-program="jdcad"]');
    await wait(3000);
    check(/Web Test/.test(await cad.evaluate(() => window.jdcad.doc.name || '')) && (await cad.evaluate(() => window.jdcad.doc.path)) === p1, 'Recent opened it again from the file');
    // (0.118.1 B9) it was open: its tab came up, and the Untitled File > New made stays beside it (only a lone untouched
    // Untitled gives its place to a design opened)
    const tabsR = await cad.evaluate(() => window.jdcad.docs.map((d) => [d.name, d.dirty]));
    check(tabsR.length === 2 && /Web Test/.test(tabsR[0][0]) && tabsR[1][0] === 'Untitled' && tabsR[1][1] === false, `Recent: Web Test's own tab, the new Untitled beside it (${JSON.stringify(tabsR)})`);
  }

  // ---------------------------------------------------------------- closing a tab with unsaved changes asks
  await cad.evaluate(() => window.jdcad.automation.call('set_parameter', { name: 'web_w', expression: '14 in' }));
  await wait(300);
  await page.click('.doc-tab[data-program="jdcad"] .dt-close');
  await wait(500);
  const asked = await page.evaluate(() => [...document.querySelectorAll('.modal .btn')].map((b) => b.textContent.trim()));
  check(asked.includes('Close Without Saving') && asked.includes('Cancel'), `closing AlmostCAD with unsaved changes asks (${asked})`);
  await page.evaluate(() => [...document.querySelectorAll('.modal .btn')].find((b) => b.textContent.trim() === 'Cancel')?.click());
  await wait(400);
  check(await page.evaluate(() => !!document.querySelector('.doc-tab[data-program="jdcad"]')), 'Cancel keeps the tab');

  // ---------------------------------------------------------------- Ctrl+K
  await cad.evaluate(() => document.querySelector('canvas')?.focus());
  await page.keyboard.press('Control+k');
  await wait(1000);
  check(await page.evaluate(() => document.querySelector('.web-palette')?.classList.contains('on')), 'Ctrl+K shows the palette over the program');
  await page.keyboard.type('extrude');
  await wait(500);
  await page.keyboard.press('Enter');
  await wait(1200);
  check((await cad.evaluate(() => window.jdcad.command?.def?.id || null)) === 'extrude', 'a command found in the palette runs in AlmostCAD');
  await cad.evaluate(() => window.jdcad.cancelCommand?.());

  // ---------------------------------------------------------------- AlmostTakeoff: no AlmostCAM; To AlmostCAD TAKEOFF; reviews kept
  await page.evaluate(() => window.jdhub.open('takeoff'));
  await ready('jdtakeoff');
  await wait(1000);
  let tk = frameOf('jdtakeoff');
  const ids = await tk.evaluate(() => window.jdtakeoff.paletteCommands().map((c) => c.id));
  check(!ids.includes('to-jductcam') && !ids.includes('ask') && ids.includes('to-jdcad'), `AlmostTakeoff: To AlmostCAD, no To AlmostCAM, no Ask AI (${ids})`);
  const T = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'takeoff-connect.json'), 'utf8'));
  const pdf = await samplePdf();
  const sent = await tk.evaluate(async ([json, b64]) => {
    const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    return window.jdtakeoff.host.sendTakeoff({ name: 'Web send', json, set: { name: 'sheet.pdf', bytes } });
  }, [T, pdf]);
  await wait(2500);
  const got = await cad.evaluate(() => ({ ws: window.jdcad.workspace, runs: window.jdcad.takeoffWs.job?.runs.length || 0 }));
  check(sent?.ok && got.ws === 'takeoff' && got.runs === T.runs.length && (await page.evaluate(() => window.jdhub.state())).active === 'jdcad', `To AlmostCAD TAKEOFF: AlmostCAD shows the takeoff (${JSON.stringify(sent)} / ${JSON.stringify(got)})`);
  // sent again with a takeoff open there: AlmostCAD asks first (round 7: the one sent took the corrected one's place with
  // no word). Replace It puts it in the other's place (Undo brings that back) and PROPERTIES lets go of what was picked.
  const askedNow = () => cad.evaluate(() => ({ title: document.querySelector('.modal-back .mh-title')?.textContent || '', text: document.querySelector('.modal-back .modal-body')?.textContent || '', buttons: [...document.querySelectorAll('.modal-back .modal-foot .btn')].map((b) => b.textContent) }));
  const answer = (label) => cad.evaluate((l) => [...document.querySelectorAll('.modal-back .modal-foot .btn')].find((b) => b.textContent === l)?.click(), label);
  const sendAgain = (name) => tk.evaluate(([json, n]) => window.jdtakeoff.host.sendTakeoff({ name: n, json }), [{ ...T, job: name }, name]);
  await cad.evaluate(() => { const w = window.jdcad.takeoffWs; w.buildAll(); w.pickKeys([w.order[0]]); });
  await wait(400);
  const picked = await cad.evaluate(() => !!window.jdcad.takeoffWs.mod.props.shown);
  const sent2 = await sendAgain('Web send 2');
  await wait(800);
  const q2 = await askedNow();
  check(picked && sent2?.ok && sent2.queued === 'asked' && q2.title === 'A takeoff is open' && /a takeoff in it: Web send \(with changes not saved\)/.test(q2.text) && /Open Web send 2 in a new design/.test(q2.text) && q2.buttons.join() === 'New Design,Replace It,Cancel', `sent again with a takeoff open: AlmostCAD asks first (${JSON.stringify(sent2)} / ${JSON.stringify(q2)})`);
  await answer('Replace It');
  await wait(1500);
  const r2 = await cad.evaluate(() => { const a = window.jdcad, w = a.takeoffWs; return { file: w.data?.file, name: a.doc.name, props: !!w.mod.props.shown, picks: w.mod.picks.length }; });
  check(r2.file === 'Web send 2.takeoff.json' && /Web Test/.test(r2.name) && !r2.props && !r2.picks, `Replace It: it takes the other's place, PROPERTIES lets go of what was picked (${JSON.stringify(r2)})`);
  await cad.evaluate(() => window.jdcad.undo());
  await wait(1200);
  check((await cad.evaluate(() => window.jdcad.takeoffWs.data?.file)) === 'Web send.takeoff.json', 'and Undo brings the other back');
  // New Design: the takeoff opens in a design of its own, named after it, in a tab of its own (0.112.0: the design here
  // stays open as it is, with its unsaved changes: nothing is asked)
  // (0.118.1 B9) the tabs open before it: with the file steps above (readBack) File > New made an Untitled that stays in
  // its tab when Recent brings Web Test's tab up - the send adds exactly one tab, the takeoff's (it made none of its own)
  const tabs2 = await cad.evaluate(() => window.jdcad.docs.map((d) => [d.name, d.dirty]));
  const sent3 = await sendAgain('Web send 3');
  await wait(800);
  await answer('New Design');
  await wait(2500);
  const q3 = await askedNow();
  const tabs3 = await cad.evaluate(() => window.jdcad.docs.map((d) => [d.name, d.dirty]));
  check(!q3.title && tabs3.length === tabs2.length + 1 && JSON.stringify(tabs3.slice(0, -1)) === JSON.stringify(tabs2) && /Web Test/.test(tabs3[0][0]) && tabs3[0][1] === true && tabs3.at(-1)[0] === 'Web send 3' && tabs2.every((t) => t[0] !== 'Untitled' || t[1] === false), `New Design asks nothing: the design here stays open in its tab, unsaved; one tab more, the takeoff's (${q3.title} / ${JSON.stringify(tabs2)} -> ${JSON.stringify(tabs3)})`);
  const r3 = await cad.evaluate(() => { const a = window.jdcad, w = a.takeoffWs; return { file: w.data?.file, name: a.doc.name, path: a.doc.path, ws: a.workspace, runs: w.job?.runs.length || 0 }; });
  check(sent3?.queued === 'asked' && r3.file === 'Web send 3.takeoff.json' && r3.name === 'Web send 3' && !r3.path && r3.ws === 'takeoff' && r3.runs === T.runs.length, `New Design: it opens in a new design named after it (${JSON.stringify(r3)})`);
  await sendAgain('Web send 4');
  await wait(800);
  await answer('Cancel');
  await wait(800);
  check((await cad.evaluate(() => window.jdcad.takeoffWs.data?.file)) === 'Web send 3.takeoff.json', 'Cancel: the takeoff here stays');
  await tk.evaluate(() => window.jdtakeoff.host.setReview('web-e2e', { rows: { a: 'accepted' } }));
  await page.evaluate(() => window.jdhub.open('takeoff'));
  await page.evaluate(() => { const r = document.querySelector('.doc-tab[data-program="takeoff"]').getBoundingClientRect(); window.jdhub.tabMenu('takeoff', r.left + 10, r.top + 10); });
  await wait(300);
  await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item')].find((m) => /Reload AlmostTakeoff/.test(m.textContent))?.click());
  await ready('jdtakeoff');
  await wait(800);
  tk = frameOf('jdtakeoff');
  check(JSON.stringify(await tk.evaluate(() => window.jdtakeoff.host.getReview('web-e2e'))) === '{"rows":{"a":"accepted"}}', 'AlmostTakeoff\'s review is kept over a reload');

  // ---------------------------------------------------------------- AlmostPDF: a real file, saved back, Recent, recovery
  await page.evaluate(() => window.jdhub.open('jdpdf'));
  await ready('jdpdf');
  await wait(800);
  const pf = frameOf('jdpdf');
  // (opening a picked file remembers it and reads it back: the test browser's crash, above)
  if (readBack) {
    await stubPickers(pf);
    await pf.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
      const h = await (await navigator.storage.getDirectory()).getFileHandle('Web Sheet.pdf', { create: true });
      const w = await h.createWritable(); await w.write(bytes); await w.close();
      window.__openName = 'Web Sheet.pdf';
    }, pdf);
    await pf.evaluate(() => window.jdpdf.workspace.openDialog());
    await wait(2000);
    const pd = await pf.evaluate(() => ({ path: window.jdpdf.workspace.doc?.path || '', name: window.jdpdf.workspace.doc?.name || '' }));
    check(/^web:\d+\/Web Sheet\.pdf$/.test(pd.path), `AlmostPDF opened the picked file, remembered (${pd.path})`);
    const size0 = await pf.evaluate(async () => (await (await (await navigator.storage.getDirectory()).getFileHandle('Web Sheet.pdf')).getFile()).size);
    const saved = await pf.evaluate(async () => { const ws = window.jdpdf.workspace; ws.doc.dirty = true; return ws.save(); });
    await wait(800);
    const size1 = await pf.evaluate(async () => (await (await (await navigator.storage.getDirectory()).getFileHandle('Web Sheet.pdf')).getFile()).size);
    check(saved === true && size1 > 0 && size0 > 0, `Save wrote back into it (${size0} -> ${size1} bytes)`);
    const rec2 = await pf.evaluate(async () => (await window.jdpdf.workspace.host.getRecent()).map((r) => r.name));
    check(rec2.includes('Web Sheet.pdf'), `AlmostPDF's Recent has it (${rec2})`);
  }
  const recov = await pf.evaluate(async () => { const h = window.jdpdf.workspace.host; await h.recoveryWrite({ id: 'web-e2e', name: 'x.pdf', path: '', data: new Uint8Array([1, 2, 3]) }); const l = await h.recoveryList(); const r = await h.recoveryRead('web-e2e'); await h.recoveryClear('web-e2e'); return [l.some((x) => x.id === 'web-e2e'), Array.from(r?.bytes || [])]; });
  check(recov[0] && recov[1].join() === '1,2,3', `AlmostPDF's recovery copies are kept by the browser (${JSON.stringify(recov)})`);

  // ---------------------------------------------------------------- the offline copy
  check(await page.evaluate(async () => !!(await navigator.serviceWorker?.getRegistration())), 'the offline copy is set up (service worker)');
  await page.screenshot({ path: path.join(ROOT, 'scratch', 'shots', 'web1-pdf.png') });

  const errs = logs.filter((l) => !/Failed to load resource/.test(l));
  check(!errs.length, `no console errors${errs.length ? `: ${errs.slice(0, 4).join(' / ')}` : ''}`);
} catch (e) {
  console.log(`FAIL threw: ${e.stack}`);
  failed++;
} finally {
  await browser.close();
  server.kill();
  console.log(failed ? `FAILED CHECKS: ${failed}` : 'ALL PASS');
  process.exitCode = failed ? 1 : 0;
}
