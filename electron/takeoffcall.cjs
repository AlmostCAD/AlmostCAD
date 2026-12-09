'use strict';
// AI control for AlmostTakeoff (0.87.0): the main process's side of the MCP tool `almosttakeoff` (src/automation/takeoff-tools.js).
// The call is routed here by main.cjs; the page answers it (src/jdtakeoff/ui/automation.js) on the 'jdtakeoff:automation'
// channel. This file decides what never reaches the page - and so never an AI - and is pure (deps injected, Node-tested):
//   1. the work edition: no cloud AI, nothing answers;
//   2. `open` only for a file that is a drawing set (PDF, DXF, DWG) and exists - then it opens the set it names, with no
//      question to the person (0.106.1).
const path = require('node:path');

const ACTIONS = ['state', 'open', 'read', 'stop', 'close', 'switch', 'sheets', 'lists', 'plans', 'rows', 'row', 'to_check', 'flags', 'snapshot', 'accept', 'reject', 'fix', 'reset', 'send', 'export', 'save', 'steps', 'pick'];
/** Actions that bring AlmostTakeoff's tab to the front: the person sees what the AI does (and a hidden tab is throttled). */
const FRONT = new Set(['open', 'read', 'snapshot', 'accept', 'reject', 'fix', 'reset', 'send', 'export', 'close', 'switch', 'pick']);
/** Lookups answer for an open set only: with the tab closed they say so and do not open it. */
const NEEDS_TAB = new Set(ACTIONS.filter((a) => a !== 'state' && a !== 'open'));
const START_MS = 60000; // AlmostTakeoff's tab starting

/** The timeout of a page round trip, per action (a read is never waited for: open and read return at once). */
function timeoutOf(action, p) {
  switch (action) {
    case 'state': return 15000 + Math.min(25, Math.max(0, Number(p.wait) || 0)) * 1000;
    case 'snapshot': return 60000;
    case 'send': return 150000;
    case 'open': case 'read': case 'stop': case 'close': case 'switch': case 'export': case 'save': return 30000;
    case 'accept': case 'reject': case 'fix': case 'reset': return 30000;
    default: return 15000;
  }
}

const fail = (error) => ({ ok: false, error });
const ok = (result) => ({ ok: true, result });

/**
 * deps: { features: { cloudAi }, workWords, askPage(wc, channel, payload, ms) -> { ok, value } | { ok: false, reason, error? },
 * takeoffWc() -> the page or null, ensureTakeoff(ms) -> Promise<bool> (opens the tab, waits until the page is ready),
 * showTakeoff() (brings the tab forward), fs, path (tests) }
 * -> async (params) -> { ok: true, result } | { ok: false, error }
 */
function createTakeoffCall(deps) {
  const nodeFs = deps.fs || require('node:fs');
  const P = deps.path || path;

  /** The file an `open` names, checked; throws { refuse } with the words. */
  function checkOpenPath(raw) {
    const refuse = (m) => { throw Object.assign(new Error(m), { refuse: true }); };
    if (typeof raw !== 'string' || !raw.trim() || raw.includes('\0')) refuse('open needs path: the absolute path of a drawing set (PDF, DXF or DWG) on this PC.');
    if (!P.isAbsolute(raw)) refuse(`path must be absolute (C:\\...\\Set.pdf); "${raw}" is not.`);
    const file = P.normalize(raw);
    if (/\.(ifc|rvt)$/i.test(file)) refuse('AI control reads drawing sets (PDF, DXF, DWG). A building model (IFC, Revit) is opened by the person in AlmostTakeoff.');
    if (!/\.(pdf|dxf|dwg)$/i.test(file)) refuse(`${P.basename(file)} is not a drawing set: AI control reads PDF, DXF and DWG files.`);
    let st;
    try { st = nodeFs.statSync(file); } catch { refuse(`There is no file ${file}.`); }
    if (!st.isFile()) refuse(`${file} is not a file.`);
    return { file };
  }

  return async function callTakeoff(params) {
    if (!deps.features || !deps.features.cloudAi) return fail(deps.workWords);
    const p = params && typeof params === 'object' && !Array.isArray(params) ? params : {};
    const action = p.action === undefined || p.action === null || p.action === '' ? 'state' : String(p.action);
    if (!ACTIONS.includes(action)) return fail(`Unknown action "${action}". The actions are: ${ACTIONS.join(', ')}.`);
    let send = p;
    if (action === 'open') {
      let got;
      try { got = checkOpenPath(p.path); } catch (e) { if (e.refuse) return fail(e.message); throw e; }
      send = { ...p, path: got.file };
      if (!(await deps.ensureTakeoff(START_MS))) return fail('AlmostTakeoff did not start. Try again in a moment.');
    } else if (!deps.takeoffWc()) {
      // the tab is closed: a lookup does not open it
      if (action === 'state') return ok({ tab: 'closed', open: false, next: 'AlmostTakeoff is not open. Call open with the absolute path of a drawing set (PDF) on this PC.' });
      if (NEEDS_TAB.has(action)) return fail('No drawing set is open in AlmostTakeoff (its tab is closed). Call open with the absolute path of a drawing set (PDF) on this PC.');
    }
    if (FRONT.has(action)) deps.showTakeoff();
    const r = await deps.askPage(deps.takeoffWc(), 'jdtakeoff:automation', { method: 'almosttakeoff', params: { ...send, action } }, timeoutOf(action, send));
    if (r.ok) return r.value && typeof r.value === 'object' ? r.value : fail('AlmostTakeoff gave no answer.');
    if (r.reason === 'error') return fail(r.error || 'AlmostTakeoff failed');
    if (r.reason === 'timeout') return fail(`AlmostTakeoff did not answer in ${Math.round(timeoutOf(action, send) / 1000)} seconds. It may still be working: call state.`);
    return fail('AlmostTakeoff is not ready (its tab is closed or reloading); try again in a moment.');
  };
}

module.exports = { ACTIONS, FRONT, timeoutOf, createTakeoffCall };
