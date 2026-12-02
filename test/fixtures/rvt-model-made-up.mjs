// A made-up Revit model as the Revit reader (rvt-rs 0.15.0, vendor/rvt) holds it after reading a .rvt: its own model
// (what openRvtBytesWithDiagnosticsMode returns as `model`), for its own writer (modelToIfcStep) to write as IFC - so a
// test reads exactly what a Revit file with ducts gives, though no Revit file with ducts can be shipped (rvt-rs's public
// corpus has none it decodes). Written the way rvt-rs writes a decoded file (its source at v0.15.0, src/ifc/
// export_content.rs and step_writer.rs; vendor/rvt/SOURCE.txt):
//   - every duct and fitting is its record's box: placed at the box's plan middle and its bottom, the box extruded up
//     (BodySource "partition_element_record_bbox", ProfileResolved false); a duct turned in plan or sloped is the box
//     square to the model round it
//   - each duct has its two connectors as ports (index 0 and 1); a port is placed only where rvt-rs reads where it is: a
//     Revit 2025 duct along a model axis at its two ends (the middles of its box's end faces), a fitting's connector
//     through the fitting's transform (2024 / 2025), and a duct's port joined to a placed one takes its point (the writer
//     does that, #869); the ends of a duct turned off the axes are not read
//   - a duct along a model axis has its length (Qto_DuctSegmentBaseQuantities.Length); a duct whose type is read has its
//     shape (Pset_DuctSegmentTypeCommon.Shape) and its family (Rectangular Duct, Round Duct, Oval Duct) in its name
//   - its connections, port to port; its system
// No real job: the pieces, names and numbers are made up. Feet, Level 1 at 0.
//
//   rvtModel() -> rvt-rs's IfcModel (plain JSON) of RVT_DUCTS and RVT_FITTINGS
//   RVT_DUCTS  what each duct really is: { id, name, shape, w, d (inches), a, b (its ends, feet), how (what rebuilds it:
//              'ports' | 'length' | null: from its box only) }
//   rvtModelOf({ ducts, fittings, placed }) -> the same for pieces of a test's own (placed: the ducts whose ends rvt-rs
//              reads - Revit 2025 ducts along a model axis); fittings [id, name, its connectors' points, w, d, the duct
//              ports they join ([duct id, connector] or null), a point more its box takes in]
//   elbowEnd(p, from, to, R), dirAt(degrees)   where a radius elbow ends; a level direction
//   rvtIfc(lib, model?) -> the IFC text rvt-rs's own writer (lib: vendor/rvt/rvt.js, started) writes for it

const r6 = (v) => Math.round(v * 1e6) / 1e6;
const sub = (a, b) => a.map((v, k) => v - b[k]);
const add = (a, b) => a.map((v, k) => v + b[k]);
const mul = (a, s) => a.map((v) => v * s);
const len = (a) => Math.hypot(...a);
const unit = (a) => mul(a, 1 / (len(a) || 1));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const deg = (d) => (d * Math.PI) / 180;
export const dirAt = (d) => [Math.cos(deg(d)), Math.sin(deg(d)), 0];

/** The box square to the model round a straight duct from a to b, w across (level) by d (inches). */
function ductBox(a, b, w, d, shape) {
  const u = unit(sub(b, a));
  if (shape === 'round') {
    const D = w / 12;
    const half = [0, 1, 2].map((k) => (D / 2) * Math.sqrt(Math.max(0, 1 - u[k] * u[k])));
    return { min: [0, 1, 2].map((k) => Math.min(a[k], b[k]) - half[k]), max: [0, 1, 2].map((k) => Math.max(a[k], b[k]) + half[k]) };
  }
  const across = Math.abs(u[2]) > 0.99 ? [1, 0, 0] : unit([-u[1], u[0], 0]);
  const up = cross(across, u);
  const pts = [];
  for (const end of [a, b]) for (const sw of [-0.5, 0.5]) for (const sd of [-0.5, 0.5]) pts.push(add(end, add(mul(across, (sw * w) / 12), mul(up, (sd * d) / 12))));
  return { min: [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]))), max: [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k]))) };
}

/** A fitting's box: the box round its connectors' sections (w by d inches at each). */
function fittingBox(points, w, d) {
  const pts = [];
  for (const p of points) for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) pts.push(add(p, [(sx * w) / 24, (sy * w) / 24, (sz * d) / 24]));
  return { min: [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]))), max: [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k]))) };
}

/** Where a radius elbow (centre line radius R feet) from point p heading `from` degrees ends, turned to `to` degrees. */
export function elbowEnd(p, from, to, R) {
  const turn = to - from;
  const left = turn > 0 ? 1 : -1;
  const c = add(p, mul(dirAt(from + 90 * left), R));
  return add(c, mul(dirAt(from + 90 * left + 180 + turn), R));
}

const Z = 10;           // the duct's centre lines, feet
// supply line: a 24x12 main along x, a 30-degree elbow, the same size turned, a transition, a 16x10 open at its end
const P = {};
P.d1a = [0, 0, Z]; P.d1b = [20, 0, Z];
P.e1 = elbowEnd(P.d1b, 0, 30, 1.5);
P.d2b = add(P.e1, mul(dirAt(30), 12));
P.t2 = add(P.d2b, mul(dirAt(30), 1.5));
P.d3b = add(P.t2, mul(dirAt(30), 6));
// a 12" round branch off the main's side by a takeoff, up y; a round elbow turns it 135 degrees; it runs on 8 ft, open
P.d4a = [8, 1.5, Z]; P.d4b = [8, 11.5, Z];
P.e4 = elbowEnd(P.d4b, 90, 135, 1);
P.d5b = add(P.e4, mul(dirAt(135), 8));
// a 30x14 flat oval return along x
P.d6a = [0, -10, 11]; P.d6b = [15, -10, 11];
// a 12x8 duct sloping up 2 ft over 10 ft between two elbows
P.d7a = [0, -20, 9]; P.d7b = [10, -20, 11];
// a 16x10 duct turned 30 degrees whose ends rvt-rs places nowhere (no connector read: an older Revit's file)
P.d8a = [30, -20, Z]; P.d8b = add(P.d8a, mul(dirAt(30), 8));
// a 30x10 stub 1'-6" long along y whose ends' connectors were not told apart (its length still read)
P.d9a = [40, 0, Z]; P.d9b = [40, 1.5, Z];

export const RVT_DUCTS = [
  { id: 2001, name: 'Rectangular Duct:Radius Elbows / Taps:2001', shape: 'rect', w: 24, d: 12, a: P.d1a, b: P.d1b, how: 'ports' },
  { id: 2002, name: 'Rectangular Duct:Radius Elbows / Taps:2002', shape: 'rect', w: 24, d: 12, a: P.e1, b: P.d2b, how: 'ports' },
  { id: 2003, name: 'Rectangular Duct:Radius Elbows / Taps:2003', shape: 'rect', w: 16, d: 10, a: P.t2, b: P.d3b, how: 'ports' },
  { id: 2004, name: 'Round Duct:Taps:2004', shape: 'round', w: 12, d: 12, a: P.d4a, b: P.d4b, how: 'ports' },
  { id: 2005, name: 'Round Duct:Taps:2005', shape: 'round', w: 12, d: 12, a: P.e4, b: P.d5b, how: 'ports' },
  { id: 2006, name: 'Oval Duct:Default:2006', shape: 'oval', w: 30, d: 14, a: P.d6a, b: P.d6b, how: 'ports', sys: 'Return Air 1' },
  { id: 2007, name: 'Rectangular Duct:Radius Elbows / Taps:2007', shape: 'rect', w: 12, d: 8, a: P.d7a, b: P.d7b, how: 'ports' },
  { id: 2008, name: 'Duct-2008', shape: 'rect', w: 16, d: 10, a: P.d8a, b: P.d8b, how: null, typeless: true },
  { id: 2009, name: 'Rectangular Duct:Radius Elbows / Taps:2009', shape: 'rect', w: 30, d: 10, a: P.d9a, b: P.d9b, how: 'length' },
];

const T = (v) => ({ kind: 'Text', value: v });
const IFC_SHAPE = { rect: 'RECTANGULAR', round: 'ROUND', oval: 'FLATOVAL' };
const FAMILY = { rect: 'Rectangular Duct', round: 'Round Duct', oval: 'Oval Duct' };

// fittings: [id, name, its connectors' points, size across (w by d in), the ducts' ports they join (by connector), a
// point more its box takes in (a takeoff's on its main's side)]
export const RVT_FITTINGS = [
  [3001, 'Rectangular Elbow - Radius:1.5 W:3001', [P.d1b, P.e1], 24, 12, [[2001, 1], [2002, 0]]],
  [3002, 'Rectangular Transition - Angle:45 Degree:3002', [P.d2b, P.t2], 24, 12, [[2002, 1], [2003, 0]]],
  [3003, 'Round Takeoff:Standard:3003', [P.d4a], 12, 12, [[2004, 0]], [8, 1, Z]],
  [3004, 'Round Elbow:Standard:3004', [P.d4b, P.e4], 12, 12, [[2004, 1], [2005, 0]]],
  [3005, 'Rectangular Elbow - Radius:1.5 W:3005', [add(P.d7a, [-1, 0, 0]), P.d7a], 12, 8, [null, [2007, 0]]],
  [3006, 'Rectangular Elbow - Radius:1.5 W:3006', [P.d7b, add(P.d7b, [1, 0, 0])], 12, 8, [[2007, 1], null]],
];

export function rvtModel() {
  // (the ducts along a model axis whose ends rvt-rs reads; d9's connectors were not told apart)
  return rvtModelOf({ ducts: RVT_DUCTS, fittings: RVT_FITTINGS, placed: [2001, 2004, 2006] });
}

export function rvtModelOf({ ducts, fittings = [], placed = [], name = 'Made-up Revit Ducts', tags = false }) {
  const entities = [{ kind: 'Project', name, description: 'Revit 2025 export; made up for a test', long_name: name }];
  const at = new Map();   // id -> entity index
  const record = (cls, family, type, extra = []) => ({
    name: 'RvtElementRecordGeometry',
    properties: [
      { name: 'BodySource', value: T('partition_element_record_bbox') },
      { name: 'ProfileResolved', value: { kind: 'Boolean', value: false } },
      { name: 'SourceStream', value: T('Partitions/0') },
      { name: 'RevitClass', value: T(cls) },
      ...(family ? [{ name: 'FamilyName', value: T(family) }, { name: 'FamilyNameSource', value: T('system_family') }] : []),
      ...(type ? [{ name: 'TypeName', value: T(type) }] : []),
      ...extra,
    ],
  });
  const element = (id, ifc, nm, box, pset) => {
    const ext = [0, 1, 2].map((k) => box.max[k] - box.min[k]);
    entities.push({
      kind: 'BuildingElement', ifc_type: ifc, name: nm, type_guid: tags ? String(id) : null, predefined_type: null, storey_index: 0, material_index: null,
      property_set: pset, location_feet: [r6((box.min[0] + box.max[0]) / 2), r6((box.min[1] + box.max[1]) / 2), r6(box.min[2])], rotation_radians: null,
      extrusion: { width_feet: r6(ext[0]), depth_feet: r6(ext[1]), height_feet: r6(ext[2]), profile_override: null },
      host_element_index: null, material_layer_set_index: null, material_profile_set_index: null, solid_shape: null, representation_map_index: null,
    });
    at.set(id, entities.length - 1);
  };
  const later = [];       // ports, connections, property sets: after the elements (rvt-rs writes them after)
  // ducts
  for (const d of ducts) {
    const box = ductBox(d.a, d.b, d.w, d.d, d.shape);
    const [, type] = d.name.split(':');
    element(d.id, 'IFCDUCTSEGMENT', d.name, box, record('Duct', d.typeless ? null : FAMILY[d.shape], d.typeless ? null : type));
    if (!d.typeless) later.push({ kind: 'ElementPropertySet', element: at.get(d.id), set: { name: 'Pset_DuctSegmentTypeCommon', properties: [{ name: 'Shape', value: { kind: 'Enumerated', value: [IFC_SHAPE[d.shape]] } }] } });
  }
  // a duct along a model axis (Revit 2025): its length
  const alongAxis = (d) => { const u = unit(sub(d.b, d.a)); return u.some((c) => Math.abs(c) > 0.999999); };
  for (const d of ducts) if (alongAxis(d) && !d.typeless) later.push({ kind: 'ElementPropertySet', element: at.get(d.id), set: { name: 'Qto_DuctSegmentBaseQuantities', properties: [{ name: 'Length', value: { kind: 'PositiveLengthFeet', value: r6(len(sub(d.b, d.a))) } }] } });
  const placedDuct = new Set(placed);
  for (const [id, nm, pts, w, d, , extra] of fittings) {
    const [family, type] = nm.split(':');
    element(id, 'IFCDUCTFITTING', nm, fittingBox(extra ? [...pts, extra] : pts, w, d), record('DuctFitting', family, type));
  }
  // the duct's own two ports (B54)
  const ports = [];
  for (const d of ducts) {
    for (const index of [0, 1]) {
      const end = index === 0 ? d.a : d.b, other = index === 0 ? d.b : d.a;
      const here = placedDuct.has(d.id);
      ports.push({ kind: 'Port', element: at.get(d.id), id: d.id, index, predefined_type: 'DUCT', flow_direction: null, location_feet: here ? end.map(r6) : null, direction: here ? unit(sub(end, other)).map(r6) : null });
    }
  }
  // the fittings' ports (through their transforms), but where joined to a placed duct port (the writer gives them its
  // point), and the connections
  const conns = [];
  for (const [id, , pts, , , joins, extra] of fittings) {
    pts.forEach((p, index) => {
      const j = joins[index];
      const joinedToPlaced = j && placedDuct.has(j[0]);
      const next = pts[index === 0 ? 1 : 0] || extra || add(p, [0, -1, 0]);
      ports.push({ kind: 'Port', element: at.get(id), id, index, predefined_type: 'DUCT', flow_direction: null, location_feet: joinedToPlaced ? null : p.map(r6), direction: joinedToPlaced ? null : unit(sub(p, next)).map(r6) });
      if (j) conns.push({ kind: 'PortConnection', a: at.get(j[0]), a_id: j[0], a_index: j[1], b: at.get(id), b_id: id, b_index: index });
    });
  }
  entities.push(...later, ...conns, ...ports);
  // systems: the return ducts their own, the rest supply
  const ret = new Set(ducts.filter((d) => /return/i.test(d.sys || '')).map((d) => d.id));
  const supply = [...at.entries()].filter(([id]) => !ret.has(id)).map(([, i]) => i);
  entities.push({ kind: 'System', id: 5001, name: 'Supply Air 1', members: supply });
  if (ret.size) entities.push({ kind: 'System', id: 5002, name: 'Return Air 1', members: [...ret].map((id) => at.get(id)) });
  return {
    project_name: name, description: 'Revit 2025 export; made up for a test', entities, classifications: [], units: [],
    building_storeys: [{ name: 'Level 1', elevation_feet: 0 }], materials: [], material_layer_sets: [], material_profile_sets: [], representation_maps: [],
    global_ids: { elements: {}, storeys: {}, types: {}, element_types: {}, revit_version: 2025 },
    element_layers: {}, material_layer_usages: {}, element_type_materials: {}, element_type_ids: {}, type_property_sets: {}, type_entity_sets: {},
    material_constituent_sets: [], opening_cuts: {}, body_pieces: {}, storey_properties: {},
  };
}

/** The IFC rvt-rs's own writer writes for the model (lib: vendor/rvt/rvt.js, its WebAssembly started). */
export function rvtIfc(lib, model = rvtModel()) {
  return lib.modelToIfcStep(model);
}

// ── what rvt-rs 0.16.1's savedParameters hands back for the made-up ducts (0.101.1) ──
// A made-up Revit file's saved parameters, in the shape of rvt-wasm's savedParameters (JSON): per ElementId a list of
// entries (built-in parameters keep a negative id and no name). Each duct has a Width and Height (a round one a Diameter
// only) with their decoys: Offset (Middle Elevation), Length, Insulation Thickness, Equivalent Diameter and Hydraulic
// Diameter, the type's Roughness, and a text parameter. The ids are made up (Revit's are not named anywhere in rvt-rs).
export const PARAM_IDS = { width: -1140301, height: -1140302, diameter: -1140303, offset: -1140310, length: -1140311, insulation: -1140312, equivalent: -1140313, hydraulic: -1140314, roughness: -1140315, comments: -1140316 };
const FT = 12, M = 0.0254;
const lengthEntry = (id, inches, level = 'instance') => ({ name: null, parameter_id: id, kind: 'built_in', storage_type: 'Double', spec_type_id: 'autodesk.spec.aec:length-2.0.0', group_type_id: null, value: inches / FT, si_value: r6(inches * M), si_unit: 'm', target_name: null, target_family: null, level, source_element_id: 1, source_class: level === 'type' ? 'DuctType' : 'Duct' });
/** over: { [duct id]: { w, d } } the size Revit says where it is not the one the duct was made with; skip: ducts with no record */
export function savedParametersOf(ducts = RVT_DUCTS, { over = {}, skip = [], release = 2025, ids = PARAM_IDS } = {}) {
  const elements = {};
  for (const d of ducts) {
    if (skip.includes(d.id)) continue;
    const { w, d: h } = over[d.id] || d;
    const round = d.shape === 'round';
    const L = len(sub(d.b, d.a)) * FT;
    const e = [];
    if (round) e.push(lengthEntry(ids.diameter, w));
    else { e.push(lengthEntry(ids.width, w)); e.push(lengthEntry(ids.height, h)); }
    e.push(lengthEntry(ids.offset, 10 * FT + (d.id % 7)), lengthEntry(ids.length, L), lengthEntry(ids.insulation, 1.5));
    // Equivalent Diameter: a round duct's own diameter, a rectangular one's 1.3 (ab)^0.625 / (a + b)^0.25; Hydraulic Diameter 2ab / (a + b)
    e.push(lengthEntry(ids.equivalent, round ? w : (1.3 * (w * h) ** 0.625) / (w + h) ** 0.25), lengthEntry(ids.hydraulic, round ? w : (2 * w * h) / (w + h)));
    e.push(lengthEntry(ids.roughness, 0.0005, 'type'));
    e.push({ name: 'Comments', parameter_id: ids.comments, kind: 'built_in', storage_type: 'String', spec_type_id: null, value: 'made up', si_value: null, si_unit: null, level: 'instance', source_element_id: d.id, source_class: 'Duct' });
    elements[String(d.id)] = e;
  }
  return { release, release_read: true, release_experimental: false, releases_read: [2015, 2027], releases_measured: [2023, 2027], elements, unresolved_family_slots: 0, instance_parameters_without_value: 0 };
}
