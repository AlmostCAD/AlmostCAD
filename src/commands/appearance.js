// MODIFY > Appearance (key A): how bodies, components and faces look — never what they are made of (Physical
// Material), their weight or the parts list. A Close-only command dialog, like MEASURE: Apply To (Bodies/Components or
// Faces), IN THIS DESIGN (what the design shows and keeps), LIBRARY (JDcad Appearances, My Appearances, Favorites; a
// search; folders). A swatch is dragged onto a body or face in the canvas, onto a body, component or the design's own row
// in the browser, onto another In This Design swatch (it replaces that one everywhere) or into In This Design (added);
// dropped on a pick, it goes on all the picks. Every drop is one undo step, and Ctrl+Z works with the dialog open.
// Double-click an In This Design swatch to edit it (src/ui/appearanceEdit.js); right-click for menus.
// The layers: src/render/appearanceLayers.js; the app's side: src/app/appearance.js; the balls: src/view/swatches.js.
import { CommandDialog } from '../ui/dialog.js';
import { h, iconEl, showMenu, toast } from '../ui/dom.js';
import { pick } from '../view/picking.js';
import { SwatchRenderer, swatchPicture } from '../view/swatches.js';
import { APPEARANCES } from '../render/appearances.js';
import * as L from '../render/appearanceLayers.js';
import { AppearanceEditor } from '../ui/appearanceEdit.js';

const BALL = 46;               // a swatch's ball on screen (drawn at twice that, sharp on a high-DPI screen)
const DRAG_PX = 4;             // travel before a press on a swatch is a drag
const FACE = new Set(['face']);
const BODY = new Set(['face', 'body']);
export const APPEARANCE_LIBRARIES = Object.freeze([
  { value: 'jdcad', label: 'AlmostCAD Appearances' }, { value: 'my', label: 'My Appearances' }, { value: 'favorites', label: 'Favorites' },
]);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * A swatch's name under its ball. "Powder Coat - Safety Red": the kind on the first line, what tells it from its
 * neighbours on its own line below (ten "Powder Coat -..." told nothing); other names take two lines. `at` and `sep`:
 * where another library's names split (the Parts Library's "Flat Washer (SAE)" at its " (").
 */
export function caption(name, at = name.indexOf(' - '), sep = ' - ') {
  if (at <= 0 || at + sep.length >= name.length) return h('div', { class: 'ap-cap' }, name);
  return h('div', { class: 'ap-cap ap-split' },
    h('span', { class: 'ap-cap1' }, name.slice(0, at)), h('span', { class: 'ap-sep' }, sep), h('span', { class: 'ap-cap2' }, name.slice(at + sep.length)));
}

export class AppearanceCmd {
  constructor(app) {
    this.app = app;
    this.id = 'appearance';
    this.def = { id: 'appearance', label: 'Appearance' };
    // the dialog keeps working on the design while it is open: Ctrl+Z takes back its last change (App.undo)
    this.keepsUndo = true;
    this.offs = [];
    this.picked = null;        // `${where}:${id}` of the swatch picked (the menus act on it)
    this.drag = null;
    this.dirty = { design: false, library: false };
  }

  start() {
    const app = this.app;
    this.swatches = new SwatchRenderer();
    this.dlg = new CommandDialog(app, { title: 'APPEARANCE', icon: 'appearance', okLabel: 'Close', onOK: () => this.cleanup(), onCancel: () => this.cleanup() });
    const d = this.dlg;
    d.cancelBtn.style.display = 'none';
    this.applyTo = d.seg('applyTo', 'Apply To', [
      { value: 'bodies', label: 'Bodies/Components', icon: 'sel-body' },
      { value: 'faces', label: 'Faces', icon: 'sel-face' },
    ], app.appearancePref('applyTo') === 'faces' ? 'faces' : 'bodies', {
      onChange: (inp) => { app.appearancePref('applyTo', inp.value); app.vp.setHover(null); this.updateHint(); },
    });
    // automation: Apply To by its words ("faces", "Bodies/Components", "bodies")
    this.applyTo.apply = (v) => {
      const t = String(v ?? '').toLowerCase();
      const to = /^face/.test(t) ? 'faces' : /^bod|^comp/.test(t) ? 'bodies' : null;
      if (!to) throw new Error('Apply To: "Bodies/Components" or "Faces"');
      this.applyTo.value = to;
      d._changed('applyTo');
    };
    d.group('IN THIS DESIGN').el.classList.add('ap-designgroup');
    this.designGrid = h('div', { class: 'ap-grid ap-design' });
    d.custom(this.designGrid).classList.add('ap-designrow');
    d.endGroup();
    // the library's list scrolls on its own: Apply To and In This Design stay in view (dialog), so a swatch
    // found deep in the library still drops into In This Design
    d.group('LIBRARY').el.classList.add('ap-libgroup');
    const lib = APPEARANCE_LIBRARIES.some((l) => l.value === app.appearancePref('library')) ? app.appearancePref('library') : 'jdcad';
    this.libSel = h('select', { class: 'inp', 'aria-label': 'Library' }, APPEARANCE_LIBRARIES.map((l) => h('option', { value: l.value }, l.label)));
    this.libSel.value = lib;
    this.libSel.addEventListener('change', () => { app.appearancePref('library', this.libSel.value); this.renderLibrary(); });
    d.custom(this.libSel);
    this.search = h('input', { class: 'inp', placeholder: 'Search', spellcheck: 'false', 'aria-label': 'Search appearances' });
    let searchTimer = null;
    this.search.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => this.renderLibrary(), 120); });
    this.search.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.search.value) { e.preventDefault(); e.stopPropagation(); this.search.value = ''; this.renderLibrary(); } });
    d.custom(h('div', { class: 'ap-search' }, iconEl('search'), this.search));
    this.libBody = h('div', { class: 'ap-lib' });
    d.custom(this.libBody).classList.add('ap-librow');
    d.endGroup();
    // the design changed (a drop, undo, a rebuild, another window's change): In This Design again; a library changed
    // (Favorites, My Appearances): the library again — never in the middle of a drag (its swatch is held)
    const later = (what) => {
      this.dirty[what] = true;
      if (this.drag || this.frame) return;
      this.frame = requestAnimationFrame(() => { this.frame = 0; this.flush(); });
    };
    // an edit in progress in EDIT APPEARANCE shows on its swatch too (appearancePreview)
    this.offs.push(app.on('appearances', () => later('design')), app.on('appearancePreview', () => later('design')), app.on('appearanceLibrary', () => later('library')));
    app.setCommand(this);
    this.updateHint();
    d.refresh();
    this.renderDesign();
    this.renderLibrary();
  }

  flush() {
    if (this.drag) return;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (this.dirty.design) { this.dirty.design = false; this.renderDesign(); }
    if (this.dirty.library) { this.dirty.library = false; this.renderLibrary(); }
  }

  updateHint() {
    // while the editor is open there is nothing to drag (the dialog waits): no hint, and none over the editor's title
    this.hint = this.editor ? '' : this.applyTo.value === 'faces' ? 'Drag an appearance onto faces' : 'Drag an appearance onto bodies or components';
    this.app.updateHint();
  }

  // ------------------------------------------------------------------ the swatches
  renderDesign() {
    const app = this.app;
    // each as the design shows it now: an edit in progress in EDIT APPEARANCE included
    const list = app.appearancesInDesign().map((e) => ({ ...e, record: app.appearanceRecord(e.id) || e.record }));
    this.designGrid.replaceChildren(...list.map((e) => this.tile(e.record, 'design', { entry: e })));
  }

  async renderLibrary() {
    const app = this.app;
    const tok = (this._libTok = (this._libTok || 0) + 1);
    const which = this.libSel.value, q = this.search.value.trim();
    let items;    // [{record, file?}]
    if (which === 'my') {
      const my = await app.myAppearances();
      if (tok !== this._libTok) return;
      items = my.items.map((it) => ({ record: it.record, file: it.file }));
      this.myFolder = my.folder;
    } else if (which === 'favorites') items = app.appearanceFavorites().map((record) => ({ record }));
    else items = APPEARANCES.map((record) => ({ record }));
    const out = [];
    const grid = (list) => h('div', { class: 'ap-grid' }, list.map((it) => this.tile(it.record, which, { file: it.file })));
    if (q) {
      const hits = new Set(L.searchRecords(items.map((it) => it.record), q));
      const list = items.filter((it) => hits.has(it.record));
      out.push(list.length ? grid(list) : this.empty(`No appearance matches "${q}".`));
    } else if (!items.length) {
      out.push(this.empty(which === 'my'
        ? `No appearances of your own yet. Right-click one in IN THIS DESIGN and pick Copy to My Appearances.${this.myFolder ? ` Each is kept as a file in ${this.myFolder}.` : ''}`
        : 'No favorites yet. Right-click an appearance and pick Add to Favorites.'));
    } else if (which === 'jdcad') {
      for (const g of L.libraryTree(items.map((it) => it.record))) {
        out.push(this.folderRow(g, 0));
        if (!this.isOpen(g.path)) continue;
        if (g.records.length) out.push(h('div', { class: 'ap-grid ap-sub' }, g.records.map((r) => this.tile(r, which))));
        for (const s of g.subs) {
          out.push(this.folderRow({ ...s, count: s.records.length }, 1));
          if (this.isOpen(s.path)) out.push(h('div', { class: 'ap-grid ap-sub' }, s.records.map((r) => this.tile(r, which))));
        }
      }
    } else out.push(grid(items));
    this.libBody.replaceChildren(...out);
  }

  empty(text) { return h('div', { class: 'ap-empty' }, text); }

  isOpen(path) { const o = this.app.appearancePref('open'); return Array.isArray(o) && o.includes(path); }
  toggleFolder(path) {
    const o = Array.isArray(this.app.appearancePref('open')) ? [...this.app.appearancePref('open')] : [];
    const k = o.indexOf(path);
    if (k >= 0) o.splice(k, 1); else o.push(path);
    this.app.appearancePref('open', o);
    this.renderLibrary();
  }
  /** A library folder: the browser's row pieces (chevron, folder, name, count). */
  folderRow(node, depth) {
    const open = this.isOpen(node.path);
    const r = h('div', { class: 'tree-row ap-folder', tabindex: '0', role: 'button', 'aria-expanded': String(open), dataset: { path: node.path }, style: { paddingLeft: `${4 + depth * 14}px` } },
      iconEl(open ? 'chevron-down' : 'chevron-right', 'tw'), iconEl(open ? 'folder-open' : 'folder', 'ti'), h('span', { class: 'tn' }, node.name), h('span', { class: 'badge' }, `(${node.count})`));
    r.addEventListener('click', () => this.toggleFolder(node.path));
    r.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.toggleFolder(node.path); } });
    return r;
  }

  /** A swatch: the ball and its name. where: 'design' or the library it is in ('jdcad', 'my', 'favorites'). */
  tile(rec, where, { entry = null, file = null } = {}) {
    const img = h('img', { class: 'ap-ball', alt: '', draggable: 'false', width: String(BALL), height: String(BALL) });
    const t = h('div', { class: 'ap-sw', title: rec.name, tabindex: '0', role: 'button', 'aria-label': rec.name, dataset: { id: rec.id, where } }, img, caption(rec.name));
    t.ap = { rec, where, entry, file };
    if (this.picked === `${where}:${rec.id}`) t.classList.add('picked');
    const url = swatchPicture(rec, BALL * 2);
    if (url) img.src = url;
    else this.swatches.request(rec, BALL * 2, (u) => { img.src = u; });
    t.addEventListener('pointerdown', (e) => this.press(e, t));
    t.addEventListener('dblclick', () => { if (where === 'design') this.edit(rec.id); });
    t.addEventListener('contextmenu', (e) => { e.preventDefault(); this.pickTile(t); this.menu(t, e.clientX, e.clientY); });
    t.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && where === 'design') { e.preventDefault(); this.edit(rec.id); }
      else if (e.key === ' ') { e.preventDefault(); this.pickTile(t); }
      else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); this.pickTile(t); const b = t.getBoundingClientRect(); this.menu(t, b.left + b.width / 2, b.bottom - 4); }
    });
    return t;
  }

  pickTile(t) {
    this.picked = `${t.ap.where}:${t.ap.rec.id}`;
    for (const x of this.dlg.el.querySelectorAll('.ap-sw.picked')) x.classList.remove('picked');
    t.classList.add('picked');
  }

  // ------------------------------------------------------------------ dragging a swatch
  press(e, t) {
    if (e.button !== 0 || this.editor) return;
    this.pickTile(t);
    const x0 = e.clientX, y0 = e.clientY, pid = e.pointerId;
    // the press, until the button comes up: a drag let go with Escape stays let go (the pointer stays captured, so the
    // release lands nowhere)
    const held = (this.held = { done: false });
    try { t.setPointerCapture(pid); } catch { /* */ }
    const move = (ev) => {
      if (held.done) return;
      if (!this.drag) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < DRAG_PX) return;
        this.beginDrag(t);
      }
      this.moveDrag(ev.clientX, ev.clientY);
    };
    const off = () => {
      t.removeEventListener('pointermove', move); t.removeEventListener('pointerup', up); t.removeEventListener('pointercancel', cancel);
      try { t.releasePointerCapture(pid); } catch { /* */ }
      if (this.held === held) this.held = null;
    };
    const up = (ev) => { off(); if (!held.done && this.drag) this.endDrag(ev.clientX, ev.clientY); };
    const cancel = () => { off(); this.cancelDrag(); };
    t.addEventListener('pointermove', move);
    t.addEventListener('pointerup', up);
    t.addEventListener('pointercancel', cancel);
  }

  beginDrag(t) {
    const ghost = h('img', { class: 'ap-ghost', alt: '', src: t.querySelector('.ap-ball')?.src || '' });
    document.body.append(ghost);
    t.classList.add('ap-lifted');   // the swatch in hand dims: the one it would replace stands out alone
    // Escape lets go of it (and only of it: the dialog stays)
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); this.cancelDrag(); } };
    window.addEventListener('keydown', onKey, true);
    this.drag = { tile: t, ghost, onKey, target: null };
  }

  moveDrag(x, y) {
    const dr = this.drag;
    dr.ghost.style.left = `${x - 17}px`;
    dr.ghost.style.top = `${y - 30}px`;
    const target = this.dropTarget(x, y);
    this.light(target);
    dr.target = target;
  }

  /**
   * What a swatch let go here would go on: {kind: 'apply', items} (a body or face in the canvas, a body, component or
   * the design's row in the browser — the picks, when it is one of them), {kind: 'replace', fromId} (another In This
   * Design swatch), {kind: 'add'} (In This Design, from a library), or null.
   */
  dropTarget(x, y) {
    const app = this.app, el = document.elementFromPoint(x, y);
    if (!el) return null;
    const src = this.drag.tile.ap;
    if (el === app.vp.dom) {
      const r = el.getBoundingClientRect();
      const faces = this.applyTo.value === 'faces';
      const it = pick(app.vp, x - r.left, y - r.top, faces ? FACE : BODY);
      if (!it?.bodyId) return null;
      return this.withPicks(faces ? { kind: 'face', bodyId: it.bodyId, i: it.i } : { kind: 'body', bodyId: it.bodyId });
    }
    const row = el.closest?.('.tree-row');
    if (row && app.ui.browser?.contains(row)) {
      let item = null;
      if (row.dataset.body) item = { kind: 'body', bodyId: row.dataset.body };
      else if (row.dataset.comp) item = { kind: 'comp', comp: row.dataset.comp };
      else if (row.dataset.key === 'root') item = { kind: 'top' };
      return item ? { ...this.withPicks(item), row } : null;
    }
    if (el === this.designGrid || this.designGrid.contains(el)) {
      const sw = el.closest('.ap-sw');
      if (src.where === 'design') return sw && sw.ap.rec.id !== src.rec.id ? { kind: 'replace', fromId: sw.ap.rec.id, tile: sw } : null;
      return { kind: 'add' };
    }
    return null;
  }

  /** A drop on one of the picks goes on all of them (of the kinds Apply To takes); else on that one. */
  withPicks(item) {
    const sel = this.app.selection;
    const kinds = item.kind === 'face' ? ['face'] : ['body', 'comp'];
    const hit = sel.some((s) => (item.kind === 'face' ? s.kind === 'face' && s.bodyId === item.bodyId && s.i === item.i
      : item.kind === 'body' ? s.kind === 'body' && s.bodyId === item.bodyId
        : item.kind === 'comp' ? s.kind === 'comp' && s.comp === item.comp : false));
    return { kind: 'apply', items: hit ? sel.filter((s) => kinds.includes(s.kind)) : [item] };
  }

  /** The drop target lit: bodies and faces in the canvas, the browser row, the swatch or In This Design. */
  light(target) {
    const app = this.app;
    for (const x of document.querySelectorAll('.ap-drop')) x.classList.remove('ap-drop');
    if (!target) { app.vp.setHover(null); return; }
    if (target.kind === 'apply') {
      const hl = [];
      for (const it of target.items) {
        if (it.kind === 'face' || it.kind === 'body') hl.push(it.kind === 'face' ? { kind: 'face', bodyId: it.bodyId, i: it.i } : { kind: 'body', bodyId: it.bodyId });
        else if (it.kind === 'comp') for (const id of app.compBodies(it.comp)) hl.push({ kind: 'body', bodyId: id });
        else if (it.kind === 'top') for (const id of app.vp.bodies.keys()) hl.push({ kind: 'body', bodyId: id });
      }
      app.vp.setHover(hl);
      target.row?.classList.add('ap-drop');
    } else {
      app.vp.setHover(null);
      if (target.kind === 'replace') target.tile.classList.add('ap-drop');
      if (target.kind === 'add') this.designGrid.classList.add('ap-drop');
    }
  }

  stopDrag() {
    const dr = this.drag;
    if (!dr) return null;
    this.drag = null;
    window.removeEventListener('keydown', dr.onKey, true);
    dr.ghost.remove();
    dr.tile.classList.remove('ap-lifted');
    this.light(null);
    return dr;
  }
  /** Let go of the swatch in hand (Escape): nothing more happens until the button comes up. */
  cancelDrag() {
    if (this.held) this.held.done = true;
    this.stopDrag();
    this.flush();
  }

  async endDrag(x, y) {
    const target = this.dropTarget(x, y);
    const dr = this.stopDrag();
    const rec = dr.tile.ap.rec;
    const app = this.app;
    try {
      if (target?.kind === 'apply') await app.applyAppearance(rec, app.appearanceTargets(target.items));
      else if (target?.kind === 'replace') app.replaceAppearance(target.fromId, rec);
      else if (target?.kind === 'add') app.addAppearanceToDesign(rec);
    } catch (e) {
      toast(e.message || String(e), 'error');
    }
    this.flush();
  }

  // ------------------------------------------------------------------ menus
  menu(t, x, y) {
    const { rec, where, entry, file } = t.ap;
    showMenu(where === 'design' ? this.designMenu(rec, entry) : this.libraryMenu(rec, where, file), { x, y });
  }

  designMenu(rec, entry) {
    const app = this.app;
    const used = !!entry?.used;
    const canUnassign = L.canUnassign(app.doc.data, rec.id);
    const anyUnused = app.appearancesInDesign().some((e) => !e.used);
    return [
      { label: 'Edit…', icon: 'edit', action: () => this.edit(rec.id) },
      { label: 'Duplicate', icon: 'copy', action: () => this.run(() => app.duplicateAppearance(rec.id)) },
      { label: 'Select Objects Applied To', icon: 'select', action: () => this.selectApplied(rec) },
      this.favoriteItem(rec),
      { label: 'Copy to My Appearances', icon: 'folder', action: () => this.copyToMy(rec) },
      { sep: true },
      { label: 'Delete', icon: 'trash', disabled: used, tooltip: used ? 'In use: Unassign and Delete takes it off everything first' : undefined, action: () => this.run(() => app.deleteAppearance(rec.id)) },
      { label: 'Unassign and Delete', icon: 'trash', disabled: !canUnassign, tooltip: canUnassign ? undefined : 'It comes from the physical material of the bodies that show it: give them another material, or drop another appearance on them', action: () => this.unassign(rec) },
      { label: 'Delete All Unused', icon: 'trash', disabled: !anyUnused, action: () => this.run(() => app.deleteUnusedAppearances()) },
    ];
  }

  libraryMenu(rec, where, file) {
    const app = this.app;
    if (where === 'favorites') return [this.favoriteItem(rec)];
    if (where !== 'my') return [this.favoriteItem(rec)];
    return [
      this.favoriteItem(rec),
      ...(this.myFolder ? [{ label: 'Show in Folder', icon: 'folder-open', action: () => app.showMyAppearanceFile(file) }] : []),
      { sep: true },
      { label: 'Delete', icon: 'trash', action: () => this.deleteMy(rec, file) },
    ];
  }

  favoriteItem(rec) {
    const app = this.app;
    return app.isFavoriteAppearance(rec.id)
      ? { label: 'Remove from Favorites', icon: 'star-off', action: () => app.setFavoriteAppearance(rec, false) }
      : { label: 'Add to Favorites', icon: 'star', action: () => app.setFavoriteAppearance(rec, true) };
  }

  run(fn) {
    try { fn(); } catch (e) { toast(e.message || String(e), 'error'); }
  }

  selectApplied(rec) {
    const app = this.app;
    const items = app.appearanceObjects(rec.id);
    if (!items.length) {
      // set on faces that are not there now (a change took them away): kept, so they come back with the faces
      const gone = L.references(app.doc.data, rec.id).faces;
      toast(gone
        ? `Nothing shows ${rec.name} now: ${gone === 1 ? 'the face it was given to is gone' : `the ${gone} faces it was given to are gone`}. It is kept, and shows again if ${gone === 1 ? 'that face comes' : 'those faces come'} back.`
        : `Nothing shows ${rec.name}`, 'info', gone ? 6000 : undefined);
      return;
    }
    app.setSelection(items);
  }

  unassign(rec) {
    this.run(() => {
      const left = this.app.unassignAndDeleteAppearance(rec.id);
      if (left) toast(`${rec.name} stays on ${plural(left, 'body', 'bodies')}: it comes from their physical material`, 'info', 6000);
    });
  }

  async copyToMy(rec) {
    try {
      const r = await this.app.copyToMyAppearances(rec);
      toast(`Appearance saved: ${r.path}`, 'ok', 5000);
    } catch (e) {
      toast(`Save failed: ${e.message || e}`, 'error');
    }
  }

  async deleteMy(rec, file) {
    try {
      const r = await this.app.deleteMyAppearance(file);
      toast(r.trashed ? `${rec.name} moved to the Recycle Bin` : r.movedTo ? `${rec.name} moved to ${r.movedTo}` : `${rec.name} deleted from My Appearances`, 'ok', 5000);
    } catch (e) {
      toast(`Delete failed: ${e.message || e}`, 'error');
    }
  }

  // ------------------------------------------------------------------ editing
  edit(id) {
    if (this.editor) { this.editor.focus(); return; }
    const app = this.app;
    if (!app.appearanceRecord(id)) return;
    this.dlg.el.classList.add('ap-busy');
    this.editor = new AppearanceEditor(app, id, {
      dialog: this.dlg.el,
      swatches: this.swatches,
      onClose: () => { this.editor = null; this.dlg?.el.classList.remove('ap-busy'); this.updateHint(); this.flush(); },
    });
    this.updateHint();
  }

  /** Ctrl+Z while the editor is open puts the edit back (the editor's own Cancel); else the app's undo goes on. */
  async beforeUndo() {
    if (!this.editor) return false;
    this.editor.cancel();
    return true;
  }
  /** Redo waits while the editor is open (the edit in progress is the newest step). */
  async beforeRedo() { return !!this.editor; }

  // ------------------------------------------------------------------ the canvas while the dialog is open
  // Bodies/Components: the canvas picks as always (a pick, then a drop on it, goes on all the picks). Faces: it picks faces.
  pointerMove(info) {
    if (this.applyTo.value !== 'faces') return false;
    const it = pick(this.app.vp, info.x, info.y, FACE);
    this.app.vp.setHover(it?.bodyId ? it : null);
    return true;
  }
  click(info) {
    if (this.applyTo.value !== 'faces') return false;
    const it = pick(this.app.vp, info.x, info.y, FACE);
    this.app.clickSelect(it?.bodyId ? { kind: 'face', bodyId: it.bodyId, i: it.i, faceType: it.faceType } : null, info.ctrl || info.shift);
    return true;
  }
  regionSelect(reg, crossing) {
    const app = this.app;
    if (this.applyTo.value === 'faces') app.setSelection(app.regionItems(reg, crossing, FACE));
    else app.selectRegion(reg, crossing, false);
  }
  paintPick(x, y) {
    const app = this.app;
    if (this.applyTo.value !== 'faces') { app.paintAt(x, y); return; }
    const it = pick(app.vp, x, y, FACE);
    if (it?.bodyId && !app.selection.some((s) => s.kind === 'face' && s.bodyId === it.bodyId && s.i === it.i)) app.setSelection([...app.selection, { kind: 'face', bodyId: it.bodyId, i: it.i, faceType: it.faceType }]);
  }

  cleanup() {
    this.stopDrag();
    this.editor?.cancel();
    cancelAnimationFrame(this.frame);
    for (const off of this.offs) off();
    this.offs = [];
    this.swatches?.dispose();
    this.app.vp.setHover(null);
    if (this.app.command === this) this.app.endCommand();
    this.dlg?.close();
  }
  cancel() { this.cleanup(); }
}
