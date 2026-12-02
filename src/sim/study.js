// A frame study (SIMULATION): what the design keeps - supports, loads and pinned member ends - turned into the solver's
// model over the frame members the kernel built, solved and checked. Pure: no DOM, no kernel. Inches, pounds, psi.
//
// The design keeps a study as data (doc.data.simulation.studies[]):
//   { id, name, kind: 'frame', selfWeight: true,
//     supports: [{ id, at: [x,y,z], kind: 'fixed' | 'pinned' | 'roller', dir?: [x,y,z] }]
//               fixed holds everything; pinned holds the joint in place, free to turn; roller holds it only along
//               `dir` (a face's normal: it rests on that face) and lets it slide and turn
//     loads:    [{ id, kind: 'force', at: [x,y,z], F: [fx,fy,fz], M?: [mx,my,mz] }                  on a joint
//              | { id, kind: 'point', member, t, F: [fx,fy,fz] }                                   along a member
//              | { id, kind: 'line', members: [bodyId], w: [wx,wy,wz] }]                           lb per inch
//     ends:     [{ member, end: 'a' | 'b' | 'both' }]      pinned (bolted) ends: no bending carried through
//     grades:   { [bodyId]: gradeKey }                       a member's own material (else its family's)
//   }
// Joints are kept by where they are, so a study follows the frame as it is edited: a support or a joint load finds
// the joint within `tol` of its spot, or is listed as not found.
//
//   studyModel(study, members, {grades, sectionOf, tol}) -> {model, lines, issues, sections, materials}
//   runStudy(study, members, opts) -> {ok, error?, issues, solved, check, model, sections, materials}  (opts.recOf(member):
//     its library record, for the shear areas)
//   members: the kernel's frameMembers ([{bodyId, a, b, x, y, z, outer, holes, family, name, label, wpf}])

import { buildFrameModel, nearestJoint, onLine } from './model.js';
import { solveFrame } from './frame.js';
import { frameCheck } from './check.js';

const FIX = { fixed: ['ux', 'uy', 'uz', 'rx', 'ry', 'rz'], pinned: ['ux', 'uy', 'uz'] };
const KSI = 1000;
const STEEL_DENSITY = 0.2836; // lb/in³ (the parts library's own steel)

/** A material for the solver from a grade row (ksi as published): {E, G, Fy, density, key, name}. */
export function gradeMaterial(row, density = STEEL_DENSITY) {
  const E = row.E_ksi * KSI;
  const G = row.G_ksi ? row.G_ksi * KSI : row.nu ? E / (2 * (1 + row.nu)) : null;
  return { key: row.key, name: row.name, E, G, Fy: row.Fy_ksi ? row.Fy_ksi * KSI : null, density, basis: row.basis, verify: !!row.verify };
}

/** The grade a member is made of: its own, else its family's default. */
export function memberGrade(study, m, data) {
  const key = study.grades?.[m.bodyId] || data.byFamily[m.family] || null;
  return key ? data.grades.find((g) => g.key === key) || null : null;
}

/**
 * The solver's model of a study: the members' lines joined, supports and loads found on them, materials and sections
 * per member. `sectionOf(member)` -> {A, Iy, Iz, J, ...} (src/sim/sections.js analysisSection over its outline).
 * Problems that keep it from being solved, or that the study should hear about, come back in `issues`.
 */
export function studyModel(study, members, { data, sectionOf, tol = 0.05, density = STEEL_DENSITY } = {}) {
  const issues = [];
  const sections = new Map(), materials = new Map();
  const lines = [];
  for (const m of members) {
    const row = memberGrade(study, m, data);
    if (!row) { issues.push({ kind: 'material', member: m.bodyId, text: `${m.label || m.name}: no strength data for its material` }); continue; }
    const mat = gradeMaterial(row, row.key.startsWith('al') ? 0.0975 : density);
    if (!mat.G || !mat.Fy) { issues.push({ kind: 'material', member: m.bodyId, text: `${m.label || m.name}: ${row.name} has no published ${!mat.G ? 'shear modulus' : 'yield strength'}` }); continue; }
    const sec = sectionOf(m);
    sections.set(m.bodyId, sec);
    materials.set(m.bodyId, mat);
    const end = (study.ends || []).find((e) => e.member === m.bodyId);
    const rel = end ? { ...(end.end !== 'b' ? { a: ['my', 'mz'] } : {}), ...(end.end !== 'a' ? { b: ['my', 'mz'] } : {}) } : null;
    // an unsymmetric section is analysed about its principal axes: the member's up turns with them
    const ang = sec.angle || 0;
    const up = ang ? m.x.map((v, k) => -Math.sin(ang) * v + Math.cos(ang) * m.y[k]) : m.y;
    lines.push({ id: m.bodyId, a: m.a, b: m.b, up, sec: { A: sec.A, Iy: sec.Iy, Iz: sec.Iz, J: sec.J }, mat, ...(rel ? { releases: rel } : {}) });
  }
  const model = buildFrameModel(lines, { tol: Math.min(tol, 1e-3) });
  const supports = [];
  for (const s of study.supports || []) {
    const j = nearestJoint(model, s.at, tol);
    if (!j) { issues.push({ kind: 'support', id: s.id, text: 'A support is no longer on a joint of the frame' }); continue; }
    if (s.kind === 'roller') {
      // held only along its direction: a roller on a level face holds it up and down
      const d = s.dir || [0, 0, 1];
      const ax = [Math.abs(d[0]), Math.abs(d[1]), Math.abs(d[2])];
      const k = ax.indexOf(Math.max(...ax));
      supports.push({ node: j.id, fix: [['ux', 'uy', 'uz'][k]], id: s.id });
      if (ax.filter((v) => v > 1e-6).length > 1) issues.push({ kind: 'support', id: s.id, text: 'A roller on a sloped face is taken as resting on the nearest level or plumb face' });
    } else supports.push({ node: j.id, fix: FIX[s.kind] || FIX.fixed, id: s.id });
  }
  const loads = [];
  for (const ld of study.loads || []) {
    if (ld.kind === 'force') {
      const j = nearestJoint(model, ld.at, tol);
      if (!j) { issues.push({ kind: 'load', id: ld.id, text: 'A load is no longer on a joint of the frame' }); continue; }
      loads.push({ node: j.id, F: ld.F || [0, 0, 0], M: ld.M || [0, 0, 0] });
    } else if (ld.kind === 'point') {
      const on = onLine(model, ld.member, ld.t);
      if (!on) { issues.push({ kind: 'load', id: ld.id, text: 'A load is on a member that is no longer there' }); continue; }
      loads.push({ member: on.member, P: ld.F, at: on.at });
    } else if (ld.kind === 'line') {
      for (const id of ld.members || []) {
        const pieces = model.pieces.get(id);
        if (!pieces) { issues.push({ kind: 'load', id: ld.id, text: 'A spread load is on a member that is no longer there' }); continue; }
        for (const p of pieces) loads.push({ member: p, w: ld.w });
      }
    }
  }
  if (study.selfWeight !== false) {
    // each member's own weight, straight down, from its area and its material's density
    for (const mm of model.members) {
      const mat = materials.get(mm.line);
      loads.push({ member: mm.id, w: [0, 0, -mat.density * mm.A] });
    }
  }
  return { model: { ...model, supports, loads }, lines, issues, sections, materials };
}

/** Solve a study and check every member: {ok, error, issues, solved, check}. */
export function runStudy(study, members, opts) {
  const built = studyModel(study, members, opts);
  const { model, issues } = built;
  if (!model.members.length) return { ok: false, error: 'No frame members to check: Insert Frame builds them', issues, ...built };
  if (!model.supports.length) return { ok: false, error: 'The frame is not held anywhere: add a support', issues, ...built };
  if (!model.loads.length) return { ok: false, error: 'Nothing loads the frame: add a load, or its own weight', issues, ...built };
  const solved = solveFrame(model);
  if (!solved.ok) return { ok: false, error: solved.error, node: solved.node, dof: solved.dof, issues, ...built };
  // checks per piece, with the line's section and material
  // (the library record, when the caller gives one, sets the shear areas by the section's kind)
  const byLine = new Map(members.map((m) => [m.bodyId, m]));
  const recOf = (line) => (opts?.recOf && byLine.has(line) ? opts.recOf(byLine.get(line)) : null);
  const secs = new Map(), mats = new Map();
  for (const mm of model.members) { secs.set(mm.id, { sec: built.sections.get(mm.line), rec: recOf(mm.line) }); mats.set(mm.id, built.materials.get(mm.line)); }
  const check = frameCheck(solved, secs, mats, opts?.checkOpts || {});
  return { ok: true, issues, solved, check, ...built };
}

/**
 * A safety factor's band for colours and words: under 1 the steel yields (or the member buckles); under 1.67 it holds
 * but with less margin than AISC 360's allowable strength design asks of yielding, flexure and compression (its
 * safety factor Ω = 1.67, sections D2, E1, F1); 1.67 and over is good.
 */
export const ASD_OMEGA = 1.67;
export function sfBand(sf) {
  if (!(sf < Infinity)) return 'none';
  if (sf < 1) return 'fail';
  if (sf < ASD_OMEGA) return 'close';
  return 'ok';
}
