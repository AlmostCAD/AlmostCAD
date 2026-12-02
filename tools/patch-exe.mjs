/**
 * Gives the installed AlmostCAD.exe the AlmostCAD logo icon and file details (name, version, description), so Explorer, the
 * taskbar, shortcuts and Task Manager show AlmostCAD. Pure JS (resedit); tools/pack-win.mjs bundles it into
 * release/patch-exe.cjs, and tools/Update-JDCAD.ps1 runs it on a copy of the exe with AlmostCAD.exe itself as Node
 * (ELECTRON_RUN_AS_NODE=1), then swaps the copy in. (The same method JD PDF's installer uses.)
 *   patch-exe.cjs <exe> <icon.ico> <version> [productName]
 */
import fs from 'node:fs';
import * as ResEdit from 'resedit';
import * as PE from 'pe-library';

export function patchExe(exePath, icoPath, version, productName = 'AlmostCAD') {
  const exe = PE.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
  const res = PE.NtExecutableResource.from(exe);
  const ico = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const lang = groups.length ? groups[0].lang : 1033;
  const groupId = groups.length ? groups[0].id : 1;
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, groupId, lang, ico.icons.map((i) => i.data));
  const vers = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  const vi = vers[0] || ResEdit.Resource.VersionInfo.createEmpty();
  const [a, b, c] = String(version).split('.').map((n) => parseInt(n, 10) || 0);
  vi.setFileVersion(a, b, c, 0, 1033);
  vi.setProductVersion(a, b, c, 0, 1033);
  const strings = {
    FileDescription: productName, ProductName: productName, InternalName: productName, OriginalFilename: 'AlmostCAD.exe',
    CompanyName: 'AlmostCAD', LegalCopyright: `Copyright (c) ${new Date().getFullYear()} AlmostCAD`,
    FileVersion: `${a}.${b}.${c}`, ProductVersion: `${a}.${b}.${c}`,
  };
  const langs = vi.getAllLanguagesForStringValues();
  for (const l of langs.length ? langs : [{ lang: 1033, codepage: 1200 }]) vi.setStringValues(l, strings);
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  const out = Buffer.from(exe.generate());
  const tmp = `${exePath}.patching`;
  fs.writeFileSync(tmp, out);
  fs.renameSync(tmp, exePath);
  return out.length;
}

// run as a program only (`patch-exe.cjs <exe> ...`), never when another script imports patchExe (tools/build-installer.mjs)
const [, script, exePath, icoPath, version, name] = process.argv;
if (/patch-exe\.[cm]?js$/i.test(String(script || '')) && exePath && icoPath && version) {
  try {
    const n = patchExe(exePath, icoPath, version, name || 'AlmostCAD');
    console.log(`patched ${exePath} (${n} bytes)`);
  } catch (err) {
    console.error(`patch failed: ${err.stack || err}`);
    process.exit(1);
  }
}
