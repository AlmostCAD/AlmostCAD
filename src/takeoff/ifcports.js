// How the takeoff's pieces connect, for the IFC export (0.104.0, Export IFC's "Connections (ports)"): where each piece
// has an opening (a port: its point in the takeoff's inches, the way it faces out of the piece, its size) and which
// openings of the same air system meet (their points within the fitting model's coincide distance, facing each other).
// Pure (Node-tested). ifc.js writes the answer as IFCDISTRIBUTIONPORT nested in its piece (IFCRELNESTS) and
// IFCRELCONNECTSPORTS between two ports.
//
//   piecePorts(piece, model, opts)  -> [{ name, at, dir, size }]  a model piece's openings (see below)
//   partPorts(part)                 -> [{ name, at, dir, size }]  a VAV box's, a flex's, an air device's, a louver's
//   pairPorts(ports, { tol, minDot }) -> { pairs: [[i, j]], open: [i] }   ports: [{ at, dir, sys, host }] one list for the file
//   COINCIDE_IN                     the distance two openings may be apart and still be one joint (fittingModel.json match.coincideIn)
//
// dir = the way the opening faces out of its piece (a straight's outlet faces along the air, its inlet against it): two
// pieces joined face each other, so their dirs are opposite. The idea (a port with a point and a direction, joined where
// they meet) follows MutinyBIM's packages/bim-ifc/src/export.ts at 09a0235 (Apache-2.0); no code taken: its ports come
// from the links the model stores, these from where the pieces' openings are and meet.
import { v3, levelWidthDir } from './geometry.js';
import FITTING_MODEL from './fittingModel.json' with { type: 'json' };

export const COINCIDE_IN = FITTING_MODEL.match?.coincideIn ?? 0.0625;

const unit = (a) => { const l = a ? v3.len(a) : 0; return l > 1e-9 ? v3.mul(a, 1 / l) : null; };
const neg = (a) => v3.mul(a, -1);

/** An elbow's openings: a radius elbow's from its arc (the air runs along axis x radial), a mitered one's from its corner. */
function elbowPorts(p) {
  if (p.mitered) {
    const dA = unit(p.dirA), dB = unit(p.dirB), half = p.half || p.size.w / 2;
    if (!dA || !dB) return [];
    // a riser's or drop's corner block: the level straight runs on to the vertex (into the block), so its opening is there
    const inAt = p.riserTurn ? p.at : v3.sub(p.at, v3.mul(dA, half));
    return [
      { name: 'Inlet', at: inAt, dir: neg(dA), size: p.size },
      { name: 'Outlet', at: v3.add(p.at, v3.mul(dB, half)), dir: dB, size: p.sizeB || p.size },
    ];
  }
  const from = unit(p.from), axis = unit(p.axis);
  if (!from || !axis || !p.start || !p.end) return [];
  const tIn = unit(v3.cross(axis, from));
  const radialEnd = unit(v3.sub(p.end, p.center));
  const tOut = radialEnd ? unit(v3.cross(axis, radialEnd)) : null;
  if (!tIn || !tOut) return [];
  return [
    { name: 'Inlet', at: p.start, dir: neg(tIn), size: p.size },
    { name: 'Outlet', at: p.end, dir: tOut, size: p.sizeB || p.size },
  ];
}

/** The way a transition's air runs, level (an offset's slope is between two level straights), else from a to b. */
function transitionAxis(p) {
  const lvl = unit([p.b[0] - p.a[0], p.b[1] - p.a[1], 0]);
  return (Math.abs(p.b[2] - p.a[2]) > 1e-6 && !lvl) || !lvl ? unit(v3.sub(p.b, p.a)) : lvl;
}

/**
 * A model piece's openings. A straight's `cuts` are passed by the writer (it cuts the straight at its joints): each cut
 * its own two. A tee: one at its point for each line that ends there (model.runGeo has each line's points).
 */
export function piecePorts(p, model = null) {
  switch (p.kind) {
    case 'elbow': return elbowPorts(p);
    case 'transition': {
      const u = transitionAxis(p);
      return u ? [{ name: 'Inlet', at: p.a, dir: neg(u), size: p.sizeA || p.size }, { name: 'Outlet', at: p.b, dir: u, size: p.sizeB || p.size }] : [];
    }
    case 'accessory': {
      const u = unit(v3.sub(p.b, p.a));
      return u ? [{ name: 'Inlet', at: p.a, dir: neg(u), size: p.size }, { name: 'Outlet', at: p.b, dir: u, size: p.size }] : [];
    }
    case 'cap': {
      const u = unit(p.axis);
      return u ? [{ name: 'Inlet', at: p.at, dir: neg(u), size: p.size }] : [];
    }
    case 'collar': {
      // (the collar starts at the main's wall, where its branch's first point is, and stands out along `axis` over the
      // branch's first inches: its base faces the main, its branch end faces the branch's duct - both at that point)
      const u = unit(p.axis);
      if (!u) return [];
      const out = [{ name: 'Branch', at: p.at, dir: u, size: p.size }];
      if (!p.existingTap) out.push({ name: 'Base', at: p.at, dir: neg(u), size: p.size, base: true, reach: Math.max(p.mainSize?.w || 0, p.mainSize?.d || 0) / 2 + 1 });
      return out;
    }
    case 'tee': {
      const geo = model?.runGeo;
      const out = [];
      const nearEnd = (id) => {
        const g = geo?.get?.(id);
        const pts = g?.pts;
        if (!pts || pts.length < 2) return null;
        const n = pts.length;
        const dS = v3.dist(pts[0], p.at), dE = v3.dist(pts[n - 1], p.at);
        const [end, inner] = dS <= dE ? [pts[0], pts[1]] : [pts[n - 1], pts[n - 2]];
        return Math.min(dS, dE) < 2 ? { dir: unit([inner[0] - end[0], inner[1] - end[1], inner[2] - end[2]]) } : null;
      };
      const ids = [p.run, ...(p.on || [])];
      ids.forEach((id, i) => {
        const e = nearEnd(id);
        if (e?.dir) out.push({ name: i === 0 ? 'Run' : `Branch ${i}`, at: p.at, dir: e.dir, size: p.size });
      });
      return out;
    }
    default: return [];
  }
}

/** The openings of what hangs on the duct. */
export function partPorts(pt) {
  switch (pt.kind) {
    case 'vav': {
      const along = unit(pt.along);
      if (!along) return [];
      const inlets = pt.dual && pt.inlets ? pt.inlets : [{ at: pt.inletStart, dia: pt.dia }];
      const out = inlets.map((it, i) => ({ name: inlets.length > 1 ? `Inlet ${i + 1}` : 'Inlet', at: it.at, dir: neg(along), size: { shape: 'round', w: it.dia, d: it.dia } }));
      if (pt.outlet) out.push({ name: 'Discharge', at: pt.outlet, dir: along, size: { shape: 'rect', w: pt.casing?.w, d: pt.casing?.h } });
      return out;
    }
    case 'flex': {
      const path = pt.path || [];
      if (path.length < 2) return [];
      const n = path.length;
      // (a flex leaves and enters its neck square to it: an end that climbs or falls steeply is taken as straight up or down)
      const sq = (v) => (v && Math.abs(v[2]) > 0.35 ? [0, 0, Math.sign(v[2])] : v);
      const a = sq(unit(v3.sub(path[1], path[0]))), b = sq(unit(v3.sub(path[n - 1], path[n - 2])));
      const size = { shape: 'round', w: pt.dia, d: pt.dia };
      return a && b ? [{ name: 'Inlet', at: path[0], dir: neg(a), size }, { name: 'Outlet', at: path[n - 1], dir: b, size }] : [];
    }
    case 'diffuser': {
      const z = Number.isFinite(pt.neckTop) ? pt.neckTop : pt.at[2] + 9;
      const dia = pt.neck?.shape === 'round' ? pt.neck.w : Math.min(pt.neck?.w || 8, pt.neck?.d || 8);
      return [{ name: 'Neck', at: [pt.at[0], pt.at[1], z], dir: [0, 0, 1], size: { shape: 'round', w: dia, d: dia } }];
    }
    case 'grille': {
      if (pt.mount && pt.mount.neck > 0.5) {
        const u = unit(pt.mount.dir);
        return u ? [{ name: 'Neck', at: v3.sub(pt.at, v3.mul(u, pt.mount.neck)), dir: neg(u), size: pt.neck || pt.mount.duct }] : [];
      }
      return [];
    }
    case 'louver': {
      const u = unit(pt.dir);
      return u ? [{ name: 'Neck', at: pt.at, dir: neg(u), size: pt.size }] : [];
    }
    default: return [];
  }
}

/** A straight cut's two openings. */
export function cutPorts(q0, q1, size) {
  const u = unit(v3.sub(q1, q0));
  return u ? [{ name: 'Inlet', at: q0, dir: neg(u), size }, { name: 'Outlet', at: q1, dir: u, size }] : [];
}

/**
 * Which openings meet. ports: [{ at, dir, sys, host }] - an opening pairs with the nearest opening of the same system on
 * another piece within `tol` whose dir faces it (dot at most -minDot). A base port (a collar's) pairs with a side port.
 * Each opening at most once. -> { pairs: [[i, j]], open: [i, ...] } in the order of the list.
 */
export function pairPorts(ports, { tol = COINCIDE_IN, minDot = 0.9 } = {}) {
  const cell = Math.max(tol * 4, 0.25);
  const key = (p) => p.map((x) => Math.floor(x / cell));
  const grid = new Map();
  ports.forEach((q, i) => {
    const [a, b, c] = key(q.at);
    const k = `${a},${b},${c}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  });
  const cands = [];
  ports.forEach((q, i) => {
    const [a, b, c] = key(q.at);
    for (let x = a - 1; x <= a + 1; x++) for (let y = b - 1; y <= b + 1; y++) for (let z = c - 1; z <= c + 1; z++) {
      for (const j of grid.get(`${x},${y},${z}`) || []) {
        if (j <= i) continue;
        const r = ports[j];
        if (r.host === q.host || (r.sys || '') !== (q.sys || '')) continue;
        const d = v3.dist(q.at, r.at);
        if (d > tol + 1e-9) continue;
        if (v3.dot(q.dir, r.dir) > -minDot) continue;
        cands.push([d, i, j]);
      }
    }
  });
  cands.sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2]);
  const used = new Set(), pairs = [];
  for (const [, i, j] of cands) {
    if (used.has(i) || used.has(j)) continue;
    used.add(i); used.add(j);
    pairs.push([i, j]);
  }
  pairs.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  return { pairs, open: ports.map((_, i) => i).filter((i) => !used.has(i)) };
}

/**
 * A collar's base against the straights of the other lines: the straight (a model piece with a, b) whose centerline passes
 * the base point within `reach` inches sideways and inside its length gets a side port there, facing the collar.
 * -> [{ pieceIndex, name, at, dir, size }] one per collar base that found a straight.
 */
export function sidePorts(model, bases, reach0 = 12) {
  const out = [];
  const straights = (model?.pieces || []).map((p, i) => [p, i]).filter(([p]) => p.kind === 'straight' && !p.riser && !p.drop && p.a && p.b);
  let n = 0;
  for (const b of bases) {
    let best = null;
    for (const [p, i] of straights) {
      if (p.run === b.run || (p.sys || '') !== (b.sys || '')) continue;
      const ab = v3.sub(p.b, p.a), L = v3.len(ab);
      if (!(L > 1e-6)) continue;
      const u = v3.mul(ab, 1 / L);
      const t = v3.dot(v3.sub(b.at, p.a), u);
      if (t < -1e-6 || t > L + 1e-6) continue;
      const foot = v3.add(p.a, v3.mul(u, t));
      const side = v3.dist(foot, b.at);
      if (side > (b.reach || reach0)) continue;
      if (!best || side < best.side) best = { i, p, side, u, t };
    }
    if (best) out.push({ pieceIndex: best.i, name: `Tap ${++n}`, at: b.at, dir: b.dir ? neg(b.dir) : [0, 0, 1], size: b.size, t: best.t, ref: b.ref });
  }
  return out;
}

export { levelWidthDir };
