// Base class for dialog-driven feature commands (create + edit), with live preview, picking routed
// to the active selection input, and in-canvas manipulators.
import { CommandDialog } from '../ui/dialog.js';
import { uid } from '../core/events.js';
import { toast, h } from '../ui/dom.js';
import { pickWords, hoverWords } from '../doc/pickwords.js';
import { pick } from '../view/picking.js';
import { normalizeItem } from '../app/App.js';
import { samePick } from '../app/selection.js';

/** The "New Component" operation names the component it makes (Component1, Component2...) once, a name no component has. */
function nameNewComp(f, doc, app) {
  if (f.op !== 'newComp' || f.newCompName) return;
  let n = doc.nextName('Component');
  while (app?.compNameTaken?.(n)) n = doc.nextName('Component');
  f.newCompName = n;
}

/** An input given through automation that the command cannot use: the caller's mistake, reported, not logged. */
export const inputError = (message) => Object.assign(new Error(message), { userInput: true });

export class FeatureCommand {
  constructor(app, def, editing = null) {
    this.app = app;
    this.def = def;
    this.id = def.id;
    this.editing = editing;     // feature (doc form) when editing
    this.manips = [];
    this.offs = [];
  }

  get title() { return (this.editing ? `EDIT ${this.def.label}` : this.def.label).toUpperCase(); }
  /** The hint pill: a command's own words, else what its active selection box asks for. */
  get hint() { return this._hint ?? this.dlg?.activeSel?.prompt; }
  set hint(v) { this._hint = v; }

  async start() {
    const app = this.app;
    if (this.editing) {
      this.savedMarker = app.doc.marker;
      const k = app.doc.featureIndex(this.editing.id);
      if (app.doc.marker !== k) { app.doc.setMarker(k); await app.regenerate(k); }
    }
    this.dlg = new CommandDialog(app, { title: this.title, icon: this.def.icon, onOK: () => this.commit(), onCancel: () => this.cancel() });
    // a command that can refuse (problem(): a grounded component, an anchor loop) keeps OK off while it does
    if (this.problem) this.dlg.blocked = () => this.problem();
    try {
      await this.build(this.dlg, this.editing);
    } catch (e) {
      // a dialog that could not be built: closed, and an edit puts the timeline back where it was
      this.dlg.close();
      this.dlg = null;
      if (this.editing && this.savedMarker !== undefined) { app.doc.setMarker(this.savedMarker); await app.regenerate(app.doc.featureIndex(this.editing.id)); }
      throw e;
    }
    this.dlg.onChange((id, inp) => { if (inp?.type === 'selection') this.syncSelectionDisplay(); this.changed(id); });
    // a fillet or chamfer that failed names the edges that broke it: they are lit red (a failed
    // selection), the rest of the selection stays as it is
    this.offs.push(app.on('previewError', (m, faulty) => { this.dlg.message(m, 'error'); this.showFaulty(faulty); }));
    this.offs.push(app.on('previewOk', (r) => { this.dlg.message(r.status === 'warn' ? r.message : '', 'warn'); this.showFaulty(null); }));
    app.setCommand(this);
    this.syncSelectionDisplay();
    this.changed();
    this.dlg.refresh();
  }

  /** Subclasses add dialog inputs here. */
  async build() {}
  /** Subclasses return the doc-form feature for preview (numbers allowed in *Param fields) or null. */
  docForm() { return null; }
  /** Subclasses write params + fields into the feature for commit. */
  async fill() {}

  index() { return this.editing ? this.app.doc.featureIndex(this.editing.id) : this.app.doc.marker; }

  changed() {
    if (!this.dlg) return;
    let f = null;
    try { f = this.docForm(); } catch (e) { this.dlg.message(e.message, 'error'); }
    this.updateManips?.();
    if (f && this.dlg.allValid()) { this.dlg.message(''); this.app.preview(f, this.index()); }
    else { this.app.clearPreview(); this.showFaulty(null); }
  }

  /**
   * The picked edges the last preview named as breaking it ([{ body, i }] in the state before the feature, what
   * the canvas shows while the dialog is open), lit in the problem red; null or [] = none.
   */
  showFaulty(faulty) {
    this.faulty = faulty?.length ? faulty.map(({ body, i }) => ({ kind: 'edge', bodyId: body, i })) : [];
    this.app.vp.setProblem(this.faulty);
  }

  /** Selected items of every selection input -> shown highlighted. */
  syncSelectionDisplay() {
    const items = [];
    for (const inp of this.dlg.inputs.values()) if (inp.type === 'selection') items.push(...inp.items);
    this.app.setSelection(items);
    this.app.sketchLayer?.rebuild();
    this.nameBoxes();
  }

  /**
   * (0.103.0) What each box's face and edge picks are, for its hover: "Face made by Extrude1, end", "Edge of
   * Extrude1 between the end and the side of line 3". Stored picks carry their name; new ones are asked of the kernel.
   */
  async nameBoxes() {
    const tok = (this._nameTok = (this._nameTok || 0) + 1);
    const app = this.app;
    for (const inp of this.dlg?.inputs.values() || []) {
      if (inp.type !== 'selection') continue;
      const picks = inp.items.filter((it) => it.kind === 'face' || it.kind === 'edge');
      if (!picks.length) { inp.tipInfo = null; continue; }
      const ask = picks.filter((it) => it.nm === undefined && it.bodyId && Number.isInteger(it.i));
      let names = [];
      if (ask.length) {
        try { names = (await app.kernel.call('pickNames', { index: this.index() - 1, items: ask.map((it) => ({ bodyId: it.bodyId, kind: it.kind, i: it.i })) })).names || []; } catch { names = []; }
      }
      if (tok !== this._nameTok) return;
      const asked = new Map(ask.map((it, k) => [it, names[k]]));
      const lines = picks.map((it) => hoverWords(app.doc, it.kind, it.nm ?? asked.get(it))
        || `${it.kind === 'edge' ? 'Edge' : 'Face'} of ${app.doc.bodyState?.(it.bodyId || it.body)?.name || 'a body'}`);
      inp.tipInfo = () => ({ title: inp.label, desc: lines.slice(0, 12).map((l) => h('div', null, l)).concat(lines.length > 12 ? [h('div', null, `and ${lines.length - 12} more`)] : []) });
    }
  }

  // ------------------------------------------------------------------ picking
  pickWith(filter, x, y) {
    const app = this.app;
    let best = null;
    const consider = (it) => { if (it && (!best || (it.dist ?? 0) < (best.dist ?? 0))) best = it; };
    if (filter.has('sketchPoint')) consider(pickSketchPoint(app, x, y));
    if (filter.has('sketchLine') || filter.has('sketchCurve')) {
      const c = app.sketchLayer.pickCurve(x, y, filter.has('sketchCurve') ? null : ['line']);
      if (c) return c;
    }
    if (best) return best;
    const bodyKinds = new Set([...filter].filter((k) => ['vertex', 'edge', 'face', 'body', 'plane', 'axis', 'point'].includes(k)));
    let bodyHit = bodyKinds.size ? pick(app.vp, x, y, bodyKinds) : null;
    if (bodyHit) bodyHit = normalizeItem(bodyHit);
    if (filter.has('profile')) {
      const p = app.sketchLayer.pickProfile(x, y);
      if (p) {
        if (!bodyHit || bodyHit.kind !== 'face') return p;
        // prefer the profile when it's in front of (or coplanar with) the face
        const camPos = app.vp.nav.camera.position;
        const fd = Math.hypot(bodyHit.p[0] - camPos.x, bodyHit.p[1] - camPos.y, bodyHit.p[2] - camPos.z);
        if (p.dist <= fd + 1e-4 * fd) return p;
      }
    }
    return bodyHit;
  }

  pointerDown(info) {
    for (const m of this.manips) if (m.pointerDown(info)) { this._manipDrag = m; return true; }
    return false;
  }
  pointerMove(info) {
    if (this._manipDrag) { this._manipDrag.pointerMove(info); return true; }
    for (const m of this.manips) m.pointerMove(info);
    const sel = this.dlg?.activeSel;
    if (!sel) return false;
    const it = this.pickWith(sel.filter, info.x, info.y);
    // what lights up is what a click there would put in the box (Move's whole body or component)
    this.app.vp.setHover(it ? this.hoverFor(sel, it) : null);
    this.hoverMoved?.(it, info);
    const hr = it && it.kind === 'profile' ? it : null;
    if ((hr?.key || null) !== (this.app.sketchLayer.hoverRegion?.key || null)) { this.app.sketchLayer.hoverRegion = hr; this.app.sketchLayer.rebuild(); }
    return true;
  }
  /** The highlight for a pick under the cursor (a command whose box turns a face into its body shows the body). */
  hoverFor(sel, it) { return it && it.bodyId ? it : null; }

  // ------------------------------------------------------------------ regions, paint strokes, browser rows
  /** The kinds a window / crossing / freeform region gives the active box: bodies when it takes bodies, else its kinds. */
  regionKindsFor(sel) {
    const f = sel?.filter || new Set();
    if (f.has('body')) return new Set(['body']);
    return new Set([...f].filter((k) => k === 'face' || k === 'edge' || k === 'vertex'));
  }
  /** A finished region inside the command: what it holds goes into the active selection box. */
  regionSelect(reg, crossing) {
    const sel = this.dlg?.activeSel;
    if (!sel) return;
    const kinds = this.regionKindsFor(sel);
    if (!kinds.size) return;
    this.regionPick(this.app.regionItems(reg, crossing, kinds));
  }
  /** Things from a region (a set, a paint stroke) into the active box: added, never dropped; refused ones left out. */
  regionPick(items) {
    const sel = this.dlg?.activeSel;
    if (!sel || !items?.length) return;
    const add = [];
    this._quietPick = true;
    try {
      for (const it0 of items) {
        const it = { ...it0 };
        if (this.acceptPick && !this.acceptPick(sel, it)) continue;
        if (sel.items.some((x) => samePick(x, it)) || add.some((x) => samePick(x, it))) continue;
        add.push(it);
        if (!sel.multi) break;
      }
    } finally { this._quietPick = false; }
    if (!add.length) return;
    sel.set(sel.multi ? [...sel.items, ...add] : add.slice(0, 1));
    if (!sel.multi) this.dlg.advanceSelection(sel);
  }
  /** A paint stroke passing (x, y): what a click there would pick is added. */
  paintPick(x, y) {
    const sel = this.dlg?.activeSel;
    if (!sel) return;
    const it = this.pickWith(sel.filter, x, y);
    if (it) this.regionPick([it]);
  }
  /**
   * A body or component row clicked in the browser while the command is open: into the active box when the box takes it,
   * toggled like a canvas click. False: the box does not take it (the click does nothing while the command
   * is open: the command's picks stay as they are).
   */
  browserPick(item) {
    const sel = this.dlg?.activeSel;
    if (!sel?.filter) return false;
    const f = sel.filter;
    const fits = item.kind === 'comp' ? (f.has('comp') || !!this.takesComps?.(sel)) : (f.has('body') || (f.has('face') && !!this.takesBodies?.(sel)));
    if (!fits) return false;
    const it = { ...item };
    if (this.acceptPick && !this.acceptPick(sel, it)) return true;
    this.dlg.pickItem(it);
    return true;
  }
  pointerUp(info) {
    if (this._manipDrag) { this._manipDrag.pointerUp(info); this._manipDrag = null; return true; }
    return false;
  }
  click(info) {
    const sel = this.dlg?.activeSel;
    if (!sel) return true;
    const it = this.pickWith(sel.filter, info.x, info.y);
    if (!it) return true;
    if (this.acceptPick && !this.acceptPick(sel, it)) return true;
    // (0.113.0) a letter of a sketch text picks every letter (a second click lets them all go)
    if (it.group?.length > 1 && sel.multi) { pickGroup(sel, it.group); return true; }
    this.dlg.pickItem(it);
    return true;
  }
  key() { return false; }
  async enter() { if (this.dlg?.allValid()) await this.dlg.ok(); }

  // ------------------------------------------------------------------ commit / cancel
  async commit() {
    const app = this.app;
    const label = this.def.label;
    try {
      if (this.editing) {
        const fid = this.editing.id;
        // (an edit that is a command of its own names its undo step: Redefine Sketch Plane)
        await app.commit(this.editLabel?.() || `Edit ${this.editing.name}`, async (doc) => {
          const f = doc.feature(fid);
          await this.fill(f, doc, true);
          nameNewComp(f, doc, this.app);
          if (this.savedMarker !== undefined) doc.setMarker(Math.max(this.savedMarker, doc.featureIndex(fid) + 1));
        }, fid, { snapshotMarker: this.savedMarker });
      } else {
        const id = uid(this.def.featureType || this.def.id);
        await app.commit(label, async (doc) => {
          const f = { id, type: this.def.featureType || this.def.id, name: doc.nextName(this.def.baseName || label.replace(/\s+/g, '')) };
          await this.fill(f, doc, false);
          nameNewComp(f, doc, this.app);
          doc.addFeature(f);
          this.afterAdd?.(f, doc);
        }, this.app.doc.marker);
        const st = app.regen.status.get(id);
        if (st?.status === 'error') toast(`${label}: ${st.message}`, 'error', 6000);
      }
    } catch (e) {
      // a refusal (inputError) is the dialog's message, not a fault
      if (!e?.userInput) console.error(e);
      throw e;
    }
    this.cleanup();
    app.sketchLayer?.rebuild();
  }

  async cancel() {
    this.cleanup();
    if (this.editing && this.savedMarker !== undefined) {
      this.app.doc.setMarker(this.savedMarker);
      await this.app.regenerate(this.app.doc.featureIndex(this.editing.id));
    }
  }

  cleanup() {
    for (const m of this.manips) m.dispose();
    this.manips = [];
    for (const off of this.offs) off();
    this.offs = [];
    this.app.clearPreview();
    this.app.vp.setProblem([]);
    this.app.setSelection([]);
    this.app.sketchLayer.hoverRegion = null;
    this.app.vp.setHover(null);
    if (this.app.command === this) this.app.endCommand();
    this.dlg?.close();
  }

  /** Parameter helpers: create (or update when editing) a param for an input value. */
  param(f, doc, field, inp, kind, comment) {
    const existing = f[field];
    if (existing && doc.data.params[existing]) { doc.setParamExpr(existing, inp.expr); return existing; }
    const name = doc.newParam(inp.expr, kind, f.id, comment);
    f[field] = name;
    return name;
  }
  /** Current expression text of a param (for dialog defaults when editing). */
  exprOf(f, field, fallback) {
    const name = f?.[field];
    const p = name && this.app.doc.data.params[name];
    return p ? p.expr : fallback;
  }

  /** Convert body/face/edge selection items to stable refs (async, signature from worker). */
  async refs(items) {
    const out = [];
    const index = this.index() - 1;
    for (const it of items) {
      if (it.sig || it.kind === 'profile') { out.push(it); continue; }
      if (it.kind === 'face' || it.kind === 'edge') out.push(await this.app.refFor(it, index));
      else out.push(it);
    }
    return out;
  }
}

/** Quick refs for preview (index based; resolved against the same state). A stored pick keeps its name (0.103.0). */
export function quickRefs(items) {
  return items.filter((i) => i.kind === 'face' || i.kind === 'edge').map((i) => (i.sig ? { kind: i.kind, body: i.body, sig: i.sig, ...(i.nm ? { nm: i.nm } : {}) } : { kind: i.kind, body: i.bodyId, index: i.i }));
}

/** A stored face / edge pick as the feature keeps it (an item in a box also carries its body and index). */
export const storedRef = (r) => (r && (r.kind === 'edge' || r.kind === 'face') && r.sig
  ? { kind: r.kind, body: r.body ?? r.bodyId, sig: r.sig, ...(r.pm ? { pm: r.pm } : {}), ...(r.nm ? { nm: r.nm } : {}) } : r);

/**
 * (0.103.0) An Edit dialog's stored picks back in its box, each found again in the body as it stands before the step
 * (with its index: lit as picked, a click on one drops it). A pick that is gone is not put in the box: it shows red under
 * it as "(missing) <what it was>" (Edit Feature: reselect any missing geometry), and OK keeps the others.
 * toItem: a stored ref as the box's item. extra: items to add after (a shell's bodies).
 */
export async function restorePicks(cmd, sel, refs, { toItem = (r) => ({ ...r, bodyId: r.body }), extra = [], keep = () => null } = {}) {
  const list = (refs || []).filter(Boolean);
  // keep(r): an entry that is not a face or edge pick (a sketch curve of a path, a profile of a loft) as its item, in its place
  const kept = list.map((r) => keep(r) || null);
  const picks = list.filter((r, k) => !kept[k]);
  if (!picks.length) { sel.set([...kept, ...extra]); sel.setMissing?.([]); return; }
  sel.set([...list.map((r, k) => kept[k] || toItem(r)), ...extra]);
  let found = null;
  try { found = await cmd.app.kernel.call('resolveRefs', { index: cmd.index() - 1, refs: picks.map(storedRef) }); } catch { found = null; }
  if (!Array.isArray(found)) return;
  const items = [], missing = [];
  let j = 0;
  list.forEach((r, k) => {
    if (kept[k]) { items.push(kept[k]); return; }
    const hit = found[j++];
    if (!hit) missing.push(pickWords(cmd.app.doc, r, cmd.app.doc.bodyState?.(r.body)?.name || null));
    else items.push({ ...toItem(r), bodyId: hit.bodyId, i: hit.i });
  });
  sel.set([...items, ...extra]);
  sel.setMissing?.(missing);
}

/**
 * (0.103.0) A stored plane or axis back in its Edit box: one made from a face or edge pick ({ kind: 'face' | 'edge', ref })
 * goes through restorePicks (red "(missing) ..." under the box when it is gone); an origin or construction plane or axis,
 * or a sketch line, goes in as toItems makes it.
 */
export async function restoreStored(cmd, sel, stored, toItems) {
  if (stored && (stored.kind === 'face' || stored.kind === 'edge')) await restorePicks(cmd, sel, [stored.ref || stored]);
  else { sel.set(toItems(stored)); sel.setMissing?.([]); }
}

/** Pick a visible sketch point (hole centers etc.). */
export function pickSketchPoint(app, x, y) {
  // sketches put aside (RENDER, the flat pattern) are not there to pick
  if (!app.vp.groups.sketch.visible) return null;
  let best = null;
  for (const f of app.doc.activeFeatures()) {
    if (f.type !== 'sketch' || f.suppressed) continue;
    const vis = app.doc.data.sketchVis[f.id] !== false || (app.sketch && app.sketch.feature.id === f.id);
    if (!vis) continue;
    const sd = app.regen.sketches.get(f.id);
    if (!sd) continue;
    const fr = sd.frame;
    for (const [id, e] of Object.entries(f.sk.ents)) {
      if (e.t !== 'point' || e.origin) continue;
      const p = [fr.o[0] + fr.x[0] * e.x + fr.y[0] * e.y, fr.o[1] + fr.x[1] * e.x + fr.y[1] * e.y, fr.o[2] + fr.x[2] * e.x + fr.y[2] * e.y];
      const s = app.vp.toScreen(p);
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < 9 && (!best || d < best.px)) best = { kind: 'sketchPoint', sketch: f.id, id, p, px: d, key: `${f.id}:${id}`, dist: 0 };
    }
  }
  return best;
}

/** (0.113.0) A group of picks into a box at once: all in (those missing added), or all out when every one was in. */
function pickGroup(sel, group) {
  const k = (i) => `${i.sketch}|${i.key}`;
  const have = new Set(sel.items.map(k));
  const all = group.every((g) => have.has(k(g)));
  const out = new Set(group.map(k));
  sel.set(all ? sel.items.filter((i) => !out.has(k(i))) : [...sel.items, ...group.filter((g) => !have.has(k(g)))]);
}
