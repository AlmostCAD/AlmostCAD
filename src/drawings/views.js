// Drawing view geometry (renderer side): asks the kernel for the hidden-line projection of each view (sections cut and
// hatched, dimension anchors resolved against the current model so dimensions follow design changes), unfolds sheet
// metal for flat pattern views, and fetches JDuctCAM blanks for duct flat views (cached in the view so a drawing
// still opens when JDuctCAM is not running). Results are cached per view until the model regenerates.
// (0.64.0) A duct plan view draws the design's takeoff in plan (ductplan.js) over the architecture of the sheet it was
// read from (sheetbg.js: read once a session by AlmostTakeoff's engine, the duct drawn at once and the background when
// it is read). (0.92.0) A duct section view draws the takeoff cut along a line on a duct plan (ductsection.js).
import { isWeb } from '../core/web.js';
import { segPts, bendNote } from '../sheet/flat.js';
import { formatLength } from '../core/units.js';
import { viewFrame, sectionGeometry, scaleOf, styleOf } from './model.js';
import { ductFittings, jdBlank, jdStatus } from '../duct/jductcam.js';
import { buildModel } from '../takeoff/geometry.js';
import { orderKeys } from '../takeoff/engine.js';
import { takeoffStandards } from '../takeoff/std.js';
import { calOf, toPlan } from '../sheet/calib.js';
import { sheetBackground, fromBase64 } from '../sheet/underlay.js';
import { planItems, planCurves, planExtent, clearOfFeet, outsideFeet, clipPolys, coarseItems, fineItems, detailOf, hangerPlanItems } from './ductplan.js';
import { hangerParts, hangerSchedule, hangerRules } from '../takeoff/hangers.js';
import { getHangerTables } from '../takeoff/hangertables.js';
import { pieceLiner } from '../takeoff/job.js';
import { resolvePlanDims } from './plandims.js';
import { resolveSpots } from './spots.js';
import { onPlan, BACK_ALL } from './sheetbg.js';
import { keyPlanOf } from './shopstrips.js';
import { shopPieces, shopParts, drawingNumbers } from './shoppieces.js';
import { placeLabels } from './ductlabels.js';
import { pickTargets } from './ductpick.js';
import { modelPieceIds } from '../takeoff/cuts.js';
import { tempOn, tempSig, shows, labelVisible, bgShows, elemOf, catOf } from './temphide.js';
import { sectionItems } from './ductsection.js';
// --- 0.113.0 c115d --- exploded views, the symbols' anchors
import { normExplode } from '../motion/exploder.js';
import { explodeTrails } from './viewmods.js';
import { isSym } from './shopsyms.js';
import { hiddenOf, ownHidden, isHidden } from './viewhide.js';

/** FNV-1a of a string (a takeoff's signature: the plan is drawn again when it changes). */
function fnv(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

/** A duct plan's crop in plan inches: its own, else the whole of the job it shows (ViewEngine.planWhole). */
export function planBox(view, whole) {
  const c = view.crop;
  if (Array.isArray(c) && c.length === 4 && c.every(Number.isFinite) && c[2] > c[0] && c[3] > c[1]) return c.slice();
  return whole ? whole.slice() : null;
}

/** Inches of the sheet a duct plan shows round the duct: 5 ft (the rooms the duct runs by), at least 2 ft past the plan view's edge. */
export const PLAN_PAD = 60, PLAN_PAD_MIN = 24;
/** (0.82.0, update E2) Paper inches either side of a single line (Coarse) the background and the labels keep off. */
export const COARSE_BAND = 0.045;

/**
 * The part of the job a duct plan shows when it is not cropped: the duct with 5 ft round it (the rooms beside it and
 * their names), no further than the plan view it was read from reaches (vb: [x0, y0, x1, y1] plan inches) but 2 ft at
 * least. ext: the duct's extent.
 */
export function wholeOf(ext, vb = null) {
  if (!ext) return null;
  const out = [ext[0] - PLAN_PAD, ext[1] - PLAN_PAD, ext[2] + PLAN_PAD, ext[3] + PLAN_PAD];
  if (vb) {
    out[0] = Math.min(ext[0] - PLAN_PAD_MIN, Math.max(out[0], vb[0]));
    out[1] = Math.min(ext[1] - PLAN_PAD_MIN, Math.max(out[1], vb[1]));
    out[2] = Math.max(ext[2] + PLAN_PAD_MIN, Math.min(out[2], vb[2]));
    out[3] = Math.max(ext[3] + PLAN_PAD_MIN, Math.min(out[3], vb[3]));
  }
  return out;
}

const frac16 = (v) => formatLength(v, { format: 'fractional', denom: 16 });

/**
 * Body ids a view could show: the view's own list, else its sheet's (a part's sheet), else the drawing's, else every
 * body visible in DESIGN (before the view's own hidden bodies are left out: viewBodies).
 */
export function viewAllBodies(app, drawing, view, sheet = null) {
  const ids = view.bodies || sheet?.bodies || drawing.bodies;
  if (ids && ids.length) return ids;
  return [...app.vp.bodies.values()].filter((b) => b.visible !== false).map((b) => b.id);
}

/** Body ids a view shows: viewAllBodies less the bodies hidden in this view (0.118.0, viewhide.js). */
export function viewBodies(app, drawing, view, sheet = null) {
  const ids = viewAllBodies(app, drawing, view, sheet);
  const hid = sheet ? hiddenOf(sheet, view) : ownHidden(view) || [];
  return hid.length ? ids.filter((id) => !isHidden(hid, id)) : ids;
}

/** (0.118.0) What a view that hides every body it could show says where it sits. */
export const allHiddenWords = 'Every body is hidden in this view: right-click it > Show All in View, or Edit View > Bodies';

// 0.114.0: what a view says of the mesh bodies it cannot draw
export const meshOnlyWords = (n) => `${n === 1 ? 'A mesh body is' : 'Mesh bodies are'} not drawn in views: Convert Mesh makes ${n === 1 ? 'it a solid' : 'them solids'}`;
export const meshLeftOutWords = (n) => `${n === 1 ? '1 mesh body is' : `${n} mesh bodies are`} left out of this view: Convert Mesh makes ${n === 1 ? 'it a solid' : 'them solids'}`;

/** Anchors of a view's dimensions that carry an edge reference: [{key, dim, slot, body, sig, at}]. */
function refAnchors(sheet, viewId) {
  const out = [];
  for (const dm of sheet.dims) {
    if (dm.view !== viewId) continue;
    const take = (an, slot) => { if (an?.body && an.sig) out.push({ dim: dm, slot, an }); };
    if (dm.kind === 'linear') { take(dm.a, 'a'); take(dm.b, 'b'); }
    else if (dm.kind === 'diameter' || dm.kind === 'radius') take(dm.circle, 'circle');
    else if (dm.kind === 'angular') dm.lines?.forEach((l, i) => { take(l[0], `l${i}0`); take(l[1], `l${i}1`); });
    // --- 0.113.0 c115d --- a symbol's leader end on an edge, a chamfer note's line ends
    else if (isSym(dm)) { take(dm.ta, 'ta'); take(dm.a, 'a'); take(dm.b, 'b'); }
  }
  for (const m of sheet.marks || []) {
    if (m.view !== viewId) continue;
    if (m.kind === 'centermark' && m.ref?.body && m.ref.sig) out.push({ mark: m, slot: 'c', an: m.ref });
  }
  return out;
}

/** Sample a flat-pattern loop (segments) into a closed flat polyline. */
function loopFlat(segs, rot) {
  const out = [];
  let last = null;
  for (const seg of segs) {
    for (const p of segPts(seg, 64)) {
      const q = rot(p);
      if (last && Math.hypot(q[0] - last[0], q[1] - last[1]) < 1e-7) continue;
      out.push(q[0], q[1]);
      last = q;
    }
  }
  if (out.length >= 4 && (out[0] !== out[out.length - 2] || out[1] !== out[out.length - 1])) out.push(out[0], out[1]);
  return out;
}

const bboxCenter = (lists) => {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const l of lists) for (const pl of l) for (let k = 0; k + 1 < pl.length; k += 2) {
    a = Math.min(a, pl[k]); c = Math.max(c, pl[k]); b = Math.min(b, pl[k + 1]); d = Math.max(d, pl[k + 1]);
  }
  return a <= c ? { center: [(a + c) / 2, (b + d) / 2], bbox: [a, b, c, d] } : { center: [0, 0], bbox: null };
};

export class ViewEngine {
  constructor(app) {
    this.app = app;
    this.cache = new Map(); // viewId -> {key, data}
    this.stopped = new Map(); // request -> data: a view the geometry engine stopped on (not asked again until the model changes)
    this.version = 0;
    this.bgStates = new Map(); // a takeoff sheet's asset -> { ready, bg, error, promise }: its architecture, read once
    this.plan$ = { sig: null, items: null }; // the takeoff's plan items, built again when the takeoff changes
  }

  /**
   * Forget everything (the model regenerated). A view the geometry engine stopped on stays as it is while the model is the same:
   * `keepStopped` is the regeneration that puts the design into the new engine after such a stop (App.kernelRestarted), which must
   * not ask for that view again — it would stop the new engine too, and the rebuild after that, for good.
   */
  invalidate({ keepStopped = false } = {}) { this.version++; this.cache.clear(); if (!keepStopped) this.stopped.clear(); }

  /** Kernel request parameters of a model view (base / projected / section), or null when it cannot be framed. */
  params(drawing, sheet, view) {
    const fr = viewFrame(sheet, view, drawing.style?.angle);
    if (!fr) return null;
    const p = {
      index: this.app.doc.marker - 1,
      ids: viewBodies(this.app, drawing, view.type === 'detail' ? sheet.views.find((v) => v.id === view.parent) || view : view, sheet),
      // (0.118.1 B9) the bodies hidden in it by their own ids: the engine leaves them out even where it takes a listed
      // body's '~' pieces with it
      hide: sheet ? hiddenOf(sheet, view.type === 'detail' ? sheet.views.find((v) => v.id === view.parent) || view : view) : ownHidden(view) || [],
      dir: fr.d, x: fr.x,
      hidden: styleOf(sheet, view) === 'hidden',
      tangent: view.tangent !== false,
      tol: Math.max(0.0005, 0.003 / scaleOf(sheet, view)),
      section: null,
      // (0.113.0) threads drawn the simplified way (a modeled thread never from its helix), with their lines and notes
      simple: true,
    };
    // --- 0.113.0 c115d --- an exploded view: the design's Explode, fully apart
    if (view.type === 'base' && view.explode) { p.offsets = normExplode(this.app.doc.data.explode).offsets; if (!Object.keys(p.offsets).length) delete p.offsets; }
    if (view.type === 'section') {
      const parent = sheet.views.find((v) => v.id === view.parent);
      const P = parent && viewFrame(sheet, parent, drawing.style?.angle);
      const g = P && sectionGeometry(P, view.section.a, view.section.b, view.section.toward);
      if (!g) return null;
      p.section = g.plane;
    }
    return { p, frame: fr };
  }

  /** Geometry of one view: {center, bbox, curves, circles, bodies, notes, frame, error}. */
  async compute(drawing, sheet, view, { temp = null } = {}) {
    if (view.type === 'detail') return null; // drawn from its parent's geometry
    if (view.type === 'flat') return this.flat(drawing, view);
    if (view.type === 'blank') return this.blank(drawing, view);
    // (0.75.0) a duct plan on screen with the sheet's Temporary Hide/Isolate (temphide.js); printed and exported without
    if (view.type === 'plan') return this.plan(drawing, view, { temp });
    // (0.92.0) a section through the takeoff, cut along a line on a duct plan
    if (view.type === 'ductsection') return this.ductSection(drawing, view);
    const pr = this.params(drawing, sheet, view);
    if (!pr) return { error: 'The view it is projected from is missing', center: [0, 0], curves: {} };
    // 0.114.0: mesh bodies (Insert Mesh) have no edges to project: a view of meshes only says so, one with solids too
    // draws the solids and says what it leaves out (Convert Mesh makes a mesh a solid)
    // (0.118.0) every body hidden in this view: it says so where it sits (nothing is asked of the geometry engine)
    if (!pr.p.ids.length && hiddenOf(sheet, view).length) return { error: allHiddenWords, center: [0, 0], curves: {}, allHidden: true };
    const meshes = pr.p.ids.filter((id) => this.app.vp.bodies.get(id)?.kind === 'mesh');
    if (meshes.length && meshes.length === pr.p.ids.length) return { error: meshOnlyWords(meshes.length), center: [0, 0], curves: {}, meshes: meshes.length };
    const anchors = refAnchors(sheet, view.id);
    // detail views on this view resolve their anchors in the same projection
    for (const dv of sheet.views) if (dv.type === 'detail' && dv.parent === view.id) anchors.push(...refAnchors(sheet, dv.id));
    const key = JSON.stringify({ ...pr.p, v: this.version, a: anchors.map((x) => [x.an.body, x.an.at, x.an.kind || '', x.an.sig?.m || x.an.sig?.c, x.an.t ?? '']) });
    const pin = (d) => { if (view.type === 'base' && !view.ref3 && d?.center3 && sheet.views.includes(view)) view.ref3 = d.center3; };
    const hit = this.cache.get(view.id);
    if (hit && hit.key === key) { pin(hit.data); return hit.data; }
    // what the engine's hidden-line projection depends on (not the sample tolerance, the line style or the anchors): the same body, state and
    // direction stops it again whichever sheet or scale asks
    const same = JSON.stringify({ index: pr.p.index, ids: pr.p.ids, dir: pr.p.dir, x: pr.p.x, section: pr.p.section });
    const k = this.app.kernel;
    let r;
    for (let tries = 0; ; tries++) {
      // a view the geometry engine stopped on is not asked for again until the model changes
      const was = this.stopped.get(same);
      if (was) return was;
      // after a stop the design is being put into a new engine: ask it when the design is back in it, not before (empty views)
      await k.rebuilt;
      if (this.app._kernelStale) return { error: 'The geometry engine stopped and the design is not in the new one yet: undo the last change, or save, close and open AlmostCAD again', center: [0, 0], curves: {} };
      try {
        r = await k.call('projectView', { ...pr.p, anchors: anchors.map((x) => ({ body: x.an.body, sig: x.an.sig, at: x.an.at || 'c', ...(x.an.kind ? { kind: x.an.kind } : {}), ...(x.an.made ? { made: true } : {}), ...(Number.isFinite(x.an.t) ? { t: x.an.t } : {}) })) });
        break;
      } catch (e) {
        if (!e.fatal) return { error: e.message || String(e), center: [0, 0], curves: {} };
        if (e.culprit) {
          // this view stopped the engine: it says so where it sits, the other views are drawn. Remembered at once, before the rebuild's own
          // refresh asks for it again
          const data = { error: 'The geometry engine stopped on this view', center: [0, 0], curves: {}, stopped: true };
          this.stopped.set(same, data);
          await k.rebuilt;
          return data;
        }
        // it only waited when another call stopped the engine: ask again in the new one (not for ever)
        if (tries >= 2) return { error: e.message || String(e), center: [0, 0], curves: {} };
      }
    }
    // follow the design: anchors move to their edges' new positions; lost ones keep their place (orphaned)
    const orphans = new Set();
    anchors.forEach((x, i) => {
      const res = r.anchors?.[i];
      if (!res) { orphans.add(x.dim?.id || x.mark?.id); return; }
      x.an.p = res.p;
      if (x.slot === 'circle') { x.an.c = res.p; if (res.r > 0) x.an.r = res.r; }
      else if (res.r > 0 && x.an.at === 'c') x.an.r = res.r; // --- 0.113.0 c115d --- a slot's arcs keep their radii
      if (x.mark) x.mark.c = res.p;
    });
    // a base view pins the 3D point it was placed around (see viewCenter)
    pin(r);
    const data = {
      ...(meshes.length ? { meshNote: meshLeftOutWords(meshes.length) } : {}),
      center: r.center, center3: r.center3, bbox: r.bbox, frame: pr.frame,
      curves: { visible: r.visible, hidden: r.hidden, tangent: r.tangent, hatch: r.hatch, bend: [], thread: r.thread || [] },
      // (0.113.0) where each thread's note goes in this view (one view of a sheet writes it: model.js threadNotes)
      threadNotes: r.threadNotes || [],
      circles: r.circles, bodies: r.bodies, orphans,
      // a part's own view shows it as made: the move from there to where it stands (null when it is not moved)
      pose: r.pose || null,
      asMade: !!r.asMade,
      // --- 0.113.0 c115d --- an exploded view's trails (view inches)
      trails: pr.p.offsets ? explodeTrails(r.bodies, pr.p.offsets, pr.frame) : null,
    };
    this.cache.set(view.id, { key, data });
    return data;
  }

  /** Flat pattern view of a sheet metal body: outline, cut-outs, bend lines and bend notes. */
  async flat(drawing, view) {
    const app = this.app;
    const bodyId = view.flat?.body;
    const rec = app.doc.data.flatPatterns?.[String(bodyId).split('~')[0]];
    const key = JSON.stringify({ t: 'flat', bodyId, st: rec?.stationary || null, rot: view.rot || 0, notes: view.bendNotes !== false, v: this.version });
    const hit = this.cache.get(view.id);
    if (hit && hit.key === key) return hit.data;
    let r;
    try {
      r = await app.kernel.call('flatPattern', { index: app.doc.marker - 1, bodyId, stationary: rec?.stationary || null, mesh: false });
    } catch (e) {
      return { error: `Flat pattern: ${e.message || e}`, center: [0, 0], curves: {} };
    }
    const a = ((view.rot || 0) * Math.PI) / 180;
    const ca = Math.cos(a), sa = Math.sin(a);
    const rot = (p) => [p[0] * ca - p[1] * sa, p[0] * sa + p[1] * ca];
    const visible = [loopFlat(r.outer, rot), ...(r.holes || []).map((hl) => loopFlat(hl, rot))].filter((x) => x.length >= 4);
    const bend = (r.bends || []).map((b) => { const p = rot(b.center[0]), q = rot(b.center[1]); return [p[0], p[1], q[0], q[1]]; });
    const notes = view.bendNotes === false ? [] : (r.bends || []).map((b) => {
      const p = rot(b.center[0]), q = rot(b.center[1]);
      return { p: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], text: bendNote(b), size: 0.09, color: '#1a7f37' };
    });
    const { center, bbox } = bboxCenter([visible]);
    if (!view.ref2 && bbox && drawing.sheets.some((s) => s.views.includes(view))) view.ref2 = center;
    const data = { center, bbox, frame: null, curves: { visible, hidden: [], tangent: [], hatch: [], bend }, circles: [], bodies: [], notes, size: r.size, warnings: r.warnings };
    this.cache.set(view.id, { key, data });
    return data;
  }

  /**
   * Duct fitting blanks from JDuctCAM, laid out left to right 2" apart with their names and sizes.
   * The blanks are kept in the view (cache) so the drawing still renders offline; `stale` flags a fitting that
   * changed since they were fetched.
   */
  async blank(drawing, view) {
    const app = this.app;
    const row = ductFittings(app).find((r) => r.bodyId === view.blank?.body);
    const itemKey = row?.item ? JSON.stringify({ ...row.item, qty: 1, name: '' }) : null;
    const c = view.blank?.cache;
    let stale = false;
    let blanks = c?.blanks || null;
    if (!c || (itemKey && c.itemKey !== itemKey)) {
      const st = app.jductcam?.running ? app.jductcam : await jdStatus(app);
      if (st.running && row?.item) {
        try {
          const r = await jdBlank(app, row.item);
          blanks = r.blanks || [];
          view.blank.cache = { blanks, itemKey, time: new Date().toISOString(), warnings: r.warnings || [] };
        } catch (e) {
          if (!blanks) return { error: `AlmostCAM: ${e.message || e}`, center: [0, 0], curves: {} };
          stale = true;
        }
      } else if (!blanks) {
        return { error: row ? (isWeb() ? 'This fitting\'s flat patterns are drawn in the desktop suite' : 'Start AlmostCAM to draw this fitting\'s flat patterns') : 'The duct fitting is gone', center: [0, 0], curves: {} };
      } else stale = true;
    }
    const visible = [], bend = [], notes = [];
    let x0 = 0;
    for (const b of blanks) {
      const pl = [];
      for (const p of b.pts) pl.push(p[0] + x0, p[1]);
      if (pl.length >= 4) pl.push(pl[0], pl[1]);
      visible.push(pl);
      for (const l of b.bends || []) bend.push([l[0] + x0, l[1], l[2] + x0, l[3]]);
      notes.push({ p: [x0 + b.W / 2, -Math.max(1.2, b.H * 0.06)], text: `${b.name}\n${frac16(b.W)} x ${frac16(b.H)}`, size: 0.1 });
      x0 += b.W + Math.max(2, b.W * 0.08);
    }
    const { center, bbox } = bboxCenter([visible]);
    if (!view.ref2 && bbox && drawing.sheets.some((s) => s.views.includes(view))) view.ref2 = center;
    return { center, bbox, frame: null, curves: { visible, hidden: [], tangent: [], hatch: [], bend }, circles: [], bodies: [], notes, stale };
  }

  /** The takeoff's plan items (ductplan.js) as built now: { sig, items } (null without a takeoff). */
  planOfTakeoff() {
    const tk = this.app.doc.data.takeoff;
    if (!tk?.job) return null;
    const std = takeoffStandards(this.app.prefs);
    const order = orderKeys(tk.job);
    const count = Math.min(Number.isFinite(tk.count) ? tk.count : order.length, order.length);
    const sig = fnv(`${count}|${JSON.stringify(std)}|${JSON.stringify(tk.job)}`);
    if (this.plan$.sig !== sig) {
      const model = buildModel(tk.job, { built: new Set(order.slice(0, count)), standards: std });
      const items = planItems(model);
      this.plan$ = { sig, items, key: keyPlanOf(items), model, job: tk.job, std };
    }
    return this.plan$;
  }

  /**
   * (0.82.0, update E2) The takeoff's plan items as a view of this detail level draws them (ductplan.js): Coarse single
   * line (a band COARSE_BAND paper inches either side of each line keeps the background and the labels off it), Fine a
   * lined duct's liner, Medium as they are. Kept per takeoff, level and scale.
   */
  planLook(P, detail, sc) {
    if (detail === 'medium') return P.items;
    const k = `${detail}|${detail === 'coarse' ? sc : ''}`;
    P.looks ||= new Map();
    if (!P.looks.has(k)) {
      const linerOf = (it) => { const p = P.model?.pieces?.[it.mi]; try { return p ? pieceLiner(P.job, p, P.std)?.t || 0 : 0; } catch { return 0; } };
      P.looks.set(k, detail === 'coarse' ? coarseItems(P.items, COARSE_BAND / sc) : fineItems(P.items, linerOf));
    }
    return P.looks.get(k);
  }

  /**
   * (0.91.0) The takeoff's hangers as built now (takeoff/hangers.js): { parts, schedule }, or null when none are laid
   * out. Kept with the plan items (the same takeoff, the same hangers).
   */
  hangersOfTakeoff() {
    const P = this.planOfTakeoff();
    if (!P?.job?.hangers || !getHangerTables()) return null; // (no hanger tables entered: no hanger is sized or drawn)
    if (!P.hangers) {
      const built = new Set((P.model?.pieces || []).map((p) => p.run).filter(Boolean));
      const parts = hangerParts(P.job, P.model, (P.job.hangers.items || []).filter((x) => built.has(x.run)), P.std);
      P.hangers = { parts, schedule: hangerSchedule(parts, hangerRules(P.std, P.job)) };
    }
    return P.hangers;
  }

  /** (0.69.0) What can be picked of the takeoff's plan on a sheet (ductpick.js), worked out once a takeoff. */
  pickOfTakeoff() {
    const P = this.planOfTakeoff();
    if (!P) return null;
    if (!P.targets) P.targets = pickTargets(P.items, P.model);
    return P.targets;
  }

  /** (0.65.0) The shop's pieces and parts of the takeoff as built now (shoppieces.js), worked out once a takeoff. */
  shopOfTakeoff() {
    const P = this.planOfTakeoff();
    if (!P) return null;
    if (!P.shop) P.shop = { pieces: shopPieces(P.model, P.job, { standards: P.std }), parts: shopParts(P.model, P.job) };
    return P.shop;
  }

  /**
   * The architecture of a takeoff's sheet, read once a session (AlmostTakeoff's engine, sheetbg.js): its state
   * { ready, bg, error, promise }; when it has been read the drawing is told ('drawingBackground') and draws it.
   */
  background(sheet, { arch = false } = {}) {
    if (!sheet?.asset) return null;
    // (an architect's sheet is read as all architecture: its black lines are the walls, sheetbg.js)
    const k = `${arch ? 'arch:' : ''}${sheet.asset}`;
    let st = this.bgStates.get(k);
    if (st) return st;
    st = { ready: false, bg: null, error: null, promise: null };
    this.bgStates.set(k, st);
    const text = this.app.doc.asset(sheet.asset);
    if (!text) { st.error = 'the sheet is not in the design'; return st; }
    st.promise = (async () => {
      try {
        st.bg = await sheetBackground(fromBase64(text), 1, { arch });
        st.ready = true;
      } catch (e) {
        console.error(e);
        st.error = e?.message || String(e);
      }
      this.app.emit?.('drawingBackground', { asset: k });
    })();
    return st;
  }

  /** The plan view the takeoff was read from, in plan inches (its sheet's viewBox through its placement), or null. */
  planView() {
    const s = this.app.doc.data.takeoff?.sheet, cal = calOf(s), vb = s?.viewBox;
    if (!cal || !Array.isArray(vb) || vb.length !== 4 || !vb.every(Number.isFinite)) return null;
    const pts = [[vb[0], vb[1]], [vb[2], vb[1]], [vb[2], vb[3]], [vb[0], vb[3]]].map((p) => toPlan(cal, p));
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }

  /** What an uncropped duct plan shows (wholeOf): { ext (the duct), whole }, or null with nothing built. */
  planWhole() {
    const P = this.planOfTakeoff();
    const ext = P && planExtent(P.items);
    return ext ? { ext, whole: wholeOf(ext, this.planView()) } : null;
  }

  /** Every duct plan background still being read (a PDF or DXF waits for them). */
  async backgroundsRead() {
    await Promise.all([...this.bgStates.values()].map((st) => st.promise).filter(Boolean));
  }

  /** A duct plan view (0.64.0): the takeoff in plan, cropped, over its sheet's architecture. */
  async plan(drawing, view, { temp = null } = {}) {
    const tk = this.app.doc.data.takeoff;
    const T = tempOn(temp) ? temp : null;
    const P = this.planOfTakeoff();
    if (!P) return { error: 'The design has no takeoff to draw: open one in TAKEOFF', center: [0, 0], curves: {} };
    const ext = planExtent(P.items);
    if (!ext) return { error: 'Nothing of the takeoff is built yet: build it in TAKEOFF (BUILD > Build All)', center: [0, 0], curves: {} };
    const whole = wholeOf(ext, this.planView());
    const box = planBox(view, whole);
    // the background: the takeoff's own sheet (the engineer's plan, its duct left out), the background sheet TAKEOFF
    // lined up under it (the architect's ceiling plan: SHEETS > Open Background Sheet), or none
    const src = view.bg === 'none' ? null : view.bg === 'back' ? tk.backSheet || null : tk.sheet || null;
    const arch = view.bg === 'back';
    const st = src ? this.background(src, { arch }) : null;
    const cal = src ? calOf(src) : null;
    const groups = Array.isArray(view.bgGroups) ? view.bgGroups : BACK_ALL;
    // (match lines name the sheet the plan goes on to by its drawing number as it is now)
    const match = view.matchOff ? [] : (Array.isArray(view.match) ? view.match : []).map((m) => {
      const target = drawing.sheets.find((x) => x.id === m?.sheet);
      const to = target ? (target.title?.dwgNo || drawing.title?.dwgNo || target.name || '') : (m?.to || '');
      return { side: m?.side, to: String(to).trim() };
    }).filter((m) => ['left', 'right', 'top', 'bottom'].includes(m.side) && m.to);
    const sc = view.scale > 0 ? view.scale : 1 / 48;
    // (0.65.0) its duct labels: this sheet's piece numbers (kept in the sheet, a new piece the next), what a person did to
    // a label (view.plabels), the drawing's label style
    const labelsOn = view.labels !== false;
    const sheetOf = drawing.sheets.find((x) => x.views.includes(view));
    const shop = labelsOn ? this.shopOfTakeoff() : null;
    const nos = shop && sheetOf ? drawingNumbers(drawing, shop.pieces)[sheetOf.id] || {} : {};
    const lab = labelsOn ? fnv(JSON.stringify([nos, view.plabels || null, drawing.style?.labels || null])) : 0;
    // (0.82.0, update E2) Detail Level: Coarse single line, Medium double line, Fine a lined duct's liner too; and
    // the title block's key plan single line or double line (the drawing's style)
    const detail = detailOf(view);
    const kp = drawing.style?.keyplan === 'double' ? 'double' : 'single';
    // (0.91.0) its hangers: shown, or shown with their rod lengths (Edit View > Hangers)
    const hung = view.hangers === 'on' || view.hangers === 'lengths' ? view.hangers : null;
    const key = JSON.stringify({ t: 'plan', sig: P.sig, box, bg: view.bg || 'sheet', cal, groups, match, sc, lab, ready: !!st?.ready, err: st?.error || '', v: this.version, temp: tempSig(T), detail, kp, hung });
    const hit = this.cache.get(view.id);
    if (hit && hit.key === key) return hit.data;
    // (0.75.0) what Temporary Hide/Isolate leaves of the duct: by element, category and system
    const ids = T ? modelPieceIds(P.model) : null;
    const drawn = this.planLook(P, detail, sc);
    const items = T ? drawn.filter((it) => shows(T, { elem: elemOf(it, ids), cat: catOf(it.kind), sys: it.sys || null })) : drawn;
    const HG = hung ? this.hangersOfTakeoff() : null;
    const hp = HG ? hangerPlanItems(HG.parts.filter((x) => !T || shows(T, { elem: null, cat: 'hanger', sys: x.sys || null })), sc, { lengths: hung === 'lengths' }) : null;
    const cv = planCurves(hp ? [...items, ...hp.items] : items, { box });
    // (single line: a duct passing under another is broken where it crosses, not dashed)
    const curves = { visible: cv.duct, hidden: detail === 'coarse' ? [] : cv.hidden, tangent: [], bend: [], hatch: [], thin: cv.thin, cap: cv.cap, symbol: cv.symbol, symdash: cv.symdash, device: cv.device, flex: cv.flex, liner: cv.liner };
    let texts = [];
    let backRefs = null;
    const hangerTexts = hp ? hp.texts.filter((t) => t.x >= box[0] && t.x <= box[2] && t.y >= box[1] && t.y <= box[3]) : [];
    if (st?.ready && st.bg && cal && bgShows(T)) {
      const pb = onPlan(st.bg, cal, { groups, box });
      curves.back = clipPolys(clearOfFeet(pb.lines, drawn), box);
      curves.backDash = clipPolys(clearOfFeet(pb.dashed, drawn), box);
      // (0.77.0) its grid lines and walls as themselves, whole (not cut round the duct), for a dimension to snap to
      for (const g of ['grid', 'wall']) {
        if (!groups.includes(g)) continue;
        const pg = onPlan(st.bg, cal, { groups: [g], box });
        const all = clipPolys([...pg.lines, ...pg.dashed], box);
        if (all.length) (backRefs ||= {})[g] = all;
      }
      const free = outsideFeet(drawn);
      // a word whole inside the plan's frame (one running out of it is left out, not drawn across its edge), on no duct
      const inside = (x, y) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];
      texts = pb.words.filter((w) => {
        const a = ((w.ang || 0) * Math.PI) / 180, len = String(w.t).length * 0.55 * w.size;
        return free(w.x, w.y) && inside(w.x, w.y) && inside(w.x + len * Math.cos(a), w.y + len * Math.sin(a));
      });
    }
    // (0.65.0) the duct labels, clear of the duct, its other lines, the background's words and each other
    let labels = [], crowded = 0;
    if (shop) {
      const feet = [], lines = [];
      for (const it of drawn) {
        for (const f of it.feet) feet.push(f);
        for (const ln of it.lines) if (ln.cls !== 'duct') lines.push(ln.pts);
      }
      // (0.82.0) single line: a piece's labels sit beside its line (no duct to put them inside)
      const pieces = detail === 'coarse' ? shop.pieces.map((p) => (p.vertical ? p : { ...p, half: Math.min(p.half || 0, COARSE_BAND / sc) })) : shop.pieces;
      ({ labels, crowded } = placeLabels({ pieces, parts: shop.parts, numbers: nos, box, sc, style: drawing.style?.labels, feet, lines, words: texts, overrides: view.plabels || {} }));
      // (0.75.0) a label goes with its piece under Temporary Hide/Isolate, where it was placed (nothing moves round it)
      if (T) {
        const byId = new Map(shop.pieces.map((p) => [p.id, p]));
        // (an air device's, a box's or a unit's tag - d:<key>, t:<key> - goes with its part)
        const shownKeys = new Set(items.map((it) => it.key));
        labels = labels.filter((L) => {
          const m = !L.piece ? /^[dt]:(.+)$/.exec(L.id || '') : null;
          return labelVisible(T, L, L.piece ? byId.get(L.piece) || null : null, !m || shownKeys.has(m[1]));
        });
      }
    }
    // match lines where the plan goes on on another sheet: along the crop's edge, with the sheet it goes on to, written
    // just outside the edge (nothing of the plan is drawn there; under the plan, to the left of its label)
    if (match.length) {
      curves.match = [];
      const [x0, y0, x1, y1] = box, size = 0.16 / sc, off = 0.1 / sc;
      for (const m of match) {
        const text = `MATCH LINE - SEE ${m.to}`, half = (text.length * 0.6 * size) / 2;
        if (m.side === 'left') { curves.match.push([x0, y0, x0, y1]); texts.push({ t: text, x: x0 - off, y: (y0 + y1) / 2 - half, size, ang: 90, kind: 'match' }); }
        if (m.side === 'right') { curves.match.push([x1, y0, x1, y1]); texts.push({ t: text, x: x1 + off, y: (y0 + y1) / 2 + half, size, ang: -90, kind: 'match' }); }
        if (m.side === 'top') { curves.match.push([x0, y1, x1, y1]); texts.push({ t: text, x: (x0 + x1) / 2 - half, y: y1 + off, size, ang: 0, kind: 'match' }); }
        if (m.side === 'bottom') { curves.match.push([x0, y0, x1, y0]); texts.push({ t: text, x: x0 + (x1 - x0) * 0.2 - half, y: y0 - off - size, size, ang: 0, kind: 'match' }); }
      }
    }
    if (hangerTexts.length) texts.push(...hangerTexts);
    const center = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    if (!view.ref2 && drawing.sheets.some((s) => s.views.includes(view))) view.ref2 = center;
    // (0.77.0) its dimensions follow the duct they are on (plandims.js); one whose duct is gone keeps its place, lost
    const planDims = (sheetOf?.dims || []).filter((d) => d.view === view.id);
    const orphans = resolvePlanDims(planDims, P.job, P.model?.pieces || null);
    // (0.78.0, update D2) its spot elevations read the heights of the duct they are on (spots.js); one whose duct is gone
    // keeps what it last said
    const spotDims = planDims.filter((d) => d.kind === 'spot');
    const spots = spotDims.length ? resolveSpots(spotDims, (shop || this.shopOfTakeoff())?.pieces || []) : null;
    const data = {
      center, bbox: box, frame: null, curves, texts, circles: [], bodies: [], notes: [], plan: true, backRefs, orphans, spots,
      key: kp === 'double' ? P.key : (P.key1 ||= keyPlanOf(P.items, { single: true })), whole, labels, crowded, numbers: nos, detail,
      bgPending: !!st && !st.ready && !st.error, bgError: st?.error || null,
      noSheet: view.bg !== 'none' && !src?.asset, noBack: view.bg === 'back' && !tk.backSheet?.asset,
    };
    this.cache.set(view.id, { key, data });
    return data;
  }

  /**
   * (0.92.0) A duct section view: the takeoff cut along its line on a duct plan (ductsection.js) - the duct it cuts, what
   * stands behind the cut to its depth, the ceiling and the structure with their heights, the hangers (unless turned
   * off), each cut duct's size and bottom (unless its labels are off). What stands behind another is left out (no
   * hidden lines: a section shows what is seen).
   */
  async ductSection(drawing, view) {
    const P = this.planOfTakeoff();
    if (!P) return { error: 'The design has no takeoff to draw: open one in TAKEOFF', center: [0, 0], curves: {} };
    if (!P.model?.pieces?.length) return { error: 'Nothing of the takeoff is built yet: build it in TAKEOFF (BUILD > Build All)', center: [0, 0], curves: {} };
    const sc = view.scale > 0 ? view.scale : 1 / 48;
    const HG = view.hangers !== false ? this.hangersOfTakeoff() : null;
    const labels = view.labels !== false;
    const key = JSON.stringify({ t: 'dsec', sig: P.sig, cut: view.cut || null, sc, hung: !!HG, labels, v: this.version });
    // (it pins its middle once it is on a sheet: the section stays put on the paper as the takeoff changes)
    const pin = (d) => { if (!view.ref2 && d?.center && drawing.sheets.some((s) => s.views.includes(view))) view.ref2 = d.center.slice(); };
    const hit = this.cache.get(view.id);
    if (hit && hit.key === key) { pin(hit.data); return hit.data; }
    const S = sectionItems(P.job, P.model, view.cut || {}, { standards: P.std, hangers: HG?.parts || null, sc, labels });
    if (!S) return { error: 'The section line is too short: draw it again', center: [0, 0], curves: {} };
    const cv = planCurves(S.items, { box: S.box });
    const curves = { visible: cv.duct, hidden: [], tangent: [], bend: [], hatch: [], thin: cv.thin, cap: cv.cap, symbol: cv.symbol, symdash: cv.symdash, device: cv.device, flex: cv.flex, liner: cv.liner, back: clipPolys(S.back, S.box) };
    const box = S.box;
    const center = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    const data = { center, bbox: box, frame: null, curves, texts: S.texts, circles: [], bodies: [], notes: [], dsec: true, cuts: S.cuts, heights: S.heights, depth: S.depth, empty: !S.items.length };
    pin(data);
    this.cache.set(view.id, { key, data });
    return data;
  }

  /** Geometry of every view of a sheet (parents first). Returns Map(viewId -> data). */
  async sheet(drawing, sheet, { temp = null } = {}) {
    const out = new Map();
    for (const v of sheet.views) {
      if (v.type === 'detail') continue;
      out.set(v.id, await this.compute(drawing, sheet, v, { temp }));
    }
    return out;
  }
}
