// MANUFACTURE (CAM): one operation's toolpath, worked out from the setup's context (pure; the worker runs it, tests call
// it straight). P = the operation's numbers (src/cam/doc.js opNumbers: expressions worked out, feeds filled in).
//   generateOp(ctx, P, tool, feeds, machine, place) -> { moves, warnings, errors, info, stats, heights, ms }
// 0.121: every toolpath is checked against the model as it is made (the tool's envelope, the control's compensation
// worked out, what the operation may cut past the model allowed): a move into the model is an error in words.
import { millOp } from './mill.js';
import { turnOp } from './turn.js';
import { resolveFeeds, pathStats } from './toolpath.js';
import { gougeCheck } from './sim.js';

const at = (p, lathe) => (lathe ? `X${(p[0] * 2).toFixed(4)} Z${p[2].toFixed(4)}` : `X${p[0].toFixed(4)} Y${p[1].toFixed(4)} Z${p[2].toFixed(4)}`);

export function generateOp(ctx, P, tool, feeds, machine, place = null) {
  const t0 = Date.now();
  const lathe = ctx.kind === 'turn';
  // (0.118.1 B9) the machine and where the WCS sits in it: a contour's leads kept inside the travel
  const r = lathe ? turnOp(ctx, P, tool, feeds, machine) : millOp(ctx, P, tool, { travel: travelBox(machine, place) });
  if (!lathe) resolveFeeds(r.moves, { feed: feeds.feed, plunge: feeds.plunge, ramp: feeds.ramp, lead: feeds.lead ?? feeds.feed * 0.6, finish: feeds.finish ?? feeds.feed });
  const stats = lathe ? r.stats : pathStats(r.moves, machine);
  const errors = [];
  const t1 = Date.now();
  const g = r.moves.length ? gougeCheck(ctx, P, tool, r.moves, r.info?.allow || null) : { depth: 0 };
  if (g.depth > 0) errors.push(`The toolpath cuts into the model ${g.depth.toFixed(4)}" at ${at(g.at, lathe)}: a tool or a part would break here`);
  return { ...r, warnings: tidyWarnings(r.warnings), errors, stats, ms: Date.now() - t0, checkMs: Date.now() - t1 };
}

/**
 * (0.118.1 B9) The tool centre's X / Y room in the WCS: [x0, y0, x1, y1] (the machine's travel less where the WCS
 * sits in it, as the simulation's travel check reads it), or null (no machine or no placement).
 */
export function travelBox(machine, place) {
  const t = machine?.travel;
  if (!t || !(t.x > 0) || !(t.y > 0) || !place || !Number.isFinite(place.x) || !Number.isFinite(place.y)) return null;
  return [-place.x, -place.y, t.x - place.x, t.y - place.y];
}

/** The same warning said for each hole (or pass) said once, with how many times. */
export function tidyWarnings(list) {
  const seen = new Map();
  for (const w of list || []) seen.set(w, (seen.get(w) || 0) + 1);
  return [...seen].map(([w, n]) => (n > 1 ? `${w} (${n} times)` : w));
}
