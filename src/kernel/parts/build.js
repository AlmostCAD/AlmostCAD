// Library part solids (worker side), built in the part's own frame: Z is the part axis and z = 0 the seat.
//   screws / rivets   head above the seat (z > 0), shank down into the material (z < 0)
//   nuts / washers    sit on the seat and go up (z from 0 to the thickness)
//   threaded rod      runs up from the seat (z from 0 to L)
//   ball bearing      fills a bore from the seat down (z from 0 to -B)
//   pillow block      base on the seat, shaft axis along Y at height h
//   stepper motor     mounting face on the seat, body up (+z), pilot and shaft down (-z)
//   rack cabinet      stands on the seat, centred on it: width X, depth Y, height up (+z)
//   floor panel       lies on the seat, centred on it, its thickness up (+z)
//   strut fittings    lie on the seat (a bent fitting's first leg, a flat plate), their first hole at the origin
//   channel nut       hangs under the seat (the strut's slot face): its top `drop` below it, L along X, W across Y
//   beam clamp        grips a flange edge: X along the edge, Y into the flange, Z up, the seat the flange's tip on the
//                     jaw it rests on (src/parts/shapes.js clampSide); the rod hangs down from its rod hole
//   rod coupling      centred on the seat (the end of the rod it goes on), along Z
//   concrete insert   set in a face: the slot face on the seat facing out (+z), the channel and its anchors into it
// Dimensions arrive resolved from the main thread (src/parts/catalog.js partGeom), in inches.
// Threads are shown the way a drawing shows them: the threaded length at the pitch diameter (a visible step, close to
// the real mass), unthreaded body at the major diameter.
import { R, regionToFace } from '../occ.js';
import { bentOutline, clampSide, insertAnchors } from '../../parts/shapes.js';

export { bentOutline };

const TAU = Math.PI * 2;
const T30 = Math.tan(Math.PI / 6);
// revolve profiles are drawn in the radial (x) / axial (z) plane and turned about Z
const XZ = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], n: [0, -1, 0] };
const XY = (z = 0) => ({ o: [0, 0, z], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] });

const line = (a, b) => ({ type: 'line', a, b });
/** Closed polygon loop from points. */
function poly(pts) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-9) out.push(line(a, b));
  }
  return out;
}
/** Solid of revolution of a closed (r, z) profile about the Z axis. */
function revolve(pts) {
  const face = regionToFace({ outer: poly(pts), holes: [] }, XZ);
  return R.revolution(face, [0, 0, 0], [0, 0, 1], 360);
}
/** Prism of a closed XY polygon from z0 to z1. */
function prism(pts, z0, z1) {
  const face = regionToFace({ outer: poly(pts), holes: [] }, XY(z0));
  return R.basicFaceExtrusion(face, new R.Vector([0, 0, z1 - z0]));
}
/** Regular hexagon (flats parallel to X) of width across flats `af`. */
function hexPts(af, rot = 0) {
  const rc = af / Math.sqrt(3);
  return Array.from({ length: 6 }, (_, i) => {
    const a = rot + (i * TAU) / 6;
    return [rc * Math.cos(a), rc * Math.sin(a)];
  });
}
const cyl = (r, z0, z1) => R.makeCylinder(r, z1 - z0, [0, 0, z0], [0, 0, 1]);
const boxXYZ = (x0, y0, z0, x1, y1, z1) => R.makeBox([x0, y0, z0], [x1, y1, z1]);
const cylAlong = (r, p, dir, len) => R.makeCylinder(r, len, p, dir);

/** Hex head / nut corner chamfers: 30° cones that leave a circle of diameter `af` on the chamfered face(s). */
function hexChamfered(af, z0, z1, { top = true, bottom = false } = {}) {
  const hex = prism(hexPts(af), z0, z1);
  const rc = af / Math.sqrt(3);
  const R0 = af / 2, Rb = rc * 1.2;
  const dz = (Rb - R0) * T30;
  const pts = [[0, z0]];
  if (bottom) pts.push([R0, z0], [Rb, z0 + dz]); else pts.push([Rb, z0]);
  if (top) pts.push([Rb, z1 - dz], [R0, z1]); else pts.push([Rb, z1]);
  pts.push([0, z1]);
  return hex.intersect(revolve(pts));
}

/**
 * Shank profile points (r, z) from the seat down: unthreaded at d to the thread start, threaded at dp, a 45° point
 * chamfer of the thread depth. Returned without the axis points (the caller closes the profile).
 */
function shankPts(d, dp, L, LT) {
  const c = Math.min(Math.max((d - dp) * 1.2, 0.01), L / 4);
  const z0 = -(L - LT);
  const pts = [];
  if (LT < L - 1e-6) pts.push([d / 2, 0], [d / 2, z0], [dp / 2, z0]);
  else pts.push([dp / 2, 0]);
  pts.push([dp / 2, -L + c], [dp / 2 - c, -L]);
  return pts;
}

const BUILDERS = {
  /** Hex cap screw (ASME B18.2.1): 30° chamfered hex head on the seat, shank down. */
  hexbolt(g) {
    const head = hexChamfered(g.F, 0, g.H, { top: true });
    const shank = revolve([[0, 0.001], ...shankPts(g.d, g.dp, g.L, g.LT), [0, -g.L]]);
    return head.fuse(shank);
  },

  /** Socket head cap screw (ASME B18.3): round head with a hex socket, shank down. */
  shcs(g) {
    const r = g.A / 2, c = Math.min(g.A * 0.06, g.H * 0.2);
    const head = revolve([[0, 0], [r, 0], [r, g.H - c], [r - c, g.H], [0, g.H]]);
    const socket = prism(hexPts(g.J, Math.PI / 6), g.H - g.socket, g.H + 0.01);
    const shank = revolve([[0, 0.001], ...shankPts(g.d, g.dp, g.L, g.LT), [0, -g.L]]);
    return head.cut(socket).fuse(shank);
  },

  /** Hex nut (ASME B18.2.2): double-chamfered hex with a bore at the internal minor diameter. */
  hexnut(g) {
    const body = hexChamfered(g.F, 0, g.H, { top: true, bottom: true });
    return body.cut(cyl(g.bore / 2, -0.01, g.H + 0.01));
  },

  /** Flat washer (ASME B18.22.1). */
  washer(g) {
    return revolve([[g.ID / 2, 0], [g.OD / 2, 0], [g.OD / 2, g.T], [g.ID / 2, g.T]]);
  },

  /**
   * (0.118.0) Square beveled washer (ASTM F436): A square, its hole D, T thick in the middle; the face on the seat slopes
   * (z = slope x: thinner toward +x), the face the nut sits on is flat at z = T. Its +X is turned toward where the flange
   * under it gets thicker.
   */
  bevelwasher(g) {
    const h = g.A / 2, s = g.slope;
    const side = regionToFace({ outer: poly([[-h, -s * h], [h, s * h], [h, g.T], [-h, g.T]]), holes: [] }, { o: [0, -h, 0], x: [1, 0, 0], y: [0, 0, 1], n: [0, -1, 0] });
    const body = R.basicFaceExtrusion(side, new R.Vector([0, g.A, 0]));
    return body.cut(cyl(g.D / 2, -g.A, g.T + 0.01));
  },

  /** Helical spring lock washer (ASME B18.21.1), drawn flat with its split. */
  lockwasher(g) {
    const ring = revolve([[g.ID / 2, 0], [g.OD / 2, 0], [g.OD / 2, g.T], [g.ID / 2, g.T]]);
    const gap = Math.max(g.W * 0.25, 0.01);
    return ring.cut(boxXYZ(0, -gap / 2, -0.01, g.OD, gap / 2, g.T + 0.01));
  },

  /** All-thread rod: threaded full length, chamfered both ends, up from the seat. */
  rod(g) {
    const c = Math.min((g.d - g.dp) * 1.2, g.L / 4);
    return revolve([[0, 0], [g.dp / 2 - c, 0], [g.dp / 2, c], [g.dp / 2, g.L - c], [g.dp / 2 - c, g.L], [0, g.L]]);
  },

  /** Hex washer head tapping screw: washer, hex, threaded shank and a drill (Tek) or gimlet (type AB) point. */
  hwh(g) {
    const washer = cyl(g.washerD / 2, 0, g.washerT);
    const hex = hexChamfered(g.hexAF, g.washerT - 0.001, g.headH, { top: true });
    const rp = g.dp / 2;
    let pts;
    if (g.point === 'drill') {
      const pl = Math.min(g.d * 1.3, g.L * 0.45);
      const rd = g.d * 0.33;
      pts = [[0, 0.001], [rp, 0.001], [rp, -(g.L - pl)], [rd, -(g.L - pl * 0.75)], [rd, -(g.L - pl * 0.3)], [0, -g.L]];
    } else {
      const pl = Math.min(g.d * 1.1, g.L * 0.5);
      pts = [[0, 0.001], [rp, 0.001], [rp, -(g.L - pl)], [0, -g.L]];
    }
    return washer.fuse(hex).fuse(revolve(pts));
  },

  /** Open-end blind rivet (IFI-114), as installed: dome head on the seat, body down. */
  rivet(g) {
    const a = g.headD / 2, hh = g.headH;
    const Rs = (a * a + hh * hh) / (2 * hh);
    const zc = hh - Rs;
    // dome as a polyline arc (a smooth revolve of short chords)
    const dome = [];
    const a0 = Math.atan2(0 - zc, a), a1 = Math.PI / 2;
    for (let i = 0; i <= 12; i++) {
      const t = a0 + ((a1 - a0) * i) / 12;
      dome.push([Rs * Math.cos(t), zc + Rs * Math.sin(t)]);
    }
    dome[0] = [a, 0];
    dome[dome.length - 1] = [0, hh];
    const head = revolve([[0, 0], ...dome]);
    const body = revolve([[0, 0.001], [g.d / 2, 0.001], [g.d / 2, -g.L], [0, -g.L]]);
    return head.fuse(body).cut(cyl(g.mandrelD / 2, -g.L - 0.01, hh + 0.01));
  },

  /** Deep groove ball bearing: inner and outer rings with the seal / shield recessed between them. */
  bearing(g) {
    const ring = revolve([[g.d / 2, 0], [g.D / 2, 0], [g.D / 2, -g.B], [g.d / 2, -g.B]]);
    const t = (g.D - g.d) * 0.2;
    const rIn = g.d / 2 + t, rOut = g.D / 2 - t;
    const rec = Math.min(g.B * 0.08, 0.03);
    const groove = (z0, z1) => revolve([[rIn, z0], [rOut, z0], [rOut, z1], [rIn, z1]]);
    return ring.cut(groove(0.01, -rec)).cut(groove(-g.B + rec, -g.B - 0.01));
  },

  /** UCP pillow block: footed base with two bolt holes, pedestal and round housing; shaft along Y at height h. */
  pillow(g) {
    const R0 = Math.max(g.w - g.h, g.d * 0.8);
    const base = boxXYZ(-g.e / 2, -g.b / 2, 0, g.e / 2, g.b / 2, g.g);
    const webW = Math.min(R0 * 1.7, g.e * 0.62);
    const web = boxXYZ(-webW / 2, -g.b * 0.38, g.g - 0.001, webW / 2, g.b * 0.38, g.h);
    const housing = cylAlong(R0, [0, -g.b / 2, g.h], [0, 1, 0], g.b);
    let body = base.fuse(web).fuse(housing);
    for (const x of [-g.a / 2, g.a / 2]) body = body.cut(cyl(g.s / 2, -0.01, g.g + 0.01).translate(x, 0, 0));
    // bearing insert: inner ring standing proud of the housing, bore for the shaft
    const insert = cylAlong(g.d * 0.78, [0, -g.b * 0.62, g.h], [0, 1, 0], g.b * 1.24);
    body = body.fuse(insert).cut(cylAlong(g.d / 2, [0, -g.b, g.h], [0, 1, 0], g.b * 2));
    const nipple = cyl(Math.min(0.12, R0 * 0.12), g.h + R0 * 0.9, g.h + R0 + 0.2);
    return body.fuse(nipple);
  },

  /** NEMA hybrid stepper: chamfered square body up from the seat, mounting holes, pilot boss and D-shaft down. */
  motor(g) {
    const h = g.face / 2, c = g.face * 0.09;
    const outline = [[-h + c, -h], [h - c, -h], [h, -h + c], [h, h - c], [h - c, h], [-h + c, h], [-h, h - c], [-h, -h + c]];
    let body = prism(outline, 0, g.bodyL);
    const s = g.holeSp / 2;
    for (const [x, y] of [[s, s], [-s, s], [-s, -s], [s, -s]]) {
      body = body.cut(cyl(g.holeD / 2, -0.01, g.holeDepth).translate(x, y, 0));
    }
    // a parting line between the front flange and the stator stack
    const ring = Math.min(g.bodyL * 0.12, 0.12);
    body = body.cut(prism(outline.map(([x, y]) => [x * 1.2, y * 1.2]), ring, ring + 0.02).cut(prism(outline.map(([x, y]) => [x * 0.985, y * 0.985]), ring - 0.01, ring + 0.03)));
    const pilot = cyl(g.pilotD / 2, -g.pilotH, 0.001);
    let shaft = cyl(g.shaftD / 2, -g.shaftL, 0.001);
    if (g.flat > 0) {
      const fl = g.shaftL * 0.8;
      shaft = shaft.cut(boxXYZ(g.shaftD / 2 - g.flat, -g.shaftD, -g.shaftL - 0.01, g.shaftD, g.shaftD, -g.shaftL + fl));
    }
    return body.fuse(pilot).fuse(shaft);
  },
};

function bentPlate(g) {
  const { pts, dirs, nrm, outline } = bentOutline(g);
  const face = regionToFace({ outer: poly(outline), holes: [] }, { o: [0, -g.w / 2, 0], x: [1, 0, 0], y: [0, 0, 1], n: [0, -1, 0] });
  let body = R.basicFaceExtrusion(face, new R.Vector([0, g.w, 0]));
  g.legs.forEach((leg, i) => {
    const n3 = [nrm[i][0], 0, nrm[i][1]], d3 = [dirs[i][0], 0, dirs[i][1]];
    for (const hole of leg.holes || []) {
      const c = [pts[i][0] + dirs[i][0] * hole.at, 0, pts[i][1] + dirs[i][1] * hole.at];
      const from = (s) => [c[0] + d3[0] * s - n3[0] * 0.01, 0, c[2] + d3[2] * s - n3[2] * 0.01];
      const r = hole.d / 2, len = g.t + 0.02;
      if (!(hole.l > hole.d)) { body = body.cut(cylAlong(r, from(0), n3, len)); continue; }
      // a slot along the leg: two round ends and the straight between them
      const h = (hole.l - hole.d) / 2;
      body = body.cut(cylAlong(r, from(-h), n3, len)).cut(cylAlong(r, from(h), n3, len));
      const sf = regionToFace({ outer: poly([[-h, -r], [h, -r], [h, r], [-h, r]]), holes: [] }, { o: from(0), x: d3, y: [0, 1, 0], n: n3 });
      body = body.cut(R.basicFaceExtrusion(sf, new R.Vector(n3.map((v) => v * len))));
    }
  });
  return body;
}
BUILDERS.bent = bentPlate;

/**
 * A flat plate fitting (splice plates, square washers, L / T / cross corner plates): its outline in XY (x, y) lies on
 * the seat and goes up its thickness t; holes go straight through ({x, y, d}, or a slot {x, y, d, l, ang}: l long,
 * turned ang degrees from +X).
 */
function flatPlate(g) {
  let body = prism(g.outline, 0, g.t);
  const len = g.t + 0.02;
  for (const ho of g.holes || []) {
    const r = ho.d / 2;
    if (!(ho.l > ho.d)) { body = body.cut(cylAlong(r, [ho.x, ho.y, -0.01], [0, 0, 1], len)); continue; }
    const a = ((ho.ang || 0) * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a), h = (ho.l - ho.d) / 2;
    const end = (s) => [ho.x + ux * s, ho.y + uy * s, -0.01];
    body = body.cut(cylAlong(r, end(-h), [0, 0, 1], len)).cut(cylAlong(r, end(h), [0, 0, 1], len));
    const c = (s, n) => [ho.x + ux * s - uy * n, ho.y + uy * s + ux * n];
    body = body.cut(prism([c(-h, -r), c(h, -r), c(h, r), c(-h, r)], -0.01, g.t + 0.01));
  }
  return body;
}
BUILDERS.flatplate = flatPlate;

/**
 * A channel nut where it sits in the channel: under the lips (its top `drop` below the slot face, the seat), L along
 * the channel (X), W across it (Y), t thick, tapped through (shown at the minor diameter like a hex nut). The spring
 * under it is not drawn (no maker prints its size).
 */
BUILDERS.channelnut = (g) => {
  const z1 = -g.drop, z0 = z1 - g.t;
  return boxXYZ(-g.L / 2, -g.W / 2, z0, g.L / 2, g.W / 2, z1).cut(cyl(g.bore / 2, z0 - 0.01, z1 + 0.01));
};

/**
 * A beam clamp for rod as it hangs on a flange edge (0.99.0), in its own frame (src/parts/shapes.js clampSide): X along the
 * flange edge, Y into the flange, Z up, the origin at the flange's tip on the jaw it rests on. The side outline goes
 * across the clamp's width (W, centred), cut to its plan where it has one (a flange clamp's narrow jaws widening at the
 * back); the rod hole and the set screw's tapped hole go through (a rod dropped on the rod hole's edge goes in it); the
 * set screw (drawn at its pitch diameter, its square head on top) comes down onto the flange: its tip `grip` above the
 * origin (the flange's thickness, at most what the throat takes), its lock nut on the jaw it threads through.
 */
function beamClamp(g) {
  const side = clampSide(g);
  const width = g.plan ? Math.max(...g.plan.map((p) => Math.abs(p[0]))) * 2 + 0.2 : g.W;
  const face = regionToFace({ outer: poly(side), holes: [] }, { o: [-width / 2, 0, 0], x: [0, 1, 0], y: [0, 0, 1], n: [1, 0, 0] });
  let body = R.basicFaceExtrusion(face, new R.Vector([width, 0, 0]));
  if (g.plan) {
    const zs = side.map((p) => p[1]);
    body = body.intersect(prism(g.plan, Math.min(...zs) - 0.1, Math.max(...zs) + 0.1));
  }
  const tip = Math.min(Math.max(Number(g.grip) || 0, 0), g.max);
  // the pieces a drawing shows beside the side outline (0.99.0: a second jaw, a bolt, a U-bolt, a plate ...)
  if (g.extra?.length) body = piecesOnto(body, g.extra, tip);
  for (const ho of g.holes) body = body.cut(cyl(ho.d / 2, ho.z0 - 0.01, ho.z1 + 0.01).translate(0, ho.y, 0));
  const sc = g.screw;
  if (!sc) return body;
  // down onto the flange from above (dir 1), or up against it from below (dir -1: a clamp whose jaw sits on top of the
  // flange); its head beyond its length, its lock nut against the jaw it goes through (at `top`, on the head's side)
  const s = sc.dir < 0 ? -1 : 1, z = (v) => s * v;
  const zs = (a, b) => [Math.min(z(a), z(b)), Math.max(z(a), z(b))];
  const shank = cyl(sc.d / 2, ...zs(tip, tip + sc.L)).translate(0, sc.y, 0);
  const [h0, h1] = zs(tip + sc.L, tip + sc.L + sc.H);
  const head = sc.hex ? prism(hexPts(sc.F), h0, h1).translate(0, sc.y, 0) : boxXYZ(-sc.F / 2, sc.y - sc.F / 2, h0, sc.F / 2, sc.y + sc.F / 2, h1);
  body = body.fuse(shank).fuse(head);
  if (sc.nut === false) return body;
  const [n0, n1] = s > 0 ? [sc.top, sc.top + sc.nutH] : [sc.top - sc.nutH, sc.top];
  const nut = prism(hexPts(sc.nutF), n0, n1).cut(cyl(sc.bore / 2, n0 - 0.01, n1 + 0.01)).translate(0, sc.y, 0);
  return body.fuse(nut);
}
BUILDERS.clamp = beamClamp;

/**
 * A part's pieces as its drawing shows them (0.99.0), in the part's own frame, each added, cut or kept to (`op` 'add',
 * 'cut', 'clip'), in order: `side` a Y-Z outline across X (x0..x1), `front` an X-Z outline across Y (y0..y1), `plan` an
 * X-Y outline up Z (z0..z1), `box` lo..hi, `cyl` a round bar from a to b, `tube` a bent round bar through its points (a
 * U-bolt, a J-hook), `hex` a nut on an axis (its bore through). `grip`: rides up with the set screw (by `tip`).
 */
function piecesOnto(body, pieces, tip = 0) {
  let run = [], op = null;
  const flush = () => {
    if (!run.length) return;
    const one = run.length === 1 ? run[0] : R.makeCompound(run);
    body = !body ? one : op === 'cut' ? body.cut(one) : op === 'clip' ? body.intersect(one) : body.fuse(one);
    run = [];
  };
  for (const pc of pieces) {
    const o = pc.op || 'add';
    // a clip keeps to one shape at a time; adds and cuts in a row go in one boolean each
    if (o !== op || o === 'clip') { flush(); op = o; }
    let sh = pieceSolid(pc);
    // (a piece that rides with the set screw: up by the flange it grips, or down for a jaw under it: grip -1)
    if (pc.grip && tip) sh = sh.translate(0, 0, tip * (pc.grip === true ? 1 : pc.grip));
    run.push(sh);
  }
  flush();
  return body;
}

function pieceSolid(pc) {
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const len = (v) => Math.hypot(...v);
  switch (pc.t) {
    case 'side': return R.basicFaceExtrusion(regionToFace({ outer: poly(pc.pts), holes: [] }, { o: [pc.x[0], 0, 0], x: [0, 1, 0], y: [0, 0, 1], n: [1, 0, 0] }), new R.Vector([pc.x[1] - pc.x[0], 0, 0]));
    case 'front': return R.basicFaceExtrusion(regionToFace({ outer: poly(pc.pts), holes: [] }, { o: [0, pc.y[0], 0], x: [1, 0, 0], y: [0, 0, 1], n: [0, -1, 0] }), new R.Vector([0, pc.y[1] - pc.y[0], 0]));
    case 'plan': return prism(pc.pts, pc.z[0], pc.z[1]);
    case 'box': return boxXYZ(...pc.lo, ...pc.hi);
    case 'cyl': { const d = sub(pc.b, pc.a); return cylAlong(pc.r, pc.a, d.map((v) => v / len(d)), len(d)); }
    case 'tube': {
      const parts = [];
      for (let i = 1; i < pc.pts.length; i++) {
        const d = sub(pc.pts[i], pc.pts[i - 1]);
        parts.push(cylAlong(pc.r, pc.pts[i - 1], d.map((v) => v / len(d)), len(d)));
        if (i < pc.pts.length - 1) parts.push(R.makeSphere(pc.r).translate(...pc.pts[i]));
      }
      return parts.reduce((a, b) => a.fuse(b));
    }
    case 'hex': {
      // a nut on its axis: built up Z, then turned onto x or y
      let n = prism(hexPts(pc.af), -pc.h / 2, pc.h / 2);
      if (pc.bore) n = n.cut(cyl(pc.bore / 2, -pc.h, pc.h));
      if (pc.axis === 'x') n = n.rotate(90, [0, 0, 0], [0, 1, 0]);
      if (pc.axis === 'y') n = n.rotate(-90, [0, 0, 0], [1, 0, 0]);
      return n.translate(...pc.c);
    }
    default: throw new Error(`Unknown piece "${pc.t}"`);
  }
}

/**
 * A rod coupling (0.99.0): a plain hex `af` across its flats, L long, centred on its seat (the end of the rod it goes on:
 * half of it over that rod), tapped through at the thread's minor diameter (a reducing coupling half its length each).
 */
BUILDERS.coupling = (g) => {
  let body = prism(hexPts(g.af), -g.L / 2, g.L / 2);
  for (const b of g.bores) body = body.cut(cyl(b.d / 2, b.z0 - (b.z0 <= -g.L / 2 + 1e-9 ? 0.01 : 0), b.z1 + (b.z1 >= g.L / 2 - 1e-9 ? 0.01 : 0)));
  return body;
};

/**
 * A continuous concrete insert (0.99.0) set in a face: its channel (the catalog's section, the frames library's) along X,
 * centred, the slot face on the seat facing out (+z) and the channel going into the material; anchor tabs bent up out
 * of the back at the catalog's pitch (src/parts/shapes.js insertAnchors), each standing `rise` beyond the back with its top
 * bent over (`hook`) above the opening it leaves in the back; an end cap (B-Line's, its printed size) across each end.
 */
function concreteInsert(g) {
  const frame = { o: [-g.L / 2, 0, -g.h / 2], x: [0, 1, 0], y: [0, 0, 1], n: [1, 0, 0] };
  let body = R.basicFaceExtrusion(regionToFace({ outer: g.outer, holes: g.holes }, frame), new R.Vector([g.L, 0, 0]));
  const a = g.anchor, t = g.t, zb = -g.h, hw = a.width / 2;
  const openings = [], adds = [];
  for (const an of insertAnchors(g)) {
    const x0 = an.x;
    openings.push(boxXYZ(an.open[0], -hw, zb - 0.01, an.open[1], hw, zb + t + 0.01));
    // the tab: up from the back, its top bent over its opening (one solid: an L in the X-Z plane across the tab's width)
    const ht = [[x0, zb + 0.001], [x0 + t, zb + 0.001], [x0 + t, zb - a.rise + t], [x0 + a.hook, zb - a.rise + t], [x0 + a.hook, zb - a.rise], [x0, zb - a.rise]];
    adds.push(R.basicFaceExtrusion(regionToFace({ outer: poly(ht), holes: [] }, { o: [0, -hw, 0], x: [1, 0, 0], y: [0, 0, 1], n: [0, -1, 0] }), new R.Vector([0, 2 * hw, 0])));
  }
  if (g.cap) {
    for (const s of [-1, 1]) {
      const x = s > 0 ? g.L / 2 - g.cap.t : -g.L / 2;
      adds.push(boxXYZ(x, -g.w / 2, -g.cap.A, x + g.cap.t, g.w / 2, 0));
    }
  }
  // one cut and one fuse for all of them (a 20 ft insert has 60 anchors)
  if (openings.length) body = body.cut(openings.length === 1 ? openings[0] : R.makeCompound(openings));
  if (adds.length) body = body.fuse(adds.length === 1 ? adds[0] : R.makeCompound(adds));
  return body;
}
BUILDERS.insert = concreteInsert;
/** A part made of the kernel's pieces in its own frame (0.99.1: a retainer strap, a swivel nut): see piecesOnto. */
BUILDERS.pieces = (g) => piecesOnto(null, g.pieces);

/**
 * Bought equipment drawn by its outside: what duct and steel have to clear. A rack cabinet is its outside box (the
 * makers print the outside, not the doors' or rails' own sizes); a raised floor panel is its square and thickness
 * (perforations and grates are said in its name and card, not cut: their patterns are not printed).
 */
BUILDERS.cabinet = (g) => boxXYZ(-g.W / 2, -g.D / 2, 0, g.W / 2, g.D / 2, g.H);
BUILDERS.floorpanel = (g) => boxXYZ(-g.S / 2, -g.S / 2, 0, g.S / 2, g.S / 2, g.t);

/** The solid of a geometry record, in the part's own frame. */
export function partShape(geom) {
  const b = BUILDERS[geom?.kind];
  if (!b) throw new Error(`Unknown part geometry "${geom?.kind}"`);
  return b(geom);
}

/** How far a part reaches along its axis, for stacking: {below, above} (positive distances from the seat). */
export function partExtent(geom) {
  switch (geom.kind) {
    case 'hexbolt': return { below: geom.L, above: geom.H };
    case 'shcs': return { below: geom.L, above: geom.H };
    case 'hwh': return { below: geom.L, above: geom.headH };
    case 'rivet': return { below: geom.L, above: geom.headH };
    case 'hexnut': return { below: 0, above: geom.H };
    case 'washer': case 'lockwasher': return { below: 0, above: geom.T };
    case 'bevelwasher': return { below: geom.slope * geom.A / 2, above: geom.T };
    case 'rod': return { below: 0, above: geom.L };
    case 'bearing': return { below: geom.B, above: 0 };
    case 'pillow': return { below: 0, above: geom.w };
    case 'motor': return { below: geom.shaftL, above: geom.bodyL };
    case 'bent': return { below: 0, above: geom.t };
    case 'flatplate': return { below: 0, above: geom.t };
    case 'channelnut': return { below: geom.drop + geom.t, above: 0 };
    case 'clamp': { const zs = clampSide(geom).map((p) => p[1]); return { below: -Math.min(...zs), above: Math.max(...zs) }; }
    case 'coupling': return { below: geom.L / 2, above: geom.L / 2 };
    case 'insert': return { below: geom.h + geom.anchor.rise, above: 0 };
    case 'cabinet': return { below: 0, above: geom.H };
    case 'floorpanel': return { below: 0, above: geom.t };
    default: return { below: 0, above: 0 };
  }
}
