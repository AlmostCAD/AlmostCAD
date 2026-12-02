// The new AlmostTakeoff's web build (see tools/rs-web.mjs, the helper the new apps share): TKRS_WEB_DIR, else
// ../almosttakeoff-rs/apps/almosttakeoff-web/dist (what its trunk build writes).
import { moveInlineModule, findWebBuild as find, copyWebBuild } from './rs-web.mjs';

export { moveInlineModule, copyWebBuild };
export const findWebBuild = (root, env = process.env) => find(root, env, { envVar: 'TKRS_WEB_DIR', sibling: 'almosttakeoff-rs', sub: 'apps/almosttakeoff-web/dist' });
