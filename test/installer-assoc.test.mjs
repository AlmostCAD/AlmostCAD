// Windows "Open with" (0.109.0): AlmostCAD opens .pdf, .svg and .dxf only from the Open with list; only AlmostVector's own .jdv is a
// file association (which takes the default). electron-builder's fileAssociations would write HKCU\Software\Classes\.ext's default
// value, so none of the three may be an entry there, and the include script never writes a `.ext` default for them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const nsh = fs.readFileSync(path.join(ROOT, 'tools', 'installer-almostcad.nsh'), 'utf8');
const code = nsh.replace(/;[^\n]*/g, ''); // without the comments
const builder = fs.readFileSync(path.join(ROOT, 'tools', 'build-installer.mjs'), 'utf8');
const require = createRequire(import.meta.url);
void require;

const EXTS = ['pdf', 'svg', 'dxf'];

test('installer: .pdf / .svg / .dxf go in OpenWithProgids and Applications\\AlmostCAD.exe, never a default write', () => {
  for (const e of EXTS) {
    assert.match(code, new RegExp(`WriteRegNone HKCU "Software\\\\Classes\\\\\\.${e}\\\\OpenWithProgids" "AlmostCAD\\.OpenWith"`), `.${e} is in the Open with list`);
    assert.match(code, new RegExp(`SupportedTypes" "\\.${e}" ""`), `.${e} is a supported type of the application key`);
    // a write to the extension key's own default value would take the default program
    assert.ok(!new RegExp(`WriteRegStr\\s+HKCU\\s+"Software\\\\Classes\\\\\\.${e}"\\s+""`).test(code), `.${e}: no default value is written`);
    assert.ok(!new RegExp(`APP_ASSOCIATE\\s+"${e}"`).test(code), `.${e}: no APP_ASSOCIATE`);
  }
  assert.match(code, /Applications\\AlmostCAD\.exe\\shell\\open\\command" "" '"\$INSTDIR\\AlmostCAD\.exe" "%1"'/);
  assert.match(code, /UPDATEFILEASSOC/);
});

test('installer: only .ac3d, .jdcad and .jdv are file associations (these take the default); the class name of .jdv stays', () => {
  const m = [...builder.matchAll(/\{ ext: '([a-z0-9]+)', name: '([^']+)'/g)].map((x) => [x[1], x[2]]);
  assert.deepEqual(m.map((x) => x[0]), ['ac3d', 'jdcad', 'jdv']);
  assert.equal(m.find((x) => x[0] === 'jdv')[1], 'JDVector.Drawing', 'an existing choice for .jdv stays valid');
  for (const e of EXTS) assert.ok(!m.some((x) => x[0] === e), `.${e} is not a file association`);
  assert.ok(fs.existsSync(path.join(ROOT, 'assets', 'almostvector.ico')), 'the .jdv icon');
  assert.match(builder, /'dist\/jdvector\/index\.html'/, "the installer's file check wants AlmostVector's page");
});

test('installer: the uninstall removes what the install wrote; the old programs\' keys go only when their exes are gone', () => {
  const un = code.slice(code.indexOf('!macro customUnInstall'));
  assert.match(un, /DeleteRegKey HKCU "Software\\Classes\\Applications\\AlmostCAD\.exe"/);
  assert.match(un, /DeleteRegKey HKCU "Software\\Classes\\AlmostCAD\.OpenWith"/);
  for (const e of EXTS) assert.match(un, new RegExp(`DeleteRegValue HKCU "Software\\\\Classes\\\\\\.${e}\\\\OpenWithProgids" "AlmostCAD\\.OpenWith"`));
  assert.doesNotMatch(un, /\.jdv|JDVector/, '.jdv is APP_UNASSOCIATE\'s');
  // the standalone programs' stale keys: guarded by their exes
  assert.match(code, /\$\{IfNot\} \$\{FileExists\} "\$LOCALAPPDATA\\Programs\\JD Vector\\JD Vector\.exe"[\s\S]*?DeleteRegKey HKCU "Software\\Classes\\Applications\\JD Vector\.exe"[\s\S]*?\$\{EndIf\}/);
  assert.match(code, /\$\{IfNot\} \$\{FileExists\} "\$LOCALAPPDATA\\Programs\\JD PDF\\JD PDF\.exe"[\s\S]*?DeleteRegKey HKCU "Software\\Classes\\Applications\\JD PDF\.exe"[\s\S]*?\$\{EndIf\}/);
  assert.ok(!/RMDir|Delete\s+"[^"]*\.exe"/i.test(code.slice(code.indexOf('Open with')) ), 'no file of theirs is deleted');
  // one customInstall macro (NSIS cannot define it twice)
  assert.equal((code.match(/!macro customInstall/g) || []).length, 1);
  assert.equal((code.match(/!macro customUnInstall/g) || []).length, 1);
});
