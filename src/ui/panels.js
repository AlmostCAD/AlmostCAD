// Navigation bar (bottom center), S-key toolbox, and the right-click marking menu.
import * as THREE from 'three';
import { h, iconEl, showMenu, tooltip, closeMenus } from './dom.js';
import { menuItems } from './shell.js';
import { pick } from '../view/picking.js';
import { DISPLAY_ENVIRONMENTS, GRAPHICS_PRESETS, EFFECTS } from '../render/display.js';

// ================================================================================ NAV BAR
export class NavBar {
  constructor(app) {
    this.app = app;
    const el = app.ui.navbar;
    const nav = app.vp.nav;
    const btn = (icon, title, fn, caret) => {
      const b = h('button', { class: `nb-btn${caret ? ' wcaret' : ''}`, onclick: fn }, iconEl(icon), caret ? iconEl('caret-down', 'caret') : null);
      tooltip(b, { title });
      return b;
    };
    this.orbitBtn = btn('orbit', 'Orbit (Shift + Middle mouse)', (e) => showMenu([
      { label: 'Constrained Orbit', icon: 'orbit', checked: nav.prefs.orbit === 'constrained', action: () => this.setOrbit('constrained') },
      { label: 'Free Orbit', icon: 'orbit-free', checked: nav.prefs.orbit === 'free', action: () => this.setOrbit('free') },
    ], { anchor: this.orbitBtn }), true);
    this.lookBtn = btn('look-at', 'Look At (select a face)', () => app.runCommand('lookAt'));
    this.panBtn = btn('pan', 'Pan (Middle mouse)', () => this.toggleTool('pan'));
    this.zoomBtn = btn('zoom', 'Zoom (wheel)', () => showMenu([
      { label: 'Zoom', icon: 'zoom', checked: app.command?.id === 'nav.zoom', action: () => this.toggleTool('zoom') },
      { label: 'Zoom Window', icon: 'zoom-window', checked: app.command?.id === 'nav.zoomWindow', action: () => this.toggleTool('zoomWindow') },
    ], { anchor: this.zoomBtn }), true);
    this.fitBtn = btn('fit', 'Fit (F6 / double-click middle mouse)', () => app.vp.fitAll());
    this.dispBtn = btn('display-settings', 'Display Settings', () => showMenu(this.displayMenu(), { anchor: this.dispBtn }), true);
    this.gridBtn = btn('grid', 'Grid and Snaps', () => showMenu([
      { label: 'Layout Grid', checked: app.vp.showGrid, action: () => app.setGroundGrid(!app.vp.showGrid) },
      { label: 'Incremental Move (sketch snap)', checked: !!app.sketch?.opts.snap, disabled: !app.sketch, action: () => { if (app.sketch) app.sketch.opts.snap = !app.sketch.opts.snap; } },
    ], { anchor: this.gridBtn }), true);
    this.gridBtn.classList.add('nb-grid');   // RENDER shows no grid: the button steps aside there (app.css)
    el.append(this.orbitBtn, this.lookBtn, this.panBtn, this.zoomBtn, this.fitBtn, h('div', { class: 'nb-sep' }), this.dispBtn, this.gridBtn);
    app.on('command', (c) => {
      this.panBtn.classList.toggle('active', c?.id === 'nav.pan');
      this.zoomBtn.classList.toggle('active', c?.id === 'nav.zoom' || c?.id === 'nav.zoomWindow');
    });
  }

  setOrbit(mode) {
    const app = this.app;
    app.vp.nav.prefs.orbit = mode;
    app.prefs.orbit = mode;
    if (mode === 'constrained') app.vp.nav.setQuaternion(app.vp.nav.quaternion());
    app.savePrefs();
  }

  /**
   * Display Settings: Visual Style, Environment, Effects, Camera and Graphics Preset, each a sub-menu (built
   * when it opens, so its ticks show the settings now); Effects is a check list that stays open while you tick it.
   * Performance is the plain look, so its Environment and Effects are greyed.
   */
  displayMenu() {
    const app = this.app, nav = app.vp.nav;
    // RENDER: its look, camera and background are the scene's (Scene Settings); DESIGN's display settings wait for DESIGN
    if (app.workspace === 'render') {
      return [
        { label: 'Scene Settings…', icon: 'scene-settings', action: () => app.runCommand('render.sceneSettings') },
        { sep: true },
        { label: 'Save Named View', icon: 'named-view', action: () => app.saveNamedView() },
      ];
    }
    const plain = app.lookState().preset === 'performance';
    const cam = (mode, label) => ({ label, checked: nav.prefs.camera === mode, action: () => app.setCamera(mode) });
    const vs = (mode, label) => ({ label, checked: (app.visualStyle || 'shadedEdges') === mode, action: () => app.setVisualStyle(mode) });
    return [
      { label: 'Visual Style', icon: 'visual-style', submenu: () => [vs('shadedEdges', 'Shaded with Visible Edges Only'), vs('shaded', 'Shaded'), vs('wireframe', 'Wireframe')] },
      { label: 'Environment', icon: 'environment', disabled: plain, tooltip: plain ? 'Environments light the design in the Quality and Custom graphics presets: choose one under Graphics Preset.' : undefined, submenu: () => {
        const cur = app.lookState().environment;
        return DISPLAY_ENVIRONMENTS.map((e) => ({ label: e.label, checked: cur === e.id, action: () => app.setEnvironment(e.id) }));
      } },
      { label: 'Effects', icon: 'effects', disabled: plain, tooltip: plain ? 'Effects are drawn in the Quality and Custom graphics presets: choose one under Graphics Preset.' : undefined, submenu: () => EFFECTS.map((e) => ({
        label: e.label, keep: true, checked: () => !!app.lookState().effects[e.id], action: () => app.setEffect(e.id, !app.lookState().effects[e.id]),
      })) },
      { label: 'Camera', icon: 'camera', submenu: () => [cam('orthographic', 'Orthographic'), cam('perspective', 'Perspective'), cam('perspectiveOrtho', 'Perspective with Ortho Faces')] },
      { label: 'Graphics Preset', icon: 'graphics-preset', submenu: () => {
        const cur = app.lookState().preset;
        return GRAPHICS_PRESETS.map((g) => ({ label: g.label, checked: cur === g.id, tooltip: g.tip, action: () => app.setGraphicsPreset(g.id) }));
      } },
      { sep: true },
      { label: 'Ground Grid', checked: app.vp.showGrid, action: () => app.setGroundGrid(!app.vp.showGrid) },
      { label: 'Save Named View', icon: 'named-view', action: () => app.saveNamedView() },
    ];
  }

  /** Left-drag pan/zoom tools from the nav bar (click the tool, drag with left button). */
  toggleTool(kind) {
    const app = this.app;
    if (app.command?.id === `nav.${kind}`) { app.cancelCommand(); return; }
    app.runCommand('navtool', { kind });
  }
}

/** Command used by the nav bar pan/zoom/zoom-window buttons. */
export class NavTool {
  constructor(app, { kind }) { this.app = app; this.kind = kind; this.id = `nav.${kind}`; this.hint = kind === 'pan' ? 'Drag to pan. Esc to finish.' : kind === 'zoom' ? 'Drag up/down to zoom. Esc to finish.' : 'Drag a window to zoom to. Esc to finish.'; }
  start() { this.app.setCommand(this); }
  pointerDown(info) { this.d = { x: info.x, y: info.y, x0: info.x, y0: info.y }; return true; }
  pointerMove(info) {
    if (!this.d) return true;
    const nav = this.app.vp.nav;
    const dx = info.x - this.d.x, dy = info.y - this.d.y;
    this.d.x = info.x; this.d.y = info.y;
    if (this.kind === 'pan') nav.pan(dx, dy);
    else if (this.kind === 'zoom') nav.zoomAt(Math.exp(-dy * 0.01), null);
    else {
      if (!this.box) { this.box = h('div', { class: 'selbox' }); this.app.ui.overlay.append(this.box); }
      Object.assign(this.box.style, { left: `${Math.min(this.d.x0, info.x)}px`, top: `${Math.min(this.d.y0, info.y)}px`, width: `${Math.abs(info.x - this.d.x0)}px`, height: `${Math.abs(info.y - this.d.y0)}px` });
    }
    return true;
  }
  pointerUp(info) {
    if (this.kind === 'zoomWindow' && this.d) {
      this.box?.remove(); this.box = null;
      const vp = this.app.vp, nav = vp.nav;
      const cx = (this.d.x0 + info.x) / 2, cy = (this.d.y0 + info.y) / 2;
      const w = Math.abs(info.x - this.d.x0), hh = Math.abs(info.y - this.d.y0);
      if (w > 4 && hh > 4) {
        const p = vp.raycastPoint(cx, cy) || vp.planePoint(cx, cy, nav.target);
        const s = Math.min(vp.width / w, vp.height / hh);
        // move target to the window center then zoom
        const delta = p.clone().sub(nav.target);
        const f = nav.forward();
        delta.addScaledVector(f, -delta.dot(f));
        nav.target.add(delta);
        nav.zoomAt(s, nav.target.clone());
      }
    }
    this.d = null;
    return true;
  }
  click() { return true; }
  cancel() { this.box?.remove(); }
}

// ================================================================================ TOOLBOX (S)
export class Toolbox {
  constructor(app) {
    this.app = app;
    app.on('toolbox', (p) => this.open(p));
    this.pinned = ['sketch.create', 'extrude', 'fillet', 'presspull', 'hole', 'measure'];
  }
  open(p) {
    this.close();
    const app = this.app;
    const input = h('input', { class: 'inp', placeholder: 'Search commands…', spellcheck: 'false' });
    const list = h('div', { class: 'tbx-list' });
    const pins = h('div', { class: 'tbx-pins' });
    // DRAWING, SHOP: that workspace's own commands, pinned as it lists them
    const other = app.workspace !== 'design' ? app.workspace : null;
    const ctx = other || (app.mode === 'sketch' ? 'sketch' : 'model');
    const pinList = other ? (app.workspaces[other]?.pins || [])
      : app.mode === 'sketch' ? ['sk.line', 'sk.rect', 'sk.circle', 'sk.dim', 'sk.trim', 'sketch.finish'] : this.pinned;
    for (const id of pinList) {
      const c = app.cmds.get(id);
      if (!c) continue;
      const b = h('button', { class: 'tb-big', title: c.label, onclick: () => { this.close(); app.runCommand(id); } }, iconEl(c.icon));
      pins.append(b);
    }
    // a workspace's own commands and the DESIGN ones it carries (RENDER's alsoIn: Appearance, Physical Material, Move/Copy)
    const okHere = (c) => c.context === other || !!c.alsoIn?.includes(other) || /^(file\.|undo$|redo$|prefs$)/.test(c.id) || (other === 'drawing' && /^drawing\./.test(c.id));
    const all = [...app.cmds.values()].filter((c) => c.label && !c.hidden && (other ? okHere(c)
      : (!c.context || c.context === 'any' || c.context === ctx || (Array.isArray(c.context) && c.context.includes(ctx)))));
    const render = () => {
      const q = input.value.trim().toLowerCase();
      list.innerHTML = '';
      const hits = all.filter((c) => !q || c.label.toLowerCase().includes(q) || c.id.toLowerCase().includes(q)).slice(0, 40);
      // what cannot run now shows greyed (as on the ribbon); Enter runs the first one that can
      const can = (c) => !c.enabled || c.enabled(app);
      this.first = null;
      this.firstArgs = null;
      // extra rows a toolset adds for the typed text (a shop fitting number: "151" -> Square Throat Elbow), listed first
      for (const fn of (q ? app.searchExtras || [] : [])) {
        for (const x of fn(q) || []) {
          const c = x.cmd && app.cmds.get(x.cmd);
          const ok = !!c && all.includes(c) && can(c);
          if (ok && !this.first) { this.first = c; this.firstArgs = x.args || null; }
          const run = () => { if (!ok) return; this.close(); app.runCommand(c.id, x.args || undefined); };
          list.append(h('div', { class: `menu-item${ok && this.first === c && this.firstArgs === (x.args || null) ? ' hot' : ''}`, 'aria-disabled': ok ? null : 'true', onclick: run },
            iconEl(x.icon, 'mi-ico'), h('span', { class: 'mi-label' }, x.label), x.sub ? h('span', { class: 'mi-key' }, x.sub) : null));
        }
      }
      if (!this.first) this.first = hits.find(can) || null;
      for (const c of hits) {
        const r = h('div', { class: `menu-item${c === this.first && !this.firstArgs ? ' hot' : ''}`, 'aria-disabled': can(c) ? null : 'true', onclick: () => { if (!can(c)) return; this.close(); app.runCommand(c.id); } }, iconEl(c.icon, 'mi-ico'), h('span', { class: 'mi-label' }, c.label), c.key ? h('span', { class: 'mi-key' }, c.key.toUpperCase()) : null);
        list.append(r);
      }
    };
    input.addEventListener('input', render);
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') this.close();
      if (e.key === 'Enter' && this.first) { const id = this.first.id, args = this.firstArgs || undefined; this.close(); app.runCommand(id, args); }
    });
    this.el = h('div', { id: 'toolbox' }, pins, h('div', { class: 'tbx-search' }, iconEl('search'), input), list);
    document.body.append(this.el);
    const x = Math.min(p.x, window.innerWidth - 360), y = Math.min(p.y, window.innerHeight - 440);
    this.el.style.left = `${Math.max(8, x)}px`; this.el.style.top = `${Math.max(8, y)}px`;
    render();
    setTimeout(() => input.focus(), 0);
    const el = this.el;
    const onDoc = (e) => { if (!el.contains(e.target)) this.close(); };
    this.onDoc = onDoc;
    // (after the press that opened it) only while this Toolbox is still the one open: closed before then, the listener
    // was added after close() had run and stayed for good (0.112)
    this.onDocTimer = setTimeout(() => { this.onDocTimer = null; if (this.el === el) document.addEventListener('pointerdown', onDoc, true); }, 0);
  }
  close() {
    this.el?.remove(); this.el = null;
    clearTimeout(this.onDocTimer); this.onDocTimer = null;
    if (this.onDoc) document.removeEventListener('pointerdown', this.onDoc, true);
    this.onDoc = null;
  }
}

// ================================================================================ MARKING MENU
export class MarkingMenu {
  constructor(app) {
    this.app = app;
    app.on('markingMenu', (p) => this.open(p.x, p.y));
  }
  ringFor() {
    const app = this.app;
    if (app.workspace !== 'design' && app.markingRings?.[`ws:${app.workspace}`]) return app.markingRings[`ws:${app.workspace}`];
    if (app.mode === 'sketch') {
      return {
        ring: ['sketch.finish', 'sk.line', 'sk.dim', 'sk.circle', 'sk.trim', 'sk.rect', 'sk.offset', 'repeat'],
        list: ['sk.construction', 'sk.project', 'sk.fillet', 'sk.mirror', '-', 'sk.c.coincident', 'sk.c.hv', 'sk.c.parallel', 'sk.c.perpendicular', 'sk.c.tangent', 'sk.c.equal', '-', 'undo', 'delete'],
      };
    }
    if (app.markingRings?.[app.mode]) return app.markingRings[app.mode];
    if (app.tab && app.markingRings?.[`tab:${app.tab}`]) return app.markingRings[`tab:${app.tab}`];
    return {
      ring: ['repeat', 'delete', 'presspull', 'undo', 'redo', 'move', 'hole', 'sketch.create'],
      list: ['extrude', 'fillet', 'chamfer', 'shell', 'combine', '-', 'edit.copy', 'edit.paste', 'edit.pastenew', '-', 'measure', 'section', '-', 'parameters', 'toggleVis'],
    };
  }
  open(cx, cy) {
    this.close();
    const app = this.app;
    const { ring, list, listFn } = this.ringFor();
    const root = h('div', { id: 'mm' });
    root.append(Object.assign(h('div', { class: 'mm-center' }), { style: `left:${cx}px;top:${cy}px` }));
    const R = 108;
    // slots: N, NE, E, SE, S, SW, W, NW
    const angles = [-90, -45, 0, 45, 90, 135, 180, -135];
    // Repeat offers the last command only where it can run (DESIGN's Extrude is not RENDER's to repeat)
    const last = app.lastCommand ? app.cmds.get(app.lastCommand) : null;
    const repeatable = app.runsHere ? (app.runsHere(last) ? last : null) : last;
    ring.forEach((id, i) => {
      const cmd = id === 'repeat' ? repeatable : app.cmds.get(id);
      const label = id === 'repeat' ? (cmd ? `Repeat ${cmd.label}` : 'Repeat') : cmd?.label;
      const a = angles[i] * Math.PI / 180;
      const x = cx + Math.cos(a) * R * (Math.abs(Math.cos(a)) > 0.5 ? 1.25 : 1), y = cy + Math.sin(a) * R * 0.78;
      const el = h('div', { class: `mm-item${cmd ? '' : ' empty'}`, style: { left: `${x}px`, top: `${y}px` } }, cmd ? iconEl(cmd.icon) : null, label || '');
      if (cmd) el.onclick = () => { this.close(); app.runCommand(id === 'repeat' ? app.lastCommand : id); };
      root.append(el);
    });
    // overflow list below; with something picked in the model, Create Selection Set first and Find in Browser
    // last
    const picked = (app.workspace === 'design' || app.workspace === 'render') && app.mode === 'model' && !app.command && app.selection.length > 0;
    // picks that carry an appearance of their own (a face, a body, a component): Remove Appearance Override
    const appearance = picked ? app.pickedAppearanceItems?.() || [] : [];
    // a workspace's own items for what is picked first (TAKEOFF: Move, Rotate, Draw Duct from Here, Disconnect...)
    const own = listFn ? listFn() || [] : [];
    const listed = [
      ...(own.length ? [...own, { sep: true }] : []),
      ...(picked ? [{ label: 'Create Selection Set', icon: 'sel-set', action: () => app.createSelectionSet() }, { sep: true }] : []),
      ...menuItems(app, list),
      ...(appearance.length ? [{ sep: true }, ...appearance] : []),
      ...(picked && app.selection.some((s) => s.kind === 'comp' || s.bodyId) ? [{ sep: true }, { label: 'Find in Browser', icon: 'search', action: () => app.findInBrowser() }] : []),
    ];
    const items = listed.map((it) => (it.sep ? it : { ...it, action: it.action ? () => { this.close(); it.action(); } : undefined }));
    const opened = performance.now();
    root.addEventListener('pointerdown', (e) => { if (e.target === root) this.close(); });
    // Windows fires contextmenu AFTER the right button comes up, i.e. after this menu opened: ignore that one
    root.addEventListener('contextmenu', (e) => { e.preventDefault(); if (performance.now() - opened > 400) this.close(); });
    document.body.append(root);
    this.el = root;
    const m = showMenu(items, { x: cx - 110, y: cy + R * 0.78 + 26, onClose: () => this.close() });
    // (the menu's own z-index, over every window, is above the ring's)
    // keep the overflow list clear of the ring: above it when it does not fit below, else beside it
    const ringTop = cy - R * 0.78 - 22, ringBottom = cy + R * 0.78 + 22;
    const mr = m.getBoundingClientRect();
    if (mr.top < ringBottom) {
      if (ringTop - mr.height - 8 >= 8) m.style.top = `${ringTop - mr.height - 8}px`;
      else {
        const side = cx + R * 1.25 + 80 + mr.width <= window.innerWidth - 8 ? cx + R * 1.25 + 80 : Math.max(8, cx - R * 1.25 - 80 - mr.width);
        m.style.left = `${side}px`;
        m.style.top = `${Math.max(8, Math.min(window.innerHeight - mr.height - 8, cy - mr.height / 2))}px`;
      }
    }
    // Escape closes the menu and nothing else (the picks it was opened on stay picked)
    this.onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); } };
    document.addEventListener('keydown', this.onKey, true);
  }
  close() {
    if (!this.el) return;
    this.el.remove(); this.el = null;
    document.removeEventListener('keydown', this.onKey, true);
    closeMenus();
  }
}
