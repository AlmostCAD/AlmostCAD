// Several designs open at once (0.112.0), as a person works them: two made-up designs (a plate and a bracket) open in
// tabs of their own (the lone untouched Untitled gives way to the first); each is edited, and switching keeps each one's
// own bodies, undo history, camera, workspace and unsaved mark; a drawing of each shows as "<design> - <drawing>" right
// after its design, and its tab brings it up (from the other design too); Ctrl+PageDown / Ctrl+PageUp go along the
// tabs; opening a file already open brings its tab up; Ctrl+W with Save (a design never saved: Save As) and with Don't
// Save; the x of a drawing tab closes only it; File > New Design / the "+" tab add a tab; Close All Designs leaves one
// fresh Untitled; the switch times on bigger made-up models; the AI tool's list / switch / close; no console errors.
//   node e2e/flow119.mjs        (needs `node build.mjs` first)
import fs from 'node:fs';
import { launch } from './harness.mjs';

const SAMPLE = JSON.parse(fs.readFileSync(new URL('../test/fixtures/takeoff-sample.json', import.meta.url), 'utf8'));

const h = await launch({ width: 1400, height: 860 });
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const idle = async () => { await page.waitForFunction(() => !window.jdcad.docSwitch && !window.jdcad._switching, null, { timeout: 60000 }); await settle(); };
const tabs = () => page.evaluate(() => [...document.querySelectorAll('#appbar .ab-tabs .doc-tab')].map((t) => `${t.querySelector('.dt-name').textContent}${t.classList.contains('inactive') ? '' : ' [on]'}`));
const state = () => page.evaluate(() => {
  const a = window.jdcad;
  return { name: a.doc.name, dirty: a.doc.dirty, n: a.docs.length, ws: a.workspace, bodies: [...a.vp.bodies.keys()].map((id) => a.doc.bodyState(id).name || a.vp.bodies.get(id).name).sort(), feats: a.doc.features.map((f) => f.name), undo: a.doc.history.undoStack.length, redo: a.doc.history.redoStack.length };
});
const clickTab = async (text) => {
  const loc = page.locator('#appbar .ab-tabs .doc-tab').filter({ has: page.locator(`.dt-name:text-is("${text}")`) });
  await loc.first().click();
  await idle();
};
const press = async (key) => { await page.evaluate(() => window.jdcad.vp.dom.focus()); await page.keyboard.press(key); await page.waitForTimeout(150); await idle(); };
const answer = async (label) => {
  await page.waitForSelector('.modal .modal-foot button', { timeout: 10000 });
  const q = await page.evaluate(() => document.querySelector('.modal .modal-body')?.textContent || '');
  await page.locator('.modal .modal-foot button', { hasText: label }).first().click();
  return q;
};
const downloads = [];
page.on('download', (d) => downloads.push(d.suggestedFilename()));

try {
  // ---------------------------------------------------------------- one Untitled at the start
  check(JSON.stringify(await tabs()) === '["Untitled [on]"]', `one tab at the start: Untitled (${await tabs()})`);
  const plus = await page.evaluate(() => !!document.querySelector('#appbar .ab-tabs .dt-add'));
  check(plus, 'the "+" tab is there');

  // ---------------------------------------------------------------- the first design: the plate (Untitled gives way)
  await ok('document', { action: 'new', name: 'Plate' }, 'a new design named Plate');
  await idle();
  let t = await tabs();
  check(JSON.stringify(t) === '["Plate [on]"]', `the untouched Untitled gave way to it (${t})`);
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [0, 0], size: [12, 8] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1/2 in', op: 'new' } }, 'the plate');
  await ok('rename', { body: 'Body1', name: 'Plate Body' });
  await ok('set_view', { view: 'top' });
  const plateCam = await page.evaluate(() => ({ yaw: window.jdcad.vp.nav.yaw, pitch: window.jdcad.vp.nav.pitch, dist: window.jdcad.vp.nav.dist }));
  const plate = await state();
  check(plate.dirty && plate.bodies.includes('Plate Body') && plate.undo >= 3, `the plate: unsaved, its body, its undo steps (${JSON.stringify(plate)})`);
  t = await tabs();
  check(t[0] === 'Plate* [on]', `its tab shows the unsaved mark (${t})`);

  // ---------------------------------------------------------------- the second: File > New Design adds a tab
  await page.click('#appbar .ab-btn:has-text("File")');
  await page.locator('.menu .menu-item', { hasText: 'New Design' }).first().click();
  await idle();
  t = await tabs();
  check(JSON.stringify(t) === '["Plate*","Untitled [on]"]', `File > New Design: a tab of its own after the plate (${t})`);
  check((await state()).bodies.length === 0, 'the new design shows nothing of the plate');
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'b', corner: [0, 0], size: [4, 4] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '6 in', op: 'new' } }, 'the bracket block');
  await ok('rename', { body: 'Body1', name: 'Bracket Body' });
  await page.evaluate(() => window.jdcad.editState('Rename design', (d) => { d.data.name = 'Bracket'; }));
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '2 in', op: 'new' } }, 'a second block');
  await ok('set_view', { view: 'iso' });
  await page.evaluate(() => window.jdcad.undo());
  await settle();
  const bracket = await state();
  check(bracket.name === 'Bracket' && bracket.redo === 1 && bracket.bodies.includes('Bracket Body') && !bracket.bodies.includes('Plate Body'), `the bracket: its own bodies, one redo waiting (${JSON.stringify(bracket)})`);

  // ---------------------------------------------------------------- switch by clicking the tabs
  await clickTab('Plate*');
  let s = await state();
  check(s.name === 'Plate' && JSON.stringify(s.bodies) === JSON.stringify(plate.bodies) && s.undo === plate.undo && s.redo === 0 && s.dirty, `the plate's tab: its bodies, undo steps and unsaved mark came back (${JSON.stringify(s)})`);
  const cam = await page.evaluate(() => ({ yaw: window.jdcad.vp.nav.yaw, pitch: window.jdcad.vp.nav.pitch, dist: window.jdcad.vp.nav.dist }));
  check(Math.abs(cam.pitch - plateCam.pitch) < 1e-6 && Math.abs(cam.dist - plateCam.dist) < 1e-6, `and its camera (top view) (${JSON.stringify(cam)} vs ${JSON.stringify(plateCam)})`);
  check(await page.evaluate(() => document.title) === 'Plate* - AlmostCAD', `the window title is the tab's (${await page.evaluate(() => document.title)})`);
  check(await page.evaluate(() => typeof window.jdcad.lastSwitchMs === 'number'), `the switch took ${await page.evaluate(() => window.jdcad.lastSwitchMs)} ms`);
  // undo in one design never touches the other
  await page.evaluate(() => window.jdcad.undo());
  await settle();
  s = await state();
  check(s.undo === plate.undo - 1 && s.redo === 1, `Undo on the plate takes back its own last step (${s.undo} / ${s.redo})`);
  await page.evaluate(() => window.jdcad.redo());
  await settle();
  await clickTab('Bracket*');
  s = await state();
  check(s.name === 'Bracket' && s.redo === 1 && s.undo === bracket.undo && s.bodies.includes('Bracket Body'), `the bracket's tab: its own history untouched (${JSON.stringify(s)})`);
  await page.evaluate(() => window.jdcad.redo());
  await settle();
  check((await state()).redo === 0, 'its redo still works');

  // ---------------------------------------------------------------- a workspace and a sketch stay with their design
  await page.evaluate(() => window.jdcad.setWorkspace('render'));
  await idle();
  await clickTab('Plate*');
  check((await state()).ws === 'design', 'the plate opens in DESIGN, where it was left');
  // a sketch open on the plate is finished before the switch (as Finish Sketch): what was drawn in it is kept
  await page.evaluate(() => { const a = window.jdcad; return a.editSketch(a.doc.features.find((f) => f.name === 'Sketch1').id); });
  await page.waitForFunction(() => window.jdcad.mode === 'sketch', null, { timeout: 20000 });
  await page.evaluate(() => { window.__undoBefore = window.jdcad.doc.history.undoStack.length; });
  await clickTab('Bracket*');
  s = await state();
  check(s.ws === 'render', `the bracket comes back in RENDER (${s.ws})`);
  check(await page.evaluate(() => window.jdcad.mode === 'model' && !window.jdcad.command), 'no command or sketch left running');
  await page.evaluate(() => window.jdcad.setWorkspace('design'));
  await idle();

  // ---------------------------------------------------------------- a drawing of each: "<design> - <drawing>" tabs
  for (const name of ['Bracket*', 'Plate*']) {
    await clickTab(name);
    await page.evaluate(() => window.jdcad.automation.call('create_drawing', { bodies: 'all' }));
    await page.waitForFunction(() => window.jdcad.workspace === 'drawing', null, { timeout: 60000 }).catch(() => {});
    await idle();
  }
  t = await tabs();
  const dTabs = t.filter((x) => / - /.test(x));
  check(dTabs.length === 2 && t.indexOf(dTabs.find((x) => x.startsWith('Bracket - '))) === t.indexOf('Bracket*') + 1 && t.indexOf(dTabs.find((x) => x.startsWith('Plate - '))) === t.indexOf(t.find((x) => x.startsWith('Plate*'))) + 1, `each drawing's tab right after its design (${t})`);
  check(t.find((x) => x.startsWith('Plate - '))?.endsWith('[on]'), `the plate's drawing is the tab shown (${t})`);
  // the bracket's drawing tab, from the plate's drawing: that design and that drawing come up
  const bdTab = dTabs.find((x) => x.startsWith('Bracket - ')).replace(' [on]', '');
  await clickTab(bdTab);
  s = await state();
  check(s.name === 'Bracket' && s.ws === 'drawing', `the bracket's drawing tab brings the bracket's drawing up (${s.name}, ${s.ws})`);
  check(await page.evaluate(() => document.title) === `${bdTab} - AlmostCAD` && /\*$/.test(bdTab), `the window title is the drawing tab's (${await page.evaluate(() => document.title)})`);
  t = await tabs();
  check(t.find((x) => x.startsWith('Bracket - '))?.endsWith('[on]') && t.includes('Bracket*'), `its tab is the one shown (${t})`);
  // the bracket's model tab: DESIGN with its bodies
  await clickTab('Bracket*');
  s = await state();
  check(s.ws === 'design' && s.bodies.includes('Bracket Body'), `the bracket's own tab: the model in DESIGN (${s.ws})`);

  // ---------------------------------------------------------------- Ctrl+PageDown / Ctrl+PageUp along the tabs
  const order = (await tabs()).map((x) => x.replace(' [on]', ''));
  const at = order.indexOf('Bracket*');
  await press('Control+PageDown');
  t = await tabs();
  check(t[(at + 1) % t.length].endsWith('[on]'), `Ctrl+PageDown: the next tab (${t})`);
  await press('Control+PageUp');
  t = await tabs();
  check(t[at].endsWith('[on]'), `Ctrl+PageUp: back (${t})`);

  // ---------------------------------------------------------------- a drawing tab's x closes only that drawing
  const pdName = order.find((x) => x.startsWith('Plate - '));
  await page.locator('#appbar .doc-tab').filter({ has: page.locator(`.dt-name:text-is("${pdName}")`) }).locator('.dt-close').click();
  await idle();
  t = await tabs();
  check(!t.some((x) => x.startsWith('Plate - ')) && t.some((x) => x.startsWith('Plate*')), `the drawing tab's x: the drawing tab goes, the plate stays (${t})`);

  // ---------------------------------------------------------------- opening a file that is open brings its tab up
  const saved = await page.evaluate(async () => {
    const a = window.jdcad;
    const d = a.docs.find((x) => x.name === 'Bracket');
    d.path = 'C:\\Users\\me\\Jobs\\Bracket.ac3d';
    return d.serialize();
  });
  await clickTab('Plate*');
  await page.evaluate((text) => window.jdcad.openDocument({ text, name: 'Bracket.ac3d', path: 'c:/users/me/jobs/bracket.ac3d' }), saved);
  await idle();
  s = await state();
  t = await tabs();
  check(s.name === 'Bracket' && s.n === 2 && t.filter((x) => x.startsWith('Bracket*')).length === 1, `opening the bracket's file again brings its tab up, not a second one (${t})`);
  await page.locator('#appbar .doc-tab').filter({ has: page.locator('.dt-name:text-is("Bracket*")') }).locator('.dt-name').hover();
  await page.waitForFunction(() => /Bracket/.test(document.querySelector('#tooltip.show')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
  const tip = await page.evaluate(() => document.querySelector('#tooltip.show')?.textContent || '');
  await page.mouse.move(700, 500);
  check(/Bracket/.test(tip) && /Jobs/.test(tip), `the tab's tooltip: its full name and path (${tip.slice(0, 120)})`);

  // ---------------------------------------------------------------- Ctrl+W with Save (the bracket has a file)
  const n0 = downloads.length;
  await page.evaluate(() => window.jdcad.vp.dom.focus());
  await page.keyboard.press('Control+w');
  const q1 = await answer('Save');
  await idle();
  await page.waitForTimeout(300);
  t = await tabs();
  s = await state();
  check(/Save changes to "Bracket"\?/.test(q1), `Ctrl+W asks once (${q1})`);
  check(!t.some((x) => x.startsWith('Bracket')) && s.name === 'Plate' && s.n === 1, `Save: the bracket and its drawing tab close, the plate comes up (${t})`);
  check(downloads.length === n0 + 1, `and it was saved (${downloads.slice(n0).join(', ')})`);
  check(s.bodies.includes('Plate Body') && !s.bodies.includes('Bracket Body'), 'nothing of the bracket stays on the screen');

  // ---------------------------------------------------------------- the "+" tab, then Ctrl+W with Don't Save
  await page.click('#appbar .ab-tabs .dt-add');
  await idle();
  t = await tabs();
  check(JSON.stringify(t) === '["Plate*","Untitled [on]"]', `the "+" tab: a new design (${t})`);
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'circle', id: 'c', center: [0, 0], diameter: 3 }] }, 'a change in it');
  await page.evaluate(() => window.jdcad.vp.dom.focus());
  await page.keyboard.press('Control+w');
  const q2 = await answer("Don't Save");
  await idle();
  t = await tabs();
  check(/Save changes to "Untitled"\?/.test(q2) && JSON.stringify(t) === '["Plate* [on]"]', `Don't Save: it closes, the plate comes up (${q2} / ${t})`);

  // ---------------------------------------------------------------- middle-click closes a tab; Cancel keeps it
  await page.click('#appbar .ab-tabs .dt-add');
  await idle();
  await page.locator('#appbar .doc-tab').filter({ has: page.locator('.dt-name:text-is("Plate*")') }).click({ button: 'middle' });
  await answer('Cancel');
  await idle();
  t = await tabs();
  check(JSON.stringify(t) === '["Plate*","Untitled [on]"]', `a middle-click asks; Cancel keeps the plate open (${t})`);

  // ---------------------------------------------------------------- the AI tool: list / switch / close
  const list = await ok('document', { action: 'list' });
  check(list?.documents?.length === 2 && list.documents.find((d) => d.active)?.name === 'Untitled' && list.documents.find((d) => d.name === 'Plate')?.unsaved_changes === true, `document list (${JSON.stringify(list?.documents)})`);
  const gs = await ok('get_state', {});
  check(gs?.documents?.length === 2 && gs.document.name === 'Untitled', 'get_state: documents beside the active document');
  await ok('document', { action: 'switch', name: 'Plate' }, 'switch to the plate by name');
  check((await state()).name === 'Plate', 'the plate is the active design');
  const refused = await call('document', { action: 'close' });
  check(!refused.ok && /unsaved changes/.test(refused.error), `close refuses unsaved changes without save / discard_unsaved (${refused.error})`);
  await ok('document', { action: 'switch', id: list.documents.find((d) => d.name === 'Untitled').id }, 'switch by id');

  // ---------------------------------------------------------------- camera and browser tree: each design its own
  await ok('set_view', { view: 'front' }, 'the Untitled design seen from the front');
  const untCam = await page.evaluate(() => ({ pitch: window.jdcad.vp.nav.pitch, yaw: window.jdcad.vp.nav.yaw }));
  check((await page.evaluate(() => window.jdcad.browser.open.origin)) === false, 'its browser shows the Origin folded');
  await clickTab('Plate*');
  let cam2 = await page.evaluate(() => ({ pitch: window.jdcad.vp.nav.pitch, yaw: window.jdcad.vp.nav.yaw }));
  check(Math.abs(cam2.pitch - plateCam.pitch) < 1e-6 && Math.abs(cam2.pitch - untCam.pitch) > 0.1, `the plate keeps its top view, not the other's front (${JSON.stringify(cam2)} / ${JSON.stringify(untCam)})`);
  await page.evaluate(() => { const b = window.jdcad.browser; b.open.origin = true; b.render(); });
  await clickTab('Untitled');
  cam2 = await page.evaluate(() => ({ pitch: window.jdcad.vp.nav.pitch, yaw: window.jdcad.vp.nav.yaw }));
  check(Math.abs(cam2.pitch - untCam.pitch) < 1e-6 && Math.abs(cam2.yaw - untCam.yaw) < 1e-6, 'the Untitled design comes back seen from the front');
  check((await page.evaluate(() => window.jdcad.browser.open.origin)) === false, 'and its Origin folded, as it was left there');
  await clickTab('Plate*');
  check((await page.evaluate(() => window.jdcad.browser.open.origin)) === true, 'the plate\'s Origin unfolded, as it was left there');

  // ---------------------------------------------------------------- a takeoff stays with its design
  await ok('document', { action: 'new', name: 'Takeoff Job' }, 'a design for a takeoff');
  await ok('takeoff', { action: 'load', takeoff: SAMPLE, play: false }, 'its takeoff');
  await idle();
  const tk = () => page.evaluate(() => { const a = window.jdcad; return { ws: a.workspace, job: a.doc.data.takeoff?.job?.name ?? null, runs: a.doc.data.takeoff?.job?.runs?.length || 0, shown: a.takeoffWs?.job?.runs?.length || 0 }; });
  const tk1 = await tk();
  check(tk1.ws === 'takeoff' && tk1.runs > 0, `the takeoff in TAKEOFF (${JSON.stringify(tk1)})`);
  await clickTab('Plate*');
  const tkP = await tk();
  check(tkP.job === null && tkP.ws === 'design' && tkP.shown === 0, `the plate's tab: no takeoff, DESIGN (${JSON.stringify(tkP)})`);
  await clickTab((await tabs()).find((x) => x.startsWith('Takeoff Job')).replace(' [on]', ''));
  const tk2 = await tk();
  check(tk2.ws === 'takeoff' && tk2.job === tk1.job && tk2.runs === tk1.runs && tk2.shown === tk1.shown, `back on its tab: the same takeoff in TAKEOFF (${JSON.stringify(tk2)})`);

  // ---------------------------------------------------------------- a design file dropped on the window: a tab of its own
  const dropText = await page.evaluate(async () => { const a = window.jdcad; const D = a.doc.constructor; const d = new D(); d.data.name = 'Dropped Part'; return d.serialize(); });
  const nBefore = (await tabs()).length;
  await page.evaluate((text) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], 'Dropped Part.ac3d', { type: 'application/json' }));
    const target = document.getElementById('canvas-wrap');
    target.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
    target.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, dropText);
  await page.waitForFunction(() => window.jdcad.doc.name === 'Dropped Part', null, { timeout: 20000 }).catch(() => {});
  await idle();
  t = await tabs();
  check(t.length === nBefore + 1 && t[t.length - 1] === 'Dropped Part [on]', `a dropped design opens in a tab of its own (${t})`);

  // ---------------------------------------------------------------- a tooltip goes when its tab is clicked
  await page.locator('#appbar .doc-tab').filter({ has: page.locator('.dt-name:text-is("Plate*")') }).locator('.dt-name').hover();
  await page.waitForFunction(() => document.querySelector('#tooltip.show'), null, { timeout: 5000 }).catch(() => {});
  const shownTip = await page.evaluate(() => !!document.querySelector('#tooltip.show'));
  await page.locator('#appbar .doc-tab').filter({ has: page.locator('.dt-name:text-is("Plate*")') }).locator('.dt-name').click();
  await idle();
  await page.waitForTimeout(800);
  const afterTip = await page.evaluate(() => document.querySelector('#tooltip.show')?.textContent || '');
  check(shownTip && !afterTip, `a tab's tooltip goes with the click, it does not stay over the canvas (${shownTip} / ${afterTip})`);
  await page.mouse.move(700, 500);
  const roles = await page.evaluate(() => ({ list: document.querySelector('#appbar .ab-tabs').getAttribute('role'), tabs: [...document.querySelectorAll('#appbar .doc-tab')].map((x) => [x.getAttribute('role'), x.getAttribute('aria-selected')]), x: [...document.querySelectorAll('#appbar .doc-tab .dt-close')].every((b) => b.tagName === 'BUTTON' && !b.title && b.getAttribute('aria-label')), cursor: getComputedStyle(document.querySelector('#appbar .doc-tab.inactive')).cursor }));
  check(roles.list === 'tablist' && roles.tabs.every(([r]) => r === 'tab') && roles.tabs.filter(([, s]) => s === 'true').length === 1 && roles.x && roles.cursor === 'pointer', `the row is a tablist of tabs, one selected; each x a button with its words; a tab not shown takes the pointer (${JSON.stringify(roles)})`);

  // ---------------------------------------------------------------- Ctrl+K lists the tab commands with their words and keys
  const pal = await page.evaluate(async () => { const r = await window.__almostProgram.palette({ kind: 'list' }); const rows = Array.isArray(r) ? r : r?.rows || r?.commands || []; return rows.filter((x) => /^file\.(close|closeAll|next|previous|saveAll)$/.test(x.id)).map((x) => [x.id, x.label, x.keys, x.where]); });
  const pm = Object.fromEntries(pal.map(([id, label, keys, where]) => [id, `${label}|${keys}|${where}`]));
  check(pm['file.close'] === 'Close Tab|Ctrl+W|File menu' && pm['file.closeAll'] === 'Close All Designs||File menu' && pm['file.next'] === 'Next Tab|Ctrl+PageDown|File menu' && pm['file.previous'] === 'Previous Tab|Ctrl+PageUp|File menu' && /^Save All\|\|File menu$/.test(pm['file.saveAll'] || ''), `Ctrl+K: the new rows, words and keys (${JSON.stringify(pm)})`);

  // ---------------------------------------------------------------- the switch time on bigger made-up models
  const times = [];
  for (const [nm, sketches] of [['Grid 30', 1], ['Grid 90', 3]]) {
    await ok('document', { action: 'new', name: nm }, `a design of ${sketches * 30} blocks`);
    for (let k = 0; k < sketches; k++) {
      const geo = [];
      for (let i = 0; i < 30; i++) geo.push({ type: 'rectangle', id: `r${i}`, corner: [(i % 10) * 3, Math.floor(i / 10) * 3 + k * 10], size: [2, 2] });
      await ok('create_sketch', { plane: 'XY', geometry: geo });
      await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: `Sketch${k + 1}` }, d1: `${2 + k} in`, op: 'new' } });
    }
  }
  for (const nm of ['Plate*', 'Grid 30*', 'Grid 90*', 'Plate*', 'Grid 90*']) {
    await clickTab(nm);
    times.push([nm, await page.evaluate(() => window.jdcad.lastSwitchMs), await page.evaluate(() => window.jdcad.lastSwitchShownMs), (await state()).bodies.length]);
  }
  console.log(`SWITCH TIMES ${JSON.stringify(times)}`);
  check(times.every(([, ms, shown]) => ms > 0 && shown !== null && shown < ms), `switch times: the bodies on screen at once, then rebuilt (${times.map(([n, ms, shown, b]) => `${n}: shown in ${shown} ms, rebuilt in ${ms} ms, ${b} bodies`).join('; ')})`);
  // while one is being rebuilt, its kept bodies are its own: the 90 blocks never show on another tab
  await clickTab('Grid 30*');
  const mid = page.evaluate(() => { const a = window.jdcad; return a.activateDoc(a.docs.find((d) => d.name === 'Grid 90')); });
  await page.waitForFunction(() => window.jdcad._switching && window.jdcad.doc.name === 'Grid 90', null, { timeout: 5000, polling: 20 }).catch(() => {});
  const during = await page.evaluate(() => ({ n: window.jdcad.vp.bodies.size, hint: document.getElementById('hint').textContent, blocked: document.getElementById('app').classList.contains('doc-switching'), regen: !!window.jdcad.regen.running }));
  await mid;
  await idle();
  check(during.n === 90 && /^Rebuilding Grid 90…$/.test(during.hint) && during.blocked, `during the switch: Grid 90's own 90 blocks at once, "Rebuilding Grid 90…", edits wait (${JSON.stringify(during)})`);
  check((await state()).bodies.length === 90, 'then its rebuilt bodies');
  await clickTab('Plate*');
  check((await state()).bodies.length === 1, 'back on the plate: its one body, none of the blocks');

  // ---------------------------------------------------------------- File > Open Recent opens into a tab (a stand-in desktop host)
  const recentText = await page.evaluate(() => { const D = window.jdcad.doc.constructor; const d = new D(); d.data.name = 'Recent Bracket'; return d.serialize(); });
  await page.evaluate((text) => {
    const file = { path: 'C:\\Users\\me\\Jobs\\Recent Bracket.ac3d', name: 'Recent Bracket.ac3d', text };
    const own = { getRecent: async () => [{ name: 'Recent Bracket', path: file.path }], openPath: async () => ({ ...file }), getPrefs: async () => ({}), autosaveList: async () => [] };
    window.jdcadHost = new Proxy({}, { get: (_t, k) => own[k] || (async () => null) });
  }, recentText);
  const nRec = (await tabs()).length;
  for (let round = 0; round < 2; round++) {
    await page.click('#appbar .ab-btn:has-text("File")');
    await page.locator('.menu .menu-item', { hasText: 'Open Recent' }).first().hover();
    await page.locator('.menu .menu-item', { hasText: 'Recent Bracket' }).first().click();
    await page.waitForFunction(() => window.jdcad.doc.name === 'Recent Bracket', null, { timeout: 20000 }).catch(() => {});
    await idle();
    t = await tabs();
    check(t.length === nRec + 1 && t.includes('Recent Bracket [on]'), `${round ? 'opened from the recent list again: its tab comes up, no second one' : 'File > Open Recent opens it in a tab of its own'} (${t})`);
    if (!round) await clickTab('Plate*');
  }
  await page.evaluate(() => { delete window.jdcadHost; });

  // ---------------------------------------------------------------- Close All Designs: one fresh Untitled
  await page.click('#appbar .ab-btn:has-text("File")');
  await page.locator('.menu .menu-item', { hasText: 'Close All Designs' }).first().click();
  for (let i = 0; i < 4; i++) {
    const asked = await page.waitForSelector('.modal .modal-foot button', { timeout: 4000 }).catch(() => null);
    if (!asked) break;
    await answer("Don't Save");
  }
  await idle();
  t = await tabs();
  s = await state();
  check(JSON.stringify(t) === '["Untitled [on]"]' && s.bodies.length === 0 && !s.dirty, `Close All Designs: one fresh Untitled (${t})`);

  const errs = h.logs.filter((l) => !/Aborted\(OOM\)|Electron Security Warning|downloadable font/.test(l));
  check(errs.length === 0, `no console errors (${errs.slice(0, 3).join(' | ')})`);
} catch (e) {
  check(false, `driver: ${e.stack || e}`);
} finally {
  await h.close();
}
