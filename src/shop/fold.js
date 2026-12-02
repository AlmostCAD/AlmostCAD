// fold.js - fold a flat sheet-metal pattern into its bent shape, at any set of bend angles.
// PURE math: no three.js, no DOM. Plain arrays and Float32Array. Units: inches in, degrees at the API
// (radians inside). The flat lies in its own frame: x, y in the sheet plane, z along the sheet normal,
// the material at z in [-T, 0] (A side z = 0, B side z = -T).
//
// How it works: prepareFold() cuts the flat into triangles along every bend strip edge (and arcSteps
// lines inside each strip), finds the panels between the strips and the tree of panels from the
// stationary one, and orients each bend. foldMesh() then moves every vertex by the bend maps along
// the chain of bends that leads to its panel - cheap enough to run every animation frame.

// ---- small helpers (plain arrays) ----

const EPS = 1e-9;          // cross-product slack for the outline work (square inches)
const LINE_EPS = 1e-7;     // a point this close to a cut line counts as on it (inches)

function area2(a, b, c) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }
function same(a, b) { return a[0] === b[0] && a[1] === b[1]; }
function dist2(a, b) { return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2; }
function signedArea(ring) {
  let s = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}
function inTriangle(a, b, c, p) {   // inside or on the edge of the counter-clockwise triangle abc
  return area2(a, b, p) >= -EPS && area2(b, c, p) >= -EPS && area2(c, a, p) >= -EPS;
}
function crosses(p1, p2, p3, p4) {  // the two segments cross each other properly (not just touch)
  const d1 = area2(p3, p4, p1), d2 = area2(p3, p4, p2), d3 = area2(p1, p2, p3), d4 = area2(p1, p2, p4);
  return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS));
}
function insideRings(p, rings) {    // even-odd: inside the outline and outside every cut-out
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, n = ring.length, j = n - 1; i < n; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
  }
  return inside;
}

// ---- cutting the flat: polygon ear clipping ----

function bridgeVisible(m, q, edgeRings, matterRings) {   // can a bridge run from m to q through the material?
  for (const ring of edgeRings) {
    for (let i = 0, n = ring.length; i < n; i++) {
      if (crosses(m, q, ring[i], ring[(i + 1) % n])) return false;
    }
  }
  return insideRings([(m[0] + q[0]) / 2, (m[1] + q[1]) / 2], matterRings);
}

function bridgeHole(poly, hole, holes, outer) {   // join one cut-out to the outline with a zero-width bridge
  let mi = 0;
  for (let i = 1; i < hole.length; i++) if (hole[i][0] > hole[mi][0]) mi = i;
  const m = hole[mi];
  const order = poly.map((p, i) => i).sort((i, j) => dist2(poly[i], m) - dist2(poly[j], m));
  for (const qi of order) {
    const q = poly[qi];
    if (same(q, m) || !bridgeVisible(m, q, [poly, ...holes], [outer, ...holes])) continue;
    const out = poly.slice(0, qi + 1);
    for (let k = 0; k <= hole.length; k++) out.push(hole[(mi + k) % hole.length]);
    out.push(q);
    for (let i = qi + 1; i < poly.length; i++) out.push(poly[i]);
    return out;
  }
  throw new Error('A cut-out in the flat cannot be joined to its outline - check for lines that cross each other.');
}

function earClip(poly) {   // counter-clockwise ring (bridges allowed) -> [[a, b, c], ...] of [x, y] points
  const n0 = poly.length, prev = new Int32Array(n0), next = new Int32Array(n0), tris = [];
  for (let i = 0; i < n0; i++) { prev[i] = (i + n0 - 1) % n0; next[i] = (i + 1) % n0; }
  let n = n0, i = 0, stuck = 0, force = false, guard = 20 * n0 * n0 + 100;
  while (n > 3 && guard-- > 0) {
    const a = poly[prev[i]], b = poly[i], c = poly[next[i]];
    const cr = area2(a, b, c);
    let take = false, emit = false;
    if (Math.abs(cr) <= EPS) {
      // a doubled-back point (a bridge, a repeated point): drop it. A point on a straight run between its
      // neighbours may already be a corner of triangles cut before: dropping it would leave a T-junction there, so
      // it waits for another ear to change its neighbours (only when nothing else can go, a flat triangle keeps it)
      const straight = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) > 0;
      if (!straight) take = true;
      else if (force) { take = true; emit = true; }
    }
    else if (cr > 0) {
      emit = true;
      if (!force) {
        for (let j = next[next[i]]; j !== prev[i]; j = next[j]) {
          const p = poly[j];
          if (!same(p, a) && !same(p, b) && !same(p, c) && inTriangle(a, b, c, p)) { emit = false; break; }
        }
      }
      take = emit;
    }
    if (take) {
      if (emit) tris.push([a, b, c]);
      next[prev[i]] = next[i]; prev[next[i]] = prev[i];
      i = prev[i]; n--; stuck = 0; force = false;
    } else {
      i = next[i];
      if (++stuck > n) {
        if (force) throw new Error('The flat outline crosses itself and cannot be cut into triangles.');
        force = true; stuck = 0;
      }
    }
  }
  if (n === 3) {
    const a = poly[prev[i]], b = poly[i], c = poly[next[i]];
    if (area2(a, b, c) > EPS) tris.push([a, b, c]);
  }
  return tris;
}

function triangulate(outerIn, holesIn) {   // the outline with its cut-outs -> counter-clockwise [x, y] triangles
  const outer = outerIn.map((p) => [p[0], p[1]]);
  if (signedArea(outer) < 0) outer.reverse();
  const holes = holesIn.filter((h) => h.length >= 3).map((h) => {
    const r = h.map((p) => [p[0], p[1]]);
    if (signedArea(r) > 0) r.reverse();   // cut-outs run clockwise
    return r;
  });
  const sorted = holes.slice().sort((a, b) => Math.max(...b.map((p) => p[0])) - Math.max(...a.map((p) => p[0])));
  let poly = outer;
  for (const h of sorted) poly = bridgeHole(poly, h, holes, outer);
  return earClip(poly);
}

// ---- cutting the flat along the strip edges ----

// The mesh being cut: shared vertices (one id per exact [x, y]) and the pieces of the flat, each piece a
// convex polygon (a list of vertex ids, counter-clockwise). Every cut keeps the pieces convex, and the
// pieces are only turned into triangles at the end, so the triangle count stays small.
function makeMesh(tris) {
  const xs = [], ys = [], index = new Map(), pieces = [];
  const vid = (x, y) => {
    const key = x + ',' + y;
    let i = index.get(key);
    if (i === undefined) { i = xs.length; xs.push(x); ys.push(y); index.set(key, i); }
    return i;
  };
  for (const [a, b, c] of tris) pieces.push([vid(a[0], a[1]), vid(b[0], b[1]), vid(c[0], c[1])]);
  return { xs, ys, vid, pieces, tris: [] };
}

// Cut every piece along one line, only where the line crosses an edge inside its extent [t0, t1].
// A cut point is worked out from the edge's lexicographically smaller end, so both pieces that share the
// edge get the very same vertex (no cracks, no T-junctions). When a piece is crossed at one marked edge
// only, the vertex is still put into its outline (so its neighbour fits) but the piece is not split.
function cutByLine(mesh, line) {
  const { xs, ys } = mesh;
  const { px, py, dx, dy, t0, t1 } = line;
  const dist = (v) => (xs[v] - px) * -dy + (ys[v] - py) * dx;
  const sideOf = (v) => { const d = dist(v); return d > LINE_EPS ? 1 : d < -LINE_EPS ? -1 : 0; };
  const cache = new Map();
  const cross = (a, b) => {
    const aLow = xs[a] < xs[b] || (xs[a] === xs[b] && ys[a] < ys[b]);
    const lo = aLow ? a : b, hi = aLow ? b : a, key = lo + ',' + hi;
    let m = cache.get(key);
    if (m === undefined) {
      const dl = dist(lo), dh = dist(hi), k = dl / (dl - dh);
      const x = xs[lo] + k * (xs[hi] - xs[lo]), y = ys[lo] + k * (ys[hi] - ys[lo]);
      const t = (x - px) * dx + (y - py) * dy;
      m = t >= t0 - LINE_EPS && t <= t1 + LINE_EPS ? mesh.vid(x, y) : -1;
      cache.set(key, m);
    }
    return m;
  };
  const out = [];
  for (const piece of mesh.pieces) {
    const n = piece.length, sd = piece.map(sideOf);
    if (!sd.includes(1) || !sd.includes(-1)) { out.push(piece); continue; }
    const ring = [], on = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (sd[i] === 0) on.push(ring.length);
      ring.push(piece[i]);
      if (sd[i] * sd[j] < 0) {
        const m = cross(piece[i], piece[j]);
        if (m >= 0) { on.push(ring.length); ring.push(m); }
      }
    }
    if (on.length !== 2) { out.push(ring); continue; }
    const A = [], B = [], m = ring.length;
    for (let i = on[0]; ; i = (i + 1) % m) { A.push(ring[i]); if (i === on[1]) break; }
    for (let i = on[1]; ; i = (i + 1) % m) { B.push(ring[i]); if (i === on[0]) break; }
    if (A.length < 3 || B.length < 3) out.push(ring); else out.push(A, B);
  }
  mesh.pieces = out;
}

// Turn the pieces into triangles: each piece is fanned from the corner that leaves the best smallest
// triangle (so a point on a straight side never makes a flat triangle).
function meshTriangles(mesh) {
  const { xs, ys } = mesh, out = [];
  const pt = (v) => [xs[v], ys[v]];
  for (const poly of mesh.pieces) {
    const n = poly.length;
    let best = 0, bestLow = -Infinity;
    if (n > 3) {
      for (let a = 0; a < n; a++) {
        let low = Infinity;
        for (let i = 1; i < n - 1; i++) low = Math.min(low, area2(pt(poly[a]), pt(poly[(a + i) % n]), pt(poly[(a + i + 1) % n])));
        if (low > bestLow) { bestLow = low; best = a; }
      }
    }
    if (n > 3 && bestLow <= 1e-12) { clipKeepingPoints(poly, pt, out); continue; }
    for (let i = 1; i < n - 1; i++) out.push(poly[best], poly[(best + i) % n], poly[(best + i + 1) % n]);
  }
  mesh.tris = out;
}

// A convex piece with a point on every side that a fan would make flat: clip the biggest corner each time.
// Every point is kept, so the neighbours that share a side still fit.
function clipKeepingPoints(poly, pt, out) {
  const ring = poly.slice();
  while (ring.length > 3) {
    const n = ring.length;
    let k = -1, biggest = 0;
    for (let i = 0; i < n; i++) {
      const ar = area2(pt(ring[(i + n - 1) % n]), pt(ring[i]), pt(ring[(i + 1) % n]));
      if (ar > biggest) { biggest = ar; k = i; }
    }
    if (k < 0) break;
    out.push(ring[(k + n - 1) % n], ring[k], ring[(k + 1) % n]);
    ring.splice(k, 1);
  }
  for (let i = 1; i < ring.length - 1; i++) out.push(ring[0], ring[i], ring[i + 1]);
}

// The geometry of one bend: unit l along the bend lines, unit m across the strip from the start line to
// the end line, the width of the strip, and the cut lines (both edges and arcSteps - 1 lines between).
function bendGeometry(b, id, arcSteps) {
  const [s0, s1] = b.start, [e0, e1] = b.end;
  let lx = s1[0] - s0[0], ly = s1[1] - s0[1];
  const len = Math.hypot(lx, ly);
  if (!(len > 1e-9)) throw new Error('Bend ' + (id + 1) + ' has no length in the flat.');
  lx /= len; ly /= len;
  let mx = -ly, my = lx;
  let width = (e0[0] - s0[0]) * mx + (e0[1] - s0[1]) * my;
  if (width < 0) { mx = -mx; my = -my; width = -width; }
  if (!(width > 1e-9)) throw new Error('Bend ' + (id + 1) + ' has no width in the flat.');
  const ue = [(e0[0] - s0[0]) * lx + (e0[1] - s0[1]) * ly, (e1[0] - s0[0]) * lx + (e1[1] - s0[1]) * ly];
  const uLo = Math.min(0, len, ...ue), uHi = Math.max(0, len, ...ue);
  // from the start edge across to the end edge: cutting in this order keeps the leftover triangles few
  const lines = [];
  for (let i = 0; i <= arcSteps; i++) {
    if (i === arcSteps) lines.push({ px: e0[0], py: e0[1], dx: lx, dy: ly, t0: Math.min(0, ue[1] - ue[0]), t1: Math.max(0, ue[1] - ue[0]) });
    else lines.push({ px: s0[0] + mx * width * i / arcSteps, py: s0[1] + my * width * i / arcSteps, dx: lx, dy: ly, t0: 0, t1: len });
  }
  const ba = b.ba > 1e-9 ? b.ba : width;
  return { id, s0, lx, ly, mx, my, len, width, ba, uLo, uHi, lines };
}

function inStrip(g, x, y) {   // is the point inside the strip's rectangle (not on its edges)?
  const s = (x - g.s0[0]) * g.mx + (y - g.s0[1]) * g.my, u = (x - g.s0[0]) * g.lx + (y - g.s0[1]) * g.ly;
  return s > 1e-6 && s < g.width - 1e-6 && u > g.uLo - 1e-6 && u < g.uHi + 1e-6;
}

// ---- strips, panels and the panel tree ----

function edgeKey(a, b) { return a < b ? a * 4194304 + b : b * 4194304 + a; }
function find(parent, i) {
  while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
  return i;
}
function join(parent, a, b) {
  const ra = find(parent, a), rb = find(parent, b);
  if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
}
function triArea(mesh, t) {
  const { xs, ys, tris } = mesh, a = tris[3 * t], b = tris[3 * t + 1], c = tris[3 * t + 2];
  return area2([xs[a], ys[a]], [xs[b], ys[b]], [xs[c], ys[c]]) / 2;
}

// Sort the cut triangles into strips and panels, and walk the panel tree from the stationary panel.
// -> { region (per triangle: bend id when in a strip, else -1), group (per triangle: panel id or -1),
//      nPanels, from, to, flip, parent (bend into each panel, -1 = stationary), order (bends, nearest the
//      stationary panel first), depth (per panel), stationary (panel id), stripEdges }
function buildTopology(mesh, geoms, stationaryPt) {
  const { xs, ys, tris } = mesh, nT = tris.length / 3, nB = geoms.length;
  const region = new Int32Array(nT).fill(-1);
  for (let t = 0; t < nT; t++) {
    const cx = (xs[tris[3 * t]] + xs[tris[3 * t + 1]] + xs[tris[3 * t + 2]]) / 3;
    const cy = (ys[tris[3 * t]] + ys[tris[3 * t + 1]] + ys[tris[3 * t + 2]]) / 3;
    for (const g of geoms) if (inStrip(g, cx, cy)) { region[t] = g.id; break; }
  }
  const edges = new Map();
  for (let t = 0; t < nT; t++) {
    for (let k = 0; k < 3; k++) {
      const key = edgeKey(tris[3 * t + k], tris[3 * t + (k + 1) % 3]), list = edges.get(key);
      if (list) list.push(t); else edges.set(key, [t]);
    }
  }
  // pieces of the flat outside the strips: triangles that share an edge are one piece
  const parent = Int32Array.from({ length: nT }, (_, i) => i);
  for (const list of edges.values()) {
    if (list.length === 2 && region[list[0]] < 0 && region[list[1]] < 0) join(parent, list[0], list[1]);
  }
  // the pieces touching each long edge of each strip (all pieces on one side bend as one panel)
  const sides = geoms.map(() => [[], []]), stripEdges = [];
  for (let t = 0; t < nT; t++) {
    if (region[t] < 0) continue;
    const g = geoms[region[t]];
    for (let k = 0; k < 3; k++) {
      const a = tris[3 * t + k], b = tris[3 * t + (k + 1) % 3];
      const other = edges.get(edgeKey(a, b)).find((n) => region[n] < 0);
      if (other === undefined) continue;
      const mid = ((xs[a] + xs[b]) / 2 - g.s0[0]) * g.mx + ((ys[a] + ys[b]) / 2 - g.s0[1]) * g.my;
      const sd = Math.abs(mid) < 1e-6 ? 0 : Math.abs(mid - g.width) < 1e-6 ? 1 : -1;
      if (sd < 0) continue;
      sides[g.id][sd].push(other);
      stripEdges.push(a, b);
    }
  }
  for (const pair of sides) for (const s of pair) for (let i = 1; i < s.length; i++) join(parent, s[0], s[i]);
  const group = new Int32Array(nT).fill(-1), ids = new Map(), area = [];
  for (let t = 0; t < nT; t++) {
    if (region[t] >= 0) continue;
    const r = find(parent, t);
    if (!ids.has(r)) { ids.set(r, ids.size); area.push(0); }
    group[t] = ids.get(r);
    area[group[t]] += triArea(mesh, t);
  }
  const nPanels = ids.size, adj = Array.from({ length: nPanels }, () => []), ends = [];
  for (let k = 0; k < nB; k++) {
    const ga = sides[k][0].length ? group[sides[k][0][0]] : -1, gb = sides[k][1].length ? group[sides[k][1][0]] : -1;
    if (ga < 0 || gb < 0) throw new Error('Bend ' + (k + 1) + ' does not separate two faces of the flat - it needs material on both sides of its strip.');
    if (ga === gb) throw new Error('Bend ' + (k + 1) + ' has the same face on both sides - the flat folds back onto itself.');
    ends.push([ga, gb]);
    adj[ga].push(k); adj[gb].push(k);
  }
  let stationary = -1;
  for (let t = 0; t < nT && stationary < 0; t++) {
    if (region[t] >= 0) continue;
    const P = (v) => [xs[v], ys[v]];
    if (inTriangle(P(tris[3 * t]), P(tris[3 * t + 1]), P(tris[3 * t + 2]), stationaryPt)) stationary = group[t];
  }
  if (stationary < 0) stationary = area.indexOf(Math.max(...area));
  const from = new Int32Array(nB), to = new Int32Array(nB), flip = new Uint8Array(nB), used = new Uint8Array(nB);
  const pParent = new Int32Array(nPanels).fill(-1), depth = new Int32Array(nPanels), seen = new Uint8Array(nPanels), order = [];
  const queue = [stationary];
  seen[stationary] = 1;
  for (let qi = 0; qi < queue.length; qi++) {
    const g = queue[qi];
    for (const k of adj[g]) {
      if (used[k]) continue;
      used[k] = 1;
      const h = ends[k][0] === g ? ends[k][1] : ends[k][0];
      if (seen[h]) throw new Error('Bend ' + (k + 1) + ' closes a loop of faces - a flat that folds into a ring cannot be unfolded or refolded.');
      seen[h] = 1; from[k] = g; to[k] = h; flip[k] = ends[k][0] === g ? 0 : 1;
      pParent[h] = k; depth[h] = depth[g] + 1; order.push(k); queue.push(h);
    }
  }
  if (queue.length < nPanels) throw new Error('The flat has ' + (nPanels - queue.length) + ' loose piece(s) that no bend joins to the rest.');
  return { region, group, nPanels, area, from, to, flip, parent: pParent, order, depth, stationary, stripEdges };
}

// ---- the bend maps: strip-aware map and the rigid map beyond the strip ----

function angleOf(angles, k) {   // degrees of bend k from an array or an { id: deg } object (missing = flat)
  const v = angles ? Number(angles[k]) : 0;
  return Number.isFinite(v) && v > 0 ? v : 0;
}

// Set one bend's numbers for an angle in degrees. The strip keeps its width (the arc length), so a bend
// that is only part closed has a larger radius, like air bending: neutral radius = ba / angle.
function setBendAngle(c, deg) {
  const a = deg * Math.PI / 180;
  c.a = a;
  c.sa = a === 0 ? 0 : Math.sin(a);
  c.ca = a === 0 ? 1 : Math.cos(a);
  c.rin = a === 0 ? 0 : Math.max(0, c.BA / a - c.K * c.T);
}

// The strip-aware map in a bend's cross-section. s runs along the sheet from the 'from' edge of the strip,
// w is the depth (0 on the A side, -T on the B side). Writes r = [S, W, sin phi, cos phi]: the folded point
// along m (across the strip) and along n (the sheet normal), and the turn at that point. A down bend is
// an up bend seen in a mirror, so it reuses the same arithmetic with the depth flipped.
function stripMap(c, s, w, r) {
  if (c.a === 0 || s <= 0) { r[0] = s; r[1] = w; r[2] = 0; r[3] = 1; return; }
  const wu = c.up ? w : -c.T - w;
  const beyond = s >= c.BA, phi = beyond ? c.a : c.a * s / c.BA;
  const sinP = beyond ? c.sa : Math.sin(phi), cosP = beyond ? c.ca : Math.cos(phi);
  const sh = Math.sin(phi / 2);
  let S = (c.rin - wu) * sinP, W = 2 * c.rin * sh * sh + wu * cosP;
  if (beyond) { S += (s - c.BA) * c.ca; W += (s - c.BA) * c.sa; }
  r[0] = S; r[1] = c.up ? W : -c.T - W; r[2] = sinP; r[3] = cosP;
}

// The rigid map beyond a bend's strip as a 3x4 row-major matrix in the flat frame (rotate by the angle
// about the bend line, then carry along). Worked out from the strip map, which is affine out there.
function rigidMatrix(c, g, M, o) {
  if (c.a === 0) { setIdentity(M, o); return; }
  const r = c.r;
  stripMap(c, c.BA, 0, r); const S0 = r[0], W0 = r[1];
  stripMap(c, c.BA + 1, 0, r); const a11 = r[0] - S0, a21 = r[1] - W0;
  stripMap(c, c.BA, 1, r); const a12 = r[0] - S0, a22 = r[1] - W0;
  const { lx, ly, mx, my, ox, oy } = g;
  const xx = lx * lx + a11 * mx * mx, xy = lx * ly + a11 * mx * my, xz = a21 * mx;
  const yx = ly * lx + a11 * my * mx, yy = ly * ly + a11 * my * my, yz = a21 * my;
  const zx = a12 * mx, zy = a12 * my, zz = a22;
  const ts = S0 - a11 * c.BA, tw = W0 - a21 * c.BA;
  M[o] = xx; M[o + 1] = yx; M[o + 2] = zx; M[o + 3] = ox + ts * mx - (ox * xx + oy * yx);
  M[o + 4] = xy; M[o + 5] = yy; M[o + 6] = zy; M[o + 7] = oy + ts * my - (ox * xy + oy * yy);
  M[o + 8] = xz; M[o + 9] = yz; M[o + 10] = zz; M[o + 11] = tw - (ox * xz + oy * yz);
}

function setIdentity(M, o) {
  M.fill(0, o, o + 12);
  M[o] = 1; M[o + 5] = 1; M[o + 10] = 1;
}

function compose(out, oo, A, ao, B, bo) {   // out = A after B (B applied first); out must not overlap A or B
  for (let i = 0; i < 3; i++) {
    const a0 = A[ao + 4 * i], a1 = A[ao + 4 * i + 1], a2 = A[ao + 4 * i + 2];
    out[oo + 4 * i] = a0 * B[bo] + a1 * B[bo + 4] + a2 * B[bo + 8];
    out[oo + 4 * i + 1] = a0 * B[bo + 1] + a1 * B[bo + 5] + a2 * B[bo + 9];
    out[oo + 4 * i + 2] = a0 * B[bo + 2] + a1 * B[bo + 6] + a2 * B[bo + 10];
    out[oo + 4 * i + 3] = a0 * B[bo + 3] + a1 * B[bo + 7] + a2 * B[bo + 11] + A[ao + 4 * i + 3];
  }
}

// Every bend's numbers and the rigid motion of every panel for these angles (written into model.pose).
// A panel's motion = the stationary panel's (none) after the rigid map of each bend on the way out to it.
function computePose(model, angles) {
  const p = model.pose;
  for (let k = 0; k < model.nB; k++) {
    setBendAngle(p.c[k], angleOf(angles, k));
    rigidMatrix(p.c[k], model.geom[k], p.M, 12 * k);
  }
  setIdentity(p.C, 12 * model.stationary);
  for (const k of model.order) compose(p.C, 12 * model.to[k], p.C, 12 * model.from[k], p.M, 12 * k);
  return p;
}

// ---- the model: panels, bends, boundary edges and the per-frame scratch ----

// The k-factor of bend k, from the data when it is there, else from the allowance it must reproduce.
function kFactorOf(b, T) {
  if (Number.isFinite(b.kFactor)) return b.kFactor;
  return (b.ba / (b.angle * Math.PI / 180) - b.radius) / T;
}

function finishModel(flat, T, steps, ctx) {
  const { geom, topo, tris, owner, vx, vy, vS, vFx, vFy, nB, nP, nV, nT } = ctx;
  const flatBends = flat.bends || [];
  // the boundary (outline and cut-outs): an edge with a triangle on one side only, the material on its left
  const count = new Map();
  for (let t = 0; t < nT; t++) {
    for (let k = 0; k < 3; k++) {
      const key = edgeKey(tris[3 * t + k], tris[3 * t + (k + 1) % 3]);
      count.set(key, (count.get(key) || 0) + 1);
    }
  }
  const wa = [], wb = [];
  for (let t = 0; t < nT; t++) {
    for (let k = 0; k < 3; k++) {
      const a = tris[3 * t + k], b = tris[3 * t + (k + 1) % 3];
      if (count.get(edgeKey(a, b)) === 1) { wa.push(a); wb.push(b); }
    }
  }
  const nW = wa.length, wallNx = new Float64Array(nW), wallNy = new Float64Array(nW);
  for (let i = 0; i < nW; i++) {
    const dx = vx[wb[i]] - vx[wa[i]], dy = vy[wb[i]] - vy[wa[i]], l = Math.hypot(dx, dy) || 1;
    wallNx[i] = dy / l; wallNy[i] = -dx / l;
  }
  // panels: area and centroid from their triangles; strips: their triangles
  const pArea = new Float64Array(nP), pCx = new Float64Array(nP), pCy = new Float64Array(nP);
  const panelTris = Array.from({ length: nP }, () => []), stripTris = Array.from({ length: nB }, () => []);
  const triRegion = new Int32Array(nT);
  for (let t = 0; t < nT; t++) {
    const k = topo.region[t];
    if (k >= 0) { stripTris[k].push(t); triRegion[t] = -k - 1; continue; }
    const g = topo.group[t], a = tris[3 * t], b = tris[3 * t + 1], c = tris[3 * t + 2];
    const ar = area2([vx[a], vy[a]], [vx[b], vy[b]], [vx[c], vy[c]]) / 2;
    pArea[g] += ar; pCx[g] += ar * (vx[a] + vx[b] + vx[c]) / 3; pCy[g] += ar * (vy[a] + vy[b] + vy[c]) / 3;
    panelTris[g].push(t); triRegion[t] = g;
  }
  const panels = Array.from({ length: nP }, (_, i) => ({
    id: i, area: pArea[i], centroid: [pCx[i] / pArea[i], pCy[i] / pArea[i]], depth: topo.depth[i],
  }));
  // bends: how far each side reaches from the bend's centre line (the 'to' side = everything beyond it)
  const kids = Array.from({ length: nP }, () => []);
  for (let k = 0; k < nB; k++) kids[topo.from[k]].push(topo.to[k]);
  const bends = flatBends.map((b, k) => {
    const sub = new Uint8Array(nP), stack = [topo.to[k]], g = geom[k];
    while (stack.length) { const p = stack.pop(); sub[p] = 1; for (const h of kids[p]) stack.push(h); }
    const cx = g.ox + g.mx * g.width / 2, cy = g.oy + g.my * g.width / 2;
    let reachTo = 0, reachFrom = 0;
    for (let t = 0; t < nT; t++) {
      const r = topo.region[t];
      if (r === k) continue;
      const toSide = sub[r >= 0 ? topo.from[r] : topo.group[t]] === 1;
      for (let q = 0; q < 3; q++) {
        const v = tris[3 * t + q], d = (vx[v] - cx) * g.mx + (vy[v] - cy) * g.my;
        if (toSide) reachTo = Math.max(reachTo, d); else reachFrom = Math.max(reachFrom, -d);
      }
    }
    return {
      id: k, from: topo.from[k], to: topo.to[k], depth: topo.depth[topo.to[k]], angle: b.angle, up: !!b.up,
      radius: b.radius, kFactor: kFactorOf(b, T), ba: g.ba, length: Number.isFinite(b.length) ? b.length : g.len,
      flangeTo: reachTo, flangeFrom: reachFrom,
    };
  });
  const pose = {
    c: bends.map((b) => ({ a: 0, sa: 0, ca: 1, rin: 0, BA: b.ba, K: b.kFactor, T, up: b.up, r: new Float64Array(4) })),
    M: new Float64Array(12 * nB), C: new Float64Array(12 * nP),
  };
  return {
    T, panels, bends, triangles: nT, arcSteps: steps, stationary: topo.stationary, nB, nP, nV, nT, geom, order: topo.order,
    from: topo.from, to: topo.to, tris, triRegion, panelTris, stripTris, owner, vx, vy, vS, vFx, vFy,
    wallA: Int32Array.from(wa), wallB: Int32Array.from(wb), wallNx, wallNy,
    stripEdges: Int32Array.from(topo.stripEdges), pose,
    scratch: {
      pa: new Float64Array(3 * nV), pb: new Float64Array(3 * nV), na: new Float64Array(3 * nV),
      vsin: new Float64Array(nV), vcos: new Float64Array(nV), r: new Float64Array(4), w: new Float64Array(6),
    },
  };
}

// ---- building the mesh: A side, B side, side walls, edges ----

// Fold every vertex once: its A-side point and B-side point and the A-side normal go into the model's
// scratch arrays (the B-side normal is the opposite). A vertex is shared by every triangle that uses it,
// so the folded mesh cannot crack. Strip vertices also keep sin / cos of their turn for the side walls.
function foldVertices(model, pose) {
  const { nV, T, owner, vx, vy, vS, vFx, vFy, geom, from } = model;
  const { pa, pb, na, vsin, vcos, r } = model.scratch, C = pose.C;
  for (let v = 0; v < nV; v++) {
    const o = owner[v], i = 3 * v;
    if (o >= 0) {                                     // a panel: one rigid motion for all its points
      const m = 12 * o, x = vx[v], y = vy[v];
      pa[i] = C[m] * x + C[m + 1] * y + C[m + 3];
      pa[i + 1] = C[m + 4] * x + C[m + 5] * y + C[m + 7];
      pa[i + 2] = C[m + 8] * x + C[m + 9] * y + C[m + 11];
      na[i] = C[m + 2]; na[i + 1] = C[m + 6]; na[i + 2] = C[m + 10];
      pb[i] = pa[i] - T * na[i]; pb[i + 1] = pa[i + 1] - T * na[i + 1]; pb[i + 2] = pa[i + 2] - T * na[i + 2];
      continue;
    }
    const k = -o - 1, c = pose.c[k], g = geom[k], m = 12 * from[k], s = vS[v];
    let ax, ay, az, bx, by, bz, nx, ny, nz;           // in the flat frame, before the 'from' panel moves
    if (c.a === 0 || s <= 0) {
      ax = bx = vx[v]; ay = by = vy[v]; az = 0; bz = -T; nx = 0; ny = 0; nz = 1;
      vsin[v] = 0; vcos[v] = 1;
    } else {
      stripMap(c, s, 0, r);
      const sa = r[0], wa = r[1], sp = r[2], cp = r[3];
      stripMap(c, s, -T, r);
      ax = vFx[v] + sa * g.mx; ay = vFy[v] + sa * g.my; az = wa;
      bx = vFx[v] + r[0] * g.mx; by = vFy[v] + r[0] * g.my; bz = r[1];
      const nS = c.up ? -sp : sp;
      nx = nS * g.mx; ny = nS * g.my; nz = cp;
      vsin[v] = sp; vcos[v] = cp;
    }
    pa[i] = C[m] * ax + C[m + 1] * ay + C[m + 2] * az + C[m + 3];
    pa[i + 1] = C[m + 4] * ax + C[m + 5] * ay + C[m + 6] * az + C[m + 7];
    pa[i + 2] = C[m + 8] * ax + C[m + 9] * ay + C[m + 10] * az + C[m + 11];
    pb[i] = C[m] * bx + C[m + 1] * by + C[m + 2] * bz + C[m + 3];
    pb[i + 1] = C[m + 4] * bx + C[m + 5] * by + C[m + 6] * bz + C[m + 7];
    pb[i + 2] = C[m + 8] * bx + C[m + 9] * by + C[m + 10] * bz + C[m + 11];
    na[i] = C[m] * nx + C[m + 1] * ny + C[m + 2] * nz;
    na[i + 1] = C[m + 4] * nx + C[m + 5] * ny + C[m + 6] * nz;
    na[i + 2] = C[m + 8] * nx + C[m + 9] * ny + C[m + 10] * nz;
  }
}

// The outward normal of a side wall at vertex v, for a wall edge whose outward in-plane direction is
// (ex, ey): carried through the same fold as the vertex (a strip turns it with the sheet).
function wallNormal(model, pose, v, ex, ey, res) {
  const o = model.owner[v], C = pose.C;
  let nx, ny, nz, m;
  if (o >= 0) { m = 12 * o; nx = ex; ny = ey; nz = 0; }
  else {
    const k = -o - 1, g = model.geom[k], sc = model.scratch;
    m = 12 * model.from[k];
    const along = ex * g.lx + ey * g.ly, across = ex * g.mx + ey * g.my;
    const sp = pose.c[k].up ? sc.vsin[v] : -sc.vsin[v], cp = sc.vcos[v];
    nx = along * g.lx + across * cp * g.mx; ny = along * g.ly + across * cp * g.my; nz = across * sp;
  }
  res[0] = C[m] * nx + C[m + 1] * ny + C[m + 2] * nz;
  res[1] = C[m + 4] * nx + C[m + 5] * ny + C[m + 6] * nz;
  res[2] = C[m + 8] * nx + C[m + 9] * ny + C[m + 10] * nz;
}

/**
 * Prepare a flat for folding: cut its outline into triangles along every strip edge and arcSteps lines
 * inside each strip, find the panels (flood fill over triangles outside the strips), the panel tree from
 * the stationary panel, and orient each bend (its 'from' side = toward the stationary panel). Throws a
 * plain-words Error when the flat cannot be folded (a strip that does not separate two panels, panels in
 * a loop).
 * @param {object} flat { outer, holes, bends, T, stationary } as the kernel unfolds it
 * @param {object} [opts] { arcSteps = 8 }
 * @returns {object} model, whose public fields are
 *   T, triangles (count), arcSteps, stationary (the stationary panel's id);
 *   panels [{ id, area, centroid: [x, y], depth }] (depth = bends out from the stationary panel);
 *   bends [{ id (index in flat.bends), from, to (panel ids), depth (= the 'to' panel's depth), angle, up,
 *     radius, kFactor, ba, length, flangeTo, flangeFrom (reach from the bend's centre line, flat inches:
 *     'to' = everything beyond the bend, 'from' = everything else) }];
 *   triRegion Int32Array per triangle (panel id, or -(bend id + 1) for a triangle inside that bend's strip);
 *   panelTris[panel] and stripTris[bend] (lists of triangle numbers);
 *   nV unique vertices with vx, vy (flat x, y) and owner Int32Array (panel id, or -(bend id + 1) when
 *   the vertex belongs to that bend's strip, edges of the strip included);
 *   wallA / wallB (vertex ids of each outline and cut-out edge, material on its left), stripEdges.
 */
export function prepareFold(flat, { arcSteps = 8 } = {}) {
  if (!flat || !Array.isArray(flat.outer) || flat.outer.length < 3) throw new Error('The flat has no outline to fold.');
  const T = Number(flat.T);
  if (!(T > 0)) throw new Error('The flat has no sheet thickness.');
  const steps = Math.max(1, Math.floor(arcSteps) || 1), flatBends = flat.bends || [];
  const geoms = flatBends.map((b, i) => bendGeometry(b, i, steps));
  const mesh = makeMesh(triangulate(flat.outer, flat.holes || []));
  for (const g of geoms) for (const line of g.lines) cutByLine(mesh, line);
  meshTriangles(mesh);
  const topo = buildTopology(mesh, geoms, flat.stationary || [0, 0]);
  const nB = geoms.length, nP = topo.nPanels, nV = mesh.xs.length, nT = mesh.tris.length / 3;
  const tris = Int32Array.from(mesh.tris);

  // each bend's frame, with m running from its 'from' edge (toward the stationary panel) to its 'to' edge
  const geom = geoms.map((g, k) => {
    const f = topo.flip[k] === 1;
    return {
      ox: f ? g.s0[0] + g.width * g.mx : g.s0[0], oy: f ? g.s0[1] + g.width * g.my : g.s0[1],
      lx: g.lx, ly: g.ly, mx: f ? -g.mx : g.mx, my: f ? -g.my : g.my, ba: g.ba, width: g.width, len: g.len,
    };
  });

  // who moves each vertex: a strip (owner = -(bend + 1)) before a panel (owner = panel id)
  const UNSET = -2147483648, owner = new Int32Array(nV).fill(UNSET);
  for (let t = 0; t < nT; t++) {
    if (topo.region[t] >= 0) for (let k = 0; k < 3; k++) if (owner[tris[3 * t + k]] === UNSET) owner[tris[3 * t + k]] = -topo.region[t] - 1;
  }
  for (let t = 0; t < nT; t++) {
    if (topo.region[t] < 0) for (let k = 0; k < 3; k++) if (owner[tris[3 * t + k]] === UNSET) owner[tris[3 * t + k]] = topo.group[t];
  }
  const vx = Float64Array.from(mesh.xs), vy = Float64Array.from(mesh.ys);
  const vS = new Float64Array(nV), vFx = new Float64Array(nV), vFy = new Float64Array(nV);
  for (let v = 0; v < nV; v++) {
    if (owner[v] === UNSET) owner[v] = topo.stationary;
    if (owner[v] >= 0) continue;
    const g = geom[-owner[v] - 1];
    let s = (vx[v] - g.ox) * g.mx + (vy[v] - g.oy) * g.my;
    if (Math.abs(s) < 1e-6) s = 0; else if (Math.abs(s - g.width) < 1e-6) s = g.ba;
    vS[v] = s; vFx[v] = vx[v] - s * g.mx; vFy[v] = vy[v] - s * g.my;
  }
  return finishModel(flat, T, steps, { geoms, geom, mesh, topo, tris, owner, vx, vy, vS, vFx, vFy, nB, nP, nV, nT });
}

/**
 * The folded part at the given bend angles (degrees per bend id: an array or { [id]: deg }; a missing
 * bend = 0 = flat). Writes into `out` buffers when given (same sizes every call) so it can run every frame.
 * @param {object} model from prepareFold
 * @param {number[]|object} angles degrees per bend id
 * @param {object|null} [out] { positions, normals, edges, points } to reuse (the same object comes back)
 * @returns {{positions: Float32Array, normals: Float32Array, edges: Float32Array, points: Float32Array}}
 *   positions / normals: non-indexed triangles, xyz per vertex: the A side (model.triangles triangles, in
 *   triangle order, counter-clockwise seen from outside), then the B side (the same triangles, reversed),
 *   then the side walls (two triangles per outline / cut-out edge, in wallA order);
 *   edges: line segments xyz xyz (outline and cut-outs on the A side and on the B side, then the strip
 *   edges on the A side);
 *   points: the folded unique vertices, all A-side points (model.nV of them) and then all B-side points,
 *   for tests that need each vertex once (vertex v is model.owner[v], model.vx[v], model.vy[v]).
 */
export function foldMesh(model, angles, out = null) {
  const pose = computePose(model, angles);
  foldVertices(model, pose);
  const { nT, nV, tris, wallA, wallB, wallNx, wallNy, stripEdges } = model;
  const nW = wallA.length, nS = stripEdges.length / 2, { pa, pb, na, w } = model.scratch;
  const res = out || {};
  const nPos = 18 * nT + 18 * nW, nEdge = 6 * (2 * nW + nS);
  if (!res.positions || res.positions.length !== nPos) res.positions = new Float32Array(nPos);
  if (!res.normals || res.normals.length !== nPos) res.normals = new Float32Array(nPos);
  if (!res.edges || res.edges.length !== nEdge) res.edges = new Float32Array(nEdge);
  if (!res.points || res.points.length !== 6 * nV) res.points = new Float32Array(6 * nV);
  const P = res.positions, N = res.normals, E = res.edges, pts = res.points;
  let o = 0;
  for (let t = 0; t < nT; t++) {                                  // the A side, facing out of the material
    for (let q = 0; q < 3; q++, o += 3) {
      const i = 3 * tris[3 * t + q];
      P[o] = pa[i]; P[o + 1] = pa[i + 1]; P[o + 2] = pa[i + 2];
      N[o] = na[i]; N[o + 1] = na[i + 1]; N[o + 2] = na[i + 2];
    }
  }
  for (let t = 0; t < nT; t++) {                                  // the B side, the other way round
    for (let q = 0; q < 3; q++, o += 3) {
      const i = 3 * tris[3 * t + (3 - q) % 3];
      P[o] = pb[i]; P[o + 1] = pb[i + 1]; P[o + 2] = pb[i + 2];
      N[o] = -na[i]; N[o + 1] = -na[i + 1]; N[o + 2] = -na[i + 2];
    }
  }
  for (let e = 0; e < nW; e++) {                                  // side walls along the outline and cut-outs
    const a = 3 * wallA[e], b = 3 * wallB[e];
    wallNormal(model, pose, wallA[e], wallNx[e], wallNy[e], w);
    wallNormal(model, pose, wallB[e], wallNx[e], wallNy[e], w.subarray(3));
    o = putVertex(P, N, o, pa, a, w[0], w[1], w[2]); o = putVertex(P, N, o, pb, b, w[3], w[4], w[5]);
    o = putVertex(P, N, o, pa, b, w[3], w[4], w[5]); o = putVertex(P, N, o, pa, a, w[0], w[1], w[2]);
    o = putVertex(P, N, o, pb, a, w[0], w[1], w[2]); o = putVertex(P, N, o, pb, b, w[3], w[4], w[5]);
  }
  let q = 0;
  for (let e = 0; e < nW; e++) {
    q = putSegment(E, q, pa, 3 * wallA[e], 3 * wallB[e]);
    q = putSegment(E, q, pb, 3 * wallA[e], 3 * wallB[e]);
  }
  for (let e = 0; e < nS; e++) q = putSegment(E, q, pa, 3 * stripEdges[2 * e], 3 * stripEdges[2 * e + 1]);
  for (let i = 0; i < 3 * nV; i++) { pts[i] = pa[i]; pts[3 * nV + i] = pb[i]; }
  return res;
}

function putVertex(P, N, o, src, i, nx, ny, nz) {   // one wall vertex: its point and its normal
  P[o] = src[i]; P[o + 1] = src[i + 1]; P[o + 2] = src[i + 2];
  N[o] = nx; N[o + 1] = ny; N[o + 2] = nz;
  return o + 3;
}

function putSegment(E, q, src, i, j) {              // one line segment of the edge list
  E[q] = src[i]; E[q + 1] = src[i + 1]; E[q + 2] = src[i + 2];
  E[q + 3] = src[j]; E[q + 4] = src[j + 1]; E[q + 5] = src[j + 2];
  return q + 6;
}

/**
 * A point of the flat (x, y, z with z in [-T, 0]) where it is after folding.
 * @returns {number[]} [x, y, z] in the flat frame, the stationary panel fixed where it lies
 */
export function foldPoint(model, angles, p) {
  const pose = computePose(model, angles);
  const x = p[0], y = p[1], z = p.length > 2 ? p[2] : 0, C = pose.C;
  const reg = model.triRegion[locate(model, x, y)];
  let ax = x, ay = y, az = z, m = 12 * reg;
  if (reg < 0) {                                   // inside a strip: the strip-aware map, then its 'from' panel's motion
    const k = -reg - 1, c = pose.c[k], g = model.geom[k], r = model.scratch.r;
    let s = (x - g.ox) * g.mx + (y - g.oy) * g.my;
    if (Math.abs(s) < 1e-6) s = 0; else if (Math.abs(s - g.width) < 1e-6) s = g.ba;
    m = 12 * model.from[k];
    if (c.a !== 0 && s > 0) {
      stripMap(c, s, z, r);
      ax = x - s * g.mx + r[0] * g.mx; ay = y - s * g.my + r[0] * g.my; az = r[1];
    }
  }
  return [
    C[m] * ax + C[m + 1] * ay + C[m + 2] * az + C[m + 3],
    C[m + 4] * ax + C[m + 5] * ay + C[m + 6] * az + C[m + 7],
    C[m + 8] * ax + C[m + 9] * ay + C[m + 10] * az + C[m + 11],
  ];
}

// The triangle of the flat that holds (x, y), or failing that the nearest one.
function locate(model, x, y) {
  const { tris, vx, vy, nT } = model;
  let best = 0, worst = -Infinity;
  for (let t = 0; t < nT; t++) {
    const a = tris[3 * t], b = tris[3 * t + 1], c = tris[3 * t + 2];
    const d = Math.min((vx[b] - vx[a]) * (y - vy[a]) - (vy[b] - vy[a]) * (x - vx[a]),
      (vx[c] - vx[b]) * (y - vy[b]) - (vy[c] - vy[b]) * (x - vx[b]),
      (vx[a] - vx[c]) * (y - vy[c]) - (vy[a] - vy[c]) * (x - vx[c]));
    if (d >= -1e-9) return t;
    if (d > worst) { worst = d; best = t; }
  }
  return best;
}

/**
 * The frame of one bend after folding: o on the inside surface at the middle of the arc and the middle
 * of the bend length; x along the bend line; z the inside surface normal pointing away from the material
 * (toward where a punch sits); y = z cross x; toDir = +1 when the 'to' side lies toward +y, else -1.
 * @returns {{o: number[], x: number[], y: number[], z: number[], toDir: number}}
 */
export function bendFrame(model, angles, bendId) {
  const k = bendId;
  if (!Number.isInteger(k) || k < 0 || k >= model.nB) throw new Error('There is no bend ' + k + ' in this part.');
  const pose = computePose(model, angles), c = pose.c[k], g = model.geom[k], C = pose.C, m = 12 * model.from[k];
  const r = model.scratch.r, up = c.up;
  stripMap(c, g.ba / 2, up ? 0 : -model.T, r);        // the inside surface at the middle of the strip
  const sp = r[2], cp = r[3];
  const cx = g.ox + g.lx * g.len / 2, cy = g.oy + g.ly * g.len / 2;
  const turn = (x, y, z) => [C[m] * x + C[m + 1] * y + C[m + 2] * z, C[m + 4] * x + C[m + 5] * y + C[m + 6] * z,
    C[m + 8] * x + C[m + 9] * y + C[m + 10] * z];
  const R = turn(cx + r[0] * g.mx, cy + r[0] * g.my, r[1]);
  const o = [R[0] + C[m + 3], R[1] + C[m + 7], R[2] + C[m + 11]];
  const zAxis = turn(-sp * g.mx, -sp * g.my, up ? cp : -cp);        // away from the material, the bisector
  const xAxis = turn(g.lx, g.ly, 0);
  const yAxis = [zAxis[1] * xAxis[2] - zAxis[2] * xAxis[1], zAxis[2] * xAxis[0] - zAxis[0] * xAxis[2],
    zAxis[0] * xAxis[1] - zAxis[1] * xAxis[0]];
  const toward = turn(cp * g.mx, cp * g.my, up ? sp : -sp);         // along the sheet toward the 'to' side
  const dot = toward[0] * yAxis[0] + toward[1] * yAxis[1] + toward[2] * yAxis[2];
  return { o, x: xAxis, y: yAxis, z: zAxis, toDir: dot >= 0 ? 1 : -1 };
}
