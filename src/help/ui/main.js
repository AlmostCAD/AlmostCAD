// The suite's Help page (0.34.0; app://jdcad/help/index.html, built with JD PDF's kit as AlmostTakeoff's page): the
// theme as Windows (or AlmostCAD's Theme setting), the knowledge base the build made (kb.json), the host around it.
import { setUiRoot, toast } from '@jdpdf/ui/dom.js';
import { addHelpIcons } from './icons.js';
import { makeHost } from './host.js';
import { HelpApp } from './app.js';

function applyTheme() {
  const dark = !window.matchMedia || window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
applyTheme();
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

addHelpIcons();
const root = document.getElementById('app');
setUiRoot(root);
const host = makeHost();
let kb;
try {
  const r = await fetch('kb.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error(`kb.json: ${r.status}`);
  kb = await r.json();
} catch (e) {
  kb = { version: '', docs: [], nav: [], synonyms: [] };
  console.error('help: the knowledge base did not load', e);
  setTimeout(() => toast('Help could not load its articles. Reinstall or update AlmostCAD.', 'error'), 0);
}
root.classList.remove('booting');
const app = new HelpApp({ root, host, kb });
window.almostHelp = app; // tests and the console
host.onShow?.((d) => app.show(d || {}));
host.ready?.();
