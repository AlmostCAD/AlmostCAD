// AlmostCAD scripting API: the `almost` object a script or add-in sees (and the Text Commands line).
// Lengths are inches, angles degrees, Z is up. Every call that changes the design goes through the same checks as the
// AI-control tools, and everything one command (or one script run, or one Text Commands line) changes is ONE undo step.
// A call that fails throws an Error whose message says what to fix.
// This file is the reference: AlmostCAD's Help pages for the API are made from it.

/** A reference to something in the design, as calls take it and as picks come back. */
type Ref =
  | string                                            // "XY", "XZ", "YZ", "X", "Y", "Z", a body's or a sketch's name
  | { body: string; face?: number | { near?: Vec3; normal?: Vec3 }; edge?: number | { near?: Vec3 }; vertex?: number | Vec3; end?: string; near?: Vec3 }
  | { sketch: string; region?: number | 'all' | 'outer'; curve?: string; point?: string }
  | { plane: string } | { axis: string } | { point: Vec3 };

/** A point or a direction in the model: [x, y, z] in inches. */
type Vec3 = [number, number, number];

/** A pick a dialog's selection field (or almost.selection.get) hands back. */
interface PickRef {
  body?: string; face?: number; edge?: number; vertex?: number; sketch?: string; curve?: string; component?: string;
  /** A sketch point: its sketch point id and where it is; a profile: its region number in the sketch. */
  at?: Vec3; region?: number;
  /** A construction plane or axis by name. */
  plane?: string; axis?: string;
  /** Where it was picked. */
  point?: Vec3;
  /** A face: its kind ("PLANE", "CYLINDER" ...), its middle and, flat, the way it faces. A round edge: its center and radius. */
  type?: string; center?: Vec3; normal?: Vec3; radius?: number;
}

/** One field of an add-in's dialog. */
interface Field {
  /** The name its value comes back under. */
  id: string;
  /** The words beside it. */
  label: string;
  /** length (inches), angle (degrees), count (a whole number), number, choice (a list), check (a check box), text, or selection (picks in the canvas). */
  type: 'length' | 'angle' | 'count' | 'number' | 'choice' | 'check' | 'text' | 'selection';
  /** What it starts with: "1/2 in", "30 deg", a parameter or an expression ("W / 2"); a number is inches or degrees. */
  value?: string | number | boolean;
  /** A choice's entries. */
  options?: Array<string | { value: string; label: string }>;
  /** A selection's kinds: face, edge, vertex, body, sketchCurve, sketchPoint, profile, plane, axis. */
  select?: string[];
  /** A selection takes more than one pick. */
  multiple?: boolean;
  /** A selection may be left empty. */
  optional?: boolean;
  /** A selection's prompt ("Select a flat face"). */
  prompt?: string;
  /** What the field is for, when pointed at. */
  tooltip?: string;
}

/** A dialog's values: numbers in inches / degrees, choices and text as strings, checks as true / false, selections as PickRef[]. $expr has each number field as it was typed. */
type DialogValues = { [id: string]: any; $expr: { [id: string]: string } };

/** What a command put on the ribbon takes. */
interface CommandSpec {
  /** Its id inside the add-in (letters, digits, _ - .). */
  id: string;
  label: string;
  /** One sentence: what it does (its tooltip). */
  tooltip?: string;
  /** Its picture: an SVG drawing (viewBox 0 0 32 32; paths, lines, circles, rectangles). Left out: a plain add-in icon. */
  icon?: string;
  /** The DESIGN tab it goes on: "solid", "sheet", "steel", "duct" or "utilities" (the default). */
  tab?: string;
  /** The group in that tab: one there, or a new one (default "ADD-INS"). */
  group?: string;
  /** What the command does when clicked. Its changes to the design are one undo step named after it. */
  run: () => any;
}

declare namespace almost {
  /** Who is running: { name, kind ("script", "addin" or "console"), version, app, capabilities, events }. */
  const info: { name: string; kind: string; version: string | null; app: string | null; capabilities: string[]; events: string[] };

  /** The design: its timeline, bodies, sketches, components, parameters, drawings and what is picked (the get_state answer). */
  function state(): Promise<any>;
  /** A picture of the design: { view: "iso" | "front" | "top" ..., width, height }. */
  function snapshot(options?: object): Promise<any>;
  /** The distance, angle or size between one or two things. */
  function measure(a: Ref, b?: Ref): Promise<any>;
  /** The bill of materials. */
  function bom(): Promise<any>;
  /** The steel cut list. */
  function cutList(): Promise<any>;
  /** What the shop cannot make as drawn: { interference: true }. */
  function fabCheck(options?: object): Promise<any>;
  /** Write a file: { format: "step" | "stl" | "flat_dxf" | "sketch_dxf" | "cut_list_csv" | "bom_csv" ..., path, overwrite }. The person picks the folder (path gives the file's name), unless they picked it for this script already. */
  function exportFile(options: object): Promise<any>;
  /** Take back steps of the design's history. */
  function undo(steps?: number): Promise<any>;
  /** Do again what was taken back. */
  function redo(steps?: number): Promise<any>;
  /** A length or angle typed the way a dialog takes it ("1 1/2 in", "W / 2", "30 deg") worked out: inches or degrees. */
  function evaluate(expression: string, kind?: 'length' | 'angle' | 'count' | 'scalar'): Promise<number>;
  /**
   * Make every change fn makes ONE undo step called label (a script's or command's other changes stay one step of their
   * own). Returns what fn returns.
   */
  function transaction<T>(label: string, fn: () => Promise<T> | T): Promise<T>;
  /** Wait ms milliseconds. */
  function sleep(ms: number): Promise<void>;

  namespace sketch {
    /** A new sketch on a plane or a flat face with its geometry, constraints and dimensions (the create_sketch call): { plane, name, geometry, constraints, dimensions }. Its answer gives the sketch's name and plane (origin, u_axis, v_axis). */
    function create(spec: object): Promise<any>;
    /** Add to or change a sketch: { geometry, constraints, dimensions, delete, set_dimensions }. */
    function edit(sketch: string, spec: object): Promise<any>;
    /** A sketch's geometry, dimensions and profiles. */
    function get(sketch: string): Promise<any>;
  }

  namespace features {
    /** Add a feature with a command and its inputs ("extrude", "hole", "fillet", "sm.flange", "fr.insert", "duct.straight" ...): commands.describe lists a command's inputs. options: { name, keep_on_error }. */
    function add(command: string, inputs: object, options?: object): Promise<any>;
    /** Change a feature's inputs. */
    function edit(feature: string, inputs: object, options?: object): Promise<any>;
    /** Delete features. */
    function remove(features: string | string[]): Promise<any>;
    /** Suppress features (false: unsuppress). */
    function suppress(features: string | string[], suppressed?: boolean): Promise<any>;
    /** A feature's inputs and status. */
    function get(feature: string): Promise<any>;
    /** Give a feature a new name. */
    function rename(feature: string, name: string): Promise<any>;
    /** Move the timeline marker: { after, position, end }. */
    function marker(options: object): Promise<any>;
  }

  namespace commands {
    /** Every command features.add takes, by group. */
    function list(): Promise<any>;
    /** A command's inputs: their ids, kinds, defaults and choices. */
    function describe(command: string): Promise<any>;
  }

  namespace bodies {
    /** A body's size, volume, material, faces and edges (a duct fitting's openings too). */
    function get(body: string): Promise<any>;
    /** A body's faces, edges or vertices with their indices and geometry: { body, kind: "face" | "edge" | "vertex", near, normal, direction, type, limit }. */
    function find(options: object): Promise<any>;
    /** Give a body a new name. */
    function rename(body: string, name: string): Promise<any>;
    /** Show or hide bodies. */
    function setVisible(bodies: string | string[], visible?: boolean): Promise<any>;
    /** Set the physical material of bodies (steel, galvanized, aluminum ...). */
    function material(bodies: string | string[], material: string): Promise<any>;
    /** Set or take off finishes (the appearance call): { action, appearance, bodies, faces ... }. */
    function appearance(options: object): Promise<any>;
  }

  namespace parameters {
    /** Make or change a user parameter: set("W", "24 in", "duct width"); set("Tilt", "30 deg") makes an angle; kind (a new one): "length" (default), "angle", "count", "scalar" or "text". */
    function set(name: string, expression: string | number, comment?: string, kind?: 'length' | 'angle' | 'count' | 'scalar' | 'text'): Promise<any>;
    /** Delete a user parameter. */
    function remove(name: string): Promise<any>;
    /** The user parameters: [{ name, expression, value, kind, display (lengths only), error, comment }]. */
    function list(): Promise<any[]>;
  }

  namespace components {
    /** A new component: { type: "empty" | "bodies", bodies, name, parent, activate }. */
    function add(inputs: object): Promise<any>;
    /** Move bodies into a component. */
    function assign(bodies: string | string[], component: string): Promise<any>;
    /** activate, ground, unground, show, hide, isolate, unisolate, rename, delete, from_bodies, paste, paste_new: run(action, { component, name, bodies, parent, move }). */
    function run(action: string, options?: object): Promise<any>;
  }

  namespace joints {
    /** A joint between two components (the joint command's inputs). */
    function add(inputs: object, options?: object): Promise<any>;
    /** Machine axes and motion studies (the motion call): { action, name, seconds, steps, at }. */
    function motion(options: object): Promise<any>;
  }

  namespace sheetMetal {
    /** A sheet metal flange (the sm.flange command): a base flange from a sketch, or flanges on edges. */
    function flange(inputs: object, options?: object): Promise<any>;
    /** Unfold a sheet metal body: its blank size, bends and warnings. */
    function flatPattern(body: string): Promise<any>;
  }

  namespace duct {
    /** A duct fitting ("straight", "radiusElbow", "tee", "transition" ... or "duct.straight"): conn is the opening it goes on. */
    function add(command: string, inputs: object, options?: object): Promise<any>;
    /** A fitting's openings: which way each faces, its size and what is on it. */
    function openings(body: string): Promise<any[]>;
  }

  namespace drawings {
    /** A shop drawing of the design or of some bodies: { name, bodies, dimensions, parts_list ... }. */
    function create(options?: object): Promise<any>;
    /** Dimensions on a drawing: { action: "auto" ..., drawing, sheet }. */
    function dimensions(options?: object): Promise<any>;
    /** Work a drawing's sheets (the drawing_sheet call). */
    function sheet(options: object): Promise<any>;
    /** Lay out a part drawing's sheet (the drawing_layout call): { action: "list" | "add_view" | "edit_view" | "delete_view" | "balloon" | "title_block" | "note", ... }. */
    function layout(options: object): Promise<any>;
    /** Write a drawing as a PDF or DXF: { format, path, drawing, sheet, overwrite }. The person picks the folder (path gives the file's name). */
    function exportFile(options: object): Promise<any>;
  }

  namespace document {
    /** Save the design to its own file; with a path ending in .ac3d, the person picks the folder it goes in (path gives the file's name). A design that was never saved needs a path. */
    function save(path?: string): Promise<any>;
    /** Open a design file in a tab of its own: the person picks the file (a script opens nothing by its own path). */
    function open(path: string): Promise<any>;
    /** A new design in a tab of its own. */
    function create(name?: string): Promise<any>;
    /** The designs open, a tab each. */
    function list(): Promise<any>;
  }

  namespace selection {
    /** What is picked now, as PickRef references (a face's center and normal, a round edge's center and radius). */
    function get(): Promise<PickRef[]>;
    /** PickRef these (an empty list picks nothing). */
    function set(refs: Ref[]): Promise<number>;
  }

  namespace ui {
    /** Put a command on the ribbon (add-ins). It comes off again when the add-in stops. Returns its command id. */
    function addCommand(spec: CommandSpec): Promise<string>;
    /** Take one of the add-in's commands off the ribbon. */
    function removeCommand(id: string): Promise<boolean>;
    /**
     * A dialog built like AlmostCAD's own (number boxes take expressions and parameters, selection boxes pick in the
     * canvas). Resolves the values on OK, null on Cancel. validate(values) runs as the person types (a selection's
     * picks as [{ kind }]): return the words that say what to fix (OK stays off), or null.
     */
    function dialog(spec: { title: string; fields: Field[]; okLabel?: string; note?: string; validate?: (values: { [id: string]: any }) => string | null }): Promise<DialogValues | null>;
    /** A short message at the bottom of the window: kind "info", "ok", "warn" or "error". */
    function toast(text: string, kind?: 'info' | 'ok' | 'warn' | 'error', ms?: number): Promise<boolean>;
    /** A question with OK (or okLabel) and Cancel: true for OK. */
    function confirm(title: string, text: string, okLabel?: string): Promise<boolean>;
  }

  namespace events {
    /** Run fn when something happens: documentOpened, documentSaved, beforeClose, selectionChanged, commandFinished. Returns a function that stops it. */
    function on(event: 'documentOpened' | 'documentSaved' | 'beforeClose' | 'selectionChanged' | 'commandFinished', fn: (data: any) => any): () => void;
    /** Stop every handler of an event. */
    function off(event: string): Promise<boolean>;
  }

  namespace files {
    /** A file the person picks: { name, path, text }, or null when they cancel. filters: ["csv", "txt"]. */
    function open(options?: { filters?: Array<string | { name: string; extensions: string[] }> }): Promise<{ name: string; path: string | null; text: string } | null>;
    /** Save text to a file the person picks: { name, path }, or null when they cancel. */
    function save(options: { name?: string; text: string; filters?: Array<string | { name: string; extensions: string[] }> }): Promise<{ name: string | null; path: string | null } | null>;
  }

  namespace net {
    /** One web request, for an add-in whose manifest.json asks for "network" and that the person allowed: { status, ok, headers, text }. */
    function fetch(url: string, options?: { method?: string; headers?: { [k: string]: string }; body?: string }): Promise<{ status: number; ok: boolean; headers: { [k: string]: string }; text: string }>;
  }

  namespace tools {
    /** Any AI-control tool by its name with its parameters (the tools the AI apps use; "scripts" is not one a script can call). A tool that reads or writes a file by its path is refused unless the person picked that file or its folder for this script (almost.files.open, almost.files.save, the folder a save asked for). */
    function call(tool: string, params?: object): Promise<any>;
  }
}
