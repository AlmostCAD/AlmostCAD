// Declarative sketch building for the automation API (Claude / MCP): geometry, constraints and dimensions given as
// data are turned into the same entities the interactive sketch tools create (shared points = coincident, rectangles
// with horizontal / vertical edges, slots with tangent arcs, polygons on a construction circle...). Pure: no DOM, no app.
//
//   applySketchSpec(sk, spec, env) -> {names: {name: entityId}, created: [ids], dims: [dimIds], warnings: []}
//     sk    sketch data (newSketchData() or an existing sketch's sk, mutated in place)
//     spec  {geometry: [...], constraints: [...], dimensions: [...], delete: [refs]}
//     env   {len(expr) -> inches, ang(expr) -> degrees, newParam(expr, kind) -> param name, names: {} (earlier names),
//            world([x, y, z]) -> [u, v] (optional: the sketch plane's projection of a model point)}
//
// Values: numbers are inches (degrees for angles) or expression strings ("6 in", "W/2", "45 deg").
// Points in geometry are [u, v] pairs (sketch coordinates), {"world": [x, y, z]} (a model point, projected onto the
// sketch plane) or point references; a reference shares that point.
// References: "origin", a name given with "id" ("plate.left", "hole.center", "slot.arc1"...) or a raw entity id ("l3").
import { ORIGIN_ID, addPoint, addLine, addCircle, addArc, addSpline, addCons, arcRadius, deleteEntities, addEllipse, addEllipticalArc, addConic, addControlSpline } from '../sketch/model.js';
import { applyConstraint } from '../sketch/ops.js';
import { RHO_MIN, RHO_MAX } from '../sketch/curves.js';
import { makeText, explodeText } from '../sketch/textmake.js';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

/** Sub-names each geometry type publishes (documented for the MCP tool). */
export const SKETCH_NAMES = {
  point: '<id> (the point)',
  line: '<id> (the line), <id>.start, <id>.end',
  rectangle: '<id>.bottom, <id>.right, <id>.top, <id>.left (lines), <id>.p1..p4 (corners, counter-clockwise from the start corner), <id>.center (center rectangles)',
  circle: '<id> (the circle), <id>.center',
  arc: '<id> (the arc), <id>.center, <id>.start, <id>.end',
  polyline: '<id>.l0, <id>.l1, ... (lines), <id>.p0, <id>.p1, ... (points)',
  polygon: '<id>.l0.. (sides), <id>.p0.. (vertices), <id>.center, <id>.circle (construction circle)',
  slot: '<id>.side1, <id>.side2 (lines), <id>.arc1, <id>.arc2, <id>.center1, <id>.center2',
  spline: '<id> (the spline), <id>.p0, <id>.p1, ...',
  // (0.113.0)
  ellipse: '<id> (the ellipse), <id>.center, <id>.major, <id>.minor (axis ends), <id>.major_axis, <id>.minor_axis (construction lines)',
  elliptical_arc: '<id> (the arc), <id>.center, <id>.major, <id>.minor, <id>.start, <id>.end, <id>.major_axis, <id>.minor_axis',
  conic: '<id> (the curve), <id>.start, <id>.end, <id>.shoulder',
  control_spline: '<id> (the spline), <id>.p0, <id>.p1, ... (control points)',
  text: '<id> (the text), <id>.p1..p4 (its frame\'s corners, counter-clockwise from the bottom left), <id>.bottom/.right/.top/.left (its frame\'s construction lines)',
};

export class SketchSpecError extends Error {}

export function applySketchSpec(sk, spec, env) {
  const names = { ...(env.names || {}) };
  const created = [];
  const dims = [];
  const warnings = [];
  const fail = (msg) => { throw new SketchSpecError(msg); };
  // (0.118.1 B9) a list given as something else ("dimensions": true beside the geometry, meant for auto_constrain) is
  // refused in words, not left to a JS error
  for (const k of ['geometry', 'constraints', 'dimensions']) {
    const v = spec[k];
    if (v === undefined || v === null || Array.isArray(v)) continue;
    if (k === 'dimensions') fail(`dimensions: a list of dimensions [{a, b, value}], not ${String(JSON.stringify(v)).slice(0, 60)}. To have AutoConstrain add the dimensions, give "auto_constrain": {"dimensions": true}`);
    fail(`${k}: a list [{...}, ...], not ${String(JSON.stringify(v)).slice(0, 60)}`);
  }
  const num = (v, what) => {
    const x = typeof v === 'number' ? v : env.len(String(v));
    if (!Number.isFinite(x)) fail(`${what}: "${v}" is not a length`);
    return x;
  };
  const angle = (v, what) => {
    const x = typeof v === 'number' ? v : env.ang(String(v));
    if (!Number.isFinite(x)) fail(`${what}: "${v}" is not an angle`);
    return x;
  };
  const ent = (id) => sk.ents[id];
  const lookup = (ref) => {
    if (ref === 'origin' || ref === ORIGIN_ID) return ORIGIN_ID;
    if (typeof ref !== 'string') return null;
    if (names[ref] !== undefined) return names[ref];
    if (sk.ents[ref]) return ref;
    return null;
  };
  /** Entity id of a reference (any type). */
  const refId = (ref, what) => {
    const id = lookup(ref);
    if (!id) fail(`${what}: unknown reference "${typeof ref === 'string' ? ref : JSON.stringify(ref)}"`);
    return id;
  };
  const isWorld = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && v.world !== undefined;
  /** [u, v] of a model point {"world": [x, y, z]}. */
  const worldUV = (v, what) => {
    const p = v.world;
    if (!Array.isArray(p) || p.length !== 3) fail(`${what}: "world" is [x, y, z]`);
    if (!env.world) fail(`${what}: model points need the sketch plane`);
    return env.world(p.map((c) => num(c, what)));
  };
  /** Point id for a [u, v] pair or a model point (new point), or a point reference (shared). */
  const pointOf = (v, what) => {
    if (Array.isArray(v) || isWorld(v)) {
      const [u, w] = coords(v, what);
      const id = addPoint(sk, u, w);
      created.push(id);
      return id;
    }
    const id = refId(v, what);
    if (ent(id)?.t !== 'point') fail(`${what}: "${v}" is not a point`);
    return id;
  };
  const xy = (id) => [ent(id).x, ent(id).y];
  /** [u, v] of a pair, a model point or a point reference (no new point). */
  // (0.86.0) a coordinate written with a parameter ("L - EDGE") is worked out once, where the point is put: it does
  // not follow the parameter later (only dimensions do). Said once a sketch, so the AI adds a dimension if it must.
  let toldOnce = false;
  const coords = (v, what) => {
    if (Array.isArray(v)) {
      if (v.length !== 2) fail(`${what}: points are [u, v] (or {"world": [x, y, z]})`);
      const out = [num(v[0], what), num(v[1], what)];
      const named = v.filter((c) => typeof c === 'string' && /[A-Za-z_][A-Za-z0-9_]*/.test(String(c).replace(/\b(in|inch|inches|ft|feet|mm|cm|m|deg)\b|["']/gi, '')));
      if (named.length && !toldOnce) {
        toldOnce = true;
        warnings.push(`${what}: ${named.map((c) => `"${c}"`).join(' and ')} was worked out once (to ${out.map((x) => round(x)).join(', ')}); the point stays there when a parameter changes. To make it follow, dimension it (from the origin or a line) with the parameter.`);
      }
      return out;
    }
    if (isWorld(v)) return worldUV(v, what);
    const id = refId(v, what);
    if (ent(id)?.t !== 'point') fail(`${what}: "${v}" is not a point`);
    return xy(id);
  };
  const name = (n, id) => {
    if (!n) return;
    if (names[n] !== undefined) warnings.push(`name "${n}" was used before; it now means the new entity`);
    names[n] = id;
  };
  const track = (id) => { created.push(id); return id; };
  const dimension = (d, expr, kind) => {
    const param = env.newParam(String(expr), kind);
    const id = `d${(sk.seq = (sk.seq || 0) + 1)}`;
    sk.dims.push({ id, ...d, param });
    dims.push(id);
    return id;
  };
  const lenExpr = (v) => (typeof v === 'number' ? `${round(v)} in` : String(v));
  const angExpr = (v) => (typeof v === 'number' ? `${round(v)} deg` : String(v));

  // ------------------------------------------------------------------ deletions (edit_sketch)
  if (Array.isArray(spec.delete) && spec.delete.length) {
    // (0.86.0) a shape's own id ("s" for a slot made as "s") deletes all of it: s.side1, s.arc1 ... and its points
    const refs = spec.delete.flatMap((r) => (typeof r === 'string' && !(r in names) && Object.keys(names).some((n) => n.startsWith(`${r}.`)) ? Object.keys(names).filter((n) => n.startsWith(`${r}.`)) : [r]));
    const ids = [...new Set(refs.map((r) => refId(r, 'delete')))];
    const r = deleteEntities(sk, ids.filter((id) => id !== ORIGIN_ID));
    for (const [n, id] of Object.entries(names)) if (!sk.ents[id]) delete names[n];
    if (r?.removedParams?.length) warnings.push(`removed ${r.removedParams.length} dimension(s) with the deleted geometry`);
    created.push(...[]);
    spec._removedParams = r?.removedParams || [];
  }

  // ------------------------------------------------------------------ geometry
  for (const [gi, g] of (spec.geometry || []).entries()) {
    const what = `geometry[${gi}] (${g?.type})`;
    if (!g || typeof g !== 'object') fail(`${what}: expected an object`);
    const cons = !!g.construction;
    const dimOn = g.dimension !== false; // driving dimensions from the given sizes (on by default)
    switch (g.type) {
      case 'point': {
        const p = pointOf(g.at ?? g.position ?? [0, 0], what);
        if (g.fixed) ent(p).fixed = true;
        name(g.id, p);
        break;
      }
      case 'line': {
        // (0.113.0) a midpoint line: "midpoint" and one end ("to"); the other end mirrors it, the midpoint is constrained
        let mid = null, a0 = null;
        if (g.midpoint !== undefined) {
          mid = pointOf(g.midpoint, what);
          const q = coords(g.to ?? g.end, what), m = xy(mid);
          a0 = track(addPoint(sk, 2 * m[0] - q[0], 2 * m[1] - q[1]));
        }
        const a = a0 ?? pointOf(g.from ?? g.start, what), b = pointOf(g.to ?? g.end, what);
        if (a === b || Math.hypot(xy(a)[0] - xy(b)[0], xy(a)[1] - xy(b)[1]) < 1e-9) fail(`${what}: the line starts and ends at the same point`);
        const l = track(addLine(sk, a, b, cons));
        name(g.id, l); name(g.id && `${g.id}.start`, a); name(g.id && `${g.id}.end`, b);
        if (mid) { addCons(sk, { t: 'midpoint', a: mid, b: l }); name(g.id && `${g.id}.mid`, mid); }
        const [p1, p2] = [xy(a), xy(b)];
        if (g.horizontal || (g.horizontal !== false && !cons && Math.abs(p1[1] - p2[1]) < 1e-9 && g.auto_constrain !== false)) addCons(sk, { t: 'horizontal', a: l });
        else if (g.vertical || (g.vertical !== false && !cons && Math.abs(p1[0] - p2[0]) < 1e-9 && g.auto_constrain !== false)) addCons(sk, { t: 'vertical', a: l });
        if (g.length !== undefined) dimension({ t: 'distance', a: l, pos: labelPos(p1, p2, 0.35) }, lenExpr(g.length), 'length');
        break;
      }
      case 'rectangle': {
        let c0, c1, center = null;
        if (g.center !== undefined) {
          if (g.size === undefined) fail(`${what}: a center rectangle needs "size": [width, height]`);
          const cid = pointOf(g.center, what);
          center = cid;
          const [cx, cy] = xy(cid);
          const w = num(g.size[0], what), hgt = num(g.size[1], what);
          c0 = [cx - w / 2, cy - hgt / 2]; c1 = [cx + w / 2, cy + hgt / 2];
        } else if (g.corner !== undefined && g.size !== undefined) {
          const p = coords(g.corner, what);
          c0 = p; c1 = [p[0] + num(g.size[0], what), p[1] + num(g.size[1], what)];
        } else if (g.from !== undefined && g.to !== undefined) {
          c0 = coords(g.from, what); c1 = coords(g.to, what);
        } else fail(`${what}: give "corner" + "size", "from" + "to", or "center" + "size"`);
        const xs = [Math.min(c0[0], c1[0]), Math.max(c0[0], c1[0])], ys = [Math.min(c0[1], c1[1]), Math.max(c0[1], c1[1])];
        if (xs[1] - xs[0] < 1e-9 || ys[1] - ys[0] < 1e-9) fail(`${what}: the rectangle has no area`);
        const corners = [[xs[0], ys[0]], [xs[1], ys[0]], [xs[1], ys[1]], [xs[0], ys[1]]];
        // a corner given as a point reference is shared (e.g. "corner": "origin")
        const sharedCorner = g.center === undefined && g.corner !== undefined && typeof g.corner === 'string' ? refId(g.corner, what) : null;
        const ids = corners.map((p, i) => {
          if (i === 0 && sharedCorner) return sharedCorner;
          return track(addPoint(sk, p[0], p[1]));
        });
        const L = [0, 1, 2, 3].map((i) => track(addLine(sk, ids[i], ids[(i + 1) % 4], cons)));
        addCons(sk, { t: 'horizontal', a: L[0] }); addCons(sk, { t: 'horizontal', a: L[2] });
        addCons(sk, { t: 'vertical', a: L[1] }); addCons(sk, { t: 'vertical', a: L[3] });
        if (center) {
          const d1 = track(addLine(sk, ids[0], ids[2], true)), d2 = track(addLine(sk, ids[1], ids[3], true));
          addCons(sk, { t: 'midpoint', a: center, b: d1 }); addCons(sk, { t: 'midpoint', a: center, b: d2 });
          name(g.id && `${g.id}.center`, center);
        }
        if (g.id) {
          ['bottom', 'right', 'top', 'left'].forEach((s, i) => name(`${g.id}.${s}`, L[i]));
          ids.forEach((p, i) => name(`${g.id}.p${i + 1}`, p));
        }
        if (dimOn) {
          const w = g.size ? g.size[0] : xs[1] - xs[0], hgt = g.size ? g.size[1] : ys[1] - ys[0];
          dimension({ t: 'distance', a: L[0], pos: [(xs[0] + xs[1]) / 2, ys[0] - 0.6] }, lenExpr(w), 'length');
          dimension({ t: 'distance', a: L[3], pos: [xs[0] - 0.6, (ys[0] + ys[1]) / 2] }, lenExpr(hgt), 'length');
        }
        break;
      }
      case 'circle': {
        const c = pointOf(g.center ?? [0, 0], what);
        const r = g.radius !== undefined ? num(g.radius, what) : g.diameter !== undefined ? num(g.diameter, what) / 2 : fail(`${what}: give "radius" or "diameter"`);
        if (!(r > 0)) fail(`${what}: the radius must be greater than zero`);
        const ci = track(addCircle(sk, c, r, cons));
        name(g.id, ci); name(g.id && `${g.id}.center`, c);
        if (dimOn) {
          const [cx, cy] = xy(c);
          if (g.radius !== undefined) dimension({ t: 'radius', a: ci, pos: [cx + r * 0.7 + 0.4, cy + r * 0.7 + 0.4] }, lenExpr(g.radius), 'length');
          else dimension({ t: 'diameter', a: ci, pos: [cx + r * 0.7 + 0.4, cy + r * 0.7 + 0.4] }, lenExpr(g.diameter), 'length');
        }
        break;
      }
      case 'arc': {
        const c = pointOf(g.center ?? [0, 0], what);
        const [cx, cy] = xy(c);
        let s, e;
        if (g.start !== undefined && g.end !== undefined) {
          s = pointOf(g.start, what);
          if (Array.isArray(g.end) || isWorld(g.end)) {
            // the end lies on the circle through the start (the solver would otherwise fight the radius)
            const [sx, sy] = xy(s);
            const r = Math.hypot(sx - cx, sy - cy);
            const [gx, gy] = coords(g.end, what);
            const ex = gx - cx, ey = gy - cy;
            const L = Math.hypot(ex, ey) || 1;
            // (0.86.0) an end that is not on that circle is a mistake somewhere: refused, not quietly moved onto it
            if (Math.abs(L - r) > Math.max(1e-3, r * 1e-4)) fail(`${what}: the end is ${round(Math.abs(L - r))} in off the circle through the start (radius ${round(r)} about [${round(cx)}, ${round(cy)}]): give an end on that circle, or "radius" + "start_angle" + "end_angle"`);
            e = track(addPoint(sk, cx + (ex / L) * r, cy + (ey / L) * r));
          } else e = pointOf(g.end, what);
        } else if (g.radius !== undefined && g.start_angle !== undefined && g.end_angle !== undefined) {
          const r = num(g.radius, what), a0 = angle(g.start_angle, what) * DEG, a1 = angle(g.end_angle, what) * DEG;
          s = track(addPoint(sk, cx + r * Math.cos(a0), cy + r * Math.sin(a0)));
          e = track(addPoint(sk, cx + r * Math.cos(a1), cy + r * Math.sin(a1)));
        } else fail(`${what}: give "start" + "end" points (counter-clockwise), or "radius" + "start_angle" + "end_angle"`);
        // an arc runs counter-clockwise from its start to its end; "clockwise": true the other way round (0.86.0)
        const cw = g.clockwise === true || String(g.direction || '').toLowerCase() === 'clockwise' || String(g.direction || '').toLowerCase() === 'cw';
        const a = track(cw ? addArc(sk, c, e, s, cons) : addArc(sk, c, s, e, cons));
        name(g.id, a); name(g.id && `${g.id}.center`, c); name(g.id && `${g.id}.start`, s); name(g.id && `${g.id}.end`, e);
        if (g.start !== undefined && g.clockwise === undefined && g.direction === undefined) {
          const [sx, sy] = xy(s), [ex2, ey2] = xy(e);
          let sweep = Math.atan2(ey2 - cy, ex2 - cx) - Math.atan2(sy - cy, sx - cx);
          while (sweep <= 0) sweep += 2 * Math.PI;
          if (sweep > Math.PI + 1e-6) warnings.push(`${what}: the arc runs counter-clockwise from start to end, ${round(sweep / DEG)} degrees round; give "clockwise": true for the ${round(360 - sweep / DEG)} degree one`);
        }
        if (dimOn && g.radius !== undefined) {
          const r = arcRadius(sk, ent(a));
          dimension({ t: 'radius', a, pos: [cx + r + 0.4, cy + 0.4] }, lenExpr(g.radius), 'length');
        }
        break;
      }
      case 'polyline': {
        const pts = g.points || [];
        if (pts.length < 2) fail(`${what}: needs at least two points`);
        const ids = pts.map((p) => pointOf(p, what));
        const closed = !!g.closed;
        if (closed && ids[0] === ids[ids.length - 1]) ids.pop();
        const n = closed ? ids.length : ids.length - 1;
        for (let i = 0; i < n; i++) {
          const a = ids[i], b = ids[(i + 1) % ids.length];
          const l = track(addLine(sk, a, b, cons));
          name(g.id && `${g.id}.l${i}`, l);
          const [p1, p2] = [xy(a), xy(b)];
          if (!cons && g.auto_constrain !== false) {
            if (Math.abs(p1[1] - p2[1]) < 1e-9) addCons(sk, { t: 'horizontal', a: l });
            else if (Math.abs(p1[0] - p2[0]) < 1e-9) addCons(sk, { t: 'vertical', a: l });
          }
        }
        ids.forEach((p, i) => name(g.id && `${g.id}.p${i}`, p));
        break;
      }
      case 'polygon': {
        const sides = Math.round(Number(g.sides ?? 6));
        if (!(sides >= 3 && sides <= 64)) fail(`${what}: "sides" must be 3..64`);
        const c = pointOf(g.center ?? [0, 0], what);
        const [cx, cy] = xy(c);
        let R;
        if (g.radius !== undefined) R = num(g.radius, what);
        else if (g.across_flats !== undefined) R = num(g.across_flats, what) / 2 / Math.cos(Math.PI / sides);
        else if (g.diameter !== undefined) R = num(g.diameter, what) / 2;
        else fail(`${what}: give "radius" (center to corner), "diameter" (corner to corner) or "across_flats"`);
        const rot = (g.rotation !== undefined ? angle(g.rotation, what) : 90) * DEG;
        const ids = Array.from({ length: sides }, (_, i) => track(addPoint(sk, cx + R * Math.cos(rot + (i * TAU) / sides), cy + R * Math.sin(rot + (i * TAU) / sides))));
        const lines = ids.map((id, i) => track(addLine(sk, id, ids[(i + 1) % sides], cons)));
        for (let i = 1; i < lines.length; i++) addCons(sk, { t: 'equal', a: lines[0], b: lines[i] });
        const circ = track(addCircle(sk, c, R, true));
        ids.forEach((id) => addCons(sk, { t: 'coincident', a: id, b: circ }));
        if (g.id) {
          lines.forEach((l, i) => name(`${g.id}.l${i}`, l));
          ids.forEach((p, i) => name(`${g.id}.p${i}`, p));
          name(`${g.id}.center`, c); name(`${g.id}.circle`, circ);
        }
        if (dimOn) {
          const expr = g.radius !== undefined ? `(${lenExpr(g.radius)}) * 2` : g.diameter !== undefined ? lenExpr(g.diameter) : `${round(2 * R)} in`;
          dimension({ t: 'diameter', a: circ, pos: [cx + R + 0.5, cy + R * 0.5] }, expr, 'length');
        }
        break;
      }
      case 'slot': {
        const ca = pointOf(g.from ?? g.center1, what), cb = pointOf(g.to ?? g.center2, what);
        const width = g.width !== undefined ? num(g.width, what) : fail(`${what}: needs "width"`);
        const a = xy(ca), b = xy(cb);
        const d = [b[0] - a[0], b[1] - a[1]];
        const L = Math.hypot(d[0], d[1]);
        if (L < 1e-9) fail(`${what}: the two centers coincide`);
        const u = [d[0] / L, d[1] / L], nrm = [-u[1], u[0]], r = width / 2;
        const P = (p) => track(addPoint(sk, p[0], p[1]));
        const a1 = P([a[0] + nrm[0] * r, a[1] + nrm[1] * r]), b1 = P([b[0] + nrm[0] * r, b[1] + nrm[1] * r]);
        const a2 = P([a[0] - nrm[0] * r, a[1] - nrm[1] * r]), b2 = P([b[0] - nrm[0] * r, b[1] - nrm[1] * r]);
        const l1 = track(addLine(sk, a1, b1, cons)), l2 = track(addLine(sk, b2, a2, cons));
        const arcB = track(addArc(sk, cb, b2, b1, cons)), arcA = track(addArc(sk, ca, a1, a2, cons));
        const axis = track(addLine(sk, ca, cb, true));
        for (const [x, y] of [[l1, arcB], [arcB, l2], [l2, arcA], [arcA, l1]]) addCons(sk, { t: 'tangent', a: x, b: y });
        addCons(sk, { t: 'equal', a: arcA, b: arcB });
        if (Math.abs(u[1]) < 1e-9) addCons(sk, { t: 'horizontal', a: axis });
        else if (Math.abs(u[0]) < 1e-9) addCons(sk, { t: 'vertical', a: axis });
        if (g.id) {
          name(`${g.id}.side1`, l1); name(`${g.id}.side2`, l2); name(`${g.id}.arc1`, arcA); name(`${g.id}.arc2`, arcB);
          name(`${g.id}.center1`, ca); name(`${g.id}.center2`, cb); name(`${g.id}.axis`, axis);
        }
        if (dimOn) {
          dimension({ t: 'diameter', a: arcA, pos: [a[0] - u[0] * (r + 0.5), a[1] - u[1] * (r + 0.5)] }, lenExpr(g.width), 'length');
          dimension({ t: 'distance', a: ca, b: cb, pos: [(a[0] + b[0]) / 2 + nrm[0] * (r + 0.6), (a[1] + b[1]) / 2 + nrm[1] * (r + 0.6)] }, `${round(L)} in`, 'length');
        }
        break;
      }
      case 'spline': {
        const pts = g.points || [];
        if (pts.length < 2) fail(`${what}: needs at least two points`);
        const ids = pts.map((p) => pointOf(p, what));
        const s = track(addSpline(sk, ids, cons));
        name(g.id, s);
        ids.forEach((p, i) => name(g.id && `${g.id}.p${i}`, p));
        break;
      }
      // (0.113.0) the new curves and text
      case 'ellipse': case 'elliptical_arc': {
        const c = pointOf(g.center ?? [0, 0], what);
        const [cx, cy] = xy(c);
        let a, b, ang;
        if (g.major_axis_end !== undefined) {
          const q = coords(g.major_axis_end, what);
          a = Math.hypot(q[0] - cx, q[1] - cy); ang = Math.atan2(q[1] - cy, q[0] - cx);
        } else {
          if (g.major_radius === undefined) fail(`${what}: give "major_radius" (or "major_axis_end") and "minor_radius"`);
          a = num(g.major_radius, what); ang = (g.angle !== undefined ? angle(g.angle, what) : 0) * DEG;
        }
        if (g.minor_radius === undefined) fail(`${what}: give "minor_radius"`);
        b = num(g.minor_radius, what);
        if (!(a > 0) || !(b > 0)) fail(`${what}: the radii must be greater than zero`);
        if (b >= a) fail(`${what}: the minor radius (${round(b)}) must be smaller than the major radius (${round(a)}); turn it with "angle" instead`);
        const u = [Math.cos(ang), Math.sin(ang)], v = [-u[1], u[0]];
        const m = track(addPoint(sk, cx + u[0] * a, cy + u[1] * a)), n = track(addPoint(sk, cx + v[0] * b, cy + v[1] * b));
        const axes = [track(addLine(sk, c, m, true)), track(addLine(sk, c, n, true))];
        let id;
        if (g.type === 'ellipse') id = track(addEllipse(sk, c, m, n, cons));
        else {
          if (g.start_angle === undefined || g.end_angle === undefined) fail(`${what}: give "start_angle" and "end_angle" (degrees round the ellipse from its major axis, counter-clockwise)`);
          const t0 = angle(g.start_angle, what) * DEG, t1 = angle(g.end_angle, what) * DEG;
          const P = (t) => [cx + u[0] * a * Math.cos(t) + v[0] * b * Math.sin(t), cy + u[1] * a * Math.cos(t) + v[1] * b * Math.sin(t)];
          const s0 = P(t0), s1 = P(t1);
          if (Math.hypot(s0[0] - s1[0], s0[1] - s1[1]) < 1e-9) fail(`${what}: the arc starts and ends at the same place`);
          id = track(addEllipticalArc(sk, c, m, n, track(addPoint(sk, ...s0)), track(addPoint(sk, ...s1)), cons));
          name(g.id && `${g.id}.start`, sk.ents[id].s); name(g.id && `${g.id}.end`, sk.ents[id].e);
        }
        sk.ents[id].axes = axes;
        name(g.id, id); name(g.id && `${g.id}.center`, c); name(g.id && `${g.id}.major`, m); name(g.id && `${g.id}.minor`, n);
        name(g.id && `${g.id}.major_axis`, axes[0]); name(g.id && `${g.id}.minor_axis`, axes[1]);
        if (dimOn && g.major_radius !== undefined) {
          dimension({ t: 'majorRadius', a: id, pos: [cx + u[0] * (a + 0.5), cy + u[1] * (a + 0.5)] }, lenExpr(g.major_radius), 'length');
          dimension({ t: 'minorRadius', a: id, pos: [cx + v[0] * (b + 0.5), cy + v[1] * (b + 0.5)] }, lenExpr(g.minor_radius), 'length');
        }
        break;
      }
      case 'conic': {
        const p1 = pointOf(g.start ?? g.from, what), p2 = pointOf(g.end ?? g.to, what);
        if (g.shoulder === undefined) fail(`${what}: give "shoulder" (the point the curve's end tangents meet at)`);
        const q = coords(g.shoulder, what);
        const rho = g.rho === undefined ? 0.5 : Number(g.rho);
        if (!(rho >= RHO_MIN && rho <= RHO_MAX)) fail(`${what}: "rho" is ${RHO_MIN} to ${RHO_MAX} (0.5 a parabola, less flatter, more fuller)`);
        const [a1, a2] = [xy(p1), xy(p2)];
        if (Math.abs((a2[0] - a1[0]) * (q[1] - a1[1]) - (a2[1] - a1[1]) * (q[0] - a1[0])) < 1e-12) fail(`${what}: the shoulder is on the line between the ends: put it off that line`);
        const apex = track(addPoint(sk, q[0], q[1]));
        const id = track(addConic(sk, p1, p2, apex, rho, cons));
        name(g.id, id); name(g.id && `${g.id}.start`, p1); name(g.id && `${g.id}.end`, p2); name(g.id && `${g.id}.shoulder`, apex);
        break;
      }
      case 'control_spline': {
        const pts = g.points || [];
        if (pts.length < (g.closed ? 3 : 2)) fail(`${what}: needs at least ${g.closed ? 3 : 2} control points`);
        const ids = pts.map((p) => pointOf(p, what));
        const id = track(addControlSpline(sk, ids, !!g.closed, cons));
        name(g.id, id);
        ids.forEach((p, i) => name(g.id && `${g.id}.p${i}`, p));
        break;
      }
      case 'text': {
        if (!env.font) fail(`${what}: text needs its font (this call cannot read fonts)`);
        const font = env.font(g.font, !!g.bold, !!g.italic);
        if (!font) fail(`${what}: the font "${g.font}" could not be read`);
        const at = coords(g.at ?? g.corner ?? [0, 0], what);
        const multi = g.corner2 !== undefined;
        const hExpr = g.height === undefined ? '0.25 in' : lenExpr(g.height);
        const height = num(g.height ?? 0.25, what);
        let id;
        try {
          id = makeText(sk, {
            mode: multi ? 'multi' : 'single', text: g.text, family: g.font || undefined, bold: !!g.bold, italic: !!g.italic, height,
            angle: g.angle !== undefined ? angle(g.angle, what) : 0, spacing: g.spacing ?? 0, align: g.align, valign: g.valign, fit: g.fit,
            at, corner2: multi ? coords(g.corner2, what) : null,
          }, font, { hp: env.newParam(hExpr, 'length') });
        } catch (e) { fail(`${what}: ${e.message}`); }
        const e = sk.ents[id];
        // (0.118.0) a single line with align / valign: `at` is that spot of its frame (center + middle: its middle),
        // not the bottom-left corner (the frame's four corners moved together; the frame keeps its size)
        if (!multi && (g.align !== undefined || g.valign !== undefined)) {
          const ax = { left: 0, center: 0.5, right: 1 }[g.align ?? 'left'], ay = { bottom: 0, middle: 0.5, top: 1 }[g.valign ?? 'bottom'];
          if (ax === undefined) fail(`${what}: align is left, center or right`);
          if (ay === undefined) fail(`${what}: valign is top, middle or bottom`);
          const P = (k) => sk.ents[e[k]];
          const o = P('p0'), a = P('p1'), b = P('p3');
          const dx = -(ax * (a.x - o.x) + ay * (b.x - o.x)), dy = -(ax * (a.y - o.y) + ay * (b.y - o.y));
          for (const k of ['p0', 'p1', 'p2', 'p3']) { const q = P(k); q.x += dx; q.y += dy; }
        }
        track(id); e.frame.forEach(track); ['p0', 'p1', 'p2', 'p3'].forEach((k) => track(e[k]));
        name(g.id, id);
        ['p0', 'p1', 'p2', 'p3'].forEach((k, i) => name(g.id && `${g.id}.p${i + 1}`, e[k]));
        ['bottom', 'right', 'top', 'left'].forEach((k, i) => name(g.id && `${g.id}.${k}`, e.frame[i]));
        break;
      }
      default:
        fail(`${what}: unknown geometry type (use point, line, rectangle, circle, arc, polyline, polygon, slot, spline, ellipse, elliptical_arc, conic, control_spline, text)`);
    }
  }

  // ------------------------------------------------------------------ constraints
  const CONS = new Set(['coincident', 'horizontal', 'vertical', 'parallel', 'perpendicular', 'tangent', 'equal', 'concentric', 'midpoint', 'collinear', 'symmetric', 'fix']);
  for (const [ci, c] of (spec.constraints || []).entries()) {
    const what = `constraints[${ci}] (${c?.type})`;
    if (!c || !CONS.has(c.type)) fail(`${what}: type must be one of ${[...CONS].join(', ')}`);
    if (c.type === 'fix') {
      const id = refId(c.a ?? c.target, what);
      if (ent(id).t !== 'point') fail(`${what}: only points can be fixed`);
      ent(id).fixed = true;
      continue;
    }
    const a = refId(c.a, what);
    const b = c.b !== undefined ? refId(c.b, what) : undefined;
    const T = (id) => ent(id)?.t;
    // (0.113.0) ellipses, elliptical arcs, conics, control point splines and text: the interactive rules (ops.js)
    if ([a, b].some((x) => ['ellipse', 'earc', 'conic', 'cspline', 'text'].includes(T(x)))) {
      const r = applyConstraint(sk, c.type, [a, b].filter((x) => x !== undefined));
      if (!r.ok) fail(`${what}: ${r.msg}`);
      continue;
    }
    switch (c.type) {
      case 'horizontal': case 'vertical':
        if (b === undefined && T(a) !== 'line') fail(`${what}: give a line, or two points`);
        if (b !== undefined && (T(a) !== 'point' || T(b) !== 'point')) fail(`${what}: two points or one line`);
        addCons(sk, b === undefined ? { t: c.type, a } : { t: c.type, a, b });
        break;
      case 'coincident':
        if (b === undefined) fail(`${what}: needs "a" and "b"`);
        if (T(a) !== 'point' && T(b) !== 'point') fail(`${what}: at least one side must be a point`);
        addCons(sk, { t: 'coincident', a, b });
        break;
      case 'midpoint':
        if (b === undefined || T(a) !== 'point' || T(b) !== 'line') fail(`${what}: "a" a point, "b" a line`);
        addCons(sk, { t: 'midpoint', a, b });
        break;
      case 'symmetric': {
        const l = refId(c.line ?? c.about, what);
        if (b === undefined || T(a) !== 'point' || T(b) !== 'point' || T(l) !== 'line') fail(`${what}: points "a" and "b" symmetric about "line"`);
        addCons(sk, { t: 'symmetric', a, b, l });
        break;
      }
      case 'concentric':
        if (b === undefined || !['circle', 'arc'].includes(T(a)) || !['circle', 'arc'].includes(T(b))) fail(`${what}: two circles or arcs`);
        addCons(sk, { t: 'concentric', a, b });
        break;
      default:
        if (b === undefined) fail(`${what}: needs "a" and "b"`);
        if (['parallel', 'perpendicular', 'collinear'].includes(c.type) && (T(a) !== 'line' || T(b) !== 'line')) fail(`${what}: two lines`);
        addCons(sk, { t: c.type, a, b });
    }
  }

  // ------------------------------------------------------------------ dimensions
  for (const [di, d] of (spec.dimensions || []).entries()) {
    const what = `dimensions[${di}]`;
    if (!d || d.value === undefined) fail(`${what}: needs "value"`);
    const a = refId(d.a, what);
    const b = d.b !== undefined ? refId(d.b, what) : undefined;
    const T = (id) => ent(id)?.t;
    const center = (id) => (T(id) === 'circle' || T(id) === 'arc' ? ent(id).c : id);
    let type = d.type || 'auto';
    // (0.86.0) two lines a little out of parallel: the gap or the angle between them? The value's unit says; a bare
    // number is refused (it used to become an angle, so "1" between two plate edges made a 1 degree dimension)
    if (type === 'auto' && b !== undefined && T(a) === 'line' && T(b) === 'line' && !parallel(sk, a, b) && sinBetween(sk, a, b) < Math.sin(10 * DEG)) {
      const v = String(d.value ?? '');
      if (/deg|°|rad/i.test(v)) type = 'angle';
      else if (/\d\s*(in|inch|inches|ft|feet|mm|cm|m)\b|["']/i.test(v)) type = 'distance';
      else fail(`${what}: ${typeof d.a === 'string' ? d.a : JSON.stringify(d.a)} and ${typeof d.b === 'string' ? d.b : JSON.stringify(d.b)} are ${round(Math.asin(Math.min(1, sinBetween(sk, a, b))) / DEG)} degrees from parallel: say "type": "distance" for the gap between them or "angle" for the angle (or give the value with its unit, "1 in" or "1 deg")`);
    }
    const P = (id) => xy(id);
    const mid = (id) => {
      const e = ent(id);
      if (e.t === 'point') return P(id);
      if (e.t === 'line') { const p = P(e.p1), q = P(e.p2); return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; }
      if (e.t === 'circle' || e.t === 'arc') return P(e.c);
      return [0, 0];
    };
    // (0.113.0) an ellipse's half axes
    if (T(a) === 'ellipse' || T(a) === 'earc') {
      if (b !== undefined) fail(`${what}: an ellipse takes "major_radius" or "minor_radius" alone (to dimension its center, give "${typeof d.a === 'string' ? d.a : 'it'}.center")`);
      const t = type === 'minor_radius' ? 'minorRadius' : type === 'major_radius' || type === 'auto' ? 'majorRadius' : null;
      if (!t) fail(`${what}: an ellipse's dimensions are type "major_radius" or "minor_radius"`);
      const c = P(ent(a).c);
      dimension({ t, a, pos: [c[0] + 0.8, c[1] + 0.8] }, lenExpr(d.value), 'length');
      continue;
    }
    if (b === undefined) {
      if (type === 'angle' || type === 'horizontal' || type === 'vertical') {
        if (T(a) === 'line' && (type === 'horizontal' || type === 'vertical')) {
          const l = ent(a);
          const p1 = P(l.p1), p2 = P(l.p2);
          const t = type === 'horizontal' ? 'hdistance' : 'vdistance';
          const sign = t === 'hdistance' ? Math.sign(p2[0] - p1[0]) || 1 : Math.sign(p2[1] - p1[1]) || 1;
          dimension({ t, a: l.p1, b: l.p2, sign, pos: labelPos(p1, p2, 0.5) }, lenExpr(d.value), 'length');
          continue;
        }
        fail(`${what}: "${type}" needs "b" (or a line for horizontal / vertical)`);
      }
      if (T(a) === 'line') {
        const l = ent(a);
        dimension({ t: 'distance', a, pos: labelPos(P(l.p1), P(l.p2), 0.5) }, lenExpr(d.value), 'length');
      } else if (T(a) === 'circle' || T(a) === 'arc') {
        const t = type === 'radius' ? 'radius' : type === 'diameter' ? 'diameter' : T(a) === 'circle' ? 'diameter' : 'radius';
        const c = P(ent(a).c);
        dimension({ t, a, pos: [c[0] + 0.8, c[1] + 0.8] }, lenExpr(d.value), 'length');
      } else fail(`${what}: a single "a" must be a line (length), circle or arc`);
      continue;
    }
    if (type === 'angle' || (type === 'auto' && T(a) === 'line' && T(b) === 'line' && !parallel(sk, a, b))) {
      if (T(a) !== 'line' || T(b) !== 'line') fail(`${what}: an angle needs two lines`);
      const u = dir2(sk, a), v = dir2(sk, b);
      const sign = Math.sign(u[0] * v[1] - u[1] * v[0]) || 1;
      const m = mid(a);
      dimension({ t: 'angle', a, b, flip1: false, flip2: false, sign, pos: [m[0] + 0.6, m[1] + 0.6] }, angExpr(d.value), 'angle');
      continue;
    }
    if (T(a) === 'line' && T(b) === 'line') {
      dimension({ t: 'lldistance', a, b, pos: mid(b) }, lenExpr(d.value), 'length');
      continue;
    }
    const pa = center(a), pb = center(b);
    if (T(pa) === 'point' && T(b) === 'line') { dimension({ t: 'pldistance', a: pa, b, pos: mid(pa) }, lenExpr(d.value), 'length'); continue; }
    if (T(a) === 'line' && T(pb) === 'point') { dimension({ t: 'pldistance', a: pb, b: a, pos: mid(pb) }, lenExpr(d.value), 'length'); continue; }
    if (T(pa) !== 'point' || T(pb) !== 'point') fail(`${what}: cannot dimension a ${T(a)} to a ${T(b)}`);
    const p1 = P(pa), p2 = P(pb);
    if (type === 'horizontal' || type === 'vertical') {
      const t = type === 'horizontal' ? 'hdistance' : 'vdistance';
      const sign = t === 'hdistance' ? Math.sign(p2[0] - p1[0]) || 1 : Math.sign(p2[1] - p1[1]) || 1;
      dimension({ t, a: pa, b: pb, sign, pos: labelPos(p1, p2, 0.5) }, lenExpr(d.value), 'length');
    } else {
      dimension({ t: 'distance', a: pa, b: pb, pos: labelPos(p1, p2, 0.5) }, lenExpr(d.value), 'length');
    }
  }
  // ------------------------------------------------------------------ (0.113.0) Explode Text
  for (const [i, r] of [].concat(spec.explode_text || []).entries()) {
    const id = refId(r, `explode_text[${i}]`);
    if (ent(id)?.t !== 'text') fail(`explode_text[${i}]: "${r}" is not a text`);
    const out = explodeText(sk, id);
    created.push(...out.ids);
    spec._removedParams = [...(spec._removedParams || []), ...out.removedParams];
    for (const [n, x] of Object.entries(names)) if (!sk.ents[x]) delete names[n];
    warnings.push(`explode_text: "${r}" is now ${out.ids.length} lines and conic curves`);
  }
  return { names, created, dims, warnings, removedParams: spec._removedParams || [] };
}

function dir2(sk, l) {
  const e = sk.ents[l];
  const a = sk.ents[e.p1], b = sk.ents[e.p2];
  const d = [b.x - a.x, b.y - a.y];
  const L = Math.hypot(d[0], d[1]) || 1;
  return [d[0] / L, d[1] / L];
}
/** The sine of the angle between two lines (0 when parallel). */
function sinBetween(sk, a, b) {
  const u = dir2(sk, a), v = dir2(sk, b);
  return Math.abs(u[0] * v[1] - u[1] * v[0]);
}
function parallel(sk, a, b) {
  const u = dir2(sk, a), v = dir2(sk, b);
  return Math.abs(u[0] * v[1] - u[1] * v[0]) < 1e-6;
}
/** Label position beside a segment (offset to the left of a -> b). */
function labelPos(p1, p2, off) {
  const d = [p2[0] - p1[0], p2[1] - p1[1]];
  const L = Math.hypot(d[0], d[1]) || 1;
  return [(p1[0] + p2[0]) / 2 - (d[1] / L) * off, (p1[1] + p2[1]) / 2 + (d[0] / L) * off];
}
const round = (v) => Math.round(v * 1e6) / 1e6;
