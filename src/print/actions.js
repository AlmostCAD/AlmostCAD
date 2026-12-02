// (c120m) PRINT's actions, shared by its commands, its panel and the AI's `print` tool: the parts' triangles from the
// design (millimeters; a solid is tessellated finely, a mesh body is taken as it is), placed on the bed by their turn
// and spot; Add Parts, the orientation (by hand or the automatic pick), Arrange (the CUT nester packing the parts'
// footprints on as many plates as they need), Slice, the checks, Split for Bed, Export G-code and the 3MF project.
// Every change to the design's print setup is one undo step (doc.js editPrint).
import { host } from '../io/host.js';
import { safeName } from '../fab/package.js';
import { uid } from '../core/events.js';
import { printOf, editPrint, printerOf, materialOf, settingsProblem } from './doc.js';
import { placeMesh, autoOrient, footprint, plateChecks, mul3, rotAxis, I3, hullsOverlap } from './orient.js';
import { sliceAsync, slicePlate, sliceNumbers } from './slicer.js';
import { writeGcode } from './gcode.js';
import { inchOf } from './units.js';
import { write3mfProject } from './project3mf.js';
import { nest } from '../cut/nest.js';
import { weld } from '../mesh/core.js';
import { normalizePart, placePart, partBox } from '../cut/geom.js';
import { mmAndIn, lenWords, areaWords } from './units.js';

const MM = 25.4;
const fail = (m) => { throw Object.assign(new Error(m), { userInput: true }); };

// ------------------------------------------------------------------ the parts' triangles
const cache = new Map(); // body id -> { tick, mesh (mm, as in the design) }
let tick = 0;
/** Forget the triangles (the design changed). */
export function designChanged() { tick++; }

/** The bodies' triangles in millimeters, as they are in the design. */
export async function bodyMeshes(app, ids) {
  const want = ids.filter((id) => cache.get(id)?.tick !== tick);
  if (want.length) {
    const r = await app.kernel.call('exportMeshes', { index: app.doc.marker - 1, ids: want, tolerance: 0.002, angularTolerance: (8 * Math.PI) / 180 });
    for (const m of r.meshes || []) {
      const pos = new Float32Array(m.pos.length);
      for (let i = 0; i < pos.length; i++) pos[i] = m.pos[i] * MM;
      // a solid's triangles come face by face: welded, so the part is one closed mesh as the slicer needs
      const mesh = app.vp.bodies.get(m.id)?.kind === 'mesh' ? { pos, idx: m.idx } : weld({ pos, idx: m.idx }, 1e-4).mesh;
      cache.set(m.id, { tick, mesh });
    }
  }
  return new Map(ids.filter((id) => cache.has(id)).map((id) => [id, cache.get(id).mesh]));
}

const bodyName = (app, id) => app.doc.bodyState?.(id)?.name || app.vp.bodies.get(id)?.name || id;

/** The parts of a plate (default the one shown) placed on the bed: [{ id, body, name, mesh, placed, R, x, y, plate }]. */
export async function plateParts(app, plate = null) {
  const P = printOf(app.doc.data);
  const k = plate ?? P.current;
  const list = P.parts.filter((p) => p.plate === k && app.vp.bodies.has(p.body));
  const meshes = await bodyMeshes(app, list.map((p) => p.body));
  return list.filter((p) => meshes.has(p.body)).map((p) => ({ ...p, name: p.name || bodyName(app, p.body), mesh: meshes.get(p.body), placed: placeMesh(meshes.get(p.body), p.R, p.x, p.y) }));
}
/** The parts whose bodies are gone from the design (deleted, or the timeline rolled back past them). */
export function missingParts(app) { return printOf(app.doc.data).parts.filter((p) => !app.vp.bodies.has(p.body)); }

// ------------------------------------------------------------------ parts on the plate
/** Add bodies to the plate shown (each once), then Arrange. -> the parts added. */
export async function addParts(app, bodyIds, { arrangeAfter = true } = {}) {
  const P = printOf(app.doc.data);
  const have = new Set(P.parts.map((p) => p.body));
  const ids = [...new Set(bodyIds)].filter((id) => app.vp.bodies.has(id) && !have.has(id));
  if (!ids.length) fail(bodyIds.length ? 'Those bodies are on the plates already' : 'Select bodies to print');
  const printer = printerOf(app);
  const added = ids.map((body) => ({ id: uid('pp'), body, R: I3.slice(), x: printer.bed[0] / 2, y: printer.bed[1] / 2, plate: P.current }));
  // added and arranged in one step
  const r = arrangeAfter ? await arrange(app, { dry: true, base: { ...P, parts: [...P.parts, ...added] } }) : null;
  editPrint(app, ids.length === 1 ? `Add ${bodyName(app, ids[0])} to the plate` : `Add ${ids.length} parts to the plate`, (p) => {
    if (r) { p.parts = r.parts; p.plates = r.plates; p.settings = r.settings; } else p.parts.push(...added);
  });
  added.tooBig = r?.left || [];
  return added;
}
export function removeParts(app, partIds) {
  const P = printOf(app.doc.data);
  const gone = P.parts.filter((p) => partIds.includes(p.id) || partIds.includes(p.body));
  if (!gone.length) fail('No such part on the plates');
  editPrint(app, gone.length === 1 ? `Remove ${bodyName(app, gone[0].body)} from the plate` : `Remove ${gone.length} parts from the plate`, (p) => { p.parts = p.parts.filter((q) => !gone.includes(P.parts.find((g) => g.id === q.id)) && !gone.some((g) => g.id === q.id)); });
}
/** Where a part's footprint lies with its turn R at (x, y): [x0, y0, x1, y1] mm. */
function footBox(mesh, R, x, y) {
  const m = placeMesh(mesh, R, x, y);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < m.pos.length; i += 3) { const a = m.pos[i], b = m.pos[i + 1]; if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < y0) y0 = b; if (b > y1) y1 = b; }
  return [x0, y0, x1, y1];
}
/** (x, y) moved the least so the footprint lies inside the bed less `margin` (centred where it is bigger than that). */
function onBed(box, x, y, bed, margin) {
  const fit = (lo, hi, v, size) => {
    const w = hi - lo;
    if (w > size - 2 * margin) return v + (size / 2 - (lo + hi) / 2);
    if (lo < margin) return v + (margin - lo);
    if (hi > size - margin) return v - (hi - (size - margin));
    return v;
  };
  return [fit(box[0], box[2], x, bed[0]), fit(box[1], box[3], y, bed[1])];
}
const r1 = (v) => Math.round(v * 10) / 10;

/**
 * A part moved on the bed (its footprint's middle to x, y, mm) or turned about Z by `turn` degrees. A move that would
 * leave it hanging off the bed is refused in words (`keepOn`: moved back onto the bed instead, as a drag).
 */
export async function movePart(app, partId, { x = null, y = null, turn = 0, label = null, keepOn = false } = {}) {
  const P = printOf(app.doc.data);
  const q0 = P.parts.find((r) => r.id === partId);
  if (!q0) fail('No such part on the plates');
  const printer = printerOf(app);
  let nx = x ?? q0.x, ny = y ?? q0.y;
  const R = turn ? mul3(rotAxis('z', turn), q0.R) : q0.R;
  const mesh = (await bodyMeshes(app, [q0.body])).get(q0.body);
  if (mesh) {
    const b = footBox(mesh, R, nx, ny);
    const off = b[0] < -1e-3 || b[1] < -1e-3 || b[2] > printer.bed[0] + 1e-3 || b[3] > printer.bed[1] + 1e-3;
    const tooBig = b[2] - b[0] > printer.bed[0] || b[3] - b[1] > printer.bed[1];
    if (off && !tooBig) {
      if (!keepOn) fail(`${bodyName(app, q0.body)} at x ${r1(nx)} mm, y ${r1(ny)} mm would hang off the bed (${printer.bed[0]} x ${printer.bed[1]} mm; its footprint ${r1(b[0])} to ${r1(b[2])} by ${r1(b[1])} to ${r1(b[3])} mm): x from ${r1(nx - b[0])} to ${r1(nx + printer.bed[0] - b[2])} mm, y from ${r1(ny - b[1])} to ${r1(ny + printer.bed[1] - b[3])} mm keeps it on`);
      [nx, ny] = onBed(b, nx, ny, printer.bed, 0);
    }
  }
  editPrint(app, label || 'Move part on the plate', (p) => {
    const q = p.parts.find((r) => r.id === partId);
    q.x = r1(nx); q.y = r1(ny); q.R = R;
  });
}

/**
 * (0.118.0) How far past a part's footprint the first layer reaches (mm): the brim's width, or the skirt's distance and
 * loops, and a line more. A part nearer the bed's edge than this would have its brim or skirt printed off the bed.
 */
export function adhesionReach(S, printer) {
  const { w } = sliceNumbers(S, printer);
  if (S.adhesion === 'brim') return Math.round(((S.brimWidth || 6) + w) * 10) / 10;
  if (S.adhesion === 'skirt') return Math.round(((S.skirtDistance || 4) + (S.skirtLoops || 1) * w + w) * 10) / 10;
  return 0;
}
/** The edge margin parts are kept inside: the one asked, or more where the brim or skirt needs it. */
export const edgeUsed = (S, printer, asked = S.edge ?? 0) => Math.max(asked, adhesionReach(S, printer));

/**
 * The parts just turned stood back on the bed (a turn changes the footprint round its middle, so a part near the edge
 * would hang off): each moved the least that puts it inside the bed's edge margin; when that leaves parts overlapping,
 * the plate is arranged. Works on `next` (a copy of the print setup) before it becomes one undo step.
 */
async function seatTurned(app, next, ids) {
  const printer = printerOf(app);
  const margin = edgeUsed(next.settings, printer);
  const plateOf = new Set(next.parts.filter((p) => ids.includes(p.id)).map((p) => p.plate));
  const meshes = await bodyMeshes(app, next.parts.filter((p) => plateOf.has(p.plate)).map((p) => p.body));
  for (const q of next.parts) {
    if (!ids.includes(q.id) || !meshes.has(q.body)) continue;
    [q.x, q.y] = onBed(footBox(meshes.get(q.body), q.R, q.x, q.y), q.x, q.y, printer.bed, margin).map(r1);
  }
  for (const k of plateOf) {
    const on = next.parts.filter((p) => p.plate === k && meshes.has(p.body));
    const hulls = on.map((p) => footprint(placeMesh(meshes.get(p.body), p.R, p.x, p.y)));
    let clash = false;
    for (let i = 0; i < hulls.length && !clash; i++) for (let j = i + 1; j < hulls.length && !clash; j++) clash = hullsOverlap(hulls[i], hulls[j]);
    if (clash) {
      // packed as turned (no turn of Arrange's own: the person's turn stays)
      const r = await arrange(app, { dry: true, all: false, step: 360, base: { ...next, current: k } });
      next.parts = r.parts;
    }
  }
  return next;
}

// ------------------------------------------------------------------ orientation
/** The automatic pick for the parts (default every part on the plate shown). -> [{ part, best, ranked }]. */
export async function orientAuto(app, { parts = null, prefer = 'support', apply = true } = {}) {
  const P = printOf(app.doc.data);
  const list = (parts ? P.parts.filter((p) => parts.includes(p.id) || parts.includes(p.body)) : P.parts.filter((p) => p.plate === P.current)).filter((p) => app.vp.bodies.has(p.body));
  if (!list.length) fail('No parts to orient: add parts first');
  const meshes = await bodyMeshes(app, list.map((p) => p.body));
  const out = list.map((p) => { const ranked = autoOrient(meshes.get(p.body), { angle: P.settings.supportAngle, prefer }); return { part: p, best: ranked[0], ranked: ranked.slice(0, 5) }; });
  if (apply) {
    const parts = await turnedParts(app, out.map((o) => ({ id: o.part.id, R: o.best.R })));
    editPrint(app, out.length === 1 ? `Orient ${bodyName(app, out[0].part.body)}` : `Orient ${out.length} parts`, (p) => { p.parts = parts; });
  }
  return out;
}
/** The plate's parts with some turned (turns: [{ id, R }]) and stood back on the bed: what a turn leaves (a preview). */
export async function turnedParts(app, turns) {
  const next = JSON.parse(JSON.stringify(printOf(app.doc.data)));
  for (const t of turns) { const q = next.parts.find((r) => r.id === t.id); if (q) q.R = t.R.slice(); }
  await seatTurned(app, next, turns.map((t) => t.id));
  return next.parts;
}
/** Parts turned by R (from the part as in the design), stood back on the bed: one undo step. */
export async function setTurn(app, partIds, R, label = 'Orient part') {
  const parts = await turnedParts(app, partIds.map((id) => ({ id, R })));
  editPrint(app, label, (p) => { p.parts = parts; });
  return parts;
}

// ------------------------------------------------------------------ arrange
/**
 * The parts packed on plates: their footprints (convex hulls) nested on the bed less its edge margin, `spacing` apart,
 * turned in steps of `step` degrees; as many plates as they need. -> { plates, placed, left }.
 */
export async function arrange(app, { spacing = null, edge = null, step = 90, all = true, label = 'Arrange', dry = false, base = null } = {}) {
  const P = base || printOf(app.doc.data);
  const printer = printerOf(app);
  const gap = spacing ?? P.settings.spacing, asked = edge ?? P.settings.edge;
  // (0.118.0) never nearer the edge than the brim or skirt reaches (a 6 mm brim at a 5 mm margin printed off the bed)
  const margin = edgeUsed(P.settings, printer, asked);
  const list = P.parts.filter((p) => app.vp.bodies.has(p.body) && (all || p.plate === P.current));
  const raised = margin > asked ? { edge_used: margin, edge_why: `Edge Margin raised to ${inchOf(margin, 2)} (${margin} mm): the ${P.settings.adhesion === 'brim' ? 'brim' : 'skirt'} reaches that far past each part` } : {};
  if (!list.length) return { plates: P.plates, placed: 0, left: [], parts: P.parts, settings: P.settings, ...raised };
  const meshes = await bodyMeshes(app, list.map((p) => p.body));
  const shapes = new Map();
  const nparts = list.map((p) => {
    const hull = footprint(placeMesh(meshes.get(p.body), p.R, 0, 0));
    const part = normalizePart({ id: p.id, name: p.id, outer: hull, holes: [] });
    shapes.set(p.id, part);
    return { id: p.id, name: p.id, geom: part, qty: 1, grain: step >= 360 ? 'none' : 'free', priority: 0 };
  });
  const w = printer.bed[0] - 2 * margin, h = printer.bed[1] - 2 * margin;
  if (!(w > 0 && h > 0)) fail('Edge Margin leaves no room on the bed');
  const r = nest({ parts: nparts, stock: [{ id: 'bed', name: 'Bed', kind: 'sheet', w, h, qty: Infinity }], gap, margin: 0, step: Math.min(180, step), inHoles: false, timeLimit: 1500, tries: 6, seed: 1 });
  const at = new Map();
  r.sheets.forEach((sh, k) => {
    for (const pl of sh.placed) {
      const placed = placePart(shapes.get(pl.id), { x: pl.x, y: pl.y, a: pl.a });
      const b = partBox(placed);
      at.set(pl.id, { plate: k, x: margin + (b.x0 + b.x1) / 2, y: margin + (b.y0 + b.y1) / 2, a: pl.a });
    }
  });
  const left = list.filter((p) => !at.has(p.id)).map((p) => bodyName(app, p.body));
  // a part too big for the bed stays in sight on the plate shown, in the bed's middle: its checks say so and Slice
  // refuses until Split for Bed cuts it (on a plate of its own it slipped by unseen)
  const plates = all ? Math.max(1, r.sheets.length) : P.plates;
  const doIt = (p) => {
    for (const q of p.parts) {
      const a = at.get(q.id);
      if (!a) { if (list.some((l) => l.id === q.id)) { q.plate = Math.min(P.current, plates - 1); q.x = printer.bed[0] / 2; q.y = printer.bed[1] / 2; } continue; }
      q.plate = all ? a.plate : P.current; q.x = a.x; q.y = a.y;
      if (a.a) q.R = mul3(rotAxis('z', a.a), q.R);
    }
    p.plates = all ? plates : Math.max(p.plates, 1);
    p.current = Math.min(p.current, p.plates - 1);
    p.settings.spacing = gap; p.settings.edge = asked;
  };
  if (dry) {
    // what Arrange would do (a preview, or Add Parts' own step): the parts as they would be
    const p = JSON.parse(JSON.stringify(P)); doIt(p);
    return { plates: p.plates, placed: at.size, left, parts: p.parts, settings: p.settings, ...raised };
  }
  editPrint(app, label, doIt);
  return { plates, placed: at.size, left, ...raised };
}

// ------------------------------------------------------------------ slice, checks, outputs
/** What a slice was made from: when it changes, the slice shown is out of date. */
export function sliceKey(app) { const P = printOf(app.doc.data); return JSON.stringify([tick, P, printerOf(app), materialOf(app)]); }

/** Slice the plate shown. -> { slice, gcode: { text, stats, unknown }, key, plate, parts } (null when stopped). */
export async function slice(app, { onProgress = null, stop = null, sync = false } = {}) {
  const P = printOf(app.doc.data);
  const printer = printerOf(app), material = materialOf(app);
  const why = settingsProblem(P.settings, printer);
  if (why) fail(why);
  const parts = await plateParts(app);
  if (!parts.length) fail('Nothing on this plate to slice: Add Parts first');
  const open = plateChecks(parts.map((p) => ({ id: p.id, name: p.name, mesh: p.placed })), printer, P.settings).filter((c) => c.sev === 'error');
  if (open.length) fail(open[0].text);
  const key = sliceKey(app);
  const input = parts.map((p) => ({ id: p.id, name: p.name, mesh: p.placed }));
  let sl, g;
  if (sync) { sl = slicePlate(input, P.settings, printer); g = writeGcode(sl, { printer, material, S: P.settings, name: app.doc.name }); }
  else if (typeof Worker !== 'undefined' && typeof document !== 'undefined') {
    const r = await sliceInWorker({ parts: input, S: P.settings, printer, material, name: app.doc.name }, { onProgress, stop });
    if (!r) return null;
    ({ slice: sl, gcode: g } = r);
  } else {
    sl = await sliceAsync(input, P.settings, printer, { onProgress, stop });
    if (!sl) return null;
    g = writeGcode(sl, { printer, material, S: P.settings, name: app.doc.name });
  }
  return { slice: sl, gcode: g, key, plate: P.current, parts: parts.map((p) => p.id) };
}

/**
 * The slice made in its own worker (dist/print-slice-worker.js): the page keeps working meanwhile. onProgress({ stage,
 * done, of }); stop() asked every tenth of a second ends the worker (null back). -> { slice, gcode }.
 */
export function sliceInWorker(job, { onProgress = null, stop = null } = {}) {
  return new Promise((resolve, reject) => {
    let w;
    try { w = new Worker(new URL('print-slice-worker.js', document.baseURI), { type: 'module' }); } catch (e) { reject(new Error(`The slicer could not start: ${e.message || e}`)); return; }
    const end = () => { clearInterval(poll); w.terminate(); };
    const poll = setInterval(() => { if (stop?.()) { end(); resolve(null); } }, 100);
    w.onmessage = (e) => {
      const d = e.data;
      if (d.progress) { onProgress?.(d.progress); return; }
      end();
      if (d.ok) resolve({ slice: d.slice, gcode: d.gcode });
      else reject(Object.assign(new Error(d.error || 'The slice failed'), { userInput: !!d.userInput }));
    };
    w.onerror = (e) => { end(); reject(new Error(`The slicer stopped: ${e.message || 'an error in its worker'}`)); };
    w.postMessage(job);
  });
}

/** The checks of the plate shown (and the thin walls of a slice of it, when there is one up to date). */
export async function checks(app, sliced = null) {
  const P = printOf(app.doc.data);
  const printer = printerOf(app), material = materialOf(app);
  const parts = await plateParts(app);
  const out = plateChecks(parts.map((p) => ({ id: p.id, name: p.name, mesh: p.placed })), printer, P.settings);
  for (const m of missingParts(app)) out.push({ sev: 'warn', key: `gone:${m.id}`, part: m.id, text: `A part's body is gone from the design (${m.name || m.body}): it is left out` });
  if (material.enclosure && !printer.enclosed) out.push({ sev: 'info', key: 'enclosure', text: `${material.name} prints best in an enclosure` });
  if (material.hardenedNozzle) out.push({ sev: 'info', key: 'nozzle', text: `${material.name} wears a brass nozzle: use a hardened one` });
  if (sliced?.slice?.thin?.length) {
    const area = sliced.slice.thin.reduce((s, t) => s + t.area, 0);
    out.push({ sev: 'warn', key: 'thin', at: sliced.slice.thin[0].at, z: sliced.slice.thin[0].z, text: `Walls thinner than the ${mmAndIn(printer.nozzle)} nozzle can print, on ${sliced.slice.thin.length} layer${sliced.slice.thin.length === 1 ? '' : 's'} from z ${lenWords((v) => app.fmtLen(v), sliced.slice.thin[0].z)} (${areaWords(area)}): they will be left out` });
  }
  if (sliced?.gcode && !sliced.gcode.stats.ok) out.push({ sev: 'error', key: 'gcode', text: `The G-code check found: ${sliced.gcode.stats.problems.join('; ')}` });
  if (sliced?.slice?.supports?.lost) out.push({ sev: 'warn', key: 'lost', text: `${sliced.slice.supports.lost} support${sliced.slice.supports.lost === 1 ? '' : 's'} could not reach the plate (Build Plate Only): those overhangs print unsupported` });
  if (!out.length && parts.length) out.push({ sev: 'ok', key: 'ok', text: 'Every part is closed, on the bed and inside the build volume' });
  return out;
}

/** Export G-code of the plate shown: sliced again when out of date. -> the path or null. */
export async function exportGcode(app, { sliced = null, path = null, overwrite = true } = {}) {
  const s = sliced && sliced.key === sliceKey(app) ? sliced : await slice(app, { sync: !!path });
  if (!s) return null;
  if (!s.gcode.stats.ok) fail(`The G-code did not pass its check (${s.gcode.stats.problems.join('; ')}): not written`);
  const P = printOf(app.doc.data);
  const name = `${safeName(app.doc.name)}${P.plates > 1 ? ` plate ${P.current + 1}` : ''}.gcode`;
  const out = path ? (await host.writeFile({ path, data: s.gcode.text, overwrite }))?.path || path : await host.exportFile({ defaultName: name, data: s.gcode.text, filters: [{ name: 'G-code (*.gcode)', extensions: ['gcode', 'gco', 'g'] }] });
  return out ? { path: out, sliced: s } : null;
}

/** Export 3MF Project of the plate shown. */
export async function export3mf(app, { path = null, overwrite = true } = {}) {
  const P = printOf(app.doc.data);
  const parts = await plateParts(app);
  if (!parts.length) fail('Nothing on this plate: Add Parts first');
  const data = write3mfProject(parts, { name: app.doc.name, printer: printerOf(app), material: materialOf(app), settings: P.settings, plate: P.current + 1 });
  const name = `${safeName(app.doc.name)}${P.plates > 1 ? ` plate ${P.current + 1}` : ''}.3mf`;
  const out = path ? (await host.writeFile({ path, data, overwrite }))?.path || path : await host.exportFile({ defaultName: name, data, filters: [{ name: '3MF project (*.3mf)', extensions: ['3mf'] }] });
  return out || null;
}

/**
 * Split for Bed: a part bigger than the bed cut in two across its longest side that is too long, at its middle - a
 * mesh body by a Plane Cut step with dowel pins in both halves (a solid is refused with what to do) - and the new
 * halves and pins put on the plates. -> words.
 */
export async function splitForBed(app, partId, { pins = 2, diameter = '1/4 in', depth = '1/2 in', clearance = '0.006 in' } = {}) {
  const P = printOf(app.doc.data);
  const part = P.parts.find((p) => p.id === partId || p.body === partId);
  if (!part) fail('No such part on the plates');
  // (0.118.0) the dialog's limits: 0 to 12 pins
  if (!(Number.isInteger(Number(pins)) && pins >= 0 && pins <= 12)) fail(`pins: a whole number from 0 to 12 (not ${pins})`);
  pins = Number(pins);
  const printer = printerOf(app);
  const meshes = await bodyMeshes(app, [part.body]);
  const placed = placeMesh(meshes.get(part.body), part.R, 0, 0);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < placed.pos.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], placed.pos[i + k]); hi[k] = Math.max(hi[k], placed.pos[i + k]); }
  const room = [printer.bed[0], printer.bed[1], printer.height];
  const over = [0, 1, 2].map((k) => (hi[k] - lo[k]) / room[k]);
  const k = over.indexOf(Math.max(...over));
  if (over[k] <= 1) fail(`${bodyName(app, part.body)} fits the bed as it is turned: no split needed`);
  // the bed's axis k in the design: the turn's row k; cut square to the design axis nearest it
  const dir = [part.R[k * 3], part.R[k * 3 + 1], part.R[k * 3 + 2]];
  const ax = [0, 1, 2].reduce((a, b) => (Math.abs(dir[b]) > Math.abs(dir[a]) ? b : a), 0);
  const plane = { kind: 'origin', name: ['YZ', 'XZ', 'XY'][ax] };
  const m = meshes.get(part.body);
  let a0 = Infinity, a1 = -Infinity;
  for (let i = ax; i < m.pos.length; i += 3) { a0 = Math.min(a0, m.pos[i]); a1 = Math.max(a1, m.pos[i]); }
  const mid = (a0 + a1) / 2 / MM; // inches, the design's unit
  const before = new Set(app.vp.bodies.keys());
  const isMesh = app.vp.bodies.get(part.body)?.kind === 'mesh';
  if (!isMesh) fail(`${bodyName(app, part.body)} is a solid: Split for Bed cuts mesh bodies, with dowel pins. Split the solid with SOLID > MODIFY > Split Body at a construction plane, or print it from a mesh of it`);
  // a Plane Cut step on the timeline, as the dialog makes it (its values parameters of the step)
  const id = uid('meshcut');
  await app.commit('Split for Bed', async (doc) => {
    const f = { id, type: 'meshcut', name: doc.nextName('PlaneCut'), bodies: [part.body], plane, flip: false, cutType: 'split', fill: true };
    const par = (field, expr, kind, what) => { f[field] = doc.newParam(expr, kind, id, `Plane Cut ${what}`); };
    par('offsetParam', `${mid} in`, 'length', 'offset');
    par('pinsParam', String(pins), 'scalar', 'pins');
    par('pinDiaParam', diameter, 'length', 'pin diameter');
    par('pinDepthParam', depth, 'length', 'pin depth');
    par('pinGapParam', clearance, 'length', 'pin clearance');
    doc.addFeature(f);
  }, app.doc.marker);
  const st = app.regen?.status?.get(id);
  if (st?.status === 'error') fail(`Split for Bed: ${st.message}`);
  designChanged();
  const fresh = [...app.vp.bodies.keys()].filter((id) => !before.has(id));
  if (fresh.length) {
    // the new halves and pins go on the plates in the same undo step as the cut: one Ctrl+Z takes back both
    const H = app.doc.history, n = H.undoStack.length;
    await addParts(app, fresh);
    if (H.undoStack.length === n + 1 && H.undoStack[n - 1]?.label === 'Split for Bed') H.undoStack.pop();
  }
  // (0.118.0) the pins the cut made (a pin needs its diameter of wall round it: a thin part has room for fewer)
  const made = fresh.filter((b) => /:pin\d+$/.test(b)).length;
  const pinWords = !pins ? '' : made === pins ? ` with ${made} dowel pin${made === 1 ? '' : 's'}` : ` with ${made} dowel pin${made === 1 ? '' : 's'} of the ${pins} asked (room for ${made}: a pin needs its diameter of wall round it; use a smaller Pin Diameter for more)`;
  return `${bodyName(app, part.body)} cut in two across its ${['X', 'Y', 'Z'][ax]} (at ${mid.toFixed(3)} in)${pinWords}; ${fresh.length} new bod${fresh.length === 1 ? 'y' : 'ies'} on the plates`;
}
