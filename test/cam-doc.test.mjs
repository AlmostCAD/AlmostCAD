// MANUFACTURE (CAM): the design's data and the library (pure) - a new setup and operation, every operation's fields
// worked out from expressions (a parameter drives them), the feeds and speeds from the material table, My Tools
// checked, the design's data through JSON (a save and a reopen) giving the same toolpath.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newSetup, newOp, opNumbers, setupNumbers, OP_FIELDS, OP_TYPES, OP_TOOLS, isTurnOp, machineOf, MACHINES } from '../src/cam/doc.js';
import { feedsFor, toolById, libraryTools, toolProblem, passDefaults, between, TYPE_WORDS } from '../src/cam/tools.js';
import { POSTS } from '../src/cam/post.js';

const ev = (params = {}) => (text, kind) => {
  // a stand-in for the design's expressions: numbers with units, and parameters by name
  const s = String(text).trim();
  const m = /^([a-z_]\w*)(?:\s*\*\s*([\d.]+))?$/i.exec(s);
  if (m && m[1] in params) return params[m[1]] * (m[2] ? Number(m[2]) : 1);
  const n = parseFloat(s);
  if (!Number.isFinite(n)) throw new Error(`"${s}" is not a value`);
  return kind === 'angle' ? n : n;
};

test('a new setup and every operation start whole: fields with defaults, a tool that fits, heights for milling', () => {
  const s = newSetup('mill', { id: 's1', name: 'Setup1' });
  assert.equal(s.machine, MACHINES.mills[0].id);
  assert.equal(s.post, 'fanuc');
  assert.equal(s.wcs.offset, 54);
  const t = newSetup('turn', { id: 's2', name: 'Setup2' });
  assert.equal(t.post, 'fanuc-lathe');
  assert.equal(t.wcs.origin, 'model-front');
  for (const type of OP_TYPES) {
    const kind = isTurnOp(type) ? 'turn' : 'mill';
    const tool = libraryTools(null, kind).find((x) => OP_TOOLS[type].includes(x.type));
    assert.ok(tool, `${type}: a sample tool fits`);
    const op = newOp(type, tool, { id: 'o', name: 'Op' });
    for (const f of OP_FIELDS[type]) assert.ok(f.key in op.params, `${type}.${f.key} has a default`);
    if (kind === 'mill') assert.equal(op.params.heights.bottom.from, type === 'face' ? 'modelTop' : 'selection');
    const { P, feeds } = opNumbers(op, kind === 'turn' ? t : s, tool, machineOf(null, kind), null, ev());
    assert.equal(P.type, type);
    assert.ok(Object.values(feeds).every((v) => v === undefined || typeof v !== 'number' || Number.isFinite(v)), `${type}: feeds are numbers`);
  }
});

test('expressions drive the fields: a parameter in a stepdown, a bad value named by its field', () => {
  const tool = toolById(null, 'em-250');
  const op = newOp('pocket2d', tool, { id: 'o', name: 'Pocket' });
  op.params.stepdown = 'depth * 0.5';
  const { P } = opNumbers(op, newSetup('mill', { id: 's' }), tool, machineOf(null), null, ev({ depth: 0.3 }));
  assert.ok(Math.abs(P.stepdown - 0.15) < 1e-12);
  op.params.stepover = 'nonsense';
  assert.throws(() => opNumbers(op, newSetup('mill', { id: 's' }), tool, machineOf(null), null, ev()), /Maximum Stepover/);
  // the operation's own feeds win over the library's
  const op2 = newOp('pocket2d', tool, { id: 'o2', name: 'P' });
  op2.feeds = { rpm: 5000, feed: 40 };
  const r = opNumbers(op2, newSetup('mill', { id: 's' }), tool, machineOf(null), null, ev());
  assert.equal(r.feeds.rpm, 5000); assert.equal(r.feeds.feed, 40); assert.equal(r.feeds.plunge, 16);
  // setup expressions
  const sn = setupNumbers({ ...newSetup('mill', { id: 's' }), stock: { mode: 'box', side: 'gap', top: '0.1 in', bottom: '0 in' } }, ev({ gap: 0.125 }));
  assert.equal(sn.stock.side, 0.125);
});

test('feeds and speeds: rpm from the surface speed, the feed from the chip load, held to the machine; chip thinning on light steps', () => {
  const t = toolById(null, 'em-500');
  const free = feedsFor(t, 'aluminum', { maxRpm: 1e9, maxFeed: 1e9 });
  assert.equal(free.rpm, Math.round((800 * 3.82) / 0.5));
  assert.ok(Math.abs(free.feed - Math.round(free.rpm * 3 * 0.004 * 10) / 10) < 1e-9);
  const held = feedsFor(toolById(null, 'em-250'), 'aluminum', MACHINES.mills[0]);
  assert.equal(held.rpm, MACHINES.mills[0].maxRpm, 'a 1/4" tool held to the spindle\'s top speed');
  const steel = feedsFor(t, 'steel', { maxRpm: 1e9, maxFeed: 1e9 });
  assert.ok(steel.rpm < free.rpm && steel.feed < free.feed, 'steel slower');
  const thin = feedsFor(t, 'aluminum', { maxRpm: 1e9, maxFeed: 1e9 }, null, { engage: 0.05 });
  assert.ok(thin.feed > free.feed && thin.feed <= free.feed * 2 + 0.1, 'a light step feeds faster (the chip thins)');
  assert.equal(between([[0, 0], [1, 10]], 0.25), 2.5);
  const tap = feedsFor(toolById(null, 'tp-1420'), 'aluminum', { maxRpm: 1e9, maxFeed: 1e9 });
  assert.ok(Math.abs(tap.feed - tap.rpm / 20) < 0.001, 'a tap feeds its pitch a turn');
  const lt = feedsFor(toolById(null, 'lt-rough'), 'steel', MACHINES.lathes[0]);
  assert.ok(lt.css && lt.sfm === 550 && lt.ipr === 0.008 && lt.maxRpm === MACHINES.lathes[0].maxRpm);
  // My Tools' own numbers win
  const prefs = { camTools: { tools: [], feeds: { 'em-500': { aluminum: { sfm: 600, chip: 0.003 } } } } };
  const own = feedsFor(t, 'aluminum', { maxRpm: 1e9, maxFeed: 1e9 }, prefs);
  assert.equal(own.sfm, 600); assert.equal(own.chip, 0.003); assert.ok(own.own);
  assert.ok(passDefaults('adaptive', t).load > 0 && passDefaults('adaptive', t).stepdown <= t.fluteLen);
});

test('My Tools: checked before they are kept, listed before the samples', () => {
  assert.match(toolProblem({ type: 'flat', number: 0, d: 0.25, flutes: 2, fluteLen: 1, stickout: 1 }), /Tool number/);
  assert.match(toolProblem({ type: 'bull', number: 3, d: 0.5, flutes: 2, fluteLen: 1, stickout: 1, corner: 0.3 }), /Corner radius/);
  assert.match(toolProblem({ type: 'spade', number: 3 }), /Type/);
  assert.equal(toolProblem({ type: 'groove', number: 2, width: 0.1, noseR: 0.004 }), null);
  const prefs = { camTools: { tools: [{ id: 'mine1', number: 31, type: 'flat', desc: 'Mine', d: 0.3125, flutes: 3, fluteLen: 1, stickout: 1.5, holder: 'collet', material: 'carbide' }], feeds: {} } };
  const lib = libraryTools(prefs, 'mill');
  assert.equal(lib[0].id, 'mine1'); assert.equal(lib[0].lib, 'mine'); assert.equal(lib[0].holder.d, 1.75);
  assert.ok(Object.keys(TYPE_WORDS).length >= 15);
});

test('the design\'s data through JSON (save and reopen) is the same data', () => {
  const s = newSetup('mill', { id: 's' });
  s.ops.push(newOp('contour2d', toolById(null, 'em-250'), { id: 'o', name: 'Contour1' }));
  const cam = { setups: [s], tools: { 'em-250': toolById(null, 'em-250') } };
  assert.deepEqual(JSON.parse(JSON.stringify(cam)), cam);
  assert.ok(POSTS.every((p) => p.id && p.kind && p.ext && Array.isArray(p.end)));
});
