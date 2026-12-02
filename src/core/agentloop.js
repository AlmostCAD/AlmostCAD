// The brain's loop (pure): a question in plain words, a short list of tools, a model that answers with tool calls or
// words. Every call is checked against its tool's schema and the tool's own check before it runs; a bad call goes back
// to the model once with the reason, then stops. A tool may ask the person (its result waits for the answer) or say
// it is done. Nothing here touches the model or the program: `chat` and each tool's `run` are given in.
//
//   runAgent({ ask, tools, chat, system, onStep, signal, maxSteps }) -> { answer, steps, stopped, why }
//     tools: [{ name, description, parameters (JSON schema), run(args) -> result (any), check?(args) -> error text | null }]
//     chat(messages, toolDefs) -> { content, tool_calls: [{ id, name, arguments (object) }], usage }
//     onStep(step): { kind: 'call' | 'result' | 'words' | 'error', ... } as it goes

const MAX_RESULT = 6000; // characters of a tool's result the model is shown (the rest is cut, and it is told)

/** The tool definitions the model sees (OpenAI style). */
export function toolDefs(tools) {
  return tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters || { type: 'object', properties: {} } } }));
}

/**
 * A small JSON-schema check (what a tool call can get wrong): required keys, types, enums, nested objects and arrays,
 * unknown keys when additionalProperties is false. -> error text or null.
 */
export function checkArgs(schema, args, path = '') {
  if (!schema || typeof schema !== 'object') return null;
  const at = (k) => (path ? `${path}.${k}` : k);
  const type = schema.type;
  const kinds = Array.isArray(type) ? type : type ? [type] : [];
  const is = (v, k) => (k === 'object' ? v !== null && typeof v === 'object' && !Array.isArray(v) : k === 'array' ? Array.isArray(v) : k === 'integer' ? Number.isInteger(v) : k === 'number' ? typeof v === 'number' && Number.isFinite(v) : k === 'null' ? v === null : typeof v === k);
  if (schema.anyOf) {
    const ok = schema.anyOf.some((s) => !checkArgs(s, args, path));
    return ok ? null : `${path || 'the value'} is not of a kind the tool takes`;
  }
  if (kinds.length && !kinds.some((k) => is(args, k))) return `${path || 'the value'} must be ${kinds.join(' or ')}, not ${Array.isArray(args) ? 'a list' : args === null ? 'null' : typeof args}`;
  if (schema.enum && !schema.enum.includes(args)) return `${path || 'the value'} must be one of ${schema.enum.map((e) => JSON.stringify(e)).join(', ')}, not ${JSON.stringify(args)}`;
  if (kinds.includes('object') && args && typeof args === 'object') {
    for (const k of schema.required || []) if (!(k in args)) return `${at(k)} is missing`;
    const props = schema.properties || {};
    for (const [k, v] of Object.entries(args)) {
      if (props[k]) { const e = checkArgs(props[k], v, at(k)); if (e) return e; } else if (schema.additionalProperties === false) return `${at(k)} is not something this tool takes (it takes ${Object.keys(props).join(', ') || 'nothing'})`;
    }
  }
  if (kinds.includes('array') && Array.isArray(args) && schema.items) {
    for (let i = 0; i < args.length; i++) { const e = checkArgs(schema.items, args[i], `${path}[${i}]`); if (e) return e; }
  }
  return null;
}

/** A tool's result as the model reads it: text, cut at MAX_RESULT with a note. */
export function resultText(result) {
  let s;
  if (result === undefined) s = 'done';
  else if (typeof result === 'string') s = result;
  else { try { s = JSON.stringify(result); } catch { s = String(result); } }
  if (s.length > MAX_RESULT) s = `${s.slice(0, MAX_RESULT)}… (cut: ${s.length - MAX_RESULT} more characters; ask for less at a time)`;
  return s;
}

/** The system message: what the brain is, its rules, the tools' names (their schemas go as tool definitions). */
export function systemPrompt({ where, rules = [] }) {
  return [
    `You are the brain of AlmostCAD, an HVAC sheet metal shop's own CAD and takeoff program. You work for the shop inside ${where}.`,
    'Use the tools to look before you change anything. Make one change at a time and look again. Inches, degrees, Z up.',
    'When the question is unclear, or a change could reasonably go two ways, call ask_person with one short question and wait. Never guess a size or a name.',
    'When you are done, answer in a few plain sentences: what you found or what you changed. No lists of tool calls, no code.',
    ...rules,
  ].join('\n');
}

const stopped = (why) => Object.assign(new Error(why || 'stopped'), { stopped: true });

/**
 * Runs the brain on one ask. `chat` is called with the messages so far and the tool definitions; a tool call is
 * checked (schema, then the tool's own check), run, and its result sent back; a failed check goes back to the model
 * once as the tool's result, the second failure of the same call ends the run. `signal` ({ aborted }) stops it
 * between steps. `askPerson(question)` -> the person's answer (or null when they closed it) is how ask_person waits.
 */
export async function runAgent({ ask, tools, chat, system, askPerson = null, onStep = () => {}, signal = null, maxSteps = 12, history = [] }) {
  const byName = new Map(tools.map((t) => [t.name, t]));
  const all = askPerson ? [...tools, ASK_PERSON] : tools;
  const defs = toolDefs(all);
  const messages = [{ role: 'system', content: system }, ...history, { role: 'user', content: ask }];
  const steps = [];
  const note = (step) => { steps.push(step); onStep(step); };
  let retried = new Set();
  let calls = 0;
  for (let round = 0; round < maxSteps; round++) {
    if (signal?.aborted) throw stopped();
    const r = await chat(messages, defs);
    const toolCalls = Array.isArray(r.tool_calls) ? r.tool_calls : [];
    if (!toolCalls.length) {
      const answer = String(r.content || '').trim();
      note({ kind: 'words', text: answer });
      return { answer, steps, calls, stopped: false };
    }
    messages.push({ role: 'assistant', content: r.content || '', tool_calls: toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: typeof c.arguments === 'string' ? c.arguments : JSON.stringify(c.arguments ?? {}) } })) });
    for (const c of toolCalls) {
      if (signal?.aborted) throw stopped();
      let args = c.arguments;
      if (typeof args === 'string') { try { args = args.trim() ? JSON.parse(args) : {}; } catch { args = null; } }
      const tool = c.name === 'ask_person' && askPerson ? ASK_PERSON : byName.get(c.name);
      let error = null;
      if (!tool) error = `there is no tool named ${c.name}; the tools are ${all.map((t) => t.name).join(', ')}`;
      else if (args === null) error = 'the arguments were not valid JSON';
      else error = checkArgs(tool.parameters || { type: 'object' }, args) || (tool.check ? tool.check(args) : null);
      const key = `${c.name}:${error}`;
      if (error) {
        note({ kind: 'error', name: c.name, args, error });
        if (retried.has(key)) return { answer: '', steps, calls, stopped: true, why: `the brain called ${c.name} wrongly twice (${error})` };
        retried.add(key);
        messages.push({ role: 'tool', tool_call_id: c.id, content: `Error: ${error}. Fix the call and try once more.` });
        continue;
      }
      note({ kind: 'call', name: c.name, args });
      calls++;
      let result;
      try {
        if (tool === ASK_PERSON) {
          const a = await askPerson(String(args.question));
          if (a == null) throw stopped('the person closed the question');
          result = `The person answered: ${a}`;
        } else {
          result = await tool.run(args);
        }
      } catch (e) {
        if (e && e.stopped) throw e;
        result = `Error: ${e && e.message ? e.message : e}`;
        note({ kind: 'error', name: c.name, args, error: String(e && e.message ? e.message : e), ran: true });
        messages.push({ role: 'tool', tool_call_id: c.id, content: result });
        continue;
      }
      const text = resultText(result);
      note({ kind: 'result', name: c.name, text });
      messages.push({ role: 'tool', tool_call_id: c.id, content: text });
    }
  }
  return { answer: '', steps, calls, stopped: true, why: `the brain took more than ${maxSteps} rounds without finishing` };
}

/** The one tool every job has: a question to the person; the run waits for the answer. */
export const ASK_PERSON = {
  name: 'ask_person',
  description: 'Ask the person one short question when the ask is unclear or a change could go two ways, and wait for the answer.',
  parameters: { type: 'object', properties: { question: { type: 'string', description: 'One short question in plain words.' } }, required: ['question'], additionalProperties: false },
};
