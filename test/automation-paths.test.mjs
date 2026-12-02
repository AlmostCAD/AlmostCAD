// Every file an AI-control tool writes goes through one path check (src/automation/paths.js checkPath): the tool's own
// kinds of file only, no device names or device paths, and an existing file is replaced only when the call says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkPath, AutomationError } from '../src/automation/paths.js';

const API = fs.readFileSync(new URL('../src/automation/api.js', import.meta.url), 'utf8');

test('checkPath: the kinds a tool writes, a missing extension added, other kinds and devices refused', () => {
  assert.equal(checkPath('C:\\Users\\me\\Desktop\\list.csv', ['.csv']), 'C:\\Users\\me\\Desktop\\list.csv');
  assert.equal(checkPath('C:\\Users\\me\\Desktop\\list', ['.csv']), 'C:\\Users\\me\\Desktop\\list.csv');
  assert.equal(checkPath('C:\\Users\\me\\Smith.Co', ['.json']), 'C:\\Users\\me\\Smith.Co.json');
  assert.equal(checkPath('/home/me/duct.ifc', ['.ifc']), '/home/me/duct.ifc');
  const refused = (p, exts, re) => assert.throws(() => checkPath(p, exts), (e) => e instanceof AutomationError && re.test(e.message), p);
  refused('C:\\Users\\me\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\run.bat', ['.csv'], /not \.bat/);
  for (const ext of ['cmd', 'ps1', 'vbs', 'hta', 'lnk', 'url', 'exe', 'js', 'reg', 'scr']) refused(`C:\\x\\a.${ext}`, ['.json'], new RegExp(`not \\.${ext}`));
  refused('C:\\x\\CON.csv', ['.csv'], /device/);
  refused('C:\\x\\nul', ['.json'], /device/);
  refused('\\\\?\\C:\\x\\a.csv', ['.csv'], /device path/);
  refused('\\\\.\\PhysicalDrive0', ['.csv'], /device path/);
  refused('C:\\x\\a.csv:hidden', ['.csv'], /not a name Windows accepts/);
  refused('list.csv', ['.csv'], /not absolute/);
  refused('C:\\x\\', ['.csv'], /is a folder/);
  refused('', ['.csv'], /absolute file path/);
  refused('C:\\x\\model.ifc', ['.csv'], /not \.ifc/);
});

test('api.js: every file a tool writes is a path checkPath gave', () => {
  // each host.writeFile / host.printPdfTo call of a tool names its file `file` (checkPath's answer) or a package folder's
  const calls = [...API.matchAll(/host\.(writeFile|printPdfTo)\(\{([^}]*?)\}\)/g)].map((m) => m[2]);
  assert.ok(calls.length >= 12, `found ${calls.length} writes`);
  for (const c of calls) assert.match(c, /\bpath: file\b/, `a write that skips checkPath: ${c}`);
  // and no fixed overwrite: a file is replaced only when the call asks
  assert.doesNotMatch(API, /overwrite: true \}/);
  assert.ok(!/function checkPath\(/.test(API), 'one checkPath (paths.js), not a copy');
});
