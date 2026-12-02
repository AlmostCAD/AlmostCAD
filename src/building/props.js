// What BUILDING says about an element (0.105.0): the rows PROPERTIES shows, the rooms with their outlines and ceilings, the
// levels, and a filtered list. Pure (Node-tested); the API takes the building read.js made (or save.js gave back).
//
//   levelsOf(building) -> [{ id, name, elevationMm, elevationIn }]  low to high
//   listElements(building, { kind, level, real, text, offset = 0, limit = 100 }) -> { total, items: [{ id, kind, ifc, real, name, mark, type, level, levelName }] }
//   propertiesOf(building, id, { fmtLen }) -> { id, kind, kindLabel, real, title, rows: [Row], sets: [{ name, kind: 'properties'|'quantities', rows: [Row] }], notes: [text] } | null
//       Row = { key, label, text, value?, unit? }   text is always there (lengths through fmtLen(inches), default feet and inches
//       to 1/16"); value and unit are there for a number, in the model's units: lengths 'mm', areas 'm2', volumes 'm3'
//   roomsOf(building, { level }) -> [{ id, number, name, level, levelName, floorMm, outline: [{ x, y }] (mm), areaSqM, areaSqFt,
//       ceilingMm, ceilingFrom ('ceiling' 'finish-ceiling-height' 'room-height' 'room-body' 'next-level' 'none'), ceilingNote,
//       ceilingId? }]
//   outlineAreaSqM(outline)
// The rows per kind are the design's section 5: wall (Type, Thickness, Height, Fire rating, Level, Length, Material), door and
// window (Mark, Type, Size, Sill, Host wall, Fire rating), floor and roof (Type, Thickness, Area, Level), ceiling (Height, Area,
// Level), room (Number, Name, Area, Ceiling, Level), stair / column / beam (Type, size, Level), a shape (IFC class, Name, Type,
// Tag, Level, why it is a shape). Every one also lists its property sets and quantities under `sets`.
// Not guessed: a row the file does not state is left out, never filled with a default.
import { formatLength } from '../core/units.js';
import { ratingWords } from '../takeoff/ratedwalls.js';
import { KIND_LABEL, KIND_SINGULAR, MM_PER_IN } from './read.js';

const SQFT_PER_SQM = 10.763910416709722;
export const outlineAreaSqM = (o) => {
  let s = 0;
  for (let i = 0; i < (o?.length || 0); i++) { const p = o[i], q = o[(i + 1) % o.length]; s += p.x * q.y - q.x * p.y; }
  return Math.abs(s / 2) / 1e6;
};
// PROPERTIES words: Revit's "Family:Type" split in two rows, an IFC key written as words ("IsExternal" -> "Is external"), a
// property set's head in capitals with its Pset_ / Qto_ prefix dropped ("Pset_WallCommon" -> "WALL COMMON").
export const splitType = (t) => {
  const s = String(t || '');
  const i = s.indexOf(':');
  return i > 0 && i < s.length - 1 ? { family: s.slice(0, i), type: s.slice(i + 1) } : { family: '', type: s };
};
export const keyWords = (key) => {
  const k = String(key ?? '').replace(/^(?:Pset|Qto)_/, '').replace(/_+/g, ' ');
  const w = k.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').trim().split(/\s+/).filter(Boolean);
  return w.map((x, i) => (i > 0 && /^[A-Z][a-z]+$/.test(x) ? x.toLowerCase() : x)).join(' ');
};
export const setHead = (name) => keyWords(name).toUpperCase();
const defaultFmt = (inches) => formatLength(inches, { format: 'architectural', denom: 16 });

export function levelsOf(b) { return b.levels.map((l) => ({ id: l.id, name: l.name, elevationMm: l.elevationMm, elevationIn: l.elevationMm / MM_PER_IN })); }
const levelName = (b, id) => b.levels.find((l) => l.id === id)?.name || '';

export function listElements(b, { kind = null, level = null, real = null, text = '', offset = 0, limit = 100 } = {}) {
  const q = String(text || '').trim().toLowerCase();
  const out = [];
  for (const id of b.order) {
    const n = b.info[id];
    if (kind && n.kind !== kind) continue;
    if (level && n.level !== level) continue;
    if (real !== null && n.real !== real) continue;
    if (q && ![n.name, n.mark, n.type, n.tag, n.ifc, n.number, n.roomName].some((s) => String(s || '').toLowerCase().includes(q))) continue;
    out.push({ id, kind: n.kind, ifc: n.ifc, real: n.real, name: n.name, mark: n.mark, type: n.type, level: n.level, levelName: levelName(b, n.level) });
  }
  return { total: out.length, items: out.slice(offset, offset + limit) };
}

export function propertiesOf(b, id, { fmtLen = defaultFmt } = {}) {
  const n = b.info[id];
  if (!n) return null;
  const rec = b.elements[id];
  const rows = [];
  const len = (key, label, mm) => { if (Number.isFinite(mm)) rows.push({ key, label, value: Math.round(mm * 1000) / 1000, unit: 'mm', text: fmtLen(mm / MM_PER_IN) }); };
  const txt = (key, label, text) => { if (text !== undefined && text !== null && String(text) !== '') rows.push({ key, label, text: String(text) }); };
  const area = (key, label, sqm) => { if (sqm > 0) rows.push({ key, label, value: Math.round(sqm * 1e4) / 1e4, unit: 'm2', text: `${Math.round(sqm * SQFT_PER_SQM).toLocaleString('en-US')} sq ft` }); };
  const fire = () => { if (n.fire) txt('fire', 'Fire rating', n.fire.rated === false ? 'None' : (n.fire.known ? ratingWords(n.fire) : n.fire.text)); };
  const lv = () => txt('level', 'Level', levelName(b, n.level));
  const typeText = n.type || rec?.wallType || '';
  // the family and the type are shown apart
  const fam = (t) => { const x = splitType(t); txt('family', 'Family', x.family); txt('type', 'Type', x.type); };
  // a mark the file gave (a .rvt model's Mark, in its Identity Data set) is a Mark; when there is none the reading step keeps the IFC Tag
  // and a Tag is not called a Mark
  const markLabel = () => (n.mark && n.tag && n.mark === n.tag ? 'Tag' : 'Mark');
  const mark = () => { if (n.mark && n.mark !== n.name && n.mark !== n.number) txt('mark', markLabel(), n.mark); };
  if (!n.real) {
    txt('ifc', 'IFC class', n.ifc); txt('name', 'Name', n.name); fam(n.type); txt('tag', 'Tag', n.tag); lv(); txt('why', 'Why it is a shape', n.why);
    fire();
  } else switch (rec?.kind) {
    case 'wall': {
      fam(typeText); mark(); len('thickness', 'Thickness', rec.thickness); len('height', 'Height', rec.height); fire(); lv();
      len('length', 'Length', Math.hypot(rec.end.x - rec.start.x, rec.end.y - rec.start.y)); txt('material', 'Material', n.material);
      break;
    }
    case 'opening': {
      txt('mark', markLabel(), n.mark); fam(n.type);
      if (rec.width > 0 && rec.height > 0) rows.push({ key: 'size', label: 'Size', text: `${fmtLen(rec.width / MM_PER_IN)} x ${fmtLen(rec.height / MM_PER_IN)}`, value: [Math.round(rec.width * 10) / 10, Math.round(rec.height * 10) / 10], unit: 'mm' });
      len('sill', 'Sill', n.sillMm ?? 0);
      if (n.hostId) { const h = b.info[n.hostId]; txt('host', 'Host wall', h ? [splitType(h.type).type || 'Wall', h.mark || (h.name || '').split(':').pop()].filter(Boolean).join(' · ') : n.hostId); }
      fire(); lv();
      break;
    }
    case 'slab': {
      fam(typeText); mark(); len('thickness', 'Thickness', rec.thickness); area('area', 'Area', outlineAreaSqM(rec.outline)); lv();
      break;
    }
    case 'ceiling': {
      mark(); len('height', 'Height', rec.heightMm); area('area', 'Area', outlineAreaSqM(rec.outline)); lv(); fam(typeText);
      break;
    }
    case 'room': {
      txt('number', 'Number', rec.number); txt('name', 'Name', rec.name); area('area', 'Area', rec.areaSqM);
      if (Number.isFinite(n.ceilingMm)) rows.push({ key: 'ceiling', label: 'Ceiling', value: n.ceilingMm, unit: 'mm', text: `${fmtLen(n.ceilingMm / MM_PER_IN)} (${n.ceilingNote})`, from: n.ceilingFrom });
      else txt('ceiling', 'Ceiling', n.ceilingNote);
      lv();
      break;
    }
    case 'column': {
      fam(typeText); mark();
      if (rec.size) rows.push({ key: 'size', label: 'Size', text: `${fmtLen(rec.size.x / MM_PER_IN)} x ${fmtLen(rec.size.y / MM_PER_IN)}`, value: [rec.size.x, rec.size.y], unit: 'mm' });
      lv();
      break;
    }
    case 'beam': { fam(typeText); mark(); txt('section', 'Section', rec.sectionName); lv(); break; }
    case 'grid': { txt('label', 'Grid line', rec.label); break; }
    default: { fam(typeText); mark(); lv(); }
  }
  const sets = [];
  for (const [name, props] of Object.entries(n.psets || {})) sets.push({ name, head: setHead(name), kind: 'properties', rows: Object.entries(props).map(([k, v]) => setRow(k, v, fmtLen)) });
  for (const [name, qs] of Object.entries(n.quantities || {})) sets.push({ name, head: setHead(name), kind: 'quantities', rows: Object.entries(qs).map(([k, v]) => setRow(k, v, fmtLen)) });
  const kindLabel = KIND_SINGULAR[n.kind] || KIND_LABEL[n.kind] || n.kind;
  // head: the PROPERTIES section's head, the kind in capitals (a shape is a SHAPE); title: the full name, its tip and the AI's
  return { id, kind: n.kind, kindLabel, head: (n.real ? kindLabel : 'Shape').toUpperCase(), real: n.real, title: `${kindLabel}${n.mark && n.kind !== 'wall' ? ` ${n.mark}` : (n.name ? `: ${n.name.split(':').pop()}` : '')}`, rows, sets, notes: (n.notes || []).slice() };
}
function setRow(key, v, fmtLen) {
  const row = { key, label: keyWords(key), value: v.value, unit: v.unit, text: '' };
  if (v.unit === 'mm' && typeof v.value === 'number') row.text = fmtLen(v.value / MM_PER_IN);
  else if (v.unit === 'm2') row.text = `${Math.round(v.value * SQFT_PER_SQM).toLocaleString('en-US')} sq ft`;
  else if (v.unit === 'm3') row.text = `${Math.round(v.value * 35.3146667).toLocaleString('en-US')} cu ft`;
  else if (typeof v.value === 'boolean') row.text = v.value ? 'Yes' : 'No';
  else row.text = v.unit ? `${v.value} ${v.unit}` : String(v.value);
  return row;
}

export function roomsOf(b, { level = null } = {}) {
  const out = [];
  for (const id of b.order) {
    const n = b.info[id];
    if (n.kind !== 'room' || !n.real) continue;
    if (level && n.level !== level) continue;
    const rec = b.elements[id];
    const lvl = b.levels.find((l) => l.id === n.level);
    out.push({
      id, number: rec.number, name: rec.name, level: n.level, levelName: lvl?.name || '', floorMm: lvl?.elevationMm ?? 0,
      outline: rec.outline.map((p) => ({ x: p.x, y: p.y })), areaSqM: rec.areaSqM, areaSqFt: Math.round(rec.areaSqM * SQFT_PER_SQM * 100) / 100,
      ceilingMm: n.ceilingMm ?? null, ceilingFrom: n.ceilingFrom || 'none', ceilingNote: n.ceilingNote || '', ...(n.ceilingId ? { ceilingId: n.ceilingId } : {}),
    });
  }
  return out;
}
