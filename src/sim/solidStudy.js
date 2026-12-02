// SIMULATION's study types beyond the frame static study (c117s), as the design keeps them in
// doc.data.simulation.studies[] (every change one app.editState step). Pure: no DOM, no kernel.
//
// A study: {id, name, type, kind: 'frame' | 'solid', ...}
//   type 'static' | 'modal' | 'thermal' | 'thermalStress' | 'buckling' | 'shape' (missing: 'static', a frame study of 0.96)
//   frame studies keep the frame study's fields (src/sim/study.js); modal adds {modes, free}, buckling {modes}
//   solid studies:
//     bodies     null (every visible body) | [bodyId]
//     materials  {bodyId: gradeKey}
//     supports   [{id, kind: 'fixed' | 'pin' | 'frictionless', faces: [ref], radial, axial, tangential}]
//     loads      [{id, kind: 'force', faces, lb, dir: 'normal' | 'down' | 'up' | '+x' ...} | {id, kind: 'pressure', faces, psi}
//                 | {id, kind: 'moment', faces, inlb, axis: '+x' | '-x' | '+y' | '-y' | '+z' | '-z'} (0.116.0 m116: as GENERATIVE's)]
//     thermal    [{id, kind: 'temperature', faces, F} | {id, kind: 'convection', faces, film (BTU/hr·ft²·°F), ambient}
//                 | {id, kind: 'heat', faces, btu} | {id, kind: 'internal', bodies, btu} | {id, kind: 'radiation', faces, emissivity, ambient}]
//     selfWeight own weight (straight down), off in a new solid study
//     mesh       {size: null (automatic) | inches, curvature: true, refine: [{id, faces, size}]}
//     contacts   [{id, a, b, kind: 'bonded' | 'separation' | 'sliding'}]   (bonded where none is listed)
//     modes, free (modal), ref (thermal stress: the stress-free temperature, °F)
//     shape      {target (share kept), iterations, preserve: [{id, faces, thick} | {id, bodies}], obstacles: [{id, bodies}],
//                 symmetry: [{id, plane: a stored plane}]}
// Faces are stored references ({kind: 'face', body, sig, nm?}: app.refFor), found again at solve.

let seq = 0;
const newId = (k) => `${k}${Date.now().toString(36)}${(seq++).toString(36)}`;

export const STUDY_TYPES = Object.freeze({
  static: { label: 'Static Stress', frames: true, solids: true, short: 'stress' },
  modal: { label: 'Modal Frequencies', frames: true, solids: true, short: 'modes' },
  thermal: { label: 'Thermal', frames: false, solids: true, short: 'heat' },
  thermalStress: { label: 'Thermal Stress', frames: false, solids: true, short: 'thermal stress' },
  buckling: { label: 'Structural Buckling', frames: true, solids: true, short: 'buckling' },
  shape: { label: 'Shape Optimization', frames: false, solids: true, short: 'shape' },
});
export const typeOf = (st) => (st && STUDY_TYPES[st.type] ? st.type : 'static');
export const isSolid = (st) => st?.kind === 'solid';
export const typeLabel = (st) => STUDY_TYPES[typeOf(st)].label;

/** What a study type takes (the commands it greys otherwise). */
export const TAKES = Object.freeze({
  supports: (st) => !(isSolid(st) && typeOf(st) === 'thermal'),
  loads: (st) => ['static', 'buckling', 'shape', 'thermalStress'].includes(typeOf(st)),
  thermal: (st) => isSolid(st) && ['thermal', 'thermalStress'].includes(typeOf(st)),
  shape: (st) => isSolid(st) && typeOf(st) === 'shape',
  frameOnly: (st) => !isSolid(st),
  solidOnly: (st) => isSolid(st),
});

export const SUPPORT_KINDS = Object.freeze({ fixed: 'Fixed', pin: 'Pin', frictionless: 'Frictionless' });
export const CONTACT_KINDS = Object.freeze({ bonded: 'Bonded', separation: 'Separation', sliding: 'Sliding' });
export const THERMAL_KINDS = Object.freeze({ temperature: 'Applied Temperature', convection: 'Convection', heat: 'Heat Source', internal: 'Internal Heat', radiation: 'Radiation' });

/** A new study's own fields for its type and kind. */
export function studyFields(type, kind) {
  if (kind !== 'solid') {
    const base = { kind: 'frame', type, selfWeight: true, supports: [], loads: [], ends: [], grades: {} };
    if (type === 'modal') return { ...base, modes: 6, free: false };
    if (type === 'buckling') return { ...base, modes: 4 };
    return base;
  }
  const st = { kind: 'solid', type, bodies: null, materials: {}, supports: [], loads: [], thermal: [], selfWeight: false, mesh: { size: null, curvature: true, refine: [] }, contacts: [] };
  if (type === 'modal') Object.assign(st, { modes: 8, free: false });
  if (type === 'buckling') st.modes = 4;
  if (type === 'thermalStress') st.ref = 70;
  if (type === 'shape') st.shape = { target: 0.4, iterations: 40, preserve: [], obstacles: [], symmetry: [] };
  return st;
}

/** The name a new study gets: "Frame study N" for a frame's static study (as 0.96), else "<Type> N". */
export function nameFor(studies, type, kind) {
  const base = kind !== 'solid' && type === 'static' ? 'Frame study' : kind !== 'solid' ? `Frame ${STUDY_TYPES[type].short}` : STUDY_TYPES[type].label;
  const used = new Set((studies || []).map((s) => s.name));
  for (let n = 1; ; n++) if (!used.has(`${base} ${n}`)) return `${base} ${n}`;
}

/** Add an item to one of the study's lists (supports, loads, thermal, mesh.refine, contacts, shape.*): -> the item. */
export function addItem(st, list, item) {
  const it = { id: newId(list.slice(0, 3)), ...item };
  const path = list.split('.');
  let o = st;
  for (const k of path.slice(0, -1)) o = o[k] ||= {};
  (o[path[path.length - 1]] ||= []).push(it);
  return it;
}
const LISTS = ['supports', 'loads', 'thermal', 'contacts', 'mesh.refine', 'shape.preserve', 'shape.obstacles', 'shape.symmetry'];
/** Find an item of a solid study by id: {item, list} or null. */
export function findItem(st, id) {
  for (const l of LISTS) {
    const arr = l.split('.').reduce((o, k) => o?.[k], st);
    const it = Array.isArray(arr) ? arr.find((x) => x.id === id) : null;
    if (it) return { item: it, list: l };
  }
  return null;
}
/** Take an item out by id (any list): its list's name, or null. */
export function removeSolidItem(st, id) {
  for (const l of LISTS) {
    const path = l.split('.');
    const parent = path.slice(0, -1).reduce((o, k) => o?.[k], st);
    const arr = parent?.[path[path.length - 1]];
    if (!Array.isArray(arr)) continue;
    const k = arr.findIndex((x) => x.id === id);
    if (k >= 0) { arr.splice(k, 1); return l; }
  }
  return null;
}
/** Replace an item in place (Edit): the new fields over the old, its id kept. */
export function replaceItem(st, id, fields) {
  const f = findItem(st, id);
  if (!f) return null;
  for (const k of Object.keys(f.item)) if (k !== 'id') delete f.item[k];
  Object.assign(f.item, fields, { id });
  return f.item;
}

const fmt = (v, d = 3) => `${Math.round(v * 10 ** d) / 10 ** d}`;
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const DIR_WORDS = { normal: 'square to the faces', down: 'down', up: 'up', '+x': '+X', '-x': '-X', '+y': '+Y', '-y': '-Y', '+z': 'up', '-z': 'down' };
export const DIR_VEC = { down: [0, 0, -1], up: [0, 0, 1], '+x': [1, 0, 0], '-x': [-1, 0, 0], '+y': [0, 1, 0], '-y': [0, -1, 0] };

/** An item in words (the browser's row, the AI's state, the report). */
export function itemWords(it, list, nameOf = (id) => id) {
  const faces = it.faces ? count(it.faces.length, 'face') : '';
  if (list === 'supports') return `${SUPPORT_KINDS[it.kind]} on ${faces}${it.kind === 'pin' ? ` (${['radial', 'axial', 'tangential'].filter((k) => (k === 'tangential' ? it[k] : it[k] !== false)).join(', ') || 'free'})` : ''}`;
  if (list === 'loads') return it.kind === 'pressure' ? `Pressure ${fmt(it.psi)} psi on ${faces}` : it.kind === 'moment' ? `Moment ${fmt(it.inlb)} in·lb about ${String(it.axis).toUpperCase()} on ${faces}` : `Force ${fmt(it.lb)} lb ${DIR_WORDS[it.dir] || it.dir} on ${faces}`;
  if (list === 'thermal') {
    if (it.kind === 'temperature') return `Temperature ${fmt(it.F, 1)} °F on ${faces}`;
    if (it.kind === 'convection') return `Convection ${fmt(it.film)} BTU/hr·ft²·°F, ${fmt(it.ambient, 1)} °F air, on ${faces}`;
    if (it.kind === 'heat') return `Heat ${fmt(it.btu, 1)} BTU/hr into ${faces}`;
    if (it.kind === 'internal') return `Internal heat ${fmt(it.btu, 1)} BTU/hr in ${(it.bodies || []).map(nameOf).join(', ') || 'every body'}`;
    if (it.kind === 'radiation') return `Radiation, emissivity ${fmt(it.emissivity, 2)}, ${fmt(it.ambient, 1)} °F around, from ${faces}`;
  }
  if (list === 'contacts') return `${CONTACT_KINDS[it.kind]}: ${nameOf(it.a)} and ${nameOf(it.b)}`;
  if (list === 'mesh.refine') return `Finer, ${fmt(it.size)} in, at ${faces}`;
  if (list === 'shape.preserve') return it.bodies ? `Kept: ${it.bodies.map(nameOf).join(', ')}` : `Kept within ${fmt(it.thick)} in of ${faces}`;
  if (list === 'shape.obstacles') return `Kept empty: ${(it.bodies || []).map(nameOf).join(', ')}`;
  if (list === 'shape.symmetry') return `Symmetric about ${planeWords(it.plane, nameOf)}`;
  return list;
}
export function planeWords(p, nameOf = (id) => id) {
  if (!p) return 'a plane';
  if (p.kind === 'origin') return `the ${p.name} plane`;
  if (p.kind === 'cplane') return 'a construction plane';
  if (p.kind === 'face') return `a face of ${nameOf(p.ref?.body)}`;
  return 'a plane';
}

const trim2 = (v, d) => String(Math.round(v * 10 ** d) / 10 ** d);
export const fmtHz = (hz) => `${trim2(hz, hz < 10 ? 3 : hz < 100 ? 2 : 1)} Hz`;
export const fmtF = (t) => `${trim2(t, 1)} °F`;
export const fmtFactor = (f) => (f >= 1000 ? `${trim2(f, 0)}` : trim2(f, f < 10 ? 3 : 2));

/** What each study checks and leaves out (said under its results and in its report). */
export const SOLID_NOTE = Object.freeze({
  static: 'Linear static stress on 10-node tetrahedra: small moves, the metal elastic. The safety factor is yield over von Mises stress at the nodes; it does not check buckling, fatigue, welds, bolts or what happens past yield. A sharp inside corner shows more stress the finer the mesh.',
  thermalStress: 'Steady heat, then linear static stress with the temperature change from the stress-free temperature as a load (each material\'s expansion). Elastic only; no change of stiffness with temperature.',
  thermal: 'Steady-state heat conduction (no time): conductivity of each material, faces held at a temperature, convection, heat put in and radiation (by passes). Contacts between bodies conduct perfectly.',
  modal: 'Natural frequencies and mode shapes of the part as meshed (consistent mass). A mode\'s shape has no size of its own: the colours show where it moves most. Loads do not change the frequencies here.',
  buckling: 'Linear (eigenvalue) buckling: the multiple of the study\'s loads at which a perfectly straight part buckles. Real parts buckle sooner (imperfections, yielding first): use a margin.',
  shape: 'Shape optimization (density based, SIMP): the stiffest layout for the loads that keeps the target share of the mass. A guide for a redesign, not a finished part: model the part again from it and study that.',
});

/** The values of a result over a solid run's nodes and the scale they are coloured on. */
export function fieldScale(run, kind, mode = 0) {
  const f = run.fields || {};
  if (kind === 'sf') return { v: f.sf, min: 0, max: 5, sf: true };
  if (kind === 'stress') return { v: f.vm, min: 0, max: run.summary.maxVm || 1 };
  if (kind === 'deflection') return { v: f.umag, min: 0, max: run.summary.maxMove || 1e-9 };
  if (kind === 'temperature') return { v: f.T, min: run.summary.minT, max: run.summary.maxT };
  if (kind === 'flux') return { v: f.flux, min: 0, max: run.summary.maxFlux || 1 };
  if (kind === 'density') return { v: f.density, min: 0, max: 1 };
  if (kind === 'mode') {
    const m = run.modes[mode] || run.modes[0];
    const s = m.shape, n = s.length / 3, v = new Float32Array(n);
    for (let i = 0; i < n; i++) v[i] = Math.hypot(s[3 * i], s[3 * i + 1], s[3 * i + 2]);
    return { v, min: 0, max: 1 };
  }
  return null;
}
/** A value's colour: the safety factor's bands, else the rainbow from the scale's low to its high. */
export function colorOfValue(val, sc) {
  if (sc.sf) return BAND_COLORS[bandOf(val >= 1e8 ? Infinity : val)];
  return ramp(RAINBOW, (val - sc.min) / (sc.max - sc.min || 1));
}
/** Each node's colour (r, g, b, 0..1) for a scale's values. */
export function vertexColors(sc) {
  const n = sc.v.length, cols = new Float32Array(3 * n), c = new THREE.Color();
  for (let i = 0; i < n; i++) { c.set(colorOfValue(sc.v[i], sc)); cols[3 * i] = c.r; cols[3 * i + 1] = c.g; cols[3 * i + 2] = c.b; }
  return cols;
}
/** A solid run's surface coloured by a result (for Compare), moved as shown on the canvas. */
export function resultObject(run, kind, mode = 0, { moved = true, diag = 10 } = {}) {
  const N = run.mesh.nodes, geo = new THREE.BufferGeometry();
  const pos = Float32Array.from(N);
  const u = kind === 'mode' ? (run.modes[mode] || run.modes[0])?.shape : moved && kind !== 'temperature' && kind !== 'flux' && kind !== 'density' ? run.fields?.u : null;
  if (u) { const most = kind === 'mode' ? 1 : run.summary.maxMove || 0; const sc = most > 0 ? (diag * (kind === 'mode' ? 0.1 : 0.05)) / most : 0; for (let i = 0; i < pos.length; i++) pos[i] += u[i] * sc; }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(run.mesh.tri, 1));
  geo.setAttribute('color', new THREE.BufferAttribute(vertexColors(fieldScale(run, kind, mode)), 3));
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, RESULT_MAT);
}

/** Every item of a solid study with its list's name. */
export function allItems(st) {
  const out = [];
  for (const l of ['supports', 'loads', 'thermal', 'mesh.refine', 'shape.preserve', 'shape.obstacles', 'shape.symmetry', 'contacts']) {
    const arr = l.split('.').reduce((o, k) => o?.[k], st);
    for (const item of Array.isArray(arr) ? arr : []) out.push({ item, list: l });
  }
  return out;
}
