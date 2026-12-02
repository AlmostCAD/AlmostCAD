// A picture of the building for AI apps (0.106.0, part B4): the building's view - a level's plan, or the whole building in 3D -
// fitted to the picture, with the room, door, window and grid labels drawn INTO it (the screen's labels are page elements: a capture
// of the screen's canvas has none). Drawn with the 2D canvas from the live model's own data, so it does not depend on which
// workspace is showing, and so a test can look at its pixels.
//
//   pictureScene(live, plan, { view: 'plan'|'3d', level, cutMm, shapes, width, height }) -> scene    pure: what to draw, in pixels
//        scene = { width, height, view, level, prims: [{ k: 'poly'|'line'|'text', ... }], labels: [{ text, kind, x, y }], title }
//   paintScene(g, scene)                    a 2D canvas context painted with it
//   rasterize(scene) -> { width, height, data, ink }   the same without text, in plain code (Node tests count the pixels)
//   buildingPicture(app, { view, level, width, height }) -> { image (PNG base64), mime, width, height, view, level, labels }
import { meshesOfView } from './livedisplay.js';
import { KIND_COLORS } from './display.js';
import { MM_PER_IN } from './read.js';

const BG = '#ffffff';
const INK = '#1f2933';
const PENS = { cut: 2.2, heavy: 1.6, medium: 1.1, thin: 0.7, grid: 0.6 };
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
const LABEL_KINDS = new Set(['room', 'door', 'window', 'grid']);
const MAX_TRIS = 80000;

/** What goes in the picture's labels: a drawn text of these kinds (room tags, door and window marks, grid bubbles). */
const labelOf = (t) => (LABEL_KINDS.has(t.kind) && String(t.text || '').trim() ? { text: String(t.text).trim(), kind: t.kind } : null);

function fitter(pts, W, H, { top = 34, margin = 28 } = {}) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (!Number.isFinite(x0)) return null;
  const bw = Math.max(x1 - x0, 1), bh = Math.max(y1 - y0, 1);
  const k = Math.min((W - 2 * margin) / bw, (H - top - margin) / bh);
  const ox = (W - bw * k) / 2 - x0 * k, oy = top + (H - top - margin - bh * k) / 2;
  return { k, at: (x, y) => [ox + x * k, oy + (y1 - y) * k], box: [x0, y0, x1, y1] };
}

function planScene(live, plan, { level, cutMm, W, H, sheet = null }) {
  const v = live.building();
  const lv = v.levels.find((l) => l.id === level || l.name === level) || v.levels[0];
  if (!lv) return null;
  const P = plan.level(lv.id, cutMm ? { cutMm } : {});
  const pts = [];
  for (const p of P.poche) pts.push(...p.pts);
  for (const l of P.lines) pts.push(...l.pts);
  for (const t of P.texts) if (t.kind !== 'grid') pts.push(t.at);
  const f = fitter(pts, W, H);
  if (!f) return { empty: true, level: lv.name, prims: [], labels: [] };
  const prims = [], labels = [];
  // (B6) the level's sheet, when it is shown: the page under the plan, drawn first. sheet = { canvas, corners (plan inches, the
  // region's [x0,y0] [x1,y0] [x1,y1] [x0,y1]), opacity }
  if (sheet?.canvas && sheet.corners?.length === 4) prims.push({ k: 'image', canvas: sheet.canvas, pts: sheet.corners.map(([x, y]) => f.at(x, y)), alpha: sheet.opacity ?? 0.6 });
  for (const p of P.poche) prims.push({ k: 'poly', pts: p.pts.map(([x, y]) => f.at(x, y)), fill: '#3b4652', stroke: INK, w: 1 });
  for (const l of P.lines) {
    const q = l.pts.map(([x, y]) => f.at(x, y));
    if (q.length < 2) continue;
    const grid = l.pen === 'grid' || l.layer === 'grid';
    prims.push(l.k === 'poly' && l.closed && !grid ? { k: 'poly', pts: q, fill: null, stroke: l.layer === 'room' ? '#2e7d5b' : INK, w: PENS[l.pen] || 1, dash: l.layer === 'ceiling' } : { k: 'line', pts: q, color: grid ? '#9aa5b1' : l.layer === 'room' ? '#2e7d5b' : INK, w: PENS[l.pen] || 1, dash: grid });
  }
  for (const t of P.texts) {
    const lab = labelOf(t);
    const [x, y] = f.at(t.at[0], t.at[1]);
    const size = t.kind === 'room' ? 13 : 11;
    prims.push({ k: 'text', at: [x, y], text: String(t.text || ''), color: t.kind === 'room' ? '#14532d' : t.kind === 'grid' ? '#52606d' : '#7c2d12', size, anchor: 'middle' });
    if (lab) labels.push({ ...lab, x, y });
  }
  return { prims, labels, level: lv.name, scale: f.k };
}

// 3D: an orthographic view from the south-east, triangles painted far to near (a painter's order), each lit by its normal
const DIR = (() => { const d = [1, -1, 0.85], n = Math.hypot(...d); return d.map((v) => v / n); })();
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const n = Math.hypot(...a) || 1; return a.map((v) => v / n); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const LIGHT = norm([-0.35, -0.55, 0.8]);

function shade(rgb, k) { return `rgb(${Math.round(rgb[0] * k)},${Math.round(rgb[1] * k)},${Math.round(rgb[2] * k)})`; }

function solidScene(live, plan, { shapes, W, H }) {
  const v = live.building();
  const m = meshesOfView(v, shapes || [], live.B, live.head.elements);
  const els = m.elements.slice();
  for (const s of shapes || []) { const n = v.info[s.id]; if (n && !n.real && s.positions && s.indices) els.push({ id: s.id, kind: 'shape', positions: s.positions, indices: s.indices }); }
  const fwd = DIR.map((x) => -x), right = norm(cross(fwd, [0, 0, 1])), up = cross(right, fwd);
  const tris = [], pts = [];
  let total = 0;
  for (const e of els) total += e.indices.length / 3;
  const step = Math.max(1, Math.ceil(total / MAX_TRIS));
  for (const e of els) {
    const P = e.positions, I = e.indices;
    const rgb = [(KIND_COLORS[e.kind] ?? KIND_COLORS.shape) >> 16 & 255, (KIND_COLORS[e.kind] ?? KIND_COLORS.shape) >> 8 & 255, (KIND_COLORS[e.kind] ?? KIND_COLORS.shape) & 255];
    for (let t = 0; t < I.length; t += 3 * step) {
      const a = [P[I[t] * 3], P[I[t] * 3 + 1], P[I[t] * 3 + 2]], b = [P[I[t + 1] * 3], P[I[t + 1] * 3 + 1], P[I[t + 1] * 3 + 2]], c = [P[I[t + 2] * 3], P[I[t + 2] * 3 + 1], P[I[t + 2] * 3 + 2]];
      const n = norm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]));
      const s = [a, b, c].map((p) => [dot(p, right), dot(p, up), dot(p, fwd)]);
      tris.push({ s, depth: (s[0][2] + s[1][2] + s[2][2]) / 3, k: 0.5 + 0.5 * Math.abs(dot(n, LIGHT)), rgb, room: e.kind === 'room' });
      pts.push([s[0][0], s[0][1]], [s[1][0], s[1][1]], [s[2][0], s[2][1]]);
    }
  }
  if (!tris.length) return { empty: true, prims: [], labels: [] };
  const f = fitter(pts, W, H);
  tris.sort((p, q) => q.depth - p.depth);
  const prims = tris.map((t) => { const q = t.s.map((p) => f.at(p[0], p[1])); return { k: 'poly', pts: q, fill: shade(t.rgb, t.room ? Math.min(1, t.k + 0.1) : t.k), stroke: null, tri: true, alpha: t.room ? 0.85 : 1 }; });
  // labels: each level's plan texts, set at the floor (rooms, grid) or at the sill-and-door height (marks)
  const labels = [];
  const proj = (x, y, z) => f.at(dot([x, y, z], right), dot([x, y, z], up));
  for (const lv of v.levels) {
    let P;
    try { P = plan.level(lv.id, {}); } catch { continue; }
    for (const t of P.texts) {
      const lab = labelOf(t);
      if (!lab) continue;
      const z = P.z.floorIn + (t.kind === 'door' || t.kind === 'window' ? 48 : t.kind === 'room' ? 2 : 0);
      const [x, y] = proj(t.at[0], t.at[1], z);
      prims.push({ k: 'text', at: [x, y], text: lab.text, color: t.kind === 'room' ? '#14532d' : t.kind === 'grid' ? '#52606d' : '#7c2d12', size: t.kind === 'room' ? 13 : 11, anchor: 'middle', halo: true });
      labels.push({ ...lab, x, y });
    }
  }
  return { prims, labels, scale: f.k };
}

export function pictureScene(live, plan, { view = '3d', level = null, cutMm, shapes, sheet = null, width = 1024, height = 768 } = {}) {
  const W = Math.round(width), H = Math.round(height);
  const s = view === 'plan' ? planScene(live, plan, { level, cutMm, W, H, sheet }) : solidScene(live, plan, { shapes, W, H });
  if (!s) return null;
  const name = live.building().name || 'Building';
  const title = view === 'plan' ? `${name} - ${s.level} plan` : `${name} - 3D`;
  return { width: W, height: H, view, level: s.level || null, title, prims: s.prims, labels: s.labels, empty: !!s.empty };
}

export function paintScene(g, scene) {
  g.save();
  g.fillStyle = BG; g.fillRect(0, 0, scene.width, scene.height);
  g.lineJoin = 'round'; g.lineCap = 'round';
  const texts = [];
  for (const p of scene.prims) {
    if (p.k === 'image') {
      // the canvas's corners (top-left, top-right, bottom-left) are the quad's [3], [2], [0]
      const [S0, , S2, S3] = p.pts, cw = p.canvas.width, ch = p.canvas.height;
      g.save();
      g.globalAlpha = p.alpha;
      g.transform((S2[0] - S3[0]) / cw, (S2[1] - S3[1]) / cw, (S0[0] - S3[0]) / ch, (S0[1] - S3[1]) / ch, S3[0], S3[1]);
      g.drawImage(p.canvas, 0, 0);
      g.restore();
    } else if (p.k === 'poly') {
      g.beginPath();
      p.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      if (p.fill || p.closed !== false) g.closePath();
      g.globalAlpha = p.alpha ?? 1;
      if (p.fill) { g.fillStyle = p.fill; g.fill(); if (p.tri) { g.strokeStyle = p.fill; g.lineWidth = 0.6; g.stroke(); } }
      g.globalAlpha = 1;
      if (p.stroke) { g.strokeStyle = p.stroke; g.lineWidth = p.w || 1; g.setLineDash?.(p.dash ? [5, 4] : []); g.stroke(); g.setLineDash?.([]); }
    } else if (p.k === 'line') {
      g.beginPath();
      p.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.strokeStyle = p.color; g.lineWidth = p.w || 1; g.setLineDash?.(p.dash ? [6, 4] : []); g.stroke(); g.setLineDash?.([]);
    } else texts.push(p);
  }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const t of texts) {
    g.font = `600 ${t.size || 12}px sans-serif`;
    if (t.halo) { g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,0.9)'; g.strokeText(t.text, t.at[0], t.at[1]); }
    g.fillStyle = t.color || INK;
    g.fillText(t.text, t.at[0], t.at[1]);
  }
  g.font = '600 15px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top'; g.fillStyle = INK;
  g.fillText(scene.title, 12, 10);
  g.restore();
}

/** The scene's shapes in plain code (no text): a scanline fill and thin lines on white. -> { width, height, data (RGBA), ink: the pixels that are not white } */
export function rasterize(scene) {
  const { width: W, height: H } = scene;
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  const put = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return; const i = (y * W + x) * 4; data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; };
  const col = (s) => { const m = /^#(..)(..)(..)$/.exec(s || ''); if (m) return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)]; const r = /^rgb\((\d+),(\d+),(\d+)\)$/.exec(s || ''); return r ? [+r[1], +r[2], +r[3]] : [0, 0, 0]; };
  const line = (a, b, c) => { const n = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]))) + 1; for (let i = 0; i <= n; i++) put(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n, c); };
  for (const p of scene.prims) {
    if ((p.k === 'poly' && p.fill) || p.k === 'image') {
      const c = p.k === 'image' ? [214, 219, 226] : col(p.fill);   // (a sheet's page: its extent, in a pale grey)
      let y0 = Infinity, y1 = -Infinity;
      for (const q of p.pts) { y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
      for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(H - 1, Math.ceil(y1)); y++) {
        const xs = [];
        for (let i = 0; i < p.pts.length; i++) { const a = p.pts[i], b = p.pts[(i + 1) % p.pts.length]; if ((a[1] <= y + 0.5) !== (b[1] <= y + 0.5)) xs.push(a[0] + (y + 0.5 - a[1]) / (b[1] - a[1]) * (b[0] - a[0])); }
        xs.sort((u, w) => u - w);
        for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.ceil(xs[i]); x <= Math.floor(xs[i + 1]); x++) put(x, y, c);
      }
    }
    if ((p.k === 'poly' && p.stroke) || p.k === 'line') {
      const c = col(p.k === 'line' ? p.color : p.stroke), n = p.pts.length;
      for (let i = 0; i + 1 < n; i++) line(p.pts[i], p.pts[i + 1], c);
      if (p.k === 'poly' && n > 2) line(p.pts[n - 1], p.pts[0], c);
    }
  }
  let ink = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] !== 255 || data[i + 1] !== 255 || data[i + 2] !== 255) ink++;
  return { width: W, height: H, data, ink };
}

/** The picture the AI is given: PNG base64 of the building's view. `view`: 'current' (what BUILDING shows now), 'plan' (a level) or '3d'. */
export async function buildingPicture(app, { view = 'current', level = null, width = 1024, height = 768 } = {}) {
  const host = app.buildingLive;
  const live = await host?.ensure();
  if (!live) throw new Error('No building is open in this design');
  const ws = app.buildingWs;
  let mode = view, lv = level;
  if (view === 'current') { mode = ws?.mode === 'plan' ? 'plan' : '3d'; if (mode === 'plan' && !lv) lv = ws.level || null; }
  const lvId = mode === 'plan' ? (live.building().levels.find((l) => l.id === lv || l.name === lv) || live.building().levels[0])?.id : null;
  const scene = pictureScene(live, host.plan, { view: mode, level: lv, cutMm: ws?.cutMm, shapes: host.shapes, sheet: lvId ? ws?.sheets?.forPicture?.(lvId) : null, width, height });
  if (!scene) throw new Error('The building has no levels to draw');
  const c = document.createElement('canvas');
  c.width = scene.width; c.height = scene.height;
  paintScene(c.getContext('2d'), scene);
  const url = c.toDataURL('image/png');
  return { image: url.slice(url.indexOf(',') + 1), mime: 'image/png', width: scene.width, height: scene.height, view: mode, ...(scene.level ? { level: scene.level } : {}), labels: scene.labels.length, empty: scene.empty, drawn: scene.prims.length };
}
