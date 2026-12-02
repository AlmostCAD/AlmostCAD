/**
 * JDCAD structural section library (leaf module: no imports, DOM-free, pure).
 *
 * Wraps the AISC Shapes Database (src/frames/aisc-shapes.json, passed in by the caller so the same
 * code runs in Node tests and in the browser bundle) plus bar stock, and turns any shape into a 2D
 * cross-section profile for shop drawings, cut lists and sketch placement. All lengths are inches.
 *
 * API: createLibrary(data) -> { families(), sizes(key), records(key), get(name), bar(kind, dims) },
 *      sectionProfile(shape, { fillets }), sectionLabel(shape), weightPerFoot(shape), shapeDims(shape),
 *      plus helpers barShape, parseInches, formatInches, and exact loop measurement
 *      (loopArea, loopMoments, loopBBox, arcSweep, segStart, segEnd).
 *
 * Shape record (frozen, returned by library.get()/bar(); the shape functions also accept a raw AISC row):
 *   { name, family, type, kind, W (lb/ft), A (in^2), depth, width, ...raw AISC fields }
 *   family: 'W','M','S','HP','C','MC','L','HSSR','HSSC','PIPE','WT','MT','ST','FB','SB','RB','PL', plus
 *           'TSLOT' (aluminum T-slot extrusion, 80/20 style) and 'STRUT' (lipped strut channel, Unistrut style)
 *           from the optional second data file (src/frames/profiles-tslot-strut.json)
 *   kind:   geometry builder: 'wide','channel','angle','hssr','round','tee','flat','square','rbar','tslot','strut'
 *   A strut record may carry `pattern` (punched back: slots or holes at a pitch) for the kernel to cut.
 *   depth/width: bbox height/width of the un-rotated section. Angles: d = long leg, b = short leg.
 *
 * Fidelity: root fillets r = kdes - t; tapered-flange shapes (S, M, C, MC, ST, MT) are drawn with
 * parallel flanges of the tabulated average thickness, so their area runs up to ~6% above AISC A;
 * W, WT, HSS, pipe and angles land within ~3.5%. Good for shop drawings and cut lists, not analysis.
 *
 * Profile coordinates: x horizontal, y vertical (up), ORIGIN AT THE BBOX CENTER.
 * Loop segments (shared with the sketch module):
 *   { type:'line', a:[x,y], b:[x,y] }
 *   { type:'arc', c:[x,y], r, a0, a1, ccw }   a0 -> a1 are the start/end angles of the directed segment.
 * Here a0 is in [0, 2PI) and a1 = a0 + signed sweep, so (a1 - a0) is the sweep and ccw = sweep > 0;
 * consumers that only use (a1 - a0) mod 2PI plus `ccw` get the same arc. Outer loops are CCW, holes CW,
 * consecutive segments share endpoints. A full circle is two half-circle arcs.
 */

const TAU = Math.PI * 2;
const HALF_PI = Math.PI / 2;

/** Steel density used for bar stock weights, lb/ft^3. */
export const STEEL_DENSITY_LB_FT3 = 490;

// ---------------------------------------------------------------------------------------------
// Segment helpers
// ---------------------------------------------------------------------------------------------

/** Wrap an angle into [0, 2PI). */
function normAngle(a) {
  const m = ((a % TAU) + TAU) % TAU;
  return m === TAU ? 0 : m;
}

/** Line segment (endpoints are copied so segments never alias each other). */
function line(a, b) {
  return { type: 'line', a: [a[0], a[1]], b: [b[0], b[1]] };
}

/** Arc about `c` starting at angle `a0` and sweeping `sweep` radians (signed, + = counter-clockwise). */
function arc(c, r, a0, sweep) {
  const s0 = normAngle(a0);
  return { type: 'arc', c: [c[0], c[1]], r, a0: s0, a1: s0 + sweep, ccw: sweep > 0 };
}

/**
 * Signed sweep of an arc segment in radians (+ccw, -cw), derived from a0, a1 and `ccw` modulo 2PI.
 * A raw difference of a full turn or more is read as a full circle.
 */
export function arcSweep(seg) {
  const raw = seg.a1 - seg.a0;
  if (Math.abs(raw) >= TAU - 1e-12) return seg.ccw ? TAU : -TAU;
  let s = raw % TAU;
  if (seg.ccw) { if (s < 0) s += TAU; } else if (s > 0) s -= TAU;
  return s;
}

/** Start point of a segment. */
export function segStart(seg) {
  if (seg.type === 'line') return [seg.a[0], seg.a[1]];
  return [seg.c[0] + seg.r * Math.cos(seg.a0), seg.c[1] + seg.r * Math.sin(seg.a0)];
}

/** End point of a segment. */
export function segEnd(seg) {
  if (seg.type === 'line') return [seg.b[0], seg.b[1]];
  return [seg.c[0] + seg.r * Math.cos(seg.a1), seg.c[1] + seg.r * Math.sin(seg.a1)];
}

/** Same loop traversed the other way (CCW <-> CW). */
function reverseLoop(loop) {
  return loop
    .map((s) => (s.type === 'line' ? line(s.b, s.a) : arc(s.c, s.r, s.a1, -arcSweep(s))))
    .reverse();
}

// ---------------------------------------------------------------------------------------------
// Exact loop measurements (Green's theorem, lines and arcs)
// ---------------------------------------------------------------------------------------------

/**
 * Signed area A (+ for CCW) and first moments Mx = integral(x dA), My = integral(y dA) of a closed
 * loop. Exact for arcs; summing over outer + holes gives net area and centroid.
 */
export function loopMoments(loop) {
  let A = 0;
  let Mx = 0;
  let My = 0;
  for (const s of loop) {
    if (s.type === 'line') {
      const [x0, y0] = s.a;
      const [x1, y1] = s.b;
      A += 0.5 * (x0 * y1 - x1 * y0);
      Mx += ((y1 - y0) * (x0 * x0 + x0 * x1 + x1 * x1)) / 6;
      My -= ((x1 - x0) * (y0 * y0 + y0 * y1 + y1 * y1)) / 6;
    } else {
      const sw = arcSweep(s);
      const t0 = s.a0;
      const t1 = s.a0 + sw;
      const [cx, cy] = s.c;
      const r = s.r;
      const s0 = Math.sin(t0), s1 = Math.sin(t1), c0 = Math.cos(t0), c1 = Math.cos(t1);
      const d2 = (Math.sin(2 * t1) - Math.sin(2 * t0)) / 4;
      A += 0.5 * (r * (cx * (s1 - s0) - cy * (c1 - c0)) + r * r * sw);
      // integral(x dA) = 1/2 closed-integral(x^2 dy);  integral(y dA) = -1/2 closed-integral(y^2 dx)
      const cos1 = s1 - s0;
      const cos2 = sw / 2 + d2;
      const cos3 = s1 - s0 - (s1 ** 3 - s0 ** 3) / 3;
      Mx += (r / 2) * (cx * cx * cos1 + 2 * cx * r * cos2 + r * r * cos3);
      const sin1 = -(c1 - c0);
      const sin2 = sw / 2 - d2;
      const sin3 = -(c1 - c0) + (c1 ** 3 - c0 ** 3) / 3;
      My += (r / 2) * (cy * cy * sin1 + 2 * cy * r * sin2 + r * r * sin3);
    }
  }
  return { A, Mx, My };
}

/** Signed area of a closed loop (+ for CCW, - for CW). */
export function loopArea(loop) {
  return loopMoments(loop).A;
}

const AXIS_DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** Exact axis-aligned bounding box of a loop (arc extremes included): {min:[x,y], max:[x,y]}. */
export function loopBBox(loop) {
  const min = [Infinity, Infinity];
  const max = [-Infinity, -Infinity];
  const add = (p) => {
    if (p[0] < min[0]) min[0] = p[0];
    if (p[1] < min[1]) min[1] = p[1];
    if (p[0] > max[0]) max[0] = p[0];
    if (p[1] > max[1]) max[1] = p[1];
  };
  for (const s of loop) {
    add(segStart(s));
    add(segEnd(s));
    if (s.type !== 'arc') continue;
    const sw = arcSweep(s);
    const lo = sw >= 0 ? s.a0 : s.a0 + sw;
    const hi = sw >= 0 ? s.a0 + sw : s.a0;
    for (let k = Math.ceil(lo / HALF_PI - 1e-9); k * HALF_PI <= hi + 1e-9; k++) {
      const dir = AXIS_DIRS[((k % 4) + 4) % 4];
      add([s.c[0] + s.r * dir[0], s.c[1] + s.r * dir[1]]);
    }
  }
  return { min, max };
}

// ---------------------------------------------------------------------------------------------
// Loop construction
// ---------------------------------------------------------------------------------------------

/**
 * Closed CCW loop through corner points [x, y, r?]. A corner with r > 0 gets a tangent fillet arc of
 * that radius (concave corners come out clockwise automatically). Radii are scaled down where two
 * fillets would overlap on a short edge, and zero-length edges are dropped.
 */
function roundedLoop(corners) {
  const n = corners.length;
  const info = corners.map((c, i) => {
    const prev = corners[(i + n - 1) % n];
    const next = corners[(i + 1) % n];
    const ux = c[0] - prev[0], uy = c[1] - prev[1];
    const vx = next[0] - c[0], vy = next[1] - c[1];
    const lu = Math.hypot(ux, uy);
    const lv = Math.hypot(vx, vy);
    const u = [ux / lu, uy / lu];
    const v = [vx / lv, vy / lv];
    const cross = u[0] * v[1] - u[1] * v[0];
    const dot = u[0] * v[0] + u[1] * v[1];
    const theta = Math.atan2(cross, dot);
    const right = Math.abs(dot) < 1e-12; // exact 90 degree turn: tangent length is exactly r
    const k = right ? 1 : Math.tan(Math.abs(theta) / 2);
    const r = (c[2] || 0) > 0 && Math.abs(theta) > 1e-9 ? c[2] : 0;
    return { p: c, u, v, theta, r, k, len: lv, scale: 1 };
  });
  // keep neighbouring fillets from overlapping on a shared edge
  for (let i = 0; i < n; i++) {
    const a = info[i];
    const b = info[(i + 1) % n];
    const sum = a.r * a.k + b.r * b.k;
    if (sum > a.len * (1 + 1e-12)) {
      const f = a.len / sum;
      a.scale = Math.min(a.scale, f);
      b.scale = Math.min(b.scale, f);
    }
  }
  const nodes = info.map((q) => {
    const r = q.r * q.scale;
    if (r <= 0) return { entry: [q.p[0], q.p[1]], exit: [q.p[0], q.p[1]], arc: null };
    const tl = r * q.k;
    const entry = [q.p[0] - q.u[0] * tl, q.p[1] - q.u[1] * tl];
    const exit = [q.p[0] + q.v[0] * tl, q.p[1] + q.v[1] * tl];
    const side = q.theta > 0 ? 1 : -1; // +1 left turn (convex in a CCW loop), -1 right turn
    const nl = [-q.u[1], q.u[0]]; // left normal of the incoming direction
    const c = [entry[0] + side * nl[0] * r, entry[1] + side * nl[1] * r];
    const a0 = Math.atan2(-side * nl[1], -side * nl[0]);
    return { entry, exit, arc: arc(c, r, a0, q.theta) };
  });
  const segs = [];
  for (let i = 0; i < n; i++) {
    const cur = nodes[i];
    const nxt = nodes[(i + 1) % n];
    if (cur.arc) segs.push(cur.arc);
    if (Math.hypot(nxt.entry[0] - cur.exit[0], nxt.entry[1] - cur.exit[1]) > 1e-12) {
      segs.push(line(cur.exit, nxt.entry));
    }
  }
  return segs;
}

/** Full circle as two half-circle arcs, CCW (outer) or CW (hole). */
function circleLoop(r, ccw = true, c = [0, 0]) {
  const s = ccw ? Math.PI : -Math.PI;
  return [arc(c, r, 0, s), arc(c, r, Math.PI, s)];
}

/** Axis-aligned rectangle loop (CCW) of half-sizes hw x hh centred on the origin, optional corner radius. */
function rectLoop(hw, hh, r = 0) {
  return roundedLoop([[-hw, -hh, r], [hw, -hh, r], [hw, hh, r], [-hw, hh, r]]);
}

// ---------------------------------------------------------------------------------------------
// Shape records
// ---------------------------------------------------------------------------------------------

const KIND_BY_FAMILY = {
  W: 'wide', M: 'wide', S: 'wide', HP: 'wide',
  C: 'channel', MC: 'channel',
  L: 'angle',
  HSSR: 'hssr', HSSC: 'round', PIPE: 'round',
  WT: 'tee', MT: 'tee', ST: 'tee',
  FB: 'flat', PL: 'flat', SB: 'square', RB: 'rbar',
  TSLOT: 'tslot', STRUT: 'strut',
};

/** Family key of a raw AISC row (HSS rows split into rectangular / round). */
function familyOf(raw) {
  if (raw.type === 'HSS') return raw.Ht != null ? 'HSSR' : 'HSSC';
  return raw.type;
}

/** Bounding-box depth (vertical) and width (horizontal) of an un-rotated section. */
function bboxDims(kind, r) {
  switch (kind) {
    case 'wide': case 'channel': case 'tee': return { depth: r.d, width: r.bf };
    case 'angle': return { depth: r.d, width: r.b };
    case 'hssr': return { depth: r.Ht, width: r.Bout };
    case 'round': return { depth: r.OD, width: r.OD };
    case 'flat': return { depth: r.t, width: r.w };
    case 'square': return { depth: r.s, width: r.s };
    case 'rbar': return { depth: r.d, width: r.d };
    case 'tslot': case 'strut': return { depth: r.h, width: r.w };
    default: throw new Error(`sections: unknown shape kind "${kind}"`);
  }
}

/**
 * Normalized, frozen record from a raw AISC row (adds family, kind, depth, width; keeps raw fields).
 * Angles: the shipped JSON has d = SHORT leg and b = LONG leg on unequal angles (L8X4X1: d 4, b 8),
 * the opposite of the AISC database. The record always carries d = long leg, b = short leg (whichever
 * way the source is labelled), so the profile has the long leg vertical and shapeDims() is stable.
 */
function makeRecord(raw) {
  const family = raw.family || familyOf(raw);
  const kind = raw.kind || KIND_BY_FAMILY[family];
  if (!kind) throw new Error(`sections: unknown section type "${raw.type ?? family}"`);
  const src = kind === 'angle'
    ? { ...raw, d: Math.max(raw.d, raw.b), b: Math.min(raw.d, raw.b) }
    : raw;
  return Object.freeze({ ...src, family, kind, ...bboxDims(kind, src) });
}

/** Accept a library record or a raw AISC JSON row. */
function asRecord(shape) {
  if (!shape || typeof shape !== 'object') throw new TypeError('sections: shape record required');
  if (shape.kind && shape.family && shape.depth != null && shape.width != null) return shape;
  return makeRecord(shape);
}

/** lb/ft of a solid steel bar of cross-section area `a` (in^2). */
function steelWeightPerFoot(a) {
  return (a / 144) * STEEL_DENSITY_LB_FT3;
}

// ---------------------------------------------------------------------------------------------
// Section geometry: one builder per shape kind, each returns { outer, holes }
// ---------------------------------------------------------------------------------------------

/** Root fillet radius from AISC k: kdes - flange/leg thickness (0 when fillets are off). */
function rootRadius(s, t, fillets) {
  return fillets ? Math.max(0, (s.kdes || 0) - t) : 0;
}

const BUILDERS = {
  /**
   * W, M, HP, S: I-section with square flange tips and root fillets r = kdes - tf.
   * S (and some M) shapes really have 1:6 sloped flanges; we use parallel flanges of the tabulated
   * (average) tf, which keeps area within a few percent and is what shop drawings show anyway.
   */
  wide(s, fl) {
    const hw = s.bf / 2, hd = s.d / 2, tw2 = s.tw / 2, tf = s.tf;
    const r = rootRadius(s, tf, fl);
    return {
      outer: roundedLoop([
        [-hw, -hd], [hw, -hd], [hw, -hd + tf],
        [tw2, -hd + tf, r], [tw2, hd - tf, r],
        [hw, hd - tf], [hw, hd], [-hw, hd], [-hw, hd - tf],
        [-tw2, hd - tf, r], [-tw2, -hd + tf, r], [-hw, -hd + tf],
      ]),
      holes: [],
    };
  },

  /**
   * C, MC: web on the left (back of web at x = -bf/2), flanges toward +x, root fillets r = kdes - tf.
   * Flanges are drawn parallel at the tabulated average tf (real channel flanges are sloped).
   */
  channel(s, fl) {
    const x0 = -s.bf / 2, x1 = s.bf / 2, hd = s.d / 2, tf = s.tf, xw = x0 + s.tw;
    const r = rootRadius(s, tf, fl);
    return {
      outer: roundedLoop([
        [x0, -hd], [x1, -hd], [x1, -hd + tf], [xw, -hd + tf, r],
        [xw, hd - tf, r], [x1, hd - tf], [x1, hd], [x0, hd],
      ]),
      holes: [],
    };
  },

  /**
   * L: long leg d vertical, short leg b horizontal, heel (sharp outside corner) at bbox bottom-left.
   * Root fillet r = kdes - t. The AISC database has no toe data, so the toe radius is approximated as
   * t/2 on the inside corner of each leg tip; the outside tip corners and the heel stay sharp.
   */
  angle(s, fl) {
    const x0 = -s.b / 2, y0 = -s.d / 2, t = s.t;
    const r = rootRadius(s, t, fl);
    const toe = fl ? t / 2 : 0;
    return {
      outer: roundedLoop([
        [x0, y0], [-x0, y0], [-x0, y0 + t, toe],
        [x0 + t, y0 + t, r], [x0 + t, -y0, toe], [x0, -y0],
      ]),
      holes: [],
    };
  },

  /** HSS rectangular: Ht vertical x Bout horizontal, wall tdes, outside radius 2*tdes, inside radius tdes. */
  hssr(s, fl) {
    const t = s.tdes, hw = s.Bout / 2, hh = s.Ht / 2;
    const ro = fl ? Math.min(2 * t, hw, hh) : 0;
    const iw = hw - t, ih = hh - t;
    const ri = fl ? Math.min(t, iw, ih) : 0;
    return {
      outer: rectLoop(hw, hh, ro),
      holes: iw > 0 && ih > 0 ? [reverseLoop(rectLoop(iw, ih, ri))] : [],
    };
  },

  /** HSS round and PIPE: annulus of outside diameter OD and wall tdes. */
  round(s) {
    const R = s.OD / 2, ri = R - s.tdes;
    return { outer: circleLoop(R, true), holes: ri > 0 ? [circleLoop(ri, false)] : [] };
  },

  /** WT, MT, ST: tee, flange on top, stem down, root fillets r = kdes - tf. */
  tee(s, fl) {
    const hw = s.bf / 2, hd = s.d / 2, tw2 = s.tw / 2, tf = s.tf;
    const r = rootRadius(s, tf, fl);
    return {
      outer: roundedLoop([
        [-tw2, -hd], [tw2, -hd], [tw2, hd - tf, r], [hw, hd - tf],
        [hw, hd], [-hw, hd], [-hw, hd - tf], [-tw2, hd - tf, r],
      ]),
      holes: [],
    };
  },

  /** FB and PL: rectangle w (horizontal) x t (vertical). */
  flat: (s) => ({ outer: rectLoop(s.w / 2, s.t / 2), holes: [] }),
  /** SB: square s x s. */
  square: (s) => ({ outer: rectLoop(s.s / 2, s.s / 2), holes: [] }),
  /** RB: circle of diameter d. */
  rbar: (s) => ({ outer: circleLoop(s.d / 2, true), holes: [] }),

  /**
   * T-slot extrusion, w (horizontal) x h (vertical), made of square modules along its long side. Every outside face
   * carries one T-slot per module: the opening (o wide, lip deep), the cavity (cw wide) with straight walls down to
   * d1 from the face, then 45-degree walls to the floor (fw wide) at sd. A round bore at each module centre; between
   * two modules a closed cavity (two lipless T cavities back to back). Outside corners sharp (radius not published).
   */
  tslot(s) {
    const hw = s.w / 2, hh = s.h / 2, M = s.module;
    const NOTCH = [[-s.o / 2, 0], [-s.o / 2, s.lip], [-s.cw / 2, s.lip], [-s.cw / 2, s.d1], [-s.fw / 2, s.sd],
      [s.fw / 2, s.sd], [s.cw / 2, s.d1], [s.cw / 2, s.lip], [s.o / 2, s.lip], [s.o / 2, 0]];
    const pts = [];
    // faces counter-clockwise: start corner, along-face direction, inward normal, face length, slot count
    const faces = [
      [[-hw, -hh], [1, 0], [0, 1], s.w, s.slots?.bottom ?? 1],
      [[hw, -hh], [0, 1], [-1, 0], s.h, s.slots?.right ?? 1],
      [[hw, hh], [-1, 0], [0, -1], s.w, s.slots?.top ?? 1],
      [[-hw, hh], [0, -1], [1, 0], s.h, s.slots?.left ?? 1],
    ];
    for (const [p0, t, m, len, n] of faces) {
      pts.push(p0);
      const step = n > 0 ? len / n : 0;
      for (let i = 0; i < n; i++) {
        const at = step * (i + 0.5);
        for (const [u, v] of NOTCH) pts.push([p0[0] + t[0] * (at + u) + m[0] * v, p0[1] + t[1] * (at + u) + m[1] * v]);
      }
    }
    const outer = pts.map((p, i) => line(p, pts[(i + 1) % pts.length]));
    const holes = [];
    for (const b of s.bores || []) holes.push(circleLoop(s.bore / 2, false, b));
    // closed cavities where two modules meet (modules run along the long side)
    const along = s.h >= s.w ? 1 : 0;
    const count = Math.round((along ? s.h : s.w) / M);
    for (let j = 1; j < count; j++) {
      const c = -(along ? hh : hw) + M * j;
      const oct = [[-s.fw / 2, -s.sd], [s.fw / 2, -s.sd], [s.cw / 2, -s.d1], [s.cw / 2, s.d1], [s.fw / 2, s.sd], [-s.fw / 2, s.sd], [-s.cw / 2, s.d1], [-s.cw / 2, -s.d1]]
        .map(([u, v]) => (along ? [u, c + v] : [c + v, u]));
      if (!along) oct.reverse(); // swapping the axes mirrors the loop: keep it counter-clockwise before reversing
      holes.push(reverseLoop(oct.map((p, i) => line(p, oct[(i + 1) % oct.length]))));
    }
    return { outer, holes };
  },

  /**
   * Strut channel: back at the bottom, side walls up, face lips turning in at the top around the slot (o wide) and
   * returning down lip deep; wall t, inside bend radius ri (outside ri + t). Back to back: two channels welded at
   * their backs, slots up and down. One outer loop (the inside is open to the slot).
   */
  strut(s, fl) {
    const hw = s.w / 2, hh = s.h / 2, t = s.t, so = s.o / 2, L = s.lip;
    const ri = fl ? s.ri : 0, ro = fl ? s.ri + t : 0;
    // the open-top half: from the right outer wall at the top, round the lips and the inside, to the left outer wall
    const top = (yTop, yBack) => [
      [hw, yTop, ro], [so, yTop, ro], [so, yTop - L], [so + t, yTop - L], [so + t, yTop - t, ri], [hw - t, yTop - t, ri],
      [hw - t, yBack, ri], [-hw + t, yBack, ri], [-hw + t, yTop - t, ri], [-so - t, yTop - t, ri], [-so - t, yTop - L],
      [-so, yTop - L], [-so, yTop, ro], [-hw, yTop, ro],
    ];
    if (!s.b2b) return { outer: roundedLoop([[-hw, -hh, ro], [hw, -hh, ro], ...top(hh, -hh + t)]), holes: [] };
    // back to back: the bottom half is the top half mirrored (y -> -y), walked the other way round
    const upper = top(hh, t);
    const lower = top(hh, t).map(([x, y, r]) => (r === undefined ? [-x, -y] : [-x, -y, r]));
    return { outer: roundedLoop([...upper, ...lower]), holes: [] };
  },
};

/** Named alignment points of a profile (bbox points, centroid, and the angle heel). */
function makeAnchors(rec, bbox, centroid) {
  const [x0, y0] = bbox.min;
  const [x1, y1] = bbox.max;
  const xm = (x0 + x1) / 2;
  const ym = (y0 + y1) / 2;
  const anchors = {
    center: [0, 0],
    centroid: [centroid[0], centroid[1]],
    'top-left': [x0, y1], top: [xm, y1], 'top-right': [x1, y1],
    left: [x0, ym], right: [x1, ym],
    'bottom-left': [x0, y0], bottom: [xm, y0], 'bottom-right': [x1, y0],
  };
  if (rec.kind === 'angle') anchors.heel = [x0, y0];
  return anchors;
}

/**
 * Cross-section profile of a shape: { outer, holes, bbox, centroid, area, anchors } in inches, origin
 * at the bbox center. opts.fillets === false drops every fillet / corner radius (plain polygons;
 * round sections stay round).
 */
export function sectionProfile(shape, opts = {}) {
  const rec = asRecord(shape);
  const { outer, holes } = BUILDERS[rec.kind](rec, opts.fillets !== false);
  const bbox = loopBBox(outer);
  let A = 0, Mx = 0, My = 0;
  for (const lp of [outer, ...holes]) {
    const m = loopMoments(lp);
    A += m.A;
    Mx += m.Mx;
    My += m.My;
  }
  const centroid = [Mx / A, My / A];
  return { outer, holes, bbox, centroid, area: A, anchors: makeAnchors(rec, bbox, centroid) };
}

/** Bounding-box { depth (vertical), width (horizontal) } of the un-rotated section, inches. */
export function shapeDims(shape) {
  const rec = asRecord(shape);
  return { depth: rec.depth, width: rec.width };
}

/** Weight per foot, lb/ft: AISC W for catalog shapes, steel density 490 lb/ft^3 for bar stock. */
export function weightPerFoot(shape) {
  const rec = asRecord(shape);
  return Number.isFinite(rec.W) ? rec.W : steelWeightPerFoot(rec.A);
}

// ---------------------------------------------------------------------------------------------
// Dimension text: parse / format fractional inches, shop labels
// ---------------------------------------------------------------------------------------------

/** Parse "3", "0.25", ".25", "3/16", "1-1/2" or "1 1/2" to inches; NaN when it is not a dimension. */
export function parseInches(text) {
  const s = String(text).trim().replace(/["”″]$/, '').trim();
  let m = /^(\d+)(?:-|\s+)(\d+)\/(\d+)$/.exec(s);
  if (m) return +m[3] ? +m[1] + m[2] / m[3] : NaN;
  m = /^(\d+)\/(\d+)$/.exec(s);
  if (m) return +m[2] ? m[1] / m[2] : NaN;
  return /^(\d+\.?\d*|\.\d+)$/.test(s) ? parseFloat(s) : NaN;
}

/** Fractional inches for bar-stock labels (nearest 1/64, reduced): 0.25 -> "1/4", 1.5 -> "1-1/2". */
export function formatInches(x) {
  const n64 = Math.round(x * 64);
  if (Math.abs(n64 / 64 - x) > 5e-4) return String(+x.toFixed(4)); // not a clean fraction: decimal
  const whole = Math.floor(n64 / 64);
  let num = n64 % 64;
  let den = 64;
  while (num && num % 2 === 0) { num /= 2; den /= 2; }
  if (!num) return String(whole);
  return whole ? `${whole}-${num}/${den}` : `${num}/${den}`;
}

/**
 * Shop label: "W8x31", "L3x3x1/4", "HSS3x3x3/16", "HSS4.000x0.250", "PIPE 2 STD", "C6x10.5", "WT6x13",
 * "FB 3x1/4" (width x thickness), "SB 1", "RB 3/4", "PL 1/2x6" (thickness x width).
 */
export function sectionLabel(shape) {
  const r = asRecord(shape);
  switch (r.family) {
    case 'FB': return `FB ${formatInches(r.w)}x${formatInches(r.t)}`;
    case 'PL': return `PL ${formatInches(r.t)}x${formatInches(r.w)}`;
    case 'SB': return `SB ${formatInches(r.s)}`;
    case 'RB': return `RB ${formatInches(r.d)}`;
    case 'PIPE': {
      const m = /^pipe\s*(.+?)\s*(STD|XXS|XS)$/i.exec(r.name);
      return m ? `PIPE ${m[1]} ${m[2].toUpperCase()}` : r.name;
    }
    case 'TSLOT': return `${r.name} T-SLOT`;
    case 'STRUT': return `${r.name} STRUT`;
    default: return r.name.replace(/X/g, 'x');
  }
}

// ---------------------------------------------------------------------------------------------
// Bar stock
// ---------------------------------------------------------------------------------------------

/** First finite positive value among dims[keys...] (dims may also be a bare number). */
function pickDim(dims, ...keys) {
  if (typeof dims === 'number') return dims > 0 && Number.isFinite(dims) ? dims : NaN;
  for (const k of keys) {
    const v = dims?.[k];
    if (typeof v === 'number' && v > 0 && Number.isFinite(v)) return v;
  }
  return NaN;
}

/**
 * Bar-stock shape record. kind: 'FB' {w, t} flat bar, 'SB' {s} square bar, 'RB' {d} round bar,
 * 'PL' {w, t} plate (rectangle w horizontal x t vertical). SB/RB also accept a bare number.
 */
export function barShape(kind, dims) {
  const family = String(kind).toUpperCase();
  let raw;
  if (family === 'FB' || family === 'PL') {
    const w = pickDim(dims, 'w', 'width');
    const t = pickDim(dims, 't', 'thickness');
    if (!(w > 0 && t > 0)) throw new RangeError(`bar ${family}: positive w and t required`);
    const name = family === 'FB'
      ? `FB ${formatInches(w)}x${formatInches(t)}`
      : `PL ${formatInches(t)}x${formatInches(w)}`;
    raw = { name, w, t, A: w * t };
  } else if (family === 'SB') {
    const s = pickDim(dims, 's', 'size', 'side');
    if (!(s > 0)) throw new RangeError('bar SB: positive s required');
    raw = { name: `SB ${formatInches(s)}`, s, A: s * s };
  } else if (family === 'RB') {
    const d = pickDim(dims, 'd', 'diameter');
    if (!(d > 0)) throw new RangeError('bar RB: positive d required');
    raw = { name: `RB ${formatInches(d)}`, d, A: (Math.PI * d * d) / 4 };
  } else {
    throw new RangeError(`bar: unknown kind "${kind}" (use FB, SB, RB or PL)`);
  }
  return makeRecord({ ...raw, type: family, family, W: steelWeightPerFoot(raw.A) });
}

const BAR_NAME = /^(FB|FLATBAR|FLAT|SB|SQUAREBAR|SQUARE|SQ|RB|ROUNDBAR|ROUND|RND|PL|PLATE|PLT)(?=[\d.])(.+)$/;
const BAR_ALIAS = {
  FB: 'FB', FLATBAR: 'FB', FLAT: 'FB',
  SB: 'SB', SQUAREBAR: 'SB', SQUARE: 'SB', SQ: 'SB',
  RB: 'RB', ROUNDBAR: 'RB', ROUND: 'RB', RND: 'RB',
  PL: 'PL', PLATE: 'PL', PLT: 'PL',
};

/** Bar record from a normalized name ("FB3X1/4", "PL1/2X6", "SB1", "RB3/4"), or null. */
function parseBarName(s) {
  const m = BAR_NAME.exec(s);
  if (!m) return null;
  const family = BAR_ALIAS[m[1]];
  const n = m[2].split('X').map(parseInches);
  if (n.some((v) => !(v > 0))) return null;
  if (family === 'FB') return n.length === 2 ? barShape('FB', { w: n[0], t: n[1] }) : null;
  if (family === 'PL') return n.length === 2 ? barShape('PL', { t: n[0], w: n[1] }) : null;
  return n.length === 1 ? barShape(family, n[0]) : null;
}

/** Common stock sizes offered by sizes() for bar families; bar()/get() accept any size. */
function stockDims(family) {
  const out = [];
  const FRAC = [1 / 8, 3 / 16, 1 / 4, 5 / 16, 3 / 8, 1 / 2, 5 / 8, 3 / 4, 1];
  if (family === 'FB') {
    for (const w of [3 / 4, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 5, 6, 8]) {
      for (const t of FRAC) if (t <= w / 2 + 1e-9) out.push({ w, t });
    }
  } else if (family === 'PL') {
    for (const t of [3 / 16, 1 / 4, 5 / 16, 3 / 8, 1 / 2, 5 / 8, 3 / 4, 7 / 8, 1, 1.25, 1.5, 2]) {
      for (const w of [2, 3, 4, 5, 6, 8, 10, 12]) out.push({ w, t });
    }
  } else if (family === 'SB') {
    for (const s of [1 / 4, 3 / 8, 1 / 2, 5 / 8, 3 / 4, 7 / 8, 1, 1.25, 1.5, 2]) out.push({ s });
  } else if (family === 'RB') {
    for (const d of [1 / 4, 3 / 8, 1 / 2, 5 / 8, 3 / 4, 7 / 8, 1, 1.125, 1.25, 1.5, 1.75, 2, 2.5, 3]) out.push({ d });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Catalog library
// ---------------------------------------------------------------------------------------------

const FAMILY_DEFS = [
  { key: 'W', label: 'W Shapes (wide flange)' },
  { key: 'M', label: 'M Shapes (miscellaneous beams)' },
  { key: 'S', label: 'S Shapes (American standard beams)' },
  { key: 'HP', label: 'HP Shapes (bearing piles)' },
  { key: 'C', label: 'C Shapes (American standard channels)' },
  { key: 'MC', label: 'MC Shapes (miscellaneous channels)' },
  { key: 'L', label: 'Angles' },
  { key: 'HSSR', label: 'HSS Rectangular/Square' },
  { key: 'HSSC', label: 'HSS Round' },
  { key: 'PIPE', label: 'Pipe' },
  { key: 'WT', label: 'WT Shapes (tees cut from W)' },
  { key: 'MT', label: 'MT Shapes (tees cut from M)' },
  { key: 'ST', label: 'ST Shapes (tees cut from S)' },
  { key: 'FB', label: 'Flat Bar', bar: true },
  { key: 'SB', label: 'Square Bar', bar: true },
  { key: 'RB', label: 'Round Bar', bar: true },
  { key: 'PL', label: 'Plate', bar: true },
  { key: 'TSLOT', label: 'T-Slot Aluminum (1010, 1515...)' },
  { key: 'STRUT', label: 'Strut Channel (P1000...)' },
];

/** Aluminum (6105-T5 / 6063-T6 class) and steel densities for profiles whose catalog weight is missing, lb/in^3. */
const DENSITY = { aluminum: 0.0975, steel: 0.2836 };

/** Punched back patterns of strut channel (catalog suffixes): key in the data file, name suffix, shape. */
const STRUT_PATTERNS = [
  { key: 'S_T_slotted', suffix: 'T', kind: 'slot' },
  { key: 'H_round_holes', suffix: 'HS', kind: 'hole' },
  { key: 'SL_long_slot', suffix: 'SL', kind: 'slot' },
  { key: 'KO_knockout', suffix: 'KO', kind: 'hole' },
];

/**
 * T-slot and strut records from profiles-tslot-strut.json: T-slot profiles carry their series' slot dimensions;
 * single strut channels also come with their punched back patterns (P1000T, P1000HS...), weights from the catalog
 * or, where it is not published, from the profile area (less the punched holes).
 */
function extraRecords(extra) {
  const out = { TSLOT: [], STRUT: [] };
  if (!extra) return out;
  const series = new Map((extra.tslot?.series || []).map((x) => [x.series, x]));
  for (const p of extra.tslot?.profiles || []) {
    const sr = series.get(p.series);
    if (!sr) continue;
    out.TSLOT.push(makeRecord({
      name: p.name, family: 'TSLOT', type: 'TSLOT', w: p.w, h: p.h, slots: p.slots, bores: p.bores, smooth: !!p.smooth,
      module: sr.module, o: sr.slot_opening, lip: sr.lip_t, cw: sr.cavity_w, d1: sr.wall_depth, fw: sr.floor_w, sd: sr.slot_depth,
      bore: sr.center_bore, tap: sr.tap_thread, material: 'aluminum', W: p.weight_lb_ft, A: p.area_in2, Ix: p.Ix_in4, Iy: p.Iy_in4,
      desc: `T-slot ${formatInches(p.w)} x ${formatInches(p.h)}${p.smooth ? ' smooth' : ''}`,
    }));
  }
  const st = extra.strut || {};
  const ri = st.bend_r_derived ?? 0.05;
  for (const p of st.profiles || []) {
    const raw = {
      name: p.name, family: 'STRUT', type: 'STRUT', w: p.w, h: p.h, t: p.t, gauge: p.gauge, o: p.slot_opening, lip: p.lip_depth,
      ri: p.inside_r ?? ri, b2b: !!p.back_to_back, material: 'steel', W: p.weight_lb_ft, A: p.area_in2, Ix: p.Ix_in4, Iy: p.Iy_in4, desc: p.label,
    };
    if (!(raw.W > 0) || !(raw.A > 0)) {
      const A = sectionProfile(makeRecord({ ...raw, W: 1, A: 1 })).area;
      raw.A = raw.A > 0 ? raw.A : A;
      raw.W = raw.W > 0 ? raw.W : raw.A * DENSITY.steel * 12;
    }
    const base = makeRecord(raw);
    out.STRUT.push(base);
    if (raw.b2b) continue; // back-to-back channels are not punched
    for (const pd of STRUT_PATTERNS) {
      const d = st.slotted_backs?.[pd.key];
      if (!d) continue;
      const pattern = pd.kind === 'slot'
        ? { kind: 'slot', w: d.slot_w, l: d.slot_l, pitch: d.pitch }
        : { kind: 'hole', d: d.dia, pitch: d.pitch };
      const holeArea = pd.kind === 'slot' ? (d.slot_l - d.slot_w) * d.slot_w + Math.PI * (d.slot_w / 2) ** 2 : Math.PI * (d.dia / 2) ** 2;
      const published = d.published_weights?.[p.name];
      const W = published || raw.W - (holeArea * raw.t * DENSITY.steel * 12) / d.pitch;
      const what = pd.kind === 'slot' ? `${formatInches(d.slot_w)} x ${formatInches(d.slot_l)} slots` : `${formatInches(d.dia)} holes`;
      pattern.label = `${what} on ${formatInches(d.pitch)}" centers`;
      out.STRUT.push(makeRecord({ ...raw, name: `${p.name}${pd.suffix}`, base: p.name, W, desc: `${p.label}, ${pattern.label}`, pattern }));
    }
  }
  return out;
}

/** Row groups of the AISC JSON that hold shapes. */
const SOURCE_KEYS = ['wide_flange', 'channel', 'angle', 'hss_rect', 'round', 'tee'];

/** Designation depth: the first number of the AISC name (8 for W8X31), so W14X426 sorts with the W14s. */
function nominalDepth(rec) {
  const m = /^[A-Za-z]+(\d+(?:\.\d+)?)/.exec(rec.name);
  return m ? parseFloat(m[1]) : rec.depth;
}

const cmpName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/** Sort order per kind: by depth then weight; angles by long leg, short leg, thickness. */
const SORTERS = {
  wide: (a, b) => nominalDepth(a) - nominalDepth(b) || a.W - b.W || a.d - b.d || cmpName(a, b),
  angle: (a, b) => a.d - b.d || a.b - b.b || a.t - b.t || cmpName(a, b),
  hssr: (a, b) => a.Ht - b.Ht || a.Bout - b.Bout || a.tnom - b.tnom || cmpName(a, b),
  round: (a, b) => a.OD - b.OD || a.tnom - b.tnom || cmpName(a, b),
};
SORTERS.channel = SORTERS.wide;
SORTERS.tee = SORTERS.wide;

/** Canonical lookup text: upper case, "3 1/2" -> "3-1/2", every other space removed. */
function normName(text) {
  return String(text)
    .replace(/[   ]/g, ' ')
    .replace(/[×✕]/g, 'x')
    .trim()
    .toUpperCase()
    .replace(/(\d)\s+(\d+\/\d+)/g, '$1-$2')
    .replace(/\s+/g, '');
}

/**
 * Numeric identity of a normalized name so "HSS4X0.25", "HSS4.000X0.250" and "L3X3X.25" match the
 * AISC spelling: [prefix, ...dims as fixed 4-decimal text] (non-numeric tokens such as "14GA" stay text).
 */
function numericParts(s) {
  let m = /^PIPE(.+?)(STD|XXS|XS)$/.exec(s);
  if (m) {
    const od = parseInches(m[1]);
    return Number.isFinite(od) ? ['PIPE', od.toFixed(4), m[2]] : null;
  }
  m = /^([A-Z]+)(\d.*|\..*)$/.exec(s);
  if (!m) return null;
  const dims = m[2].split('X').map((tok) => {
    const v = parseInches(tok);
    return Number.isFinite(v) ? v.toFixed(4) : tok;
  });
  return [m[1], ...dims];
}

/**
 * Build the library from the parsed aisc-shapes.json (and, optionally, profiles-tslot-strut.json). Returns
 * { source, families(), sizes(key), records(key), get(name), bar(kind, dims) }.
 */
export function createLibrary(data, extra = null) {
  const src = data && !data.wide_flange && data.default ? data.default : data;
  if (!src || typeof src !== 'object') throw new TypeError('createLibrary: AISC shapes data required');
  const more = extra && !extra.tslot && extra.default ? extra.default : extra;

  const byFamily = new Map(FAMILY_DEFS.map((f) => [f.key, []]));
  for (const key of SOURCE_KEYS) {
    for (const row of src[key] || []) {
      const list = byFamily.get(familyOf(row));
      if (list) list.push(makeRecord(row));
    }
  }
  const ex = extraRecords(more);
  for (const f of FAMILY_DEFS) {
    if (f.bar) byFamily.set(f.key, stockDims(f.key).map((d) => barShape(f.key, d)));
    else if (ex[f.key]) byFamily.set(f.key, ex[f.key]); // catalog order (series, then smooth; a channel then its punchings)
    else byFamily.get(f.key).sort(SORTERS[KIND_BY_FAMILY[f.key]]);
  }

  const exact = new Map(); // normalized AISC name -> record
  const numeric = new Map(); // numeric identity -> record
  for (const f of FAMILY_DEFS) {
    if (f.bar) continue;
    for (const rec of byFamily.get(f.key)) {
      const n = normName(rec.name);
      if (!exact.has(n)) exact.set(n, rec);
      const parts = numericParts(n);
      if (parts && !numeric.has(parts.join('|'))) numeric.set(parts.join('|'), rec);
    }
  }

  /** Numeric-identity lookup; angles and rectangular HSS also match with the two sides swapped. */
  const byNumeric = (s) => {
    const parts = numericParts(s);
    if (!parts) return null;
    const hit = numeric.get(parts.join('|'));
    if (hit) return hit;
    if ((parts[0] === 'L' || parts[0] === 'HSS') && parts.length === 4) {
      return numeric.get([parts[0], parts[2], parts[1], parts[3]].join('|')) || null;
    }
    return null;
  };

  return {
    source: typeof src.source === 'string' ? src.source : '',

    /** Shape families in picker order: [{ key, label, count, custom? }] (custom = any size accepted; empty ones left out). */
    families() {
      return FAMILY_DEFS.filter((f) => f.bar || byFamily.get(f.key).length).map((f) => ({
        key: f.key,
        label: f.label,
        count: byFamily.get(f.key).length,
        ...(f.bar ? { custom: true } : {}),
      }));
    },

    /** Size names of a family, sorted by depth then weight (angles: leg, leg, thickness). */
    sizes(familyKey) {
      return (byFamily.get(String(familyKey).toUpperCase()) || []).map((r) => r.name);
    },

    /** Shape records of a family in the same order as sizes(). */
    records(familyKey) {
      return (byFamily.get(String(familyKey).toUpperCase()) || []).slice();
    },

    /** Shape record for an AISC name or shop label (case, spacing and decimal/fraction forms tolerated). */
    get(name) {
      const text = name && typeof name === 'object' ? name.name : name;
      if (typeof text !== 'string') return null;
      const s = normName(text);
      if (!s) return null;
      return exact.get(s) || parseBarName(s) || byNumeric(s) || null;
    },

    bar: barShape,
  };
}
