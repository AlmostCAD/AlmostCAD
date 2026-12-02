// SIMULATION's link to the design: the frame members the kernel built (engine frameMembers, at the timeline's marker),
// each member's section (the library record's published numbers, or its outline worked out) and grade (the study's,
// else the body's physical material's, else its family's), solved through study.js and gathered for the RESULTS.
import MATERIALS from './materials.json' with { type: 'json' };
import { runStudy } from './study.js';
import { memberSection } from './library.js';
import { memberResults } from './results.js';
import { frameLibrary } from '../frames/library.js';

export const GRADES = MATERIALS.grades;
export const gradeByKey = (key) => MATERIALS.grades.find((g) => g.key === key) || null;
/** The grade a member takes with nothing chosen for it in the study: its physical material's, else its family's. */
export function defaultGrade(app, m) {
  const phys = app.doc.materialOf?.(m.bodyId);
  return (phys && MATERIALS.byPhysical[phys]) || MATERIALS.byFamily[m.family] || null;
}

/** The kernel's frame members as the design stands at the marker (none: an empty list). */
export async function frameMembersOf(app) {
  const index = app.doc.marker - 1;
  if (index < 0) return [];
  try {
    const r = await app.kernel.call('frameMembers', { index });
    return r?.members || [];
  } catch { return []; }
}

const recOf = (m) => (m.name ? frameLibrary().get(m.name) : null) || null;

/** Solve a study over the members: runStudy's result with each member's results (memberResults) as `results`. */
export function solveStudy(app, study, members) {
  const grades = {};
  for (const m of members) {
    const own = study.grades?.[m.bodyId];
    const g = own || defaultGrade(app, m);
    if (g) grades[m.bodyId] = g;
  }
  const run = runStudy({ ...study, grades }, members, {
    data: MATERIALS,
    sectionOf: (m) => memberSection(recOf(m), m),
    recOf,
  });
  run.results = memberResults(run, members);
  return run;
}
