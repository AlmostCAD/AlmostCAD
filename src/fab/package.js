// Fab Package (Stage 12): one job folder with everything the shop needs to cut, bend and build the design.
//
//   <Design> - Fab Package/
//     DXF/<part> - <gauge or thickness> <material> - QTY <n>.dxf   plasma DXFs: sheet metal flat patterns and plates,
//                                                                   one per identical part (the bill of materials' groups)
//     Bill of Materials.csv / .pdf
//     Cut List.csv / .pdf                                           when the design has frame members or plates
//     Drawings/<drawing>.pdf                                        every drawing in the design
//     <Design>.step                                                 the visible model
//     Duct Job <number>.json                                        JDuctCAM job, when there are duct fittings
//     Fab Check.pdf                                                 the check, with the package contents
//
// Desktop: written straight into a folder the user picks (never over an older package: a new "(2)" folder instead).
// Browser: one .zip download (PDFs go in as printable .html pages there).
import { host } from '../io/host.js';
import { makeZip } from '../io/zip.js';
import { flatToDXFReport } from '../sheet/flat.js';
import { overkillWords } from '../io/overkill.js';
import { STANDARDS as SHEET_STANDARDS } from '../sheet/rules.js';
import { billOfMaterials, bomCSV, bomHTML } from '../parts/bom.js';
import { groupCutList, cutListCSV, cutListHTML, FRAME_STANDARDS } from '../frames/cutlist.js';
import { buildJob } from '../duct/jductcam.js';
import { drawingPrintJobFor } from '../drawings/commands.js';
import { formatLength } from '../core/units.js';
import { fabCheck, checkedBodies, bodyName, stepNames } from './run.js';
import { fabReportHTML } from './report.js';
import { toast, ask } from '../ui/dom.js';

/**
 * A file or folder name Windows accepts: no \ / : * ? " < > |, no trailing dots or spaces, fractions as 3-8, not one of
 * its device names (CON, NUL, COM1 …: "CON_"), at most 120 characters (a path stays short of Windows' 260).
 */
export function safeName(s, fallback = 'Untitled') {
  let t = String(s ?? '').replace(/(\d)\/(\d)/g, '$1-$2').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/g, '').trim();
  if (t.length > 120) t = t.slice(0, 120).replace(/[. ]+$/g, '').trim();
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i.test(t)) t = t.replace(/^([^.]*)/, '$1_');
  return t || fallback;
}

const frac = (v, denom = 64) => formatLength(v, { format: 'fractional', denom, unit: false });

/**
 * Everything the package holds, built in memory: [{name (relative path), data} | {name, pdf: printJob}], plus the
 * fab check result the report is made from. onStep(text) reports progress.
 */
export async function buildPackage(app, { result = null, onStep = () => {} } = {}) {
  const files = [];
  const docName = app.doc.name || 'Untitled';
  const index = app.doc.marker - 1;
  onStep('Checking the design');
  const res = result && !result.stale ? result : await fabCheck(app);
  if (res.stale) throw new Error('The design changed while the package was being made; try again');

  // ---------------------------------------------------------------- plasma DXFs
  onStep('Flat patterns and plates');
  const bom = await billOfMaterials(app);
  const std = SHEET_STANDARDS.dxf;
  const dxfOpts = { align: true, origin: 'min', units: 'in', bends: std.includeBends, extents: false, notes: std.includeNotes, bendMarks: !!std.etch?.bendMarks };
  const used = new Set();
  const unique = (base) => {
    let n = `${base}.dxf`;
    for (let k = 2; used.has(n.toLowerCase()); k++) n = `${base} (${k}).dxf`;
    used.add(n.toLowerCase());
    return n;
  };
  const dxfNotes = [];
  const cleanNotes = []; // shared edges the clean-up left as drawn (cut twice): told in the report's contents
  for (const row of bom.sections.find((s) => s.key === 'sheet')?.rows || []) {
    const id = row.bodyIds.find((x) => app.vp.bodies.has(x)) || row.bodyIds[0];
    const rec = app.doc.data.flatPatterns?.[app.flatKey ? app.flatKey(id) : id];
    try {
      const fp = await app.kernel.call('flatPattern', { index, bodyId: id, stationary: rec?.stationary || null, mesh: false });
      const gauge = row.detail.split(' · ')[0];
      const out = flatToDXFReport(fp, { ...dxfOpts, mark: std.etch?.partMark ? row.desc : '' });
      files.push({ name: `DXF/${unique(safeName(`${row.desc} - ${gauge} ${row.material} - QTY ${row.qty}`))}`, data: out.text });
      if (out.report.shared.length) cleanNotes.push(`DXF clean-up, ${row.desc}: ${overkillWords(out.report, (v) => `${frac(v)}"`)}`);
    } catch (e) {
      dxfNotes.push(`${row.desc}: no flat pattern (${e.message || e})`);
    }
  }
  // plates: the analysis knows which bodies are cut from plate; frame plates go by the cut list's items
  const { bodies } = await app.kernel.call('fabAnalyze', { index, ids: checkedBodies(app) });
  const plates = new Map(bodies.filter((b) => b.kind === 'plate').map((b) => [b.id, b]));
  const plateGroups = [];
  if (plates.size) {
    const cl = groupCutList(app.cutList || [], { denom: FRAME_STANDARDS.lengthDenom || 16 });
    const done = new Set();
    for (const it of cl.items.filter((x) => x.kind === 'plate')) {
      const id = it.bodyIds.find((x) => plates.has(x));
      if (!id) continue;
      it.bodyIds.forEach((x) => done.add(x));
      plateGroups.push({ label: it.label, qty: it.qty, b: plates.get(id) });
    }
    for (const row of bom.sections.find((s) => s.key === 'other')?.rows || []) {
      const id = row.bodyIds.find((x) => plates.has(x) && !done.has(x));
      if (!id) continue;
      const b = plates.get(id);
      plateGroups.push({ label: `${row.desc} - ${frac(b.T)} plate`, qty: row.qty, b });
    }
  }
  for (const g of plateGroups) {
    const out = flatToDXFReport({ ...g.b.flat, bends: [] }, { ...dxfOpts, mark: std.etch?.partMark ? g.label : '' });
    files.push({ name: `DXF/${unique(safeName(`${g.label} - QTY ${g.qty}`))}`, data: out.text });
    if (out.report.shared.length) cleanNotes.push(`DXF clean-up, ${g.label}: ${overkillWords(out.report, (v) => `${frac(v)}"`)}`);
  }

  // ---------------------------------------------------------------- lists
  onStep('Bill of materials and cut list');
  if (bom.totals.items) {
    files.push({ name: 'Bill of Materials.csv', data: `﻿${bomCSV(bom, { docName })}` });
    files.push({ name: 'Bill of Materials.pdf', pdf: { html: bomHTML(bom, { docName }), landscape: true, pageSize: 'Letter' } });
  }
  const rows = app.cutList?.length ? app.cutList : (bodies.some((b) => b.kind === 'frame' || b.framePlate) ? (await app.refreshCutList?.()) || [] : []);
  if (rows.length) {
    const denom = FRAME_STANDARDS.lengthDenom || 16;
    const cl = groupCutList(rows, { denom });
    const opts = { docName, stick: app.prefs.frameStick ?? FRAME_STANDARDS.stock.stickLength, kerf: app.prefs.frameKerf ?? FRAME_STANDARDS.stock.kerf, denom };
    files.push({ name: 'Cut List.csv', data: `﻿${cutListCSV(cl, opts)}` });
    files.push({ name: 'Cut List.pdf', pdf: { html: cutListHTML(cl, opts), landscape: true, pageSize: 'Letter' } });
  }

  // ---------------------------------------------------------------- drawings, model, duct job
  const drawings = app.doc.data.drawings || [];
  if (drawings.length && app.drawingWs) {
    onStep('Drawings');
    const names = new Set();
    for (const dw of drawings) {
      let n = safeName(dw.name, 'Drawing');
      for (let k = 2; names.has(n.toLowerCase()); k++) n = `${safeName(dw.name, 'Drawing')} (${k})`;
      names.add(n.toLowerCase());
      try {
        files.push({ name: `Drawings/${n}.pdf`, pdf: await drawingPrintJobFor(app, dw) });
      } catch (e) {
        dxfNotes.push(`Drawing ${dw.name}: ${e.message || e}`);
      }
    }
  }
  const ids = checkedBodies(app);
  if (ids.length) {
    onStep('STEP model');
    const step = await app.kernel.call('exportSTEP', { index, ids, names: stepNames(app, ids) });
    files.push({ name: `${safeName(docName)}.step`, data: step.text });
  }
  const { job } = buildJob(app);
  if (job.items.length) files.push({ name: `Duct Job ${safeName(job.job)}.json`, data: `${JSON.stringify(job, null, 2)}\n` });

  // ---------------------------------------------------------------- the report (lists the package)
  const contents = [...files.map((f) => f.name), 'Fab Check.pdf'];
  const html = fabReportHTML(res, { docName, nameOf: (id) => res.names?.get(id) || bodyName(app, id), machines: res.machines, contents: [...contents, ...cleanNotes, ...dxfNotes.map((n) => `(not included) ${n}`)] });
  files.push({ name: 'Fab Check.pdf', pdf: { html, landscape: false, pageSize: 'Letter' } });
  return { files, result: res, notes: dxfNotes };
}

/** Join a folder and a relative path with the folder's own separator. */
function join(folder, rel) {
  const sep = folder.includes('\\') ? '\\' : '/';
  return `${folder.replace(/[\\/]+$/, '')}${sep}${rel.split('/').join(sep)}`;
}

/**
 * Write the package. Desktop: into `folder` (made when missing); `overwrite` replaces files of an older package there.
 * Browser: a single zip download. Returns {folder | zip, written: [paths], bytes}.
 */
export async function writePackage(app, files, { folder = null, overwrite = false, onStep = () => {} } = {}) {
  if (!host.isDesktop || !folder) {
    const entries = files.map((f) => (f.pdf ? { name: f.name.replace(/\.pdf$/i, '.html'), data: f.pdf.html } : f));
    const zip = makeZip(entries);
    const name = `${safeName(app.doc.name)} - Fab Package.zip`;
    await host.exportFile({ defaultName: name, data: zip, filters: [{ name: 'ZIP (*.zip)', extensions: ['zip'] }] });
    return { zip: name, written: entries.map((e) => e.name), bytes: zip.length };
  }
  const written = [];
  let bytes = 0;
  for (const f of files) {
    onStep(`Writing ${f.name}`);
    const path = join(folder, f.name);
    const r = f.pdf ? await host.printPdfTo({ ...f.pdf, path, overwrite }) : await host.writeFile({ path, data: f.data, overwrite });
    written.push(r.path);
    bytes += r.size || 0;
  }
  return { folder, written, bytes };
}

/** A folder for the package next to the others in `base`: "<Design> - Fab Package", then " (2)", " (3)"... */
export async function freshFolder(base, docName) {
  const name = `${safeName(docName)} - Fab Package`;
  for (let k = 1; k < 100; k++) {
    const p = join(base, k === 1 ? name : `${name} (${k})`);
    if (!(await host.fileExists(p))) return p;
  }
  throw new Error('Too many fab packages in that folder');
}

/** The Fab Package command: check, warn about errors, pick the folder, write, show it. */
export async function exportFabPackage(app, { result = null } = {}) {
  let res = result;
  try {
    toast('Checking the design for the fab package…', 'info', 2000);
    res = res && !res.stale ? res : await fabCheck(app);
    if (res.stale) { toast('The design changed — try the fab package again', 'warn'); return null; }
  } catch (e) { toast(`Fab check failed: ${e.message || e}`, 'error', 6000); return null; }
  if (res.summary.errors) {
    const n = res.summary.errors;
    const go = await ask('FAB PACKAGE', `The fab check found ${n} error${n === 1 ? '' : 's'} the shop can't make as drawn. Make the package anyway? The report in the package lists ${n === 1 ? 'it' : 'them'}.`, [
      { key: 'make', label: 'Make Package', primary: true }, { key: 'show', label: 'Show Fab Check' }, { key: 'cancel', label: 'Cancel' },
    ]);
    if (go === 'show') { app.runCommand('fab.check'); return null; }
    if (go !== 'make') return null;
  }
  let folder = null;
  if (host.isDesktop) {
    const base = await host.pickFolder({ title: 'Fab package: choose where the job folder goes', defaultPath: app.prefs.fabPackageDir || undefined });
    if (!base) return null;
    app.prefs.fabPackageDir = base;
    app.savePrefs();
    folder = await freshFolder(base, app.doc.name);
  }
  try {
    toast('Making the fab package…', 'info', 2500);
    const pkg = await buildPackage(app, { result: res });
    const out = await writePackage(app, pkg.files, { folder });
    if (out.folder) {
      toast(`Fab package saved: ${out.folder} (${out.written.length} files)`, 'ok', 8000);
      host.showItemInFolder(out.written[out.written.length - 1]).catch(() => {});
    } else {
      toast(`Fab package downloaded: ${out.zip} (${out.written.length} files)`, 'ok', 6000);
    }
    return out;
  } catch (e) {
    toast(`Fab package failed: ${e.message || e}`, 'error', 8000);
    return null;
  }
}
