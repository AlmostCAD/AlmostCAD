// Linked copies (#88, Copy > Paste of a component): another occurrence of the same component. A component
// has one history (the steps made in it, in the world where its first occurrence, ":1", stands); a linked copy
// (":2", ":3" ...) shows everything in it at a place of its own, and every change to the component shows in every copy.
//
//   the step  { type: 'link', of: <component copied>, n: <its number>, parent?: <component it goes in> }
//             -> component `<step id>#0` = { link: <the component it shows>, n, m }, at the copied one's place.
//
// The copy's contents are mirrors, made again after every step (refreshLinks): for each component inside the one it
// shows a component `<copy>/<id>` (mirrorOf, occ), for each body a body `<copy>/<id>` (mirror: { occ, src, root, T,
// Troot }) moved by T = the copy's placement times the shown component's placement inverted. A mirror is a body like
// any other (picked, measured, crash checked, drawn: its pose and its display mesh chain on its source's). Ids nest: a
// copy inside a component that is copied again gives `<copy>/<inner copy>/<id>`.
//
// Edits work on any copy: what a step does inside a copy is done to the component it shows (pullBack):
// a mirror it changed goes back into its source (its shape moved by T inverted), a body or component it made inside a
// copy goes into the component, a mirror it took away takes its source, a component it moved inside a copy moves in
// the component - and every copy shows it. Moving a copy itself (its own placement changed: Move/Copy, Component
// Drag, a joint, a component it is in moving) moves that copy alone. A copy deleted goes; a component copies show,
// deleted while they remain, stays as their history, hidden (gone), until the last of them goes.
import { transformShape, massProps, bboxOf, bboxDiag } from '../occ.js';
import { IDENTITY, mulMat, invertRigid, isIdentity, chainXform, chainPose, applyDir } from '../xform.js';
import { applyPt, compMatrix, moveCompContents } from './comps.js';

export const LINK_SEP = '/';

const matEq = (a, b, tol = 1e-9) => {
  if (a === b) return true;
  if (!a || !b) return false;
  for (let i = 0; i < 16; i++) if (Math.abs(a[i] - b[i]) > tol) return false;
  return true;
};
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dirBy = (m, d) => (Array.isArray(d) && d.length === 3 ? unit(applyDir(m, d)) : d);
const ptBy = (m, p) => (Array.isArray(p) && p.length === 3 ? applyPt(m, p) : p);

/** Whether a body record is a copy's mirror (a body copied from one carries its record: that is a body of its own). */
export const isMirror = (id, rec) => !!(rec?.mirror && id === `${rec.mirror.occ}${LINK_SEP}${rec.mirror.src}`);

/** The top copy a mirror component or body is in (the `<copy>` of `<copy>/<id>`), or null. */
export function linkOwner(id) {
  const s = String(id ?? '');
  const k = s.indexOf(LINK_SEP);
  return k > 0 ? s.slice(0, k) : null;
}

/** The component whose history a component's contents come from: a copy's link, a mirror's source, chased. */
export function linkRoot(st, id) {
  for (let g = 0; id && g < 64; g++) {
    const c = st.comps.get(id);
    if (!c) return null;
    if (c.mirrorOf) { id = c.mirrorOf; continue; }
    return c.link || id;
  }
  return null;
}

/** A copy's T: where it stands times where the component it shows stands, inverted (identity right after Paste). */
export function linkMatrix(st, occ) {
  const c = st.comps.get(occ);
  if (!c?.link) return IDENTITY.slice();
  return mulMat(c.m || IDENTITY, invertRigid(compMatrix(st, c.link)));
}

/** The occurrences of a component that are shown: itself (unless it is gone) and every copy of it. */
export function occurrencesOf(st, def) {
  const out = [];
  const d = st.comps.get(def);
  if (d && !d.gone) out.push(def);
  for (const c of st.comps.values()) if (c.link === def && !c.mirrorOf) out.push(c.id);
  return out;
}

/** Whether component `inside` is `def`, inside it, or inside a copy of something holding it (a copy in itself). */
function holds(st, inside, def, depth = 0) {
  if (depth > 32) return true;
  for (let c = inside, g = 0; c && g < 128; g++) {
    if (c === def) return true;
    const rec = st.comps.get(c);
    if (!rec) return false;
    if (rec.mirrorOf) return holds(st, rec.mirrorOf, def, depth + 1) || holds(st, rec.parent, def, depth + 1);
    c = rec.parent;
  }
  return false;
}

/**
 * Paste (linked): a copy of component `f.of` (a copy of a copy, or of a component inside one, shows the same
 * component), at the copied one's place, in `f.parent` (default: the component the step belongs to).
 */
export function link(ctx) {
  const f = ctx.f, st = ctx.state;
  if (!f.of || !st.comps.has(f.of)) throw new Error('The component this copy shows no longer exists');
  const def = linkRoot(st, f.of);
  if (!def || !st.comps.has(def)) throw new Error('The component this copy shows no longer exists');
  const parent = f.parent !== undefined ? f.parent : (f.comp || null);
  if (parent && !st.comps.has(parent)) throw new Error('The component this copy goes in no longer exists');
  const pc = parent ? st.comps.get(parent) : null;
  if (pc && (pc.mirrorOf || pc.link)) throw new Error('A copy cannot go inside a linked copy: activate the component that one is a copy of (its copies follow)');
  if (parent && holds(st, parent, def)) throw new Error('A linked copy cannot go inside the component it copies');
  const id = `${f.id}#0`;
  st.comps.set(id, { id, name: st.comps.get(def).name, parent: parent || null, m: (st.comps.get(f.of).m || IDENTITY).slice(), link: def, n: Math.max(2, Math.round(Number(f.n) || 2)) });
}

// ------------------------------------------------------------------ records
/** The points and directions a body record keeps in the world (a member's line, a duct's ends ...), moved by m. */
function placeFields(rec, m, mapId) {
  const out = {};
  if (rec.member) {
    const mb = rec.member;
    out.member = { ...mb, a: ptBy(m, mb.a), b: ptBy(m, mb.b), x: dirBy(m, mb.x), y: dirBy(m, mb.y), z: dirBy(m, mb.z) };
  }
  const meta = rec.meta;
  if (meta && (meta.duct || meta.part?.host)) {
    const nm = { ...meta };
    if (meta.duct) {
      const d = meta.duct;
      nm.duct = { ...d };
      if (d.frame) nm.duct.frame = { ...d.frame, o: ptBy(m, d.frame.o), x: dirBy(m, d.frame.x), y: dirBy(m, d.frame.y), z: dirBy(m, d.frame.z) };
      if (Array.isArray(d.ends)) nm.duct.ends = d.ends.map((e) => ({ ...e, o: ptBy(m, e.o), n: dirBy(m, e.n), x: dirBy(m, e.x) }));
    }
    if (meta.part?.host) {
      const host = mapId(meta.part.host);
      nm.part = { ...meta.part };
      if (host) nm.part.host = host; else delete nm.part.host;
    }
    out.meta = nm;
  }
  if (rec.unfold?.bends3d) {
    const P = (p) => ptBy(m, p);
    out.unfold = { bends3d: rec.unfold.bends3d.map((b) => ({ ...b, start: b.start.map(P), end: b.end.map(P), center: b.center.map(P), ...(b.up ? { up: dirBy(m, b.up) } : {}) })), nS: dirBy(m, rec.unfold.nS), mirrored: true };
  }
  return out;
}

/** The mirror of a body in a copy: its source moved by T, in the copy's component, riding on what rides in the copy. */
function mirrorRecord(src, T, mid, occ, comp, mapId) {
  const shape = isIdentity(T, 1e-12) ? src.shape.clone() : transformShape(src.shape, T);
  const out = {
    ...src, id: mid, shape,
    xform: chainXform(src, T, shape), pose: chainPose(src, T, shape),
    comp, ...placeFields(src, T, mapId),
    mirror: { occ, src: src.id, root: src.mirror ? src.mirror.root : src.id, T: T.slice(), Troot: src.mirror ? mulMat(T, src.mirror.Troot) : T.slice(), from: src },
  };
  delete out.gone;
  delete out.flatExact;
  if (!src.unfold) delete out.unfold;
  const a = src.anchor ? mapId(src.anchor) : null;
  if (a) out.anchor = a; else delete out.anchor;
  return out;
}

// ------------------------------------------------------------------ the copies, made again
/** Copies in the order they are made: a copy of a component holding another copy comes after that one. */
function linkOrder(st) {
  const links = [...st.comps.values()].filter((c) => c.link && !c.mirrorOf);
  const inside = new Map();
  for (const c of links) {
    const set = st.subtree([c.link]);
    inside.set(c.id, links.filter((o) => o.id !== c.id && set.has(o.id)).map((o) => o.id));
  }
  const out = [], mark = new Map();
  const visit = (id) => {
    if (mark.get(id) === 2) return true;
    if (mark.get(id) === 1) return false; // a loop (refused when pasted): never made
    mark.set(id, 1);
    for (const d of inside.get(id) || []) if (!visit(d)) return false;
    mark.set(id, 2);
    out.push(id);
    return true;
  };
  for (const c of links) visit(c.id);
  return out;
}

/**
 * Every copy shows its component as it stands after this step: the mirror components and bodies made, kept (the
 * same source record at the same place) or dropped; what changed goes in the step's result.
 */
export function refreshLinks(ctx) {
  const st = ctx.state, res = ctx.result;
  const hadBodies = [...st.bodies.values()].filter((r) => isMirror(r.id, r)).map((r) => r.id);
  const hadComps = [...st.comps.values()].filter((c) => c.mirrorOf).map((c) => c.id);
  if (!hadBodies.length && !hadComps.length && ![...st.comps.values()].some((c) => c.link)) return;
  const keepBodies = new Set(), keepComps = new Set();
  const created = new Set(res.created), modified = new Set(res.modified), removed = new Set(res.removed);
  for (const occ of linkOrder(st)) {
    const o = st.comps.get(occ);
    const def = st.comps.get(o.link);
    if (!def) continue;
    if (o.name !== def.name) st.comps.set(occ, { ...o, name: def.name });
    // a copy inside a component kept only as its copies' history is hidden with it: so is what it shows
    const hidden = !!o.gone;
    const T = linkMatrix(st, occ);
    const set = st.subtree([def.id]);
    const cid = (c) => (c === def.id ? occ : `${occ}${LINK_SEP}${c}`);
    for (const c of set) {
      if (c === def.id) continue;
      const src = st.comps.get(c);
      const id = cid(c);
      const rides = src.rides && set.has(src.rides) ? cid(src.rides) : undefined;
      const next = { id, name: src.name, parent: src.parent ? cid(src.parent) : occ, m: mulMat(T, src.m || IDENTITY), mirrorOf: c, occ, ...(src.link ? { n: src.n } : {}), ...(rides ? { rides } : {}), ...(hidden ? { gone: true } : {}) };
      const have = st.comps.get(id);
      if (!have || !matEq(have.m, next.m) || have.parent !== next.parent || have.name !== next.name || have.rides !== next.rides || have.n !== next.n || !!have.gone !== hidden) st.comps.set(id, next);
      keepComps.add(id);
    }
    const ids = [];
    for (const [id, rec] of st.bodies) if (rec.comp && set.has(rec.comp)) ids.push(id);
    const inSet = new Set(ids);
    const mapId = (id) => (inSet.has(id) ? `${occ}${LINK_SEP}${id}` : null);
    for (const id of ids) {
      const src = st.bodies.get(id);
      const mid = `${occ}${LINK_SEP}${id}`;
      const have = st.bodies.get(mid);
      keepBodies.add(mid);
      if (isMirror(mid, have) && have.mirror.from === src && matEq(have.mirror.T, T) && have.comp === cid(src.comp) && !!have.gone === hidden) continue;
      const rec = mirrorRecord(src, T, mid, occ, cid(src.comp), mapId);
      if (hidden) rec.gone = true;
      st.setBody(mid, rec);
      if (have) modified.add(mid); else created.add(mid);
    }
  }
  for (const id of hadBodies) if (!keepBodies.has(id) && st.bodies.has(id)) { st.removeBody(id); removed.add(id); }
  for (const id of hadComps) if (!keepComps.has(id)) st.comps.delete(id);
  for (const id of removed) { created.delete(id); modified.delete(id); }
  res.created = [...created];
  res.modified = [...modified].filter((id) => !created.has(id));
  res.removed = [...removed].filter((id) => !st.bodies.has(id));
}

// ------------------------------------------------------------------ edits on a copy
/**
 * What a step did inside a copy, done to the component it shows (before the copies are made again): a mirror it
 * changed, a body or component it made in the copy, a mirror it took away, a component it moved inside the copy. A
 * copy whose own placement changed in the step (moved, jointed, carried) changed nothing in its component.
 */
export function pullBack(ctx) {
  const st = ctx.state, prev = ctx.prev, res = ctx.result;
  const occs = [...prev.comps.values()].filter((c) => c.link && !c.mirrorOf).map((c) => c.id);
  if (!occs.length) return;
  const unmoved = new Set(occs.filter((o) => st.comps.has(o) && matEq(prev.comps.get(o).m, st.comps.get(o).m)));
  if (!unmoved.size) return;
  /** The copy (standing, unmoved) an id of a mirror inside it names, or null. */
  const ownerOf = (id) => { const o = linkOwner(id); return o && unmoved.has(o) ? o : null; };
  /** An id in copy `o`, as the component it shows names it (the copy itself: that component). */
  const inDef = (o, x) => {
    if (x == null) return x;
    if (x === o) return st.comps.get(o).link;
    const p = `${o}${LINK_SEP}`;
    return String(x).startsWith(p) ? String(x).slice(p.length) : x;
  };
  const Tinv = (o) => invertRigid(linkMatrix(st, o));

  // components made in this step inside a copy (New Component in it, Create Components from Bodies of its bodies, a
  // Create Copy of a component in it) go into the component it shows
  const madeIn = new Map();
  const copyOf = (c) => {
    for (let id = c, g = 0; id && g < 128; g++) {
      if (madeIn.has(id)) return madeIn.get(id);
      if (unmoved.has(id)) return id;
      const o = ownerOf(id);
      if (o) return o;
      if (prev.comps.has(id)) return null; // a component that stood before: inside a copy only by the cases above
      id = st.comps.get(id)?.parent;
    }
    return null;
  };
  for (let grew = true; grew;) {
    grew = false;
    for (const c of st.comps.values()) {
      if (prev.comps.has(c.id) || madeIn.has(c.id) || c.mirrorOf || c.link || !c.parent) continue;
      const o = copyOf(c.parent);
      if (o) { madeIn.set(c.id, o); grew = true; }
    }
  }
  for (const [id, o] of madeIn) {
    const c = st.comps.get(id);
    st.comps.set(id, { ...c, parent: madeIn.has(c.parent) ? c.parent : inDef(o, c.parent), m: mulMat(Tinv(o), c.m || IDENTITY), ...(c.src ? { src: inDef(o, c.src) } : {}) });
  }
  // where a body's component (after this step) puts it: a copy it is inside (made in it, or a mirror component)
  const bodyCopy = (comp) => (comp ? copyOf(comp) : null);
  const compIn = (o, comp) => (madeIn.has(comp) ? comp : inDef(o, comp));

  // components moved inside a copy (a component in it, not the copy itself): moved in the component
  const movedIn = [...st.comps.values()].filter((c) => c.mirrorOf && prev.comps.has(c.id) && ownerOf(c.id) && !matEq(prev.comps.get(c.id).m, c.m));
  const movedSet = new Set(movedIn.map((c) => c.id));
  // the move each moved component's bodies took, as the component sees it: a placement (their pose), not modelling
  const placedBy = new Map();
  for (const c of movedIn) {
    if (movedSet.has(c.parent)) continue; // its parent's move takes it along
    const o = ownerOf(c.id);
    const T = linkMatrix(st, o);
    const delta = mulMat(c.m, invertRigid(prev.comps.get(c.id).m));
    if (!st.comps.has(c.mirrorOf)) continue;
    const dsrc = mulMat(mulMat(invertRigid(T), delta), T);
    const set = st.subtree([c.mirrorOf]);
    for (const [bid, rec] of st.bodies) if (rec.comp && set.has(rec.comp)) placedBy.set(bid, dsrc);
    const frames = moveCompContents(ctx, [c.mirrorOf], dsrc);
    res.frames = { ...(res.frames || {}), ...frames };
  }

  // bodies: one version of a body of a component per step. The same change made on two copies (a hole drilled through
  // a row of them, the same place on each) or on a copy and its component is made once; two that differ are refused.
  // the copies whose contents this step changed (Paste New cannot make such a change again: it was made where the
  // copy stood)
  const through = new Set();
  const claimed = new Map();
  const claim = (target, from, shape) => {
    const c = claimed.get(target);
    if (!c) { claimed.set(target, { from, shape }); return true; }
    if (c.from === from || sameVersion(c.shape, shape)) return false;
    throw new Error(CONFLICT);
  };
  /** A body record (made or changed in copy o) as it is in the component: moved by T inverted, ids its own. */
  const backInto = (o, rec, srcRec = null) => {
    const T1 = Tinv(o);
    const map = (x) => inDef(o, x);
    const out = { ...(srcRec || {}), ...rec, shape: transformShape(rec.shape, T1), ...placeFields(rec, T1, map) };
    delete out.mirror; delete out.xform; delete out.flatExact;
    // the part's pose stays its source's (a body changed: refreshPoses takes it from there); a made body has none; a
    // body whose component moved inside the copy was placed: its pose and display chain on the source's
    const placed = srcRec ? placedBy.get(srcRec.id) : null;
    if (placed) { out.pose = chainPose(srcRec, placed, out.shape); out.xform = chainXform(srcRec, placed, out.shape); }
    else if (srcRec?.pose) out.pose = srcRec.pose; else delete out.pose;
    if (srcRec?.unfold) out.unfold = srcRec.unfold; else delete out.unfold;
    if (srcRec?.gone) out.gone = true;
    out.comp = rec.comp ? compIn(o, rec.comp) : (srcRec?.comp ?? null);
    const a = rec.anchor ? map(rec.anchor) : null;
    if (a) out.anchor = a; else delete out.anchor;
    if (srcRec) out.id = srcRec.id;
    return out;
  };
  /** An id for a body made in copy o, in the component: the copy's own id without the copy (its mirror in the copy is
   *  then the id the step made), another when that is taken. */
  const freeId = (o, id) => {
    const want = String(id).startsWith(`${o}${LINK_SEP}`) ? inDef(o, id) : id;
    if (want === id) return id;
    let out = want;
    for (let k = 2; (st.bodies.has(out) || prev.bodies.has(out)) && k < 1000; k++) out = `${want}~${k}`;
    return out;
  };
  /** A body (not a mirror) standing in a copy, down into the component that copy shows (through copies inside copies). */
  const intoDef = (id0, rec) => {
    let id = id0;
    for (let g = 0, o = bodyCopy(rec.comp); o && g < 32; g++, o = bodyCopy(rec.comp)) {
      through.add(o);
      const nid = freeId(o, id);
      rec = backInto(o, rec);
      if (nid !== id) { st.removeBody(id); rec.id = nid; id = nid; }
      st.setBody(id, rec);
    }
    return id;
  };
  // what the step changed itself: its own version (a mirror's version is what it was changed to, its source's is
  // claimed when the change is taken back into it)
  for (const id of new Set(res.modified)) { const r = st.bodies.get(id); if (r) claim(id, id, r.shape); }
  for (const id of new Set(res.removed)) if (!st.bodies.has(id) && prev.bodies.has(id) && !isMirror(id, prev.bodies.get(id))) claim(id, id, GONE);
  // changed mirrors back into their sources (a source that is itself a mirror of a copy inside the component: back
  // once more, through that copy); what each was before the step says it was a mirror (a builder may have made its
  // record anew, without the mirror's own fields)
  const queue = [];
  for (const id of new Set(res.modified)) {
    const rec = st.bodies.get(id);
    if (!rec) continue;
    const was = prev.bodies.get(id);
    if (isMirror(id, was)) { const o = ownerOf(id); if (o) queue.push({ id, rec, o, src: was.mirror.src }); continue; }
    // a body put into a copy (Move to Component into it, or a component made in it took it) goes into the component
    if (bodyCopy(rec.comp)) intoDef(id, rec);
  }
  while (queue.length) {
    const { id, rec, o, src: srcId } = queue.shift();
    const srcRec = st.bodies.get(srcId);
    if (!srcRec) { if (claimed.has(srcId)) throw new Error(CONFLICT); continue; }
    const back = backInto(o, rec, srcRec);
    if (!claim(srcId, id, back.shape)) continue; // made the same already (on another copy, or on the component itself)
    through.add(o);
    st.setBody(srcId, back);
    if (!res.modified.includes(srcId)) res.modified.push(srcId);
    const srcWas = prev.bodies.get(srcId);
    if (isMirror(srcId, srcWas)) { const o2 = ownerOf(srcId); if (o2) queue.push({ id: srcId, rec: back, o: o2, src: srcWas.mirror.src }); }
  }
  // bodies made in a copy (a piece cut off a mirror, a body made with the copy active, a body copied off a mirror: it
  // carries the mirror's record, and is a body of its own) go into the component; a body the step made without saying
  // so (a join that came out in two pieces) too
  for (const id of st.bodies.keys()) if (!prev.bodies.has(id) && !res.created.includes(id) && !res.modified.includes(id)) res.created.push(id);
  const renamed = new Map();
  for (const id of new Set(res.created)) {
    let rec = st.bodies.get(id);
    if (!rec || isMirror(id, rec)) continue;
    if (rec.mirror) { rec = { ...rec }; delete rec.mirror; st.setBody(id, rec); }
    if (!bodyCopy(rec.comp)) continue;
    const nid = intoDef(id, rec);
    if (nid !== id) renamed.set(id, nid);
  }
  if (renamed.size) res.created = res.created.map((id) => renamed.get(id) || id);
  // mirrors taken away (a Combine's tool, Remove): their sources go
  for (const id of new Set(res.removed)) {
    if (st.bodies.has(id)) continue;
    const was = prev.bodies.get(id);
    if (!ownerOf(id) || !isMirror(id, was)) continue; // a copy deleted or moved: its mirrors were its own
    let src = was.mirror.src;
    for (let g = 0; src && g < 32; g++) {
      const sw = prev.bodies.get(src);
      if (!sw) break;
      if (claim(src, id, GONE) && st.bodies.has(src)) { st.removeBody(src); through.add(ownerOf(id)); if (!res.removed.includes(src)) res.removed.push(src); }
      src = isMirror(src, sw) && ownerOf(src) ? sw.mirror.src : null;
    }
  }
  for (const o of madeIn.values()) through.add(o);
  for (const c of movedIn) through.add(ownerOf(c.id));
  through.delete(null);
  if (through.size) res.through = [...through];
}

const CONFLICT = 'This step changes a component and its linked copy (or two copies of one component) at once, each its own way: change one of them in a step of its own';
const GONE = Symbol('gone');
/** Two versions of one body the same: its volume, centre of mass and box (a hole drilled at another place on each copy
 *  moves the centre). A body taken away is the same only as another taken away. */
function sameVersion(a, b) {
  if (a === b) return true;
  if (a === GONE || b === GONE || !a || !b) return false;
  try {
    const pa = massProps(a), pb = massProps(b);
    const ba = bboxOf(a), bb = bboxOf(b);
    const tol = 1e-6 * Math.max(1, bboxDiag(ba));
    if (Math.abs(pa.volume - pb.volume) > 1e-6 * Math.max(1, Math.abs(pa.volume))) return false;
    const ca = [...pa.center], cb = [...pb.center];
    if (Math.hypot(ca[0] - cb[0], ca[1] - cb[1], ca[2] - cb[2]) > tol) return false;
    for (let i = 0; i < 3; i++) if (Math.abs(ba.min[i] - bb.min[i]) > tol || Math.abs(ba.max[i] - bb.max[i]) > tol) return false;
    return true;
  } catch { return false; }
}

// ------------------------------------------------------------------ Delete Component
/**
 * What Delete Component takes, with copies about: a copy goes (with what was made in it, its own); a component inside a
 * copy goes from the component it shows (every copy); a component that copies elsewhere still show stays, hidden, as
 * their history. -> { remove: [ids to delete], ghost: [ids to hide] }.
 */
export function linkRemovals(st, ids) {
  const out = new Set();
  for (const id of ids) {
    let c = st.comps.get(id);
    if (!c) continue;
    let s = id;
    for (let g = 0; c?.mirrorOf && g < 32; g++) { s = c.mirrorOf; c = st.comps.get(s); }
    if (c) out.add(s);
  }
  const set = st.subtree([...out]);
  const ghost = new Set();
  for (const c of st.comps.values()) if (c.link && !c.mirrorOf && !set.has(c.id) && set.has(c.link)) ghost.add(c.link);
  // what a kept component holds stays with it
  const kept = st.subtree([...ghost]);
  return { remove: [...out].filter((id) => !kept.has(id)), ghost: [...ghost] };
}

/** Hide components kept as copies' history (out of the design's lists; their copies still show them). */
export function ghostComps(ctx, ids) {
  const st = ctx.state;
  const set = st.subtree(ids);
  for (const id of set) {
    const c = st.comps.get(id);
    if (c && !c.mirrorOf) st.comps.set(id, { ...c, gone: true, ...(ids.includes(id) ? { parent: null } : {}) });
  }
  for (const [id, rec] of st.bodies) {
    if (!rec.comp || !set.has(rec.comp) || rec.gone) continue;
    st.setBody(id, { ...rec, gone: true });
    if (!ctx.result.removed.includes(id)) ctx.result.removed.push(id);
  }
  // their sketches and construction leave the browser with them
  const dropped = [];
  for (const [fid, owner] of st.owner) if (owner && set.has(owner) && (st.sketches.has(fid) || st.planes.has(fid) || st.axes.has(fid) || st.points.has(fid))) dropped.push(fid);
  return dropped;
}

/** Hidden components no copy shows any more (their last copy went): ids, to delete for good. */
export function orphanGhosts(st) {
  const out = [];
  for (const c of st.comps.values()) {
    if (!c.gone || c.mirrorOf || st.comps.get(c.parent)?.gone) continue;
    if (!occurrencesOf(st, c.id).length) out.push(c.id);
  }
  return out;
}

export const LINK_FEATURES = { link };
