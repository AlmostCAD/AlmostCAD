// (0.113.0 c119t) The Form step (worker side): a form's control cage turned into a body. The cage's smooth surface
// (Catmull-Clark limit, src/form/subd.js) goes in as one bicubic B-spline patch a four-sided face of the cage (the cage
// subdivided once first when it has triangles or n-gons; once or twice more for Accuracy Fine / Finest), the patches
// sewn edge to edge (their shared edges are the same curves), and a closed shell made a solid. A form with open edges
// becomes a surface body where the program has surface bodies (setSurfaceMaker), else it is refused with what to do.
// Each body carries meta.form = { ms, maxDev, patches, regular, closed, accuracy }: how long the conversion took and the
// largest distance from the smooth surface to the patches (measured on a grid of 9 x 9 points a patch, 5 x 5 on a big form).
import { R, volumeOf, keepShapes, explodeSolids } from '../occ.js';
import { applyOp } from './common.js';
import { nameAll } from '../history.js';
import { cleanCage, subdivideFaces, cageSize } from '../../form/cage.js';
import { formPatches } from '../../form/subd.js';

let surfaceMaker = null;
/**
 * Where surface bodies exist (the SURFACE tab): fn(ctx, id, shell, meta) puts an open shell in the design as a
 * surface body (the engine sets it: putSurfaces). Until it is set, a form with open edges is refused.
 */
export function setSurfaceMaker(fn) { surfaceMaker = fn; }

export const ACCURACY_STEPS = { standard: 0, fine: 1, finest: 2 };

/** One Bezier patch (16 poles, poles[j * 4 + i]) as an OpenCascade face. */
function patchFace(O, poles) {
  const arr = new O.NCollection_Array2_gp_Pnt(1, 4, 1, 4);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const q = poles[j * 4 + i];
    const g = new O.gp_Pnt(q[0], q[1], q[2]);
    arr.SetValue(i + 1, j + 1, g);
    g.delete();
  }
  const k = new O.NCollection_Array1_double(1, 2), m = new O.NCollection_Array1_int(1, 2);
  k.SetValue(1, 0); k.SetValue(2, 1); m.SetValue(1, 4); m.SetValue(2, 4);
  const surf = new O.Geom_BSplineSurface(arr, k, k, m, m, 3, 3, false, false);
  const mk = new O.BRepBuilderAPI_MakeFace(surf, 0, 1, 0, 1, 1e-7);
  const face = mk.Face();
  mk.delete(); arr.delete(); k.delete(); m.delete();
  return face;
}

/** The patches of a cage as a sewn shape: { shape (shell or solid), closed, stats }. Exported for the tests. */
export function cageShape(cageIn, { accuracy = 'standard' } = {}) {
  const O = R.getOC();
  const t0 = performance.now();
  let cage = cleanCage(cageIn);
  if (!cage.f.length) throw new Error('The form is empty: edit it and make a shape (CREATE > Box, Sphere...)');
  for (let s = 0; s < (ACCURACY_STEPS[accuracy] ?? 0); s++) cage = subdivideFaces(cage, [], 'exact');
  // the deviation is measured on 9 x 9 points a patch (5 x 5 when there are many patches: the finer ones are small)
  let pr = formPatches(cage, { k: accuracy === 'standard' && cage.f.length <= 300 ? 3 : 2 });
  // 0.116.0 m116: a crease that ends inside the form (darts) or another irregular spot can put the one-patch-a-face
  // surface far off the smooth one (a creased box edge: 0.45 in): the cage is split once more there (at most twice)
  // until the patches are within 1% of the form's size (and 0.05 in)
  let refined = 0;
  const devTol = Math.min(0.05, 0.01 * (cageSize(cage) || 1));
  while (pr.maxDev > devTol && refined < 2 && cage.f.length * 4 <= 4000) {
    cage = subdivideFaces(cage, [], 'exact');
    refined++;
    pr = formPatches(cage, { k: cage.f.length <= 300 ? 3 : 2 });
  }
  const sew = new O.BRepBuilderAPI_Sewing(1e-6, true, true, true, false);
  for (const p of pr.patches) sew.Add(patchFace(O, p.poles));
  const prog = new O.Message_ProgressRange();
  sew.Perform(prog);
  const free = sew.NbFreeEdges();
  const sewn = sew.SewedShape();
  sew.delete(); prog.delete();
  let shape = null;
  const closed = free === 0;
  if (closed) {
    // each closed skin a solid (a form may hold several pieces: copies round an axis, shapes side by side)
    const solids = [];
    const ex = new O.TopExp_Explorer(sewn, O.TopAbs_ShapeEnum.TopAbs_SHELL, O.TopAbs_ShapeEnum.TopAbs_SHAPE);
    for (; ex.More(); ex.Next()) {
      const shell = O.TopoDS.Shell(ex.Current());
      const fix = new O.ShapeFix_Solid();
      let solid = R.cast(fix.SolidFromShell(shell));
      fix.delete();
      if (volumeOf(solid) < 0) solid = R.cast(solid.wrapped.Reversed());
      if (!(volumeOf(solid) > 1e-12)) { ex.delete(); throw new Error('The form closes round no volume (its faces fold onto each other): Repair Body, or pull its faces apart'); }
      solids.push(solid);
    }
    ex.delete();
    if (!solids.length) throw new Error('The form\'s patches did not sew into one closed skin');
    shape = solids.length === 1 ? solids[0] : R.compoundShapes(solids);
  } else {
    shape = R.cast(sewn);
  }
  const stats = { ms: Math.round(performance.now() - t0), maxDev: pr.maxDev, patches: pr.patches.length, regular: pr.regular, closed, accuracy, freeEdges: free, refined };
  return { shape, closed, stats };
}

// --- 0.116.0 m116 --- a form's patches sewn once: a design shown again (a document switch, a reopen, a step before the
// form edited) finds its forms' shapes here instead of building them again, and the same shape keeps its display mesh
// (its token): a switch with five forms went from about 1.7 s of form building to none
const FORM_CACHE = new Map(); // `${id}|${accuracy}|${cage json}` -> {shape, closed, stats}
const FORM_CACHE_MAX = 24;
export const formCacheStats = { hits: 0, misses: 0 };
export function formShapeCached(id, cage, accuracy) {
  const key = `${id}|${accuracy}|${JSON.stringify(cage)}`;
  let hit = FORM_CACHE.get(key);
  if (hit) { formCacheStats.hits++; FORM_CACHE.delete(key); FORM_CACHE.set(key, hit); return hit; }
  formCacheStats.misses++;
  hit = cageShape(cage, { accuracy });
  keepShapes.add(hit.shape);
  FORM_CACHE.set(key, hit);
  while (FORM_CACHE.size > FORM_CACHE_MAX) { const [k, old] = FORM_CACHE.entries().next().value; FORM_CACHE.delete(k); keepShapes.delete(old.shape); for (const x of old.solids || []) keepShapes.delete(x); }
  return hit;
}
// --- end 0.116.0 m116 ---

export function form(ctx) {
  const f = ctx.f;
  const entry = formShapeCached(f.id, f.cage, f.accuracy || 'standard');
  const { shape, closed, stats } = entry;
  nameAll(shape, `${f.id}.form`);
  const meta = { form: stats };
  // (0.116.0 m116) a closed form's solids kept with its cache entry: the same shapes each time it is built, so their
  // display meshes are kept too (the engine's token for a shape)
  if (closed && !ctx.capture && (f.op || 'new') === 'new') {
    if (!entry.solids) { entry.solids = explodeSolids(shape); for (const x of entry.solids) keepShapes.add(x); }
    entry.solids.forEach((x, k) => { const bid = k === 0 ? f.id : `${f.id}~${k}`; ctx.state.setBody(bid, { shape: x, kind: 'solid', meta: { ...meta }, nameHint: null }); ctx.result.created.push(bid); });
    return;
  }
  if (closed) { applyOp(ctx, shape, 'new', null, f.id, 'solid', meta); return; }
  if (surfaceMaker) { surfaceMaker(ctx, f.id, shape, meta); return; }
  throw new Error(`The form has ${stats.freeEdges} open edge${stats.freeEdges === 1 ? '' : 's'}, so it cannot become a solid: edit it and close it (Fill Hole, Bridge or Weld Vertices), or give an open form a thickness (Thicken)`);
}

export const FORM_FEATURES = { form };
