// AI control of the new AlmostVector (src/almostvector-rs/ai.js): the actions of the `almostvector` tool mapped onto the new
// program's control channel, with a stand-in for the request method of its control object that answers as the program does (its tool.call
// answers, its command_batch, document.node's anchors). The stand-in keeps an arc the way the program does, as Bezier curves of
// at most a quarter turn, so a drawing comes back through read as the arcs and circles it was drawn with.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createVectorAi, placesOf, circleThrough, svgArc, geometryOf } from '../src/almostvector-rs/ai.js';
import { VECTOR_TOOLS, VECTOR_ACTIONS } from '../src/automation/vector-tools.js';

const DIR = 'C:\\Users\\me\\Parts\\';
const near = (a, b, tol = 1e-3) => Math.abs(a - b) <= tol;
const nearPt = (a, b, tol = 1e-3) => near(a[0], b[0], tol) && near(a[1], b[1], tol);

/** An SVG arc (circular, points y down) as the program keeps it: anchors with handles, pieces of at most 90 degrees. */
function arcAnchors(from, r, large, sweep, to) {
  const [x1, y1] = from, [x2, y2] = to;
  const xp = (x1 - x2) / 2, yp = (y1 - y2) / 2;
  const q = xp * xp + yp * yp;
  const coef = Math.sqrt(Math.max(0, (r * r - q) / q)) * (large === sweep ? -1 : 1);
  const c = [coef * yp + (x1 + x2) / 2, coef * -xp + (y1 + y2) / 2];
  const a0 = Math.atan2(y1 - c[1], x1 - c[0]);
  let da = Math.atan2(y2 - c[1], x2 - c[0]) - a0;
  if (!sweep && da > 0) da -= 2 * Math.PI;
  if (sweep && da < 0) da += 2 * Math.PI;
  if (large && Math.abs(da) < Math.PI) da += da > 0 ? -2 * Math.PI : 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI / 2) - 1e-9));
  const d = da / n, k = (4 / 3) * Math.tan(d / 4);
  const at = (a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = a0 + i * d, b = a + d;
    const p0 = at(a), p1 = at(b);
    out.push({ out: [p0[0] - k * r * Math.sin(a), p0[1] + k * r * Math.cos(a)], p1, in: [p1[0] + k * r * Math.sin(b), p1[1] - k * r * Math.cos(b)] });
  }
  return out;
}

/** SVG path data (M, L, A, Z: what ai.js writes) -> the program's subpath { anchors: [{ p, in?, out? }], closed }. */
function anchorsOf(d) {
  const t = d.trim().split(/[\s,]+/);
  const anchors = [];
  let closed = false;
  for (let i = 0; i < t.length;) {
    const c = t[i++];
    if (c === 'M' || c === 'L') { anchors.push({ p: [Number(t[i]), Number(t[i + 1])] }); i += 2; } else if (c === 'A') {
      const [r, , , large, sweep, x, y] = t.slice(i, i + 7).map(Number);
      i += 7;
      const last = anchors[anchors.length - 1];
      for (const piece of arcAnchors(last.p, r, large, sweep, [x, y])) {
        anchors[anchors.length - 1].out = piece.out;
        anchors.push({ p: piece.p1, in: piece.in });
      }
    } else if (c === 'Z') closed = true;
    else throw new Error(`fake: path data ${c}`);
  }
  return { anchors, closed };
}

/** A circle as the program's live ellipse keeps it: 4 anchors with handles. */
function ellipseAnchors(x, y, w, h) {
  const k = 0.5522847498, cx = x + w / 2, cy = y + h / 2, rx = w / 2, ry = h / 2;
  return {
    closed: true,
    anchors: [
      { p: [cx + rx, cy], in: [cx + rx, cy - k * ry], out: [cx + rx, cy + k * ry] },
      { p: [cx, cy + ry], in: [cx + k * rx, cy + ry], out: [cx - k * rx, cy + ry] },
      { p: [cx - rx, cy], in: [cx - rx, cy + k * ry], out: [cx - rx, cy - k * ry] },
      { p: [cx, cy - ry], in: [cx - k * rx, cy - ry], out: [cx + k * rx, cy - ry] },
    ],
  };
}

function boundsOf(sub) {
  const xs = sub.anchors.map((a) => a.p[0]), ys = sub.anchors.map((a) => a.p[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

/** The stand-in program: one 6" x 4" drawing (Plate.avec), a layer, and the tools ai.js calls. */
function fakeProgram() {
  const p = { calls: [], docs: [{ title: 'Plate.avec', dirty: false }], active: 0, nextId: 10, undo: [] };
  p.layers = [{ id: 1, kind: 'Layer', name: 'Layer 1', visible: true, locked: false, children: [] }];
  p.current = 1;
  const text = (v) => ({ content: [{ type: 'text', text: JSON.stringify(v) }], isError: false });
  const add = (kind, sub, args) => {
    const id = p.nextId++;
    const layer = p.layers.find((l) => l.id === p.current);
    layer.children.unshift({ id, kind, name: `<${kind}>`, bounds: boundsOf(sub), stroke: args.stroke || '#000000', fill: args.fill === 'none' ? 'None' : args.fill || 'None', strokeWidth: args.strokeWidth || 1, sub });
    p.docs[p.active].dirty = true;
    p.undo.push(id);
    return { id };
  };
  const node = (id) => p.layers.flatMap((l) => l.children).find((n) => n.id === id);
  const commands = {
    'document.activate': (a) => { p.active = a.index; return {}; },
    'document.node': (a) => { const n = node(a.id); if (!n) throw new Error('no such object'); return { id: n.id, kind: { path: { subpaths: [n.sub] } }, type: 'path' }; },
    'layer.new': (a) => { const id = p.nextId++; p.layers.unshift({ id, kind: 'Layer', name: a.name, visible: true, locked: false, children: [] }); p.current = id; return { id }; },
    'layer.setCurrent': (a) => { p.current = a.id; return { id: a.id }; },
    'layer.setProps': (a) => { Object.assign(p.layers.find((l) => l.id === a.id), a); return {}; },
    'select.set': (a) => { p.selection = a.ids; return { count: a.ids.length, ids: a.ids }; },
    'edit.clear': () => { for (const l of p.layers) l.children = l.children.filter((n) => !p.selection.includes(n.id)); return {}; },
    'edit.duplicate': () => ({ ids: p.selection.map(() => p.nextId++) }),
    'object.path.offsetPath': () => ({ ids: [p.nextId++] }),
  };
  p.tools = {
    doc_inspect: () => ({ artboards: [{ height: 288, name: 'Artboard 1', width: 432, x: 0, y: 0 }], layers: p.layers.map((l) => ({ ...l, children: l.children.map(({ sub, ...n }) => n) })), objects: 0 }),
    draw_shape: (a) => {
      if (a.shape === 'rectangle') return add('Rectangle', { closed: true, anchors: [[a.x, a.y], [a.x + a.width, a.y], [a.x + a.width, a.y + a.height], [a.x, a.y + a.height]].map((q) => ({ p: q })) }, a);
      if (a.shape === 'ellipse') return add('Ellipse', ellipseAnchors(a.x, a.y, a.width, a.height), a);
      throw new Error(`fake: shape ${a.shape}`);
    },
    draw_path: (a) => add('Path', a.d ? anchorsOf(a.d) : { closed: !!a.closed, anchors: a.points.map((q) => ({ p: q })) }, a),
    transform: () => ({ applied: ['move'] }),
    pathfinder: () => ({ ids: [p.nextId++] }),
    add_text: () => ({ id: p.nextId++ }),
    export: (a) => ({ format: a.format, dataBase64: Buffer.from(`${a.format} made up`).toString('base64'), bytes: 12, warnings: [] }),
    render_preview: (a) => ({ content: [{ type: 'image', data: 'PNG', mimeType: 'image/png' }, { type: 'text', text: JSON.stringify({ width: a.max_side, height: Math.round((a.max_side * 288) / 432) }) }], isError: false }),
    undo: () => { p.undo.pop(); return { undone: 'Pen' }; },
    command_run: (a) => { const f = commands[a.id]; if (!f) throw new Error(`fake: no command ${a.id}`); return f(a.params || {}); },
    command_batch: (a) => ({ results: a.steps.map((s) => ({ ok: true, result: commands[s.id](s.params || {}) })), completed: a.steps.length, failed: 0 }),
  };
  p.request = async (method, params) => {
    p.calls.push({ method, params });
    if (method === 'engine.execute' && params.command === 'file.close') { p.docs.splice(params.params.index, 1); p.active = 0; return {}; }
    if (method !== 'tool.call') throw new Error(`fake: method ${method}`);
    const f = p.tools[params.name];
    if (!f) return { content: [{ type: 'text', text: `unknown tool ${params.name}` }], isError: true };
    try { const out = f(params.arguments || {}); return out && out.content ? out : text(out); } catch (e) { return { content: [{ type: 'text', text: `${params.name}: ${e.message}` }], isError: true }; }
  };
  p.toolCalls = (name) => p.calls.filter((c) => c.method === 'tool.call' && c.params.name === name).map((c) => c.params.arguments);
  return p;
}

function setup(over = {}) {
  const prog = fakeProgram();
  const files = new Map([['plate', `${DIR}Plate.avec`]]);
  const written = [];
  const saves = [];
  const deps = {
    request: prog.request,
    inspect: async () => ({ documents: prog.docs, activeDocument: prog.active }),
    pathOf: (title) => files.get(String(title).replace(/\.[^.]*$/, '').toLowerCase()) || '',
    openFile: async (path) => { const name = path.split('\\').pop(); files.set(name.replace(/\.[^.]*$/, '').toLowerCase(), path); prog.docs.push({ title: name, dirty: false }); prog.active = prog.docs.length - 1; },
    writeExport: async (a) => { if (written.some((w) => w.path === a.path) && !a.overwrite) throw new Error(`${a.path} already exists`); written.push(a); return { path: a.path, size: a.data.length }; },
    save: async () => { saves.push(prog.active); prog.docs[prog.active].dirty = false; return true; },
    crop: async (b64, box, maxPx) => ({ base64: 'CROP', width: Math.min(maxPx, box[2] - box[0]), height: Math.min(maxPx, box[3] - box[1]), box }),
    sleep: async () => {},
    ...over,
  };
  const ai = createVectorAi(deps);
  return { prog, ai, call: (params) => ai.call({ method: 'almostvector', params }), written, saves, files };
}
async function opened() {
  const s = setup();
  const o = await s.call({ action: 'open', path: `${DIR}Plate.avec` });
  assert.equal(o.ok, true, o.error);
  return s;
}
const objects = async (s, ids, geometry = true) => (await s.call({ action: 'read', lists: ['objects'], ids, geometry })).result.objects;

test('the tool the AI sees and the actions the page answers are the same list', () => {
  assert.equal(VECTOR_TOOLS[0].name, 'almostvector');
  assert.deepEqual(VECTOR_TOOLS[0].inputSchema.properties.action.enum, VECTOR_ACTIONS);
});

test('a drawing AI control did not open is listed but not read; open makes it AI control\'s', async () => {
  const s = setup();
  const st = await s.call({ action: 'state' });
  assert.equal(st.result.files[0].ai, 'not opened by AI control');
  assert.equal(st.result.files[0].path, undefined, 'nothing of where it lives');
  assert.match((await s.call({ action: 'read' })).error, /not opened by AI control/);
  const o = await s.call({ action: 'open', path: `${DIR}Bracket.dxf` });
  assert.equal(o.result.opened.name, 'Bracket.dxf');
  assert.equal(o.result.opened.shown, true);
  assert.equal((await s.call({ action: 'read', lists: ['artboards'] })).result.artboards[0].size_in[0], 6, 'a 432 pt artboard is 6"');
});

test('places are inches from the artboard\'s bottom-left, Y up: a rectangle comes back where it was drawn', async () => {
  const s = await opened();
  const d = await s.call({ action: 'draw', shape: 'rectangle', rect_in: [1, 1, 3, 2] });
  assert.equal(d.ok, true, d.error);
  const sent = s.prog.toolCalls('draw_shape')[0];
  assert.ok(sent.y < 288 - 72, 'the program is given the top edge, measured down from the artboard\'s top');
  assert.equal(sent.fill, 'none', 'shop parts are lines: no fill unless asked');
  const box = d.result.drawn.box_in;
  [1, 1, 3, 2].forEach((v, i) => assert.ok(near(box[i], v), `box_in ${box} is the rect_in drawn`));
  assert.equal(d.result.drawn.fill, 'none');
});

test('arcs: a path\'s true arcs, a three-point arc and a circle come back through read as the arcs and circles drawn', async () => {
  const s = await opened();
  // a slot end: a line, then a half turn counter-clockwise (Y up), then a quarter turn clockwise
  const p = await s.call({ action: 'draw', shape: 'path', start_in: [1, 1], segments: [{ line: [3, 1] }, { arc: [3, 2], radius_in: 0.5 }, { arc: [2.5, 2.5], radius_in: 0.5, clockwise: true }] });
  assert.equal(p.ok, true, p.error);
  const [path] = await objects(s, [p.result.drawn.id]);
  const segs = path.geometry[0].segments;
  assert.equal(segs.length, 3, JSON.stringify(segs));
  assert.ok(nearPt(segs[0].line, [3, 1]));
  assert.ok(segs[1].arc && nearPt(segs[1].arc, [3, 2]) && nearPt(segs[1].center_in, [3, 1.5]) && near(segs[1].radius_in, 0.5) && segs[1].clockwise === false, JSON.stringify(segs[1]));
  assert.ok(segs[2].arc && nearPt(segs[2].center_in, [3, 2.5]) && segs[2].clockwise === true && segs[2].large === false, JSON.stringify(segs[2]));
  // three points: a quarter of a 1" circle about (3, 2), counter-clockwise
  const s45 = Math.SQRT1_2;
  const a = await s.call({ action: 'draw', shape: 'arc', pts_in: [[4, 2], [3 + s45, 2 + s45], [3, 3]] });
  const [arc] = await objects(s, [a.result.drawn.id]);
  const g = arc.geometry[0].segments[0];
  assert.ok(nearPt(g.center_in, [3, 2]) && near(g.radius_in, 1) && g.clockwise === false && nearPt(g.arc, [3, 3]), JSON.stringify(g));
  // three quarters of a turn by angles: the long way round
  const big = await s.call({ action: 'draw', shape: 'arc', center_in: [2, 2], radius_in: 1, start_angle: 0, end_angle: 270 });
  const [b] = await objects(s, [big.result.drawn.id]);
  assert.equal(b.geometry[0].segments.length, 1, 'one arc, however many curves the program keeps it in');
  assert.equal(b.geometry[0].segments[0].large, true);
  const c = await s.call({ action: 'draw', shape: 'circle', center_in: [4.5, 2], radius_in: 0.25 });
  const [circle] = await objects(s, [c.result.drawn.id]);
  assert.ok(circle.geometry[0].circle && nearPt(circle.geometry[0].circle.center_in, [4.5, 2]) && near(circle.geometry[0].circle.radius_in, 0.25), JSON.stringify(circle.geometry));
});

test('the arc helpers: a circle through three points and its turn; a curve that is no arc stays a curve', () => {
  const ccw = circleThrough([1, 0], [0, 1], [-1, 0]);
  assert.ok(nearPt(ccw.c, [0, 0]) && near(ccw.r, 1) && ccw.ccw);
  assert.equal(circleThrough([0, 0], [1, 1], [2, 2]), null, 'three on one line');
  assert.equal(circleThrough([0, 2], [1, 3], [2, 2]).ccw, false, 'over the top, left to right: clockwise');
  const places = placesOf({ x: 0, y: 0, w: 432, h: 288 });
  assert.match(svgArc(places, [0, 0], 1, [1, 0], [0, 1], true), / 0 0 0 /, 'a quarter counter-clockwise: small, SVG sweep 0 (y down)');
  // an S-curve from (0,0) to (2,0) in points: not on one circle
  const g = geometryOf({ kind: { path: { subpaths: [{ anchors: [{ p: [0, 144], out: [72, 72] }, { p: [144, 144], in: [72, 216] }], closed: false }] } } }, places);
  assert.ok(g[0].segments[0].curve, JSON.stringify(g));
});

test('edits: up is up, one step each; delete and offset select first in the same step; offset names what it made', async () => {
  const s = await opened();
  const d = await s.call({ action: 'draw', shape: 'circle', center_in: [2, 2], radius_in: 0.5 });
  const id = d.result.drawn.id;
  await s.call({ action: 'edit', op: 'move', ids: [id], dx_in: 0.5, dy_in: 1 });
  const t = s.prog.toolCalls('transform')[0];
  assert.ok(t.dx > 0 && t.dy < 0, `right and up are +x and -y in the program (${JSON.stringify(t)})`);
  const o = await s.call({ action: 'edit', op: 'offset', ids: [id], distance_in: 0.125, joins: 'round' });
  assert.ok(Array.isArray(o.result.new_ids) && o.result.new_ids.length === 1, JSON.stringify(o));
  const del = await s.call({ action: 'edit', op: 'delete', ids: [id] });
  assert.equal(del.ok, true, del.error);
  const batch = s.prog.toolCalls('command_batch').at(-1);
  assert.equal(batch.atomic, true);
  assert.deepEqual(batch.steps.map((x) => x.id), ['select.set', 'edit.clear']);
  assert.equal((await objects(s, undefined, false)).length, 0, 'the circle is gone');
  assert.match((await s.call({ action: 'edit', op: 'combine', ids: [id] })).error, /2 or more/);
  assert.match((await s.call({ action: 'edit', op: 'bend', ids: [id] })).error, /edit needs op/);
});

test('layers: a new layer is where the next shape goes', async () => {
  const s = await opened();
  const l = await s.call({ action: 'layers', op: 'new', name: 'Cut' });
  assert.ok(l.result.layers.some((x) => x.name === 'Cut'));
  const d = await s.call({ action: 'draw', shape: 'line', pts_in: [[0, 0], [1, 1]], layer: 'Cut' });
  assert.equal(d.result.drawn.layer, 'Cut');
  assert.match((await s.call({ action: 'draw', shape: 'line', pts_in: [[0, 0], [1, 1]], layer: 'Etch' })).error, /no layer named "Etch"/);
});

test('files: export writes the program\'s bytes where it was granted, never over an open drawing; save only on the person\'s word', async () => {
  const s = await opened();
  const e = await s.call({ action: 'export', format: 'dxf', path: `${DIR}Plate cut.dxf` });
  assert.equal(e.ok, true, e.error);
  assert.equal(Buffer.from(s.written[0].data).toString(), 'dxf made up', 'the bytes the program made');
  assert.deepEqual(s.prog.toolCalls('export')[0].options, { unit: 'in', scale: 1 }, 'a DXF for the plasma table is in inches, an inch a drawing unit');
  assert.match(e.result.units, /inches/);
  assert.match((await s.call({ action: 'export', format: 'dxf', path: `${DIR}Plate cut.dxf` })).error, /already exists: .*ask the person/);
  assert.match((await s.call({ action: 'export', format: 'svg', path: `${DIR.toLowerCase()}PLATE.avec` })).error, /is open in AlmostVector/);
  await s.call({ action: 'draw', shape: 'line', pts_in: [[0, 0], [1, 0]] });
  assert.match((await s.call({ action: 'save' })).error, /person's decision/);
  assert.match((await s.call({ action: 'close' })).error, /unsaved changes/);
  assert.equal(s.saves.length, 0);
  const sv = await s.call({ action: 'save', confirmed_by_person: true });
  assert.equal(sv.ok, true, sv.error);
  const c = await s.call({ action: 'close' });
  assert.equal(c.result.closed, 'Plate.avec');
  assert.equal(s.prog.docs.length, 0);
});

test('look: the part of the artboard asked for, Y up (the lower half is the picture\'s lower half)', async () => {
  const boxes = [];
  const s = setup({ crop: async (b64, box, maxPx) => { boxes.push(box); return { base64: 'CROP', width: Math.min(maxPx, box[2] - box[0]), height: Math.min(maxPx, box[3] - box[1]) }; } });
  await s.call({ action: 'open', path: `${DIR}Plate.avec` });
  const l = await s.call({ action: 'look', box_in: [0, 0, 3, 2], max_px: 600 });
  assert.equal(l.ok, true, l.error);
  const side = s.prog.toolCalls('render_preview')[0].max_side;
  const height = Math.round((side * 288) / 432);
  const [x0, y0, x1, y1] = boxes[0];
  assert.ok(x0 === 0 && near(x1, side / 2, 1), `the left half across (${boxes[0]} of ${side})`);
  assert.ok(near(y0, height / 2, 1) && near(y1, height, 1), `the bottom half down (${boxes[0]} of ${height})`);
  assert.ok(l.result.px[0] <= 600);
  assert.match((await s.call({ action: 'look', box_in: [7, 5, 8, 6] })).error, /off the artboard/);
});
