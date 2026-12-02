// (0.113.0 c114i) The document features of the file formats round, made into what the geometry engine builds:
// Insert / Open of a CAD file (type 'import': STEP, IGES, BREP; an older import reads exactly as before), Insert
// Mesh (type 'mesh') and Convert Mesh (type 'meshsolid'). Registered on import (parts/resolve.js does the same).
import { registerResolvers, paramVal, ResolveError } from './resolve.js';

export const FORMAT_RESOLVERS = {
  // the file: kept in the feature (before 0.10) or once in the document's assets; read in its own units from 0.10
  import: (ctx, f) => {
    const data = f.data ?? ctx.doc.asset?.(f.asset);
    const fmt = f.format || 'step';
    if (!data) throw new ResolveError(`The ${fmt === 'step' ? 'STEP' : fmt.toUpperCase()} file of this import is missing from the design`);
    const out = { id: f.id, type: 'import', data, units: f.units || null, name: f.fileName || f.name };
    // (0.113.0) the new fields only when set: an older import resolves to exactly what it did
    if (f.format && f.format !== 'step') out.format = f.format;
    if (f.assembly) { out.assembly = true; out.akey = f.asset || null; out.fileName = f.fileName || f.name; }
    if (f.format && f.format !== 'step') out.fileName = f.fileName || f.name;
    return out;
  },
  mesh: (ctx, f) => {
    const data = f.data ?? ctx.doc.asset?.(f.asset);
    if (!data) throw new ResolveError('The mesh file of this insert is missing from the design');
    const len = (field, what) => (f[field] ? paramVal(ctx.doc, f[field], what) : 0);
    return {
      id: f.id, type: 'mesh', data, akey: f.asset || null, units: f.units || 'file', up: f.up === 'y' ? 'y' : 'z', center: !!f.center,
      x: len('xParam', 'X'), y: len('yParam', 'Y'), z: len('zParam', 'Z'), fileName: f.fileName || f.name, bodyName: f.bodyName || null,
    };
  },
  meshsolid: (ctx, f) => ({
    id: f.id, type: 'meshsolid', bodies: (f.bodies || []).slice(), close: !!f.close, keep: !!f.keep,
    maxHole: Math.max(3, Math.round(Number(f.maxHoleParam !== undefined ? paramVal(ctx.doc, f.maxHoleParam, 'Largest Hole') : f.maxHole) || 24)),
    flatAngle: f.flatParam ? paramVal(ctx.doc, f.flatParam, 'Flat Within') : 0.5,
  }),
};

registerResolvers(FORMAT_RESOLVERS);
