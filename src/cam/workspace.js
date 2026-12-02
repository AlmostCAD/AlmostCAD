// The MANUFACTURE workspace (CAM): the design machined on a 3-axis mill or a 2-axis lathe. The canvas shows the design
// as DESIGN does (designLike: setups and operations pick its bodies, faces and edges), with the picked setup's stock,
// its WCS and the toolpaths of the operation picked (or of the whole setup) drawn over it; Simulate plays the program
// on the stock with the tool and its holder (the SIMULATE panel). The browser lists the setups and their operations in
// order (double-click edits, the right-click menu generates, simulates, suppresses, moves, deletes). The TOOLPATH panel
// tells the picked operation's tool, speeds, feeds, time and what its generation had to say.
//
// What is kept is the design's (doc.data.cam, src/cam/doc.js): every change one undo step. Toolpaths are not kept:
// they are worked out (Generate) and held here until the design or the operation changes.
import * as THREE from 'three';
import { h, showMenu, toast } from '../ui/dom.js';
import { COLORS } from '../view/viewport.js';
import { shopPanel, section, hint, button, infoRows, checkRows, fill, runSection, speedSeg } from '../shop/panel.js';
import { Player, clock } from '../shop/player.js';
import { setupsOf, setupOf, opOf, docTool, OP_WORDS, isTurnOp, machineOf } from './doc.js';
import { setupContext, generate, removeOps, setSuppressed, moveOp, removeSetup, programOf, decimalInches } from './actions.js';
import { timeline, MillSim, TurnSim, compareMill, compareTurn, movePoints, cornerReach, simProgram } from './sim.js';
import { toolWords } from './tools.js';
import { NONE } from './grid.js';
import { clockWords } from './sheet.js';

export const CAM = 'manufacture';
export const MILL_TAB = 'camMill';
export const TURN_TAB = 'camTurn';
export const OP_ICON = {
  face: 'cam-face', adaptive2d: 'cam-adaptive', pocket2d: 'cam-pocket', contour2d: 'cam-contour', slot: 'cam-slot', trace: 'cam-trace', thread: 'cam-thread', bore: 'cam-bore', chamfer: 'cam-chamfer', drill: 'cam-drill',
  adaptive3d: 'cam-adaptive3d', pocket3d: 'cam-pocket3d', parallel: 'cam-parallel', contour3d: 'cam-waterline', scallop: 'cam-scallop',
  tface: 'cam-tface', trough: 'cam-trough', tfinish: 'cam-tfinish', tgroove: 'cam-tgroove', tthread: 'cam-tthread', tdrill: 'cam-tdrill', tpart: 'cam-tpart',
};
const KIND_COLOR = { rapid: COLORS.pathRapid, cut: COLORS.cutGlow, finish: COLORS.cutGlow, lead: COLORS.camLead, link: COLORS.camLead, ramp: COLORS.camLead, plunge: COLORS.camPlunge };

export class CamWorkspace {
  constructor(app) {
    this.app = app;
    this.vp = app.vp;
    this.active = false;
    this.current = null;        // the setup picked (its id)
    this.picked = null;         // the operation picked (its id)
    this.paths = new Map();     // op id -> { key, result | error, stale }
    this.preview = null;        // a dialog's toolpath being shown { setupId, moves }
    this.previewSetup = null;   // a Setup dialog's stock and WCS { wcs }
    this.regenTick = 0;
    this.panel = null;
    this.panelClosed = false;
    this.sim = null;            // the SIMULATE panel's state
    this.root = new THREE.Group();
    this.root.name = 'cam';
    this.root.visible = false;
    this.root.matrixAutoUpdate = false;
    // in the viewport's own group for MANUFACTURE: fitting and the clip range take the stock and the toolpaths in
    // (shown only here); its meshes are never picked - a pick goes through the stock to the model's faces
    const grp = this.vp.groups?.cam || null;
    if (grp) grp.visible = false;
    (grp || this.vp.scene).add(this.root);
    app.on('regenerated', () => { this.regenTick++; for (const p of this.paths.values()) p.stale = true; if (this.active) this.refresh(); });
    app.on('docLoaded', () => { this.paths = new Map(); this.current = null; this.picked = null; this._ctx = null; this._bodies = null; this.closeSim(); if (this.active) this.refresh(); });
    for (const ev of ['docRestored', 'prefs']) app.on(ev, () => { if (this.active) this.refresh(); });
  }

  get designLike() { return true; }
  get data() { return this.app.doc.data; }
  setups() { return setupsOf(this.data); }
  setup(id = this.current) { return setupOf(this.data, id) || this.setups()[0] || null; }

  // ------------------------------------------------------------------ toolpaths kept
  setPath(opId, rec) { this.paths.set(opId, { ...rec, stale: false }); }
  forget(setupId = null, opId = null) {
    if (opId) this.paths.delete(opId);
    if (setupId) { const s = setupOf(this.data, setupId); for (const o of s?.ops || []) this.paths.delete(o.id); this._ctx = null; }
  }
  /** An operation's state: 'ok' | 'warn' | 'error' | 'stale' | 'none' | 'off', and its words. */
  statusOf(op) {
    if (op.suppressed) return { s: 'off', words: 'Suppressed' };
    const p = this.paths.get(op.id);
    if (!p) return { s: 'none', words: 'Not generated: Generate works it out' };
    if (p.error) return { s: 'error', words: p.error };
    if (p.stale) return { s: 'stale', words: 'Out of date: the design changed since it was generated' };
    if (p.result?.errors?.length) return { s: 'error', words: p.result.errors.join('. ') };
    if (p.result?.warnings?.length) return { s: 'warn', words: p.result.warnings.join('. ') };
    return { s: 'ok', words: `${clockWords(p.result?.stats?.time)} · ${p.result?.moves?.length || 0} moves` };
  }

  // ------------------------------------------------------------------ the workspace shown
  async activate() {
    this.active = true;
    this.app.ui.main.closest('#app')?.classList.add('cam-mode');
    this.root.visible = true;
    if (this.vp.groups?.cam) this.vp.groups.cam.visible = true;
    if (!this.current) this.current = this.setups()[0]?.id || null;
    this.refresh();
    this.app.browser.render();
  }
  async deactivate() {
    this.closeSim();
    this.active = false;
    this.root.visible = false;
    if (this.vp.groups?.cam) this.vp.groups.cam.visible = false;
    this.panel?.hide();
    this.app.ui.main.closest('#app')?.classList.remove('cam-mode');
    this.app.browser.render();
    this.vp.markSceneDirty?.();
    this.vp.requestRender();
  }
  pickSetup(id) { this.current = id; this.picked = null; this.refresh(); this.app.browser.render(); }
  pickOp(id) { const hit = opOf(this.data, id); if (!hit) return; this.current = hit.setup.id; this.picked = id; this.refresh(); this.app.browser.render(); }

  async refresh() {
    if (!this.active) return;
    await this.draw();
    if (!this.sim) { if (!this.panelClosed) this.showPanel(); else this.panel?.hide(); }
    // the rows' states and times follow the toolpaths
    this.app.browser.render();
    this.app.refreshToolbarState();
    this.vp.requestRender();
  }

  // ------------------------------------------------------------------ the canvas: stock, WCS, toolpaths
  clear(g = this.root) {
    for (const c of [...g.children]) { g.remove(c); c.traverse((o) => { o.geometry?.dispose(); if (o.material && !o.material.shared) o.material.dispose?.(); }); }
  }
  frameMatrix(w) {
    const m = new THREE.Matrix4();
    m.makeBasis(new THREE.Vector3(...w.X), new THREE.Vector3(...w.Y), new THREE.Vector3(...w.Z));
    m.setPosition(new THREE.Vector3(...w.O));
    return m;
  }
  async draw() {
    const tok = (this._drawTok = (this._drawTok || 0) + 1);
    const s = this.setup();
    let w = this.previewSetup?.wcs || null;
    this._wcsError = null;
    if (s && !w) {
      try { w = (await setupContext(this.app, s, { grid: false })).wcs; } catch (e) { w = null; this._wcsError = e.message; }
    }
    if (tok !== this._drawTok) return;
    this.clear();
    this.wcs = w;
    if (!w) { this.vp.requestRender(); return; }
    this.root.matrix.copy(this.frameMatrix(w));
    this.root.matrixWorldNeedsUpdate = true;
    if (!this.sim?.hideStock) this.root.add(this.stockLines(w));
    this.root.add(this.triad(w));
    // the toolpaths: a dialog's preview, else the operation picked, else every generated operation of the setup
    const lists = [];
    if (this.preview) lists.push(this.preview.moves);
    else if (this.picked && setupOf(this.data, this.current)?.ops.some((o) => o.id === this.picked)) { const p = this.paths.get(this.picked); if (p?.result) lists.push(p.result.moves); }
    else if (s) for (const o of s.ops) { if (o.suppressed) continue; const p = this.paths.get(o.id); if (p?.result) lists.push(p.result.moves); }
    if (!this.sim || this.sim.showPath) for (const mv of lists) this.root.add(this.pathLines(mv, (s?.kind || 'mill') === 'turn' || !!this.preview?.lathe));
    this.noPicks();
    this.vp.requestRender();
  }
  /** Every mesh MANUFACTURE draws is left out of picking (the stock's skin would take the clicks meant for the model). */
  noPicks() { this.root.traverse((o) => { if (o.isMesh) o.userData.noPick = true; }); }
  stockLines(w) {
    const st = w.stock, b = st.box;
    const g = new THREE.Group();
    const mat = new THREE.LineBasicMaterial({ color: COLORS.stock, transparent: true, opacity: 0.9 });
    let geo;
    if (st.mode === 'cylinder') {
      const pts = [];
      const n = 64;
      const [ccx, ccy] = st.c;
      for (const z of [b.z0, b.z1]) for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
        pts.push(ccx + st.r * Math.cos(a0), ccy + st.r * Math.sin(a0), z, ccx + st.r * Math.cos(a1), ccy + st.r * Math.sin(a1), z);
      }
      for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; pts.push(ccx + st.r * Math.cos(a), ccy + st.r * Math.sin(a), b.z0, ccx + st.r * Math.cos(a), ccy + st.r * Math.sin(a), b.z1); }
      geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    } else {
      geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0));
      geo.translate((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
    }
    const lines = new THREE.LineSegments(geo, mat);
    lines.name = 'cam-stock';
    g.add(lines);
    // a faint skin so the stock reads as a block
    {
      const skinGeo = st.mode === 'cylinder' ? new THREE.CylinderGeometry(st.r, st.r, b.z1 - b.z0, 48, 1, true).rotateX(Math.PI / 2).translate(st.c[0], st.c[1], (b.z0 + b.z1) / 2) : new THREE.BoxGeometry(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0).translate((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
      const skin = new THREE.Mesh(skinGeo, new THREE.MeshBasicMaterial({ color: COLORS.stock, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
      skin.renderOrder = 2;
      g.add(skin);
    }
    return g;
  }
  triad(w) {
    const L = Math.max(0.4, Math.min(2, Math.max(w.stock.box.x1 - w.stock.box.x0, w.stock.box.y1 - w.stock.box.y0, w.stock.box.z1 - w.stock.box.z0) * 0.15));
    const g = new THREE.Group();
    g.name = 'cam-wcs';
    for (const [d, c] of [[[L, 0, 0], COLORS.camWcsX], [[0, L, 0], COLORS.camWcsY], [[0, 0, L], COLORS.camWcsZ]]) {
      const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, ...d], 3));
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: c, depthTest: false }));
      line.renderOrder = 5;
      g.add(line);
    }
    const dot = new THREE.Mesh(new THREE.SphereGeometry(L * 0.06, 12, 8), new THREE.MeshBasicMaterial({ color: COLORS.camWcsZ, depthTest: false }));
    dot.renderOrder = 5;
    g.add(dot);
    return g;
  }
  /** A toolpath as lines (feeds by kind, rapids dashed); a lathe's x (radius) and z drawn in the XZ plane. */
  pathLines(moves, lathe = false) {
    const g = new THREE.Group();
    g.name = 'cam-path';
    const feed = [], cols = [], rap = [];
    let at = null;
    const P = (p) => (lathe ? [p[0], 0, p[2]] : p);
    const col = new THREE.Color();
    const push = (list, a, b, c) => { list.push(...P(a), ...P(b)); if (c !== undefined) { col.setHex(c); cols.push(col.r, col.g, col.b, col.r, col.g, col.b); } };
    for (const m0 of moves) {
      const list = m0.k === 'cycle' ? cycleLines(m0) : [m0];
      for (const m of list) {
        if (m.k !== 'rapid' && m.k !== 'feed' && m.k !== 'thread') continue;
        const to = [m.x, m.y ?? 0, m.z];
        if (!at) { at = to; continue; }
        if (m.k === 'rapid') push(rap, at, to);
        else {
          const c = KIND_COLOR[m.f || 'cut'] ?? COLORS.cutGlow;
          let prev = at;
          for (const p of (m.arc ? movePoints(at, m, 0.02) : [to])) { push(feed, prev, p, c); prev = p; }
        }
        at = to;
      }
    }
    if (feed.length) {
      const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(feed, 3)).setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      g.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true })));
    }
    if (rap.length) {
      const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(rap, 3));
      const l = new THREE.LineSegments(geo, new THREE.LineDashedMaterial({ color: COLORS.pathRapid, dashSize: 0.06, gapSize: 0.05 }));
      l.computeLineDistances();
      g.add(l);
    }
    return g;
  }

  // ------------------------------------------------------------------ the TOOLPATH panel
  showPanel() {
    const app = this.app;
    if (!this.panel) this.panel = shopPanel(app, { id: 'cam-toolpath', title: 'TOOLPATH', key: 'cam-toolpath', minW: 270, minH: 160, onClose: () => { this.panelClosed = true; } });
    const p = this.panel;
    const s = this.setup();
    if (!s) {
      fill(p.body, hint('No setup yet. A setup says what is machined: the machine, the model, the stock and where the program\'s zero (WCS) sits.'),
        h('div', { class: 'btn-row' }, button('New Setup', 'cam-setup', () => app.runCommand('cam.setup'), false, 'A milling setup', { primary: true }), button('Turning Setup', 'cam-turn-setup', () => app.runCommand('cam.setupTurn'), false, 'A turning setup')));
      p.show();
      return;
    }
    const op = this.picked ? opOf(this.data, this.picked)?.op : null;
    const m = machineOf(s.machine, s.kind);
    if (!op) {
      const total = s.ops.reduce((t, o) => t + (o.suppressed ? 0 : this.paths.get(o.id)?.result?.stats?.time || 0), 0);
      const missing = s.ops.filter((o) => !o.suppressed && this.statusOf(o).s !== 'ok' && this.statusOf(o).s !== 'warn').length;
      fill(p.body,
        section(s.name.toUpperCase(), infoRows([
          ['Machine', m.name], ['Operations', `${s.ops.length}`], ['Cycle time', s.ops.length ? `${clockWords(total)}${missing ? ` (${missing} not generated)` : ''}` : null, 'The generated operations\' times, rapids and feeds; tool changes are added on the setup sheet'],
        ])),
        s.ops.length ? null : hint(s.kind === 'turn' ? 'Add operations from TURNING: Face, Profile Roughing, Profile Finishing, Groove, Thread, Drilling, Part.' : 'Add operations from MILLING: 2D, 3D and DRILLING.'),
        this._wcsError ? hint(this._wcsError) : null,
        h('div', { class: 'btn-row' },
          button('Generate', 'cam-generate', () => app.runCommand('cam.generate'), !s.ops.length, 'Work out the setup\'s toolpaths', { primary: true }),
          button('Simulate', 'cam-simulate', () => app.runCommand('cam.simulate'), !s.ops.length, 'Play the program on the stock'),
          button('Post Process', 'cam-post', () => app.runCommand('cam.post'), !s.ops.length, 'Write the program for the machine')));
      p.show();
      return;
    }
    const st = this.statusOf(op);
    const r = this.paths.get(op.id)?.result;
    const tool = docTool(this.data, op.tool);
    const checks = (r?.warnings || []).map((t, i) => ({ key: `w${i}`, sev: 'warn', text: t }));
    if (st.s === 'error') checks.unshift({ key: 'e', sev: 'error', text: st.words });
    if (st.s === 'stale') checks.unshift({ key: 's', sev: 'warn', text: st.words });
    if (st.s === 'none') checks.unshift({ key: 'n', sev: 'info', text: st.words });
    if (st.s === 'off') checks.unshift({ key: 'o', sev: 'info', text: 'Suppressed: left out of the program' });
    const stats = r?.stats;
    fill(p.body,
      section(op.name.toUpperCase(), infoRows([
        ['Type', OP_WORDS[op.type]], ['Tool', toolWords(tool)],
        ['Time', stats ? clockWords(stats.time) : null, 'Feeds at their feed rates, rapids at the machine\'s rapid rate'],
        ['Cutting', stats?.cutLength ? app.fmtLen(stats.cutLength) : null], ['Rapids', stats?.rapidLength ? app.fmtLen(stats.rapidLength) : null],
        ['Moves', r ? String(r.moves.length) : null],
      ])),
      checks.length ? section('NOTES', checkRows(checks).el) : null,
      h('div', { class: 'btn-row' },
        button('Edit', 'edit', () => app.runCommand('cam.editOp', { op: op.id }), false, 'Edit the operation'),
        button('Generate', 'cam-generate', () => app.runCommand('cam.generate', { ops: [op.id] }), op.suppressed, 'Work out this toolpath again', { primary: st.s !== 'ok' }),
        button('Simulate', 'cam-simulate', () => app.runCommand('cam.simulate', { ops: [op.id] }), op.suppressed, 'Play this operation on the stock')));
    p.show();
  }

  // ------------------------------------------------------------------ the browser
  renderBrowser(B) {
    const app = this.app;
    const menuAt = (e, items) => showMenu(items, { x: e.clientX, y: e.clientY });
    const setups = this.setups();
    B.open.camSetups ??= true;
    B.row({ key: setups.length ? 'camSetups' : undefined, label: 'Setups', icon: 'folder', badge: `(${setups.length})`, onMenu: (e) => menuAt(e, [
      { label: 'New Setup…', icon: 'cam-setup', action: () => app.runCommand('cam.setup') },
      { label: 'New Turning Setup…', icon: 'cam-turn-setup', action: () => app.runCommand('cam.setupTurn') },
    ]) });
    if (!setups.length || !B.open.camSetups) return;
    for (const s of setups) {
      const key = `camSetup_${s.id}`;
      B.open[key] ??= true;
      const row = B.row({
        depth: 1, key: s.ops.length ? key : undefined, label: s.name, icon: s.kind === 'turn' ? 'cam-turn-setup' : 'cam-setup', badge: `(${s.ops.length})`,
        onClick: () => this.pickSetup(s.id),
        onDbl: () => app.runCommand('cam.editSetup', { setup: s.id }),
        onMenu: (e) => menuAt(e, [
          { label: 'Edit Setup…', icon: 'edit', action: () => app.runCommand('cam.editSetup', { setup: s.id }) },
          { label: 'Generate', icon: 'cam-generate', action: () => app.runCommand('cam.generate', { setup: s.id }) },
          { label: 'Simulate', icon: 'cam-simulate', action: () => app.runCommand('cam.simulate', { setup: s.id }) },
          { label: 'Post Process…', icon: 'cam-post', action: () => app.runCommand('cam.post', { setup: s.id }) },
          { label: 'Setup Sheet', icon: 'cam-sheet', action: () => app.runCommand('cam.sheet', { setup: s.id }) },
          { sep: true },
          { label: 'Delete', icon: 'delete', action: () => removeSetup(app, s.id) },
        ]),
      });
      row.title = `${machineOf(s.machine, s.kind).name}`;
      if (s.id === this.setup()?.id && !this.picked) row.classList.add('selected');
      if (!B.open[key]) continue;
      s.ops.forEach((op, i) => {
        const st = this.statusOf(op);
        const r = this.paths.get(op.id)?.result;
        const orow = B.row({
          depth: 2, label: op.name, icon: OP_ICON[op.type] || 'cam-pocket', badge: r && !st.s.match(/off|stale/) ? clockWords(r.stats?.time) : undefined,
          status: st.s === 'error' ? 'error' : st.s === 'warn' || st.s === 'stale' ? 'warn' : undefined,
          onClick: () => this.pickOp(op.id),
          onDbl: () => app.runCommand('cam.editOp', { op: op.id }),
          onMenu: (e) => menuAt(e, [
            { label: 'Edit…', icon: 'edit', action: () => app.runCommand('cam.editOp', { op: op.id }) },
            { label: 'Generate', icon: 'cam-generate', disabled: op.suppressed, action: () => app.runCommand('cam.generate', { ops: [op.id] }) },
            { label: 'Simulate', icon: 'cam-simulate', disabled: op.suppressed, action: () => app.runCommand('cam.simulate', { ops: [op.id] }) },
            { label: op.suppressed ? 'Unsuppress' : 'Suppress', icon: op.suppressed ? 'eye' : 'eye-off', action: () => setSuppressed(app, [op.id], !op.suppressed) },
            { sep: true },
            { label: 'Move Up', icon: 'chevron-up', disabled: i === 0, action: () => moveOp(app, op.id, -1) },
            { label: 'Move Down', icon: 'chevron-down', disabled: i === s.ops.length - 1, action: () => moveOp(app, op.id, 1) },
            { sep: true },
            { label: 'Delete', icon: 'delete', action: () => { removeOps(app, [op.id]); if (this.picked === op.id) this.picked = null; } },
          ]),
        });
        orow.title = `${OP_WORDS[op.type]} · ${toolWords(docTool(this.data, op.tool))} · ${st.words}`;
        if (op.suppressed) orow.classList.add('cam-off');
        if (op.id === this.picked) orow.classList.add('selected');
      });
    }
  }

  // ------------------------------------------------------------------ SIMULATE
  /** Play a setup's program (or some of its operations) on its stock: the tool, its holder, the stock cut away. */
  async simulate(setupId, opIds = null) {
    const app = this.app;
    const s = setupOf(this.data, setupId) || this.setup();
    if (!s) throw new Error('No setup to simulate');
    this.closeSim();
    this.current = s.id;
    const items = (await programOf(app, s.id)).filter((it) => !opIds || opIds.includes(it.op.id));
    if (!items.length) throw new Error('Nothing to simulate: the setup has no toolpath');
    const { ctx, sn } = await setupContext(app, s);
    const machine = machineOf(s.machine, s.kind);
    const lathe = s.kind === 'turn';
    const program = simProgram(items, { lathe });
    const tl = timeline(program, machine, { lathe });
    const engine = lathe ? new TurnSim(ctx, machine) : new MillSim(ctx, machine, sn.place);
    const sim = { setupId: s.id, items, program, tl, engine, ctx, lathe, showPath: true, showTool: true, hideStock: true, player: new Player(), done: false, compare: null };
    this.sim = sim;
    this.panel?.hide();
    sim.group = new THREE.Group();
    this.root.add(sim.group);
    sim.stockMesh = null;
    sim.toolMesh = this.toolMesh(items[0].tool, lathe);
    sim.group.add(sim.toolMesh);
    this.noPicks();
    sim.player.load({ duration: tl.duration, label: 'Program', speeds: [1, 4, 16, 64], speed: 16, marks: this.opMarks(tl), apply: (t) => this.simAt(t) });
    sim.offs = [sim.player.on('time', () => this.syncSim()), sim.player.on('state', () => this.syncSim()), sim.player.on('end', () => this.simEnded())];
    await this.draw();
    this.root.add(sim.group);
    this.showSimPanel();
    this.simAt(0);
    return sim;
  }
  opMarks(tl) {
    const marks = [];
    let last = -1;
    for (const st of tl.steps) if (st.i !== last) { marks.push({ t: st.t0, label: this.sim?.items?.[st.i]?.name || '' }); last = st.i; }
    return marks;
  }
  /** Run the stock up to time t and put the tool where it is then. */
  simAt(t) {
    const sim = this.sim;
    if (!sim) return;
    sim.engine.run(sim.tl, sim.program, { upTo: t });
    const k = Math.max(0, sim.engine.done - 1);
    const step = sim.tl.steps[Math.min(sim.engine.done, sim.tl.steps.length - 1)];
    let p = step ? [step.from[0], step.from[1], step.from[2]] : [0, 0, 0];
    if (step && t >= step.t0 && step.t1 > step.t0) {
      const f = Math.min(1, (t - step.t0) / (step.t1 - step.t0));
      const pts = movePoints(step.from, { ...step.m, y: step.m.y ?? 0 }, 0.05);
      const q = pts[Math.min(pts.length - 1, Math.floor(f * pts.length))];
      if (q) p = q;
    }
    const opI = step ? step.i : sim.tl.steps[k]?.i ?? 0;
    if (sim.toolOp !== opI) { sim.toolOp = opI; sim.group.remove(sim.toolMesh); sim.toolMesh = this.toolMesh(sim.program[opI].tool, sim.lathe); sim.group.add(sim.toolMesh); this.noPicks(); }
    sim.toolMesh.position.set(sim.lathe ? p[0] : p[0], sim.lathe ? 0 : p[1], p[2]);
    sim.toolMesh.visible = sim.showTool;
    sim.now = { op: opI, p };
    this.drawStock();
    this.vp.requestRender();
  }
  toolMesh(tool, lathe) {
    const g = new THREE.Group();
    const toolMat = new THREE.MeshStandardMaterial({ color: COLORS.tooling, metalness: 0.4, roughness: 0.5 });
    const holderMat = new THREE.MeshStandardMaterial({ color: COLORS.machineDark, metalness: 0.3, roughness: 0.6, transparent: true, opacity: 0.85 });
    if (lathe) {
      const w = tool?.width || (tool?.noseR || 0.03) * 6, d = tool?.type === 'ldrill' ? tool.d || 0.25 : 0.1;
      if (tool?.type === 'ldrill') {
        const c = new THREE.Mesh(new THREE.CylinderGeometry(d / 2, d / 2, 2, 20).rotateX(Math.PI / 2).translate(0, 0, 1), toolMat);
        g.add(c);
      } else {
        const ins = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.15, w), 0.12, Math.max(0.08, w)).translate(Math.max(0.15, w) / 2, 0, tool?.type === 'groove' || tool?.type === 'part' ? -w / 2 : w / 2), toolMat);
        const bar = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.5, 0.5).translate(0.75 + Math.max(0.15, w), 0, 0.25), holderMat);
        g.add(ins, bar);
      }
      return g;
    }
    const r = (tool?.d || 0.25) / 2, fl = tool?.fluteLen || 1, so = tool?.stickout || 2;
    const cut = new THREE.Mesh(new THREE.CylinderGeometry(r, tool?.type === 'drill' || tool?.type === 'spot' || tool?.type === 'chamfer' ? Math.max(0.005, tool.tipD / 2 || 0.005) : r, fl, 24).rotateX(Math.PI / 2).translate(0, 0, fl / 2), toolMat);
    const shank = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.95, r * 0.95, Math.max(0.01, so - fl), 20).rotateX(Math.PI / 2).translate(0, 0, fl + (so - fl) / 2), toolMat);
    const hl = tool?.holder?.len || 2, hr = (tool?.holder?.d || 1.5) / 2;
    const holder = new THREE.Mesh(new THREE.CylinderGeometry(hr, hr, hl, 28).rotateX(Math.PI / 2).translate(0, 0, so + hl / 2), holderMat);
    g.add(cut, shank, holder);
    return g;
  }
  /** The stock as it stands: a mill's height map as a surface, a lathe's bar turned round its axis. */
  drawStock() {
    const sim = this.sim;
    if (!sim) return;
    if (sim.stockMesh) { sim.group.remove(sim.stockMesh); sim.stockMesh.geometry.dispose(); }
    const mat = sim.stockMat || (sim.stockMat = new THREE.MeshStandardMaterial({ color: COLORS.stock, metalness: 0.2, roughness: 0.7, side: THREE.DoubleSide, flatShading: false }));
    let geo;
    if (sim.lathe) {
      const e = sim.engine;
      const step = Math.max(1, Math.floor(e.n / 500));
      const pts = [new THREE.Vector2(0, e.z0)];
      for (let k = 0; k < e.n; k += step) { const z = e.z0 + k * e.dz; if (e.parted !== null && z < e.parted) continue; pts.push(new THREE.Vector2(Math.max(0.0005, e.R[k]), z)); }
      pts.push(new THREE.Vector2(0, e.z0 + (e.n - 1) * e.dz));
      geo = new THREE.LatheGeometry(pts, 48).rotateX(Math.PI / 2);
      const [ax, ay] = sim.ctx.turn.axis;
      geo.translate(ax, ay, 0);
    } else {
      const { g } = sim.ctx;
      const S = sim.engine.S, S0 = sim.ctx.S0;
      const sb = sim.ctx.stock.box;
      const i0 = Math.max(0, Math.floor((sb.x0 - g.x0) / g.res)), i1 = Math.min(g.nx - 1, Math.ceil((sb.x1 - g.x0) / g.res));
      const j0 = Math.max(0, Math.floor((sb.y0 - g.y0) / g.res)), j1 = Math.min(g.ny - 1, Math.ceil((sb.y1 - g.y0) / g.res));
      const st = Math.max(1, Math.ceil(Math.max(i1 - i0, j1 - j0) / 260));
      const nx = Math.floor((i1 - i0) / st) + 1, ny = Math.floor((j1 - j0) / st) + 1;
      const pos = new Float32Array(nx * ny * 3);
      const idx = [];
      for (let b = 0; b < ny; b++) for (let a = 0; a < nx; a++) {
        const i = i0 + a * st, j = j0 + b * st, k = j * g.nx + i;
        const v = (b * nx + a) * 3;
        pos[v] = g.x0 + (i + 0.5) * g.res; pos[v + 1] = g.y0 + (j + 0.5) * g.res;
        pos[v + 2] = S0[k] > NONE / 2 ? Math.max(S[k], sb.z0) : NaN;
      }
      for (let b = 0; b < ny - 1; b++) for (let a = 0; a < nx - 1; a++) {
        const q = b * nx + a, ok = (v) => Number.isFinite(pos[v * 3 + 2]);
        if (ok(q) && ok(q + 1) && ok(q + nx) && ok(q + nx + 1)) idx.push(q, q + 1, q + nx + 1, q, q + nx + 1, q + nx);
      }
      for (let v = 2; v < pos.length; v += 3) if (!Number.isFinite(pos[v])) pos[v] = sb.z0;
      geo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
    }
    sim.stockMesh = new THREE.Mesh(geo, mat);
    sim.stockMesh.name = 'cam-sim-stock';
    sim.stockMesh.visible = sim.hideStock;
    sim.group.add(sim.stockMesh);
    this.noPicks();
  }
  simEnded() {
    const sim = this.sim;
    if (!sim) return;
    sim.done = true;
    const leave = Math.min(...sim.items.map((i) => i.P?.leaveA ?? 0), Infinity);
    const minR = cornerReach(sim.items, sim.lathe);
    sim.compare = sim.lathe
      ? compareTurn(sim.ctx, sim.engine, { leave: Number.isFinite(leave) ? leave : 0, skip: sim.items.filter((i) => i.type === 'tthread' && i.info?.zone).map((i) => i.info.zone), wall: minR })
      : compareMill(sim.ctx, sim.engine.S, { leave: Number.isFinite(leave) ? leave : 0, wall: minR + sim.ctx.g.res, Sg: sim.engine.Sg });
    this.showSimPanel();
  }
  syncSim() {
    const sim = this.sim;
    if (!sim?.status) return;
    const name = sim.items[sim.now?.op ?? 0]?.name || '';
    sim.status.textContent = `${clock(sim.player.t)} / ${clock(sim.player.duration)} · ${name.toLowerCase()}`;
    if (sim.playBtn) { sim.playBtn.lastChild.textContent = sim.player.playing ? 'Pause' : 'Run'; }
  }
  showSimPanel() {
    const app = this.app;
    const sim = this.sim;
    if (!sim) return;
    if (!sim.panel) sim.panel = shopPanel(app, { id: 'cam-simulate', title: 'SIMULATE', key: 'cam-simulate', minW: 280, minH: 220, onClose: () => this.closeSim() });
    const p = sim.panel;
    const ev = sim.engine.events;
    const checks = ev.map((e, i) => ({ key: `e${i}`, sev: e.kind === 'shank' ? 'warn' : 'error', text: `${sim.items[e.op]?.name || ''}: ${e.text} (${clock(e.t)})`, t: e.t }));
    const c = sim.compare;
    // the verdict and the stock-left numbers say the same: a stock cut under the model is never "no collisions"
    if (c && !sim.lathe && c.maxGouge > c.tol && !ev.some((e) => e.kind === 'gouge')) checks.push({ key: 'g', sev: 'error', text: `The stock is cut ${decimalInches(c.maxGouge)} below the model (Most gouged)` });
    if (c && sim.lathe && c.maxUnder > c.tol && !ev.some((e) => e.kind === 'gouge')) checks.push({ key: 'g', sev: 'error', text: `The bar is cut ${decimalInches(c.maxUnder)} under the model (Most cut under)` });
    if (sim.done && !checks.length) checks.push({ key: 'ok', sev: 'ok', text: 'No collisions, no cuts into the model, no rapids into the stock, every move in the machine\'s travel' });
    const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}%` : '-');
    sim.status = h('span', { class: 'bs-where' });
    sim.playBtn = button(sim.player.playing ? 'Pause' : 'Run', 'tl-play', () => sim.player.toggle(), false, 'Play the program (Space)', { primary: true });
    const speed = speedSeg([1, 4, 16, 64], sim.player.speed, (k) => sim.player.setSpeed(k));
    const toggle = (label, key) => { const cb = h('input', { type: 'checkbox' }); cb.checked = !!sim[key]; cb.onchange = () => { sim[key] = cb.checked; this.draw().then(() => { this.root.add(sim.group); this.simAt(sim.player.t); }); }; return h('label', { class: 'chk' }, cb, h('span', null, label)); };
    fill(p.body,
      section('PROGRAM', infoRows([
        ['Setup', setupOf(this.data, sim.setupId)?.name], ['Operations', String(sim.items.length)], ['Tools', String(new Set(sim.items.map((i) => i.tool.number)).size)],
        ['Cycle time', clockWords(sim.tl.duration), 'Feeds at their rates, rapids at the machine\'s rapid rate, its tool changes'],
      ])),
      section('SHOW', h('div', { class: 'cam-shows' }, toggle('Stock', 'hideStock'), toggle('Tool', 'showTool'), toggle('Toolpath', 'showPath'))),
      checks.length ? section('CHECKS', checkRows(checks, { onPick: (ck) => { if (ck?.t !== undefined) sim.player.seek(ck.t); } }).el) : hint('Run the program: collisions, rapids into the stock and moves past the machine\'s travel are listed here.'),
      c ? section('STOCK LEFT', infoRows(sim.lathe ? [
        ['Within ±0.002"', pct(c.within, c.samples), `${c.samples} points along the part, every 0.002"`],
        ['Away from shoulders', pct(c.withinAway, c.samplesAway), 'Leaving out the inside corners the nose radius rounds'],
        ['Most left over', decimalInches(c.maxOver)], ['Most cut under', decimalInches(c.maxUnder)], ['Parted off', c.parted !== null ? 'Yes' : 'No'],
      ] : [
        ['Within ±0.002"', pct(c.within, c.samples), `${c.samples} points, one in every cell of the stock`],
        ['Away from walls', pct(c.withinAway, c.samplesAway), 'Leaving out the inside corners a round tool cannot reach'],
        ['Most left over', decimalInches(c.maxOver)], ['Most gouged', decimalInches(c.maxGouge)],
      ])) : null,
      runSection(h('div', { class: 'btn-row' }, sim.playBtn,
        button('Step', 'tl-next', () => sim.player.next(), false, 'To the next operation (→)'),
        button('Stop', 'shop-stop', () => sim.player.first(), false, 'Stop and go back to the start'), speed.el), sim.status),
    );
    p.show();
    this.syncSim();
  }
  closeSim() {
    const sim = this.sim;
    if (!sim) return;
    sim.player.pause();
    for (const off of sim.offs || []) off?.();
    this.root.remove(sim.group);
    sim.group.traverse((o) => { o.geometry?.dispose(); });
    sim.panel?.el.remove();
    this.sim = null;
    if (this.active) this.refresh();
  }
  key(e) {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'g' && !this.app.command) { this.app.runCommand('cam.generate'); return true; }
    if (!this.sim) return false;
    if (e.key === ' ' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) { this.sim.player.toggle(); return true; }
    if (e.key === 'ArrowRight') { this.sim.player.next(); return true; }
    if (e.key === 'ArrowLeft') { this.sim.player.prev(); return true; }
    if (e.key === 'Escape') { this.closeSim(); return true; }
    return false;
  }
}

/** A canned cycle's strokes for drawing (rapid down to R, feed to the bottom, out). */
function cycleLines(c) {
  return [{ k: 'rapid', x: c.x, y: c.y, z: c.r }, { k: 'feed', x: c.x, y: c.y, z: c.z, f: 'plunge' }, { k: 'rapid', x: c.x, y: c.y, z: c.ret === 'initial' ? c.retract ?? c.r : c.r }];
}
export { isTurnOp };
