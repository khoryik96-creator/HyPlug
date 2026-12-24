// Find HR's people search, laid out as LinkedIn draws it (synthetic people), in
// a simulated browser: the filter bar must show the company and the country
// asked for before anyone is kept. Since December 2026 LinkedIn shows a chosen
// filter as a green pill named after its value ("Veremark ▾"), not a ticked box.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';

import {page as bundlePage, plain as plainData} from './bundle.mjs';

const {JSDOM} = createRequire(new URL('../../../web/package.json', import.meta.url))('jsdom');
const source = readFileSync(new URL('../linkedinfind.js', import.meta.url), 'utf8') + '\n;\n' + readFileSync(new URL('../reader.js', import.meta.url), 'utf8');

const card = (slug, name, title, place) => `<li class="reusable-search__result-container"><div class="entity-result">
  <span class="entity-result__title-text"><a href="https://www.linkedin.com/in/${slug}">${name}</a></span>
  <div class="entity-result__primary-subtitle">${title}</div><div class="entity-result__secondary-subtitle">${place}</div></div></li>`;
const pill = (value, label) => `<button type="button" class="artdeco-pill artdeco-pill--selected"${label ? ` aria-label="${label}"` : ''}>${value} <span aria-hidden="true">▾</span></button>`;
const plain = value => `<button type="button" class="artdeco-pill">${value}</button>`;

const SEARCH = 'https://www.linkedin.com/search/results/people/?currentCompany=%5B%22123%22%5D&geoUrn=%5B%22106808692%22%5D';

function page(filters, url = SEARCH) {
  const dom = new JSDOM(`<main><div class="search-reusables__filters-bar">${filters.join('')}</div>
    <ul>${card('ana-example', 'Ana Example', 'Talent Acquisition Lead @ Contoh Verify', 'Greater Kuala Lumpur')}
    ${card('ben-example', 'Ben Example', 'Client Services Manager @ Contoh Verify', 'Greater Kuala Lumpur')}</ul></main>`,
  {url, runScripts: 'outside-only'});
  const {window} = dom;
  window.Element.prototype.getClientRects = function () { return [{}]; }; // all of it shown
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {get() { return this.textContent; }});
  window.eval(source);
  return window.SourcerReader;
}

// As LinkedIn showed it: People ▾, Malaysia ▾, Contoh Verify ▾, Actively hiring ▾, 1st, 2nd, 3rd+, Verified, All filters, Reset.
const asShown = [pill('People'), pill('Malaysia'), pill('Contoh Verify'), plain('Actively hiring'), plain('1st'), plain('2nd'), plain('3rd+'), plain('Verified'), plain('All filters'), plain('Reset')];

test('the company and country shown as green pills are the filters asked for: the people are read', () => {
  const read = page(asShown).readHRSearch('Contoh Verify', 'Malaysia', 'talent acquisition,recruiter');
  assert.equal(read.loading, undefined, JSON.stringify(read));
  assert.deepEqual(JSON.parse(JSON.stringify(read.people)), [{url: 'https://www.linkedin.com/in/ana-example', name: 'Ana Example',
    title: 'Talent Acquisition Lead @ Contoh Verify', location: 'Greater Kuala Lumpur', matched: 'talent acquisition'}]);
});

test('a pill that says in its label which value is applied counts too', () => {
  const labelled = [pill('People'), pill('Malaysia', 'Locations filter. Malaysia filter is currently applied. Clicking this button displays all Locations filter options.'),
    pill('Contoh Verify', 'Current company filter. Contoh Verify filter is currently applied. Clicking this button displays all Current company filter options.')];
  assert.equal(page(labelled).readHRSearch('Contoh Verify', 'Malaysia', 'talent acquisition').people.length, 1);
});

test('another company, or none, in the filter bar still stops the read: no one from the wrong company is kept', () => {
  assert.equal(page([pill('People'), pill('Malaysia'), pill('Sampel Bank')]).readHRSearch('Contoh Verify', 'Malaysia', 'talent acquisition').wait_stage, 'company_filter');
  assert.equal(page([pill('People'), pill('Malaysia'), plain('Current companies')]).readHRSearch('Contoh Verify', 'Malaysia', 'talent acquisition').wait_stage, 'company_filter');
  assert.equal(page([pill('People'), plain('Locations'), pill('Contoh Verify')]).readHRSearch('Contoh Verify', 'Malaysia', 'talent acquisition').wait_stage, 'country_filter');
});

test('a filter bar name is never taken for a chosen value', () => {
  assert.equal(page([pill('People'), pill('Malaysia'), plain('Current companies')]).readHRSearch('Current companies', 'Malaysia', 'talent acquisition').wait_stage, 'company_filter');
});

test('a ticked box, as LinkedIn drew it before, still counts', () => {
  const box = value => `<label><input type="checkbox" checked aria-label="Filter by ${value}">${value}</label>`;
  assert.equal(page([box('Malaysia'), box('Contoh Verify')]).readHRSearch('Contoh Verify', 'Malaysia', 'talent acquisition').people.length, 1);
});

// As LinkedIn drew it on 15 December 2026 (evening): each chosen value is a <label> for a hidden
// control, its name then a caret icon, with no button around it (classes are LinkedIn's hashed ones).
// (Its control is kept out of sight elsewhere: the simulated browser shows every element, so it is left out here.)
const label = (value, id) => `<label class="b9rkva b9rjxw" for="${id}">${value}<svg aria-hidden="true" viewBox="0 0 16 16"><path d="M8 11 3.5 6.5h9z"></path></svg></label>`;

test('a chosen value drawn as a label (no button) counts: the people are read', () => {
  const labels = [label('People', 'a1'), label('Malaysia', 'a2'), label('Contoh Verify Technology', 'a3'), plain('Actively hiring'), plain('1st'), plain('All filters'), plain('Reset')];
  const read = page(labels).readHRSearch('Contoh Verify Technology', 'Malaysia', 'talent acquisition');
  assert.equal(read.loading, undefined, JSON.stringify(read));
  assert.equal(read.people.length, 1);
  assert.equal(page([label('People', 'b1'), label('Malaysia', 'b2'), label('Sampel Bank', 'b3')]).readHRSearch('Contoh Verify Technology', 'Malaysia', 'talent acquisition').wait_stage, 'company_filter',
    'another company drawn as a label still stops the read');
});

// A <label> counts as a chosen value only when its control (if any) is chosen: a box LinkedIn offers
// but nobody ticked (as it drew them before) is not the company filter (1.22.2; 1.22.1 took any label).
test('the label of a box nobody ticked is not a chosen value', () => {
  const box = (value, ticked) => `<label><input type="checkbox"${ticked ? ' checked' : ''} aria-label="Filter by ${value}">${value}</label>`;
  assert.equal(page([box('Malaysia', true), box('Contoh Verify', false), box('Sampel Bank', true)]).readHRSearch('Contoh Verify', 'Malaysia', 'talent acquisition').wait_stage,
    'company_filter', 'a company offered, not chosen, never lets the people be read');
  assert.equal(page([box('Malaysia', false), box('Contoh Verify', true)]).readHRSearch('Contoh Verify', 'Malaysia', 'talent acquisition').wait_stage, 'country_filter');
  assert.equal(page([box('Malaysia', true), box('Contoh Verify', true)]).readHRSearch('Contoh Verify', 'Malaysia', 'talent acquisition').people.length, 1);
  assert.equal(page([box('Malaysia', false)]).peopleCountrySelected('Malaysia'), false, 'nor is a country offered, not chosen');
  assert.equal(page([box('Malaysia', true)]).peopleCountrySelected('Malaysia'), true);
  assert.equal(page([label('Malaysia', 'c1')]).peopleCountrySelected('Malaysia'), true, 'a label pill (its control out of sight) still is');
});

test('the company as the filter pill writes it counts: capitals, Sdn Bhd or Berhad, a longer or cut-short name (companion 1.23.2)', () => {
  for (const shown of ['RYT BANK', 'Ryt Bank Berhad', 'Ryt Bank Sdn. Bhd.', 'Ryt Bank Malaysia', 'Current company: Ryt Bank', 'Ryt Ba…']) {
    const read = page([pill('People'), pill('Malaysia'), pill(shown)]).readHRSearch('Ryt Bank', 'Malaysia', 'talent acquisition');
    assert.equal(read.wait_stage, undefined, shown);
  }
  assert.equal(page([pill('People'), pill('Malaysia'), pill('Contoh Verify')]).readHRSearch('Contoh Verify Technology Sdn Bhd', 'Malaysia', 'talent acquisition').people.length, 1,
    "HyPlug's longer name for the company LinkedIn shows shorter");
});

test('another company, a name too short to tell, or none still stops the read, saying what was shown (companion 1.23.2)', () => {
  for (const shown of ['Sampel Bank', 'Bank Rakyat', 'Ryt', 'Rytech Holdings']) {
    const read = page([pill('People'), pill('Malaysia'), pill(shown)]).readHRSearch('Ryt Bank', 'Malaysia', 'talent acquisition');
    assert.equal(read.wait_stage, 'company_filter', shown);
  }
  const read = page([pill('People'), pill('Malaysia'), pill('Sampel Bank')]).readHRSearch('Ryt Bank', 'Malaysia', 'talent acquisition');
  assert.deepEqual([...read.shown], ['malaysia', 'sampel bank']);
});

// As LinkedIn drew a people search on 19 December 2026 (from a page sample: no names; these people are made up): the
// filter bar above <main>, and each result one link to the profile around the whole card. The name is a "link" span in
// the card's first line ("Ana Example • 2nd"), then the title and the place, then mutual connections and a Connect or
// Follow button, all inside that link.
const modernCard = (slug, name, title, place, first = false) => `<div${first ? ' componentkey="SearchResults_FirstResult_people"' : ''}>
  <div role="listitem"><div><a href="https://www.linkedin.com/in/${slug}?miniProfileUrn=urn" componentkey="card-${slug}"><div>
    <div><div>${name}<svg aria-label="Premium" role="img"></svg></div>
      <figure aria-hidden="true"><img alt=""></figure>
      <div><p><span role="link" tabindex="0">${name}<span></span><span aria-label="Premium" role="img"><svg aria-hidden="true"></svg></span></span>
          <span><span>• 2nd</span></span></p>
        <div><p><span>${title}</span></p></div>
        <div><p><span>${place}</span></p></div></div>
      <div><div><button aria-label="Invite ${name} to connect" type="button"><span><svg></svg><span>Connect</span></span></button></div></div></div>
    <div><ul role="presentation"><li><figure aria-hidden="true"><img alt=""></figure></li></ul>
      <div><p><span>, &amp; <span role="link" tabindex="0">Siti Contoh</span> <span role="link" tabindex="0">12 other mutual connections</span></span></p></div></div>
  </div></a></div><hr role="presentation"></div></div>`;
const modernCards = [
  modernCard('ana-example', 'Ana Example', 'Recruiter | Hiring Engineers | Talent Acquisition @ Contoh Verify', 'Penang, Malaysia', true),
  modernCard('ben-example', 'Ben Example', 'Client Services Manager at Contoh Verify', 'Kuala Lumpur, Malaysia'),
  modernCard('chandra-example', 'Chandra Example', 'Senior Manager, Talent Acquisition at Contoh Verify', 'Bayan Lepas, Penang, Malaysia'),
];

function modernPage(filters, {next = 'visible', bar = true, find} = {}) {
  const dom = new JSDOM(`<header>${bar ? `<div componentkey="SearchResults_SearchResultsFilterBar">${filters.join('')}</div>` : ''}</header>
  <main id="workspace"><section aria-label="Primary content"><div data-testid="lazy-column">
    <a href="https://www.linkedin.com/talent/upsell"><p>Search with Recruiter</p></a>
    <div role="list">${modernCards.join('')}</div>
    <div><button data-testid="pagination-controls-prev-button-hidden" type="button"><span>Previous</span></button>
      <ul data-testid="pagination-controls-list"><li><button aria-current="true" aria-label="Page 1" type="button"><span>1</span></button></li>
        <li><button aria-current="false" aria-label="Page 2" type="button"><span>2</span></button></li></ul>
      <button data-testid="pagination-controls-next-button-${next}" type="button"><span>Next</span></button></div>
  </div></section></main>`,
  {url: 'https://www.linkedin.com/search/results/people/?currentCompany=%5B%22123%22%5D&geoUrn=%5B%22106808692%22%5D', runScripts: 'outside-only'});
  const {window} = dom;
  window.Element.prototype.getClientRects = function () { return [{}]; };
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {get() { return this.textContent; }});
  window.eval(source);
  if (find) window.HyplugFind.use(find); // page locations HyPlug serves (an applied fix)
  return window.SourcerReader;
}

test("LinkedIn's cards that are one link to the profile: each person's link and name, never the card's words (companion 1.23.3)", () => {
  const read = modernPage(asShown).readHRSearch('Contoh Verify', 'Malaysia', 'talent acquisition,recruiter');
  assert.equal(read.loading, undefined, JSON.stringify(read));
  assert.deepEqual(JSON.parse(JSON.stringify(read.people)), [
    {url: 'https://www.linkedin.com/in/ana-example', name: 'Ana Example', title: 'Recruiter | Hiring Engineers | Talent Acquisition @ Contoh Verify',
      location: 'Penang, Malaysia', matched: 'talent acquisition, recruiter'},
    {url: 'https://www.linkedin.com/in/chandra-example', name: 'Chandra Example', title: 'Senior Manager, Talent Acquisition at Contoh Verify',
      location: 'Bayan Lepas, Penang, Malaysia', matched: 'talent acquisition'},
  ]);
  assert.equal(read.signature.split('|').length, 3, 'every card read, the one whose title matches no keyword too');
  assert.equal(read.hasNext, true);
});

test('a fix taking the card-wide link for the name still reads only the name (the suggestion of 19 December 2026)', () => {
  const find = {'hr.cardName': ['div[role="list"] a[href*="/in/"]', 'a[href*="/in/"]', '.entity-result__title-text a[href*="/in/"]']};
  const read = modernPage(asShown, {find}).readHRSearch('Contoh Verify', 'Malaysia', 'talent acquisition');
  assert.deepEqual(Array.from(read.people, p => p.name), ['Ana Example', 'Chandra Example']);
});

test("the last page's hidden Next arrow is no next page (companion 1.23.3)", () => {
  assert.equal(modernPage(asShown, {next: 'hidden'}).readHRSearch('Contoh Verify', 'Malaysia', 'talent acquisition').hasNext, false);
});

test('a company filter not chosen says what the bar showed, or that there was no bar (companion 1.23.3)', () => {
  const box = (value, ticked) => `<label><input type="checkbox"${ticked ? ' checked' : ''} aria-label="Filter by ${value}">${value}</label>`;
  const offered = modernPage([pill('People'), box('Malaysia', true), box('Contoh Verify', false)]).readHRSearch('Contoh Verify', 'Malaysia', 'talent acquisition');
  assert.equal(offered.wait_stage, 'company_filter');
  assert.deepEqual([...offered.shown], ['malaysia']);
  assert.deepEqual([...offered.said], ['malaysia', 'contoh verify'], 'the company LinkedIn showed, not as chosen');
  assert.equal(offered.bar, true);
  const none = modernPage(asShown, {bar: false}).readHRSearch('Contoh Verify', 'Malaysia', 'talent acquisition');
  assert.equal(none.wait_stage, 'company_filter');
  assert.equal(none.bar, false);
  assert.deepEqual([...none.said], []);
});

// Companion 1.24.0: Find HR searches by the company's number, read from the LinkedIn page saved in HyPlug, and the
// country's (currentCompany=["123"], geoUrn=["106808692"] in the address). A run stopped with "LinkedIn did not show the
// company filter as Northwind Trading Sdn Bhd" when the bar drew the company under another name, or not at all.
const pinned = {company_id: '123', geo_id: '106808692'};

test("the search's address holding the company's number is the company filter, whatever the bar names it or if it draws none (companion 1.24.0)", () => {
  for (const bar of [[pill('People'), pill('Malaysia'), plain('Current companies')], [pill('People'), pill('Malaysia'), pill('NWT Group')], [pill('People'), pill('Malaysia')]]) {
    const read = page(bar).readHRSearch('Northwind Trading Sdn Bhd', 'Malaysia', 'talent acquisition', pinned);
    assert.equal(read.wait_stage, undefined, JSON.stringify(read));
    assert.deepEqual(Array.from(read.people, p => p.name), ['Ana Example']);
  }
  assert.equal(page([pill('People'), pill('Malaysia'), plain('Current companies')]).readHRSearch('Northwind Trading Sdn Bhd', 'Malaysia', 'talent acquisition').wait_stage,
    'company_filter', 'without the number (an older HyPlug) the bar must still name the company');
});

test("the country's number in the address counts for the country filter too (companion 1.24.0)", () => {
  const read = page([pill('People'), pill('Northwind Trading')]).readHRSearch('Northwind Trading', 'Malaysia', 'talent acquisition', pinned);
  assert.equal(read.wait_stage, undefined, JSON.stringify(read));
  assert.equal(page([pill('People'), pill('Northwind Trading')]).readHRSearch('Northwind Trading', 'Malaysia', 'talent acquisition', {...pinned, geo_id: '1'}).wait_stage,
    'country_filter', 'another country in the address is not the one asked for');
});

test('an address with another company, more than one, or none is no evidence: the bar must name the company (companion 1.24.0)', () => {
  const bar = [pill('People'), pill('Malaysia'), plain('Current companies')];
  assert.equal(page(bar).readHRSearch('Northwind Trading', 'Malaysia', 'talent acquisition', {...pinned, company_id: '999'}).wait_stage, 'company_filter');
  for (const url of [SEARCH.replace('%5B%22123%22%5D', '%5B%22123%22%2C%22456%22%5D'), SEARCH + '&currentCompany=%5B%22123%22%5D',
    'https://www.linkedin.com/search/results/people/?geoUrn=%5B%22106808692%22%5D', SEARCH.replace('%5B%22123%22%5D', '123')]) {
    assert.equal(page(bar, url).readHRSearch('Northwind Trading', 'Malaysia', 'talent acquisition', pinned).wait_stage, 'company_filter', url);
  }
  assert.equal(page(bar).readHRSearch('Northwind Trading', 'Malaysia', 'talent acquisition', {company_id: '12x'}).wait_stage, 'company_filter', 'not a number');
});

test('the company shown in the bar as a value offered, not chosen, still stops the read: LinkedIn did not apply it (companion 1.24.0)', () => {
  const box = (value, ticked) => `<label><input type="checkbox"${ticked ? ' checked' : ''} aria-label="Filter by ${value}">${value}</label>`;
  const read = page([box('Malaysia', true), box('Northwind Trading', false)]).readHRSearch('Northwind Trading Sdn Bhd', 'Malaysia', 'talent acquisition', pinned);
  assert.equal(read.wait_stage, 'company_filter');
  assert.deepEqual([...read.said], ['malaysia', 'northwind trading'], 'the message can say what it showed');
  assert.equal(page([box('Malaysia', true), box('Northwind Trading', true)]).readHRSearch('Northwind Trading Sdn Bhd', 'Malaysia', 'talent acquisition', pinned).people.length, 1);
});

// ---- 1.26.0: each card's line, link, name, title and place read by recipe (linkedinplaces.js hr.person.*), healed.
const FIX = 'cfx_01jf8z3k4m5n6p7q8r9s0t1v2w';
// A card whose first line also shows the person's pronouns: only the "link" span is their name.
const pronounCard = (slug, name, title, place) => modernCard(slug, name, title, place)
  .replace('<span><span>• 2nd</span></span>', '<span>(She/Her)</span><span><span>• 2nd</span></span>');
function healedPage({cards = modernCards, cut, served} = {}) {
  const html = `<header><div componentkey="SearchResults_SearchResultsFilterBar">${asShown.join('')}</div></header>
  <main id="workspace"><section aria-label="Primary content"><div data-testid="lazy-column"><div role="list">${cards.join('')}</div></div></section></main>`;
  const window = bundlePage(html, {url: SEARCH, files: ['reader.js']});
  if (cut) {
    const P = window.HyplugPlaces;
    window.HyplugPlaces = {...P, RECIPES: {...P.RECIPES, ...cut}};
  }
  if (served) window.HyplugFind.use(window.HyplugFind.DEFAULTS, {served});
  return window;
}
const names = window => Array.from(window.SourcerReader.readHRSearch('Contoh Verify', 'Malaysia', 'talent acquisition,recruiter').people, p => p.name);

test('read by recipe, the modern cards give each person\'s link and name, as before', () => {
  const window = healedPage();
  const read = plainData(window.SourcerReader.readHRSearch('Contoh Verify', 'Malaysia', 'talent acquisition,recruiter'));
  assert.deepEqual(read.people.map(p => [p.url, p.name, p.location]), [
    ['https://www.linkedin.com/in/ana-example', 'Ana Example', 'Penang, Malaysia'],
    ['https://www.linkedin.com/in/chandra-example', 'Chandra Example', 'Bayan Lepas, Penang, Malaysia']]);
  const took = plainData(window.HyplugFind.take());
  assert.equal(took.tiers['hr.person.name'], 'own');
  assert.equal(took.tiers['hr.person.link'], 'own');
});

test('an older companion with no recipe for the "link" span takes the pronouns into the name; a served recipe heals it', () => {
  const cards = [pronounCard('ana-example', 'Ana Example', 'Talent Acquisition @ Contoh Verify', 'Penang, Malaysia'),
    pronounCard('chandra-example', 'Chandra Example', 'Recruiter at Contoh Verify', 'Penang, Malaysia')];
  // Its own name recipe looked for a link inside the first line, which LinkedIn's one link around the card is not.
  const older = {'hr.person.name': [{v: 1, from: 'scope', steps: [{find: 'p'}, {keep: 'visible'}, {nth: 0}, {find: 'a[href*="/in/"]'}, {nth: 0}]}]};
  assert.deepEqual(names(healedPage({cards, cut: older})), ['Ana Example (She/Her)', 'Chandra Example (She/Her)']);
  const fix = {'hr.person.name': {fix: FIX, tier: 'fixed', value: {recipes: [{v: 1, from: 'scope',
    steps: [{find: 'p'}, {keep: 'visible'}, {nth: 0}, {find: '[role="link"]'}, {keep: 'visible'}, {nth: 0}]}]}}};
  const window = healedPage({cards, cut: older, served: fix});
  assert.deepEqual(names(window), ['Ana Example', 'Chandra Example']);
  const took = plainData(window.HyplugFind.take());
  assert.deepEqual(took.fixes, {[FIX]: 'used'});
  assert.equal(took.tiers['hr.person.name'], 'fixed');
});

test('the fix of 19 December 2026 (the card-wide link as the name) is refused where it is served: never a whole card as a name', () => {
  const fix = {'hr.cardName': {fix: FIX, tier: 'fixed', value: {selectors: ['div[role="list"] a[href*="/in/"]', 'a[href*="/in/"]']}}};
  const window = healedPage({served: fix});
  const card = window.document.querySelector('[role="listitem"]');
  const wide = card.querySelector('a[href*="/in/"]');
  assert.notEqual(window.HyplugFind.one(card, 'hr.cardName'), wide, 'one() does not give the card-wide link');
  assert.equal(window.HyplugFind.one(card, 'hr.cardName'), null, 'nor any: the companion\'s own finds no old-style title link');
  window.HyplugFind.take();
  assert.deepEqual(names(window), ['Ana Example', 'Chandra Example']);
  // The same fix as a recipe is refused by the place's check too.
  const asRecipe = {'hr.cardName': {fix: FIX, tier: 'trial', value: {recipes: [{v: 1, from: 'scope', steps: [{find: 'a[href*="/in/"]'}, {nth: 0}]}]}}};
  const other = healedPage({served: asRecipe});
  const card2 = other.document.querySelector('[role="listitem"]');
  assert.equal(other.HyplugFind.one(card2, 'hr.cardName'), null);
  assert.deepEqual(plainData(other.HyplugFind.take()).fixes, {[FIX]: 'fellBack'}, 'it found nothing right: never counted as used');
});

test('cards LinkedIn wrapped another way, only the first of them found: the read says there are more people (never silently one)', () => {
  const wrapped = [...modernCards, modernCard('eva-example', 'Eva Example', 'HR Manager at Contoh Verify', 'Penang, Malaysia')]
    .map(c => `<div${c.includes('FirstResult') ? ' componentkey="SearchResults_FirstResult_people"' : ''}><div><div>${c.replace(' componentkey="SearchResults_FirstResult_people"', '')}</div></div></div>`);
  const read = window => window.SourcerReader.readHRSearch('Contoh Verify', 'Malaysia', 'talent acquisition,recruiter,hr');
  const few = read(healedPage({cards: wrapped}));
  assert.equal(few.people.length, 1);
  assert.equal(few.partial, true);
  assert.equal(read(healedPage()).partial, undefined, 'every card read: nothing to say');
  // Mutual connections linked in older cards are no results of their own.
  const links = n => `<p>${Array.from({length: n}, (_, i) => `<a href="https://www.linkedin.com/in/friend-${i}">Friend ${i}</a>`).join(', ')} and 3 other mutual connections</p>`;
  assert.equal(read(healedPage({cards: [...modernCards, `<div>${links(9)}</div>`]})).partial, undefined);
});
