// Insert McMaster-Carr Part (0.10): part numbers and file names, materials named in a description, the design's
// file store (a STEP kept once, outside the undo steps), zip downloads, the Downloads folder watcher, and the kernel —
// a catalog STEP (any axis, any origin, mm or inches) studied once and placed the way the part goes in in the shop:
// a cap screw's shank into a clearance or tapped hole (head on top), into a counterbore (onto its floor) or a flat
// head into a countersink (flush) or onto a plain hole's edge, a pin flush in its hole, a nut under a plate, a
// bracket on a face; flip, offset, rotation, several places, anchors, components, the BOM and fab overlaps.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { handlers } from '../src/kernel/engine.js';
import { ORIGIN_FRAMES } from '../src/kernel/occ.js';
import { Doc, assetKey } from '../src/doc/document.js';
import { resolveFeature } from '../src/doc/resolve.js';
import '../src/parts/resolve.js';
import { makeZip, zipEntries, crc32 } from '../src/io/zip.js';
import {
  parsePartNumber, mcmasterUrl, fromFileName, mcmMaterial, mcmName, mcmDesc, sizeText, measuredSize, stepTextOf,
} from '../src/parts/mcmaster.js';
import { billOfMaterials } from '../src/parts/bom.js';
import * as F from '../e2e/mcm-fixtures.mjs';

const require = createRequire(import.meta.url);
const downloads = require('../electron/downloads.cjs');
const near = (a, b, tol = 2e-3, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);

// ====================================================================== numbers, names, materials
test('McMaster-Carr numbers: typed, pasted as a page address, inside a file name; the page address', () => {
  assert.equal(parsePartNumber('91251a540'), '91251A540');
  assert.equal(parsePartNumber(' 6655K14 '), '6655K14');
  assert.equal(parsePartNumber('https://www.mcmaster.com/47065T101/'), '47065T101');
  assert.equal(parsePartNumber('91251A540_Black-Oxide Alloy Steel Socket Head Screw.STEP'), '91251A540');
  assert.equal(parsePartNumber('socket head screw'), null);
  assert.equal(parsePartNumber(''), null);
  assert.equal(mcmasterUrl('91251a540'), 'https://www.mcmaster.com/91251A540/');
  assert.equal(mcmasterUrl(''), 'https://www.mcmaster.com/');
  assert.equal(mcmasterUrl('../evil'), 'https://www.mcmaster.com/');
});

test('file names: the number and the words McMaster-Carr puts in them (a second copy\'s " (1)" dropped)', () => {
  assert.deepEqual(fromFileName('91251A540_Black-Oxide Alloy Steel Socket Head Screw.STEP'), { pn: '91251A540', desc: 'Black-Oxide Alloy Steel Socket Head Screw' });
  assert.deepEqual(fromFileName('C:\\Users\\me\\Downloads\\94895A029_Zinc-Plated Steel Hex Nut (1).step'), { pn: '94895A029', desc: 'Zinc-Plated Steel Hex Nut' });
  assert.deepEqual(fromFileName('6655K14.STP'), { pn: '6655K14', desc: '' });
  assert.deepEqual(fromFileName('bracket_v2.zip'), { pn: null, desc: 'bracket v2' });
  assert.equal(mcmName('91251A540', 'Socket Head Screw'), '91251A540 Socket Head Screw');
  assert.equal(mcmName('91251A540', ''), '91251A540');
  assert.equal(mcmName(null, 'Hinge'), 'Hinge');
  assert.equal(mcmDesc('91251A540', 'Socket Head Screw'), 'SOCKET HEAD SCREW, MCMASTER-CARR 91251A540');
  assert.equal(mcmDesc(null, ''), 'PURCHASED PART');
});

test('the material a description names: label, drawing word, density, colour; none when it names none', () => {
  const a = mcmMaterial('Black-Oxide Alloy Steel Socket Head Screw');
  assert.equal(a.label, 'Alloy steel, black oxide');
  assert.equal(a.density, 0.2836);
  assert.equal(a.color, 0x3b3f44);
  assert.equal(mcmMaterial('18-8 Stainless Steel Hex Nut').label, '18-8 stainless steel');
  assert.equal(mcmMaterial('316 Stainless Steel Washer').dwg, '316 STAINLESS');
  assert.equal(mcmMaterial('Zinc-Plated Grade 8 Steel Hex Head Screw').label, 'Grade 8 steel, zinc plated');
  assert.equal(mcmMaterial('Zinc Yellow-Chromate Plated Grade 8 Steel Hex Head Screw').label, 'Grade 8 steel, yellow zinc');
  assert.equal(mcmMaterial('Aluminum Hex Standoff').density, 0.0975);
  assert.equal(mcmMaterial('Brass Threaded Insert').label, 'Brass');
  assert.equal(mcmMaterial('Black Nylon Washer').color, 0x2e3134);
  assert.equal(mcmMaterial('Neoprene Rubber Bumper').label, 'Rubber');
  assert.equal(mcmMaterial('Hinge'), null);
  assert.equal(mcmMaterial(''), null);
  assert.equal(sizeText(0.25), '1/4"');
  assert.equal(sizeText(0.19), '.190"');
  assert.equal(sizeText(1.125), '1-1/8"');
  assert.equal(measuredSize({ kind: 'axial', headed: true, dia: 0.375, shankDia: 0.25, under: 1, length: 1.25 }), '1/4" dia × 1" long');
  assert.equal(measuredSize({ kind: 'axial', headed: false, dia: 0.25, length: 1 }), '1/4" dia × 1" long');
  assert.equal(measuredSize({ kind: 'axial', headed: false, dia: 0.505, flats: 0.4375, length: 7 / 32 }), '7/16" across flats × 7/32" thick', 'a hex nut');
  assert.equal(measuredSize({ kind: 'axial', headed: false, dia: 0.62, flats: null, length: 0.065 }), '.620" dia × .065" thick', 'a washer');
  assert.equal(mcmName(null, ''), 'McMaster-Carr Part');
  assert.equal(measuredSize({ kind: 'block', size: [2, 1, 1.5] }), '2" × 1" × 1-1/2"');
});

// ====================================================================== the design's file store
test('assets: a STEP is kept once by its content, outside the undo steps, saved only while a feature uses it', () => {
  const doc = new Doc();
  const text = 'ISO-10303-21;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n';
  const k = doc.putAsset(text);
  assert.equal(k, assetKey(text));
  assert.equal(doc.putAsset(text), k, 'the same file, the same key');
  assert.notEqual(assetKey(`${text} `), k);
  assert.equal(doc.asset(k), text);
  assert.ok(!JSON.stringify(doc.data).includes('ISO-10303'), 'not in the document data (the undo steps)');
  assert.equal(JSON.parse(doc.serialize()).assets, undefined, 'unused: not saved');
  doc.data.features.push({ id: 'm1', type: 'mcm', name: '91251A540', asset: k });
  const saved = doc.serialize();
  assert.equal(JSON.parse(saved).assets[k], text);
  const back = Doc.parse(saved);
  assert.equal(back.asset(k), text);
  assert.equal(back.data.assets, undefined, 'the store is not part of the data');
  assert.equal(back.feature('m1').asset, k);
});

test('resolver: the kernel gets the file from the store (a preview carries its own); a missing file is an error', () => {
  const doc = new Doc();
  const text = 'ISO-10303-21;\nHEADER;\nENDSEC;\n';
  const k = doc.putAsset(text);
  const f = { id: 'm1', type: 'mcm', name: '91251A540', asset: k, pn: '91251A540', desc: 'Socket Head Screw', fileName: 'x.step', at: [{ kind: 'point', p: [1, 2, 3], n: [0, 0, 1] }], flip: true, anchor: true };
  doc.data.features.push(f);
  const ctx = { doc, sketches: new Map() };
  const r = resolveFeature(ctx, f);
  assert.equal(r.type, 'mcm');
  assert.equal(r.data, text);
  assert.equal(r.key, k);
  assert.equal(r.pn, '91251A540');
  assert.deepEqual(r.at, [{ kind: 'point', p: [1, 2, 3], n: [0, 0, 1] }]);
  assert.equal(r.flip, true);
  const prev = resolveFeature(ctx, { ...f, id: '__preview', asset: 'other', data: `${text}x` });
  assert.equal(prev.data, `${text}x`);
  assert.throws(() => resolveFeature(ctx, { ...f, asset: 'nope' }), /missing from the design/);
});

// ====================================================================== downloads: zip files and the folder
/** A zip with one deflated entry (as Windows and browsers make them). */
function deflatedZip(name, text) {
  const data = Buffer.from(text);
  const comp = zlib.deflateRawSync(data);
  const nm = Buffer.from(name);
  const crc = crc32(new Uint8Array(data));
  const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8);
  head.writeUInt32LE(crc, 14); head.writeUInt32LE(comp.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(nm.length, 26);
  const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(8, 10);
  cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(comp.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(nm.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + nm.length, 12); end.writeUInt32LE(30 + nm.length + comp.length, 16);
  return new Uint8Array(Buffer.concat([head, nm, comp, cen, nm, end]));
}

test('a downloaded STEP as it is, or the STEP inside a zip (deflated or stored); anything else is refused', async () => {
  const step = 'ISO-10303-21;\nHEADER;\nFILE_NAME(\'91251A540\');\nENDSEC;\nEND-ISO-10303-21;\n';
  assert.deepEqual(await stepTextOf('91251A540.STEP', new TextEncoder().encode(step)), { text: step, inner: null });
  const z = deflatedZip('cad/91251A540_Socket Head Screw.STEP', step);
  const ents = zipEntries(z);
  assert.equal(ents.length, 1);
  assert.equal(new TextDecoder().decode(await ents[0].read()), step);
  assert.deepEqual(await stepTextOf('91251A540.zip', z), { text: step, inner: '91251A540_Socket Head Screw.STEP' });
  const stored = makeZip([{ name: 'readme.txt', data: 'hi' }, { name: 'part.stp', data: step }]);
  assert.equal((await stepTextOf('x.zip', stored)).text, step);
  await assert.rejects(stepTextOf('x.zip', makeZip([{ name: 'readme.txt', data: 'hi' }])), /no STEP file in this zip/);
  await assert.rejects(stepTextOf('x.step', new TextEncoder().encode('solid ascii stl')), /not a STEP file/);
  const bad = deflatedZip('a.step', step);
  bad[40] ^= 0xff; // damage the packed data
  await assert.rejects(stepTextOf('a.zip', bad), /damaged|invalid|incorrect|unexpected|error/i);
});

test('Downloads folder: newest CAD files first; a new download is reported once it stops growing, unfinished ones never', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-dl-'));
  try {
    fs.writeFileSync(path.join(dir, 'old_91251A540.STEP'), 'old');
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
    fs.writeFileSync(path.join(dir, 'empty.step'), '');
    const t = Date.now() / 1000;
    fs.utimesSync(path.join(dir, 'old_91251A540.STEP'), t - 100, t - 100);
    const got = [];
    const w = downloads.createWatcher({ dir, onFile: (f) => got.push(f.name), intervalMs: 60000 });
    await w.start();
    assert.equal(w.running, true);
    await w.poll();
    assert.deepEqual(got, [], 'what was there before is not new');
    fs.writeFileSync(path.join(dir, '94895A029_Hex Nut.STEP.crdownload'), 'partial');
    fs.writeFileSync(path.join(dir, '94895A029_Hex Nut.STEP'), 'ISO-10303-21;');
    await w.poll();
    assert.deepEqual(got, [], 'seen once: not reported until it stays the same');
    await w.poll();
    assert.deepEqual(got, ['94895A029_Hex Nut.STEP']);
    await w.poll();
    assert.equal(got.length, 1, 'reported once');
    // Firefox: an empty placeholder first, the data later
    fs.writeFileSync(path.join(dir, '6655K14.stp'), '');
    await w.poll(); await w.poll();
    assert.equal(got.length, 1);
    fs.writeFileSync(path.join(dir, '6655K14.stp'), 'ISO-10303-21; data');
    await w.poll(); await w.poll();
    assert.deepEqual(got, ['94895A029_Hex Nut.STEP', '6655K14.stp']);
    w.stop();
    assert.equal(w.running, false);
    const list = await downloads.listCad(dir);
    assert.deepEqual(list.map((f) => f.name).slice(-1), ['old_91251A540.STEP'], 'oldest last');
    assert.ok(!list.some((f) => /txt|empty|crdownload/.test(f.name)));
    assert.deepEqual((await downloads.listCad(dir, { match: '91251a540' })).map((f) => f.name), ['old_91251A540.STEP']);
    assert.deepEqual(await downloads.listCad(path.join(dir, 'missing')), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ====================================================================== kernel
await handlers.init({ wasmUrl: path.resolve('node_modules/replicad-opencascadejs/dist/replicad_single.wasm') });
const XY = ORIGIN_FRAMES.XY;
const rectLoop = (w, h, x0 = 0, y0 = 0) => [
  { type: 'line', a: [x0, y0], b: [x0 + w, y0] }, { type: 'line', a: [x0 + w, y0], b: [x0 + w, y0 + h] },
  { type: 'line', a: [x0 + w, y0 + h], b: [x0, y0 + h] }, { type: 'line', a: [x0, y0 + h], b: [x0, y0] },
];
const circleLoop = (r, c) => [{ type: 'arc', c, r, a0: 0, a1: Math.PI, ccw: true }, { type: 'arc', c, r, a0: Math.PI, a1: 2 * Math.PI, ccw: true }];
const plate = (id, w, h, t, holes = [], z0 = 0, extra = {}) => ({
  id, type: 'extrude', profiles: [{ frame: { ...XY, o: [0, 0, z0] }, region: { outer: rectLoop(w, h), holes: holes.map((x) => circleLoop(x.d / 2, x.c)) } }],
  mode: 'one', ext1: 'distance', d1: t, op: 'new', ...extra,
});
const hole = (id, kind, p, extra) => ({ id, type: 'hole', points: [{ p, d: [0, 0, -1] }], dia: 0.266, through: true, kind, targets: ['p'], ...extra });
const mcm = (id, text, key, at, extra = {}) => ({
  id, type: 'mcm', data: text, key, pn: '91251A540', desc: 'Black-Oxide Alloy Steel Socket Head Screw', fileName: '91251A540_Black-Oxide Alloy Steel Socket Head Screw.STEP',
  at, flip: false, angle: 0, offset: 0, anchor: true, ...extra,
});

async function run(features) {
  handlers.truncate({ from: 0 });
  const status = [];
  for (let i = 0; i < features.length; i++) status.push(await handlers.evalFeature({ index: i, feature: features[i] }));
  return status;
}
function edgeAt(index, body, x, y, z, r = null) {
  const { edges } = handlers.topoSigs({ index, bodyId: body });
  const i = edges.findIndex((e) => e.t === 'CIRCLE' && e.cc && Math.hypot(e.cc[0] - x, e.cc[1] - y, e.cc[2] - z) < 1e-6 && (r === null || Math.abs(e.r - r) < 1e-4));
  assert.ok(i >= 0, `round edge at ${x}, ${y}, ${z}`);
  return { kind: 'edge', ref: { kind: 'edge', body, index: i } };
}
function topFace(index, body) {
  const { faces } = handlers.topoSigs({ index, bodyId: body });
  const i = faces.findIndex((f) => f.t === 'PLANE' && f.n && f.n[2] > 0.99);
  return { kind: 'face', ref: { kind: 'face', body, index: i } };
}
const box = async (index, id) => (await handlers.massProps({ index, bodyId: id })).bbox;
const info = (index, id) => handlers.display({ index, quality: 0.5 }).result.all.find((b) => b.id === id);
/** z extent and x / y middle of a body. */
async function zSpan(index, id) {
  const b = await box(index, id);
  return { z0: b.min[2], z1: b.max[2], x: (b.min[0] + b.max[0]) / 2, y: (b.min[1] + b.max[1]) / 2 };
}

const FILES = {};
test('fixtures: catalog-style STEP files (mm and inches, any axis)', async () => {
  FILES.shcs = await F.stepOf(F.shcs(), { axis: 'Y', move: [3, 1, -2], unit: 'MM' });
  FILES.flat = await F.stepOf(F.flatHead(), { axis: 'X', move: [0.5, 0, 0] });
  FILES.pin = await F.stepOf(F.pin(), { axis: 'Y' });
  FILES.nut = await F.stepOf(F.hexNut(), {});
  FILES.washer = await F.stepOf(F.washer(), { axis: '-Z', unit: 'MM' });
  FILES.rivetNut = await F.stepOf(F.rivetNut(), { axis: '-Z', unit: 'MM' });
  FILES.bolt = await F.stepOf(F.hexBolt(), { axis: 'X' });
  FILES.bracket = await F.stepOf(F.bracket(), {});
  FILES.flange = await F.stepOf(F.flangeBolt(), { axis: 'X', unit: 'MM' });
  FILES.flangeNut = await F.stepOf(F.flangeNut(), { axis: '-Z' });
  FILES.nylonNut = await F.stepOf(F.nylonNut(), { axis: 'Y', unit: 'MM' });
  FILES.clinchNut = await F.stepOf(F.clinchNut(), { axis: '-Z' });
  FILES.screwWasher = await F.stepOf(F.screwAndWasher(), { axis: 'Y' });
  FILES.capNut = await F.stepOf(F.capNut(), { axis: 'X' });
  FILES.standoff = await F.stepOf(F.standoff(), {});
  FILES.disc = await F.stepOf(F.disc(), {});
  FILES.clevis = await F.stepOf(F.clevisPin(), { axis: 'Y' });
  for (const t of Object.values(FILES)) assert.match(t, /ISO-10303-21/);
});

test('a part studied: round with a head, round without one, or a block; its size from its own geometry', () => {
  const look = (k) => handlers.inspectMcm({ text: FILES[k], key: `insp-${k}` });
  let r = look('shcs');
  assert.equal(r.kind, 'axial'); assert.equal(r.headed, true);
  near(r.length, 1.25); near(r.dia, 0.375); near(r.shankDia, 0.25); near(r.under, 1);
  assert.equal(r.text, '1/4" dia × 1" long');
  near(r.volume, Math.PI * (0.125 ** 2 * 1 + 0.1875 ** 2 * 0.25), 1e-4);
  assert.equal(r.solids, 1);
  r = look('flat');
  assert.equal(r.headed, true); near(r.length, 1.1438); near(r.under, 1.1438, 2e-3, 'a flat head is as long as it is (head included) ');
  for (const k of ['pin', 'nut', 'washer']) { r = look(k); assert.equal(r.kind, 'axial', k); assert.equal(r.headed, false, k); }
  near(look('nut').length, 7 / 32);
  near(look('nut').flats, 7 / 16, 1e-3, 'a hex nut across its flats ');
  assert.equal(look('nut').text, '7/16" across flats × 7/32" thick');
  assert.equal(look('washer').flats, null, 'a round part has no flats');
  // a rivet nut's body is hollow (its bore): no shank, it steps in (see the placements)
  r = look('rivetNut'); assert.equal(r.headed, false); assert.equal(r.text, '1/2" dia × .440" thick');
  r = look('bolt'); assert.equal(r.headed, true); near(r.under, 1);
  r = look('bracket'); assert.equal(r.kind, 'block'); assert.deepEqual(r.size.map((v) => +v.toFixed(4)), [2, 1, 1.5]);
  // a flange bolt: shouldered from both ends (hex on the flange): it bears on the face under the flange
  r = look('flange'); assert.equal(r.headed, true); near(r.shankDia, 0.25); near(r.under, 1);
  assert.throws(() => handlers.inspectMcm({ text: 'not a step', key: 'bad' }), /STEP/);
  const empty = 'ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((\'\'),\'2;1\');\nFILE_NAME(\'e\',\'\',(\'\'),(\'\'),\'\',\'\',\'\');\nFILE_SCHEMA((\'AUTOMOTIVE_DESIGN\'));\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n';
  assert.throws(() => handlers.inspectMcm({ text: empty, key: 'empty' }), /no shape|not a readable STEP/i);
});

test('a cap screw (a metric file drawn along Y) in a clearance hole: shank in, head on the plate; named, anchored, in the BOM data', async () => {
  const feats = [plate('p', 4, 3, 0.5, [{ c: [1, 1], d: 0.266 }])];
  await run(feats);
  const at = edgeAt(0, 'p', 1, 1, 0.5);
  const st = await run([...feats, mcm('m', FILES.shcs, 'shcs', [at])]);
  assert.equal(st[1].status, 'ok', st[1].message);
  assert.deepEqual(st[1].result.created, ['m~0']);
  const s = await zSpan(1, 'm~0');
  near(s.z0, -0.5); near(s.z1, 0.75); near(s.x, 1); near(s.y, 1);
  const b = info(1, 'm~0');
  assert.equal(b.kind, 'part');
  assert.equal(b.nameHint, '91251A540 Black-Oxide Alloy Steel Socket Head Screw');
  assert.equal(b.anchor, 'p');
  assert.equal(b.color, 0x3b3f44);
  const p = b.meta.part;
  assert.equal(p.family, 'mcmaster'); assert.equal(p.pn, '91251A540'); assert.equal(p.role, 'part');
  assert.equal(p.desc, 'BLACK-OXIDE ALLOY STEEL SOCKET HEAD SCREW, MCMASTER-CARR 91251A540');
  assert.equal(p.matLabel, 'Alloy steel, black oxide'); assert.equal(p.density, 0.2836);
  assert.equal(p.host, 'p'); near(p.hole, 0.266, 1e-6); near(p.length, 1.25);
  assert.equal(p.size, '1/4" dia × 1" long');
  // its axis (the exploded view pulls it out along it): the seat, pointing out of the plate
  near(b.axis.o[2], 0.5); near(b.axis.z[2], 1, 1e-9);
});

test('holes of every kind: tapped (head on top), counterbore (onto its floor, from the top or the floor), shallow counterbore, too small (said)', async () => {
  // tapped: drawn at the drill size, narrower than the thread
  let feats = [plate('p', 4, 3, 0.5, [{ c: [1, 1], d: 0.201 }])];
  await run(feats);
  let st = await run([...feats, mcm('m', FILES.shcs, 'shcs', [edgeAt(0, 'p', 1, 1, 0.5)])]);
  assert.equal(st[1].status, 'ok', st[1].message);
  let s = await zSpan(1, 'm~0');
  near(s.z0, -0.5); near(s.z1, 0.75);
  // counterbore 0.406 x 1/4 deep (the hole feature): flush from its top edge, its floor edges or the through hole's
  feats = [plate('p', 4, 3, 0.5), hole('h', 'counterbore', [1, 1, 0.5], { cbDia: 0.406, cbDepth: 0.25 })];
  await run(feats);
  for (const [z, r] of [[0.5, 0.203], [0.25, 0.203], [0.25, 0.133]]) {
    st = await run([...feats, mcm('m', FILES.shcs, 'shcs', [edgeAt(1, 'p', 1, 1, z, r)])]);
    assert.equal(st[2].status, 'ok', st[2].message);
    s = await zSpan(2, 'm~0');
    near(s.z1, 0.5, 3e-3, `edge at z ${z} r ${r}: head top flush `); near(s.z0, -0.75, 3e-3);
  }
  // a counterbore shallower than the head: the head stands out by the difference
  feats = [plate('p', 4, 3, 0.5), hole('h', 'counterbore', [1, 1, 0.5], { cbDia: 0.406, cbDepth: 0.15 })];
  await run(feats);
  st = await run([...feats, mcm('m', FILES.shcs, 'shcs', [edgeAt(1, 'p', 1, 1, 0.5, 0.203)])]);
  s = await zSpan(2, 'm~0');
  near(s.z1, 0.6, 3e-3);
  // a hole smaller than the screw (a #8 clearance): placed anyway, and said
  feats = [plate('p', 4, 3, 0.5, [{ c: [1, 1], d: 0.177 }])];
  await run(feats);
  st = await run([...feats, mcm('m', FILES.shcs, 'shcs', [edgeAt(0, 'p', 1, 1, 0.5)])]);
  assert.equal(st[1].status, 'warn');
  assert.match(st[1].message, /91251A540 is wider than the \.177" hole/);
});

test('a flat head: flush in its countersink, on the edge of a plain hole', async () => {
  let feats = [plate('p', 4, 3, 0.5), hole('h', 'countersink', [1, 1, 0.5], { csDia: 0.5, csAngle: 82 })];
  await run(feats);
  let st = await run([...feats, mcm('m', FILES.flat, 'flat', [edgeAt(1, 'p', 1, 1, 0.5, 0.25)])]);
  assert.equal(st[2].status, 'ok', st[2].message);
  let s = await zSpan(2, 'm~0');
  near(s.z1, 0.5, 4e-3, 'head flush with the top '); near(s.z0, 0.5 - 1.1438, 4e-3);
  feats = [plate('p', 4, 3, 0.5, [{ c: [1, 1], d: 0.266 }])];
  await run(feats);
  st = await run([...feats, mcm('m', FILES.flat, 'flat', [edgeAt(0, 'p', 1, 1, 0.5)])]);
  s = await zSpan(1, 'm~0');
  // the cone rests where it is as wide as the hole: (0.25 - 0.133) / tan 41° below the head top
  near(s.z1, 0.5 + (0.25 - 0.133) / Math.tan((41 * Math.PI) / 180), 5e-3);
});

test('headless parts: a pin flush in its hole, a nut under the plate, a washer on a face; a rivet nut into its hole', async () => {
  let feats = [plate('p', 4, 3, 0.5, [{ c: [1, 1], d: 0.25 }, { c: [3, 1], d: 0.266 }, { c: [2, 2], d: 0.302 }])];
  await run(feats);
  const st = await run([...feats,
    mcm('a', FILES.pin, 'pin', [edgeAt(0, 'p', 1, 1, 0.5)]),
    mcm('b', FILES.nut, 'nut', [edgeAt(0, 'p', 3, 1, 0)]),
    mcm('c', FILES.washer, 'washer', [{ kind: 'face', ref: topFace(0, 'p').ref, p: [3.5, 2.5, 0.5] }]),
    mcm('d', FILES.rivetNut, 'rivetNut', [edgeAt(0, 'p', 2, 2, 0.5)]),
  ]);
  for (const x of st) assert.notEqual(x.status, 'error', x.message);
  let s = await zSpan(4, 'a~0'); near(s.z0, -0.5); near(s.z1, 0.5); near(s.x, 1);
  s = await zSpan(4, 'b~0'); near(s.z0, -7 / 32); near(s.z1, 0); near(s.x, 3);
  s = await zSpan(4, 'c~0'); near(s.z0, 0.5); near(s.z1, 0.565); near(s.x, 3.5); near(s.y, 2.5);
  s = await zSpan(4, 'd~0'); near(s.z0, 0.1); near(s.z1, 0.54);
});

test('a block (an L bracket) on a face: on its largest flat face, rotated, offset, flipped; several places, one base shape', async () => {
  const feats = [plate('p', 6, 4, 0.5)];
  await run(feats);
  const face = (x, y) => ({ kind: 'face', ref: topFace(0, 'p').ref, p: [x, y, 0.5] });
  let st = await run([...feats, mcm('m', FILES.bracket, 'bracket', [face(2, 2), face(4, 2)], { desc: 'Steel Corner Bracket' })]);
  assert.equal(st[1].status, 'ok', st[1].message);
  assert.deepEqual(st[1].result.created, ['m~0', 'm~1']);
  let b = await box(1, 'm~0');
  near(b.min[2], 0.5); near(b.max[2], 2); near(b.max[0] - b.min[0], 2); near(b.max[1] - b.min[1], 1);
  near((b.min[0] + b.max[0]) / 2, 2);
  near((await box(1, 'm~1')).min[0], 3);
  // rotation 90: the 2" side along Y; offset 1/4 up; flipped: into the plate
  st = await run([...feats, mcm('m', FILES.bracket, 'bracket', [face(2, 2)], { angle: 90, offset: 0.25 })]);
  b = await box(1, 'm~0');
  near(b.max[1] - b.min[1], 2); near(b.min[2], 0.75);
  st = await run([...feats, mcm('m', FILES.bracket, 'bracket', [face(2, 2)], { flip: true })]);
  b = await box(1, 'm~0');
  near(b.max[2], 0.5); near(b.min[2], -1);
  // the copies are the same base shape moved (the display tessellates it once)
  st = await run([...feats, mcm('m', FILES.bracket, 'bracket', [face(2, 2), face(4, 2)], { desc: 'Steel Corner Bracket' })]);
  const p = info(1, 'm~0').meta.part;
  assert.equal(p.size, '2" × 1" × 1-1/2"');
  assert.equal(p.matLabel, 'Steel');
});

test('a screw flipped goes in from the other side; a sketch point places it with no host; in the host\'s component', async () => {
  const feats = [plate('p', 4, 3, 0.5, [{ c: [1, 1], d: 0.266 }])];
  await run(feats);
  let st = await run([...feats, mcm('m', FILES.shcs, 'shcs', [edgeAt(0, 'p', 1, 1, 0.5)], { flip: true })]);
  let s = await zSpan(1, 'm~0');
  near(s.z0, 0.25); near(s.z1, 1.5);
  st = await run([mcm('m', FILES.shcs, 'shcs', [{ kind: 'point', p: [5, 5, 0], n: [0, 0, 1] }], { anchor: true })]);
  assert.equal(st[0].status, 'ok', st[0].message);
  s = await zSpan(0, 'm~0');
  near(s.z0, -1); near(s.z1, 0.25); near(s.x, 5);
  assert.equal(info(0, 'm~0').anchor, undefined, 'nothing to ride on');
  assert.equal(info(0, 'm~0').meta.part.host, undefined);
  // the plate in a component, the feature made with another one active: the part goes with the plate
  const newComp = (id, comps) => ({ id, type: 'component', parent: null, comp: null, comps });
  await run(feats);
  const at = edgeAt(0, 'p', 1, 1, 0.5);
  st = await run([...feats, newComp('c', [{ name: 'Plate', bodies: ['p'] }]), newComp('o', [{ name: 'Other', bodies: [] }]), mcm('m', FILES.shcs, 'shcs', [at], { comp: 'o#0' })]);
  assert.equal(st[3].status, 'ok', st[3].message);
  assert.equal(info(3, 'm~0').comp, 'c#0');
});

test('flanged and collared parts: a flange bolt and a screw with a separate washer go shank first; nuts with a flange or a collar sit on their bearing face; a self-clinching nut goes in to its step', async () => {
  const feats = [plate('p', 4, 3, 0.5, [{ c: [1, 1], d: 0.266 }, { c: [3, 1], d: 0.266 }, { c: [1, 2], d: 0.266 }, { c: [3, 2], d: 0.266 }, { c: [2, 2.5], d: 0.302 }])];
  await run(feats);
  const st = await run([...feats,
    mcm('a', FILES.flange, 'flange', [edgeAt(0, 'p', 1, 1, 0.5)]),
    mcm('b', FILES.screwWasher, 'screwWasher', [edgeAt(0, 'p', 3, 1, 0.5)]),
    mcm('c', FILES.flangeNut, 'flangeNut', [edgeAt(0, 'p', 1, 2, 0.5)]),
    mcm('d', FILES.nylonNut, 'nylonNut', [edgeAt(0, 'p', 3, 2, 0.5)]),
    mcm('e', FILES.clinchNut, 'clinchNut', [edgeAt(0, 'p', 2, 2.5, 0.5)]),
  ]);
  for (const x of st) assert.equal(x.status, 'ok', x.message);
  let s = await zSpan(5, 'a~0'); near(s.z0, -0.5); near(s.z1, 0.69);
  s = await zSpan(5, 'b~0'); near(s.z0, -0.5); near(s.z1, 0.815);
  s = await zSpan(5, 'c~0'); near(s.z0, 0.5); near(s.z1, 0.75);
  s = await zSpan(5, 'd~0'); near(s.z0, 0.5); near(s.z1, 0.5 + 7 / 32 + 0.125);
  s = await zSpan(5, 'e~0'); near(s.z0, 0.44); near(s.z1, 0.7);
  // a self-clinching nut goes in the other way round: it comes out (exploded view) up, out of its hole
  const ax = info(5, 'e~0').axis;
  assert.ok(ax.z[2] > 0.99, `out of the hole: ${JSON.stringify(ax.z)}`);
  assert.ok(info(5, 'a~0').axis.z[2] > 0.99, 'a bolt comes out up too');
});

test('a cap nut (crown bored blind) stands on its hex; a hollow standoff stands over a hole narrower than it; a cross-drilled clevis pin goes shank first', async () => {
  const feats = [plate('p', 4, 3, 0.5, [{ c: [1, 1], d: 0.266 }, { c: [3, 1], d: 0.201 }, { c: [2, 2], d: 0.201 }])];
  await run(feats);
  const st = await run([...feats,
    mcm('a', FILES.capNut, 'capNut', [edgeAt(0, 'p', 1, 1, 0.5)]),
    mcm('b', FILES.standoff, 'standoff', [edgeAt(0, 'p', 3, 1, 0.5)]),
    mcm('c', FILES.clevis, 'clevis', [edgeAt(0, 'p', 2, 2, 0.5)]),
  ]);
  for (const x of st) assert.equal(x.status, 'ok', x.message);
  let s = await zSpan(3, 'a~0'); near(s.z0, 0.5); near(s.z1, 1.0);
  s = await zSpan(3, 'b~0'); near(s.z0, 0.5); near(s.z1, 1.25);
  s = await zSpan(3, 'c~0'); near(s.z0, -0.25); near(s.z1, 0.625);
});

test('fab check: a screw through a clearance plate into a tapped plate, and a nut on its screw, are no overlaps; a screw driven into solid steel is', async () => {
  // a 1/4 plate with a clearance hole on a 1/2 plate tapped at drill size; a McMaster nut on the screw's end below
  const feats = [plate('b', 6, 4, 0.5, [{ c: [1, 1], d: 0.201 }]), plate('t', 4, 3, 0.25, [{ c: [1, 1], d: 0.266 }], 0.5)];
  await run(feats);
  const screw = mcm('m', FILES.shcs, 'shcs', [edgeAt(1, 't', 1, 1, 0.75)]);
  let st = await run([...feats, screw]);
  assert.equal(st[2].status, 'ok', st[2].message);
  let r = handlers.fabInterference({ index: 2, ids: null, from: 0, budgetMs: 60000 });
  assert.equal(r.hits.length, 0, JSON.stringify(r.hits));
  // a nut with a bore drawn at the thread's minor size, on the screw's axis
  const nutAt = { kind: 'point', p: [1, 1, -0.3], n: [0, 0, 1] };
  st = await run([...feats, screw, mcm('n', FILES.nut, 'nut', [nutAt], { pn: '94895A029', desc: 'Hex Nut', anchor: false })]);
  r = handlers.fabInterference({ index: 3, ids: null, from: 0, budgetMs: 60000 });
  assert.equal(r.hits.length, 0, JSON.stringify(r.hits));
  // two screws in one hole is a mistake (reported); a screw in a McMaster block's tapped hole is not
  st = await run([...feats, screw, mcm('s2', FILES.shcs, 'shcs', [edgeAt(1, 't', 1, 1, 0.75)])]);
  r = handlers.fabInterference({ index: 3, ids: null, from: 0, budgetMs: 60000 });
  assert.ok(r.hits.some((x) => [x.a, x.b].sort().join() === ['m~0', 's2~0'].join()), 'two screws in one hole');
  // a screw in a tapped hole of a round McMaster part (a disc), off its axis: no overlap
  const onDisc = [plate('b', 6, 4, 0.5), mcm('d', FILES.disc, 'disc', [{ kind: 'face', ref: { kind: 'face', body: 'b', index: 0 }, p: [3, 2, 0.5] }], { pn: '8975K99', desc: 'Aluminum Disc', anchor: false })];
  await run(onDisc.slice(0, 1));
  onDisc[1].at = [{ kind: 'face', ref: topFace(0, 'b').ref, p: [3, 2, 0.5] }];
  st = await run(onDisc);
  const dBox = await box(1, 'd~0');
  const hx = (dBox.min[0] + dBox.max[0]) / 2 + 1, hy = (dBox.min[1] + dBox.max[1]) / 2;
  st = await run([...onDisc, mcm('m', FILES.shcs, 'shcs', [{ kind: 'point', p: [hx, hy, 1.0], n: [0, 0, 1] }])]);
  r = handlers.fabInterference({ index: 2, ids: null, from: 0, budgetMs: 60000 });
  assert.equal(r.hits.filter((x) => [x.a, x.b].includes('m~0') && [x.a, x.b].includes('d~0')).length, 0, JSON.stringify(r.hits));
  // round parts side by side that cut into each other (a nut off the screw's axis, two screws apart): overlaps
  st = await run([...feats, screw, mcm('n', FILES.nut, 'nut', [{ kind: 'point', p: [1.15, 1, -0.3], n: [0, 0, 1] }], { pn: '94895A029', desc: 'Hex Nut', anchor: false })]);
  r = handlers.fabInterference({ index: 3, ids: null, from: 0, budgetMs: 60000 });
  assert.ok(r.hits.some((x) => [x.a, x.b].sort().join() === ['m~0', 'n~0'].join()), 'a nut off the screw axis cuts the shank');
  // no hole: driven into solid steel is an overlap
  const solid = [plate('b', 6, 4, 0.5)];
  await run(solid);
  st = await run([...solid, mcm('m', FILES.shcs, 'shcs', [{ kind: 'face', ref: topFace(0, 'b').ref, p: [1, 1, 0.5] }])]);
  r = handlers.fabInterference({ index: 1, ids: null, from: 0, budgetMs: 60000 });
  assert.equal(r.hits.length, 1, 'the screw in a plate with no hole');
});

test('fab check: a McMaster-Carr part filling its hole is no overlap; the BOM counts it with its number and weight', async () => {
  const feats = [plate('p', 4, 3, 0.5, [{ c: [1, 1], d: 0.201 }, { c: [3, 1], d: 0.201 }])];
  await run(feats);
  await run([...feats, mcm('m', FILES.shcs, 'shcs', [edgeAt(0, 'p', 1, 1, 0.5), edgeAt(0, 'p', 3, 1, 0.5)])]);
  const r = handlers.fabInterference({ index: 1, ids: null, from: 0, budgetMs: 60000 });
  assert.equal(r.hits.length, 0, JSON.stringify(r.hits));
  const all = handlers.display({ index: 1, quality: 0.5 }).result.all;
  const app = {
    bodyList: all, doc: { marker: 2, bodyState: () => ({}), materialOf: () => null, activeFeatures: () => [] }, regen: { status: new Map() },
    kernel: { call: async (m, a) => handlers[m](a) }, cutList: [],
  };
  const bom = await billOfMaterials(app);
  const hw = bom.sections.find((x) => x.key === 'hardware');
  assert.equal(hw.rows.length, 1);
  const row = hw.rows[0];
  assert.equal(row.qty, 2);
  assert.equal(row.desc, 'Black-Oxide Alloy Steel Socket Head Screw');
  assert.equal(row.detail, 'McMaster-Carr 91251A540');
  assert.equal(row.material, 'Alloy steel, black oxide');
  near(row.wEach, 0.2836 * Math.PI * (0.125 ** 2 + 0.1875 ** 2 * 0.25), 1e-4);
  near(row.wTotal, 2 * row.wEach, 1e-9);
  assert.equal(row.icon, 'pt-mcm');
  // without a material in its description: counted, no weight
  await run([...feats, mcm('m', FILES.shcs, 'shcs', [edgeAt(0, 'p', 1, 1, 0.5)], { desc: 'Socket Head Screw' })]);
  const bom2 = await billOfMaterials({ ...app, bodyList: handlers.display({ index: 1, quality: 0.5 }).result.all });
  const row2 = bom2.sections.find((x) => x.key === 'hardware').rows[0];
  assert.equal(row2.wEach, null); assert.equal(row2.wTotal, null); assert.equal(row2.material, '');
});
