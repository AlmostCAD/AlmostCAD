// The web version (0.31): tools/build-web.mjs puts `window.__ALMOST_WEB__ = true` first in every page of the web build.
// The programs ask here to hide what the web version does not have: AlmostCAM (the desktop suite only),
// updates (the site is the newest), the AI control (its bridge is a program on the PC). The desktop app and every test
// that runs the pages in a plain browser have no flag: nothing changes for them.
/** True in the web version (its own page, or a program inside the web hub). */
export function isWeb() {
  try {
    if (globalThis.__ALMOST_WEB__) return true;
    return !!globalThis.parent && globalThis.parent !== globalThis && !!globalThis.parent.__ALMOST_WEB__;
  } catch {
    return false; // a parent page of another site
  }
}
/** The web version's number (the desktop version it was built from). */
export const webVersion = () => String(globalThis.__ALMOST_WEB_VERSION__ || '');

/**
 * AlmostCAD's commands the web version does not have: AlmostCAM's (the desktop suite only) - its fittings dialog, the
 * flat patterns it cuts, the duct job's Generate, Start, Send - and the drawing view of its blanks.
 */
export const WEB_HIDDEN_COMMANDS = new Set(['duct.jductcam', 'duct.flats', 'duct.send', 'duct.startJd', 'takeoff.jductcam', 'dv.blank']);
