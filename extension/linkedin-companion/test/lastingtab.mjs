// A made-up LinkedIn page in JSDOM with the second way of reading in it (lasting*.js, 1.27.0), for its tests: pages
// written for one rule each, with no class, id or data attribute to go by.
import {readdirSync} from 'node:fs';

import {read as source} from './bundle.mjs';
import {jsdomTab} from './drill/stage.mjs';
import {css, lookClasses} from './drill/tree.mjs';

export const FILES = ['linkedinwords.js', ...readdirSync(new URL('..', import.meta.url)).filter(f => /^lasting.*\.js$/.test(f)).sort()];
export const L = 'https://www.linkedin.com', classes = lookClasses(1);
/** A page with this body, and the second way in it: ask(read, args), look(expression) run beside it (L: its parts), and the tab itself. loaded: where it was loaded, before a click moved its address. */
export async function on(url, title, body, loaded) {
  const tab = jsdomTab({url: L + url, classes, ...(loaded ? {loaded: L + loaded} : {}), steps: [`<!doctype html><html><head><title>${title}</title><style>${css(classes)}</style></head><body>${body}</body></html>`]});
  await tab.eval(FILES.map(source).join('\n;\n'));
  return {tab, ask: (read, args) => tab.run((r, a) => { const {lines, ...got} = globalThis.HyplugLasting.read(r, a); return got; }, read, args),
    look: expression => tab.run(new Function(`const L = globalThis.HyplugLasting, page = L.look(); return ${expression};`))};
}
export const people = ids => `/search/results/people/?currentCompany=${encodeURIComponent(JSON.stringify(ids))}`;
export const row = (...lines) => `<div>${lines.map(l => `<div>${l}</div>`).join('')}</div>`;
export const a = (href, words, more = '') => `<a href="${href}"${more}>${words}</a>`;
