// (0.118.0) The tools a connection offers. All of them (63, about 60k tokens of descriptions, and about 9k of
// instructions) is a lot for a local model, so the bridge can be told to offer sets of them: the environment variable
// JDCAD_TOOLS is a comma list of set names and tool names ("model, print", "core, cam, scripts"); every set but pdf, vector and
// sets brings core with it. JDCAD_SHORT_INSTRUCTIONS=1 sends a short version of the instructions. Preferences > AI
// Control > Tools Offered writes both into the Claude Desktop entry. Unset: every tool and the full instructions, as
// before. Pure data and functions (the bridge and the Preferences page both read it).

/** The sets, in the order Preferences lists them. */
export const TOOL_SETS = Object.freeze({
  core: ['get_state', 'get_body', 'find_geometry', 'measure', 'undo', 'redo', 'snapshot', 'capture_image', 'document'],
  model: ['create_sketch', 'edit_sketch', 'add_feature', 'edit_feature', 'delete_features', 'set_parameter', 'get_feature', 'get_sketch'],
  print: ['print'],
  cam: ['cam'],
  cut: ['cut'],
  surfaces: ['form', 'surface_analysis', 'add_feature', 'edit_feature', 'create_sketch'],
  render: ['scene_light', 'render_to_file', 'storyboard', 'publish_video', 'appearance', 'set_view'],
  sim: ['simulation', 'physical_material'],
  scripts: ['scripts'],
  drawing: ['create_drawing', 'drawing_layout', 'drawing_dimensions', 'drawing_symbols', 'export_drawing'],
  duct: ['add_feature', 'edit_feature', 'takeoff'],
  pdf: ['almostpdf'],
  vector: ['almostvector'],
  sets: ['almosttakeoff'],
});

/** What each set is for (Preferences' words). */
export const TOOL_SET_WORDS = Object.freeze({
  core: 'Core: state, bodies, measure, undo, pictures, the document',
  model: 'Modeling: sketches, features, parameters',
  print: 'PRINT: 3D printing',
  cam: 'MANUFACTURE: milling and turning',
  cut: 'CUT: nesting and cutting programs',
  surfaces: 'Surfaces and Form',
  render: 'RENDER and ANIMATION',
  sim: 'SIMULATION',
  scripts: 'Scripts and add-ins',
  drawing: 'Part drawings',
  duct: 'Duct and TAKEOFF',
  pdf: 'AlmostPDF',
  vector: 'AlmostVector (the new one)',
  sets: 'AlmostTakeoff (drawing sets)',
});

/** The sets that do not bring core with them (another program's one tool). */
const NO_CORE = new Set(['pdf', 'vector', 'sets']);

/**
 * The tool names a JDCAD_TOOLS value offers: { names: Set | null (null = every tool), unknown: [words not known] }.
 * Words are set names or tool names, any case, split on commas or spaces. Nothing known left: every tool.
 */
export function toolsFromSpec(spec, allNames = null) {
  const words = String(spec ?? '').split(/[\s,;]+/).map((w) => w.trim().toLowerCase()).filter(Boolean);
  if (!words.length || words.includes('all')) return { names: null, unknown: [] };
  const all = allNames ? new Set(allNames) : null;
  const names = new Set();
  const unknown = [];
  for (const w of words) {
    if (Object.hasOwn(TOOL_SETS, w)) {
      for (const n of TOOL_SETS[w]) names.add(n);
      if (!NO_CORE.has(w)) for (const n of TOOL_SETS.core) names.add(n);
    } else if (!all || all.has(w)) names.add(w);
    else unknown.push(w);
  }
  if (all) for (const n of [...names]) if (!all.has(n)) names.delete(n);
  return names.size ? { names, unknown } : { names: null, unknown };
}

/** The tools a spec offers, in the bridge's own order. -> { tools, unknown } */
export function filterTools(tools, spec) {
  const { names, unknown } = toolsFromSpec(spec, tools.map((t) => t.name));
  return { tools: names ? tools.filter((t) => names.has(t.name)) : tools, unknown, all: !names };
}

/** Whether JDCAD_SHORT_INSTRUCTIONS asks for the short instructions ("1", "true", "yes", "on"). */
export const shortWanted = (v) => /^(1|true|yes|on)$/i.test(String(v ?? '').trim());

/** The instructions in short, for a model with little room (the tools' own descriptions still say the rest). */
export const SHORT_INSTRUCTIONS = `AlmostCAD is a CAD program for sheet metal, HVAC duct and structural steel. These tools drive the copy open on this PC; every change shows on screen, goes on the timeline and undoes (undo tool or Ctrl+Z).
Lengths are inches unless an expression carries units ("50 mm", "2 ft"); angles are degrees. Z is up. Planes: XY floor, XZ front, YZ right side.
Work in small steps: get_state first; create_sketch on a plane or a flat face; add_feature with a command id (describe_command when unsure of its inputs; once there is a body, extrude and the like need "op": "new", "join", "cut" or "intersect"); then check with get_body, measure or snapshot and fix with edit_feature or set_parameter.
A refused or failed call changed nothing: read its message, fix the call, do not undo. Calls are refused while the person has a window, a sketch or a dialog open; the message says what to ask them.
Save, export and run scripts only when the person asks.`;
