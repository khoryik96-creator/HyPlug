// The drill holds itself to what it says (1.27.0): its pages hold their truth, are the same for the same seed, hide
// what a browser hides; its score tells a wrong answer from a refusal; and its way of asking today's readers is the
// worker's. Then today's companion on the pages as LinkedIn draws them today: no wrong answer but those known here.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';

import {OFFLINE, launch} from '../livepage.mjs';
import {BASES, READS, page, pages, together} from './compose.mjs';
import {drill, one, scoreOf} from './drill.mjs';
import {ACTIONS, throughWorker} from './live.mjs';
import {NOW} from './models.mjs';
import {NAMES, REDESIGNS, applies} from './redesigns.mjs';
import {score} from './score.mjs';
import {chromiumTab, jsdomTab, stage} from './stage.mjs';
import {hash, random} from './tree.mjs';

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
/** What the page must show for its truth to be read from it at all: words, and parts of addresses. */
function said({read, truth: t}) {
  const slug = u => String(u).replace(/\/$/, '').split('/').pop();
  const list = (xs, words, url) => ({words: xs.flatMap(words), links: xs.map(x => slug(x[url]))});
  if (t.absent || t.mustRefuse) return {words: [], links: []};
  return {
    company_people: () => ({words: t.canRefuse ? [] : [t.company_name], links: t.canRefuse ? [] : [t.company_id]}),
    people_search: () => list(t.people, x => [x.name, x.title], 'url'), recruiter: () => list(t.people, x => [x.name], 'url'),
    company_about: () => ({words: [t.name, t.industry, t.size, t.headquarters, t.about].filter(Boolean), links: []}),
    company_search: () => list(t.companies, x => [x.name, x.subtitle], 'url'),
    profile: () => ({words: [t.name], links: []}), profile_pdf: () => ({words: [t.name], links: []}),
    experience: () => ({words: t.roles.flatMap(r => [r.company_name, r.title]), links: t.roles.map(r => slug(r.company_url)).filter(Boolean)}),
    employment: () => ({words: [], links: []}),
    job_search: () => list(t.jobs, x => [x.role, x.company], 'url'), job_ad: () => ({words: [t.role, t.company, ...t.description], links: []}),
  }[read]();
}

test('every model is on its page, whatever the redesign: the words, the addresses, and the elements as drawn', async () => {
  const rng = random(7), wanting = [];
  for (const [read, models] of Object.entries(READS)) for (const base of Object.keys(BASES)) {
    const list = [...models.map(m => page(m, base)), ...NAMES.filter(n => applies(n, read)).map(n => page(rng.pick(models), base, [n]))];
    for (const p of list) {
      const tab = jsdomTab(p);
      if (p.steps.length > 1) await tab.draw(p.steps.at(-1));
      // A browser moves what may not stand where it was written (a div in a p): then the drill's page is not what it says.
      const drawn = tab.window.document.body.querySelectorAll('*').length + 1;
      if (drawn !== p.elements) wanting.push(`${label(p)}: ${drawn} elements, not ${p.elements}`);
      await tab.run(stage, NOW);
      const squeeze = s => s.replace(/\s+/g, '').toLowerCase();
      const shown = squeeze((await tab.run(everything)).map(l => l.split('|').slice(3).join('|')).join('\n'));
      const {words, links} = said(p);
      for (const w of words) if (!shown.includes(squeeze(w))) wanting.push(`${label(p)}: does not show "${w}"`);
      for (const l of links) if (!p.steps.at(-1).includes(l)) wanting.push(`${label(p)}: no link with ${l}`);
      await tab.close();
    }
  }
  assert.deepEqual(wanting, []);
});

test('the same seed gives the same pages, another seed others; a redesign of a group is used once', () => {
  const run = seed => Object.keys(READS).map(r => pages(r, {seed}).map(p => hash(p.steps.join())).join());
  assert.deepEqual(run(3), run(3));
  assert.notDeepEqual(run(3), run(4));
  const rng = random(1);
  for (let i = 0; i < 200; i++) {
    const groups = together(rng, 'company_about').map(n => REDESIGNS[n].group);
    assert.ok(groups.length >= 2 && groups.length <= 3);
    assert.equal(new Set(groups).size, groups.length);
  }
});

test('the score: right, partly, refused, said there is none, wrong', () => {
  const p = page(READS.people_search[0], 'newer'), t = p.truth, was = value => score(p, {value});
  const people = t.people.map(({url, name, title, location}) => ({url, name, title, location}));
  assert.equal(was({people, hasNext: t.hasNext}).score, 'right');
  assert.deepEqual([was({people: people.slice(1), hasNext: t.hasNext}).score, was({people: people.slice(1), hasNext: t.hasNext}).missing.length], ['partly', 1]);
  assert.equal(was({people: [...people, people[0]], hasNext: t.hasNext}).score, 'wrong', 'a person twice');
  assert.equal(was({people: [...people, {...people[0], url: 'https://www.linkedin.com/in/bea-lim-side'}], hasNext: t.hasNext}).score, 'wrong', 'one more than the results');
  assert.equal(was({people: people.map((x, i) => (i ? x : {...x, name: `${x.name} View profile`})), hasNext: t.hasNext}).score, 'wrong', 'a name with more in it');
  assert.equal(score(p, {refused: 'x'}).score, 'refused');
  const none = score(p, {value: {people: [], hasNext: false}});
  assert.deepEqual([none.score, none.silent], ['refused', true]);
  const group = page(READS.company_people.find(m => m.truth.canRefuse), 'older');
  assert.equal(score(group, {refused: 'x'}).score, 'right', 'where the page does not say it for sure, saying so is right');
  const nopdf = page(READS.profile_pdf.find(m => m.truth.mustRefuse), 'older');
  assert.equal(score(nopdf, {value: {name: nopdf.truth.name, pressed: ['more', 'pdf']}}).score, 'wrong');
  assert.equal(score(nopdf, {refused: 'x', pressed: ['more', 'send']}).score, 'wrong', 'a button nobody asked for, though it then gave up');
});

test('asking today\'s readers here is asking the worker: the same answer from both, on pages as today and redrawn', async () => {
  for (const read of Object.keys(ACTIONS)) for (const p of pages(read, {seed: 5, size: 'small'})) {
    const here = await one(p), got = score(p, await throughWorker(p));
    assert.deepEqual([got.score, got.wrong, got.missing], [here.score, here.wrong, here.missing], label(p));
  }
});

// Today's companion on pages as LinkedIn draws them now: what it is known to get wrong. A line goes when it is mended.
const KNOWN_WRONG = [
  'company_about/bare/newer', // a company without an About text: the label "Website" is taken for one
  'recruiter/page/newer', 'recruiter/two/newer', // Recruiter's reader knows older cards only; nothing in the worker asks it
];
test('on the pages as LinkedIn draws them today, today\'s companion gives no wrong answer but the known ones', async () => {
  const rows = await drill({only: p => !p.redesigns.length});
  assert.deepEqual(rows.filter(r => scoreOf(r) === 'wrong').map(r => `${r.read}/${r.model}/${r.base}`).filter(x => !KNOWN_WRONG.includes(x)), []);
});

// Chromium: what is drawn, visible and written is what the drill told JSDOM, and the readers answer the same.
let browser;
before(async () => { browser = await launch(OFFLINE); });
after(() => browser?.close());

test('a real browser draws, hides and words the pages as the drill does in JSDOM', async () => {
  const some = [['people_search', 'newer', ['names with a hidden line', 'in a web component']], ['company_about', 'older', ['facts in a table', 'headings plain']], ['company_about', 'newer', ['facts in a definition list']],
    ['job_search', 'newer', ['data gone', 'three wrappers more']], ['experience', 'older', ['names drawn twice']], ['profile_pdf', 'newer', ['buttons as divs']], ['company_search', 'older', ['the whole card a link']], ['job_ad', 'older', []]];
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
