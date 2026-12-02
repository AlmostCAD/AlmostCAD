// Tests for drafting on the sheet (0.72.0, update B3: src/drawings/draft.js through model.js, render.js and dxf.js, and
// the DXF writer's colors, SOLIDs and extra linetypes). Made-up sheets in paper inches.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  draftShape, draftGeom, paperFrame, translateDraft, draftSnaps, draftLoops, draftElems, shapeSegs, aciOf, SYMBOLS, SYMBOL_IDS, LINE_STYLES,
} from '../src/drawings/draft.js';
import { xform, buildSheet } from '../src/drawings/model.js';
import { renderSheetSVG, draftPath } from '../src/drawings/render.js';
import { sheetToDXFReport } from '../src/drawings/dxf.js';
import { writeDXF, readDXF } from '../src/io/dxf.js';

const P = paperFrame();
// a view at 1/4" = 1'-0" (1/48) whose plan point (0, 0) sits at paper (8, 5)
const V = xform([8, 5], [0, 0], 1 / 48);
const near = (a, b, t = 1e-6) => Math.abs(a - b) <= t;
const nearPt = (p, q, t = 1e-6) => near(p[0], q[0], t) && near(p[1], q[1], t);
const SHEET = { sheet: { w: 17, h: 11 } };

test('paper frame and view frames: y up in the frame, y down on the paper', () => {
  assert.deepEqual(P.P([2, -3]), [2, 3]);
  assert.deepEqual(P.U([2, 3]), [2, -3]);
  const s = draftShape({ id: 'a', kind: 'line', a: [0, 0], b: [48, 48], style: 'wide' }, V, SHEET);
  assert.ok(nearPt(s.prims[0].a, [8, 5]) && nearPt(s.prims[0].b, [9, 4]), JSON.stringify(s.prims[0]));
  assert.equal(s.layer, 'DRAFT-WIDE');
  assert.equal(s.w, LINE_STYLES.wide.w);
});

test('each kind draws: lines, polylines with arcs, circles, arcs, ellipses, splines, points', () => {
  const pl = draftShape({ id: 'p', kind: 'pline', pts: [[1, -1], [3, -1], [3, -3]], bulges: [1, 0, 0], closed: false }, P, SHEET);
  assert.equal(pl.prims[0].t, 'poly');
  assert.match(draftPath(pl.prims), /A1 1 0 0 0 3 1/, 'a counterclockwise half circle as seen: SVG sweep 0');
  // an arc counterclockwise in the frame from 0 to 90 degrees: on the paper it starts at angle 0 and turns -90
  const ar = draftShape({ id: 'r', kind: 'arc', c: [0, 0], r: 48, a0: 0, da: Math.PI / 2 }, V, SHEET).prims[0];
  assert.ok(near(ar.r, 1) && near(ar.a0, 0) && near(ar.da, -Math.PI / 2), JSON.stringify(ar));
  assert.match(draftPath([ar]), /^M9 5A1 1 0 0 0 8 4$/);
  const ci = draftShape({ id: 'c', kind: 'circle', c: [5, -5], r: 1 }, P, SHEET);
  assert.ok(nearPt(ci.prims[0].c, [5, 5]) && ci.prims[0].r === 1);
  const el = draftShape({ id: 'e', kind: 'ellipse', c: [5, -5], ax: [2, 0], ratio: 0.5 }, P, SHEET).prims[0];
  assert.ok(el.closed && el.pts.length > 30);
  const half = draftShape({ id: 'e2', kind: 'ellipse', c: [5, -5], ax: [2, 0], ratio: 0.5, t0: 0, t1: Math.PI }, P, SHEET).prims[0];
  assert.ok(!half.closed && nearPt(half.pts[0], [7, 5]) && nearPt(half.pts[half.pts.length - 1], [3, 5], 1e-6));
  const sp = draftShape({ id: 's', kind: 'spline', pts: [[1, -1], [2, -2], [3, -1]], closed: false }, P, SHEET).prims[0];
  assert.ok(nearPt(sp.pts[0], [1, 1]) && nearPt(sp.pts[sp.pts.length - 1], [3, 1]) && sp.pts.length > 10);
  for (const look of ['cross', 'dot', 'x', 'circle']) {
    const pt = draftShape({ id: 'pt', kind: 'point', p: [2, -2], look }, P, SHEET);
    assert.ok(pt.prims.length + pt.fills.length > 0, look);
  }
});

test('construction lines run to the sheet\'s edges; reference planes never print', () => {
  const x = draftShape({ id: 'x', kind: 'xline', p: [2, -2], dir: [1, 1] }, P, SHEET).prims[0];
  const ends = [x.a, x.b].sort((a, b) => a[0] - b[0]);
  assert.ok(nearPt(ends[0], [0, 4]) && nearPt(ends[1], [4, 0]), JSON.stringify(ends));
  const r = draftShape({ id: 'y', kind: 'ray', p: [2, -2], dir: [1, 0] }, P, SHEET).prims[0];
  assert.ok(nearPt(r.a, [2, 2]) && nearPt(r.b, [17, 2]));
  const rp = draftShape({ id: 'z', kind: 'refplane', a: [1, -1], b: [5, -1], name: 'Grid A' }, P, SHEET);
  assert.equal(rp.noPrint, true);
  assert.equal(rp.texts[0].text, 'Grid A');
  const model = { w: 17, h: 11, views: [], drafts: [rp] };
  assert.match(renderSheetSVG(model), /data-kind="draft"/);
  assert.doesNotMatch(renderSheetSVG(model, { forPrint: true }), /data-kind="draft"/);
  const dxf = sheetToDXFReport(model).text;
  assert.ok(!/\nDRAFT-REFPLANE\n/.test(dxf.slice(dxf.indexOf('ENTITIES'))), 'not in the DXF');
});

test('arrows, donuts, double lines, break lines, match lines and insulation', () => {
  const a = draftShape({ id: 'a', kind: 'arrow', a: [1, -1], b: [3, -1], head: 'filled', size: 0.125, ends: 'both' }, P, SHEET);
  assert.equal(a.fills.length, 2, 'a filled head at each end');
  assert.ok(near(a.prims[0].a[0], 1 + 0.125 * 0.9) && near(a.prims[0].b[0], 3 - 0.125 * 0.9), 'the shaft stops at the heads\' backs');
  for (const head of ['open', 'dot', 'tick']) assert.ok(draftShape({ id: 'a', kind: 'arrow', a: [1, -1], b: [3, -1], head, size: 0.125 }, P, SHEET), head);
  const d = draftShape({ id: 'd', kind: 'donut', c: [5, -5], r0: 0.25, r1: 0.5 }, P, SHEET);
  assert.equal(d.fills[0].length, 2, 'a ring: its outside and its hole');
  const dl = draftShape({ id: 'l', kind: 'dline', pts: [[0, 0], [96, 0]], w: 12, just: 'center', caps: 'both' }, V, SHEET);
  assert.equal(dl.prims.length, 4);
  assert.ok(near(Math.abs(dl.prims[0].pts[0][1] - dl.prims[1].pts[0][1]), 12 / 48), 'the sides 12" apart at 1/4" = 1\'');
  const bl = draftShape({ id: 'b', kind: 'breakline', a: [1, -1], b: [5, -1], size: 0.25 }, P, SHEET).prims[0];
  assert.equal(bl.pts.length, 6);
  const ml = draftShape({ id: 'm', kind: 'matchline', a: [5, -1], b: [1, -1], text: 'MATCH LINE - SEE SHEET M-102' }, P, SHEET);
  assert.equal(ml.layer, 'DRAFT-MATCHLINE');
  assert.equal(ml.w, 0.024);
  assert.ok(near(ml.texts[0].ang, 0), 'drawn right to left, its words still read left to right');
  const ins = draftShape({ id: 'i', kind: 'insulation', pts: [[0, 0], [96, 0]], w: 2 }, V, SHEET);
  for (const p of ins.prims[0].pts) assert.ok(Math.abs(p[1] - 5) <= 1 / 48 + 1e-9 && p[0] >= 8 - 1e-9 && p[0] <= 10 + 1e-9);
});

test('regions: solid fills, hatches inside the outline, masking regions', () => {
  const sq = { pts: [[1, -1], [3, -1], [3, -3], [1, -3]] };
  const solid = draftShape({ id: 's', kind: 'region', loops: [sq], fill: 'solid', edge: 'none', color: '#1f50d0' }, P, SHEET);
  assert.equal(solid.fills.length, 1);
  assert.equal(solid.prims.length, 0, 'no boundary line');
  const hatch = draftShape({ id: 'h', kind: 'region', loops: [sq], fill: 'diagonalUp', edge: 'thin' }, P, SHEET);
  assert.ok(hatch.hatch.segs.length > 15);
  for (const g of hatch.hatch.segs) for (const [x, y] of [[g[0], g[1]], [g[2], g[3]]]) assert.ok(x >= 1 - 1e-9 && x <= 3 + 1e-9 && y >= 1 - 1e-9 && y <= 3 + 1e-9);
  assert.equal(hatch.prims.length, 1, 'its boundary line');
  const scaled = draftShape({ id: 'h2', kind: 'region', loops: [sq], fill: 'diagonalUp', pscale: 2, edge: 'none' }, P, SHEET);
  assert.ok(scaled.hatch.segs.length < hatch.hatch.segs.length * 0.6, 'scale 2: half as many lines');
  const mask = draftShape({ id: 'k', kind: 'region', loops: [sq], mask: true, fill: 'none', edge: 'none' }, P, SHEET);
  assert.equal(mask.mask, true);
  assert.equal(mask.fills.length, 0, 'a mask is not a colored fill');
  const svg = renderSheetSVG({ w: 17, h: 11, views: [], drafts: [mask, solid] });
  assert.match(svg, /class="mask"[^>]*fill="#fff"/);
  assert.match(svg, /class="fill"[^>]*fill="#1f50d0"/);
});

test('symbols: every one draws; a damper on a view is as wide as its duct, on the paper as at 1/4" = 1\'-0"', () => {
  for (const sym of SYMBOL_IDS) {
    const s = draftShape({ id: sym, kind: 'symbol', sym, at: [2, -2], ang: 0, size: SYMBOLS[sym].size, len: 36 }, P, SHEET);
    assert.ok(s && s.prims.length + s.fills.length > 0, sym);
  }
  const onView = draftShape({ id: 'd', kind: 'symbol', view: 'v', sym: 'damper', at: [0, 0], ang: 0, size: 12 }, V, SHEET);
  const blade = onView.prims[0];
  assert.ok(near(Math.abs(blade.a[1] - blade.b[1]), 12 / 48), 'the blade across a 12" duct');
  const onPaper = draftShape({ id: 'd2', kind: 'symbol', sym: 'damper', at: [2, -2], ang: 90, size: 12 }, P, SHEET).prims[0];
  assert.ok(near(Math.abs(onPaper.a[0] - onPaper.b[0]), 0.25), 'turned 90: across the other way, 1/4" long');
  // on the bare paper a real-size symbol is the one a 1/4" view draws, its smallest parts too (a fire damper's box,
  // its FD), and a flex is as long as its two clicks
  const bb = (sh) => { const b = sh.bbox; return [b[2] - b[0], b[3] - b[1]]; };
  for (const sym of ['fireDamper', 'accessDoor', 'damper', 'trapeze', 'vanes']) {
    const v = draftShape({ id: 'v1', kind: 'symbol', view: 'v', sym, at: [0, 0], ang: 0, size: 48 }, V, SHEET);
    const p = draftShape({ id: 'p1', kind: 'symbol', sym, at: [2, -2], ang: 0, size: 48 }, P, SHEET);
    assert.ok(near(bb(v)[0], bb(p)[0], 1e-6) && near(bb(v)[1], bb(p)[1], 1e-6), `${sym}: ${bb(p)} on the paper, ${bb(v)} on a 1/4" view`);
    if (v.texts.length) assert.ok(near(v.texts[0].size, p.texts[0].size, 1e-9), `${sym}: its text`);
  }
  const fd = draftShape({ id: 'fd', kind: 'symbol', sym: 'fireDamper', at: [2, -2], ang: 0, size: 48 }, P, SHEET);
  assert.ok(bb(fd)[1] < 1.5 && Math.min(...bb(fd)) < 0.5, `a 48" fire damper on the paper is about 1" across, its FD under it (${bb(fd)})`);
  const flex = draftShape({ id: 'fx', kind: 'symbol', sym: 'flex', at: [2, -2], ang: 0, size: 12, len: 3 }, P, SHEET);
  assert.ok(near(bb(flex)[0], 3, 0.02), `a flex clicked 3" long on the paper is 3" long (${bb(flex)})`);
  const north = draftShape({ id: 'n', kind: 'symbol', view: 'v', sym: 'north', at: [0, 0], ang: 0, size: 1 }, V, SHEET);
  assert.ok(near(north.prims[0].r, 0.4), 'a north arrow is sized on the paper even on a view');
  assert.equal(north.texts[0].text, 'N');
});

test('translateDraft, draftSnaps, draftLoops, draftElems, shapeSegs', () => {
  const ln = translateDraft({ kind: 'line', a: [0, 0], b: [1, 0] }, [2, 3]);
  assert.deepEqual([ln.a, ln.b], [[2, 3], [3, 3]]);
  const rg = translateDraft({ kind: 'region', loops: [{ pts: [[0, 0], [1, 0], [1, 1]] }] }, [1, 1]);
  assert.deepEqual(rg.loops[0].pts, [[1, 1], [2, 1], [2, 2]]);
  const sy = translateDraft({ kind: 'symbol', at: [0, 0] }, [5, 0]);
  assert.deepEqual(sy.at, [5, 0]);
  const sn = draftSnaps({ kind: 'line', a: [0, 0], b: [2, 0] });
  assert.deepEqual(sn.map((s) => s.kind), ['end', 'end', 'mid']);
  assert.deepEqual(draftSnaps({ kind: 'circle', c: [0, 0], r: 1 }).map((s) => s.kind), ['center', 'quad', 'quad', 'quad', 'quad']);
  assert.equal(draftLoops({ kind: 'circle', c: [0, 0], r: 1 }).length, 1);
  assert.equal(draftLoops({ kind: 'pline', pts: [[0, 0], [1, 0], [1, 1]], closed: true }).length, 1);
  assert.equal(draftLoops({ kind: 'pline', pts: [[0, 0], [1, 0], [1, 1]], closed: false }).length, 0);
  assert.equal(draftElems({ kind: 'pline', pts: [[0, 0], [1, 0], [1, 1]], bulges: [0, 0.5, 0], closed: false }).map((e) => e.t).join(), 'line,arc');
  const segs = shapeSegs(draftShape({ id: 'q', kind: 'pline', pts: [[1, -1], [2, -1], [2, -2]], closed: true }, P, SHEET));
  assert.equal(segs.length, 3);
  assert.equal(draftGeom({ kind: 'nothing' }), null);
  assert.equal(draftGeom({ kind: 'line', a: [0, 0] }), null, 'a malformed entity draws nothing');
});

test('buildSheet: drafting on the paper and on a view (it moves with the view; a view gone takes it away)', () => {
  const dw = {
    w: 17, h: 11, sheets: [{
      views: [], dims: [], notes: [], balloons: [], tables: [],
      drafts: [
        { id: 'k1', kind: 'line', a: [1, -1], b: [3, -1], style: 'wide', color: '#d00000' },
        { id: 'k2', kind: 'line', view: 'gone', a: [0, 0], b: [10, 0] },
        { id: 'k3', kind: 'nonsense' },
      ],
    }],
  };
  const m = buildSheet(dw, 0, { views: new Map() }, {});
  assert.deepEqual(m.drafts.map((d) => d.id), ['k1']);
  assert.equal(m.drafts[0].color, '#d00000');
});

test('render: a picked drafting line is drawn in the selection blue; dashes; the hit path stays off the print', () => {
  const s = draftShape({ id: 'k', kind: 'line', a: [1, -1], b: [3, -1], style: 'hidden' }, P, SHEET);
  const model = { w: 17, h: 11, views: [], drafts: [s] };
  const svg = renderSheetSVG(model, { selected: ['k'] });
  assert.match(svg, /class="stroke"[^>]*stroke="#1f7ac0"/);
  assert.match(svg, /stroke-dasharray="0.08 0.04"/);
  assert.match(svg, /class="hit"/);
  assert.doesNotMatch(renderSheetSVG(model, { forPrint: true }), /class="hit"/);
  // cropped with its view
  const c = draftShape({ id: 'c', kind: 'line', a: [0, -5], b: [17, -5] }, P, { ...SHEET, clip: { rect: [2, 2, 6, 6] } });
  assert.match(renderSheetSVG({ w: 17, h: 11, views: [], drafts: [c] }), /clip-path="url\(#jd-dclip-2_2_6_6\)"/);
});

test('DXF: layers by line style, colors, SOLID fills, hatch lines, masks first, crops', () => {
  const sq = { pts: [[1, -1], [3, -1], [3, -3], [1, -3]] };
  const shapes = [
    draftShape({ id: 'r', kind: 'line', a: [1, -5], b: [3, -5], style: 'phantom', color: '#d00000' }, P, SHEET),
    draftShape({ id: 's', kind: 'region', loops: [sq], fill: 'solid', edge: 'none' }, P, SHEET),
    draftShape({ id: 'h', kind: 'region', loops: [{ pts: [[5, -1], [7, -1], [7, -3], [5, -3]] }], fill: 'crosshatch', edge: 'thin' }, P, SHEET),
    draftShape({ id: 'm', kind: 'region', loops: [{ pts: [[9, -1], [10, -1], [10, -2], [9, -2]] }], mask: true, fill: 'none', edge: 'none' }, P, SHEET),
    draftShape({ id: 'a', kind: 'arc', c: [12, -5], r: 1, a0: 0, da: Math.PI / 2, style: 'hidden' }, P, SHEET),
    draftShape({ id: 'p', kind: 'pline', pts: [[1, -8], [3, -8], [3, -9]], bulges: [0.5, 0, 0], closed: false, style: 'medium' }, P, SHEET),
    draftShape({ id: 'c', kind: 'line', a: [0, -7], b: [17, -7], style: 'thin' }, P, { ...SHEET, clip: { rect: [2, 6, 6, 8] } }),
  ];
  const { text } = sheetToDXFReport({ w: 17, h: 11, views: [], drafts: shapes });
  const r = readDXF(text);
  const on = (layer) => r.entities.filter((e) => e.layer === layer);
  assert.equal(on('DRAFT-PHANTOM').length, 1);
  assert.equal(r.layerInfo['DRAFT-PHANTOM'].linetype, 'PHANTOM');
  assert.ok(on('DRAFT-HATCH').length >= 30, 'the crosshatch as lines');
  assert.equal(on('DRAFT-HIDDEN')[0].type, 'arc');
  const pl = on('DRAFT-MEDIUM')[0];
  assert.equal(pl.type, 'polyline');
  assert.ok(near(pl.bulges[0], 0.5), 'a bulge keeps its sign: it turns the same way as seen');
  const cut = on('DRAFT-THIN').filter((e) => e.type === 'line' && near(e.a[1], 11 - 7));
  assert.equal(cut.length, 1);
  assert.ok(near(Math.min(cut[0].a[0], cut[0].b[0]), 2) && near(Math.max(cut[0].a[0], cut[0].b[0]), 6), 'cut to its view\'s crop');
  // what the reader passes over: SOLIDs (filled regions, masks)
  assert.ok(r.warnings.every((w) => /SOLID/.test(w)), r.warnings.join('; '));
  const ents = text.slice(text.indexOf('ENTITIES'));
  const solids = ents.split('\n  0\nSOLID\n').length - 1;
  assert.ok(solids >= 2, 'the solid fill and the mask as SOLIDs');
  // the red line is red (ACI 1); the mask white (255) and before the other drafting
  assert.match(ents, /LINE\n {2}8\nDRAFT-PHANTOM\n 62\n1\n/);
  const iMask = ents.indexOf('DRAFT-MASK'), iFill = ents.indexOf('DRAFT-FILL');
  assert.ok(iMask > 0 && iMask < iFill, 'the mask goes first');
  assert.match(ents, /DRAFT-MASK\n 62\n255\n/);
  const r2000 = sheetToDXFReport({ w: 17, h: 11, views: [], drafts: shapes }, { version: 'R2000' }).text;
  assert.match(r2000, /AcDbTrace/);
  assert.ok(readDXF(r2000).warnings.every((w) => /SOLID/.test(w)));
});

test('writeDXF: SOLID corners go out in DXF\'s order; colors; extra linetypes only when a layer uses them', () => {
  const t = writeDXF({ units: 'in', layers: [{ name: 'A', color: 7 }], entities: [{ type: 'SOLID', layer: 'A', pts: [[0, 0], [1, 0], [1, 1], [0, 1]], color: 3 }] });
  const body = t.slice(t.indexOf('ENTITIES'));
  assert.match(body, /SOLID\n {2}8\nA\n 62\n3\n 10\n0\.0\n 20\n0\.0\n 30\n0\.0\n 11\n1\.0\n 21\n0\.0\n 31\n0\.0\n 12\n0\.0\n 22\n1\.0\n 32\n0\.0\n 13\n1\.0\n 23\n1\.0\n/);
  assert.doesNotMatch(t, /PHANTOM/);
  const t2 = writeDXF({ units: 'in', layers: [{ name: 'B', color: 7, linetype: 'PHANTOM' }], entities: [{ type: 'LINE', layer: 'B', a: [0, 0], b: [1, 0] }] });
  assert.match(t2, /\n {2}2\nPHANTOM\n/);
  assert.equal(readDXF(t2).layerInfo.B.linetype, 'PHANTOM');
  assert.equal(aciOf('#d00000'), 1);
  assert.equal(aciOf('#000000'), 7);
  assert.equal(aciOf('garbage'), 7);
});
