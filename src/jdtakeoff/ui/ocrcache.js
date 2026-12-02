// What OCR read on a sheet, kept (round 7): reading a scanned set took minutes a sheet, and it took them again on Read
// Again, on opening the set another day and after every update of the engine. The words are kept by the host (the
// desktop app: userData/jdtakeoff/ocr; a browser: its own storage) under a key made from the set's contents, the page,
// what was read (the whole page, or the places read one line each) and how OCR reads (ui/ocr.js OCR_FORMAT) - so a
// changed set, another page or another way of reading never takes another's words.

/** SHA-256 of bytes, as hex. */
export async function sha256Hex(data) {
  const d = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The key a reading is kept under (40 hex): the set's hash, the page, the places read (null: the whole page), or the
 * title block read on its own (head: its box) for a sheet the takeoff does not read further.
 */
export async function ocrKey({ format, setHash, n, regions = null, head = null }) {
  const at = (q) => q.map((v) => Math.round(v * 100) / 100).join(',');
  const r = head ? `head:${at(head)}` : regions ? regions.map(at).join(';') : 'page';
  return (await sha256Hex(new TextEncoder().encode(`${format}|${setHash}|${n}|${r}`))).slice(0, 40);
}

/**
 * The engine's OCR reader with the kept readings in front of it: read(a) runs only for what was never read.
 * get(key) -> words | null, set(key, words): the host's (a failure of either reads, as if nothing were kept).
 * onHit(a): a reading came from what was kept (the busy text says so).
 */
export function cachedOcr(read, { format, setHash, get, set, onHit = null }) {
  const f = async (a) => {
    let key = null, hkey = null;
    try {
      key = await ocrKey({ format, setHash, n: a.n, regions: a.regions || null });
      const kept = await get(key);
      if (Array.isArray(kept)) { onHit?.(a); return kept; }
      // (a sheet read before by its title block alone, that still says it is not read further)
      if (a.head) {
        hkey = await ocrKey({ format, setHash, n: a.n, head: a.head.box });
        const h = await get(hkey);
        if (Array.isArray(h) && a.head.decide(h) === 'stop') { onHit?.(a); const out = h.slice(); out.stopped = true; return out; }
      }
    } catch { /* nothing kept: read it */ }
    const words = await read(a);
    const k = words?.stopped ? hkey : key;
    if (k && Array.isArray(words)) { try { await set(k, words); } catch { /* not kept: read again next time */ } }
    return words;
  };
  // (the reader under it reads a title block first: so does this)
  f.head = !!read.head;
  return f;
}
