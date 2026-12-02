// AlmostCAD updates (electron/updates.cjs): the pure rules and the controller driven by a stand-in for electron-updater;
// tools/build-installer.mjs's configuration and tools/publish-update.mjs's channel files.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const U = require('../electron/updates.cjs');
const hub = require('../electron/hub.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jdcad-upd-'));

test('cleanFeed: http(s) only, a slash at the end, folders and passwords refused in plain words', () => {
  assert.deepEqual(U.cleanFeed(''), { url: '' });
  assert.deepEqual(U.cleanFeed('  '), { url: '' });
  assert.deepEqual(U.cleanFeed('http://127.0.0.1:8475'), { url: 'http://127.0.0.1:8475/' });
  assert.deepEqual(U.cleanFeed('http://localhost:8475/'), { url: 'http://localhost:8475/' });
  assert.deepEqual(U.cleanFeed('http://[::1]:8475/'), { url: 'http://[::1]:8475/' });
  assert.deepEqual(U.cleanFeed('https://shop-pc:8475'), { url: 'https://shop-pc:8475/' });
  assert.deepEqual(U.cleanFeed('https://updates.example.com/jdcad/'), { url: 'https://updates.example.com/jdcad/' });
  // (0.112) plain http:// only to this PC: anyone on the way could hand over another installer with its own latest.yml
  for (const v of ['http://shop-pc:8475', 'http://192.168.1.20:8475/', 'http://updates.example.com/', 'http://127.0.0.1.example.com/', 'http://localhost.example.com/']) {
    assert.match(U.cleanFeed(v).error, /can only be this PC .*https:\/\//, v);
  }
  assert.match(U.cleanFeed('\\\\SHOP-PC\\AlmostCAD-updates').error, /folder needs a web address/);
  assert.match(U.cleanFeed('C:\\updates').error, /folder needs a web address/);
  assert.match(U.cleanFeed('ftp://x/').error, /http:\/\/ or https:\/\//);
  assert.match(U.cleanFeed('shop-pc:8475').error, /http:\/\/ or https:\/\//);
  assert.match(U.cleanFeed('http://me:pw@shop-pc/').error, /user name or password/);
});

test('updateSettings: defaults on, everyone, the built-in address; a bad address is reported, not used', () => {
  assert.deepEqual(U.updateSettings({}), { auto: true, channel: 'latest', feed: '', feedError: '' });
  assert.deepEqual(U.updateSettings(null), { auto: true, channel: 'latest', feed: '', feedError: '' });
  assert.deepEqual(U.updateSettings({ updateAuto: false, updateChannel: 'beta', updateFeed: 'https://a:1' }), { auto: false, channel: 'beta', feed: 'https://a:1/', feedError: '' });
  assert.equal(U.updateSettings({ updateChannel: 'nightly' }).channel, 'latest');
  const bad = U.updateSettings({ updateFeed: '\\\\pc\\share' });
  assert.equal(bad.feed, '');
  assert.match(bad.feedError, /web address/);
});

test('builtinFeed reads app-update.yml as electron-builder writes it', () => {
  const yml = 'provider: generic\nurl: http://127.0.0.1:8475/\nchannel: latest\nuseMultipleRangeRequest: false\nupdaterCacheDirName: jdcad-updater\n';
  assert.equal(U.builtinFeed(yml), 'http://127.0.0.1:8475/');
  assert.equal(U.builtinFeed("provider: generic\nurl: 'https://x.example/j'\r\n"), 'https://x.example/j/');
  assert.equal(U.builtinFeed(''), '');
});

test('notesText: plain text from a string, HTML or a list of notes; long notes are cut', () => {
  assert.equal(U.notesText('Fixed the nest.\r\nFaster PDF pages.'), 'Fixed the nest.\nFaster PDF pages.');
  assert.equal(U.notesText('<p>One &amp; two</p><ul><li>A</li><li>B</li></ul>'), 'One & two\n- A\n- B');
  assert.equal(U.notesText([{ version: '1', note: 'first' }, { version: '2', note: 'second' }]), 'first\nsecond');
  assert.equal(U.notesText(null), '');
  const long = U.notesText('x'.repeat(5000));
  assert.equal(long.length, 4000);
  assert.ok(long.endsWith('…'));
});

test('cleanUpdateMemo keeps what is valid and hub.json carries it', () => {
  assert.deepEqual(U.cleanUpdateMemo(null), { snooze: null, whatsNew: null, lastVersion: '' });
  const m = U.cleanUpdateMemo({ snooze: { version: '1.2.0', until: 5 }, whatsNew: { version: '1.2.0', notes: '<b>x</b>', shown: 1 }, lastVersion: '1.1.0', junk: 1 });
  assert.deepEqual(m, { snooze: { version: '1.2.0', until: 5 }, whatsNew: { version: '1.2.0', notes: 'x', shown: false }, lastVersion: '1.1.0' });
  assert.deepEqual(U.cleanUpdateMemo({ snooze: { version: 1, until: 'x' } }).snooze, null);
  assert.deepEqual(hub.cleanHubPrefs({ update: { lastVersion: '0.15.3' } }).update, { snooze: null, whatsNew: null, lastVersion: '0.15.3' });
  assert.deepEqual(hub.cleanHubPrefs(null).update, { snooze: null, whatsNew: null, lastVersion: '' });
});

test('updateView: snoozed only for the version snoozed and only until then; What\'s New once on its version', () => {
  const memo = { snooze: { version: '1.2.0', until: 1000 }, whatsNew: { version: '1.1.0', notes: 'n', shown: false }, lastVersion: '' };
  const v = U.updateView({ status: 'ready', version: '1.2.0' }, memo, '1.1.0', 500);
  assert.equal(v.snoozed, true);
  assert.deepEqual(v.whatsNew, { version: '1.1.0', notes: 'n' });
  assert.equal(U.updateView({ status: 'ready', version: '1.2.0' }, memo, '1.1.0', 1000).snoozed, false); // the day is up
  assert.equal(U.updateView({ status: 'ready', version: '1.3.0' }, memo, '1.1.0', 500).snoozed, false); // a newer one shows
  assert.equal(U.updateView({ status: 'ready', version: '1.2.0' }, memo, '1.0.0', 500).whatsNew, null); // the install did not happen
  assert.equal(U.updateView({ status: 'ready' }, { ...memo, whatsNew: { ...memo.whatsNew, shown: true } }, '1.1.0', 0).whatsNew, null);
  assert.equal(U.updateView({ status: 'downloading', percent: 140.2 }, memo, '1', 0).percent, 100);
});

test('errorWords: the usual failures in plain words', () => {
  assert.match(U.errorWords(Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:8475'), { code: 'ECONNREFUSED' })), /Nothing answered/);
  assert.match(U.errorWords(new Error('getaddrinfo ENOTFOUND shop-pc')), /could not be found/);
  assert.match(U.errorWords(new Error('net::ERR_INTERNET_DISCONNECTED')), /not connected/);
  assert.match(U.errorWords(new Error('Cannot find latest.yml in the latest release artifacts (http://x/latest.yml): HttpError: 404')), /No AlmostCAD update/);
  assert.match(U.errorWords(new Error('sha512 checksum mismatch, expected abc')), /damaged/);
  assert.match(U.errorWords(new Error('weird')), /update\.log/);
});

test('backupSettings: the settings files go to backups/<old version>; only the newest five are kept', () => {
  const ud = tmp();
  fs.writeFileSync(path.join(ud, 'prefs.json'), '{"theme":"dark"}');
  fs.writeFileSync(path.join(ud, 'hub.json'), '{}');
  fs.mkdirSync(path.join(ud, 'autosave'));
  fs.writeFileSync(path.join(ud, 'autosave', 'a.jdcad'), 'x');
  assert.equal(U.backupSettings(ud, '', '1.0.0'), ''); // first run: nothing to keep
  assert.equal(U.backupSettings(ud, '1.0.0', '1.0.0'), '');
  const dir = U.backupSettings(ud, '0.15.3', '0.16.0');
  assert.equal(dir, path.join(ud, 'backups', '0.15.3'));
  assert.deepEqual(fs.readdirSync(dir).sort(), ['backup-info.json', 'hub.json', 'prefs.json']);
  assert.equal(fs.readFileSync(path.join(dir, 'prefs.json'), 'utf8'), '{"theme":"dark"}');
  const info = JSON.parse(fs.readFileSync(path.join(dir, 'backup-info.json'), 'utf8'));
  assert.deepEqual([info.from, info.to, info.files], ['0.15.3', '0.16.0', 2]);
  const old = new Date(Date.now() - 3600e3);
  fs.utimesSync(dir, old, old);
  for (let i = 0; i < 6; i++) {
    const d = U.backupSettings(ud, `1.0.${i}`, '2.0.0'); // the new one is the newest: it always stays
    const t = new Date(Date.now() - (10 - i) * 1000);
    fs.utimesSync(d, t, t);
  }
  const left = fs.readdirSync(path.join(ud, 'backups')).sort();
  assert.equal(left.length, U.KEEP_BACKUPS);
  assert.deepEqual(left, ['1.0.1', '1.0.2', '1.0.3', '1.0.4', '1.0.5'], 'the oldest went first');
  assert.equal(U.backupSettings(ud, '../x', '2.0.0'), path.join(ud, 'backups', '.._x')); // never outside backups/
});

// ───────────────────────────── the controller with a stand-in updater ─────────────────────────────

class FakeUpdater extends EventEmitter {
  constructor() {
    super();
    this.feeds = [];
    this.channel = null;
    this.next = null; // what checkForUpdates does: fn(this) -> result
    this.installs = [];
  }
  setFeedURL(o) { this.feeds.push(o); }
  async checkForUpdates() {
    this.emit('checking-for-update');
    return this.next ? this.next(this) : { isUpdateAvailable: false, updateInfo: { version: '1.0.0' } };
  }
  quitAndInstall(...a) { this.installs.push(a); }
}

function fakeTimers() {
  let now = 1_000_000;
  const timeouts = [];
  const intervals = [];
  return {
    t: {
      now: () => now,
      setTimeout: (fn, ms) => { const h = { fn, at: now + ms }; timeouts.push(h); return h; },
      clearTimeout: (h) => { const i = timeouts.indexOf(h); if (i >= 0) timeouts.splice(i, 1); },
      setInterval: (fn, ms) => { const h = { fn, ms }; intervals.push(h); return h; },
      clearInterval: (h) => { const i = intervals.indexOf(h); if (i >= 0) intervals.splice(i, 1); },
    },
    advance(ms) { now += ms; },
    fireFirst: async () => { const h = timeouts.shift(); await h.fn(); },
    delays: () => timeouts.map((h) => h.at - now),
    fireInterval: async () => { await intervals[0].fn(); },
    counts: () => ({ timeouts: timeouts.length, intervals: intervals.length }),
  };
}

function rig({ settings = {}, builtin = 'http://127.0.0.1:8475/', canInstall = true, installed = '1.0.0' } = {}) {
  const u = new FakeUpdater();
  const timers = fakeTimers();
  let memo = U.cleanUpdateMemo(null);
  const views = [];
  const calls = { before: 0 };
  const ctl = U.createUpdates({
    updater: u, builtin, installed,
    readSettings: async () => U.updateSettings(settings),
    memo: () => memo,
    saveMemo: (m) => { memo = U.cleanUpdateMemo(m); },
    canInstall: async () => canInstall,
    beforeInstall: () => { calls.before++; },
    onChange: (v) => views.push(v),
    timers: timers.t,
  });
  return { u, timers, ctl, views, calls, memo: () => memo };
}

/** A downloaded installer on disk and what 'update-downloaded' says of it (latest.yml's sha512 of that file). */
function downloadedInfo(version, { bytes = Buffer.from(`installer ${version}`), sha512 } = {}) {
  const file = path.join(tmp(), `AlmostCAD-Setup-${version}.exe`);
  fs.writeFileSync(file, bytes);
  const sum = sha512 ?? crypto.createHash('sha512').update(bytes).digest('base64');
  return { version, downloadedFile: file, path: `AlmostCAD-Setup-${version}.exe`, sha512: sum, files: [{ url: `AlmostCAD-Setup-${version}.exe`, sha512: sum, size: bytes.length }] };
}

const found = (version, notes = 'What changed') => (u) => {
  u.emit('update-available', { version, releaseNotes: notes });
  return { isUpdateAvailable: true, updateInfo: { version } };
};

test('start: quiet download, no install on quit, first check after 10 s and then every 4 hours (when turned on)', async () => {
  const r = rig();
  r.ctl.start();
  assert.equal(r.u.autoDownload, true);
  assert.equal(r.u.autoInstallOnAppQuit, false);
  assert.equal(r.u.allowDowngrade, false);
  assert.equal(r.u.disableWebInstaller, true);
  assert.deepEqual(r.timers.counts(), { timeouts: 1, intervals: 1 });
  assert.equal(r.ctl.view().status, 'idle');
  await r.timers.fireFirst();
  assert.equal(r.ctl.view().status, 'none');
  assert.deepEqual(r.u.feeds, [{ provider: 'generic', url: 'http://127.0.0.1:8475/', useMultipleRangeRequest: false }]);
  assert.equal(r.u.channel, 'latest');
  await r.timers.fireInterval();
  assert.equal(r.u.feeds.length, 1, 'the same address is not set twice');

  // (0.77.0) the update suite's later first check
  const lt = fakeTimers();
  U.createUpdates({ updater: new FakeUpdater(), builtin: 'http://127.0.0.1:8475/', installed: '1.0.0', firstDelay: 25000, readSettings: async () => U.updateSettings({}), timers: lt.t }).start();
  assert.deepEqual(lt.delays(), [25000]);
  assert.deepEqual(r.timers.delays(), [], 'the first check fired');

  const off = rig({ settings: { updateAuto: false } });
  off.ctl.start();
  await off.timers.fireFirst();
  await off.timers.fireInterval();
  assert.equal(off.ctl.view().status, 'idle', 'automatic checks are off: nothing was checked');
  assert.equal((await off.ctl.check({ manual: true })).status, 'none', 'Check for Updates still works');
});

test('a found update downloads, then is ready; What\'s New is remembered for after the install', async () => {
  const r = rig();
  r.ctl.start();
  r.u.next = found('1.1.0', '<p>Faster nests</p>');
  await r.ctl.check();
  assert.equal(r.ctl.view().status, 'downloading');
  assert.equal(r.ctl.view().version, '1.1.0');
  r.u.emit('download-progress', { percent: 41.6 });
  assert.equal(r.ctl.view().percent, 42);
  r.u.emit('update-downloaded', { version: '1.1.0', releaseNotes: '<p>Faster nests</p>' });
  const v = r.ctl.view();
  assert.equal(v.status, 'ready');
  assert.equal(v.notes, 'Faster nests');
  assert.deepEqual(r.memo().whatsNew, { version: '1.1.0', notes: 'Faster nests', shown: false });
  assert.equal(v.whatsNew, null, 'not until 1.1.0 runs');
  // a later check that fails keeps the downloaded update
  r.u.next = () => { throw new Error('connect ECONNREFUSED'); };
  await r.ctl.check();
  assert.equal(r.ctl.view().status, 'ready');
  // and one that finds nothing newer keeps it too
  r.u.next = null;
  await r.ctl.check();
  assert.equal(r.ctl.view().status, 'ready');
});

test('checks: a failed automatic check says why quietly; a manual one reports it; no address = told where to set one', async () => {
  const r = rig();
  r.ctl.start();
  r.u.next = () => { throw Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:8475'), { code: 'ECONNREFUSED' }); };
  const auto = await r.ctl.check();
  assert.equal(auto.status, 'error');
  assert.equal(auto.failed, undefined);
  const manual = await r.ctl.check({ manual: true });
  assert.equal(manual.failed, true);
  assert.match(manual.message, /Nothing answered/);

  const none = rig({ builtin: '' });
  none.ctl.start();
  const m = await none.ctl.check({ manual: true });
  assert.equal(m.failed, true);
  assert.match(m.message, /Preferences > Updates/);

  const own = rig({ settings: { updateFeed: 'https://shop-pc:8475', updateChannel: 'beta' } });
  own.ctl.start();
  await own.ctl.check();
  assert.equal(own.u.feeds.at(-1).url, 'https://shop-pc:8475/');
  assert.equal(own.u.channel, 'beta');
  assert.equal(own.u.allowDowngrade, false, 'a test channel never takes a copy back to an older version');
  assert.equal(own.ctl.view().channel, 'beta');
});

test('one check at a time; none while downloading', async () => {
  const r = rig();
  r.ctl.start();
  let n = 0;
  let release;
  r.u.next = () => { n++; return new Promise((res) => { release = () => res({ isUpdateAvailable: false }); }); };
  const a = r.ctl.check();
  const b = r.ctl.check({ manual: true });
  await new Promise((res) => setImmediate(res));
  release();
  await Promise.all([a, b]);
  assert.equal(n, 1);
  r.u.next = found('2.0.0');
  await r.ctl.check();
  r.u.next = () => { n++; return { isUpdateAvailable: false }; };
  await r.ctl.check();
  assert.equal(n, 1, 'downloading: no new check');
  r.u.emit('error', new Error('net::ERR_INTERNET_DISCONNECTED'));
  assert.equal(r.ctl.view().status, 'error');
  assert.match(r.ctl.view().message, /not connected/);
});

test('Restart and Update: only when ready, only after every program agreed, then a silent install that reopens AlmostCAD', async () => {
  const r = rig();
  r.ctl.start();
  assert.deepEqual(await r.ctl.install(), { ok: false, reason: 'not-ready' });
  r.u.next = found('1.1.0');
  await r.ctl.check();
  r.u.emit('update-downloaded', downloadedInfo('1.1.0'));
  assert.deepEqual(await r.ctl.install(), { ok: true });
  assert.deepEqual(r.u.installs, [[true, true]]);
  assert.equal(r.calls.before, 1);

  const no = rig({ canInstall: false });
  no.ctl.start();
  no.u.next = found('1.1.0');
  await no.ctl.check();
  no.u.emit('update-downloaded', downloadedInfo('1.1.0'));
  assert.deepEqual(await no.ctl.install(), { ok: false, reason: 'cancelled' });
  assert.equal(no.u.installs.length, 0);
  assert.equal(no.calls.before, 0, 'a Cancel on a Save question leaves everything running');
  assert.equal(no.ctl.view().status, 'ready');
});

test('Restart and Update runs only the file latest.yml names: its sha512 checked again right before it runs', async () => {
  for (const [why, info] of [
    ['a changed file', (() => { const i = downloadedInfo('1.1.0'); fs.writeFileSync(i.downloadedFile, 'another program'); return i; })()],
    ['no sha512', { ...downloadedInfo('1.1.0'), sha512: undefined, files: [{ url: 'AlmostCAD-Setup-1.1.0.exe' }] }],
    ['no file named', { version: '1.1.0' }],
    ['a file gone', (() => { const i = downloadedInfo('1.1.0'); fs.rmSync(i.downloadedFile); return i; })()],
  ]) {
    const r = rig();
    r.ctl.start();
    r.u.next = found('1.1.0');
    await r.ctl.check();
    r.u.emit('update-downloaded', info);
    assert.deepEqual(await r.ctl.install(), { ok: false, reason: 'damaged' }, why);
    assert.equal(r.u.installs.length, 0, why);
    assert.equal(r.calls.before, 0, `${why}: nothing was closed`);
    assert.equal(r.ctl.view().status, 'error');
    assert.match(r.ctl.view().message, /damaged/);
  }
  // hex as well as base64 (electron-updater reads both), and the files entry that names the downloaded file wins
  const hex = downloadedInfo('1.2.0');
  hex.files = [{ url: 'other.exe', sha512: 'x' }, { url: 'AlmostCAD-Setup-1.2.0.exe', sha512: Buffer.from(hex.sha512, 'base64').toString('hex') }];
  hex.sha512 = 'wrong';
  assert.equal(await U.checkDownloaded(U.downloadedOf(hex)), '');
});

test('Remind Me Tomorrow hides the ready update for a day; What\'s New closes once', async () => {
  const r = rig({ installed: '1.0.0' });
  r.ctl.start();
  assert.equal(r.ctl.later().snoozed, false, 'nothing to snooze yet');
  r.u.next = found('1.1.0');
  await r.ctl.check();
  r.u.emit('update-downloaded', { version: '1.1.0', releaseNotes: 'n' });
  assert.equal(r.ctl.later().snoozed, true);
  r.timers.advance(U.SNOOZE_MS - 1);
  assert.equal(r.ctl.view().snoozed, true);
  r.timers.advance(1);
  assert.equal(r.ctl.view().snoozed, false);

  const after = rig({ installed: '1.1.0' });
  after.ctl.start();
  after.memo().whatsNew = { version: '1.1.0', notes: 'n', shown: false };
  assert.deepEqual(after.ctl.view().whatsNew, { version: '1.1.0', notes: 'n' });
  assert.equal(after.ctl.closeWhatsNew().whatsNew, null);
  assert.equal(after.memo().whatsNew.shown, true);
});

test('an update downloaded while this version\'s What\'s New is open waits for its OK, then is the What\'s New after its install (0.77.0)', async () => {
  const r = rig({ installed: '1.1.0' });
  r.ctl.start();
  r.memo().whatsNew = { version: '1.1.0', notes: 'n', shown: false };
  r.u.next = found('1.2.0');
  await r.ctl.check();
  r.u.emit('update-downloaded', { version: '1.2.0', releaseNotes: 'Later notes' });
  let v = r.ctl.view();
  assert.deepEqual(v.whatsNew, { version: '1.1.0', notes: 'n' }, 'the open note stays (the banner\'s button is still its OK)');
  assert.equal(v.status, 'ready');
  assert.deepEqual(r.memo().next, { version: '1.2.0', notes: 'Later notes' });
  v = r.ctl.closeWhatsNew();
  assert.equal(v.whatsNew, null);
  assert.equal(r.memo().whatsNew.shown, true, 'OK closes it for good');
  assert.deepEqual(r.memo().next, { version: '1.2.0', notes: 'Later notes' }, 'the downloaded one waits for its install');
  // 1.2.0 runs: its notes are What's New, once
  const after = rig({ installed: '1.2.0' });
  after.ctl.start();
  Object.assign(after.memo(), JSON.parse(JSON.stringify(r.memo())));
  assert.deepEqual(after.ctl.view().whatsNew, { version: '1.2.0', notes: 'Later notes' });
  assert.equal(after.ctl.closeWhatsNew().whatsNew, null);
  assert.deepEqual(after.memo().whatsNew, { version: '1.2.0', notes: 'Later notes', shown: true });
  assert.equal(after.memo().next, undefined);
  // no note open: a download is the What's New for after its install, as before, and an old next goes
  const plain = rig({ installed: '1.0.0' });
  plain.ctl.start();
  Object.assign(plain.memo(), { next: { version: '0.9.9', notes: 'old' } });
  plain.u.next = found('1.1.0');
  await plain.ctl.check();
  plain.u.emit('update-downloaded', { version: '1.1.0', releaseNotes: 'n' });
  assert.deepEqual(plain.memo().whatsNew, { version: '1.1.0', notes: 'n', shown: false });
  assert.equal(plain.memo().next, undefined);
  // hub.json keeps next; one with no version is dropped
  assert.deepEqual(U.cleanUpdateMemo({ next: { version: '1.2.0', notes: '<b>x</b>' } }).next, { version: '1.2.0', notes: 'x' });
  assert.equal('next' in U.cleanUpdateMemo({ next: { notes: 'no version' } }), false);
});

test('a copy that cannot update itself says why and never checks', async () => {
  const u = new FakeUpdater();
  const ctl = U.createUpdates({ updater: u, off: 'Updates come with the installed AlmostCAD.', readSettings: async () => U.updateSettings({}) });
  ctl.start();
  const v = await ctl.check({ manual: true });
  assert.equal(v.status, 'off');
  assert.match(v.message, /installed AlmostCAD/);
  assert.equal(u.feeds.length, 0);
  assert.deepEqual(await ctl.install(), { ok: false, reason: 'not-ready' });
});

test('fileLogger appends and starts again past 1 MB', () => {
  const d = tmp();
  const f = path.join(d, 'update.log');
  const lg = U.fileLogger(f);
  lg.info('found', '1.1.0');
  lg.error(new Error('boom'));
  const text = fs.readFileSync(f, 'utf8');
  assert.match(text, /info found 1\.1\.0/);
  assert.match(text, /error Error: boom/);
  fs.writeFileSync(f, 'x'.repeat(1024 * 1024 + 1));
  lg.warn('next');
  assert.ok(fs.existsSync(`${f}.old`));
  assert.match(fs.readFileSync(f, 'utf8'), /warn next/);
});

// ───────────────────────────── the installer build ─────────────────────────────

test('installer: per user, no admin, AlmostCAD names, its own app id (the full check is in test/almostcad.test.mjs), update files on', async () => {
  const { installerConfig, APP_ID, DEFAULT_FEED } = await import('../tools/build-installer.mjs');
  const main = fs.readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8');
  assert.ok(main.includes(`APP_USER_MODEL_ID = '${APP_ID}'`) && main.includes('app.setAppUserModelId(APP_USER_MODEL_ID)'), 'the installer and the running app use the same id');
  const c = installerConfig({ electronVersion: '44.5.1' });
  assert.equal(c.productName, 'AlmostCAD');
  assert.equal(c.executableName, 'AlmostCAD');
  assert.equal(c.nsis.oneClick, true);
  assert.equal(c.nsis.perMachine, false);
  assert.equal(c.nsis.allowElevation, false);
  assert.equal(c.nsis.deleteAppDataOnUninstall, false);
  assert.equal(c.nsis.shortcutName, 'AlmostCAD');
  assert.equal(c.nsis.differentialPackage, true);
  assert.equal(c.win.verifyUpdateCodeSignature, false);
  assert.deepEqual(c.publish, [{ provider: 'generic', url: DEFAULT_FEED, channel: 'latest', useMultipleRangeRequest: false }]);
  assert.ok(c.files.includes('!node_modules/**/*'));
  // RENDER's photographed environments go in once (dist/environments), not their sources too
  assert.ok(c.files.includes('!assets/environments{,/**/*}'));
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.name, 'jdcad', 'internal name (the updater cache folder comes from it)');
  assert.equal(pkg.productName, 'AlmostCAD', 'settings live in %APPDATA%\\AlmostCAD');
  assert.equal(installerConfig({ electronVersion: '1', channel: 'beta', feed: 'https://x/', notes: 'n' }).releaseInfo.releaseNotes, 'n');
  assert.throws(() => installerConfig({ channel: 'nightly' }), /latest or beta/);
  assert.throws(() => installerConfig({ feed: '\\\\pc\\share' }), /http/);
  assert.throws(() => installerConfig({ feed: 'http://work-pc:8475/' }), /can only be this PC/, 'an http:// address to another PC is refused at build time too');
});

// ───────────────────────────── publishing and the update server ─────────────────────────────

test('publish: installer + blockmap first, then the channel file; everyone\'s release reaches the testers; no number twice', async () => {
  const { publish, readChannelFile, channelsToWrite, newerVersion } = await import('../tools/publish-update.mjs');
  assert.equal(newerVersion('0.16.1', '0.16.0'), true);
  assert.equal(newerVersion('0.16.0', '0.16.0'), false);
  assert.equal(newerVersion('0.16.0', '0.16.0-beta.2'), true);
  assert.equal(newerVersion('1.10.0', '1.9.9'), true);
  assert.deepEqual(channelsToWrite('latest', '1.1.0', {}), ['latest', 'beta']);
  assert.deepEqual(channelsToWrite('latest', '1.1.0', { beta: '1.2.0' }), ['latest']);
  assert.deepEqual(channelsToWrite('beta', '1.2.0', { latest: '1.1.0' }), ['beta']);
  const yml = (v) => `version: ${v}\nfiles:\n  - url: JDCAD-Setup-${v}.exe\n    sha512: x\n    size: 3\npath: JDCAD-Setup-${v}.exe\nsha512: x\nreleaseDate: '2026-10-10T00:00:00.000Z'\n`;
  assert.deepEqual(readChannelFile(yml('1.0.0')), { version: '1.0.0', file: 'JDCAD-Setup-1.0.0.exe' }, 'an older release is read by the name in its channel file');
  assert.deepEqual(readChannelFile(yml('1.0.0').replace(/JDCAD-Setup/g, 'AlmostCAD-Setup')), { version: '1.0.0', file: 'AlmostCAD-Setup-1.0.0.exe' });
  const build = (v, ch = 'latest') => {
    const from = tmp();
    fs.writeFileSync(path.join(from, `JDCAD-Setup-${v}.exe`), 'exe');
    fs.writeFileSync(path.join(from, `JDCAD-Setup-${v}.exe.blockmap`), 'map');
    fs.writeFileSync(path.join(from, `${ch}.yml`), yml(v));
    return from;
  };
  const to = tmp();
  assert.deepEqual(publish({ from: build('1.0.0'), to }).channels, ['latest', 'beta']);
  assert.deepEqual(publish({ from: build('1.1.0-beta.1', 'beta'), to, channel: 'beta' }).channels, ['beta']);
  assert.deepEqual(publish({ from: build('1.0.1'), to }).channels, ['latest'], 'the testers keep their newer 1.1.0-beta.1');
  assert.throws(() => publish({ from: build('1.0.1'), to }), /already has 1\.0\.1/);
  assert.throws(() => publish({ from: build('0.9.0'), to }), /higher version/);
  assert.equal(readChannelFile(fs.readFileSync(path.join(to, 'latest.yml'), 'utf8')).version, '1.0.1');
  assert.equal(readChannelFile(fs.readFileSync(path.join(to, 'beta.yml'), 'utf8')).version, '1.1.0-beta.1');
  const files = fs.readdirSync(to).sort();
  assert.ok(files.includes('JDCAD-Setup-1.0.0.exe.blockmap'), 'older versions stay for the block comparison');
  assert.ok(!files.some((f) => f.endsWith('.publishing')));
  assert.throws(() => publish({ from: tmp(), to }), /not found/);
});

test('feed_server.py: serves the folder\'s files only, whole or in parts (Range), read-only', async (t) => {
  const { spawn } = await import('node:child_process');
  const dir = tmp();
  const body = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251));
  fs.writeFileSync(path.join(dir, 'JDCAD-Setup-1.0.0.exe'), body);
  fs.writeFileSync(path.join(dir, 'latest.yml'), 'version: 1.0.0\n');
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'sub', 'x.yml'), 'x');
  const port = 18475 + Math.floor(Math.random() * 1000);
  const py = process.platform === 'win32' ? 'python' : 'python3';
  const srv = spawn(py, [fileURLToPath(new URL('../tools/feed_server.py', import.meta.url)), '--dir', dir, '--port', String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => srv.kill());
  await new Promise((res, rej) => {
    srv.stdout.on('data', (d) => { if (/update server/.test(String(d))) res(); });
    srv.on('exit', (c) => rej(new Error(`exited ${c}`)));
    setTimeout(() => rej(new Error('no start')), 8000);
  });
  const base = `http://127.0.0.1:${port}/`;
  let r = await fetch(`${base}latest.yml`);
  assert.equal(r.status, 200);
  assert.equal(await r.text(), 'version: 1.0.0\n');
  assert.match(r.headers.get('cache-control'), /no-cache/);
  r = await fetch(`${base}JDCAD-Setup-1.0.0.exe`, { headers: { Range: 'bytes=10-19' } });
  assert.equal(r.status, 206);
  assert.equal(r.headers.get('content-range'), 'bytes 10-19/1000');
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), body.subarray(10, 20));
  r = await fetch(`${base}JDCAD-Setup-1.0.0.exe`, { headers: { Range: 'bytes=990-' } });
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), body.subarray(990));
  r = await fetch(`${base}JDCAD-Setup-1.0.0.exe`, { headers: { Range: 'bytes=-5' } });
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), body.subarray(995));
  r = await fetch(`${base}JDCAD-Setup-1.0.0.exe`, { headers: { Range: 'bytes=5000-' } });
  assert.equal(r.status, 416);
  await r.arrayBuffer();
  r = await fetch(`${base}JDCAD-Setup-1.0.0.exe`, { headers: { Range: 'bytes=0-1,5-6' } });
  assert.equal(r.status, 200, 'several parts at once: the whole file');
  assert.equal((await r.arrayBuffer()).byteLength, 1000);
  r = await fetch(`${base}JDCAD-Setup-1.0.0.exe`, { method: 'HEAD' });
  assert.equal(r.headers.get('content-length'), '1000');
  assert.equal(r.headers.get('accept-ranges'), 'bytes');
  for (const p of ['sub/x.yml', '..%2Fetc%2Fpasswd', '', 'nope.yml']) {
    r = await fetch(`${base}${p}`);
    assert.equal(r.status, 404, p);
    await r.arrayBuffer();
  }
  r = await fetch(`${base}latest.yml`, { method: 'POST', body: 'x' });
  assert.equal(r.status, 405);
  await r.arrayBuffer();
});

test('a check with the channel Preferences > Updates shows before OK; the address only from the saved settings; a bad one is refused in plain words', async () => {
  const r = rig({ settings: { updateFeed: 'https://saved:8475/' } });
  r.ctl.start();
  await r.ctl.check({ manual: true, override: { feed: 'http://typed:8475', channel: 'beta' } });
  assert.equal(r.u.feeds.at(-1).url, 'https://saved:8475/', 'an address from a page is never used (0.112)');
  assert.equal(r.u.channel, 'beta');
  await r.ctl.check();
  assert.equal(r.u.feeds.at(-1).url, 'https://saved:8475/');
  assert.equal(r.u.channel, 'latest', 'the next check uses the saved settings again');
  const bad = rig({ settings: { updateFeed: '\\\\SHOP-PC\\updates' } });
  bad.ctl.start();
  const b = await bad.ctl.check({ manual: true });
  assert.equal(b.failed, true);
  assert.match(b.message, /folder needs a web address/);
  const saved = rig({ settings: { updateFeed: 'shop-pc' } });
  saved.ctl.start();
  assert.match((await saved.ctl.check({ manual: true })).message, /http:\/\/ or https:\/\//, 'a bad saved address is reported, never replaced by the built-in one');
  assert.equal(saved.u.feeds.length, 0);
});

test('Preferences > Updates refuses the same addresses with the same words as the check itself', async () => {
  const { feedProblem } = await import('../src/core/updatefeed.js');
  for (const v of ['', ' ', 'http://shop-pc:8475', 'http://127.0.0.1:8475/', 'http://[::1]:1/', 'https://x.example/jdcad/', '\\\\SHOP-PC\\updates', 'C:\\updates', 'D:/x', 'ftp://x/', 'shop-pc:8475', 'http://a:b@c/', 'not a url']) {
    assert.equal(feedProblem(v), U.cleanFeed(v).error || '', JSON.stringify(v));
  }
});

test('Check for Updates says what it found in the same words on Home and in Preferences', async () => {
  const { checkWords } = await import('../src/core/updatefeed.js');
  assert.deepEqual(checkWords({ status: 'none', installed: '0.16.0' }), { text: 'AlmostCAD 0.16.0 is up to date', kind: 'ok', ms: 3500 });
  assert.equal(checkWords({ status: 'downloading', version: '0.16.1' }).text, 'AlmostCAD 0.16.1 was found: it downloads in the background');
  assert.equal(checkWords({ status: 'none', failed: true, message: 'Nothing answered' }).kind, 'error');
  assert.equal(checkWords({ status: 'off', message: 'x' }).kind, 'warn');
  assert.equal(checkWords(null), null);
});

test('Check for Updates brings back a ready update that Remind Me Tomorrow put away; an automatic check does not', async () => {
  const r = rig();
  r.ctl.start();
  r.u.next = found('1.1.0');
  await r.ctl.check();
  r.u.emit('update-downloaded', { version: '1.1.0' });
  r.ctl.later();
  r.u.next = null;
  await r.ctl.check();
  assert.equal(r.ctl.view().snoozed, true, 'the automatic check leaves the snooze');
  await r.ctl.check({ manual: true });
  assert.equal(r.ctl.view().snoozed, false);
  assert.equal(r.memo().snooze, null);
});
