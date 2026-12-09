// The JD Takeoff page's dialogs, through JD PDF's kit (dialog, row, check): Edit a Row (what was read, changed by
// hand), Ask AI (the AI on this PC reads the row from a picture of the sheet; its answer is only a suggestion) and
// Which Plan View (what a send takes) and Pick Sheets (the step bar's step 3: the sheets a send takes).
import { h, dialog, row as field, check, fmtDate } from '@jdpdf/ui/dom.js';
import { effective, SYSTEMS, countWords, isGlyphRow, fieldError } from './model.js';
import { askMessages, endWords } from './askstream.js';

/** A field's control: a select for a system, a text box for the rest. */
function control(f, value) {
  if (f.type === 'sys') return h('select.jp-input', SYSTEMS.map((s) => h('option', { value: s, selected: s === value }, s)));
  return h('input.jp-input', { type: 'text', value: String(value ?? ''), spellcheck: false, maxLength: f.type === 'char' ? 4 : 500 });
}

/**
 * Edit a Row: one field per value (the reading underneath when it was changed), and "Leave it out of the takeoff".
 * -> { cells, omit } | 'reset' (back to the reading) | null (cancelled)
 */
export async function editRowDialog(app, row) {
  const e = effective(row, app.review);
  const inputs = row.fields.map((f) => ({ f, el: control(f, e.cells[f.key]) }));
  const omit = check('Leave it out of the takeoff (not really there, or not new work)', e.status === 'omitted');
  const hint = (f) => {
    const was = e.it?.cells && f.key in e.it.cells ? row.cells[f.key] : undefined;
    const parts = [];
    if (was !== undefined) parts.push(`Read: ${was || 'nothing'}`);
    if (f.type === 'sizes') parts.push('One size for the whole run, or one per change along it: 12x10 > 10x8');
    else if (f.type === 'char') parts.push('Learned for every set: Read Again reads it on every sheet');
    else if (f.hint) parts.push(f.hint);
    return parts.length ? parts.join(' · ') : null;
  };
  const why = (e.why || []).length ? h('small', `To check: ${e.why.join('; ')}`) : null;
  const lib = row.list === 'library';
  const buttons = [{ label: 'Save', value: 'save', primary: true }];
  if (e.it) buttons.push({ label: 'Use the Reading', value: 'reset' });
  // a character the glyph library read: taken out of it again (the set then shows it as not read)
  if (lib) buttons.push({ label: 'Forget It', value: 'forget' });
  buttons.push({ label: 'Cancel', value: null });
  // what each field shows as the dialog opens: a value left as it is is not checked again (the reading stands)
  const shown = new Map(inputs.map(({ f, el }) => [f.key, String(el.value ?? '').trim()]));
  const ctx = { airTypes: app.result?.airTypes || null };
  const v = await dialog({
    title: 'Edit a Row', width: 440,
    body: h('div.jp-form',
      h('div.jp-dlg-text', h('b', row.label), ` - ${row.where || row.sheet}`),
      why,
      inputs.map(({ f, el }) => field(f.label, el, hint(f))),
      isGlyphRow(row) ? null : omit.el),
    buttons,
    validate: () => {
      for (const { f, el } of inputs) {
        const t = String(el.value ?? '').trim();
        if (t === shown.get(f.key) && f.type !== 'char') continue;
        const err = fieldError(f, t, row, ctx);
        if (err) return err;
      }
      return null;
    },
  });
  if (v === 'reset') return 'reset';
  if (v === 'forget') return 'forget';
  if (v !== 'save') return null;
  const cells = {};
  for (const { f, el } of inputs) cells[f.key] = String(el.value ?? '').trim();
  return { cells, omit: !!omit.input.checked };
}

/** Which sheet a send takes. choices: sheetChoices(); allowAll: a choice for every sheet at once. -> index | 'all' | null */
export async function planViewDialog(choices, { title = 'Which Sheet', verb = 'Send', current = 0, allowAll = false, note = '' } = {}) {
  const sel = h('select.jp-input',
    choices.map((c) => h('option', { value: String(c.i), selected: c.i === current }, `${c.label} - ${countWords(c.devices, 'device')}, ${countWords(c.runs, 'run')}`)),
    allowAll ? h('option', { value: 'all' }, 'All sheets (one job)') : null);
  const v = await dialog({
    title, width: 520,
    body: h('div.jp-form', field('Sheet', sel, note || null)),
    buttons: [{ label: verb, value: true, primary: true }, { label: 'Cancel', value: null }],
  });
  if (!v) return null;
  return sel.value === 'all' ? 'all' : Number(sel.value);
}

/**
 * Pick Sheets (the step bar's step 3): a box for each sheet the reader found plan views on (sheetChoices with `picked`),
 * with its plan views, devices and runs; Select All / Select None. -> the first plan view of each sheet picked, as the
 * review keeps them ([] when none: the window will not close on none) | null (cancelled)
 */
export async function pickSheetsDialog(choices) {
  const boxes = choices.map((c) => ({ c, ...check(h('span', c.label, h('small', ` - ${countWords(c.devices, 'device')}, ${countWords(c.runs, 'run')}`)), c.picked !== false) }));
  const all = (on) => { for (const b of boxes) b.input.checked = on; };
  const v = await dialog({
    title: 'Pick Sheets', width: 560,
    body: h('div.jp-form',
      h('div.jp-dlg-text', 'The sheets to send. Each sheet is one takeoff: its plan views together, where they are drawn. A view drawn at another scale is a takeoff of its own.'),
      h('div.jp-inline', h('button.jp-btn.small', { type: 'button', onclick: () => all(true) }, 'Select All'), h('button.jp-btn.small', { type: 'button', onclick: () => all(false) }, 'Select None')),
      ...boxes.map((b) => b.el)),
    buttons: [{ label: 'Pick', value: true, primary: true }, { label: 'Cancel', value: null }],
    validate: () => (boxes.some((b) => b.input.checked) ? null : 'Pick at least one sheet'),
  });
  if (!v) return null;
  return boxes.filter((b) => b.input.checked).map((b) => b.c.plans[0]);
}

/** (0.68.0) The scales a plan marked by hand is read at: an architect's scale of a foot, 1/16" to 1/2" (points per foot). */
export const PLAN_SCALES = [['1/16" = 1\'-0"', 4.5], ['3/32" = 1\'-0"', 6.75], ['1/8" = 1\'-0"', 9], ['3/16" = 1\'-0"', 13.5], ['1/4" = 1\'-0"', 18], ['3/8" = 1\'-0"', 27], ['1/2" = 1\'-0"', 36]];

/**
 * Read a Duct Plan (0.68.0): the name and the scale of the plan in the box dragged round it on the sheet. sheet: its
 * number; title, ptPerFt: what the fields start at; read: the scale the engine read in the box ('' none); change: a plan
 * marked before, changed. -> { title, scale, ptPerFt } | null (cancelled)
 */
export async function readPlanDialog({ sheet, title = 'Plan', ptPerFt = 9, read = '', change = false }) {
  const name = h('input.jp-input', { type: 'text', value: title, spellcheck: false, maxLength: 120 });
  const near = PLAN_SCALES.reduce((a, b) => (Math.abs(b[1] - ptPerFt) < Math.abs(a[1] - ptPerFt) ? b : a));
  const sel = h('select.jp-input', PLAN_SCALES.map(([t, v]) => h('option', { value: String(v), selected: v === near[1] }, t)));
  const v = await dialog({
    title: change ? 'Change the Duct Plan' : 'Read a Duct Plan', width: 470,
    body: h('div.jp-form',
      h('div.jp-dlg-text', `What is inside the box on ${sheet} is read as one duct plan at this scale, in place of any plan read there before.`),
      field('Name', name, 'What the takeoff calls this plan'),
      field('Scale', sel, read ? `The scale read inside the box: ${read}` : 'No scale was read inside the box: pick the one the plan is drawn at')),
    buttons: [{ label: change ? 'Read It Again' : 'Read It', value: true, primary: true }, { label: 'Cancel', value: null }],
    validate: () => (String(name.value || '').trim() ? null : 'Give the plan a name'),
  });
  if (!v) return null;
  const ppf = Number(sel.value);
  return { title: String(name.value).trim(), ptPerFt: ppf, scale: (PLAN_SCALES.find(([, x]) => x === ppf) || near)[0] };
}

/** The question the AI is asked for a row, by default. */
export function defaultQuestion(row) {
  if (row.list === 'devices') return 'This is an air device (diffuser or grille) on a mechanical plan, outlined in orange, with its tag nearby: a letter in a diamond, a CFM beside it, maybe TYP n under it. What type letter and CFM does its tag say, and what room is it in?';
  if (row.list === 'runs') return 'This is a duct run on a mechanical plan, inside the orange outline. What size labels are written along it (like 12x10 or 10Ø), and is it supply (SA), return (RA) or exhaust (EA)?';
  if (row.list === 'vavs') return 'This is a VAV box tag on a mechanical plan, outlined in orange. What does the tag say?';
  if (row.list === 'rooms') return 'What room number and room name does the room tag outlined in orange say?';
  if (row.list === 'marks') return 'This is a mark on a duct on a mechanical plan, inside the orange outline. Is a damper or an access panel marked there (a fire damper: a small triangle with FD; a smoke or fire / smoke damper: the same with SD or FSD; a volume damper: a line across the duct with a small hook; BDD; a motorized damper: MOD; AP; a duct coil or heater: its tag, HC-1 or EDH-1)? Say which, and on which duct.';
  if (isGlyphRow(row)) return 'What is the single character in the middle of this picture, outlined in orange? Answer with that one character.';
  return 'This is one row of a schedule on a mechanical drawing. Read each cell of the row outlined in orange, exactly as written.';
}

/** A JSON schema for the AI's answer: the row's fields as text, how sure it is, and a short note. */
export function answerSchema(row) {
  const props = {};
  for (const f of row.fields) props[f.key] = { type: 'string' };
  return {
    type: 'object',
    properties: { values: { type: 'object', properties: props, required: Object.keys(props), additionalProperties: false }, sure: { type: 'boolean' }, note: { type: 'string' } },
    required: ['values', 'sure', 'note'], additionalProperties: false,
  };
}

/**
 * AI Fill: the worker reads every row still to check on the open sheet (a picture of each, the row's own question),
 * or is scored on the rows the person corrected by hand. -> { fill: { model } } | { score: { model } } |
 * { port: true, model } | null. `toCheck` / `corrected` are the counts; models / model / host / port / error as Ask AI.
 */
export async function aiFillDialog(app, { toCheck, corrected, sheet, models, model, host = '', port, error, skipped = 0 }) {
  const sel = h('select.jp-input', models.length
    ? models.map((m) => h('option', { value: m.id, selected: m.id === model }, m.id))
    : h('option', { value: '' }, 'No model to ask'));
  const left = skipped ? ` (${countWords(skipped, 'text embedding model')} left out: ${skipped === 1 ? 'it' : 'they'} cannot read a picture)` : '';
  const where = host ? `the AI server at ${host}:${port}` : `LM Studio on this PC, port ${port}`;
  const status = h('small', error ? `${host ? 'The AI server' : 'LM Studio'} did not answer: ${error}. Start its server (LM Studio's Developer tab) with the worker model loaded, e.g. Qwen3.5-9B.` : `${where}: ${countWords(models.length, 'model')}${left}`);
  const fill = h('input', { type: 'radio', name: 'tk-aifill', value: 'fill', checked: toCheck > 0 });
  const score = h('input', { type: 'radio', name: 'tk-aifill', value: 'score', checked: toCheck === 0 && corrected > 0 });
  if (!toCheck) fill.disabled = true;
  if (!corrected) score.disabled = true;
  // a choice with nothing behind it is greyed with its words (the kit greys the box alone)
  const choice = (input, words) => h(`label.jp-chk.row${input.disabled ? '.tk-off' : ''}`, input, h('span', words));
  const v = await dialog({
    title: 'AI Fill',
    width: 560,
    body: h('div.jp-form',
      h('div.jp-dlg-text', h('b', sheet || 'This set'), h('br'), h('small', 'The AI reads one row at a time from a picture of the sheet and never counts. What it fills in stays marked to check until you Accept it.')),
      choice(fill, toCheck ? `Fill the ${countWords(toCheck, 'row')} still to check on this sheet` : 'Nothing to check on this sheet'),
      choice(score, corrected ? `Score it on the ${countWords(corrected, 'row')} you corrected yourself (every sheet)` : 'Score it on the rows you corrected (none yet: correct a row with Edit first)'),
      field('Model', sel, status)),
    buttons: [{ label: 'Start', value: 'start', primary: true }, { label: 'Server…', value: 'port' }, { label: 'Cancel', value: null }],
    validate: (val) => (val === 'start' && !sel.value ? 'Load a model in LM Studio first' : (val === 'start' && fill.disabled && score.disabled ? 'Nothing to fill or score' : null)),
  });
  if (!v) return null;
  if (v === 'port') return { port: true, model: sel.value };
  return score.checked && !score.disabled ? { score: { model: sel.value } } : { fill: { model: sel.value } };
}

/**
 * The score of one AI answer against a row the person corrected: per field right (the same value, spaces and case
 * aside), blank (the AI gave nothing) or wrong - only the fields the person changed count.
 */
export function scoreAnswer(row, corrected, values) {
  const norm = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, '');
  const out = { right: 0, wrong: 0, blank: 0, fields: [] };
  for (const f of row.fields) {
    if (!(f.key in corrected)) continue;
    const want = norm(corrected[f.key]), got = norm(values?.[f.key]);
    const kind = !got ? 'blank' : got === want ? 'right' : 'wrong';
    out[kind]++;
    out.fields.push({ key: f.key, label: f.label, want: corrected[f.key], got: values?.[f.key] ?? '', kind });
  }
  return out;
}

export { askMessages };

/**
 * Ask AI: the picture the AI is shown, the answers so far, the model, the question. Its buttons: Ask (once there is an
 * answer: Use This Answer, Ask Again; once there are earlier answers: Start Over, which forgets them), Server… (where LM Studio
 * answers), Cancel. The earlier questions go to the model with a new one: a follow-up keeps the row's conversation.
 * `question` is what was typed last (kept across Port… and a failed ask); otherwise the last question asked, or the
 * standard one.
 * `skipped`: how many text embedding models LM Studio has loaded (they cannot read a picture: not offered).
 * -> { ask: { model, question } } | { use: answer } | { port: true, model, question } | { reset: true, model, question } | null
 */
export async function askAiDialog(app, row, { picture, models, port, host = '', error, notice = '', model, thread = [], lastAnswer, question = null, skipped = 0 }) {
  const pic = h('div.jp-rp-thumbs', picture ? h('div.jp-rp-th.tk-aipic', picture, h('span', 'What the AI is shown: the part outlined in orange')) : h('div.jp-rp-th', h('i'), h('span', 'No picture of the sheet')));
  const list = h('div.jp-thread');
  if (!thread.length) list.append(h('div.jp-empty-list', 'No answers yet. The AI only reads this one row; it never counts.'));
  for (const t of thread) {
    list.append(h('div.jp-reply', h('div.jp-reply-head', h('b', 'You'), h('small', fmtDate(t.at))), h('div.jp-reply-text', t.q)));
    list.append(h('div.jp-reply', h('div.jp-reply-head', h('b', t.model || 'AI'), h('small', endWords(t.end) ? `${fmtDate(t.at)} · ${endWords(t.end)}` : fmtDate(t.at))), h('div.jp-reply-text', t.a)));
  }
  const sel = h('select.jp-input', models.length
    ? models.map((m) => h('option', { value: m.id, selected: m.id === model }, m.id))
    : h('option', { value: '' }, 'No model to ask'));
  // the models it can ask (a text embedding model cannot read a picture: left out, and said so)
  const left = skipped ? ` (${countWords(skipped, 'text embedding model')} left out: ${skipped === 1 ? 'it cannot' : 'they cannot'} read a picture)` : '';
  const where = host ? `the AI server at ${host}:${port}` : `LM Studio on this PC, port ${port}`;
  const status = h('small', error ? `${host ? 'The AI server' : 'LM Studio'} did not answer: ${error}. Start its server (LM Studio's Developer tab) with the worker model loaded, e.g. Qwen3.5-9B.` : notice || `${where}: ${countWords(models.length, 'model')}${left}`);
  const q = h('textarea.jp-input', { rows: 3 }, question ?? (thread.length ? thread[thread.length - 1].q : defaultQuestion(row)));
  const buttons = [];
  if (lastAnswer) buttons.push({ label: 'Use This Answer', value: 'use', primary: true }, { label: 'Ask Again', value: 'ask' });
  else buttons.push({ label: 'Ask', value: 'ask', primary: true });
  if (thread.length) buttons.push({ label: 'Start Over', value: 'reset' });
  buttons.push({ label: 'Server…', value: 'port' }, { label: 'Cancel', value: null });
  const v = await dialog({
    title: 'Ask AI', width: 560,
    body: h('div.jp-form',
      h('div.jp-dlg-text', h('b', row.label), ` - ${row.where || row.sheet}`, h('br'), h('small', 'The answer fills the row only when you use it, and the row stays marked to check until you Accept it.')),
      pic, list,
      field('Model', sel, status),
      field('Your question', q)),
    buttons,
  });
  if (v === 'use') return { use: lastAnswer };
  if (v === 'port') return { port: true, model: sel.value, question: String(q.value || '') };
  if (v === 'reset') return { reset: true, model: sel.value, question: String(q.value || '') };
  if (v === 'ask') return { ask: { model: sel.value, question: String(q.value || '').trim() || defaultQuestion(row) } };
  return null;
}
