// Find HR's people search, laid out as LinkedIn draws it (synthetic people), in
// a simulated browser: the filter bar must show the company and the country
// asked for before anyone is kept. Since December 2026 LinkedIn shows a chosen
// filter as a green pill named after its value ("Veremark ▾"), not a ticked box.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';

const {JSDOM} = createRequire(new URL('../../../web/package.json', import.meta.url))('jsdom');
const source = readFileSync(new URL('../linkedinfind.js', import.meta.url), 'utf8') + '\n;\n' + readFileSync(new URL('../reader.js', import.meta.url), 'utf8');

const card = (slug, name, title, place) => `<li class="reusable-search__result-container"><div class="entity-result">
  <span class="entity-result__title-text"><a href="https://www.linkedin.com/in/${slug}">${name}</a></span>
  <div class="entity-result__primary-subtitle">${title}</div><div class="entity-result__secondary-subtitle">${place}</div></div></li>`;
const pill = (value, label) => `<button type="button" class="artdeco-pill artdeco-pill--selected"${label ? ` aria-label="${label}"` : ''}>${value} <span aria-hidden="true">▾</span></button>`;
const plain = value => `<button type="button" class="artdeco-pill">${value}</button>`;

function page(filters) {
  const dom = new JSDOM(`<main><div class="search-reusables__filters-bar">${filters.join('')}</div>
    <ul>${card('ana-example', 'Ana Example', 'Talent Acquisition Lead @ Contoh Verify', 'Greater Kuala Lumpur')}
    ${card('ben-example', 'Ben Example', 'Client Services Manager @ Contoh Verify', 'Greater Kuala Lumpur')}</ul></main>`,
  {url: 'https://www.linkedin.com/search/results/people/?currentCompany=%5B%22123%22%5D&geoUrn=%5B%22106808692%22%5D', runScripts: 'outside-only'});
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
