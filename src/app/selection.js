// Selection (0.11): the SELECT menu's settings (selection mode, priority, filters, Select Through, Component
// Drag), what a click, a double-click, a right-click, a drawn region or a paint stroke picks, Select Other's lists, the
// selection tools (by name, by size, invert) and selection sets. Installed onto App.prototype like actions.js.
// How picking works: a plain click on the one picked thing keeps it; Shift+click and
// Ctrl+click both add or drop; a click on empty space clears; a double-click picks the component; a right-click picks
// what is under the cursor before the menu opens. The rule is "whole part first": Body Priority is on by default.
import { App, normalizeItem } from './App.js';
import { pick, pickAll } from '../view/picking.js';
import { regionSelect } from '../view/region.js';
import { sameItem } from '../view/viewport.js';
import { toast } from '../ui/dom.js';
import { uid } from '../core/events.js';
import { nameMatcher } from '../core/selectMath.js';

export { nameMatcher };

const P = App.prototype;

/** Selection modes (keys 1 / 2 / 3). */
export const SELECT_MODES = [
  { key: 'window', label: 'Window Selection', icon: 'select-window', hotkey: '1' },
  { key: 'freeform', label: 'Freeform Selection', icon: 'select-freeform', hotkey: '2' },
  { key: 'paint', label: 'Paint Selection', icon: 'select-paint', hotkey: '3' },
];
/** Selection priorities: one at a time, each picking one kind only. */
export const SELECT_PRIORITIES = [
  { key: 'body', label: 'Select Body Priority', icon: 'sel-body', kind: 'body' },
  { key: 'face', label: 'Select Face Priority', icon: 'sel-face', kind: 'face' },
  { key: 'edge', label: 'Select Edge Priority', icon: 'sel-edge', kind: 'edge' },
  { key: 'comp', label: 'Select Component Priority', icon: 'sel-comp', kind: 'comp' },
];
/** Selection filters: the kinds of things JDCAD can pick in the canvas. */
export const SELECT_FILTERS = [
  { key: 'bodies', label: 'Bodies', kinds: ['body'], priority: 'body' },
  { key: 'edges', label: 'Body Edges', kinds: ['edge'], priority: 'edge' },
  { key: 'faces', label: 'Body Faces', kinds: ['face'], priority: 'face' },
  { key: 'vertices', label: 'Body Vertices', kinds: ['vertex'] },
  { key: 'comps', label: 'Components', kinds: ['comp'], priority: 'comp' },
  { key: 'construct', label: 'Construction Geometry', kinds: ['plane', 'axis', 'point'] },
];
export const SELECT_DEFAULTS = {
  mode: 'window', priority: 'body', through: false, compDrag: true,
  filters: Object.fromEntries(SELECT_FILTERS.map((f) => [f.key, true])),
};

/** A component as a selection item. */
export const compItem = (id) => ({ kind: 'comp', comp: id, key: `comp:${id}` });

// ===================================================================== the settings
P.selectOpts = function () {
  const s = this.prefs.select || {};
  return { ...SELECT_DEFAULTS, ...s, filters: { ...SELECT_DEFAULTS.filters, ...(s.filters || {}) } };
};
P.setSelectOpts = function (patch) {
  const cur = this.selectOpts();
  const next = { ...cur, ...patch, filters: { ...cur.filters, ...(patch.filters || {}) } };
  if (next.mode !== cur.mode && !SELECT_MODES.some((m) => m.key === next.mode)) next.mode = cur.mode;
  this.prefs.select = next;
  this.savePrefs?.();
  this.emit('selectOpts', next);
  if (next.mode !== cur.mode) this.renderToolbar();   // the SELECT button shows the mode
  // what the click picks changed: the cursor's light follows
  if (this.pointer && !this.command && !this.sketch) this.updateHover(this.pointer);
  return next;
};
P.setSelectMode = function (mode) { return this.setSelectOpts({ mode }); };
/** A priority on (the others off); the one that is on, off again. */
P.togglePriority = function (key) { return this.setSelectOpts({ priority: this.selectOpts().priority === key ? null : key }); };
/**
 * A filter ticked or cleared. While a priority is on, its kind alone shows ticked: touching a filter turns the priority
 * off and starts from what was shown.
 */
P.setFilter = function (key, on) {
  const o = this.selectOpts();
  const shown = Object.fromEntries(SELECT_FILTERS.map((f) => [f.key, this.filterShown(f.key)]));
  shown[key] = on;
  return this.setSelectOpts({ priority: null, filters: o.priority ? shown : { [key]: on } });
};
P.setAllFilters = function (on) { return this.setSelectOpts({ priority: null, filters: Object.fromEntries(SELECT_FILTERS.map((f) => [f.key, on])) }); };
/** What the filter menu shows ticked. */
P.filterShown = function (key) {
  const o = this.selectOpts();
  if (o.priority) return SELECT_FILTERS.find((f) => f.key === key)?.priority === o.priority;
  return !!o.filters[key];
};

/** The kinds a click picks outside commands: the priority's, else the ticked filters'. */
P.clickKinds = function () {
  const o = this.selectOpts();
  if (o.priority) return new Set([SELECT_PRIORITIES.find((p) => p.key === o.priority)?.kind || 'body']);
  const k = new Set();
  for (const f of SELECT_FILTERS) if (o.filters[f.key]) for (const x of f.kinds) k.add(x);
  return k;
};
/** The kinds a drawn region picks: bodies and faces (never edges or corners) when they are allowed. */
P.regionKinds = function () {
  const k = this.clickKinds();
  const main = new Set([...k].filter((x) => x === 'body' || x === 'face'));
  if (main.size) return main;
  return new Set([...k].filter((x) => x === 'edge' || x === 'vertex' || x === 'comp'));
};

// ===================================================================== clicks
/** What a click outside a command picks at (x, y) (null: nothing pickable there). */
P.pickClick = function (x, y) {
  if (this.mode === 'flat') return null;   // the flat pattern view is read-only
  const kinds = this.clickKinds();
  const wantComp = kinds.has('comp');
  const k2 = new Set([...kinds].filter((x) => x !== 'comp'));
  // a component is picked through its bodies
  if (wantComp && !k2.has('face') && !k2.has('body')) k2.add('body');
  let it = k2.size ? pick(this.vp, x, y, k2) : null;
  if (it && wantComp && (it.kind === 'body' || it.kind === 'face') && !kinds.has(it.kind)) {
    const c = this.topCompOf(it.bodyId);
    it = c ? { ...compItem(c), p: it.p, bodyId: it.bodyId } : null;
  }
  if (it?.kind === 'comp') { const { bodyId, ...rest } = it; return rest; }
  return it ? normalizeItem(it) : null;
};

/** Same thing picked (keys for components and construction, body / index for geometry). */
export function samePick(a, b) {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.key || b.key) return a.key === b.key;
  return sameItem(a, b);
}

/**
 * A click's pick into the selection: a plain click picks that alone (the one picked thing clicked again stays
 * picked); Shift / Ctrl add or drop; a click on nothing clears (a modifier click on nothing leaves it).
 */
P.clickSelect = function (it, additive = false) {
  if (!it) { if (!additive) this.setSelection([]); return; }
  const has = this.selection.find((s) => samePick(s, it));
  if (additive) { this.setSelection(has ? this.selection.filter((s) => s !== has) : [...this.selection, it]); return; }
  if (has && this.selection.length === 1) return;
  this.setSelection([it]);
};

/** A double-click picks the whole component under the cursor (a body at the top level: the body itself). */
P.doubleClickPick = function (x, y) {
  const it = pick(this.vp, x, y, new Set(['face', 'body']));
  if (!it) return null;
  const c = this.topCompOf(it.bodyId);
  return c ? compItem(c) : { kind: 'body', bodyId: it.bodyId, p: it.p };
};

/**
 * A right-click picks what is under the cursor first, unless it is picked already — itself, or as part of a picked
 * body or component — then the menu acts on the picks.
 */
P.rightClickSelect = function (x, y) {
  const it = this.pickClick(x, y);
  if (it && !this.pickCovers(it)) this.setSelection([it]);
  return it;
};
/** Is this pick already among the picks: itself, its body, or a component it is in? */
P.pickCovers = function (it) {
  if (this.selection.some((s) => samePick(s, it))) return true;
  if (!it.bodyId) return false;
  if (this.selection.some((s) => s.kind === 'body' && s.bodyId === it.bodyId)) return true;
  return this.selection.some((s) => s.kind === 'comp' && (this.compBodies(s.comp) || []).includes(it.bodyId));
};

/** What lights up while the cursor is over something: exactly what a click there would pick. */
P.hoverItems = function (it) {
  if (!it) return [];
  if (it.kind === 'comp') return (this.compBodies(it.comp) || []).map((id) => ({ kind: 'body', bodyId: id }));
  return it.bodyId ? [it] : [];
};

// ===================================================================== Select Other
/**
 * Select Other (hold the left button still for a second): Depth = what is under the cursor front to back, of the kinds
 * that can be picked; Parents = the first face's body, its components outward and the design.
 */
P.selectOtherLists = function (x, y) {
  const inCmd = !!this.command;
  const sel = this.command?.dlg?.activeSel;
  // a command with no selection box to fill takes nothing from the canvas: no list
  if (inCmd && !sel) return { depth: [], parents: [] };
  const kinds = inCmd ? new Set(sel?.filter || []) : this.clickKinds();
  const hits = pickAll(this.vp, x, y);
  const depth = [];
  const push = (it) => { if (!depth.some((d) => samePick(d, it))) depth.push(it); };
  // edges and corners right under the cursor first
  const ev = new Set([...kinds].filter((k) => k === 'vertex' || k === 'edge'));
  if (ev.size) {
    const e = pick(this.vp, x, y, ev);
    if (e) push(normalizeItem(e));
  }
  for (const hh of hits) {
    if (kinds.has('face')) push({ kind: 'face', bodyId: hh.bodyId, i: hh.i, p: hh.p, faceType: hh.faceType });
    else if (kinds.has('body')) push({ kind: 'body', bodyId: hh.bodyId, p: hh.p });
    else if (kinds.has('comp')) { const c = this.topCompOf(hh.bodyId); if (c) push(compItem(c)); }
  }
  const parents = [];
  const h0 = hits[0];
  if (h0) {
    parents.push({ kind: 'face', bodyId: h0.bodyId, i: h0.i, p: h0.p, faceType: h0.faceType });
    parents.push({ kind: 'body', bodyId: h0.bodyId, p: h0.p });
    const path = this.compPath(this.compOfBody(h0.bodyId));
    for (let k = path.length - 1; k >= 0; k--) parents.push(compItem(path[k]));
    parents.push({ kind: 'design', key: 'design' });
  }
  if (inCmd) {
    // the rows as the command's box takes them, asked of the box itself (quietly: a refused row warns nobody): Move's
    // Bodies box turns a face into its body, so its rows are bodies, one per part; Shell's and Measure's keep faces
    const c = this.command;
    const asTaken = (it) => {
      if (it.kind === 'design') return kinds.has('body') || c.takesBodies?.(sel) ? it : null;
      const x = { ...it };
      if (!c.acceptPick) return kinds.has(x.kind) ? x : null;
      c._quietPick = true;
      try { return c.acceptPick(sel, x) ? x : null; } catch { return null; } finally { c._quietPick = false; }
    };
    const rows = (list) => { const out = []; for (const it of list) { const x = asTaken(it); if (x && !out.some((o) => samePick(o, x))) out.push(x); } return out; };
    return { depth: rows(depth), parents: rows(parents) };
  }
  return { depth, parents };
};

/** Every shown body (the design picked as a whole). */
P.shownBodyIds = function () { return [...this.vp.bodies.values()].filter((b) => b.group.visible).map((b) => b.id); };

/** A Select Other row picked: into the selection, or into the command's selection box. */
P.pickFromList = function (it, additive = false) {
  if (!it) return;
  if (it.kind === 'design') {
    const all = this.shownBodyIds().map((id) => ({ kind: 'body', bodyId: id }));
    if (this.command) { this.command.regionPick?.(all); return; }
    this.setSelection(all);
    return;
  }
  if (this.command) {
    const c = this.command;
    const sel = c.dlg?.activeSel;
    if (!sel) return;
    const item = { ...it };
    if (c.acceptPick && !c.acceptPick(sel, item)) return;
    c.dlg.pickItem(item);
    return;
  }
  this.clickSelect(it, additive);
};

// ===================================================================== regions and paint
/**
 * The things in a drawn region (window / crossing), of `kinds` (default: what the filters allow a region to pick);
 * components through their bodies (window: all of a component's shown bodies inside).
 */
P.regionItems = function (reg, crossing, kinds = this.regionKinds()) {
  const o = this.selectOpts();
  const geo = new Set([...kinds].filter((k) => k === 'body' || k === 'face' || k === 'edge' || k === 'vertex'));
  if (kinds.has('comp')) geo.add('body');
  const found = regionSelect(this.vp, reg, { crossing, kinds: geo, through: o.through });
  const out = [];
  for (const it of found) {
    if (it.kind === 'body' && !kinds.has('body')) continue;
    out.push(normalizeItem(it));
  }
  if (kinds.has('comp')) {
    const inside = new Set(found.filter((it) => it.kind === 'body').map((it) => it.bodyId));
    const comps = new Set();
    for (const id of inside) { const c = this.topCompOf(id); if (c) comps.add(c); }
    for (const c of comps) {
      const shown = this.compBodies(c).filter((id) => this.vp.bodies.get(id)?.group.visible);
      if (crossing || shown.every((id) => inside.has(id))) out.push(compItem(c));
    }
  }
  return out;
};

/** A finished region outside commands: its things become the selection (Shift / Ctrl: added). */
P.selectRegion = function (reg, crossing, additive) {
  const items = this.regionItems(reg, crossing);
  if (!additive) { this.setSelection(items); return; }
  const add = items.filter((it) => !this.selection.some((s) => samePick(s, it)));
  this.setSelection([...this.selection, ...add]);
};

/** A paint stroke passing (x, y): what a click there picks is added (never dropped). */
P.paintAt = function (x, y) {
  const it = this.pickClick(x, y);
  if (it && !this.selection.some((s) => samePick(s, it))) this.setSelection([...this.selection, it]);
};

// ===================================================================== selection tools
/** Invert Selection: what is picked drops out, everything else of the kinds the filters allow comes in. */
P.invertSelection = function () {
  // in a sketch: its own curves and points
  if (this.sketch) { this.sketch.invertSelection?.(); return []; }
  const kinds = this.clickKinds();
  const all = [];
  const shown = [...this.vp.bodies.values()].filter((b) => b.group.visible);
  if (kinds.has('body')) for (const b of shown) all.push({ kind: 'body', bodyId: b.id });
  else if (kinds.has('comp')) { for (const c of this.components()) if (this.compShown(c.id)) all.push(compItem(c.id)); }
  else if (kinds.has('face')) for (const b of shown) for (let i = 0; i < b.data.faceRanges.length / 2; i++) all.push({ kind: 'face', bodyId: b.id, i, faceType: b.data.faceTypes?.[i] });
  else if (kinds.has('edge')) for (const b of shown) for (let i = 0; i < b.data.edgeRanges.length / 2; i++) if (b.data.edgeRanges[i * 2] >= 0) all.push({ kind: 'edge', bodyId: b.id, i });
  else if (kinds.has('vertex')) for (const b of shown) { const vs = b.data.vertices || []; for (let k = 0; k < vs.length; k += 3) all.push({ kind: 'vertex', bodyId: b.id, i: k / 3, p: [vs[k], vs[k + 1], vs[k + 2]] }); }
  const keep = all.filter((it) => !this.selection.some((s) => samePick(s, it)));
  this.setSelection(keep);
  return keep;
};

/** Select By Name: bodies and / or components whose names match. */
P.itemsByName = function (text, { bodies = true, comps = true } = {}) {
  const m = nameMatcher(text);
  const out = [];
  if (bodies) for (const b of this.vp.bodies.values()) if (b.group.visible && m(this.doc.bodyState(b.id).name || b.name)) out.push({ kind: 'body', bodyId: b.id });
  // shown ones only
  if (comps) for (const c of this.components()) if (this.compShown(c.id) && (m(this.compName(c.id)) || m(this.compLabel(c.id)))) out.push(compItem(c.id));
  return out;
};
/** A body's size for Select By Size: its box's diagonal (inches). */
P.bodySize = function (id) {
  const g = this.vp.bodies.get(id)?.mesh.geometry;
  const bb = g?.boundingBox;
  return bb ? bb.max.clone().sub(bb.min).length() : 0;
};
/** Select By Size: the shown bodies whose box diagonal is within [min, max]. */
P.itemsBySize = function (min, max) {
  return [...this.vp.bodies.values()].filter((b) => b.group.visible).filter((b) => { const s = this.bodySize(b.id); return s >= min - 1e-9 && s <= max + 1e-9; }).map((b) => ({ kind: 'body', bodyId: b.id }));
};

/** Find in Browser (the right-click menu): the picked bodies' and components' rows shown in the browser. */
P.findInBrowser = function (items = this.selection) {
  const n = this.browser?.reveal(items.filter((it) => it.kind === 'comp' || it.bodyId)) || 0;
  if (!n) toast('Nothing picked has a row in the browser', 'info');
  return n;
};

// ===================================================================== selection sets
P.selectionSets = function () { return this.doc.data.selSets || []; };
/** A picked thing as it is kept in a set: bodies and components by id, faces and edges by their signature. */
P.setRefOf = async function (it) {
  if (it.kind === 'body') return { kind: 'body', bodyId: it.bodyId };
  if (it.kind === 'comp') return { kind: 'comp', comp: it.comp };
  if (it.kind === 'face' || it.kind === 'edge') { try { return await this.refFor(it, this.doc.marker - 1, { names: false }); } catch { return null; } }
  if (it.kind === 'vertex') return { kind: 'vertex', body: it.bodyId, i: it.i, p: it.p };
  if (it.key) return { ...it };
  return null;
};
/** Create Selection Set (right-click item): what is picked, kept in the design as "Selection Set<n>". */
P.createSelectionSet = async function () {
  const items = [...this.selection];
  if (!items.length) { toast('Select something to keep as a selection set', 'info'); return null; }
  const refs = (await Promise.all(items.map((it) => this.setRefOf(it)))).filter(Boolean);
  const id = uid('selset');
  let name = null;
  await this.editState('Create selection set', (doc) => {
    name = doc.nextName('Selection Set');
    (doc.data.selSets ||= []).push({ id, name, items: refs });
  });
  this.browser?.render();
  return id;
};
/** The set's things as they are now (a face or edge found again by its signature; a body that is gone is left out). */
P.setItems = async function (id) {
  const s = this.selectionSets().find((x) => x.id === id);
  if (!s) return [];
  const out = [];
  const lost = [];
  const refs = s.items.filter((r) => r.kind === 'face' || r.kind === 'edge');
  let found = [];
  if (refs.length) { try { found = await this.kernel.call('resolveRefs', { index: this.doc.marker - 1, refs }); } catch { found = []; } }
  let k = 0;
  for (const r of s.items) {
    if (r.kind === 'body') { if (this.vp.bodies.has(r.bodyId)) out.push({ kind: 'body', bodyId: r.bodyId }); else lost.push(r); }
    else if (r.kind === 'comp') { if (this.compById(r.comp)) out.push(compItem(r.comp)); else lost.push(r); }
    else if (r.kind === 'face' || r.kind === 'edge') {
      const f = found?.[k++];
      if (f && this.vp.bodies.has(f.bodyId)) out.push({ kind: f.kind, bodyId: f.bodyId, i: f.i, faceType: this.vp.bodies.get(f.bodyId)?.data.faceTypes?.[f.i] });
      else lost.push(r);
    } else if (r.kind === 'vertex') { if (this.vp.bodies.has(r.body)) out.push({ kind: 'vertex', bodyId: r.body, i: r.i, p: r.p }); else lost.push(r); }
    else out.push(normalizeItem({ ...r }));
  }
  // what a later change took away is said, not silently skipped
  if (lost.length) toast(`${lost.length} of the ${s.items.length} things in ${s.name} ${lost.length === 1 ? 'is' : 'are'} no longer in the design`, 'info', 4000);
  return out;
};
/** A set's Select: its things become the selection (or go into the open command's selection box). */
P.selectSet = async function (id) {
  const items = await this.setItems(id);
  if (this.command) { this.command.regionPick?.(items); return items; }
  this.setSelection(items);
  return items;
};
/** Update: the set keeps what is picked now. */
P.updateSet = async function (id) {
  if (!this.selection.length) { toast('Select what the set should keep, then Update', 'info'); return; }
  const refs = (await Promise.all(this.selection.map((it) => this.setRefOf(it)))).filter(Boolean);
  await this.editState('Update selection set', (doc) => { const s = (doc.data.selSets || []).find((x) => x.id === id); if (s) s.items = refs; });
  this.browser?.render();
};
P.renameSet = async function (id, name) {
  const n = String(name || '').trim();
  if (!n) return;
  await this.editState('Rename selection set', (doc) => { const s = (doc.data.selSets || []).find((x) => x.id === id); if (s) s.name = n; });
  this.browser?.render();
};
P.deleteSet = async function (id) {
  await this.editState('Delete selection set', (doc) => { doc.data.selSets = (doc.data.selSets || []).filter((x) => x.id !== id); });
  this.browser?.render();
};
