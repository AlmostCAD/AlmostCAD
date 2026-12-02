// The BRAIN panel (0.37.0), in the browser with a stub host whose brain is scripted: the panel opens from UTILITIES >
// AI (and TAKEOFF > CHECK > AI), its status line names the model, an ask runs the loop - the calls, their results and
// the brain's words in the transcript, the change landing in the design as one undo step; the brain's question waits
// for the person's answer; Stop cuts a run; no model set shows the Preferences button; the open state is a
// preference. Dark and light; no console errors.
import { launch } from './harness.mjs';

const STUB = () => {
  const stub = {};
  for (const n of ['openFile', 'openPath', 'saveFile', 'saveFileAs', 'exportFile', 'importFile', 'pickFolder', 'fileExists', 'getRecent', 'addRecent', 'clearRecent', 'getPrefs', 'setPrefs', 'autosaveWrite', 'autosaveList', 'autosaveRead', 'autosaveDelete', 'writeFile', 'readPdfFile', 'myAppearancesList', 'myEnvironmentsList', 'templatesList', 'correctionsLog', 'correctionsRead', 'openHelp', 'cadDownloads', 'watchCadDownloads', 'unwatchCadDownloads', 'setTitle', 'setDirty']) stub[n] = async () => null;
  stub.getRecent = async () => [];
  stub.getPrefs = async () => ({});
  stub.autosaveList = async () => [];
  stub.myAppearancesList = async () => [];
  stub.myEnvironmentsList = async () => [];
  stub.templatesList = async () => [];
  stub.appInfo = async () => ({ version: '0.38.0', platform: 'win32' });
  stub.updateStatus = async () => ({ status: 'none', installed: '0.38.0' });
  stub.automationStatus = async () => ({ available: true, enabled: false, calls: 0, claude: [] });
  const B = (window.__brain = { cfg: { brain: { host: '', port: 1234, model: 'qwen3.5-35b-a3b_moe', cpuExperts: 0.6 }, worker: { host: '', port: 1234, model: '' }, eval: null }, turns: [], chats: [], cancels: 0, hold: null, listeners: new Set(), endAs: null });
  B.emit = (c) => { for (const l of B.listeners) l(c); };
  stub.aiConfig = async () => JSON.parse(JSON.stringify(B.cfg));
  stub.aiSetConfig = async (c) => { B.cfg = c; return c; };
  stub.aiSetJob = async (job, patch) => { Object.assign(B.cfg[job], patch); return B.cfg; };
  stub.aiSetEval = async (e) => { B.cfg.eval = e; return B.cfg; };
  stub.aiTest = async () => ({ ok: true, ms: 10, version: '0.4.25', models: [], model: '', host: '127.0.0.1', port: 1234 });
  stub.aiRecommend = async () => ({ gpus: [], brain: { on: false }, worker: { on: false }, together: false, why: 'No NVIDIA card was found' });
  stub.aiSetup = async () => B.cfg;
  stub.aiSetupCancel = async () => false;
  stub.aiChat = async (req) => {
    B.chats.push({ messages: req.messages.map((m) => ({ role: m.role, content: m.content, tool_calls: m.tool_calls })), tools: req.tools.map((t) => t.function.name) });
    const last = req.messages.at(-1);
    if (B.hold) await new Promise((r) => { B.release = r; });
    if (B.cancelled) { B.cancelled = false; if (B.endAs) return B.endAs; throw new Error('stopped'); }
    const t = B.turns.shift();
    if (!t) return { content: 'Nothing more to do.', tool_calls: [] };
    return typeof t === 'function' ? t(last, req) : t;
  };
  stub.aiChatCancel = async () => { B.cancels++; B.cancelled = true; if (B.release) B.release(); return true; };
  stub.onAiProgress = () => () => {};
  stub.onAiChatChunk = (fn) => { B.listeners.add(fn); return () => B.listeners.delete(fn); };
  window.jdcadHost = stub;
};

for (const theme of ['dark', 'light']) {
  const { page, check, shot, close, logs } = await launch({ theme });
  await page.evaluate(STUB);
  // the button: UTILITIES > AI in DESIGN; the panel starts closed
  const place = await page.evaluate(() => {
    const ws = window.jdcad.workspaces || {};
    const find = (w, tab) => (w?.tabs || []).find((t) => t.id === tab)?.groups.map((g) => g.label);
    return { utilities: find(ws.design, 'utilities'), check: find(ws.takeoff, 'check'), open: document.getElementById('brain')?.style.display };
  });
  check(place.utilities?.includes('AI') && place.utilities.indexOf('AI') === place.utilities.indexOf('PREFERENCES') - 1, `an AI group in UTILITIES before PREFERENCES (${place.utilities})`);
  check(place.check?.includes('AI'), `an AI group in TAKEOFF's CHECK tab (${place.check})`);
  check(place.open === 'none', 'the panel starts closed');
  await page.evaluate(() => window.jdcad.runCommand('ai.brain'));
  await page.waitForFunction(() => document.getElementById('brain')?.style.display === '' && /qwen3.5-35b-a3b_moe/.test(document.querySelector('#brain .br-status')?.textContent || ''), null, { timeout: 5000 });
  const open = await page.evaluate(() => ({
    title: document.querySelector('#brain .fp-title').textContent, status: document.querySelector('#brain .br-status').textContent.trim(), dot: document.querySelector('#brain .jd-dot').className,
    prefsBtn: document.querySelector('#brain .br-status button').style.display, empty: document.querySelector('#brain .sl-hint').textContent, placeholder: document.querySelector('#brain .br-ask input').placeholder,
    buttons: [...document.querySelectorAll('#brain .fpanel-foot button')].filter((b) => b.offsetParent !== null).map((b) => b.textContent), note: [...document.querySelectorAll('#brain .fpanel-foot .sl-hint')].at(-1).textContent,
    pref: window.jdcad.prefs.brainOpen, left: parseFloat(getComputedStyle(document.getElementById('brain')).left),
  }));
  check(open.title === 'BRAIN' && open.dot === 'jd-dot on' && /qwen3.5-35b-a3b_moe · LM Studio on this PC, port 1234/.test(open.status), `the status line names the model and the server (${open.status})`);
  check(open.prefsBtn === 'none' && open.empty === 'Nothing asked yet — type what you want done below.', 'no Preferences button when a model is set; the empty hint');
  check(/What to do, e\.g\. make SA-3 14x10/.test(open.placeholder) && JSON.stringify(open.buttons) === JSON.stringify(['Send']) && open.note === 'Every change is one undo step (Ctrl+Z).', `the ask row: placeholder, Send only, the undo note (${open.buttons})`);
  check(open.pref === true && open.left > 270, `open is remembered as a preference and the panel sits beside the browser (left ${open.left})`);
  await shot(`flow52-${theme}-open`);

  // an ask: the brain looks, sets a parameter, answers; the transcript shows each step; the change is in the design
  await page.evaluate(() => window.jdcad.automation.call('set_parameter', { name: 'W', expression: '24 in' }));
  await page.evaluate(() => { window.__brain.turns = [{ content: '', tool_calls: [{ id: 'c1', name: 'get_design', arguments: '{}' }] }, { content: '', tool_calls: [{ id: 'c2', name: 'set_parameter', arguments: '{"name":"W","expression":"30 in"}' }] }, { content: 'W is 30 in now.', tool_calls: [] }]; });
  await page.fill('#brain .br-ask input', 'make W 30');
  await page.press('#brain .br-ask input', 'Enter');
  await page.waitForFunction(() => /W is 30 in now/.test(document.querySelector('#brain .br-list')?.textContent || ''), null, { timeout: 8000 });
  await page.waitForTimeout(200);
  const ran = await page.evaluate(async () => ({
    rows: [...document.querySelectorAll('#brain .br-row')].map((r) => [r.className.replace('sp-check br-row ', ''), r.textContent.trim().slice(0, 60)]),
    status: document.querySelector('#brain .br-status').textContent.trim(),
    W: (await window.jdcad.automation.call('get_state')).result.parameters.find((p) => p.name === 'W')?.value,
    chats: window.__brain.chats.map((c) => [c.messages.at(-1).role, c.tools.length]),
    system: window.__brain.chats[0].messages[0].content, canUndo: window.jdcad.doc.history.canUndo(),
    box: document.querySelector('#brain .br-ask input').value, send: [...document.querySelectorAll('#brain .fpanel-foot button')].filter((b) => b.offsetParent !== null).map((b) => b.textContent),
  }));
  check(JSON.stringify(ran.rows.map((r) => r[0])) === JSON.stringify(['br-ask', 'br-call', 'br-result', 'br-call', 'br-result', 'br-words']), `the transcript: ask, call, result, call, result, words (${ran.rows.map((r) => r[0])})`);
  check(ran.rows[0][1] === 'make W 30' && ran.rows[1][1] === 'get_design' && ran.rows[3][1] === 'set_parameter W → 30 in' && ran.rows[5][1] === 'W is 30 in now.', `the rows' words (${JSON.stringify(ran.rows)})`);
  check(ran.W === 30, `the brain's change is in the design (W = ${ran.W})`);
  check(ran.chats.length === 3 && ran.chats[0][1] === 13 && ran.chats[1][0] === 'tool', `three turns, the model profile's twelve tools and ask_person each, the results sent back as tool messages (${JSON.stringify(ran.chats)})`);
  // the brain models (0.38): a duct straight, a transition on its open end, a plate from a sketch with holes - the
  // scripted calls are the ones the real brain made in probes 6 and 7
  await page.evaluate(() => { window.__brain.turns = [
    { content: '', tool_calls: [{ id: 'm1', name: 'describe_command', arguments: '{"command":"duct.straight"}' }] },
    { content: '', tool_calls: [{ id: 'm2', name: 'add_feature', arguments: '{"command":"duct.straight","inputs":{"conn":{"point":[0,0,0]},"dir":"+X","W":"48 in","D":"12 in","L":"48 in"}}' }] }, // 0.85.0: a start point (no conn is refused)
    { content: '', tool_calls: [{ id: 'm3', name: 'get_design', arguments: '{}' }] },
    { content: '', tool_calls: [{ id: 'm4', name: 'add_feature', arguments: '{"command":"duct.transition","inputs":{"conn":{"body":"Straight 1","end":"open"},"W":"48 in","D":"12 in","W2":"36 in","D2":"12 in","L":"12 in"}}' }] },
    { content: 'A 48x12 straight with a transition down to 36x12 on its end.', tool_calls: [] }]; });
  await page.fill('#brain .br-ask input', 'run a 48x12 straight and put a transition down to 36x12 on the end');
  await page.press('#brain .br-ask input', 'Enter');
  await page.waitForFunction(() => /transition down to 36x12 on its end/.test(document.querySelector('#brain .br-list')?.textContent || ''), null, { timeout: 15000 });
  const duct = await page.evaluate(async () => {
    const s = (await window.jdcad.automation.call('get_state')).result;
    const design = JSON.parse(window.__brain.chats.find((c) => c.messages.at(-1).content.includes('duct_openings'))?.messages.at(-1).content || '{}');
    const describe = window.__brain.chats.find((c) => /"command":"duct.straight","label"/.test(c.messages.at(-1).content))?.messages.at(-1).content || '';
    return { bodies: s.bodies.map((b) => [b.name, b.kind]), timeline: s.timeline.map((f) => [f.name, f.status]), openings: design.bodies?.[0]?.duct_openings, params: design.timeline?.[0]?.parameters?.map((p) => p.is), describeLen: describe.length, describeHasLabels: /"label":"101 · /.test(describe) };
  });
  check(JSON.stringify(duct.bodies) === JSON.stringify([['Straight 1', 'duct'], ['Transition 1', 'duct']]) && duct.timeline.every((f) => f[1] === 'ok'), `the brain built a straight and a transition on its open end (${JSON.stringify(duct.bodies)})`);
  check(JSON.stringify(duct.openings) === JSON.stringify([{ end: 'a', size: '48x12', open: true }, { end: 'b', size: '48x12', open: true }]) && JSON.stringify(duct.params) === JSON.stringify(['Straight Width', 'Straight Depth', 'Straight Length']), `get_design showed the duct's openings and its own parameters (${JSON.stringify(duct.openings)}, ${duct.params})`);
  check(duct.describeLen > 0 && duct.describeLen < 3500 && !duct.describeHasLabels, `describe_command went to the model slimmed (${duct.describeLen} characters, no option labels)`);
  await page.evaluate(() => { window.__brain.turns = [
    { content: '', tool_calls: [{ id: 'p1', name: 'create_sketch', arguments: '{"plane":"XY","geometry":[{"type":"rectangle","id":"plate","corner":[0,0],"size":["24 in","12 in"]}]}' }] },
    { content: '', tool_calls: [{ id: 'p2', name: 'add_feature', arguments: '{"command":"extrude","inputs":{"profiles":{"sketch":"Sketch1"},"d1":"1/8 in","op":"new"}}' }] },
    { content: '', tool_calls: [{ id: 'p3', name: 'create_sketch', arguments: '{"plane":{"body":"Body1","face":{"normal":[0,0,1]}},"geometry":[{"type":"point","id":"h1","at":[1,1]},{"type":"point","id":"h2","at":[23,1]},{"type":"point","id":"h3","at":[23,11]},{"type":"point","id":"h4","at":[1,11]}]}' }] },
    { content: '', tool_calls: [{ id: 'p4', name: 'add_feature', arguments: '{"command":"hole","inputs":{"points":[{"sketch":"Sketch2","point":"h1"},{"sketch":"Sketch2","point":"h2"},{"sketch":"Sketch2","point":"h3"},{"sketch":"Sketch2","point":"h4"}],"dia":"3/8 in","extent":"all"}}' }] },
    { content: 'A 24 x 12 plate, 1/8 thick, with four 3/8 holes.', tool_calls: [] }]; });
  await page.fill('#brain .br-ask input', 'make a 24 x 12 plate 1/8 thick with four 3/8 holes an inch in from each corner');
  await page.press('#brain .br-ask input', 'Enter');
  await page.waitForFunction(() => /with four 3\/8 holes\./.test(document.querySelector('#brain .br-list')?.textContent || ''), null, { timeout: 20000 });
  const plate = await page.evaluate(async () => { const s = (await window.jdcad.automation.call('get_state')).result; return { timeline: s.timeline.map((f) => `${f.name}:${f.status}`), errors: [...document.querySelectorAll('#brain .br-error')].map((r) => r.textContent) }; });
  check(JSON.stringify(plate.timeline) === JSON.stringify(['Straight1:ok', 'Transition1:ok', 'Sketch1:ok', 'Extrude1:ok', 'Sketch2:ok', 'Hole1:ok']) && !plate.errors.length, `the plate: sketch, extrude, a point sketch on its top and the holes by the points' names (${plate.timeline}; ${plate.errors})`);
  await shot(`flow52-${theme}-modelled`);
  // a fresh design with W = 24 then 30 (two steps), so the undo check below lands on 24 again
  await page.evaluate(() => window.jdcad.automation.call('document', { action: 'new', discard_unsaved: true }));
  await page.waitForTimeout(300);
  await page.evaluate(async () => { await window.jdcad.automation.call('set_parameter', { name: 'W', expression: '24 in' }); await window.jdcad.automation.call('set_parameter', { name: 'W', expression: '30 in' }); });
  check(/DESIGN workspace/.test(ran.system) && /ask_person/.test(ran.system), 'the system prompt names the workspace and the rule to ask');
  check(/2 calls/.test(ran.status) && ran.box === '' && JSON.stringify(ran.send) === JSON.stringify(['Send']), `after the run: the status counts the calls, the box is empty, Send is back (${ran.status}; ${ran.send})`);
  await shot(`flow52-${theme}-ran`);
  // Ctrl+Z in the empty ask box (where the focus is) takes the brain's change back, as the note promises
  await page.focus('#brain .br-ask input');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  check((await page.evaluate(async () => (await window.jdcad.automation.call('get_state')).result.parameters.find((p) => p.name === 'W')?.value)) === 24, 'Ctrl+Z in the empty ask box takes the brain\'s change back (W = 24 again)');

  // a question: the brain asks, the row shows, the answer goes back as a tool result
  await page.evaluate(() => { window.__brain.turns = [{ content: '', tool_calls: [{ id: 'q1', name: 'ask_person', arguments: '{"question":"Which parameter?"}' }] }, (last) => ({ content: `You said: ${last.content}`, tool_calls: [] })]; });
  await page.evaluate(() => { window.__brain.chatsBefore = window.__brain.chats.length; });
  await page.fill('#brain .br-ask input', 'make it bigger');
  await page.click('#brain .br-ask button.primary');
  await page.waitForFunction(() => document.querySelector('#brain .br-question')?.style.display === '', null, { timeout: 5000 });
  const q = await page.evaluate(() => ({ text: document.querySelector('#brain .br-question .sl-hint').textContent, status: document.querySelector('#brain .br-status').textContent.trim(), focused: document.activeElement === document.querySelector('#brain .br-question input'), stop: [...document.querySelectorAll('#brain .fpanel-foot button')].filter((b) => b.offsetParent !== null).map((b) => b.textContent) }));
  check(q.text === 'Which parameter?' && /The brain asks you/.test(q.status) && q.focused, `the question row shows the question and takes the focus (${q.text}; ${q.status})`);
  check(JSON.stringify(q.stop) === JSON.stringify(['Answer', 'Skip', 'Stop']), `Answer, Skip and Stop while it asks (${q.stop})`);
  await shot(`flow52-${theme}-question`);
  await page.press('#brain .br-question input', 'Enter');
  await page.waitForTimeout(150);
  check(await page.evaluate(() => document.querySelector('#brain .br-question').style.display === '' && window.__brain.chats.length === window.__brain.chatsBefore + 1), 'Enter with nothing typed keeps the question');
  await page.fill('#brain .br-question input', 'W');
  await page.press('#brain .br-question input', 'Enter');
  await page.waitForFunction(() => /You said: The person answered: W/.test(document.querySelector('#brain .br-list')?.textContent || ''), null, { timeout: 5000 });
  const answered = await page.evaluate(() => ({ hidden: document.querySelector('#brain .br-question').style.display === 'none', toolMsg: window.__brain.chats.at(-1).messages.at(-1) }));
  check(answered.hidden && answered.toolMsg.role === 'tool' && answered.toolMsg.content === 'The person answered: W', 'the answer goes back to the brain as the tool\'s result; the row hides');
  // Skip ends the run
  await page.evaluate(() => { window.__brain.turns = [{ content: '', tool_calls: [{ id: 'q2', name: 'ask_person', arguments: '{"question":"Which one?"}' }] }]; });
  await page.fill('#brain .br-ask input', 'resize it');
  await page.press('#brain .br-ask input', 'Enter');
  await page.waitForFunction(() => document.querySelector('#brain .br-question')?.style.display === '', null, { timeout: 5000 });
  await page.click('#brain .br-question button:not(.primary)');
  await page.waitForFunction(() => /Skipped\./.test(document.querySelector('#brain .br-status')?.textContent || ''), null, { timeout: 5000 });
  check(await page.evaluate(() => { const r = [...document.querySelectorAll('#brain .br-row')].at(-1); return r.className.includes('br-note') && r.textContent.trim() === 'Skipped.'; }), 'Skip ends the run: a Skipped note, not an error');

  // Stop while the model thinks: the request is cut, the row says Stopped
  await page.evaluate(() => { window.__brain.hold = true; window.__brain.turns = [{ content: '', tool_calls: [{ id: 'x', name: 'get_design', arguments: '{}' }] }]; });
  await page.fill('#brain .br-ask input', 'slow one');
  await page.press('#brain .br-ask input', 'Enter');
  await page.waitForFunction(() => [...document.querySelectorAll('#brain .fpanel-foot button')].some((b) => b.textContent === 'Stop' && b.offsetParent !== null), null, { timeout: 5000 });
  const busy = await page.evaluate(() => ({ dot: document.querySelector('#brain .jd-dot').className, text: document.querySelector('#brain .br-status').textContent.trim(), boxOff: document.querySelector('#brain .br-ask input').readOnly, focused: document.activeElement === document.querySelector('#brain .br-ask input') }));
  check(busy.dot === 'jd-dot busy' && /Working…/.test(busy.text) && busy.boxOff && busy.focused, `while it works: the pulsing dot, Working…, the box read-only and still focused (${busy.text})`);
  await page.click('#brain .fpanel-foot button:has-text("Stop")');
  await page.waitForFunction(() => /Stopped\./.test(document.querySelector('#brain .br-status')?.textContent || '') && [...document.querySelectorAll('#brain .fpanel-foot button')].some((b) => b.textContent === 'Send' && b.offsetParent !== null), null, { timeout: 5000 });
  check(await page.evaluate(() => { const r = [...document.querySelectorAll('#brain .br-row')].at(-1); return window.__brain.cancels === 1 && r.className.includes('br-note') && r.textContent.trim() === 'Stopped.'; }), 'Stop cuts the request (one cancel) and the last row is a Stopped note');
  await page.evaluate(() => { window.__brain.hold = null; });


  // 0.100: the brain's words as it writes them. One live row grows; the finished step replaces it.
  const sendAsk = async (t, quick = false) => { await page.fill('#brain .br-ask input', t); await page.press('#brain .br-ask input', 'Enter'); if (!quick) await page.waitForFunction(() => [...document.querySelectorAll('#brain .fpanel-foot button')].some((b) => b.textContent === 'Stop' && b.offsetParent !== null), null, { timeout: 5000 }); };
  const idleBack = () => page.waitForFunction(() => [...document.querySelectorAll('#brain .fpanel-foot button')].some((b) => b.textContent === 'Send' && b.offsetParent !== null), null, { timeout: 5000 });
  const rows = () => page.evaluate(() => [...document.querySelectorAll('#brain .br-row')].map((r) => `${r.className.replace(/sp-check br-row /, '')}|${r.textContent.trim()}`));
  await page.evaluate(() => { window.__brain.hold = true; window.__brain.turns = [{ content: 'SA-3 is 14x10 now.', tool_calls: [] }]; });
  await sendAsk('stream one');
  await page.evaluate(() => window.__brain.emit({ text: '', thinking: true }));
  await page.waitForFunction(() => document.querySelector('#brain .br-live .sp-text')?.textContent === 'Thinking…', null, { timeout: 3000 });
  check(true, 'only reasoning so far: the live row says Thinking…');
  await page.evaluate(() => window.__brain.emit({ text: 'Looking at SA', thinking: false }));
  await page.waitForFunction(() => document.querySelector('#brain .br-live .sp-text')?.textContent === 'Looking at SA', null, { timeout: 3000 });
  await page.evaluate(() => window.__brain.emit({ text: 'Looking at SA-3 now', thinking: false }));
  await page.waitForFunction(() => document.querySelector('#brain .br-live .sp-text')?.textContent === 'Looking at SA-3 now', null, { timeout: 3000 });
  check(await page.evaluate(() => document.querySelectorAll('#brain .br-live').length === 1), 'the words grow in one live row');
  await shot(`flow52-${theme}-live`);
  await page.evaluate(() => { window.__brain.hold = null; window.__brain.release(); });
  await idleBack();
  let rw = await rows();
  check(rw.at(-1) === 'br-words|SA-3 is 14x10 now.' && !rw.some((r) => /Looking|Thinking/.test(r)) && !(await page.evaluate(() => document.querySelector('#brain .br-live'))), `the finished words replace the live text (${rw.slice(-2)})`);
  // live words, then a tool call: the call's rows replace the live row
  await page.evaluate(() => { window.__brain.hold = true; window.__brain.turns = [{ content: '', tool_calls: [{ id: 'g1', name: 'get_design', arguments: '{}' }] }, { content: 'All good.', tool_calls: [] }]; });
  await sendAsk('stream two');
  await page.evaluate(() => window.__brain.emit({ text: 'Let me look first', thinking: false }));
  await page.waitForFunction(() => document.querySelector('#brain .br-live .sp-text')?.textContent === 'Let me look first', null, { timeout: 3000 });
  await page.evaluate(() => { window.__brain.hold = null; window.__brain.release(); });
  await idleBack();
  rw = await rows();
  check(!rw.some((r) => /Let me look first/.test(r)) && rw.some((r) => /^br-call\|get_design/.test(r)) && rw.at(-1) === 'br-words|All good.', `a tool call comes after the live words went (${rw.slice(-3)})`);
  // Stop with words on screen: they stay, then the Stopped note
  await page.evaluate(() => { window.__brain.hold = true; window.__brain.endAs = { content: 'Starting on SA-3', tool_calls: [], ended: 'stopped' }; window.__brain.turns = []; });
  await sendAsk('stream three');
  await page.evaluate(() => window.__brain.emit({ text: 'Starting on SA-3', thinking: false }));
  await page.waitForFunction(() => document.querySelector('#brain .br-live .sp-text')?.textContent === 'Starting on SA-3', null, { timeout: 3000 });
  await page.click('#brain .fpanel-foot button:has-text("Stop")');
  await idleBack();
  rw = await rows();
  check(rw.at(-2) === 'br-words|Starting on SA-3' && rw.at(-1) === 'br-note|Stopped.' && !(await page.evaluate(() => document.querySelector('#brain .br-live'))), `Stop keeps the words so far, then the Stopped note (${rw.slice(-2)})`);
  // a quiet model: its words stay, said the way a failed turn is (an error row and the status)
  await page.evaluate(() => { window.__brain.hold = null; window.__brain.endAs = null; window.__brain.turns = [{ content: 'Half way there', tool_calls: [], ended: 'idle', idleSec: 60, model: 'brain' }]; });
  await sendAsk('stream four', true);
  await idleBack();
  rw = await rows();
  check(rw.at(-2) === 'br-words|Half way there' && /^br-error\|brain went quiet: nothing came from it for 60 seconds\. What it wrote so far is kept above$/.test(rw.at(-1)) && /The brain did not answer/.test(await page.evaluate(() => document.querySelector('#brain .br-status').textContent)), `a quiet model: the words kept, then the usual error row (${rw.slice(-2)})`);
  // a hang-up in the middle
  await page.evaluate(() => { window.__brain.turns = [{ content: 'Cut off', tool_calls: [], ended: 'cut', model: 'brain' }]; });
  await sendAsk('stream five', true);
  await idleBack();
  rw = await rows();
  check(rw.at(-2) === 'br-words|Cut off' && /^br-error\|LM Studio stopped answering in the middle: what it wrote so far is kept above$/.test(rw.at(-1)), `a hang-up: the words kept, then the error row (${rw.slice(-2)})`);
  await shot(`flow52-${theme}-kept`);

  // no model named: the first that fits is picked at each ask; the Local AI… button shows the way to set one up
  await page.evaluate(() => { window.__brain.cfg.brain.model = ''; });
  await page.evaluate(() => window.jdcad.brain.refreshStatus());
  await page.waitForFunction(() => /The first model that fits · LM Studio on this PC, port 1234/.test(document.querySelector('#brain .br-status')?.textContent || ''), null, { timeout: 3000 });
  const none = await page.evaluate(() => ({ dot: document.querySelector('#brain .jd-dot').className, shown: document.querySelector('#brain .br-status button').style.display, send: document.querySelector('#brain .br-ask button.primary').disabled }));
  check(none.dot === 'jd-dot on' && none.shown === '' && !none.send, 'no model named: "The first model that fits", the Local AI… button, Send still on');
  // the settings cannot be read at all (the web version): the warning and Send off
  await page.evaluate(() => { window.__brain.cfgBroken = true; const was = window.jdcadHost.aiConfig; window.jdcadHost.aiConfig = async () => { throw new Error('no'); }; window.__brain.restore = () => { window.jdcadHost.aiConfig = was; }; });
  await page.evaluate(() => window.jdcad.brain.refreshStatus());
  await page.waitForFunction(() => /No brain model is set/.test(document.querySelector('#brain .br-status')?.textContent || ''), null, { timeout: 3000 });
  check(await page.evaluate(() => document.querySelector('#brain .jd-dot').className === 'jd-dot warn' && document.querySelector('#brain .br-ask button.primary').disabled), 'no settings at all: the yellow dot, Send off');
  await page.evaluate(() => window.__brain.restore());
  await page.click('#brain .br-status button');
  await page.waitForSelector('.modal .prefs-nav', { timeout: 5000 });
  check(await page.evaluate(() => document.querySelector('.modal .prefs-nav .on, .modal .prefs-nav .sel, .modal .prefs-nav [aria-selected="true"]')?.textContent.trim() === 'Local AI' || [...document.querySelectorAll('.modal .prefs-page h3')].some((x) => /Local AI/.test(x.textContent))), 'Local AI… opens Preferences on the Local AI page');
  await page.click('.modal .btn:not(.primary)');
  await page.waitForTimeout(200);
  // the model set in Preferences: OK's prefs event brings the status line back without reopening the panel
  await page.evaluate(() => { window.__brain.cfg.brain.model = 'brain'; window.jdcad.emit('prefs', window.jdcad.prefs); });
  await page.waitForFunction(() => /^brain · /.test(document.querySelector('#brain .br-status')?.textContent || ''), null, { timeout: 3000 });
  check(await page.evaluate(() => !document.querySelector('#brain .br-ask button.primary').disabled), 'after Preferences the status line names the model and Send is back on');

  // close remembers
  await page.evaluate(() => window.jdcad.runCommand('ai.brain'));
  await page.waitForTimeout(100);
  check(await page.evaluate(() => document.getElementById('brain').style.display === 'none' && window.jdcad.prefs.brainOpen === false), 'the command closes the panel and remembers');
  if (logs.length) console.log(logs.join('\n'));
  check(!logs.length, `no console errors (${theme})`);
  await close();
}
console.log('flow52 done');
