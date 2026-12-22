// A private sample of a LinkedIn page a read failed on (1.207.0, pagesample.js):
// the page's elements and LinkedIn's own words, the values HyPlug asked for as
// {{company}}..., and never a person's name, title, message, email, phone or
// profile address. Made-up people only (Malay, Chinese and Indian names).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';

import {browser, op, plain} from './browser.mjs';
import {page as bundlePage} from './bundle.mjs';

const {JSDOM} = createRequire(new URL('../../../web/package.json', import.meta.url))('jsdom');
// LinkedIn's words are in linkedinwords.js (1.26.0), put into the tab before pagesample.js.
const findSource = readFileSync(new URL('../linkedinwords.js', import.meta.url), 'utf8') + '\n;\n' + readFileSync(new URL('../linkedinfind.js', import.meta.url), 'utf8');
const sampleSource = readFileSync(new URL('../pagesample.js', import.meta.url), 'utf8');
const serverWords = JSON.parse(readFileSync(new URL('../../../backend/internal/modules/companion/samplewords.json', import.meta.url), 'utf8'));

function load(html) {
  const {window} = new JSDOM(html, {runScripts: 'outside-only', url: 'https://www.linkedin.com/search/results/people/?keywords=hr'});
  window.eval(findSource);
  window.eval(sampleSource);
  return window;
}

// A people search after LinkedIn's change: hashed classes, three made-up people, a filter pop-up outside main.
const PAGE = `<body><header id="global-nav"><a href="/feed/">Home</a></header>
<main class="b9rkva b9rjxw" aria-label="Search results">
  <div componentkey="SearchResults_SearchResultsFilterBar" role="toolbar">
    <button aria-label="Current companies filter. Acme Sdn Bhd filter is currently applied" class="x1y2z3">Acme Sdn Bhd</button>
    <button aria-label="Locations filter. Malaysia filter is currently applied">Malaysia</button>
    <button>All filters</button><button type="reset">Reset</button>
  </div>
  <ul role="list" componentkey="SearchResults_4012345678_list">
    <li role="listitem" componentkey="entity-collection-item-ACoAABcdEfGh12345678IjKl">
      <a href="https://www.linkedin.com/in/nur-aisyah-binti-abdullah-0a1b2c3/?miniProfileUrn=urn%3Ali%3Afs" aria-label="View Nur Aisyah binti Abdullah’s profile">
        <span aria-hidden="true">Nur Aisyah binti Abdullah</span></a>
      <p class="t-14">Senior HR Business Partner at Acme Sdn Bhd</p><p>Kuala Lumpur, Malaysia</p>
      <button aria-label="Invite Nur Aisyah binti Abdullah to connect">Connect</button>
      <a href="/company/acme-sdn-bhd/">Acme Sdn Bhd</a>
    </li>
    <li role="listitem" componentkey="entity-collection-item-ACoAAXyZ98765432AbCdEf">
      <a href="/in/tan-mei-ling-88/"><span>Tan Mei Ling 陈美玲</span></a>
      <p>Talent Acquisition Lead · 3 yrs 2 mos</p><p>May 2021 - Present · 3 yrs</p>
      <p>Call me on +60 12-345 6789 or mei.ling.tan@example.com</p>
    </li>
    <li role="listitem"><a href="/in/priya-ramasamy/" title="Priya Ramasamy">Priya Ramasamy</a>
      <p>Rahul More referred Priya · May Lim, April Tan and Mo Wei follow</p>
      <p>Expected salary RM 12,000 per month</p>
      <a href="https://wa.me/60123456789">WhatsApp</a><a href="mailto:priya@example.com">Email</a>
      <img src="https://media.licdn.com/dms/image/priya.jpg" alt="Priya Ramasamy photo"><input value="Priya's secret note" placeholder="Add a note">
      <script>window.secret = 'Priya';</script>
    </li>
  </ul>
  <nav aria-label="Pagination"><ul data-testid="pagination-controls-list"><li><button aria-label="Page 2">2</button></li>
    <li><button aria-label="Next" id="ember4012">Next</button></li></ul></nav>
  <div class="msg-convo-wrapper"><p class="msg-s-event-listitem__body">Hi Priya, please send your CV to Siti before Friday</p>
    <a class="ui-attachment__download-button" href="https://www.linkedin.com/dms/prv/file/Siti_Nurhaliza_CV.pdf" download="Siti_Nurhaliza_CV.pdf">Download Siti_Nurhaliza_CV.pdf</a></div>
</main>
<div popover role="dialog" aria-label="Add a location"><input placeholder="Add a location" aria-label="Add a location"><label for="geo-1">Malaysia</label></div>
</body>`;

const asked = {company: 'Acme Sdn Bhd', country: 'Malaysia', keywords: 'talent acquisition, recruiter'};
const PEOPLE = /Nur|Aisyah|Abdullah|binti|Tan\b|Mei|Ling|陈|美玲|Priya|Ramasamy|Rahul|More referred|May Lim|April|Mo Wei|Siti|Nurhaliza|Kuala|Lumpur|Friday|Senior|Partner|Business|12,000|12-345|6789|example\.com|0a1b2c3|ACoAAB|ACoAAX|secret|wa\.me|60123456789|priya\.jpg|nur-aisyah|tan-mei-ling|priya-ramasamy|Call me/;

test("a failed page's sample has its elements and LinkedIn's words: no person's name, title, message, email, phone or address", () => {
  const window = load(PAGE);
  const got = plain(window.HyplugSample.sample(asked, ['hr.card', 'hr.toolbar']));
  const text = JSON.stringify(got);
  assert.doesNotMatch(text, PEOPLE, 'nothing about the people on the page');
  assert.equal(got.v, 1);
  assert.deepEqual(got.keys, ['hr.card', 'hr.toolbar']);
  assert.equal(got.nodes[0].tag, 'main', 'the main part of the page (not the top bar)');
  assert.ok(!text.includes('global-nav'));
  const tags = got.nodes.map(n => n.tag);
  assert.ok(!tags.includes('script'), 'no scripts');
  const by = (tag, test) => got.nodes.filter(n => n.tag === tag && (!test || test(n)));
  assert.equal(by('li', n => n.attrs?.role === 'listitem').length, 3, 'every card, as LinkedIn drew it');
  assert.deepEqual(by('li')[0].attrs, {role: 'listitem', componentkey: 'entity-collection-item-~'}, 'a coded id becomes ~');
  assert.equal(by('ul')[0].attrs.componentkey, 'SearchResults_0000000000_list', 'a long number becomes zeros');
  assert.equal(by('main')[0].attrs.class, 'b9rkva b9rjxw', 'class names kept');
  assert.equal(by('main')[0].attrs['aria-label'], 'Search results');
  const toolbar = by('button');
  assert.equal(toolbar[0].attrs['aria-label'], 'Current companies filter. {{company}} filter is currently applied');
  assert.equal(toolbar[0].text, '{{company}}');
  assert.equal(toolbar[1].text, '{{country}}');
  assert.equal(toolbar[2].text, 'All filters');
  assert.equal(toolbar[3].attrs.type, 'reset');
  const links = by('a').map(n => n.attrs?.href);
  assert.deepEqual(links, ['https://www.linkedin.com/in/*', '/company/*', '/in/*', '/in/*', 'external', 'external', 'https://www.linkedin.com/dms/*']);
  assert.equal(by('a')[0].attrs['aria-label'], 'View Aa·3 Aa·6 a·5 Aa#a·10 profile');
  assert.equal(by('span')[0].text, 'Aa·3 Aa·6 a·5 Aa·8', 'a name: its shape only');
  assert.equal(by('span')[1].text, 'Aa·3 Aa·3 Aa·4 L·3', 'in any script');
  assert.equal(by('p')[0].text, 'Aa·6 A·2 Aa·8 Aa·7 at {{company}}', 'a title: its shape, and the company asked for');
  assert.equal(by('p')[1].text, 'Aa·5 Aa·6, {{country}}');
  assert.equal(by('p')[2].text, '{{keywords}} Aa·4 · 3 yrs 2 mos', 'a time after a number stays, and the keywords asked for');
  assert.equal(by('p')[3].text, 'May 2021 - Present · 3 yrs', 'a date stays');
  assert.match(by('p')[4].text, /^[Aa0L#]{1,4}·\d+$/, 'a text with a phone number: one shape');
  assert.equal(by('p')[5].text, 'Aa·5 Aa·4 a·8 Aa·5 · Aa·3 Aa·3, Aa·5 Aa·3 and Aa·2 Aa·3 follow', 'names that are also words are shapes');
  assert.equal(by('p')[7].text, 'Aa·2 Aa·5, a·6 send your A·2 to Aa·4 a·6 Aa·6', 'a message: LinkedIn\'s words only');
  assert.match(by('p')[6].text, /^[Aa0L#]{1,4}·\d+$/, 'money: one shape');
  assert.deepEqual(by('img')[0].attrs, {alt: 'Aa·5 Aa·8 photo'}, 'a photo: no address');
  assert.deepEqual(by('input')[0].attrs, {placeholder: 'Add a note'}, 'never what was typed');
  assert.equal(by('button', n => n.text === 'Next')[0].attrs.id, undefined, 'an id with a long number is left out');
  assert.equal(by('button', n => n.text === '2')[0].attrs['aria-label'], 'Page 2');
  const attachment = by('a', n => n.attrs?.class === 'ui-attachment__download-button')[0];
  assert.deepEqual(attachment.attrs, {class: 'ui-attachment__download-button', href: 'https://www.linkedin.com/dms/*', download: ''});
  assert.equal(attachment.text, 'Download Aa#A·21', 'a file name: its shape');
  const dialog = got.nodes.filter(n => n.depth === 0);
  assert.equal(dialog.length, 2, 'the open pop-up outside main too');
  assert.deepEqual(dialog[1].attrs, {popover: '', role: 'dialog', 'aria-label': 'Add a location'});
  assert.deepEqual(by('label')[0], {tag: 'label', depth: 1, attrs: {for: 'geo-1'}, text: '{{country}}'});
});

test("every scrubbed word is one HyPlug's server takes: LinkedIn's words are the server's (samplewords.json)", () => {
  const window = load('<main></main>');
  const S = window.HyplugSample;
  assert.deepEqual([...S.WORDS].sort(), [...serverWords.words].sort(), 'the same words');
  assert.deepEqual([...S.MONTHS].sort(), [...serverWords.months].sort());
  assert.deepEqual([...S.NAMELIKE].sort(), [...serverWords.nameLike].sort());
});

test('a word that can be a name is kept only beside LinkedIn\'s words; a month only beside a date', () => {
  const S = load('<main></main>').HyplugSample;
  assert.equal(S.scrubText('Show more'), 'Show more');
  assert.equal(S.scrubText('More'), 'More');
  assert.equal(S.scrubText('Rahul More'), 'Aa·5 Aa·4');
  assert.equal(S.scrubText('Mo Wei'), 'Aa·2 Aa·3');
  assert.equal(S.scrubText('1 yr 3 mos'), '1 yr 3 mos');
  assert.equal(S.scrubText('Jan 2019 - Dec 2021'), 'Jan 2019 - Dec 2021');
  assert.equal(S.scrubText('June Wong'), 'Aa·4 Aa·4');
  assert.equal(S.scrubText('Arjun Krishnan, 2019 - 2021'), 'Aa·5 Aa·8, 2019 - 2021', 'a year to a year is no phone number');
  assert.equal(S.scrubText('Ahmad 0123456789'), 'Aa#0·16', 'a phone number: the whole text one shape');
  assert.equal(S.scrubText('12345 followers'), '0·5 followers', 'a long number: its shape');
});

test('a link keeps only the kind of page it goes to', () => {
  const S = load('<main></main>').HyplugSample;
  for (const [href, kind] of [
    ['https://www.linkedin.com/in/lim-wei-jie-1234/', 'https://www.linkedin.com/in/*'],
    ['/in/lim-wei-jie/details/experience/', '/in/*'],
    ['https://www.linkedin.com/company/maju-logistik/people/', 'https://www.linkedin.com/company/maju-logistik/'],
    ['/company/12345678/', '/company/*'],
    ['/search/results/people/?keywords=Lim%20Wei%20Jie', '/search/results/people/'],
    ['/messaging/thread/2-YWJjZGVm/', '/messaging/*'],
    ['/jobs/view/4012345678/', '/jobs/*'],
    ['/some-page-of-lim-wei-jie/', '/*'],
    ['https://limweijie.example/cv', 'external'],
    ['mailto:lim@example.com', 'external'],
    ['javascript:alert(1)', '#'],
    ['#top', '#'],
  ]) assert.equal(S.scrubHref(href), kind, href);
});

test('a failed Find HR page is sampled with what HyPlug asked for, kept as {{company}} and {{country}}', async () => {
  const b = browser({sample: {v: 1, nodes: [{tag: 'main', depth: 0}], keys: ['hr.card'], cut: false}, fast: true,
    page: (tab, args) => (args.length === 1 ? undefined : {failed: true})});
  const reply = await b.send({action: 'peoplePage', args: {operation_id: op, company_id: '123456', company_name: 'Maju Bank', geo_id: '106808692',
    country: 'Malaysia', query: '"talent acquisition" OR "recruiter"', keywords: 'talent acquisition,recruiter', page: 1}});
  assert.ok(reply.error);
  assert.deepEqual(b.calls.sampled.map(s => s.asked), [{company: 'Maju Bank', country: 'Malaysia',
    keywords: 'talent acquisition,recruiter, "talent acquisition" OR "recruiter"'}]);
});

// HyPlug's server keeps a sample only when every word in it is one it takes (domain_sample.go keptWord); a part of a
// word is none, so the whole sample was refused (1.207.1).
const serverTakes = token => {
  if (/^\{\{(?:company|country|keywords)\}\}$/.test(token)) return true;
  const core = token.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '');
  if (!core) return [...token].length <= 3;
  const lower = core.toLowerCase();
  return /^[Aa0L#]{1,4}·\d{1,3}$/.test(core) || serverWords.words.includes(lower) || serverWords.months.includes(lower) ||
    serverWords.nameLike.includes(lower) || /^(?:19[5-9]\d|20[0-4]\d)$/.test(core) || /^\d{1,2}$/.test(core);
};

test('a long text is cut between words, never inside one, so the server keeps the sample (1.207.1)', () => {
  const S = load('<main></main>').HyplugSample;
  const long = 'Show all filters '.repeat(40);
  const out = S.scrubText(long);
  assert.ok(out.length <= S.MAX.text);
  assert.ok(out.length > S.MAX.text - 20, 'as much as fits');
  for (const token of out.split(' ')) assert.ok(serverTakes(token), `"${token}" is a word the server takes`);
  const about = 'We are looking for a dedicated finance executive to join our growing team in the city. '.repeat(12);
  for (const token of S.scrubText(about).split(' ')) assert.ok(serverTakes(token), `"${token}" is a word the server takes`);
});

test('a frame with no address keeps no src: the server takes only the kind of page it goes to (1.207.1)', () => {
  const window = load('<main><iframe src="" title="Ad"></iframe><iframe src="https://www.linkedin.com/checkpoint/challenge/captcha"></iframe></main>');
  const got = plain(window.HyplugSample.sample());
  const frames = got.nodes.filter(n => n.tag === 'iframe');
  assert.equal(frames[0].attrs?.src, undefined, 'no address: no src');
  assert.equal(frames[1].attrs.src, 'https://www.linkedin.com/*#captcha');
});

// LinkedIn's people search since December 2026 (companion 1.23.3): the filter bar above <main>, each result named
// after the member it shows ("SearchResultsACoAA…", an id that opens their profile). Made-up ids.
const MODERN = `<body><header id="global-nav"><a href="/feed/">Home</a></header>
<div componentkey="SearchResults_SearchResultsFilterBar"><label for="f1">People</label><label for="f2">Malaysia</label>
  <label for="f3">Acme Sdn Bhd</label><button type="button">All filters</button></div>
<main id="workspace"><section aria-label="Primary content"><div role="list">
  <div role="listitem"><a href="/in/aina-contoh/"><p><span role="link" tabindex="0">Aina Contoh</span></p></a>
    <div id="SearchResultsACoAAExampleId0Zz9Yy8Xx7Ww6Vv5Uu4T" componentkey="SearchResultsACoAAExample_Zz9Yy8Xx7_Ww6Vv5Uu4T">
      <button aria-label="Invite Aina Contoh to connect" type="button">Connect</button></div></div>
</div></section></main></body>`;

test("a place the read looked for outside LinkedIn's main part is in the sample, first: Find HR's filter bar (1.23.3)", () => {
  const got = plain(load(MODERN).HyplugSample.sample(asked, ['hr.toolbar', 'search.primary', 'hr.card']));
  const roots = got.nodes.filter(n => n.depth === 0);
  assert.deepEqual(roots.map(n => n.tag), ['div', 'main'], 'the filter bar, then the main part');
  assert.deepEqual(roots[0].attrs, {componentkey: 'SearchResults_SearchResultsFilterBar'});
  assert.deepEqual(got.nodes.filter(n => n.tag === 'label').map(n => n.text), ['People', '{{country}}', '{{company}}']);
  assert.ok(!JSON.stringify(got).includes('global-nav'), 'a part no read looked for is not');
  assert.equal(plain(load(MODERN).HyplugSample.sample(asked, ['hr.card'])).nodes.filter(n => n.depth === 0).length, 1, 'nor the bar when not looked for');
});

test("a LinkedIn member's id is never in a sample: an id holding one is left out, a key's is ~ (1.23.3)", () => {
  const got = plain(load(MODERN).HyplugSample.sample(asked, ['hr.toolbar']));
  const text = JSON.stringify(got);
  assert.doesNotMatch(text, /ACoA|Zz9Yy8Xx7|Ww6Vv5Uu4T|Aina|Contoh/);
  const holder = got.nodes.find(n => n.tag === 'div' && n.attrs?.componentkey?.startsWith('SearchResults~'));
  assert.deepEqual(holder.attrs, {componentkey: 'SearchResults~'}, 'no id, and the key masked');
  const S = load('<main></main>').HyplugSample;
  assert.equal(S.scrubKey('ConnectButtonstate:invitation:urn:li:member:123456789_connect'), 'ConnectButtonstate:invitation:urn:li:member:000000000_connect');
});

// ---- 1.26.0: LinkedIn's words in linkedinwords.js, companies as "/company/*", what is not drawn marked hidden, the
// About page's labels and what the read's places found only for a HyPlug that heals.
// What the page's scripts give is made in the page's realm: compared as plain data.
const same = (actual, expected, message) => assert.deepEqual(plain(actual), plain(expected), message);
const healPage = (html, shown) => bundlePage(html, {url: 'https://www.linkedin.com/company/bluewater-logistics/about/', files: ['pagesample.js'], shown});
const hrefOK = href => /^(?:(?:https:\/\/www\.linkedin\.com)?(?:\/in\/\*|\/company\/(?:\*|[a-z0-9-]{1,100}\/)|\/search\/results\/[a-z-]{1,30}\/|\/dms\/\*|\/[a-z-]{1,30}\/\*|\/\*|\/)|external|#)$/.test(href);
const takes = words2 => token => serverTakes(token) || (words2 && serverWords.words2.includes(token.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '').toLowerCase()));
const ABOUT = `<main><section><div componentkey="pages.topCard.1"><h2>Bluewater Logistics</h2>
  <a href="/company/bluewater-logistics/">Bluewater Logistics</a><a href="https://www.linkedin.com/company/northwind-trading/">Northwind Trading</a></div></section>
  <section><div><h2>Overview</h2></div><div><p>Bluewater Logistics moves cold freight.</p>
    <div><div><p>Headquarters</p></div><div><p>Port Klang, Selangor</p></div></div>
    <div><div><p>Industry</p></div><div><p>Freight</p></div></div>
    <div><div><p>Website</p></div><div><p>bluewater.example</p></div></div></div></section>
  <section><h3>Contact</h3><p>Dana Lim</p><a href="https://www.linkedin.com/in/dana-lim-a1b2c3/">Dana Lim</a><p>+60 12-345 6789</p><p>RM 8,000 a month</p></section></main>`;

test("LinkedIn's words are one list, the same as the server's (samplewords.json): words, About's labels, months, name-like words", () => {
  const w = healPage('<main></main>');
  const {WORDS, WORDS2, MONTHS, NAMELIKE} = w.HyplugWords;
  same([...WORDS].sort(), [...serverWords.words].sort());
  same([...WORDS2].sort(), [...serverWords.words2].sort());
  same([...MONTHS].sort(), [...serverWords.months].sort());
  same([...NAMELIKE].sort(), [...serverWords.nameLike].sort());
  assert.equal(w.HyplugSample.WORDS, WORDS, 'the sample uses the same list');
  assert.equal(serverWords.words2.some(x => serverWords.words.includes(x)), false, 'About\'s labels are not in the first list');
});

test('a company\'s page in a sample is "/company/*": never which company', () => {
  const got = healPage(ABOUT).HyplugSample.sample({}, []);
  const links = got.nodes.filter(n => n.tag === 'a').map(n => n.attrs.href);
  same(links, ['/company/*', 'https://www.linkedin.com/company/*', 'https://www.linkedin.com/in/*']);
  assert.ok(links.every(hrefOK));
  const frame = healPage('<main><iframe src="https://www.linkedin.com/company/northwind-trading/"></iframe></main>').HyplugSample.sample({}, []);
  assert.equal(frame.nodes[1].attrs.src, 'https://www.linkedin.com/company/*');
});

test("About's labels are kept only for a HyPlug that heals; for any other they are a shape, as before", () => {
  const w = healPage(ABOUT);
  const text = got => got.nodes.filter(n => n.tag === 'p').map(n => n.text);
  const before = text(w.HyplugSample.sample({}, []));
  assert.ok(before.includes('Aa·12'), 'Headquarters as a shape');
  assert.ok(!before.includes('Headquarters'));
  const healed = text(w.HyplugSample.sample({}, [], {words2: true}));
  assert.ok(healed.includes('Headquarters') && healed.includes('Website') && healed.includes('Industry'));
  assert.ok(text(w.HyplugSample.sample({}, [])).includes('Aa·12'), 'one sample\'s words are not the next one\'s');
});

test('what each place the read used found is the node it became (found), only for a HyPlug that heals', () => {
  const w = healPage(ABOUT);
  const F = w.HyplugFind;
  const name = F.first(w.document.querySelector('main'), 'about.name');
  const facts = F.pairs(w.document.querySelector('main'), 'about.facts');
  assert.equal(name.textContent, 'Bluewater Logistics');
  const got = w.HyplugSample.sample({}, F.used(), {found: true, words2: true});
  same(Object.keys(got.found).sort(), ['about.facts', 'about.name']);
  same(got.found['about.name'].map(i => [got.nodes[i].tag, got.nodes[i].text]), [['h2', 'Aa·9 Aa·9']]);
  assert.equal(got.found['about.facts'].length, facts.length * 2, 'each label and its value');
  same(got.found['about.facts'].map(i => got.nodes[i].text).filter((t, i) => i % 2 === 0), ['Headquarters', 'Industry', 'Website']);
  assert.equal('found' in w.HyplugSample.sample({}, F.used()), false, 'not asked for: none');
  // The worker takes how the read went first, then the sample: it still shows that read's finds; the next find starts afresh.
  F.take();
  same(Object.keys(w.HyplugSample.sample({}, F.used(), {found: true}).found).sort(), ['about.facts', 'about.name']);
  F.first(w.document.querySelector('main'), 'about.overview');
  same(Object.keys(w.HyplugSample.sample({}, F.used(), {found: true}).found), ['about.overview']);
});

test('a place the read looked for by selector (nothing kept of its find) is found again for found: every card, the first name', () => {
  const card = n => `<li class="reusable-search__result-container"><div class="entity-result__title-text"><a href="/company/c${n}/">Northwind Trading</a></div>
    <div class="entity-result__primary-subtitle">Freight</div></li>`;
  const w = healPage(`<main><div aria-label="Primary content"><ul>${card(1)}${card(2)}${card(3)}</ul></div></main>`);
  const F = w.HyplugFind;
  for (const key of ['company.primary', 'company.card', 'company.cardName', 'search.pageList']) F.css(key);
  const got = w.HyplugSample.sample({}, F.used(), {found: true});
  same(got.found['company.card'].map(i => got.nodes[i].tag), ['li', 'li', 'li'], 'an all place: every card');
  same(got.found['company.cardName'].map(i => got.nodes[i].attrs.href), ['/company/*', '/company/*', '/company/*'], 'a place in each card: each');
  same(got.found['company.primary'].map(i => got.nodes[i].attrs['aria-label']), ['Primary content'], 'a first place: one');
  assert.equal('search.pageList' in got.found, false, 'pinned, and found nowhere: none');
  assert.equal('found' in w.HyplugSample.sample({}, F.used()), false, 'not asked for: none');
});

test('an element not drawn whose parent is drawn is marked hidden="": a recipe\'s "visible" means the same in the sample', () => {
  const w = healPage(`<main><div class="gone"><p class="inside">Aa</p></div><p>Website</p></main>`, el => !el.closest('.gone'));
  const got = w.HyplugSample.sample({}, []);
  const node = cls => got.nodes.find(n => n.attrs?.class === cls);
  assert.equal(node('gone').attrs.hidden, '');
  assert.equal('hidden' in node('inside').attrs, false, 'its child: hidden around it already');
  assert.equal(got.nodes.filter(n => n.attrs && 'hidden' in n.attrs).length, 1);
  // And a recipe run on the sample agrees with the page.
  const R = {v: 1, from: 'main', steps: [{find: 'p'}, {keep: 'visible'}]};
  same(w.HyplugRecipe.run(R, null).map(el => el.textContent), ['Website']);
});

test('of a long list, the child holding what the read found is kept past the 25th', () => {
  const items = n => Array.from({length: n}, (_, i) => `<li class="i${i}">Aa</li>`).join('');
  const w = healPage(`<main><ul>${items(27)}<li class="here"><h1>Bluewater Logistics</h1></li>${items(3)}</ul></main>`);
  w.HyplugFind.one(w.document, 'profile.name');
  const got = w.HyplugSample.sample({}, w.HyplugFind.used(), {found: true});
  const kept = got.nodes.filter(n => n.tag === 'li').map(n => n.attrs.class);
  assert.equal(kept.length, 25);
  same(kept.slice(0, 20), Array.from({length: 20}, (_, i) => `i${i}`), 'the first 20 first');
  assert.ok(kept.includes('here'), 'the found one is kept');
  assert.equal(got.nodes[got.found['profile.name'][0]].tag, 'h1');
  assert.equal(healPage(`<main><ul>${items(27)}<li class="here"><h1>X</h1></li></ul></main>`).HyplugSample.sample({}, []).nodes
    .some(n => n.attrs?.class === 'here'), false, 'nothing found there: the first 25 only, as before');
});

test('privacy: no name, profile address, company page, phone or salary in a sample, healed or not, and the server takes every node', () => {
  for (const how of [{}, {words2: true, found: true}]) {
    const w = healPage(ABOUT);
    w.HyplugFind.first(w.document.querySelector('main'), 'about.name');
    const got = w.HyplugSample.sample({}, w.HyplugFind.used(), how);
    const json = JSON.stringify(got);
    for (const never of ['Dana', 'Lim', 'dana-lim-a1b2c3', '/in/dana', 'bluewater-logistics', 'Bluewater', 'northwind', '12-345', '6789', 'RM 8,000', '8,000']) {
      assert.equal(json.includes(never), false, `${never} (${JSON.stringify(how)})`);
    }
    let prev = -1;
    for (const n of got.nodes) {
      assert.match(n.tag, /^[a-z][a-z0-9-]{0,30}$/);
      assert.ok(n.depth <= prev + 1, 'no depth skipped');
      prev = n.depth;
      if (n.attrs?.href) assert.ok(hrefOK(n.attrs.href), n.attrs.href);
      for (const token of (n.text || '').split(' ').filter(Boolean)) assert.ok(takes(how.words2)(token), `${token} (${JSON.stringify(how)})`);
    }
  }
});
