// The step bar of AlmostTakeoff's review page (round 136, src/jdtakeoff/ui/steps.js): which step is current, the counts, which
// steps are done, what each can do - and that the sheets picked are kept with the review.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stepState, withPicks, leftWords, STEP_IDS } from '../src/jdtakeoff/ui/steps.js';
import { cleanReview, newReview, remapPlanItems } from '../src/jdtakeoff/ui/model.js';

const sheets = (...picked) => picked.map((p, i) => ({ i, plans: [i * 2], sheet: `M-10${i + 1}`, label: `M-10${i + 1}`, picked: p }));
const by = (st, id) => st.steps.find((x) => x.id === id);

test('with no set open, step 1 is current and nothing else can be pressed', () => {
  const st = stepState({});
  assert.deepEqual(st.steps.map((x) => x.id), STEP_IDS);
  assert.equal(st.current, 'open');
  assert.equal(by(st, 'open').state, 'current');
  assert.equal(by(st, 'open').enabled, true);
  for (const id of ['check', 'pick', 'send']) { assert.equal(by(st, id).state, 'waiting'); assert.equal(by(st, id).enabled, false); assert.ok(by(st, id).why); }
});

test('while the set is read step 1 shows the reading and is not done', () => {
  const st = stepState({ hasSet: true, reading: 'Reading sheet 3 of 9', setName: 'Sample Set.pdf', toCheck: 5, sheets: sheets(true) });
  assert.equal(st.current, 'open');
  assert.match(by(st, 'open').note, /Reading sheet 3 of 9/);
  assert.equal(by(st, 'check').enabled, false); // nothing but the set is held while it reads
  assert.equal(by(st, 'send').enabled, false);
});

test('an open set: step 2 counts the rows left and is the current step', () => {
  const st = stepState({ hasSet: true, setName: 'Sample Set.pdf', toCheck: 12, sheets: sheets(true, true) });
  assert.equal(by(st, 'open').state, 'done');
  assert.equal(by(st, 'open').note, 'Sample Set.pdf');
  assert.equal(st.current, 'check');
  assert.equal(by(st, 'check').label, 'Check Rows (12 left)');
  assert.equal(by(st, 'check').enabled, true);
  assert.equal(by(st, 'pick').state, 'waiting');
  assert.equal(st.toCheck, 12);
});

test('the bar never blocks: with rows left a send still works and says how many are left', () => {
  const st = stepState({ hasSet: true, toCheck: 12, sheets: sheets(true) });
  assert.equal(by(st, 'send').enabled, true);
  assert.equal(st.sendAnyway, true);
  assert.match(by(st, 'send').note, /Send anyway: 12 rows still to check/);
  assert.match(by(stepState({ hasSet: true, toCheck: 1, sheets: sheets(true) }), 'send').note, /1 row still/);
  assert.equal(by(stepState({ hasSet: true, toCheck: 0, sheets: sheets(true) }), 'send').note, '');
});

test('a send that cannot go says why in its note (read by a screen reader as the button description)', () => {
  assert.match(by(stepState({ hasSet: true, toCheck: 3, sheets: sheets(false, false) }), 'send').note, /Pick at least one sheet/);
  assert.match(by(stepState({ hasSet: false, sheets: [] }), 'send').note, /Open a drawing set first/);
});

test('step 2 is done at none left, then step 3 is current only while no sheet is picked', () => {
  let st = stepState({ hasSet: true, toCheck: 0, sheets: sheets(true, false) });
  assert.equal(by(st, 'check').state, 'done');
  assert.equal(by(st, 'check').label, 'Check Rows');
  assert.equal(by(st, 'check').enabled, true); // a done step the person can still press: it says nothing is left
  assert.equal(by(st, 'check').why, '');
  assert.equal(by(st, 'pick').state, 'done');
  assert.equal(st.current, 'send');
  assert.equal(by(st, 'pick').note, '1 of 2 sheets');
  st = stepState({ hasSet: true, toCheck: 0, sheets: sheets(false, false) });
  assert.equal(st.current, 'pick');
  assert.equal(st.picked, 0);
  assert.equal(by(st, 'send').enabled, false);
  assert.match(by(st, 'send').why, /Pick at least one sheet/);
});

test('a set with no plan view read: nothing to pick or send, said why', () => {
  const st = stepState({ hasSet: true, toCheck: 0, sheets: [] });
  assert.equal(by(st, 'pick').enabled, false);
  assert.equal(by(st, 'pick').state, 'current'); // the step to do, with nothing to pick: it says why
  assert.match(by(st, 'pick').why, /No plan view/);
  assert.equal(by(st, 'send').enabled, false);
});

test('a task holding the page holds every button; a step later than the current one is lit by the one before it', () => {
  const st = stepState({ hasSet: true, toCheck: 0, sheets: sheets(true), busy: true });
  for (const s of st.steps) assert.equal(s.enabled, false);
  const ok = stepState({ hasSet: true, toCheck: 0, sheets: sheets(true) });
  // each step is done before the next one is current
  const order = ok.steps.map((x) => x.state);
  assert.deepEqual(order, ['done', 'done', 'done', 'current']);
});

test('withPicks: none kept picks every sheet; kept picks only those', () => {
  const ch = [{ plans: [0] }, { plans: [3, 4] }, { plans: [6] }];
  assert.deepEqual(withPicks(ch, null).map((c) => c.picked), [true, true, true]);
  assert.deepEqual(withPicks(ch, [3]).map((c) => c.picked), [false, true, false]);
  assert.deepEqual(withPicks(ch, []).map((c) => c.picked), [false, false, false]);
});

test('leftWords', () => {
  assert.equal(leftWords(0), '');
  assert.match(leftWords(3), /3 rows still to check/);
});

test('the sheets picked are kept with the review and follow their plan views when those move', () => {
  const r = cleanReview({ ...newReview('1.0'), sendPicks: [2, 2, -1, 'x', 5] }, '1.0');
  assert.deepEqual(r.sendPicks, [2, 5]);
  assert.equal(cleanReview(newReview('1.0'), '1.0').sendPicks, undefined);
  const plan = (page, title) => ({ page, view: { title }, region: [0, 0] });
  const before = [plan(1, 'A'), plan(2, 'B'), plan(3, 'C')];
  const moved = remapPlanItems({ ...newReview('1.0'), sendPicks: [1, 2] }, before, [plan(3, 'C'), plan(2, 'B')]);
  assert.deepEqual(moved.sendPicks, [1, 0]);
  // every pick lost with its plan view: every sheet again
  assert.equal(remapPlanItems({ ...newReview('1.0'), sendPicks: [0] }, before, [plan(9, 'Z')]).sendPicks, undefined);
});

test('a busy page says so in each pressed-out step note', () => {
  const st = stepState({ hasSet: true, toCheck: 2, sheets: sheets(true), busy: true });
  for (const x of st.steps) assert.match(x.note, /busy/);
});
