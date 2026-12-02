// Version history (0.113.0 c114v), as a person uses it, in the browser (the browser keeps the versions in its own
// storage, by the file's name; the desktop's versions folder is tested in test/versions.test.mjs):
//   - Preferences > Versions: Versions kept 50, Ask for a description on Save, the versions folder
//   - three Saves of a made-up plate, each asking for its description (Ctrl+S): v1, v2, v3
//   - a design tab's right-click > Version History…: VERSION HISTORY lists v3 (Latest), v2, v1 newest first, each with
//     its picture, words and date; the buttons greyed with why while nothing is picked
//   - Open on v1: a tab "Plate v1", read-only (a lock on its tab): a command that changes it is refused in words, the AI's
//     add_feature too; its plate is v1's
//   - Compare v1 with the latest: COMPARE VERSIONS lists the plate changed and the block added (bodies) and the steps;
//     the viewport shows the two versions (the design's bodies put away), Side by Side moves v1 aside, a row lights its
//     body, Done brings the design back as it was
//   - Make Milestone on v2 (named), Promote v1 (the design takes v1's plate as v4; v3 kept), Delete Version v3 (asks),
//     the latest's Delete greyed with why, Save Copy As… (a file), pruning on Save (milestones kept)
//   - the AI: document versions / open_version / milestone; promote_version refused without the user's word
//   - recovered work saves as a new version ("Recovered unsaved work")
//   - no console errors
import { launch } from './harness.mjs';

const h = await launch({ width: 1400, height: 860 });
const { page, check, near, logs } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const settle = () => page.evaluate(() => window.jdcad.automation.settle());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const toastText = () => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '));
const rows = () => page.evaluate(() => [...document.querySelectorAll('#versions .vh-row')].map((r) => ({
  n: +r.dataset.n, title: r.querySelector('.rec-name').textContent, sub: r.querySelector('.rec-sub').textContent,
  pic: !!r.querySelector('.vh-pic img'), sel: r.classList.contains('sel'), star: !!r.querySelector('.vh-star'),
})));
const btn = (label, panel = '#versions') => page.evaluate(([l, p]) => {
  const b = [...document.querySelectorAll(`${p} .fpanel-foot .btn`)].find((x) => x.textContent.trim() === l);
  return b ? { disabled: b.disabled, title: b.title } : null;
}, [label, panel]);
const press = (label, panel = '#versions') => page.evaluate(([l, p]) => { [...document.querySelectorAll(`${p} .fpanel-foot .btn`)].find((x) => x.textContent.trim() === l).click(); }, [label, panel]);
const pickRow = (n, mod = {}) => page.evaluate(([k, m]) => document.querySelector(`#versions .vh-row[data-n="${k}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: !!m.ctrl })), [n, mod]);
const waitRows = (n) => page.waitForFunction((k) => document.querySelectorAll('#versions .vh-row').length === k, n, { timeout: 30000 });
const modalTitle = () => page.evaluate(() => [...document.querySelectorAll('.modal .mh-title')].pop()?.textContent || null);
const answer = async (text) => {
  await page.waitForSelector('.modal input.inp', { timeout: 10000 });
  await page.evaluate((t) => { const i = [...document.querySelectorAll('.modal input.inp')].pop(); i.value = t; }, text);
  await page.evaluate(() => [...document.querySelectorAll('.modal input.inp')].pop().focus());
  await page.keyboard.press('Enter');
};
const askChoose = async (label) => {
  await page.waitForSelector('.modal .modal-foot .btn', { timeout: 10000 });
  await page.evaluate((l) => [...document.querySelectorAll('.modal .modal-foot .btn')].find((b) => b.textContent.trim() === l).click(), label);
};
const saveKey = async () => { await page.evaluate(() => window.jdcad.vp.dom.focus()); await page.keyboard.press('Control+s'); };
const savedWait = () => page.waitForFunction(() => !window.jdcad.doc.dirty && window.jdcad.doc.path, null, { timeout: 30000 });
const volumes = () => page.evaluate(async () => {
  const a = window.jdcad;
  const out = {};
  for (const id of a.vp.bodies.keys()) out[a.doc.bodyState(id).name] = (await a.kernel.call('massProps', { index: a.doc.marker - 1, bodyId: id })).volume;
  return out;
});

try {
  // downloads (the browser's Save) are accepted and let go
  page.on('download', (d) => { d.cancel().catch(() => {}); });

  // ---------------------------------------------------------------- Preferences > Versions
  await page.evaluate(() => { window.jdcad.runCommand('prefs'); });
  await page.waitForSelector('.modal .prefs-nav', { timeout: 10000 });
  const nav = await page.evaluate(() => [...document.querySelectorAll('.modal .prefs-nav > div')].map((d) => d.textContent.trim()));
  check(nav.at(-1) === 'Versions', `a Versions page in Preferences (${nav.join(', ')})`);
  await page.evaluate(() => [...document.querySelectorAll('.modal .prefs-nav > div')].find((d) => d.textContent.trim() === 'Versions').click());
  const prefsPage = await page.evaluate(() => {
    const pg = document.querySelector('.modal .prefs-page');
    const kept = [...pg.querySelectorAll('.drow')].find((r) => r.querySelector('label')?.textContent === 'Versions kept');
    return { kept: kept?.querySelector('select')?.value, choices: [...(kept?.querySelectorAll('option') || [])].map((o) => o.textContent), ask: pg.querySelector('.chk span')?.textContent, folder: [...pg.querySelectorAll('.drow label')].some((l) => l.textContent === 'Versions folder') };
  });
  check(prefsPage.kept === '50' && prefsPage.choices[0] === 'Off', `Versions kept: 50 by default, Off first (${JSON.stringify(prefsPage)})`);
  check(prefsPage.ask === 'Ask for a description on Save' && prefsPage.folder, 'the question on Save and the versions folder rows');
  await page.evaluate(() => { const c = document.querySelector('.modal .prefs-page .chk input'); c.checked = true; c.dispatchEvent(new Event('change')); });
  await page.evaluate(() => [...document.querySelectorAll('.modal .modal-foot .btn')].find((b) => b.textContent.trim() === 'OK').click());
  await sleep(200);
  check(await page.evaluate(() => window.jdcad.prefs.versions?.ask === true && window.jdcad.prefs.versions.keep === 50), 'OK keeps them');

  // ---------------------------------------------------------------- an unsaved design has no versions yet
  await ok('document', { action: 'new', name: 'Plate' });
  await page.evaluate(() => { window.jdcad.runCommand('file.versions'); });
  await page.waitForSelector('#versions .sl-hint', { timeout: 10000 });
  check(/Save the design to start its version history/.test(await page.evaluate(() => document.querySelector('#versions .sl-hint').textContent)), 'Version History of a design never saved says to save it first');

  // ---------------------------------------------------------------- three Saves, each asked for its words
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'p', corner: [0, 0], size: [8, 5] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1/2 in', op: 'new' } });
  await settle();
  await saveKey();
  await page.waitForSelector('.modal input.inp', { timeout: 10000 });
  check((await modalTitle()) === 'Save version', 'Ctrl+S asks for the version\'s description (Preferences: ask)');
  await answer('First plate');
  await savedWait();
  await waitRows(1);
  let r = await rows();
  check(r.length === 1 && r[0].title === 'v1 · Latest' && /First plate/.test(r[0].sub) && r[0].pic, `the first Save is v1, the latest, with its words and picture (${JSON.stringify(r)})`);
  await ok('edit_feature', { feature: 'Extrude1', inputs: { d1: '1 in' } });
  await settle();
  await saveKey();
  await answer('Thicker');
  await savedWait();
  await waitRows(2);
  await ok('create_sketch', { plane: 'XY', geometry: [{ type: 'rectangle', id: 'b', corner: [12, 0], size: [2, 2] }] });
  await ok('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch2' }, d1: '3 in', op: 'new' } });
  await settle();
  await saveKey();
  await answer('Block added');
  await savedWait();
  await waitRows(3);
  r = await rows();
  check(r.map((x) => x.title).join(' / ') === 'v3 · Latest / v2 / v1', `newest first (${r.map((x) => x.title).join(' / ')})`);
  check(r.every((x) => x.pic) && /Block added/.test(r[0].sub) && /Thicker/.test(r[1].sub) && /Today/.test(r[2].sub), 'each with its picture, words and date');
  check(/Plate · 3 versions/.test(await page.evaluate(() => document.querySelector('#versions .tk-counts').textContent)), 'the counts line names the design and its versions');
  const none = await btn('Open');
  check(none?.disabled && none.title === 'Pick a version first', `nothing picked: Open greyed, saying why (${JSON.stringify(none)})`);

  // ---------------------------------------------------------------- the tab's right-click opens it too
  await page.evaluate(() => { document.querySelector('#versions .fp-btn[title="Close"]').click(); });
  await page.evaluate(() => { const t = document.querySelector('.doc-tab:not(.inactive)'); const b = t.getBoundingClientRect(); t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: b.left + 10, clientY: b.top + 8 })); });
  const menu = await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item .mi-label')].map((m) => m.textContent));
  check(menu.join(',') === 'Version History…,Save,Close Tab', `a design tab's right-click (${menu})`);
  await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item')].find((m) => m.textContent.includes('Version History')).click());
  await waitRows(3);
  check(await page.evaluate(() => getComputedStyle(document.getElementById('versions')).display !== 'none'), 'Version History… from the tab shows the panel');

  // ---------------------------------------------------------------- (0.114.0) the list worked with the keys
  {
    const kstate = () => page.evaluate(() => ({ picked: document.querySelector('#versions .vh-row.sel')?.dataset.n || null, second: document.querySelector('#versions .vh-row.sel2')?.dataset.n || null, focus: document.activeElement?.dataset?.n || null }));
    await page.evaluate(() => document.querySelector('#versions .vh-row[data-n="3"]').focus());
    await page.keyboard.press('Space');
    let k = await kstate();
    check(k.picked === '3' && k.focus === '3', `Space picks the row in focus and keeps the focus on it (${JSON.stringify(k)})`);
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
    k = await kstate();
    check(k.picked === '1' && k.focus === '1', `Down twice picks v1 (${JSON.stringify(k)})`);
    await page.keyboard.press('Home');
    k = await kstate();
    check(k.picked === '3' && k.focus === '3', `Home: the newest (${JSON.stringify(k)})`);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Control+Space');
    k = await kstate();
    check(k.picked === '2' && k.second === '1', `Tab to v1 and Ctrl+Space picks it as Compare's second version (${JSON.stringify(k)})`);
    check((await btn('Compare')).disabled === false, 'two versions picked by the keys: Compare on');
    await page.keyboard.press('Shift+Enter');
    k = await kstate();
    check(k.picked === '2' && k.second === null, `Shift+Enter on it lets the second go again (${JSON.stringify(k)})`);
    const order = await page.evaluate(() => [...document.querySelectorAll('#versions .vh-row, #versions .fpanel-foot .btn')].map((e) => e.tabIndex >= 0 && !e.disabled));
    check(order.slice(3).some(Boolean), 'Tab goes on from the rows to the buttons under the list');
    const icons = await page.evaluate(() => ['Promote', 'Compare'].map((l) => [...document.querySelectorAll('#versions .fpanel-foot .btn')].find((b) => b.textContent.trim() === l)?.querySelector('svg')?.outerHTML || ''));
    check(icons[0] && icons[1] && icons[0] !== icons[1], 'Promote and Compare carry icons of their own');
  }

  // ---------------------------------------------------------------- Open v1, read-only
  await pickRow(1);
  check((await rows()).find((x) => x.n === 1).sel, 'a click picks a row');
  check((await btn('Delete Version')).disabled === false && (await btn('Promote')).disabled === false, 'an older version picked: Promote and Delete Version on');
  await press('Open');
  await page.waitForFunction(() => window.jdcad.doc.name === 'Plate v1' && !window.jdcad.docSwitch, null, { timeout: 60000 });
  await settle();
  const tabs = await page.evaluate(() => [...document.querySelectorAll('.doc-tab')].map((t) => ({ name: t.querySelector('.dt-name').textContent, lock: !!t.querySelector('.dt-ico'), active: !t.classList.contains('inactive') })));
  check(tabs.length === 2 && tabs[1].name === 'Plate v1' && tabs[1].lock && tabs[1].active, `v1 in a tab of its own with a lock (${JSON.stringify(tabs)})`);
  let v = await volumes();
  near(Object.values(v)[0], 8 * 5 * 0.5, 1e-6, 'v1\'s plate is half an inch thick');
  check(Object.keys(v).length === 1, 'v1 has one body');
  await page.evaluate(() => { window.jdcad.runCommand('extrude'); });
  await sleep(300);
  check(!(await page.evaluate(() => window.jdcad.command)) && /older version, open read-only/.test(await toastText()), 'a command that changes it is refused, in words');
  const ai = await call('add_feature', { command: 'extrude', inputs: { profiles: { sketch: 'Sketch1' }, d1: '1 in', op: 'new' } });
  check(!ai.ok && /read-only/.test(ai.error), `the AI's add_feature too (${ai.error})`);
  check((await rows()).find((x) => x.n === 1).sel, 'the panel follows the tab shown: v1 picked');
  // (0.114.0) Delete on the read-only tab: refused in words, nothing thrown
  await page.evaluate(() => { const a = window.jdcad; const id = [...a.vp.bodies.keys()][0]; a.setSelection([{ kind: 'body', bodyId: id, key: `body:${id}` }]); a.vp.dom.focus(); document.querySelectorAll('.toast').forEach((t) => t.remove()); });
  await page.keyboard.press('Delete');
  await sleep(500);
  check(Object.keys(await volumes()).length === 1 && /older version, open read-only/.test(await toastText()), 'Delete on the read-only tab is refused, in words');
  await page.evaluate(() => window.jdcad.setSelection([]));

  // ---------------------------------------------------------------- Compare v1 with the latest
  await page.evaluate(() => [...document.querySelectorAll('.doc-tab .dt-name')].find((t) => t.textContent === 'Plate').click());
  await page.waitForFunction(() => window.jdcad.doc.name === 'Plate' && !window.jdcad.docSwitch, null, { timeout: 60000 });
  await waitRows(3);
  await pickRow(1);
  check((await btn('Compare')).disabled === false, 'v1 picked: Compare (with the latest) on');
  await press('Compare');
  await page.waitForFunction(() => window.jdcad.versionCompare && document.querySelector('#vh-compare .sp-checks'), null, { timeout: 120000 });
  const cmp = await page.evaluate(() => ({
    heads: [...document.querySelectorAll('#vh-compare .dgroup-head')].map((x) => x.textContent),
    rows: [...document.querySelectorAll('#vh-compare .sp-check')].map((x) => x.textContent),
    put: !window.jdcad.vp.groups.bodies.visible, objs: window.jdcad.versionCompare.objs.length,
  }));
  check(cmp.heads[0] === 'BODIES · 2 bodies: 1 added, 1 changed', `the bodies' differences counted (${cmp.heads[0]})`);
  check(cmp.rows.includes('Changed: Body1') && cmp.rows.includes('Added: Body2'), `the plate changed, the block added (${cmp.rows.join(' | ')})`);
  check(cmp.rows.includes('Added: Extrude2') && cmp.rows.includes('Added: Sketch2') && cmp.rows.some((t) => /Changed: Extrude1/.test(t)), 'the steps added and changed');
  check(cmp.put && cmp.objs === 3, `the design put away, the two versions drawn (Overlay: v3's two bodies + v1's plate see-through) (${cmp.objs})`);
  await page.evaluate(() => [...document.querySelectorAll('#vh-compare .vh-mode button')].find((b) => b.textContent === 'Side by Side').click());
  const side = await page.evaluate(() => { const o = window.jdcad.versionCompare.objs; return { n: o.length, aMoved: o.filter((x) => x.which === 'a').every((x) => x.group.position.x < 0) }; });
  check(side.n === 3 && side.aMoved, `Side by Side: both versions whole (v1's plate, v3's plate and block), v1 to the left (${JSON.stringify(side)})`);
  await page.evaluate(() => [...document.querySelectorAll('#vh-compare .sp-check')].find((x) => x.textContent === 'Changed: Body1').click());
  const lit = await page.evaluate(() => { const vc = window.jdcad.versionCompare; return vc.picked?.id && vc.objs.filter((o) => o.id === vc.picked.id).every((o) => o.mesh.material.color.getHex() !== o.color); });
  check(lit, 'a row picked lights its body in both versions');
  const camBefore = await page.evaluate(() => window.jdcad.versionCompare.saved.cam.dist);
  await press('Done', '#vh-compare');
  check(await page.evaluate((d) => !window.jdcad.versionCompare && window.jdcad.vp.groups.bodies.visible && Math.abs(window.jdcad.vp.nav.dist - d) < 1e-9, camBefore), 'Done: the design back as it was (its bodies, the camera)');

  // ---------------------------------------------------------------- Make Milestone, Promote, Delete
  await pickRow(2);
  await press('Make Milestone…'); // (0.114.0: it asks for a name: …)
  check((await modalTitle()) === 'Make milestone', 'Make Milestone asks for its name');
  await answer('Quoted');
  await page.waitForFunction(() => document.querySelector('#versions .vh-row[data-n="2"] .vh-star'), null, { timeout: 10000 });
  check((await rows()).find((x) => x.n === 2).title === 'v2 · Milestone: Quoted', 'v2 starred and named');
  check((await btn('Remove Milestone'))?.disabled === false, 'the button turns to Remove Milestone');
  await pickRow(1);
  // (0.114.0) unsaved changes: refused before it asks
  await page.evaluate(() => { window.jdcad.doc.dirty = true; document.querySelectorAll('.toast').forEach((t) => t.remove()); });
  await press('Promote');
  await sleep(300);
  check(!(await modalTitle()) && /unsaved changes: save or undo them first/.test(await toastText()), `Promote with unsaved changes is refused before it asks (${await toastText()})`);
  await page.evaluate(() => { window.jdcad.doc.dirty = false; });
  await press('Promote');
  check((await modalTitle()) === 'Promote version', 'Promote asks first');
  await askChoose('Promote');
  await waitRows(4);
  await page.waitForFunction(() => !window.jdcad.docSwitch && window.jdcad.doc.name === 'Plate', null, { timeout: 60000 });
  await settle();
  r = await rows();
  check(r[0].title === 'v4 · Latest' && /Promoted from v1/.test(r[0].sub) && r[0].pic, `v1 promoted is v4, the latest, with v1's picture (${r[0].title} ${r[0].sub})`);
  v = await volumes();
  check(Object.keys(v).length === 1, 'the design shown is v1 again');
  near(Object.values(v)[0], 20, 1e-6, 'its plate half an inch thick');
  check(await page.evaluate(() => !window.jdcad.doc.dirty && !window.jdcad.doc.history.canUndo()), 'promoted: saved, nothing to undo');
  const latestDel = await (async () => { await pickRow(4); return btn('Delete Version'); })();
  check(latestDel.disabled && /cannot be deleted/.test(latestDel.title), 'the latest: Delete Version greyed, saying why');
  await pickRow(3);
  await press('Delete Version');
  check((await modalTitle()) === 'Delete version', 'Delete Version asks first');
  await askChoose('Delete');
  await waitRows(3);
  check((await rows()).map((x) => x.n).join(',') === '4,2,1', 'v3 deleted');

  // ---------------------------------------------------------------- Save Copy As…
  await pickRow(2);
  const dl = page.waitForEvent('download', { timeout: 15000 });
  await press('Save Copy As…');
  const d = await dl;
  check(d.suggestedFilename() === 'Plate v2.ac3d', `Save Copy As… writes the version as a design of its own (${d.suggestedFilename()})`);

  // ---------------------------------------------------------------- pruning on Save: milestones stay
  await page.evaluate(() => { window.jdcad.prefs.versions.keep = 1; window.jdcad.prefs.versions.ask = false; });
  await ok('edit_feature', { feature: 'Extrude1', inputs: { d1: '3/4 in' } });
  await saveKey();
  await savedWait();
  await page.waitForFunction(() => document.querySelector('#versions .vh-row')?.dataset.n === '5', null, { timeout: 30000 });
  r = await rows();
  check(r.map((x) => x.n).join(',') === '5,4,2', `kept 1: v4 kept, v1 pruned, v2 a milestone stays (${r.map((x) => x.n)})`);
  await page.evaluate(() => { window.jdcad.prefs.versions.keep = 50; });

  // ---------------------------------------------------------------- the AI
  const list = await ok('document', { action: 'versions' });
  check(list?.latest === 5 && list.versions.map((x) => x.version).join(',') === '5,4,2' && list.versions[2].milestone_name === 'Quoted', `document versions (${JSON.stringify(list?.versions?.map((x) => x.version))})`);
  const ms = await ok('document', { action: 'milestone', version: 'v4', milestone_name: 'Shop issue' });
  check(ms?.milestone_name === 'Shop issue', 'document milestone');
  const pr = await call('document', { action: 'promote_version', version: 2 });
  check(!pr.ok && /user_confirmed: true/.test(pr.error), 'promote_version refused without the user\'s word');
  const op = await ok('document', { action: 'open_version', version: 2 });
  check(op?.read_only === true && op.opened === 'Plate v2' && op.documents.some((x) => x.read_only && x.version === 2), 'document open_version: read-only, said in the document list');
  const sv = await call('document', { action: 'save' });
  check(!sv.ok && /read-only/.test(sv.error), 'the AI cannot save a version opened read-only');
  await ok('document', { action: 'close' });

  // ---------------------------------------------------------------- recovered work saves as a new version
  const text = await page.evaluate(() => window.jdcad.doc.serialize());
  await ok('document', { action: 'close' });
  await page.evaluate(async (t) => {
    // a recovery copy as a crash leaves it (the browser's store, as autosave writes it)
    const o = JSON.parse(t); o.name = 'Plate'; o.id = 'recov1';
    localStorage.setItem('jdcad.autosave.recov1', JSON.stringify({ time: Date.now(), text: JSON.stringify(o), name: 'Plate', path: 'Plate.ac3d' }));
  }, text);
  await page.evaluate(() => { window.jdcad.runCommand('file.recover'); });
  await page.waitForSelector('.rec-modal .rec-row .btn.primary', { timeout: 10000 });
  await page.evaluate(() => document.querySelector('.rec-modal .rec-row .btn.primary').click());
  await page.waitForFunction(() => window.jdcad.doc.name === 'Plate' && window.jdcad.doc.dirty && !window.jdcad.docSwitch, null, { timeout: 60000 });
  await settle();
  await saveKey();
  await savedWait();
  await page.waitForFunction(() => document.querySelector('#versions .vh-row')?.dataset.n === '6', null, { timeout: 30000 });
  r = await rows();
  check(/Recovered unsaved work/.test(r[0].sub), `the recovered design's Save is v6, "Recovered unsaved work" (${r[0].sub})`);

  const errs = logs.filter((l) => !/Electron Security Warning/.test(l));
  check(errs.length === 0, `no console errors${errs.length ? `: ${errs.slice(0, 3).join(' || ')}` : ''}`);
} catch (e) {
  check(false, `flow124 stopped: ${e.message}`);
} finally {
  await h.close();
}
