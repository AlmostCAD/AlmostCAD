// The CUT workspace (0.116.0): the design's flat parts nested on sheets and written as cutting programs for the shop's
// tables. Two pictures on the canvas, as the parts are picked and as they are cut:
//   design  the design as DESIGN shows it (designLike): Add Parts picks sheet metal bodies, plate faces and sketch
//           profiles there
//   nest    the nests laid out flat, seen from above: a row per material and thickness, its sheets side by side, each
//           part shaded on its sheet; a part can be dragged, turned (R) or swapped with another, and every move is
//           checked against the part gap and the edge margin before it is kept
// The NEST panel shows the nest picked (its sheets, utilization, what was left over, whether it is out of date) and the
// part picked. The browser lists the parts, the nests and their sheets, and the stock.
//
// What is kept is the design's (doc.data.cut, src/cut/doc.js): every change one undo step (app.editState). The parts'
// outlines are worked out from the design (src/cut/sources.js) whenever it changes; a nest whose parts changed since
// it was made is out of date.
import * as THREE from 'three';
import { h, showMenu, toast } from '../ui/dom.js';
import { COLORS } from '../view/viewport.js';
import { shopPanel, section, hint, button, stepRows, infoRows, checkRows, fill } from '../shop/panel.js';
import { partsOf, nestsOf, staleWhy, followDesign, stockWords, SOURCE_WORDS, GRAIN_WORDS, movePlaced, groupKey, stockPrefs, machineOf, settingsOf, removeParts } from './doc.js';
import { partGeometry } from './sources.js';
import { placePart, shapeOf, loopPoly, partBox, pointInPoly, partArea } from './geom.js';
import { checkPlacement, turnsFor } from './nest.js';

/** (0.118.0) A reason put after a colon: its first letter small, a part's name in it as it is ("on Gusset (2)"). */
export const lowerFirst = (s) => (s ? s[0].toLowerCase() + s.slice(1) : s);

export const CUT = 'cutting';
export const NEST_TAB = 'cutNest';
export const PROGRAM_TAB = 'cutProgram';
const SHEET_GAP = 12;       // inches between sheets laid out side by side, and between the rows of nests
const DRAG_PX = 6;
const SNAP = 1 / 16;        // a dragged part lands on 1/16" (Shift: free)
const SRC_ICON = { flat: 'sm-flat-pattern', face: 'cut-plate', profile: 'cut-profile', dxf: 'cut-dxf' };
const pct = (v) => `${(v * 100).toFixed(1)}%`;

export class CutWorkspace {
  constructor(app) {
    this.app = app;
    this.vp = app.vp;
    this.active = false;
    this.show = 'nest';          // 'nest' | 'design'
    this.geom = new Map();       // part id -> { geom, sig, T, note, error }
    this.geomKey = null;
    this.geomTok = 0;
    this.regenTick = 0;
    this.dxfCache = new Map();
    this.current = null;         // the nest the panel shows (its id)
    this.picked = [];            // [{ nestId, k (sheet), pk (placed index) }]
    this.hover = null;
    this.press = null;
    this.preview = null;         // nest records a Nest dialog shows before OK
    this.items = [];             // what the canvas shows: { nestId, k, pk, shape (in the view), frame }
    this.frames = [];            // { nestId, k, ox, oy, len, h }
    this.labels = [];
    this.panel = null;
    this.panelClosed = false;
    this.root = new THREE.Group();
    this.root.name = 'cut';
    this.vp.groups.cut.add(this.root);
    this.dragGroup = new THREE.Group();
    this.vp.groups.cut.add(this.dragGroup);
    const soon = () => { if (this.active) this.refresh(); };
    // the parts' outlines are worked out again after a design change only while CUT is shown (or when something asks:
    // activate, the tool, a program played from SHOP): editing in DESIGN costs no flat patterns
    app.on('regenerated', () => { this.regenTick++; if (this.active) this.refreshGeometry(); });
    app.on('docLoaded', () => { this.picked = []; this.current = null; this.preview = null; this.geom = new Map(); this.geomKey = null; this.dxfCache.clear(); if (this.active) this.refreshGeometry(); });
    for (const ev of ['display', 'docRestored']) app.on(ev, () => { if (this.active) { this.refreshGeometry(); soon(); } });
    app.on('tab', soon);
    app.on('prefs', soon);
  }

  /** Design picture: picks and selection as DESIGN's. */
  get designLike() { return this.show === 'design'; }
  get data() { return this.app.doc.data; }
  parts() { return partsOf(this.data); }
  nests() { return this.preview || nestsOf(this.data); }
  part(id) { return this.parts().find((p) => p.id === id) || null; }
  nest(id) { return this.nests().find((n) => n.id === id) || null; }
  geomOf = (id) => this.geom.get(id)?.geom || null;
  nameOf = (id) => this.part(id)?.name || 'Part';
  sigMap() { return new Map([...this.geom].map(([id, r]) => [id, r.sig || null])); }
  /** Why a nest is out of date (words), or null. */
  staleOf = (nest) => (this.preview ? null : staleWhy(this.data, nest, this.sigMap()));
  /** A change to the design's cutting data: one undo step. */
  change(label, fn) { this.app.editState(label, (doc) => fn(doc.data)); }

  // ------------------------------------------------------------------ the parts' outlines, from the design
  async refreshGeometry(force = false) {
    const parts = this.parts();
    const key = `${JSON.stringify(parts.map((p) => [p.id, p.src]))}|${this.regenTick}`;
    if (!force && key === this.geomKey) return this.geomDone;
    this.geomKey = key;
    const tok = ++this.geomTok;
    this.geomDone = (async () => {
      const out = new Map();
      for (const p of parts) {
        const r = await partGeometry(this.app, p, { dxfCache: this.dxfCache });
        if (tok !== this.geomTok) return;
        out.set(p.id, r);
      }
      this.geom = out;
      // 0.115.0 fix: a part whose thickness (or a flat pattern's material) is the design's takes it as it is now
      this.followed = followDesign(this.data, out);
      if (this.active) { this.refresh(); this.app.browser.render(); }
    })();
    return this.geomDone;
  }

  // ------------------------------------------------------------------ the workspace shown
  async activate() {
    this.active = true;
    this.app.ui.main.closest('#app')?.classList.add('cut-mode');
    await this.setShow(this.show, { first: true });
    this.refreshGeometry();
    this.app.browser.render();
  }

  async deactivate() {
    this.endPress();
    this.showDesign(true);
    this.active = false;
    this.vp.groups.cut.visible = false;
    this.clearLabels();
    this.panel?.hide();
    this.app.ui.main.closest('#app')?.classList.remove('cut-mode');
    this.app.browser.render();
    this.vp.markSceneDirty();
  }

  viewState() {
    const nav = this.vp.nav;
    return { q: nav.quaternion().toArray(), target: nav.target.toArray(), dist: nav.dist, ortho: nav.orthoNow };
  }

  /** The design put aside (the nest shown) or back. */
  showDesign(on) {
    const vp = this.vp;
    if (on) {
      if (this.saved) {
        for (const [g, v] of Object.entries(this.saved.groups)) vp.groups[g].visible = v;
        vp.showGrid = this.saved.grid;
        this.nestView = this.viewState();
        this.app.restoreView(this.saved.view);
        this.saved = null;
      }
      vp.groups.cut.visible = false;
    } else {
      if (!this.saved) {
        this.saved = { groups: {}, grid: vp.showGrid, view: this.viewState() };
        for (const g of ['bodies', 'construct', 'sketch', 'trails', 'overlay', 'highlight', 'preview', 'gizmo']) { this.saved.groups[g] = vp.groups[g].visible; vp.groups[g].visible = false; }
        vp.showGrid = false;
      }
      vp.groups.cut.visible = true;
    }
    vp.markSceneDirty();
  }

  /** Show the nest or the design. */
  async setShow(mode, { first = false } = {}) {
    const was = this.show;
    this.show = mode === 'design' ? 'design' : 'nest';
    if (!this.active) return;
    if (this.show === 'design') {
      this.showDesign(true);
      this.clearLabels();
      this.panel?.hide();
    } else {
      this.showDesign(false);
      this.refresh();
      if (this.nestView && (was !== 'nest' || first)) this.app.restoreView(this.nestView);
      else this.topView();
    }
    this.app.setSelection([]);
    this.app.refreshToolbarState();
    this.vp.requestRender();
  }

  /** The nests from straight above, all in sight (Home in CUT's nest picture). */
  topView() {
    const nav = this.vp.nav;
    nav.setView(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), { instant: true, face: true });
    this.vp.markSceneDirty();
    this.vp.updateSceneSphere();
    this.vp.fitAll();
  }

  /** Draw again: the nests, the panel. */
  refresh() {
    if (!this.active) return;
    if (this.show === 'nest') {
      this.draw();
      if (!this.panelClosed) this.showPanel(); else this.panel?.hide();
    }
    this.app.refreshToolbarState();
    this.vp.requestRender();
  }

  // ------------------------------------------------------------------ the nests on the canvas
  clearLabels() { for (const l of this.labels) l.remove(); this.labels = []; }

  clearGroup(g) {
    for (const c of [...g.children]) { g.remove(c); c.traverse((o) => { o.geometry?.dispose(); if (o.material && !o.material.shared) o.material.dispose?.(); }); }
  }

  draw() {
    this.clearGroup(this.root);
    this.clearGroup(this.dragGroup);
    this.clearLabels();
    this.items = [];
    this.frames = [];
    const nests = this.nests();
    const picked = new Set(this.picked.map((p) => `${p.nestId}|${p.k}|${p.pk}`));
    const box = new THREE.Box3();
    let oy = 0;
    for (const n of nests) {
      let ox = 0, rowH = 0;
      const stale = this.staleOf(n);
      n.sheets.forEach((sh, k) => {
        const s = sh.stock, len = s.kind === 'coil' ? sh.length : s.w;
        const fr = { nestId: n.id, k, ox, oy: oy - s.h, len, h: s.h, stock: s };
        this.frames.push(fr);
        this.drawSheet(fr);
        sh.placed.forEach((q, pk) => {
          const g = this.geomOf(q.id);
          if (!g) return;
          const placed = placePart(g, q);
          const shape = shapeOf(placePart(g, { x: q.x + fr.ox, y: q.y + fr.oy, a: q.a }));
          const key = `${n.id}|${k}|${pk}`;
          const it = { nestId: n.id, k, pk, id: q.id, shape, frame: fr, placed };
          it.mesh = this.drawPart(shape, picked.has(key) ? 'picked' : this.hover === key ? 'hover' : stale ? 'stale' : 'part');
          this.items.push(it);
        });
        const tag = h('div', { class: 'cut-tag' }, `${stockWords(n.material, n.T, n.gauge)} · Sheet ${k + 1} · ${pct(sh.util)}${stale ? ' · out of date' : ''}`);
        this.labels.push(this.vp.addLabel(tag, new THREE.Vector3(fr.ox, fr.oy + s.h, 0), { dy: -4 }));
        box.expandByPoint(new THREE.Vector3(fr.ox, fr.oy, 0)).expandByPoint(new THREE.Vector3(fr.ox + len, fr.oy + s.h, 0.01));
        ox += len + SHEET_GAP;
        rowH = Math.max(rowH, s.h);
      });
      oy -= rowH + SHEET_GAP * 1.5;
    }
    this.vp.groups.cut.userData.box = box.isEmpty() ? null : box;
    // the sheets drawn now are what the view's clip range and fit take in
    const had = this.drawnBox;
    this.drawnBox = box.isEmpty() ? null : box.clone();
    this.vp.markSceneDirty();
    this.vp.updateSceneSphere();
    // the first nests drawn (or a nest that grew out of sight): seen whole from above
    if (this.drawnBox && (!had || !had.containsBox(this.drawnBox)) && !this.press) this.topView();
  }

  drawSheet(fr) {
    const s = fr.stock;
    const outline = s.outline?.length >= 3 ? s.outline : [[0, 0], [fr.len, 0], [fr.len, s.h], [0, s.h]];
    const pts = outline.map((p) => new THREE.Vector2(p[0] + fr.ox, p[1] + fr.oy));
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(pts)), new THREE.MeshBasicMaterial({ color: COLORS.stock, transparent: true, opacity: 0.35, depthWrite: false }));
    mesh.position.z = -0.02;
    mesh.userData.noPick = true;
    const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p.x, p.y, 0))), new THREE.LineBasicMaterial({ color: COLORS.pathTodo }));
    this.root.add(mesh, line);
  }

  /** A part's shaded metal and its outlines, on the sheet. state: part | stale | hover | picked | bad. */
  drawPart(shape, state, group = this.root) {
    const color = { part: COLORS.bodySheet, stale: COLORS.check, hover: COLORS.hoverFace, picked: COLORS.selFace, bad: COLORS.problem }[state] || COLORS.bodySheet;
    const sh = new THREE.Shape(shape.outer.map((p) => new THREE.Vector2(p[0], p[1])));
    for (const hl of shape.holes) sh.holes.push(new THREE.Path(hl.map((p) => new THREE.Vector2(p[0], p[1]))));
    const g = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(sh), new THREE.MeshBasicMaterial({ color, depthWrite: false }));
    mesh.userData.noPick = true;
    g.add(mesh);
    for (const r of [shape.outer, ...shape.holes]) {
      g.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(r.map((p) => new THREE.Vector3(p[0], p[1], 0.01))), new THREE.LineBasicMaterial({ color: COLORS.edge })));
    }
    group.add(g);
    return g;
  }

  /** The nest picture's point under the pointer (z = 0), or null. */
  planeAt(x, y) {
    const ray = this.vp.ray(x, y), out = new THREE.Vector3();
    return ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), out) ? out : null;
  }

  /** The placed part under the pointer: an item, or null. */
  itemAt(x, y) {
    const p = this.planeAt(x, y);
    if (!p) return null;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i], b = it.shape.box;
      if (p.x < b.x0 || p.x > b.x1 || p.y < b.y0 || p.y > b.y1) continue;
      if (pointInPoly([p.x, p.y], it.shape.outer) && !it.shape.holes.some((hl) => pointInPoly([p.x, p.y], hl))) return it;
    }
    return null;
  }
  keyOf = (it) => `${it.nestId}|${it.k}|${it.pk}`;

  // ------------------------------------------------------------------ the canvas (the nest picture; routed by the App)
  pointerDown(info) {
    if (this.show !== 'nest' || info.button !== 0) return false;
    if (this.preview) return true;
    const it = this.itemAt(info.x, info.y);
    const at = this.planeAt(info.x, info.y);
    this.press = { x0: info.x, y0: info.y, it, at, moved: false, add: info.shift || info.ctrl };
    try { this.vp.dom.setPointerCapture(info.e.pointerId); } catch { /* */ }
    return true;
  }

  pointerMove(info) {
    if (this.show !== 'nest') return false;
    const pr = this.press;
    if (pr) {
      if (!pr.moved && pr.it && Math.hypot(info.x - pr.x0, info.y - pr.y0) > DRAG_PX) this.startDrag(pr);
      if (pr.moved) this.dragTo(info);
      return true;
    }
    const it = this.itemAt(info.x, info.y);
    const key = it ? this.keyOf(it) : null;
    if (key !== this.hover) { this.hover = key; this.draw(); this.vp.requestRender(); }
    return true;
  }

  startDrag(pr) {
    pr.moved = true;
    const it = pr.it;
    if (!this.picked.some((p) => this.keyOf(p) === this.keyOf(it))) this.picked = [{ nestId: it.nestId, k: it.k, pk: it.pk }];
    // the part leaves its place on the sheet while it is dragged: a copy follows the pointer, tinted when it may not land
    it.mesh.visible = false;
    this.clearGroup(this.dragGroup);
    pr.ghost = this.drawPart(it.shape, 'picked', this.dragGroup);
    this.dragGroup.position.set(0, 0, 0.05);
  }

  dragTo(info) {
    const pr = this.press, at = this.planeAt(info.x, info.y);
    if (!at || !pr.at) return;
    const snap = (v) => (info.shift ? v : Math.round(v / SNAP) * SNAP);
    pr.dx = snap(at.x - pr.at.x);
    pr.dy = snap(at.y - pr.at.y);
    this.dragGroup.position.set(pr.dx, pr.dy, 0.05);
    const why = this.dropProblem(pr.it, { dx: pr.dx, dy: pr.dy });
    const want = why ? 'bad' : 'picked';
    if (pr.state !== want) { pr.state = want; this.clearGroup(this.dragGroup); pr.ghost = this.drawPart(pr.it.shape, want, this.dragGroup); }
    this.app.updateHint(why ? `${why}: keep dragging` : 'Release to put it here (Shift: no snapping to 1/16")');
    this.vp.requestRender();
  }

  /** Where a placed part would land (another pose, or moved by dx, dy): the sheet it is on, the problem in words or null. */
  dropProblem(it, { dx = 0, dy = 0, a = null } = {}) {
    const n = this.nest(it.nestId);
    const sh = n?.sheets[it.k];
    if (!sh) return 'That sheet is gone';
    const shapes = sh.placed.map((q, pk) => {
      const g = this.geomOf(q.id);
      if (!g) return null;
      const pose = pk === it.pk ? this.newPose(q, g, { dx, dy, a }) : q;
      return shapeOf(placePart(g, pose));
    });
    if (shapes.some((s) => !s)) return 'Its parts are still being worked out';
    const live = shapes.map((s, i) => [s, i]).filter(([s]) => s);
    const k = live.findIndex(([, i]) => i === it.pk);
    const c = checkPlacement(sh.stock.kind === 'coil' ? { ...sh.stock } : sh.stock, live.map(([s]) => s), k, n.settings || settingsOf(this.data));
    if (!c) return null;
    if (c.kind === 'off') return 'Off the sheet';
    if (c.kind === 'margin') return `Inside the edge margin (${n.settings?.margin ?? 0.125}")`;
    const other = this.nameOf(sh.placed[live[c.other][1]].id);
    return c.kind === 'overlap' ? `On ${other}` : `Closer than the part gap (${n.settings?.gap ?? 0.25}") to ${other}`;
  }

  /** A part's pose moved by (dx, dy), or turned to `a` about its box's centre. */
  newPose(q, g, { dx = 0, dy = 0, a = null }) {
    if (a === null) return { x: q.x + dx, y: q.y + dy, a: q.a };
    const b0 = partBox(placePart(g, q)), b1 = partBox(placePart(g, { x: 0, y: 0, a }));
    return { x: (b0.x0 + b0.x1) / 2 - (b1.x0 + b1.x1) / 2, y: (b0.y0 + b0.y1) / 2 - (b1.y0 + b1.y1) / 2, a: ((a % 360) + 360) % 360 };
  }

  pointerUp(info) {
    const pr = this.press;
    if (!pr) return;
    this.press = null;
    try { this.vp.dom.releasePointerCapture(info.e.pointerId); } catch { /* */ }
    if (pr.moved) {
      this.app.updateHint('');
      this.clearGroup(this.dragGroup);
      const why = this.dropProblem(pr.it, { dx: pr.dx || 0, dy: pr.dy || 0 });
      if (why) { toast(`${why}: put back where it was`, 'warn', 3500); this.draw(); this.vp.requestRender(); return; }
      if (pr.dx || pr.dy) {
        const q = this.nest(pr.it.nestId).sheets[pr.it.k].placed[pr.it.pk];
        this.placeAt(pr.it.nestId, pr.it.k, pr.it.pk, { x: q.x + pr.dx, y: q.y + pr.dy }, `Move ${this.nameOf(q.id)}`);
      } else this.draw();
      return;
    }
    // a click: pick the part (Shift / Ctrl: add or drop it), on empty sheet: nothing picked
    const it = pr.it;
    if (!it) { if (!pr.add) this.pick([]); return; }
    const p = { nestId: it.nestId, k: it.k, pk: it.pk };
    if (pr.add) {
      const has = this.picked.some((x) => this.keyOf(x) === this.keyOf(p));
      this.pick(has ? this.picked.filter((x) => this.keyOf(x) !== this.keyOf(p)) : [...this.picked, p]);
    } else this.pick([p]);
  }

  endPress() {
    const pr = this.press;
    this.press = null;
    if (pr?.moved) { this.clearGroup(this.dragGroup); this.app.updateHint(''); this.draw(); }
  }

  dblclick(info) {
    if (this.show !== 'nest') return false;
    const it = this.itemAt(info.x, info.y);
    if (it && !this.preview) this.app.runCommand('cut.editPart', { edit: it.id });
    return true;
  }

  rightClick(info) {
    const it = this.itemAt(info.x, info.y);
    if (it && !this.picked.some((x) => this.keyOf(x) === this.keyOf(it))) this.pick([{ nestId: it.nestId, k: it.k, pk: it.pk }]);
  }

  pointerLeave() {
    if (!this.press && this.hover) { this.hover = null; this.draw(); this.vp.requestRender(); }
  }

  key(e) {
    if (this.show !== 'nest' || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key === 'Escape') {
      if (this.press?.moved) { this.endPress(); return true; }
      if (this.picked.length) { this.pick([]); return true; }
      return false;
    }
    if ((e.key === 'r' || e.key === 'R') && this.picked.length === 1) { this.rotatePicked(e.shiftKey ? -1 : 1); return true; }
    return false;
  }

  /** Pick placed parts (the panel shows the one picked in full). */
  pick(list) {
    this.picked = list;
    if (list.length) this.current = list[0].nestId;
    this.refresh();
    this.app.browser.render();
  }

  pickedItems() {
    return this.picked.map((p) => {
      const n = this.nest(p.nestId);
      const q = n?.sheets[p.k]?.placed[p.pk];
      return q ? { ...p, q, n } : null;
    }).filter(Boolean);
  }

  // ------------------------------------------------------------------ editing the nest by hand
  /** Turn the picked part by the nest's turn step about its middle (only the turns its rotation rule allows). */
  rotatePicked(dir = 1) {
    const [p] = this.pickedItems();
    if (!p) { toast('Pick a part on a sheet first', 'info'); this.lastWhy = 'no part is picked'; return false; }
    const part = this.part(p.q.id), g = this.geomOf(p.q.id);
    if (!part || !g) { toast('That part is still being worked out', 'info'); this.lastWhy = 'its outline is still being worked out'; return false; }
    const turns = turnsFor(part.grain, p.n.settings?.step ?? 90);
    if (turns.length < 2) { this.lastWhy = `${part.name} keeps its turn: its rotation rule is "${GRAIN_WORDS[part.grain]}"`; toast(this.lastWhy, 'warn', 4000); return false; }
    const now = turns.findIndex((t) => Math.abs(((t - p.q.a) % 360 + 360) % 360) < 1e-6);
    const a = turns[((now < 0 ? 0 : now) + dir + turns.length) % turns.length];
    const pose = this.newPose(p.q, g, { a });
    const why = this.problemAtPose(p, pose);
    if (why) { this.lastWhy = `${part.name} cannot turn there: ${lowerFirst(why)}`; toast(this.lastWhy, 'warn', 4000); return false; }
    this.placeAt(p.nestId, p.k, p.pk, pose, `Rotate ${part.name}`);
    return true;
  }

  /** The problem with a picked part standing at a pose (words) or null. */
  problemAtPose(p, pose) {
    const n = p.n, sh = n.sheets[p.k];
    const shapes = sh.placed.map((q, pk) => shapeOf(placePart(this.geomOf(q.id), pk === p.pk ? pose : q)));
    const c = checkPlacement(sh.stock, shapes, p.pk, n.settings || settingsOf(this.data));
    if (!c) return null;
    if (c.kind === 'off') return 'Off the sheet';
    if (c.kind === 'margin') return 'Inside the edge margin';
    return c.kind === 'overlap' ? `On ${this.nameOf(sh.placed[c.other].id)}` : `Closer than the part gap to ${this.nameOf(sh.placed[c.other].id)}`;
  }

  /** Swap two picked parts: each goes where the other's middle was (on its sheet), keeping its own turn. */
  swapPicked() {
    const ps = this.pickedItems();
    if (ps.length !== 2) { toast('Pick two parts to swap (Shift+click the second)', 'info'); return false; }
    const [A, B] = ps;
    if (A.nestId !== B.nestId) { toast('Both parts must be in the same nest (one material and thickness)', 'warn'); return false; }
    const ga = this.geomOf(A.q.id), gb = this.geomOf(B.q.id);
    if (!ga || !gb) { toast('Those parts are still being worked out', 'info'); return false; }
    const mid = (g, q) => { const b = partBox(placePart(g, q)); return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; };
    const at = (g, q, c) => { const m = mid(g, q); return { x: q.x + c[0] - m[0], y: q.y + c[1] - m[1], a: q.a }; };
    const pa = at(ga, A.q, mid(gb, B.q)), pb = at(gb, B.q, mid(ga, A.q));
    // try it on copies of the two sheets: each part moved to the other's place (and sheet)
    const n = A.n;
    const sheets = n.sheets.map((s) => ({ ...s, placed: s.placed.map((q) => ({ ...q })) }));
    const qa = sheets[A.k].placed[A.pk], qb = sheets[B.k].placed[B.pk];
    sheets[A.k].placed[A.pk] = { ...qb, ...pb };
    sheets[B.k].placed[B.pk] = { ...qa, ...pa };
    for (const [k, pk] of [[A.k, A.pk], [B.k, B.pk]]) {
      const sh = sheets[k];
      const shapes = sh.placed.map((q) => shapeOf(placePart(this.geomOf(q.id), q)));
      const c = checkPlacement(sh.stock, shapes, pk, n.settings || settingsOf(this.data));
      if (c) { toast(`They do not swap: ${this.nameOf(sh.placed[pk].id)} would be ${c.kind === 'off' ? 'off the sheet' : c.kind === 'margin' ? 'inside the edge margin' : c.kind === 'overlap' ? `on ${this.nameOf(sh.placed[c.other].id)}` : `closer than the part gap to ${this.nameOf(sh.placed[c.other].id)}`}`, 'warn', 4500); return false; }
    }
    this.change(`Swap ${this.nameOf(A.q.id)} and ${this.nameOf(B.q.id)}`, (d) => {
      const nn = nestsOf(d).find((x) => x.id === n.id);
      nn.sheets[A.k].placed[A.pk] = sheets[A.k].placed[A.pk];
      nn.sheets[B.k].placed[B.pk] = sheets[B.k].placed[B.pk];
      for (const k of new Set([A.k, B.k])) this.restat(nn.sheets[k]);
      nn.util = nn.sheets.reduce((t, x) => t + x.area, 0) / Math.max(1e-9, nn.sheets.reduce((t, x) => t + x.used, 0));
      nn.edited = true;
    });
    return true;
  }

  /** A sheet's parts area, length (coil: to the separation cut) and utilization again, after parts moved by hand. */
  restat(sh, sepOffset = machineOf(this.app.prefs, 'plasma').sepOffset ?? 0.125) {
    sh.area = sh.placed.reduce((t, q) => t + (this.geomOf(q.id) ? partArea(this.geomOf(q.id)) : 0), 0);
    if (sh.stock.kind === 'coil') {
      const reach = sh.placed.reduce((t, q) => { const g = this.geomOf(q.id); return g ? Math.max(t, partBox(placePart(g, q)).x1) : t; }, 0);
      sh.length = Math.min(sh.stock.w, reach + sepOffset);
      sh.used = sh.length * sh.stock.h;
    }
    sh.util = sh.used > 0 ? sh.area / sh.used : 0;
  }

  /** Keep a part's new pose on its sheet (a drag, a turn, the AI's move): one undo step, the sheet's numbers again. */
  placeAt(nestId, k, pk, pose, label) {
    this.change(label, (d) => {
      movePlaced(d, nestId, k, pk, pose);
      const n = nestsOf(d).find((x) => x.id === nestId);
      this.restat(n.sheets[k]);
      n.util = n.sheets.reduce((t, x) => t + x.area, 0) / Math.max(1e-9, n.sheets.reduce((t, x) => t + x.used, 0));
    });
  }

  // ------------------------------------------------------------------ the NEST panel
  currentNest() {
    const ns = this.nests();
    return ns.find((n) => n.id === this.current) || ns[0] || null;
  }

  showPanel() {
    const app = this.app;
    if (!this.panel) this.panel = shopPanel(app, { id: 'cut-nest', title: 'NEST', key: 'cut-nest', minW: 270, minH: 200, onClose: () => { this.panelClosed = true; } });
    const p = this.panel;
    const parts = this.parts();
    if (!parts.length) {
      fill(p.body, hint('No parts to cut yet. Add flat patterns, plates, sketch profiles or DXF files from the design.'), button('Add Parts', 'cut-add', () => app.runCommand('cut.addParts'), false, 'Add parts to cut', { primary: true }));
      p.show();
      return;
    }
    const n = this.currentNest();
    if (!n) {
      fill(p.body, hint(`${parts.length} part${parts.length === 1 ? '' : 's'} to cut, not nested yet.`), button('Nest', 'cut-nest', () => app.runCommand('cut.nest'), false, 'Nest the parts on sheets', { primary: true }));
      p.show();
      return;
    }
    const stale = this.staleOf(n);
    const placed = n.sheets.reduce((t, s) => t + s.placed.length, 0);
    const leftWords = n.left.map((l) => `${this.nameOf(l.id)} x ${l.count}`).join(', ');
    const steps = n.sheets.map((s, k) => ({ label: `Sheet ${k + 1}: ${s.stock.kind === 'coil' ? `coil, ${(Math.round(s.length * 1000) / 1000)}" long` : s.stock.name}`, icon: 'cut-sheet', badge: pct(s.util), title: `Sheet ${k + 1}: ${s.placed.length} parts, ${pct(s.util)} used` }));
    const list = stepRows(steps, { onPick: (k) => this.focusSheet(n.id, k) });
    const sel = this.pickedItems();
    const one = sel.length === 1 ? sel[0] : null;
    const machine = machineOf(app.prefs, n.machine);
    fill(p.body,
      this.preview ? hint('Preview: OK keeps this nest.') : null,
      stale ? h('div', { class: 'cut-stale' }, hint(`Out of date: ${stale}.`), button('Nest Again', 'cut-renest', () => app.runCommand('cut.renest', { keys: [n.key] }), false, 'Nest this material and thickness again')) : null,
      section(stockWords(n.material, n.T, n.gauge).toUpperCase(), infoRows([
        ['Machine', machine.label],
        ['Sheets', String(n.sheets.length)],
        ['Parts', `${placed} placed${n.left.length ? `, ${n.left.reduce((t, l) => t + l.count, 0)} left over` : ''}`],
        ['Left over', leftWords || null, 'Parts that fit no sheet: add stock, or a bigger size'],
        ['Utilization', pct(n.util), 'The parts\' metal over the sheet used (on coil, the length cut off)'],
        ['Part gap', `${n.settings?.gap ?? '-'}"`],
        ['Edge margin', `${n.settings?.margin ?? '-'}"`],
      ])),
      (n.notes || []).length ? checkRows(n.notes.map((t, i) => ({ key: `n${i}`, sev: 'warn', text: t }))).el : null,
      section('SHEETS', list.el),
      one ? section(this.nameOf(one.q.id).toUpperCase(), infoRows([
        ['Sheet', `${one.k + 1}`],
        ['At', `X ${(Math.round(one.q.x * 1000) / 1000)}", Y ${(Math.round(one.q.y * 1000) / 1000)}"`],
        ['Turned', `${Math.round(one.q.a * 100) / 100}°`],
        ['Rotation', GRAIN_WORDS[this.part(one.q.id)?.grain] || null],
      ]), h('div', { class: 'cut-btns' },
        button('Rotate Part', 'cut-rotate', () => this.rotatePicked(1), !!this.preview, 'Turn it by the nest\'s turn step (R)'),
        button('Part Properties', 'edit', () => app.runCommand('cut.editPart', { edit: one.q.id }), false, 'Its quantity, material and nesting rules'))) : null,
      sel.length === 2 ? h('div', { class: 'cut-btns' }, button('Swap Parts', 'cut-swap', () => this.swapPicked(), !!this.preview, 'Each part goes where the other is')) : null,
      hint('Drag a part to move it (it snaps to 1/16"; Shift: free), R turns it. A move that breaks the part gap or the edge margin is put back.'));
    p.show();
  }

  /** Bring one sheet into view. */
  focusSheet(nestId, k) {
    this.current = nestId;
    const fr = this.frames.find((f) => f.nestId === nestId && f.k === k);
    if (!fr) return;
    const box = new THREE.Box3(new THREE.Vector3(fr.ox, fr.oy, 0), new THREE.Vector3(fr.ox + fr.len, fr.oy + fr.h, 0.01));
    this.vp.fitBox(box);
    this.refresh();
    this.app.browser.render();
  }

  // ------------------------------------------------------------------ the browser
  renderBrowser(B) {
    const app = this.app;
    const menuAt = (e, items) => showMenu(items, { x: e.clientX, y: e.clientY });
    const parts = this.parts();
    B.open.cutParts ??= true;
    B.row({ key: parts.length ? 'cutParts' : undefined, label: 'Parts', icon: 'folder', badge: `(${parts.length})`, onMenu: (e) => menuAt(e, [{ label: 'Add Parts…', icon: 'cut-add', action: () => app.runCommand('cut.addParts') }]) });
    if (parts.length && B.open.cutParts) {
      for (const part of parts) {
        const r = this.geom.get(part.id);
        const status = r?.error ? 'error' : r?.T && Math.abs(r.T - part.T) > 1e-4 ? 'warn' : undefined;
        const row = B.row({
          depth: 1, label: part.name, icon: SRC_ICON[part.src?.kind] || 'cut-part', badge: `x ${part.qty}`, status,
          onClick: () => this.pickPartCopies(part.id),
          onDbl: () => app.runCommand('cut.editPart', { edit: part.id }),
          onMenu: (e) => menuAt(e, [
            { label: 'Part Properties…', icon: 'edit', action: () => app.runCommand('cut.editPart', { edit: part.id }) },
            ...(part.src?.kind === 'flat' ? [{ label: 'Bend Sequence', icon: 'shop-bend', action: () => app.runCommand('cut.bend', { part: part.id }) }] : []),
            { sep: true },
            { label: 'Delete', icon: 'delete', action: () => this.change(`Delete ${part.name}`, (d) => removeParts(d, [part.id])) },
          ]),
        });
        if (r?.error) row.title = `${part.name}: ${r.error}`;
        else if (status === 'warn') row.title = `${part.name}: the design's thickness is ${r.T.toFixed(4)}", the part is cut from ${part.T.toFixed(4)}"`;
        else row.title = `${SOURCE_WORDS[part.src?.kind] || ''} · ${stockWords(part.material, part.T, part.gauge)}`;
      }
    }
    const nests = this.nests();
    B.open.cutNests ??= true;
    B.row({ key: nests.length ? 'cutNests' : undefined, label: 'Nests', icon: 'folder', badge: `(${nests.length})`, onMenu: (e) => menuAt(e, [{ label: 'Nest…', icon: 'cut-nest', action: () => app.runCommand('cut.nest') }]) });
    if (nests.length && B.open.cutNests) {
      for (const n of nests) {
        const key = `cutNest_${n.id}`;
        B.open[key] ??= false;
        const stale = this.staleOf(n);
        const row = B.row({
          depth: 1, key, label: stockWords(n.material, n.T, n.gauge), icon: 'cut-nest', badge: pct(n.util), status: stale ? 'warn' : undefined,
          onClick: () => { this.current = n.id; this.refresh(); app.browser.render(); },
          onMenu: (e) => menuAt(e, [
            { label: 'Nest Again', icon: 'cut-renest', action: () => app.runCommand('cut.renest', { keys: [n.key] }) },
            { label: 'Write Programs…', icon: 'shop-program', action: () => app.runCommand('cut.programs', { nests: [n.id] }) },
            { label: 'Sheet Report…', icon: 'cut-report', action: () => app.runCommand('cut.report', { nests: [n.id] }) },
            { sep: true },
            { label: 'Delete', icon: 'delete', action: () => this.change('Delete Nest', (d) => { d.cut.nests = d.cut.nests.filter((x) => x.id !== n.id); }) },
          ]),
        });
        if (stale) row.title = `Out of date: ${stale}`;
        if (n.id === this.currentNest()?.id && this.show === 'nest') row.classList.add('selected');
        if (!B.open[key]) continue;
        n.sheets.forEach((s, k) => {
          B.row({
            depth: 2, label: `Sheet ${k + 1}: ${s.stock.kind === 'coil' ? `coil ${Math.round(s.length * 10) / 10}"` : s.stock.name}`, icon: 'cut-sheet', badge: pct(s.util),
            onClick: () => { if (this.show !== 'nest') this.setShow('nest'); this.focusSheet(n.id, k); },
            onMenu: (e) => menuAt(e, [
              { label: 'Toolpath Check', icon: 'shop-toolpath', action: () => app.runCommand('cut.toolpath', { nest: n.id, sheet: k }) },
              { label: 'Export Nest DXF…', icon: 'export-dxf', action: () => app.runCommand('cut.exportDxf', { nests: [n.id], sheets: [k] }) },
            ]),
          });
        });
      }
    }
    const st = stockPrefs(app.prefs);
    B.row({ label: 'Stock', icon: 'cut-stock', badge: st.remnants.length ? `${st.remnants.length} remnant${st.remnants.length === 1 ? '' : 's'}` : undefined, onDbl: () => app.runCommand('cut.stock'), onMenu: (e) => menuAt(e, [{ label: 'Stock Library…', icon: 'cut-stock', action: () => app.runCommand('cut.stock') }]) });
  }

  /** Every copy of a part on the sheets, picked (the browser row's click). */
  pickPartCopies(id) {
    const list = [];
    for (const n of this.nests()) n.sheets.forEach((s, k) => s.placed.forEach((q, pk) => { if (q.id === id) list.push({ nestId: n.id, k, pk }); }));
    if (!list.length) { toast(`${this.nameOf(id)} is not on a sheet yet: Nest`, 'info', 2500); return; }
    if (this.show !== 'nest') this.setShow('nest');
    this.pick(list);
  }

  /** The key of the nest made for a part (its material and thickness). */
  keyForPart(p) { return groupKey(p.material, p.T); }

  /** Polygons of a placed part (for tests and the AI's state). */
  placedPoly(nest, k, pk) {
    const q = nest.sheets[k].placed[pk];
    const g = this.geomOf(q.id);
    return g ? loopPoly(placePart(g, q).outer) : null;
  }
}
