// GENERATIVE DESIGN's manufacturing methods as maps on the shape optimizer's densities (src/sim/topo/simp.js takes one
// as opts.post: after the projection, before the stiffness). They work brick by brick on the mesher's grid (each brick
// six tets; mesh.grid from src/sim/solid/mesher.js): a brick's density is its tets' mean, the method makes the bricks'
// densities something the shop can make, and each tet takes its brick's. Pure numbers.
//
//   manufacturingMap(mesh, method, {keep, empty}) -> {forward(xb) -> xp (a tet), backward(g) -> g (a tet), bricks, ...}
//     method {kind: 'unrestricted'}                                 -> null (no map)
//            {kind: 'cut2', dir}                                    2-axis cutting: one density down each column along dir
//                                                                   (a plate cut straight through: plasma, laser, waterjet)
//            {kind: 'mill3' | 'mill25', dirs: [dir...]}             milling: no undercut seen from any tool direction
//            {kind: 'additive', dir, overhang (degrees, 45)}        printed up along dir: nothing hangs out past the angle
//     dir: '+x' '-x' '+y' '-y' '+z' '-z' (milling: the side the tool comes from; additive: the way the part grows)
//   checks (the tests' and the outcome's own word on it), on tet densities and a threshold:
//     extrusionCheck(mesh, xp, dir) -> {ok, worst}            every column one density
//     undercutCheck(mesh, xp, dirs, {skip}) -> {ok, bad}      every empty brick reached from a tool direction
//     overhangCheck(mesh, xp, dir, overhang, {skip}) -> {ok, bad}  every solid brick above the plate held from below
// The manufacturing words people pick are in METHODS (labels, what each asks for).

export const METHODS = Object.freeze({
  unrestricted: { label: 'Unrestricted', short: 'Unrestricted', asks: [] },
  additive: { label: 'Additive', short: 'Additive', asks: ['dir', 'overhang'] },
  mill25: { label: '2.5-Axis Milling', short: '2.5-axis', asks: ['dirs', 'tool'] },
  mill3: { label: '3-Axis Milling', short: '3-axis', asks: ['dirs', 'tool'] },
  cut2: { label: '2-Axis Cutting', short: '2-axis cut', asks: ['dir', 'thickness'] },
});
export const DIRS = Object.freeze(['+z', '-z', '+x', '-x', '+y', '-y']);
/** A direction word -> {axis 0..2, sign ±1}. */
export function dirOf(d) {
  const m = /^([+-])([xyz])$/.exec(String(d || '+z').toLowerCase());
  if (!m) throw new Error(`A direction is one of ${DIRS.join(', ')}, not "${d}"`);
  return { axis: 'xyz'.indexOf(m[2]), sign: m[1] === '+' ? 1 : -1 };
}

/** The grid's bricks that hold tets: each brick's tets, its (i, j, k), and its middle. */
export function brickTable(mesh) {
  const g = mesh.grid;
  if (!g) throw new Error('The mesh has no brick grid (made by an older mesher)');
  const nx = g.gx.length - 1, ny = g.gy.length - 1;
  const ne = mesh.tets.length / 10;
  const index = new Map();
  const cells = [], tets = [];
  const of = new Int32Array(ne);
  for (let e = 0; e < ne; e++) {
    const c = g.cell[e];
    let b = index.get(c);
    if (b === undefined) { b = cells.length; index.set(c, b); cells.push(c); tets.push([]); }
    tets[b].push(e);
    of[e] = b;
  }
  const nb = cells.length;
  const ijk = new Int32Array(3 * nb), mid = new Float64Array(3 * nb), size = new Float64Array(3 * nb);
  for (let b = 0; b < nb; b++) {
    const c = cells[b], i = c % nx, j = Math.floor(c / nx) % ny, k = Math.floor(c / (nx * ny));
    ijk[3 * b] = i; ijk[3 * b + 1] = j; ijk[3 * b + 2] = k;
    mid[3 * b] = (g.gx[i] + g.gx[i + 1]) / 2; mid[3 * b + 1] = (g.gy[j] + g.gy[j + 1]) / 2; mid[3 * b + 2] = (g.gz[k] + g.gz[k + 1]) / 2;
    size[3 * b] = g.gx[i + 1] - g.gx[i]; size[3 * b + 1] = g.gy[j + 1] - g.gy[j]; size[3 * b + 2] = g.gz[k + 1] - g.gz[k];
  }
  return { nb, cells, tets, of, ijk, mid, size, index, dims: [nx, ny, g.gz.length - 1] };
}

/** Bricks in columns along an axis: each column's bricks in order of their index on that axis (low to high). */
export function columnsOf(T, axis) {
  const cols = new Map();
  const [p, q] = [0, 1, 2].filter((a) => a !== axis);
  for (let b = 0; b < T.nb; b++) {
    const key = T.ijk[3 * b + p] * 100003 + T.ijk[3 * b + q];
    let l = cols.get(key);
    if (!l) cols.set(key, (l = []));
    l.push(b);
  }
  const out = [];
  for (const l of cols.values()) out.push(l.sort((a, b) => T.ijk[3 * a + axis] - T.ijk[3 * b + axis]));
  return out;
}

// brick means of tet values and back
function brickMean(T, xb, B) {
  for (let b = 0; b < T.nb; b++) { let s = 0; const l = T.tets[b]; for (const e of l) s += xb[e]; B[b] = s / l.length; }
  return B;
}
function toTets(T, P, out) { for (let b = 0; b < T.nb; b++) for (const e of T.tets[b]) out[e] = P[b]; return out; }
function fromTets(T, g, G) { G.fill(0); for (let b = 0; b < T.nb; b++) for (const e of T.tets[b]) G[b] += g[e]; return G; }
function backTets(T, gB, out) { for (let b = 0; b < T.nb; b++) { const l = T.tets[b], s = gB[b] / l.length; for (const e of l) out[e] = s; } return out; }

/** Bricks forced solid (any tet kept) or empty (any tet kept empty). */
function forcedBricks(T, keep, empty) {
  const k = new Uint8Array(T.nb), z = new Uint8Array(T.nb);
  for (let b = 0; b < T.nb; b++) for (const e of T.tets[b]) { if (keep?.[e]) k[b] = 1; if (empty?.[e]) z[b] = 1; }
  return { k, z };
}

/**
 * The map of a manufacturing method (null for Unrestricted). Each forward() remembers which brick decided each brick
 * (a column's mean, the highest density toward the tool, the brick holding it up), so backward() is its exact
 * sub-gradient at that point.
 */
export function manufacturingMap(mesh, method, { keep = null, empty = null } = {}) {
  const kind = method?.kind || 'unrestricted';
  if (kind === 'unrestricted') return null;
  const T = brickTable(mesh);
  const ne = mesh.tets.length / 10;
  const B = new Float64Array(T.nb), P = new Float64Array(T.nb), gB = new Float64Array(T.nb), gP = new Float64Array(T.nb);
  const xp = new Float64Array(ne), gx = new Float64Array(ne);
  const forced = forcedBricks(T, keep, empty);
  if (kind === 'cut2') {
    const { axis } = dirOf(method.dir);
    // the plate: the bricks between its faces (method.slab {s0, s1} along the cut; all of them when not given)
    const inPlate = (b) => !method.slab || (T.mid[3 * b + axis] >= method.slab.s0 - 1e-9 && T.mid[3 * b + axis] <= method.slab.s1 + 1e-9);
    const cols = columnsOf(T, axis).map((l) => l.filter(inPlate)).filter((l) => l.length);
    const outside = [];
    for (let b = 0; b < T.nb; b++) if (!inPlate(b)) outside.push(b);
    // a column the preserve geometry is in is kept all through; one an obstacle is in is cut out all through
    const fixedCol = cols.map((l) => (l.some((b) => forced.k[b]) ? 1 : l.some((b) => forced.z[b]) ? 0 : -1));
    return {
      kind, T, cols, axis,
      forward(xb) {
        brickMean(T, xb, B);
        cols.forEach((l, c) => { let s = 0; for (const b of l) s += B[b]; s = fixedCol[c] >= 0 ? fixedCol[c] : s / l.length; for (const b of l) P[b] = s; });
        for (const b of outside) P[b] = 0;
        return toTets(T, P, xp);
      },
      backward(g) {
        fromTets(T, g, gP);
        gB.fill(0);
        cols.forEach((l, c) => { if (fixedCol[c] >= 0) return; let s = 0; for (const b of l) s += gP[b]; s /= l.length; for (const b of l) gB[b] = s; });
        return backTets(T, gB, gx);
      },
    };
  }
  if (kind === 'mill3' || kind === 'mill25') {
    const dirs = (method.dirs?.length ? method.dirs : ['+z']).map(dirOf);
    // per direction: the columns along its axis, walked from the tool's side
    const walks = dirs.map(({ axis, sign }) => ({ axis, sign, cols: columnsOf(T, axis).map((l) => (sign > 0 ? l.slice().reverse() : l)) }));
    const src = new Int32Array(T.nb), best = walks.map(() => new Float64Array(T.nb)), arg = walks.map(() => new Int32Array(T.nb));
    return {
      kind, T, dirs,
      forward(xb) {
        brickMean(T, xb, B);
        walks.forEach((w, d) => {
          const C = best[d], A = arg[d];
          for (const l of w.cols) {
            let m = 0, am = -1, prevK = null;
            for (const b of l) {
              // a gap in the column (a brick of no body between): the tool passes through air there, nothing carries over
              const kk = T.ijk[3 * b + w.axis];
              if (prevK !== null && Math.abs(kk - prevK) > 1) { m = 0; am = -1; }
              prevK = kk;
              // a brick kept empty (an obstacle) is not material the tool must leave: it carries nothing
              const val = forced.z[b] ? 0 : B[b];
              if (am < 0 || val > m) { m = val; am = b; }
              C[b] = m; A[b] = am < 0 ? b : am;
            }
          }
        });
        for (let b = 0; b < T.nb; b++) {
          let d0 = 0;
          for (let d = 1; d < walks.length; d++) if (best[d][b] < best[d0][b]) d0 = d;
          P[b] = best[d0][b]; src[b] = arg[d0][b];
        }
        return toTets(T, P, xp);
      },
      backward(g) {
        fromTets(T, g, gP);
        gB.fill(0);
        for (let b = 0; b < T.nb; b++) gB[src[b]] += gP[b];
        return backTets(T, gB, gx);
      },
    };
  }
  if (kind === 'additive') {
    const { axis, sign } = dirOf(method.dir || '+z');
    const ang = ((method.overhang ?? 45) * Math.PI) / 180;
    const layers = layersOf(T, axis, sign);
    const supp = supportsOf(T, layers, axis, ang);
    const src = new Int32Array(T.nb);
    return {
      kind, T, axis, sign, layers, supp,
      forward(xb) {
        brickMean(T, xb, B);
        for (const L of layers) for (const b of L) {
          const S = supp[b];
          if (!S) { P[b] = B[b]; src[b] = -1; continue; }
          let m = 0, am = -1;
          for (const s of S) { const ps = forced.k[s] ? 1 : P[s]; if (ps > m || am < 0) { m = ps; am = s; } }
          if (B[b] <= m) { P[b] = B[b]; src[b] = -1; } else { P[b] = m; src[b] = forced.k[am] ? -2 : am; }
        }
        return toTets(T, P, xp);
      },
      backward(g) {
        fromTets(T, g, gP);
        gB.fill(0);
        for (let li = layers.length - 1; li >= 0; li--) for (const b of layers[li]) {
          if (src[b] === -1) gB[b] += gP[b];
          else if (src[b] >= 0) gP[src[b]] += gP[b];
        }
        return backTets(T, gB, gx);
      },
    };
  }
  throw new Error(`Unknown manufacturing method "${kind}"`);
}

/** Bricks in build layers (from the plate up): layer = the brick's index on the axis, from the build side. */
export function layersOf(T, axis, sign) {
  const by = new Map();
  for (let b = 0; b < T.nb; b++) { const k = T.ijk[3 * b + axis]; let l = by.get(k); if (!l) by.set(k, (l = [])); l.push(b); }
  const ks = [...by.keys()].sort((a, b) => a - b);
  if (sign < 0) ks.reverse();
  return ks.map((k) => by.get(k));
}

/**
 * Each brick's supports: the bricks of the layer right below it (one grid step toward the plate) whose middles are
 * within the layer's height / tan(overhang) sideways — at 45° the one under it and its four side neighbours. The
 * first layer stands on the plate (null).
 */
export function supportsOf(T, layers, axis, ang) {
  const supp = new Array(T.nb).fill(null);
  const [p, q] = [0, 1, 2].filter((a) => a !== axis);
  for (let li = 1; li < layers.length; li++) {
    const below = layers[li - 1];
    const kBelow = T.ijk[3 * below[0] + axis], kHere = T.ijk[3 * layers[li][0] + axis];
    // a layer with no bricks right below it (the grid skips): nothing there holds it up but the bricks one step down
    const adjacent = Math.abs(kBelow - kHere) === 1;
    const at = new Map();
    for (const s of below) at.set(T.ijk[3 * s + p] * 100003 + T.ijk[3 * s + q], s);
    for (const b of layers[li]) {
      if (!adjacent) { supp[b] = []; continue; }
      const dz = Math.abs(T.mid[3 * b + axis] - T.mid[3 * below[0] + axis]);
      const reach = dz / Math.tan(ang) * (1 + 1e-6);
      const out = [];
      const ib = T.ijk[3 * b + p], jb = T.ijk[3 * b + q];
      // look outward on the grid until the middles are beyond the reach
      for (let di = -3; di <= 3; di++) for (let dj = -3; dj <= 3; dj++) {
        const s = at.get((ib + di) * 100003 + (jb + dj));
        if (s === undefined) continue;
        const d = Math.hypot(T.mid[3 * s + p] - T.mid[3 * b + p], T.mid[3 * s + q] - T.mid[3 * b + q]);
        if (d <= reach + 1e-9) out.push(s);
      }
      supp[b] = out;
    }
  }
  return supp;
}

// ------------------------------------------------------------------ checks (on tet densities at a threshold)
const brickSolid = (T, xp, th) => { const s = new Uint8Array(T.nb); for (let b = 0; b < T.nb; b++) { let m = 0; for (const e of T.tets[b]) m += xp[e]; s[b] = m / T.tets[b].length >= th ? 1 : 0; } return s; };

/** 2-axis cutting: each column along dir one density (the same section all the way through the plate). */
export function extrusionCheck(mesh, xp, dir, { tol = 1e-9, slab = null } = {}) {
  const T = brickTable(mesh), { axis } = dirOf(dir);
  let worst = 0;
  for (const l0 of columnsOf(T, axis)) {
    const l = slab ? l0.filter((b) => T.mid[3 * b + axis] >= slab.s0 - 1e-9 && T.mid[3 * b + axis] <= slab.s1 + 1e-9) : l0;
    if (!l.length) continue;
    const vals = l.flatMap((b) => T.tets[b].map((e) => xp[e]));
    worst = Math.max(worst, Math.max(...vals) - Math.min(...vals));
  }
  return { ok: worst <= tol, worst };
}

/** Milling: every empty brick can be reached from one of the tool directions (nothing solid between it and the tool). */
export function undercutCheck(mesh, xp, dirs, { threshold = 0.5, skip = null } = {}) {
  const T = brickTable(mesh), solid = brickSolid(T, xp, threshold);
  const D = dirs.map(dirOf);
  const reach = D.map(({ axis, sign }) => {
    const ok = new Uint8Array(T.nb);
    for (const l0 of columnsOf(T, axis)) {
      const l = sign > 0 ? l0.slice().reverse() : l0;
      let clear = true, prevK = null;
      for (const b of l) {
        const kk = T.ijk[3 * b + axis];
        if (prevK !== null && Math.abs(kk - prevK) > 1) clear = true;
        prevK = kk;
        if (solid[b]) clear = false;
        ok[b] = clear ? 1 : 0;
      }
    }
    return ok;
  });
  const bad = [];
  for (let b = 0; b < T.nb; b++) if (!solid[b] && !(skip && T.tets[b].some((e) => skip[e])) && !reach.some((r) => r[b])) bad.push(b);
  return { ok: !bad.length, bad, bricks: T.nb };
}

/** Additive: every solid brick above the first layer has a solid brick holding it up within the overhang angle. */
export function overhangCheck(mesh, xp, dir, overhang = 45, { threshold = 0.5, skip = null } = {}) {
  const T = brickTable(mesh), solid = brickSolid(T, xp, threshold);
  const { axis, sign } = dirOf(dir);
  const layers = layersOf(T, axis, sign);
  const supp = supportsOf(T, layers, axis, (overhang * Math.PI) / 180);
  const bad = [];
  for (let b = 0; b < T.nb; b++) {
    if (!solid[b] || !supp[b] || (skip && T.tets[b].some((e) => skip[e]))) continue;
    if (!supp[b].some((s) => solid[s] || (skip && T.tets[s].some((e) => skip[e])))) bad.push(b);
  }
  return { ok: !bad.length, bad, bricks: T.nb };
}
