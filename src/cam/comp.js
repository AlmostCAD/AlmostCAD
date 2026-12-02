// MANUFACTURE (CAM) 0.121 c121c fix round: the control's cutter compensation worked out (pure), so the simulation, the
// model gouge check and the program check play the tool where the control puts it. A program "in control" follows
// the part line with G41 / G42 and the control moves the tool its radius (the D register) to the side:
//   the move that turns it on (G41 / G42) ends offset, the moves under it are offset (lines sideways, arcs by their
//   radius: an arc whose offset radius is not more than 0 is an alarm on a real control), a gap at an outside corner
//   is closed by an arc round the corner, an overlap at an inside corner is trimmed where the offset moves cross, and
//   the move that turns it off (G40) starts offset and ends on its own point.
//
//   compensate(moves, R) -> { moves (tool centres), problems: [{ text, line }] }
//     moves: [{ k: 'rapid' | 'feed', x, y, z, arc?: { c, cw }, comp?: 'left' | 'right' | 'off', line? }] (mill, XY)
const EPS = 1e-7;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len = (v) => Math.hypot(v[0], v[1]);
const unit = (v) => { const L = len(v) || 1; return [v[0] / L, v[1] / L]; };
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];

/** A move's direction at its start and end (arcs: the tangent). */
function tangents(from, m) {
  if (!m.arc) { const d = unit(sub([m.x, m.y], from)); return [d, d]; }
  const c = m.arc.c, s = m.arc.cw ? -1 : 1;
  const r0 = unit(sub(from, c)), r1 = unit(sub([m.x, m.y], c));
  return [[-s * r0[1], s * r0[0]], [-s * r1[1], s * r1[0]]];
}

/** One move offset R to the side (side 1 left, -1 right): its start and end, or null with why. */
function offsetMove(from, m, R, side) {
  if (!m.arc) {
    const d = unit(sub([m.x, m.y], from));
    if (len(sub([m.x, m.y], from)) < EPS) return { a: from.slice(), b: [m.x, m.y], arc: null };
    const n = [-d[1] * side * R, d[0] * side * R];
    return { a: [from[0] + n[0], from[1] + n[1]], b: [m.x + n[0], m.y + n[1]], arc: null };
  }
  const c = m.arc.c;
  const r = len(sub(from, c));
  // travelling counter-clockwise the centre is on the left: a left offset goes toward it
  const toward = (m.arc.cw ? -1 : 1) * side;
  const r2 = r - toward * R;
  if (r2 <= 1e-6) return { bad: r };
  const k = r2 / r;
  const k1 = r2 / (len(sub([m.x, m.y], c)) || r);
  return { a: [c[0] + (from[0] - c[0]) * k, c[1] + (from[1] - c[1]) * k], b: [c[0] + (m.x - c[0]) * k1, c[1] + (m.y - c[1]) * k1], arc: { c, cw: m.arc.cw }, r2 };
}

/** Where two lines (point + direction) cross: the parameter along the first, or null when they run side by side. */
function crossAt(p, d, q, e) {
  const den = cross(d, e);
  if (Math.abs(den) < 1e-12) return null;
  return cross(sub(q, p), e) / den;
}

export function compensate(moves, R) {
  if (!(R > 0) || !moves.some((m) => m.comp === 'left' || m.comp === 'right')) return { moves, problems: [] };
  const out = [];
  const problems = [];
  let at = null;
  let i = 0;
  while (i < moves.length) {
    const m = moves[i];
    if (!(m.comp === 'left' || m.comp === 'right') || !at || m.k === 'cycle') {
      out.push(m);
      if (m.k !== 'cycle' && m.k !== 'dwell' && m.x !== undefined) at = [m.x, m.y, m.z];
      i++;
      continue;
    }
    // the run: the move turning it on, the moves under it, the move turning it off (or the end)
    const side = m.comp === 'left' ? 1 : -1;
    let j = i + 1;
    while (j < moves.length && moves[j].comp !== 'off' && moves[j].k === 'feed') j++;
    const inner = [];
    let from = [m.x, m.y];
    for (let q = i + 1; q < Math.min(j, moves.length); q++) {
      const mv = moves[q];
      const o = offsetMove(from, mv, R, side);
      if (o.bad !== undefined) {
        problems.push({ text: `An arc of radius ${o.bad.toFixed(4)}" under ${side > 0 ? 'G41' : 'G42'} is not bigger than the tool's radius ${R.toFixed(4)}": the control stops with an alarm`, line: mv.line });
        inner.push({ m: mv, from, a: from.slice(), b: [mv.x, mv.y], arc: null });
      } else inner.push({ m: mv, from, ...o });
      from = [mv.x, mv.y];
    }
    // the joints: a gap round an outside corner, an overlap at an inside one
    const pieces = [];
    for (let q = 0; q < inner.length; q++) {
      const cur = inner[q];
      pieces.push(cur);
      const nx = inner[q + 1];
      if (!nx) break;
      const gap = len(sub(nx.a, cur.b));
      if (gap < 1e-6) continue;
      const t1 = tangents(cur.from, cur.m)[1], t2 = tangents(nx.from, nx.m)[0];
      const turn = cross(t1, t2) * side;      // > 0: turning toward the offset side (an inside corner)
      if (turn > 1e-9) {
        // trimmed where the two offset moves cross (their tangents there)
        const s = crossAt(cur.b, t1, nx.a, t2);
        if (s !== null && s < 0 && s > -4 * R) {
          const X = [cur.b[0] + t1[0] * s, cur.b[1] + t1[1] * s];
          cur.b = X; nx.a = X;
        }
      } else {
        const V = [cur.m.x, cur.m.y];
        pieces.push({ corner: true, b: nx.a, arc: { c: V, cw: side > 0 } });
      }
    }
    // written out: on, the offset moves, off
    const zOn = m.z;
    const first = pieces[0];
    out.push({ ...m, comp: undefined, x: first ? first.a[0] : m.x, y: first ? first.a[1] : m.y, z: zOn });
    let z = zOn;
    for (const p of pieces) {
      if (p.corner) { out.push({ k: 'feed', x: p.b[0], y: p.b[1], z, f: 'cut', arc: p.arc, F: out[out.length - 1].F, corner: true }); continue; }
      const prev = out[out.length - 1];
      if (len(sub([prev.x, prev.y], p.a)) > 1e-6) out.push({ k: 'feed', x: p.a[0], y: p.a[1], z: p.m.z, f: p.m.f, F: p.m.F, line: p.m.line });
      z = p.m.z;
      out.push({ ...p.m, comp: undefined, x: p.b[0], y: p.b[1], z, ...(p.arc ? { arc: p.arc } : { arc: undefined }) });
    }
    if (j < moves.length) { out.push({ ...moves[j], comp: undefined }); at = [moves[j].x, moves[j].y, moves[j].z]; }
    else { const last = moves[moves.length - 1]; at = [last.x, last.y, last.z]; }
    i = j + 1;
  }
  return { moves: out, problems };
}
