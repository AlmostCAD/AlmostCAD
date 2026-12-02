// Insert Part feature (worker side): library parts (screws, nuts, washers, rivets, bearings, motors) placed on round
// hole edges, hole walls, flat faces or points. On a hole a screw can bring its whole fastener stack — washer under
// the head, washer, lock washer and nut on the far side — and "fit" picks the screw size that passes the hole and the
// stock length that reaches through the material it clamps (measured along the hole every rebuild, so the screw
// follows a thicker plate). Every placed part is its own body carrying meta.part for the info card and the bill of
// materials. Identical parts are built once and the copies moved (rec.xform), so a hundred bolts tessellate once.
import { R, V, frameFromNormal, volumeOf, bboxOf, keepShapes } from '../occ.js';
import { edgeSignature } from '../naming.js';
import { IDENTITY, mulMat, rotation, translation, applyPoint, applyDir } from '../xform.js';
import { partShape, partExtent } from './build.js';
import { lineSpans } from './probe.js';
import { placePoint, placeDir } from '../frames/features.js';
import { normalizeSpec, partGeom, partName, partDesc, sizesOf, threadOf, threadBase, lengthsOf, partFamily, partRow, decText, inchText, fracName } from '../../parts/catalog.js';

/** Display colour of a part's finish. */
const FINISH = {
  steel_zinc: 0xc6ccd2, steel_gr5: 0xc6ccd2, steel_gr8: 0xcdb977, alloy_black: 0x3b3f44, ss18_8: 0xb3bac1, ss410: 0xb3bac1,
  al_steel_mandrel: 0xd3d7db, bearing_steel: 0xa5acb3, cast_iron: 0x56616c, motor: 0x34383d, stainless: 0xb3bac1,
  // structural bolting (0.118.0): plain (black) steel, and hot-dip galvanized's dull grey
  steel_plain: 0x6d747c, f3125_a325: 0x4a4f55, f3125_a490: 0x4a4f55, a563_dh: 0x4a4f55, a194_2h: 0x4a4f55, f436: 0x4a4f55,
  f3125_a325_hdg: 0x9ea4a9, a563_dh_hdg: 0x9ea4a9, f436_hdg: 0x9ea4a9,
};
const SCREWS = new Set(['hex_cap_screw', 'structural_bolt', 'socket_head_cap_screw', 'self_drilling_screw', 'sheet_metal_screw', 'blind_rivet']);
const STACKABLE = new Set(['hex_cap_screw', 'structural_bolt', 'socket_head_cap_screw']);

// ------------------------------------------------------------------ placement
/** {o, z (outward), hole: {r} | null} of one placement reference. */
function placementOf(ctx, at, opts = {}) {
  switch (at?.kind) {
    case 'edge': {
      const r = (ctx.ref.edgeInfo || ctx.ref.edge)(at.ref || at); // the signature is all a hole edge needs
      const s = r.sig;
      // hangers and supports: a beam clamp on a beam's flange, a rod in a hanger's rod hole, a coupling on a rod's end
      const hp = hangerPlacement(ctx, r.bodyId, at.p || s.cc || s.c || null, opts);
      if (hp) return hp;
      if (s.t !== 'CIRCLE' || !s.cc) throw new Error('Pick a round hole edge, a hole wall or a flat face');
      let z = V.norm(s.ax);
      // the hole's flat face says which way is out of the material
      const flat = (s.f || []).find((n) => n.t === 'PLANE' && n.n && Math.abs(V.dot(n.n, z)) > 0.99);
      if (flat) z = V.norm(flat.n);
      return { o: s.cc, z, hole: { r: s.r }, bodyId: r.bodyId };
    }
    case 'face': {
      const ref = at.ref || at;
      const r = (ctx.ref.faceInfo || ctx.ref.face)(ref);
      const s = r.sig;
      const hp = hangerPlacement(ctx, r.bodyId, at.p || s.c || null, opts);
      if (hp) return hp;
      if (s.t === 'PLANE' && s.n) {
        const n = V.norm(s.n);
        const p = at.p || s.c;
        let o = V.sub(p, V.mul(n, V.dot(V.sub(p, s.c), n)));
        // on a strut channel member: the face's centre line (the slot's middle), X along the channel
        const snap = strutSnap(ctx, r.bodyId, o, n, false, opts.slotOnly);
        if (snap) return { o: snap.o, z: snap.z, x: snap.x, hole: null, bodyId: r.bodyId, strut: true };
        // a point beside the face (a tool call's "near" point) moves to the nearest point of the face, said out loud
        const near = at.p ? nearestOnFace(ctx, ref, o) : null;
        if (near) o = near;
        return { o, z: n, hole: null, bodyId: r.bodyId, off: !!near };
      }
      if (s.t === 'CYLINDRE' && s.ax) {
        // a strut's rounded lip or corner (its axis along the channel) is not a hole: the face it rounds into
        const snap = at.p ? strutSnap(ctx, r.bodyId, at.p, V.norm(s.ax), true, opts.slotOnly) : null;
        if (snap) return { o: snap.o, z: snap.z, x: snap.x, hole: null, bodyId: r.bodyId, strut: true };
        return holeWall(ctx.ref.face(ref), at.p);
      }
      throw new Error('Pick a flat face, a round hole edge or a hole wall');
    }
    case 'point':
      return { o: at.p, z: V.norm(at.n || [0, 0, 1]), hole: null };
    case 'origin':
    default:
      return { o: [0, 0, 0], z: [0, 0, 1], hole: null };
  }
}

/**
 * A part put on a strut channel member (Insert Frame, Strut Channel) sits on the middle of one of its four outside faces:
 * the slot face's middle is the slot's centre line (where a fitting's bolt goes into a channel nut), the back's and each
 * side's middle are theirs; its X runs along the channel. Which face: a flat outside face as picked; a flat face inside
 * the channel (the floor or a lip's return, seen through the slot) means the slot face; a rounded lip or corner (`curved`,
 * its axis along the channel) the face it is nearest in the section, side for side; a channel nut (`slotOnly`) always
 * the slot face. {o, z, x} or null (not a strut member, an end face, a round punched hole: those go in as they do on
 * any part).
 */
function strutSnap(ctx, bodyId, p, n, curved, slotOnly = false) {
  const m = bodyId ? ctx.state.body(bodyId)?.member : null;
  if (!m || m.family !== 'STRUT' || !(m.depth > 0) || !(m.width > 0) || !m.a || !m.z) return null;
  // a curved face snaps only when it runs along the channel (a punched hole's wall runs across it); a flat one unless
  // it is an end face
  if (curved ? Math.abs(V.dot(n, m.z)) < 0.999 : Math.abs(V.dot(n, m.z)) > 1e-6) return null;
  const pl = { mirror: !!m.place?.mirror, anchor: m.place?.anchor || [0, 0], offset: m.place?.offset || [0, 0], angle: ((m.place?.rotation || 0) * Math.PI) / 180 };
  const world = (d) => V.add(V.mul(m.x, d[0]), V.mul(m.y, d[1]));
  // the section's faces: the slot face up (+y), the back down, the sides; each by its outward direction and middle
  const faces = [[[0, 1], [0, m.depth / 2]], [[0, -1], [0, -m.depth / 2]], [[1, 0], [m.width / 2, 0]], [[-1, 0], [-m.width / 2, 0]]];
  const along = V.dot(V.sub(p, m.a), m.z);
  const dirOf = (k) => V.norm(world(placeDir(faces[k][0], pl)));
  const midOf = (k) => V.add(V.add(m.a, world(placePoint(faces[k][1], pl))), V.mul(m.z, along));
  const snap = (k) => ({ o: midOf(k), z: dirOf(k), x: m.z });
  // a channel nut only goes in the slot: wherever it is dropped on the member, it hangs under the slot's lips
  if (slotOnly) return snap(0);
  if (!curved) {
    for (let k = 0; k < 4; k++) if (V.dot(dirOf(k), n) >= 0.999 && Math.abs(V.dot(V.sub(midOf(k), p), n)) <= 1e-4) return snap(k);
    // inside the channel: the slot face
    return snap(0);
  }
  // a rounded lip or corner: the face it lies toward, in section sizes (a lip's curl is the slot face's)
  const mid = V.add(V.add(m.a, world(placePoint([0, 0], pl))), V.mul(m.z, along));
  const rel = V.sub(p, mid);
  const u = V.dot(rel, V.norm(world(placeDir([1, 0], pl)))) / (m.width / 2);
  const v = V.dot(rel, V.norm(world(placeDir([0, 1], pl)))) / (m.depth / 2);
  let best = 0, bestDot = -Infinity;
  faces.forEach(([d], k) => { const t = d[0] * u + d[1] * v; if (t > bestDot) { bestDot = t; best = k; } });
  return snap(best);
}

// ------------------------------------------------------------------ hangers and supports (0.99.0)
/** Frame families with flanges a beam clamp grips, by the section's shape (src/frames/sections.js). */
const WIDE = new Set(['W', 'M', 'S', 'HP']), CHANNEL = new Set(['C', 'MC']), TEE = new Set(['WT', 'MT', 'ST']);

/**
 * The flanges of a frame member's section, in section coordinates (origin at its box's centre, before Insert Frame
 * places it): [{name, n (its outside face's outward normal), out (that face along n), t (thickness), tips: [{u (outward
 * along the flange at its tip), at (the tip along u)}]}]. A W / M / S / HP has a top and a bottom flange with two tips
 * each; a C / MC its flanges' toes (the web is the back); a tee its one flange; an angle its two legs (L by its legs,
 * each to its toe). The thickness is the member's own (tf, an angle's t), or read off its section where an older member
 * carries none. null for anything else.
 */
function sectionFlanges(m) {
  const fam = String(m.family || '').toUpperCase(), d = m.depth, w = m.width;
  if (!(d > 0) || !(w > 0)) return null;
  // a member made before 0.99.0: its top flange's thickness read off its loop, halfway out along the flange (where a
  // sloped flange's printed thickness is its average): a quarter of the width out for a W or tee, the middle of a
  // channel's box (its web is at one side)
  const tf = m.tf > 0 ? m.tf : loopThickness(m, [CHANNEL.has(fam) ? 0 : w / 4, d / 2 - 0.001], [0, 1]);
  // `reach`: how far from its tip the flange runs clear (to the web's face, or an angle's other leg)
  const tw = m.tw > 0 ? m.tw : 0;
  if (WIDE.has(fam) && tf > 0) {
    const reach = tw ? w / 2 - tw / 2 : null;
    return [
      { name: 'top flange', n: [0, 1], out: d / 2, t: tf, reach, tips: [{ u: [1, 0], at: w / 2 }, { u: [-1, 0], at: w / 2 }] },
      { name: 'bottom flange', n: [0, -1], out: d / 2, t: tf, reach, tips: [{ u: [1, 0], at: w / 2 }, { u: [-1, 0], at: w / 2 }] },
    ];
  }
  if (CHANNEL.has(fam) && tf > 0) {
    const reach = tw ? w - tw : null;
    return [
      { name: 'top flange', n: [0, 1], out: d / 2, t: tf, reach, tips: [{ u: [1, 0], at: w / 2 }] },
      { name: 'bottom flange', n: [0, -1], out: d / 2, t: tf, reach, tips: [{ u: [1, 0], at: w / 2 }] },
    ];
  }
  if (TEE.has(fam) && tf > 0) return [{ name: 'flange', n: [0, 1], out: d / 2, t: tf, reach: tw ? w / 2 - tw / 2 : null, tips: [{ u: [1, 0], at: w / 2 }, { u: [-1, 0], at: w / 2 }] }];
  if (fam === 'L') {
    const t = m.t > 0 ? m.t : loopThickness(m, [w / 2 - 0.02, -d / 2 + 0.001], [0, 1]);
    if (!(t > 0)) return null;
    return [
      { name: 'horizontal leg', n: [0, -1], out: d / 2, t, reach: w - t, tips: [{ u: [1, 0], at: w / 2 }] },
      { name: 'vertical leg', n: [-1, 0], out: w / 2, t, reach: d - t, tips: [{ u: [0, 1], at: d / 2 }] },
    ];
  }
  return null;
}

/**
 * The thickness of a member's section along a line (from a point inside its box, both ways along `dir`), read off its
 * loop as Insert Frame placed it: for a member made before members carried their flange thickness. 0 when not found.
 */
function loopThickness(m, p, dir) {
  const loop = m.loops?.outer;
  if (!loop?.length) return 0;
  const pl = memberPlace(m);
  const P = placePoint(p, pl), D = placeDir(dir, pl);
  const hits = [];
  for (const seg of loop) {
    if (seg.type !== 'line') continue;
    const ax = seg.b[0] - seg.a[0], ay = seg.b[1] - seg.a[1];
    const den = D[0] * ay - D[1] * ax;
    if (Math.abs(den) < 1e-12) continue;
    const dx = seg.a[0] - P[0], dy = seg.a[1] - P[1];
    const s = (dx * ay - dy * ax) / den, k = (dx * D[1] - dy * D[0]) / den;
    if (k >= -1e-9 && k <= 1 + 1e-9) hits.push(s);
  }
  hits.sort((a, b) => a - b);
  // the span of material that holds the point: the hits on either side of it
  const i = hits.findIndex((s) => s > 0);
  return i > 0 ? hits[i] - hits[i - 1] : 0;
}
const memberPlace = (m) => ({ mirror: !!m.place?.mirror, anchor: m.place?.anchor || [0, 0], offset: m.place?.offset || [0, 0], angle: ((m.place?.rotation || 0) * Math.PI) / 180 });

/**
 * A beam clamp dropped on an Insert Frame member with flanges goes on the flange edge nearest the drop, at the drop's
 * point along the member: its jaws round the flange (the flange's tip at the clamp's seat, on its lower face: the clamp
 * rests on the jaw under the flange, its set screw comes down on top), its Z up (the rod hole vertical: the rod hangs
 * down from under a bottom flange, and past the edge of a top flange when the clamp's hole is behind the tip), its X
 * along the member. What the drop hit is read for what was meant: the web, a flange's inside face, a fillet or an end
 * face all mean the nearest flange edge. A flange standing on edge (a column's, an angle's upright leg) is no place for
 * a clamp whose rod hangs down: only flanges lying flat count; `topOnly` (a top beam clamp) only top flanges. Returns
 * {o, z, x, flange: {t, name, label, top}} or null.
 */
function beamSnap(ctx, bodyId, p, topOnly = false) {
  const m = bodyId ? ctx.state.body(bodyId)?.member : null;
  if (!m || !m.a || !m.z || !p) return null;
  const fl = sectionFlanges(m);
  if (!fl) return null;
  const pl = memberPlace(m);
  const world = (d) => V.add(V.mul(m.x, d[0]), V.mul(m.y, d[1]));
  const len = V.dist(m.a, m.b);
  const along = Math.min(Math.max(V.dot(V.sub(p, m.a), m.z), 0), len);
  const up = [0, 0, 1];
  let best = null;
  for (const f of fl) {
    const nW = V.norm(world(placeDir(f.n, pl)));
    const cz = V.dot(nW, up);
    if (Math.abs(cz) < 0.5) continue; // standing on edge
    const top = cz > 0;
    if (topOnly && !top) continue;
    // the face under the flange: the inside one of a top flange, the outside one of a bottom flange
    const s = top ? f.out - f.t : f.out;
    for (const tip of f.tips) {
      const q2 = [f.n[0] * s + tip.u[0] * tip.at, f.n[1] * s + tip.u[1] * tip.at];
      const o = V.add(V.add(m.a, world(placePoint(q2, pl))), V.mul(m.z, along));
      const mid = V.add(o, V.mul(top ? nW : V.mul(nW, -1), f.t / 2));
      const dist = V.dist(mid, V.add(p, V.mul(m.z, along - V.dot(V.sub(p, m.a), m.z))));
      if (!best || dist < best.dist - 1e-9) {
        const z = top ? nW : V.mul(nW, -1);
        const y = V.mul(V.norm(world(placeDir(tip.u, pl))), -1);
        best = { dist, o, z, x: V.cross(y, z), flange: { t: f.t, reach: f.reach, name: f.name, label: m.label || m.name, top } };
      }
    }
  }
  return best;
}

/**
 * Where a threaded rod dropped on a hanger part hangs (0.99.0): from its rod hole (the part's meta.part.rod: the rod's top
 * end and the way it runs, in the model), wherever on the part it is dropped; on a continuous insert at the drop's
 * point along its slot. {o, z, hole: {r}} or null.
 */
function rodSeat(ctx, bodyId, p) {
  const rod = bodyId ? ctx.state.body(bodyId)?.meta?.part?.rod : null;
  if (!rod) return null;
  let o = rod.p;
  if (rod.ax && p) {
    const s = Math.min(Math.max(V.dot(V.sub(p, rod.p), rod.ax), -rod.half), rod.half);
    o = V.add(rod.p, V.mul(rod.ax, s));
  }
  return { o, z: rod.d, hole: { r: rod.r }, bodyId, hung: true, thread: rod.thread || null };
}

/**
 * A rod coupling dropped on a threaded rod continues it (0.99.0): centred on the rod's end nearest the drop (half of it
 * over the rod), along the rod, pointing on past that end. {o, z} or null (not a library threaded rod).
 */
function rodEnd(ctx, bodyId, p) {
  const rec = bodyId ? ctx.state.body(bodyId) : null;
  const part = rec?.meta?.part;
  if (part?.family !== 'threaded_rod' || !rec.xform?.m || !(Number(part.length) > 0)) return null;
  const a = applyPoint(rec.xform.m, [0, 0, 0]), b = applyPoint(rec.xform.m, [0, 0, Number(part.length)]);
  const nearB = p ? V.dist(p, b) < V.dist(p, a) : true;
  const end = nearB ? b : a, other = nearB ? a : b;
  return { o: end, z: V.norm(V.sub(end, other)), hole: null, bodyId, onRod: true, rodThread: part.size };
}

/**
 * A retainer strap dropped on a placed beam clamp (0.99.1) goes as the catalogs draw it: its rod hole on the clamp's
 * rod, its top against the underside of the clamp where the rod leaves it, running on into the flange and across it to
 * the far edge (its riser, tab or legs there). {o, z, x} or null (not on a clamp).
 */
function strapSeat(ctx, bodyId, size) {
  const rod = bodyId ? ctx.state.body(bodyId)?.meta?.part?.rod : null;
  if (!rod?.strap) return null;
  // the strap's origin is its rod hole on its underside: the plate the hole is in (a hooked strap's tab) goes up against
  // the clamp, so the origin goes that plate's height below it
  const up = V.mul(rod.d, -1);
  return { o: V.sub(rod.strap.o, V.mul(up, strapTop(partRow('retainer_strap', size)?.pieces || []))), z: up, x: rod.strap.x, hole: null, bodyId, seated: true };
}

/** The top of a strap's pieces over its rod hole (x = y = 0, in its own frame): the plate the hole goes through. */
function strapTop(pieces) {
  const inside = (pts) => {
    let n = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > 0) !== (yj > 0) && 0 < ((xj - xi) * (0 - yi)) / (yj - yi) + xi) n = !n;
    }
    return n;
  };
  const tops = pieces.filter((pc) => (pc.op || 'add') === 'add').map((pc) => (pc.t === 'plan' && inside(pc.pts) ? pc.z[1]
    : pc.t === 'box' && pc.lo[0] <= 0 && pc.hi[0] >= 0 && pc.lo[1] <= 0 && pc.hi[1] >= 0 ? pc.hi[2] : null)).filter((z) => z !== null);
  return tops.length ? Math.max(...tops) : 0;
}

/**
 * A swivel nut (0.99.1) goes on a threaded rod's end nearest the drop (over the rod, flush with its end, its chamfered
 * top toward the end), or on a clamp's rod hole (on the hole, its top up). {o, z} or null.
 */
function swivelSeat(ctx, bodyId, p, size) {
  const end = rodEnd(ctx, bodyId, p);
  if (end) {
    // its height: the top of its pieces (the printed height is rounded)
    const h = Math.max(0, ...(partRow('swivel_nut', size)?.pieces || []).filter((pc) => (pc.op || 'add') === 'add').map((pc) => (pc.t === 'box' ? pc.hi[2] : pc.t === 'plan' ? pc.z[1] : 0)));
    return { ...end, o: V.sub(end.o, V.mul(end.z, h)), onRod: false, seated: true };
  }
  const rod = bodyId ? ctx.state.body(bodyId)?.meta?.part?.rod : null;
  if (rod?.strap) return { o: rod.p, z: V.mul(rod.d, -1), hole: null, bodyId, seated: true };
  return null;
}

/** The coupling for a rod's thread (Fit): the same maker's as the one asked for where it makes one, else the other's. */
function fitCoupling(thread, size) {
  const brand = partRow('rod_coupling', size)?.brand;
  const fits = sizesOf('rod_coupling').map((z) => partRow('rod_coupling', z)).filter((r) => r.thread === thread && !r.thread2);
  return (fits.find((r) => r.brand === brand) || fits[0])?.size || size;
}

/** The special places a hanger part, or a rod on one, goes (0.99.0); null: placed as on any part. */
function hangerPlacement(ctx, bodyId, p, opts) {
  if (opts.family === 'beam_clamp') {
    const b = beamSnap(ctx, bodyId, p, !!opts.topOnly);
    if (b) return { o: b.o, z: b.z, x: b.x, hole: null, bodyId, flange: b.flange };
  }
  if (opts.family === 'threaded_rod') return rodSeat(ctx, bodyId, p);
  if (opts.family === 'rod_coupling') return rodEnd(ctx, bodyId, p);
  if (opts.family === 'retainer_strap') return strapSeat(ctx, bodyId, opts.size);
  if (opts.family === 'swivel_nut') return swivelSeat(ctx, bodyId, p, opts.size);
  return null;
}

/**
 * Where a rod hangs from a placed hanger part, in the model (0.99.0): a beam clamp's rod hole (its top end, down), a
 * coupling's middle (on along it), a continuous insert's slot (under its lips, out of the slot, anywhere along it).
 * null for other parts and for a strut-to-beam clamp.
 */
function rodOf(g, m, row) {
  const P = (q) => applyPoint(m, q).map((v) => Math.round(v * 1e6) / 1e6), D = (d) => V.norm(applyDir(m, d));
  // (a strut-to-beam clamp holds strut: no rod hangs from it)
  if (g.kind === 'clamp') {
    if (row?.strut_clamp) return null;
    // where a retainer strap goes (0.99.1): under the clamp at its rod, where the rod leaves it (the rod hole's lower
    // end), running on into the flange (the clamp's +Y) — x along the member, as the clamp's
    const hole = (g.holes || []).filter((h) => Math.abs(h.y - g.rod.y) < 1e-6);
    const low = hole.length ? Math.min(...hole.map((h) => Math.min(h.z0, h.z1))) : g.rod.z;
    return { p: P([0, g.rod.y, g.rod.z]), d: D([0, 0, -1]), r: g.rod.d / 2, thread: row?.rod_thread || null, strap: { o: P([0, g.rod.y, low]), x: D([1, 0, 0]) } };
  }
  if (g.kind === 'coupling') return { p: P([0, 0, 0]), d: D([0, 0, 1]), r: g.bores[g.bores.length - 1].d / 2, thread: row?.thread2 || row?.thread || null };
  if (g.kind === 'insert') return { p: P([0, 0, -g.lip]), d: D([0, 0, 1]), r: g.w / 4, ax: D([1, 0, 0]), half: g.L / 2 - 0.5 };
  return null;
}

/** The nearest point of the face to a point on its plane that lies outside the face; null when it is on the face. */
function nearestOnFace(ctx, ref, p) {
  let face = null, v = null, ext = null;
  try {
    const oc = R.getOC();
    face = ctx.ref.face(ref).face;
    v = R.makeVertex(p);
    ext = new oc.BRepExtrema_DistShapeShape(v.wrapped, face.wrapped);
    if (!ext.IsDone() || ext.Value() <= 1e-3) return null;
    const q = ext.PointOnShape2(1);
    return [q.X(), q.Y(), q.Z()];
  } catch { return null; } finally { ext?.delete?.(); v?.delete?.(); face?.delete?.(); }
}

/** A screw or rivet that does not go in the hole it was placed on (Fit to Hole off), in words; null when it fits. */
function holeMismatch(family, size, holeDia) {
  const dec3 = (v) => decText(v);
  if (family === 'blind_rivet') {
    const r = partRow('blind_rivet', size);
    if (r?.drill_dia && Math.abs(r.drill_dia - holeDia) > 1 / 64 + 1e-6) return `a ${size} rivet needs a ${r.drill} (${dec3(r.drill_dia)}) hole; this hole is ${dec3(holeDia)}`;
    return null;
  }
  const d = threadOf(size)?.d;
  if (d && d > holeDia + 1e-4) return `a ${size} screw is bigger than the ${dec3(holeDia)} hole it is placed on`;
  return null;
}

/** A hole wall: the part goes in from the hole end nearest the pick (or the end the axis points to). */
function holeWall(r, p) {
  const s = r.sig;
  const ax = V.norm(s.ax);
  const ends = [];
  for (const e of r.face.edges) {
    try {
      const es = edgeSignature(e);
      if (es.t === 'CIRCLE' && es.cc && !ends.some((q) => V.dist(q, es.cc) < 1e-6)) ends.push(es.cc);
    } catch { /* seam lines */ }
    e.delete?.();
  }
  let o, z;
  if (ends.length >= 2) {
    const along = (q) => V.dot(V.sub(q, s.ap), ax);
    ends.sort((a, b) => along(a) - along(b));
    const lo = ends[0], hi = ends[ends.length - 1];
    const pick = p && V.dist(p, lo) < V.dist(p, hi) ? lo : hi;
    o = pick;
    z = V.norm(V.sub(pick, pick === lo ? hi : lo));
  } else {
    o = ends[0] || s.ap;
    z = ax;
  }
  return { o, z, hole: { r: s.r }, bodyId: r.bodyId };
}

const boxes = new WeakMap(); // shape -> bounding box (shapes do not change)

/**
 * Base shapes by geometry, kept between rebuilds (a part's solid depends only on its geometry record): a rebuild after a
 * parameter change reuses them, and so does the display (meshes are cached per base shape). Oldest dropped past 300.
 */
const BASES = new Map();
function baseOf(geom) {
  const key = JSON.stringify(geom);
  let b = BASES.get(key);
  if (b) { BASES.delete(key); BASES.set(key, b); return b; }
  const shape = partShape(geom);
  keepShapes.add(shape);
  b = { shape, vol: volumeOf(shape) };
  BASES.set(key, b);
  if (BASES.size > 300) BASES.delete(BASES.keys().next().value);
  return b;
}

/**
 * Thickness of material under a placement, along -z from the seat: stacked plates that touch count together.
 * On a hole the probe runs just outside the hole wall all round (twelve sides) and, for a nut, across the nut side's
 * footprint (`foot`, its radius). Returns {grip, far, seat, d0, slope, u, clash}: grip = where the hole ends (its
 * deepest side), far = the body the stack ends in (the nut side sits on it), seat = how deep the far face is at its
 * deepest under the footprint (a nut seated there clips nothing), d0 / slope / u = the far face as a plane (its depth on
 * the axis, its slope and the way it gets deeper: a tapered flange's 1:6), clash = something else (a web, its fillet)
 * comes up inside the footprint.
 * (0.118.0) Before, the thickest of four probes won: a bolt through a beam's flange near the web measured the flange,
 * the fillet, the web and the other flange, and put its nut under the whole beam.
 */
function gripAt(ctx, pl, skip, foot = 0, boltR = null) {
  const down = V.mul(V.norm(pl.z), -1);
  // (0.119.0, a report on 0.118.1) a nut or washer modeled by hand on this hole - small, centred on the bolt's
  // axis, the axis through its bore - is no steel the bolt clamps: counted as steel, it put the library nut one nut
  // thickness off the plate, past the bolt's end. Its id is said back (`hand`) so the stack can say it is there.
  const axisR = pl.hole?.r ?? boltR;
  const loose = new Map();
  const hand = new Set();
  const isLoose = (rec, bb) => {
    if (!axisR) return false;
    if (loose.has(rec.id)) return loose.get(rec.id);
    const d = 2 * axisR;
    let across = 0, a0 = Infinity, a1 = -Infinity;
    for (const cx of [bb.min[0], bb.max[0]]) for (const cy of [bb.min[1], bb.max[1]]) for (const cz of [bb.min[2], bb.max[2]]) {
      const v = V.sub([cx, cy, cz], pl.o), t = V.dot(v, pl.z);
      across = Math.max(across, V.len(V.sub(v, V.mul(pl.z, t))));
      a0 = Math.min(a0, t); a1 = Math.max(a1, t);
    }
    const mid = V.sub(V.mul(V.add(bb.min, bb.max), 0.5), pl.o);
    const off = V.len(V.sub(mid, V.mul(pl.z, V.dot(mid, pl.z))));
    let yes = across <= 2.1 * d && a1 - a0 <= 1.25 * d && off <= 0.25 * d;
    if (yes) { try { yes = !lineSpans(rec.shape, V.add(pl.o, V.mul(pl.z, 0.05)), down, 60.05).length; } catch { yes = false; } }
    loose.set(rec.id, yes);
    return yes;
  };
  const probe = (o) => {
    const a = V.add(o, V.mul(pl.z, 0.05)), b = V.sub(o, V.mul(pl.z, 60));
    const lb = { min: a.map((v, i) => Math.min(v, b[i]) - 1e-3), max: a.map((v, i) => Math.max(v, b[i]) + 1e-3) };
    const spans = [];
    for (const rec of ctx.state.bodies.values()) {
      if (skip.has(rec.id) || rec.meta?.part) continue;
      let bb = boxes.get(rec.shape);
      if (!bb) { try { bb = bboxOf(rec.shape); } catch { continue; } boxes.set(rec.shape, bb); }
      if ([0, 1, 2].some((i) => bb.max[i] < lb.min[i] || bb.min[i] > lb.max[i])) continue;
      if (isLoose(rec, bb)) { hand.add(rec.id); continue; }
      // material along the line below the seat (distance from the seat = s - 0.05)
      let sp;
      try { sp = lineSpans(rec.shape, a, down, 60.05); } catch { continue; }
      for (const [s0, s1] of sp) spans.push([s0 - 0.05, s1 - 0.05, rec.id]);
    }
    spans.sort((x, y) => x[0] - y[0]);
    let end = 0, far = null;
    for (const [s0, s1, id] of spans) {
      if (s1 <= end + 1e-6) continue;
      if (s0 > end + 0.004) break; // a gap: the stack ends here
      end = s1;
      far = id;
    }
    return { grip: end, far };
  };
  // (a bolt with a nut put on a face with no hole drawn: probed round the bolt itself, as through a hole its size)
  const holeR = pl.hole?.r ?? boltR;
  if (!holeR) { const r = probe(pl.o); return { ...r, seat: r.grip, d0: r.grip, slope: 0, u: null, clash: false, hand: [...hand] }; }
  const f = frameFromNormal(pl.o, pl.z);
  const ring = (rho) => Array.from({ length: 12 }, (_, i) => {
    const a = (i * Math.PI) / 6, x = rho * Math.cos(a), y = rho * Math.sin(a);
    return { ...probe(V.add(pl.o, V.add(V.mul(f.x, x), V.mul(f.y, y)))), x, y, rho };
  });
  const r0 = holeR + 0.02;
  const inner = ring(r0);
  const pos = inner.filter((p) => p.grip > 1e-4).sort((a, b) => a.grip - b.grip);
  if (!pos.length) return { grip: 0, far: null, seat: 0, d0: 0, slope: 0, u: null, clash: false, hand: [...hand] };
  const med = pos[Math.floor((pos.length - 1) / 2)];
  // material that goes deeper than a 1:4 slope from the hole's own is something else (a web or its fillet, a gusset)
  const ok = (p) => p.grip > 1e-4 && p.grip <= med.grip + 0.25 * p.rho + 0.03;
  const near = inner.filter(ok);
  const samples = [...near];
  let clash = false;
  if (foot > r0 + 0.01) {
    for (const rho of [(r0 + foot) / 2, foot]) {
      for (const p of ring(rho)) { if (ok(p)) samples.push(p); else if (p.grip > 1e-4) clash = true; }
    }
  }
  if (inner.some((p) => p.grip > 1e-4 && !ok(p))) clash = true;
  const grip = Math.max(...near.map((p) => p.grip));
  const seat = Math.max(...samples.map((p) => p.grip));
  // the far face as a plane: depth = d0 + gx x + gy y (least squares)
  let d0 = seat, slope = 0, u = null;
  const fit = planeFit(samples);
  if (fit && Math.hypot(fit[1], fit[2]) >= 0.03) {
    d0 = fit[0];
    slope = Math.hypot(fit[1], fit[2]);
    u = V.norm(V.add(V.mul(f.x, fit[1]), V.mul(f.y, fit[2])));
  }
  return { grip, far: med.far, seat, d0, slope, u, clash, hand: [...hand] };
}

/** Least-squares plane z = a + b x + c y through points [{x, y, grip}]: [a, b, c], or null (too few, or in a line). */
function planeFit(pts) {
  if (pts.length < 3) return null;
  let n = 0, sx = 0, sy = 0, sz = 0, sxx = 0, sxy = 0, syy = 0, sxz = 0, syz = 0;
  for (const p of pts) { n++; sx += p.x; sy += p.y; sz += p.grip; sxx += p.x * p.x; sxy += p.x * p.y; syy += p.y * p.y; sxz += p.x * p.grip; syz += p.y * p.grip; }
  const M = [[n, sx, sy], [sx, sxx, sxy], [sy, sxy, syy]], B = [sz, sxz, syz];
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(M);
  if (Math.abs(D) < 1e-12) return null;
  return [0, 1, 2].map((k) => det(M.map((row, i) => row.map((v, j) => (j === k ? B[i] : v)))) / D);
}

// ------------------------------------------------------------------ choosing size and length
/** The largest screw size that passes a hole of radius r (a tapped-size hole takes its own size). */
function fitSize(family, r, fallback) {
  const dia = 2 * r;
  let best = null;
  for (const size of sizesOf(family)) {
    const t = threadOf(size);
    const d = t?.d ?? null;
    if (!d) continue;
    if (t.series === 'UNF') continue;
    if (d <= dia - 0.004 && (!best || d > best.d)) best = { size, d };
  }
  return best ? best.size : fallback;
}

/**
 * The blind rivet for a drilled hole: the size whose drill matches the hole (within 1/64"); a hole between drill sizes
 * takes the largest rivet whose drill it clears, flagged.
 */
function fitRivet(r, fallback) {
  const dia = 2 * r;
  const rows = sizesOf('blind_rivet').map((size) => ({ size, drill: partRow('blind_rivet', size) })).filter((x) => x.drill?.drill_dia);
  if (!rows.length) return { size: fallback, note: null };
  const near = rows.reduce((a, b) => (Math.abs(b.drill.drill_dia - dia) < Math.abs(a.drill.drill_dia - dia) ? b : a));
  if (Math.abs(near.drill.drill_dia - dia) <= 1 / 64 + 1e-6) return { size: near.size, note: null };
  const under = rows.filter((x) => x.drill.drill_dia <= dia + 1e-6).pop();
  const pick = under || rows[0];
  const hole = decText(dia);
  return { size: pick.size, note: under ? `a ${hole} hole is oversize for a ${pick.size} rivet (drill ${pick.drill.drill} ${decText(pick.drill.drill_dia, 4)})` : `a ${hole} hole is too small for a ${pick.size} rivet (drill ${pick.drill.drill})` };
}

/** The shortest stock length that reaches `need` (the longest one, flagged, when none does). */
function fitLength(family, size, need) {
  const lens = lengthsOf(family, size).filter((L) => typeof L === 'number').sort((a, b) => a - b);
  const ok = lens.find((L) => L >= need - 1e-6);
  return ok !== undefined ? { L: ok, short: false } : { L: lens[lens.length - 1], short: true };
}

/** Rivet grip code for a material thickness. */
function fitGrip(size, grip) {
  const geom = partGeom({ family: 'blind_rivet', size, length: 'auto' });
  const opts = geom.auto || [geom];
  const hit = opts.find((g) => grip >= g.grip[0] - 1e-3 && grip <= g.grip[1] + 1e-3);
  if (hit) return { code: hit.code, short: false };
  const longer = opts.find((g) => g.grip[0] >= grip);
  return { code: (longer || opts[opts.length - 1]).code, short: !longer || grip > (longer || opts[opts.length - 1]).grip[1] };
}

// ------------------------------------------------------------------ the feature
/**
 * f = {id, spec: {family, size, length, material, variant}, fit, stack: {headWasher, nut, nutWasher, lock}, at: [refs],
 *      flip, angle (deg), offset (in)}
 */
export async function part(ctx) {
  const f = ctx.f;
  const spec0 = normalizeSpec(f.spec || {});
  const family = spec0.family;
  const places = (f.at && f.at.length ? f.at : [{ kind: 'origin' }]);
  const stack = STACKABLE.has(family) ? (f.stack || {}) : {};
  const skip = new Set();
  const notes = [];
  places.forEach((at, k) => {
    let pl = placementOf(ctx, at, { slotOnly: family === 'channel_nut', family, size: spec0.size, topOnly: !!partRow(family, spec0.size)?.top_only });
    if (f.flip) pl = { ...pl, z: V.mul(pl.z, -1) };
    const spec = { ...spec0 };
    // fit: the size that passes the hole, the length / grip that reaches through the material
    if (f.fit && SCREWS.has(family) && pl.hole && family !== 'blind_rivet' && family !== 'self_drilling_screw' && family !== 'sheet_metal_screw') {
      spec.size = fitSize(family, pl.hole.r, spec.size);
    }
    if (f.fit && family === 'blind_rivet' && pl.hole) {
      const fr = fitRivet(pl.hole.r, spec.size);
      spec.size = fr.size;
      if (fr.note) notes.push(fr.note);
    }
    if (!f.fit && SCREWS.has(family) && pl.hole) { const m = holeMismatch(family, spec.size, 2 * pl.hole.r); if (m) notes.push(m); }
    // fit (0.99.0): a rod hung from a hanger takes its rod size; a coupling put on a rod takes the rod's thread
    if (f.fit && family === 'threaded_rod' && pl.thread && sizesOf('threaded_rod').includes(pl.thread)) spec.size = pl.thread;
    if (f.fit && family === 'rod_coupling' && pl.rodThread) spec.size = fitCoupling(pl.rodThread, spec.size);
    if (pl.off) notes.push('a placement point was off its face: the part sits at the nearest point of the face');
    // a strap or swivel nut put where it does not go (0.99.1): it goes in there, and it is said
    if (family === 'retainer_strap' && !pl.seated) notes.push(`a ${spec.size} goes on a beam clamp's rod: drop it on a placed clamp`);
    if (family === 'swivel_nut' && !pl.seated) notes.push(`a ${spec.size} goes on a threaded rod's end or a beam clamp's rod hole: drop it on one`);
    const parts = [];
    const thread = threadOf(spec.size);
    // (0.118.0: '1-1/8-7' is a 1-1/8 washer's size, not a 1 in one)
    const sizeKey = threadBase(spec.size);
    // a structural bolt's stack: F436 hardened washers and a heavy hex nut ('f436', 'heavy'); a cap screw's: flat washers,
    // a lock washer and a hex or jam nut
    const washerFamily = (kind) => (kind === 'bevel' ? 'beveled_washer' : kind === 'f436' ? 'hardened_washer' : kind === 'uss' ? 'flat_washer_uss' : 'flat_washer_sae');
    const washerSpec = (kind) => ({ family: washerFamily(kind), size: sizeKey, material: matFor(spec.material, 'washer') });
    const headW = stack.headWasher && stack.headWasher !== 'none' ? safeSpec(washerSpec(stack.headWasher)) : null;
    const nutW = stack.nut && stack.nut !== 'none' && stack.nutWasher && stack.nutWasher !== 'none' ? safeSpec(washerSpec(stack.nutWasher)) : null;
    const lockW = stack.nut && stack.nut !== 'none' && stack.lock && family !== 'structural_bolt' ? safeSpec({ family: 'lock_washer', size: sizeKey, material: matFor(spec.material, 'washer') }) : null;
    const nut = stack.nut && stack.nut !== 'none' ? safeSpec(stack.nut === 'heavy'
      ? { family: 'heavy_hex_nut', size: spec.size, material: matFor(spec.material, 'nut') }
      : { family: 'hex_nut', size: spec.size, variant: stack.nut === 'jam' ? 'jam' : 'regular', material: matFor(spec.material, 'nut') }) : null;
    const tOf = (s) => (s ? partGeom(s) : null);
    const gHW = tOf(headW), gNW = tOf(nutW), gLW = tOf(lockW), gN = tOf(nut);
    const thick = (g) => (g ? (g.kind === 'hexnut' ? g.H : g.T) : 0);
    let grip = 0, far = null, under = null;
    const needsGrip = (f.fit && SCREWS.has(family)) || !!nut || family === 'self_drilling_screw';
    // the nut side's footprint: the nut's corners, its washer's rim (a square beveled washer's sides: its corners reach
    // past a channel's web, where the washer turned square to the flange does not)
    const foot = nut ? Math.max(gN.G / 2, gNW ? (gNW.kind === 'bevelwasher' ? gNW.A / 2 : gNW.OD / 2) : 0, gLW ? gLW.OD / 2 : 0) : 0;
    if (needsGrip) { under = gripAt(ctx, pl, skip, foot, nut && thread?.d ? thread.d / 2 : null); ({ grip, far } = under); }
    // (0.118.0) where the nut side starts: the far face at its deepest under the footprint (nothing clips into the
    // flange); a beveled washer's sloped face lies on the far face itself, at its depth on the axis
    const bevel = gNW?.kind === 'bevelwasher';
    let farStart = grip;
    if (nut && under) {
      farStart = bevel && under.slope ? under.d0 : bevel ? under.seat + (gNW.slope * gNW.A) / 2 : under.seat;
      const ratio = under.slope ? Math.round(1 / under.slope) : 0;
      if (!bevel && under.slope >= 0.05) notes.push(`the flange under the ${spec.size} nut slopes about 1:${ratio}: the nut sits clear of it at its deepest; a beveled washer (Under Nut: Beveled Washer (F436)) seats it square`);
      if (bevel && !under.slope) notes.push('the face under the beveled washer is flat: a beveled washer is for a tapered (1:6) flange; use a Hardened Washer (F436) there');
      if (under.hand?.length) notes.push(`a nut or washer modeled by hand is on this ${spec.size} hole: the stack seats against the steel where it sits; delete the hand-modeled one`);
      if (under.clash) notes.push(`something under the material comes inside the ${spec.size} nut's room (a web or its fillet): the nut would run into it; move the hole farther from it`);
    }
    if (family === 'self_drilling_screw') {
      const cap = partRow(family, spec.size)?.drill_capacity;
      if (cap && grip > cap + 1e-4) notes.push(`a ${spec.size} self-drilling screw drills up to ${decText(cap)} of steel; the material here is ${decText(grip)}`);
    }
    if (f.fit && SCREWS.has(family)) {
      if (family === 'blind_rivet') {
        const g = fitGrip(spec.size, grip);
        spec.length = g.code;
        if (g.short) notes.push(`no ${spec.size} rivet grips ${grip.toFixed(3)}"; used ${g.code}`);
      } else {
        const t = thread?.tpi ? 1 / thread.tpi : 0.05;
        const d = thread?.d || 0.25;
        // (0.118.0) a head lifted off its face by Offset needs that much more length to reach the same nut
        const lift = Math.max(0, Number(f.offset) || 0);
        const need = lift + thick(gHW) + (nut ? farStart + thick(gNW) + thick(gLW) + thick(gN) + 2 * t : grip + (family === 'hex_cap_screw' || family === 'structural_bolt' || family === 'socket_head_cap_screw' ? 1.5 * d : 0.25));
        const fl = fitLength(family, spec.size, need);
        spec.length = fl.L;
        if (fl.short) notes.push(`the longest stock ${spec.size} (${fl.L}") is shorter than the ${need.toFixed(3)}" this joint needs`);
      }
    }
    const main = normalizeSpec(spec);
    let gMain = partGeom(main);
    // a beam clamp on a flange: its set screw comes down onto the flange; a flange it does not take is said in words
    if (gMain.kind === 'clamp' && pl.flange) {
      const row = partRow(family, main.size);
      gMain = { ...gMain, grip: Math.round(Math.min(pl.flange.t, gMain.max) * 1e4) / 1e4 };
      // a clamp whose jaw sits on top of the flange (its set screw comes up from below) is seated on the flange's top face
      if (gMain.seat === 'over') pl = { ...pl, o: V.add(pl.o, V.mul(pl.z, pl.flange.t)) };
      const lo = row?.flange_min || 0;
      if (pl.flange.t > row.flange_max + 1e-6 || pl.flange.t < lo - 1e-6) {
        notes.push(`a ${main.size} takes flanges ${lo ? `${inchText(lo)} to ${inchText(row.flange_max)}` : `up to ${inchText(row.flange_max)}`}; this ${pl.flange.label}'s ${pl.flange.name} is ${decText(pl.flange.t)} thick`);
      }
      // its jaws reach further in than the flange runs clear (a narrow channel's or angle's): they would meet the web
      if (pl.flange.reach && gMain.reach > pl.flange.reach + 1e-3) {
        notes.push(`a ${main.size}'s jaws reach ${inchText(gMain.reach)} in from the flange's edge; this ${pl.flange.label}'s ${pl.flange.name} runs ${decText(pl.flange.reach)} clear of the ${/leg/.test(pl.flange.name) ? 'other leg' : 'web'}`);
      }
    }
    // stack along z (out of the near face): head washer, screw; far side: washer, lock washer, nut
    if (gHW) parts.push({ spec: headW, geom: gHW, z0: 0, dir: 1, role: 'washer', suffix: 'w' });
    parts.push({ spec: main, geom: gMain, z0: thick(gHW), dir: 1, role: 'part', suffix: '' });
    if (nut) {
      let z = -farStart;
      // (a beveled washer turned so its thick side lies where the flange is thin)
      if (gNW) { parts.push({ spec: nutW, geom: gNW, z0: z, dir: -1, role: 'washer', suffix: 'nw', xWant: bevel ? under?.u || null : null }); z -= thick(gNW); }
      if (gLW) { parts.push({ spec: lockW, geom: gLW, z0: z, dir: -1, role: 'lock', suffix: 'lw' }); z -= thick(gLW); }
      parts.push({ spec: nut, geom: gN, z0: z, dir: -1, role: 'nut', suffix: 'n' });
    }
    for (const p of parts) {
      // built once per geometry; a copy is the base moved, so it has the base's volume
      const b = baseOf(p.geom);
      const base = b.shape;
      const zdir = p.dir > 0 ? pl.z : V.mul(pl.z, -1);
      // Offset moves the part and what sits under its head along the hole; a stack's far side (the washer, lock washer and
      // nut under the material) stays on the far face (0.118.0: the nut had moved up into the plate with the head)
      const origin = V.add(pl.o, V.mul(pl.z, p.z0 + (p.dir > 0 ? Number(f.offset) || 0 : 0)));
      const { shape, m } = p.xWant ? place(base, origin, zdir, 0, p.xWant) : place(base, origin, zdir, Number(f.angle) || 0, pl.x);
      const id = `${f.id}~${k}${p.suffix}`;
      const vol = b.vol;
      const info = {
        family: p.spec.family, size: p.spec.size, length: p.spec.length ?? null, material: p.spec.material, variant: p.spec.variant ?? null,
        name: partName(p.spec), desc: partDesc(p.spec), role: p.role, group: k, volume: vol, standard: partFamily(p.spec.family).standard,
      };
      // (the clamped thickness: down to where the nut side starts)
      if (p.role === 'part' && needsGrip) info.grip = nut ? farStart : grip;
      if (p.role === 'part' && pl.hole) info.hole = 2 * pl.hole.r;
      // a hanger part: where a rod dropped on it hangs (its rod hole: the rod's top end and the way it runs, in the model)
      if (p.role === 'part') { const rod = rodOf(p.geom, m, partRow(p.spec.family, p.spec.size)); if (rod) info.rod = rod; }
      if (p.role === 'part' && pl.flange) info.flange = { t: pl.flange.t, name: pl.flange.name };
      // the body it sits on (head side: the one it was placed on; nut side: the one the stack ends in): it travels with
      // that body in an exploded view
      const host = p.dir > 0 ? pl.bodyId : (far || pl.bodyId);
      if (host) info.host = host;
      const rec = { shape, kind: 'part', color: FINISH[p.spec.material] ?? FINISH.steel_zinc, meta: { part: info }, nameHint: info.name, xform: { base, m, shape } };
      // the hardware goes in the component of the part it is placed on (0.9); on a sketch point it
      // goes in the feature's component
      const hostRec = pl.bodyId ? ctx.state.body(pl.bodyId) : null;
      if (hostRec) rec.comp = hostRec.comp ?? null;
      // Anchor (on for new Insert Parts): the whole stack rides on the part it was put into
      if (f.anchor && pl.bodyId && ctx.state.body(pl.bodyId)) rec.anchor = pl.bodyId;
      ctx.state.setBody(id, rec);
      ctx.result.created.push(id);
      skip.add(id);
    }
  });
  if (notes.length) ctx.warnings.push(...[...new Set(notes)]);
}

/** A spec that exists in the tables (washers / nuts are skipped for sizes they do not come in). */
function safeSpec(spec) {
  try {
    const n = normalizeSpec(spec);
    return n.size === spec.size ? n : null;
  } catch { return null; }
}

/** The washer / nut material that goes with a screw material. */
function matFor(m, role) {
  if (m === 'ss18_8' || m === 'ss410') return 'ss18_8';
  // (0.118.0) plain steel with plain steel; a zinc-plated screw's washers zinc plated, its nut Grade 5 (as before)
  if (m === 'steel_plain') return 'steel_plain';
  // structural bolting: A563 DH nuts and F436 washers, galvanized with a galvanized bolt (an A490's are plain)
  if (m === 'f3125_a325' || m === 'f3125_a490' || m === 'f3125_a325_hdg') {
    const hdg = m === 'f3125_a325_hdg';
    return role === 'nut' ? (hdg ? 'a563_dh_hdg' : 'a563_dh') : (hdg ? 'f436_hdg' : 'f436');
  }
  if (role === 'nut') return m === 'steel_gr8' ? 'steel_gr8' : 'steel_gr5';
  return 'steel_zinc';
}

/**
 * Copy of a part's base shape placed with its Z along `z`, its X along the frame X turned `angle` degrees, and its
 * seat at `o`; returns the shape and the matching matrix (so the display reuses the base mesh).
 */
function place(base, o, z, angle, xWant = null) {
  let s = base.clone();
  let m = IDENTITY;
  const Z = [0, 0, 1];
  const zz = V.norm(z);
  const c = V.dot(Z, zz);
  if (c < 1 - 1e-12) {
    let ax, deg;
    if (c < -1 + 1e-12) { ax = [1, 0, 0]; deg = 180; } else { ax = V.norm(V.cross(Z, zz)); deg = (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI; }
    s = s.rotate(deg, [0, 0, 0], ax);
    m = mulMat(rotation([0, 0, 0], ax, deg), m);
  }
  // turn about the new Z so the part's X lies along the face frame's X (hex flats and motor faces square to the model),
  // or along the direction the placement asks for (a strut channel's length)
  const xw = xWant ? V.sub(xWant, V.mul(zz, V.dot(xWant, zz))) : null;
  const want = xw && V.len(xw) > 1e-9 ? V.norm(xw) : frameFromNormal([0, 0, 0], zz).x;
  const xNow = [m[0], m[1], m[2]];
  const sin = V.dot(V.cross(xNow, want), zz), cos = V.dot(xNow, want);
  const turn = (Math.atan2(sin, cos) * 180) / Math.PI;
  // then the user's turn about the part axis
  const spin = turn + angle;
  if (Math.abs(spin) > 1e-9) { s = s.rotate(spin, [0, 0, 0], zz); m = mulMat(rotation([0, 0, 0], zz, spin), m); }
  if (V.len(o) > 0) { s = s.translate(o[0], o[1], o[2]); m = mulMat(translation(o), m); }
  return { shape: s, m };
}

export const PART_FEATURES = { part };
export { placementOf, place, placementOf as __placementForTests, gripAt as __gripForTests, partExtent };
