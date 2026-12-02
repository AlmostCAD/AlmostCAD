// The new AlmostPDF's web build (see tools/rs-web.mjs, the helper both new apps share): APDF_WEB_DIR, else ../almostpdf-rs/dist/web.
import { moveInlineModule, findWebBuild as find, copyWebBuild } from './rs-web.mjs';

export { moveInlineModule, copyWebBuild };
export const findWebBuild = (root, env = process.env) => find(root, env, { envVar: 'APDF_WEB_DIR', sibling: 'almostpdf-rs' });
