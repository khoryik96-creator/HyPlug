// The drill's pages in a browser (1.27.0): the same page in JSDOM, which draws nothing, and in Chromium, which does.
//
// - stage(): run in the page once it is there (and again after each of its steps is drawn): takes the drill's marks out
//   of the page, so no reader can see them, puts what LinkedIn draws in a web component into an open shadow root, and
//   makes the buttons a person can press answer (the profile's More opens its menu; every press is kept).
// - drawn(window, classes): JSDOM's getClientRects, getComputedStyle, innerText and boxes as a browser has them:
//   what is hidden has no box, a line for screen readers only has one of 1 by 1 and still gives its words, blocks and
//   the kids of a flex box stand on lines of their own, nothing of a shadow root is in its host's words.
//   test/drill/drill.test.mjs holds it against Chromium.
// - jsdomTab(page), chromiumTab(browser, page): {run(func, ...args), eval(source), draw(html, title), close()}: a tab
//   with the page, for ways.mjs, which reads it in either the same way.
import {JSDOM} from '../bundle.mjs';

export function stage(now) {
  const root = document;
  const drill = globalThis.__drill ||= {pressed: [], clock: 0};
  if (!drill.now) { drill.now = now; Date.now = () => drill.now + drill.clock; }
  const marked = [...root.querySelectorAll('[data-drill]')].map(el => { const mark = JSON.parse(el.getAttribute('data-drill')); el.removeAttribute('data-drill'); return [el, mark]; });
  const menus = [];
  for (const [el, mark] of marked) {
    if (mark.menu) { menus.push({key: mark.menu, el, parent: el.parentElement, next: el.nextSibling}); el.remove(); }
  }
  for (const [el, mark] of marked) {
    if (!mark.press) continue;
    el.addEventListener('click', e => {
      e.preventDefault();
      if (e.drillSeen) return; // the innermost thing pressed is the one pressed
      e.drillSeen = true;
      drill.pressed.push(mark.press);
      for (const m of menus.filter(m => m.key === mark.press)) {
        if (m.el.isConnected) { m.el.remove(); el.setAttribute('aria-expanded', 'false'); } else { m.parent.insertBefore(m.el, m.next?.parentNode === m.parent ? m.next : null); el.setAttribute('aria-expanded', 'true'); }
      }
    });
  }
  for (const [el, mark] of marked.reverse()) {
    if (!mark.shadow || el.shadowRoot) continue;
    const kids = [...el.childNodes], shadow = el.attachShadow({mode: 'open'});
    const style = document.createElement('style');
    style.textContent = document.querySelector('style')?.textContent || '';
    shadow.append(style, ...kids);
    for (const m of menus) if (m.parent === el) m.parent = shadow;
  }
}

const NONE = new Set(['HEAD', 'SCRIPT', 'STYLE', 'TEMPLATE', 'TITLE', 'META', 'LINK', 'NOSCRIPT']);
const BLOCK = new Set(['HTML', 'BODY', 'DIV', 'P', 'SECTION', 'MAIN', 'ASIDE', 'ARTICLE', 'HEADER', 'FOOTER', 'NAV', 'UL', 'OL', 'DL', 'DT', 'DD', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'FIGURE', 'FORM', 'HR', 'BLOCKQUOTE', 'FIELDSET', 'DIALOG', 'ADDRESS', 'DETAILS', 'SUMMARY', 'PRE']);
const DISPLAY = {LI: 'list-item', TABLE: 'table', TBODY: 'table-row-group', THEAD: 'table-header-group', TR: 'table-row', TD: 'table-cell', TH: 'table-cell',
  BUTTON: 'inline-block', INPUT: 'inline-block', SELECT: 'inline-block', TEXTAREA: 'inline-block'};
const PICTURE = /^(?:IMG|INPUT|SVG)$/i;
const LINE = new Set(['block', 'flex', 'list-item', 'table', 'table-caption', 'flow-root', 'grid']);

/** JSDOM with the drawing a browser would do (classes: the page's looks). */
export function drawn(window, classes) {
  const byClass = new Map(Object.entries(classes).map(([look, c]) => [c, look]));
  const kept = new WeakMap(); // an element's own look: classes do not change in the drill
  const up = el => el.parentElement || (el.parentNode?.nodeType === 11 ? el.parentNode.host || null : null);
  const look = el => {
    let l = kept.get(el);
    if (l === undefined) { l = [...el.classList].map(c => byClass.get(c)).find(Boolean) || ''; kept.set(el, l); }
    return l;
  };
  const display = el => {
    const l = look(el);
    if (l === 'none' || el.hasAttribute('hidden') || NONE.has(el.tagName)) return 'none';
    if (l === 'flex') return 'flex';
    if (l === 'vh') return 'block';
    const parent = up(el), own = l === 'inline' ? 'inline' : DISPLAY[el.tagName] || (BLOCK.has(el.tagName) ? 'block' : 'inline');
    if (parent && look(parent) === 'flex' && /^inline/.test(own)) return 'block'; // a flex box's kids are blocks
    return own;
  };
  const inherited = (el, of, otherwise) => { for (let n = el; n; n = up(n)) { const v = of(n); if (v) return v; } return otherwise; };
  const visibility = el => inherited(el, n => (look(n) === 'invisible' ? 'hidden' : ''), 'visible');
  const rendered = el => {
    if (!el.isConnected) return false;
    for (let n = el; n; n = up(n)) {
      if (display(n) === 'none') return false;
      const p = n.parentElement;
      if (p?.shadowRoot) return false; // a host with a shadow root draws that, not what is left beside it
    }
    return true;
  };
  window.getComputedStyle = el => {
    const l = look(el), vh = l === 'vh';
    const s = {display: rendered(el) ? display(el) : display(el) === 'none' ? 'none' : display(el), visibility: visibility(el), opacity: '1',
      fontWeight: inherited(el, n => (look(n) === 'bold' || /^(?:B|STRONG|H[1-6])$/.test(n.tagName) ? '700' : ''), '400'),
      fontStyle: inherited(el, n => (/^(?:EM|I)$/.test(n.tagName) ? 'italic' : ''), 'normal'),
      position: vh ? 'absolute' : l === 'over' ? 'fixed' : 'static', backgroundColor: l === 'grey' ? 'rgb(221, 221, 221)' : 'rgba(0, 0, 0, 0)', width: vh ? '1px' : 'auto', height: vh ? '1px' : 'auto', overflow: vh ? 'hidden' : 'visible',
      clip: vh ? 'rect(0px, 0px, 0px, 0px)' : 'auto', clipPath: 'none', whiteSpace: vh ? 'nowrap' : 'normal', textTransform: 'none'};
    s.getPropertyValue = name => s[name.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] ?? '';
    return s;
  };
  // A box: one under the other, in the page's order, the side column to the right.
  const box = el => {
    if (!rendered(el)) return {x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0};
    const vh = inherited(el, n => (look(n) === 'vh' ? 'vh' : ''), '');
    let y = 0;
    for (let n = el; n; n = up(n)) { y++; for (let p = n.previousElementSibling; p; p = p.previousElementSibling) y += 40 + 40 * p.getElementsByTagName('*').length; }
    const width = vh ? 1 : 300, height = vh ? 1 : 20;
    return {x: 0, y, left: 0, top: y, right: width, bottom: y + height, width, height};
  };
  const P = window.Element.prototype;
  P.getBoundingClientRect = function () { return box(this); };
  P.getClientRects = function () { return rendered(this) ? [{}] : []; };
  P.checkVisibility = function (o) { return rendered(this) && !((o?.visibilityProperty || o?.checkVisibilityCSS) && visibility(this) === 'hidden'); };
  for (const [name, side] of [['offsetWidth', 'width'], ['offsetHeight', 'height']]) Object.defineProperty(window.HTMLElement.prototype, name, {configurable: true, get() { return box(this)[side]; }});
  P.scrollIntoView = P.scrollBy = function () {};
  // innerText as the standard has it: blocks on lines of their own, a paragraph with an empty line around it.
  const collect = (node, out) => {
    if (node.nodeType === 3) { if (visibility(node.parentElement || node.parentNode.host) !== 'hidden') out.push(node.nodeValue); return; }
    if (node.nodeType !== 1) return;
    const d = display(node);
    if (d === 'none') return;
    if (PICTURE.test(node.tagName)) { out.push(LINE.has(d) ? -1 : '\uFFFC'); return; } // a picture in a line keeps the space beside it
    if (node.tagName === 'BR') { out.push(1); return; }
    const breaks = node.tagName === 'P' ? 2 : LINE.has(d) ? 1 : 0;
    if (breaks) out.push(-breaks);
    if (!node.shadowRoot) for (const c of node.childNodes) collect(c, out);
    if (breaks) out.push(-breaks);
    if (d === 'table-cell' && node.nextElementSibling) out.push('\t');
    if (d === 'table-row' && node.nextElementSibling) out.push(1);
  };
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {configurable: true, get() {
    if (!rendered(this)) return this.textContent;
    const out = [];
    if (!this.shadowRoot) for (const c of this.childNodes) collect(c, out);
    let text = '', line = '', need = 0;
    const end = () => { const l = line.replace(/[ \n\r]+/g, ' ').replace(/^ | $/g, '').replaceAll('\uFFFC', ''); line = ''; if (!l) return; text += (text ? '\n'.repeat(need) : '') + l; need = 0; };
    for (const p of out) {
      if (typeof p === 'string') line += p;
      else if (p < 0) { end(); need = Math.max(need, -p); } else { end(); need++; }
    }
    end();
    return text;
  }});
}

/** The page in JSDOM. */
export function jsdomTab(page) {
  const {window} = new JSDOM(page.steps[0], {url: page.url, runScripts: 'outside-only', pretendToBeVisual: false});
  drawn(window, page.classes);
  window.performance.getEntriesByType = () => [{name: page.loaded || page.url}]; // where the page was loaded, before a click moved its address
  const run = async (func, ...args) => {
    window.__args = window.JSON.parse(JSON.stringify(args));
    const v = window.eval(`JSON.stringify((${func.toString()})(...globalThis.__args))`);
    return v === undefined ? undefined : JSON.parse(v);
  };
  const doc = new window.DOMParser();
  return {window, run, eval: async source => { window.eval(source); }, close: async () => window.close(),
    draw: async html => {
      const next = doc.parseFromString(html, 'text/html');
      window.document.title = next.title;
      window.document.body.replaceChildren(...[...next.body.childNodes].map(n => window.document.adoptNode(n)));
    }};
}

/** The page in Chromium (a Playwright browser): its address is LinkedIn's, answered here; nothing leaves the machine. */
export async function chromiumTab(browser, page) {
  const context = await browser.newContext({viewport: {width: 1280, height: 900}});
  await context.route('**/*', route => (route.request().url() === page.url
    ? route.fulfill({status: 200, contentType: 'text/html; charset=utf-8', body: page.steps[0]}) : route.abort()));
  const tab = await context.newPage();
  if (page.loaded) await tab.addInitScript(name => { performance.getEntriesByType = () => [{name}]; }, page.loaded);
  await tab.goto(page.url, {waitUntil: 'commit'});
  await tab.waitForLoadState('domcontentloaded');
  return {
    run: (func, ...args) => tab.evaluate(`JSON.stringify((${func.toString()})(...${JSON.stringify(args)}))`).then(v => (v === undefined ? undefined : JSON.parse(v))),
    eval: source => tab.evaluate(`(() => {${source}\n})()`).then(() => undefined),
    close: () => context.close(),
    draw: html => tab.evaluate(h => {
      const next = new DOMParser().parseFromString(h, 'text/html');
      document.title = next.title;
      document.body.replaceChildren(...[...next.body.childNodes].map(n => document.adoptNode(n)));
    }, html),
  };
}
