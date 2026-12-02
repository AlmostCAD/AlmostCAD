// Scripts and add-ins (0.113.0 c115a): what a script or add-in folder holds and the words for it. Pure: no DOM, no app.
//
// A script or an add-in is a folder in <user data>\Scripts and AddIns\<name>\ with a manifest.json and its .js file:
//   { "name": "Bolt Circle", "type": "addin" | "script", "version": "1.0.0", "description": "...", "author": "...",
//     "main": "Bolt Circle.js", "commands": [{ "id": "boltCircle", "label": "Bolt Circle" }],
//     "permissions": ["network"], "needs": ["sketch-text"], "timeLimitSeconds": 60 }
// Everything but "name" may be left out: type defaults to "script", main to "<name>.js".

/** The folder the scripts and add-ins live in, under the program's user data folder. */
export const SCRIPTS_FOLDER = 'Scripts and AddIns';
export const MANIFEST = 'manifest.json';
export const KINDS = Object.freeze(['script', 'addin']);
/** What a manifest may ask for: the network (the person allows it once per add-in). */
export const PERMISSIONS = Object.freeze(['network']);
/** Parts of AlmostCAD an add-in can say it needs; one this copy does not have grays the add-in with why. */
export const NEEDS = Object.freeze({
  'sketch-text': { has: (app) => !!app?.cmds?.has?.('sk.text'), why: 'Needs sketch Text (SKETCH > CREATE > Text), which this copy of AlmostCAD does not have' },
});
/** A call's time limit (seconds): the default, and the most a manifest may ask for. */
export const TIME_LIMIT = 60, TIME_LIMIT_MIN = 5, TIME_LIMIT_MAX = 600;
/** The longest name, and the characters a name may have (it is a folder name on Windows). */
export const NAME_MAX = 64;
const NAME_OK = /^[A-Za-z0-9][A-Za-z0-9 _.()+-]*$/;
const WINDOWS_DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9]|lpt[0-9])$/i;

export class ManifestError extends Error {}
const fail = (m) => { throw new ManifestError(m); };

/** Why a name cannot be a script's or add-in's folder name, or null when it can. */
export function nameProblem(name) {
  const s = String(name ?? '').trim();
  if (!s) return 'Give it a name';
  if (s.length > NAME_MAX) return `Keep the name to ${NAME_MAX} characters`;
  if (!NAME_OK.test(s)) return 'Use letters, digits, spaces and - _ . ( ) + in the name (start with a letter or digit)';
  if (/\.$/.test(s) || /\.\./.test(s)) return 'A name cannot end with a dot or have two dots together';
  if (WINDOWS_DEVICE.test(s.split('.')[0].trim())) return `"${s}" is a name Windows keeps for itself`;
  return null;
}

/** A file inside a script's folder: a plain relative name with no folder climbing (".." or an absolute path). */
export function fileProblem(file) {
  const s = String(file ?? '');
  if (!s || s.length > 200) return 'no file named';
  if (/^[\\/]|^[A-Za-z]:|(^|[\\/])\.\.([\\/]|$)/.test(s) || s.includes('\0')) return `"${s}" is outside the script's folder`;
  return null;
}

/** An id for an add-in's command: letters, digits, _ - . */
export const commandIdOk = (id) => typeof id === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(id);

/**
 * A manifest.json's text (or object) as AlmostCAD reads it, for the folder `folder`: the manifest with every field
 * filled, or a ManifestError saying what to fix.
 */
export function readManifest(src, folder) {
  let m = src;
  if (typeof src === 'string') {
    try { m = JSON.parse(src.replace(/^﻿/, '')); } catch (e) { fail(`manifest.json is not valid JSON: ${e.message}`); }
  }
  if (!m || typeof m !== 'object' || Array.isArray(m)) fail('manifest.json must hold one object: { "name": ... }');
  const name = String(m.name ?? folder ?? '').trim();
  const np = nameProblem(name);
  if (np) fail(`manifest.json "name": ${np}`);
  if (folder && name !== folder) fail(`manifest.json "name" is "${name}" but its folder is "${folder}": make them the same`);
  const type = m.type === undefined ? 'script' : String(m.type).toLowerCase().replace(/[\s-]/g, '');
  if (!KINDS.includes(type)) fail(`manifest.json "type": "script" or "addin" (not "${m.type}")`);
  const main = m.main === undefined ? `${name}.js` : String(m.main);
  if (fileProblem(main) || !/\.js$/i.test(main)) fail(`manifest.json "main": a .js file in the folder (not "${main}")`);
  const str = (k, max = 400) => (m[k] === undefined || m[k] === null ? '' : String(m[k]).slice(0, max));
  const permissions = [].concat(m.permissions ?? []).map(String);
  for (const p of permissions) if (!PERMISSIONS.includes(p)) fail(`manifest.json "permissions": only ${PERMISSIONS.map((x) => `"${x}"`).join(', ')} (not "${p}")`);
  const needs = [].concat(m.needs ?? []).map(String);
  for (const n of needs) if (!Object.hasOwn(NEEDS, n)) fail(`manifest.json "needs": one of ${Object.keys(NEEDS).map((x) => `"${x}"`).join(', ')} (not "${n}")`);
  const commands = [].concat(m.commands ?? []).map((c, i) => {
    if (!c || typeof c !== 'object' || !commandIdOk(c.id)) fail(`manifest.json "commands"[${i}]: { "id": "letters and digits", "label": "..." }`);
    return { id: c.id, label: String(c.label ?? c.id).slice(0, 60) };
  });
  let limit = TIME_LIMIT;
  if (m.timeLimitSeconds !== undefined) {
    limit = Number(m.timeLimitSeconds);
    if (!Number.isFinite(limit) || limit < TIME_LIMIT_MIN || limit > TIME_LIMIT_MAX) fail(`manifest.json "timeLimitSeconds": ${TIME_LIMIT_MIN} to ${TIME_LIMIT_MAX}`);
  }
  return {
    name, type, main, version: str('version', 40) || '1.0.0', description: str('description'), author: str('author', 120),
    commands, permissions: [...new Set(permissions)], needs: [...new Set(needs)], timeLimitSeconds: limit,
  };
}

/** Why an add-in cannot run in this copy of AlmostCAD (a part it needs is missing), or null. */
export function missingNeed(manifest, app) {
  for (const n of manifest?.needs || []) if (!NEEDS[n]?.has(app)) return NEEDS[n]?.why || `Needs ${n}`;
  return null;
}

/** The kind in words: "script" / "add-in". */
export const kindWord = (type) => (type === 'addin' ? 'add-in' : 'script');

/** The files a new script or add-in starts with: { manifest.json, <name>.js }, the .js a template with comments. */
export function newScriptFiles(name, type = 'script') {
  const np = nameProblem(name);
  if (np) fail(np);
  const n = String(name).trim();
  const main = `${n}.js`;
  const manifest = { name: n, type, version: '1.0.0', description: '', author: '', main, ...(type === 'addin' ? { commands: [{ id: 'myCommand', label: n }] } : {}) };
  const code = type === 'addin' ? ADDIN_TEMPLATE(n) : SCRIPT_TEMPLATE(n);
  return { [MANIFEST]: `${JSON.stringify(manifest, null, 2)}\n`, [main]: code };
}

const SCRIPT_TEMPLATE = (name) => `/// <reference path="almost.d.ts" />
// ${name}: an AlmostCAD script.
// A script runs once, from UTILITIES > ADD-INS > Scripts and Add-Ins (Shift+S) > Scripts > Run.
// It can reach only the \`almost\` object (almost.d.ts in this folder lists everything on it) and the files the
// person picks through almost.files.open / almost.files.save. Lengths are inches, angles degrees, Z is up.
// Every change it makes to the design is one undo step (Ctrl+Z takes the whole run back).
// console.log() writes to the TEXT COMMANDS panel; an error there names this file and the line.

async function run() {
  const state = await almost.state();
  console.log(\`\${state.document.name}: \${state.bodies.length} bodies, \${state.timeline.length} timeline steps\`);

  // A 4 x 2 x 1/2 plate on the floor plane, as a sketch and an extrude:
  // const sk = await almost.sketch.create({ plane: 'XY', geometry: [{ type: 'rectangle', id: 'plate', corner: 'origin', size: [4, 2] }] });
  // await almost.features.add('extrude', { profiles: { sketch: sk.sketch }, d1: '1/2 in', op: 'new' });
}
`;

const ADDIN_TEMPLATE = (name) => `/// <reference path="almost.d.ts" />
// ${name}: an AlmostCAD add-in.
// An add-in starts with Run (UTILITIES > ADD-INS > Scripts and Add-Ins (Shift+S) > Add-Ins), or with AlmostCAD when
// Run on Startup is ticked. run() puts its commands on the ribbon; stop() is called when it is stopped.
// It can reach only the \`almost\` object (almost.d.ts in this folder lists everything on it). Lengths are inches,
// angles degrees, Z is up. Each command's changes to the design are one undo step.

async function run() {
  await almost.ui.addCommand({  // wait for it: a refused command (a tab that is not there) says why and where
    id: 'myCommand',              // the same id as in manifest.json "commands"
    label: '${name.replace(/'/g, "\\'")}',
    tooltip: 'What the command does, in one sentence.',
    // icon: '<svg viewBox="0 0 32 32">...</svg>',   // a 32 x 32 drawing; left out: a plain square
    tab: 'utilities', group: 'ADD-INS',            // where it goes on the ribbon
    run: async () => {
      const v = await almost.ui.dialog({
        title: '${name.replace(/'/g, "\\'")}',
        fields: [
          { id: 'face', label: 'Face', type: 'selection', select: ['face'], prompt: 'Select a flat face' },
          { id: 'size', label: 'Size', type: 'length', value: '1 in' },
        ],
        // validate: (values) => (values.size > 0 ? null : 'Give a size greater than zero'),
      });
      if (!v) return;                 // Cancel
      almost.ui.toast(\`Size \${v.size} in on face \${v.face[0].face} of \${v.face[0].body}\`);
    },
  });
}

function stop() {
  // its commands come off the ribbon by themselves
}
`;
