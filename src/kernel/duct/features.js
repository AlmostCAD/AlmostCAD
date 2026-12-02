// Duct fitting feature (worker side): builds the fitting in its local frame (geometry.js), adds the display flanges of
// flanged connectors (TDC / TDF / Ductmate / raw flange out / in), places it — on an open end of another duct fitting
// (the run stays connected when upstream fittings change), on a face (taps, which also cut their opening), or at a
// point with a flow direction — and records the openings in world coordinates for the UI and the next fitting.
import { R, V } from '../occ.js';
import { box, tidy, normalAt } from '../sheet/topo.js';
import { buildFitting } from './geometry.js';
import { meshSolid } from './meshsolid.js';

const DEG = Math.PI / 180;

/** Rigid transform p -> M p + t of a shape (M = 3x3 rows). */
function rigid(shape, M, t) {
  const oc = R.getOC();
  const tr = new oc.gp_Trsf();
  tr.SetValues(M[0][0], M[0][1], M[0][2], t[0], M[1][0], M[1][1], M[1][2], t[1], M[2][0], M[2][1], M[2][2], t[2]);
  const b = new oc.BRepBuilderAPI_Transform(shape.wrapped, tr, true, false);
  const out = R.cast(b.Shape());
  b.delete(); tr.delete();
  return out;
}

const rotAbout = (v, k, a) => {
  const c = Math.cos(a), s = Math.sin(a);
  return V.add(V.add(V.mul(v, c), V.mul(V.cross(k, v), s)), V.mul(k, V.dot(k, v) * (1 - c)));
};

/** A width direction for a flow direction z: horizontal (depth up) when z is horizontal, world X when z is vertical. */
export function defaultWidthDir(z) {
  const up = [0, 0, 1];
  const x = V.cross(up, z);
  return V.len(x) < 1e-9 ? [1, 0, 0] : V.norm(x);
}

/** World placement frame {o, x, y, z} of a duct fitting. */
function placement(ctx, f) {
  const p = f.place || {};
  let o, z, x;
  if (p.attach) {
    const rec = ctx.state.body(p.attach.body)
      || [...ctx.state.bodies.values()].find((r) => r.id.split('~')[0] === String(p.attach.body).split('~')[0]);
    const e = rec?.meta?.duct?.ends?.find((q) => q.id === p.attach.end);
    if (!e) throw new Error('The duct opening this fitting connects to is gone (its fitting was deleted or changed)');
    o = e.o; z = e.n; x = e.x;
  } else if (p.face) {
    const r = ctx.ref.face(p.face);
    if (r.face.geomType !== 'PLANE') throw new Error('Taps sit on a flat duct face');
    const n = normalAt(r.face, p.p || [0, 0, 0]);
    const c = r.face.center; const fc = [c.x, c.y, c.z]; c.delete?.();
    const q = p.p || fc;
    o = V.sub(q, V.mul(n, V.dot(V.sub(q, fc), n))); // the pick, projected onto the face plane
    z = n;
    // width along the duct run the face belongs to, else along the face's longest direction
    const host = ctx.state.body(r.bodyId);
    const ends = host?.meta?.duct?.ends;
    // (0.85.0) a pick on a duct wall's INSIDE face (a point right on the duct's size, as AI control gives it) means the
    // wall: the tap goes on its outside face, pointing out of the duct, not into it
    if (ends && ends.length >= 2) {
      const axis = V.sub(ends[1].o, ends[0].o);
      if (V.len(axis) > 1e-9) {
        const u = V.norm(axis);
        const rel = V.sub(o, ends[0].o);
        const off = V.sub(rel, V.mul(u, V.dot(rel, u))); // from the duct's centre line out to the pick
        if (V.len(off) > 1e-6 && V.dot(z, off) < 0) {
          z = V.mul(z, -1);
          o = V.add(o, V.mul(z, host.meta.duct.T || 0));
        }
      }
    }
    let run = ends && ends.length >= 2 ? V.sub(ends[1].o, ends[0].o) : null;
    if (run && V.len(run) > 1e-9) run = V.sub(run, V.mul(z, V.dot(run, z)));
    x = run && V.len(run) > 1e-9 ? run : defaultWidthDir(z);
  } else {
    o = p.o || [0, 0, 0];
    z = V.norm(p.z || [1, 0, 0]);
    x = p.x ? p.x : defaultWidthDir(z);
  }
  z = V.norm(z);
  x = V.sub(x, V.mul(z, V.dot(x, z)));
  if (V.len(x) < 1e-9) x = defaultWidthDir(z);
  x = V.norm(x);
  const roll = (f.roll || 0) * DEG;
  if (roll) x = V.norm(rotAbout(x, z, roll));
  const y = V.cross(z, x);
  return { o, x, y, z };
}
const toWorld = (fr, p) => V.add(fr.o, V.add(V.add(V.mul(fr.x, p[0]), V.mul(fr.y, p[1])), V.mul(fr.z, p[2])));
const dirWorld = (fr, d) => V.norm(V.add(V.add(V.mul(fr.x, d[0]), V.mul(fr.y, d[1])), V.mul(fr.z, d[2])));

/**
 * Flat flange ring of an opening (local frame of the fitting): outward = standing out around the outer wall
 * (connector flange, flush with the opening), inward = a lip inside the opening. h = flange height.
 */
function flangeRing(e, T, h, inward) {
  const n = e.n, x = e.x, y = V.cross(n, x);
  const back = V.mul(n, -T); // the ring occupies [o - nT, o]
  if (e.shape === 'round') {
    const r = e.dia / 2;
    const ro = inward ? r : r + T + h, ri = inward ? r - h : r + T;
    if (ri <= 1e-6) throw new Error('Flange in is deeper than the opening');
    const at = V.add(e.o, back);
    const outer = R.makeCylinder(ro, T, at, n);
    const inner = R.makeCylinder(ri, T * 3, V.add(at, V.mul(n, -T)), n);
    return outer.cut(inner);
  }
  const wo = inward ? e.w : e.w + 2 * T + 2 * h, dout = inward ? e.d : e.d + 2 * T + 2 * h;
  const wi = inward ? e.w - 2 * h : e.w + 2 * T, di = inward ? e.d - 2 * h : e.d + 2 * T;
  if (wi <= 1e-6 || di <= 1e-6) throw new Error('Flange in is deeper than the opening');
  const corner = (w, d, o) => V.add(V.add(o, V.mul(x, -w / 2)), V.mul(y, -d / 2));
  const at = V.add(e.o, back);
  const outer = box(corner(wo, dout, at), x, y, n, wo, dout, T);
  const inner = box(corner(wi, di, V.add(at, V.mul(n, -T))), x, y, n, wi, di, T * 3);
  return outer.cut(inner);
}

/** Opening of the tap in the duct wall it sits on: a box W x D through the wall at the tap's A end. */
function tapOpening(fr, spec, T) {
  const depth = Math.max(4 * T, 0.25);
  const x = fr.x, y = fr.y, z = fr.z;
  const o = V.add(V.add(V.add(fr.o, V.mul(x, -spec.W / 2)), V.mul(y, -spec.D / 2)), V.mul(z, -depth));
  return box(o, x, y, z, spec.W, spec.D, depth + T * 0.5);
}

export function duct(ctx) {
  const f = ctx.f;
  if (!f.spec) throw new Error('Duct fitting has no sizes');
  const g = buildFitting(f.spec);
  const T = f.spec.T;
  let shape = g.shape;
  // display flanges for flanged connectors
  for (const e of g.ends) {
    const c = f.conn?.[e.id];
    if (!c) continue;
    let h = 0, inward = false;
    if (c === 'flange_out' || c === 'flange_in') { h = f.flange?.[e.id] ?? 1; inward = c === 'flange_in'; }
    else h = f.display?.[c] || 0;
    if (!(h > 0)) continue;
    try { shape = tidy(shape.fuse(flangeRing(e, T, h, inward))); } catch (err) { ctx.warnings.push(`${c} flange: ${err.message || err}`); }
  }
  const fr = placement(ctx, f);
  const M = [[fr.x[0], fr.y[0], fr.z[0]], [fr.x[1], fr.y[1], fr.z[1]], [fr.x[2], fr.y[2], fr.z[2]]];
  shape = rigid(shape, M, fr.o);
  const ends = g.ends.map((e) => ({
    id: e.id, shape: e.shape, w: e.w, d: e.d, dia: e.dia,
    o: toWorld(fr, e.o), n: dirWorld(fr, e.n), x: dirWorld(fr, e.x), conn: f.conn?.[e.id] || 'raw',
    // a tap's main-side opening sits on the duct it taps
    ...(f.place?.face && e.id === 'a' ? { attached: true } : {}),
  }));
  // a tap cuts its opening in the duct it sits on (the feature modifies that body)
  if (f.place?.face && f.cutHost !== false && g.ends.length) {
    const hostId = ctx.ref.face(f.place.face).bodyId;
    const host = ctx.state.body(hostId);
    if (host && hostId !== f.id) {
      try {
        const cut = tidy(host.shape.cut(tapOpening(fr, f.spec, host.meta?.duct?.T || T)));
        ctx.state.setBody(hostId, { ...host, shape: cut });
        ctx.result.modified.push(hostId);
      } catch (err) { ctx.warnings.push(`Could not cut the tap opening: ${err.message || err}`); }
    }
  }
  ctx.state.setBody(f.id, {
    shape, kind: 'duct', nameHint: f.label || 'Duct',
    meta: { duct: { fit: f.fit, api: f.api, label: f.label, T, ends, frame: fr, family: f.family } },
  });
  ctx.result.created.push(f.id);
  for (const w of g.warnings || []) ctx.warnings.push(w);
}

/**
 * A JDuctCAM fitting (DESIGN > DUCT > JDuctCAM Fitting): JDuctCAM's own 3D of it (its /api/mesh, kept in the feature
 * so the design opens without JDuctCAM) given its wall thickness, placed at a point with a flow direction like a
 * fitting started at a point (the mesh's +Z along the flow, its X across). It has no openings for the next fitting
 * to connect on: JDuctCAM's fittings each keep their own frame.
 */
export function jdfit(ctx) {
  const f = ctx.f;
  if (!f.mesh) throw new Error('This AlmostCAM fitting has no 3D yet (open it with AlmostCAM running)');
  const g = meshSolid(f.mesh, f.T);
  const fr = placement(ctx, f);
  const M = [[fr.x[0], fr.y[0], fr.z[0]], [fr.x[1], fr.y[1], fr.z[1]], [fr.x[2], fr.y[2], fr.z[2]]];
  const shape = rigid(g.shape, M, fr.o);
  ctx.state.setBody(f.id, {
    shape, kind: 'duct', nameHint: f.label || 'AlmostCAM Fitting',
    meta: { duct: { fit: 'jductcam', jtype: f.jtype, api: f.jtype, label: f.label, T: f.T, ends: [], frame: fr, family: f.family || 'jductcam', pieces: g.pieces.map((p) => p.name) } },
  });
  ctx.result.created.push(f.id);
  for (const w of [...(f.warnings || []), ...(g.warnings || [])]) ctx.warnings.push(w);
}

export const DUCT_FEATURES = { duct, jdfit };
