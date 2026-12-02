// What Home shows, as plain rules (Node-tested in test/homedata.test.mjs): when a file was last touched in shop words, the
// Activity list from what the hub really saw, and the search over a file list. No page, no clock of its own: the caller
// passes `now`.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** "9:42 AM" */
export function clockWords(time) {
  const d = new Date(time);
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "today, 9:42 AM", "yesterday", "Nov 24" (with the year when it is not this one); '' when the time is not known. */
export function whenWords(time, now = Date.now()) {
  const t = Number(time);
  if (!t) return '';
  const days = Math.round((startOfDay(now) - startOfDay(t)) / 86400000);
  if (days === 0) return `today, ${clockWords(t)}`;
  if (days === 1) return 'yesterday';
  const d = new Date(t);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}${d.getFullYear() === new Date(now).getFullYear() ? '' : `, ${d.getFullYear()}`}`;
}

/** The group a day goes under in Activity: Today, Yesterday, or the date. */
export function dayLabel(time, now = Date.now()) {
  const days = Math.round((startOfDay(now) - startOfDay(time)) / 86400000);
  if (days === 0) return 'TODAY';
  if (days === 1) return 'YESTERDAY';
  return whenWords(time, now).toUpperCase();
}

/**
 * Activity: only what the hub really saw. `recent` = every program's recent files ({ name, path, time, program }: a file
 * goes to the top of its list when it is opened or saved), `sends` = jobs sent to AlmostCAM in this run ({ name, time }).
 * -> [{ kind: 'file' | 'cam', text, sub (program, time), time, program }] newest first, at most `max`.
 */
export function buildActivity(recent, sends, { now = Date.now(), nameOf = (id) => id, max = 12 } = {}) {
  const out = [];
  for (const r of Array.isArray(recent) ? recent : []) {
    if (!r || !r.name || !Number(r.time)) continue;
    out.push({ kind: 'file', text: `Opened or saved: ${r.name}`, sub: `${nameOf(r.program)}, ${clockWords(r.time)}`, time: Number(r.time), program: r.program, path: r.path });
  }
  for (const s of Array.isArray(sends) ? sends : []) {
    if (!s || !s.name || !Number(s.time)) continue;
    out.push({ kind: 'cam', text: `Sent to AlmostCAM: ${s.name}`, sub: clockWords(s.time), time: Number(s.time), program: 'jductcam' });
  }
  return out.sort((a, b) => b.time - a.time).slice(0, max);
}

/** The files whose name holds every word of the search (any case); the list as it is when the search is empty. */
export function filterFiles(files, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return files;
  return files.filter((f) => words.every((w) => String(f.name || '').toLowerCase().includes(w)));
}
