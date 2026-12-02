// The desktop shell's JDuctCAM bridge: request validation (loopback /api/ only), JSON round trip against a stand-in
// server, "not running", folder discovery and the detached launcher.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const jd = createRequire(import.meta.url)('../electron/jductcam.cjs');

test('requests are limited to GET/POST on /api/ paths with a valid port', () => {
  assert.deepEqual(jd.checkRequest({ port: 8474, method: 'get', path: '/api/options' }), { port: 8474, method: 'GET', path: '/api/options', data: null });
  const r = jd.checkRequest({ method: 'POST', path: '/api/blank', body: { type: 'straight_rect' } });
  assert.equal(r.port, 8474); assert.equal(r.data, '{"type":"straight_rect"}');
  for (const bad of [{ path: '/etc/passwd' }, { path: '/api/../x' }, { path: 'http://evil/api/x' }, { method: 'DELETE', path: '/api/x' }, { port: 70000, path: '/api/x' }]) {
    assert.throws(() => jd.checkRequest(bad), undefined, JSON.stringify(bad));
  }
});

test('JSON round trip with a stand-in JDuctCAM, and "not running" when nothing listens', async () => {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push([req.method, req.url, body]);
      if (req.url === '/api/options') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ version: '9.9', supported_types: ['straight_rect'] })); return; }
      if (req.url === '/api/blank') { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'transition needs positive sizes' })); return; }
      res.writeHead(404); res.end('nope');
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  try {
    let r = await jd.jdRequest({ port, method: 'GET', path: '/api/options' });
    assert.equal(r.ok, true); assert.equal(r.json.version, '9.9');
    r = await jd.jdRequest({ port, method: 'POST', path: '/api/blank', body: { type: 'transition_rect', width: 0 } });
    assert.equal(r.ok, false); assert.equal(r.status, 400); assert.match(r.json.error, /positive sizes/);
    assert.equal(seen[1][2], '{"type":"transition_rect","width":0}');
    r = await jd.jdRequest({ port, method: 'GET', path: '/api/missing' });
    assert.equal(r.ok, false); assert.equal(r.text, 'nope');
  } finally {
    await new Promise((r) => srv.close(r));
  }
  const r = await jd.jdRequest({ port, method: 'GET', path: '/api/options' });
  assert.equal(r.ok, false); assert.equal(r.error, 'not running');
});

test('folder discovery and the detached launcher', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jdhome-'));
  const dir = path.join(home, 'OneDrive', 'Desktop', 'DuctCAM', 'DuctCAM');
  fs.mkdirSync(dir, { recursive: true });
  assert.equal(jd.findFolder(jd.candidateFolders(home)), null);
  fs.writeFileSync(path.join(dir, 'ductcam_ui.py'), '# stand-in');
  assert.equal(jd.findFolder(jd.candidateFolders(home)), dir);
  const calls = [];
  const fakeSpawn = (exe, args, opts) => { calls.push([exe, args, opts]); const c = new EventEmitter(); c.pid = 4242; c.unref = () => {}; return c; };
  const r = await jd.launch({ folder: dir, port: 8474 }, { spawnFn: fakeSpawn, platform: 'win32' });
  assert.equal(r.pid, 4242);
  assert.deepEqual(calls[0][0], 'python');
  assert.deepEqual(calls[0][1], ['ductcam_ui.py', '--port', '8474', '--no-browser']);
  assert.equal(calls[0][2].cwd, dir); assert.equal(calls[0][2].detached, true);
  const failing = () => { const c = new EventEmitter(); setTimeout(() => c.emit('error', new Error('ENOENT')), 10); return c; };
  await assert.rejects(jd.launch({ folder: dir }, { spawnFn: failing }), /Could not start/);
  await assert.rejects(jd.launch({ folder: home }), /ductcam_ui\.py is not in/);
  fs.rmSync(home, { recursive: true, force: true });
});

test('a JDuctCAM that stops as it starts says why at once (exit code + its last line), 9009 = no Python', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jdexit-'));
  fs.writeFileSync(path.join(home, 'ductcam_ui.py'), '# stand-in');
  const log = path.join(home, 'jductcam.log');
  fs.writeFileSync(log, 'old run\n');
  // stops at once after printing a traceback (the fake writes what Python would have written to the log)
  const dies = (code, text) => () => {
    const c = new EventEmitter(); c.pid = 77; c.unref = () => {};
    setTimeout(() => { if (text) fs.appendFileSync(log, text); c.emit('exit', code, null); }, 20);
    return c;
  };
  await assert.rejects(jd.launch({ folder: home, logFile: log }, { spawnFn: dies(1, 'Traceback (most recent call last):\nModuleNotFoundError: No module named \'ezdxf\'\n') }),
    (err) => err.code === 'EXITED' && err.message === "AlmostCAM stopped as it started (exit code 1): ModuleNotFoundError: No module named 'ezdxf'");
  assert.ok(!fs.readFileSync(log, 'utf8').includes('old run'), 'the log is emptied for each start');
  await assert.rejects(jd.launch({ folder: home, logFile: log }, { spawnFn: dies(9009, 'Python was not found\n') }), (err) => err.code === 'ENOENT');
  // a spawn error keeps its code (main turns ENOENT into "Python was not found on this PC")
  const enoent = () => { const c = new EventEmitter(); setTimeout(() => c.emit('error', Object.assign(new Error('spawn python ENOENT'), { code: 'ENOENT' })), 10); return c; };
  await assert.rejects(jd.launch({ folder: home }, { spawnFn: enoent }), (err) => err.code === 'ENOENT' && /Could not start python/.test(err.message));
  // stops later: onExit gets the exit code and the last line
  let later = null;
  const slow = () => { const c = new EventEmitter(); c.pid = 78; c.unref = () => {}; setTimeout(() => { fs.appendFileSync(log, 'OSError: [Errno 98] Address already in use\n'); c.emit('exit', 1, null); }, 600); return c; };
  const r = await jd.launch({ folder: home, logFile: log }, { spawnFn: slow, onExit: (x) => { later = x; } });
  assert.equal(r.pid, 78);
  for (let i = 0; i < 40 && !later; i++) await new Promise((res) => setTimeout(res, 50));
  assert.deepEqual(later, { code: 1, signal: null, line: 'OSError: [Errno 98] Address already in use' });
  assert.equal(jd.stoppedWords('AlmostCAM stopped', later), 'AlmostCAM stopped (exit code 1): OSError: [Errno 98] Address already in use');
  assert.equal(jd.stoppedWords('AlmostCAM stopped', { code: null, signal: 'SIGTERM', line: '' }), 'AlmostCAM stopped (stopped by SIGTERM)');
  assert.equal(jd.lastLogLine(path.join(home, 'none.log')), '');
  fs.writeFileSync(log, `${'x'.repeat(20000)}\n\n  last words  \n\n`);
  assert.equal(jd.lastLogLine(log), 'last words', 'only the tail is read; blank lines skipped');
  fs.rmSync(home, { recursive: true, force: true });
});

test('a real Python that stops at once: its own error reaches the log and the message', async (t) => {
  const py = process.platform === 'win32' ? 'python' : 'python3';
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jdreal-'));
  fs.writeFileSync(path.join(home, 'ductcam_ui.py'), 'import sys\nprint("starting", flush=True)\nraise SystemExit("ductcam_ui.py: no standards file")\n');
  const log = path.join(home, 'jductcam.log');
  try {
    await jd.launch({ folder: home, python: py, logFile: log });
    assert.fail('it should not start');
  } catch (err) {
    if (err.code === 'ENOENT') { t.skip(`${py} is not installed here`); return; }
    assert.equal(err.code, 'EXITED');
    assert.equal(err.message, 'AlmostCAM stopped as it started (exit code 1): ductcam_ui.py: no standards file');
    assert.match(fs.readFileSync(log, 'utf8'), /starting/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
