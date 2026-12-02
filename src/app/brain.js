// The brain's job (0.37.0, decision 19): the big local model given a short list of AlmostCAD's own tools, by
// workspace. Each tool is a thin wrapper over app.automation.call (the same queued, undoable calls the MCP bridge
// makes), with a schema the loop checks before anything runs. The loop itself is src/core/agentloop.js; the model is
// reached through the main process (host.aiChat: the brain server set in Preferences > Local AI).
//
//   brainTools(app)                -> the tools for where the person is (TAKEOFF: the takeoff; else: the design)
//   runBrain(app, ask, { onStep, askPerson, signal, history }) -> runAgent's result
//
// Rules: nothing here reads a drawing or a job file itself; every change is one of the automation's own calls, each
// one undo step (show / hide is not one, so it is not on the list). The brain never saves, exports or deletes a
// takeoff: those tools are not on its list.

import { runAgent, systemPrompt } from '../core/agentloop.js';
import { host } from '../io/host.js';
import { itemInfo, runSizes } from '../takeoff/engine.js';
import { runLength, sizeText } from '../takeoff/job.js';
import { TOOLS } from '../automation/tools.js';
import { ductEnds } from '../commands/duct.js';

const r1 = (v) => Math.round(v * 10) / 10;
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const str = (description) => ({ type: 'string', description });

/** A call to the automation: its result, or the error as an exception (the loop hands it to the model). */
async function call(app, method, params = {}) {
  const r = await app.automation.call(method, params);
  if (!r || r.ok === false) throw new Error(r && r.error ? String(r.error) : `${method} failed`);
  return r.result;
}

// ───────────────────────────── DESIGN (0.38: the brain models) ─────────────────────────────

/** The automation's own schema for a tool (the MCP bridge's), locked: the keys it names and no others. */
const realSchema = (name) => { const t = TOOLS.find((x) => x.name === name); return t ? { ...t.inputSchema, additionalProperties: t.inputSchema.additionalProperties ?? false } : obj({}); };

/** The dialog's own kinds of input: a model reads their form from the type (the notes of these go). */
const PLAIN_INPUTS = new Set(['value', 'dropdown', 'seg', 'check', 'text', 'selection']);

/**
 * describe_command's answer, slimmed for the model: each input's id, label, type, what a selection accepts, the
 * options' values (12 at most), the default. The labels of the options and the long notes go: a transition's full
 * answer is 6 KB, the loop cuts a result at 6 KB.
 */
function slimDescribe(d) {
  if (!d || !Array.isArray(d.inputs)) return d;
  const inputs = d.inputs.map((i) => {
    const o = { id: i.id, label: i.label, type: i.type };
    if (i.accepts) o.accepts = i.accepts;
    if (i.required && i.shown !== false) o.required = true;
    if (i.multiple) o.multiple = true;
    if (Array.isArray(i.options)) { const vals = i.options.map((x) => x.value); o.options = vals.length > 12 ? [...vals.slice(0, 12), `… ${vals.length - 12} more`] : vals; }
    if (i.expression !== undefined) o.default = i.expression; else if (i.value !== undefined && i.type !== 'selection') o.default = i.value; else if (i.current) o.default = i.current;
    if (i.shown === false) o.shown = false;
    // an input of its own kind (the Fillet's Radius Points list) keeps its note: its form is not a guess
    if (i.hint && !PLAIN_INPUTS.has(i.type)) o.hint = i.hint;
    return o;
  });
  return { command: d.command, label: d.label, inputs, note: 'Give add_feature inputs by id; an input with shown false applies only with the option that shows it.' };
}

/** The duct fittings' openings, by body: which are open (a next fitting connects there) and their sizes. */
function ductOpenings(app) {
  const out = {};
  let ends = [];
  try { ends = ductEnds(app); } catch { ends = []; }
  for (const e of ends) {
    const name = app.doc.bodyState(e.bodyId)?.name || e.bodyId;
    (out[name] ||= []).push({ end: e.id, size: e.dia ? `${r1(e.dia)}Ø` : `${r1(e.w)}x${r1(e.d)}`, ...(e.open ? { open: true } : { connected: true }) });
  }
  return out;
}

const REF = 'A reference: "XY" / "XZ" / "YZ" (a plane), {"body": "Body1"}, {"body": "Body1", "face": {"normal": [0, 0, 1]}}, {"body": "Body1", "edge": {"near": [x, y, z]}} or {"point": [x, y, z]}.';

function designTools(app) {
  return [
    {
      name: 'get_design',
      description: 'The design: its name, the timeline (features in order with their status), the bodies, the user parameters (name, expression, value), the machine axes and what is selected.',
      parameters: obj({}),
      run: async () => {
        const s = await call(app, 'get_state');
        const openings = ductOpenings(app);
        // each feature's own parameters (a duct's W / D / L, an extrude's distance): name, value, what it is
        const params = app.doc.data.params || {};
        const idOf = new Map((app.doc.data.features || []).map((f) => [f.name, f.id]));
        const ownParams = (name) => { const id = idOf.get(name); return id ? Object.entries(params).filter(([, p]) => !p.user && p.owner === id).map(([n, p]) => ({ name: n, value: r1(app.doc.paramValue(n)), ...(p.comment ? { is: p.comment } : {}) })) : []; };
        return {
          document: s.document, workspace: s.workspace,
          timeline: (s.timeline || []).map((f) => ({ name: f.name, type: f.type, ...(f.status && f.status !== 'ok' ? { status: f.status, error: f.error } : {}), ...(ownParams(f.name).length ? { parameters: ownParams(f.name) } : {}) })),
          bodies: (s.bodies || []).map((b) => ({ name: b.name, kind: b.kind, ...(b.size_display ? { size: b.size_display } : {}), ...(b.visible === false ? { hidden: true } : {}), ...(b.component ? { component: b.component } : {}), ...(openings[b.name] ? { duct_openings: openings[b.name] } : {}) })),
          user_parameters: (s.parameters || []).map((p) => ({ name: p.name, expression: p.expression, value: p.value, ...(p.comment ? { comment: p.comment } : {}) })),
          sketches: (s.sketches || []).map((k) => ({ name: k.name, plane: k.plane, profiles: k.profiles })),
          machine_axes: (s.machine_axes || []).map((a) => ({ name: a.name, axis: a.axis, kind: a.kind, position: a.position, travel: a.travel, unit: a.unit })),
          selection: s.selection || [],
          ...(s.engine ? { engine: s.engine } : {}),
        };
      },
    },
    {
      name: 'describe_command',
      description: 'A modeling command\'s inputs (ids, what each selection accepts, options, defaults). Call it before add_feature with a command you have not used in this conversation. Solid: extrude, revolve, hole, fillet, chamfer, shell, box, cylinder. Sheet metal: sm.flange (a base flange from a profile, or a flange on sheet edges). Duct (connect each to an open end of the one before): duct.straight, duct.transition, duct.radiusElbow, duct.sqThroatElbow, duct.sqElbow, duct.tee, duct.cross, duct.tap, duct.endCap, duct.boot, duct.sqToRound, duct.roundStraight, duct.goreElbow, duct.reducer, duct.roundTee, duct.lateral, duct.roundCross, duct.roundCap.',
      parameters: obj({ command: str('The command id, e.g. extrude or duct.transition.') }, ['command']),
      run: async (a) => slimDescribe(await call(app, 'describe_command', { command: a.command })),
    },
    {
      name: 'create_sketch',
      description: 'A sketch on a plane ("XY" the floor, "XZ" the front, "YZ" the side) or on a planar face ({"body": "Body1", "face": {"normal": [0, 0, 1]}} is the top face) with its geometry in one call; sizes become driving dimensions. Returns the sketch name, the ids of the geometry, its closed profiles ({"sketch": "Sketch1"} selects the outer ones) and its points ({"sketch": "Sketch2", "point": "hole1"}).',
      parameters: realSchema('create_sketch'),
      run: (a) => call(app, 'create_sketch', a),
    },
    {
      name: 'get_sketch',
      description: 'One sketch: its geometry with ids, closed profiles, points and dimensions (parameter names and values).',
      parameters: realSchema('get_sketch'),
      run: (a) => call(app, 'get_sketch', a),
    },
    {
      name: 'add_feature',
      description: 'Run a modeling command on the design: fill its inputs by id (describe_command lists them) and press OK. Selections take references: a sketch profile {"sketch": "Sketch1"}, a sketch point {"sketch": "Sketch2", "point": "hole1"}, a face {"body": "Body1", "face": {"normal": [0, 0, 1]}}, edges {"body": "Body1", "edges": {"parallel": [0, 0, 1]}} or {"body": "Body1", "edges": {"on_face": {"normal": [0, 0, 1]}}}, a duct opening {"body": "Straight 1", "end": "b"} or {"body": "Straight 1", "end": "open"}. Values carry units ("1/8 in", "45 deg"). A command that fails is taken off again and the error comes back. One undo step.',
      parameters: realSchema('add_feature'),
      run: (a) => call(app, 'add_feature', a),
    },
    {
      name: 'edit_feature',
      description: 'Change a feature\'s inputs (the same ids and references as add_feature); the rest stay. The model rebuilds. One undo step.',
      parameters: realSchema('edit_feature'),
      run: (a) => call(app, 'edit_feature', a),
    },
    {
      name: 'find_geometry',
      description: 'A body\'s faces, edges or vertices with their index, center, normal or direction and size, for references (by normal, direction or nearest point).',
      parameters: realSchema('find_geometry'),
      run: (a) => call(app, 'find_geometry', a),
    },
    {
      name: 'get_feature',
      description: 'One timeline feature: its type, inputs, the parameters it owns (expressions and values), its status or error, the bodies it made.',
      parameters: obj({ feature: str('The feature\'s name, e.g. Extrude1.') }, ['feature']),
      run: (a) => call(app, 'get_feature', a),
    },
    {
      name: 'get_body',
      description: 'One body: its kind (solid, sheet, frame, duct), volume, area, bounding box, weight in steel, sheet metal thickness or steel section.',
      parameters: obj({ body: str('The body\'s name, e.g. Body1.') }, ['body']),
      run: (a) => call(app, 'get_body', a),
    },
    {
      name: 'set_parameter',
      description: 'Set a parameter\'s expression: a user parameter (W = "24 in", or an expression like "W / 2") or a feature\'s own (d1, listed under the feature in get_design). Only a parameter the design has: a name it does not have is a question for the person. The model rebuilds; one undo step.',
      parameters: obj({ name: str('The parameter\'s name.'), expression: str('The expression, with units: "24 in", "90 deg", "W / 2".'), comment: str('A note on what it is for (optional).') }, ['name', 'expression']),
      run: (a) => call(app, 'set_parameter', a),
    },
    {
      name: 'fab_check',
      description: 'Check the design against the shop (flanges too short for the brake, holes too close to a bend, bolts too long, parts running into each other...): every finding with its severity, the parts and what to fix.',
      parameters: obj({}),
      run: () => call(app, 'fab_check', {}),
    },
    {
      name: 'undo',
      description: 'Undo the last change (one step), like Ctrl+Z.',
      parameters: obj({}),
      run: () => call(app, 'undo', { steps: 1 }),
    },
  ];
}

const DESIGN_RULES = [
  'A solid part: create_sketch on XY with sizes, then add_feature extrude with profiles {"sketch": "<its name>"} and d1 the thickness (or add_feature box for a plain block). A plate given in inches is an extrude; a gauge (20 ga) is sheet metal: sm.flange with a profile makes the base flange, sm.flange with sheet edges and height adds a flange on them.',
  'Holes: a sketch of points on the top face ({"body": "<the body>", "face": {"normal": [0, 0, 1]}}), then add_feature hole with points [{"sketch", "point"}] and dia.',
  'Duct: each fitting is add_feature with a duct.* command; the first one starts at a point: conn {"point": [x, y, z]} with dir ("+X" ... "-Z") and its sizes; conn {"body": "<the duct>", "end": "open"} connects the next to the open end of the one before (get_design lists each duct\'s openings and which are open); toward ("+X" ... "-Z", "up", "down") says which way an elbow turns or a tee\'s branch leaves; W / D are its sizes at side A, W2 / D2 at side B on a transition. A size or gauge the person gives is used as given; one the ask leaves out is a question, not a guess.',
  'Nothing here moves a duct. A fitting asked for "between" two ducts goes on the open end of the first; say that the second was not moved, and stop. Once a feature is made right, answer: do not undo and remake it.',
  'A parameter named in the ask that the design does not have is a question for the person, not a new parameter. A feature\'s own parameters (a duct\'s width) are listed under it in get_design: set_parameter changes them. When the ask names no body and more than one could be meant, ask_person: never pick one.',
  'Call describe_command before a command you have not used in this conversation. Expressions carry their units ("24 in", "3 mm", "45 deg"). Describe a body by its name as get_design lists it.',
];

// ───────────────────────────── TAKEOFF ─────────────────────────────

const SIZE = 'A duct size as the drawing writes it: 16x12 (rectangular, inches), 10Ø (round) or 36x28 FO (flat oval).';
const RUN = 'The run\'s id as get_takeoff lists it, e.g. SA-1.';
const line = (run) => [{ run, kind: 'line' }];
const sizeOk = (s) => (/^\d+(\.\d+)?\s*[x×]\s*\d+(\.\d+)?(\s*FO)?$/i.test(s) || /^\d+(\.\d+)?\s*(Ø|ø|dia|round)?$/i.test(s) ? null : `${s} is not a duct size (16x12, 10Ø or 36x28 FO)`);
const endWords = (e) => (!e ? undefined : [e.k, e.on ? `on ${e.on}` : '', e.to ? `to ${e.to}` : '', e.with ? `with ${e.with}` : ''].filter(Boolean).join(' '));

/** The takeoff as the brain reads it: every item with what the list says about it, and where runs come from and go. */
function takeoffSummary(app, state) {
  const w = app.takeoffWs;
  const job = w?.job;
  if (!job) return { takeoff: null, note: 'No takeoff is open. The person opens one in the TAKEOFF workspace.' };
  const read = new Set((state.order || []).filter((o) => o.read).map((o) => o.item));
  const status = new Map((state.order || []).map((o) => [o.item, o.status]));
  const fed = new Map();
  for (const t of job.terminals) if (t.feed?.run) fed.set(t.tag, t.feed.run);
  return {
    takeoff: state.takeoff,
    sheet: state.sheet ? { name: state.sheet.name, page: state.sheet.page, scale: state.sheet.scale } : null,
    problems: state.problems,
    runs: job.runs.map((r) => ({ id: r.id, system: r.sys, sizes: runSizes(r), length_ft: r1(runLength(r, job) / 12), from: endWords(r.start), to: endWords(r.end), ...(read.has(`run:${r.id}`) ? {} : { not_built: true }), ...(status.get(`run:${r.id}`) ? { worst_problem: status.get(`run:${r.id}`) } : {}) })),
    vavs: job.vavs.map((v) => ({ id: v.tag, cfm: v.cfm, ...(v.inlet ? { inlet: typeof v.inlet === 'object' ? sizeText(v.inlet) : v.inlet } : {}), ...(v.rooms?.length ? { rooms: v.rooms } : {}), ...(read.has(`vav:${v.tag}`) ? {} : { not_built: true }) })),
    air_devices: job.terminals.map((t) => ({ id: t.tag, kind: t.kind, system: t.sys, type: t.type, cfm: t.cfm, ...(t.neck ? { neck: sizeText(t.neck) } : {}), ...(fed.get(t.tag) ? { fed_by: fed.get(t.tag) } : {}), ...(t.vav ? { box: t.vav } : {}), ...(t.room ? { room: t.room } : {}), ...(read.has(`terminal:${t.tag}`) ? {} : { not_built: true }) })),
    equipment: job.equipment.map((e) => ({ id: e.tag, type: e.type, cfm: e.cfm })),
    rooms: (job.rooms || []).map((r) => ({ number: r.number, name: r.name, ...(r.servedBy ? { served_by: r.servedBy } : {}) })),
    about: Object.fromEntries((state.order || []).slice(0, 80).map((o) => [o.item, itemInfo(job, o.item).sub])),
  };
}

function takeoffTools(app) {
  const edit = (params) => call(app, 'takeoff', { action: 'edit', ...params });
  return [
    {
      name: 'get_takeoff',
      description: 'The takeoff: its name and sheet, the problems tally, every duct run (id, system, sizes, length, where it starts and ends), VAV box (id, cfm, inlet, rooms), air device (id, kind, type, cfm, the run that feeds it, its box), unit and room.',
      parameters: obj({}),
      run: async () => takeoffSummary(app, await call(app, 'takeoff', { action: 'state' })),
    },
    {
      name: 'get_problems',
      description: 'What the checks found on the takeoff: kind (connection, ceiling, clash, airflow, count), severity (error, warning, note), the words, the items.',
      parameters: obj({ kinds: { type: 'array', items: { type: 'string', enum: ['connection', 'ceiling', 'clash', 'airflow', 'count'] }, description: 'Only these kinds (optional).' } }),
      run: async (a) => { const r = await call(app, 'takeoff', { action: 'problems', ...(a.kinds?.length ? { kinds: a.kinds } : {}) }); return r.problems; },
    },
    {
      name: 'get_pieces',
      description: 'One item fitting by fitting (straights, elbows, transitions, taps, caps) with each piece\'s ref, size, ends and length.',
      parameters: obj({ item: str('The item: "run:SA-1", "vav:VAV-1" or "terminal:D1".') }, ['item']),
      run: (a) => call(app, 'takeoff', { action: 'pieces', item: a.item }),
    },
    {
      name: 'set_size',
      description: 'Change a duct run\'s size along its whole line (the fittings on each side follow). One undo step.',
      parameters: obj({ run: str(RUN), size: str(SIZE) }, ['run', 'size']),
      check: (a) => sizeOk(a.size),
      run: (a) => edit({ op: 'size', pieces: line(a.run), size: a.size }),
    },
    {
      name: 'set_system',
      description: 'Change a duct run\'s air system: SA supply, RA return, EA exhaust, OA outside air, TA transfer. One undo step.',
      parameters: obj({ run: str(RUN), system: { type: 'string', enum: ['SA', 'RA', 'EA', 'OA', 'TA'] } }, ['run', 'system']),
      run: (a) => edit({ op: 'system', pieces: line(a.run), system: a.system }),
    },
    {
      name: 'set_height',
      description: 'Set a duct run\'s height above the floor (its bottom unless at says top or middle), inches. One undo step.',
      parameters: obj({ run: str(RUN), inches: { type: 'number', description: 'Inches above the floor.' }, at: { type: 'string', enum: ['bottom', 'top', 'middle'] } }, ['run', 'inches']),
      check: (a) => (a.inches <= 0 || a.inches > 1200 ? 'the height is inches above the floor (0 to 1200)' : null),
      run: (a) => edit({ op: 'elevation', pieces: line(a.run), value: a.inches, ...(a.at ? { at: a.at } : {}) }),
    },
    {
      name: 'set_tag',
      description: 'Tag an item with the shop\'s words (the scope AlmostCAM sorts by): drawing, floor, system, change_order, user1 or user2. One undo step.',
      parameters: obj({ item: str('The item: "run:SA-1", "vav:VAV-1" or "terminal:D1".'), key: { type: 'string', enum: ['drawing', 'floor', 'system', 'change_order', 'user1', 'user2'] }, words: str('The tag\'s words, at most 60 characters ("" takes it off).') }, ['item', 'key', 'words']),
      check: (a) => (!/^(run|vav|terminal|equipment):./.test(a.item) ? 'item is "run:SA-1", "vav:VAV-1", "terminal:D1" or "equipment:RTU-1"' : a.words.length > 60 ? 'the tag is at most 60 characters' : null),
      run: (a) => {
        const [kind, id] = [a.item.slice(0, a.item.indexOf(':')), a.item.slice(a.item.indexOf(':') + 1)];
        const piece = kind === 'run' ? { run: id, kind: 'line' } : kind === 'terminal' ? { terminal: id, part: 'device' } : { [kind]: id };
        return edit({ op: 'scope', pieces: [piece], key: a.key, value: a.words });
      },
    },
    {
      name: 'add_tee',
      description: 'Add a tee or tap off a duct run at a point along it, on its left or right (looking along the run). One undo step.',
      parameters: obj({ run: str(RUN), point: { type: 'array', items: { type: 'number' }, description: '[x, y] inches in plan, on the run (get_pieces gives its straights\' ends).' }, side: { type: 'string', enum: ['left', 'right'] }, size: str(`The branch's size (optional). ${SIZE}`), angle: { type: 'number', enum: [90, 45], description: '90 a tee or tap (default), 45 a Y.' } }, ['run', 'point', 'side']),
      check: (a) => (a.point.length !== 2 ? 'point is [x, y]' : a.size ? sizeOk(a.size) : null),
      run: async (a) => {
        const pcs = await call(app, 'takeoff', { action: 'pieces', item: `run:${a.run}` });
        const list = Array.isArray(pcs) ? pcs : pcs.pieces || [];
        const straights = list.filter((p) => p.kind === 'straight' && p.from_in && p.to_in);
        const near = (p) => { const [ax, ay] = p.from_in, [bx, by] = p.to_in, [x, y] = a.point; const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)); return Math.hypot(ax + t * dx - x, ay + t * dy - y); };
        const s = straights.map((p) => ({ p, d: near(p) })).sort((u, v) => u.d - v.d)[0];
        if (!s || s.d > 24) throw new Error(`no straight of ${a.run} runs within 2 ft of [${a.point.join(', ')}]: get_pieces lists where they are`);
        return edit({ op: 'tee', pieces: [s.p.ref], point: a.point, side: a.side, angle: a.angle || 90, ...(a.size ? { size: a.size } : {}) });
      },
    },
    {
      name: 'recheck_heights',
      description: 'Work the duct heights out again under the ceiling and structure (heights set by hand stay).',
      parameters: obj({ ceiling_in: { type: 'number', description: 'The ceiling above the floor, inches (optional).' }, structure_in: { type: 'number', description: 'The bottom of the structure above the floor, inches (optional).' } }),
      run: (a) => call(app, 'takeoff', { action: 'heights', ...(a.ceiling_in ? { ceiling: a.ceiling_in } : {}), ...(a.structure_in ? { structure: a.structure_in } : {}) }),
    },
    {
      name: 'undo',
      description: 'Undo the last change (one step), like Ctrl+Z.',
      parameters: obj({}),
      run: () => call(app, 'undo', { steps: 1 }),
    },
  ];
}

const TAKEOFF_RULES = [
  'A run is named by its id (SA-1). An air device is fed by the run its fed_by names; a VAV box sits between the run that ends at it (vav_in) and the run that starts from it (vav_out).',
  'When the ask names no run and more than one could be meant ("resize the duct"), call ask_person: never pick one.',
  'Sizes are written as the drawing writes them: 16x12, 10Ø, 36x28 FO. Heights are inches above the floor.',
  'A size, system or height the person gives is used as given; one the ask leaves out is a question, not a guess.',
];

// ───────────────────────────── the job ─────────────────────────────

/** The tools and the words for where the person is. */
export function brainTools(app) {
  if (app.workspace === 'takeoff' && app.takeoffWs) return { tools: takeoffTools(app), where: 'the TAKEOFF workspace: a takeoff of an HVAC drawing set rebuilt in 3D over its sheet and checked', rules: TAKEOFF_RULES };
  return { tools: designTools(app), where: `the ${String(app.workspace || 'design').toUpperCase()} workspace with a parametric design (a timeline of features, bodies, user parameters)`, rules: DESIGN_RULES };
}

/** The turn's words for a person: "<model> went quiet: nothing came from it for 60 seconds". */
const quietWords = (model, sec) => `${model || 'The brain'} went quiet: nothing came from it for ${sec} second${sec === 1 ? '' : 's'}`;

/**
 * The brain's chat through the main process: messages and tool definitions in, the model's turn out. The words come
 * as LM Studio writes them (onWords({ text, thinking })); a turn that was stopped, went quiet or was hung up on throws
 * with the words that did come in `partial` and its tool calls dropped - a call is only ever run once it arrived whole.
 */
export async function chatViaHost(messages, defs, onWords = null) {
  let off = null;
  // a shell without the listener (an older one, a stand-in) just answers whole
  if (typeof onWords === 'function') { try { off = host.onAiChatChunk((c) => onWords({ text: String(c?.text || ''), thinking: !!c?.thinking })); } catch { off = null; } }
  let r;
  try { r = await host.aiChat({ messages, tools: defs, maxTokens: 2000, stream: true }); } finally { try { off?.(); } catch { /* gone */ } }
  const partial = String(r?.content || '').trim();
  if (r?.ended === 'stopped') throw Object.assign(new Error('stopped'), { stopped: true, partial });
  // (the words Ask AI says in AlmostTakeoff for the same two endings)
  if (r?.ended === 'idle') throw Object.assign(new Error(`${quietWords(r.model, Math.round(r.idleSec || 0))}${partial ? '. What it wrote so far is kept above' : '. It may still be loading in LM Studio'}`), { partial, ended: 'idle' });
  if (r?.ended === 'cut') throw Object.assign(new Error(`LM Studio stopped answering in the middle${partial ? ': what it wrote so far is kept above' : ''}`), { partial, ended: 'cut' });
  return { content: r?.content || '', tool_calls: Array.isArray(r?.tool_calls) ? r.tool_calls : [] };
}

/**
 * One ask to the brain where the person is. onStep gets each step as it happens ({ kind: 'call' | 'result' |
 * 'words' | 'error' }); onWords({ text, thinking }) gets the brain's words as they are written; askPerson(question) resolves to the answer (null = closed); signal { aborted } stops it
 * between steps and Stop also cuts the request in flight (host.aiChatCancel). history: earlier turns of this
 * conversation (user / assistant messages only), so a follow-up ("and the other one too") makes sense.
 */
export async function runBrain(app, ask, { onStep = () => {}, onWords = null, askPerson = null, signal = null, history = [], chat = (m, d) => chatViaHost(m, d, onWords), maxSteps = 12 } = {}) {
  const { tools, where, rules } = brainTools(app);
  const system = systemPrompt({ where, rules });
  return runAgent({ ask, tools, chat, system, askPerson, onStep, signal, history, maxSteps });
}

/** The brain's settings as the panel needs them: is a model set, and where. */
export async function brainStatus() {
  let cfg = null;
  try { cfg = await host.aiConfig(); } catch { cfg = null; }
  const b = cfg?.brain || {};
  // no model named: the first that fits is picked at each ask (ai:chat), as Test does
  return { model: b.model || '', server: b.host ? `${b.host}:${b.port}` : String(b.port || 1234), ready: !!cfg };
}
