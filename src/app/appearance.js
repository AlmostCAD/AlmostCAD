// Appearances (0.18, MODIFY > Appearance), the app's side of src/render/appearanceLayers.js: what the viewport
// draws each body and face in, faces found again after every rebuild, every change as one undo step (nothing rebuilds:
// an appearance never changes the model, its weight or the parts list), the browser's and the canvas's menu items, My
// Appearances (a folder on this PC) and Favorites (preferences). Installed onto App.prototype like actions.js.
import { App } from './App.js';
import { uid } from '../core/events.js';
import { ask } from '../ui/dom.js';
import { host } from '../io/host.js';
import { appearanceIdFor, appearanceById } from '../render/appearances.js';
import * as L from '../render/appearanceLayers.js';

const P = App.prototype;

// ------------------------------------------------------------------ what each body shows
/** The appearance layers' view of the last rebuild (bodies with their defaults, components), kept until a change. */
P.appearanceCtx = function () {
  const c = this._apCtx;
  if (c && c.list === this.bodyList && c.stamp === this._apStamp) return c.ctx;
  const doc = this.doc;
  const comps = this.components();
  const known = new Set(comps.map((x) => x.id));
  const bodies = (this.bodyList || []).map((b) => ({
    id: b.id,
    comp: b.comp && known.has(b.comp) ? b.comp : null,
    defaultId: appearanceIdFor({ materialId: doc.materialOf(b.id) || null, kind: b.kind, part: b.meta?.part || null, frameFamily: b.meta?.frame?.family || null }),
  }));
  // a copied component takes its source's appearance until it has its own; a linked copy (#88) its component's, a
  // component inside one the component it shows
  const srcOf = (x) => x.src || x.mirrorOf || x.link || null;
  const ctx = L.layerCtx(bodies, comps.map((x) => ({ id: x.id, parent: x.parent || null, ...(srcOf(x) ? { src: srcOf(x) } : {}) })));
  this._apCtx = { list: this.bodyList, stamp: this._apStamp, ctx };
  return ctx;
};
/** Where a body's appearance comes from: {id, source, at} (appearanceLayers.effective). */
P.appearanceOfBody = function (bodyId) { return L.effective(this.doc.data, this.appearanceCtx(), bodyId); };
/** The appearance a body shows whole. */
P.appearanceShown = function (bodyId) { return this.appearanceOfBody(bodyId).id; };
/** The appearance set on a body, its component or the top level (null: it shows its default). */
P.appearanceSet = function (bodyId) { const e = this.appearanceOfBody(bodyId); return e.source === 'default' ? null : e.id; };
/**
 * An appearance as this design shows it now — an edit in progress in EDIT APPEARANCE first (it shows on every body
 * before it is kept) — else its copy in the design, else the library's; null when none has it.
 */
P.appearanceRecord = function (id) {
  const p = this._apPreview;
  return p && p.id === id ? p.rec : L.recordOf(this.doc.data, id);
};
/** An appearance as the design keeps it (what is saved and undone): never an edit in progress. */
P.appearanceSaved = function (id) { return L.recordOf(this.doc.data, id); };
/**
 * EDIT APPEARANCE's edit in progress, shown on every body and face showing that appearance (and its swatch) while
 * the design itself is untouched: Done keeps it as one undo step, Cancel just lets it go (nothing to undo, the redo
 * list stays). null: no edit in progress.
 */
P.setAppearancePreview = function (id, rec) {
  const was = this._apPreview;
  this._apPreview = id && rec ? { id, rec } : null;
  if (!was && !this._apPreview) return;
  this.vp.restyleBodies();
  this.emit('appearancePreview', id || was?.id || null);
};

/**
 * One undo step for an appearance change: mutate(data) changes the design's plain data (it runs on a copy first, so a
 * change that changes nothing — the finish already there, nothing unused to delete, an edit back where it began —
 * leaves no step and the redo list as it was). Resolves true when it changed the design.
 */
P.appearanceStep = function (label, mutate) {
  const before = JSON.stringify(this.doc.data);
  const trial = JSON.parse(before);
  mutate(trial);
  if (JSON.stringify(trial) === before) return false;
  this.editState(label, (doc) => mutate(doc.data));
  return true;
};

/**
 * After anything that can change what bodies show (an appearance applied or edited, a physical material, undo, a
 * rebuild): the bodies are drawn again from the layers, their faces found again, and the dialog told.
 */
P.refreshAppearances = function () {
  this._apStamp = (this._apStamp || 0) + 1;
  this.vp.restyleBodies();
  this._faceResolving = this.resolveFaceAppearances().catch((e) => console.warn('[appearance] faces:', e.message));
  this.emit('appearances');
  return this._faceResolving;
};
/** Resolves once the faces of the last change are found again (what the viewport and the tool read are then current). */
P.appearancesSettled = function () { return this._faceResolving || Promise.resolve(); };

/**
 * Faces with appearances of their own, found again by their signatures (after a rebuild their numbers can change);
 * a copy without a list of its own shows its source's faces as the source had them when the copy was made (Move/Copy,
 * Mirror and Pattern copy a body face for face: the source's entries are found in the source as it stood at the copy's
 * feature, so a fillet on the source later leaves the copy's faces alone; a copy changed since — a fillet on it —
 * shows none). Sets the viewport's face maps and keeps, per body, which of its own entries is which face now (faceRes:
 * a face given another appearance replaces its entry).
 */
P.resolveFaceAppearances = async function () {
  const tok = (this._faceTok = (this._faceTok || 0) + 1);
  const data = this.doc.data, vp = this.vp;
  const want = [], copies = [];
  // a linked copy's body (#88) shows its component's body's faces, face for face (that body hidden or not)
  const mirrors = (this.bodyList || []).filter((b) => b.mirror && vp.bodies.has(b.id) && !L.faceEntries(data, b.id).length);
  const hiddenRoots = new Set(mirrors.map((b) => b.mirror.root).filter((r) => !vp.bodies.has(r) && L.faceEntries(data, r).length));
  for (const id of [...vp.bodies.keys(), ...hiddenRoots]) {
    L.faceEntries(data, id).forEach((e, k) => want.push({ owner: id, k, ref: e.ref, appearance: e.appearance }));
    const src = vp.bodies.has(id) && !this.bodyById?.(id)?.mirror ? L.faceSource(data, id) : null;
    if (src) copies.push({ id, src, step: this.copyStep(id, src) });
  }
  let found = [];
  if (want.length) {
    // faceTwins: a face that moved far (the end of a plate made twice as long) is still found when it is the only face
    // of its kind facing its way, so the finish follows its face 
    try { found = await this.kernel.call('resolveRefs', { index: this.doc.marker - 1, refs: want.map((w) => w.ref), faceTwins: true }); } catch { found = []; }
  }
  if (tok !== this._faceTok) return;
  const maps = new Map(), res = new Map();
  want.forEach((w, n) => {
    const f = found?.[n];
    if (!f || !(vp.bodies.has(f.bodyId) || hiddenRoots.has(f.bodyId))) return; // lost (gone, or rolled back): kept, shown nowhere
    if (!maps.has(f.bodyId)) maps.set(f.bodyId, new Map());
    maps.get(f.bodyId).set(f.i, w.appearance);       // a later entry for the same face wins
    if (!res.has(w.owner)) res.set(w.owner, []);
    res.get(w.owner).push({ k: w.k, i: f.i, bodyId: f.bodyId });
  });
  // copies: the source's entries found in the source as it stood at the copy's feature (one look per source and step)
  const atStep = new Map();
  for (const c of copies) {
    if (c.step === null) continue;
    const key = `${c.step}:${c.src}`;
    if (!atStep.has(key)) {
      const entries = L.faceEntries(data, c.src);
      let then = [];
      try { then = await this.kernel.call('resolveRefs', { index: c.step, refs: entries.map((e) => e.ref), faceTwins: true }); } catch { then = []; }
      if (tok !== this._faceTok) return;
      const m = new Map();
      entries.forEach((e, n) => { if (then?.[n]) m.set(then[n].i, e.appearance); });
      atStep.set(key, m);
    }
    const src = atStep.get(key);
    if (!src.size) continue;
    const same = await this.sameFaces({ id: c.src, index: c.step }, { id: c.id, index: this.doc.marker - 1 }, [...src.keys()]).catch(() => false);
    if (tok !== this._faceTok) return;
    if (same) maps.set(c.id, new Map(src));
  }
  for (const b of mirrors) { const m = maps.get(b.mirror.root); if (m) maps.set(b.id, new Map(m)); }
  for (const r of hiddenRoots) maps.delete(r);
  this.faceMaps = maps;
  this.faceRes = res;
  for (const id of vp.bodies.keys()) vp.setFaceAppearances(id, maps.get(id) || null);
  this.emit('faceAppearances');
};

/**
 * The timeline step (feature index) at which a copy was made from `srcId`: the feature in the copy's id
 * ("<feature>:<source>[:n]") whose source is it, following a copy of a copy back; null when there is none here.
 */
P.copyStep = function (copyId, srcId) {
  let id = String(copyId);
  for (let guard = 0; guard < 16; guard++) {
    const k = id.indexOf(':');
    if (k < 0) return null;
    const srcs = L.copySources(id);
    if (srcs.includes(srcId)) {
      const i = this.doc.featureIndex(id.slice(0, k));
      return i >= 0 && i < this.doc.marker ? i : null;
    }
    // a copy of a copy: on through the copy it was made from (the one that is a copy itself)
    id = srcs.find((s) => s.includes(':')) ?? srcs[0];
  }
  return null;
};

/**
 * Are a copy's faces its source's, face for face (as many, and those faces of the same kind and size)? a / b: {id,
 * index} — a body as it stood after a timeline step (the source at its copy's step, the copy now).
 */
P.sameFaces = async function (a, b, faces) {
  if (this._topoList !== this.bodyList) { this._topoList = this.bodyList; this._topoAt = new Map(); }
  const sigs = async ({ id, index }) => {
    const key = `${index}:${id}`;
    if (!this._topoAt.has(key)) this._topoAt.set(key, await this.kernel.call('topoSigs', { index, bodyId: id }).catch(() => null));
    return this._topoAt.get(key);
  };
  const x = await sigs(a), y = await sigs(b);
  if (!x || !y || x.faces.length !== y.faces.length) return false;
  const close = (p, q) => Math.abs((p ?? 0) - (q ?? 0)) <= 1e-5 * Math.max(1, Math.abs(p ?? 0));
  return faces.every((i) => x.faces[i] && y.faces[i] && x.faces[i].t === y.faces[i].t && close(x.faces[i].a, y.faces[i].a) && close(x.faces[i].r, y.faces[i].r));
};

// ------------------------------------------------------------------ applying (one undo step each)
/**
 * Picks (the selection's kind of items, or a drop target) as appearance targets: a body, a component, the top level
 * ({kind: 'top'}), a face ({kind: 'face', bodyId, i}).
 */
P.appearanceTargets = function (items) {
  const out = [];
  const seen = new Set();
  for (const it of items) {
    let t = null;
    // a linked copy's body is its component's body (#88): the appearance goes there, and every copy shows it
    if (it.kind === 'face' && it.bodyId) t = { kind: 'face', bodyId: this.bodyRoot(it.bodyId), i: it.i };
    else if (it.kind === 'body' && it.bodyId) t = { kind: 'body', id: this.bodyRoot(it.bodyId) };
    else if (it.kind === 'comp' && it.comp) t = { kind: 'comp', id: it.comp };
    else if (it.kind === 'top') t = { kind: 'top' };
    if (!t) continue;
    const key = t.kind === 'face' ? `f:${t.bodyId}:${t.i}` : `${t.kind}:${t.id ?? ''}`;
    if (!seen.has(key)) { seen.add(key); out.push(t); }
  }
  return out;
};

/** A target's name in words (the Keep / Remove question, tool replies). */
P.appearanceTargetName = function (t) {
  if (t.kind === 'body') return this.doc.bodyState(t.id).name || 'the body';
  if (t.kind === 'comp') return this.compName(t.id);
  if (t.kind === 'top') return this.doc.name;
  return `a face of ${this.doc.bodyState(t.bodyId).name || 'a body'}`;
};

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const andList = (a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

/** The question asked when what is dropped on has appearances of its own inside: 'keep' | 'remove' | 'cancel'. */
P.askKeepOverrides = function (targets, kids, rec) {
  const named = targets.filter((t) => t.kind !== 'face');
  const allBodies = named.every((t) => t.kind === 'body'), allComps = named.every((t) => t.kind === 'comp');
  const what = named.length === 1 ? this.appearanceTargetName(named[0])
    : allBodies ? `the ${named.length} picked bodies` : allComps ? `the ${named.length} picked components` : 'the picked bodies and components';
  const onlyFaces = !kids.comps.length && !kids.bodies.length;
  const text = onlyFaces
    ? `Some faces of ${what} have appearances of their own.\n\nKeep: those faces stay as they are, the rest of ${what} takes ${rec.name}.\nRemove: all of ${what} takes ${rec.name}.`
    : `Some parts of ${what} have appearances of their own (${andList([
      ...(kids.comps.length ? [plural(kids.comps.length, 'component', 'components')] : []),
      ...(kids.bodies.length ? [plural(kids.bodies.length, 'body', 'bodies')] : []),
      ...(kids.faces ? [plural(kids.faces, 'face', 'faces')] : []),
    ])}).\n\nKeep: those stay as they are, the rest of ${what} takes ${rec.name}.\nRemove: all of ${what} takes ${rec.name}.`;
  return ask('Apply appearance', text, [{ key: 'keep', label: 'Keep', primary: true }, { key: 'remove', label: 'Remove' }]);
};

/**
 * The stored references of faces a change is about to touch: a face target gets its signature, the positions of the
 * body's own entries that are that face now (they are replaced), and a copy showing its source's faces gets them as its
 * own first (its own list then takes over from the source's).
 */
P.faceTargetRefs = async function (targets) {
  const out = [];
  const inherit = new Map();
  for (const t of targets) {
    if (t.kind !== 'face') { out.push(t); continue; }
    const ref = await this.refFor({ kind: 'face', bodyId: t.bodyId, i: t.i }, undefined, { names: false });
    const replace = (this.faceRes?.get(t.bodyId) || []).filter((r) => r.i === t.i && r.bodyId === t.bodyId).map((r) => r.k);
    out.push({ kind: 'face', bodyId: t.bodyId, i: t.i, ref, replace });
    if (L.faceSource(this.doc.data, t.bodyId) && !inherit.has(t.bodyId)) {
      const shown = [...(this.faceMaps?.get(t.bodyId) || [])];
      const own = [];
      for (const [i, appearance] of shown) own.push({ ref: await this.refFor({ kind: 'face', bodyId: t.bodyId, i }, undefined, { names: false }), appearance, i });
      inherit.set(t.bodyId, own);
    }
  }
  return { targets: out, inherit };
};

/**
 * Apply an appearance (a record from any library, or the design's) to targets — one undo step. keep: what to do with
 * appearances set inside them (true / false); undefined asks (Keep / Remove) when there are any. Resolves true
 * when it applied, false when the question was closed.
 */
P.applyAppearance = async function (rec, targets, { keep } = {}) {
  const clean = L.cleanRecord(rec);
  if (!clean) throw new Error('That appearance cannot be used (it has no name or color)');
  if (!targets.length) return false;
  const ctx = this.appearanceCtx();
  const kids = L.childOverrides(this.doc.data, ctx, targets.filter((t) => t.kind !== 'face'));
  if (keep === undefined) {
    if (kids.comps.length || kids.bodies.length || kids.faces) {
      const a = await this.askKeepOverrides(targets, kids, clean);
      if (a === 'cancel') return false;
      keep = a === 'keep';
    } else keep = true;
  }
  const { targets: ts, inherit } = await this.faceTargetRefs(targets);
  this.appearanceStep('Apply appearance', (data) => {
    for (const [bodyId, own] of inherit) {
      const st = L.bodyEntry(data, bodyId);
      // the copy's inherited faces as its own (the face being given one now is replaced below)
      st.faceAppearances = own.filter((e) => !ts.some((t) => t.kind === 'face' && t.bodyId === bodyId && t.i === e.i)).map((e) => ({ ref: e.ref, appearance: e.appearance }));
    }
    L.assign(data, ctx, ts, clean, { keep });
  });
  await this.appearancesSettled();
  return true;
};

/**
 * Remove Appearance Override on targets: a body's own (and its faces'), a component's, the top level's, a face's —
 * one undo step. Resolves the number of targets that had one.
 */
P.removeAppearanceOverride = async function (targets) {
  const ctx = this.appearanceCtx();
  const data = this.doc.data;
  const prepared = [];
  for (const t of targets) {
    if (t.kind !== 'face') { if (L.hasOverride(data, ctx, t)) prepared.push(t); continue; }
    const positions = (this.faceRes?.get(t.bodyId) || []).filter((r) => r.i === t.i && r.bodyId === t.bodyId).map((r) => r.k);
    if (positions.length) { prepared.push({ kind: 'face', bodyId: t.bodyId, positions }); continue; }
    // a copy showing its source's faces: its own list, without this face
    if (L.faceSource(data, t.bodyId) && this.faceMaps?.get(t.bodyId)?.has(t.i)) {
      const own = [];
      for (const [i, appearance] of this.faceMaps.get(t.bodyId)) if (i !== t.i) own.push({ ref: await this.refFor({ kind: 'face', bodyId: t.bodyId, i }, undefined, { names: false }), appearance });
      prepared.push({ kind: 'faces-own', bodyId: t.bodyId, own });
    }
  }
  if (!prepared.length) return 0;
  this.appearanceStep('Remove appearance override', (data) => {
    for (const t of prepared) {
      if (t.kind === 'faces-own') L.bodyEntry(data, t.bodyId).faceAppearances = t.own;
      else L.removeOverride(data, ctx, t);
    }
  });
  await this.appearancesSettled();
  return prepared.length;
};

/** Is there an override on this target (a body, component, the top level, or a face shown in one)? */
P.hasAppearanceOverride = function (t) {
  if (t.kind === 'face') return !!this.faceMaps?.get(t.bodyId)?.has(t.i);
  return L.hasOverride(this.doc.data, this.appearanceCtx(), t);
};

/**
 * The menu rows for a body, a component or the top level: Appearance… (the dialog, with them picked; the design's row:
 * nothing picked) and, when it has one, Remove Appearance Override.
 */
P.appearanceMenuItems = function (target, items) {
  return [
    { label: 'Appearance…', icon: 'appearance', action: () => this.runWith('appearance', items) },
    ...(this.hasAppearanceOverride(target) ? [{ label: 'Remove Appearance Override', icon: 'appearance-remove', action: () => this.removeAppearanceOverride([target]) }] : []),
  ];
};

/** The canvas's right-click list: Remove Appearance Override for the picks that carry one (faces, bodies, components). */
P.pickedAppearanceItems = function () {
  const ts = this.appearanceTargets(this.selection).filter((t) => this.hasAppearanceOverride(t));
  return ts.length ? [{ label: 'Remove Appearance Override', icon: 'appearance-remove', action: () => this.removeAppearanceOverride(ts) }] : [];
};

// ------------------------------------------------------------------ the design's appearances (In This Design)
/** In This Design: [{id, record, used, onlyDefault}]. */
P.appearancesInDesign = function () { return L.inDesign(this.doc.data, this.appearanceCtx()); };

/** A library appearance dropped into In This Design: in the design, set nowhere yet. */
P.addAppearanceToDesign = function (rec) {
  if (L.ownRecord(this.doc.data, rec.id)) return false;
  return this.appearanceStep('Add appearance', (data) => { if (!L.addToDesign(data, rec)) throw new Error('That appearance cannot be used'); });
};
/** One In This Design swatch dropped on another: everything showing `fromId` shows `rec`. */
P.replaceAppearance = function (fromId, rec) {
  if (fromId === rec.id) return 0;
  const ctx = this.appearanceCtx();
  let n = 0;
  this.appearanceStep('Replace appearance', (data) => { n = L.replaceAll(data, ctx, fromId, rec); });
  return n;
};
P.duplicateAppearance = function (id) {
  const newId = uid('design');
  let r = null;
  this.appearanceStep('Duplicate appearance', (data) => { r = L.duplicate(data, id, newId); });
  return r;
};
P.deleteAppearance = function (id) {
  const ctx = this.appearanceCtx();
  this.appearanceStep('Delete appearance', (data) => L.deleteAppearance(data, ctx, id));
};
/** Unassign and Delete. Resolves how many bodies still show it (as their physical material's). */
P.unassignAndDeleteAppearance = function (id) {
  const ctx = this.appearanceCtx();
  let left = 0;
  this.appearanceStep('Unassign and delete appearance', (data) => { left = L.unassignAndDelete(data, ctx, id); });
  return left;
};
P.deleteUnusedAppearances = function () {
  const ctx = this.appearanceCtx();
  let n = 0;
  this.appearanceStep('Delete unused appearances', (data) => { n = L.deleteUnused(data, ctx); });
  return n;
};
/**
 * EDIT APPEARANCE's Done (and the tool's edit): the design's copy of an appearance becomes `rec` — one undo step,
 * none when nothing changed. Returns the record the design keeps.
 */
P.editAppearance = function (id, rec) {
  let kept = null;
  const now = L.cleanRecord(this.appearanceSaved(id));
  const next = L.cleanRecord({ ...rec, id });
  if (!next) throw new Error('That appearance needs a name and a color');
  // an edit that ends where it began keeps nothing (a library one stays out of the design)
  if (now && JSON.stringify(now) === JSON.stringify(next)) return now;
  this.appearanceStep('Edit appearance', (data) => { kept = L.setRecord(data, id, next); });
  return kept || L.cleanRecord(this.appearanceSaved(id));
};
/** Select Objects Applied To: the bodies showing it whole and the faces showing it. */
P.appearanceObjects = function (id) {
  const items = [];
  for (const bid of this.vp.bodies.keys()) if (this.appearanceShown(bid) === id) items.push({ kind: 'body', bodyId: bid });
  for (const [bid, m] of this.faceMaps || []) for (const [i, a] of m) if (a === id) items.push({ kind: 'face', bodyId: bid, i });
  return items;
};

// ------------------------------------------------------------------ Favorites (preferences) and My Appearances (a folder)
const apPrefs = (app) => {
  const a = app.prefs.appearance;
  if (!a || typeof a !== 'object' || Array.isArray(a)) app.prefs.appearance = {};
  return app.prefs.appearance;
};
/** Favorites: the records kept (as they were when added). */
P.appearanceFavorites = function () {
  const favs = Array.isArray(apPrefs(this).favorites) ? apPrefs(this).favorites : [];
  return favs.map((f) => L.cleanRecord(f?.record) || appearanceById(f?.id)).filter(Boolean);
};
P.isFavoriteAppearance = function (id) { return this.appearanceFavorites().some((r) => r.id === id); };
P.setFavoriteAppearance = function (rec, on) {
  const a = apPrefs(this);
  const favs = (Array.isArray(a.favorites) ? a.favorites : []).filter((f) => f?.id !== rec.id);
  if (on) { const r = L.cleanRecord(rec); if (r) favs.push({ id: r.id, record: r }); }
  a.favorites = favs;
  this.savePrefs();
  this.emit('appearanceLibrary');
};
/** A dialog setting kept in the preferences (Apply To, the library shown, the open folders). */
P.appearancePref = function (key, value) {
  const a = apPrefs(this);
  if (value === undefined) return a[key];
  a[key] = value;
  this.savePrefs();
  return value;
};

/** My Appearances: {folder, items: [{file, record}]} (records cleaned; a file that is no appearance is left out). */
P.myAppearances = async function ({ fresh = false } = {}) {
  if (!fresh && this._myAp) return this._myAp;
  try {
    const r = await host.myAppearancesList();
    const items = (r.items || []).map((it) => ({ file: it.file, record: L.cleanRecord(it.record) })).filter((it) => it.record);
    this._myAp = { folder: r.folder || null, items, problems: r.problems || [] };
  } catch (e) {
    this._myAp = { folder: null, items: [], problems: [], error: e.message || String(e) };
  }
  return this._myAp;
};
/**
 * Copy to My Appearances: the record as a file of its own. A library appearance gets an id of its own there (a finish
 * kept as a file never stands in for the library's); a design's or My Appearances' keeps its id (saved again: the
 * same file). Resolves {path, record}.
 */
P.copyToMyAppearances = async function (rec) {
  const r = L.cleanRecord(rec);
  if (!r) throw new Error('That appearance cannot be kept');
  const keepId = !appearanceById(r.id);
  const record = { ...r, id: keepId ? r.id : uid('my'), source: r.source || 'design' };
  const out = await host.myAppearanceSave({ record });
  await this.myAppearances({ fresh: true });
  this.emit('appearanceLibrary');
  return { path: out.path, file: out.file, record };
};
/** Show in Folder: Windows Explorer opens My Appearances with the finish's file picked. */
P.showMyAppearanceFile = async function (file) {
  const my = await this.myAppearances();
  if (!my.folder || !file) return false;
  const sep = my.folder.includes('\\') ? '\\' : '/';
  await host.showItemInFolder(`${my.folder}${sep}${file}`).catch(() => {});
  return true;
};
/** Delete from My Appearances: to the Recycle Bin (never gone for good). */
P.deleteMyAppearance = async function (file) {
  const out = await host.myAppearanceDelete({ file });
  await this.myAppearances({ fresh: true });
  this.emit('appearanceLibrary');
  return out;
};
