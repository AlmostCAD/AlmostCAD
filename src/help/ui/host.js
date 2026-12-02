// The Help page's host (0.34.0): what the page asks of the hub around it, the same few calls everywhere.
//   desktop  window.jdhelp (electron/help-preload.cjs): the hub's main process docks it and answers
//   web      the web hub's window.__almostHub.helpBridge (src/web/webhub.js), the page in a frame under it
//   alone    a page opened by itself (a dev page, a test): the Help Center with no program beside it
//
//   onShow(cb)            the hub shows the page: { mode: 'panel' | 'center', program, area, topic, query, hover, keep }
//   setMode(mode)         'panel' (beside the work), 'center' (the Help Center tab) or 'off' (closed)
//   showMe(program, id)   lights the command's real button in its program -> { ok, reason }
//   context(program)      what the person is doing now (walkthrough steps check it): { active, program, ws, mode,
//                         area, recent: [{ id, t }], now }
//   openLink(url)         a web page, in the browser
//   ready()               the page is up

function standalone() {
  const q = new URLSearchParams(location.search);
  let cb = null;
  const first = {
    mode: q.get('mode') === 'panel' ? 'panel' : 'center', program: q.get('program') || '', area: q.get('area') || '',
    topic: q.get('topic') || '', query: q.get('q') || '', hover: null,
  };
  return {
    kind: 'alone',
    onShow(f) { cb = f; setTimeout(() => cb?.(first), 0); },
    setMode: async (mode) => { if (mode !== 'off') cb?.({ ...first, mode, keep: true }); return true; },
    showMe: async () => ({ ok: false, reason: 'Show me works when Help is opened inside the suite' }),
    context: async () => null,
    openLink: async (url) => { window.open(url, '_blank', 'noopener'); return true; },
    ready() {},
  };
}

export function makeHost() {
  const desk = globalThis.jdhelp;
  if (desk) return { kind: 'desktop', ...desk };
  let web = null;
  try { web = globalThis.parent && globalThis.parent !== globalThis ? globalThis.parent.__almostHub?.helpBridge || null : null; } catch { web = null; }
  if (web) return { kind: 'web', ...web };
  return standalone();
}
