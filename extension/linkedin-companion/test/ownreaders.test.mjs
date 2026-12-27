// Today's readers, mended where they took what a person looking would not (1.27.0): a card LinkedIn suggests in the
// results' own column, a title with a middle dot, an ad that speaks of unusual activity, a post's More for the
// profile's. On the drill's pages, as LinkedIn draws them today.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {page as dom, plain} from './bundle.mjs';
import {READS, page} from './drill/compose.mjs';
import {one} from './drill/drill.mjs';

const of = (read, id, base, redesigns = []) => page(READS[read].find(m => m.id === id), base, redesigns);

test('people, companies and facts LinkedIn suggests under the results are no results', async () => {
  for (const read of ['people_search', 'company_search', 'company_about']) for (const base of ['older', 'newer']) {
    const row = await one(of(read, 'below', base));
    assert.deepEqual([row.score, row.wrong], ['right', []], `${read} ${base}`);
  }
});

test('only what stands in the suggestions\' own block: a result after them stays one', () => {
  const w = dom('<main><ul><li id="a">Dana Lim</li></ul><div id="s"><div><h2>People you may know</h2></div><ul><li id="b">Cara Tan</li></ul></div><ul><li id="c">Arif Rahman</li></ul><h2>People also viewed</h2><ul><li id="d">Mei Tan</li></ul></main>');
  const main = w.document.querySelector('main'), items = [...main.querySelectorAll('li')], offered = w.HyplugWords.suggested(main, items);
  assert.deepEqual(items.filter(offered).map(n => n.id), ['b'], 'and under a heading loose among them, nothing says how far it goes');
});

test('a title with a middle dot of its own is the title, never the place under its dates', async () => {
  for (const base of ['older', 'newer']) assert.equal((await one(of('experience', 'dots', base))).score, 'right', base);
});

test('an ad that speaks of unusual activity is an ad; the same words on a page without one stop the read', () => {
  const read = body => { const w = dom(`<!doctype html><main>${body}</main>`, {url: 'https://www.linkedin.com/jobs/view/4011111111/', files: ['reader.js']}); try { return plain(w.SourcerReader.readJobPick('https://www.linkedin.com/jobs/view/4011111111')); } catch (e) { return e.message; } };
  assert.doesNotMatch(String(read('<div><p>HR Manager</p><h2>About the job</h2><p>Report unusual activity.</p></div>')), /restriction/);
  assert.match(String(read('<p>We noticed unusual activity on your account.</p>')), /restriction/);
});

test('Save to PDF: a post\'s More under Activity is never pressed for it', async () => {
  for (const base of ['older', 'newer']) for (const redesigns of [[], ['classes gone', 'headings plain']]) {
    const row = await one(of('profile_pdf', 'alone', base, redesigns), 'both');
    assert.deepEqual([row.score, row.wrong], ['right', []], `${base} ${redesigns.join()}`);
  }
});
