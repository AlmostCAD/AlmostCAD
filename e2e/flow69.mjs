// TAKEOFF > CHECK > Pressure Drop (0.62.0), as a user would use it on the
// made-up sample takeoff (test/fixtures/takeoff-sample.json: a riser main from RTU-1 to two boxes, their discharges, a
// return main):
//   - the CHECK tab has an AIR group with Pressure Drop…; clicked, a window lists the systems from where their air comes
//     in (the riser's supply and return, each box's discharge) with their air and loss
//   - the first one shows its farthest device and the loss to it, the critical path piece by piece and every device with
//     what its damper takes up; picking another system shows its own
//   - Show Path picks the critical path's lines and its device in the view; Save CSV… saves every system
//   - no console errors
import fs from 'node:fs';
import { launch } from './harness.mjs';

const T = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-sample.json', import.meta.url), 'utf8'));
const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const dlg = () => ws(() => {
  const m = [...document.querySelectorAll('.modal')].find((x) => /PRESSURE DROP/.test(x.querySelector('.mh-title')?.textContent || ''));
  if (!m) return null;
  return {
    options: [...m.querySelector('select').querySelectorAll('option')].map((o) => o.textContent),
    value: m.querySelector('select').value,
    hints: [...m.querySelectorAll('.sl-hint')].map((x) => x.textContent),
    summary: [...m.querySelectorAll('.sl-hint')].map((x) => x.textContent).find((t) => /^The farthest/.test(t)) || '',
    heads: [...m.querySelectorAll('th')].map((x) => x.textContent),
    rows: [...m.querySelectorAll('tr')].filter((r) => r.querySelector('td')).map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent)),
    buttons: [...m.querySelectorAll('.modal-foot button')].map((b) => b.textContent),
  };
});
const press = (label) => ws((l) => { const m = [...document.querySelectorAll('.modal')].find((x) => /PRESSURE DROP/.test(x.querySelector('.mh-title')?.textContent || '')); const b = [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === l); b?.click(); return !!b; }, label);

try {
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'load the takeoff');
  await call('takeoff', { action: 'all' });
  await wait(300);
  // ── CHECK > AIR > Pressure Drop… ──
  await page.locator('.tb-tab', { hasText: 'CHECK' }).first().click();
  await wait(300);
  // (the ribbon's big buttons are icons with a tooltip, the pointer over it says what it is)
  await page.locator('.tb-big[data-cmd="takeoff.pressure"]').hover();
  await page.waitForSelector('.tt-title', { state: 'visible', timeout: 5000 }).catch(() => {});
  const where = await ws(() => { const b = document.querySelector('.tb-big[data-cmd="takeoff.pressure"]'); return b ? { group: b.closest('.tb-group')?.querySelector('.tb-group-label')?.textContent.trim(), title: document.querySelector('.tt-title')?.textContent || '', desc: document.querySelector('.tt-desc')?.textContent || '' } : null; });
  check(where?.group === 'AIR' && /^Pressure Drop/.test(where.title) && /damper/.test(where.desc), `CHECK has AIR > Pressure Drop, its tooltip saying what it does (${JSON.stringify(where).slice(0, 200)})`);
  await page.mouse.move(5, 5);
  await page.locator('.tb-big[data-cmd="takeoff.pressure"]').click();
  await wait(400);
  let d = await dlg();
  check(!!d, 'the window opens');
  check(JSON.stringify(d.options) === JSON.stringify(['Supply · RTU-1\'s riser · 1,550 cfm · 0.34" w.g.', 'Return · RTU-1\'s riser · 900 cfm · 0.03" w.g.', 'Supply · VAV-1\'s discharge · 750 cfm · 0.07" w.g.', 'Supply · VAV-2\'s discharge · 400 cfm · 0.07" w.g.']), `the systems from where their air comes in (${d.options.join(' | ')})`);
  check(/^The farthest is VAV-2's inlet: 0\.34" w\.g\. from RTU-1's riser \(0\.\d\d in the duct's friction, 0\.\d\d in its fittings\)\. The fan has to make that up/.test(d.summary), `its farthest device and the loss to it (${d.summary})`);
  check(d.heads.slice(0, 7).join('|') === 'Critical path|Size|CFM|FPM|Length|Friction / 100 ft|Loss' && d.heads.includes('Damper takes up'), `the tables' heads (${d.heads.join('|')})`);
  const total = d.rows.find((r) => r[0] === 'Total to the farthest device');
  check(total && total[1] === '0.343', `the critical path adds up (${JSON.stringify(total)})`);
  const v1 = d.rows.find((r) => r[0] === 'VAV-1\'s inlet');
  check(v1 && v1[5] === '0.219' && v1[1] === 'SA-M → IN-1', `VAV-1's inlet: its path, and its damper takes up the difference (${JSON.stringify(v1)})`);
  // ── another system ──
  await page.locator('.modal select').first().selectOption('2');
  await wait(200);
  d = await dlg();
  check(/^The farthest is D3: 0\.07" w\.g\. from VAV-1's discharge .*The box has to make that up/.test(d.summary), `VAV-1's discharge: its own (${d.summary.slice(0, 120)})`);
  check(d.rows.some((r) => /flex/.test(r[0])) && d.rows.some((r) => r[0] === 'D1') && d.rows.some((r) => r[0] === 'D2'), 'its path ends in the diffuser\'s flex; every diffuser listed');
  await page.screenshot({ path: 'scratch/shots/flow69-pressure.png' });
  // ── Show Path ──
  check(await press('Show Path'), 'Show Path');
  await wait(400);
  const picked = await ws(() => [...new Set(window.jdcad.takeoffWs.mod.picks.map((p) => p.key))]);
  check(picked.includes('run:V1') && picked.includes('terminal:D3') && !(await dlg()), `the critical path picked in the view, the window closed (${picked.join(', ')})`);
  // ── Save CSV… ──
  await page.locator('.tb-big[data-cmd="takeoff.pressure"]').click();
  await wait(300);
  const dl = page.waitForEvent('download', { timeout: 15000 });
  await press('Save CSV…');
  const file = await dl;
  const csv = fs.readFileSync(await file.path(), 'utf8');
  check(/pressure drop\.csv$/.test(file.suggestedFilename()) && /^﻿?System,Source,Row,Piece or device,Size,CFM,FPM/.test(csv), `saved as ${file.suggestedFilename()}`);
  check(csv.split('\r\n').filter((l) => /,device,/.test(l)).length === 8 && /Supply,VAV-2's discharge,device,D4,,400,/.test(csv), 'every system\'s devices in it');
  check(!!(await dlg()), 'the window stays open after saving');
  const errs = h.logs.filter((l) => l.startsWith('[pageerror]') || /\[error\]/.test(l));
  check(!errs.length, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' / ')}` : ''}`);
} catch (e) {
  console.log(`FAIL threw: ${e.stack}`);
  process.exitCode = 1;
} finally {
  await h.close();
}
