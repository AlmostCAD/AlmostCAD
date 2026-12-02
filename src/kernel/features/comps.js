// Components (0.9, organize / activate / move): a component holds bodies, sketches and construction
// geometry, can sit inside another one, and moves as one piece. Ids are `<feature id>#<k>` (the feature that made
// it). Every feature belongs to a component (`f.comp`, the active one when it was made; none = the top level): the
// bodies it makes go there, and its sketch / construction plane / axis / point move with that component. Insert Part
// puts hardware in the component of the part it goes into; a body made from another one stays in that one's.
import { V, ORIGIN_FRAMES } from '../occ.js';
import { IDENTITY, mulMat, applyDir } from '../xform.js';

/** Where a point goes under a 4x4 column-major matrix. */
export function applyPt(m, p) {
  return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
}

/** A frame {o, x, y, n} moved by m (its axes turn, its origin moves). */
export function moveFrame(m, fr) {
  if (!fr) return fr;
  const out = { ...fr, o: applyPt(m, fr.o) };
  for (const k of ['x', 'y', 'n']) if (fr[k]) out[k] = V.norm(applyDir(m, fr[k]));
  return out;
}

/** An axis {o, d} moved by m. */
export function moveAxis(m, ax) { return ax ? { ...ax, o: applyPt(m, ax.o), d: V.norm(applyDir(m, ax.d)) } : ax; }

/** A component's placement (identity at the top level or for a component that is gone). */
export function compMatrix(state, id) { return state.comp(id)?.m || IDENTITY; }

/** The bodies in these components (and the ones inside them), ids. */
export function compBodies(state, ids) {
  const set = state.subtree(ids);
  const out = [];
  for (const [id, rec] of state.bodies) if (rec.comp && set.has(rec.comp)) out.push(id);
  return out;
}

/**
 * These components and the ones a joint put on them (and on those...): what moves when they move (#87: a joint's
 * component 1 `rides` on its component 2 from the joint on).
 */
export function ridingComps(state, ids) {
  // the components picked and the ones inside them (one jointed onto a sub-component rides along too)
  const out = new Set(state.subtree(ids.filter((c) => state.comps.has(c))));
  let grew = true;
  while (grew) {
    grew = false;
    for (const [id, c] of state.comps) if (!out.has(id) && c.rides && out.has(c.rides)) { for (const x of state.subtree([id])) out.add(x); grew = true; }
    // 0.113.0 c114j: a rigid group's components move as one (features/asm114.js rigidgroup)
    if (!grew) { const gs = new Set([...out].map((x) => state.comps.get(x)?.group).filter(Boolean)); for (const [id, c] of state.comps) if (!out.has(id) && c.group && gs.has(c.group)) { for (const x of state.subtree([id])) out.add(x); grew = true; } }
  }
  return [...out];
}

/** The bodies anchored to these (and to those...) that are in the same component as the one they ride on. */
function ridersInComp(state, ids) {
  const out = new Set(ids);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [id, rec] of state.bodies) {
      if (out.has(id) || !rec.anchor || !out.has(rec.anchor)) continue;
      if ((rec.comp || null) !== (state.body(rec.anchor)?.comp || null)) continue;
      out.add(id); grew = true;
    }
  }
  return [...out];
}

/** Put bodies (and the hardware riding on them in their component) into component `to` (null: the top level). */
function assignBodies(ctx, ids, to) {
  const st = ctx.state;
  for (const id of ridersInComp(st, ids.filter((x) => st.body(x)))) {
    const rec = st.body(id);
    if ((rec.comp || null) === (to || null)) continue;
    // a linked copy's body (#88) moves inside its copy (that moves it in the component the copy shows), never out
    const o = rec.mirror && id === `${rec.mirror.occ}/${rec.mirror.src}` ? rec.mirror.occ : null;
    if (o && !(to && (to === o || String(to).startsWith(`${o}/`)))) throw new Error('A body in a linked copy stays in it: move it in or out of the component the copy shows (its copies follow)');
    st.setBody(id, { ...rec, comp: to || null });
    ctx.result.modified.push(id);
  }
}

/**
 * New Component(s): `f.comps` = [{name, bodies}] under `f.parent` (default: the component the feature belongs to).
 * An empty one starts with its parent's placement; one made from bodies takes those bodies (and their hardware).
 */
export function component(ctx) {
  const f = ctx.f, st = ctx.state;
  const parent = f.parent !== undefined ? f.parent : (f.comp || null);
  if (parent && !st.comps.has(parent)) throw new Error('The parent component no longer exists');
  const list = f.comps || [];
  if (!list.length) throw new Error('Nothing to make a component of');
  const m = compMatrix(st, parent);
  let lost = 0;
  list.forEach((e, k) => {
    const id = `${f.id}#${k}`;
    st.comps.set(id, { id, name: e.name || `Component${k + 1}`, parent, m: m.slice() });
    const have = (e.bodies || []).filter((b) => st.body(b));
    lost += (e.bodies || []).length - have.length;
    assignBodies(ctx, have, id);
  });
  if (lost) ctx.warnings.push(`${lost} bod${lost === 1 ? 'y' : 'ies'} this component took no longer exist${lost === 1 ? 's' : ''}`);
}

/** The component a feature's "New Component" operation makes (`<feature id>#0`, under the feature's component). */
export function newComponent(ctx) {
  const f = ctx.f, st = ctx.state;
  const id = `${f.id}#0`;
  if (!st.comps.has(id)) {
    const parent = f.comp && st.comps.has(f.comp) ? f.comp : null;
    st.comps.set(id, { id, name: f.newCompName || 'Component', parent, m: compMatrix(st, parent).slice() });
  }
  return id;
}

/**
 * Move to Component: bodies (with their hardware) into component `f.to` (null: the top level); components (the
 * browser's drag and drop, #88) into it as well, each staying where it stands.
 */
export function assign(ctx) {
  const f = ctx.f, st = ctx.state;
  if (f.to && !st.comps.has(f.to)) throw new Error('That component no longer exists');
  const comps = (f.comps || []).filter((c) => st.comps.has(c));
  if (!(f.bodies || []).length && !(f.comps || []).length) throw new Error('Select bodies to move to the component');
  for (const c of comps) {
    const rec = st.comps.get(c);
    if ((rec.parent || null) === (f.to || null)) continue;
    const why = reparentProblem(st, c, f.to || null);
    if (why) throw new Error(why);
    st.comps.set(c, { ...rec, parent: f.to || null });
  }
  const ids = (f.bodies || []).filter((b) => st.body(b));
  if ((f.bodies || []).length && !ids.length) { ctx.warnings.push('The bodies this step takes no longer exist'); return; }
  if (ids.length) assignBodies(ctx, ids, f.to || null);
}

/**
 * Why component `c` cannot go into `to` (null: it can): inside itself, out of or into a linked copy (#88: a copy holds
 * what the component it shows holds), or a copy of a component going inside that component.
 */
export function reparentProblem(st, c, to) {
  const rec = st.comps.get(c);
  if (!rec) return 'That component no longer exists';
  if (to && st.subtree([c]).has(to)) return 'A component cannot go inside itself or a component inside it';
  if (rec.mirrorOf) return 'A component in a linked copy stays in it: move it in the component the copy shows (its copies follow)';
  const tc = to ? st.comps.get(to) : null;
  if (tc && (tc.mirrorOf || tc.link)) return 'A component cannot go into a linked copy: put it in the component the copy shows (its copies follow)';
  // every copy inside what moves must not land inside the component it copies
  for (const id of st.subtree([c])) {
    const x = st.comps.get(id);
    if (!x?.link || !to) continue;
    for (let p = to, g = 0; p && g < 128; g++) {
      if (p === x.link) return 'A linked copy cannot go inside the component it copies';
      p = st.comps.get(p)?.parent;
    }
  }
  return null;
}

/**
 * A component moved by m: its placement, the placements of the components inside it, and the sketches,
 * construction planes / axes / points they own. Returns the moved sketch frames (the regenerator keeps its own).
 */
export function moveCompContents(ctx, ids, m) {
  const st = ctx.state;
  const set = st.subtree(ids);
  for (const id of set) { const c = st.comps.get(id); st.comps.set(id, { ...c, m: mulMat(m, c.m) }); }
  const frames = {};
  for (const [fid, owner] of st.owner) {
    if (!owner || !set.has(owner)) continue;
    if (st.sketches.has(fid)) { const s = st.sketches.get(fid); const fr = moveFrame(m, s.frame); st.sketches.set(fid, { ...s, frame: fr }); frames[fid] = fr; }
    if (st.planes.has(fid)) st.planes.set(fid, moveFrame(m, st.planes.get(fid)));
    if (st.axes.has(fid)) st.axes.set(fid, moveAxis(m, st.axes.get(fid)));
    if (st.points.has(fid)) st.points.set(fid, applyPt(m, st.points.get(fid)));
  }
  return frames;
}

/**
 * Copies of components (Move/Copy with Create Copy): a new component for each one in the picked subtrees, named
 * "<name> (1)", "(2)"..., under the same parent, placed by m; each knows the component it was copied from (src: its
 * appearance follows that one's until it has its own, as a body copy's does). Returns old id -> new id.
 */
export function copyComps(ctx, ids, m) {
  const st = ctx.state, f = ctx.f;
  const set = st.subtree(ids);
  const map = new Map();
  const taken = new Set([...st.comps.values()].map((c) => c.name));
  const nameFor = (n) => { let k = 1; while (taken.has(`${n} (${k})`)) k++; const out = `${n} (${k})`; taken.add(out); return out; };
  let k = 0;
  for (const id of set) map.set(id, `${f.id}#${k++}`);
  for (const id of set) {
    const c = st.comps.get(id);
    st.comps.set(map.get(id), { id: map.get(id), name: f.copyNames?.[id] || nameFor(c.name), parent: map.get(c.parent) || c.parent, m: mulMat(m, c.m), src: id });
  }
  return map;
}

/** Remove components (and what is inside them): their bodies and the sketches / construction they own. */
export function removeComps(ctx, ids) {
  const st = ctx.state;
  const set = st.subtree(ids);
  for (const id of compBodies(st, [...set])) { st.removeBody(id); ctx.result.removed.push(id); }
  const dropped = [];
  // the sketches and construction they own go too (reported: the app stops listing them)
  for (const [fid, owner] of st.owner) {
    if (!owner || !set.has(owner)) continue;
    const gone = [st.sketches.delete(fid), st.planes.delete(fid), st.axes.delete(fid), st.points.delete(fid)];
    if (gone.some(Boolean)) dropped.push(fid);
  }
  for (const id of set) st.comps.delete(id);
  return dropped;
}

/** A component's origin planes / axes / point (refs with `comp`), where the component is now. */
export function compOrigin(state, comp, kind, name) {
  const m = compMatrix(state, comp);
  if (kind === 'point') return applyPt(m, [0, 0, 0]);
  if (kind === 'axis') {
    const d = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }[name];
    if (!d) throw new Error('Unknown origin axis');
    return { o: applyPt(m, [0, 0, 0]), d: V.norm(applyDir(m, d)) };
  }
  const base = ORIGIN_FRAMES[name];
  if (!base) throw new Error('Unknown origin plane');
  return moveFrame(m, base);
}

export const COMP_FEATURES = { component, assign };
