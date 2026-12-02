// AlmostCAD's side of the suite's Help (0.34.0): what you are doing for F1 (the workspace, the mode, the button under
// the pointer, the commands run lately: a walkthrough's steps check them) and Show me (a command's ribbon button lit up
// in orange with a callout, its workspace and tab shown first; a command in a group's menu points at the group, a File
// menu command at File). The ring and the pointer tracking are the suite's kit (JD PDF's src/ui/showme.js).
import { pointAt, findShown, hoverTracker, runLog } from '@jdpdf/ui/showme.js';
import { commandPlaces, whyNot } from './palette.js';

/** Starts tracking (once, at start): the button under the pointer, and every command run. */
export function bindHelp(app) {
  app.helpHover = hoverTracker(document, (id) => app.cmds.get(id)?.label || '');
  app.helpLog = runLog();
  const run = app.runCommand.bind(app);
  app.runCommand = (id, args) => { app.helpLog.note(id); return run(id, args); };
}

export function helpContext(app) {
  const ws = app.workspaces?.[app.workspace];
  const tab = (ws?.tabs || []).find((t) => t.id === app.tab);
  const hov = app.helpHover?.() || null;
  return {
    area: ws?.label || '', ws: ws?.label || '', tab: tab?.label || '', mode: app.mode || 'model',
    // (0.112.0) the design shown (several can be open, a tab each): what F1 answers is about this one
    document: app.doc?.name || '', documents: (app.docs || []).length || 1,
    hover: hov?.id ? { id: hov.id, label: hov.label } : null, recent: app.helpLog?.list() || [], now: Date.now(),
  };
}

const keyOf = (c) => c.keyLabel || (c.key ? String(c.key).toUpperCase() : '');

export async function helpShow(app, id) {
  const c = app.cmds.get(id);
  if (!c) return { ok: false, reason: 'AlmostCAD has no such command' };
  const label = String(c.label || id).replace(/…$/, '');
  const keys = keyOf(c);
  const places = commandPlaces(app).get(id) || [];
  // where to show it: the workspace showing first, a plain (model) tab ahead of the sketch / flat pattern tabs
  const place = places.find((p) => p.ws === app.workspace && (!p.mode || p.mode === app.mode)) || places.find((p) => p.ws && !p.mode) || places.find((p) => p.ws) || places[0] || null;
  if (!place) return { ok: false, reason: keys ? `${label} has no button: press ${keys}` : `${label} has no button to show` };
  if (!place.ws) {
    // the File menu, the app bar
    const bar = findShown(`#appbar [data-cmd="${id}"]`);
    if (bar) return pointAt(bar, { title: label, text: `On the app bar${keys ? ` · ${keys}` : ''}` });
    return pointAt(app.ui?.btnFile, { title: label, text: `Click File, then ${label}${keys ? ` (or press ${keys})` : ''}` });
  }
  if (place.mode && place.mode !== app.mode) {
    return { ok: false, reason: `${label} is on the ${place.where.split(' › ')[1] || ''} tab: ${whyNot(app, c, place)}` };
  }
  // a model command while a sketch or a flat pattern is open: its tab is not on the ribbon until that is finished
  if (!place.mode && app.mode !== 'model') {
    const fin = app.mode === 'sketch' ? 'Finish Sketch' : app.mode === 'form' ? 'Finish Form' : 'Finish Flat Pattern'; // form: 0.113.0 c119t
    return { ok: false, reason: `${label} is on ${place.where}: click ${fin} first, then ${label}` };
  }
  if (place.ws !== app.workspace && app.workspaces?.[place.ws]) await app.setWorkspace(place.ws);
  if (!place.mode && place.tab !== app.tab && (app.workspaces[app.workspace].tabs || []).some((t) => t.id === place.tab) && app.mode === 'model') app.setTab(place.tab);
  await new Promise((r) => requestAnimationFrame(() => r()));
  const where = place.where;
  const btn = findShown(`.tb-big[data-cmd="${id}"]`);
  if (btn) return pointAt(btn, { title: label, text: `${where}${keys ? ` · ${keys}` : ''}` });
  // in a group's menu: point at the group's name
  const group = where.split(' › ').pop();
  const g = findShown(`.tb-group[data-group="${CSS.escape(group)}"] .tb-group-label`);
  if (g) return pointAt(g, { title: label, text: `Click ${group}, then ${label}${keys ? ` (or press ${keys})` : ''}` });
  return { ok: false, reason: `${label} is in ${where}, which is not on screen right now` };
}

/** Help's questions on the palette channel, else null (the palette's own). */
export function helpRequest(app, req) {
  if (req?.kind === 'help-context') return helpContext(app);
  if (req?.kind === 'help-show') return helpShow(app, String(req.id || ''));
  return null;
}
