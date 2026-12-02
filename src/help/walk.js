// A walkthrough step's "done when" (0.34.0; help/walkthroughs/*.json): pure (Node-tested), used by the Help page.

/** A step's "done when" against what the program says it is doing: a command run since the step began, a workspace or
 * mode showing, a program's tab showing. */
export function stepDone(done, c, t0 = 0) {
  if (!done || !c) return false;
  if (done.cmd) return (c.recent || []).some((r) => r.id === done.cmd && Number(r.t) >= t0);
  if (done.ws) return String(c.ws || '').toLowerCase() === String(done.ws).toLowerCase();
  if (done.mode) return String(c.mode || '') === String(done.mode);
  if (done.program) return c.active === done.program;
  return false;
}
