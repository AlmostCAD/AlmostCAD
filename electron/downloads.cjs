'use strict';
/**
 * The Downloads folder, for Insert McMaster-Carr Part (0.10). JDCAD never fetches anything from McMaster-Carr (their
 * terms forbid it): the user downloads a part's 3-D STEP in his own web browser, and this notices the finished file.
 * Pure Node (no Electron), so node:test runs it.
 *
 *   listCad(dir, {match, max}) -> [{path, name, size, mtime}] newest first: .step / .stp / .zip files (not empty)
 *   createWatcher({dir, onFile, intervalMs}) -> {start(), stop(), poll(), running}
 *     start() takes note of what is there; poll() (every intervalMs) reports each CAD file that appears or changes
 *     afterwards, once it is no longer growing (same size and time on two polls in a row). A browser's unfinished
 *     download (.crdownload, .part, .download, .tmp) never matches; Firefox's empty placeholder waits until it has data.
 */
const fs = require('node:fs');
const path = require('node:path');

const CAD = /\.(step|stp|zip)$/i;

async function listCad(dir, { match = '', max = 50 } = {}) {
  let names;
  try {
    names = await fs.promises.readdir(dir);
  } catch {
    return [];
  }
  const want = String(match || '').toLowerCase();
  const out = [];
  for (const name of names) {
    if (!CAD.test(name) || (want && !name.toLowerCase().includes(want))) continue;
    try {
      const file = path.join(dir, name);
      const st = await fs.promises.stat(file);
      if (st.isFile() && st.size > 0) out.push({ path: file, name, size: st.size, mtime: st.mtimeMs });
    } catch {
      /* gone between the listing and the look */
    }
  }
  out.sort((a, b) => b.mtime - a.mtime);
  return out.slice(0, Math.max(1, max));
}

function createWatcher({ dir, onFile, intervalMs = 1000 }) {
  let timer = null;
  let busy = false;
  let seen = new Map();     // name -> "size:mtime" already known (there at start, or reported)
  const pending = new Map(); // name -> "size:mtime" seen once, waiting to stay the same
  const sig = (f) => `${f.size}:${f.mtime}`;

  async function poll() {
    if (busy) return;
    busy = true;
    try {
      for (const f of await listCad(dir, { max: 5000 })) {
        const s = sig(f);
        if (seen.get(f.name) === s) continue;
        if (pending.get(f.name) === s) {
          seen.set(f.name, s);
          pending.delete(f.name);
          try {
            onFile(f);
          } catch {
            /* a listener's fault is not the watcher's */
          }
        } else pending.set(f.name, s);
      }
    } finally {
      busy = false;
    }
  }
  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }
  return {
    async start() {
      stop();
      seen = new Map((await listCad(dir, { max: 5000 })).map((f) => [f.name, sig(f)]));
      pending.clear();
      timer = setInterval(poll, intervalMs);
      timer.unref?.();
    },
    stop,
    poll,
    get running() {
      return !!timer;
    },
  };
}

module.exports = { listCad, createWatcher, CAD };
