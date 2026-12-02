// TAKEOFF's scope tags in PROPERTIES (the e-hub batch, src/takeoff/scopes.js): the SCOPE section (folded at first, opened
// by its head and kept open) of one picked duct
// line (its drawing greyed from the takeoff's sheet, the words AlmostCAM uses), a tag typed goes on the line as one undo
// step, Escape puts the box back, several picked take one tag at once ("varies" where they differ), a box emptied takes
// the item's own tag off, the takeoff tool reads them back; the CSV carries them.
import fs from 'node:fs';
import { launch } from './harness.mjs';

const SAMPLE = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-sample.json', import.meta.url), 'utf8'));
const h = await launch();
const { page, check } = h;
const wait = (ms) => page.waitForTimeout(ms);
const ws = (fn, arg) => page.evaluate(fn, arg);
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const scopeRows = () => ws(() => {
  const g = [...document.querySelectorAll('#takeoff-props .dgroup')].find((x) => x.querySelector('.dgroup-head')?.textContent.trim() === 'SCOPE');
  return [...(g?.querySelectorAll('.drow') || [])].map((r) => { const i = r.querySelector('input'); return { label: r.querySelector('label').textContent, value: i.value, ph: i.placeholder }; });
});
const typeInto = async (label, text) => {
  const sel = `#takeoff-props input[aria-label="${label}"]`;
  await page.click(sel, { clickCount: 3 });
  if (text) await page.keyboard.type(text);
  else await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  await wait(300);
};
const scopeOfRun = (id) => ws((id) => window.jdcad.takeoffWs.job.runs.find((r) => r.id === id)?.scope || null, id);
const pick = (ids) => ws((ids) => window.jdcad.takeoffWs.mod.setPicks(ids.map((id) => ({ key: `run:${id}`, ref: { run: id, kind: 'line' } }))), ids);

try {
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(400);
  let r = await call('takeoff', { action: 'load', takeoff: SAMPLE, play: false });
  check(r.ok, `load the sample${r.ok ? '' : `: ${r.error}`}`);
  r = await call('takeoff', { action: 'all' });
  check(r.ok, 'build it all');
  await wait(400);

  // one duct line
  await pick(['SA-M']);
  await wait(300);
  const scopeGroup = () => ws(() => { const g = [...document.querySelectorAll('#takeoff-props .dgroup')].find((x) => x.querySelector('.dgroup-head')?.textContent.trim() === 'SCOPE'); return g ? { folded: g.classList.contains('collapsed') } : null; });
  check((await scopeGroup())?.folded === true, 'SCOPE is there, folded (the panel as short as it was)');
  await ws(() => [...document.querySelectorAll('#takeoff-props .dgroup-head')].find((x) => x.textContent.trim() === 'SCOPE').click());
  await wait(200);
  check((await scopeGroup())?.folded === false, 'a click on its head opens it');
  let rows = await scopeRows();
  check(JSON.stringify(rows.map((x) => x.label)) === '["Drawing","Floor","Change order","User 1","User 2"]', `SCOPE: AlmostCAM's words, the system being DUCT LINE's one System field (${rows.map((x) => x.label)})`);
  check(rows[0]?.value === '' && rows[0]?.ph === 'M-101', `its drawing greyed from the takeoff's sheet (${JSON.stringify(rows[0])})`);
  await h.shot('41-scope-one');
  const undo0 = await ws(() => window.jdcad.doc.history.undoStack.length);
  await typeInto('Floor', 'Level 2');
  check(JSON.stringify(await scopeOfRun('SA-M')) === '{"floor":"Level 2"}', `Floor typed: on the line (${JSON.stringify(await scopeOfRun('SA-M'))})`);
  check(await ws(() => window.jdcad.doc.history.undoStack.length) === undo0 + 1, 'one undo step');
  check((await scopeRows())[1]?.value === 'Level 2', 'the box shows it');
  // Escape puts the box back
  await page.click('#takeoff-props input[aria-label="User 1"]');
  await page.keyboard.type('scrap');
  await page.keyboard.press('Escape');
  await wait(200);
  check((await scopeRows())[3]?.value === '' && !(await scopeOfRun('SA-M')).user1, 'Escape: nothing typed is kept');
  // Undo
  await page.mouse.click(5, 500).catch(() => {});
  await ws(() => window.jdcad.undo());
  await wait(400);
  check(!(await scopeOfRun('SA-M'))?.floor, 'Undo takes the floor off');
  await ws(() => window.jdcad.redo());
  await wait(400);
  check((await scopeOfRun('SA-M'))?.floor === 'Level 2', 'Redo puts it back');

  // several: one change order on all of them
  await pick(['SA-M', 'RA-M']);
  await wait(300);
  check((await scopeGroup())?.folded === false, 'it stays open for the next pick');
  rows = await scopeRows();
  check(rows[1]?.value === '' && rows[1]?.ph === 'varies', `two picked: Floor "varies" (${JSON.stringify(rows[1])})`);
  await h.shot('41-scope-many');
  await typeInto('Change order', 'CO-7');
  check((await scopeOfRun('SA-M'))?.change_order === 'CO-7' && (await scopeOfRun('RA-M'))?.change_order === 'CO-7', 'Change order typed once: on both lines');
  check((await scopeRows())[2]?.value === 'CO-7', 'the box shows the tag they share');
  // a box emptied takes the own tag off
  await pick(['SA-M']);
  await wait(300);
  await typeInto('Floor', '');
  check(!(await scopeOfRun('SA-M'))?.floor && (await scopeOfRun('SA-M'))?.change_order === 'CO-7', 'Floor emptied: its own floor is gone, the change order stays');

  // the line's one System: the air system's word, the shop's own words, an air system typed
  const sysBox = () => ws(() => { const i = document.querySelector('#takeoff-props .drow input[aria-label="System"]'); return i ? { value: i.value, list: i.getAttribute('list'), n: document.querySelectorAll('#takeoff-props .drow input[aria-label="System"]').length } : null; });
  let sb = await sysBox();
  check(sb?.n === 1 && sb.value === 'Supply' && sb.list === 'tk-systems', `one System field, the air system's word (${JSON.stringify(sb)})`);
  await typeInto('System', 'AHU-1 supply');
  check((await scopeOfRun('SA-M'))?.system === 'AHU-1 supply' && await ws(() => window.jdcad.takeoffWs.job.runs.find((r) => r.id === 'SA-M').sys) === 'SA', 'own words: the line\'s system for AlmostCAM, its air system as it was');
  await typeInto('System', 'Return');
  let st = await ws(() => { const r = window.jdcad.takeoffWs.job.runs.find((x) => x.id === 'SA-M'); return { sys: r.sys, own: r.scope?.system, bad: document.querySelector('#takeoff-props input[aria-label="System"]')?.classList.contains('bad'), toast: [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' / ') }; });
  check(st.sys === 'SA' && st.own === 'AHU-1 supply' && st.bad && /break the takeoff/.test(st.toast), `"Return" refused as the select refused it: its supply branches tap it (${JSON.stringify(st)})`);
  await typeInto('System', 'supply');
  st = await ws(() => { const r = window.jdcad.takeoffWs.job.runs.find((x) => x.id === 'SA-M'); return { sys: r.sys, own: r.scope?.system ?? null, box: document.querySelector('#takeoff-props input[aria-label="System"]')?.value }; });
  check(st.sys === 'SA' && st.own === null && st.box === 'Supply', `"supply" typed: the air system's word, the own words gone (${JSON.stringify(st)})`);
  await ws(() => window.jdcad.undo());
  await ws(() => window.jdcad.undo());
  await wait(400);
  sb = await sysBox();
  check(sb?.value === 'Supply', `two undos: Supply again (${sb?.value})`);
  await ws(() => window.jdcad.redo());
  await wait(300);
  check((await sysBox())?.value === 'AHU-1 supply', 'Redo: the own words again');
  await ws(() => window.jdcad.undo());
  await wait(300);

  // a duct line and an air device picked: only what both have (no Size, Bottom, Top; SCOPE's one System)
  await ws(() => window.jdcad.takeoffWs.mod.setPicks([{ key: 'run:SA-M', ref: { run: 'SA-M', kind: 'line' } }, { key: 'terminal:D1', ref: { terminal: 'D1', part: 'device' } }]));
  await wait(300);
  const labels = await ws(() => [...document.querySelectorAll('#takeoff-props .drow > label')].map((l) => l.textContent));
  check(!labels.some((l) => ['Size', 'Bottom', 'Top'].includes(l)) && labels.filter((l) => l === 'System').length === 1 && labels.includes('Floor'), `a duct and a diffuser picked: only the fields both have, one System (${labels})`);

  // the tool reads them back; the CSV carries them
  r = await call('takeoff', { action: 'pieces', item: 'run:RA-M' });
  check(r.ok && r.result.scope?.change_order === 'CO-7' && r.result.scope.drawing === 'M-101', `the takeoff tool reads the line's scope back (${JSON.stringify(r.ok ? r.result.scope : r.error)})`);
  const csv = await ws(() => window.jdcad.takeoffWs.csvText());
  const head = csv.split('\n').find((l) => /Change order/.test(l)) || '';
  check(head.startsWith('Item,What,System,') && !/Scope system/.test(head) && /CO-7/.test(csv), `the takeoff list (CSV) has the scope columns and the change order (${head.slice(0, 160)})`);
} finally {
  console.log('logs:', h.logs.join('\n') || '(none)');
  h.check(h.logs.length === 0, 'no console errors or warnings');
  await h.close();
}
