// The AI control's part of SIMULATION's new studies (c117s): New Study with a type and what it studies, a solid
// study's setup (supports, forces, pressures, heat, materials, mesh, contacts, the shape's regions, study settings),
// solving it and reading its results (the most and least values, each mode's frequency or load multiple, a probe),
// Compare, Export Shape, and the state of a solid study. api.simulation hands these actions over (tools.js lists them).
import * as D from '../sim/doc.js';
import { STUDY_TYPES, typeOf, isSolid, addItem, findItem, replaceItem, removeSolidItem, SUPPORT_KINDS, CONTACT_KINDS, THERMAL_KINDS, itemWords, typeLabel, TAKES } from '../sim/solidStudy.js';
import { SOLID_GRADES, solidGrade, studyBodies } from '../sim/solidRun.js';
import { resultsOf, SOLID_RESULTS } from '../sim/solidView.js';
import { runFacts } from '../sim/compare.js';
import { exportShape } from '../sim/index.js';
import { promoteMesh } from '../sim/promote.js'; // 0.116.0 m116
import { sig } from '../sim/results.js'; // 0.116.0 m116: displacements to 4 significant digits
import { MOMENT_AXES } from '../sim/solid/moment.js'; // 0.116.0 m116
import { resolveItems, findBodies } from './refs.js';
import { bodyName } from '../fab/run.js';

export const SIM117_ACTIONS = ['add_pressure', 'add_thermal', 'set_mesh', 'set_contact', 'add_preserve', 'add_obstacle', 'add_symmetry', 'set_study', 'probe', 'compare', 'export_shape', 'promote_mesh', 'add_moment']; // (0.116.0 m116: promote_mesh, add_moment)
const TYPE_WORDS = { static: 'static', static_stress: 'static', modal: 'modal', modal_frequencies: 'modal', vibration: 'modal', thermal: 'thermal', thermal_stress: 'thermalStress', buckling: 'buckling', structural_buckling: 'buckling', shape: 'shape', shape_optimization: 'shape' };
const TYPE_OUT = { static: 'static', modal: 'modal', thermal: 'thermal', thermalStress: 'thermal_stress', buckling: 'buckling', shape: 'shape' };
const RESULT_WORDS = { safety_factor: 'sf', stress: 'stress', deflection: 'deflection', displacement: 'deflection', forces: 'forces', temperature: 'temperature', heat_flux: 'flux', modes: 'mode', mode: 'mode', shape: 'density' };
const DIRS = ['normal', 'down', 'up', '+x', '-x', '+y', '-y'];
const r3 = (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : v === Infinity ? 'infinite' : null);

/** The study type words of new_study / state. */
export function studyTypeOf(word) {
  if (word === undefined) return 'static';
  const t = TYPE_WORDS[String(word).trim().toLowerCase().replace(/[\s-]+/g, '_')];
  if (!t) throw new Error(`type: one of ${Object.keys(STUDY_TYPES).map((k) => TYPE_OUT[k]).join(', ')}`);
  return t;
}

/** new_study with a type: -> nothing (the change is made); o.model 'frame' | 'solid', o.bodies, o.modes, o.free. */
export function newTypedStudy(app, ws, o, fail) {
  const type = studyTypeOf(o.type);
  let kind = o.model ?? (STUDY_TYPES[type].frames && ws.members.length ? 'frame' : 'solid');
  if (kind !== 'frame' && kind !== 'solid') fail('model: "frame" (the frame members) or "solid" (solid bodies)');
  if (kind === 'frame' && !STUDY_TYPES[type].frames) fail(`model: a ${STUDY_TYPES[type].label} study is of solid bodies`);
  if (kind === 'frame' && !ws.members.length) fail('model: the design has no frame members (Insert Frame builds them); use "solid"');
  const ids = o.bodies !== undefined ? [...new Set([].concat(o.bodies).flatMap((b) => { try { return findBodies(app, b); } catch (e) { fail(`bodies: ${e.message}`); } return []; }))] : [];
  if (o.modes !== undefined && !(Number.isInteger(o.modes) && o.modes >= 1 && o.modes <= 30)) fail('modes: a whole number 1 to 30');
  app.editState('New Study', (doc) => {
    const st = D.newStudy(doc.data, o.name ? String(o.name) : null, { type, kind });
    if (o.modes !== undefined && (type === 'modal' || type === 'buckling')) st.modes = o.modes;
    if (type === 'modal' && o.free !== undefined) st.free = !!o.free;
    if (kind === 'solid' && ids.length) st.bodies = ids;
  });
}

/** Faces from references (as add_feature's: {"body": "Body1", "face": ...}) as the study keeps them. */
async function faceRefsOf(app, value, what, fail) {
  if (value === undefined) fail(`${what}: the faces, as {"body": ..., "face": ...} references (find_geometry lists them)`);
  let items;
  try { items = await resolveItems(app, value, { accept: new Set(['face']), what }); } catch (e) { fail(e.message); }
  const faces = items.filter((i) => i.kind === 'face');
  if (!faces.length) fail(`${what}: no faces`);
  const out = [];
  for (const it of faces) { const r = await app.refFor(it); out.push({ kind: 'face', body: r.body, sig: r.sig, ...(r.nm ? { nm: r.nm } : {}) }); }
  return out;
}
const bodiesOf = (app, v, what, fail) => {
  if (!Array.isArray(v) || !v.length) fail(`${what}: a list of body names`);
  return [...new Set(v.flatMap((b) => { try { return findBodies(app, b); } catch (e) { fail(`${what}: ${e.message}`); } return []; }))];
};
const numIn = (v, what, fail, { min = -Infinity, max = Infinity, above = null } = {}) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${what}: a number`);
  if (above !== null && !(v > above)) fail(`${what}: more than ${above}`);
  if (v < min || v > max) fail(`${what}: ${min} to ${max}`);
  return v;
};

/** The solid-study actions (and the solid side of add_support / add_force / set_grade). Returns the out fields. */
export async function solidAction(api, action, o, fail) {
  const app = api.app, ws = app.simWs;
  const st = D.activeStudy(app.doc.data);
  const out = {};
  const solid = isSolid(st);
  const need = (k, words) => { if (!st || !TAKES[k](st)) fail(`${words} (the active study is ${st ? typeLabel(st) : 'none'}${solid ? '' : ', of frame members'})`); };
  const keep = (label, fn) => app.editState(label, (doc) => fn(D.activeStudy(doc.data)));
  const editId = o.id;
  const put = (list, item, label) => {
    if (editId !== undefined) {
      const f = findItem(st, editId);
      if (!f || f.list !== list) fail(`id: no ${list.replace('shape.', '')} item "${editId}" in the active study`);
      keep(`Edit ${label}`, (s) => replaceItem(s, editId, item));
      out.edited = editId;
    } else keep(`Add ${label}`, (s) => { out.added = addItem(s, list, item).id; });
  };
  switch (action) {
    case 'add_support': {
      need('supports', 'Supports: a thermal study takes none');
      const kind = o.kind ?? 'fixed';
      if (!SUPPORT_KINDS[kind]) fail('kind: fixed, pin or frictionless (a solid study)');
      const item = { kind, faces: await faceRefsOf(app, o.faces, 'faces', fail) };
      if (kind === 'pin') Object.assign(item, { radial: o.radial !== false, axial: o.axial !== false, tangential: !!o.tangential });
      put('supports', item, `${SUPPORT_KINDS[kind]} Support`);
      break;
    }
    case 'add_force': {
      need('loads', 'Force: the active study takes no loads');
      const lb = numIn(o.force_lb, 'force_lb', fail, { above: 0 });
      const dir = o.direction ?? 'down';
      if (!DIRS.includes(dir)) fail(`direction: ${DIRS.join(', ')}`);
      put('loads', { kind: 'force', faces: await faceRefsOf(app, o.faces, 'faces', fail), lb, dir }, 'Force');
      break;
    }
    case 'add_pressure': {
      need('loads', 'Pressure: the active study takes no loads');
      if (!solid) fail('add_pressure: a solid study (a frame study takes add_spread_load)');
      const psi = numIn(o.psi, 'psi', fail);
      if (!psi) fail('psi: not 0');
      put('loads', { kind: 'pressure', faces: await faceRefsOf(app, o.faces, 'faces', fail), psi }, 'Pressure');
      break;
    }
    case 'add_moment': {
      // (0.116.0 m116) a twist on faces of solid bodies, as GENERATIVE's gen_add_load moment
      need('loads', 'Moment: the active study takes no loads');
      if (!solid) fail('add_moment: a solid study (a frame study takes add_force and add_spread_load)');
      const inlb = numIn(o.moment_inlb, 'moment_inlb', fail);
      if (!inlb) fail('moment_inlb: not 0');
      const axis = String(o.axis ?? '+z').toLowerCase();
      if (!MOMENT_AXES[axis]) fail(`axis: one of ${Object.keys(MOMENT_AXES).join(', ')}`);
      put('loads', { kind: 'moment', faces: await faceRefsOf(app, o.faces, 'faces', fail), inlb, axis }, 'Moment');
      break;
    }
    case 'add_thermal': {
      need('thermal', 'add_thermal: a Thermal or Thermal Stress study');
      const kind = o.thermal;
      if (!THERMAL_KINDS[kind]) fail(`thermal: ${Object.keys(THERMAL_KINDS).join(', ')}`);
      const item = { kind };
      if (kind === 'internal') item.bodies = o.bodies !== undefined ? bodiesOf(app, o.bodies, 'bodies', fail) : [];
      else item.faces = await faceRefsOf(app, o.faces, 'faces', fail);
      if (kind === 'temperature') item.F = numIn(o.temperature_f, 'temperature_f', fail, { min: -459.67 });
      if (kind === 'convection') { item.film = numIn(o.film, 'film (BTU/hr·ft²·°F)', fail, { above: 0 }); item.ambient = numIn(o.ambient_f ?? 70, 'ambient_f', fail, { min: -459.67 }); }
      if (kind === 'heat' || kind === 'internal') { item.btu = numIn(o.btu_hr, 'btu_hr', fail); if (!item.btu) fail('btu_hr: not 0'); }
      if (kind === 'radiation') { item.emissivity = numIn(o.emissivity, 'emissivity', fail, { above: 0, max: 1 }); item.ambient = numIn(o.ambient_f ?? 70, 'ambient_f', fail, { min: -459.67 }); }
      put('thermal', item, THERMAL_KINDS[kind]);
      break;
    }
    case 'set_grade': {
      const ids = bodiesOf(app, Array.isArray(o.bodies) ? o.bodies : o.members ?? [o.body], 'bodies', fail);
      const t = String(o.grade ?? '').trim().toLowerCase();
      let key = null;
      if (t && t !== 'as modeled' && t !== 'none') {
        const g = SOLID_GRADES.find((x) => x.key === t) || SOLID_GRADES.find((x) => x.name.toLowerCase() === t) || SOLID_GRADES.find((x) => x.name.toLowerCase().includes(t));
        if (!g) fail(`grade: "${o.grade}" is not one of the materials (for example ASTM A36, Aluminum 6061-T6, Stainless 304)`);
        key = g.key;
      }
      keep(key ? 'Study Material' : 'Study Material As Modeled', (s) => { s.materials ||= {}; for (const id of ids) { if (key) s.materials[id] = key; else delete s.materials[id]; } });
      break;
    }
    case 'set_mesh': {
      if (!solid) fail('set_mesh: a solid study');
      if (o.size !== undefined && o.size !== null && o.size !== 'auto') numIn(o.size, 'size (inches, or "auto")', fail, { above: 0 });
      let refine = null;
      if (o.faces !== undefined) refine = { faces: await faceRefsOf(app, o.faces, 'faces', fail), size: numIn(o.local_size, 'local_size (inches)', fail, { above: 0 }) };
      keep('Mesh Settings', (s) => {
        s.mesh ||= { refine: [] };
        if (o.size !== undefined) s.mesh.size = o.size === null || o.size === 'auto' ? null : o.size;
        if (o.curvature !== undefined) s.mesh.curvature = !!o.curvature;
        if (refine) out.added = addItem(s, 'mesh.refine', refine).id;
      });
      break;
    }
    case 'set_contact': {
      if (!solid) fail('set_contact: a solid study');
      const ids = bodiesOf(app, o.bodies, 'bodies', fail);
      if (ids.length !== 2) fail('bodies: two bodies');
      const kind = o.contact ?? 'separation';
      if (!CONTACT_KINDS[kind]) fail('contact: bonded, separation or sliding');
      const [a, b] = ids.sort();
      keep(`Set ${CONTACT_KINDS[kind]} Contact`, (s) => { s.contacts ||= []; const had = s.contacts.find((c) => c.a === a && c.b === b); if (had) had.kind = kind; else out.added = addItem(s, 'contacts', { a, b, kind }).id; });
      break;
    }
    case 'add_preserve': {
      need('shape', 'add_preserve: a Shape Optimization study');
      const item = o.bodies !== undefined ? { bodies: bodiesOf(app, o.bodies, 'bodies', fail) } : { faces: await faceRefsOf(app, o.faces, 'faces', fail), thick: o.distance === undefined ? 0.25 : numIn(o.distance, 'distance (inches)', fail, { above: 0 }) };
      put('shape.preserve', item, 'Preserve Region');
      break;
    }
    case 'add_obstacle': {
      need('shape', 'add_obstacle: a Shape Optimization study');
      put('shape.obstacles', { bodies: bodiesOf(app, o.bodies, 'bodies', fail) }, 'Obstacle Region');
      break;
    }
    case 'add_symmetry': {
      need('shape', 'add_symmetry: a Shape Optimization study');
      let items;
      try { items = await resolveItems(app, o.plane, { accept: new Set(['plane', 'face']), what: 'plane' }); } catch (e) { fail(e.message); }
      const it = items?.[0];
      if (!it) fail('plane: "XY", "XZ", "YZ", a construction plane, or a flat face');
      const plane = it.kind === 'plane' ? it.ref : { kind: 'face', ref: await app.refFor(it) };
      put('shape.symmetry', { plane }, 'Symmetry Plane');
      break;
    }
    case 'set_study': {
      if (!st) fail('No study: new_study first');
      const type = typeOf(st), patch = {};
      if (o.modes !== undefined) { if (!(type === 'modal' || type === 'buckling')) fail('modes: a vibration or buckling study'); if (!(Number.isInteger(o.modes) && o.modes >= 1 && o.modes <= 30)) fail('modes: 1 to 30'); patch.modes = o.modes; }
      if (o.free !== undefined) { if (type !== 'modal') fail('free: a vibration (modal) study'); patch.free = !!o.free; }
      if (o.ref_f !== undefined) { if (type !== 'thermalStress') fail('ref_f: a thermal stress study'); patch.ref = numIn(o.ref_f, 'ref_f', fail, { min: -459.67 }); }
      if (o.target !== undefined || o.iterations !== undefined) {
        if (type !== 'shape') fail('target / iterations: a Shape Optimization study');
        patch.shape = {};
        if (o.target !== undefined) patch.shape.target = numIn(o.target, 'target (the share of mass kept, 0.05 to 0.95)', fail, { min: 0.05, max: 0.95 });
        if (o.iterations !== undefined) { if (!(Number.isInteger(o.iterations) && o.iterations >= 5 && o.iterations <= 400)) fail('iterations: 5 to 400'); patch.shape.iterations = o.iterations; }
      }
      if (!Object.keys(patch).length) fail('set_study: modes, free, ref_f, target or iterations');
      keep('Study Settings', (s) => { for (const [k, v] of Object.entries(patch)) { if (k === 'shape') { s.shape ||= {}; Object.assign(s.shape, v); } else s[k] = v; } });
      break;
    }
    case 'remove': {
      if (typeof o.id !== 'string' || !findItem(st, o.id)) fail(`No item "${o.id}" in the active study (state lists them)`);
      keep('Delete', (s) => { out.removed = removeSolidItem(s, o.id); });
      break;
    }
    case 'probe': {
      if (!ws.run?.ok || ws.run.kind !== 'solid') fail('probe: solve a solid study first');
      if (!Array.isArray(o.point) || o.point.length !== 3 || !o.point.every(Number.isFinite)) fail('point: [x, y, z] in inches, on the part');
      if (o.result !== undefined) { const k = RESULT_WORDS[o.result]; if (!k || !ws.canShow(k)) fail(`result: one of ${resultsOf(ws.run).map((k2) => Object.keys(RESULT_WORDS).find((w) => RESULT_WORDS[w] === k2)).join(', ')}`); ws.view.setResult(k); ws.refresh(); }
      const p = ws.view.probePoint(o.point);
      if (!p) fail('probe: no result there');
      out.probe = { result: SOLID_RESULTS[ws.view.shown()].label, value: ws.view.shown() === 'deflection' ? sig(p.value) : r3(p.value), text: p.text, at: p.at.map(r3), distance_in: r3(p.distance ?? 0) };
      break;
    }
    case 'compare': {
      const all = app.doc.data.simulation?.studies || [];
      const pick = (ref) => all.find((s) => s.name.toLowerCase() === String(ref ?? '').toLowerCase() || s.id === ref);
      const list = Array.isArray(o.studies) ? o.studies.map(pick) : [];
      if (list.length !== 2 || list.some((s) => !s)) fail('studies: two study names (state lists them)');
      out.compare = [];
      for (const s of list) {
        let run = ws.runs.get(s.id);
        if (!run?.ok) run = s.id === D.activeStudy(app.doc.data)?.id ? await ws.solve() : await ws.solveStudy(s, { show: false });
        out.compare.push({ study: s.name, type: TYPE_OUT[typeOf(s)], facts: runFacts(run?.ok ? run : null) });
      }
      break;
    }
    case 'export_shape': {
      if (!ws.run?.ok || !ws.run.shape) fail('export_shape: solve a Shape Optimization study first');
      if (typeof o.path !== 'string' || !/\.stl$/i.test(o.path.trim())) fail('path: where to save the shape, a .stl');
      try { out.saved = await exportShape(app, o.path.trim(), { overwrite: o.overwrite === true }); } catch (e) { fail(`Export failed: ${e.message || e}`); }
      break;
    }
    // --- 0.116.0 m116 --- the shape a mesh body of the design (Promote to Mesh Body)
    case 'promote_mesh': {
      if (!ws.run?.ok || !ws.run.shape) fail('promote_mesh: solve a Shape Optimization study first');
      try { const r = await promoteMesh(app, { name: typeof o.name === 'string' ? o.name : null }); out.mesh_body = r.body; out.feature = app.doc.feature(r.feature)?.name || r.feature; } catch (e) { fail(`Promote failed: ${e.message || e}`); }
      break;
    }
    default: fail(`action ${action} is not for this study`);
  }
  return out;
}

/** What a study of the new kinds holds, and its last results (simReport's own part). */
export function studyState(app, st) {
  const ws = app.simWs;
  const name = (id) => bodyName(app, id);
  const out = { type: TYPE_OUT[typeOf(st)], model: isSolid(st) ? 'solid' : 'frame' };
  if (isSolid(st)) {
    const lists = { supports: 'supports', loads: 'loads', thermal: 'thermal', contacts: 'contacts', 'mesh.refine': 'mesh_refine', 'shape.preserve': 'preserve', 'shape.obstacles': 'obstacles', 'shape.symmetry': 'symmetry' };
    out.bodies = studyBodies(app, st).map((id) => ({ name: name(id), material: solidGrade(app, st, id)?.name }));
    for (const [l, k] of Object.entries(lists)) {
      const arr = l.split('.').reduce((o, x) => o?.[x], st) || [];
      if (arr.length) out[k] = arr.map((it) => ({ id: it.id, text: itemWords(it, l, name) }));
    }
    out.own_weight = !!st.selfWeight;
    out.mesh = { size_in: st.mesh?.size ?? 'auto', curvature: st.mesh?.curvature !== false };
    if (st.shape) out.shape = { target: st.shape.target, iterations: st.shape.iterations };
    if (typeOf(st) === 'thermalStress') out.ref_f = st.ref ?? 70;
  }
  if (st.modes !== undefined) out.modes_asked = st.modes;
  if (st.free !== undefined) out.free = !!st.free;
  const run = ws.runs.get(st.id);
  if (run?.ok) {
    const res = { stale: run.key !== ws.keyOf(st), showing: SOLID_RESULTS[ws.view.shown()]?.label };
    if (run.modes) res.modes = run.modes.map((m, i) => (m.hz !== undefined ? { mode: i + 1, hz: r3(m.hz), ...(m.participation ? { mass_share_xyz: m.participation.map(r3) } : {}) } : { mode: i + 1, load_multiplier: r3(m.factor) }));
    if (run.note) res.note = run.note;
    const s = run.summary || {};
    const pick = { leastSf: 'least_safety_factor', maxVm: 'max_stress_psi', maxMove: 'max_displacement_in', minT: 'min_temperature_f', maxT: 'max_temperature_f', maxFlux: 'max_heat_flux_btu_hr_ft2', weight: 'weight_lb', massShare: 'mass_kept', target: 'mass_target', compliance: 'compliance', iterations: 'steps', converged: 'settled', shapeVolume: 'shape_volume_in3', lowest: 'lowest_load_multiplier' };
    for (const [k, w] of Object.entries(pick)) if (s[k] !== undefined && s[k] !== null) res[w] = typeof s[k] === 'number' ? (k === 'maxMove' ? sig(s[k]) : r3(s[k])) : s[k];
    if (s.maxAt) res.max_stress_at = s.maxAt.map(r3);
    if (s.sfAt) res.least_safety_factor_at = s.sfAt.map(r3);
    if (run.mesh?.info) res.mesh = { elements: run.mesh.info.elements, nodes: run.mesh.info.nodes, size_in: r3(run.mesh.info.size), seconds: r3(run.mesh.info.seconds) };
    res.solve_seconds = r3(run.solveSeconds ?? run.seconds);
    if (run.lost) res.faces_lost = run.lost;
    res.results = resultsOf(run).map((k) => Object.keys(RESULT_WORDS).find((w) => RESULT_WORDS[w] === k));
    out.solved = res;
  }
  return out;
}

export { RESULT_WORDS, TYPE_OUT };
