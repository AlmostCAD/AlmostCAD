// Sheet metal rules: the library (generated from standards.json + the user's saved shop rules), the
// rules stored in a document, the active rule, and evaluation of rule expressions to plain numbers.
// Rule fields are expressions (e.g. "0.0598 in", "thickness", "max(thickness, 0.06 in)") that may use the
// document's parameters plus `thickness` and `bendRadius`.
import STD from './standards.json' with { type: 'json' };
import { evaluate } from '../core/expr.js';
import { uid } from '../core/events.js';
import { thicknessText } from '../drawings/dimtext.js';

export const STANDARDS = STD;
export const RELIEF_SHAPES = [['round', 'Round'], ['rect', 'Rectangular'], ['tear', 'Tear'], ['none', 'None']];
export const CORNER_SHAPES = [['round', 'Round'], ['square', 'Square'], ['none', 'None']];
export const RULE_FIELDS = ['thickness', 'kFactor', 'bendRadius', 'reliefWidth', 'reliefDepth', 'cornerSize', 'miterGap', 'hemGap', 'hemDeduction'];

const fmtIn = (v) => `${thicknessText(v)}"`;

function makeRule(id, name, m, thickness, gauge = null) {
  const t = STD.templates;
  return {
    id, name, material: m.name, gauge, thickness,
    kFactor: String(m.kFactor ?? t.kFactor), bendRadius: m.bendRadius ?? t.bendRadius,
    reliefShape: t.reliefShape, reliefWidth: t.reliefWidth, reliefDepth: t.reliefDepth,
    cornerShape: t.cornerShape, cornerSize: t.cornerSize, miterGap: t.miterGap, hemGap: t.hemGap, hemDeduction: t.hemDeduction ?? '',
    source: 'standard',
  };
}

let _std = null;
/** Rules generated from the standards file (material x gauge / plate thickness). */
export function standardRules() {
  if (_std) return _std;
  const out = [];
  for (const m of STD.materials) {
    for (const [g, th] of m.gauges || []) out.push(makeRule(`${m.id}-${g}`, `${m.name} ${g} ga`, m, `${th} in`, g));
    for (const th of m.plates || []) out.push(makeRule(`${m.id}-${String(th).replace('.', 'p')}`, `${m.name} ${fmtIn(th)}`, m, `${th} in`));
  }
  _std = out;
  return out;
}

/** Library = shop rules saved by the user (prefs.sheetLibrary) first, then the standard ones. */
export function libraryRules(prefs) {
  const user = (prefs?.sheetLibrary || []).map((r) => ({ ...r, source: 'shop' }));
  const ids = new Set(user.map((r) => r.id));
  return [...user, ...standardRules().filter((r) => !ids.has(r.id))];
}

/** Rules stored in the document (created on demand). */
export function docRules(doc) {
  if (!Array.isArray(doc.data.sheetRules)) doc.data.sheetRules = [];
  return doc.data.sheetRules;
}

export function findRule(doc, id, prefs) {
  if (!id) return null;
  return docRules(doc).find((r) => r.id === id) || libraryRules(prefs).find((r) => r.id === id) || null;
}

/** The rule new sheet metal bodies use: the document's active rule, else the shop default, else standard. */
export function activeRuleId(doc, prefs) {
  return doc.data.activeSheetRule || prefs?.sheetRule || STD.defaultRule;
}

/** Make sure a rule lives in the document (copy from the library); returns the document copy. */
export function ensureDocRule(doc, id, prefs) {
  const rules = docRules(doc);
  let r = rules.find((x) => x.id === id);
  if (r) return r;
  const lib = libraryRules(prefs).find((x) => x.id === id);
  if (!lib) return null;
  r = { ...lib, source: 'design', from: lib.id };
  rules.push(r);
  return r;
}

/** New blank rule (copy of another or of the standard template). */
export function newRule(base, name) {
  const t = STD.templates;
  const r = base ? { ...base } : { thickness: '0.0598 in', kFactor: String(t.kFactor), bendRadius: t.bendRadius, reliefShape: t.reliefShape, reliefWidth: t.reliefWidth, reliefDepth: t.reliefDepth, cornerShape: t.cornerShape, cornerSize: t.cornerSize, miterGap: t.miterGap, hemGap: t.hemGap, hemDeduction: t.hemDeduction ?? '', material: 'Galvanized steel' };
  return { ...r, id: uid('rule'), name: name || `${r.name || 'Rule'} copy`, source: 'design' };
}

/** Evaluate one rule expression in the document context plus `thickness` / `bendRadius`. */
export function evalRuleExpr(doc, expr, locals = {}, expect = 'length') {
  const vals = doc?.evalParams ? doc.evalParams() : new Map();
  const r = evaluate(String(expr), {
    expect,
    params: (n) => {
      if (n in locals) return { value: locals[n], dim: 1, angle: false };
      const v = vals.get(n);
      if (!v || v.error) return undefined;
      return { value: v.value, dim: v.dim, angle: v.angle };
    },
  });
  return r.value;
}

/** A rule field left empty (the Hem deduction: blank = the bend math). */
export const blankField = (v) => v === undefined || v === null || String(v).trim() === '';

/**
 * Numeric rule for the kernel: {id, name, T, K, R, reliefShape, reliefW, reliefD, cornerShape, cornerSize, miterGap,
 * hemGap, hemD}. hemD (0.102.0) is the Hem deduction in inches, or null when the field is blank: a flat hem then adds
 * its width less hemD to the flat pattern, a double hem twice that; blank keeps the bend math (K and the Closed Hem Gap).
 */
export function evalRule(doc, rule) {
  if (!rule) throw new Error('No sheet metal rule');
  const T = evalRuleExpr(doc, rule.thickness, {});
  if (!(T > 0)) throw new Error(`Rule "${rule.name}": thickness must be greater than zero`);
  const K = evalRuleExpr(doc, rule.kFactor ?? STD.templates.kFactor, { thickness: T }, 'scalar');
  if (!(K >= 0 && K <= 1)) throw new Error(`Rule "${rule.name}": K-factor must be between 0 and 1`);
  const R = evalRuleExpr(doc, rule.bendRadius ?? 'thickness', { thickness: T });
  if (!(R >= 0)) throw new Error(`Rule "${rule.name}": bend radius can't be negative`);
  const L = { thickness: T, bendRadius: R };
  const len = (k, def) => { const e = rule[k] ?? STD.templates[k] ?? def; return evalRuleExpr(doc, e, L); };
  return {
    id: rule.id, name: rule.name, material: rule.material || '', gauge: rule.gauge || null,
    T, K, R,
    reliefShape: rule.reliefShape || 'round', reliefW: len('reliefWidth', 'thickness'), reliefD: len('reliefDepth', '0.02 in'),
    cornerShape: rule.cornerShape || 'none', cornerSize: len('cornerSize', '4 * thickness'),
    miterGap: len('miterGap', 'thickness'), hemGap: len('hemGap', '0.01 in'),
    hemD: hemDeduction(doc, rule, L),
  };
}

/** The Hem deduction of a rule (inches) or null when it is blank; a fold never takes less than nothing (D < 2 x T). */
function hemDeduction(doc, rule, L) {
  if (blankField(rule.hemDeduction)) return null;
  const D = evalRuleExpr(doc, rule.hemDeduction, L);
  if (!(D >= 0)) throw new Error(`Rule "${rule.name}": hem deduction can't be negative`);
  if (D >= 2 * L.thickness) throw new Error(`Rule "${rule.name}": hem deduction must be less than twice the thickness`);
  return D;
}

/** Validate a rule; returns null or an error message. */
export function checkRule(doc, rule) {
  try { evalRule(doc, rule); return null; } catch (e) { return e.message || String(e); }
}
