// CUT workspace (0.116.0): a part's flat outline worked out from the design (it keeps its link: when the design
// changes, the outline is worked out again, and a nest made from the old one is out of date).
//   flat     a sheet metal body's flat pattern (the kernel unfolds it, arcs kept as arcs)
//   face     a flat plate body read by the face it lies on (kernel plateFlat: its thickness comes with it)
//   profile  a closed sketch profile, its holes with it (the sketch as it stands now)
//   dxf      an outline of a DXF file kept in the design (any program's: AlmostVector's too)
//
//   partGeometry(app, part) -> { geom (normalized: box from 0, 0), sig, T?, note, error }
//   dxfParts(text) -> { parts: [{ outer, holes }], warnings }  (the cut layers' closed outlines)
import { readDXF, entitiesToCurves } from '../io/dxf.js';
import { materialOf } from './doc.js';
import { loopFromSegs, normalizePart, geomSig, curvesToParts, partArea } from './geom.js';

/** The closed outlines of a DXF file's cut layers, as parts (biggest first). */
export function dxfParts(text) {
  const parsed = readDXF(text, { assumeUnits: 'in' });
  const curves = entitiesToCurves(parsed.entities, { explode: true });
  const marks = curves.filter((c) => c.cut === false).length;
  const { parts } = curvesToParts(curves);
  const warnings = [...(parsed.warnings || [])];
  if (marks) warnings.push(`${marks} curve${marks === 1 ? '' : 's'} on ETCH, TEXT or bend layers left out (marks, not cuts)`);
  return { parts: parts.map(normalizePart).sort((a, b) => partArea(b) - partArea(a)), warnings, units: parsed.units };
}

/** What the state after the design's last step is called by the kernel. */
const lastIndex = (app) => app.doc.marker - 1;

/** A part's outline from where it comes from (see the header). */
export async function partGeometry(app, part, { dxfCache = null } = {}) {
  const src = part.src || {};
  try {
    let raw = null, T = null, M = null, note = '';
    if (src.kind === 'flat') {
      const rec = app.doc.data.flatPatterns?.[app.flatKey ? app.flatKey(src.body) : src.body];
      const fp = await app.kernel.call('flatPattern', { index: lastIndex(app), bodyId: src.body, stationary: rec?.stationary || null, mesh: false });
      raw = { outer: loopFromSegs(fp.outer), holes: (fp.holes || []).map(loopFromSegs) };
      T = fp.rule?.T ?? null;
      M = fp.rule?.material ? materialOf(fp.rule.material)?.id || null : null; // 0.115.0 fix: the rule's material (Mauto follows it)
      note = (fp.warnings || []).join(' ');
    } else if (src.kind === 'face') {
      const r = await app.kernel.call('plateFlat', { index: lastIndex(app), bodyId: src.body, face: src.face });
      raw = { outer: loopFromSegs(r.outer), holes: (r.holes || []).map(loopFromSegs) };
      T = r.T;
      note = (r.warnings || []).join(' ');
    } else if (src.kind === 'profile') {
      const f = app.doc.feature(src.sketch);
      if (!f) return { error: 'its sketch is no longer in the design' };
      if (f.suppressed) return { error: 'its sketch is suppressed' };
      const sd = app.regen?.sketches?.get(src.sketch);
      const reg = sd?.regions?.find((r) => r.key === src.key);
      if (!reg) return { error: 'its sketch profile is no longer closed (the sketch changed)' };
      raw = { outer: loopFromSegs(reg.outer), holes: (reg.holes || []).map(loopFromSegs) };
    } else if (src.kind === 'dxf') {
      const text = app.doc.asset?.(src.asset);
      if (!text) return { error: 'its DXF file is not kept in the design' };
      let parsed = dxfCache?.get(src.asset);
      if (!parsed) { parsed = dxfParts(text); dxfCache?.set(src.asset, parsed); }
      const p = parsed.parts[src.index || 0];
      if (!p) return { error: `the DXF file has no outline ${Number(src.index || 0) + 1}` };
      raw = p;
    } else return { error: 'it has no source' };
    if (!raw.outer || (raw.outer.pts && raw.outer.pts.length < 3)) return { error: 'no closed outline' };
    const geom = normalizePart(raw);
    if (!(partArea(geom) > 1e-6)) return { error: 'its outline has no area' };
    return { geom, sig: geomSig(geom), T, M, note };
  } catch (e) {
    return { error: String(e?.message || e).replace(/^Error:\s*/, '') };
  }
}
