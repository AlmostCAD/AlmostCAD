// (c120m) PRINT's 3MF project: a plate's parts for the person's own slicer. Each part is written once as it is in the
// design (millimeters) and placed on the plate by its build item's transform (the turn and where it stands), so the
// slicer opens it oriented and arranged as PRINT has it; the printer, the material and the settings go in
// Metadata/print_settings.json (and in words in the model's Description). Pure.
import { makeZip } from '../io/zip.js';
import { apply3 } from './orient.js';

const esc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const num = (x) => String(Number(Number(x).toPrecision(9)));

/** The 3MF transform of a turn R (rows) and a move t: 3MF multiplies a row vector, so it carries R's columns as rows. */
export function itemTransform(R, t) {
  return [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8], t[0], t[1], t[2]].map(num).join(' ');
}

/**
 * parts: [{ name, mesh (as in the design, mm), placed (the same mesh turned and stood on the plate), R }]. -> zip bytes.
 */
export function write3mfProject(parts, { name = 'AlmostCAD', printer, material, settings, plate = 1 } = {}) {
  const objs = [], items = [];
  parts.forEach((p, k) => {
    const id = k + 1;
    const v = [];
    for (let i = 0; i < p.mesh.pos.length; i += 3) v.push(`<vertex x="${num(p.mesh.pos[i])}" y="${num(p.mesh.pos[i + 1])}" z="${num(p.mesh.pos[i + 2])}"/>`);
    const t = [];
    for (let i = 0; i < p.mesh.idx.length; i += 3) t.push(`<triangle v1="${p.mesh.idx[i]}" v2="${p.mesh.idx[i + 1]}" v3="${p.mesh.idx[i + 2]}"/>`);
    objs.push(`<object id="${id}" type="model" name="${esc(p.name)}"><mesh><vertices>${v.join('')}</vertices><triangles>${t.join('')}</triangles></mesh></object>`);
    // where the first vertex went is where R and the move take it
    const q = apply3(p.R, [p.mesh.pos[0], p.mesh.pos[1], p.mesh.pos[2]]);
    const move = [p.placed.pos[0] - q[0], p.placed.pos[1] - q[1], p.placed.pos[2] - q[2]];
    items.push(`<item objectid="${id}" transform="${itemTransform(p.R, move)}"/>`);
  });
  const desc = `Plate ${plate} for ${printer?.name || 'a printer'}, ${material?.name || ''} - layer ${settings?.layer} mm, ${settings?.walls} walls, ${settings?.infill}% ${settings?.pattern} infill, supports ${settings?.supports ? `${settings.supportType} past ${settings.supportAngle} deg${settings.plateOnly ? ', build plate only' : ''}` : 'off'}, ${settings?.adhesion}`;
  const model = '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">'
    + `<metadata name="Title">${esc(name)}</metadata><metadata name="Application">AlmostCAD</metadata><metadata name="Description">${esc(desc)}</metadata>`
    + `<resources>${objs.join('')}</resources><build>${items.join('')}</build></model>\n`;
  const types = '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>'
    + '<Default Extension="json" ContentType="application/json"/></Types>\n';
  const rels = '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>\n';
  const meta = JSON.stringify({ application: 'AlmostCAD', plate, printer, material, settings, parts: parts.map((p) => ({ name: p.name, turn: p.R })) }, null, 2);
  return makeZip([{ name: '[Content_Types].xml', data: types }, { name: '_rels/.rels', data: rels }, { name: '3D/3dmodel.model', data: model }, { name: 'Metadata/print_settings.json', data: meta }]);
}
