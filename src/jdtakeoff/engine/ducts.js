// Duct runs on a plan (pure), from the linework: a duct is drawn as two parallel walls its width apart (to scale),
// so walls are paired the way matchline (BSD-3) pairs a building's wall lines - neighbours within reach, parallel,
// overlapping, with no third wall between them and no ladder of equal steps (hatching). Collinear pairs of one width
// join into straight stretches; each stretch takes the size label nearest it (12"x10" SA, 22"/18", 8"Ø) whose plan
// width agrees with the drawn one; stretches meet at elbows, tees and transitions, which become the run's fittings.
// The wall pairing follows matchline's line-pair finder: Copyright (c) 2026, Alex Chapin, BSD-3-Clause (the notice
// in full, conditions and disclaimer: src/jdtakeoff/THIRD-PARTY.txt, shipped as dist/jdtakeoff/THIRD-PARTY.txt).
//
//   band    = { theta, rho, u0, u1, d (width, points), a: [x, y], b: [x, y] (centreline ends), faces: [wall, wall] }
//   stretch = { id, a, b, dPt, wIn (drawn width, inches), size ({ shape, w, d } from its label, or null), label,
//               sys, bands, flags }

const DEG = Math.PI / 180;

/** The lines that draw ducts: the heaviest black linework that carries a good share of the length (else all black). */
export function ductSegs(pg, region) {
  const inR = (s) => Math.max(s.x1, s.x2) >= region[0] && Math.min(s.x1, s.x2) <= region[2] && Math.max(s.y1, s.y2) >= region[1] && Math.min(s.y1, s.y2) <= region[3];
  const dark = (c) => {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c || '#000000');
    if (!m) return true;
    const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h, 16));
    return 0.299 * r + 0.587 * g + 0.114 * b < 64; // black, not screened grey (the architecture under the ductwork)
  };
  const byW = new Map(), countW = new Map();
  let total = 0;
  const list = [];
  const [PX0, PY0, PX1, PY1] = pg.view;
  for (const s of pg.segs) {
    if (s.ocrText) continue; // (0.68.0: a letter's strokes OCR read as text: ocr.js markTextStrokes)
    const p = pg.paths[s.p];
    if (p.paint !== 's' && p.paint !== 'b') continue;
    if (!dark(p.color) || p.dash || !inR(s)) continue;
    const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    if (Math.abs(s.x2 - s.x1) > 0.85 * (PX1 - PX0) || Math.abs(s.y2 - s.y1) > 0.85 * (PY1 - PY0)) continue; // the sheet's frame
    const w = Math.round(p.w * 20) / 20;
    list.push({ s, w });
    // the pen is told by the drawing's lines, not by text drawn as strokes (plotted SHX letters, a few points long,
    // run to more length than the ducts on a sheet of notes)
    if (L < 20) continue;
    byW.set(w, (byW.get(w) || 0) + L);
    countW.set(w, (countW.get(w) || 0) + 1);
    total += L;
  }
  const widths = [...byW.keys()].sort((a, b) => b - a);
  // the heaviest pen that draws a good part of the view: 15% of its long lines, or 10% in 30 lines or more (a plan whose
  // architecture is drawn line by line in finer pens: its ducts are a smaller part of what is drawn); a heavier pen's few
  // lines (a match line, a section's cut) are no duct
  const cands = widths.filter((w) => (byW.get(w) >= 0.15 * total && countW.get(w) >= 8) || (byW.get(w) >= 0.1 * total && countW.get(w) >= 30));
  const heavy = cands[0];
  const pick = (w) => {
    const keep = w != null && w > Math.min(...widths) ? list.filter((e) => e.w >= w - 0.03) : list;
    return { segs: keep.map((e) => e.s), width: w ?? null };
  };
  const out = pick(heavy);
  // (0.119.0) the pens that could be the duct's, heaviest first, and each one's lines: readDucts asks the size labels
  // which one draws the ducts (a plan whose units, fans and heaters are outlined in a heavier pen than its ducts)
  out.cands = cands;
  out.linesOf = (w) => list.filter((e) => Math.abs(e.w - w) < 0.03).map((e) => e.s);
  out.pick = pick;
  return out;
}

/**
 * (0.119.0) How many size labels a pen's lines agree with: two parallel lines of that pen, the label's width (or its
 * depth) apart within an inch and a quarter, running past a point within 4 ft of the label. A pen that draws the
 * ducts agrees with most labels; a heavier pen drawing only units, fans and heaters agrees with none (a plan read with
 * its units' pen as the duct's found no duct at all).
 */
export function penLabelSupport(segs, labels, ptPerFt) {
  const ppi = ptPerFt / 12, reach = 4 * ptPerFt, tol = 1.25 * ppi;
  const H = [], V = [];
  for (const g of segs) {
    if (Math.abs(g.y2 - g.y1) < 0.5 && Math.abs(g.x2 - g.x1) > 4) H.push({ c: (g.y1 + g.y2) / 2, a: Math.min(g.x1, g.x2), b: Math.max(g.x1, g.x2) });
    else if (Math.abs(g.x2 - g.x1) < 0.5 && Math.abs(g.y2 - g.y1) > 4) V.push({ c: (g.x1 + g.x2) / 2, a: Math.min(g.y1, g.y2), b: Math.max(g.y1, g.y2) });
  }
  let n = 0;
  for (const l of labels) {
    const want = [l.w, l.d].filter((x) => x > 0).map((x) => x * ppi);
    const near = (L, along, across) => L.filter((g) => g.a - reach <= along && g.b + reach >= along && Math.abs(g.c - across) <= reach + 60 * ppi);
    const ok = [[H, l.cx, l.cy], [V, l.cy, l.cx]].some(([L, along, across]) => {
      const ls = near(L, along, across);
      for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) {
        const d = Math.abs(ls[i].c - ls[j].c);
        if (!want.some((w) => Math.abs(d - w) <= tol)) continue;
        // the two walls run side by side somewhere within reach of the label
        const a = Math.max(ls[i].a, ls[j].a), b = Math.min(ls[i].b, ls[j].b);
        if (b - a < 3) continue;
        const mid = (ls[i].c + ls[j].c) / 2;
        const dAlong = along < a ? a - along : along > b ? along - b : 0;
        if (Math.hypot(dAlong, Math.max(0, Math.abs(mid - across) - d / 2)) <= reach) return true;
      }
      return false;
    });
    if (ok) n++;
  }
  return n;
}

/** The symbol pen's lines (dark, solid, a step finer than the duct pen: air device boxes, tags, risers' marks). */
export function symbolPenSegs(pg, region, ductPen) {
  const out = [];
  for (const s of pg.segs) {
    if (s.ocrText) continue; // (0.68.0: a letter's strokes OCR read as text)
    const p = pg.paths[s.p];
    if ((p.paint !== 's' && p.paint !== 'b') || p.dash) continue;
    if (p.w >= ductPen - 0.15 || p.w < 0.6) continue;
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(p.color || '#000000');
    if (m && 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16) >= 64) continue;
    if (Math.max(s.x1, s.x2) < region[0] || Math.min(s.x1, s.x2) > region[2] || Math.max(s.y1, s.y2) < region[1] || Math.min(s.y1, s.y2) > region[3]) continue;
    out.push(s);
  }
  return out;
}

/** Collinear pieces joined into walls: { theta (0..pi), rho, u0, u1, n, len } (pieces under minLen are left out). */
export function wallsOf(segs, { minLen = 1.2, rhoTol = 0.35, gap = 1.0 } = {}) {
  const items = [];
  for (const s of segs) {
    const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
    const L = Math.hypot(dx, dy);
    if (L < minLen) continue;
    let th = Math.atan2(dy, dx);
    if (th < 0) th += Math.PI;
    if (th >= Math.PI - 1e-9) th = 0;
    items.push({ th, s, L });
  }
  // by angle (to half a degree; 179.6 and 0.2 are one direction)
  items.sort((a, b) => a.th - b.th);
  const groups = [];
  for (const it of items) {
    const g = groups[groups.length - 1];
    if (g && it.th - g.th0 <= 0.6 * DEG) g.items.push(it); else groups.push({ th0: it.th, items: [it] });
  }
  if (groups.length > 1 && Math.PI - groups[groups.length - 1].th0 <= 0.6 * DEG) {
    const last = groups.pop();
    for (const it of last.items) it.th -= Math.PI;
    groups[0].items.push(...last.items);
  }
  const walls = [];
  for (const g of groups) {
    const th = g.items.reduce((s, it) => s + it.th * it.L, 0) / g.items.reduce((s, it) => s + it.L, 0);
    const d = [Math.cos(th), Math.sin(th)], n = [-d[1], d[0]];
    const rows = g.items.map((it) => {
      const r1 = it.s.x1 * n[0] + it.s.y1 * n[1], r2 = it.s.x2 * n[0] + it.s.y2 * n[1];
      const a1 = it.s.x1 * d[0] + it.s.y1 * d[1], a2 = it.s.x2 * d[0] + it.s.y2 * d[1];
      return { rho: (r1 + r2) / 2, u0: Math.min(a1, a2), u1: Math.max(a1, a2) };
    }).sort((a, b) => a.rho - b.rho);
    let cur = [];
    const flush = () => {
      if (!cur.length) return;
      const rho = cur.reduce((s, r) => s + r.rho * (r.u1 - r.u0), 0) / Math.max(1e-9, cur.reduce((s, r) => s + (r.u1 - r.u0), 0));
      cur.sort((a, b) => a.u0 - b.u0);
      let run = null;
      for (const r of cur) {
        if (run && r.u0 <= run.u1 + gap) { run.u1 = Math.max(run.u1, r.u1); run.n++; } else {
          if (run) walls.push(run);
          run = { theta: th < 0 ? th + Math.PI : th, rho, u0: r.u0, u1: r.u1, n: 1, dir: d, nrm: n };
        }
      }
      if (run) walls.push(run);
      cur = [];
    };
    for (const r of rows) {
      if (cur.length && r.rho - cur[0].rho > rhoTol) flush();
      cur.push(r);
    }
    flush();
  }
  for (const w of walls) w.len = w.u1 - w.u0;
  return walls;
}

const ptOf = (w, u, rho) => [w.dir[0] * u + w.nrm[0] * rho, w.dir[1] * u + w.nrm[1] * rho];

/**
 * Wall pairs that read as ducts. opts: { minPt, maxPt: the narrowest and widest duct (points across), minOverlap }.
 */
export function pairWalls(walls, { minPt, maxPt, minOverlap = 4, rungWalls = walls, inner = [], segs = [] } = {}) {
  // the duct lines by their ends (a closed box is the duct piece it continues: the lines leaving its corners)
  const atEnd = new Map();
  const ek = (x, y) => `${Math.round(x * 2)},${Math.round(y * 2)}`;
  for (const s of segs) {
    for (const [x, y, ox, oy] of [[s.x1, s.y1, s.x2, s.y2], [s.x2, s.y2, s.x1, s.y1]]) {
      const k = ek(x, y);
      (atEnd.get(k) || atEnd.set(k, []).get(k)).push([ox - x, oy - y]);
    }
  }
  const leaving = (b) => {
    // lines leaving the band's four corners outward along it
    let n = 0;
    for (const [u, sgn] of [[b.u0, -1], [b.u1, 1]]) {
      for (const f of b.faces) {
        const x = b.dir[0] * u + b.nrm[0] * f.rho, y = b.dir[1] * u + b.nrm[1] * f.rho;
        for (const dx of [-0.5, 0, 0.5]) for (const dy of [-0.5, 0, 0.5]) {
          for (const [vx, vy] of atEnd.get(ek(x + dx, y + dy)) || []) {
            const L = Math.hypot(vx, vy);
            if (L > 0.3 && (vx * b.dir[0] + vy * b.dir[1]) * sgn / L > 0.6) n++;
          }
        }
      }
    }
    return n;
  };
  // inner: lines of the symbol pen (an air device's box, a tag's diamond): one running along between two walls over
  // much of them says they are not one duct's walls (a duct's wall and the edge of a grille beside it)
  // (round 8: by direction, 0 and 180 degrees one - the symbol pen's walls are found apart from the duct pen's, and a
  // level line can come out at 179.99 degrees there and 0 here: a duct drawn in a lighter pen between two walls of
  // others went unseen, and the two read as one wide duct)
  const KPI = Math.round(Math.PI / (0.6 * DEG));
  const dkey = (k) => ((k % KPI) + KPI) % KPI;
  const innerByDir = new Map();
  for (const w of inner) { const k = dkey(Math.round(w.theta / (0.6 * DEG))); (innerByDir.get(k) || innerByDir.set(k, []).get(k)).push(w); }
  // walls of one direction, sorted by rho, so a wall's neighbours are found by a short scan
  const byDir = new Map();
  for (const w of walls) {
    if (w.len < minOverlap) continue;
    const k = Math.round(w.theta / (0.6 * DEG));
    (byDir.get(k) || byDir.set(k, []).get(k)).push(w);
  }
  const bands = [];
  for (const [k, list0] of byDir) {
    // the same direction a step either side (and 0 / 180 wrap) belongs too
    const list = [...list0, ...(byDir.get(k + 1) || []), ...(byDir.get(k - 1) || [])];
    const same = list0;
    const sorted = list.slice().sort((a, b) => a.rho - b.rho);
    for (const A of same) {
      for (const B of sorted) {
        if (B === A || B.rho <= A.rho) continue;
        const d = B.rho - A.rho;
        if (d < minPt) continue;
        if (d > maxPt) break;
        if (Math.abs(B.theta - A.theta) > 1.0 * DEG) continue;
        const u0 = Math.max(A.u0, B.u0), u1 = Math.min(A.u1, B.u1);
        if (u1 - u0 < Math.max(minOverlap, 0.35 * d)) continue;
        // a third wall between them over most of the overlap: they are not one duct's two walls
        // (a wall broken by a tap's opening counts by its pieces together)
        let between = false, ladder = 0;
        const inside = new Map();
        for (const C of sorted) {
          if (C === A || C === B) continue;
          if (C.rho > A.rho + 0.15 && C.rho < B.rho - 0.15) {
            const k = Math.round(C.rho / 0.3);
            const cov = (inside.get(k) || 0) + Math.max(0, Math.min(C.u1, u1) - Math.max(C.u0, u0));
            inside.set(k, cov);
            if (cov > 0.5 * (u1 - u0)) { between = true; break; }
          }
          // (a ladder - stair treads, hatching - is spaced exactly; ducts packed side by side only about)
          for (const m of [-2, -1, 2, 3]) if (Math.abs(C.rho - A.rho - m * d) < Math.max(0.25, 0.03 * d) && Math.min(C.u1, u1) - Math.max(C.u0, u0) > 0.5 * (u1 - u0)) ladder++;
        }
        if (between || ladder >= 3) continue;
        if (inner.length) {
          let cov = 0;
          // (0.119.0) a lined duct's liner - a lighter line, dashed, a little inside BOTH walls at the same distance -
          // is the duct's own, not a grille's edge beside it: every lined duct of a set exported from a building model was thrown out by it
          const hug = Math.max(4, 0.15 * d);
          const nearA = new Map(), nearB = new Map();
          let all = 0;
          for (const kk of [k - 1, k, k + 1]) for (const C of innerByDir.get(dkey(kk)) || []) {
            // (the other way round: its across and along turned over)
            const flip = C.dir[0] * A.dir[0] + C.dir[1] * A.dir[1] < 0;
            const cr = flip ? -C.rho : C.rho, cu0 = flip ? -C.u1 : C.u0, cu1 = flip ? -C.u0 : C.u1;
            if (!(cr > A.rho + 0.6 && cr < B.rho - 0.6)) continue;
            const c = Math.max(0, Math.min(cu1, u1) - Math.max(cu0, u0));
            all += c;
            const ea = cr - A.rho, eb = B.rho - cr;
            if (ea <= hug && ea < eb) { const q = Math.round(ea * 2); nearA.set(q, (nearA.get(q) || 0) + c); }
            else if (eb <= hug) { const q = Math.round(eb * 2); nearB.set(q, (nearB.get(q) || 0) + c); }
          }
          let liner = 0;
          for (const [q, ca] of nearA) {
            const cb = Math.max(nearB.get(q) || 0, nearB.get(q - 1) || 0, nearB.get(q + 1) || 0);
            if (ca > 0.4 * (u1 - u0) && cb > 0.4 * (u1 - u0)) liner = Math.max(liner, ca + cb);
          }
          cov = all - liner;
          if (globalThis.__innerLog && cov > 0.45 * (u1 - u0)) globalThis.__innerLog.push([A.rho, B.rho, u0, u1, cov, A.theta]);
          if (cov > 0.45 * (u1 - u0)) continue;
        }
        const rho = (A.rho + B.rho) / 2;
        bands.push({ theta: A.theta, rho, u0, u1, d, dir: A.dir, nrm: A.nrm, a: ptOf(A, u0, rho), b: ptOf(A, u1, rho), faces: [A, B] });
      }
    }
  }
  // a duct's two walls start and end together (within about its width: a tap's opening or an elbow's inside
  // corner breaks one early): `fit` is how far apart its walls' ends are, in widths
  // (a wall broken by a tap's opening - a gap no wider than the duct, the wall across from it running on past it - is
  // one wall: its pieces in line count together)
  const lineOf = new Map();
  const lk = (w, dr = 0) => `${Math.round(w.theta / (0.6 * DEG))}|${Math.round(w.rho / 0.3) + dr}`;
  for (const w of walls) (lineOf.get(lk(w)) || lineOf.set(lk(w), []).get(lk(w))).push(w);
  const reach = (W, O, gap) => {
    const on = [-1, 0, 1].flatMap((dr) => lineOf.get(lk(W, dr)) || []).filter((w) => Math.abs(w.rho - W.rho) < 0.35 && Math.abs(w.theta - W.theta) < 0.6 * DEG);
    let u0 = W.u0, u1 = W.u1, grew = true;
    while (grew) {
      grew = false;
      for (const w of on) {
        if (w.u0 < u0 && w.u1 >= u0 - gap && O.u0 <= Math.min(w.u1, u0) + 0.5 && O.u1 >= u0 - 0.5) { u0 = w.u0; grew = true; }
        if (w.u1 > u1 && w.u0 <= u1 + gap && O.u1 >= Math.max(w.u0, u1) - 0.5 && O.u0 <= u1 + 0.5) { u1 = w.u1; grew = true; }
      }
    }
    return [u0, u1];
  };
  for (const b of bands) {
    const [A, B] = b.faces;
    const g = Math.max(b.d, 4);
    const [a0, a1] = reach(A, B, g), [b0, b1] = reach(B, A, g);
    b.off = Math.max(Math.abs(a0 - b0), Math.abs(a1 - b1));
    b.fit = b.off / Math.max(b.d, 3);
  }
  // (and not when the walls' ends miss by most of the pair's length with no line across: a short wide pair is the gap
  // beside a duct's end)
  const wellMade = (b) => b.fit <= 0.6 && (b.rungs > 0 || b.off <= 0.4 * (b.u1 - b.u0) + 2);
  // a duct's two walls are joined by lines across it (its ends, the joints between its lengths, a casing's seams):
  // `rungs` counts the lines running from one wall to the other. The gap between two ducts side by side has none.
  // (rungWalls: the walls, and the lines joined from tiny pieces - a round duct's end is drawn in them)
  const cell = 24, grid = new Map();
  const endsOfW = (w) => [[w.dir[0] * w.u0 + w.nrm[0] * w.rho, w.dir[1] * w.u0 + w.nrm[1] * w.rho], [w.dir[0] * w.u1 + w.nrm[0] * w.rho, w.dir[1] * w.u1 + w.nrm[1] * w.rho]];
  for (const w of rungWalls) {
    if (w.len > maxPt + 2) continue;
    const [p, q] = endsOfW(w);
    const k = `${Math.floor((p[0] + q[0]) / 2 / cell)},${Math.floor((p[1] + q[1]) / 2 / cell)}`;
    (grid.get(k) || grid.set(k, []).get(k)).push(w);
  }
  for (const b of bands) {
    const [A, B] = b.faces;
    const xs = [b.a[0], b.b[0]], ys = [b.a[1], b.b[1]];
    const pad = b.d / 2 + 2;
    let n = 0;
    b.rungWalls = [];
    for (let gx = Math.floor((Math.min(...xs) - pad) / cell); gx <= Math.floor((Math.max(...xs) + pad) / cell) && n < 6; gx++) {
      for (let gy = Math.floor((Math.min(...ys) - pad) / cell); gy <= Math.floor((Math.max(...ys) + pad) / cell) && n < 6; gy++) {
        for (const w of grid.get(`${gx},${gy}`) || []) {
          if (Math.abs(w.dir[0] * b.dir[0] + w.dir[1] * b.dir[1]) > Math.sin(4 * DEG)) continue;
          if (Math.abs(w.len - b.d) > Math.max(1, 0.08 * b.d)) continue;
          const [p, q] = endsOfW(w);
          const rp = p[0] * b.nrm[0] + p[1] * b.nrm[1], rq = q[0] * b.nrm[0] + q[1] * b.nrm[1];
          const lo = Math.min(rp, rq), hi = Math.max(rp, rq);
          if (Math.abs(lo - A.rho) > 0.9 || Math.abs(hi - B.rho) > 0.9) continue;
          const u = ((p[0] + q[0]) / 2) * b.dir[0] + ((p[1] + q[1]) / 2) * b.dir[1];
          if (u < b.u0 - 1 || u > b.u1 + 1) continue;
          n++;
          b.rungWalls.push(w);
        }
      }
    }
    b.rungs = n;
  }
  // how sure a pair is a duct: its walls start and end together, and lines run across it
  const sure = (b) => (wellMade(b) ? 1 : 0) + (b.rungs > 0 ? 1 : 0);
  // the gap between two ducts side by side: both its walls are a wall of another (narrower or not) duct beyond it.
  // Not when its own walls start and end together and the pairs beyond do not: those reach across to the next duct
  // (unless the one beyond has lines across it and it has none: a duct's wall broken by a tap's opening).
  // Settled the likeliest gaps first (the least sure pairs): a surer pair whose walls are claimed only by gaps already
  // settled stays (a casing, lines across it, between two wide gaps to the next ducts either side).
  const byFace = new Map();
  bands.forEach((b, i) => { for (const f of b.faces) (byFace.get(f) || byFace.set(f, []).get(f)).push(i); });
  const overlaps = (i, j) => Math.min(bands[i].u1, bands[j].u1) - Math.max(bands[i].u0, bands[j].u0) > 0.5 * (bands[j].u1 - bands[j].u0);
  const other = (bi, face) => (bands[bi].faces[0] === face ? bands[bi].faces[1] : bands[bi].faces[0]);
  const alive = bands.map(() => true);
  const beyond = (bi, face) => (byFace.get(face) || []).some((ci) => alive[ci] && ci !== bi && !bands[ci].faces.includes(other(bi, face))
    && overlaps(ci, bi) && !(wellMade(bands[bi]) && !wellMade(bands[ci]) && !(bands[ci].rungs > 0 && bands[bi].rungs === 0))
    // (round 9) and only by a pair as sure as it or surer: a labelled duct with lines across it was taken for the gap
    // between its own wall and a pipe 4" beyond it (a less sure pair still standing), and lost its wall to that pipe
    && sure(bands[ci]) >= sure(bands[bi]));
  // the least sure first; pairs as sure as each other are settled together (three ducts side by side with no lines
  // across them: both gaps go, as before)
  for (const tier of [0, 1, 2]) {
    const gone = bands.map((b, i) => i).filter((i) => alive[i] && sure(bands[i]) === tier && beyond(i, bands[i].faces[0]) && beyond(i, bands[i].faces[1]));
    for (const i of gone) alive[i] = false;
  }
  const kept = bands.filter((b, i) => alive[i]);
  // a wall is one duct's wall: where a well-made pair and a pair whose walls do not start and end together share a
  // wall over the same stretch of it, the well-made one is the duct
  const clash = (a, b) => a.faces.some((f) => b.faces.includes(f)) && Math.min(a.u1, b.u1) - Math.max(a.u0, b.u0) > 0.5 * Math.min(a.u1 - a.u0, b.u1 - b.u0);
  // the lines across a duct (its ends, its seams) pair like a short duct of their own: not when both are lines
  // across a surer duct
  const rungOf = new Map();
  for (const b of kept) for (const w of b.rungWalls) (rungOf.get(w) || rungOf.set(w, []).get(w)).push(b);
  // (between two as sure: a pair longer than half again its width is not undone by a pair shorter than its width across
  // it - a short closed piece of duct's ends pair across it too; a square box is neither)
  const aspect = (b) => (b.u1 - b.u0) / Math.max(b.d, 1e-6);
  // (a closed box both ways about square: the duct piece is the way the drawing goes on from its corners)
  // (a closed box about square: the way a duct of its width runs on from it in line wins; else the way the drawing
  // goes on from its corners)
  // (in line: about its width - a transition's box between two sizes runs on from both)
  const runsOn = (b) => kept.some((c) => c !== b && Math.abs(c.theta - b.theta) < 1 * DEG && Math.abs(c.rho - b.rho) < Math.max(1, 0.15 * b.d) && Math.abs(c.d - b.d) < Math.max(1.5, 0.25 * b.d)
    && (Math.abs(c.u0 - b.u1) < 3 || Math.abs(c.u1 - b.u0) < 3));
  const boxWay = (b, o) => (runsOn(b) !== runsOn(o) ? runsOn(b) : leaving(b) > leaving(o));
  // (a piece that runs on in line from a duct is not undone by a pair across it that runs on from nothing)
  const isRung = (b, f) => (rungOf.get(f) || []).some((o) => o !== b && !(runsOn(b) && !runsOn(o)) && (sure(o) > sure(b) || (sure(o) === sure(b) && !(aspect(b) >= 1.5 && aspect(o) < 1)
    && !(segs.length && aspect(b) < 1.5 && aspect(o) < 1.5 && boxWay(b, o)))));
  // one face another duct's end line (its connector) and walls that do not start and end together: the gap between
  // that duct's end and a wall beyond it, not a duct
  return kept.filter((b) => wellMade(b) || !kept.some((o) => o !== b && wellMade(o) && clash(o, b)))
    .filter((b) => !(isRung(b, b.faces[0]) && isRung(b, b.faces[1])))
    .filter((b) => wellMade(b) || !(isRung(b, b.faces[0]) || isRung(b, b.faces[1])));
}

/**
 * What a duct's label says it is made of, in the words right after its size: its system and these, joined by dashes or
 * spaces ("24X12 SA-AL": aluminum; "20" ROUND RA-AL-DW": aluminum, double wall; "12x10 SA LINED"). Only those words: a
 * note's "1/2" SS MESH SCREEN" further on is not the duct's.
 */
const MAT_WORDS = { AL: 'aluminum', ALUM: 'aluminum', ALUMINUM: 'aluminum', SS: 'stainless', STAINLESS: 'stainless', GALV: 'galvanized', GALVANIZED: 'galvanized' };
const WALL_WORDS = { DW: 'double', LINED: 'lined', LND: 'lined', INSULATED: null, INSUL: null };
const SYS_WORDS = new Set(['SA', 'RA', 'EA', 'OA', 'TA', 'SUPPLY', 'RETURN', 'EXHAUST', 'CD', 'HD']);
function madeOf(rest) {
  const out = {};
  for (const w of rest.split(/[\s\-/,]+/).filter(Boolean)) {
    if (SYS_WORDS.has(w)) continue;
    if (w in MAT_WORDS) { out.mat = out.mat || MAT_WORDS[w]; continue; }
    if (w in WALL_WORDS) { if (WALL_WORDS[w]) out.wall = out.wall || WALL_WORDS[w]; continue; }
    break;
  }
  return out;
}

/**
 * A duct size label: 12"x10", 22"/18" (flat oval), 12"Ø, 8"x8" RA -> { shape, w, d, sys, mat?, wall?, deck?, existing? } or
 * null (mat: 'aluminum' | 'stainless' | 'galvanized' and wall: 'double' | 'lined' only when the label says so; existing
 * when it says (E)).
 */
export function sizeLabel(text) {
  // (OCR reads a dash as a long one: "SA—AL")
  const t = String(text || '').toUpperCase().replace(/[“”″]/g, '"').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\s+/g, ' ').trim();
  // a grille's or a louver's face size ("44X32 RG", "42X32 LOUVER") is not a duct's
  if (/\b(RG|SR|EG|TG|SG|GRILLES?|REGISTERS?|LOUVERS?|LVR|DIFFUSERS?)\b/.test(t)) return null;
  const sys = /\b(SA|RA|EA|OA|TA|SUPPLY|RETURN|EXHAUST)\b/.exec(t)?.[1] || null;
  // (round 7) a dual duct system's decks: "10"Ø CD", "24"x16" CD (E)", "9"Ø HD" - supply, its cold or hot deck
  const deckW = !sys ? /\b(CD|HD|COLD DECK|HOT DECK)\b/.exec(t)?.[1] || null : null;
  const deck = deckW ? (/^(CD|COLD)/.test(deckW) ? 'cold' : 'hot') : null;
  // (round 8) a boiler's flue and its combustion air ("4"Ø FLUE", "4"Ø CAI", "6" COMBUSTION AIR"): exhaust and outside
  // air, and a service of their own - the takeoff tags the line with it (its System), and the shop can leave it out
  const svcW = !sys && !deckW ? /\b(FLUE|BREECHING|CAI|C\.A\.I\.|COMBUSTION AIR)\b/.exec(t)?.[1] || null : null;
  const service = svcW ? (/^(FLUE|BREECHING)$/.test(svcW) ? 'Boiler flue' : 'Boiler combustion air') : null;
  const SYS = sys ? ({ SUPPLY: 'SA', RETURN: 'RA', EXHAUST: 'EA' }[sys] || sys) : deck ? 'SA' : service ? (service === 'Boiler flue' ? 'EA' : 'OA') : null;
  // (round 7, a renovation) "16x8 EA (E)", "18"x14" CD (E)": an existing duct's label
  const dk = { ...(deck ? { deck } : {}), ...(service ? { service } : {}), ...(/\((?:E|EX|EXIST|EXISTING)\)|\bEXISTING\b/.test(t) ? { existing: true } : {}) };
  const made = (m) => madeOf(t.slice(m[0].length));
  let m = /^(\d{1,2}(?:\.\d)?)\s*"?\s*[X×]\s*(\d{1,2}(?:\.\d)?)\s*"?/.exec(t);
  if (m) return { shape: 'rect', w: +m[1], d: +m[2], sys: SYS, ...dk, ...made(m) };
  m = /^(\d{1,2})\s*"?\s*\/\s*(\d{1,2})\s*"?/.exec(t);
  // (a fraction - "3/4"", "3/16"" - is a pipe's size or a scale, not a flat oval duct's)
  if (m && !(+m[1] < +m[2] && [2, 4, 8, 16, 32, 64].includes(+m[2]))) return { shape: 'oval', w: +m[1], d: +m[2], sys: SYS, ...dk, ...made(m) };
  m = /^(\d{1,2}(?:\.\d)?)\s*"?\s*(?:[ØøΦ]|ROUND\b|RND\b|DIA\b)/.exec(t);
  if (m) return { shape: 'round', w: +m[1], d: +m[1], sys: SYS, ...dk, ...made(m) };
  return null;
}

/**
 * A unit drawn in the duct's pen as a box (an air handler, a condensing unit, a rooftop unit, a fan coil) pairs its
 * sides like a wide duct: an unsized stretch with a unit's tag written inside it, or a tag whose leader ends inside it,
 * is the unit - left out, and with it the narrow pieces lying wholly within a foot of its box (a unit drawn with its pad
 * or curb round it pairs those lines as ducts round it). tags: lines ({ t, cx, cy, size, at? (where its leader ends) })
 * that name units; found: an array the units' tags left out are put in. -> the stretches kept.
 */
export function leaveOutUnits(stretches, tags, ptPerFt, found = null, shapes = null) {
  if (!tags.length) return stretches;
  const boxes = [];
  // (round 7: a tag whose leader ends inside the box names it too - a fan coil's tag beside it, pointing in; a size the
  // box only has by its depth is no size. Measured on the bench: two fan coils' boxes off a school's plan, nothing else)
  const kept = stretches.filter((st) => {
    if ((st.size && !st.sizeByDepth) || st.vav) return true;
    const unit = tags.find((l) => {
      const u = st.dir[0] * l.cx + st.dir[1] * l.cy, r = st.nrm[0] * l.cx + st.nrm[1] * l.cy;
      if (u > st.u0 && u < st.u1 && Math.abs(r - st.rho) < st.dPt / 2 - 0.5 * l.size) return true;
      if (!l.at) return false;
      const ua = st.dir[0] * l.at[0] + st.dir[1] * l.at[1], ra = st.nrm[0] * l.at[0] + st.nrm[1] * l.at[1];
      return ua > st.u0 - 1 && ua < st.u1 + 1 && Math.abs(ra - st.rho) < st.dPt / 2 + 1;
    });
    if (unit) {
      boxes.push(st);
      if (found && !found.includes(String(unit.t).trim())) found.push(String(unit.t).trim());
      // (its box, for the takeoff: the unit where it is drawn, its size, the ducts that end on it - round 7)
      if (shapes) shapes.push({ tag: String(unit.t).trim(), a: st.a.slice(), b: st.b.slice(), dir: st.dir.slice(), nrm: st.nrm.slice(), u0: st.u0, u1: st.u1, rho: st.rho, dPt: st.dPt, wIn: st.wIn });
    }
    return !unit;
  });
  if (!boxes.length) return kept;
  const within = (p, B) => {
    const u = B.dir[0] * p[0] + B.dir[1] * p[1], r = B.nrm[0] * p[0] + B.nrm[1] * p[1];
    return u >= B.u0 - ptPerFt && u <= B.u1 + ptPerFt && Math.abs(r - B.rho) <= B.dPt / 2 + ptPerFt;
  };
  return kept.filter((st) => st.size || st.vav || !boxes.some((B) => within(st.a, B) && within(st.b, B)));
}

const SIZE_WORD = /^\d{1,2}(?:\.\d)?\s*"?\s*[X×\/]\s*\d|^\d{1,2}(?:\.\d)?\s*"?\s*(?:[ØøΦ]|ROUND\b|RND\b|DIA\b)/i;

/**
 * The size labels among a view's lines, each with where it is and, when a leader leaves it, where the leader ends. A
 * line holding two sizes ("14"x12" 12"x12"": two tags side by side) gives two labels. lines: words.js lines (with
 * their words); opts: { region, segs, index (all the view's linework), thin (segment -> true for a thin line: a leader
 * is never drawn with the duct's pen) }.
 */
export function sizeLabelsOf(lines, { region, segs = [], index = null, thin = () => true } = {}) {
  const out = [];
  const inR = (l) => !region || (l.cx >= region[0] && l.cx <= region[2] && l.cy >= region[1] && l.cy <= region[3]);
  for (const l0 of lines) {
    if (!inR(l0)) continue;
    let l = l0;
    if (!sizeLabel(l.t)) {
      // a keynote's number before the size ("5 16x12 OA": note 5's circle written beside the tag, read as one line;
      // round 7: every outside air intake's size on one set was lost to it) - the size without it
      const ws = l.words || [];
      const rest = ws.slice(1);
      if (!(ws.length >= 2 && /^\d{1,2}$/.test(ws[0].t) && SIZE_WORD.test(rest[0].t) && sizeLabel(rest.map((w) => w.t).join(' ')))) continue;
      const x0 = Math.min(...rest.map((w) => w.x0)), y0 = Math.min(...rest.map((w) => w.y0)), x1 = Math.max(...rest.map((w) => w.x1)), y1 = Math.max(...rest.map((w) => w.y1));
      l = { ...l, t: rest.map((w) => w.t).join(' '), words: rest, x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
    }
    // split a line at each word that starts a size
    const groups = [];
    for (const w of l.words || []) {
      if (!groups.length || (SIZE_WORD.test(w.t) && groups[groups.length - 1].some((x) => SIZE_WORD.test(x.t)))) groups.push([w]);
      else groups[groups.length - 1].push(w);
    }
    // two tags side by side: each a size and at most its system ("14"x10" TO 10"x10"" is one label)
    // (its system may carry what it is made of: "14x10 SA-AL 12x10 SA-AL")
    const clean = (g) => sizeLabel(g[0].t) && g.slice(1).every((w) => /^(SA|RA|EA|OA|TA|CD|HD|SUPPLY|RETURN|EXHAUST)([-\u2010-\u2015](AL|ALUM|SS|GALV|DW|LINED))*$/i.test(w.t));
    const parts = groups.length > 1 && groups.every(clean)
      ? groups.map((g) => ({ t: g.map((w) => w.t).join(' '), x0: Math.min(...g.map((w) => w.x0)), y0: Math.min(...g.map((w) => w.y0)), x1: Math.max(...g.map((w) => w.x1)), y1: Math.max(...g.map((w) => w.y1)) }))
      : [{ t: l.t, x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1 }];
    for (const q of parts) {
      const box = [q.x0, q.y0, q.x1, q.y1];
      // (a box OCR drew round the text may stop a few points short of where its leader starts)
      const at = index ? leaderOfLabel(box, segs, index, thin, { ang: l.ang || 0, pad: l.ocr == null ? 5 : Math.max(5, 0.7 * (l.size || 0)) }) : null;
      out.push({ text: q.t, x: (q.x0 + q.x1) / 2, y: (q.y0 + q.y1) / 2, ang: l.ang, size: l.size, box, at });
    }
  }
  return out;
}

/** A label's leader: a thin line leaving the label's box (not lying along it), followed end to end -> its far end. */
export function leaderOfLabel(box, segs, index, thin = () => true, opts = {}) {
  return traceLeader(box, segs, index, thin, opts)?.at || null;
}

/**
 * The leaders of a view's labels, whatever pen they are drawn in: from every line of text, the line leaving it (not
 * lying along it) followed end to end, as a size's leader is (round 7: a set drew its leaders in the duct's pen - two
 * side by side, from a pipe's HS and HR or an intake's two notes, read as a duct between them). A keynote's number
 * leads from the ring round it. -> Set of the segments.
 */
export function labelLeaders(lines, segs, index, region = null) {
  const out = new Set();
  for (const l of lines) {
    if (region && !(l.cx >= region[0] && l.cx <= region[2] && l.cy >= region[1] && l.cy <= region[3])) continue;
    const t = String(l.t || '').trim();
    if (!t) continue;
    const ring = /^\(?\d{1,2}[A-Z]?\)?$/.test(t);
    const pad = ring ? Math.max(5, 1.6 * (l.size || 6)) : l.ocr == null ? 5 : Math.max(5, 0.7 * (l.size || 0));
    const tr = traceLeader([l.x0, l.y0, l.x1, l.y1], segs, index, () => true, { ang: l.ang || 0, pad, ring, bend: true });
    if (tr) for (const g of tr.used) out.add(g);
  }
  return out;
}

/** Where a label's leader ends, whatever pen it is drawn in (a size tag's `at` follows the fine pens only). */
export function anyLeaderEnd(l, segs, index) {
  return traceLeader([l.x0 ?? l.box[0], l.y0 ?? l.box[1], l.x1 ?? l.box[2], l.y1 ?? l.box[3]], segs, index, () => true, { ang: l.ang || 0, pad: 5 })?.at || null;
}

/**
 * A stretch whose two walls are both leaders (leaderSegs: labelLeaders) for most of its length: two labels' leaders
 * side by side, not a duct. A stretch with no size of its own (unlabeled) is leaders with one wall mostly a leader and
 * the other in part (two pipe tags' leaders slanting side by side to their pipes, one ending at its pipe first).
 */
export function onLeaders(st, leaderSegs, { tol = 1.5, share = 0.6, unlabeled = false } = {}) {
  const L = Math.hypot(st.b[0] - st.a[0], st.b[1] - st.a[1]);
  if (!(L > 0) || !leaderSegs?.size) return false;
  const half = st.dPt / 2;
  const cover = [[], []];
  for (const g of leaderSegs) {
    const gx = g.x2 - g.x1, gy = g.y2 - g.y1, gl = Math.hypot(gx, gy);
    if (gl < 1 || Math.abs((gx * st.dir[0] + gy * st.dir[1]) / gl) < 0.99) continue;
    const t1 = (g.x1 - st.a[0]) * st.dir[0] + (g.y1 - st.a[1]) * st.dir[1], t2 = (g.x2 - st.a[0]) * st.dir[0] + (g.y2 - st.a[1]) * st.dir[1];
    const lo = Math.max(0, Math.min(t1, t2)), hi = Math.min(L, Math.max(t1, t2));
    if (!(hi > lo) || Math.abs(t2 - t1) < 1e-9) continue;
    // (its offset where it runs alongside the stretch: a long leader at a slant drifts off the wall past it)
    const o1 = (g.x1 - st.a[0]) * st.nrm[0] + (g.y1 - st.a[1]) * st.nrm[1], o2 = (g.x2 - st.a[0]) * st.nrm[0] + (g.y2 - st.a[1]) * st.nrm[1];
    const oAt = (t) => o1 + ((o2 - o1) * (t - t1)) / (t2 - t1);
    const p = oAt(lo), q = oAt(hi);
    const side = Math.abs(p - half) <= tol && Math.abs(q - half) <= tol ? 0 : Math.abs(p + half) <= tol && Math.abs(q + half) <= tol ? 1 : -1;
    if (side >= 0) cover[side].push([lo, hi]);
  }
  const covered = (iv) => {
    iv.sort((a, b) => a[0] - b[0]);
    let sum = 0, cur = null;
    for (const [lo, hi] of iv) {
      if (cur && lo <= cur[1]) cur[1] = Math.max(cur[1], hi);
      else { if (cur) sum += cur[1] - cur[0]; cur = [lo, hi]; }
    }
    return sum + (cur ? cur[1] - cur[0] : 0);
  };
  const c0 = covered(cover[0]), c1 = covered(cover[1]);
  if (c0 >= share * L && c1 >= share * L) return true;
  return unlabeled && Math.max(c0, c1) >= 0.8 * L && Math.min(c0, c1) >= 0.4 * L;
}

/** traceLeader: leaderOfLabel's work -> { at (its far end, at an arrowhead's tip), used (its segments) } | null. */
function traceLeader(box, segs, index, thin = () => true, { pad = 5, maxHops = 3, minLen = 2, ang = 0, all = false, ring = false, bend = false } = {}) {
  const [x0, y0, x1, y1] = box;
  const near = (x, y) => x >= x0 - pad && x <= x1 + pad && y >= y0 - pad && y <= y1 + pad;
  // a leader leaves its own tag level with the text: of the lines leaving the box, the one off the text's middle line
  // the least (another tag's leader can start beside it, from a diamond's point)
  // (text turned 91 degrees is written up the sheet too: taken as level, the next ring's leader 20 points over was
  // nearer this one's number's middle line than its own - round 7)
  const across = Math.abs(((ang % 180) + 180) % 180 - 90) < (ring ? 5 : 1);
  const off = (x, y) => (across ? Math.abs(x - (x0 + x1) / 2) : Math.abs(y - (y0 + y1) / 2));
  // (two alike: the one leaving from under the text rather than past its end - another label's beside it)
  const over = (x, y) => (across ? Math.max(0, y0 - y, y - y1) : Math.max(0, x0 - x, x - x1));
  let start = null;
  const starts = [];
  // (round 7: a keynote ring's short leader - its arrowhead inside the ring's reach, the arrowhead's stroke nearer the
  // ring's middle than the leader - was traced from the arrowhead; the leader itself was missed and two rings' leaders
  // 16" apart were read as a 16x6 duct)
  const shapes = smallShapes(segs);
  for (const i of index.query(x0 - pad, y0 - pad, x1 + pad, y1 + pad)) {
    const g = segs[i];
    if (!thin(g) || shapes.has(g.p)) continue;
    const L = Math.hypot(g.x2 - g.x1, g.y2 - g.y1);
    if (L < minLen) continue;
    const a = near(g.x1, g.y1), b = near(g.x2, g.y2);
    if (a === b) continue;
    const end = a ? [g.x2, g.y2] : [g.x1, g.y1];
    const o = a ? off(g.x1, g.y1) : off(g.x2, g.y2);
    const v = a ? over(g.x1, g.y1) : over(g.x2, g.y2);
    starts.push({ g, L, end, o });
    if (!start || o < start.o - 0.5 || (Math.abs(o - start.o) <= 0.5 && (v < start.v - 0.5 || (Math.abs(v - start.v) <= 0.5 && L > start.L)))) start = { g, L, end, o, v };
  }
  if (!start) return null;
  // (all: every line leaving the label followed, their lines together - the leaders of labels written close together
  // start within reach of either; the far end is still the best one's)
  if (all) {
    const best = follow(start);
    const used = new Set(best?.used || []);
    for (const st of starts) if (st !== start) for (const g of follow(st)?.used || []) used.add(g);
    return best ? { at: best.at, used } : used.size ? { at: null, used } : null;
  }
  return follow(start);

  function follow(start) {
    const used = new Set([start.g]);
    let [x, y] = start.end;
    let run = start.L;
    // a tag's leader is straight (perhaps drawn in pieces), or has one short shoulder at the tag: a line turning off it
    // further out is something else's
    let dir = [(start.end[0] - (near(start.g.x1, start.g.y1) ? start.g.x1 : start.g.x2)) / start.L, (start.end[1] - (near(start.g.x1, start.g.y1) ? start.g.y1 : start.g.y2)) / start.L];
    let bent = false;
    for (let hop = 0; hop < maxHops + 8; hop++) {
      let next = null, late = null, meet = 0;
      for (const i of index.query(x - 1, y - 1, x + 1, y + 1)) {
        const g = segs[i];
        const L = Math.hypot(g.x2 - g.x1, g.y2 - g.y1);
        // (an arrowhead's sides are not the leader's line: a short leader turned into its own arrowhead, back to its ring)
        if (used.has(g) || !thin(g) || L < 0.8 || shapes.has(g.p)) continue;
        const end = Math.hypot(g.x1 - x, g.y1 - y) < 0.8 ? [g.x2, g.y2] : Math.hypot(g.x2 - x, g.y2 - y) < 0.8 ? [g.x1, g.y1] : null;
        if (!end) continue;
        meet++;
        const d2 = [(end[0] - x) / L, (end[1] - y) / L];
        const c = d2[0] * dir[0] + d2[1] * dir[1];
        const straight = c > Math.cos(3 * Math.PI / 180);
        if (!straight && (run >= 24 || hop >= maxHops)) {
          if (bend && !bent && c < Math.cos(15 * Math.PI / 180) && c > Math.cos(75 * Math.PI / 180)) late = { g, end, d2 };
          continue;
        }
        next = { g, end, d2 };
        break;
      }
      // (bend: a note's leader drawn as a dog-leg - straight down from its tag, then off at a slant to what it points at,
      // the two in paths of their own: the one line going on from its end, at 15 to 75 degrees - round 7, two pipe tags'
      // leaders slanting side by side were read as a duct)
      if (!next && late && meet === 1) { next = late; bent = true; }
      if (!next) break;
      dir = next.d2;
      used.add(next.g);
      run += Math.hypot(next.end[0] - x, next.end[1] - y);
      [x, y] = next.end;
    }
    // a leader leaves its label: an end still at the box is a line through the text, not a leader
    if (near(x, y)) return null;
    // its arrowhead: the leader ends at the tip, on what it points at
    return { at: arrowTip([x, y], dir, segs, index) || [x, y], used };
  }
}

/**
 * The paths that are a small closed shape (an arrowhead's sides, a dot drawn as a polygon): three or more lines, each
 * under 12 points, every corner shared by two of them. A leader never leaves its label from one.
 */
const SMALL_SHAPES = new WeakMap();
export function smallShapes(segs) {
  let set = SMALL_SHAPES.get(segs);
  if (set) return set;
  const paths = new Map(); // path -> { n, long, ends: Map(corner -> count) }
  for (const g of segs) {
    const e = paths.get(g.p) || { n: 0, long: false, ends: new Map() };
    e.n++;
    if (Math.hypot(g.x2 - g.x1, g.y2 - g.y1) >= 12) e.long = true;
    for (const [x, y] of [[g.x1, g.y1], [g.x2, g.y2]]) {
      const k = `${Math.round(x * 4)},${Math.round(y * 4)}`;
      e.ends.set(k, (e.ends.get(k) || 0) + 1);
    }
    paths.set(g.p, e);
  }
  set = new Set();
  for (const [p, e] of paths) if (e.n >= 3 && !e.long && [...e.ends.values()].every((c) => c % 2 === 0)) set.add(p);
  SMALL_SHAPES.set(segs, set);
  return set;
}

/**
 * The tip of an arrowhead at a leader's end -> [x, y], or null. An arrowhead is a small shape of its own (a filled
 * triangle, or its sides drawn) lying wholly ahead of the end (along `dir`, up to `len` points, `half` either side,
 * nothing of it behind the end) and coming to a point on the leader's line 2.5 points or more ahead. A dot drawn round
 * the end (a leader ending on its duct) lies half behind it: no arrowhead.
 */
const PATH_SEGS = new WeakMap();
export function arrowTip(p, dir, segs, index, { len = 12, half = 4 } = {}) {
  let counts = PATH_SEGS.get(segs);
  if (!counts) {
    counts = new Map();
    for (const g of segs) counts.set(g.p, (counts.get(g.p) || 0) + 1);
    PATH_SEGS.set(segs, counts);
  }
  const [px, py] = p;
  const tl = (x, y) => [(x - px) * dir[0] + (y - py) * dir[1], Math.abs((x - px) * dir[1] - (y - py) * dir[0])];
  const shapes = new Map(); // path -> { n, ok, tip }
  for (const i of index.query(px - len - 2, py - len - 2, px + len + 2, py + len + 2)) {
    const g = segs[i];
    const e = shapes.get(g.p) || { n: 0, ok: true, tip: null };
    e.n++;
    for (const [t, l] of [tl(g.x1, g.y1), tl(g.x2, g.y2)]) {
      if (t < -0.75 || t > len || l > half) e.ok = false;
      else if (!e.tip || t > e.tip.t) e.tip = { t, l };
    }
    shapes.set(g.p, e);
  }
  let best = null;
  for (const [pid, e] of shapes) {
    // the whole shape here (not a piece of something bigger), two lines or more, its point on the leader's line
    if (!e.ok || e.n < 2 || e.n !== counts.get(pid) || !e.tip || e.tip.t < 2.5 || e.tip.l > 1.2) continue;
    if (best == null || e.tip.t > best) best = e.tip.t;
  }
  return best != null ? [px + best * dir[0], py + best * dir[1]] : null;
}

/** Straight stretches: collinear bands of one width joined across short gaps. */
export function stretchesOf(bands, { ptPerFt, segs = null, index = null }) {
  const sorted = bands.slice().sort((a, b) => a.theta - b.theta || a.rho - b.rho || a.u0 - b.u0);
  // one width: a drawing's duct is drawn its width (a fitting's box an inch over), so pairs differing by more than an
  // inch and a quarter are two sizes (a 26" duct running on into a 28" one through a transition too short to pair)
  const dTol = (d) => (ptPerFt ? Math.max(0.3, (1.25 / 12) * ptPerFt) : Math.max(0.6, 0.1 * d));
  const used = new Set();
  const out = [];
  // a gap in a duct's walls that another duct runs straight across (its walls whole from one side of the gap's duct to
  // the other) with a shoe drawn at that duct's wall is not a break in one duct: two branches meeting that duct from
  // both sides at one spot, each tapping it (the shoes say so). Without a shoe it stays one duct
  // passing under the other (a drawing breaks the walls of the duct underneath and draws it hidden).
  const flare = (b, X, t) => {
    if (!segs || !index) return false;
    const P = [b.dir[0] * t + b.nrm[0] * b.rho, b.dir[1] * t + b.nrm[1] * b.rho];
    const r = X.d / 2 + 2 * b.d + 3;
    for (const i of index.query(P[0] - r, P[1] - r, P[0] + r, P[1] + r)) {
      const g = segs[i];
      const gx = g.x2 - g.x1, gy = g.y2 - g.y1, L = Math.hypot(gx, gy);
      if (L < 0.25 * b.d || L > 2 * b.d + 4) continue;
      const k = Math.abs((gx * b.dir[0] + gy * b.dir[1]) / L);
      if (k < 0.3 || k > 0.95) continue; // angled
      const ends = [[g.x1, g.y1], [g.x2, g.y2]].map(([x, y]) => ({ w: X.nrm[0] * x + X.nrm[1] * y - X.rho, v: b.nrm[0] * x + b.nrm[1] * y - b.rho }));
      // one end on a wall of the crossing duct, the other on a wall of this one outside it, flaring out toward the wall
      for (const [A, B] of [[ends[0], ends[1]], [ends[1], ends[0]]]) {
        if (Math.abs(Math.abs(B.w) - X.d / 2) > 1.5 || Math.abs(A.w) < X.d / 2 + 0.5) continue;
        if (Math.sign(A.w) !== Math.sign(B.w)) continue;
        if (Math.abs(Math.abs(A.v) - b.d / 2) > Math.max(1.5, 0.15 * b.d) || Math.abs(B.v) < Math.abs(A.v) + 0.5 || Math.sign(A.v) !== Math.sign(B.v)) continue;
        return true;
      }
    }
    return false;
  };
  const across = (b, g0, g1) => {
    if (g1 - g0 < 1) return false;
    for (const X of bands) {
      const c = X.nrm[0] * b.dir[0] + X.nrm[1] * b.dir[1];
      if (Math.abs(c) < Math.cos(12 * DEG)) continue; // square to it
      // where its centreline crosses this duct's: inside the gap, its walls within it (a shoe's flare may widen the
      // gap past the crossing duct's walls on either side)
      const t = (X.rho - b.rho * (X.nrm[0] * b.nrm[0] + X.nrm[1] * b.nrm[1])) / c;
      const half = X.d / 2 / Math.abs(c);
      if (t - half < g0 - 1.5 || t + half > g1 + 1.5 || 2 * half < 0.4 * (g1 - g0)) continue;
      // (its walls run on past both of this duct's walls)
      const P = [b.dir[0] * t + b.nrm[0] * b.rho, b.dir[1] * t + b.nrm[1] * b.rho];
      const u = X.dir[0] * P[0] + X.dir[1] * P[1];
      if (X.u0 <= u - b.d / 2 - 0.5 && X.u1 >= u + b.d / 2 + 0.5 && flare(b, X, t)) return true;
    }
    return false;
  };
  for (const b of sorted) {
    if (used.has(b)) continue;
    used.add(b);
    const group = [b];
    let u0 = b.u0, u1 = b.u1;
    let grown = true;
    while (grown) {
      grown = false;
      for (const c of sorted) {
        if (used.has(c)) continue;
        if (Math.abs(c.theta - b.theta) > 0.8 * DEG || Math.abs(c.rho - b.rho) > Math.max(0.6, 0.12 * b.d) || Math.abs(c.d - b.d) > dTol(b.d)) continue;
        if (c.u0 > u1 + Math.max(2 * b.d, 6) || c.u1 < u0 - Math.max(2 * b.d, 6)) continue;
        if ((c.u0 > u1 && across(b, u1, c.u0)) || (c.u1 < u0 && across(b, c.u1, u0))) continue;
        used.add(c);
        group.push(c);
        u0 = Math.min(u0, c.u0); u1 = Math.max(u1, c.u1);
        grown = true;
      }
    }
    const dPt = group.reduce((s, g) => s + g.d * (g.u1 - g.u0), 0) / group.reduce((s, g) => s + (g.u1 - g.u0), 0);
    const rho = group.reduce((s, g) => s + g.rho * (g.u1 - g.u0), 0) / group.reduce((s, g) => s + (g.u1 - g.u0), 0);
    out.push({
      id: '', theta: b.theta, rho, u0, u1, dir: b.dir, nrm: b.nrm, dPt, wIn: ptPerFt ? (dPt / ptPerFt) * 12 : null,
      a: [b.dir[0] * u0 + b.nrm[0] * rho, b.dir[1] * u0 + b.nrm[1] * rho], b: [b.dir[0] * u1 + b.nrm[0] * rho, b.dir[1] * u1 + b.nrm[1] * rho],
      bands: group, size: null, label: null, sys: null, flags: [],
    });
  }
  return out;
}

/** Distance from a point to a stretch's centreline, and where along it (0..1). */
function toStretch(st, x, y) {
  const u = st.dir[0] * x + st.dir[1] * y, r = st.nrm[0] * x + st.nrm[1] * y;
  const t = (u - st.u0) / Math.max(1e-9, st.u1 - st.u0);
  const du = u < st.u0 ? st.u0 - u : u > st.u1 ? u - st.u1 : 0;
  return { dist: Math.hypot(du, r - st.rho), across: Math.abs(r - st.rho), t };
}

/**
 * (round 7) Whether a view's ducts are drawn at another scale than its title says, from their size labels: each label's
 * nearest stretch, its drawn width against the label's width - a roof plan titled 1/8" = 1'-0" had its ducts drawn at
 * 1/4" (each duct drawn twice its width, its run twice as long), and every duct came in twice its size and length, no
 * label fitting. -> the factor the view's points per foot is out by (2: drawn at twice its scale), or null: the labels agree
 * with it, or too few say.
 */
export function scaleFromLabels(stretches, labels, { ptPerFt }) {
  if (!ptPerFt || !stretches.length) return null;
  const R = [0.25, 1 / 3, 0.5, 2 / 3, 0.75, 1, 4 / 3, 1.5, 2, 3, 4];
  const votes = new Map(R.map((r) => [r, 0]));
  let said = 0;
  for (const l of labels) {
    const sz = sizeLabel(l.text);
    if (!sz?.w) continue;
    let best = null;
    const pts = l.at ? [l.at, [l.x, l.y]] : [[l.x, l.y]];
    for (const st of stretches) {
      for (const [k, p] of pts.entries()) {
        const q = toStretch(st, p[0], p[1]);
        const reach = k === 0 && l.at ? st.dPt / 2 + 4 : st.dPt / 2 + 3.2 * (l.size || 9);
        if (q.dist <= reach && (!best || q.dist < best.dist)) best = { st, dist: q.dist };
      }
    }
    if (!best) continue;
    said++;
    const wPt = (sz.w / 12) * ptPerFt;
    for (const r of R) if (Math.abs(best.st.dPt - r * wPt) <= Math.max(1, 0.07 * r * wPt)) votes.set(r, votes.get(r) + 1);
  }
  let top = null;
  for (const [r, n] of votes) if (r !== 1 && (!top || n > top[1])) top = [r, n];
  if (!top || top[1] < 2 || top[1] < 3 * votes.get(1) || top[1] < 0.6 * said) return null;
  return top[0];
}

/**
 * Each stretch's size from the labels: the size text nearest it whose plan width (the first number: the side shown)
 * agrees with the drawn width, within reach (a leader's end counts as where the label is). labels: [{ text, x, y,
 * ang, at: [x, y] | null (leader end) }]. Unlabelled stretches keep their drawn width. A stretch two labels of one plan
 * width and different depths both fit (an 18"x10" running on as 18"x18": a change of depth shows only as a joint) is
 * two: split at the joint between the labels. -> the stretches (a new array when one was split).
 */
export function labelStretches(stretches, labels, { ptPerFt }) {
  const pairs = [];
  // the side shown agrees with the drawn width: a duct is drawn its width (to within an inch and a bit)
  const tol = (w) => Math.max(1.4, 0.07 * w);
  labels.forEach((l, li) => {
    const sz = sizeLabel(l.text);
    if (!sz) return;
    for (const [si, st] of stretches.entries()) {
      const pts = l.at ? [l.at, [l.x, l.y]] : [[l.x, l.y]];
      for (const [k, p] of pts.entries()) {
        const q = toStretch(st, p[0], p[1]);
        const reach = k === 0 && l.at ? st.dPt / 2 + 4 : st.dPt / 2 + 3.2 * (l.size || 9);
        if (q.dist > reach) continue;
        // the side shown must agree with the drawn width (a flat oval / round: its width)
        const wIn = st.wIn;
        const agree = wIn == null ? 1 : Math.abs(sz.w - wIn) <= tol(sz.w) ? 1 : Math.abs(sz.d - wIn) <= tol(sz.d) ? 0.5 : 0;
        if (!agree) continue;
        // (a size shown by its depth is taken only from a label on the duct or pointing at it: one written beside it, off
        // its walls, is another duct's - "20x7" written inside an existing 20" duct went to the new 8" duct 3 ft above it)
        if (agree !== 1 && !(k === 0 && l.at) && q.across > st.dPt / 2 + 0.6 * (l.size || 9)) continue;
        // a label written along the stretch fits better than one across it
        const along = Math.abs(((l.ang || 0) * DEG) % Math.PI - st.theta) < 5 * DEG || Math.abs(Math.abs(((l.ang || 0) * DEG) % Math.PI - st.theta) - Math.PI) < 5 * DEG;
        const u = st.dir[0] * p[0] + st.dir[1] * p[1];
        // (a size shown by its depth - a neck drawn on its side - counts a quarter: a duct drawn the label's width a
        // little further off is its duct; round 7: an FCU's "27x6" went to the 7" pipe pair under it)
        pairs.push({ li, si, c: q.dist / ((agree === 1 ? 1 : 0.25) * (along ? 1.4 : 1)) + (k === 0 && l.at ? 0 : 2), sz, u, agree });
      }
    }
  });
  pairs.sort((a, b) => a.c - b.c);
  const lDone = new Set(), sDone = new Map();
  const second = [];
  for (const p of pairs) {
    if (lDone.has(p.li)) continue;
    if (sDone.has(p.si)) { second.push(p); continue; }
    lDone.add(p.li); sDone.set(p.si, p);
    const st = stretches[p.si];
    st.size = { shape: p.sz.shape, w: p.sz.w, d: p.sz.d };
    st.label = labels[p.li].text;
    st.li = p.li;
    // (shown by its depth: a pipe's label or dashes on it still say what it is - notduct.js)
    if (p.agree !== 1) st.sizeByDepth = true;
    if (p.sz.sys) { st.sys = p.sz.sys; st.sysFrom = 'label'; }
    // (what the label says it is made of: "SA-AL-DW" - aluminum, double wall)
    if (p.sz.mat) st.mat = p.sz.mat;
    // (round 7: a dual duct system's deck - CD / HD - the label says)
    if (p.sz.deck) st.deck = p.sz.deck;
    // (round 7, a renovation: an existing duct's label - "(E)")
    if (p.sz.existing) st.existing = true;
    if (p.sz.wall) st.wall = p.sz.wall;
    // (round 8: what it serves - a boiler's flue, its combustion air)
    if (p.sz.service) st.service = p.sz.service;
  }
  // more labels on a labelled stretch: the same width, another depth (or another system), two feet or more apart along
  // it - a change of depth (or a supply duct and a return duct drawn on in line): it is cut between them
  const ft = ptPerFt || 9;
  const more = new Map();
  for (const p of second) {
    if (lDone.has(p.li) || p.agree !== 1) continue;
    const st = stretches[p.si];
    if (!st.size || st.size.shape !== p.sz.shape || st.size.w !== p.sz.w) continue;
    // (on it, not past its ends: one past an end is the next duct's)
    if (p.u < st.u0 - 2 || p.u > st.u1 + 2) continue;
    (more.get(p.si) || more.set(p.si, []).get(p.si)).push(p);
  }
  const splits = new Map();
  for (const [si, list] of more) {
    const st = stretches[si];
    const first = sDone.get(si);
    const same = (a, b) => a.sz.d === b.sz.d && (a.sz.sys || st.sys || null) === (b.sz.sys || st.sys || null);
    // the labels along it, each a different size (or system) from the one before, two feet or more from it
    const all = [first, ...list.filter((p, i, a) => a.findIndex((q) => q.li === p.li) === i)].sort((a, b) => a.u - b.u);
    const keep = [];
    for (const p of all) {
      const prev = keep[keep.length - 1];
      if (prev && (same(prev, p) || Math.abs(p.u - prev.u) < 2 * ft)) { if (p === first) keep[keep.length - 1] = p; continue; }
      keep.push(p);
    }
    if (keep.length < 2 || !keep.includes(first)) continue;
    for (const p of keep) lDone.add(p.li);
    splits.set(si, keep);
  }
  if (!splits.size) return stretches;
  const out = [];
  for (const [si, st] of stretches.entries()) {
    const keep = splits.get(si);
    if (!keep) { out.push(st); continue; }
    // the joints between them nearest half way: a line across the duct (its rungs)
    const cuts = [];
    for (let i = 0; i < keep.length - 1; i++) {
      const lo = keep[i].u, hi = keep[i + 1].u, mid = (lo + hi) / 2;
      let cut = mid, best = Infinity;
      for (const b of st.bands || []) {
        for (const w of b.rungWalls || []) {
          const m = [(w.dir[0] * (w.u0 + w.u1)) / 2 + w.nrm[0] * w.rho, (w.dir[1] * (w.u0 + w.u1)) / 2 + w.nrm[1] * w.rho];
          const u = st.dir[0] * m[0] + st.dir[1] * m[1];
          if (u <= lo + 2 || u >= hi - 2) continue;
          if (Math.abs(u - mid) < best) { best = Math.abs(u - mid); cut = u; }
        }
      }
      cuts.push(Math.max(st.u0 + 1, Math.min(st.u1 - 1, cut)));
    }
    const edges = [st.u0, ...cuts, st.u1];
    for (let i = 0; i < keep.length; i++) {
      const u0 = edges[i], u1 = edges[i + 1];
      if (u1 - u0 < 1) continue;
      const q = keep[i];
      const x = {
        ...st, u0, u1, flags: [...(st.flags || [])],
        a: [st.dir[0] * u0 + st.nrm[0] * st.rho, st.dir[1] * u0 + st.nrm[1] * st.rho],
        b: [st.dir[0] * u1 + st.nrm[0] * st.rho, st.dir[1] * u1 + st.nrm[1] * st.rho],
        size: { shape: q.sz.shape, w: q.sz.w, d: q.sz.d }, label: labels[q.li].text,
      };
      if (q.sz.sys) { x.sys = q.sz.sys; x.sysFrom = 'label'; }
      delete x.mat; delete x.wall; delete x.deck; delete x.service;
      if (q.sz.mat) x.mat = q.sz.mat;
      if (q.sz.wall) x.wall = q.sz.wall;
      if (q.sz.deck) x.deck = q.sz.deck;
      if (q.sz.service) x.service = q.sz.service;
      out.push(x);
    }
  }
  return out;
}
