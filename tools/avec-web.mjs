// The new AlmostVector's web build (see tools/rs-web.mjs, the helper both new apps share): AVEC_WEB_DIR, else ../almostvector-rs/dist/web.
import { moveInlineModule, findWebBuild as find, copyWebBuild } from './rs-web.mjs';

export { moveInlineModule, copyWebBuild };
export const findWebBuild = (root, env = process.env) => find(root, env, { envVar: 'AVEC_WEB_DIR', sibling: 'almostvector-rs' });
