// Round 136: what is picked is never left under a panel. TAKEOFF's PROPERTIES (and its TAKEOFF panel) float over the
// drawing as BUILDING's PROPERTIES does (shop/panel.js: shopPanel, low on the left beside the browser, and movable); a piece
// picked from the browser, a problem or a list can sit right under one. The view slides the least that brings the piece's
// middle clear of every panel - the panels stay where the person put them.

/**
 * How far to slide the view (screen pixels; positive x moves the drawing right, positive y down) so the middle of a piece
 * is clear of every panel and still on the canvas. piece / panels: { x0, y0, x1, y1 } in the canvas's pixels; size:
 * { w, h } of the canvas. [0, 0] when the piece's middle is not under a panel, or when no slide would clear it.
 */
export function clearShift(piece, panels, size, { margin = 14 } = {}) {
  const cx = (piece.x0 + piece.x1) / 2, cy = (piece.y0 + piece.y1) / 2;
  const under = (x, y, k = 0) => panels.some((p) => x >= p.x0 - k && x <= p.x1 + k && y >= p.y0 - k && y <= p.y1 + k);
  if (!under(cx, cy)) return [0, 0];
  const cands = [];
  for (const p of panels) {
    if (!under(cx, cy) || !(cx >= p.x0 && cx <= p.x1 && cy >= p.y0 && cy <= p.y1)) continue;
    const g = margin + 1;
    cands.push([p.x1 + g - cx, 0], [p.x0 - g - cx, 0], [0, p.y1 + g - cy], [0, p.y0 - g - cy]);
  }
  let best = null;
  for (const [dx, dy] of cands) {
    const x = cx + dx, y = cy + dy;
    if (x < margin || y < margin || x > size.w - margin || y > size.h - margin || under(x, y, margin)) continue;
    const d = Math.hypot(dx, dy);
    if (!best || d < best.d) best = { d, dx, dy };
  }
  return best ? [best.dx, best.dy] : [0, 0];
}
