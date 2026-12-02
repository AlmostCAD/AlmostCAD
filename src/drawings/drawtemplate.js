// Drawing templates (0.35.0): your own sheet - its size, its Document Settings, its title block (the layout of your own
// too, titleblock.js), the names that go in it every time (Drawn, Checked, Approved...), the views a new drawing
// starts with and the notes that are on every sheet (general notes) - saved from a drawing and used by New Drawing.
// Pure (no DOM): the template's data from a drawing, and a new drawing's parts from the template.
//
// A template's data (kind 'drawing', src/io/templates.js):
//   { size: 'B', orient?: 'portrait' (0.64.0: a sheet standing on end; none = landscape),
//     style: { dim, denom, angDecimals, scaleForm, angle, partsDenom, labels? }, titleBlock: layout | null,
//     title: { approved, checked, drawn, code, rev, company?, logo? }, custom: { 'PO NUMBER': '' }, heading: '',
//     views: { orient, top, side, iso, style, parts }, notes: [{ at, text, size, align, color, ... }] }
// Text in it may hold [Field] fill-ins (src/io/templates.js fieldsOf): asked for when the template is used; [Project]
// and [Title] come from New Drawing's own boxes, [Date] fills itself.
import { SHEET_SIZES, DEFAULT_STYLE, did, today, sheetDims } from './model.js';
import { checkLayout, customFields } from './titleblock.js';
import { fieldsOf, fillFields, autoValue } from '../io/templates.js';

export const TITLE_KEEP = ['approved', 'checked', 'drawn', 'code', 'rev'];
// (0.65.0) and a shop drawing's label style (ductlabels.js LABEL_STYLE)
const STYLE_KEYS = ['dim', 'denom', 'angDecimals', 'scaleForm', 'angle', 'partsDenom', 'labels'];
const NOTE_KEYS = ['at', 'text', 'size', 'align', 'color', 'bold', 'box', 'angle', 'width'];

const side = (v) => (v.side === 'top' || v.side === 'bottom' ? 'top' : v.side === 'right' || v.side === 'left' ? 'side' : String(v.side || '').startsWith('iso') ? 'iso' : null);

/**
 * A template's data from a drawing and its open sheet. o: { notes (keep the sheet's own text: not on a view, no leader),
 * brand: { company, logo } (put the logo and company name in the template; else the drawing uses yours) }.
 */
export function templateFromDrawing(dw, sheet, o = {}) {
  const t = { ...(dw.title || {}), ...(sheet?.title || {}) };
  const title = {};
  for (const k of TITLE_KEEP) if (typeof t[k] === 'string' && t[k].trim()) title[k] = t[k];
  if (o.brand) {
    if (o.brand.company) title.company = String(o.brand.company);
    if (o.brand.logo) title.logo = String(o.brand.logo);
  }
  const layout = dw.titleBlock ? checkLayout(dw.titleBlock) : null;
  const custom = {};
  for (const f of customFields(layout)) custom[f] = String(t.custom?.[f] ?? '');
  const views = sheet?.views || [];
  const base = views.find((v) => v.type === 'base');
  const sides = new Set(views.filter((v) => v.type === 'projected' && v.parent === base?.id).map(side));
  const style = {};
  for (const k of STYLE_KEYS) if (dw.style?.[k] !== undefined) style[k] = dw.style[k];
  return {
    size: SHEET_SIZES[dw.size] ? dw.size : 'B',
    ...(dw.orient === 'portrait' ? { orient: 'portrait' } : {}),
    style,
    titleBlock: layout,
    title,
    custom,
    heading: o.heading ?? '',
    views: {
      orient: base?.orient || 'front', top: base ? sides.has('top') : true, side: base ? sides.has('side') : true, iso: base ? sides.has('iso') : true,
      style: base?.style === 'visible' ? 'visible' : 'hidden', parts: !!sheet?.tables?.some((x) => x.kind === 'parts'),
    },
    notes: o.notes ? (sheet?.notes || []).filter((n) => !n.view && !n.leader && Array.isArray(n.at) && typeof n.text === 'string').map((n) => {
      const out = {};
      for (const k of NOTE_KEYS) if (n[k] !== undefined) out[k] = JSON.parse(JSON.stringify(n[k]));
      return out;
    }) : [],
  };
}

/** The fill-ins a template asks for when used, besides Project and Title (New Drawing's own) - each once, in order. */
export function templateFields(data) {
  const out = [];
  // (one box for [Customer] in a note and a CUSTOMER field: the same word whatever its capitals)
  const add = (f) => { if (!out.some((x) => x.toLowerCase() === f.toLowerCase()) && !/^(project|title)$/i.test(f)) out.push(f); };
  for (const f of customFields(data?.titleBlock)) add(f);
  for (const v of Object.values(data?.title || {})) if (typeof v === 'string' && !v.startsWith('data:')) fieldsOf(v).forEach(add);
  fieldsOf(data?.heading).forEach(add);
  for (const n of data?.notes || []) fieldsOf(n.text).forEach(add);
  return out;
}

/** What a fill-in starts with in New Drawing: a field of your own its saved value, [Date] today's date... */
export const fieldDefault = (data, f) => (Object.prototype.hasOwnProperty.call(data?.custom || {}, f) ? data.custom[f] : '') || autoValue(f);

/**
 * A new drawing's parts from a template: { size, orient, w, h, style, titleBlock, title (fields to put on the drawing's title,
 * custom included), heading (null: PROJECT TITLE as without a template), notes (new ids), views }. values: the
 * fill-ins ({ Project, Title, 'PO NUMBER': ... }).
 */
export function applyTemplate(data, values0 = {}) {
  const sz = SHEET_SIZES[data?.size] ? data.size : 'B';
  // a value answers its field whatever the capitals ([customer] in a note, CUSTOMER in the title block)
  const values = { ...values0 };
  const texts = [...Object.values(data?.title || {}), data?.heading, ...(data?.notes || []).map((n) => n.text)].filter((t) => typeof t === 'string');
  for (const f of [...texts.flatMap((t) => fieldsOf(t)), ...customFields(data?.titleBlock)]) {
    if (Object.prototype.hasOwnProperty.call(values, f)) continue;
    const k = Object.keys(values0).find((x) => x.toLowerCase() === f.toLowerCase());
    if (k) values[f] = values0[k];
  }
  // [Project] and [Title] are New Drawing's own boxes: filled even when left empty (never printed as [Project])
  const own = (s) => (!/\[(project|title)\]/i.test(s) ? s : String(s).replace(/\[(project|title)\]/gi, (m, k) => { const key = Object.keys(values).find((x) => x.toLowerCase() === k.toLowerCase()); return key ? String(values[key] ?? '') : ''; }).replace(/ {2,}/g, ' ').trim());
  const fill = (s) => own(fillFields(s, values));
  const title = {};
  for (const [k, v] of Object.entries(data?.title || {})) if (typeof v === 'string') title[k] = k === 'logo' ? v : fill(v);
  const layout = data?.titleBlock ? checkLayout(data.titleBlock) : null;
  const custom = {};
  for (const f of customFields(layout)) custom[f] = String(values[f] ?? data?.custom?.[f] ?? '');
  if (Object.keys(custom).length) title.custom = custom;
  if (!title.date) title.date = today();
  const style = { ...DEFAULT_STYLE };
  for (const k of STYLE_KEYS) if (data?.style?.[k] !== undefined) style[k] = data.style[k];
  const heading = typeof data?.heading === 'string' && data.heading.trim() ? fill(data.heading) : null;
  const orient = data?.orient === 'portrait' ? 'portrait' : 'landscape';
  const dims = sheetDims(sz, orient);
  return {
    size: sz, orient, w: dims.w, h: dims.h, style, titleBlock: layout, title, heading,
    notes: (data?.notes || []).filter((n) => Array.isArray(n.at) && typeof n.text === 'string').map((n) => ({ ...JSON.parse(JSON.stringify(n)), id: did('n'), text: fill(n.text) })),
    views: { orient: 'front', top: true, side: true, iso: true, style: 'hidden', parts: false, ...(data?.views || {}) },
  };
}
