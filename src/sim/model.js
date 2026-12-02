// A frame model for the solver from the design's members (SIMULATION): every member's line (its sketch line, end to
// end), its section and material, joined where the lines meet - end to end, or an end landing part way along another
// member (that member is cut there so they join). Lines that only cross are not joined. Pure: no DOM, no kernel.
//
//   buildFrameModel(lines, {tol}) -> {nodes, members, pieces: Map(line id -> [member ids, a to b]), joints: Map}
//   lines: [{id, a: [x,y,z], b: [x,y,z], up: [x,y,z], sec: {A, Iy, Iz, J}, mat: {E, G}, releases?}]
//   joints: Map(node id -> {at, lines: Set(line ids)})

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Where p is along the segment a-b: {t (0..1), off (distance from the line)}. */
function along(p, a, b) {
  const d = sub(b, a), L2 = dot(d, d);
  const t = L2 > 0 ? dot(sub(p, a), d) / L2 : 0;
  const q = [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
  return { t, off: dist(p, q) };
}

export function buildFrameModel(lines, { tol = 1e-3 } = {}) {
  const nodes = [];
  const nodeAt = (p) => {
    for (const n of nodes) if (dist(n.at, p) <= tol) return n;
    const n = { id: `n${nodes.length + 1}`, at: [...p], lines: new Set() };
    nodes.push(n);
    return n;
  };
  // the ends first, so a joint's position is an end's own
  for (const l of lines) { nodeAt(l.a).lines.add(l.id); nodeAt(l.b).lines.add(l.id); }
  // every joint part way along a line cuts it there
  const cuts = new Map(lines.map((l) => [l.id, []]));
  for (const l of lines) {
    const L = dist(l.a, l.b);
    for (const n of nodes) {
      if (n.lines.has(l.id)) continue;
      const { t, off } = along(n.at, l.a, l.b);
      if (off <= tol && t * L > tol && (1 - t) * L > tol) { cuts.get(l.id).push({ t, n }); n.lines.add(l.id); }
    }
  }
  const members = [], pieces = new Map();
  for (const l of lines) {
    const stops = [{ t: 0, n: nodeAt(l.a) }, ...cuts.get(l.id).sort((p, q) => p.t - q.t), { t: 1, n: nodeAt(l.b) }];
    const ids = [];
    for (let i = 0; i + 1 < stops.length; i++) {
      const id = stops.length > 2 ? `${l.id}.${i + 1}` : String(l.id);
      const rel = {};
      // a released end of the line stays released only at the line's own ends
      if (i === 0 && l.releases?.a) rel.a = l.releases.a;
      if (i + 2 === stops.length && l.releases?.b) rel.b = l.releases.b;
      members.push({ id, a: stops[i].n.id, b: stops[i + 1].n.id, ...l.sec, E: l.mat.E, G: l.mat.G, up: l.up, ...(Object.keys(rel).length ? { releases: rel } : {}), line: l.id });
      ids.push(id);
    }
    pieces.set(l.id, ids);
  }
  const joints = new Map(nodes.map((n) => [n.id, { at: n.at, lines: n.lines }]));
  return { nodes: nodes.map((n) => ({ id: n.id, at: n.at })), members, pieces, joints };
}

/** The joint nearest a point (for a support or a load picked on the model): {id, d} or null past `within`. */
export function nearestJoint(model, p, within = Infinity) {
  let best = null;
  for (const n of model.nodes) {
    const d = dist(n.at, p);
    if (d <= within && (!best || d < best.d)) best = { id: n.id, d };
  }
  return best;
}

/**
 * A point load on a line (as the person picked it, at fraction t of the whole line) on the right piece:
 * {member, at} with `at` the fraction along that piece.
 */
export function onLine(model, lineId, t) {
  const ids = model.pieces.get(lineId) || [];
  if (!ids.length) return null;
  const byId = new Map(model.members.map((m) => [m.id, m]));
  const nodes = new Map(model.nodes.map((n) => [n.id, n]));
  const first = byId.get(ids[0]), last = byId.get(ids[ids.length - 1]);
  const a = nodes.get(first.a).at, b = nodes.get(last.b).at, L = dist(a, b);
  let s = 0;
  for (const id of ids) {
    const m = byId.get(id), len = dist(nodes.get(m.a).at, nodes.get(m.b).at);
    if (t * L <= s + len + 1e-9 || id === ids[ids.length - 1]) return { member: id, at: Math.min(1, Math.max(0, (t * L - s) / len)) };
    s += len;
  }
  return null;
}
