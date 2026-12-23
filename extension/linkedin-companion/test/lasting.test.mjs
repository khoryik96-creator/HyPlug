// The second way of reading LinkedIn's pages (lasting*.js, 1.27.0), part by part: made-up pages written for each rule,
// with no class, id or data attribute to go by. Whole pages, redrawn: drill/drill.test.mjs.
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {test} from 'node:test';

import {read as source} from './bundle.mjs';
import {jsdomTab} from './drill/stage.mjs';
import {css, lookClasses} from './drill/tree.mjs';

const FILES = ['linkedinwords.js', ...readdirSync(new URL('..', import.meta.url)).filter(f => /^lasting.*\.js$/.test(f)).sort()];
const L = 'https://www.linkedin.com', classes = lookClasses(1);
/** A page with this body, and the second way in it: ask(read, args), and look(expression) run beside it (L: its parts). */
async function on(url, title, body) {
  const tab = jsdomTab({url: L + url, classes, steps: [`<!doctype html><html><head><title>${title}</title><style>${css(classes)}</style></head><body>${body}</body></html>`]});
  await tab.eval(FILES.map(source).join('\n;\n'));
  return {ask: (read, args) => tab.run((r, a) => { const {lines, ...got} = globalThis.HyplugLasting.read(r, a); return got; }, read, args),
    look: expression => tab.run(new Function(`const L = globalThis.HyplugLasting, page = L.look(); return ${expression};`))};
}
const people = ids => `/search/results/people/?currentCompany=${encodeURIComponent(JSON.stringify(ids))}`;
const row = (...lines) => `<div>${lines.map(l => `<div>${l}</div>`).join('')}</div>`;
const a = (href, words, more = '') => `<a href="${href}"${more}>${words}</a>`;

test('LinkedIn\'s addresses: who, which company, which job, which numbers; nothing else is one', async () => {
  const {look} = await on('/feed/', '', '');
  const at = async v => look(`(k => k && [k.key || k.kind, k.ids || k.page])(L.address(${JSON.stringify(v)}))`);
  assert.deepEqual(await at('/in/Dana-Lim/?trk=x#y'), ['person/dana-lim', '']);
  assert.deepEqual(await at(`${L}/company/northwind-trading/people/`), ['company/northwind-trading', 'people']);
  assert.deepEqual(await at('https://my.linkedin.com/company/northwind-trading'), ['company/northwind-trading', ''], 'a country\'s own LinkedIn');
  assert.deepEqual(await at('/jobs/view/finance-manager-at-contoh-4011111111/'), ['job/4011111111', '']);
  assert.deepEqual(await at(people(['1001', '3003'])), ['people', ['1001', '3003']]);
  assert.deepEqual(await at('/jobs/search/?f_C=1001'), ['jobs', ['1001']]);
  for (const other of ['https://linkedin.com.example.com/in/dana-lim', 'https://user@www.linkedin.com/in/dana-lim', 'javascript:void(0)', '/feed/', '/in/']) assert.equal(await at(other), null, other);
});

test('the lines a person sees, in order: nothing hidden, in a dialog, or for screen readers only', async () => {
  const {look} = await on('/feed/', '', `<div><p>First</p><p class="${classes.none}">no</p><p class="${classes.vh}">no</p><p class="${classes.invisible}">no</p><div role="dialog">no</div>
    <h2><span>Two</span> <span>words</span></h2><div aria-hidden="true">Third</div></div>`);
  assert.deepEqual(await look('page.lines.map(l => l.text)'), ['First', 'Two words', 'Third']);
});

test('a name agrees with an address by its whole words, accents and capitals apart', async () => {
  const {look} = await on('/feed/', '', '');
  const agrees = (name, slug) => look(`L.agrees(${JSON.stringify(name)}, ${JSON.stringify(slug)})`);
  assert.equal(await agrees('Dana Lim', 'dana-lim-4b2a'), true);
  assert.equal(await agrees('José Tan', 'jose-tan'), true);
  assert.equal(await agrees('Dana Lim', 'dana-tan'), false);
  assert.equal(await agrees('', 'dana-lim'), false);
});

const OWN = `${L}/company/northwind-trading/`;
const company = (own, side = '', title = 'Northwind Trading Sdn Bhd: People | LinkedIn') => on('/company/northwind-trading/people/', title,
  `<div>${row('Northwind Trading Sdn Bhd', a('/company/northwind-trading/about/', 'About'), a('/company/northwind-trading/people/', 'People'), own)}</div>${side}`);
const other = ids => `<div>${row('Pages people also viewed')}${row(a('/company/bluewater-logistics/', 'Bluewater Logistics'), a(people(ids), '450 employees'))}</div>`;

test('a company\'s number: its own links alone, all of them agreeing', async () => {
  const number = async (...page) => { const r = await (await company(...page)).ask('company_people', {url: OWN}); return r.value?.company_id || r.refused; };
  assert.equal(await number(a(people(['1001']), '201-500 employees')), '1001');
  assert.equal(await number(a(people(['1001']), '201-500 employees'), other(['3003'])), '1001', 'a related page\'s number is not its own');
  assert.match(await number('201-500 employees', other(['3003'])), /no link of its own/, 'and never stands in for it');
  assert.match(await number(a(people(['1001', '3003']), '201-500 employees')), /group/);
  assert.equal(await number(a(people(['1001', '3003']), '201-500 employees') + a('/jobs/search/?f_C=1001', 'See all jobs')), '1001', 'among a group\'s, said alone elsewhere');
  assert.match(await number(a(people(['1001']), '201-500 employees') + a(people(['3003']), '4 connections work here')), /different numbers/);
});

test('which company: the address, the title and the page have to say the same', async () => {
  const link = a(people(['1001']), '201-500 employees');
  const stale = await (await on('/company/northwind-trading/people/', 'Bluewater Logistics: People | LinkedIn',
    row('Bluewater Logistics', a('/company/bluewater-logistics/about/', 'About'), a('/company/bluewater-logistics/people/', 'People'), link))).ask('company_people', {url: OWN});
  assert.deepEqual([stale.value, stale.disagree], [undefined, true], 'the last company\'s page under this one\'s address');
  const else_ = await (await company(link)).ask('company_people', {url: `${L}/company/bluewater-logistics/`});
  assert.equal(else_.disagree, true);
  assert.equal((await (await company(link, '', 'LinkedIn')).ask('company_people', {url: OWN})).refused, 'no name agrees with the address', 'a title that says nothing, and one sign alone');
  const named = await (await company(link + '<button aria-label="Follow Northwind Trading Sdn Bhd">Follow</button>', '', 'LinkedIn')).ask('company_people', {url: `${L}/company/northwind-trading/`});
  assert.equal(named.value?.company_id, '1001', 'and with a second sign');
});

const SEARCH = `${people(['1001'])}&keywords=hr`, asked = {company: 'Northwind Trading', country: '', keywords: 'hr', pinned: {company_id: '1001', geo_id: ''}};
const card = (slug, name, title, place, ...more) => row(a(`/in/${slug}`, name), '• 2nd', title, place, ...more, '<button>Connect</button>');
const found = async (body, url = SEARCH, args = asked) => { const r = await (await on(url, '(2) hr | Search | LinkedIn', body)).ask('people_search', args); return r.value ? r.value.people.map(p => [p.name, p.title, p.location]) : r.refused; };

test('people found: each its own card, never LinkedIn\'s words, a connection in common, a suggestion or an advert', async () => {
  const dana = card('dana-lim', 'Dana Lim', 'HR Manager', 'Klang', `${a('/in/bea-lim', 'Bea Lim')} is a mutual connection`), arif = card('arif-rahman', 'Arif Rahman', 'HR Executive', 'Shah Alam');
  const both = [['Dana Lim', 'HR Manager', 'Klang'], ['Arif Rahman', 'HR Executive', 'Shah Alam']];
  assert.deepEqual(await found(`<div>${dana}${arif}</div>`), both);
  assert.deepEqual(await found(`<div>${dana}${dana}${arif}</div>`), both, 'the same person twice is one');
  assert.deepEqual(await found(`<div><div>${dana}${arif}</div><div><h2>People you may know</h2>${card('cara-tan', 'Cara Tan', 'HR Manager', 'Penang')}</div></div>`), both);
  assert.deepEqual(await found(`<div>${dana}${card('cara-tan', 'Cara Tan', 'HR Manager', 'Penang', 'Promoted')}${arif}</div>`), both);
  assert.deepEqual(await found(`<div>${dana}${arif}${card('mei-tan', 'Mei Tan', 'Finance Manager', 'Klang')}</div>`), both, 'no keyword in their title');
});

test('people found, or not: only for the search asked for, and an empty one said to be empty', async () => {
  const dana = card('dana-lim', 'Dana Lim', 'HR Manager', 'Klang');
  assert.match(await found(dana, `${people(['3003'])}&keywords=hr`), /another search/);
  assert.match(await found(dana, `${people(['1001', '3003'])}&keywords=hr`), /another search/);
  assert.match(await found(dana, SEARCH, {...asked, pinned: {company_id: '1001', geo_id: '102'}}), /another search/, 'a country asked for, not in the address');
  assert.equal(await found('<div>Loading</div>'), 'no result');
  assert.deepEqual(await found('<div><h2>No results found</h2><p>Try shortening your search</p></div>'), []);
  assert.match(await found(`<div>${row(a('/in/dana-lim', 'Someone Else', ' aria-label="View Arif Rahman’s profile"'), 'HR Manager')}</div>`), /for sure/, 'the link\'s words and its accessible name are two people');
});

const profile = (body, title = 'Dana Lim | LinkedIn') => on('/in/dana-lim/', title, body);
test('whose profile: the name in the title, on the page; never when the page is still someone else\'s', async () => {
  const name = async (...p) => { const r = await (await profile(...p)).ask('profile', {url: `${L}/in/dana-lim`}); return r.value?.name || r.refused; };
  const top = row('Dana Lim', 'HR Manager', a('/in/dana-lim/overlay/contact-info/', 'Contact info'));
  assert.equal(await name(top), 'Dana Lim');
  assert.equal(await name(top, 'LinkedIn'), 'Dana Lim', 'the name with the address\'s words');
  assert.match(await name(row('Arif Rahman', a('/in/arif-rahman/overlay/contact-info/', 'Contact info')), 'Arif Rahman | LinkedIn'), /two people/);
  assert.match(await name(row('Someone', 'HR Manager')), /not on the page/);
});

const EXP = '/in/dana-lim/details/experience/', me = {url: `${L}/in/dana-lim`, company_url: OWN, id: '1001', names: ['Northwind Trading Sdn Bhd']};
const role = (title, name, dates, slug) => row(title, slug ? a(`/company/${slug}/`, name) : name, dates, 'Klang');
const time = async (...roles) => { const {moved, ...v} = (r => r.value || r)(await (await on(EXP, 'Experience | Dana Lim | LinkedIn', `<div><h2>Experience</h2>${roles.join('')}</div>`)).ask('employment', me)); return v; };

test('their time at a company: every role settled, a role at another company never counted', async () => {
  const now = role('HR Manager', 'Northwind Trading Sdn Bhd · Full-time', 'May 2019 - Present · 7 yrs 8 mos', 'northwind-trading'), was = role('HR Executive', 'Bluewater Logistics · Full-time', 'Jan 2015 to Apr 2019 (4 yrs 4 mos)', 'bluewater-logistics');
  assert.deepEqual(await time(now, was), {joined: '2019-05', left: '', current: true});
  assert.deepEqual(await time(was), {absent: true});
  assert.deepEqual(await time(role('HR Manager', 'Northwind Trading · Full-time', '2015 - 2018 · 3 yrs'), was), {joined: '2015', left: '2018', current: false, by_name: true}, 'typed in, no page');
  const group = roles => `<div>${row(a('/company/northwind-trading/', 'Northwind Trading Sdn Bhd'), 'Full-time · 7 yrs 8 mos')}${roles.map(r => row(...r)).join('')}</div>`;
  const lead = ['HR Manager', 'Jan 2023 - Present · 4 yrs'], first = ['HR Executive', 'May 2019 - Dec 2022 · 3 yrs 8 mos'];
  const real = Date.now();
  if (new Date(real).getUTCFullYear() <= 2027) assert.deepEqual(await time(group([lead, first]), was), {joined: '2019-05', left: '', current: true}, 'two roles there, one after the other');
  assert.equal((await time(group([lead]), was)).loading, true, 'one of them not drawn yet: 7 years there, 4 of them shown');
});

const AD = '/jobs/view/4011111111/';
test('a job ad: its own title and company, its text to where the next part starts, never the ad shown before', async () => {
  const ad = (more = '', id = '4011111111') => `<div>${row(a('/company/contoh-logistik/', 'Contoh Logistik'), 'Finance Manager', 'Penang · 2 weeks ago · 40 applicants', more)}<div><h2>About the job</h2><p>We need one.</p><p>In Penang.</p></div>
    <div><h2>About the company</h2><p>Boxes.</p></div>${row('Similar jobs', a('/jobs/view/4022222222/', 'Office Lead'))}</div>`;
  const ask = async (title, body) => (await on(AD, title, body)).ask('job_ad', {url: `${L}/jobs/view/4011111111`});
  const {value} = await ask('Finance Manager | Contoh Logistik | LinkedIn', ad());
  assert.deepEqual([value.role, value.company, value.company_url, value.location, value.description], ['Finance Manager', 'Contoh Logistik', `${L}/company/contoh-logistik/`, 'Penang', 'We need one.\nIn Penang.']);
  assert.ok((await ask('Office Lead | Bluewater Logistics | LinkedIn', ad())).refused, 'the title is another ad\'s');
  assert.equal((await (await on('/jobs/view/4022222222/', 'Finance Manager | Contoh Logistik | LinkedIn', ad())).ask('job_ad', {url: `${L}/jobs/view/4011111111`})).disagree, true);
});

test('its files stay small, need nothing LinkedIn names in its markup, and touch nothing on the page', () => {
  for (const file of FILES.slice(1)) {
    const text = source(file), code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.ok(text.split('\n').length <= 500, file);
    assert.doesNotMatch(code, /\.click\(|dispatchEvent|scroll(?:To|By|IntoView)\(|fetch\(|XMLHttpRequest|chrome\./, file);
    assert.doesNotMatch(code.replace(/\[componentkey\^="pages\.topCard\."\]/, ''), /querySelector(?:All)?\(['"`][^'"`]*[.#[]/, `${file}: found by a class, an id or an attribute`);
  }
});

test('a line of LinkedIn\'s between two results heads no list; a list under a head it does not know is said to be unread', async () => {
  const one = card('dana-lim', 'Dana Lim', 'HR Manager', 'Klang'), two = card('arif-rahman', 'Arif Rahman', 'HR Executive', 'Shah Alam');
  assert.equal((await found(`<div>${one}<div><h3>Are these results helpful?</h3></div>${two}</div>`)).length, 2);
  const r = await (await on(SEARCH, 'hr | Search | LinkedIn', `<div><div>${one}</div><div><h2>Worth a look</h2>${two}</div></div>`)).ask('people_search', asked);
  assert.deepEqual([r.value.people.map(p => p.name), r.value.unread], [['Dana Lim'], [`${L}/in/arif-rahman`]]);
});
