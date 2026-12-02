/* SPDX-License-Identifier: Apache-2.0 */
/*
 * Derived from BimCraft's app/mep/flow.js (analyzeDucts) and network.js (https://github.com/getcadcraft/bimcraft, 0.8, Copyright
 * 2026 The Data Design Group, Inc., Apache License 2.0; its notice and the licence ship in dist/jdtakeoff/THIRD-PARTY.txt):
 * rewritten for the takeoff's pieces, with the changes below.
 */
// Pressure drop through the takeoff's duct (0.62.0, from BimCraft 0.8): each
// system as built - a box's discharge, a unit's or a riser's duct, a main to the boxes' inlets - taken as a tree from where
// its air comes in, with the air each piece carries, its air speed, its friction loss and its fittings' (the elbows on
// it, the tee it leaves as the run or as the branch, a size change), the loss from the source to every air device and
// box inlet, the longest of them (the critical path: what the fan or the box must make up), and what each balancing
// damper has to take up so every device gets its air.
//
// The method is BimCraft 0.8's duct network calculation (app/mep/flow.js analyzeDucts): network.js's tree (taken
// unchanged), friction by Darcy-Weisbach with Colebrook's friction factor (sizing.js, taken unchanged), fittings by loss
// coefficients, Δp = C ρV²/2, with its rounded default coefficients. One thing is the takeoff's own: which line leaves a
// junction as the run and which as the branch. BimCraft calls the child carrying the most air the run; here the line
// that carries straight on is the run and a tap, a runout or a tee's legs are branches, as a duct is built.
//
// 0.104.0 (the truer Pressure Drop): the air is the takeoff's altitude and temperature (air.js; none = standard air); a lined
// duct is its clear airway over the liner's rougher face; each fitting's loss is C x velocity pressure with its C from a
// correlation (losses.js) and says where it came from (Fittings: Formulas, a new takeoff's choice) or the rounded default
// of 0.103.0 (Fittings: Rounded values, what a takeoff with no choice keeps: its numbers are the ones it gave before).
// Changed from BimCraft's network.js-based calculation: one `k` a piece became a list of fittings (`fits`).
//
//   pressureDrop(job, { standards }) -> { systems: [System], loose: [label], notes: [text], air, fittings: 'formulas' | 'rounded' }
//   System = { key, sys, source: { kind, tag, label, xy }, cfm, inWg (the critical path's loss), critical (a device's tag),
//              devices: [{ tag, kind ('terminal' | 'vav'), cfm, inWg, damperInWg, path: [run ids] }],
//              path: [Piece] (the critical path, from the source), pieces: [Piece] (every piece) }
//   Piece  = { run, size, cfm, fpm, rate (" w.g. per 100 ft), ft, friction, fittings, inWg, flex?,
//              fits: [{ what, c, ref, source: { kind, label, method, verify }, inWg }] }
import { buildTree, accumulate, pathTo } from './network.js';
import { sectionLoss, section, AIR, ROUGHNESS } from './sizing.js';
import { boxAtStart, boxAtEnd, sizeText, jobLiner } from './job.js';
import { closestOnRun, elbowAt, transitionAt } from './geometry.js';
import { lossFor, DUCT_C as RC } from './losses.js';
import { jobAir } from './air.js';

const IN = 0.0254;                       // m per inch
const LPS_PER_CFM = 0.47194745;          // L/s per cfm
export const PA_PER_INWG = 249.08891;    // Pa per inch of water (60 °F)
const FPM_PER_MS = 196.850394;           // fpm per m/s
const RATE = 30.48 / PA_PER_INWG;        // (Pa/m) -> (" w.g. per 100 ft)
const FLEX_FT = 2;                       // a runout's flex when the takeoff leaves its length to the drawing (round 11)
const SOURCE = { vav_out: 'box', unit: 'unit', riser: 'riser' };
/** Loss coefficients (times the velocity pressure): BimCraft 0.8's rounded defaults (flow.js DUCT_C), not a fitting table. */
export const DUCT_C = RC;

/**
 * BimCraft's analyzeDucts, with the junctions as built: per segment the air it carries, its speed, friction and fittings,
 * then the loss to every load, the critical one and each damper's share. segs: the network's (line: what it is part of).
 * Fittings (0.104.0): each is { what, c, ref, source, dp (Pa) } - `rounded`: the 0.103.0 coefficients, the whole sum a
 * piece's `k` times the velocity pressure of the piece itself; else losses.js (the shop's table, a correlation, the
 * rounded default) at the velocity pressure the coefficient is referenced to.
 */
function analyze({ segs, source, terminals, attrs, air, rounded, standards, junction }) {
  const tree = buildTree(segs, source);
  const loadAt = new Map();
  for (const t of terminals) loadAt.set(t.node, (loadAt.get(t.node) || 0) + t.lps / 1000);
  const flow = accumulate(tree, loadAt);
  const out = new Map();
  const vp = (V) => (air.rho * V * V) / 2;
  const areaOf = (a) => section(a.shape || 'rect', a.wMm, a.hMm).area;
  for (const id of tree.order) {
    const s = tree.segOf.get(id), a = attrs[s.run] || {}, Q = flow.get(id) || 0;
    const w = (a.wMm || 0) / 1000, hh = (a.hMm || 0) / 1000, round = a.shape === 'round';
    let V = 0, rate = 0;
    if (w > 0 && hh > 0 && Q > 0) { const L = sectionLoss({ q: Q * 1000, shape: a.shape || 'rect', w: w * 1000, h: hh * 1000, u: 'mm', mat: a.mat || 'galv', air, eps: a.epsM ?? null }); V = L.V; rate = L.rate; }
    // the junction it leaves: the line carrying on is the run, any other line a branch
    // (a junction: two or more pieces leave the node the air reaches it by)
    const fits = [];
    const up = tree.parent.get(s.a);
    const upOut = up ? out.get(up) : null;
    const add = (what, kind, g) => {
      const L = lossFor(kind, g, { standards, rounded });
      if (!L) return;
      const Vref = L.ref === 'upstream' ? (upOut?.V || 0) : L.ref === 'small_end' ? (g.vSmall ?? V) : V;
      fits.push({ what, c: L.c, ref: L.ref, source: L.source, Vref });
    };
    if (up && (tree.children.get(s.a) || []).length >= 2) {
      const isRun = tree.segOf.get(up).line === s.line;
      const tee = junction?.get(s.a) === 'tee';
      const ratio = upOut?.V > 0 ? V / upOut.V : 0;
      const kind = isRun ? (tee ? 'tee_run' : 'tap_run') : (tee ? 'tee_branch' : 'tap_branch');
      add(isRun ? 'Run past a branch' : tee ? 'Branch off a tee' : 'Branch off a tap', kind, { velocityRatio: ratio, angleDeg: 90 });
    }
    for (const b of s.bendInfo || []) {
      if (!(b.deg > 15)) continue;
      add(`${Math.round(b.deg)}° elbow`, 'elbow', { deg: b.deg, round, mitered: b.mitered, rOverW: b.rOverW, aspect: b.aspect });
    }
    for (const v of s.valves || []) {
      if (v !== 'transition') { const c = DUCT_C[v] ?? 0; if (c) fits.push({ what: v, c, ref: 'own', source: { kind: 'typed', label: 'Typed: rounded default', method: 'The rounded default coefficient', verify: true }, Vref: V }); continue; }
      const prev = s.trans?.from, here = s.trans?.to;
      const pa = prev && attrs[prev] ? attrs[prev] : null;
      let g = { areaRatio: 1, includedDeg: 0, expanding: false };
      if (pa && here && pa.wMm && a.wMm) {
        const A0 = areaOf(pa), A1 = areaOf(a);
        const prevFirst = up && tree.segOf.get(up).run === prev;
        const expanding = prevFirst ? A1 > A0 : A0 > A1;
        const dn = (m) => ({ shape: m.shape, w: m.wMm / 25.4, d: m.hMm / 25.4 });
        const t = transitionAt(prevFirst ? dn(pa) : dn(a), prevFirst ? dn(a) : dn(pa), standards);
        const small = Math.min(A0, A1);
        g = { areaRatio: small / Math.max(A0, A1), includedDeg: t.includedDeg, expanding, vSmall: Q > 0 && small > 0 ? Q / (small / 1e6) : V };
      }
      add('Size change', 'transition', g);
    }
    for (const f of fits) f.dp = f.c * vp(f.Vref);
    // (rounded: the sum of the coefficients over the piece's own velocity pressure, as 0.103.0 added it)
    const fit = V > 0 ? (rounded ? fits.reduce((x, f) => x + f.c, 0) * air.rho * V * V / 2 : fits.reduce((x, f) => x + f.dp, 0)) : 0;
    out.set(id, { id, run: s.run, line: s.line, length: s.length, flow: Q, V, rate, friction: rate * s.length, fittings: fit, dp: rate * s.length + fit, nosize: !(w > 0), fits: V > 0 ? fits : [] });
  }
  const res = [];
  for (const t of terminals) {
    const path = pathTo(tree, t.node);
    if (!path.length && t.node !== source) { res.push({ ...t, reached: false }); continue; }
    let dp = 0;
    for (const id of path) dp += out.get(id).dp;
    res.push({ ...t, reached: true, path, dp });
  }
  const crit = res.filter((r) => r.reached).reduce((m, r) => (!m || r.dp > m.dp ? r : m), null);
  for (const r of res) if (r.reached && crit) r.damperPa = crit.dp - r.dp;
  return { segs: [...out.values()], terminals: res, critical: crit };
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lenOf = (pts) => pts.slice(1).reduce((a, p, i) => a + dist(pts[i], p), 0);
const turnDeg = (a, b, c) => {
  const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]];
  const lu = Math.hypot(...u), lv = Math.hypot(...v);
  if (!lu || !lv) return 0;
  return (Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (lu * lv)))) * 180) / Math.PI;
};
/** Arc length (inches) along a run to the point of it nearest p. */
function along(r, p) {
  const at = closestOnRun(r, p);
  let s = 0;
  for (let i = 0; i < at.seg; i++) s += dist(r.pts[i], r.pts[i + 1]);
  return s + at.t * dist(r.pts[at.seg], r.pts[at.seg + 1]);
}
/** The point at arc length s along a polyline. */
function pointAt(pts, s) {
  let acc = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const L = dist(pts[i], pts[i + 1]);
    if (s <= acc + L || i + 2 === pts.length) { const u = L > 0 ? Math.max(0, Math.min(1, (s - acc) / L)) : 0; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u]; }
    acc += L;
  }
  return pts[0].slice();
}
const sameSize = (a, b) => !!a && !!b && a.shape === b.shape && a.w === b.w && (a.d || 0) === (b.d || 0);

/** The takeoff as BimCraft's network: segments between nodes, the sources, the loads. */
export function ductNetwork(job, { standards = {}, truer = false } = {}) {
  const runs = new Map(job.runs.map((r) => [r.id, r]));
  // nodes: a union-find over named ports (a run's ends, the points cut on a run)
  const parent = new Map();
  const find = (k) => { if (!parent.has(k)) parent.set(k, k); let x = k; while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(rb, ra); };
  const end = (r, which) => `${r.id}:${which}`;
  const cuts = new Map(job.runs.map((r) => [r.id, [{ s: 0, port: end(r, 'start') }, { s: lenOf(r.pts), port: end(r, 'end') }]]));
  const cut = (r, s, port) => { cuts.get(r.id).push({ s, port }); return port; };
  const loads = [];   // { key, port, cfm, label, kind, tag }
  const sources = []; // { port, kind, tag, label, run, xy }
  const extra = [];   // segments not on a run: runouts and their flex { port0, port1, pts, size, flex }
  const notes = [];
  const jtype = [];   // [port, 'tee' | 'tap']: what meets where (a tee's ends, a tap or a collar on a run)
  const termCfm = (tag) => job.terminals.find((t) => t.tag === tag)?.cfm ?? 0;
  for (const r of job.runs) {
    for (const [which, e] of [['start', r.start], ['end', r.end]]) {
      const p = which === 'start' ? r.pts[0] : r.pts[r.pts.length - 1];
      const port = end(r, which);
      if (e.k === 'tap' && e.on && runs.has(e.on)) { union(port, cut(runs.get(e.on), along(runs.get(e.on), p), `${e.on}@${r.id}:${which}`)); jtype.push([port, 'tap']); }
      else if (SOURCE[e.k] && (e.k === 'vav_out' ? which === 'start' : true)) {
        const tag = e.k === 'vav_out' ? boxAtStart(job, r) : e.tag || null;
        sources.push({ port, kind: SOURCE[e.k], tag, run: r.id, xy: p, label: e.k === 'vav_out' ? `${tag || 'A box'}'s discharge` : e.k === 'unit' ? `${tag || 'A unit'}` : `${tag ? `${tag}'s riser` : 'A riser'}` });
      } else if (e.k === 'vav_in') {
        const tag = boxAtEnd(job, r);
        const v = tag ? job.vavs.find((x) => x.tag === tag) : null;
        if (v?.cfm) loads.push({ key: `V:${tag}:${r.id}`, port, cfm: v.cfm, label: `${tag}'s inlet`, kind: 'vav', tag });
      } else if (e.k === 'drop' && e.grille) loads.push({ key: `T:${e.grille}`, port, cfm: termCfm(e.grille), label: e.grille, kind: 'terminal', tag: e.grille });
      else if (e.k === 'tee') {
        // the ducts meeting in a tee are one node: the ones it names, else every tee end within 3 ft
        for (const o of job.runs) {
          if (o.id === r.id) continue;
          for (const [w2, e2] of [['start', o.start], ['end', o.end]]) {
            if (e2.k !== 'tee') continue;
            const q = w2 === 'start' ? o.pts[0] : o.pts[o.pts.length - 1];
            const named = (e.with || []).includes(o.id) || (e2.with || []).includes(r.id);
            if (named || dist(p, q) < 36) { union(port, end(o, w2)); jtype.push([port, 'tee']); }
          }
        }
      }
    }
  }
  // the air devices: on a run's collar, or fed by their runout (round pipe from a tap, then flex)
  for (const c of job.collars || []) {
    const r = runs.get(c.run);
    if (!r || !c.grille) continue;
    jtype.push([`${r.id}@C:${c.grille}`, 'tap']);
    loads.push({ key: `T:${c.grille}`, port: cut(r, along(r, c.xy), `${r.id}@C:${c.grille}`), cfm: termCfm(c.grille), label: c.grille, kind: 'terminal', tag: c.grille });
  }
  for (const t of job.terminals) {
    const f = t.feed;
    const r = f && runs.get(f.run);
    if (!r) continue;
    const neck = t.neck?.w ? (t.neck.shape === 'round' || !t.neck.d ? { shape: 'round', w: t.neck.w } : { shape: 'rect', w: t.neck.w, d: t.neck.d }) : null;
    const tapPort = f.atEnd ? end(r, f.atEnd) : cut(r, along(r, f.tap), `${r.id}@F:${t.tag}`);
    if (!f.atEnd) jtype.push([tapPort, 'tap']);
    const hard = f.atEnd ? [] : [f.tap, ...(f.path || [])];
    let port = tapPort;
    if (hard.length >= 2 && lenOf(hard) > 1) { extra.push({ port0: port, port1: `R:${t.tag}`, pts: hard, size: neck || r.segs[r.segs.length - 1]?.size, label: `${t.tag}'s runout` }); port = `R:${t.tag}`; }
    if (!f.noFlex) {
      const from = hard.length ? hard[hard.length - 1] : f.atEnd === 'start' ? r.pts[0] : r.pts[r.pts.length - 1];
      const ft = t.xy ? Math.max(dist(from, t.xy) / 12, f.flex || !hard.length ? FLEX_FT : 0) : FLEX_FT;
      if (ft > 0.1 && neck) { extra.push({ port0: port, port1: `X:${t.tag}`, pts: [from, pointAt([from, t.xy || from], ft * 12)], ftOver: ft, size: { shape: 'round', w: neck.w }, flex: true, label: `${t.tag}'s flex` }); port = `X:${t.tag}`; }
    }
    loads.push({ key: `T:${t.tag}`, port, cfm: t.cfm ?? 0, label: t.tag, kind: 'terminal', tag: t.tag });
  }
  // a run's piece i as the air sees it (0.104.0, Fittings: Formulas): a lined duct's clear airway - the drawn size when the
  // drawings are clear inside, else the drawn size less the liner on every side - over the roughness of the liner's face
  const airway = (r, i) => {
    const sg = r.segs[Math.max(0, Math.min(r.segs.length - 1, i))];
    const size = sg?.size;
    if (!truer || !size?.w || sg.wall !== 'lined') return { size, eps: null };
    const Lr = jobLiner(job, standards);
    const t = Number.isFinite(sg.liner) && sg.liner > 0 ? sg.liner : Lr.t;
    const clear = size.shape === 'round' ? { ...size, w: size.w - 2 * t } : { ...size, w: size.w - 2 * t, d: (size.d || size.w) - 2 * t };
    const mm = standards?.roughnessMm?.[job.spec?.linerFace === 'sprayed' ? 'linerSprayedMm' : 'linerFacedMm'];
    return { size: Lr.clear ? size : clear, eps: Number.isFinite(mm) && mm > 0 ? mm / 1000 : null, lined: true };
  };
  // a run's pieces: cut where something leaves it and where its size changes
  const segs = [];
  const attrs = {};
  for (const r of job.runs) {
    const L = [0];
    for (let i = 1; i < r.pts.length; i++) L.push(L[i - 1] + dist(r.pts[i - 1], r.pts[i]));
    const list = cuts.get(r.id);
    for (let i = 1; i < r.pts.length - 1; i++) if (!sameSize(r.segs[i - 1]?.size, r.segs[i]?.size)) list.push({ s: L[i], port: `${r.id}#v${i}`, transition: true });
    list.sort((a, b) => a.s - b.s);
    // points within an inch are one node (a tap at the run's end)
    const pts = [];
    for (const c of list) {
      const last = pts[pts.length - 1];
      if (last && c.s - last.s < 1) { union(last.port, c.port); if (c.transition) last.transition = true; continue; }
      pts.push({ ...c });
    }
    for (let k = 0; k + 1 < pts.length; k++) {
      const A = pts[k], B = pts[k + 1];
      if (B.s - A.s < 0.5) continue;
      // the vertices between, the bends at them, and the piece's size (the polyline piece its middle is on)
      const verts = [pointAt(r.pts, A.s)];
      const bends = [], bendInfo = [];
      // (the elbow at a vertex: its turn and, for the correlations, the elbow the 3D makes there)
      const bendAt = (i) => {
        const deg = turnDeg(r.pts[i - 1], r.pts[i], r.pts[i + 1]);
        bends.push(deg);
        const sz = airway(r, i - 1).size;
        bendInfo.push({ deg, ...(truer && sz?.w ? elbowAt(r, i, sz, standards) : { mitered: false, rOverW: 1, aspect: 1 }) });
      };
      // (a corner the piece starts at - cut there by a size change or a tap - is its elbow, once)
      for (let i = 1; i < r.pts.length - 1; i++) if (Math.abs(L[i] - A.s) <= 0.5) bendAt(i);
      for (let i = 1; i < r.pts.length - 1; i++) if (L[i] > A.s + 0.5 && L[i] < B.s - 0.5) { verts.push(r.pts[i]); bendAt(i); }
      verts.push(pointAt(r.pts, B.s));
      const mid = (A.s + B.s) / 2;
      const pi = Math.max(0, L.findIndex((x, i) => i > 0 && x >= mid) - 1);
      const size = r.segs[Math.min(pi, r.segs.length - 1)]?.size;
      const id = `${r.id}:${k}`;
      const aw = airway(r, pi);
      attrs[id] = attrsOf(aw.size, r.id, aw.eps, size);
      segs.push({ id, run: id, line: r.id, a: A.port, b: B.port, verts: verts.map((p) => [p[0] * IN * 1000, p[1] * IN * 1000, 0]), length: (B.s - A.s) * IN, dz: 0, bends, bendInfo, valves: A.transition ? ['transition'] : [], ...(A.transition && k > 0 ? { trans: { from: `${r.id}:${k - 1}`, to: id } } : {}) });
    }
  }
  for (const x of extra) {
    const id = `${x.label}`;
    const ft = x.ftOver ?? lenOf(x.pts) / 12;
    const bends = [];
    for (let i = 1; i < x.pts.length - 1; i++) bends.push(turnDeg(x.pts[i - 1], x.pts[i], x.pts[i + 1]));
    attrs[id] = { ...attrsOf(x.size, x.label), ...(x.flex ? { mat: 'flex' } : {}) };
    segs.push({ id, run: id, line: x.label, flex: !!x.flex, a: x.port0, b: x.port1, verts: x.pts.map((p) => [p[0] * IN * 1000, p[1] * IN * 1000, 0]), length: ft * 0.3048, dz: 0, bends, valves: [] });
  }
  for (const s of segs) { s.a = find(s.a); s.b = find(s.b); }
  // one load per device: its feed (added last) over a drop or a collar naming it too
  const byKey = new Map();
  for (const l of loads) byKey.set(l.key, l);
  loads.length = 0;
  loads.push(...byKey.values());
  for (const l of loads) l.node = find(l.port);
  for (const s of sources) s.node = find(s.port);
  // what each node is: a tee (the ducts that meet in one), else a tap or a collar on a run
  const junction = new Map();
  for (const [port, type] of jtype) { const n = find(port); if (type === 'tee' || !junction.has(n)) junction.set(n, type); }
  return { segs, attrs, loads, sources, notes, junction };
}

function attrsOf(size, label, eps = null, shown = size) {
  if (!size?.w) return { label };
  const round = size.shape === 'round';
  return { shape: round ? 'round' : size.shape === 'oval' ? 'oval' : 'rect', wMm: size.w * 25.4, hMm: (round ? size.w : size.d || size.w) * 25.4, mat: 'galv', label: sizeText(shown || size), ...(eps ? { epsM: eps } : {}) };
}

/** Each system's pressure drop (see the top of the file). standards: Takeoff Standards (the friction rates). */
export function pressureDrop(job, { standards = {}, fittings = null } = {}) {
  // Fittings: Formulas (a new takeoff's choice) or Rounded values (what a takeoff with no choice keeps); the air: the takeoff's
  const mode = (fittings || job.pressure?.fittings) === 'formulas' ? 'formulas' : 'rounded';
  const rounded = mode === 'rounded', air = jobAir(job);
  const net = ductNetwork(job, { standards, truer: !rounded });
  const F = standards.frictionInWg || {};
  // the segments each source reaches (a part fed from two sources is taken from the first one met)
  const adj = new Map();
  for (const s of net.segs) for (const n of [s.a, s.b]) { if (!adj.has(n)) adj.set(n, []); adj.get(n).push(s); }
  const taken = new Set();
  const systems = [];
  const order = [...net.sources].sort((a, b) => ({ unit: 0, riser: 1, box: 2 }[a.kind] - { unit: 0, riser: 1, box: 2 }[b.kind]) || String(a.tag).localeCompare(String(b.tag)));
  for (const src of order) {
    if (taken.has(src.node)) continue;
    // the part this source reaches
    const seen = new Set([src.node]), mine = new Set(), todo = [src.node];
    while (todo.length) {
      const n = todo.pop();
      for (const s of adj.get(n) || []) {
        if (mine.has(s.id)) continue;
        mine.add(s.id);
        const far = s.a === n ? s.b : s.a;
        if (!seen.has(far)) { seen.add(far); todo.push(far); }
      }
    }
    if (!mine.size) continue;
    for (const n of seen) taken.add(n);
    const line = job.runs.find((r) => r.id === src.run);
    const sys = line?.sys || 'SA';
    const terminals = net.loads.filter((l) => seen.has(l.node) && l.cfm > 0).map((l) => ({ key: l.key, node: l.node, lps: l.cfm * LPS_PER_CFM, label: l.label, kind: l.kind, tag: l.tag, cfm: l.cfm }));
    if (!terminals.length) continue;
    const segs = net.segs.filter((s) => mine.has(s.id));
    const rateIn = sys === 'SA' ? (src.kind === 'box' ? F.supplyDownstream : F.supplyUpstream) : sys === 'RA' ? F.return : sys === 'EA' ? F.exhaust : sys === 'OA' ? F.outside : F.return;
    const res = analyze({ segs, source: src.node, terminals, attrs: net.attrs, air, rounded, standards, junction: net.junction });
    const segOut = new Map(res.segs.map((x) => {
      const g = segs.find((s) => s.id === x.id);
      return [x.id, { run: g.line, size: net.attrs[x.id]?.label || '', cfm: x.flow / (LPS_PER_CFM / 1000), fpm: x.V * FPM_PER_MS, rate: x.rate * RATE, ft: x.length / 0.3048, friction: x.friction / PA_PER_INWG, fittings: x.fittings / PA_PER_INWG, inWg: x.dp / PA_PER_INWG, fits: x.fits.map((f) => ({ what: f.what, c: f.c, ref: f.ref, source: f.source, inWg: f.dp / PA_PER_INWG })), ...(g.flex ? { flex: true } : {}), ...(x.nosize ? { nosize: true } : {}) }];
    }));
    const lineOf = (id) => segs.find((s) => s.id === id)?.line;
    const devices = res.terminals.filter((t) => t.reached).map((t) => ({
      tag: t.tag, kind: t.kind, label: t.label, cfm: t.cfm, inWg: t.dp / PA_PER_INWG, damperInWg: (t.damperPa || 0) / PA_PER_INWG,
      path: [...new Set(t.path.map(lineOf).filter((x) => x && job.runs.some((r) => r.id === x)))],
    })).sort((a, b) => b.inWg - a.inWg);
    const crit = res.critical;
    systems.push({
      key: `${src.kind}:${src.tag || src.run}`, sys, source: { kind: src.kind, tag: src.tag, label: src.label, xy: src.xy, run: src.run },
      cfm: terminals.reduce((a, t) => a + t.cfm, 0), inWg: crit ? crit.dp / PA_PER_INWG : 0, critical: crit?.tag || null,
      devices, path: crit ? crit.path.map((id) => segOut.get(id)) : [], pieces: [...segOut.values()],
      unsized: [...segOut.values()].filter((p) => p.nosize).map((p) => p.run),
      rate: rateIn || null,
    });
  }
  // what no source reaches: devices with air on duct that comes from nowhere the takeoff names
  const reached = new Set(systems.flatMap((s) => s.devices.map((d) => `${d.kind}:${d.tag}`)));
  const loose = [...new Set(net.loads.filter((l) => l.cfm > 0 && !reached.has(`${l.kind}:${l.tag}`)).map((l) => l.label))];
  return { systems, loose, notes: net.notes, air, fittings: mode };
}

/** A pressure as the shop writes it: 0.32" w.g. */
export const inWgText = (v) => `${(Math.round(v * 100) / 100).toFixed(2)}" w.g.`;
