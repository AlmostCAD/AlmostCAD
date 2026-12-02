// Projected (included) geometry: body edges/faces/vertices projected into a sketch plane.
// Projected entities are fixed and carry `ref: <projection id>`; they update on regeneration.
import { addPoint, addLine, addCircle, addArc, addSpline, nid } from './model.js';

/** Create sketch entities for projected curves. Returns created entity ids. */
export function createProjected(sk, projId, curves) {
  const ids = [];
  const P = (p) => addPoint(sk, p[0], p[1], { ref: projId, fixed: true });
  for (const c of curves) {
    if (c.type === 'line') ids.push(addLine(sk, P(c.a), P(c.b), false));
    else if (c.type === 'circle') { const cc = P(c.c); const id = addCircle(sk, cc, c.r, false); sk.ents[id].ref = projId; ids.push(id); }
    else if (c.type === 'arc') {
      const s = [c.c[0] + c.r * Math.cos(c.a0), c.c[1] + c.r * Math.sin(c.a0)];
      const e = [c.c[0] + c.r * Math.cos(c.a1), c.c[1] + c.r * Math.sin(c.a1)];
      ids.push(addArc(sk, P(c.c), P(s), P(e), false));
    } else if (c.type === 'polyline') {
      const pts = c.pts.map((p) => P(p));
      ids.push(addSpline(sk, pts, false));
    } else if (c.type === 'point') ids.push(P(c.p));
  }
  for (const id of ids) if (sk.ents[id]) sk.ents[id].ref = projId;
  return ids;
}

/** Update projected entities from fresh worker curves. Returns number of lost projections. */
export function applyProjections(sk, curves) {
  let lost = 0;
  const byKey = new Map();
  for (const c of curves) {
    if (!byKey.has(c.key)) byKey.set(c.key, []);
    byKey.get(c.key).push(c);
  }
  for (const pj of sk.proj) {
    const list = byKey.get(pj.id) || [];
    if (!list.length || list.some((c) => c.type === 'lost')) { lost++; pj.lost = true; continue; }
    pj.lost = false;
    // try in-place update when the shape of the result matches
    const ents = pj.ents.map((id) => sk.ents[id]);
    const same = ents.length === list.length && ents.every((e, i) => e && compatible(e, list[i]));
    if (same) {
      list.forEach((c, i) => updateEnt(sk, pj.ents[i], c));
    } else {
      // rebuild: remove old projected ents (and their points) then recreate
      for (const id of pj.ents) removeProjected(sk, id);
      pj.ents = createProjected(sk, pj.id, list);
    }
  }
  return lost;
}

function compatible(e, c) {
  if (c.type === 'line') return e.t === 'line';
  if (c.type === 'circle') return e.t === 'circle';
  if (c.type === 'arc') return e.t === 'arc';
  if (c.type === 'polyline') return e.t === 'spline' && e.pts.length === c.pts.length;
  if (c.type === 'point') return e.t === 'point';
  return false;
}
function setP(sk, id, p) { const e = sk.ents[id]; if (e) { e.x = p[0]; e.y = p[1]; } }
function updateEnt(sk, id, c) {
  const e = sk.ents[id];
  if (c.type === 'line') { setP(sk, e.p1, c.a); setP(sk, e.p2, c.b); }
  else if (c.type === 'circle') { setP(sk, e.c, c.c); e.r = c.r; }
  else if (c.type === 'arc') {
    setP(sk, e.c, c.c);
    setP(sk, e.s, [c.c[0] + c.r * Math.cos(c.a0), c.c[1] + c.r * Math.sin(c.a0)]);
    setP(sk, e.e, [c.c[0] + c.r * Math.cos(c.a1), c.c[1] + c.r * Math.sin(c.a1)]);
  } else if (c.type === 'polyline') c.pts.forEach((p, i) => setP(sk, e.pts[i], p));
  else if (c.type === 'point') setP(sk, id, c.p);
}
function removeProjected(sk, id) {
  const e = sk.ents[id];
  if (!e) return;
  const pts = e.t === 'line' ? [e.p1, e.p2] : e.t === 'circle' ? [e.c] : e.t === 'arc' ? [e.c, e.s, e.e] : e.t === 'spline' ? e.pts : [];
  delete sk.ents[id];
  for (const p of pts) if (sk.ents[p]?.ref) delete sk.ents[p];
  sk.cons = sk.cons.filter((c) => ![c.a, c.b, c.l].includes(id) && !pts.some((p) => [c.a, c.b].includes(p)));
}

export function newProjectionId(sk) { return nid(sk, 'j'); }
