// TAKEOFF > CHECK > AIR > Make-Up Air (0.104.0), as a user on the made-up sample takeoff (test/fixtures/takeoff-sample.json)
// made a make-up air job: its riser goes up to MAU-1, an exhaust fan EF-1 on the schedule serves room 101:
//   - the CHECK tab's AIR group has Make-Up Air… beside Pressure Drop, its tooltip saying what it does
//   - no zone yet: the window says a zone is a group of rooms you name, nothing is guessed
//   - Add Zone… (Name, Rooms, Make-up % of exhaust): the table row, the items counted (the fan, the diffusers on the make-up
//     unit's boxes, not the return grilles), the result; one undo step each; a room the takeoff does not have is refused
//   - Edit Zone… to a percent that puts it in the band: "Within the band", no check row; before that a warning row
//   - Winter outdoor / Indoor: the heat in MBH (60 x rho x 0.24 x cfm x dT), one undo step; blank shows none
//   - Save CSV…; Delete Zone; Preferences > Takeoff Standards has Make-up air > Make-up band
//   - the AI: takeoff zones (list, set), makeup (rows, items, heat), air's winter_outdoor_f / indoor_f, refusals
import fs from 'node:fs';
import { launch } from './harness.mjs';

const T = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-sample.json', import.meta.url), 'utf8'));
T.runs[0].start.note = 'FROM MAU-1 ABOVE';
T.runs[5].end.note = 'TO MAU-1 ABOVE';
T.schedules.fans = [...(T.schedules.fans || []), { tag: 'EF-1', cfm: 600, fan_type: 'Exhaust', space_served: '101 OFFICE' }];
const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const undoTop = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const steps = () => ws(() => window.jdcad.doc.history.undoStack.length);
const win = (title) => ws((t) => {
  const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === t);
  if (!m) return null;
  return {
    labels: [...m.querySelectorAll('.drow label')].map((l) => l.textContent),
    hints: [...m.querySelectorAll('.sl-hint')].map((x) => x.textContent),
    rows: [...m.querySelectorAll('tr')].filter((r) => r.querySelector('td')).map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent)),
    buttons: [...m.querySelectorAll('.modal-foot button')].map((b) => b.textContent),
    options: [...m.querySelectorAll('select option')].map((o) => o.textContent),
  };
}, title);
const press = (title, label) => ws(([t, l]) => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === t); const b = [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent === l); b?.click(); return !!b; }, [title, label]);
const field = (title, label) => page.locator('.modal', { has: page.locator('.mh-title', { hasText: new RegExp(`^${title}$`) }) }).locator('.drow', { hasText: label }).locator('input');
const fill = async (title, label, v) => { const f = field(title, label); await f.fill(v); await f.dispatchEvent('change'); await wait(400); };
const MAIN = 'MAKE-UP AIR';
// (the AI waits while a window is open: the person comes first)
const aside = async (fn) => { await press(MAIN, 'Close'); await wait(300); const r = await fn(); await ws(() => window.jdcad.runCommand('takeoff.makeup')); await wait(400); return r; };

try {
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'load the takeoff');
  await call('takeoff', { action: 'all' });
  await wait(300);

  await page.locator('.tb-tab', { hasText: 'CHECK' }).first().click();
  await wait(300);
  await page.locator('.tb-big[data-cmd="takeoff.makeup"]').hover();
  await page.waitForSelector('.tt-title', { state: 'visible', timeout: 5000 }).catch(() => {});
  const where = await ws(() => { const b = document.querySelector('.tb-big[data-cmd="takeoff.makeup"]'); return b ? { group: b.closest('.tb-group')?.querySelector('.tb-group-label')?.textContent.trim(), title: document.querySelector('.tt-title')?.textContent || '', desc: document.querySelector('.tt-desc')?.textContent || '' } : null; });
  check(where?.group === 'AIR' && /^Make-Up Air/.test(where.title) && /exhaust/.test(where.desc), `CHECK has AIR > Make-Up Air, its tooltip saying what it does (${JSON.stringify(where).slice(0, 160)})`);
  await page.mouse.move(5, 5);
  await page.locator('.tb-big[data-cmd="takeoff.makeup"]').click();
  await wait(400);
  let d = await win(MAIN);
  check(!!d && d.labels.join('|') === 'Zone|Winter outdoor (°F)|Indoor (°F)', `the window: Zone, Winter outdoor, Indoor (${d?.labels.join('|')})`);
  check(d.buttons.join('|') === 'Add Zone…|Edit Zone…|Delete Zone|Save CSV…|Close', `its buttons (${d.buttons.join('|')})`);
  check(d.options[0] === 'No zone yet: Add Zone…' && d.hints.some((t) => /A zone is a group of rooms you name/.test(t)), 'no zone yet: it says what a zone is');
  await h.shot('flow107-empty');

  // Add Zone…
  const s0 = await steps();
  await press(MAIN, 'Add Zone…');
  await wait(300);
  const zd = await win('ADD ZONE');
  check(zd?.labels.join('|') === 'Name|Rooms|Make-up (%)' && zd.hints[0].startsWith('The takeoff\'s rooms: 101, 102, 103, 105'), `ADD ZONE: Name, Rooms, Make-up % (${zd?.labels.join('|')})`);
  await h.shot('flow107-addzone');
  await fill('ADD ZONE', 'Name', 'Offices');
  await fill('ADD ZONE', 'Rooms', '101, 999');
  await press('ADD ZONE', 'OK');
  await wait(300);
  check(!!(await win('ADD ZONE')) && (await steps()) === s0, 'a room the takeoff does not have: refused, the window stays');
  await fill('ADD ZONE', 'Rooms', '101, 102, 103');
  await press('ADD ZONE', 'OK');
  await wait(500);
  check(!(await win('ADD ZONE')) && (await steps()) === s0 + 1 && /^Add zone Offices/.test(await undoTop()), `one undo step (${await undoTop()})`);
  d = await win(MAIN);
  const row = d.rows.find((r) => r[0] === 'Offices');
  check(row && row[1] === '600' && row[2] === '1,150' && row[3] === '600' && row[4] === '+550' && row[6] === 'Over 550 cfm', `the zone's row: exhaust 600 (the fan), make-up 1,150 (four diffusers), over 550 (${JSON.stringify(row)})`);
  check(d.rows.some((r) => r[0] === 'EF-1' && r[1] === 'Exhaust fan' && r[2] === '600') && ['D1', 'D2', 'D3', 'D4'].every((t) => d.rows.some((r) => r[0] === t && r[1] === 'Make-up device' && /^Fed from MAU-1/.test(r[6]))) && !d.rows.some((r) => r[0] === 'G1'), 'counted: the fan, D1-D4 fed from MAU-1; the return grilles are not');
  check(/^Offices: exhaust 600 cfm, make-up 1,150 cfm\. 550 cfm over; the band is 100 cfm either way/.test(d.hints.find((t) => /^Offices:/.test(t)) || ''), `its words (${d.hints.find((t) => /^Offices:/.test(t))})`);
  await h.shot('flow107-zone');

  // the check row
  await wait(1500);
  const p1 = await aside(() => call('takeoff', { action: 'problems', kinds: ['makeup'] }));
  check(p1.ok && p1.result.problems.length === 1 && /^Offices: make-up 1,150 cfm, 550 cfm over its exhaust$/.test(p1.result.problems[0].text) && p1.result.problems[0].severity === 'warning', `CHECK > Make-up air: a warning (${JSON.stringify(p1).slice(0, 300)})`);

  // Edit Zone…: 190% puts it in the band
  await press(MAIN, 'Edit Zone…');
  await wait(300);
  check(!!(await win('EDIT ZONE')) && (await field('EDIT ZONE', 'Name').inputValue()) === 'Offices' && (await field('EDIT ZONE', 'Rooms').inputValue()) === '101, 102, 103', 'EDIT ZONE opens with the zone');
  await fill('EDIT ZONE', 'Make-up (%)', 'lots');
  await press('EDIT ZONE', 'OK');
  await wait(300);
  check(!!(await win('EDIT ZONE')), 'a word in the percent: refused');
  await fill('EDIT ZONE', 'Make-up (%)', '190');
  await press('EDIT ZONE', 'OK');
  await wait(500);
  d = await win(MAIN);
  const row2 = d.rows.find((r) => r[0] === 'Offices');
  check(row2 && row2[3] === '1,140' && row2[4] === '+550' && row2[6] === 'Within the band' && /^Zone Offices/.test(await undoTop()), `190% of 600 is 1,140, 10 cfm off: within the band (${JSON.stringify(row2)}; ${await undoTop()})`);
  await wait(1500);
  const p2 = await aside(() => call('takeoff', { action: 'problems', kinds: ['makeup'] }));
  check(p2.ok && p2.result.problems.length === 0, 'no check row once it is in the band');

  // the heat
  const s1 = await steps();
  await fill(MAIN, 'Winter outdoor (°F)', '10');
  await fill(MAIN, 'Indoor (°F)', '70');
  d = await win(MAIN);
  const exp = (60 * 1.204 * (0.028316846592 / 0.45359237) * 0.24 * 1150 * 60 / 1000).toFixed(1);
  check(d.rows.find((r) => r[0] === 'Offices')?.[5] === exp && (await steps()) === s1 + 2, `the heat: ${exp} MBH for 1,150 cfm through 60 degrees (${d.rows.find((r) => r[0] === 'Offices')?.[5]})`);
  check(/^Heating the make-up air 60 degrees/.test(d.hints.find((t) => /^Heating|^Type the winter/.test(t)) || ''), 'the heat line says the rise');
  await fill(MAIN, 'Indoor (°F)', 'warm');
  check(await field(MAIN, 'Indoor (°F)').evaluate((e) => e.classList.contains('bad')), 'a word in Indoor: refused');
  await fill(MAIN, 'Indoor (°F)', '');
  d = await win(MAIN);
  check(d.rows.find((r) => r[0] === 'Offices')?.[5] === '—', 'Indoor blank: no heat shown');
  await h.shot('flow107-heat');

  // CSV
  const dl = page.waitForEvent('download', { timeout: 15000 });
  await press(MAIN, 'Save CSV…');
  const csv = fs.readFileSync(await (await dl).path(), 'utf8');
  check(/^﻿?Zone,Rooms,Row,Item,Exhaust \(cfm\),Make-up \(cfm\)/.test(csv) && /Offices,101 102 103,zone,,600,1150,1140,550,190,Within the band,/.test(csv) && /,exhaust,EF-1,600,/.test(csv) && /,make-up,D1,,250,/.test(csv), 'the CSV: the zone, its items');

  // Preferences
  await press(MAIN, 'Close');
  await wait(300);
  await ws(() => window.jdcad.runCommand('takeoff.standards'));
  await wait(600);
  const prefs = await ws(() => [...document.querySelectorAll('.modal h3')].map((x) => x.textContent));
  check(prefs.includes('Make-up air'), `Takeoff Standards has Make-up air (${prefs.join(' / ')})`);
  const band = await ws(() => { const r = [...document.querySelectorAll('.modal .drow')].find((x) => x.querySelector('label')?.textContent === 'Make-up band, either way'); return r?.querySelector('input')?.placeholder || null; });
  check(band === '100 cfm (standard)', `the band: ${band}`);
  const kindRow = await ws(() => [...document.querySelectorAll('.modal .chk span')].some((x) => /^Make-up air \(a zone/.test(x.textContent)));
  check(kindRow, 'the check list in Preferences names Make-up air');
  await ws(() => document.querySelectorAll('.modal h3').forEach((x) => { if (x.textContent === 'Make-up air') x.scrollIntoView(); }));
  await wait(300);
  await h.shot('flow107-prefs');
  await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'PREFERENCES'); [...m.querySelectorAll('.modal-foot button')].find((b) => /Cancel/.test(b.textContent.trim()))?.click(); });
  await wait(300);

  // Delete Zone
  await ws(() => window.jdcad.runCommand('takeoff.makeup'));
  await wait(400);
  const s2 = await steps();
  await press(MAIN, 'Delete Zone');
  await wait(400);
  d = await win(MAIN);
  check(d.options[0] === 'No zone yet: Add Zone…' && (await steps()) === s2 + 1 && /^Delete zone Offices/.test(await undoTop()) && !(await ws(() => window.jdcad.takeoffWs.job.zones)), 'Delete Zone: gone, one undo step');
  await press(MAIN, 'Close');
  await wait(200);

  // the AI
  const s3 = await steps();
  const l0 = await call('takeoff', { action: 'zones' });
  check(l0.ok && l0.result.zones.length === 0 && l0.result.rooms_in_takeoff.includes('101'), 'the AI: zones lists none, and the takeoff\'s rooms');
  const z1 = await call('takeoff', { action: 'zones', zones: [{ name: 'Offices', rooms: ['101', '102', '103'], makeup_pct: 190 }, { name: 'Storage', rooms: ['105'] }] });
  check(z1.ok && z1.result.zones.length === 2 && z1.result.zones[1].makeup_pct === 100 && (await steps()) === s3 + 1, 'the AI: zones sets two, one undo step');
  const m1 = await call('takeoff', { action: 'makeup' });
  const oz = m1.result?.zones?.find((z) => z.name === 'Offices');
  check(m1.ok && oz && oz.exhaust_cfm === 600 && oz.makeup_cfm === 1150 && oz.wanted_cfm === 1140 && oz.net_cfm === 550 && oz.result === 'ok' && oz.band_cfm === 100 && oz.heat_btuh === null, `the AI: makeup gives the rows (${JSON.stringify(oz).slice(0, 200)})`);
  check(m1.result.zones.find((z) => z.name === 'Storage').result === 'empty', 'a zone with nothing counted says so');
  const a1 = await call('takeoff', { action: 'air', winter_outdoor_f: 10, indoor_f: 70 });
  const m2 = await call('takeoff', { action: 'makeup' });
  check(a1.ok && Math.abs(m2.result.zones[0].heat_btuh - exp * 1000) < 100, `the AI: air sets the temperatures, makeup gives the heat (${m2.result?.zones?.[0]?.heat_btuh} Btu/h)`);
  check((await steps()) === s3 + 2, 'air is one undo step; makeup makes none');
  for (const [args, re] of [[{ zones: [{ name: 'Bar', rooms: ['999'] }] }, /Rooms the takeoff does not have: 999/], [{ zones: 'x' }, /zones: a list/], [{ zones: [{ name: 'A', rooms: ['101'] }, { name: 'a', rooms: ['102'] }] }, /There is a zone named a already/]]) {
    const r = await call('takeoff', { action: 'zones', ...args });
    check(!r.ok && re.test(r.error), `refused: ${JSON.stringify(args).slice(0, 60)} (${(r.error || '').slice(0, 70)})`);
  }
  const clear = await call('takeoff', { action: 'zones', zones: [] });
  check(clear.ok && clear.result.zones.length === 0, 'zones [] takes them all out');
  const errs = h.logs.filter((l) => l.startsWith('[pageerror]') || /\[error\]/.test(l));
  check(!errs.length, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' / ')}` : ''}`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
