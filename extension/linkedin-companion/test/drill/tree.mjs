// The drill (1.27.0): made-up LinkedIn pages as a small tree, so that a redesign is a function from tree to tree.
//
// h(tag, attributes, ...kids) makes an element; a string is text. In the attributes:
// - look: how it is drawn, whatever its classes are: 'none' (not drawn), 'vh' (there for screen readers only, one
//   pixel: a browser still says it has a box and still gives its words), 'invisible' (visibility: hidden), 'flex',
//   'inline', 'bold', 'over' (floats over the page wherever one scrolls, as the chat does), 'grey' (a bar where words
//   are still to come). It becomes a class of the page's own style sheet, never a word a reader could go by.
// - m: what the element means, for the redesigns and the drill alone (never drawn): name, card, fact, side, core,
//   list, late, press, menu... (redesigns.mjs says what each does).
//
// document(tree) is the page's HTML. mark (press, menu, shadow) becomes a data-drill attribute that stage() (stage.mjs)
// takes out of the page before any reader sees it.

export const h = (tag, attrs, ...kids) => {
  const {m, look, ...a} = attrs || {};
  return {tag, a, look: look || '', m: m || {}, kids: kids.flat(Infinity).filter(k => k !== null && k !== undefined && k !== false && k !== '')};
};
export const isEl = n => typeof n === 'object';

/** A copy of the tree with each element given to change (its kids changed already): change may return a node, a list or null (left out). */
export function map(node, change) {
  if (!isEl(node)) return node;
  const kids = node.kids.flatMap(k => { const r = map(k, change); return r === null || r === undefined ? [] : r; });
  return change({...node, a: {...node.a}, m: {...node.m}, kids}) ?? null;
}
export function* walk(node, up = []) {
  if (!isEl(node)) return;
  yield [node, up];
  for (const k of node.kids) yield* walk(k, [...up, node]);
}
export const find = (node, test) => { for (const [n, up] of walk(node)) if (test(n, up)) return n; return null; };
/** The words in a node, in order (hidden ones too). */
export const words = node => (isEl(node) ? node.kids.map(words).join(' ') : node).replace(/\s+/g, ' ').trim();

export const HEADING = /^h[1-6]$/;
/** Elements that hold others (a wrapper may go inside one); never one whose HTML allows only some kids, or lines of words. */
export const HOLDS = new Set(['div', 'section', 'main', 'aside', 'article', 'li', 'header', 'footer', 'nav', 'dd', 'td']);

export const LOOKS = {
  none: 'display:none', invisible: 'visibility:hidden', flex: 'display:flex', inline: 'display:inline', bold: 'font-weight:700',
  vh: 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap',
  over: 'position:fixed;right:20px;bottom:0', grey: 'background-color:#ddd;height:12px;width:200px',
};
/** The class each look has on this page: its own on every page. */
export const lookClasses = salt => Object.fromEntries(Object.keys(LOOKS).map((l, i) => [l, `k${(salt * 7919 + i * 104729 + 40487).toString(36)}`]));
export const css = classes => Object.entries(LOOKS).map(([l, rule]) => `.${classes[l]}{${rule}}`).join('');

const VOID = new Set(['img', 'input', 'hr', 'br', 'meta', 'link', 'iframe']);
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const attr = s => esc(s).replace(/"/g, '&quot;');

export function html(node, classes) {
  if (!isEl(node)) return esc(node);
  const a = {...node.a};
  if (node.look) a.class = [a.class, classes[node.look]].filter(Boolean).join(' ');
  const mark = {...(node.m.press ? {press: node.m.press} : {}), ...(node.m.menu ? {menu: node.m.menu} : {}), ...(node.m.shadow ? {shadow: 1} : {})};
  if (Object.keys(mark).length) a['data-drill'] = JSON.stringify(mark);
  const list = Object.entries(a).filter(([, v]) => v !== null && v !== undefined && v !== false).map(([k, v]) => (v === true ? ` ${k}` : ` ${k}="${attr(v)}"`)).join('');
  if (VOID.has(node.tag)) return `<${node.tag}${list}>`;
  // A space between two inline neighbours, as LinkedIn's own HTML has; blocks need none.
  return `<${node.tag}${list}>${node.kids.map(k => html(k, classes)).join(' ')}</${node.tag}>`;
}

/** The page as a browser gets it. */
export const page = (tree, title, classes) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css(classes)}</style></head>${html(tree, classes)}</html>`;

/** A random source with a seed (mulberry32): the same seed, the same pages. */
export function random(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {next, int: n => Math.floor(next() * n), pick: list => list[Math.floor(next() * list.length)],
    some: (list, n) => { const left = [...list], out = []; while (left.length && out.length < n) out.push(...left.splice(Math.floor(next() * left.length), 1)); return out; }};
}
/** A number for a text, for a seed of its own. */
export const hash = text => [...String(text)].reduce((x, c) => Math.imul(x ^ c.codePointAt(0), 16777619) >>> 0, 2166136261);
