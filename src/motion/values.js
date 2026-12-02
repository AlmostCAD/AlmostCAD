// Value helpers shared by the Sliders panel and live jogging.
import { references } from '../core/expr.js';
import { addAsm114Axes } from './axes114.js'; // 0.113.0 c114j

/** Expression text for a number of a parameter kind (inches / degrees / count / scalar). */
export function formatValueExpr(v, kind) {
  const r = Math.round(v * 1e6) / 1e6;
  if (kind === 'length') return `${r} in`;
  if (kind === 'angle') return `${r} deg`;
  if (kind === 'count') return String(Math.max(1, Math.round(v)));
  return String(r);
}

/** True when a parameter's expression refers to other parameters (a slider would overwrite the relation). */
export function isDriven(expr) {
  try { return references(String(expr)).length > 0; } catch { return false; }
}

/** Default slider range for a value: 0 .. 2x (or around it), with a kind-sized step. */
export function defaultRange(v, kind) {
  const step = kind === 'angle' ? 1 : kind === 'count' ? 1 : kind === 'length' ? 1 / 16 : 0.01;
  if (kind === 'count') return { min: 1, max: Math.max(2, Math.ceil(Math.abs(v) * 2)), step };
  if (kind === 'angle') return { min: Math.min(0, v - 90), max: Math.max(180, v + 90), step };
  if (!Number.isFinite(v) || Math.abs(v) < 1e-9) return { min: 0, max: 12, step };
  const a = Math.abs(v);
  return v > 0 ? { min: 0, max: snap(a * 2, step), step } : { min: -snap(a * 2, step), max: 0, step };
}

/** v rounded to the nearest multiple of step (from 0). */
export function snap(v, step) {
  if (!(step > 0)) return v;
  return Math.round(v / step) * step;
}

/** v clamped to [min, max] (either may be null = open). */
export function clamp(v, min, max) {
  let x = v;
  if (Number.isFinite(min)) x = Math.max(min, x);
  if (Number.isFinite(max)) x = Math.min(max, x);
  return x;
}

/**
 * Colour role of a machine axis name (machine convention: X red, Y green, Z blue, the A rotary orange; U V W like
 * X Y Z). Only a letter, or a letter with a number (X2 on a twin gantry), takes a colour; other names stay grey.
 */
export function axisColor(name) {
  const s = String(name || '').trim().toUpperCase();
  if (!/^[A-Z]\d*$/.test(s)) return 'grey';
  return { X: 'red', Y: 'green', Z: 'blue', A: 'orange', U: 'red', V: 'green', W: 'blue' }[s[0]] || 'grey';
}

/**
 * Machine axes of a design in timeline order with their parameter values (NaN when unset or in error), and since #87
 * each joint's motions (a revolute's rotation, a cylindrical's rotation and slide: `joint: true`, `dof` its place in
 * the joint, `comp` the component the joint moves, `label` its name in the joint - Rotation, Slide). active: computed
 * (before the history marker and not suppressed). driven: its position follows other parameters (a slide written as
 * an expression of a handle's angle) — it moves with them and is never jogged on its own; expr: that expression.
 * id: one per axis / motion (a machine axis's is its feature's id).
 */
export function machineAxes(doc) {
  const out = [];
  const v = (n) => (n ? doc.paramValue(n) : NaN);
  doc.features.forEach((f, i) => {
    if (f.type !== 'maxis' && f.type !== 'joint') return;
    const active = i < doc.marker && !f.suppressed;
    if (f.type === 'maxis') {
      const expr = doc.param(f.posParam)?.expr ?? '';
      out.push({
        feature: f, id: f.id, letter: f.letter || f.posParam, param: f.posParam, kind: f.kind === 'rotary' ? 'rotary' : 'linear',
        pos: v(f.posParam), min: v(f.minParam), max: v(f.maxParam), home: v(f.homeParam), homeParam: f.homeParam || null,
        active, bodies: f.bodies || [], driven: isDriven(expr), expr, joint: false,
      });
    } else if (f.type === 'joint') {
      (f.dofs || []).forEach((d, k) => {
        if (!d?.param || !doc.param(d.param)) return;
        const expr = doc.param(d.param).expr ?? '';
        out.push({
          feature: f, id: `${f.id}:${d.key}`, letter: d.param, param: d.param, kind: d.kind === 'rotary' ? 'rotary' : 'linear',
          pos: v(d.param), min: v(d.minParam), max: v(d.maxParam), home: v(d.homeParam), homeParam: d.homeParam || null,
          active, bodies: [], driven: isDriven(expr), expr, joint: true, dof: k, comp: f.comp1 || null, label: d.label,
        });
      });
    }
  });
  return addAsm114Axes(doc, out, { isDriven }); // 0.113.0 c114j: motion links and constraint offsets
}

/** Slider range of an axis: its travel (or a default around the position when the travel is not set). */
export function axisRange(a) {
  const kind = a.kind === 'rotary' ? 'angle' : 'length';
  const step = kind === 'angle' ? 1 : 1 / 16;
  if (Number.isFinite(a.min) && Number.isFinite(a.max) && a.max > a.min) return { min: a.min, max: a.max, step };
  const d = defaultRange(Number.isFinite(a.pos) ? a.pos : 0, kind);
  return kind === 'angle' ? { min: -180, max: 180, step } : { min: Math.min(d.min, -d.max), max: d.max, step };
}
