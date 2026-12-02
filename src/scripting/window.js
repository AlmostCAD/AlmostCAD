// Scripts and add-ins (0.113.0 c115a): the SCRIPTS AND ADD-INS window (UTILITIES > ADD-INS, Shift+S). Two tabs, Scripts
// and Add-Ins, each a list of what is in the scripts folder with its details and tools beside it - written like the
// templates library (src/ui/templatelib.js: a listbox, a details column, small Title Case buttons, Open Folder on the
// desktop, a Remove that asks and sends the folder to the Recycle Bin) and, like the report windows (Cut List, Bill of
// Materials), it stays open beside the model (nonmodal) so a script run from it can change the design.
import { h, modal, toast, ask, promptText } from '../ui/dom.js';
import { host } from '../io/host.js';
import { nameProblem, newScriptFiles, kindWord, MANIFEST } from './manifest.js';

const TABS = [{ id: 'script', label: 'Scripts' }, { id: 'addin', label: 'Add-Ins' }];
let openWin = null;

/** Open the window (or bring it to the tab asked for). -> { close } */
export function scriptsWindow(app, scripting, { tab } = {}) {
  if (openWin) { if (tab) openWin.showTab(tab); return openWin; }
  let shown = tab || app.prefs.scriptsTab || 'script';
  let picked = null;
  let items = [];
  const tabBtns = TABS.map((t) => {
    const b = h('button', { class: t.id === shown ? 'on' : '', role: 'tab', 'aria-selected': String(t.id === shown), dataset: { tab: t.id } }, t.label);
    b.addEventListener('click', () => showTab(t.id));
    return b;
  });
  const list = h('div', { class: 'sa-list', role: 'listbox', 'aria-label': 'Scripts' });
  const info = h('div', { class: 'tpl-info sa-info' });
  const tools = h('div', { class: 'tpl-tools sa-tools' });
  const startup = h('input', { type: 'checkbox' });
  const startupRow = h('label', { class: 'chk sa-startup', title: 'Start this add-in every time AlmostCAD starts' }, startup, h('span', null, 'Run on Startup'));
  startup.addEventListener('change', () => { if (picked) scripting.setStartup(picked.name, startup.checked); });

  const btn = (label, fn, { needs = true, title = '' } = {}) => {
    const b = h('button', { class: 'btn small', title, dataset: { act: label.replace(/[^A-Za-z]/g, '').toLowerCase(), ...(needs ? { needs: '1' } : {}) } }, label);
    b.addEventListener('click', async () => {
      try { await fn(); } catch (e) { toast(`${label.replace('…', '')}: ${e.message || e}`, 'error', 6000); }
      refreshTools();
    });
    return b;
  };
  const runBtn = btn('Run', () => runPicked(), { title: 'Run it now' });
  const stopBtn = btn('Stop', () => scripting.stop(picked.name), { title: 'Stop it: its commands come off the ribbon' });
  const editBtn = btn('Edit', () => editPicked(), { title: 'Open its .js file to change it' });
  const detailsBtn = btn('Details', () => details(), { title: 'What it is, what it asks for, where it is' });
  const removeBtn = btn('Remove', () => removePicked(), { title: 'Take it out of the scripts folder' });
  const createBtn = btn('Create…', () => create(), { needs: false, title: 'Start a new one from a template with comments' });
  const folderBtn = host.isDesktop ? btn('Open Folder', () => host.scriptsFolder(picked ? { name: picked.name } : {}), { needs: false, title: 'Show the scripts folder' }) : null;
  tools.append(runBtn, stopBtn, editBtn, detailsBtn, removeBtn, createBtn, ...(folderBtn ? [folderBtn] : []));

  const sub = (it) => {
    if (it.problem) return it.problem;
    if (it.missing) return it.missing;
    const d = it.manifest?.description || 'No description';
    if (it.running && it.trouble) return `Running · ${it.trouble}`;
    if (!it.running && it.startError) return `Did not start · ${it.startError}`;
    return it.type === 'addin' ? `${it.running ? 'Running' : 'Stopped'} · ${d}` : (it.running ? `Running · ${d}` : d);
  };
  const choose = (it) => {
    picked = it;
    for (const r of list.querySelectorAll('.sa-row')) {
      const on = r.dataset.name === it?.name;
      r.classList.toggle('on', on);
      r.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    const m = it?.manifest;
    info.replaceChildren(...(it ? [
      h('b', null, it.name),
      h('div', null, m?.description || 'No description'),
      ...(it.problem ? [h('div', { class: 'sa-why' }, it.problem)] : it.missing ? [h('div', { class: 'sa-why' }, it.missing)] : it.running && it.trouble ? [h('div', { class: 'sa-why' }, it.trouble)] : !it.running && it.startError ? [h('div', { class: 'sa-why' }, `Did not start: ${it.startError}`)] : []),
      h('small', null, [m ? `Version ${m.version}` : '', m?.author ? `by ${m.author}` : ''].filter(Boolean).join(' · ')),
      ...(it.type === 'addin' && m?.commands?.length ? [h('small', null, `Commands: ${m.commands.map((c) => c.label).join(', ')}`)] : []),
      ...(it.type === 'addin' ? [startupRow] : []),
    ] : [h('div', { class: 'sa-empty-info' }, shown === 'addin' ? 'Pick an add-in.' : 'Pick a script.')]));
    startup.checked = !!it?.startup;
    startup.disabled = !!(it?.problem || it?.missing);
    refreshTools();
  };
  const refreshTools = () => {
    const it = picked;
    const run = !!it && scripting.isRunning(it.name);
    const cant = it?.problem || it?.missing || null;
    for (const b of tools.querySelectorAll('[data-needs]')) b.disabled = !it;
    runBtn.style.display = run ? 'none' : '';
    stopBtn.style.display = run ? '' : 'none';
    runBtn.disabled = !it || !!cant;
    runBtn.title = cant ? `Run: ${cant}` : shown === 'addin' ? 'Start it: its commands go on the ribbon' : 'Run it now';
    removeBtn.disabled = !it || run;
    removeBtn.title = run ? 'Stop it first' : 'Take it out of the scripts folder';
  };
  const fill = async (select = picked?.name) => {
    let problem = '';
    try { items = (await scripting.list()).filter((x) => x.type === shown); } catch (e) { items = []; problem = e.message || String(e); }
    list.setAttribute('aria-label', shown === 'addin' ? 'Add-ins' : 'Scripts');
    list.replaceChildren();
    if (!items.length) list.append(h('div', { class: 'tpl-empty' }, problem || (shown === 'addin' ? 'No add-ins yet. Create… starts one.' : 'No scripts yet. Create… starts one.')));
    for (const it of items) {
      const cant = it.problem || it.missing;
      const row = h('div', { class: `sa-row${cant ? ' off' : ''}`, role: 'option', tabindex: '0', 'aria-selected': 'false', 'aria-disabled': cant ? 'true' : null, title: cant ? `${it.name}: ${cant}` : it.manifest?.description || it.name, dataset: { name: it.name } },
        h('div', { class: 'rec-name' }, it.name), h('div', { class: 'rec-sub' }, sub(it)));
      row.addEventListener('click', () => choose(it));
      row.addEventListener('dblclick', () => { choose(it); if (!cant && !scripting.isRunning(it.name)) runPicked(); });
      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); choose(it); if (!cant && !scripting.isRunning(it.name)) runPicked(); }
        if (e.key === ' ') { e.preventDefault(); e.stopPropagation(); choose(it); }
        // Up / Down walk the list as a list does (the row reached is picked)
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault(); e.stopPropagation();
          const to = e.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling;
          if (to?.classList.contains('sa-row')) { to.focus(); to.click(); }
        }
      });
      list.append(row);
    }
    choose(items.find((x) => x.name === select) || items[0] || null);
  };
  const showTab = (id) => {
    if (!TABS.some((t) => t.id === id)) return;
    shown = id;
    for (const b of tabBtns) { const on = b.dataset.tab === id; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
    if (app.prefs.scriptsTab !== id) { app.prefs.scriptsTab = id; app.savePrefs?.(); }
    fill(null);
  };

  // ---- the tools
  async function runPicked() {
    const it = picked;
    if (!it) return;
    if (it.type === 'addin') {
      try { await scripting.startAddIn(it.name); toast(`${it.name} is running`, 'ok', 2000); } catch (e) { scripting.reportError(it.name, e); }
    } else {
      try {
        const r = await scripting.runScript(it.name);
        toast(r.value !== undefined && r.value !== null ? `${it.name}: ${String(r.value).slice(0, 200)}` : `${it.name} ran`, 'ok', 2500);
      } catch (e) { scripting.reportError(it.name, e); }
    }
    await fill(it.name);
  }
  async function editPicked() {
    const it = picked;
    if (!it?.manifest) {
      // a folder with a broken manifest: its manifest.json is what needs the fix
      await openEditor(app, it, MANIFEST);
      return;
    }
    await openEditor(app, it, it.manifest.main);
  }
  async function details() {
    const it = picked;
    const m = it.manifest;
    const lines = [
      `${it.name} (${kindWord(it.type)})`,
      m ? `Version ${m.version}${m.author ? ` · by ${m.author}` : ''}` : '',
      m?.description || '',
      it.problem ? `Cannot run: ${it.problem}` : it.missing ? `Cannot run: ${it.missing}` : '',
      m?.commands?.length ? `Commands: ${m.commands.map((c) => c.label).join(', ')}` : '',
      m ? `Asks for: ${m.permissions.length ? m.permissions.join(', ') : 'nothing beyond AlmostCAD'}` : '',
      m?.permissions.includes('network') ? `Network: ${scripting.settings().network[it.name] === 'allow' ? 'allowed' : scripting.settings().network[it.name] === 'deny' ? 'not allowed' : 'asks the first time'}` : '',
      m ? `Time limit: ${m.timeLimitSeconds} s a call` : '',
      it.dir ? `Folder: ${it.dir}` : '',
    ].filter(Boolean).join('\n');
    const net = m?.permissions.includes('network') ? scripting.settings().network[it.name] : null;
    const choices = [{ key: 'ok', label: 'Close', primary: true }];
    if (net === 'allow') choices.push({ key: 'deny', label: 'Stop Network' });
    if (net === 'deny') choices.push({ key: 'allow', label: 'Allow Network' });
    const r = await ask(`${kindWord(it.type).toUpperCase()} DETAILS`, lines, choices);
    if (r === 'allow' || r === 'deny') { scripting.settings().network[it.name] = r; scripting.saveSettings(); }
  }
  async function removePicked() {
    const it = picked;
    const what = kindWord(it.type).toUpperCase();
    if ((await ask(`REMOVE ${what}`, `Remove "${it.name}"?${host.isDesktop ? ' Its folder goes to the Recycle Bin.' : ''}`, [{ key: 'ok', label: 'Remove', primary: true }, { key: 'cancel', label: 'Cancel' }])) !== 'ok') return;
    const r = await host.scriptsRemove({ name: it.name });
    scripting.setStartup(it.name, false);
    toast(r?.trashed ? `${it.name} moved to the Recycle Bin` : r?.movedTo ? `${it.name} moved to ${r.movedTo}` : `${it.name} removed`, 'ok', 5000);
    await fill(null);
  }
  async function create() {
    const kind = shown;
    const n = (await promptText(`CREATE ${kindWord(kind).toUpperCase()}`, 'Name', ''))?.trim();
    if (!n) return;
    const why = nameProblem(n);
    if (why) { toast(why, 'error', 5000); return; }
    const files = newScriptFiles(n, kind);
    // the API's types beside it, so an editor that reads them (almost.d.ts) offers every call as it is typed
    try { files['almost.d.ts'] = (await import('./dtsText.js')).default; } catch { /* the types are a help, not a need */ }
    const r = await host.scriptsCreate({ name: n, files });
    if (r?.exists) { toast(`There is already a script or add-in called "${n}"`, 'error', 5000); return; }
    toast(`${n} created`, 'ok', 2000);
    await fill(n);
    await openEditor(app, picked, `${n}.js`);
  }

  const body = h('div', { class: 'sa-box' },
    h('div', { class: 'seg ss-tabs sa-tabs', role: 'tablist' }, tabBtns),
    h('div', { class: 'sa-main' }, list, h('div', { class: 'sa-side' }, info, tools)));
  const off = scripting.on((ev) => { if (ev.type === 'state') fill(picked?.name); });
  const win = modal({
    title: 'SCRIPTS AND ADD-INS', width: 620, key: 'scripts', body,
    buttons: [{ label: 'Close', primary: true }],
    onClose: () => { off(); openWin = null; },
  });
  win.el.parentElement.classList.add('nonmodal');
  win.el.classList.add('sa-window');
  openWin = { close: win.close, el: win.el, showTab, refresh: () => fill(picked?.name) };
  fill(null);
  return openWin;
}

/**
 * A script's file in the person's editor (the desktop: through the hub, electron/scripts.cjs); in a browser, or when no
 * editor opens, a window here with the file's text (Save writes it back).
 */
export async function openEditor(app, it, file) {
  if (!it) return;
  if (host.isDesktop) {
    try {
      const r = await host.scriptsEdit({ name: it.name, file });
      if (r?.opened) { toast(`${file} opened in your editor`, 'ok', 2000); return; }
    } catch { /* falls back to the window below */ }
  }
  let text = '';
  try { text = (await host.scriptsRead({ name: it.name, file }))?.text ?? ''; } catch (e) { toast(`Edit: ${e.message || e}`, 'error', 6000); return; }
  const area = h('textarea', { class: 'inp sa-code', spellcheck: 'false', 'aria-label': file });
  area.value = text;
  area.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Tab') { e.preventDefault(); const s = area.selectionStart; area.setRangeText('  ', s, area.selectionEnd, 'end'); }
  });
  modal({
    title: `EDIT ${file.toUpperCase()}`, key: 'scripts:edit', width: 720, cls: 'sa-editor', body: area,
    buttons: [
      { label: 'Save', primary: true, action: async () => { try { await host.scriptsWrite({ name: it.name, file, text: area.value }); toast(`${file} saved`, 'ok', 1500); } catch (e) { toast(`Save: ${e.message || e}`, 'error', 6000); return false; } return true; } },
      { label: 'Cancel' },
    ],
  });
  setTimeout(() => area.focus(), 0);
}
