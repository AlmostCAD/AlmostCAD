// Issuing a shop drawing's sheets and clouding what changed (0.67.0, the third update of the shop drawing round, part
// two; pure, Node-tested). Issue Set writes a revision line into each issued sheet's DRAWING REVISIONS block and keeps
// what each sheet showed (its pieces' words and where they lie, its air devices' and boxes' words); Cloud Changes and the
// next Issue Set compare a sheet with what it showed when it was last issued and cloud each piece that changed, came or
// went, with a delta holding the revision's number.
//
//   revDate(d) -> '11/03/26' (the way the strip's revision lines are written)
//   nextRevision(drawing) -> '2': one on from the highest revision issued or typed in a sheet's revisions ('1' for the
//       first; a letter goes on to the next letter)
//   revisionLine({ rev, date, desc, by }) -> '2 | 11/03/26 | REVISED PER COMMENTS | JD'
//   withRevision(text, line) -> a sheet's revisions text with the line added (a line of the same number replaced)
//   sheetSnapshot(pieces, parts, nos, boxes) -> { p: { [pieceId]: [n, words, ax, ay, bx, by, half] }, d: { [key]: [words,
//       x, y, hx, hy] } } what a sheet shows: every piece and part whose middle lies in one of its duct plans' crops
//       (boxes; null: an uncropped plan, the whole job), plan inches to the quarter inch
//   lastIssueOf(drawing, sheetId) -> the latest issue that issued the sheet, or null
//   sheetChanges(was, now) -> [{ id, what: 'changed' | 'added' | 'removed', n, boxes: [{ c, hw, hh, ang }] }] (a piece
//       that moved is clouded where it was and where it is)
//   changeWords(changes) -> '3 pieces: 2 changed, 1 added'
//   (the clouds' geometry is clouds.js's, passed on from here)
import { sizeWords } from './shoppieces.js';

export { cloudOutlines, cloudArcs, cloudPath, cloudBulges, deltaCorners } from './clouds.js';

// ───────────────────────────── revisions ─────────────────────────────

const two = (n) => String(n).padStart(2, '0');
/** A date as the strip's revision lines write it: 11/03/26. */
export const revDate = (d = new Date()) => `${two(d.getMonth() + 1)}/${two(d.getDate())}/${two(d.getFullYear() % 100)}`;

/** The revision numbers a sheet's revisions text holds, in order. */
const revNos = (text) => String(text || '').split(/\r?\n/).map((ln) => ln.split('|')[0].trim()).filter(Boolean);

/** One on from a revision: 1 -> 2, A -> B, Z -> AA; '' for one that is neither. */
function after(rev) {
  const s = String(rev).trim();
  if (/^\d+$/.test(s)) return String(parseInt(s, 10) + 1);
  if (/^[A-Z]+$/i.test(s)) {
    const up = s.toUpperCase();
    const chars = up.split('');
    let i = chars.length - 1;
    while (i >= 0 && chars[i] === 'Z') { chars[i] = 'A'; i--; }
    if (i < 0) chars.unshift('A'); else chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1);
    return chars.join('');
  }
  return '';
}

/** The next revision of a drawing (see the header). */
export function nextRevision(drawing) {
  const all = [];
  for (const is of drawing?.issues || []) if (is?.rev != null && String(is.rev).trim()) all.push(String(is.rev).trim());
  for (const s of drawing?.sheets || []) all.push(...revNos(s.title?.revisions));
  const nums = all.filter((r) => /^\d+$/.test(r)).map((r) => parseInt(r, 10));
  // the latest issue decides between numbers and letters; numbers win when there was none
  const last = drawing?.issues?.length ? String(drawing.issues[drawing.issues.length - 1].rev || '').trim() : '';
  if (/^[A-Z]+$/i.test(last)) {
    const letters = all.filter((r) => /^[A-Z]+$/i.test(r)).map((r) => r.toUpperCase());
    letters.sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
    return after(letters[letters.length - 1]);
  }
  if (nums.length) return String(Math.max(...nums) + 1);
  const letters = all.filter((r) => /^[A-Z]+$/i.test(r)).map((r) => r.toUpperCase());
  if (letters.length) { letters.sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)); return after(letters[letters.length - 1]); }
  return '1';
}

const clean = (v) => String(v ?? '').replace(/[|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
/** A revision line of the strip's DRAWING REVISIONS block. */
export const revisionLine = ({ rev, date, desc, by }) => [clean(rev), clean(date), clean(desc).toUpperCase(), clean(by).toUpperCase()].join(' | ');

/** A sheet's revisions text with a line added; a line already there for the same revision is replaced in its place. */
export function withRevision(text, line) {
  const no = line.split('|')[0].trim();
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const i = lines.findIndex((l) => l.split('|')[0].trim() === no);
  if (i >= 0) lines[i] = line; else lines.push(line);
  return lines.join('\n');
}

// ───────────────────────────── what a sheet shows ─────────────────────────────

const q4 = (v) => Math.round(v * 4) / 4;
const r16 = (v) => Math.round(v * 16) / 16;
const half2 = (v) => (Number.isFinite(v) ? Math.round(v * 2) / 2 : '');
const inBox = (b, p) => !b || (p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]);
const onSheet = (boxes, p) => Array.isArray(boxes) && boxes.length > 0 && Array.isArray(p) && boxes.some((b) => inBox(b, p));

/** What a sheet says of a piece (its number aside: Renumber Pieces is not a change to cloud). */
const pieceWords = (p) => [p.kind, sizeWords(p.size), sizeWords(p.sizeB), Number.isFinite(p.len) ? r16(p.len) : '', half2(p.top), half2(p.bottom), p.vword || '', p.word || ''].join('|');

/** What a sheet shows (see the header). */
export function sheetSnapshot(pieces = [], parts = [], nos = {}, boxes = []) {
  const p = {}, d = {};
  for (const x of pieces) {
    if (!onSheet(boxes, x.at)) continue;
    const a = x.a || x.at, b = x.b || x.at;
    p[x.id] = [nos?.[x.id] ?? '', pieceWords(x), q4(a[0]), q4(a[1]), q4(b[0]), q4(b[1]), q4(x.half || 0)];
  }
  for (const x of parts) {
    if (!onSheet(boxes, x.at)) continue;
    d[x.key] = [(x.lines || []).join(' / '), q4(x.at[0]), q4(x.at[1]), q4(x.hx || 6), q4(x.hy || 6)];
  }
  return { p, d };
}

/** The latest issue that issued a sheet (its snapshot is what the sheet showed then), or null. */
export function lastIssueOf(drawing, sheetId) {
  const list = drawing?.issues || [];
  for (let i = list.length - 1; i >= 0; i--) if (list[i]?.snap?.[sheetId]) return list[i];
  return null;
}

// ───────────────────────────── what changed ─────────────────────────────

const MOVED = 1; // a piece whose ends moved more than an inch has moved
/** A piece's footprint on the plan from what a snapshot keeps of it: { c, hw (along), hh (across), ang (radians) }. */
function pieceBox(r) {
  const [, , ax, ay, bx, by, half] = r;
  const L = Math.hypot(bx - ax, by - ay);
  const hh = Math.max(half || 0, 3);
  if (L < 0.5) return { c: [ax, ay], hw: hh, hh, ang: 0 };
  return { c: [(ax + bx) / 2, (ay + by) / 2], hw: Math.max(L / 2, 3), hh, ang: Math.atan2(by - ay, bx - ax) };
}
const partBox = (r) => ({ c: [r[1], r[2]], hw: Math.max(r[3], 3), hh: Math.max(r[4], 3), ang: 0 });
const movedPiece = (u, v) => Math.hypot(u[2] - v[2], u[3] - v[3]) > MOVED || Math.hypot(u[4] - v[4], u[5] - v[5]) > MOVED;
const movedPart = (u, v) => Math.hypot(u[1] - v[1], u[2] - v[2]) > MOVED;

/** What changed on a sheet between two snapshots (see the header). */
export function sheetChanges(was, now) {
  const out = [];
  const W = was || { p: {}, d: {} }, N = now || { p: {}, d: {} };
  for (const [id, r] of Object.entries(N.p || {})) {
    const o = W.p?.[id];
    if (!o) { out.push({ id, what: 'added', n: r[0], boxes: [pieceBox(r)] }); continue; }
    const moved = movedPiece(o, r);
    if (o[1] !== r[1] || moved || String(o[6]) !== String(r[6])) out.push({ id, what: 'changed', n: r[0], boxes: moved ? [pieceBox(o), pieceBox(r)] : [pieceBox(r)] });
  }
  for (const [id, o] of Object.entries(W.p || {})) if (!N.p?.[id]) out.push({ id, what: 'removed', n: o[0], boxes: [pieceBox(o)] });
  for (const [key, r] of Object.entries(N.d || {})) {
    const o = W.d?.[key];
    if (!o) { out.push({ id: key, what: 'added', n: '', boxes: [partBox(r)], part: true }); continue; }
    const moved = movedPart(o, r);
    if (o[0] !== r[0] || moved) out.push({ id: key, what: 'changed', n: '', boxes: moved ? [partBox(o), partBox(r)] : [partBox(r)], part: true });
  }
  for (const [key, o] of Object.entries(W.d || {})) if (!N.d?.[key]) out.push({ id: key, what: 'removed', n: '', boxes: [partBox(o)], part: true });
  return out;
}

/** A sheet's changes in a few words: "3 pieces changed, 1 added" ('' for none). */
export function changeWords(list) {
  if (!list?.length) return '';
  const n = (what) => list.filter((c) => c.what === what).length;
  const ch = n('changed'), ad = n('added'), rm = n('removed');
  const total = ch + ad + rm;
  const parts = [];
  if (ch) parts.push(`${ch} changed`);
  if (ad) parts.push(`${ad} added`);
  if (rm) parts.push(`${rm} removed`);
  return `${total === 1 ? '1 piece' : `${total} pieces`}: ${parts.join(', ')}`;
}
