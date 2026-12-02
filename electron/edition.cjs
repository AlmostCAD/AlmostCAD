/**
 * Which AlmostCAD this copy is (the work pilot):
 *
 *   home  the user's own PC: everything.
 *   work  the copies on the pilot PCs at work: cloud AI switched off for good. The AI control endpoint never starts
 *         (nothing listens on the PC but AlmostCAM's 127.0.0.1 server), its bridge script is never copied out, Claude
 *         Desktop's settings are never read or written, and Preferences > AI Control says why. The on-site AI helper
 *         (LM Studio on the shop's network, electron/ai.cjs isLanHost) is not cloud AI and stays.
 *
 * The installer bakes it in: `node tools/build-installer.mjs --edition work` writes "almostcad": { "edition": "work" }
 * into the packaged package.json. JDCAD_EDITION=work makes any copy behave as the work one (a dev run, the tests); nothing
 * makes a work copy behave as the home one. Pure Node (node:test).
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const EDITIONS = ['home', 'work'];
const WORK_WORDS = 'Switched off in the work version of AlmostCAD';

/** 'home' | 'work' from the packaged package.json and the environment (the baked-in work edition always wins). */
function editionOf(pkg, env = process.env) {
  if (pkg && typeof pkg === 'object' && pkg.almostcad && pkg.almostcad.edition === 'work') return 'work';
  if (String((env && env.JDCAD_EDITION) || '').trim().toLowerCase() === 'work') return 'work';
  return 'home';
}

/** The package.json the app runs from (app.asar's in an installed copy), or null. */
function readPackage(appPath) {
  try {
    return JSON.parse(fs.readFileSync(path.join(appPath, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** What an edition allows. */
function features(edition) {
  return { edition: EDITIONS.includes(edition) ? edition : 'home', cloudAi: edition !== 'work' };
}

module.exports = { EDITIONS, WORK_WORDS, editionOf, readPackage, features };
