// (c120m) The MESH tools' document features made into what the geometry engine builds (kernel/features/meshtools.js),
// and Convert Mesh's Prismatic method. Distances and angles are parameters (expressions) like every other feature's;
// angles go to the engine in degrees. Registered on import.
import './formatResolvers.js';
import { registerResolvers, resolverOf, paramVal, resolvePlane, ResolveError } from './resolve.js';

const num = (ctx, f, field, what, fallback) => (f[field] !== undefined && f[field] !== null && f[field] !== '' ? paramVal(ctx.doc, f[field], what) : fallback);
const ids = (f) => (f.bodies || []).slice();
const pts = (list) => (Array.isArray(list) ? list.filter((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)).map((p) => p.slice()) : []);

export const MESH_TOOL_RESOLVERS = {
  meshrepair: (ctx, f) => ({
    id: f.id, type: 'meshrepair', bodies: ids(f), stitch: f.stitch !== false, stitchTol: Math.max(0, num(ctx, f, 'stitchTolParam', 'Stitch Tolerance', 0)),
    holes: f.holes !== false, maxHole: Math.max(0, Math.round(num(ctx, f, 'maxHoleParam', 'Largest Hole', 0))), normals: f.normals !== false,
    intersections: f.intersections !== false, pieces: f.pieces !== false, piecePct: Math.max(0, num(ctx, f, 'piecePctParam', 'Small Piece Size', 1)),
  }),
  meshremesh: (ctx, f) => {
    const edge = num(ctx, f, 'edgeParam', 'Edge Length', 0.1);
    if (!(edge > 0)) throw new ResolveError('Edge Length: more than 0');
    return { id: f.id, type: 'meshremesh', bodies: ids(f), mode: f.mode === 'adaptive' ? 'adaptive' : 'uniform', edge, iterations: Math.max(1, Math.min(20, Math.round(num(ctx, f, 'iterationsParam', 'Passes', 4)))), keepBoundary: f.keepBoundary !== false, keepGroups: f.keepGroups !== false, keepSharp: f.keepSharp !== false };
  },
  meshreduce: (ctx, f) => {
    const mode = ['percent', 'count', 'tolerance'].includes(f.mode) ? f.mode : 'percent';
    const percent = num(ctx, f, 'percentParam', 'Proportion', 50), count = num(ctx, f, 'countParam', 'Triangle Count', 1000), tolerance = num(ctx, f, 'toleranceParam', 'Max Deviation', 0.01);
    if (mode === 'percent' && !(percent > 0 && percent < 100)) throw new ResolveError('Proportion: a percent between 0 and 100');
    if (mode === 'count' && !(count >= 4)) throw new ResolveError('Triangle Count: 4 or more');
    if (mode === 'tolerance' && !(tolerance > 0)) throw new ResolveError('Max Deviation: more than 0');
    return { id: f.id, type: 'meshreduce', bodies: ids(f), mode, percent, count, tolerance, keepBoundary: f.keepBoundary !== false, keepGroups: !!f.keepGroups };
  },
  meshsmooth: (ctx, f) => {
    const strength = num(ctx, f, 'strengthParam', 'Smoothness', 0.5);
    if (!(strength > 0 && strength <= 1)) throw new ResolveError('Smoothness: more than 0, at most 1');
    return { id: f.id, type: 'meshsmooth', bodies: ids(f), iterations: Math.max(1, Math.min(100, Math.round(num(ctx, f, 'iterationsParam', 'Passes', 5)))), strength, keepBoundary: f.keepBoundary !== false, keepGroups: !!f.keepGroups };
  },
  meshcut: (ctx, f) => {
    if (!f.plane) throw new ResolveError('Select the cutting plane');
    const out = { id: f.id, type: 'meshcut', bodies: ids(f), plane: resolvePlane(ctx, f.plane), offset: num(ctx, f, 'offsetParam', 'Offset', 0), flip: !!f.flip, cutType: f.cutType === 'split' ? 'split' : 'trim', fill: f.fill !== false };
    if (out.cutType === 'split' && f.pinsParam !== undefined) {
      out.pins = Math.max(0, Math.round(num(ctx, f, 'pinsParam', 'Pins', 0)));
      if (out.pins) {
        out.pinDia = num(ctx, f, 'pinDiaParam', 'Pin Diameter', 0.25); out.pinDepth = num(ctx, f, 'pinDepthParam', 'Pin Depth', 0.5); out.pinGap = num(ctx, f, 'pinGapParam', 'Pin Clearance', 0.006);
        if (!(out.pinDia > 0)) throw new ResolveError('Pin Diameter: more than 0');
        if (!(out.pinDepth > 0)) throw new ResolveError('Pin Depth: more than 0');
        if (!(out.pinGap >= 0)) throw new ResolveError('Pin Clearance: 0 or more');
      }
    }
    return out;
  },
  meshseparate: (ctx, f) => ({ id: f.id, type: 'meshseparate', bodies: ids(f) }),
  meshcombine: (ctx, f) => ({ id: f.id, type: 'meshcombine', bodies: ids(f) }),
  meshreverse: (ctx, f) => ({ id: f.id, type: 'meshreverse', bodies: ids(f) }),
  meshclose: (ctx, f) => ({ id: f.id, type: 'meshclose', bodies: ids(f) }),
  mesherase: (ctx, f) => ({
    id: f.id, type: 'mesherase', bodies: ids(f).slice(0, 1), points: pts(f.points), select: ['group', 'radius', 'triangle'].includes(f.select) ? f.select : 'group',
    radius: num(ctx, f, 'radiusParam', 'Radius', 0.25), angle: num(ctx, f, 'angleParam', 'Edge Angle', 20), fill: f.fill !== false,
  }),
  meshshell: (ctx, f) => {
    const thickness = num(ctx, f, 'thicknessParam', 'Thickness', 0.08);
    if (!(thickness > 0)) throw new ResolveError('Thickness: more than 0');
    return { id: f.id, type: 'meshshell', bodies: ids(f), thickness, direction: f.direction === 'outside' ? 'outside' : 'inside', holes: pts(f.holes), holeDia: num(ctx, f, 'holeDiaParam', 'Hole Diameter', 0.25) };
  },
  meshgroups: (ctx, f) => ({ id: f.id, type: 'meshgroups', bodies: ids(f), angle: num(ctx, f, 'angleParam', 'Edge Angle', 20), minSize: num(ctx, f, 'minSizeParam', 'Smallest Group', 3) }),
};

// Convert Mesh's Method: Faceted (as before; an older Convert Mesh resolves exactly as it did) or Prismatic
const convert0 = resolverOf('meshsolid');
if (convert0 && !convert0.c120m) {
  const convert = (ctx, f) => {
    const out = convert0(ctx, f);
    if (f.method === 'prismatic') { out.method = 'prismatic'; out.groupAngle = num(ctx, f, 'groupAngleParam', 'Group Angle', 20); }
    return out;
  };
  convert.c120m = true;
  MESH_TOOL_RESOLVERS.meshsolid = convert;
}

registerResolvers(MESH_TOOL_RESOLVERS);
