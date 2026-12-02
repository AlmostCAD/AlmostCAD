// A very small stand-in for the page (no jsdom here): elements with attributes, children, classList, value, listeners
// and events fired by hand. Enough for the shared row builders (h() in src/ui/dom.js).
export class Node_ {}
class ClassList {
  constructor(el) { this.el = el; }
  _set() { return new Set((this.el.className || '').split(/\s+/).filter(Boolean)); }
  add(c) { const s = this._set(); s.add(c); this.el.className = [...s].join(' '); }
  remove(c) { const s = this._set(); s.delete(c); this.el.className = [...s].join(' '); }
  toggle(c, on) { (on === undefined ? !this.contains(c) : on) ? this.add(c) : this.remove(c); }
  contains(c) { return this._set().has(c); }
}
export class El extends Node_ {
  constructor(tag) { super(); this.tag = tag; this.attrs = {}; this.children = []; this.className = ''; this.style = {}; this.dataset = {}; this.listeners = {}; this.classList = new ClassList(this); this.value = ''; this.blurred = 0; this.parent = null; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'value') this.value = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }
  append(...c) { for (const x of c) { if (x instanceof El) x.parent = this; this.children.push(x); } }
  blur() { this.blurred++; this.fire('blur'); }
  fire(t, ev = {}) { const e = { type: t, target: this, defaultPrevented: false, propagationStopped: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.propagationStopped = true; }, ...ev }; for (const f of this.listeners[t] || []) f(e); return e; }
  find(pred) { if (pred(this)) return this; for (const c of this.children) { const r = c instanceof El ? c.find(pred) : null; if (r) return r; } return null; }
  get text() { return this.children.map((c) => (typeof c === 'string' ? c : c instanceof El ? c.text : '')).join(''); }
}
class Text extends Node_ { constructor(t) { super(); this.t = t; } }
export function installDom() {
  const prev = { document: globalThis.document, Node: globalThis.Node };
  globalThis.Node = Node_;
  globalThis.document = { createElement: (t) => new El(t), createTextNode: (t) => String(t) };
  // the text nodes are plain strings: h() appends `c instanceof Node ? c : createTextNode(c)`
  return () => { globalThis.document = prev.document; globalThis.Node = prev.Node; };
}
