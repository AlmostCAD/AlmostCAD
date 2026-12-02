// RENDER > SETUP > Scene Settings: how the picture is set up — a Close-only command dialog with two
// tabs. SETTINGS: ENVIRONMENT (which one, Brightness, Rotation, Background: Solid Color or the environment, its Color),
// GROUND (Ground Plane: the soft shadow under the design, its Offset, Snap to Face), CAMERA (Perspective / Orthographic,
// Focal Length, Exposure, Aspect Ratio). ENVIRONMENT LIBRARY: the current one, the library (Studio, Shop, Outdoor, My
// Environments) — double-click, Enter or drag one onto the canvas to light the scene with it — and Attach Custom
// Environment… (a .hdr / .exr panorama, kept in Documents\JDcad\My Environments). Defaults ▾: Save As Defaults, Restore
// Saved Defaults, Restore Defaults.
// Every change is one undo step (a slider's drag: one, when it is let go) and Ctrl+Z works with the dialog open. The
// scene itself: src/render/workspace.js (RenderWorkspace) and src/render/sceneSettings.js.
import { CommandDialog } from '../ui/dialog.js';
import { h, iconEl, showMenu, toast } from '../ui/dom.js';
import { host } from '../io/host.js';
import { pick } from '../view/picking.js';
import * as S from '../render/sceneSettings.js';
import { sliderRow } from '../ui/sliderrow.js';
import { ENV_GROUPS, ENVIRONMENTS, builtinEnvironment, environmentLabel, myEnvId, myEnvFile, myEnvLabel, myEnvLabels } from '../render/environments.js';
import { parseRgb, rgbText } from '../render/appearanceLayers.js';

const FACE = new Set(['face']);
const DRAG_PX = 4;
const TABS = [{ id: 'settings', label: 'Settings' }, { id: 'library', label: 'Environment Library' }];

/** A control being typed in or dragged: the rows leave it alone when the scene changes meanwhile (dataset.editing). */
const editing = (el) => el.dataset.editing === '1';
const startEdit = (el) => { el.dataset.editing = '1'; };
const endEdit = (el) => { delete el.dataset.editing; };

export class SceneSettingsCmd {
  constructor(app) {
    this.app = app;
    this.id = 'render.sceneSettings';
    this.def = { id: 'render.sceneSettings', label: 'Scene Settings' };
    // its changes are undo steps of the design while it stays open: Ctrl+Z takes back the last one (App.undo)
    this.keepsUndo = true;
    this.offs = [];
    this.snapping = false;
    this.drag = null;
    this.hint = '';
  }

  get ws() { return this.app.renderWs; }
  pref(key, value) {
    const p = (this.app.prefs.sceneSettings ||= {});
    if (value === undefined) return p[key];
    p[key] = value;
    this.app.savePrefs();
    return value;
  }

  start() {
    const app = this.app;
    this.dlg = new CommandDialog(app, { title: 'SCENE SETTINGS', icon: 'scene-settings', okLabel: 'Close', onOK: () => this.cleanup(), onCancel: () => this.cleanup() });
    const d = this.dlg;
    d.cancelBtn.style.display = 'none';
    // two tabs (a full row: the family's segmented buttons)
    this.tab = TABS.some((t) => t.id === this.pref('tab')) ? this.pref('tab') : 'settings';
    this.tabBtns = TABS.map((t) => {
      const b = h('button', { class: t.id === this.tab ? 'on' : '', role: 'tab', 'aria-selected': String(t.id === this.tab) }, t.label);
      b.addEventListener('click', () => this.showTab(t.id));
      return b;
    });
    d.custom(h('div', { class: 'seg ss-tabs', role: 'tablist' }, this.tabBtns)).classList.add('ss-tabrow');
    this.buildSettings();
    this.buildLibrary();
    // Defaults ▾ at the foot's left (three)
    this.defaultsBtn = h('button', { class: 'btn ss-defaults', title: 'Save these settings for designs that have none of their own, or put the defaults back' }, 'Defaults', iconEl('caret-down', 'caret'));
    this.defaultsBtn.addEventListener('click', () => showMenu(this.defaultsMenu(), { anchor: this.defaultsBtn }));
    d.el.querySelector('.fpanel-foot').prepend(this.defaultsBtn);
    // the scene changed (a change here, undo, the AI tool, a design opened): the rows and the library follow
    const later = () => {
      if (this.frame || !this.dlg) return;
      this.frame = requestAnimationFrame(() => { this.frame = 0; this.sync(); });
    };
    this.offs.push(app.on('scene', later), app.on('sceneEnvironment', later), app.on('sceneDefaults', later),
      app.on('sceneLibrary', () => { this.renderLibrary(); later(); }));
    app.setCommand(this);
    this.showTab(this.tab);
    this.sync();
    d.refresh();
  }

  showTab(id) {
    this.tab = id;
    this.pref('tab', id);
    this.tabBtns.forEach((b, i) => { const on = TABS[i].id === id; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    for (const g of this.settingsGroups) g.show(id === 'settings');
    for (const g of this.libraryGroups) g.show(id === 'library');
    // Snap to Face is the Settings tab's: it ends with its row out of sight
    if (id === 'library') { this.stopSnap(); this.stopFocus?.(); this.renderLibrary(); }
  }

  // ------------------------------------------------------------------ the Settings tab
  buildSettings() {
    const d = this.dlg, ws = this.ws;
    const env = d.group('ENVIRONMENT');
    this.envSel = h('select', { class: 'inp', 'aria-label': 'Environment' });
    this.envSel.addEventListener('change', () => ws.setScene({ environment: this.envSel.value }));
    d.custom(this.envSel, 'Environment');
    this.brightness = this.slider('brightness', 'Brightness', S.fmtLux, 'lux');
    this.rotation = this.slider('rotation', 'Rotation', S.fmtDeg, 'deg');
    this.bgSel = h('select', { class: 'inp', 'aria-label': 'Background' }, S.BACKGROUNDS.map((b) => h('option', { value: b.id }, b.label)));
    this.bgSel.addEventListener('change', () => ws.setScene({ background: this.bgSel.value }));
    d.custom(this.bgSel, 'Background');
    this.colorPick = h('input', { type: 'color', 'aria-label': 'Color', title: 'Pick a color' });
    this.colorText = h('input', { class: 'inp', spellcheck: 'false', 'aria-label': 'Color (red, green, blue)' });
    // the picker previews while it is open; the colour is kept (one step) when it closes. A picker cancelled goes back to
    // the kept colour (no change event): nothing is left previewed over it
    this.colorPick.addEventListener('input', () => {
      if (this.colorPick.value.toLowerCase() === ws.savedScene().color) { endEdit(this.colorPick); ws.preview(null); return; }
      startEdit(this.colorPick);
      ws.preview({ color: this.colorPick.value });
    });
    this.colorPick.addEventListener('change', () => { endEdit(this.colorPick); if (!this.dlg) return; ws.preview(null); ws.setScene({ color: this.colorPick.value }); });
    this.colorText.addEventListener('input', () => { startEdit(this.colorText); const c = parseRgb(this.colorText.value); this.colorText.classList.toggle('bad', !c); });
    const commitColor = () => {
      if (!this.dlg) return;
      const c = parseRgb(this.colorText.value);
      if (!c) { this.colorText.classList.add('bad'); return; }
      endEdit(this.colorText);
      ws.setScene({ color: c });
      this.colorText.value = rgbText(ws.scene().color);
      this.sync();
    };
    this.colorText.addEventListener('change', commitColor);
    this.colorText.addEventListener('keydown', (e) => this.boxKeys(e, commitColor));
    this.colorText.addEventListener('blur', () => this.leaveBox(this.colorText));
    this.colorRow = d.custom(h('div', { class: 'ap-color' }, this.colorPick, this.colorText), 'Color');
    d.endGroup();
    const ground = d.group('GROUND');
    this.ground = d.check('ground', 'Ground Plane', ws.scene().ground, { onChange: (inp) => { if (this.dlg) ws.setScene({ ground: inp.value }); } });
    this.groundChk = this.ground.el;
    this.groundChk.setAttribute('aria-label', 'Ground Plane');
    this.offsetBox = h('input', { class: 'inp', spellcheck: 'false', 'aria-label': 'Ground offset' });
    this.offsetBox.addEventListener('input', () => startEdit(this.offsetBox));
    const commitOffset = () => {
      if (!this.dlg) return;
      const v = this.lengthOf(this.offsetBox.value);
      if (v == null) { this.offsetBox.classList.add('bad'); return; }
      endEdit(this.offsetBox);
      this.offsetBox.classList.remove('bad');
      ws.setScene({ groundOffset: v });
      this.offsetBox.value = this.app.fmtLen(ws.scene().groundOffset);
      this.sync();
    };
    this.offsetBox.addEventListener('change', commitOffset);
    this.offsetBox.addEventListener('keydown', (e) => this.boxKeys(e, commitOffset));
    this.offsetBox.addEventListener('blur', () => this.leaveBox(this.offsetBox));
    this.snapBtn = h('button', { class: 'btn small ss-snap', title: 'Snap to Face', 'aria-label': 'Snap to Face', 'aria-pressed': 'false' }, iconEl('snap-ground'));
    this.snapBtn.addEventListener('click', () => (this.snapping ? this.stopSnap() : this.startSnap()));
    this.offsetRow = d.custom(h('div', { class: 'ss-offset' }, this.offsetBox, this.snapBtn), 'Offset');
    d.endGroup();
    const cam = d.group('CAMERA');
    this.camBtns = S.CAMERAS.map((c) => {
      const b = h('button', { title: c.label, 'aria-label': c.label }, iconEl(c.id === 'perspective' ? 'perspective' : 'orthographic'));
      b.addEventListener('click', () => ws.setScene({ camera: c.id }));
      return b;
    });
    d.custom(h('div', { class: 'seg seg-one ss-cam' }, this.camBtns), 'Camera');
    this.focal = this.slider('focalLength', 'Focal Length', S.fmtFocal, 'focal');
    this.exposure = this.slider('exposure', 'Exposure', S.fmtEV, 'ev');
    this.aspectSel = h('select', { class: 'inp', 'aria-label': 'Aspect Ratio' }, S.ASPECTS.map((a) => h('option', { value: a.id }, a.label)));
    this.aspectSel.addEventListener('change', () => ws.setScene({ aspect: this.aspectSel.value }));
    d.custom(this.aspectSel, 'Aspect Ratio');
    const side = (key, label) => {
      const other = key === 'aspectW' ? 'aspectH' : 'aspectW';
      const box = h('input', { class: 'inp', spellcheck: 'false', 'aria-label': `Aspect ratio ${label.toLowerCase()}` });
      box.addEventListener('input', () => startEdit(box));
      const commit = () => {
        if (!this.dlg) return;
        const v = S.parseBox('ratio', box.value);
        const [lo, hi] = S.LIMITS.aspectSide;
        // a side from 0.01 to 10000, and a picture at most ten times as wide as tall (or as tall as wide)
        const r = v / ws.scene()[other];
        if (v == null || v < lo || v > hi || !(r <= S.ASPECT_LIMIT * (1 + 1e-9) && r >= 1 / (S.ASPECT_LIMIT * (1 + 1e-9)))) { box.classList.add('bad'); return; }
        endEdit(box);
        box.classList.remove('bad');
        ws.setScene({ [key]: v });
        box.value = String(Math.round(ws.scene()[key] * 100) / 100);
        this.sync();
      };
      box.addEventListener('change', commit);
      box.addEventListener('keydown', (e) => this.boxKeys(e, commit));
      box.addEventListener('blur', () => this.leaveBox(box));
      return { box, row: d.custom(box, label) };
    };
    this.aspectW = side('aspectW', 'Width');
    this.aspectH = side('aspectH', 'Height');
    this.buildDof(d);
    d.endGroup();
    this.settingsGroups = [env, ground, cam];
  }

  // --- 0.113.0 c115r --- depth of field: off by default; Focus Distance (typed, or picked on the model) and Aperture
  buildDof(d) {
    const ws = this.ws;
    this.dof = d.check('dof', 'Depth of Field', ws.scene().dof, { onChange: (inp) => { if (this.dlg) ws.setScene({ dof: inp.value }); } });
    this.dof.el.setAttribute('aria-label', 'Depth of Field');
    this.focusBox = h('input', { class: 'inp', spellcheck: 'false', 'aria-label': 'Focus distance' });
    this.focusBox.addEventListener('input', () => startEdit(this.focusBox));
    const commitFocus = () => {
      if (!this.dlg) return;
      let v = null;
      try { v = String(this.focusBox.value).trim() ? this.app.doc.evalExpr(this.focusBox.value, 'length') : null; } catch { v = null; }
      const [lo, hi] = S.LIMITS.focusDistance;
      if (!(Number.isFinite(v) && v >= lo && v <= hi)) { this.focusBox.classList.add('bad'); return; }
      endEdit(this.focusBox);
      this.focusBox.classList.remove('bad');
      ws.setScene({ focusDistance: v });
      this.focusBox.value = this.app.fmtLen(ws.scene().focusDistance);
      this.sync();
    };
    this.focusBox.addEventListener('change', commitFocus);
    this.focusBox.addEventListener('keydown', (e) => this.boxKeys(e, commitFocus));
    this.focusBox.addEventListener('blur', () => this.leaveBox(this.focusBox));
    this.focusBtn = h('button', { class: 'btn small ss-snap', title: 'Pick the point to focus on', 'aria-label': 'Pick the point to focus on', 'aria-pressed': 'false' }, iconEl('select'));
    this.focusBtn.addEventListener('click', () => (this.focusing ? this.stopFocus() : this.startFocus()));
    this.focusRow = d.custom(h('div', { class: 'ss-offset' }, this.focusBox, this.focusBtn), 'Focus Distance');
    this.fstopBox = h('input', { class: 'inp', spellcheck: 'false', 'aria-label': 'Aperture' });
    this.fstopBox.addEventListener('input', () => startEdit(this.fstopBox));
    const commitF = () => {
      if (!this.dlg) return;
      const v = S.parseBox('fstop', this.fstopBox.value);
      const [lo, hi] = S.LIMITS.fStop;
      if (!(v >= lo && v <= hi)) { this.fstopBox.classList.add('bad'); return; }
      endEdit(this.fstopBox);
      this.fstopBox.classList.remove('bad');
      ws.setScene({ fStop: v });
      this.fstopBox.value = S.fmtFStop(ws.scene().fStop);
      this.sync();
    };
    this.fstopBox.addEventListener('change', commitF);
    this.fstopBox.addEventListener('keydown', (e) => this.boxKeys(e, commitF));
    this.fstopBox.addEventListener('blur', () => this.leaveBox(this.fstopBox));
    this.fstopRow = d.custom(this.fstopBox, 'Aperture');
  }
  startFocus() {
    this.stopSnap();
    this.focusing = true;
    this.focusBtn.classList.add('on');
    this.focusBtn.setAttribute('aria-pressed', 'true');
    this.hint = 'Select the point to keep sharp';
    this.app.updateHint();
    this.onFocusKey = (e) => { if (e.key === 'Escape' && this.focusing) { e.preventDefault(); e.stopPropagation(); this.stopFocus(); } };
    window.addEventListener('keydown', this.onFocusKey, true);
  }
  stopFocus() {
    if (!this.focusing) return;
    this.focusing = false;
    this.focusBtn?.classList.remove('on');
    this.focusBtn?.setAttribute('aria-pressed', 'false');
    this.hint = '';
    this.app.vp.setHover(null);
    this.app.updateHint();
    window.removeEventListener('keydown', this.onFocusKey, true);
  }
  /** The focus distance to a point on the model: how far in front of the camera it is. */
  focusOn(p) {
    const vp = this.app.vp, cam = vp.nav.camera;
    const f = vp.nav.forward();
    const d = (p[0] - cam.position.x) * f.x + (p[1] - cam.position.y) * f.y + (p[2] - cam.position.z) * f.z;
    if (!(d > 0)) { toast('That point is behind the camera: pick a point in front of it', 'warn'); return; }
    this.ws.setScene({ focusDistance: Math.round(d * 1000) / 1000, dof: true });
    this.stopFocus();
  }

  /**
   * A setting with a slider and its box (the appearance editor's row): the slider previews while it is dragged and the
   * value is kept (one step) when it is let go; the box keeps what is typed on Enter or leaving it (a value out of range
   * is refused, as the appearance editor's: marked, nothing changes; leaving the box shows what is kept again).
   */
  slider(key, label, fmt, kind) {
    const ws = this.ws;
    const commitBox = () => {
      if (!this.dlg) return;
      const v = boxValue(key, kind, box.value);
      if (v == null) { box.classList.add('bad'); return; }
      endEdit(box);
      box.classList.remove('bad');
      ws.setScene({ [key]: v });
      // what was kept, written as the box writes it (its unit), also while the box keeps the focus
      box.value = fmt(ws.scene()[key]);
      this.sync();
    };
    const { el, range, box } = sliderRow({
      label, min: 0, max: 1000, step: 1, className: 'ss-slider',
      on: {
        slide: (r, bx) => {
          startEdit(r);
          const v = S.fromSlider(key, Number(r.value) / 1000);
          bx.value = fmt(v);
          bx.classList.remove('bad');
          endEdit(bx);
          ws.preview({ [key]: v });
        },
        release: (r) => {
          endEdit(r);
          if (!this.dlg) return;   // let go after the dialog closed: the preview is gone already
          const v = S.fromSlider(key, Number(r.value) / 1000);
          ws.preview(null);
          ws.setScene({ [key]: v });
        },
        boxInput: (bx) => startEdit(bx),
        boxChange: commitBox,
        boxKeydown: (e) => this.boxKeys(e, commitBox),
        boxBlur: (bx) => this.leaveBox(bx),
      },
    });
    const row = this.dlg.custom(el, label);
    return { key, range, box, row, fmt };
  }
  /** Enter keeps a box's value (the dialog stays: it is Close-only); Escape closes as everywhere. */
  boxKeys(e, commit) {
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); commit(); }
  }
  /** Leaving a box with a refused word in it: it shows what is kept again (the appearance editor's boxes). */
  leaveBox(box) {
    if (!this.dlg || !(editing(box) || box.classList.contains('bad'))) return;
    endEdit(box);
    box.classList.remove('bad');
    this.sync();
  }
  /** A length typed the usual way (2, 1/2, 3 in, 50 mm, a parameter) in inches, or null (empty, no length, out of range). */
  lengthOf(text) {
    if (!String(text ?? '').trim()) return null;
    try {
      const v = this.app.doc.evalExpr(String(text), 'length');
      const [lo, hi] = S.LIMITS.groundOffset;
      return Number.isFinite(v) && v >= lo && v <= hi ? v : null;
    } catch {
      return null;
    }
  }

  // ------------------------------------------------------------------ the Environment Library tab
  buildLibrary() {
    const d = this.dlg;
    const cur = d.group('CURRENT ENVIRONMENT');
    this.curImg = h('img', { class: 'ss-current-img', alt: '' });
    this.curName = h('div', { class: 'ss-current-name' });
    this.curNote = h('div', { class: 'ap-empty ss-current-note' });
    d.custom(h('div', { class: 'ss-current' }, this.curImg, this.curName, this.curNote));
    d.endGroup();
    // the library's list takes the room left and scrolls on its own (the Appearance library's group and list)
    const lib = d.group('LIBRARY');
    lib.el.classList.add('ap-libgroup', 'ss-libgroup');
    this.libBody = h('div', { class: 'ap-lib ss-lib' });
    d.custom(this.libBody).classList.add('ap-librow', 'ss-librow');
    this.attachBtn = d.button('Attach Custom Environment…', () => this.attach(), { icon: 'attach-env' });
    this.attachBtn.classList.add('ss-attach');
    d.endGroup();
    this.libraryGroups = [cur, lib];
  }

  isOpen(group) { const o = this.pref('closed'); return !(Array.isArray(o) && o.includes(group)); }
  async toggleFolder(group) {
    const o = Array.isArray(this.pref('closed')) ? [...this.pref('closed')] : [];
    const k = o.indexOf(group);
    if (k >= 0) o.splice(k, 1); else o.push(group);
    this.pref('closed', o);
    // the row is drawn again: the keys stay on it (Space / Enter fold it back)
    const had = document.activeElement?.dataset?.group === group;
    await this.renderLibrary();
    if (had) this.libBody.querySelector(`.ss-folder[data-group="${group}"]`)?.focus();
  }

  /** The names My Environments shows (a file's name, or its whole file name where two share one). */
  myNames() { return myEnvLabels((this.ws.myEnvs?.items || []).map((it) => it.file)); }
  /** An environment's name as the dialog shows it. */
  nameOf(id) {
    const f = myEnvFile(id);
    return f ? this.myNames().get(f) || myEnvLabel(f) : environmentLabel(id);
  }

  async renderLibrary() {
    const ws = this.ws;
    const tok = (this._libTok = (this._libTok || 0) + 1);
    const my = await ws.myEnvironments();
    if (tok !== this._libTok || !this.dlg) return;
    this.myFolder = my.folder;
    const cur = ws.scene().environment;
    const names = myEnvLabels(my.items.map((it) => it.file));
    const out = [];
    for (const g of ENV_GROUPS) {
      const items = g.id === 'my'
        ? my.items.map((it) => ({ id: myEnvId(it.file), label: names.get(it.file), file: it.file }))
        : ENVIRONMENTS.filter((e) => e.group === g.id).map((e) => ({ id: e.id, label: e.label }));
      // a folder of the library this copy has nothing in (its photos not carried) is left out; My Environments always shows
      if (!items.length && g.id !== 'my') continue;
      out.push(this.folderRow(g, items.length));
      if (!this.isOpen(g.id)) continue;
      if (items.length) out.push(h('div', { class: 'ss-grid' }, items.map((it) => this.tile(it, it.id === cur))));
      else if (g.id === 'my') {
        out.push(h('div', { class: 'ap-empty' }, my.error
          ? `My Environments could not be read: ${my.error}`
          : `Environments you attach (.hdr or .exr panoramas, such as the free ones at polyhaven.com) are kept here${my.folder ? `, as files in ${my.folder}` : ''}.`));
      }
    }
    this.libBody.replaceChildren(...out);
  }

  /** A library folder: the browser's row pieces (chevron, folder, name, count), indented as the Appearance library's. */
  folderRow(g, count) {
    const open = this.isOpen(g.id);
    const r = h('div', { class: 'tree-row ss-folder', tabindex: '0', role: 'button', 'aria-expanded': String(open), dataset: { group: g.id }, style: { paddingLeft: '4px' } },
      iconEl(open ? 'chevron-down' : 'chevron-right', 'tw'), iconEl(open ? 'folder-open' : 'folder', 'ti'), h('span', { class: 'tn' }, g.label), h('span', { class: 'badge' }, `(${count})`));
    r.addEventListener('click', () => this.toggleFolder(g.id));
    r.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.toggleFolder(g.id); } });
    return r;
  }

  /**
   * An environment in the library: its panorama and its name (the Appearance library's swatch, with a picture 2:1 in place
   * of the ball). Double-click, Enter or drag it onto the canvas: current.
   */
  tile(it, current) {
    const ws = this.ws;
    const img = h('img', { alt: '', draggable: 'false' });
    const t = h('div', { class: `ap-sw ss-tile${current ? ' current' : ''}`, title: it.label, tabindex: '0', role: 'button', 'aria-label': it.label, 'aria-current': current ? 'true' : null, dataset: { env: it.id } }, img, h('div', { class: 'ap-cap ss-cap' }, it.label));
    const url = ws.thumb(it.id);
    if (url) img.src = url;
    else ws.thumbAsync(it.id).then((u) => { if (u) img.src = u; });
    t.addEventListener('dblclick', () => this.use(it.id));
    t.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this.use(it.id); }
      else if (it.file && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) { e.preventDefault(); const b = t.getBoundingClientRect(); this.tileMenu(it, b.left + b.width / 2, b.bottom - 4); }
    });
    t.addEventListener('pointerdown', (e) => this.press(e, t, it));
    if (it.file) t.addEventListener('contextmenu', (e) => { e.preventDefault(); this.tileMenu(it, e.clientX, e.clientY); });
    return t;
  }

  use(id) { if (this.dlg) this.ws.setScene({ environment: id }); }

  tileMenu(it, x, y) {
    showMenu([
      ...(this.myFolder ? [{ label: 'Show in Folder', icon: 'folder-open', action: () => this.showInFolder(it.file) }, { sep: true }] : []),
      { label: 'Delete', icon: 'trash', action: () => this.deleteMy(it) },
    ], { x, y });
  }
  async showInFolder(file) {
    if (!this.myFolder) return;
    const sep = this.myFolder.includes('\\') ? '\\' : '/';
    await host.showItemInFolder(`${this.myFolder}${sep}${file}`).catch(() => {});
  }
  async deleteMy(it) {
    try {
      const r = await this.ws.deleteMyEnvironment(it.file);
      toast(r.trashed ? `${it.label} moved to the Recycle Bin` : r.movedTo ? `${it.label} moved to ${r.movedTo}` : `${it.label} deleted from My Environments`, 'ok', 5000);
    } catch (e) {
      toast(`Delete failed: ${e.message || e}`, 'error');
    }
  }

  /** Attach Custom Environment…: a .hdr / .exr picked, read, kept in My Environments and made current. */
  async attach() {
    let f;
    try {
      f = await host.importFile({ filters: [{ name: 'HDR or EXR panorama', extensions: ['hdr', 'exr'] }], binary: true });
    } catch (e) {
      toast(e.message || String(e), 'error');
      return;
    }
    if (!f?.bytes) return;
    try {
      const r = await this.ws.attach({ name: f.name, bytes: f.bytes });
      this.ws.setScene({ environment: r.id });
      toast(`${this.nameOf(r.id)} added to My Environments`, 'ok', 4000);
    } catch (e) {
      toast(e.message || String(e), 'error', 8000);
    }
  }

  // drag a tile onto the canvas: a press that travels DRAG_PX is a drag; Escape lets go of it. The window hears
  // the pointer first (capture): the ViewCube and other pieces that keep their own pointer events never hold a drag.
  press(e, t, it) {
    if (e.button !== 0) return;
    const p0 = { x: e.clientX, y: e.clientY };
    const drop = () => {
      const dr = this.drag;
      this.drag = null;
      if (!dr) return null;
      dr.ghost.remove();
      dr.t.classList.remove('ap-lifted');
      this.app.ui.canvasWrap.classList.remove('ss-drop');
      return dr;
    };
    const move = (ev) => {
      if (!this.drag) {
        if (Math.hypot(ev.clientX - p0.x, ev.clientY - p0.y) < DRAG_PX) return;
        const g = h('div', { class: 'ss-ghost' }, t.querySelector('img').cloneNode());
        document.body.append(g);
        this.drag = { it, ghost: g, t };
        t.classList.add('ap-lifted');
      }
      this.drag.ghost.style.left = `${ev.clientX + 8}px`;
      this.drag.ghost.style.top = `${ev.clientY + 8}px`;
      this.drag.over = this.overCanvas(ev.clientX, ev.clientY);
      this.app.ui.canvasWrap.classList.toggle('ss-drop', !!this.drag.over);
    };
    const up = (ev) => {
      end();
      const dr = drop();
      if (dr && this.overCanvas(ev.clientX, ev.clientY)) this.use(it.id);
    };
    // the press taken away (the window lost the focus, a touch scrolled): nothing is dropped
    const cancel = () => { end(); drop(); };
    const key = (ev) => {
      if (ev.key !== 'Escape' || !this.drag) return;
      ev.preventDefault(); ev.stopPropagation();
      cancel();
    };
    const end = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keydown', key, true);
      if (this.endPress === end) this.endPress = null;
    };
    this.endPress?.();
    this.endPress = end;
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', key, true);
  }
  /** Over the canvas itself (not over a panel, a dialog or the ViewCube on it). */
  overCanvas(x, y) {
    const el = document.elementFromPoint(x, y);
    return !!el && (el === this.app.vp.dom || el.classList?.contains('rw-frame') || el.id === 'overlay');
  }

  // ------------------------------------------------------------------ Snap to Face
  startSnap() {
    this.snapping = true;
    this.snapBtn.classList.add('on');
    this.snapBtn.setAttribute('aria-pressed', 'true');
    this.hint = 'Select a flat face to put the ground on';
    this.app.updateHint();
    this.onSnapKey = (e) => { if (e.key === 'Escape' && this.snapping) { e.preventDefault(); e.stopPropagation(); this.stopSnap(); } };
    window.addEventListener('keydown', this.onSnapKey, true);
  }
  stopSnap() {
    if (!this.snapping) return;
    this.snapping = false;
    this.snapBtn?.classList.remove('on');
    this.snapBtn?.setAttribute('aria-pressed', 'false');
    this.hint = '';
    this.app.vp.setHover(null);
    this.app.updateHint();
    window.removeEventListener('keydown', this.onSnapKey, true);
  }
  pointerMove(info) {
    if (this.focusing) { this.app.vp.setHover(pick(this.app.vp, info.x, info.y, FACE)); return true; }
    if (!this.snapping) return false;
    this.app.vp.setHover(pick(this.app.vp, info.x, info.y, FACE));
    return true;
  }
  pointerDown(info) {
    if (this.focusing) {
      const it = pick(this.app.vp, info.x, info.y, FACE);
      if (it?.p) { const o = this.app.vp.bodyOffset(it.bodyId); this.focusOn([it.p[0] + o[0], it.p[1] + o[1], it.p[2] + o[2]]); }
      return true;
    }
    if (!this.snapping) return false;
    const it = pick(this.app.vp, info.x, info.y, FACE);
    if (it) this.snapTo(it);
    return true;
  }
  /** The ground level with a flat face that faces up or down: the offset from the lowest point shown. */
  async snapTo(it) {
    const app = this.app, vp = app.vp;
    let frame;
    try {
      frame = (await app.kernel.call('faceFrame', { index: app.doc.marker - 1, bodyId: it.bodyId, i: it.i })).frame;
    } catch {
      toast('That face is not flat: pick a flat face that faces up or down', 'warn');
      return;
    }
    if (Math.abs(frame.n[2]) < 0.999) { toast('That face is not level: pick a flat face that faces up or down', 'warn'); return; }
    const box = vp.realistic?.shadow.bodiesBox();
    if (!box || !this.dlg) return;
    const z = frame.o[2] + vp.bodyOffset(it.bodyId)[2];
    this.ws.setScene({ groundOffset: z - box.min.z });
    this.stopSnap();
  }

  // ------------------------------------------------------------------ defaults
  defaultsMenu() {
    const ws = this.ws;
    return [
      { label: 'Save As Defaults', tooltip: 'These settings for every design that has none of its own.', action: () => { ws.saveDefaults(); toast('Scene settings saved as defaults', 'ok', 2500); } },
      { label: 'Restore Saved Defaults', disabled: !ws.hasSavedDefaults(), action: () => ws.resetScene(true) },
      { label: 'Restore Defaults', action: () => ws.resetScene(false) },
    ];
  }

  // ------------------------------------------------------------------ every row from the scene
  /** The rows show the scene: every control follows it, except one being typed in or dragged (it keeps what is typed). */
  sync() {
    if (!this.dlg) return;
    const ws = this.ws, s = ws.scene();
    // the environment list: the built-in ones by group, then My Environments (and the scene's own when it is missing)
    const my = ws.myEnvs?.items || [];
    const names = myEnvLabels(my.map((it) => it.file));
    const lists = ENV_GROUPS.map((g) => ({
      label: g.label,
      list: g.id === 'my' ? my.map((it) => ({ id: myEnvId(it.file), label: names.get(it.file) })) : ENVIRONMENTS.filter((e) => e.group === g.id).map((e) => ({ id: e.id, label: e.label })),
    })).filter((g) => g.list.length);
    const known = !!builtinEnvironment(s.environment) || my.some((it) => myEnvId(it.file) === s.environment);
    const key = JSON.stringify([lists, known ? null : s.environment]);
    if (key !== this.envKey) {
      this.envKey = key;
      const opts = lists.map((g) => h('optgroup', { label: g.label }, g.list.map((e) => h('option', { value: e.id }, e.label))));
      if (!known) opts.push(h('option', { value: s.environment }, `${environmentLabel(s.environment)} (missing)`));
      this.envSel.replaceChildren(...opts);
    }
    this.envSel.value = s.environment;
    for (const sl of [this.brightness, this.rotation, this.focal, this.exposure]) {
      const v = s[sl.key];
      if (!editing(sl.range)) sl.range.value = String(Math.round(S.toSlider(sl.key, v) * 1000));
      if (!editing(sl.box)) { sl.box.value = sl.fmt(v); sl.box.classList.remove('bad'); }
    }
    this.bgSel.value = s.background;
    this.colorRow.style.display = s.background === 'color' ? '' : 'none';
    if (!editing(this.colorPick)) this.colorPick.value = s.color;
    if (!editing(this.colorText)) { this.colorText.value = rgbText(s.color); this.colorText.classList.remove('bad'); }
    this.groundChk.checked = s.ground;
    if (!editing(this.offsetBox)) { this.offsetBox.value = this.app.fmtLen(s.groundOffset); this.offsetBox.classList.remove('bad'); }
    this.camBtns.forEach((b, i) => b.classList.toggle('on', S.CAMERAS[i].id === s.camera));
    // a lens has no meaning for an orthographic picture: the whole row greys (the family's greyed row)
    const ortho = s.camera === 'orthographic';
    this.focal.range.disabled = ortho; this.focal.box.disabled = ortho;
    this.focal.row.classList.toggle('ss-off', ortho);
    this.focal.row.title = ortho ? 'Orthographic pictures have no lens: Focal Length is for Perspective' : '';
    // depth of field: its rows grey while it is off (and in Orthographic, which has no lens)
    if (this.dof) {
      this.dof.el.checked = s.dof;
      const off = !s.dof || ortho;
      if (!editing(this.focusBox)) { this.focusBox.value = this.app.fmtLen(s.focusDistance); this.focusBox.classList.remove('bad'); }
      if (!editing(this.fstopBox)) { this.fstopBox.value = S.fmtFStop(s.fStop); this.fstopBox.classList.remove('bad'); }
      for (const [row, ...els] of [[this.focusRow, this.focusBox, this.focusBtn], [this.fstopRow, this.fstopBox]]) {
        row.classList.toggle('ss-off', off);
        for (const e of els) e.disabled = off;
        row.title = ortho ? 'Orthographic pictures have no lens: depth of field is for Perspective' : !s.dof ? 'Turn on Depth of Field to use it' : '';
      }
      this.dof.row.classList.toggle('ss-off', ortho);
      this.dof.el.disabled = ortho;
    }
    this.aspectSel.value = s.aspect;
    for (const [side, k] of [[this.aspectW, 'aspectW'], [this.aspectH, 'aspectH']]) {
      side.row.style.display = s.aspect === 'custom' ? '' : 'none';
      if (!editing(side.box)) { side.box.value = String(Math.round(s[k] * 100) / 100); side.box.classList.remove('bad'); }
    }
    // the library tab: the current environment and the tile picked
    const img = ws.thumb(s.environment);
    if (img) this.curImg.src = img;
    else ws.thumbAsync(s.environment).then((u) => { if (u && ws.scene().environment === s.environment) this.curImg.src = u; else if (!u) this.curImg.removeAttribute('src'); });
    this.curName.textContent = known ? this.nameOf(s.environment) : `${environmentLabel(s.environment)} (missing)`;
    const prob = ws.envProblem?.id === s.environment ? ws.envProblem.message : ws.loading.has(s.environment) ? 'Loading…' : '';
    this.curNote.textContent = prob;
    this.curNote.style.display = prob ? '' : 'none';
    for (const t of this.libBody.querySelectorAll('.ss-tile')) {
      const on = t.dataset.env === s.environment;
      t.classList.toggle('current', on);
      if (on) t.setAttribute('aria-current', 'true'); else t.removeAttribute('aria-current');
    }
  }

  cleanup() {
    this.stopSnap();
    this.stopFocus();
    this.endPress?.();
    if (this.drag) { this.drag.ghost.remove(); this.drag.t.classList.remove('ap-lifted'); this.drag = null; }
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.ws.preview(null);
    for (const off of this.offs.splice(0)) off();
    this.app.ui.canvasWrap.classList.remove('ss-drop');
    if (this.app.command === this) this.app.endCommand();
    const d = this.dlg;
    this.dlg = null;
    d?.close();
  }
  cancel() { this.cleanup(); }
}

/** A slider box's word as a value, or null: out of its range is refused; an angle is turned into -180°..180°. */
function boxValue(key, kind, text) {
  const v = S.parseBox(kind, text);
  if (v == null) return null;
  if (key === 'rotation') return S.wrapAngle(v);
  const [lo, hi] = S.LIMITS[key];
  return v < lo - 1e-9 || v > hi + 1e-9 ? null : v;
}
