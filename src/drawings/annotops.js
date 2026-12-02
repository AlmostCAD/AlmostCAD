// What is written and drafted on a shop drawing sheet, as data (0.88.0; no DOM, Node-tested): a duct label's overrides, Tag
// and Tag All Not Tagged, spot elevations, plan dimensions and Quick Dimension, notes, and the drafting's records, moves
// and turns. The DRAWING commands (their clicks and dialogs) and the drawing_annotate tool both make their records here,
// so a record is the same either way.
//
// Frames: `*_paper` is paper inches from the sheet's top-left corner, y down; `*_plan` is building inches, y up. A drafting
// entity on the paper is kept as [x, -y] (y up, draft.js) and one on a view in the view's inches: the tool converts, the AI
// never sees the negation.
//
//   labels   parseLabelId, labelState, moveOverride, turnOverride, rotOverride, resetOverride, leaderOverride, endOverride,
//            unbendOverride, hideOverride, textOverride, putOverride
//   tags     repeatOf, tagThing, tagInfo, applyTags, tagAllPlan, applyTagAll, tagCounts
//   spots    spotAnchorOn, spotRecord, runMiddle
//   dims     anchorOfRef, refCatalog, resolveRef, placeOn, linearDim, quickChain, quickDimRecords, dimWords
//   notes    noteRecord, NOTE_SIZES
//   drafting DRAFT_KINDS, draftRecord, draftEcho, frameMats, mapEnt, draftsMoved, draftsTurned
import { did, measureDim, dimDisplay, inferOrient } from './model.js';
import { tagIdsOf, untagged, tagOverride, TAG_ORIENTS } from './tagging.js';
import { LABEL_STYLE, labelText } from './ductlabels.js';
import { ductLines, ductPoints, anchorPoint, tAlong, foot, parallel, quickRefs } from './plandims.js';
import { spotValues, spotLines, SPOT_SHOWS } from './spots.js';
import { paperFrame, draftGeom, draftShape, LINE_STYLES, STYLE_IDS, DRAFT_COLORS, SYMBOLS, SYMBOL_IDS, KIND_LABELS } from './draft.js';
import { HATCH_PATTERNS } from './draftfill.js';
import * as E from './draftedit.js';

const r2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : v);
const r3 = (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : v);
const pt2 = (p) => (Array.isArray(p) ? [r3(p[0]), r3(p[1])] : null);
const isPt = (p) => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === 'number' && Number.isFinite(x));
const clone = (o) => JSON.parse(JSON.stringify(o));

// ───────────────────────────── duct labels ─────────────────────────────

/** A label's id as the sheet knows it (pl~<view>~<label>) taken apart: { view, label } or null. */
export function parseLabelId(id) {
  const m = /^pl~([^~]+)~(.+)$/.exec(String(id ?? ''));
  return m ? { view: m[1], label: m[2] } : null;
}

/** What a person did to a label (its override, view.plabels[id]) in words: for read and for the answers. */
export function labelState(o) {
  const s = o && typeof o === 'object' ? o : {};
  return {
    moved: Array.isArray(s.at) || Array.isArray(s.side) || s.lead > 0, turned: Number.isFinite(s.rot) ? s.rot : null, hidden: !!s.hide,
    leader: s.ldr === 'on' || s.ldr === 'off' ? s.ldr : 'auto', end_free: Array.isArray(s.end), bent: Array.isArray(s.elbow), retyped: typeof s.text === 'string', tag: !!s.tag,
  };
}

/** The override with the label moved by (dx, dy) building inches, y up (Align's own move: a leader's lead and side go). */
export function moveOverride(o, L, dx, dy) {
  const n = { ...(o || {}) };
  delete n.hide; delete n.lead; delete n.side;
  const base = Array.isArray(n.at) && n.at.length === 2 ? n.at : [L.c[0] - L.anchor[0], L.c[1] - L.anchor[1]];
  n.at = [base[0] + dx, base[1] + dy];
  return n;
}

/** A turn in degrees kept readable: (-90, 90]. */
export function readableTurn(a) {
  let x = a;
  while (x > 90.01) x -= 180;
  while (x < -89.99) x += 180;
  return Math.round(x * 100) / 100;
}

/** Rotate 90°: the label turned a quarter more. */
export const turnOverride = (o, L) => ({ ...(o || {}), rot: readableTurn((Number.isFinite(L?.ang) ? L.ang : 0) + 90) });
/** The label turned to a given angle (degrees, counterclockwise as the sheet is read). */
export const rotOverride = (o, deg) => ({ ...(o || {}), rot: readableTurn(deg) });
/** Reset Label: nothing of what a person did stays. */
export const resetOverride = () => null;
/** Leader On / Off / Auto. */
export function leaderOverride(o, mode) {
  const n = { ...(o || {}) };
  if (mode === 'on' || mode === 'off') n.ldr = mode; else delete n.ldr;
  return n;
}
/** Free End (stays where the leader ends now; needs a leader) / Attached End. */
export function endOverride(o, free, L) {
  const n = { ...(o || {}) };
  if (!free) { delete n.end; return n; }
  const ld = L?.leader;
  if (!ld) return n;
  n.end = [ld[2], ld[3]];
  if (n.ldr === 'off') delete n.ldr;
  return n;
}
/** Remove Bend. */
export function unbendOverride(o) { const n = { ...(o || {}) }; delete n.elbow; return n; }
/** Hide (Delete on a label does this: the takeoff still has what it names). */
export const hideOverride = (o) => ({ ...(o || {}), hide: true });
/** A label's words typed (the label's Edit): the override, or null when it says the takeoff's own words (or reset). */
export function textOverride(o, L, text, reset = false) {
  const n = { ...(o || {}) };
  const base = typeof n.base === 'string' ? n.base : (L?.lines || []).join('\n');
  if (reset || text === base) { delete n.text; delete n.base; } else { n.text = text; n.base = base; }
  return Object.keys(n).length ? n : null;
}
/** Keep an override on a view (view.plabels[labelId]), or take it away when it is empty. */
export function putOverride(view, labelId, o) {
  if (o && Object.keys(o).length) (view.plabels ||= {})[labelId] = o;
  else if (view.plabels) delete view.plabels[labelId];
}

// ───────────────────────────── Tag, Tag All Not Tagged ─────────────────────────────

/** The label repeat (inches of duct between sizes) of a drawing's label style. */
export const repeatOf = (drawing) => ({ ...LABEL_STYLE, ...(drawing?.style?.labels || {}) }.repeat);

/** What a shop piece id or a part key names in the takeoff's shop: { piece } | { part } | null. */
export function tagThing(shop, { piece = null, part = null } = {}) {
  if (piece != null) { const p = (shop?.pieces || []).find((q) => q.id === piece); return p ? { piece: p } : null; }
  if (part != null) { const q = (shop?.parts || []).find((x) => x.key === part); return q ? { part: q } : null; }
  return null;
}

/** The labels that tag a thing and which of them the plan already shows: { ids: [{ id, cat }], placed: Set }. */
export function tagInfo(shop, data, repeat, thing) {
  const ids = tagIdsOf(thing, { pieces: shop?.pieces || [], parts: shop?.parts || [], numbers: data?.numbers || {}, repeat });
  return { ids, placed: new Set((data?.labels || []).map((L) => L.id)) };
}

/** Tag: each label of `todo` ([{ id }]) put on a view with a leader of lead paper inches (0: none), toward side, turned rot. */
export function applyTags(view, todo, { lead = 0, side = null, rot = null } = {}) {
  const pl = (view.plabels ||= {});
  for (const x of todo) pl[x.id] = tagOverride(pl[x.id], { lead, side, rot });
}

/** Tag All Not Tagged's plan: [{ v, list: [{ id, cat, at, dir }] }] over a sheet's duct plans (viewData: Map(view id -> data)). */
export function tagAllPlan({ views, viewData, shop, repeat, cats, only = null }) {
  const plan = [];
  for (const v of views) {
    if (v.type !== 'plan') continue;
    const d = viewData?.get(v.id);
    if (!d?.plan) continue;
    const list = untagged({ pieces: shop?.pieces || [], parts: shop?.parts || [], numbers: d.numbers || {}, placed: new Set((d.labels || []).map((L) => L.id)), box: d.bbox, repeat }, { cats, only });
    if (list.length) plan.push({ v, list });
  }
  return plan;
}

/** Do a tagAllPlan: each label put on its view. */
export function applyTagAll(plan, { lead = 0, rot = null } = {}) {
  for (const { v, list } of plan) {
    const pl = (v.plabels ||= {});
    for (const x of list) pl[x.id] = tagOverride(pl[x.id], { lead, rot });
  }
}

/** A tagAllPlan counted by category: { numbers, sizes, devices, boxes } (a category with none is 0). */
export function tagCounts(plan) {
  const out = { numbers: 0, sizes: 0, devices: 0, boxes: 0 };
  for (const { list } of plan) for (const x of list) out[x.cat]++;
  return out;
}

/** The orientation's turn (null: along the duct). */
export const rotOf = (orient) => TAG_ORIENTS.find((o) => o.id === orient)?.rot ?? null;

// ───────────────────────────── spot elevations ─────────────────────────────

/**
 * The anchor and heights of a spot on a run's center line nearest plan point p (box: what the plan shows): { an, el } or
 * null when the run has no straight there or no heights are known.
 */
export function spotAnchorOn(job, pieces, run, p, box = null) {
  if (!job) return null;
  let best = null;
  for (const l of ductLines(job, box)) {
    if (l.run !== run || l.side) continue;
    const t = Math.max(0, Math.min(1, tAlong(p, [l.a, l.b])));
    const f = [l.a[0] + (l.b[0] - l.a[0]) * t, l.a[1] + (l.b[1] - l.a[1]) * t];
    const d = Math.hypot(p[0] - f[0], p[1] - f[1]);
    if (!best || d < best.d) best = { d, f, l, t };
  }
  if (!best) return null;
  const an = { p: best.f, duct: { run, seg: best.l.seg, side: 0, t: best.t, n: job.runs.find((r) => r.id === run)?.pts?.length } };
  const el = spotValues(an, pieces || []);
  if (!el) return null;
  an.el = el;
  return { an, el };
}

/** The middle of the longest straight of a run the plan shows (plan inches), or null. */
export function runMiddle(job, run, box = null) {
  let best = null;
  for (const l of ductLines(job, box)) {
    if (l.run !== run || l.side) continue;
    const len = Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]);
    if (!best || len > best.len) best = { len, p: [(l.a[0] + l.b[0]) / 2, (l.a[1] + l.b[1]) / 2] };
  }
  return best ? best.p : null;
}

/** A spot elevation's record on a view: its words at paper point `at`. P: { show, leader, shoulder, orient }. */
export function spotRecord(view, an, at, P) {
  return {
    id: did('d'), kind: 'spot', view: view.id, a: clone(an), off: [at[0] - view.at[0], at[1] - view.at[1]],
    show: P.show, leader: P.leader, shoulder: P.leader && P.shoulder, orient: P.orient,
  };
}

export { spotLines, SPOT_SHOWS };

// ───────────────────────────── plan dimensions ─────────────────────────────

const DEVICE_KINDS = ['terminal', 'vav', 'equipment'];

/**
 * The anchor of a snap that stands on the duct, a device or a background line (workspace.anchorFor's first part; none of
 * it needs the kernel): s { p | c (plan), ref: { duct | vtx | dev | g }, line | a + b }. null: not one of those.
 */
export function anchorOfRef(s, job) {
  if (!s) return null;
  const p = s.c || s.p;
  const an = { p: [...p] };
  if (s.ref?.duct) {
    const line = s.line || (s.a && s.b ? [s.a, s.b] : null);
    const t = line ? Math.max(0, Math.min(1, tAlong(p, line))) : 0.5;
    an.duct = { run: s.ref.duct.run, seg: s.ref.duct.seg, side: s.ref.duct.side || 0, t };
    const rn = job?.runs?.find((r) => r.id === s.ref.duct.run)?.pts?.length;
    if (rn) an.duct.n = rn;
    return an;
  }
  if (s.ref?.vtx) {
    an.vtx = { run: s.ref.vtx.run, i: s.ref.vtx.i };
    const rn = job?.runs?.find((r) => r.id === s.ref.vtx.run)?.pts?.length;
    if (rn) an.vtx.n = rn;
    return an;
  }
  if (s.ref?.dev) { an.dev = { ...s.ref.dev }; return an; }
  if (s.ref?.g) { an.g = s.ref.g; const ln = s.line || (s.a && s.b ? [s.a, s.b] : null); if (ln) an.line = [[...ln[0]], [...ln[1]]]; return an; }
  return null;
}

/** The background's grid and wall lines one by one: [{ g, index, a, b }] (index counts them in the order viewData holds them). */
export function backLines(backRefs) {
  const out = [];
  for (const g of ['grid', 'wall']) {
    let index = 0;
    for (const pl of backRefs?.[g] || []) {
      for (let k = 0; k + 3 < pl.length; k += 2) out.push({ g, index: index++, a: [pl[k], pl[k + 1]], b: [pl[k + 2], pl[k + 3]] });
    }
  }
  return out;
}

/**
 * What a duct plan can be dimensioned to: { lines: [{ kind: 'duct' | 'grid' | 'wall', a, b, ref, run?, seg?, side? }], points:
 * [{ p, ref }] } from the takeoff job, what the plan shows (box) and its background's lines. coarse: single line, no walls.
 */
export function refCatalog({ job, box = null, backRefs = null, coarse = false }) {
  const lines = [];
  for (const l of ductLines(job, box)) if (!(coarse && l.side)) lines.push({ kind: 'duct', a: l.a, b: l.b, ref: l.ref, run: l.run, seg: l.seg, side: l.side });
  for (const b of backLines(backRefs)) lines.push({ kind: b.g, a: b.a, b: b.b, ref: { g: b.g }, index: b.index });
  const points = ductPoints(job, box);
  return { lines, points };
}

/** A ref in the words the tool takes and gives: { duct: { run, seg, side } } | { vtx: { run, i } } | { dev: { kind, tag } } | { line: { g, index } }. */
export function refWords(ref, index = null) {
  if (ref?.duct) return { duct: { run: ref.duct.run, seg: ref.duct.seg, side: ref.duct.side || 0 } };
  if (ref?.vtx) return { vtx: { run: ref.vtx.run, i: ref.vtx.i } };
  if (ref?.dev) return { dev: { kind: ref.dev.kind, tag: ref.dev.tag } };
  if (ref?.g) return { line: { g: ref.g, index } };
  return null;
}

const j = (o) => JSON.stringify(o);
const near = (list, n = 6) => list.slice(0, n).map(j).join(', ') || 'none';

/**
 * A ref the tool was given, found on the catalog: { type: 'line', a, b, ref, words } | { type: 'point', p, ref, words } or
 * { why } with the nearest valid ones.
 */
export function resolveRef(spec, cat) {
  const keys = spec && typeof spec === 'object' && !Array.isArray(spec) ? Object.keys(spec).filter((k) => ['duct', 'vtx', 'dev', 'line'].includes(k)) : [];
  if (keys.length !== 1 || Object.keys(spec).length !== 1) return { why: 'a ref is one of {"duct": {run, seg, side}} (a duct line: side 0 its center line, 1 its left wall, -1 its right, as the air flows), {"vtx": {run, i}} (a duct line\'s end or bend), {"dev": {kind, tag}} (an air device, box or unit: kind terminal | vav | equipment) or {"line": {g: "grid" | "wall", index}} (a background line); drawing_sheet read, lists ["refs"], lists them' };
  const k = keys[0], v = spec[k];
  if (!v || typeof v !== 'object') return { why: `ref ${k}: an object` };
  if (k === 'duct') {
    const side = v.side === undefined ? 0 : v.side;
    if (![0, 1, -1].includes(side)) return { why: 'ref duct.side: 0 (center line), 1 (left wall) or -1 (right wall)' };
    const hit = cat.lines.find((l) => l.kind === 'duct' && l.run === v.run && l.seg === v.seg && l.side === side);
    if (hit) return { type: 'line', a: hit.a, b: hit.b, ref: hit.ref, words: refWords(hit.ref) };
    const same = cat.lines.filter((l) => l.kind === 'duct' && l.run === v.run && l.side === 0);
    return { why: same.length ? `ref ${j(spec)} is not on this plan (a wall needs a straight with a width; seg counts the run's straights from 0). The nearest valid ones: ${near(same.map((l) => ({ duct: { run: l.run, seg: l.seg, side: 0 } })))}` : `ref ${j(spec)}: run "${v.run}" has no straight on this plan. Runs here: ${[...new Set(cat.lines.filter((l) => l.kind === 'duct').map((l) => l.run))].slice(0, 8).join(', ') || 'none'}` };
  }
  if (k === 'vtx') {
    const hit = cat.points.find((q) => q.ref.vtx && q.ref.vtx.run === v.run && q.ref.vtx.i === v.i);
    if (hit) return { type: 'point', p: hit.p, ref: hit.ref, words: refWords(hit.ref) };
    const same = cat.points.filter((q) => q.ref.vtx && q.ref.vtx.run === v.run);
    return { why: same.length ? `ref ${j(spec)} is not on this plan. The nearest valid ones: ${near(same.map((q) => ({ vtx: { run: q.ref.vtx.run, i: q.ref.vtx.i } })))}` : `ref ${j(spec)}: run "${v.run}" has no point on this plan. Runs here: ${[...new Set(cat.points.filter((q) => q.ref.vtx).map((q) => q.ref.vtx.run))].slice(0, 8).join(', ') || 'none'}` };
  }
  if (k === 'dev') {
    const hit = cat.points.find((q) => q.ref.dev && q.ref.dev.kind === v.kind && String(q.ref.dev.tag) === String(v.tag));
    if (hit) return { type: 'point', p: hit.p, ref: hit.ref, words: refWords(hit.ref) };
    const devs = cat.points.filter((q) => q.ref.dev);
    return { why: `ref ${j(spec)} is not on this plan. The nearest valid ones: ${near(devs.filter((q) => q.ref.dev.kind === v.kind).concat(devs).map((q) => ({ dev: { kind: q.ref.dev.kind, tag: q.ref.dev.tag } })))}` };
  }
  const hit = cat.lines.find((l) => l.kind === v.g && l.index === v.index);
  if (hit) return { type: 'line', a: hit.a, b: hit.b, ref: hit.ref, words: refWords(hit.ref, hit.index) };
  const same = cat.lines.filter((l) => l.kind === v.g);
  if (['grid', 'wall'].includes(v.g) && same.length) return { why: `ref ${j(spec)}: the plan's ${v.g} lines are indexed 0 to ${same.length - 1}. The nearest valid ones: ${same.slice(0, 6).map((l) => `{"line": {"g": "${l.kind}", "index": ${l.index}}} from [${l.a.map(r2)}] to [${l.b.map(r2)}] (plan)`).join(', ')}` };
  return { why: `ref ${j(spec)}: line.g is "grid" or "wall", and this plan has ${cat.lines.filter((l) => l.kind === 'grid').length} grid and ${cat.lines.filter((l) => l.kind === 'wall').length} wall lines (a background sheet gives them: edit_view background "back")` };
}

/** Where a dimension continues its string: on the line of `ref` (a Continue / Baseline reference) or `step` further out. */
export function placeOn(ref, orient, pa, pb, step = 0) {
  const mid = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2];
  if (orient === 'h') { const s = Math.sign(ref.at[1] - ref.pa[1]) || 1; return [mid[0], ref.at[1] + s * step]; }
  if (orient === 'v') { const s = Math.sign(ref.at[0] - ref.pa[0]) || 1; return [ref.at[0] + s * step, mid[1]]; }
  const L = Math.hypot(ref.pb[0] - ref.pa[0], ref.pb[1] - ref.pa[1]) || 1;
  const n = [-(ref.pb[1] - ref.pa[1]) / L, (ref.pb[0] - ref.pa[0]) / L];
  const d = (ref.at[0] - ref.pa[0]) * n[0] + (ref.at[1] - ref.pa[1]) * n[1];
  const dd = d + (Math.sign(d) || 1) * step;
  return [mid[0] + n[0] * dd, mid[1] + n[1] * dd];
}

/** Where a dimension's line goes by default: a half inch off the points, on the side of the sheet the text reads from. */
export function dimAtDefault(pa, pb, off = 0.5) {
  const mid = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2];
  if (Math.abs(pa[0] - pb[0]) < 1e-6) return [Math.max(pa[0], pb[0]) + off, mid[1]];
  if (Math.abs(pa[1] - pb[1]) <= Math.abs(pa[0] - pb[0])) return [mid[0], Math.min(pa[1], pb[1]) - off];
  return [Math.max(pa[0], pb[0]) + off, mid[1]];
}

/**
 * A linear dimension between two resolved refs on a view (X: the view's transform, paper from plan), as the Dimension tool
 * makes it: two points, one line's length, or the distance across two parallel lines (par). at: paper point of the
 * dimension line (default a half inch off). -> { dm, value, orient, why }
 */
export function linearDim({ view, X, job, a, b = null, atPlan = null, at = null }) {
  let pa, pb, an, bn, par = false;
  if (a.type === 'point' && b?.type === 'point') {
    pa = a.p; pb = b.p;
    an = anchorOfRef({ p: pa, ref: a.ref }, job); bn = anchorOfRef({ p: pb, ref: b.ref }, job);
  } else if (a.type === 'line' && !b) {
    pa = a.a; pb = a.b;
    an = anchorOfRef({ p: pa, ref: a.ref, line: [a.a, a.b] }, job); bn = anchorOfRef({ p: pb, ref: a.ref, line: [a.a, a.b] }, job);
  } else if (a.type === 'line' && b?.type === 'line') {
    if (!parallel([a.a, a.b], [b.a, b.b])) return { why: 'the two lines are not parallel: a distance across needs parallel lines (the same way within a degree). Pick two parallel lines, or two points (vtx / dev)' };
    const clampFoot = (p, l) => { const t = Math.max(0, Math.min(1, tAlong(p, l))); return [l[0][0] + (l[1][0] - l[0][0]) * t, l[0][1] + (l[1][1] - l[0][1]) * t]; };
    pa = atPlan ? clampFoot(atPlan, [a.a, a.b]) : [(a.a[0] + a.b[0]) / 2, (a.a[1] + a.b[1]) / 2];
    pb = foot(pa, [b.a, b.b]);
    an = anchorOfRef({ p: pa, ref: a.ref, line: [a.a, a.b] }, job); bn = anchorOfRef({ p: pb, ref: b.ref, line: [b.a, b.b] }, job);
    if (!bn.duct && !bn.line) bn.line = [[...b.a], [...b.b]];
    par = true;
  } else return { why: 'a dimension is between two points (vtx / dev), two parallel lines (duct / line) or one line\'s length (give only a): a point and a line do not make one' };
  if (Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) < 1e-6) return { why: 'the two refs are in the same place: nothing to measure' };
  const ppa = X.P(pa), ppb = X.P(pb);
  const q = at || dimAtDefault(ppa, ppb);
  const orient = inferOrient(ppa, ppb, q);
  const dm = { id: did('d'), kind: 'linear', ...(par ? { par: true } : {}), view: view.id, orient, a: an, b: bn, off: [q[0] - view.at[0], q[1] - view.at[1]] };
  return { dm, value: measureDim({ kind: 'linear', orient }, { a: pa, b: pb }), orient, at: q, pa, pb };
}

/** A dimension's words as the sheet writes them (style: the drawing's). */
export const dimWords = (value, orient, style) => dimDisplay({ kind: 'linear', orient }, value, style);

/** Quick Dimension's string at paper point q: [{ a, b, pa, pb, at, ra, rb, orient }] (refs from quickRefs, mid: the box's middle, dir 'x' | 'y'). */
export function quickChain(refs, mid, dir, X, q) {
  const out = [];
  if (!X || !refs) return out;
  for (let i = 0; i + 1 < refs.length; i++) {
    const ra = refs[i], rb = refs[i + 1];
    const a = foot(mid, [ra.a, ra.b]), b = foot(a, [rb.a, rb.b]);
    const pa = X.P(a), pb = X.P(b);
    const orient = dir === 'x' ? (Math.abs(pa[1] - pb[1]) < 1e-6 ? 'h' : 'aligned') : (Math.abs(pa[0] - pb[0]) < 1e-6 ? 'v' : 'aligned');
    const at = orient === 'h' ? [(pa[0] + pb[0]) / 2, q[1]] : orient === 'v' ? [q[0], (pa[1] + pb[1]) / 2] : placeOn({ pa, pb, at: q }, 'aligned', pa, pb);
    out.push({ a, b, pa, pb, at, ra, rb, orient: orient === 'aligned' ? inferOrient(pa, pb, at) : orient });
  }
  return out;
}

/** The records of a Quick Dimension string (par dimensions, each on the lines it measures between). */
export function quickDimRecords(view, list, job) {
  return list.map((c) => {
    // (a line with no duct or background ref - none of Quick Dimension's own - is a plain point, as the Dimension tool
    // anchors one on a plan)
    const an = anchorOfRef({ p: c.a, ref: c.ra.ref, a: c.ra.a, b: c.ra.b }, job) || { p: [...c.a] };
    const bn = anchorOfRef({ p: c.b, ref: c.rb.ref, a: c.rb.a, b: c.rb.b }, job) || { p: [...c.b] };
    if (!bn.duct && !bn.line) bn.line = [[...c.rb.a], [...c.rb.b]];
    return { id: did('d'), kind: 'linear', par: true, view: view.id, orient: c.orient, a: an, b: bn, off: [c.at[0] - view.at[0], c.at[1] - view.at[1]] };
  });
}

export { quickRefs, anchorPoint };

// ───────────────────────────── notes ─────────────────────────────

/** The sizes the Text dialog offers (paper inches). */
export const NOTE_SIZES = [0.1, 0.125, 0.18, 0.25, 0.5];

/** A note's record: { text, size, color, align } with a free place `at` (paper) or on a view: view + off (paper from the view) + leader (view inches). */
export function noteRecord({ text, size = 0.125, color = '#000', align = 'start', at = null, view = null, off = null, leader = null, leaderAt = null }) {
  const n = { text, size, color, align };
  if (view && off) return { id: did('n'), view, off, ...(leader ? { leader } : {}), ...n };
  return { id: did('n'), at, ...(leaderAt ? { leader: leaderAt, leaderView: false } : {}), ...n };
}

// ───────────────────────────── drafting ─────────────────────────────

export const DRAFT_KINDS = Object.keys(KIND_LABELS);
const COLOR_NAMES = Object.fromEntries(DRAFT_COLORS.map((c) => [c.label.toLowerCase(), c.id]));

// per kind: [key, type, required]. pt a point, pts a point list (n min), vec a vector, len a length in the frame's inches,
// num a number, deg degrees, text, bool, one: a choice
const SPEC = {
  line: [['a', 'pt', 1], ['b', 'pt', 1]],
  pline: [['pts', 'pts', 2], ['bulges', 'nums'], ['closed', 'bool']],
  circle: [['c', 'pt', 1], ['r', 'len', 1]],
  arc: [['c', 'pt', 1], ['r', 'len', 1], ['a0_deg', 'deg', 1], ['da_deg', 'deg', 1]],
  ellipse: [['c', 'pt', 1], ['ax', 'vec', 1], ['ratio', 'num', 1], ['t0_deg', 'deg'], ['t1_deg', 'deg']],
  spline: [['pts', 'pts', 2], ['closed', 'bool']],
  point: [['p', 'pt', 1], ['look', 'one:dot,cross,x,circle']],
  xline: [['p', 'pt', 1], ['dir', 'vec', 1]],
  ray: [['p', 'pt', 1], ['dir', 'vec', 1]],
  refplane: [['a', 'pt', 1], ['b', 'pt', 1], ['name', 'text']],
  arrow: [['a', 'pt', 1], ['b', 'pt', 1], ['ends', 'one:end,both'], ['head', 'one:filled,open,dot,tick'], ['size', 'plen']],
  donut: [['c', 'pt', 1], ['r0', 'len'], ['r1', 'len', 1]],
  dline: [['pts', 'pts', 2], ['w', 'len', 1], ['just', 'one:center,left,right'], ['caps', 'one:both,none,start,end']],
  breakline: [['a', 'pt', 1], ['b', 'pt', 1], ['size', 'plen']],
  matchline: [['a', 'pt', 1], ['b', 'pt', 1], ['text', 'text']],
  insulation: [['pts', 'pts', 2], ['w', 'len', 1]],
  region: [['loops', 'loops', 1], ['fill', 'one:' + Object.keys(HATCH_PATTERNS).join(',')], ['pscale', 'num'], ['pang', 'deg'], ['edge', 'one:none,' + STYLE_IDS.join(',')], ['mask', 'bool']],
  symbol: [['sym', 'one:' + SYMBOL_IDS.join(','), 1], ['at', 'pt', 1], ['ang', 'deg'], ['size', 'num'], ['len', 'num'], ['flip', 'bool']],
};
const SUFFIXED = new Set(['pt', 'pts', 'vec', 'len', 'loops']);

/** The keys a kind takes, as the tool names them for a frame ('paper' | 'plan'). */
export function draftKeys(kind, frame) {
  const sx = frame === 'plan' ? '_plan' : '_paper';
  return (SPEC[kind] || []).map(([k, ty, req]) => `${SUFFIXED.has(ty) ? k + sx : k}${req ? '*' : ''}`);
}

const toRad = (d) => (d * Math.PI) / 180;
/** A point given for a frame into the frame's own: the paper's y goes up in storage. */
const inFrame = (p, frame) => (frame === 'paper' ? [p[0], -p[1]] : [p[0], p[1]]);
const outFrame = inFrame;

/** A new drafting record from an entity's geometry and the line style, color and view it is drawn with (the draft tools' own commit). */
export function draftFrom(e, { style = null, color = null, view = null } = {}) {
  const r = { id: did('k'), ...(style && style !== 'none' && e.kind !== 'region' ? { style } : {}), ...(color && color !== '#000000' ? { color } : {}), ...(view ? { view } : {}), ...e };
  if (e.kind === 'region' && r.edge === undefined) r.edge = style || 'thin';
  if (!r.style && e.kind !== 'region') r.style = 'thin';
  return r;
}

/**
 * A drafting entity's record from what the tool was given. shape: { <key>_paper | <key>_plan, ...}; frame 'paper' (the bare
 * paper) or 'plan' (on a view: building inches, y up). style, color common. -> { rec } or { why }
 */
export function draftRecord(kind, shape, { frame = 'paper', view = null, style = null, color = null } = {}) {
  const spec = SPEC[kind];
  if (!spec) return { why: `kind "${kind}": one of ${DRAFT_KINDS.join(', ')}` };
  const sx = frame === 'plan' ? '_plan' : '_paper', other = frame === 'plan' ? '_paper' : '_plan';
  const given = shape && typeof shape === 'object' && !Array.isArray(shape) ? shape : null;
  if (!given) return { why: `shape: an object with ${draftKeys(kind, frame).join(', ')} (* required)` };
  const known = new Set(spec.map(([k, ty]) => (SUFFIXED.has(ty) ? k + sx : k)));
  for (const k of Object.keys(given)) {
    if (known.has(k)) continue;
    const wrong = spec.find(([q, ty]) => SUFFIXED.has(ty) && k === q + other);
    return { why: wrong ? `shape.${k}: ${view ? `this is on a view (${view}): its geometry is in building inches, y up, named ${wrong[0]}_plan` : 'this is on the paper: its geometry is in paper inches from the top-left corner, y down, named ' + wrong[0] + '_paper (give view to draw on a view)'}` : `shape.${k}: a ${kind} takes ${draftKeys(kind, frame).join(', ')} (* required)` };
  }
  const rec = { kind };
  for (const [k, ty, req] of spec) {
    const key = SUFFIXED.has(ty) ? k + sx : k;
    const v = given[key];
    if (v === undefined || v === null) { if (req) return { why: `shape.${key}: needed for a ${kind} (${draftKeys(kind, frame).join(', ')}; * required)` }; continue; }
    const name = k.replace(/_deg$/, '');
    if (ty === 'pt' || ty === 'vec') {
      if (!isPt(v)) return { why: `shape.${key}: [x, y] numbers${frame === 'paper' ? ' in paper inches from the top-left corner, y down' : ' in building inches, y up'}` };
      rec[name] = ty === 'pt' ? inFrame(v, frame) : (frame === 'paper' ? [v[0], -v[1]] : [v[0], v[1]]);
    } else if (ty === 'pts') {
      if (!Array.isArray(v) || v.length < req || !v.every(isPt)) return { why: `shape.${key}: a list of at least ${req} points [x, y]` };
      rec[name] = v.map((p) => inFrame(p, frame));
    } else if (ty === 'loops') {
      if (!Array.isArray(v) || !v.length || !v.every((L) => L && Array.isArray(L.pts) && L.pts.length >= 3 && L.pts.every(isPt))) return { why: `shape.${key}: a list of loops [{pts: [[x, y], ...3 or more], bulges?}]` };
      rec[name] = v.map((L) => ({ pts: L.pts.map((p) => inFrame(p, frame)), ...(Array.isArray(L.bulges) ? { bulges: L.bulges.map(Number) } : {}) }));
    } else if (ty === 'len' || ty === 'plen' || ty === 'num') {
      if (typeof v !== 'number' || !Number.isFinite(v) || (ty !== 'num' && (k === 'r0' ? v < 0 : !(v > 0)))) return { why: `shape.${key}: ${ty === 'num' ? 'a number' : 'a length over 0'}${ty === 'len' ? (frame === 'plan' ? ' (building inches)' : ' (paper inches)') : ''}` };
      rec[name] = v;
    } else if (ty === 'deg') {
      if (typeof v !== 'number' || !Number.isFinite(v)) return { why: `shape.${key}: degrees (counterclockwise as the sheet is read)` };
      rec[name] = k.endsWith('_deg') ? toRad(v) : v;
    } else if (ty === 'bool') {
      if (typeof v !== 'boolean') return { why: `shape.${key}: true or false` };
      rec[name] = v;
    } else if (ty === 'text') {
      if (typeof v !== 'string') return { why: `shape.${key}: text` };
      rec[name] = v.trim();
    } else if (ty === 'nums') {
      if (!Array.isArray(v) || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) return { why: `shape.${key}: a list of numbers (one a vertex)` };
      rec[name] = v.slice();
    } else if (ty.startsWith('one:')) {
      const opts = ty.slice(4).split(',');
      if (!opts.includes(v)) return { why: `shape.${key}: one of ${opts.join(', ')}` };
      rec[name] = v;
    }
  }
  if (kind === 'pline' && rec.bulges && rec.bulges.length !== rec.pts.length) return { why: `shape.bulges: one number a point (${rec.pts.length}), or leave it out` };
  if (kind === 'ellipse' && !(rec.ratio > 0 && rec.ratio <= 1)) return { why: 'shape.ratio: over 0 and at most 1 (the short axis over the long one; ax is the long axis)' };
  if (kind === 'ellipse' && ((rec.t0 === undefined) !== (rec.t1 === undefined))) return { why: 'shape.t0_deg and t1_deg: both or neither' };
  if (kind === 'donut' && rec.r0 !== undefined && !(rec.r0 < rec.r1)) return { why: 'shape.r0: the inner radius, under r1' };
  if (kind === 'arc' && !(Math.abs(rec.da) > 1e-9)) return { why: 'shape.da_deg: how far the arc turns (not 0), counterclockwise positive' };
  if (style !== null && style !== undefined && !STYLE_IDS.includes(style)) return { why: `style: one of ${STYLE_IDS.join(', ')}` };
  if (kind === 'region' && !rec.fill) rec.fill = 'solid';
  let hex = null;
  if (color !== null && color !== undefined) {
    hex = COLOR_NAMES[String(color).toLowerCase()] || (DRAFT_COLORS.some((c) => c.id === String(color).toLowerCase()) ? String(color).toLowerCase() : null);
    if (!hex) return { why: `color: one of ${DRAFT_COLORS.map((c) => `${c.label.toLowerCase()} (${c.id})`).join(', ')}` };
  }
  if (rec.a && rec.b && Math.hypot(rec.a[0] - rec.b[0], rec.a[1] - rec.b[1]) < 1e-9) return { why: `that ${kind} cannot be drawn (its two points are the same)` };
  const full = draftFrom(rec, { style, color: hex, view });
  // drawn at all? (the geometry the sheet draws: a line of no length, an empty region... is no drafting)
  let g = null;
  try { g = draftGeom(full, 1); } catch { g = null; }
  if (!g) return { why: `that ${kind} cannot be drawn (${kind === 'line' || kind === 'breakline' || kind === 'matchline' || kind === 'arrow' || kind === 'refplane' ? 'its two points are the same' : 'check its sizes: lengths over 0, enough points'})` };
  if (kind === 'symbol' && !SYMBOLS[rec.sym]) return { why: `shape.sym: one of ${SYMBOL_IDS.join(', ')}` };
  return { rec: full };
}

/** A drafting entity as read answers it: its geometry in the tool's words for its frame (paper y back to down). */
export function draftEcho(d) {
  const frame = d.view ? 'plan' : 'paper', sx = d.view ? '_plan' : '_paper';
  const out = { id: d.id, kind: d.kind, style: d.style || (d.kind === 'region' ? d.edge || null : null), color: d.color || '#000000', view: d.view || null, pinned: !!d.pinned };
  const P = (p) => (Array.isArray(p) ? pt2(outFrame(p, frame)) : null);
  for (const k of ['a', 'b', 'c', 'p', 'at']) if (Array.isArray(d[k])) out[k + sx] = P(d[k]);
  if (Array.isArray(d.pts)) out['pts' + sx] = d.pts.map(P);
  if (Array.isArray(d.loops)) out['loops' + sx] = d.loops.map((L) => ({ pts: (L.pts || []).map(P) }));
  for (const k of ['ax', 'dir']) if (Array.isArray(d[k])) out[k + sx] = P(d[k]);
  for (const k of ['r', 'r0', 'r1', 'w']) if (Number.isFinite(d[k])) out[k + sx] = r3(d[k]);
  for (const k of ['text', 'name', 'sym', 'fill', 'look', 'head', 'ends']) if (d[k] !== undefined) out[k] = d[k];
  if (Number.isFinite(d.a0)) out.a0_deg = r2((d.a0 * 180) / Math.PI);
  if (Number.isFinite(d.da)) out.da_deg = r2((d.da * 180) / Math.PI);
  if (Number.isFinite(d.ang)) out.ang_deg = r2(d.ang);
  return out;
}

/** The matrices from a frame's coordinates to the paper's frame (y up) and back: { F, Fi } (draftedit.js's form). */
export function frameMats(X) {
  const pf = (p) => { const q = X.P(p); return [q[0], -q[1]]; };
  const o = pf([0, 0]), ex = pf([1, 0]), ey = pf([0, 1]);
  const F = [ex[0] - o[0], ex[1] - o[1], ey[0] - o[0], ey[1] - o[1], o[0], o[1]];
  const [a, b, c, d, e, f] = F, det = a * d - b * c;
  const ia = d / det, ib = -b / det, ic = -c / det, id = a / det;
  return { F, Fi: [ia, ib, ic, id, -(ia * e + ic * f), -(ib * e + id * f)] };
}

/** An entity in frame X mapped by M (a map of the paper's frame): Fi · M · F. */
export function mapEnt(d, M, X) {
  const { F, Fi } = frameMats(X);
  return E.transformDraft(d, E.mMul(Fi, E.mMul(M, F)));
}

/** Drafting moved by v in the paper's frame (inches, y up): list [{ d, X }] -> the moved entities (same ids). */
export function draftsMoved(list, v) {
  const M = E.mMove(v);
  return list.map(({ d, X }) => mapEnt(d, M, X));
}

/** Drafting turned by ang (radians, counterclockwise) about center (the paper's frame): list [{ d, X }] -> the turned entities. */
export function draftsTurned(list, center, ang) {
  const M = E.mRotate(center, ang);
  return list.map(({ d, X }) => mapEnt(d, M, X));
}

/** An entity's box on the paper (y down): [x0, y0, x1, y1] or null. X: its frame. */
export function draftBox(d, X, sheet = null) {
  const s = draftShape(d, X, { sheet });
  return s?.bbox || null;
}

// ───────────────────────────── rows for read ─────────────────────────────

/** What an anchor stands on, in the words the tool takes as a ref (a free point: its plan point). */
export function anchorWords(an) {
  if (!an) return null;
  if (an.duct) return { duct: { run: an.duct.run, seg: an.duct.seg, side: an.duct.side || 0 } };
  if (an.vtx) return { vtx: { run: an.vtx.run, i: an.vtx.i } };
  if (an.dev) return { dev: { kind: an.dev.kind, tag: an.dev.tag } };
  if (an.g) return { line: { g: an.g } };
  return { point_plan: pt2(an.p) };
}

/** A sheet dimension (or spot elevation) as read answers it; text: its words as the sheet writes them. */
export function dimRow(d, text) {
  const off = Array.isArray(d.off) ? d.off.map(r3) : null;
  const row = { id: d.id, view: d.view || null, kind: d.kind, text, off_paper: off };
  if (d.kind === 'spot') Object.assign(row, { run: d.a?.duct?.run || null, seg: d.a?.duct?.seg ?? null, show: d.show || 'actual', leader: d.leader !== false, orient: d.orient === 'v' ? 'v' : 'h' });
  else if (d.kind === 'linear') Object.assign(row, { orient: d.orient || null, across_parallel_lines: !!d.par, a: anchorWords(d.a), b: anchorWords(d.b) });
  if (d.auto) row.auto = true;
  return row;
}

/** A note as read answers it. */
export function noteRow(n, text) {
  return {
    id: n.id, text, at_paper: Array.isArray(n.at) ? n.at.map(r3) : null, view: n.view || null, off_paper: Array.isArray(n.off) ? n.off.map(r3) : null,
    size_paper: n.size ?? 0.125, color: n.color || '#000', align: n.align || 'start',
    ...(Array.isArray(n.leader) ? { [n.view ? 'leader_plan' : 'leader_paper']: n.leader.map(r3) } : {}),
  };
}

/** A revision cloud as read answers it: its outline in the frame it is kept in. */
export function cloudRow(c) {
  return { id: c.id, rev: c.rev == null ? '' : String(c.rev), view: c.view || null, auto: !!c.auto, delta: c.delta !== false, [c.view ? 'outline_plan' : 'outline_paper']: (c.pts || []).map(pt2) };
}

/** The refs a plan can be dimensioned to, one row each (center lines, run points, devices, background lines), as read lists them. */
export function refRows(cat, viewId) {
  const rows = [];
  for (const l of cat.lines) {
    if (l.kind === 'duct' && l.side) continue;
    rows.push({ view: viewId, ref: refWords(l.ref, l.index), what: l.kind === 'duct' ? 'duct center line (side 1 and -1 are its walls)' : `${l.kind} line`, a_plan: pt2(l.a), b_plan: pt2(l.b) });
  }
  for (const q of cat.points) rows.push({ view: viewId, ref: refWords(q.ref), what: q.ref.vtx ? (q.ref.vtx.end ? 'duct line end' : 'duct line bend') : `${q.ref.dev.kind} ${q.ref.dev.tag}`, at_plan: pt2(q.p) });
  return rows;
}

export { paperFrame, labelText, LINE_STYLES, STYLE_IDS, DRAFT_COLORS, SYMBOL_IDS, KIND_LABELS, DEVICE_KINDS };
