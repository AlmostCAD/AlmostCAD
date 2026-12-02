'use strict';
// AI control for AlmostPDF (0.89.0): the main process's side of the MCP tool `almostpdf` (src/automation/pdf-tools.js). The
// call is routed here by main.cjs; AlmostPDF's page answers it on the 'jdpdf:automation' channel: the classic page from its
// src/ui/automation.js, the new AlmostPDF preview from src/almostpdf-rs/ai.js (the same actions, on the new program). This file decides what never reaches the page and is pure (deps injected, Node-tested):
//   1. the work edition: no cloud AI, nothing answers;
//   2. `open` takes the absolute path of a PDF that exists, and opens it (0.106.1: no CUI mark, no look for CUI markings
//      and no "Let AI read <file>?" question any more: the people who use the program decide what an AI may read).
const path = require('node:path');

const ACTIONS = ['state', 'open', 'close', 'read', 'look', 'find', 'text', 'markup', 'measure', 'scale', 'pages', 'sheets', 'export', 'save', 'undo', 'redo'];
/** Actions that bring AlmostPDF's tab to the front: the person sees what the AI does (and a hidden tab is throttled). */
const FRONT = new Set(['open', 'close', 'look', 'markup', 'measure', 'scale', 'pages', 'sheets', 'export', 'save', 'undo', 'redo']);
/** Everything but state and open answers for an open file only: with the tab closed they say so and do not open it. */
const NEEDS_TAB = new Set(ACTIONS.filter((a) => a !== 'state' && a !== 'open'));
const START_MS = 60000; // AlmostPDF's tab starting

/** The timeout of a page round trip, per action. */
function timeoutOf(action, p) {
  switch (action) {
    case 'state': return 15000 + Math.min(25, Math.max(0, Number(p.wait) || 0)) * 1000;
    case 'open': case 'look': case 'save': return 60000;
    case 'export': return 120000;
    default: return 30000;
  }
}

const fail = (error) => ({ ok: false, error });
const ok = (result) => ({ ok: true, result });
/**
 * deps: { features: { cloudAi }, workWords, askPage(wc, channel, payload, ms) -> { ok, value } | { ok: false, reason, error? },
 * pdfWc() -> the page or null, ensurePdf(ms) -> Promise<bool> (opens the tab, waits until the page is ready), showPdf()
 * (brings the tab forward), grant(file, 'read' | 'write') (the page may then read / write that file: electron/jdpdf.cjs
 * grants; throws for a kind it never writes), fs, path (tests) }
 * -> async (params) -> { ok: true, result } | { ok: false, error }
 */
function createPdfCall(deps) {
  const nodeFs = deps.fs || require('node:fs');
  const P = deps.path || path;
  /** The file an `open` names, checked; throws { refuse } with the words. -> { file } */
  function checkOpenPath(raw) {
    const refuse = (m) => { throw Object.assign(new Error(m), { refuse: true }); };
    if (typeof raw !== 'string' || !raw.trim() || raw.includes('\0')) refuse('open needs path: the absolute path of a PDF on this PC.');
    if (!P.isAbsolute(raw)) refuse(`path must be absolute (C:\\...\\Drawings.pdf); "${raw}" is not.`);
    const file = P.normalize(raw);
    if (!/\.pdf$/i.test(file)) refuse(`${P.basename(file)} is not a PDF: AlmostPDF's AI control opens PDF files (a DWG or DXF drawing set is AlmostTakeoff's: the almosttakeoff tool).`);
    let st;
    try { st = nodeFs.statSync(file); } catch { refuse(`There is no file ${file}.`); }
    if (!st.isFile()) refuse(`${file} is not a file.`);
    return { file };
  }

  async function callPdf(params) {
    if (!deps.features || !deps.features.cloudAi) return fail(deps.workWords);
    const p = params && typeof params === 'object' && !Array.isArray(params) ? params : {};
    const action = p.action === undefined || p.action === null || p.action === '' ? 'state' : String(p.action);
    if (!ACTIONS.includes(action)) return fail(`Unknown action "${action}". The actions are: ${ACTIONS.join(', ')}.`);
    let send = p;
    if (action === 'open') {
      let got;
      try { got = checkOpenPath(p.path); } catch (e) { if (e.refuse) return fail(e.message); throw e; }
      if (!(await deps.ensurePdf(START_MS))) return fail('AlmostPDF did not start. Try again in a moment.');
      send = { ...p, path: got.file };
      deps.grant?.(got.file, 'read'); // (0.112) the page reads only files it was given: this one, checked here
    } else if (!deps.pdfWc()) {
      // the tab is closed: a lookup does not open it
      if (action === 'state') return ok({ tab: 'closed', files: [], next: 'AlmostPDF is not open. Call open with the absolute path of a PDF on this PC.' });
      if (NEEDS_TAB.has(action)) return fail('No PDF is open in AlmostPDF (its tab is closed). Call open with the absolute path of a PDF on this PC.');
    }
    // (0.112) an export writes where the AI app says: that file (of a kind the page writes) is given to the page for it
    if (action === 'export' && typeof p.path === 'string' && P.isAbsolute(p.path)) {
      try { deps.grant?.(p.path, 'write'); } catch (e) { return fail(`${P.basename(p.path)} cannot be written: ${e.message}`); }
    }
    if (FRONT.has(action)) deps.showPdf();
    const r = await deps.askPage(deps.pdfWc(), 'jdpdf:automation', { method: 'almostpdf', params: { ...send, action } }, timeoutOf(action, send));
    if (r.ok) return r.value && typeof r.value === 'object' ? r.value : fail('AlmostPDF gave no answer.');
    if (r.reason === 'error') return fail(r.error || 'AlmostPDF failed');
    if (r.reason === 'timeout') return fail(`AlmostPDF did not answer in ${Math.round(timeoutOf(action, send) / 1000)} seconds. It may still be working: call state.`);
    return fail('AlmostPDF is not ready (its tab is closed or reloading); try again in a moment.');
  }

  /**
   * (0.90.0) The path check for another reader of a PDF - AlmostCAD's Read Spec (the drawing_sheet tool's read_spec).
   * -> { ok: true, file } | { ok: false, error }
   */
  callPdf.gate = async (raw) => {
    if (!deps.features || !deps.features.cloudAi) return fail(deps.workWords);
    let got;
    try { got = checkOpenPath(raw); } catch (e) {
      if (!e.refuse) throw e;
      return fail(/AlmostPDF's AI control opens PDF files/.test(e.message) ? `${P.basename(String(raw))} is not a PDF: Read Spec reads a spec PDF.` : e.message.replace(/^open needs path/, 'read_spec needs path'));
    }
    return { ok: true, file: got.file };
  };
  return callPdf;
}

module.exports = { ACTIONS, FRONT, NEEDS_TAB, timeoutOf, createPdfCall };
