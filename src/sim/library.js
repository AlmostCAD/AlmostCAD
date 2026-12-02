// The published section properties SIMULATION uses where a shape has them: AISC's for the steel shapes
// (src/frames/aisc-props.json), the maker's for strut channel and T-slot (their library records carry A, Ix, Iy).
// Bar stock and plate are worked out exactly from their outlines. Pure: no DOM, no kernel.
//
//   publishedProps(rec) -> {A, Ix, Iy, Iz?, J?, Sx?, Sy?, source} | null
//   memberSection(rec, member) -> analysisSection(...) for a kernel frame member (its placed outline and place)

import AISC_PROPS from '../frames/aisc-props.json' with { type: 'json' };
import { analysisSection } from './sections.js';

const MAKERS = { STRUT: 'the strut maker\'s elements of section', TSLOT: 'the T-slot maker\'s published properties' };

export function publishedProps(rec) {
  if (!rec?.name) return null;
  const a = AISC_PROPS.shapes[String(rec.name).toUpperCase()];
  if (a && Number.isFinite(a.Ix) && Number.isFinite(a.Iy)) return { ...a, source: 'AISC Shapes Database v16.0' };
  // a punched strut has its plain channel's numbers (the maker prints those)
  if (MAKERS[rec.family] && Number.isFinite(rec.Ix) && Number.isFinite(rec.Iy)) return { A: rec.A, Ix: rec.Ix, Iy: rec.Iy, source: MAKERS[rec.family] };
  return null;
}

/** A kernel frame member's section for the solver: its placed outline, with the published numbers turned to fit. */
export function memberSection(rec, member) {
  return analysisSection(rec, { outer: member.outer, holes: member.holes || [] }, publishedProps(rec), member.place || null);
}
