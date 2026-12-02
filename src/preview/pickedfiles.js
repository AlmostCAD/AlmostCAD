// The files a person opens inside a new program's own page (its File › Open, which picks with a file input, or a file dropped on
// it): the host page learns where each one lives on disk, so the program's first Save of it writes back to that file instead of
// asking where (the hub knows a dropped or picked file's path: webUtils, through the host's pathForFile).
// watchPickedFiles(w, onFile): every File picked or dropped in the program's window `w` goes to onFile(file), once.

const watched = new WeakSet();

/** Watches the program's window: drops, file inputs that change, and file inputs it clicks without putting them on the page. */
export function watchPickedFiles(w, onFile) {
  if (!w || watched.has(w)) return;
  watched.add(w);
  const seen = new WeakSet();
  const take = (files) => {
    for (const f of Array.from(files || [])) {
      if (!f || seen.has(f)) continue;
      seen.add(f);
      try { onFile(f); } catch (err) { console.error('picked file:', err); }
    }
  };
  w.addEventListener('drop', (e) => take(e.dataTransfer && e.dataTransfer.files), true);
  w.addEventListener('change', (e) => { const t = e.target; if (t && t.type === 'file') take(t.files); }, true);
  // (a program may click an input it never puts on the page, as a file picker library does: its change does not reach the window)
  const proto = w.HTMLInputElement && w.HTMLInputElement.prototype;
  if (proto && typeof proto.click === 'function') {
    const click = proto.click;
    proto.click = function clickWatched(...args) {
      if (this && this.type === 'file') this.addEventListener('change', () => take(this.files), { once: true });
      return click.apply(this, args);
    };
  }
}
