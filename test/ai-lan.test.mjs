// The AI server stays on this PC or the shop's network (electron/ai.cjs, 0.112 code review): [::1] reaches this PC (it
// was handed to http.request with its brackets and failed), and a one-word machine name is used only when it is found
// at a private address (a name the network sends out on the internet is refused).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ai = require('../electron/ai.cjs');
const found = (...addresses) => async () => addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));

test('isPrivateIp: this PC and the shop network, v4 and v6', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.9', '192.168.1.20', '169.254.1.1', '::1', '[::1]', 'fd12:3456::1', 'fc00::5', 'fe80::1%eth0', '::ffff:192.168.1.2']) assert.ok(ai.isPrivateIp(ip), ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '203.0.113.5', '2001:db8::1', '::ffff:8.8.8.8', 'shop-pc', '']) assert.ok(!ai.isPrivateIp(ip), ip);
});

test('lanAddress: addresses as written, names only at private addresses', async () => {
  assert.equal(await ai.lanAddress('[::1]'), '::1');
  assert.equal(await ai.lanAddress('::1'), '::1');
  assert.equal(await ai.lanAddress('192.168.1.20'), '192.168.1.20');
  assert.equal(await ai.lanAddress('localhost'), '127.0.0.1');
  assert.equal(await ai.lanAddress('SHOP-PC', found('192.168.1.20')), '192.168.1.20');
  assert.equal(await ai.lanAddress('shelf.local', found('fd00::7', '10.0.0.7')), '10.0.0.7', 'IPv4 first');
  await assert.rejects(ai.lanAddress('gpu', found('203.0.113.5')), /found at 203\.0\.113\.5, which is not on this PC or its network/);
  await assert.rejects(ai.lanAddress('gpu', found('192.168.1.5', '203.0.113.5')), /not on this PC or its network/, 'one address out on the internet is enough to refuse');
  await assert.rejects(ai.lanAddress('nowhere', async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); }), /was not found on this PC's network/);
  await assert.rejects(ai.lanAddress('8.8.8.8'), /not on this PC or its network/);
  await assert.rejects(ai.lanAddress('ai.example.com'), /not on this PC or its network/);
});

test('localRequest reaches a server on [::1] and on a machine name found on the shop network; never one found outside', async (t) => {
  const srv = http.createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ok: true, url: req.url })); });
  const v6 = await new Promise((resolve) => { srv.once('error', () => resolve(false)); srv.listen(0, '::1', () => resolve(true)); });
  if (!v6) { t.skip('no IPv6 loopback here'); return; }
  const { port } = srv.address();
  try {
    const r = await ai.localRequest({ host: '[::1]', port, path: '/v1/models' });
    assert.deepEqual(r.json, { ok: true, url: '/v1/models' });
    const r2 = await ai.localRequest({ host: 'gpu-box', port, path: '/x', lookup: found('::1') });
    assert.equal(r2.json.url, '/x');
    await assert.rejects(ai.localRequest({ host: 'gpu-box', port, path: '/x', lookup: found('203.0.113.5') }), /not on this PC or its network/);
    const events = [];
    const s = await ai.streamRequest({ host: '[::1]', port, path: '/s', body: {}, onEvent: (e) => events.push(e) });
    assert.equal(s.plain, true, 'reached (the stand-in does not stream)');
  } finally {
    srv.close();
  }
});

test('localRequest goes to the address the name was checked at (IPv4 here)', async () => {
  const srv = http.createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ host: req.headers.host })); });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address();
  try {
    let asked = 0;
    const r = await ai.localRequest({ host: 'SHOP-PC', port, path: '/', lookup: async (...a) => { asked++; return found('127.0.0.1')(...a); } });
    assert.ok(r.json, 'reached');
    assert.equal(asked, 1, 'looked up once, then the checked address used');
    await assert.rejects(ai.localRequest({ host: 'SHOP-PC', port, lookup: found('8.8.4.4') }), /not on this PC or its network/);
  } finally {
    srv.close();
  }
});
