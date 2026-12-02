// The Revit reader with a stand-in decoder, for e2e flows (0.101.0): no Revit file with ducts that rvt-rs 0.15.0 decodes
// can be shipped (its public corpus has none), so a marked .rvt's bytes are "decoded" into the made-up model of
// test/fixtures/rvt-model-made-up.mjs - rvt-rs's own model, as its decoder hands it on - and everything after that is the
// app's own: the Revit reader's worker (dist/rvt-worker.js), rvt-rs's own writer (modelToIfcStep, its WebAssembly),
// AlmostTakeoff's reader, TAKEOFF, Load Model. Any other .rvt (mep-2024.rvt) goes to rvt-rs's real decoder.
//
//   REVIT_DUCTS_BYTES                 the marked file's bytes (write them as "<name>.rvt", or serve them)
//   standInRvtReader(context)       routes the page's vendor/rvt/rvt.js (a Playwright BrowserContext; before any .rvt
//                                     is read: a module once fetched is kept)
import fs from 'node:fs';
import { rvtModelOf, RVT_DUCTS, RVT_FITTINGS, savedParametersOf } from '../../test/fixtures/rvt-model-made-up.mjs';

const MARK = 'MADE-UP REVIT MODEL WITH DUCTS';
export const REVIT_DUCTS_BYTES = Buffer.from(MARK, 'latin1');

export async function standInRvtReader(context) {
  const real = fs.readFileSync(new URL('../../dist/vendor/rvt/rvt.js', import.meta.url), 'utf8');
  const stub = `import init, * as real from './rvt-real.js';
const MODEL = ${JSON.stringify(rvtModelOf({ ducts: RVT_DUCTS, fittings: RVT_FITTINGS, placed: [2001, 2004, 2006], tags: true }))};
const PARAMS = ${JSON.stringify(savedParametersOf())};
const MARK = ${JSON.stringify(MARK)};
const ours = (b) => !!b && b.length === MARK.length && String.fromCharCode(...b) === MARK;
export default (o) => init(o);
export function openRvtBytesWithDiagnosticsMode(bytes, mode) { return ours(bytes) ? { model: MODEL, diagnostics: { warnings: [] } } : real.openRvtBytesWithDiagnosticsMode(bytes, mode); }
export const modelToIfcStep = real.modelToIfcStep;
// (0.101.1) rvt-rs 0.16.1's savedParameters: the made-up file's own for the marked file, the real one's for any other
export function savedParameters(bytes, ids, limits) { return ours(bytes) ? JSON.stringify(PARAMS) : real.savedParameters(bytes, ids, limits); }
`;
  await context.route('**/vendor/rvt/rvt.js', (r) => r.fulfill({ status: 200, body: stub, contentType: 'text/javascript' }));
  await context.route('**/vendor/rvt/rvt-real.js', (r) => r.fulfill({ status: 200, body: real, contentType: 'text/javascript' }));
}
