// The companion's worker (browser.mjs) reading a real page: what it puts into a tab it opened (the reader, the page
// locations, HyPlug's fixes, a page sample) runs in that page (JSDOM), as Chrome runs it, so a test sees what the two
// do together (1.26.0). Made-up pages only.
import {browser, plain} from './browser.mjs';
import {JSDOM, read} from './bundle.mjs';

/**
 * A browser whose opened tabs are pages. html(url): the page LinkedIn shows; draw(window, n): what LinkedIn has drawn by
 * the tab's n-th read (from 0), run just before it. ready(window): a new page made ready, over what is below (the drill
 * draws its pages as a browser would, drill/stage.mjs). calls.read: how many reads each tab had. The rest as browser().
 */
export function liveBrowser({html, draw = () => undefined, ready = () => undefined, ...options}) {
  const b = browser({fast: true, ...options});
  const windows = new Map(), reads = new Map();
  const open = tab => {
    const {window} = new JSDOM(html(tab.url), {url: tab.url, runScripts: 'outside-only'});
    window.Element.prototype.getClientRects = function () { return this.closest('[data-undrawn]') ? [] : [{}]; };
    Object.defineProperty(window.HTMLElement.prototype, 'innerText', {configurable: true, get() { return this.textContent; }});
    // The tab's own copy of the companion's storage (linkedinfind.js load), read as it is when asked.
    window.chrome = {storage: {local: {get: async keys => window.JSON.parse(JSON.stringify(Object.fromEntries([keys].flat().map(k => [k, b.store.local[k]]))))},
      onChanged: {addListener() {}}}};
    ready(window);
    windows.set(tab.id, window);
    return window;
  };
  const fake = b.context.chrome.scripting.executeScript;
  b.context.chrome.scripting.executeScript = async details => {
    const tab = b.tabs.get(details.target.tabId);
    if (!tab || !/^https:\/\/www\.linkedin\.com\//.test(tab.url)) return fake(details);
    const window = windows.get(tab.id) || open(tab);
    if (details.files) { for (const f of details.files) window.eval(read(f)); return [{}]; }
    const {func, args = []} = details, name = func.name;
    if (name === 'useFind') b.calls.given.push({tabId: tab.id, find: plain(args[0]), served: plain(args[1]?.served || {})});
    if (name === 'useBuiltin') b.calls.builtin.push({tabId: tab.id});
    if (details.args && !['useFind', 'pageSample', 'readLasting'].includes(name)) { // a read (the second way's look is not one)
      const n = reads.get(tab.id) || 0;
      reads.set(tab.id, n + 1);
      draw(window, n);
    }
    window.given = window.JSON.parse(JSON.stringify(args));
    return [{result: plain(window.eval(`(${func.toString()})(...globalThis.given)`))}];
  };
  b.calls.reads = reads;
  return {...b, windows};
}
