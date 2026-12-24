// HyPlug's company reader (company.js) on a LinkedIn company's About page, in
// LinkedIn's older layout (a heading and a list of facts) and its newer one (a
// top card and label/value paragraphs). Invented companies only.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';

import {page, plain} from './bundle.mjs';

const {JSDOM} = createRequire(new URL('../../../web/package.json', import.meta.url))('jsdom');
const source = readFileSync(new URL('../linkedinfind.js', import.meta.url), 'utf8') + '\n;\n' + readFileSync(new URL('../company.js', import.meta.url), 'utf8');
const expected = 'https://www.linkedin.com/company/contoh-logistik/';

function about(inMain, url = expected + 'about/') {
  const dom = new JSDOM(`<main>${inMain}</main>`, {url, runScripts: 'outside-only'});
  const {window} = dom;
  window.Element.prototype.getClientRects = function () { return [{}]; };
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {get() { return this.textContent; }});
  window.eval(source);
  return JSON.parse(JSON.stringify(window.HiringplugCompany.readAbout(expected)));
}

const row = (label, ...values) => `<div><div><p>${label}</p></div>${values.map(v => `<div>${v}</div>`).join('')}</div>`;
const topCard = name => `<div componentkey="pages.topCard.12345"><div><div><h2>${name}</h2></div>
  <div><p>Truck Transportation</p><p>·</p><p>Shah Alam</p><p>·</p><p>2K followers</p>
  <p><a href="https://www.linkedin.com/search/results/people/?currentCompany=%5B%2212345%22%5D">51-200 employees</a></p></div></div></div>`;
const newPage = (facts, side = '') => `<section aria-label="Primary content">${topCard('Contoh Logistik Sdn Bhd')}
  <nav><ul><li><a href="${expected}">Home</a></li><li><a href="${expected}about/">About</a></li></ul></nav>
  <div data-testid="lazy-column"><div><div><h2>Overview</h2></div>
    <div><div><p>Contoh Logistik moves goods across the peninsula.</p></div>${facts}</div></div></div></section>
  <aside aria-label="More">${side}</aside>`;
const newFacts = [
  row('Website', '<a href="https://www.linkedin.com/redir"><p>https://www.contoh-logistik.example/</p></a>'),
  row('Verified page', '<p>March 1, 2023</p>'),
  row('Industry', '<p>Truck Transportation</p>'),
  row('Company size', '<p>51-200 employees</p>', '<p><a href="https://www.linkedin.com/search/results/people/">180 associated members</a></p>'),
  row('Headquarters', '<p>Shah Alam, Selangor</p>'),
  row('Type', '<p>Privately Held</p>'),
].join('');

test("LinkedIn's newer About page is read: the top card's name and the label/value facts", () => {
  assert.deepEqual(about(newPage(newFacts)), {
    name: 'Contoh Logistik Sdn Bhd', industry: 'Truck Transportation', size: '51-200 employees',
    website: 'https://www.contoh-logistik.example/', headquarters: 'Shah Alam, Selangor',
    about: 'Contoh Logistik moves goods across the peninsula.',
  });
});

test('a fact in the side column (another page) never counts, and the newer page waits for its own facts', () => {
  const side = `<div role="list"><div role="listitem"><a href="https://www.linkedin.com/company/bluewater-logistics/">
    ${row('Industry', '<p>Freight and Package Transportation</p>')}</a></div></div>`;
  assert.deepEqual(about(newPage('', side)), {loading: true});
  assert.equal(about(newPage(row('Industry', '<p>Truck Transportation</p>'), side)).industry, 'Truck Transportation');
});

test('the newer page waits for its top card, and never takes Overview or a side heading for the name', () => {
  const noCard = newPage(newFacts).replace(/<div componentkey="pages\.topCard[\s\S]*?<nav>/, '<nav>');
  assert.deepEqual(about(noCard + '<aside><h2>Affiliated pages</h2></aside>'), {loading: true});
});

test("the older About page is still read: its heading and its list of facts", () => {
  const old = `<section><h1>Contoh Logistik Sdn Bhd</h1></section>
    <section><h2>Overview</h2><p>Contoh Logistik moves goods across the peninsula.</p>
    <dl><dt>Website</dt><dd>https://www.contoh-logistik.example/</dd><dt>Industry</dt><dd>Truck Transportation</dd>
    <dt>Company size</dt><dd>51-200 employees</dd><dd>180 associated members</dd><dt>Headquarters</dt><dd>Shah Alam, Selangor</dd></dl></section>`;
  assert.deepEqual(about(old), {
    name: 'Contoh Logistik Sdn Bhd', industry: 'Truck Transportation', size: '51-200 employees',
    website: 'https://www.contoh-logistik.example/', headquarters: 'Shah Alam, Selangor',
    about: 'Contoh Logistik moves goods across the peninsula.',
  });
});

test("another company's About page is never read as this one", () => {
  assert.deepEqual(about(newPage(newFacts), 'https://www.linkedin.com/company/bluewater-logistics/about/'), {failed: true});
});

// ---- 1.26.0: the About page read by recipe (linkedinplaces.js), healed when LinkedIn redraws it.
// The same page with the companion's recipe engine put in as the worker puts it (readtab.js READER_FILES).
const FIX = 'cfx_01jf8z3k4m5n6p7q8r9s0t1v2w';
const CONTOH = {
  name: 'Contoh Logistik Sdn Bhd', industry: 'Truck Transportation', size: '51-200 employees',
  website: 'https://www.contoh-logistik.example/', headquarters: 'Shah Alam, Selangor',
  about: 'Contoh Logistik moves goods across the peninsula.',
};
/** readAbout on a page with the engine; cut: an older companion's own recipes ({key: [indexes], fallbackFrom}); served: HyPlug's fixes. */
function healed(inMain, {url = expected + 'about/', cut, served} = {}) {
  const window = page(`<main>${inMain}</main>`, {url, files: ['company.js']});
  if (cut) {
    const P = window.HyplugPlaces;
    const recipes = {...P.RECIPES}, places = {...P.PLACES};
    for (const [key, at] of Object.entries(cut)) {
      recipes[key] = at.map(i => P.RECIPES[key][i]);
      places[key] = {...P.PLACES[key], fallbackFrom: 1};
    }
    window.HyplugPlaces = {...P, RECIPES: recipes, PLACES: places};
  }
  if (served) window.HyplugFind.use(window.HyplugFind.DEFAULTS, {served});
  const value = plain(window.HiringplugCompany.readAbout(expected));
  return {value, took: plain(window.HyplugFind.take())};
}

test('replay of the 1.25.2 change: an older companion (the old recipe and the generic one) still reads the newer page, rescued', () => {
  const older = {'about.name': [0, 2], 'about.facts': [0, 2], 'about.overview': [0, 2]};
  const {value, took} = healed(newPage(newFacts), {cut: older});
  assert.deepEqual(value, CONTOH, 'the same values 1.25.2 reads');
  assert.equal(took.rescued, true, 'HyPlug is told the generic recipe rescued it');
  assert.deepEqual(took.tiers, {'about.facts': 'fallback', 'about.name': 'fallback', 'about.overview': 'fallback'});
  // The older page reads by the old recipe alone: nothing rescued.
  const old = `<section><h1>Contoh Logistik Sdn Bhd</h1></section>
    <section><h2>Overview</h2><p>Contoh Logistik moves goods across the peninsula.</p>
    <dl><dt>Website</dt><dd>https://www.contoh-logistik.example/</dd><dt>Industry</dt><dd>Truck Transportation</dd>
    <dt>Company size</dt><dd>51-200 employees</dd><dd>180 associated members</dd><dt>Headquarters</dt><dd>Shah Alam, Selangor</dd></dl></section>`;
  const before = healed(old, {cut: older});
  assert.deepEqual(before.value, CONTOH);
  assert.equal(before.took.rescued, false);
  // Today's companion reads the newer page by its own recipe: nothing rescued either.
  const today = healed(newPage(newFacts));
  assert.deepEqual(today.value, CONTOH);
  assert.equal(today.took.rescued, false);
  assert.deepEqual(today.took.tiers, {'about.facts': 'own', 'about.name': 'own', 'about.overview': 'own'});
});

// A layout LinkedIn has not drawn (yet): headings and facts by role only, no h1, h2, dl or label paragraphs.
const thirdPage = `<section><div role="heading" aria-level="1">Contoh Logistik Sdn Bhd</div><div><span>Truck Transportation</span></div></section>
  <section><div role="heading" aria-level="2">Overview</div><div><span>Contoh Logistik moves goods across the peninsula.</span></div>
  <div role="list">
    <div role="listitem"><span role="term">Website</span><span role="definition">https://www.contoh-logistik.example/</span></div>
    <div role="listitem"><span role="term">Industry</span><span role="definition">Truck Transportation</span></div>
    <div role="listitem"><span role="term">Company size</span><span role="definition">51-200 employees</span></div>
    <div role="listitem"><span role="term">Headquarters</span><span role="definition">Shah Alam, Selangor</span></div>
    <div role="listitem"><span role="term">Founded</span><span role="definition">2009</span></div>
  </div></section>
  <aside><div role="heading">Pages people also viewed</div><span role="term">Industry</span><span role="definition">Freight</span></aside>`;

test('an invented third layout (headings and facts by role) reads with no served fix: the generic recipes', () => {
  const {value, took} = healed(thirdPage);
  assert.deepEqual(value, CONTOH);
  assert.equal(took.rescued, true);
  assert.equal(took.served, false);
  // Without the engine (an older copy of the reader in the tab) it could not.
  assert.deepEqual(about(thirdPage), {loading: true});
});

// A fourth layout no recipe of the companion's own reads: no heading at all, each fact a pair of plain blocks.
const fourthPage = `<section><div class="org-top"><div data-test-id="org-title">Contoh Logistik Sdn Bhd</div></div></section>
  <section><div class="org-about"><div>Contoh Logistik moves goods across the peninsula.</div><ul>
    <li><div>Website</div><div>https://www.contoh-logistik.example/</div></li>
    <li><div>Industry</div><div>Truck Transportation</div></li>
    <li><div>Company size</div><div>51-200 employees</div></li>
    <li><div>Headquarters</div><div>Shah Alam, Selangor</div></li></ul></div></section>`;
const fourthFix = {
  'about.name': {fix: FIX, tier: 'fixed', value: {recipes: [{v: 1, from: 'main', steps: [{find: '[data-test-id="org-title"]'}, {keep: 'visible'}]}]}},
  'about.facts': {fix: FIX, tier: 'fixed', value: {recipes: [{v: 1, from: 'main',
    steps: [{find: 'li > div:first-child'}, {text: ['website', 'industry', 'company size', 'headquarters']}], value: [{next: 'div'}]}]}},
  'about.overview': {fix: FIX, tier: 'fixed', value: {recipes: [{v: 1, from: 'main', steps: [{find: '.org-about > div'}, {nth: 0}]}]}},
};

test('a fourth layout fails on the companion\'s own recipes and reads with a fix HyPlug serves', () => {
  const alone = healed(fourthPage);
  assert.deepEqual(alone.value, {loading: true});
  assert.equal(alone.took.tiers['about.facts'], 'none');
  const fixed = healed(fourthPage, {served: fourthFix});
  assert.deepEqual(fixed.value, CONTOH);
  assert.equal(fixed.took.served, true);
  assert.deepEqual(fixed.took.fixes, {[FIX]: 'used'});
  assert.deepEqual(fixed.took.tiers, {'about.facts': 'fixed', 'about.name': 'fixed', 'about.overview': 'fixed'});
});

test('a served recipe that finds "Overview" for the name is not used: the companion\'s own reads, the fix counts fallen back from', () => {
  const wrong = {'about.name': {fix: FIX, tier: 'trial', value: {recipes: [{v: 1, from: 'main', steps: [{find: 'h2'}, {text: ['overview']}]}]}}};
  const {value, took} = healed(newPage(newFacts), {served: wrong});
  assert.deepEqual(value, CONTOH);
  assert.deepEqual(took.fixes, {[FIX]: 'fellBack'});
  assert.equal(took.tiers['about.name'], 'own');
  assert.equal(took.served, false, 'nothing served was used');
});

test('read by recipe, a fact in the side column (another page) never counts either', () => {
  const side = `<div role="list"><div role="listitem"><a href="https://www.linkedin.com/company/bluewater-logistics/">
    ${row('Industry', '<p>Freight and Package Transportation</p>')}</a></div></div>`;
  assert.deepEqual(healed(newPage('', side)).value, {loading: true});
  assert.equal(healed(newPage(row('Industry', '<p>Truck Transportation</p>'), side)).value.industry, 'Truck Transportation');
  assert.deepEqual(healed(thirdPage.replace(/<div role="listitem"><span role="term">Industry[\s\S]*?<\/div>/, '')).value.industry, '',
    'the side column\'s Industry is not the company\'s');
  // A served fix that finds the side column's fact is not used for it either.
  const sideFix = {'about.facts': {fix: FIX, tier: 'fixed', value: {recipes: [{v: 1, from: 'main', steps: [{find: 'aside p'}, {text: ['industry']}],
    value: [{part: 3}, {next: '*'}, {find: 'p'}, {nth: 0}]}]}}};
  const {value, took} = healed(newPage(row('Industry', '<p>Truck Transportation</p>'), side), {served: sideFix});
  assert.equal(value.industry, 'Truck Transportation');
  assert.deepEqual(took.fixes, {[FIX]: 'fellBack'});
});

// 1.26.0: read by recipe (linkedinplaces.js), as the worker puts it into a LinkedIn tab.
const byRecipe = (inMain, title = '') => {
  const window = page(`<head><title>${title}</title></head><main>${inMain}</main>`, {url: expected + 'about/', files: ['company.js']});
  return {got: plain(window.HiringplugCompany.readAbout(expected)), took: plain(window.HyplugFind.take())};
};
const FACTS = {name: 'Contoh Logistik Sdn Bhd', industry: 'Truck Transportation', size: '51-200 employees',
  website: 'https://www.contoh-logistik.example/', headquarters: 'Shah Alam, Selangor', about: 'Contoh Logistik moves goods across the peninsula.'};

test('another company\'s facts in a plain column before the page\'s own are never read as this company\'s', () => {
  const column = `<div class="k3v9x1"><div><h2>Bluewater Logistics</h2></div><div>${row('Industry', '<p>Maritime Transportation</p>')}
    ${row('Company size', '<p>201-500 employees</p>')}${row('Headquarters', '<p>Port Klang, Selangor</p>')}${row('Website', '<p>https://bluewater.example/</p>')}</div></div>`;
  assert.deepEqual(byRecipe(column + newPage(newFacts)).got, FACTS);
  assert.deepEqual(byRecipe(newPage(newFacts) + column).got, FACTS, 'nor when it stands after them');
});

test('each label four parts deep, or only named for a screen reader, still gives its fact', () => {
  const deep = (label, value) => `<div><div><div><div><div><p>${label}</p></div></div></div></div><div><p>${value}</p></div></div>`;
  const named = (label, value) => `<div role="group" aria-label="${label}"><svg aria-hidden="true"></svg><p>${value}</p></div>`;
  const list = how => [['Website', FACTS.website], ['Industry', FACTS.industry], ['Company size', FACTS.size], ['Headquarters', FACTS.headquarters]].map(([l, v]) => how(l, v)).join('');
  for (const how of [deep, named]) {
    const {got, took} = byRecipe(newPage(list(how)));
    assert.deepEqual(got, FACTS);
    assert.equal(took.rescued, true, 'by a generic recipe: HyPlug hears of it');
  }
});

test('the page\'s own title naming the company is said, for a name unlike its address', () => {
  assert.equal(byRecipe(newPage(newFacts), 'Contoh Logistik Sdn Bhd: About | LinkedIn').got.titled, true);
  assert.equal('titled' in byRecipe(newPage(newFacts), 'LinkedIn').got, false);
});

test('a company whose name has many short words is read by it, on both pages; a line longer than any name is none', () => {
  const many = 'Contoh Centre for IT, HR &amp; Law | A Not for Profit Org | By MY &amp; SG | Est. 1998', said = many.replaceAll('&amp;', '&');
  assert.equal(healed(newPage(newFacts).replace('<h2>Contoh Logistik Sdn Bhd</h2>', `<h2>${many}</h2>`)).value.name, said);
  const older = name => healed(`<section><h1>${name}</h1></section><section><dl><dt>Industry</dt><dd>Truck Transportation</dd></dl></section>`).value;
  assert.equal(older(many).name, said);
  assert.deepEqual(older(Array(18).fill('Contoh').join(' ')), {loading: true});
});

// What HyPlug tells such a page from one LinkedIn changed by (domain_companions.go NothingFilledIn): the name was found.
test('a company with nothing filled in is read as still loading, with its name found and no facts', () => {
  const window = page(`<main>${newPage('')}</main>`, {url: expected + 'about/', files: ['company.js']});
  assert.deepEqual(plain(window.HiringplugCompany.readAbout(expected)), {loading: true});
  assert.deepEqual(Object.keys(plain(window.HyplugFind.found())).filter(k => k === 'about.name' || k === 'about.facts'), ['about.name']);
});
