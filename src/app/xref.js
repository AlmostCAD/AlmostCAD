// (0.113.0 c114j) Linked designs and Derive: another design file (.ac3d) brought into this one.
//
//   Insert Linked Design (INSERT): the other design is built in a geometry engine of its own (a second worker, let go
//     after), and each body it shows comes in as STEP text (kept once in this design's assets, as Insert STEP keeps its
//     file) in a component named after it: one 'xref' step. While linked its bodies may be moved (Move/Copy, joints,
//     constraints) but not changed (the kernel refuses: features/asm114.js xrefGuard).
//   Derive (UTILITIES): the bodies, sketches and parameters picked, brought in linked: one 'derive' step for the bodies,
//     a sketch step for each sketch (on its plane as it stood there: { kind: 'frame' }; its dimensions become fixed
//     sizes) and a parameter for each parameter (its value then), all marked as from that step.
//   Either kind updates from its file: on open (a file that changed since is read again, one undo step "Get Latest"),
//     and while open the files are looked at every few seconds; a changed one is marked in the browser and Get Latest
//     reads it again. Break Link stops the updates: what came in becomes this design's own.
// A file's version is its text's stamp (stampOf). A design that links to itself is refused.
import { Doc } from '../doc/document.js';
import { Regenerator } from '../doc/regen.js';
import { KernelClient } from '../kernel/client.js';
import { host } from '../io/host.js';
import { OPEN_FILTER, designName } from '../io/designfile.js';
import { samePath } from '../doc/openDocs.js';
import { toast } from '../ui/dom.js';
import { uid, clone } from '../core/events.js';
import { formatValueExpr } from '../motion/values.js';
import { isValidParamName } from '../core/expr.js';

export const POLL_MS = 4000;

/** A short stamp of a file's text (FNV-1a and its length): a changed file has another one. */
export function stampOf(text) {
  const s = String(text ?? '');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${h.toString(16).padStart(8, '0')}-${s.length}`;
}

/** A body id's safe key inside the step's own body ids (`<step>~<key>`). */
export const bodyKey = (src) => String(src).replace(/[^A-Za-z0-9_]/g, '_');

/** The steps that link to other designs (Insert Linked Design, Derive). */
export const linkSteps = (doc) => doc.features.filter((f) => (f.type === 'xref' || f.type === 'derive'));
export const isLinked = (f) => !!f && (f.type === 'xref' || f.type === 'derive') && f.linked !== false;

class HeadlessRegen extends Regenerator {
  // the other design is built, not shown
  async refreshDisplay() {}
}

/** Read a design file by its path (tests set app.xrefReader). -> { path, name, text } */
export async function readDesign(app, path) {
  const f = app.xrefReader ? await app.xrefReader(path) : await host.openPath(path);
  if (!f?.text) throw new Error(`${path} could not be read`);
  return f;
}

/** Ask for a design file (tests set app.xrefPicker). -> { path, name, text } | null */
export async function pickDesign(app) {
  return app.xrefPicker ? app.xrefPicker() : host.openFile({ filters: [OPEN_FILTER] });
}

/**
 * Build another design (its text) and read what it shows: its bodies (each as STEP text with its name and material),
 * its sketches (frame and curves as they stand) and its user parameters (value now). kernel: an engine to build in
 * (tests: the engine's handlers); default a new worker, let go after.
 */
export async function buildSource(app, text, { kernel = null } = {}) {
  const doc = Doc.parse(text);
  const own = !kernel;
  const k = kernel || new KernelClient(app.kernel.url);
  try {
    if (own) await k.call('init', app.kernel.initArgs || {});
    const stub = { doc, kernel: k, prefs: app.prefs || {}, emit() {}, faultText: null };
    const rg = new HeadlessRegen(stub);
    rg.learn = false;
    await rg.run(0);
    const idx = doc.marker - 1;
    let d = await k.call('display', { index: idx, ids: [], quality: 0.3 });
    if (d && d.result && 'transfer' in d) d = d.result;
    const comps = new Map((d.comps || []).map((c) => [c.id, c]));
    const shown = (c) => { for (let x = c, n = 0; x && n < 100; x = comps.get(x)?.parent, n++) if (doc.data.comps?.[x]?.visible === false) return false; return true; };
    const ids = (d.all || []).filter((b) => !b.gone && doc.bodyState(b.id).visible !== false && shown(b.comp)).map((b) => b.id);
    const errors = [...rg.status.values()].filter((s) => s.status === 'error').length;
    const r = ids.length ? await k.call('designBodies', { index: idx, ids }) : { bodies: [] };
    const bodies = r.bodies.map((b) => ({ ...b, name: doc.data.bodies?.[b.src]?.name || b.name, material: doc.materialOf(b.src) || null }));
    // (0.114.0) the components the shown bodies are in, with the ones they are in, parents first: { src, name, parent }
    const compName = (c) => doc.data.comps?.[c.id]?.name || c.name || 'Component';
    const need = [];
    const seen = new Set();
    const want = (cid) => {
      if (!cid || seen.has(cid) || !comps.has(cid)) return;
      seen.add(cid);
      want(comps.get(cid).parent);
      need.push(cid);
    };
    for (const b of bodies) want(b.comp);
    const tree = need.map((cid) => { const c = comps.get(cid); return { src: cid, name: compName(c) + (c.link && c.n > 1 ? `:${c.n}` : ''), parent: c.parent && seen.has(c.parent) ? c.parent : null }; });
    const sketches = doc.features.filter((f, i) => f.type === 'sketch' && i < doc.marker && !f.suppressed && rg.sketches.get(f.id)?.frame && !rg.dropped.has(f.id))
      .map((f) => ({ src: f.id, name: f.name, frame: rg.sketches.get(f.id).frame, sk: clone(f.sk) }));
    const params = Object.entries(doc.data.params || {}).filter(([, p]) => p.user)
      .map(([name, p]) => ({ name, kind: p.kind, value: doc.paramValue(name), comment: p.comment || '' })).filter((p) => Number.isFinite(p.value));
    return { name: doc.name, bodies, sketches, params, errors, comps: tree };
  } finally {
    if (own) { try { k.worker?.terminate(); } catch { /* gone */ } }
  }
}

/** A derived sketch's data: its curves where they stand, its dimensions dropped (they were the other design's). */
function derivedSketch(s) {
  const sk = clone(s.sk);
  sk.dims = [];
  sk.proj = [];
  if (Array.isArray(sk.cons)) sk.cons = sk.cons.filter((c) => !c.param && !c.dim);
  return sk;
}

/** The body records a step keeps: key, name, source id, asset key (and the component it is in there). */
export function bodyRecords(doc, list) {
  return list.map((b) => ({ key: bodyKey(b.src), name: b.name, src: b.src, asset: doc.putAsset(b.data), ...(b.comp ? { comp: b.comp } : {}) }));
}

/**
 * (0.114.0) A linked design's component tree kept on its step: { src (its id there), name, parent, n } with n the
 * number of its component here (`<step>#<n>`), kept for a component that comes again (Get Latest), so joints and
 * groups on it hold.
 */
export function linkTree(f, src) {
  const old = new Map((f.tree || []).map((t) => [t.src, t.n]));
  let next = Math.max(0, ...old.values());
  const tree = (src.comps || []).map((c) => ({ src: c.src, name: c.name, parent: c.parent, n: old.get(c.src) ?? ++next }));
  if (tree.length) f.tree = tree; else delete f.tree;
}

/** Names and materials of the bodies a step brings in (the first time each comes, or when renamed there). */
function nameBodies(doc, f, list, old = []) {
  for (const b of list) {
    const id = `${f.id}~${bodyKey(b.src)}`;
    const st = doc.bodyState(id);
    const was = old.find((o) => o.src === b.src);
    if (!st.name || (was && st.name === was.name)) st.name = b.name;
    if (b.material && !st.material) st.material = b.material;
  }
}

function freeParamName(doc, want) {
  let n = isValidParamName(want) ? want : `p_${want.replace(/[^A-Za-z0-9_]/g, '_')}`;
  for (let k = 1; doc.param(n); k++) n = `${want}_${k}`;
  return n;
}

// ------------------------------------------------------------------ Insert Linked Design
/** Insert a design as a linked component (one undo step), then Move/Copy opens on it. -> the step's id | null. */
export async function insertDesign(app, { path = null, move = true } = {}) {
  if (app.mode !== 'model') { toast('Finish the sketch first, then insert the design', 'info'); return null; }
  let file;
  try { file = path ? await readDesign(app, path) : await pickDesign(app); } catch (e) { toast(`Could not read the design: ${e.message || e}`, 'error'); return null; }
  if (!file) return null;
  if (file.path && app.doc.path && samePath(file.path, app.doc.path)) { toast('A design cannot be inserted into itself', 'error'); return null; }
  const fileName = designName(file.name || file.path || 'Design');
  toast(`Reading ${fileName}…`, 'info', 2000);
  let src;
  try { src = await buildSource(app, file.text); } catch (e) { toast(`Could not build ${fileName}: ${e.message || e}`, 'error'); return null; }
  if (!src.bodies.length) { toast(`${fileName} shows no bodies to insert`, 'warn'); return null; }
  if (app.command) await app.cancelCommand();
  const fid = uid('xref');
  await app.commit(`Insert ${fileName}`, (doc) => {
    const f = { id: fid, type: 'xref', name: doc.nextName('Linked'), fileName, compName: app.uniqueCompName ? app.uniqueCompName(fileName) : fileName, path: file.path || null, stamp: stampOf(file.text), linked: true };
    f.bodies = bodyRecords(doc, src.bodies);
    linkTree(f, src);
    doc.addFeature(f);
    nameBodies(doc, f, src.bodies);
  }, app.doc.marker);
  const comp = `${fid}#0`;
  if (!app.compById(comp)) { toast(`${fileName} could not be inserted: see the timeline`, 'error'); return fid; }
  toast(`Inserted ${fileName}, linked: it updates when that design changes. Move it where it goes (OK), or Esc to leave it at the origin`, 'ok', 4500);
  const items = [{ kind: 'comp', comp, key: `comp:${comp}` }];
  if (move) await app.runWith('move', items); else app.setSelection(items);
  return fid;
}

// ------------------------------------------------------------------ Derive
/**
 * Derive from a design read already (src from buildSource): the bodies, sketches and parameters picked (by source id /
 * name) brought in linked. -> the step's id.
 */
export async function applyDerive(app, file, src, picks, { editing = null } = {}) {
  const fileName = designName(file.name || file.path || 'Design');
  const want = { bodies: picks.bodies || [], sketches: picks.sketches || [], params: picks.params || [] };
  if (!want.bodies.length && !want.sketches.length && !want.params.length) throw new Error('Pick at least one body, sketch or parameter to derive');
  const fid = editing?.id || uid('derive');
  await app.commit(editing ? `Edit ${editing.name}` : `Derive from ${fileName}`, (doc) => {
    let f = editing ? doc.feature(fid) : null;
    if (!f) {
      f = { id: fid, type: 'derive', name: doc.nextName('Derive'), fileName, path: file.path || null, linked: true };
      doc.addFeature(f);
    }
    Object.assign(f, { fileName, path: file.path || f.path || null, stamp: stampOf(file.text), picks: want });
    writeDerived(doc, f, src);
  }, editing ? app.doc.featureIndex(fid) : app.doc.marker);
  return fid;
}

/** Bring a Derive step's picks up to date with its design (src): bodies, its sketch steps and its parameters. */
function writeDerived(doc, f, src) {
  const old = f.bodies || [];
  const bodies = src.bodies.filter((b) => f.picks.bodies.includes(b.src));
  f.bodies = bodyRecords(doc, bodies);
  nameBodies(doc, f, bodies, old);
  const missing = [];
  // sketches: one sketch step each, right after the Derive step (kept and updated; one no longer picked goes)
  const at = doc.featureIndex(f.id);
  for (const s of doc.features.filter((x) => x.type === 'sketch' && x.derived?.from === f.id)) {
    if (!f.picks.sketches.includes(s.derived.src)) doc.removeFeature(s.id);
  }
  let k = 0;
  for (const want of f.picks.sketches) {
    const s = src.sketches.find((x) => x.src === want);
    const have = doc.features.find((x) => x.type === 'sketch' && x.derived?.from === f.id && x.derived.src === want);
    if (!s) { if (!have) missing.push('a sketch'); continue; }
    if (have) { have.sk = derivedSketch(s); have.plane = { kind: 'frame', frame: s.frame }; continue; }
    doc.addFeature({ id: uid('sketch'), type: 'sketch', name: doc.nextName(`${s.name} (derived)`.replace(/\s+/g, '')), plane: { kind: 'frame', frame: s.frame }, sk: derivedSketch(s), derived: { from: f.id, src: want }, comp: f.comp ?? null }, at + 1 + k++);
  }
  // parameters: a user parameter each (its value there), named as there unless that name is taken
  f.paramNames ||= {};
  for (const [srcName, mine] of Object.entries(f.paramNames)) if (!f.picks.params.includes(srcName) && doc.param(mine)) { doc.deleteParam(mine); delete f.paramNames[srcName]; }
  for (const want of f.picks.params) {
    const p = src.params.find((x) => x.name === want);
    if (!p) { missing.push(`parameter ${want}`); continue; }
    let mine = f.paramNames[want];
    if (!mine || !doc.param(mine)) { mine = freeParamName(doc, want); f.paramNames[want] = mine; doc.data.params[mine] = { expr: '0', kind: p.kind, owner: f.id, comment: '', user: true }; }
    Object.assign(doc.data.params[mine], { expr: formatValueExpr(p.value, p.kind), kind: p.kind, owner: f.id, comment: `From ${f.fileName}${p.comment ? `: ${p.comment}` : ''}`, user: true, derived: f.id });
  }
  doc._paramCache = null;
  f.missing = missing.length ? missing : undefined;
}

// ------------------------------------------------------------------ updates
/** Is this linked step's file changed since it was read? (true / false; null: it cannot be read now) */
async function changed(app, f) {
  if (!isLinked(f) || !f.path) return false;
  try { const file = await readDesign(app, f.path); return stampOf(file.text) !== f.stamp ? file : false; } catch { return null; }
}

/**
 * Get Latest: each linked step (ids; default every one) whose file changed is read again, all in one undo step.
 * force: read it again even when its stamp is the same. -> { updated: [names], missing: [names] }.
 */
export async function getLatest(app, { ids = null, force = false, quiet = false } = {}) {
  const doc = app.doc;
  const steps = linkSteps(doc).filter((f) => isLinked(f) && (!ids || ids.includes(f.id)));
  const reads = [];
  const missing = [];
  for (const f of steps) {
    if (!f.path) { missing.push(f.fileName || f.name); continue; }
    let file;
    try { file = await readDesign(app, f.path); } catch { missing.push(f.fileName || f.name); continue; }
    if (!force && stampOf(file.text) === f.stamp) continue;
    let src;
    try { src = await buildSource(app, file.text); } catch (e) { missing.push(`${f.fileName} (${e.message || e})`); continue; }
    reads.push({ f, file, src });
  }
  if (!reads.length) {
    app._xrefChanged?.clear();
    if (!quiet) toast(missing.length ? `Could not read ${missing.join(', ')}: what is in the design stays as it was` : 'Every linked design is up to date', missing.length ? 'warn' : 'info', 4000);
    app.emit('xrefStatus');
    return { updated: [], missing };
  }
  const first = Math.min(...reads.map((r) => doc.featureIndex(r.f.id)));
  await app.commit('Get Latest', (d) => {
    for (const { f: f0, file, src } of reads) {
      const f = d.feature(f0.id);
      if (!f) continue;
      f.stamp = stampOf(file.text);
      if (f.type === 'xref') { const old = f.bodies || []; f.bodies = bodyRecords(d, src.bodies); linkTree(f, src); nameBodies(d, f, src.bodies, old); } else writeDerived(d, f, src);
    }
  }, first);
  for (const r of reads) app._xrefChanged?.delete(r.f.id);
  const names = reads.map((r) => r.f.fileName || r.f.name);
  if (!quiet || names.length) toast(`Updated from ${names.join(', ')}${missing.length ? `; could not read ${missing.join(', ')}` : ''}`, missing.length ? 'warn' : 'ok', 4000);
  app.emit('xrefStatus');
  return { updated: names, missing };
}

/** Break Link: the step stops following its file; what came in is this design's own (one undo step). */
export async function breakLink(app, id) {
  const f = app.doc.feature(id);
  if (!f || !isLinked(f)) return false;
  await app.commit('Break Link', (d) => { d.feature(id).linked = false; }, app.doc.featureIndex(id));
  app._xrefChanged?.delete(id);
  toast(`${f.fileName || f.name} is this design's own now: it no longer updates from its file`, 'ok', 3500);
  app.emit('xrefStatus');
  return true;
}

/** The linked step a component is (a linked design's component) or null. */
export function xrefOfComp(app, comp) {
  const m = /^(.+)#0$/.exec(String(comp || ''));
  const f = m && app.doc.feature(m[1]);
  return f && f.type === 'xref' ? f : null;
}

// ------------------------------------------------------------------ watching the files
/** Look at the linked files once: changed ones are marked (app._xrefChanged) and said once. */
export async function checkLinks(app, { update = false } = {}) {
  const doc = app.doc;
  const steps = linkSteps(doc).filter(isLinked);
  if (!steps.length) return [];
  const now = [];
  for (const f of steps) { const c = await changed(app, f); if (c) now.push(f); }
  if (app.doc !== doc) return [];
  if (update && now.length) { await getLatest(app, { ids: now.map((f) => f.id), quiet: true }); return now.map((f) => f.id); }
  app._xrefChanged ||= new Set();
  const fresh = now.filter((f) => !app._xrefChanged.has(f.id));
  for (const f of now) app._xrefChanged.add(f.id);
  if (fresh.length) {
    toast(`${fresh.map((f) => f.fileName || f.name).join(', ')} changed: Get Latest (INSERT, or right-click it in the browser) brings the change in`, 'info', 6000);
    app.emit('xrefStatus');
  }
  return now.map((f) => f.id);
}

/** Watch the linked files: on open (changed ones are read again) and every POLL_MS while the design is open. */
export function watchLinks(app) {
  app._xrefChanged = new Set();
  app.on('docLoaded', () => {
    app._xrefChanged = new Set();
    // a design opened (or shown again): its changed links are brought up to date at once, as one undo step
    setTimeout(() => { if (linkSteps(app.doc).some(isLinked)) checkLinks(app, { update: true }).catch(() => {}); }, 300);
  });
  let busy = false;
  const tick = async () => {
    if (busy || !host.isDesktop && !app.xrefReader) return;
    if (!linkSteps(app.doc).some(isLinked) || app.command || app.mode !== 'model') return;
    busy = true;
    try { await checkLinks(app); } catch { /* the next look */ } finally { busy = false; }
  };
  app._xrefTimer = setInterval(tick, POLL_MS);
  app.checkLinksNow = tick;
}
