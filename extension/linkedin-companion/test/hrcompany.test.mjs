// Find HR's first step: LinkedIn's number for the company, read from the company's People page
// (readHRCompany), laid out as LinkedIn draws it (synthetic companies and people) in a simulated browser.
// Since December 2026 the People page's header can show the company's size as words, not a link, and its
// "N associated members" in a card of its own below the header: the header's one number is then in an
// HTTP-valued connections link (companion 1.25.1). A number is never taken from the side column's
// affiliated pages or "People also viewed" companies.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';

const {JSDOM} = createRequire(new URL('../../../web/package.json', import.meta.url))('jsdom');
const source = readFileSync(new URL('../linkedinfind.js', import.meta.url), 'utf8') + '\n;\n' + readFileSync(new URL('../reader.js', import.meta.url), 'utf8');

const OWN = 'https://www.linkedin.com/company/northwind-trading/';
const ids = list => encodeURIComponent(JSON.stringify(list));
// A people search link as LinkedIn writes it on a company page (protocol, numbers, more options).
const people = (protocol, list, more = '') => `${protocol}://www.linkedin.com/search/results/people/?currentCompany=${ids(list)}${more}&origin=COMPANY_PAGE_CANNED_SEARCH`;
const connections = (protocol, list) => `<a class="org-top-card-secondary-content__connections" href="${people(protocol, list, `&network=${ids(['F'])}`)}">
  <span>Ana Example &amp; 1 other connection work here</span></a>`;
const members = (label, list) => `<a href="${people('https', list)}">${label}</a>`;

// The header: logo, name, tagline, "Software Development · Riverton · 49K followers · 201-500 employees" (size as words),
// then what is given (the connections link), Follow and Message, and the page's tabs with People chosen.
const header = extra => `<section class="org-top-card artdeco-card">
  <a href="${OWN}"><img alt="Northwind Trading logo" src="data:,"></a>
  <h1 class="org-top-card-summary__title">Northwind Trading</h1>
  <p class="org-top-card-summary__tagline">Software that moves goods across the region</p>
  <div class="org-top-card-summary-info-list"><div>Software Development</div><div>Riverton</div><div>49K followers</div><div>201-500 employees</div></div>
  ${extra}
  <button type="button">Follow</button><button type="button">Message</button>
  <nav aria-label="Organization’s page navigation"><ul>${['', 'about/', 'posts/', 'products/', 'jobs/', 'people/', 'insights/']
    .map((path, i) => `<li><a href="${OWN}${path}"${path === 'people/' ? ' aria-current="page"' : ''}>${['Home', 'About', 'Posts', 'Products', 'Jobs', 'People', 'Insights'][i]}</a></li>`).join('')}</ul></nav>
</section>`;
// Below the header: People highlights, then the associated members card (its count as given), its search box and charts.
const below = count => `<section class="artdeco-card org-people-highlights"><h2>People highlights</h2><p>2 connections</p><p>60 employees work in Riverton</p></section>
<div class="artdeco-card org-people"><section><h2>${count}</h2>
  <input placeholder="Search employees by title, keyword or school">
  <h3>Where they live</h3><ul><li>Riverton 120</li><li>Lakeside 40</li></ul>
  <h3>Where they studied</h3><ul><li>Riverton University 30</li></ul>
  <h3>What they do</h3><ul><li>Engineering 140</li><li>Sales 60</li></ul></section></div>`;
// The side column: an affiliated software company (an acquisition), and companies people also use and viewed, each
// with links that carry their own numbers.
const aside = `<aside class="scaffold-layout__aside">
  <section><h2>Affiliated pages</h2><a href="https://www.linkedin.com/company/bluewater-logistics/">Bluewater Logistics</a><span>Acquisition</span>
    ${members('1,200 employees', ['3003'])}${connections('http', ['3003'])}${members('See all 80 associated members', ['3003', '4004'])}</section>
  <section><h2>People also viewed</h2><a href="https://www.linkedin.com/company/harbor-freight-co/">Harbor Freight Co</a>${members('450 employees', ['5005'])}</section>
  <section><h2>People also use</h2><a href="https://www.linkedin.com/company/summit-shipping/">Summit Shipping</a>${connections('https', ['6006'])}</section>
</aside>`;

function companyPage({top = '', main = below('477 associated members'), side = aside, url = OWN + 'people/'} = {}) {
  const dom = new JSDOM(`<header class="global-nav"><a href="https://www.linkedin.com/feed/">Home</a></header>
    <div class="scaffold-layout__row"><main class="scaffold-layout__main">${header(top)}${main}</main>${side}</div>`, {url, runScripts: 'outside-only'});
  const {window} = dom;
  window.Element.prototype.getClientRects = function () { return [{}]; }; // all of it shown
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {get() { return this.textContent; }});
  window.eval(source);
  return window.SourcerReader;
}
const read = options => JSON.parse(JSON.stringify(companyPage(options).readHRCompany(OWN, '', true)));

test("the header's HTTP connections link names the company when the associated members card links to its group (companion 1.25.1)", () => {
  assert.deepEqual(read({top: connections('http', ['1001']), main: below(members('477 associated members', ['1001', '2002']))}),
    {company_name: 'Northwind Trading', company_id: '1001'});
});

test("the header's HTTP connections link alone names the company, its members count plain words in a card below (companion 1.25.1)", () => {
  assert.deepEqual(read({top: connections('http', ['1001'])}), {company_name: 'Northwind Trading', company_id: '1001'});
  assert.deepEqual(read({top: connections('https', ['1001'])}), {company_name: 'Northwind Trading', company_id: '1001'});
});

test('with no links in the header but Follow and Message, the associated members link below names the company (companion 1.25.1)', () => {
  assert.deepEqual(read({main: below(members('477 associated members', ['1001']))}), {company_name: 'Northwind Trading', company_id: '1001'});
  assert.deepEqual(read({main: below('477 associated members') + `<p>${members('See all 477 employees', ['1001'])}</p>`}),
    {company_name: 'Northwind Trading', company_id: '1001'});
});

test('an associated members link below to a group of pages is said as a group, never as one number (companion 1.25.1)', () => {
  assert.deepEqual(read({main: below(members('477 associated members', ['1001', '2002']))}),
    {company_name: 'Northwind Trading', loading: true, company_ids: ['1001', '2002'], no_number: true});
  assert.deepEqual(read({top: connections('http', ['1001', '2002'])}),
    {company_name: 'Northwind Trading', loading: true, company_ids: ['1001', '2002'], no_number: true}, 'a connections link to the group');
});

test("the side column's affiliated, also viewed and also use companies never give the number (companion 1.25.1)", () => {
  assert.deepEqual(read({top: connections('http', ['1001'])}), {company_name: 'Northwind Trading', company_id: '1001'}, 'their numbers do not count against it');
  assert.deepEqual(read({}), {loading: true, no_number: true}, 'nor stand in for it');
  // Drawn in the main column, a part that links to another company is that company's.
  const elsewhere = `<section><h2>People also viewed</h2><a href="https://www.linkedin.com/company/harbor-freight-co/">Harbor Freight Co</a>${members('450 employees', ['5005'])}</section>`;
  assert.deepEqual(read({main: below('477 associated members') + elsewhere, side: ''}), {loading: true, no_number: true});
  assert.deepEqual(read({top: connections('http', ['1001']), main: below('477 associated members') + elsewhere, side: ''}),
    {company_name: 'Northwind Trading', company_id: '1001'});
  const listed = `<div><h2>People also viewed</h2><ul><li><a href="https://www.linkedin.com/company/harbor-freight-co/">Harbor Freight Co</a>
    <div><span>${members('450 employees', ['5005'])}</span></div></li></ul></div>`;
  assert.deepEqual(read({main: below('477 associated members') + listed, side: ''}), {loading: true, no_number: true}, 'nor a list item that links to another company');
  const nav = `<nav>${members('450 employees', ['5005'])}</nav><div role="complementary">${members('12 employees', ['7007'])}</div>`;
  assert.deepEqual(read({main: below('477 associated members') + nav, side: ''}), {loading: true, no_number: true});
});

// Blocks of plain divs below the header (no section, card or list item), and showcase pages, are other pages' too.
const harbor = '<a href="https://www.linkedin.com/company/harbor-freight-co/">Harbor Freight Co</a>';
const divBlock = link => `<div><h2>Pages people also viewed</h2><div>${harbor}<div><span>${link}</span></div></div></div>`;
const divCard = link => `<div><div>${harbor}</div><div><p>${link}</p></div></div>`;
const showcase = `<section><h2>Affiliated pages</h2><ul><li><a href="https://www.linkedin.com/showcase/northwind-labs/">Northwind Labs</a>
  ${members('12 employees', ['8008'])}</li></ul></section>`;

test("a block of another company's, built of plain divs, or a showcase page below the header never gives the number (companion 1.25.1)", () => {
  for (const [name, block] of [['connections in a div block', divBlock(connections('https', ['5005']))], ['employees in a div block', divBlock(members('450 employees', ['5005']))],
    ['employees in a div card', divCard(members('450 employees', ['5005']))], ['a showcase page', showcase],
    ['a school', `<div><a href="https://www.linkedin.com/school/riverton-university/">Riverton University</a><div>${members('900 employees', ['9009'])}</div></div>`]]) {
    assert.deepEqual(read({main: below('477 associated members') + block, side: ''}), {loading: true, no_number: true}, name);
    assert.deepEqual(read({top: connections('http', ['1001']), main: below('477 associated members') + block, side: ''}),
      {company_name: 'Northwind Trading', company_id: '1001'}, `${name}: no conflict with the header's number`);
  }
  // As LinkedIn drew it before: the header's own "See all 1,234 employees" link, with such a block below.
  assert.deepEqual(read({top: members('See all 1,234 employees', ['1001']), main: below('477 associated members') + divCard(members('450 employees', ['5005'])), side: ''}),
    {company_name: 'Northwind Trading', company_id: '1001'});
});

test('below the header only the page\'s own count counts: not its highlights or a connections link there (companion 1.25.1)', () => {
  const highlights = `<section><h2>People highlights</h2>${connections('https', ['5005'])}<p>${members('60 employees work in Riverton', ['5005'])}</p></section>`;
  assert.deepEqual(read({main: highlights + below('477 associated members'), side: ''}), {loading: true, no_number: true});
});

test('numbers that disagree name no one company (companion 1.25.1)', () => {
  assert.deepEqual(read({top: connections('http', ['1001']), main: below(members('477 associated members', ['2002']))}), {loading: true, conflict: true, no_number: true});
  assert.deepEqual(read({top: connections('http', ['1001']), main: below(members('477 associated members', ['2002', '3003']))}),
    {loading: true, conflict: true, no_number: true}, 'a group without the connections number');
});

test('a People page drawn to its members card with no number says so; one drawn only to its header or highlights is still loading (companion 1.25.1)', () => {
  assert.deepEqual(read({}), {loading: true, no_number: true});
  assert.deepEqual(read({main: '', side: ''}), {loading: true}, 'only the header so far');
  assert.deepEqual(read({main: '<section class="artdeco-card org-people-highlights"><h2>People highlights</h2><p>2 connections</p><p>60 employees work in Riverton</p></section>'}),
    {loading: true}, 'its highlights, drawn before its members card, are not all of it');
  assert.deepEqual(read({main: '<div class="artdeco-card org-people"><div class="skeleton"></div></div>', side: aside}), {loading: true},
    'empty placeholders and the side column are not the page');
});

test('the saved number still has to match, and a sign-in wall still says sign in (companion 1.25.1)', () => {
  const reader = companyPage({top: connections('http', ['1001'])});
  assert.equal(reader.readHRCompany(OWN, '', false, '1001').company_id, '1001');
  assert.throws(() => reader.readHRCompany(OWN, '', false, '2002'), /different company/);
  assert.throws(() => companyPage({url: 'https://www.linkedin.com/authwall?trk=northwind'}).readHRCompany(OWN, '', true), /sign in/);
});

// LinkedIn's newer company pages (December 2026, companion 1.25.3), as a private sample of one showed them: no h1
// anywhere; the name is an h2 in the page's top card, the company's size and "works here" lines are links in it, and
// one section around it holds the whole page, its members card included.
const newer = ({number = '1001', size = '', here = '', main = '', name = 'Northwind Trading', side = aside} = {}) => {
  const page = `<main id="workspace"><section aria-label="Primary content">
    <div componentkey="pages.topCard.${number}"><div><div><h2>${name}</h2><a href="https://www.linkedin.com/"><svg aria-label="Verified page."></svg></a></div>
      <div><p>Software Development</p><p aria-hidden="true">·</p><p>Riverton</p><p aria-hidden="true">·</p><p>143K followers</p><p aria-hidden="true">·</p><p>${size || '501-1K employees'}</p></div>
      <div><p><span>${here}</span></p></div><button aria-label="Follow ${name}">Follow</button></div></div>
    <nav><ul>${['Home', 'About', 'Posts', 'Jobs', 'Life', 'People', 'Insights'].map(tab => `<li><a href="${OWN}">${tab}</a></li>`).join('')}</ul></nav>
    <div data-testid="lazy-column">${main}</div></section>${side}</main>`;
  const dom = new JSDOM(page, {url: OWN + 'people/', runScripts: 'outside-only'});
  const {window} = dom;
  window.Element.prototype.getClientRects = function () { return [{}]; };
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {get() { return this.textContent; }});
  window.eval(source);
  return window.SourcerReader;
};
const readNewer = options => JSON.parse(JSON.stringify(newer(options).readHRCompany(OWN, '', true)));
const link = (label, list, more = '') => `<a href="https://www.linkedin.com/search/results/people/?currentCompany=${ids(list)}${more}">${label}</a>`;
const card = '<div><h2>People highlights</h2><p>22 connections</p></div><div><h2>862 associated members</h2><input placeholder="Search associated members by keyword"></div>';

test("LinkedIn's newer People page, with no page heading, gives the company's name and number from its top card (companion 1.25.3)", () => {
  const northwind = {company_name: 'Northwind Trading', company_id: '1001'};
  assert.deepEqual(readNewer({size: members('501-1K employees', ['1001']), main: card}), northwind, 'its size links to its people');
  assert.deepEqual(readNewer({here: connections('https', ['1001']), main: card}), northwind, 'or only who works there does');
  assert.deepEqual(readNewer({here: connections('http', ['1001']), main: card}), northwind);
  assert.deepEqual(readNewer({main: `<div><h2>${members('862 associated members', ['1001'])}</h2></div>`}), northwind, 'or its members card');
  assert.deepEqual(readNewer({size: members('501-1K employees', ['1001'])}), northwind, 'before the rest is drawn');
});

test("a company LinkedIn shows with its related pages is told from them by its own top card (companion 1.25.3)", () => {
  const together = {size: members('501-1K employees', ['2002', '1001']), here: connections('https', ['2002', '1001']), main: card};
  assert.deepEqual(readNewer(together), {company_name: 'Northwind Trading', company_id: '1001'});
  assert.deepEqual(readNewer({...together, number: '7007'}), {company_name: 'Northwind Trading', loading: true, company_ids: ['2002', '1001'], no_number: true},
    "a card numbered as none of them does not say which: a group, as before");
  assert.deepEqual(readNewer({main: card}), {loading: true, no_number: true}, "the card's number alone is never taken for the company's");
});

test("in the newer top card every people link is the company's, however LinkedIn marks where it is from (companion 1.25.3)", () => {
  const northwind = {company_name: 'Northwind Trading', company_id: '1001'};
  const both = ['2002', '1001'];
  assert.deepEqual(readNewer({size: link('501-1K employees', both, '&origin=TOP_CARD'), main: card}), northwind);
  assert.deepEqual(readNewer({here: link('Ana Example &amp; 21 other connections work here', both), main: card}), northwind);
  assert.deepEqual(readNewer({main: card + link('Ana Example works here', ['1001'])}), {loading: true, no_number: true}, 'below the card, only as before');
  assert.deepEqual(readNewer({size: link('501-1K employees', ['1001']), here: link('Ana Example works here', ['2002']), main: card}), {loading: true, conflict: true, no_number: true});
});

test('on the newer People page only its own top card names the company, and what disagrees with it is refused (companion 1.25.3)', () => {
  const size = members('501-1K employees', ['1001']), group = members('501-1K employees', ['2002', '1001']);
  const dialog = '<div role="dialog"><h1>Contoh Logistik</h1><a href="https://www.linkedin.com/company/contoh-logistik/">See page</a></div>';
  const other = `<div componentkey="pages.topCard.2002"><h2>Contoh Logistik</h2>${members('51-200 employees', ['2002'])}</div>`;
  assert.deepEqual(readNewer({size, main: card + dialog}), {company_name: 'Northwind Trading', company_id: '1001'}, "never a dialog's heading");
  assert.deepEqual(readNewer({name: '', size, main: other + card}), {loading: true, changed: true}, "nor another company's card while its own shows no name");
  assert.deepEqual(readNewer({size: group, here: link('Ana Example works here', ['2002']), main: card}),
    {loading: true, conflict: true, no_number: true}, "a related page's link is not the company's");
  const pinned = id => { try { return JSON.parse(JSON.stringify(newer({size: group, main: card}).readHRCompany(OWN, '', true, id))); } catch (e) { return e.message; } };
  assert.equal(pinned('1001').company_id, '1001');
  assert.equal(pinned('2002').company_id, undefined, 'the number known before is not swapped for the card\'s');
});

test('on the newer People page the side column still never gives the name or the number (companion 1.25.3)', () => {
  const side = `<aside><div componentkey="pages.topCard.3003"><h2>Bluewater Logistics</h2><p>${members('1,200 employees', ['3003'])}</p></div></aside>`;
  assert.deepEqual(readNewer({size: members('501-1K employees', ['1001']), main: card, side}), {company_name: 'Northwind Trading', company_id: '1001'});
  assert.deepEqual(readNewer({name: '', main: card, side}), {loading: true, changed: true});
});

test('a People page that loaded with the name nowhere HyPlug knows is a page LinkedIn changed, not one still loading (companion 1.25.3)', () => {
  assert.deepEqual(readNewer({name: '', main: card}), {loading: true, changed: true});
  assert.deepEqual(readNewer({name: ''}), {loading: true}, 'nothing but its frame so far');
});

test("Job leads reads the company's number from the newer Jobs page too (companion 1.25.3)", () => {
  const dom = new JSDOM(`<main><section aria-label="Primary content"><div componentkey="pages.topCard.1001"><h2>Northwind Trading</h2><p>${members('501-1K employees', ['1001'])}</p></div>
    <div><p>Recently posted jobs</p></div></section></main>`, {url: OWN + 'jobs/', runScripts: 'outside-only'});
  const {window} = dom;
  window.Element.prototype.getClientRects = function () { return [{}]; };
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {get() { return this.textContent; }});
  window.eval(source);
  assert.deepEqual(JSON.parse(JSON.stringify(window.SourcerReader.readCompanyJobsID(OWN))), {company_url: OWN, company_id: '1001'});
});
