// The guided step bar of AlmostTakeoff's review page (round 136): the path from opening a drawing set to sending it on, in
// four steps - 1 Open set, 2 Check rows (n left), 3 Pick sheets, 4 Send to (3D Takeoff in AlmostCAD / Auto Shop Drawing).
// This file is the bar's logic only (pure: Node-testable; the page draws it, app.js): which step is current, the counts,
// which steps are done, what each button says and whether it can be pressed.
//
// A step lights up when the one before is done: its state is 'done' (its work is finished), 'current' (the first one not
// done: the one to do now) or 'waiting' (an earlier step is not done yet). The bar never blocks: a waiting step's button
// still works as long as what it needs exists (a set is open; a sheet is picked), and step 4 with rows left to check
// says so ("Send anyway: 12 rows still to check"). Step 2 with none left is a done step, not a dead button: pressing it says
// nothing is left.

/** The step ids, in order (the commands are named step-<id>). */
export const STEP_IDS = ['open', 'check', 'pick', 'send'];

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/**
 * The sheets (sheetChoices) with the ones picked. `picks` is what the review kept - the first plan view of each picked
 * sheet - or null when none was chosen yet: then every sheet the reader found is picked. -> the choices, each with `picked`
 */
export function withPicks(choices, picks) {
  const set = Array.isArray(picks) ? new Set(picks) : null;
  return (choices || []).map((c) => ({ ...c, picked: set ? set.has(c.plans[0]) : true }));
}

/**
 * The bar's state.
 * in: { hasSet, reading (words while the set is being read, else ''), setName, toCheck (rows still to check), sheets (withPicks),
 *       desktop (AlmostCAD takes the send), busy (a task holds the page) }
 * out: { current: 'open' | 'check' | 'pick' | 'send', toCheck, picked, found, sendAnyway, steps: [{ id, n, label, state,
 *        enabled, note, why }] }
 */
export function stepState({ hasSet = false, reading = '', setName = '', toCheck = 0, sheets = [], desktop = true, busy = false } = {}) {
  const found = sheets.length;
  const picked = sheets.filter((s) => s.picked).length;
  const opened = !!hasSet && !reading;
  const checked = opened && toCheck === 0;
  // a step is done when its work is and every step before it is: a step lights up when the one before is done
  const own = { open: opened, check: checked, pick: opened && picked > 0, send: false };
  const done = {};
  let before = true;
  for (const id of STEP_IDS) { before = before && own[id]; done[id] = before; }
  // the current step is the first one not done (step 4 is never "done": it is what the path is for)
  const current = STEP_IDS.find((id) => !done[id]) || 'send';
  const state = (id) => (done[id] ? 'done' : id === current ? 'current' : 'waiting');
  const sendAnyway = opened && toCheck > 0;

  const steps = [];
  steps.push({
    id: 'open', n: 1, label: 'Open Set', state: state('open'), enabled: !busy,
    note: reading ? reading : hasSet ? setName : 'No set open', why: busy ? 'AlmostTakeoff is busy' : '',
  });
  steps.push({
    id: 'check', n: 2, label: toCheck ? `Check Rows (${toCheck} left)` : 'Check Rows', state: state('check'), enabled: opened && !busy, // (none left: pressing it says so)
    note: !opened ? 'Open a set first' : toCheck ? 'Next one to check' : 'All checked',
    why: !opened ? 'Open a drawing set first' : busy ? 'AlmostTakeoff is busy' : '',
  });
  steps.push({
    id: 'pick', n: 3, label: 'Pick Sheets', state: state('pick'), enabled: opened && found > 0 && !busy,
    note: !opened ? 'Open a set first' : !found ? 'No plan view was read' : `${picked} of ${plural(found, 'sheet')}`,
    why: !opened ? 'Open a drawing set first' : !found ? 'No plan view was read in this set' : busy ? 'AlmostTakeoff is busy' : '',
  });
  const canSend = opened && picked > 0 && !busy;
  const sendWhy = !opened ? 'Open a drawing set first' : !found ? 'No plan view was read in this set' : !picked ? 'Pick at least one sheet first' : busy ? 'AlmostTakeoff is busy' : '';
  steps.push({
    id: 'send', n: 4, label: 'Send to', state: state('send'), enabled: canSend && !!desktop,
    note: !canSend || !desktop ? (!desktop ? 'Needs the AlmostCAD desktop app or the web suite' : sendWhy) : sendAnyway ? `Send anyway: ${plural(toCheck, 'row')} still to check` : '',
    why: !desktop ? 'Sending to AlmostCAD needs the AlmostCAD desktop app or the web suite' : sendWhy,
  });
  // a step that cannot be pressed says why in its note (the button's description)
  for (const x of steps) if (!x.enabled && x.why && !(x.id === 'open' && reading)) x.note = x.why;
  return { current, toCheck, picked, found, sendAnyway, steps };
}

/** The words of "n rows are still to check" for a send's toast and the AI's note. */
export function leftWords(toCheck) {
  return toCheck > 0 ? `${plural(toCheck, 'row')} still to check, sent as not yet checked` : '';
}
