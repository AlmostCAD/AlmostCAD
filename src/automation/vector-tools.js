// AI control for AlmostVector: the MCP tool `almostvector`, the suite's drawing program for shop parts (true arcs to DXF for the
// plasma table). One tool with an action enum (like `almostpdf`), listed by the same bridge (bridge.js) but NOT a method of
// AlmostCAD's Automation: the main process routes it to AlmostVector's page (electron/vectorcall.cjs), and the new AlmostVector
// answers it (src/almostvector-rs/ai.js over the program's own tools). The classic AlmostVector has no AI control. Pure data.

export const VECTOR_ACTIONS = ['state', 'open', 'close', 'read', 'look', 'draw', 'edit', 'layers', 'text', 'export', 'save', 'undo', 'redo'];
export const VECTOR_SHAPES = ['line', 'arc', 'circle', 'rectangle', 'polygon', 'path'];
export const VECTOR_EDITS = ['move', 'rotate', 'scale', 'offset', 'delete', 'duplicate', 'combine'];
export const VECTOR_COMBINE = ['unite', 'minusFront', 'minusBack', 'intersect', 'exclude', 'divide', 'trim', 'merge', 'crop', 'outline'];
export const VECTOR_LAYER_OPS = ['new', 'rename', 'show', 'hide', 'lock', 'unlock', 'delete', 'current', 'move_objects'];
export const VECTOR_EXPORTS = ['dxf', 'svg', 'pdf', 'png'];

const pt = { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 };

export const VECTOR_TOOLS = [
  {
    name: 'almostvector',
    description: 'AlmostVector, the drawing program of the AlmostCAD suite for shop parts: lines, true arcs and circles, shapes, layers and text, exported to DXF with true arcs and circles for the plasma table, or to SVG, PDF and PNG. Works with the new AlmostVector only (the AlmostVector tab on the new engine: Ctrl+K "Use the New AlmostVector (Preview)"); the classic one answers that it needs the new one. Everything shows in AlmostVector\'s tab on the person\'s screen, and every drawing or editing change is one step on its own undo list ("undo" / "redo" here). '
      + 'OPENING: "open" (path: the absolute path of a .avec drawing, an SVG or a DXF on this PC) opens it in AlmostVector\'s tab. FILES: several drawings can be open; "file" picks one (its number or its name from state; default the one shown). '
      + 'UNITS AND PLACES: places are _in = inches from the bottom-left corner of the drawing\'s first artboard (its page), Y up - as a DXF export lays the drawing out. Line widths and text sizes are points. Angles are degrees, counter-clockwise. '
      + 'LOOKING: "state" (the open drawings, which one is shown, unsaved changes), "read" (lists: artboards, layers, objects - each object\'s id, kind, layer, box_in and, with geometry: true, its points and arcs in _in; offset / limit, default 50, at most 200; ids: just those objects), "look" (a picture of the artboard, or of box_in on it; max_px). '
      + 'DRAWING: "draw" shape line (pts_in: 2 points), arc (center_in + radius_in + start_angle + end_angle, counter-clockwise; or pts_in: start, a point it passes through, end), circle (center_in + radius_in), rectangle (rect_in [x0, y0, x1, y1]; corner_radius_in), polygon (pts_in: 3 or more corners, closed), path (start_in, then segments: {line: [x, y]} or {arc: [x, y], radius_in, clockwise?, large?} - true circular arcs; closed?). Optional stroke "#rrggbb" or "none", fill "#rrggbb" or "none" (default none: shop parts are lines), stroke_width (points), layer (a layer name: it becomes the current layer first). '
      + 'EDITING: "edit" op move (ids, dx_in, dy_in), rotate (ids, angle, origin_in? default the middle of their box), scale (ids, percent, or percent_x / percent_y; origin_in?), offset (ids, distance_in: outward, negative inward; joins round | miter | bevel), delete (ids), duplicate (ids, dx_in?, dy_in?), combine (ids: 2 or more shapes, operation unite, minusFront, minusBack, intersect, exclude, divide, trim, merge, crop, outline). "layers" op new (name), rename (id, name), show / hide / lock / unlock / delete (id), current (id: where new drawing goes), move_objects (ids + id: the layer). "text" (text, at_in: the start of its baseline, size in points, font). '
      + 'FILES: "export" writes a file at an absolute path, never over an existing file unless overwrite: true (ask the person first), never over a drawing that is open: format dxf (in inches, one drawing unit an inch, origin the first artboard\'s bottom-left corner; a lone circle or arc is a CIRCLE or ARC, arcs inside an outline exact arc segments of its polyline), svg, pdf or png. "save" writes the drawing over its own file: the PERSON\'S decision - refused unless confirmed_by_person: true because the person said to save it now. "close" closes a drawing with no unsaved changes.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: VECTOR_ACTIONS, description: 'What to do. Default state.' },
        path: { type: 'string', description: 'open: the absolute path of a .avec drawing, an SVG or a DXF on this PC. export: the absolute path of the file to write.' },
        file: { description: 'Which open drawing: its number (1 is the first) or its name from state (default the one shown).' },
        lists: { type: 'array', items: { type: 'string', enum: ['artboards', 'layers', 'objects'] }, description: 'read: only these lists (default artboards, layers and objects).' },
        ids: { type: 'array', items: { type: 'integer' }, description: 'read: just these objects. edit: the objects (ids from read). layers move_objects: the objects to move.' },
        geometry: { type: 'boolean', description: 'read: also each object\'s points and arcs in _in (paths, lines, arcs, circles, rectangles).' },
        offset: { type: 'integer', description: 'read: the first object (default 0).' },
        limit: { type: 'integer', description: 'read: how many objects (default 50, at most 200).' },
        box_in: { type: 'array', items: { type: 'number' }, description: 'look: [x0, y0, x1, y1] _in, the part of the artboard to see.' },
        max_px: { type: 'integer', description: 'look: the picture\'s longer side in pixels (default 1100, at most 1600).' },
        shape: { type: 'string', enum: VECTOR_SHAPES, description: 'draw: what to draw.' },
        pts_in: { type: 'array', items: pt, description: 'draw: points [[x, y], ...] in _in (line: 2; polygon: 3 or more; arc: start, through, end).' },
        center_in: { ...pt, description: 'draw arc / circle: the centre [x, y] in _in.' },
        radius_in: { type: 'number', description: 'draw arc / circle: the radius in inches.' },
        start_angle: { type: 'number', description: 'draw arc: where it starts, degrees counter-clockwise from +X.' },
        end_angle: { type: 'number', description: 'draw arc: where it ends, degrees counter-clockwise from +X (the arc runs counter-clockwise).' },
        rect_in: { type: 'array', items: { type: 'number' }, description: 'draw rectangle: [x0, y0, x1, y1] in _in.' },
        corner_radius_in: { type: 'number', description: 'draw rectangle: round corners of this radius, inches.' },
        start_in: { ...pt, description: 'draw path: where it starts, _in.' },
        segments: { type: 'array', items: { type: 'object' }, description: 'draw path: [{line: [x, y]} | {arc: [x, y], radius_in, clockwise?: false, large?: false}], each from where the last one ended (_in).' },
        closed: { type: 'boolean', description: 'draw path: close it back to start_in.' },
        stroke: { type: 'string', description: 'draw: the line color "#rrggbb" or "none" (default black).' },
        fill: { type: 'string', description: 'draw: the fill "#rrggbb" or "none" (default none).' },
        stroke_width: { type: 'number', description: 'draw: the line width in points (default 1).' },
        layer: { type: 'string', description: 'draw / text: the layer by name (it becomes the current layer first).' },
        op: { type: 'string', description: 'edit: move, rotate, scale, offset, delete, duplicate, combine. layers: new, rename, show, hide, lock, unlock, delete, current, move_objects.' },
        dx_in: { type: 'number', description: 'edit move / duplicate: inches to the right.' },
        dy_in: { type: 'number', description: 'edit move / duplicate: inches up.' },
        angle: { type: 'number', description: 'edit rotate: degrees counter-clockwise.' },
        origin_in: { ...pt, description: 'edit rotate / scale: the point it turns or scales about, _in (default the middle of the objects\' box).' },
        percent: { type: 'number', description: 'edit scale: percent (100 = as it is).' },
        percent_x: { type: 'number', description: 'edit scale: percent across.' },
        percent_y: { type: 'number', description: 'edit scale: percent up.' },
        distance_in: { type: 'number', description: 'edit offset: inches outward (negative: inward).' },
        joins: { type: 'string', enum: ['round', 'miter', 'bevel'], description: 'edit offset: the corners (default miter).' },
        operation: { type: 'string', enum: VECTOR_COMBINE, description: 'edit combine: how the shapes are combined.' },
        id: { type: 'integer', description: 'layers: the layer\'s id from read lists layers.' },
        name: { type: 'string', description: 'layers new / rename: the layer\'s name.' },
        text: { type: 'string', description: 'text: the words.' },
        at_in: { ...pt, description: 'text: the start of its baseline, _in.' },
        size: { type: 'number', description: 'text: size in points (default 12).' },
        font: { type: 'string', description: 'text: the font family (default the program\'s).' },
        format: { type: 'string', enum: VECTOR_EXPORTS, description: 'export: what to write.' },
        overwrite: { type: 'boolean', description: 'export: replace an existing file (default false: refused). Ask the person first.' },
        confirmed_by_person: { type: 'boolean', description: 'save: true only when the person said to save the drawing over its own file now.' },
      },
    },
  },
];

export const VECTOR_TOOL_NAMES = VECTOR_TOOLS.map((t) => t.name);
