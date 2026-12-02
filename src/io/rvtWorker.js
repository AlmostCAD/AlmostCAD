// The Revit reader's worker (round 9, #1): a .rvt's bytes in, the IFC4 text the rvt-rs reader writes from it out
// (vendor/rvt: its WebAssembly, built from source, Apache-2.0; see vendor/rvt/SOURCE.txt). One worker per file, ended
// afterwards, so the memory the decoder takes on a big model is given back. Bundled as dist/rvt-worker.js.
//   in:  {bytes: Uint8Array, base: URL of the folder holding rvt.js / rvt_bg.wasm}
//   out: {ok: true, ifc: string, diagnostics, params?: {"<ElementId>": [entry]}, paramsNote?: string} | {ok: false, error}
// (0.101.1) params = rvt-rs 0.16.1's savedParameters for every IfcDuctSegment's Tag (called once, for all the ducts); a
// failure there is only a note (paramsNote), never a failed read.
import { readParams } from './rvtParams.js';
self.onmessage = async (e) => {
  const { bytes, base } = e.data || {};
  try {
    const lib = await import(/* webpackIgnore: true */ new URL('rvt.js', base).href);
    await lib.default({ module_or_path: new URL('rvt_bg.wasm', base).href });
    const r = lib.openRvtBytesWithDiagnosticsMode(bytes, 'geometry');
    const ifc = lib.modelToIfcStep(r.model);
    const { params, paramsNote } = readParams(lib, bytes, ifc);
    self.postMessage({ ok: true, ifc, ...(params ? { params } : {}), ...(paramsNote ? { paramsNote } : {}), diagnostics: r.diagnostics ? { warnings: (r.diagnostics.warnings || []).slice(0, 20) } : null });
  } catch (err) {
    self.postMessage({ ok: false, error: String(err?.message || err) });
  }
};
