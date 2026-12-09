// Equipment sizes for the takeoff (pure): the schedule's dimensions first (a VAV box's casing, a unit's L x W x H), the
// drawing measured at its view's scale where the schedule gives none.

/** Tag (upper case) -> { l, w, h } from the schedules' rows that carry dimensions. */
export function scheduleSizes(ts) {
  const m = new Map();
  for (const k of ['vav', 'rtu', 'fans', 'heaters', 'other']) for (const r of ts?.[k] || []) if (r.size_in && r.tag && !m.has(String(r.tag).toUpperCase())) m.set(String(r.tag).toUpperCase(), r.size_in);
  return m;
}

/**
 * A VAV box's casing for the design: { casing_in: { l, w, h? } } - its schedule row's dimensions when it has them, else
 * its casing as drawn (v.casingFit: the casing with its hatched reheat coil, at the view's scale) when that is a believable box
 * no narrower than its inlet; else nothing (TAKEOFF's catalog casing by inlet). `src` says which.
 */
export function vavCasingField(v, row) {
  const s = row?.size_in;
  if (s && s.l >= 10 && s.l <= 96 && s.w >= 6 && s.w <= 60) return { casing_in: { l: s.l, w: s.w, ...(s.h >= 6 && s.h <= 60 ? { h: s.h } : {}) }, casing_src: 'schedule' };
  const d = row?.hot_inlet_dia_in ? null : v?.casingFit;
  if (d && d.l >= 12 && d.l <= 96 && d.w >= Math.max(6, row?.inlet_dia_in || 0) && d.w <= 60) return { casing_in: { l: d.l, w: d.w }, casing_src: 'drawing' };
  return {};
}

/** The units with their schedule's size where it has one: the larger plan dimension along the drawn box's long side. */
export function withScheduleSize(units, ts) {
  const m = scheduleSizes(ts);
  return units.map((u) => {
    const s = m.get(String(u.tag).toUpperCase());
    if (!s) return u;
    const hi = Math.max(s.l, s.w), lo = Math.min(s.l, s.w);
    const longer = u.size.l >= u.size.w;
    return { ...u, size: { l: longer ? hi : lo, w: longer ? lo : hi, h: s.h ?? u.size.h }, size_src: 'schedule' };
  });
}
