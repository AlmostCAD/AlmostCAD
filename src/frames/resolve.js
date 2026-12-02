// Resolvers for steel frame features: document form -> kernel payload.
import { registerResolvers, paramVal, ResolveError, sketchPoint3, resolvePlane } from '../doc/resolve.js';
import { sectionPayload } from './library.js';
import { dirVec } from '../doc/freedirs.js';

const opt = (doc, name, what, def = 0) => (name === undefined || name === null || name === '' ? def : paramVal(doc, name, what));

/** Member path: sketch lines -> segments with the sketch normal as "up"; edges pass through as refs. */
function segmentsOf(ctx, path) {
  const out = [];
  for (const it of path || []) {
    // (0.107.0) a free member: from Start X / Y / Z, Direction, Length long; level ones lie with up = +Z, a standing one with +Y
    if (it.kind === 'free') {
      const dir = dirVec(it.dir || '+X');
      if (!dir) throw new ResolveError(`A free member runs +X, -X, +Y, -Y, +Z or -Z (not "${it.dir}")`);
      const a = [paramVal(ctx.doc, it.xParam, 'Start X'), paramVal(ctx.doc, it.yParam, 'Start Y'), paramVal(ctx.doc, it.zParam, 'Start Z')];
      const len = paramVal(ctx.doc, it.lenParam, 'Length');
      if (!(len > 0)) throw new ResolveError('A free member needs a length above zero');
      out.push({ a, b: [a[0] + dir[0] * len, a[1] + dir[1] * len, a[2] + dir[2] * len], up: Math.abs(dir[2]) > 0.5 ? [0, 1, 0] : [0, 0, 1] });
      continue;
    }
    if (it.kind === 'edge') { out.push({ edge: { kind: 'edge', body: it.body, sig: it.sig, index: it.index } }); continue; }
    const f = ctx.doc.feature(it.sketch);
    const e = f?.sk.ents[it.id];
    if (!e) throw new ResolveError('A frame path line was deleted');
    if (e.t !== 'line') throw new ResolveError('Frame members follow straight sketch lines');
    const sd = ctx.sketches.get(it.sketch);
    out.push({ a: sketchPoint3(ctx, it.sketch, e.p1), b: sketchPoint3(ctx, it.sketch, e.p2), up: sd?.frame?.n || [0, 0, 1] });
  }
  if (!out.length) throw new ResolveError('Select sketch lines or straight edges');
  orientChains(out);
  return out;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const crossDot = (a, b, n) => (a[1] * b[2] - a[2] * b[1]) * n[0] + (a[2] * b[0] - a[0] * b[2]) * n[1] + (a[0] * b[1] - a[1] * b[0]) * n[2];

/**
 * Orient connected sketch lines head to tail (in place) so every member of a run has its section on the same side,
 * and closed loops counter-clockwise about their sketch normal (section +x = inside the loop). Branch points
 * (three or more lines) end a run. Member order is unchanged.
 */
export function orientChains(segs) {
  const lines = segs.filter((s) => s.a && s.b);
  if (lines.length < 2) return segs;
  let span = 0;
  for (const s of lines) span = Math.max(span, dist(s.a, s.b));
  const tol = Math.max(span * 1e-7, 1e-6);
  const at = (p) => lines.filter((s) => dist(s.a, p) < tol || dist(s.b, p) < tol);
  const flip = (s) => { const t = s.a; s.a = s.b; s.b = t; };
  const seen = new Set();
  for (const first of lines) {
    if (seen.has(first)) continue;
    seen.add(first);
    const chain = [first];
    // forward from the end of the chain
    for (;;) {
      const tail = chain[chain.length - 1];
      const nb = at(tail.b).filter((s) => s !== tail);
      if (nb.length !== 1 || seen.has(nb[0])) break;
      const nx = nb[0];
      if (dist(nx.a, tail.b) >= tol) flip(nx);
      seen.add(nx); chain.push(nx);
    }
    // backward from the start
    for (;;) {
      const head = chain[0];
      const nb = at(head.a).filter((s) => s !== head);
      if (nb.length !== 1 || seen.has(nb[0])) break;
      const pv = nb[0];
      if (dist(pv.b, head.a) >= tol) flip(pv);
      seen.add(pv); chain.unshift(pv);
    }
    const closed = chain.length > 2 && dist(chain[0].a, chain[chain.length - 1].b) < tol;
    if (!closed) continue;
    const up = chain[0].up || [0, 0, 1];
    const o = chain[0].a;
    let area = 0;
    for (const s of chain) area += crossDot(sub(s.a, o), sub(s.b, o), up);
    if (area < 0) for (const s of chain) flip(s);
  }
  return segs;
}

export const FRAME_RESOLVERS = {
  frame: (ctx, f) => {
    const d = ctx.doc;
    const sec = sectionPayload(f.section);
    if (!sec) throw new ResolveError(`Unknown section ${f.section?.name || ''}`);
    const anchor = sec.anchors[f.anchor || 'center'] || [0, 0];
    return {
      id: f.id, type: 'frame', segments: segmentsOf(ctx, f.path),
      section: { outer: sec.outer, holes: sec.holes, label: sec.label, name: sec.name, family: sec.family, wpf: sec.wpf, depth: sec.depth, width: sec.width, ...(sec.pattern ? { pattern: sec.pattern } : {}), ...(sec.tf ? { tf: sec.tf, tw: sec.tw } : {}), ...(sec.t ? { t: sec.t } : {}) },
      place: { anchor, offset: [opt(d, f.offXParam, 'Offset X'), opt(d, f.offYParam, 'Offset Y')], rotation: opt(d, f.rotParam, 'Rotation'), mirror: !!f.mirror },
      ext0: opt(d, f.ext0Param, 'Extend start'), ext1: opt(d, f.ext1Param, 'Extend end'),
      corners: f.corners || 'none', cornerGap: opt(d, f.cornerGapParam, 'Corner gap'),
    };
  },
  frameMiter: (ctx, f) => ({ id: f.id, type: 'frameMiter', members: f.members || [], gap: opt(ctx.doc, f.gapParam, 'Gap') }),
  frameTrimTo: (ctx, f) => ({ id: f.id, type: 'frameTrimTo', members: f.members || [], target: f.target, gap: opt(ctx.doc, f.gapParam, 'Gap') }),
  frameTrimFace: (ctx, f) => ({
    id: f.id, type: 'frameTrimFace', members: f.members || [],
    face: f.face || null, plane: f.plane ? resolvePlane(ctx, f.plane) : null, offset: opt(ctx.doc, f.offsetParam, 'Offset'),
  }),
  frameNotch: (ctx, f) => ({ id: f.id, type: 'frameNotch', members: f.members || [], tool: f.tool, shape: f.shape || 'box', clearance: opt(ctx.doc, f.clearanceParam, 'Clearance') }),
  frameLength: (ctx, f) => ({ id: f.id, type: 'frameLength', members: f.members || [], end: f.end || 'pick', distance: paramVal(ctx.doc, f.distanceParam, 'Distance') }),
  framePlate: (ctx, f) => {
    const d = ctx.doc;
    return {
      id: f.id, type: 'framePlate', member: f.member, end: f.end === 'start' ? 0 : f.end === 'end' ? 1 : undefined, pick: f.pick || null,
      t: paramVal(d, f.tParam, 'Thickness'), w: paramVal(d, f.wParam, 'Width'), l: paramVal(d, f.lParam, 'Length'),
      gap: opt(d, f.gapParam, 'Gap'), rotation: opt(d, f.rotParam, 'Rotation'), inset: opt(d, f.insetParam, 'Inset'),
      holes: f.holeCount ? { count: f.holeCount, dia: paramVal(d, f.holeDiaParam, 'Hole diameter'), edge: paramVal(d, f.holeEdgeParam, 'Edge distance') } : null,
    };
  },
  frameGusset: (ctx, f) => {
    const d = ctx.doc;
    return {
      id: f.id, type: 'frameGusset', members: f.members || [],
      d1: paramVal(d, f.d1Param, 'Leg 1'), d2: paramVal(d, f.d2Param || f.d1Param, 'Leg 2'), t: paramVal(d, f.tParam, 'Thickness'),
      clip: opt(d, f.clipParam, 'Corner clip'), offset: opt(d, f.offsetParam, 'Offset'),
    };
  },
};

export function registerFrameResolvers() { registerResolvers(FRAME_RESOLVERS); }
