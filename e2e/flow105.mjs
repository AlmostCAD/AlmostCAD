// TAKEOFF > CHECK > COORDINATE > Mark Rated Wall… and the Rated walls check (0.104.0), as a user on the made-up sample takeoff
// (test/fixtures/takeoff-sample.json) and a made-up model (a 1 HR wall with a sleeve cut through it across the supply main):
//   - the COORDINATE group has Mark Rated Wall… (its tooltip) and the menu has Rated Walls…; the window with no wall says so
//   - Mark Rated Wall: two clicks on the sheet, the dialog (Rating, Kind, Thickness, Bottom, Top), one undo step; a number that is no
//     number is refused and the dialog stays
//   - CHECKS: the return main through the wall "crosses a 2 HR wall with no fire damper" (an error); picking it shows Add Fire Damper,
//     which puts the damper in (one undo step), the row goes, the passed row "Every duct through a rated wall has its damper" shows;
//     undo brings the row back
//   - a model's wall (Pset_WallCommon FireRating 1 HR) with a sleeve cut through it: the duct through the sleeve is still a
//     crossing; the row says which model; a combination damper answers a fire wall
//   - Rated Walls… lists both walls and the ducts through each with no damper; Edit Wall… / Delete Wall; Preferences > Takeoff
//     Standards > Rated walls
//   - the AI: rated_walls (list, replace), fix_rated, problems kinds rated, refusals; no console errors
import fs from 'node:fs';
import path from 'node:path';
import { launch } from './harness.mjs';
import { Step } from '../test/fixtures/ifcstep.mjs';

const T = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-sample.json', import.meta.url), 'utf8'));
const DIR = path.join(process.env.TMPDIR || '/tmp', 'flow105');
fs.mkdirSync(DIR, { recursive: true });
const IN = 25.4;
/** A wall along Y at x = 400 in, y 500 - 700 in, 6 in thick, 157 in high, rated 1 HR, with a 28 x 20 in sleeve at the supply main's height. */
function modelWall() {
  const s = new Step();
  s.units('mm');
  const o = s.lp();
  const wp = s.lp(o, [400 * IN, 500 * IN, 0], null, [0, 1, 0]);
  const wall = s.el('IFCWALL', 'Corridor wall', wp, [s.extrude(s.rect(200 * IN, 6 * IN, [100 * IN, 0]), 157 * IN)]);
  const op = s.el('IFCOPENINGELEMENT', 'sleeve', s.lp(wp, [100 * IN, 0, 126 * IN], [0, 1, 0], [1, 0, 0]), [s.extrude(s.rect(28 * IN, 20 * IN), 12 * IN, [0, 0, -6 * IN])]);
  s.add('IFCRELVOIDSELEMENT', "'v1'", '$', '$', '$', wall, op);
  const pr = s.add('IFCPROPERTYSINGLEVALUE', "'FireRating'", '$', "IFCLABEL('1 HR')", '$');
  const ps = s.add('IFCPROPERTYSET', "'ps1'", '$', "'Pset_WallCommon'", '$', `(${pr})`);
  s.add('IFCRELDEFINESBYPROPERTIES', "'rp1'", '$', '$', '$', `(${wall})`, ps);
  return s.text();
}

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
  };
}, title);
const press = (title, label) => ws(([t, l]) => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === t); const b = [...m.querySelectorAll('.modal-foot button')].find((x) => x.textContent.trim() === l); b?.click(); return !!b; }, [title, label]);
const field = (title, label) => page.locator('.modal', { has: page.locator('.mh-title', { hasText: new RegExp(`^${title}$`) }) }).locator('.drow', { hasText: label }).locator('input, select');
const rated = () => ws(() => window.jdcad.takeoffWs.problems.filter((p) => p.kind === 'rated').map((p) => ({ key: p.key, sev: p.sev, text: p.text, sub: p.sub, fix: p.fix?.do || p.fix?.refuse || null })));
const settle = async () => { await wait(1700); };
const MAIN = 'RATED WALLS';

try {
  await ws(() => window.jdcad.runCommand('takeoff.open'));
  await wait(400);
  check((await call('takeoff', { action: 'load', takeoff: T, play: false })).ok, 'load the takeoff');
  await call('takeoff', { action: 'all' });
  await settle();
  check((await rated()).length === 0, 'no rated wall: no Rated walls row');

  // the ribbon
  await page.locator('.tb-tab', { hasText: 'CHECK' }).first().click();
  await wait(300);
  await page.locator('.tb-big[data-cmd="takeoff.markWall"]').hover();
  await page.waitForSelector('.tt-title', { state: 'visible', timeout: 5000 }).catch(() => {});
  const where = await ws(() => { const b = document.querySelector('.tb-big[data-cmd="takeoff.markWall"]'); return b ? { group: b.closest('.tb-group')?.querySelector('.tb-group-label')?.textContent.trim(), title: document.querySelector('.tt-title')?.textContent || '', desc: document.querySelector('.tt-desc')?.textContent || '' } : null; });
  check(where?.group === 'COORDINATE' && /^Mark Rated Wall/.test(where.title) && /damper/.test(where.desc), `CHECK has COORDINATE > Mark Rated Wall…, its tooltip saying what it does (${JSON.stringify(where).slice(0, 160)})`);
  await page.mouse.move(5, 5);
  const inMenu = await ws(() => window.jdcad.commands?.has?.('takeoff.ratedWalls') ?? true);
  check(inMenu, 'the Rated Walls… command exists');
  await ws(() => window.jdcad.runCommand('takeoff.ratedWalls'));
  await wait(400);
  let d = await win(MAIN);
  check(!!d && d.buttons.join('|') === 'Edit Wall…|Delete Wall|Close' && d.rows.length === 1 && /No rated wall yet/.test(d.rows[0][0]), `RATED WALLS with none says how to make one (${d?.rows[0]?.[0]?.slice(0, 50)})`);
  await h.shot('flow105-empty');
  await press(MAIN, 'Close');
  await wait(300);

  // Mark Rated Wall…: two clicks (the sheet's point under the cursor is the point asked: planAt stood in for), then the dialog
  const s0 = await steps();
  await ws(() => { const m = window.jdcad.takeoffWs.mod; m.planAt = (x, y) => [x, y]; window.jdcad.runCommand('takeoff.markWall'); });
  await wait(300);
  check(await ws(() => window.jdcad.takeoffWs.mod.tool?.kind === 'wall'), 'Mark Rated Wall starts the wall tool');
  await ws(() => window.jdcad.takeoffWs.mod.tool.click({ x: 200, y: 640 }));
  await ws(() => window.jdcad.takeoffWs.mod.tool.click({ x: 200, y: 706 }));
  await wait(300);
  d = await win('MARK RATED WALL');
  check(d?.labels.join('|') === 'Rating|Kind|Thickness (in)|Bottom (in)|Top (in)', `MARK RATED WALL: Rating, Kind, Thickness, Bottom, Top (${d?.labels.join('|')})`);
  await h.shot('flow105-dialog');
  await field('MARK RATED WALL', 'Rating').fill('2 HR');
  await field('MARK RATED WALL', 'Thickness').fill('abc');
  await press('MARK RATED WALL', 'OK');
  await wait(300);
  check(!!(await win('MARK RATED WALL')) && (await steps()) === s0, 'a thickness that is no number is refused: the dialog stays, nothing changed');
  await field('MARK RATED WALL', 'Thickness').fill('');
  await press('MARK RATED WALL', 'OK');
  await settle();
  check((await steps()) === s0 + 1 && (await undoTop()) === 'Mark rated wall', `one undo step: Mark rated wall (${await undoTop()})`);

  // the browser's Rated Walls folder
  await ws(() => window.jdcad.browser.render());
  await wait(200);
  const brRows = () => ws(() => [...document.querySelectorAll('.tree-row')].map((r) => ({ label: r.querySelector('.tn')?.textContent || '', badge: r.querySelector('.badge, .tb')?.textContent || '' })));
  let tr = await brRows();
  check(tr.some((r) => r.label === 'Rated Walls' && r.badge === '1') && tr.some((r) => r.label === 'W1 · 2 HR · fire'), `the browser: Rated Walls (1) with W1 · 2 HR · fire (${JSON.stringify(tr.filter((r) => /Rated|W1/.test(r.label)))})`);
  await ws(() => { const r = [...document.querySelectorAll('.tree-row')].find((x) => x.querySelector('.tn')?.textContent === 'W1 · 2 HR · fire'); r?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 200, clientY: 300 })); });
  await wait(300);
  const wmenu = await ws(() => [...document.querySelectorAll('.menu .menu-item, .ctx-menu .menu-item')].map((m) => m.textContent.trim()).filter(Boolean));
  check(wmenu.join('|') === 'Hide|Edit…|Delete', `right-click a wall: Edit… and Delete (${wmenu.join('|')})`);
  await h.shot('flow105-browser');
  await page.keyboard.press('Escape');
  await wait(200);
  const wallVis = () => ws(() => { const g = window.jdcad.takeoffWs.models.wallRoot; return g ? g.children.filter((c) => c.name.startsWith('takeoff-rated-wall-')).length : -1; });
  check((await wallVis()) === 1, `the hand-marked wall is in the 3D view (${await wallVis()})`);
  const eyeAt = () => ws(() => { const r = [...document.querySelectorAll('.tree-row')].find((x) => x.querySelector('.tn')?.textContent === 'W1 · 2 HR · fire'); return !!r?.querySelector('.eye, .vis, [class*=eye]'); });
  check(await eyeAt(), 'the wall row has an eye');
  await h.shot('flow105-wall3d');
  const s9 = await steps();
  await ws(() => { const r = [...document.querySelectorAll('.tree-row')].find((x) => x.querySelector('.tn')?.textContent === 'W1 · 2 HR · fire'); (r.querySelector('.eye, .vis, [class*=eye]'))?.click(); });
  await settle();
  check((await wallVis()) === 0 && (await steps()) === s9 + 1 && (await ws(() => window.jdcad.takeoffWs.job.ratedWalls[0].shown)) === false, 'the eye hides it: gone from the view, one undo step, the mark kept');
  await call('undo');
  await settle();
  check((await wallVis()) === 1, 'undo: the wall is back in the view');
  await ws(() => { const r = [...document.querySelectorAll('.tree-row')].find((x) => x.querySelector('.tn')?.textContent === 'W1 · 2 HR · fire'); r?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 200, clientY: 300 })); });
  await wait(300);
  await ws(() => [...document.querySelectorAll('.menu .menu-item, .ctx-menu .menu-item')].find((m) => m.textContent.trim() === 'Delete')?.click());
  await settle();
  check((await steps()) === s0 + 2 && /^Delete rated wall W1/.test(await undoTop()) && (await ws(() => (window.jdcad.takeoffWs.job.ratedWalls || []).length)) === 0, `Delete: one undo step (${await undoTop()})`);
  await call('undo');
  await settle();
  check((await ws(() => (window.jdcad.takeoffWs.job.ratedWalls || []).length)) === 1, 'undo: the wall is back');

  // CHECKS
  let rows = await rated();
  check(rows.length === 1 && rows[0].sev === 'error' && rows[0].text === 'RA-M 20x12 crosses a 2 HR wall with no fire damper' && /^Wall W1, marked by hand: 2 HR, 6" through it/.test(rows[0].sub) && rows[0].fix === 'addDamper', `CHECKS: the return main crosses the 2 HR wall (${JSON.stringify(rows[0])})`);
  await ws(() => window.jdcad.runCommand('takeoff.check'));
  await wait(500);
  await page.locator('#takeoff-panel .sp-check', { hasText: 'crosses a 2 HR wall' }).first().click();
  await wait(500);
  const btn = await ws(() => [...document.querySelectorAll('#takeoff-panel button')].map((b) => b.textContent.trim()).find((t) => /^Add Fire/.test(t)) || null);
  check(btn === 'Add Fire Damper', `picking the row shows its button (${btn})`);
  await h.shot('flow105-row');
  const s1 = await steps();
  await page.locator('#takeoff-panel button', { hasText: 'Add Fire Damper' }).first().click();
  await settle();
  check((await steps()) === s1 + 1 && /^Add fire damper in RA-M/.test(await undoTop()), `Add Fire Damper: one undo step (${await undoTop()})`);
  const acc = await ws(() => window.jdcad.takeoffWs.job.runs.find((r) => r.id === 'RA-M').acc);
  check(acc?.length === 1 && acc[0].type === 'fire_damper' && Math.abs(acc[0].xy[0] - 200) < 1 && Math.abs(acc[0].xy[1] - 672) < 1, `the damper is in RA-M at the wall (${JSON.stringify(acc)})`);
  check((await rated()).length === 0, 'the row is gone');
  const passed = await ws(() => [...document.querySelectorAll('#takeoff-panel .sp-check')].map((r) => r.textContent));
  check(passed.some((t) => /Every duct through a rated wall has its damper/.test(t)), 'the passed row shows');
  await call('undo');
  await settle();
  check((await rated()).length === 1, 'undo: the row is back');
  await call('redo');
  await settle();
  check((await rated()).length === 0, 'redo: the damper again');

  // a model's wall, a sleeve cut through it
  const file = path.join(DIR, 'Rated Model.ifc');
  fs.writeFileSync(file, modelWall());
  const fc = page.waitForEvent('filechooser', { timeout: 10000 });
  await ws(() => { window.jdcad.runCommand('takeoff.loadModel'); });
  await (await fc).setFiles(file);
  await page.waitForFunction(() => window.jdcad.takeoffWs.models.list.length === 1, null, { timeout: 60000 });
  await settle();
  rows = await rated();
  check(rows.length === 1 && rows[0].sev === 'error' && rows[0].text === 'SA-M 20x14 crosses a 1 HR wall with no fire damper' && /^Wall in Rated Model \(Corridor wall\): 1 HR, 6" through it/.test(rows[0].sub), `a model's wall with a sleeve cut: the duct through the sleeve is still a crossing (${JSON.stringify(rows[0])})`);
  await ws(() => window.jdcad.runCommand('takeoff.check'));
  await wait(500);
  await h.shot('flow105-model');
  await ws(() => window.jdcad.runCommand('takeoff.ratedWalls'));
  await wait(400);
  d = await win(MAIN);
  check(d?.rows.length === 2 && d.rows.some((r) => r[0] === 'Corridor wall' && r[1] === 'Rated Model' && r[2] === '1 HR' && r[3] === 'Fire damper' && r[4] === '1 duct') && d.rows.some((r) => r[0] === 'W1' && r[1] === 'marked by hand' && r[2] === '2 HR' && r[4] === 'none'), `RATED WALLS lists both walls (${JSON.stringify(d?.rows)})`);
  await h.shot('flow105-list');
  // a model's wall is not edited here
  await ws(() => [...document.querySelectorAll('.modal tr')].find((r) => r.textContent.startsWith('W1'))?.click());
  await wait(200);
  await h.shot('flow105-picked');
  await ws(() => [...document.querySelectorAll('.modal tr')].find((r) => r.textContent.startsWith('Corridor'))?.click());
  await press(MAIN, 'Edit Wall…');
  await wait(300);
  check(/FireRating/.test(await ws(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join('|'))), 'Edit Wall on a model\'s wall says the rating is the model\'s');
  await ws(() => [...document.querySelectorAll('.modal tr')].find((r) => r.textContent.startsWith('W1'))?.click());
  await press(MAIN, 'Edit Wall…');
  await wait(300);
  const e1 = await field('EDIT RATED WALL', 'Rating').inputValue();
  check(e1 === '2 HR', `Edit Wall opens the mark (${e1})`);
  await field('EDIT RATED WALL', 'Rating').fill('3 HR');
  await field('EDIT RATED WALL', 'Kind').selectOption('both');
  const s2 = await steps();
  await press('EDIT RATED WALL', 'OK');
  await wait(400);
  check((await steps()) === s2 + 1 && (await undoTop()) === 'Rated wall W1', `Edit Wall: one undo step (${await undoTop()})`);
  d = await win(MAIN);
  check(d?.rows.some((r) => r[0] === 'W1' && r[2] === '3 HR' && r[3] === 'Combination fire / smoke damper'), 'the list shows 3 HR, needs a combination damper');
  await press(MAIN, 'Close');
  await wait(300);
  // the long button in the CHECKS panel
  await ws(() => window.jdcad.runCommand('takeoff.check'));
  await wait(500);
  const keep = await ws(() => window.jdcad.takeoffWs.job.ratedWalls.map((w) => ({ id: w.id, a: w.a, b: w.b, rating: w.rating, kind: w.kind })));
  await call('takeoff', { action: 'rated_walls', walls: [...keep, { id: 'W2', a: [360, 560], b: [360, 640], rating: '2 HR', kind: 'both' }] });
  await settle();
  await ws(() => window.jdcad.runCommand('takeoff.check'));
  await wait(500);
  await page.locator('#takeoff-panel .sp-check', { hasText: /SA-M 20x14 crosses a 2 HR fire and smoke wall/ }).first().click();
  await wait(500);
  const cb = await ws(() => { const b = [...document.querySelectorAll('#takeoff-panel button')].find((x) => /Combination/.test(x.textContent)); if (!b) return null; const r = b.getBoundingClientRect(), p = document.querySelector('#takeoff-panel').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), inside: r.left >= p.left - 1 && r.right <= p.right + 1, text: b.textContent.trim() }; });
  check(cb && cb.inside, `the combination button stays inside the panel (${JSON.stringify(cb)})`);
  await h.shot('flow105-combo');
  await call('takeoff', { action: 'rated_walls', walls: keep });
  await settle();

  // Preferences
  await ws(() => window.jdcad.runCommand('takeoff.standards'));
  await wait(600);
  const prefs = await ws(() => [...document.querySelectorAll('.modal h3')].map((x) => x.textContent));
  check(prefs.includes('Rated walls'), `Takeoff Standards has Rated walls (${prefs.join(' / ')})`);
  const ph = await ws(() => ['Walls rated at least (0: every one)', 'Damper may sit from the wall', 'Wall marked by hand: thickness'].map((l) => [...document.querySelectorAll('.modal .drow')].find((x) => x.querySelector('label')?.textContent === l)?.querySelector('input')?.placeholder || null));
  check(ph.join('|') === '0 min (standard)|0" (standard)|6" (standard)', `the rows and their standards (${ph.join('|')})`);
  check(await ws(() => [...document.querySelectorAll('.modal .chk span')].some((x) => /^Rated walls \(/.test(x.textContent) || /^a duct through a rated wall/.test(x.textContent) || /Rated Walls\)/.test(x.textContent))), 'the check list in Preferences names the Rated walls check');
  await ws(() => document.querySelectorAll('.modal h3').forEach((x) => { if (x.textContent === 'Rated walls') x.scrollIntoView(); }));
  await wait(300);
  await h.shot('flow105-prefs');
  await ws(() => { const m = [...document.querySelectorAll('.modal')].find((x) => x.querySelector('.mh-title')?.textContent === 'PREFERENCES'); [...m.querySelectorAll('.modal-foot button')].find((b) => /Cancel/.test(b.textContent.trim()))?.click(); });
  await wait(300);

  // the AI
  const l0 = await call('takeoff', { action: 'rated_walls' });
  check(l0.ok && l0.result.walls.length === 2 && l0.result.crossings.length === 2 && l0.result.walls.find((w) => w.id === 'W1').kind === 'both' && l0.result.walls.find((w) => w.where === 'Rated Model').ducts_without_damper === 1, `the AI: rated_walls lists both walls and the crossings (${JSON.stringify(l0.result).slice(0, 200)})`);
  const pr = await call('takeoff', { action: 'problems', kinds: ['rated'] });
  const key = pr.result?.problems?.[0];
  check(pr.ok && pr.result.problems.length === 2 && pr.result.problems.every((p) => p.kind === 'rated') && pr.result.problems.filter((p) => p.fix === 'fix_rated').length === 1 && pr.result.problems.some((p) => /change its Type/.test(p.detail) === false), 'problems: kind rated; the row with a fix says so (the other is at a damper of the wrong kind)');
  const keys = await rated();
  const s3 = await steps();
  const fx = await call('takeoff', { action: 'fix_rated', key: keys.find((k) => /SA-M/.test(k.text)).key });
  check(fx.ok && fx.result.added === 'fire_damper' && fx.result.line === 'SA-M' && (await steps()) === s3 + 1, `fix_rated puts the damper in, one undo step (${JSON.stringify(fx.result || fx.error)})`);
  const bad = await call('takeoff', { action: 'fix_rated', key: 'rated:nope' });
  check(!bad.ok && /No Rated walls problem/.test(bad.error), `fix_rated with a key it does not have is refused (${bad.error})`);
  const r1 = await call('takeoff', { action: 'rated_walls', walls: [{ id: 'W9', a: [100, 500], b: [100, 560], rating: '1 HR', kind: 'smoke', thickness_in: 8 }] });
  check(r1.ok && r1.result.walls.some((w) => w.id === 'W9' && w.kind === 'smoke' && w.thickness_in === 8) && !r1.result.walls.some((w) => w.id === 'W1'), 'rated_walls with walls replaces the marks by hand');
  for (const [args, re] of [[{ walls: 'x' }, /walls: a list/], [{ walls: [{ a: [0, 0], b: [0, 0], rating: '1 HR' }] }, /less than an inch/], [{ walls: [{ a: [0, 0], b: [10, 0], kind: 'tin' }] }, /fire wall, a smoke barrier or both/]]) {
    const r = await call('takeoff', { action: 'rated_walls', ...args });
    check(!r.ok && re.test(r.error), `refused: ${JSON.stringify(args).slice(0, 60)} (${(r.error || '').slice(0, 70)})`);
  }
  const clear = await call('takeoff', { action: 'rated_walls', walls: [] });
  check(clear.ok && clear.result.walls.length === 1 && clear.result.walls[0].where === 'Rated Model', 'walls [] takes the marks out; the model\'s wall stays');
  const errs = h.logs.filter((l) => l.startsWith('[pageerror]') || /\[error\]/.test(l));
  check(!errs.length, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' / ')}` : ''}`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
