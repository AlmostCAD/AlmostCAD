// (c119w) Preferences, Units and Change Parameters, opened from their own part: ui/prefs.js brings the standards and
// rules of every toolset (Takeoff Standards, Fab Check, drawings), which AlmostCAD's window does not need to show.
// The toolsets load it as AlmostCAD starts, so by the time anything can open it, it is in.
const load = () => import('./prefs.js');

/** Preferences (Ctrl+,), at a page. */
export const openPreferences = (...a) => load().then((m) => m.openPreferences(...a));
/** The design's units. */
export const openUnits = (...a) => load().then((m) => m.openUnits(...a));
/** Change Parameters. */
export const openParameters = (...a) => load().then((m) => m.openParameters(...a));
