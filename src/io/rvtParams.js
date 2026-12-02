// Revit's own parameters for the ducts (0.101.1): rvt-rs 0.16.1's savedParameters, asked once for every IfcDuctSegment of
// the IFC the Revit reader wrote (their Tag is Revit's ElementId). Used by the Revit reader's worker (rvtWorker.js); apart
// from it so that it is tested in Node.
//   ductTags(ifc) -> [ElementId]
//   readParams(lib, bytes, ifc) -> { params?: { "<ElementId>": [entry] }, paramsNote?: string }   never throws

/** The ElementIds (IFC Tag) of every IfcDuctSegment in the IFC text. */
export function ductTags(ifc) {
  const ids = new Set();
  for (const m of ifc.matchAll(/IFCDUCTSEGMENT\(([^;]*)\);/g)) {
    // GlobalId, OwnerHistory, Name, Description, ObjectType, ObjectPlacement, Representation, Tag: the 8th argument
    const a = m[1].match(/'(?:[^']|'')*'|[^,]+/g) || [];
    const tag = String(a[7] ?? '').trim().replace(/^'|'$/g, '');
    if (/^\d+$/.test(tag)) ids.add(Number(tag));
  }
  return [...ids];
}

export function readParams(lib, bytes, ifc) {
  try {
    if (typeof lib.savedParameters !== 'function') return {};
    const ids = ductTags(ifc);
    if (!ids.length) return {};
    const j = JSON.parse(lib.savedParameters(bytes, ids, null));
    if (!j?.release_read) return { paramsNote: `Revit's own sizes are not read from a Revit ${j?.release ? `${j.release} ` : ''}file: the sizes are worked out from the connectors and the boxes.` };
    return { params: j.elements && typeof j.elements === 'object' ? j.elements : {} };
  } catch (err) {
    // (the error itself only to the console: the note is shop words)
    console.warn('[rvt] savedParameters failed:', err);
    return { paramsNote: "Revit's own sizes could not be read from this file: the sizes are worked out from the connectors and the boxes." };
  }
}

