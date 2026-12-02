// JDCAD document model: parameters, the feature timeline, body/sketch UI state, settings, serialization.
// All geometry lives in features; bodies are derived by the kernel during regeneration.
import { Emitter, uid, clone } from '../core/events.js';
import { evaluate, references, isValidParamName, substituteParam } from '../core/expr.js';
import { combineDrawings } from '../drawings/combine.js';
import { linkKey, linkedExprs } from './motionlinks.js'; // 0.113.0 c114j
import { evalText, textReferences, renameInText } from '../core/textexpr.js'; // 0.113.0 c114c: text parameters
import { renameTableParams } from './configNames.js'; // 0.113.0 c114c: configuration tables follow a renamed parameter

export const FORMAT = 'jdcad';
export const VERSION = 1;

/** Default document settings (display + modeling). */
export const DEFAULT_SETTINGS = {
  units: 'in',
  displayFormat: 'fractional', // fractional | decimal | architectural | mm
  denom: 64,
  decimals: 3,
  angleDecimals: 1,
};

export function emptyDocData(name = 'Untitled') {
  const now = new Date().toISOString();
  return {
    format: FORMAT,
    version: VERSION,
    id: uid('doc'),
    name,
    created: now,
    modified: now,
    settings: { ...DEFAULT_SETTINGS },
    params: {},
    paramSeq: 0,
    features: [],
    marker: 0,
    bodies: {},
    comps: {},          // component UI state: {name, visible, ground, originVisible} by component id
    sketchVis: {},
    planeVis: {},
    originVisible: false,
    counters: {},
    sheetRules: null,
    activeSheetRule: null,
    ductStandards: null,
    namedViews: [],
    selSets: [],        // selection sets: {id, name, items: [{kind: 'body', bodyId} | {kind: 'comp', comp} | face / edge refs]}
    drawings: [],
    home: null,
  };
}

const KIND_EXPECT = { length: 'length', angle: 'angle', scalar: 'scalar', count: 'scalar' };

export class Doc extends Emitter {
  constructor(data) {
    super();
    // big files a feature uses (a McMaster part's STEP, an inserted STEP) or the takeoff's sheet (a PDF page): kept once
    // by their hash, outside the undo snapshots (they never change); saved with the design when something uses them
    this.assets = new Map();
    if (data?.assets) { for (const [k, v] of Object.entries(data.assets)) this.assets.set(k, v); data = { ...data }; delete data.assets; }
    // --- 0.113.0 c115r --- the Render Gallery's pictures: kept with the design, outside the undo snapshots (an undo
    // never takes a finished render away)
    this.renders = Array.isArray(data?.renders) ? data.renders : [];
    if (data && Object.hasOwn(data, 'renders')) { data = { ...data }; delete data.renders; }
    this.data = data ? migrate(data) : emptyDocData();
    this.path = null;
    this.dirty = false;
    // (0.112.0) changed at some time since it was opened or made (a design never edited and never saved gives way to the
    // next one opened: src/doc/openDocs.js); and what its tab had on screen when another tab was shown (src/app/documents.js)
    this.edited = false;
    this.view = null;
    this._paramCache = null;
    this.history = new History(this);
    this.activeComp = null; // the active component (null: the top level): new features go in it
  }

  get name() { return this.data.name; }
  get features() { return this.data.features; }
  get marker() { return this.data.marker; }
  get settings() { return this.data.settings; }

  /** Active (non-rolled-back) features. */
  activeFeatures() { return this.data.features.slice(0, this.data.marker); }
  feature(id) { return this.data.features.find((f) => f.id === id) || null; }
  featureIndex(id) { return this.data.features.findIndex((f) => f.id === id); }

  touch(reason = 'edit') {
    this.dirty = true;
    this.edited = true;
    this.data.modified = new Date().toISOString();
    this._paramCache = null;
    this.emit('changed', reason);
  }

  // ------------------------------------------------------------- naming
  /** Next name: nextName('Extrude') -> 'Extrude1', 'Extrude2', ... */
  nextName(base) {
    const c = this.data.counters;
    c[base] = (c[base] || 0) + 1;
    return `${base}${c[base]}`;
  }

  // ------------------------------------------------------------- parameters
  /** A parameter by its own name, or null (never a member every object has, such as "constructor" or "__proto__"). */
  param(name) { return Object.hasOwn(this.data.params, name) ? this.data.params[name] : null; }

  /** Create a model parameter (d1, d2, ...) owned by a feature. Returns its name. */
  newParam(expr, kind = 'length', owner = null, comment = '') {
    let name;
    do { this.data.paramSeq += 1; name = `d${this.data.paramSeq}`; } while (this.param(name));
    this.data.params[name] = { expr: String(expr), kind, owner, comment, user: false };
    this._paramCache = null;
    return name;
  }

  /** Create or replace a user parameter. */
  setUserParam(name, expr, kind = 'length', comment = '') {
    if (!isValidParamName(name)) throw new Error(`"${name}" is not a valid parameter name`);
    const ex = this.param(name);
    if (ex && !ex.user) throw new Error(`"${name}" is already a model parameter`);
    this.data.params[name] = { expr: String(expr), kind, owner: null, comment, user: true };
    this._paramCache = null;
  }

  renameParam(oldName, newName) {
    if (oldName === newName) return;
    if (!isValidParamName(newName)) throw new Error(`"${newName}" is not a valid parameter name`);
    if (this.param(newName)) throw new Error(`"${newName}" already exists`);
    const p = this.param(oldName);
    if (!p) return;
    const np = {};
    for (const [k, v] of Object.entries(this.data.params)) {
      const nv = { ...v, expr: v.kind === 'text' ? renameInText(v.expr, oldName, newName) : substituteParam(v.expr, oldName, newName) };
      np[k === oldName ? newName : k] = nv;
    }
    this.data.params = np;
    // feature references to the param name: a `param` / `*Param` field, and the values of a duct fitting's `dims`
    // ({ W: 'd1', H: 'd2' }: every value a parameter's name)
    const walk = (o) => {
      if (!o || typeof o !== 'object') return;
      for (const k of Object.keys(o)) {
        if (o[k] === oldName && (k === 'param' || k.endsWith('Param'))) o[k] = newName;
        else if (k === 'dims' && o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) {
          for (const [dk, dv] of Object.entries(o[k])) if (dv === oldName) o[k][dk] = newName;
        } else if (typeof o[k] === 'object') walk(o[k]);
      }
    };
    walk(this.data.features);
    // sliders pinned in the Sliders panel follow the new name
    for (const s of this.data.sliders || []) if (s.param === oldName) s.param = newName;
    // (0.113.0 c114c) so do the configuration tables: their columns, rules and {Name} in part numbers
    for (const t of [this.data.configs, ...Object.values(this.data.comps || {}).map((c) => c?.design?.table)]) if (t) renameTableParams(t, new Map([[oldName, newName]]));
    // so do motion studies: the axis a step moves and the values it moves between
    for (const m of this.data.motions || []) {
      for (const s of m.steps || []) {
        if (s.param === oldName) s.param = newName;
        for (const k of ['from', 'to']) if (typeof s[k] === 'string') s[k] = substituteParam(s[k], oldName, newName);
      }
    }
    this._paramCache = null;
  }

  deleteParam(name) {
    if (!this.param(name)) return;
    delete this.data.params[name];
    this._paramCache = null;
  }

  /** Remove model params owned by a feature id. */
  dropParamsOwnedBy(fid) {
    for (const [k, v] of Object.entries(this.data.params)) if (!v.user && v.owner === fid) delete this.data.params[k];
    this._paramCache = null;
  }

  setParamExpr(name, expr) {
    const p = this.param(name);
    if (!p) throw new Error(`Unknown parameter ${name}`);
    p.expr = String(expr);
    this._paramCache = null;
  }

  /** Try an expression for a parameter without committing. Returns {ok, value, error}. */
  tryParamExpr(name, expr) {
    const p = this.param(name);
    const saved = p ? p.expr : null;
    if (p) p.expr = String(expr);
    this._paramCache = null;
    const r = this.evalParams().get(name);
    if (p) p.expr = saved;
    this._paramCache = null;
    return r ? { ok: !r.error, value: r.value, error: r.error, ...(r.text !== undefined ? { text: r.text } : {}) } : { ok: false, error: 'missing' };
  }

  /** Evaluate a free expression in this document's parameter context. */
  evalExpr(expr, kind = 'length') {
    const vals = this.evalParams();
    // 0.113.0 c114c: a text expression's words
    if (kind === 'text') return evalText(expr, (n) => { const v = vals.get(n); if (!v) return undefined; if (v.error) throw new Error(`"${n}" has an error`); return v; });
    const r = evaluate(String(expr), {
      expect: KIND_EXPECT[kind] || 'any',
      params: (n) => {
        const v = vals.get(n);
        if (!v || v.error) return undefined;
        if (v.text !== undefined) throw new Error(`"${n}" is a text parameter: a number cannot use it`); // 0.113.0 c114c
        return { value: v.value, dim: v.dim, angle: v.angle };
      },
    });
    return r.value;
  }

  /** Map name -> {value, dim, angle, error}. Cached until the next change. */
  evalParams() {
    const lk = linkKey(this); // 0.113.0 c114j: the motion links in force (doc/motionlinks.js) are part of the cache
    if (this._paramCache && this._paramLinks === lk) return this._paramCache;
    this._paramLinks = lk;
    const over = lk ? linkedExprs(this) : null;
    const out = new Map();
    const params = this.data.params;
    const visiting = new Set();
    const visit = (name) => {
      if (out.has(name)) return out.get(name);
      const p = Object.hasOwn(params, name) ? params[name] : null; // own names only ("toString" is no parameter)
      if (!p) return undefined;
      if (visiting.has(name)) {
        const r = { value: NaN, dim: 0, angle: false, error: 'Circular reference' };
        out.set(name, r);
        return r;
      }
      visiting.add(name);
      let r;
      // --- 0.113.0 c114c --- a text parameter (words: a part number's piece, a finish): its value is `text`
      if (p.kind === 'text') {
        try {
          const t = evalText(p.expr, (n) => { const pv = visit(n); if (!pv) return undefined; if (pv.error) throw new Error(`"${n}" has an error`); return pv; });
          r = { value: NaN, text: t, dim: 0, angle: false, error: null };
        } catch (e) { r = { value: NaN, text: '', dim: 0, angle: false, error: e.message || String(e) }; }
        visiting.delete(name);
        out.set(name, r);
        return r;
      }
      // --- end 0.113.0 c114c ---
      try {
        const v = evaluate(over?.get(name) ?? p.expr, {
          expect: KIND_EXPECT[p.kind] || 'any',
          params: (n) => {
            const pv = visit(n);
            if (!pv) return undefined;
            if (pv.error) throw new Error(`"${n}" has an error`);
            if (pv.text !== undefined) throw new Error(`"${n}" is a text parameter: a number cannot use it`); // 0.113.0 c114c
            return { value: pv.value, dim: pv.dim, angle: pv.angle };
          },
        });
        const dim = p.kind === 'length' ? 1 : 0;
        const angle = p.kind === 'angle';
        r = { value: v.value, dim, angle, error: null };
        if (p.kind === 'count') r.value = Math.max(1, Math.round(v.value));
      } catch (e) {
        r = { value: NaN, dim: 0, angle: false, error: e.message || String(e) };
      }
      visiting.delete(name);
      out.set(name, r);
      return r;
    };
    for (const name of Object.keys(params)) visit(name);
    this._paramCache = out;
    return out;
  }

  paramValue(name) {
    const r = this.evalParams().get(name);
    return r && !r.error ? r.value : NaN;
  }

  /** 0.113.0 c114c: a text parameter's words ('' when it is none or has an error). */
  textValue(name) {
    const r = this.evalParams().get(name);
    return r && !r.error && r.text !== undefined ? r.text : '';
  }

  /** Names of parameters that (transitively) depend on `name`. */
  dependents(name) {
    const out = new Set([name]);
    const over = linkKey(this) ? linkedExprs(this) : null; // 0.113.0 c114j: a motion link's follower depends on its leader
    let grew = true;
    while (grew) {
      grew = false;
      for (const [k, v] of Object.entries(this.data.params)) {
        if (out.has(k)) continue;
        let refs = [];
        try { refs = v.kind === 'text' ? textReferences(v.expr) : references(over?.get(k) ?? v.expr); } catch { /* syntax error */ }
        if (refs.some((r) => out.has(r))) { out.add(k); grew = true; }
      }
    }
    out.delete(name);
    return out;
  }

  /** Parameter names referenced anywhere inside a feature object (keys named 'param' or ending in 'Param'). */
  static featureParams(f) {
    const out = new Set();
    const walk = (o) => {
      if (!o || typeof o !== 'object') return;
      for (const [k, v] of Object.entries(o)) {
        if (typeof v === 'string' && (k === 'param' || k.endsWith('Param'))) out.add(v);
        // a duct fitting's sizes: dims = { W: 'd1', D: 'd2', ... } (parameter names by field key)
        else if (k === 'dims' && v && typeof v === 'object' && !Array.isArray(v)) { for (const x of Object.values(v)) if (typeof x === 'string' && x) out.add(x); }
        else if (v && typeof v === 'object') walk(v);
      }
    };
    walk(f);
    return out;
  }

  /** Index of the first active feature that uses any of the given parameter names. */
  firstFeatureUsing(names) {
    const set = new Set(names);
    for (const n of names) for (const d of this.dependents(n)) set.add(d);
    const feats = this.data.features;
    for (let i = 0; i < feats.length; i++) {
      for (const p of Doc.featureParams(feats[i])) if (set.has(p)) return i;
    }
    return -1;
  }

  // ------------------------------------------------------------- features
  /** Insert a feature at the marker (or at index). Returns the feature. */
  addFeature(f, index = this.data.marker) {
    if (!f.id) f.id = uid(f.type || 'f');
    // a new feature belongs to the active component (its bodies go there; its sketch / construction moves with it)
    if (f.comp === undefined && this.activeComp) f.comp = this.activeComp;
    this.data.features.splice(index, 0, f);
    if (index <= this.data.marker) this.data.marker += 1;
    return f;
  }

  replaceFeature(id, nf) {
    const i = this.featureIndex(id);
    if (i < 0) return;
    this.data.features[i] = nf;
  }

  removeFeature(id) {
    const i = this.featureIndex(id);
    if (i < 0) return -1;
    this.data.features.splice(i, 1);
    if (i < this.data.marker) this.data.marker -= 1;
    this.dropParamsOwnedBy(id);
    return i;
  }

  moveFeature(id, toIndex) {
    const i = this.featureIndex(id);
    if (i < 0) return;
    const [f] = this.data.features.splice(i, 1);
    const wasActive = i < this.data.marker;
    if (wasActive) this.data.marker -= 1;
    const j = Math.max(0, Math.min(toIndex > i ? toIndex - 1 : toIndex, this.data.features.length));
    this.data.features.splice(j, 0, f);
    if (j < this.data.marker || (wasActive && j === this.data.marker)) this.data.marker += 1;
  }

  setMarker(n) {
    this.data.marker = Math.max(0, Math.min(n, this.data.features.length));
  }

  // ------------------------------------------------------------- body ui state
  bodyState(bodyId) {
    if (!this.data.bodies[bodyId]) this.data.bodies[bodyId] = { name: null, visible: true };
    return this.data.bodies[bodyId];
  }

  /**
   * A body's physical material id (MODIFY > Physical Material): its own, else — a copy made by Move/Copy, Mirror or a
   * Pattern (its id "<feature>:<source>" or "<feature>:<source>:<n>") — the material of the body it was copied from,
   * as copies keep theirs. null when none.
   */
  materialOf(bodyId, depth = 0) {
    const own = this.data.bodies?.[bodyId]?.material;
    if (own) return own;
    const id = String(bodyId ?? '');
    if (depth > 16) return null;
    // a linked copy's body ("<copy>/<body>", #88) is its component's body: that one's material
    const k = id.indexOf(':'), s = id.indexOf('/');
    if (s > 0 && (k < 0 || s < k)) return this.materialOf(id.slice(s + 1), depth + 1);
    if (k < 0) return null;
    const rest = id.slice(k + 1);
    return this.materialOf(rest, depth + 1) || (/:\d+$/.test(rest) ? this.materialOf(rest.replace(/:\d+$/, ''), depth + 1) : null);
  }

  /**
   * (0.118.0) A body's Part Number (body Properties, AI control's rename part_number): its own — '' when it was taken off
   * — else, for a copy made by Move/Copy, Mirror or a Pattern (or a linked copy's body), the part number of the body it
   * was copied from, as copies keep their material. '' when none.
   */
  partNumberOf(bodyId, depth = 0) {
    const st = this.data.bodies?.[bodyId];
    if (st && typeof st.pn === 'string') return st.pn;
    const id = String(bodyId ?? '');
    if (depth > 16) return '';
    const k = id.indexOf(':'), s = id.indexOf('/');
    if (s > 0 && (k < 0 || s < k)) return this.partNumberOf(id.slice(s + 1), depth + 1);
    if (k < 0) return '';
    const rest = id.slice(k + 1);
    return this.partNumberOf(rest, depth + 1) || (/:\d+$/.test(rest) ? this.partNumberOf(rest.replace(/:\d+$/, ''), depth + 1) : '');
  }

  /** A component's UI state (name typed by the user, visibility, Ground, origin shown). */
  compState(compId) {
    if (!this.data.comps) this.data.comps = {};
    if (!this.data.comps[compId]) this.data.comps[compId] = {};
    return this.data.comps[compId];
  }

  /** JSON of the document; `marker` records a history marker other than the current one (edits roll it back). */
  snapshot(marker) {
    if (marker === undefined || marker === this.data.marker) return JSON.stringify(this.data);
    const cur = this.data.marker;
    this.data.marker = marker;
    try { return JSON.stringify(this.data); } finally { this.data.marker = cur; }
  }

  // ------------------------------------------------------------- assets
  /** Keep a big file (text) once; returns the key the feature stores. */
  putAsset(text) {
    const key = assetKey(text);
    if (!this.assets.has(key)) this.assets.set(key, text);
    return key;
  }
  asset(key) { return key ? this.assets.get(key) ?? null : null; }
  /** The assets the features use (what a saved file carries). */
  usedAssets() {
    const out = {};
    for (const f of this.data.features) if (f.asset && this.assets.has(f.asset)) out[f.asset] = this.assets.get(f.asset);
    // 0.113.0 c114j: a linked design's / Derive's bodies, a STEP text each
    for (const f of this.data.features) if (f.type === 'xref' || f.type === 'derive') for (const b of f.bodies || []) if (b?.asset && this.assets.has(b.asset)) out[b.asset] = this.assets.get(b.asset);
    // the TAKEOFF workspace's sheet (a one-page PDF, base64)
    const sheet = this.data.takeoff?.sheet?.asset;
    if (sheet && this.assets.has(sheet)) out[sheet] = this.assets.get(sheet);
    // ... and what the engine read (the takeoff's corrections are against it)
    const read = this.data.takeoff?.read;
    if (read && this.assets.has(read)) out[read] = this.assets.get(read);
    // the BUILDING workspace's building: the engine's records and the shapes' triangles (src/building/save.js)
    for (const k of Object.values(this.data.building?.assets || {})) if (k && this.assets.has(k)) out[k] = this.assets.get(k);
    // ... and the architect's sheet under each of its levels (a one-page PDF, base64)
    for (const s of Object.values(this.data.building?.sheets || {})) if (s?.asset && this.assets.has(s.asset)) out[s.asset] = this.assets.get(s.asset);
    for (const r of this.renders || []) if (r?.asset && this.assets.has(r.asset)) out[r.asset] = this.assets.get(r.asset);   // (0.113.0 c115r)
    // --- 0.116.0 c116n --- the CUT workspace's parts read from DXF files (src/cut/doc.js)
    for (const p of this.data.cut?.parts || []) if (p?.src?.asset && this.assets.has(p.src.asset)) out[p.src.asset] = this.assets.get(p.src.asset);
    // --- end 0.116.0 c116n ---
    // --- 0.113.0 c117g --- each generative design outcome's shape and steps
    for (const st of this.data.generative?.studies || []) for (const o of st.outcomes || []) if (o.asset && this.assets.has(o.asset)) out[o.asset] = this.assets.get(o.asset);
    return out;
  }

  // ------------------------------------------------------------- serialization
  toJSON() { return this.data; }
  serialize() {
    const assets = this.usedAssets();
    const renders = this.renders?.length ? { renders: this.renders } : {};   // (0.113.0 c115r)
    return JSON.stringify(Object.keys(assets).length || renders.renders ? { ...this.data, ...renders, ...(Object.keys(assets).length ? { assets } : {}) } : this.data, null, 1);
  }
  static parse(text) {
    const o = JSON.parse(text);
    if (o.format !== FORMAT) throw new Error('Not an AlmostCAD design file');
    return new Doc(o);
  }
}

/** A content key for an asset: length + two 32-bit FNV-1a hashes (distinct seeds), hex. */
export function assetKey(text) {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x01000193 ^ 0x2545) >>> 0;
  }
  return `a${text.length.toString(36)}-${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`;
}

function migrate(d) {
  const base = emptyDocData(d.name || 'Untitled');
  const out = { ...base, ...d };
  out.settings = { ...DEFAULT_SETTINGS, ...(d.settings || {}) };
  if (out.marker === undefined || out.marker > out.features.length) out.marker = out.features.length;
  // one drawing per design: the drawings of an older design (one per part) are read as the sheets of one (drawings/combine.js)
  out.drawings = combineDrawings(out.drawings || [], out.name).drawings;
  return out;
}

/** Snapshot undo/redo. Call history.push(label) BEFORE mutating the document. */
export class History {
  constructor(doc) {
    this.doc = doc;
    this.undoStack = [];
    this.redoStack = [];
    this.limit = 150;
  }
  push(label = 'Edit', { marker } = {}) {
    this.undoStack.push({ label, data: this.doc.snapshot(marker) });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack.length = 0;
  }
  /** Drop the most recent snapshot (when an operation was cancelled after push). */
  discard() { this.undoStack.pop(); }
  canUndo() { return this.undoStack.length > 0; }
  canRedo() { return this.redoStack.length > 0; }
  undo() {
    const s = this.undoStack.pop();
    if (!s) return null;
    this.redoStack.push({ label: s.label, data: JSON.stringify(this.doc.data) });
    this.doc.data = JSON.parse(s.data);
    this.doc._paramCache = null;
    return s.label;
  }
  redo() {
    const s = this.redoStack.pop();
    if (!s) return null;
    this.undoStack.push({ label: s.label, data: JSON.stringify(this.doc.data) });
    this.doc.data = JSON.parse(s.data);
    this.doc._paramCache = null;
    return s.label;
  }
  clear() { this.undoStack.length = 0; this.redoStack.length = 0; }
}

export { clone };
