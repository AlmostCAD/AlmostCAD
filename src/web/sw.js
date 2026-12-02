// The web version's offline copy (tools/build-web.mjs writes the version and the file list in): each file of this
// version is kept the first time it is fetched, so the CAD kernel (tens of MB) downloads once and the suite opens with
// no connection after. Pages are asked of the server first (a new version shows as soon as it is up), the copy when
// there is no connection. A new version's copy replaces the old one once it is in charge.
// (0.84.0) Hosts that hide ".html" (Cloudflare Pages sends cad.html on to /cad, jdtakeoff/index.html to /jdtakeoff/)
// are the same file: kept and found again under the file's own name, so the programs open with no connection there
// too. Only the site's own answers are kept - never a sign-in page a private site (HOSTING.txt) sends in a file's place,
// nor a page the host shows for a file it does not have; when one of the suite's files cannot be fetched, the pages are
// told, and the hub asks whether the sign-in has run out (src/web/webhub.js). Once it has, a program kept here still
// opens in its frame (a frame cannot show the sign-in page); what is not kept waits for the sign-in.
const VERSION = '__CACHE_VERSION__';
const FILES = new Set(__FILES__);
// (c119w) AlmostCAD's parts (tools/build-web.mjs): fetched in the background once AlmostCAD has started (it asks)
const PRECACHE = __PRECACHE__;
const CACHE = `almostcad-${VERSION}`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('almostcad-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

const scopePath = () => new URL(self.registration.scope).pathname;
/**
 * The site's file a request is for ('' for the hub page), or null when it is not one of this version's files. The
 * names a host may use for a page are the page: "cad" and "cad.html", "jdtakeoff/" and "jdtakeoff/index.html", "" and
 * "index.html".
 */
function ownFile(url) {
  const u = new URL(url);
  if (u.origin !== self.location.origin || !u.pathname.startsWith(scopePath())) return null;
  let rel;
  try { rel = decodeURIComponent(u.pathname.slice(scopePath().length)); } catch { return null; }
  if (rel === '' || rel === 'index.html') return '';
  if (FILES.has(rel)) return rel;
  if (!rel.endsWith('/') && FILES.has(`${rel}.html`)) return `${rel}.html`;
  if (rel.endsWith('/') && FILES.has(`${rel}index.html`)) return `${rel}index.html`;
  return null;
}
/** What the copy is kept under: the file's own address (one entry whatever name the host gave it). */
const keyOf = (rel) => new URL(rel, self.registration.scope).href;
/** Only the site's own, whole answer is kept (not a redirect, not another site's page, not a host's not-found page). */
const keepable = (res) => res.ok && res.status === 200 && res.type === 'basic' && !res.redirected;

/**
 * Has a private site's sign-in run out? signin.txt asked of the server (never of this copy): a sign-in page in its place
 * says so. No connection, or a site with no sign-in: false.
 */
async function signedOut() {
  try {
    const r = await fetch(new URL(`signin.txt?t=${Date.now()}`, self.registration.scope).href, { cache: 'no-store', redirect: 'manual', credentials: 'same-origin' });
    return r.type === 'opaqueredirect';
  } catch {
    return false;
  }
}
/** A file of the suite could not be fetched: the pages are told (the hub checks the sign-in). */
function tellCannotFetch(rel) {
  self.clients.matchAll({ type: 'window' }).then((cs) => { for (const c of cs) c.postMessage({ almost: 'cannot-fetch', file: rel }); }).catch(() => {});
}

/**
 * (c119w) Keeps every one of `files` this copy has not kept yet: fetched one at a time (a page asks once it has
 * started, so they never hold up its start). Resolves with how many were fetched.
 */
let precaching = null;
async function precache(files) {
  const cache = await caches.open(CACHE);
  let n = 0;
  for (const rel of files) {
    if (!FILES.has(rel)) continue;
    const key = keyOf(rel);
    if (await cache.match(key)) continue;
    try {
      const res = await fetch(key, { credentials: 'same-origin' });
      if (keepable(res)) { await cache.put(key, res); n++; } else break; // a sign-in page or a host's error: later
    } catch {
      break; // no connection: the next start asks again
    }
  }
  return n;
}
self.addEventListener('message', (e) => {
  if (e.data?.almost !== 'precache') return;
  precaching ||= precache(PRECACHE).finally(() => { precaching = null; });
  const done = precaching.then((n) => { e.source?.postMessage?.({ almost: 'precached', fetched: n }); }, () => {});
  e.waitUntil?.(done);
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const rel = ownFile(req.url);
  if (rel === null) return;
  const page = req.mode === 'navigate' || rel === '' || rel.endsWith('.html');
  const key = keyOf(rel);
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (page) {
      // the server first (the newest version), the copy without a connection; a sign-in page or a host's move to the
      // page's other name is passed on as it is (the browser follows it)
      try {
        const res = await fetch(req);
        if (keepable(res)) cache.put(key, res.clone());
        // a program's page in its frame, answered by a move: the host's other name for it, or a sign-in page (which a
        // frame cannot show). When the sign-in has run out, the program opens from the copy if it is kept, and the hub
        // is told (its bar asks to sign in again)
        if (res.type === 'opaqueredirect' && req.destination === 'iframe' && rel !== '' && await signedOut()) {
          tellCannotFetch(rel);
          const kept = await cache.match(key);
          if (kept) return kept;
        }
        return res;
      } catch {
        const hit = (await cache.match(key)) || (await cache.match(req, { ignoreSearch: true }));
        if (hit) return hit;
        throw new Error('offline and not kept yet');
      }
    }
    const hit = (await cache.match(key)) || (await cache.match(req, { ignoreSearch: true }));
    if (hit) return hit;
    let res;
    try { res = await fetch(req); } catch (err) { tellCannotFetch(rel); throw err; }
    if (keepable(res)) cache.put(key, res.clone());
    else if (res.type === 'opaque' || res.type === 'opaqueredirect' || res.redirected) tellCannotFetch(rel);
    return res;
  })());
});
