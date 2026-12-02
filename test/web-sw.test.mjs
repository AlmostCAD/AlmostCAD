// The web version's offline copy (src/web/sw.js), run in a sandbox with a stand-in for the browser's caches and the
// network (0.84.0): a host that hides ".html" (Cloudflare Pages: cad.html sent on to /cad) keeps and finds a page
// under its own name, so it opens with no connection; only the site's own answers are kept (never a sign-in page, a
// redirect or a host's not-found page in a file's place); and the pages are told when a file of the suite cannot be
// fetched (the hub then checks the sign-in, src/web/webhub.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = fs.readFileSync(path.join(ROOT, 'src', 'web', 'sw.js'), 'utf8');
const SITE = 'https://almostcad.pages.dev/';
const FILES = ['index.html', 'cad.html', 'app.js', 'occt.wasm', 'jdtakeoff/index.html', 'jdtakeoff/app.js', 'jdpdf/index.html', 'help/index.html', 'brand/swirl 64.png', 'chunks/toolsets-A.js', 'chunks/chunk-B.js', 'chunks/dtsText-C.js'];
// (c119w) AlmostCAD's parts, fetched in the background once it has started
const PRECACHE = ['chunks/toolsets-A.js', 'chunks/chunk-B.js', 'chunks/dtsText-C.js', 'chunks/not-a-file-of-this-version.js'];

/** A response as the browser's fetch gives it (only what sw.js looks at). */
const answer = (o = {}) => ({ ok: true, status: 200, type: 'basic', redirected: false, what: '', ...o, clone() { return this; } });

function loadSw(net) {
  const handlers = {};
  const store = new Map();
  const told = [];
  const asked = [];
  const cacheOf = (m) => ({
    async put(k, r) { m.set(typeof k === 'string' ? k : k.url, r); },
    async match(k, o = {}) {
      const u = typeof k === 'string' ? k : k.url;
      if (m.has(u)) return m.get(u);
      if (o.ignoreSearch) for (const [kk, v] of m) if (kk.split('?')[0] === u.split('?')[0]) return v;
      return undefined;
    },
  });
  const caches = {
    async open(n) { if (!store.has(n)) store.set(n, new Map()); return cacheOf(store.get(n)); },
    async keys() { return [...store.keys()]; },
    async delete(n) { return store.delete(n); },
  };
  const replies = [];
  const self = {
    location: { origin: new URL(SITE).origin },
    registration: { scope: SITE },
    clients: { matchAll: async () => [{ postMessage: (m) => told.push(m) }], claim: async () => {} },
    skipWaiting() {},
    addEventListener(t, fn) { handlers[t] = fn; },
  };
  const fetch = async (req, init = {}) => {
    const url = typeof req === 'string' ? req : req.url;
    const p = new URL(url).pathname;
    if (p !== '/signin.txt') asked.push(p);
    return net({ url, ...(typeof req === 'string' ? {} : req), ...init });
  };
  vm.runInNewContext(SRC.replace('__CACHE_VERSION__', 'test').replace('__FILES__', JSON.stringify(FILES)).replace('__PRECACHE__', JSON.stringify(PRECACHE)), { self, caches, fetch, URL, console });
  /** The page's request: what the offline copy answers, or 'browser' when it leaves it to the browser. */
  const get = (p, mode = 'cors', destination = '') => new Promise((resolve, reject) => {
    let answered = false;
    handlers.fetch({ request: { method: 'GET', url: new URL(p, SITE).href, mode, destination }, respondWith(pr) { answered = true; Promise.resolve(pr).then(resolve, reject); } });
    if (!answered) resolve('browser');
  });
  const kept = () => [...(store.get('almostcad-test') || new Map()).keys()].map((u) => new URL(u).pathname).sort();
  /** A page's message to the offline copy; resolves when what it started is done (its waitUntil). */
  const message = (data) => {
    let wait = Promise.resolve();
    handlers.message({ data, source: { postMessage: (m) => replies.push(m) }, waitUntil(p) { wait = p; } });
    return wait;
  };
  return { get, kept, told, asked, message, replies };
}
const tick = () => new Promise((r) => setTimeout(r, 5));

test('sw: a page the host sends on to its name without .html is kept under its own name and opens with no connection', async () => {
  let online = true;
  const sw = loadSw((req) => {
    if (!online) throw new TypeError('Failed to fetch');
    const p = new URL(req.url).pathname;
    if (p === '/cad.html') return answer({ ok: false, status: 0, type: 'opaqueredirect' }); // Cloudflare Pages: 308 to /cad
    if (p === '/jdtakeoff/index.html') return answer({ ok: false, status: 0, type: 'opaqueredirect' });
    return answer({ what: p });
  });
  // the frame asks for cad.html: the host's move is passed on as it is (the browser follows it), nothing kept
  const moved = await sw.get('cad.html', 'navigate');
  assert.equal(moved.type, 'opaqueredirect');
  assert.deepEqual(sw.kept(), []);
  // the browser follows to /cad: the page, kept as cad.html
  assert.equal((await sw.get('cad', 'navigate')).what, '/cad');
  assert.equal((await sw.get('jdtakeoff/', 'navigate')).what, '/jdtakeoff/');
  assert.equal((await sw.get('', 'navigate')).what, '/');
  await tick();
  assert.deepEqual(sw.kept(), ['/', '/cad.html', '/jdtakeoff/index.html']);
  // no connection: each name of the page opens the kept copy
  online = false;
  assert.equal((await sw.get('cad.html', 'navigate')).what, '/cad');
  assert.equal((await sw.get('cad', 'navigate')).what, '/cad');
  assert.equal((await sw.get('jdtakeoff/index.html', 'navigate')).what, '/jdtakeoff/');
  assert.equal((await sw.get('index.html', 'navigate')).what, '/', 'the hub page by either name');
  await assert.rejects(sw.get('jdpdf/index.html', 'navigate'), /offline and not kept yet/);
});

test('sw: files are kept the first time, by their own name; what is not the site\'s is left to the browser', async () => {
  const sw = loadSw((req) => answer({ what: new URL(req.url).pathname }));
  assert.equal((await sw.get('app.js')).what, '/app.js');
  assert.equal((await sw.get('app.js?v=2')).what, '/app.js', 'the kept copy answers with any query');
  assert.equal((await sw.get('brand/swirl%2064.png')).what, '/brand/swirl%2064.png');
  await tick();
  assert.deepEqual(sw.asked, ['/app.js', '/brand/swirl%2064.png'], 'asked of the server once each');
  for (const p of ['signin.txt', 'signed-in.html', 'not-ours.js', 'https://other.example/app.js', 'app']) assert.equal(await sw.get(p), 'browser', p);
});

test('sw: a sign-in page, a redirect or a host\'s not-found page is never kept in a file\'s place; the pages are told when a file cannot be fetched', async () => {
  let mode = 'signed-out-cors';
  const sw = loadSw(() => {
    if (mode === 'signed-out-cors') throw new TypeError('Failed to fetch'); // redirected to another host's sign-in
    if (mode === 'signed-out-no-cors') return answer({ ok: false, status: 0, type: 'opaque' });
    if (mode === 'moved') return answer({ redirected: true, what: 'sign-in page' });
    if (mode === 'missing') return answer({ ok: false, status: 404, what: '404 page' });
    return answer({ what: 'the file' });
  });
  await assert.rejects(sw.get('occt.wasm'), /Failed to fetch/);
  mode = 'signed-out-no-cors';
  assert.equal((await sw.get('jdtakeoff/app.js', 'no-cors')).type, 'opaque');
  mode = 'moved';
  assert.equal((await sw.get('app.js')).what, 'sign-in page');
  mode = 'missing';
  assert.equal((await sw.get('jdtakeoff/app.js')).status, 404);
  await tick();
  assert.deepEqual(sw.kept(), [], 'nothing kept');
  assert.deepEqual(sw.told.map((m) => `${m.almost} ${m.file}`), ['cannot-fetch occt.wasm', 'cannot-fetch jdtakeoff/app.js', 'cannot-fetch app.js'], 'told for each that could not be fetched (not for a host\'s 404)');
  // signed in again: the file is fetched and kept
  mode = 'ok';
  assert.equal((await sw.get('occt.wasm')).what, 'the file');
  await tick();
  assert.deepEqual(sw.kept(), ['/occt.wasm']);
});

test('sw: once the sign-in has run out, a program kept here still opens in its frame; one not kept waits for the sign-in', async () => {
  let signedIn = true;
  const sw = loadSw((req) => {
    const p = new URL(req.url).pathname;
    if (p === '/signin.txt') return signedIn ? answer({ what: 'signed in' }) : answer({ ok: false, status: 0, type: 'opaqueredirect' });
    if (!signedIn) return answer({ ok: false, status: 0, type: 'opaqueredirect' }); // the sign-in page, on another host
    if (p === '/cad.html' || p === '/jdpdf/index.html') return answer({ ok: false, status: 0, type: 'opaqueredirect' }); // the host's move
    return answer({ what: p });
  });
  // signed in: the frame's move is passed on (the browser follows it), the moved-to page kept
  assert.equal((await sw.get('cad.html', 'navigate', 'iframe')).type, 'opaqueredirect');
  assert.equal((await sw.get('cad', 'navigate', 'iframe')).what, '/cad');
  await tick();
  assert.deepEqual(sw.told, [], 'a move of the host is no sign-in');
  // the sign-in runs out: the kept program opens from the copy, and the hub is told
  signedIn = false;
  assert.equal((await sw.get('cad.html', 'navigate', 'iframe')).what, '/cad');
  // a program not kept: the sign-in page is passed on (the frame cannot show it; the hub's bar asks to sign in again)
  assert.equal((await sw.get('jdpdf/index.html', 'navigate', 'iframe')).type, 'opaqueredirect');
  // the hub page in its own window goes to the sign-in
  assert.equal((await sw.get('', 'navigate', 'document')).type, 'opaqueredirect');
  await tick();
  assert.deepEqual(sw.told.map((m) => m.file), ['cad.html', 'jdpdf/index.html']);
});

test('sw (c119w): asked once AlmostCAD has started, it fetches every part of AlmostCAD it has not kept, one at a time', async () => {
  let online = true;
  let inFlight = 0, most = 0;
  const sw = loadSw(async (req) => {
    if (!online) throw new TypeError('Failed to fetch');
    inFlight++; most = Math.max(most, inFlight);
    await tick();
    inFlight--;
    return answer({ what: new URL(req.url).pathname });
  });
  // the part the page already loaded is kept as it came
  assert.equal((await sw.get('chunks/toolsets-A.js')).what, '/chunks/toolsets-A.js');
  await tick();
  sw.asked.length = 0;
  await sw.message({ almost: 'something else' });
  assert.deepEqual(sw.asked, [], 'another message starts nothing');
  await sw.message({ almost: 'precache' });
  assert.deepEqual(sw.asked, ['/chunks/chunk-B.js', '/chunks/dtsText-C.js'], 'only the parts not kept yet, and only this version\'s files');
  assert.equal(most, 1, 'one at a time');
  assert.deepEqual(sw.kept(), ['/chunks/chunk-B.js', '/chunks/dtsText-C.js', '/chunks/toolsets-A.js']);
  assert.equal(JSON.stringify(sw.replies), JSON.stringify([{ almost: 'precached', fetched: 2 }]), 'the page is told how many');
  // asked again: nothing to fetch; with no connection the parts kept still answer
  sw.asked.length = 0;
  await sw.message({ almost: 'precache' });
  assert.deepEqual(sw.asked, []);
  online = false;
  assert.equal((await sw.get('chunks/dtsText-C.js')).what, '/chunks/dtsText-C.js', 'a part never loaded by a page opens from the copy');
});

test('sw (c119w): the background fetch keeps no sign-in page and stops at the first part it cannot fetch', async () => {
  let mode = 'moved';
  const sw = loadSw(() => (mode === 'moved' ? answer({ redirected: true, what: 'sign-in page' }) : mode === 'offline' ? Promise.reject(new TypeError('Failed to fetch')) : answer({ what: 'the part' })));
  await sw.message({ almost: 'precache' });
  assert.deepEqual(sw.kept(), [], 'a sign-in page is never kept in a part\'s place');
  assert.equal(sw.asked.length, 1, 'stopped at the first');
  mode = 'offline';
  sw.asked.length = 0;
  await sw.message({ almost: 'precache' });
  assert.equal(sw.asked.length, 1, 'no connection: stopped at the first, asked again at the next start');
  mode = 'ok';
  await sw.message({ almost: 'precache' });
  assert.deepEqual(sw.kept(), ['/chunks/chunk-B.js', '/chunks/dtsText-C.js', '/chunks/toolsets-A.js']);
});
