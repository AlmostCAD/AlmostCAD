// (c120m fix round) What a MESH step found, for the AI's add_feature / edit_feature / get_feature answers: Repair's
// report (what it fixed, per body), Reduce's and Remesh's triangle counts, Shell's holes, Prismatic's faces - the words
// the step's dialog shows, from the engine (meshReport).
// (0.118.0) The engine knows a mesh body by the file it came from; the report names each body as the browser does
// ("Bracket (2)", or the name it was given), so two inserts of one file can be told apart.

/** hint (the engine's name) -> the browser names of the step's bodies with that hint, in the step's order. */
export function meshNamesOf(app, f) {
  const all = app.bodyAll || app.bodyList || [];
  const byId = new Map(all.map((b) => [b.id, b]));
  const seq = new Map();
  for (const id of f?.bodies || []) {
    let hint = byId.get(id)?.nameHint;
    if (!hint) hint = all.find((b) => b.meta?.fromMeshId === id)?.meta?.fromMesh; // a mesh Convert Mesh used up
    const name = app.doc?.data?.bodies?.[id]?.name;
    if (!hint || !name) continue;
    if (!seq.has(hint)) seq.set(hint, []);
    seq.get(hint).push(name);
  }
  return seq;
}

/** The report's text and rows with the engine's names put right (each line "<name>: ..." in the step's order). */
export function renameReport(seq, text, bodies) {
  if (!seq.size) return { text, bodies };
  const hints = [...seq.keys()].sort((a, b) => b.length - a.length);
  const taker = () => { const used = new Map(); return (h) => { const list = seq.get(h); const k = used.get(h) || 0; used.set(h, k + 1); return list[Math.min(k, list.length - 1)]; }; };
  const nextLine = taker();
  const lines = String(text).split('\n').map((line) => {
    const h = hints.find((x) => line.startsWith(`${x}:`));
    return h ? `${nextLine(h)}${line.slice(h.length)}` : line;
  });
  const nextRow = taker();
  const rows = Array.isArray(bodies) ? bodies.map((r) => (r && seq.has(r.body) ? { ...r, body: nextRow(r.body) } : r)) : bodies;
  return { text: lines.join('\n'), bodies: rows };
}

/** { report, report_bodies? } of a mesh step, or {} (another kind of step, or a step that said nothing). */
export async function meshReportOf(app, f) {
  if (!f || !/^mesh/.test(String(f.type || ''))) return {};
  let r = null;
  try { r = await app.kernel?.call('meshReport', { id: f.id }); } catch { r = null; }
  if (!r?.text) return {};
  const { text, bodies } = renameReport(meshNamesOf(app, f), r.text, r.bodies);
  return { report: text, ...(Array.isArray(bodies) && bodies.length ? { report_bodies: bodies } : {}) };
}
