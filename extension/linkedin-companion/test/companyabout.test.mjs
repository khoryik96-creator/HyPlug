// HyPlug's company reader (company.js) on a LinkedIn company's About page, in
// LinkedIn's older layout (a heading and a list of facts) and its newer one (a
// top card and label/value paragraphs). Invented companies only.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';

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
