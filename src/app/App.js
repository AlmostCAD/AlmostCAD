// JDCAD application controller: document lifecycle, regeneration, selection, command routing,
// workspace/tab state, pointer + keyboard handling, and the glue between UI panels and the kernel.
import * as THREE from 'three';
import { Emitter, debounce, clone } from '../core/events.js';
import { formatLength, formatAngle } from '../core/units.js';
import { isWeb, WEB_HIDDEN_COMMANDS } from '../core/web.js';
import { Doc } from '../doc/document.js';
import { Regenerator } from '../doc/regen.js';
import { resolveFeature } from '../doc/resolve.js';
import { pick } from '../view/picking.js';
import { normalizeScheme } from '../view/navigation.js';
import { outlineIsClockwise } from '../view/region.js';
import { sameItem, COLORS } from '../view/viewport.js';
import { materialColor } from '../parts/materials.js';
import { h, toast, showMenu, closeMenus, ask, menuOpen, iconEl } from '../ui/dom.js';
import { faultToaster } from './faults.js';
import { renderToolbar } from '../ui/shell.js';
import { host } from '../io/host.js';
import { KERNEL_HEAP_LIMIT } from '../kernel/client.js';
import { faultWords } from '../kernel/radiuslaw.js';
import { refreshTextFields } from '../sketch/textfields.js'; // 0.114.0: sketch texts with {Name} fields
import { fontFor } from '../sketch/fonts.js';
import { firstModelChange } from '../doc/modelChange.js'; // c120m fix round

// the left button: travel before a press becomes a drag (more on a part: a wobbling click must not move it), and how
// long it is held still before Select Other opens (about a second)
const DRAG_PX = 5;
const COMP_DRAG_PX = 8;
const HOLD_MS = 1000;

export const DEFAULT_PREFS = {
  theme: 'device',          // device | dark | light
  navScheme: 'standard',
  orbit: 'constrained',
  cameraPivot: true,
  reverseZoom: false,
  camera: 'perspectiveOrtho',
  animateViews: false,
  glide: false,
  fov: 30,
  displayFormat: 'fractional',
  denom: 64,
  decimals: 3,
  meshQuality: 1,
  autosaveMinutes: 1,       // the recovery copy (src/app/recovery.js): every minute while there is something new
  showGrid: true,
  marking: true,
  autoHideSketch: true,     // General > Design > Auto hide sketch on feature creation (default on)
  drawingDenom: 16,         // Preferences > Drawing > Linear Dimension Precision, for new drawings (1/16)
  drawingAngDecimals: 0,    // and Angular Dimension Precision (whole degrees)
  // Display Settings: Graphics Preset performance (the plain look) | quality | custom; the Environment and
  // Custom's own Effects (Quality always uses QUALITY_EFFECTS, src/view/realistic.js)
  graphicsPreset: 'performance',
  environment: 'photoBooth',
  effects: { environmentDome: false, groundShadow: true, ambientOcclusion: true, antiAliasing: true },
};

export class App extends Emitter {
  constructor({ ui, vp, kernel, prefs }) {
    super();
    this.ui = ui;
    this.vp = vp;
    this.kernel = kernel;
    this.prefs = { ...DEFAULT_PREFS, ...(prefs || {}) };
    this.prefs.navScheme = normalizeScheme(this.prefs.navScheme); // a scheme value older versions saved opens as today's
    // what each body shows (src/app/appearance.js): the appearance set on it, its component or the top level, else its
    // default (its physical material's, its library part's finish, its frame section family's, its kind's)
    vp.appearanceOf = (b) => this.appearanceShown(b.id);
    vp.appearanceOverrideOf = (b) => this.appearanceSet(b.id);
    vp.appearanceRecord = (id) => this.appearanceRecord(id);
    this.cmds = new Map();
    this.doc = new Doc();
    this.docs = [];               // the open designs, in tab order (src/app/documents.js); the boot design is the first
    this.regen = new Regenerator(this);
    this.workspace = 'design';
    this.tab = 'solid';
    this.mode = 'model';          // 'model' | 'sketch' | 'flat'
    this.bodyMenuExtras = [];     // toolsets add body context-menu items: fn(bodyId, bodyInfo) -> items
    this.sketch = null;           // SketchEditor when editing a sketch
    this.command = null;          // active command
    this.selection = [];
    this.hover = null;
    this.filter = null;           // pick filter (Set) or null = default
    this.lastCommand = null;
    this.previewToken = 0;
    this.previewHidden = [];
    this.previewBodies = [];      // the preview's displays (pickable by Move/Copy's Set Pivot)
    this.press = null;            // the left button down in the canvas (click, drag, hold)
    this.bodyNamesDirty = false;
    this._schedulePreview = debounce(() => this._runPreview(), 90);
    this.toolbars = {};
    this.pointer = { x: 0, y: 0 };
  }

  // ===================================================================== formatting
  /**
   * A failed step's words: a fillet or chamfer that named its edges says its size in this design's length format
   * (the kernel's own words are in fractional inches), the rest as the kernel said them.
   */
  faultText(r) {
    const f = r?.fault;
    if (!f?.spec) return r?.message;
    try { return faultWords(f.spec, f.alone, f.together, (v) => this.fmtLen(v)) + (f.more || ''); } catch { return r.message; }
  }

  fmtLen(v, opts = {}) {
    if (!Number.isFinite(v)) return '—';
    const s = this.doc.settings;
    return formatLength(v, { format: s.displayFormat || this.prefs.displayFormat, denom: s.denom || this.prefs.denom, decimals: s.decimals ?? this.prefs.decimals, ...opts });
  }
  fmtAng(v) { return Number.isFinite(v) ? formatAngle(v, this.doc.settings.angleDecimals ?? 1) : '—'; }
  /** Decimal length (sheet thickness, radii, K-factor allowances) — never rounded to a fraction. */
  fmtDec(v, places = 4) {
    if (!Number.isFinite(v)) return '—';
    if ((this.doc.settings.displayFormat || this.prefs.displayFormat) === 'mm') return `${(v * 25.4).toFixed(Math.max(places - 2, 1))} mm`;
    return `${v.toFixed(places)}"`;
  }

  // ===================================================================== commands registry
  // (the web version leaves out what it does not have: AlmostCAM's commands - core/web.js)
  register(defs) { for (const d of defs) if (!(isWeb() && WEB_HIDDEN_COMMANDS.has(d.id))) this.cmds.set(d.id, d); }

  async runCommand(id, args) {
    const c = this.cmds.get(id);
    if (!c) { toast(`Unknown command ${id}`, 'error'); return; }
    if (c.enabled && !c.enabled(this)) return;
    // (0.112.0) another design being built after a tab switch: edits wait for it (c119w: and AlmostCAD's own start)
    if (this._switching || this._starting) return;
    // --- 0.113.0 c114v --- a version opened read-only: what would change it is refused, in words (app/versions.js)
    const ro = this.readOnlyRefusal?.(c);
    if (ro) { toast(ro, 'info', 5000); return; }
    closeMenus();
    if (this.command && !c.keepActive) await this.cancelCommand();
    // a component dragged and not captured yet: captured before a command that works on the model (nothing lost)
    if (c.context === 'model' && !c.keepActive && !c.noCapture) await this.captureBeforeChange?.();
    // model commands leave a contextual environment (flat pattern) first
    if (this.mode === 'flat' && c.context === 'model') await this.exitFlatPattern?.();
    if (this.mode === 'form' && c.context === 'model' && !(await this.exitFormMode(true))) return; // 0.113.0 c119t
    if (!c.noRepeat) this.lastCommand = id;
    const was = this.command;
    try {
      await c.run(this, args);
    } catch (e) {
      // (0.114.0) a version open read-only refusing a change (Delete on its tab): said, not a fault
      if (e?.readOnly) { toast(e.message, 'info', 5000); return; }
      console.error(e);
      toast(e.message || String(e), 'error');
    }
    // (0.113.0 c115a) a command that opened no dialog ended here (add-ins' commandFinished)
    if (this.command === was && !c.addin) this.emit('commandEnded', { def: c, id: c.id, label: c.label }, 'ok');
    this.refreshToolbarState();
  }

  /**
   * Whether a command can run in the workspace shown (the repeat keys Enter / Space, the marking menu's Repeat, Delete):
   * DESIGN runs what is not another workspace's own; a workspace runs its own commands and, RENDER, the DESIGN ones it
   * carries (alsoIn: Appearance, Physical Material, Move/Copy). Never one that is greyed (enabled).
   */
  runsHere(c) {
    if (!c || (c.enabled && !c.enabled(this))) return false;
    const ws = this.workspace || 'design';
    if (ws === 'design') return !(typeof c.context === 'string' && c.context !== 'design' && this.workspaces?.[c.context]);
    return c.context === ws || !!c.alsoIn?.includes(ws);
  }

  /** Activate a command instance (object with optional hooks). */
  setCommand(cmd) {
    this.command = cmd;
    this.refreshToolbarState();
    this.updateHint();
    this.emit('command', cmd);
  }
  async cancelCommand() {
    const c = this.command;
    if (!c) return;
    this.command = null;
    try { await c.cancel?.(); } catch (e) { console.error(e); }
    this.clearPreview();
    this.filter = null;
    this.refreshToolbarState();
    this.updateHint();
    this.vp.requestRender();
    this.emit('command', null);
    this.emit('commandEnded', c, 'cancel'); // (0.113.0 c115a) add-ins' commandFinished
  }
  endCommand() {
    const c = this.command;
    this.command = null;
    this.filter = null;
    this.refreshToolbarState();
    this.updateHint();
    this.emit('command', null);
    if (c) this.emit('commandEnded', c, 'ok'); // (0.113.0 c115a) add-ins' commandFinished
  }

  updateHint(text) {
    // with nothing else to say: a dragged component waiting to be captured says what to do with it
    const t = this._starting ? this._starting : this._switching ? `Rebuilding ${this._switching}…` : text ?? this.command?.hint ?? (this.sketch?.tool?.hint) ?? (this.form ? this.form.hint() : null) ?? (this.pendingPos?.size && this.mode === 'model' ? 'Capture Position keeps it. Revert puts it back.' : '');
    this.ui.hint.textContent = t;
    this.ui.hint.classList.toggle('show', !!t);
    this.placeHint();
  }

  /**
   * The hint pill sits at the top middle of the canvas; where it would cover the command dialog's title (a narrow
   * window, a dialog moved to the middle) it moves aside to the roomier side of the dialog, inside the canvas.
   */
  placeHint() {
    const el = this.ui.hint;
    el.style.left = '';
    el.style.transform = '';
    if (!el.classList.contains('show')) return;
    const dlg = this.ui.canvasWrap.querySelector(':scope > .cmd-dialog:not(.collapsed)') || this.ui.canvasWrap.querySelector(':scope > .cmd-dialog');
    if (!dlg) return;
    const p = el.getBoundingClientRect(), d = dlg.getBoundingClientRect(), w = this.ui.canvasWrap.getBoundingClientRect();
    const over = p.right > d.left - 8 && p.left < d.right + 8 && p.bottom > d.top - 4 && p.top < d.bottom + 4;
    if (!over || p.width === 0) return;
    const roomLeft = d.left - w.left - 16, roomRight = w.right - d.right - 16;
    const left = roomLeft >= p.width || roomLeft >= roomRight
      ? Math.max(8, d.left - w.left - 8 - p.width)
      : Math.min(w.width - 8 - p.width, d.right - w.left + 8);
    el.style.left = `${left}px`;
    el.style.transform = 'none';
  }

  refreshToolbarState() {
    const active = this.command?.id || this.sketch?.tool?.id;
    for (const b of this.ui.toolbar.querySelectorAll('.tb-big')) {
      const c = this.cmds.get(b.dataset.cmd);
      // the command open, or one that is switched on (In-canvas Render)
      b.classList.toggle('active', (!!active && b.dataset.cmd === active) || !!c?.on?.(this));
      if (c?.enabled) b.disabled = !c.enabled(this);
    }
    // a workspace with its own history (SHOP: the floor layout) answers Undo / Redo there
    const hist = this.wsView()?.history || this.doc.history;
    this.ui.btnUndo.disabled = !hist.canUndo();
    this.ui.btnRedo.disabled = !hist.canRedo();
  }

  // ===================================================================== workspaces / tabs
  setWorkspaces(defs) { this.workspaces = defs; }
  workspaceMenu() {
    return Object.entries(this.workspaces).map(([id, ws]) => ({
      label: ws.label, icon: ws.icon, checked: this.workspace === id,
      action: () => this.setWorkspace(id),
    }));
  }
  /**
   * The workspace shown when it is not DESIGN (DRAWING, SHOP): its own activation, browser tree, keys, canvas
   * handling and history — or null in DESIGN. Each one registers itself: app.workspaceViews[id] = view, with any of
   * activate() / deactivate() / key(e) / renderBrowser(B) / pointerDown|Move|Up(info) / dblclick(info) /
   * rightClick(info) / pointerLeave() / history {canUndo, canRedo, undo, redo}.
   */
  wsView() { return this.workspaceViews?.[this.workspace] || null; }
  async setWorkspace(id) {
    if (id === this.workspace || !this.workspaces[id]) return;
    if (this.mode === 'sketch') await this.sketch.finish();
    if (this.mode === 'flat') await this.exitFlatPattern?.();
    if (this.mode === 'form' && !(await this.exitFormMode(true))) return; // 0.113.0 c119t
    await this.cancelCommand();
    const prevView = this.wsView();
    this.workspace = id;
    // (kept with the design: it opens again where it was left - loadDoc)
    if (this.doc?.data) this.doc.data.workspace = id;
    this.tab = this.workspaces[id].tabs[0].id;
    await prevView?.deactivate?.();
    this.emit('workspace', id);
    this.renderToolbar();
    const view = this.wsView();
    if (view?.activate) await view.activate();
    else this.vp.requestRender();
    this.refreshToolbarState();
  }
  setTab(id) { this.tab = id; this.renderToolbar(); this.emit('tab', id); }
  renderToolbar() {
    const ws = this.workspaces[this.workspace];
    let tabs = ws.tabs;
    let active = this.tab;
    if (this.mode === 'sketch' && this.workspace === 'design') {
      tabs = [ws.sketchTab, ...ws.tabs.filter((t) => !t.hideInSketch)];
      if (!this._sketchTabChosen) active = ws.sketchTab.id;
    } else if (this.mode !== 'model' && ws.modeTabs?.[this.mode]) {
      // contextual environments (flat pattern, ...) show only their own tab
      tabs = [ws.modeTabs[this.mode]];
      active = tabs[0].id;
    }
    if (!tabs.some((t) => t.id === active)) active = tabs[0].id;
    this.tab = active;
    renderToolbar(this, this.ui, ws, tabs, active);
  }

  // ===================================================================== documents
  // (0.112.0) several designs open at once, a tab each: app.docs, app.doc = the one shown. setTitle, loadDoc, addDoc,
  // activateDoc, newDocument, openDocument, save, saveAs, saveAll, closeDocument... live in src/app/documents.js

  // ===================================================================== edits + regen
  /**
   * Make an undoable change: snapshot, mutate, regenerate from `from` (index or feature id).
   */
  async commit(label, mutate, from = 0, { snapshotMarker } = {}) {
    this.assertWritable?.(); // --- 0.113.0 c114v --- (a version opened read-only)
    // a dragged component's position waiting: captured first, its own undo step
    if (this.pendingPos?.size && !this._capturing) await this.capturePositions();
    // (0.103.0) the design is being changed: picks with no name no longer learn one (they would learn the changed model's)
    if (this.regen) this.regen.learn = false;
    this.doc.history.push(label, { marker: snapshotMarker });
    let res;
    try {
      res = await mutate(this.doc);
    } catch (e) {
      this.doc.history.undo();
      this.doc.history.redoStack.pop();
      throw e;
    }
    this.doc.touch(label);
    const idx = typeof from === 'string' ? Math.max(0, this.doc.featureIndex(from)) : from;
    await this.regenerate(idx);
    this.refreshToolbarState();
    this.configAfterEdit?.(); // 0.113.0 c114c: a configured value changed here: this configuration only, or all
    return res;
  }

  /**
   * Undoable change that leaves the model alone (body / design names, named views, ...): snapshot, mutate, mark the
   * document modified and refresh the UI. Undo restores it without regenerating (see afterHistory).
   */
  editState(label, mutate) {
    this.assertWritable?.(); // --- 0.113.0 c114v --- (a version opened read-only)
    this.doc.history.push(label);
    try {
      mutate(this.doc);
      this.syncCopyNames();
    } catch (e) {
      this.doc.history.discard();
      throw e;
    }
    this.doc.touch(label);
    for (const [id, b] of this.vp.bodies) b.name = this.doc.bodyState(id).name || b.name;
    this.refreshBodyColors();
    this.emit('display');
    this.refreshToolbarState();
    this.configAfterEdit?.(); // 0.113.0 c114c
  }

  /**
   * Every shown body in the colour of its physical material (or its own look) and in its appearance: after a material
   * or appearance edit, undo or redo.
   */
  refreshBodyColors() {
    for (const [id, b] of this.vp.bodies) this.vp.setBodyColor(id, materialColor(this.doc.materialOf(id)) ?? b.baseColor);
    this.refreshAppearances();
  }

  async regenerate(from = 0, opts = {}) {
    // a new geometry engine the design was not rebuilt in (it kept stopping it): this rebuild is the whole design
    const stale = this._kernelStale;
    if (stale) { this._kernelStale = false; from = 0; opts = { ...opts, full: true }; }
    const r0 = this.kernel.restarts || 0;
    // (0.118.0 B7) a change made while a new engine starts or the design is rebuilt in it: run after that rebuild (its
    // regeneration skips the wait - it would otherwise run on an engine with nothing in it). The rebuild itself does not wait
    if (!opts.rebuild && this.kernel.engineReady && !this.kernel.ready) await this.kernel.engineReady();
    // 0.114.0: a sketch text whose {Name} fields read new words (a parameter or a configuration changed) is laid out
    // again first, and the rebuild starts at its sketch
    try { const k = await refreshTextFields(this.doc, fontFor); if (k >= 0 && k < from) from = k; } catch (e) { console.warn('[text] fields', e); }
    try {
      await this.regen.run(from, opts);
      // the design went into a new engine whole: it no longer stops it (the change that did was undone)
      if (stale && (this.kernel.restarts || 0) === r0) { this._failedRebuilds = 0; this._quickStops = 0; }
    } catch (e) {
      console.error('regen failed', e);
      // the geometry engine stopped part way: it is being restarted and the design rebuilt (kernelRestarted says so)
      if (!e?.fatal) toast(`Regeneration failed: ${e.message}`, 'error');
    }
    this.emit('regenerated', { rebuild: !!opts.rebuild });
    this.freshenKernel();
  }

  /**
   * The geometry engine keeps some memory of every boolean for good (KERNEL_HEAP_LIMIT): once it has used that much, a
   * new one is started and the design rebuilt in it, when nothing is going on (no command, gesture, play or crash
   * check: the crash check freshens it itself between two places). Quiet: nothing changes for the user but a short wait.
   * Resolves true when it restarted the engine.
   * (0.118.0 B7) Not while an AI tool call runs, nor while any other call waits on the engine: a restart there rejected
   * the call (and the next one asked an engine with nothing in it), so an AI's Move/Copy measured its good copy as "a
   * shape that is not a whole solid" and took it back. The tool call freshens it once it is done (automation/api.js).
   */
  async freshenKernel() {
    if (this._freshening || this._crashChecking || this._freshenOff || this.kernel.restarting) return false;
    this._freshening = true;
    try {
      const st = await this.kernel.call('stats').catch(() => null);
      if (!st || !(st.heap > this.heapLimit)) return false;
      if (this.command || this.live?.gesture || this.motion?.playing || this.regen?.running || this.regen?.queued) return false;
      if (this.automation?.active || this.kernel.busy) return false;
      // (0.118.0 B7) nor while a drag is under way in the canvas (a pick box, a component dragged) or a sketch or form
      // is open: they ask the engine as the pointer moves. A command dialog open holds it off as above
      if (this.press || this.sketch || this.form) return false;
      await this.kernel.restart('The geometry engine had used a lot of memory', { quiet: true });
      await this.kernel.rebuilt;
      this.heldDesign();
      return true;
    } finally {
      this._freshening = false;
    }
  }

  /** The geometry engine's heap past which a new engine is started (tests set `_heapLimitForTests`). */
  get heapLimit() { return this._heapLimitForTests ?? KERNEL_HEAP_LIMIT; }

  /**
   * After a quiet restart: a design that by itself takes most of KERNEL_HEAP_LIMIT gains nothing from new engines (each
   * would be rebuilt as full again), so it is not freshened again until another design is opened.
   */
  async heldDesign() {
    const st = await this.kernel.call('stats').catch(() => null);
    if (st && st.heap > this.heapLimit * 0.75) {
      this._freshenOff = true;
      console.warn('[kernel] this design itself takes', Math.round(st.heap / 1048576), 'MB: no more quiet restarts for it');
    }
    return !this._freshenOff;
  }

  /**
   * The geometry engine stopped part way (OpenCascade ran out of memory or stack) and a new one was started: rebuild
   * the design in it. The design itself lives here, so nothing is lost; only what the old engine had worked out is
   * worked out again. When the rebuild itself stopped the new engine, twice running, the design stops it (a feature that
   * runs it out of stack): it is not rebuilt again by itself (that would go round for good); the user is told, and the
   * next change (an undo) rebuilds the whole design (regenerate, _kernelStale).
   */
  async kernelRestarted(why, { quiet = false } = {}) {
    console.warn('[kernel] restarted:', why);
    const n = this.kernel.restarts || 0;
    // a backstop for any loop: something asked right after every rebuild (a view, a panel) that stops the new engine again. Two stops,
    // each within seconds of the rebuild before it, are that loop. A planned restart (memory) is no stop and counts for nothing
    // A crash check's stops are its own (it leaves the pair out and starts over, three times at most): no loop either, and
    // the rebuilds after them are not the ones a loop is timed from
    const counted = !quiet && !this._crashChecking;
    if (counted) this._quickStops = Date.now() - (this._rebuiltAt || 0) < 5000 ? (this._quickStops || 0) + 1 : 0;
    if ((this._failedRebuilds || 0) >= 2 || this._quickStops >= 2) {
      this._quickStops = 0;
      this._kernelStale = true;
      toast('The geometry engine keeps stopping on this design. Undo the last change, or save, close and open AlmostCAD again.', 'error', 12000);
      return;
    }
    // a planned restart (memory) says nothing
    if (!quiet) toast('The geometry engine ran out of room and was restarted. Your design is being rebuilt in the new one; nothing is lost.', 'warn', 8000);
    await this.regenerate(0, { full: true, rebuild: true });
    if (counted) this._rebuiltAt = Date.now();
    // another restart while it rebuilt: the rebuild stopped the new engine
    this._failedRebuilds = (this.kernel.restarts || 0) !== n ? (this._failedRebuilds || 0) + 1 : 0;
  }

  /** Called by the regenerator with the worker display payload. */
  applyDisplay(res) {
    const doc = this.doc;
    const list = [];
    let named = false;
    // what is in which component (and which components there are) before visibility is worked out
    // a component's history only its linked copies show (#88) is kept apart: out of every list, there to copy from
    this.bodyAll = res.all || [];
    this.bodyList = this.bodyAll.filter((b) => !b.gone);
    this.compAll = res.comps || [];
    this.compList = this.compAll.filter((c) => !c.gone);
    // Capture Position's regeneration: the parts come back where they were dragged, so the drag's offsets leave now
    if (this._posCapture) { this._posCapture = false; this.vp.posOffsets = null; }
    // (0.86.0) the names in use, so a second screw of a kind gets a name of its own (an AI picks parts by name)
    const inUse = new Map();
    for (const x of res.bodies) { const n = doc.bodyState(x.id).name; if (n) inUse.set(n, (inUse.get(n) || 0) + 1); }
    for (const b of res.bodies) {
      const st = doc.bodyState(b.id);
      // a linked copy's body (#88) is called what its component's body is called (a rename there shows on every copy)
      const rootName = b.mirror ? doc.data.bodies?.[b.mirror.root]?.name || null : null;
      if (rootName && st.name !== rootName) { st.name = rootName; st.autoName = rootName; st.autoHint = b.nameHint || null; named = true; }
      // a name JDCAD gave follows what the body is (a frame changed to another size, a screw fitted longer); a name
      // the user typed stays (st.name no longer equals st.autoName). A duct fitting's name is its kind and a number
      // ("Straight 2"), the same whatever its size: a size change keeps it (0.85.0: AI control had renamed it under
      // the caller's feet). An AlmostCAM fitting is named after its type, which can change.
      const keepsName = b.kind === 'duct' && b.meta?.duct?.fit && b.meta.duct.fit !== 'jductcam';
      const stale = !rootName && !keepsName && st.name && st.autoName === st.name && (b.nameHint || null) !== (st.autoHint ?? null);
      if (!st.name || stale) {
        let nm = null;
        for (const fn of this.bodyNamers || []) { try { nm = fn(b, doc); } catch { nm = null; } if (nm) break; }
        let name = nm || b.nameHint || doc.nextName('Body');
        // hardware put in more than one place: "1/2-13 x 1-1/2 Hex Cap Screw (2)" and on (the bill of materials still
        // counts them as one kind: it groups by what the part is, not by its name)
        // (0.114.0) so is a file inserted twice (a CAD file's bodies, a mesh): "Bracket" and "Bracket (2)"
        // (0.118.0) and a solid Convert Mesh made (named after the mesh body, which Keep Mesh leaves there too)
        // (0.118.1 B9) and the pieces Unstitch makes of such a body (meta.pieceOf)
        if ((b.meta?.part || b.meta?.imported || b.kind === 'mesh' || b.meta?.fromMesh || b.meta?.pieceOf) && !b.mirror && inUse.get(name)) {
          if (st.name) inUse.set(st.name, Math.max(0, (inUse.get(st.name) || 1) - 1));
          if (inUse.get(name)) { let k = 2; while (inUse.get(`${name} (${k})`)) k++; name = `${name} (${k})`; }
        }
        inUse.set(name, (inUse.get(name) || 0) + 1);
        st.name = name;
        st.autoName = st.name;
        st.autoHint = b.nameHint || null;
        named = true;
      }
      // a physical material shows as its colour (the body's own look stays as its base colour)
      const mc = materialColor(doc.materialOf(b.id));
      list.push({ ...b, baseColor: b.color, color: mc ?? b.color, name: st.name, visible: this.bodyShown(b.id) });
    }
    if (named) doc.dirty = true;
    // keep unchanged meshes
    const keepIds = new Set(list.filter((b) => b.same).map((b) => b.id));
    const rebuild = list.filter((b) => !b.same && b.mesh);
    const allIds = new Set(list.map((b) => b.id));
    for (const [id, b] of [...this.vp.bodies]) {
      if (!allIds.has(id)) {
        this.vp.groups.bodies.remove(b.group); this.vp.disposeObject(b.group); this.vp.bodies.delete(id);
      } else if (keepIds.has(id)) {
        const st = doc.bodyState(id);
        b.visible = this.bodyShown(id);
        b.name = st.name;
        const want = materialColor(doc.materialOf(id)) ?? b.baseColor;
        if (b.color !== want) { b.color = want; b.look = null; }
        this.vp.styleBody(b);
      }
    }
    if (rebuild.length) this.vp.setBodies(rebuild, { keep: true });
    // the active component (if it is still there): the rest fades
    this.refreshGhosts();
    // prune selection of vanished bodies (and components)
    this.selection = this.selection.filter((s) => (!s.bodyId || this.vp.bodies.has(s.bodyId)) && (s.kind !== 'comp' || this.compById(s.comp)));
    this.vp.setSelected(this.highlightItems(this.selection));
    // the bodies in their appearances, their faces found again
    this.refreshAppearances();
    this.emit('display');
    this.vp.requestRender();
  }

  // ===================================================================== undo / redo
  async undo() {
    // a command open undoes nothing (it is cancelled), except one that keeps working on the design while open (the
    // Appearance dialog: Ctrl+Z takes back its last change; its own edit in progress first)
    if (this.command && !this.command.keepsUndo) { await this.cancelCommand(); return; }
    if (this.command?.beforeUndo && (await this.command.beforeUndo())) return;
    this.endLiveGestures();
    // a workspace with work still settling (the takeoff's player run) puts it into the document first
    this.wsView()?.settle?.();
    const own = this.wsView()?.history;
    if (own) { await own.undo(); this.refreshToolbarState(); return; }
    // a dragged component's position waiting: Ctrl+Z puts it back first (the drag is the last thing done)
    if (this.revertPositions?.()) return;
    if (this.mode === 'sketch' && this.sketch?.undo()) return;
    if (this.mode === 'form' && this.form) { const l = this.form.undo(); toast(l ? `Undo ${l}` : 'Nothing to undo in this form', 'info', 1200); this.refreshToolbarState(); return; } // 0.113.0 c119t
    const before = modelKey(this.doc.data), prev = this.doc.data; // c120m fix round: the rebuild starts where they differ
    const label = this.doc.history.undo();
    if (!label) return;
    this.doc.touch('undo');
    if (this.mode === 'sketch') await this.exitSketchMode(false, true);
    await this.afterHistory(before, prev);
    toast(`Undo ${label}`, 'info', 1200);
    this.refreshToolbarState();
  }
  async redo() {
    if (this.command?.beforeRedo && (await this.command.beforeRedo())) return;
    this.endLiveGestures();
    this.wsView()?.settle?.();
    const own = this.wsView()?.history;
    if (own) { await own.redo(); this.refreshToolbarState(); return; }
    if (this.mode === 'sketch' && this.sketch?.redo()) return;
    if (this.mode === 'form' && this.form) { const l = this.form.redo(); if (l) toast(`Redo ${l}`, 'info', 1200); this.refreshToolbarState(); return; } // 0.113.0 c119t
    const before = modelKey(this.doc.data), prev = this.doc.data;
    const label = this.doc.history.redo();
    if (!label) return;
    this.doc.touch('redo');
    await this.afterHistory(before, prev);
    toast(`Redo ${label}`, 'info', 1200);
    this.refreshToolbarState();
  }
  /**
   * A study playing, a glide or a held slider ends where it is (its own undo step) before undo or redo: Ctrl+Z then
   * takes back the play, as it takes back a drag.
   */
  endLiveGestures() {
    this.motion?.pause();
    this.live?.stopGlide?.();
    if (this.live?.gesture) this.live.end();
  }

  /** After undo / redo: regenerate only when the model itself changed (drawing edits never touch it). */
  async afterHistory(before, prev = null) {
    // a design the engine keeps stopping on is tried again after any undo or redo (a rename's too: the toast says undo)
    if (modelKey(this.doc.data) === before && !this._kernelStale) {
      // nothing to rebuild: bring names and visibility back in line with the restored document
      for (const [id, b] of this.vp.bodies) {
        const st = this.doc.bodyState(id);
        b.name = st.name || b.name;
        if (b.visible !== this.bodyShown(id)) this.vp.setBodyVisible(id, this.bodyShown(id));
      }
      this.refreshBodyColors();
      this.sketchLayer?.rebuild();
      this.constructLayer?.rebuild();
      this.setTitle();
      this.emit('docRestored');
      this.emit('display');
      this.browser?.render();
      return;
    }
    // (c120m fix round) only the steps from the first one that differs are built again: the engine keeps the ones before
    // (an undo of the last step of a big mesh's design no longer reads and repairs the whole mesh again)
    await this.regenerate(this._kernelStale || !prev ? 0 : firstModelChange(prev, this.doc.data));
  }

  // ===================================================================== selection
  setSelection(items, meta = null) {
    this.selection = items;
    this.vp.setSelected(this.highlightItems(items));
    this.emit('selection', items, meta);
  }
  /** What a selection lights up in the viewport: picked geometry, and every body of a picked component. */
  highlightItems(items) {
    const out = items.filter((s) => s.bodyId);
    for (const s of items) if (s.kind === 'comp') for (const id of this.compBodies?.(s.comp) || []) out.push({ kind: 'body', bodyId: id });
    return out;
  }
  /** A click's pick (canvas or browser row) into the selection: rules, in selection.js clickSelect. */
  toggleSelect(item, additive) { this.clickSelect(item, additive); }

  /**
   * Stable reference for a picked face/edge (signature from the worker). (0.103.0) With the name of the face (or of the
   * two faces of the edge) the kernel gave it, so the pick follows it through later edits; names: false for what keeps
   * finding its faces by shape until its own update (face finishes, selection sets, parts, sketch projections).
   */
  async refFor(item, index = this.doc.marker - 1, { names = true } = {}) {
    if (item.kind === 'face' || item.kind === 'edge') {
      // an item restored from a stored reference (edit dialogs) already carries its signature: keep it
      if (item.sig) return { kind: item.kind, body: item.body || item.bodyId, sig: item.sig, ...(item.pm ? { pm: item.pm } : {}), ...(names && item.nm ? { nm: item.nm } : {}) };
      // on a part a slider (machine axis) or a component move has moved, the move it stands in goes with the reference (pm)
      const { sig, pm, nm } = await this.kernel.call('sig', { index, bodyId: item.bodyId, kind: item.kind, i: item.i });
      return { kind: item.kind, body: item.bodyId, sig, ...(pm ? { pm } : {}), ...(names && nm ? { nm } : {}) };
    }
    if (item.kind === 'vertex') return { kind: 'vertex', body: item.bodyId, p: item.p };
    return item;
  }

  // ===================================================================== preview
  /** Show a live preview of a (doc-form) feature evaluated at `index` (default: the marker). */
  preview(featureDocForm, index = this.doc.marker) {
    this._pendingPreview = { f: featureDocForm, index };
    this._schedulePreview();
  }
  async _runPreview() {
    // one kernel preview at a time: changes made while it runs coalesce into a single follow-up preview
    if (this._previewBusy) { this._previewAgain = true; return; }
    const p = this._pendingPreview;
    if (!p) return;
    const token = ++this.previewToken;
    let payload;
    try {
      payload = resolveFeature(this.regen.ctx(), p.f);
    } catch (e) {
      this.clearPreview();
      this.emit('previewError', e.message);
      return;
    }
    this._previewBusy = true;
    try {
      const r = await this.kernel.call('preview', { index: p.index, feature: payload });
      if (token !== this.previewToken) return;
      // a fillet or chamfer that failed names its edges (r.faulty): the dialog lights them up. A failed
      // preview keeps a change made while it ran (it goes next, as after a good one; clearPreview() dropped it: the
      // fillet's red edges stayed after the edge was taken out) and its error, already out of date, is not shown
      if (r.status === 'error') {
        this.clearPreview(false);
        if (!this.newerPreview(p)) this.emit('previewError', this.regen.pickText(this.doc.feature(p.f.id) || p.f, r, p.index) || this.faultText(r), r.faulty || null);
        return;
      }
      // (0.103.0) a pick of it that is gone or tied, in words, in the dialog's message
      if (r.lost?.length || r.ties?.length) r.message = this.regen.pickText(this.doc.feature(p.f.id) || p.f, r, p.index) || r.message;
      this.showPreview(r);
      this.emit('previewOk', r);
      // the feature form the shown preview was made from (Move/Copy keeps the drawn preview up with a drag)
      this.emit('previewShown', p.f);
    } catch (e) {
      if (token !== this.previewToken) return;
      this.clearPreview(false);
      if (!this.newerPreview(p)) this.emit('previewError', e.message);
    } finally {
      this._previewBusy = false;
      if (this._previewAgain) {
        this._previewAgain = false;
        if (this._pendingPreview && this._pendingPreview !== p) this._runPreview();
      }
    }
  }
  /** A preview asked for while the one from `p` ran: it runs next (the coalesced follow-up). */
  newerPreview(p) { return !!(this._previewAgain && this._pendingPreview && this._pendingPreview !== p); }
  showPreview(r) {
    this.clearPreview(false);
    const vp = this.vp;
    for (const id of r.removed || []) {
      const b = vp.bodies.get(id);
      if (b && b.group.visible) { b.group.visible = false; b.previewHidden = true; this.previewHidden.push(b); }
    }
    for (const b of r.bodies || []) {
      if (!b.mesh) continue;
      const disp = vp.makeBody({ ...b, kind: b.kind });
      disp.mesh.material = vp.bodyMaterial('preview', COLORS.preview);
      disp.group.userData.preview = true;
      vp.groups.preview.add(disp.group);
      this.previewBodies.push(disp);
    }
    vp.realistic?.shadow.markDirty();   // the ground shadow drops what the preview hides
    vp.requestRender();
  }
  clearPreview(cancelPending = true) {
    if (cancelPending) { this.previewToken++; this._pendingPreview = null; this._schedulePreview.cancel(); }
    for (const b of this.previewHidden) { b.group.visible = this.doc.bodyState(b.id).visible !== false; b.previewHidden = false; }
    const g = this.vp.groups.preview;
    if (this.previewHidden.length || g.children.length) this.vp.realistic?.shadow.markDirty();
    this.previewHidden = [];
    this.previewBodies = [];
    for (const c of [...g.children]) { g.remove(c); this.vp.disposeObject(c); }
    this.vp.requestRender();
  }

  // ===================================================================== sketch mode
  async enterSketchMode(featureId, editorFactory) {
    if (this.mode === 'sketch') await this.exitSketchMode(true);
    const idx = this.doc.featureIndex(featureId);
    this._savedMarker = this.doc.marker;
    if (this.doc.marker !== idx + 1) {
      this.doc.setMarker(idx + 1);
      await this.regenerate(Math.min(idx, this._savedMarker));
    }
    this.mode = 'sketch';
    this._tabBeforeMode = this.tab;
    this._sketchTabChosen = false;
    this.sketch = editorFactory(this, this.doc.feature(featureId));
    this.renderToolbar();
    this.emit('mode', 'sketch');
    await this.sketch.enter();
  }

  async exitSketchMode(keepChanges = true, skipRegen = false) {
    if (this.mode !== 'sketch') return;
    const ed = this.sketch;
    this.sketch = null;
    this.mode = 'model';
    if (this._tabBeforeMode && this._tabBeforeMode !== 'sketch') this.tab = this._tabBeforeMode;
    this._tabBeforeMode = null;
    await ed?.exit(keepChanges);
    if (this._savedMarker !== undefined) {
      const m = Math.max(this._savedMarker, ed ? this.doc.featureIndex(ed.feature.id) + 1 : 0);
      this.doc.setMarker(Math.min(m, this.doc.features.length));
      this._savedMarker = undefined;
    }
    this.renderToolbar();
    this.emit('mode', 'model');
    if (!skipRegen) {
      const from = ed ? Math.max(0, this.doc.featureIndex(ed.feature.id)) : 0;
      await this.regenerate(from);
    }
  }

  // ===================================================================== pointer routing
  /**
   * The left button in the canvas: a click picks; held still for a second, Select Other opens; a drag
   * from empty space draws the selection mode's region (window / crossing box, freeform outline, paint stroke); a drag
   * that starts on a part moves its component (Component Drag, or Alt held) — a part that cannot move stays put and
   * its release counts as a click where it was pressed. Inside a command a drag always draws the region.
   */
  bindViewport() {
    const vp = this.vp, dom = vp.dom, nav = vp.nav;
    // the hint pill keeps clear of a command dialog that is moved or sized, and of a window resized
    this.ui.canvasWrap.addEventListener('wf-moved', () => this.placeHint());
    window.addEventListener('resize', () => this.placeHint());
    const rel = (e) => { const r = dom.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener('pointerdown', (e) => {
      dom.focus({ preventScroll: true });
      closeMenus();
      this.emit('canvasPress');
      const p = rel(e);
      this.pointer = p;
      // "empty space" hint for left-drag-orbit schemes
      e._emptySpace = !pick(vp, p.x, p.y, this.pickFilter());
      if (nav.pointerDown(e)) return;
      if (e.button === 2) { this._rdown = { ...p, t: performance.now() }; return; }
      if (e.button !== 0) return;
      const info = this.makeInfo(e, p);
      // a press a command or the sketch takes (a handle dragged, a line drawn) keeps the pointer till it is let go: the
      // value box drawn beside a handle, passed under the pointer, must not take the drag's moves (#86: Move/Copy's
      // arrow stopped half way, and its let-go never came)
      const keep = () => { try { dom.setPointerCapture(e.pointerId); } catch { /* not a real pointer */ } };
      if (handled(this.command?.pointerDown?.(info))) { keep(); return; }
      if (this.form && handled(this.form.pointerDown?.(info))) { keep(); return; } // 0.113.0 c119t
      if (this.sketch && this.sketch.pointerDown(info) === true) { keep(); return; }
      if (handled(this.wsView()?.pointerDown?.(info))) return;
      this.beginPress(e, p);
    });
    dom.addEventListener('pointermove', (e) => {
      const p = rel(e);
      this.pointer = p;
      if (nav.pointerMove(e)) return;
      if (this.press) { this.movePress(e, p); return; }
      const info = this.makeInfo(e, p);
      if (handled(this.command?.pointerMove?.(info))) return;
      if (this.form && handled(this.form.pointerMove(info))) return; // 0.113.0 c119t
      if (this.sketch && this.sketch.pointerMove(info) === true) return;
      if (handled(this.wsView()?.pointerMove?.(info))) return;
      this.updateHover(p);
    });
    dom.addEventListener('pointerup', (e) => {
      const p = rel(e);
      if (nav.pointerUp(e)) return;
      if (e.button === 2 && this._rdown) {
        const moved = Math.hypot(p.x - this._rdown.x, p.y - this._rdown.y);
        this._rdown = null;
        if (moved < 6) {
          // a right-click picks what is under the cursor (unless it is picked already), then the menu; a
          // workspace with its own canvas (SHOP) picks its own things
          const view = this.wsView();
          if (!this.command && !this.sketch && !this.form) {
            // RENDER picks as DESIGN does (designLike)
            if (view && !view.designLike) view.rightClick?.(this.makeInfo(e, p));
            else this.rightClickSelect(p.x, p.y);
          }
          this.openMarkingMenu(e.clientX, e.clientY);
        }
        return;
      }
      if (this.press) { this.endPress(e, p); return; }
      const info = this.makeInfo(e, p);
      if (handled(this.command?.pointerUp?.(info))) return;
      if (this.sketch && this.sketch.pointerUp(info) === true) return;
      this.wsView()?.pointerUp?.(info);
    });
    dom.addEventListener('pointercancel', () => { if (this.press) this.cancelPress(); });
    dom.addEventListener('dblclick', (e) => {
      const p = rel(e);
      const info = this.makeInfo(e, p);
      if (handled(this.command?.dblclick?.(info))) return;
      if (this.form && handled(this.form.dblclick(info))) return; // 0.113.0 c119t
      if (this.sketch && this.sketch.dblclick(info) === true) return;
      if (handled(this.wsView()?.dblclick?.(info))) return;
      this.defaultDblClick(info);
    });
    dom.addEventListener('wheel', (e) => nav.wheel(e), { passive: false });
    dom.addEventListener('pointerleave', () => {
      if (this.wsView()?.pointerLeave) { this.wsView().pointerLeave(); return; }
      if (!this.command && !this.sketch && !this.press) this.updateHover(null);
    });
  }

  /** The left button went down where no handle or sketch geometry took it. */
  beginPress(e, p) {
    const outside = !this.command && !this.sketch && this.mode !== 'flat' && this.mode !== 'form';
    // what the press is on: a part (Component Drag) — inside commands and sketches a drag always draws the region
    const onBody = outside ? pick(this.vp, p.x, p.y, new Set(['face', 'body'])) : null;
    this.press = {
      x0: p.x, y0: p.y, x: p.x, y: p.y, pts: [[p.x, p.y]], active: null, el: null, onBody,
      additive: e.ctrlKey || e.shiftKey || e.metaKey, alt: e.altKey, pointerId: e.pointerId,
    };
    try { this.vp.dom.setPointerCapture(e.pointerId); } catch { /* */ }
    // Select Other: the button held still for about a second (not in a sketch, which picks its own geometry)
    if (!this.sketch && !this.form) this.press.hold = setTimeout(() => this.holdPress(), HOLD_MS);
  }

  movePress(e, p) {
    const pr = this.press;
    pr.x = p.x; pr.y = p.y;
    if (!pr.active) {
      if (pr.selectOther) return;
      const onPart = !!pr.onBody;
      // a drag that starts on a part asks a little more travel: a click that wobbles must not move the part
      if (Math.hypot(p.x - pr.x0, p.y - pr.y0) <= (onPart ? COMP_DRAG_PX : DRAG_PX)) return;
      clearTimeout(pr.hold);
      const o = this.selectOpts();
      if (onPart && (o.compDrag || pr.alt)) {
        // a part a machine axis moves goes only the way its axis lets it (round 9, jointed drag)
        const ax = this.axisDragFor?.(pr.onBody.bodyId);
        if (ax) { pr.active = 'axis'; this.startAxisDrag(ax, pr); } else {
          const c = this.dragCompFor?.(pr.onBody.bodyId);
          pr.active = c ? 'comp' : 'none';
          if (c) this.startCompDrag(c, pr);
        }
      } else {
        pr.active = o.mode;
        this.startRegionDraw(pr);
      }
    }
    if (pr.active === 'comp') this.moveCompDrag(pr);
    else if (pr.active === 'axis') this.moveAxisDrag(pr, e);
    else if (pr.active === 'window' || pr.active === 'freeform') {
      const last = pr.pts[pr.pts.length - 1];
      if (Math.hypot(p.x - last[0], p.y - last[1]) >= 2) pr.pts.push([p.x, p.y]);
      this.drawRegion(pr);
    } else if (pr.active === 'paint') {
      const last = pr.pts[pr.pts.length - 1];
      const n = Math.max(1, Math.ceil(Math.hypot(p.x - last[0], p.y - last[1]) / 4));
      for (let k = 1; k <= n; k++) this.paintStep(last[0] + ((p.x - last[0]) * k) / n, last[1] + ((p.y - last[1]) * k) / n);
      pr.pts.push([p.x, p.y]);
      this.drawRegion(pr);
    }
  }

  endPress(e, p) {
    const pr = this.press;
    this.press = null;
    clearTimeout(pr.hold);
    try { this.vp.dom.releasePointerCapture(pr.pointerId); } catch { /* */ }
    pr.el?.remove();
    if (pr.selectOther) return;   // Select Other opened: the release picks nothing
    if (pr.active === 'comp') { this.endCompDrag(pr); return; }
    if (pr.active === 'axis') { this.endAxisDrag(pr); return; }
    if (pr.active === 'window') {
      const rect = { x0: Math.min(pr.x0, p.x), y0: Math.min(pr.y0, p.y), x1: Math.max(pr.x0, p.x), y1: Math.max(pr.y0, p.y) };
      this.finishRegion({ rect }, p.x < pr.x0, pr.additive);
      return;
    }
    if (pr.active === 'freeform') {
      if (pr.pts.length >= 3) this.finishRegion({ poly: pr.pts }, !outlineIsClockwise(pr.pts), pr.additive);
      return;
    }
    if (pr.active === 'paint') return;
    // a click; a press on a part that does not move is a click where it was pressed
    const info = this.makeInfo(e, pr.active === 'none' ? { x: pr.x0, y: pr.y0 } : p);
    if (handled(this.command?.click?.(info))) return;
    if (this.form && handled(this.form.click(info))) return; // 0.113.0 c119t
    if (this.sketch && handled(this.sketch.click(info))) return;
    this.defaultClick(info);
  }

  cancelPress() {
    const pr = this.press;
    this.press = null;
    if (!pr) return;
    clearTimeout(pr.hold);
    pr.el?.remove();
    if (pr.active === 'comp') this.endCompDrag(pr);
    if (pr.active === 'axis') this.endAxisDrag(pr);
  }

  /** Held still: Select Other opens at the press (the release then picks nothing). */
  holdPress() {
    const pr = this.press;
    if (!pr || pr.active || this.sketch) return;
    const r = this.vp.dom.getBoundingClientRect();
    this.emit('selectOther', { x: pr.x0, y: pr.y0, cx: r.left + pr.x0, cy: r.top + pr.y0, additive: pr.additive });
    // nothing under the cursor (no pop-up): the release is still a click
    pr.selectOther = this.selectOther ? !!this.selectOther.el : true;
  }

  /** The region being drawn: a box (window / crossing), a freeform outline, or a paint stroke. */
  startRegionDraw(pr) {
    if (pr.active === 'window') pr.el = h('div', { class: 'selbox' });
    else {
      const ns = 'http://www.w3.org/2000/svg';
      pr.el = document.createElementNS(ns, 'svg');
      pr.el.setAttribute('class', 'sellasso');
      pr.shape = document.createElementNS(ns, pr.active === 'paint' ? 'polyline' : 'polygon');
      if (pr.active === 'paint') pr.shape.setAttribute('class', 'paint');
      pr.el.append(pr.shape);
    }
    this.ui.overlay.append(pr.el);
    if (pr.active === 'paint') {
      // a new stroke (no Shift / Ctrl) starts from nothing picked, as a box does
      if (!pr.additive && this.sketch && !this.sketch.tool) { this.sketch.sel.clear(); this.sketch.render(); }
      else if (!pr.additive && !this.command && !this.sketch) this.setSelection([]);
      this.paintStep(pr.x0, pr.y0);
    }
  }
  drawRegion(pr) {
    if (pr.active === 'window') {
      const x0 = Math.min(pr.x0, pr.x), y0 = Math.min(pr.y0, pr.y);
      Object.assign(pr.el.style, { left: `${x0}px`, top: `${y0}px`, width: `${Math.abs(pr.x - pr.x0)}px`, height: `${Math.abs(pr.y - pr.y0)}px` });
      pr.el.classList.toggle('crossing', pr.x < pr.x0);
      return;
    }
    pr.shape.setAttribute('points', pr.pts.map((q) => `${q[0]},${q[1]}`).join(' '));
    if (pr.active === 'freeform') pr.el.classList.toggle('crossing', pr.pts.length >= 3 && !outlineIsClockwise(pr.pts));
  }
  /** A paint stroke passing (x, y): what a click there would pick comes in. */
  paintStep(x, y) {
    if (this.sketch) { this.sketch.paintAt?.(x, y); return; }
    if (this.form && !this.command) return; // 0.113.0 c119t: a box picks in a form, a paint stroke does not
    if (this.command) { this.command.paintPick?.(x, y); return; }
    this.paintAt(x, y);
  }
  /** A finished window / crossing box or freeform outline. */
  finishRegion(reg, crossing, additive) {
    // a command open in the sketch (Move/Copy) takes the box for its own selection box
    if (this.command?.inSketch) { this.command.regionSelect?.(reg, crossing); return; }
    if (this.sketch && this.sketch.boxSelect(reg, crossing, additive)) return;
    if (this.command) { this.command.regionSelect?.(reg, crossing); return; }
    if (this.form) { this.form.boxSelect(reg, crossing, additive); return; } // 0.113.0 c119t
    this.selectRegion(reg, crossing, additive);
  }

  makeInfo(e, p) {
    return { e, x: p.x, y: p.y, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, button: e.button };
  }

  /** What a click can pick now (a command's selection box, else the selection filters; components through bodies). */
  pickFilter() {
    if (this.filter) return this.filter;
    const k = this.clickKinds();
    if (k.has('comp')) { k.delete('comp'); k.add('body'); }
    return k;
  }
  pickAt(x, y, filter) {
    if (!filter && !this.command) return this.pickClick(x, y);
    if (this.mode === 'flat' && !this.command) return null; // the flat pattern view is read-only
    return pick(this.vp, x, y, filter || this.pickFilter());
  }

  updateHover(p) {
    if (!p) { if (this.hover) { this.hover = null; this.vp.setHover(null); this.emit('hover', null); } return; }
    const it = this.pickClick(p.x, p.y);
    const same = (a, b) => (!a && !b) || (a && b && a.kind === b.kind && (a.key || b.key ? a.key === b.key : sameItem(a, b)));
    if (!same(it, this.hover)) {
      this.hover = it;
      this.vp.setHover(this.hoverItems(it));
      this.emit('hover', it);
    }
  }

  defaultClick(info) {
    this.clickSelect(this.pickClick(info.x, info.y), info.ctrl || info.shift);
  }
  /** A double-click picks the whole component; a part at the top level: the part. */
  defaultDblClick(info) {
    if (this.mode === 'flat') return;
    const it = this.doubleClickPick(info.x, info.y);
    if (!it) return;
    if (info.ctrl || info.shift) { if (!this.selection.some((s) => s.kind === it.kind && (s.key ? s.key === it.key : s.bodyId === it.bodyId))) this.setSelection([...this.selection, it]); return; }
    this.setSelection([it]);
  }

  // ===================================================================== marking menu
  openMarkingMenu(cx, cy) {
    if (!this.prefs.marking) return;
    this.emit('markingMenu', { x: cx, y: cy });
  }

  // ===================================================================== keyboard
  bindKeys() {
    // a key whose work fails (Ctrl+S on a locked file, Ctrl+V) says so in a toast, never silently (0.112)
    const fault = faultToaster(toast);
    window.addEventListener('keydown', (e) => { this.onKey(e).catch((err) => { console.error('key', e.key, err); fault(err); }); });
    window.addEventListener('keyup', (e) => this.vp.nav.keyUp(e));
    window.addEventListener('blur', () => this.vp.nav.keys.clear());
  }

  async onKey(e) {
    // (0.112.0) another design being built after a tab switch: keys wait for it
    // (c119w) and while AlmostCAD starts (its window shows before the geometry engine is in)
    if (this._switching || this._starting) { if (e.key !== 'F12') e.preventDefault(); return; }
    this.vp.nav.keyDown(e);
    const t = e.target;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    const k = e.key;
    const ctrl = e.ctrlKey || e.metaKey;
    // Ctrl+Z / Ctrl+Y in a text box are the box's own; from a slider, check box or list they are the design's while a
    // dialog that keeps its changes as undo steps is open (Scene Settings, Appearance: drag, change your mind, Ctrl+Z)
    const textEntry = t && (t.tagName === 'TEXTAREA' || t.isContentEditable || (t.tagName === 'INPUT' && !/^(range|checkbox|radio|color|button|submit|reset)$/i.test(t.type || '')));
    const ownUndo = textEntry || (typing && !this.command?.keepsUndo);
    if (ctrl && !e.shiftKey && (k === 'z' || k === 'Z')) { if (ownUndo) return; e.preventDefault(); await this.undo(); return; }
    if (ctrl && (k === 'y' || k === 'Y' || (e.shiftKey && (k === 'z' || k === 'Z')))) { if (ownUndo) return; e.preventDefault(); await this.redo(); return; }
    if (ctrl && (k === 's' || k === 'S')) { e.preventDefault(); if (e.shiftKey) await this.saveAs(); else await this.save(); return; }
    if (ctrl && (k === 'o' || k === 'O')) { e.preventDefault(); await this.openDocument(); return; }
    if (ctrl && e.shiftKey && (k === 'n' || k === 'N')) { e.preventDefault(); await this.newDocument(); return; }
    // (0.112.0) the design tabs: Ctrl+W closes the tab shown, Ctrl+PageDown / Ctrl+PageUp the next / previous tab (not
    // under a window that waits for an answer)
    if (ctrl && !e.altKey && (k === 'w' || k === 'W' || k === 'PageDown' || k === 'PageUp') && !(k.length === 1 && e.shiftKey)) {
      e.preventDefault();
      if (!document.querySelector('.modal-back:not(.nonmodal)')) this.runCommand(k === 'PageDown' ? 'file.next' : k === 'PageUp' ? 'file.previous' : 'file.close');
      return;
    }
    if (ctrl && k === ',') { e.preventDefault(); this.runCommand('prefs'); return; }
    // (0.103.0) Compute All (Ctrl+B) anywhere in DESIGN: in a sketch it finishes the sketch first, as its menu item does
    if (ctrl && !e.shiftKey && !e.altKey && (k === 'b' || k === 'B') && this.workspace === 'design' && !typing) { e.preventDefault(); this.runCommand('computeAll'); return; }
    // Escape with a command dialog's check box, list, slider or text box in focus cancels the command, as it
    // does from the canvas (value boxes answer Escape themselves)
    if (k === 'Escape' && this.command && t?.closest?.('.cmd-dialog')) { e.preventDefault(); await this.cancelCommand(); return; }
    if (typing) return;
    if (menuOpen()) return;
    if (this.wsView()?.key?.(e)) { e.preventDefault(); return; }
    if (this.form && !this.command && this.form.key(e)) { e.preventDefault(); return; } // 0.113.0 c119t: Alt+1 / 2 / 3
    // Copy and Paste (DESIGN's model): what is picked with the steps that make it, into this design or another one
    if (ctrl && !e.shiftKey && !e.altKey && (k === 'c' || k === 'C' || k === 'v' || k === 'V') && this.workspace === 'design' && this.mode === 'model' && !this.command) {
      e.preventDefault();
      if (k === 'c' || k === 'C') this.copyPicked(); else await this.pasteClip();
      return;
    }
    // Paste New (Ctrl+Shift+V): a separate copy, never linked (#88)
    if (ctrl && e.shiftKey && !e.altKey && (k === 'v' || k === 'V') && this.workspace === 'design' && this.mode === 'model' && !this.command) {
      e.preventDefault();
      await this.pasteNew();
      return;
    }
    if (k === 'F6') { e.preventDefault(); this.vp.fitAll(); return; }
    if (k === 'Escape') {
      e.preventDefault();
      if (this.command) { await this.cancelCommand(); return; }
      if (this.sketch && this.sketch.escape()) return;
      if (this.form?.hasSel()) { this.form.setSel(null); return; } // 0.113.0 c119t
      if (this.selection.length) { this.setSelection([]); return; }
      return;
    }
    if (k === 'Enter') {
      if (this.command?.enter) { e.preventDefault(); await this.command.enter(); return; }
      if (this.sketch?.enterKey?.()) { e.preventDefault(); return; }
      if (!this.command && this.runsHere(this.cmds.get(this.lastCommand))) { e.preventDefault(); this.runCommand(this.lastCommand); }
      return;
    }
    if (k === ' ' ) {
      if (!this.command && this.runsHere(this.cmds.get(this.lastCommand))) { e.preventDefault(); this.runCommand(this.lastCommand); }
      return;
    }
    if (k === 'Delete' || k === 'Backspace') {
      if (this.command) {
        // inside a command Delete removes the last pick of the active selection box, never the model
        e.preventDefault();
        if (this.command.deleteKey?.()) return;
        const sel = this.command.dlg?.activeSel;
        if (sel?.items?.length) { sel.items.pop(); sel.set([...sel.items]); this.command.syncSelectionDisplay?.(); }
        return;
      }
      if (this.sketch && this.sketch.deleteSelection()) { e.preventDefault(); return; }
      if (this.form) { if (this.form.hasSel()) { e.preventDefault(); this.runCommand('form.delete'); } return; } // 0.113.0 c119t
      // RENDER sets up a picture of the design: nothing in it is deleted there (DESIGN's Delete waits for DESIGN)
      if (!this.runsHere(this.cmds.get('delete'))) return;
      if (this.selection.length || this.timeline?.selected?.size) { e.preventDefault(); this.runCommand('delete'); }
      return;
    }
    if (ctrl || e.altKey) return;
    if (this.command?.key?.(e) === true) { e.preventDefault(); return; }
    if (this.sketch && this.sketch.key(e) === true) { e.preventDefault(); return; }
    // the selection modes: 1 Window, 2 Freeform, 3 Paint
    if ((k === '1' || k === '2' || k === '3') && (!this.wsView() || this.wsView().designLike)) { e.preventDefault(); this.setSelectMode(['window', 'freeform', 'paint'][+k - 1]); return; }
    // (0.113.0 c115a) Shift + a letter a command claims (Scripts and Add-Ins: Shift+S); else as the letter alone
    if (e.shiftKey && k.length === 1 && this.runShiftKey?.(k.toLowerCase())) { e.preventDefault(); return; }
    // single-key shortcuts
    const key = k.length === 1 ? k.toLowerCase() : k;
    if (key === 's') { e.preventDefault(); this.emit('toolbox', this.pointerClient()); return; }
    // DRAWING, SHOP: the single keys run that workspace's own commands (their context is its id); RENDER (designLike):
    // its own and the DESIGN commands it carries (alsoIn: Appearance's A)
    const view = this.wsView();
    const other = view && !view.designLike ? this.workspace : null;
    const ctxMode = other || this.mode;
    for (const c of this.cmds.values()) {
      if (other && c.context !== other) continue;
      if (view?.designLike && c.context !== this.workspace && !c.alsoIn?.includes(this.workspace)) continue;
      if (c.key === key && (!c.context || c.context === 'any' || c.context === ctxMode || (view?.designLike && c.context === this.workspace) || (Array.isArray(c.context) && c.context.includes(ctxMode)))) {
        if (c.enabled && !c.enabled(this)) continue;
        e.preventDefault();
        this.runCommand(c.id);
        return;
      }
    }
  }
  pointerClient() {
    const r = this.vp.dom.getBoundingClientRect();
    return { x: r.left + this.pointer.x, y: r.top + this.pointer.y };
  }
}

/** Everything in a document that regeneration depends on (drawings, names and other UI state excluded). */
function modelKey(d) {
  return JSON.stringify([d.features, d.params, d.marker, d.settings, d.sheetRules, d.activeSheetRule, d.ductStandards, d.flatPatterns]);
}

/** A handler result counts as handled when it is `true` or a promise (async handlers). */
function handled(r) { return r === true || (!!r && typeof r.then === 'function'); }

/** Selection item normalization (keys for construction refs). */
export function normalizeItem(it) {
  if (!it) return it;
  // a component's origin plane / axis / point is its own pick (not the top level's)
  if (it.kind === 'plane' || it.kind === 'axis' || it.kind === 'point') return { ...it, key: `${it.kind}:${it.ref?.kind}:${it.ref?.name || it.ref?.id || ''}${it.ref?.comp ? `@${it.ref.comp}` : ''}` };
  return it;
}
