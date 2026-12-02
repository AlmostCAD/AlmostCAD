// Several designs open at once (0.112.0): a tab per design in AlmostCAD's bar, each design's open drawings as tabs right
// after it ("<design> - <drawing>"), a "+" tab for New Design. The list's rules are pure in src/doc/openDocs.js; here
// the app keeps `app.docs` (app.doc = the one shown) and switches between them.
//   - one viewport, scene and geometry engine: showing another design rebuilds it in the engine (a full regenerate:
//     about 1 s for 30 bodies, 2 s for 90 in the test container). Its bodies as they were drawn when it was left come
//     back on the screen at once, with its camera, while "Rebuilding <name>…" shows in the hint and edits wait; the
//     rebuilt bodies then take their place. Nothing of one design is ever drawn while another is shown
//   - each design keeps its own undo / redo, unsaved mark, workspace and ribbon tab, camera, active component, timeline
//     marker, browser tree, the drawing and sheet it showed (Doc.view, set when another tab is shown); a command
//     running is cancelled and a sketch open is finished first (as Finish Sketch does); the selection clears
//   - File > New Design / Open / Open Recent, a file opened from Windows or dropped on the window, a recovered copy and
//     New from Template open in a tab of their own; a file already open brings its tab up; a lone untouched Untitled
//     gives way. Closing a design closes its drawing tabs and asks to save once; closing the last leaves a fresh one
import { Doc } from '../doc/document.js';
import { uid } from '../core/events.js';
import { Regenerator } from '../doc/regen.js';
import { placeDoc, closeDoc, findOpen, dirtyNames, docTabs, stepTab, drawingTabName } from '../doc/openDocs.js';
import { h, toast, ask, iconEl, tooltip, hideTooltip } from '../ui/dom.js';
import { host } from '../io/host.js';
import { OPEN_FILTER, SAVE_FILTER, designName, saveAsName } from '../io/designfile.js';

/** A design file by its name (.ac3d, or an older .jdcad). */
export const isDesignFile = (name) => /\.(ac3d|jdcad)$/i.test(String(name || ''));

export function installDocuments(App) {
  const P = App.prototype;

  // ------------------------------------------------------------------ the queue
  /**
   * Switches, opens and closes run one after another (a second tab click waits for the first switch); `app.docSwitch`
   * is the one running (the AI tools wait for it). Calls made from inside one use the plain `_` methods.
   */
  P._docQueue = function (fn) {
    const p = (this._docChain || Promise.resolve()).catch(() => {}).then(fn);
    this._docChain = p;
    this.docSwitch = p;
    p.then(() => { if (this.docSwitch === p) this.docSwitch = null; }, () => { if (this.docSwitch === p) this.docSwitch = null; });
    return p;
  };

  /** A design's own listeners, once: its tab and the window title follow its changes; its recovery copy counts them. */
  P.hookDoc = function (doc) {
    if (doc._appHooked) return;
    doc._appHooked = true;
    doc.on('changed', () => { if (doc === this.doc) this.setTitle(); else this.renderDocTabs(); });
    this.watchRecovery?.(doc);
  };

  // ------------------------------------------------------------------ showing a design
  /**
   * Before another design is shown: a sketch open is finished (as Finish Sketch), a flat pattern left, a command
   * cancelled, a dragged component captured; what this design shows is kept on it (Doc.view) and DESIGN is put back,
   * so each workspace leaves with its own design still in place.
   */
  P.leaveDoc = async function () {
    const doc = this.doc;
    if (!doc) return;
    if (this.mode === 'sketch' && this.sketch) await this.sketch.finish();
    if (this.mode === 'flat') await this.exitFlatPattern?.();
    if (this.mode === 'form') await this.exitFormMode?.(true); // 0.113.0 c119t
    await this.cancelCommand();
    await this.captureBeforeChange?.();
    const nav = this.vp.nav;
    const dw = this.drawingWs;
    doc.view = {
      workspace: this.workspace,
      tab: this.tab,
      cam: { yaw: nav.yaw, pitch: nav.pitch, roll: nav.roll, freeQuat: nav.freeQuat ? nav.freeQuat.clone() : null, target: nav.target.clone(), dist: nav.dist, orthoNow: nav.orthoNow, home: nav.home || null },
      browser: this.browser ? { ...this.browser.open } : null,
      drawing: dw?.drawingId ? { id: dw.drawingId, sheet: dw.sheetIdx, zoom: dw.zoom, pan: [...dw.pan] } : null,
      learn: this.regen?.learn !== false,
    };
    const kept = doc.data.workspace;
    if (this.workspace !== 'design') await this.setWorkspace('design');
    doc.data.workspace = kept; // (setWorkspace wrote DESIGN on it: it opens again where it was left)
    // its bodies as drawn are kept with it (off the screen): shown again at once when it comes back, while the geometry
    // engine rebuilds it (a bigger design takes a second or two), then replaced by the rebuilt ones
    const vp = this.vp;
    this.dropShown(doc);
    doc._shown = { bodies: new Map(vp.bodies), lists: { bodyAll: this.bodyAll, bodyList: this.bodyList, compAll: this.compAll, compList: this.compList } };
    for (const b of vp.bodies.values()) vp.groups.bodies.remove(b.group);
    vp.bodies.clear();
  };

  /** Lets go of the bodies a design not shown keeps (closed, or shown again). */
  P.dropShown = function (doc) {
    const kept = doc?._shown;
    if (!kept) return;
    doc._shown = null;
    for (const b of kept.bodies.values()) { if (!this.vp.bodies.has(b.id) || this.vp.bodies.get(b.id) !== b) this.vp.disposeObject(b.group); }
  };

  /**
   * Shows `doc` in place of the design on screen: a new regenerator, the bodies cleared, every panel told
   * ('docLoaded'), the whole design rebuilt, then what it showed when it was left (Doc.view) or, a design new here,
   * fitted (`fit`) / the home view (`home`) and the workspace it was saved in.
   */
  P._showDoc = async function (doc, { fit = true, home = false } = {}) {
    if (this.mode === 'sketch') await this.exitSketchMode(false);
    await this.cancelCommand();
    this.dropPendingPositions?.();
    this.doc = doc;
    this.hookDoc(doc);
    this.selection = []; this.hover = null;
    const v = doc.view;
    doc.view = null;
    this.regen = new Regenerator(this);
    // (0.103.0) picks saved before names learn theirs as the design was made (until its first change)
    this.regen.learn = v ? v.learn : true;
    this.vp.setBodies([]);
    this._freshenOff = false; // another design: a new engine may help it (freshenKernel)
    if (v?.browser && this.browser) Object.assign(this.browser.open, v.browser);
    if (this.drawingWs) {
      this.drawingWs.drawingId = v?.drawing?.id || null;
      this.drawingWs.sheetIdx = v?.drawing?.sheet || 0;
    }
    this.emit('docLoaded');
    const nav = this.vp.nav;
    // a design shown before: its camera, and its bodies as they were drawn, at once (nothing of another design)
    if (v?.cam) {
      const c = v.cam;
      Object.assign(nav, { yaw: c.yaw, pitch: c.pitch, roll: c.roll, freeQuat: c.freeQuat, dist: c.dist, orthoNow: c.orthoNow, home: c.home });
      nav.target.copy(c.target);
      nav.changed();
    }
    const kept = doc._shown;
    doc._shown = null;
    if (kept) {
      const vp = this.vp;
      for (const [id, b] of kept.bodies) { vp.bodies.set(id, b); vp.groups.bodies.add(b.group); }
      Object.assign(this, kept.lists);
      vp.setSelected([]);
      vp.markSceneDirty();
      vp.requestRender();
      this.lastSwitchShownMs = this._switchT0 ? Math.round(performance.now() - this._switchT0) : null;
    }
    await this.regenerate(0, { full: true });
    if (!v?.cam) {
      if (home) nav.goHome(() => this.vp.fitAll());
      else if (fit) this.vp.fitAll();
    }
    this.setTitle();
    this.refreshToolbarState();
    // the workspace it was left in; a design opened: the one it was saved in, else a takeoff with none said, TAKEOFF
    // (round 7: a takeoff recovered or opened came up in DESIGN, its takeoff out of sight)
    const want = v ? v.workspace : this.workspaces?.[doc.data.workspace] ? doc.data.workspace : doc.data.takeoff?.job ? 'takeoff' : null;
    if (want && want !== this.workspace && this.workspaces?.[want]) await this.setWorkspace(want);
    if (want === 'drawing' && v?.drawing?.zoom && this.drawingWs?.drawing) {
      this.drawingWs.zoom = v.drawing.zoom;
      this.drawingWs.pan = [...v.drawing.pan];
      this.drawingWs.applyTransform();
    }
    if (v?.tab && v.tab !== this.tab && (this.workspaces?.[this.workspace]?.tabs || []).some((t) => t.id === v.tab) && this.mode === 'model') this.setTab(v.tab);
    this.emit('docShown', doc);
  };

  /** Replaces the design on screen with `doc` (its tab takes the place of the one shown). */
  P.loadDoc = async function (doc, opts = {}) {
    if (!this.docs) this.docs = [];
    if (!this.docs.includes(doc)) {
      const i = this.docs.indexOf(this.doc);
      if (i >= 0) this.docs.splice(i, 1, doc); else this.docs.push(doc);
    }
    await this._showDoc(doc, opts);
  };

  /** Shows another open design: "Rebuilding <name>…" in the hint, edits wait until it is built. */
  P._switchTo = async function (doc, { workspace, drawingId } = {}) {
    const t0 = performance.now();
    this._switchT0 = t0;
    this._switching = doc.name || 'Untitled';
    const root = this.ui.appbar?.parentElement;
    root?.classList.add('doc-switching');
    this.updateHint();
    try {
      // a drawing tab: that drawing (on the sheet it showed when it was the one shown), else the design's own tab
      const v = doc.view;
      let open = false;
      if (workspace === 'drawing') {
        if (v) { v.workspace = 'drawing'; if (v.drawing?.id !== drawingId) v.drawing = { id: drawingId, sheet: 0 }; } else open = true;
      } else if (workspace && v) v.workspace = workspace;
      await this._showDoc(doc, { fit: true });
      if (open) await this.drawingWs?.open(drawingId);
    } finally {
      this._switching = null;
      root?.classList.remove('doc-switching');
      this.updateHint();
    }
    this.lastSwitchMs = Math.round(performance.now() - t0);
    this._switchT0 = null;
  };

  /**
   * Shows an open design (its model tab), or one of its drawings ({ workspace: 'drawing', drawingId }). The design
   * shown now is left first (Doc.view keeps what it showed).
   */
  P.activateDoc = function (doc, opts = {}) {
    return this._docQueue(async () => {
      if (!doc || !this.docs.includes(doc)) return;
      if (doc === this.doc) {
        if (opts.workspace === 'drawing') await this.drawingWs?.open(opts.drawingId);
        else if (this.workspace === 'drawing') await this.setWorkspace('design');
        return;
      }
      await this.leaveDoc();
      // its model tab: the design where it was, out of DRAWING
      if (!opts.workspace && doc.view?.workspace === 'drawing') opts = { workspace: 'design' };
      await this._switchTo(doc, opts);
    });
  };

  /** A tab of the row (src/doc/openDocs.js docTabs) brought up. */
  P.showTab = function (tab) {
    if (!tab) return Promise.resolve();
    return tab.kind === 'drawing'
      ? this.activateDoc(tab.doc, { workspace: 'drawing', drawingId: tab.drawingId })
      : this.activateDoc(tab.doc);
  };

  /** The tab row as it stands (pure: openDocs.js). */
  P.docTabList = function () {
    const dw = this.drawingWs;
    return docTabs(this.docs || [this.doc], { doc: this.doc, workspace: this.workspace, drawingId: dw?.drawingId || null });
  };

  /** Next Tab (+1) / Previous Tab (-1): the next tab along the row, round the ends (drawing tabs too). */
  P.stepDocument = function (dir) { return this.showTab(stepTab(this.docTabList(), dir)); };

  // ------------------------------------------------------------------ adding designs
  /** A design opened or made: in a tab of its own (or in the place of a lone untouched Untitled), shown. */
  P._addDoc = async function (doc, opts = {}) {
    // a copy of a file that is open (copied in Explorer) carries the same id: it gets one of its own, so each tab keeps
    // its own recovery copy and the AI tools can tell them apart
    if ((this.docs || []).some((d) => d !== doc && d.data.id === doc.data.id)) doc.data.id = uid('doc');
    const { docs, replaced } = placeDoc(this.docs || [], doc);
    // (a design just closed is not left: its bodies go with it)
    if (this.doc && (this.docs || []).includes(this.doc)) await this.leaveDoc();
    if (replaced) this.dropShown(replaced);
    this.docs = docs;
    await this._showDoc(doc, opts);
    return doc;
  };
  P.addDoc = function (doc, opts = {}) { return this._docQueue(() => this._addDoc(doc, opts)); };

  /** -> true (a new design is up). Kept as a promise of true for the callers that asked before (Save question). */
  P.newDocument = async function (name) {
    const d = new Doc();
    if (name) { d.data.name = String(name).trim(); d.edited = true; }
    await this.addDoc(d, { fit: false, home: true });
    return true;
  };

  /** Kept for the callers that replace the design shown (nothing asks any more: designs open in tabs). */
  P.confirmDiscard = async function () {
    if (!this.doc.dirty) return true;
    return this.askToClose(this.doc);
  };

  /**
   * Opens a design file ({ text, name, path }, or asks for one): a file already open brings its tab up. -> the design
   * (or null).
   */
  P.openDocument = async function (file) {
    const f = file || await host.openFile({ filters: [OPEN_FILTER] });
    if (!f) return null;
    const open = findOpen(this.docs, f.path);
    if (open) {
      await this.activateDoc(open);
      toast(`${open.name} is open`, 'info', 2000);
      return open;
    }
    try {
      const doc = Doc.parse(f.text);
      doc.path = f.path || null;
      doc.data.name = designName(f.name || doc.data.name);
      await this.addDoc(doc);
      if (f.path) host.addRecent(f.path);
      toast(`Opened ${doc.name}`, 'ok', 2000);
      this.emit?.('docOpened', doc); // (0.113.0 c115a) add-ins' documentOpened
      return doc;
    } catch (e) {
      toast(`Could not open: ${e.message}`, 'error');
      return null;
    }
  };

  /** A file dropped on the window (an AlmostCAD design): opened in a tab of its own. */
  P.openDropped = async function (file) {
    let path = null;
    try { path = host.pathForFile(file) || null; } catch { path = null; }
    const text = String(await file.text()).replace(/^﻿/, '');
    return this.openDocument({ text, name: file.name, path });
  };

  // ------------------------------------------------------------------ saving
  /** Saves a design (any tab), to its file or, with none or `as`, to one asked for. -> true | false (cancelled). */
  P.saveDoc = async function (doc = this.doc, { as = false, quiet = false } = {}) {
    if (doc === this.doc) await this.captureBeforeChange?.();
    if (doc === this.doc && this.mode === 'form' && !(await this.exitFormMode(true))) return false; // 0.113.0 c119t: the form finished first
    // --- 0.113.0 c114v --- version history (app/versions.js): an older version open read-only is not saved; every Save
    // keeps the version it replaces (the description asked for first when Preferences say so)
    if (doc.readOnly) { toast(`${doc.name} is an older version, open read-only: Promote it or Save Copy As in Version History`, 'info', 5000); return false; }
    const desc = this.askVersionNote ? await this.askVersionNote(doc, { quiet }) : '';
    if (desc === null) return false;
    const text = doc.serialize();
    if (!doc.path || as) {
      const r = await host.saveFileAs({ defaultName: saveAsName(doc.name), text, filters: [SAVE_FILTER] });
      if (!r) return false;
      if (r.path) { doc.path = r.path; host.addRecent(r.path); }
      if (r.name) doc.data.name = designName(r.name);
      if (r.path && this.saveVersioned) await this.saveVersioned(doc, r.path, text, { desc, fresh: true });
    } else if (this.saveVersioned) {
      await this.saveVersioned(doc, doc.path, text, { desc, write: () => host.saveFile({ path: doc.path, text }) });
    } else {
      await host.saveFile({ path: doc.path, text });
    }
    doc.dirty = false;
    this.clearRecovery?.(doc.data.id); // saved cleanly: the recovery copy goes
    this.setTitle();
    if (!quiet) toast('Saved', 'ok', 1500);
    this.emit?.('docSaved', doc); // (0.113.0 c115a) add-ins' documentSaved
    return true;
  };
  P.save = function () { return this.saveDoc(this.doc); };
  P.saveAs = function () { return this.saveDoc(this.doc, { as: true }); };

  /** Save All: every design with unsaved changes, in tab order; a Save As cancelled stops. -> true when all were saved. */
  P.saveAll = async function () {
    const list = (this.docs || [this.doc]).filter((d) => d.dirty);
    let n = 0;
    for (const d of list) {
      if (!(await this.saveDoc(d, { quiet: true }))) return false;
      n++;
    }
    if (n) toast(n === 1 ? 'Saved' : `${n} designs saved`, 'ok', 1500);
    return true;
  };

  /** The names of the designs with unsaved changes (the close-the-window question lists them). */
  P.dirtyNames = function () { return dirtyNames(this.docs || [this.doc]); };

  // ------------------------------------------------------------------ closing
  /** A design with unsaved changes about to close: Save / Don't Save / Cancel. -> true (it may go) | false. */
  P.askToClose = async function (doc) {
    if (!doc.dirty) return true;
    const r = await ask('Unsaved changes', `Save changes to "${doc.name}"?`, [
      { key: 'save', label: 'Save', primary: true }, { key: 'discard', label: "Don't Save" }, { key: 'cancel', label: 'Cancel' }]);
    if (r === 'cancel' || !r) return false;
    if (r === 'save') return this.saveDoc(doc);
    await this.clearRecovery?.(doc.data.id); // the changes are thrown away: so is their recovery copy
    return true;
  };

  /**
   * Closes designs (each with unsaved changes asked about once, in turn; a Cancel stops, and the ones before it close).
   * Their drawing tabs go with them. The design shown closed: the tab after it comes up (else the one before); the
   * last one closed: a fresh Untitled. -> true when every one closed.
   */
  P._closeDocs = async function (list) {
    // a sketch or a command of the design shown ends first, so its changes are counted in the question
    if (list.includes(this.doc)) {
      if (this.mode === 'sketch' && this.sketch) await this.sketch.finish();
      if (this.mode === 'form') await this.exitFormMode?.(true); // 0.113.0 c119t
      await this.cancelCommand();
    }
    const gone = [];
    for (const d of list) {
      await this.beforeDocClose?.(d); // (0.113.0 c115a) add-ins' beforeClose, before the question
      if (!(await this.askToClose(d))) break;
      gone.push(d);
    }
    if (!gone.length) return false;
    const active = this.doc;
    let docs = this.docs;
    let show = active;
    for (const d of gone) ({ docs, show } = closeDoc(docs, d, show));
    for (const d of gone) this.dropShown(d);
    if (gone.includes(active)) {
      if (this.workspace !== 'design') await this.setWorkspace('design');
      this.docs = docs;
      if (show) await this._switchTo(show);
      else { this.docs = []; await this._addDoc(new Doc(), { fit: false, home: true }); }
    } else {
      this.docs = docs;
      this.renderDocTabs();
    }
    return gone.length === list.length;
  };
  P.closeDocument = function (doc = this.doc) { return this._docQueue(() => this._closeDocs([doc])); };
  P.closeAllDocuments = function () { return this._docQueue(() => this._closeDocs([...(this.docs || [])])); };

  /** A drawing tab closed: that drawing only (the design stays open); shown, DESIGN comes back. */
  P.closeDrawingTab = async function (doc, drawingId) {
    const d = (doc.data.drawings || []).find((x) => x.id === drawingId);
    if (d) d.open = false;
    if (doc === this.doc && this.workspace === 'drawing' && this.drawingWs?.drawingId === drawingId) await this.setWorkspace('design');
    else if (doc !== this.doc && doc.view?.drawing?.id === drawingId && doc.view.workspace === 'drawing') doc.view.workspace = 'design';
    this.renderDocTabs();
  };

  /** Close Tab (Ctrl+W): the tab shown — a drawing tab closes that drawing, a design tab the design. */
  P.closeShown = function () {
    const t = this.docTabList().find((x) => x.active);
    if (t?.kind === 'drawing') return this.closeDrawingTab(t.doc, t.drawingId);
    return this.closeDocument(this.doc);
  };

  // ------------------------------------------------------------------ the tab row and the window title
  /** The window title (the tab shown: "<design>* - AlmostCAD", "<design> - <drawing>* - AlmostCAD") and the tab row. */
  P.setTitle = function () {
    const dirty = this.doc.dirty ? '*' : '';
    const dw = this.workspace === 'drawing' ? this.drawingWs?.drawing : null;
    const shown = dw ? drawingTabName(this.doc.name, dw.name) : this.doc.name;
    this.renderDocTabs();
    host.setTitle(`${shown}${dirty} - AlmostCAD`);
    host.setDirty((this.docs || [this.doc]).some((d) => d.dirty));
  };

  /** Draws the tab row in AlmostCAD's bar: a tab per design, its open drawings after it, then "+" (New Design). */
  P.renderDocTabs = function () {
    const row = this.ui.docTabs;
    if (!row) return;
    // a tooltip shown for a tab of the row drawn before goes with it (a click redraws the row: no pointerleave comes)
    hideTooltip();
    row.innerHTML = '';
    row.setAttribute('role', 'tablist');
    // ... and the new row shows no tooltip until the pointer moves (a tab drawn under a pointer standing still after a
    // click would bring the tooltip back by itself)
    this._tabTipsQuiet = true;
    if (!row._quietHooked) { row._quietHooked = true; row.addEventListener('pointermove', () => { this._tabTipsQuiet = false; }); }
    let group = null;
    let shown = null;
    for (const t of this.docTabList()) {
      const word = t.kind === 'drawing' ? 'Close drawing' : 'Close design';
      // the x is a button (reached with Tab, as the suite's file tabs); its words are the tab's one tooltip
      const close = h('button', { class: 'dt-close', 'aria-label': word }, iconEl('close'));
      const el = h('div', { class: `doc-tab${t.kind === 'drawing' ? ' dw-tab' : ''}${t.active ? '' : ' inactive'}`, role: 'tab', 'aria-selected': t.active ? 'true' : 'false', dataset: { doc: t.doc.data.id, ...(t.drawingId ? { drawing: t.drawingId } : {}) } },
        t.kind === 'drawing' ? iconEl('dw-sheet', 'dt-ico') : t.doc.readOnly ? iconEl('lock', 'dt-ico') : null, h('span', { class: 'dt-name' }, t.label), close);
      // --- 0.113.0 c114v --- a design tab's right-click (Version History…, Save, Close Tab: app/versions.js)
      el.addEventListener('contextmenu', (e) => { hideTooltip(); this.docTabMenu?.(e, t); });
      // the full name and the file (read when it shows: a Save As since this row was drawn is in it); over the x, its words
      tooltip(el, () => (this._tabTipsQuiet ? null : close.matches(':hover')
        ? { title: word, key: t.active ? 'Ctrl+W' : '' }
        : { title: t.name, desc: t.kind === 'drawing' ? `A drawing of ${t.doc.name}${t.doc.path ? ` · ${t.doc.path}` : ''}` : t.doc.readOnly ? `v${t.doc.readOnly.n} of ${t.doc.readOnly.path}, open read-only` : t.doc.path || 'Not saved yet' }));
      const shut = () => (t.kind === 'drawing' ? this.closeDrawingTab(t.doc, t.drawingId) : this.closeDocument(t.doc));
      el.addEventListener('click', (e) => {
        hideTooltip();
        if (e.target.closest('.dt-close')) { shut(); return; }
        this.showTab(t);
      });
      // the middle button closes a tab (and never starts the browser's scroll)
      el.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
      el.addEventListener('auxclick', (e) => {
        if (e.button !== 1) return;
        e.preventDefault();
        hideTooltip();
        shut();
      });
      if (t.kind === 'model') {
        row.append(el);
        group = h('div', { class: 'dw-doc-tabs', role: 'presentation' });
        row.append(group);
      } else group?.append(el);
      if (t.active) shown = el;
    }
    const add = h('button', { class: 'dt-add' }, iconEl('plus'));
    add.onclick = () => this.runCommand('file.new');
    tooltip(add, { title: 'New Design', key: 'Ctrl+Shift+N' });
    row.append(add);
    if (shown) requestAnimationFrame(() => { if (shown.isConnected) shown.scrollIntoView({ inline: 'nearest', block: 'nearest' }); });
  };
}
