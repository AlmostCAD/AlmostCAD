// TAKEOFF > CHECK > AIR > Pressure Drop, the truer one (0.104.0), as a user on the made-up sample takeoff
// (test/fixtures/takeoff-sample.json):
//   - the window has Altitude (ft), Temperature (°F) and Fittings after System; an old takeoff opens on Rounded values
//     with the same total as before (0.343)
//   - Fittings: Formulas (verify): the total changes, the table lists the fittings on the path with C and where C came from
//     (each formula "(verify)"), one undo step, undone it is 0.343 again
//   - Altitude 5000: the hint names the thinner air, the total falls; one undo step; cleared, standard air again
//   - Save CSV has a row for each fitting
//   - DUCT LINER has Liner face; Preferences > Takeoff Standards has Fitting losses (blank = calculated) and the roughness rows
//   - the AI: takeoff pressure reads (no undo step), air sets (one undo step), refusals; no console errors
import fs from 'node:fs';
import { launch } from './harness.mjs';

const T = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-sample.json', import.meta.url), 'utf8'));
const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const undoTop = () => ws(() => window.jdcad.doc.history.undoStack.at(-1)?.label || '');
const steps = () => ws(() => window.jdcad.doc.history.undoStack.length);
const dlg = () => ws(() => {
  const m = [...document.querySelectorAll('.modal')].find((x) => /PRESSURE DROP/.test(x.querySelector('.mh-title')?.textContent || ''));
  if (!m) return null;
  return {
    labels: [...m.querySelectorAll('.drow label')].map((l) => l.textContent),
    hints: [...m.querySelectorAll('.sl-hint')].map((x) => x.textContent),
    heads: [...m.querySelectorAll('th')].map((x) => x.textContent),
    rows: [...m.querySelectorAll('tr')].filter((r) => r.querySelector('td')).map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent)),
    fit: m.querySelectorAll('select')[1]?.value,
    alt: m.querySelectorAll('input.inp')[0]?.value, temp: m.querySelectorAll('input.inp')[1]?.value,
  };
});
const total = async () => (await dlg()).rows.find((r) => r[0] === 'Total to the farthest device')?.[1];
const setField = async (nth, v) => { const f = page.locator('.modal input.inp').nth(nth); await f.fill(v); await f.dispatchEvent('change'); await wait(500); };

try {
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'load the takeoff');
  await call('takeoff', { action: 'all' });
  await wait(300);
  await ws(() => window.jdcad.runCommand('takeoff.pressure'));
  await wait(500);
  let d = await dlg();
  check(!!d && d.labels.slice(0, 4).join('|') === 'System|Altitude (ft)|Temperature (°F)|Fittings', `the window: System, Altitude, Temperature, Fittings (${d?.labels.join('|')})`);
  check(d.fit === 'rounded' && d.alt === '' && d.temp === '', 'an old takeoff: Rounded values, standard air');
  check(/^Standard air/.test(d.hints[0]), `the air line says standard air (${d.hints[0]})`);
  check((await total()) === '0.343', `the same total as before (${await total()})`);
  await h.shot('flow104-rounded');

  // Fittings: Formulas
  const s0 = await steps();
  await page.locator('.modal select').nth(1).selectOption('formulas');
  await wait(600);
  d = await dlg();
  const tf = await total();
  check(d.rows.some((r) => /^Formula \(/.test(r[3] || '')), `Formulas: the size change worked out by a formula (${tf})`);
  check(d.heads.includes('Fittings on the path') && d.rows.some((r) => /\(verify\)/.test(r[3] || '')), 'the fittings on the path with C and where it came from, each formula (verify)');
  check((await steps()) === s0 + 1 && /^Pressure Drop fittings: formulas/.test(await undoTop()), `one undo step (${await undoTop()})`);
  check((await ws(() => window.jdcad.takeoffWs.job.pressure?.fittings)) === 'formulas', 'kept with the takeoff');
  await h.shot('flow104-formulas');

  // Altitude
  await setField(0, '5000');
  d = await dlg();
  check(/^Air 0\.\d\d\d lb\/ft³, \d\d% of standard air/.test(d.hints[0]), `the hint names the thinner air (${d.hints[0]})`);
  await h.shot('flow104-thin');
  check(Number(await total()) < Number(tf), `thinner air: the total falls (${await total()} < ${tf})`);
  check((await steps()) === s0 + 2 && /^Altitude 5000/.test(await undoTop()), `one undo step (${await undoTop()})`);
  await setField(1, 'abc');
  check((await steps()) === s0 + 2 && (await page.locator('.modal input.inp').nth(1).evaluate((e) => e.classList.contains('bad'))), 'a word in Air temperature is refused');
  await setField(1, '');
  await setField(0, '');
  d = await dlg();
  check(/^Standard air/.test(d.hints[0]) && (await total()) === tf, 'cleared: standard air again, the same total');
  await h.shot('flow104-air');

  // CSV
  const dl = page.waitForEvent('download', { timeout: 15000 });
  await page.locator('.modal .modal-foot button', { hasText: 'Save CSV…' }).click();
  const csv = fs.readFileSync(await (await dl).path(), 'utf8');
  check(/,Critical path,Fitting,C,Where C comes from\r\n/.test(csv) && csv.split('\r\n').filter((l) => /,fitting,/.test(l)).length > 0 && /\(verify\)/.test(csv), 'the CSV has a row for each fitting, with C and its source');
  await page.locator('.modal .modal-foot button', { hasText: 'Close' }).click();
  await wait(300);

  // DUCT LINER's face
  await ws(() => window.jdcad.runCommand('takeoff.liner'));
  await wait(400);
  const face = await ws(() => { const r = [...document.querySelectorAll('.modal .drow')].find((x) => x.querySelector('label')?.textContent === 'Liner face'); return r ? [...r.querySelectorAll('option')].map((o) => o.textContent) : null; });
  check(face?.join('|') === 'Faced (the usual)|Spray-coated: rougher', `DUCT LINER has Liner face (${face})`);
  await page.locator('.modal .drow', { hasText: 'Liner face' }).locator('select').selectOption('sprayed');
  await page.locator('.modal .modal-foot button', { hasText: 'OK' }).click();
  await wait(400);
  check((await ws(() => window.jdcad.takeoffWs.job.spec?.linerFace)) === 'sprayed', 'spray-coated kept with the takeoff');
  await h.shot('flow104-liner');

  // Preferences > Takeoff Standards
  await ws(() => window.jdcad.runCommand('takeoff.standards'));
  await wait(600);
  const prefs = await ws(() => { const m = document.querySelector('.modal'); return [...m.querySelectorAll('h3')].map((x) => x.textContent); });
  check(prefs.includes('Fitting losses (C, blank = calculated)') && prefs.includes('Duct liner'), `Takeoff Standards has Fitting losses (${prefs.join(' / ')})`);
  await ws(() => document.querySelectorAll('.modal h3').forEach((x) => { if (x.textContent.startsWith('Fitting losses')) x.scrollIntoView(); }));
  await wait(300);
  await h.shot('flow104-prefs');
  await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'PREFERENCES'); [...m.querySelectorAll('.modal-foot button')].find((b) => /Cancel|OK/.test(b.textContent.trim()))?.click(); });
  await wait(400);

  // the AI
  const s1 = await steps();
  const r1 = await call('takeoff', { action: 'pressure' });
  check(r1.ok && r1.result.fittings === 'formulas' && r1.result.systems.length === 4 && r1.result.systems[0].path.every((p) => Array.isArray(p.fittings)), `the AI: pressure reads (${r1.result?.systems?.length} systems, fittings ${r1.result?.fittings})`);
  const fit = r1.result.systems.flatMap((s) => s.path.flatMap((p) => p.fittings)).find((f) => f.verify);
  check(fit && typeof fit.c === 'number' && fit.source && fit.method, 'each fitting says its c, where it came from and verify');
  check((await steps()) === s1, 'pressure makes no undo step');
  const r2 = await call('takeoff', { action: 'air', altitude_ft: 3000, temp_f: 80, fittings: 'rounded' });
  check(r2.ok && r2.result.air.altitude_ft === 3000 && r2.result.air.temp_f === 80 && r2.result.fittings === 'rounded' && r2.result.air.density_kg_m3 < 1.2, `the AI: air sets (${JSON.stringify(r2.result?.air)})`);
  check((await steps()) === s1 + 1, 'air is one undo step');
  for (const [args, re] of [[{ altitude_ft: 'high' }, /altitude_ft: a number/], [{ fittings: 'x' }, /fittings: "formulas"/], [{}, /air: give altitude_ft/], [{ altitude_ft: 99999 }, /altitude from -2,000 to 30,000/]]) {
    const r = await call('takeoff', { action: 'air', ...args });
    check(!r.ok && re.test(r.error), `refused: ${JSON.stringify(args)} (${(r.error || '').slice(0, 70)})`);
  }
  const errs = h.logs.filter((l) => l.startsWith('[pageerror]') || /\[error\]/.test(l));
  check(!errs.length, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' / ')}` : ''}`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
