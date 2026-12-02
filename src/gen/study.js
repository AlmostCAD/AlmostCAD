// GENERATIVE DESIGN's studies as the design keeps them: doc.data.generative = {studies: [...], active}. Every change is
// one app.editState step (the workspace's commands and the AI tool). Pure: no DOM, no kernel.
//
// A study: {id, name,
//   preserve [bodyId]        the bodies the outcome keeps (where it mounts, where the loads go on)
//   obstacles [bodyId], offset (in)   the space it keeps clear of, and how far beyond them
//   start bodyId | null      a starting shape (else the box around the preserve geometry is the design space)
//   symmetry [{id, plane}]   planes the outcome is the same on both sides of (a stored plane, as Shape Optimization's)
//   cases [{id, name, supports [], loads [], gravity}], activeCase   load cases: supports and loads as a solid
//                            study's items (src/sim/solidStudy.js), loads also {kind: 'moment', faces, inlb, axis}
//   materials [gradeKey]     each material makes outcomes (src/sim/materials.json grades)
//   methods [{id, kind, dir, dirs, overhang, tool, thickness}]   each method makes outcomes (src/sim/topo/mfg.js)
//   objective {kind: 'minMass', sf} | {kind: 'maxStiffness', mass (lb)}, disp: in | null (a limit)
//   resolution 'coarse' | 'medium' | 'fine', iterations
//   outcomes [{id, material, method (its id), kind, numbers, check, iterations, converged, seconds, asset, made}]
// }
// Faces are stored references ({kind: 'face', body, sig, nm?}), found again when the study generates.
import { METHODS } from '../sim/topo/mfg.js';

let seq = 0;
export const newId = (k) => `${k}${Date.now().toString(36)}${(seq++).toString(36)}`;

export function genData(data) { return (data.generative ||= { studies: [], active: null }); }
export function activeGen(data) {
  const g = data.generative;
  if (!g?.studies?.length) return null;
  return g.studies.find((s) => s.id === g.active) || g.studies[0];
}
export function nextGenName(studies) {
  const used = new Set((studies || []).map((s) => s.name));
  for (let n = 1; ; n++) if (!used.has(`Generative study ${n}`)) return `Generative study ${n}`;
}
export function newCase(st, name = null) {
  const used = new Set((st.cases || []).map((c) => c.name));
  let n = (st.cases || []).length + 1;
  while (!name && used.has(`Load case ${n}`)) n++;
  const cs = { id: newId('lc'), name: name || `Load case ${n}`, supports: [], loads: [], gravity: false };
  (st.cases ||= []).push(cs);
  st.activeCase = cs.id;
  return cs;
}
export function newGenStudy(data, name = null) {
  const g = genData(data);
  const st = {
    id: newId('gs'), name: name || nextGenName(g.studies), preserve: [], obstacles: [], offset: 0, start: null, symmetry: [],
    cases: [], activeCase: null, materials: ['a36'], methods: [{ id: newId('mm'), kind: 'unrestricted' }],
    objective: { kind: 'minMass', sf: 2 }, disp: null, resolution: 'medium', iterations: 40, outcomes: [],
  };
  newCase(st);
  g.studies.push(st);
  g.active = st.id;
  return st;
}
export function activeCase(st) { return st?.cases?.find((c) => c.id === st.activeCase) || st?.cases?.[0] || null; }
export function setActiveGen(data, id) { const g = genData(data); if (g.studies.some((s) => s.id === id)) g.active = id; }
export function deleteGen(data, id) {
  const g = genData(data);
  const k = g.studies.findIndex((s) => s.id === id);
  if (k < 0) return false;
  g.studies.splice(k, 1);
  if (g.active === id) g.active = g.studies[0]?.id || null;
  return true;
}

/** A manufacturing method in words: "2-Axis Cutting, 0.25 in plate along +Z". */
export function methodWords(m, fmtLen = (v) => `${Math.round(v * 1000) / 1000} in`) {
  const L = METHODS[m.kind]?.label || m.kind;
  if (m.kind === 'additive') return `${L}, built along ${(m.dir || '+z').toUpperCase()}, overhang ${m.overhang ?? 45}°`;
  if (m.kind === 'mill25' || m.kind === 'mill3') return `${L} from ${(m.dirs || ['+z']).map((d) => d.toUpperCase()).join(', ')}, tool ${fmtLen(m.tool || 0.25)}`;
  if (m.kind === 'cut2') return `${L}, ${fmtLen(m.thickness || 0.25)} plate along ${(m.dir || '+z').toUpperCase()}`;
  return L;
}
/** The objective in words. */
export function objectiveWords(st) {
  const o = st.objective || {};
  const d = st.disp > 0 ? `, moves ${Math.round(st.disp * 1000) / 1000} in at most` : '';
  return o.kind === 'maxStiffness' ? `Maximize Stiffness at ${Math.round((o.mass || 0) * 1000) / 1000} lb${d}` : `Minimize Mass, safety factor ${o.sf ?? 2}${d}`;
}

/** What still stops the study from generating (the first thing to do), or null. */
export function genProblem(st) {
  if (!st) return 'Make a generative study first (New Generative Study)';
  if (!(st.preserve || []).length && !st.start) return 'Add Preserve Geometry: the bodies the outcome must keep';
  if (!(st.cases || []).length) return 'Add a load case';
  for (const cs of st.cases) {
    if (!(cs.supports || []).length) return `${cs.name}: add a structural constraint (Fixed, Pin or Frictionless)`;
    if (!(cs.loads || []).length && !cs.gravity) return `${cs.name}: add a load (force, pressure or moment) or gravity`;
  }
  if (!(st.materials || []).length) return 'Pick at least one material (Study Materials)';
  if (!(st.methods || []).length) return 'Pick at least one manufacturing method (Manufacturing)';
  return null;
}

/** Every (material, method) pair the study makes an outcome of. */
export function combos(st) {
  const out = [];
  for (const material of st.materials || []) for (const m of st.methods || []) out.push({ material, method: m });
  return out;
}

const LISTS = ['supports', 'loads'];
/** A load case item by id (any case): {item, list, cs}. */
export function findCaseItem(st, id) {
  for (const cs of st?.cases || []) for (const l of LISTS) { const it = (cs[l] || []).find((x) => x.id === id); if (it) return { item: it, list: l, cs }; }
  return null;
}
export function removeCaseItem(st, id) {
  for (const cs of st?.cases || []) for (const l of LISTS) { const k = (cs[l] || []).findIndex((x) => x.id === id); if (k >= 0) { cs[l].splice(k, 1); return l; } }
  return null;
}
