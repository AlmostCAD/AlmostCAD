// The names the fab check and the exports give bodies (c119w: out of run.js, so STEP export and configurations name
// bodies without loading the fab check; run.js re-exports these).

/** Bodies the check looks at: the visible ones. */
export const checkedBodies = (app) => [...app.vp.bodies.values()].filter((b) => b.visible).map((b) => b.id);

/** Display name of a body (its browser name). */
export function bodyName(app, id) {
  const b = (app.bodyList || []).find((x) => x.id === id);
  return app.doc.bodyState(id)?.name || b?.nameHint || id;
}

/** (0.118.0) The names a STEP file gives its parts: each body's name in the browser ({id: name}). */
export function stepNames(app, ids) {
  return Object.fromEntries((ids || []).map((id) => [id, bodyName(app, id)]));
}
