// Finish Sketch with AutoConstrain on (0.113.0, c113s; the Sketch Palette's AutoConstrain on Finish).
import { toast } from '../ui/dom.js';
import { planAutoConstrain, applyAutoPlan, AUTO_KINDS, AUTO_DEFAULTS } from './autoconstrain.js';

/**
 * Finish Sketch with AutoConstrain on (the Sketch Palette): the constraints the sketch nearly keeps, at the last
 * AutoConstrain's tolerances, added as one undo step before the sketch closes (no dimensions). -> how many were added.
 */
export function finishAuto(app, ed) {
  const P = app.prefs.autoConstrain || {};
  let tol = AUTO_DEFAULTS.tol, angTol = AUTO_DEFAULTS.angTol;
  try { if (P.tolExpr) tol = app.doc.evalExpr(P.tolExpr, 'length'); if (P.angExpr) angTol = app.doc.evalExpr(P.angExpr, 'angle'); } catch { /* the defaults */ }
  const kinds = new Set(AUTO_KINDS.filter((k) => !(P.off || []).includes(k)));
  const plan = planAutoConstrain(ed.sk, ed.dimValue, { tol, angTol, kinds, dims: false });
  const n = plan.items.length;
  if (!n) return 0;
  ed.begin('AutoConstrain');
  applyAutoPlan(ed.sk, plan, () => null);
  ed.solve();
  toast(`AutoConstrain added ${n} ${n === 1 ? 'constraint' : 'constraints'} as the sketch finished`, 'info');
  return n;
}

