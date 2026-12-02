// The live building's display (0.106.0, part B1): the opened file's meshes stay as they are (one geometry and one bounding volume
// hierarchy per kind, display.js), and what changes is kept beside them:
//   - an OPENED element that is edited or deleted is MASKED in place: its triangles' indices are zeroed (they become degenerate:
//     not drawn, never hit by a ray) and the hierarchy is left alone (its bounds stay a little loose, never wrong: proven in
//     test/building-live.test.mjs). Undoing back to the file as it was puts every index back.
//   - what the person drew, and an opened element after an edit, is a small second set per kind (the overlay), made again from the
//     engine's records after each change: only the touched elements, the walls joined to them and the doors and windows hosted in
//     them (drawn.js touchedIds), and the overlay's hierarchies of the kinds that changed.
//   - past 2,000 overlay elements or 20 % of the opened ones masked, `needsRebuild()` says so and `rebuild(prepared)` swaps in a base
//     made again from the current model (`meshesOfView` makes its meshes; the caller makes the prepared model in a worker if it likes).
//
//   const disp = new LiveDisplay(live, { prepared, shapes? })   prepared: the opened file's display (display.js prepareDisplay / a worker's
//       answer); omitted for a new building. Subscribes to the live model; `disp.dispose()` lets go.
//   disp.parts() -> [{ trade, geometry, bvh, elem, elements, overlay }]   everything to draw and to pick in: the base's, then the overlay's
//   disp.hits(ray, { side }) -> [{ distance, id, kind, trade, point, tri, part }] nearest first, over both sets (THREE.Ray in the display's frame)
//   disp.elementOf(part, tri) -> the display element of a hit triangle ({ id, kind, level, ... })
//   disp.ids(trade?) / disp.stats() -> { drawn, masked, base, rebuild }
//   disp.needsRebuild() / disp.rebuild(prepared)
//   disp.onChange(fn) -> unsubscribe   fn({ trades: [names touched] }) after the display changed (the screen marks itself dirty)
//   meshesOfView(view, shapes, B) -> display.js's meshes of a live building view (drawn, edited and untouched elements alike)
import * as THREE from 'three';
import { prepareModel } from '../takeoff/clash.js';
import { Tris, extrusion, plate } from './display.js';
import { meshOf, touchedIds } from './drawn.js';
import { MM_PER_IN } from './read.js';

const REBUILD_OVERLAY = 2000;
const REBUILD_MASKED = 0.2;

/** display.js's meshes of a live view: an opened element nobody touched keeps its file's body, anything else is made from its record. */
export function meshesOfView(view, shapes, B, headElements = view.elements) {
  const model = { modelId: 'building', revision: 1, elements: headElements, connections: [], settings: B.DEFAULT_SETTINGS };
  const O = view.origin || [0, 0, 0];
  const levelElev = new Map(view.levels.map((l) => [l.id, l.elevationMm]));
  const elements = [];
  for (const id of view.order) {
    const n = view.info[id];
    if (!n.real || n.kind === 'grid') continue;
    const rec = headElements[id];
    if (!rec) continue;
    let m = null;
    if (!n.drawn && n.body && !(rec.version > 0) && rec.kind !== 'wall' && rec.kind !== 'opening' && rec.kind !== 'room') {
      const t = new Tris();
      for (const x of n.body) extrusion(t, x.base, x.along);
      m = toMesh(t, n, O);
    } else if (rec.kind === 'room' && !n.drawn) {
      const t = new Tris();
      plate(t, rec.outline, (levelElev.get(n.level) ?? 0) + 1, (levelElev.get(n.level) ?? 0) + 13);
      m = toMesh(t, n, O);
    } else m = meshOf(B, model, rec, n, O);
    if (m) elements.push(m);
  }
  return { elements, origin: O, storeys: view.levels.map((l) => ({ id: l.id, name: l.name, elev: l.elevationMm / MM_PER_IN })), unit: 'mm', schema: view.schema, skipped: {}, warnings: [] };
}
function toMesh(t, n, O) {
  if (!t.p.length || !t.i.length) return null;
  const positions = new Float32Array(t.p.length);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < t.p.length; k += 3) for (let j = 0; j < 3; j++) { const inch = t.p[k + j] / MM_PER_IN; positions[k + j] = inch - O[j]; if (inch < lo[j]) lo[j] = inch; if (inch > hi[j]) hi[j] = inch; }
  return { id: n.id, guid: n.guid, ifc: n.ifc, kind: n.kind, real: true, name: n.name, type: n.type, tag: n.tag, level: n.level, trade: n.kind, positions, indices: Uint32Array.from(t.i), box: { min: lo, max: hi }, approx: [] };
}

export class LiveDisplay {
  constructor(live, { prepared = null, shapes = null, current = false } = {}) {
    this.live = live;
    this.shapes = shapes;
    this._listeners = new Set();
    this._setBase(prepared);
    this.overlay = new Map();     // id -> display element
    this.overlayTrades = new Map(); // trade -> { trade, geometry, bvh, elem, list, elements }
    this._unsub = live.subscribe((ev) => this._on(ev));
    if (live.applied.length && !current) this._catchUp();   // (`current`: the prepared model was made from the live model as it is now)
  }

  _setBase(prepared) {
    this.stale = false;
    this.base = prepared || { trades: [], elements: [], origin: this.live.base.origin || [0, 0, 0], storeys: [], unit: 'mm' };
    this.byId = new Map(this.base.elements.map((e, k) => [e.id, k]));
    this.masked = new Map();      // element index -> { part, from, saved: Uint32Array }
    this._ranges = null;
  }

  dispose() { this._unsub?.(); this._listeners.clear(); }
  onChange(fn) { this._listeners.add(fn); return () => this._listeners.delete(fn); }
  _fire(trades) { for (const f of this._listeners) { try { f({ trades }); } catch { /* a listener never stops the display */ } } }

  /** Each opened element's triangle range in its trade's index (the elements are packed one after the other). */
  _rangesOf() {
    if (this._ranges) return this._ranges;
    const r = new Map();
    for (const part of this.base.trades) {
      const idx = part.geometry.index.array, elem = part.elem;
      let t = 0;
      while (t < idx.length) {
        const k = elem[idx[t]];
        let u = t + 3;
        while (u < idx.length && elem[idx[u]] === k) u += 3;
        if (!r.has(k)) r.set(k, []);
        r.get(k).push({ part, from: t, to: u });
        t = u;
      }
    }
    this._ranges = r;
    return r;
  }

  _mask(k) {
    if (this.masked.has(k)) return;
    const spans = this._rangesOf().get(k) || [];
    const saved = spans.map((s) => ({ ...s, copy: s.part.geometry.index.array.slice(s.from, s.to) }));
    for (const s of saved) { s.part.geometry.index.array.fill(0, s.from, s.to); s.part.geometry.index.needsUpdate = true; }
    this.masked.set(k, saved);
  }
  _unmask(k) {
    const saved = this.masked.get(k);
    if (!saved) return;
    for (const s of saved) { s.part.geometry.index.array.set(s.copy, s.from); s.part.geometry.index.needsUpdate = true; }
    this.masked.delete(k);
  }

  /** The prepared base is the opened file; lay over it only what the log touched (not every element). */
  _catchUp() {
    const head = this.live.state.head, changed = new Set();
    for (const a of this.live.applied) for (const x of a.touched || []) changed.add(x);
    const removed = new Set([...changed].filter((id) => !head.elements[id]));
    this._on({ prev: null, next: head, changed, removed, full: false });
  }

  _on({ prev, next, changed, removed, full, rebased }) {
    if (rebased) { this.stale = true; this.overlay.clear(); this.overlayTrades.clear(); this.masked.clear(); this._fire([]); return; }
    const B = this.live.B, view = this.live.building();
    const O = this.base.origin || [0, 0, 0];
    const baseElements = this.live.base.elements;
    let ids, all = full;
    if (!full) { const t = touchedIds(B, prev, next, changed, removed); ids = t.ids; all = t.full; }
    const touchedTrades = new Set();
    if (next.elements === baseElements) {          // back to the file as it was
      for (const k of [...this.masked.keys()]) this._unmask(k);
      for (const [id, m] of this.overlay) touchedTrades.add(m.trade);
      this.overlay.clear();
    } else {
      if (all) ids = new Set([...Object.keys(next.elements), ...this.overlay.keys(), ...[...this.masked.keys()].map((k) => this.base.elements[k].id)]);
      const model = next;
      for (const id of ids) {
        const rec = next.elements[id];
        const k = this.byId.get(id);
        const old = this.overlay.get(id);
        if (old) { touchedTrades.add(old.trade); this.overlay.delete(id); }
        if (rec && rec.kind !== 'level' && rec.kind !== 'element_type') {
          const info = view.info[id];
          if (k !== undefined) {
            if (info?.real === false) continue;       // a shape is never edited
            this._mask(k);
          }
          const m = info ? meshOfAnyKind(B, model, rec, info, O) : null;
          if (m) { this.overlay.set(id, m); touchedTrades.add(m.trade); }
        } else if (k !== undefined && !rec) { this._mask(k); }
      }
    }
    this._rebuildOverlay(touchedTrades);
    this._fire([...touchedTrades]);
  }

  _rebuildOverlay(trades) {
    for (const trade of trades) {
      const list = [...this.overlay.values()].filter((m) => m.trade === trade);
      const old = this.overlayTrades.get(trade);
      old?.geometry.dispose?.();
      if (!list.length) { this.overlayTrades.delete(trade); continue; }
      // one geometry and one hierarchy for the kind, as prepareModel makes them
      const P = prepareModel({ elements: list.map((m) => ({ ...m })), origin: this.base.origin, storeys: [], unit: 'mm', skipped: {}, warnings: [] }, { keep: true });
      const part = P.trades[0];
      if (part) this.overlayTrades.set(trade, { ...part, elements: P.elements, overlay: true });
    }
  }

  parts() {
    return [...this.base.trades.map((t) => ({ ...t, elements: this.base.elements, overlay: false })), ...this.overlayTrades.values()];
  }
  elementOf(part, tri) { return part.elements[part.elem[part.geometry.index.array[tri * 3]]]; }

  hits(ray, { side = THREE.DoubleSide, filter = null } = {}) {
    const out = [];
    for (const part of this.parts()) {
      if (filter && !filter(part.trade)) continue;
      for (const h of part.bvh.raycast(ray, side)) {
        const e = this.elementOf(part, h.faceIndex);
        if (!e) continue;
        out.push({ distance: h.distance, id: e.id, kind: e.kind, trade: part.trade, point: h.point, tri: h.faceIndex, part });
      }
    }
    return out.sort((a, b) => a.distance - b.distance);
  }

  ids(trade = null) {
    const out = [];
    for (const e of this.base.elements) if (!this.masked.has(this.byId.get(e.id)) && (!trade || e.trade === trade)) out.push(e.id);
    for (const [id, m] of this.overlay) if (!trade || m.trade === trade) out.push(id);
    return out;
  }
  stats() { const base = this.base.elements.length; return { drawn: this.overlay.size, masked: this.masked.size, base, rebuild: this.needsRebuild() }; }
  needsRebuild() { if (this.stale) return true; const base = this.base.elements.length; return this.overlay.size > REBUILD_OVERLAY || (base > 0 && this.masked.size / base > REBUILD_MASKED); }

  /** Swap in a base made again from the current model: `prepared` is prepareModel(meshesOfView(...)) (made by the caller, in a worker if it likes). */
  rebuild(prepared) {
    this._setBase(prepared);
    this.overlay.clear();
    for (const t of this.overlayTrades.values()) t.geometry.dispose?.();
    this.overlayTrades.clear();
    this._fire([...new Set(prepared.trades.map((t) => t.trade))]);
  }
}

/** One element's display data from its record, whatever its history. */
function meshOfAnyKind(B, model, rec, info, O) {
  if (rec.kind === 'room') {
    const t = new Tris();
    const lv = model.elements[info.level];
    const f = lv?.kind === 'level' ? lv.elevationMm : 0;
    plate(t, rec.outline, f + 1, f + 13);
    return toMesh(t, info, O);
  }
  return meshOf(B, model, rec, info.drawn ? info : { ...info, drawn: false }, O);
}
