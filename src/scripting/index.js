// Scripts and add-ins (0.113.0 c115a): the person's own JavaScript in AlmostCAD. Registered after the toolsets (its
// group goes last in DESIGN's UTILITIES tab, after PREFERENCES; the app's SELECT group follows it):
//   UTILITIES > ADD-INS > Scripts and Add-Ins… (Shift+S)  the window (src/scripting/window.js)
//                       > Text Commands                  the one-line console panel (src/scripting/console.js)
// and the ScriptHost (src/scripting/host.js) every script, add-in and console line runs through, at app.scripting.
// Add-ins put their own commands in a tab's group ("ADD-INS" by default) while they run. At start-up the two sample
// add-ins (samples.js) are put in the scripts folder once (off), and the add-ins with Run on Startup are started.
import { WORKSPACES } from '../commands/index.js';
import { toast, ask } from '../ui/dom.js';
import { ICONS } from '../ui/icons.js';
import { host } from '../io/host.js';
import { ScriptHost } from './host.js';
import { AddInDialog } from './dialog.js';
import { TextCommandsPanel } from './console.js';
import { scriptsWindow } from './window.js';
import { SAMPLES } from './samples.js';
import { sanitizeSvg } from './svg.js';

export const SCRIPTS_CMD = 'scripts.dialog';
export const CONSOLE_CMD = 'scripts.textCommands';
export const GROUP = 'ADD-INS';

const COMMANDS = [
  {
    id: SCRIPTS_CMD, label: 'Scripts and Add-Ins', icon: 'scripts', context: 'any', noRepeat: true, keyLabel: 'Shift+S', shiftKey: 's',
    tip: 'Run your own scripts, and start or stop add-ins: commands of your own on the ribbon. Each one\'s changes are one undo step.',
    words: ['script', 'add-in', 'addin', 'macro', 'javascript', 'api', 'plugin'],
    run: (app) => { scriptsWindow(app, app.scripting); },
  },
  {
    id: CONSOLE_CMD, label: 'Text Commands', icon: 'text-commands', context: 'any', noRepeat: true,
    tip: 'Show or hide the Text Commands panel: run one line of JavaScript with the almost object, and read what scripts print.',
    words: ['console', 'javascript', 'command line', 'script'],
    run: (app) => app.textCommands?.toggle(),
  },
];

/** A group in a DESIGN tab for add-in commands: the one there, or a new one at the tab's end. */
function groupIn(tab, label) {
  let g = tab.groups.find((x) => x.label === label);
  if (g) return g;
  g = { label, buttons: [], menu: [] };
  tab.groups.push(g);
  g.addins = true;   // made for add-ins: it goes again when its last command does
  return g;
}

/** An add-in's command id on the app: addin.<add-in>.<id> (letters and digits of the add-in's name). */
const fullId = (name, id) => `addin.${String(name).replace(/[^A-Za-z0-9]+/g, '_')}.${id}`;

/** The ribbon as the ScriptHost uses it: add(session, spec, run) -> the command's id; remove(id). */
function ribbon(app) {
  return {
    add(s, spec, run) {
      const tabs = WORKSPACES.design.tabs;
      const tabId = String(spec.tab || 'utilities').toLowerCase();
      const tab = tabs.find((t) => t.id === tabId || t.label.toLowerCase() === tabId);
      if (!tab) throw new Error(`almost.ui.addCommand: "tab" is one of ${tabs.map((t) => `"${t.id}"`).join(', ')} (not "${spec.tab}")`);
      const label = String(spec.group || GROUP).trim().toUpperCase().slice(0, 24) || GROUP;
      const id = fullId(s.name, spec.id);
      const other = app.cmds.get(id);
      if (other && other.addin !== s.name) throw new Error(`almost.ui.addCommand: "${spec.id}" is taken`);
      let icon = 'addin';
      if (typeof spec.icon === 'string' && spec.icon.trim()) {
        const svg = sanitizeSvg(spec.icon);
        if (!svg) throw new Error(`almost.ui.addCommand: "${spec.id}" icon is not an SVG drawing AlmostCAD can show (<svg viewBox="0 0 32 32">... with paths, lines, circles, rectangles)`);
        ICONS[`addin:${id}`] = svg;
        icon = `addin:${id}`;
      }
      const def = {
        id, label: String(spec.label).trim().slice(0, 40), icon, tip: String(spec.tooltip || '').slice(0, 300) || `A command of the ${s.name} add-in.`,
        context: 'model', addin: s.name, noRepeat: false,
        words: [s.name.toLowerCase(), 'add-in'],
        enabled: (a) => a.workspace === 'design' && !a.scripting?.sessions.get(s.name)?.dead,
        reason: (a) => (a.workspace !== 'design' ? 'Works in DESIGN' : `${s.name} is not running`),
        run: () => run(),
      };
      app.register([def]);
      const g = groupIn(tab, label);
      if (!g.buttons.includes(id)) g.buttons.push(id);
      // the window's two rows, then a line before the add-ins' commands (no line while none runs)
      if (!g.menu.includes(id)) { if (g.menu.length && g.menu.at(-1) === CONSOLE_CMD) g.menu.push('-'); g.menu.push(id); }
      app.renderToolbar();
      return id;
    },
    remove(id) {
      for (const tab of WORKSPACES.design.tabs) {
        for (const g of [...tab.groups]) {
          g.buttons = g.buttons.filter((x) => x !== id);
          if (g.menu) { g.menu = g.menu.filter((x) => x !== id); while (g.menu.at(-1) === '-') g.menu.pop(); }
          if (g.addins && !g.buttons.length) tab.groups.splice(tab.groups.indexOf(g), 1);
        }
      }
      app.cmds.delete(id);
      delete ICONS[`addin:${id}`];
      app.renderToolbar();
    },
  };
}

/** almost.ui.dialog's window: the add-in's dialog as a command (one at a time; the command open is ended first). */
function dialogs(app) {
  const open = new Map();   // session -> AddInDialog
  return {
    async show(s, spec) {
      if (s.kind === 'console' && !spec) throw new Error('almost.ui.dialog({ title, fields })');
      const validate = spec.validates
        ? async (values) => { try { return await s.invoke('validate', spec.key, [values], { limitMs: 5000, always: true }); } catch (e) { return e.message; } }
        : null;
      const cmd = new AddInDialog(app, spec, { validate, icon: 'addin' });   // checks the fields first
      if (app.mode === 'sketch') await app.exitSketchMode(true);
      if (app.command) await app.cancelCommand();
      if (app.workspace !== 'design') await app.setWorkspace('design');
      open.set(s, cmd);
      try {
        await cmd.start();
        return await cmd.done;
      } finally { open.delete(s); }
    },
    close(s) { const c = open.get(s); if (c && app.command === c) app.cancelCommand(); },
  };
}

export function registerScripting(app) {
  app.register(COMMANDS);
  const utilities = WORKSPACES.design.tabs.find((t) => t.id === 'utilities');
  if (utilities && !utilities.groups.some((g) => g.label === GROUP)) {
    const g = groupIn(utilities, GROUP);
    g.addins = false;
    g.buttons.push(SCRIPTS_CMD);
    g.menu.push(SCRIPTS_CMD, CONSOLE_CMD);
  }
  const scripting = new ScriptHost(app, { store: host, ask, toast, ribbon: ribbon(app), dialog: dialogs(app) });
  app.scripting = scripting;
  app.textCommands = new TextCommandsPanel(app, scripting);
  // Shift+S (App.onKey asks before the plain letter's shortcut: S is the Toolbox)
  app.runShiftKey = (k) => {
    for (const c of app.cmds.values()) if (c.shiftKey === k && app.runsHere(c)) { app.runCommand(c.id); return true; }
    return false;
  };
  bindEvents(app, scripting);
  boot(app, scripting);
  return scripting;
}

/** The app's events, handed to the add-ins that listen. */
function bindEvents(app, scripting) {
  let selT = null;
  app.on('selection', () => {
    if (![...scripting.sessions.values()].some((s) => s.listens.has('selectionChanged'))) return;
    clearTimeout(selT);
    selT = setTimeout(async () => scripting.emit('selectionChanged', await scripting.selectionRefs(app.selection || [])), 120);
  });
  app.on('commandEnded', (c, how) => {
    if (!c || c.def?.id === 'addin.dialog') return;
    scripting.emit('commandFinished', { id: c.def?.id || c.id || null, label: c.def?.label || c.label || null, how: how === 'cancel' ? 'cancel' : 'ok' });
  });
  app.on('docOpened', (doc) => scripting.emit('documentOpened', { name: doc?.name || '', file: doc?.path || null }));
  app.on('docSaved', (doc) => scripting.emit('documentSaved', { name: doc?.name || '', file: doc?.path || null }));
  app.beforeDocClose = (doc) => scripting.beforeClose(doc);
}

/** After the first design is in: the samples put in the folder once, then the add-ins that start with AlmostCAD. */
async function boot(app, scripting) {
  for (let i = 0; i < 600 && !app.bootDone; i++) await new Promise((r) => setTimeout(r, 50));
  await app.bootDone;
  try { scripting.version = (await host.appInfo?.())?.version || null; } catch { scripting.version = null; }
  // (0.115.0) a shell without the scripts folder (an older desktop shell, a test's stand-in host) has no samples to put in place: say nothing
  try { await host.scriptsSeed({ samples: SAMPLES }); } catch (e) { if (!/jdcadHost\.scriptsSeed is missing/.test(e?.message || '')) console.warn('scripts: the samples were not put in place:', e?.message || e); }
  const failed = await scripting.startup();
  for (const f of failed) toast(`${f.name ? `${f.name} did not start: ` : ''}${f.error}`, 'error', 8000);
}
