// Scripts and add-ins (0.113.0 c115a): the `almost` API's calls that are AI-control tool calls underneath (src/automation:
// the same operations, checks and answers the AI tools have). Each entry: path -> (args) => [tool, params]. Pure.
// The calls that are not tool calls (the ribbon, dialogs, the selection, files, events, transactions) are served by
// src/scripting/host.js; almost.d.ts documents all of them (test/scripting.test.mjs checks the two agree).

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const list = (v) => (v === undefined ? [] : [].concat(v));
/** A duct command id with its family's prefix: "straight" -> "duct.straight". */
const ductId = (c) => (String(c).startsWith('duct.') ? String(c) : `duct.${c}`);

export const TOOL_CALLS = {
  // ---- what is there
  'state': () => ['get_state', {}],
  'snapshot': (o) => ['snapshot', obj(o)],
  'measure': (a, b) => ['measure', b === undefined ? { a } : { a, b }],
  'bom': () => ['bill_of_materials', {}],
  'cutList': () => ['cut_list', {}],
  'fabCheck': (o) => ['fab_check', obj(o)],
  'exportFile': (o) => ['export', obj(o)],
  'undo': (steps = 1) => ['undo', { steps }],
  'redo': (steps = 1) => ['redo', { steps }],
  // ---- sketches
  'sketch.create': (spec) => ['create_sketch', obj(spec)],
  'sketch.edit': (sketch, spec) => ['edit_sketch', { ...obj(spec), sketch }],
  'sketch.get': (sketch) => ['get_sketch', { sketch }],
  // ---- features
  'features.add': (command, inputs, o) => ['add_feature', { command, inputs: obj(inputs), ...obj(o) }],
  'features.edit': (feature, inputs, o) => ['edit_feature', { feature, inputs: obj(inputs), ...obj(o) }],
  'features.remove': (features) => ['delete_features', { features: list(features) }],
  'features.suppress': (features, suppressed = true) => ['suppress_features', { features: list(features), suppressed: suppressed !== false }],
  'features.get': (feature) => ['get_feature', { feature }],
  'features.rename': (feature, name) => ['rename', { feature, name }],
  'features.marker': (o) => ['set_timeline_marker', obj(o)],
  'commands.list': () => ['list_commands', {}],
  'commands.describe': (command) => ['describe_command', { command }],
  // ---- bodies
  'bodies.get': (body) => ['get_body', { body }],
  'bodies.find': (o) => ['find_geometry', obj(o)],
  'bodies.rename': (body, name) => ['rename', { body, name }],
  'bodies.setVisible': (bodies, visible = true) => ['set_visibility', { bodies: list(bodies), visible: visible !== false }],
  'bodies.material': (bodies, material) => ['physical_material', { action: 'set', bodies: list(bodies), material }],
  'bodies.appearance': (o) => ['appearance', obj(o)],
  // ---- parameters
  // (0.118.0) kind: length (default), angle, count, scalar or text for a new parameter; "30 deg" makes an angle by itself
  'parameters.set': (name, expression, comment, kind) => {
    const k = kind ?? (/(\d|\s|^)(deg|rad)\b|°/i.test(String(expression)) ? 'angle' : undefined);
    return ['set_parameter', { name, expression: String(expression), ...(comment !== undefined && comment !== null ? { comment } : {}), ...(k !== undefined ? { kind: k } : {}) }];
  },
  'parameters.remove': (name) => ['delete_parameter', { name }],
  // ---- components and joints
  'components.add': (inputs) => ['add_feature', { command: 'component.new', inputs: obj(inputs) }],
  'components.assign': (bodies, component) => ['add_feature', { command: 'component.assign', inputs: { bodies: list(bodies), component } }],
  'components.run': (action, o) => ['component', { ...obj(o), action }],
  'joints.add': (inputs, o) => ['add_feature', { command: 'joint', inputs: obj(inputs), ...obj(o) }],
  'joints.motion': (o) => ['motion', obj(o)],
  // ---- sheet metal
  'sheetMetal.flange': (inputs, o) => ['add_feature', { command: 'sm.flange', inputs: obj(inputs), ...obj(o) }],
  'sheetMetal.flatPattern': (body) => ['flat_pattern', { body }],
  // ---- duct
  'duct.add': (command, inputs, o) => ['add_feature', { command: ductId(command), inputs: obj(inputs), ...obj(o) }],
  // ---- drawings
  'drawings.create': (o) => ['create_drawing', obj(o)],
  'drawings.dimensions': (o) => ['drawing_dimensions', obj(o)],
  'drawings.sheet': (o) => ['drawing_sheet', obj(o)],
  'drawings.layout': (o) => ['drawing_layout', obj(o)], // 0.118.0 c118v
  'drawings.exportFile': (o) => ['export_drawing', obj(o)],
  // ---- documents
  'document.save': (path) => ['document', { action: 'save', ...(path ? { path } : {}) }],
  'document.open': (path) => ['document', { action: 'open', path }],
  'document.create': (name) => ['document', { action: 'new', ...(name ? { name } : {}) }],
  'document.list': () => ['document', { action: 'list' }],
};

/** The calls served by the scripting host itself (not tool calls). */
export const HOST_CALLS = [
  'tools.call', 'evaluate', 'parameters.list', 'duct.openings',
  'selection.get', 'selection.set',
  'ui.addCommand', 'ui.removeCommand', 'ui.dialog', 'ui.toast', 'ui.confirm',
  'files.open', 'files.save', 'net.fetch',
  'events.listen', 'tx.begin', 'tx.end',
];

/** What the sandbox builds functions for (the worker adds its own: events.on/off, transaction, sleep). */
export const API_PATHS = Object.freeze([...Object.keys(TOOL_CALLS), ...HOST_CALLS]);

/** Calls that wait for the person (a dialog, a question, a file picker): the time limit stops while they are up. */
export const WAITS_ON_PERSON = new Set(['ui.dialog', 'ui.confirm', 'files.open', 'files.save', 'net.fetch']);

/** The events an add-in can run on, with what each hands over. */
export const EVENTS = Object.freeze({
  documentOpened: 'a design was opened: { name, file }',
  documentSaved: 'a design was saved: { name, file }',
  beforeClose: 'a design is about to close: { name, file, unsaved }',
  selectionChanged: 'what is picked changed: [references]',
  commandFinished: 'a command ended: { id, label, how: "ok" | "cancel" }',
});

