// MANUFACTURE (CAM): what the design keeps (doc.data.cam) and the operations' fields (pure).
//
//   doc.data.cam = {
//     setups: [{ id, name, kind 'mill' | 'turn', machine, post, material, programNumber, programName,
//                wcs: { zAxis, xAxis, flipX, origin ('stock' | 'model'; lathe 'model-front' | 'stock-front' | 'model-back'),
//                       level, spot, offset (54..59) },
//                stock: { mode 'box' | 'cylinder' | 'body', side, top, bottom, radial, front, back, diameter (exprs), body },
//                model: [bodyId] (none: every body that is no fixture), fixtures: [bodyId],
//                place: { x, y, zTable } (where the WCS sits in the machine, for the travel check),
//                ops: [{ id, type, name, tool (a tool id), suppressed, coolant, params: { field: expr | value }, feeds: { rpm, feed, plunge, sfm, ipr } }] }],
//     tools: { [toolId]: tool }     the design's copy of every tool an operation uses (the library can change)
//   }
// Every change is one undo step (app.editState). Toolpaths are never kept: they are worked out again (Generate).
import { MILL_OPS, OP_WORDS } from './mill.js';
import { TURN_OPS } from './turn.js';
import { MATERIALS, passDefaults, feedsFor } from './tools.js';
import MACHINES from './data/machines.json' with { type: 'json' };
import { POSTS } from './post.js';

export { MACHINES, OP_WORDS };
export const ALL_MACHINES = [...MACHINES.mills, ...MACHINES.lathes];
export const machineOf = (id, kind = 'mill') => ALL_MACHINES.find((m) => m.id === id) || (kind === 'turn' ? MACHINES.lathes[0] : MACHINES.mills[0]);
export const COOLANTS = { flood: 'Flood', mist: 'Mist', air: 'Air blast', off: 'Off' };
export const HEIGHT_FROM = { stockTop: 'Stock top', stockBottom: 'Stock bottom', modelTop: 'Model top', modelBottom: 'Model bottom', selection: 'Selection', origin: 'Origin (WCS)' };

/** The fields of an operation type, in the dialog's order: { key, label, kind, group, options, def(tool), tip, when(p) }. */
const L = (key, label, def, extra = {}) => ({ key, label, kind: 'length', def, ...extra });
const A = (key, label, def, extra = {}) => ({ key, label, kind: 'angle', def, ...extra });
const N = (key, label, def, extra = {}) => ({ key, label, kind: 'count', def, ...extra });
const B = (key, label, def, extra = {}) => ({ key, label, kind: 'bool', def, ...extra });
const C = (key, label, options, def, extra = {}) => ({ key, label, kind: 'choice', options, def, ...extra });
const fx = (v) => `${Math.round(v * 10000) / 10000} in`;
const leave = [L('leaveR', 'Radial Stock to Leave', () => '0 in', { group: 'PASSES', tip: 'Material left on the walls (beside the tool)' }), L('leaveA', 'Axial Stock to Leave', () => '0 in', { group: 'PASSES', tip: 'Material left on the floors (under the tool)' })];
const tolF = L('tolerance', 'Tolerance', () => '0.001 in', { group: 'PASSES', tip: 'How closely the toolpath follows the model (lines and arcs within it)' });
const dir = C('direction', 'Direction', { climb: 'Climb', conventional: 'Conventional' }, () => 'climb', { group: 'PASSES' });
const depthF = (step) => [B('multiDepth', 'Multiple Depths', () => true, { group: 'PASSES' }), L('stepdown', 'Maximum Stepdown', step, { group: 'PASSES', when: (p) => p.multiDepth !== false })];
const regionF = (def) => [C('region', 'Pockets', { pockets: 'Every pocket', faces: 'Floors picked', outside: 'Outside the part' }, () => def, { group: 'GEOMETRY' }), { key: 'faces', label: 'Floors', kind: 'faces', group: 'GEOMETRY', def: () => [], when: (p) => p.region === 'faces', prompt: 'Select the floors to clear' }];
const holesF = (label = 'Holes') => [
  C('holes', label, { all: 'Every hole', diameter: 'By diameter', faces: 'Picked' }, () => 'all', { group: 'GEOMETRY', tip: 'Holes are found by their round faces along the tool axis' }),
  L('dMin', 'Smallest Diameter', () => '0 in', { group: 'GEOMETRY', when: (p) => p.holes === 'diameter' }),
  L('dMax', 'Largest Diameter', () => '10 in', { group: 'GEOMETRY', when: (p) => p.holes === 'diameter' }),
  { key: 'faces', label: 'Hole Faces', kind: 'faces', group: 'GEOMETRY', def: () => [], when: (p) => p.holes === 'faces', prompt: 'Select the round faces of the holes' },
];
const helix = [L('helixR', 'Helix Radius', (t) => fx((t?.d || 0.25) * 0.45), { group: 'LINKING' }), A('rampAngle', 'Ramp Angle', () => '2 deg', { group: 'LINKING' })];

export const OP_FIELDS = {
  face: [L('stepover', 'Maximum Stepover', (t) => fx(passDefaults('face', t).stepover), { group: 'PASSES' }), ...depthF((t) => fx(passDefaults('face', t).stepdown)), L('extension', 'Pass Extension', (t) => fx((t?.d || 1) * 0.25), { group: 'PASSES', tip: 'How far past the stock each pass runs' }), leave[1], tolF],
  adaptive2d: [...regionF('pockets'), L('load', 'Optimal Load', (t) => fx(passDefaults('adaptive', t).load), { group: 'PASSES', tip: 'The most the tool takes sideways: the passes keep to it' }), ...depthF((t) => fx(passDefaults('adaptive', t).stepdown)), ...leave, dir, tolF, ...helix],
  pocket2d: [...regionF('pockets'), L('stepover', 'Maximum Stepover', (t) => fx(passDefaults('pocket', t).stepover), { group: 'PASSES' }), ...depthF((t) => fx(passDefaults('pocket', t).stepdown)), ...leave, dir, tolF, ...helix],
  contour2d: [
    C('region', 'Contour', { outside: 'Outside of the part', pockets: 'Every pocket\'s walls', faces: 'Walls round floors picked' }, () => 'outside', { group: 'GEOMETRY' }),
    { key: 'faces', label: 'Floors', kind: 'faces', group: 'GEOMETRY', def: () => [], when: (p) => p.region === 'faces', prompt: 'Select the floors whose walls to follow' },
    C('comp', 'Compensation', { computer: 'In computer', control: 'In control', wear: 'Wear' }, () => 'computer', { group: 'PASSES', tip: 'In control: the program follows the part line and the control offsets by the tool (G41 / G42 with D)' }),
    ...depthF((t) => fx(passDefaults('contour', t).stepdown)),
    N('finishPasses', 'Finishing Passes', () => '0', { group: 'PASSES' }), L('finishStock', 'Finishing Stepover', () => '0.01 in', { group: 'PASSES', when: (p) => Number(p.finishPasses) > 0 }),
    B('tabs', 'Tabs', () => false, { group: 'PASSES', tip: 'Bridges left on the bottom of an outside contour so the part stays put' }),
    N('tabCount', 'Number of Tabs', () => '4', { group: 'PASSES', when: (p) => p.tabs }), L('tabWidth', 'Tab Width', () => '0.25 in', { group: 'PASSES', when: (p) => p.tabs }), L('tabHeight', 'Tab Height', () => '0.0625 in', { group: 'PASSES', when: (p) => p.tabs }),
    ...leave, dir, tolF,
    L('leadR', 'Lead Radius', (t) => fx(Math.max(0.05, (t?.d || 0.25) / 4)), { group: 'LINKING', tip: 'The arc the tool comes onto and leaves the wall along' }),
    B('ramp', 'Ramp', () => false, { group: 'LINKING', tip: 'Down along the contour from the level above, not straight down' }), A('rampAngle', 'Ramp Angle', () => '2 deg', { group: 'LINKING', when: (p) => p.ramp }),
  ],
  slot: [{ key: 'faces', label: 'Slot Floors', kind: 'faces', group: 'GEOMETRY', def: () => [], prompt: 'Select the slot\'s floor' }, ...depthF((t) => fx(passDefaults('pocket', t).stepdown)), leave[1], tolF, A('rampAngle', 'Ramp Angle', () => '2 deg', { group: 'LINKING' })],
  trace: [{ key: 'edges', label: 'Curves', kind: 'edges', group: 'GEOMETRY', def: () => [], prompt: 'Select the edges to follow' }, L('depth', 'Depth Below the Edge', () => '0 in', { group: 'PASSES' }), B('multiDepth', 'Multiple Depths', () => false, { group: 'PASSES' }), L('stepdown', 'Maximum Stepdown', () => '0.02 in', { group: 'PASSES', when: (p) => p.multiDepth }), tolF],
  bore: [...holesF(), L('pitch', 'Pitch Depth', () => '0.04 in', { group: 'PASSES', tip: 'How far the helix goes down each turn' }), L('breakthrough', 'Break Through', () => '0.02 in', { group: 'PASSES' }), ...leave, dir],
  thread: [B('external', 'Outside Thread (Boss)', () => false, { group: 'GEOMETRY' }), ...holesF('Holes or Bosses'), { key: 'designation', label: 'Thread', kind: 'text', group: 'GEOMETRY', def: () => '', tip: 'A designation (1/4-20 UNC); blank: the one that fits each hole' }, L('length', 'Thread Length', () => '0 in', { group: 'GEOMETRY', tip: '0: the whole hole' }), N('passes', 'Radial Passes', () => '1', { group: 'PASSES' }), leave[0]],
  chamfer: [C('geometry', 'Chamfer', { holes: 'Hole edges', outside: 'Outside top edge', edges: 'Edges picked' }, () => 'holes', { group: 'GEOMETRY' }), { key: 'edges', label: 'Edges', kind: 'edges', group: 'GEOMETRY', def: () => [], when: (p) => p.geometry === 'edges', prompt: 'Select the top edges to chamfer' }, ...holesF().map((f) => ({ ...f, when: (p) => p.geometry === 'holes' && (!f.when || f.when(p)) })), L('width', 'Chamfer Width', () => '0.02 in', { group: 'PASSES' }), L('tipOffset', 'Tip Offset', () => '0.01 in', { group: 'PASSES', tip: 'How far the tool\'s point goes below the chamfer' }), dir],
  drill: [
    ...holesF(),
    C('cycle', 'Cycle', { drill: 'Drill (G81)', dwell: 'Counterbore, dwell (G82)', peck: 'Deep peck (G83)', chipbreak: 'Chip break (G73)', tap: 'Tap (G84)', bore: 'Bore, feed out (G85)', boreStop: 'Bore, stop and rapid out (G86)' }, (t) => (t?.type === 'tap' ? 'tap' : 'drill'), { group: 'PASSES' }),
    L('peck', 'Peck Depth', (t) => fx(t?.d || 0.1), { group: 'PASSES', when: (p) => p.cycle === 'peck' || p.cycle === 'chipbreak' }),
    N('dwell', 'Dwell (s)', () => '0.25', { group: 'PASSES', when: (p) => p.cycle === 'dwell' || p.cycle === 'boreStop' }),
    L('depth', 'Depth', () => '0 in', { group: 'PASSES', tip: '0: the hole\'s own depth' }),
    B('tipThrough', 'Drill Tip Through Bottom', () => true, { group: 'PASSES' }), L('breakthrough', 'Break Through', () => '0.02 in', { group: 'PASSES' }),
    L('spotDia', 'Spot Diameter', () => '0 in', { group: 'PASSES', tip: 'A spot drill\'s mark across (0: 0.6 of the hole)' }),
    C('retractMode', 'Retract', { initial: 'To the retract height (G98)', r: 'To the R plane (G99)' }, () => 'initial', { group: 'HEIGHTS' }),
  ],
  adaptive3d: [L('load', 'Optimal Load', (t) => fx(passDefaults('adaptive', t).load), { group: 'PASSES' }), L('stepdown', 'Maximum Stepdown', (t) => fx(passDefaults('adaptive', t).stepdown), { group: 'PASSES' }), ...leave, dir, tolF, ...helix],
  pocket3d: [L('stepover', 'Maximum Stepover', (t) => fx(passDefaults('pocket', t).stepover), { group: 'PASSES' }), L('stepdown', 'Maximum Stepdown', (t) => fx(passDefaults('pocket', t).stepdown), { group: 'PASSES' }), ...leave, dir, tolF, ...helix],
  parallel: [C('boundary', 'Machining Boundary', { silhouette: 'Silhouette', stock: 'Stock' }, () => 'silhouette', { group: 'GEOMETRY' }), L('stepover', 'Stepover', (t) => fx(passDefaults('finish3d', t).stepover), { group: 'PASSES' }), A('angle', 'Pass Direction', () => '0 deg', { group: 'PASSES' }), A('slopeMin', 'From Slope', () => '0 deg', { group: 'PASSES' }), A('slopeMax', 'To Slope', () => '90 deg', { group: 'PASSES' }), ...leave, tolF],
  contour3d: [C('boundary', 'Machining Boundary', { silhouette: 'Silhouette', stock: 'Stock' }, () => 'silhouette', { group: 'GEOMETRY' }), L('stepdown', 'Maximum Stepdown', (t) => fx((t?.d || 0.25) * 0.1), { group: 'PASSES' }), A('slopeMin', 'Contact Angle', () => '30 deg', { group: 'PASSES', tip: 'Only where the model is at least this steep' }), ...leave, dir, tolF],
  scallop: [C('boundary', 'Machining Boundary', { silhouette: 'Silhouette', stock: 'Stock' }, () => 'silhouette', { group: 'GEOMETRY' }), L('stepover', 'Stepover', (t) => fx(passDefaults('finish3d', t).stepover), { group: 'PASSES', tip: 'Measured along the surface' }), ...leave, dir, tolF],
  // turning
  tface: [L('stepdown', 'Maximum Stepdown', () => '0.05 in', { group: 'PASSES' }), L('pastCenter', 'Past Center', () => '0.01 in', { group: 'PASSES' }), leave[1]],
  trough: [L('stepdown', 'Depth of Cut', () => '0.08 in', { group: 'PASSES', tip: 'On the radius' }), L('overrun', 'Past the Back', () => '0.06 in', { group: 'GEOMETRY', tip: 'How far the profile runs on past the part\'s back (the part off takes it)' }), L('leaveR', 'Radial Stock to Leave (X)', () => '0.01 in', { group: 'PASSES' }), L('leaveA', 'Axial Stock to Leave (Z)', () => '0.005 in', { group: 'PASSES' }), L('tolerance', 'Tolerance', () => '0.0005 in', { group: 'PASSES' })],
  tfinish: [L('overrun', 'Past the Back', () => '0.06 in', { group: 'GEOMETRY' }), ...leave, L('tolerance', 'Tolerance', () => '0.0005 in', { group: 'PASSES' })],
  tgroove: [L('peck', 'Peck Depth', () => '0 in', { group: 'PASSES', tip: '0: straight in' }), ...leave],
  tthread: [{ key: 'designation', label: 'Thread', kind: 'text', group: 'GEOMETRY', def: () => '', tip: 'A designation (3/4-10 UNC); blank: the one that fits the diameter' }, L('zStart', 'Start (Z)', () => '', { group: 'GEOMETRY', tip: 'Blank: the part\'s front face' }), L('length', 'Thread Length', () => '0 in', { group: 'GEOMETRY', tip: '0: the straight diameter at the start' }), L('firstCut', 'First Cut Depth', () => '0.012 in', { group: 'PASSES' }), N('spring', 'Spring Passes', () => '1', { group: 'PASSES' })],
  tdrill: [L('depth', 'Depth', () => '0 in', { group: 'GEOMETRY', tip: '0: the hole on the axis' }), L('peck', 'Peck Depth', () => '0 in', { group: 'PASSES' }), L('breakthrough', 'Break Through', () => '0.02 in', { group: 'PASSES' })],
  tpart: [L('z', 'Part Off At (Z)', () => '', { group: 'GEOMETRY', tip: 'Blank: the part\'s back face' }), L('peck', 'Peck Depth', () => '0 in', { group: 'PASSES' }), L('toX', 'Down to (X, radius)', () => '-0.01 in', { group: 'PASSES' })],
};
export const OP_TYPES = [...MILL_OPS, ...TURN_OPS];
export const isTurnOp = (type) => TURN_OPS.includes(type);
/** The tool types an operation takes (the first is what it picks by default). */
export const OP_TOOLS = {
  face: ['face', 'flat', 'bull'], adaptive2d: ['flat', 'bull'], pocket2d: ['flat', 'bull'], contour2d: ['flat', 'bull', 'ball'], slot: ['flat'], trace: ['chamfer', 'ball', 'flat'],
  bore: ['flat', 'bull'], thread: ['threadmill'], chamfer: ['chamfer'], drill: ['drill', 'spot', 'tap', 'flat'],
  adaptive3d: ['flat', 'bull'], pocket3d: ['flat', 'bull'], parallel: ['ball', 'bull', 'flat'], contour3d: ['ball', 'bull', 'flat'], scallop: ['ball', 'bull'],
  tface: ['turn', 'finish'], trough: ['turn'], tfinish: ['finish', 'turn'], tgroove: ['groove'], tthread: ['lthread'], tdrill: ['ldrill'], tpart: ['part', 'groove'],
};
export const MILL_HEIGHTS = ['face', 'adaptive2d', 'pocket2d', 'contour2d', 'slot', 'trace', 'bore', 'thread', 'chamfer', 'drill', 'adaptive3d', 'pocket3d', 'parallel', 'contour3d', 'scallop'];

/** The heights an operation starts with (the bottom: the selection; a face: the model's top). */
export function defaultHeights(type) {
  return {
    clearance: { from: 'retract', offset: '0.4 in' }, retract: { from: 'stockTop', offset: '0.2 in' }, feed: { offset: '0.1 in' },
    top: { from: 'stockTop', offset: '0 in' }, bottom: { from: type === 'face' ? 'modelTop' : 'selection', offset: '0 in' },
  };
}

/** A new operation's record: the default tool, its fields' expressions, the heights. */
export function newOp(type, tool, { id, name }) {
  const params = {};
  for (const f of OP_FIELDS[type] || []) params[f.key] = f.def(tool);
  if (!isTurnOp(type)) params.heights = defaultHeights(type);
  return { id, type, name: name || OP_WORDS[type], tool: tool?.id || null, suppressed: false, coolant: isTurnOp(type) ? 'flood' : (tool?.type === 'drill' || tool?.type === 'tap' ? 'flood' : 'flood'), params, feeds: {} };
}

/** The design's MANUFACTURE data, made the first time it is asked for when `make`. */
export function camData(data, make = false) {
  if (!data.cam && make) data.cam = { setups: [], tools: {} };
  const c = data.cam;
  if (c) { if (!Array.isArray(c.setups)) c.setups = []; if (!c.tools || typeof c.tools !== 'object') c.tools = {}; }
  return c || null;
}
export const setupsOf = (data) => data.cam?.setups || [];
export const setupOf = (data, id) => setupsOf(data).find((s) => s.id === id) || null;
export const opOf = (data, id) => { for (const s of setupsOf(data)) { const o = s.ops.find((x) => x.id === id); if (o) return { setup: s, op: o }; } return null; };
export const docTool = (data, id) => data.cam?.tools?.[id] || null;

export function newSetup(kind, { id, name = 'Setup1', machine = null, material = 'aluminum' } = {}) {
  const turn = kind === 'turn';
  const m = machineOf(machine, kind);
  return {
    id, name, kind: turn ? 'turn' : 'mill', machine: m.id, post: m.post, material, programNumber: turn ? 2001 : 1001, programName: '',
    wcs: turn ? { zAxis: '+Z', origin: 'model-front', offset: 54 } : { zAxis: '+Z', xAxis: '+X', origin: 'stock', level: 'top', spot: 'front-left', offset: 54 },
    stock: turn ? { mode: 'cylinder', radial: '0.0625 in', front: '0.05 in', back: '1.5 in', diameter: '' } : { mode: 'box', side: '0.0625 in', top: '0.05 in', bottom: '0 in', radial: '0.0625 in', body: null },
    model: [], fixtures: [], place: { x: m.home?.x ?? 0, y: m.home?.y ?? 0, zTable: '2 in' }, ops: [],
  };
}

/**
 * The ranges the fields keep to (0.121: the AI's negative stepover reached the toolpath as "Invalid array length", a
 * stepdown of 0 went through): { gt (more than), min, max, int } by field key, checked by the dialog as it is filled,
 * by opNumbers for everyone else. -> words for what is wrong, or null.
 */
const RANGES = {
  stepover: { gt: 0 }, stepdown: { gt: 0 }, load: { gt: 0 }, tolerance: { gt: 0, max: 0.1 }, helixR: { gt: 0 }, rampAngle: { gt: 0, max: 90 },
  extension: { min: 0 }, finishStock: { gt: 0 }, tabWidth: { gt: 0 }, tabHeight: { gt: 0 }, tabCount: { min: 1, max: 100, int: true },
  finishPasses: { min: 0, max: 20, int: true }, passes: { min: 1, max: 50, int: true }, pitch: { gt: 0 }, peck: { min: 0 }, dwell: { min: 0, max: 60 },
  breakthrough: { min: 0 }, width: { gt: 0 }, tipOffset: { min: 0 }, leadR: { gt: 0 }, depth: { min: 0 }, spotDia: { min: 0 }, dMin: { min: 0 }, dMax: { gt: 0 },
  slopeMin: { min: 0, max: 90 }, slopeMax: { min: 0, max: 90 }, overrun: { min: 0 }, pastCenter: { min: 0 }, firstCut: { gt: 0 }, spring: { min: 0, max: 10, int: true },
  length: { min: 0 },
};
const rangeNum = (f, v) => (f.kind === 'angle' ? `${+v.toFixed(4)} deg` : f.kind === 'count' ? String(+v.toFixed(4)) : `${+v.toFixed(4)}"`);
export function fieldProblem(f, v) {
  const r = RANGES[f.key];
  if (!r || typeof v !== 'number') return null;
  if (!Number.isFinite(v)) return `${f.label}: not a value`;
  const one = (x) => rangeNum(f, x);
  if (r.int && Math.abs(v - Math.round(v)) > 1e-9) return `${f.label}: a whole number`;
  if (r.gt !== undefined && !(v > r.gt)) return `${f.label}: more than ${one(r.gt)}${r.max !== undefined ? ` and at most ${one(r.max)}` : ''}`;
  if (r.min !== undefined && v < r.min - 1e-12) return `${f.label}: ${r.max !== undefined ? `${one(r.min)} to ${one(r.max)}` : `${one(r.min)} or more`}`;
  if (r.max !== undefined && v > r.max + 1e-12) return `${f.label}: ${r.min !== undefined ? `${one(r.min)} to ${one(r.max)}` : `at most ${one(r.max)}`}`;
  return null;
}
/** The spindle and the feeds an operation asks for, against its machine: words for what is wrong, or null. */
export function feedProblem(feeds, machine, turn) {
  const n = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
  const rpm = n(feeds.rpm), feed = n(feeds.feed), sfm = n(feeds.sfm), ipr = n(feeds.ipr), plunge = n(feeds.plunge);
  const maxRpm = machine?.maxRpm || 10000, maxFeed = machine?.maxFeed || 500;
  if (rpm !== null && !(rpm > 0 && rpm <= maxRpm)) return `Spindle Speed (rpm): more than 0 and at most ${maxRpm} rpm (the ${machine?.name || 'machine'}'s top speed)`;
  if (feed !== null && !(feed > 0 && feed <= maxFeed)) return `Cutting Feed (in/min): more than 0 and at most ${maxFeed} in/min (the ${machine?.name || 'machine'}'s top feed)`;
  if (plunge !== null && !(plunge > 0 && plunge <= maxFeed)) return `Plunge Feed (in/min): more than 0 and at most ${maxFeed} in/min (the ${machine?.name || 'machine'}'s top feed)`;
  if (sfm !== null && !(sfm > 0 && sfm <= 5000)) return 'Surface Speed (SFM): more than 0 and at most 5000';
  if (ipr !== null && !(ipr > 0 && ipr <= 0.1)) return `Feed per Rev: more than 0 and at most 0.1${turn ? ' in/rev' : ''}`;
  return null;
}

/**
 * An operation's numbers: every expression worked out (evalExpr(text, kind) -> number), the tool and its feeds with the
 * operation's own overrides. -> { P, tool, feeds } or throws in words naming the field.
 */
export function opNumbers(op, setup, tool, machine, prefs, evalExpr) {
  const P = { type: op.type };
  const val = (f, v) => {
    if (f.kind === 'bool') return !!v;
    if (f.kind === 'choice' || f.kind === 'text' || f.kind === 'faces' || f.kind === 'edges') return v;
    if (v === '' || v === null || v === undefined) return undefined;
    if (typeof v === 'number') return v;
    try { return evalExpr(String(v), f.kind === 'angle' ? 'angle' : f.kind === 'count' ? 'count' : 'length'); } catch (e) { throw new Error(`${f.label}: ${e.message || e}`); }
  };
  for (const f of OP_FIELDS[op.type] || []) {
    const v = val(f, op.params?.[f.key] ?? f.def(tool));
    const bad = v !== undefined ? fieldProblem(f, v) : null;
    if (bad) throw new Error(bad);
    if (v !== undefined) P[f.key] = v;
  }
  if (P.dMax !== undefined && P.dMin !== undefined && P.dMax < P.dMin) throw new Error('Largest Diameter: not less than the Smallest Diameter');
  // zero means "the model's own" for these
  for (const k of ['depth', 'length', 'spotDia']) if (P[k] === 0) delete P[k];
  if (op.params?.heights) {
    P.heights = {};
    for (const [k, h] of Object.entries(op.params.heights)) {
      let off = 0;
      try { off = typeof h.offset === 'number' ? h.offset : evalExpr(String(h.offset ?? '0 in'), 'length'); } catch (e) { throw new Error(`${k[0].toUpperCase()}${k.slice(1)} Height: ${e.message || e}`); }
      P.heights[k] = { from: h.from, offset: off };
    }
  }
  const lib = feedsFor(tool, setup.material, machine, prefs, { engage: op.type.startsWith('adaptive') ? P.load : null });
  const ov = op.feeds || {};
  const num = (v) => (v === '' || v === null || v === undefined ? null : typeof v === 'number' ? v : evalExpr(String(v), 'count'));
  const feeds = { ...lib };
  const asked = {};
  for (const k of ['rpm', 'feed', 'plunge', 'sfm', 'ipr']) asked[k] = num(ov[k]);
  const fbad = feedProblem(asked, machine, isTurnOp(op.type));
  if (fbad) throw new Error(fbad);
  for (const k of ['rpm', 'feed', 'plunge', 'sfm', 'ipr']) { const v = asked[k]; if (v !== null && v > 0) feeds[k] = v; }
  if (num(ov.feed) && !num(ov.plunge)) { feeds.plunge = Math.round(feeds.feed * 0.4 * 10) / 10; feeds.ramp = Math.round(feeds.feed * 0.7 * 10) / 10; }
  feeds.lead = Math.round(feeds.feed * 0.6 * 10) / 10 || feeds.feed;
  return { P, tool, feeds };
}

/** A stock or setup expression as inches ('' -> null). */
export function lengthOf(v, evalExpr) {
  if (v === '' || v === null || v === undefined) return null;
  if (typeof v === 'number') return v;
  return evalExpr(String(v), 'length');
}
/** The setup with its expressions worked out (what model.js reads). */
export function setupNumbers(setup, evalExpr) {
  const st = {};
  for (const [k, v] of Object.entries(setup.stock || {})) st[k] = k === 'mode' || k === 'body' ? v : lengthOf(v, evalExpr);
  return { ...setup, stock: st, place: { x: Number(setup.place?.x) || 0, y: Number(setup.place?.y) || 0, zTable: lengthOf(setup.place?.zTable ?? 0, evalExpr) ?? 0 } };
}

export { MATERIALS, POSTS };
