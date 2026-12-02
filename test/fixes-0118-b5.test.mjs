// 0.118.0 (B5): the AI-skill writers' bugs in PRINT, mesh, surfaces, RENDER's video, CUT and the bridge - the pure parts.
// (The parts that need the window are checked in e2e/electron-b5.mjs.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeMesh } from '../src/mesh/core.js';
import { slicePlate } from '../src/print/slicer.js';
import { writeGcode, checkGcode, templateProblem } from '../src/print/gcode.js';
import { settingsProblem, PROFILES } from '../src/print/doc.js';
import { adhesionReach, edgeUsed } from '../src/print/actions.js';
import { gifDelays, videoPlan, GIF_MAX_FPS } from '../src/anim/video.js';
import { leadOnSheet, writeNestProgram } from '../src/shop/post.js';
import { MIN_PART_GAP } from '../src/cut/nest.js';
import { nestPlan } from '../src/cut/run.js';
import { renameReport } from '../src/automation/meshReport.js';
import { TOOL_SETS, toolsFromSpec, filterTools, shortWanted, SHORT_INSTRUCTIONS } from '../src/automation/toolsets.js';
import { TOOLS, SERVER_INSTRUCTIONS } from '../src/automation/tools.js';
import { TAKEOFF_TOOLS } from '../src/automation/takeoff-tools.js';
import { PDF_TOOLS } from '../src/automation/pdf-tools.js';
import { VECTOR_TOOLS } from '../src/automation/vector-tools.js';
import { SURFACE_RESOLVERS } from '../src/surface/resolve.js';
import { CATALOGUE, availableEnvironments } from '../src/render/environments.js';

const require = createRequire(import.meta.url);
const automation = require('../electron/automation.cjs');

const box = (sx, sy, sz, o = [0, 0, 0]) => {
  const P = [[0, 0, 0], [sx, 0, 0], [sx, sy, 0], [0, sy, 0], [0, 0, sz], [sx, 0, sz], [sx, sy, sz], [0, sy, sz]].map((p) => p.map((v, i) => v + o[i]));
  const F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return makeMesh(P.flat(), F.flat());
};
const printer = PROFILES.printers[0], material = PROFILES.materials[0];
const S = (o = {}) => ({ ...PROFILES.settings, ...o });

// ---------------------------------------------------------------- PRINT
test('print 3: a 6 mm brim at the 5 mm edge margin printed off the bed; the margin used is what the brim reaches', () => {
  const s = S({ adhesion: 'brim', brimWidth: 6, edge: 5 });
  const reach = adhesionReach(s, printer);
  assert.ok(reach > 6 && reach < 7, `the brim reaches ${reach} mm`);
  assert.equal(edgeUsed(s, printer), reach, 'raised past the 5 mm asked');
  assert.equal(edgeUsed(S({ adhesion: 'none', edge: 5 }), printer), 5, 'no brim: the margin asked');
  assert.equal(edgeUsed(S({ adhesion: 'skirt', skirtDistance: 4, skirtLoops: 2, edge: 10 }), printer), 10, 'a bigger margin asked stays');
  // a 20 mm block in the bed's corner at the old margin: off the bed; at the margin used: the check passes
  const at = (m) => slicePlate([{ id: 'a', name: 'Block', mesh: box(20, 20, 2, [m, m, 0]) }], s, printer);
  const old = checkGcode(writeGcode(at(5), { printer, material, S: s }).text, { printer, material });
  assert.ok(old.outside > 0, 'at 5 mm the brim ran off the bed (the bug)');
  const now = checkGcode(writeGcode(at(edgeUsed(s, printer)), { printer, material, S: s }).text, { printer, material });
  assert.equal(now.outside, 0, now.problems.join('; '));
});

test('print 4: an empty end macro or an unknown {word} is refused, and a G-code still carrying one fails its check', () => {
  assert.match(templateProblem('PRINT_START', ''), /End G-code is empty/);
  assert.match(templateProblem('', 'PRINT_END'), /Start G-code is empty/);
  assert.match(templateProblem('PRINT_START EXTRUDER={nozle_temp}', 'PRINT_END'), /\{nozle_temp\} is not a word the G-code fills in: use \{nozzle_temp\}/);
  assert.equal(templateProblem('PRINT_START EXTRUDER={nozzle_temp} BED={bed_temp}', 'PRINT_END'), null);
  const sl = slicePlate([{ id: 'a', name: 'Block', mesh: box(10, 10, 1, [100, 100, 0]) }], S(), printer);
  const g = writeGcode(sl, { printer: { ...printer, start: 'PRINT_START EXTRUDER={nozle_temp}' }, material, S: S() });
  assert.equal(g.stats.ok, false);
  assert.ok(g.stats.problems.some((p) => /\{nozle_temp\}.*Printer Profiles/.test(p)), g.stats.problems.join('; '));
});

test('print 6: the dialogs\' limits hold for AI control too (support density 5 to 100, Z gap, brim, skirt, edge)', () => {
  assert.match(settingsProblem(S({ supportDensity: 500 }), printer), /Support Density: 5 to 100 percent \(not 500\)/);
  assert.match(settingsProblem(S({ supportDensity: 2 }), printer), /Support Density/);
  assert.match(settingsProblem(S({ supportGap: 9 }), printer), /Support Z Gap/);
  assert.match(settingsProblem(S({ brimWidth: 400 }), printer), /Brim Width: 0 to 3\.94 in \(100 mm\)/);
  assert.match(settingsProblem(S({ skirtLoops: 0 }), printer), /Skirt Loops/);
  assert.match(settingsProblem(S({ edge: -1 }), printer), /Edge Margin/);
  assert.equal(settingsProblem(S(), printer), null, 'the defaults pass');
});

test('print 8 and 47: the print tool lists and shows plates; exports take overwrite', () => {
  const t = TOOLS.find((x) => x.name === 'print');
  assert.ok(t.inputSchema.properties.action.enum.includes('plates'));
  assert.equal(t.inputSchema.properties.plate.type, 'integer');
  assert.equal(t.inputSchema.properties.overwrite.type, 'boolean');
  assert.match(t.description, /"plates": each plate and its parts/);
  assert.match(t.description, /overwrite: true to write over an existing file/);
});

// ---------------------------------------------------------------- mesh, surfaces
test('mesh 1: a report names each body as the browser does (two inserts of one file told apart)', () => {
  const seq = new Map([['bracket', ['Bracket', 'Bracket (2)']]]);
  const r = renameReport(seq, 'bracket: 3 holes filled\nbracket: closed', [{ body: 'bracket', filled: 3 }, { body: 'bracket', filled: 0 }]);
  assert.equal(r.text, 'Bracket: 3 holes filled\nBracket (2): closed');
  assert.deepEqual(r.bodies.map((b) => b.body), ['Bracket', 'Bracket (2)']);
  assert.deepEqual(renameReport(new Map(), 'a: b', null), { text: 'a: b', bodies: null }, 'nothing to rename: as it was');
});

test('surfaces 15: Flat Development\'s Layout reaches the engine (an older step without one keeps its own)', () => {
  const doc = { params: {}, evalExpr: () => 0 };
  const ctx = { doc: { ...doc, param: () => null } };
  const f = (layout) => SURFACE_RESOLVERS.developSurface(ctx, { id: 'f1', type: 'developSurface', body: 'b1', ...(layout ? { layout } : {}) });
  assert.equal(f('strip').layout, 'strip');
  assert.equal(f('cross').layout, 'cross');
  assert.equal('layout' in f(null), false);
});

// ---------------------------------------------------------------- RENDER's video
test('render 35: a GIF plays as long as asked (the rounding carried); more than 50 frames a second is made at 50', () => {
  for (const [sec, fps] of [[1.5, 30], [1.5, 24], [2, 25], [7.3, 30], [1.5, 60]]) {
    const plan = videoPlan({ size: '720p', fps, seconds: sec, format: 'gif' });
    const d = gifDelays(plan.frames, plan.seconds);
    assert.equal(d.reduce((a, b) => a + b, 0), Math.round(sec * 100), `${sec} s at ${fps}: ${d.length} frames`);
    assert.ok(d.every((x) => x >= 2), 'every frame 2 hundredths at least');
  }
  const p60 = videoPlan({ size: '720p', fps: 60, seconds: 1.5, format: 'gif' });
  assert.equal(p60.fps, GIF_MAX_FPS);
  assert.equal(p60.fpsAsked, 60);
  assert.equal(gifDelays(p60.frames, 1.5).reduce((a, b) => a + b, 0), 150, 'not 1.82 s');
  assert.equal(videoPlan({ size: '720p', fps: 60, seconds: 1.5, format: 'mp4' }).fps, 60, 'an MP4 keeps 60');
});

test('render 38: the tool names only the drawn environments as always there; a copy without the photos lacks only those', () => {
  const t = TOOLS.find((x) => x.name === 'scene_settings').description;
  const bare = availableEnvironments(new Set());
  for (const e of CATALOGUE.filter((x) => !x.file)) assert.ok(bare.some((b) => b.id === e.id));
  assert.match(t, /every copy draws Sharp Highlights.*River Rubicon; the photographed ones \(Photo Studio, Cyclorama, Shop Floor, Workshop, Warehouse, Open Sky, Field, Plaza\) only where this copy carries their files/);
  for (const e of CATALOGUE.filter((x) => x.file)) assert.ok(t.includes(e.label), `${e.label} named as a photo`);
});

// ---------------------------------------------------------------- CUT
test('cut 40: a lead never starts off the sheet (a corner part at a 1/8 in margin with leads on)', () => {
  // a 10 x 10 part with its lower left corner at the 0.125 margin
  const sq = (x, y, w, h) => ({ pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], b: [0, 0, 0, 0] });
  const part = { outer: sq(0.125, 0.125, 10, 10), holes: [] };
  const prog = writeNestProgram([part], { leadIn: 0.25, leadOut: 0.125, sheetW: 96, sheetH: 48 });
  for (const m of prog.matchAll(/X(-?[\d.]+)Y(-?[\d.]+)/g)) assert.ok(Number(m[1]) >= 0 && Number(m[2]) >= 0, `on the sheet: ${m[0]}`);
  const free = writeNestProgram([part], { leadIn: 0.25, leadOut: 0.125 }); // no sheet given: as before
  assert.match(free, /G00X-0\.052Y-0\.052/);
  assert.equal(leadOnSheet([1, 1], [-1, 0], 0.25, { w: 10, h: 10 }), 0.25, 'room: as long as asked');
  assert.equal(leadOnSheet([0.1, 1], [-1, 0], 0.25, { w: 10, h: 10 }), 0.1, 'to the edge');
  assert.equal(leadOnSheet([0, 1], [-1, 0], 0.25, { w: 10, h: 10 }), 0, 'on the edge: no lead');
});

test('cut 41 and 42: a part gap under the cut\'s width is not used; Remnants First off nests on new stock', () => {
  assert.equal(MIN_PART_GAP, 0.0625);
  const data = { cut: { parts: [], nests: [], settings: { gap: 0 } } };
  const plan = nestPlan(data, {}, () => null, {});
  for (const j of plan.jobs) assert.ok(j.input.gap >= MIN_PART_GAP);
  const t = TOOLS.find((x) => x.name === 'cut').description;
  assert.match(t, /part_gap \(0\.25; 1\/16 to 4 in\)/);
  assert.match(t, /tries \(1 to 100\)/);
});

// ---------------------------------------------------------------- the bridge's tool sets (22)
const ALL = [...TOOLS, ...TAKEOFF_TOOLS, ...PDF_TOOLS, ...VECTOR_TOOLS];
test('bridge 22: JDCAD_TOOLS offers sets and tools (each set but pdf and sets brings core); unset is every tool', () => {
  for (const names of Object.values(TOOL_SETS)) for (const n of names) assert.ok(ALL.some((t) => t.name === n), `${n} is a tool`);
  assert.equal(filterTools(ALL, undefined).tools.length, ALL.length, 'unset: all');
  assert.equal(filterTools(ALL, 'all').tools.length, ALL.length);
  const mp = filterTools(ALL, 'model, print').tools.map((t) => t.name);
  for (const n of [...TOOL_SETS.core, ...TOOL_SETS.model, 'print']) assert.ok(mp.includes(n), n);
  assert.ok(!mp.includes('cam') && !mp.includes('almostpdf'));
  assert.deepEqual(filterTools(ALL, 'pdf').tools.map((t) => t.name), ['almostpdf'], 'pdf alone: no core');
  assert.deepEqual(filterTools(ALL, 'sets').tools.map((t) => t.name), ['almosttakeoff']);
  assert.deepEqual(filterTools(ALL, 'vector').tools.map((t) => t.name), ['almostvector'], 'vector alone: no core');
  const named = toolsFromSpec('cam,get_state,nope', ALL.map((t) => t.name));
  assert.ok(named.names.has('cam') && named.names.has('get_state') && named.names.has('snapshot'));
  assert.deepEqual(named.unknown, ['nope']);
  assert.equal(toolsFromSpec('nope', ALL.map((t) => t.name)).names, null, 'nothing known: every tool');
  assert.ok(filterTools(ALL, 'core').tools.length < 12);
  assert.ok(shortWanted('1') && shortWanted('true') && !shortWanted('') && !shortWanted('0'));
  assert.ok(SHORT_INSTRUCTIONS.length < SERVER_INSTRUCTIONS.length / 10);
});

test('bridge 22: the bridge answers with the tools offered and refuses one left out; the Claude Desktop entry carries the choice', async () => {
  process.env.JDCAD_BRIDGE_NO_MAIN = '1';
  const { offerFor } = await import('../src/automation/bridge.js');
  const o = offerFor({ JDCAD_TOOLS: 'model,print', JDCAD_SHORT_INSTRUCTIONS: '1' });
  assert.ok(o.names.has('print') && !o.names.has('cam'));
  assert.equal(o.instructions, SHORT_INSTRUCTIONS);
  const all = offerFor({});
  assert.equal(all.tools.length, ALL.length);
  assert.equal(all.instructions, SERVER_INSTRUCTIONS);
  const base = { exe: '/x/AlmostCAD', script: '/u/mcp/jdcad-mcp.cjs', infoFile: '/u/automation.json' };
  assert.deepEqual(automation.bridgeEntry(base).env, { ELECTRON_RUN_AS_NODE: '1', JDCAD_AUTOMATION_FILE: '/u/automation.json' }, 'the default entry as before');
  const e = automation.bridgeEntry({ ...base, tools: ['model', 'print', 'bad word!'], short: true });
  assert.equal(e.env.JDCAD_TOOLS, 'model,print');
  assert.equal(e.env.JDCAD_SHORT_INSTRUCTIONS, '1');
  assert.deepEqual(automation.toolsOfferOf({ aiTools: ['cam'], aiShortInstructions: true }), { tools: ['cam'], short: true });
  assert.deepEqual(automation.toolsOfferOf({}), { tools: null, short: false });
});

test('mesh 7: get_body\'s mesh row says when a closed mesh is inside out', async () => {
  const { meshInfo } = await import('../src/kernel/features/meshes.js');
  const m = box(2, 2, 2);
  assert.equal(meshInfo(m).inside_out, false);
  const flipped = { pos: m.pos, idx: Uint32Array.from(m.idx, (v, i) => m.idx[i - (i % 3) + [0, 2, 1][i % 3]]) };
  assert.equal(meshInfo(flipped).closed, true);
  assert.equal(meshInfo(flipped).inside_out, true);
});
