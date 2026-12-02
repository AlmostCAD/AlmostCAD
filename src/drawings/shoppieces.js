// The shop drawing's pieces (0.65.0, the second update of the shop drawing round: duct labels; pure, Node-tested): what
// the shop makes of the takeoff, piece by piece in air-flow order, with what its labels say - its number, its length,
// its size and heights, its fitting's words - and where on the plan they belong (ductlabels.js places them).
//
//   shopPieces(model, job, { standards }) -> [{ id, mid: model id, kind, word, fab, key, run, sys, a, b, at, dir, half, out,
//       len, size, sizeB, top, bottom, vertical, up, vword, rank }]
//     kind: 'straight' (one cut between joints, cuts.js) | 'riser' (a cut of a riser or a drop, seen end on) | 'elbow' |
//       'transition' | 'offset' | 'tee' | 'cap' | 'collar' | 'accessory' | 'devcol' (an air device's collar on its duct)
//     fab: AlmostCAM makes it (it gets a number); bought dampers, a straight too short to cut on its own and a line left
//       out of the takeoff do not; at: the plan point its labels belong to (the centreline at its middle); dir: the way it
//       runs in plan; half: from `at` to its side; out: an elbow's heel side; top / bottom: inches above the floor;
//       vword: TU 6 / TD 6 (an offset up or down), FT / FB / CL (a transition flat on top, on the bottom, centred)
//   shopParts(model, job) -> [{ key, kind: 'device' | 'vav' | 'unit', at, hx, hy, lines: [text...] }]   what is labelled
//       beside it: an air device its type, neck and airflow; a VAV box and a unit their tag
//   numberSheets(pieces, sheets, stored) -> { [sheetId]: { [pieceId]: n } }   numbers restart at 1 on each sheet;
//       sheets [{ id, boxes: [[x0, y0, x1, y1] | null] }] in order (null: an uncropped plan, the whole
//       job); a piece is numbered on the first sheet whose plan holds its middle; a number stored stays (kept through
//       edits), a new piece takes the next after the sheet's highest, in air-flow order
//   sizeWords(size) -> '24x14', '10ø', '30x12ø' (flat oval written with ø, as shop drawing sets write it)
//   inchWords(v) -> '59"', '32 1/2"'      heightWords(v) -> `10'-4"`
import { v3, arcPoints, closestOnRun, buildModel } from '../takeoff/geometry.js';
import { cutLengths, jointLength, modelPieceIds, SHORTEST_CUT } from '../takeoff/cuts.js';
import { orderKeys } from '../takeoff/engine.js';
import { boxAtEnd, boxAtStart } from '../takeoff/job.js';
import { VOLUME_DAMPERS } from '../takeoff/accessories.js';
import { BOUGHT, fittingSpec } from '../duct/jdfittings.js';

export const DEVICE_COLLAR = 'devcol';

const P2 = (v) => [v[0], v[1]];
const sub2 = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len2 = (a) => Math.hypot(a[0], a[1]);
const unit2 = (a) => { const l = len2(a); return l > 1e-9 ? [a[0] / l, a[1] / l] : null; };
const mid2 = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const dep = (s) => (s?.shape === 'round' ? s.w : (s?.d || s?.w || 0));
const r16 = (v) => Math.round(v * 16) / 16;

// ───────────────────────────── words ─────────────────────────────

const FRACS = { 1: '1/16', 2: '1/8', 3: '3/16', 4: '1/4', 5: '5/16', 6: '3/8', 7: '7/16', 8: '1/2', 9: '9/16', 10: '5/8', 11: '11/16', 12: '3/4', 13: '13/16', 14: '7/8', 15: '15/16' };
/** A number of inches to the 16th, as the shop writes it: 12, 12 1/2. */
function num16(v) {
  const t = Math.round(Math.abs(v) * 16);
  const whole = Math.floor(t / 16), f = t % 16;
  const s = f ? (whole ? `${whole} ${FRACS[f]}` : FRACS[f]) : String(whole);
  return v < 0 && t ? `-${s}` : s;
}
/** A size as the sheet writes it (see the header). */
export function sizeWords(s) {
  if (!s || !(s.w > 0)) return '';
  if (s.shape === 'round') return `${num16(s.w)}ø`;
  if (s.shape === 'oval') return `${num16(s.w)}x${num16(s.d)}ø`;
  return `${num16(s.w)}x${num16(s.d)}`;
}
/** A length in inches with the inch mark: 59", 32 1/2". */
export const inchWords = (v) => `${num16(v)}"`;
/** A height in feet and inches to the half inch: 10'-4", 9'-2 1/2". */
export function heightWords(v) {
  const t = Math.round(v * 2) / 2;
  const neg = t < 0, a = Math.abs(t);
  const ft = Math.floor(a / 12 + 1e-9), inch = a - ft * 12;
  return `${neg ? '-' : ''}${ft}'-${num16(inch)}"`;
}

/** What an accessory is called on the sheet. */
function accessoryWord(p, job) {
  const t = p.type;
  if (VOLUME_DAMPERS.has(t)) return 'VD';
  if (BOUGHT[t]) return BOUGHT[t].mark;
  if (/access|door/.test(t)) return 'AD';
  if (t === 'flex_section') return 'FLEX CONN';
  if (t === 'straight_splitter') return 'SPLITTER';
  if (t === 'trunking_rising_branch') {
    const r = job?.runs?.find((x) => x.id === p.run);
    return r?.acc?.[p.acc]?.down ? 'TEE DN' : 'TEE UP';
  }
  return fittingSpec(t)?.mark || '';
}

/** The vertical words of a transition or an offset (see the header): '' when its top and bottom run through. */
function verticalWord(sa, sb, za, zb) {
  const same = sa && sb && sa.shape === sb.shape && Math.abs(sa.w - sb.w) < 0.01 && Math.abs(dep(sa) - dep(sb)) < 0.01;
  const ta = za + dep(sa) / 2, tb = zb + dep(sb) / 2, ba = za - dep(sa) / 2, bb = zb - dep(sb) / 2;
  if (same) {
    const rise = r16(zb - za);
    return Math.abs(rise) >= 0.25 ? `${rise > 0 ? 'TU' : 'TD'}${num16(Math.abs(rise))}` : '';
  }
  const flatTop = Math.abs(ta - tb) < 0.25, flatBot = Math.abs(ba - bb) < 0.25;
  if (flatTop && flatBot) return '';
  if (flatTop) return 'FT';
  if (flatBot) return 'FB';
  if (Math.abs(za - zb) < 0.25) return 'CL';
  const drop = r16(tb - ta);
  return `${drop > 0 ? 'TU' : 'TD'}${num16(Math.abs(drop))}`;
}

// ───────────────────────────── pieces ─────────────────────────────

/** Where on its line each plan point falls, inches from the line's start (the order its pieces are made in). */
function stationOf(model, run, p) {
  const geo = model.runGeo?.get?.(run);
  if (!geo?.pts?.length) return 0;
  const c = closestOnRun({ pts: geo.pts }, p);
  if (!c) return 0;
  let s = 0;
  for (let i = 0; i < c.seg; i++) s += Math.hypot(geo.pts[i + 1][0] - geo.pts[i][0], geo.pts[i + 1][1] - geo.pts[i][1]);
  const a = geo.pts[c.seg], b = geo.pts[c.seg + 1] || a;
  return s + c.t * Math.hypot(b[0] - a[0], b[1] - a[1]);
}

/**
 * The order the shop numbers its lines in (air-flow order): a main from where its air comes, all of it, then its branches
 * in the order they leave it (each the same way, its own branches after it); a box's outlet after the duct into it; an
 * air device's runout a branch where it leaves its line. A line that only a branch's far end runs into (a header fed
 * by a branch) goes on from that branch's end; a line the takeoff left open against another line of its system (a drop
 * off a header's end, not tied) is that line's branch where it meets it. Lines tied to nothing else (a unit's mains, two
 * lines meeting at a tee) in the takeoff's own reading order. -> Map(line id or device key -> rank)
 */
function flowOrder(job, model) {
  const runs = new Map((job?.runs || []).map((r) => [r.id, r]));
  const read = new Map(orderKeys(job).map((k, i) => [k, i]));
  const kids = new Map();
  const parent = new Map();
  const add = (up, id, st) => { if (!kids.has(up)) kids.set(up, []); kids.get(up).push({ id, st }); parent.set(id, up); };
  // (is `id` the line `anc` or one of its branches, however deep: tying `anc` under it would make a ring)
  const under = (id, anc) => { for (let x = id, k = 0; x != null && k <= runs.size; x = parent.get(x), k++) if (x === anc) return true; return false; };
  const placed = new Set();
  for (const r of job?.runs || []) {
    if (r.start?.k === 'tap' && runs.has(r.start.on) && r.start.on !== r.id) { add(r.start.on, r.id, stationOf(model, r.start.on, r.pts[0])); placed.add(r.id); continue; }
    if (r.start?.k === 'vav_out') {
      const tag = boxAtStart(job, r);
      const inl = (job.runs || []).find((x) => x.id !== r.id && x.end?.k === 'vav_in' && boxAtEnd(job, x) === tag);
      if (inl) { add(inl.id, r.id, Infinity); placed.add(r.id); continue; }
    }
    if (r.end?.k === 'tap' && runs.has(r.end.on) && r.end.on !== r.id) { add(r.end.on, r.id, stationOf(model, r.end.on, r.pts[r.pts.length - 1])); placed.add(r.id); }
  }
  // a branch whose air comes in at its start and whose far end taps a line nothing else feeds (a header): that line goes
  // on from the branch's end (it was numbered on its own, after the drops off it)
  for (const r of job?.runs || []) {
    const fedAtStart = (r.start?.k === 'tap' || r.start?.k === 'vav_out') && placed.has(r.id);
    if (!fedAtStart || r.end?.k !== 'tap') continue;
    const y = runs.get(r.end.on);
    if (!y || y === r || placed.has(y.id) || under(r.id, y.id)) continue;
    add(r.id, y.id, Infinity); placed.add(y.id);
  }
  // a line still tied to nothing whose open start (else its open end) lies on another line of its system: that line's
  // branch where it meets it (a drop off a header's end the takeoff did not tie)
  const halfAt = (o, seg) => {
    const segs = o.segs || [];
    const s = segs.length === (model.runGeo?.get?.(o.id)?.pts?.length || 0) - 1 ? segs[seg]?.size : null;
    return (s ? s.w : Math.max(0, ...segs.map((g) => g.size?.w || 0))) / 2;
  };
  const meets = (r, p) => {
    let best = null;
    for (const o of job?.runs || []) {
      if (o === r || (o.sys || '') !== (r.sys || '')) continue;
      const geo = model.runGeo?.get?.(o.id);
      if (!geo?.pts || geo.pts.length < 2) continue;
      const c = closestOnRun({ pts: geo.pts }, p);
      if (c && c.dist <= halfAt(o, c.seg) + 3 && (!best || c.dist < best.dist)) best = { o, dist: c.dist };
    }
    return best?.o || null;
  };
  for (const r of job?.runs || []) {
    if (placed.has(r.id) || !r.pts?.length) continue;
    for (const which of ['start', 'end']) {
      if (r[which]?.k && r[which].k !== 'open') continue;
      const p = which === 'start' ? r.pts[0] : r.pts[r.pts.length - 1];
      const o = meets(r, p);
      if (!o || under(o.id, r.id)) continue;
      add(o.id, r.id, stationOf(model, o.id, p)); placed.add(r.id);
      break;
    }
  }
  // the air devices' runouts and collars: a branch of the line they leave
  const devKeys = new Set();
  for (const p of model.pieces || []) {
    if (!p.run || !p.key || p.key === `run:${p.run}` || devKeys.has(p.key) || !/^terminal:/.test(p.key)) continue;
    devKeys.add(p.key);
    add(p.run, p.key, stationOf(model, p.run, P2(p.at || p.a || [0, 0])));
  }
  const rank = new Map();
  let n = 0;
  const visit = (id) => {
    if (rank.has(id)) return;
    rank.set(id, n++);
    for (const k of (kids.get(id) || []).sort((a, b) => a.st - b.st)) visit(k.id);
  };
  const roots = (job?.runs || []).filter((r) => !placed.has(r.id)).sort((a, b) => (read.get(`run:${a.id}`) ?? 1e9) - (read.get(`run:${b.id}`) ?? 1e9));
  for (const r of roots) visit(r.id);
  for (const r of job?.runs || []) visit(r.id); // (a ring of taps: what is left)
  return rank;
}

/** The shop's pieces of the takeoff model (see the header). */
export function shopPieces(model, job, { standards = {} } = {}) {
  const ids = modelPieceIds(model);
  const joint = jointLength(job, standards);
  const flow = flowOrder(job, model);
  const unitOf = (p) => (/^terminal:/.test(p.key || '') && flow.has(p.key) ? p.key : p.run);
  const leftOut = new Set((job?.runs || []).filter((r) => r.leftOut).map((r) => r.id));
  const out = [];
  const push = (q, p, i, extra = {}) => {
    const at = q.at;
    out.push({
      id: q.id, mid: ids[i], kind: q.kind, word: q.word || '', fab: q.fab !== false && !leftOut.has(p.run), key: p.key || '', run: p.run || '', sys: p.sys || '',
      a: q.a || at, b: q.b || at, at, dir: q.dir || [1, 0], half: q.half ?? ((p.size?.w || 0) / 2), out: q.out || null, len: q.len ?? null,
      size: q.size || p.size || null, sizeB: q.sizeB || null, top: q.top ?? null, bottom: q.bottom ?? null, vertical: !!q.vertical, up: q.up ?? null,
      vword: q.vword || '', leftOut: leftOut.has(p.run), rank: [flow.get(unitOf(p)) ?? 1e9, stationOf(model, p.run, at), i, q.k ?? 0], ...extra,
    });
  };
  model.pieces.forEach((p, i) => {
    const s = p.size;
    if (p.kind === 'joint' || !s) return;
    if (p.kind === 'straight') {
      const L3 = v3.dist(p.a, p.b) - (p.stub || 0);
      const plan = len2(sub2(P2(p.b), P2(p.a)));
      const cuts = cutLengths(L3, joint);
      if (!cuts.length) return;
      const tooShort = cuts.length === 1 && cuts[0] < SHORTEST_CUT;
      if (plan < 0.5) {
        // a riser or a drop seen end on: its cuts one above the other at its spot
        cuts.forEach((L, k) => push({ id: `${ids[i]}@${k}`, kind: 'riser', word: 'ST', at: P2(p.a), len: L, half: Math.max(s.w, dep(s)) / 2, vertical: true, up: !(p.drop || p.down), fab: !tooShort, k }, p, i));
        return;
      }
      const dir = unit2(sub2(P2(p.b), P2(p.a))) || [1, 0];
      const total = cuts.reduce((x, y) => x + y, 0) || 1;
      let u = 0;
      cuts.forEach((L, k) => {
        const t0 = u / total, t1 = (u + L) / total;
        u += L;
        const a = v3.lerp(p.a, p.b, t0), b = v3.lerp(p.a, p.b, t1);
        const zc = (a[2] + b[2]) / 2;
        push({ id: `${ids[i]}@${k}`, kind: 'straight', word: 'ST', a: P2(a), b: P2(b), at: mid2(P2(a), P2(b)), dir, len: L, half: s.w / 2, top: zc + dep(s) / 2, bottom: zc - dep(s) / 2, fab: !tooShort, k }, p, i);
      });
      return;
    }
    if (p.kind === 'elbow') {
      if (!p.mitered) {
        const pts = arcPoints(p, 2);
        const level = Math.abs(p.axis[2]) > 0.7;
        const at = P2(level ? pts[1] : p.start);
        const dir = unit2(sub2(P2(pts[2]), P2(pts[0]))) || unit2(sub2(P2(p.at), P2(p.start))) || [1, 0];
        const out1 = level ? unit2(sub2(P2(pts[1]), P2(p.center))) : null;
        // a level rectangular radius elbow's throat radius (his shop's sets write 4"R), the one AlmostCAM is sent
        // (jductcam.js elbowItem: the model's when it leaves more than an inch, else AlmostCAM's own - then no word)
        const rword = level && s.shape === 'rect' && p.R > s.w / 2 + 1 ? `${num16(Math.round((p.R - s.w / 2) * 8) / 8)}"R` : '';
        push({ id: ids[i], kind: 'elbow', word: 'EL', at, dir, out: out1, half: s.w / 2, top: (level ? pts[1][2] : p.start[2]) + dep(s) / 2, bottom: (level ? pts[1][2] : p.start[2]) - dep(s) / 2, vword: rword }, p, i);
      } else {
        const hA = Math.abs(p.dirA[2]) < 0.5, hB = Math.abs(p.dirB[2]) < 0.5;
        const a = unit2(P2(p.dirA)), b = unit2(P2(p.dirB));
        const dir = hA && hB ? (unit2([a[0] + b[0], a[1] + b[1]]) || a) : (hA ? a : b) || [1, 0];
        const heel = hA && hB ? unit2([a[0] - b[0], a[1] - b[1]]) : null;
        push({ id: ids[i], kind: 'elbow', word: 'EL', at: P2(p.at), dir, out: heel, half: s.w / 2, top: p.at[2] + dep(s) / 2, bottom: p.at[2] - dep(s) / 2 }, p, i);
      }
      return;
    }
    if (p.kind === 'transition') {
      const sa = p.sizeA || s, sb = p.sizeB || s;
      const plan = len2(sub2(P2(p.b), P2(p.a)));
      const same = sa.shape === sb.shape && Math.abs(sa.w - sb.w) < 0.01 && Math.abs(dep(sa) - dep(sb)) < 0.01;
      const vertical = !!p.riser || plan < 0.5;
      const dir = unit2(sub2(P2(p.b), P2(p.a))) || (p.axis ? unit2(P2(p.axis)) : null) || [1, 0];
      push({
        id: ids[i], kind: same ? 'offset' : 'transition', word: same ? 'OF' : 'TR', a: P2(p.a), b: P2(p.b), at: mid2(P2(p.a), P2(p.b)), dir, len: p.length ?? null,
        half: Math.max(sa.w, sb.w) / 2, size: sa, sizeB: sb, vertical, vword: vertical ? '' : verticalWord(sa, sb, p.a[2], p.b[2]),
        top: Math.max(p.a[2] + dep(sa) / 2, p.b[2] + dep(sb) / 2), bottom: Math.min(p.a[2] - dep(sa) / 2, p.b[2] - dep(sb) / 2),
      }, p, i);
      return;
    }
    if (p.kind === 'tee') {
      const dir = unit2(sub2(P2(p.b), P2(p.a))) || [1, 0];
      push({ id: ids[i], kind: 'tee', word: 'TEE', a: P2(p.a), b: P2(p.b), at: mid2(P2(p.a), P2(p.b)), dir, half: s.w / 2 }, p, i);
      return;
    }
    if (p.kind === 'cap') {
      const vertical = Math.abs(p.axis[2]) > 0.7;
      const dir = unit2(P2(p.axis)) || [1, 0];
      push({ id: ids[i], kind: 'cap', word: p.fit ? (fittingSpec(p.fit)?.mark || 'END') : 'HEAD', at: P2(p.at), dir, half: s.w / 2, vertical, top: p.at[2] + dep(s) / 2, bottom: p.at[2] - dep(s) / 2 }, p, i);
      return;
    }
    if (p.kind === 'collar') {
      const L = p.len || 4;
      const vertical = Math.abs(p.axis[2]) > 0.7;
      const end = v3.add(p.at, v3.mul(p.axis, L));
      const dir = unit2(P2(p.axis)) || [1, 0];
      const word = p.spinIn ? 'SPIN' : s.shape === 'round' ? 'COL' : 'TAP';
      push({ id: ids[i], kind: 'collar', word, a: P2(p.at), b: P2(end), at: vertical ? P2(p.at) : mid2(P2(p.at), P2(end)), dir, half: s.w / 2, vertical, len: L }, p, i);
      return;
    }
    if (p.kind === 'accessory') {
      const plan = len2(sub2(P2(p.b), P2(p.a)));
      const dir = unit2(sub2(P2(p.b), P2(p.a))) || [1, 0];
      const zc = (p.a[2] + p.b[2]) / 2;
      push({ id: ids[i], kind: 'accessory', word: accessoryWord(p, job), a: P2(p.a), b: P2(p.b), at: mid2(P2(p.a), P2(p.b)), dir, half: s.w / 2, len: r16(v3.dist(p.a, p.b)), vertical: plan < 0.5, fab: !BOUGHT[p.type], top: zc + dep(s) / 2, bottom: zc - dep(s) / 2, type: p.type }, p, i);
    }
  });
  // an air device on its duct's collar (a wall grille on a duct's side): the collar is cut with the duct
  for (const pt of model.parts || []) {
    if (!(pt.kind === 'grille' || pt.kind === 'diffuser') || !pt.collar || !pt.neck || !pt.mount) continue;
    const col = (job?.collars || []).find((c) => c.grille === pt.tag);
    if (!col) continue;
    const dir = unit2(P2(pt.mount.dir)) || [1, 0];
    out.push({
      id: `${pt.key}|${DEVICE_COLLAR}`, mid: null, kind: 'devcol', word: pt.neck.shape === 'round' ? 'COL' : 'TAP', fab: !leftOut.has(col.run), key: pt.key, run: col.run, sys: pt.sys || '',
      a: P2(pt.at), b: P2(pt.at), at: P2(pt.at), dir, half: pt.neck.w / 2, out: null, len: null, size: pt.neck, sizeB: null, top: null, bottom: null,
      vertical: false, up: null, vword: '', leftOut: leftOut.has(col.run), rank: [flow.get(col.run) ?? 1e9, stationOf(model, col.run, P2(pt.at)), 1e6, 0],
    });
  }
  out.sort((x, y) => x.rank[0] - y.rank[0] || x.rank[1] - y.rank[1] || x.rank[2] - y.rank[2] || x.rank[3] - y.rank[3]);
  return out;
}

// ───────────────────────────── parts ─────────────────────────────

/** What is labelled beside the takeoff's parts (see the header). */
export function shopParts(model, job) {
  const out = [];
  const term = new Map((job?.terminals || []).map((t) => [t.tag, t]));
  const neckWords = (n) => (!n ? '' : n.shape === 'round' ? `${num16(n.w)}"ø` : `${num16(n.w)}x${num16(n.d || n.w)}`);
  for (const pt of model.parts || []) {
    if (pt.kind === 'diffuser' || pt.kind === 'grille') {
      const t = term.get(pt.tag);
      const type = String(t?.type || '').trim() || String(pt.tag || '').trim();
      const lines = [type, neckWords(pt.neck || t?.neck), t?.cfm > 0 ? `${Math.round(t.cfm)}CFM` : ''].filter(Boolean);
      if (!lines.length) continue;
      let hx, hy;
      if (pt.mount) {
        const d = unit2(P2(pt.mount.dir)) || [1, 0];
        const fw = pt.face?.w || (pt.mount.duct?.w || 12) + 2;
        hx = Math.abs(d[1]) * fw / 2 + Math.abs(d[0]) * 1;
        hy = Math.abs(d[0]) * fw / 2 + Math.abs(d[1]) * 1;
      } else {
        const fw = pt.face?.w || 24, fd = pt.face?.d || 24, a = pt.rot || 0;
        hx = (Math.abs(Math.cos(a)) * fw + Math.abs(Math.sin(a)) * fd) / 2;
        hy = (Math.abs(Math.sin(a)) * fw + Math.abs(Math.cos(a)) * fd) / 2;
      }
      out.push({ key: pt.key, kind: 'device', at: P2(pt.at), hx, hy, lines, sys: pt.sys || '' });
    } else if (pt.kind === 'vav') {
      const a = P2(pt.casingStart), b = P2(pt.casingEnd);
      const d = unit2(sub2(b, a)) || [1, 0];
      const L = len2(sub2(b, a)), W = pt.casing?.w || 12;
      const hx = (Math.abs(d[0]) * L + Math.abs(d[1]) * W) / 2 + 2, hy = (Math.abs(d[1]) * L + Math.abs(d[0]) * W) / 2 + 2;
      if (pt.tag) out.push({ key: pt.key, kind: 'vav', at: mid2(a, b), hx, hy, lines: [String(pt.tag)] });
    } else if ((pt.kind === 'unit' || pt.kind === 'rtu') && pt.tag) {
      const d = unit2(P2(pt.along || [1, 0, 0])) || [1, 0];
      const L = pt.size?.l || 48, W = pt.size?.w || 36;
      out.push({ key: pt.key, kind: 'unit', at: P2(pt.at), hx: (Math.abs(d[0]) * L + Math.abs(d[1]) * W) / 2, hy: (Math.abs(d[1]) * L + Math.abs(d[0]) * W) / 2, lines: [String(pt.tag)] });
    }
  }
  return out;
}

// ───────────────────────────── numbers ─────────────────────────────

const inBox = (b, p) => !b || (p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]);

/**
 * Each sheet's piece numbers (see the header). tops: { [sheetId]: the highest number the sheet ever gave } - a new piece
 * takes the next after it, so a deleted piece's number is never given to another (the shop may have cut it).
 */
export function numberSheets(pieces, sheets, stored = {}, tops = {}) {
  const own = new Map();
  for (const p of pieces) {
    if (!p.fab) continue;
    const s = sheets.find((sh) => (sh.boxes || []).some((b) => inBox(b, p.at)));
    if (s) own.set(p.id, s.id);
  }
  const out = {};
  for (const sh of sheets) {
    const was = stored?.[sh.id] || {};
    const mine = pieces.filter((p) => own.get(p.id) === sh.id);
    const nos = {};
    let max = Number.isFinite(tops?.[sh.id]) ? tops[sh.id] : 0;
    for (const p of mine) {
      const n = was[p.id];
      if (n == null || n === '') continue;
      nos[p.id] = n;
      const k = parseInt(String(n), 10);
      if (Number.isFinite(k) && k > max) max = k;
    }
    for (const p of mine) if (nos[p.id] == null) nos[p.id] = ++max;
    out[sh.id] = nos;
  }
  return out;
}

/**
 * A drawing's sheets as numberSheets takes them: each sheet's duct plans' crops (an uncropped plan: the whole job).
 * -> [{ id, boxes }]
 */
export function sheetBoxes(drawing) {
  const ok = (c) => Array.isArray(c) && c.length === 4 && c.every(Number.isFinite) && c[2] > c[0] && c[3] > c[1];
  return (drawing?.sheets || []).map((s) => ({ id: s.id, boxes: (s.views || []).filter((v) => v.type === 'plan' && v.labels !== false).map((v) => (ok(v.crop) ? v.crop.slice() : null)) }));
}

/**
 * Every sheet's piece numbers in a drawing: numberSheets over its sheets with the numbers they keep (sheet.pieceNos) and
 * the highest each ever gave (sheet.pieceTop).
 */
export function drawingNumbers(drawing, pieces) {
  const stored = {}, tops = {};
  for (const s of drawing?.sheets || []) {
    if (s.pieceNos && typeof s.pieceNos === 'object') stored[s.id] = s.pieceNos;
    if (Number.isFinite(s.pieceTop)) tops[s.id] = s.pieceTop;
  }
  return numberSheets(pieces, sheetBoxes(drawing), stored, tops);
}

/** Keep a sheet's numbers and the highest it has given (a number never given twice). */
export function setSheetNumbers(sheet, nos, { fresh = false } = {}) {
  sheet.pieceNos = nos;
  let top = fresh ? 0 : (Number.isFinite(sheet.pieceTop) ? sheet.pieceTop : 0);
  for (const n of Object.values(nos)) { const k = parseInt(String(n), 10); if (Number.isFinite(k) && k > top) top = k; }
  sheet.pieceTop = top;
}

/** The drawings of a design whose duct plans carry labels (their sheets number the takeoff's pieces). */
const labelled = (data) => (data?.drawings || []).filter((d) => (d.sheets || []).some((s) => (s.views || []).some((v) => v.type === 'plan' && v.labels !== false)));

/** The takeoff's shop pieces as built now (what a duct plan draws: TAKEOFF's count of its reading order). */
export function piecesOfTakeoff(data, standards = {}) {
  const job = data?.takeoff?.job;
  if (!job) return null;
  const order = orderKeys(job);
  const count = Math.min(Number.isFinite(data.takeoff.count) ? data.takeoff.count : order.length, order.length);
  const model = buildModel(job, { built: new Set(order.slice(0, count)), standards });
  return shopPieces(model, job, { standards });
}

/**
 * Keep a design's piece numbers in its drawings' sheets (sheet.pieceNos): what each sheet shows now, a new piece the next
 * number after its sheet's highest. TAKEOFF calls it in the same undo step as each edit - first with `unpinned` (a sheet
 * that keeps no numbers yet, a drawing made before 0.65.0, keeps what it shows before the edit can move them), then
 * after it. -> whether anything was kept
 */
export function keepShopNumbers(data, standards = {}, { unpinned = false } = {}) {
  const dws = labelled(data);
  if (!dws.length || !data?.takeoff?.job) return false;
  if (unpinned && !dws.some((d) => d.sheets.some((s) => sheetBoxes({ sheets: [s] })[0].boxes.length && !s.pieceNos))) return false;
  const pieces = piecesOfTakeoff(data, standards);
  if (!pieces) return false;
  for (const dw of dws) {
    const nos = drawingNumbers(dw, pieces);
    for (const s of dw.sheets) if (nos[s.id] && Object.keys(nos[s.id]).length) setSheetNumbers(s, nos[s.id]);
  }
  return true;
}

/**
 * The numbers AlmostCAM is sent with the takeoff (jductcam.js numbers): every numbered piece of the design's drawings,
 * { [pieceId]: { n, dwg } } - dwg its sheet's drawing number. A piece numbered in two drawings: the first's.
 */
export function camNumbers(data, standards = {}) {
  const dws = labelled(data);
  if (!dws.length) return null;
  const pieces = piecesOfTakeoff(data, standards);
  if (!pieces) return null;
  const out = {};
  for (const dw of dws) {
    const nos = drawingNumbers(dw, pieces);
    for (const s of dw.sheets) {
      const dwg = String(s.title?.dwgNo || dw.title?.dwgNo || s.name || '').trim();
      for (const [id, n] of Object.entries(nos[s.id] || {})) if (!out[id]) out[id] = { n, dwg };
    }
  }
  return Object.keys(out).length ? out : null;
}
