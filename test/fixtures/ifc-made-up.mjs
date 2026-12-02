// A made-up IFC4 building model for the tests and flows (round 9, #1): an air handler, a main joined by a coupling and
// turned by an elbow into a bullhead tee, a takeoff on the main's side to a VAV box, the box's discharge with a
// diffuser's runout, a return duct with its grille, and a pipe to be left out. Written in metres, drawn in feet.
export const M = 0.3048; // the file is in metres; the model is drawn in feet

/**
 * A small IFC4 writer for the test: feet in, metres out. (0.63.0) schema 'IFC4X3_ADD2' writes it as an IFC 4.3 model;
 * holder: what holds its elements - 'storey' (a building storey), 'part' (an IFC 4.3 facility part: a tunnel's
 * ventilation level), 'facility' (the facility itself, no part), 'storey+building' (a storey, and the return duct held
 * by the building itself).
 */
export function model({ schema = 'IFC4', holder = 'storey' } = {}) {
  const lines = [];
  let n = 0;
  const ent = (s) => { n += 1; lines.push(`#${n}=${s};`); return `#${n}`; };
  const g = () => `'${Math.random().toString(36).slice(2, 12).padEnd(22, '0')}'`;
  const f = (v) => (Math.round(v * 1e9) / 1e9).toFixed(6);
  const P = (x, y, z) => ent(`IFCCARTESIANPOINT((${f(x * M)},${f(y * M)},${f(z * M)}))`);
  const D = (x, y, z) => ent(`IFCDIRECTION((${x},${y},${z}))`);
  const A3 = (o, z, x) => ent(`IFCAXIS2PLACEMENT3D(${o},${z || '$'},${x || '$'})`);
  const own = ent('IFCOWNERHISTORY($,$,$,.NOCHANGE.,$,$,$,0)');
  const units = ent(`IFCUNITASSIGNMENT((${ent('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)')}))`);
  const world = A3(P(0, 0, 0));
  const ctx = ent(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${world},$)`);
  ent(`IFCPROJECT(${g()},${own},'Made-up Office',$,$,$,$,(${ctx}),${units})`);
  const lp0 = ent(`IFCLOCALPLACEMENT($,${world})`);
  const storey = holder === 'part' ? ent(`IFCFACILITYPART(${g()},${own},'Tunnel Ventilation',$,$,${lp0},$,'Tunnel ventilation level',.ELEMENT.,IFCFACILITYPARTCOMMONTYPEENUM(.BELOWGROUND.),.LONGITUDINAL.)`)
    : holder === 'facility' ? ent(`IFCFACILITY(${g()},${own},'Pump Station',$,$,${lp0},$,$,.ELEMENT.)`)
      : ent(`IFCBUILDINGSTOREY(${g()},${own},'Level 1',$,$,${lp0},$,'Level 1',.ELEMENT.,0.)`);
  const building = holder === 'storey+building' ? ent(`IFCBUILDING(${g()},${own},'Made-up Office',$,$,${lp0},$,$,.ELEMENT.,$,$,$)`) : null;
  const contained = [];
  const ports = [];
  const el = (type, name, plc, rep, extra = '$') => { const e = ent(`${type}(${g()},${own},'${name}',$,$,${plc},${rep},${extra},$)`); contained.push(e); return e; };
  const shape = (items) => ent(`IFCPRODUCTDEFINITIONSHAPE($,$,(${ent(`IFCSHAPEREPRESENTATION(${ctx},'Body','SweptSolid',(${items.join(',')}))`)}))`);
  /** A straight duct from a to b (feet), w x d inches (d upright; round: w only). */
  const duct = (name, a, b, w, d, round = false) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L, (b[2] - a[2]) / L];
    const across = Math.abs(dir[2]) > 0.9 ? [1, 0, 0] : [-dir[1], dir[0], 0];
    const plc = ent(`IFCLOCALPLACEMENT(${lp0},${A3(P(...a), D(...dir), D(...across))})`);
    const prof = round ? ent(`IFCCIRCLEPROFILEDEF(.AREA.,$,$,${f((w / 24) * M)})`) : ent(`IFCRECTANGLEPROFILEDEF(.AREA.,$,$,${f((w / 12) * M)},${f((d / 12) * M)})`);
    const solid = ent(`IFCEXTRUDEDAREASOLID(${prof},${A3(P(0, 0, 0))},${D(0, 0, 1)},${f(L * M)})`);
    return el('IFCDUCTSEGMENT', name, plc, shape([solid]));
  };
  /** A piece known by its box (min, max feet). */
  const boxed = (type, name, min, max, props = {}) => {
    const plc = ent(`IFCLOCALPLACEMENT(${lp0},${world})`);
    const bb = ent(`IFCBOUNDINGBOX(${P(...min)},${f((max[0] - min[0]) * M)},${f((max[1] - min[1]) * M)},${f((max[2] - min[2]) * M)})`);
    const e = el(type, name, plc, shape([bb]));
    const vals = Object.entries(props).map(([k, v]) => ent(`IFCPROPERTYSINGLEVALUE('${k}',$,IFCLABEL('${v}'),$)`));
    if (vals.length) ent(`IFCRELDEFINESBYPROPERTIES(${g()},${own},$,$,(${e}),${ent(`IFCPROPERTYSET(${g()},${own},'Identity Data',$,(${vals.join(',')}))`)})`);
    return e;
  };
  const port = (host, at) => { const p = ent(`IFCDISTRIBUTIONPORT(${g()},${own},'Port',$,$,${ent(`IFCLOCALPLACEMENT(${lp0},${A3(P(...at))})`)},$,.SOURCEANDSINK.,.DUCT.,$)`); ports.push([host, p]); return p; };
  const connect = (p, q) => ent(`IFCRELCONNECTSPORTS(${g()},${own},$,$,${p},${q},$)`);
  const system = (name, pre, members) => { const s = ent(`IFCDISTRIBUTIONSYSTEM(${g()},${own},'${name}',$,$,$,.${pre}.)`); ent(`IFCRELASSIGNSTOGROUP(${g()},${own},$,$,(${members.join(',')}),$,${s})`); };

  const ahu = boxed('IFCUNITARYEQUIPMENT', 'Air Handling Unit: 4000 CFM', [-4, -2, 0], [0, 2, 11], { Mark: 'AHU-1' });
  const m1 = duct('Duct 1', [0, 0, 10], [16, 0, 10], 24, 12);
  const cpl = boxed('IFCDUCTFITTING', 'Rectangular Union', [15.9, -1.1, 9.4], [16.1, 1.1, 10.6]);
  const m2 = duct('Duct 2', [16, 0, 10], [29, 0, 10], 24, 12);
  const elb = boxed('IFCDUCTFITTING', 'Rectangular Elbow - Radius', [29, -1, 9.5], [31, 1, 10.5]);
  const m3 = duct('Duct 3', [30, 1, 10], [30, 19, 10], 18, 12);
  const tee = boxed('IFCDUCTFITTING', 'Rectangular Tee', [29, 19, 9.5], [31, 21, 10.5]);
  const t1 = duct('Duct 4', [29, 20, 10], [20, 20, 10], 12, 12);
  const t2 = duct('Duct 5', [31, 20, 10], [40, 20, 10], 12, 12);
  const tko = boxed('IFCDUCTFITTING', 'Round Takeoff', [9.6, 1, 9.6], [10.4, 1.5, 10.4]);
  const b1 = duct('Duct 6', [10, 1.5, 10], [10, 12, 10], 8, 8, true);
  const vav = boxed('IFCAIRTERMINALBOX', 'VAV Unit - Single Duct: 8"', [9, 12, 9.4], [11, 14, 10.6], { Mark: 'VAV-1' });
  const dch = duct('Duct 7', [10, 14, 10], [10, 22, 10], 12, 8);
  const tk2 = boxed('IFCDUCTFITTING', 'Round Takeoff', [10.5, 17.7, 9.7], [11, 18.3, 10.3]);
  const ro = duct('Duct 8', [11, 18, 10], [14, 18, 10], 6, 6, true);
  const dif = boxed('IFCAIRTERMINAL', 'Supply Diffuser: 24x24 - 6 Neck', [13, 17, 9], [15, 19, 9.1]);
  const ret = duct('Duct 9', [0, -5, 10], [15, -5, 10], 20, 10);
  const grl = boxed('IFCAIRTERMINAL', 'Return Grille: 24 x 24 Face 12 x 12 Connection', [15, -6, 9], [17, -4, 9.1]);
  ent(`IFCPIPESEGMENT(${g()},${own},'Pipe 1',$,$,${ent(`IFCLOCALPLACEMENT(${lp0},${world})`)},$,$,$)`);
  // the model's own connections for the main
  connect(port(m1, [16, 0, 10]), port(cpl, [16, 0, 10]));
  connect(port(cpl, [16, 0, 10]), port(m2, [16, 0, 10]));
  if (building) {
    // the return duct and its grille held by the building itself
    ent(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${g()},${own},$,$,(${contained.filter((e) => e !== ret && e !== grl).join(',')}),${storey})`);
    ent(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${g()},${own},$,$,(${ret},${grl}),${building})`);
  } else ent(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${g()},${own},$,$,(${contained.join(',')}),${storey})`);
  for (const [host, p] of ports) ent(`IFCRELNESTS(${g()},${own},$,$,${host},(${p}))`);
  system('Supply Air 1', 'SUPPLYAIR', [ahu, m1, cpl, m2, elb, m3, tee, t1, t2, tko, b1, vav, dch, tk2, ro, dif]);
  system('Return Air 1', 'RETURNAIR', [ret, grl]);
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('ViewDefinition'),'2;1');\nFILE_NAME('made-up.ifc','2026-10-30',(''),(''),'','','');\nFILE_SCHEMA(('${schema}'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

