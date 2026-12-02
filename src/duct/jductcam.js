// JDuctCAM bridge (renderer side): talk to the local JDuctCAM server (http://127.0.0.1:8474 by default) through the
// desktop shell, start it when it is not running, and turn the model's duct fittings into a JDuctCAM job — the same
// item format JDuctCAM's own takeoff posts, so /api/blank, /api/preview and /api/generate cut exactly what was modelled.
import { host } from '../io/host.js';
import { FITTINGS, jductcamItem, fittingLabel, sizeText } from './catalog.js';
import { ductValues, ductOptions } from './resolve.js';
import { DUCT_STANDARDS } from './catalog.js';
import { setLiveFittings, fittingLabelOf } from './jdfittings.js';
import { jdfitItem, jdfitSize } from './jdfit.js';

export const portOf = (app) => Number(app.prefs.jductcamPort) || DUCT_STANDARDS.jductcam.port;

/** Raw request -> {ok, status, json, text, error}. */
export async function jdRequest(app, method, path, body) {
  try {
    return await host.jductcamRequest({ port: portOf(app), method, path, body });
  } catch (e) {
    return { ok: false, status: 0, error: e.message || String(e) };
  }
}

/** JDuctCAM status: {running, version, supported, license, ends, seams, weights, error}. Cached on app.jductcam. */
export async function jdStatus(app) {
  const r = await jdRequest(app, 'GET', '/api/options');
  const st = r.ok && r.json
    ? {
      running: true, version: r.json.version || '', supported: r.json.supported_types || [], license: r.json.license || null,
      ends: r.json.ends || [], seams: r.json.seams || [], weights: r.json.weights || {}, profile: r.json.profile || null,
    }
    : { running: false, error: r.error || (r.status ? `HTTP ${r.status}` : 'not running') };
  app.jductcam = st;
  if (st.running) await refreshFittings(app);
  app.emit('jductcam', st);
  return st;
}

/**
 * JDuctCAM's own fitting list (GET /api/fittings), taken when it answers: TAKEOFF's Type lists and DESIGN's JDuctCAM
 * Fitting then show every fitting that JDuctCAM has, new ones included. A JDuctCAM without the list (or not running)
 * leaves the copy JDcad carries. -> true when taken.
 */
export async function refreshFittings(app) {
  const r = await jdRequest(app, 'GET', '/api/fittings');
  return !!(r.ok && r.json && setLiveFittings(r.json));
}

const errorOf = (r) => r.json?.error || r.json?.message || r.error || (r.text ? r.text.slice(0, 300) : `HTTP ${r.status}`);

/** Flat blanks of ONE item: {blanks: [{name, W, H, pts, bends}], warnings}. Throws with JDuctCAM's message. */
export async function jdBlank(app, item) {
  const r = await jdRequest(app, 'POST', '/api/blank', { ...item, qty: 1 });
  if (!r.ok || !r.json) throw new Error(errorOf(r));
  return r.json;
}

/** Nest preview of a job (sheets, utilization; G-code withheld without a license). */
export async function jdPreview(app, job) {
  const r = await jdRequest(app, 'POST', '/api/preview', job);
  if (!r.ok || !r.json) throw new Error(errorOf(r));
  return r.json;
}

/** GENERATE JOB in JDuctCAM: writes out/<job>/ (cut programs, DXF, labels, report). Needs a JDuctCAM license. */
export async function jdGenerate(app, job) {
  const r = await jdRequest(app, 'POST', '/api/generate', job);
  if (!r.ok || !r.json) throw new Error(errorOf(r));
  return r.json;
}

/**
 * Start JDuctCAM (desktop only) from its folder and wait for it to answer. The desktop side picks the folder and the
 * Python from the saved Preferences > Duct (or the folder it finds): a page only names the port (0.112).
 */
export async function jdLaunch(app, { timeoutMs = 20000 } = {}) {
  await host.jductcamLaunch({ port: portOf(app) });
  const t0 = Date.now();
  for (;;) {
    const st = await jdStatus(app);
    if (st.running) return st;
    if (Date.now() - t0 > timeoutMs) throw new Error(`AlmostCAM did not answer on port ${portOf(app)} — start it with Start JDuctCAM.bat`);
    await new Promise((res) => setTimeout(res, 700));
  }
}

// ------------------------------------------------------------------ job building
/** Duct fittings of the model in timeline order: [{feature, bodyId, name, fit, v, o, item, label, error}]. */
export function ductFittings(app) {
  const doc = app.doc;
  const out = [];
  let k = 0;
  for (const f of doc.activeFeatures()) {
    if ((f.type !== 'duct' && f.type !== 'jdfit') || f.suppressed) continue;
    k++;
    if (f.type === 'jdfit') {
      // a JDuctCAM fitting (DESIGN > DUCT > JDuctCAM Fitting): its item is JDuctCAM's own fields
      const st = app.regen.status.get(f.id);
      const name = doc.bodyState(f.id).name || `${fittingLabelOf(f.jtype)} ${k}`;
      const row = { feature: f, bodyId: f.id, name, fit: 'jductcam', jtype: f.jtype, fitLabel: fittingLabelOf(f.jtype), icon: 'app-jductcam', mark: k, status: st?.status || 'ok', message: st?.message || '' };
      try {
        row.o = { gauge: String(f.opts?.gauge || DUCT_STANDARDS.defaults.gauge), material: f.opts?.material || DUCT_STANDARDS.defaults.material, qty: f.opts?.qty || 1, seam: '' };
        row.item = jdfitItem(f, name);
        row.size = jdfitSize(app, f);
        row.label = `${row.fitLabel} ${row.size}`.trim();
      } catch (e) { row.error = e.message || String(e); }
      out.push(row);
      continue;
    }
    const st = app.regen.status.get(f.id);
    const name = doc.bodyState(f.id).name || `${FITTINGS[f.fit]?.short || 'Duct'} ${k}`;
    const row = { feature: f, bodyId: f.id, name, fit: f.fit, mark: k, status: st?.status || 'ok', message: st?.message || '' };
    try {
      row.v = ductValues(doc, f);
      row.o = ductOptions(f);
      row.item = jductcamItem(f.fit, row.v, row.o, name);
      row.label = fittingLabel(f.fit, row.v);
      row.size = sizeText(f.fit, row.v);
    } catch (e) {
      row.error = e.message || String(e);
    }
    out.push(row);
  }
  return out;
}

/** The JDuctCAM job for the model: {job, proj, items}. Only fittings JDuctCAM can cut (when it said which) go in. */
export function buildJob(app, { only = null } = {}) {
  const sup = app.jductcam?.supported?.length ? new Set(app.jductcam.supported) : null;
  const rows = ductFittings(app).filter((r) => r.item && (!only || only.includes(r.bodyId)));
  const items = rows.filter((r) => !sup || sup.has(r.item.type)).map((r) => r.item);
  const skipped = rows.filter((r) => sup && !sup.has(r.item.type)).map((r) => r.name);
  const number = String(app.doc.data.ductJob?.number || '').trim() || '0000';
  return { job: { job: number, proj: app.doc.name || '', items }, skipped };
}
