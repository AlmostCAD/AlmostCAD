// Revit files into IFC in the page (round 9, #1): rvtToIfc(bytes) runs the Revit reader (rvt-rs, WebAssembly, in its
// own worker: src/io/rvtWorker.js) and resolves to the IFC4 text it writes. Revit 2023 to 2025 projects read best;
// 2026 and 2027 are tried. root: the app's folder (dist/), where rvt-worker.js and vendor/rvt/ are. -> Promise<string>
// (0.101.1) rvtRead(bytes) -> Promise<{ ifc, params, note }> also hands over the parameters Revit saved for the ducts
// (rvt-rs 0.16.1's savedParameters: { "<ElementId>": [entry] }, or null), `note` saying why when they could not be read.
export function rvtRead(bytes, { timeoutMs = 10 * 60 * 1000, root = document.baseURI } = {}) {
  return new Promise((resolve, reject) => {
    let w;
    try {
      w = new Worker(new URL('rvt-worker.js', root), { type: 'module' });
    } catch (e) { reject(new Error(`The Revit reader could not start: ${e.message || e}`)); return; }
    const done = (fn, v) => { clearTimeout(t); w.terminate(); fn(v); };
    const t = setTimeout(() => done(reject, new Error('The Revit reader took too long')), timeoutMs);
    w.onmessage = (e) => (e.data?.ok ? done(resolve, { ifc: e.data.ifc, params: e.data.params || null, note: e.data.paramsNote || null }) : done(reject, new Error(`The Revit reader could not read it: ${e.data?.error || 'no answer'}`)));
    w.onerror = (e) => done(reject, new Error(`The Revit reader stopped: ${e.message || 'an error'}`));
    const copy = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    w.postMessage({ bytes: copy, base: new URL('vendor/rvt/', root).href });
  });
}

export const rvtToIfc = async (bytes, opts) => (await rvtRead(bytes, opts)).ifc;
