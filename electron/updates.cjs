'use strict';
/**
 * JDcad updates: JDcad checks the update address by itself (10 s after it starts, then every
 * 4 hours, or when asked), downloads a new version quietly in the background, then says it is ready (a mark on the tab
 * strip, a banner on Home). Nothing installs until the user clicks Restart and Update: every program asks about its
 * unsaved work first, then JDcad closes, the installer runs silently and JDcad opens again on the new version, which
 * shows What's New once. "Remind Me Tomorrow" hides the banner for a day; an update is never forced.
 *
 * The engine is electron-updater (NSIS, per user): the update address holds <channel>.yml + AlmostCAD-Setup-<v>.exe +
 * .blockmap (tools/build-installer.mjs makes them, tools/publish-update.mjs copies them into the update folder,
 * tools/feed_server.py serves a folder). Settings: JDcad's Preferences > Updates (prefs.json updateAuto / updateChannel
 * / updateFeed); what the hub remembers (snooze, What's New, the last version that ran) is in hub.json `update`.
 * Before a new version first runs, the settings files are copied to userData/backups/<old version>/.
 *
 * Pure rules at the top (tested in Node); `createUpdates` drives an electron-updater instance (or a stand-in in tests).
 */
const fs = require('node:fs');
const path = require('node:path');

const CHECK_DELAY_MS = 10 * 1000; // after start-up, so the first check never slows JDcad's own start
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;
const SNOOZE_MS = 24 * 60 * 60 * 1000; // Remind Me Tomorrow
const CHANNELS = ['latest', 'beta']; // everyone / testers (<channel>.yml in the update folder)
const KEEP_BACKUPS = 5;
const NOTES_MAX = 4000;

/**
 * (0.112) Only this PC is reached over plain http:// (the home test feed, feed_server.py on 127.0.0.1:8475): any other
 * address must be https://, so nobody on the way can hand over another installer with its own latest.yml (the installer
 * is not code-signed; electron-updater checks the download against latest.yml's sha512, and install() checks it again).
 */
const isLoopback = (host) => /^(localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|\[::1\])$/i.test(String(host || ''));
const HTTP_WORDS = 'An http:// update address can only be this PC (http://127.0.0.1:8475/): any other address must start with https://';

/** Preferences > Updates "Update address": '' = the one this build came with. -> { url } or { error } (plain words). */
function cleanFeed(v) {
  const s = String(v ?? '').trim();
  if (!s) return { url: '' };
  if (/^\\\\|^[a-z]:[\\/]/i.test(s)) return { error: 'A folder needs a web address: run feed_server.py on this PC and use http://127.0.0.1:8475/, or give an https:// address' };
  let u;
  try { u = new URL(s); } catch { return { error: 'The update address must start with http:// or https://' }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { error: 'The update address must start with http:// or https://' };
  if (u.username || u.password) return { error: 'The update address may not hold a user name or password' };
  if (u.protocol === 'http:' && !isLoopback(u.hostname)) return { error: HTTP_WORDS };
  return { url: u.href.endsWith('/') ? u.href : `${u.href}/` };
}

const cleanChannel = (v) => (v === 'beta' ? 'beta' : 'latest');

/** The update settings out of JDcad's prefs.json. */
function updateSettings(prefs) {
  const p = prefs && typeof prefs === 'object' ? prefs : {};
  const feed = cleanFeed(p.updateFeed);
  return { auto: p.updateAuto !== false, channel: cleanChannel(p.updateChannel), feed: feed.url || '', feedError: feed.error || '' };
}

/** The update address a build came with: `url:` of resources/app-update.yml (written by electron-builder). */
function builtinFeed(ymlText) {
  const m = /^url:\s*['"]?([^'"\r\n]+?)['"]?\s*$/m.exec(String(ymlText || ''));
  return m ? cleanFeed(m[1]).url || '' : '';
}

/** Release notes as plain text: electron-updater gives a string (maybe HTML) or [{version, note}]. */
function notesText(releaseNotes) {
  let s = releaseNotes;
  if (Array.isArray(s)) s = s.map((n) => (n && typeof n === 'object' ? n.note : n)).filter(Boolean).join('\n');
  s = String(s ?? '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|h\d)>/gi, '\n').replace(/<li[^>]*>/gi, '- ').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return s.length > NOTES_MAX ? `${s.slice(0, NOTES_MAX - 1).trimEnd()}…` : s;
}

/**
 * hub.json `update`: { snooze: {version, until} | null, whatsNew: {version, notes, shown} | null, lastVersion, next? }.
 * next (0.77.0): {version, notes} of an update downloaded while the running version's What's New was still open - it
 * waits there, so that note stays until its OK, and is the What's New once that update runs.
 */
function cleanUpdateMemo(v) {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const sn = o.snooze && typeof o.snooze === 'object' ? o.snooze : null;
  const wn = o.whatsNew && typeof o.whatsNew === 'object' ? o.whatsNew : null;
  const nx = o.next && typeof o.next === 'object' ? o.next : null;
  return {
    snooze: sn && typeof sn.version === 'string' && Number.isFinite(sn.until) ? { version: sn.version, until: sn.until } : null,
    whatsNew: wn && typeof wn.version === 'string' ? { version: wn.version, notes: notesText(wn.notes), shown: wn.shown === true } : null,
    lastVersion: typeof o.lastVersion === 'string' ? o.lastVersion : '',
    ...(nx && typeof nx.version === 'string' ? { next: { version: nx.version, notes: notesText(nx.notes) } } : {}),
  };
}

/** A What's New that is for this version and not closed yet (the memo's whatsNew, or the update that waited as next). */
const openNote = (w, installed) => !!w && w.version === installed && !w.shown;

const snoozed = (memo, version, now) => !!(memo && memo.snooze && memo.snooze.version === version && now < memo.snooze.until);

/**
 * What the hub draws: { status, version, percent, notes, snoozed, installed, whatsNew, message, checkedAt, channel }.
 * status: 'off' (this copy cannot update itself) | 'idle' | 'checking' | 'none' (up to date) | 'downloading' | 'ready' |
 * 'error'. whatsNew = {version, notes} once this version runs after an update, until it is closed.
 */
function updateView(st, memo, installed, now) {
  const s = st || {};
  const m = memo || cleanUpdateMemo(null);
  const cur = [m.whatsNew, m.next].find((w) => openNote(w, installed));
  const wn = cur ? { version: cur.version, notes: cur.notes } : null;
  return {
    status: s.status || 'idle',
    version: s.version || '',
    percent: Math.max(0, Math.min(100, Math.round(Number(s.percent) || 0))),
    notes: s.notes || '',
    snoozed: s.status === 'ready' && snoozed(m, s.version, now),
    installed: String(installed || ''),
    whatsNew: wn,
    message: s.message || '',
    checkedAt: s.checkedAt || 0,
    channel: s.channel || 'latest',
  };
}

/** An error from electron-updater in a few plain words (the full text goes to update.log). */
function errorWords(err) {
  const msg = String((err && err.message) || err || '');
  const code = (err && err.code) || '';
  if (/ENOTFOUND|EAI_AGAIN|ERR_NAME_NOT_RESOLVED/.test(msg + code)) return 'The update address could not be found (check the address and the network).';
  if (/ECONNREFUSED|ERR_CONNECTION_REFUSED/.test(msg + code)) return 'Nothing answered at the update address (is the update server running?).';
  if (/ETIMEDOUT|ERR_TIMED_OUT|ESOCKETTIMEDOUT|timeout/i.test(msg + code)) return 'The update address did not answer in time.';
  if (/ERR_INTERNET_DISCONNECTED|ENETUNREACH|ERR_NETWORK_CHANGED|ERR_ADDRESS_UNREACHABLE/.test(msg + code)) return 'This PC is not connected to the network.';
  if (/404|Cannot find .*\.yml|ERR_UPDATER_CHANNEL_FILE_NOT_FOUND/.test(msg + code)) return 'No AlmostCAD update was found at the update address.';
  if (/sha512 checksum mismatch|ERR_CHECKSUM/i.test(msg + code)) return 'The downloaded update was damaged; it will be downloaded again.';
  if (/ENOSPC/.test(msg + code)) return 'The disk is full: the update could not be saved.';
  return 'The update check did not work. Details are in update.log.';
}

/**
 * Copies the settings files (userData/*.json) to userData/backups/<lastVersion>/ when a different version runs than the
 * last time. Keeps the newest KEEP_BACKUPS backups. Returns the backup folder, or '' when there was nothing to do.
 */
function backupSettings(userData, lastVersion, version, now = Date.now()) {
  if (!lastVersion || lastVersion === version) return '';
  const safe = String(lastVersion).replace(/[^0-9A-Za-z.+-]/g, '_');
  const root = path.join(userData, 'backups');
  const dir = path.join(root, safe);
  fs.mkdirSync(dir, { recursive: true });
  let n = 0;
  for (const ent of fs.readdirSync(userData, { withFileTypes: true })) {
    if (!ent.isFile() || !/\.json$/i.test(ent.name)) continue;
    fs.copyFileSync(path.join(userData, ent.name), path.join(dir, ent.name));
    n++;
  }
  fs.writeFileSync(path.join(dir, 'backup-info.json'), JSON.stringify({ from: lastVersion, to: version, at: new Date(now).toISOString(), files: n }, null, 2));
  const all = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory())
    .map((e) => ({ dir: path.join(root, e.name), t: fs.statSync(path.join(root, e.name)).mtimeMs })).sort((a, b) => b.t - a.t);
  for (const old of all.slice(KEEP_BACKUPS)) fs.rmSync(old.dir, { recursive: true, force: true });
  return dir;
}

/** update.log in userData: appended, started again when it passes 1 MB. */
function fileLogger(file) {
  const write = (level, args) => {
    try {
      if (fs.existsSync(file) && fs.statSync(file).size > 1024 * 1024) fs.renameSync(file, `${file}.old`);
      const text = args.map((a) => (a instanceof Error ? a.stack || a.message : typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
      fs.appendFileSync(file, `${new Date().toISOString()} ${level} ${text}\n`);
    } catch { /* the log never breaks an update */ }
  };
  return { info: (...a) => write('info', a), warn: (...a) => write('warn', a), error: (...a) => write('error', a), debug: () => {} };
}

/**
 * What 'update-downloaded' says of the file it downloaded: { file, sha512 } (the files entry with the downloaded file's
 * name, else the top-level sha512 of latest.yml), or null when it names no file.
 */
function downloadedOf(info) {
  const file = info && typeof info.downloadedFile === 'string' ? info.downloadedFile : '';
  if (!file) return null;
  const base = path.basename(file).toLowerCase();
  const entry = (Array.isArray(info.files) ? info.files : []).find((f) => f && typeof f.url === 'string' && path.basename(decodeURIComponent(f.url.split(/[?#]/)[0])).toLowerCase() === base);
  const sha512 = (entry && entry.sha512) || (info.path && path.basename(String(info.path)).toLowerCase() === base ? info.sha512 : '') || '';
  return { file, sha512: typeof sha512 === 'string' ? sha512 : '' };
}

/** The file's sha512 (base64, as latest.yml writes it). */
function sha512Of(file) {
  return new Promise((resolve, reject) => {
    const h = require('node:crypto').createHash('sha512');
    fs.createReadStream(file).on('error', reject).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('base64')));
  });
}

/** '' when the downloaded installer is the one latest.yml names, else why not (it is then never run). */
async function checkDownloaded(d) {
  if (!d || !d.file) return 'no downloaded file was named';
  if (!d.sha512) return `latest.yml gives no sha512 for ${path.basename(d.file)}`;
  let got;
  try { got = await sha512Of(d.file); } catch (err) { return `${path.basename(d.file)} could not be read (${err.code || err.message})`; }
  const want = /^[0-9a-f]{128}$/i.test(d.sha512) ? Buffer.from(d.sha512, 'hex').toString('base64') : d.sha512;
  return got === want ? '' : `${path.basename(d.file)} is not the file latest.yml names (sha512 differs)`;
}

/**
 * The update controller. `updater` is electron-updater's NsisUpdater (or a stand-in with the same events and methods).
 *   opts.readSettings() -> Promise<{auto, channel, feed}>   Preferences > Updates (feed '' = builtin)
 *   opts.builtin        the update address this build came with ('' = none)
 *   opts.memo()/opts.saveMemo(memo)   hub.json `update`
 *   opts.canInstall()   -> Promise<bool>: every program agreed to close (their own Save questions)
 *   opts.beforeInstall()                 stop what the hub started (JDuctCAM), let the window close without asking
 *   opts.onChange(view) opts.log        logger {info, warn, error}
 *   opts.off            a reason when this copy cannot update itself (a dev run): status 'off', nothing runs
 *   opts.timers         { setTimeout, clearTimeout, setInterval, clearInterval, now } (tests)
 */
function createUpdates(opts) {
  const o = opts || {};
  const u = o.updater;
  const T = { setTimeout, clearTimeout, setInterval, clearInterval, now: Date.now, ...(o.timers || {}) };
  const log = o.log || { info() {}, warn() {}, error() {} };
  const st = { status: o.off ? 'off' : 'idle', version: '', percent: 0, notes: '', message: o.off || '', checkedAt: 0, channel: 'latest' };
  let feedNow = null;
  let checking = null;
  let first = null;
  let every = null;
  let installing = false;
  let downloaded = null; // { file, sha512 } of the update that is ready (install checks it again before it runs)

  const view = () => updateView(st, o.memo ? o.memo() : null, o.installed || '', T.now());
  const changed = () => { if (o.onChange) o.onChange(view()); };
  const set = (patch) => {
    Object.assign(st, patch);
    changed();
  };

  async function applySettings(override) {
    const s = { ...(await o.readSettings()) };
    if (override && typeof override === 'object') {
      // Preferences > Updates checks the channel shown on its page before OK; the update address comes only from the
      // saved settings (or the build), never from a page (0.112)
      if ('channel' in override) s.channel = cleanChannel(override.channel);
    }
    if (s.feedError) throw Object.assign(new Error(s.feedError), { code: 'JD_BAD_FEED' });
    const url = s.feed || o.builtin || '';
    if (!url) throw Object.assign(new Error('This copy of AlmostCAD has no update address. Set one in Preferences > Updates.'), { code: 'JD_NO_FEED' });
    if (url !== feedNow) {
      u.setFeedURL({ provider: 'generic', url, useMultipleRangeRequest: false });
      feedNow = url;
    }
    if (u.channel !== s.channel) u.channel = s.channel;
    u.allowDowngrade = false; // setting a channel turns it on; a test channel never takes a copy back
    st.channel = s.channel;
    return s;
  }

  /** One check (automatic or asked for). Resolves with the view; a manual check reports what it found. */
  function check({ manual = false, override = null } = {}) {
    if (st.status === 'off') return Promise.resolve(view());
    if (checking) return checking;
    if (st.status === 'downloading' || installing) return Promise.resolve(view());
    checking = (async () => {
      const keepReady = st.status === 'ready';
      // asking again brings back an update Remind Me Tomorrow put away (the banner is the answer to the check)
      if (manual && keepReady && o.memo && o.saveMemo && o.memo().snooze) o.saveMemo({ ...o.memo(), snooze: null });
      try {
        await applySettings(override);
        if (!keepReady) set({ status: 'checking', message: '' });
        const r = await u.checkForUpdates();
        st.checkedAt = T.now();
        if (!r || !r.updateInfo || !r.isUpdateAvailable) {
          if (!keepReady) set({ status: 'none', version: '', percent: 0, notes: '', message: '' });
          else changed();
        }
        // a found update reports itself through the events (downloading -> ready)
      } catch (err) {
        log.error('check failed:', err);
        st.checkedAt = T.now();
        const words = err && (err.code === 'JD_NO_FEED' || err.code === 'JD_BAD_FEED') ? err.message : errorWords(err);
        if (keepReady) changed();
        else if (st.status !== 'downloading') set({ status: 'error', message: words });
        if (manual) return { ...view(), message: words, failed: true };
      } finally {
        checking = null;
      }
      return view();
    })();
    return checking;
  }

  function start() {
    if (st.status === 'off') {
      changed();
      return;
    }
    u.autoDownload = true; // quietly, in the background
    u.autoInstallOnAppQuit = false; // installs only when the user clicks (a shutdown could cut an install-on-quit short)
    u.allowPrerelease = false;
    u.disableWebInstaller = true; // a full installer every time (no web installer)
    u.allowDowngrade = false;
    if (o.log) u.logger = o.log;
    u.on('checking-for-update', () => log.info('checking'));
    u.on('update-available', (info) => {
      log.info('found', info && info.version);
      if (st.status === 'ready' && info && info.version === st.version) return;
      set({ status: 'downloading', version: (info && info.version) || '', percent: 0, notes: notesText(info && info.releaseNotes), message: '' });
    });
    u.on('update-not-available', () => log.info('up to date'));
    u.on('download-progress', (p) => {
      if (st.status !== 'downloading') return;
      const pct = Math.round(Number(p && p.percent) || 0);
      if (pct !== st.percent) set({ percent: pct });
    });
    u.on('update-downloaded', (info) => {
      const version = (info && info.version) || st.version;
      const notes = notesText(info && info.releaseNotes) || st.notes;
      log.info('downloaded', version);
      downloaded = downloadedOf(info);
      if (o.memo && o.saveMemo) {
        const m = o.memo();
        // (0.77.0) the running version's What's New still open: it stays until its OK and this one waits as next (written
        // over at once, the note went and the banner's first button, under the pointer, became Restart and Update)
        const { next: _old, ...rest } = m;
        o.saveMemo(openNote(m.whatsNew, o.installed || '') ? { ...m, next: { version, notes } } : { ...rest, whatsNew: { version, notes, shown: false } });
      }
      set({ status: 'ready', version, notes, percent: 100, message: '' });
    });
    u.on('error', (err) => {
      log.error('updater:', err);
      if (st.status === 'downloading') set({ status: 'error', message: errorWords(err), percent: 0 });
    });
    // (0.77.0) the update suite gives a later first check (o.firstDelay): a busy machine took longer than 10 s to start
    first = T.setTimeout(async () => {
      first = null;
      if ((await o.readSettings()).auto) await check();
    }, o.firstDelay > 0 ? o.firstDelay : CHECK_DELAY_MS);
    every = T.setInterval(async () => {
      if ((await o.readSettings()).auto) await check();
    }, CHECK_EVERY_MS);
    changed();
  }

  /** Restart and Update: every program's own Save question first; false (with a reason) when it did not go ahead. */
  async function install() {
    if (st.status !== 'ready' || installing) return { ok: false, reason: st.status === 'ready' ? 'busy' : 'not-ready' };
    installing = true;
    try {
      // the installer is not code-signed: the file that runs must be the one latest.yml names (its sha512), checked here
      // again right before it runs (electron-updater checked it when it downloaded it)
      const bad = await checkDownloaded(downloaded);
      if (bad) {
        log.error('install refused:', bad);
        set({ status: 'error', message: 'The downloaded update was damaged; it will be downloaded again.', percent: 0 });
        return { ok: false, reason: 'damaged' };
      }
      if (o.canInstall && !(await o.canInstall())) return { ok: false, reason: 'cancelled' };
      if (o.beforeInstall) await o.beforeInstall();
      log.info('installing', st.version);
      u.quitAndInstall(true, true); // silent, JDcad opens again afterwards
      return { ok: true };
    } catch (err) {
      log.error('install failed:', err);
      set({ status: 'error', message: 'The update could not start. Details are in update.log.' });
      return { ok: false, reason: 'error' };
    } finally {
      installing = false;
    }
  }

  function later() {
    if (st.status !== 'ready' || !o.memo || !o.saveMemo) return view();
    o.saveMemo({ ...o.memo(), snooze: { version: st.version, until: T.now() + SNOOZE_MS } });
    changed();
    return view();
  }

  function closeWhatsNew() {
    if (!o.memo || !o.saveMemo) return view();
    const m = o.memo();
    const inst = o.installed || '';
    if (!openNote(m.whatsNew, inst) && openNote(m.next, inst)) {
      // (0.77.0) the update that waited as next is the version running: its note is the one closed
      const { next, ...rest } = m;
      o.saveMemo({ ...rest, whatsNew: { version: next.version, notes: next.notes, shown: true } });
    } else if (m.whatsNew) o.saveMemo({ ...m, whatsNew: { ...m.whatsNew, shown: true } });
    changed();
    return view();
  }

  function stop() {
    if (first) T.clearTimeout(first);
    if (every) T.clearInterval(every);
    first = every = null;
  }

  return { start, stop, check, install, later, closeWhatsNew, view };
}

module.exports = {
  CHECK_DELAY_MS, CHECK_EVERY_MS, SNOOZE_MS, CHANNELS, KEEP_BACKUPS,
  cleanFeed, cleanChannel, updateSettings, builtinFeed, notesText, cleanUpdateMemo, updateView, errorWords,
  backupSettings, fileLogger, createUpdates, downloadedOf, checkDownloaded, isLoopback,
};
