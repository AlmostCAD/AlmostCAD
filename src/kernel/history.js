// A timeline that survives edits (0.103.0): every face of a body has a NAME made from how it was made, not from where
// it is - "<feature id>.<role>" ("extrude_ab12.s.l3": the side Extrude1 made from sketch line 3; "extrude_ab12.end":
// its end cap). A pick stores the name of its face (or of the two faces its edge joins) beside its signature, so after
// an edit the same step finds the same face again however far it moved, grew or was split; a pick whose face is truly
// gone is known to be gone instead of landing on the nearest look-alike (the old guess: a fillet that jumped to the
// other hole).
//
// The names follow OpenCascade's own history, the idea of occt-wasm's EvolutionData (research pick 6) on the classes the
// shipped replicad-opencascadejs already binds: while a step is built, every boolean (replicad's fuse / cut / intersect,
// replaced here by exact copies that keep their builder long enough to ask it), every unify (simplify), every rigid copy
// (a move, a pattern copy) and the makers that name their faces (prism, revolution, fillet, chamfer, shell, draft) are
// written in a journal: which face of the result came from which face of the inputs (Modified / Generated / the same
// face). At the end of the step each face of each changed body is traced back through the journal to a named face (a
// face of a body before the step, or of a tool the step named) and takes its name. A face split in pieces gives every
// piece the name (the pick takes the piece nearest where it was picked); faces merged into one keep the oldest name and
// the others become aliases of it. Faces whose making nobody named (a STEP import, a duct fitting, the cutters of a
// relief) are '?' : a pick on them is found by its shape, exactly as before.
//
// Nothing of OpenCascade is saved: names are strings of feature ids, sketch curve ids and roles (law 3), worked out again
// on every rebuild. Another kernel fills the same journal from its own history (occt-wasm EvolutionData, SMLib's tracing)
// or names nothing (then every pick is found by shape, as before 0.103.0).

const HMAX = 2147483647;
export const WEAK = '?';
let R = null;
let J = null;   // the journal of the step being built (null: nothing is recorded - previews, tests)

/** The journal of the step being built, or null. */
export const journal = () => J;

/** Start recording the step `fid` (its bodies before: `prev`, a State). */
export function beginJournal(fid, prev) {
  if (J) J.free();
  J = new Journal(fid, prev);
  return J;
}
/** Stop recording: the journal (the caller names the bodies, then frees it), or null. */
export function endJournal() { const j = J; J = null; return j; }

// ------------------------------------------------------------------ faces of a raw shape
const hashOf = (s) => R.getOC().ReplicadShapeHasher.HashCode(s, HMAX);

/**
 * The faces of a raw shape in replicad's order (shape.faces: first occurrence, each once) with a lookup by face:
 * { list: [TopoDS_Face], index(face) -> i | -1, free() }. Hash buckets keep it linear (replicad's own list compares
 * every face with every other).
 */
export function faceIndex(raw, kind = 'FACE') {
  const oc = R.getOC();
  const list = [], by = new Map();
  const ex = new oc.TopExp_Explorer(raw, oc.TopAbs_ShapeEnum[`TopAbs_${kind}`], oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
  try {
    while (ex.More()) {
      const f = ex.Current();
      const h = hashOf(f);
      let b = by.get(h);
      if (!b) by.set(h, (b = []));
      if (b.some((i) => list[i].IsSame(f))) f.delete();
      else { b.push(list.length); list.push(f); }
      ex.Next();
    }
  } finally { ex.delete(); }
  const index = (f) => {
    const b = by.get(hashOf(f));
    if (!b) return -1;
    for (const i of b) if (list[i].IsSame(f)) return i;
    return -1;
  };
  return { list, index, free: () => { for (const f of list) f.delete(); list.length = 0; } };
}

/** Each shape of an OCCT list (Modified / Generated hand over a copy of theirs) given to fn, then freed with the list. */
function eachOf(l, fn) {
  try {
    while (l.Size() > 0) { const s = l.First(); try { fn(s); } finally { s.delete(); } l.RemoveFirst(); }
  } finally { l.delete(); }
}

// ------------------------------------------------------------------ the journal
/**
 * Nodes: { name } a named face; { parents: [node] } a face made from others (split, trimmed, merged); { gen: { role,
 * a, b } } a face made from the edge between faces a and b (a fillet, a chamfer); { off: { role, of } } a face made
 * from another (a shell's inside); { copy: node, prefix } the same face of a rigid copy; {} a face nobody named.
 */
class Journal {
  constructor(fid, prev) {
    this.fid = fid;
    this.prev = prev;
    this.table = new Map();      // face hash -> [{ f (owned TopoDS_Face), n (node) }]
    this.copies = new Map();     // a rigid copy (its replicad shape and its raw shape) -> { src (raw), prefix }
    this.adopted = new Set();    // bodies before the step whose faces are in the table
    this.bodyRaw = null;         // raw shape of each body before the step -> its record
    this.alias = {};
    this.ms = 0;
  }

  /** The node of a face seen before (a boolean's input or result, a named tool's face), or null. */
  nodeOf(f) {
    const b = this.table.get(hashOf(f));
    if (!b) return null;
    for (const e of b) if (e.f.IsSame(f)) return e.n;
    return null;
  }
  /** Keep a face (owned: freed with the journal) with its node; a face already there keeps the node it has. */
  put(f, n) {
    const h = hashOf(f);
    let b = this.table.get(h);
    if (!b) this.table.set(h, (b = []));
    for (const e of b) if (e.f.IsSame(f)) { f.delete(); return e.n; }
    b.push({ f, n });
    return n;
  }

  /** A body before the step whose raw shape this is (or null): its faces go in the table with their names. */
  adopt(raw) {
    if (!this.bodyRaw) {
      this.bodyRaw = new Map();
      for (const rec of this.prev?.bodies.values() || []) {
        if (!rec?.shape?.wrapped || !rec.nm || rec.nm.shape !== rec.shape) continue;
        this.bodyRaw.set(rec.shape.wrapped, rec);
      }
    }
    let rec = this.bodyRaw.get(raw) || null;
    if (!rec) {
      // a clone of a body's shape (a new handle on the same shape)
      const h = hashOf(raw);
      if (!this._bodyHash) {
        this._bodyHash = new Map();
        for (const r of this.bodyRaw.values()) { const k = hashOf(r.shape.wrapped); if (!this._bodyHash.has(k)) this._bodyHash.set(k, []); this._bodyHash.get(k).push(r); }
      }
      rec = (this._bodyHash.get(h) || []).find((r) => r.shape.wrapped.IsSame(raw)) || null;
    }
    if (rec && !this.adopted.has(rec)) {
      this.adopted.add(rec);
      const fi = faceIndex(rec.shape.wrapped);
      fi.list.forEach((f, i) => {
        const nm = rec.nm.faces[i];
        const n = this.put(f, nm && nm !== WEAK ? { name: nm } : {});
        if (nm && nm !== WEAK && !n.name && !n.parents && !n.gen && !n.copy && !n.off) n.name = nm;
      });
      fi.list.length = 0;
      Object.assign(this.alias, rec.nm.alias || {});
      return true;
    }
    // a rigid copy made in this step: its faces are the copied shape's, by place
    const cp = this.copies.get(raw);
    if (cp && !cp.done) {
      cp.done = true;
      this.adopt(cp.src);
      const src = faceIndex(cp.src), dst = faceIndex(raw);
      try {
        if (src.list.length === dst.list.length) {
          dst.list.forEach((f, i) => {
            const sn = this.nodeOf(src.list[i]);
            this.put(f, sn ? { copy: sn, prefix: cp.prefix } : {});
          });
          dst.list.length = 0;
        }
      } finally { src.free(); dst.free(); }
      return true;
    }
    return false;
  }

  /** The nodes of a raw shape's faces (adopting a body or a copy first); faces never seen get a node of their own. */
  nodesOf(raw) {
    this.adopt(raw);
    const fi = faceIndex(raw);
    const out = fi.list.map((f) => this.nodeOf(f));
    fi.list.forEach((f, i) => { if (!out[i]) out[i] = this.put(f, {}); else f.delete(); });
    fi.list.length = 0;
    return out;
  }

  /**
   * A result made from inputs by an operation with OpenCascade history (a boolean, a fillet...): every face of the
   * result is the same face as an input's, or one an input face was Modified into; `extra(outIndex, outList)` names the
   * faces made anew (a fillet's round). Inputs: raw shapes; the builder answers Modified for raw faces.
   */
  record(builder, inputs, outRaw, extra = null) {
    const t0 = performance.now();
    const out = faceIndex(outRaw);
    try {
      const own = new Array(out.list.length).fill(null);
      const parents = out.list.map(() => []);
      for (const S of inputs) {
        if (!S) continue;
        this.adopt(S);
        const fi = faceIndex(S);
        for (const g of fi.list) {
          let gn = this.nodeOf(g), keep = false;
          if (!gn) { gn = {}; keep = true; }
          const k = out.index(g);
          if (k >= 0) { if (!own[k]) own[k] = gn; }
          else {
            let mod = null;
            try { mod = builder.Modified(g); } catch { mod = null; }
            if (mod) eachOf(mod, (m) => { const j = out.index(m); if (j >= 0 && !parents[j].includes(gn)) parents[j].push(gn); });
          }
          if (keep) this.put(g, gn); else g.delete();
        }
        fi.list.length = 0;
      }
      const made = (extra && extra(out, own, parents)) || [];
      out.list.forEach((f, k) => {
        if (own[k]) { f.delete(); return; }
        this.put(f, parents[k].length ? { parents: parents[k] } : (made[k] || {}));
      });
      out.list.length = 0;
    } finally { out.free(); this.ms += performance.now() - t0; }
  }

  /**
   * A unify (replicad's simplify, sheet metal's tidy): no history is bound for it, so the faces it merged are found by
   * their surface - an input face that is gone from the result lies on the same surface as the result face that took
   * it in, and touches it.
   */
  unify(inRaw, outRaw) {
    const t0 = performance.now();
    this.adopt(inRaw);
    const inn = faceIndex(inRaw), out = faceIndex(outRaw);
    try {
      const kept = new Array(out.list.length).fill(false);
      const gone = [];
      for (const g of inn.list) { const k = out.index(g); if (k >= 0) kept[k] = true; else gone.push(g); }
      out.list.forEach((f, k) => {
        if (kept[k] || this.nodeOf(f)) return;
        const ps = [];
        if (gone.length) {
          const sf = surfaceOf(f);
          for (const g of gone) { const gn = this.nodeOf(g); if (gn && !ps.includes(gn) && sameSurface(sf, surfaceOf(g)) && touching(g, f)) ps.push(gn); }
        }
        this.put(f, ps.length ? { parents: ps } : {});
        out.list[k] = null;
      });
    } finally {
      inn.free();
      for (const f of out.list) f?.delete();
      out.list.length = 0;
      this.ms += performance.now() - t0;
    }
  }

  /** A rigid copy (a move, a pattern's copy, a cleaned copy): its faces are the source's, by place. */
  copy(outShape, srcShape, prefix = null) {
    const e = { src: srcShape.wrapped ?? srcShape, prefix };
    this.copies.set(outShape, e);
    if (outShape.wrapped) this.copies.set(outShape.wrapped, e);
  }

  /** Name the faces of a tool shape: names[i] for its face i (null: none). */
  nameFaces(raw, names) {
    const fi = faceIndex(raw);
    fi.list.forEach((f, i) => {
      const nm = names[i];
      const n = this.nodeOf(f);
      if (n) { if (nm && !n.name && !n.parents && !n.gen && !n.copy && !n.off) n.name = nm; f.delete(); }
      else this.put(f, nm ? { name: nm } : {});
    });
    fi.list.length = 0;
  }
  /** Name one face (raw) of a tool. */
  nameFace(f, nm) {
    if (!nm) return;
    const n = this.nodeOf(f);
    if (n) { if (!n.name && !n.parents && !n.gen && !n.copy && !n.off) n.name = nm; return; }
    this.put(R.downcast(f), { name: nm });
  }

  /** A node's name (memoized): its own, else made from where it came from. */
  nameOf(n, depth = 0) {
    if (!n) return WEAK;
    if (n.memo !== undefined) return n.memo;
    if (depth > 400) return WEAK;
    let out = WEAK;
    if (n.name) out = n.name;
    else if (n.copy) {
      const s = this.nameOf(n.copy, depth + 1);
      out = s === WEAK ? WEAK : n.prefix ? `${this.fid}.${n.prefix}(${s})` : s;
    } else if (n.gen) {
      const a = this.nameOf(n.gen.a, depth + 1), b = this.nameOf(n.gen.b, depth + 1);
      out = a === WEAK || b === WEAK ? WEAK : `${this.fid}.${n.gen.role}(${pairName(a, b)})`;
    } else if (n.off) {
      const s = this.nameOf(n.off.of, depth + 1);
      out = s === WEAK ? WEAK : `${this.fid}.${n.off.role}(${s})`;
    } else if (n.parents?.length) {
      const names = [...new Set(n.parents.map((p) => this.nameOf(p, depth + 1)))].filter((x) => x !== WEAK);
      if (names.length) {
        // merged faces keep the oldest name (one from before this step), the others become its aliases
        const mine = `${this.fid}.`;
        names.sort((a, b) => (a.startsWith(mine) - b.startsWith(mine)) || (a.length - b.length) || (a < b ? -1 : a > b ? 1 : 0));
        out = names[0];
        for (const o of names.slice(1)) this.alias[o] = out;
      }
    }
    n.memo = out;
    return out;
  }

  /** The names of a body's faces after the step: { faces, alias } (faces never seen in the journal are '?'). */
  namesFor(shape, prevNm = null) {
    const raw = shape.wrapped;
    // a body moved or copied whole: its source's names by place
    const cp = this.copies.get(shape) || this.copies.get(raw);
    if (cp && prevNm && prevNm.shape?.wrapped === cp.src && !cp.prefix) return { faces: prevNm.faces.slice(), alias: { ...(prevNm.alias || {}) } };
    this.adopt(raw);
    const fi = faceIndex(raw);
    try {
      const faces = fi.list.map((f) => this.nameOf(this.nodeOf(f)));
      return { faces, alias: aliasesFor(faces, { ...(prevNm?.alias || {}), ...this.alias }) };
    } finally { fi.free(); }
  }

  free() {
    for (const b of this.table.values()) for (const e of b) { try { e.f.delete(); } catch { /* */ } }
    this.table.clear();
    this.copies.clear();
  }
}

/** The aliases a body keeps: those that lead to one of its own names (at most 200). */
function aliasesFor(faces, alias) {
  const have = new Set(faces);
  const out = {};
  let n = 0;
  for (const [k, v] of Object.entries(alias)) {
    let t = v, hop = 0;
    while (!have.has(t) && alias[t] && hop++ < 8) t = alias[t];
    if (have.has(t) && !have.has(k)) { out[k] = t; if (++n >= 200) break; }
  }
  return out;
}

/** The name of the edge between faces a and b: the two names in order, '|' between. */
export const pairName = (a, b) => (a <= b ? `${a}|${b}` : `${b}|${a}`);

// ------------------------------------------------------------------ surfaces (for unify)
function surfaceOf(raw) {
  // the wrapper gets a handle of its own and is deleted here: wrapping `raw` itself would hand it to replicad's
  // FinalizationRegistry, which deletes it again when the wrapper is collected ("TopoDS_Shape instance already deleted")
  let f = null;
  try {
    f = new R.Face(R.downcast(raw));
    const t = f.geomType;
    const out = { t };
    if (t === 'PLANE') {
      const c = f.center, n = f.normalAt();
      out.c = [c.x, c.y, c.z]; out.n = [n.x, n.y, n.z];
      c.delete?.(); n.delete?.();
    }
    return out;
  } catch { return { t: 'X' }; } finally { try { f?.delete(); } catch { /* */ } }
}
function sameSurface(a, b) {
  if (a.t !== b.t || a.t === 'X') return false;
  if (a.t !== 'PLANE') return true;   // (a same-type neighbour that touches: unify merges only same-domain faces)
  const l = Math.hypot(...a.n) * Math.hypot(...b.n) || 1;
  const d = (a.n[0] * b.n[0] + a.n[1] * b.n[1] + a.n[2] * b.n[2]) / l;
  if (Math.abs(d) < 1 - 1e-7) return false;
  const nl = Math.hypot(...a.n) || 1;
  return Math.abs(((b.c[0] - a.c[0]) * a.n[0] + (b.c[1] - a.c[1]) * a.n[1] + (b.c[2] - a.c[2]) * a.n[2]) / nl) < 1e-6;
}
function touching(a, b) {
  const oc = R.getOC();
  let d = null;
  try {
    d = new oc.BRepExtrema_DistShapeShape(a, b);
    return d.IsDone() && d.Value() < 1e-6;
  } catch { return false; } finally { d?.delete(); }
}

// ------------------------------------------------------------------ exact copies of replicad's operations, recorded
/**
 * replicad's fuse / cut / intersect / simplify, made the same way (BRepAlgoAPI_Fuse / Cut / Common, Build, the same
 * SimplifyResult; ShapeUpgrade_UnifySameDomain) so every shape comes out exactly as before, but asked for their history
 * before their builder goes when a step is being recorded. Installed once, when the geometry engine starts.
 */
export function installNaming(replicad) {
  R = replicad;
  const P3 = R._3DShape.prototype, PS = R.Shape.prototype;
  if (P3.__named) return;
  const glue = (b, optimisation) => {
    const oc = R.getOC();
    if (optimisation === 'commonFace') b.SetGlue(oc.BOPAlgo_GlueEnum.BOPAlgo_GlueShift);
    if (optimisation === 'sameFace') b.SetGlue(oc.BOPAlgo_GlueEnum.BOPAlgo_GlueFull);
  };
  const unwrap = (s) => s?.wrapped ?? s;
  const bool = (Op, a, b, { optimisation = 'none', simplify = true, obb = false } = {}, common = false) => {
    const oc = R.getOC();
    const A = unwrap(a), B = unwrap(b);
    const builder = new oc[Op](A, B);
    try {
      if (!common) glue(builder, optimisation);
      // (0.113.0) oriented boxes to sort out which faces can meet: the same result, much sooner on a tool of hundreds
      // of faces winding round a body (a modeled thread)
      if (obb) builder.SetUseOBB(true);
      builder.Build();
      if (simplify) builder.SimplifyResult(true, true, 0.001);
      const raw = builder.Shape();
      if (J) { try { J.record(builder, [A, B], raw); } catch (e) { console.warn('[naming]', e); } }
      return raw;
    } finally { builder.delete(); }
  };
  P3.fuse = function fuse(other, options = {}) {
    const s = R.cast(bool('BRepAlgoAPI_Fuse', this, other, options));
    if (!R.isShape3D(s)) throw new Error('Could not fuse as a 3d shape');
    return s;
  };
  P3.cut = function cut(tool, options = {}) {
    const s = R.cast(bool('BRepAlgoAPI_Cut', this, tool, options));
    if (!R.isShape3D(s)) throw new Error('Could not cut as a 3d shape');
    return s;
  };
  P3.intersect = function intersect(tool, options) {
    const s = R.cast(bool('BRepAlgoAPI_Common', this, tool, options || {}, true));
    if (!R.isShape3D(s)) throw new Error('Could not intersect as a 3d shape');
    return s;
  };
  PS.simplify = function simplify() {
    const up = new (R.getOC()).ShapeUpgrade_UnifySameDomain(this.wrapped, true, true, false);
    up.Build();
    const s = R.cast(up.Shape());
    up.delete();
    if (this.constructor !== s.constructor) throw new Error('unexpected types mismatch');
    if (J) { try { J.unify(this.wrapped, s.wrapped); } catch (e) { console.warn('[naming]', e); } }
    return s;
  };
  P3.__named = true;
}

/**
 * replicad's basicFaceExtrusion (BRepPrimAPI_MakePrism, the same arguments) naming the faces it makes when a step is
 * recorded: names.side(k) for the side swept from the face's edge k (in the face's edge order), names.first / last for
 * the face it starts from and the one it ends at.
 */
export function prismNamed(face, v, names = null) {
  const oc = R.getOC();
  const vec = new oc.gp_Vec(v[0], v[1], v[2]);
  const mk = new oc.BRepPrimAPI_MakePrism(face.wrapped, vec, false, true);
  try {
    const solid = new R.Solid(R.downcast(mk.Shape()));
    if (J && names) { try { nameSweep(mk, face, names); } catch (e) { console.warn('[naming]', e); } }
    return solid;
  } finally { mk.delete(); vec.delete(); }
}

/** replicad's revolution (BRepPrimAPI_MakeRevol, the same arguments), naming its faces as prismNamed does. */
export function revolNamed(face, center, direction, angleDeg, names = null) {
  const oc = R.getOC();
  const ax = R.makeAx1(center, direction);
  const mk = new oc.BRepPrimAPI_MakeRevol(face.wrapped, ax, angleDeg * R.DEG2RAD, false);
  try {
    const shape = R.cast(mk.Shape());
    if (!R.isShape3D(shape)) throw new Error('Could not revolve to a 3d shape');
    if (J && names) { try { nameSweep(mk, face, names); } catch (e) { console.warn('[naming]', e); } }
    return shape;
  } finally { ax.delete(); mk.delete(); }
}

function nameSweep(mk, face, names) {
  const out = faceIndex(mk.Shape());
  try {
    const edges = faceIndex(face.wrapped, 'EDGE');
    try {
      edges.list.forEach((e, k) => {
        const nm = names.side?.(k);
        if (!nm) return;
        eachOf(mk.Generated(e), (g) => { if (out.index(g) >= 0) J.nameFace(g, nm); });
      });
    } finally { edges.free(); }
    for (const [which, nm] of [['FirstShape', names.first], ['LastShape', names.last]]) {
      if (!nm) continue;
      let s = null;
      try { s = mk[which](); } catch { s = null; }
      if (s && !s.IsNull() && out.index(s) >= 0) J.nameFace(s, nm);
      s?.delete?.();
    }
  } finally { out.free(); }
}

/** Name every face of a tool shape one role (a hole's tip cone, a countersink): a family the pick's place decides in. */
export function nameAll(shape, nm) {
  if (!J || !shape) return;
  try { const fi = faceIndex(shape.wrapped); const names = fi.list.map(() => nm); fi.free(); J.nameFaces(shape.wrapped, names); } catch (e) { console.warn('[naming]', e); }
}

/** A rigid copy (transformShape, a pattern's or a mirror's copy): its faces take the source's names, by place. */
export function nameCopy(out, src, prefix = null) {
  if (J && out && src) J.copy(out, src, prefix);
}

/**
 * Faces an operation with Modified / Generated history made (fillet, chamfer, shell, draft): recorded like a boolean;
 * gen(out, own, parents) names the faces made anew. See fillet.js and solid.js.
 */
export function recordOp(builder, inputs, outRaw, gen = null) {
  if (!J) return;
  try { J.record(builder, inputs, outRaw, gen); } catch (e) { console.warn('[naming]', e); }
}

/** The node of a raw face in the step's journal (a recorder asks it for the faces an edge joins), or null. */
export const nodeOfFace = (f) => J?.nodeOf(f) || null;
/** The nodes of a raw shape's faces, adopting a body first (fillet.js: the faces each picked edge joins). */
export const nodesOfShape = (raw) => (J ? J.nodesOf(raw) : null);
/** The current step's feature id (null when nothing is recorded). */
export const journalFid = () => J?.fid || null;

/**
 * A result whose new faces were made from faces of the input (a shell's insides: Generated(face)): each takes
 * "<step>.<role>(<the face's name>)"; the rest as record() finds them.
 */
export function recordFromFaces(builder, inRaw, outRaw, role) {
  if (!J) return;
  try {
    J.adopt(inRaw);
    const src = faceIndex(inRaw);
    const nodes = src.list.map((g) => J.nodeOf(g));
    J.record(builder, [inRaw], outRaw, (out, own, parents) => {
      const made = [];
      src.list.forEach((g, i) => {
        let gl = null;
        try { gl = builder.Generated(g); } catch { gl = null; }
        if (gl) eachOf(gl, (m) => { const k = out.index(m); if (k >= 0 && !own[k] && !parents[k].length && nodes[i]) made[k] = { off: { role, of: nodes[i] } }; });
      });
      return made;
    });
    src.free();
  } catch (e) { console.warn('[naming]', e); }
}

/**
 * A result whose new faces were made from edges of the input (a fillet's rounds, a chamfer's flats: Generated(edge)):
 * each takes "<step>.<role>(<face a>|<face b>)", the names of the two faces the edge joined.
 */
export function recordFromEdges(builder, inRaw, outRaw, edges, role) {
  if (!J) return;
  try {
    J.adopt(inRaw);
    // the faces each edge joins, in the input
    const faces = faceIndex(inRaw);
    const joins = edges.map(() => []);
    faces.list.forEach((f, fi) => {
      const fe = faceIndex(f, 'EDGE');
      edges.forEach((e, k) => { if (joins[k].length < 2 && fe.index(e) >= 0) joins[k].push(fi); });
      fe.free();
    });
    const nodes = faces.list.map((f) => J.nodeOf(f) || J.put(R.downcast(f), {}));
    J.record(builder, [inRaw], outRaw, (out, own, parents) => {
      const made = [];
      edges.forEach((e, k) => {
        const [a, b] = joins[k];
        if (a === undefined) return;
        let gl = null;
        try { gl = builder.Generated(e); } catch { gl = null; }
        if (gl) eachOf(gl, (m) => { const j = out.index(m); if (j >= 0 && !own[j] && !parents[j].length) made[j] = { gen: { role, a: nodes[a], b: nodes[b ?? a] } }; });
      });
      return made;
    });
    faces.free();
  } catch (e) { console.warn('[naming]', e); }
}

/** A draft (BRepOffsetAPI_DraftAngle): every face of the input has one image in the result (ModifiedShape). */
export function recordImages(builder, inRaw, outRaw) {
  if (!J) return;
  const oc = R.getOC();
  try {
    J.record({ Modified: (g) => { const l = new oc.NCollection_List_TopoDS_Shape(); try { const m = builder.ModifiedShape(g); l.Append(m); m.delete?.(); } catch { /* none */ } return l; } }, [inRaw], outRaw);
  } catch (e) { console.warn('[naming]', e); }
}

/** A body rebuilt from its own faces with no history (Move Face closing up behind an island): faces matched by surface. */
export function nameRebuilt(inShape, outShape) {
  if (!J) return;
  try { J.unify(inShape.wrapped, outShape.wrapped); } catch (e) { console.warn('[naming]', e); }
}

/** A short, steady key for a string (a picked edge's name): a wall a flange makes on it is named by it. */
export function keyOf(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
