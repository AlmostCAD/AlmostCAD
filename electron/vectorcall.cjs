'use strict';
// AI control for AlmostVector: the main process's side of the MCP tool `almostvector` (src/automation/vector-tools.js). The call
// is routed here by main.cjs; the new AlmostVector's host page answers it (src/almostvector-rs/ai.js) on the 'jdvector:automation'
// channel. This file decides what never reaches the page and is pure (deps injected, Node-tested in test/vector-call.test.mjs):
//   1. the work edition: no cloud AI, nothing answers;
//   2. the classic AlmostVector: AI control needs the new one (the person switches; the AI is told how);
//   3. `open` takes the absolute path of a drawing that exists (.avec, .svg, .dxf), and opens it (the page may read that file);
//   4. `export` writes at an absolute path of a kind it exports (.dxf, .svg, .pdf, .png): the page may write that one file.
const path = require('node:path');

const ACTIONS = ['state', 'open', 'close', 'read', 'look', 'draw', 'edit', 'layers', 'text', 'export', 'save', 'undo', 'redo'];
/** Actions that bring AlmostVector's tab to the front: the person sees what the AI does (and a hidden tab is throttled). */
const FRONT = new Set(['open', 'close', 'look', 'draw', 'edit', 'layers', 'text', 'export', 'save', 'undo', 'redo']);
const OPEN_KINDS = ['.avec', '.svg', '.dxf'];
/** The drawing endings older builds of the new AlmostVector wrote (put together: the published source names no other name). */
const OLD_NATIVE = [`.${['vector', 'craft'].join('')}`, '.drawcraft'];
const EXPORT_KINDS = { dxf: '.dxf', svg: '.svg', pdf: '.pdf', png: '.png' };
const START_MS = 60000;
const NEEDS_NEW = 'AI control works with the new AlmostVector only, and the AlmostVector tab runs the classic one. Ask the person to switch: press Ctrl+K over the AlmostVector tab and pick "Use the New AlmostVector (Preview)". Then call again.';

function timeoutOf(action) {
  switch (action) {
    case 'state': return 15000;
    case 'open': case 'look': case 'save': return 60000;
    case 'export': return 120000;
    default: return 30000;
  }
}

const fail = (error) => ({ ok: false, error });
const ok = (result) => ({ ok: true, result });

/**
 * deps: { features: { cloudAi }, workWords, engine() -> 'preview' | 'classic' (the tab's, or the one it opens on), askPage(wc,
 * channel, payload, ms), vectorWc() -> the page or null, ensureVector(ms) -> Promise<bool>, showVector(), grant(file),
 * grantExport(file), fs, path }
 * -> async (params) -> { ok: true, result } | { ok: false, error }
 */
function createVectorCall(deps) {
  const nodeFs = deps.fs || require('node:fs');
  const P = deps.path || path;
  const refuse = (m) => { throw Object.assign(new Error(m), { refuse: true }); };

  /** The drawing an `open` names, checked. */
  function checkOpenPath(raw) {
    if (typeof raw !== 'string' || !raw.trim() || raw.includes('\0')) refuse('open needs path: the absolute path of a drawing on this PC (.avec, .svg or .dxf).');
    if (!P.isAbsolute(raw)) refuse(`path must be absolute (C:\\...\\Plate.avec); "${raw}" is not.`);
    const file = P.normalize(raw);
    const ext = P.extname(file).toLowerCase();
    if (!OPEN_KINDS.includes(ext) && !OLD_NATIVE.includes(ext)) {
      refuse(`${P.basename(file)} is not a drawing AlmostVector's AI control opens (.avec, .svg or .dxf)${ext === '.pdf' ? ': a PDF opens in AlmostPDF (the almostpdf tool)' : ext === '.jdv' ? ': a .jdv drawing is the classic AlmostVector\'s' : ''}.`);
    }
    let st;
    try { st = nodeFs.statSync(file); } catch { refuse(`There is no file ${file}.`); }
    if (!st.isFile()) refuse(`${file} is not a file.`);
    return file;
  }

  /** The file an `export` writes, checked: an absolute path whose ending is the format's. */
  function checkExportPath(raw, format) {
    const ext = EXPORT_KINDS[String(format || '')];
    if (!ext) refuse(`export needs format: ${Object.keys(EXPORT_KINDS).join(', ')}.`);
    if (typeof raw !== 'string' || !raw.trim() || raw.includes('\0') || !P.isAbsolute(raw)) refuse(`export needs path: the absolute path of the ${ext} file to write.`);
    const file = P.normalize(raw);
    if (P.extname(file).toLowerCase() !== ext) refuse(`A ${format} export is a ${ext} file: end path with ${ext}.`);
    return file;
  }

  async function callVector(params) {
    if (!deps.features || !deps.features.cloudAi) return fail(deps.workWords);
    const p = params && typeof params === 'object' && !Array.isArray(params) ? params : {};
    const action = p.action === undefined || p.action === null || p.action === '' ? 'state' : String(p.action);
    if (!ACTIONS.includes(action)) return fail(`Unknown action "${action}". The actions are: ${ACTIONS.join(', ')}.`);
    let send = p;
    try {
      if (deps.engine() !== 'preview') {
        if (action === 'state') return ok({ engine: 'classic', files: [], next: NEEDS_NEW });
        refuse(NEEDS_NEW);
      }
      if (action === 'open') {
        const file = checkOpenPath(p.path);
        if (!(await deps.ensureVector(START_MS))) return fail('AlmostVector did not start. Try again in a moment.');
        send = { ...p, path: file };
        deps.grant?.(file); // the page reads only files it was given: this one, checked here
      } else if (!deps.vectorWc()) {
        if (action === 'state') return ok({ tab: 'closed', files: [], next: 'AlmostVector is not open. Call open with the absolute path of a drawing on this PC (.avec, .svg or .dxf).' });
        return fail('No drawing is open in AlmostVector (its tab is closed). Call open with the absolute path of a drawing on this PC (.avec, .svg or .dxf).');
      }
      if (action === 'export') {
        const file = checkExportPath(p.path, p.format);
        send = { ...p, path: file };
        try { deps.grantExport?.(file); } catch (e) { refuse(`${P.basename(file)} cannot be written: ${e.message}`); }
      }
    } catch (e) {
      if (e.refuse) return fail(e.message);
      throw e;
    }
    if (FRONT.has(action)) deps.showVector();
    const r = await deps.askPage(deps.vectorWc(), 'jdvector:automation', { method: 'almostvector', params: { ...send, action } }, timeoutOf(action));
    if (r.ok) return r.value && typeof r.value === 'object' ? r.value : fail('AlmostVector gave no answer.');
    if (r.reason === 'error') return fail(/no handler registered/.test(String(r.error || '')) ? NEEDS_NEW : r.error || 'AlmostVector failed');
    if (r.reason === 'timeout') return fail(`AlmostVector did not answer in ${Math.round(timeoutOf(action) / 1000)} seconds. It may still be working: call state.`);
    return fail('AlmostVector is not ready (its tab is closed or reloading); try again in a moment.');
  }
  return callVector;
}

module.exports = { ACTIONS, FRONT, OPEN_KINDS, EXPORT_KINDS, NEEDS_NEW, timeoutOf, createVectorCall };
