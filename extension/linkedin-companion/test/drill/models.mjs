// What a LinkedIn page of the drill MEANS (1.27.0): the company, people, roles or ad it is about and the traps around
// it, in plain data. older.mjs and newer.mjs draw a model; redesigns.mjs redraws that. Every name is made up.
//
// Each model: {read, id, tells (what is special about it), url, title, asked (what the companion is asked), truth (what
// the read must give), ...what the page shows}. truth.canRefuse: the page, however drawn, may not say it for sure
// (a company shown only together with its related pages), so refusing is right too; truth.mustRefuse: any answer is wrong.
// The people search, companies, jobs and profile models: models2.mjs.
//
// Traps every page has: the reader's own name and link in the site's bar, a chat list with names, a side column whose
// blocks hold the same kinds of links and words as the page's own.

export const ORIGIN = 'https://www.linkedin.com';
export const NOW = new Date(2026, 11, 22, 12, 0, 0).getTime(); // the drill's clock: "2 weeks ago" is always the same day
export const co = slug => `${ORIGIN}/company/${slug}/`;
export const person = slug => `${ORIGIN}/in/${slug}`;

export const NORTHWIND = {name: 'Northwind Trading Sdn Bhd', slug: 'northwind-trading', number: '1001', industry: 'Wholesale', place: 'Shah Alam, Selangor'};
export const BLUEWATER = {name: 'Bluewater Logistics', slug: 'bluewater-logistics', number: '3003', industry: 'Truck Transportation', place: 'Klang, Selangor'};
export const CONTOH = {name: 'Contoh Logistik', slug: 'contoh-logistik', number: '5005', industry: 'Freight and Package Transportation', place: 'Penang, Malaysia'};
export const PRESENT = {name: 'Present', slug: 'present-my', number: '7007', industry: 'Events Services', place: 'Kuala Lumpur, Malaysia'};
export const OVERVIEW = {name: 'Overview', slug: 'overview-asia', number: '8008', industry: 'Market Research', place: 'Petaling Jaya, Selangor'};
export const ABOUT = {name: 'About', slug: 'about-group', number: '9009', industry: 'Advertising Services', place: 'Johor Bahru, Johor'};
const NORTHWIND_LABS = {name: 'Northwind Trading Labs', slug: 'northwind-trading-labs', number: '1201', industry: 'Software Development', place: 'Cyberjaya, Selangor'};
const NORTHWIND_FOODS = {name: 'Northwind Trading Foods', slug: 'northwind-trading-foods', number: '1301', industry: 'Food and Beverage Services', place: 'Ipoh, Perak'};

/** The side column of a company's page: its related pages, then others', each with links as the page's own has. */
const others = (...list) => [{head: 'Pages people also viewed', companies: list}];
const affiliated = (...list) => ({head: 'Affiliated pages', companies: list.map(c => ({...c, note: 'Acquisition'}))});

/**
 * A company's People page. size, here, members, openings: the numbers each of its links holds (null: words, no link):
 * its size, "Dana Lim & 1 other connection work here", its associated members, its open jobs. rival: a card that names
 * another company in plain words, with a link to that one's people.
 */
export const people = (id, tells, company, more, truth) => ({
  read: 'company_people', id, tells, company, url: `${co(company.slug)}people/`, title: `${company.name}: People | LinkedIn`,
  asked: {url: co(company.slug)}, truth: {company_name: company.name, company_id: company.number, ...truth},
  size: null, here: null, members: null, openings: null, employees: '201-500 employees', followers: '49K followers', count: 477,
  staff: [{slug: 'aina-yusof', name: 'Aina Yusof', title: `HR Manager at ${company.name}`, mutual: 'Dana Lim'},
    {slug: 'arif-rahman', name: 'Arif Rahman', title: 'Finance Manager', mutual: ''}],
  side: others(BLUEWATER.slug === company.slug ? CONTOH : BLUEWATER), ...more,
});

export const COMPANY_PEOPLE = [
  people('size', 'its size links to its people', NORTHWIND, {size: ['1001'], members: ['1001']}),
  people('here', 'only who works there holds its number; an affiliated page has its own', BLUEWATER,
    {here: ['3003'], httpHere: true, side: [affiliated(CONTOH), ...others(NORTHWIND)]}),
  people('related', 'its people are shown with two related pages; who works there names it alone', NORTHWIND,
    {size: ['1201', '1001', '1301'], here: ['1001'], members: ['1201', '1001', '1301'], side: [affiliated(NORTHWIND_LABS, NORTHWIND_FOODS), ...others(BLUEWATER)]}, {canRefuse: true}),
  people('group', 'every link is for the company with its related pages: nothing but its card says which', NORTHWIND,
    {size: ['1201', '1001', '1301'], members: ['1201', '1001', '1301'], side: [affiliated(NORTHWIND_LABS, NORTHWIND_FOODS)]}, {canRefuse: true}),
  people('present', 'a company named Present; its jobs link holds its number too', PRESENT, {members: ['7007'], openings: ['7007']}),
  people('overview', 'a company named Overview, another company viewed drawn in the main column', OVERVIEW,
    {size: ['8008'], below: [{head: 'Pages people also viewed', companies: [CONTOH, BLUEWATER]}], side: []}),
  people('about', 'a company named About, with a dialog about another company open', ABOUT, {size: ['9009'], dialog: CONTOH}),
  people('silent', 'its number is in no link: the side column\'s are all there are', CONTOH, {side: [affiliated(BLUEWATER), ...others(NORTHWIND)]}, {canRefuse: true}),
  people('disagree', 'its people link and its jobs link hold different numbers', NORTHWIND, {size: ['1001'], openings: ['1201'], side: [affiliated(NORTHWIND_LABS)]}, {canRefuse: true}),
];

/** A company's About page: facts as LinkedIn labels them, in its order. */
const about = (id, tells, company, facts, overview, more = {}) => {
  const truth = {name: company.name, industry: facts.Industry || '', size: facts['Company size'] || '', website: facts.Website || '',
    headquarters: facts.Headquarters || '', about: overview};
  return {read: 'company_about', id, tells, company, url: `${co(company.slug)}about/`, title: `${company.name}: About | LinkedIn`, asked: {url: co(company.slug)},
    truth, facts, overview, followers: '2K followers', employees: facts['Company size'] || '51-200 employees', count: 180, size: [company.number], here: null,
    side: others(company.slug === BLUEWATER.slug ? CONTOH : BLUEWATER), sideFacts: true, ...more};
};
const facts = (company, size, more = {}) => ({Website: `https://www.${company.slug}.example/`, 'Verified page': 'March 1, 2023', Industry: company.industry,
  'Company size': size, Headquarters: company.place, Type: 'Privately Held', Founded: '2009', Specialties: 'Warehousing, Halal cold chain, and Customs', ...more});
const without = (o, ...keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

export const COMPANY_ABOUT = [
  about('plain', 'every fact there', CONTOH, facts(CONTOH, '51-200 employees'), 'Contoh Logistik moves goods across the peninsula.'),
  about('overview', 'a company named Overview', OVERVIEW, facts(OVERVIEW, '11-50 employees'), 'Overview measures what shoppers think in seven markets.'),
  about('about', 'a company named About, with no website or type shown', ABOUT, without(facts(ABOUT, '2-10 employees'), 'Website', 'Type'), 'About designs campaigns for small shops.'),
  about('words', 'an overview that speaks of industry, headquarters and unusual activity', BLUEWATER,
    facts(BLUEWATER, '1,001-5,000 employees', {Industry: 'Truck Transportation'}),
    'Our industry is moving. Headquarters: everywhere our drivers are. We watch every load for unusual activity.'),
  about('bare', 'no overview, no headquarters', PRESENT, without(facts(PRESENT, '51-200 employees'), 'Headquarters', 'Founded'), ''),
  about('related', 'two related pages in the side column, with facts of their own', NORTHWIND, facts(NORTHWIND, '201-500 employees'),
    'Northwind Trading sells tea and rice to the region.', {side: [affiliated(NORTHWIND_LABS, NORTHWIND_FOODS), ...others(BLUEWATER)]}),
  about('below', 'other companies viewed drawn in the main column, with facts of their own', CONTOH, without(facts(CONTOH, '51-200 employees'), 'Website', 'Headquarters'),
    'Contoh Logistik moves goods across the peninsula.', {side: [], below: others(BLUEWATER)}),
];

/** A companies search. A result: a company, or a school, showcase page or person LinkedIn shows among them. */
const found = (company, line, more = {}) => ({kind: 'company', ...company, line, ...more});
const search = (id, tells, name, results, more = {}) => ({read: 'company_search', id, tells, asked: {name}, name, results,
  url: `${ORIGIN}/search/results/companies/?keywords=${encodeURIComponent(name)}&origin=SWITCH_SEARCH_VERTICAL`, title: `"${name}" | Search | LinkedIn`,
  truth: {companies: results.filter((r, i) => r.kind === 'company' && results.findIndex(x => x.slug === r.slug) === i).slice(0, 5)
    .map(r => ({url: co(r.slug), name: r.name, subtitle: r.line}))}, side: others(PRESENT), ...more});

export const COMPANY_SEARCH = [
  search('mixed', 'companies, a school and a showcase page; one names a connection who works there', 'Contoh Logistik', [
    found(CONTOH, 'Freight and Package Transportation • Penang', {works: 'Dana Lim'}), {kind: 'school', slug: 'universiti-contoh', name: 'Universiti Contoh', line: 'Higher Education • Kuala Lumpur'},
    found(BLUEWATER, 'Truck Transportation • Klang'), {kind: 'showcase', slug: 'contoh-logistik-cold', name: 'Contoh Logistik Cold Chain', line: 'Freight • Penang'},
    found(NORTHWIND, 'Wholesale • Shah Alam, Selangor')]),
  search('words', 'companies named Overview, About and Present', 'Overview', [found(OVERVIEW, 'Market Research • Petaling Jaya'),
    found(ABOUT, 'Advertising Services • Johor Bahru'), found(PRESENT, 'Events Services • Kuala Lumpur')], {side: others(CONTOH)}),
  search('one', 'one result, shown twice', 'Northwind Trading', [found(NORTHWIND, 'Wholesale • Shah Alam, Selangor'), found(NORTHWIND, 'Wholesale • Shah Alam, Selangor')]),
  search('below', 'one result, other companies viewed drawn under it in the main column', 'Northwind Trading', [found(NORTHWIND, 'Wholesale • Shah Alam, Selangor')], {side: [], below: others(CONTOH, BLUEWATER)}),
  search('none', 'no result; the side column has companies', 'Kedai Contoh', [], {empty: 'No results found'}),
  search('corrected', 'LinkedIn shows results for another spelling: no company of this name', 'Contoh Logistk',
    [found(CONTOH, 'Freight and Package Transportation • Penang')], {notice: 'Showing results for Contoh Logistik', truth: {companies: []}}),
];
