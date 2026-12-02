// (c120m) PRINT's G-code: a slice written for an FFF printer running Klipper (relative extrusion, the printer's own
// PRINT_START / PRINT_END macros with the temperatures filled in, a layer's number told to the printer), and read back
// by a checker that holds the file to its rules: every layer there in order, every wall loop closed, every extrusion
// the plastic its line needs (width x height x length over the filament's area), nothing outside the bed, every
// travel longer than the retract distance retracted. The checker's walk gives the time (acceleration counted), the
// filament (length, grams, cost) too. Millimeters, mm/s. Pure (Node-tested).

export const RETRACT_MIN = 1.5; // a travel at least this long retracts (mm)
const LOOP_TYPES = new Set(['WALL-OUTER', 'WALL-INNER', 'SKIRT', 'BRIM']);
const f3 = (v) => String(Math.round(v * 1000) / 1000);
const f5 = (v) => String(Math.round(v * 1e6) / 1e6);

/** {words} in a start / end template filled in; an unknown word is said in `unknown`. */
export function fillTemplate(tpl, words) {
  const unknown = [];
  const text = String(tpl || '').replace(/\{([a-z_]+)\}/gi, (m, k) => { if (Object.hasOwn(words, k)) return String(words[k]); unknown.push(k); return m; });
  return { text, unknown };
}
export const TEMPLATE_WORDS = ['nozzle_temp', 'bed_temp', 'first_nozzle_temp', 'first_bed_temp', 'layer_height', 'first_layer_height', 'material', 'nozzle', 'bed_x', 'bed_y', 'layers'];

/**
 * (0.118.0) A printer's start and end G-code checked before it is kept: neither empty (the printer would not heat, or
 * would stay hot after the print), and every {word} one that is filled in. -> words for what is wrong, or null.
 */
export function templateProblem(start, end) {
  const s = String(start ?? '').trim(), e = String(end ?? '').trim();
  if (!s || !e) return `${!s && !e ? 'Start G-code and End G-code are' : !s ? 'Start G-code is' : 'End G-code is'} empty: give the printer's start and end macros (PRINT_START EXTRUDER={nozzle_temp} BED={bed_temp}, PRINT_END)`;
  const bad = [...new Set([...fillTemplate(s, {}).unknown, ...fillTemplate(e, {}).unknown].filter((k) => !TEMPLATE_WORDS.includes(k)))];
  if (bad.length) return `${bad.map((k) => `{${k}}`).join(', ')} ${bad.length === 1 ? 'is not a word' : 'are not words'} the G-code fills in: use ${TEMPLATE_WORDS.map((k) => `{${k}}`).join(', ')}`;
  return null;
}

/** The speed (mm/s) a path is printed at: the material's for its kind, the first layer's on layer 1, capped by the flow. */
export function speedFor(type, layer, M, printer, w, h) {
  const s = M.speed;
  let v = layer === 0 ? s.first : type === 'wall-outer' ? s.outer : type === 'wall-inner' ? s.wall : type === 'solid' ? s.solid : type === 'infill' ? s.infill : type === 'support' ? s.support : s.first;
  if (M.maxFlow) v = Math.min(v, M.maxFlow / (w * h));
  return Math.min(v, printer.maxSpeed || v);
}

/**
 * The G-code of a slice. -> { text, unknown (template words not known), stats (the checker's numbers: time, filament) }.
 */
export function writeGcode(slice, { printer, material: M, S, name = 'AlmostCAD' }) {
  const A = Math.PI * (printer.filament / 2) ** 2;
  const retract = M.retractLen ?? printer.retractLen ?? 0.8, rSpeed = (M.retractSpeed ?? printer.retractSpeed ?? 40) * 60;
  const travelF = (printer.travelSpeed || 200) * 60;
  const hop = printer.zHop || 0;
  const n = slice.layers.length;
  const words = {
    nozzle_temp: M.nozzle, bed_temp: M.bed, first_nozzle_temp: M.nozzleFirst ?? M.nozzle, first_bed_temp: M.bedFirst ?? M.bed,
    layer_height: S.layer, first_layer_height: S.firstLayer ?? S.layer, material: M.name, nozzle: printer.nozzle, bed_x: printer.bed[0], bed_y: printer.bed[1], layers: n,
  };
  // PRINT_START heats with the first layer's temperatures
  const start = fillTemplate(printer.start, { ...words, nozzle_temp: words.first_nozzle_temp, bed_temp: words.first_bed_temp });
  const end = fillTemplate(printer.end, words);
  const L = [];
  L.push(';FLAVOR:Klipper', `;PRINTER:${printer.name}`, `;MATERIAL:${M.name}`, `;NOZZLE:${printer.nozzle}`, `;LAYER_COUNT:${n}`, `;MODEL:${name}`);
  L.push('G21 ; millimeters', 'G90 ; absolute moves');
  L.push(...start.text.split(/\r?\n/));
  L.push('M83 ; relative extrusion', 'G92 E0', 'M107', `SET_PRINT_STATS_INFO TOTAL_LAYER=${n}`);
  let x = null, y = null, z = 0, retracted = false;
  const travel = (p0, layerZ) => {
    const p = [Math.round(p0[0] * 1000) / 1000, Math.round(p0[1] * 1000) / 1000];
    const d = x === null ? Infinity : Math.hypot(p[0] - x, p[1] - y);
    if (d < 1e-6) return;
    if (d >= RETRACT_MIN && !retracted && x !== null) { L.push(`G1 E-${f3(retract)} F${rSpeed}`); retracted = true; if (hop) L.push(`G1 Z${f3(layerZ + hop)} F600`); }
    L.push(`G0 X${f3(p[0])} Y${f3(p[1])} F${travelF}`);
    if (hop && retracted) L.push(`G1 Z${f3(layerZ)} F600`);
    x = p[0]; y = p[1];
  };
  const extrude = (p0, w, h, F) => {
    // the plastic is worked out from the point as written (3 places), so the file's own numbers agree
    const p = [Math.round(p0[0] * 1000) / 1000, Math.round(p0[1] * 1000) / 1000];
    const len = Math.hypot(p[0] - x, p[1] - y);
    if (len < 1e-6) return;
    if (retracted) { L.push(`G1 E${f3(retract)} F${rSpeed}`); retracted = false; }
    const e = (w * h * len) / A;
    L.push(`G1 X${f3(p[0])} Y${f3(p[1])} E${f5(e)} F${F}`);
    x = p[0]; y = p[1];
  };
  slice.layers.forEach((layer, i) => {
    L.push(';LAYER_CHANGE', `;LAYER:${i}`, `;Z:${f3(layer.z)}`, `;HEIGHT:${f3(layer.h)}`, `SET_PRINT_STATS_INFO CURRENT_LAYER=${i + 1}`);
    if (i === 1) {
      if ((M.nozzleFirst ?? M.nozzle) !== M.nozzle) L.push(`M104 S${M.nozzle}`);
      if ((M.bedFirst ?? M.bed) !== M.bed) L.push(`M140 S${M.bed}`);
    }
    if (i === Math.max(1, M.fanFirstLayers ?? 1) && M.fan > 0) L.push(`M106 S${Math.round((255 * M.fan) / 100)}`);
    // a layer change is a travel up: retract first when the next path starts away from here
    z = layer.z;
    L.push(`G1 Z${f3(z)} F600`);
    let type = null;
    for (const path of layer.paths) {
      const T = path.type.toUpperCase();
      if (T !== type) { L.push(`;TYPE:${T}`); type = T; }
      L.push(`;WIDTH:${f3(path.w)}`);
      const F = Math.round(speedFor(path.type, i, M, printer, path.w, layer.h) * 60);
      travel(path.pts[0], z);
      for (let k = 1; k < path.pts.length; k++) extrude(path.pts[k], path.w, layer.h, F);
      if (path.closed) extrude(path.pts[0], path.w, layer.h, F);
    }
  });
  if (!retracted) L.push(`G1 E-${f3(retract)} F${rSpeed}`);
  L.push('M107', ...end.text.split(/\r?\n/));
  const body = L.join('\n') + '\n';
  const stats = checkGcode(body, { printer, material: M });
  // (0.118.0) a {word} left as it is would go to the printer as it is: the check fails (Export G-code refuses)
  const unknown = [...start.unknown, ...end.unknown];
  if (unknown.length) { stats.problems.push(`${[...new Set(unknown)].map((k) => `{${k}}`).join(', ')} in the printer's start or end G-code is not filled in (fix it in Printer Profiles)`); stats.ok = false; }
  const head = [
    '; generated by AlmostCAD', `; estimated printing time: ${timeWords(stats.timeS)}`, `; filament used [mm] = ${stats.filamentMm.toFixed(1)}`,
    `; filament used [g] = ${stats.grams.toFixed(2)}`, `; filament cost = ${stats.cost.toFixed(2)}`, `; layer height = ${S.layer}`, `; infill = ${S.infill}% ${S.pattern}`,
  ];
  return { text: head.join('\n') + '\n' + body, unknown, stats };
}

export function timeWords(s) {
  const h = Math.floor(s / 3600), m = Math.round((s - h * 3600) / 60);
  return h ? `${h} h ${m} min` : `${Math.max(1, m)} min`;
}

/**
 * Read a G-code file back and hold it to the rules. -> { layers, layersInOrder, loopsClosed, loopsOpen, maxFlowDev
 * (the worst extrusion's difference from what its line needs, a fraction), outside (moves off the bed), zMax,
 * travelsNoRetract, extrudeRetracted, timeS, filamentMm, grams, cost, ok, problems: [words] }.
 */
export function checkGcode(text, { printer, material: M = null, retractMin = RETRACT_MIN } = {}) {
  const A = Math.PI * (printer.filament / 2) ** 2;
  const [bx, by] = printer.bed, bz = printer.height;
  let x = null, y = null, z = 0, F = 1800, rel = false, retracted = false;
  let layer = -1, lastLayer = -1, inOrder = true, h = 0.2, w = printer.nozzle, type = null;
  let loopStart = null, loopType = null, loopMoves = 0;
  let closed = 0, open = 0, maxDev = 0, outside = 0, noRetract = 0, extrRetracted = 0, zMax = 0;
  let time = 0, fil = 0, eAbs = 0;
  const vmax = printer.maxSpeed || 300, acc = printer.accel || 3000;
  const moveTime = (len, feed) => { const v = Math.min(vmax, feed / 60); if (!(len > 0) || !(v > 0)) return 0; return len < (v * v) / acc ? 2 * Math.sqrt(len / acc) : len / v + v / acc; };
  const endLoop = () => {
    if (loopType && loopMoves > 1) { if (loopStart && Math.hypot(loopStart[0] - x, loopStart[1] - y) < 1e-3) closed++; else open++; }
    loopStart = null; loopType = null; loopMoves = 0;
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line[0] === ';') {
      let m;
      if ((m = /^;LAYER:(\d+)/.exec(line))) { endLoop(); layer = Number(m[1]); if (layer !== lastLayer + 1) inOrder = false; lastLayer = layer; }
      else if ((m = /^;HEIGHT:([\d.]+)/.exec(line))) h = Number(m[1]);
      else if ((m = /^;WIDTH:([\d.]+)/.exec(line))) w = Number(m[1]);
      else if ((m = /^;TYPE:(\S+)/.exec(line))) { endLoop(); type = m[1]; }
      continue;
    }
    const code = line.split(';')[0].trim();
    const word = code.split(/\s+/)[0].toUpperCase();
    if (word === 'M83') { rel = true; continue; }
    if (word === 'M82') { rel = false; continue; }
    if (word === 'G92') { const m = /E(-?[\d.]+)/i.exec(code); if (m) eAbs = Number(m[1]); continue; }
    if (word !== 'G0' && word !== 'G1') continue;
    const val = (k) => { const m = new RegExp(`${k}(-?[\\d.]+)`, 'i').exec(code); return m ? Number(m[1]) : null; };
    const nx = val('X'), ny = val('Y'), nz = val('Z'), ne = val('E'), nf = val('F');
    if (nf !== null) F = nf;
    let de = 0;
    if (ne !== null) { de = rel ? ne : ne - eAbs; if (!rel) eAbs = ne; }
    const tx = nx ?? x, ty = ny ?? y, tz = nz ?? z;
    if (tz > zMax) zMax = tz;
    const moved = x !== null && (nx !== null || ny !== null);
    const len = moved ? Math.hypot(tx - x, ty - y) : 0;
    if (nx !== null || ny !== null) {
      if (tx < -1e-3 || ty < -1e-3 || tx > bx + 1e-3 || ty > by + 1e-3) outside++;
    }
    if (tz > bz + 1e-3) outside++;
    if (moved && de > 0) {
      // an extrusion: what its line needs
      if (retracted) extrRetracted++;
      if (len > 0.05) { const want = (w * h * len) / A; maxDev = Math.max(maxDev, Math.abs(de - want) / want); }
      fil += de;
      if (!loopType && LOOP_TYPES.has(type)) { loopType = type; loopStart = [x, y]; }
      if (loopType) loopMoves++;
      time += moveTime(len, F);
    } else if (moved && len > 0) {
      endLoop();
      if (len >= retractMin && !retracted) noRetract++;
      time += moveTime(len, F);
    } else if (!moved && de !== 0) {
      if (de < 0) retracted = true; else retracted = false;
      time += Math.abs(de) / Math.max(1, F / 60);
    } else if (nz !== null) time += Math.abs(tz - z) / Math.max(1, Math.min(F / 60, 15));
    x = tx; y = ty; z = tz;
  }
  endLoop();
  const grams = M ? (fil * A * (M.density || 1.24)) / 1000 : 0;
  const cost = M ? (grams / 1000) * (M.cost || 0) : 0;
  const problems = [];
  if (!inOrder) problems.push('layers out of order');
  if (open) problems.push(`${open} wall loop${open === 1 ? '' : 's'} not closed`);
  if (maxDev > 0.01) problems.push(`an extrusion ${(maxDev * 100).toFixed(1)}% off what its line needs`);
  if (outside) problems.push(`${outside} move${outside === 1 ? '' : 's'} outside the bed`);
  if (noRetract) problems.push(`${noRetract} travel${noRetract === 1 ? '' : 's'} without a retract`);
  if (extrRetracted) problems.push(`${extrRetracted} extrusion${extrRetracted === 1 ? '' : 's'} while retracted`);
  return {
    layers: lastLayer + 1, layersInOrder: inOrder, loopsClosed: closed, loopsOpen: open, maxFlowDev: maxDev, outside, zMax, travelsNoRetract: noRetract,
    extrudeRetracted: extrRetracted, timeS: time, filamentMm: fil, grams, cost, ok: !problems.length, problems,
  };
}
