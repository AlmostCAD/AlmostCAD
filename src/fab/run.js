// Fab check runner: the kernel analysis, the interference batches and the checks on the open design (used by the
// Fab Check window, the fab package and AI control).
import { runChecks } from './check.js';
import { machinesOf } from './rules.js';
import { FRAME_STANDARDS } from '../frames/cutlist.js';
import { formatLength } from '../core/units.js';

// (c119w) checkedBodies, bodyName and stepNames live in names.js
import { checkedBodies, bodyName } from './names.js';
export { checkedBodies, bodyName, stepNames } from './names.js';

/** Formatting the checks use: decimals for sheet metal sizes (3 places), feet-inches for frame lengths. */
export const fabFormat = (app) => ({
  fmt: (v) => app.fmtDec(v, 3),
  fmtLen: (v) => formatLength(v, { format: 'architectural', denom: FRAME_STANDARDS.lengthDenom || 16 }),
});

/**
 * Run the fab check on the design as it stands. Interference is exact and runs in short batches so a rebuild never
 * waits long; a rebuild during the check makes the result `stale` (the caller runs it again).
 */
export async function fabCheck(app, { interference = true } = {}) {
  const gen = app._fabGen || 0;
  const index = app.doc.marker - 1;
  const ids = checkedBodies(app);
  const names = new Map(ids.map((id) => [id, bodyName(app, id)]));
  const machines = machinesOf(app.prefs);
  const stick = app.prefs.frameStick ?? FRAME_STANDARDS.stock.stickLength;
  if (!ids.length) {
    return { ...runChecks({ bodies: [], hits: [], machines, stick }), names, machines, stale: false, at: Date.now() };
  }
  const { bodies } = await app.kernel.call('fabAnalyze', { index, ids });
  let cutList = [];
  if (bodies.some((b) => b.kind === 'frame' || b.framePlate)) cutList = app.cutList?.length ? app.cutList : ((await app.refreshCutList?.()) || []);
  let hits = null;
  if (interference) {
    // a screw in its tapped (or missing) hole is the engagement check's business, not an interference
    const engaged = bodies.filter((b) => b.probe).flatMap((b) => b.probe.bodies.map((x) => `${b.id}|${x.id}`));
    hits = [];
    let from = 0;
    for (;;) {
      if ((app._fabGen || 0) !== gen) return { stale: true };
      const r = await app.kernel.call('fabInterference', { index, ids, from, budgetMs: 120, engaged });
      hits.push(...r.hits);
      if (r.next >= r.pairs) break;
      from = r.next;
    }
  }
  if ((app._fabGen || 0) !== gen) return { stale: true };
  const f = fabFormat(app);
  const res = runChecks({ bodies, hits, cutList, names, machines, stick, fmt: f.fmt, fmtLen: f.fmtLen });
  const bbox = new Map(bodies.map((b) => [b.id, b.bbox]));
  return { ...res, names, machines, bbox, stale: false, at: Date.now() };
}
