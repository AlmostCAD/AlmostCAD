// Builds the application layout: app bar, ribbon toolbar, canvas area with floating
// browser / nav bar / ViewCube host, and the timeline. Content is filled by the other UI modules.
import { h, iconEl, tooltip, showMenu } from './dom.js';
import { frameWindow } from './winframe.js';

export function buildShell(root) {
  root.innerHTML = '';
  root.classList.remove('booting');
  const ui = {};
  // ------------------------------------------------ app bar
  ui.appbar = h('div', { id: 'appbar' });
  ui.btnData = h('button', { class: 'ab-btn icon-only' }, iconEl('data-panel'));
  ui.btnFile = h('button', { class: 'ab-btn' }, iconEl('file-menu'), h('span', null, 'File'), iconEl('caret-down', 'caret'));
  ui.btnSave = h('button', { class: 'ab-btn icon-only' }, iconEl('save'));
  ui.btnUndo = h('button', { class: 'ab-btn icon-only' }, iconEl('undo'));
  ui.btnRedo = h('button', { class: 'ab-btn icon-only' }, iconEl('redo'));
  // (0.112.0) the tab row: a tab per open design, its open drawings after it, "+" (src/app/documents.js renderDocTabs)
  ui.docTabs = h('div', { class: 'ab-tabs' });
  // Claude activity (AI control): hidden until Claude's first call this session
  ui.aiDot = h('span', { class: 'jd-dot' });
  ui.btnAI = h('button', { class: 'ab-btn', style: { display: 'none' } }, ui.aiDot, h('span', null, 'Claude'), iconEl('caret-down', 'caret'));
  ui.btnPrefs = h('button', { class: 'ab-btn icon-only' }, iconEl('gear'));
  ui.btnHelp = h('button', { class: 'ab-btn icon-only' }, iconEl('help'));
  ui.avatar = h('div', { class: 'avatar' }, 'JD');
  ui.appbar.append(ui.btnData, ui.btnFile, h('div', { class: 'ab-sep' }), ui.btnSave, ui.btnUndo, ui.btnRedo,
    ui.docTabs,
    h('div', { class: 'ab-right' }, ui.btnAI, ui.btnPrefs, ui.btnHelp, ui.avatar));
  tooltip(ui.btnSave, { title: 'Save', key: 'Ctrl+S' });
  tooltip(ui.btnUndo, { title: 'Undo', key: 'Ctrl+Z' });
  tooltip(ui.btnRedo, { title: 'Redo', key: 'Ctrl+Y' });
  tooltip(ui.btnPrefs, { title: 'Preferences', key: 'Ctrl+,' });
  tooltip(ui.btnData, { title: 'Recent designs' });

  // ------------------------------------------------ toolbar
  ui.toolbar = h('div', { id: 'toolbar' });
  ui.wsSwitch = h('div', { class: 'ws-switch' });
  ui.tbTabs = h('div', { class: 'tb-tabs' });
  ui.tbPanels = h('div', { class: 'tb-panels' });
  ui.toolbar.append(ui.wsSwitch, h('div', { class: 'tb-main' }, ui.tbTabs, ui.tbPanels));

  // ------------------------------------------------ main / canvas
  ui.main = h('div', { id: 'main' });
  ui.canvasWrap = h('div', { id: 'canvas-wrap' });
  ui.overlay = h('div', { id: 'overlay' });
  ui.viewcubeHost = h('div', { id: 'viewcube-host' });
  ui.hint = h('div', { id: 'hint' });
  ui.coords = h('div', { id: 'coords' });
  ui.drawingWrap = h('div', { id: 'drawing-wrap' });
  ui.canvasWrap.append(ui.overlay, ui.viewcubeHost, ui.hint, ui.coords);
  ui.main.append(ui.canvasWrap, ui.drawingWrap);

  // browser panel
  ui.browser = h('div', { id: 'browser', class: 'fpanel' });
  ui.browserBody = h('div', { class: 'fpanel-body' });
  const bh = h('div', { class: 'fpanel-head' }, h('span', { class: 'fp-title' }, 'BROWSER'),
    h('span', { class: 'fp-btn', title: 'Collapse', onclick: () => ui.browser.classList.toggle('collapsed') }, iconEl('chevron-down')));
  ui.browser.append(bh, ui.browserBody);
  ui.canvasWrap.append(ui.browser);
  frameWindow(ui.browser, bh, { key: 'browser', minW: 180, minH: 100 });

  // nav bar
  ui.navbar = h('div', { id: 'navbar' });
  ui.canvasWrap.append(ui.navbar);

  // ------------------------------------------------ timeline
  ui.timeline = h('div', { id: 'timeline' });

  root.append(ui.appbar, ui.toolbar, ui.main, ui.timeline);
  return ui;
}

/** Render the ribbon for a workspace/tab config. */
export function renderToolbar(app, ui, ws, tabs, activeTab) {
  // workspace switcher
  ui.wsSwitch.innerHTML = '';
  ui.wsSwitch.append(iconEl(ws.icon, 'ws-ico'), h('div', { class: 'ws-name' }, ws.label, iconEl('caret-down', 'caret')));
  ui.wsSwitch.onclick = () => {
    showMenu(app.workspaceMenu(), { anchor: ui.wsSwitch });
  };
  // tabs
  ui.tbTabs.innerHTML = '';
  for (const t of tabs) {
    const el = h('div', { class: `tb-tab${t.id === activeTab ? ' active' : ''}${t.contextual ? ' contextual' : ''}` }, t.label);
    el.onclick = () => app.setTab(t.id);
    ui.tbTabs.append(el);
  }
  // groups
  ui.tbPanels.innerHTML = '';
  const tab = tabs.find((t) => t.id === activeTab) || tabs[0];
  // the app adds its own groups to a tab (SELECT, and POSITION while a dragged component waits)
  const groups = app.toolbarGroups ? app.toolbarGroups(tab) : tab.groups;
  for (const g of groups) {
    // (a group none of whose commands are here - the web version's AlmostCAM group - is left out)
    if (!g.menuFn && !g.reveal && !(g.buttons || []).some((id) => app.cmds.get(id)) && !(g.menu || []).some((id) => typeof id === 'object' || (id !== '-' && app.cmds.get(id)))) continue;
    const btns = h('div', { class: 'tb-group-btns' });
    for (const cid of g.buttons) {
      const cmd = app.cmds.get(cid);
      if (!cmd) continue;
      if (cmd.finish) {
        const b = h('button', { class: 'tb-big finish', dataset: { cmd: cid } }, iconEl(cmd.icon), h('span', null, cmd.label.toUpperCase()));
        b.onclick = () => app.runCommand(cid);
        tooltip(b, () => ({ title: cmd.label, key: cmd.key, desc: cmd.tip }));
        btns.append(b);
        continue;
      }
      const b = h('button', { class: 'tb-big', dataset: { cmd: cid } }, iconEl(cmd.icon));
      b.onclick = () => app.runCommand(cid);
      tooltip(b, () => ({ title: cmd.label, key: cmd.keyLabel || cmd.key?.toUpperCase(), desc: cmd.tip }));
      btns.append(b);
    }
    const label = h('div', { class: 'tb-group-label' }, g.label, g.menu || g.menuFn ? iconEl('caret-down', 'caret') : null);
    // a group's menu: its commands, or rows built when it opens (SELECT's ticks show the settings now)
    if (g.menu || g.menuFn) {
      label.onclick = () => showMenu(g.menuFn ? g.menuFn() : menuItems(app, g.menu), { anchor: label });
    }
    const grp = h('div', { class: 'tb-group', dataset: { group: g.label } }, btns, label);
    ui.tbPanels.append(grp);
    // a group that comes and goes (POSITION) is scrolled into sight on a ribbon too narrow for every group
    if (g.reveal) requestAnimationFrame(() => { if (grp.isConnected) grp.scrollIntoView({ inline: 'nearest', block: 'nearest' }); });
  }
  app.refreshToolbarState?.();
  // (0.82.0) a ribbon wider than the window draws its buttons closer first (then it scrolls sideways)
  fitRibbon(ui);
  if (!ui.fitHooked) { ui.fitHooked = true; window.addEventListener('resize', () => fitRibbon(ui)); }
}

/**
 * (0.82.0) A ribbon wider than its window - the DUCT tab at 1600 px, any tab at 125% display scaling - draws its buttons
 * and groups closer ('tb-tight', app.css) before it scrolls sideways.
 */
export function fitRibbon(ui) {
  const p = ui?.tbPanels;
  if (!p?.isConnected) return;
  p.classList.remove('tb-tight');
  if (p.scrollWidth > p.clientWidth + 1) p.classList.add('tb-tight');
}

/** Menu items for a list of command ids ('-' = separator, {head}). */
export function menuItems(app, list) {
  return list.map((id) => {
    if (id === '-') return { sep: true };
    if (typeof id === 'object') return id;
    const c = app.cmds.get(id);
    if (!c) return null;
    return {
      label: c.label, icon: c.icon, key: c.keyLabel || c.key?.toUpperCase(),
      disabled: c.enabled ? !c.enabled(app) : false,
      action: () => app.runCommand(id),
      submenu: c.submenu ? () => menuItems(app, c.submenu) : undefined,
      tooltip: c.tip,
      // (0.82.0) a command that is on or off (Thin Lines, Show Disconnects, a Detail Level) shows it with a tick
      ...(c.on ? { checked: () => { try { return !!c.on(app); } catch { return false; } } } : {}),
    };
  }).filter(Boolean).filter((it, i, a) => !it.sep || (i > 0 && i < a.length - 1 && !a[i - 1].sep)); // (no separator at an end or twice: a command left out)
}
