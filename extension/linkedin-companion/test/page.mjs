// A small fake page for the companion's own pages (popup.html, panel.html):
// the elements their scripts use, by id, and the page's scripts run in order
// in one realm with the chrome given. Enough to click a button and read what
// a page shows; the real layout is checked in a browser (screenshots).
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

class Element {
  constructor(id = '') {
    this.id = id; this.textContent = ''; this.hidden = false; this.className = ''; this.children = [];
    this.listeners = {}; this.parentElement = null; this.attributes = {}; this.ownerDocument = null; this.style = {};
  }
  addEventListener(type, f) { (this.listeners[type] ||= []).push(f); }
  /** A click: its listeners run, and what they started is awaited (a page's async handlers). */
  async click() { await Promise.all((this.listeners.click || []).map(f => f({target: this}))); }
  append(...nodes) { for (const n of nodes) { if (typeof n === 'object') n.parentElement = this; this.children.push(n); } }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  insertBefore(node, before) { const i = this.children.indexOf(before); this.children.splice(i < 0 ? this.children.length : i, 0, node); }
  get lastChild() { return this.children[this.children.length - 1] ?? null; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  focus() { if (this.ownerDocument) this.ownerDocument.activeElement = this; }
}

/** The page: document.getElementById makes each element on first use (with a parent, as popup.js expects). */
export function page(chrome, files, globals = {}) {
  const elements = new Map();
  const listeners = {};
  const document = {
    hidden: false,
    activeElement: null,
    getElementById: id => {
      if (!elements.has(id)) { const e = new Element(id); e.parentElement = new Element(); e.ownerDocument = document; elements.set(id, e); }
      return elements.get(id);
    },
    createElement: tag => Object.assign(new Element(), {tagName: String(tag).toUpperCase()}),
    createElementNS: (ns, tag) => Object.assign(new Element(), {tagName: String(tag), namespaceURI: ns}),
    createTextNode: text => ({nodeType: 3, textContent: String(text)}),
    addEventListener: (type, f) => { (listeners[type] ||= []).push(f); },
  };
  const closed = {count: 0};
  // Repeating timers are kept, not run (they would keep the test running): a test calls tick() for one round.
  const intervals = [];
  const setInterval = (f, ms) => { intervals.push({f, ms}); return intervals.length; };
  const tick = () => { for (const {f} of intervals) f(); };
  const context = vm.createContext({chrome, document, setTimeout, clearTimeout, setInterval, URL, TextEncoder, Promise, ...globals});
  context.globalThis = context;
  context.close = () => { closed.count++; };
  for (const f of files) vm.runInContext(readFileSync(new URL('../' + f, import.meta.url), 'utf8'), context);
  return {context, el: id => document.getElementById(id), closed, intervals, tick, document};
}

/** Lets pending promises and timers of up to ms settle. */
export const settle = (ms = 0) => new Promise(resolve => { setTimeout(resolve, ms); });
