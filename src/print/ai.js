// (c120m) The AI control's `print` tool: the PRINT workspace by words - the printer and material, the settings, parts
// put on the plates, turned (automatic or by angles), supports, Arrange, Slice with the estimate and the G-code check,
// the checks, Split for Bed, and the G-code and 3MF project written to paths. Every change to the design's print setup
// is one undo step; the printer and material profiles are the person's settings.
import { resolveItems } from '../automation/refs.js';
import { host } from '../io/host.js';
import { AutomationError, checkPath } from '../automation/paths.js';
import { printOf, editPrint, printersOf, materialsOf, printerOf, materialOf, saveProfile, settingsProblem, PRINT, SETTINGS_DEFAULTS } from './doc.js';
import { addParts, removeParts, orientAuto, setTurn, arrange, slice, checks, splitForBed, exportGcode, export3mf, plateParts, movePart } from './actions.js';
import { eulerTurn, turnAngles } from './orient.js';
import { timeWords, templateProblem } from './gcode.js';

const fail = (m) => { throw new AutomationError(m); };
const r2 = (v) => Math.round(v * 100) / 100;
export const PRINT_ACTIONS = ['state', 'open', 'close', 'show', 'settings', 'printers', 'materials', 'set_printer', 'set_material', 'add_parts', 'remove_parts', 'move_part', 'orient', 'supports', 'arrange', 'check', 'slice', 'estimate', 'split', 'export_gcode', 'export_3mf', 'plates'];
const SETTING_KEYS = Object.keys(SETTINGS_DEFAULTS);

function partRef(app, ref) {
  const P = printOf(app.doc.data);
  const k = String(ref ?? '').trim().toLowerCase();
  const p = P.parts.find((q) => q.id === ref || q.body === ref || (app.doc.bodyState?.(q.body)?.name || '').toLowerCase() === k);
  if (!p) fail(`part: no part "${ref}" on the plates (state lists them)`);
  return p;
}
const wrap = async (fn) => { try { return await fn(); } catch (e) { if (e instanceof AutomationError) throw e; fail(e.message || String(e)); } return null; };

async function stateOf(api) {
  const app = api.app;
  const P = printOf(app.doc.data);
  const printer = printerOf(app), material = materialOf(app);
  const parts = await plateParts(app);
  const w = app.printWs;
  return {
    workspace: app.workspace === PRINT ? `PRINT (${w.show})` : app.workspace,
    printer: { id: printer.id, name: printer.name, bed_mm: printer.bed, height_mm: printer.height, nozzle_mm: printer.nozzle, start: printer.start, end: printer.end },
    material: { id: material.id, name: material.name, nozzle_c: material.nozzle, bed_c: material.bed },
    settings: P.settings, plates: P.plates, current_plate: P.current + 1,
    parts: P.parts.map((p) => {
      const placed = parts.find((q) => q.id === p.id);
      let size = null;
      if (placed) { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < placed.placed.pos.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], placed.placed.pos[i + k]); hi[k] = Math.max(hi[k], placed.placed.pos[i + k]); } size = hi.map((v, k) => r2(v - lo[k])); }
      return { id: p.id, body: app.doc.bodyState?.(p.body)?.name || p.body, plate: p.plate + 1, x_mm: r2(p.x), y_mm: r2(p.y), turn_deg: turnAngles(p.R), ...(size ? { size_mm: size } : { missing: !app.vp.bodies.has(p.body) }) };
    }),
    sliced: w.sliced ? { plate: w.sliced.plate + 1, out_of_date: w.stale, layers: w.sliced.slice.layers.length } : null,
  };
}
function estimateOf(r) {
  const s = r.gcode.stats;
  return { layers: s.layers, time: timeWords(s.timeS), time_s: Math.round(s.timeS), filament_mm: r2(s.filamentMm), filament_m: r2(s.filamentMm / 1000), grams: r2(s.grams), cost: r2(s.cost),
    gcode_check: { ok: s.ok, problems: s.problems, layers_in_order: s.layersInOrder, loops_closed: s.loopsClosed, loops_open: s.loopsOpen, max_flow_deviation_pct: r2(s.maxFlowDev * 100), moves_outside_bed: s.outside, travels_without_retract: s.travelsNoRetract },
    thin_walls: r.slice.thin.length, supports: r.slice.supports };
}

export async function printTool(api, o = {}) {
  const app = api.app;
  const action = o.action || 'state';
  if (!PRINT_ACTIONS.includes(action)) fail(`action: one of ${PRINT_ACTIONS.join(', ')}`);
  const w = app.printWs;
  const ensure = async () => { if (app.workspace !== PRINT) await app.setWorkspace(PRINT); };
  // (0.118.0) plate (1 = the first) on plates, check, slice, estimate and the exports: that plate shown first, as a
  // click on its tab does (Show plate n, one undo step), so plate 2 and on can be sliced and written
  const toPlate = async () => {
    if (o.plate === undefined || o.plate === null) return;
    const P = printOf(app.doc.data);
    const n = Number(o.plate);
    if (!(Number.isInteger(n) && n >= 1 && n <= P.plates)) fail(`plate: ${P.plates === 1 ? '1 (the design has one plate)' : `1 to ${P.plates}`} (not ${o.plate}); "plates" lists them`);
    if (n - 1 !== P.current) { if (w?.setPlate) w.setPlate(n - 1); else editPrint(app, `Show plate ${n}`, (p) => { p.current = n - 1; }); }
  };
  if (['plates', 'check', 'slice', 'estimate', 'export_gcode', 'export_3mf'].includes(action)) await toPlate();
  switch (action) {
    case 'state': return stateOf(api);
    case 'open': await ensure(); return stateOf(api);
    case 'close': if (app.workspace === PRINT) await app.setWorkspace('design'); return { workspace: app.workspace };
    case 'show': await ensure(); if (!['plate', 'design'].includes(o.view)) fail('view: "plate" or "design"'); await w.setShow(o.view); return { view: w.show };
    case 'printers': return { printers: printersOf(app.prefs).map((p) => ({ id: p.id, name: p.name, bed_mm: p.bed, height_mm: p.height, nozzle_mm: p.nozzle, yours: p.own, check_numbers: !!p.verify })) };
    case 'materials': return { materials: materialsOf(app.prefs).map((m) => ({ id: m.id, name: m.name, nozzle_c: m.nozzle, bed_c: m.bed, fan_pct: m.fan, density: m.density, cost_per_kg: m.cost, yours: m.own })) };
    case 'settings': {
      const P = printOf(app.doc.data);
      const next = { ...P.settings };
      for (const k of Object.keys(o.settings || {})) { if (!SETTING_KEYS.includes(k)) fail(`settings: no setting "${k}" (${SETTING_KEYS.join(', ')})`); next[k] = o.settings[k]; }
      const printer = o.printer ? printersOf(app.prefs).find((p) => p.id === o.printer || p.name.toLowerCase() === String(o.printer).toLowerCase()) : printerOf(app);
      if (!printer) fail(`printer: one of ${printersOf(app.prefs).map((p) => p.id).join(', ')}`);
      const material = o.material ? materialsOf(app.prefs).find((m) => m.id === o.material || m.name.toLowerCase() === String(o.material).toLowerCase()) : materialOf(app);
      if (!material) fail(`material: one of ${materialsOf(app.prefs).map((m) => m.id).join(', ')}`);
      const why = settingsProblem(next, printer);
      if (why) fail(why);
      editPrint(app, 'Print settings', (p) => { p.printer = printer.id; p.material = material.id; p.settings = next; });
      return stateOf(api);
    }
    case 'set_printer': case 'set_material': {
      const kind = action === 'set_printer' ? 'printers' : 'materials';
      const p = o.profile;
      if (!p || typeof p !== 'object' || !p.name) fail('profile: { id (yours, or a starting one to replace), name, ... } - see printers / materials for the fields');
      const list = kind === 'printers' ? printersOf(app.prefs) : materialsOf(app.prefs);
      const base = list.find((x) => x.id === p.id) || list[0];
      const rec = { ...base, ...p, id: p.id || `own-${Date.now().toString(36)}` };
      if (kind === 'printers' && (!Array.isArray(rec.bed) || rec.bed.length !== 2 || !(rec.height > 0) || !(rec.nozzle > 0))) fail('profile: bed [x, y] mm, height mm and nozzle mm');
      if (kind === 'printers') { const why = templateProblem(rec.start, rec.end); if (why) fail(`profile: ${why}`); }
      saveProfile(app, kind, rec);
      editPrint(app, `${kind === 'printers' ? 'Printer' : 'Material'}: ${rec.name}`, (q) => { q[kind === 'printers' ? 'printer' : 'material'] = rec.id; });
      return { saved: rec.id };
    }
    case 'add_parts': {
      await ensure();
      const items = await resolveItems(app, o.bodies ?? o.parts, { accept: new Set(['body']), what: 'bodies' });
      const ids = [...new Set(items.map((it) => it.bodyId || it.body).filter(Boolean))];
      const added = await wrap(() => addParts(app, ids));
      return { added: added.map((p) => p.id), ...(await stateOf(api)) };
    }
    case 'remove_parts': await wrap(() => removeParts(app, (o.parts || []).map((r) => partRef(app, r).id))); return stateOf(api);
    case 'move_part': {
      const p = partRef(app, o.part);
      for (const k of ['x', 'y']) if (o[k] !== undefined && o[k] !== null && !Number.isFinite(Number(o[k]))) fail(`${k}: millimeters on the bed`);
      await wrap(() => movePart(app, p.id, { x: o.x ?? null, y: o.y ?? null, turn: Number(o.turn_z) || 0 }));
      return stateOf(api);
    }
    case 'orient': {
      const parts = o.parts ? o.parts.map((r) => partRef(app, r).id) : null;
      if (o.angles) {
        if (!Array.isArray(o.angles) || o.angles.length !== 3 || !o.angles.every(Number.isFinite)) fail('angles: [x, y, z] degrees (turned about X, then Y, then Z, from the part as in the design)');
        const P = printOf(app.doc.data);
        await wrap(() => setTurn(app, parts || P.parts.filter((p) => p.plate === P.current).map((p) => p.id), eulerTurn(...o.angles)));
        return stateOf(api);
      }
      const prefer = o.prefer || 'support';
      if (!['support', 'height', 'balanced'].includes(prefer)) fail('prefer: "support" (least support, default), "height" or "balanced"');
      const r = await wrap(() => orientAuto(app, { parts, prefer }));
      return { oriented: r.map((x) => ({ part: x.part.id, turn_deg: x.best.angles, support_cm3: r2(x.best.support / 1000), overhang_mm2: r2(x.best.overhang), height_mm: r2(x.best.height), next_best: x.ranked.slice(1, 3).map((c) => ({ turn_deg: c.angles, support_cm3: r2(c.support / 1000), height_mm: r2(c.height) })) })) };
    }
    case 'supports': {
      const P = printOf(app.doc.data);
      const next = { ...P.settings, supports: o.on !== false };
      if (o.type !== undefined) next.supportType = o.type;
      if (o.angle !== undefined) next.supportAngle = Number(o.angle);
      if (o.plate_only !== undefined) next.plateOnly = !!o.plate_only;
      if (o.density !== undefined) next.supportDensity = Number(o.density);
      const why = settingsProblem(next, printerOf(app));
      if (why) fail(why);
      editPrint(app, next.supports ? 'Supports' : 'Supports off', (p) => { p.settings = next; });
      return { supports: next.supports, type: next.supportType, angle: next.supportAngle, plate_only: next.plateOnly, density: next.supportDensity };
    }
    case 'arrange': { const r = await wrap(() => arrange(app, { spacing: o.spacing ?? null, edge: o.edge ?? null, step: o.rotation_step ?? 90, all: o.all !== false })); return { plates: r.plates, placed: r.placed, too_big: r.left, ...(r.edge_used ? { edge_used_mm: r.edge_used, note: r.edge_why } : {}) }; }
    case 'plates': {
      const P = printOf(app.doc.data);
      return {
        plates: Array.from({ length: P.plates }, (_, k) => ({ plate: k + 1, shown: k === P.current, parts: P.parts.filter((p) => p.plate === k).map((p) => app.doc.bodyState?.(p.body)?.name || p.body) })),
        current_plate: P.current + 1,
      };
    }
    case 'check': return { checks: (await checks(app, w.stale ? null : w.sliced)).map((c) => ({ severity: { error: 'Error', warn: 'Warning', info: 'Note', ok: 'OK' }[c.sev], text: c.text, ...(c.fix ? { fix: c.fix } : {}) })) };
    case 'slice': case 'estimate': {
      await ensure();
      if (action === 'estimate' && w.sliced && !w.stale) return estimateOf(w.sliced);
      const r = await wrap(() => w.runSlice());
      if (!r) fail('The slice was stopped');
      return estimateOf(r);
    }
    case 'split': { const p = partRef(app, o.part); return { done: await wrap(() => splitForBed(app, p.id, { pins: o.pins ?? 2, diameter: o.pin_diameter ?? '1/4 in', depth: o.pin_depth ?? '1/2 in', clearance: o.pin_clearance ?? '0.006 in' })) }; }
    case 'export_gcode': case 'export_3mf': {
      const ext = action === 'export_gcode' ? ['.gcode', '.gco', '.g'] : ['.3mf'];
      const path = checkPath(o.path, ext);
      // (0.118.0) as export and document save: an existing file is written over only when asked
      if (o.overwrite !== undefined && typeof o.overwrite !== 'boolean') fail('overwrite: true or false');
      if (o.overwrite !== true && await host.fileExists?.(path)) fail(`${path} exists: pass overwrite: true to write over it, or give another path`);
      if (action === 'export_gcode') { const r = await wrap(() => exportGcode(app, { sliced: w.sliced, path, overwrite: o.overwrite === true })); w.sliced = r.sliced; return { path: r.path, ...estimateOf(r.sliced) }; }
      return { path: await wrap(() => export3mf(app, { path, overwrite: o.overwrite === true })) };
    }
    default: return null;
  }
}
