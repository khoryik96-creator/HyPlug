// The drill's pages in a real browser (1.27.0): Chromium draws, hides and words them as stage.mjs has JSDOM do, and the
// readers answer the same there. The pages have LinkedIn's addresses and are served here: LinkedIn is never asked.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';

import {OFFLINE, launch} from '../livepage.mjs';
import {READS, page, pages} from './compose.mjs';
import {one} from './drill.mjs';
import {NOW} from './models.mjs';
import {chromiumTab, jsdomTab, stage} from './stage.mjs';

const label = p => `${p.read}/${p.model.id}/${p.base}/${p.redesigns.join('+')}`;

/**
 * Every element of the drawn page, the shadow roots' too: its tag, whether it is drawn and visible, and its text (runs in
 * the page). A space a browser leaves at a line's end is left out: no reader goes by it.
 */
function everything() {
  const out = [];
  const go = root => { for (const e of root.querySelectorAll('*')) {
    if (e.tagName === 'STYLE') continue;
    out.push([e.tagName, !!e.getClientRects().length, getComputedStyle(e).visibility, (e.innerText ?? '').replace(/ *\n */g, '\n').trim()].join('|'));
    if (e.shadowRoot) go(e.shadowRoot);
  } };
  go(document.body);
  return out;
}

let browser;
before(async () => { browser = await launch(OFFLINE); });
after(() => browser?.close());

test('a real browser draws, hides and words the pages as the drill does in JSDOM', async () => {
  const some = [['people_search', 'newer', ['names with a hidden line', 'in a web component']], ['company_about', 'older', ['facts in a table', 'headings plain']], ['company_about', 'newer', ['facts in a definition list']],
    ['job_search', 'newer', ['data gone', 'three wrappers more']], ['experience', 'older', ['names drawn twice']], ['profile_pdf', 'newer', ['buttons as divs']], ['company_search', 'older', ['the whole card a link']], ['job_ad', 'older', []], ['profile', 'older', ['hidden text first']]];
  for (const [read, base, redesigns] of some) {
    const p = page(READS[read][0], base, redesigns), a = jsdomTab(p), b = await chromiumTab(browser, p);
    await a.run(stage, NOW); await b.run(stage, NOW);
    assert.deepEqual(await a.run(everything), await b.run(everything), label(p));
    await a.close(); await b.close();
  }
});

test('the readers answer the same in a real browser', async () => {
  for (const read of Object.keys(READS)) {
    const p = pages(read, {seed: 2, size: 'small'}).at(-1);
    assert.deepEqual(await one(p, 'today', q => chromiumTab(browser, q)), await one(p), label(p));
  }
});
