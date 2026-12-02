// src/app/brain.js: the brain's tool profiles over a stand-in automation - the right short list by workspace, every
// change one automation call with the piece references the takeoff edit takes, checks before anything runs, and a
// whole ask through the loop with a scripted model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { brainTools, runBrain } from '../src/app/brain.js';
import { TOOLS } from '../src/automation/tools.js';

const job = () => ({
  runs: [
    { id: 'SA-1', sys: 'SA', pts: [[0, 0], [240, 0]], segs: [{ size: { shape: 'rect', w: 24, d: 12 }, z: 100 }], start: { k: 'riser', on: 'RTU-1' }, end: { k: 'vav_in', on: 'VAV-1' } },
    { id: 'SA-2', sys: 'SA', pts: [[240, 0], [240, 120], [360, 120]], segs: [{ size: { shape: 'rect', w: 12, d: 10 }, z: 100 }, { size: { shape: 'rect', w: 12, d: 10 }, z: 100 }], start: { k: 'vav_out', on: 'VAV-1' }, end: { k: 'cap' } },
  ],
  vavs: [{ tag: 'VAV-1', cfm: 650, inlet: { shape: 'round', w: 8, d: 8 }, rooms: ['101'] }],
  terminals: [{ tag: 'D1', kind: 'diffuser', sys: 'SA', type: 'A', cfm: 250, neck: { shape: 'round', w: 8, d: 8 }, feed: { run: 'SA-2' }, vav: 'VAV-1', room: '101' }],
  equipment: [{ tag: 'RTU-1', type: 'RTU', cfm: 2000 }],
  rooms: [{ number: '101', name: 'OFFICE', servedBy: 'VAV-1' }],
});

/** A stand-in app: automation.call records every call and answers from a table. */
function fakeApp({ workspace = 'design', withJob = true } = {}) {
  const calls = [];
  const answers = {
    get_state: { document: { name: 'Bracket' }, workspace, timeline: [{ name: 'Sketch1', type: 'sketch', status: 'ok' }, { name: 'Extrude1', type: 'extrude', status: 'error', error: 'no profile' }, { name: 'Straight1', type: 'duct', status: 'ok' }], bodies: [{ name: 'Body1', kind: 'sheet', visible: true, size_display: '24" x 12" x 1/8"' }, { name: 'Straight 1', kind: 'duct', visible: true }], parameters: [{ name: 'W', expression: '24 in', value: 24 }], sketches: [{ name: 'Sketch1', plane: 'XY', profiles: 1 }], machine_axes: [], selection: [] },
    describe_command: { command: 'duct.transition', label: 'Transition / Offset', inputs: [{ id: 'conn', label: 'Connect To', type: 'selection', accepts: ['duct opening'], required: false, current: [{ body: 'Straight 1', end: 'b' }] }, { id: 'fabNum', label: 'Shop fitting #', type: 'dropdown', value: '', options: Array.from({ length: 20 }, (_, i) => ({ value: String(120 + i), label: `${120 + i} · Transition` })) }, { id: 'W', label: 'Width A', type: 'value', kind: 'length', expression: '20 in', value: 20 }, { id: 'to1', label: 'Object', type: 'selection', required: true, shown: false }], note: 'a long note' },
    takeoff: (p) => (p.action === 'state' ? { takeoff: { name: 'Job', items: 5, read: 4 }, sheet: { name: 'M-101', page: 3, scale: '1/8" = 1\'-0"' }, problems: { errors: 0, warnings: 1 }, order: [{ item: 'run:SA-1', read: true }, { item: 'run:SA-2', read: true, status: 'warning' }, { item: 'vav:VAV-1', read: true }, { item: 'terminal:D1' }] }
      : p.action === 'problems' ? { problems: [{ kind: 'airflow', severity: 'warning', text: 'slow', items: ['run:SA-2'] }] }
        : p.action === 'pieces' ? [{ ref: { run: 'SA-2', kind: 'straight', seg: 0 }, kind: 'straight', from_in: [240, 0, 100], to_in: [240, 120, 100] }, { ref: { run: 'SA-2', kind: 'elbow', vtx: 1 }, kind: 'elbow' }, { ref: { run: 'SA-2', kind: 'straight', seg: 1 }, kind: 'straight', from_in: [240, 120, 100], to_in: [360, 120, 100] }]
          : { ok: true }),
  };
  // the document: the duct's own parameters d1..d3 (owner = the feature's id), a duct body with two openings
  const doc = { data: { features: [{ id: 'sk1', name: 'Sketch1' }, { id: 'ex1', name: 'Extrude1' }, { id: 'du1', name: 'Straight1' }], params: { W: { expr: '24 in', user: true }, d1: { expr: '48 in', owner: 'du1', comment: 'Straight Width' }, d2: { expr: '12 in', owner: 'du1', comment: 'Straight Depth' }, d9: { expr: '1 in', owner: 'ex1', comment: 'Distance' } } }, paramValue: (n) => ({ W: 24, d1: 48, d2: 12, d9: 1 })[n], bodyState: (id) => ({ name: id === 'b-duct' ? 'Straight 1' : 'Body1' }) };
  return {
    calls, workspace, takeoffWs: withJob ? { job: job() } : null, doc,
    bodyList: [{ id: 'b-duct', kind: 'duct', meta: { duct: { ends: [{ id: 'a', w: 48, d: 12, o: [0, 0, 0], n: [-1, 0, 0] }, { id: 'b', w: 48, d: 12, o: [48, 0, 0], n: [1, 0, 0] }] } } }],
    automation: { call: async (method, params) => { calls.push([method, params]); const a = answers[method]; if (method === 'boom') return { ok: false, error: 'the kernel said no' }; return { ok: true, result: typeof a === 'function' ? a(params) : a === undefined ? { did: method } : a }; } },
  };
}
const names = (t) => t.tools.map((x) => x.name);
const tool = (t, n) => t.tools.find((x) => x.name === n);

test('the profiles: the design\'s tools anywhere but TAKEOFF; the takeoff\'s there; ten or fewer each; no save, export or delete', () => {
  const d = brainTools(fakeApp());
  assert.deepEqual(names(d), ['get_design', 'describe_command', 'create_sketch', 'get_sketch', 'add_feature', 'edit_feature', 'find_geometry', 'get_feature', 'get_body', 'set_parameter', 'fab_check', 'undo']);
  const t = brainTools(fakeApp({ workspace: 'takeoff' }));
  assert.deepEqual(names(t), ['get_takeoff', 'get_problems', 'get_pieces', 'set_size', 'set_system', 'set_height', 'set_tag', 'add_tee', 'recheck_heights', 'undo']);
  assert.ok(d.tools.length <= 12 && t.tools.length <= 10, 'the model profile holds twelve (probe 6: the brain held them), the takeoff ten');
  assert.match(t.where, /TAKEOFF/);
  assert.match(d.where, /DESIGN workspace/);
  assert.match(brainTools(fakeApp({ workspace: 'shop' })).where, /SHOP workspace/);
  assert.deepEqual(names(brainTools(fakeApp({ workspace: 'takeoff', withJob: false }))), names(d), 'TAKEOFF without the workspace loaded: the design\'s tools');
  for (const x of [...d.tools, ...t.tools]) {
    assert.ok(x.parameters.type === 'object' && x.parameters.additionalProperties === false, `${x.name} locks its keys`);
    if (['create_sketch', 'add_feature', 'edit_feature', 'find_geometry', 'get_sketch'].includes(x.name)) assert.deepEqual(x.parameters.properties, TOOLS.find((y) => y.name === x.name).inputSchema.properties, `${x.name}: the automation's own schema`);
    assert.ok(!/save|export|delete|remove|visib/.test(x.name), `${x.name}: no saving, deleting, or a change that is not an undo step`);
  }
  assert.ok(t.rules.some((r) => /ask_person/.test(r)), 'the probe\'s one miss (an ask that names no run) is a rule');
  assert.ok(d.rules.some((r) => /A plate given in inches is an extrude; a gauge/.test(r)) && d.rules.some((r) => /end": "open"/.test(r)) && d.rules.some((r) => /Nothing here moves a duct/.test(r)), 'probe 6\'s miss (a plate built as a flange), the duct rule, probe 7\'s loop (a fitting "between" two ducts)');
});

test('get_design trims the state to what the brain needs; get_takeoff lists runs with where they come from and go, devices with what feeds them', async () => {
  const app = fakeApp();
  const d = await tool(brainTools(app), 'get_design').run({});
  assert.deepEqual(d.timeline, [{ name: 'Sketch1', type: 'sketch' }, { name: 'Extrude1', type: 'extrude', status: 'error', error: 'no profile', parameters: [{ name: 'd9', value: 1, is: 'Distance' }] }, { name: 'Straight1', type: 'duct', parameters: [{ name: 'd1', value: 48, is: 'Straight Width' }, { name: 'd2', value: 12, is: 'Straight Depth' }] }], 'each feature with its own parameters (a duct\'s W / D)');
  assert.deepEqual(d.bodies, [{ name: 'Body1', kind: 'sheet', size: '24" x 12" x 1/8"' }, { name: 'Straight 1', kind: 'duct', duct_openings: [{ end: 'a', size: '48x12', open: true }, { end: 'b', size: '48x12', open: true }] }], 'a duct body with its openings');
  assert.deepEqual(d.user_parameters, [{ name: 'W', expression: '24 in', value: 24 }]);
  assert.deepEqual(d.sketches, [{ name: 'Sketch1', plane: 'XY', profiles: 1 }]);
  // describe_command slimmed: option values only (12 at most), defaults, a hidden required input not required, the note short
  const desc = await tool(brainTools(app), 'describe_command').run({ command: 'duct.transition' });
  assert.deepEqual(desc.inputs[0], { id: 'conn', label: 'Connect To', type: 'selection', accepts: ['duct opening'], default: [{ body: 'Straight 1', end: 'b' }] });
  assert.equal(desc.inputs[1].options.length, 13);
  assert.equal(desc.inputs[1].options[12], '… 8 more');
  assert.deepEqual(desc.inputs[2], { id: 'W', label: 'Width A', type: 'value', default: '20 in' });
  assert.deepEqual(desc.inputs[3], { id: 'to1', label: 'Object', type: 'selection', shown: false });
  assert.match(desc.note, /by id/);
  const t = fakeApp({ workspace: 'takeoff' });
  const k = await tool(brainTools(t), 'get_takeoff').run({});
  assert.equal(k.runs[0].id, 'SA-1');
  assert.equal(k.runs[0].sizes, '24×12', 'as the list writes it (parseSize reads × and x alike)');
  assert.equal(k.runs[0].length_ft, 20);
  assert.equal(k.runs[0].from, 'riser on RTU-1');
  assert.equal(k.runs[0].to, 'vav_in on VAV-1');
  assert.equal(k.runs[1].worst_problem, 'warning');
  assert.deepEqual(k.air_devices[0], { id: 'D1', kind: 'diffuser', system: 'SA', type: 'A', cfm: 250, neck: '8Ø', fed_by: 'SA-2', box: 'VAV-1', room: '101', not_built: true });
  assert.deepEqual(k.vavs[0], { id: 'VAV-1', cfm: 650, inlet: '8Ø', rooms: ['101'] });
  assert.deepEqual(k.rooms, [{ number: '101', name: 'OFFICE', served_by: 'VAV-1' }]);
  assert.match(k.about['run:SA-1'], /Supply/);
  assert.equal(k.sheet.page, 3);
  const none = fakeApp({ workspace: 'takeoff' });
  none.takeoffWs.job = null;
  assert.match((await tool(brainTools(none), 'get_takeoff').run({})).note, /No takeoff is open/);
});

test('the takeoff edits: whole-line references, the checks before a call, a tee on the straight nearest the point', async () => {
  const app = fakeApp({ workspace: 'takeoff' });
  const T = brainTools(app);
  await tool(T, 'set_size').run({ run: 'SA-2', size: '14x10' });
  assert.deepEqual(app.calls.at(-1), ['takeoff', { action: 'edit', op: 'size', pieces: [{ run: 'SA-2', kind: 'line' }], size: '14x10' }]);
  assert.match(tool(T, 'set_size').check({ run: 'SA-2', size: 'big' }), /not a duct size/);
  assert.equal(tool(T, 'set_size').check({ run: 'SA-2', size: '10Ø' }), null);
  assert.equal(tool(T, 'set_size').check({ run: 'SA-2', size: '36x28 FO' }), null);
  await tool(T, 'set_system').run({ run: 'SA-2', system: 'EA' });
  assert.deepEqual(app.calls.at(-1)[1], { action: 'edit', op: 'system', pieces: [{ run: 'SA-2', kind: 'line' }], system: 'EA' });
  await tool(T, 'set_height').run({ run: 'SA-2', inches: 108, at: 'top' });
  assert.deepEqual(app.calls.at(-1)[1], { action: 'edit', op: 'elevation', pieces: [{ run: 'SA-2', kind: 'line' }], value: 108, at: 'top' });
  assert.match(tool(T, 'set_height').check({ run: 'SA-2', inches: 0 }), /above the floor/);
  await tool(T, 'set_tag').run({ item: 'terminal:D1', key: 'floor', words: 'Level 2' });
  assert.deepEqual(app.calls.at(-1)[1], { action: 'edit', op: 'scope', pieces: [{ terminal: 'D1', part: 'device' }], key: 'floor', value: 'Level 2' });
  await tool(T, 'set_tag').run({ item: 'run:SA-1', key: 'drawing', words: 'M-101' });
  assert.deepEqual(app.calls.at(-1)[1].pieces, [{ run: 'SA-1', kind: 'line' }]);
  assert.match(tool(T, 'set_tag').check({ item: 'SA-1', key: 'floor', words: 'x' }), /item is/);
  // a tee: the pieces are looked up, the straight nearest the point is the one
  await tool(T, 'add_tee').run({ run: 'SA-2', point: [300, 120], side: 'left', size: '8x8' });
  assert.deepEqual(app.calls.at(-2), ['takeoff', { action: 'pieces', item: 'run:SA-2' }]);
  assert.deepEqual(app.calls.at(-1)[1], { action: 'edit', op: 'tee', pieces: [{ run: 'SA-2', kind: 'straight', seg: 1 }], point: [300, 120], side: 'left', angle: 90, size: '8x8' });
  await assert.rejects(tool(T, 'add_tee').run({ run: 'SA-2', point: [900, 900], side: 'left' }), /within 2 ft/);
  await tool(T, 'get_problems').run({ kinds: ['airflow'] });
  assert.deepEqual(app.calls.at(-1)[1], { action: 'problems', kinds: ['airflow'] });
  await tool(T, 'recheck_heights').run({ ceiling_in: 108 });
  assert.deepEqual(app.calls.at(-1)[1], { action: 'heights', ceiling: 108 });
  await tool(T, 'undo').run({});
  assert.deepEqual(app.calls.at(-1), ['undo', { steps: 1 }]);
});

test('the design edits go through the automation; a refused call is the error the model reads', async () => {
  const app = fakeApp();
  const D = brainTools(app);
  await tool(D, 'set_parameter').run({ name: 'W', expression: '30 in' });
  assert.deepEqual(app.calls.at(-1), ['set_parameter', { name: 'W', expression: '30 in' }]);
  await tool(D, 'add_feature').run({ command: 'duct.transition', inputs: { conn: { body: 'Straight 1', end: 'open' }, W: '48 in', W2: '36 in' } });
  assert.deepEqual(app.calls.at(-1), ['add_feature', { command: 'duct.transition', inputs: { conn: { body: 'Straight 1', end: 'open' }, W: '48 in', W2: '36 in' } }]);
  await tool(D, 'create_sketch').run({ plane: 'XY', geometry: [{ type: 'rectangle', id: 'plate', corner: [0, 0], size: ['24 in', '12 in'] }] });
  assert.equal(app.calls.at(-1)[0], 'create_sketch');
  await tool(D, 'find_geometry').run({ body: 'Body1', kind: 'edge', direction: [0, 0, 1] });
  assert.deepEqual(app.calls.at(-1)[1], { body: 'Body1', kind: 'edge', direction: [0, 0, 1] });
  app.automation.call = async () => ({ ok: false, error: 'W is not a parameter' });
  await assert.rejects(tool(D, 'set_parameter').run({ name: 'W', expression: '1' }), /W is not a parameter/);
});

test('runBrain: a whole ask through the loop with a scripted model - the system prompt names the workspace, the edit lands, the words come back', async () => {
  const app = fakeApp({ workspace: 'takeoff' });
  const seen = [];
  const turns = [
    { content: '', tool_calls: [{ id: 'c1', name: 'get_takeoff', arguments: '{}' }] },
    { content: '', tool_calls: [{ id: 'c2', name: 'set_size', arguments: '{"run":"SA-2","size":"14x10"}' }] },
    { content: 'SA-2 is 14x10 now.' },
  ];
  let i = 0;
  const chat = async (messages, defs) => { seen.push({ messages, defs }); return turns[i++]; };
  const steps = [];
  const r = await runBrain(app, 'Set SA-2 to 14x10', { chat, onStep: (s) => steps.push(s.kind), askPerson: async () => 'x' });
  assert.equal(r.answer, 'SA-2 is 14x10 now.');
  assert.equal(r.calls, 2);
  assert.deepEqual(steps, ['call', 'result', 'call', 'result', 'words']);
  assert.match(seen[0].messages[0].content, /TAKEOFF workspace[\s\S]*ask_person/);
  assert.equal(seen[0].defs.length, 11, 'the takeoff\'s ten tools and ask_person');
  assert.ok(app.calls.some(([m, p]) => m === 'takeoff' && p.op === 'size'));
});
