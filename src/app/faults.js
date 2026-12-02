// A promise that failed with nobody waiting on it (an async click or key handler that threw) is said in a toast, in the
// toasts' own style, instead of failing without a word (0.112 code review: a failing Ctrl+S or Ctrl+V showed nothing).
// Pure parts tested in Node (test/ui-robustness.test.mjs).

/** What to say for a failure: its message, or null for one that is no fault (a cancel, an abort). */
export function faultText(reason) {
  if (reason === undefined || reason === null) return null;
  if (reason?.name === 'AbortError' || reason?.cancelled === true) return null;
  const msg = String(reason?.message ?? reason).trim();
  return msg || 'Something stopped part way (the details are in the console)';
}

/** fn(reason): a toast for each fault, the same words at most once in `quietMs` (one fault can fail many promises). */
export function faultToaster(toast, { quietMs = 3000, now = () => Date.now() } = {}) {
  const said = new Map();
  return (reason) => {
    const text = faultText(reason);
    if (!text) return false;
    const t = now();
    if (said.has(text) && t - said.get(text) < quietMs) return false;
    said.set(text, t);
    toast(text, 'error', 6000);
    return true;
  };
}

/** The page's unhandledrejection listener (the default console report stays). Returns the listener. */
export function installFaultToasts(win, toast) {
  const say = faultToaster(toast);
  const on = (e) => { try { say(e.reason); } catch { /* a toast never throws its own fault */ } };
  win.addEventListener('unhandledrejection', on);
  return on;
}
