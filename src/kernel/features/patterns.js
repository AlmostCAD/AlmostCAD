// (0.113.0) Rectangular / Circular Pattern, Pattern on Path and Mirror of every Object Type: Bodies (the copies made
// before), Features (the picked timeline steps built again at each copy: Identical moves the shape the step made,
// Adjust builds the step again from its moved sketch, planes and points so its extents are worked out where it lands),
// Faces (the shape the picked faces close off, joined where it was material, cut where it was a hole) and Components
// (a new component a copy, its bodies in it). Copies a person suppressed (`skip`: the copies' keys, "i.j" on a
// rectangular pattern, "i" on the others) are left out; the others keep their names and keys.
import { R, V, translated, rotated, mirrored, transformShape, volumeOf, commonOf, explodeSolids, isFatal, bboxOf } from '../occ.js';
import { nameCopy, nameAll } from '../history.js';
import { applyOp, candidateTargets } from './common.js';
import { IDENTITY, mulMat, translation, rotation, chainXform } from '../xform.js';
import { copyComps, compBodies, applyPt, moveFrame } from './comps.js';
import { applyDir } from '../xform.js';
import { measurePath } from '../pathlen.js';
import { pointOf } from './construct2.js';
import { pattern as bodyPattern, mirror as bodyMirror } from './solid.js';

/** The feature builders (engine.js hands its table over: a step is built again through it). */
let FEATURES = null;
let ENGINE = null;
export function setFeatureTable(t, engine = null) { FEATURES = t; ENGINE = engine; }

const DEG = 180 / Math.PI;

// ------------------------------------------------------------------ the copies of a pattern
/** The path of a feature as segments pathWire takes: its sketch curves and its picked edges. */
export function pathSegs(ctx, f) {
  const segs = [...(f.path || [])];
  for (const ref of f.pathEdges || []) segs.push({ type: 'edge', edge: ctx.ref.edge(ref).edge });
  return segs;
}

/**
 * The copies of a pattern: [{ key, m, rot?, t? }] (m: a 4x4 rigid move; rot / t: the turn or move the body copies of
 * a pattern saved before 0.113.0 were made with, so their names come out the same). The original is not one of them.
 */
export function patternCopies(ctx, f) {
  const out = [];
  if (f.kind === 'circ') {
    const n = Math.max(1, Math.round(f.n || 1));
    const total = f.full ? 360 : (f.angle || 360);
    const step = f.full || Math.abs(total - 360) < 1e-9 ? total / n : (n > 1 ? total / (n - 1) : 0);
    const ax = ctx.ref.axisOf(f.axis);
    for (let i = 1; i < n; i++) out.push({ key: String(i), rot: step * i, ax, m: rotation(ax.o, ax.d, step * i) });
  } else if (f.kind === 'path') {
    const P = measurePath(pathSegs(ctx, f));
    const n = Math.max(1, Math.round(f.n || 1));
    const L = P.length;
    const start = Math.max(0, Math.min(1, f.start || 0)) * L;
    const sign = f.flip ? -1 : 1;
    // Extent: the copies spread over the distance; Spacing: the distance between neighbours
    const step = f.extent ? (n > 1 ? f.d / (n - 1) : 0) : f.d;
    const s0 = P.at(start);
    for (let i = 1; i < n; i++) {
      let s = start + sign * step * i;
      if (P.closed) s = ((s % L) + L) % L;
      if (s < -1e-9 || s > L + 1e-9) { out.push({ key: String(i), off: true }); continue; }
      const here = P.at(s);
      let m = translation(V.sub(here.p, s0.p));
      if (f.orient === 'path') {
        // turned as the path turns: the start's direction onto this one's, about the point it lands on
        const c = V.cross(s0.t, here.t), sn = V.len(c), cs = V.dot(s0.t, here.t);
        if (sn > 1e-12) m = mulMat(rotation(here.p, c, Math.atan2(sn, cs) * DEG), m);
        else if (cs < 0) m = mulMat(rotation(here.p, anyPerp(s0.t), 180), m);
      }
      out.push({ key: String(i), m });
    }
  } else {
    const n1 = Math.max(1, Math.round(f.n1 || 1)), n2 = Math.max(1, Math.round(f.n2 || 1));
    const d1 = V.norm(f.dir1 ? ctx.ref.axisOf(f.dir1).d : [1, 0, 0]), d2 = V.norm(f.dir2 ? ctx.ref.axisOf(f.dir2).d : [0, 1, 0]);
    const s1 = f.extent1 ? (n1 > 1 ? f.s1 / (n1 - 1) : 0) : f.s1;
    const s2 = f.extent2 ? (n2 > 1 ? f.s2 / (n2 - 1) : 0) : f.s2;
    for (let i = 0; i < n1; i++) for (let j = 0; j < n2; j++) {
      if (i === 0 && j === 0) continue;
      const t = V.add(V.mul(d1, s1 * i * (f.flip1 ? -1 : 1)), V.mul(d2, s2 * j * (f.flip2 ? -1 : 1)));
      out.push({ key: `${i}.${j}`, t, m: translation(t) });
    }
  }
  out.forEach((c, k) => { c.n = k + 1; });
  const skip = new Set((f.skip || []).map(String));
  const off = out.filter((c) => c.off).length;
  if (off) ctx.warnings.push(`${off} cop${off === 1 ? 'y runs' : 'ies run'} off the end of the path: shorten the Distance or lower the Quantity`);
  return out.filter((c) => !c.off && !skip.has(c.key));
}

const anyPerp = (d) => V.norm(V.cross(d, Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]));

/** A mirror through the plane (o, n) as a 4x4 (a reflection: not rigid). */
export function mirrorMatrix(o, n) {
  const [a, b, c] = V.norm(n);
  const d = V.dot([a, b, c], o);
  const r = [1 - 2 * a * a, -2 * a * b, -2 * a * c, -2 * a * b, 1 - 2 * b * b, -2 * b * c, -2 * a * c, -2 * b * c, 1 - 2 * c * c];
  return [r[0], r[3], r[6], 0, r[1], r[4], r[7], 0, r[2], r[5], r[8], 0, 2 * a * d, 2 * b * d, 2 * c * d, 1];
}

// ------------------------------------------------------------------ feature steps built again
/**
 * What a step makes (the tools it hands applyOp); nothing is applied. asMade: built on the model as it stood before the
 * step (its shape as the timeline made it: Identical); else on the model as it stands now (Adjust).
 */
async function stepTools(ctx, payload, asMade = false) {
  const build = FEATURES?.[payload.type];
  if (!build) throw new Error(`${payload.type} cannot be patterned as a feature`);
  let state = ctx.state, ref = ctx.ref;
  const sub = { ...ctx, f: payload, capture: [], result: { created: [], modified: [], removed: [] }, warnings: [], lost: [], ties: [] };
  if (asMade && ENGINE && Number.isInteger(payload.at) && payload.at >= 0) {
    state = new ENGINE.State(ENGINE.stateAt(payload.at - 1));
    sub.state = state;
    ref = ENGINE.resolverFor(state, sub);
  }
  sub.prev = state;
  sub.ref = ref;
  await build(sub);
  if (!sub.capture.length) throw new Error(`${payload.name || payload.type} makes no shape of its own (only steps that add or cut a shape can be patterned as features: pattern its faces or bodies instead)`);
  return sub.capture;
}

/** Steps whose shape comes from a face or edge of a body: Adjust cannot move what they were built from. */
const fromModel = (p) => !!((p.faces || []).length || (p.pathEdges || []).length || (p.sections || []).some((s) => s.face) || p.type === 'thicken');

/**
 * A step's payload moved by m: its sketch frames, points, axes and path. reflect: m is a mirror (an axis then turns
 * the other way and a coil changes hand). Its picks on bodies (an extent's face, an emboss's face) stay as picked.
 */
export function movePayload(ctx, p, m, reflect = false) {
  const P = (q) => applyPt(m, q);
  const D = (d) => V.norm(applyDir(m, d));
  const frame = (fr) => (fr && fr.o && fr.n ? { ...fr, o: P(fr.o), x: fr.x && D(fr.x), y: fr.y && D(fr.y), n: D(fr.n) } : fr);
  const out = { ...p };
  if (p.profiles) out.profiles = p.profiles.map((x) => ({ ...x, frame: frame(x.frame) }));
  if (p.sections) out.sections = p.sections.map((x) => (x.frame ? { ...x, frame: frame(x.frame) } : x));
  if (p.frame) out.frame = frame(p.frame);
  if (p.plane && p.type === 'primitive') { out.frame = frame(ctx.ref.plane(p.plane)); out.plane = null; }
  if (p.points && p.type === 'hole') out.points = p.points.map((x) => ({ ...x, p: P(x.p), d: D(x.d) }));
  const seg = (s) => (s.type === 'line' ? { ...s, a: P(s.a), b: P(s.b) } : s.type === 'arc' ? { ...s, s: P(s.s), m: P(s.m), e: P(s.e) } : s);
  if (p.path) out.path = p.path.map(seg);
  if (p.curves) out.curves = p.curves.map((c) => c.map(seg));
  for (const k of ['axis', 'dir1', 'dir2']) {
    if (!p[k]) continue;
    const ax = ctx.ref.axisOf(p[k]);
    // a turn mirrored is the same turn about the axis the other way round (a coil keeps its way up and changes hand)
    out[k] = { kind: 'line', o: P(ax.o), d: reflect && p.type !== 'coil' ? V.mul(D(ax.d), -1) : D(ax.d) };
  }
  if (Array.isArray(p.center) && p.center.length === 3) out.center = P(p.center);
  else if (p.center && typeof p.center === 'object') out.center = P(pointOf(ctx, p.center, 'center point'));
  // a sphere or torus on a face sits at the face's middle: moved with the copy
  else if ((p.type === 'sphere' || p.type === 'torus') && p.plane?.kind === 'face') out.center = P(ctx.ref.face(p.plane.ref || p.plane).sig.c);
  if ((p.type === 'sphere' || p.type === 'torus') && p.plane) { out.frame = frame(ctx.ref.plane(p.plane)); out.plane = null; }
  if (reflect && p.type === 'coil') out.lefthand = !p.lefthand;
  return out;
}

/** A tool moved by m (a rigid move, or a mirror through the plane): its faces named for the copy. */
function moveTool(tool, c, prefix) {
  if (c.mirror) return mirrored(tool, c.mirror.n, c.mirror.o, prefix);
  const out = transformShape(tool, c.m);
  nameCopy(out, tool, prefix);
  return out;
}

/**
 * Whether a step joined what it made to a body that was there before it (a boss on a plate, a rib between walls): its
 * copies then join the part or are not made; a step that made a body of its own has copies that are bodies too.
 */
async function joinedPart(ctx, p, base) {
  if (!ENGINE || !Number.isInteger(p.at) || p.at < 0) return true;
  const before = ENGINE.stateAt(p.at - 1);
  const tools = base || await stepTools(ctx, p, true);
  for (const t of tools) {
    if (t.op !== 'join') continue;
    for (const rec of candidateTargets({ ...ctx, prev: before, state: before }, t.tool, t.targets)) {
      // material shared, or faces against each other (a rib grows up to its walls)
      try { const c = commonOf(rec.shape, t.tool); const v = volumeOf(c); c.delete?.(); if (v > 1e-10) return true; } catch (e) { if (isFatal(e)) throw e; return true; }
      try { if (R.measureDistanceBetween(rec.shape, t.tool) < 1e-7) return true; } catch (e) { if (isFatal(e)) throw e; }
    }
  }
  return false;
}

/**
 * The picked steps built again at every copy, each copy's shape put in as its step put the original's. A copy that
 * cannot be made (it falls off the part, there is nothing there to cut) is left out and the step's warning says how
 * many of them, and why, for each step patterned.
 */
async function featureCopies(ctx, f, copies) {
  const feats = f.feats || [];
  if (!feats.length) throw new Error('Select the features to pattern (timeline steps, or a face of what one made)');
  let made = 0, offOnly = false;
  for (const p of feats) {
    if (p.error) { ctx.warnings.push(`${p.name || 'A feature'}: ${p.error}`); continue; }
    const adjust = f.compute === 'adjust' && !fromModel(p);
    const base = adjust ? null : await stepTools(ctx, p, true);
    let joined = null;
    const missed = new Map();   // why a copy was not made -> its copies' names
    const miss = (why, c) => { if (!missed.has(why)) missed.set(why, []); missed.get(why).push(copyName(c)); };
    for (const c of copies) {
      const tag = `${p.id}.${c.key}`;
      try {
        const tools = adjust
          ? await stepTools(ctx, { ...movePayload(ctx, p, c.m, !!c.mirror), id: `${f.id}.${tag}` })
          : base.map((t) => ({ ...t, tool: moveTool(t.tool, c, `p${c.key}`) }));
        for (const t of tools) {
          let ids;
          try {
            ids = applyOp(t.op === 'join' ? { ...ctx, joinOnly: true } : ctx, t.tool, t.op, t.targets, `${f.id}:${tag}`, t.kind, t.meta);
          } catch (e) {
            if (!e?.offPart) throw e;
            if (joined === null) joined = await joinedPart(ctx, p, base);
            if (joined) { miss(OFF_JOIN, c); continue; }
            ids = applyOp(ctx, t.tool, t.op, t.targets, `${f.id}:${tag}`, t.kind, t.meta);
          }
          if (t.op === 'cut' && !ids.length) {
            // (applyOp said the cut takes nothing; said here once, for the copies)
            const k = ctx.warnings.lastIndexOf('The cut removes nothing: it does not reach into any body');
            if (k >= 0) ctx.warnings.splice(k, 1);
            miss(OFF_CUT, c);
            continue;
          }
          if (ids.length || t.op === 'cut') made++;
        }
      } catch (e) {
        if (isFatal(e)) throw e;
        miss(/No body to cut/.test(e.message || '') ? OFF_CUT : (e.message || String(e)).replace(/\.$/, ''), c);
      }
    }
    missedWords(ctx, missed, copies.length, p.name || p.type, !(f.n2 > 1));
    if (!made && [...missed.keys()].every((w) => w === OFF_JOIN || w === OFF_CUT)) offOnly = true;
  }
  // every copy off the part: the step makes nothing and its warning says why (a pattern still being set up in its
  // dialog lands there often); a copy that failed for another reason fails the step
  if (!made && copies.length && !offOnly) throw new Error('No copy of the features could be made');
}

/** The step's warning for the copies that were not made: how many of them, which, and why (one line a reason). */
function missedWords(ctx, missed, total, what, oneRow = false) {
  for (const [why, all] of missed) {
    // (a rectangular pattern in one direction names its copies by their place in that row: 3, not 3 x 1)
    const names = oneRow ? all.map((x) => x.replace(/ x 1$/, '')) : all;
    const n = names.length;
    const one = why.replace(/^they fall/, 'it falls').replace(/^they do not/, 'it does not');
    ctx.warnings.push(`${n} of the ${total} cop${total === 1 ? 'y' : 'ies'} of ${what} could not be made (${n === 1 ? 'copy' : 'copies'} ${names.join(', ')}): ${n === 1 ? one : why}`);
  }
}
const OFF_JOIN = 'they fall off the part (nothing there to join to)';
const OFF_CUT = 'they do not reach into the part (nothing there to cut)';

const copyName = (c) => (c.mirror ? '(the mirror)' : c.key.includes('.') ? c.key.split('.').map((x) => Number(x) + 1).join(' x ') : String(Number(c.key) + 1));

// ------------------------------------------------------------------ faces
/**
 * The shape the picked faces close off: the faces sewn, every open boundary filled flat. Returns { tool, body,
 * material } (material: the shape was part of the body - a boss -, else a hole or pocket).
 */
export function facesTool(ctx, refs) {
  if (!refs?.length) throw new Error('Select the faces to pattern');
  const found = refs.map((r) => ctx.ref.face(r));
  const bodyId = found[0].bodyId;
  if (found.some((r) => r.bodyId !== bodyId)) throw new Error('Pick faces of one body');
  const oc = R.getOC();
  const sew = new oc.BRepBuilderAPI_Sewing(1e-6, true, true, true, false);
  for (const r of found) sew.Add(r.face.wrapped);
  const pr = new oc.Message_ProgressRange();
  sew.Perform(pr);
  const free = [];
  for (let i = 1; i <= sew.NbFreeEdges(); i++) free.push(R.cast(sew.FreeEdge(i)));
  const shell = sew.SewedShape();
  // each open boundary closed with a flat face
  const sew2 = new oc.BRepBuilderAPI_Sewing(1e-6, true, true, true, false);
  sew2.Add(shell);
  let left = free.slice();
  let caps = 0;
  while (left.length) {
    // the edges that join end to end into one loop
    const loop = [left.shift()];
    let grew = true;
    while (grew) {
      grew = false;
      for (let k = 0; k < left.length; k++) {
        if (loop.some((e) => touchesEdge(e, left[k]))) { loop.push(...left.splice(k, 1)); grew = true; break; }
      }
    }
    let face;
    try { face = R.makeFace(R.assembleWire(loop)); } catch (e) { throw new Error('The faces leave an opening that is not flat: pick faces that close off a shape on a flat face (a boss, a pocket, a hole)'); }
    sew2.Add(face.wrapped);
    caps++;
  }
  sew2.Perform(pr);
  const closed = sew2.SewedShape();
  let tool;
  try {
    const mk = new oc.BRepBuilderAPI_MakeSolid();
    mk.Add(oc.TopoDS.Shell(closed));
    tool = R.cast(mk.Solid());
    mk.delete();
  } catch { throw new Error('The picked faces do not close off a shape: pick every face of the boss, pocket or hole'); }
  sew.delete(); sew2.delete(); pr.delete();
  if (volumeOf(tool) < 0) tool = R.cast(tool.wrapped.Reversed());
  const v = volumeOf(tool);
  if (!(v > 1e-12)) throw new Error('The picked faces do not close off a shape: pick every face of the boss, pocket or hole');
  const body = ctx.state.body(bodyId);
  const inBody = volumeOf(commonOf(body.shape, tool));
  nameAll(tool, `${ctx.f.id}.faces`);
  return { tool, body: bodyId, material: inBody > v * 0.5, caps };
}

function touchesEdge(a, b) {
  const ends = (e) => { const s = e.startPoint, t = e.endPoint; const out = [[s.x, s.y, s.z], [t.x, t.y, t.z]]; s.delete?.(); t.delete?.(); return out; };
  const A = ends(a), B = ends(b);
  return A.some((p) => B.some((q) => V.dist(p, q) < 1e-6));
}

function faceCopies(ctx, f, copies) {
  const { tool, body, material } = facesTool(ctx, f.faces);
  let made = 0;
  const missed = new Map();
  const miss = (why, c) => { if (!missed.has(why)) missed.set(why, []); missed.get(why).push(copyName(c)); };
  for (const c of copies) {
    try {
      const t = moveTool(tool, c, `p${c.key}`);
      const ids = applyOp(ctx, t, material ? 'join' : 'cut', [ctx.state.body(body) ? body : null].filter(Boolean), `${f.id}:${c.key}`);
      if (!material && !ids.length) {
        const k = ctx.warnings.lastIndexOf('The cut removes nothing: it does not reach into any body');
        if (k >= 0) ctx.warnings.splice(k, 1);
        miss(OFF_CUT, c);
        continue;
      }
      made++;
    } catch (e) {
      if (isFatal(e)) throw e;
      miss(/does not touch/.test(e.message) ? OFF_JOIN : /No body to cut/.test(e.message) ? OFF_CUT : (e.message || String(e)).replace(/\.$/, ''), c);
    }
  }
  missedWords(ctx, missed, copies.length, 'the faces', !(f.n2 > 1));
  if (!made && copies.length && ![...missed.keys()].every((w) => w === OFF_JOIN || w === OFF_CUT)) throw new Error('No copy of the faces lands on the body');
}

// ------------------------------------------------------------------ components
function componentCopies(ctx, f, copies) {
  const st = ctx.state;
  const comps = (f.comps || []).filter((c) => st.comps.has(c));
  if (!comps.length) throw new Error('Select the components to pattern');
  for (const c of copies) {
    const sub = { ...ctx, f: { ...ctx.f, id: `${f.id}~${c.key}`, copyNames: null } };
    const reflect = !!c.mirror;
    const map = copyComps(sub, comps, reflect ? IDENTITY : c.m);
    const bodies = compBodies(st, comps);
    const copyOf = new Map(bodies.map((id) => [id, `${f.id}~${c.key}:${id}`]));
    for (const id of bodies) {
      const rec = st.body(id);
      const s = reflect ? mirrored(rec.shape, c.mirror.n, c.mirror.o) : transformShape(rec.shape, c.m);
      const out = { ...rec, shape: s, comp: map.get(rec.comp) || rec.comp };
      delete out.pose; delete out.xform; delete out.gone; delete out.mirror;
      if (!reflect) out.xform = chainXform(rec, c.m, s);
      if (rec.anchor && copyOf.has(rec.anchor)) out.anchor = copyOf.get(rec.anchor); else delete out.anchor;
      st.setBody(copyOf.get(id), out);
      ctx.result.created.push(copyOf.get(id));
    }
    // a mirrored component's own sketches and construction stay with the original (a mirror is no placement)
    if (reflect) for (const [, to] of map) { const x = st.comps.get(to); st.comps.set(to, { ...x, mirrored: true }); }
  }
}

// ------------------------------------------------------------------ bodies (with copies suppressed, and on a path)
function bodyCopies(ctx, f, copies) {
  const ids = f.bodies || [];
  if (!ids.length) throw new Error('Select bodies to pattern');
  for (const id of ids) {
    const rec = ctx.state.body(id);
    if (!rec) continue;
    // copy k (its key) joined to its body is named "<step>.c<k>(<face>)", as the patterns before 0.113.0 named theirs
    const nm = (c) => (f.join ? `c${c.n}` : null);
    const made = copies.map((c) => (c.rot !== undefined ? rotated(rec.shape, c.rot, c.ax.o, c.ax.d, nm(c)) : c.t ? translated(rec.shape, c.t, nm(c)) : moveTool(rec.shape, c, nm(c))));
    if (f.join) {
      let acc = rec.shape;
      for (const s of made) acc = acc.fuse(s);
      ctx.state.setBody(id, { ...rec, shape: acc });
      ctx.result.modified.push(id);
    } else {
      made.forEach((s, k) => {
        const nid = `${f.id}:${id}:${copies[k].n}`;
        ctx.state.setBody(nid, { ...rec, shape: s });
        ctx.result.created.push(nid);
      });
    }
  }
}

/** Pattern (rect / circ / path) of any Object Type. A body pattern saved before 0.113.0 builds as it always did. */
export async function pattern(ctx) {
  const f = ctx.f;
  const objects = f.objects || 'bodies';
  if (objects === 'bodies' && !f.skip?.length && f.kind !== 'path') { bodyPattern(ctx); return; }
  const copies = patternCopies(ctx, f);
  if (objects === 'features') await featureCopies(ctx, f, copies);
  else if (objects === 'faces') faceCopies(ctx, f, copies);
  else if (objects === 'comps') componentCopies(ctx, f, copies);
  else bodyCopies(ctx, f, copies);
}

/** Mirror of any Object Type (bodies as before). */
export async function mirror(ctx) {
  const f = ctx.f;
  const objects = f.objects || 'bodies';
  if (objects === 'bodies') { bodyMirror(ctx); return; }
  if (!f.plane) throw new Error('Select a mirror plane');
  const pl = ctx.ref.plane(f.plane);
  const copy = { key: 'm', mirror: { o: pl.o, n: pl.n }, m: mirrorMatrix(pl.o, pl.n) };
  if (objects === 'features') await featureCopies(ctx, f, [copy]);
  else if (objects === 'faces') faceCopies(ctx, f, [copy]);
  else if (objects === 'comps') componentCopies(ctx, f, [copy]);
}

export { moveFrame };

/**
 * Where a pattern's copies land, for the dialog's markers: the middle of what is patterned and each copy's place
 * ({ key, n, p }), suppressed or not.
 */
export async function patternMarks(ctx) {
  const f = ctx.f, st = ctx.state;
  const objects = f.objects || 'bodies';
  let bb = null;
  const add = (shape) => { try { const b = bboxOf(shape); bb = bb ? { min: bb.min.map((v, i) => Math.min(v, b.min[i])), max: bb.max.map((v, i) => Math.max(v, b.max[i])) } : b; } catch { /* skip */ } };
  if (objects === 'features') {
    for (const p of f.feats || []) { if (p.error) continue; try { for (const t of await stepTools(ctx, p, true)) add(t.tool); } catch (e) { if (isFatal(e)) throw e; } }
  } else if (objects === 'faces') { for (const r of f.faces || []) { try { add(ctx.ref.face(r).face); } catch { /* gone */ } } }
  else if (objects === 'comps') { for (const id of compBodies(st, (f.comps || []).filter((c) => st.comps.has(c)))) add(st.body(id).shape); }
  else for (const id of f.bodies || []) { const rec = st.body(id); if (rec) add(rec.shape); }
  if (!bb) return { anchor: null, copies: [] };
  const anchor = V.lerp(bb.min, bb.max, 0.5);
  return { anchor, copies: patternCopies(ctx, f).map((c) => ({ key: c.key, n: c.n, p: applyPt(c.m, anchor) })) };
}
