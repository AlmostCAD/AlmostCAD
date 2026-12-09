// Vertical offsets drawn on round duct (pure): the ")(" the reader found sends where the duct steps up or down. The
// drawing gives no rise, so it is built at a placeholder - one duct diameter, enough to clear a duct of the same size -
// and reported, so the estimator sees it and sets the real one.
//   applyVertOffsets(job, report): after the heights are solved, splits each run at its offset and steps the pieces
//   past it by the rise. job.runs[].vert = [{ at (inches), dir, rise (inches) | null }]. report.vert counts them;
//   report.vertPlaceholders lists the runs whose rise is not given.
import { acrossBend } from './offsets.js';

export function applyVertOffsets(job, report = {}) {
  for (const r of job.runs || []) {
    if (!r.vert?.length || r.fixedZ) continue;
    for (const v of r.vert) {
      // the piece it lies on, and the point on it
      let best = -1, bd = Infinity, bp = null;
      for (let k = 0; k + 1 < r.pts.length; k++) {
        const a = r.pts[k], b = r.pts[k + 1];
        const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((v.at[0] - a[0]) * dx + (v.at[1] - a[1]) * dy) / L2));
        const p = [a[0] + t * dx, a[1] + t * dy];
        const d = Math.hypot(p[0] - v.at[0], p[1] - v.at[1]);
        if (d < bd) { bd = d; best = k; bp = p; }
      }
      if (best < 0 || bd > 18) continue;
      if (r.segs.some((g) => g.z == null)) continue;
      // a vertex already there (a re-solve keeps the split), else a new one
      let m = [best, best + 1].find((i) => Math.hypot(r.pts[i][0] - bp[0], r.pts[i][1] - bp[1]) < 1);
      if (m == null) {
        r.pts.splice(best + 1, 0, bp);
        r.segs.splice(best + 1, 0, { ...r.segs[best], size: { ...r.segs[best].size } });
        if (r.fit) { const fit = {}; for (const [k, f] of Object.entries(r.fit)) fit[+k > best ? +k + 1 : k] = f; r.fit = fit; }
        m = best + 1;
      }
      if (m <= 0 || m >= r.pts.length - 1) continue;
      const size = r.segs[m].size;
      const rise = v.rise ?? Math.round(acrossBend(size));
      const sign = v.dir === 'up' ? 1 : -1;
      for (let i = m; i < r.segs.length; i++) r.segs[i].z = Math.round((r.segs[i].z + sign * rise) * 16) / 16;
      report.vert = (report.vert || 0) + 1;
      if (v.rise == null) (report.vertPlaceholders ||= []).push({ run: r.id, rise_in: rise, dir: v.dir || 'down (not said)' });
    }
  }
  return report;
}
