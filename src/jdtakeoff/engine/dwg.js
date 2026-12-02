// DWG drawings read in AlmostTakeoff itself (0.61.0: DWG built in): CadCraft 0.8's cc-dwg reader
// (./ccdwg, Apache-2.0, written clean-room from the Open Design Alliance's published DWG specification; its notice and
// licence are in ./ccdwg and THIRD-PARTY.txt) turns the file into its drawing model, and this puts that model in the shape
// parseDxf gives (dxf.js) - so a DWG is plotted and read exactly the way a DXF is (dxfpdf.js, dxfpage.js). No converter
// program, nothing leaves the page: the web version opens DWG too. AutoCAD R13 (1994) to 2018 drawings.
//
//   isDwg(bytes) -> whether the bytes start like a DWG of a family cc-dwg reads (AC1012 .. AC1032)
//   dwgToDxf(bytes) -> { dxf (parseDxf's shape), version ('AC1027'), notes [..], counts {type: n}, undrawn [[name, n]], error? }
//   modelToDxf(model) -> the same, from cc-dwg's drawing model (readDwg's)
//   DWG_NAMES[code] -> what the version is called ('AC1027' -> 'AutoCAD 2013')
//
// The model's fields follow DXF group codes with other names (start / end, radians, {x, y} points); the mapping is the
// one readEntity (dxf.js) makes from the codes, field by field. Types the DXF path does not draw pass through by name.
import { readDwg } from './ccdwg/read.js';
import { mtextPlain, specialChars, bulgedPoints, arcPoints } from './dxf.js';

const DEG = 180 / Math.PI;
const FAMILIES = new Set(['AC1012', 'AC1014', 'AC1015', 'AC1018', 'AC1021', 'AC1024', 'AC1027', 'AC1032']);
/** AutoCAD's own entity kinds (not another program's), by their DXF names. */
const AUTOCAD_OWN = /^(HELIX|MESH|SECTIONOBJECT|LIGHT|SUN|CAMERA|GEOPOSITIONMARKER|POINTCLOUD\w*|\w*SURFACE|WIPEOUT|IMAGE|\w*UNDERLAY|OLE2?FRAME|ARC_DIMENSION|LARGE_RADIAL_DIMENSION|3DSOLID|REGION|BODY|MLINE|RAY|XLINE|TOLERANCE|SHAPE)$/;

/** What each DWG version code is called (the format: AutoCAD 2018 to today's save as AC1032). */
export const DWG_NAMES = {
  'AC1.40': 'AutoCAD 1.4', 'AC1.50': 'AutoCAD 2.0', 'AC2.10': 'AutoCAD 2.1', AC1001: 'AutoCAD 2.2', AC1002: 'AutoCAD 2.5', AC1003: 'AutoCAD 2.6',
  AC1004: 'AutoCAD R9', AC1006: 'AutoCAD R10', AC1009: 'AutoCAD R11 / R12', AC1012: 'AutoCAD R13', AC1014: 'AutoCAD R14', AC1015: 'AutoCAD 2000',
  AC1018: 'AutoCAD 2004', AC1021: 'AutoCAD 2007', AC1024: 'AutoCAD 2010', AC1027: 'AutoCAD 2013', AC1032: 'AutoCAD 2018',
};

/** Whether the bytes are a DWG cc-dwg reads (R13 to 2018). */
export function isDwg(bytes) {
  if (!bytes || bytes.length < 6) return false;
  let s = '';
  for (let i = 0; i < 6; i++) s += String.fromCharCode(bytes[i]);
  return FAMILIES.has(s);
}
/** Whether the bytes start like any DWG (older ones too: "AC1009", "AC2.10"). */
export const looksDwg = (bytes) => !!bytes && bytes.length >= 6 && bytes[0] === 0x41 && bytes[1] === 0x43 && /^AC[0-9.]{4}$/.test(String.fromCharCode(...bytes.subarray(0, 6)));

const xy = (p) => (p ? [p.x || 0, p.y || 0] : [0, 0]);
const xyz = (p) => (p ? [p.x || 0, p.y || 0, p.z || 0] : [0, 0, 0]);

/** The fields every entity has, as readEntity's COMMON gives them. */
function common(e, paper, layout) {
  const c = e.color || {};
  const out = {
    type: e.type, layer: e.layer || '0', color: c.index != null ? c.index : 7, linetype: !e.linetype || /^bylayer$/i.test(e.linetype) ? 'BYLAYER' : /^byblock$/i.test(e.linetype) ? 'BYBLOCK' : e.linetype,
    lineweight: e.lineweight ?? -1, paper: paper ? 1 : 0, handle: e.handle || '', owner: e.owner || '',
  };
  if (c.rgb != null) out.trueColor = c.rgb;
  if (layout) out.layout = layout;
  if (e.thickness) out.thickness = e.thickness;
  if (e.ltscale != null && e.ltscale !== 1) out.ltscale = e.ltscale;
  if (e.invisible) out.hidden = 1;
  return out;
}

/** A text's fields (TEXT, ATTRIB, ATTDEF), as readEntity reads them. */
function textOf(e, o) {
  o.p = xy(e.insert);
  o.p2 = e.hAlign || e.vAlign ? xy(e.align || e.insert) : null;
  o.h = e.height || 0;
  o.text = specialChars(e.value || '');
  o.rot = (e.rotation || 0) * DEG;
  o.wf = e.widthFactor || 1;
  o.style = e.style || 'STANDARD';
  o.halign = e.hAlign || 0;
  o.valign = e.vAlign || 0;
  o.tag = e.tag || '';
  if (e.type !== 'TEXT' && ((e.flags || 0) & 1)) o.invisible = true;
  // (a multi-line attribute, R2018: its text is in its embedded MTEXT)
  if (e.mtext?.value && !e.value) o.text = mtextPlain(e.mtext.value);
  return o;
}

/** A hatch's loops as hatchOf gives them: each a closed list of [x, y]. */
function loopsOf(e) {
  const out = [];
  for (const L of e.loops || []) {
    if (L.polyline?.vertices?.length >= 2) {
      const vs = L.polyline.vertices.map((v) => [v.x, v.y, v.bulge || 0]);
      out.push(bulgedPoints(vs, true));
      continue;
    }
    const pts = [];
    for (const g of L.edges || []) {
      if (g.type === 'line') { pts.push(xy(g.start)); continue; }
      if (g.type === 'arc') {
        const a0 = (g.startAngle || 0) * DEG, a1 = (g.endAngle || 0) * DEG;
        const ccw = g.ccw !== false;
        pts.push(...arcPoints(g.center.x, g.center.y, g.radius, ccw ? a0 : -a0, ccw ? a1 : -a1, ccw).slice(0, -1));
        continue;
      }
      if (g.type === 'ellipse') {
        const mx = g.majorAxis.x, my = g.majorAxis.y, R = Math.hypot(mx, my), rot = Math.atan2(my, mx), r = R * (g.ratio || 1);
        let t0 = g.startAngle || 0, t1 = g.endAngle ?? 2 * Math.PI;
        if (g.ccw === false) [t0, t1] = [-t0, -t1];
        while (t1 <= t0) t1 += 2 * Math.PI;
        const n = Math.max(8, Math.ceil(((t1 - t0) * DEG) / 10));
        for (let k = 0; k < n; k++) {
          const t = t0 + ((t1 - t0) * k) / n, x = R * Math.cos(t), y = r * Math.sin(t);
          pts.push([g.center.x + x * Math.cos(rot) - y * Math.sin(rot), g.center.y + x * Math.sin(rot) + y * Math.cos(rot)]);
        }
        continue;
      }
      if (g.type === 'spline') { for (const p of g.fit?.length ? g.fit : g.control || []) pts.push(xy(p)); }
    }
    if (pts.length >= 3) out.push(pts);
  }
  return out;
}

/** A multileader as mleaderOf gives it: its text, where, how high and turned, and its leader lines to the landing. */
function mleaderOfModel(e, o) {
  const cx = e.context || {};
  const t = cx.text || null;
  o.type = 'MULTILEADER';
  o.text = t?.label ? mtextPlain(t.label) : '';
  o.p = t?.location ? xy(t.location) : null;
  o.h = t?.height || cx.textHeight || 0;
  o.rot = t?.direction ? Math.atan2(t.direction.y, t.direction.x) * DEG : 0;
  o.attach = t?.alignment || 1;
  o.width = t?.width || 0;
  o.leaders = [];
  for (const root of cx.roots || []) {
    const land = root.connection ? xy(root.connection) : null;
    const dir = root.direction || null, dl = root.landingDistance || 0;
    for (const line of root.lines || []) {
      const pts = (line.points || []).map(xy);
      if (land) pts.push(land);
      if (land && dir && dl > 0) pts.push([land[0] + dir.x * dl, land[1] + dir.y * dl]);
      if (pts.length >= 2) o.leaders.push(pts);
    }
  }
  return o;
}

/** One model entity as readEntity would have read it from a DXF (null: nothing the DXF path has a use for). */
function entityOf(e, paper, layout) {
  const o = common(e, paper, layout);
  switch (e.type) {
    case 'LINE': o.a = xy(e.start); o.b = xy(e.end); break;
    case 'POINT': o.p = xy(e.position); break;
    case 'CIRCLE': o.c = xy(e.center); o.r = e.radius || 0; break;
    case 'ARC': o.c = xy(e.center); o.r = e.radius || 0; o.a0 = (e.startAngle || 0) * DEG; o.a1 = (e.endAngle || 0) * DEG; break;
    case 'ELLIPSE': o.c = xy(e.center); o.major = xy(e.majorAxis); o.ratio = e.ratio || 1; o.t0 = e.startParam || 0; o.t1 = e.endParam ?? 2 * Math.PI; break;
    case 'LWPOLYLINE': o.pts = (e.vertices || []).map((v) => [v.x, v.y, v.bulge || 0]); o.closed = !!e.closed; o.width = e.constantWidth || 0; break;
    case 'POLYLINE_2D': case 'POLYLINE_3D':
      o.type = 'POLYLINE';
      o.flags = e.flags || 0;
      o.closed = !!e.closed || ((e.flags || 0) & 1) === 1;
      // (16: a spline's frame point - drawn through the fit ones, as readEntities leaves them out)
      o.pts = (e.vertices || []).filter((v) => !((v.flags || 0) & 16)).map((v) => [v.x, v.y, e.type === 'POLYLINE_2D' ? v.bulge || 0 : 0]);
      break;
    case 'SPLINE': o.ctrl = (e.control || []).map(xy); o.fit = (e.fit || []).map(xy); o.closed = !!e.closed; o.degree = e.degree || 3; break;
    case 'TEXT': case 'ATTRIB': case 'ATTDEF': textOf(e, o); break;
    case 'MTEXT':
      o.p = xy(e.insert); o.h = e.height || 0; o.w = e.width || 0; o.attach = e.attach || 1; o.style = e.style || 'STANDARD';
      o.text = mtextPlain(e.value || '');
      o.ls = e.lineSpacing || 1;
      o.rot = e.xAxis ? Math.atan2(e.xAxis.y, e.xAxis.x) * DEG : (e.direction || 0) * DEG;
      break;
    case 'INSERT': case 'MINSERT':
      o.type = 'INSERT';
      o.block = e.block || ''; o.p = xy(e.insert); o.sx = e.scale?.x ?? 1; o.sy = e.scale?.y ?? 1; o.rot = (e.rotation || 0) * DEG;
      o.cols = e.cols || 1; o.rows = e.rows || 1; o.dc = e.colSpacing || 0; o.dr = e.rowSpacing || 0;
      if (e.attribs?.length) o.attribs = e.attribs.map((a) => textOf(a, common(a, paper, layout)));
      break;
    case 'SOLID': case 'TRACE': case '3DFACE': {
      const p = (e.points || []).map(xy);
      while (p.length < 4) p.push(p[p.length - 1] || [0, 0]);
      // (DXF order 10, 11, 12, 13 drawn as 10, 11, 13, 12: readEntity's order)
      o.pts = [p[0], p[1], p[3], p[2]];
      break;
    }
    case 'VIEWPORT': {
      o.c = xy(e.center); o.w = e.width || 0; o.h = e.height || 0; o.view = xy(e.viewCenter); o.viewH = e.viewHeight || 0;
      o.twist = (e.twist || 0) * DEG; o.flags = e.status || 0;
      o.clipBy = o.flags & 65536 ? e.clipBoundary || null : null;
      o.off = (o.flags & 131072) !== 0;
      o.status = o.off ? 0 : 1;
      if (e.frozenLayers?.length) o.frozenLayers = e.frozenLayers.slice();
      break;
    }
    case 'HATCH': o.pattern = e.pattern || ''; o.solid = !!e.solid; o.loops = loopsOf(e); break;
    case 'ACAD_TABLE': o.block = e.block || ''; o.p = xy(e.insert); o.sx = 1; o.sy = 1; o.rot = e.horizDir ? Math.atan2(e.horizDir.y, e.horizDir.x) * DEG : (e.rotation || 0) * DEG; break;
    case 'LEADER': o.pts = (e.vertices || []).map((v) => [v.x, v.y, 0]); o.arrow = !!e.arrowhead; break;
    case 'MULTILEADER': case 'MLEADER': mleaderOfModel(e, o); break;
    default:
      // (another program's own object - AutoCAD MEP's duct, say - or a proxy of one: not drawn, counted for the flags)
      if (e.type === 'UNKNOWN' || e.type === 'ACAD_PROXY_ENTITY') { o.type = 'UNKNOWN'; o.dxfName = e.dxfName || e.className || e.type; break; }
      // dimensions are drawn from their own blocks, as a DXF's are
      if (/^DIMENSION|ARC_DIMENSION|LARGE_RADIAL_DIMENSION/.test(e.type)) {
        o.type = 'DIMENSION'; o.block = e.block || ''; o.p = xy(e.defPoint); o.text = specialChars(e.text || ''); o.measured = e.measurement || 0;
        break;
      }
      break;
  }
  return o;
}

/** The header as readHeader keeps it: "$NAME" -> a value, a point as [x, y(, z)]. */
function headerOf(h) {
  const out = {};
  for (const [k, v] of Object.entries(h || {})) {
    out[`$${k}`] = v && typeof v === 'object' && 'x' in v && 'y' in v ? ('z' in v ? xyz(v) : xy(v)) : v;
  }
  return out;
}

/**
 * A DWG file -> parseDxf's shape: { header, layers, styles, blocks, entities, layouts }. Model space and the active paper
 * space (the "*Paper_Space" block) are the entities (the paper's marked paper: 1 and its layout's name, as a DXF's
 * ENTITIES section has them); every other block keeps its entities; each paper space's first viewport is the paper's own
 * (id 1, as DXF 69 says).
 */
export function dwgToDxf(bytes) {
  return modelToDxf(readDwg(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)));
}

/** cc-dwg's drawing model (readDwg's) -> what dwgToDxf gives. */
export function modelToDxf(m) {
  const notes = (m.report?.notes || []).slice();
  if (m.report?.error) return { dxf: null, version: m.version, notes, counts: m.report.counts || {}, error: m.report.error };
  const layoutOfRecord = new Map((m.layouts || []).map((L) => [L.block, L]));
  const layers = new Map();
  for (const L of m.tables?.layers || []) {
    if (!L?.name) continue;
    const ci = L.color?.index;
    layers.set(L.name, {
      name: L.name, color: Math.abs(ci ?? 7) || 7, trueColor: L.color?.rgb ?? null, off: !!L.off || (ci != null && ci < 0), frozen: !!L.frozen,
      plot: L.plot !== false && !/^defpoints$/i.test(L.name), linetype: L.linetypeName || 'CONTINUOUS', lineweight: L.lineweight ?? -3, handle: L.handle || '',
    });
  }
  const styles = new Map();
  for (const S of m.tables?.styles || []) if (S?.name) styles.set(S.name, { name: S.name, font: S.font || '', width: S.widthFactor || 1, height: S.height || 0 });
  const blocks = new Map();
  const entities = [];
  const vpIds = (list) => { let n = 0; for (const e of list) if (e.type === 'VIEWPORT') e.id = ++n; return list; };
  for (const b of m.blocks || []) {
    const isModel = /^\*model_space$/i.test(b.name);
    const isPaper = /^\*paper_space/i.test(b.name);
    const lay = layoutOfRecord.get(b.record);
    const list = vpIds((b.entities || []).map((e) => entityOf(e, isPaper, isPaper ? lay?.name || null : null)));
    if (isModel) { entities.push(...list); continue; }
    // (the active paper space's entities are in the DXF's ENTITIES section; its block stays, empty)
    if (/^\*paper_space$/i.test(b.name)) { entities.push(...list); blocks.set(b.name, { name: b.name, base: xy(b.base), layout: lay?.name || null, handle: b.handle || '', record: b.record || '', entities: [] }); continue; }
    const xref = (b.flags || 0) & 4 ? b.xrefPath || b.name : null;
    blocks.set(b.name, { name: b.name, base: xy(b.base), layout: lay?.name || null, handle: b.handle || '', record: b.record || '', ...(xref ? { xref } : {}), entities: list });
  }
  const layouts = (m.layouts || []).map((L) => ({
    name: L.name || '', order: L.tabOrder || 0, blockRecord: L.block || '', handle: L.handle || '',
    limits: L.limits ? [L.limits.min?.x || 0, L.limits.min?.y || 0, L.limits.max?.x || 0, L.limits.max?.y || 0] : [0, 0, 0, 0],
    paper: [L.paper?.w || 0, L.paper?.h || 0],
  })).sort((a, b) => a.order - b.order);
  const unknown = Object.entries(m.report?.unknown || {}).filter(([k]) => !/^(MATERIAL|VISUALSTYLE|ACDB|ACAD_EVALUATION|ACSH_)/i.test(k));
  if (unknown.length) notes.push(`DWG objects not read: ${unknown.map(([k, n]) => `${k} ${n}`).join(', ')}`);
  // the drawn objects of another program's own kind, by name (in the model, the sheets and the blocks they use); AutoCAD's
  // own kinds the reader leaves undecoded (helixes, meshes, section planes: 3D, which no plot of a DXF draws either) are not
  const undrawn = new Map();
  const count = (list) => { for (const e of list) if (e.type === 'UNKNOWN' && !AUTOCAD_OWN.test(e.dxfName)) undrawn.set(e.dxfName, (undrawn.get(e.dxfName) || 0) + 1); };
  count(entities);
  for (const b of blocks.values()) count(b.entities);
  return { dxf: { header: headerOf(m.header), layers, styles, blocks, entities, layouts }, version: m.version, notes, counts: m.report?.counts || {}, undrawn: [...undrawn].sort((a, b) => b[1] - a[1]) };
}
