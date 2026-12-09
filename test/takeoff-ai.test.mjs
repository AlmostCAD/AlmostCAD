import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, loaded, CONNECT, clone, host, read } from './fixtures/takeoff-headless.mjs';

test('the headless workspace loads a takeoff and answers its pieces', async () => {
  const { api } = await loaded();
  const p = await api({ action: 'pieces', item: 'run:M' });
  assert.ok(p.pieces.length > 2);
});

// ───────────────────────────── trap 1: replace ─────────────────────────────

test('replace is an op: a tap made a tee, and the tee made a tap again', async () => {
  const { api, w, refusal } = await loaded();
  assert.equal(w.job.runs.find((r) => r.id === 'B').start.k, 'tap');
  const a = await api({ action: 'edit', op: 'replace', pieces: [{ run: 'B', kind: 'collar', which: 'start' }], type: 'tee' });
  assert.deepEqual(a.made, ['Mb']);
  assert.equal(w.job.runs.find((r) => r.id === 'B').start.k, 'tee');
  // the tee's piece is on the main now; the other way
  const b = await api({ action: 'edit', op: 'replace', pieces: [{ run: 'M', kind: 'tee', which: 'end' }], type: 'tap' });
  assert.deepEqual(b.gone, ['Mb']);
  assert.equal(w.job.runs.find((r) => r.id === 'B').start.k, 'tap');
  // wrong way round: each says what it is
  assert.match(await refusal({ action: 'edit', op: 'replace', pieces: [{ run: 'B', kind: 'collar', which: 'start' }], type: 'tap' }), /is a tap already \(type "tee"/);
  assert.match(await refusal({ action: 'edit', op: 'replace', pieces: [{ run: 'M', kind: 'cap', which: 'start' }], type: 'tee' }), /is not a tap/);
  assert.match(await refusal({ action: 'edit', op: 'replace', pieces: [{ run: 'B', kind: 'collar', which: 'start' }], type: 'wye' }), /type: "tee".*"tap"/);
});

// ───────────────────────────── trap 9, 11, 12, 13 ─────────────────────────────

test('side is left or right and nothing else', async () => {
  const { api, refusal } = await loaded();
  const tee = (side) => ({ action: 'edit', op: 'tee', pieces: [{ run: 'M', kind: 'straight', seg: 0 }], point: [50, 0], size: '8x8', ...(side ? { side } : {}) });
  assert.equal(await refusal(tee('up')), 'side: left or right (looking along the run from its start)');
  assert.equal(await refusal(tee('Left!')), 'side: left or right (looking along the run from its start)');
  const r = await api(tee('right'));
  assert.equal(r.ok, true);
});

test('scope needs its value: "" clears, a missing one is refused', async () => {
  const { api, refusal, w } = await loaded();
  const piece = [{ run: 'M', kind: 'line' }];
  assert.equal(await refusal({ action: 'edit', op: 'scope', pieces: piece, key: 'floor' }), 'scope: give value (the tag\'s words, or "" to clear it)');
  await api({ action: 'edit', op: 'scope', pieces: piece, key: 'floor', value: 'Level 2' });
  assert.equal(w.job.runs.find((r) => r.id === 'M').scope.floor, 'Level 2');
  await api({ action: 'edit', op: 'scope', pieces: piece, key: 'floor', value: '' });
  assert.ok(!w.job.runs.find((r) => r.id === 'M').scope?.floor);
});

test('fitting_value refuses a key the fitting does not have, with or without fit.', async () => {
  const { api, refusal } = await loaded();
  const cap = [{ run: 'M', kind: 'cap', which: 'start' }];
  assert.equal(await refusal({ action: 'edit', op: 'fitting_value', pieces: cap, key: 'fit.hole_dia', value: 6 }), 'Pick its fitting first');
  await api({ action: 'edit', op: 'fitting', pieces: cap, type: 'cap_with_hole' });
  for (const key of ['fit.no_such_value', 'no_such_value']) {
    const m = await refusal({ action: 'edit', op: 'fitting_value', pieces: cap, key, value: 3 });
    assert.match(m, /not one of this cap_with_hole's values \(fit\.hole_dia, fit\.collar, fit\.hole_shape\)/);
  }
  // its own values go in, with the prefix or without
  await api({ action: 'edit', op: 'fitting_value', pieces: cap, key: 'hole_dia', value: 6 });
  const p = await api({ action: 'pieces', item: 'run:M' });
  assert.equal(p.pieces.find((x) => x.kind === 'cap').fitting_values.find((v) => v.key === 'fit.hole_dia').value, 6);
  // params of the fitting are held to the same list
  assert.match(await refusal({ action: 'edit', op: 'fitting', pieces: cap, type: 'cap_with_hole', params: { 'fit.bogus': 1 } }), /fit\.bogus is not cap_with_hole's own values/);
});

// ───────────────────────────── trap 21: files ─────────────────────────────

test('a bad file path is a plain sentence, not a system error', async () => {
  const { api, refusal } = await loaded();
  assert.equal(await refusal({ action: 'load', path: 'job.json' }), 'path: give the full path of a takeoff .json on this PC (C:\\...\\job.json); "job.json" is not a full path');
  assert.equal(await refusal({ action: 'save' }), 'path: give the full path of the takeoff .json to write on this PC (C:\\...\\job.json)');
  assert.match(await refusal({ action: 'sheet', path: 'M-101.pdf' }), /^path: give the full path of the sheet \.pdf on this PC/);
  host.openPath = async (p) => { throw new Error(`ENOENT: no such file or directory, open '${p}'`); };
  assert.equal(await refusal({ action: 'load', path: 'C:\\jobs\\missing.json' }), 'No file at C:\\jobs\\missing.json');
  host.writeFile = async () => { throw new Error('ENOENT: no such file or directory, open'); };
  assert.match(await refusal({ action: 'save', path: 'C:\\nope\\a.json' }), /^The folder for C:\\nope\\a\.json does not exist/);
  host.writeFile = async () => { throw new Error('already exists (overwrite replaces it)'); };
  assert.equal(await refusal({ action: 'save', path: 'C:\\a.json' }), 'already exists (overwrite replaces it)');
});

// ───────────────────────────── trap 2: what is read so far ─────────────────────────────

test('load and state say how many items are read, and that problems and pieces cover only those', async () => {
  const { api, w, refusal } = setup();
  const r = await api({ action: 'load', takeoff: clone(CONNECT) });   // plays by default: the first item is read
  assert.equal(r.takeoff.read, 1);
  assert.ok(r.takeoff.items > 1);
  assert.match(r.read_note, new RegExp(`^1 of ${r.takeoff.items} items are read \\(it is playing`));
  assert.match(r.read_note, /problems and pieces cover only those\. \{"action": "all"\} reads the rest now\.$/);
  const st = await api({ action: 'state' });
  assert.match(st.read_note, /of \d+ items are read/);
  // problems while it reads: not complete, with the note
  const p = await api({ action: 'problems' });
  assert.equal(p.complete, false);
  assert.equal(p.note, st.read_note);
  assert.equal(p.read, 1);
  // pieces and edit of an item that is not read yet
  const second = w.order[w.order.length - 1];
  assert.equal(await refusal({ action: 'pieces', item: second }), `${second} is not read yet (1 of ${w.total} read): call {"action": "all"} to read everything, or {"action": "step"} to read the next item`);
  const run2 = w.order.find((k, i) => i > 0 && k.startsWith('run:'));
  assert.match(await refusal({ action: 'edit', op: 'delete', pieces: [{ run: run2.slice(4), kind: 'line' }] }), new RegExp(`^pieces\\[0\\]: ${run2} is not read yet \\(1 of ${w.total} read\\)`));
  assert.match(await refusal({ action: 'pieces', item: 'run:NOPE' }), /^run:NOPE is not in the takeoff \(its items: /);
  // everything read: complete, no note
  await api({ action: 'all' });
  const done = await api({ action: 'problems' });
  assert.equal(done.complete, true);
  assert.equal(done.note, undefined);
  assert.equal((await api({ action: 'state' })).read_note, undefined);
});

// ───────────────────────────── trap 19: pieces answers ─────────────────────────────

test('pieces counts the fitting choices and lists them only when asked', async () => {
  const { api } = await loaded();
  const small = await api({ action: 'pieces', item: 'run:M' });
  const cap = small.pieces.find((x) => x.kind === 'cap');
  assert.equal(cap.fitting_choices, undefined);
  assert.equal(cap.fitting_choice_count, 17);
  const big = await api({ action: 'pieces', item: 'run:M', choices: true });
  assert.equal(big.pieces.find((x) => x.kind === 'cap').fitting_choices.length, 17);
  assert.ok(JSON.stringify(small).length < JSON.stringify(big).length - 300, 'the 17 names of each cap are not in the short answer');
});

// ───────────────────────────── trap 18: the sheet under a new takeoff ─────────────────────────────

test('a new takeoff drops the old takeoff\'s sheet unless it names the same one', async () => {
  const { api, w } = setup();
  host.readPdfFile = async (p) => ({ bytes: new Uint8Array(4), name: p.split(/[\\/]/).pop(), path: p });
  // a sheet opened first stays under the first takeoff (by hand as by AI)
  await api({ action: 'sheet', path: 'C:\\jobs\\M-101.pdf', page: 1, scale: '1/8" = 1\'-0"' });
  const a = await api({ action: 'load', takeoff: clone(CONNECT), play: false });
  assert.equal(a.sheet?.file, 'M-101.pdf');
  assert.equal(a.sheet_note, undefined);
  // another takeoff that names no sheet: the old one goes, and it says so
  const b = await api({ action: 'load', takeoff: clone(CONNECT), play: false });
  assert.equal(b.sheet, null);
  assert.match(b.sheet_note, /^the sheet that was under the takeoff before is taken out/);
  assert.equal(w.data.sheet, undefined);
  // one that names the same sheet keeps it
  await api({ action: 'sheet', path: 'C:\\jobs\\M-101.pdf', page: 1, scale: '1/8" = 1\'-0"' });
  const same = { ...clone(CONNECT), sheet: { name: 'M-101', file: 'M-101.pdf', page: 1 } };
  const c = await api({ action: 'load', takeoff: same, play: false });
  assert.equal(c.sheet?.file, 'M-101.pdf');
  assert.equal(c.sheet_note, undefined);
  // and one that names another drops it
  const other = { ...clone(CONNECT), sheet: { name: 'M-102', file: 'M-102.pdf', page: 1 } };
  const d = await api({ action: 'load', takeoff: other, play: false });
  assert.equal(d.sheet, null);
  assert.match(d.sheet_note, /taken out/);
});

// ───────────────────────────── an old CUI flag ─────────────────────────────

test('a takeoff that still carries an old CUI flag simply opens', async () => {
  const { api, w } = setup();
  const a = await api({ action: 'load', takeoff: { ...clone(CONNECT), cui: true }, play: false });
  assert.ok(a.takeoff.items > 1);
  assert.ok(w.job, 'the takeoff is open');
});

// ───────────────────────────── trap 4, 5: refs ─────────────────────────────

test('an edit says which lines have new pieces; a ref that went stale says so and how to get the new ones', async () => {
  const { api, refusal } = await loaded();
  const split = await api({ action: 'edit', op: 'split', pieces: [{ run: 'M', kind: 'straight', seg: 0 }], point: [60, 0] });
  assert.deepEqual(split.pieces_changed, ['M']);
  // the elbow that was vtx 1 is vtx 2 now
  assert.equal(await refusal({ action: 'edit', op: 'angle', pieces: [{ run: 'M', kind: 'elbow', vtx: 1 }], value: 45 }),
    'pieces[0]: no such piece on M: its pieces changed with an earlier edit; {"action": "pieces", "item": "run:M"} lists them now');
  // after the list is read again the stale mark is gone: a ref that was never one says that instead
  await api({ action: 'pieces', item: 'run:M' });
  assert.equal(await refusal({ action: 'edit', op: 'angle', pieces: [{ run: 'M', kind: 'elbow', vtx: 1 }], value: 45 }),
    'pieces[0]: no such piece on M ({"action": "pieces", "item": "run:M"} lists the ones it has)');
  // an edit that keeps the pieces (the whole line's size) names no line
  assert.equal((await api({ action: 'edit', op: 'size', pieces: [{ run: 'B', kind: 'line' }], size: '9x7' })).pieces_changed, undefined);
});

test('a cap ref on an open end says the end is open and gives the edit that caps it', async () => {
  const { api, refusal, w } = await loaded();
  const m = await refusal({ action: 'edit', op: 'fitting', pieces: [{ run: 'R', kind: 'cap', which: 'end' }], type: 'end_cap' });
  assert.equal(m, 'pieces[0]: no such piece on R: its end is open, so it has no cap piece. To cap it: {"action": "edit", "op": "end", "pieces": [{"run": "R", "kind": "line"}], "which": "end", "type": "cap"}');
  // the call it gives works, and the end made says so
  const r = await api({ action: 'edit', op: 'end', pieces: [{ run: 'R', kind: 'line' }], which: 'end', type: 'cap' });
  assert.deepEqual(r.changed, ['R\'s end is a cap now (it was open)']);
  assert.equal(w.job.runs.find((x) => x.id === 'R').end.k, 'cap');
  assert.match(await refusal({ action: 'edit', op: 'fitting', pieces: [{ run: 'B', kind: 'collar', which: 'end' }], type: 'x' }), /its end is a cap, not a tap, so it has no collar piece/);
});

// ───────────────────────────── trap 6, 7: connect turns the last leg ─────────────────────────────

test('connect says which line turned, by how many degrees, and where its end is now', async () => {
  const { api } = await loaded();
  const r = await api({ action: 'edit', op: 'connect', pieces: [{ run: 'R', kind: 'line' }], which: 'end', to: { run: 'M', point: [100, 4] } });
  assert.equal(r.moved.length, 1);
  const m = r.moved[0];
  assert.equal(m.run, 'R');
  assert.equal(m.turned_round, true);   // R starts at the tap now
  assert.ok(m.turned_deg < -20 && m.turned_deg > -40, `turned ${m.turned_deg}`);
  assert.deepEqual(m.new_end_in, [100, 0]);
  assert.deepEqual(m.from_end_in, [-24, 120]);
  assert.deepEqual(r.landed, { run: 'M', seg: 0, point_in: [100, 0], off_in: 4 });
  assert.deepEqual(r.changed, ['R\'s start is tapped on M now (it was open)']);
});

test('connect to a diffuser says the end that grew a leg to it and what feeds the diffuser now', async () => {
  const { api } = await loaded();
  const r = await api({ action: 'edit', op: 'connect', pieces: [{ run: 'X', kind: 'line' }], which: 'end', to: { terminal: 'D1' } });
  assert.deepEqual(r.moved.map((m) => [m.run, m.end, m.leg]), [['X', 'end', 'added']]);
  assert.ok(r.changed.includes("X's end is a drop to D1 now (it was a cap)"));
  assert.ok(r.changed.includes('D1 is fed by no duct now'));
});

// ───────────────────────────── trap 8: points land on the duct ─────────────────────────────

test('a point is taken onto the duct and the answer says where it landed; one too far off is refused in inches', async () => {
  const { api, refusal } = await loaded();
  const tee = (point) => ({ action: 'edit', op: 'tee', pieces: [{ run: 'M', kind: 'straight', seg: 0 }], point, side: 'left', size: '6x6' });
  assert.match(await refusal(tee([50, 20])), /^point: \[50, 20\] is 20 inches off M's straight \(it runs from \[0, 0\] to \[240, 0\], in inches\): a point can be at most half its width plus 6 inches \(16\) off it/);
  assert.match(await refusal(tee([50, 20])), /the takeoff JSON's plan points are feet$/);
  const ok = await api(tee([50, 5]));
  assert.deepEqual(ok.landed, { run: 'M', seg: 0, point_in: [50, 0], off_in: 5 });
  assert.equal(ok.made.length, 1);
  // the same for the other ops that take a point on a straight, and for a flex's
  assert.match(await refusal({ action: 'edit', op: 'split', pieces: [{ run: 'X', kind: 'straight', seg: 0 }], point: [60, 300] }), /inches off X's straight/);
  assert.match(await refusal({ action: 'edit', op: 'flex', pieces: [{ terminal: 'D2', part: 'device' }], to: { run: 'M', point: [10, 200] } }), /^to\.point: \[10, 200\] is 200 inches off M's straight/);
});

test('errors that are about a point or a length name inches', async () => {
  const { api, refusal } = await loaded();
  assert.match(await refusal({ action: 'edit', op: 'split', pieces: [{ run: 'M', kind: 'straight', seg: 0 }], point: [3, 0] }), /^Too close to the end of the straight to split there: the point is 3" \(inches\) from its start and 237" from its end, and it needs 6" from each end \(the straight is 240" long\)/);
  assert.equal(await refusal({ action: 'edit', op: 'length', pieces: [{ run: 'M', kind: 'straight', seg: 0 }], value: 'long' }), 'value (the length, a number in inches): a number');
  assert.equal(await refusal({ action: 'edit', op: 'move', pieces: [{ run: 'M', kind: 'line' }], distance: [10, 0] }), 'distance: [dx, dy, dz] in inches');
  assert.equal(await refusal({ action: 'edit', op: 'split', pieces: [{ run: 'M', kind: 'straight', seg: 0 }], point: 30 }), 'point: [x, y] in inches');
  assert.match(await refusal({ action: 'edit', op: 'connect', pieces: [{ run: 'R', kind: 'line' }], which: 'end', to: { run: 'M' } }), /to\.point \[x, y\] in inches/);
});

// ───────────────────────────── trap 10: the system renames the line ─────────────────────────────

test('system says which lines were renamed; a refusal names the lines the AI wrote and why', async () => {
  const heights = read('./takeoff-heights.json');
  const { api, refusal } = await loaded(heights);
  const r = await api({ action: 'edit', op: 'system', pieces: [{ run: 'RA-1', kind: 'line' }], system: 'EA' });
  assert.deepEqual(r.renamed, { 'RA-1': 'EA-1' });
  assert.match(await refusal({ action: 'edit', op: 'size', pieces: [{ run: 'RA-1', kind: 'line' }], size: '8x8' }), /RA-1 is called EA-1 now \(an earlier edit changed its system\)/);
  // SA-B taps SA-M: returning the branch alone breaks the takeoff - in the names that were written
  const m = await refusal({ action: 'edit', op: 'system', pieces: [{ run: 'SA-B', kind: 'line' }], system: 'RA' });
  assert.equal(m, 'system: SA-B (it would be called RA-B as Return) is Return and taps onto SA-M, which is Supply: a duct and the ducts tapped or teed on it are one system. Change them together (pieces: every line of the branch tree, one edit), or disconnect the branch first (op "disconnect")');
});

// ───────────────────────────── trap 10: heights ─────────────────────────────

test('heights takes 9\'-6" and inches, refuses words that are no height, and the same values twice is no failure', async () => {
  const { api, refusal, w } = await loaded(read('./takeoff-heights.json'));
  assert.equal(await refusal({ action: 'heights', ceiling: 'abc' }), 'ceiling: "abc" is not a height (give 9\'-6" or inches)');
  assert.equal(await refusal({ action: 'heights', structure: 'high' }), 'structure: "high" is not a height (give 9\'-6" or inches)');
  assert.match(await refusal({ action: 'heights', ceiling: 120, structure: 120 }), /^structure: has to be over the ceiling \(at least 6 inches: the ceiling is 120 inches, the structure 120 inches\)/);
  const a = await api({ action: 'heights', ceiling: "9'-0\"", structure: "13'-6\"" });
  assert.deepEqual(a.heights, { ceiling_in: 108, structure_in: 162 });
  // the same values again: nothing to change, said as it is
  const b = await api({ action: 'heights', ceiling: 108, structure: '13\'6"' });
  assert.deepEqual(b.heights, { ceiling_in: 108, structure_in: 162 });
  assert.match(b.note, /^Nothing changed: the heights are worked out already for a ceiling of 108 inches and a structure at 162 inches/);
  const c = await api({ action: 'heights', ceiling: '9.5\'' });
  assert.equal(c.heights.ceiling_in, 114);
  assert.equal(w.job.heights.ceiling, 114);
});

test('elevation takes text like 9\'-6" the way heights does', async () => {
  const { api, refusal, w } = await loaded(read('./takeoff-heights.json'));
  await api({ action: 'edit', op: 'elevation', pieces: [{ run: 'RA-1', kind: 'line' }], value: "9'-6\"", at: 'bottom' });
  const z = w.job.runs.find((r) => r.id === 'RA-1').segs[0].z;   // the middle: bottom 114 + half of 10 deep
  assert.equal(z, 119);
  assert.equal(await refusal({ action: 'edit', op: 'elevation', pieces: [{ run: 'RA-1', kind: 'line' }], value: 'up' }), 'value: "up" is not a height (give 9\'-6" or inches)');
});

// ───────────────────────────── trap 14: add ─────────────────────────────

test('add says what was missing or wrong, and what it replaced', async () => {
  const { api, refusal } = await loaded();
  assert.match(await refusal({ action: 'add', part: { rooms: [['101', 'Office', 5, 5]] } }), /^add: nothing was added\. part has rooms or schedules only: they come only with load/);
  assert.match(await refusal({ action: 'add', part: { runs: [{ id: 'Z', pts: [[0, 0]], sizes: [[8, 8]] }] } }), /^add: nothing was added\. run "Z" has 1 point: a run needs 2 or more points \(pts: \[\[x, y\], \[x, y\], \.\.\.\] in plan feet\)/);
  const box = await refusal({ action: 'add', part: { runs: [{ id: 'Q', pts: [[0, 30]], sizes: [[8, 8]], end: { k: 'vav_in', tag: 'V9' } }] } });
  assert.match(box, /run "Q" has 1 point/);
  assert.match(box, /its end \(vav_in\) names box V9, which is not in the takeoff or in this part: put the box in the same part \(vavs: \[\{ tag, cfm, inlet, xy, dir \}\]\) or use a tag that is there \(V1, V2\)/);
  // a good run with a box tag that is not there: added, with the note
  const ok = await api({ action: 'add', part: { runs: [{ id: 'Q', pts: [[0, 30], [10, 30]], sizes: [[8, 8]], end: { k: 'vav_in', tag: 'V9' } }] } });
  assert.deepEqual(ok.added, ['run:Q']);
  assert.match(ok.notes[0], /names box V9/);
  assert.equal(ok.replaced, undefined);
  // the same run again replaces it, and says so
  const again = await api({ action: 'add', part: { runs: [{ id: 'Q', pts: [[0, 30], [12, 30]], sizes: [[8, 8]] }] } });
  assert.deepEqual(again.replaced, ['run:Q']);
  assert.match(again.replaced_note, /^run:Q was in the takeoff already: it is replaced by what part says/);
});

// ───────────────────────────── trap 15: a diffuser's runout ─────────────────────────────

test('a diffuser runout can be sized (its neck), and what cannot is refused with the true reason', async () => {
  const { api, refusal } = await loaded();
  const r = await api({ action: 'edit', op: 'size', pieces: [{ terminal: 'D1', part: 'runout' }], size: '10Ø' });
  assert.deepEqual(r.changed, ["D1's runout is 10Ø now (it was 8Ø)"]);
  assert.ok(r.problems.byKind.count >= 1, 'a runout that is not the schedule\'s neck is a count warning');
  const back = await api({ action: 'edit', op: 'size', pieces: [{ terminal: 'D1', part: 'runout' }], size: '8Ø' });
  assert.equal(back.problems.byKind.count, undefined);
  assert.match(await refusal({ action: 'edit', op: 'size', pieces: [{ terminal: 'D1', part: 'device' }], size: '8Ø' }), /^D1: size takes a runout \(\{ terminal: "D1", part: "runout" \}\); a device's face and neck come from its type/);
  assert.equal(await refusal({ action: 'edit', op: 'size', pieces: [{ terminal: 'G1', part: 'runout' }], size: '8Ø' }), 'G1 has no runout to size: it is fed by no duct');
});

// ───────────────────────────── trap 16, 17, 20, 26 ─────────────────────────────

test('copy of a tap line says its start is open and gives the connect that taps it again', async () => {
  const { api, w } = await loaded();
  const r = await api({ action: 'edit', op: 'copy', pieces: [{ run: 'B', kind: 'line' }], distance: [0, -100, 0] });
  assert.equal(r.copy_ends_open.length, 1);
  const o = r.copy_ends_open[0];
  assert.deepEqual([o.run, o.which], ['B-copy', 'start']);
  assert.match(o.was, /^tapped on M/);
  assert.deepEqual(o.connect, { action: 'edit', op: 'connect', pieces: [{ run: 'B-copy', kind: 'line', which: 'start' }], to: { run: 'M', point: [120, 0] } });
  assert.equal(w.job.runs.find((x) => x.id === 'B-copy').start.k, 'open');
  // the call it gives taps the copy on the main again
  const again = await api(o.connect);
  assert.equal(w.job.runs.find((x) => x.id === 'B-copy').start.k, 'tap');
  assert.deepEqual(again.changed, ["B-copy's start is tapped on M now (it was open)"]);
});

test('disconnect never deletes a unit: it stays and connect puts a duct on it again', async () => {
  const { api, w } = await loaded(read('./takeoff-sample.json'));
  assert.deepEqual(w.job.equipment.map((e) => e.tag), ['RTU-1']);
  await api({ action: 'edit', op: 'disconnect', pieces: [{ run: 'SA-M', kind: 'line' }], which: 'start' });
  const r = await api({ action: 'edit', op: 'disconnect', pieces: [{ run: 'RA-M', kind: 'line' }], which: 'end' });
  assert.equal(r.gone_items, undefined, 'nothing left the takeoff');
  assert.deepEqual(w.job.equipment.map((e) => e.tag), ['RTU-1']);
  assert.ok(w.order.includes('equipment:RTU-1'));
  const c = await api({ action: 'edit', op: 'connect', pieces: [{ run: 'SA-M', kind: 'line' }], which: 'start', to: { equipment: 'RTU-1' } });
  assert.deepEqual(c.changed, ["SA-M's start is on RTU-1 now (it was open)"]);
  assert.deepEqual(w.job.runs.find((x) => x.id === 'SA-M').start, { k: 'unit', tag: 'RTU-1' });
});

test('delete says what else went: boxes, diffusers and units', async () => {
  const { api } = await loaded(read('./takeoff-sample.json'));
  const a = await api({ action: 'edit', op: 'delete', pieces: [{ vav: 'VAV-2' }, { terminal: 'D4', part: 'device' }, { run: 'IN-2', kind: 'line' }] });
  assert.deepEqual(a.gone, ['IN-2']);
  assert.deepEqual([...a.gone_items].sort(), ['run:IN-2', 'terminal:D4', 'vav:VAV-2']);
  // the unit goes with its last riser deleted
  await api({ action: 'edit', op: 'delete', pieces: [{ run: 'SA-M', kind: 'line' }] });
  const b = await api({ action: 'edit', op: 'delete', pieces: [{ run: 'RA-M', kind: 'line' }] });
  assert.ok(b.gone_items.includes('equipment:RTU-1'));
});

test('a flex, a cap and a connection report what they made', async () => {
  const { api } = await loaded();
  const f = await api({ action: 'edit', op: 'flex', pieces: [{ terminal: 'D2', part: 'device' }], to: { run: 'M', point: [100, 0] } });
  assert.deepEqual(f.made, []);
  assert.ok(f.changed.includes('D2 is fed from M by flex now'), JSON.stringify(f.changed));
  assert.deepEqual(f.landed, { run: 'M', seg: 0, point_in: [100, 0], off_in: 0 });
  const e = await api({ action: 'edit', op: 'end', pieces: [{ run: 'R', kind: 'line' }], which: 'end', type: 'cap' });
  assert.deepEqual(e.changed, ["R's end is a cap now (it was open)"]);
});

test('a tap line copied along its main is tapped again where the copy is, not where the original is', async () => {
  const { api, w } = await loaded();
  const src = w.job.runs.find((x) => x.id === 'B');
  const main = w.job.runs.find((x) => x.id === 'M');
  // along the main: the direction of the main's leg the tap is on (its first), 30 in
  const [a, b] = [main.pts[0], main.pts[1]];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const d = [((b[0] - a[0]) / L) * 30, ((b[1] - a[1]) / L) * 30, 0];
  const r = await api({ action: 'edit', op: 'copy', pieces: [{ run: 'B', kind: 'line' }], distance: d });
  const o = r.copy_ends_open[0];
  const want = [src.pts[0][0] + d[0], src.pts[0][1] + d[1]].map((v) => Math.round(v * 10) / 10);
  assert.deepEqual(o.connect.to, { run: 'M', point: want });
  const again = await api(o.connect);
  assert.deepEqual(again.changed, ["B-copy's start is tapped on M now (it was open)"]);
});

// round 136: a tap off the top or bottom of its duct, drawn and changed through the tools
test('tee leaves the top or bottom of a duct (value), and tap_face moves a tap between faces', async () => {
  const { api, refusal, w } = await loaded();
  const tee = (value) => ({ action: 'edit', op: 'tee', pieces: [{ run: 'M', kind: 'straight', seg: 0 }], point: [50, 0], size: '8x8', ...(value ? { value } : {}) });
  assert.match(await refusal(tee('under')), /value: top, bottom or side/);
  const r = await api(tee('top'));
  const id = r.made[0];
  assert.equal(w.job.runs.find((x) => x.id === id).start.face, 'top');
  const ref = [{ run: id, kind: 'collar', which: 'start' }];
  await api({ action: 'edit', op: 'tap_face', pieces: ref, value: 'bottom' });
  assert.equal(w.job.runs.find((x) => x.id === id).start.face, 'bottom');
  await api({ action: 'edit', op: 'tap_face', pieces: ref, value: 'side' });
  assert.equal(w.job.runs.find((x) => x.id === id).start.face, undefined);
  assert.match(await refusal({ action: 'edit', op: 'tap_face', pieces: ref, value: 'up' }), /value: top, bottom or side/);
});
