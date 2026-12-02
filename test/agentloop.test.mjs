// src/core/agentloop.js: the brain's loop with a stand-in model - calls checked, a bad one sent back once, a tool's
// error given back, ask_person waits for the answer, Stop between steps, the rounds capped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAgent, checkArgs, toolDefs, resultText, systemPrompt } from '../src/core/agentloop.js';

const tools = [
  { name: 'get_state', description: 'The design.', parameters: { type: 'object', properties: {}, additionalProperties: false }, run: async () => ({ bodies: ['Plate1'] }) },
  { name: 'set_size', description: 'Set a size.', parameters: { type: 'object', properties: { name: { type: 'string' }, value: { type: 'number' }, unit: { type: 'string', enum: ['in', 'mm'] } }, required: ['name', 'value'], additionalProperties: false }, check: (a) => (a.value <= 0 ? 'the size must be above 0' : null), run: async (a) => `set ${a.name} = ${a.value}` },
  { name: 'boom', description: 'Fails.', parameters: { type: 'object', properties: {} }, run: async () => { throw new Error('the kernel said no'); } },
];
/** A scripted model: each turn's answer in order; `seen` keeps every messages list it was given. */
const scripted = (turns) => { const seen = []; let i = 0; return { seen, chat: async (messages) => { seen.push(messages.map((m) => ({ ...m }))); return turns[Math.min(i++, turns.length - 1)]; } }; };
const call = (name, args, id = 'c1') => ({ id, name, arguments: JSON.stringify(args) });

test('checkArgs: required, types, enums, unknown keys, nested lists', () => {
  const s = tools[1].parameters;
  assert.equal(checkArgs(s, { name: 'W', value: 3 }), null);
  assert.match(checkArgs(s, { value: 3 }), /name is missing/);
  assert.match(checkArgs(s, { name: 'W', value: '3' }), /value must be number/);
  assert.match(checkArgs(s, { name: 'W', value: 3, unit: 'ft' }), /unit must be one of "in", "mm"/);
  assert.match(checkArgs(s, { name: 'W', value: 3, size: 1 }), /size is not something this tool takes \(it takes name, value, unit\)/);
  assert.match(checkArgs({ type: 'object', properties: { pts: { type: 'array', items: { type: 'number' } } } }, { pts: [1, 'x'] }), /pts\[1\] must be number/);
  assert.equal(checkArgs({ anyOf: [{ type: 'number' }, { type: 'string' }] }, 'W/2'), null);
});

test('toolDefs / resultText / systemPrompt', () => {
  const d = toolDefs(tools);
  assert.equal(d[1].type, 'function');
  assert.equal(d[1].function.name, 'set_size');
  assert.equal(resultText(undefined), 'done');
  assert.equal(resultText({ a: 1 }), '{"a":1}');
  assert.match(resultText('x'.repeat(7000)), /…\s\(cut: 1000 more characters/);
  assert.match(systemPrompt({ where: 'the TAKEOFF workspace', rules: ['Never delete a run.'] }), /TAKEOFF workspace[\s\S]*Never delete a run\./);
});

test('a look, a change, then words: the calls run, their results go back, the answer comes out', async () => {
  const m = scripted([
    { content: '', tool_calls: [call('get_state', {})] },
    { content: '', tool_calls: [call('set_size', { name: 'W', value: 24 }, 'c2')] },
    { content: 'W is 24 in now.' },
  ]);
  const steps = [];
  const r = await runAgent({ ask: 'make W 24', tools, chat: m.chat, system: 'sys', onStep: (s) => steps.push(s.kind) });
  assert.equal(r.answer, 'W is 24 in now.');
  assert.equal(r.calls, 2);
  assert.deepEqual(steps, ['call', 'result', 'call', 'result', 'words']);
  assert.equal(m.seen[2].at(-1).role, 'tool');
  assert.equal(m.seen[2].at(-1).content, 'set W = 24');
  assert.equal(m.seen[0][0].role, 'system');
});

test('a bad call goes back once with the reason; the same mistake twice ends the run', async () => {
  const m = scripted([
    { content: '', tool_calls: [call('set_size', { name: 'W', value: '24' })] },
    { content: '', tool_calls: [call('set_size', { name: 'W', value: 24 }, 'c2')] },
    { content: 'done' },
  ]);
  const r = await runAgent({ ask: 'x', tools, chat: m.chat, system: 's' });
  assert.equal(r.answer, 'done');
  assert.match(m.seen[1].at(-1).content, /^Error: value must be number.*Fix the call and try once more/);
  const twice = scripted([{ content: '', tool_calls: [call('set_size', { name: 'W', value: 0 })] }, { content: '', tool_calls: [call('set_size', { name: 'W', value: 0 }, 'c2')] }]);
  const r2 = await runAgent({ ask: 'x', tools, chat: twice.chat, system: 's' });
  assert.equal(r2.stopped, true);
  assert.match(r2.why, /called set_size wrongly twice \(the size must be above 0\)/);
  assert.equal(r2.calls, 0, 'nothing ran');
});

test('a tool that throws: the model is told, the run goes on; an unknown tool is named', async () => {
  const m = scripted([
    { content: '', tool_calls: [call('boom', {})] },
    { content: '', tool_calls: [call('nope', {}, 'c2')] },
    { content: 'could not' },
  ]);
  const steps = [];
  const r = await runAgent({ ask: 'x', tools, chat: m.chat, system: 's', onStep: (s) => steps.push(s) });
  assert.equal(r.answer, 'could not');
  assert.equal(m.seen[1].at(-1).content, 'Error: the kernel said no');
  assert.match(m.seen[2].at(-1).content, /there is no tool named nope; the tools are get_state, set_size, boom/);
  assert.ok(steps.some((s) => s.kind === 'error' && s.ran));
});

test('ask_person waits for the answer and it goes back; a closed question stops the run', async () => {
  const m = scripted([
    { content: '', tool_calls: [call('ask_person', { question: 'Which duct?' })] },
    { content: 'The 12x12 one, then.' },
  ]);
  const r = await runAgent({ ask: 'resize the duct', tools, chat: m.chat, system: 's', askPerson: async (q) => (q === 'Which duct?' ? 'the 12x12' : null) });
  assert.equal(r.answer, 'The 12x12 one, then.');
  assert.equal(m.seen[1].at(-1).content, 'The person answered: the 12x12');
  assert.ok(m.seen[0].length === 2, 'ask_person is a tool, not a message');
  const closed = scripted([{ content: '', tool_calls: [call('ask_person', { question: 'Which?' })] }]);
  await assert.rejects(runAgent({ ask: 'x', tools, chat: closed.chat, system: 's', askPerson: async () => null }), (e) => e.stopped);
  // without askPerson the tool is not offered
  const none = scripted([{ content: '', tool_calls: [call('ask_person', { question: 'Which?' })] }, { content: 'ok' }]);
  await runAgent({ ask: 'x', tools, chat: none.chat, system: 's' });
  assert.match(none.seen[1].at(-1).content, /no tool named ask_person/);
});

test('Stop between steps; the rounds capped', async () => {
  const signal = { aborted: false };
  const m = { chat: async () => { signal.aborted = true; return { content: '', tool_calls: [call('get_state', {})] }; } };
  await assert.rejects(runAgent({ ask: 'x', tools, chat: m.chat, system: 's', signal }), (e) => e.stopped);
  const loop = { chat: async () => ({ content: '', tool_calls: [call('get_state', {})] }) };
  const r = await runAgent({ ask: 'x', tools, chat: loop.chat, system: 's', maxSteps: 3 });
  assert.equal(r.stopped, true);
  assert.match(r.why, /more than 3 rounds/);
  assert.equal(r.calls, 3);
});
