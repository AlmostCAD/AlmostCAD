// Dampers and access panels on a plan's ducts (pure): the marks a drafter puts on a duct run, found where they are
// drawn, so the takeoff can count them and the shop can see them on the run. Everything is measured in points, y up,
// and the symbol sizes below are the ones drawn at 1/8" = 1'-0" (9 points a foot), scaled by ptPerFt / 9.
//
//   readMarks(page, plan, { ptPerFt, stretches }) -> [{ kind, at: [x, y], stretch (id), how, conf, text }]
//   dampersInRunouts(texts) -> true when the notes ask for a volume damper in every runout / branch
//
//   kind  'fd' fire damper | 'sd' smoke damper | 'fsd' combination fire / smoke damper | 'vd' manual volume damper |
//         'bdd' backdraft damper | 'md' motorized damper | 'ap' access panel / door | 'hc' duct coil (HC-1) |
//         'edh' electric duct heater (EDH-1)
//   at    the point on that stretch's centreline; stretch is its id
//   how   'label' (a text mark was read) | 'symbol' (the drawn symbol only)
//   conf  'confirmed' (text and symbol agree, or the symbol is unmistakable) | 'review' (one guess too many)
//
// The rules, in shop words:
//  - Fire damper: a hollow triangle (equilateral, sides 6 pt) in a thin black pen, its point on a line that runs
//    across the duct and a little past both walls. That line is the damper; it counts once on every stretch it
//    crosses (one wall, two ducts through it = two dampers). The word FD (F.D. / FSD / FS / SD) beside the triangle
//    makes it 'confirmed'; a triangle with no word is 'symbol' + 'review'. A word with no triangle near it takes the
//    nearest stretch within 3 ft: 'label' + 'review'.
//  - Volume damper: a thin black line (0.5 to 1.05 pt) across a stretch, square to it (10 degrees), centred on it, as
//    long as the duct is wide plus 3 to 12 pt, with a small hook (2.0 to 2.6 pt, square to the line) on one end.
//    Only lines that really sit across a stretch count (that is what keeps the hatching and the leaders out). A line
//    like that with no hook is NOT reported: ends of fittings and breaks are drawn the same. The words VD / MVD / OBD
//    (volume) and BDD (backdraft) beside a duct count too: 'label' + 'review', or they confirm the symbol when one
//    is near.
//  - Smoke / combination dampers: drawn as a fire damper is; the word beside the triangle says which (SD smoke, FSD
//    / FS fire and smoke, FD fire) - round 7: each its own kind, as the legends list them.
//  - Motorized damper: the words MOD / MD (no symbol of its own): the stretch nearest the word, 'label' + 'review'.
//  - Duct coil / heater (round 7: a rooftop unit's HC-1 in its supply): its tag HC-n (DHC, RHC, HWC) or EDH-n beside a
//    duct, the stretch nearest it, 'label' + 'review' (the coil's own box is drawn as the duct is).
//  - Access panel / door: the words AP, AD, ACCESS PANEL, ACCESS DOOR; a leader from the text that ends on a duct
//    puts the panel at the end ('label' + 'confirmed'); a leader that stops short of a duct, or none, gives the nearest
//    stretch within 3 ft of its end (or of the text): 'review'.
//  - One physical mark is one entry: two of a kind on a stretch closer than half its width are one.
import { drawnSegs, SegIndex, distToSeg } from './geom.js';
import { leaderOfLabel } from './ducts.js';

const DEG = Math.PI / 180;
const FD_WORD = /^(FD|F\.D\.?|FSD|F\.S\.D\.?|FS|SD|S\.D\.?)$/;
const VD_WORD = /^(VD|MVD|OBD|BDD)$/;
const MD_WORD = /^(MOD|M\.O\.D\.?|MD|M\.D\.?)$/;
/** A rated damper's kind by the word beside its triangle: fire, smoke, or both. */
const fireKind = (t) => (/^(FSD|F\.S\.D\.?|FS)$/.test(t || '') ? 'fsd' : /^(SD|S\.D\.?)$/.test(t || '') ? 'sd' : 'fd');
const AP_WORD = /^(AP|AD|A\.P\.?|A\.D\.?)$/;
const HC_WORD = /^(HC|DHC|RHC|HWC)-?\d{1,3}[A-Z]?$/;
const EDH_WORD = /^EDH-?\d{1,3}[A-Z]?$/;

const dark = (c) => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c || '#000000');
  if (!m) return true;
  return 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16) < 64;
};

/** The thin black solid pen the marks are drawn with (0.5 to 1.05 pt: finer is a leader, heavier is the duct itself). */
function penSegs(pg, segs) {
  const ok = pg.paths.map((p) => (p.paint === 's' || p.paint === 'b') && !p.dash && p.w >= 0.5 && p.w <= 1.05 && dark(p.color));
  const out = [];
  for (const s of segs) {
    if (!ok[s.p]) continue;
    const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    if (L < 1) continue;
    out.push({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, L, ux: (s.x2 - s.x1) / L, uy: (s.y2 - s.y1) / L });
  }
  return out;
}

const near = (x, y, px, py, tol) => Math.abs(x - px) <= tol && Math.abs(y - py) <= tol;

/** Hollow equilateral triangles in the pen (sides about `side` points): [{ v: [[x, y] x3], c: [x, y], side }]. */
export function findTriangles(pen, idx, side) {
  const lo = 0.8 * side, hi = 1.25 * side, tol = 0.45;
  const found = new Map();
  const cands = pen.filter((g) => g.L >= lo && g.L <= hi);
  for (const A of cands) {
    for (const [vx, vy, px, py] of [[A.x1, A.y1, A.x2, A.y2], [A.x2, A.y2, A.x1, A.y1]]) {
      for (const i of idx.query(vx - tol, vy - tol, vx + tol, vy + tol)) {
        const B = idx.segs[i];
        if (B === A || B.L < lo || B.L > hi || Math.abs(B.L - A.L) > 0.12 * A.L + 0.3) continue;
        let qx, qy;
        if (near(B.x1, B.y1, vx, vy, tol)) { qx = B.x2; qy = B.y2; } else if (near(B.x2, B.y2, vx, vy, tol)) { qx = B.x1; qy = B.y1; } else continue;
        if (Math.abs(Math.hypot(qx - px, qy - py) - A.L) > 0.12 * A.L + 0.3) continue;
        // the third side closes it
        let closed = false;
        for (const j of idx.query(Math.min(px, qx) - tol, Math.min(py, qy) - tol, Math.max(px, qx) + tol, Math.max(py, qy) + tol)) {
          const C = idx.segs[j];
          if (C === A || C === B) continue;
          if ((near(C.x1, C.y1, px, py, tol) && near(C.x2, C.y2, qx, qy, tol)) || (near(C.x2, C.y2, px, py, tol) && near(C.x1, C.y1, qx, qy, tol))) { closed = true; break; }
        }
        if (!closed) continue;
        const c = [(vx + px + qx) / 3, (vy + py + qy) / 3];
        const key = `${Math.round(c[0])},${Math.round(c[1])}`;
        if (!found.has(key)) found.set(key, { v: [[vx, vy], [px, py], [qx, qy]], c, side: A.L });
      }
    }
  }
  return [...found.values()];
}

/**
 * The line a triangle's point sits on: a pen line leaving one corner along the triangle's own axis (away from it),
 * followed on through collinear pieces. -> { p: [x, y] (the corner), q: [x, y] (the far end), d: [ux, uy] } or null.
 */
export function triangleLine(tri, idx, side) {
  let best = null;
  for (const V of tri.v) {
    const ax = V[0] - tri.c[0], ay = V[1] - tri.c[1];
    const al = Math.hypot(ax, ay);
    const u = [ax / al, ay / al];
    for (const i of idx.query(V[0] - 0.6, V[1] - 0.6, V[0] + 0.6, V[1] + 0.6)) {
      const G = idx.segs[i];
      if (Math.abs(G.ux * u[1] - G.uy * u[0]) > Math.sin(12 * DEG)) continue;
      if (distToSeg(V[0], V[1], G) > 0.5) continue;
      const t1 = (G.x1 - V[0]) * u[0] + (G.y1 - V[1]) * u[1], t2 = (G.x2 - V[0]) * u[0] + (G.y2 - V[1]) * u[1];
      if (Math.min(t1, t2) < -0.6) continue;
      let tmax = Math.max(t1, t2);
      // on through the pieces that continue it
      for (let hop = 0; hop < 4; hop++) {
        const ex = V[0] + u[0] * tmax, ey = V[1] + u[1] * tmax;
        let nxt = null;
        for (const j of idx.query(ex - 0.5, ey - 0.5, ex + 0.5, ey + 0.5)) {
          const H = idx.segs[j];
          if (H === G || Math.abs(H.ux * u[1] - H.uy * u[0]) > Math.sin(4 * DEG)) continue;
          const s1 = (H.x1 - V[0]) * u[0] + (H.y1 - V[1]) * u[1], s2 = (H.x2 - V[0]) * u[0] + (H.y2 - V[1]) * u[1];
          const far = Math.max(s1, s2);
          if (far > tmax + 0.3 && Math.min(s1, s2) <= tmax + 0.5 && distToSeg(ex, ey, H) < 0.5) { nxt = far; break; }
        }
        if (nxt == null) break;
        tmax = nxt;
      }
      if (tmax >= 2.5 * (side / 6) && (!best || tmax > best.t)) best = { p: V, q: [V[0] + u[0] * tmax, V[1] + u[1] * tmax], d: u, t: tmax };
    }
  }
  return best;
}

/** A stretch with what the checks below need: its ends, unit direction, length, width, id. */
function prep(stretches) {
  return stretches.map((st, i) => {
    const dx = st.b[0] - st.a[0], dy = st.b[1] - st.a[1];
    const L = Math.hypot(dx, dy);
    return { st, id: st.id || `s${i + 1}`, a: st.a, b: st.b, L, ex: L ? dx / L : 1, ey: L ? dy / L : 0, w: st.dPt || 0 };
  });
}

/** Where a segment (p to q) crosses a stretch's centreline and across the whole duct: { u (along), pt } or null. */
function crossing(P, p, q, minSin = Math.sin(60 * DEG), reach = 1.5) {
  const dx = q[0] - p[0], dy = q[1] - p[1];
  const Lg = Math.hypot(dx, dy);
  if (!Lg || !P.L) return null;
  const dux = dx / Lg, duy = dy / Lg;
  const cross = dux * P.ey - duy * P.ex;
  if (Math.abs(cross) < minSin) return null;
  // p + t d = a + u e
  const rx = P.a[0] - p[0], ry = P.a[1] - p[1];
  const t = (rx * P.ey - ry * P.ex) / cross;
  const u = (rx * duy - ry * dux) / cross;
  if (u < -1 || u > P.L + 1) return null;
  const half = P.w / 2 / Math.abs(cross);
  // the line reaches (about) both walls
  if (t - half < -reach || t + half > Lg + reach) return null;
  const uu = Math.max(0, Math.min(P.L, u));
  return { u: uu, t, pt: [P.a[0] + P.ex * uu, P.a[1] + P.ey * uu] };
}

/** The stretch nearest a point within `reach`, and the point on its centreline: { P, pt, u, d } or null. */
function nearestStretch(Ps, x, y, reach) {
  let best = null;
  for (const P of Ps) {
    const u = Math.max(0, Math.min(P.L, (x - P.a[0]) * P.ex + (y - P.a[1]) * P.ey));
    const pt = [P.a[0] + P.ex * u, P.a[1] + P.ey * u];
    const d = Math.hypot(x - pt[0], y - pt[1]);
    if (d <= reach + P.w / 2 && (!best || d < best.d)) best = { P, pt, u, d };
  }
  return best;
}

const upper = (t) => String(t || '').toUpperCase().replace(/\s+/g, ' ').trim();

/** The marks' words in the view: { kind, text, x, y, box, ang, size }. */
function markWords(page, region) {
  const inR = (o) => o.cx >= region[0] && o.cx <= region[2] && o.cy >= region[1] && o.cy <= region[3];
  const out = [];
  for (const w of page.words || []) {
    if (!inR(w)) continue;
    const t = upper(w.t);
    const kind = FD_WORD.test(t) ? 'fd' : VD_WORD.test(t) ? (t === 'BDD' ? 'bdd' : 'vd') : MD_WORD.test(t) ? 'md' : AP_WORD.test(t) ? 'ap' : HC_WORD.test(t) ? 'hc' : EDH_WORD.test(t) ? 'edh' : null;
    if (kind) out.push({ kind, text: t, x: w.cx, y: w.cy, box: [w.x0, w.y0, w.x1, w.y1], ang: w.ang || 0, size: w.size || 8 });
  }
  // ACCESS DOOR / ACCESS PANEL: two words on one line
  for (const l of page.lines || []) {
    const ws = l.words || [];
    for (let i = 0; i + 1 < ws.length; i++) {
      if (upper(ws[i].t) !== 'ACCESS' || !/^(DOOR|PANEL)S?$/.test(upper(ws[i + 1].t))) continue;
      const a = ws[i], b = ws[i + 1];
      const box = [Math.min(a.x0, b.x0), Math.min(a.y0, b.y0), Math.max(a.x1, b.x1), Math.max(a.y1, b.y1)];
      const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;
      if (!inR({ cx, cy })) continue;
      out.push({ kind: 'ap', text: `ACCESS ${upper(b.t)}`, x: cx, y: cy, box, ang: l.ang || 0, size: l.size || a.size || 8 });
    }
  }
  return out;
}

/** Hooked volume damper lines across stretches: [{ P, u, pt }]. */
function findVdLines(pen, idx, Ps, s, triVerts) {
  const out = [];
  const grid = new Map();
  const cell = 24;
  for (const P of Ps) {
    const x0 = Math.min(P.a[0], P.b[0]) - P.w - 6, x1 = Math.max(P.a[0], P.b[0]) + P.w + 6;
    const y0 = Math.min(P.a[1], P.b[1]) - P.w - 6, y1 = Math.max(P.a[1], P.b[1]) + P.w + 6;
    for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) {
      for (let gy = Math.floor(y0 / cell); gy <= Math.floor(y1 / cell); gy++) {
        const k = gx * 100003 + gy;
        (grid.get(k) || grid.set(k, []).get(k)).push(P);
      }
    }
  }
  const nearTri = (x, y) => triVerts.some(([tx, ty]) => Math.abs(tx - x) < 0.8 && Math.abs(ty - y) < 0.8);
  for (const G of pen) {
    if (G.L < 3 * s || G.L > 80 * s) continue;
    const mx = (G.x1 + G.x2) / 2, my = (G.y1 + G.y2) / 2;
    const cands = grid.get(Math.floor(mx / cell) * 100003 + Math.floor(my / cell));
    if (!cands) continue;
    for (const P of cands) {
      if (!P.w) continue;
      const over = G.L - P.w;
      if (over < 3 * s || over > 12 * s) continue;
      const cross = G.ux * P.ey - G.uy * P.ex;
      if (Math.abs(cross) < Math.sin(80 * DEG)) continue;
      const lat = (mx - P.a[0]) * -P.ey + (my - P.a[1]) * P.ex;
      const u = (mx - P.a[0]) * P.ex + (my - P.a[1]) * P.ey;
      // centred on the duct; at a stretch's end counts (the damper is where the stretch stops)
      if (Math.abs(lat) > 1.5 || u < -1.5 || u > P.L + 1.5) continue;
      if (nearTri(G.x1, G.y1) || nearTri(G.x2, G.y2)) continue;
      // the hook: a short pen line square to it, sharing an end
      let hooked = false;
      for (const [ex, ey] of [[G.x1, G.y1], [G.x2, G.y2]]) {
        for (const i of idx.query(ex - 0.45, ey - 0.45, ex + 0.45, ey + 0.45)) {
          const H = idx.segs[i];
          if (H === G || H.L < 1.7 * s || H.L > 2.9 * s) continue;
          if (Math.abs(H.ux * G.ux + H.uy * G.uy) > Math.sin(10 * DEG)) continue;
          if (near(H.x1, H.y1, ex, ey, 0.45) || near(H.x2, H.y2, ex, ey, 0.45)) { hooked = true; break; }
        }
        if (hooked) break;
      }
      if (hooked) {
        const uu = Math.max(0, Math.min(P.L, u));
        out.push({ P, u: uu, pt: [P.a[0] + P.ex * uu, P.a[1] + P.ey * uu] });
      }
    }
  }
  return out;
}

/**
 * Reads the dampers and access panels of one plan view. page = setread's page; plan = readPlan's plan (region, and
 * segs / index when it kept them); opts: { ptPerFt, stretches (readDucts's: { id, a, b, dPt }) }.
 */
export function readMarks(page, plan, { ptPerFt, stretches = [] } = {}) {
  if (!ptPerFt || !stretches.length || !page?.pg) return [];
  const pg = page.pg;
  const region = plan.region || pg.view;
  const s = ptPerFt / 9;
  const Ps = prep(stretches);
  const pad = 30;
  const segs = plan.segs || drawnSegs(pg).filter((g) => Math.max(g.x1, g.x2) >= region[0] - pad && Math.min(g.x1, g.x2) <= region[2] + pad && Math.max(g.y1, g.y2) >= region[1] - pad && Math.min(g.y1, g.y2) <= region[3] + pad);
  const pen = penSegs(pg, segs);
  const idx = new SegIndex(pen);
  const inR = (p) => p[0] >= region[0] && p[0] <= region[2] && p[1] >= region[1] && p[1] <= region[3];
  const words = markWords(page, region);
  const marks = [];
  const add = (kind, hit, how, conf, text) => marks.push({ kind, at: hit.pt, stretch: hit.P.id, how, conf, text, _u: hit.u, _P: hit.P });
  const reach3 = 3 * ptPerFt;

  // fire dampers: a triangle and the line it sits on, matched to the FD words one to one
  const tris = findTriangles(pen, idx, 6 * s).filter((t) => t.c[0] >= region[0] - 20 && t.c[0] <= region[2] + 20 && t.c[1] >= region[1] - 20 && t.c[1] <= region[3] + 20);
  const fdWords = words.filter((w) => w.kind === 'fd');
  const triLines = tris.map((t) => ({ t, line: triangleLine(t, idx, 6 * s) })).filter((e) => e.line);
  const pairs = [];
  fdWords.forEach((w, wi) => triLines.forEach((e, ti) => {
    const d = Math.hypot(w.x - e.t.c[0], w.y - e.t.c[1]);
    if (d <= reach3) pairs.push({ wi, ti, d });
  }));
  pairs.sort((a, b) => a.d - b.d);
  const wDone = new Set(), tDone = new Set(), wordOf = new Map();
  for (const p of pairs) {
    if (wDone.has(p.wi) || tDone.has(p.ti)) continue;
    wDone.add(p.wi); tDone.add(p.ti);
    wordOf.set(p.ti, p.wi);
  }
  triLines.forEach((e, ti) => {
    const wi = wordOf.get(ti);
    const w = wi == null ? null : fdWords[wi];
    const hits = [];
    for (const P of Ps) {
      const c = crossing(P, e.line.p, e.line.q);
      if (c) hits.push({ P, ...c });
    }
    // two ducts side by side are apart by more than a width: closer than half of one is a duct met twice
    const kept = [];
    for (const h of hits.sort((a, b) => a.t - b.t)) {
      if (!kept.some((k) => Math.hypot(k.pt[0] - h.pt[0], k.pt[1] - h.pt[1]) < 0.5 * Math.min(k.P.w, h.P.w))) kept.push(h);
    }
    for (const h of kept) if (inR(h.pt)) add(fireKind(w?.text), h, w ? 'label' : 'symbol', w ? 'confirmed' : 'review', w ? w.text : '');
    if (!kept.length && wi != null) wDone.delete(wi); // its triangle is on no duct: the word alone, below
  });
  // a word with no triangle (or none across a duct): the stretch nearest it
  fdWords.forEach((w, wi) => {
    if (wDone.has(wi)) return;
    const h = nearestStretch(Ps, w.x, w.y, reach3);
    if (h && inR(h.pt)) add(fireKind(w.text), h, 'label', 'review', w.text);
  });

  // volume dampers: the hooked lines across stretches
  const triVerts = tris.flatMap((t) => t.v);
  for (const h of findVdLines(pen, idx, Ps, s, triVerts)) if (inR(h.pt)) add('vd', h, 'symbol', 'confirmed', '');
  const dedupe = () => {
    const out = [];
    for (const m of marks) {
      // (a mark at the joint of two lengths is met by both: the same point)
      const twin = out.find((o) => o.kind === m.kind && (o.stretch === m.stretch ? Math.abs(o._u - m._u) : Math.hypot(o.at[0] - m.at[0], o.at[1] - m.at[1])) < 0.5 * Math.min(o._P.w, m._P.w));
      if (!twin) { out.push(m); continue; }
      // the same mark twice: keep the surer, and the word if either has it
      if (m.conf === 'confirmed' && twin.conf !== 'confirmed') Object.assign(twin, { at: m.at, how: m.how, conf: m.conf, _u: m._u });
      if (!twin.text && m.text) twin.text = m.text;
    }
    marks.length = 0;
    marks.push(...out);
  };
  dedupe();
  // their words (VD / MVD / OBD, BDD, MOD, a coil's or heater's tag): a symbol of the kind within reach is the word's mark,
  // else the word stands
  for (const w of words.filter((x) => x.kind === 'vd' || x.kind === 'bdd' || x.kind === 'md' || x.kind === 'hc' || x.kind === 'edh')) {
    const h = nearestStretch(Ps, w.x, w.y, reach3);
    if (!h || !inR(h.pt)) continue;
    const sym = marks.find((m) => m.kind === w.kind && !m.text && Math.hypot(m.at[0] - w.x, m.at[1] - w.y) <= reach3 + m._P.w / 2);
    if (sym) { sym.text = w.text; sym.how = 'label'; sym.conf = 'confirmed'; continue; }
    add(w.kind, h, 'label', 'review', w.text);
  }

  // access panels: the leader's end, else the stretch nearest the words
  const thin = (g) => {
    const p = pg.paths[g.p];
    return !!p && (p.paint === 's' || p.paint === 'b') && !p.dash && p.w <= 0.4 && dark(p.color);
  };
  const lindex = plan.index && plan.segs ? plan.index : new SegIndex(segs);
  for (const w of words.filter((x) => x.kind === 'ap')) {
    const end = leaderOfLabel(w.box, segs, lindex, thin, { ang: w.ang, pad: 8 });
    // a leader's end on a duct (within its walls and a little) is the panel; short of one, the duct nearest the
    // end is a guess to review (an arrow often points at a grille or a ceiling panel beside the duct)
    const onLeader = end ? nearestStretch(Ps, end[0], end[1], 3) : null;
    if (onLeader && inR(onLeader.pt)) { add('ap', onLeader, 'label', 'confirmed', w.text); continue; }
    const h = (end && nearestStretch(Ps, end[0], end[1], reach3)) || nearestStretch(Ps, w.x, w.y, reach3);
    if (h && inR(h.pt)) add('ap', h, 'label', 'review', w.text);
  }
  dedupe();
  return marks.map(({ _u, _P, ...m }) => m);
}

const DAMPER = /\b(?:(?:MANUAL |BALANCING |OPPOSED BLADE )?(?:VOLUME|BALANCING) DAMPERS?|OPPOSED BLADE DAMPERS?|(?:MVD|MBD|VD)S?)\b/;
const RUNOUT = /\bRUN ?OUTS?\b|\bBRANCH(?:ES)?\b|\bTAKE ?OFFS?\b|\bDIFFUSER (?:DROPS?|CONNECTIONS?|NECKS?)\b/;
const NOT = /\b(?:NOT|NO|NEITHER|WITHOUT|OMIT|OMITTED|EXCLUDING)\b/;

/**
 * Do the notes ask for a volume damper in every runout / branch? texts = lines of text (callers may join them).
 * "PROVIDE MANUAL VOLUME DAMPERS IN ALL RUN-OUTS TO DIFFUSERS", "ALL BRANCH DUCTS SHALL HAVE VOLUME DAMPERS": yes;
 * a sentence that says "not" / "no" is not a requirement, nor is one about dampers somewhere else (a fire wall).
 */
export function dampersInRunouts(texts) {
  const joined = (Array.isArray(texts) ? texts : [texts]).map((t) => String(t ?? '')).join(' ').toUpperCase();
  // a sentence ends at a period after a word of three letters, at a semicolon, or before the number of the next note
  const sentences = joined.split(/(?<=[A-Z]{3})\.\s+|;\s+|\s(?=\d{1,2}\.\s+[A-Z])/);
  for (const raw of sentences) {
    const t = raw.replace(/[-‐-―_/]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!DAMPER.test(t) || !RUNOUT.test(t) || NOT.test(t.replace(/\bNO\.? ?\d+/g, ''))) continue;
    return true;
  }
  return false;
}
