// An offset's own length along the duct (pure): how far a duct needs to step `dz` up or down at the offset slope.
// A rectangular offset is one sheared fitting: its run is the rise over the slope's tangent. A round or flat oval one
// is two gored elbows back to back (JDuctCAM's gored offset / oval offset): each elbow has a centreline radius
// (the standards' round elbow radius x the duct's size across the bend), so it needs more run than the slope alone,
// with a straight between the two elbows when the rise is more than the elbows make.
//
//   goredOffset(dz, deg, size, ratio) -> { off, run, angle (deg), R, straight }
//     off = 2 R (1 - cos a) + straight sin a;  run = 2 R sin a + straight cos a   (JDuctCAM's offset_geometry)
const DEG = Math.PI / 180;

/** The size across the bend of a vertical offset: a round duct's diameter, a flat oval's depth. */
export const acrossBend = (size) => (size.shape === 'round' ? size.w : size.d);

export function goredOffset(dz, deg, size, ratio = 1.5) {
  const off = Math.abs(dz);
  const a = Math.max(5, Math.min(90, deg || 45)) * DEG;
  const dia = acrossBend(size);
  const R0 = Math.max(ratio * dia, dia / 2 + 1);
  if (off < 1e-6) return { off: 0, run: 0, angle: deg, R: R0, straight: 0 };
  const k = 1 - Math.cos(a);
  if (off >= 2 * R0 * k) {
    const straight = (off - 2 * R0 * k) / Math.sin(a);
    return { off, run: 2 * R0 * Math.sin(a) + straight * Math.cos(a), angle: a / DEG, R: R0, straight };
  }
  // too small a rise for the full radius: tighter elbows, down to half the duct, then a shallower turn
  let R = off / (2 * k);
  if (R >= dia / 2) return { off, run: 2 * R * Math.sin(a), angle: a / DEG, R, straight: 0 };
  R = dia / 2;
  const th = Math.acos(Math.max(-1, 1 - off / (2 * R)));
  return { off, run: 2 * R * Math.sin(th), angle: th / DEG, R, straight: 0 };
}

/** Run of an offset of `size` (rect: the slope alone; round / oval: two gored elbows), never under 6". */
export function offsetRun(dz, deg, size, ratio = 1.5) {
  const a = Math.max(5, Math.min(90, deg || 45)) * DEG;
  if (!size || size.shape === 'rect') return Math.max(6, Math.abs(dz) / Math.tan(a));
  return Math.max(6, goredOffset(dz, deg, size, ratio).run);
}
