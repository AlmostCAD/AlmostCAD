// The page's live building (0.106.0, part B4): the design's building as a Live model (src/building/live.js) held on the page, run
// through AlmostCAD's one undo, and handed to TAKEOFF, the IFC export and the AI tool. Written so the drawing and editing screens
// (B2, B3) and the tools share ONE Live: `app.buildingLive`.
//
//   const host = app.buildingLive                    made by registerBuildingTools (src/building/ui.js)
//   host.ensure() -> Promise<Live | null>            the Live of the design's building, made or brought in line with the design's
//        log (an undo, a redo, another design: Live.sync); null when the design has no building
//   host.live                                        the Live now (sync), or null while it is being made
//   host.run(cmd, label, { editLabel? }) -> Promise<result>   one engine command (or `steps`) through Live and into the design's
//        log in ONE editState step (that is the undo step); a refusal is { ok: false, message } and nothing changed
//   host.create({ name, levels }) -> Promise<{ ok, building }>     New Building: Level 1 at 0'-0" and Level 2 at 10'-0" (DEFAULT_LEVELS), one step
//   host.view() -> the building view (Live.building()) or null     what TAKEOFF, the rooms and the tool read: opened and drawn together
//   host.source() -> { key, building, prepared } | null            what TAKEOFF's Models folder shows: `prepared` is made on first use
//   host.onChange(fn) -> unsubscribe                                fn() after the live building changed (a run, an undo, a redo, a new design)
//   host.logKey() -> a short text that changes when the log does (TAKEOFF's "The building changed: use rooms again")
//   buildingSource(app) -> the same as host.source(), else the workspace's own opened model (before a Live exists), else null
import { createLive, newBuilding, DEFAULT_LEVELS, saveToDoc, loadFromDoc, loadEngine, meshesOfView } from './index.js';
import { prepareModel } from '../takeoff/clash.js';
import { LivePlan } from './plan.js';
import { applyShapeEdits } from './editlogic.js';

const VIEW_AT_FIRST = { mode: '3d', level: null, cutMm: 1219.2, shown: { rooms: true, grid: true, shapes: true }, hidden: [] };

/** The prepared form (clash.js) of a live view: the drawn and edited elements from their records, the opened ones as the file made them, the shapes as they are. */
export function preparedOfLive(live, shapes = [], shapeEdits = null) {
  const view = live.building();
  shapes = applyShapeEdits(shapes, shapeEdits);
  const m = meshesOfView(view, shapes, live.B, live.head.elements);
  for (const s of shapes) {
    const n = view.info[s.id];
    if (!n || n.real) continue;
    m.elements.push({ id: s.id, guid: n.guid, ifc: n.ifc, kind: n.kind, real: false, name: n.name, type: n.type, tag: n.tag, level: n.level, trade: n.trade || `shape:${n.ifc}`, positions: s.positions, indices: s.indices, box: s.box, approx: n.approx || [] });
  }
  return prepareModel(m, { keep: true });
}

export class LiveHost {
  constructor(app) {
    this.app = app;
    this._live = null;
    this._doc = null;
    this._sig = null;
    this._shapes = [];
    this._chain = Promise.resolve();
    this._subs = new Set();
    this._src = null;
    this._unsub = null;
    // a design opened, an undo or a redo: the Live follows the design's log
    app.on?.('docLoaded', () => { this.ensure().catch(() => {}); });
    app.on?.('docRestored', () => { this.ensure().catch(() => {}); });
  }

  get data() { return this.app.doc.data.building || null; }
  get live() { return this._live && this._doc === this.app.doc && this._sig === this.data?.assets?.model ? this._live : null; }
  get shapes() { return this._shapes; }
  /** The live building's plan data (LivePlan): made on first use, follows the model. */
  get plan() { const l = this._live; if (!l) return null; return (this._plan ||= new LivePlan(l)); }

  onChange(fn) { this._subs.add(fn); return () => this._subs.delete(fn); }
  _changed() {
    this._src = null;
    for (const f of [...this._subs]) { try { f(); } catch (e) { console.warn('building', e); } }
    const t = this.app.takeoffWs;
    if (t?.data) { try { t.models?.buildingChanged?.(); } catch (e) { console.warn('building', e); } }
  }

  _drop() {
    this._unsub?.();
    this._unsub = null;
    this._plan?.dispose?.();
    this._plan = null;
    this._live = null;
    this._src = null;
    this._shapes = [];
  }

  ensure() {
    const p = this._chain.then(() => this._ensure());
    this._chain = p.catch(() => {});
    return p;
  }

  async _ensure() {
    const app = this.app, d = this.data;
    if (!d) {
      if (this._live) { this._drop(); this._changed(); }
      return null;
    }
    const sig = d.assets?.model;
    if (!this._live || this._doc !== app.doc || this._sig !== sig) {
      this._drop();
      const L = await loadFromDoc(app.doc);
      if (!L) return null;
      await loadEngine({ base: globalThis.document?.baseURI });
      const live = await createLive({ building: L.building, edits: d.edits || [], seq: d.seq, root: globalThis.document?.baseURI });
      this._live = live;
      this._doc = app.doc;
      this._sig = sig;
      this._shapes = L.shapes || [];
      this._unsub = live.subscribe(() => this._changed());
      this._changed();
      return live;
    }
    // (ids planned and not yet run are spent: the counter never goes back, an undo leaves a gap in the numbers and no more)
    await this._live.sync(d.edits || [], { seq: Math.max(d.seq || 0, this._live.seq || 0) });
    return this._live;
  }

  /** One command through Live and into the design's log: one undo step. -> Live.run's answer. */
  run(cmd, label = '', { shapes = null } = {}) {
    const p = this._chain.then(async () => {
      const live = await this._ensure();
      if (!live) return { ok: false, message: 'No building is open in this design' };
      const r = cmd ? await live.run(cmd, label) : { ok: true, entry: null };
      if (!r.ok) return r;
      // (`shapes`: the shapes' own moves and hides ride in the same step: a shape is no engine element)
      this.app.editState(label || 'Change building', (doc) => {
        const b = doc.data.building;
        if (r.entry) { b.edits = [...(b.edits || []), r.entry]; b.seq = r.seq; }
        if (shapes) { const e = { ...(b.shapeEdits || {}) }; shapes(e); if (Object.keys(e).length) b.shapeEdits = e; else delete b.shapeEdits; }
      });
      // (the Live told its listeners before the design's log had this entry: the takeoff's hint is asked again now)
      try { const t = this.app.takeoffWs; if (t?.data) t.models?.noteBuildingMoved?.(); } catch (e) { console.warn('building', e); }
      return r;
    });
    this._chain = p.catch(() => {});
    return p;
  }

  /** New Building: the base with its levels and the starter types, one undo step. */
  create({ name = 'Building', levels = DEFAULT_LEVELS } = {}) {
    const p = this._chain.then(async () => {
      const app = this.app;
      const base = await newBuilding({ name, levels, root: globalThis.document?.baseURI });
      const view = { ...VIEW_AT_FIRST, level: base.levels[0]?.id || null, shown: { ...VIEW_AT_FIRST.shown }, hidden: [] };
      const meta = await saveToDoc(app.doc, base, [], { view });
      meta.edits = [];
      meta.seq = base.seq;
      this._drop();
      app.editState(this.data ? 'New building' : 'New building', (doc) => { doc.data.building = meta; });
      const live = await this._ensure();
      return { ok: true, building: base, live };
    });
    this._chain = p.catch(() => {});
    return p;
  }

  view() { return this.live?.building() || null; }

  logKey() {
    const d = this.data;
    return d ? `${d.assets?.model || ''}#${(d.edits || []).length}` : '';
  }

  source() {
    const live = this.live;
    if (!live) return null;
    const key = `${this._sig}:${live.revision}`;
    if (this._src?.key === key) return this._src;
    const self = this;
    let memo = null;
    this._src = { key, live, building: live.building(), get prepared() { return (memo ||= preparedOfLive(live, self._shapes, self.data?.shapeEdits)); } };
    return this._src;
  }
}

/** What TAKEOFF reads of the design's building: the live model (opened and drawn), else what BUILDING opened. */
export function buildingSource(app) {
  const s = app.buildingLive?.source?.();
  if (s) return s;
  const cur = app.buildingWs?.cur;
  if (cur?.prepared) return { key: cur, building: cur.building, get prepared() { return cur.prepared; } };
  return null;
}
