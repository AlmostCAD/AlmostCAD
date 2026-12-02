// How straight duct is cut, and what each piece of the takeoff is called for good (pure, Node-tested) - 0.65.0, the
// shop drawing's labels: the plan's joints, the lengths written in the duct, AlmostCAM's pieces and DESIGN's straights
// all cut a straight the same way, and a piece keeps its id through edits elsewhere (its number on the shop drawing
// goes with it to AlmostCAM).
//
//   jointLength(job, standards) -> inches between joints: the takeoff's own when it gives one, else the shop's (Takeoff
//       Standards), else the job's, else 60
//   cutLengths(L, joint, shortest) -> [inches, ...] from the straight's start: full joints, then what is left; a remainder
//       shorter than `shortest` shares the last full joint (two even pieces, as AlmostCAM cuts it)
//   SHORTEST_CUT -> the shortest straight cut on its own (AlmostCAM's standards)
//   modelPieceIds(model) -> [id, ...] one per model piece (geometry.js buildModel), the same for the same piece of the
//       same takeoff after edits that do not touch it; a straight's cut k is `${id}@${k}`
import STANDARDS from '../jdtakeoff/standards.json' with { type: 'json' };

export const SHORTEST_CUT = STANDARDS.jductcam?.shortestCutIn?.value ?? 12;
const r16 = (v) => Math.round(v * 16) / 16;

/** Inches between joints for a job (geometry.js draws its joints so, AlmostCAM is sent pieces so). */
export function jointLength(job, standards = {}) {
  return (job?.jointFromTakeoff ? job.jointIn : standards?.jointIn?.value || job?.jointIn) || 60;
}

/** The pieces a straight L long is cut into, from its start (see the header). */
export function cutLengths(L, joint = 60, shortest = SHORTEST_CUT) {
  if (!(L > 1 / 32) || !(joint > 0)) return [];
  let full = Math.floor((L + 1e-6) / joint);
  let rem = r16(L - full * joint);
  if (!full) return [r16(L)];
  const out = [];
  let pair = 0;
  if (rem > 0 && rem < shortest) { full -= 1; pair = r16((joint + rem) / 2); rem = 0; }
  for (let i = 0; i < full; i++) out.push(joint);
  if (pair) out.push(pair, pair);
  if (rem >= 1 / 16) out.push(rem);
  return out;
}

/** One id per model piece (see the header): its item, kind and place in its line; a second of the same place counts on. */
export function modelPieceIds(model) {
  const seen = new Map();
  return (model?.pieces || []).map((p) => {
    const base = [p.key || p.run || '', p.kind, p.seg ?? '', p.vtx ?? '', p.which ?? '', p.acc ?? '', p.terminal ?? '', p.riser ? 'r' : '', p.drop ? 'd' : '', p.rising ?? ''].join('|');
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    return n ? `${base}#${n}` : base;
  });
}
