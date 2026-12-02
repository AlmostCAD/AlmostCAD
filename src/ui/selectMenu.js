// The SELECT group (0.11): the last group of every DESIGN tab — its button shows the selection mode (click:
// Select, ending the command), its menu holds the modes (1 / 2 / 3), Selection Tools, Component Drag, Selection
// Priority and Selection Filters (a check list that stays open while ticking). Also the POSITION group while a dragged
// component waits, and Select Other's pop-up (hold the left button still for a second).
import { h, iconEl, closeMenus } from './dom.js';
import { menuItems } from './shell.js';
import { SELECT_MODES, SELECT_PRIORITIES, SELECT_FILTERS } from '../app/selection.js';
import { POSITION_COMMANDS } from '../app/compDrag.js';
import { SELECT_TOOL_COMMANDS } from '../commands/selectTools.js';

const FILTER_TIP = 'Specifies which object types can be selected. Use Select All to include or exclude all object types. Check only specific types to limit selection to those types. Check Select Through to enable selection of hidden objects during Window or Freeform selection.';

/** The SELECT menu's rows (built each time it opens: the ticks show the settings now). */
export function selectMenuItems(app) {
  const o = app.selectOpts();
  return [
    ...SELECT_MODES.map((m) => ({ label: m.label, icon: m.icon, key: m.hotkey, checked: o.mode === m.key, action: () => app.setSelectMode(m.key) })),
    { sep: true },
    // the ribbon's command rows (labels, icons, tips, greyed when they cannot run), in order and words
    { label: 'Selection Tools', icon: 'sel-tools', submenu: () => menuItems(app, ['select.byName', 'select.byBoundary', 'select.bySize', 'select.invert', 'select.seed']) },
    { label: 'Component Drag', icon: 'comp-drag', checked: o.compDrag, tooltip: 'Drag a component in the canvas to move it. When off, hold Alt to drag one.', action: () => app.setSelectOpts({ compDrag: !app.selectOpts().compDrag }) },
    { label: 'Selection Priority', icon: 'sel-priority', submenu: () => {
      const cur = app.selectOpts().priority;
      return SELECT_PRIORITIES.map((p) => ({ label: p.label, icon: p.icon, checked: cur === p.key, action: () => app.togglePriority(p.key) }));
    } },
    { label: 'Selection Filters', icon: 'select-filter', tooltip: FILTER_TIP, submenu: () => filterItems(app) },
  ];
}

/** Selection Filters: ticks that stay open while you tick them. */
export function filterItems(app) {
  const all = () => SELECT_FILTERS.every((f) => app.filterShown(f.key));
  return [
    { label: 'Select Through', keep: true, checked: () => app.selectOpts().through, tooltip: 'Window and Freeform selections also pick what is hidden behind other things.',
      action: () => app.setSelectOpts({ through: !app.selectOpts().through }) },
    { label: 'Select All', keep: true, checked: all, action: () => app.setAllFilters(!all()) },
    ...SELECT_FILTERS.map((f) => ({ label: f.label, keep: true, checked: () => app.filterShown(f.key), action: () => app.setFilter(f.key, !app.filterShown(f.key)) })),
  ];
}

/** The groups the toolbar shows for a tab: SELECT before a contextual FINISH (else last), POSITION while one waits. */
export function toolbarGroups(app, tab) {
  const groups = [...tab.groups];
  // RENDER picks as DESIGN does (Appearance, Physical Material, Move/Copy work on picks): it has SELECT too
  if ((app.workspace !== 'design' && app.workspace !== 'render') || app.mode === 'flat' || app.mode === 'form') return groups; // form: 0.113.0 c119t, its own SELECT
  const sel = { label: 'SELECT', buttons: ['select'], menuFn: () => selectMenuItems(app) };
  const fin = groups.findIndex((g) => g.buttons?.some((id) => app.cmds.get(id)?.finish));
  if (fin >= 0) groups.splice(fin, 0, sel); else groups.push(sel);
  if (app.pendingPos?.size && app.mode === 'model') groups.push({ label: 'POSITION', buttons: ['position.capture', 'position.revert'], reveal: true });
  return groups;
}

// ================================================================================ Select Other
const KIND_ICON = { face: 'face-glyph', edge: 'edge-glyph', vertex: 'vertex-glyph', body: 'body', comp: 'component', design: 'component', plane: 'plane', axis: 'axis-glyph', point: 'point-glyph' };
const KIND_WORD = { face: 'Face', edge: 'Edge', vertex: 'Vertex', body: 'Body', comp: 'Component', design: 'Design', plane: 'Plane', axis: 'Axis', point: 'Point' };

/**
 * Select Other: a pop-up at the press with two lists — Depth (what is under the cursor front to back) and Parents (the
 * face, its body, its components, the design). Hovering a row (or the arrow keys) lights that thing; a click or Enter
 * picks it (Shift / Ctrl: added); Escape or a press elsewhere closes it.
 */
export class SelectOther {
  constructor(app) {
    this.app = app;
    app.on('selectOther', (e) => this.open(e));
    app.on('command', () => this.close());
    app.on('docLoaded', () => this.close());
  }

  label(it) {
    const app = this.app;
    const bodyName = (id) => app.doc.bodyState(id).name || app.vp.bodies.get(id)?.name || id;
    let name = '';
    if (it.kind === 'face' || it.kind === 'edge' || it.kind === 'vertex' || it.kind === 'body') name = bodyName(it.bodyId);
    else if (it.kind === 'comp') name = app.compLabel(it.comp);
    else if (it.kind === 'design') name = app.doc.name;
    else if (it.ref) name = it.ref.name || it.ref.id || '';
    return name ? `${KIND_WORD[it.kind] || it.kind} · ${name}` : (KIND_WORD[it.kind] || it.kind);
  }

  /** What lights up for a row. */
  lightOf(it) {
    const app = this.app;
    if (it.kind === 'design') return app.shownBodyIds().map((id) => ({ kind: 'body', bodyId: id }));
    if (it.kind === 'comp') return app.hoverItems(it);
    return it.bodyId ? [it] : [];
  }

  open({ x, y, cx, cy, additive }) {
    this.close();
    const app = this.app;
    const lists = app.selectOtherLists(x, y);
    if (!lists.depth.length && !lists.parents.length) return;
    this.lists = lists;
    this.additive = additive;
    this.tab = lists.depth.length ? 'depth' : 'parents';
    const tabBtn = (key, text) => {
      const b = h('button', { class: this.tab === key ? 'on' : '', onclick: (e) => { e.stopPropagation(); this.setTab(key); } }, text);
      b.dataset.tab = key;
      return b;
    };
    this.seg = h('div', { class: 'seg' }, tabBtn('depth', 'Depth'), tabBtn('parents', 'Parents'));
    this.list = h('div', { class: 'so-list' });
    this.el = h('div', { class: 'menu selother', role: 'menu', 'aria-label': 'Select Other' }, h('div', { class: 'so-head' }, this.seg), this.list);
    document.body.append(this.el);
    this.render();
    // beside the press, kept on screen (as showMenu does)
    const r = this.el.getBoundingClientRect();
    let left = cx + 12, top = cy + 12;
    if (left + r.width > window.innerWidth - 4) left = Math.max(4, cx - r.width - 12);
    if (top + r.height > window.innerHeight - 4) top = Math.max(4, window.innerHeight - r.height - 4);
    this.el.style.left = `${left}px`;
    this.el.style.top = `${top}px`;
    this.onDoc = (e) => { if (this.el && !this.el.contains(e.target)) this.close(); };
    this.onKey = (e) => this.key(e);
    setTimeout(() => {
      document.addEventListener('pointerdown', this.onDoc, true);
      document.addEventListener('keydown', this.onKey, true);
    }, 0);
  }

  setTab(key) {
    if (this.tab === key) return;
    this.tab = key;
    for (const b of this.seg.children) b.classList.toggle('on', b.dataset.tab === key);
    this.render();
  }

  rows() { return this.tab === 'depth' ? this.lists.depth : this.lists.parents; }

  render() {
    this.list.innerHTML = '';
    this.hot = -1;
    this.rows().forEach((it, i) => {
      const row = h('div', { class: 'menu-item', role: 'menuitem' }, iconEl(KIND_ICON[it.kind] || 'body', 'mi-ico'), h('span', { class: 'mi-label' }, this.label(it)));
      row.addEventListener('pointerenter', () => this.setHot(i));
      row.addEventListener('click', (e) => { e.stopPropagation(); this.pick(it, e.ctrlKey || e.shiftKey || e.metaKey); });
      this.list.append(row);
    });
    // an empty list reads like the family's empty menus ("No recent designs"): a row that cannot be picked
    if (!this.rows().length) this.list.append(h('div', { class: 'menu-item', role: 'menuitem', 'aria-disabled': 'true' }, h('span', { class: 'mi-ico' }), h('span', { class: 'mi-label' }, 'Nothing to pick under the cursor')));
    this.setHot(this.rows().length ? 0 : -1);
  }

  setHot(i) {
    this.hot = i;
    [...this.list.children].forEach((r, k) => r.classList.toggle('hot', k === i));
    const it = this.rows()[i];
    this.app.vp.setHover(it ? this.lightOf(it) : null);
    this.list.children[i]?.scrollIntoView?.({ block: 'nearest' });
  }

  key(e) {
    if (!this.el) return;
    const n = this.rows().length;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); e.stopPropagation();
      if (n) this.setHot((this.hot + (e.key === 'ArrowDown' ? 1 : n - 1) + n) % n);
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); this.setTab(e.key === 'ArrowLeft' ? 'depth' : 'parents'); return; }
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const it = this.rows()[this.hot]; if (it) this.pick(it, e.ctrlKey || e.shiftKey || e.metaKey); return; }
    // any other key closes it first (a shortcut then acts as it would with no pop-up open)
    if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) this.close();
  }

  pick(it, additive) {
    const app = this.app;
    this.close();
    app.pickFromList(it, additive || this.additive);
  }

  close() {
    if (!this.el) return;
    this.el.remove();
    this.el = null;
    document.removeEventListener('pointerdown', this.onDoc, true);
    document.removeEventListener('keydown', this.onKey, true);
    this.app.vp.setHover(null);
    this.app.hover = null;
  }
}

/** The SELECT button's command: shows the mode; a click ends the command (or the sketch tool), as Select. */
const SELECT_COMMAND = {
  id: 'select', context: 'any', noRepeat: true,
  get icon() { return (SELECT_MODES.find((m) => m.key === globalThis.jdcad?.selectOpts?.().mode) || SELECT_MODES[0]).icon; },
  get label() { return (SELECT_MODES.find((m) => m.key === globalThis.jdcad?.selectOpts?.().mode) || SELECT_MODES[0]).label; },
  get keyLabel() { return (SELECT_MODES.find((m) => m.key === globalThis.jdcad?.selectOpts?.().mode) || SELECT_MODES[0]).hotkey; },
  tip: 'Pick things in the canvas. The menu below sets how: the selection mode, tools, priority and filters.',
  run: async (app) => {
    closeMenus();
    if (app.command) { await app.cancelCommand(); return; }
    if (app.sketch?.tool) app.sketch.escape();
  },
};

export function registerSelection(app) {
  app.register([SELECT_COMMAND, ...POSITION_COMMANDS, ...SELECT_TOOL_COMMANDS]);
  app.toolbarGroups = (tab) => toolbarGroups(app, tab);
  app.selectOther = new SelectOther(app);
}
