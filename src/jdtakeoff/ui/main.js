// JD Takeoff's page in the JDcad hub (app://jdcad/jdtakeoff/index.html): the theme (dark or light, as Windows), the
// page's icons beside JD PDF's kit, the workspace, and the sets the hub hands over (Home's recent rows).
import { addTakeoffIcons } from './icons.js';
import { configurePdfjs } from './pdf.js';
import { makeHost } from './host.js';
import { TakeoffApp } from './app.js';
import { TakeoffAutomation, takeoffGate } from './automation.js';
import { toast } from '@jdpdf/ui/dom.js';

function applyTheme() {
  const dark = !window.matchMedia || window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
applyTheme();
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

addTakeoffIcons();
configurePdfjs('../jdpdf/');
const host = makeHost();
const root = document.getElementById('app');
root.classList.remove('booting');
root.innerHTML = '';
const app = await new TakeoffApp({ root, host }).init();
window.jdtakeoff = app; // tests and the console

// what a crash left (recovery.js) is offered first: a set handed over meanwhile opens once the offer is answered
// (round 7: a set opened from Home at start-up was read under the offer's dialog, the busy box over its buttons)
app.offering = Promise.resolve(app.recovery.offer()).catch(() => null).finally(() => { app.offering = null; });
host.onOpenFile?.((p) => app.openPath(p)); // (each set handed over opens as a tab; one open already comes up)
// the hub: a recovery copy now (another tab shows), or none (the tab or the window closed cleanly)
host.onRecoveryRequest?.((kind) => app.recovery.request(kind));
// the hub's command palette (Ctrl+K): what can be run here, and a pick run
host.onPaletteRequest?.((req) => app.paletteRequest(req));
// AI control (0.87.0, the desktop app): the MCP tool `almosttakeoff` is answered here
if (host.onAutomationCall) {
  app.auto = new TakeoffAutomation(app, { toast });
  host.onAutomationCall(takeoffGate(app, app.auto));
}
host.rendererReady?.();
// the web suite's hub (src/web/webhub.js) asks every program the same few things (its reviews keep themselves in the
// browser's storage and nothing is reported unsaved)
window.__almostProgram = {
  dirtyNames: () => [],
  palette: (req) => app.paletteRequest(req),
  recovery: (kind) => app.recovery.request(kind),
  openFile: (p) => app.openPath(p),
};
