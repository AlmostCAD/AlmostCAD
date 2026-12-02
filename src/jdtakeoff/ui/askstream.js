// Ask AI's streamed answer and its conversation (0.100), pure and Node-tested (test/jdtakeoff-askstream.test.mjs).
//   liveAnswer(row, text, thinking)  what to show while the model writes: the row's fields filled in so far, as the finished
//                                    answer will list them (the model answers by a tool call, its arguments are JSON being written)
//   historyMessages(thread)          the row's earlier questions and answers as chat messages, for a follow-up question
// The idea of showing a local model's answer as it is written is the opentakeoff project's (AGPL-3.0); nothing of its code is here.

/** One string value of a JSON text still being written: complete or cut short. null when the key has not come yet. */
export function partialString(json, key) {
  const m = new RegExp(`"${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)("?)`).exec(json);
  if (!m) return null;
  let v = m[1];
  if (!m[2]) v = v.replace(/\\(u[0-9a-fA-F]{0,3})?$/, ''); // a half-written escape at the very end
  try { return JSON.parse(`"${v}"`); } catch { return v; }
}

/**
 * The text to show for what the model has written so far. `text` is the tool call's arguments (JSON, maybe cut off) or, when the
 * model answers in words, those words. -> '' when there is nothing to show yet.
 */
export function liveAnswer(row, text, thinking = false) {
  const raw = String(text || '');
  if (!raw.trim()) return thinking ? 'Thinking…' : '';
  if (!/^\s*[{[]/.test(raw)) return raw.trim();
  const lines = [];
  for (const f of row.fields) {
    const v = partialString(raw, f.key);
    if (v !== null) lines.push(`${f.label}: ${v.trim() || '—'}`);
  }
  const note = partialString(raw, 'note');
  if (note) lines.push(`Note: ${note}`);
  const sure = /"sure"\s*:\s*(true|false)/.exec(raw);
  if (sure) lines.push(`Sure: ${sure[1] === 'true' ? 'yes' : 'no'}`);
  return lines.join('\n');
}

/**
 * The earlier questions and answers of a row as chat messages (the last `keep` turns, words only: the picture and what the
 * program read go with the new question alone). An answer that was stopped or cut short goes in as far as it got.
 */
export function historyMessages(thread, keep = 6) {
  const out = [];
  for (const t of (Array.isArray(thread) ? thread : []).slice(-keep)) {
    const q = String(t?.q || '').trim(), a = String(t?.a || '').trim();
    if (!q || !a) continue;
    out.push({ role: 'user', content: q.slice(0, 2000) }, { role: 'assistant', content: a.slice(0, 2000) });
  }
  return out;
}

/** What a thread entry says about how its answer ended (shown beside its time), '' for a whole answer. */
export const endWords = (end) => (end === 'stopped' ? 'stopped' : end === 'quiet' ? 'the model went quiet' : end === 'cut' ? 'cut short' : '');

/**
 * The messages for one question: the picture, what the engine read, the question. `thread` = the row's earlier questions and
 * answers (a follow-up): they go before the new question as words; the picture and the reading stay with the new one.
 */
export function askMessages(row, cells, question, dataUrl, thread = []) {
  const read = Object.fromEntries(row.fields.map((f) => [f.key, String(cells[f.key] ?? '')]));
  const keys = row.fields.map((f) => `"${f.key}" (${f.label})`).join(', ');
  return [
    { role: 'system', content: 'You read construction drawings for an HVAC sheet metal shop. Answer only from what the picture shows. Keep each value exactly as written on the drawing; give an empty string for a value you cannot read. Never guess a number. Answer in the JSON asked for.' },
    ...historyMessages(thread),
    { role: 'user', content: [
      { type: 'text', text: `${question}\n\nThe values to give: ${keys}.\nWhat the takeoff program read (may be wrong): ${JSON.stringify(read)}` },
      { type: 'image_url', image_url: { url: dataUrl } },
    ] },
  ];
}

