// AI control that any AI can follow (0.85.0, after another AI app placed one duct and could not
// connect the next: it needs scripts and directions on how to do everything). Through the automation API (what
// the MCP bridge calls), a duct run built the way an AI builds one:
//   - every duct answer lists the fitting's openings: which way each faces, its width direction, size, centre, open or
//     connected_to; get_body's openings say the same
//   - toward ("+X" ... "-Z", "up", "down") turns an elbow / sends a branch that way, from an opening or a start point,
//     on add and on edit; a direction it cannot turn to is refused with the four it can
//   - refused: a new fitting with no conn (it had gone to the origin), an opening that already has a fitting (two sat on
//     one), a rect fitting on a round opening and round on rect; an edit may keep its own opening ("open" included)
//   - a fitting started at a point without sizes takes the catalog's, not the last fitting's
//   - a size edit keeps the fitting's body name ("Straight 1" had become "Straight 3")
//   - a tap picked on a wall's inside face goes on the outside, pointing out
//   - the instructions the AI gets name real bodies, toward and the openings
import { launch } from './harness.mjs';

const h = await launch();
const { page, check } = h;
const call = (method, params = {}) => page.evaluate(([m, p]) => window.jdcad.automation.call(m, p), [method, params]);
const ok = async (method, params, label = method) => {
  const r = await call(method, params);
  check(r.ok, `${label}${r.ok ? '' : `: ${r.error}`}`);
  return r.ok ? r.result : null;
};
const fails = async (method, params, re, label) => {
  const r = await call(method, params);
  check(!r.ok && re.test(r.error || ''), `${label} -> ${r.ok ? 'succeeded?!' : r.error}`);
  return r;
};
const end = (res, id) => res?.openings?.find((o) => o.end === id);
const near = (a, b) => Array.isArray(a) && a.every((v, i) => Math.abs(v - b[i]) < 1e-3);

try {
  // ---------------------------------------------------------------- nowhere to go
  await fails('add_feature', { command: 'duct.straight', inputs: { W: 20, D: 12, L: 48 } }, /Connect To \(conn\): say where it goes: an opening \{"body": "<fitting>", "end": "b"\}/, 'a fitting with no conn is refused (it went to the origin)');
  check((await ok('get_state')).timeline.length === 0, 'and nothing was added');

  // ---------------------------------------------------------------- a run, the openings in every answer
  const s1 = await ok('add_feature', { command: 'duct.straight', inputs: { conn: { point: [0, 0, 108] }, dir: '+X', W: '24', D: '14', L: '60' } }, 'a straight at a point');
  check(s1?.bodies_created?.[0] === 'Straight 1' && s1.feature.name === 'Straight1', `named Straight 1 / Straight1 (${s1?.bodies_created} / ${s1?.feature?.name})`);
  check(end(s1, 'a')?.faces === '-X' && end(s1, 'b')?.faces === '+X' && end(s1, 'b')?.width_dir === '+Y' && end(s1, 'b')?.size === '24x14'
    && near(end(s1, 'b')?.center, [60, 0, 108]) && end(s1, 'b')?.open === true, `its openings in the answer (${JSON.stringify(s1?.openings)})`);
  const tee = await ok('add_feature', { command: 'duct.tee', inputs: { conn: { body: 'Straight 1', end: 'b' }, toward: '+Y', bw: '12', bl: '8' } }, 'a tee, its branch toward +Y');
  check(end(tee, 'c')?.faces === '+Y' && end(tee, 'c')?.width_dir === '+X' && end(tee, 'c')?.size === '12x14' && end(tee, 'a')?.connected_to === 'Straight 1', `the branch faces +Y, its width along the run; Side A is on Straight 1 (${JSON.stringify(tee?.openings)})`);
  const up = await ok('add_feature', { command: 'duct.radiusElbow', inputs: { conn: { body: 'Tee 1', end: 'b' }, toward: 'up' } }, 'an elbow toward up');
  check(end(up, 'b')?.faces === '+Z', `it turns up (${end(up, 'b')?.faces})`);
  // on the tee's branch, roll 90 is DOWN (the trap): toward says what is meant
  const down = await ok('add_feature', { command: 'duct.radiusElbow', inputs: { conn: { body: 'Tee 1', end: 'c' }, toward: 'down' } }, 'an elbow on the branch toward down');
  check(end(down, 'b')?.faces === '-Z', `it turns down (${end(down, 'b')?.faces})`);
  const fe = await ok('get_feature', { feature: down?.feature?.name });
  check(Number(fe?.inputs?.roll) === 90, `down there is roll 90 (${fe?.inputs?.roll})`);
  await fails('add_feature', { command: 'duct.radiusElbow', inputs: { conn: { body: up?.bodies_created?.[0], end: 'b' }, toward: '+Z' } }, /Toward \(toward\): from an opening facing \+Z, this Radius Elbow turns toward .*\(roll 0\).*"\+Z" is none of them/, 'straight on is no turn: the four it can');
  await fails('add_feature', { command: 'duct.radiusElbow', inputs: { conn: { body: up?.bodies_created?.[0], end: 'b' }, toward: 'north' } }, /"north" is not a direction: give \+X, -X, \+Y, -Y, \+Z, -Z, up or down/, 'a word it does not know');

  // ---------------------------------------------------------------- refusals
  await fails('add_feature', { command: 'duct.straight', inputs: { conn: { body: 'Straight 1', end: 'b' }, L: '24' } }, /opening b of Straight 1 already has Tee 1 on it\. Free openings of Straight 1: a/, 'an opening with a fitting on it');
  const r1 = await ok('add_feature', { command: 'duct.roundStraight', inputs: { conn: { point: [0, 200, 108] }, dir: '+X', dia: '12', L: '24' } }, 'a round duct');
  await fails('add_feature', { command: 'duct.straight', inputs: { conn: { body: r1?.bodies_created?.[0], end: 'b' }, L: '24' } }, /that opening is round and Side A of a Straight Duct is rect/, 'rect on a round opening');
  await fails('add_feature', { command: 'duct.goreElbow', inputs: { conn: { body: 'Straight 1', end: 'a' } } }, /that opening is rect and Side A of a Gored Elbow is round\. Rect to round is duct\.sqToRound/, 'round on a rect opening');

  // ---------------------------------------------------------------- a start point without sizes: the catalog's
  const big = await ok('add_feature', { command: 'duct.straight', inputs: { conn: { point: [0, 400, 108] }, dir: '+X', W: '30', D: '16', L: '24' } }, 'a 30x16 straight');
  const free = await ok('add_feature', { command: 'duct.straight', inputs: { conn: { point: [0, 500, 108] }, dir: '+X', L: '24' } }, 'a straight at a point, no sizes');
  check(end(big, 'b')?.size === '30x16' && end(free, 'b')?.size === '20x12', `the catalog's 20x12, not the last fitting's 30x16 (${end(free, 'b')?.size})`);
  const at = await ok('add_feature', { command: 'duct.radiusElbow', inputs: { conn: { point: [0, 600, 108] }, dir: '+X', W: '20', D: '12', toward: 'down' } }, 'an elbow at a start point toward down');
  check(end(at, 'b')?.faces === '-Z', `from a start too (${end(at, 'b')?.faces})`);

  // ---------------------------------------------------------------- edits: toward, the opening it is on, the name
  const big1 = big?.bodies_created?.[0];
  const e1 = await ok('add_feature', { command: 'duct.radiusElbow', inputs: { conn: { body: big1, end: 'b' }, toward: '+Y' } }, 'an elbow toward +Y');
  const after = await ok('add_feature', { command: 'duct.straight', inputs: { conn: { body: e1?.bodies_created?.[0], end: 'b' }, L: '24' } }, 'and a straight after it');
  const ed = await ok('edit_feature', { feature: e1?.feature?.name, inputs: { conn: { body: big1, end: 'open' }, toward: '-Y' } }, 'edit: the same opening ("open" counts its own), toward -Y');
  check(end(ed, 'a')?.connected_to === big1 && end(ed, 'b')?.faces === '-Y' && end(ed, 'b')?.connected_to === after?.bodies_created?.[0], `it stays on ${big1}, turns -Y, the straight follows (${JSON.stringify(ed?.openings)})`);
  const wider = await ok('edit_feature', { feature: big?.feature?.name, inputs: { W: '32' } }, 'a size edit');
  // (0.86.0) an edit lists the bodies it rebuilt as changed (bodies_modified), not made
  check(wider?.bodies_modified?.[0] === big1 && !wider?.bodies_created, `the body keeps its name (${JSON.stringify([wider?.bodies_modified, wider?.bodies_created])})`);
  const names = (await ok('get_state'))?.bodies?.map((b) => b.name) || [];
  check(names.includes(big1) && names.filter((n) => /^Straight \d+$/.test(n)).length === new Set(names.filter((n) => /^Straight \d+$/.test(n))).size, `no renamed straight in the list (${names.join(', ')})`);

  // ---------------------------------------------------------------- get_body: openings face and say what is on them
  const gb = await ok('get_body', { body: 'Straight 1' });
  const ge = (id) => gb?.duct?.ends?.find((e) => e.id === id);
  check(ge('a')?.faces === '-X' && ge('a')?.open === true && ge('b')?.connected_to === 'Tee 1', `get_body's openings (${JSON.stringify(gb?.duct?.ends?.map((e) => [e.id, e.faces, e.open, e.connected_to]))})`);

  // ---------------------------------------------------------------- a tap picked on the inside of the wall
  const main = await ok('add_feature', { command: 'duct.straight', inputs: { conn: { point: [0, 800, 108] }, dir: '+X', W: '24', D: '14', L: '48' } }, 'a main for a tap');
  const tap = await ok('add_feature', { command: 'duct.tap', inputs: { conn: { body: main?.bodies_created?.[0], face: { near: [24, 788, 108] } }, W: '10', D: '8' } }, 'a tap, the point on the -Y wall\'s inside face');
  check(end(tap, 'b')?.faces === '-Y' && end(tap, 'b')?.center?.[1] < 788 - 0.02, `it points out of the duct, on the outside (${JSON.stringify(end(tap, 'b'))})`);

  // ---------------------------------------------------------------- the instructions and the command's own words
  const d = await ok('describe_command', { command: 'duct.radiusElbow' });
  const tw = d?.inputs?.find((i) => i.id === 'toward');
  check(!!tw && /"up" or "down"/.test(tw.hint || tw.description || JSON.stringify(tw)), `describe_command lists Toward (${JSON.stringify(tw)})`);
  const ds = await ok('describe_command', { command: 'duct.straight' });
  check(!ds?.inputs?.some((i) => i.id === 'toward'), 'a straight has no Toward');
  check(h.logs.filter((l) => l.includes('pageerror')).length === 0, `no page errors (${h.logs.filter((l) => l.includes('pageerror')).join(' | ').slice(0, 400)})`);
  await h.shot('flow91_end');
} catch (e) {
  console.log('FAIL exception', e.stack || e);
  process.exitCode = 1;
}
await h.close();
