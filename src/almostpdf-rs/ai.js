// AI control of the new AlmostPDF preview: the MCP tool `almostpdf` (src/automation/pdf-tools.js, the same schema as for the
// classic AlmostPDF) answered by the new program. The host page (host.js) hands each call here; this file maps every classic
// action onto the program's control channel (window.pdfcraft.request): its automation tools through 'tool.call' (each change one
// step of the document's own undo list), the bytes of copies through 'doc.export', and what is open and shown through 'ui.state'.
// Places stay the classic tool's _paper: inches from the page's top-left as shown (rotation applied), y down. The program's tools
// take points from the same corner (view points), so a place is _paper x 72. What the new program cannot do yet answers with a
// plain refusal that names it. Pure: everything the page has is injected (Node-tested in test/almostpdf-rs-ai.test.mjs).
//
// deps: {
//   request(method, params) -> Promise of the method's result (rejects with the program's error),
//   pathOf(name, doc) -> the file path the host knows a program document by (its id tells two of one name apart; '' when none),
//   openFile(path) -> Promise (the host reads the file and hands it to the program),
//   writeFile({ path, data, overwrite }) -> Promise<{ path, size } | undefined> (the hub's file writer; rejects "already exists"),
//   save(docId) -> Promise<boolean> (the program's own Save of that document, written by the host),
//   crop(base64Png, [x0, y0, x1, y1] px, maxPx) -> Promise<{ base64, width, height }> (the page's canvas),
//   sleep(ms), now() }

export const ACTIONS = ['state', 'open', 'close', 'read', 'look', 'find', 'text', 'markup', 'measure', 'scale', 'pages', 'sheets', 'export', 'save', 'undo', 'redo'];
export const LISTS = ['pages', 'markups', 'scales', 'bookmarks', 'fields', 'totals', 'stamps', 'symbols'];
export const STATUSES = ['Open', 'Question', 'Accepted', 'Rejected', 'Completed'];
/** Every kind of markup add makes (the tool's `type` enum). */
export const ADD_KINDS = ['line', 'arrow', 'polyline', 'polygon', 'rect', 'ellipse', 'cloud', 'cloudplus', 'text', 'callout', 'note', 'highlight', 'strikeout', 'delta', 'stamp', 'symbol'];
/** classic status -> the program's (comment_set_status). */
export const STATUS_TO = { Open: 'none', Question: 'question', Accepted: 'accepted', Rejected: 'rejected', Completed: 'completed' };
/** The program's stamps (comment_add type stamp): its names, and the ones that carry a person's answer or hand. */
export const STAMPS = ['approved', 'completed', 'confidential', 'draft', 'final', 'for comment', 'for public release', 'information only', 'not approved', 'not for public release', 'preliminary results', 'void', 'accepted', 'initial here', 'rejected', 'sign here', 'witness'];
const PERSONS = new Set(['approved', 'not approved', 'accepted', 'rejected', 'initial here', 'sign here', 'witness']);
const stampId = (s) => s.replace(/ /g, '-');
/** What the new AlmostPDF cannot do yet, in the words its refusals use. */
export const NOT_YET = {};

const PT = 72;
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const fail = (error) => ({ ok: false, error });
const ok = (result) => ({ ok: true, result });
const isColor = (c) => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c);
export const pathKey = (p) => String(p || '').replace(/\//g, '\\').toLowerCase();
/**
 * A file's key for "is this the same file": the path resolved as the hub's file gate resolves it (pdffilegate.cjs plainPath:
 * normalized, `.` and `..` taken out) and, for a Windows path (a drive, a share or backslashes), compared without case, with
 * either slash, and without the dots and spaces Windows drops from the end of a name. '' for a path that is not absolute.
 */
export function fileKey(p) {
  const s = String(p || '');
  const win = /^[a-zA-Z]:[\\/]/.test(s) || /^[\\/]{2}[^\\/]/.test(s) || s.includes('\\');
  let root;
  let rest;
  if (/^[a-zA-Z]:[\\/]/.test(s)) { root = `${s[0].toLowerCase()}:`; rest = s.slice(3); }
  else if (win && /^[\\/]{2}[^\\/]/.test(s)) { const parts = s.slice(2).split(/[\\/]+/); root = `\\\\${(parts.shift() || '').toLowerCase()}\\${(parts.shift() || '').toLowerCase()}`; rest = parts.join('\\'); }
  else if (s.startsWith('/')) { root = ''; rest = s.slice(1); }
  else return '';
  const out = [];
  for (let seg of rest.split(win ? /[\\/]+/ : /\/+/)) {
    if (win) seg = seg.replace(/[. ]+$/, (m) => (seg === '.' || seg === '..' ? m : ''));
    if (!seg || seg === '.') continue;
    if (seg === '..') { out.pop(); continue; }
    out.push(win ? seg.toLowerCase() : seg);
  }
  return win ? `${root}\\${out.join('\\')}` : `/${out.join('/')}`;
}
const baseName = (p) => String(p || '').split(/[\\/]/).pop();
const ONE_STEP = 'One step on AlmostPDF\'s undo list.';
const steps = (n) => (n === 1 ? ONE_STEP : `${n} steps on AlmostPDF's undo list (one each).`);

/** A refusal thrown inside an action: its words go back as the error. */
class Refused extends Error {}
const refuse = (m) => { throw new Refused(m); };

/** Inches as the shop writes them: 40'-0", 18'-6 1/2" (to 1/16). */
export function ftIn(inches) {
  const neg = inches < 0;
  let sixteenths = Math.round(Math.abs(inches) * 16);
  const feet = Math.floor(sixteenths / 192);
  sixteenths -= feet * 192;
  const whole = Math.floor(sixteenths / 16);
  let frac = sixteenths - whole * 16;
  let den = 16;
  while (frac && frac % 2 === 0) { frac /= 2; den /= 2; }
  return `${neg ? '-' : ''}${feet}'-${whole}${frac ? ` ${frac}/${den}` : ''}"`;
}

/** A reading's length in inches, from its value in the program's unit (in, ft, yd, mm, cm, m, km). */
const LENGTH_IN = { in: 1, ft: 12, yd: 36, mi: 63360, mm: 1 / 25.4, cm: 1 / 2.54, m: 1 / 0.0254, km: 1 / 0.0000254, pt: 1 / 72 };
export function inchesOf(value, unit) {
  const u = String(unit || 'in').toLowerCase().replace(/^sq\s*/, '').replace(/\^2$|²$/, '').replace(/^ft-in$/, 'ft').trim();
  const f = LENGTH_IN[u];
  return f ? value * f : null;
}
const isArea = (unit) => /^sq\s|\^2$|²$/.test(String(unit || '').toLowerCase());

/** The program's measurement reading as the classic tool's measure: { value (inches or square inches), unit, words }. */
export function measureOf(m) {
  const r = m && m.reading;
  if (!r) return null;
  if (isArea(r.unit)) {
    const f = inchesOf(1, r.unit);
    return { value: f ? r2(r.value * f * f) : null, unit: 'sq in', words: r.label || '' };
  }
  const v = inchesOf(r.value, r.unit);
  return { value: v === null ? null : r2(v), unit: 'in', words: r.label || '' };
}

/** A scale the page does not set (the program measures true size in inches there). */
const noScale = (s) => !s || (String(s.unit) === 'in' && Math.abs(Number(s.x) - 1 / 72) < 1e-12 && Number(s.distance_factor ?? 1) === 1 && !s.formats);

/** Text the program could not name: control characters and replacement marks. */
export function unreadable(text) {
  const t = String(text || '').replace(/\s+/g, '');
  if (!t.length) return true;
  let bad = 0;
  for (const ch of t) { const c = ch.codePointAt(0); if (c < 0x20 || (c >= 0x7f && c < 0xa0) || c === 0xfffd || (c >= 0xe000 && c <= 0xf8ff)) bad++; }
  return bad / t.length > 0.3;
}

/** The markups the program draws and keeps as the classic AlmostPDF does: comment_list names them in `kind`. */
const CLASSIC_KINDS = new Set(['cloudplus', 'delta', 'symbol']);

/** A comment of comment_list as the classic tool's markup type. */
function kindOf(c, meas) {
  if (meas) return meas;
  if (CLASSIC_KINDS.has(c.kind)) return c.kind;
  const intent = String(c.intent || '');
  switch (c.type) {
    case 'Square': return 'rect';
    case 'Circle': return 'ellipse';
    case 'Line': return /Arrow/i.test(intent) ? 'arrow' : 'line';
    case 'PolyLine': return 'polyline';
    case 'Polygon': return /Cloud/i.test(intent) ? 'cloud' : 'polygon';
    case 'FreeText': return /Callout/i.test(intent) ? 'callout' : 'text';
    case 'Text': return 'note';
    case 'Highlight': return 'highlight';
    case 'StrikeOut': return 'strikeout';
    case 'Stamp': return 'stamp';
    default: return String(c.type || 'markup').toLowerCase();
  }
}
const measureKind = (m) => {
  const k = m && m.reading ? String(m.reading.kind || '').toLowerCase() : '';
  return k === 'area' ? 'm-area' : k === 'perimeter' ? 'm-polylength' : 'm-length';
};
const statusOf = (s) => {
  const t = String(s || '').toLowerCase();
  return t === 'question' ? 'Question' : t === 'accepted' ? 'Accepted' : t === 'rejected' ? 'Rejected' : t === 'completed' ? 'Completed' : t === 'cancelled' ? 'Cancelled' : 'Open';
};

export function createPreviewAi(deps) {
  const sleep = deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = deps.now || (() => Date.now());
  const opened = new Set(); // pathKey of each file AI control opened
  let chain = Promise.resolve();

  // ───────────────────────────── the program ─────────────────────────────

  /** One tool on the program: { value: its JSON part, png: its picture, answer }. A tool's refusal is a Refused. */
  async function toolCall(name, args, opts = {}) {
    let answer;
    try {
      answer = await deps.request('tool.call', { name, args, ...(opts.show ? { show: true } : {}), ...(opts.confirmed ? { confirmed_by_person: true } : {}) });
    } catch (err) {
      refuse(String((err && err.message) || err));
    }
    const parts = Array.isArray(answer && answer.content) ? answer.content : [];
    const json = parts.find((p) => p && p.type === 'json');
    const png = parts.find((p) => p && p.type === 'png');
    return { value: json ? json.value : null, png: png || null, answer };
  }
  const tool = async (name, args, opts) => (await toolCall(name, args, opts)).value;
  async function request(method, params) {
    try { return await deps.request(method, params); } catch (err) { return refuse(String((err && err.message) || err)); }
  }

  const uiState = () => request('ui.state', {});

  // ───────────────────────────── files ─────────────────────────────

  const pathFor = (d) => deps.pathOf(d.name, d.doc) || d.path || '';
  const aiState = (d) => (opened.has(pathKey(pathFor(d))) && pathFor(d) ? 'clear' : null);
  function fileRow(d) {
    const p = pathFor(d);
    const name = p ? baseName(p) : d.name;
    const ai = aiState(d);
    if (ai !== 'clear') return { file: String(d.doc), name, shown: !!d.active, ai: 'not opened by AI control' };
    return { file: String(d.doc), name, path: p || null, pages: d.pages, unsaved: !!d.dirty, shown: !!d.active, ai };
  }
  function docOf(st, file) {
    const docs = Array.isArray(st.documents) ? st.documents : [];
    if (file === undefined || file === null || file === '') return docs.find((d) => d.active) || null;
    const f = String(file);
    return docs.find((d) => String(d.doc) === f)
      || docs.find((d) => String(d.name).toLowerCase() === f.toLowerCase() || baseName(pathFor(d)).toLowerCase() === f.toLowerCase())
      || docs.find((d) => pathFor(d) && pathKey(pathFor(d)) === pathKey(f)) || null;
  }
  /** Nothing is changed while a dialog is open on the person's screen in the program. */
  function free(st) {
    const dlg = st.dialog || (st.password_prompt ? 'password' : st.close_prompt ? 'close' : null);
    if (dlg) refuse(`A dialog is open on the person's screen in AlmostPDF ("${String(dlg).slice(0, 80)}"): it has to be answered or closed first. Ask the person to, then call again.`);
  }

  // ───────────────────────────── pages and places ─────────────────────────────

  async function pagesOf(doc) {
    const info = await tool('doc_info', { doc: doc.doc });
    const pages = (Array.isArray(info && info.pages) ? info.pages : []).map((p, i) => ({
      n: i + 1, w: Number(p.width) || 0, h: Number(p.height) || 0, rotation: Number(p.rotation) || 0,
      sheet: p.label !== undefined && p.label !== null && String(p.label) !== '' && String(p.label) !== String(i + 1) ? String(p.label) : null,
      // the sheet title kept on the page (sheet_set, the Sheet numbers and titles window); null when it has none
      title: typeof p.title === 'string' && p.title.trim() ? p.title : null,
    }));
    return { info, pages };
  }
  const sizeIn = (pg) => [r3(pg.w / PT), r3(pg.h / PT)];
  function pageOf(doc, pages, v, what = 'page') {
    if (v === undefined || v === null || v === '') refuse(`${what}: a page number (1 to ${pages.length}), a page id from read (p3) or a sheet number`);
    if (typeof v === 'number' || /^\d+$/.test(String(v).trim())) {
      const n = Number(v);
      if (Number.isInteger(n) && n >= 1 && n <= pages.length) return pages[n - 1];
      refuse(`${what} ${v}: ${doc.name} has pages 1 to ${pages.length}`);
    }
    const s = String(v).trim();
    const id = /^p(\d+)$/i.exec(s);
    if (id && Number(id[1]) >= 1 && Number(id[1]) <= pages.length) return pages[Number(id[1]) - 1];
    const norm = (t) => String(t || '').toUpperCase().replace(/[\s.\-_]/g, '');
    const hit = pages.find((p) => p.sheet && norm(p.sheet) === norm(s));
    if (hit) return hit;
    const sheets = pages.filter((p) => p.sheet).map((p) => p.sheet);
    return refuse(`${what} "${s}" is not a page of ${doc.name}: a page number (1 to ${pages.length})${sheets.length ? `, or a sheet number (${sheets.slice(0, 12).join(', ')}${sheets.length > 12 ? '...' : ''})` : ''}`);
  }
  function pageList(doc, pages, p, what = 'pages') {
    const list = Array.isArray(p.pages) && p.pages.length ? p.pages : p.page !== undefined ? [p.page] : null;
    if (!list) refuse(`${what} needs pages: the page numbers, ids or sheet numbers.`);
    return [...new Set(list.map((v) => pageOf(doc, pages, v, 'pages').n))];
  }
  function paperPoint(pg, v, what) {
    if (!Array.isArray(v) || v.length !== 2 || !v.every(Number.isFinite)) refuse(`${what}: [x, y] in inches from the page's top-left corner as shown (y down)`);
    const [w, h] = sizeIn(pg);
    if (v[0] < -0.01 || v[1] < -0.01 || v[0] > w + 0.01 || v[1] > h + 0.01) refuse(`${what} [${v.join(', ')}] is off the page: it is ${w} x ${h} inches as shown`);
    return [r3(v[0] * PT), r3(v[1] * PT)];
  }
  function paperBox(pg, v, what) {
    if (!Array.isArray(v) || v.length !== 4 || !v.every(Number.isFinite)) refuse(`${what}: [x0, y0, x1, y1] in inches from the page's top-left corner as shown (y down)`);
    if (!(v[2] > v[0] && v[3] > v[1])) refuse(`${what}: x1 must be more than x0 and y1 more than y0 (y goes down)`);
    const [w, h] = sizeIn(pg);
    if (v[2] < 0 || v[3] < 0 || v[0] > w || v[1] > h) refuse(`${what} [${v.join(', ')}] is off the page: it is ${w} x ${h} inches as shown`);
    return [Math.max(0, v[0]), Math.max(0, v[1]), Math.min(w, v[2]), Math.min(h, v[3])];
  }
  const ptBox = (b) => b.map((v) => r3(v * PT));
  const paperOf = (r) => (Array.isArray(r) && r.length === 4 ? [r3(Math.min(r[0], r[2]) / PT), r3(Math.min(r[1], r[3]) / PT), r3(Math.max(r[0], r[2]) / PT), r3(Math.max(r[1], r[3]) / PT)] : null);
  function paperPoints(pg, v, min, max, what) {
    if (!Array.isArray(v) || v.length < min || v.length > max) refuse(`${what} needs pts_paper: ${min === max ? min : `${min} or more`} points [[x, y], ...] in inches from the page's top-left corner as shown`);
    return v.map((q, i) => paperPoint(pg, q, `pts_paper[${i}]`));
  }

  // ───────────────────────────── markups ─────────────────────────────

  async function markupsOf(doc, page) {
    const list = await tool('comment_list', { doc: doc.doc, ...(page ? { page } : {}) });
    const meas = await tool('measure_list', { doc: doc.doc, ...(page ? { page } : {}) });
    const counts = await tool('measure_count_list', { doc: doc.doc, ...(page ? { page } : {}) }).catch(() => null);
    const byPlace = new Map();
    for (const m of (meas && meas.measurements) || []) byPlace.set(`${m.page}:${m.index}`, m);
    const countAt = new Map();
    for (const c of (counts && counts.counts) || []) if (c && c.page !== undefined && c.index !== undefined) countAt.set(`${c.page}:${c.index}`, c);
    return ((list && list.comments) || []).map((c) => ({ c, m: byPlace.get(`${c.page}:${c.index}`) || null, count: countAt.get(`${c.page}:${c.index}`) || null }));
  }
  function markupRow({ c, m, count }, typeName) {
    const meas = m ? measureOf(m) : count ? { value: (count.points || count.marks || []).length, unit: 'items', words: `${(count.points || count.marks || []).length}` } : null;
    const box = paperOf(c.rect);
    return {
      id: c.id || `p${c.page}i${c.index}`,
      type: typeName || kindOf(c, m ? measureKind(m) : count ? 'm-count' : null),
      page: c.page,
      ...(box ? { box_paper: box } : {}),
      ...(c.contents ? { text: String(c.contents).slice(0, 300) } : {}),
      color: c.color || null,
      status: statusOf(c.status),
      replies: Array.isArray(c.replies) ? c.replies.length : 0,
      author: c.author || '',
      ...(c.locked ? { locked: true } : {}),
      ...(meas ? { measure: meas } : {}),
    };
  }
  /** The comment an id names (comment_list's id, or p<page>i<index> for one with none). */
  function markupById(rows, id, doc) {
    const s = String(id);
    const pi = /^p(\d+)i(\d+)$/.exec(s);
    const r = rows.find((x) => (x.c.id ? x.c.id === s : pi && x.c.page === Number(pi[1]) && x.c.index === Number(pi[2])));
    if (!r) refuse(`There is no markup ${s} in ${doc.name}: read lists the markups with their ids.`);
    if (r.c.locked) refuse(`${s} is locked: the person unlocks it first.`);
    return r;
  }
  const ref = (r) => (r.c.id ? { id: r.c.id } : { page: r.c.page, index: r.c.index });

  // ───────────────────────────── the actions ─────────────────────────────

  async function state() {
    const st = await uiState();
    const docs = Array.isArray(st.documents) ? st.documents : [];
    const shown = docs.find((d) => d.active);
    return ok({
      files: docs.map(fileRow),
      shown: shown ? String(shown.doc) : null,
      ...(st.dialog ? { dialog: String(st.dialog).slice(0, 80) } : {}),
      engine: 'new AlmostPDF (Preview)',
      next: docs.length ? 'read lists a file\'s pages and markups; look shows a page.' : 'Call open with the absolute path of a PDF on this PC.',
    });
  }

  async function open(p) {
    const path = String(p.path || '');
    if (!path) refuse('open needs path: the absolute path of a PDF on this PC.');
    opened.add(pathKey(path));
    let st = await uiState();
    let doc = (st.documents || []).find((d) => pathFor(d) && pathKey(pathFor(d)) === pathKey(path));
    if (doc) {
      if (!doc.active) await toolCall('doc_info', { doc: doc.doc }, { show: true });
    } else {
      free(st);
      const before = new Set((st.documents || []).map((d) => d.doc));
      await deps.openFile(path);
      const t0 = now();
      while (!doc) {
        st = await uiState();
        doc = (st.documents || []).find((d) => !before.has(d.doc)) || null;
        if (doc) break;
        if (st.password_prompt) refuse(`${baseName(path)} is password protected: the person opens it themselves and types its password.`);
        if (now() - t0 > 30000) refuse(`${baseName(path)} did not open in AlmostPDF within 30 seconds (it may not be a PDF it can read).`);
        await sleep(200);
      }
      // the program may open it behind the one shown: it is brought to the front, so what is called next (no file named) is about it
      if (!doc.active) await toolCall('doc_info', { doc: doc.doc }, { show: true });
    }
    st = await uiState();
    const row = (st.documents || []).find((d) => d.doc === doc.doc) || doc;
    return ok({ opened: fileRow(row), next: 'read lists the pages and markups; look shows a page.' });
  }

  async function close(doc, st) {
    if (doc.dirty) refuse(`${fileRow(doc).name} has unsaved changes: the person saves them or throws them away (File > Save, or File > Close and Don't Save). AI control does not throw work away.`);
    free(st);
    await tool('doc_close', { doc: doc.doc });
    const after = await uiState();
    return ok({ closed: fileRow(doc).name, files: (after.documents || []).map(fileRow) });
  }

  async function read(doc, p) {
    const lists = Array.isArray(p.lists) && p.lists.length ? p.lists.map(String) : ['pages', 'markups'];
    const bad = lists.filter((l) => !LISTS.includes(l));
    if (bad.length) refuse(`lists: ${bad.join(', ')} is not a list. The lists are ${LISTS.join(', ')}.`);
    const offset = Math.max(0, Math.round(Number(p.offset) || 0));
    const limit = Math.min(100, Math.max(1, Math.round(Number(p.limit) || 25)));
    const { info, pages } = await pagesOf(doc);
    const only = p.page !== undefined && p.page !== null && p.page !== '' ? pageOf(doc, pages, p.page) : null;
    const chosen = only ? [only] : pages;
    const out = { file: String(doc.doc), name: fileRow(doc).name, pages_total: pages.length, counts: {}, next_offset: {} };
    const put = (list, rows) => {
      out.counts[list] = rows.length;
      out[list] = rows.slice(offset, offset + limit);
      if (offset + limit < rows.length) out.next_offset[list] = offset + limit;
    };
    let rows = null;
    const markups = async () => (rows ||= await markupsOf(doc, only ? only.n : null));
    const scales = new Map();
    /** A page's own scale (its words) and its scale zones, as the classic read gives them. */
    const scaleOf = async (pg) => {
      // (a page the program cannot read the scales of reads as none, as before)
      if (!scales.has(pg.n)) scales.set(pg.n, await zonesOf(doc, pg).catch(() => ({ scale: null, zones: [] })));
      return scales.get(pg.n);
    };
    for (const l of lists) {
      if (l === 'pages') {
        const all = await markups();
        const shown = [];
        for (const pg of chosen.slice(offset, offset + limit)) {
          const sc = await scaleOf(pg);
          shown.push({ n: pg.n, id: `p${pg.n}`, sheet: pg.sheet, title: pg.title, size_in: sizeIn(pg), rotation: pg.rotation, scale: sc.scale, zones: sc.zones.length, markups: all.filter((r) => r.c.page === pg.n).length });
        }
        out.counts.pages = chosen.length;
        out.pages = shown;
        if (offset + limit < chosen.length) out.next_offset.pages = offset + limit;
      } else if (l === 'markups') put(l, (await markups()).map((r) => markupRow(r)));
      else if (l === 'scales') {
        const found = [];
        for (const pg of chosen) { const sc = await scaleOf(pg); if (sc.scale || sc.zones.length) found.push({ page: pg.n, scale: sc.scale, zones: sc.zones }); }
        put(l, found);
      } else if (l === 'bookmarks') {
        const flat = [];
        const walk = (items, depth) => { for (const b of items || []) { flat.push({ title: b.title, page: b.page || null, depth }); walk(b.children || b.kids, depth + 1); } };
        walk(info && info.outline, 0);
        put(l, flat);
      } else if (l === 'fields') {
        const f = await tool('form_fields', { doc: doc.doc });
        put(l, ((f && f.fields) || []).map((x) => ({ name: x.name, type: x.type, value: x.value ?? null, read_only: !!x.read_only, page: x.page || null })));
      } else if (l === 'totals') put(l, totals(await markups(), chosen));
      else if (l === 'stamps') put(l, STAMPS.map((s) => ({ id: stampId(s), text: s.toUpperCase(), ...(PERSONS.has(s) ? { the_persons: true } : {}) })));
      else if (l === 'symbols') {
        // sized for the page read (the first page when none is named): its real size there at the page's scale, else its paper size
        const on = only || pages[0];
        const got = await tool('symbol_list', { doc: doc.doc, ...(on ? { page: on.n } : {}) });
        put(l, ((got && got.symbols) || []).map((s) => ({
          id: s.id, name: s.name, text: s.text || '', real_in: s.real_in || null, paper_in: s.paper_in || null,
          ...(Array.isArray(s.size_pt) ? { size_paper: s.size_pt.map((v) => r3(v / PT)), to_scale: !!s.to_scale } : {}),
        })));
        if (on) out.symbols_page = on.n;
      }
    }
    if (lists.includes('stamps')) out.stamps_note = 'A stamp marked the_persons is an approval, a review answer or a place for the person\'s hand: only the person places it.';
    return ok(out);
  }

  /** The measurements of the pages, totalled by kind (lengths in inches, areas in square inches, counts in items). */
  function totals(rows, pages) {
    const out = [];
    for (const pg of pages) {
      const by = new Map();
      for (const r of rows.filter((x) => x.c.page === pg.n)) {
        const row = markupRow(r);
        if (!row.measure || row.measure.value === null) continue;
        const kind = row.type === 'm-count' ? 'count' : row.type === 'm-area' ? 'area' : 'length';
        const t = by.get(kind) || { page: pg.n, kind, total: 0, items: 0 };
        t.total += row.measure.value;
        t.items++;
        by.set(kind, t);
      }
      for (const t of by.values()) {
        const words = t.kind === 'count' ? `${t.total}` : t.kind === 'area' ? `${r2(t.total / 144)} sf` : ftIn(t.total);
        out.push({ page: t.page, kind: t.kind, total: r2(t.total), unit: t.kind === 'count' ? 'items' : t.kind === 'area' ? 'sq in' : 'in', words, measurements: t.items });
      }
    }
    return out;
  }

  async function look(doc, p) {
    const { pages } = await pagesOf(doc);
    const pg = pageOf(doc, pages, p.page === undefined ? 1 : p.page);
    const [w, h] = sizeIn(pg);
    const box = p.box_paper !== undefined ? paperBox(pg, p.box_paper, 'box_paper') : [0, 0, w, h];
    const maxPx = Math.min(1600, Math.max(200, Math.round(Number(p.max_px) || 1100)));
    const long = Math.max(box[2] - box[0], box[3] - box[1]) || 1;
    // the dpi that gives the box its pixels, held to what the program renders (600) and to a whole page of at most 12000 px
    const dpi = Math.max(1, Math.min(600, maxPx / long, 12000 / Math.max(w, h, 1)));
    const shot = await toolCall('page_render', { doc: doc.doc, page: pg.n, dpi: r2(dpi) }, { show: true });
    if (!shot.png) refuse('AlmostPDF gave no picture of the page.');
    const sx = shot.png.width / w, sy = shot.png.height / h;
    const px = [box[0] * sx, box[1] * sy, box[2] * sx, box[3] * sy].map(Math.round);
    const pic = await deps.crop(shot.png.base64, px, maxPx);
    const warnings = shot.value && Array.isArray(shot.value.warnings) ? shot.value.warnings : null;
    return ok({ image: pic.base64, mime: 'image/png', file: String(doc.doc), page: pg.n, box_paper: box.map(r3), px: [pic.width, pic.height], px_per_inch: r2(pic.width / Math.max(0.001, box[2] - box[0])), ...(warnings ? { warnings } : {}) });
  }

  /** A page's text lines (text_lines), kept for one call. */
  function linesCache(doc) {
    const cache = new Map();
    return async (n) => {
      if (!cache.has(n)) {
        const t = await tool('text_lines', { doc: doc.doc, page: n });
        cache.set(n, ((t && t.lines) || []).map((l) => ({ text: String(l.text || ''), rect: l.rect, unreadable: unreadable(l.text) })));
      }
      return cache.get(n);
    };
  }
  /** Whether (x, y) is inside the polygon of points [[x, y], ...] (even-odd). */
  function insidePolygon(pts, x, y) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  const centreIn = (r, box) => { const cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2; return cx >= box[0] && cx <= box[2] && cy >= box[1] && cy <= box[3]; };

  async function find(doc, p) {
    const words = String(p.text || '').trim();
    if (!words) refuse('find needs text: the words to look for.');
    const { pages } = await pagesOf(doc);
    const only = p.page !== undefined && p.page !== null && p.page !== '' ? pageOf(doc, pages, p.page) : null;
    const offset = Math.max(0, Math.round(Number(p.offset) || 0));
    const limit = Math.min(100, Math.max(1, Math.round(Number(p.limit) || 25)));
    const found = await tool('text_find', { doc: doc.doc, query: words, ...(only ? { start_page: only.n } : {}), limit: 2000 });
    const hits = ((found && found.matches) || []).filter((m) => !only || m.page === only.n);
    const lines = linesCache(doc);
    const rows = [];
    for (const m of hits.slice(offset, offset + limit)) {
      const rects = Array.isArray(m.rects) ? m.rects : [];
      const box = rects.length ? [Math.min(...rects.map((r) => r[0])), Math.min(...rects.map((r) => r[1])), Math.max(...rects.map((r) => r[2])), Math.max(...rects.map((r) => r[3]))] : null;
      const line = box ? (await lines(m.page)).find((l) => Array.isArray(l.rect) && centreIn(box, [l.rect[0] - 1, l.rect[1] - 1, l.rect[2] + 1, l.rect[3] + 1])) : null;
      rows.push({ page: m.page, line: String(line ? line.text : m.text || '').slice(0, 200), ...(box ? { box_paper: paperOf(box) } : {}) });
    }
    return ok({ text: words, total: hits.length, hits: rows, ...(offset + limit < hits.length ? { next_offset: offset + limit } : {}), ...(hits.length ? {} : { note: 'No hit. A PDF whose text is drawn as lines or in fonts that name nothing has no words to find: look at the page instead.' }) });
  }

  async function text(doc, p) {
    const { pages } = await pagesOf(doc);
    const pg = pageOf(doc, pages, p.page === undefined ? 1 : p.page);
    const box = p.box_paper !== undefined ? paperBox(pg, p.box_paper, 'box_paper') : null;
    const offset = Math.max(0, Math.round(Number(p.offset) || 0));
    const limit = Math.min(200, Math.max(1, Math.round(Number(p.limit) || 100)));
    const rows = [];
    let unread = 0;
    for (const l of await linesCache(doc)(pg.n)) {
      if (l.unreadable) { unread++; continue; }
      const b = paperOf(l.rect);
      if (!b || (box && !centreIn(b, box))) continue;
      rows.push({ text: l.text, box_paper: b });
    }
    rows.sort((a, b) => a.box_paper[1] - b.box_paper[1] || a.box_paper[0] - b.box_paper[0]);
    return ok({
      page: pg.n, total: rows.length, lines: rows.slice(offset, offset + limit), ...(offset + limit < rows.length ? { next_offset: offset + limit } : {}),
      ...(unread ? { unreadable_lines: unread, unreadable_note: `${unread} line${unread === 1 ? '' : 's'} of this page ${unread === 1 ? 'is' : 'are'} in fonts that name nothing (AlmostPDF cannot read ${unread === 1 ? 'it' : 'them'} as text): look at the page to read ${unread === 1 ? 'it' : 'them'}.` } : {}),
      ...(rows.length || unread ? {} : { note: 'No text on the page that AlmostPDF can read (a scan or text drawn as lines): look at it instead.' }),
    });
  }

  /** color / fill / width / font_size of a markup add or edit, checked as the classic tool checks them -> comment_add / comment_edit fields. */
  function looks(p) {
    const f = {};
    if (p.color !== undefined) { if (!isColor(p.color)) refuse('color: "#rrggbb"'); f.color = p.color; }
    if (p.fill !== undefined) { if (p.fill !== 'none' && !isColor(p.fill)) refuse('fill: "#rrggbb" or "none"'); f.fill = p.fill; }
    if (p.width !== undefined) { const w = Number(p.width); if (!(w >= 0.25 && w <= 24)) refuse('width: 0.25 to 24 points'); f.width = w; }
    if (p.font_size !== undefined) { const s = Number(p.font_size); if (!(s >= 4 && s <= 144)) refuse('font_size: 4 to 144 points'); f.font_size = s; }
    return f;
  }

  async function markup(doc, p, st) {
    const op = String(p.op || '');
    const ops = ['add', 'edit', 'delete', 'status', 'reply'];
    if (!ops.includes(op)) refuse(`markup needs op: ${ops.join(', ')}.`);
    free(st);
    if (op === 'add') return add(doc, p);
    const rows = await markupsOf(doc, null);
    if (op === 'edit' || op === 'reply') {
      const r = markupById(rows, p.id, doc);
      if (op === 'reply') {
        const t = String(p.text || '').trim();
        if (!t) refuse('reply needs text: the words of the reply.');
        await tool('comment_reply', { doc: doc.doc, ...ref(r), text: t }, { show: true });
        const again = markupById(await markupsOf(doc, r.c.page), r.c.id || p.id, doc);
        return ok({ replied: markupRow(again), undo: ONE_STEP });
      }
      const ch = looks(p);
      if (p.text !== undefined) {
        const kind = markupRow(r).type;
        if (!['text', 'callout', 'note', 'cloudplus', 'delta'].includes(kind)) refuse(`A ${kind} markup has no words to change (text, callout, cloudplus, note and delta have).`);
        ch.contents = String(p.text);
      }
      if (!Object.keys(ch).length) refuse('edit changes text, color, fill, width or font_size: give at least one.');
      await tool('comment_edit', { doc: doc.doc, ...ref(r), ...ch }, { show: true });
      const again = (await markupsOf(doc, r.c.page)).find((x) => (r.c.id ? x.c.id === r.c.id : x.c.index === r.c.index)) || r;
      return ok({ edited: markupRow(again), undo: ONE_STEP });
    }
    const ids = Array.isArray(p.ids) ? [...new Set(p.ids.map(String))] : [];
    if (!ids.length || ids.length > 200) refuse(`${op} needs ids: 1 to 200 markup ids from read.`);
    const targets = ids.map((id) => markupById(rows, id, doc));
    if (op === 'delete') {
      // last first, so a page's later indexes do not move under the ones still to go
      for (const r of [...targets].sort((a, b) => b.c.page - a.c.page || b.c.index - a.c.index)) await tool('comment_delete', { doc: doc.doc, ...ref(r) }, { show: true });
      return ok({ deleted: ids.length, undo: steps(ids.length) });
    }
    if (!STATUSES.includes(p.status)) refuse(`status: ${STATUSES.join(', ')}.`);
    for (const r of targets) await tool('comment_set_status', { doc: doc.doc, ...ref(r), status: STATUS_TO[p.status] }, { show: true });
    return ok({ status: p.status, markups: ids.length, undo: steps(ids.length) });
  }

  async function add(doc, p) {
    const kind = String(p.type || '');
    if (!ADD_KINDS.includes(kind)) refuse(`markup add needs type: ${ADD_KINDS.join(', ')}.`);
    if (NOT_YET[kind]) refuse(NOT_YET[kind]);
    const { pages } = await pagesOf(doc);
    const pg = pageOf(doc, pages, p.page === undefined && pages.length === 1 ? 1 : p.page);
    const words = (need) => { const t = p.text === undefined ? '' : String(p.text); if (need && !t.trim()) refuse(`${kind} needs text: its words`); return t; };
    const rect = (need = true) => (p.rect_paper === undefined ? (need ? refuse(`${kind} needs rect_paper: [x0, y0, x1, y1] in inches from the page's top-left corner as shown`) : null) : paperBox(pg, p.rect_paper, 'rect_paper'));
    const args = { doc: doc.doc, page: pg.n };
    if (kind === 'line' || kind === 'arrow') {
      const [a, b] = paperPoints(pg, p.pts_paper, 2, 2, kind);
      Object.assign(args, { type: kind, from: a, to: b });
    } else if (kind === 'polyline' || kind === 'polygon') {
      Object.assign(args, { type: kind, points: paperPoints(pg, p.pts_paper, kind === 'polyline' ? 2 : 3, 2000, kind) });
    } else if (kind === 'rect' || kind === 'ellipse') {
      Object.assign(args, { type: kind === 'rect' ? 'rectangle' : 'oval', rect: ptBox(rect()) });
    } else if (kind === 'cloud') {
      if (p.pts_paper !== undefined) args.points = paperPoints(pg, p.pts_paper, 3, 2000, kind);
      else {
        if (p.rect_paper === undefined) refuse('cloud needs rect_paper (a box) or pts_paper (3 or more points round it)');
        const q = ptBox(rect());
        args.points = [[q[0], q[1]], [q[2], q[1]], [q[2], q[3]], [q[0], q[3]]];
      }
      args.type = 'cloud';
    } else if (kind === 'text') {
      Object.assign(args, { type: 'textbox', rect: ptBox(rect()), contents: words(true) });
    } else if (kind === 'callout') {
      if (p.rect_paper === undefined) refuse('callout needs rect_paper (its text box) and pts_paper [[x, y]] (the arrow\'s tip)');
      const q = rect();
      if (!Array.isArray(p.pts_paper) || p.pts_paper.length !== 1) refuse('callout needs pts_paper: [[x, y]], the arrow\'s tip');
      const tip = p.pts_paper[0];
      paperPoint(pg, tip, 'pts_paper[0]');
      if (tip[0] >= q[0] && tip[0] <= q[2] && tip[1] >= q[1] && tip[1] <= q[3]) refuse('callout: the tip is inside the text box; put it on what the callout points at');
      Object.assign(args, { type: 'callout', rect: ptBox(q), to: paperPoint(pg, tip, 'pts_paper[0]'), contents: words(true) });
    } else if (kind === 'note') {
      if (p.at_paper === undefined) refuse('note needs at_paper: [x, y] in inches');
      Object.assign(args, { type: 'note', at: paperPoint(pg, p.at_paper, 'at_paper'), contents: words(true) });
    } else if (kind === 'highlight' || kind === 'strikeout') {
      args.type = kind;
      if (p.text !== undefined && String(p.text).trim()) {
        const want = String(p.text).trim();
        const found = await tool('text_find', { doc: doc.doc, query: want, start_page: pg.n, limit: 1, stop_at_limit: true });
        const hit = ((found && found.matches) || []).find((m) => m.page === pg.n);
        if (!hit) refuse(`"${want}" is not text AlmostPDF can read on page ${pg.n}: give rect_paper (the box of the words) instead.`);
        args.find = want;
      } else {
        if (p.rect_paper === undefined) refuse(`${kind} needs text (words on the page) or rect_paper (their box)`);
        const q = ptBox(rect());
        args.quads = [[q[0], q[1], q[2], q[1], q[0], q[3], q[2], q[3]]];
      }
    } else if (kind === 'stamp') {
      const want = String(p.stamp || '').trim().toLowerCase().replace(/-/g, ' ');
      if (!STAMPS.includes(want)) refuse(`stamp needs stamp: one of ${STAMPS.map(stampId).join(', ')} (read lists stamps; the new AlmostPDF has these).`);
      if (PERSONS.has(want)) refuse(`The ${want.toUpperCase()} stamp is an approval, a review answer or a place for the person's hand: only the person places it.`);
      const q = rect(false);
      const at = q ? [r3(((q[0] + q[2]) / 2) * PT), r3(((q[1] + q[3]) / 2) * PT)] : p.at_paper !== undefined ? paperPoint(pg, p.at_paper, 'at_paper') : refuse('stamp needs rect_paper or at_paper (its middle)');
      Object.assign(args, { type: 'stamp', stamp: want, at });
    } else if (kind === 'cloudplus') {
      // Cloud with Note: a cloud round what it marks, its words in a box beside it (drawn and kept as the classic AlmostPDF does)
      const pts = p.pts_paper === undefined ? refuse('cloudplus needs pts_paper (3 or more points round what it clouds), rect_paper (its text box, beside the cloud) and text') : paperPoints(pg, p.pts_paper, 3, 2000, kind);
      if (p.rect_paper === undefined) refuse('cloudplus needs rect_paper: its text box, beside the cloud');
      const q = ptBox(rect());
      if (insidePolygon(pts, (q[0] + q[2]) / 2, (q[1] + q[3]) / 2)) refuse('cloudplus: the text box is inside the cloud; put it beside the cloud');
      Object.assign(args, { type: 'cloudplus', points: pts, rect: q, contents: words(true) });
    } else if (kind === 'delta') {
      const t = String(p.text ?? '').trim();
      if (!t) refuse('delta needs text: the revision number');
      const q = rect(false);
      if (q) args.rect = ptBox(q);
      else if (p.at_paper !== undefined) args.at = paperPoint(pg, p.at_paper, 'at_paper');
      else refuse('delta needs rect_paper or at_paper (its middle)');
      Object.assign(args, { type: 'delta', contents: t });
    } else if (kind === 'symbol') {
      const want = String(p.stamp || '').trim();
      const list = await tool('symbol_list', {});
      const ids = ((list && list.symbols) || []).map((s) => String(s.id));
      if (!ids.includes(want)) refuse(`symbol needs stamp: a symbol id, one of ${ids.join(', ')} (read lists symbols).`);
      const q = rect(false);
      if (q) args.rect = ptBox(q);
      else if (p.at_paper !== undefined) args.at = paperPoint(pg, p.at_paper, 'at_paper');
      else refuse('symbol needs rect_paper or at_paper (its middle)');
      Object.assign(args, { type: 'symbol', symbol: want, ...(p.text !== undefined ? { contents: String(p.text) } : {}) });
    }
    const f = looks(p);
    // fill "none": the shop markups take it (no fill); the program's other comments simply get none
    if (f.fill === 'none' && !CLASSIC_KINDS.has(kind)) delete f.fill;
    if (f.font_size !== undefined && !['text', 'callout', 'cloudplus'].includes(kind)) refuse('font_size is for text, callout and cloudplus markups.');
    const added = await tool('comment_add', { ...args, ...f }, { show: true });
    const where = added && added.comment ? added.comment : {};
    const rows = await markupsOf(doc, pg.n);
    const r = rows.find((x) => (where.id ? x.c.id === where.id : x.c.index === where.index)) || rows[rows.length - 1];
    const which = kind === 'stamp' ? { stamp: stampId(args.stamp) } : kind === 'symbol' ? { stamp: args.symbol } : {};
    return ok({ added: r ? { ...markupRow(r, kind), ...which } : { type: kind, page: pg.n }, undo: 'One step on AlmostPDF\'s undo list (undo takes it back).' });
  }

  /** measure_zones as the classic read gives it: { scale: the page's own, words or null, zones: [{ id z<n>, name, scale, box_paper }] }. */
  async function zonesOf(doc, pg) {
    const z = await tool('measure_zones', { doc: doc.doc, page: pg.n });
    return {
      scale: z && z.scale ? String(z.scale) : null,
      zones: ((z && z.zones) || []).map((x) => ({ id: `z${x.zone}`, name: x.name || '', scale: x.scale || null, box_paper: paperOf(x.rect) })),
    };
  }

  async function scaleAt(doc, pg, at) {
    const s = await tool('measure_scale', { doc: doc.doc, page: pg.n, at });
    return s && !noScale(s.scale) ? s.scale : null;
  }

  async function measure(doc, p, st) {
    const op = String(p.op || '');
    const KINDS = { length: ['measure_distance', 2, 2], polylength: ['measure_perimeter', 2, 500], area: ['measure_area', 3, 500], count: ['measure_count_add', 1, 1000] };
    if (!KINDS[op]) refuse(`measure needs op: ${Object.keys(KINDS).join(', ')}.`);
    free(st);
    const { pages } = await pagesOf(doc);
    const pg = pageOf(doc, pages, p.page === undefined && pages.length === 1 ? 1 : p.page);
    const [name, min, max] = KINDS[op];
    const pts = paperPoints(pg, p.pts_paper, min, max, `measure ${op}`);
    const scale = await scaleAt(doc, pg, pts[0]);
    if (!scale && op !== 'count') refuse(`Page ${pg.n} has no scale where the measurement starts: set one first (scale op set with the drawing's scale, or op calibrate with a known length), or ask the person.`);
    const args = { doc: doc.doc, page: pg.n, points: pts };
    // (a length's, polylength's or area's line colour, a count's marks: as the classic's measure takes color)
    if (p.color !== undefined) {
      if (!isColor(p.color)) refuse('color: "#rrggbb"');
      args.color = p.color;
    }
    const before = new Set((await markupsOf(doc, pg.n)).map((r) => `${r.c.page}:${r.c.index}`));
    await tool(name, args, { show: true });
    const rows = await markupsOf(doc, pg.n);
    const r = rows.find((x) => !before.has(`${x.c.page}:${x.c.index}`)) || rows[rows.length - 1];
    const row = r ? markupRow(r) : { page: pg.n };
    if (op === 'count') row.measure = { value: pts.length, unit: 'items', words: `${pts.length}` };
    return ok({ measured: row, scale: scale ? scale.ratio : null, undo: ONE_STEP });
  }

  async function scale(doc, p, st) {
    const op = String(p.op || '');
    const ops = ['set', 'calibrate', 'zone', 'remove_zone'];
    if (!ops.includes(op)) refuse(`scale needs op: ${ops.join(', ')}.`);
    free(st);
    // rescale: the measurements already there are re-measured at the new scale in the same undo step (in the zone just set, or
    // for a page's own scale those outside its zones); without it each keeps its own
    const rescale = p.rescale === true;
    const re = rescale ? { rescale: true } : {};
    const { pages } = await pagesOf(doc);
    const words = () => { const s = String(p.scale || '').trim(); if (!s) refuse('scale needs scale: the drawing scale as words - 1/4" = 1\'-0", 1" = 20\', 1:50'); return s; };
    const remeasured = (got) => (rescale ? { remeasured: Number(got && got.remeasured) || 0 } : {});
    if (op === 'set') {
      if (!(Array.isArray(p.pages) && p.pages.length) && p.page === undefined) refuse('scale set needs pages (or page): the pages the scale is for.');
      const ns = pageList(doc, pages, p);
      const w = words();
      let set = null;
      let n = 0;
      for (const pn of ns) {
        const got = await tool('measure_scale', { doc: doc.doc, page: pn, scale: w, ...re }, { show: true });
        set = got && got.scale;
        n += Number(got && got.remeasured) || 0;
      }
      return ok({ scale: w, ratio: set ? set.ratio : null, pages: ns, rescaled: rescale, ...(rescale ? { remeasured: n } : {}), undo: steps(ns.length) });
    }
    const pg = pageOf(doc, pages, p.page === undefined && pages.length === 1 ? 1 : p.page);
    if (op === 'calibrate') {
      const pts = paperPoints(pg, p.pts_paper, 2, 2, 'scale calibrate');
      if (!(Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) > 3)) refuse('calibrate: the two points are too close together (at least 1/24 inch apart on the paper; farther is more exact).');
      const len = String(p.length ?? '').trim();
      if (!len) refuse('calibrate needs length: the real distance between the two points, 24\'-0", 18\'-6 1/2" or 120 (inches).');
      const distance = /^\d+(\.\d+)?$/.test(len) ? `${len}"` : len;
      const got = await tool('measure_scale', { doc: doc.doc, page: pg.n, points: pts, distance, ...re }, { show: true });
      return ok({ scale: got && got.scale ? `${got.scale.ratio} (${len} between the points)` : len, page: pg.n, rescaled: rescale, ...remeasured(got), undo: ONE_STEP });
    }
    if (op === 'remove_zone') {
      const id = String(p.id ?? '').trim();
      const { zones } = await zonesOf(doc, pg);
      const z = zones.find((x) => x.id.toLowerCase() === id.toLowerCase());
      if (!z) refuse(`remove_zone needs id: a scale zone of page ${pg.n} (read lists scales with their zones' ids${zones.length ? `: ${zones.map((x) => x.id).join(', ')}` : '; this page has none'}).`);
      await tool('measure_zone_remove', { doc: doc.doc, page: pg.n, zone: Number(z.id.slice(1)) }, { show: true });
      return ok({ removed_zone: z.id, name: z.name, page: pg.n, note: 'The measurements made in the zone keep its scale.', undo: ONE_STEP });
    }
    const box = paperBox(pg, p.box_paper, 'box_paper');
    const name = String(p.name || '').slice(0, 60) || 'Zone';
    const w = words();
    const got = await tool('measure_scale', { doc: doc.doc, page: pg.n, rect: ptBox(box), name, scale: w, ...re }, { show: true });
    // the program numbers its zones: the new one is read back (the newest of this name and box) to give its id
    const { zones } = await zonesOf(doc, pg);
    const off = (b) => (b ? Math.max(...b.map((v, i) => Math.abs(v - box[i]))) : Infinity);
    const z = [...zones].reverse().filter((x) => x.name === name).sort((a, b) => off(a.box_paper) - off(b.box_paper))[0] || null;
    return ok({ zone: { id: z ? z.id : null, name, scale: w, ratio: got && got.scale ? got.scale.ratio : null, box_paper: z && z.box_paper ? z.box_paper : box.map(r3) }, page: pg.n, rescaled: rescale, ...remeasured(got), undo: ONE_STEP });
  }

  async function pagesAction(doc, p, st) {
    const op = String(p.op || '');
    const ops = ['rotate', 'delete', 'insert_blank', 'move', 'duplicate'];
    if (!ops.includes(op)) refuse(`pages needs op: ${ops.join(', ')}.`);
    free(st);
    const { pages } = await pagesOf(doc);
    const total = async () => (await pagesOf(doc)).pages.length;
    if (op === 'insert_blank') {
      const after = p.after === undefined ? pages.length : p.after;
      const at = after === 0 || after === '0' ? 0 : pageOf(doc, pages, after, 'after').n;
      const prev = pages[Math.max(0, at - 1)];
      let [w, h] = prev ? [prev.w, prev.h] : [36 * PT, 24 * PT];
      if (p.size !== undefined) {
        const NAMED = { letter: [8.5, 11], tabloid: [11, 17], 'arch d': [36, 24], 'arch e': [48, 36], 'arch e1': [42, 30] };
        const k = String(p.size).trim().toLowerCase();
        const m = /^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)$/.exec(k);
        const sz = NAMED[k] || (m ? [Number(m[1]), Number(m[2])] : null);
        if (!sz || !(sz[0] >= 1 && sz[1] >= 1 && sz[0] <= 200 && sz[1] <= 200)) refuse('size: letter, tabloid, arch d, arch e, arch e1 or "36x24" (inches)');
        [w, h] = [sz[0] * PT, sz[1] * PT];
      }
      await tool('page_insert_blank', { doc: doc.doc, at: at + 1, width: w, height: h }, { show: true });
      return ok({ inserted: at + 1, size_in: [r2(w / PT), r2(h / PT)], pages_total: await total(), undo: ONE_STEP });
    }
    const ns = pageList(doc, pages, p);
    if (op === 'rotate') {
      if (![90, 180, 270].includes(Number(p.degrees))) refuse('rotate needs degrees: 90, 180 or 270 (clockwise).');
      await tool('page_rotate', { doc: doc.doc, pages: ns, degrees: Number(p.degrees) }, { show: true });
      return ok({ rotated: ns, degrees: Number(p.degrees), undo: ONE_STEP });
    }
    if (op === 'delete') {
      if (ns.length >= pages.length) refuse('A PDF keeps at least one page: AI control does not delete every page (the person closes the file instead).');
      await tool('page_delete', { doc: doc.doc, pages: ns }, { show: true });
      return ok({ deleted: ns, pages_total: await total(), note: 'Their markups went with them.', undo: ONE_STEP });
    }
    if (op === 'duplicate') {
      await tool('page_duplicate', { doc: doc.doc, pages: ns }, { show: true });
      return ok({ duplicated: ns, pages_total: await total(), undo: ONE_STEP });
    }
    const to = Math.round(Number(p.to));
    if (!(to >= 1 && to <= pages.length)) refuse(`move needs to: the new place, 1 to ${pages.length}.`);
    await tool('page_move', { doc: doc.doc, pages: ns, to }, { show: true });
    return ok({ moved: ns.map((_, i) => Math.min(to + i, pages.length)), pages_total: await total(), undo: ONE_STEP });
  }

  async function sheets(doc, p, st) {
    free(st);
    const { pages } = await pagesOf(doc);
    const pg = pageOf(doc, pages, p.page);
    if (p.number === undefined && p.title === undefined) refuse('sheets needs number and/or title ("" clears one).');
    // a sheet number is the page's label ("" gives the page its plain number back); a title is kept on the page ("" takes it
    // off). The program refuses a number another page carries.
    const args = { doc: doc.doc, page: pg.n };
    if (p.number !== undefined) args.sheet_number = String(p.number).trim().slice(0, 40);
    if (p.title !== undefined) args.title = String(p.title).trim().slice(0, 200);
    await tool('sheet_set', args, { show: true });
    const now2 = (await pagesOf(doc)).pages[pg.n - 1];
    return ok({ page: pg.n, sheet: now2 ? now2.sheet : null, title: now2 ? now2.title : null, undo: ONE_STEP });
  }

  /** CSV of every markup, measurements included (what the classic Export Markups (CSV) writes, in the new program's words). */
  async function markupsCsv(doc) {
    const rows = await markupsOf(doc, null);
    const q = (v) => { const s = String(v ?? ''); return /^[=+\-@\t\r]/.test(s) ? `"'${s.replace(/"/g, '""')}"` : /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const lines = [['Page', 'Type', 'Text', 'Author', 'Status', 'Color', 'Replies', 'Measurement', 'Value', 'Unit'].join(',')];
    for (const r of rows) {
      const m = markupRow(r);
      lines.push([m.page, m.type, m.text || '', m.author, m.status, m.color || '', m.replies, m.measure ? m.measure.words : '', m.measure && m.measure.value !== null ? m.measure.value : '', m.measure ? m.measure.unit : ''].map(q).join(','));
    }
    return { text: lines.join('\r\n') + '\r\n', count: rows.length };
  }

  async function exportAction(doc, p, st) {
    const FORMATS = ['pdf', 'extract', 'csv', 'takeoff', 'fdf'];
    const format = String(p.format || '');
    if (!FORMATS.includes(format)) refuse(`export needs format: ${FORMATS.join(', ')}.`);
    const path = String(p.path || '');
    const ext = { pdf: 'pdf', extract: 'pdf', csv: 'csv', takeoff: 'json', fdf: 'fdf' }[format];
    if (!path || !(/^[a-zA-Z]:[\\/]/.test(path) || path.startsWith('/') || path.startsWith('\\\\'))) refuse(`export needs path: the absolute path of the .${ext} file to write.`);
    if (!new RegExp(`\\.${ext}$`, 'i').test(path)) refuse(`A ${format} export is a .${ext} file: end path with .${ext}.`);
    // (onto ANY file open in the program, however its path is spelled: C:\x\..\Drawing.pdf is C:\Drawing.pdf)
    const target = fileKey(path);
    const openHere = ((st && st.documents) || []).find((d) => pathFor(d) && fileKey(pathFor(d)) === target);
    if (openHere) refuse(openHere.doc === doc.doc ? 'That is the open file itself: export writes another file. Saving over the open file is save (the person\'s decision).' : `${baseName(pathFor(openHere))} is open in AlmostPDF: export writes another file, never one that is open.`);
    free(st);
    const b64 = (s) => { const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
    let data, what;
    if (format === 'pdf' || format === 'extract') {
      let ns = null;
      if (format === 'extract') { const { pages } = await pagesOf(doc); ns = pageList(doc, pages, p, 'extract'); }
      const got = await request('doc.export', { doc: doc.doc, format, ...(ns ? { pages: ns } : {}), ...(p.flatten === true && format === 'pdf' ? { flatten: true } : {}) });
      data = b64(got.base64);
      what = ns ? `${ns.length} page${ns.length === 1 ? '' : 's'}` : p.flatten === true ? 'a flattened copy' : 'a copy with the markups';
    } else if (format === 'fdf') {
      const n = (await markupsOf(doc, null)).length;
      if (!n) refuse(`${fileRow(doc).name} has no markups to export.`);
      data = b64((await request('doc.export', { doc: doc.doc, format: 'fdf' })).base64);
      what = `${n} markup${n === 1 ? '' : 's'}`;
    } else if (format === 'takeoff') {
      data = b64((await request('doc.export', { doc: doc.doc, format: 'takeoff' })).base64);
      what = 'the measurements';
    } else {
      const csv = await markupsCsv(doc);
      data = new TextEncoder().encode('﻿' + csv.text);
      what = `${csv.count} markup${csv.count === 1 ? '' : 's'}`;
    }
    let w;
    try { w = await deps.writeFile({ path, data, overwrite: p.overwrite === true }); } catch (e) {
      const m = String((e && e.message) || e);
      refuse(/already exists/.test(m) ? `${baseName(path)} already exists: use another name, or ask the person before overwrite: true.` : `${baseName(path)} could not be written: ${m}`);
    }
    return ok({ wrote: (w && w.path) || path, bytes: (w && w.size) ?? data.length, what, ...(format === 'pdf' || format === 'extract' ? { note: 'The open file is unchanged and still has its unsaved changes, if any.' } : {}) });
  }

  async function save(doc, p, st) {
    if (p.confirmed_by_person !== true) refuse('Saving writes over the person\'s own PDF: that is the person\'s decision. Refused unless confirmed_by_person: true because the person said to save it now. To keep a copy without asking, export format pdf to another path.');
    const file = pathFor(doc);
    if (!file) refuse(`${doc.name} has never been saved: export format pdf writes it to a path.`);
    if (!doc.dirty) return ok({ saved: false, note: `${fileRow(doc).name} has no unsaved changes.` });
    free(st);
    const done = await deps.save(doc.doc);
    if (!done) refuse(`${fileRow(doc).name} could not be saved.`);
    // the program says the document is saved a frame or two after the file is written: wait for it, so a close right after
    // the save is not refused for unsaved changes
    for (const t0 = now(); now() - t0 < 10000; await sleep(200)) {
      const d = ((await uiState()).documents || []).find((x) => x.doc === doc.doc);
      if (!d || !d.dirty) break;
    }
    return ok({ saved: file, note: 'Saved over the file, as the person said.' });
  }

  async function undo(doc, action, st) {
    free(st);
    const r = await tool(action === 'undo' ? 'edit_undo' : 'edit_redo', { doc: doc.doc }, { show: true });
    const d = (r && r.document) || {};
    return ok({ [action === 'undo' ? 'undone' : 'redone']: r && (r.undone || r.redone), can_undo: !!d.undo, can_redo: !!d.redo });
  }

  // ───────────────────────────── one call ─────────────────────────────

  async function run({ method, params } = {}) {
    if (method !== 'almostpdf') return fail(`AlmostPDF answers the almostpdf tool only (not "${method}").`);
    const p = params && typeof params === 'object' ? params : {};
    const action = p.action || 'state';
    if (!ACTIONS.includes(action)) return fail(`Unknown action "${action}". The actions are: ${ACTIONS.join(', ')}.`);
    if (action === 'state') return state();
    if (action === 'open') return open(p);
    const st = await uiState();
    const doc = docOf(st, p.file);
    if (!doc) return fail((st.documents || []).length ? `No open file is "${p.file}": state lists the open files.` : 'No PDF is open in AlmostPDF. Call open with the absolute path of a PDF on this PC.');
    if (aiState(doc) !== 'clear') return fail(`${fileRow(doc).name} was not opened by AI control. Call open with its path.`);
    switch (action) {
      case 'close': return close(doc, st);
      case 'read': return read(doc, p);
      case 'look': return look(doc, p);
      case 'find': return find(doc, p);
      case 'text': return text(doc, p);
      case 'markup': return markup(doc, p, st);
      case 'measure': return measure(doc, p, st);
      case 'scale': return scale(doc, p, st);
      case 'pages': return pagesAction(doc, p, st);
      case 'sheets': return sheets(doc, p, st);
      case 'export': return exportAction(doc, p, st);
      case 'save': return save(doc, p, st);
      default: return undo(doc, action, st);
    }
  }

  /** One call after the one before it. -> { ok, result } | { ok: false, error } */
  function call(req) {
    const go = chain.then(() => run(req)).catch((err) => (err instanceof Refused ? fail(err.message) : fail(String((err && err.message) || err))));
    chain = go.catch(() => {});
    return go;
  }
  return { call, opened };
}

