// DRAWING's Align and Distribute for what is written on a sheet (0.79.0, update D3): lining up several things at once:
// Align (Left, Center, Right, Top, Middle, Bottom) and Distribute (Horizontally,
// Vertically) for the duct labels and tags, notes, spot elevations and balloons picked, and Align Along a Line - the
// words of several along one line. Pure: their boxes on the paper in, how far each moves out.
//
//   ALIGNS                                   [{ id, label, cmd }] the eight, in the usual words
//   alignMoves(items, mode) -> [{ id, dx, dy }]   items [{ id, box: [x0, y0, x1, y1] }] (paper inches, y down); mode an
//     ALIGNS id. Left / Right: to the leftmost left / rightmost right side; Center / Middle: to the middle of them all;
//     Top / Bottom; Distribute: the first and last (by their middles) stay, the ones between spaced with equal gaps
//   alongMoves(items, p, q) -> [{ id, dx, dy }]   each one's middle onto the line through p and q, square to it
//   boxOfCorners(pts) -> [x0, y0, x1, y1]
export const ALIGNS = [
  { id: 'left', label: 'Align Left', cmd: 'dw.alignLeft' },
  { id: 'center', label: 'Align Center', cmd: 'dw.alignCenter' },
  { id: 'right', label: 'Align Right', cmd: 'dw.alignRight' },
  { id: 'top', label: 'Align Top', cmd: 'dw.alignTop' },
  { id: 'middle', label: 'Align Middle', cmd: 'dw.alignMiddle' },
  { id: 'bottom', label: 'Align Bottom', cmd: 'dw.alignBottom' },
  { id: 'distH', label: 'Distribute Horizontally', cmd: 'dw.distributeH' },
  { id: 'distV', label: 'Distribute Vertically', cmd: 'dw.distributeV' },
];

const ok = (b) => Array.isArray(b) && b.length === 4 && b.every(Number.isFinite);

/** The box round some points: [x0, y0, x1, y1], or null. */
export function boxOfCorners(pts) {
  const P = (pts || []).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (!P.length) return null;
  return [Math.min(...P.map((p) => p[0])), Math.min(...P.map((p) => p[1])), Math.max(...P.map((p) => p[0])), Math.max(...P.map((p) => p[1]))];
}

/** How far each one moves (see the header); the ones already there are left out. */
export function alignMoves(items, mode) {
  const L = (items || []).filter((x) => x && ok(x.box));
  if (L.length < 2) return [];
  const out = [];
  const add = (id, dx, dy) => { if (Math.abs(dx) > 1e-9 || Math.abs(dy) > 1e-9) out.push({ id, dx, dy }); };
  const x0 = Math.min(...L.map((x) => x.box[0])), x1 = Math.max(...L.map((x) => x.box[2]));
  const y0 = Math.min(...L.map((x) => x.box[1])), y1 = Math.max(...L.map((x) => x.box[3]));
  const mx = (b) => (b[0] + b[2]) / 2, my = (b) => (b[1] + b[3]) / 2;
  if (mode === 'left') for (const x of L) add(x.id, x0 - x.box[0], 0);
  else if (mode === 'right') for (const x of L) add(x.id, x1 - x.box[2], 0);
  else if (mode === 'center') for (const x of L) add(x.id, (x0 + x1) / 2 - mx(x.box), 0);
  else if (mode === 'top') for (const x of L) add(x.id, 0, y0 - x.box[1]);
  else if (mode === 'bottom') for (const x of L) add(x.id, 0, y1 - x.box[3]);
  else if (mode === 'middle') for (const x of L) add(x.id, 0, (y0 + y1) / 2 - my(x.box));
  else if (mode === 'distH' || mode === 'distV') {
    if (L.length < 3) return [];
    const h = mode === 'distH', a = h ? 0 : 1, b = h ? 2 : 3;
    const S = L.slice().sort((p, q) => (p.box[a] + p.box[b]) - (q.box[a] + q.box[b]));
    const span = S.at(-1).box[b] - S[0].box[a];
    const sizes = S.reduce((s, x) => s + (x.box[b] - x.box[a]), 0);
    const gap = (span - sizes) / (S.length - 1);
    let at = S[0].box[b] + gap;
    for (let i = 1; i < S.length - 1; i++) {
      const d = at - S[i].box[a];
      add(S[i].id, h ? d : 0, h ? 0 : d);
      at += S[i].box[b] - S[i].box[a] + gap;
    }
  }
  return out;
}

/** Align Along a Line (see the header): their middles onto the line through p and q, each moved square to it. */
export function alongMoves(items, p, q) {
  const d = [q[0] - p[0], q[1] - p[1]], l = Math.hypot(d[0], d[1]);
  if (!(l > 1e-9)) return [];
  const u = [d[0] / l, d[1] / l], n = [-u[1], u[0]];
  const out = [];
  for (const x of items || []) {
    if (!x || !ok(x.box)) continue;
    const m = [(x.box[0] + x.box[2]) / 2, (x.box[1] + x.box[3]) / 2];
    const off = (m[0] - p[0]) * n[0] + (m[1] - p[1]) * n[1];
    if (Math.abs(off) > 1e-9) out.push({ id: x.id, dx: -off * n[0], dy: -off * n[1] });
  }
  return out;
}
