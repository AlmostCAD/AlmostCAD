// AI control of the new AlmostVector: the MCP tool `almostvector` (src/automation/vector-tools.js) answered by the new program. The
// host page (host.js) hands each call here; this file maps every action onto the program's control channel
// (the request method of its control object in the iframe): its agent tools through 'tool.call' (draw_path, draw_shape, transform, pathfinder, add_text,
// export, render_preview, undo, redo, command_run, command_batch: each change one step of the drawing's own undo list) and what
// is open through its inspect() and document.inspect.
// Places are _in: inches from the bottom-left corner of the drawing's first artboard, Y up (as a DXF export lays it out); the
// program works in points from the artboard's page, y down, so a place is converted on the way in and out. Pure: everything the
// page has is injected (Node-tested in test/almostvector-rs-ai.test.mjs).
//
// deps: {
//   request(method, params) -> Promise of the method's result (rejects with the program's error),
//   inspect() -> Promise<{ documents: [{ title, dirty }], activeDocument }> (the program's open drawings),
//   pathOf(title) -> the file the host knows a drawing by ('' when none),
//   openFile(path) -> Promise (the host reads the file and hands it to the program),
//   writeExport({ path, data, overwrite }) -> Promise<{ path, size }> (the file main granted for this export),
//   save() -> Promise<boolean> (the host's own Save of the drawing shown: back to its file, or the hub's Save As),
//   crop(base64Png, [x0, y0, x1, y1] px, maxPx) -> Promise<{ base64, width, height }>,
//   sleep(ms), now() }
import { fileKey } from '../almostpdf-rs/ai.js';

export const ACTIONS = ['state', 'open', 'close', 'read', 'look', 'draw', 'edit', 'layers', 'text', 'export', 'save', 'undo', 'redo'];
const SHAPES = ['line', 'arc', 'circle', 'rectangle', 'polygon', 'path'];
const EDITS = ['move', 'rotate', 'scale', 'offset', 'delete', 'duplicate', 'combine'];
const COMBINE = ['unite', 'minusFront', 'minusBack', 'intersect', 'exclude', 'divide', 'trim', 'merge', 'crop', 'outline'];
const LAYER_OPS = ['new', 'rename', 'show', 'hide', 'lock', 'unlock', 'delete', 'current', 'move_objects'];
const LISTS = ['artboards', 'layers', 'objects'];
const EXPORTS = ['dxf', 'svg', 'pdf', 'png'];

const PT = 72;
const r2 = (v) => Math.round(v * 100) / 100;
const r4 = (v) => Math.round(v * 10000) / 10000;
const fail = (error) => ({ ok: false, error });
const ok = (result) => ({ ok: true, result });
const baseName = (p) => String(p || '').split(/[\\/]/).pop();
const isColor = (c) => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const ONE_STEP = 'One step on AlmostVector\'s undo list.';

class Refused extends Error {}
const refuse = (m) => { throw new Refused(m); };

/** An artboard's rectangle in the program's points ({ x, y, w, h }), whatever shape the program gives it in. */
export function artboardRect(a) {
  const r = a && (a.rect || a.bounds || a.frame || a);
  if (Array.isArray(r) && r.length === 4) return { x: r[0], y: r[1], w: r[2] - r[0], h: r[3] - r[1] };
  if (r && finite(r.x) && finite(r.y)) return { x: r.x, y: r.y, w: Number(r.width ?? r.w), h: Number(r.height ?? r.h) };
  return null;
}

/** The conversions of one artboard: _in (inches, from its bottom-left, Y up) <-> the program's points (y down). */
export function placesOf(ab) {
  const bottom = ab.y + ab.h;
  return {
    toPt: ([X, Y]) => [r4(ab.x + X * PT), r4(bottom - Y * PT)],
    fromPt: ([x, y]) => [r4((x - ab.x) / PT), r4((bottom - y) / PT)],
    /** A box the program gives ({ x, y, width, height }, points, y down) -> [x0, y0, x1, y1] _in. */
    boxIn: (b) => (b && finite(b.x) ? [r4((b.x - ab.x) / PT), r4((bottom - b.y - b.height) / PT), r4((b.x + b.width - ab.x) / PT), r4((bottom - b.y) / PT)] : null),
    sizeIn: [r4(ab.w / PT), r4(ab.h / PT)],
  };
}

/**
 * SVG path data (the program's points, y down) for a path given in _in: start_in, then segments {line: [x, y]} or {arc: [x, y],
 * radius_in, clockwise, large}. Y up turns over in the program's y down, so a counter-clockwise arc is SVG's sweep 0.
 */
export function pathData(places, start, segments, closed) {
  const pt = (q, what) => {
    if (!Array.isArray(q) || q.length !== 2 || !q.every(finite)) refuse(`${what}: [x, y] in inches from the artboard's bottom-left corner (Y up)`);
    return places.toPt(q);
  };
  const [sx, sy] = pt(start, 'start_in');
  const parts = [`M ${sx} ${sy}`];
  if (!Array.isArray(segments) || !segments.length) refuse('draw path needs segments: [{line: [x, y]} or {arc: [x, y], radius_in, clockwise?, large?}, ...]');
  let at = start;
  segments.forEach((s, i) => {
    if (s && s.line !== undefined) {
      const [x, y] = pt(s.line, `segments[${i}].line`);
      parts.push(`L ${x} ${y}`);
      at = s.line;
    } else if (s && s.arc !== undefined) {
      const [x, y] = pt(s.arc, `segments[${i}].arc`);
      const r = Number(s.radius_in);
      if (!(r > 0)) refuse(`segments[${i}]: an arc needs radius_in (inches, more than 0)`);
      const chord = Math.hypot(s.arc[0] - at[0], s.arc[1] - at[1]);
      if (chord > 2 * r + 1e-9) refuse(`segments[${i}]: an arc of radius ${r}" cannot reach ${chord.toFixed(4)}" away (the radius must be at least half the distance between its ends)`);
      parts.push(`A ${r4(r * PT)} ${r4(r * PT)} 0 ${s.large ? 1 : 0} ${s.clockwise ? 1 : 0} ${x} ${y}`);
      at = s.arc;
    } else refuse(`segments[${i}]: {line: [x, y]} or {arc: [x, y], radius_in, clockwise?, large?}`);
  });
  if (closed) parts.push('Z');
  return parts.join(' ');
}

/** SVG path data for an arc about center (_in) from start to end angle (degrees, counter-clockwise, Y up). */
export function arcData(places, center, radius, a0, a1) {
  const turn = ((((a1 - a0) % 360) + 360) % 360) || 360;
  if (turn >= 360) refuse('draw arc: the angles make a whole circle: draw a circle instead');
  const at = (a) => [center[0] + radius * Math.cos((a * Math.PI) / 180), center[1] + radius * Math.sin((a * Math.PI) / 180)];
  return svgArc(places, center, radius, at(a0), at(a1), true);
}

/** A circle through three points (_in) -> { c: [x, y], r, ccw: the way start -> through -> end turns, Y up }, or null on one line. */
export function circleThrough(a, b, c) {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-12) return null;
  const sq = (q) => q[0] * q[0] + q[1] * q[1];
  const ux = (sq(a) * (b[1] - c[1]) + sq(b) * (c[1] - a[1]) + sq(c) * (a[1] - b[1])) / d;
  const uy = (sq(a) * (c[0] - b[0]) + sq(b) * (a[0] - c[0]) + sq(c) * (b[0] - a[0])) / d;
  return { c: [ux, uy], r: Math.hypot(a[0] - ux, a[1] - uy), ccw: d > 0 };
}

/** SVG path data for the arc from start to end (_in) of radius r about center c, counter-clockwise (Y up) or not. */
export function svgArc(places, c, r, start, end, ccw) {
  const ang = (q) => Math.atan2(q[1] - c[1], q[0] - c[0]);
  const full = 2 * Math.PI;
  const turn = ((((ccw ? ang(end) - ang(start) : ang(start) - ang(end)) % full) + full) % full) || full;
  const [sx, sy] = places.toPt(start);
  const [ex, ey] = places.toPt(end);
  // (Y up turns over in the program's y down: counter-clockwise is SVG's sweep 0)
  return `M ${sx} ${sy} A ${r4(r * PT)} ${r4(r * PT)} 0 ${turn > Math.PI ? 1 : 0} ${ccw ? 0 : 1} ${ex} ${ey}`;
}

const sub2 = (a, b) => [a[0] - b[0], a[1] - b[1]];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const same = (a, b, tol) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
function bezierAt(p0, c1, c2, p1, t) {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * p1[k]);
}

/**
 * The circle a curve segment (_in: from p0 with handle c1, to p1 with handle c2) lies on, when it is a piece of one: the center
 * lies square to the handle at p0 and as far from p1 as from p0, and the curve stays on that circle. -> { c, r, ccw } | null
 */
export function arcOfCurve(p0, c1, c2, p1) {
  const t0 = same(c1, p0, 1e-9) ? sub2(c2, p0) : sub2(c1, p0);
  const len = Math.hypot(t0[0], t0[1]);
  if (len < 1e-9) return null;
  const n = [-t0[1] / len, t0[0] / len];
  const d = sub2(p0, p1);
  const nd = n[0] * d[0] + n[1] * d[1];
  if (Math.abs(nd) < 1e-12) return null;
  const k = -(d[0] * d[0] + d[1] * d[1]) / (2 * nd);
  const c = [p0[0] + n[0] * k, p0[1] + n[1] * k];
  const r = Math.abs(k);
  const tol = Math.max(1e-5, r * 2e-3);
  for (const t of [0.25, 0.5, 0.75]) if (Math.abs(Math.hypot(...sub2(bezierAt(p0, c1, c2, p1, t), c)) - r) > tol) return null;
  return { c, r, ccw: cross(sub2(p0, c), t0) > 0 };
}

/**
 * A path as the program keeps it (document.node: kind.path.subpaths of anchors { p, in?, out? }, points y down) -> its pieces in
 * _in, as draw path takes them: [{ start_in, segments: [{line} | {arc, center_in, radius_in, clockwise, large} | {curve, c1_in,
 * c2_in}], closed }], or { circle: { center_in, radius_in } } for a closed path that is one whole circle. A run of curves on one
 * circle (how the program keeps an arc) is one arc.
 */
export function geometryOf(node, places) {
  const k = node && node.kind;
  const subs = k && k.path && Array.isArray(k.path.subpaths) ? k.path.subpaths : node && node.path && Array.isArray(node.path.subpaths) ? node.path.subpaths : null;
  if (!subs) return null;
  const xy = (q) => (Array.isArray(q) && q.length >= 2 && finite(q[0]) && finite(q[1]) ? places.fromPt(q) : null);
  return subs.map((s) => {
    const a = (Array.isArray(s.anchors) ? s.anchors : []).map((q) => ({ p: xy(q && q.p), in: xy(q && q.in), out: xy(q && q.out) })).filter((q) => q.p);
    if (!a.length) return null;
    const closed = !!s.closed;
    const segs = [];
    const count = closed ? a.length : a.length - 1;
    for (let i = 0; i < count; i++) {
      const A = a[i], B = a[(i + 1) % a.length];
      const c1 = A.out || A.p, c2 = B.in || B.p;
      if (same(c1, A.p, 1e-7) && same(c2, B.p, 1e-7)) { segs.push({ line: B.p }); continue; }
      const arc = arcOfCurve(A.p, c1, c2, B.p);
      if (!arc) { segs.push({ curve: B.p, c1_in: c1, c2_in: c2 }); continue; }
      const sweep = Math.abs(Math.atan2(cross(sub2(A.p, arc.c), sub2(B.p, arc.c)), (A.p[0] - arc.c[0]) * (B.p[0] - arc.c[0]) + (A.p[1] - arc.c[1]) * (B.p[1] - arc.c[1])));
      const last = segs[segs.length - 1];
      const tol = Math.max(1e-4, arc.r * 1e-3);
      if (last && last.arc && last.ccw === arc.ccw && same(last.c, arc.c, tol) && Math.abs(last.r - arc.r) <= tol) { last.arc = B.p; last.sweep += sweep; } else segs.push({ arc: B.p, c: arc.c, r: arc.r, ccw: arc.ccw, sweep });
    }
    if (closed && segs.length && segs.every((g) => g.arc && g.ccw === segs[0].ccw && same(g.c, segs[0].c, Math.max(1e-4, g.r * 1e-3)))) {
      const total = segs.reduce((n, g) => n + g.sweep, 0);
      if (Math.abs(total - 2 * Math.PI) < 1e-3) return { circle: { center_in: segs[0].c.map(r4), radius_in: r4(segs[0].r) } };
    }
    const out = segs.map((g) => {
      if (g.line) return { line: g.line.map(r4) };
      if (g.curve) return { curve: g.curve.map(r4), c1_in: g.c1_in.map(r4), c2_in: g.c2_in.map(r4) };
      return { arc: g.arc.map(r4), center_in: g.c.map(r4), radius_in: r4(g.r), clockwise: !g.ccw, large: g.sweep > Math.PI + 1e-9 };
    });
    return { start_in: a[0].p.map(r4), segments: out, closed };
  }).filter(Boolean);
}

export function createVectorAi(deps) {
  const sleep = deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = deps.now || (() => Date.now());
  const opened = new Set(); // fileKey of each drawing AI control opened
  let chain = Promise.resolve();

  async function request(method, params) {
    try { return await deps.request(method, params); } catch (err) { return refuse(String((err && err.message) || err).replace(/^Error: /, '')); }
  }
  /** One agent tool of the program: its JSON answer (or { image }), a refusal when the tool says it failed. */
  async function tool(name, args = {}) {
    const r = await request('tool.call', { name, arguments: args });
    const parts = Array.isArray(r && r.content) ? r.content : [];
    const text = parts.filter((c) => c && c.type === 'text').map((c) => c.text).join('\n');
    if (r && r.isError) refuse(text.replace(/^[a-z_]+: /, '') || `${name} failed`);
    const image = parts.find((c) => c && c.type === 'image');
    let value = null;
    try { value = text ? JSON.parse(text) : null; } catch { value = text; }
    return image ? { image, value } : value;
  }
  const run = (id, params = {}) => tool('command_run', { id, params });
  /** Commands that act on the selection, on `ids`: one step (selecting them first is in it). -> the last command's result. */
  async function onIds(list, id, params = {}) {
    const r = await tool('command_batch', { atomic: true, steps: [{ id: 'select.set', params: { ids: list } }, { id, params }] });
    const res = r && Array.isArray(r.results) ? r.results : [];
    return res.length ? res[res.length - 1].result : null;
  }

  // ───────────────────────────── drawings ─────────────────────────────

  async function drawings() {
    const r = await deps.inspect();
    const docs = Array.isArray(r && r.documents) ? r.documents : [];
    const active = Number.isInteger(r && r.activeDocument) ? r.activeDocument : -1;
    return docs.map((d, i) => ({ n: i + 1, title: String((d && d.title) || ''), dirty: !!(d && d.dirty), active: i === active }));
  }
  const pathFor = (d) => deps.pathOf(d.title) || '';
  const nameFor = (d) => (pathFor(d) ? baseName(pathFor(d)) : d.title);
  const isOurs = (d) => !!pathFor(d) && opened.has(fileKey(pathFor(d)));
  function row(d) {
    if (!isOurs(d)) return { file: d.n, name: nameFor(d), shown: d.active, ai: 'not opened by AI control' };
    return { file: d.n, name: nameFor(d), path: pathFor(d), unsaved: d.dirty, shown: d.active, ai: 'clear' };
  }
  function docOf(list, file) {
    if (file === undefined || file === null || file === '') return list.find((d) => d.active) || null;
    if (typeof file === 'number' || /^\d+$/.test(String(file))) return list.find((d) => d.n === Number(file)) || null;
    const f = String(file).toLowerCase();
    return list.find((d) => nameFor(d).toLowerCase() === f || d.title.toLowerCase() === f) || list.find((d) => pathFor(d) && fileKey(pathFor(d)) === fileKey(file)) || null;
  }
  /** The drawing a call is about, shown (the program's tools work on the drawing shown). */
  async function show(d) {
    if (!d.active) await run('document.activate', { index: d.n - 1 });
  }

  /** The drawing's summary (document.inspect): its artboards, layers and the places of the first artboard. */
  async function summary() {
    const doc = await tool('doc_inspect', {});
    const boards = (Array.isArray(doc && doc.artboards) ? doc.artboards : []).map(artboardRect).filter(Boolean);
    if (!boards.length) refuse('The drawing has no artboard to measure places from.');
    return { doc, boards, places: placesOf(boards[0]) };
  }

  // ───────────────────────────── the actions ─────────────────────────────

  async function state() {
    const list = await drawings();
    const shown = list.find((d) => d.active);
    return ok({ engine: 'new AlmostVector (Preview)', files: list.map(row), shown: shown ? shown.n : null, next: list.length ? 'read lists a drawing\'s layers and objects; look shows it.' : 'Call open with the absolute path of a drawing on this PC (.avec, .svg or .dxf).' });
  }

  async function open(p) {
    const path = String(p.path || '');
    if (!path) refuse('open needs path: the absolute path of a drawing on this PC (.avec, .svg or .dxf).');
    opened.add(fileKey(path));
    let list = await drawings();
    let d = list.find((x) => pathFor(x) && fileKey(pathFor(x)) === fileKey(path));
    if (d) {
      await show(d);
    } else {
      const before = list.length;
      await deps.openFile(path);
      for (const t0 = now(); ; await sleep(250)) {
        list = await drawings();
        d = list.length > before ? list.find((x) => x.active) || list[list.length - 1] : null;
        if (d) break;
        if (now() - t0 > 30000) refuse(`${baseName(path)} did not open in AlmostVector within 30 seconds (it may not be a drawing it can read).`);
      }
    }
    list = await drawings();
    const shownRow = list.find((x) => x.n === d.n) || d;
    return ok({ opened: row({ ...shownRow, active: true }), next: 'read lists its artboards, layers and objects; look shows it.' });
  }

  async function close(d) {
    if (d.dirty) refuse(`${nameFor(d)} has unsaved changes: the person saves them or throws them away. AI control does not throw work away.`);
    // (file.close is the person's command, not a tool's: the hub runs it itself, for a drawing with nothing unsaved)
    await request('engine.execute', { command: 'file.close', params: { index: d.n - 1 } });
    return ok({ closed: nameFor(d), files: (await drawings()).map(row) });
  }

  /** Every node of the layer tree as [{ node, layer }] (the layers' own rows apart). */
  function walk(layers) {
    const out = [];
    const go = (nodes, layer, depth) => {
      for (const n of Array.isArray(nodes) ? nodes : []) {
        if (depth === 0 || n.kind === 'Layer') go(n.children, n, depth + 1);
        else { out.push({ node: n, layer }); go(n.kind === 'Group' ? n.children : [], layer, depth + 1); }
      }
    };
    go(layers, null, 0);
    return out;
  }
  /** A paint as the program words it ("None", "#000000", a gradient's name) as read gives it: none, #rrggbb or the word. */
  const paintWord = (v) => (v === undefined || v === null || String(v).toLowerCase() === 'none' ? 'none' : String(v));
  const objectRow = (places) => ({ node: n, layer }) => ({
    id: n.id, kind: n.kind, ...(n.name && n.name !== n.kind ? { name: n.name } : {}), layer: layer ? layer.name : null,
    box_in: places.boxIn(n.bounds), ...(n.stroke !== undefined ? { stroke: paintWord(n.stroke), fill: paintWord(n.fill), stroke_width: n.strokeWidth } : {}),
    ...(n.visible === false ? { hidden: true } : {}), ...(n.locked ? { locked: true } : {}),
  });

  async function read(p) {
    const lists = Array.isArray(p.lists) && p.lists.length ? p.lists.map(String) : LISTS;
    const bad = lists.filter((l) => !LISTS.includes(l));
    if (bad.length) refuse(`lists: ${bad.join(', ')} is not a list. The lists are ${LISTS.join(', ')}.`);
    const offset = Math.max(0, Math.round(Number(p.offset) || 0));
    const limit = Math.min(200, Math.max(1, Math.round(Number(p.limit) || 50)));
    const { doc, boards, places } = await summary();
    const out = { counts: {} };
    if (lists.includes('artboards')) {
      out.artboards = boards.map((b, i) => ({ n: i + 1, size_in: [r4(b.w / PT), r4(b.h / PT)], ...(i ? { at_in: places.fromPt([b.x, b.y + b.h]) } : {}) }));
      out.counts.artboards = boards.length;
    }
    const layers = Array.isArray(doc.layers) ? doc.layers : [];
    if (lists.includes('layers')) {
      out.layers = layers.map((l) => ({ id: l.id, name: l.name, visible: l.visible !== false, locked: !!l.locked, objects: walk([l]).length }));
      out.counts.layers = layers.length;
    }
    if (lists.includes('objects')) {
      let rows = walk(layers);
      if (Array.isArray(p.ids) && p.ids.length) {
        const want = new Set(p.ids.map(Number));
        const missing = [...want].filter((id) => !rows.some((r) => r.node.id === id));
        if (missing.length) refuse(`There is no object ${missing.join(', ')} in the drawing: read lists the objects with their ids.`);
        rows = rows.filter((r) => want.has(r.node.id));
      }
      const page = rows.slice(offset, offset + limit).map(objectRow(places));
      if (p.geometry === true) {
        for (const o of page) {
          const node = await run('document.node', { id: o.id }).catch(() => null);
          const g = geometryOf(node, places);
          if (g) o.geometry = g;
        }
      }
      out.objects = page;
      out.counts.objects = rows.length;
      if (offset + limit < rows.length) out.next_offset = offset + limit;
    }
    out.units = 'inches from the first artboard\'s bottom-left corner, Y up';
    return ok(out);
  }

  async function look(p) {
    const { places } = await summary();
    const [w, h] = places.sizeIn;
    let box = [0, 0, w, h];
    if (p.box_in !== undefined) {
      const b = p.box_in;
      if (!Array.isArray(b) || b.length !== 4 || !b.every(finite) || !(b[2] > b[0] && b[3] > b[1])) refuse('box_in: [x0, y0, x1, y1] in inches from the artboard\'s bottom-left corner (Y up), x1 more than x0 and y1 more than y0');
      box = [Math.max(0, b[0]), Math.max(0, b[1]), Math.min(w, b[2]), Math.min(h, b[3])];
      if (!(box[2] > box[0] && box[3] > box[1])) refuse(`box_in is off the artboard: it is ${w} x ${h} inches`);
    }
    const maxPx = Math.min(1600, Math.max(200, Math.round(Number(p.max_px) || 1100)));
    const longIn = Math.max(box[2] - box[0], box[3] - box[1]);
    const side = Math.min(4096, Math.max(1, Math.round((maxPx * Math.max(w, h)) / longIn)));
    const shot = await tool('render_preview', { max_side: side });
    if (!shot || !shot.image) refuse('AlmostVector gave no picture of the drawing.');
    const img = shot.image;
    const ppi = (shot.value && Number(shot.value.width)) ? Number(shot.value.width) / w : side / Math.max(w, h);
    // (the picture's top is the artboard's top: Y up turns over)
    const px = [box[0] * ppi, (h - box[3]) * ppi, box[2] * ppi, (h - box[1]) * ppi].map(Math.round);
    const pic = await deps.crop(img.data, px, maxPx);
    return ok({ image: pic.base64, mime: 'image/png', box_in: box.map(r4), px: [pic.width, pic.height], px_per_inch: r2(pic.width / Math.max(0.001, box[2] - box[0])) });
  }

  /** stroke / fill / stroke_width -> the drawing tools' paint arguments (shop parts: a black line, no fill, unless asked). */
  function paint(p) {
    const f = { stroke: '#000000', fill: 'none', strokeWidth: 1 };
    if (p.stroke !== undefined) { if (p.stroke !== 'none' && !isColor(p.stroke)) refuse('stroke: "#rrggbb" or "none"'); f.stroke = p.stroke; }
    if (p.fill !== undefined) { if (p.fill !== 'none' && !isColor(p.fill)) refuse('fill: "#rrggbb" or "none"'); f.fill = p.fill; }
    if (p.stroke_width !== undefined) { const v = Number(p.stroke_width); if (!(v > 0 && v <= 1000)) refuse('stroke_width: points, more than 0'); f.strokeWidth = v; }
    if (f.stroke === 'none' && f.fill === 'none') refuse('stroke and fill are both none: it would not show');
    return f;
  }

  /** layer (a name): it becomes the current layer, where new drawing goes. */
  async function onLayer(name, doc) {
    if (name === undefined || name === null || name === '') return null;
    const l = (doc.layers || []).find((x) => String(x.name).toLowerCase() === String(name).toLowerCase());
    if (!l) refuse(`There is no layer named "${name}": layers op new makes one (read lists the layers).`);
    await run('layer.setCurrent', { id: l.id });
    return l.name;
  }

  function pts(p, min, max, what) {
    const v = p.pts_in;
    if (!Array.isArray(v) || v.length < min || v.length > max) refuse(`${what} needs pts_in: ${min === max ? min : `${min} or more`} points [[x, y], ...] in inches from the artboard's bottom-left corner (Y up)`);
    v.forEach((q, i) => { if (!Array.isArray(q) || q.length !== 2 || !q.every(finite)) refuse(`pts_in[${i}]: [x, y] in inches`); });
    return v;
  }

  async function draw(p) {
    const shape = String(p.shape || '');
    if (!SHAPES.includes(shape)) refuse(`draw needs shape: ${SHAPES.join(', ')}.`);
    const { doc, places } = await summary();
    const look = paint(p);
    const layer = await onLayer(p.layer, doc);
    let made;
    if (shape === 'line') {
      made = await tool('draw_path', { points: pts(p, 2, 2, 'line').map(places.toPt), closed: false, ...look });
    } else if (shape === 'polygon') {
      made = await tool('draw_path', { points: pts(p, 3, 5000, 'polygon').map(places.toPt), closed: true, ...look });
    } else if (shape === 'rectangle') {
      const b = p.rect_in;
      if (!Array.isArray(b) || b.length !== 4 || !b.every(finite) || !(b[2] > b[0] && b[3] > b[1])) refuse('rectangle needs rect_in: [x0, y0, x1, y1] in inches (x1 more than x0, y1 more than y0)');
      const [x, top] = places.toPt([b[0], b[3]]);
      const radius = p.corner_radius_in !== undefined ? Number(p.corner_radius_in) : 0;
      if (!(radius >= 0) || radius * 2 > Math.min(b[2] - b[0], b[3] - b[1])) refuse('corner_radius_in: 0 to half the rectangle\'s shorter side');
      made = await tool('draw_shape', { shape: 'rectangle', x, y: top, width: r4((b[2] - b[0]) * PT), height: r4((b[3] - b[1]) * PT), ...(radius ? { radius: r4(radius * PT) } : {}), ...look });
    } else if (shape === 'circle') {
      const c = p.center_in, r = Number(p.radius_in);
      if (!Array.isArray(c) || c.length !== 2 || !c.every(finite) || !(r > 0)) refuse('circle needs center_in [x, y] and radius_in (inches)');
      const [x, top] = places.toPt([c[0] - r, c[1] + r]);
      made = await tool('draw_shape', { shape: 'ellipse', x, y: top, width: r4(2 * r * PT), height: r4(2 * r * PT), ...look });
    } else if (shape === 'arc') {
      if (p.pts_in !== undefined) {
        const [s, t, e] = pts(p, 3, 3, 'arc');
        const circ = circleThrough(s, t, e);
        if (!circ) refuse('arc pts_in: the three points are on one line (or two are the same): no arc passes through them');
        made = await tool('draw_path', { d: svgArc(places, circ.c, circ.r, s, e, circ.ccw), ...look, fill: 'none' });
      } else {
        const c = p.center_in, r = Number(p.radius_in);
        if (!Array.isArray(c) || c.length !== 2 || !c.every(finite) || !(r > 0) || !finite(p.start_angle) || !finite(p.end_angle)) refuse('arc needs center_in, radius_in, start_angle and end_angle (degrees, counter-clockwise), or pts_in: start, a point on it, end');
        made = await tool('draw_path', { d: arcData(places, c, r, p.start_angle, p.end_angle), ...look, fill: 'none' });
      }
    } else {
      made = await tool('draw_path', { d: pathData(places, p.start_in, p.segments, p.closed === true), ...look });
    }
    const id = made && made.id;
    let row = { id, kind: shape };
    if (id !== undefined && id !== null) {
      const after = await summary();
      const found = walk(after.doc.layers).find((x) => x.node.id === id);
      if (found) row = objectRow(after.places)(found);
    }
    return ok({ drawn: row, undo: ONE_STEP });
  }

  function ids(p, min = 1) {
    const v = Array.isArray(p.ids) ? [...new Set(p.ids.map(Number))] : [];
    if (v.length < min || v.length > 5000 || !v.every((x) => Number.isInteger(x) && x >= 0)) refuse(`ids: ${min === 1 ? 'the' : `${min} or more`} object ids from read`);
    return v;
  }

  async function edit(p) {
    const op = String(p.op || '');
    if (!EDITS.includes(op)) refuse(`edit needs op: ${EDITS.join(', ')}.`);
    const { places } = await summary();
    const list = ids(p, op === 'combine' ? 2 : 1);
    const origin = () => (p.origin_in === undefined ? {} : (Array.isArray(p.origin_in) && p.origin_in.length === 2 && p.origin_in.every(finite) ? { origin: places.toPt(p.origin_in) } : refuse('origin_in: [x, y] in inches')));
    let r;
    if (op === 'move') {
      const dx = Number(p.dx_in ?? 0), dy = Number(p.dy_in ?? 0);
      if (!finite(dx) || !finite(dy) || (!dx && !dy)) refuse('move needs dx_in and/or dy_in (inches; right and up)');
      r = await tool('transform', { ids: list, dx: r4(dx * PT), dy: r4(-dy * PT) });
    } else if (op === 'rotate') {
      if (!finite(p.angle)) refuse('rotate needs angle: degrees counter-clockwise');
      r = await tool('transform', { ids: list, rotate: p.angle, ...origin() });
    } else if (op === 'scale') {
      const s = p.percent, sx = p.percent_x ?? s, sy = p.percent_y ?? s;
      if (!finite(sx) || !finite(sy) || !(sx > 0) || !(sy > 0)) refuse('scale needs percent (or percent_x and percent_y), more than 0');
      r = await tool('transform', { ids: list, ...(sx === sy ? { scale: sx } : { scaleX: sx, scaleY: sy }), ...origin() });
    } else if (op === 'offset') {
      const d = Number(p.distance_in);
      if (!finite(d) || !d) refuse('offset needs distance_in: inches outward (negative: inward)');
      if (p.joins !== undefined && !['round', 'miter', 'bevel'].includes(p.joins)) refuse('joins: round, miter or bevel');
      r = await onIds(list, 'object.path.offsetPath', { offset: r4(d * PT), ...(p.joins ? { joins: p.joins } : {}) });
    } else if (op === 'delete') {
      r = await onIds(list, 'edit.clear');
    } else if (op === 'duplicate') {
      const dx = Number(p.dx_in ?? 0), dy = Number(p.dy_in ?? 0);
      if (!finite(dx) || !finite(dy)) refuse('duplicate: dx_in and dy_in are inches');
      r = await onIds(list, 'edit.duplicate', { dx: r4(dx * PT), dy: r4(-dy * PT) });
    } else {
      if (!COMBINE.includes(p.operation)) refuse(`combine needs operation: ${COMBINE.join(', ')}.`);
      r = await tool('pathfinder', { ids: list, operation: p.operation });
    }
    // (offset, duplicate and combine make new objects: their ids, for the next call)
    const made = r && Array.isArray(r.ids) ? r.ids : null;
    return ok({ op, [op === 'delete' ? 'deleted' : 'edited']: list, ...(made && op !== 'move' && op !== 'rotate' && op !== 'scale' && op !== 'delete' ? { new_ids: made } : {}), undo: ONE_STEP });
  }

  async function layers(p) {
    const op = String(p.op || '');
    if (!LAYER_OPS.includes(op)) refuse(`layers needs op: ${LAYER_OPS.join(', ')}.`);
    const { doc } = await summary();
    const all = Array.isArray(doc.layers) ? doc.layers : [];
    const layerOf = () => {
      const l = all.find((x) => x.id === Number(p.id)) || (p.name !== undefined && op !== 'new' && op !== 'rename' ? all.find((x) => String(x.name).toLowerCase() === String(p.name).toLowerCase()) : null);
      if (!l) refuse('id: a layer\'s id from read lists layers');
      return l;
    };
    let r;
    if (op === 'new') {
      const name = String(p.name || '').trim();
      if (!name) refuse('layers new needs name');
      r = await run('layer.new', { name });
    } else if (op === 'rename') {
      const name = String(p.name || '').trim();
      if (!name) refuse('layers rename needs name');
      r = await run('layer.setProps', { id: layerOf().id, name });
    } else if (op === 'show' || op === 'hide') r = await run('layer.setProps', { id: layerOf().id, visible: op === 'show' });
    else if (op === 'lock' || op === 'unlock') r = await run('layer.setProps', { id: layerOf().id, locked: op === 'lock' });
    else if (op === 'delete') {
      if (all.length <= 1) refuse('A drawing keeps at least one layer.');
      r = await run('layer.delete', { id: layerOf().id });
    } else if (op === 'current') r = await run('layer.setCurrent', { id: layerOf().id });
    else r = await run('layer.move', { ids: ids(p), target: layerOf().id, place: 'inside' });
    const after = await summary();
    return ok({ op, result: r, layers: (after.doc.layers || []).map((l) => ({ id: l.id, name: l.name, visible: l.visible !== false, locked: !!l.locked })), ...(op === 'current' ? {} : { undo: ONE_STEP }) });
  }

  async function text(p) {
    const words = String(p.text ?? '');
    if (!words.trim()) refuse('text needs text: the words');
    if (!Array.isArray(p.at_in) || p.at_in.length !== 2 || !p.at_in.every(finite)) refuse('text needs at_in: [x, y], the start of its baseline, inches');
    const size = p.size === undefined ? 12 : Number(p.size);
    if (!(size >= 0.1 && size <= 1296)) refuse('size: points, 0.1 to 1296');
    const { doc, places } = await summary();
    await onLayer(p.layer, doc);
    const [x, y] = places.toPt(p.at_in);
    const r = await tool('add_text', { text: words, x, y, size, ...(p.font ? { font: String(p.font) } : {}) });
    return ok({ text: { id: r && r.id, at_in: p.at_in, size }, ...(r && r.overflow ? { overflow: true } : {}), undo: ONE_STEP });
  }

  async function exportAction(p, list) {
    const format = String(p.format || '');
    if (!EXPORTS.includes(format)) refuse(`export needs format: ${EXPORTS.join(', ')}.`);
    const path = String(p.path || '');
    if (!path) refuse(`export needs path: the absolute path of the .${format} file to write.`);
    const target = fileKey(path);
    const openHere = list.find((d) => pathFor(d) && fileKey(pathFor(d)) === target);
    if (openHere) refuse(`${nameFor(openHere)} is open in AlmostVector: export writes another file, never one that is open. Saving a drawing over its own file is save (the person's decision).`);
    // (a DXF goes to the plasma table: inches, 1 drawing unit an inch, its origin the first artboard's bottom-left corner)
    const r = await tool('export', { format, ...(format === 'dxf' ? { options: { unit: 'in', scale: 1 } } : {}) });
    const b64 = r && typeof r.dataBase64 === 'string' ? r.dataBase64 : null;
    if (!b64) refuse('AlmostVector gave no file for that export.');
    const bin = atob(b64);
    const data = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
    let w;
    try { w = await deps.writeExport({ path, data, overwrite: p.overwrite === true }); } catch (e) {
      const m = String((e && e.message) || e);
      refuse(/already exists/.test(m) ? `${baseName(path)} already exists: use another name, or ask the person before overwrite: true.` : `${baseName(path)} could not be written: ${m}`);
    }
    return ok({ wrote: (w && w.path) || path, bytes: (w && w.size) ?? data.length, format, ...(format === 'dxf' ? { units: 'inches ($INSUNITS 1): one drawing unit is an inch, the origin the first artboard\'s bottom-left corner', note: 'A circle on its own goes to the DXF as a CIRCLE and an arc on its own as an ARC; an outline of lines and arcs is one polyline whose arcs are exact arc segments (bulges).' } : {}), ...(Array.isArray(r.warnings) && r.warnings.length ? { warnings: r.warnings } : {}) });
  }

  async function save(d, p) {
    if (p.confirmed_by_person !== true) refuse('Saving writes over the person\'s own drawing: that is the person\'s decision. Refused unless confirmed_by_person: true because the person said to save it now. To keep a copy without asking, export it to another path.');
    if (!d.dirty) return ok({ saved: false, note: `${nameFor(d)} has no unsaved changes.` });
    await show(d);
    const done = await deps.save();
    return done ? ok({ saved: pathFor(d) || nameFor(d), note: 'Saved, as the person said.' }) : refuse(`${nameFor(d)} was not saved (the Save dialog was cancelled, or the write failed).`);
  }

  async function undoRedo(action) {
    const r = await tool(action, {});
    return ok({ [action === 'undo' ? 'undone' : 'redone']: (r && (r.label || r.undone || r.redone)) || true, result: r });
  }

  async function runCall({ method, params } = {}) {
    if (method !== 'almostvector') return fail(`AlmostVector answers the almostvector tool only (not "${method}").`);
    const p = params && typeof params === 'object' ? params : {};
    const action = p.action || 'state';
    if (!ACTIONS.includes(action)) return fail(`Unknown action "${action}". The actions are: ${ACTIONS.join(', ')}.`);
    if (action === 'state') return state();
    if (action === 'open') return open(p);
    const list = await drawings();
    const d = docOf(list, p.file);
    if (!d) return fail(list.length ? `No open drawing is "${p.file}": state lists the open drawings.` : 'No drawing is open in AlmostVector. Call open with the absolute path of a drawing on this PC (.avec, .svg or .dxf).');
    if (!isOurs(d)) return fail(`${nameFor(d)} was not opened by AI control. Call open with its path.`);
    if (action === 'close') return close(d);
    if (action === 'save') return save(d, p);
    await show(d);
    switch (action) {
      case 'read': return read(p);
      case 'look': return look(p);
      case 'draw': return draw(p);
      case 'edit': return edit(p);
      case 'layers': return layers(p);
      case 'text': return text(p);
      case 'export': return exportAction(p, list);
      default: return undoRedo(action);
    }
  }

  function call(req) {
    const go = chain.then(() => runCall(req)).catch((err) => (err instanceof Refused ? fail(err.message) : fail(String((err && err.message) || err))));
    chain = go.catch(() => {});
    return go;
  }
  return { call, opened };
}
