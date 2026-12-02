// CUT workspace (0.116.0): what the commands and the AI control do, one place for both (the dialogs gather the
// choices, these keep them and write the files).
import { toast } from '../ui/dom.js';
import { host } from '../io/host.js';
import { addParts as addPartRecords, putNest, removeNest, groupsOf, groupKey, snapThickness, nestsOf, partsOf, thicknessesOf, materialOf, stockPrefs, remnantRecord, machineOf, settingsOf, setSettings, stockWords, STOCK } from './doc.js';
import { partGeometry } from './sources.js';
import { nestPlan, nestRecords } from './run.js';
import { sheetProgram, programName, sheetDXF, sheetTitle, reportJob, labelsJob, placedParts } from './output.js';
import { remnantOf } from './nest.js';
import { shapeOf, placePart } from './geom.js';

const ws = (app) => app.cutWs;

/** The thickness a part is cut from: the one asked for, else the design's (snapped to the material's list). */
export function thicknessFor(material, want, designT) {
  const list = thicknessesOf(material);
  if (want !== 'auto' && want !== null && want !== undefined && want !== '') {
    const T = Number(want);
    if (!(T > 0)) throw new Error('Thickness: pick a gauge or thickness');
    return { T, gauge: list.find((x) => Math.abs(x.T - T) < 1e-6)?.gauge ?? null };
  }
  if (!(designT > 0)) throw new Error('Thickness: this part has none in the design (a sketch profile or a DXF outline): pick one');
  // the design's thickness: kept linked (the part follows it when the design changes)
  return { ...snapThickness(material, designT), Tauto: true };
}

/**
 * Add parts: items [{ src, name, qty, material, T ('auto' = the design's), grain, priority }]. Each outline is worked
 * out first (a source that gives none is refused, in words). One undo step. -> the part records.
 */
export async function addParts(app, items, { label = 'Add Parts' } = {}) {
  if (!items.length) throw new Error('Nothing to add: pick sheet metal bodies, plate faces or sketch profiles, or open a DXF file');
  const recs = [];
  for (const it of items) {
    const r = await partGeometry(app, { src: it.src });
    if (r.error) throw new Error(`${it.name || 'A part'}: ${r.error}`);
    const m = materialOf(it.material);
    if (!m) throw new Error(`Material: "${it.material}" is not one of the materials`);
    const th = thicknessFor(m.id, it.T, r.T);
    // a flat pattern cut from its own rule's material keeps following the rule (Mauto)
    recs.push({ ...it, material: m.id, T: th.T, gauge: th.gauge, Tauto: !!th.Tauto, Mauto: it.src?.kind === 'flat' && !!r.M && r.M === m.id });
  }
  let out = [];
  app.editState(label, (doc) => { out = addPartRecords(doc.data, recs); });
  await ws(app)?.refreshGeometry(true);
  return out;
}

/**
 * Nest the design's parts: a nest for each material and thickness (only `keys` when given), with the settings given
 * kept as the design's. One undo step. -> the nest records.
 */
export async function runNest(app, { keys = null, settings = null, onProgress = null, stop = null, keep = true } = {}) {
  const w = ws(app);
  await w.refreshGeometry();
  const data = app.doc.data;
  if (!partsOf(data).length) throw new Error('No parts to nest: add parts first (Add Parts)');
  // 0.115.0 fix: a nest asked for again takes its parts where they are now (a part whose material or thickness changed
  // in the design is nested in its new material and thickness), and a nest left with no parts is taken away
  const groups = groupsOf(data);
  if (keys) {
    const more = new Set(keys);
    for (const n of nestsOf(data)) if (keys.includes(n.key)) for (const id of Object.keys(n.sigs || {})) { const p = partsOf(data).find((x) => x.id === id); if (p) more.add(groupKey(p.material, p.T)); }
    keys = [...more];
  }
  const empty = nestsOf(data).filter((n) => !groups.has(n.key) && (!keys || keys.includes(n.key))).map((n) => n.id);
  const plan = nestPlan(data, app.prefs, (id) => w.geom.get(id), { keys: keys ? keys.filter((k) => groups.has(k)) : null, settings });
  if (plan.none && !empty.length) throw new Error('No parts of that material and thickness');
  const recs = plan.none ? [] : await nestRecords(plan, { onProgress, stop });
  if (!keep) return recs;
  app.editState(recs.length === 1 ? `Nest ${stockWords(recs[0].material, recs[0].T, recs[0].gauge)}` : 'Nest', (doc) => {
    if (settings) setSettings(doc.data, settings);
    for (const id of empty) removeNest(doc.data, id);
    for (const r of recs) putNest(doc.data, r);
  });
  w.preview = null;
  w.current = nestsOf(app.doc.data).find((n) => n.key === recs[0]?.key)?.id || w.current;
  w.picked = [];
  w.refresh();
  app.browser.render();
  return recs;
}

/** The nests asked for (ids; none = all), the design's. */
export function nestsFor(app, ids = null) {
  const all = nestsOf(app.doc.data);
  const out = ids?.length ? all.filter((n) => ids.includes(n.id) || ids.includes(n.key)) : all;
  if (!out.length) throw new Error(all.length ? 'No such nest' : 'Nothing is nested yet: Nest first');
  return out;
}

/** Refuse a nest that is out of date (the programs would not match the design). */
function freshOrThrow(app, n) {
  const why = ws(app).staleOf(n);
  if (why) throw new Error(`The ${stockWords(n.material, n.T, n.gauge)} nest is out of date (${why}): nest it again first`);
}

/**
 * The parts placed on sheet k whose source is gone from the design (or gives no outline now): left out of the
 * program. -> [{ id, name, count, why }]
 */
export function leftOutOf(app, n, k) {
  const w = ws(app);
  const by = new Map();
  for (const q of n.sheets[k]?.placed || []) {
    if (w.geomOf(q.id)) continue;
    const e = by.get(q.id) || { id: q.id, name: w.nameOf(q.id), count: 0, why: w.geom.get(q.id)?.error || (w.part(q.id) ? 'its outline could not be worked out' : 'it was taken off the parts list') };
    e.count++;
    by.set(q.id, e);
  }
  return [...by.values()];
}
/** "Plate (2) left out: the body is no longer in the design" */
export const leftOutWords = (list) => list.map((l) => `${l.name}${l.count > 1 ? ` (${l.count})` : ''} left out: ${String(l.why).replace(/^./, (c) => c.toLowerCase())}`).join('; ');

/**
 * The program text of one sheet (for the Toolpath Check and the AI's look at it). Refused for a nest that is out of
 * date and for a sheet with nothing left to cut; a part whose source is gone is left out and said (`leftOut`).
 */
export function programText(app, n, k, { stale = true } = {}) {
  if (stale) freshOrThrow(app, n);
  const leftOut = leftOutOf(app, n, k);
  const placed = n.sheets[k]?.placed?.length || 0;
  if (placed && leftOut.reduce((t, l) => t + l.count, 0) >= placed) throw new Error(`Sheet ${k + 1} of the ${stockWords(n.material, n.T, n.gauge)} nest has nothing left to cut (${leftOutWords(leftOut)}): nest it again or take it away`);
  const m = machineOf(app.prefs, n.machine);
  return { ...sheetProgram(n, k, ws(app).geomOf, m), leftOut };
}

/**
 * Write each sheet's program (.cnc) into a folder (picked when none is given; in a browser each is downloaded).
 * -> { files: [path], machine }
 */
export async function writePrograms(app, { nests = null, folder = null, overwrite = false, ask = true } = {}) {
  await ws(app).refreshGeometry();
  const list = nestsFor(app, nests);
  for (const n of list) freshOrThrow(app, n);
  const m0 = machineOf(app.prefs, list[0].machine);
  for (const n of list) { const m = machineOf(app.prefs, n.machine); if (!m.post) throw new Error(`The ${m.label} has no post chosen yet: set it up before it writes programs (Cut Machines)`); }
  const out = [];
  const files = [];
  const left = [];
  for (const n of list) n.sheets.forEach((_, k) => {
    const r = programText(app, n, k);
    if (r.leftOut.length) left.push(`Sheet ${k + 1} of ${stockWords(n.material, n.T, n.gauge)}: ${leftOutWords(r.leftOut)}`);
    files.push({ name: programName(app.doc.name, n, k), text: r.text });
  });
  await writeFiles(app, files, { folder, overwrite, ask, title: 'Folder for the cutting programs', out });
  return { files: out, machine: m0.label, ...(left.length ? { leftOut: left } : {}) };
}

/** Each sheet's nest DXF into a folder. -> { files } */
export async function exportDxfs(app, { nests = null, sheets = null, folder = null, overwrite = false, ask = true } = {}) {
  await ws(app).refreshGeometry();
  const list = nestsFor(app, nests);
  const w = ws(app);
  const files = [];
  for (const n of list) n.sheets.forEach((_, k) => { if (!sheets || sheets.includes(k)) files.push({ name: `${sheetTitle(app.doc.name, n, k)}.dxf`, text: sheetDXF(n, k, w.geomOf, w.nameOf) }); });
  const out = [];
  await writeFiles(app, files, { folder, overwrite, ask, title: 'Folder for the nest DXF files', out });
  return { files: out };
}

/** Files into a folder: a desktop picks it (or is given it), a browser downloads each. */
async function writeFiles(app, files, opts) {
  // a file that could not be written is marked so the command says "Export failed: …" (a refusal before is its own words)
  try { await writeFilesNow(app, files, opts); } catch (e) { const x = e instanceof Error ? e : new Error(String(e)); x.exportFailed = true; throw x; }
}
async function writeFilesNow(app, files, { folder, overwrite, ask, title, out }) {
  let dir = folder;
  if (!dir && ask) dir = await host.pickFolder({ title });
  if (!dir) {
    if (!ask || folder) throw new Error('A folder is needed');
    // a browser has no folders: each file is saved on its own
    for (const f of files) { const p = await host.exportFile({ defaultName: f.name, data: f.text, filters: [{ name: f.name.endsWith('.dxf') ? 'DXF (*.dxf)' : 'Cutting program (*.cnc)', extensions: [f.name.split('.').pop()] }] }); if (p) out.push(p); }
    return;
  }
  const sep = /\\/.test(dir) ? '\\' : '/';
  for (const f of files) {
    const path = `${dir.replace(/[\\/]+$/, '')}${sep}${f.name}`;
    const r = await host.writeFile({ path, data: f.text, overwrite });
    out.push(r?.path || path);
  }
}

/** The sheet report's print job (every sheet of the nests asked for). */
export function reportFor(app, { nests = null } = {}) {
  const list = nestsFor(app, nests);
  const w = ws(app);
  return reportJob(list.map((n) => ({ nest: n, sheets: n.sheets.map((_, k) => k) })), {
    docName: app.doc.name, geomOf: w.geomOf, nameOf: w.nameOf, machineLabel: machineOf(app.prefs, list[0].machine).label, staleOf: w.staleOf,
    fmt: (v) => (app.fmtLen ? app.fmtLen(v) : `${v}"`),
  });
}
/** The part labels' print job. */
export function labelsFor(app, { nests = null } = {}) {
  const list = nestsFor(app, nests);
  const w = ws(app);
  return labelsJob(list.map((n) => ({ nest: n, sheets: n.sheets.map((_, k) => k) })), { docName: app.doc.name, nameOf: w.nameOf, qtyOf: (id) => w.part(id)?.qty ?? null });
}

/** Print a job: to a path (the AI) or through the print dialog. -> the path or null. */
export async function printJob(job, { path = null, overwrite = false } = {}) {
  if (path) return (await host.printPdfTo({ ...job, path, overwrite }))?.path || path;
  return host.printPdf(job);
}

/**
 * Keep each nested sheet's offcut in the stock library (offered first next time its material and thickness nests),
 * and take the sheets used off the stock on hand where it is counted. The shop's settings: not an undo step.
 * -> { kept: [records], used: [{ size, count }] }
 */
export function keepRemnants(app, { nests = null, shape = false, minSize = STOCK.remnants.minSize, takeOff = true } = {}) {
  const list = nestsFor(app, nests);
  const w = ws(app);
  const st = stockPrefs(app.prefs);
  const kept = [];
  const usedBy = new Map();
  let n0 = st.remnants.length;
  for (const n of list) {
    n.sheets.forEach((sh, k) => {
      if (sh.stock.kind === 'remnant') usedBy.set(`rem:${sh.stock.remnant || sh.stock.id}`, 1);
      else if (sh.stock.kind === 'sheet') usedBy.set(sh.stock.id, (usedBy.get(sh.stock.id) || 0) + 1);
      const shapes = placedParts(n, k, w.geomOf).map((p) => shapeOf(p));
      const rem = remnantOf(sh, shapes, { gap: n.settings?.gap ?? 0.25, minSize, band: STOCK.remnants.band, shape });
      if (rem) kept.push(remnantRecord({ material: n.material, T: n.T, gauge: n.gauge, rem, from: `${app.doc.name} S${k + 1}`, n: ++n0 }));
    });
  }
  // a remnant cut is used up; a counted size goes down by the sheets cut
  let remnants = st.remnants.filter((r) => !usedBy.has(`rem:${r.id}`));
  remnants = [...remnants, ...kept];
  const library = st.library.map((r) => {
    if (!takeOff || r.onHand === null || !usedBy.has(r.size)) return r;
    const ns = list.filter((n) => (r.material === '*' || r.material === n.material) && (r.T === null || Math.abs(r.T - n.T) < 1e-6));
    if (!ns.length) return r;
    return { ...r, onHand: Math.max(0, r.onHand - usedBy.get(r.size)) };
  });
  app.prefs.cutStock = { library, remnants };
  app.savePrefs();
  app.emit('prefs', app.prefs);
  return { kept, used: [...usedBy].filter(([k]) => !k.startsWith('rem:')).map(([size, count]) => ({ size, count })) };
}

/** Play a sheet's program on the table in SHOP's Toolpath Check. */
export async function toolpathCheck(app, nestId, k) {
  await ws(app).refreshGeometry();
  const n = nestsFor(app, [nestId])[0];
  const sh = n.sheets[k];
  if (!sh) throw new Error(`The nest has sheets 1 to ${n.sheets.length}`);
  const m = machineOf(app.prefs, n.machine);
  let text;
  if (m.post) text = programText(app, n, k).text;
  else if (ws(app).staleOf(n)) freshOrThrow(app, n);
  else {
    // a machine with no post yet: the plasma's dialect plays the path (it is the same path; the file is not written)
    text = sheetProgramForCheck(app, n, k);
    toast(`The ${m.label} has no post yet: the path plays in the plasma's dialect`, 'info', 4000);
  }
  if (app.workspace !== 'shop') await app.setWorkspace('shop');
  const sw = app.shopWs;
  const type = m.id === 'laser' ? 'laser' : 'plasma';
  const id = sw.layout.machines.find((x) => x.type === type && !x.hidden)?.id || sw.layout.machines.find((x) => (x.type === 'plasma' || x.type === 'laser') && !x.hidden)?.id;
  if (!id) throw new Error(`No ${type} table on the shop floor: add one first (SHOP > FLOOR > Add Machine)`);
  // the sheet under the program: a coil goes on past the separation cut (its whole length on the table)
  await sw.openSim('toolpath', id, { file: { name: programName(app.doc.name, n, k), text }, sheet: { x: 0, y: 0, w: sh.stock.w, h: sh.stock.h } });
  return { machine: id };
}
function sheetProgramForCheck(app, n, k) {
  if (leftOutOf(app, n, k).reduce((t, l) => t + l.count, 0) >= (n.sheets[k]?.placed?.length || 1)) return programText(app, n, k).text; // refused in words
  return sheetProgram(n, k, ws(app).geomOf, machineOf(app.prefs, 'plasma')).text;
}

/** The brake's bend sequence of a sheet metal part (SHOP > FORM > BRAKE), its piece picked in the bar. */
export async function bendSequence(app, partId) {
  const p = partsOf(app.doc.data).find((x) => x.id === partId);
  if (!p) throw new Error('That part is no longer in the list');
  if (p.src?.kind !== 'flat') throw new Error(`${p.name} is not a sheet metal part: only a flat pattern has bends`);
  if (app.workspace !== 'shop') await app.setWorkspace('shop');
  const sw = app.shopWs;
  sw.refreshPieces();
  const i = sw.pieces.findIndex((x) => x.id === p.src.body);
  if (i < 0) throw new Error(`${p.name}'s body is not shown in the design (SHOP plays the bodies shown)`);
  sw.setPiece(i);
  await app.runCommand('shop.bend');
  return { piece: sw.pieces[i].name };
}

/** The nest a placed part is on, as the SHOP's Cut the Piece asks: { nest, sheet } for a body, or null. */
export function nestOfBody(app, bodyId) {
  const parts = partsOf(app.doc.data).filter((p) => p.src?.body === bodyId);
  for (const n of nestsOf(app.doc.data)) {
    for (let k = 0; k < n.sheets.length; k++) if (n.sheets[k].placed.some((q) => parts.some((p) => p.id === q.id))) return { nest: n, sheet: k };
  }
  return null;
}

export { settingsOf, placePart };
