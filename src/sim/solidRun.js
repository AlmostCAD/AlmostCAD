// SIMULATION's link to the design for the c117s studies: a solid study turned into a solve job (the bodies' surfaces
// from the kernel at the marker, the picked faces found again, the materials in solver units) and run in the worker;
// a frame study's vibration and buckling solved here (they are quick).
import MATERIALS from './materials.json' with { type: 'json' };
import { materialById } from '../parts/materials.js';
import { bodyName } from '../fab/run.js';
import { runJob } from './solidClient.js';
import { typeOf, DIR_VEC } from './solidStudy.js';
import { MOMENT_AXES } from './solid/moment.js'; // 0.116.0 m116
import { studyModel } from './study.js';
import { solveFrame } from './frame.js';
import { frameModes, frameBuckling } from './frameEigen.js';
import { memberSection } from './library.js';
import { frameLibrary } from '../frames/library.js';
import { defaultGrade } from './run.js';

export const DEFAULT_GRADE = 'a36';
export const gradeRow = (key) => MATERIALS.grades.find((g) => g.key === key) || null;
/** The grades a solid study can use: a stiffness and (for a safety factor) a yield strength known. */
export const SOLID_GRADES = MATERIALS.grades.filter((g) => g.E_ksi > 0);

/** The bodies a solid study looks at: its own list (those still there), else every body shown. */
export function studyBodies(app, st) {
  const shown = (app.bodyList || []).map((b) => b.id).filter((id) => { const b = app.vp.bodies.get(id); return b && b.visible !== false; });
  const obstacles = new Set((st.shape?.obstacles || []).flatMap((o) => o.bodies || []));
  const list = Array.isArray(st.bodies) && st.bodies.length ? st.bodies.filter((id) => app.vp.bodies.has(id)) : shown;
  return list.filter((id) => !obstacles.has(id));
}

/** A body's grade in a solid study: its own, else its physical material's, else plain carbon steel (A36). */
export function solidGrade(app, st, bodyId) {
  const own = st?.materials?.[bodyId];
  if (own && gradeRow(own)) return gradeRow(own);
  const phys = app.doc.materialOf?.(bodyId);
  const k = (phys && MATERIALS.byPhysical[phys]) || DEFAULT_GRADE;
  return gradeRow(k) || gradeRow(DEFAULT_GRADE);
}
/** True when the grade came from neither the study nor the body's physical material. */
export const gradeAssumed = (app, st, bodyId) => !st?.materials?.[bodyId] && !(app.doc.materialOf?.(bodyId) && MATERIALS.byPhysical[app.doc.materialOf(bodyId)]);

/** A grade (ksi as published) in solver units: psi, lb/in³, BTU/(hr·in·°F), 1/°F. density: the body's own when known. */
export function solverMaterial(row, density = null) {
  const E = row.E_ksi * 1000;
  let nu = row.nu;
  if (!(nu > 0)) nu = row.G_ksi ? E / (2 * row.G_ksi * 1000) - 1 : 0.3;
  nu = Math.min(0.49, Math.max(0.05, nu));
  const th = row.thermal || {};
  return {
    key: row.key, name: row.name, E, nu, Fy: row.Fy_ksi ? row.Fy_ksi * 1000 : null,
    density: density ?? th.density_lb_in3 ?? 0.2836, k: (th.k_btu_hr_ft_F ?? 29) / 12, alpha: (th.alpha_uin_in_F ?? 6.5) * 1e-6,
  };
}

/** The faces of stored references found again at the marker: [{bodyId, i}] (a lost one left out, counted). */
async function resolveFaces(app, refs) {
  if (!refs.length) return [];
  try { return await app.kernel.call('resolveRefs', { index: app.doc.marker - 1, refs }); } catch { return refs.map(() => null); }
}

/**
 * The solve job of a solid study (src/sim/solid/job.js's form) and what it was built from: {job, bodyIds, lost}.
 * Throws with words a person can act on.
 */
export async function buildSolidJob(app, st, { quality = 1.5 } = {}) {
  const type = typeOf(st);
  const bodyIds = studyBodies(app, st);
  if (!bodyIds.length) throw new Error('No bodies to study: show a body, or pick them in New Study');
  const obstacleIds = type === 'shape' ? [...new Set((st.shape?.obstacles || []).flatMap((o) => o.bodies || []))].filter((id) => app.vp.bodies.has(id)) : [];
  const all = [...bodyIds, ...obstacleIds];
  const res = await app.kernel.call('display', { index: app.doc.marker - 1, ids: all, quality });
  const byId = new Map((res.bodies || []).map((b) => [b.id, b]));
  const index = new Map(all.map((id, k) => [id, k]));
  // materials: one per grade (with the body's own density when its physical material has one)
  const mats = [], matIndex = new Map();
  const matOf = (id) => {
    const row = solidGrade(app, st, id);
    const phys = materialById(app.doc.materialOf?.(id));
    const key = `${row.key}|${phys?.density ?? ''}`;
    if (!matIndex.has(key)) { matIndex.set(key, mats.length); mats.push(solverMaterial(row, phys?.density ?? null)); }
    return matIndex.get(key);
  };
  const bodies = all.map((id) => {
    const b = byId.get(id);
    if (!b?.mesh) throw new Error(`${bodyName(app, id)} has no surface to mesh${b?.error ? `: ${b.error}` : ''}`);
    return { id, name: bodyName(app, id), positions: b.mesh.positions, indices: b.mesh.indices, faceRanges: b.mesh.faceRanges, faceTypes: b.mesh.faceTypes, material: obstacleIds.includes(id) ? 0 : matOf(id), ...(obstacleIds.includes(id) ? { keep: false } : {}) };
  });
  if (!mats.length) mats.push(solverMaterial(gradeRow(DEFAULT_GRADE)));
  // every face reference of the study, found in one call
  const want = [];
  const collect = (it) => { for (const r of it.faces || []) want.push(r); };
  for (const l of [st.supports, st.loads, st.thermal, st.mesh?.refine, st.shape?.preserve]) for (const it of l || []) collect(it);
  const found = await resolveFaces(app, want.map((r) => ({ kind: 'face', body: r.body, sig: r.sig, ...(r.nm ? { nm: r.nm } : {}) })));
  const at = new Map(want.map((r, k) => [r, found[k]]));
  let lost = 0;
  const faces = (it) => (it.faces || []).map((r) => { const f = at.get(r); if (!f || !index.has(f.bodyId)) { lost++; return null; } return { body: index.get(f.bodyId), face: f.i }; }).filter(Boolean);
  const need = (it, what) => { const f = faces(it); if (!f.length) throw new Error(`${what}: its faces are gone or not in the study (edit it and pick them again)`); return f; };
  const job = {
    type, bodies, materials: mats,
    mesh: { size: st.mesh?.size > 0 ? st.mesh.size : 0, curvature: st.mesh?.curvature !== false, refine: (st.mesh?.refine || []).map((r) => ({ faces: faces(r), size: r.size })) },
    contacts: (st.contacts || []).filter((c) => index.has(c.a) && index.has(c.b) && c.kind !== 'bonded').map((c) => ({ a: index.get(c.a), b: index.get(c.b), kind: c.kind })),
    supports: (st.supports || []).map((s) => ({ kind: s.kind, faces: need(s, 'A support'), radial: s.radial !== false, axial: s.axial !== false, tangential: !!s.tangential })),
    loads: (st.loads || []).map((l) => (l.kind === 'pressure' ? { kind: 'pressure', faces: need(l, 'A pressure'), psi: l.psi }
      : l.kind === 'moment' ? { kind: 'moment', faces: need(l, 'A moment'), M: (MOMENT_AXES[l.axis] || MOMENT_AXES['+z']).map((v) => v * l.inlb) }
      : l.dir === 'normal' ? { kind: 'force', faces: need(l, 'A force'), normal: l.lb } : { kind: 'force', faces: need(l, 'A force'), F: (DIR_VEC[l.dir] || DIR_VEC.down).map((v) => v * l.lb) })),
    gravity: st.selfWeight ? [0, 0, -1] : null,
    thermal: (st.thermal || []).map((t) => {
      if (t.kind === 'internal') return { kind: 'internal', bodies: (t.bodies || []).filter((id) => index.has(id)).map((id) => index.get(id)), Q: t.btu };
      if (t.kind === 'temperature') return { kind: 'temperature', faces: need(t, 'An applied temperature'), T: t.F };
      if (t.kind === 'convection') return { kind: 'convection', faces: need(t, 'A convection'), h: t.film / 144, ambient: t.ambient };
      if (t.kind === 'heat') return { kind: 'heat', faces: need(t, 'A heat source'), Q: t.btu };
      return { kind: 'radiation', faces: need(t, 'A radiation'), emissivity: t.emissivity, ambient: t.ambient };
    }),
    ref: st.ref ?? 70, modes: st.modes, free: !!st.free,
  };
  if (type === 'shape') {
    const sym = [];
    for (const s of st.shape?.symmetry || []) {
      let fr = null;
      try { fr = (await app.kernel.call('frame', { index: app.doc.marker, plane: s.plane }))?.frame; } catch { fr = null; }
      if (!fr) { lost++; continue; }
      sym.push({ point: fr.o, normal: fr.n });
    }
    job.shape = {
      target: st.shape?.target ?? 0.4, iterations: st.shape?.iterations ?? 40, symmetry: sym,
      preserve: (st.shape?.preserve || []).map((p) => (p.bodies ? { bodies: p.bodies.filter((id) => index.has(id)).map((id) => index.get(id)) } : { faces: need(p, 'A preserve region'), thick: p.thick })),
      obstacles: obstacleIds.map((id) => index.get(id)),
    };
  }
  return { job, bodyIds, obstacleIds, lost };
}

/** Run a solid study: -> the result with its study's key, the bodies, the names. */
export async function solveSolid(app, st, { onProgress, signal } = {}) {
  const { job, bodyIds, lost } = await buildSolidJob(app, st);
  const transfer = [];
  for (const b of job.bodies) for (const a of [b.positions, b.indices, b.faceRanges]) if (a?.buffer && !transfer.includes(a.buffer)) transfer.push(a.buffer);
  const r = await runJob(job, { onProgress, signal, transfer });
  return { ok: true, kind: 'solid', type: job.type, bodyIds, lost, names: Object.fromEntries(bodyIds.map((id) => [id, bodyName(app, id)])), ...r };
}

// ------------------------------------------------------------------ frames: vibration and buckling
const recOf = (m) => (m.name ? frameLibrary().get(m.name) : null) || null;

/** A frame study of type modal or buckling over the members: {ok, kind: 'frame', type, modes, ...} or {ok: false, error}. */
export function solveFrameDynamic(app, st, members) {
  const grades = {};
  for (const m of members) { const g = st.grades?.[m.bodyId] || defaultGrade(app, m); if (g) grades[m.bodyId] = g; }
  const built = studyModel({ ...st, grades }, members, { data: MATERIALS, sectionOf: (m) => memberSection(recOf(m), m) });
  const { model, issues } = built;
  if (!model.members.length) return { ok: false, error: 'No frame members to check: Insert Frame builds them', issues };
  const t0 = Date.now();
  const type = typeOf(st);
  if (type === 'modal') {
    if (!st.free && !model.supports.length) return { ok: false, error: 'The frame is not held anywhere: add a support, or study it free (New Study: Supports None)', issues };
    // each piece's weight per inch: its line's density times its area
    const r = frameModes(model, { modes: st.modes || 6, supports: !st.free, mass: (mm) => (built.materials.get(mm.line)?.density || 0.2836) * mm.A });
    if (!r.ok) return { ok: false, error: r.error, issues };
    return { ok: true, kind: 'frame', type, modes: r.modes, weight: r.weight, issues, seconds: (Date.now() - t0) / 1000, model };
  }
  if (!model.supports.length) return { ok: false, error: 'The frame is not held anywhere: add a support', issues };
  if (!model.loads.length) return { ok: false, error: 'Nothing loads the frame: add a load, or its own weight', issues };
  const solved = solveFrame(model);
  if (!solved.ok) return { ok: false, error: solved.error, issues };
  const r = frameBuckling(model, solved, { modes: st.modes || 4 });
  if (!r.ok) return { ok: false, error: r.error, issues };
  return { ok: true, kind: 'frame', type, modes: r.modes, note: r.note || null, issues, seconds: (Date.now() - t0) / 1000, model };
}
