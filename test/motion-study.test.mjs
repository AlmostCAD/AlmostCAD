// Motion studies (MOTION > Motion Study) outside the app: the stored shape, when each step runs, the values along the
// study, finding where the axes stand on it, what keeps a study from running, a renamed axis followed, and the crash
// check's findings from the places it ran through.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeStudy, timing, studyParams, valuesAt, tAtValues, studyProblems, stepSeconds, cachedEval, playT, DEFAULT_SECONDS } from '../src/motion/study.js';
import { crashFindings } from '../src/motion/crash.js';
import { Doc } from '../src/doc/document.js';
import { references, isValidParamName } from '../src/core/expr.js';

const near = (a, b, tol = 1e-9, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}${a} != ${b}`);
// values as plain numbers ("3.5 in" -> 3.5, "95 deg" -> 95) for the pure tests
const ev = (e) => {
  const v = parseFloat(String(e));
  if (!Number.isFinite(v)) throw new Error(`"${e}" is not a value`);
  return v;
};

const INSTALL = normalizeStudy({
  id: 'm1', name: 'Install', seconds: 4.2,
  steps: [
    { param: 'Insert', from: '0 in', to: '3.5 in', share: 35 },
    { param: 'Handle', from: '0 deg', to: '95 deg', share: 65 },
  ],
});

test('the stored shape: defaults filled in, bad numbers dropped, steps without an axis left out', () => {
  const s = normalizeStudy({ name: '  ', seconds: -2, steps: [{ param: 'X', from: 1, to: '2 in', share: 0 }, { param: '' }, null, { param: 'Y', withPrev: 1, share: 'x' }] });
  assert.equal(s.name, 'Motion');
  assert.equal(s.seconds, DEFAULT_SECONDS);
  assert.equal(s.id, '');
  assert.deepEqual(s.steps, [
    { param: 'X', from: '1', to: '2 in', share: 1, withPrev: false },
    { param: 'Y', from: '', to: '', share: 1, withPrev: true },
  ]);
  assert.deepEqual(normalizeStudy(), { id: '', name: 'Motion', seconds: DEFAULT_SECONDS, steps: [] });
});

test('when each step runs: shares of the whole, With Previous shares the window before it', () => {
  const w = timing(INSTALL);
  near(w[0].start, 0); near(w[0].end, 0.35); near(w[1].start, 0.35); near(w[1].end, 1);
  const s3 = normalizeStudy({ steps: [{ param: 'A', share: 1 }, { param: 'B', share: 1 }, { param: 'C', withPrev: true, share: 50 }, { param: 'D', share: 2 }] });
  const w3 = timing(s3);
  assert.deepEqual(w3.map((x) => [x.start, x.end]), [[0, 0.25], [0.25, 0.5], [0.25, 0.5], [0.5, 1]]);
  // a first step marked With Previous starts its own window
  const s4 = normalizeStudy({ steps: [{ param: 'A', withPrev: true, share: 1 }] });
  assert.deepEqual(timing(s4), [{ start: 0, end: 1 }]);
  assert.deepEqual(stepSeconds(INSTALL).map((v) => Math.round(v * 1000) / 1000), [1.47, 2.73]);
  assert.deepEqual(studyParams(s3), ['A', 'B', 'C', 'D']);
});

test('values along the study: still before a step, eased in its window, held after; two moves of one axis', () => {
  near(valuesAt(INSTALL, 0, ev).Insert, 0); near(valuesAt(INSTALL, 0, ev).Handle, 0);
  near(valuesAt(INSTALL, 0.175, ev).Insert, 1.75);
  near(valuesAt(INSTALL, 0.175, ev).Handle, 0, 1e-12, 'the handle waits for the bar');
  near(valuesAt(INSTALL, 0.35, ev).Insert, 3.5);
  near(valuesAt(INSTALL, 0.675, ev).Handle, 47.5);
  near(valuesAt(INSTALL, 1, ev).Handle, 95);
  near(valuesAt(INSTALL, 7, ev).Handle, 95, 1e-12, 't is held to 0..1');
  near(valuesAt(INSTALL, -1, ev).Insert, 0);
  // out and back: the second move starts where the first ended
  const back = normalizeStudy({ steps: [{ param: 'X', from: '0', to: '10', share: 1 }, { param: 'Y', from: '0', to: '5', share: 1 }, { param: 'X', from: '10', to: '0', share: 2 }] });
  near(valuesAt(back, 0.25, ev).X, 10);
  near(valuesAt(back, 0.4, ev).X, 10, 1e-12, 'held while Y moves');
  near(valuesAt(back, 0.75, ev).X, 5);
  near(valuesAt(back, 1, ev).X, 0);
  // a step whose value cannot be read is left out
  const badStep = normalizeStudy({ steps: [{ param: 'X', from: 'nope', to: '2', share: 1 }] });
  assert.deepEqual(valuesAt(badStep, 0.5, ev), {});
});

test('where the axes stand on the study, or null when moved off it by hand', () => {
  for (const t of [0, 0.1, 0.35, 0.5, 0.82, 1]) {
    const cur = valuesAt(INSTALL, t, ev);
    near(tAtValues(INSTALL, cur, ev), t, 1e-6, `t=${t}: `);
  }
  assert.equal(tAtValues(INSTALL, { Insert: 2, Handle: 40 }, ev), null, 'the handle swung before the bar was in');
  assert.equal(tAtValues(INSTALL, { Insert: 1 }, ev), null, 'an axis missing');
  assert.equal(tAtValues(normalizeStudy({ steps: [] }), {}, ev), null);
  // a study that comes back to where it began stands at its start (Play then runs all of it); a place it passes twice
  // reads as the first time it gets there
  const back = normalizeStudy({ steps: [{ param: 'X', from: '0', to: '10', share: 1 }, { param: 'X', from: '10', to: '0', share: 1 }] });
  near(tAtValues(back, { X: 0 }, ev), 0);
  near(tAtValues(back, { X: 5 }, ev), 0.25, 1e-6);
});

test('what keeps a study from running: a missing or following axis, an empty or bad value, a value that moves with it, one axis twice at once', () => {
  const doc = new Doc();
  doc.setUserParam('Insert', '0 in');
  doc.setUserParam('Handle', '0 deg', 'angle');
  doc.setUserParam('SA', 'Handle / 95 * 1.3', 'length');
  doc.setUserParam('Spread', '2 in');
  const ctx = {
    params: new Set(Object.keys(doc.data.params)),
    drivenOf: (n) => (references(doc.data.params[n].expr).length ? doc.data.params[n].expr : null),
    ev: (e, n) => doc.evalExpr(e, doc.data.params[n]?.kind || 'length'),
    movedBy: (e, names) => {
      const refs = references(e);
      for (const n of names) if (refs.includes(n) || refs.some((r) => doc.dependents(n).has(r))) return n;
      return null;
    },
  };
  assert.deepEqual(studyProblems(INSTALL, ctx), []);
  const texts = (s) => studyProblems(normalizeStudy(s), ctx).map((p) => `${p.step}:${p.field}:${p.text}`);
  assert.deepEqual(texts({ steps: [] }), ['null:null:Add at least one step']);
  assert.deepEqual(texts({ steps: [{ param: 'Nope', from: '0', to: '1' }] }), ['0:param:Step 1: there is no axis or parameter named "Nope"']);
  assert.match(texts({ steps: [{ param: 'SA', from: '0 in', to: '1 in' }] })[0], /^0:param:Step 1: SA follows other parameters \(SA = Handle \/ 95 \* 1.3\)/);
  assert.deepEqual(texts({ steps: [{ param: 'Insert', from: '', to: '1 in' }] }), ['0:from:Step 1: From is empty']);
  assert.match(texts({ steps: [{ param: 'Insert', from: '0 in', to: '3 in +' }] })[0], /^0:to:Step 1: To "3 in \+"/);
  assert.match(texts({ steps: [{ param: 'Handle', from: '0 deg', to: '4 in' }] })[0], /^0:to:/, 'an angle axis given a length');
  // a value that follows what the study moves would chase its own tail; one the study does not move is fine
  assert.match(texts({ steps: [{ param: 'Handle', from: '0 deg', to: '95 deg' }, { param: 'Insert', from: '0 in', to: 'SA * 2' }] })[0], /^1:to:Step 2: To "SA \* 2" follows Handle/);
  assert.deepEqual(texts({ steps: [{ param: 'Insert', from: '0 in', to: 'Spread * 2' }] }), []);
  // one axis in two steps at the same time
  assert.deepEqual(texts({ steps: [{ param: 'Insert', from: '0 in', to: '1 in' }, { param: 'Insert', from: '1 in', to: '2 in', withPrev: true }] }),
    ['1:param:Step 2: Insert is already moving in step 1 at that time']);
  assert.deepEqual(texts({ steps: [{ param: 'Insert', from: '0 in', to: '1 in' }, { param: 'Insert', from: '1 in', to: '2 in' }] }), [], 'one after the other is fine');
  // a machine axis goes no further than its travel (Insert 0 to 4 in); a parameter without travel has no such end
  const withTravel = { ...ctx, travelOf: (n) => (n === 'Insert' ? { min: 0, max: 4, name: 'Insert' } : null), fmt: (v) => `${v} in` };
  const t2 = (st) => studyProblems(normalizeStudy(st), withTravel).map((p) => `${p.step}:${p.field}:${p.text}`);
  assert.deepEqual(t2({ steps: [{ param: 'Insert', from: '0 in', to: '10 in' }] }), ["0:to:Step 1: To (10 in) is past Insert's travel (0 in to 4 in)"]);
  assert.deepEqual(t2({ steps: [{ param: 'Insert', from: '-1 in', to: '4 in' }] }), ["0:from:Step 1: From (-1 in) is past Insert's travel (0 in to 4 in)"]);
  assert.deepEqual(t2({ steps: [{ param: 'Insert', from: '0 in', to: '4 in' }, { param: 'Spread', from: '0 in', to: '40 in' }] }), [], 'to the end of travel; no travel, no end');
});

test('each from / to is read once (a play asks thousands of times); an error stays an error', () => {
  let n = 0;
  const f = cachedEval((e) => { n++; return ev(e); });
  for (let i = 0; i < 100; i++) valuesAt(INSTALL, i / 100, f);
  assert.equal(n, 4);
  const g = cachedEval(() => { throw new Error('bad'); });
  assert.throws(() => g('x', 'P'), /bad/);
  assert.throws(() => g('x', 'P'), /bad/);
});

test('Play eases from where it starts to the end', () => {
  near(playT(0, 0), 0); near(playT(0, 1), 1); near(playT(0, 0.5), 0.5);
  near(playT(0.4, 0), 0.4); near(playT(0.4, 1), 1);
  assert.ok(playT(0, 0.1) < 0.1, 'gentle start');
  assert.ok(playT(0, 0.9) > 0.9, 'gentle stop');
  near(playT(0, 2), 1);
});

test('a renamed axis is followed by the studies that move it and the values that name it', () => {
  const doc = new Doc();
  doc.setUserParam('H', '0 deg', 'angle');
  doc.setUserParam('Reach', '3 in');
  doc.data.motions = [{ id: 'm', name: 'Go', seconds: 2, steps: [{ param: 'H', from: '0 deg', to: '90 deg', share: 1 }, { param: 'X', from: 'Reach', to: 'Reach * 2', share: 1 }] }];
  doc.renameParam('H', 'Handle');
  doc.renameParam('Reach', 'Stroke');
  assert.equal(doc.data.motions[0].steps[0].param, 'Handle');
  assert.equal(doc.data.motions[0].steps[1].from, 'Stroke');
  assert.equal(doc.data.motions[0].steps[1].to, 'Stroke * 2');
});

test('crash findings: runs of places where moving parts overlap; touching and still overlaps are not crashes', () => {
  const at = [1, 2, 3];
  const places = [0, 0.25, 0.5, 0.75, 1].map((t) => ({ t, hits: [] }));
  // the handle (h) runs into the post (p) from 25 % to 50 %, worst at 50 %, and again at the end
  places[1].hits.push({ a: 'p', b: 'h', volume: 0.05, at, moving: true });
  places[2].hits.push({ a: 'p', b: 'h', volume: 0.18, at: [4, 5, 6], moving: true });
  places[4].hits.push({ a: 'p', b: 'h', volume: 0.01, at, moving: true });
  // two plates welded overlapped: they never move against each other
  for (const p of places) p.hits.push({ a: 'w1', b: 'w2', volume: 0.3, at, moving: false });
  // a pair that overlapped at the start and then moved apart: the start counts (it moves)
  places[0].hits.push({ a: 's', b: 'q', volume: 0.02, at, moving: false });
  const moved = new Set(['p|h', 's|q']);
  const movers = new Set(['h', 's']);
  const f = crashFindings(places, moved, movers);
  assert.equal(f.crashes.length, 3);
  const [c0, c1, c2] = f.crashes;
  assert.deepEqual([c0.a, c0.b, c0.from, c0.to, c0.places], ['s', 'q', 0, 0, 1]);
  assert.deepEqual([c1.a, c1.b, c1.from, c1.to, c1.places], ['h', 'p', 0.25, 0.5, 2], 'the part that moves named first');
  assert.equal(c1.worst.t, 0.5);
  assert.equal(c1.worst.volume, 0.18);
  assert.deepEqual(c1.worst.at, [4, 5, 6]);
  assert.deepEqual([c2.from, c2.to], [1, 1]);
  assert.deepEqual(f.still, [{ a: 'w1', b: 'w2', volume: 0.3, at }]);
  assert.deepEqual(crashFindings([], new Set()), { crashes: [], still: [] });
});

test('parameters are found by their own names only: "constructor", "__proto__" and the like are no parameter', () => {
  const doc = new Doc();
  for (const n of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) {
    assert.equal(doc.param(n), null, n);
    const t = doc.tryParamExpr(n, '1 in');
    assert.equal(t.ok, false);
    assert.throws(() => doc.setParamExpr(n, '1 in'), /Unknown parameter/);
    doc.deleteParam(n);
  }
  // nothing was written onto every object
  assert.equal(({}).expr, undefined);
  assert.equal(Object.hasOwn(Object.prototype, 'expr'), false);
  assert.equal(typeof Object.prototype.constructor, 'function');
  // a user parameter may still be called "constructor" (a valid name): it is its own
  doc.setUserParam('constructor', '2 in');
  assert.equal(doc.param('constructor').expr, '2 in');
  assert.equal(doc.evalParams().get('constructor').value, 2);
  doc.renameParam('constructor', 'Width');
  assert.equal(doc.param('constructor'), null);
  assert.equal(doc.param('Width').expr, '2 in');
  // "__proto__" cannot be a parameter: a plain object cannot keep it as its own (storing it changed the object itself)
  assert.equal(isValidParamName('__proto__'), false);
  assert.throws(() => doc.setUserParam('__proto__', '3 in'), /not a valid parameter name/);
  assert.equal(Object.getPrototypeOf(doc.data.params), Object.prototype);
  assert.deepEqual(Object.keys(doc.data.params), ['Width']);
  // an expression that names a member every object has finds no parameter by that name
  doc.setUserParam('Depth', 'toString * 2');
  assert.match(doc.evalParams().get('Depth').error, /Unknown parameter "toString"/);
  doc.setUserParam('Depth', 'Width * 2');
  assert.equal(doc.evalParams().get('Depth').value, 4);
});
