// Shop drawings toolset: registers the DRAWING workspace (commands, ribbon, marking menu), the drawing canvas, the
// "Drawings" folder in the design browser and the File menu entry.
import { WORKSPACES } from '../commands/index.js';
import { showMenu, promptText, ask } from '../ui/dom.js';
import { DRAWING_COMMANDS, DRAWING_WORKSPACE, DRAWING_RING } from './commands.js';
import { DrawingWorkspace } from './workspace.js';
import { DUCT_TAB } from '../duct/index.js';

/**
 * (0.70.0) DRAWING's DUCT tab takes DESIGN's DUCT tab's RECT and ROUND tools by the same names and pictures, as TAKEOFF's
 * does (here, not in commands.js: the commands stay free of the DUCT toolset, which Node's tests cannot load).
 */
function fillDuctTab(wsDef) {
  const tab = wsDef.tabs.find((t) => t.id === 'dwduct');
  const asSheet = (ids) => ids.map((id) => (id === '-' ? id : `dw.fit.${id.replace(/^duct\./, '')}`));
  for (const g of tab?.groups || []) {
    const d = (g.label === 'RECT' || g.label === 'ROUND') && DUCT_TAB.groups.find((x) => x.label === g.label);
    if (!d) continue;
    g.buttons = asSheet(d.buttons);
    g.menu = [...asSheet(d.menu), ...(g.more || [])];
  }
}

export function registerDrawingTools(app) {
  app.register(DRAWING_COMMANDS);
  fillDuctTab(DRAWING_WORKSPACE);
  WORKSPACES.drawing = DRAWING_WORKSPACE;
  app.markingRings = app.markingRings || {};
  app.markingRings['ws:drawing'] = DRAWING_RING;
  app.drawingWs = new DrawingWorkspace(app);
  (app.workspaceViews ||= {}).drawing = app.drawingWs;
  // design browser: the drawings of this design
  (app.browserSections ||= []).push((B) => {
    const list = app.doc.data.drawings || [];
    if (!list.length) return;
    B.row({ depth: 1, key: 'drawings', label: 'Drawings', icon: 'folder' });
    if (!B.open.drawings) return;
    for (const d of list) {
      B.row({
        depth: 2, label: `${d.name} (${d.sheets.length} sheet${d.sheets.length === 1 ? '' : 's'})`, icon: 'dw-sheet',
        onDbl: () => app.runCommand('drawing.open', { id: d.id }),
        onMenu: (e) => showMenu([
          { label: 'Open Drawing', icon: 'dw-sheet', action: () => app.runCommand('drawing.open', { id: d.id }) },
          { label: 'Rename', icon: 'edit', action: async () => {
            const n = await promptText('Rename drawing', 'Name', d.name);
            if (!n?.trim()) return;
            app.editState('Rename drawing', (doc) => { const x = doc.data.drawings?.find((y) => y.id === d.id); if (x) x.name = n.trim(); });
            app.drawingWs.renderTabs();
          } },
          { sep: true },
          { label: 'Delete Drawing', icon: 'trash', action: async () => {
            const r = await ask('Delete drawing', `Delete ${d.name} and all its sheets?`, [{ key: 'ok', label: 'Delete', primary: true }, { key: 'cancel', label: 'Cancel' }]);
            if (r !== 'ok') return;
            app.editState('Delete drawing', (doc) => { doc.data.drawings = (doc.data.drawings || []).filter((x) => x.id !== d.id); });
            app.drawingWs.renderTabs();
          } },
        ], { x: e.clientX, y: e.clientY }),
      });
    }
  });
}
