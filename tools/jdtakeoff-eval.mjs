#!/usr/bin/env node
// The takeoff engine's eval (0.32.0): read a drawing set with the engine as it is now and score each plan view
// against the takeoff the user left after correcting it - the EDIT COST (src/takeoff/evalscore.js): the corrections
// still needed, by kind and reason. A release gate: the cost must not go up on the frozen set.
//
//   node tools/jdtakeoff-eval.mjs --set "<set>.pdf" --corrected "<takeoff> engine corrections.json" [...]
//       [--corrected-dir <folder>] [--view "<sheet> <view title>"] [--ignore <kind> ...] [--baseline <file.json>] [--save-baseline <file.json>] [--out <report.json>]
//
// --corrected: an "engine corrections.json" TAKEOFF exported (CHECK > Engine Corrections; its `corrected` is the
//   answer key, its `takeoff` names the view) or a takeoff .json saved from TAKEOFF (the design shape, with
//   `engine_read`). --corrected-dir: every such file in a folder. A view is matched by name ("<sheet> <view title>").
// --baseline: an earlier report to compare with (per view: cost up / down); --save-baseline writes this run as one.
// Prints one line per view and exits 1 when the cost went up against the baseline. The real job never goes in the
// repo: keep the set, the corrections and the reports outside it (takeoff-ref/).
import fs from 'node:fs';
import path from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readSet } from '../src/jdtakeoff/engine/index.js';
import { designTakeoff, forJdcad } from '../src/jdtakeoff/engine/exports.js';
import { normalizeJob } from '../src/takeoff/job.js';
import { solveHeights } from '../src/takeoff/elevate.js';
import { tidyAuto } from '../src/takeoff/edit.js';
import { openNet } from '../src/takeoff/netCheck.js';
import { editCost, costWords } from '../src/takeoff/evalscore.js';

const args = process.argv.slice(2);
const opt = (name, many = false) => {
  const out = [];
  for (let i = 0; i < args.length; i++) if (args[i] === name && i + 1 < args.length) out.push(args[++i]);
  return many ? out : out[0];
};
const set = opt('--set');
const files = opt('--corrected', true);
const dir = opt('--corrected-dir');
const baselineFile = opt('--baseline');
const saveBaseline = opt('--save-baseline');
const outFile = opt('--out');
const viewName = opt('--view'); // the plan view every corrected file is of, when its own name does not say
const skip = opt('--ignore', true); // correction kinds the key cannot judge, e.g. --ignore height
if (!set || (!files.length && !dir)) {
  console.error('usage: node tools/jdtakeoff-eval.mjs --set <set.pdf> --corrected <engine corrections.json> [--corrected-dir <folder>] [--baseline <report.json>] [--save-baseline <report.json>] [--out <report.json>]');
  process.exit(2);
}
const STD = JSON.parse(fs.readFileSync(new URL('../src/takeoff/standards.json', import.meta.url), 'utf8'));
const asJob = (o) => { const j = normalizeJob(o, { standards: STD }); tidyAuto(j); openNet(j); return solveHeights(j, { standards: STD }).job; };

/** The corrected takeoffs: [{ file, view, corrected (JOB), readWas (JOB | null), loggedCost }] */
function loadCorrected(paths) {
  const out = [];
  for (const file of paths) {
    let o;
    try { o = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.warn(`skipped ${file}: ${e.message}`); continue; }
    if (o.format === 'almostcad-engine-corrections' && o.corrected) {
      out.push({ file, view: String(o.corrected.name || o.takeoff || ''), corrected: o.corrected, readWas: o.read || null, logged: o.items?.length ?? null });
    } else if (o.runs && (o.job || o.name)) {
      const corrected = asJob(o);
      out.push({ file, view: corrected.name, corrected, readWas: o.engine_read ? o.engine_read : null, logged: null });
    } else console.warn(`skipped ${file}: not a corrections file or a takeoff`);
  }
  return out;
}
const list = [...files];
if (dir) for (const f of fs.readdirSync(dir)) if (/\.json$/i.test(f)) list.push(path.join(dir, f));
const keys = loadCorrected(list);
if (!keys.length) { console.error('no corrected takeoffs to score against'); process.exit(2); }

const bytes = new Uint8Array(fs.readFileSync(set));
const t0 = Date.now();
const R = await readSet(bytes, { pdfjs, onProgress: () => {} });
const readS = ((Date.now() - t0) / 1000).toFixed(1);
const baseline = baselineFile && fs.existsSync(baselineFile) ? JSON.parse(fs.readFileSync(baselineFile, 'utf8')) : null;
const report = { set: path.basename(set), engine: R.engine, made: new Date().toISOString(), readSeconds: +readS, views: [] };
let worse = 0;
for (const k of keys) {
  const byName = (name) => R.plans.find((p) => `${p.sheet} ${p.view.title}`.trim() === name.trim()) || R.plans.find((p) => name.includes(p.sheet) && name.includes(p.view.title));
  const plan = byName(k.view) || (viewName ? byName(viewName) : null);
  if (!plan) { console.log(`${k.view}: no such plan view in the set (${R.plans.map((p) => `${p.sheet} ${p.view.title}`).join(' | ')})`); report.views.push({ view: k.view, error: 'no such view' }); continue; }
  // what TAKEOFF itself opens: the design as sent to AlmostCAD (runouts feed their diffusers)
  const fresh = asJob(forJdcad(designTakeoff(R, plan), R.airTypes));
  const score = editCost(fresh, k.corrected, { skip });
  // what the corrected takeoff needed from the engine that read it (the logged corrections) for comparison
  const was = k.readWas ? editCost(asJob(k.readWas), k.corrected, { skip }) : null;
  const base = baseline?.views?.find((v) => v.view === k.view);
  const delta = base && base.score ? score.total - base.score.total : null;
  if (delta != null && delta > 0) worse++;
  report.views.push({ view: k.view, file: path.basename(k.file), score, was: was ? { total: was.total, n: was.n, byKind: was.byKind } : null, baseline: base?.score ? { total: base.score.total, n: base.score.n } : null, delta });
  console.log(`${k.view}: ${costWords(score)}${was ? ` | the engine that read it: ${was.n} (cost ${was.total})` : ''}${delta != null ? ` | vs baseline ${delta > 0 ? '+' : ''}${delta}` : ''}`);
  for (const it of score.items) console.log(`    ${it.kind.padEnd(14)} ${String(it.item).padEnd(10)} ${it.reason.padEnd(30)} ${it.what}`);
}
console.log(`engine ${R.engine}, set read in ${readS} s; ${report.views.length} view(s) scored${baseline ? `, ${worse} worse than the baseline` : ''}`);
await R.close();
if (outFile) fs.writeFileSync(outFile, JSON.stringify(report, null, 1));
if (saveBaseline) fs.writeFileSync(saveBaseline, JSON.stringify(report, null, 1));
process.exit(worse ? 1 : 0);
