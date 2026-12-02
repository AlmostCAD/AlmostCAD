// The 0.113.0 solid feature tools' handlers (c113f): the Chamfer's and the Fillet's new types (edgeplus.js) and the
// Hole's (threadfeat.js) in front of the old ones (a step of a kind that was there before goes on to SOLID_FEATURES'
// own), the Thread (threadfeat.js) and the body and face edits (bodyedit.js).
import { chamferPlus, filletPlus, edgeSide } from './edgeplus.js';
import { thread, holePlus, query as threadQuery } from './threadfeat.js';
import { splitbody, splitface, scale, draft, offsetface, replaceface } from './bodyedit.js';

export const F113_FEATURES = { chamfer: chamferPlus, fillet: filletPlus, thread, hole: holePlus, splitbody, splitface, scale, draft, offsetface, replaceface };

/** The dialogs' questions (engine handler f113Query). */
export function f113Query(ask, o, st, rs) {
  if (ask === 'edgeSide') { try { return edgeSide(o, rs); } catch { return null; } }
  return threadQuery(ask, o, st, rs);
}
