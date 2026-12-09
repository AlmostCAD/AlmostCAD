// Fitting by fitting edits of a takeoff (pure, Node-tested): what TAKEOFF's MODIFY tools do to the job. A duct line is
// a run's points and its segments' sizes and heights; its fittings (elbows, transitions, offsets, taps, caps) are
// built from them (geometry.js). So a fitting is edited through the run: an elbow is a vertex, a straight a segment,
// a transition or an offset where the size or the height changes. What hangs on a run (a branch's tap, a diffuser's
// spin-in, a grille's collar, a box) stays connected: its spot is kept as a place along the run (segment and how far
// along) and put back where that place is after the edit ("stay connected").
//
// Every function changes the job handed in (TAKEOFF hands a copy) and returns what it did:
//   { ok, why (when not), made: [new run ids], gone: [run ids] }
//
//   ref (a picked piece): { run, kind: 'straight' | 'elbow' | 'transition' | 'offset' | 'joint' | 'cap' | 'collar' |
//                           'riser' | 'drop' | 'end' | 'accessory', seg | vtx | which | acc }
//                         { run, kind: 'line' }  the whole run (Tab)
//                         { vav: tag }  { terminal: tag, part: 'device' | 'runout' | 'flex' }
//                         { run, kind: 'tee', which }  the fitting where ducts end on each other (0.27.0)
import { closestOnRun } from './geometry.js';
import RULES from './fittingModel.json' with { type: 'json' };
import { itemKey, sizeArea, boxAtEnd, boxAtStart, sizeText, scheduleRow, equipmentFromRisers, unitTag, renameRun, WALLS, UNIT_KINDS, unitKind, ROOF_TOPS, ROOF_ABOVE, RISER_FLOORS_MAX, fanFlexAt, boxInlets, deckSpacing, hotHand, segMetal } from './job.js';
import { RISING, VOLUME_DAMPERS } from './accessories.js';
import { linked, chainOf } from './fittingNet.js';
import { netFromJob, jobFromNet } from './netConvert.js';
import { replaceFitting, deleteFitting } from './netEdit.js';
import { allowedParam, extraFields } from '../duct/jdfittings.js';
import { ratedWallsOf, parseRating } from './ratedwalls.js';
import { jogAt, jogStartOf, jogBlocked, JOG_MAX_DEG } from './jogs.js';

/** A fitting's own values in words (for a refusal). */
const valueKeys = (type) => extraFields(type).map((f) => f.key).join(', ') || 'it has none';

const EPS = 1e-6;
/** The far limit of an edit (inches): nothing in a building is ten thousand feet long. */
export const MAX_IN = 120000;
/** The ends duct can be drawn on from (Extend): a cap or an open end. */
export const EXTENDS = new Set(['cap', 'open']);
const ENDWORD = { tap: 'a tap on its main', vav_in: 'a VAV box\'s inlet', vav_out: 'a VAV box\'s discharge', riser: 'a riser', drop: 'a drop to a grille', tee: 'a tee', unit: 'a unit' };
const runOf = (job, id) => job.runs.find((r) => r.id === id) || null;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, s) => [a[0] * s, a[1] * s];
const len = (a) => Math.hypot(a[0], a[1]);
const unit = (a) => { const l = len(a); return l > EPS ? [a[0] / l, a[1] / l] : [1, 0]; };
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const fail = (why) => ({ ok: false, why, made: [], gone: [] });
const done = (extra = {}) => ({ ok: true, made: [], gone: [], ...extra });

/** A picked piece of the model as a reference to edit by. piece: the model piece (null for a part); key: its item. */
export function refOf(piece, key, { base = '' } = {}) {
  const i = key.indexOf(':');
  const kind = key.slice(0, i), id = key.slice(i + 1);
  if (kind === 'vav') return { vav: id };
  if (kind === 'terminal') return { terminal: id, part: piece ? 'runout' : base === 'flex' ? 'flex' : 'device' };
  if (kind === 'equipment') return { equipment: id };
  if (kind !== 'run' || !piece) return { run: id, kind: 'line' };
  // (round 136: a tap on its main's top or bottom - its collar, leg and turn are the tap's)
  if (piece.tapFace) return { run: id, kind: 'collar', which: piece.which || 'start' };
  // (a rising branch's riser is its rising branch straight: picked, edited and deleted with it)
  if (piece.rising != null) return { run: id, kind: 'accessory', acc: piece.rising };
  // (a drop's turn down and its outlet are the drop's - round 7)
  if (piece.dropTurn || piece.outlet) return { run: id, kind: 'drop', which: piece.which };
  // (round 8: a riser on a corner - its two elbows and the riser between - is that corner's)
  if (piece.cornerRiser != null) return { run: id, kind: 'elbow', vtx: piece.cornerRiser };
  // (a riser's top over the roof - its elbows - is the riser's: round 7)
  if (piece.riser || piece.riserTurn || piece.roofTop) return { run: id, kind: 'riser', which: piece.which };
  if (piece.drop) return { run: id, kind: 'drop', which: piece.which };
  if (piece.kind === 'straight') return { run: id, kind: 'straight', seg: piece.seg };
  if (piece.kind === 'elbow') return { run: id, kind: 'elbow', vtx: piece.vtx };
  if (piece.kind === 'transition') {
    const same = piece.sizeA && piece.sizeB && piece.sizeA.shape === piece.sizeB.shape && Math.abs(piece.sizeA.w - piece.sizeB.w) < 0.01 && Math.abs(piece.sizeA.d - piece.sizeB.d) < 0.01;
    // (round 8: a jog's one-piece offset of one size is an offset too)
    return { run: id, kind: (piece.offset || piece.jog) && same ? 'offset' : 'transition', vtx: piece.seg };
  }
  if (piece.kind === 'joint') return { run: id, kind: 'joint', seg: piece.seg };
  if (piece.kind === 'cap') return { run: id, kind: 'cap', which: piece.which };
  if (piece.kind === 'tee') return { run: id, kind: 'tee', which: piece.which };
  if (piece.kind === 'collar') return { run: id, kind: 'collar', which: piece.which || 'start' };
  // (round 7: a flex connector at a fan is the line's end's - picked, it is the line, with its end's Flex connector row)
  if (piece.kind === 'accessory' && piece.fc) return { run: id, kind: 'line' };
  if (piece.kind === 'accessory') return { run: id, kind: 'accessory', acc: piece.acc };
  return { run: id, kind: 'line' };
}

/** Two references to the same piece. */
export function sameRef(a, b) {
  if (!a || !b) return false;
  return ['run', 'kind', 'seg', 'vtx', 'which', 'acc', 'vav', 'terminal', 'part', 'equipment', 'hanger'].every((k) => (a[k] ?? null) === (b[k] ?? null));
}

/** The item a reference is part of (its key in the takeoff list). */
export function refItem(ref) {
  if (ref.vav) return itemKey('vav', ref.vav);
  if (ref.terminal) return itemKey('terminal', ref.terminal);
  if (ref.equipment) return itemKey('equipment', ref.equipment);
  return itemKey('run', ref.run);
}

// ───────────────────────────── staying connected ─────────────────────────────

/**
 * Everything that hangs on a run, with its place along it: [{ type: 'tap' | 'feed' | 'collar' | 'vavIn' | 'vavOut',
 * on (run id), seg, t, off (signed distance off the centerline), ... }]
 */
export function attachments(job) {
  const out = [];
  const place = (on, p) => {
    const r = runOf(job, on);
    if (!r || !p) return null;
    const c = closestOnRun(r, p);
    if (!c) return null;
    const a = r.pts[c.seg], b = r.pts[c.seg + 1];
    const u = unit(sub(b, a));
    const off = (p[0] - a[0]) * -u[1] + (p[1] - a[1]) * u[0];
    // (where it is and which way its straight ran: put back there when the straight keeps its direction - 0.30)
    return { on, seg: c.seg, t: c.t, off, p: [p[0], p[1]], u };
  };
  for (const r of job.runs) {
    for (const which of ['start', 'end']) {
      const e = r[which];
      if (e.k !== 'tap' || !e.on) continue;
      const p = which === 'start' ? r.pts[0] : r.pts[r.pts.length - 1];
      const pl = place(e.on, p);
      if (pl) out.push({ type: 'tap', run: r.id, which, ...pl, off: 0 });
    }
  }
  for (const t of job.terminals) if (t.feed?.run) { const pl = place(t.feed.run, t.feed.tap); if (pl) out.push({ type: 'feed', tag: t.tag, ...pl, off: 0 }); }
  job.collars.forEach((c, i) => { const pl = place(c.run, c.xy); if (pl) out.push({ type: 'collar', i, obj: c, grille: c.grille, ...pl, off: 0 }); });
  // what sits in a run's straights (a damper, an access door...): its middle's place along the run
  for (const r of job.runs) for (const ac of r.acc || []) { const pl = place(r.id, ac.xy); if (pl) out.push({ type: 'acc', obj: ac, ...pl, off: 0 }); }
  return out;
}

/**
 * Put what hangs on runs back on them after an edit. map(on, seg, t) -> { on, seg, t } | null (the place is gone: it
 * comes off: a branch's end is left open, a diffuser unfed, a grille's collar dropped). Default: the same place.
 */
export function reattach(job, atts, map = (on, seg, t) => ({ on, seg, t })) {
  const dropCollars = new Set();
  // accessories: taken off every run (a cut run's two parts share its list) and put back where their place is now
  const accs = atts.filter((a) => a.type === 'acc');
  if (accs.length) {
    const was = new Set(accs.map((a) => a.obj));
    for (const r of job.runs) if (r.acc) { r.acc = r.acc.filter((x) => !was.has(x)); if (!r.acc.length) delete r.acc; }
  }
  for (const a of atts) {
    const to = map(a.on, a.seg, a.t);
    const r = to && runOf(job, to.on);
    const ok = r && to.seg >= 0 && to.seg < r.pts.length - 1;
    let at = ok ? lerp(r.pts[to.seg], r.pts[to.seg + 1], Math.max(0, Math.min(1, to.t))) : null;
    // its straight still runs the same way (stretched, shortened or slid along itself): it stays where it was on it, not
    // at the same share of it - a branch on a main whose other end moved does not slant (0.30)
    if (ok && a.p && a.u && to.t === a.t) {
      const A = r.pts[to.seg], B = r.pts[to.seg + 1], L = len(sub(B, A));
      const u = L > EPS ? mul(sub(B, A), 1 / L) : null;
      if (u && u[0] * a.u[0] + u[1] * a.u[1] > 1 - 1e-9) {
        const s1 = (a.p[0] - A[0]) * u[0] + (a.p[1] - A[1]) * u[1];
        if (s1 >= 0 && s1 <= L) at = add(A, mul(u, s1));
      }
    }
    if (a.type === 'tap') {
      const c = runOf(job, a.run);
      if (!c) continue;
      if (!ok) { c[a.which] = { k: 'open', note: `was tapped on ${a.on}` }; continue; }
      c[a.which] = { ...c[a.which], on: to.on };
      if (a.which === 'start') c.pts[0] = at; else c.pts[c.pts.length - 1] = at;
    } else if (a.type === 'feed') {
      const t = job.terminals.find((x) => x.tag === a.tag);
      // (a feed the edit let go of - the device dropped to a duct's end - stays let go: round 7, put back half-made it
      // left the device fed and dropped to at once, and the edit failed with nothing said)
      if (!t || !t.feed) continue;
      if (!ok) { t.feed = null; continue; }
      t.feed = { ...t.feed, run: to.on, tap: at };
    } else if (a.type === 'collar') {
      // (the collar as it is now: one the edit took off stays off, and the others keep their own places)
      const i = a.obj ? job.collars.indexOf(a.obj) : a.i;
      if (i < 0 || !job.collars[i]) continue;
      if (!ok) { dropCollars.add(i); continue; }
      const c = { ...job.collars[i], run: to.on, xy: at };
      // (round 7) a sidewall grille stays on the side it stands on: its side is the left (1) or right of the way its
      // duct runs, and the duct turned end for end under it - joined to another, put into a box from its far end - had
      // it jump to the duct's other side
      if (a.u && (c.mount === 'side' || c.drawnSide)) {
        const d = sub(r.pts[to.seg + 1], r.pts[to.seg]), L = len(d);
        if (L > EPS && (d[0] * a.u[0] + d[1] * a.u[1]) / L < -0.5) {
          if (c.mount === 'side') c.side = c.side === -1 ? 1 : -1;
          if (c.drawnSide) c.drawnSide = -c.drawnSide;
        }
      }
      job.collars[i] = c;
    } else if (a.type === 'acc') {
      if (!ok) continue;
      (r.acc ||= []).push({ ...a.obj, xy: at });
    }
  }
  if (dropCollars.size) job.collars = job.collars.filter((c, i) => !dropCollars.has(i));
}

/** The boxes on a run's ends follow them: a box sits between its inlet's end and its discharge's start. */
function boxesFollow(job, before, skip = new Set()) {
  for (const v of job.vavs) {
    const b = before.get(v.tag);
    if (!b || skip.has(v.tag)) continue;
    // a duct that no longer ends on the box (cut, deleted) does not carry it
    let inlet = b.inlet && runOf(job, b.inlet), outlet = b.outlet && runOf(job, b.outlet);
    if (inlet && !(inlet.end.k === 'vav_in' && boxAtEnd(job, inlet) === v.tag)) inlet = null;
    if (outlet && !(outlet.start.k === 'vav_out' && boxAtStart(job, outlet) === v.tag)) outlet = null;
    const pIn = inlet ? inlet.pts[inlet.pts.length - 1] : null, pOut = outlet ? outlet.pts[0] : null;
    let d = null;
    if (pIn && b.pIn) d = sub(pIn, b.pIn);
    else if (pOut && b.pOut) d = sub(pOut, b.pOut);
    if (d && len(d) > EPS && v.xy) v.xy = add(v.xy, d);
  }
}
function boxEnds(job) {
  const m = new Map();
  for (const v of job.vavs) {
    const inlet = job.runs.find((r) => r.end.k === 'vav_in' && boxAtEnd(job, r) === v.tag);
    const outlet = job.runs.find((r) => r.start.k === 'vav_out' && boxAtStart(job, r) === v.tag);
    m.set(v.tag, { inlet: inlet?.id, outlet: outlet?.id, pIn: inlet ? inlet.pts[inlet.pts.length - 1].slice() : null, pOut: outlet ? outlet.pts[0].slice() : null });
  }
  return m;
}

/** A new run id like `base` that the job does not have yet. */
export function freeId(job, base) {
  const ids = new Set(job.runs.map((r) => r.id));
  if (!ids.has(base)) return base;
  for (let n = 2; ; n++) if (!ids.has(`${base}-${n}`)) return `${base}-${n}`;
}

/**
 * The name of a line's far part where it is cut in two: its name and the next letter - SA-4b, then SA-4c for a cut of
 * SA-4b (round 7: two tees put in one line made SA-4b and SA-4bb).
 */
export function partId(job, id) {
  const ids = new Set(job.runs.map((r) => r.id));
  const m = /^(.*\d)([b-y])$/.exec(id);
  const base = m ? m[1] : id;
  for (let c = m ? m[2].charCodeAt(0) + 1 : 98; c <= 122; c++) if (!ids.has(base + String.fromCharCode(c))) return base + String.fromCharCode(c);
  return freeId(job, `${id}b`);
}

/** The first free name of a numbered kind: SA-D1, SA-D2, SA-D3 ... (round 7: the second line drawn was "SA-D1-2"). */
export function freeSeq(job, prefix) {
  const ids = new Set(job.runs.map((r) => r.id));
  for (let n = 1; ; n++) if (!ids.has(`${prefix}${n}`)) return `${prefix}${n}`;
}

/** Put a run in the reading order right after another (or on the end). */
function orderAfter(job, id, after) {
  job.order = (job.order || []).filter((e) => !(e.kind === 'run' && e.id === id));
  const i = after ? job.order.findIndex((e) => e.kind === 'run' && e.id === after) : -1;
  job.order.splice(i >= 0 ? i + 1 : job.order.length, 0, { kind: 'run', id });
}
function orderDrop(job, kind, id) { job.order = (job.order || []).filter((e) => !(e.kind === kind && e.id === id)); }

/** Vertex-keyed fitting settings after vertices are inserted (at) or taken out (gone). */
function shiftFit(r, fn) {
  if (!r.fit) return;
  const out = {};
  for (const [k, v] of Object.entries(r.fit)) { const n = fn(+k); if (n != null && n >= 0) out[n] = v; }
  r.fit = Object.keys(out).length ? out : undefined;
  if (!r.fit) delete r.fit;
}


// ───────────────────────────── ends that stay where they are (0.132) ─────────────────────────────

/**
 * What a duct's end is joined to that does not come along when the duct moves: a tee (the other ducts on it), a unit,
 * a grille at the foot of a drop, a VAV box that has both its ducts. A snapshot before an edit moves points; `settle`
 * puts those ends back after it: the end is put where it was (a short leg is made from the moved duct to it), so
 * nothing is left standing apart from what it was joined to (round 136: a straight dragged off a tee left the tee
 * open; a main turned left the units and the grilles where they were).
 */
function anchorSnap(job) {
  const ends = [];
  for (const r of job.runs) {
    for (const which of ['start', 'end']) {
      const e = r[which];
      const p = endPt(r, which).slice(0, 2);
      if (e.k === 'tee' && (e.with || []).length) ends.push({ run: r.id, which, kind: 'tee', p, with: e.with.slice() });
      else if (e.k === 'unit' && e.tag) ends.push({ run: r.id, which, kind: 'unit', p, tag: e.tag });
      else if (e.k === 'drop' && e.grille && e.mount !== 'end') ends.push({ run: r.id, which, kind: 'drop', p, grille: e.grille });
      else if (e.k === 'vav_in' || e.k === 'vav_out') ends.push({ run: r.id, which, kind: 'box', p, tag: e.tag });
    }
  }
  return { ends, units: new Map((job.equipment || []).map((u) => [u.tag, u.xy ? { xy: u.xy.slice(0, 2), dir: (u.dir || [1, 0]).slice(0, 2) } : null])), grilles: new Map((job.terminals || []).map((t) => [t.tag, t.xy ? t.xy.slice(0, 2) : null])), boxes: boxEnds(job), vavs: new Map((job.vavs || []).map((v) => [v.tag, { xy: v.xy ? v.xy.slice() : null, dir: v.dir ? v.dir.slice() : null }])) };
}

/** A duct's end put back on `p`: a vertex there, the duct's own size and height on the short leg to the moved end. */
function pinEnd(job, r, which, p) {
  const cur = endPt(r, which);
  if (len(sub(cur, p)) < 0.01) return;
  if (which === 'start') {
    r.pts.unshift(p.slice(0, 2));
    r.segs.unshift({ ...r.segs[0], size: { ...r.segs[0].size } });
    shiftFit(r, (k) => k + 1);
  } else {
    r.pts.push(p.slice(0, 2));
    r.segs.push({ ...r.segs[r.segs.length - 1], size: { ...r.segs[r.segs.length - 1].size } });
  }
}

/**
 * After an edit moved points: the ends in `snap` that moved off what they are joined to. { grilles: 'follow' } a grille
 * at the foot of a drop goes with the end (a straight stretched keeps it: 'pin'); { boxes: true } a box with both
 * its ducts is kept in line with them (the end stays at the box).
 */
function settle(job, snap, { grilles = 'follow', boxes = false } = {}) {
  const ids = new Set(job.runs.map((r) => r.id));
  for (const a of snap.ends) {
    if (!ids.has(a.run)) continue;
    const r = runOf(job, a.run);
    const e = r[a.which];
    const now = endPt(r, a.which);
    const d = sub(now, a.p);
    if (len(d) < 0.01) continue;
    if (a.kind === 'tee') {
      if (e.k !== 'tee') continue;
      // the others stayed on the old spot: this one is put back there
      const stayed = (e.with || []).some((id) => { const o = runOf(job, id); return o && [o.pts[0], o.pts[o.pts.length - 1]].some((q) => len(sub(q, a.p)) < 1); });
      if (stayed) pinEnd(job, r, a.which, a.p);
    } else if (a.kind === 'unit') {
      const u = job.equipment.find((x) => x.tag === a.tag), was = snap.units.get(a.tag);
      // (a unit turned about its own middle stays where it is: its ends go round with it)
      if (u?.xy && was && len(sub(u.xy, was.xy)) < 0.01 && len(sub((u.dir || [1, 0]).slice(0, 2), was.dir)) < 1e-6) pinEnd(job, r, a.which, a.p);
    } else if (a.kind === 'drop') {
      const t = job.terminals.find((x) => x.tag === a.grille), was = snap.grilles.get(a.grille);
      if (!t?.xy || !was) continue;
      if (grilles === 'pin') { if (len(sub(t.xy, was)) < 0.01) pinEnd(job, r, a.which, a.p); }
      else if (len(sub(t.xy, was)) < 0.01) t.xy = add(t.xy, d);
    } else if (a.kind === 'box' && boxes) {
      // the box has both its ducts: this end stays at it (the other duct's end did not come along)
      const b = snap.boxes.get(a.tag);
      if (!b?.inlet || !b?.outlet) continue;
      const other = runOf(job, a.which === 'end' ? b.outlet : b.inlet);
      const o = other && (a.which === 'end' ? other.pts[0] : other.pts[other.pts.length - 1]);
      const was = a.which === 'end' ? b.pOut : b.pIn;
      if (o && was && len(sub(o, was)) < 0.01) {
        pinEnd(job, r, a.which, a.p);
        // (a box that rode on the end that moved stays too)
        const v = job.vavs.find((x) => x.tag === a.tag), sv = snap.vavs.get(a.tag);
        if (v && sv?.xy) { v.xy = sv.xy.slice(); if (sv.dir) v.dir = sv.dir.slice(); }
      }
    }
  }
}

/** An edit that moves points, its anchored ends settled after it. */
const settled = (raw, opts = {}) => function (job, ...args) {
  const snap = anchorSnap(job);
  const res = raw(job, ...args);
  if (res && res.ok !== false) settle(job, snap, opts);
  return res;
};

// ───────────────────────────── the edits ─────────────────────────────

/** Change the size of a piece (a transition: side 'a' before it or 'b' after it), a whole line, a branch's tap. */
export function resize(job, ref, size, { side = 'b' } = {}) {
  if (ref.terminal) return resizeRunout(job, ref, size);
  const r = runOf(job, ref.run);
  if (!r) return fail('That duct is not in the takeoff any more');
  if (ref.kind === 'tee') return fail('A tee takes the sizes of the ducts on it: size a duct');
  if (!size || !(size.w > 0) || !(size.d > 0)) return fail('Type a size: 16x12, 10Ø or 36x28 FO');
  const s = { ...size };
  const segs = [];
  if (ref.kind === 'line') r.segs.forEach((_, i) => segs.push(i));
  else if (ref.kind === 'straight' || ref.kind === 'joint') segs.push(ref.seg);
  else if (ref.kind === 'elbow') segs.push(ref.vtx - 1, ref.vtx);
  else if (ref.kind === 'transition' || ref.kind === 'offset') segs.push(side === 'a' ? ref.vtx - 1 : ref.vtx);
  else if (ref.kind === 'collar' || ref.kind === 'cap' || ref.kind === 'riser' || ref.kind === 'drop' || ref.kind === 'end') segs.push(ref.which === 'end' ? r.segs.length - 1 : 0);
  for (const i of segs) if (r.segs[i]) {
    const old = r.segs[i];
    // a duct kept at its height keeps its top where it was (sizes change under the structure, top flush)
    const z = old.z != null && r.fixedZ ? old.z + (old.size.d - s.d) / 2 : old.z;
    r.segs[i] = { ...old, size: { ...s }, z };
  }
  // (round 7) a volume damper in a stretch made another shape takes that shape's damper: a rect sleeve stayed in a runout
  // read as 6x6 and made round ("Rect damper sleeve 6Ø" in the list)
  const changed = new Set(segs);
  for (const ac of r.acc || []) {
    if (!VOLUME_DAMPERS.has(ac.type) || !Array.isArray(ac.xy)) continue;
    if (!changed.has(closestOnRun(r, ac.xy).seg)) continue;
    ac.type = s.shape === 'round' ? 'round_damper' : s.shape === 'oval' ? 'oval_damper' : ac.type === 'damper_box_rect' ? 'damper_box_rect' : 'damper_sleeve_rect';
  }
  return done();
}

/**
 * An air device's runout sized: the runout is the device's neck as the plan writes it (the checks compare it with the
 * neck its type has on the schedule), so this is the device's own neck. ref: { terminal, part: 'runout' }.
 */
function resizeRunout(job, ref, size) {
  const t = job.terminals.find((x) => x.tag === ref.terminal);
  if (!t) return fail(`${ref.terminal} is not in the takeoff`);
  if (ref.part !== 'runout') return fail(`${t.tag}: size takes a runout ({ terminal: "${t.tag}", part: "runout" }); a device's face and neck come from its type on the air device schedule`);
  if (!t.feed) return fail(`${t.tag} has no runout to size: it is fed by no duct`);
  return setDevice(job, t.tag, { neck: size });
}

/**
 * Move pieces by d = [dx, dy, dz] (inches). The ducts on each side stretch; what hangs on a moved stretch follows.
 * Plan: an elbow moves its vertex; a straight both its ends; a transition / offset slides along the duct; a tap
 * slides its branch along the main; a cap or an open end moves its end; a whole line, a box, a diffuser or grille move
 * whole. Height: a straight, an elbow's two legs, an end's last stretch or a whole line go up or down (offsets are
 * made where they meet what stays); such a run keeps its heights from then on (`fixedZ`).
 */
/**
 * (round 136) A branch's tap dragged along its main: the tap goes to the point of the main nearest the pointer, round the
 * main's corners too. Past an elbow the branch turns with the main (it keeps its angle to it and its side of it), what
 * hangs on the branch comes along. The tap keeps clear of the fittings on the main (half its own width and the rules'
 * edge distance): where the pointer is inside that it goes to the nearest clear place; refused only when no part of the
 * main can hold it, and the message says what to do instead.
 */
function slideTap(job, r, which, plan) {
  const on = runOf(job, r[which].on);
  const n = r.pts.length, k = which === 'start' ? 0 : n - 1;
  const p0 = r.pts[k];
  if (!on || on.pts.length < 2) { r.pts = r.pts.map((p) => add(p, plan)); return done(); }
  const P = on.pts, m = P.length;
  const cum = [0];
  for (let i = 0; i < m - 1; i++) cum.push(cum[i] + len(sub(P[i + 1], P[i])));
  const total = cum[m - 1];
  const pointAt = (S) => {
    let i = 0;
    while (i < m - 2 && S > cum[i + 1]) i++;
    const L = cum[i + 1] - cum[i];
    const t = L > EPS ? Math.max(0, Math.min(1, (S - cum[i]) / L)) : 0;
    return { seg: i, at: lerp(P[i], P[i + 1], t) };
  };
  // the fittings on the main: a corner, a change of size (not a joint of one line and one size)
  const fits = [];
  for (let i = 1; i < m - 1; i++) {
    const a = unit(sub(P[i], P[i - 1])), b = unit(sub(P[i + 1], P[i]));
    const turns = Math.abs(a[0] * b[1] - a[1] * b[0]) > 1e-3 || a[0] * b[0] + a[1] * b[1] < 0;
    const sa = on.segs[i - 1]?.size, sb = on.segs[i]?.size;
    if (turns || JSON.stringify(sa) !== JSON.stringify(sb)) fits.push(cum[i]);
  }
  const bw = r.segs[Math.min(r.segs.length - 1, which === 'start' ? 0 : r.segs.length - 1)]?.size?.w || 0;
  const need = bw / 2 + RULES.geometry.tapEdgeIn + 0.01;
  const clear = (S) => fits.every((F) => Math.abs(S - F) >= need - 1e-6);
  const target = add(p0, plan);
  const c = closestOnRun(on, target);
  if (len(sub(c.at, p0)) < 1e-6) return done();   // the pointer is square to the main from where the tap is: it stays
  const S0 = cum[c.seg] + c.t * (cum[c.seg + 1] - cum[c.seg]);
  let S = S0;
  if (!clear(S)) {
    const cands = [];
    for (const F of fits) for (const S1 of [F - need, F + need]) if (S1 >= 0 && S1 <= total && clear(S1)) cands.push(S1);
    if (!cands.length) {
      return fail(`${r.id}'s tap cannot go there: no straight of ${on.id} is long enough to hold it clear of its corners (a ${Math.round(bw)}" branch needs ${Math.round(need * 2)}" of straight between fittings). Make a straight of ${on.id} longer first, or leave the tap where it is`);
    }
    let best = null;
    for (const S1 of cands) { const d = len(sub(pointAt(S1).at, target)); if (!best || d < best.d) best = { S: S1, d }; }
    S = best.S;
  }
  const q = pointAt(S);
  const s0 = closestOnRun(on, p0).seg;
  const d0 = unit(sub(P[s0 + 1], P[s0])), d1 = unit(sub(P[q.seg + 1], P[q.seg]));
  const phi = Math.atan2(d0[0] * d1[1] - d0[1] * d1[0], d0[0] * d1[0] + d0[1] * d1[1]);
  if (len(sub(q.at, p0)) < 1e-9 && Math.abs(phi) < 1e-9) return done();
  const cs = Math.cos(phi), sn = Math.sin(phi);
  const f = (p) => { const v = sub(p, p0); return [q.at[0] + v[0] * cs - v[1] * sn, q.at[1] + v[0] * sn + v[1] * cs]; };
  const res = carryAfterRaw(job, r, -1, f, { from: 0 });
  if (res.ok === false) return res;
  r.pts[k] = q.at.slice();
  return done({ carriedBoxes: res.carriedBoxes || [] });
}

/**
 * (round 136) Where a box, a unit or a grille's drop sits is dragged by `plan`: the ducts on it stay square to it. Each
 * duct's end slides along its own way (the last straight stretches or shortens); what is sideways of that goes
 * the way a dragged straight does (shiftStraight): the ducts before it stretch where an elbow is, a jog of two elbows
 * is put in where the duct runs on in line, or the whole duct slides when it is one straight - never a slanted piece.
 * ends: [{ id, which }] the ducts on it. -> { ok } or a refusal that says what to do instead.
 */
function slideSocket(job, ends, plan, what) {
  const MIN = 1;
  const want = [];
  for (const { id, which } of ends) {
    const r = runOf(job, id);
    if (!r || r.pts.length < 2) continue;
    const n = r.pts.length;
    const out = which === 'start' ? unit(sub(r.pts[0], r.pts[1])) : unit(sub(r.pts[n - 1], r.pts[n - 2]));
    const along = plan[0] * out[0] + plan[1] * out[1];
    const lastLen = len(which === 'start' ? sub(r.pts[1], r.pts[0]) : sub(r.pts[n - 1], r.pts[n - 2]));
    if (lastLen + along < MIN) return fail(`${id} is only ${Math.round(lastLen)}" long at ${what}: that is too far along it. Move ${what} less (at most ${Math.max(0, Math.floor(lastLen - MIN))}" toward the duct), or move ${id} first`);
    want.push({ id, which, out, along, to: add(which === 'start' ? r.pts[0] : r.pts[n - 1], plan) });
  }
  for (const w of want) {
    const r = runOf(job, w.id);
    const n = r.pts.length, k = w.which === 'start' ? 0 : n - 1;
    r.pts[k] = add(r.pts[k], mul(w.out, w.along));
    const across = [plan[0] - w.out[0] * w.along, plan[1] - w.out[1] * w.along];
    if (len(across) > 1e-4) {
      const res = shiftStraightRaw(job, { run: w.id, kind: 'straight', seg: w.which === 'start' ? 0 : n - 2 }, across);
      if (res.ok === false) return res;
    }
  }
  // it must have come out square: the end where the socket is now, the last straight in the way it ran
  for (const w of want) {
    const r = runOf(job, w.id), n = r.pts.length;
    const p = w.which === 'start' ? r.pts[0] : r.pts[n - 1];
    const q = w.which === 'start' ? r.pts[1] : r.pts[n - 2];
    const u = unit(sub(p, q));
    if (len(sub(p, w.to)) > 0.05 || Math.abs(u[0] * w.out[1] - u[1] * w.out[0]) > 0.01 || u[0] * w.out[0] + u[1] * w.out[1] < 0) {
      return fail(`${w.id} cannot follow ${what} that way without a slanted piece (it is joined to something it cannot slide on). Slide ${what} along its duct, or move ${w.id} (Tab: the whole line) and then ${what}`);
    }
  }
  return done();
}

function moveRaw(job, refs, d) {
  const [dx, dy, dz = 0] = d;
  if (refs.some((r) => r.kind === 'tee')) return fail('A tee stays where its ducts meet: move a duct on it (or Make It a Tap)');
  if (![dx, dy, dz].every((v) => Number.isFinite(v) && Math.abs(v) <= MAX_IN)) return fail('Too far: a move is at most 120,000 inches (10,000 ft)');
  const plan = [dx, dy];
  // (round 136) a box, a unit or a grille with a drop on a duct is moved first, its ducts staying square to it
  const socketed = new Set();
  if (dx || dy) {
    for (const ref of refs) {
      if (ref.vav) {
        const v = job.vavs.find((x) => x.tag === ref.vav);
        if (!v?.xy) continue;
        const on = [];
        for (const x of job.runs) {
          if (x.end.k === 'vav_in' && boxAtEnd(job, x) === v.tag) on.push({ id: x.id, which: 'end' });
          if (x.start.k === 'vav_out' && boxAtStart(job, x) === v.tag) on.push({ id: x.id, which: 'start' });
        }
        // a box on one straight tapped on its main: the tap slides along the main (round its corners too, the box and what is
        // past it with it) and the straight stretches for the rest, so the box goes where it was dragged and nothing slants
        const lone = on.find((o) => o.which === 'end' && runOf(job, o.id).pts.length === 2 && runOf(job, o.id).start.k === 'tap' && runOf(job, o.id).start.on);
        if (lone) {
          const r = runOf(job, lone.id);
          const want = add(v.xy, plan);
          const slid = slideTap(job, r, 'start', plan);
          if (slid.ok === false) return slid;
          const u = unit(sub(r.pts[1], r.pts[0]));
          // what is left of the drag, along the straight (round a corner the box has been carried some of the way)
          const left = sub(want, v.xy);
          const along = left[0] * u[0] + left[1] * u[1];
          if (Math.abs(along) > EPS) {
            const xy1 = v.xy;
            const res = slideSocket(job, on, mul(u, along), ref.vav);
            if (res.ok === false) return res;
            v.xy = add(xy1, mul(u, along));
          }
        } else {
          const xy0 = v.xy;
          if (on.length) { const res = slideSocket(job, on, plan, ref.vav); if (res.ok === false) return res; }
          v.xy = add(xy0, plan);   // (after: a duct slid sideways took the box with it once already)
        }
        socketed.add(`vav:${ref.vav}`);
      } else if (ref.equipment) {
        const e = job.equipment.find((x) => x.tag === ref.equipment);
        if (!e?.xy) continue;
        const on = [];
        for (const x of job.runs) {
          if (x.start.k === 'unit' && x.start.tag === e.tag) on.push({ id: x.id, which: 'start' });
          if (x.end.k === 'unit' && x.end.tag === e.tag) on.push({ id: x.id, which: 'end' });
        }
        e.xy = add(e.xy, plan);
        if (on.length) { const res = slideSocket(job, on, plan, ref.equipment); if (res.ok === false) return res; }
        socketed.add(`unit:${ref.equipment}`);
      } else if (ref.terminal && ref.part !== 'runout' && ref.part !== 'flex') {
        const t = job.terminals.find((x) => x.tag === ref.terminal);
        if (!t?.xy) continue;
        const on = [];
        for (const x of job.runs) for (const which of ['start', 'end']) { const e = x[which]; if (e.k === 'drop' && e.grille === t.tag && e.mount !== 'end') on.push({ id: x.id, which }); }
        if (on.length) { const res = slideSocket(job, on, plan, ref.terminal); if (res.ok === false) return res; }
      }
    }
  }
  const atts = attachments(job);
  const boxes = boxEnds(job);
  const moved = new Map();   // run id -> Set(vertex)
  const raised = new Map();  // run id -> Set(segment)
  const whole = new Set();
  const carriedTags = new Set();   // boxes a slid tap carried already
  const mark = (m, id, k) => { if (!m.has(id)) m.set(id, new Set()); m.get(id).add(k); };
  let did = false;
  for (const ref of refs) {
    if (ref.vav) {
      const v = job.vavs.find((x) => x.tag === ref.vav);
      if (!v) continue;
      const b = boxes.get(v.tag);
      const inlet = b?.inlet && runOf(job, b.inlet), outlet = b?.outlet && runOf(job, b.outlet);
      // (moved above, with its ducts kept square to it; here only its height)
      if (!dx && !dy) { /* a height only */ }
      if (dz) {
        v.z = (v.z ?? inlet?.segs[inlet.segs.length - 1].z ?? outlet?.segs[0].z ?? 0) + dz;
        v.fixedZ = true;
        if (inlet) mark(raised, inlet.id, inlet.segs.length - 1);
        if (outlet) mark(raised, outlet.id, 0);
      }
      did = true;
      continue;
    }
    if (ref.equipment) {
      // a unit moves, the ends of the ducts on it with it (round 7)
      const e = job.equipment.find((x) => x.tag === ref.equipment);
      if (!e?.xy) continue;
      // (moved above, with its ducts kept square to it)
      if (dz && e.z != null) e.z += dz;
      did = true;
      continue;
    }
    if (ref.terminal) {
      const t = job.terminals.find((x) => x.tag === ref.terminal);
      if (!t) continue;
      t.xy = add(t.xy, plan);
      // a grille on a collar takes its collar along the duct
      for (const c of job.collars) if (c.grille === t.tag) c.xy = add(c.xy, plan);
      did = true;
      continue;
    }
    const r = runOf(job, ref.run);
    if (!r) continue;
    const n = r.pts.length;
    if (ref.kind === 'line') { whole.add(r.id); r.segs.forEach((_, i) => dz && mark(raised, r.id, i)); continue; }
    if (ref.kind === 'accessory') {
      // it slides along its duct (the straight around it closes up behind it)
      const ac = r.acc?.[ref.acc];
      const att = ac && atts.find((a) => a.type === 'acc' && a.obj === ac);
      if (!att) continue;
      const u = unit(sub(r.pts[att.seg + 1], r.pts[att.seg]));
      const at = add(lerp(r.pts[att.seg], r.pts[att.seg + 1], att.t), mul(u, dx * u[0] + dy * u[1]));
      const c = closestOnRun(r, at);
      Object.assign(att, { seg: c.seg, t: c.t, p: c.at.slice(0, 2) });
      did = true;
      continue;
    }
    if (ref.kind === 'straight' || ref.kind === 'joint') { mark(moved, r.id, ref.seg); mark(moved, r.id, ref.seg + 1); if (dz) mark(raised, r.id, ref.seg); }
    else if (ref.kind === 'elbow') { mark(moved, r.id, ref.vtx); if (dz) { mark(raised, r.id, ref.vtx - 1); mark(raised, r.id, ref.vtx); } }
    else if (ref.kind === 'transition' || ref.kind === 'offset') {
      // along the duct only (it stays in line)
      const k = ref.vtx;
      // (round 8: a jog made in one piece slides along its line's way - both its turns, its slant kept)
      if (jogAt(r.pts, k)) {
        const u = unit(sub(r.pts[k], r.pts[k - 1]));
        const along = dx * u[0] + dy * u[1];
        r.pts[k] = add(r.pts[k], mul(u, along));
        r.pts[k + 1] = add(r.pts[k + 1], mul(u, along));
        if (dz) mark(raised, r.id, k);
        did = true;
        continue;
      }
      const u = unit(sub(r.pts[Math.min(n - 1, k + 1)], r.pts[Math.max(0, k - 1)]));
      const along = dx * u[0] + dy * u[1];
      r.pts[k] = add(r.pts[k], mul(u, along));
      if (dz) mark(raised, r.id, k);
      did = true;
      continue;
    } else if (ref.kind === 'collar') {
      // a tap slides its whole branch along the main, round its corners too (round 136)
      const res = slideTap(job, r, ref.which, plan);
      if (res.ok === false) return res;
      for (const tag of res.carriedBoxes || []) carriedTags.add(tag);
      if (dz) r.segs.forEach((_, i) => mark(raised, r.id, i));
      did = true;
      continue;
    } else {
      // an end (cap, open end, riser, drop): its end point
      const k = ref.which === 'start' ? 0 : n - 1;
      mark(moved, r.id, k);
      if (dz) mark(raised, r.id, ref.which === 'start' ? 0 : r.segs.length - 1);
    }
  }
  // a box is one piece with its two ducts' ends: one end moved in plan takes the box and the other end with it
  if (dx || dy) {
    const ends = (id, k) => whole.has(id) || moved.get(id)?.has(k);
    for (const [, b] of boxes) {
      const inlet = b.inlet && runOf(job, b.inlet), outlet = b.outlet && runOf(job, b.outlet);
      if (!inlet || !outlet) continue;
      const kIn = inlet.pts.length - 1;
      if (ends(inlet.id, kIn) && !ends(outlet.id, 0)) mark(moved, outlet.id, 0);
      else if (ends(outlet.id, 0) && !ends(inlet.id, kIn)) mark(moved, inlet.id, kIn);
    }
  }
  // a diffuser moved with the branch it hangs on takes its runout's route along
  for (const ref of refs) {
    if (!ref.terminal) continue;
    const t = job.terminals.find((x) => x.tag === ref.terminal);
    if (t?.feed?.path && whole.has(t.feed.run)) t.feed.path = t.feed.path.map((p) => add(p, plan));
  }
  for (const id of whole) { const r = runOf(job, id); r.pts = r.pts.map((p) => add(p, plan)); did = true; }
  for (const [id, ks] of moved) {
    if (whole.has(id)) continue;
    const r = runOf(job, id);
    for (const k of ks) if (r.pts[k]) { r.pts[k] = add(r.pts[k], plan); did = true; }
  }
  if (dz) {
    for (const [id, ks] of raised) {
      const r = runOf(job, id);
      const base = (i) => r.segs[i].z ?? job.heights?.ceiling ?? 108;
      for (const i of ks) if (r.segs[i]) r.segs[i] = { ...r.segs[i], z: base(i) + dz };
      // the run's heights are set by hand now (the rest of it keeps the heights it had)
      r.segs = r.segs.map((s) => ({ ...s, z: s.z ?? base(0) }));
      r.fixedZ = true;
      delete r.zAuto;
      did = true;
    }
  }
  if (!did) return fail('Nothing picked that moves');
  // a branch moved whole (or slid by its tap) lands on its main again where it now is; the rest stays where it was
  // along what it hangs on
  const slid = new Set([...whole, ...refs.filter((r) => r.kind === 'collar').map((r) => r.run)]);
  reattach(job, atts.filter((a) => !(a.type === 'tap' && slid.has(a.run))));
  for (const a of atts) {
    if (a.type !== 'tap' || !slid.has(a.run) || slid.has(a.on)) continue;
    const c = runOf(job, a.run), on = runOf(job, a.on);
    const k = a.which === 'start' ? 0 : c.pts.length - 1;
    c.pts[k] = closestOnRun(on, c.pts[k]).at.slice();
  }
  boxesFollow(job, boxes, carriedTags);
  return done();
}

/**
 * Move one straight of a run sideways by v (plan inches, square to it: 0.30's drag). The ducts on each side stretch;
 * where a side's duct runs on in line with it (no elbow between: a joint, a transition) a square jog is made there
 * instead - two elbows and a short leg, the side's duct staying where it is. What hangs on the straight moves
 * with it; what hangs elsewhere stays where it is along its duct. -> { ok, before: 1 when a jog was put in before it
 * (the straight's own index is one more after), after: 1 likewise }.
 */
function shiftStraightRaw(job, ref, v) {
  const r = runOf(job, ref.run);
  if (!r || (ref.kind !== 'straight' && ref.kind !== 'joint')) return fail('Pick a straight to move');
  const i = ref.seg, n = r.pts.length;
  if (!(i >= 0 && i < n - 1)) return fail('That straight is not there');
  if (!(Number.isFinite(v[0]) && Number.isFinite(v[1])) || Math.hypot(v[0], v[1]) > MAX_IN) return fail('Too far: a move is at most 120,000 inches (10,000 ft)');
  if (Math.hypot(v[0], v[1]) < EPS) return done({ before: 0, after: 0 });
  const dirOf = (k) => unit(sub(r.pts[k + 1], r.pts[k]));
  const inLine = (k1, k2) => { const a = dirOf(k1), b = dirOf(k2); return Math.abs(a[0] * b[1] - a[1] * b[0]) < 1e-6 && a[0] * b[0] + a[1] * b[1] > 0; };
  const before = i > 0 && inLine(i - 1, i) ? 1 : 0;
  const after = i + 1 < n - 1 && inLine(i, i + 1) ? 1 : 0;
  const atts = attachments(job);
  const boxes = boxEnds(job);
  const P = r.pts, S = r.segs;
  const pts = [], segs = [];
  for (let k = 0; k < i; k++) { pts.push(P[k]); segs.push(S[k]); }
  if (before) { pts.push(P[i]); segs.push({ ...S[i], size: { ...S[i].size } }); }
  pts.push(add(P[i], v)); segs.push(S[i]);
  pts.push(add(P[i + 1], v));
  if (after) { segs.push({ ...S[i], size: { ...S[i].size } }); pts.push(P[i + 1]); }
  for (let k = i + 1; k < n - 1; k++) { segs.push(S[k]); pts.push(P[k + 1]); }
  r.pts = pts;
  r.segs = segs;
  // fittings by vertex: those after the straight are further along now
  shiftFit(r, (k) => (k < i ? k : k === i ? i : k === i + 1 ? i + 1 + before : k + before + after));
  // a branch tapped onto the straight that moved comes along whole (its own branches with it): it stays square to it
  const carried = atts.filter((a) => a.type === 'tap' && a.on === r.id && a.seg === i && a.run !== r.id).map((a) => a.run);
  // (round 136: and the branches tapped on those, all the way down - a branch on a branch was left behind, slanted)
  for (let q = 0; q < carried.length && q < 500; q++) for (const a of atts) if (a.type === 'tap' && a.on === carried[q] && a.run !== r.id && !carried.includes(a.run)) carried.push(a.run);
  const comes = new Set(carried);
  // what hangs on this run: on the straight it moves with it, elsewhere it stays put (its segment renumbered); what is
  // carried is not placed here (its main's ends were stretched for a moment: a branch on a branch landed past its end)
  reattach(job, atts.filter((a) => !(a.type === 'tap' && (a.run === r.id || comes.has(a.run)))), (on, seg, t) => {
    if (on !== r.id) return { on, seg, t };
    return { on, seg: seg < i ? seg : seg === i ? i + before : seg + before + after, t };
  });
  // a run starting or ending as a tap on another duct stays on it (the straight that moved may be its first or last)
  for (const which of ['start', 'end']) {
    const e = r[which];
    if (e.k !== 'tap' || !e.on) continue;
    const on = runOf(job, e.on);
    const k = which === 'start' ? 0 : r.pts.length - 1;
    if (on) r.pts[k] = closestOnRun(on, r.pts[k]).at.slice();
  }
  boxesFollow(job, boxes);
  if (carried.length) {
    const res = move(job, [...new Set(carried)].map((id) => ({ run: id, kind: 'line' })), [v[0], v[1], 0]);
    if (res.ok === false) return res;
  }
  return done({ before, after });
}

/** Turn an elbow to `deg` (its plan angle, 0-180): the duct after it swings round its vertex, with what hangs on it. */
export function setAngle(job, ref, deg) {
  const r = runOf(job, ref.run);
  if (!r || ref.kind !== 'elbow') return fail('Pick an elbow to set its angle');
  const k = ref.vtx;
  if (!(deg > 0 && deg < 180)) return fail('An elbow turns between 0° and 180°');
  const a = unit(sub(r.pts[k], r.pts[k - 1])), b = unit(sub(r.pts[k + 1], r.pts[k]));
  const now = Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]);
  const want = Math.sign(now || 1) * (deg * Math.PI) / 180;
  return swing(job, r, k, want - now);
}

/** Rotate the part of a run after vertex k (and the runs that hang on it, all the way down) about vertex k. */
function swing(job, r, k, ang) {
  const c = r.pts[k];
  const cs = Math.cos(ang), sn = Math.sin(ang);
  const rot = (p) => { const v = sub(p, c); return [c[0] + v[0] * cs - v[1] * sn, c[1] + v[0] * sn + v[1] * cs]; };
  return carryAfter(job, r, k, rot);
}

/** Change a straight's length: the duct after it (and what hangs on it) moves along. */
export function setLength(job, ref, L, { current }) {
  const r = runOf(job, ref.run);
  if (!r || ref.kind !== 'straight') return fail('Pick a straight to set its length');
  if (!(L > 0)) return fail('Type a length over 0 inches');
  if (L > MAX_IN) return fail('Too long: a straight is at most 120,000 inches (10,000 ft)');
  const i = ref.seg;
  const u = unit(sub(r.pts[i + 1], r.pts[i]));
  const delta = L - current;
  if (len(sub(r.pts[i + 1], r.pts[i])) + delta < 1) return fail('That leaves no duct between the fittings');
  return carryAfter(job, r, i + 1, (p) => add(p, mul(u, delta)), { from: i + 1 });
}

/**
 * Move the vertices of r from `from` (default k + 1) on with f, and every run hanging on those stretches (all the way
 * down) with them; what hangs on the stretch before `from` stays where it is along it.
 */
function carryAfterRaw(job, r, k, f, { from = k + 1 } = {}) {
  const atts = attachments(job);
  const boxes = boxEnds(job);
  // the runs that hang on the moving stretches (their whole tree comes along)
  const carried = new Set();
  const walk = (id, segFrom) => {
    for (const a of atts) {
      if (a.type !== 'tap' || a.on !== id || a.seg < segFrom || carried.has(a.run)) continue;
      carried.add(a.run);
      walk(a.run, 0);
    }
  };
  walk(r.id, from);
  // the box at the moving end - and at the end of every branch that comes along - and the run past it (round 136: a main
  // turned left the boxes of its branches where they were, the ducts running off them)
  const carriedBoxes = new Map();
  const considerBox = (run) => {
    if (!run || run.end.k !== 'vav_in' || !run.end.tag) return;
    const v = job.vavs.find((x) => x.tag === run.end.tag);
    if (!v || carriedBoxes.has(v.tag)) return;
    carriedBoxes.set(v.tag, v);
    for (const o of job.runs) if (o !== r && o.start.k === 'vav_out' && o.start.tag === v.tag && !carried.has(o.id)) { carried.add(o.id); walk(o.id, 0); }
  };
  for (let again = 0, n0 = -1; again < 50 && n0 !== carried.size + carriedBoxes.size; again++) {
    n0 = carried.size + carriedBoxes.size;
    considerBox(r);
    for (const id of [...carried]) considerBox(runOf(job, id));
  }
  for (let j = from; j < r.pts.length; j++) r.pts[j] = f(r.pts[j]);
  for (const id of carried) { const c = runOf(job, id); c.pts = c.pts.map(f); }
  for (const bx of carriedBoxes.values()) {
    if (!bx.xy) continue;
    const d0 = bx.dir || [1, 0];
    const p = f(bx.xy), q = f(add(bx.xy, d0));
    bx.xy = p;
    bx.dir = unit(sub(q, p));
  }
  // the diffusers fed and grilles collared from what moved go with it
  for (const t of job.terminals) {
    const on = t.feed?.run;
    const a = atts.find((x) => x.type === 'feed' && x.tag === t.tag);
    if (on && (carried.has(on) || (on === r.id && a && a.seg >= from))) { t.xy = f(t.xy); t.feed.tap = f(t.feed.tap); if (t.feed.path) t.feed.path = t.feed.path.map(f); }
  }
  for (const c of job.collars) {
    const a = atts.find((x) => x.type === 'collar' && x.grille === c.grille);
    if (carried.has(c.run) || (c.run === r.id && a && a.seg >= from)) { c.xy = f(c.xy); const t = job.terminals.find((x) => x.tag === c.grille); if (t) t.xy = f(t.xy); }
  }
  // the dampers / doors in what moved go with it
  for (const a of atts) {
    if (a.type !== 'acc' || !(carried.has(a.on) || (a.on === r.id && a.seg >= from))) continue;
    a.obj.xy = f(a.obj.xy);
  }
  // what hangs on the stretch before stays on it; what hangs on the moved part was moved with it
  reattach(job, atts.filter((a) => !(a.type === 'tap' && carried.has(a.run)) && !carried.has(a.on) && !(a.on === r.id && a.seg >= from && a.type !== 'tap')));
  boxesFollow(job, boxes, new Set(carriedBoxes.keys()));
  return done({ carriedBoxes: [...carriedBoxes.keys()] });
}

/** An elbow's type at its vertex: 'radius' or 'mitered' (square throat). */
export function setElbowType(job, ref, type) {
  const r = runOf(job, ref.run);
  if (!r || ref.kind !== 'elbow') return fail('Pick an elbow');
  r.fit = { ...(r.fit || {}), [ref.vtx]: { ...(r.fit?.[ref.vtx] || {}), elbow: type === 'mitered' ? 'mitered' : 'radius' } };
  return done();
}

/** An offset's slope (degrees off the duct) at its vertex. */
export function setOffsetAngle(job, ref, deg) {
  const r = runOf(job, ref.run);
  if (!r || (ref.kind !== 'offset' && ref.kind !== 'transition')) return fail('Pick an offset');
  if (!(deg >= 5 && deg <= 90)) return fail('An offset slopes between 5° and 90°');
  r.fit = { ...(r.fit || {}), [ref.vtx]: { ...(r.fit?.[ref.vtx] || {}), offsetDeg: deg } };
  return done();
}

/**
 * The JDuctCAM fitting a piece is made as (MODIFY > PROPERTIES > Type): type (a JDuctCAM type, or 'two_elbows' for a
 * round / oval offset made the old way) and its own values (params: { 'fit.x': value }). An elbow also turns radius or
 * mitered in the 3D as the fitting is (base); the classic radius / mitered elbow is just that.
 */
export function setFittingType(job, ref, type, { params = undefined, base = null } = {}) {
  if (!type || typeof type !== 'string') return fail('Pick a fitting');
  if (params !== undefined) {
    if (!params || typeof params !== 'object' || Array.isArray(params)) return fail('Its values are { "fit.key": value }');
    const bad = Object.keys(params).filter((k) => !allowedParam(type, k));
    if (bad.length) return fail(`${bad.join(', ')}: not one of its own values (${valueKeys(type)})`);
  }
  const pick = (old) => ({ type, params: params !== undefined ? { ...params } : old?.type === type ? { ...(old.params || {}) } : {} });
  if (ref.terminal) {
    const t = job.terminals.find((x) => x.tag === ref.terminal);
    if (!t?.feed) return fail('That diffuser has no runout');
    t.feed = { ...t.feed, jt: pick(t.feed.jt) };
    return done();
  }
  const r = runOf(job, ref.run);
  if (!r) return fail('That duct is not in the takeoff any more');
  // (round 8) a jog in plan: one piece (an offset transition) picked on one of its elbows, two elbows on its offset
  if (type === 'jog_one' || (type === 'two_elbows' && (ref.kind === 'transition' || ref.kind === 'offset') && jogAt(r.pts, ref.vtx))) {
    const k = type === 'jog_one' ? (ref.kind === 'elbow' ? jogStartOf(r.pts, ref.vtx) : null) : ref.vtx;
    return setJog(job, { run: r.id, vtx: k }, type === 'jog_one' ? 'one' : 'elbows');
  }
  if (ref.kind === 'elbow') {
    if (ref.vtx == null) return fail('A riser\'s turn is made as AlmostCAD draws it');
    const f = { ...(r.fit?.[ref.vtx] || {}) };
    if ((type === 'radius_elbow' || type === 'elbow_sq_throat_heel') && !params) { delete f.jElbow; f.elbow = type === 'radius_elbow' ? 'radius' : 'mitered'; } else { f.jElbow = pick(f.jElbow); if (base) f.elbow = base; }
    r.fit = { ...(r.fit || {}), [ref.vtx]: f };
    return done();
  }
  if (ref.kind === 'transition' || ref.kind === 'offset') {
    r.fit = { ...(r.fit || {}), [ref.vtx]: { ...(r.fit?.[ref.vtx] || {}), jTrans: pick(r.fit?.[ref.vtx]?.jTrans) } };
    return done();
  }
  if (ref.kind === 'cap' || ref.kind === 'collar') {
    const e = r[ref.which || 'start'];
    if (ref.kind === 'cap' && e.k !== 'cap') return fail('That end is not capped');
    if (ref.kind === 'collar' && e.k !== 'tap') return fail('That end is not tapped on a main');
    r[ref.which || 'start'] = { ...e, jt: pick(e.jt) };
    return done();
  }
  if (ref.kind === 'accessory') {
    const ac = r.acc?.[ref.acc];
    if (!ac) return fail('That accessory is not there any more');
    r.acc = r.acc.map((x, i) => (i === ref.acc ? { ...x, type, params: params !== undefined ? { ...params } : x.type === type ? { ...(x.params || {}) } : {} } : x));
    return done();
  }
  if (ref.kind === 'tee') {
    const e = r[ref.which === 'start' ? 'start' : 'end'];
    return setTeeType(job, ref, type, { params: params !== undefined ? params : e?.jt?.type === type ? (e.jt.params || {}) : {} });
  }
  return fail('Pick an elbow, a transition, an offset, a cap, a tap, a tee or an accessory');
}

/** One of the picked fitting's own values (its tile's starting value changed): key 'fit.x' or 'x'; null puts it back. */
export function setFittingValue(job, ref, key, value) {
  if (typeof key !== 'string' || !key) return fail('Say which of its values');
  if (key !== 'len' && value != null && value !== '' && typeof value !== 'number' && typeof value !== 'string') return fail('A value is a number or a word');
  if (typeof value === 'number' && !Number.isFinite(value)) return fail('A value is a number');
  // only the fitting's own values (its JDuctCAM tile's): never its type, its sizes, its count or its name
  const ownKey = (pk) => !pk || allowedParam(pk.type, key);
  const upd = (pk) => {
    if (!pk) return null;
    const params = { ...(pk.params || {}) };
    if (value == null || value === '') delete params[key]; else params[key] = value;
    return { ...pk, params };
  };
  if (ref.terminal) {
    const t = job.terminals.find((x) => x.tag === ref.terminal);
    if (!t?.feed?.jt) return fail('Pick its fitting first');
    if (!ownKey(t.feed.jt)) return fail(`${key} is not one of its own values (${valueKeys(t.feed.jt.type)})`);
    t.feed = { ...t.feed, jt: upd(t.feed.jt) };
    return done();
  }
  const r = runOf(job, ref.run);
  if (!r) return fail('That duct is not in the takeoff any more');
  if (ref.kind === 'elbow' || ref.kind === 'transition' || ref.kind === 'offset') {
    const slot = ref.kind === 'elbow' ? 'jElbow' : 'jTrans';
    const f = r.fit?.[ref.vtx];
    if (!f?.[slot]) return fail('Pick its fitting first');
    if (!ownKey(f[slot])) return fail(`${key} is not one of its own values (${valueKeys(f[slot].type)})`);
    r.fit = { ...r.fit, [ref.vtx]: { ...f, [slot]: upd(f[slot]) } };
    return done();
  }
  if (ref.kind === 'cap' || ref.kind === 'collar') {
    const e = r[ref.which || 'start'];
    if (!e?.jt) return fail('Pick its fitting first');
    if (!ownKey(e.jt)) return fail(`${key} is not one of its own values (${valueKeys(e.jt.type)})`);
    r[ref.which || 'start'] = { ...e, jt: upd(e.jt) };
    return done();
  }
  if (ref.kind === 'accessory') {
    const ac = r.acc?.[ref.acc];
    if (!ac) return fail('That accessory is not there any more');
    if (key === 'len') {
      if (!(value >= 2 && value <= 240)) return fail('An accessory is 2 to 240 inches (20 ft) long');
      r.acc = r.acc.map((x, i) => (i === ref.acc ? { ...x, len: value } : x));
      return done();
    }
    if (!ownKey(ac)) return fail(`${key} is not one of its own values (${valueKeys(ac.type)}, or its length "len")`);
    r.acc = r.acc.map((x, i) => (i === ref.acc ? upd(x) : x));
    return done();
  }
  if (ref.kind === 'tee') {
    const which = ref.which === 'start' ? 'start' : 'end';
    const e = r[which];
    if (!e?.jt) return fail('Pick its fitting first');
    if (!ownKey(e.jt)) return fail(`${key} is not one of its own values (${valueKeys(e.jt.type)})`);
    const nj = upd(e.jt);
    return setTeeType(job, ref, nj.type, { params: nj.params });
  }
  return fail('Nothing picked has a fitting of its own');
}

/**
 * Put an accessory (a damper, an access door, a splitter, a fire damper...) in a straight where `p` (plan) is: the
 * straight is cut around it. len: its length along the duct. -> { acc: its index in the run's list }.
 */
export function addAccessory(job, ref, p, type, len = null) {
  const r = runOf(job, ref.run);
  if (!r || (ref.kind !== 'straight' && ref.kind !== 'joint')) return fail('Pick a straight to put it in');
  if (!type) return fail('Pick what goes in the duct');
  // (no length: a volume damper goes in the joint of straight it falls in - the shop's standard)
  if (len != null && !(len >= 2 && len <= 240)) return fail('An accessory is 2 to 240 inches (20 ft) long');
  if (!Array.isArray(p) || !p.every(Number.isFinite)) return fail('Click on the straight where it goes');
  const c = closestOnRun(r, p);
  const q = lerp(r.pts[c.seg], r.pts[c.seg + 1], c.t);
  // (round 7) on a riser alone - the line only its plan spot - it goes where it was clicked on the riser: its middle's
  // height (the drawing's "ATC damper in the ductwork below the ceiling")
  const up = riserAloneOf(r) && Number.isFinite(p[2]) ? { z: Math.round(p[2] * 100) / 100 } : {};
  (r.acc ||= []).push({ xy: q, type, ...(len != null ? { len } : {}), ...up });
  return done({ acc: r.acc.length - 1 });
}

/** An accessory on a riser alone (round 7): where its middle is, inches above the floor (null: just over the foot). */
export function setAccessoryZ(job, ref, z) {
  const r = runOf(job, ref?.run);
  const ac = r?.acc?.[ref.acc];
  if (!ac) return fail('Pick the accessory');
  if (!riserAloneOf(r)) return fail(`${r.id} is a level duct: slide what is in it along it (Move)`);
  if (z == null) { delete ac.z; return done(); }
  if (!Number.isFinite(z) || z < -120 || z > 1200) return fail('Its middle is -10 ft to 100 ft above the floor');
  ac.z = z;
  return done();
}

/** A line that is a riser alone: the end the riser is ('start' | 'end'), else null. */
export const riserAloneOf = (r) => (r?.end?.k === 'riser' && r.end.alone ? 'end' : r?.start?.k === 'riser' && r.start.alone ? 'start' : null);

/**
 * Where a riser alone stands open (round 7: an exhaust fan's duct down from its roof curb, "OED termination approximately
 * 9" below the ceiling"): its foot's height above the floor, inches (null: just in the ceiling, as before).
 */
export function setRiserFoot(job, runId, bottom) {
  const r = runOf(job, runId);
  if (!r) return fail('Pick the riser');
  const top = riserAloneOf(r);
  if (!top) return fail(`${r.id} is no riser alone: make one of its ends a Riser Alone first`);
  const foot = top === 'start' ? 'end' : 'start';
  if (bottom == null) { delete r[foot].bottom; return done(); }
  if (!Number.isFinite(bottom) || bottom < -120 || bottom > 1200) return fail('The foot is -10 ft to 100 ft above the floor');
  r[foot] = { ...r[foot], bottom };
  return done();
}

/**
 * How many levels a riser climbs (round 7: a first floor's dryer duct "through second floor plenum, and up through the
 * roof"): 1 - to the level above (as before); 2 and more - up through the floor above, to that level's roof or floor.
 */
export function setRiserFloors(job, end, n) {
  const r = runOf(job, end?.run);
  if (!r) return fail('Pick the riser');
  const which = end.which === 'start' ? 'start' : 'end';
  const e = r[which];
  if (e.k !== 'riser') return fail(`${r.id}'s ${which} is no riser: make it a Riser or a Riser Alone first`);
  const v = Number(n);
  if (!Number.isInteger(v) || v < 1 || v > RISER_FLOORS_MAX) return fail(`A riser climbs 1 to ${RISER_FLOORS_MAX} levels`);
  if (v === 1) { const { floors: _f, ...rest } = e; r[which] = rest; } else r[which] = { ...e, floors: v };
  return done();
}

/**
 * How a riser up through the roof is finished on top (round 7): top - a ROOF_TOPS name (open, gooseneck, down45,
 * elbow90, cap, vent) or '' (it stops at the roof, as before); above - inches above the roof (kept, else 24"); screen -
 * a bird screen on its outlet (kept, else as the top takes one). A riser going up to a unit has its unit on top.
 */
export function setRiserTop(job, end, top, { above, screen } = {}) {
  const r = runOf(job, end?.run);
  if (!r) return fail('Pick the riser');
  const which = end.which === 'start' ? 'start' : 'end';
  const e = r[which];
  if (e.k !== 'riser') return fail(`${r.id}'s ${which} is no riser: make it a Riser or a Riser Alone first`);
  if (!top) { const { roof: _r, ...rest } = e; r[which] = rest; return done(); }
  const t = ROOF_TOPS[top];
  if (!t) return fail(`A riser's top is ${Object.values(ROOF_TOPS).map((x) => x.word.toLowerCase()).join(', ')}`);
  if (e.tag) return fail(`${r.id} goes up to ${e.tag}: the unit is its top (clear Goes Up To first)`);
  if (above != null && !(Number.isFinite(above) && above >= 0 && above <= 240)) return fail('Above the roof is 0 to 20 ft');
  const was = e.roof;
  const keepAbove = was && ROOF_TOPS[was.top]?.above ? was.above : ROOF_ABOVE;
  const screens = t.elbows.length > 0 || top === 'open';
  r[which] = { ...e, roof: { top, above: !t.above ? 0 : above ?? keepAbove, screen: !screens ? false : typeof screen === 'boolean' ? screen : was && (ROOF_TOPS[was.top]?.elbows.length || was.top === 'open') ? !!was.screen : t.screen } };
  return done();
}

/**
 * Set heights: the bottom (or top, or middle) of the picked pieces' duct at `value` inches above the floor. A straight
 * sets its stretch, an elbow its two legs, a transition the stretch after it, a whole line every stretch, a box its
 * casing (its ducts' ends go with it). The run keeps these heights from then on (`fixedZ`).
 */
export function setElevation(job, refs, value, { at = 'bottom', std = null } = {}) {
  if (refs.some((r) => r.kind === 'tee')) return fail('A tee is at the height of the ducts on it: set a duct\'s height');
  if (!Number.isFinite(value)) return fail('Type a height');
  const zOf = (d) => (at === 'top' ? value - d / 2 : at === 'middle' ? value : value + d / 2);
  let did = false;
  for (const ref of refs) {
    if (ref.vav) {
      const v = job.vavs.find((x) => x.tag === ref.vav);
      if (!v) continue;
      const casing = ref.casingH || 14;
      v.z = zOf(casing);
      v.fixedZ = true;
      for (const r of job.runs) {
        if (r.end.k === 'vav_in' && r.end.tag === v.tag) { r.segs[r.segs.length - 1] = { ...r.segs[r.segs.length - 1], z: v.z }; r.fixedZ = true; delete r.zAuto; }
        if (r.start.k === 'vav_out' && r.start.tag === v.tag) { r.segs[0] = { ...r.segs[0], z: v.z }; r.fixedZ = true; delete r.zAuto; }
      }
      did = true;
      continue;
    }
    const r = runOf(job, ref.run);
    if (!r) continue;
    let segs = [];
    if (ref.kind === 'line') segs = r.segs.map((_, i) => i);
    else if (ref.kind === 'straight' || ref.kind === 'joint') segs = [ref.seg];
    else if (ref.kind === 'elbow') segs = [ref.vtx - 1, ref.vtx];
    else if (ref.kind === 'transition' || ref.kind === 'offset') segs = [ref.vtx];
    else segs = [ref.which === 'end' ? r.segs.length - 1 : 0];
    const fallback = r.segs.find((s) => s.z != null)?.z ?? (job.heights?.ceiling ?? 108) + 12;
    // (round 8: a lined duct's bottom and top are its sheet metal's when its clear size grows - std given)
    r.segs = r.segs.map((s, i) => (segs.includes(i) ? { ...s, z: zOf(std ? segMetal(job, r, i, std).size.d : s.size.d) } : { ...s, z: s.z ?? fallback }));
    r.fixedZ = true;
    delete r.zAuto;
    did = true;
  }
  return did ? done() : fail('Nothing picked has a height');
}

/** Hand back a run's heights to the solver (TAKEOFF's "Let JDcad Set Its Heights"). */
/**
 * A piece's wall (round 7: a label's "DW" double wall, "LINED"): set on straights ({ run, seg }) or whole lines ({ run }
 * - every piece of it). wall: 'double' | 'lined' | '' / null (single wall). -> { ok }
 */
export function setWall(job, refs, wall) {
  const w = wall || null;
  if (w && !WALLS[w]) return fail('Single wall, lined or double wall');
  let any = false;
  for (const ref of refs) {
    const r = job.runs.find((x) => x.id === ref?.run);
    if (!r) continue;
    const ks = Number.isInteger(ref.seg) ? [ref.seg] : r.segs.map((_, k) => k);
    for (const k of ks) {
      const s = r.segs[k];
      if (!s) continue;
      if (w) s.wall = w; else delete s.wall;
      // (a liner of its own goes with its lining)
      if (w !== 'lined') delete s.liner;
      any = true;
    }
  }
  return any ? done() : fail('Pick a duct line or a straight');
}

/**
 * (round 8) A lined duct's liner, inches (null: the job's - its spec, else the shop's standard): for one straight (seg)
 * or the whole line; only its lined pieces take it.
 */
export function setLiner(job, refs, t) {
  if (t != null && !(Number.isFinite(t) && t > 0 && t <= 4)) return fail('A liner from 1/2" to 4" thick');
  let any = false, lined = false;
  for (const ref of refs) {
    const r = job.runs.find((x) => x.id === ref?.run);
    if (!r) continue;
    const ks = Number.isInteger(ref.seg) ? [ref.seg] : r.segs.map((_, k) => k);
    for (const k of ks) {
      const s = r.segs[k];
      if (!s) continue;
      any = true;
      if (s.wall !== 'lined') continue;
      lined = true;
      if (t != null) s.liner = t; else delete s.liner;
    }
  }
  if (!any) return fail('Pick a duct line or a straight');
  return lined ? done() : fail('Make it lined first (its Wall row)');
}

/**
 * (round 8) Lines left out of the takeoff (out true) or put back: kept and shown faded, but not in the takeoff list, not
 * sent to AlmostCAM, and nothing only on them is a problem (a boiler's flue - "tagged as the system that it is and can be
 * removed / excluded as needed").
 */
export function setLeftOut(job, runIds, out) {
  let any = false;
  for (const id of runIds) {
    const r = job.runs.find((x) => x.id === id);
    if (!r) continue;
    if (out) r.leftOut = true; else delete r.leftOut;
    any = true;
  }
  return any ? done() : fail('Pick a duct line');
}

/** (round 8) The job's spec: its liner (inches; null: the shop's standard) and its drawings' sizes clear inside (null: the shop's). */
export function setSpec(job, { linerIn, clearInside, linerFace } = {}) {
  if (linerIn != null && !(Number.isFinite(linerIn) && linerIn > 0 && linerIn <= 4)) return fail('A liner from 1/2" to 4" thick');
  const sp = { ...(job.spec || {}) };
  if (linerIn !== undefined) { if (linerIn == null) delete sp.linerIn; else sp.linerIn = linerIn; }
  if (clearInside !== undefined) { if (clearInside == null) delete sp.clearInside; else sp.clearInside = !!clearInside; }
  // (0.104.0) the face of the liner the air runs over: Pressure Drop's roughness (faced is the default)
  if (linerFace !== undefined) { if (linerFace == null) delete sp.linerFace; else if (linerFace === 'faced' || linerFace === 'sprayed') sp.linerFace = linerFace; else return fail('A liner face: faced or sprayed'); }
  if (Object.keys(sp).length) job.spec = sp; else delete job.spec;
  return done();
}

export function releaseHeights(job, runIds) {
  for (const id of runIds) {
    const r = runOf(job, id);
    if (!r) continue;
    delete r.fixedZ;
    r.zAuto = true;
    // the box on its end goes with it (its line is one with the box)
    for (const v of job.vavs) {
      if ((r.end.k === 'vav_in' && boxAtEnd(job, r) === v.tag) || (r.start.k === 'vav_out' && boxAtStart(job, r) === v.tag)) { delete v.fixedZ; v.zAuto = true; }
    }
  }
  return done();
}

/** Split a straight at a plan point: a vertex there (a joint the shop can change the size or height at). */
export function splitAt(job, ref, p, { min = 6 } = {}) {
  const r = runOf(job, ref.run);
  if (!r || (ref.kind !== 'straight' && ref.kind !== 'joint')) return fail('Pick a straight to split');
  const i = ref.seg;
  const a = r.pts[i], b = r.pts[i + 1];
  const L = len(sub(b, a));
  const u = unit(sub(b, a));
  const s = Math.max(0, Math.min(L, (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1]));
  if (s < min || L - s < min) return fail(`Too close to the end of the straight to split there: the point is ${Math.round(s * 10) / 10}" (inches) from its start and ${Math.round((L - s) * 10) / 10}" from its end, and it needs ${min}" from each end (the straight is ${Math.round(L * 10) / 10}" long)`);
  const atts = attachments(job);
  const q = add(a, mul(u, s));
  r.pts.splice(i + 1, 0, q);
  r.segs.splice(i + 1, 0, { ...r.segs[i], size: { ...r.segs[i].size } });
  shiftFit(r, (k) => (k > i ? k + 1 : k));
  r.fit = { ...(r.fit || {}), [i + 1]: { ...(r.fit?.[i + 1] || {}), split: true } };
  const t0 = s / L;
  reattach(job, atts, (on, seg, t) => {
    if (on !== r.id) return { on, seg, t };
    if (seg < i) return { on, seg, t };
    if (seg > i) return { on, seg: seg + 1, t };
    return t <= t0 ? { on, seg: i, t: t / t0 } : { on, seg: i + 1, t: (t - t0) / (1 - t0) };
  });
  return done({ vtx: i + 1 });
}

/** Cut a run between two plan points (on it, in order): the duct between goes, two runs are left with open ends. */
function cut(job, r, pa, pb, { aExtra = 0, bExtra = 0, mark = false } = {}) {
  const atts = attachments(job);
  const boxes = boxEnds(job);
  const ca = closestOnRun(r, pa), cb = closestOnRun(r, pb);
  const posA = add(lerp(r.pts[ca.seg], r.pts[ca.seg + 1], ca.t), mul(unit(sub(r.pts[ca.seg + 1], r.pts[ca.seg])), aExtra));
  const posB = add(lerp(r.pts[cb.seg], r.pts[cb.seg + 1], cb.t), mul(unit(sub(r.pts[cb.seg + 1], r.pts[cb.seg])), -bExtra));
  // (a cut right at a vertex: the part there ends at that vertex - no straight of no length left on it; round 7: a line
  // split at the sheet's edge, then the part before the split deleted, left the rest starting with a duct 0" long)
  const dupA = ca.seg > 0 && len(sub(posA, r.pts[ca.seg])) < 0.01;
  const dupB = cb.seg + 1 < r.pts.length - 1 && len(sub(posB, r.pts[cb.seg + 1])) < 0.01;
  // (mark: the ends a delete leaves are said so while it runs - a piece left between two it deleted goes with them)
  const cutEnd = () => (mark ? { k: 'open', cutHere: true } : { k: 'open' });
  const A = dupA
    ? { ...r, pts: r.pts.slice(0, ca.seg + 1), segs: r.segs.slice(0, ca.seg).map((s) => ({ ...s })), end: cutEnd() }
    : { ...r, pts: [...r.pts.slice(0, ca.seg + 1), posA], segs: r.segs.slice(0, ca.seg + 1).map((s) => ({ ...s })), end: cutEnd() };
  const lenOf = (x) => { let L = 0; for (let k = 1; k < x.pts.length; k++) L += len(sub(x.pts[k], x.pts[k - 1])); return L; };
  // (the far part keeps the line's name when nothing is left before the cut: SA-1's first part deleted, the rest is SA-1)
  const nearKept = A.pts.length >= 2 && lenOf(A) >= 1;
  const bId = nearKept ? partId(job, r.id) : r.id;
  const B = dupB
    ? { ...r, id: bId, pts: r.pts.slice(cb.seg + 1), segs: r.segs.slice(cb.seg + 1).map((s) => ({ ...s })), start: cutEnd() }
    : { ...r, id: bId, pts: [posB, ...r.pts.slice(cb.seg + 1)], segs: r.segs.slice(cb.seg).map((s) => ({ ...s })), start: cutEnd() };
  // fittings keyed by vertex: A keeps its own, B's are shifted to its own numbering (a vertex that became an end has none)
  shiftFit(A, (k) => (dupA ? (k < ca.seg ? k : null) : k <= ca.seg ? k : null));
  B.fit = r.fit ? { ...r.fit } : undefined;
  shiftFit(B, (k) => (dupB ? (k > cb.seg + 1 ? k - cb.seg - 1 : null) : k > cb.seg ? k - cb.seg : null));
  const keepA = A.pts.length >= 2 && lenOf(A) >= 1, keepB = B.pts.length >= 2 && lenOf(B) >= 1;
  const i = job.runs.indexOf(r);
  const repl = [];
  if (keepA) repl.push(A);
  if (keepB) repl.push(B);
  job.runs.splice(i, 1, ...repl);
  const res = done();
  if (keepB && B.id !== r.id) { res.made.push(B.id); orderAfter(job, B.id, r.id); }
  // (the far part kept under the line's own name takes its place in the order)
  if (!keepA && !(keepB && B.id === r.id)) { res.gone.push(r.id); orderDrop(job, 'run', r.id); }
  // what hung on the duct that went comes off; the rest stays on A or B
  const sa = ca.seg + ca.t, sb = cb.seg + cb.t;
  reattach(job, atts, (on, seg, t) => {
    if (on !== r.id) return { on, seg, t };
    const pos = seg + t;
    if (pos <= sa + EPS) {
      if (!keepA) return null;
      if (seg < ca.seg) return { on: r.id, seg, t };
      if (dupA) return { on: r.id, seg: ca.seg - 1, t: 1 };
      return { on: r.id, seg: ca.seg, t: ca.t > EPS ? t / ca.t : 0 };
    }
    if (pos >= sb - EPS) {
      if (!keepB) return null;
      if (dupB) return seg > cb.seg ? { on: B.id, seg: seg - cb.seg - 1, t } : { on: B.id, seg: 0, t: 0 };
      if (seg > cb.seg) return { on: B.id, seg: seg - cb.seg, t };
      return { on: B.id, seg: 0, t: cb.t < 1 - EPS ? (t - cb.t) / (1 - cb.t) : 0 };
    }
    return null;
  });
  // a box past the cut stays on B's end
  if (keepB && r.end.k === 'vav_in') for (const [, b] of boxes) if (b.inlet === r.id) b.inlet = B.id;
  boxesFollow(job, boxes);
  return res;
}

/**
 * Delete pieces. A straight, an elbow, a transition or an offset: the duct goes and the run is left in two with open
 * ends (the fittings at the cut stay where they can); a cap, a tap or a riser / drop: that end is left open; a whole
 * line: the run (what hung on it comes off); a box, a diffuser or a grille: it goes (its runout and flex with it); a
 * runout: it goes with its flex (the diffuser is left unfed); a flex: only the flex goes - the runout (or the spin-in a
 * flex came straight off) stays with its end open (`feed.noFlex`) and the diffuser is left unfed. A joint is where two lengths meet: not a piece to delete.
 * pieces: Map(ref -> model piece) for the cut points (a straight's ends, an elbow's ends).
 */
/**
 * Picked pieces in the order deletePieces takes them: run by run (in the order each run was first picked), each run's
 * from its far end back, equal places as picked - a total order (0.112: the comparator answered 0 across runs, which
 * is no order at all, so pieces of two runs picked mixed together could be cut out of turn).
 */
export function pieceOrder(pieces) {
  const pos = (ref) => (ref.kind === 'straight' ? ref.seg + 0.5 : ref.vtx != null ? ref.vtx : ref.which === 'end' ? 1e9 : -1);
  const runAt = new Map();
  pieces.forEach((p) => { if (!runAt.has(p.run)) runAt.set(p.run, runAt.size); });
  return pieces.map((ref, i) => ({ ref, i, run: runAt.get(ref.run), at: pos(ref) }))
    .sort((a, b) => a.run - b.run || b.at - a.at || a.i - b.i)
    .map((x) => x.ref);
}

export function deletePieces(job, refs, pieceOf = () => null) {
  const tees = refs.filter((r) => r.kind === 'tee');
  if (tees.length) return tees.length !== refs.length ? fail('Delete a tee on its own') : tees.length > 1 ? fail('Delete one tee at a time') : removeTee(job, tees[0]);
  const res = done();
  // whole lines and items first, then the pieces of what is left, last vertex first (indices stay good)
  const lines = refs.filter((r) => r.kind === 'line');
  for (const ref of lines) {
    const r = runOf(job, ref.run);
    if (!r) continue;
    const atts = attachments(job);
    job.runs = job.runs.filter((x) => x !== r);
    orderDrop(job, 'run', r.id);
    reattach(job, atts, (on, seg, t) => (on === r.id ? null : { on, seg, t }));
    res.gone.push(r.id);
  }
  for (const ref of refs) {
    if (ref.vav) {
      job.vavs = job.vavs.filter((v) => v.tag !== ref.vav);
      orderDrop(job, 'vav', ref.vav);
      for (const r of job.runs) {
        if (r.end.k === 'vav_in' && r.end.tag === ref.vav) r.end = { k: 'open', note: `was ${ref.vav}'s inlet` };
        if (r.start.k === 'vav_out' && r.start.tag === ref.vav) r.start = { k: 'open', note: `was ${ref.vav}'s discharge` };
      }
      for (const t of job.terminals) if (t.vav === ref.vav) t.vav = null;
      continue;
    }
    if (ref.equipment) {
      // a unit: the ducts on it are left open, said where they were
      if (!job.equipment.some((e) => e.tag === ref.equipment)) continue;
      job.equipment = job.equipment.filter((e) => e.tag !== ref.equipment);
      orderDrop(job, 'equipment', ref.equipment);
      for (const r of job.runs) for (const w of ['start', 'end']) if (r[w].k === 'unit' && r[w].tag === ref.equipment) r[w] = { k: 'open', note: `was on ${ref.equipment}` };
      continue;
    }
    if (ref.terminal) {
      const t = job.terminals.find((x) => x.tag === ref.terminal);
      if (!t) continue;
      if (ref.part === 'flex') { if (t.feed) t.feed = { ...t.feed, noFlex: true }; continue; }
      if (ref.part === 'runout') { t.feed = null; continue; }
      job.terminals = job.terminals.filter((x) => x !== t);
      job.collars = job.collars.filter((c) => c.grille !== t.tag);
      orderDrop(job, 'terminal', t.tag);
      for (const r of job.runs) for (const w of ['start', 'end']) if (r[w].k === 'drop' && r[w].grille === t.tag) r[w] = { k: 'open', note: `was ${t.tag}'s drop` };
      continue;
    }
  }
  // accessories out of their straights (the straight closes up), the last of a run first
  const accRefs = refs.filter((r) => r.kind === 'accessory' && runOf(job, r.run)).sort((a, b) => b.acc - a.acc);
  for (const ref of accRefs) {
    const r = runOf(job, ref.run);
    if (!r.acc?.[ref.acc]) continue;
    r.acc.splice(ref.acc, 1);
    if (!r.acc.length) delete r.acc;
  }
  const pieces = refs.filter((r) => r.run && r.kind !== 'line' && r.kind !== 'accessory' && runOf(job, r.run));
  // per run, from the far end back (a cut renames the far part; the near part keeps the id)
  for (const ref of pieceOrder(pieces)) {
    const r = runOf(job, ref.run);
    if (!r) continue;
    if (ref.kind === 'joint') { if (!res.why) res.why = 'A joint is where two lengths of duct meet: it goes with the straight it is on'; continue; }
    if (['cap', 'collar', 'riser', 'drop', 'end'].includes(ref.kind)) {
      r[ref.which] = { k: 'open', note: ref.kind === 'collar' ? `was tapped on ${r[ref.which].on}` : '' };
      continue;
    }
    const p = pieceOf(ref);
    if (ref.kind === 'straight') {
      let a = p?.a || r.pts[ref.seg], b = p?.b || r.pts[ref.seg + 1];
      // (round 7) a line's whole last leg deleted - the straight from its last bend's elbow to its end - ends the line at
      // that bend: the elbow goes with it (a stub of duct with an elbow on it was left, turning the way the leg went);
      // the same for its whole first leg
      const n = r.pts.length, w = r.segs[ref.seg]?.size?.w || 12, near = Math.max(24, 2 * w);
      if (n > 2 && ref.seg === n - 2 && len(sub(b, r.pts[n - 1])) < 1 && len(sub(a, r.pts[n - 2])) < near) a = r.pts[n - 2];
      else if (n > 2 && ref.seg === 0 && len(sub(a, r.pts[0])) < 1 && len(sub(b, r.pts[1])) < near) b = r.pts[1];
      const out = cut(job, r, a, b, { mark: true });
      res.made.push(...out.made); res.gone.push(...out.gone);
    } else if (ref.kind === 'elbow') {
      const k = ref.vtx;
      // (a cut picked with it already took the elbow's vertex to an end: nothing left of it to cut)
      if (!(k > 0 && k < r.pts.length - 1)) continue;
      const a = p?.start || (p?.at && p.dirA ? sub(p.at, mul(p.dirA, p.half || 0)) : r.pts[k]);
      const b = p?.end || (p?.at && p.dirB ? add(p.at, mul(p.dirB, p.half || 0)) : r.pts[k]);
      // the two legs: cut just short of the vertex on each side
      const u = unit(sub(r.pts[k], r.pts[k - 1])), v = unit(sub(r.pts[k + 1], r.pts[k]));
      const da = Math.max(1, len(sub(r.pts[k], a))), db = Math.max(1, len(sub(b, r.pts[k])));
      const out = cut(job, r, sub(r.pts[k], mul(u, da)), add(r.pts[k], mul(v, db)), { mark: true });
      res.made.push(...out.made); res.gone.push(...out.gone);
    } else if (ref.kind === 'transition' || ref.kind === 'offset') {
      const a = p?.a || r.pts[ref.vtx], b = p?.b || r.pts[ref.vtx];
      const out = cut(job, r, a, b, { aExtra: 0, bExtra: 0, mark: true });
      res.made.push(...out.made); res.gone.push(...out.gone);
    }
  }
  // (round 8) what is left between two pieces deleted together - a transition or an offset between an elbow and the
  // straight after it, a stub of duct, 5 ft at most - goes with them: the whole leg was meant (a 43" transition was left
  // as a line of its own)
  for (const r of job.runs.slice()) {
    if (!r.start?.cutHere || !r.end?.cutHere) continue;
    let L = 0;
    for (let k = 1; k < r.pts.length; k++) L += len(sub(r.pts[k], r.pts[k - 1]));
    if (L > 60) continue;
    const atts = attachments(job);
    job.runs = job.runs.filter((x) => x !== r);
    orderDrop(job, 'run', r.id);
    reattach(job, atts, (on, seg, t) => (on === r.id ? null : { on, seg, t }));
    if (res.made.includes(r.id)) res.made = res.made.filter((m) => m !== r.id); else res.gone.push(r.id);
  }
  for (const r of job.runs) for (const w of ['start', 'end']) if (r[w]?.cutHere) delete r[w].cutHere;
  // a line cut in several deletes, every part of it before the cuts gone: the one part left takes the line's name back
  // (round 7: SA-1's first straight, elbow and the straight after them deleted - the rest was SA-1b, SA-1 gone)
  for (const id of new Set(pieces.map((p) => p.run))) {
    if (runOf(job, id)) continue;
    const parts = res.made.filter((m) => m.startsWith(`${id}b`) && runOf(job, m));
    if (parts.length !== 1) continue;
    const part = runOf(job, parts[0]), read = part.readAs;
    if (!renameRun(job, part.id, id)) continue;
    if (read) part.readAs = read; else delete part.readAs;
    res.made = res.made.filter((m) => m !== parts[0]);
    res.gone = res.gone.filter((g) => g !== id && g !== parts[0]);
  }
  return res;
}

/** Add points to an open end of a run (which: 'start' | 'end'): the end's fitting (a cap) moves out to the new end. */
export function extend(job, runId, which, pts) {
  const r = runOf(job, runId);
  if (!r) return fail('That duct is not in the takeoff any more');
  if (!EXTENDS.has(r[which].k)) return fail(`That end is connected (${ENDWORD[r[which].k] || r[which].k}): Extend draws from a capped or open end`);
  const list = pts.filter((p, i) => len(sub(p, i ? pts[i - 1] : which === 'start' ? r.pts[0] : r.pts[r.pts.length - 1])) > 1);
  if (!list.length) return fail('Click away from the end to draw duct');
  if (list.some((p) => Math.abs(p[0]) > MAX_IN || Math.abs(p[1]) > MAX_IN)) return fail('Too far out: a point is at most 120,000 inches (10,000 ft) from the origin');
  if (which === 'end') {
    const last = r.segs[r.segs.length - 1];
    for (const p of list) { r.pts.push(p.slice()); r.segs.push({ ...last, size: { ...last.size } }); }
  } else {
    const first = r.segs[0];
    for (const p of list) { r.pts.unshift(p.slice()); r.segs.unshift({ ...first, size: { ...first.size } }); }
    shiftFit(r, (k) => k + list.length);
  }
  return done();
}

/**
 * Where on its main a tap leaves: 'top', 'bottom', 'side' (null) or, on round duct, degrees round it (0 top, 90 the
 * left looking along the run, 180 bottom, 270 the right). -> { face, angle } for the end, or a failure.
 */
function faceSpec(where, round) {
  if (where == null || where === '' || where === 'side') return { face: null };
  if (where === 'top') return { face: 'top' };
  if (where === 'bottom') return { face: 'bottom' };
  const a = typeof where === 'string' && where.trim() !== '' ? Number(where) : where;
  if (!Number.isFinite(a)) return fail('A tap leaves the top, the bottom or the side of its duct (on round duct: degrees round it)');
  const deg = ((a % 360) + 360) % 360;
  if (deg === 0) return { face: 'top' };
  if (deg === 180) return { face: 'bottom' };
  if (!round) return fail('An angle round the duct is for round duct: a rectangular duct has a top, a bottom and its sides');
  const c = Math.cos((deg * Math.PI) / 180);
  if (Math.abs(c) < 0.3) return { face: null };         // within 17 degrees of a side: a side tap
  return { face: c > 0 ? 'top' : 'bottom', angle: deg };
}

/** A new branch tapped on a run at a plan point, drawn through pts; its size, its system from the main. */
export function addBranch(job, onId, at, pts, size, { face = null } = {}) {
  const on = runOf(job, onId);
  if (!on) return fail('Pick a duct to tap the branch on');
  if (!pts.length) return fail('Click where the branch goes');
  const c = closestOnRun(on, at);
  pts = pts.filter((p, i) => len(sub(p, i ? pts[i - 1] : c.at)) > 1);
  if (!pts.length) return fail('Click away from the duct to draw the branch');
  if (pts.some((p) => Math.abs(p[0]) > MAX_IN || Math.abs(p[1]) > MAX_IN)) return fail('Too far out: a point is at most 120,000 inches (10,000 ft) from the origin');
  const seg = on.segs[c.seg];
  const id = freeSeq(job, `${on.sys}-B`);
  const fs = faceSpec(face, seg.size.shape === 'round');
  if (fs.ok === false) return fs;
  const z = seg.z != null && !fs.face ? seg.z + (seg.size.d - size.d) / 2 : null;
  const r = { id, sys: on.sys, pts: [c.at.slice(), ...pts.map((p) => p.slice())], segs: pts.map(() => ({ size: { ...size }, z })), start: { k: 'tap', on: on.id, ...(fs.face ? { face: fs.face } : {}), ...(fs.angle != null ? { angle: fs.angle } : {}) }, end: { k: 'cap' }, style: on.style || null, note: '', zAuto: true };
  job.runs.push(r);
  orderAfter(job, id, on.id);
  return done({ made: [id] });
}

/** Copy whole lines by d (plan inches): new ids; a copied branch keeps its tap only when its main was copied too. */
export function copyLines(job, runIds, d, { allowSame = false } = {}) {
  if (!d.every((v) => Number.isFinite(v) && Math.abs(v) <= MAX_IN)) return fail('Too far: a copy is at most 120,000 inches (10,000 ft) away');
  // (a copy turned where it is is not on top of the line: allowSame)
  if (!allowSame && !d.some((v) => Math.abs(v) > 1e-6)) return fail('Say how far to copy it: a copy on top of the line is a second duct in the same place');
  const runs = runIds.map((id) => runOf(job, id)).filter(Boolean).map((r) => JSON.parse(JSON.stringify(r)));
  if (!runs.length) return fail('Pick whole duct lines to copy (Tab picks a whole line)');
  return pasteLines(job, runs, d);
}

/**
 * Put copies of these lines (run records, as Copy took them - the lines themselves may be gone or changed since) into
 * the job moved by d (plan inches, d[2] up): new ids `<id>-copy`; a tap or a tee keeps only the copies of its own
 * lines copied with it, else that end is left open; a box, a drop or a unit end is left open (a copy is not on them).
 */
export function pasteLines(job, runs, d) {
  if (!Array.isArray(runs) || !runs.length) return fail('Nothing to paste: copy duct lines first (Ctrl+C)');
  if (!d.every((v) => Number.isFinite(v) && Math.abs(v) <= MAX_IN)) return fail('Too far: a copy is at most 120,000 inches (10,000 ft) away');
  const plan = [d[0], d[1]];
  const ids = new Map();
  for (const src of runs) ids.set(src.id, freeId(job, `${src.id}-copy`));
  // (freeId looks at the job's runs only: two copies made at once must not take the same name)
  const taken = new Set();
  for (const [id, nid] of ids) {
    let n = nid, k = 2;
    while (taken.has(n)) n = `${nid}${k++}`;
    taken.add(n);
    ids.set(id, n);
  }
  const made = [];
  for (const src of runs) {
    const r = JSON.parse(JSON.stringify(src));
    const nid = ids.get(src.id);
    r.id = nid;
    r.pts = r.pts.map((p) => add(p, plan));
    if (r.acc) r.acc = r.acc.map((a) => (a.xy ? { ...a, xy: add(a.xy, plan) } : { ...a }));
    if (d[2]) { r.segs = r.segs.map((s) => ({ ...s, z: s.z != null ? s.z + d[2] : s.z })); if (r.fixedZ) r.fixedZ = true; }
    for (const w of ['start', 'end']) {
      const e = r[w];
      if (e.k === 'tap' && e.on) { if (ids.has(e.on)) e.on = ids.get(e.on); else r[w] = { k: 'open' }; }
      if (e.k === 'tee' && (e.with || []).length) {
        // a tee keeps the copies of the ducts it names that were copied too; none of them: an open end
        const kept = e.with.filter((id) => ids.has(id)).map((id) => ids.get(id));
        r[w] = kept.length ? { ...e, with: kept } : { k: 'open' };
      }
      if (e.k === 'vav_in' || e.k === 'vav_out' || e.k === 'drop' || e.k === 'riser' || e.k === 'unit') r[w] = { k: e.k === 'riser' ? 'riser' : 'open', ...(e.k === 'riser' ? { note: e.note } : {}) };
    }
    job.runs.push(r);
    orderAfter(job, nid, runOf(job, src.id) ? src.id : null);
    made.push(nid);
  }
  return done({ made });
}

/** A tapped end drawn to its main's centre line brought back to the main's side (along its own first straight). */
function backOff(job, r, which, onId) {
  const on = runOf(job, onId);
  if (!on || r.pts.length < 2) return;
  const i0 = which === 'start' ? 0 : r.pts.length - 1, i1 = which === 'start' ? 1 : r.pts.length - 2;
  const p = r.pts[i0], q = r.pts[i1];
  const c = closestOnRun(on, p);
  const half = (on.segs[c.seg]?.size?.w ?? 0) / 2;
  if (!(half > 0) || c.dist > half) return;
  const d = unit(sub(q, p));
  const along = unit(sub(on.pts[c.seg + 1], on.pts[c.seg]));
  // the main's side the branch leaves from: its normal toward the branch
  let n = [-along[1], along[0]];
  if (n[0] * d[0] + n[1] * d[1] < 0) n = [-n[0], -n[1]];
  const sin = n[0] * d[0] + n[1] * d[1];
  if (sin < 0.2) return;
  // from where the end is (s across the main's centre line) out to that side, plus a hair so the two do not touch
  const s = (p[0] - c.at[0]) * n[0] + (p[1] - c.at[1]) * n[1];
  const back = (half - s) / sin + 0.5;
  const L = len(sub(q, p));
  if (!(back > 0) || back > L * 0.8) return;
  r.pts[i0] = add(p, mul(d, back));
}

/**
 * Disconnect what is picked from what it is connected to - nothing is deleted, everything stays where it is:
 *   a duct line, or any piece of it: its two ends let go of their main, box, unit or drop (left open there);
 *   an end (a tap, a cap, a riser, a drop): that end;  a VAV box: the ducts on its inlet and its discharge;
 *   a unit: the ducts on it;  a diffuser or its flex: the flex comes off (the runout stays, open);
 *   a grille: its collar and its drops;  a runout: the runout and its flex come off the branch.
 * What lets go keeps its heights (set by hand from then on: AlmostCAD Sets Heights gives them back), so nothing moves.
 * A tee joins its ducts: it is deleted or made a tap, not disconnected. -> done({ why: what let go }) | fail
 */
export function disconnectPicked(job, refs) {
  if (!refs?.length) return fail('Pick what to disconnect first');
  if (refs.some((r) => r.kind === 'tee') && refs.length === 1) return fail('A tee joins its ducts: delete it, or make it a tap, to part them');
  const said = [];
  // ('held': kept for the disconnect alone - connected again, AlmostCAD sets its heights again)
  const hold = (r) => { if (!r.fixedZ && r.segs.every((s) => s.z != null)) r.fixedZ = 'held'; };
  const letGo = (r, which) => {
    const e = r[which];
    // (a riser or a drop with no grille is the duct's own turn up or down, not a connection; a tee joins its ducts)
    if (EXTENDS.has(e.k) || e.k === 'riser' || e.k === 'tee' || (e.k === 'drop' && !e.grille)) return false;
    // a branch let go of its main ends at the main's side, not inside it (as it is cut in the shop)
    if (e.k === 'tap') backOff(job, r, which, e.on);
    const x = disconnect(job, { run: r.id, which });
    // it stays where it is, its heights too (AlmostCAD would drop a line let go of its main under that main)
    if (x.ok) hold(r);
    if (x.ok) { said.push(`${r.id} from ${e.on || e.tag || e.grille || 'what it was on'}`); return true; }
    return false;
  };
  for (const ref of refs) {
    if (ref.vav) {
      for (const r of job.runs) {
        if (r.end.k === 'vav_in' && r.end.tag === ref.vav) { r.end = { k: 'open', note: `was ${ref.vav}'s inlet` }; hold(r); said.push(`${r.id} from ${ref.vav}`); }
        if (r.start.k === 'vav_out' && r.start.tag === ref.vav) { r.start = { k: 'open', note: `was ${ref.vav}'s discharge` }; hold(r); said.push(`${r.id} from ${ref.vav}`); }
      }
      continue;
    }
    if (ref.equipment) {
      for (const r of job.runs) for (const w of ['start', 'end']) if (r[w].k === 'unit' && r[w].tag === ref.equipment) letGo(r, w);
      continue;
    }
    if (ref.terminal) {
      const t = job.terminals.find((x) => x.tag === ref.terminal);
      if (!t) continue;
      if (ref.part === 'runout') { if (t.feed) { said.push(`${t.tag}'s runout from ${t.feed.run}`); t.feed = null; } continue; }
      if (t.feed && !t.feed.noFlex) { t.feed = { ...t.feed, noFlex: true }; said.push(`${t.tag}'s flex`); }
      if (job.collars.some((c) => c.grille === t.tag)) { job.collars = job.collars.filter((c) => c.grille !== t.tag); said.push(`${t.tag} from its duct`); }
      for (const r of job.runs) for (const w of ['start', 'end']) if (r[w].k === 'drop' && r[w].grille === t.tag) { r[w] = { k: 'open', note: `was ${t.tag}'s drop` }; said.push(`${r.id} from ${t.tag}`); }
      continue;
    }
    const r = runOf(job, ref.run);
    if (!r || ref.kind === 'tee') continue;
    if (['cap', 'collar', 'riser', 'drop', 'end'].includes(ref.kind) && ref.which) { letGo(r, ref.which); continue; }
    letGo(r, 'start');
    letGo(r, 'end');
  }
  if (!said.length) return fail(refs.length === 1 ? 'That is not connected to anything' : 'None of that is connected to anything');
  const list = [...new Set(said)];
  return done({ why: `Disconnected ${list.length > 3 ? `${list.slice(0, 3).join(', ')} and ${list.length - 3} more` : list.join(', ')}` });
}

/** Change a whole line's system (supply, return …). */
export function setSystem(job, runIds, sys) {
  for (const id of runIds) {
    const r = runOf(job, id);
    if (!r) continue;
    r.sys = sys;
    // the line's one System: picking an air system takes its own words off (job.js settleRunSystem)
    if (r.scope?.system) { const sc = { ...r.scope }; delete sc.system; if (Object.keys(sc).length) r.scope = sc; else delete r.scope; }
  }
  return done();
}

/**
 * Tidy runs whose heights JDcad sets (before it sets them again): points in a straight line with nothing changing
 * there (same size, no fitting set on it, not split by hand) are taken out, so drops made before do not pile up.
 * (Round 7) A run with its heights set too: a point in a straight line where nothing changes - the same size, height
 * and wall, no fitting, not split by hand - is a break left in the drawn line, and goes: a main kept one a foot from
 * its cap, its tee down could not sit across it (it went a foot off where the drawing has it) and its joints counted
 * from it.
 */
export function tidyAuto(job) {
  const atts = attachments(job);
  const maps = new Map();
  for (const r of job.runs) {
    const auto = !r.fixedZ && r.zAuto;
    const keep = [0];
    for (let k = 1; k < r.pts.length - 1; k++) {
      const a = unit(sub(r.pts[k], r.pts[keep[keep.length - 1]])), b = unit(sub(r.pts[k + 1], r.pts[k]));
      // (a line read off a sheet bends a hair at its breaks - a fifth of a degree: within 1/4" of the line through its
      // neighbours is straight)
      const P = r.pts[keep[keep.length - 1]], Q = r.pts[k + 1], PQ = sub(Q, P), PK = sub(r.pts[k], P);
      const off = Math.abs(PQ[0] * PK[1] - PQ[1] * PK[0]) / Math.max(EPS, len(PQ));
      const ahead = PQ[0] * PK[0] + PQ[1] * PK[1] > 0 && PK[0] * PK[0] + PK[1] * PK[1] < PQ[0] * PQ[0] + PQ[1] * PQ[1];
      const straight = a[0] * b[0] + a[1] * b[1] > 1 - 1e-6 || (!auto && ahead && off < 0.25);
      const s0 = r.segs[k - 1].size, s1 = r.segs[k].size;
      const same = s0.shape === s1.shape && Math.abs(s0.w - s1.w) < 0.01 && Math.abs(s0.d - s1.d) < 0.01;
      const level = auto || (r.segs[k - 1].z != null && r.segs[k].z != null && Math.abs(r.segs[k - 1].z - r.segs[k].z) < 0.01 && (r.segs[k - 1].wall || null) === (r.segs[k].wall || null));
      if (!(straight && same && level && !r.fit?.[k])) keep.push(k);
    }
    keep.push(r.pts.length - 1);
    if (keep.length === r.pts.length) continue;
    // old segment -> new segment and where along it
    const arc = [0];
    for (let k = 1; k < r.pts.length; k++) arc.push(arc[k - 1] + len(sub(r.pts[k], r.pts[k - 1])));
    const segMap = (seg, t) => {
      const s = arc[seg] + t * (arc[seg + 1] - arc[seg]);
      for (let j = 0; j < keep.length - 1; j++) {
        if (s <= arc[keep[j + 1]] + EPS) return { seg: j, t: (s - arc[keep[j]]) / Math.max(EPS, arc[keep[j + 1]] - arc[keep[j]]) };
      }
      return { seg: keep.length - 2, t: 1 };
    };
    maps.set(r.id, segMap);
    r.fit && shiftFit(r, (k) => { const j = keep.indexOf(k); return j >= 0 ? j : null; });
    r.pts = keep.map((k) => r.pts[k]);
    r.segs = keep.slice(0, -1).map((k) => r.segs[k]);
  }
  if (maps.size) reattach(job, atts, (on, seg, t) => (maps.has(on) ? { on, ...maps.get(on)(seg, t) } : { on, seg, t }));
  return done();
}

/** The bigger of two sizes by area (what a branch tapped on a run is, at most). */
export const biggerSize = (a, b) => (sizeArea(a) >= sizeArea(b) ? a : b);

// ───────────────────────────── connecting ─────────────────────────────
// A run's two ends are its connectors. A free end (a cap or an open end) drags onto a duct (a tap on it), onto another
// free end (the two lines become one, an elbow or a transition where they meet), onto a box's inlet or discharge, onto
// a diffuser (flex to it), a grille (a drop to it) or a unit. Fittings are added where the shop puts them: an elbow on a
// free end, a tap / tee / Y on a straight, a transition or an offset in a straight, a cap, a riser up or a drop down on
// an end; flex from a diffuser to a duct; anything picked turns about a point in plan (Rotate).

const endPt = (r, which) => (which === 'start' ? r.pts[0] : r.pts[r.pts.length - 1]);
/** Out of the run at that end (away from the duct). */
const outDir = (r, which) => (which === 'start' ? unit(sub(r.pts[0], r.pts[1])) : unit(sub(r.pts[r.pts.length - 1], r.pts[r.pts.length - 2])));
const sameSize = (a, b) => a && b && a.shape === b.shape && Math.abs(a.w - b.w) < 0.01 && Math.abs(a.d - b.d) < 0.01;
const BOX_ENDS = new Set(['vav_in', 'vav_out']);
const other = (w) => (w === 'start' ? 'end' : 'start');

const SYS_WORD = { SA: 'supply', RA: 'return', EA: 'exhaust', OA: 'outside air', TA: 'transfer' };
const sysWord = (s) => SYS_WORD[s] || s;
/** The runs that hang on run `id` (tapped on it, on what is tapped on it ... and past its box), all the way down. */
/**
 * Whether tapping r's `which` end onto `o` would close a loop on the spot: its other end is already on `o` (a tap on it, or
 * a tee with it). Longer rings through other ducts are the person's to draw.
 */
function wouldLoop(job, r, which, o) {
  const e2 = r[which === 'start' ? 'end' : 'start'];
  return (e2.k === 'tap' && e2.on === o.id) || (e2.k === 'tee' && (e2.with || []).includes(o.id));
}
function treeOf(job, id) {
  const out = new Set([id]);
  const todo = [id];
  while (todo.length) {
    const cur = runOf(job, todo.pop());
    if (!cur) continue;
    const next = job.runs.filter((x) => !out.has(x.id) && ([x.start, x.end].some((e) => e.k === 'tap' && e.on === cur.id)
      || (cur.end.k === 'vav_in' && x.start.k === 'vav_out' && x.start.tag === cur.end.tag)));
    for (const x of next) { out.add(x.id); todo.push(x.id); }
  }
  return out;
}
/** Room a tap needs from the main's ends and elbows: half the branch and 2". -> a refusal or null. */
function tapRoom(o, at, branchW) {
  const need = branchW / 2 + 2;
  for (let k = 0; k < o.pts.length; k++) {
    // (an end where the duct runs on - at existing duct, on to another sheet - is not the duct's end: round 7, a branch
    // tapped on a junction a foot from where it runs on to the next sheet was refused)
    const e = k === 0 ? o.start : k === o.pts.length - 1 ? o.end : null;
    if (e && e.k === 'open' && (e.existing || e.sheet)) continue;
    // (round 7) a point where the duct runs straight on at the same size is a joint, no fitting: a tap can be by it (a
    // bullhead's tap a foot from where two lines were joined was refused, "too close to the elbow")
    let what = k === 0 || k === o.pts.length - 1 ? 'end' : 'elbow';
    if (what === 'elbow') {
      const a = unit(sub(o.pts[k], o.pts[k - 1])), b = unit(sub(o.pts[k + 1], o.pts[k]));
      const s0 = o.segs[k - 1]?.size, s1 = o.segs[k]?.size;
      if (a[0] * b[0] + a[1] * b[1] > 0.9999) {
        if (s0 && s1 && sizeText(s0) === sizeText(s1)) continue;
        what = 'transition';
      }
    }
    const d = len(sub(o.pts[k], at));
    if (d < need) return fail(`Too close to ${o.id}'s ${what} to tap there: the point is ${Math.round(d * 10) / 10}" (inches) from it and a ${branchW}" branch needs ${Math.ceil(need)}" of straight (half its width and 2") each side`);
  }
  return null;
}

/** A new branch's size off a main: a round half its width (at least 6"); PROPERTIES changes it. */
export function branchSize(main) {
  const d = Math.max(6, Math.min(main.d, Math.round(main.w / 2 / 2) * 2));
  return { shape: 'round', w: d, d };
}

/** A run turned end for end (its fittings with it): the same duct, its start now its end. */
function reverseRun(r) {
  const n = r.pts.length;
  r.pts.reverse();
  r.segs.reverse();
  [r.start, r.end] = [r.end, r.start];
  shiftFit(r, (k) => n - 1 - k);
}

const ptsOf = (job) => new Map(job.runs.map((r) => [r.id, r.pts.map((p) => p.slice())]));
/**
 * What hangs on runs put back where it was in plan (a run turned round or joined into another keeps its points):
 * before: the runs' points before; rename: old id -> the run it became; changed: runs whose numbering changed.
 */
function reattachByPoint(job, atts, before, rename = new Map(), changed = new Set()) {
  reattach(job, atts, (on, seg, t) => {
    if (!rename.has(on) && !changed.has(on)) return { on, seg, t };
    const nid = rename.get(on) ?? on;
    const old = before.get(on), r = runOf(job, nid);
    if (!old || !r || !old[seg + 1]) return null;
    const c = closestOnRun(r, lerp(old[seg], old[seg + 1], t));
    return { on: nid, seg: c.seg, t: c.t };
  });
  // a branch tapped on a run that became another names that one now; a tee's partners too
  if (rename.size) {
    for (const x of job.runs) {
      for (const w of ['start', 'end']) {
        const e = x[w];
        if (e.on && rename.has(e.on)) x[w] = { ...e, on: rename.get(e.on) };
        if (Array.isArray(e.with) && e.with.some((id) => rename.has(id))) x[w] = { ...x[w], with: e.with.map((id) => rename.get(id) ?? id) };
      }
    }
  }
}

/** The heights of a run kept as they are (one stretch set by hand: every stretch has its height). */
function keepHeights(job, r) {
  const fallback = r.segs.find((s) => s.z != null)?.z ?? (job.heights?.ceiling ?? 108) + 12;
  r.segs = r.segs.map((s) => ({ ...s, z: s.z ?? fallback }));
  r.fixedZ = true;
  delete r.zAuto;
}

/**
 * Connect a run's end to something (a connector dragged, or Connect Into):
 *   end: { run, which: 'start' | 'end' }
 *   to:  { run, point: [x, y] }   onto that duct's side: a tap (the end runs on along its own line onto it when it can)
 *        { run, which }           onto that run's end: the two lines become one
 *        { vav, side: 'in' | 'out' }  a box's inlet or discharge
 *        { terminal }             a diffuser: flex to it from this end; a grille: a drop to it
 *        { equipment }            a unit
 * The end's old connection lets go first. -> { ok, at? (where it landed) }
 */
export function connect(job, end, to) {
  const r = runOf(job, end?.run);
  if (!r) return fail('Pick the duct end to connect');
  const which = end.which === 'start' ? 'start' : 'end';
  if (!to || typeof to !== 'object' || !(to.terminal || to.vav || to.equipment || to.run)) return fail('Say what it connects to: a duct ({ run, point } or { run, which }), a box ({ vav, side }), an air device ({ terminal }) or a unit ({ equipment })');
  if (to.terminal) return connectTerminal(job, r, which, to);
  if (to.vav) {
    if (to.side !== undefined && to.side !== 'in' && to.side !== 'out' && to.side !== 'hot') return fail('side: "in" (the inlet - a dual duct terminal\'s cold deck), "hot" (its hot deck inlet) or "out" (the discharge)');
    if (r.sys !== 'SA') return fail(`${r.id} is ${sysWord(r.sys)}: a VAV box takes supply duct`);
    return connectBox(job, r, which, to);
  }
  if (to.equipment) {
    if (!job.equipment.some((e) => e.tag === to.equipment)) return fail(`${to.equipment} is not in the takeoff`);
    r[which] = { k: 'unit', tag: to.equipment };
    return done();
  }
  const o = runOf(job, to.run);
  if (!o) return fail('That duct is not in the takeoff any more');
  if (o === r) return fail('A duct cannot connect to itself');
  if (treeOf(job, r.id).has(o.id)) return fail(`${o.id} hangs on ${r.id}: a duct cannot connect onto its own branch`);
  if ((to.which === 'start' || to.which === 'end') && !EXTENDS.has(o[to.which].k)) return fail(`${o.id}'s ${to.which} is connected (${ENDWORD[o[to.which].k] || o[to.which].k}): disconnect it first`);
  if (to.which !== 'start' && to.which !== 'end' && !(Array.isArray(to.point) && to.point.slice(0, 2).every(Number.isFinite))) return fail('Say where on the duct it taps: to.point [x, y] in inches (or to.which, a duct end)');
  // two systems: the one connecting is read wrong (the engine called a return line exhaust where it
  // branches off a return main) - it takes the system of the line it connects to, with what hangs on it
  // (round 136) a duct whose other end is already on that duct's network, tapped on it by this end, is a loop: air has two
  // ways to go and the takeoff counts the loop twice
  if (to.which !== 'start' && to.which !== 'end' && wouldLoop(job, r, which, o)) return fail(`${r.id} is already joined to ${o.id} at its other end: tapping this end onto ${o.id} makes a loop. Cap it, or tap it on a different duct`);
  const why = o.sys !== r.sys ? adoptSystem(job, r, o) : null;
  const res = to.which === 'start' || to.which === 'end' ? join(job, r, which, o, to.which) : tapInto(job, r, which, o, to.point);
  if (res.ok && why) res.why = res.why ? `${why}. ${res.why}` : why;
  return res;
}

/** A line and what hangs on it take another line's system (connected to it). -> what changed, in words. */
function adoptSystem(job, r, o) {
  const ids = [...treeOf(job, r.id)];
  const was = r.sys;
  setSystem(job, ids, o.sys);
  // (a system of the shop's own words on the main is taken too)
  if (o.scope?.system) for (const id of ids) { const x = runOf(job, id); x.scope = { ...(x.scope || {}), system: o.scope.system }; }
  const more = ids.length - 1;
  return `${r.id}${more ? ` and the ${more} line${more === 1 ? '' : 's'} on it` : ''} ${more ? 'are' : 'is'} ${sysWord(o.sys)} now, as ${o.id} (${more ? 'they were' : 'it was'} ${sysWord(was)})`;
}

/** An end tapped onto a duct's side: along its own line onto it (trim / extend), else onto the nearest point. */
function tapInto(job, r, which, o, point) {
  const before = ptsOf(job), atts = attachments(job);
  const E = endPt(r, which), u = outDir(r, which);
  const P = closestOnRun(o, point);
  const w0 = (which === 'start' ? r.segs[0] : r.segs[r.segs.length - 1]).size.w;
  let land = null;
  for (let i = 0; i < o.pts.length - 1; i++) {
    const A = o.pts[i], v = sub(o.pts[i + 1], A);
    const den = u[0] * v[1] - u[1] * v[0];
    if (Math.abs(den) < 1e-6) continue;
    const w = sub(A, E);
    const s = (w[0] * v[1] - w[1] * v[0]) / den, t = (w[0] * u[1] - w[1] * u[0]) / den;
    if (t < -EPS || t > 1 + EPS || s < -36 || s > 600) continue;
    const q = add(E, mul(u, s));
    if (len(sub(q, P.at)) > Math.max(24, 2 * w0)) continue;
    if (!land || len(sub(q, P.at)) < len(sub(land, P.at))) land = q;
  }
  const at = land || P.at.slice();
  const room = tapRoom(o, at, w0);
  if (room) return room;
  const prev = which === 'start' ? r.pts[1] : r.pts[r.pts.length - 2];
  if (len(sub(at, prev)) < 1) return fail('That leaves no duct before the tap: connect it further along the main');
  if (which === 'start') r.pts[0] = at; else r.pts[r.pts.length - 1] = at;
  let w = which, turned = false;
  // the tap at the run's start (where JDcad draws its collar), when its other end is free to be its end
  if (w === 'end' && EXTENDS.has(r.start.k)) { reverseRun(r); w = 'start'; turned = true; }
  r[w] = { k: 'tap', on: o.id };
  // a line held only by a disconnect is connected again: AlmostCAD sets its heights again
  if (r.fixedZ === 'held') { delete r.fixedZ; r.zAuto = true; }
  if (r.fixedZ) {
    const c = closestOnRun(o, at), main = o.segs[c.seg];
    const i = w === 'start' ? 0 : r.segs.length - 1;
    if (main.z != null) r.segs[i] = { ...r.segs[i], z: main.z + (main.size.d - r.segs[i].size.d) / 2 };
  }
  reattachByPoint(job, atts.filter((a) => !(a.type === 'tap' && a.run === r.id)), before, new Map(), new Set([r.id]));
  return done({ at, turned });
}

/** Two runs' ends joined: one line (the first keeps its id), an elbow or a transition where they meet. */
function join(job, r, which, o, ow) {
  const before = ptsOf(job), atts = attachments(job);
  if (which === 'start') reverseRun(r);
  if (ow === 'end') reverseRun(o);
  const plan = joinPlan(r, o);
  if (plan.why) {
    if (ow === 'end') reverseRun(o);
    if (which === 'start') reverseRun(r);
    return fail(plan.why);
  }
  if (plan.corner) { r.pts[r.pts.length - 1] = plan.corner.slice(); o.pts[0] = plan.corner.slice(); }
  if (plan.jog) r.pts.push(...plan.jog.map((p) => p.slice()));
  if (plan.jog) {
    const bend = r.segs[r.segs.length - 1];
    for (let i = 0; i < plan.jog.length; i++) r.segs.push({ ...bend, size: { ...bend.size } });
  }
  const a = r.pts[r.pts.length - 1], b = o.pts[0];
  const gap = len(sub(b, a));
  const n = r.pts.length;
  const last = r.segs[r.segs.length - 1];
  r.pts = [...r.pts, ...(gap > 0.5 ? o.pts : o.pts.slice(1)).map((p) => p.slice())];
  r.segs = [...r.segs, ...(gap > 0.5 ? [{ ...last, size: { ...last.size } }] : []), ...o.segs.map((s) => ({ ...s, size: { ...s.size } }))];
  const off = gap > 0.5 ? n : n - 1;
  if (o.fit) for (const [k, v] of Object.entries(o.fit)) if (+k > 0) (r.fit ||= {})[+k + off] = v;
  if (o.acc?.length) r.acc = [...(r.acc || []), ...o.acc];
  r.end = o.end;
  // (a line held only by a disconnect, joined again, is AlmostCAD's to set again)
  const byHand = (x) => !!x.fixedZ && x.fixedZ !== 'held';
  if (byHand(r) || byHand(o)) keepHeights(job, r);
  else if (r.fixedZ === 'held' || o.fixedZ === 'held') { delete r.fixedZ; r.zAuto = true; }
  job.runs = job.runs.filter((x) => x !== o);
  orderDrop(job, 'run', o.id);
  // the right way round: a box's inlet at the end, its discharge at the start
  if (r.start.k === 'vav_in' || r.end.k === 'vav_out') reverseRun(r);
  reattachByPoint(job, atts.filter((a) => !(a.type === 'tap' && (a.run === r.id || a.run === o.id))), before, new Map([[o.id, r.id]]), new Set([r.id]));
  return done({ gone: [o.id] });
}

/**
 * How two ends meet when they are joined (both turned so r's end meets o's start): nothing to do ({}, they touch or
 * are in line side by side within a width), { corner } the point their lines cross (one elbow), { jog: [p, q] } two
 * elbows between ends that face each other side by side, or { why } when no honest fitting can join them (the shop
 * draws duct between them instead). Never a slanted duct.
 */
function joinPlan(r, o) {
  const a = r.pts[r.pts.length - 1];
  const b = o.pts[0];
  const gap = sub(b, a);
  if (len(gap) <= 0.5) return {};
  const ru = outDir(r, 'end');
  const ou = outDir(o, 'start');
  const dot = ru[0] * ou[0] + ru[1] * ou[1];
  const cross = (p, q) => p[0] * q[1] - p[1] * q[0];
  const ahead = ru[0] * gap[0] + ru[1] * gap[1];
  const side = cross(ru, gap);
  const w1 = r.segs[r.segs.length - 1].size.w;
  const w2 = o.segs[0].size.w;
  if (dot < -Math.cos((2 * Math.PI) / 180)) {
    // facing each other along one line: touching, or side by side (a jog of two elbows halfway between them)
    if (ahead <= 0) return { why: `${r.id} and ${o.id} face away from each other: draw duct between them (Duct)` };
    const w = Math.max(w1, w2);
    if (Math.abs(side) <= Math.max(0.25, w)) return {};
    if (ahead < 2 * w) return { why: `${r.id} and ${o.id} are ${Math.round(Math.abs(side))}" apart sideways with only ${Math.round(ahead)}" between their ends: not room for a jog (two elbows) - draw duct between them (Duct)` };
    const x = add(a, mul(ru, ahead / 2));
    return { jog: [x, add(x, mul([-ru[1], ru[0]], side))] };
  }
  const f = cross(ru, ou);
  if (Math.abs(f) < 1e-9) return { why: `${r.id} and ${o.id} do not line up: draw duct between them (Duct)` };
  const p = cross(gap, ou) / f;
  const m = cross(gap, ru) / f;
  if (p < -w1 / 2 || m < -w2 / 2) return { why: `${r.id} and ${o.id} do not meet ahead of their ends: draw duct between them (Duct)` };
  const turn = (Math.acos(Math.max(-1, Math.min(1, -dot))) * 180) / Math.PI;
  if (turn > 90 + 1e-6) return { why: `That needs an elbow of ${Math.round(turn)}° (90° at most): draw duct between them (Duct)` };
  const corner = add(a, mul(ru, p));
  const pa = r.pts[r.pts.length - 2];
  const pb = o.pts[1];
  return len(sub(corner, pa)) < 1 || len(sub(corner, pb)) < 1 ? { why: `${r.id} and ${o.id} meet too close to the fittings before their ends: draw duct between them (Duct)` } : { corner };
}

// Edits that are made on the fitting net (fittingNet.js): the job is read into a net, the edit is made and checked
// there, and the net is written back as the job. -> a refusal in words, or what was made and what is gone.
function viaNet(job, edit) {
  const net = netFromJob(job);
  const res = edit(net);
  if (!res.ok) return fail(res.error);
  const next = jobFromNet(res.net);
  const was = new Map(job.runs.map((r) => [r.id, r]));
  const order = (job.order || []).slice();
  for (const k of Object.keys(job)) delete job[k];
  Object.assign(job, next);
  job.order = order.filter((e) => e.kind !== 'run' || next.runs.some((r) => r.id === e.id));
  const made = next.runs.filter((r) => !was.has(r.id)).map((r) => r.id);
  for (const id of made) {
    // a part cut off a line (D4b) stands after the line it came from
    const from = id.replace(/[b-z]$/, '');
    orderAfter(job, id, was.has(from) ? from : null);
  }
  return done({ made, gone: [...was.keys()].filter((id) => !next.runs.some((r) => r.id === id)) });
}

// The connector of a run's end in the net: `D1:a` for a start, the last straight's `:b` for an end.
function netEndRef(net, end) {
  const d = Object.values(net.els).find((e) => e.kind === 'duct' && e.line === end.run);
  if (!d) return null;
  const ch = chainOf(net, d);
  return end.which === 'start' ? `${ch.ducts[0].id}:a` : `${ch.ducts[ch.ducts.length - 1].id}:b`;
}

/** A tap made a tee (Replace): its main is cut there, the part after it a line of its own. ref: { run, which } of the branch. */
export function tapToTee(job, ref) {
  const r = runOf(job, ref?.run);
  if (!r || r[ref.which]?.k !== 'tap') return fail('Pick a tap (a branch\'s collar on its main)');
  return viaNet(job, (net) => {
    const at = netEndRef(net, ref);
    const tap = at && linked(net, at);
    if (!tap || tap.el.kind !== 'tap') return { ok: false, error: 'That tap is not on its main' };
    return replaceFitting(net, { id: tap.el.id, to: 'tee' });
  });
}

// A tee taken out (the main closed up, the branch left open when it can).
export function removeTee(job, ref) {
  const r = runOf(job, ref?.run);
  if (!r || r[ref.which]?.k !== 'tee') return fail('Pick a tee');
  return viaNet(job, (net) => {
    const at = netEndRef(net, ref);
    const tee = at && linked(net, at);
    if (!tee || tee.el.kind !== 'tee') return { ok: false, error: `${r.id}'s tee has no other duct on it` };
    return deleteFitting(net, { id: tee.el.id });
  });
}

/** A tee made a tap: the ducts that carry straight on through it are one line again, the branch a tap on it. ref: { run, which } of a duct on the tee. */
export function teeToTap(job, ref) {
  const r = runOf(job, ref?.run);
  if (!r || r[ref.which]?.k !== 'tee') return fail('Pick a tee');
  return viaNet(job, (net) => {
    const at = netEndRef(net, ref);
    const tee = at && linked(net, at);
    if (!tee || tee.el.kind !== 'tee') return { ok: false, error: `${r.id}'s tee has no other duct on it` };
    return replaceFitting(net, { id: tee.el.id, to: 'tap' });
  });
}

/**
 * Where a box's inlet or discharge is in plan (its ducts' ends when it has them). side: 'in' | 'out' | 'hot' (round 7: a
 * dual duct terminal's hot deck inlet, beside its cold deck's - to the right of the air's way in, as the model draws it).
 */
export function boxPort(job, v, side) {
  const dir = unit(v.dir || [1, 0]);
  const { cold: inlet, hot } = boxInlets(job, v.tag);
  const outlet = job.runs.find((r) => r.start.k === 'vav_out' && boxAtStart(job, r) === v.tag);
  if (v.dual) {
    const right = mul([dir[1], -dir[0]], hotHand(v)), sp = deckSpacing(v);
    if (side === 'hot' && hot) return endPt(hot, 'end').slice();
    if (side === 'in' && inlet) return endPt(inlet, 'end').slice();
    if (side === 'hot' && inlet) return add(endPt(inlet, 'end'), mul(right, sp));
    if (side === 'in' && hot) return sub(endPt(hot, 'end'), mul(right, sp));
    if (side !== 'out') {
      const mid = outlet ? sub(endPt(outlet, 'start'), mul(dir, 48)) : sub(v.xy, mul(dir, 24));
      return add(mid, mul(right, side === 'hot' ? sp / 2 : -sp / 2));
    }
    const face = inlet && hot ? mul(add(endPt(inlet, 'end'), endPt(hot, 'end')), 0.5) : inlet ? add(endPt(inlet, 'end'), mul(right, sp / 2)) : hot ? sub(endPt(hot, 'end'), mul(right, sp / 2)) : null;
    return outlet ? endPt(outlet, 'start').slice() : face ? add(face, mul(dir, 48)) : add(v.xy, mul(dir, 24));
  }
  if (side === 'in') return inlet ? endPt(inlet, 'end').slice() : outlet ? sub(endPt(outlet, 'start'), mul(dir, 48)) : sub(v.xy, mul(dir, 24));
  return outlet ? endPt(outlet, 'start').slice() : inlet ? add(endPt(inlet, 'end'), mul(dir, 48)) : add(v.xy, mul(dir, 24));
}

/**
 * (round 7) May a line's end go across by mv (a few inches, square to a box it runs straight into): a free, open or capped
 * end, or a tap on a main that runs that way (the tap slides along it) - not one on a unit, a box, a grille or a riser.
 */
function slidesAcross(job, r, which, mv) {
  const e = r[which];
  if (e.k === 'open' || e.k === 'cap') return true;
  if (e.k !== 'tap') return false;
  const main = job.runs.find((x) => x.id === e.on);
  const c = main && closestOnRun(main, endPt(r, which));
  if (!c || c.dist > 1) return false;
  const a = main.pts[c.seg], b = main.pts[c.seg + 1];
  const u = sub(b, a), l = len(u), m = len(mv);
  return l > 1e-6 && m > 1e-6 && Math.abs(u[0] * mv[1] - u[1] * mv[0]) / (l * m) < Math.sin((5 * Math.PI) / 180) && c.t > 0 && c.t < 1;
}

/**
 * (round 7) Where a duct drawn to a box's face meets it, along the box's axis: as drawn - the box sits between its ducts'
 * ends as the sheet draws it; its default spot is a guess (a dual duct terminal drawn 2 ft long had its inlets pulled 4
 * ft from its outlet). No nearer the box's other face than a casing (collar and casing: 19", a dual duct terminal's
 * 25"), no further than 4 ft past the guess; a hot deck duct within a foot of its cold deck's (or the other way). The
 * end goes onto the port's line: a point.
 */
function keptAlong(job, v, r, side, E0, port, dir, ins) {
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1];
  const minLen = 4 + ((v.inlet || 10) >= 16 ? 18 : 15) + (v.dual ? 6 : 0);
  const onLine = (t) => [port[0] + dir[0] * t, port[1] + dir[1] * t];
  const t0 = dot(sub(E0, port), dir);   // the drawn end past the guess, the way the air goes
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  if (side === 'out') {
    // the box's inlet face: its decks' ends, else the guess's (4 ft before its outlet's)
    const decks = [ins.cold, ins.hot].filter((x) => x && x !== r).map((x) => endPt(x, 'end'));
    const tF = decks.length ? dot(sub(decks.reduce((p, q) => [p[0] + q[0] / decks.length, p[1] + q[1] / decks.length], [0, 0]), port), dir) : -48;
    return onLine(clamp(t0, tF + minLen, tF + 96));
  }
  const other = v.dual ? (side === 'hot' ? ins.cold : ins.hot) : null;
  if (other && other !== r) {
    const tO = dot(sub(endPt(other, 'end'), port), dir);
    return onLine(clamp(t0, tO - 12, tO + 12));
  }
  // its outlet: its discharge duct's start, else the guess's (4 ft after its inlet's)
  const outlet = job.runs.find((x) => x !== r && x.start.k === 'vav_out' && boxAtStart(job, x) === v.tag);
  const tO = outlet ? dot(sub(endPt(outlet, 'start'), port), dir) : 48;
  return onLine(clamp(t0, tO - 96, tO - minLen));
}

function connectBox(job, r, which, to) {
  const v = job.vavs.find((x) => x.tag === to.vav);
  if (!v?.xy) return fail(`${to.vav} is not in the takeoff`);
  // (round 7) a dual duct terminal's hot deck inlet: an inlet as its cold deck's is, beside it
  const side = to.side === 'out' ? 'out' : to.side === 'hot' ? 'hot' : 'in';
  const word = side === 'out' ? 'discharge' : side === 'hot' ? 'hot deck inlet' : v.dual ? 'cold deck inlet' : 'inlet';
  if (side === 'hot' && !v.dual) return fail(`${v.tag} is a single duct box: make it a dual duct terminal first (its Dual duct row)`);
  const want = side === 'out' ? 'start' : 'end';
  const ins = boxInlets(job, v.tag);
  const busy = side === 'out' ? job.runs.find((x) => x !== r && x.start.k === 'vav_out' && boxAtStart(job, x) === v.tag) : [side === 'hot' ? ins.hot : ins.cold].find((x) => x && x !== r);
  if (busy) return fail(`${v.tag}'s ${word} already has ${busy.id} on it: disconnect that first${side === 'in' && v.dual && !ins.hot ? ' (its hot deck inlet is free)' : side === 'in' && !v.dual ? ' (a dual duct terminal takes two inlets: its Dual duct row)' : ''}`);
  const before = ptsOf(job), atts = attachments(job);
  if (which !== want) {
    if (BOX_ENDS.has(r[want].k)) return fail(`${r.id}'s other end is on a box: it cannot turn round to reach this one`);
    reverseRun(r);
  }
  const dir = unit(v.dir || [1, 0]);
  // (round 7) a dual duct terminal's hot deck on the side its duct comes in on - the hand is the maker's option and the
  // drawing's ducts say which (a lab's boxes: the hot deck on the left facing north, on the right facing south): beside
  // the other deck's duct when it has one, else the box's middle
  if (v.dual && side !== 'out') {
    const other = side === 'hot' ? ins.cold : ins.hot;
    const E0 = endPt(r, want), ref = other ? endPt(other, 'end') : v.xy;
    const s = (E0[0] - ref[0]) * dir[1] - (E0[1] - ref[1]) * dir[0];   // + to the right of the air's way
    if (Math.abs(s) > 1) {
      if ((side === 'hot') === (s > 0)) delete v.hotSide; else v.hotSide = 'left';
    }
  }
  const port = boxPort(job, v, side);
  // straight into the box: a lead along the box's axis unless the duct already comes in on it
  const toward = side !== 'out' ? dir : mul(dir, -1);   // the way the duct runs into the port
  const endRec = side === 'out' ? { k: 'vav_out', tag: v.tag } : { k: 'vav_in', tag: v.tag, ...(side === 'hot' ? { deck: 'hot' } : {}) };
  const sizeInlet = (z) => { if (z.shape !== 'round') return; if (side === 'in' && !v.inlet) v.inlet = z.w; if (side === 'hot' && !v.inletHot) v.inletHot = z.w; };
  const lead = sub(port, mul(toward, 12));
  const size = (want === 'end' ? r.segs[r.segs.length - 1] : r.segs[0]);
  // (round 7) the duct already running along the box's axis, within half its width of it: its last straight runs into
  // the port, shortened or stretched - a duct read past the port (on the box's far side) came back to it in a zig-zag
  {
    const n = r.pts.length, E0 = endPt(r, want), A0 = want === 'end' ? r.pts[n - 2] : r.pts[1];
    const u0 = sub(E0, A0), L0 = len(u0);
    const along0 = L0 > 1e-6 ? (u0[0] * toward[0] + u0[1] * toward[1]) / L0 : 0;
    const relA = sub(A0, port);
    const sA = relA[0] * toward[0] + relA[1] * toward[1], offA = Math.abs(relA[0] * toward[1] - relA[1] * toward[0]);
    if (L0 > 1e-6 && along0 > Math.cos((5 * Math.PI) / 180) && sA < -1 && offA <= Math.max(1, size.size.w / 2)) {
      const at = keptAlong(job, v, r, side, E0, port, dir, ins);
      // (the kept end still after the duct's last bend: else the port, as before)
      const ok = (A0[0] - at[0]) * toward[0] + (A0[1] - at[1]) * toward[1] < -1;
      const E1 = ok ? at : port.slice();
      // (round 7) its last straight kept square to the box: the bend before it slides along the straight before that
      // when that one runs across the box's axis (a cold deck drawn to the box's face a half inch off its inlet was left
      // a degree out of square); points before it on the box's axis go across with it - back to that bend, or to the
      // line's far end when that is free to move (a hot deck drawn straight up to the box an inch and a half off its
      // inlet was left slanted all the way back to its tap)
      {
        // (the bend off the box's axis line by what the end's is: the end moved onto it, or drawn onto the port itself
        // from a bend clicked a little off)
        const shift = [E1[0] - A0[0], E1[1] - A0[1]];
        const across = shift[0] * toward[1] - shift[1] * toward[0];
        if (Math.abs(across) > 0.01) {
          const mv = [across * toward[1], -across * toward[0]];
          const at = (k) => (want === 'end' ? n - 1 - k : k);   // the k-th point back from the box's end
          const far = want === 'end' ? 'start' : 'end';
          const moves = [];
          let square = false, bend = null;
          for (let k = 1; k < n; k++) {
            moves.push(at(k));
            if (k === n - 1) { square = slidesAcross(job, r, far, mv); break; }
            const u = sub(r.pts[at(k)], r.pts[at(k + 1)]), l = len(u);
            const c = l > 1e-6 ? Math.abs((u[0] * toward[0] + u[1] * toward[1]) / l) : 1;
            if (c > Math.cos((5 * Math.PI) / 180)) continue;   // on the box's axis too: it goes across as well
            // the straight before turns off the axis: the bend slides along it (across it, or along an offset's slope -
            // a cold deck's 30-degree offset the tool's angle put a quarter inch low left its last leg out of square)
            const m = len(mv), s1 = ((u[0] / l) * mv[0] + (u[1] / l) * mv[1]) / m;
            square = Math.abs(s1) > 0.2;
            if (square) bend = [(u[0] / l) * (m / s1), (u[1] / l) * (m / s1)];
            break;
          }
          // (the points on the axis go across; the bend, the last of them when the loop stopped at one, along its straight)
          if (square) moves.forEach((i, q) => { const d = bend && q === moves.length - 1 ? bend : mv; r.pts[i] = [r.pts[i][0] + d[0], r.pts[i][1] + d[1]]; });
        }
      }
      if (want === 'end') r.pts[n - 1] = E1; else r.pts[0] = E1;
      r[want] = { ...endRec };
      sizeInlet(size.size);
      if (r.fixedZ && v.z != null) { const i = want === 'end' ? r.segs.length - 1 : 0; r.segs[i] = { ...r.segs[i], z: v.z }; }
      reattachByPoint(job, atts.filter((a) => !(a.type === 'tap' && a.run === r.id)), before, new Map(), new Set([r.id]));
      return done();
    }
  }
  const E = endPt(r, want);
  const rel = sub(E, port);
  const onAxis = Math.abs(rel[0] * toward[1] - rel[1] * toward[0]) < 1 && rel[0] * toward[0] + rel[1] * toward[1] < -1;
  if (onAxis || len(rel) < 1) {
    if (want === 'end') r.pts[r.pts.length - 1] = port; else r.pts[0] = port;
  } else {
    const add2 = [lead, port].filter((p, i, l) => len(sub(p, i ? l[i - 1] : E)) > 1);
    for (const p of add2) {
      if (want === 'end') { r.pts.push(p); r.segs.push({ ...size, size: { ...size.size } }); } else { r.pts.unshift(p); r.segs.unshift({ ...size, size: { ...size.size } }); shiftFit(r, (k) => k + 1); }
    }
  }
  r[want] = { ...endRec };
  sizeInlet(size.size);
  if (r.fixedZ && v.z != null) { const i = want === 'end' ? r.segs.length - 1 : 0; r.segs[i] = { ...r.segs[i], z: v.z }; }
  reattachByPoint(job, atts.filter((a) => !(a.type === 'tap' && a.run === r.id)), before, new Map(), new Set([r.id]));
  return done();
}

// air out of a space: a return, an exhaust or a transfer grille is the same grille (round 7: an exhaust fan's inlet grille
// is a "return" grille on the schedule)
const AIR_OUT = new Set(['RA', 'EA', 'TA']);
/**
 * An air device on a duct of another system: a grille of the air going out of a space (return, exhaust, transfer) takes
 * the duct's system - its words, or null when it was that already; a supply device and a return duct, or the other way,
 * do not connect: { why }.
 */
function deviceTakesSystem(t, r, what) {
  if (t.sys === r.sys) return null;
  if (t.kind === 'grille' && AIR_OUT.has(t.sys) && AIR_OUT.has(r.sys)) { const was = t.sys; t.sys = r.sys; return `${t.tag} is ${sysWord(r.sys)} now, as ${r.id} (it was ${sysWord(was)})`; }
  return { why: `${t.tag} is ${sysWord(t.sys)} and ${r.id} is ${sysWord(r.sys)}${what}` };
}

function connectTerminal(job, r, which, to) {
  const t = job.terminals.find((x) => x.tag === to.terminal);
  if (!t) return fail(`${to.terminal} is not in the takeoff`);
  if (to.flex) return flexTo(job, t.tag, { run: r.id, which });
  const took = deviceTakesSystem(t, r, ': they do not connect');
  if (took?.why) return fail(took.why);
  // the duct's end drops to it, hard duct, no flex - a grille, or a register or diffuser on the end of its duct (the drawing
  // puts it right on the duct's end); flex is TAKEOFF's Flex (over it: one more stretch to its
  // spot when it is not there)
  const before = ptsOf(job), atts = attachments(job);
  const E = endPt(r, which);
  // where the device is: where it is shown (to.at - a grille drawn under the duct its collar is on), else its own spot
  // (round 7: a return's end dragged onto the grille drawn under it went past it and back to the grille's tag, beside it)
  const P = Array.isArray(to.at) && Number.isFinite(to.at[0]) && Number.isFinite(to.at[1]) ? [to.at[0], to.at[1]] : t.xy.slice(0, 2);
  if (len(sub(E, P)) > 1) {
    const s = which === 'end' ? r.segs[r.segs.length - 1] : r.segs[0];
    const n = r.pts.length, A = which === 'end' ? r.pts[n - 2] : r.pts[1];
    const u = sub(E, A), L = len(u);
    // the device on the duct's own line (within its half width), ahead of its last bend: the straight runs to it - longer
    // or shorter, no turn back to it
    const along = L > 1e-6 ? ((P[0] - A[0]) * u[0] + (P[1] - A[1]) * u[1]) / L : -1;
    const off = L > 1e-6 ? Math.abs((P[0] - A[0]) * u[1] - (P[1] - A[1]) * u[0]) / L : Infinity;
    if (along > 1 && off <= Math.max(1, (s.size?.w ?? 0) / 2)) {
      const F = [A[0] + (u[0] / L) * along, A[1] + (u[1] / L) * along];
      if (which === 'end') r.pts[n - 1] = F; else r.pts[0] = F;
    } else if (which === 'end') { r.pts.push(P.slice()); r.segs.push({ ...s, size: { ...s.size } }); } else { r.pts.unshift(P.slice()); r.segs.unshift({ ...s, size: { ...s.size } }); shiftFit(r, (k) => k + 1); }
  }
  // (a device on a collar is in the ceiling under its duct: it stays there - round 7, a return grille whose type reads
  // as sidewall jumped up onto the duct's end when the duct's end was dropped to it)
  const inCeiling = (job.collars || []).some((c) => c.grille === t.tag);
  // (the device right under the duct's end: its neck on the drop)
  t.xy = endPt(r, which).slice(0, 2);
  unhook(job, t.tag);
  // (a sidewall grille or register - its type says so - sits on the duct's end: no turn down to it)
  r[which] = { k: 'drop', grille: t.tag, ...(job.types?.[t.type]?.mount === 'side' && !inCeiling ? { mount: 'end' } : {}) };
  reattachByPoint(job, atts, before, new Map(), new Set([r.id]));
  return done(took ? { why: took } : {});
}

/**
 * Where an air device a duct's end drops to sits (TAKEOFF's device properties): 'end' - on the duct's very end, its
 * face standing up (a sidewall grille or register); 'ceiling' - in the ceiling, the duct turning down to it.
 */
export function setDropMount(job, tag, mount) {
  const hits = job.runs.flatMap((r) => ['start', 'end'].filter((w) => r[w].k === 'drop' && r[w].grille === tag).map((w) => [r, w]));
  if (!hits.length) return fail(`No duct's end drops to ${tag}`);
  if (mount !== 'end' && mount !== 'ceiling') return fail('On the duct\'s end, or in the ceiling');
  for (const [r, w] of hits) { const e = { ...r[w] }; if (mount === 'end') e.mount = 'end'; else delete e.mount; r[w] = e; }
  return done();
}

/** The next free tag of an air device type: A-1, A-2 ... (the type's letter, else G for a grille of no type). */
export function nextDeviceTag(job, type) {
  const base = String(type || 'G').trim() || 'G';
  const used = new Set(job.terminals.map((t) => t.tag));
  let n = 1;
  for (const t of job.terminals) { const m = new RegExp(`^${base.replace(/[^A-Za-z0-9]/g, '\\$&')}-(\\d+)$`).exec(t.tag); if (m) n = Math.max(n, +m[1] + 1); }
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/**
 * A grille, register or diffuser put on a duct's open (or capped) end: a new air device of the schedule's `type` (a
 * letter of job.types; none = a grille of no type, its neck the duct's size), the end dropping to it - standing on the
 * duct's very end (`mount: 'end'`, a sidewall grille or register) or down in the ceiling under it. -> { ok, tag }
 */
export function addDeviceOnEnd(job, end, type = null, { mount = null } = {}) {
  const r = runOf(job, end?.run);
  if (!r) return fail('Pick the duct end');
  const which = end.which === 'start' ? 'start' : 'end';
  if (!EXTENDS.has(r[which].k)) return fail(`${r.id}'s ${which === 'start' ? 'start' : 'end'} is connected: disconnect it first`);
  const T = type ? job.types?.[type] : null;
  if (type && !T) return fail(`Type ${type} is not on the air device schedule`);
  const seg = r.segs[which === 'start' ? 0 : r.segs.length - 1];
  const sys = T?.service || r.sys;
  if (T && T.service !== r.sys) return fail(`${type} is ${sysWord(T.service)} and ${r.id} is ${sysWord(r.sys)}`);
  const tag = nextDeviceTag(job, type || 'G');
  const p = endPt(r, which).slice(0, 2);
  const side = mount ? mount === 'end' : T?.mount === 'side' || !T;
  job.terminals.push({
    tag, kind: sys === 'SA' && T?.kind !== 'grille' ? (T?.kind || 'diffuser') : 'grille', sys, type: type || '', cfm: null, xy: p,
    neck: T?.neck || (seg?.size ? { ...seg.size } : null), face: T?.face || null, vd: false, vav: null, feed: null, sheetCfm: null,
  });
  r[which] = { k: 'drop', grille: tag, ...(side ? { mount: 'end' } : {}) };
  return done({ tag, madeKeys: [`terminal:${tag}`] });
}

// ───────────────────────────── round 7: a unit, an air device placed by hand ─────────────────────────────

// (the unit kinds live with the job: the model stands a unit by its kind - round 7)
export { UNIT_KINDS, unitKind };

/** The next free tag of a kind of unit: FCU-1, FCU-2 ... */
export function nextUnitTag(job, kind) {
  const base = String(kind || 'UNIT').toUpperCase();
  const used = new Set(job.equipment.map((e) => e.tag));
  let n = 1;
  for (const e of job.equipment) { const m = new RegExp(`^${base}-(\\d+)$`).exec(e.tag); if (m) n = Math.max(n, +m[1] + 1); }
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/**
 * A unit put in by hand (round 7: a fan coil the engine did not read had nothing for its ducts to end on): tag (FCU-2),
 * type (its kind's letters: the tag's when none), xy where it is, size { l, w, h } (its kind's when none), dir its long
 * side's way in plan. -> { ok, tag }
 */
export function addUnit(job, { tag = '', type = '', xy, size = null, dir = [1, 0], cfm = null } = {}) {
  if (!Array.isArray(xy) || !xy.slice(0, 2).every(Number.isFinite) || Math.abs(xy[0]) > MAX_IN || Math.abs(xy[1]) > MAX_IN) return fail('Click where the unit is');
  const kind = unitKind(type || tag);
  const t = String(tag || '').trim().toUpperCase() || nextUnitTag(job, kind);
  if (!/^[A-Z0-9][A-Z0-9 ._/-]{0,23}$/.test(t)) return fail(`"${tag}" is not a unit's tag: FCU-2, RTU-1, EF-3`);
  if (job.equipment.some((e) => e.tag === t)) return fail(`${t} is in the takeoff already`);
  const sz = unitSize(size, kind);
  if (!sz) return fail('A unit\'s size is its length, width and height in inches (1" to 50 ft)');
  const d = unit([+dir[0] || 0, +dir[1] || 0]);
  // (no cfm typed: its schedule's, when its tag is on one)
  const cf = Number.isFinite(cfm) && cfm > 0 ? cfm : scheduleCfm(job, t);
  job.equipment.push({ tag: t, type: kind, cfm: cf, oa: null, serves: '', xy: [xy[0], xy[1]], z: null, size: sz, dir: d, byHand: true });
  orderAfter2(job, 'equipment', t);
  return done({ tag: t, madeKeys: [`equipment:${t}`] });
}

/** A unit's cfm on the takeoff's schedules (a rooftop unit's, a fan coil's, a fan's), null when its tag is on none. */
export function scheduleCfm(job, tag) {
  const row = scheduleRow(job, tag);
  return Number.isFinite(row?.cfm) && row.cfm > 0 ? row.cfm : null;
}

/**
 * The unit a riser goes up to (round 7: a riser drawn by hand to RTU-1 said only "up"): its tag (RTU-1, EF-3), or ''
 * for none. The takeoff then has that unit on the roof over its risers, with its schedule's cfm. -> { ok }
 */
export function setRiserTo(job, end, text) {
  const r = runOf(job, end?.run);
  if (!r) return fail('Pick the riser');
  const which = end.which === 'start' ? 'start' : 'end';
  if (r[which].k !== 'riser') return fail(`${r.id}'s ${which} is no riser`);
  const t = String(text || '').trim().toUpperCase();
  if (t && !/^[A-Z]{1,6}-?[A-Z0-9][A-Z0-9._/-]{0,16}$/.test(t)) return fail(`"${text}" is not a unit's tag: RTU-1, EF-3`);
  // (going up to a unit: the unit is its top - no top through the roof of its own)
  const { tag: _t, roof: _rf, ...rest } = r[which];
  r[which] = t ? { ...rest, tag: t, note: `Up to ${t}` } : { ...rest, ...(_rf ? { roof: _rf } : {}), note: 'up' };
  // the units over the risers worked out again (as on opening), a new one in the reading order (built at once), one
  // gone out of it
  return done({ madeKeys: unitsAgain(job) });
}

/**
 * A unit the takeoff put over its risers (derived) whose risers are all gone - deleted, capped, named another unit -
 * goes too, and out of the reading order (round 7: a rooftop unit stayed on the roof over nothing). Kept: one put in by
 * hand or read from the drawing. -> true when one went
 */
export function dropUnitsWithoutRisers(job) {
  const named = unitsNamed(job);
  // (one typed on over its risers goes with its risers too)
  const gone = job.equipment.filter((e) => (e.derived || e.overRisers) && !named.has(e.tag)).map((e) => e.tag);
  if (!gone.length) return false;
  job.equipment = job.equipment.filter((e) => !gone.includes(e.tag));
  job.order = (job.order || []).filter((o) => o.kind !== 'equipment' || !gone.includes(o.id));
  return true;
}

/** The units (tags) a riser or a rising branch of the takeoff goes up to. */
function unitsNamed(job) {
  const named = new Set();
  for (const r of job.runs) {
    for (const e of [r.start, r.end]) if (e.k === 'riser' && e.tag) named.add(String(e.tag).toUpperCase());
    for (const ac of r.acc || []) if (RISING.has(ac.type) && ac.to) named.add(ac.to);
  }
  return named;
}

/**
 * A disconnect deletes nothing: a unit the takeoff put over its risers, whose last riser let go, is kept where it
 * stands (a unit of its own now: Connect can put a duct on it again).
 */
function keepUnits(job) {
  const named = unitsNamed(job);
  for (const e of job.equipment) {
    if (!(e.derived || e.overRisers) || named.has(e.tag)) continue;
    delete e.derived; delete e.overRisers; delete e.xyFromRisers;
    e.kept = true;
  }
}

/** The units over the risers worked out again, a new one put in the reading order, one gone taken out. -> its new keys */
function unitsAgain(job) {
  const had = new Set(job.equipment.map((e) => e.tag));
  equipmentFromRisers(job);
  const tags = new Set(job.equipment.map((e) => e.tag));
  job.order = (job.order || []).filter((o) => o.kind !== 'equipment' || tags.has(o.id));
  for (const e of job.equipment) if (e.derived && !job.order.some((o) => o.kind === 'equipment' && o.id === e.tag)) orderAfter2(job, 'equipment', e.tag);
  return [...tags].filter((t) => !had.has(t)).map((t) => `equipment:${t}`);
}

/**
 * Put a rising branch straight (a tee up: a riser off the duct's top) in a straight where `p` is (round 7: a rooftop
 * unit's riser off a duct that carries on both ways). size: the riser { w across the duct, d along it }; to: the unit it
 * goes up to (RTU-1), or none. Its straight is the riser's depth and 6" each side. -> { acc, madeKeys }
 */
export function addRisingBranch(job, ref, p, { size, to = '', down = false } = {}) {
  const r = runOf(job, ref?.run);
  const word = down ? 'drop' : 'riser';
  if (!r || (ref.kind !== 'straight' && ref.kind !== 'joint')) return fail('Pick a straight to put it in');
  // (round 7) a round one - a 6Ø drop to a fume hood or a furnace off an exhaust's bottom: its collar in the duct
  const round = size?.shape === 'round';
  if (round && size.w >= 3 && size.w <= 48) size = { shape: 'round', w: size.w, d: size.w };
  if (!size || !(size.w >= 2 && size.w <= 144 && size.d >= 2 && size.d <= 144)) return fail(`Type the ${word}'s size: across the duct x along it, such as 12x24 - or round, such as 6Ø`);
  const t = String(to || '').trim();
  const tag = t ? unitTag(t) : null;
  if (t && !tag) return fail(`"${to}" is not a unit's tag: RTU-1, AHU-2`);
  const main = r.segs[Math.min(closestOnRun(r, p).seg, r.segs.length - 1)].size;
  if (main.shape !== 'rect') return fail(down ? 'A tee down drops off rectangular duct (on round duct: a tap)' : 'A tee up rises off rectangular duct (on round duct: a tap)');
  if (round ? size.w > main.w - 2 + 0.01 : size.w > main.w + 0.01) return fail(round ? `A ${size.w}Ø ${word} needs a duct at least ${size.w + 2}" wide (its collar and 1" each side): the duct is ${main.w}"` : `A ${size.w}" ${word} is wider than the ${main.w}" duct it ${down ? 'drops' : 'rises'} from: make the duct as wide first`);
  const res = addAccessory(job, ref, p, 'trunking_rising_branch', Math.min(240, Math.max(12, size.d + 12)));
  if (!res.ok) return res;
  const ac = r.acc[res.acc];
  ac.params = { ...(ac.params || {}), 'fit.branch_w': size.w, 'fit.branch_d': size.d, ...(round ? { 'fit.branch_dia': size.w } : {}) };
  if (tag) ac.to = tag;
  if (down) ac.down = true;
  return done({ acc: res.acc, madeKeys: unitsAgain(job) });
}

/**
 * A tee up made a tee down, or back (round 7: an air handler stands on the floor under its duct, its two outlets up
 * into the duct's bottom): its branch rises off the duct's top to the roof, or drops off its bottom to the unit under it.
 */
export function setRisingWay(job, ref, down) {
  const r = runOf(job, ref?.run);
  const ac = r?.acc?.[ref.acc];
  if (!ac || !RISING.has(ac.type)) return fail('Pick the tee up or tee down');
  r.acc = r.acc.map((x, i) => { if (i !== ref.acc) return x; const { down: _d, ...rest } = x; return down ? { ...rest, down: true } : rest; });
  return done({ madeKeys: unitsAgain(job) });
}

/** The unit a rising branch's riser goes up to (none: no unit). -> { madeKeys } */
export function setRisingTo(job, ref, text) {
  const r = runOf(job, ref?.run);
  const ac = r?.acc?.[ref.acc];
  if (!ac || !RISING.has(ac.type)) return fail('Pick the rising branch');
  const t = String(text || '').trim();
  const tag = t ? unitTag(t) : null;
  if (t && !tag) return fail(`"${text}" is not a unit's tag: RTU-1, EF-3`);
  r.acc = r.acc.map((x, i) => { if (i !== ref.acc) return x; const { to: _to, ...rest } = x; return tag ? { ...rest, to: tag } : rest; });
  return done({ madeKeys: unitsAgain(job) });
}

/** A rising branch's riser size: { w across the duct, d along it }. */
export function setRisingSize(job, ref, size) {
  const r = runOf(job, ref?.run);
  const ac = r?.acc?.[ref.acc];
  if (!ac || !RISING.has(ac.type)) return fail('Pick the rising branch');
  // (round 7) round too: a collar in the duct (a drop to a hood, a furnace)
  if (size?.shape === 'round' && size.w >= 3 && size.w <= 48) {
    const main = ac.xy ? r.segs[Math.min(closestOnRun(r, ac.xy).seg, r.segs.length - 1)]?.size : null;
    if (main && size.w > main.w - 2 + 0.01) return fail(`A ${size.w}Ø ${ac.down ? 'drop' : 'riser'} needs a duct at least ${size.w + 2}" wide: the duct is ${main.w}"`);
    r.acc = r.acc.map((x, i) => (i === ref.acc ? { ...x, params: { ...(x.params || {}), 'fit.branch_w': size.w, 'fit.branch_d': size.w, 'fit.branch_dia': size.w }, len: Math.max(x.len || 0, Math.min(240, size.w + 12)) } : x));
    return done();
  }
  if (!size || size.shape === 'round' || !(size.w >= 2 && size.w <= 144 && size.d >= 2 && size.d <= 144)) return fail('Type the riser\'s size: across the duct x along it, such as 12x24 - or round, such as 6Ø');
  r.acc = r.acc.map((x, i) => {
    if (i !== ref.acc) return x;
    const { 'fit.branch_dia': _d, ...params } = x.params || {};
    return { ...x, params: { ...params, 'fit.branch_w': size.w, 'fit.branch_d': size.d }, len: Math.max(x.len || 0, Math.min(240, size.d + 12)) };
  });
  return done();
}

/** A size { l, w, h } in inches (each 1" to 50 ft), its kind's when none was given; null when one is wrong. */
function unitSize(size, kind) {
  const base = UNIT_KINDS[kind]?.size || UNIT_KINDS.UNIT.size;
  const s = { ...base, ...(size || {}) };
  return ['l', 'w', 'h'].every((k) => Number.isFinite(s[k]) && s[k] >= 1 && s[k] <= 600) ? { l: s.l, w: s.w, h: s.h } : null;
}

/** A unit's own values changed: { type, size: { l, w, h }, cfm, dir }. */
export function setUnit(job, tag, { type, size, cfm, dir } = {}) {
  const e = job.equipment.find((x) => x.tag === tag);
  if (!e) return fail(`${tag} is not in the takeoff`);
  let s = null;
  if (size != null) { s = unitSize({ ...(e.size || {}), ...size }, unitKind(type ?? e.type)); if (!s) return fail('A unit\'s size is its length, width and height in inches (1" to 50 ft)'); }
  if (type != null) e.type = unitKind(type);
  if (s) e.size = s;
  if (cfm !== undefined) e.cfm = Number.isFinite(cfm) && cfm > 0 ? cfm : null;
  if (dir != null) { const d = unit([+dir[0] || 0, +dir[1] || 0]); e.dir = d; }
  // (round 7) a unit keeps what is typed on it: one the takeoff put over its risers was made again from the schedule at
  // every change, and an air handler on a schedule the reading did not get lost its CFM and size as they were typed
  if (e.derived) { delete e.derived; e.overRisers = true; }
  e.kept = true;
  return done();
}

/** A line's or a device's name typed in PROPERTIES: SA-1, R-3 (letters, numbers, dashes; capitals). '' when not one. */
const nameOf = (t) => {
  const s = String(t ?? '').trim().toUpperCase();
  return s && s.length <= 24 && /^[A-Z0-9][A-Z0-9 ._/-]*$/.test(s) ? s : '';
};

/**
 * A duct line renamed (round 7: a line cut in two kept SA-1b, then SA-1bb, and no name could be given back): every
 * connection to it, what hangs on it and the reading's order go with it; what the reading called it is kept.
 */
export function renameLine(job, from, to) {
  const r = runOf(job, from);
  if (!r) return fail('That duct is not in the takeoff any more');
  const name = nameOf(to);
  if (!name) return fail(`"${String(to ?? '').trim()}" is not a line's name: letters, numbers and dashes, such as SA-1`);
  if (name === r.id) return done();
  if (job.runs.some((x) => x.id === name)) return fail(`${name} is another line's name`);
  renameRun(job, r.id, name);
  return done({ made: [name], gone: [from] });
}

/**
 * (round 8, L13) Where a line turns and changes height at once (vertex vtx): a riser on the corner - two elbows, off the
 * run into the riser and out of it into the next leg - (on true), or the turn in plan and an offset after it (false);
 * null: the usual (a riser when the offset is as steep as it goes or has no room). geometry.js cornerRiserAt says when
 * it can be one.
 */
export function setCornerRiser(job, ref, on) {
  const r = runOf(job, ref?.run);
  const k = ref?.vtx;
  if (!r || !(Number.isInteger(k) && k > 0 && k < r.pts.length - 1)) return fail('Pick the corner (its elbow)');
  if (on != null && typeof on !== 'boolean') return fail('A riser on the corner, or an offset after the turn');
  const z0 = r.segs[k - 1]?.z, z1 = r.segs[k]?.z;
  if (on && !(Number.isFinite(z0) && Number.isFinite(z1) && Math.abs(z1 - z0) > 0.25)) return fail('The duct does not change height there: set the heights first (Bottom of each leg)');
  r.fit ||= {};
  const f = { ...(r.fit[k] || {}) };
  if (on == null) delete f.riser; else f.riser = on;
  if (Object.keys(f).length) r.fit[k] = f; else delete r.fit[k];
  if (!Object.keys(r.fit).length) delete r.fit;
  return done();
}

/**
 * (round 8, L12) A jog in plan (the line stepping off its way and back onto it over a slanted leg from vertex vtx) made one
 * piece - an offset transition - or two elbows and a straight: how 'one' | 'elbows', or null for the usual (the Takeoff
 * Standards' plan offset decides). One piece takes its elbows' own types away.
 */
export function setJog(job, ref, how) {
  const r = runOf(job, ref?.run);
  if (!r) return fail('Pick the jog');
  const k = ref.vtx;
  const jg = Number.isInteger(k) ? jogAt(r.pts, k) : null;
  if (!jg) return fail('Not a jog: the line does not step off its way and back onto it there');
  if (how != null && how !== 'one' && how !== 'elbows') return fail('One piece or two elbows');
  if (how === 'one') {
    if (r.segs[k - 1]?.size?.shape !== 'rect' || r.segs[k]?.size?.shape !== 'rect') return fail('Only a rectangular jog is made one piece (a round or flat oval one is two elbows)');
    if (jg.deg > JOG_MAX_DEG) return fail(`Its slant is ${Math.round(jg.deg)}° off the line: too steep for one piece (${JOG_MAX_DEG}° at most)`);
    const why = jogBlocked(job, r, k);
    if (why) return fail(`It cannot be one piece: ${why}`);
  }
  r.fit ||= {};
  for (const v of [k, k + 1]) {
    const f = { ...(r.fit[v] || {}) };
    if (v === k) { if (how) f.jog = how; else delete f.jog; }
    if (how === 'one') { delete f.jElbow; delete f.elbow; }
    if (Object.keys(f).length) r.fit[v] = f; else delete r.fit[v];
  }
  if (!Object.keys(r.fit).length) delete r.fit;
  return done();
}

/**
 * An elbow's, a transition's or an offset's own wall (round 7: a 45 of a single wall main took the double wall of the
 * riser duct it shares a vertex with): 'single', 'double', 'lined', or null - its ducts' again.
 */
export function setFitWall(job, ref, wall) {
  const r = runOf(job, ref?.run);
  if (!r) return fail('Pick the fitting');
  const k = ['elbow', 'offset', 'transition'].includes(ref.kind) ? ref.vtx : null;
  if (!(Number.isInteger(k) && k > 0 && k < r.pts.length - 1)) return fail('Pick an elbow, a transition or an offset');
  if (wall != null && wall !== 'single' && !WALLS[wall]) return fail('Single wall, lined or double wall');
  r.fit ||= {};
  const f = { ...(r.fit[k] || {}) };
  if (wall) f.wall = wall; else delete f.wall;
  if (Object.keys(f).length) r.fit[k] = f; else delete r.fit[k];
  if (!Object.keys(r.fit).length) delete r.fit;
  return done();
}

/**
 * A damper's (an accessory's) mark from the drawing, such as MD-4: the takeoff list counts it on a row of its own
 * ('' takes it off). Typed, it has been looked at: the reading's "check" on it goes.
 */
export function setAccessoryMark(job, ref, mark) {
  const ac = runOf(job, ref?.run)?.acc?.[ref.acc];
  if (!ac) return fail('Pick the damper');
  const m = String(mark ?? '').trim().toUpperCase();
  if (m.length > 16) return fail('A mark is short, such as MD-4');
  if (m) ac.mark = m; else delete ac.mark;
  delete ac.flag;
  return done();
}

/** Is an air device fed: a flex or runout to it, a collar of a duct, a drop to it. */
const isFed = (job, tag) => {
  const t = job.terminals.find((x) => x.tag === tag);
  return !!(t?.feed && !t.feed.noFlex) || job.collars.some((c) => c.grille === tag) || job.runs.some((r) => ['start', 'end'].some((w) => r[w].k === 'drop' && r[w].grille === tag));
};

/**
 * A box's own values (round 7: a VAV box's PROPERTIES only said them, and a dual duct terminal's second inlet had no
 * place): tag (renamed, with the ducts and air devices on it), cfm, inlet (its round inlet - a dual duct terminal's cold
 * deck), dual (a dual duct terminal: a cold and a hot deck inlet side by side) and inletHot (its hot deck inlet); round 9:
 * inletExisting / hotInletExisting (true: that inlet is on an existing main, no duct for it in the takeoff). null clears a
 * value. -> { ok, tag }
 */
export function setBox(job, tag, { tag: to, cfm, inlet, dual, inletHot, hotSide, inletExisting, hotInletExisting } = {}) {
  const v = job.vavs.find((x) => x.tag === tag);
  if (!v) return fail(`${tag} is not in the takeoff`);
  const dia = (x) => x == null || (Number.isFinite(x) && x >= 4 && x <= 24);
  if (cfm !== undefined) {
    if (cfm != null && !(Number.isFinite(cfm) && cfm > 0 && cfm <= 100000)) return fail('Its air is a CFM, such as 1200 (blank: none)');
    v.cfm = cfm ?? null;
  }
  if (inlet !== undefined) {
    if (!dia(inlet)) return fail('An inlet is round, 4" to 24", such as 10');
    v.inlet = inlet ?? null;
  }
  if (dual !== undefined) {
    if (!dual) {
      const { hot } = boxInlets(job, v.tag);
      if (hot) return fail(`${hot.id} is on ${tag}'s hot deck inlet: disconnect it first`);
      delete v.dual;
      delete v.inletHot;
      delete v.hotInletExisting;
    } else v.dual = true;
  }
  if (inletHot !== undefined) {
    if (!dia(inletHot)) return fail('An inlet is round, 4" to 24", such as 8');
    if (!v.dual) return fail(`${tag} is a single duct box: make it a dual duct terminal first`);
    if (inletHot == null) delete v.inletHot; else v.inletHot = inletHot;
  }
  // (round 7) which side of the cold deck its hot deck is, looking the way its air goes - the maker's hand; a box with a
  // duct on each deck has them where the ducts end
  if (hotSide !== undefined) {
    if (!v.dual) return fail(`${tag} is a single duct box: make it a dual duct terminal first`);
    if (hotSide !== 'left' && hotSide !== 'right') return fail('Its hot deck is to the right or the left of its cold deck');
    const { cold, hot } = boxInlets(job, v.tag);
    if (cold && hot) return fail(`${cold.id} and ${hot.id} say which side: its hot deck is where ${hot.id} ends`);
    if (hotSide === 'left') v.hotSide = 'left'; else delete v.hotSide;
  }
  if (inletExisting !== undefined) { if (inletExisting) v.inletExisting = true; else delete v.inletExisting; }
  if (hotInletExisting !== undefined) {
    if (hotInletExisting && !v.dual) return fail(`${tag} is a single duct box: make it a dual duct terminal first`);
    if (hotInletExisting) v.hotInletExisting = true; else delete v.hotInletExisting;
  }
  if (to !== undefined && to !== tag) {
    const name = nameOf(to);
    if (!name) return fail(`"${String(to ?? '').trim()}" is not a tag: letters, numbers and dashes, such as VAV-3`);
    if (name !== tag) {
      if (job.vavs.some((x) => x.tag === name) || job.equipment.some((x) => x.tag === name) || job.terminals.some((x) => x.tag === name)) return fail(`${name} is another item's tag`);
      v.tag = name;
      for (const r of job.runs) for (const w of ['start', 'end']) if ((r[w].k === 'vav_in' || r[w].k === 'vav_out') && r[w].tag === tag) r[w] = { ...r[w], tag: name };
      for (const t of job.terminals) if (t.vav === tag) t.vav = name;
      for (const e of job.order || []) if (e.kind === 'vav' && e.id === tag) e.id = name;
    }
  }
  return done({ tag: v.tag, ...(v.tag !== tag ? { madeKeys: [`vav:${v.tag}`] } : {}) });
}

/**
 * An air device's own values (round 7: a big return grille is not on the schedule the reading found, and a device
 * could only be what its type said): tag (renamed, with what refers to it), type (a letter of the schedule, '' none:
 * its face and neck go to the new type's), cfm (null none), face and neck (its own, over its type's; null: the type's).
 */
export function setDevice(job, tag, { tag: to, type, cfm, face, neck, vd, sys } = {}) {
  const t = job.terminals.find((x) => x.tag === tag);
  if (!t) return fail(`${tag} is not in the takeoff`);
  const okSize = (s) => s && (s.shape === 'rect' || s.shape === 'round') && s.w > 0 && s.w <= 240 && s.d > 0 && s.d <= 240;
  if (type !== undefined) {
    const T = type ? job.types?.[type] : null;
    if (type && !T) return fail(`Type ${type} is not on the air device schedule`);
    if (T && T.service && T.service !== t.sys && isFed(job, tag)) return fail(`${type} is ${sysWord(T.service)} and ${tag} is fed by ${sysWord(t.sys)} duct`);
    t.type = type || '';
    if (T) {
      // (a grille in a wall set to transfer stays transfer under another grille type: schedules have no transfer type)
      if (T.service && !(t.wall && t.sys === 'TA' && T.service !== 'SA')) t.sys = T.service;
      t.kind = t.sys === 'SA' && T.kind !== 'grille' ? (T.kind || 'diffuser') : 'grille';
      t.face = T.face ? { ...T.face } : null;
      if (T.neck) t.neck = { ...T.neck };
    }
  }
  if (cfm !== undefined) {
    if (cfm != null && !(Number.isFinite(cfm) && cfm > 0 && cfm <= 100000)) return fail('Its air is a CFM, such as 450 (blank: none)');
    t.cfm = cfm ?? null;
  }
  if (face !== undefined) {
    if (face != null && !okSize(face)) return fail('Its face is a size, such as 24x24 or 12Ø (blank: its type\'s)');
    t.face = face ? { ...face } : null;
  }
  if (neck !== undefined) {
    if (neck != null && !okSize(neck)) return fail('Its neck is a size, such as 12x12 or 10Ø (blank: its type\'s)');
    t.neck = neck ? { ...neck } : null;
  }
  // (round 7) a grille on no duct (one in a wall: a transfer or relief grille) says its own system - on a duct it is the
  // duct's. A return grille type passing air through a wall into a mechanical room is listed a transfer grille.
  if (sys !== undefined) {
    const k = String(sys || '').toUpperCase();
    if (t.kind !== 'grille') return fail(`${tag} is a diffuser: it is supply`);
    if (!['RA', 'EA', 'TA'].includes(k)) return fail('A grille on no duct is return, exhaust or transfer');
    if (k !== t.sys && isFed(job, tag)) return fail(`${tag} is on ${sysWord(t.sys)} duct: it takes the duct's system`);
    t.sys = k;
  }
  // (round 7) the volume damper in its runout or spin-in ("manual volume dampers in all run-outs to diffusers")
  if (vd !== undefined) {
    if (vd && !t.feed) return fail(`${tag} has no runout or flex from a duct for a damper`);
    t.vd = !!vd;
  }
  if (to !== undefined && to !== tag) {
    const name = nameOf(to);
    if (!name) return fail(`"${String(to ?? '').trim()}" is not a tag: letters, numbers and dashes, such as R-3`);
    if (name !== tag) {
      if (job.terminals.some((x) => x.tag === name)) return fail(`${name} is another air device's tag`);
      t.tag = name;
      for (const c of job.collars) if (c.grille === tag) c.grille = name;
      for (const r of job.runs) for (const w of ['start', 'end']) if (r[w].k === 'drop' && r[w].grille === tag) r[w] = { ...r[w], grille: name };
      for (const e of job.order || []) if (e.kind === 'terminal' && e.id === tag) e.id = name;
    }
  }
  // (renamed: built under its new name - it stays in sight)
  return done({ tag: t.tag, ...(t.tag !== tag ? { madeKeys: [`terminal:${t.tag}`] } : {}) });
}

/**
 * A duct's end put on a unit (round 7: a packaged unit on a pad beside the building has its ducts on its side, and its
 * supply could not be put on it by hand): PROPERTIES' Start / End "On RTU-1". A cap, an
 * open end, a riser or a drop is replaced; an end on a duct or a box is disconnected first.
 */
export function endOnUnit(job, end, unitTag) {
  const r = runOf(job, end?.run);
  if (!r) return fail('Pick the duct end');
  if (!job.equipment.some((e) => e.tag === unitTag)) return fail(`${unitTag} is not in the takeoff`);
  const which = end.which === 'start' ? 'start' : 'end';
  if (['tap', 'tee', 'vav_in', 'vav_out'].includes(r[which].k)) return fail(`${r.id}'s ${which} is connected (${ENDWORD[r[which].k] || r[which].k}): disconnect it first`);
  r[which] = { k: 'unit', tag: unitTag };
  return done();
}

/**
 * A duct's end on a fan or an air handler: its flex connector there or not (round 7: the specs' flexible connections at
 * fans - the Takeoff Standards' fanFlex makes one at every such end; on = the standard's value clears the end's own say).
 */
export function setEndFlex(job, end, on, standard = true) {
  const r = runOf(job, end?.run);
  if (!r) return fail('Pick the duct end');
  const which = end.which === 'start' ? 'start' : 'end';
  const e = r[which];
  if (e.k !== 'unit') return fail(`${r.id}'s ${which} is not on a unit`);
  if (!fanFlexAt(job, { ...e, fc: true })) return fail(`${e.tag} is no fan or air handler: no flex connector at it`);
  if (!!on === !!standard) delete e.fc; else e.fc = !!on;
  return done();
}

/**
 * An air device put in by hand where it is in plan (round 7: one the engine did not read could only go on a duct's
 * end): type a letter of the air device schedule (none: a grille of the system given), cfm. Fed by nothing yet: Flex,
 * or a duct drawn to it, feeds it. -> { ok, tag }
 */
export function addDevice(job, { type = null, xy, cfm = null, sys = 'SA', on = null } = {}) {
  if (!Array.isArray(xy) || !xy.slice(0, 2).every(Number.isFinite) || Math.abs(xy[0]) > MAX_IN || Math.abs(xy[1]) > MAX_IN) return fail('Click where the air device is');
  const T = type ? job.types?.[type] : null;
  if (type && !T) return fail(`Type ${type} is not on the air device schedule`);
  // (round 7) on a duct: a register or grille on the duct itself (its collar) - an exposed main's registers, no runout
  // and no flex; it takes the duct's system when no type says one
  const r = on ? runOf(job, on.run) : null;
  if (on && !r) return fail('That duct is not in the takeoff any more');
  const s = T?.service || r?.sys || sys;
  if (!SYSTEM_IDS.has(s)) return fail(`A system is ${[...SYSTEM_IDS].join(', ')}`);
  const kind = s === 'SA' && T?.kind !== 'grille' && T ? (T.kind || 'diffuser') : 'grille';
  if (r) {
    if (r.sys !== s) return fail(`${type} is ${sysWord(s)} and ${r.id} is ${sysWord(r.sys)}`);
    if (kind !== 'grille') return fail(`${type} is a diffuser: Flex (F) feeds it from the duct - a register or grille goes on a duct`);
  }
  const at = r ? closestOnRun(r, on.point || xy).at : xy;
  const tag = nextDeviceTag(job, type || 'G');
  job.terminals.push({
    tag, kind, sys: s, type: type || '', cfm: Number.isFinite(cfm) && cfm > 0 ? cfm : null,
    xy: [at[0], at[1]], neck: T?.neck || null, face: T?.face || null, vd: false, vav: null, feed: null, sheetCfm: null,
  });
  if (r) job.collars.push({ grille: tag, run: r.id, xy: [at[0], at[1]] });
  orderAfter2(job, 'terminal', tag);
  return done({ tag, madeKeys: [`terminal:${tag}`] });
}

/** An item put at the end of the reading order. */
function orderAfter2(job, kind, id) {
  job.order = (job.order || []).filter((e) => !(e.kind === kind && e.id === id));
  job.order.push({ kind, id });
}

/** An air device let go of what fed it (its collar, its flex, the drops to it). */
function unhook(job, tag) {
  const t = job.terminals.find((x) => x.tag === tag);
  if (t) { t.feed = null; delete t.wall; delete t.fd; delete t.plenum; }
  job.collars = job.collars.filter((c) => c.grille !== tag);
  for (const r of job.runs) for (const w of ['start', 'end']) if (r[w].k === 'drop' && r[w].grille === tag) r[w] = { k: 'open', note: `was ${tag}'s drop` };
}

/**
 * Flex from a duct to an air device (Flex Duct): a spin-in on the duct where `at` is ({ run, point } a
 * straight's spot, { run, which } a duct's end), the flex straight down to the device's neck. What fed it before lets go.
 */
export function flexTo(job, tag, at) {
  const t = job.terminals.find((x) => x.tag === tag);
  if (!t) return fail(`${tag} is not in the takeoff`);
  const r = runOf(job, at?.run);
  if (!r) return fail('Pick the duct the flex comes off');
  let p;
  if (at.which === 'start' || at.which === 'end') p = endPt(r, at.which).slice();
  else if (Array.isArray(at.point) && at.point.slice(0, 2).every(Number.isFinite)) p = closestOnRun(r, at.point).at.slice();
  else return fail('Say where on the duct the flex comes off: to.point [x, y] in inches (or to.which, a duct end)');
  const took = deviceTakesSystem(t, r, ': flex goes from a duct of its own system');
  if (took?.why) return fail(took.why);
  const was = t.feed?.run && t.feed.run !== r.id ? t.feed.run : null;
  const jt = t.feed?.jt;
  unhook(job, tag);
  // fed from a round duct's end: the flex goes straight onto the end - no cap, no spin-in (round 7: the drawing's flex
  // leaving the 8"Ø's end was taken off as a cap and a spin-in on the duct's side)
  const end = at.which === 'start' || at.which === 'end' ? at.which : null;
  const roundEnd = end && (end === 'start' ? r.segs[0] : r.segs[r.segs.length - 1])?.size?.shape === 'round';
  t.feed = { run: r.id, tap: p, path: [], flex: true, ...(jt ? { jt } : {}), ...(roundEnd ? { atEnd: end } : {}) };
  // fed from a duct's open end: the end is capped (the spin-in goes in the cap's side; a round end's cap is not made -
  // the flex is on it)
  if (end && r[end].k === 'open') r[end] = { k: 'cap' };
  const said = [was ? `${tag} was fed from ${was}: it is fed from ${r.id} now` : null, took].filter(Boolean).join('. ');
  return done(said ? { why: said } : {});
}

/**
 * A register or grille put on a duct (its collar, right on the duct where `at.point` is - no runout, no flex): round 7,
 * a return grille the reading left beside its duct, or one whose duct end was made a riser, could only go on a duct as a
 * new one. What fed it before lets go (its collar, its flex, a drop to it). at: { run, point }.
 */
export function deviceOnDuct(job, tag, at) {
  const t = job.terminals.find((x) => x.tag === tag);
  if (!t) return fail(`${tag} is not in the takeoff`);
  const r = runOf(job, at?.run);
  if (!r) return fail('Click the duct it goes on');
  if (!Array.isArray(at.point) || !at.point.slice(0, 2).every(Number.isFinite)) return fail('Click where on the duct it goes');
  const took = deviceTakesSystem(t, r, '');
  if (took?.why) return fail(took.why);
  const p = closestOnRun(r, at.point).at;
  const was = t.feed?.run || job.collars.find((c) => c.grille === tag)?.run || job.runs.find((x) => ['start', 'end'].some((w) => x[w].k === 'drop' && x[w].grille === tag))?.id || null;
  // (round 7) drawn beside the duct: a sidewall register or grille (its type says so - Titus' 300FL) stands on that side
  // of it, facing out, as drawn; another goes in the ceiling right under the duct, as the reading's collars are, and On
  // Duct Side stands it up on the side it was drawn on (it took the duct's left: its drawn spot was gone by then)
  let side = 0;
  if (t.xy) {
    const on = closestOnRun(r, p);
    const a = r.pts[on.seg], b = r.pts[on.seg + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const off = ((b[0] - a[0]) * (t.xy[1] - on.at[1]) - (b[1] - a[1]) * (t.xy[0] - on.at[0])) / L;
    const half = (r.segs[on.seg]?.size?.w || 0) / 2;
    if (Math.abs(off) > half + 1 && Math.abs(off) <= half + 48) side = off < 0 ? -1 : 1;
  }
  unhook(job, tag);
  t.xy = [p[0], p[1]];
  const sidewall = !!(t.type && job.types?.[t.type]?.mount === 'side');
  // (round 7: a diffuser goes under its duct - a corridor's duct mounted diffusers - never on its side)
  const diffuser = t.sys === 'SA' && t.kind !== 'grille';
  job.collars.push({ grille: tag, run: r.id, xy: [p[0], p[1]], ...(diffuser ? {} : side && sidewall ? { mount: 'side', side } : side ? { drawnSide: side } : {}) });
  const said = [was && was !== r.id ? `${tag} was fed from ${was}: it is on ${r.id} now` : null, took].filter(Boolean).join('. ');
  return done(said ? { why: said } : {});
}

/**
 * (round 7) A riser of its own size, turning up off its duct ("30"x12" EA UP" off a 30x14 header): a transition up into
 * it; size null puts it back to its duct's size.
 */
export function setRiserSize(job, end, size) {
  const r = runOf(job, end?.run);
  if (!r) return fail('Pick the riser');
  const which = end.which === 'start' ? 'start' : 'end';
  const e = r[which];
  if (e.k !== 'riser') return fail(`${r.id}'s ${which} is no riser`);
  if (size == null) { const { riserSize, ...rest } = e; r[which] = rest; return done(); }
  if (!(size.w >= 3 && size.w <= 144 && (size.shape === 'round' || (size.d >= 3 && size.d <= 144)))) return fail('Type the riser\'s size, such as 30x12 or 14Ø');
  r[which] = { ...e, riserSize: { shape: size.shape, w: size.w, d: size.shape === 'round' ? size.w : size.d } };
  return done();
}

/**
 * (round 7) What a supply air device type is: a diffuser (in the ceiling, fed by flex) or a grille or register (on a
 * duct, a drop or in a wall) - a schedule's "supply diffuser" legend over a lab's duct-mounted supply grilles made them
 * diffusers, and a diffuser cannot go on a duct. Every device of the type changes with it.
 */
export function setTypeKind(job, letter, kind) {
  const T = job.types?.[letter];
  if (!T) return fail(`${letter} is not on the air device schedule`);
  if (kind !== 'grille' && kind !== 'diffuser') return fail('An air device is a diffuser or a grille');
  if (T.service && T.service !== 'SA') return fail(`${letter} is ${sysWord(T.service)}: a return, exhaust or transfer device is a grille`);
  const devs = job.terminals.filter((t) => t.type === letter);
  if (kind === 'diffuser') {
    const on = devs.find((t) => t.wall || job.collars.some((c) => c.grille === t.tag && c.mount === 'side') || job.runs.some((x) => ['start', 'end'].some((w) => x[w].k === 'drop' && x[w].grille === t.tag && x[w].mount === 'end')));
    if (on) return fail(`${on.tag} is ${on.wall ? 'in a wall' : 'standing on a duct'}: a diffuser goes under a duct or on flex - put it under the duct first`);
  }
  T.kind = kind;
  for (const t of devs) if (t.sys === 'SA') t.kind = kind;
  return done();
}

/**
 * A grille in a wall opening, no duct (round 7: an electrical room's relief grilles in its walls, each with a fire damper
 * behind it, and a door's transfer grille): mode 'wall', 'wallfd' (a fire damper behind it, made with the duct),
 * 'plenum' (round 9: a return or exhaust grille in the ceiling open to the plenum over it, no duct - a return through
 * the ceiling) or '' (back to a grille a duct feeds). In a wall or open to the plenum it lets go of what fed it.
 */
export function setDeviceWall(job, tag, mode) {
  const t = job.terminals.find((x) => x.tag === tag);
  if (!t) return fail(`${tag} is not in the takeoff`);
  if (mode !== 'wall' && mode !== 'wallfd' && mode !== 'plenum') { delete t.wall; delete t.fd; delete t.plenum; return done(); }
  if (t.kind !== 'grille') return fail(mode === 'plenum' ? `${tag} is a diffuser: its air comes by duct` : `${tag} is a diffuser: a grille or register goes in a wall`);
  if (mode === 'plenum' && t.sys === 'SA') return fail(`${tag} is a supply grille: its air comes by duct`);
  const was = isFed(job, tag) ? (t.feed?.run || job.collars.find((c) => c.grille === tag)?.run || job.runs.find((x) => ['start', 'end'].some((w) => x[w].k === 'drop' && x[w].grille === tag))?.id) : null;
  unhook(job, tag);
  delete t.wall; delete t.fd; delete t.plenum;
  if (mode === 'plenum') t.plenum = true; else t.wall = true;
  if (mode === 'wallfd') t.fd = true;
  return done(was ? { why: `${tag} let go of ${was}: ${mode === 'plenum' ? 'it is open to the plenum' : 'it is in a wall'}, no duct` } : {});
}

/**
 * A grille on its duct's collar stood on the duct's side, facing out ('side': a sidewall grille or register off a
 * corridor main), turned to the duct's other side ('flip'), or put back in the ceiling under the duct ('ceiling').
 * 'side' takes the side the grille is drawn on (on the duct's line: the left of the way the duct runs).
 */
export function setCollarMount(job, tag, mount) {
  const c = job.collars.find((x) => x.grille === tag);
  if (!c) return fail(`${tag} is not on a duct's collar`);
  const r = runOf(job, c.run);
  if (!r) return fail(`${tag}'s duct ${c.run} is not in the takeoff`);
  if (mount === 'ceiling') { if (c.mount === 'side') c.drawnSide = c.side === -1 ? -1 : 1; delete c.mount; delete c.side; return done(); }
  if (mount === 'flip') {
    if (c.mount !== 'side') return fail(`${tag} is in the ceiling under ${r.id}`);
    c.side = c.side === -1 ? 1 : -1;
    return done();
  }
  if (mount !== 'side') return fail('A grille on a duct is in the ceiling or on the duct\'s side');
  const t = job.terminals.find((x) => x.tag === tag);
  if (t && t.sys === 'SA' && t.kind !== 'grille') return fail(`${tag} is a diffuser: it goes under its duct (a grille or register stands on a duct's side)`);
  const on = closestOnRun(r, c.xy);
  const a = r.pts[on.seg], b = r.pts[on.seg + 1];
  const cross = (b[0] - a[0]) * ((t?.xy?.[1] ?? on.at[1]) - on.at[1]) - (b[1] - a[1]) * ((t?.xy?.[0] ?? on.at[0]) - on.at[0]);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  c.mount = 'side';
  // (on the duct's line - put on it from beside it: the side it was drawn on)
  c.side = cross / len < -1 ? -1 : cross / len > 1 ? 1 : c.drawnSide === -1 ? -1 : 1;
  delete c.drawnSide;
  return done();
}

/**
 * An air device's hard runout (round 7: one fed by hand had only flex from its spin-in; the drawing's runouts are round
 * duct with a few feet of flex at the end): len inches of round duct from the spin-in, straight across its duct toward the
 * device, then the flex to its neck; 0: flex straight off the spin-in. The runout's route turns no corners.
 */
export function setRunout(job, tag, len) {
  const t = job.terminals.find((x) => x.tag === tag);
  if (!t) return fail(`${tag} is not in the takeoff`);
  if (!t.feed) return fail(`${tag} is fed by no runout or flex: Flex (F) feeds it from a duct first`);
  if (t.feed.atEnd) return fail(`${tag}'s flex is on its duct's end: there is no runout`);
  const r = runOf(job, t.feed.run);
  if (!r) return fail(`${tag}'s duct ${t.feed.run} is not in the takeoff`);
  if (!Number.isFinite(len) || len < 0 || len > 50 * 12) return fail('A runout is 0 (flex only) to 50 ft long');
  if (len < 1) { t.feed = { ...t.feed, path: [], flex: true }; return done(); }
  const on = closestOnRun(r, t.feed.tap);
  const a = r.pts[on.seg], b = r.pts[on.seg + 1], L = len2(a, b) || 1;
  const d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  let n = [-d[1], d[0]];
  if ((t.xy[0] - on.at[0]) * n[0] + (t.xy[1] - on.at[1]) * n[1] < 0) n = [d[1], -d[0]];
  const half = r.segs[on.seg].size.w / 2;
  const p = [on.at[0] + n[0] * (half + len), on.at[1] + n[1] * (half + len)];
  const { flex, ...rest } = t.feed;
  void flex;
  t.feed = { ...rest, tap: on.at.slice(0, 2), path: [p] };
  return done();
}
const len2 = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** The flex put back on an air device whose flex was deleted (its runout, or the spin-in, kept: `feed.noFlex`). */
export function flexBack(job, tag) {
  const t = job.terminals.find((x) => x.tag === tag);
  if (!t) return fail(`${tag} is not in the takeoff`);
  if (!t.feed?.noFlex) return fail(`${tag}'s flex is on`);
  if (!runOf(job, t.feed.run)) return fail(`${tag}'s runout is on ${t.feed.run}, which is not in the takeoff`);
  const { noFlex, ...rest } = t.feed;
  void noFlex;
  t.feed = rest;
  return done();
}

/** Let an end go of what it was connected to (it is left open where it is). */
export function disconnect(job, end) {
  const r = runOf(job, end?.run);
  if (!r) return fail('Pick the duct end');
  const which = end.which === 'start' ? 'start' : 'end';
  const e = r[which];
  if (EXTENDS.has(e.k)) return fail('That end is not connected to anything');
  const was = e.k === 'tap' ? `was tapped on ${e.on}` : e.k === 'vav_in' ? `was ${e.tag}'s inlet` : e.k === 'vav_out' ? `was ${e.tag}'s discharge` : e.k === 'drop' ? `was ${e.grille || 'a'} drop` : e.k === 'unit' ? `was on ${e.tag}` : e.k === 'riser' && e.tag ? `was a riser up to ${e.tag}` : '';
  r[which] = { k: 'open', note: was };
  keepUnits(job);
  return done();
}

// (existing: an open end where the new duct meets the duct that is there - round 7, a renovation: a cap there would be
// made and counted, an open end is a problem)
const END_FITS = { cap: { k: 'cap' }, open: { k: 'open' }, ended: { k: 'open', note: 'Open ended' }, existing: { k: 'open', existing: true }, tapex: { k: 'open', existing: true, tapExisting: true }, sheet: { k: 'open', sheet: true }, louver: { k: 'open', louver: true }, riser: { k: 'riser', note: 'up' }, alone: { k: 'riser', note: 'up', alone: true }, drop: { k: 'drop' } };
/**
 * The End an end is, by END_FITS' names (an open end at existing duct: 'existing'; one running on to another sheet:
 * 'sheet'; one left open on purpose - a return's open inlet, the drawing's OPEN ENDED DUCT: 'ended'; a riser standing
 * alone, the line only its plan spot: 'alone').
 */
export const endKind = (e) => (e?.k === 'open' && e.existing && e.tapExisting ? 'tapex' : e?.k === 'open' && e.existing ? 'existing' : e?.k === 'open' && e.sheet ? 'sheet' : e?.k === 'open' && e.louver ? 'louver' : e?.k === 'open' && /^open ended/i.test(e.note || '') ? 'ended' : e?.k === 'riser' && e.alone ? 'alone' : e?.k);
/**
 * An end made a cap, an open end, an end at existing duct, a riser up or a drop down (what it was connected to lets go).
 * A riser alone (round 7: the drawing's "R/A DUCT UP TO RTU-1" standing in the ceiling, open below): the line is only
 * that riser, on the end's plan spot from the ceiling up; its other end is the riser's foot - open on purpose (or a
 * cap, at existing duct, on to another sheet, as it was).
 */
export function setEnd(job, end, kind) {
  const r = runOf(job, end?.run);
  if (!r) return fail('Pick the duct end');
  if (!END_FITS[kind]) return fail('An end is a cap, an open end, one open on purpose, an end at existing duct, a tap on existing duct, an end running on to another sheet, an end at a louver, a riser (up), a riser alone or a drop (down)');
  const which = end.which === 'start' ? 'start' : 'end';
  if (endKind(r[which]) === kind) return done();
  if (kind === 'alone') {
    const o = which === 'start' ? 'end' : 'start';
    // (round 7: its foot may stand on a unit - a booster fan or ventilator in the ceiling, the riser off its top; the duct
    // tool had put the line's start on the fan it was drawn from, and the riser alone was refused)
    if (!EXTENDS.has(r[o].k) && r[o].k !== 'riser' && r[o].k !== 'unit') return fail(`A riser alone stands by itself: ${r.id}'s ${o} is connected (${ENDWORD[r[o].k] || r[o].k}) - disconnect it first`);
    // (its foot: open on purpose unless it was said to be capped, at existing duct or on another sheet, or stands on a
    // unit; a riser there - the riser alone moved to this end - is the foot now)
    if (!(r[o].k === 'unit' || r[o].k === 'cap' || (r[o].k === 'open' && (r[o].existing || r[o].sheet || /^open ended/i.test(r[o].note || ''))))) r[o] = { ...END_FITS.ended };
  }
  // (a riser made a riser alone, or back: it still goes up to its unit)
  const was = r[which];
  const unit = was.k === 'riser' && END_FITS[kind].k === 'riser' ? { ...(was.tag ? { tag: was.tag } : {}), ...(was.to ? { to: was.to } : {}) } : {};
  // (a riser alone's foot made a cap or open again keeps where it stands)
  const foot = Number.isFinite(was.bottom) && (was.k === 'open' || was.k === 'cap') && (END_FITS[kind].k === 'open' || END_FITS[kind].k === 'cap') ? { bottom: was.bottom } : {};
  r[which] = { ...END_FITS[kind], ...unit, ...foot };
  // (a drop to a grille made another end: the grille lets go of it)
  return done(was.k === 'drop' && was.grille && !(kind === 'drop') ? { why: `${was.grille} lets go of ${r.id}: it is not connected now` } : {});
}

/**
 * An elbow on a free end (placed on an open connector): turn (degrees in plan, plus = to the left looking
 * out of the end) with a short straight after it to draw on from, or 'up' (a riser) / 'down' (a drop).
 */
export function addElbow(job, end, turn, { length = null } = {}) {
  const r = runOf(job, end?.run);
  if (!r) return fail('Pick the duct end');
  const which = end.which === 'start' ? 'start' : 'end';
  if (!EXTENDS.has(r[which].k)) return fail('An elbow goes on a capped or open end: disconnect the end first');
  if (turn === 'up' || turn === 'down') return setEnd(job, { run: r.id, which }, turn === 'up' ? 'riser' : 'drop');
  const deg = Number(turn);
  if (!(Math.abs(deg) >= 5 && Math.abs(deg) <= 135)) return fail('An elbow turns 5° to 135°');
  const s = which === 'start' ? r.segs[0] : r.segs[r.segs.length - 1];
  const L = length ?? Math.max(12, Math.round(Math.max(s.size.w, s.size.d)) + 6);
  if (!(L >= 1 && L <= MAX_IN)) return fail('The straight after the elbow (length) is 1 to 120,000 inches');
  const d = outDir(r, which), a = (deg * Math.PI) / 180;
  const nd = [d[0] * Math.cos(a) - d[1] * Math.sin(a), d[0] * Math.sin(a) + d[1] * Math.cos(a)];
  const res = extend(job, r.id, which, [add(endPt(r, which), mul(nd, L))]);
  if (!res.ok) return res;
  return done({ vtx: which === 'end' ? r.pts.length - 2 : 1 });
}

/**
 * A branch on a straight where `point` is (a tap / tee / Y): side +1 left, -1 right of the duct's run; angle off
 * the main (90 a tee or a tap, 45 a Y or a shoe) leaning with the run; a short stub with an open end to draw on from.
 * type: the JDuctCAM fitting it is made as (a tee, a Y branch...), else the takeoff's tap / spin-in.
 */
export function addTee(job, ref, point, { side = 1, size = null, angle = 90, length = null, type = null, face = null } = {}) {
  const on = runOf(job, ref?.run);
  if (!on || (ref.kind !== 'straight' && ref.kind !== 'joint')) return fail('A branch goes on a straight');
  if (!Array.isArray(point) || !point.slice(0, 2).every(Number.isFinite)) return fail('Say where on the straight: point [x, y] in inches');
  if (!(angle >= 15 && angle <= 90)) return fail('A branch leaves its main at 15° to 90°');
  if (length != null && !(length >= 1 && length <= MAX_IN)) return fail('The branch\'s stub is 1 inch to 120,000 inches (10,000 ft) long');
  const c = closestOnRun(on, point);
  const seg = on.segs[c.seg];
  if (c.dist > seg.size.w / 2 + 12) return fail(`That point is ${Math.round(c.dist)}" off ${on.id}: click on the straight`);
  const sz = size || branchSize(seg.size);
  if (!(sz.w > 0 && sz.d > 0)) return fail('Type a size: 16x12, 10Ø or 36x28 FO');
  const room = tapRoom(on, c.at, sz.w);
  if (room) return room;
  const u = unit(sub(on.pts[c.seg + 1], on.pts[c.seg]));
  const n = mul([-u[1], u[0]], side < 0 ? -1 : 1);
  const a = (angle * Math.PI) / 180;
  const dir = add(mul(u, Math.cos(a)), mul(n, Math.sin(a)));
  const L = length ?? Math.max(18, Math.round(sz.w + seg.size.w / 2 + 6));
  const res = addBranch(job, on.id, c.at, [add(c.at, mul(dir, L))], sz, { face });
  if (!res.ok) return res;
  const b = runOf(job, res.made[0]);
  b.end = { k: 'open' };
  if (type) b.start = { ...b.start, jt: { type, params: {} } };
  return res;
}

/**
 * Move a tap to the top, the bottom or the side of its main (face 'top' | 'bottom' | null). The branch's heights are
 * solved again from the main (its bottom or top follows the main's top or bottom).
 */
export function setTapFace(job, ref, face) {
  const r = runOf(job, ref?.run);
  if (!r) return fail('Pick the tap collar or the branch');
  const e = ref.which === 'end' && r.end?.k === 'tap' ? r.end : r.start?.k === 'tap' ? r.start : r.end?.k === 'tap' ? r.end : null;
  if (!e) return fail(`${r.id} is not tapped on a duct`);
  const main = runOf(job, e.on);
  const at = main ? closestOnRun(main, e === r.end ? r.pts[r.pts.length - 1] : r.pts[0]) : null;
  const fs = faceSpec(face, !!at && main.segs[at.seg].size.shape === 'round');
  if (fs.ok === false) return fs;
  delete e.face; delete e.angle; delete e.guess;
  if (fs.face) e.face = fs.face;
  if (fs.angle != null) e.angle = fs.angle;
  if (e.note && /guessed/i.test(e.note)) delete e.note;
  r.zAuto = true;
  if (!r.fixedZ) r.segs.forEach((s) => { s.z = null; });
  return done();
}

// ── (round 137) the vertical offset drawn on a round run (the ")("): its rise and direction set by the estimator ──
// job.runs[].vert = [{ at (inches), dir: 'up' | 'down' | null, rise (inches) | null }]; the heights step there (vertoff.js).
// No rise given = the placeholder (one duct diameter) and a warning to check; a rise someone sets is used as given.
const vertFail = (r) => (r.fixedZ ? fail(`${r.id}'s heights are set by hand: hand them back first (AlmostCAD Sets Heights), then the offset steps them`) : null);
const vertRelease = (r) => { r.zAuto = true; r.segs.forEach((s) => { s.z = null; }); };
const vertNote = (r) => { if (r.note) { const n = r.note.split('; ').filter((x) => !/does not give the rise/i.test(x)).join('; '); if (n) r.note = n; else delete r.note; } };

/** The inches in a rise: a number above 0 and at most 20 ft, or null (blank: to check). */
function vertRiseOk(rise) {
  if (rise == null) return { ok: true, rise: null };
  if (!Number.isFinite(rise) || rise <= 0) return fail('A rise is more than 0: 1\'-6" (blank: to check)');
  if (rise > 240) return fail('A rise of more than 20 ft is a riser');
  return { ok: true, rise: Math.round(rise * 16) / 16 };
}

/** Set the rise (inches; null = not given, to check) and / or the direction ('up' | 'down') of a run's vertical offset (index, from 0). */
export function setVertOffset(job, runId, { index = 0, rise, dir } = {}) {
  const r = runOf(job, runId);
  if (!r) return fail('Pick a duct line');
  const v = r.vert?.[index];
  if (!v) return fail(`${r.id} has no vertical offset${index ? ` number ${index + 1}` : ''}: add one first`);
  const bad = vertFail(r);
  if (bad) return bad;
  if (rise !== undefined) { const k = vertRiseOk(rise); if (!k.ok) return k; v.rise = k.rise; }
  if (dir !== undefined) {
    if (dir !== 'up' && dir !== 'down') return fail('Offset direction: Up or Down');
    v.dir = dir;
  }
  if (v.rise != null) vertNote(r);
  vertRelease(r);
  return done();
}

/** A vertical offset on a round straight where `point` is (rise inches or null, dir 'up' | 'down'; down when not said). */
export function addVertOffset(job, ref, point, { rise = null, dir = 'down' } = {}) {
  const r = runOf(job, ref?.run);
  if (!r) return fail('Pick a round duct');
  if (!r.segs.some((s) => s.size?.shape === 'round')) return fail('A vertical offset is drawn on round duct');
  const bad = vertFail(r);
  if (bad) return bad;
  const k = vertRiseOk(rise);
  if (!k.ok) return k;
  if (dir !== 'up' && dir !== 'down') return fail('Offset direction: Up or Down');
  const at = closestOnRun(r, point);
  if (!at) return fail('Click on the duct');
  if (at.dist > 18) return fail('Click on the duct');
  const p = at.at;
  const ends = [r.pts[0], r.pts[r.pts.length - 1]];
  if (ends.some((e) => Math.hypot(e[0] - p[0], e[1] - p[1]) < 12)) return fail('Put the offset at least a foot in from the end of the line');
  if ((r.vert || []).some((v) => Math.hypot(v.at[0] - p[0], v.at[1] - p[1]) < 24)) return fail(`${r.id} has a vertical offset there already`);
  (r.vert ||= []).push({ at: [p[0], p[1]], dir, rise: k.rise });
  vertRelease(r);
  return done();
}

/** Take a vertical offset off a run (index, from 0): the heights are worked out again without it. */
export function removeVertOffset(job, runId, index = 0) {
  const r = runOf(job, runId);
  const v = r?.vert?.[index];
  if (!v) return fail(`${runId} has no vertical offset${index ? ` number ${index + 1}` : ''}`);
  const bad = vertFail(r);
  if (bad) return bad;
  r.vert.splice(index, 1);
  if (!r.vert.length) delete r.vert;
  vertNote(r);
  // the point the step was split at is one straight again when nothing else is there
  const k = r.pts.findIndex((q, i) => i > 0 && i < r.pts.length - 1 && Math.hypot(q[0] - v.at[0], q[1] - v.at[1]) < 1.5);
  if (k > 0 && !r.fit?.[k] && sameSize(r.segs[k - 1].size, r.segs[k].size)) {
    const a = r.pts[k - 1], b = r.pts[k], c = r.pts[k + 1];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < 1e-6 * Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1]) + 1e-9) {
      r.pts.splice(k, 1);
      r.segs.splice(k, 1);
      if (r.fit) { const fit = {}; for (const [i, f] of Object.entries(r.fit)) fit[+i > k ? +i - 1 : i] = f; r.fit = fit; }
    }
  }
  vertRelease(r);
  return done();
}

/** A transition in a straight where `point` is: the duct after it (to the next change of size) takes `size`. */
export function addTransition(job, ref, point, size, { min = 6 } = {}) {
  if (!size || !(size.w > 0) || !(size.d > 0)) return fail('Type the size after the transition: 16x12, 10Ø or 36x28 FO');
  const sp = splitAt(job, ref, point, { min });
  if (!sp.ok) return sp;
  const r = runOf(job, ref.run), k = sp.vtx;
  const old = r.segs[k].size;
  if (sameSize(old, size)) return fail('That is the size it is already');
  for (let i = k; i < r.segs.length && sameSize(r.segs[i].size, old); i++) {
    const s = r.segs[i];
    const z = s.z != null && r.fixedZ ? s.z + (s.size.d - size.d) / 2 : s.z;
    r.segs[i] = { ...s, size: { ...size }, z };
  }
  return done({ vtx: k });
}

/** An offset in a straight where `point` is: the duct after it goes up (dz > 0) or down by dz; its heights are kept. */
export function addOffset(job, ref, point, dz) {
  if (!Number.isFinite(dz) || Math.abs(dz) < 1) return fail('An offset goes up or down at least 1 inch');
  if (Math.abs(dz) > 240) return fail('An offset of more than 20 ft is a riser');
  const sp = splitAt(job, ref, point);
  if (!sp.ok) return sp;
  const r = runOf(job, ref.run), k = sp.vtx;
  keepHeights(job, r);
  r.segs = r.segs.map((s, i) => (i >= k ? { ...s, z: s.z + dz } : s));
  return done({ vtx: k });
}

/**
 * Turn pieces in plan by `deg` (plus = counter-clockwise from above) about `pivot` [x, y] (Rotate;
 * the turn dot). A whole line, a box, an air device turn about the pivot; a straight's two ends, a fitting's spot or an
 * end turn about it too (the ducts on each side stretch, as Move); an elbow alone swings the duct after it round its
 * vertex; a tap swings its branch round where it taps. A transition, an offset or an accessory stays in line.
 */
function rotateRaw(job, refs, deg, pivot) {
  if (refs.some((r) => r.kind === 'tee')) return fail('A tee stays where its ducts meet: move a duct on it (or Make It a Tap)');
  if (!Number.isFinite(deg) || Math.abs(deg) > 3600) return fail('Type an angle');
  if (Math.abs(deg) < 1e-9) return fail('Say how far to turn it');
  if (!Array.isArray(pivot) || !pivot.slice(0, 2).every(Number.isFinite)) return fail('Say what it turns about');
  if (Math.abs(pivot[0]) > MAX_IN || Math.abs(pivot[1]) > MAX_IN) return fail('The pivot is too far out');
  const a = (deg * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a);
  const turnAbout = (c) => (p) => { const v = sub(p, c); return [c[0] + v[0] * cs - v[1] * sn, c[1] + v[0] * sn + v[1] * cs]; };
  const rot = turnAbout(pivot);
  const rotDir = (d) => [d[0] * cs - d[1] * sn, d[0] * sn + d[1] * cs];
  // an elbow alone, a tap alone: swing what is after it
  if (refs.length === 1 && refs[0].run && (refs[0].kind === 'elbow' || refs[0].kind === 'collar')) {
    const ref = refs[0], r = runOf(job, ref.run);
    if (!r) return fail('That duct is not in the takeoff any more');
    if (ref.kind === 'elbow') return carryAfter(job, r, ref.vtx, turnAbout(r.pts[ref.vtx]));
    return carryAfter(job, r, -1, turnAbout(ref.which === 'end' ? r.pts[r.pts.length - 1] : r.pts[0]), { from: 0 });
  }
  const atts = attachments(job);
  const boxes = boxEnds(job);
  const whole = new Set(), moved = new Map(), turnedBoxes = new Set();
  const mark = (id, k) => { if (!moved.has(id)) moved.set(id, new Set()); moved.get(id).add(k); };
  let did = false, why = '';
  for (const ref of refs) {
    if (ref.vav) {
      const v = job.vavs.find((x) => x.tag === ref.vav);
      if (!v?.xy) continue;
      const b = boxes.get(v.tag);
      v.xy = rot(v.xy);
      v.dir = rotDir(v.dir || [1, 0]);
      turnedBoxes.add(v.tag);
      if (b?.inlet) mark(b.inlet, runOf(job, b.inlet).pts.length - 1);
      if (b?.outlet) mark(b.outlet, 0);
      did = true;
      continue;
    }
    if (ref.equipment) {
      // a unit turns about the pivot, the way it lies with it (round 7: a fan coil read the wrong way round could not be
      // turned - "Nothing picked turns", and the move typed with it was lost); the duct ends on it go round with it
      const e = job.equipment.find((x) => x.tag === ref.equipment);
      if (!e?.xy) continue;
      e.xy = rot(e.xy);
      e.dir = rotDir(e.dir || [1, 0]);
      for (const r of job.runs) for (const w of ['start', 'end']) if (r[w].k === 'unit' && r[w].tag === e.tag) mark(r.id, w === 'start' ? 0 : r.pts.length - 1);
      did = true;
      continue;
    }
    if (ref.terminal) {
      const t = job.terminals.find((x) => x.tag === ref.terminal);
      if (!t) continue;
      t.xy = rot(t.xy);
      for (const c of job.collars) if (c.grille === t.tag) c.xy = rot(c.xy);
      // its face and neck turn too (turned about its own middle it stays put and only turns)
      const r0 = (((t.rot || 0) + deg) % 360 + 360) % 360;
      if (r0 % 360 === 0) delete t.rot; else t.rot = Math.round(r0 * 1000) / 1000;
      did = true;
      continue;
    }
    const r = runOf(job, ref.run);
    if (!r) continue;
    const n = r.pts.length;
    if (ref.kind === 'line') { whole.add(r.id); continue; }
    if (ref.kind === 'straight') { mark(r.id, ref.seg); mark(r.id, ref.seg + 1); continue; }
    if (ref.kind === 'elbow') { mark(r.id, ref.vtx); continue; }
    if (['cap', 'riser', 'drop', 'end', 'collar'].includes(ref.kind)) { mark(r.id, ref.which === 'start' ? 0 : n - 1); continue; }
    why = 'A transition, an offset or an accessory stays in line with its duct: it does not turn';
  }
  for (const id of whole) {
    const r = runOf(job, id);
    r.pts = r.pts.map(rot);
    did = true;
  }
  for (const [id, ks] of moved) {
    if (whole.has(id)) continue;
    const r = runOf(job, id);
    for (const k of ks) if (r.pts[k]) { r.pts[k] = rot(r.pts[k]); did = true; }
  }
  // a box on a whole line turned turns with it; a diffuser picked with its line takes its runout's route round
  for (const [tag, b] of boxes) {
    if (turnedBoxes.has(tag)) continue;
    if ((b.inlet && whole.has(b.inlet)) || (b.outlet && whole.has(b.outlet))) {
      const v = job.vavs.find((x) => x.tag === tag);
      if (v?.xy) { v.xy = rot(v.xy); v.dir = rotDir(v.dir || [1, 0]); turnedBoxes.add(tag); }
      const inl = b.inlet && runOf(job, b.inlet), outl = b.outlet && runOf(job, b.outlet);
      if (inl && !whole.has(inl.id)) inl.pts[inl.pts.length - 1] = rot(inl.pts[inl.pts.length - 1]);
      if (outl && !whole.has(outl.id)) outl.pts[0] = rot(outl.pts[0]);
    }
  }
  for (const ref of refs) {
    if (!ref.terminal) continue;
    const t = job.terminals.find((x) => x.tag === ref.terminal);
    if (t?.feed?.path && whole.has(t.feed.run)) t.feed.path = t.feed.path.map(rot);
  }
  if (!did) return fail(why || 'Nothing picked turns');
  reattach(job, atts.filter((x) => !(x.type === 'tap' && whole.has(x.run))));
  for (const x of atts) {
    if (x.type !== 'tap' || !whole.has(x.run) || whole.has(x.on)) continue;
    const c = runOf(job, x.run), on = runOf(job, x.on);
    if (!c || !on) continue;
    const k = x.which === 'start' ? 0 : c.pts.length - 1;
    c.pts[k] = closestOnRun(on, c.pts[k]).at.slice();
  }
  boxesFollow(job, boxes, turnedBoxes);
  return done(why ? { why } : {});
}

/**
 * New duct drawn through plan points (Duct): size, its height z (the middle; null: JDcad sets it), its system;
 * from / to: what its first and last points connect to (as connect's `to`). A start on a free end draws on from that
 * line (the duct becomes part of it). -> { made: [the run that holds it] }
 */
export function drawDuct(job, pts, { size, z = null, sys = 'SA', from = null, to = null } = {}) {
  if (!Array.isArray(pts) || pts.length < 2) return fail('Click at least two points');
  if (!pts.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= MAX_IN && Math.abs(p[1]) <= MAX_IN)) return fail('Too far out: a point is at most 120,000 inches (10,000 ft) from the origin');
  const list = pts.map((p) => [p[0], p[1]]).filter((p, i, l) => !i || len(sub(p, l[i - 1])) > 1);
  if (list.length < 2) return fail('Click away from the first point to draw duct');
  // ended on an air device a hair off square (within half the duct's width): the last stretch runs square - on 15° steps
  // from the stretch before it - and the device comes onto it (round 7: a 6x6 branch ran 0.4° off to its grille)
  if (to?.terminal && list.length >= 2) {
    const n = list.length, B = list[n - 2], P = list[n - 1];
    const ref = n >= 3 ? sub(B, list[n - 3]) : [1, 0];
    const a0 = Math.atan2(ref[1], ref[0]), v = sub(P, B), L = len(v);
    const step = Math.PI / 12, a = a0 + Math.round((Math.atan2(v[1], v[0]) - a0) / step) * step;
    const u = [Math.cos(a), Math.sin(a)], along = v[0] * u[0] + v[1] * u[1];
    const off = Math.abs(v[0] * u[1] - v[1] * u[0]), w = size?.w || 0;
    if (L > 1 && along > 1 && off > 1e-6 && off <= Math.max(1, w / 2)) list[n - 1] = [B[0] + u[0] * along, B[1] + u[1] * along];
  }
  // (what connecting it said: a system taken from the line it is drawn from or onto)
  let adopted = null;
  if (!size || !(size.w > 0) || !(size.d > 0)) return fail('Type a size: 16x12, 10Ø or 36x28 FO');
  if (!SYSTEM_IDS.has(sys)) return fail(`A system is ${[...SYSTEM_IDS].join(', ')}`);
  if (z != null && !(Number.isFinite(z) && z >= 6 && z <= 2400)) return fail('Its height is 6" to 200 ft above the floor');
  let id = freeSeq(job, `${sys}-D`);
  let capped = false;
  job.runs.push({ id, sys, pts: list, segs: list.slice(1).map(() => ({ size: { ...size }, z })), start: { k: 'open' }, end: { k: 'open' }, style: null, note: '', ...(z == null ? { zAuto: true } : { fixedZ: true }) });
  orderAfter(job, id, null);
  if (from) {
    // drawn on from a free end: that line keeps its id and takes the new duct
    if (from.run && (from.which === 'start' || from.which === 'end')) {
      const src = runOf(job, from.run);
      const was = src?.[from.which === 'start' ? 'start' : 'end'];
      if (was && !EXTENDS.has(was.k)) return fail(`That end is connected (${ENDWORD[was.k] || was.k}): disconnect it to draw on from it`);
      capped = was?.k === 'cap';
      // (round 7) the line it carries on keeps its wall: drawn on from a double wall line, it is double wall too
      const wall = src?.segs[from.which === 'start' ? 0 : src.segs.length - 1]?.wall;
      if (wall) for (const s of runOf(job, id).segs) s.wall = wall;
      const res = connect(job, { run: from.run, which: from.which }, { run: id, which: 'start' });
      if (!res.ok) return res;
      id = from.run;
    } else {
      const res = connect(job, { run: id, which: 'start' }, from);
      if (!res.ok) return res;
      if (res.why) adopted = res.why;
    }
  }
  // drawn on from a capped end with nothing at its far end: the cap moves out to the new end (as Extend)
  if (capped && !to) { const r = runOf(job, id); r[r.end.k === 'open' ? 'end' : 'start'] = { k: 'cap' }; }
  if (to) {
    const r = runOf(job, id);
    // the far end of what was drawn: the end of the line that holds it (a run turned round to tap: its start)
    const far = r.end.k === 'open' ? 'end' : r.start.k === 'open' ? 'start' : 'end';
    if (to.run && (to.which === 'start' || to.which === 'end') && to.run === id) return fail('A duct cannot connect to itself');
    // ended on a line's free end: that line keeps its id and takes the new duct (unless the duct carried one on)
    const ontoEnd = to.run && (to.which === 'start' || to.which === 'end') && !(from?.run && from.which);
    if (ontoEnd) {
      const o = runOf(job, to.run);
      if (o && !EXTENDS.has(o[to.which].k)) return fail(`${o.id}'s ${to.which} is connected (${ENDWORD[o[to.which].k] || o[to.which].k}): disconnect it first`);
      // (another system: the new duct takes the line's it ends on, as connect does)
      if (o && o.sys !== runOf(job, id).sys) adopted = adoptSystem(job, runOf(job, id), o);
    }
    const res = ontoEnd ? connect(job, { run: to.run, which: to.which }, { run: id, which: far }) : connect(job, { run: id, which: far }, to);
    if (!res.ok) return res;
    if (ontoEnd) id = to.run;
    if (res.why) adopted = adopted ? `${adopted}. ${res.why}` : res.why;
  }
  return done({ made: [id], ...(adopted ? { why: adopted } : {}) });
}
const SYSTEM_IDS = new Set(['SA', 'RA', 'EA', 'OA', 'TA']);

// ───────────────────────────── 0.30: every fitting placed (ADD FITTING's tiles) ─────────────────────────────

/** A duct's free end made as a fitting that ends it (a cap of a kind, a boot, a box, a hood, a plate): a cap in the takeoff's model with its type. */
export function setEndFitting(job, end, type) {
  if (!type || typeof type !== 'string') return fail('Pick a fitting');
  const r = runOf(job, end?.run);
  if (!r) return fail('Pick the duct end');
  const which = end.which === 'start' ? 'start' : 'end';
  if (!EXTENDS.has(r[which].k) && r[which].k !== 'riser' && r[which].k !== 'drop') return fail('That end is connected: disconnect it first');
  r[which] = { k: 'cap', jt: { type, params: {} } };
  return done();
}

/**
 * A drop's bottom and its outlet (round 7: "16X16 SA-AL DOWN TO LOWER LEVEL. PROVIDE 1/2"X1/2" SS MESH SCREEN AT
 * OUTLET (TERMINATE AT BOTTOM OF SLAB)"): bottom - inches above the floor, below 0 through it (null: just over the
 * ceiling, where its air device is); outlet - what its open bottom is made as, an AlmostCAM end type such as
 * screen_frame ('' none). Undefined leaves one as it is.
 */
export function setDropEnd(job, end, { bottom, outlet } = {}) {
  const r = runOf(job, end?.run);
  if (!r) return fail('Pick the drop');
  const which = end.which === 'start' ? 'start' : 'end';
  const e = r[which];
  if (e.k !== 'drop' || e.mount === 'end') return fail('Pick a drop (a duct\'s end turning down)');
  const seg = r.segs[which === 'start' ? 0 : r.segs.length - 1];
  const out = { ...e };
  if (bottom !== undefined) {
    if (bottom === null) delete out.bottom;
    else {
      if (!Number.isFinite(bottom) || bottom < -240) return fail('A drop\'s bottom is a height above the floor, below it a minus: -10" is 10" below the floor');
      const top = (seg?.z ?? Infinity) - (seg?.size?.d ?? 0) / 2;
      if (bottom > top - 1) return fail(`The drop's bottom has to be under its duct (its bottom is ${Math.round(top)}" up)`);
      out.bottom = bottom;
    }
  }
  if (outlet !== undefined) {
    if (!outlet) delete out.jt;
    else {
      if (typeof outlet !== 'string') return fail('Pick what its outlet is made as');
      if (e.grille) return fail(`${e.grille} is on the drop: its outlet is the air device`);
      out.jt = { type: outlet, params: {} };
    }
  }
  r[which] = out;
  return done();
}

/** The ducts at a tee (one of them and every one it names), and the type stored on each of their ends there. */
function teeEnds(job, runId, which) {
  const r = runOf(job, runId);
  const e = r?.[which];
  if (!e || e.k !== 'tee') return [];
  const ids = new Set([r.id, ...(e.with || [])]);
  const out = [];
  for (const id of ids) {
    const o = runOf(job, id);
    if (!o) continue;
    for (const w of ['start', 'end']) if (o[w].k === 'tee' && [...ids].some((x) => x !== id && (o[w].with || []).includes(x))) out.push({ r: o, which: w });
  }
  return out;
}
const putTeeType = (job, runId, which, type, params = {}) => {
  for (const t of teeEnds(job, runId, which)) t.r[t.which] = { ...t.r[t.which], jt: { type, params: { ...params } } };
};

/**
 * A branch on a straight made with a tee (the main cut, one fitting where they meet: a tee), not a tap: side, size,
 * angle as addTee; type: the AlmostCAM tee it is made as. -> { made: [branch, the main's other half] }
 */
export function addTeeJunction(job, ref, point, { side = 1, size = null, angle = 90, length = null, type = null } = {}) {
  const res = addTee(job, ref, point, { side, size, angle, length });
  if (!res.ok) return res;
  const b = res.made[0];
  const t = tapToTee(job, { run: b, which: 'start' });
  if (!t.ok) return t;
  if (type) putTeeType(job, b, 'start', type);
  return done({ made: [b, ...t.made] });
}

/** A cross: two branches off a straight at one point, either side (four ducts at one tee). -> { made } */
export function addCross(job, ref, point, { side = 1, size = null, length = null, type = null } = {}) {
  const res = addTeeJunction(job, ref, point, { side, size, angle: 90, length });
  if (!res.ok) return res;
  const b = runOf(job, res.made[0]);
  const at = b.pts[0], v = sub(b.pts[1], b.pts[0]);
  const id = freeSeq(job, `${b.sys}-B`);
  const others = [b.id, ...(b.start.with || [])];
  job.runs.push({ id, sys: b.sys, pts: [at.slice(), sub(at, v)], segs: [{ size: { ...b.segs[0].size }, z: b.segs[0].z }], start: { k: 'tee', with: others.slice() }, end: { k: 'open' }, style: b.style || null, note: '', zAuto: true });
  orderAfter(job, id, b.id);
  for (const o of others) {
    const r = runOf(job, o);
    for (const w of ['start', 'end']) if (r?.[w].k === 'tee' && len(sub(endPt(r, w), at)) < 1) r[w] = { ...r[w], with: [...(r[w].with || []), id] };
  }
  if (type) putTeeType(job, id, 'start', type);
  return done({ made: [...res.made, id] });
}

/** A leg's size when nothing was typed: half a rectangle's width (same depth), a round of about half its area. */
export function legSize(s) {
  if (s.shape === 'round') { const dd = Math.max(4, Math.round((s.w / Math.SQRT2) / 2) * 2); return { shape: 'round', w: dd, d: dd }; }
  return { ...s, w: Math.max(4, Math.round(s.w / 2)) };
}

/**
 * A duct's free end split into legs (pants, a Y, a three-way): legs 2 (each `angle` off the duct, turned away from each
 * other) or 3 (one carries straight on), each a short stub with an open end to draw on from. -> { made: leg ids }
 */
export function addSplit(job, end, { legs = 2, angle = 45, size = null, length = null, type = null } = {}) {
  const r = runOf(job, end?.run);
  if (!r) return fail('Pick the duct end');
  const which = end.which === 'start' ? 'start' : 'end';
  if (!EXTENDS.has(r[which].k)) return fail('A split goes on a capped or open end: disconnect the end first');
  if (legs !== 2 && legs !== 3) return fail('A split has two legs or three');
  if (!(angle >= 15 && angle <= 90)) return fail('A leg leaves at 15° to 90°');
  const s = which === 'start' ? r.segs[0] : r.segs[r.segs.length - 1];
  const sz = size || legSize(s.size);
  if (!(sz.w > 0 && sz.d > 0)) return fail('Type a size: 16x12, 10Ø or 36x28 FO');
  const L = length ?? Math.max(18, Math.round(sz.w + s.size.w / 2 + 6));
  if (!(L >= 1 && L <= MAX_IN)) return fail('A leg is 1 to 120,000 inches (10,000 ft) long');
  const P = endPt(r, which), d = outDir(r, which);
  const turns = legs === 2 ? [angle, -angle] : [angle, 0, -angle];
  const ids = [];
  for (const deg of turns) {
    const a = (deg * Math.PI) / 180;
    const nd = [d[0] * Math.cos(a) - d[1] * Math.sin(a), d[0] * Math.sin(a) + d[1] * Math.cos(a)];
    const id = freeSeq(job, `${r.sys}-B`);
    const z = s.z != null ? s.z + (s.size.d - sz.d) / 2 : null;
    job.runs.push({ id, sys: r.sys, pts: [P.slice(), add(P, mul(nd, L))], segs: [{ size: { ...sz }, z }], start: { k: 'tee', with: [] }, end: { k: 'open' }, style: r.style || null, note: '', zAuto: true });
    orderAfter(job, id, ids.at(-1) || r.id);
    ids.push(id);
  }
  r[which] = { k: 'tee', with: ids.slice() };
  for (const id of ids) runOf(job, id).start.with = [r.id, ...ids.filter((x) => x !== id)];
  if (type) putTeeType(job, r.id, which, type);
  return done({ made: ids });
}

/** The AlmostCAM fitting a tee is made as (PROPERTIES > Type on a tee): kept on every duct end at it. */
export function setTeeType(job, ref, type, { params = {} } = {}) {
  const r = runOf(job, ref?.run);
  const which = ref?.which === 'start' ? 'start' : 'end';
  if (!r || r[which]?.k !== 'tee') return fail('Pick a tee');
  if (!type || typeof type !== 'string') return fail('Pick a fitting');
  putTeeType(job, r.id, which, type, params);
  return done();
}

// ───────────────────────────── 0.30.1: any fitting on any duct (the shape changed for it) ─────────────────────────────

const ROOM_IN = 24;   // the straight a transition from one shape to another is given

/**
 * A duct's free end made another size or shape for the fitting going on it (every fitting and duct type): a
 * transition `room` back from the end, the duct from there to the end `size`. -> { ok }
 */
export function adaptEnd(job, end, size, { room = ROOM_IN } = {}) {
  const r = runOf(job, end?.run);
  if (!r) return fail('Pick the duct end');
  const which = end.which === 'start' ? 'start' : 'end';
  const n = r.pts.length;
  const P = endPt(r, which), Q = which === 'end' ? r.pts[n - 2] : r.pts[1];
  const L = len(sub(Q, P));
  // (it stops short of what is on the duct already: a damper, a tap, a runout)
  const seg = which === 'end' ? n - 2 : 0;
  const near = onStretch(job, r, seg).map((x) => ({ ...x, from: which === 'end' ? L - x.s : x.s })).filter((x) => x.from - x.half < room + 2).sort((p, q) => p.from - q.from)[0];
  const d = Math.min(room, L - 2, near ? near.from - near.half - 2 : Infinity);
  if (d < 6) return fail(near ? `${near.what} is too near ${r.id}'s end for the transition to ${sizeText(size)}: move it, or pick a fitting for this duct` : `${r.id}'s straight at that end is too short for the transition to ${sizeText(size)}`);
  const point = add(P, mul(unit(sub(Q, P)), d));
  if (which === 'end') return addTransition(job, { run: r.id, kind: 'straight', seg: n - 2 }, point, size);
  // the start: the duct up to the transition takes the size, the rest keeps its own
  const was = { ...r.segs[0].size };
  const rs = resize(job, { run: r.id, kind: 'straight', seg: 0 }, size);
  if (!rs.ok) return rs;
  const c = closestOnRun(r, point);
  return addTransition(job, { run: r.id, kind: 'straight', seg: c.seg }, point, was);
}

/**
 * A straight made another size or shape around `point` for a fitting there: a transition `half` before it and one back
 * to the duct's own size `half` after it. -> { ok, ref (the straight the fitting goes on), point }
 */
export function adaptAround(job, ref, point, size, half) {
  const r = runOf(job, ref?.run);
  if (!r || (ref.kind !== 'straight' && ref.kind !== 'joint')) return fail('Click on a straight');
  const c = closestOnRun(r, point);
  const A = r.pts[c.seg], B = r.pts[c.seg + 1];
  const u = unit(sub(B, A)), L = len(sub(B, A)), s0 = len(sub(c.at, A));
  if (s0 - half < 2 || s0 + half > L - 2) return fail(`Not enough straight here: ${Math.ceil(2 * half + 4)}" of it is needed for the transitions to ${sizeText(size)} and back`);
  const inWay = onStretch(job, r, c.seg).find((x) => x.s + x.half > s0 - half - 2 && x.s - x.half < s0 + half + 2);
  if (inWay) return fail(`${inWay.what} is in the way of the transitions to ${sizeText(size)} and back: click further from it`);
  const was = { ...r.segs[c.seg].size };
  const at = c.at.slice(0, 2);
  let t = addTransition(job, { run: r.id, kind: 'straight', seg: c.seg }, add(A, mul(u, s0 - half)), size);
  if (!t.ok) return t;
  const p2 = add(A, mul(u, s0 + half));
  t = addTransition(job, { run: r.id, kind: 'straight', seg: closestOnRun(r, p2).seg }, p2, was);
  if (!t.ok) return t;
  return done({ ref: { run: r.id, kind: 'straight', seg: closestOnRun(r, at).seg }, point: at });
}

/** What sits on one straight of a run: [{ s (inches along it), half (its half length), what }]. */
function onStretch(job, r, seg) {
  const A = r.pts[seg], B = r.pts[seg + 1], L = len(sub(B, A));
  return attachments(job).filter((a) => a.on === r.id && a.seg === seg).map((a) => {
    const what = a.type === 'acc' ? `${r.id}'s ${String(a.obj.type || 'accessory').replace(/_/g, ' ')}` : a.type === 'tap' ? `${a.run}'s tap` : a.type === 'feed' ? `${a.tag}'s runout` : 'a grille\'s collar';
    return { s: a.t * L, half: a.type === 'acc' ? (a.obj.len || 12) / 2 : 6, what };
  });
}

/**
 * (0.104.0) The job's air for Pressure Drop and the friction check: altitude (feet) and air temperature (degrees F); null
 * or '' clears one (blank = standard air), undefined leaves it. winterOutdoorF / indoorF are Make-Up Air's heating numbers.
 */
export function setAir(job, { altitudeFt, tempF, winterOutdoorF, indoorF } = {}) {
  const set = { altitudeFt: [altitudeFt, -2000, 30000, 'An altitude from -2,000 to 30,000 ft'], tempF: [tempF, -60, 250, 'An air temperature from -60 to 250 degrees F'], winterOutdoorF: [winterOutdoorF, -60, 130, 'A winter outdoor temperature from -60 to 130 degrees F'], indoorF: [indoorF, 30, 100, 'An indoor temperature from 30 to 100 degrees F'] };
  for (const [v, lo, hi, msg] of Object.values(set)) if (v != null && !(Number.isFinite(v) && v >= lo && v <= hi)) return fail(msg);
  const a = { ...(job.air || {}) };
  for (const [k, [v]] of Object.entries(set)) { if (v === undefined) continue; if (v == null) delete a[k]; else a[k] = v; }
  if (Object.keys(a).length) job.air = a; else delete job.air;
  return done();
}

/** (0.104.0) How Pressure Drop takes fitting losses: 'formulas' or 'rounded'; null clears (the rounded values, as before). */
export function setPressure(job, { fittings } = {}) {
  if (fittings != null && fittings !== 'formulas' && fittings !== 'rounded') return fail('Fittings: formulas or rounded');
  if (fittings == null) delete job.pressure; else job.pressure = { ...(job.pressure || {}), fittings };
  return done();
}

/**
 * (0.104.0) Make-Up Air's zones: a named group of the takeoff's room numbers (makeupPct: the make-up as a percent of the
 * exhaust, blank = balanced). setZone adds the zone, or changes the one with that id (`id` given); deleteZone takes it out.
 */
export function setZone(job, { id = null, name, rooms, makeupPct } = {}) {
  const list = [...(job.zones || [])];
  const at = id != null ? list.findIndex((z) => z.id === id) : -1;
  if (id != null && at < 0) return fail(`No zone ${id}`);
  const was = at >= 0 ? list[at] : null;
  const nm = name !== undefined ? String(name ?? '').trim() : was?.name || '';
  if (!nm) return fail('A zone needs a name');
  const rs = rooms !== undefined ? (Array.isArray(rooms) ? rooms : String(rooms ?? '').split(/[;,]/)).map((x) => String(x).trim().toUpperCase()).filter(Boolean) : was?.rooms || [];
  if (!rs.length) return fail('A zone needs at least one room number');
  const known = new Set((job.rooms || []).map((r) => String(r.number).trim().toUpperCase()));
  const unknown = rs.filter((r) => !known.has(r));
  if (unknown.length) return fail(`Rooms the takeoff does not have: ${unknown.slice(0, 8).join(', ')}`);
  let pct = was?.makeupPct;
  if (makeupPct !== undefined) {
    if (makeupPct === null || makeupPct === '') pct = undefined;
    else if (Number.isFinite(makeupPct) && makeupPct >= 0 && makeupPct <= 1000) pct = makeupPct;
    else return fail('Make-up as a percent of the exhaust: 0 to 1000 (100 = balanced), or blank');
  }
  if (list.some((z, i) => i !== at && z.name.toLowerCase() === nm.toLowerCase())) return fail(`There is a zone named ${nm} already`);
  const zid = was?.id || nm.slice(0, 30);
  if (!was && list.some((z) => z.id === zid)) return fail(`There is a zone named ${nm} already`);
  const z = { id: zid, name: nm.slice(0, 60), rooms: [...new Set(rs)], ...(pct != null ? { makeupPct: pct } : {}) };
  if (at >= 0) list[at] = z; else list.push(z);
  job.zones = list;
  return done({ zone: z.id });
}
export function deleteZone(job, id) {
  const list = (job.zones || []).filter((z) => z.id !== id);
  if (list.length === (job.zones || []).length) return fail(`No zone ${id}`);
  if (list.length) job.zones = list; else delete job.zones;
  return done();
}

/** (0.104.0) Replace every zone at once (the AI's `zones`): [{ name, rooms, makeup_pct }]; [] takes them all out. */
export function setZones(job, list) {
  if (!Array.isArray(list)) return fail('zones: a list of { name, rooms, makeup_pct }');
  delete job.zones;
  for (const z of list) {
    if (!z || typeof z !== 'object') return fail('zones: each is { name, rooms, makeup_pct }');
    const r = setZone(job, { name: z.name, rooms: z.rooms, makeupPct: z.makeup_pct === undefined ? undefined : z.makeup_pct });
    if (!r.ok) return fail(`${z.name || 'A zone'}: ${r.why}`);
  }
  return done();
}


// ───────────────────────────── rooms from the building (0.105.0) ─────────────────────────────

/**
 * BUILDING > SEND > Use Rooms in Takeoff: the building's rooms (number, name, outline in the takeoff's inches, ceiling height
 * above the floor or null) into the job's rooms, merged by number: a room the takeoff has takes the outline, the name and the
 * ceiling (it keeps its own tag point and what the engine read); the others are added. -> { matched, added, total }.
 */
export function setBuildingRooms(job, rooms) {
  if (!Array.isArray(rooms) || !rooms.length) return fail('The building has no rooms to use');
  const key = (v) => String(v ?? '').trim().toUpperCase();
  const at = new Map(job.rooms.map((r, i) => [key(r.number), i]));
  let matched = 0, added = 0;
  for (const b of rooms) {
    const f = { poly: b.poly.map((p) => [p[0], p[1]]), fromBuilding: true, ...(b.ceiling > 0 ? { ceiling: b.ceiling } : {}), ...(b.area ? { area: b.area } : {}) };
    const i = at.get(key(b.number));
    if (i != null) {
      const r = job.rooms[i];
      Object.assign(r, f, b.name ? { name: b.name } : {});
      if (!(b.ceiling > 0)) delete r.ceiling;
      matched++;
    } else {
      job.rooms.push({ number: String(b.number).trim(), name: b.name || '', xy: b.xy ? [b.xy[0], b.xy[1]] : null, ...f });
      added++;
    }
  }
  return done({ matched, added, total: rooms.length });
}

// ───────────────────────────── rated walls (0.104.0) ─────────────────────────────

/**
 * A rated wall marked on the sheet (CHECK > COORDINATE > Mark Rated Wall…): its line a to b (the takeoff's inches), the rating
 * ("1 HR", "90 min"; any text counts as rated), what kind (fire | smoke | both), the thickness t and the heights z0 / z1
 * (inches; blank = 6 in thick (Standards), floor to the structure). -> { wall: its id }.
 */
export function addRatedWall(job, { a, b, rating, kind = 'fire', t, z0, z1, id } = {}) {
  const pt = (p) => Array.isArray(p) && p.length >= 2 && p.slice(0, 2).every((x) => Number.isFinite(+x));
  if (!pt(a) || !pt(b)) return fail('A wall needs its two ends on the sheet');
  if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1) return fail('The wall\'s two ends are less than an inch apart');
  const list = [...(job.ratedWalls || [])];
  let wid = id != null ? String(id).trim().slice(0, 30) : '';
  if (!wid) { let n = list.length + 1; while (list.some((w) => w.id === `W${n}`)) n++; wid = `W${n}`; }
  if (list.some((w) => w.id === wid)) return fail(`There is a wall ${wid} already`);
  const made = ratedWallFields({ kind, rating, t, z0, z1 });
  if (!made.ok) return made;
  list.push({ id: wid, a: [+a[0], +a[1]], b: [+b[0], +b[1]], ...made.fields });
  job.ratedWalls = ratedWallsOf(list);
  return done({ wall: wid });
}
function ratedWallFields({ kind, rating, t, z0, z1 }, was = null) {
  const k = kind === undefined ? was?.kind || 'fire' : kind;
  if (k !== 'fire' && k !== 'smoke' && k !== 'both') return fail('A wall is a fire wall, a smoke barrier or both (fire | smoke | both)');
  const r = rating === undefined ? was?.rating ?? '' : String(rating ?? '').trim();
  if (r && !parseRating(r, k === 'smoke' ? 'smoke barrier' : 'fire wall')) return fail(`"${r}" is no rating: write it as 1 HR, 90 min ... (blank = rated, rating not given)`);
  const out = { rating: r, kind: k };
  const num = (v, name, lo, hi, was0) => {
    if (v === undefined) return was0 === undefined ? undefined : was0;
    if (v === null || v === '') return undefined;
    const n = +v;
    if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`${name}: ${lo} to ${hi} inches`);
    return n;
  };
  try {
    const tt = num(t, 'The thickness', 0.5, 120, was?.t), a0 = num(z0, 'The bottom', -240, 1200, was?.z0), a1 = num(z1, 'The top', -240, 1200, was?.z1);
    if (tt !== undefined) out.t = tt;
    if (a0 !== undefined) out.z0 = a0;
    if (a1 !== undefined) out.z1 = a1;
    if (a0 !== undefined && a1 !== undefined && a1 <= a0) return fail('The wall\'s top has to be above its bottom');
  } catch (err) { return fail(err.message); }
  return { ok: true, fields: out };
}
export function editRatedWall(job, id, patch = {}) {
  const list = [...(job.ratedWalls || [])];
  const at = list.findIndex((w) => w.id === id);
  if (at < 0) return fail(`No rated wall ${id}`);
  const was = list[at];
  const made = ratedWallFields(patch, was);
  if (!made.ok) return made;
  const a = patch.a !== undefined ? patch.a : was.a, b = patch.b !== undefined ? patch.b : was.b;
  if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1) return fail('The wall\'s two ends are less than an inch apart');
  list[at] = { id, a: [+a[0], +a[1]], b: [+b[0], +b[1]], ...(was.shown === false ? { shown: false } : {}), ...made.fields };
  job.ratedWalls = ratedWallsOf(list);
  return done({ wall: id });
}
export function deleteRatedWall(job, id) {
  const list = (job.ratedWalls || []).filter((w) => w.id !== id);
  if (list.length === (job.ratedWalls || []).length) return fail(`No rated wall ${id}`);
  if (list.length) job.ratedWalls = list; else delete job.ratedWalls;
  return done();
}

/** Add Fire Damper on a Rated walls row: the damper its `fix` names, in its line at the wall (one accessory). */
export function addDamperAt(job, fix) {
  if (!fix || fix.refuse) return fail(fix?.refuse || 'There is nothing to fix here');
  if (fix.do !== 'addDamper') return fail('This row has no fix');
  return addAccessory(job, { run: fix.run, kind: 'straight' }, fix.xy, fix.type, null);
}

/** (0.104.0) Show or put away a hand-marked wall in the 3D view (its eye in the browser); the check still counts it. */
export function setRatedWallShown(job, id, shown) {
  const w = (job.ratedWalls || []).find((x) => x.id === id);
  if (!w) return fail(`No rated wall ${id}`);
  if (shown) delete w.shown; else w.shown = false;
  return done({ wall: id });
}

/** (0.104.0) Replace every rated wall marked by hand (the AI's `walls`): [{ id?, a, b, rating, kind, thickness_in, bottom_in, top_in }]; [] takes them all out. */
export function setRatedWalls(job, list) {
  if (!Array.isArray(list)) return fail('walls: a list of { a, b, rating, kind }');
  delete job.ratedWalls;
  for (const w of list) {
    if (!w || typeof w !== 'object') return fail('walls: each is { a: [x, y], b: [x, y], rating, kind }');
    const r = addRatedWall(job, { id: w.id, a: w.a, b: w.b, rating: w.rating, kind: w.kind ?? 'fire', t: w.thickness_in, z0: w.bottom_in, z1: w.top_in });
    if (!r.ok) return fail(`${w.id || 'A wall'}: ${r.why}`);
  }
  return done();
}

// the edits that move points, with their anchored ends settled (see anchorSnap)
export const move = settled(moveRaw);
export function shiftStraight(job, ref, v) {
  const snap = anchorSnap(job);
  const r = runOf(job, ref?.run);
  const res = shiftStraightRaw(job, ref, v);
  if (!r || res.ok === false) return res;
  const n = r.pts.length, first = r.pts[0];
  settle(job, snap, { grilles: 'pin', boxes: true });
  // (the ends put back at what they are joined to are vertices before / after it: the straight's index is one more)
  const pinned = r.pts.length - n;
  if (pinned > 0) {
    const atStart = r.pts[0] !== first;
    const both = pinned === 2;
    return { ...res, before: (res.before || 0) + (atStart || both ? 1 : 0), after: (res.after || 0) + (!atStart || both ? 1 : 0) };
  }
  return res;
}
export const rotate = settled(rotateRaw, { boxes: true });
const carryAfter = settled(carryAfterRaw);
