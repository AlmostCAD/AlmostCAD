// (c120m fix round) PRINT's slicer off the page's thread: the plate's parts in, the layers' paths and the checked G-code
// out, how far it is on the way. The page stays usable while it runs and Cancel ends the worker at once. Bundled as
// dist/print-slice-worker.js (build.mjs).
//   in:  { parts: [{ id, name, mesh: { pos, idx } }] (millimeters, placed on the bed), S, printer, material, name }
//   out: { progress: { stage, done, of } }... then { ok: true, slice, gcode } | { ok: false, error, userInput }
import { sliceSteps } from './slicer.js';
import { writeGcode } from './gcode.js';

self.onmessage = (e) => {
  const { parts, S, printer, material, name } = e.data;
  try {
    const it = sliceSteps(parts, S, printer);
    let t = 0;
    let r;
    for (;;) {
      r = it.next();
      if (r.done) break;
      const now = Date.now();
      if (now - t > 100) { self.postMessage({ progress: r.value }); t = now; }
    }
    const slice = r.value;
    const gcode = writeGcode(slice, { printer, material, S, name });
    self.postMessage({ ok: true, slice, gcode });
  } catch (err) {
    self.postMessage({ ok: false, error: String(err?.message || err), userInput: /^Nothing on the plate/.test(String(err?.message || '')) });
  }
};
