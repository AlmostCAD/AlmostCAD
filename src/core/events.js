/** Tiny event emitter. on() returns an unsubscribe function. */
export class Emitter {
  constructor() { this._h = new Map(); }
  on(type, fn) {
    if (!this._h.has(type)) this._h.set(type, new Set());
    this._h.get(type).add(fn);
    return () => this.off(type, fn);
  }
  once(type, fn) {
    const off = this.on(type, (...a) => { off(); fn(...a); });
    return off;
  }
  off(type, fn) { this._h.get(type)?.delete(fn); }
  emit(type, ...args) {
    const s = this._h.get(type);
    if (!s) return;
    for (const fn of [...s]) {
      try { fn(...args); } catch (e) { console.error(`[event ${type}]`, e); }
    }
  }
}

/** Monotonic id generator with a prefix: uid('f') -> 'f_k3j9x2'. */
let _ctr = 0;
export function uid(prefix = 'id') {
  _ctr = (_ctr + 1) % 46656;
  return `${prefix}_${Date.now().toString(36).slice(-5)}${_ctr.toString(36).padStart(3, '0')}${Math.floor(Math.random() * 1296).toString(36).padStart(2, '0')}`;
}

/** Debounce helper. */
export function debounce(fn, ms) {
  let t = null;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.cancel = () => clearTimeout(t);
  return d;
}

/** Deep clone for plain JSON data. */
export const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
