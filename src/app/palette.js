// AlmostCAD's side of the hub's command palette (Ctrl+K, electron/palette.cjs): every command a person can reach — on
// each workspace's ribbon (its tabs, their groups and the groups' menus, the sketch tab, the flat pattern tab) and in
// the File menu — with where it lives ("DESIGN › SOLID › CREATE"), its keys, and whether it can run now and why not.
// A command of another workspace is not greyed: picking it shows that workspace and runs it there (so does search). Pure listing over the app's own tables; runs through app.runCommand.
import { toast } from '../ui/dom.js';
import { FAB_NUMBERS, FAB_LABEL, fabText, fabLookup } from '../duct/fabNumbers.js';

/** The File menu's commands (src/app.js fileMenu), in its order, and the keys it shows. */
const FILE_MENU = ['file.new', 'file.open', 'file.newFromTemplate', 'file.save', 'file.saveAs', 'file.saveAll', 'file.saveTemplate', 'file.recover', 'file.versions', 'file.close', 'file.closeAll', 'file.next', 'file.previous', 'drawing.new', 'drawing.newShop', 'drawing.templates',
  'insert.step', 'insert.cad', 'insert.mesh', 'insert.dxf', 'export.step', 'export.iges', 'export.brep', 'export.stl', 'export.3mf', 'export.obj', 'export.sketchDxf', 'sm.exportDxf', 'prefs'];
const FILE_KEYS = { 'file.close': 'Ctrl+W', 'file.next': 'Ctrl+PageDown', 'file.previous': 'Ctrl+PageUp', 'file.new': 'Ctrl+Shift+N', 'file.open': 'Ctrl+O', 'file.save': 'Ctrl+S', 'file.saveAs': 'Ctrl+Shift+S', prefs: 'Ctrl+,', undo: 'Ctrl+Z', redo: 'Ctrl+Y' };
/** Commands on the app bar (beside the File menu). */
const APP_BAR = { undo: 'App bar', redo: 'App bar', 'file.save': 'App bar', prefs: 'App bar' };
/** Commands on no ribbon that live in a workspace's right-click menus (and their Ctrl keys). */
const RIGHT_CLICK = { 'edit.copy': 'design', 'edit.paste': 'design', 'edit.pastenew': 'design', 'sketch.redefine': 'design', 'rigidgroup.dissolve': 'design' }; // 0.115.0: Dissolve Rigid Group is the timeline step's right-click

/** Command ids of a ribbon group, buttons then menu, nested submenus too, each once. */
function groupIds(app, g) {
  const out = [];
  const add = (id) => {
    if (typeof id !== 'string' || id === '-' || out.includes(id)) return;
    out.push(id);
    const c = app.cmds.get(id);
    if (Array.isArray(c?.submenu)) for (const s of c.submenu) add(s);
  };
  for (const id of g.buttons || []) add(id);
  for (const id of g.menu || []) add(id);
  return out;
}

/**
 * Where each command lives: Map(id -> [{ ws, tab, where, mode }]) over every workspace's tabs (DESIGN's sketch tab
 * with mode 'sketch', a mode tab with its mode), then the File menu. Pure (takes the app's tables).
 */
export function commandPlaces(app) {
  const places = new Map();
  const put = (id, p) => { if (!places.has(id)) places.set(id, []); places.get(id).push(p); };
  for (const [wsId, ws] of Object.entries(app.workspaces || {})) {
    const tabs = [...(ws.tabs || []).map((t) => [t, null]), ...(ws.sketchTab ? [[ws.sketchTab, 'sketch']] : []), ...Object.entries(ws.modeTabs || {}).map(([m, t]) => [t, m])];
    for (const [t, mode] of tabs) {
      for (const g of t.groups || []) {
        for (const id of groupIds(app, g)) put(id, { ws: wsId, tab: t.id, mode, where: `${ws.label} › ${t.label} › ${g.label}` });
      }
    }
  }
  for (const id of FILE_MENU) if (app.cmds.has(id)) put(id, { ws: null, tab: null, mode: null, where: 'File menu' });
  for (const [id, where] of Object.entries(APP_BAR)) if (app.cmds.has(id) && !places.has(id)) put(id, { ws: null, tab: null, mode: null, where });
  for (const [id, ws] of Object.entries(RIGHT_CLICK)) if (app.cmds.has(id) && !places.has(id)) put(id, { ws, tab: null, mode: null, where: `${app.workspaces?.[ws]?.label || ws.toUpperCase()} › right-click menu` });
  return places;
}

/** The app as it would be in workspace `ws` (for a command's enabled() test there). */
const inWorkspace = (app, ws) => (!ws || ws === app.workspace ? app : Object.create(app, { workspace: { value: ws, writable: true } }));

/** Why a command cannot run now, in plain words (what it needs). */
export function whyNot(app, c, place) {
  if (typeof c.reason === 'string' && c.reason) return c.reason;
  if (typeof c.reason === 'function') { try { const r = c.reason(app); if (r) return r; } catch { /* fall through */ } }
  const mode = place?.mode || (Array.isArray(c.context) ? null : c.context === 'sketch' || c.context === 'flat' ? c.context : null);
  if (mode === 'sketch' && app.mode !== 'sketch') return 'Works inside a sketch: start one with Create Sketch, or double-click a sketch';
  if (mode === 'flat' && app.mode !== 'flat') return 'Works in a flat pattern: pick a sheet metal body and Create Flat Pattern';
  if (/^position\./.test(c.id)) return 'Only while a dragged component waits to be placed';
  if (/^takeoff\./.test(c.id)) return 'Needs a takeoff open in TAKEOFF (Open Takeoff…)';
  if (/^drawing\./.test(c.id)) return 'Needs a drawing open (New Drawing from Design)';
  if (app.command) return `Finish or cancel ${app.command.label || 'the command running'} first`;
  return 'Not available right now';
}

/**
 * The palette's list: [{ id, ws, label, where, keys, icon, enabled, reason, words }] — one row per command, at the place
 * nearest to where the person is (the workspace showing first). Commands with no label and hidden ones are left out.
 */
export function paletteCommands(app) {
  const places = commandPlaces(app);
  const out = [];
  const seen = new Set();
  const order = [...places.keys(), ...[...app.cmds.keys()].filter((id) => !places.has(id))];
  for (const id of order) {
    const c = app.cmds.get(id);
    if (!c || !c.label || c.hidden || seen.has(id)) continue;
    const list = places.get(id) || [];
    if (!list.length && !c.key) continue; // on no ribbon or menu and no key: not reachable, not listed
    seen.add(id);
    // the place in the workspace showing wins, else the first (a command of another workspace runs there)
    const here = list.find((p) => p.ws === app.workspace) || list.find((p) => !p.ws) || list[0] || null;
    const ws = here?.ws || (typeof c.context === 'string' && app.workspaces?.[c.context] ? c.context : null);
    const where = here?.where || `${ws ? `${app.workspaces[ws].label} · ` : ''}Keyboard`;
    let enabled = true;
    try { enabled = !c.enabled || !!c.enabled(inWorkspace(app, ws)); } catch { enabled = false; }
    const otherWs = ws && ws !== app.workspace;
    out.push({
      id, ws: otherWs ? ws : '', label: c.label, where: otherWs ? `${where} (shows ${app.workspaces[ws].label})` : where,
      keys: FILE_KEYS[id] || c.keyLabel || (c.key ? String(c.key).toUpperCase() : ''), icon: c.icon || '',
      enabled, reason: enabled ? '' : whyNot(app, c, here), words: Array.isArray(c.words) ? c.words : [], tip: typeof c.tip === 'string' ? c.tip : '',
    });
  }
  out.push(...fabRows(app, out));
  return out;
}

/**
 * The shop's old shop fitting numbers (src/duct/fabNumbers.js, what S's search finds when a number is typed): one row
 * each, "Shop fitting # 151 · Square Throat Elbow", opening the duct fitting it is with that number picked; a number with no
 * pattern yet greyed with why. Sunk below the commands (boost -3), so a word they share finds the command first and a
 * typed number finds the fitting.
 */
function fabRows(app, cmdRows) {
  const byId = new Map(cmdRows.map((r) => [r.id, r]));
  return FAB_NUMBERS.map((r) => {
    const cmdId = r.fit ? `duct.${r.fit}` : null;
    const row = cmdId ? byId.get(cmdId) : null;
    const enabled = !!row && row.enabled;
    const reason = !cmdId ? 'No AlmostCAD pattern for this shop fitting yet' : !row ? 'Its duct fitting is not on the ribbon' : enabled ? '' : row.reason;
    return {
      id: `fab:${r.num}`, ws: row?.ws || '', label: `${FAB_LABEL} ${fabText(r)}`,
      where: row ? `${row.where} · ${row.label}` : `${r.family || 'Duct'} · Shop fitting`, keys: '', icon: row?.icon || 'duct-straight',
      enabled, reason, words: [String(r.num), 'shop fitting', 'fitting number', 'fab', r.family || ''].filter(Boolean), boost: -3,
    };
  });
}

/**
 * Runs a palette pick: shows its workspace (and tab) first when it lives in another, then runs it — without waiting
 * for it to finish (a dialog may stay open). -> { ok, reason }; a refusal is also said in a toast (the palette is gone).
 */
export async function paletteRun(app, { id, ws, args } = {}) {
  // a shop fitting number: its duct fitting, opened with the number picked (as S's search does)
  const fab = /^fab:(\d+)$/.exec(String(id || ''));
  if (fab) {
    const r = fabLookup(Number(fab[1]));
    if (!r?.fit) return { ok: false, reason: 'No AlmostCAD pattern for this shop fitting yet' };
    const res = await paletteRun(app, { id: `duct.${r.fit}`, ws, args: { fabNum: r.num } });
    return res;
  }
  const c = app.cmds.get(id);
  if (!c) return { ok: false, reason: 'AlmostCAD has no such command' };
  if (ws && ws !== app.workspace && app.workspaces?.[ws]) await app.setWorkspace(ws);
  const place = (commandPlaces(app).get(id) || []).find((p) => p.ws === app.workspace && !p.mode);
  if (place && place.tab !== app.tab && (app.workspaces[app.workspace].tabs || []).some((t) => t.id === place.tab) && app.mode === 'model') app.setTab(place.tab);
  if (c.enabled && !c.enabled(app)) {
    const reason = whyNot(app, c, place);
    toast(`${c.label}: ${reason}`, 'info', 4000);
    return { ok: false, reason };
  }
  app.runCommand(id, args);
  return { ok: true };
}

/** What the hub asks (electron/preload.cjs onPaletteRequest): the list, or a run. */
export function paletteRequest(app, req) {
  if (req?.kind === 'run') return paletteRun(app, req);
  return paletteCommands(app);
}
