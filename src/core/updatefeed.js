// The update address typed in Preferences > Updates: pure, so Node tests compare it with the desktop side's own rule
// (electron/updates.cjs cleanFeed, which the check itself uses).

/** A typed update address that cannot be used, in plain words (electron/updates.cjs cleanFeed says the same), or ''. */
export function feedProblem(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (/^\\\\|^[a-z]:[\\/]/i.test(s)) return 'A folder needs a web address: run feed_server.py on this PC and use http://127.0.0.1:8475/, or give an https:// address';
  let u;
  try { u = new URL(s); } catch { return 'The update address must start with http:// or https://'; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'The update address must start with http:// or https://';
  if (u.username || u.password) return 'The update address may not hold a user name or password';
  if (u.protocol === 'http:' && !/^(localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|\[::1\])$/i.test(u.hostname)) return 'An http:// update address can only be this PC (http://127.0.0.1:8475/): any other address must start with https://';
  return '';
}


/**
 * What a "Check for Updates" found, for a toast: {text, kind, ms} or null (a ready update shows itself on Home).
 * Home's footer and Preferences > Updates say the same.
 */
export function checkWords(v) {
  if (!v) return null;
  if (v.failed || v.status === 'error') return { text: v.message, kind: 'error', ms: 7000 };
  if (v.status === 'off') return { text: v.message, kind: 'warn', ms: 6000 };
  if (v.status === 'none') return { text: `AlmostCAD ${v.installed} is up to date`, kind: 'ok', ms: 3500 };
  if (v.status === 'downloading') return { text: `AlmostCAD ${v.version} was found: it downloads in the background`, kind: 'ok', ms: 5000 };
  return null;
}
