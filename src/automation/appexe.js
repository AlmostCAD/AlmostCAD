// Which program the MCP bridge starts when AlmostCAD is closed (0.85.0). Claude Desktop runs the bridge with
// AlmostCAD.exe itself acting as Node (ELECTRON_RUN_AS_NODE), so that program is AlmostCAD. Other AI apps may run it with
// Node.js (node.exe + the script): then it is the AlmostCAD named in automation.json (while it runs) or in app.json
// beside the bridge (written by the installed AlmostCAD each time it starts), else the installed copy in its usual
// place. Pure, so the bridge and its tests share it.
import path from 'node:path';
import fs from 'node:fs';

/**
 * The program to start: JDCAD_EXE when set; this process's own when it runs inside Electron (AlmostCAD.exe as Node);
 * else the exe automation.json (info) or app.json (saved) names, or %LOCALAPPDATA%\Programs\AlmostCAD\AlmostCAD.exe on
 * Windows, the first whose file is there. null when none is.
 */
export function appExe({ env = process.env, versions = process.versions, execPath = process.execPath, info = null, saved = null, platform = process.platform, exists = fs.existsSync } = {}) {
  if (env.JDCAD_EXE) return env.JDCAD_EXE;
  if (versions?.electron) return execPath;
  const tries = [];
  if (info?.exe) tries.push(info.exe);
  if (saved?.exe) tries.push(saved.exe);
  if (platform === 'win32' && env.LOCALAPPDATA) tries.push(path.win32.join(env.LOCALAPPDATA, 'Programs', 'AlmostCAD', 'AlmostCAD.exe'));
  return tries.find((f) => { try { return !!f && exists(f); } catch { return false; } }) || null;
}
