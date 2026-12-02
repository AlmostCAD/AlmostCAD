// tools/notices.mjs: the third-party notices that ship. A package that goes into a bundle brings its license text; a package with
// no text, with a license that is not on the list, or whose text is not the license it declares stops the build. Fed with
// made-up packages in a temporary node_modules and esbuild-shaped metafiles (no esbuild here).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  packageOf, bundledPackages, declaredLicense, licenseAllowed, packageLicenseAllowed, isAllowedId, readsAs, collectNotices, buildNotices, coveredBy,
  formatNotices, componentSections, KNOWN_LGPL, FILE_LICENSE, SUPPLIED, NoticesError, LICENSE_FAMILIES,
} from '../tools/notices.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIT_TEXT = 'MIT License\n\nCopyright (c) 2024 Someone Made Up\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction.\n';
const APACHE_TEXT = `${' '.repeat(2)}Apache License\n  Version 2.0, January 2004\n  http://www.apache.org/licenses/\n\nTERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION\n`.replace('Apache License\n  Version 2.0', 'Apache License,\n  Version 2.0').replace(/Apache License,\n  Version/, 'Apache License, Version');
const GPL_TEXT = 'GNU GENERAL PUBLIC LICENSE Version 3, 29 June 2007. This text is long enough to count as a license text and not a pointer to one.';

function tree() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'notices-'));
  const pkg = (name, json, files = {}) => {
    const dir = path.join(base, 'node_modules', name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0', ...json }));
    for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), text);
    return `node_modules/${name}/index.js`;
  };
  const meta = (...inputs) => ({ outputs: { 'dist/app.js': { inputs: Object.fromEntries(inputs.map((i) => [i, { bytesInOutput: 10 }])) } } });
  return { base, pkg, meta };
}

test('packageOf: the innermost node_modules names the package; a folder or a file outside is none', () => {
  assert.deepEqual(packageOf('node_modules/three/build/three.module.js'), { name: 'three', dir: 'node_modules/three' });
  assert.deepEqual(packageOf('node_modules/@scope/pkg/lib/a.js'), { name: '@scope/pkg', dir: 'node_modules/@scope/pkg' });
  assert.deepEqual(packageOf('node_modules/a/node_modules/b/index.js'), { name: 'b', dir: 'node_modules/a/node_modules/b' });
  assert.equal(packageOf('src/app.js'), null);
  assert.equal(packageOf('node_modules/three'), null);
  assert.deepEqual(packageOf('node_modules\\three\\a.js'), { name: 'three', dir: 'node_modules/three' }, 'Windows paths');
});

test('bundledPackages: only a package with code left in the output counts', () => {
  const { base } = tree();
  const m = { outputs: { 'dist/a.js': { inputs: { 'node_modules/kept/i.js': { bytesInOutput: 5 }, 'node_modules/shaken/i.js': { bytesInOutput: 0 }, 'src/x.js': { bytesInOutput: 9 } } } } };
  assert.deepEqual(bundledPackages([m, null], { base }).map((p) => p.name), ['kept']);
});

test('the license list: MIT, Apache, BSD, ISC and the like pass; GPL, AGPL, unknown and "no license" do not', () => {
  for (const id of ['MIT', 'Apache-2.0', 'BSD-3-Clause', '0BSD', 'ISC', 'Zlib', 'BSL-1.0', 'Unlicense', 'CC0-1.0', 'BlueOak-1.0.0', 'Python-2.0', 'mit']) assert.ok(isAllowedId(id), id);
  for (const id of ['GPL-3.0', 'AGPL-3.0', 'LGPL-2.1-only', 'SEE LICENSE IN LICENSE', 'UNLICENSED', 'CC-BY-NC-4.0', '']) assert.equal(isAllowedId(id), false, id);
  assert.ok(licenseAllowed('(MIT OR Apache-2.0)'));
  assert.ok(licenseAllowed('MIT AND ISC'));
  assert.equal(licenseAllowed('(MIT AND GPL-3.0)'), false);
  assert.ok(licenseAllowed('(GPL-3.0 OR MIT)'), 'an OR gives the choice of the one on the list');
  assert.ok(Object.keys(LICENSE_FAMILIES).length >= 10);
});

test('LGPL is allowed for the two known libraries and for nothing else', () => {
  assert.deepEqual(Object.keys(KNOWN_LGPL).sort(), ['@salusoft89/planegcs', 'replicad-opencascadejs']);
  assert.ok(packageLicenseAllowed('replicad-opencascadejs', 'LGPL-2.1-only'));
  assert.ok(packageLicenseAllowed('@salusoft89/planegcs', 'LGPL-2.0-or-later'));
  assert.equal(packageLicenseAllowed('some-other-package', 'LGPL-2.1-only'), false);
  assert.equal(packageLicenseAllowed('replicad-opencascadejs', 'GPL-3.0'), false, 'the known library under another license is not the known case');
});

test('declaredLicense: a string, a {type} object or the old licenses list', () => {
  assert.equal(declaredLicense({ license: 'MIT' }), 'MIT');
  assert.equal(declaredLicense({ license: { type: 'ISC' } }), 'ISC');
  assert.equal(declaredLicense({ licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] }), '(MIT OR Apache-2.0)');
  assert.equal(declaredLicense({}), '');
});

test('readsAs: a text has to be the license it declares', () => {
  assert.ok(readsAs(MIT_TEXT, 'MIT'));
  assert.equal(readsAs(GPL_TEXT, 'MIT'), false);
  assert.ok(readsAs('Apache License, Version 2.0, January 2004', 'Apache-2.0'));
});

test('collectNotices: a good package brings its text; the entry names its license', () => {
  const { base, pkg, meta } = tree();
  const f = pkg('good', { license: 'MIT' }, { LICENSE: MIT_TEXT });
  const r = collectNotices({ metafiles: meta(f), base });
  assert.deepEqual(r.problems, []);
  assert.equal(r.entries.length, 1);
  assert.equal(r.entries[0].name, 'good');
  assert.equal(r.entries[0].license, 'MIT');
  assert.equal(r.entries[0].files[0].name, 'LICENSE');
});

test('collectNotices: every kind of bad package is a problem sentence naming the package', () => {
  const { base, pkg, meta } = tree();
  const files = [
    pkg('nolicensefield', {}, { LICENSE: MIT_TEXT }),
    pkg('copyleft', { license: 'GPL-3.0' }, { LICENSE: GPL_TEXT }),
    pkg('notext', { license: 'MIT' }),
    pkg('wrongtext', { license: 'MIT' }, { LICENSE: GPL_TEXT }),
    pkg('pointer', { license: 'MIT' }, { LICENSE: 'see the website' }),
    pkg('strangelgpl', { license: 'LGPL-2.1-only' }, { LICENSE: 'GNU Lesser General Public License version 2.1 '.repeat(5) }),
  ];
  const r = collectNotices({ metafiles: meta(...files), base });
  assert.equal(r.entries.length, 0);
  assert.equal(r.problems.length, 6, r.problems.join('\n'));
  for (const n of ['nolicensefield', 'copyleft', 'notext', 'wrongtext', 'pointer', 'strangelgpl']) assert.ok(r.problems.some((p) => p.includes(n)), n);
  assert.ok(r.problems.some((p) => /no LICENSE/.test(p)));
});

test('collectNotices: a package with no license file uses the text kept for it, only for the license it declares', () => {
  const { base, pkg, meta } = tree();
  const dirOfTexts = fs.mkdtempSync(path.join(os.tmpdir(), 'texts-'));
  fs.writeFileSync(path.join(dirOfTexts, 'kept.LICENSE'), MIT_TEXT);
  const f = pkg('nofile', { license: 'MIT' });
  const ok = collectNotices({ metafiles: meta(f), base, supplied: { nofile: { license: 'MIT', file: 'kept.LICENSE', source: 'its repository' } }, suppliedDir: dirOfTexts });
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.entries[0].supplied.source, 'its repository');
  const other = collectNotices({ metafiles: meta(f), base, supplied: { nofile: { license: 'Apache-2.0', file: 'kept.LICENSE', source: 'x' } }, suppliedDir: dirOfTexts });
  assert.equal(other.entries.length, 0);
  assert.match(other.problems[0], /nofile/);
  assert.ok(SUPPLIED['lazy-val'] && SUPPLIED['@nodable/entities'], 'the two reviewed ones');
  assert.ok(fs.existsSync(path.join(ROOT, 'tools', 'license-texts', SUPPLIED['lazy-val'].file)));
});

test('collectNotices: a reviewed file license (package.json says one, the LICENSE is another on the list) travels as the file says', () => {
  assert.equal(FILE_LICENSE['@lmstudio/sdk'], 'Apache-2.0');
  const { base, pkg, meta } = tree();
  const f = pkg('@lmstudio/sdk', { license: 'MIT' }, { LICENSE: 'Apache License, Version 2.0, January 2004. '.repeat(4) });
  const r = collectNotices({ metafiles: meta(f), base });
  assert.deepEqual(r.problems, []);
  assert.match(r.entries[0].license, /Apache-2\.0 \(its LICENSE file; its package\.json says MIT\)/);
  const bad = tree();
  const g = bad.pkg('@lmstudio/sdk', { license: 'MIT' }, { LICENSE: MIT_TEXT });
  assert.match(collectNotices({ metafiles: bad.meta(g), base: bad.base }).problems[0], /does not read as that license/);
});

test('buildNotices: stops with every problem at once as a NoticesError, and says when a known LGPL library is not in any bundle', () => {
  const { base, pkg, meta } = tree();
  const f = [pkg('copyleft', { license: 'GPL-3.0' }, { LICENSE: GPL_TEXT }), pkg('notext', { license: 'MIT' })];
  assert.throws(() => buildNotices({ metafiles: meta(...f), base, root: ROOT }), (e) => {
    assert.ok(e instanceof NoticesError);
    assert.ok(e.problems.length >= 3, e.problems.join('\n'));
    assert.ok(e.problems.some((p) => /replicad-opencascadejs/.test(p)));
    assert.match(e.message, /license problems/);
    return true;
  });
});

test('coveredBy: a bundled package the notices do not name is reported', () => {
  const { base, pkg, meta } = tree();
  const f = pkg('named', { license: 'MIT' }, { LICENSE: MIT_TEXT });
  const g = pkg('unnamed', { license: 'MIT' }, { LICENSE: MIT_TEXT });
  const r = collectNotices({ metafiles: meta(f), base });
  const text = formatNotices(r.entries, []);
  assert.deepEqual(coveredBy(text, meta(f), { base }), []);
  assert.deepEqual(coveredBy(text, meta(f, g), { base }), ['unnamed']);
});

test('the program\'s own components (OCCT, planegcs, pdf.js data, borrowed code) are all there: no problems', () => {
  const { sections, problems } = componentSections({ root: ROOT });
  assert.deepEqual(problems, []);
  const titles = sections.map((s) => s.title).join('\n');
  assert.match(titles, /Open CASCADE/);
  assert.match(titles, /planegcs/i);
  assert.match(titles, /pdf\.js/i);
  const occt = sections.find((s) => /Open CASCADE/.test(s.title));
  assert.match(occt.text, /LGPL|Lesser General Public/);
  assert.match(occt.text, /exception/i);
  assert.match(occt.text, /github\.com\/Open-Cascade-SAS\/OCCT/);
});

test('the license files at the root: Apache-2.0 for AlmostCAD\'s own code, a NOTICE for AlmostWorks, trademarks apart', () => {
  const lic = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');
  assert.match(lic, /Apache License\s+Version 2\.0, January 2004/);
  const notice = fs.readFileSync(path.join(ROOT, 'NOTICE'), 'utf8');
  assert.match(notice, /^AlmostCAD\s*\nCopyright 2026 AlmostWorks/m);
  assert.match(fs.readFileSync(path.join(ROOT, 'TRADEMARKS.md'), 'utf8'), /not under the Apache License/);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.license, 'Apache-2.0');
  assert.equal(pkg.private, true);
});

test('the installer carries the license, the notice and the third-party notices as plain files, and refuses a dist without them', async () => {
  const { installerConfig, RELEASE_FILES } = await import('../tools/build-installer.mjs');
  const c = installerConfig({ electronVersion: '44.5.1' });
  assert.ok(c.extraResources.some((r) => r.from === 'LICENSE' && r.to === 'licenses/LICENSE'));
  assert.ok(c.extraResources.some((r) => r.from === 'NOTICE' && r.to === 'licenses/NOTICE'));
  assert.ok(c.extraResources.some((r) => r.from === 'dist/THIRD-PARTY-NOTICES.txt' && r.to === 'licenses/THIRD-PARTY-NOTICES.txt'));
  assert.ok(c.extraResources.some((r) => r.from === 'TRADEMARKS.md' && r.to === 'licenses/TRADEMARKS.md'), 'the trademark terms travel with the license');
  assert.ok(RELEASE_FILES.includes('dist/THIRD-PARTY-NOTICES.txt'));
  assert.match(c.copyright, /AlmostWorks/);
  assert.ok(c.files.includes('dist/**/*'), 'app.asar holds dist/, so the notices are inside it too');
});

test('the new programs ship their own licenses folder: named in PART 3, and one without it is a problem', async () => {
  const { rsProgramsPart, hasOwnLicenses } = await import('../tools/notices.mjs');
  const os = await import('node:os');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'rsnotices-'));
  try {
    assert.deepEqual(rsProgramsPart(d), { lines: [], problems: [] }, 'no new program, nothing to say');
    fs.mkdirSync(path.join(d, 'almostpdf-rs', 'licenses'), { recursive: true });
    fs.writeFileSync(path.join(d, 'almostpdf-rs', 'index.html'), '<!doctype html>');
    fs.mkdirSync(path.join(d, 'almosttakeoff-rs'), { recursive: true });
    fs.writeFileSync(path.join(d, 'almosttakeoff-rs', 'index.html'), '<!doctype html>');
    let r = rsProgramsPart(d);
    assert.equal(r.problems.length, 2, 'an empty licenses folder and none at all are both problems');
    fs.writeFileSync(path.join(d, 'almostpdf-rs', 'licenses', 'NOTICE'), 'n');
    fs.writeFileSync(path.join(d, 'almostpdf-rs', 'licenses', 'LICENSE-MIT'), 'm');
    assert.equal(hasOwnLicenses(path.join(d, 'almostpdf-rs')), true);
    r = rsProgramsPart(d);
    assert.deepEqual(r.problems.map((p) => p.split(':')[0]), ['almosttakeoff-rs']);
    assert.ok(r.lines.some((l) => /new AlmostPDF.*almostpdf-rs\/licenses/.test(l)), 'PART 3 names the program and where its licenses are');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
