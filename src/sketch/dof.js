/**
 * dof.js - sketch degrees-of-freedom analysis.
 *
 * planegcs reports the TOTAL number of free degrees of freedom but not WHICH
 * parameters are still free.  This module linearises the constraint system at the
 * current (solved) configuration, computes the rank of the Jacobian J and the null
 * space of J, and flags every parameter that no null-space direction moves.
 *
 *   analyzeDOF(primitives, opts?) -> { dof, determined, free, entity, ... }
 *
 * Parameter keys:  `${pointId}.x`  `${pointId}.y`  `${circleOrArcId}.r`
 *                  `${arcId}.a0` (start angle)  `${arcId}.a1` (end angle)
 * Fixed points are fully determined and are not unknowns.
 *
 * Method
 *  1. Lengths are normalised by the sketch size (and the sketch is centred), so tiny
 *     and huge sketches behave identically.  Angles stay in radians.
 *  2. Every driving, non-temporary constraint becomes residual functions written once
 *     with forward-mode automatic differentiation (exact Jacobian rows, no finite
 *     difference noise).
 *  3. Pure linear equalities (coincident, horizontal, vertical, equal radius,
 *     coordinate, radius/diameter dimensions, ...) are presolved with a union-find:
 *     variables that must move together become one column, variables pinned by a
 *     fixed value become constants.  This is exact and shrinks the dense problem.
 *  4. The remaining rows are unit-normalised, split into connected components and each
 *     component is factorised with a Householder QR with column pivoting
 *     (rank revealing).  The null space is N = P [-R11^-1 R12 ; I]; a column is
 *     DETERMINED when its row of N has norm < detTol (1e-6).
 *
 * Only the linearisation is analysed, exactly like planegcs's own DOF count: the
 * result is the dimension / pattern of the constraint manifold's tangent space at the
 * given configuration.  A coordinate that moves only at second order (e.g. the x of a
 * point sitting at angle 0 on a circle) therefore reads as determined; the owning
 * entity is still reported as not fully constrained because another parameter moves.
 *
 * Tangency at a shared end point: tangent_la / tangent_lc (distance centre-line = r)
 * are second-order only when the line end point IS the contact point, so they remove no
 * first-order dof there (planegcs's own dof() count and its redundancy flag agree).
 * Give end point tangency as p2p_coincident + angle_via_point (angle 0 or pi), which is
 * first-order regular; away from the contact point the tangent_* constraints are fine.
 */

const EPS = Number.EPSILON;

/** Default numeric tolerances (see analyzeDOF opts). */
export const DEFAULT_OPTS = Object.freeze({
  rankTol: 1e-8, // pivot |R_kk| <= rankTol * |R_00| is treated as zero (rows are unit norm)
  detTol: 1e-6, // null-space row norm below this => parameter determined
  rowTol: 1e-12, // Jacobian rows with a smaller norm (degenerate geometry) are dropped
});

// ---------------------------------------------------------------------------------
// Dense linear algebra: rank-revealing QR with column pivoting
// ---------------------------------------------------------------------------------

/** Euclidean norm of a[off+from .. off+to-1]. */
function colNorm(a, off, from, to) {
  let s = 0;
  for (let i = from; i < to; i++) {
    const v = a[off + i];
    s += v * v;
  }
  return Math.sqrt(s);
}

/**
 * In-place Householder QR with column pivoting (Businger-Golub with LAPACK style
 * partial-norm downdating) of the column-major m x n matrix `a` (a[j*m+i]).
 * On return the upper triangle of the leading `rank` rows holds R (Q is not kept),
 * perm[k] is the original index of the column now at position k.  Stops as soon as the
 * best remaining pivot is <= relTol * (largest column norm).
 *
 * Constraint Jacobians are very sparse, so each step also picks its pivot ROW from the
 * pivot column's non-zeros (row swaps do not change the null space) and applies the
 * reflector only on the support of its vector; dense supports use the plain loops.
 * @returns {number} numerical rank
 */
function pivotedQR(a, m, n, perm, relTol) {
  const kmax = Math.min(m, n);
  const vn1 = new Float64Array(n); // partial column norms (rows k..m-1)
  const vn2 = new Float64Array(n); // norms at the last exact evaluation
  const sup = new Int32Array(m); // rows (> k) where the reflector vector is non-zero
  for (let j = 0; j < n; j++) {
    perm[j] = j;
    vn1[j] = vn2[j] = colNorm(a, j * m, 0, m);
  }
  const tol3z = Math.sqrt(EPS);
  let ref = 0;
  let rank = 0;
  for (let k = 0; k < kmax; k++) {
    // --- pivot column: largest remaining partial norm -------------------------------
    let p = k;
    let best = vn1[k];
    for (let j = k + 1; j < n; j++) {
      if (vn1[j] > best) {
        best = vn1[j];
        p = j;
      }
    }
    best = colNorm(a, p * m, k, m); // exact value (the downdated estimate can drift)
    if (k === 0) ref = best;
    if (!(best > 0) || best <= relTol * ref) break;

    if (p !== k) {
      const ok = k * m;
      const op = p * m;
      for (let i = 0; i < m; i++) {
        const t = a[ok + i];
        a[ok + i] = a[op + i];
        a[op + i] = t;
      }
      const tp = perm[k]; perm[k] = perm[p]; perm[p] = tp;
      const t1 = vn1[k]; vn1[k] = vn1[p]; vn1[p] = t1;
      const t2 = vn2[k]; vn2[k] = vn2[p]; vn2[p] = t2;
    }

    // --- pivot row: largest entry of the pivot column (rows k..m-1) ------------------
    const ck = k * m;
    let pr = k;
    let big = Math.abs(a[ck + k]);
    for (let i = k + 1; i < m; i++) {
      const v = Math.abs(a[ck + i]);
      if (v > big) {
        big = v;
        pr = i;
      }
    }
    if (pr !== k) {
      for (let j = k; j < n; j++) {
        const cj = j * m;
        const t = a[cj + k];
        a[cj + k] = a[cj + pr];
        a[cj + pr] = t;
      }
    }

    // --- Householder reflector H = I - tau [1; v][1; v]^T mapping column k to beta e_k -
    const alpha = a[ck + k];
    let xn2 = 0;
    let ns = 0;
    for (let i = k + 1; i < m; i++) {
      const v = a[ck + i];
      if (v !== 0) {
        xn2 += v * v;
        sup[ns++] = i;
      }
    }
    let tau = 0;
    if (ns > 0) {
      const nrm = Math.hypot(alpha, Math.sqrt(xn2));
      const beta = alpha >= 0 ? -nrm : nrm;
      tau = (beta - alpha) / beta;
      const inv = 1 / (alpha - beta);
      for (let s = 0; s < ns; s++) a[ck + sup[s]] *= inv;
      a[ck + k] = beta;
    }

    // --- apply H to the trailing columns and downdate their partial norms --------------
    const dense = ns * 3 > m - k - 1;
    for (let j = k + 1; j < n; j++) {
      const cj = j * m;
      if (tau !== 0) {
        if (dense) {
          let w = a[cj + k];
          for (let i = k + 1; i < m; i++) w += a[ck + i] * a[cj + i];
          w *= tau;
          if (w !== 0) {
            a[cj + k] -= w;
            for (let i = k + 1; i < m; i++) a[cj + i] -= w * a[ck + i];
          }
        } else {
          let w = a[cj + k];
          for (let s = 0; s < ns; s++) {
            const i = sup[s];
            w += a[ck + i] * a[cj + i];
          }
          w *= tau;
          if (w !== 0) {
            a[cj + k] -= w;
            for (let s = 0; s < ns; s++) {
              const i = sup[s];
              a[cj + i] -= w * a[ck + i];
            }
          }
        }
      }
      if (vn1[j] !== 0) {
        const r = Math.abs(a[cj + k]) / vn1[j];
        const t = Math.max(0, 1 - r * r);
        const q = vn1[j] / vn2[j];
        if (t * q * q <= tol3z) {
          vn1[j] = vn2[j] = colNorm(a, cj, k + 1, m);
        } else {
          vn1[j] *= Math.sqrt(t);
        }
      }
    }
    rank = k + 1;
  }
  return rank;
}

/**
 * Rank and DETERMINED flags of the columns of a dense m x n matrix.
 * Column j is determined when every null-space vector of the matrix has a (numerically)
 * zero j-th entry.  Uses N = P [-T ; I] with T = R11^-1 R12: the non-pivot columns are
 * always free (identity rows), a pivot column is determined iff its row of T vanishes.
 * @returns {{rank:number, det:Uint8Array}} det[j] = 1 when column j is determined
 */
function classifyColumns(a, m, n, rankTol, detTol) {
  const perm = new Int32Array(n);
  const rank = pivotedQR(a, m, n, perm, rankTol);
  const det = new Uint8Array(n);
  const r = rank;
  if (r === n) {
    det.fill(1);
    return { rank, det };
  }
  if (r > 0) {
    const rho2 = new Float64Array(r); // squared row norms of T
    const t = new Float64Array(r);
    for (let c = r; c < n; c++) {
      const off = c * m;
      for (let i = 0; i < r; i++) t[i] = a[off + i];
      for (let j = r - 1; j >= 0; j--) {
        const tj = t[j] / a[j * m + j];
        t[j] = tj;
        if (tj !== 0) {
          const cj = j * m;
          for (let i = 0; i < j; i++) t[i] -= a[cj + i] * tj;
        }
      }
      for (let i = 0; i < r; i++) rho2[i] += t[i] * t[i];
    }
    const lim = detTol * detTol;
    for (let i = 0; i < r; i++) if (rho2[i] <= lim) det[perm[i]] = 1;
  }
  return { rank, det };
}

// ---------------------------------------------------------------------------------
// Forward-mode automatic differentiation.  A dual is {v, g}: value and dense gradient
// (length K = number of local slots of the constraint being evaluated, <= ~20).
// ---------------------------------------------------------------------------------

let K = 0;

const cst = (v) => ({ v, g: new Float64Array(K) });

function add(a, b) {
  const g = new Float64Array(K);
  for (let i = 0; i < K; i++) g[i] = a.g[i] + b.g[i];
  return { v: a.v + b.v, g };
}
function sub(a, b) {
  const g = new Float64Array(K);
  for (let i = 0; i < K; i++) g[i] = a.g[i] - b.g[i];
  return { v: a.v - b.v, g };
}
function mul(a, b) {
  const g = new Float64Array(K);
  for (let i = 0; i < K; i++) g[i] = a.g[i] * b.v + a.v * b.g[i];
  return { v: a.v * b.v, g };
}
function div(a, b) {
  const inv = 1 / b.v;
  const q = a.v * inv;
  const g = new Float64Array(K);
  for (let i = 0; i < K; i++) g[i] = (a.g[i] - q * b.g[i]) * inv;
  return { v: q, g };
}
function scl(a, s) {
  const g = new Float64Array(K);
  for (let i = 0; i < K; i++) g[i] = a.g[i] * s;
  return { v: a.v * s, g };
}
function absD(a) {
  const r = scl(a, a.v > 0 ? 1 : a.v < 0 ? -1 : 0);
  r.v = Math.abs(a.v);
  return r;
}
function sinD(a) {
  const r = scl(a, Math.cos(a.v));
  r.v = Math.sin(a.v);
  return r;
}
function cosD(a) {
  const r = scl(a, -Math.sin(a.v));
  r.v = Math.cos(a.v);
  return r;
}
/** sqrt(a) (0.113.0); gradient 0 at 0. */
function sqrtD(a) {
  const v = Math.sqrt(Math.max(0, a.v));
  return v > 1e-150 ? { v, g: scl(a, 0.5 / v).g } : { v, g: new Float64Array(K) };
}
/** atan2(y, x); gradient 0 at the origin (direction undefined). */
function atan2D(y, x) {
  const den = x.v * x.v + y.v * y.v;
  const g = new Float64Array(K);
  if (den > 1e-300) {
    for (let i = 0; i < K; i++) g[i] = (x.v * y.g[i] - y.v * x.g[i]) / den;
  }
  return { v: Math.atan2(y.v, x.v), g };
}
/** sqrt(dx^2 + dy^2); gradient 0 for a degenerate (zero length) vector. */
function lenD(dx, dy) {
  const v = Math.hypot(dx.v, dy.v);
  const g = new Float64Array(K);
  if (v > 1e-14) {
    const inv = 1 / v;
    for (let i = 0; i < K; i++) g[i] = (dx.v * dx.g[i] + dy.v * dy.g[i]) * inv;
  }
  return { v, g };
}
/** 2D cross product a x b. */
const crs = (ax, ay, bx, by) => sub(mul(ax, by), mul(ay, bx));
/** 2D dot product a . b. */
const dot = (ax, ay, bx, by) => add(mul(ax, bx), mul(ay, by));
/** Signed distance of point p from the infinite line through (x1,y1)-(x2,y2). */
function sdist(px, py, x1, y1, x2, y2) {
  const dx = sub(x2, x1);
  const dy = sub(y2, y1);
  const len = lenD(dx, dy);
  if (len.v <= 1e-14) return cst(0);
  return div(crs(dx, dy, sub(px, x1), sub(py, y1)), len);
}

// ---------------------------------------------------------------------------------
// Model: variables + geometry tables built from the primitive list
// ---------------------------------------------------------------------------------

const GEOMETRY = new Set([
  'point', 'line', 'circle', 'arc', 'ellipse', 'arc_of_ellipse', 'hyperbola',
  'arc_of_hyperbola', 'parabola', 'arc_of_parabola', 'bspline',
]);

/** Property name (planegcs) -> variable slot name, per geometry kind. */
const PROP = {
  point: { x: 'x', y: 'y' },
  circle: { radius: 'r' },
  arc: { radius: 'r', start_angle: 'a0', end_angle: 'a1' },
  ellipse: { radmin: 'b' },
};

/**
 * Builds the variable table (normalised values, fixed flags) and lookup tables.
 * Variables are plain indices: point x/y, circle r, arc r/a0/a1 and - on demand - one
 * constant pseudo variable per numeric constraint value.
 */
function buildModel(prims, opts) {
  const points = [];
  const lines = [];
  const circles = [];
  const arcs = [];
  const splines = [];
  const ellipses = [];
  const params = new Map();
  const constraints = [];
  const warnings = [];
  for (const p of prims) {
    if (!p || typeof p !== 'object') continue;
    switch (p.type) {
      case 'point': points.push(p); break;
      case 'line': lines.push(p); break;
      case 'circle': circles.push(p); break;
      case 'arc': arcs.push(p); break;
      case 'bspline': splines.push(p); break;
      case 'ellipse': ellipses.push(p); break; // (0.113.0) center, focus and minor radius, as planegcs keeps it
      case 'param': params.set(p.name, p.value); break;
      default:
        if (!GEOMETRY.has(p.type)) constraints.push(p);
        else warnings.push(`unsupported geometry ${p.type} ${p.id}`);
    }
  }

  // --- sketch size and centre ---------------------------------------------------
  const rawPt = new Map();
  for (const p of points) if (!rawPt.has(String(p.id))) rawPt.set(String(p.id), p);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  };
  for (const p of rawPt.values()) grow(p.x, p.y);
  for (const e of circles.concat(arcs)) {
    const c = rawPt.get(String(e.c_id));
    const r = Math.abs(e.radius);
    if (c && Number.isFinite(r)) {
      grow(c.x - r, c.y - r);
      grow(c.x + r, c.y + r);
    }
  }
  if (x0 > x1) { x0 = x1 = y0 = y1 = 0; }
  let S = opts.scale ?? Math.max(x1 - x0, y1 - y0);
  if (!(S > 1e-12)) S = 1;
  const [ox, oy] = opts.origin ?? [(x0 + x1) / 2, (y0 + y1) / 2];

  // --- variables ----------------------------------------------------------------
  const val = [];
  const fix = [];
  const names = [];
  const newVar = (v, f, name = '#const') => {
    val.push(Number.isFinite(v) ? v : 0);
    fix.push(f ? 1 : 0);
    names.push(name);
    return val.length - 1;
  };

  const P = new Map();
  const pointList = [];
  for (const p of rawPt.values()) {
    const f = !!p.fixed;
    const rec = {
      id: p.id, kind: 'point', fixed: f,
      x: newVar((p.x - ox) / S, f, `${p.id}.x`), y: newVar((p.y - oy) / S, f, `${p.id}.y`),
    };
    P.set(String(p.id), rec);
    pointList.push(rec);
  }
  const L = new Map();
  const lineList = [];
  for (const l of lines) {
    const p1 = P.get(String(l.p1_id));
    const p2 = P.get(String(l.p2_id));
    if (!p1 || !p2) { warnings.push(`line ${l.id}: missing end point`); continue; }
    const rec = { id: l.id, kind: 'line', p1, p2 };
    L.set(String(l.id), rec);
    lineList.push(rec);
  }
  const C = new Map();
  const circleList = [];
  for (const e of circles) {
    const c = P.get(String(e.c_id));
    if (!c) { warnings.push(`circle ${e.id}: missing centre`); continue; }
    const rec = { id: e.id, kind: 'circle', c, r: newVar(e.radius / S, false, `${e.id}.r`) };
    C.set(String(e.id), rec);
    circleList.push(rec);
  }
  const A = new Map();
  const arcList = [];
  for (const e of arcs) {
    const c = P.get(String(e.c_id));
    const s = P.get(String(e.start_id));
    const t = P.get(String(e.end_id));
    if (!c || !s || !t) { warnings.push(`arc ${e.id}: missing centre/end point`); continue; }
    const rec = {
      id: e.id, kind: 'arc', c, s, e: t,
      r: newVar(e.radius / S, false, `${e.id}.r`),
      a0: newVar(e.start_angle, false, `${e.id}.a0`),
      a1: newVar(e.end_angle, false, `${e.id}.a1`),
    };
    A.set(String(e.id), rec);
    arcList.push(rec);
  }

  // (0.113.0) ellipses: the center and the focus are points; the minor radius b is a variable of its own
  const EL = new Map();
  const ellipseList = [];
  for (const e of ellipses) {
    const c = P.get(String(e.c_id));
    const f = P.get(String(e.focus1_id));
    if (!c || !f) { warnings.push(`ellipse ${e.id}: missing center/focus`); continue; }
    const rec = { id: e.id, kind: 'ellipse', c, f, b: newVar(e.radmin / S, false, `${e.id}.b`) };
    EL.set(String(e.id), rec);
    ellipseList.push(rec);
  }

  // B-splines have no parameters of their own here: their poles are ordinary points
  const splineList = [];
  for (const b of splines) {
    const poles = (b.pole_ids ?? []).map((id) => P.get(String(id)));
    if (!poles.length || poles.some((q) => !q)) { warnings.push(`bspline ${b.id}: missing pole`); continue; }
    splineList.push({ id: b.id, kind: 'bspline', poles });
  }

  const model = {
    S, ox, oy, val, fix, names, warnings, constraints,
    pointList, lineList, circleList, arcList, splineList, ellipseList,
    ellipse: (id) => EL.get(String(id)),
    pt: (id) => P.get(String(id)),
    line: (id) => L.get(String(id)),
    circle: (id) => C.get(String(id)),
    arc: (id) => A.get(String(id)),
    /** circle or arc as {c, r} */
    curve: (id) => C.get(String(id)) ?? A.get(String(id)),
    /**
     * Variable index for a constraint value: a number or sketch-param name (constant
     * pseudo variable) or an {o_id, prop} geometry reference.
     */
    ref(spec) {
      if (typeof spec === 'number') return newVar(spec, true);
      if (typeof spec === 'string') {
        if (!params.has(spec)) warnings.push(`unknown sketch param ${spec}`);
        return newVar(params.get(spec) ?? 0, true);
      }
      if (spec && typeof spec === 'object' && 'o_id' in spec) {
        const key = String(spec.o_id);
        const g = P.get(key) ?? C.get(key) ?? A.get(key) ?? EL.get(key);
        const slot = g && PROP[g.kind]?.[spec.prop];
        if (slot !== undefined) return g[slot];
        warnings.push(`bad object param ${key}.${spec.prop}`);
      }
      return newVar(0, true);
    },
    isConst: (vi) => fix[vi] === 1,
  };
  return model;
}

// ---------------------------------------------------------------------------------
// Constraint handlers.  Each takes (constraint, model) and returns
//   null / undefined                        a reference is missing -> skipped
//   { eq: [[i, j], ...] }                   linear equalities x_i = x_j + const
//   { vars: [i...], fn: (duals) => [dual] } general residual rows (one dual each)
// Only the zero set of a residual matters for the rank, so any regular formulation of
// the planegcs constraint is equivalent; forms are chosen to be well conditioned.
// ---------------------------------------------------------------------------------

const lineVars = (l) => [l.p1.x, l.p1.y, l.p2.x, l.p2.y];
const ptVars = (p) => [p.x, p.y];
const eq = (...pairs) => ({ eq: pairs });

/** r = diameter / 2 : an equality when the diameter is constant, else a general row. */
function diameterRow(r, d, M) {
  if (M.isConst(d)) return eq([r, d]);
  return { vars: [r, d], fn: ([rr, dd]) => [sub(scl(rr, 2), dd)] };
}

/** Both orientations of the circumference tangency used by planegcs (FreeCAD rule). */
function tangentCurves(e1, e2) {
  if (!e1 || !e2) return null;
  return {
    vars: [e1.c.x, e1.c.y, e1.r, e2.c.x, e2.c.y, e2.r],
    fn: ([x1, y1, r1, x2, y2, r2]) => {
      const d = lenD(sub(x2, x1), sub(y2, y1));
      const internal = d.v < r1.v || d.v < r2.v;
      return [sub(d, internal ? absD(sub(r1, r2)) : add(r1, r2))];
    },
  };
}

/** Distance from a curve centre to a line equals the radius (tangent line). */
function tangentLine(l, e) {
  if (!l || !e) return null;
  return {
    vars: [...lineVars(l), e.c.x, e.c.y, e.r],
    fn: ([x1, y1, x2, y2, cx, cy, r]) => [sub(absD(sdist(cx, cy, x1, y1, x2, y2)), r)],
  };
}

/** Rows of an angle-between-two-direction-vectors constraint. */
const angleRow = (ux, uy, wx, wy, ang) =>
  [sub(atan2D(crs(ux, uy, wx, wy), dot(ux, uy, wx, wy)), ang)];

const HANDLERS = {
  // ---- linear equalities (presolved by union-find) -----------------------------
  p2p_coincident(c, M) {
    const a = M.pt(c.p1_id), b = M.pt(c.p2_id);
    return a && b && eq([a.x, b.x], [a.y, b.y]);
  },
  horizontal_l(c, M) {
    const l = M.line(c.l_id);
    return l && eq([l.p1.y, l.p2.y]);
  },
  horizontal_pp(c, M) {
    const a = M.pt(c.p1_id), b = M.pt(c.p2_id);
    return a && b && eq([a.y, b.y]);
  },
  vertical_l(c, M) {
    const l = M.line(c.l_id);
    return l && eq([l.p1.x, l.p2.x]);
  },
  vertical_pp(c, M) {
    const a = M.pt(c.p1_id), b = M.pt(c.p2_id);
    return a && b && eq([a.x, b.x]);
  },
  coordinate_x(c, M) {
    const p = M.pt(c.p_id);
    return p && eq([p.x, M.ref(c.x)]);
  },
  coordinate_y(c, M) {
    const p = M.pt(c.p_id);
    return p && eq([p.y, M.ref(c.y)]);
  },
  equal_radius_cc(c, M) {
    const a = M.circle(c.c1_id), b = M.circle(c.c2_id);
    return a && b && eq([a.r, b.r]);
  },
  equal_radius_ca(c, M) {
    const a = M.circle(c.c1_id), b = M.arc(c.a2_id);
    return a && b && eq([a.r, b.r]);
  },
  equal_radius_aa(c, M) {
    const a = M.arc(c.a1_id), b = M.arc(c.a2_id);
    return a && b && eq([a.r, b.r]);
  },
  circle_radius(c, M) {
    const a = M.circle(c.c_id);
    return a && eq([a.r, M.ref(c.radius)]);
  },
  arc_radius(c, M) {
    const a = M.arc(c.a_id);
    return a && eq([a.r, M.ref(c.radius)]);
  },
  circle_diameter(c, M) {
    const a = M.circle(c.c_id);
    return a && diameterRow(a.r, M.ref(c.diameter), M);
  },
  arc_diameter(c, M) {
    const a = M.arc(c.a_id);
    return a && diameterRow(a.r, M.ref(c.diameter), M);
  },
  equal(c, M) {
    return eq([M.ref(c.param1), M.ref(c.param2)]);
  },
  difference(c, M) {
    const a = M.ref(c.param1), b = M.ref(c.param2), d = M.ref(c.difference);
    if (M.isConst(d)) return eq([a, b]); // param2 - param1 = const
    return { vars: [a, b, d], fn: ([p1, p2, dd]) => [sub(sub(p2, p1), dd)] };
  },
  proportional(c, M) {
    const a = M.ref(c.param1), b = M.ref(c.param2);
    return { vars: [a, b], fn: ([p1, p2]) => [sub(p1, scl(p2, c.ratio))] };
  },

  // ---- points / distances --------------------------------------------------------
  p2p_distance(c, M) {
    const a = M.pt(c.p1_id), b = M.pt(c.p2_id);
    return a && b && {
      vars: [...ptVars(a), ...ptVars(b), M.ref(c.distance)],
      fn: ([x1, y1, x2, y2, d]) => [sub(lenD(sub(x2, x1), sub(y2, y1)), d)],
    };
  },
  p2p_angle(c, M) {
    const a = M.pt(c.p1_id), b = M.pt(c.p2_id);
    return a && b && {
      vars: [...ptVars(a), ...ptVars(b), M.ref(c.angle)],
      fn: ([x1, y1, x2, y2, ang]) => [sub(atan2D(sub(y2, y1), sub(x2, x1)), ang)],
    };
  },
  p2l_distance(c, M) {
    const p = M.pt(c.p_id), l = M.line(c.l_id);
    return p && l && {
      vars: [...ptVars(p), ...lineVars(l), M.ref(c.distance)],
      fn: ([px, py, x1, y1, x2, y2, d]) => [sub(absD(sdist(px, py, x1, y1, x2, y2)), d)],
    };
  },
  p2p_symmetric_ppl(c, M) {
    const a = M.pt(c.p1_id), b = M.pt(c.p2_id), l = M.line(c.l_id);
    return a && b && l && {
      vars: [...ptVars(a), ...ptVars(b), ...lineVars(l)],
      fn: ([ax, ay, bx, by, x1, y1, x2, y2]) => [
        dot(sub(bx, ax), sub(by, ay), sub(x2, x1), sub(y2, y1)), // segment perpendicular to line
        sdist(scl(add(ax, bx), 0.5), scl(add(ay, by), 0.5), x1, y1, x2, y2), // midpoint on line
      ],
    };
  },
  p2p_symmetric_ppp(c, M) {
    const a = M.pt(c.p1_id), b = M.pt(c.p2_id), m = M.pt(c.p_id);
    return a && b && m && {
      vars: [...ptVars(a), ...ptVars(b), ...ptVars(m)],
      fn: ([ax, ay, bx, by, mx, my]) => [
        sub(add(ax, bx), scl(mx, 2)),
        sub(add(ay, by), scl(my, 2)),
      ],
    };
  },
  point_on_perp_bisector_ppp(c, M) {
    const p = M.pt(c.p_id), a = M.pt(c.lp1_id), b = M.pt(c.lp2_id);
    return p && a && b && {
      vars: [...ptVars(p), ...ptVars(a), ...ptVars(b)],
      fn: ([px, py, ax, ay, bx, by]) =>
        [sub(lenD(sub(px, ax), sub(py, ay)), lenD(sub(px, bx), sub(py, by)))],
    };
  },
  point_on_perp_bisector_pl(c, M) {
    const p = M.pt(c.p_id), l = M.line(c.l_id);
    return p && l && {
      vars: [...ptVars(p), ...lineVars(l)],
      fn: ([px, py, ax, ay, bx, by]) =>
        [sub(lenD(sub(px, ax), sub(py, ay)), lenD(sub(px, bx), sub(py, by)))],
    };
  },

  // ---- point on curve ------------------------------------------------------------
  point_on_line_pl(c, M) {
    const p = M.pt(c.p_id), l = M.line(c.l_id);
    return p && l && {
      vars: [...ptVars(p), ...lineVars(l)],
      fn: ([px, py, x1, y1, x2, y2]) => [sdist(px, py, x1, y1, x2, y2)],
    };
  },
  point_on_line_ppp(c, M) {
    const p = M.pt(c.p_id), a = M.pt(c.lp1_id), b = M.pt(c.lp2_id);
    return p && a && b && {
      vars: [...ptVars(p), ...ptVars(a), ...ptVars(b)],
      fn: ([px, py, x1, y1, x2, y2]) => [sdist(px, py, x1, y1, x2, y2)],
    };
  },
  point_on_circle(c, M) {
    const p = M.pt(c.p_id), e = M.circle(c.c_id);
    return p && e && pointOnCurve(p, e);
  },
  point_on_arc(c, M) {
    const p = M.pt(c.p_id), e = M.arc(c.a_id);
    return p && e && pointOnCurve(p, e);
  },
  // (0.113.0) on an ellipse: |P - F1| + |P - F2| = 2a, F2 = 2C - F1, a = sqrt(|F1 - C|^2 + b^2) (planegcs's form)
  point_on_ellipse(c, M) {
    const p = M.pt(c.p_id), e = M.ellipse(c.e_id);
    return p && e && {
      vars: [...ptVars(p), ...ptVars(e.c), ...ptVars(e.f), e.b],
      fn: ([px, py, cx, cy, fx, fy, b]) => {
        const f2x = sub(scl(cx, 2), fx), f2y = sub(scl(cy, 2), fy);
        const lf = lenD(sub(fx, cx), sub(fy, cy));
        const a = sqrtD(add(mul(lf, lf), mul(b, b)));
        return [sub(add(lenD(sub(px, fx), sub(py, fy)), lenD(sub(px, f2x), sub(py, f2y))), scl(a, 2))];
      },
    };
  },
  midpoint_on_line_ll(c, M) {
    const a = M.line(c.l1_id), b = M.line(c.l2_id);
    return a && b && midpointOnLine(lineVars(a), lineVars(b));
  },
  midpoint_on_line_pppp(c, M) {
    const a = M.pt(c.l1p1_id), b = M.pt(c.l1p2_id), p = M.pt(c.l2p1_id), q = M.pt(c.l2p2_id);
    return a && b && p && q &&
      midpointOnLine([...ptVars(a), ...ptVars(b)], [...ptVars(p), ...ptVars(q)]);
  },

  // ---- line / line ---------------------------------------------------------------
  parallel(c, M) {
    const a = M.line(c.l1_id), b = M.line(c.l2_id);
    return a && b && {
      vars: [...lineVars(a), ...lineVars(b)],
      fn: ([ax1, ay1, ax2, ay2, bx1, by1, bx2, by2]) =>
        [crs(sub(ax2, ax1), sub(ay2, ay1), sub(bx2, bx1), sub(by2, by1))],
    };
  },
  perpendicular_ll(c, M) {
    const a = M.line(c.l1_id), b = M.line(c.l2_id);
    return a && b && {
      vars: [...lineVars(a), ...lineVars(b)],
      fn: ([ax1, ay1, ax2, ay2, bx1, by1, bx2, by2]) =>
        [dot(sub(ax2, ax1), sub(ay2, ay1), sub(bx2, bx1), sub(by2, by1))],
    };
  },
  perpendicular_pppp(c, M) {
    const q = quad(c, M);
    return q && {
      vars: q,
      fn: ([ax1, ay1, ax2, ay2, bx1, by1, bx2, by2]) =>
        [dot(sub(ax2, ax1), sub(ay2, ay1), sub(bx2, bx1), sub(by2, by1))],
    };
  },
  l2l_angle_ll(c, M) {
    const a = M.line(c.l1_id), b = M.line(c.l2_id);
    return a && b && {
      vars: [...lineVars(a), ...lineVars(b), M.ref(c.angle)],
      fn: ([ax1, ay1, ax2, ay2, bx1, by1, bx2, by2, ang]) =>
        angleRow(sub(ax2, ax1), sub(ay2, ay1), sub(bx2, bx1), sub(by2, by1), ang),
    };
  },
  l2l_angle_pppp(c, M) {
    const q = quad(c, M);
    return q && {
      vars: [...q, M.ref(c.angle)],
      fn: ([ax1, ay1, ax2, ay2, bx1, by1, bx2, by2, ang]) =>
        angleRow(sub(ax2, ax1), sub(ay2, ay1), sub(bx2, bx1), sub(by2, by1), ang),
    };
  },
  equal_length(c, M) {
    const a = M.line(c.l1_id), b = M.line(c.l2_id);
    return a && b && {
      vars: [...lineVars(a), ...lineVars(b)],
      fn: ([ax1, ay1, ax2, ay2, bx1, by1, bx2, by2]) => [sub(
        lenD(sub(ax2, ax1), sub(ay2, ay1)),
        lenD(sub(bx2, bx1), sub(by2, by1)),
      )],
    };
  },

  // ---- tangency ------------------------------------------------------------------
  tangent_lc: (c, M) => tangentLine(M.line(c.l_id), M.circle(c.c_id)),
  tangent_la: (c, M) => tangentLine(M.line(c.l_id), M.arc(c.a_id)),
  tangent_cc: (c, M) => tangentCurves(M.circle(c.c1_id), M.circle(c.c2_id)),
  tangent_aa: (c, M) => tangentCurves(M.arc(c.a1_id), M.arc(c.a2_id)),
  tangent_ca: (c, M) => tangentCurves(M.circle(c.c_id), M.arc(c.a_id)),

  // ---- angle between two curves at a point (endpoint tangent / perpendicular) ---------
  // This, not tangent_*, is the first-order-regular way to make curves tangent at a
  // shared end point: the distance form of tangent_la / tangent_lc is a double root
  // (zero gradient) whenever the line end point already lies on the circle.
  angle_via_point(c, M) {
    const p = M.pt(c.p_id), n1 = normalSpec(M, c.crv1_id), n2 = normalSpec(M, c.crv2_id);
    if (!p || !n1 || !n2) return null;
    const k1 = n1.vars.length, k2 = n2.vars.length;
    return {
      vars: [...ptVars(p), ...n1.vars, ...n2.vars, M.ref(c.angle)],
      fn: (v) => {
        const a = n1.eval(v.slice(2, 2 + k1), v[0], v[1]);
        const b = n2.eval(v.slice(2 + k1, 2 + k1 + k2), v[0], v[1]);
        return angleRow(a[0], a[1], b[0], b[1], v[2 + k1 + k2]);
      },
    };
  },

  // ---- arcs ----------------------------------------------------------------------
  arc_rules(c, M) {
    const a = M.arc(c.a_id);
    return a && {
      vars: [...ptVars(a.c), ...ptVars(a.s), ...ptVars(a.e), a.r, a.a0, a.a1],
      fn: ([cx, cy, sx, sy, ex, ey, r, a0, a1]) => [
        sub(sx, add(cx, mul(r, cosD(a0)))),
        sub(sy, add(cy, mul(r, sinD(a0)))),
        sub(ex, add(cx, mul(r, cosD(a1)))),
        sub(ey, add(cy, mul(r, sinD(a1)))),
      ],
    };
  },
};

/**
 * Normal direction of a line / circle / arc at the point (px, py): variables it depends
 * on and an evaluator.  Lines: direction rotated by 90 degrees; circles and arcs: the
 * vector from the point to the centre (the radius itself does not enter, like planegcs).
 */
function normalSpec(M, id) {
  const l = M.line(id);
  if (l) {
    return {
      vars: lineVars(l),
      eval: ([x1, y1, x2, y2]) => [scl(sub(y2, y1), -1), sub(x2, x1)],
    };
  }
  const el = M.ellipse(id);
  if (el) {
    // (0.113.0) planegcs: the sum of the unit vectors from the point to the two foci
    return {
      vars: [...ptVars(el.c), ...ptVars(el.f)],
      eval: ([cx, cy, fx, fy], px, py) => {
        const f2x = sub(scl(cx, 2), fx), f2y = sub(scl(cy, 2), fy);
        const ax = sub(fx, px), ay = sub(fy, py), bx = sub(f2x, px), by = sub(f2y, py);
        const la = lenD(ax, ay), lb = lenD(bx, by);
        return [add(div(ax, la), div(bx, lb)), add(div(ay, la), div(by, lb))];
      },
    };
  }
  const e = M.curve(id);
  if (e) {
    return {
      vars: ptVars(e.c),
      eval: ([cx, cy], px, py) => [sub(cx, px), sub(cy, py)], // centre - point, like planegcs
    };
  }
  return null;
}

/** |P - C| = r for a circle or an arc. */
function pointOnCurve(p, e) {
  return {
    vars: [...ptVars(p), ...ptVars(e.c), e.r],
    fn: ([px, py, cx, cy, r]) => [sub(lenD(sub(px, cx), sub(py, cy)), r)],
  };
}

/** Midpoint of segment a on the infinite line b; a, b are [x1,y1,x2,y2] variable lists. */
function midpointOnLine(a, b) {
  return {
    vars: [...a, ...b],
    fn: ([ax1, ay1, ax2, ay2, bx1, by1, bx2, by2]) =>
      [sdist(scl(add(ax1, ax2), 0.5), scl(add(ay1, ay2), 0.5), bx1, by1, bx2, by2)],
  };
}

/** The four point variables-pairs of a *_pppp constraint, or null. */
function quad(c, M) {
  const a = M.pt(c.l1p1_id), b = M.pt(c.l1p2_id), p = M.pt(c.l2p1_id), q = M.pt(c.l2p2_id);
  return a && b && p && q ? [...ptVars(a), ...ptVars(b), ...ptVars(p), ...ptVars(q)] : null;
}

// ---------------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------------

/** Compiles every active constraint into linear equalities and general residual rows. */
function compileConstraints(M) {
  const eqPairs = []; // flat [i0, j0, i1, j1, ...]
  const general = [];
  const unsupported = [];
  for (const c of M.constraints) {
    if (c.driving === false || c.temporary === true) continue; // reference / drag helpers
    const handler = HANDLERS[c.type];
    if (!handler) {
      unsupported.push({ id: c.id, type: c.type });
      continue;
    }
    let comp = null;
    try {
      comp = handler(c, M);
    } catch (err) {
      M.warnings.push(`constraint ${c.id} (${c.type}): ${err.message}`);
    }
    if (!comp) {
      M.warnings.push(`constraint ${c.id} (${c.type}) skipped: missing reference`);
      continue;
    }
    if (comp.eq) for (const [i, j] of comp.eq) eqPairs.push(i, j);
    if (comp.vars) general.push({ c, vars: comp.vars, fn: comp.fn });
  }
  return { eqPairs, general, unsupported };
}

/** Evaluates a general constraint: returns its residual duals (gradient wrt g.vars). */
function evalGeneral(g, M) {
  K = g.vars.length;
  const duals = g.vars.map((vi, s) => {
    const grad = new Float64Array(K);
    if (!M.fix[vi]) grad[s] = 1;
    return { v: M.val[vi], g: grad };
  });
  return g.fn(duals);
}

/** Union-find with path halving over n items. */
function makeUF(n) {
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  return { parent, find };
}

/**
 * Degrees-of-freedom analysis of a solved sketch.
 *
 * @param {object[]} primitives planegcs style JSON primitives (points, lines, circles,
 *   arcs, constraints, optional {type:'param'}) holding the CURRENT solved values.
 *   Constraints with driving:false or temporary:true are ignored.
 * @param {object} [opts]
 * @param {number} [opts.rankTol=1e-8]  relative pivot threshold of the rank decision
 * @param {number} [opts.detTol=1e-6]   null-space row norm below which a parameter is determined
 * @param {number} [opts.scale]         length normalisation (default: sketch extent)
 * @returns {{dof:number, determined:Set<string>, free:Set<string>,
 *   entity:Map<*,'full'|'partial'|'free'>, rank:number, unknowns:number,
 *   unsupported:object[], warnings:string[]}}
 *   unknowns = non-fixed parameters, rank = rank of the Jacobian, dof = unknowns - rank
 *   (same bookkeeping as planegcs).  `determined` also lists the keys of fixed points.
 *   `entity` maps every point / line / circle / arc / bspline id to 'full' (black),
 *   'partial' (some parameters determined) or 'free' (none).  `unsupported` lists the
 *   constraint types that were ignored, `warnings` skipped / dangling constraints.
 */
export function analyzeDOF(primitives, opts = {}) {
  const o = { ...DEFAULT_OPTS, ...opts };
  const M = buildModel(primitives ?? [], o);
  const { eqPairs, general, unsupported } = compileConstraints(M);
  const { val, fix } = M;
  const nv = val.length; // final: compile may have added constant pseudo variables

  // --- presolve: merge variables tied by linear equalities, pin constants -----------
  const uf = makeUF(nv);
  const constRoot = new Uint8Array(nv);
  for (let i = 0; i < nv; i++) constRoot[i] = fix[i];
  for (let k = 0; k < eqPairs.length; k += 2) {
    const a = uf.find(eqPairs[k]);
    const b = uf.find(eqPairs[k + 1]);
    if (a !== b) {
      uf.parent[a] = b;
      if (constRoot[a]) constRoot[b] = 1;
    }
  }
  const colOf = new Int32Array(nv).fill(-1); // variable -> column (-1: constant)
  const colOfRoot = new Int32Array(nv).fill(-1);
  let nCols = 0;
  for (let i = 0; i < nv; i++) {
    const r = uf.find(i);
    if (constRoot[r]) continue;
    if (colOfRoot[r] < 0) colOfRoot[r] = nCols++;
    colOf[i] = colOfRoot[r];
  }

  // --- Jacobian rows (sparse, unit norm) -------------------------------------------
  const rowStart = [0];
  const rowCols = [];
  const rowVals = [];
  const acc = new Float64Array(nCols);
  const stamp = new Int32Array(nCols).fill(-1);
  const touched = [];
  let stampId = 0;
  for (const g of general) {
    const outs = evalGeneral(g, M);
    for (const r of outs) {
      stampId++;
      touched.length = 0;
      for (let s = 0; s < g.vars.length; s++) {
        const col = colOf[g.vars[s]];
        const gv = r.g[s];
        if (col < 0 || gv === 0) continue;
        if (stamp[col] !== stampId) {
          stamp[col] = stampId;
          acc[col] = 0;
          touched.push(col);
        }
        acc[col] += gv;
      }
      let nn = 0;
      for (const col of touched) nn += acc[col] * acc[col];
      const norm = Math.sqrt(nn);
      if (!(norm > o.rowTol) || !Number.isFinite(norm)) {
        if (!Number.isFinite(norm)) M.warnings.push(`constraint ${g.c.id} (${g.c.type}): non-finite row`);
        continue; // degenerate geometry: the row carries no information
      }
      for (const col of touched) {
        const v = acc[col] / norm;
        if (Math.abs(v) < 1e-13) continue;
        rowCols.push(col);
        rowVals.push(v);
      }
      rowStart.push(rowCols.length);
    }
  }
  const m = rowStart.length - 1;

  // --- connected components of the column graph --------------------------------------
  const cuf = makeUF(nCols);
  for (let i = 0; i < m; i++) {
    const first = rowCols[rowStart[i]];
    for (let q = rowStart[i] + 1; q < rowStart[i + 1]; q++) {
      const a = cuf.find(first);
      const b = cuf.find(rowCols[q]);
      if (a !== b) cuf.parent[a] = b;
    }
  }
  const rowsOf = new Map();
  for (let i = 0; i < m; i++) {
    if (rowStart[i] === rowStart[i + 1]) continue; // emptied by the entry cut-off
    const root = cuf.find(rowCols[rowStart[i]]);
    const list = rowsOf.get(root);
    if (list) list.push(i); else rowsOf.set(root, [i]);
  }
  const colsOf = new Map();
  for (let c = 0; c < nCols; c++) {
    const root = cuf.find(c);
    if (!rowsOf.has(root)) continue; // isolated column: free, no row touches it
    const list = colsOf.get(root);
    if (list) list.push(c); else colsOf.set(root, [c]);
  }

  // --- rank + null space per component ---------------------------------------------
  const colDet = new Uint8Array(nCols);
  const local = new Int32Array(nCols).fill(-1);
  let rankTotal = 0;
  for (const [root, rows] of rowsOf) {
    const cols = colsOf.get(root);
    const nc = cols.length;
    const mc = rows.length;
    for (let j = 0; j < nc; j++) local[cols[j]] = j;
    const A = new Float64Array(mc * nc); // column-major
    for (let ri = 0; ri < mc; ri++) {
      const r = rows[ri];
      for (let q = rowStart[r]; q < rowStart[r + 1]; q++) A[local[rowCols[q]] * mc + ri] = rowVals[q];
    }
    const { rank, det } = classifyColumns(A, mc, nc, o.rankTol, o.detTol);
    rankTotal += rank;
    for (let j = 0; j < nc; j++) {
      if (det[j]) colDet[cols[j]] = 1;
      local[cols[j]] = -1;
    }
  }

  // --- report ------------------------------------------------------------------------
  const isDet = (vi) => colOf[vi] < 0 || colDet[colOf[vi]] === 1;
  const determined = new Set();
  const free = new Set();
  const note = (key, vi) => (isDet(vi) ? determined : free).add(key);
  const status = (vars) => {
    let d = 0;
    for (const vi of vars) if (isDet(vi)) d++;
    return d === vars.length ? 'full' : d === 0 ? 'free' : 'partial';
  };
  const entity = new Map();
  for (const p of M.pointList) {
    note(`${p.id}.x`, p.x);
    note(`${p.id}.y`, p.y);
    entity.set(p.id, status([p.x, p.y]));
  }
  for (const l of M.lineList) {
    entity.set(l.id, status([l.p1.x, l.p1.y, l.p2.x, l.p2.y]));
  }
  for (const e of M.circleList) {
    note(`${e.id}.r`, e.r);
    entity.set(e.id, status([e.c.x, e.c.y, e.r]));
  }
  for (const e of M.ellipseList) {
    note(`${e.id}.b`, e.b);
    entity.set(e.id, status([e.c.x, e.c.y, e.f.x, e.f.y, e.b]));
  }
  for (const b of M.splineList) {
    entity.set(b.id, status(b.poles.flatMap((q) => [q.x, q.y]))); // shape = its poles
  }
  for (const e of M.arcList) {
    note(`${e.id}.r`, e.r);
    note(`${e.id}.a0`, e.a0);
    note(`${e.id}.a1`, e.a1);
    entity.set(e.id, status([
      e.c.x, e.c.y, e.s.x, e.s.y, e.e.x, e.e.y, e.r, e.a0, e.a1,
    ]));
  }

  // planegcs style bookkeeping: unknowns = non-fixed parameters, rank = rank of the full
  // Jacobian (independent linear equalities removed by the presolve + the reduced rank)
  let unknowns = 0;
  for (let i = 0; i < nv; i++) if (!fix[i] && M.names[i] !== '#const') unknowns++;
  const dof = nCols - rankTotal;
  return {
    dof,
    determined,
    free,
    entity,
    rank: unknowns - dof,
    unknowns,
    unsupported,
    warnings: M.warnings,
  };
}

// ---------------------------------------------------------------------------------
// Debug / test hooks
// ---------------------------------------------------------------------------------

/**
 * Residual values and exact gradients of every general (non-presolved) constraint, in
 * the normalised internal coordinates (pass {scale:1, origin:[0,0]} for raw units).
 * @returns {{id:*, type:string, keys:string[], rows:{value:number, grad:number[]}[]}[]}
 */
export function debugResiduals(primitives, opts = {}) {
  const M = buildModel(primitives, { ...DEFAULT_OPTS, ...opts });
  const { general } = compileConstraints(M);
  return general.map((g) => ({
    id: g.c.id,
    type: g.c.type,
    keys: g.vars.map((vi) => M.names[vi]),
    rows: evalGeneral(g, M).map((r) => ({ value: r.v, grad: Array.from(r.g) })),
  }));
}

/**
 * The full, un-presolved Jacobian over all non-fixed geometry parameters (linear
 * equalities included as explicit rows).  Used to cross-check the presolve and the
 * factorisation against an independent SVD in the tests.
 * @returns {{keys:string[], rows:Float64Array[]}}
 */
export function debugJacobian(primitives, opts = {}) {
  const M = buildModel(primitives, { ...DEFAULT_OPTS, ...opts });
  const { eqPairs, general } = compileConstraints(M);
  const index = new Map();
  const keys = [];
  M.names.forEach((name, vi) => {
    if (M.fix[vi] || name === '#const') return;
    index.set(vi, keys.length);
    keys.push(name);
  });
  const rows = [];
  const push = (pairs) => {
    const row = new Float64Array(keys.length);
    for (const [vi, gv] of pairs) {
      const col = index.get(vi);
      if (col !== undefined) row[col] += gv;
    }
    rows.push(row);
  };
  for (let k = 0; k < eqPairs.length; k += 2) push([[eqPairs[k], 1], [eqPairs[k + 1], -1]]);
  for (const g of general) {
    for (const r of evalGeneral(g, M)) push(g.vars.map((vi, s) => [vi, r.g[s]]));
  }
  return { keys, rows };
}

