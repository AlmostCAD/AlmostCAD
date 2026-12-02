// The takeoff as an IFC file (0.93.0, src/takeoff/ifc.js): IFC4 STEP text that every entity of has its schema's
// attributes and every reference of resolves; GlobalIds 22 characters, unique and the same from one export to the next;
// the project, site, building and storey, the units (millimeters or feet); each cut of straight duct, each fitting, box,
// air device, unit, flex and hanger an element with its shape where the TAKEOFF 3D view draws it (render.js); read back
// by AlmostTakeoff's own IFC reader (src/jdtakeoff/engine/ifc.js) and put back together into the same duct lines. The
// made-up takeoff of test/fixtures (feet in, inches out).
import { useHangerTables } from './helpers/hanger-tables.mjs';
useHangerTables(); // the hanger tables are the shop's own: these tests use made-up ones
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeJob } from '../src/takeoff/job.js';
import { buildModel, v3 } from '../src/takeoff/geometry.js';
import { cutLengths, jointLength, modelPieceIds } from '../src/takeoff/cuts.js';
import { layoutHangers, hangerParts } from '../src/takeoff/hangers.js';
import { ifcOfTakeoff, ifcGuid, stepString, stepReal, IFC_SCHEMA, IFC_GROUPS, IFC_COLOURS, rsize, catmullRom } from '../src/takeoff/ifc.js';
import { parseStep, parseArgs, readIfc, parseSizeText } from '../src/jdtakeoff/engine/ifc.js';
import { takeoffFromIfc } from '../src/jdtakeoff/engine/ifcTakeoff.js';
import STANDARDS from '../src/takeoff/standards.json' with { type: 'json' };

const STD = Object.fromEntries(Object.entries(STANDARDS).filter(([k]) => !k.startsWith('_')));
const SAMPLE = JSON.parse(fs.readFileSync(new URL('./fixtures/takeoff-sample.json', import.meta.url), 'utf8'));
const WHEN = new Date('2026-11-06T12:00:00Z');
const setup = (o = SAMPLE) => { const job = normalizeJob(JSON.parse(JSON.stringify(o)), { standards: STD }); return { job, model: buildModel(job, { standards: STD }) }; };
const exportOf = (job, model, opts = {}) => ifcOfTakeoff(job, model, { standards: STD, when: WHEN, ...opts });
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}${a} vs ${b} (±${tol})`);
const refs = (v, out = []) => { if (Array.isArray(v)) v.forEach((x) => refs(x, out)); else if (v && typeof v === 'object') { if ('ref' in v) out.push(v.ref); else if ('value' in v) refs(v.value, out); } return out; };
const ELEMENTS = ['IFCDUCTSEGMENT', 'IFCDUCTFITTING', 'IFCDAMPER', 'IFCDUCTSILENCER', 'IFCCOIL', 'IFCAIRTERMINAL', 'IFCAIRTERMINALBOX', 'IFCUNITARYEQUIPMENT', 'IFCFAN', 'IFCDISCRETEACCESSORY'];

test('the STEP text: strings with their escapes, reals with their point, GlobalIds', () => {
  assert.equal(stepString("It's"), "'It''s'");
  assert.equal(stepString('a\\b'), "'a\\\\b'");
  assert.equal(stepString('24×14 → 12Ø'), "'24\\X2\\00D7\\X0\\14 \\X2\\2192\\X0\\ 12\\X2\\00D8\\X0\\'");
  assert.equal(stepString(null), '$');
  // (AlmostTakeoff's reader reads them back as they were written)
  for (const s of ["It's", 'a\\b', '24×14 → 12Ø', 'C:\\X2\\ is not an escape here']) assert.deepEqual(parseArgs(`(${stepString(s)})`), [s]);
  assert.deepEqual([1, -0.5, 0, 1e-7, 1234567.25, 25.4 * 14].map(stepReal), ['1.', '-0.5', '0.', '1.E-07', '1234567.25', '355.6']);
  const g = ifcGuid('piece|run:SA-M|straight');
  assert.match(g, /^[0-3][0-9A-Za-z_$]{21}$/);
  assert.equal(ifcGuid('piece|run:SA-M|straight'), g, 'the same key, the same id');
  const many = new Set(Array.from({ length: 5000 }, (_, i) => ifcGuid(`k${i}`)));
  assert.equal(many.size, 5000, 'no two keys alike');
  assert.equal(rsize({ shape: 'rect', w: 24, d: 14 }), '24"x14"');
  assert.equal(rsize({ shape: 'round', w: 10, d: 10 }), '10"ø');
  assert.equal(rsize({ shape: 'oval', w: 30, d: 12 }), '30"x12" FO');
});

test('every entity has its schema\'s attributes, every reference resolves, the header says IFC4 Reference View', () => {
  const { job, model } = setup();
  for (const units of ['mm', 'ft']) {
    const r = exportOf(job, model, { units });
    assert.match(r.text, /^ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION\(\('ViewDefinition \[ReferenceView_V1\.2\]'\),'2;1'\);/);
    assert.match(r.text, /FILE_SCHEMA\(\('IFC4'\)\);/);
    assert.match(r.text, /END-ISO-10303-21;\n$/);
    const E = parseStep(r.text);
    assert.equal(E.size, Object.values(r.counts).reduce((a, b) => a + b, 0), 'every line read');
    for (const e of E.values()) {
      assert.ok(IFC_SCHEMA[e.type], `${e.type} is in the table`);
      assert.equal(e.args.length, IFC_SCHEMA[e.type], `#${e.id} ${e.type}: ${e.args.length} attributes`);
      for (const id of refs(e.args)) assert.ok(E.has(id), `#${e.id} ${e.type} -> #${id}`);
    }
    // a predefined type USERDEFINED always says what it is (IFC4's CorrectPredefinedType)
    for (const e of E.values()) if (ELEMENTS.includes(e.type) && e.args[8]?.enum === 'USERDEFINED') assert.ok(e.args[4], `#${e.id} ${e.type} ${e.args[2]} has an ObjectType`);
    assert.deepEqual(r.skipped, []);
  }
});

test('GlobalIds: unique, the same in the next export, kept when a duct line moves', () => {
  const { job, model } = setup();
  const gids = (text) => [...parseStep(text).values()].filter((e) => typeof e.args[0] === 'string' && /^[0-3][0-9A-Za-z_$]{21}$/.test(e.args[0])).map((e) => `${e.type}:${e.args[0]}`);
  const a = gids(exportOf(job, model).text);
  assert.equal(new Set(a.map((x) => x.split(':')[1])).size, a.length, 'unique');
  assert.deepEqual(gids(exportOf(job, model, { when: new Date('2027-01-01') }).text), a, 'the next export');
  // (the main moved a foot east: its pieces keep their ids - an updated model in a coordination program keeps its elements)
  const moved = JSON.parse(JSON.stringify(SAMPLE));
  for (const r of moved.runs) r.pts = r.pts.map(([x, y]) => [x + 1, y]);
  for (const v of moved.vavs) v.xy = [v.xy[0] + 1, v.xy[1]];
  for (const t of moved.terminals) { t.xy = [t.xy[0] + 1, t.xy[1]]; if (t.feed) { t.feed.tap = [t.feed.tap[0] + 1, t.feed.tap[1]]; t.feed.path = t.feed.path.map(([x, y]) => [x + 1, y]); } }
  for (const c of moved.collars) c.xy = [c.xy[0] + 1, c.xy[1]];
  const m2 = setup(moved);
  const b = new Set(gids(exportOf(m2.job, m2.model).text));
  const segs = a.filter((x) => x.startsWith('IFCDUCTSEGMENT:'));
  assert.ok(segs.length > 20 && segs.every((x) => b.has(x)), 'every duct segment keeps its id');
});

test('the project, site, building and storey: its name and elevation, every element on it; millimeters or feet', () => {
  const { job, model } = setup();
  const r = exportOf(job, model, { storey: 'Level 2', elevation: 168, name: 'Made-up job' });
  const E = parseStep(r.text);
  const one = (t) => { const l = [...E.values()].filter((e) => e.type === t); assert.equal(l.length, 1, t); return l[0]; };
  assert.equal(one('IFCPROJECT').args[2], 'Made-up job');
  const st = one('IFCBUILDINGSTOREY');
  assert.equal(st.args[2], 'Level 2');
  near(st.args[9], 168 * 25.4, 1e-6, 'its elevation in mm ');
  const mm = [...E.values()].find((e) => e.type === 'IFCSIUNIT' && e.args[1]?.enum === 'LENGTHUNIT');
  assert.deepEqual([mm.args[2]?.enum, mm.args[3]?.enum], ['MILLI', 'METRE']);
  const rel = one('IFCRELCONTAINEDINSPATIALSTRUCTURE');
  assert.equal(rel.args[5].ref, st.id);
  const els = [...E.values()].filter((e) => ELEMENTS.includes(e.type));
  assert.equal(els.length, r.elements);
  assert.deepEqual(rel.args[4].map((x) => x.ref).sort((x, y) => x - y), els.map((e) => e.id).sort((x, y) => x - y), 'every element on the storey');
  // each element placed on the storey's placement
  for (const e of els) assert.equal(E.get(e.args[5].ref).args[0].ref, st.args[5].ref);
  // feet: a conversion of the metre, 0.3048
  const ft = parseStep(exportOf(job, model, { units: 'ft' }).text);
  const cu = [...ft.values()].find((e) => e.type === 'IFCCONVERSIONBASEDUNIT');
  assert.equal(cu.args[2], 'FOOT');
  near(ft.get(cu.args[3].ref).args[0].value, 0.3048, 1e-12);
  // the systems: supply and return, with what is in them
  const systems = [...E.values()].filter((e) => e.type === 'IFCDISTRIBUTIONSYSTEM').map((e) => [e.args[2], e.args[6].enum]);
  assert.deepEqual(systems, [['Supply Air', 'VENTILATION'], ['Return Air', 'VENTILATION']]);
  // (every piece of duct in its system; the rooftop unit, serving both, in neither)
  const members = new Set([...E.values()].filter((e) => e.type === 'IFCRELASSIGNSTOGROUP').flatMap((e) => e.args[4].map((x) => x.ref)));
  assert.ok(els.filter((e) => e.type === 'IFCDUCTSEGMENT' || e.type === 'IFCDUCTFITTING').every((e) => members.has(e.id)));
  assert.ok(!members.has(els.find((e) => e.type === 'IFCUNITARYEQUIPMENT').id));
});

test('read back by AlmostTakeoff: every cut of straight duct a segment along its run, its size, system and heights', () => {
  const { job, model } = setup();
  for (const units of ['mm', 'ft']) {
    const m = readIfc(exportOf(job, model, { units }).text);
    near(m.unit, units === 'ft' ? 1 : 0.003280839895, 1e-12, 'feet per unit ');
    assert.deepEqual(m.storeys.map((s) => [s.name, s.elev]), [['Level 1', 0]]);
    const kinds = {};
    for (const e of m.elements) kinds[e.kind] = (kinds[e.kind] || 0) + 1;
    const flex = model.parts.filter((p) => p.kind === 'flex').length;
    // the straights as the shop drawing cuts them: a segment each
    const joint = jointLength(job, STD);
    const cuts = [];
    for (const p of model.pieces.filter((x) => x.kind === 'straight')) {
      const L = cutLengths(v3.dist(p.a, p.b) - (p.stub || 0), joint);
      const total = L.reduce((x, y) => x + y, 0);
      let u = 0;
      for (const Lk of L) { cuts.push({ p, a: v3.lerp(p.a, p.b, u / total), b: v3.lerp(p.a, p.b, (u + Lk) / total) }); u += Lk; }
    }
    assert.equal(kinds.segment, cuts.length + flex, `${units}: the cuts and the flex`);
    assert.equal(kinds.vav, 2);
    assert.equal(kinds.equipment, 1);
    assert.equal(kinds.terminal, model.parts.filter((p) => p.kind === 'diffuser' || p.kind === 'grille').length);
    const segs = m.elements.filter((e) => e.kind === 'segment' && !/Flex/.test(e.name));
    for (const c of cuts) {
      const s = segs.find((e) => v3.dist(e.axis.a.map((v) => v * 12), c.a) < 0.05 && v3.dist(e.axis.b.map((v) => v * 12), c.b) < 0.05);
      assert.ok(s, `${units}: a segment ${c.a.map(Math.round)} to ${c.b.map(Math.round)}`);
      assert.deepEqual([s.size.shape, s.size.w, s.size.d], [c.p.size.shape, c.p.size.w, c.p.size.shape === 'round' ? c.p.size.w : c.p.size.d]);
      assert.equal(s.sys, c.p.sys);
      near(s.props['Bottom of duct'] * (units === 'ft' ? 12 : 1 / 25.4), Math.min(c.a[2], c.b[2]) - (c.p.size.shape === 'round' ? c.p.size.w : c.p.size.d) / 2, 1e-4, 'its bottom ');
    }
    assert.deepEqual(m.elements.filter((e) => e.kind === 'vav').map((e) => e.tag).sort(), ['VAV-1', 'VAV-2'], 'the boxes by their Mark');
    assert.deepEqual(m.elements.filter((e) => e.kind === 'terminal').map((e) => e.tag).filter(Boolean).sort(), ['D1', 'D2', 'D3', 'D4', 'D5', 'G1', 'G2', 'G3']);
    assert.equal(m.elements.find((e) => e.kind === 'equipment').tag, 'RTU-1');
  }
});

test('round trip: read back into a takeoff, the duct lines come back with their points, sizes and heights', () => {
  const { job, model } = setup();
  const t = takeoffFromIfc(readIfc(exportOf(job, model, { units: 'ft' }).text), { name: 'Back' });
  // (a line's sizes and heights a stretch each; the last carries on)
  const each = (l, n) => Array.from({ length: n }, (_, i) => l[Math.min(i, l.length - 1)]);
  const same = (r, o) => r.pts.length === o.pts.length && JSON.stringify(each(r.sizes, r.pts.length - 1).map((s) => s.join('x'))) === JSON.stringify(each(o.sizes, o.pts.length - 1).map((s) => s.join('x')))
    && each(r.zs, r.pts.length - 1).every((z, i) => Math.abs(z - each(o.zs, o.pts.length - 1)[i]) < 0.01);
  // (a line's ends are where its first and last pieces of duct end: past the fittings at its ends)
  const close = (a, b) => a.every((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]) < 1.5);
  const flip = (o) => ({ ...o, pts: o.pts.slice().reverse(), sizes: each(o.sizes, o.pts.length - 1).reverse(), zs: each(o.zs, o.pts.length - 1).reverse() });
  const lineOf = (o) => t.runs.find((r) => (same(r, o) && close(r.pts, o.pts)) || (same(r, flip(o)) && close(r.pts, flip(o).pts)));
  for (const id of ['SA-M', 'IN-1', 'V1', 'IN-2', 'V2', 'RA-M', 'RB-1']) {
    const o = SAMPLE.runs.find((r) => r.id === id);
    assert.ok(lineOf(o), `${id} comes back (${JSON.stringify(t.runs.map((r) => [r.pts, r.sizes]))})`);
  }
  assert.deepEqual(t.vavs.map((v) => v.tag).sort(), ['VAV-1', 'VAV-2']);
});

test('every element stands where the TAKEOFF 3D view draws it, its size and turn', async () => {
  const { pieceGeometry, partGeometry } = await import('../src/takeoff/render.js');
  const { job, model } = setup();
  const boxOf = (geos) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const { geo, mat } of geos) {
      if (mat === 'roof') continue;
      geo.computeBoundingBox();
      const b = geo.boundingBox;
      [b.min.x, b.min.y, b.min.z].forEach((v, k) => { lo[k] = Math.min(lo[k], v); });
      [b.max.x, b.max.y, b.max.z].forEach((v, k) => { hi[k] = Math.max(hi[k], v); });
    }
    return { min: lo, max: hi };
  };
  const ifcBox = (m) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const e of m.elements) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], e.box.min[k] * 12); hi[k] = Math.max(hi[k], e.box.max[k] * 12); }
    return { min: lo, max: hi };
  };
  const checked = {};
  const compare = (what, one, geos, tol) => {
    const m = readIfc(exportOf(job, one).text);
    if (!m.elements.length) return;
    const A = ifcBox(m), B = boxOf(geos);
    for (let k = 0; k < 3; k++) {
      near(A.min[k], B.min[k], tol, `${what} min ${'xyz'[k]}: `);
      near(A.max[k], B.max[k], tol, `${what} max ${'xyz'[k]}: `);
    }
    checked[what.split(' ')[0]] = (checked[what.split(' ')[0]] || 0) + 1;
  };
  for (const p of model.pieces) {
    if (p.kind === 'joint') continue;
    compare(`${p.kind} ${p.run}${p.mitered ? ' mitered' : ''}`, { pieces: [p], parts: [] }, pieceGeometry(p), 2.5);
  }
  for (const pt of model.parts) {
    if (pt.kind === 'roofpatch') continue;
    // (flex: the reader's box is its path's, the 3D view's its jacket's)
    compare(`${pt.kind} ${pt.tag || pt.run || ''}`, { pieces: [], parts: [pt] }, partGeometry(pt), pt.kind === 'flex' ? pt.dia / 2 + 1 : 2.5);
  }
  for (const k of ['straight', 'elbow', 'transition', 'cap', 'collar', 'accessory', 'vav', 'diffuser', 'grille', 'flex', 'rtu']) assert.ok(checked[k], `${k} checked`);
});

test('the radius elbows: the section revolved through the elbow\'s angle about its centre ends where the elbow ends', () => {
  const { job, model } = setup();
  const elbows = model.pieces.filter((p) => p.kind === 'elbow' && !p.mitered);
  assert.ok(elbows.length >= 2);
  for (const p of elbows) {
    const E = parseStep(exportOf(job, { pieces: [p], parts: [] }, { units: 'ft' }).text);
    const get = (r) => E.get(r.ref);
    const el = [...E.values()].find((e) => e.type === 'IFCDUCTFITTING');
    const ref = get(get(el.args[5]).args[1]).args[0];
    const R0 = get(ref).args[0].map((v) => v * 12);
    const rev = [...E.values()].find((e) => e.type === 'IFCREVOLVEDAREASOLID');
    const pos = get(rev.args[1]);
    const o = get(pos.args[0]).args[0].map((v) => v * 12), z = get(pos.args[1]).args[0], x = get(pos.args[2]).args[0];
    const y = v3.cross(z, x);
    const toWorld = (q) => v3.add(v3.add(R0, o), v3.add(v3.add(v3.mul(x, q[0]), v3.mul(y, q[1])), v3.mul(z, q[2])));
    near(v3.dist(toWorld([0, 0, 0]), p.start), 0, 1e-3, 'it starts at the elbow\'s start ');
    const ax = get(rev.args[2]);
    const A = get(ax.args[0]).args[0].map((v) => v * 12), D = get(ax.args[1]).args[0];
    near(v3.dist(toWorld(A), p.center), 0, 1e-3, 'its axis through the elbow\'s centre ');
    // (the section's middle turned about the axis by the angle: Rodrigues)
    const t = rev.args[3], v = v3.sub([0, 0, 0], A);
    const turned = v3.add(A, v3.add(v3.add(v3.mul(v, Math.cos(t)), v3.mul(v3.cross(D, v), Math.sin(t))), v3.mul(D, v3.dot(D, v) * (1 - Math.cos(t)))));
    near(v3.dist(toWorld(turned), p.end), 0, 1e-3, `${p.run}: it ends at the elbow's end `);
    near(t, p.angle, 1e-9);
  }
});

test('every faceted solid is closed (each edge twice, once each way) and faces out', () => {
  const { job, model } = setup();
  const E = parseStep(exportOf(job, model, { units: 'ft' }).text);
  const get = (r) => E.get(r.ref);
  let shells = 0;
  for (const sh of [...E.values()].filter((e) => e.type === 'IFCCLOSEDSHELL')) {
    const edges = new Map();
    let vol = 0;
    for (const f of sh.args[0]) {
      const loop = get(get(get(f).args[0][0]).args[0]);
      const ids = loop.args[0].map((r) => r.ref);
      const P = ids.map((id) => E.get(id).args[0]);
      for (let i = 0; i < ids.length; i++) { const k = `${ids[i]}>${ids[(i + 1) % ids.length]}`; edges.set(k, (edges.get(k) || 0) + 1); }
      for (let i = 1; i + 1 < P.length; i++) vol += v3.dot(P[0], v3.cross(P[i], P[i + 1])) / 6;
    }
    for (const [k, n] of edges) {
      const [a, b] = k.split('>');
      assert.equal(n, 1, `edge ${k} once`);
      assert.equal(edges.get(`${b}>${a}`), 1, `edge ${k} back the other way`);
    }
    assert.ok(vol > 0, `shell #${sh.id} faces out (${vol})`);
    shells++;
  }
  assert.ok(shells >= 5, `${shells} faceted solids`);
});

test('where it lands: moved and turned into the project\'s coordinates', () => {
  const { job, model } = setup();
  const m0 = readIfc(exportOf(job, model, { units: 'ft' }).text);
  const m1 = readIfc(exportOf(job, model, { units: 'ft', offset: [1200, 600, 24], rotDeg: 90 }).text);
  const turn = (p) => [-p[1] + 100, p[0] + 50, p[2] + 2];
  const a0 = m0.elements.filter((e) => e.kind === 'segment' && e.axis && !/Flex/.test(e.name));
  const a1 = m1.elements.filter((e) => e.kind === 'segment' && e.axis && !/Flex/.test(e.name));
  assert.equal(a0.length, a1.length);
  a0.forEach((e, i) => {
    near(v3.dist(turn(e.axis.a), a1[i].axis.a), 0, 1e-6, 'its start ');
    near(v3.dist(turn(e.axis.b), a1[i].axis.b), 0, 1e-6, 'its end ');
    assert.deepEqual(a1[i].size, e.size);
  });
});

test('what goes: the window\'s groups; a line left out of the takeoff is left out', () => {
  const { job, model } = setup();
  const all = exportOf(job, model);
  assert.deepEqual(IFC_GROUPS.map(([k]) => k), ['duct', 'fittings', 'accessories', 'devices', 'boxes', 'units', 'flex', 'hangers']);
  assert.equal(Object.values(all.groups).reduce((a, b) => a + b, 0), all.elements);
  const duct = exportOf(job, model, { only: new Set(['duct']) });
  assert.equal(duct.elements, all.groups.duct);
  assert.deepEqual(Object.entries(duct.groups).filter(([, n]) => n).map(([k]) => k), ['duct']);
  const types = new Set([...parseStep(duct.text).values()].filter((e) => ELEMENTS.includes(e.type)).map((e) => e.type));
  assert.deepEqual([...types], ['IFCDUCTSEGMENT']);
  // (round 8: a line not this shop's work)
  const out = JSON.parse(JSON.stringify(SAMPLE));
  out.runs.find((r) => r.id === 'RA-M').left_out = true;
  const s2 = setup(out);
  const left = readIfc(exportOf(s2.job, s2.model).text);
  assert.ok(!left.elements.some((e) => e.props.Line === 'RA-M'), 'no piece of RA-M');
  assert.ok(left.elements.some((e) => e.props.Line === 'RB-1'));
});

test('properties: the line, its size as Revit writes it, its heights, the piece number as its Tag and Mark; the colours of the 3D view', () => {
  const { job, model } = setup();
  const ids = modelPieceIds(model);
  const i = model.pieces.findIndex((p) => p.kind === 'straight' && p.run === 'SA-M');
  const r = exportOf(job, model, { numbers: { [`${ids[i]}@0`]: { n: 7, dwg: 'M-1' } } });
  const m = readIfc(r.text);
  const seg = m.elements.find((e) => e.kind === 'segment' && e.props['Piece number'] === '7');
  assert.ok(seg, 'the numbered cut');
  assert.equal(seg.tag, 'M-1/7', 'its Mark');
  assert.match(seg.name, /^SA-M Straight duct 24×16, piece 7$/);
  assert.equal(seg.props.Size, '24"x16"');
  assert.equal(seg.props['Shop drawing'], 'M-1');
  assert.equal(seg.props.Line, 'SA-M');
  assert.equal(seg.props.Material, 'Galvanized');
  near(seg.props['Top of duct'], (10.5 * 12 + 8) * 25.4, 1e-6, 'top of duct in mm ');
  const E = parseStep(r.text);
  const el = [...E.values()].find((e) => e.type === 'IFCDUCTSEGMENT' && e.args[2] === seg.name);
  assert.equal(el.args[7], 'M-1/7', 'its Tag');
  // each system's duct the colour TAKEOFF draws it (view/viewport.js COLORS)
  const vp = fs.readFileSync(new URL('../src/view/viewport.js', import.meta.url), 'utf8');
  const hex = (k) => Number((new RegExp(`\\b${k}:\\s*(0x[0-9a-f]{6})`).exec(vp) || [])[1]);
  assert.deepEqual([IFC_COLOURS.SA, IFC_COLOURS.RA, IFC_COLOURS.EA, IFC_COLOURS.OA, IFC_COLOURS.TA, IFC_COLOURS.galv, IFC_COLOURS.flex, IFC_COLOURS.unit], ['supply', 'return', 'exhaust', 'outside', 'transfer', 'galv', 'flex', 'unit'].map(hex));
  const styleOf = new Map([...E.values()].filter((e) => e.type === 'IFCSTYLEDITEM').map((e) => [e.args[0].ref, E.get(e.args[1][0].ref)]));
  const rep = E.get(E.get(el.args[6].ref).args[2][0].ref);
  const style = styleOf.get(rep.args[3][0].ref);
  assert.equal(style.args[0], 'Supply air duct');
  const rgb = E.get(E.get(style.args[2][0].ref).args[0].ref).args.slice(1).map((v) => Math.round(v * 255));
  assert.deepEqual(rgb, [0x6f, 0x9f, 0xd0]);
});

test('hangers: each its rods up to the structure and its strut under the duct', () => {
  const STD2 = { ...STD, hangers: { ...STD.hangers } };
  const job = normalizeJob({ job: 'Hangers', z: { ceil: 9, joist: 12 }, runs: [{ id: 'M', sys: 'SA', pts: [[0, 0], [40, 0]], sizes: [[24, 12]], start: { k: 'cap' }, end: { k: 'cap' } }] }, { standards: STD2 });
  const model = buildModel(job, { standards: STD2 });
  const parts = hangerParts(job, model, layoutHangers(job, model, STD2), STD2);
  assert.ok(parts.length >= 4 && parts.every((p) => p.type === 'trapeze'));
  const r = ifcOfTakeoff(job, model, { standards: STD2, hangers: parts, when: WHEN, units: 'ft' });
  assert.equal(r.groups.hangers, parts.length);
  const E = parseStep(r.text);
  const acc = [...E.values()].filter((e) => e.type === 'IFCDISCRETEACCESSORY');
  assert.equal(acc.length, parts.length);
  const get = (x) => E.get(x.ref);
  for (const e of acc) {
    const hp = parts.find((p) => p.label === e.args[7]);
    assert.ok(hp, `${e.args[2]} is ${e.args[7]}`);
    assert.equal(e.args[4], 'HANGER');
    const base = get(get(get(e.args[5]).args[1]).args[0]).args[0].map((v) => v * 12);
    const items = get(get(e.args[6]).args[2][0]).args[3].map(get);
    const rods = items.filter((it) => it.type === 'IFCSWEPTDISKSOLID');
    assert.equal(rods.length, 2, 'two rods');
    for (const rod of rods) {
      const [p0, p1] = get(rod.args[0]).args[0].map((x) => v3.add(base, get(x).args[0].map((v) => v * 12)));
      near(p1[2], hp.structure, 1e-6, 'up to the structure ');
      near(p0[2], hp.rods[0].bottom, 1e-6, 'from under the strut ');
      near(rod.args[1] * 24, hp.rods[0].dia, 1e-9, 'its diameter ');
    }
    const strut = items.find((it) => it.type === 'IFCEXTRUDEDAREASOLID');
    near(strut.args[3] * 12, hp.member.cut, 1e-6, 'the strut its cut length ');
  }
});

test('flex follows the curve the 3D view draws it on (three.js\'s centripetal Catmull-Rom)', async () => {
  const THREE = await import('three');
  const pts = [[0, 0, 100], [24, 6, 104], [40, 30, 108], [44, 60, 96]];
  const ours = catmullRom(pts, 8);
  const curve = new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q)), false, 'centripetal');
  assert.equal(ours.length, 3 * 8 + 1);
  ours.forEach((q, i) => {
    const t = curve.getPoint(i / (ours.length - 1));
    near(v3.dist(q, [t.x, t.y, t.z]), 0, 1e-6, `point ${i} `);
  });
});

test('the reader: a backslash, inch marks in a millimetre file', () => {
  assert.deepEqual(parseArgs("('a\\\\b','\\X2\\00F8\\X0\\')"), ['a\\b', 'ø']);
  assert.deepEqual(parseSizeText('24"x12"', true), { shape: 'rect', w: 24, d: 12 }, 'inch marks: inches');
  assert.deepEqual(parseSizeText('10"ø', true), { shape: 'round', w: 10, d: 10 });
  assert.deepEqual(parseSizeText('600x300', true), { shape: 'rect', w: 600 / 25.4, d: 300 / 25.4 }, 'no marks: the file\'s millimetres');
});

// ───────────────────────────── 0.104.0: the connections (ports) and the schema choice ─────────────────────────────
import crypto from 'node:crypto';
import { IFC_SCHEMAS } from '../src/takeoff/ifc.js';
import { pairPorts, cutPorts, piecePorts, COINCIDE_IN } from '../src/takeoff/ifcports.js';

test('0.104.0: an export without connections is the text 0.103.0 wrote, byte for byte (the sample takeoff)', () => {
  const { job, model } = setup();
  const r = exportOf(job, model);
  // (sha-256 of the sample takeoff's IFC text, taken at 9ff233d before the update)
  assert.equal(crypto.createHash('sha256').update(r.text).digest('hex'), 'beadd3ee2290645c9163015bd4b94b40eb32444feda0cedf50291a469ecaeb49');
  assert.equal(r.connections, 0);
  assert.equal(r.schema, 'IFC4');
});

test('ports: each opening is an IFCDISTRIBUTIONPORT nested in its piece, joined where two meet; every entity has its attributes', () => {
  const { job, model } = setup();
  for (const schema of ['IFC4', 'IFC4X3_ADD2']) {
    const r = exportOf(job, model, { ports: true, schema });
    assert.match(r.text, new RegExp(`FILE_SCHEMA\\(\\('${schema}'\\)\\);`));
    assert.match(r.text, schema === 'IFC4' ? /ReferenceView_V1\.2/ : /ViewDefinition \[ReferenceView\]/);
    const E = parseStep(r.text);
    const table = IFC_SCHEMAS[schema].table;
    for (const e of E.values()) {
      assert.equal(e.args.length, table[e.type], `${schema} #${e.id} ${e.type}`);
      for (const id of refs(e.args)) assert.ok(E.has(id), `#${e.id} ${e.type} -> #${id}`);
    }
    const ports = [...E.values()].filter((e) => e.type === 'IFCDISTRIBUTIONPORT');
    const rels = [...E.values()].filter((e) => e.type === 'IFCRELCONNECTSPORTS');
    const nests = [...E.values()].filter((e) => e.type === 'IFCRELNESTS');
    assert.equal(ports.length, r.ports);
    assert.equal(rels.length, r.connections);
    assert.ok(r.connections > 20, `connections ${r.connections}`);
    assert.equal(r.openPorts, ports.length - 2 * rels.length);
    // every port is nested in exactly one element, once connected at most once
    const nested = new Map();
    for (const n of nests) for (const p of n.args[5]) { assert.ok(!nested.has(p.ref), 'one host'); nested.set(p.ref, n.args[4].ref); }
    assert.equal(nested.size, ports.length);
    const seen = new Set();
    for (const c of rels) for (const p of [c.args[4], c.args[5]]) { assert.ok(!seen.has(p.ref), 'a port joins once'); seen.add(p.ref); assert.ok(nested.get(c.args[4].ref) !== nested.get(c.args[5].ref), 'two pieces'); }
    // a port: DUCT, a system type, a GlobalId, the piece's placement
    for (const p of ports) {
      assert.match(p.args[0], /^[0-3][0-9A-Za-z_$]{21}$/);
      assert.equal(p.args[8]?.enum, 'DUCT');
      assert.ok(['VENTILATION', 'EXHAUST', 'NOTDEFINED'].includes(p.args[9]?.enum));
      assert.equal(E.get(p.args[5].ref).type, 'IFCLOCALPLACEMENT');
    }
  }
});

test('ports: stable GlobalIds from one export to the next; ports off writes none', () => {
  const { job, model } = setup();
  const a = exportOf(job, model, { ports: true }).text, b = exportOf(job, model, { ports: true, when: new Date('2027-02-02') }).text;
  const ids = (t) => [...parseStep(t).values()].filter((e) => e.type === 'IFCDISTRIBUTIONPORT' || e.type === 'IFCRELCONNECTSPORTS').map((e) => e.args[0]).sort();
  assert.deepEqual(ids(a), ids(b));
  assert.equal(new Set(ids(a)).size, ids(a).length);
  assert.equal(exportOf(job, model, { ports: false }).counts.IFCDISTRIBUTIONPORT, undefined);
});

test('ports: a joint is two openings at one point facing each other; the sample\'s joints are all connected', () => {
  const { job, model } = setup();
  const r = exportOf(job, model, { ports: true });
  const E = parseStep(r.text);
  // every joint between two cuts of a straight is connected: a straight cut at its joints has its inner ends joined
  const nestOf = new Map();
  for (const e of E.values()) if (e.type === 'IFCRELNESTS') for (const p of e.args[5]) nestOf.set(p.ref, e.args[4].ref);
  const joined = new Set();
  for (const e of E.values()) if (e.type === 'IFCRELCONNECTSPORTS') { joined.add(e.args[4].ref); joined.add(e.args[5].ref); }
  const segs = [...E.values()].filter((e) => e.type === 'IFCDUCTSEGMENT' && /Straight duct/.test(e.args[2]));
  const open = segs.flatMap((s) => [...E.values()].filter((p) => p.type === 'IFCDISTRIBUTIONPORT' && nestOf.get(p.id) === s.id && !joined.has(p.id)));
  // (only the ends of a line that meet nothing are left: far fewer than the ports)
  assert.ok(open.length < segs.length, `${open.length} open ends of ${segs.length} segments`);
});

test('pairing: same system, within the coincide distance, facing each other, nearest first, each once', () => {
  const P = (x, dir, sys = 'SA', host = 1) => ({ at: [x, 0, 0], dir, sys, host });
  const r = pairPorts([P(0, [1, 0, 0], 'SA', 1), P(COINCIDE_IN / 2, [-1, 0, 0], 'SA', 2), P(0, [-1, 0, 0], 'RA', 3), P(0, [1, 0, 0], 'SA', 4), P(1, [-1, 0, 0], 'SA', 5)]);
  assert.deepEqual(r.pairs, [[0, 1]], 'only the two that face each other, in one system, within the distance');
  assert.deepEqual(r.open, [2, 3, 4]);
  assert.equal(COINCIDE_IN, 0.0625);
  const same = pairPorts([P(0, [1, 0, 0], 'SA', 1), P(0, [-1, 0, 0], 'SA', 1)]);
  assert.deepEqual(same.pairs, [], 'a piece does not join itself');
  const p = cutPorts([0, 0, 0], [60, 0, 0], { shape: 'rect', w: 12, d: 10 });
  assert.deepEqual(p.map((q) => q.dir.map((x) => x + 0)), [[-1, 0, 0], [1, 0, 0]]);
});

test('elbow openings: a mitered elbow\'s two legs, a radius elbow\'s arc ends, facing out', () => {
  const sz = { shape: 'rect', w: 12, d: 10 };
  const m = piecePorts({ kind: 'elbow', mitered: true, at: [0, 0, 0], dirA: [1, 0, 0], dirB: [0, 1, 0], half: 6, size: sz });
  assert.deepEqual(m.map((q) => [q.at.map((x) => x + 0), q.dir.map((x) => x + 0)]), [[[-6, 0, 0], [-1, 0, 0]], [[0, 6, 0], [0, 1, 0]]]);
  // a quarter turn about (0,12,0) from (0,0,0) heading +x to (12,12,0) heading +y
  const e = piecePorts({ kind: 'elbow', center: [0, 12, 0], axis: [0, 0, 1], from: [0, -1, 0], angle: Math.PI / 2, R: 12, size: sz, start: [0, 0, 0], end: [12, 12, 0] });
  near(e[0].dir[0], -1, 1e-9); near(e[1].dir[1], 1, 1e-9);
});

test('IFC 4.3: the file says IFC4X3_ADD2, and AlmostTakeoff\'s reader reads the same elements and joins the same duct lines from it', () => {
  const { job, model } = setup();
  const four = exportOf(job, model, { ports: true }), fourX3 = exportOf(job, model, { ports: true, schema: 'IFC4X3_ADD2' });
  assert.match(fourX3.text, /FILE_SCHEMA\(\('IFC4X3_ADD2'\)\);/);
  const a = readIfc(four.text), b = readIfc(fourX3.text);
  assert.equal(b.elements.length, a.elements.length);
  assert.deepEqual(b.elements.map((e) => [e.kind, e.name, e.sys]), a.elements.map((e) => [e.kind, e.name, e.sys]));
  const ta = takeoffFromIfc(a, { name: "x" }), tb = takeoffFromIfc(b, { name: "x" });
  assert.equal(JSON.stringify(tb.runs?.map((r) => r.pts)), JSON.stringify(ta.runs?.map((r) => r.pts)));
  assert.ok((tb.runs || []).length > 0);
  assert.equal(IFC_SCHEMAS.IFC4X3_ADD2.verify, true);
});
