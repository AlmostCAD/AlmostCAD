// (c120m) The PRINT workspace's canvas, panel and browser. Two pictures, as with CUT:
//   plate   the printer's bed and build volume with the plate's parts on it, turned and placed (millimeters drawn at
//           their size in the design's inches); a part is picked by a click, dragged across the bed, turned about Z
//           with R (Shift+R back) and taken off the plate with Delete - each change one undo step; once sliced, the
//           layers' paths in colour by kind up to the layer the panel's slider shows
//   design  the design as DESIGN shows it (designLike): Add Parts picks bodies there
// The PRINT panel: the printer and material, the plate, the estimate (time, filament, grams, cost) and the G-code
// check, the layer slider and the legend, the checks, Slice and the exports. The browser lists the plates and their
// parts, the printer and the material.
import * as THREE from 'three';
import { h, showMenu, toast } from '../ui/dom.js';
import { COLORS } from '../view/viewport.js';
import { shopPanel, section, hint, button, infoRows, checkRows, fill } from '../shop/panel.js';
import { printOf, printerOf, materialOf, editPrint, PRINT } from './doc.js';
import { plateParts, slice, sliceKey, checks, movePart, removeParts, designChanged, missingParts } from './actions.js';
import { timeWords } from './gcode.js';
import { placeMesh } from './orient.js';
import { mmAndIn, longWords, weightWords } from './units.js';

export const SETUP_TAB = 'printSetup';
export const PRINT_TAB = 'printPrint';
const MM = 25.4;
const DRAG_PX = 6;
/** The slice preview's colours by path kind (canvas data; the icon set's palette). */
export const PATH_COLORS = { 'wall-outer': 0xf08a24, 'wall-inner': 0xe7b416, solid: 0xd9483b, infill: 0x3aa655, support: 0x2f8fd8, skirt: 0x7a8794, brim: 0x7a8794 };
export const PATH_WORDS = { 'wall-outer': 'Outer wall', 'wall-inner': 'Inner walls', solid: 'Top and bottom', infill: 'Infill', support: 'Supports', skirt: 'Skirt or brim' };
const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;

export class PrintWorkspace {
  constructor(app) {
    this.app = app;
    this.vp = app.vp;
    this.active = false;
    this.show = 'plate';
    this.picked = null;        // a part id
    this.press = null;
    this.sliced = null;        // actions.slice()'s result
    this.slicing = null;       // { stop } while a slice runs
    this.progress = '';
    this.layer = null;         // the last layer shown (null = all)
    this.preview = true;       // the slice's paths shown
    this.found = [];           // the checks
    this.previewParts = null;  // a dialog's preview of the parts (Orientation, Arrange)
    this.overhangPreview = null; // the Supports dialog's angle: the overhanging faces lit
    this.panel = null;
    this.panelClosed = false;
    this.labels = [];
    this.root = new THREE.Group();
    this.root.name = 'print';
    this.root.scale.setScalar(1 / MM);
    this.vp.groups.print.add(this.root);
    this.partMeshes = [];
    const soon = () => { designChanged(); if (this.active) this.refresh(); };
    app.on('regenerated', soon);
    for (const ev of ['docRestored', 'display', 'prefs']) app.on(ev, () => { if (this.active) this.refresh(); });
    for (const ev of ['docLoaded', 'tab']) app.on(ev, () => { this.sliced = null; this.picked = null; designChanged(); if (this.active) this.refresh(); });
  }

  get designLike() { return this.show === 'design'; }
  get stale() { return !!this.sliced && this.sliced.key !== sliceKey(this.app); }

  // ------------------------------------------------------------------ shown or not
  async activate() {
    this.active = true;
    this.app.ui.main.closest('#app')?.classList.add('print-mode');
    await this.setShow(this.show, { first: true });
    this.app.browser.render();
  }
  async deactivate() {
    this.press = null;
    this.showDesign(true);
    this.active = false;
    this.vp.groups.print.visible = false;
    this.clearLabels();
    this.panel?.hide();
    this.app.ui.main.closest('#app')?.classList.remove('print-mode');
    this.app.browser.render();
    this.vp.markSceneDirty();
  }
  viewState() { const nav = this.vp.nav; return { q: nav.quaternion().toArray(), target: nav.target.toArray(), dist: nav.dist, ortho: nav.orthoNow }; }
  /** The design put aside (the plate shown) or back, exactly as it was. */
  showDesign(on) {
    const vp = this.vp;
    if (on) {
      if (this.saved) {
        for (const [g, v] of Object.entries(this.saved.groups)) vp.groups[g].visible = v;
        vp.showGrid = this.saved.grid;
        this.plateView = this.viewState();
        this.app.restoreView(this.saved.view);
        this.saved = null;
      }
      vp.groups.print.visible = false;
    } else {
      if (!this.saved) {
        this.saved = { groups: {}, grid: vp.showGrid, view: this.viewState() };
        for (const g of ['bodies', 'construct', 'sketch', 'trails', 'overlay', 'highlight', 'preview', 'gizmo']) { this.saved.groups[g] = vp.groups[g].visible; vp.groups[g].visible = false; }
        vp.showGrid = false;
      }
      vp.groups.print.visible = true;
    }
    vp.markSceneDirty();
  }
  async setShow(mode, { first = false } = {}) {
    const was = this.show;
    this.show = mode === 'design' ? 'design' : 'plate';
    if (!this.active) return;
    if (this.show === 'design') { this.showDesign(true); this.clearLabels(); this.panel?.hide(); }
    else {
      this.showDesign(false);
      await this.refresh();
      if (this.plateView && (was !== 'plate' || first)) this.app.restoreView(this.plateView); else this.isoView();
    }
    this.app.setSelection([]);
    this.app.refreshToolbarState();
    this.vp.requestRender();
  }
  /** The bed from the front and above, all of it in sight. */
  isoView() {
    this.vp.nav.setView(new THREE.Vector3(0.55, -1, 0.75).normalize(), new THREE.Vector3(0, 0, 1), { instant: true });
    this.vp.markSceneDirty();
    this.vp.updateSceneSphere();
    this.vp.fitAll();
  }

  // ------------------------------------------------------------------ drawing
  clearLabels() { for (const l of this.labels) l.remove(); this.labels = []; }
  clearGroup(g) { for (const c of [...g.children]) { g.remove(c); c.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); } }

  async refresh() {
    if (!this.active || this.show !== 'plate') { this.app.refreshToolbarState(); return; }
    const tok = (this._tok = (this._tok || 0) + 1);
    let parts = [];
    try { parts = await plateParts(this.app); } catch (e) { console.warn('[print]', e); }
    // a dialog's preview: the parts turned or placed as it would leave them (previewParts: [{ id, R, x, y, plate }])
    if (this.previewParts) {
      const P = printOf(this.app.doc.data);
      const meshes = new Map(parts.map((p) => [p.id, p.mesh]));
      parts = parts.map((p) => { const q = this.previewParts.find((r) => r.id === p.id); return q ? { ...p, ...q, placed: placeMesh(meshes.get(p.id), q.R, q.x, q.y) } : p; }).filter((p) => p.plate === P.current);
    }
    if (tok !== this._tok) return;
    this.parts = parts;
    this.draw(parts);
    try { this.found = await checks(this.app, this.stale ? null : this.sliced); } catch { this.found = []; }
    if (tok !== this._tok) return;
    if (!this.panelClosed) this.showPanel(); else this.panel?.hide();
    this.app.refreshToolbarState();
    this.app.browser.render();
    this.vp.requestRender();
  }

  draw(parts) {
    this.clearGroup(this.root);
    this.clearLabels();
    const printer = printerOf(this.app), [bx, by] = printer.bed, bz = printer.height;
    // the bed, its 10 mm grid and the build volume
    const bed = new THREE.Mesh(new THREE.PlaneGeometry(bx, by), new THREE.MeshBasicMaterial({ color: COLORS.stock, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }));
    bed.position.set(bx / 2, by / 2, -0.05);
    bed.userData.noPick = true;
    const grid = [];
    const stepMM = bx > 500 ? 50 : 10;
    for (let x = 0; x <= bx + 1e-6; x += stepMM) grid.push(x, 0, 0, x, by, 0);
    for (let y = 0; y <= by + 1e-6; y += stepMM) grid.push(0, y, 0, bx, y, 0);
    const gl = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(grid, 3)), new THREE.LineBasicMaterial({ color: COLORS.pathTodo, transparent: true, opacity: 0.35 }));
    const vol = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(bx, by, bz)), new THREE.LineBasicMaterial({ color: COLORS.pathTodo }));
    vol.position.set(bx / 2, by / 2, bz / 2);
    this.root.add(bed, gl, vol);
    // the parts (faded while the slice's paths are shown)
    const showPaths = this.sliced && !this.stale && this.preview;
    this.partMeshes = [];
    for (const p of parts) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p.placed.pos, 3));
      g.setIndex(new THREE.BufferAttribute(p.placed.idx instanceof Uint32Array ? p.placed.idx : Uint32Array.from(p.placed.idx), 1));
      g.computeVertexNormals();
      const picked = this.picked === p.id;
      const mat = new THREE.MeshStandardMaterial({ color: picked ? COLORS.selFace : COLORS.body, roughness: 0.6, metalness: 0.05, transparent: !!showPaths, opacity: showPaths ? 0.18 : 1, depthWrite: !showPaths });
      const m = new THREE.Mesh(g, mat);
      m.userData.part = p.id;
      this.root.add(m);
      this.partMeshes.push(m);
    }
    if (showPaths) this.drawPaths();
    if (this.overhangPreview) this.drawOverhangs(parts, this.overhangPreview);
    const box = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(bx / MM, by / MM, bz / MM));
    this.vp.groups.print.userData.box = box;
    this.vp.markSceneDirty();
    this.vp.updateSceneSphere();
  }

  /** The faces that would get supports (leaning past the angle, facing down, off the bed), in the problem red. */
  drawOverhangs(parts, angle) {
    const lim = Math.sin((angle * Math.PI) / 180);
    const arr = [];
    for (const p of parts) {
      const { pos, idx } = p.placed;
      for (let t = 0; t < idx.length; t += 3) {
        const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
        const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
        const nz = ux * vy - uy * vx, L = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, nz);
        if (!(L > 0) || -nz / L <= lim || Math.min(pos[a + 2], pos[b + 2], pos[c + 2]) < 0.05) continue;
        arr.push(pos[a], pos[a + 1], pos[a + 2] - 0.02, pos[b], pos[b + 1], pos[b + 2] - 0.02, pos[c], pos[c + 1], pos[c + 2] - 0.02);
      }
    }
    if (!arr.length) return 0;
    const m = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)), new THREE.MeshBasicMaterial({ color: COLORS.problem, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }));
    m.userData.noPick = true;
    this.root.add(m);
    return arr.length / 9;
  }

  /** The slice's paths, one line set per kind, drawn up to the layer shown. */
  drawPaths() {
    const L = this.sliced.slice.layers;
    const by = {};
    const ends = {};
    for (const t of Object.keys(PATH_COLORS)) { by[t] = []; ends[t] = []; }
    L.forEach((layer) => {
      for (const p of layer.paths) {
        const arr = by[p.type] || by.skirt;
        const pts = p.closed ? [...p.pts, p.pts[0]] : p.pts;
        for (let k = 0; k + 1 < pts.length; k++) arr.push(pts[k][0], pts[k][1], layer.z, pts[k + 1][0], pts[k + 1][1], layer.z);
      }
      for (const t of Object.keys(by)) ends[t].push(by[t].length / 3);
    });
    const n = L.length;
    if (this.layer === null || this.layer >= n) this.layer = n - 1;
    this.pathSets = [];
    for (const [t, arr] of Object.entries(by)) {
      if (!arr.length) continue;
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      const ls = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: PATH_COLORS[t] }));
      ls.userData.noPick = true;
      this.root.add(ls);
      this.pathSets.push({ ls, ends: ends[t] });
    }
    this.showLayer(this.layer);
  }
  showLayer(k) {
    if (!this.pathSets) return;
    this.layer = k;
    for (const s of this.pathSets) s.ls.geometry.setDrawRange(0, s.ends[Math.max(0, Math.min(s.ends.length - 1, k))]);
    this.vp.markSceneDirty();
    this.vp.requestRender();
  }

  // ------------------------------------------------------------------ slicing
  async runSlice() {
    if (this.slicing) return this.sliced;
    const stop = { on: false };
    this.slicing = stop;
    this.progress = 'Slicing…';
    this.showPanel();
    try {
      const r = await slice(this.app, { onProgress: (p) => { this.progress = `${p.stage === 'cut' ? 'Cutting layers' : 'Paths'}: ${Math.round((100 * p.done) / Math.max(1, p.of))}%`; this.updateProgress(); }, stop: () => stop.on });
      if (r) { this.sliced = r; this.layer = null; }
      return r;
    } finally {
      this.slicing = null;
      this.progress = '';
      await this.refresh();
    }
  }
  updateProgress() { const el = this.panel?.el.querySelector('.pr-progress'); if (el) el.textContent = this.progress; }

  // ------------------------------------------------------------------ the panel
  showPanel() {
    if (!this.active || this.show !== 'plate') return;
    const app = this.app;
    if (!this.panel) this.panel = shopPanel(app, { id: 'print-panel', title: 'PRINT', key: 'print-panel', minW: 270, minH: 160, onClose: () => { this.panelClosed = true; } });
    const P = printOf(app.doc.data), printer = printerOf(app), material = materialOf(app);
    const S = P.settings;
    const parts = this.parts || [];
    const mm = (v) => `${Math.round(v * 10) / 10}`;
    const setup = section('SETUP',
      infoRows([
        ['Printer', `${printer.name}${printer.verify ? ' (check its numbers)' : ''}`, `Bed ${app.fmtLen(printer.bed[0] / MM)} x ${app.fmtLen(printer.bed[1] / MM)}, ${app.fmtLen(printer.height / MM)} high (${mm(printer.bed[0])} x ${mm(printer.bed[1])} x ${mm(printer.height)} mm), ${mmAndIn(printer.nozzle)} nozzle`],
        ['Material', material.name, `${material.nozzle} / ${material.bed} deg C, fan ${material.fan}%`],
        ['Plate', P.plates > 1 ? `${P.current + 1} of ${P.plates}` : '1'],
        ['Parts', String(parts.length)],
        ['Layers', `${mmAndIn(S.layer)}, ${S.walls} walls, ${S.infill}% ${S.pattern}`],
        ['Supports', S.supports ? `${S.supportType === 'tree' ? 'Tree' : 'Bar'} past ${S.supportAngle} deg${S.plateOnly ? ', build plate only' : ''}` : 'Off'],
      ]),
      P.plates > 1 ? h('div', { class: 'pr-btns' }, ...Array.from({ length: P.plates }, (_, k) => button(`Plate ${k + 1}`, 'print', () => this.setPlate(k), k === P.current, `Show plate ${k + 1}`))) : null,
    );
    const st = this.sliced && !this.stale ? this.sliced : null;
    const est = st ? st.gcode.stats : null;
    const sliceSec = section('SLICE',
      this.slicing ? h('div', { class: 'pr-progress' }, this.progress) : null,
      this.stale ? h('div', { class: 'pr-stale' }, hint('Out of date: the plate or its settings changed since it was sliced'), button('Slice Again', 'print-slice', () => app.runCommand('print.slice'), !!this.slicing)) : null,
      est ? infoRows([
        ['Time', timeWords(est.timeS), 'Moves at their speeds with the printer\'s acceleration counted'],
        ['Filament', longWords(app, est.filamentMm), `${(est.filamentMm / 1000).toFixed(2)} m of ${material.diameter || 1.75} mm filament`],
        ['Weight', weightWords(est.grams), `${material.density} g/cm³`],
        ['Cost', `$${est.cost.toFixed(2)}`, `$${material.cost} a kilogram`],
        ['Layers', String(est.layers)],
        ['G-code check', est.ok ? `Passed: ${est.loopsClosed} closed loops, no travel without a retract` : est.problems.join('; ')],
      ]) : (!this.slicing && !this.stale ? hint(parts.length ? 'Slice the plate to see its layers, the time and the filament' : 'Add parts to the plate (SETUP > PARTS > Add Parts)') : null),
      h('div', { class: 'pr-btns' },
        button('Slice', 'print-slice', () => app.runCommand('print.slice'), !parts.length || !!this.slicing, 'Slice the plate shown', { primary: !st }),
        this.slicing ? button('Cancel', 'close', () => { this.slicing.on = true; }, false, 'Stop slicing: the plate stays as it is') : null,
        button('Export G-code', 'print-gcode', () => app.runCommand('print.gcode'), !parts.length, 'Write the plate\'s G-code'),
        button('Export 3MF', 'print-3mf', () => app.runCommand('print.3mf'), !parts.length, 'Write the plate as a 3MF project for another slicer')),
    );
    let prev = null;
    if (st) {
      const n = st.slice.layers.length;
      const k = this.layer ?? n - 1;
      const zWords = (z) => `${app.fmtLen(z / MM)} (${z.toFixed(2)} mm)`;
      const label = h('span', { class: 'pr-layer' }, `Layer ${k + 1} of ${n} · z ${zWords(st.slice.layers[k].z)}`);
      const slider = h('input', { type: 'range', class: 'pr-slider', min: '1', max: String(n), value: String(k + 1), 'aria-label': 'Layer shown' });
      slider.oninput = () => { const v = Number(slider.value) - 1; this.showLayer(v); label.textContent = `Layer ${v + 1} of ${n} · z ${zWords(st.slice.layers[v].z)}`; };
      slider.onkeydown = (e) => e.stopPropagation();
      const used = new Set(st.slice.layers.flatMap((l) => l.paths.map((p) => (p.type === 'brim' ? 'skirt' : p.type))));
      prev = section('PREVIEW',
        h('label', { class: 'pr-check' }, Object.assign(h('input', { type: 'checkbox' }), { checked: this.preview, onchange: (e) => { this.preview = e.target.checked; this.draw(this.parts || []); } }), 'Show Layers'),
        slider, label,
        h('div', { class: 'pr-legend' }, ...Object.entries(PATH_WORDS).filter(([t]) => used.has(t)).map(([t, w]) => h('span', { class: 'pr-key' }, h('i', { style: { background: hex(PATH_COLORS[t]) } }), w))));
    }
    const chk = this.found.length ? section('CHECKS', checkRows(this.found, { onPick: (c) => this.pickCheck(c) }).el,
      this.found.some((c) => c.fix === 'split') ? button('Split for Bed', 'print-split', () => app.runCommand('print.split', { part: this.found.find((c) => c.fix === 'split').part }), false, 'Cut the part that is too big in two, with dowel pins') : null) : null;
    fill(this.panel.body, setup, sliceSec, prev, chk);
    if (!this.panel.shown) this.panel.show();
  }
  pickCheck(c) { this.picked = c?.part || null; this.draw(this.parts || []); }
  setPlate(k) { editPrint(this.app, `Show plate ${k + 1}`, (p) => { p.current = Math.max(0, Math.min(p.plates - 1, k)); }); this.refresh(); }

  // ------------------------------------------------------------------ the canvas
  planeAt(x, y) { const ray = this.vp.ray(x, y), out = new THREE.Vector3(); return ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), out) ? out : null; }
  partAt(x, y) {
    const rc = new THREE.Raycaster();
    rc.ray.copy(this.vp.ray(x, y));
    const hit = rc.intersectObjects(this.partMeshes, false)[0];
    return hit ? hit.object.userData.part : null;
  }
  pointerDown(info) {
    if (this.show !== 'plate' || info.button !== 0) return false;
    const id = this.partAt(info.x, info.y);
    const at = this.planeAt(info.x, info.y);
    this.press = { x0: info.x, y0: info.y, id, at, moved: false };
    return !!id;
  }
  pointerMove(info) {
    if (this.show !== 'plate' || !this.press?.id) return false;
    const pr = this.press;
    if (!pr.moved && Math.hypot(info.x - pr.x0, info.y - pr.y0) < DRAG_PX) return true;
    pr.moved = true;
    const at = this.planeAt(info.x, info.y);
    if (!at || !pr.at) return true;
    const m = this.partMeshes.find((x) => x.userData.part === pr.id);
    if (m) { m.position.set((at.x - pr.at.x) * MM, (at.y - pr.at.y) * MM, 0); this.vp.markSceneDirty(); this.vp.requestRender(); }
    return true;
  }
  pointerUp(info) {
    const pr = this.press;
    this.press = null;
    if (this.show !== 'plate' || !pr) return false;
    if (!pr.id) { if (!pr.moved && this.picked) { this.picked = null; this.draw(this.parts || []); this.vp.requestRender(); } return false; }
    if (!pr.moved) { this.picked = this.picked === pr.id ? null : pr.id; this.draw(this.parts || []); this.app.browser.render(); this.vp.requestRender(); return true; }
    const at = this.planeAt(info.x, info.y);
    const part = (this.parts || []).find((p) => p.id === pr.id);
    if (at && pr.at && part) {
      const dx = (at.x - pr.at.x) * MM, dy = (at.y - pr.at.y) * MM;
      this.picked = pr.id;
      // let go past the bed's edge: the part stays on the bed, its edge at the bed's
      movePart(this.app, pr.id, { x: Math.round((part.x + dx) * 10) / 10, y: Math.round((part.y + dy) * 10) / 10, label: `Move ${part.name} on the plate`, keepOn: true }).catch((e) => toast(e.message, 'warn')).finally(() => this.refresh());
      return true;
    }
    this.refresh();
    return true;
  }
  dblclick() { return this.show === 'plate'; }
  rightClick(info) {
    if (this.show !== 'plate') return false;
    const id = this.partAt(info.x, info.y);
    if (!id) return false;
    this.picked = id;
    this.draw(this.parts || []);
    const name = (this.parts || []).find((p) => p.id === id)?.name || 'part';
    showMenu([
      { label: 'Orientation…', icon: 'print-orient', action: () => this.app.runCommand('print.orient', { parts: [id] }) },
      { label: 'Turn 90°', icon: 'print-orient', action: () => movePart(this.app, id, { turn: 90, label: `Turn ${name}`, keepOn: true }).catch((e) => toast(e.message, 'warn')) },
      { label: 'Split for Bed', icon: 'print-split', action: () => this.app.runCommand('print.split', { part: id }) },
      { sep: true },
      { label: 'Remove from Plate', icon: 'delete', action: () => removeParts(this.app, [id]) },
    ], { x: info.e?.clientX ?? info.x, y: info.e?.clientY ?? info.y });
    return true;
  }
  pointerLeave() { return false; }
  key(e) {
    if (this.show !== 'plate' || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key === 'Escape' && this.picked) { this.picked = null; this.draw(this.parts || []); return true; }
    if ((e.key === 'r' || e.key === 'R') && this.picked) { movePart(this.app, this.picked, { turn: e.shiftKey ? -90 : 90, label: 'Turn part on the plate', keepOn: true }).catch((er) => toast(er.message, 'warn')); return true; }
    if (e.key === 'Delete' && this.picked) { try { removeParts(this.app, [this.picked]); } catch (er) { toast(er.message, 'warn'); } this.picked = null; return true; }
    return false;
  }

  // ------------------------------------------------------------------ the browser
  renderBrowser(B) {
    const app = this.app;
    const P = printOf(app.doc.data);
    const menuAt = (e, items) => showMenu(items, { x: e.clientX, y: e.clientY });
    const printer = printerOf(app), material = materialOf(app);
    B.row({ label: printer.name, icon: 'print-printer', onDbl: () => app.runCommand('print.settings'), onMenu: (e) => menuAt(e, [{ label: 'Print Settings…', icon: 'print-printer', action: () => app.runCommand('print.settings') }, { label: 'Printer Profiles…', icon: 'print-printer', action: () => app.runCommand('print.printers') }]) });
    B.row({ label: material.name, icon: 'print-material', onDbl: () => app.runCommand('print.settings'), onMenu: (e) => menuAt(e, [{ label: 'Material Profiles…', icon: 'print-material', action: () => app.runCommand('print.materials') }]) });
    for (let k = 0; k < P.plates; k++) {
      const parts = P.parts.filter((p) => p.plate === k);
      const key = `printPlate${k}`;
      B.open[key] ??= true;
      B.row({ key: parts.length ? key : undefined, label: `Plate ${k + 1}`, icon: 'print-ws', badge: `(${parts.length})`, radio: k === P.current, onClick: () => this.setPlate(k),
        onMenu: (e) => menuAt(e, [{ label: 'Add Parts…', icon: 'print-add', action: () => app.runCommand('print.addParts') }, { label: 'Arrange…', icon: 'print-arrange', action: () => app.runCommand('print.arrange') }]) });
      if (!B.open[key]) continue;
      for (const p of parts) {
        const gone = !app.vp.bodies.has(p.body);
        const name = p.name || app.doc.bodyState?.(p.body)?.name || p.body;
        B.row({ depth: 1, label: name, icon: app.vp.bodies.get(p.body)?.kind === 'mesh' ? 'mesh-body' : 'body', status: gone ? 'warn' : undefined,
          onClick: () => { if (k !== P.current) this.setPlate(k); this.picked = p.id; this.draw(this.parts || []); this.vp.requestRender(); },
          onMenu: (e) => menuAt(e, [
            { label: 'Orientation…', icon: 'print-orient', action: () => app.runCommand('print.orient', { parts: [p.id] }) },
            { label: 'Split for Bed', icon: 'print-split', action: () => app.runCommand('print.split', { part: p.id }) },
            { sep: true },
            { label: 'Remove from Plate', icon: 'delete', action: () => removeParts(app, [p.id]) },
          ]) });
      }
    }
    const gone = missingParts(app);
    if (gone.length) B.row({ label: `${gone.length} part${gone.length === 1 ? '' : 's'} whose body is gone`, icon: 'warning', status: 'warn' });
  }
}

export { PRINT };
