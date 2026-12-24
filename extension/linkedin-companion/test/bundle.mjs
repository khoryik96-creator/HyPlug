// The page locations and what checks them, as the worker puts them into a LinkedIn tab (readtab.js READER_FILES),
// for tests of the places read by recipe and of healing (1.26.0). Made-up pages only.
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';

export const {JSDOM} = createRequire(new URL('../../../web/package.json', import.meta.url))('jsdom');
export const READER_FILES = ['linkedinwords.js', 'linkedinplaces.js', 'findcheck.js', 'findrecipe.js', 'linkedinfind.js'];
export const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
export const bundle = (...more) => [...READER_FILES, ...more].map(read).join('\n;\n');
export const plain = value => (value === undefined ? value : JSON.parse(JSON.stringify(value)));

/**
 * A LinkedIn page in JSDOM with the bundle and more files run in it. Every element is drawn unless shown(el) says not
 * (JSDOM draws nothing); before(window) runs first (a test's storage, an older companion's places).
 */
export function page(html, {url = 'https://www.linkedin.com/feed/', files = [], shown = () => true, before} = {}) {
  const {window} = new JSDOM(html, {url, runScripts: 'outside-only'});
  window.Element.prototype.getClientRects = function () { return shown(this) ? [{}] : []; };
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {get() { return this.textContent; }});
  before?.(window);
  window.eval(bundle(...files));
  return window;
}

/**
 * A page sample's nodes ({tag, depth, attrs?, text?}, pagesample.js) as a document, as HyPlug's server reads one: each
 * node's own text before its children, a space between them; nodes of depth 0 side by side. Returns the window and the
 * elements in node order.
 */
export function fromSample(nodes) {
  const window = page('<!doctype html><body></body>');
  const {document} = window;
  const els = [], open = [];
  for (const node of nodes) {
    const el = document.createElement(node.tag);
    for (const [name, value] of Object.entries(node.attrs || {})) el.setAttribute(name, value);
    if (node.text) el.append(node.text);
    open.length = node.depth;
    const parent = node.depth ? open[node.depth - 1] : document.body;
    parent.append(' ', el);
    open[node.depth] = el;
    els.push(el);
  }
  return {window, els};
}

/** A page's elements as page-sample nodes (made-up pages written as HTML, for the shared recipe cases). */
export function toSample(html) {
  const {window} = new JSDOM(`<!doctype html><body>${html}</body>`);
  const nodes = [];
  const walk = (el, depth) => {
    const node = {tag: el.tagName.toLowerCase(), depth};
    const attrs = Object.fromEntries([...el.attributes].map(a => [a.name, a.value]));
    if (Object.keys(attrs).length) node.attrs = attrs;
    const text = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue).join(' ').replace(/\s+/g, ' ').trim();
    if (text) node.text = text;
    nodes.push(node);
    for (const child of el.children) walk(child, depth + 1);
  };
  for (const el of window.document.body.children) walk(el, 0);
  return nodes;
}
