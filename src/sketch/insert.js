// Curves read from a DXF (src/io/dxf.js entitiesToCurves) into a sketch: shared end points joined, and a curve on a layer
// that is not cut (ETCH, TEXT, BEND_*: its `cut` false) as construction geometry - a guide, never a profile.
import { addPoint, addLine, addCircle, addArc } from './model.js';

/** Adds the curves to the sketch; -> { guides: how many came in as construction }. */
export function addCurvesToSketch(sk, curves) {
  const pts = new Map();
  const key = (p) => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)}`;
  const P = (p) => { const k = key(p); if (!pts.has(k)) pts.set(k, addPoint(sk, p[0], p[1])); return pts.get(k); };
  let guides = 0;
  for (const c of curves) {
    // a curve on a layer that is not cut (ETCH, TEXT, BEND_*: entitiesToCurves' `cut`) comes in as construction
    const cons = c.cut === false;
    const n0 = Object.keys(sk.ents).length;
    if (c.type === 'line') { if (Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]) > 1e-7) addLine(sk, P(c.a), P(c.b), cons); }
    else if (c.type === 'circle') addCircle(sk, addPoint(sk, c.c[0], c.c[1]), c.r, cons);
    else if (c.type === 'arc') {
      const s = [c.c[0] + c.r * Math.cos(c.a0), c.c[1] + c.r * Math.sin(c.a0)], e = [c.c[0] + c.r * Math.cos(c.a1), c.c[1] + c.r * Math.sin(c.a1)];
      addArc(sk, addPoint(sk, c.c[0], c.c[1]), P(s), P(e), cons);
    } else if (c.type === 'polyline') {
      for (let i = 0; i + 1 < c.pts.length; i++) addLine(sk, P(c.pts[i]), P(c.pts[i + 1]), cons);
      if (c.closed && c.pts.length > 2) addLine(sk, P(c.pts[c.pts.length - 1]), P(c.pts[0]), cons);
    }
    if (cons && Object.keys(sk.ents).length > n0) guides++;
  }
  return { guides };
}
