// What is drawn at a duct's end (pure): the symbols a mechanical plan puts on the last piece of a duct to say where it
// goes from there.
//   - a BREAK: a fine line across the end with a zigzag in it -> the duct continues off this view (another area, a
//     match line); never an open end.
//   - a box the duct's width with a DIAGONAL (one slash: return / exhaust duct up; dashed: down) or an X (supply duct
//     up; dashed: down), as deep along the duct as the duct's own depth or about square, or a smaller box closed on all
//     four sides on its centreline (a riser smaller than its duct): the duct turns up or down there. Over another duct it drops (or rises) into it - a tap from
//     above or below; elsewhere it is a riser to another level. A box like that is not an air device.
//   - a round or flat oval end with an X across it: the same for round and flat oval duct (the riser from a unit).
//
//   endSymbol(end, { segs, index, paths }) -> { kind: 'break' } | { kind: 'turn', up, sys: 'SA' | 'RA' | null,
//     center: [x, y], box: [x0, y0, x1, y1], along? (the box's depth along the duct, points), size? ([across, along]
//     points: a turn drawn smaller than its duct) } | null
//   end = { p: [x, y] (the centreline end), out: [ux, uy] (outward), d (width, points) }

const DEG = Math.PI / 180;

/** The page's lines near an end, as (u: along the duct, outward from the end; v: across) coordinates. */
function local(end, { segs, index, paths }, reach) {
  const [px, py] = end.p, [ux, uy] = end.out;
  const out = [];
  for (const i of index.query(px - reach, py - reach, px + reach, py + reach)) {
    const s = segs[i];
    const P = (x, y) => [(x - px) * ux + (y - py) * uy, -(x - px) * uy + (y - py) * ux];
    const [u1, v1] = P(s.x1, s.y1), [u2, v2] = P(s.x2, s.y2);
    const path = paths ? paths[s.p] : null;
    // (dark: black or near it - not the screened grey architecture, casework, a ceiling grid)
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(path?.color || '#000000');
    const dark = !m || 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16) < 64;
    out.push({ u1, v1, u2, v2, len: Math.hypot(u2 - u1, v2 - v1), dash: !!path?.dash, w: path?.w ?? 1, dark });
  }
  return out;
}

/** A break line: a fine line across the end (within a point or two of it, most of the duct's width) with a zigzag
 * in its middle - short steep pieces joined end to end, standing out of the line by a point or more. */
function isBreak(L, d, ductPen) {
  const fine = L.filter((g) => g.w < ductPen - 0.2 && g.len > 0.2 && Math.max(g.u1, g.u2) > -3 && Math.min(g.u1, g.u2) < 3);
  // the straight pieces across, at one u
  const across = fine.filter((g) => Math.abs(g.u2 - g.u1) < 0.3 && Math.abs(g.v2 - g.v1) > 0.5);
  if (!across.length) return false;
  const byU = new Map();
  for (const g of across) { const k = Math.round((g.u1 + g.u2) / 2 / 0.6); byU.set(k, (byU.get(k) || 0) + Math.abs(g.v2 - g.v1)); }
  // any line across with a zigzag of its own (the end may have other lines across: a joint, a damper)
  for (const [uk, cover] of byU) {
    if (cover < 0.45 * d) continue;
    const u0 = uk * 0.6;
    const zig = fine.filter((g) => {
      const du = Math.abs(g.u2 - g.u1), dv = Math.abs(g.v2 - g.v1);
      if (g.len > 6 || du < 0.6 || dv < 0.3) return false;
      if (Math.abs((g.v1 + g.v2) / 2) > d / 3 + 1) return false;
      return Math.abs(g.u1 - u0) < 3 && Math.abs(g.u2 - u0) < 3 && Math.max(Math.abs(g.u1 - u0), Math.abs(g.u2 - u0)) > 0.8;
    });
    if (zig.length < 2) continue;
    // a zigzag stands out on both sides of its line (a box's corner pieces lie on one side)
    const off = zig.flatMap((g) => [g.u1 - u0, g.u2 - u0]);
    if (Math.max(...off) < 0.7 || Math.min(...off) > -0.7) continue;
    // a zig: two of them share an end and turn back there (both run off to the same side of it along the duct; a
    // leader drawn in short pieces runs on)
    const ends = zig.flatMap((g) => [[g.u1, g.v1, g.u2, g.v2], [g.u2, g.v2, g.u1, g.v1]]);
    for (let i = 0; i < ends.length; i++) {
      for (let j = i + 1; j < ends.length; j++) {
        if ((i >> 1) === (j >> 1) || Math.hypot(ends[i][0] - ends[j][0], ends[i][1] - ends[j][1]) >= 0.4) continue;
        if (Math.hypot(ends[i][2] - ends[j][2], ends[i][3] - ends[j][3]) < 0.4) continue; // one line drawn twice
        const a = ends[i][2] - ends[i][0], b = ends[j][2] - ends[j][0];
        if (a * b > 0 && Math.min(Math.abs(a), Math.abs(b)) > 0.5) return true;
      }
    }
  }
  return false;
}

/** The slash or X in a box at the end: diagonals about 45 degrees to the duct, each spanning most of the width, inside
 * the last width-and-a-bit of the duct (or just past its end). */
function squareBox(L, d) {
  const diag = [];
  for (const g of L) {
    const du = g.u2 - g.u1, dv = g.v2 - g.v1;
    if (g.len < 0.12 * d) continue;
    const a = Math.abs(Math.atan2(dv, du)) / DEG;
    const ang = Math.min(a, 180 - a); // 0 = along the duct
    if (ang < 25 || ang > 65) continue;
    const umin = Math.min(g.u1, g.u2), umax = Math.max(g.u1, g.u2);
    if (umin < -1.35 * d - 1 || umax > 1.35 * d + 1) continue;
    if (Math.max(Math.abs(g.v1), Math.abs(g.v2)) > d / 2 + 1.2) continue;
    const sign = Math.sign(du * dv) || 1;
    diag.push({ ...g, sign, umin, umax });
  }
  if (!diag.length) return null;
  // one family per direction: pieces of a dashed diagonal lie on one line
  const fam = (sign) => {
    const gs = diag.filter((g) => g.sign === sign);
    if (!gs.length) return null;
    // the line v = sign * u + c through each piece: pieces on one line (within a point and a half) are one diagonal
    const items = gs.map((g) => ({ g, c: ((g.v1 - sign * g.u1) + (g.v2 - sign * g.u2)) / 2 })).sort((p, q) => p.c - q.c);
    const byC = new Map();
    let k = -1, last = -Infinity;
    for (const { g, c } of items) {
      if (c - last > 1.5) k++;
      last = c;
      const f = byC.get(k) || { span: 0, pieces: 0, dash: false, c, umin: Infinity, umax: -Infinity, vmin: Infinity, vmax: -Infinity, parts: [] };
      f.vmin = Math.min(f.vmin, g.v1, g.v2); f.vmax = Math.max(f.vmax, g.v1, g.v2); f.span = f.vmax - f.vmin; f.pieces++; f.dash = f.dash || g.dash; f.umin = Math.min(f.umin, g.umin); f.umax = Math.max(f.umax, g.umax);
      f.parts.push([g.umin, g.umax]);
      byC.set(k, f);
    }
    // drawn in pieces with gaps between them: a dashed diagonal
    for (const f of byC.values()) {
      const ps = f.parts.sort((p, q) => p[0] - q[0]);
      let reach = ps[0][1];
      for (const q of ps.slice(1)) { if (q[0] > reach + 0.5) f.gaps = (f.gaps || 0) + 1; reach = Math.max(reach, q[1]); }
    }
    const best = [...byC.values()].sort((a, b) => b.span - a.span)[0];
    return best.span >= 0.75 * d ? best : null;
  };
  // a box the duct's width: each diagonal runs wall to wall over about a width along the duct
  const fits = (f) => f && f.umax - f.umin >= 0.7 * d && f.umax - f.umin <= 1.35 * d + 1;
  const a = fam(1), b = fam(-1);
  const fs = [a, b].filter(fits);
  if (!fs.length) return null;
  // the diagonal ends at the box's corners: one running on past the duct's walls is an air device's (a return grille
  // drawn round its neck), not a turn
  for (const [f, sign] of [[a, 1], [b, -1]]) {
    if (!f || !fs.includes(f)) continue;
    const past = L.some((g) => {
      const du = g.u2 - g.u1, dv = g.v2 - g.v1;
      if (g.len < 1 || (Math.sign(du * dv) || 1) !== sign) return false;
      const ang = Math.abs(Math.atan2(dv, du)) / DEG;
      if (Math.min(ang, 180 - ang) < 30 || Math.min(ang, 180 - ang) > 60) return false;
      const c = ((g.v1 - sign * g.u1) + (g.v2 - sign * g.u2)) / 2;
      return Math.abs(c - f.c) < 1.2 && Math.max(Math.abs(g.v1), Math.abs(g.v2)) > d / 2 + 1.5;
    });
    if (past) return null;
  }
  const umin = Math.min(...fs.map((f) => f.umin)), umax = Math.max(...fs.map((f) => f.umax));
  // closed by a line across the duct at one of its ends, no longer than the duct is wide (an air device's face, wider
  // than its neck, is not a turn)
  const edge = (u) => {
    const ps = L.filter((g) => Math.abs(g.u2 - g.u1) < 0.4 && Math.abs((g.u1 + g.u2) / 2 - u) < 1.2 && Math.abs(g.v2 - g.v1) > 0.3
      && Math.max(Math.abs(g.v1), Math.abs(g.v2)) <= d / 2 + 1.5);
    return ps.reduce((s, g) => s + Math.abs(g.v2 - g.v1), 0) >= 0.6 * d;
  };
  const closed = edge(umin) || edge(umax);
  if (!closed) return null;
  const dashed = fs.some((f) => f.dash || (f.gaps || 0) >= 1);
  return { x: fs.length === 2, dashed, uc: (umin + umax) / 2 };
}

/** (round 7) A turn box drawn deeper or shallower than square (a 24x10 turning down is drawn 24 across the duct, 10
 * along it), or smaller than its duct (a 14x16 riser off a 28x8's end): a closed box on the duct's centreline - lines
 * across at both its ends, its sides drawn - with its slash or X drawn corner to corner (an elbow's arc over another
 * duct, a transition's cheeks, are no box). -> as turnBox's, with across and along (points) */
function closedBox(L, d) {
  const diag = [];
  for (const g of L) {
    const du = g.u2 - g.u1, dv = g.v2 - g.v1;
    if (g.len < 0.12 * d) continue;
    const a = Math.abs(Math.atan2(dv, du)) / DEG;
    const ang = Math.min(a, 180 - a); // 0 = along the duct
    if (ang < 20 || ang > 80) continue;
    const umin = Math.min(g.u1, g.u2), umax = Math.max(g.u1, g.u2);
    if (umin < -1.35 * d - 1 || umax > 1.35 * d + 1) continue;
    if (Math.max(Math.abs(g.v1), Math.abs(g.v2)) > d / 2 + 1.2) continue;
    const sign = Math.sign(du * dv) || 1;
    diag.push({ ...g, sign, umin, umax });
  }
  if (!diag.length) return null;
  // one family per direction: pieces of a dashed diagonal lie on one line
  const fam = (sign) => {
    const gs = diag.filter((g) => g.sign === sign);
    if (!gs.length) return null;
    // the line v = sign * u + c through each piece: pieces on one line (within a point and a half) are one diagonal
    const items = gs.map((g) => ({ g, c: ((g.v1 - sign * g.u1) + (g.v2 - sign * g.u2)) / 2 })).sort((p, q) => p.c - q.c);
    const byC = new Map();
    let k = -1, last = -Infinity;
    for (const { g, c } of items) {
      if (c - last > 1.5) k++;
      last = c;
      const f = byC.get(k) || { span: 0, pieces: 0, dash: false, c, umin: Infinity, umax: -Infinity, vmin: Infinity, vmax: -Infinity, parts: [], drawn: 0 };
      f.vmin = Math.min(f.vmin, g.v1, g.v2); f.vmax = Math.max(f.vmax, g.v1, g.v2); f.span = f.vmax - f.vmin; f.pieces++; f.dash = f.dash || g.dash; f.umin = Math.min(f.umin, g.umin); f.umax = Math.max(f.umax, g.umax);
      f.parts.push([g.umin, g.umax]);
      f.drawn += g.len;
      byC.set(k, f);
    }
    // drawn in pieces with gaps between them: a dashed diagonal
    for (const f of byC.values()) {
      const ps = f.parts.sort((p, q) => p[0] - q[0]);
      let reach = ps[0][1];
      for (const q of ps.slice(1)) { if (q[0] > reach + 0.5) f.gaps = (f.gaps || 0) + 1; reach = Math.max(reach, q[1]); }
    }
    const best = [...byC.values()].sort((a, b) => b.span - a.span)[0];
    return best.span >= 0.4 * d ? best : null;
  };
  // each diagonal runs corner to corner: across the duct (wall to wall, or a smaller box's width), along it a quarter
  // of that to one and a half times it (a riser's depth), no more than a width and a bit
  const fits = (f) => {
    if (!f) return false;
    const along = f.umax - f.umin;
    return along >= 0.25 * f.span - 1 && along <= 1.6 * f.span + 1 && along <= 1.35 * d + 1 && (f.span >= 0.75 * d || along >= 0.5 * f.span);
  };
  const a = fam(1), b = fam(-1);
  let fs = [a, b].filter(fits);
  if (!fs.length) return null;
  // a box the duct's width: its diagonals wall to wall; a smaller one: its diagonals corner to corner of the one box (a
  // transition's two cheeks angling out from a narrower duct are no box)
  if (fs.some((f) => f.span >= 0.75 * d)) fs = fs.filter((f) => f.span >= 0.75 * d);
  else if (fs.length === 2 && (Math.abs(fs[0].vmin - fs[1].vmin) > 1.5 || Math.abs(fs[0].vmax - fs[1].vmax) > 1.5 || Math.abs(fs[0].umin - fs[1].umin) > 1.5 || Math.abs(fs[0].umax - fs[1].umax) > 1.5)) return null;
  // the diagonal ends at the box's corners: one running on past the duct's walls is an air device's (a return grille
  // drawn round its neck), not a turn
  for (const [f, sign] of [[a, 1], [b, -1]]) {
    if (!f || !fs.includes(f)) continue;
    const past = L.some((g) => {
      const du = g.u2 - g.u1, dv = g.v2 - g.v1;
      if (g.len < 1 || (Math.sign(du * dv) || 1) !== sign) return false;
      const ang = Math.abs(Math.atan2(dv, du)) / DEG;
      if (Math.min(ang, 180 - ang) < 20 || Math.min(ang, 180 - ang) > 80) return false;
      const c = ((g.v1 - sign * g.u1) + (g.v2 - sign * g.u2)) / 2;
      return Math.abs(c - f.c) < 1.2 && Math.max(Math.abs(g.v1), Math.abs(g.v2)) > d / 2 + 1.5;
    });
    if (past) return null;
  }
  const umin = Math.min(...fs.map((f) => f.umin)), umax = Math.max(...fs.map((f) => f.umax));
  const vmin = Math.min(...fs.map((f) => f.vmin)), vmax = Math.max(...fs.map((f) => f.vmax));
  const across = vmax - vmin, along = umax - umin;
  // (the box at this end: reaching it - a short duct's other end sees the same box a little way back, round 7)
  if (umax < -Math.max(2, 0.2 * d)) return null;
  // closed by a line across the duct at one of its ends, no longer than the duct is wide (an air device's face, wider
  // than its neck, is not a turn)
  const edge = (u) => {
    const ps = L.filter((g) => Math.abs(g.u2 - g.u1) < 0.4 && Math.abs((g.u1 + g.u2) / 2 - u) < 1.2 && Math.abs(g.v2 - g.v1) > 0.3
      && Math.max(Math.abs(g.v1), Math.abs(g.v2)) <= d / 2 + 1.5);
    return ps.reduce((s, g) => s + Math.abs(g.v2 - g.v1), 0) >= 0.6 * across;
  };
  // (a side of the box along the duct at v: how much of it is drawn, a wall running on past it counted for its part)
  const side = (v) => {
    let got = 0;
    for (const g of L) {
      if (Math.abs(g.v2 - g.v1) >= 0.4 || Math.abs((g.v1 + g.v2) / 2 - v) >= 1.2) continue;
      got += Math.max(0, Math.min(umax, Math.max(g.u1, g.u2)) - Math.max(umin, Math.min(g.u1, g.u2)));
    }
    return got >= 0.6 * along;
  };
  // a closed box on the duct's centreline, its diagonals drawn corner to corner
  if (Math.abs((vmin + vmax) / 2) > 0.15 * d + 1 || !edge(umin) || !edge(umax) || !side(vmin) || !side(vmax)) return null;
  if (fs.some((f) => f.drawn < 0.45 * Math.hypot(f.span, f.umax - f.umin))) return null;
  const dashed = fs.some((f) => f.dash || (f.gaps || 0) >= 1);
  return { x: fs.length === 2, dashed, uc: (umin + umax) / 2, across, along };
}

/** The slash or X in a box at the end: a box the duct's width about as deep as wide (squareBox, as ever), else a closed
 * box drawn deeper, shallower or smaller (closedBox). -> { x, dashed, uc, across?, along? } (points) or null */
function turnBox(L, d) {
  const sq = squareBox(L, d);
  if (sq) return { ...sq, across: d };
  return closedBox(L, d);
}

/** A round or flat oval duct's end drawn as its section (a circle or an oval, in short pieces) with lines crossing
 * inside it: the duct turning up (or down) there. */
function turnOval(L, d, ductPen) {
  const arcs = L.filter((g) => g.w >= ductPen - 0.15 && g.len < 3.5 && g.len > 0.05 && Math.abs(g.u2 - g.u1) > 0.05 && Math.abs(g.v2 - g.v1) > 0.05);
  const near = arcs.filter((g) => { const u = (g.u1 + g.u2) / 2, v = (g.v1 + g.v2) / 2; return u > -1.5 * d && u < 1.5 * d && Math.abs(v) < d / 2 + 2; });
  if (near.length < 10) return null;
  const us = near.flatMap((g) => [g.u1, g.u2]), vs = near.flatMap((g) => [g.v1, g.v2]);
  const umin = Math.min(...us), umax = Math.max(...us), vmin = Math.min(...vs), vmax = Math.max(...vs);
  if (vmax - vmin < 0.8 * d || vmax - vmin > d + 3) return null;
  if (umax - umin < 0.45 * d || umax - umin > 1.5 * d) return null;
  // round on both sides across the duct: pieces near each wall
  if (!near.some((g) => g.v1 > d / 2 - 2.5) || !near.some((g) => g.v1 < -d / 2 + 2.5)) return null;
  // crossing lines inside it
  // (only the far half of the round drawn - the duct's walls run on to its middle - its X across the whole round: round
  // 7, a 12" supply's end turning down into a shaft read as up)
  const half = umax - umin < 0.75 * d;
  const cross = L.filter((g) => g.w < ductPen - 0.15 && g.len > 0.25 * d && Math.min(g.u1, g.u2) >= umin - (half ? d / 2 : 0) - 1 && Math.max(g.u1, g.u2) <= umax + 1
    && Math.min(g.v1, g.v2) >= vmin - 1 && Math.max(g.v1, g.v2) <= vmax + 1 && Math.abs(g.v2 - g.v1) > 0.15 * d && Math.abs(g.u2 - g.u1) > 0.15 * d);
  if (cross.length < 2) return null;
  // the lines cross inside the section, not run on past it (an air device's X runs on to its face's corners)
  const past = L.some((g) => g.w < ductPen - 0.15 && g.len > 0.25 * d && (Math.min(g.v1, g.v2) < vmin - 3 || Math.max(g.v1, g.v2) > vmax + 3)
    && cross.some((c) => { const a = (c.v2 - c.v1) / (c.u2 - c.u1), b = (g.v2 - g.v1) / ((g.u2 - g.u1) || 1e-9); return Math.abs(a - b) < 0.05 && Math.abs((c.v1 - a * c.u1) - (g.v1 - b * g.u1)) < 0.6; }));
  if (past) return null;
  return { uc: half ? umin : (umin + umax) / 2, dashed: cross.some((g) => g.dash) || gapped(cross, cross) };
}

/** A line of the X drawn in strokes with gaps between them (a dashed X drawn as short strokes, not with a dash pattern:
 * round 7, an X drawn as four strokes with a gap at its middle read as a duct turning up): the strokes of `pieces` on
 * the line of any of `seeds`, a gap of more than half a point between two of them. */
function gapped(pieces, seeds) {
  const dir = (g) => {
    const du = g.u2 - g.u1, dv = g.v2 - g.v1, l = Math.hypot(du, dv) || 1;
    return du < 0 || (du === 0 && dv < 0) ? [-du / l, -dv / l] : [du / l, dv / l];
  };
  for (const s of seeds) {
    const t = dir(s), off = (g) => -t[1] * g.u1 + t[0] * g.v1, o0 = off(s);
    const line = pieces.filter((g) => { const q = dir(g); return Math.abs(q[0] * t[1] - q[1] * t[0]) <= 0.08 && Math.abs(off(g) - o0) <= 1; })
      .map((g) => { const a = t[0] * g.u1 + t[1] * g.v1, b = t[0] * g.u2 + t[1] * g.v2; return [Math.min(a, b), Math.max(a, b)]; })
      .sort((p, q) => p[0] - q[0]);
    if (line.length < 2) continue;
    let reach = line[0][1];
    for (const q of line.slice(1)) { if (q[0] > reach + 0.5) return true; reach = Math.max(reach, q[1]); }
  }
  return false;
}

/** The symbol at one end of a duct, or null. */
export function endSymbol(end, ctx, { ductPen = 1.2 } = {}) {
  const d = end.d;
  const L = local(end, ctx, 1.5 * d + 6);
  if (isBreak(L, d, ductPen)) return { kind: 'break' };
  let t = turnBox(L, d);
  if (!t) { const o = turnOval(L, d, ductPen); if (o) t = { x: true, dashed: o.dashed, uc: o.uc }; }
  if (!t) return null;
  const [px, py] = end.p, [ux, uy] = end.out;
  const center = [px + ux * t.uc, py + uy * t.uc];
  const h = d / 2;
  return {
    kind: 'turn', up: !t.dashed, sys: t.x ? 'SA' : 'RA', center,
    box: [center[0] - h, center[1] - h, center[0] + h, center[1] + h],
    // (round 7) how deep the box is along the duct (points), and the turn's own size where it is drawn smaller than its
    // duct: [across, along] points
    ...(t.along ? { along: t.along } : {}),
    ...(t.across && t.across < 0.85 * d ? { size: [t.across, t.along] } : {}),
  };
}

/**
 * Existing duct carrying on past a new duct's end (round 7, a renovation: the new work in the duct's pen, the duct that
 * is there in a lighter one): two solid lighter lines along the duct, one each side of its centreline, starting at the
 * end (within 4") and running on 6" at least, as far apart as a duct (4" up to twice the new duct's width and a foot).
 * end = { p, out, d } as endSymbol's; ctx { segs, index, paths }. -> true / false
 */
export function existingAt(end, ctx, { ductPen = 1.2, ptPerFt = 9 } = {}) {
  const d = end.d;
  const L = local(end, ctx, Math.max(1.5 * d, ptPerFt) + ptPerFt);
  const near = (4 / 12) * ptPerFt, on = (6 / 12) * ptPerFt;
  const walls = L.filter((g) => {
    if (g.dash || g.w >= ductPen - 0.2) return false;
    const du = Math.abs(g.u2 - g.u1);
    if (du < on || Math.abs(g.v2 - g.v1) > 0.05 * du) return false;
    const u0 = Math.min(g.u1, g.u2), u1 = Math.max(g.u1, g.u2);
    return u0 >= -near && u0 <= near && u1 >= on;
  }).map((g) => ({ v: (g.v1 + g.v2) / 2, u1: Math.max(g.u1, g.u2) }));
  const minGap = (4 / 12) * ptPerFt, maxGap = 2 * d + ptPerFt;
  for (const a of walls) {
    if (a.v <= 0) continue;
    for (const b of walls) {
      if (b.v >= 0) continue;
      const gap = a.v - b.v;
      if (gap < minGap || gap > maxGap || Math.abs(a.v + b.v) > 0.5 * gap) continue;
      if (Math.min(a.u1, b.u1) >= on) return true;
    }
  }
  return false;
}

/**
 * (round 9) An existing duct crossing a new duct's way at its end (a renovation: a new branch, or a box's inlet, taken off
 * an existing main drawn in a lighter pen): two solid lighter black lines (0.3 pt or more: not the grey architecture or
 * casework, not a fine leader) square to the duct (within 6 degrees), 4" up to twice
 * the duct's width and a foot apart, the end between them or at most 4" short of the nearer, that nearer one running
 * across the duct's whole width and on past both its sides, the other over half of it. end = { p, out, d } as
 * endSymbol's; ctx { segs, index, paths }. -> true / false
 */
export function existingAcross(end, ctx, { ductPen = 1.2, ptPerFt = 9 } = {}) {
  const d = end.d;
  const L = local(end, ctx, 2 * d + 2 * ptPerFt);
  const near = (4 / 12) * ptPerFt;
  const half = d / 2;
  const across = [];
  for (const g of L) {
    if (g.dash || !g.dark || g.w >= ductPen - 0.2 || g.w < 0.3) continue;
    const du = Math.abs(g.u2 - g.u1), dv = Math.abs(g.v2 - g.v1);
    if (dv < 2 || du > Math.tan(6 * Math.PI / 180) * dv) continue;
    across.push({ u: (g.u1 + g.u2) / 2, v0: Math.min(g.v1, g.v2), v1: Math.max(g.v1, g.v2) });
  }
  // (a line drawn in pieces along it counts by its pieces together)
  const lines = [];
  for (const g of across.sort((a, b) => a.u - b.u || a.v0 - b.v0)) {
    const l = lines.find((x) => Math.abs(x.u - g.u) < 0.4 && g.v0 <= x.v1 + 1.5 && g.v1 >= x.v0 - 1.5);
    if (l) { l.v0 = Math.min(l.v0, g.v0); l.v1 = Math.max(l.v1, g.v1); } else lines.push({ ...g });
  }
  const covers = (l, k) => Math.min(l.v1, half) - Math.max(l.v0, -half) >= k * d;
  const minGap = (4 / 12) * ptPerFt, maxGap = 2 * d + ptPerFt;
  for (const a of lines) {
    // (the nearer wall: across the whole width and past both sides)
    if (a.u > near || a.v0 > -half - 1 || a.v1 < half + 1) continue;
    for (const b of lines) {
      const gap = b.u - a.u;
      if (gap < minGap || gap > maxGap || b.u < 0 || !covers(b, 0.5)) continue;
      return true;
    }
  }
  return false;
}

/**
 * The round risers on a view (a round duct turning up or down, drawn wherever it is - a branch elbows into it, a fire
 * damper between): a circle in the duct's pen (many short pieces; in dashes for one going down) with an X or one
 * slash of the symbol pen across it, through its middle (legend: X = supply, slash = return / exhaust).
 * ctx { segs, index, paths } (every line of the view), region [x0, y0, x1, y1] -> [{ center, r, up, sys }]
 */
export function roundRisers({ segs, index, paths }, region, { ductPen = 1.2 } = {}) {
  const wOf = (s) => paths?.[s.p]?.w ?? 1;
  const inR = (s) => s.x1 >= region[0] && s.x1 <= region[2] && s.y1 >= region[1] && s.y1 <= region[3];
  // the diagonals of the symbol pen
  const diag = [];
  for (const s of segs) {
    const w = wOf(s);
    if (w >= ductPen - 0.15 || w < 0.5 || !inR(s)) continue;
    const dx = s.x2 - s.x1, dy = s.y2 - s.y1, L = Math.hypot(dx, dy);
    if (L < 6 || L > 60) continue;
    const a = Math.abs(Math.atan2(dy, dx)) / DEG;
    const fold = a > 90 ? 180 - a : a;
    if (fold < 30 || fold > 60) continue;
    diag.push({ s, L, m: [(s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2], dir: [dx / L, dy / L] });
  }
  const out = [];
  const seen = [];
  for (const g of diag) {
    if (seen.some((c) => Math.hypot(c[0] - g.m[0], c[1] - g.m[1]) < 3)) continue;
    // an X: another diagonal crossing it at its middle, about as long
    const other = diag.find((h) => h !== g && Math.hypot(h.m[0] - g.m[0], h.m[1] - g.m[1]) < 1.5 && Math.abs(h.L - g.L) < 0.2 * g.L
      && Math.abs(h.dir[0] * g.dir[0] + h.dir[1] * g.dir[1]) < 0.35);
    const c = other ? [(g.m[0] + other.m[0]) / 2, (g.m[1] + other.m[1]) / 2] : g.m;
    const r = g.L / 2 / 0.98;
    // the circle round it: short duct-pen pieces at about that radius, all the way round (in dashes: most of the way)
    const near = [...index.query(c[0] - r * 1.4, c[1] - r * 1.4, c[0] + r * 1.4, c[1] + r * 1.4)].map((i) => segs[i]);
    const bins = new Array(36).fill(0);
    let pieces = 0, len = 0;
    let R = 0;
    for (const s of near) {
      if (wOf(s) < ductPen - 0.15) continue;
      const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
      if (L > Math.max(2.5, 0.35 * r)) continue;
      const m = [(s.x1 + s.x2) / 2 - c[0], (s.y1 + s.y2) / 2 - c[1]];
      const rr = Math.hypot(m[0], m[1]);
      if (rr < 0.8 * r || rr > 1.25 * r) continue;
      // along the circle, not across it
      if (L > 0.1 && Math.abs((m[0] * (s.x2 - s.x1) + m[1] * (s.y2 - s.y1)) / (rr * L)) > 0.5) continue;
      pieces++; len += L; R += rr;
      bins[Math.floor(((Math.atan2(m[1], m[0]) / DEG + 360) % 360) / 10)] = 1;
    }
    const cover = bins.reduce((a, b) => a + b, 0);
    if (pieces < 10 || cover < 30) continue;
    R /= pieces;
    // drawn in dashes: much less line than its round
    const dashed = len < 0.8 * 2 * Math.PI * R;
    seen.push(c);
    out.push({ center: c, r: R, up: !dashed, sys: other ? 'SA' : 'RA' });
  }
  return out;
}
