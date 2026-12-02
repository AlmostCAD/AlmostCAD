// SHOP workspace (renderer UI): the shop floor with the shop's machines, the job flow of the design's pieces through
// them, and the simulations that play what each machine does (the plasma cutting a program, the brake bending a
// part ...). App.setWorkspace calls activate / deactivate; the App routes the canvas's pointer events, the keys, the
// browser tree and Undo / Redo (the floor layout's own history) here through app.workspaceViews.shop.
//
//   floor     ShopFloor (floor.js): the slab, the machines, their name tags, tints and the flow arrows
//   layout    { machines, floor, floorSet, labels, arrows, custom } (layout.js), saved in prefs.shop
//   pieces    the design's pieces with their routes (flow.js); `piece` = the one the bar shows
//   sim       the simulation open (sims/*.js), on the player (player.js) and the bar (bar.js)
import * as THREE from 'three';
import { h, toast, showMenu, ask, promptText } from '../ui/dom.js';
import { clone } from '../core/events.js';
import { machinesOf } from '../fab/rules.js';
import { bodyName } from '../fab/run.js';
import { FITTINGS, fittingLabel, materialLabel } from '../duct/catalog.js';
import { ductValues, ductOptions } from '../duct/resolve.js';
import { ShopFloor, machineLabel, machineWord, machineDoes, machineSize, machineSpec } from './floor.js';
import { Player } from './player.js';
import { ShopBar } from './bar.js';
import { MACHINES } from './models.js';
import { layoutOf, layoutToPrefs, freeSpot, overlapping, placementProblem, floorFor, autoArrange, MACHINE_TYPES } from './layout.js';
import { piecesOf, machineFor } from './flow.js';
import { SIMS, simForType, simForStep, MACHINE_ICON } from './sims/index.js';
import { shopPanel, infoRows, section, button, hint, fill } from './panel.js';

const DRAG_PX = 6;
const SNAP = 6;
const GROUP_WORD = { cut: 'Cutting', form: 'Forming', join: 'Welding' };
const KIND_ICON = { sheet: 'sm-flat-pattern', duct: 'duct-run', frame: 'fr-insert' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Undo / Redo of the floor layout (moves, turns, adds, removes) while the SHOP workspace is shown. */
class LayoutHistory {
  constructor(ws) { this.ws = ws; this.undoStack = []; this.redoStack = []; }
  canUndo() { return this.undoStack.length > 0; }
  canRedo() { return this.redoStack.length > 0; }
  push(label, state = clone(this.ws.layout)) {
    this.undoStack.push({ label, state });
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack = [];
  }
  undo() { this.step(this.undoStack, this.redoStack, 'Undo'); }
  redo() { this.step(this.redoStack, this.undoStack, 'Redo'); }
  step(from, to, word) {
    const e = from.pop();
    if (!e) return;
    to.push({ label: e.label, state: clone(this.ws.layout) });
    this.ws.restoreLayout(e.state);
    toast(`${word} ${e.label}`, 'info', 1200);
  }
}

export class ShopWorkspace {
  constructor(app) {
    this.app = app;
    this.vp = app.vp;
    this.floor = new ShopFloor(app);
    this.player = new Player();
    this.bar = new ShopBar(app, this.player);
    this.history = new LayoutHistory(this);
    this.layout = null;
    this.sel = null;            // the machine picked (its MACHINE panel shows)
    this.hover = null;
    this.press = null;          // the left button down on the floor (click or drag)
    this.sim = null;
    this.flowRun = null;
    this.pieces = [];
    this.pieceIdx = 0;
    this.panels = new Map();    // the simulations' panels, one per kind (window memory per kind)
    this.active = false;
    this.badIds = new Set();    // machines standing on each other (red on the floor)
    this.flowDone = null;       // the piece whose job flow played to its end (its chips all done)
    this.machinePanel = shopPanel(app, { id: 'shop-machine', title: 'MACHINE', key: 'shop-machine', onClose: () => this.select(null) });
    this.fabSig = JSON.stringify(app.prefs?.fab || {});
    app.on('prefs', () => {
      // Shop Machines changed: the machines' sizes and speeds, the main cutting machine (the routes)
      const sig = JSON.stringify(this.app.prefs?.fab || {}), fab = sig !== this.fabSig;
      this.fabSig = sig;
      if (this.active) {
        // Preferences put the design's grid back: in SHOP it stays away (it comes back on leaving when it is on)
        if (this.saved) this.saved.grid = this.vp.showGrid;
        this.vp.showGrid = false;
        this.reloadLayout({ restartSim: fab });
      }
      this.refreshPieces();
    });
    app.on('regenerated', () => this.refreshPieces());
    app.on('docLoaded', () => { this.pieceIdx = 0; this.refreshPieces(); });
    app.on('display', () => { if (this.active) this.refreshPieces(); });
    for (const ev of ['load', 'state', 'end']) this.player.on(ev, () => this.sim?.onPlayer?.(ev));
  }

  // ================================================================== activation
  async activate() {
    const app = this.app, vp = this.vp;
    this.active = true;
    app.ui.main.closest('#app')?.classList.add('shop-mode');
    // the design steps aside: its bodies, sketches, construction and marks are put away whole
    this.saved = { groups: {}, grid: vp.showGrid, view: this.viewState(), home: vp.nav.home };
    for (const g of ['bodies', 'construct', 'sketch', 'trails', 'overlay', 'highlight', 'preview', 'gizmo']) {
      this.saved.groups[g] = vp.groups[g].visible;
      vp.groups[g].visible = false;
    }
    vp.showGrid = false;
    this.reloadLayout();
    this.floor.show(true);
    vp.groups.shop.visible = true;
    this.refreshPieces();
    vp.nav.home = this.shopHome || null;
    if (this.shopView) app.restoreView(this.shopView);
    else this.overview();
    this.renderBar();
    this.renderMachinePanel();
    app.browser.render();
    vp.markSceneDirty();
  }

  async deactivate() {
    const app = this.app, vp = this.vp;
    this.stopFlow();
    await this.closeSim();
    this.endPress();
    this.setHover(null);
    this.shopView = this.viewState();
    this.shopHome = vp.nav.home;
    this.active = false;
    this.machinePanel.hide();
    this.floor.show(false);
    vp.groups.shop.visible = false;
    for (const [g, v] of Object.entries(this.saved?.groups || {})) vp.groups[g].visible = v;
    vp.showGrid = this.saved?.grid ?? true;
    vp.nav.home = this.saved?.home ?? null;
    if (this.saved?.view) app.restoreView(this.saved.view);
    this.bar.clear();
    app.ui.main.closest('#app')?.classList.remove('shop-mode');
    app.browser.render();
    vp.markSceneDirty();
  }

  viewState() {
    const nav = this.vp.nav;
    return { q: nav.quaternion().toArray(), target: nav.target.toArray(), dist: nav.dist, ortho: nav.orthoNow };
  }

  /** The whole floor from the front, a little from the right and above (Home in SHOP). */
  overview() {
    const nav = this.vp.nav;
    nav.setView(new THREE.Vector3(0.42, -1, 0.95), new THREE.Vector3(0, 0, 1), { instant: true, face: false });
    this.vp.markSceneDirty();
    this.vp.updateSceneSphere();
    this.vp.fitAll();
  }

  /** Fly the view to one machine: seen from its operator side, a little from above. */
  focusMachine(id, { zoom = 1 } = {}) {
    const md = this.floor.model(id);
    if (!md) return;
    md.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(md.group, false);
    const c = box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() / 2;
    const rot = md.group.rotation.z;
    const dir = new THREE.Vector3(0.35, -1, 0.62).applyAxisAngle(new THREE.Vector3(0, 0, 1), rot);
    this.vp.nav.setView(dir, new THREE.Vector3(0, 0, 1), { instant: true, face: false });
    this.vp.nav.fitSphere(c, Math.max(12, r * 0.78 * zoom));
  }

  // ================================================================== the layout
  footprintOf = (type) => this.floor.footprintOf(type);

  /** Read the layout from the preferences again (sizes from Shop Machines may have changed) and show it. */
  reloadLayout({ restartSim = false } = {}) {
    this.layout = layoutOf(this.app.prefs, this.footprintOf);
    if (this.sel && !this.layout.machines.some((m) => m.id === this.sel)) this.sel = null;
    this.applyLayout({ restartSim });
  }

  /**
   * Show the layout. The simulation open follows its machine: it closes when the machine went (Undo of an Add, Remove,
   * Hide), and starts again on the machine when the machine moved, turned or was rebuilt (new sizes), or when
   * restartSim says the shop's numbers changed.
   */
  applyLayout({ restartSim = false } = {}) {
    if (!this.layout.floorSet) this.layout.floor = floorFor(this.layout.machines, this.footprintOf);
    const s = this.sim;
    const g0 = s ? this.floor.model(s.machineId)?.group : null;
    const was = s ? { model: this.floor.model(s.machineId), at: g0 ? { x: g0.position.x, y: g0.position.y, rz: g0.rotation.z } : null } : null;
    this.floor.setLayout(this.layout);
    for (const m of this.layout.machines) {
      const md = this.floor.model(m.id);
      if (md) md.group.visible = !m.hidden;
      if (m.hidden) this.floor.hideLabel(m.id, true);
    }
    // machines standing on each other (one the shop's sizes made bigger, one shown again): red, and said once
    const bad = overlapping(this.layout, this.footprintOf);
    const fresh = [...bad].filter((id) => !this.badIds.has(id));
    this.badIds = bad;
    this.refreshTints();
    if (fresh.length && this.active) this.sayOverlaps(fresh);
    this.updateArrows();
    // the bar's chips follow the floor (a machine added or taken away makes its step playable or not)
    if (this.active) { this.app.browser.render(); this.renderMachinePanel(); this.renderBar(); }
    if (s && this.sim === s) this.simAfterLayout(s, was, restartSim);
  }

  /**
   * The simulation open after a layout change: closed with its machine, started again on a moved / rebuilt one. In a
   * job flow the flow goes on from the step it was at (a machine gone is skipped there, as when it was never there).
   */
  simAfterLayout(s, was, force) {
    const md = this.floor.model(s.machineId);
    const entry = this.layout.machines.find((m) => m.id === s.machineId);
    const gone = !md || !entry || entry.hidden;
    const g = md?.group, at = was.at;
    const moved = !gone && (!at || Math.abs(g.position.x - at.x) > 1e-6 || Math.abs(g.position.y - at.y) > 1e-6 || Math.abs(g.rotation.z - at.rz) > 1e-6);
    if (!gone && !force && !moved && md === was.model) return;
    const run = this.flowRun;
    if (run) {
      this.stopFlow();
      if (gone) this.closeSim();
      this.playFlow({ piece: run.piece, from: run.i, played: run.played });
      return;
    }
    if (gone) this.closeSim();
    else this.restartSim();
  }

  /** Start the simulation open again (same machine, same piece or program), back at the time it showed. */
  async restartSim() {
    const s = this.sim;
    if (!s) return false;
    const t = this.player.t;
    const opts = { ...s.opts };
    if (opts.piece) opts.piece = this.pieces.find((p) => p.id === opts.piece.id) || opts.piece;
    const ok = await this.openSim(s.constructor.id, s.machineId, opts);
    if (ok && this.player.loaded && t > 0) this.player.seek(Math.min(t, this.player.duration));
    return ok;
  }

  /** Say which machines now stand on each other (the shop's sizes grew one, a hidden one came back ...). */
  sayOverlaps(ids) {
    const names = ids.map((id) => { const m = this.layout.machines.find((q) => q.id === id); return m?.name || machineLabel(m?.type); });
    const who = names.length === 1 ? `${names[0]} stands on another machine` : names.length === 2 ? `${names[0]} and ${names[1]} stand on each other` : `${names.length} machines stand on each other (${names.join(', ')})`;
    toast(`${who}: drag ${names.length === 1 ? 'it' : 'one'} clear, or FLOOR > Arrange in Rows`, 'warn', 6000);
  }

  /** Why a machine cannot stand where `m` says (m: a layout entry moved or turned), in shop words; '' when it can. */
  placeWords(m, layout = this.layout) {
    const p = placementProblem(layout, m, this.footprintOf);
    if (!p) return '';
    const name = m.name || machineWord(m.type);
    if (p.kind === 'off') return `The ${name} would stand off the floor`;
    const o = layout.machines.find((q) => q.id === p.other);
    return `The ${name} would stand on the ${o?.name || machineWord(o?.type)}`;
  }

  /** Back to a layout from the history. */
  restoreLayout(state) {
    this.layout = clone(state);
    this.saveLayout();
    this.applyLayout();
    this.app.refreshToolbarState();
  }

  saveLayout() {
    this.app.prefs.shop = layoutToPrefs(this.layout);
    this.app.savePrefs();
  }

  /** An undoable change to the layout. */
  change(label, fn) {
    this.history.push(label);
    fn(this.layout);
    this.layout.custom = true;
    this.saveLayout();
    this.applyLayout();
    this.app.refreshToolbarState();
  }

  /** Put a new machine on the floor where there is room, and pick it. */
  addMachine(type, { at = null } = {}) {
    if (!MACHINE_TYPES.includes(type)) return null;
    let id = type;
    for (let k = 2; this.layout.machines.some((m) => m.id === id); k++) id = `${type}-${k}`;
    const spot = at || freeSpot(this.layout, type, this.footprintOf);
    this.change(`Add ${machineLabel(type)}`, (L) => { L.machines.push({ id, type, x: spot.x, y: spot.y, rot: 0 }); });
    this.select(id);
    return id;
  }

  async removeMachine(id = this.sel) {
    const m = this.layout.machines.find((x) => x.id === id);
    if (!m) return;
    if (this.sim?.machineId === id) await this.closeSim();
    this.change(`Remove ${m.name || machineLabel(m.type)}`, (L) => { L.machines = L.machines.filter((x) => x.id !== id); });
    if (this.sel === id) this.select(null);
  }

  rotateMachine(id = this.sel, by = 90) {
    const m = this.layout.machines.find((x) => x.id === id);
    if (!m) return false;
    const rot = (((m.rot || 0) + by) % 360 + 360) % 360;
    const why = this.placeWords({ ...m, rot });
    if (why) { toast(`No room to turn it here: ${why.charAt(0).toLowerCase()}${why.slice(1)}. Move it first.`, 'warn', 4000); return false; }
    this.change(`Turn ${m.name || machineLabel(m.type)}`, () => { m.rot = rot; });
    return true;
  }

  async renameMachine(id = this.sel) {
    const m = this.layout.machines.find((x) => x.id === id);
    if (!m) return;
    const n = await promptText('Rename machine', 'Name', m.name || machineLabel(m.type));
    if (n === null || n === undefined) return;
    const name = n.trim();
    this.change('Rename machine', () => { if (name && name !== machineLabel(m.type)) m.name = name.slice(0, 80); else delete m.name; });
  }

  setMachineHidden(id, hidden) {
    const m = this.layout.machines.find((x) => x.id === id);
    if (!m) return;
    this.change(hidden ? 'Hide machine' : 'Show machine', () => { if (hidden) m.hidden = true; else delete m.hidden; });
  }

  async resetLayout() {
    const r = await ask('Reset layout', 'Put the generic shop back: every machine, arranged in rows? (Undo brings your layout back.)', [
      { key: 'ok', label: 'Reset Layout', primary: true }, { key: 'cancel', label: 'Cancel' }]);
    if (r !== 'ok') return;
    // the simulation open follows its machine (it closes when that machine is not in the generic shop)
    this.select(null);
    this.change('Reset layout', (L) => {
      L.machines = autoArrange(MACHINE_TYPES, this.footprintOf);
      L.floorSet = false;
    });
    this.overview();
  }

  /** Arrange the machines on the floor in rows again (the ones there now, each to its own place). */
  arrange() {
    this.change('Arrange machines', (L) => {
      const placed = new Map(autoArrange(L.machines.map((m) => ({ id: m.id, type: m.type })), this.footprintOf).map((q) => [q.id, q]));
      for (const m of L.machines) {
        const q = placed.get(m.id);
        if (q) { m.x = q.x; m.y = q.y; m.rot = 0; }
      }
      L.floorSet = false;
    });
  }

  async floorSize() {
    const fmt = (v) => `${Math.round(v / 12)} ft`;
    const r = await promptText('Floor size', 'Length x width (blank: fit the machines)', this.layout.floorSet ? `${fmt(this.layout.floor.x)} x ${fmt(this.layout.floor.y)}` : '');
    if (r === null || r === undefined) return;
    const t = r.trim();
    if (!t) { this.change('Floor size', (L) => { L.floorSet = false; }); return; }
    const m = /^\s*([\d.]+)\s*(ft|'|in|")?\s*[x×by,]+\s*([\d.]+)\s*(ft|'|in|")?\s*$/i.exec(t);
    if (!m) { toast('Type the floor as length x width, e.g. 70 ft x 45 ft', 'warn'); return; }
    const val = (n, u) => (/^(in|")$/i.test(u || '') ? +n : +n * 12);
    const x = val(m[1], m[2] || m[4]), y = val(m[3], m[4] || m[2]);
    if (!(x >= 120 && y >= 120)) { toast('A floor is at least 10 ft x 10 ft', 'warn'); return; }
    this.change('Floor size', (L) => { L.floor = { x, y }; L.floorSet = true; });
    this.overview();
  }

  setLabels(on) {
    this.change(on ? 'Show machine labels' : 'Hide machine labels', (L) => { L.labels = !!on; });
    this.floor.setLabels(on);
  }
  setArrows(on) {
    this.change(on ? 'Show flow arrows' : 'Hide flow arrows', (L) => { L.arrows = !!on; });
  }

  // ================================================================== picking and the MACHINE panel
  select(id) {
    if (this.sel === id) { this.renderMachinePanel(); return; }
    const old = this.sel;
    this.sel = id || null;
    this.refreshTint(old);
    this.refreshTint(this.sel);
    this.renderMachinePanel();
    this.app.browser.render();
  }

  setHover(id) {
    if (this.hover === id) return;
    const old = this.hover;
    this.hover = id || null;
    this.refreshTint(old);
    this.refreshTint(this.hover);
    this.vp.dom.style.cursor = this.hover && !this.sim ? 'pointer' : '';
  }

  /** A machine's tint: none while a simulation plays; red where it stands on another; picked; under the pointer. */
  tintFor(id) {
    if (this.sim) return null;
    if (this.badIds.has(id)) return 'bad';
    if (id === this.sel) return 'sel';
    if (id === this.hover) return 'hover';
    return null;
  }
  refreshTint(id) { if (id) this.floor.setTint(id, this.tintFor(id)); }
  refreshTints() { for (const m of this.layout?.machines || []) this.refreshTint(m.id); }

  /** The MACHINE panel of the machine picked: what it is, its sizes, where it stands, what it can do. */
  renderMachinePanel() {
    const p = this.machinePanel;
    const m = this.sel ? this.layout?.machines.find((x) => x.id === this.sel) : null;
    if (!m || !this.active || this.sim) { p.hide(); return; }
    const it = this.floor.items.get(m.id);
    const params = it?.params || {};
    const label = machineLabel(m.type);
    const sim = simForType(m.type);
    const ft = (v) => `${Math.floor(Math.round(v) / 12)}' ${Math.round(v) % 12}"`;
    const own = shopNumbers(m.type, this.app.prefs);
    p.setTitle('MACHINE');
    fill(p.body,
      this.badIds.has(m.id) ? hint('It stands on another machine: drag it clear, or FLOOR > Arrange in Rows.') : null,
      infoRows([
        ['Machine', m.name ? `${m.name} (${label})` : label],
        ['Size', machineSpec(m.type, params)],
        ['Sizes from', own ? 'Shop Machines' : m.type === 'pinSpotter' ? 'Generic' : 'Generic — enter yours in Shop Machines'],
        ['Stands at', `${ft(m.x)} across, ${ft(m.y)} deep`],
        ['Turned', `${m.rot || 0}°`],
      ]),
      section(null, h('div', { class: 'btn-row' },
        sim ? button(SIMS[sim].runLabel || 'Simulate', 'shop-run', () => this.simulate(m.id), false, SIMS[sim].tip || 'Play what this machine does') : null,
        button('Rotate', 'shop-rotate', () => this.rotateMachine(m.id), false, 'Turn it a quarter turn (R)'),
        button('Rename', 'edit', () => this.renameMachine(m.id), false, 'Give this machine your name for it'),
        button('Remove', 'delete', () => this.removeMachine(m.id), false, 'Take it off the floor (Delete)'),
        button('Shop Machines…', 'gear', () => this.app.runCommand('shop.machines'), false, 'Enter your machine sizes and speeds'))),
      hint('Drag a machine to move it (it snaps to 6"; hold Shift to place it freely). Double-click it to play what it does.'),
    );
    p.show();
  }

  // ================================================================== the canvas (routed by the App)
  pointerDown(info) {
    if (info.button !== 0) return false;
    const hit = this.floor.pick(info.x, info.y);
    this.press = { x0: info.x, y0: info.y, id: hit?.id || null, moved: false, shift: info.shift };
    if (hit && !this.sim) {
      const m = this.layout.machines.find((x) => x.id === hit.id);
      const at = this.floor.floorPoint(info.x, info.y);
      if (m && at) this.press.drag = { m, gx: at.x - m.x, gy: at.y - m.y, before: clone(this.layout), x0: m.x, y0: m.y };
    }
    try { this.vp.dom.setPointerCapture(info.e.pointerId); } catch { /* */ }
    return true;
  }

  pointerMove(info) {
    const pr = this.press;
    if (pr) {
      if (!pr.moved && Math.hypot(info.x - pr.x0, info.y - pr.y0) > DRAG_PX && pr.drag) pr.moved = true;
      if (pr.moved) this.dragTo(info);
      return true;
    }
    const hit = this.floor.pick(info.x, info.y);
    this.setHover(hit?.id || null);
    return true;
  }

  dragTo(info) {
    const d = this.press.drag;
    const at = this.floor.floorPoint(info.x, info.y);
    if (!at) return;
    const snap = (v) => (info.shift ? v : Math.round(v / SNAP) * SNAP);
    d.m.x = snap(at.x - d.gx);
    d.m.y = snap(at.y - d.gy);
    const it = this.floor.items.get(d.m.id);
    if (it) this.floor.place(it);
    const bad = placementProblem(this.layout, d.m, this.footprintOf);
    this.floor.setTint(d.m.id, bad ? 'bad' : 'sel');
    this.app.updateHint(!bad ? 'Release to put it here (Shift: no snapping)'
      : bad.kind === 'off' ? 'Off the floor — keep dragging to bring it back' : 'It stands on another machine — keep dragging to clear it');
  }

  pointerUp(info) {
    const pr = this.press;
    if (!pr) return;
    this.press = null;
    try { this.vp.dom.releasePointerCapture(info.e.pointerId); } catch { /* */ }
    if (pr.moved && pr.drag) {
      const d = pr.drag;
      this.app.updateHint('');
      // dropped on another machine or off the floor: it goes back where it stood
      const why = this.placeWords(d.m);
      if (why) {
        this.layout = d.before;
        this.applyLayout();
        toast(`${why}: put back where it was`, 'warn', 3500);
        this.select(d.m.id);
        return;
      }
      if (d.m.x !== d.x0 || d.m.y !== d.y0) {
        this.history.push(`Move ${d.m.name || machineLabel(d.m.type)}`, d.before);
        this.layout.custom = true;
        this.saveLayout();
        this.applyLayout();
        this.app.refreshToolbarState();
      }
      this.select(d.m.id);
      return;
    }
    if (this.sim) return;
    this.select(pr.id);
  }

  endPress() {
    const pr = this.press;
    this.press = null;
    if (pr?.moved && pr.drag) { this.layout = pr.drag.before; this.applyLayout(); this.app.updateHint(''); }
  }

  dblclick(info) {
    const hit = this.floor.pick(info.x, info.y);
    if (!hit) return true;
    const m = this.layout.machines.find((x) => x.id === hit.id);
    const sim = m && simForType(m.type);
    if (sim && this.sim?.machineId !== hit.id) this.simulate(hit.id);
    return true;
  }

  rightClick(info) {
    const hit = this.floor.pick(info.x, info.y);
    if (hit && !this.sim) this.select(hit.id);
  }

  pointerLeave() {
    if (!this.press) this.setHover(null);
  }

  key(e) {
    const k = e.key;
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const pl = this.player;
    if (k === 'Escape') {
      if (this.press?.moved) { this.endPress(); return true; }
      if (this.flowRun) { this.stopFlow(); return true; }
      if (this.sim) { this.closeSim(); return true; }
      if (this.sel) { this.select(null); return true; }
      return false;
    }
    if (k === ' ' && pl.loaded) { pl.toggle(); return true; }
    if (k === ' ' && !this.sim && this.piece) { this.playFlow(); return true; }
    if (k === 'ArrowRight' && pl.loaded) { pl.next(); return true; }
    if (k === 'ArrowLeft' && pl.loaded) { pl.prev(); return true; }
    if (k === 'Home' && pl.loaded) { pl.first(); return true; }
    if (k === 'End' && pl.loaded) { pl.last(); return true; }
    if ((k === 'Delete' || k === 'Backspace') && this.sel && !this.sim) { this.removeMachine(this.sel); return true; }
    if ((k === 'r' || k === 'R') && this.sel && !this.sim) { this.rotateMachine(this.sel, e.shiftKey ? -90 : 90); return true; }
    return false;
  }

  // ================================================================== the job flow
  get piece() { return this.pieces[this.pieceIdx] || null; }

  /** The design's pieces again (after a rebuild, another design, a body shown / hidden). */
  refreshPieces() {
    const app = this.app;
    const { process } = machinesOf(app.prefs);
    const ductOf = (id) => {
      const f = app.doc.feature?.(id);
      if (!f || f.type !== 'duct') return null;
      try {
        const v = ductValues(app.doc, f), o = ductOptions(f);
        return { fit: f.fit, v, o, def: FITTINGS[f.fit], size: fittingLabel(f.fit, v), materialLabel: materialLabel(o.material) };
      } catch { return null; }
    };
    const was = this.piece?.id;
    this.pieces = piecesOf({ bodies: app.bodyList || [], nameOf: (id) => bodyName(app, id), ductOf, process });
    const k = this.pieces.findIndex((p) => p.id === was);
    this.pieceIdx = k >= 0 ? k : Math.min(this.pieceIdx, Math.max(0, this.pieces.length - 1));
    if (this.active) { this.renderBar(); this.updateArrows(); app.browser.render(); }
  }

  setPiece(i) {
    if (!this.pieces.length) return;
    const k = Math.max(0, Math.min(this.pieces.length - 1, i));
    if (this.flowRun && k !== this.pieceIdx) this.stopFlow();   // another piece picked: the flow of this one stops
    if (k !== this.pieceIdx) this.flowDone = null;
    this.pieceIdx = k;
    this.renderBar();
    this.updateArrows();
    this.app.browser.render();
  }

  /** Why no machine of a type plays (none on the floor, or hidden): { short (a chip's tip), long (a message) }. */
  missingWords(type) {
    const w = machineWord(type);
    const hidden = this.layout?.machines.some((m) => m.type === type && m.hidden);
    return hidden ? { short: `The ${w} is hidden`, long: `The ${w} is hidden — show it first (its eye in the browser)` }
      : { short: `No ${w} on the floor`, long: `No ${w} on the floor — add one first (FLOOR > Add Machine)` };
  }

  /** The machines a piece's route visits, in order (the ones on the floor). */
  routeMachines(piece = this.piece) {
    return (piece?.route || []).map((s) => machineFor(this.layout, s.machine)).filter(Boolean);
  }

  updateArrows() {
    this.floor.setArrows(this.layout?.arrows !== false && this.active ? this.routeMachines() : null);
  }

  /** Run one step of the piece's route: its machine's simulation with the piece. */
  async runStep(i, piece = this.piece) {
    const step = piece?.route[i];
    if (!step) return false;
    const id = machineFor(this.layout, step.machine);
    if (!id) { toast(this.missingWords(step.machine).long, 'warn'); return false; }
    const sim = simForStep(step);
    if (!sim) return false;
    return this.openSim(sim, id, { piece, step, stepIndex: i });
  }

  /**
   * Play the piece through its route: each machine's simulation in turn, start to end (or on from step `from`, the
   * steps before it already played). A step whose machine is not on the floor is said and skipped, and not ticked.
   */
  async playFlow({ piece = this.piece, from = 0, played = null } = {}) {
    if (!piece || this.flowRun) return;
    const run = this.flowRun = { piece, i: from, stop: false, played: new Set(played || []) };
    this.flowDone = null;
    this.renderBar();
    for (let i = from; i < piece.route.length && !run.stop; i++) {
      run.i = i;
      this.renderBar();
      const ok = await this.runStep(i, piece);
      if (run.stop) break;
      if (!ok || !this.player.loaded) { await sleep(400); continue; }
      run.played.add(i);
      this.player.setSpeed(this.sim?.flowSpeed || this.player.speeds[this.player.speeds.length - 1]);
      await new Promise((resolve) => {
        const offs = [this.player.on('end', () => done()), this.player.on('load', () => done())];
        const tick = setInterval(() => { if (run.stop || !this.player.loaded) done(); }, 200);
        const done = () => { offs.forEach((f) => f()); clearInterval(tick); resolve(); };
        this.player.play();
      });
      if (!run.stop) await sleep(900);
    }
    if (this.flowRun !== run) return;
    this.flowRun = null;
    // played to its end: the last machine puts its work away, the floor again, the steps that played ticked done
    await this.closeSim();
    if (this.active) { this.flowDone = { id: piece.id, played: run.played }; this.overview(); }
    this.renderBar();
  }

  stopFlow() {
    if (!this.flowRun) return;
    this.flowRun.stop = true;
    this.flowRun = null;
    this.player.pause();
    this.renderBar();
  }

  // ================================================================== simulations
  /** The panel of a simulation kind (one per kind, so each remembers where it was put). */
  panelFor(Sim) {
    let p = this.panels.get(Sim.id);
    if (!p) {
      p = shopPanel(this.app, { id: `shop-${Sim.id}`, title: Sim.title, key: `shop-${Sim.id}`, minW: Sim.minW || 300, onClose: () => { if (this.sim?.constructor === Sim) this.closeSim(); } });
      this.panels.set(Sim.id, p);
    }
    return p;
  }

  /**
   * Play what a machine does, with the piece the bottom bar shows (each simulation takes from it what it can use, and
   * falls back to its sample with a note when the piece is not one it works on).
   */
  simulate(machineId, opts = {}) {
    const m = this.layout?.machines.find((x) => x.id === machineId);
    const sim = m && simForType(m.type);
    if (!sim) return Promise.resolve(false);
    if (m.hidden) { toast(`The ${m.name || machineWord(m.type)} is hidden — show it first (its eye in the browser)`, 'warn'); return Promise.resolve(false); }
    return this.openSim(sim, machineId, { ...this.pieceOpts(m.type), ...opts });
  }

  /** The bar's piece for a machine of this type, and its route step there when it has one: { piece, step } or {}. */
  pieceOpts(type) {
    const piece = this.piece;
    if (!piece) return {};
    const i = piece.route.findIndex((s) => s.machine === type);
    return i >= 0 ? { piece, step: piece.route[i], stepIndex: i } : { piece };
  }

  /** Open a simulation on a machine (closing the one open): opts { piece, step } from the job flow, or its own. */
  async openSim(simId, machineId, opts = {}) {
    const Sim = SIMS[simId];
    if (!Sim || !this.floor.model(machineId)) return false;
    if (!this.active) await this.app.setWorkspace('shop');
    await this.closeSim();
    this.setHover(null);
    const sim = new Sim(this, machineId, opts);
    this.sim = sim;
    if (!this.flowRun) this.flowDone = null;
    this.refreshTints();
    this.machinePanel.hide();
    // the machine being played speaks through the simulation's own tags: the floor's name tags step back meanwhile
    this.floor.simLabels(true);
    this.focusMachine(machineId, { zoom: Sim.zoom || 1 });
    let ok = false;
    try {
      ok = (await sim.start()) !== false;
    } catch (e) {
      console.error(e);
      toast(`${Sim.title.charAt(0)}${Sim.title.slice(1).toLowerCase()} failed: ${e.message || e}`, 'error', 6000);
      ok = false;
    }
    if (this.sim !== sim) return false;   // closed while it started
    if (!ok) { await this.closeSim(); return false; }
    this.renderBar();
    this.app.browser.render();
    return true;
  }

  async closeSim() {
    const s = this.sim;
    if (!s) return;
    this.sim = null;
    this.player.clear();
    try { s.stop(); } catch (e) { console.error(e); }
    this.floor.simLabels(false);
    this.refreshTints();
    this.renderBar();
    this.renderMachinePanel();
    this.app.browser.render();
    this.vp.requestRender();
  }

  /**
   * What the workspace shows, for the automation (the shop tool): the machines, the pieces and their routes, and the
   * simulation open — its facts, steps and checks as its panel shows them, and where the player is.
   */
  report() {
    const L = this.layout;
    const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
    const out = {
      machines: L.machines.map((m) => ({ id: m.id, type: m.type, name: m.name || machineLabel(m.type), size: machineSpec(m.type, this.floor.items.get(m.id)?.params || {}), does: machineDoes(m.type), x: Math.round(m.x * 100) / 100, y: Math.round(m.y * 100) / 100, rot: m.rot || 0, ...(m.hidden ? { hidden: true } : {}) })),
      floor: { length: L.floor.x, width: L.floor.y },
      ...(this.badIds.size ? { overlapping: [...this.badIds] } : {}),
      pieces: this.pieces.map((p, i) => ({ name: p.name, kind: p.kind, metal: p.metal || undefined, route: p.route.map((st) => st.label), ...(i === this.pieceIdx ? { in_bar: true } : {}) })),
    };
    if (this.flowRun) out.flow = { piece: this.flowRun.piece.name, step: this.flowRun.piece.route[this.flowRun.i]?.label };
    const s = this.sim;
    if (s) {
      const body = s.panel.body;
      const sev = (el) => (['error', 'warn', 'info', 'ok'].find((k) => el.querySelector(`.fab-sev.${k}`)) || 'info');
      out.simulation = {
        kind: s.constructor.title, machine: s.machineId,
        facts: Object.fromEntries([...body.querySelectorAll('.dc-row')].map((r) => [text(r.querySelector('.dc-k')), text(r.querySelector('.dc-v'))])),
        steps: [...body.querySelectorAll('.sp-steps .tree-row .tn')].map(text),
        checks: [...body.querySelectorAll('.sp-check')].map((r) => ({ severity: sev(r), text: text(r.querySelector('.sp-text')) })),
        notes: [...body.querySelectorAll(':scope > .sl-hint, .dgroup-body > .sl-hint')].map(text).filter(Boolean),
        player: { time: Math.round(this.player.t * 10) / 10, duration: Math.round(this.player.duration * 10) / 10, steps: this.player.marks.length, step: this.player.markIndex() + 1, playing: !!this.player.playing },
      };
    }
    return out;
  }

  // ================================================================== the bar
  renderBar() {
    if (!this.active) return;
    const s = this.sim;
    if (s && !this.flowRun) { (s.renderBar ? s.renderBar() : this.bar.showScrubber({ name: s.barName || s.constructor.title, right: s.barRight?.() || '' })); return; }
    const p = this.piece;
    const n = this.pieces.length;
    const run = this.flowRun;
    const chips = (p?.route || []).map((st, i) => ({
      label: st.label, icon: MACHINE_ICON[st.machine],
      state: run ? (i === run.i ? 'active' : run.played.has(i) ? 'done' : 'todo') : this.flowDone?.id === p?.id && this.flowDone.played.has(i) ? 'done' : 'todo',
      title: machineFor(this.layout, st.machine) ? `Play the ${machineWord(st.machine)} for this piece` : this.missingWords(st.machine).short,
      // while the flow plays, a chip stops it there and plays that machine; a machine not on the floor cannot play
      onClick: machineFor(this.layout, st.machine) ? () => { if (this.flowRun) this.stopFlow(); this.runStep(i); } : null,
    }));
    this.bar.showChips({
      name: 'Job flow',
      chips,
      playing: !!run,
      right: p ? `${p.name}${p.metal ? ` · ${p.metal}` : ''} · piece ${this.pieceIdx + 1} of ${n}` : 'No pieces yet — model sheet metal or duct fittings in DESIGN',
      buttons: {
        first: { title: 'First piece', fn: () => this.setPiece(0), disabled: !n || this.pieceIdx === 0 || !!run },
        prev: { title: 'Previous piece', fn: () => this.setPiece(this.pieceIdx - 1), disabled: !n || this.pieceIdx === 0 || !!run },
        play: { title: run ? 'Stop the job flow' : 'Play this piece through the shop', fn: () => (run ? this.stopFlow() : this.playFlow()), disabled: !p },
        next: { title: 'Next piece', fn: () => this.setPiece(this.pieceIdx + 1), disabled: !n || this.pieceIdx >= n - 1 || !!run },
        last: { title: 'Last piece', fn: () => this.setPiece(n - 1), disabled: !n || this.pieceIdx >= n - 1 || !!run },
      },
    });
  }

  // ================================================================== the browser tree
  renderBrowser(B) {
    const L = this.layout;
    if (!L) return;
    B.open.shopRoot ??= true;
    B.open.shop_cut ??= true;
    B.open.shop_form ??= true;
    B.open.shop_join ??= true;
    B.open.shopJobs ??= true;
    B.open.shopJob ??= true;
    // the root carries the active mark as DESIGN's and DRAWING's do (the floor is the one thing shown here)
    B.row({ key: 'shopRoot', label: 'Shop floor', icon: 'shop', radio: true, onDbl: () => this.overview(), onMenu: (e) => showMenu(this.floorMenu(), { x: e.clientX, y: e.clientY }) });
    if (!B.open.shopRoot) return;
    for (const g of ['cut', 'form', 'join']) {
      const list = L.machines.filter((m) => MACHINES.find((x) => x.type === m.type)?.group === g);
      if (!list.length) continue;
      const allHidden = list.every((m) => m.hidden);
      B.row({ depth: 1, key: `shop_${g}`, label: GROUP_WORD[g], icon: 'folder', vis: !allHidden, onVis: (v) => this.change(v ? 'Show machines' : 'Hide machines', () => { for (const m of list) { if (v) delete m.hidden; else m.hidden = true; } }) });
      if (!B.open[`shop_${g}`]) continue;
      for (const m of list) {
        const it = this.floor.items.get(m.id);
        const r = B.row({
          depth: 2, label: m.name || machineLabel(m.type), badge: it ? machineSize(m.type, it.params) || undefined : undefined,
          icon: MACHINE_ICON[m.type], vis: !m.hidden, onVis: (v) => this.setMachineHidden(m.id, !v),
          onClick: () => this.select(m.id),
          onDbl: () => this.simulate(m.id),
          onMenu: (e) => { this.select(m.id); showMenu(this.machineMenu(m), { x: e.clientX, y: e.clientY }); },
        });
        if (m.id === this.sel || m.id === this.sim?.machineId) r.classList.add('selected');
      }
    }
    B.row({ depth: 1, key: 'shopJobs', label: 'Jobs', icon: 'folder' });
    if (!B.open.shopJobs) return;
    const doc = this.app.doc;
    B.row({ depth: 2, key: 'shopJob', label: doc.name, icon: 'dw-sheet', badge: `${this.pieces.length}` });
    if (!B.open.shopJob) return;
    this.pieces.forEach((p, i) => {
      const r = B.row({
        depth: 3, label: p.name, icon: KIND_ICON[p.kind] || 'body', badge: p.metal || undefined,
        onClick: () => this.setPiece(i),
        onDbl: () => { this.setPiece(i); this.playFlow(); },
        onMenu: (e) => showMenu([
          { label: 'Play Through the Shop', icon: 'shop-flow', action: () => { this.setPiece(i); this.playFlow(); } },
          { sep: true },
          ...p.route.map((st, k) => ({ label: st.label, icon: MACHINE_ICON[st.machine], action: () => { this.setPiece(i); this.runStep(k); } })),
        ], { x: e.clientX, y: e.clientY }),
      });
      if (i === this.pieceIdx) r.classList.add('selected');
    });
  }

  floorMenu() {
    return [
      { label: 'Add Machine', icon: 'shop-add', submenu: MACHINES.map((x) => ({ label: x.label, icon: MACHINE_ICON[x.type], action: () => this.addMachine(x.type) })) },
      { label: 'Arrange in Rows', icon: 'shop-flow', action: () => this.arrange() },
      { label: 'Floor Size…', icon: 'shop-floor', action: () => this.floorSize() },
      { sep: true },
      { label: 'Machine Labels', icon: 'shop-labels', checked: this.layout.labels !== false, action: () => this.setLabels(this.layout.labels === false) },
      { label: 'Flow Arrows', icon: 'shop-arrows', checked: this.layout.arrows !== false, action: () => this.setArrows(this.layout.arrows === false) },
      { sep: true },
      { label: 'Reset Layout…', icon: 'shop-reset', action: () => this.resetLayout() },
    ];
  }

  machineMenu(m) {
    const sim = simForType(m.type);
    return [
      ...(sim ? [{ label: SIMS[sim].runLabel || 'Simulate', icon: 'shop-run', action: () => this.simulate(m.id) }, { sep: true }] : []),
      { label: 'Rotate', icon: 'shop-rotate', action: () => this.rotateMachine(m.id) },
      { label: 'Rename…', icon: 'edit', action: () => this.renameMachine(m.id) },
      { label: m.hidden ? 'Show' : 'Hide', icon: m.hidden ? 'eye' : 'eye-off', action: () => this.setMachineHidden(m.id, !m.hidden) },
      { sep: true },
      { label: 'Remove', icon: 'delete', action: () => this.removeMachine(m.id) },
    ];
  }
}

/** True when the shop entered its own numbers for this machine in Shop Machines. */
function shopNumbers(type, prefs) {
  const f = prefs?.fab || {};
  if (type === 'plasma' || type === 'laser') return !!(f.cutting?.[type]?.x > 0);
  if (type === 'brake') return !!(f.brake?.length > 0 || f.brake?.tons > 0);
  if (type === 'shear') return !!(f.shear?.length > 0);
  if (type === 'rolls') return !!(f.rolls?.length > 0 || f.rolls?.feedFpm > 0);
  if (type === 'weldTable') return !!(f.weld?.travel > 0);
  if (type === 'spotWelder') return !!(f.spotWelder?.throat > 0);
  if (type === 'pinSpotter') return false;
  return !!(f[type] && Object.keys(f[type]).length);
}
