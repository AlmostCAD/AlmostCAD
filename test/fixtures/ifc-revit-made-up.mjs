// Made-up IFC4 models written the way the Revit reader (rvt-rs) writes a Revit file (round 9, #82): every piece known only
// by its box (BodySource a record's box), its ports placed where its connectors are, the ports joined pair by pair - and
// no Size: the sizes come from the boxes. Written in metres, drawn in feet. No real job: the pieces are made up.
//
//   revitIfc({ pieces, links, storeys }) -> IFC text
//     pieces: [{ id, type ('IFCDUCTSEGMENT', 'IFCDUCTFITTING', 'IFCAIRTERMINAL', 'IFCBUILDINGELEMENTPROXY' ...), name,
//                min: [x, y, z], max: [x, y, z] (feet), ports: [[x, y, z]...], system ('Supply Air' / 'Return Air' /
//                'Exhaust Air'), props: { Category, ... } }]
//     links:  [[id, portIndex, id, portIndex]] - the model's joined connectors
//     storeys: [['Level 1', 0], ['Roof', 14]] (feet)
const M = 0.3048;

export function revitIfc({ pieces, links = [], storeys = [['Level 1', 0]] }) {
  const lines = [];
  let n = 0;
  const ent = (s) => { n += 1; lines.push(`#${n}=${s};`); return `#${n}`; };
  let gid = 0;
  const g = () => `'${String(++gid).padStart(22, '0')}'`;
  const f = (v) => (Math.round(v * 1e9) / 1e9).toFixed(6);
  const P = (x, y, z) => ent(`IFCCARTESIANPOINT((${f(x * M)},${f(y * M)},${f(z * M)}))`);
  const A3 = (o) => ent(`IFCAXIS2PLACEMENT3D(${o},$,$)`);
  const own = ent('IFCOWNERHISTORY($,$,$,.NOCHANGE.,$,$,$,0)');
  const units = ent(`IFCUNITASSIGNMENT((${ent('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)')}))`);
  const world = A3(P(0, 0, 0));
  const ctx = ent(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${world},$)`);
  ent(`IFCPROJECT(${g()},${own},'Made-up Revit Office',$,$,$,$,(${ctx}),${units})`);
  const lp0 = ent(`IFCLOCALPLACEMENT($,${world})`);
  const lvls = storeys.map(([name, z]) => ent(`IFCBUILDINGSTOREY(${g()},${own},'${name}',$,$,${ent(`IFCLOCALPLACEMENT($,${A3(P(0, 0, z))})`)},$,'${name}',.ELEMENT.,${f(z * M)})`));
  const byId = new Map();
  const portsOf = new Map();
  const systems = new Map();
  for (const pc of pieces) {
    const bb = ent(`IFCBOUNDINGBOX(${P(...pc.min)},${f((pc.max[0] - pc.min[0]) * M)},${f((pc.max[1] - pc.min[1]) * M)},${f((pc.max[2] - pc.min[2]) * M)})`);
    const rep = ent(`IFCPRODUCTDEFINITIONSHAPE($,$,(${ent(`IFCSHAPEREPRESENTATION(${ctx},'Body','BoundingBox',(${bb}))`)}))`);
    const plc = ent(`IFCLOCALPLACEMENT(${lp0},${world})`);
    const e = ent(`${pc.type}(${g()},${own},'${pc.name}',$,$,${plc},${rep},$,$)`);
    byId.set(pc.id, e);
    const props = { BodySource: 'partition_element_record_bbox', ProfileResolved: 'F', ...(pc.props || {}) };
    const vals = Object.entries(props).map(([k, v]) => ent(`IFCPROPERTYSINGLEVALUE('${k}',$,IFCLABEL('${v}'),$)`));
    ent(`IFCRELDEFINESBYPROPERTIES(${g()},${own},$,$,(${e}),${ent(`IFCPROPERTYSET(${g()},${own},'Revit',$,(${vals.join(',')}))`)})`);
    portsOf.set(pc.id, (pc.ports || []).map((at) => ent(`IFCDISTRIBUTIONPORT(${g()},${own},'Port',$,$,${ent(`IFCLOCALPLACEMENT(${lp0},${A3(P(...at))})`)},$,.SOURCEANDSINK.,.DUCT.,$)`)));
    if (pc.system) (systems.get(pc.system) || systems.set(pc.system, []).get(pc.system)).push(e);
  }
  for (const [a, i, b, j] of links) ent(`IFCRELCONNECTSPORTS(${g()},${own},$,$,${portsOf.get(a)[i]},${portsOf.get(b)[j]},$)`);
  for (const [id, ps] of portsOf) if (ps.length) ent(`IFCRELNESTS(${g()},${own},$,$,${byId.get(id)},(${ps.join(',')}))`);
  ent(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${g()},${own},$,$,(${[...byId.values()].join(',')}),${lvls[0]})`);
  for (const [name, members] of systems) {
    const pre = /return/i.test(name) ? 'RETURNAIR' : /exhaust/i.test(name) ? 'EXHAUSTAIR' : 'SUPPLYAIR';
    const s = ent(`IFCDISTRIBUTIONSYSTEM(${g()},${own},'${name}',$,$,$,.${pre}.)`);
    ent(`IFCRELASSIGNSTOGROUP(${g()},${own},$,$,(${members.join(',')}),$,${s})`);
  }
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('ViewDefinition'),'2;1');\nFILE_NAME('made-up-revit.ifc','2026-10-31',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

/** A duct piece of the reader's kind: its box, its two ports at its ends' middles (along x, y or z). */
export function boxDuct(id, axis, from, to, at, w, d, system = 'Supply Air') {
  // axis 0: along x at (y, z) = at; 1: along y at (x, z) = at; 2: up at (x, y) = at. w across flat, d upright (in)
  const hw = w / 24, hd = d / 24;
  const [u, v] = at;
  const box = axis === 0 ? [[from, u - hw, v - hd], [to, u + hw, v + hd]] : axis === 1 ? [[u - hw, from, v - hd], [u + hw, to, v + hd]] : [[u - hw, v - hd, from], [u + hw, v + hd, to]];
  const pt = (s) => (axis === 0 ? [s, u, v] : axis === 1 ? [u, s, v] : [u, v, s]);
  return { id, type: 'IFCDUCTSEGMENT', name: `Duct-${id}`, min: box[0], max: box[1], ports: [pt(from), pt(to)], system, props: { Category: 'Ducts' } };
}
