/**
 * Third-party license notices for what AlmostCAD ships (the program, its workers, the main process's bundles, the web build).
 *
 * AlmostCAD ships other people's code: the npm packages esbuild bundles into dist/*.js, a few WebAssembly libraries, data and
 * fonts. MIT, ISC, BSD, Apache-2.0 and the other licenses on the list all ask the same of a copy: the copyright line and the
 * license text travel with it. esbuild drops legal comments from the bundle, so this module does that duty from esbuild's
 * metafile of EVERY bundle build.mjs makes (the renderer and its chunks, the workers, the hub, the MCP bridge, electron-updater,
 * the LM Studio SDK, AlmostPDF and AlmostVector from their repos), plus the components that are not npm bundles.
 *
 *   bundledPackages(metafiles, { base })      the packages under node_modules that put code into a bundle (a package every file of
 *                                             which was tree-shaken away is not in the bundle and is not listed)
 *   collectNotices({ metafiles, base })       -> { entries, problems }   each entry: name, version, license, files [{ name, text }]
 *   componentSections({ root, almostcamRsDir })  -> { sections, problems }   what is not an npm bundle: OCCT, planegcs, pdf.js's data
 *                                             and fonts, the AISC shapes data, the notices of borrowed code, the AlmostCAM page's
 *                                             React and Barlow when that folder is present
 *   buildNotices({ metafiles, base, root, almostcamRsDir })  -> { text, entries, sections }   the notices file's text; throws a
 *                                             NoticesError (every problem listed at once) when a bundled package has no license text,
 *                                             declares a license that is not on the list, or has text that does not read as the
 *                                             license it declares
 *   writeNotices({ metafiles, root, dist, almostcamRsDir })   writes dist/THIRD-PARTY-NOTICES.txt (and copies LICENSE and NOTICE
 *                                             beside it); returns { file, entries, sections }
 *   addAlmostcamRsNotices(file, dir)          appends React's and Barlow's notices to an existing notices file when `dir` (the new
 *                                             AlmostCAM engine's folder the installer carries) holds its page (ui/); idempotent
 *   coveredBy(text, metafiles, { base })      -> the bundled packages a notices text does not name (the web build checks its own bundle)
 *
 * The licenses that may ship: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, 0BSD, ISC, Zlib, BSL-1.0, Unlicense, CC0-1.0,
 * BlueOak-1.0.0, Python-2.0, and LGPL-2.1-only / LGPL-2.0-or-later for the two libraries named in KNOWN_LGPL (nothing else may use
 * them). The build fails on anything else. Plain Node (fs, path): esbuild is not imported here, so the unit tests can feed it a
 * metafile of their own making.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const NOTICES_FILE = 'THIRD-PARTY-NOTICES.txt';

/** Plain code-unit order, so the file reads the same on every machine (no locale tables). */
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** The license families that may ship, each with the SPDX ids that stand for it. */
export const LICENSE_FAMILIES = Object.freeze({
  MIT: ['MIT'],
  'Apache-2.0': ['Apache-2.0'],
  BSD: ['BSD-2-Clause', 'BSD-3-Clause', '0BSD'],
  ISC: ['ISC'],
  Zlib: ['Zlib'],
  Boost: ['BSL-1.0'],
  Unlicense: ['Unlicense'],
  CC0: ['CC0-1.0'],
  BlueOak: ['BlueOak-1.0.0'],
  Python: ['Python-2.0'],
});
const ALLOWED_IDS = new Set(Object.values(LICENSE_FAMILIES).flat().map((id) => id.toLowerCase()));
/** Is this one SPDX id on the list? (SPDX ids are not case sensitive.) */
export const isAllowedId = (id) => ALLOWED_IDS.has(String(id).toLowerCase());

/**
 * The two libraries under the GNU Lesser General Public License, by name, with the license each declares. LGPL is allowed for
 * these and for nothing else: both are WebAssembly files loaded at run time (dist/occt.wasm, dist/planegcs.wasm), so the person
 * can replace them, and the notices carry the LGPL text and where the source is.
 */
export const KNOWN_LGPL = Object.freeze({
  'replicad-opencascadejs': 'LGPL-2.1-only',
  '@salusoft89/planegcs': 'LGPL-2.0-or-later',
});

/**
 * Packages whose npm download carries no license file. The text kept in tools/license-texts/ is the LICENSE of the package's own
 * repository, used only while the package itself ships none, and only for the license the package declares.
 */
export const SUPPLIED = Object.freeze({
  // "files" in its package.json lists only src and README.md; package.json says "license": "MIT". Used by fast-xml-parser.
  '@nodable/entities': Object.freeze({ license: 'MIT', file: 'nodable-entities.LICENSE', source: "the LICENSE of its repository, https://github.com/nodable/val-parsers/blob/main/LICENSE" }),
  // package.json says "license": "MIT" and names its author; neither the download nor its repository carries a license file, so the
  // standard MIT text is kept with the copyright line from that author field. Used by electron-updater (the update check).
  'lazy-val': Object.freeze({ license: 'MIT', file: 'lazy-val.LICENSE', source: "the standard MIT text with the copyright line of the author named in the package's package.json (Vladimir Krivosheev, \"license\": \"MIT\"); the package and its repository carry no license file" }),
});

/**
 * Packages whose package.json names one license and whose LICENSE file is another: both are on the list, so the text that travels is
 * the file's (it is what the authors put with the code), and the notice says what each one says. Each entry is a reviewed fact, not
 * a way round the check: the text still has to read as the license named here, and that license has to be on the list.
 */
export const FILE_LICENSE = Object.freeze({
  '@lmstudio/lms-isomorphic': 'MIT',  // package.json: Apache-2.0; LICENSE: the MIT License, Copyright (c) 2025 Element Labs Inc
  '@lmstudio/sdk': 'Apache-2.0',      // package.json: MIT; LICENSE: the Apache License, Version 2.0
});

/** What a license text says when it is the license it claims to be (whitespace folded, lower case): one telling sentence per id. */
const READS_AS = Object.freeze({
  mit: /permission is hereby granted, free of charge, to any person obtaining a copy/,
  'apache-2.0': /apache license,? version 2\.0/,
  'bsd-2-clause': /redistribution and use in source and binary forms, with or without modification, are permitted/,
  'bsd-3-clause': /redistribution and use in source and binary forms, with or without modification, are permitted[\s\S]*(?:neither the name|the names? of (?:its|any|the)[^.]{0,40}contributors may not be used)/,
  '0bsd': /permission to use, copy, modify, and(?:\/or)? distribute this software for any purpose with or without fee is hereby granted\./,
  isc: /permission to use, copy, modify, and(?:\/or)? distribute this software for any purpose with or without fee is hereby granted, provided that/,
  zlib: /this software is provided ['’]as-is['’], without any express or implied warranty/,
  'bsl-1.0': /boost software license/,
  unlicense: /this is free and unencumbered software released into the public domain/,
  'cc0-1.0': /cc0 1\.0 universal|creative commons legal code[\s\S]*cc0/,
  'blueoak-1.0.0': /blue oak model license/,
  'python-2.0': /python software foundation license|psf license agreement/,
  'lgpl-2.1-only': /gnu lesser general public license[\s\S]*version 2\.1/,
  'lgpl-2.0-or-later': /gnu (?:lesser|library) general public license/,
});

/** A license text shorter than this is a pointer ("see the website"), not the text. */
const MIN_TEXT = 100;

export class NoticesError extends Error {
  constructor(problems) {
    super(`${problems.length === 1 ? 'A license problem' : `${problems.length} license problems`}:\n  ${problems.join('\n  ')}`);
    this.name = 'NoticesError';
    this.problems = problems;
  }
}

// ───────────────────────────── which packages are in the bundles ─────────────────────────────

/** 'node_modules/@scope/pkg/dist/a.js' -> { name: '@scope/pkg', dir: 'node_modules/@scope/pkg' }; null for a file outside node_modules. The innermost node_modules counts. */
export function packageOf(file) {
  const f = String(file).replace(/\\/g, '/');
  const at = f.lastIndexOf('node_modules/');
  if (at < 0) return null;
  const parts = f.slice(at + 'node_modules/'.length).split('/');
  const name = parts[0].startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
  if (!name || name.endsWith('/') || name.startsWith('.') || parts.length < (name.includes('/') ? 3 : 2)) return null; // a folder, not a file in a package
  return { name, dir: f.slice(0, at + 'node_modules/'.length) + name };
}

/**
 * The packages in node_modules that put code into the output of the builds `metafiles` (one esbuild metafile, or a list of them).
 * Files are read as esbuild names them, relative to `base` (the build's absWorkingDir). Resolves [{ name, dir }] with an absolute
 * dir, one per folder: two versions of the same package, if a bundle ever holds both, are two entries.
 */
export function bundledPackages(metafiles, { base = process.cwd() } = {}) {
  const found = new Map();
  for (const metafile of [].concat(metafiles).filter(Boolean)) {
    for (const output of Object.values(metafile?.outputs || {})) {
      for (const [file, info] of Object.entries(output.inputs || {})) {
        if (!(info && info.bytesInOutput > 0)) continue;
        const pkg = packageOf(file);
        if (pkg) found.set(path.resolve(base, pkg.dir), pkg.name);
      }
    }
  }
  return [...found].map(([dir, name]) => ({ dir, name })).sort((a, b) => byText(a.dir, b.dir));
}

// ───────────────────────────── what each one says about its license ─────────────────────────────

/** The license a package.json declares, as one SPDX expression: "license": "MIT", { "type": "MIT" } or the old "licenses": [...]. '' when it says nothing. */
export function declaredLicense(pkg) {
  const one = (l) => (typeof l === 'string' ? l.trim() : l && typeof l.type === 'string' ? l.type.trim() : '');
  const single = one(pkg?.license);
  if (single) return single;
  const list = Array.isArray(pkg?.licenses) ? pkg.licenses.map(one).filter(Boolean) : [];
  return list.length > 1 ? `(${list.join(' OR ')})` : list[0] || '';
}

/**
 * Does an SPDX license expression, such as "MIT", "(MIT OR Apache-2.0)" or "BSD-3-Clause AND MIT", stay on the list? OR: one
 * alternative on the list is enough (the one to use is ours to choose); AND: every part has to be. A part with an exception
 * (WITH) is never accepted, and an expression that does not parse is not accepted.
 */
export function licenseAllowed(expression) {
  const t = String(expression ?? '').match(/\(|\)|[^\s()]+/g) || [];
  let i = 0;
  let bad = false;
  const word = (re) => i < t.length && re.test(t[i]);
  function atom() {
    const tok = t[i++];
    if (tok === '(') {
      const v = or();
      if (t[i++] !== ')') bad = true;
      return v;
    }
    if (!tok || tok === ')' || /^(and|or|with)$/i.test(tok)) {
      bad = true;
      return false;
    }
    if (word(/^with$/i)) {
      i += 2;
      return false;
    }
    return isAllowedId(tok.replace(/\+$/, ''));
  }
  function and() {
    let v = atom();
    while (word(/^and$/i)) {
      i++;
      const r = atom();
      v = v && r;
    }
    return v;
  }
  function or() {
    let v = and();
    while (word(/^or$/i)) {
      i++;
      const r = and();
      v = v || r;
    }
    return v;
  }
  const value = or();
  return !bad && i === t.length && value;
}

/** May this package ship under this declared license? The two LGPL libraries by name and exact license; everything else by the list. */
export function packageLicenseAllowed(name, license) {
  if (Object.hasOwn(KNOWN_LGPL, name)) return String(license).toLowerCase() === KNOWN_LGPL[name].toLowerCase();
  return licenseAllowed(license);
}

/** The SPDX ids an expression names (operators and brackets left out). */
const idsOf = (expression) => (String(expression).match(/[^\s()]+/g) || []).filter((w) => !/^(and|or|with)$/i.test(w)).map((w) => w.replace(/\+$/, ''));

/** Does `text` read as one of the licenses named in `expression` (that are on the list, or the package's known LGPL)? */
export function readsAs(text, expression) {
  const folded = String(text).replace(/\s+/g, ' ').toLowerCase();
  return idsOf(expression).filter((id) => isAllowedId(id) || /^lgpl-/i.test(id)).some((id) => READS_AS[id.toLowerCase()]?.test(folded));
}

const NOTICE_NAME = /^(?:licen[sc]e|copying|unlicen[sc]e|notice)(?:[-_.][\w.-]*)?$/i; // LICENSE, LICENCE.md, LICENSE-MIT, COPYING, NOTICE.txt ...
const CODE_FILE = /\.(?:[cm]?[jt]sx?|json|map|html?|css|wasm|node)$/i; // license.js is code, not a license
const TEXT_EXT = /\.(?:md|markdown|txt|rst)$/i;

/** The license and notice files in a package folder (not its sub-folders), sorted by name: [{ name, text }]. */
function noticeFilesOf(dir) {
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    if (CODE_FILE.test(name) || !NOTICE_NAME.test(name.replace(TEXT_EXT, ''))) continue;
    const full = path.join(dir, name);
    let isFile = false;
    try {
      isFile = fs.statSync(full).isFile(); // follows a link
    } catch {
      /* a broken link is no file */
    }
    if (isFile) out.push({ name, text: cleanText(fs.readFileSync(full, 'utf8')) });
  }
  return out.sort((a, b) => byText(a.name.toLowerCase(), b.name.toLowerCase()));
}

/** A text as the notices file keeps it: no byte order mark, LF line ends, no blank lines around it. The words are not touched. */
const cleanText = (s) => String(s).replace(/^﻿/, '').replace(/\r\n?/g, '\n').replace(/^\n+/, '').trimEnd();

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch {
    return null;
  }
}

// ───────────────────────────── the npm packages ─────────────────────────────

/**
 * Looks at every bundled package. Resolves { entries, problems }; an entry is
 *   { name, version, license, dir (absolute), files: [{ name, text }], supplied: { source } | null }
 * sorted by name, and `problems` is a list of sentences (empty when everything is in order).
 */
export function collectNotices({ metafiles, base = process.cwd(), supplied = SUPPLIED, suppliedDir = path.join(HERE, 'license-texts') }) {
  const entries = [];
  const problems = [];
  for (const { dir } of bundledPackages(metafiles, { base })) {
    const where = path.relative(base, dir).split(path.sep).join('/') || dir;
    const pkg = readJson(path.join(dir, 'package.json'));
    if (!pkg || typeof pkg.name !== 'string') {
      problems.push(`${where}: no readable package.json, so its name, version and license are unknown`);
      continue;
    }
    const label = `${pkg.name}@${pkg.version || '?'}`;
    const license = declaredLicense(pkg);
    if (!license) {
      problems.push(`${label}: package.json declares no license`);
      continue;
    }
    if (!packageLicenseAllowed(pkg.name, license)) {
      problems.push(`${label}: the license "${license}" is not one that may ship (${Object.values(LICENSE_FAMILIES).flat().join(', ')}; LGPL only for ${Object.keys(KNOWN_LGPL).join(' and ')})`);
      continue;
    }
    let files = noticeFilesOf(dir);
    let from = null;
    if (!files.length) {
      const extra = supplied[pkg.name];
      if (!extra) {
        problems.push(`${label} (${license}): the package has no LICENSE, LICENCE or COPYING file, and the license text has to travel with its code; keep the text of the package's own repository in tools/license-texts/ and list it in SUPPLIED (tools/notices.mjs), or leave the package out`);
        continue;
      }
      if (String(extra.license).toLowerCase() !== license.toLowerCase()) {
        problems.push(`${label}: the package says "${license}" but the text kept for it in tools/license-texts/ is ${extra.license}; check the license of the repository again`);
        continue;
      }
      let kept = '';
      try {
        kept = cleanText(fs.readFileSync(path.join(suppliedDir, extra.file), 'utf8'));
      } catch {
        problems.push(`${label}: tools/license-texts/${extra.file} cannot be read`);
        continue;
      }
      files = [{ name: extra.file, text: kept }];
      from = { source: extra.source };
    }
    const shortFile = files.find((f) => f.text.length < MIN_TEXT);
    if (shortFile) {
      problems.push(`${label}: ${shortFile.name} is only ${shortFile.text.length} characters long, so it points to a license instead of being its text`);
      continue;
    }
    let shown = license;
    const own = Object.hasOwn(FILE_LICENSE, pkg.name) ? FILE_LICENSE[pkg.name] : null;
    if (own) {
      if (!isAllowedId(own) || !files.some((f) => readsAs(f.text, own))) {
        problems.push(`${label}: tools/notices.mjs says its LICENSE file is ${own}, but ${files.map((f) => f.name).join(', ')} does not read as that license or it is not on the list; look at the text by hand`);
        continue;
      }
      shown = `${own} (its LICENSE file; its package.json says ${license})`;
    } else if (!files.some((f) => readsAs(f.text, license))) {
      problems.push(`${label}: its package.json says "${license}" but ${files.map((f) => f.name).join(', ')} does not read as that license; look at the text by hand`);
      continue;
    }
    entries.push({ name: pkg.name, version: String(pkg.version || ''), license: shown, dir, files, supplied: from });
  }
  entries.sort((a, b) => byText(a.name.toLowerCase(), b.name.toLowerCase()) || byText(a.version, b.version));
  return { entries, problems };
}

// ───────────────────────────── what is not an npm bundle ─────────────────────────────

const read = (file) => cleanText(fs.readFileSync(file, 'utf8'));
const tryRead = (file) => { try { return read(file); } catch { return null; } };

/** What the two LGPL libraries add to their license text: where the source is and how the person can replace the library. */
export const LGPL_NOTES = Object.freeze({
  'replicad-opencascadejs': [
    'This package is Open CASCADE Technology (OCCT), the geometry kernel, compiled to WebAssembly: AlmostCAD loads it as the file occt.wasm',
    '(dist/occt.wasm, from replicad_single.wasm in this package). OCCT is Copyright (c) Open CASCADE S.A.S. and its contributors, and is',
    'licensed under the GNU Lesser General Public License, version 2.1, with the Open CASCADE exception, version 1.0 (below).',
    '',
    'Source code of the library: https://github.com/Open-Cascade-SAS/OCCT (the version this package was built from is the one named in',
    "this package's README), and the recipe that compiled it to WebAssembly: https://github.com/sgenoud/replicad/tree/main/packages/replicad-opencascadejs",
    'AlmostCAD has not changed the library or the build. occt.wasm is a separate file that the geometry worker loads when it starts; it is not',
    'linked into the program, so you can replace it with a build of OCCT of your own (the same file name and the same exported interface)',
    'to use a modified library with AlmostCAD, as section 6 of the LGPL asks.',
  ],
  '@salusoft89/planegcs': [
    "This package is planegcs, FreeCAD's 2D geometric constraint solver (FreeCAD's Sketcher), compiled to WebAssembly: AlmostCAD loads it as",
    'the file planegcs.wasm (dist/planegcs.wasm, from planegcs_dist/planegcs.wasm in this package). Copyright (c) the FreeCAD authors; the',
    'package says LGPL-2.0-or-later and carries the text of the GNU Lesser General Public License, version 2.1, which AlmostCAD uses it under.',
    '',
    'Source code of the library: https://github.com/FreeCAD/FreeCAD/tree/main/src/Mod/Sketcher/App/planegcs (the solver), and the WebAssembly',
    'port that built planegcs.wasm: https://github.com/Salusoft89/planegcs',
    'AlmostCAD has not changed the library or the build. planegcs.wasm is a separate file that the page loads when it starts; it is not',
    'linked into the program, so you can replace it with a build of planegcs of your own (the same file name and the same interface) to use',
    'a modified library with AlmostCAD, as section 6 of the LGPL asks.',
  ],
});

/** pdf.js's own data and binaries that the build copies (dist/jdpdf/pdfjs/): each folder's license files. */
const PDFJS_DATA = ['wasm', 'iccs', 'standard_fonts'];

/** An in-repo text kept for its attribution (the notices of borrowed code and the libraries a folder is built on). */
const REPO_NOTICES = [
  ['AlmostTakeoff: what it is built on', 'src/jdtakeoff/THIRD-PARTY.txt'],
  ['The geometry engine', 'src/kernel/THIRD-PARTY.txt'],
  ['In-canvas Render', 'src/render/gpu/THIRD-PARTY.txt'],
];

/** The head of a vendored NOTICE (up to its first long rule) and, for vendor/bim, the zod notice after it. */
function vendorNotice(file, { zod = false } = {}) {
  const text = tryRead(file);
  if (text == null) return null;
  const parts = text.split(/\n-{20,}\n/);
  const head = parts[0].trimEnd();
  if (!zod) return head;
  const z = parts.findIndex((p) => /^zod\s+\d/.test(p.trim()));
  return z >= 0 ? `${head}\n\n${parts.slice(z, z + 2).join('\n--------------------------------------------------------------------\n').trim()}` : head;
}

/** The notices of the AlmostCAM page's React and Barlow fonts (vendor/almostcam-rs/ui), when that folder is present. */
export function almostcamRsSections(dir) {
  const ui = dir ? path.join(dir, 'ui') : '';
  if (!ui || !fs.existsSync(path.join(ui, 'index.html'))) return { sections: [], problems: [] };
  const texts = path.join(HERE, 'license-texts');
  const problems = [];
  const sections = [];
  const need = (f) => { const t = tryRead(path.join(texts, f)); if (t == null || t.length < MIN_TEXT) problems.push(`tools/license-texts/${f} cannot be read`); return t || ''; };
  if (fs.existsSync(path.join(ui, 'vendor', 'react.production.min.js')) || fs.existsSync(path.join(ui, 'vendor', 'react-dom.production.min.js'))) {
    sections.push({ title: "React and React DOM 18.3.1 (the AlmostCAM page's own copy, ui/vendor)", license: 'MIT', text: need('react-MIT.txt') });
  }
  if (fs.existsSync(path.join(ui, 'vendor', 'fonts'))) {
    sections.push({ title: "Barlow and Barlow Condensed fonts (the AlmostCAM page's own copy, ui/vendor/fonts)", license: 'OFL-1.1', text: need('barlow-OFL.txt') });
  }
  return { sections, problems };
}

/**
 * Every component that is not an npm bundle: sections [{ title, license, text }], in the order the file shows them.
 * A missing source text is a problem (the build fails) rather than a quiet gap.
 */
export function componentSections({ root, almostcamRsDir = '' }) {
  const problems = [];
  const sections = [];
  const need = (file, what) => { const t = tryRead(file); if (t == null || t.length < MIN_TEXT) { problems.push(`${what}: ${path.relative(root, file)} cannot be read or is empty`); return ''; } return t; };
  const texts = path.join(HERE, 'license-texts');
  const nm = (...p) => path.join(root, 'node_modules', ...p);

  // OCCT and planegcs: the LGPL text, the Open CASCADE exception, where the source is
  const lgpl = need(nm('replicad-opencascadejs', 'LICENSE'), 'OCCT');
  sections.push({
    title: 'Open CASCADE Technology (occt.wasm), through replicad-opencascadejs',
    license: 'LGPL-2.1-only with the Open CASCADE exception 1.0',
    text: `${LGPL_NOTES['replicad-opencascadejs'].join('\n')}\n\nOpen CASCADE exception (the file OCCT_LGPL_EXCEPTION.txt of the OCCT source):\n\n${need(path.join(texts, 'occt-exception.txt'), 'OCCT')}\n\nThe GNU Lesser General Public License, version 2.1 (the LICENSE of replicad-opencascadejs):\n\n${lgpl}`,
  });
  sections.push({
    title: 'planegcs (planegcs.wasm), through @salusoft89/planegcs',
    license: 'LGPL-2.0-or-later (used under the LGPL-2.1 text the package carries)',
    text: `${LGPL_NOTES['@salusoft89/planegcs'].join('\n')}\n\nThe GNU Lesser General Public License, version 2.1 (the LICENSE of @salusoft89/planegcs):\n\n${need(nm('@salusoft89', 'planegcs', 'LICENSE'), 'planegcs')}`,
  });

  // pdf.js: its LICENSE, and the licenses of the data and binaries it carries that the build copies into dist/jdpdf/pdfjs/
  sections.push({ title: 'pdf.js (pdfjs-dist), the PDF reader behind AlmostPDF and AlmostTakeoff', license: 'Apache-2.0', text: `Its LICENSE:\n\n${need(nm('pdfjs-dist', 'LICENSE'), 'pdf.js')}` });
  for (const d of PDFJS_DATA) {
    const folder = nm('pdfjs-dist', d);
    let names = [];
    try { names = fs.readdirSync(folder).filter((n) => /^LICEN[CS]E/i.test(n)).sort(byText); } catch { /* reported below */ }
    if (!names.length) { problems.push(`pdf.js: node_modules/pdfjs-dist/${d} has no license files`); continue; }
    const body = names.map((n) => `[pdfjs-dist/${d}/${n}]\n\n${need(path.join(folder, n), 'pdf.js')}`).join('\n\n');
    sections.push({ title: `pdf.js data and binaries copied into the program: ${d}`, license: 'see each text', text: body });
  }

  // the AISC shapes data
  sections.push({
    title: 'AISC shapes data (src/frames/aisc-shapes.json, aisc-props.json), from efficalc 1.2.7 (section_properties.db)',
    license: 'MIT',
    text: need(path.join(texts, 'efficalc-MIT.txt'), 'efficalc'),
  });

  // the notices of borrowed code and of the libraries a folder is built on (the source files, kept as they are)
  for (const [title, rel] of REPO_NOTICES) sections.push({ title, license: 'see the text', text: need(path.join(root, rel), title) });
  sections.push({ title: "The Intel Open Image Denoise weights (assets/oidn/LICENSE.txt, shipped as oidn/LICENSE.txt)", license: 'Apache-2.0', text: 'The license text is the Apache License, Version 2.0, in LICENSE (at the top of this program\'s folder) and in assets/oidn/LICENSE.txt.' });
  const bim = vendorNotice(path.join(root, 'vendor', 'bim', 'NOTICE'), { zod: true });
  if (bim) sections.push({ title: 'The building engine (vendor/bim) and zod, bundled in it', license: 'Apache-2.0; MIT (zod)', text: bim });
  else problems.push('vendor/bim/NOTICE cannot be read');
  const rvt = vendorNotice(path.join(root, 'vendor', 'rvt', 'NOTICE'));
  if (rvt) sections.push({ title: 'The Revit file reader (vendor/rvt)', license: 'Apache-2.0', text: rvt.split(/\n={20,}\n/)[0].trimEnd() });
  const cc = tryRead(path.join(root, 'src', 'jdtakeoff', 'engine', 'ccdwg', 'NOTICE'));
  if (cc) sections.push({ title: 'The DWG reader (src/jdtakeoff/engine/ccdwg)', license: 'Apache-2.0', text: cc });

  const rs = almostcamRsSections(almostcamRsDir);
  sections.push(...rs.sections);
  problems.push(...rs.problems);
  return { sections, problems };
}

// ───────────────────────── the new programs (Rust) ─────────────────────────

/**
 * The new programs the hub carries, built in their own repos: each ships its own license, notice and the licenses of the
 * packages it is built from in a `licenses` folder beside it (put there when the build is brought in). dir: the folder in dist/
 * (or, for the AlmostCAM engine, the installer's resources folder).
 */
export const RS_PROGRAMS = [
  { dir: 'almostpdf-rs', name: 'The new AlmostPDF (preview)', license: 'MIT OR Apache-2.0' },
  { dir: 'almostvector-rs', name: 'The new AlmostVector (preview)', license: 'MIT OR Apache-2.0' },
  { dir: 'almosttakeoff-rs', name: 'The new AlmostTakeoff (preview)', license: 'MIT OR Apache-2.0' },
];

/** Is `dir` a program's folder that carries its notices (licenses/NOTICE and a license text)? */
export function hasOwnLicenses(dir) {
  const l = path.join(dir, 'licenses');
  return fs.existsSync(path.join(l, 'NOTICE')) && fs.readdirSync(l).some((f) => /^LICENSE/i.test(f));
}

/** PART 3's lines for the new programs present in `dist`, and the problems (a program with no licenses folder). */
export function rsProgramsPart(dist) {
  const present = RS_PROGRAMS.filter((p) => fs.existsSync(path.join(dist, p.dir, 'index.html')));
  const problems = present.filter((p) => !hasOwnLicenses(path.join(dist, p.dir))).map((p) => `${p.dir}: the web build has no licenses folder (licenses/NOTICE, LICENSE-*, the packages' licenses): bring it in with its repo's license files`);
  if (!present.length) return { lines: [], problems };
  const lines = ['', `${RS_PART} AlmostCAD carries, each built from its own repository (${present.length}):`];
  for (const p of present) lines.push(`  ${p.name}  (${p.license}): its license, its notice and the licenses of every package it is built from are in ${p.dir}/licenses`);
  return { lines, problems };
}
const RS_PART = 'PART 3. The new programs';

// ───────────────────────────── the file ─────────────────────────────

const RULE = '-'.repeat(72);

/** The notices file: a heading, the list of packages, each package's license text, then the other components. LF line ends, ends with one. */
export function formatNotices(entries, sections = [], { title = 'AlmostCAD: third-party licenses', intro = '' } = {}) {
  const lines = [title, ''];
  if (intro) lines.push(intro.trim(), '');
  lines.push(`PART 1. npm packages bundled into the program (${entries.length} ${entries.length === 1 ? 'package' : 'packages'}):`);
  for (const e of entries) lines.push(`  ${e.name} ${e.version}  ${e.license.startsWith('(') ? e.license : `(${e.license})`}`);
  lines.push('');
  for (const e of entries) {
    lines.push(RULE, `${e.name} ${e.version}`, `License: ${e.license}`, RULE, '');
    const note = LGPL_NOTES[e.name];
    if (note) lines.push(`(Its source and the notice for it: see PART 2, "${e.name === 'replicad-opencascadejs' ? 'Open CASCADE Technology' : 'planegcs'}".)`, '');
    if (e.supplied) lines.push(`(The download of this package carries no license file; this text is ${e.supplied.source})`, '');
    for (const f of e.files) {
      if (e.files.length > 1) lines.push(`[${f.name}]`, '');
      lines.push(f.text, '');
    }
  }
  lines.push('', `PART 2. Other components the program ships (${sections.length}):`);
  for (const s of sections) lines.push(`  ${s.title}  (${s.license})`);
  lines.push('');
  for (const s of sections) lines.push(RULE, s.title, `License: ${s.license}`, RULE, '', s.text, '');
  return `${lines.join('\n').trimEnd()}\n`;
}

const INTRO = [
  'AlmostCAD, Copyright 2026 AlmostWorks, is licensed under the Apache License, Version 2.0 (LICENSE, NOTICE).',
  'The program is built on the open-source software below. Each is under its own license, shown here in full.',
].join('\n');

/**
 * The notices file's text for the bundles `metafiles` and the components. Throws NoticesError (all problems at once) instead of writing
 * a file that is not complete.
 */
export function buildNotices({ metafiles, base = process.cwd(), root = base, almostcamRsDir = '', supplied, suppliedDir, intro = INTRO }) {
  const { entries, problems } = collectNotices({ metafiles, base, ...(supplied ? { supplied } : {}), ...(suppliedDir ? { suppliedDir } : {}) });
  const comp = componentSections({ root, almostcamRsDir });
  problems.push(...comp.problems);
  const seen = new Set(entries.map((e) => e.name));
  for (const name of Object.keys(KNOWN_LGPL)) if (!seen.has(name)) problems.push(`${name} is not in any bundle: tools/notices.mjs still lists it as a known LGPL library (and the program loads its .wasm); check KNOWN_LGPL`);
  if (problems.length) throw new NoticesError(problems);
  return { text: formatNotices(entries, comp.sections, { intro }), entries, sections: comp.sections };
}

/** Writes dist/THIRD-PARTY-NOTICES.txt, and LICENSE and NOTICE beside it (the installer and the web build ship dist/). */
export function writeNotices({ metafiles, root, dist, almostcamRsDir = '', strict = false }) {
  const built = buildNotices({ metafiles, base: root, root, almostcamRsDir });
  fs.mkdirSync(dist, { recursive: true });
  const file = path.join(dist, NOTICES_FILE);
  fs.writeFileSync(file, built.text);
  for (const f of ['LICENSE', 'NOTICE']) fs.copyFileSync(path.join(root, f), path.join(dist, f));
  // the new programs' own notices: named here, their texts in their own licenses folders (a release refuses one without)
  const rs = rsProgramsPart(dist);
  if (rs.problems.length && strict) throw new NoticesError(rs.problems);
  for (const p of rs.problems) console.warn(`[notices] ${p}`);
  if (rs.lines.length) fs.writeFileSync(file, `${built.text.trimEnd()}\n${rs.lines.join('\n')}\n`);
  return { file, entries: built.entries, sections: built.sections };
}

const RS_MARK = 'PART 4. The AlmostCAM page';

/** Appends the AlmostCAM page's React and Barlow notices to a notices file (the installer, when the folder it carries has ui/). Idempotent. */
export function addAlmostcamRsNotices(file, dir) {
  const { sections, problems } = almostcamRsSections(dir);
  if (problems.length) throw new NoticesError(problems);
  if (!sections.length) return false;
  const text = fs.readFileSync(file, 'utf8');
  if (text.includes(RS_MARK)) return false;
  const lines = ['', `${RS_MARK} the installer carries (resources/almostcam-rs/ui):`];
  if (hasOwnLicenses(dir)) lines.push('  The new AlmostCAM engine (MIT OR Apache-2.0): its license, its notice and the licenses of every package it is built from are in resources/almostcam-rs/licenses');
  for (const s of sections) lines.push(`  ${s.title}  (${s.license})`);
  lines.push('');
  for (const s of sections) lines.push(RULE, s.title, `License: ${s.license}`, RULE, '', s.text, '');
  fs.writeFileSync(file, `${text.trimEnd()}\n${lines.join('\n').trimEnd()}\n`);
  return true;
}

/** The bundled packages (of `metafiles`) whose names a notices text does not show: [] when it names them all. */
export function coveredBy(text, metafiles, { base = process.cwd() } = {}) {
  return bundledPackages(metafiles, { base }).map((p) => p.name).filter((n) => !String(text).includes(`\n${RULE}\n${n} `)).sort(byText);
}
