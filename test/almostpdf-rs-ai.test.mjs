// AI control of the new AlmostPDF preview (src/almostpdf-rs/ai.js): every action of the classic `almostpdf` tool mapped onto the
// new program's control channel, with a stand-in for window.pdfcraft.request that records the calls and answers as the program
// does (its tool.call answers, doc.export, ui.state). Places go in and come back as _paper inches (the program's points / 72).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewAi, ftIn, inchesOf, measureOf, STAMPS, NOT_YET } from '../src/almostpdf-rs/ai.js';
import { PDF_TOOLS, PDF_ACTIONS } from '../src/automation/pdf-tools.js';

const PATH = 'C:\\Users\\me\\Drawings\\Sample Set.pdf';
/** Two of the shop's symbols as symbol_list gives them (real and paper sizes in inches). */
const SYMBOLS = [
  { id: 'fire-damper', name: 'Fire damper (FD)', text: 'FD', real_in: [12, 12], paper_in: [0.4, 0.4] },
  { id: 'thermostat', name: 'Thermostat (T)', text: 'T', real_in: null, paper_in: [0.25, 0.25] },
];

/** A stand-in program with one open 36" x 24" set of two sheets. */
function fakeProgram() {
  const p = {
    calls: [],
    docs: [{ doc: 7, name: 'Sample Set.pdf', path: null, pages: 2, dirty: false, active: true, tab: 0 }],
    labels: ['1', '2'],
    titles: [null, null],
    comments: [],
    zones: {}, // page -> [{ zone, name, rect, scale }]
    measures: [],
    scales: {}, // page -> scale
    dialog: null,
    undo: [],
  };
  const json = (value) => ({ content: [{ type: 'json', value }], changed: [], opened: [], closed: [] });
  // (what the program answers where a page sets no scale: true size in inches)
  const DEFAULT_SCALE = { x: 1 / 72, y: 1 / 72, unit: 'in', ratio: '1 pt = 0.013888888888888888 in', distance_factor: 1, area_unit: 'in^2', area_factor: 1, precision: 2 };
  p.tools = {
    doc_info: () => ({ pages: p.labels.map((label, i) => ({ page: i + 1, label, title: p.titles[i], width: 2592, height: 1728, rotation: 0 })), outline: [{ title: 'Plans', page: 1, children: [] }] }),
    doc_list: () => ({ documents: p.docs }),
    doc_close: (a) => { p.docs = p.docs.filter((d) => d.doc !== a.doc); return {}; },
    comment_list: (a) => ({ count: p.comments.length, comments: p.comments.filter((c) => !a.page || c.page === a.page) }),
    measure_list: (a) => ({ measurements: p.measures.filter((m) => !a.page || m.page === a.page) }),
    measure_count_list: () => ({ counts: [] }),
    text_find: (a) => ({ query: a.query, count: 1, matches: /mech/i.test(a.query) ? [{ page: 1, text: 'MECHANICAL', rects: [[2322.72, 670.68, 2414.45, 687.53]] }] : [] }),
    text_lines: (a) => ({ page: a.page, lines: [{ line: 1, text: 'SAMPLE MECHANICAL SET', rect: [2262, 670.68, 2445.6, 687.53] }, { line: 2, text: '\u0001\u0002\u0003', rect: [10, 10, 20, 20] }] }),
    comment_add: (a) => {
      if (['cloudplus', 'delta', 'symbol'].includes(a.type)) return p.classicAdd(a);
      const types = { rectangle: 'Square', oval: 'Circle', cloud: 'Polygon', textbox: 'FreeText', note: 'Text', stamp: 'Stamp', highlight: 'Highlight', callout: 'FreeText', line: 'Line', arrow: 'Line' };
      const index = p.comments.filter((c) => c.page === a.page).length + 1;
      const rect = a.rect || (a.at ? [a.at[0] - 20, a.at[1] - 10, a.at[0] + 20, a.at[1] + 10] : a.points ? [Math.min(...a.points.map((q) => q[0])), Math.min(...a.points.map((q) => q[1])), Math.max(...a.points.map((q) => q[0])), Math.max(...a.points.map((q) => q[1]))] : [0, 0, 1, 1]);
      p.comments.push({ id: `c${p.comments.length + 1}`, page: a.page, index, type: types[a.type] || a.type, contents: a.contents || null, rect, color: a.color || '#ff0000', status: 'none', replies: [], author: 'me', locked: false });
      p.docs[0].dirty = true;
      p.undo.push('Add comment');
      return { comment: { id: `c${p.comments.length}`, page: a.page, index } };
    },
    comment_set_status: (a) => { p.comments.find((c) => c.id === a.id).status = a.status === 'question' ? 'Question' : a.status; return {}; },
    comment_edit: (a) => { const c = p.comments.find((x) => x.id === a.id); if (a.contents !== undefined) c.contents = a.contents; if (a.color) c.color = a.color; return {}; },
    symbol_list: (a) => {
      const sc = a.page ? p.scales[a.page] : null;
      const per = sc && sc.x ? sc.x * 12 : null; // real inches a point stands for (x is feet a point)
      return { count: SYMBOLS.length, symbols: SYMBOLS.map((s) => ({ ...s, ...(a.page ? { size_pt: s.real_in && per ? s.real_in.map((v) => v / per) : s.paper_in.map((v) => v * 72), to_scale: !!(s.real_in && per) } : {}) })) };
    },
    sheet_set: (a) => {
      if (a.sheet_number) { const twin = p.labels.findIndex((l, i) => i !== a.page - 1 && l.toUpperCase() === a.sheet_number.toUpperCase() && l !== String(i + 1)); if (twin >= 0) throw new Error(`page ${twin + 1} carries the sheet number ${a.sheet_number} already`); }
      if (a.sheet_number !== undefined) p.labels[a.page - 1] = a.sheet_number || String(a.page);
      if (a.title !== undefined) p.titles[a.page - 1] = a.title || null;
      return { page: a.page, label: p.labels[a.page - 1], title: p.titles[a.page - 1] };
    },
    measure_zones: (a) => ({ page: a.page, scale: p.scales[a.page] ? p.scales[a.page].ratio : null, zones: p.zones[a.page] || [] }),
    measure_zone_remove: (a) => {
      const list = p.zones[a.page] || [];
      const z = list.find((x) => x.zone === a.zone);
      if (!z) throw new Error(`page ${a.page} has no such scale zone`);
      p.zones[a.page] = list.filter((x) => x !== z);
      return { removed: z };
    },
    comment_delete: (a) => { p.comments = p.comments.filter((c) => c.id !== a.id); return {}; },
    measure_scale: (a) => {
      if (a.rect) {
        const list = (p.zones[a.page] ||= []);
        const ratio = a.scale;
        list.push({ zone: list.length + 1, name: a.name, rect: a.rect, scale: ratio });
        // with rescale, the measurements starting in the zone take its scale
        const n = a.rescale ? p.measures.filter((m) => m.page === a.page && m.at[0] >= a.rect[0] && m.at[0] <= a.rect[2] && m.at[1] >= a.rect[1] && m.at[1] <= a.rect[3]).length : 0;
        return { scale: { ...DEFAULT_SCALE, ratio }, rescaled: !!a.rescale, ...(a.rescale ? { remeasured: n } : {}) };
      }
      if (a.scale || a.points) {
        p.scales[a.page] = { ...DEFAULT_SCALE, x: 1 / 18, unit: 'ft', ratio: '1/4" = 1\'-0"', formats: { distance: [] } };
        return { scale: p.scales[a.page], rescaled: !!a.rescale, ...(a.rescale ? { remeasured: p.measures.filter((m) => m.page === a.page).length } : {}) };
      }
      return { scale: p.scales[a.page] || DEFAULT_SCALE };
    },
    measure_distance: (a) => {
      const index = p.comments.filter((c) => c.page === a.page).length + 1;
      const len = Math.hypot(a.points[1][0] - a.points[0][0], a.points[1][1] - a.points[0][1]) / 18; // feet at 1/4" = 1'-0"
      p.comments.push({ id: `m${index}`, page: a.page, index, type: 'Line', rect: [...a.points[0], ...a.points[1]], status: 'none', replies: [], author: 'me' });
      p.measures.push({ page: a.page, index, at: a.points[0], reading: { kind: 'distance', value: len, unit: 'ft', label: ftIn(len * 12) } });
      return {};
    },
    page_rotate: () => ({}),
    page_delete: () => ({}),
    edit_undo: () => ({ undone: p.undo.pop() || 'Nothing', document: { undo: p.undo.length ? 'x' : null, redo: 'Add comment' } }),
    page_render: (a) => ({ content: [{ type: 'png', base64: 'AAAA', width: Math.round(36 * a.dpi), height: Math.round(24 * a.dpi) }] }),
  };
  // Cloud+, delta and symbol: drawn and kept as the classic does; comment_list names them in `kind` (Polygon / Stamp subtypes)
  p.classicAdd = (a) => {
    const index = p.comments.filter((c) => c.page === a.page).length + 1;
    let rect;
    let type = 'Polygon';
    if (a.type === 'cloudplus') {
      const xs = [...a.points.map((q) => q[0]), a.rect[0], a.rect[2]], ys = [...a.points.map((q) => q[1]), a.rect[1], a.rect[3]];
      rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    } else if (a.type === 'delta') rect = a.rect || [a.at[0] - 11.5, a.at[1] - 10, a.at[0] + 11.5, a.at[1] + 10];
    else {
      type = 'Stamp';
      const def = SYMBOLS.find((s) => s.id === a.symbol);
      if (!def) throw new Error(`there is no symbol "${a.symbol}" (see symbol_list)`);
      const sc = p.scales[a.page];
      const size = def.real_in && sc ? def.real_in.map((v) => v / (sc.x * 12)) : def.paper_in.map((v) => v * 72);
      rect = a.rect || [a.at[0] - size[0] / 2, a.at[1] - size[1] / 2, a.at[0] + size[0] / 2, a.at[1] + size[1] / 2];
    }
    const id = `k${p.comments.length + 1}`;
    p.comments.push({ id, page: a.page, index, type, kind: a.type, contents: a.contents ?? (a.type === 'symbol' ? SYMBOLS.find((s) => s.id === a.symbol).text : null), rect, color: a.color || '#e0201b', status: 'none', replies: [], author: 'me', locked: false });
    p.docs[0].dirty = true;
    p.undo.push('Add comment');
    return { comment: { id, page: a.page, index, kind: a.type, rect } };
  };
  p.request = async (method, params) => {
    p.calls.push({ method, params });
    if (method === 'ui.state') return { documents: p.docs, dialog: p.dialog };
    if (method === 'doc.export') return { base64: Buffer.from(`%PDF ${params.format}`).toString('base64') };
    if (method !== 'tool.call') throw new Error(`unknown method ${method}`);
    const f = p.tools[params.name];
    if (!f) throw new Error(`fake: no tool ${params.name}`);
    // show: true brings the document to the front, as the program does
    if (params.show && params.args && p.docs.some((d) => d.doc === params.args.doc)) for (const d of p.docs) d.active = d.doc === params.args.doc;
    const out = f(params.args || {});
    return out && out.content ? out : json(out);
  };
  p.toolCalls = (name) => p.calls.filter((c) => c.method === 'tool.call' && c.params.name === name).map((c) => c.params.args);
  return p;
}

function setup(over = {}) {
  const prog = fakeProgram();
  const written = [];
  const files = new Map([['Sample Set.pdf', PATH]]);
  const deps = {
    request: prog.request,
    pathOf: (name) => files.get(name) || '',
    openFile: async () => {},
    writeFile: async (a) => { if (written.some((w) => w.path === a.path) && !a.overwrite) throw new Error('already exists'); written.push(a); return { path: a.path, size: a.data.length }; },
    save: async () => true,
    crop: async (b64, box, maxPx) => ({ base64: 'CROP', width: Math.min(maxPx, box[2] - box[0]), height: Math.min(maxPx, box[3] - box[1]), box }),
    sleep: async () => {},
    ...over,
  };
  const ai = createPreviewAi(deps);
  const call = (params) => ai.call({ method: 'almostpdf', params });
  return { prog, ai, call, written, deps };
}

async function opened(over) {
  const s = setup(over);
  const r = await s.call({ action: 'open', path: PATH });
  assert.equal(r.ok, true, r.error);
  return s;
}

test('the tool the AI sees is the classic one: same actions, and the preview answers every one of them', () => {
  assert.deepEqual(PDF_ACTIONS, ['state', 'open', 'close', 'read', 'look', 'find', 'text', 'markup', 'measure', 'scale', 'pages', 'sheets', 'export', 'save', 'undo', 'redo']);
  assert.equal(PDF_TOOLS[0].name, 'almostpdf');
});

test('state lists the open files; a file AI control did not open is not read', async () => {
  const { call } = setup();
  const st = await call({ action: 'state' });
  assert.equal(st.result.files[0].ai, 'not opened by AI control');
  assert.equal(st.result.files[0].path, undefined, 'nothing of what is in it');
  const r = await call({ action: 'read' });
  assert.match(r.error, /was not opened by AI control/);
});

test('open: an open file is shown again, a new one is handed to the host and waited for', async () => {
  const { call, prog } = setup();
  const r = await call({ action: 'open', path: PATH });
  assert.equal(r.result.opened.name, 'Sample Set.pdf');
  assert.equal(r.result.opened.ai, 'clear');
  // a file that is not open yet: the host opens it, the answer comes once the program lists it
  const other = 'C:\\Users\\me\\Drawings\\Other.pdf';
  let asked = '';
  const s2 = setup({ openFile: async (p) => { asked = p; } });
  s2.prog.docs = [];
  const req = s2.prog.request;
  let polls = 0;
  s2.deps.request = async (m, params) => { if (m === 'ui.state' && ++polls === 3) s2.prog.docs = [{ doc: 9, name: 'Other.pdf', pages: 1, dirty: false, active: true }]; return req(m, params); };
  const ai = createPreviewAi({ ...s2.deps, pathOf: (n) => (n === 'Other.pdf' ? other : '') });
  const o = await ai.call({ method: 'almostpdf', params: { action: 'open', path: other } });
  assert.equal(asked, other);
  assert.equal(o.result.opened.file, '9');
  assert.ok(prog.calls.length > 0);
});

test('open: a file opened behind the one shown comes to the front, and the calls after it are about it, even under the same name', async () => {
  // the person's document 7 was opened as Plan.pdf and saved as Copy.pdf (the program keeps the name it was opened under); AI
  // control opens Plan.pdf itself: a second document of that name, which the program opens behind the one shown
  const plan = 'C:\\Users\\me\\Drawings\\Plan.pdf';
  const copy = 'C:\\Users\\me\\Drawings\\Copy.pdf';
  const byDoc = new Map([[7, copy]]);
  const s = setup({ openFile: async () => { s.prog.docs.push({ doc: 8, name: 'Plan.pdf', pages: 1, dirty: false, active: false }); byDoc.set(8, plan); } });
  s.prog.docs = [{ doc: 7, name: 'Plan.pdf', pages: 1, dirty: true, active: true }];
  const ai = createPreviewAi({ ...s.deps, pathOf: (name, doc) => byDoc.get(doc) || '' });
  const call = (params) => ai.call({ method: 'almostpdf', params });
  const o = await call({ action: 'open', path: plan });
  assert.equal(o.result.opened.file, '8');
  assert.equal(o.result.opened.shown, true, 'it is the one shown');
  assert.equal(s.prog.docs.find((d) => d.doc === 8).active, true);
  await call({ action: 'find', text: 'mechanical' });
  assert.deepEqual(s.prog.toolCalls('text_find').map((a) => a.doc), [8], 'find with no file named reads the one AI control opened');
  const st = await call({ action: 'state' });
  assert.equal(st.result.files.find((f) => f.file === '7').ai, 'not opened by AI control', 'the person\'s document is still not AI control\'s');
  const c = await call({ action: 'close' });
  assert.equal(c.result.closed, 'Plan.pdf');
  assert.deepEqual(s.prog.docs.map((d) => d.doc), [7], 'the person\'s document stays open');
});

test('find and text: the program\'s points come back as _paper inches, the hit with its whole line', async () => {
  const { call } = await opened();
  const f = await call({ action: 'find', text: 'mechanical' });
  assert.equal(f.result.total, 1);
  assert.equal(f.result.hits[0].line, 'SAMPLE MECHANICAL SET');
  assert.deepEqual(f.result.hits[0].box_paper, [32.26, 9.315, 33.534, 9.549]);
  const none = await call({ action: 'find', text: 'nothing here' });
  assert.match(none.result.note, /No hit/);
  const t = await call({ action: 'text', page: 1 });
  assert.equal(t.result.lines[0].text, 'SAMPLE MECHANICAL SET');
  assert.equal(t.result.unreadable_lines, 1, 'a line in a font that names nothing is counted, not given');
  const inBox = await call({ action: 'text', page: 1, box_paper: [0, 0, 5, 5] });
  assert.equal(inBox.result.total, 0, 'box_paper keeps the lines whose middle is inside it');
});

test('markup add: each kind goes to comment_add in points, comes back in inches', async () => {
  const { call, prog } = await opened();
  const rect = await call({ action: 'markup', op: 'add', type: 'rect', page: 1, rect_paper: [1, 0.8, 6, 2.4] });
  assert.equal(rect.ok, true, rect.error);
  assert.deepEqual(prog.toolCalls('comment_add')[0], { doc: 7, page: 1, type: 'rectangle', rect: [72, 57.6, 432, 172.8] });
  assert.equal(rect.result.added.type, 'rect');
  assert.deepEqual(rect.result.added.box_paper, [1, 0.8, 6, 2.4]);
  const cloud = await call({ action: 'markup', op: 'add', type: 'cloud', page: 1, rect_paper: [8, 4, 14, 7] });
  assert.equal(prog.toolCalls('comment_add')[1].points.length, 4, 'a cloud round a box goes round its four corners');
  assert.equal(cloud.result.added.type, 'cloud');
  const callout = await call({ action: 'markup', op: 'add', type: 'callout', page: 1, rect_paper: [8, 8, 13, 8.8], pts_paper: [[3, 2.8]], text: 'ADD DAMPER' });
  assert.deepEqual(prog.toolCalls('comment_add')[2].to, [216, 201.6]);
  assert.equal(callout.ok, true);
  const inside = await call({ action: 'markup', op: 'add', type: 'callout', page: 1, rect_paper: [8, 8, 13, 8.8], pts_paper: [[9, 8.4]], text: 'X' });
  assert.match(inside.error, /inside the text box/);
  const hl = await call({ action: 'markup', op: 'add', type: 'highlight', page: 1, text: 'MECHANICAL' });
  assert.equal(prog.toolCalls('comment_add').at(-1).find, 'MECHANICAL');
  assert.equal(hl.ok, true);
  const miss = await call({ action: 'markup', op: 'add', type: 'highlight', page: 1, text: 'NOT THERE' });
  assert.match(miss.error, /not text AlmostPDF can read/);
  const off = await call({ action: 'markup', op: 'add', type: 'rect', page: 1, rect_paper: [40, 1, 41, 2] });
  assert.match(off.error, /off the page: it is 36 x 24 inches/);
  const approved = await call({ action: 'markup', op: 'add', type: 'stamp', page: 1, stamp: 'approved', at_paper: [20, 18] });
  assert.match(approved.error, /only the person places it/);
  const unknown = await call({ action: 'markup', op: 'add', type: 'stamp', page: 1, stamp: 'for-review', at_paper: [20, 18] });
  assert.match(unknown.error, /draft/, 'the refusal lists the stamps there are');
  const draft = await call({ action: 'markup', op: 'add', type: 'stamp', page: 1, stamp: 'draft', at_paper: [20, 16] });
  assert.deepEqual(prog.toolCalls('comment_add').at(-1).at, [1440, 1152]);
  assert.equal(draft.result.added.stamp, 'draft');
});

test('markup status, delete and the dialog the person has open', async () => {
  const { call, prog } = await opened();
  const a = await call({ action: 'markup', op: 'add', type: 'rect', page: 1, rect_paper: [1, 1, 2, 2] });
  const b = await call({ action: 'markup', op: 'add', type: 'rect', page: 1, rect_paper: [3, 1, 4, 2] });
  const ids = [a.result.added.id, b.result.added.id];
  const st = await call({ action: 'markup', op: 'status', ids, status: 'Accepted' });
  assert.equal(st.result.markups, 2);
  assert.deepEqual(prog.toolCalls('comment_set_status').map((x) => x.status), ['accepted', 'accepted']);
  const read = await call({ action: 'read', lists: ['markups'] });
  assert.equal(read.result.markups[0].status, 'Accepted');
  // (0.126.0) the Question status: the program's own 'question', read back as Question
  const q = await call({ action: 'markup', op: 'status', ids: [ids[1]], status: 'Question' });
  assert.equal(q.ok, true, q.error);
  assert.equal(prog.toolCalls('comment_set_status').at(-1).status, 'question');
  const again = await call({ action: 'read', lists: ['markups'] });
  assert.deepEqual(again.result.markups.map((m) => m.status), ['Accepted', 'Question']);
  const del = await call({ action: 'markup', op: 'delete', ids: [ids[0]] });
  assert.equal(del.result.deleted, 1);
  const gone = await call({ action: 'markup', op: 'delete', ids: ['nope'] });
  assert.match(gone.error, /There is no markup nope/);
  prog.dialog = 'print';
  const busy = await call({ action: 'markup', op: 'add', type: 'rect', page: 1, rect_paper: [1, 1, 2, 2] });
  assert.match(busy.error, /A dialog is open on the person's screen/);
});

test('measure: refused on a page with no scale, then measured at the scale set from the drawing\'s words', async () => {
  const { call, prog } = await opened();
  const no = await call({ action: 'measure', op: 'length', page: 2, pts_paper: [[2, 10], [12, 10]] });
  assert.match(no.error, /has no scale where the measurement starts/);
  const set = await call({ action: 'scale', op: 'set', pages: [2], scale: '1/4" = 1\'-0"' });
  assert.deepEqual(set.result.pages, [2]);
  assert.equal(prog.toolCalls('measure_scale').at(-1).scale, '1/4" = 1\'-0"');
  const len = await call({ action: 'measure', op: 'length', page: 2, pts_paper: [[2, 10], [12, 10]] });
  assert.deepEqual(prog.toolCalls('measure_distance')[0].points, [[144, 720], [864, 720]]);
  assert.equal(len.result.measured.measure.words, '40\'-0"');
  assert.equal(len.result.measured.measure.value, 480, 'the value in inches, as the classic tool gives it');
  assert.equal(len.result.measured.type, 'm-length');
  const totals = await call({ action: 'read', lists: ['scales', 'totals'] });
  assert.equal(totals.result.scales[0].page, 2);
  assert.equal(totals.result.totals[0].words, '40\'-0"');
  const colored = await call({ action: 'measure', op: 'length', page: 2, pts_paper: [[2, 11], [12, 11]], color: '#0000ff' });
  assert.equal(colored.ok, true, colored.error);
  assert.equal(prog.toolCalls('measure_distance').at(-1).color, '#0000ff', 'a length takes the colour asked for, as in the classic');
  const badColor = await call({ action: 'measure', op: 'length', page: 2, pts_paper: [[2, 12], [12, 12]], color: 'blue' });
  assert.match(badColor.error, /#rrggbb/);
  const zone = await call({ action: 'scale', op: 'zone', page: 2, box_paper: [20, 2, 30, 10], name: 'ENLARGED PLAN', scale: '1/2" = 1\'-0"' });
  assert.deepEqual(prog.toolCalls('measure_scale').at(-1).rect, [1440, 144, 2160, 720]);
  assert.equal(zone.result.zone.name, 'ENLARGED PLAN');
  assert.equal(zone.result.zone.id, 'z1', 'the new zone\'s number is read back from measure_zones');
  assert.deepEqual(zone.result.zone.box_paper, [20, 2, 30, 10]);
  assert.equal(zone.result.rescaled, false);
  assert.equal(prog.toolCalls('measure_scale').at(-1).rescale, undefined, 'no rescale unless asked');
});

test('scale: zones listed with their ids, rescale re-measures in the same step, remove_zone takes a zone off by its id', async () => {
  const { call, prog } = await opened();
  await call({ action: 'scale', op: 'set', pages: [1], scale: '1/4" = 1\'-0"' });
  await call({ action: 'measure', op: 'length', page: 1, pts_paper: [[21, 3], [25, 3]] });
  // a zone over the measurement, with rescale: measure_scale takes rescale and says how many it re-measured
  const z = await call({ action: 'scale', op: 'zone', page: 1, box_paper: [20, 2, 30, 10], name: 'ENLARGED PLAN', scale: '1/2" = 1\'-0"', rescale: true });
  assert.equal(z.ok, true, z.error);
  assert.equal(prog.toolCalls('measure_scale').at(-1).rescale, true);
  assert.equal(z.result.rescaled, true);
  assert.equal(z.result.remeasured, 1);
  const set = await call({ action: 'scale', op: 'set', pages: [1], scale: '1/4" = 1\'-0"', rescale: true });
  assert.equal(prog.toolCalls('measure_scale').at(-1).rescale, true);
  assert.equal(set.result.rescaled, true);
  assert.equal(set.result.remeasured, 1);
  const cal = await call({ action: 'scale', op: 'calibrate', page: 1, pts_paper: [[1, 20], [5, 20]], length: '16\'-0"', rescale: true });
  assert.equal(prog.toolCalls('measure_scale').at(-1).rescale, true);
  assert.equal(cal.result.rescaled, true);
  // read scales: the page's own scale and its zones (z<number>, box in inches)
  const r = await call({ action: 'read', lists: ['scales', 'pages'] });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.result.scales, [{ page: 1, scale: '1/4" = 1\'-0"', zones: [{ id: 'z1', name: 'ENLARGED PLAN', scale: '1/2" = 1\'-0"', box_paper: [20, 2, 30, 10] }] }]);
  assert.equal(r.result.scales_note, undefined, 'no note that zones are not listed');
  assert.equal(r.result.pages[0].zones, 1);
  assert.equal(r.result.pages[0].scale, '1/4" = 1\'-0"');
  // remove_zone by its id
  const bad = await call({ action: 'scale', op: 'remove_zone', page: 1, id: 'z9' });
  assert.match(bad.error, /remove_zone needs id: a scale zone of page 1 .*z1/);
  const rz = await call({ action: 'scale', op: 'remove_zone', page: 1, id: 'z1' });
  assert.equal(rz.ok, true, rz.error);
  assert.deepEqual(prog.toolCalls('measure_zone_remove')[0], { doc: 7, page: 1, zone: 1 });
  assert.equal(rz.result.removed_zone, 'z1');
  const after = await call({ action: 'read', lists: ['scales'] });
  assert.deepEqual(after.result.scales[0].zones, []);
});

test('pages, sheets, undo', async () => {
  const { call, prog } = await opened();
  const num = await call({ action: 'sheets', page: 1, number: 'M-001' });
  assert.equal(num.result.sheet, 'M-001');
  assert.deepEqual(prog.toolCalls('sheet_set')[0], { doc: 7, page: 1, sheet_number: 'M-001' });
  const twin = await call({ action: 'sheets', page: 2, number: 'm-001' });
  assert.match(twin.error, /carries the sheet number m-001 already/, 'the program refuses a number another page carries');
  // (0.126.0) a sheet title is kept on the page, and read lists it
  const title = await call({ action: 'sheets', page: 1, number: 'M-001', title: 'LEGEND' });
  assert.equal(title.ok, true, title.error);
  assert.deepEqual(prog.toolCalls('sheet_set').at(-1), { doc: 7, page: 1, sheet_number: 'M-001', title: 'LEGEND' });
  assert.equal(title.result.title, 'LEGEND');
  const onlyTitle = await call({ action: 'sheets', page: 2, title: 'FIRST FLOOR DUCTWORK' });
  assert.deepEqual(prog.toolCalls('sheet_set').at(-1), { doc: 7, page: 2, title: 'FIRST FLOOR DUCTWORK' }, 'a title alone leaves the number as it is');
  assert.equal(onlyTitle.result.sheet, null);
  const pages = await call({ action: 'read', lists: ['pages'] });
  assert.deepEqual(pages.result.pages.map((x) => [x.sheet, x.title]), [['M-001', 'LEGEND'], [null, 'FIRST FLOOR DUCTWORK']]);
  const cleared = await call({ action: 'sheets', page: 1, number: '', title: '' });
  assert.deepEqual(prog.toolCalls('sheet_set').at(-1), { doc: 7, page: 1, sheet_number: '', title: '' }, '"" clears each');
  assert.deepEqual([cleared.result.sheet, cleared.result.title], [null, null]);
  await call({ action: 'sheets', page: 1, number: 'M-001' });
  const bySheet = await call({ action: 'pages', op: 'rotate', pages: ['M-001'], degrees: 90 });
  assert.deepEqual(bySheet.result.rotated, [1], 'a page by its sheet number');
  assert.deepEqual(prog.toolCalls('page_rotate')[0], { doc: 7, pages: [1], degrees: 90 });
  const all = await call({ action: 'pages', op: 'delete', pages: [1, 2] });
  assert.match(all.error, /every page/);
  await call({ action: 'markup', op: 'add', type: 'rect', page: 1, rect_paper: [1, 1, 2, 2] });
  const u = await call({ action: 'undo' });
  assert.equal(u.result.undone, 'Add comment');
  assert.equal(u.result.can_redo, true);
});

test('look: the page is drawn at the dpi that gives the box its pixels, and cut to the box', async () => {
  const { call, prog } = await opened();
  const r = await call({ action: 'look', page: 1, box_paper: [0, 0, 10, 5], max_px: 800 });
  assert.equal(r.ok, true, r.error);
  assert.equal(prog.toolCalls('page_render')[0].dpi, 80);
  assert.deepEqual(r.result.box_paper, [0, 0, 10, 5]);
  assert.equal(r.result.px[0], 800);
  assert.equal(r.result.image, 'CROP');
  const whole = await call({ action: 'look', page: 2 });
  assert.ok(prog.toolCalls('page_render')[1].dpi * 36 <= 1100.5, 'the whole sheet fits max_px');
  assert.equal(whole.result.page, 2);
});

test('export and save: copies written by the hub, the open file never, save only on the person\'s word', async () => {
  const { call, written, deps, prog } = await opened();
  await call({ action: 'markup', op: 'add', type: 'cloud', page: 1, rect_paper: [1, 1, 5, 3] });
  const pdf = await call({ action: 'export', format: 'pdf', path: 'C:\\out\\copy.pdf' });
  assert.equal(pdf.result.what, 'a copy with the markups');
  assert.equal(Buffer.from(written[0].data).toString(), '%PDF pdf');
  const again = await call({ action: 'export', format: 'pdf', path: 'C:\\out\\copy.pdf' });
  assert.match(again.error, /already exists/);
  const ext = await call({ action: 'export', format: 'extract', pages: [1], path: 'C:\\out\\sheet-1.pdf' });
  assert.equal(ext.result.what, '1 page');
  const csv = await call({ action: 'export', format: 'csv', path: 'C:\\out\\markups.csv' });
  assert.match(csv.result.what, /markup/);
  assert.match(Buffer.from(written.at(-1).data).toString(), /Page,Type,Text/);
  const fdf = await call({ action: 'export', format: 'fdf', path: 'C:\\out\\markups.fdf' });
  assert.equal(fdf.ok, true);
  const own = await call({ action: 'export', format: 'pdf', path: PATH });
  assert.match(own.error, /open file itself/);
  const ask = await call({ action: 'save' });
  assert.match(ask.error, /the person's decision/);
  let saved = null;
  // the program says the document is saved a few frames after the file is written (ui.state keeps dirty until then)
  let polls = -1;
  const request = deps.request;
  deps.request = async (m, params) => { if (m === 'ui.state' && polls >= 0 && ++polls === 3) prog.docs[0].dirty = false; return request(m, params); };
  deps.save = async (doc) => { saved = doc; polls = 0; return true; };
  const ai2 = createPreviewAi(deps);
  await ai2.call({ method: 'almostpdf', params: { action: 'open', path: PATH } });
  assert.equal(prog.docs[0].dirty, true);
  const ok = await ai2.call({ method: 'almostpdf', params: { action: 'save', confirmed_by_person: true } });
  assert.equal(saved, 7);
  assert.equal(ok.result.saved, PATH);
  assert.equal(prog.docs[0].dirty, false, 'save answers once the program says it is saved');
  const closed = await ai2.call({ method: 'almostpdf', params: { action: 'close' } });
  assert.equal(closed.result.closed, 'Sample Set.pdf', 'so a close right after it is not refused');
});

test('close: refused with unsaved changes, else the program closes it', async () => {
  const { call, prog } = await opened();
  prog.docs[0].dirty = true;
  assert.match((await call({ action: 'close' })).error, /unsaved changes/);
  prog.docs[0].dirty = false;
  const c = await call({ action: 'close' });
  assert.equal(c.result.closed, 'Sample Set.pdf');
  assert.deepEqual(c.result.files, []);
});

test('units: ft-in words, readings in the program\'s units as inches', () => {
  assert.equal(ftIn(480), '40\'-0"');
  assert.equal(ftIn(222.5), '18\'-6 1/2"');
  assert.equal(inchesOf(2, 'ft'), 24);
  assert.equal(measureOf({ reading: { value: 192, unit: 'sq ft', label: '192 sq ft' } }).value, 192 * 144);
  assert.ok(STAMPS.includes('draft'));
});

test('export never writes onto a file open in the program, however its path is spelled', async () => {
  const s = setup();
  s.prog.docs.push({ doc: 8, name: 'Other.pdf', path: null, pages: 1, dirty: false, active: false, tab: 1 });
  const files = new Map([['Sample Set.pdf', PATH], ['Other.pdf', 'C:\\Users\\me\\Drawings\\Other.pdf']]);
  const ai = createPreviewAi({ ...s.deps, pathOf: (n) => files.get(n) || '' });
  const call = (params) => ai.call({ method: 'almostpdf', params });
  assert.equal((await call({ action: 'open', path: PATH })).ok, true);
  const dotted = await call({ action: 'export', format: 'pdf', path: 'C:\\Users\\me\\Old\\..\\Drawings\\Sample Set.pdf' });
  assert.match(dotted.error, /open file itself/, 'a .. in the path is the same file');
  const other = await call({ action: 'export', format: 'pdf', path: 'c:/users/ME/drawings/./OTHER.pdf' });
  assert.match(other.error, /Other\.pdf is open in AlmostPDF/, 'nor onto another document that is open');
  assert.equal(s.written.length, 0, 'nothing was written');
  const beside = await call({ action: 'export', format: 'pdf', path: 'C:\\Users\\me\\Drawings\\Copy.pdf' });
  assert.equal(beside.ok, true, beside.error);
});

test('Cloud+, delta and symbol: added through comment_add in points, read back as their own kinds where they were drawn', async () => {
  const { call, prog } = await opened();
  // Cloud+: the cloud's points, its text box and its words
  const cp = await call({ action: 'markup', op: 'add', type: 'cloudplus', page: 1, pts_paper: [[2, 2], [6, 2], [6, 5], [2, 5]], rect_paper: [8, 3, 12, 4], text: 'FIELD VERIFY', color: '#0000ff', fill: 'none', width: 2, font_size: 14 });
  assert.equal(cp.ok, true, cp.error);
  assert.deepEqual(prog.toolCalls('comment_add')[0], { doc: 7, page: 1, type: 'cloudplus', points: [[144, 144], [432, 144], [432, 360], [144, 360]], rect: [576, 216, 864, 288], contents: 'FIELD VERIFY', color: '#0000ff', fill: 'none', width: 2, font_size: 14 });
  assert.equal(cp.result.added.type, 'cloudplus');
  assert.deepEqual(cp.result.added.box_paper, [2, 2, 12, 5], 'its box holds the cloud and its words');
  const inside = await call({ action: 'markup', op: 'add', type: 'cloudplus', page: 1, pts_paper: [[2, 2], [6, 2], [6, 5], [2, 5]], rect_paper: [3, 3, 4, 4], text: 'X' });
  assert.match(inside.error, /text box is inside the cloud/);
  assert.match((await call({ action: 'markup', op: 'add', type: 'cloudplus', page: 1, pts_paper: [[2, 2], [6, 2]], rect_paper: [8, 3, 12, 4], text: 'X' })).error, /3 or more points/);
  assert.match((await call({ action: 'markup', op: 'add', type: 'cloudplus', page: 1, pts_paper: [[2, 2], [6, 2], [6, 5]], text: 'X' })).error, /rect_paper/);
  assert.match((await call({ action: 'markup', op: 'add', type: 'cloudplus', page: 1, pts_paper: [[2, 2], [6, 2], [6, 5]], rect_paper: [8, 3, 12, 4] })).error, /needs text/);
  // a delta: its revision number, at its middle or in a box
  const d = await call({ action: 'markup', op: 'add', type: 'delta', page: 1, at_paper: [20, 10], text: '2' });
  assert.equal(d.ok, true, d.error);
  assert.deepEqual(prog.toolCalls('comment_add').at(-1), { doc: 7, page: 1, type: 'delta', at: [1440, 720], contents: '2' });
  assert.equal(d.result.added.type, 'delta');
  assert.deepEqual(d.result.added.box_paper, [19.84, 9.861, 20.16, 10.139], 'centred where it was put, the classic\'s 23 x 20 points');
  await call({ action: 'markup', op: 'add', type: 'delta', page: 1, rect_paper: [21, 10, 21.5, 10.4], text: '3' });
  assert.deepEqual(prog.toolCalls('comment_add').at(-1).rect, [1512, 720, 1548, 748.8]);
  assert.match((await call({ action: 'markup', op: 'add', type: 'delta', page: 1, at_paper: [20, 10] })).error, /revision number/);
  assert.match((await call({ action: 'markup', op: 'add', type: 'delta', page: 1, text: '4' })).error, /rect_paper or at_paper/);
  // a symbol: its id is stamp; paper size on a page with no scale, real size where it has one
  const t = await call({ action: 'markup', op: 'add', type: 'symbol', page: 1, stamp: 'fire-damper', at_paper: [10, 10] });
  assert.equal(t.ok, true, t.error);
  assert.deepEqual(prog.toolCalls('comment_add').at(-1), { doc: 7, page: 1, type: 'symbol', symbol: 'fire-damper', at: [720, 720] });
  assert.equal(t.result.added.type, 'symbol');
  assert.equal(t.result.added.stamp, 'fire-damper');
  assert.deepEqual(t.result.added.box_paper, [9.8, 9.8, 10.2, 10.2], 'no scale: its paper size, 0.4"');
  await call({ action: 'scale', op: 'set', pages: [2], scale: '1/4" = 1\'-0"' });
  const real = await call({ action: 'markup', op: 'add', type: 'symbol', page: 2, stamp: 'fire-damper', at_paper: [10, 10], text: 'FSD' });
  assert.deepEqual(real.result.added.box_paper, [9.875, 9.875, 10.125, 10.125], 'at 1/4" = 1\'-0" a 12" damper is 1/4" on the sheet');
  assert.equal(prog.toolCalls('comment_add').at(-1).contents, 'FSD', 'its own words in place of the symbol\'s');
  assert.equal(real.result.added.text, 'FSD');
  const unknown = await call({ action: 'markup', op: 'add', type: 'symbol', page: 1, stamp: 'fan', at_paper: [10, 10] });
  assert.match(unknown.error, /symbol needs stamp: a symbol id, one of fire-damper, thermostat/);
  // read: the three by their own kinds (comment_list's kind) on their pages
  const r = await call({ action: 'read', lists: ['markups'] });
  assert.deepEqual(r.result.markups.map((m) => [m.type, m.page]), [['cloudplus', 1], ['delta', 1], ['delta', 1], ['symbol', 1], ['symbol', 2]]);
  // their words change with edit (Cloud+ and delta have words); a symbol's do not
  const ed = await call({ action: 'markup', op: 'edit', id: cp.result.added.id, text: 'FIELD VERIFY ALL' });
  assert.equal(ed.ok, true, ed.error);
  assert.deepEqual(prog.toolCalls('comment_edit').at(-1), { doc: 7, id: cp.result.added.id, contents: 'FIELD VERIFY ALL' });
  assert.equal(ed.result.edited.text, 'FIELD VERIFY ALL');
  assert.equal((await call({ action: 'markup', op: 'edit', id: d.result.added.id, text: '5' })).ok, true);
  assert.match((await call({ action: 'markup', op: 'edit', id: t.result.added.id, text: 'X' })).error, /A symbol markup has no words to change/);
  // font_size is for the kinds with words in a box
  assert.match((await call({ action: 'markup', op: 'add', type: 'delta', page: 1, at_paper: [5, 20], text: '6', font_size: 10 })).error, /font_size is for text, callout and cloudplus/);
});

test('read symbols: the program\'s symbol list, sized for the page read; nothing in it is refused any more', async () => {
  const { call, prog } = await opened();
  const none = await call({ action: 'read', lists: ['symbols'] });
  assert.equal(none.ok, true, none.error);
  assert.deepEqual(prog.toolCalls('symbol_list')[0], { doc: 7, page: 1 });
  assert.equal(none.result.symbols_note, undefined);
  assert.equal(none.result.symbols_page, 1);
  assert.deepEqual(none.result.symbols[0], { id: 'fire-damper', name: 'Fire damper (FD)', text: 'FD', real_in: [12, 12], paper_in: [0.4, 0.4], size_paper: [0.4, 0.4], to_scale: false });
  await call({ action: 'scale', op: 'set', pages: [2], scale: '1/4" = 1\'-0"' });
  const two = await call({ action: 'read', lists: ['symbols'], page: 2 });
  assert.deepEqual(prog.toolCalls('symbol_list').at(-1), { doc: 7, page: 2 });
  assert.deepEqual(two.result.symbols.map((x) => [x.id, x.size_paper, x.to_scale]), [['fire-damper', [0.25, 0.25], true], ['thermostat', [0.25, 0.25], false]]);
  assert.deepEqual(Object.keys(NOT_YET), [], 'nothing the tool offers is refused any more');
});
