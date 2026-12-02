// Other trades' models read off the UI thread (0.94.0): an IFC file's bytes in; out, ifcmesh.js's elements prepared
// for TAKEOFF by clash.js - one geometry a trade with its bounding volume hierarchy - their arrays handed over, not
// copied. One worker a file, ended afterwards (the memory a big model takes is given back). Bundled as
// dist/ifcmesh-worker.js.
//   in:  { bytes: Uint8Array, params?: Revit's saved parameters by ElementId (0.101.1) }
//   out: { ok: true, data } (clash.js unpackModel) | { ok: false, error }
import { ifcMeshes } from './ifcmesh.js';
import { prepareModel, packModel } from './clash.js';

self.onmessage = (e) => {
  try {
    const text = new TextDecoder('utf-8').decode(e.data.bytes);
    if (!/ISO-10303-21/.test(text.slice(0, 2000))) throw new Error('This is not an IFC file');
    const { data, transfer } = packModel(prepareModel(ifcMeshes(text, { params: e.data.params || null }), { keep: false }));
    self.postMessage({ ok: true, data }, transfer);
  } catch (err) {
    self.postMessage({ ok: false, error: String(err?.message || err) });
  }
};
