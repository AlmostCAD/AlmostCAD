// 0.118.0 B6: the bugs the AI-skill writers found in MANUFACTURE and modeling. Made-up parts only (the test plate:
// 6 x 4 x 1 with a sharp-cornered 2 x 1.5 pocket 1/2 deep).
//   17 a 2D Contour on a sharp-cornered pocket's walls: no gouge at its lead-in, either compensation, any tool
//   18 the GRBL post refuses G41 / G42 (In control, Wear) with the fix
//   19 a tool taken out of My Tools: its operations keep its feeds and speeds (the design's copy)
//   21 the post path's refusal names each kind once; the setup sheet's tool axis reads "Z up (+Z)" once
//   26 a fit class the table has not (H7/q6) is refused, and drawn with "?"
//   30 a configuration's part number worked out with its own row's values
//   34 gen_generate's outcomes say what they export as
import test from 'node:test';
import assert from 'node:assert/strict';
import { probePlate } from './helpers/campart2.mjs';
import { buildContext } from '../src/cam/model.js';
import { generateOp } from '../src/cam/generate.js';
import { toolById, feedsFor } from '../src/cam/tools.js';
import { MillSim, timeline, simProgram, gougeCheck, compareMill } from '../src/cam/sim.js';
import { compensate } from '../src/cam/comp.js';
import { postSetup, postOf } from '../src/cam/post.js';
import { MACHINES } from '../src/cam/doc.js';
import { checkPath } from '../src/automation/paths.js';
import { fitProblem, fitDeviation, applyTol } from '../src/drawings/tolerance.js';
import { Doc } from '../src/doc/document.js';
import * as C from '../src/doc/configs.js';

const mach = MACHINES.mills[0];
const bodies = await probePlate();
const setup = { kind: 'mill', wcs: { zAxis: '+Z', level: 'top', spot: 'front-left', offset: 54 }, stock: { mode: 'box', side: 0.125, top: 0.05, bottom: 0 }, place: { x: 15, y: 8, zTable: 2 } };
const ctx = buildContext(setup, bodies, { pad: 1.3 });
const B = bodies[0];
const pocketFloor = B.planes.find((p) => Math.abs(p.o[2] - 0.5) < 1e-6 && p.n[2] > 0.99).face;
const gen = (tid, extra = {}) => {
  const tool = toolById(null, tid);
  const feeds = feedsFor(tool, 'aluminum', mach);
  const P = { type: 'contour2d', tolerance: 0.001, faces: [{ body: B.id, face: pocketFloor }], ...extra };
  return { ...generateOp(ctx, P, tool, feeds, mach), tool, feeds, P, type: 'contour2d', name: `Pocket walls ${tid}` };
};
// the pocket's walls in the WCS (the stock's front-left top corner: the model moved by the 1/8 side stock)
const WALL = { x0: 0.75 + 0.125, x1: 2.75 + 0.125, y0: 1.25 + 0.125, y1: 2.75 + 0.125 };
/** The least room between the tool's edge and the pocket's walls along the moves at the floor (tool centres). */
function leastRoom(moves, r) {
  let least = Infinity, at = null, prev = null;
  for (const m of moves) {
    if (m.k === 'cycle') continue;
    if (prev && m.k === 'feed' && m.z < -0.45) {
      const n = 40;
      for (let i = 0; i <= n; i++) {
        let x, y;
        if (m.arc) {
          const c = m.arc.c, a0 = Math.atan2(prev[1] - c[1], prev[0] - c[0]);
          let da = Math.atan2(m.y - c[1], m.x - c[0]) - a0;
          if (m.arc.cw && da > 0) da -= 2 * Math.PI;
          if (!m.arc.cw && da < 0) da += 2 * Math.PI;
          const R = Math.hypot(prev[0] - c[0], prev[1] - c[1]);
          x = c[0] + Math.cos(a0 + (da * i) / n) * R; y = c[1] + Math.sin(a0 + (da * i) / n) * R;
        } else { x = prev[0] + ((m.x - prev[0]) * i) / n; y = prev[1] + ((m.y - prev[1]) * i) / n; }
        const room = Math.min(x - WALL.x0, WALL.x1 - x, y - WALL.y0, WALL.y1 - y) - r;
        if (room < least) { least = room; at = [x, y]; }
      }
    }
    prev = [m.x, m.y, m.z];
  }
  return { least, at };
}

test('17. 2D Contour on a sharp-cornered pocket\'s walls: the lead-in starts mid-side and never cuts the wall, computer or control compensation, small to big tools, climb or conventional', () => {
  for (const tid of ['em-125', 'em-250', 'em-500']) {
    for (const comp of ['computer', 'control']) {
      for (const direction of ['climb', 'conventional']) {
        const r = gen(tid, { comp, direction });
        const what = `${tid} ${comp} ${direction}`;
        assert.deepEqual(r.errors, [], `${what}: Generate's gouge check is clean`);
        assert.equal(gougeCheck(ctx, r.P, r.tool, r.moves, null).depth, 0, `${what}: no gouge`);
        // played the way the machine runs it (the control's offset worked out)
        const program = simProgram([r], { lathe: false });
        const sim = new MillSim(ctx, mach, null).run(timeline(program, mach, { lathe: false }), program);
        assert.ok(!sim.events.some((e) => e.kind === 'gouge'), `${what}: Simulate finds no gouge ${JSON.stringify(sim.events.filter((e) => e.kind === 'gouge'))}`);
        assert.ok(compareMill(ctx, sim.S, { Sg: sim.Sg }).maxGouge <= 0.002, `${what}: the stock left never under the model`);
        // the tool's edge measured against the walls themselves: never into them (0.036" at the front-left corner before)
        const centres = comp === 'control' ? compensate(r.moves, r.tool.d / 2).moves : r.moves;
        const room = leastRoom(centres, r.tool.d / 2);
        assert.ok(room.least > -0.0015, `${what}: the tool ${(-room.least).toFixed(4)}" into the wall at ${room.at}`);
        // the lead-in comes on in the middle of a side, not at a corner
        const firstCut = r.moves.findIndex((m) => m.f === 'cut');
        const p = r.moves[firstCut - 1];
        const cornerD = Math.min(...[[WALL.x0, WALL.y0], [WALL.x1, WALL.y0], [WALL.x0, WALL.y1], [WALL.x1, WALL.y1]].map(([x, y]) => Math.hypot(p.x - x, p.y - y)));
        assert.ok(cornerD > 0.5, `${what}: the pass starts ${cornerD.toFixed(3)}" from a corner`);
      }
    }
  }
});

test('17. the part line a control follows keeps the pocket\'s sharp corners (it cut across them and the offset moves crossed)', () => {
  const r = gen('em-250', { comp: 'control' });
  const pts = r.moves.filter((m) => m.f === 'cut');
  for (const [x, y] of [[WALL.x0, WALL.y0], [WALL.x1, WALL.y0], [WALL.x0, WALL.y1], [WALL.x1, WALL.y1]]) {
    const d = Math.min(...pts.map((m) => Math.hypot(m.x - x, m.y - y)));
    assert.ok(d < 0.003, `a part-line point on the corner (${x}, ${y}): ${d.toFixed(4)}" off`);
  }
});

test('17. a lead radius with no room: shortened to fit (computer), or said with the fix (control)', () => {
  const r = gen('em-250', { comp: 'computer', leadR: 1.0 });
  assert.deepEqual(r.errors, []);
  assert.ok(r.info.leadShortened > 0 && r.info.leadShortened < 1.0, `shortened to ${r.info.leadShortened}`);
  assert.equal(gougeCheck(ctx, r.P, r.tool, r.moves, null).depth, 0);
  // a 1/2 tool in control: its arcs must be over 1/4" and the 1.5" wide pocket leaves no side for a 1" arc
  const c = gen('em-500', { comp: 'control', leadR: 1.0 });
  assert.ok(c.warnings.some((w) => /No room for the lead arcs.*Use a smaller tool, or set Compensation to In computer$/.test(w)), c.warnings.join(' | '));
});

test('18. the GRBL post refuses G41 / G42 (no cutter compensation on GRBL) and says the fix; Fanuc writes it', () => {
  const r = gen('em-250', { comp: 'control' });
  const items = [{ name: 'Pocket walls', tool: r.tool, feeds: r.feeds, moves: r.moves }];
  assert.throws(() => postSetup(setup, items, postOf('grbl'), {}), /GRBL \(router\) post has no cutter compensation \(G41 \/ G42\): Pocket walls has Compensation set to In control or Wear\. Set Compensation to In computer, or pick another post/);
  assert.match(postSetup(setup, items, postOf('fanuc'), {}).text, /G41 D03/);
  const w = gen('em-250', { comp: 'wear' });
  assert.throws(() => postSetup(setup, [{ name: 'Wear pass', tool: w.tool, feeds: w.feeds, moves: w.moves }], postOf('grbl'), {}), /Wear pass has Compensation/);
  const ok = gen('em-250', { comp: 'computer' });
  const text = postSetup(setup, [{ name: 'Computer', tool: ok.tool, feeds: ok.feeds, moves: ok.moves }], postOf('grbl'), {}).text;
  assert.doesNotMatch(text, /G4[12]/);
});

test('19. a tool\'s feeds kept with the design\'s copy: taken out of My Tools, its operations run as before', () => {
  const tool = { id: 'toolMine1', number: 7, type: 'flat', desc: 'Flat end mill', d: 0.25, flutes: 3, fluteLen: 0.75, stickout: 1.25, corner: 0, material: 'carbide' };
  const own = { aluminum: { sfm: 300, chip: 0.0005 } };
  const prefs = { camTools: { tools: [tool], feeds: { toolMine1: own } } };
  const withMine = feedsFor(tool, 'aluminum', mach, prefs);
  assert.equal(withMine.own, true);
  const table = feedsFor(tool, 'aluminum', mach, { camTools: { tools: [], feeds: {} } });
  assert.notEqual(table.feed, withMine.feed, 'the table runs it at other numbers');
  // the design's copy carries them: gone from My Tools, the same numbers
  const kept = feedsFor({ ...tool, feeds: own }, 'aluminum', mach, { camTools: { tools: [], feeds: {} } });
  assert.equal(kept.feed, withMine.feed);
  assert.equal(kept.rpm, withMine.rpm);
  // My Tools' own numbers still win while the tool is there
  const newer = feedsFor({ ...tool, feeds: { aluminum: { sfm: 200, chip: 0.0003 } } }, 'aluminum', mach, prefs);
  assert.equal(newer.feed, withMine.feed);
});

test('21. a path refusal names each kind once; the setup sheet says "Z up (+Z)" once', async () => {
  assert.throws(() => checkPath('C:\\Jobs\\part.pdf', [...['.nc', '.nc', '.ngc', '.tap', '.txt']]), (e) => e.message === 'path: a .nc or .ngc or .tap or .txt file (not .pdf)');
  const { setupSheetHtml } = await import('../src/cam/sheet.js');
  const sheet = (zAxis) => setupSheetHtml({ setup: { name: 'S', kind: 'mill', programNumber: 1, wcs: { offset: 54, zAxis }, ops: [] }, ctx, items: [], machine: mach, post: postOf('fanuc'), material: 'Aluminum' }).html;
  assert.match(sheet('+Z'), /; Z up \(\+Z\)/);
  assert.doesNotMatch(sheet('+Z'), /Z Z/);
  assert.match(sheet('+Y'), /; Z along \+Y/);
});

test('26. a fit class the table has not is refused with the classes it has; good ones work', () => {
  assert.match(fitProblem('H7/q6'), /^q6 is not in the fits table: use a letter c d e f g h js k m n p r s t u x \(a capital for the hole\) and a grade 4 to 13$/);
  assert.match(fitProblem('Q7/g6'), /Q7 is not in the fits table/);
  assert.match(fitProblem('H14'), /H14 is not in the fits table/);
  assert.match(fitProblem('H7 g6 x'), /is not a fit/);
  for (const f of ['H7/g6', 'H7', 'g6', 'RC5', 'FN1', 'H7/js6', 'H11/c11']) assert.equal(fitProblem(f), null, f);
  // the hole of H7/q6 is fine, but the class is not: drawn with "?" (it printed H7/q6 before)
  assert.match(fitDeviation(1, 'H7/q6', 'hole').error, /q6 is not in the fits table/);
  const p = applyTol('1.000', 1, { kind: 'fit', fit: 'H7/q6', member: 'hole' });
  assert.equal(p.tol.text, 'H7/q6?');
});

test('26. the drawing tool\'s tolerance words refuse H7/q6 (drawing_dimensions / drawing_symbols tolerance)', async () => {
  const { tolFields } = await import('../src/drawings/symops.js');
  assert.throws(() => tolFields({ kind: 'fit', fit: 'H7/q6' }, 1), /Fit: q6 is not in the fits table/);
  assert.equal(tolFields({ kind: 'fit', fit: 'H7/g6' }, 1).fit, 'H7/g6');
});

test('30. each configuration\'s part number worked out with its own row (every row showed the active one\'s)', () => {
  const doc = new Doc();
  doc.setUserParam('W', '24 in');
  doc.setUserParam('H', '12 in');
  const t = C.newTable();
  doc.data.configs = t;
  const cW = C.addColumn(doc.data, t, { kind: 'param', key: 'W' });
  const cH = C.addColumn(doc.data, t, { kind: 'param', key: 'H' });
  t.rows[0].name = '24x12';
  t.rows[0].partNumber = 'PL-{W}x{H}';
  const r2 = C.addRow(t, { name: '30x14' });
  r2.cells[cW.id] = '30 in'; r2.cells[cH.id] = '14 in';
  r2.partNumber = 'PL-{W}x{H}';
  assert.equal(C.rowText(doc, t, t.rows[0].id, t.rows[0].partNumber), 'PL-24x12');
  assert.equal(C.rowText(doc, t, r2.id, r2.partNumber), 'PL-30x14');
  assert.equal(doc.evalParams().get('W').value, 24, 'the design is not changed');
  assert.equal(C.rowText(doc, t, r2.id, 'plain'), 'plain');
});

test('30. config_list answers each row\'s own part_number_now', async () => {
  const { configView } = await import('../src/automation/configTool.js');
  const doc = new Doc();
  doc.setUserParam('W', '24 in');
  const t = C.newTable();
  doc.data.configs = t;
  const cW = C.addColumn(doc.data, t, { kind: 'param', key: 'W' });
  t.rows[0].partNumber = 'P-{W}';
  const r2 = C.addRow(t, { name: 'Wide' });
  r2.cells[cW.id] = '36 in';
  r2.partNumber = 'P-{W}';
  const app = { doc, cfgTable: () => t, cfgNames: () => null, cfgCellNames: () => ({}) };
  const v = configView(app, t);
  assert.deepEqual(v.configurations.map((r) => r.part_number_now), ['P-24', 'P-36']);
});

test('34. gen_generate\'s outcomes say what they export as (it answered null)', async () => {
  const { outcomeFacts } = await import('../src/automation/gen117.js');
  const app = { cmds: new Map([['mesh.convert', {}]]) };
  const rec = { id: 'o1', kind: 'free', numbers: { mass: 1.2 } };
  assert.deepEqual(outcomeFacts(rec, null, app).export_as, ['solid', 'mesh', 'stl']);
  assert.deepEqual(outcomeFacts({ ...rec, kind: 'cut2' }, null, app).export_as, ['solid', 'mesh', 'stl', 'sketch', 'dxf']);
});
