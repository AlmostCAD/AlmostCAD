// A takeoff from an IFC model (round 9, #1): the duct of one storey of readIfc's model (ifc.js) put together into the
// design takeoff AlmostCAD's TAKEOFF builds and AlmostTakeoff reviews and sends — duct lines with their plan points,
// sizes and heights, how each one starts and ends (a tap on another line, a VAV box's inlet or outlet, a unit, a cap),
// the air devices with the duct that feeds them, the VAV boxes and the units. Pure; Node-tested.
//
//   ifcStoreys(model)                      [{id, name, elev, ducts}] the storeys that have duct, lowest first
//   takeoffFromIfc(model, {storey, name, file})  -> the design takeoff (feet), plus `ifc: {elements, ducts, lines,
//                                          runouts, revit?}` counts
//   (0.101.0) revitCounts(segs, els)       a level's ducts the Revit reader wrote as boxes: how many at their Revit size,
//   revitLine(counts), revitWords(counts)  how many from their box only (`ifc.revit`), in a few words and as notes
//
// How the pieces join: the model's port connections (IfcRelConnectsPorts) first, then where they touch (a duct's end
// inside another piece's box, 2" of slack). Couplings, elbows and transitions carry a duct line on; at a tee the two
// ends most nearly in line carry it on and the other is a branch tapped on it; a takeoff fitting sitting on a duct's
// side taps the branch on that duct. An upright piece of duct is no plan length: its line's height changes there (a
// riser at an end). A short round line that taps a duct and ends at one air device is that device's runout (its feed),
// as AlmostTakeoff's own reading makes them.
import { sysOf } from './ifc.js';

const SLACK = 2 / 12;           // ft: how far apart two pieces may be and still be joined by where they are
const RUNOUT_FT = 25;           // ft: a round line this long or less ending at one air device is its runout

const sub = (a, b) => a.map((v, k) => v - b[k]);
const add = (a, b) => a.map((v, k) => v + b[k]);
const mulS = (a, s) => a.map((v) => v * s);
const len = (a) => Math.hypot(...a);
const unit = (a) => { const l = len(a) || 1; return a.map((v) => v / l); };
const dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0);
const center = (b) => b.min.map((v, k) => (v + b.max[k]) / 2);
const r3 = (v) => Math.round(v * 1000) / 1000;
/** Distance from a point to a box (0 inside). */
const boxDist = (p, b) => Math.hypot(...p.map((v, k) => Math.max(0, b.min[k] - v, v - b.max[k])));
const upright = (s) => { const d = unit(sub(s.axis.b, s.axis.a)); return Math.abs(d[2]) > 0.9; };

/** The storeys that hold duct, lowest first, with how many pieces each has. */
export function ifcStoreys(model) {
  const count = new Map();
  for (const e of model.elements) if (e.kind === 'segment') count.set(e.storey, (count.get(e.storey) || 0) + 1);
  const list = model.storeys.filter((s) => count.has(s.id)).map((s) => ({ ...s, ducts: count.get(s.id) }));
  if (count.has(null)) list.push({ id: null, name: 'Not on a level', elev: 0, ducts: count.get(null) });
  return list;
}

/** Inches from a size's dimension text in a type name: '10 Neck', '12 x 12 Connection', '12"'. */
const neckOf = (text) => {
  const t = String(text || '');
  const m = /(\d+(?:\.\d+)?)\s*(?:"|in)?\s*[x×]\s*(\d+(?:\.\d+)?)\s*(?:"|in)?\s*(?:connection|neck)/i.exec(t);
  if (m) return [+m[1], +m[2]];
  const r = /(\d+(?:\.\d+)?)\s*(?:"|in)?\s*(?:neck|ø|round)/i.exec(t);
  return r ? [+r[1]] : null;
};
const faceOf = (text) => { const m = /(\d+(?:\.\d+)?)\s*(?:"|in)?\s*[x×]\s*(\d+(?:\.\d+)?)\s*(?:"|in)?\s*(?:face)?/i.exec(String(text || '')); return m ? [+m[1], +m[2]] : null; };
const sizeOut = (s) => (!s ? null : s.shape === 'round' ? [r3(s.w)] : s.shape === 'oval' ? [r3(s.w), r3(s.d), 'o'] : [r3(s.w), r3(s.d)]);
/** A size rounded to the shop's half inch (what the model drew is the size it was given). */
const tidy = (s) => (s ? { ...s, w: Math.round(s.w * 2) / 2, d: Math.round(s.d * 2) / 2 } : s);

export function takeoffFromIfc(model, { storey = undefined, name = '', file = '' } = {}) {
  const levels = ifcStoreys(model);
  const lv = storey === undefined ? levels[0] : levels.find((s) => s.id === storey) || levels[0];
  if (!lv) throw new Error('This model has no duct');
  const elev = lv.elev || 0;
  const onLevel = (e) => (e.storey ?? null) === (lv.id ?? null) || (e.storey == null && lv.id != null && e.box.min[2] >= elev - 1 && e.box.min[2] < elev + 30);
  // (round 9 #82) an air device by its face: a Revit file's box for a diffuser family is 6.6 ft square (what the family
  // draws around it), so the main's end 2 ft off a diffuser was taken for a drop to it
  const els = model.elements.filter((e) => onLevel(e)).map((e) => (e.kind === 'terminal' ? { ...e, box: faceBox(e), big: e.box } : e));
  const byId = new Map(els.map((e) => [e.id, e]));
  const segs = els.filter((e) => e.kind === 'segment' && e.axis && len(sub(e.axis.b, e.axis.a)) > 1e-3);
  const others = els.filter((e) => e.kind !== 'segment');
  const segOf0 = new Map(segs.map((s) => [s.id, s]));

  // ── who touches whom: port links, then where they are
  const nbr = new Map(els.map((e) => [e.id, new Set()]));
  const link = (a, b) => { if (a !== b && nbr.has(a) && nbr.has(b)) { nbr.get(a).add(b); nbr.get(b).add(a); } };
  for (const [a, b] of model.links) link(a, b);
  const ends = (s) => [s.axis.a, s.axis.b];
  // a duct end over an air device, not far above it (the runout's elbow and the drop into its neck are not in the model)
  // (round 9 #82: over its face; a runout - round, or square read as a box - anywhere over the box Revit gives the device,
  // its flex not in the model: a main's end beside a diffuser is no drop to it)
  const over = (p, b, m) => p[0] >= b.min[0] - m && p[0] <= b.max[0] + m && p[1] >= b.min[1] - m && p[1] <= b.max[1] + m && p[2] - b.max[2] >= -SLACK && p[2] - b.max[2] <= 3;
  const runoutLike = (s) => !s || s.size?.shape === 'round' || (s.size?.shape === 'rect' && Math.abs(s.size.w - s.size.d) <= 1 && s.size.w <= 16);
  const above = (p, o, s = null) => o.kind === 'terminal' && (o.big ? over(p, o.box, 0) || (runoutLike(s) && over(p, o.big, 0.5)) : over(p, o.box, 0.5));
  for (const s of segs) {
    for (const p of ends(s)) {
      for (const o of others) if (boxDist(p, o.box) <= SLACK || above(p, o, s)) link(s.id, o.id);
      for (const t of segs) if (t !== s && ends(t).some((q) => len(sub(p, q)) <= SLACK)) link(s.id, t.id);
    }
  }
  // a takeoff's port joined to a damper blade whose other port joins a duct (a spin-in, its damper, its flex): the duct is
  // the takeoff's, though the damper stands between them
  for (const [a, b] of model.links) for (const [d, f] of [[a, b], [b, a]]) {
    if (byId.get(d)?.kind !== 'damper' || byId.get(f)?.kind !== 'fitting') continue;
    for (const [x, y] of model.links) if ((x === d || y === d) && segOf0.has(x === d ? y : x)) link(x === d ? y : x, f);
  }
  // a fitting on a duct's side (a takeoff), joined by where it is when the model says nothing
  for (const o of others) {
    if (o.kind !== 'fitting') continue;
    const c = o.box.min.map((v, k) => (v + o.box.max[k]) / 2);
    for (const s of segs) if (!nbr.get(o.id).has(s.id) && distToAxis(c, s) <= maxSide(s.size) / 24 + Math.max(...o.box.max.map((v, k) => v - o.box.min[k])) / 2 + SLACK) link(s.id, o.id);
  }
  // which end of a duct a neighbour is on (null: on its side, between its ends)
  // ((0.101.0) a fitting the Revit reader wrote as its box, with its connectors placed: by them - the box of a fitting
  // turned off the model's axes takes in both ends of a short duct beside it)
  const endTo = (s, o) => {
    const target = o.kind === 'segment' ? null : o.box;
    const ports = o.kind === 'fitting' && o.boxOnly && o.ports?.length >= 2 ? o.ports.map((q) => q.p) : null;
    const d = ends(s).map((p) => (above(p, o, s) ? 0 : ports ? Math.min(...ports.map((q) => len(sub(p, q)))) : target ? boxDist(p, target) : Math.min(...ends(o).map((q) => len(sub(p, q))))));
    const k = d[0] <= d[1] ? 0 : 1;
    if (d[k] > Math.max(SLACK * 3, 0.75)) return null;
    return k;
  };

  // a duct read as a box (a Revit file read directly) is square across: round when the fittings on it are round ones
  // ((0.101.0) not one whose shape Revit says: its type's shape is read)
  for (const s of segs) {
    if (s.size?.shape !== 'rect' || Math.abs(s.size.w - s.size.d) > 1 || s.revit?.shape) continue;
    // (round 9 #82: the fittings and ducts joined to it - not an air device under its end, whose "Round Neck" turned a
    // box's 11x10 discharge round, and so its inlet)
    const round = [...nbr.get(s.id)].map((id) => byId.get(id)).some((o) => o && (o.kind === 'fitting' || o.kind === 'segment') && /\bround\b|spiral|flex/i.test(o.type)) || /\bround\b|spiral|flex/i.test(s.type);
    if (round) s.size = { shape: 'round', w: Math.round(((s.size.w + s.size.d) / 2) * 2) / 2, d: Math.round(((s.size.w + s.size.d) / 2) * 2) / 2 };
  }

  // ── joins at each duct end: [segId][end] -> [{kind: 'seg' | 'fit' | 'dev', id, via}]
  const at = new Map(segs.map((s) => [s.id, [[], []]]));
  // (round 9 #82) the ducts a fitting's ports are joined to, when the model says (a takeoff under a main's end was taken
  // for the main's own joint: the main ran on down the grille's drop, not through the union beside it)
  const portLinked = new Map();
  for (const [a, b] of model.links) for (const [f, s] of [[a, b], [b, a]]) (portLinked.get(f) || portLinked.set(f, new Set()).get(f)).add(s);
  const viaDamper = (f, sid) => [...(portLinked.get(f.id) || [])].map((id) => byId.get(id)).find((d) => d?.kind === 'damper' && portLinked.get(d.id)?.has(sid)) || null;
  const sideOf = new Map(); // fitting id -> the duct it sits on the side of (a takeoff)
  for (const s of segs) {
    for (const oid of nbr.get(s.id)) {
      const o = byId.get(oid);
      if (!o) continue;
      // (a fitting whose ports join other ducts, touching this one: on its side - a takeoff into the bottom of a main's
      // end, a unit's riser into it, read as at the main's end)
      const lk = o.kind === 'fitting' ? portLinked.get(o.id) : null;
      const dmp = lk && !lk.has(s.id) ? viaDamper(o, s.id) : null;
      if (lk && !lk.has(s.id) && !dmp) { const was = sideOf.get(o.id); if (!was || distToAxis(center(o.box), s) < distToAxis(center(o.box), segOf0.get(was))) sideOf.set(o.id, s.id); continue; }
      const k = endTo(s, dmp || o);
      if (k === null) { if (o.kind === 'fitting') sideOf.set(o.id, s.id); continue; }
      at.get(s.id)[k].push(o);
    }
  }

  // ── how a duct line carries on: pairs of duct ends joined through a fitting (or end to end)
  const segOf = new Map(segs.map((s) => [s.id, s]));
  const cont = new Map(); // `${segId}:${end}` -> {seg, end, via (fitting or null)}
  const branches = [];    // {main: segId (or null), mainEnd, branch: segId, branchEnd, at: point, via}
  const tees = [];        // {feed: segId, feedEnd, outs: [{seg, end}], via} a line ending in a tee, two starting from it
  const keyOf = (id, k) => `${id}:${k}`;
  const join = (a, ka, b, kb, via) => {
    if (a === b || cont.has(keyOf(a, ka)) || cont.has(keyOf(b, kb))) return false;
    cont.set(keyOf(a, ka), { seg: b, end: kb, via }); cont.set(keyOf(b, kb), { seg: a, end: ka, via });
    return true;
  };
  const endDir = (s, k) => unit(k === 0 ? sub(s.axis.a, s.axis.b) : sub(s.axis.b, s.axis.a)); // pointing out of the duct
  const fittings = others.filter((o) => o.kind === 'fitting' || o.kind === 'damper');
  // (round 9 #82) whether a duct leads back, by what it is joined to (not back through the fitting `not`), to a box or a
  // unit within a few dozen pieces: the side the air comes from
  const fromSource = (start, not) => {
    const seen = new Set([not, start]);
    const queue = [start];
    for (let i = 0; i < queue.length && seen.size < 60; i++) {
      for (const id of nbr.get(queue[i]) || []) {
        if (seen.has(id)) continue;
        seen.add(id);
        const o = byId.get(id);
        if (!o) continue;
        if (o.kind === 'vav' || o.kind === 'equipment') return true;
        if (o.kind === 'segment' || o.kind === 'fitting' || o.kind === 'damper') queue.push(id);
      }
    }
    return false;
  };
  // (round 9 #82) a takeoff whose ports join one duct (its branch): the main is what its box touches - a duct, or an
  // elbow's ducts (a unit's riser up into the bottom of a main where it turns) - the one whose line is nearest
  const boxGap = (a, b) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a.min[k] - b.max[k], b.min[k] - a.max[k])));
  const lineDist = (p, s) => { const a = s.axis.a, ab = sub(s.axis.b, a); const t = dot(sub(p, a), ab) / (dot(ab, ab) || 1); return len(sub(p, add(a, mulS(ab, t)))); };
  for (const f of fittings) {
    const lk = portLinked.get(f.id);
    if (!lk || lk.size !== 1 || sideOf.has(f.id)) continue;
    const near = els.filter((o) => o.id !== f.id && !lk.has(o.id) && (o.kind === 'segment' || o.kind === 'fitting') && boxGap(o.box, f.box) <= SLACK);
    const cand = new Set();
    for (const o of near) {
      if (o.kind === 'segment') cand.add(o);
      else for (const id of portLinked.get(o.id) || []) { const x = segOf0.get(id); if (x && !lk.has(id)) cand.add(x); }
    }
    const c = center(f.box);
    const best = [...cand].sort((a, b) => lineDist(c, a) - lineDist(c, b))[0];
    if (best) sideOf.set(f.id, best.id);
  }
  for (const f of fittings) {
    // the duct ends in this fitting
    const att = [];
    const lk = portLinked.get(f.id);
    // (a takeoff on a main's side whose port runs on through a damper blade to a duct - a spin-in, its damper, its flex:
    // that duct is the takeoff's own branch, joined through the damper)
    const thru = (sid) => sideOf.has(f.id) && viaDamper(f, sid);
    for (const s of segs) at.get(s.id).forEach((list, k) => { if (list.includes(f) && (!lk || lk.has(s.id) || thru(s.id))) att.push({ s, k }); });
    if (att.length === 2) join(att[0].s.id, att[0].k, att[1].s.id, att[1].k, f);
    else if (att.length >= 3) {
      // the biggest end feeds it. When the others both leave it square to that end and smaller (a bullhead tee: a box's
      // discharge splitting both ways) the line ends in a tee and the two start from it; else the line carries on
      // through the end most nearly opposite and the rest are branches tapped on it
      // (round 9 #82: three ends of one size - a tee's legs are its stem's size up to their transitions - the end square
      // to the other two is its stem, and the stem feeds it when it comes from a box's discharge or a unit and they do not)
      const stem = att.length === 3 ? att.find((x) => att.filter((y) => y !== x).every((y) => Math.abs(dot(endDir(y.s, y.k), endDir(x.s, x.k))) < 0.35)) : null;
      const sameSizes = att.every((x) => Math.abs(areaOf(x.s.size) - areaOf(att[0].s.size)) <= 1);
      const fedStem = stem && sameSizes && fromSource(stem.s.id, f.id) && !att.some((x) => x !== stem && fromSource(x.s.id, f.id));
      const big = fedStem ? stem : att.reduce((a, x) => (areaOf(x.s.size) > areaOf(a.s.size) + 1 ? x : a), att[0]);
      const rest = att.filter((x) => x !== big);
      const dBig = endDir(big.s, big.k);
      const square = rest.every((x) => Math.abs(dot(endDir(x.s, x.k), dBig)) < 0.35 && (fedStem || areaOf(x.s.size) < areaOf(big.s.size) - 1));
      if (square && rest.length === 2) {
        tees.push({ feed: big.s.id, feedEnd: big.k, outs: rest.map((x) => ({ seg: x.s.id, end: x.k })), via: f });
      } else {
        let best = null;
        for (let i = 0; i < att.length; i++) for (let j = i + 1; j < att.length; j++) {
          const opp = -dot(endDir(att[i].s, att[i].k), endDir(att[j].s, att[j].k));
          const area = Math.min(areaOf(att[i].s.size), areaOf(att[j].s.size));
          const sc = opp * 1e6 + area;
          if (!best || sc > best.sc) best = { sc, i, j };
        }
        join(att[best.i].s.id, att[best.i].k, att[best.j].s.id, att[best.j].k, f);
        att.forEach((x, i) => { if (i !== best.i && i !== best.j) branches.push({ main: att[best.i].s.id, branch: x.s.id, branchEnd: x.k, via: f }); });
      }
    } else if (att.length === 1 && sideOf.has(f.id)) {
      branches.push({ main: sideOf.get(f.id), branch: att[0].s.id, branchEnd: att[0].k, via: f, onSide: true });
    }
  }
  // duct ends meeting with no fitting between (Revit joins straight pieces without one)
  for (const s of segs) {
    at.get(s.id).forEach((list, k) => {
      if (cont.has(keyOf(s.id, k))) return;
      const t = list.find((o) => o.kind === 'segment' && !cont.has(keyOf(o.id, endTo(o, s) ?? -1)));
      if (t) { const kt = endTo(t, s); if (kt !== null) join(s.id, k, t.id, kt, null); }
    });
  }
  // a duct's end on another duct's side with no fitting: a branch (a spin-in)
  for (const s of segs) {
    for (const k of [0, 1]) {
      if (cont.has(keyOf(s.id, k)) || branches.some((b) => b.branch === s.id && b.branchEnd === k)) continue;
      const p = ends(s)[k];
      const host = segs.find((t) => t !== s && distToAxis(p, t) <= Math.max(SLACK, maxSide(t.size) / 24 + SLACK));
      if (host) branches.push({ main: host.id, branch: s.id, branchEnd: k, via: null, onSide: true });
    }
  }

  // ── duct lines: chains of pieces carried on through their joins
  const used = new Set();
  const chains = [];
  for (const s of segs) {
    if (used.has(s.id)) continue;
    // walk to one end of the chain
    let cur = s.id, from = 0;
    const seen = new Set([cur]);
    for (;;) {
      const nx = cont.get(keyOf(cur, from));
      if (!nx || seen.has(nx.seg)) break;
      seen.add(nx.seg);
      cur = nx.seg; from = 1 - nx.end;
    }
    // then along it: [{seg, enter (the end it comes in by), via (the fitting before it)}]
    const chain = [];
    let k = from, via = null;
    const walked = new Set();
    for (;;) {
      if (walked.has(cur) || used.has(cur)) break;
      walked.add(cur); used.add(cur);
      chain.push({ seg: segOf.get(cur), enter: k, via });
      const nx = cont.get(keyOf(cur, 1 - k));
      if (!nx || walked.has(nx.seg)) break;
      via = nx.via; cur = nx.seg; k = nx.end;
    }
    chains.push(chain);
  }

  // ── what each chain end meets
  const devAt = (s, k) => at.get(s.id)[k].filter((o) => o.kind === 'terminal' || o.kind === 'vav' || o.kind === 'equipment');
  const chainOf = new Map();
  chains.forEach((c, i) => c.forEach((x) => chainOf.set(x.seg.id, i)));
  const startEnd = (c) => ({ seg: c[0].seg, k: c[0].enter });
  const lastEnd = (c) => ({ seg: c.at(-1).seg, k: 1 - c.at(-1).enter });
  const branchOf = new Map(branches.map((b) => [`${b.branch}:${b.branchEnd}`, b]));
  // turn a chain so its tap / unit end is first (air flows from the unit and the main out to the branches)
  const teeOut = new Map(); const teeFeed = new Map();
  for (const t of tees) { teeFeed.set(`${t.feed}:${t.feedEnd}`, t); for (const o of t.outs) teeOut.set(`${o.seg}:${o.end}`, t); }
  const fed = (c, e) => {
    const d0 = devAt(e.seg, e.k);
    if (d0.some((o) => o.kind === 'vav') && e.seg.size?.shape !== 'round') return 5;   // a box's discharge
    if (teeOut.has(`${e.seg.id}:${e.k}`)) return 4;
    const b = branchOf.get(`${e.seg.id}:${e.k}`);
    if (b) return 3;
    const d = devAt(e.seg, e.k);
    if (d.some((o) => o.kind === 'equipment')) return 2;
    if (d.some((o) => o.kind === 'vav') && e.seg.size?.shape !== 'round') return 2;
    return 0;
  };
  for (let i = 0; i < chains.length; i++) {
    const c = chains[i];
    if (fed(c, lastEnd(c)) > fed(c, startEnd(c))) chains[i] = c.slice().reverse().map((x, j, arr) => ({ seg: x.seg, enter: 1 - x.enter, via: j === 0 ? null : arr[j - 1] ? c[c.length - j].via : null }));
  }

  // ── names: by system, the biggest lines first
  const sysOfChain = (c) => c.map((x) => x.seg.sys).find(Boolean) || sysOf(c.map((x) => x.seg.system).join(' ')) || 'SA';
  const order = chains.map((c, i) => ({ c, i, area: Math.max(...c.map((x) => areaOf(x.seg.size))), len: c.reduce((a, x) => a + len(sub(x.seg.axis.b, x.seg.axis.a)), 0) }))
    .sort((a, b) => b.area - a.area || b.len - a.len);
  const counters = {};
  const idOf = new Map();
  for (const o of order) { const sy = sysOfChain(o.c); counters[sy] = (counters[sy] || 0) + 1; idOf.set(o.i, `${sy}-${counters[sy]}`); }

  // ── devices
  const terms = others.filter((o) => o.kind === 'terminal');
  const vavEls = others.filter((o) => o.kind === 'vav');
  const units = others.filter((o) => o.kind === 'equipment');
  const typeKey = new Map();
  const airTypes = {};
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const tagged = new Map();
  let n = 0;
  for (const t of terms) {
    if (!typeKey.has(t.type)) {
      const L = letters[typeKey.size] || `T${typeKey.size + 1}`;
      typeKey.set(t.type, L);
      const service = /return/i.test(t.type) || t.sys === 'RA' ? 'RETURN' : /exhaust/i.test(t.type) || t.sys === 'EA' ? 'EXHAUST' : /louver/i.test(t.type) ? 'OUTSIDE' : 'SUPPLY';
      const neck = neckOf(t.type), face = faceOf(t.type);
      airTypes[L] = { type: t.type, service, ...(neck ? { neck_in: neck.length === 1 ? neck[0] : neck } : {}), ...(face ? { face_in: face } : {}), text: t.type };
    }
    tagged.set(t.id, t.tag && !/^\d+(\.\d+)?"?$/.test(t.tag) ? t.tag : `${typeKey.get(t.type)}-${++n}`);
  }
  const vavTag = new Map(vavEls.map((v, i) => [v.id, v.tag && /[A-Z]/i.test(v.tag) ? v.tag : `VAV-${i + 1}`]));
  const unitTag = new Map(units.map((u, i) => [u.id, u.tag && /[A-Z]/i.test(u.tag) ? u.tag : `${/fan/i.test(u.type) ? 'EF' : /air handl|ahu/i.test(u.type) ? 'AHU' : 'UNIT'}-${i + 1}`]));

  // ── runs
  const plan = (p) => [r3(p[0]), r3(p[1])];
  const zOf = (s) => r3((s.axis.a[2] + s.axis.b[2]) / 2 - elev);
  const runs = [];
  const feeds = new Map(); // terminal id -> {run, tap, path}
  const chainRun = new Map();
  chains.forEach((c, i) => {
    const flat = c.filter((x) => !upright(x.seg));
    const first = c[0], last = c.at(-1);
    const p0 = first.enter === 0 ? first.seg.axis.a : first.seg.axis.b;
    const pts = [plan(p0)];
    const sizes = [], zs = [];
    for (let j = 0; j < c.length; j++) {
      const x = c[j];
      if (upright(x.seg)) continue;
      const a = x.enter === 0 ? x.seg.axis.a : x.seg.axis.b, b = x.enter === 0 ? x.seg.axis.b : x.seg.axis.a;
      const prev = pts.at(-1);
      const pa = plan(a);
      // a turn between two pieces: the corner where their center lines meet in plan
      if (sizes.length && len(sub(pa, prev)) > 0.05) {
        const lastDir = unit(sub(prev, pts.at(-2) || prev));
        const dirB = unit(sub(plan(b), pa));
        const cr = cornerOf(prev, lastDir, pa, dirB);
        // (the piece before runs on to the corner; this one starts from it)
        if (cr && Math.abs(lastDir[0] * dirB[1] - lastDir[1] * dirB[0]) > 0.2) pts[pts.length - 1] = cr;
      }
      const s = tidy(x.seg.size);
      const pb = plan(b);
      // the same way on as the piece before, at its size and height: one longer piece
      if (sizes.length && sameSize(sizes.at(-1), s) && Math.abs(zs.at(-1) - zOf(x.seg)) < 0.02 && collinear(pts.at(-2), pts.at(-1), pb)) { pts[pts.length - 1] = pb; continue; }
      if (!sizes.length) pts[0] = pa;
      pts.push(pb);
      sizes.push(s);
      zs.push(zOf(x.seg));
    }
    if (!sizes.length) {
      // a line that only goes up or down: its plan spot, a riser
      const s = c[0].seg;
      const p = plan(s.axis.a);
      pts.splice(0, pts.length, p, [r3(p[0] + 0.01), p[1]]);
      sizes.push(tidy(s.size)); zs.push(zOf(s));
    }
    // (round 9 #82) a branch off a takeoff fitting on its main's side: its end carried on through the fitting to the main's
    // side (it stopped the fitting's length short - 6 1/2" - and missed its main)
    for (const [e, at0] of [[startEnd(c), 0], [lastEnd(c), pts.length - 1]]) {
      const b = branchOf.get(`${e.seg.id}:${e.k}`);
      const m = b?.via && b.onSide ? segOf.get(b.main) : null;
      if (!m || pts.length < 2) continue;
      const p = pts[at0], q = pts[at0 === 0 ? 1 : pts.length - 2];
      const u = unit(sub(p, q)), ma = plan(m.axis.a), md = unit(sub(plan(m.axis.b), ma));
      const sin = Math.abs(md[0] * u[1] - md[1] * u[0]);
      if (sin < 0.5) continue;
      const dist = Math.abs(md[0] * (p[1] - ma[1]) - md[1] * (p[0] - ma[0]));
      const t = (dist - (m.size?.w || 0) / 24) / sin;
      if (t > 0.01 && t <= 2) pts[at0] = plan(add(p, mulS(u, t)));
    }
    const id = idOf.get(i);
    chainRun.set(i, id);
    const sys = sysOfChain(c);
    const endOfChain = (e, which) => {
      const tf = teeFeed.get(`${e.seg.id}:${e.k}`);
      if (tf) return { k: 'tee', with: () => tf.outs.map((o) => chainRun.get(chainOf.get(o.seg))).filter(Boolean) };
      if (teeOut.has(`${e.seg.id}:${e.k}`)) return { k: 'tee' };
      const b = branchOf.get(`${e.seg.id}:${e.k}`);
      if (b) return { k: 'tap', on: () => chainRun.get(chainOf.get(b.main)) };
      const d = devAt(e.seg, e.k);
      const u = d.find((o) => o.kind === 'equipment');
      if (u) return { k: 'unit', tag: unitTag.get(u.id) };
      const v = d.find((o) => o.kind === 'vav');
      if (v) return { k: e.seg.size?.shape === 'round' ? 'vav_in' : 'vav_out', tag: vavTag.get(v.id) };
      const t = d.find((o) => o.kind === 'terminal');
      if (t) return { k: 'drop', grille: tagged.get(t.id) };
      // an upright piece at this end: up to something above, or open
      const up = (which === 'start' ? c[0] : c.at(-1)).seg;
      if (upright(up)) return { k: Math.max(up.axis.a[2], up.axis.b[2]) - elev > zs[which === 'start' ? 0 : zs.length - 1] + 0.5 ? 'riser' : 'drop' };
      return { k: 'cap' };
    };
    const start = endOfChain(startEnd(c), 'start'), end = endOfChain(lastEnd(c), 'end');
    runs.push({ id, sys, pts, sizes: sizes.map(sizeOut), zs, start, end, _chain: i, _round: sizes.every((s) => s?.shape === 'round'), _len: c.reduce((a, x) => a + len(sub(x.seg.axis.b, x.seg.axis.a)), 0), _flat: flat.length });
  });
  for (const r of runs) for (const e of [r.start, r.end]) {
    if (typeof e.on === 'function') { const v = e.on(); if (v) e.on = v; else { delete e.on; e.k = 'cap'; } }
    if (typeof e.with === 'function') e.with = e.with();
  }

  // runouts: a short round line tapped on a duct and ending at one air device is that device's feed
  const terminalsOut = [];
  const keep = [];
  for (const r of runs) {
    const t = r.end.k === 'drop' && r.end.grille ? terms.find((x) => tagged.get(x.id) === r.end.grille) : null;
    // (round 9 #82: the runout's hard duct to where it stops - a foot or two short of the device, its flex from there; its
    // last point dropped only when it is over the device's middle - the flex was drawn from the tap: 6'-10" of it)
    if (t && r.start.k === 'tap' && r._round && r._len <= RUNOUT_FT) {
      const c = center(t.box), last = r.pts.at(-1);
      const over = Math.hypot(last[0] - c[0], last[1] - c[1]) < 0.5;
      feeds.set(t.id, { run: r.start.on, tap: r.pts[0], path: r.pts.slice(1, over ? -1 : undefined) });
      continue;
    }
    keep.push(r);
  }
  for (const t of terms) {
    const c = center(t.box);
    const L = typeKey.get(t.type);
    const sy = airTypes[L].service === 'RETURN' ? 'RA' : airTypes[L].service === 'EXHAUST' ? 'EA' : airTypes[L].service === 'OUTSIDE' ? 'OA' : 'SA';
    const fd = feeds.get(t.id);
    // (round 9 #82) a return or exhaust grille no duct reaches - a return through the ceiling: open to the plenum
    const ducted = keep.some((r) => [r.start, r.end].some((e) => e.k === 'drop' && e.grille === tagged.get(t.id))) || [...nbr.get(t.id)].some((id) => byId.get(id)?.kind === 'segment' || byId.get(id)?.kind === 'fitting');
    terminalsOut.push({ tag: tagged.get(t.id), type: L, sys: sy, xy: plan(c), ...(t.cfm ? { cfm: t.cfm } : {}), ...(fd && keep.some((r) => r.id === fd.run) ? { feed: { run: fd.run, tap: fd.tap, path: fd.path } } : {}), ...(sy !== 'SA' && !fd && !ducted ? { plenum: true } : {}) });
  }
  const vavs = vavEls.map((v) => {
    const c = center(v.box);
    const inR = keep.find((r) => r.end.k === 'vav_in' && r.end.tag === vavTag.get(v.id));
    const dir = inR ? unit(sub(plan(c), inR.pts.at(-1))) : [-1, 0];
    const inlet = inR ? (sizeIn(inR.sizes.at(-1)) || neckOf(v.type)?.[0]) : neckOf(v.type)?.[0] ?? (/(\d+)\s*"/.exec(v.type)?.[1] ? +/(\d+)\s*"/.exec(v.type)[1] : null);
    return { tag: vavTag.get(v.id), xy: plan(c), dir: [r3(dir[0]), r3(dir[1])], ...(inlet ? { inlet } : {}), z: r3(c[2] - elev), fixed_z: true, ...(v.cfm ? { cfm: v.cfm } : {}) };
  });
  const unitsOut = units.map((u) => {
    const c = center(u.box);
    const sz = u.box.max.map((v, k) => (v - u.box.min[k]) * 12);
    return { tag: unitTag.get(u.id), type: /fan/i.test(u.type) ? 'FAN' : /air handl|ahu/i.test(u.type) ? 'AHU' : 'UNIT', xy: plan(c), z: r3(u.box.min[2] - elev), size: { l: r3(sz[0]), w: r3(sz[1]), h: r3(sz[2]) }, ...(u.cfm ? { cfm: u.cfm } : {}), serves: '' };
  });
  // (round 9 #82) the heights the model shows: its ceiling where most of its air devices' faces are, its structure just over
  // the highest duct, unit or fitting on the level (a 12'-0" guess put a fan's duct "into the structure")
  const faces = terms.filter((t) => faceOf(t.type)).map((t) => t.box.min[2] - elev).sort((a, b) => a - b);
  const ceil = faces.length ? r3(faces[faces.length >> 1]) : null;
  const tops = els.filter((e) => e.kind === 'segment' || e.kind === 'fitting' || e.kind === 'vav' || e.kind === 'equipment').map((e) => e.box.max[2] - elev);
  const nextUp = model.storeys.map((x) => x.elev - elev).filter((v) => v > 1).sort((a, b) => a - b)[0];
  let joist = tops.length ? Math.ceil((Math.max(...tops) + 1 / 12) * 12 - 1e-6) / 12 : null;
  if (joist != null && nextUp != null) joist = Math.min(joist, nextUp);
  const rooms = model.elements.filter((e) => e.ifc === 'IFCSPACE');
  const flags = [];
  const lost = segs.length - chains.reduce((a, c) => a + c.length, 0);
  if (lost) flags.push(`${lost} duct pieces were not joined to a duct line.`);
  // (0.101.0) the ducts the Revit reader wrote as their boxes: how many came in at their Revit size, how many from their
  // box only (and the lines they are in, to check); the fittings it wrote as boxes
  const revit = revitCounts(segs, els);
  if (revit) {
    revit.boxRuns = keep.filter((r) => chains[r._chain].some((x) => x.seg.revit && !x.seg.revit.how)).map((r) => r.id);
    flags.push(...revitWords(revit));
  } else if (model.elements.some((e) => e.boxOnly)) flags.push('Some shapes in this model were read as boxes (a Revit file read directly): sizes are from the boxes; check odd fittings.');
  for (const w of model.warnings) flags.push(w);
  return {
    job: name || lv.name, job_no: '', rev: '', engine: 'AlmostTakeoff IFC 1.0', source: file, ref: lv.name,
    levels: Object.fromEntries(model.storeys.map((s) => [s.name, r3(s.elev)])),
    ...(ceil != null || joist != null ? { z: { ...(ceil != null ? { ceil } : {}), ...(joist != null && (ceil == null || joist > ceil) ? { joist: r3(joist) } : {}) } } : {}),
    air_types: airTypes,
    runs: keep.map(({ _chain, _round, _len, _flat, ...r }) => ({ ...r, fixed_z: true })),
    vavs, terminals: terminalsOut, units: unitsOut, rooms: rooms.map((r) => [String(r.props?.RoomNumber ?? r.name ?? ''), String(r.props?.RoomName ?? ''), ...plan(center(r.box))]).filter((r) => r[0]),
    flags,
    ifc: { elements: els.length, ducts: segs.length, lines: keep.length, runouts: feeds.size, ...(revit ? { revit } : {}) },
  };
}

/**
 * (0.101.0) The level's ducts the Revit reader wrote as their boxes: { ducts, real (at their Revit size: from their
 * connectors, their length or their own size), box (from their box only), round, oval (of those at their Revit size, as
 * Revit says their type is), fittings (written as boxes) } or null when it has none (an IFC from Revit or another
 * program: its shapes are its own). takeoffFromIfc adds boxRuns: the duct lines a box-only duct is in.
 */
export function revitCounts(segs, els = []) {
  const boxed = segs.filter((s) => s.revit);
  if (!boxed.length) return null;
  const real = boxed.filter((s) => s.revit.how);
  const own = boxed.filter((s) => s.revit.own).length;
  return {
    ducts: boxed.length, real: real.length, box: boxed.length - real.length,
    round: real.filter((s) => s.revit.shape === 'round').length, oval: real.filter((s) => s.revit.shape === 'oval').length,
    fittings: els.filter((e) => e.kind === 'fitting' && e.boxOnly).length,
    // (0.101.1) the ducts that took the Width, Height and Diameter Revit saved for them
    ...(own ? { own } : {}),
  };
}

/** A count as the windows write one (1,234). */
const num = (n) => Number(n || 0).toLocaleString('en-US');

/** The counts in a few words, for a message: "8 of 9 ducts at their Revit size, 1 from its box only". */
export function revitLine(c) {
  if (!c?.ducts) return '';
  const who = c.real === c.ducts ? (c.ducts === 1 ? 'the duct' : c.ducts === 2 ? 'both ducts' : `all ${num(c.ducts)} ducts`) : `${num(c.real)} of ${num(c.ducts)} ducts`;
  const its = c.real === 1 ? 'its' : 'their';
  return `${who} at ${its} Revit size${c.box ? `, ${num(c.box)} from ${c.box === 1 ? 'its' : 'their'} box only` : ''}`;
}

/** What the counts say, in the notes of the Building Model window and of TAKEOFF's checks. -> [string] */
export function revitWords(c) {
  const out = [];
  if (c.real) {
    const one = c.real === 1;
    const who = c.real === c.ducts ? (c.ducts === 1 ? 'The duct' : c.ducts === 2 ? 'Both ducts' : `All ${num(c.ducts)} ducts`) : `${num(c.real)} of the ${num(c.ducts)} ducts`;
    const shapes = one ? (c.round ? 'round' : c.oval ? 'flat oval' : '') : [c.round ? `${num(c.round)} round` : '', c.oval ? `${num(c.oval)} flat oval` : ''].filter(Boolean).join(' and ');
    out.push(`${who} came in at ${one ? 'its' : 'their'} Revit size, worked out from ${one ? 'its' : 'their'} connectors and the box Revit keeps for ${one ? 'it' : 'each'}${shapes ? ` (${shapes}, as Revit says)` : ''}.`);
  }
  if (c.own) out.push(ownSizeWords(c.own));
  if (c.box) {
    const one = c.box === 1;
    const lines = c.boxRuns?.length ? ` (${c.boxRuns.length > 1 ? `${c.boxRuns.slice(0, -1).join(', ')} and ${c.boxRuns.at(-1)}` : c.boxRuns[0]})` : '';
    out.push(`${num(c.box)} ${one ? 'duct' : 'ducts'} came in from ${one ? 'its' : 'their'} box only${lines}: the file places neither of ${one ? 'its' : 'their'} connectors and gives no length or size for ${one ? 'it' : 'them'}. A box is right only for a duct square to the building: check ${one ? 'its' : 'their'} size and which way ${one ? 'it runs' : 'they run'}.`);
  }
  if (c.fittings) out.push(REVIT_FITTINGS);
  return out;
}
/** (0.101.1) The note for the ducts that took Revit's own size. */
export const ownSizeWords = (n) => `Sizes read from Revit's own Width, Height and Diameter on ${num(n)} ${n === 1 ? 'duct' : 'ducts'}.`;
/** The note for a Revit file's fittings, written as boxes (the same for every level). */
export const REVIT_FITTINGS = 'The file has its fittings as boxes: they only join the duct lines here, and AlmostCAD puts in fittings of its own from the duct.';

/**
 * (round 9 #82) An air device's box cut to its face (its type's "24x24" or "24 x 24 Face"), centred on its neck's port
 * (or its box), when its box is more than 6" bigger than the face: the face's long side along the box's long side.
 */
function faceBox(t) {
  const f = faceOf(t.type);
  const b = t.box;
  if (!f || !b) return b;
  const ext = [b.max[0] - b.min[0], b.max[1] - b.min[1]];
  const [fw, fd] = (ext[0] >= ext[1]) === (f[0] >= f[1]) ? [f[0] / 12, f[1] / 12] : [f[1] / 12, f[0] / 12];
  if (ext[0] <= fw + 0.5 && ext[1] <= fd + 0.5) return b;
  const port = t.ports?.length === 1 ? t.ports[0].p : null;
  const c = port && port[0] >= b.min[0] && port[0] <= b.max[0] && port[1] >= b.min[1] && port[1] <= b.max[1] ? port : center(b);
  return { min: [c[0] - fw / 2, c[1] - fd / 2, b.min[2]], max: [c[0] + fw / 2, c[1] + fd / 2, b.max[2]] };
}

function areaOf(s) { return !s ? 0 : s.shape === 'round' ? (Math.PI * s.w * s.w) / 4 : s.w * s.d; }
function maxSide(s) { return s ? Math.max(s.w, s.d || 0) : 0; }
function sizeIn(sz) { return Array.isArray(sz) && sz.length === 1 ? sz[0] : null; }
function sameSize(a, b) { return a && b && a.shape === b.shape && Math.abs(a.w - b.w) < 0.3 && Math.abs((a.d || 0) - (b.d || 0)) < 0.3; }
function collinear(a, b, c) {
  if (!a || !b || !c) return false;
  const u = sub(b, a), v = sub(c, b);
  const lu = len(u), lv = len(v);
  if (lu < 1e-6 || lv < 1e-6) return true;
  return Math.abs((u[0] * v[1] - u[1] * v[0]) / (lu * lv)) < 0.02 && dot(u, v) > 0;
}
/** Where two plan lines (point + direction) cross, or null when they run together. */
function cornerOf(p, d, q, e) {
  const den = d[0] * e[1] - d[1] * e[0];
  if (Math.abs(den) < 1e-6) return null;
  const t = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / den;
  return [r3(p[0] + d[0] * t), r3(p[1] + d[1] * t)];
}
/** Distance from a point to a duct's center line (between its ends). */
function distToAxis(p, s) {
  const a = s.axis.a, b = s.axis.b;
  const ab = sub(b, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1)));
  if (t <= 0.02 || t >= 0.98) return Infinity; // at its ends: not its side
  return len(sub(p, add(a, mulS(ab, t))));
}
