// SOLID > INSERT > Parts Library (0.95.0): the parts library as tiles you drag onto the model. A Close-only command
// dialog like MODIFY > Appearance (src/commands/appearance.js): LIBRARY with a search and a folder for each group of
// the library (src/parts/catalog.js PART_GROUPS), a tile for each kind of part with its side view (Insert Part's own
// drawing, src/commands/parts.js drawPart). A tile dropped on a round hole edge, a hole wall, a flat face or a sketch
// point places that part there as one Insert Part feature (one undo step): screws and rivets dropped on a hole edge or
// a hole wall fit themselves to it (Fit to Hole); let go over empty canvas (nothing it can seat on) it goes in free where
// the pointer's ray meets the ground (0.107.0), and Move/Copy takes it from there; a part found by its size in the search goes in at that size. Enter or
// a double-click on a tile opens Insert Part with the part chosen (the way to place it without a mouse, and to set its
// size, length and stack); right-click shows the same. Change a dropped part by double-clicking it in the timeline.
import { CommandDialog } from '../ui/dialog.js';
import { h, iconEl, showMenu, toast } from '../ui/dom.js';
import { pick } from '../view/picking.js';
import { uid } from '../core/events.js';
import * as THREE from 'three';
import { pickSketchPoint } from './feature.js';
import { drawPart, isRoundEdge, FIT_FAMILIES } from './parts.js';
import { caption } from './appearance.js';
import { PART_FAMILIES, PART_GROUPS, partFamily, normalizeSpec, partGeom, partName, searchParts, STRUT, HANGERS, sizeWords, insertPn, fracName } from '../parts/catalog.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const DRAG_PX = 4;             // travel before a press on a tile is a drag
const EDGE_FACE = new Set(['edge', 'face']);
const FACE = new Set(['face']);
const FACE_TYPES = new Set(['PLANE', 'CYLINDRE']); // a flat face, or a hole's wall (the kernel's names: replicad's geomType)

/** The library's remembered state (open folders): app.prefs.partsLibrary. */
const libPrefs = (app) => {
  const a = app.prefs.partsLibrary;
  if (!a || typeof a !== 'object' || Array.isArray(a)) app.prefs.partsLibrary = { open: [PART_GROUPS[0]] };
  return app.prefs.partsLibrary;
};

/**
 * A tile's name the way Appearance writes "Powder Coat - Safety Red": the kind on the first line, what tells it from its
 * neighbours below ("Flat Washer" / "(SAE)"; a size found by the search: "3/8-16 Hex Nut" / "Grade 5 zinc").
 */
function tileCaption(it) {
  const name = it.name;
  // a strut or hanger part the search found: its part number, then what tells it apart ("P1546" / "2-hole 45° bend",
  // "67SS-3/8" / "3/8 rod, 7/8 flange"; a continuous insert's length's part number and its length: "B22-I-24" / "24 long")
  if (it.sized && (STRUT.has(it.family) || HANGERS.has(it.family)) && it.spec?.size) {
    const insert = it.family === 'concrete_insert';
    const pn = (insert && insertPn(it.spec)) || it.spec.size;
    return caption(`${pn} ${insert ? `${fracName(it.spec.length)} long` : sizeWords(it.family, it.spec.size, true)}`, pn.length, ' ');
  }
  const c = name.indexOf(', ');
  if (c > 0) return caption(name, c, ', ');
  const p = name.lastIndexOf(' (');
  return caption(name, p > 0 && name.endsWith(')') ? p : -1, ' ');
}

/** A part's side view as a small SVG (the picker's drawing, viewBox 0 0 168 168). */
function partPicture(spec) {
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('viewBox', '0 0 168 168');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('pt-pic');
  try { drawPart(svg, partGeom(spec)); } catch { /* a size the drawing cannot show: the empty square */ }
  return svg;
}

export class PartsLibraryCmd {
  constructor(app) {
    this.app = app;
    this.id = 'part.library';
    this.def = { id: 'part.library', label: 'Parts Library' };
    // the dialog keeps working on the design while it is open: Ctrl+Z takes back its last drop (App.undo)
    this.keepsUndo = true;
    this.picked = null;
    this.drag = null;
    this.hint = 'Drag a part onto a hole, a face, a sketch point or the empty canvas';
  }

  start() {
    const app = this.app;
    this.dlg = new CommandDialog(app, { title: 'PARTS LIBRARY', icon: 'parts-library', okLabel: 'Close', onOK: () => this.cleanup(), onCancel: () => this.cleanup() });
    const d = this.dlg;
    d.cancelBtn.style.display = 'none';
    // the library's list scrolls on its own and takes the room left (the Appearance library's group and list)
    d.group('LIBRARY').el.classList.add('ap-libgroup');
    this.search = h('input', { class: 'inp', placeholder: 'Search', spellcheck: 'false', 'aria-label': 'Search parts' });
    let searchTimer = null;
    this.search.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => this.render(), 120); });
    this.search.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.search.value) { e.preventDefault(); e.stopPropagation(); this.search.value = ''; this.render(); } });
    d.custom(h('div', { class: 'ap-search' }, iconEl('search'), this.search));
    this.body = h('div', { class: 'ap-lib' });
    d.custom(this.body).classList.add('ap-librow');
    d.endGroup();
    app.setCommand(this);
    app.updateHint();
    d.refresh();
    this.render();
  }

  cancel() { this.cleanup(); }

  // ------------------------------------------------------------------ the library
  /** What the library shows: the folders (groups) with a tile per kind of part, or what the search finds. */
  render() {
    const q = this.search.value.trim();
    const out = [];
    const grid = (tiles) => h('div', { class: 'ap-grid ap-sub' }, tiles);
    if (q) {
      // kinds of part whose name, group or standard has the words; then parts found by their size (a kind the words
      // narrow to some of its parts shows those parts: "b-line beam clamp" is B-Line's beam clamps, not the kind)
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      const { matches, refused } = searchParts(q, { limit: 12 });
      const found = new Set(matches.filter((m) => !m.notes?.length).map((m) => m.spec.family));
      const kinds = PART_FAMILIES.filter((f) => !found.has(f.id) && words.every((w) => `${f.label} ${f.group} ${f.standard}`.toLowerCase().includes(w)));
      const sized = matches.filter((m) => !m.notes?.length && !kinds.some((f) => f.id === m.spec.family));
      const tiles = [...kinds.map((f) => this.tile({ family: f.id, name: f.label, spec: normalizeSpec({ family: f.id }) })), ...sized.map((m) => this.tile({ family: m.spec.family, name: m.name, spec: m.spec, sized: true }))];
      // a part the library does not have yet says so ("The parts library has no P2898-62 yet: ..."), as find_part does
      const none = refused ? `${refused[0].toUpperCase()}${refused.slice(1)}.` : `No part matches "${q}".`;
      out.push(tiles.length ? h('div', { class: 'ap-grid' }, tiles) : h('div', { class: 'ap-empty' }, none));
    } else {
      for (const g of PART_GROUPS) {
        const fams = PART_FAMILIES.filter((f) => f.group === g);
        out.push(this.folderRow(g, fams.length));
        if (this.isOpen(g)) out.push(grid(fams.map((f) => this.tile({ family: f.id, name: f.label, spec: normalizeSpec({ family: f.id }) }))));
      }
    }
    this.body.replaceChildren(...out);
  }

  isOpen(group) { const o = libPrefs(this.app).open; return Array.isArray(o) && o.includes(group); }
  toggleFolder(group) {
    const p = libPrefs(this.app);
    const o = Array.isArray(p.open) ? [...p.open] : [];
    const k = o.indexOf(group);
    if (k >= 0) o.splice(k, 1); else o.push(group);
    p.open = o;
    this.app.savePrefs();
    // the row is drawn again: the keys stay on it (Space / Enter fold it back)
    const had = document.activeElement?.dataset?.group === group;
    this.render();
    if (had) this.body.querySelector(`.tree-row[data-group="${CSS.escape(group)}"]`)?.focus();
  }

  /** A library folder: the browser's row pieces (chevron, folder, name, count). */
  folderRow(group, count) {
    const open = this.isOpen(group);
    const r = h('div', { class: 'tree-row ap-folder', tabindex: '0', role: 'button', 'aria-expanded': String(open), dataset: { group }, style: { paddingLeft: '4px' } },
      iconEl(open ? 'chevron-down' : 'chevron-right', 'tw'), iconEl(open ? 'folder-open' : 'folder', 'ti'), h('span', { class: 'tn' }, group), h('span', { class: 'badge' }, `(${count})`));
    r.addEventListener('click', () => this.toggleFolder(group));
    r.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.toggleFolder(group); } });
    return r;
  }

  /** A tile: the part's side view and its name. it: {family, name, spec, sized} (sized: a size the search found). */
  tile(it) {
    const t = h('div', { class: 'ap-sw pt-tile', title: it.name, tabindex: '0', role: 'button', 'aria-label': it.name, dataset: { family: it.family } }, partPicture(it.spec), tileCaption(it));
    t.libPart = it; // (not t.part: that is the element's CSS part list)
    const key = `${it.family}:${it.sized ? partName(it.spec) : ''}`;
    if (this.picked === key) t.classList.add('picked');
    t.addEventListener('pointerdown', (e) => this.press(e, t));
    t.addEventListener('dblclick', () => this.openInsert(it));
    t.addEventListener('contextmenu', (e) => { e.preventDefault(); this.pickTile(t); this.menu(t, e.clientX, e.clientY); });
    // the keys a tile answers stop here: the same Enter reaching the app's own Enter would press OK on the Insert Part it
    // just opened, and since 0.107.0 Insert Part with nothing picked puts the part in free at once
    t.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.openInsert(it); }
      else if (e.key === ' ') { e.preventDefault(); e.stopPropagation(); this.pickTile(t); }
      else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); e.stopPropagation(); this.pickTile(t); const b = t.getBoundingClientRect(); this.menu(t, b.left + b.width / 2, b.bottom - 4); }
    });
    return t;
  }

  pickTile(t) {
    this.picked = `${t.libPart.family}:${t.libPart.sized ? partName(t.libPart.spec) : ''}`;
    for (const x of this.dlg.el.querySelectorAll('.pt-tile.picked')) x.classList.remove('picked');
    t.classList.add('picked');
  }

  menu(t, x, y) {
    showMenu([{ label: 'Insert Part…', icon: 'part-insert', action: () => this.openInsert(t.libPart) }], { x, y });
  }

  /** INSERT > Insert Part with this part chosen (its size, length and stack set there). */
  async openInsert(it) {
    const app = this.app;
    const prev = app.prefs.partSpec || {};
    app.prefs.partSpec = { ...prev, family: it.spec.family, size: it.spec.size, length: it.spec.length, material: it.spec.material, variant: it.spec.variant };
    app.savePrefs();
    this.cleanup();
    await app.runCommand('part.insert');
  }

  // ------------------------------------------------------------------ dragging a tile
  press(e, t) {
    if (e.button !== 0) return;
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
    const ghost = h('div', { class: 'pt-ghost' }, t.querySelector('.pt-pic').cloneNode(true));
    document.body.append(ghost);
    t.classList.add('ap-lifted');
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
   * Where a tile let go here would place its part: a sketch point, a round hole edge, a hole wall or a flat face in the
   * canvas ({kind, item}), or null.
   */
  dropTarget(x, y) {
    const app = this.app, el = document.elementFromPoint(x, y);
    if (!el || el !== app.vp.dom) return null;
    const r = el.getBoundingClientRect(), px = x - r.left, py = y - r.top;
    const sp = pickSketchPoint(app, px, py);
    if (sp) return { kind: 'sketchPoint', item: sp };
    let it = pick(app.vp, px, py, EDGE_FACE);
    // a straight edge is no place for a part: the face under it is
    if (it?.kind === 'edge' && !isRoundEdge(app, it)) it = pick(app.vp, px, py, FACE);
    // (0.107.0) nothing it can seat on under the pointer: the part goes in free - where the pointer is on a face it cannot
    // sit on (a curved face: it lands where it was let go), else on the ground under the pointer
    if (it?.bodyId && it.kind === 'face' && it.faceType && !FACE_TYPES.has(it.faceType)) {
      return { kind: 'free', point: it.p ? it.p.slice(0, 3).map((v) => Math.round(v * 16) / 16 + 0) : this.groundPoint(px, py) };
    }
    if (!it?.bodyId) return { kind: 'free', point: this.groundPoint(px, py) };
    return { kind: it.kind, item: it };
  }

  /**
   * Where the pointer's ray meets the ground (the XY plane, Z = 0), on 1/16"; with the view edge-on to it (or the ray
   * leaving it behind the camera), the plane through the origin that faces the camera.
   */
  groundPoint(px, py) {
    const vp = this.app.vp;
    const ray = vp.ray(px, py);
    let p = null;
    if (Math.abs(ray.direction.z) > 0.02) {
      const t = -ray.origin.z / ray.direction.z;
      if (t > 0) p = ray.at(t, new THREE.Vector3());
    }
    if (!p) p = vp.planePoint(px, py, new THREE.Vector3(0, 0, 0));
    return [p.x, p.y, p.z].map((v) => Math.round(v * 16) / 16 + 0);
  }

  /** The drop target lit: the hole edge or the face (a sketch point lights as the point it is). */
  light(target) {
    const vp = this.app.vp;
    if (!target || target.kind === 'free') { vp.setHover(null); return; }
    const it = target.item;
    vp.setHover(target.kind === 'sketchPoint' ? null : [{ kind: it.kind, bodyId: it.bodyId, i: it.i }]);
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
  /** Let go of the tile in hand (Escape): nothing more happens until the button comes up. */
  cancelDrag() {
    if (this.held) this.held.done = true;
    this.stopDrag();
  }

  async endDrag(x, y) {
    const target = this.dropTarget(x, y);
    const dr = this.stopDrag();
    if (!target) return;
    try {
      await this.place(dr.tile.libPart, target);
    } catch (e) {
      toast(e.message || String(e), 'error');
    }
  }

  /**
   * One Insert Part feature for a drop (one undo step): the part at its family's default size, or the size the search
   * found; a screw or rivet dropped on a hole edge or a hole wall fits itself to the hole (Fit to Hole: a cap screw's or
   * rivet's size and length, a sheet metal screw's length).
   */
  async place(it, target) {
    const app = this.app;
    const fam = partFamily(it.family);
    if (target.kind === 'free') { await this.placeFree(it, target.point); return; }
    const hole = target.kind === 'edge' || (target.kind === 'face' && target.item.faceType === 'CYLINDRE');
    // a threaded rod dropped on a hanger part takes its rod size, a rod coupling dropped on a threaded rod the rod's thread
    // (0.99.0), as a screw dropped on a hole fits it
    const on = target.kind === 'sketchPoint' ? null : app.vp.bodies.get(target.item.bodyId)?.meta?.part;
    const sizesTo = (it.family === 'threaded_rod' && !!on?.rod) || (it.family === 'rod_coupling' && on?.family === 'threaded_rod');
    const fit = !it.sized && ((FIT_FAMILIES.has(it.family) && hole) || sizesTo);
    const t = target.item;
    let at;
    if (target.kind === 'sketchPoint') at = { kind: 'sketchPoint', sketch: t.sketch, id: t.id };
    else {
      const ref = await app.refFor({ kind: t.kind, bodyId: t.bodyId, i: t.i }, undefined, { names: false });
      at = t.kind === 'face' ? { kind: 'face', body: ref.body, sig: ref.sig, p: t.p || null } : { kind: 'edge', body: ref.body, sig: ref.sig };
    }
    const id = uid('part');
    await app.commit('Insert Part', async (doc) => {
      const f = {
        id, type: 'part', name: doc.nextName(fam.label.replace(/\s*\(.*\)$/, '')), spec: { ...it.spec }, fit, stack: null,
        at: [at], flip: false, anchor: true,
      };
      f.angleParam = doc.newParam('0 deg', 'angle', id, 'Part rotation');
      f.offsetParam = doc.newParam('0 in', 'length', id, 'Part offset');
      doc.addFeature(f);
    }, app.doc.marker);
    const st = app.regen.status.get(id);
    if (st?.status === 'error') toast(`Insert Part: ${st.message}`, 'error', 6000);
    // a part that went in with a warning says it too (a beam clamp on a flange thicker than it takes, 0.99.0), as Insert
    // Part's dialog does
    else if (st?.status === 'warn') toast(`Insert Part: ${st.message}`, 'warn', 6000);
  }

  /** (0.107.0) One Insert Part feature, free at a point on the ground, axis +Z, one undo step. */
  async placeFree(it, point) {
    const app = this.app;
    const fam = partFamily(it.family);
    const id = uid('part');
    await app.commit('Insert Part', async (doc) => {
      const at = { kind: 'free', along: '+Z' };
      const f = {
        id, type: 'part', name: doc.nextName(fam.label.replace(/\s*\(.*\)$/, '')), spec: { ...it.spec }, fit: false, stack: null,
        at: [at], flip: false, anchor: false,
      };
      at.xParam = doc.newParam(`${point[0]} in`, 'length', id, 'Part position X');
      at.yParam = doc.newParam(`${point[1]} in`, 'length', id, 'Part position Y');
      at.zParam = doc.newParam(`${point[2]} in`, 'length', id, 'Part position Z');
      f.angleParam = doc.newParam('0 deg', 'angle', id, 'Part rotation');
      f.offsetParam = doc.newParam('0 in', 'length', id, 'Part offset');
      doc.addFeature(f);
    }, app.doc.marker);
    const st = app.regen.status.get(id);
    if (st?.status === 'error') toast(`Insert Part: ${st.message}`, 'error', 6000);
    else if (st?.status === 'warn') toast(`Insert Part: ${st.message}`, 'warn', 6000);
  }

  // ------------------------------------------------------------------ done
  cleanup() {
    this.stopDrag();
    this.app.vp.setHover(null);
    if (this.app.command === this) this.app.endCommand();
    this.dlg?.close();
    this.dlg = null;
  }
}
