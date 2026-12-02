// The AI control's part of GENERATIVE DESIGN (0.113.0 c117g), as actions of the simulation tool: a generative study made
// and set up (preserve and obstacle geometry, a starting shape, symmetry, load cases with their constraints and loads,
// the objective, materials, manufacturing methods, settings), generated (every material with every method, two at a
// time), its outcomes listed with their numbers, and one exported. api.simulation hands these actions over.
import { activeGen, newGenStudy, activeCase, newCase, findCaseItem, removeCaseItem, newId, methodWords, objectiveWords, genProblem, combos } from '../gen/study.js';
import { METHODS, DIRS } from '../sim/topo/mfg.js';
import { RESOLUTIONS, outcomeWarnings } from '../sim/topo/generative.js';
import { sig } from '../sim/results.js';
import { SOLID_GRADES, gradeRow } from '../sim/solidRun.js';
import { itemWords, SUPPORT_KINDS } from '../sim/solidStudy.js';
import { resolveItems, findBodies } from './refs.js';
import { bodyName } from '../fab/run.js';
import { exportOutcome, exportKinds, EXPORT_AS } from '../gen/export.js';
import { outcomeName } from '../gen/workspace.js';

export const GEN117_ACTIONS = ['gen_state', 'gen_open', 'gen_new_study', 'gen_set', 'gen_case', 'gen_add_constraint', 'gen_add_load', 'gen_remove', 'gen_generate', 'gen_outcomes', 'gen_export'];
const r3 = (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null);
const METHOD_WORDS = { unrestricted: 'unrestricted', additive: 'additive', mill25: 'mill_2_5_axis', mill3: 'mill_3_axis', cut2: 'cut_2_axis' };
const METHOD_IN = Object.fromEntries(Object.entries(METHOD_WORDS).map(([k, v]) => [v, k]));
const EXPORT_IN = { solid: 'solid', mesh: 'mesh', stl: 'stl', sketch: 'sketch', dxf: 'dxf' };

async function faceRefs(app, value, what, fail) {
  if (value === undefined) fail(`${what}: the faces, as {"body": ..., "face": ...} references (find_geometry lists them)`);
  let items;
  try { items = await resolveItems(app, value, { accept: new Set(['face']), what }); } catch (e) { fail(e.message); }
  const faces = items.filter((i) => i.kind === 'face');
  if (!faces.length) fail(`${what}: no faces`);
  const out = [];
  for (const it of faces) { const r = await app.refFor(it); out.push({ kind: 'face', body: r.body, sig: r.sig, ...(r.nm ? { nm: r.nm } : {}) }); }
  return out;
}
/** Faces on an obstacle body are refused: the outcome stays out of an obstacle, so nothing there holds or loads it. */
function onObstacle(app, st, faces, what, who, fail) {
  const obs = new Set(st?.obstacles || []);
  const hit = faces.find((f) => obs.has(f.body));
  if (hit) fail(`${what}: ${bodyName(app, hit.body)} is Obstacle Geometry: the outcome stays out of it, so ${who.toLowerCase()} cannot go on its faces. Put it on a Preserve Geometry face`);
}
const bodiesOf = (app, v, what, fail) => {
  if (!Array.isArray(v)) fail(`${what}: a list of body names`);
  return [...new Set(v.flatMap((b) => { try { return findBodies(app, b); } catch (e) { fail(`${what}: ${e.message}`); } return []; }))];
};
const num = (v, what, fail, { min = -Infinity, max = Infinity, above = null } = {}) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${what}: a number`);
  if (above !== null && !(v > above)) fail(`${what}: more than ${above}`);
  if (v < min || v > max) fail(`${what}: ${min} to ${max}`);
  return v;
};
const gradeOf = (word, fail) => {
  const k = String(word || '').trim().toLowerCase();
  const g = SOLID_GRADES.find((x) => x.key.toLowerCase() === k || x.name.toLowerCase() === k) || SOLID_GRADES.find((x) => x.name.toLowerCase().includes(k));
  if (!g) fail(`materials: "${word}" is not a material of the list (ASTM A36, Aluminum 6061-T6, Stainless 304...)`);
  return g.key;
};

/** A manufacturing method from the AI's words: {method, direction, tool_directions, overhang_deg, tool_diameter, thickness}. */
function methodOf(m, fail) {
  const kind = METHOD_IN[String(m.method || '').toLowerCase()] || (METHODS[m.method] ? m.method : null);
  if (!kind) fail(`methods: method is one of ${Object.values(METHOD_WORDS).join(', ')}`);
  const dir = (d, what) => { const x = String(d ?? '+z').toLowerCase(); if (!DIRS.includes(x)) fail(`${what}: one of ${DIRS.join(', ')}`); return x; };
  const out = { id: newId('mm'), kind };
  if (kind === 'additive' || kind === 'cut2') out.dir = dir(m.direction, 'direction');
  if (kind === 'additive') out.overhang = m.overhang_deg !== undefined ? num(m.overhang_deg, 'overhang_deg', fail, { min: 20, max: 80 }) : 45;
  if (kind === 'mill25' || kind === 'mill3') {
    out.dirs = (m.tool_directions?.length ? m.tool_directions : ['+z']).map((d) => dir(d, 'tool_directions'));
    out.tool = m.tool_diameter !== undefined ? num(m.tool_diameter, 'tool_diameter', fail, { above: 0 }) : 0.25;
  }
  if (kind === 'cut2') out.thickness = num(m.thickness, 'thickness (the plate, inches)', fail, { above: 0 });
  return out;
}

/** The study in words and numbers (gen_state, and after every change). */
export function genState(app) {
  const st = activeGen(app.doc.data), studies = app.doc.data.generative?.studies || [];
  if (!st) return { generative: { studies: [], note: 'No generative study: gen_new_study makes one' } };
  const nameOf = (id) => bodyName(app, id);
  const ws = app.genWs;
  return {
    generative: {
      studies: studies.map((s) => s.name), active: st.name,
      preserve: (st.preserve || []).map(nameOf), obstacles: (st.obstacles || []).map(nameOf), obstacle_offset_in: st.offset || 0, starting_shape: st.start ? nameOf(st.start) : null,
      symmetry: (st.symmetry || []).map((s) => itemWords(s, 'shape.symmetry', nameOf)),
      load_cases: (st.cases || []).map((cs) => ({
        name: cs.name, active: cs.id === st.activeCase, gravity: !!cs.gravity,
        constraints: (cs.supports || []).map((it) => ({ id: it.id, words: itemWords(it, 'supports', nameOf) })),
        loads: (cs.loads || []).map((it) => ({ id: it.id, words: it.kind === 'moment' ? `Moment ${r3(it.inlb)} in·lb about ${String(it.axis).toUpperCase()} on ${it.faces.length} face${it.faces.length === 1 ? '' : 's'}` : itemWords(it, 'loads', nameOf) })),
      })),
      objective: objectiveWords(st), materials: (st.materials || []).map((k) => gradeRow(k)?.name || k),
      methods: (st.methods || []).map((m) => methodWords(m)), resolution: st.resolution || 'medium', iterations: st.iterations || 40,
      outcomes_to_make: combos(st).length, ready: genProblem(st) || 'ready to generate', outcomes: (st.outcomes || []).length,
      running: ws?.running ? [...ws.runs.values()].map((r) => ({ outcome: r.label, status: r.status, step: r.it ?? null })) : null,
    },
  };
}

/** (c1181s) An outcome's warnings for the AI: yields / mass_target_missed and every warning in words. */
function warningFacts(n, st) {
  const w = outcomeWarnings(n, st?.objective);
  const out = {};
  for (const x of w) out[x.key === 'yields' ? 'yields' : 'mass_target_missed'] = x.words;
  const all = [...(n.failed ? [`failed: ${n.failed}`] : []), ...w.map((x) => x.words), ...(n.targetMissed ? [`target SF not reached: ${n.targetMissed}`] : [])];
  if (all.length) out.warnings = all;
  return out;
}

/** An outcome's numbers for the AI. */
export function outcomeFacts(rec, st, app = null) {
  const n = rec.numbers || {};
  const m = st?.methods?.find((x) => x.id === rec.method);
  return {
    outcome: rec.name || outcomeName(rec), id: rec.id, material: gradeRow(rec.material)?.name || rec.material, method: m ? methodWords(m) : METHODS[rec.kind]?.label,
    mass_lb: r3(n.mass), safety_factor: r3(n.leastSf), max_stress_psi: n.maxVm ? Math.round(n.maxVm) : null, displacement_in: n.maxMove !== undefined && n.maxMove !== null ? sig(n.maxMove) : null,
    worst_load_case: n.worstCase || null, estimated: !!n.estimated, solve_seconds: rec.seconds, steps: rec.iterations,
    made_for_method: rec.check?.ok !== false, export_as: app ? exportKinds(app, rec) : null, // (0.118: gen_generate said null)
    // (0.116.0 m116) a failed outcome (came apart: no numbers), why the safety factor asked was not reached, the check's mesh
    ...(n.failed ? { failed: n.failed } : {}), ...(n.joined?.length ? { joined_by_added_member: n.joined } : {}), ...(n.targetMissed ? { target_not_reached: n.targetMissed } : {}),
    // (c1181s) an outcome that yields (SF under 1) or came out off its mass target, said: warnings lists them all
    ...warningFacts(n, st),
    ...(n.checkSize > 0 ? { checked_on_element_size_in: r3(n.checkSize), ...(n.coarse ? { safety_factor_on_coarser_mesh: r3(n.coarse.leastSf), coarser_element_size_in: r3(n.coarse.size) } : {}) } : {}),
  };
}

export async function genAction(api, action, o, fail) {
  const app = api.app, ws = app.genWs;
  if (!ws) fail('The GENERATIVE DESIGN workspace is not loaded');
  if (action === 'gen_state') { await api.settle(); return genState(app); }
  await api.prepare({ design: false });
  if (app.workspace !== 'generative') await app.setWorkspace('generative');
  const keep = (label, fn) => app.editState(label, (doc) => fn(activeGen(doc.data) || newGenStudy(doc.data)));
  const out = {};
  const st = () => activeGen(app.doc.data);
  switch (action) {
    case 'gen_open': break;
    case 'gen_new_study': {
      if (ws.running) fail('A generation is running: wait for it');
      app.editState('New Generative Study', (doc) => newGenStudy(doc.data, o.name ? String(o.name) : null));
      break;
    }
    case 'gen_set': {
      if (ws.running) fail('A generation is running: wait for it');
      const patch = {};
      if (o.preserve !== undefined) patch.preserve = bodiesOf(app, o.preserve, 'preserve', fail);
      if (o.obstacles !== undefined) patch.obstacles = bodiesOf(app, o.obstacles, 'obstacles', fail);
      if (o.starting_shape !== undefined) patch.start = o.starting_shape ? bodiesOf(app, [o.starting_shape], 'starting_shape', fail)[0] : null;
      if (o.obstacle_offset !== undefined) patch.offset = num(o.obstacle_offset, 'obstacle_offset', fail, { min: 0 });
      if (patch.preserve && patch.obstacles && patch.preserve.some((id) => patch.obstacles.includes(id))) fail('preserve and obstacles: a body is one or the other');
      // --- 0.116.0 m116 --- a body the study already has in the other role is refused as the dialogs refuse it
      {
        const cur = st() || {};
        const pres = patch.preserve || cur.preserve || [], obs = patch.obstacles || cur.obstacles || [];
        const both = pres.find((id) => obs.includes(id));
        if (both) fail(`${patch.obstacles ? 'obstacles' : 'preserve'}: ${bodyName(app, both)} is ${patch.obstacles ? 'Preserve' : 'Obstacle'} Geometry already: take it out there first (a body is one or the other)`);
        const start = patch.start !== undefined ? patch.start : cur.start;
        if (start && (pres.includes(start) || obs.includes(start))) fail(`starting_shape: ${bodyName(app, start)} is ${pres.includes(start) ? 'Preserve' : 'Obstacle'} Geometry: the starting shape is a body of its own`);
      }
      let sym = null;
      if (o.plane !== undefined) {
        let items;
        try { items = await resolveItems(app, o.plane, { accept: new Set(['plane', 'face']), what: 'plane' }); } catch (e) { fail(e.message); }
        const it = items[0];
        if (!it) fail('plane: "XY", "XZ", "YZ", a construction plane or a flat face');
        sym = it.kind === 'plane' ? it.ref : { kind: 'face', ref: await app.refFor(it) };
      }
      if (o.objective !== undefined) {
        const k = { minimize_mass: 'minMass', maximize_stiffness: 'maxStiffness' }[o.objective];
        if (!k) fail('objective: minimize_mass or maximize_stiffness');
        patch.objective = k === 'minMass' ? { kind: k, sf: o.safety_factor !== undefined ? num(o.safety_factor, 'safety_factor', fail, { min: 1, max: 20 }) : 2 } : { kind: k, mass: num(o.mass_lb, 'mass_lb (the mass target, lb)', fail, { above: 0 }) };
      } else if (o.safety_factor !== undefined) patch.objective = { kind: 'minMass', sf: num(o.safety_factor, 'safety_factor', fail, { min: 1, max: 20 }) };
      else if (o.mass_lb !== undefined) patch.objective = { kind: 'maxStiffness', mass: num(o.mass_lb, 'mass_lb', fail, { above: 0 }) };
      if (o.displacement_in !== undefined) patch.disp = o.displacement_in === null || o.displacement_in === 0 ? null : num(o.displacement_in, 'displacement_in', fail, { above: 0 });
      if (o.materials !== undefined) { if (!Array.isArray(o.materials) || !o.materials.length || o.materials.length > 4) fail('materials: 1 to 4 material names'); patch.materials = [...new Set(o.materials.map((m) => gradeOf(m, fail)))]; }
      if (o.methods !== undefined) { if (!Array.isArray(o.methods) || !o.methods.length) fail('methods: a list of {method, ...}'); patch.methods = o.methods.map((m) => methodOf(m, fail)); }
      if (o.resolution !== undefined) { if (!RESOLUTIONS[o.resolution]) fail('resolution: coarse, medium or fine'); patch.resolution = o.resolution; }
      if (o.iterations !== undefined) { if (!(Number.isInteger(o.iterations) && o.iterations >= 5 && o.iterations <= 200)) fail('iterations: 5 to 200'); patch.iterations = o.iterations; }
      if (!Object.keys(patch).length && !sym) fail('gen_set: give preserve, obstacles, starting_shape, obstacle_offset, plane, objective (+ safety_factor / mass_lb), displacement_in, materials, methods, resolution or iterations');
      keep('Generative Study Settings', (s) => {
        Object.assign(s, patch);
        if (sym) (s.symmetry ||= []).push({ id: newId('sy'), plane: sym });
      });
      break;
    }
    case 'gen_case': {
      const s = st();
      if (o.case !== undefined && o.new !== true) {
        const cs = s?.cases.find((c) => c.name.toLowerCase() === String(o.case).toLowerCase());
        if (!cs) fail(`case: no load case "${o.case}" (gen_state lists them)`);
        keep('Activate Load Case', (x) => { x.activeCase = cs.id; const c = x.cases.find((y) => y.id === cs.id); if (o.gravity !== undefined) c.gravity = !!o.gravity; if (o.name) c.name = String(o.name); });
      } else {
        keep('New Load Case', (x) => { const c = newCase(x, o.name ? String(o.name) : (o.case ? String(o.case) : null)); if (o.gravity !== undefined) c.gravity = !!o.gravity; });
      }
      break;
    }
    case 'gen_add_constraint': {
      const kind = o.kind || 'fixed';
      if (!SUPPORT_KINDS[kind]) fail('kind: fixed, pin or frictionless');
      const faces = await faceRefs(app, o.faces, 'faces', fail);
      onObstacle(app, st(), faces, 'faces', 'A constraint', fail);
      const item = { id: newId('sup'), kind, faces, ...(kind === 'pin' ? { radial: o.radial !== false, axial: o.axial !== false, tangential: !!o.tangential } : {}) };
      keep(`Add ${SUPPORT_KINDS[kind]} Constraint`, (s) => { const cs = activeCase(s) || newCase(s); cs.supports.push(item); });
      out.added = item.id;
      break;
    }
    case 'gen_add_load': {
      const load = o.load || 'force';
      const faces = await faceRefs(app, o.faces, 'faces', fail);
      onObstacle(app, st(), faces, 'faces', 'A load', fail);
      let item;
      if (load === 'force') {
        const dir = String(o.direction || 'down').toLowerCase();
        if (!['normal', 'down', 'up', '+x', '-x', '+y', '-y'].includes(dir)) fail('direction: normal, down, up, +x, -x, +y or -y');
        item = { kind: 'force', faces, lb: num(o.force_lb, 'force_lb', fail, { above: 0 }), dir };
      } else if (load === 'pressure') item = { kind: 'pressure', faces, psi: num(o.psi, 'psi', fail) };
      else if (load === 'moment') {
        const axis = String(o.axis || '+z').toLowerCase();
        if (!DIRS.includes(axis)) fail(`axis: one of ${DIRS.join(', ')}`);
        item = { kind: 'moment', faces, inlb: num(o.moment_inlb, 'moment_inlb', fail), axis };
      } else fail('load: force, pressure or moment');
      item.id = newId('lo');
      keep(`Add ${load[0].toUpperCase()}${load.slice(1)}`, (s) => { const cs = activeCase(s) || newCase(s); cs.loads.push(item); });
      out.added = item.id;
      break;
    }
    case 'gen_remove': {
      if (!o.id) fail('id: a constraint\'s or a load\'s id (gen_state lists them)');
      if (!findCaseItem(st(), o.id)) fail(`id: no constraint or load "${o.id}"`);
      keep('Delete', (s) => removeCaseItem(s, o.id));
      break;
    }
    case 'gen_generate': {
      const p = genProblem(st());
      if (p) fail(p);
      const recs = await ws.generate({ quiet: true });
      const failed = [...ws.runs.values()].filter((r) => r.status === 'failed').map((r) => ({ outcome: r.label, error: r.error }));
      out.made = recs.length;
      if (failed.length) out.failed = failed;
      out.outcomes = recs.map((r) => outcomeFacts(r, st(), app));
      return { ...out, note: 'Outcomes are kept with the design. The numbers are each outcome\'s shape studied again by static stress in every load case.' };
    }
    case 'gen_outcomes': {
      const s = st();
      const recs = s?.outcomes || [];
      if (o.outcome !== undefined) {
        const rec = findOutcome(s, o.outcome, fail);
        await ws.show(rec, o.step ?? null);
        return { shown: outcomeFacts(rec, s, app), steps: rec.iterations, export_as: exportKinds(app, rec) };
      }
      return { outcomes: recs.map((r) => outcomeFacts(r, s, app)) };
    }
    case 'gen_export': {
      const s = st();
      const rec = findOutcome(s, o.outcome, fail);
      const as = EXPORT_IN[o.as || 'solid'];
      if (!as) fail(`as: ${Object.keys(EXPORT_IN).join(', ')}`);
      if (!exportKinds(app, rec).includes(as)) fail(`as: ${EXPORT_AS[as]} is not offered for this outcome (it takes ${exportKinds(app, rec).join(', ')})`);
      if ((as === 'stl' || as === 'dxf') && !o.path) fail('path: the file to write (an absolute path on this PC)');
      let r;
      try { r = await exportOutcome(app, rec, as, { name: o.name, path: o.path, overwrite: !!o.overwrite }); } catch (e) { fail(e.message); }
      await api.settle();
      return { exported: rec.name || outcomeName(rec), as, ...r };
    }
    default: fail(`action: ${action}`);
  }
  await api.settle();
  return { ...out, ...genState(app) };
}

function findOutcome(st, ref, fail) {
  const recs = st?.outcomes || [];
  if (!recs.length) fail('No outcomes yet: gen_generate makes them');
  if (ref === undefined) fail('outcome: an outcome\'s id or name (gen_outcomes lists them), or its number (1 = the first)');
  if (Number.isInteger(ref)) { const r = recs[ref - 1]; if (!r) fail(`outcome: 1 to ${recs.length}`); return r; }
  const k = String(ref).toLowerCase();
  const r = recs.find((x) => x.id === ref || (x.name || outcomeName(x)).toLowerCase() === k);
  if (!r) fail(`outcome: no outcome "${ref}" (gen_outcomes lists them)`);
  return r;
}
