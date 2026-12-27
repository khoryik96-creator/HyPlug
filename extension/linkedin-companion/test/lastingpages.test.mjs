// The second way of reading (lasting*.js, 1.27.0) on the kinds of page two blind testers found it wrong on or lost
// before: each a page LinkedIn could draw, small and made up. What cannot be told for sure is refused, never guessed.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {read as source} from './bundle.mjs';
import {L, a, classes, on, people, row} from './lastingtab.mjs';

const SEARCH = `${people(['1001'])}&keywords=hr`, asked = {company: 'Northwind Trading', country: '', keywords: 'hr', pinned: {company_id: '1001', geo_id: ''}};
const card = (slug, name, ...lines) => row(a(`/in/${slug}`, name), ...lines, '<button>Connect</button>');
const people_ = async (body, title = 'hr | Search | LinkedIn') => { const r = await (await on(SEARCH, title, body)).ask('people_search', asked); return r.value ? r.value.people.map(p => [p.name, p.title, p.location]) : r; };
const dana = card('dana-lim', 'Dana Lim', 'HR Manager', 'Klang, Selangor, Malaysia'), arif = card('arif-rahman', 'Arif Rahman', 'HR Executive', 'Shah Alam, Selangor, Malaysia');
const both = [['Dana Lim', 'HR Manager', 'Klang, Selangor, Malaysia'], ['Arif Rahman', 'HR Executive', 'Shah Alam, Selangor, Malaysia']];

test('people found: nobody of an open chat, nor of anything that floats over the page', async () => {
  const chat = `<div>${row('Messaging', a('/in/farah-aziz', 'Farah Aziz'), 'HR Director at Bluewater Logistics', 'Hi Bea, are you still looking?')}<div contenteditable="true" aria-label="Write a message…"></div><button>Send</button></div>`;
  assert.deepEqual(await people_(`<div>${dana}${arif}</div>${chat}`), both);
  assert.deepEqual(await people_(`<div>${dana}${arif}</div><div class="${classes.over}">${card('farah-aziz', 'Farah Aziz', 'HR Director', 'Penang, Malaysia')}</div>`), both);
});

test('people found: a person or a company named in someone\'s own words is no result, nor is a place a headline', async () => {
  assert.deepEqual(await people_(`<div>${row(a('/in/dana-lim', 'Dana Lim'), 'HR Manager', 'Klang, Selangor, Malaysia', `Reports to ${a('/in/cara-tan', 'Cara Tan')} in Penang`)}${arif}</div>`), both);
  const blank = card('mei-tan', 'Mei Tan', 'Ipoh, Perak, Malaysia');
  const r = await (await on(SEARCH, 'hr | Search | LinkedIn', `<div>${dana}${blank}${arif}</div>`)).ask('people_search', asked);
  assert.deepEqual([r.value.people.length, r.value.unread], [2, [`${L}/in/mei-tan`]], 'no headline: not settled, and told');
  assert.deepEqual(await people_(`<div>${card('dana-lim', 'Dana Lim', 'Follow me for HR tips', 'Klang, Selangor, Malaysia')}</div>`), [['Dana Lim', 'Follow me for HR tips', 'Klang, Selangor, Malaysia']]);
});

test('a list with grey bars where results are still to come is no list yet, and one nothing says is whole is told as open', async () => {
  const bar = `<div><div class="${classes.grey}"></div><div class="${classes.grey}"></div></div>`;
  const half = await people_(`<div>${dana}${arif}${bar}${bar}</div>`);
  assert.deepEqual([half.loading, half.partial], [true, true]);
  const open = await (await on(SEARCH, 'hr | Search | LinkedIn', `<div>${dana}${arif}</div>`)).ask('people_search', asked);
  assert.equal(open.value.open, true);
});

const jobs = async body => { const r = await (await on('/jobs/search/?keywords=hr', 'hr jobs | LinkedIn', body)).ask('job_search', {}); return r.value ? r.value.jobs.map(j => [j.role, j.company, j.location]) : r; };
test('jobs found: the company and the place, whatever stands between: pay, how one works, how long ago', async () => {
  const one = (id, title, ...lines) => row(a(`/jobs/view/${id}/`, title), ...lines);
  const want = [['HR Manager', 'Northwind Trading Sdn Bhd', 'Shah Alam, Selangor, Malaysia'], ['Office Lead', 'Contoh Logistik', 'Penang, Malaysia']];
  assert.deepEqual(await jobs(`<div>${one('4011111111', 'HR Manager', 'MYR 8,000/month - MYR 10,000/month', 'Northwind Trading Sdn Bhd', 'Shah Alam, Selangor, Malaysia', 'Full-time', '2 weeks ago')}
    ${one('4022222222', 'Office Lead', 'MYR 4,000/month - MYR 5,000/month', 'Contoh Logistik', 'Penang, Malaysia', '3 days ago')}</div>`), want);
  assert.deepEqual(await jobs(`<div>${one('4011111111', 'HR Manager', a('/company/northwind-trading/', 'Northwind Trading Sdn Bhd'), 'Full-time', 'Shah Alam, Selangor, Malaysia')}
    ${one('4022222222', 'Office Lead', a('/company/contoh-logistik/', 'Contoh Logistik'), 'Contract', 'Penang, Malaysia')}</div>`), want);
});

const OWN = `${L}/company/northwind-trading/`, NAME = 'Northwind Trading Sdn Bhd';
const number = async (own, rest = '') => { const r = await (await on('/company/northwind-trading/people/', `${NAME}: People | LinkedIn`,
  `<div>${row(NAME, a('/company/northwind-trading/about/', 'About'), a('/company/northwind-trading/people/', 'People'), own)}</div>${rest}`)).ask('company_people', {url: OWN}); return r.value?.company_id || r.refused; };
test('a company\'s number: only of a link that speaks for the company, never of one beside it that says nothing or as many others', async () => {
  assert.equal(await number(a(people(['1001']), '1,234 employees')), '1001');
  assert.equal(await number(a(people(['1001']), '3 connections work here')), '1001');
  assert.match(await number('201-500 employees', row(a(people(['3003']), 'See people'))), /no|nothing/, 'a link nothing ties to it');
  assert.match(await number(a(people(['1001']), '1,234 employees') + a(people(['3003']), '88 employees')), /different numbers|nothing says/, 'two that both speak: neither');
});

test('a company\'s facts: under its own Overview, in one line each or as a label over a value', async () => {
  const about = async body => { const r = await (await on('/company/northwind-trading/about/', `${NAME}: About | LinkedIn`, `<div>${row(NAME, a('/company/northwind-trading/people/', 'People'))}${body}</div>`)).ask('company_about', {url: OWN}); return r.value ? [r.value.industry, r.value.size, r.value.headquarters] : r; };
  const facts = ['Wholesale', '201-500 employees', 'Shah Alam, Selangor'];
  assert.deepEqual(await about(row('<h2>Overview</h2>', 'We move goods across Malaysia.', 'Industry: Wholesale', 'Company size: 201-500 employees', 'Headquarters: Shah Alam, Selangor')), facts);
  assert.deepEqual(await about(row('<h2>Overview</h2>', 'We move goods across Malaysia.', 'Industry', 'Wholesale', 'Company size', '201-500 employees', 'Headquarters', 'Shah Alam, Selangor')), facts);
  // The labels in a row of their own, their values in the next: each in its place, and none in another's.
  const table = (...values) => about(row('<h2>Overview</h2>', 'We move goods across Malaysia.') + row('Industry', 'Company size', 'Headquarters') + row(...values));
  assert.deepEqual(await table(...facts), facts);
  assert.deepEqual(await table('Wholesale', 'Shah Alam, Selangor'), ['', '', ''], 'one is missing: whose the others are is not known');
  assert.deepEqual(await about(row('<h2>Overview</h2>', 'We move goods across Malaysia.', 'Industry', 'Company size', '201-500 employees', 'Headquarters', 'Shah Alam, Selangor')), ['', '201-500 employees', 'Shah Alam, Selangor'], 'a label left empty');
});

const profile = async (body, title = 'Dana Lim | LinkedIn') => { const r = await (await on('/in/dana-lim/', title, body)).ask('profile', {url: `${L}/in/dana-lim`}); return r.value?.name || r; };
const top = (name, slug = 'dana-lim') => row(`<h1>${name}</h1>`, 'HR Manager', a(`/in/${slug}/overlay/contact-info/`, 'Contact info'));
test('whose profile: with the title still of the one before, the name the address has; a name nothing ties to the address is refused', async () => {
  assert.equal(await profile(top('Dana Lim'), 'Farah Aziz | LinkedIn'), 'Dana Lim');
  assert.match((await profile(row('<h1>Mei Tan</h1>', 'HR Manager'), 'Mei Tan | LinkedIn')).refused, /nothing on the page is of this address/);
  assert.equal(await profile(top('Mei Tan'), 'Mei Tan | LinkedIn'), 'Mei Tan', 'an address with other words, and its own link says so');
});

const EXP = '/in/dana-lim/details/experience/', NOW = [{company_url: OWN, company_name: NAME, title: 'HR Manager', since: '2020-01'}];
const roles = async (body, title = 'Experience | Dana Lim | LinkedIn') => { const r = await (await on(EXP, title, `<div><h2>Experience</h2>${body}</div>`)).ask('experience', {url: `${L}/in/dana-lim`, left: ''}); return r.value ? r.value.roles : r; };
const its = a('/company/northwind-trading/', NAME), before = row('HR Executive', a('/company/bluewater-logistics/', 'Bluewater Logistics'), 'Mar 2016 - Dec 2019 · 3 yrs 10 mos');
test('roles held now: in whatever order a card says them, a place in a group\'s head, a link in someone\'s own words', async () => {
  assert.deepEqual(await roles(row('HR Manager', its, 'Jan 2020 - Present · 7 yrs', 'Klang, Selangor') + before), NOW);
  assert.deepEqual(await roles(row('Jan 2020 - Present · 7 yrs', 'HR Manager', its) + row('Mar 2016 - Dec 2019 · 3 yrs 10 mos', 'HR Executive', a('/company/bluewater-logistics/', 'Bluewater Logistics'))), NOW, 'its dates first');
  assert.deepEqual(await roles(row('HR Manager', its, 'Jan 2020 - Present · 7 yrs', `Working with ${a('/company/contoh-logistik/', 'Contoh Logistik')} on a new site`) + before), NOW);
  const group = `<div>${row(its, 'Full-time · 9 yrs', 'Shah Alam, Selangor, Malaysia')}${row('HR Manager', 'Jan 2020 - Present · 7 yrs')}${row('HR Executive', 'Jan 2018 - Dec 2019 · 2 yrs')}</div>`;
  assert.deepEqual((await roles(group + before)).map?.(r => [r.company_name, r.title, r.since]), [[NAME, 'HR Manager', '2020-01']]);
});

test('roles held now, not settled: refused, and told that one is there; the page of another person: refused', async () => {
  const two = await roles(row('HR Manager', `${its} with ${a('/company/contoh-logistik/', 'Contoh Logistik')}`, 'Part of a group', 'Jan 2020 - Present · 7 yrs'));
  assert.equal(two.current, true, JSON.stringify(two));
  const last = await roles(row('HR Manager', its, 'Jan 2020 - Present · 7 yrs') + a('/in/arif-rahman/details/skills/', 'Skills'), 'Experience | Arif Rahman | LinkedIn');
  assert.deepEqual([last.refused, last.disagree], ['the page names another person', true]);
});

const AD = '/jobs/view/4011111111/';
const ad = async (title, head, {loaded, rest = '', url = AD} = {}) => { const r = await (await on(url, title, `<div>${head}<div><h2>About the job</h2><p>Lead payroll.</p></div>${rest}</div>`, loaded)).ask('job_ad', {url: `${L}/jobs/view/4011111111`}); return r.value ? [r.value.role, r.value.company, r.value.company_url, r.value.location] : r.refused; };
test('a job ad: only one the page was loaded for, or whose own title links to it', async () => {
  const head = row(a('/company/bluewater-logistics/', 'Bluewater Logistics'), '<h1>Finance Manager</h1>', 'Port Klang, Malaysia · 3 days ago');
  const page = ['Finance Manager', 'Bluewater Logistics', `${L}/company/bluewater-logistics/`, 'Port Klang, Malaysia'];
  assert.deepEqual(await ad('Finance Manager | Bluewater Logistics | LinkedIn', head), page);
  assert.match(await ad('Finance Manager | Bluewater Logistics | LinkedIn', head, {loaded: '/jobs/view/4022222222/'}), /nothing says the ad shown/, 'the ad before, after a click: nothing says which this is');
  assert.deepEqual(await ad('Finance Manager | Bluewater Logistics | LinkedIn', head.replace('Finance Manager', a(AD, 'Finance Manager')), {loaded: '/jobs/view/4022222222/'}), page);
  assert.match(await ad('Finance Manager | Bluewater Logistics | LinkedIn', head, {rest: row('Similar jobs', a(AD, 'HR Manager'), NAME)}), /another title/);
});

test('a job ad: a title with bars of its own, a company without a page, and its place among other facts', async () => {
  const its2 = a('/company/northwind-trading/', NAME), url = OWN;
  assert.deepEqual(await ad(`HR Manager | Selangor | Hybrid | ${NAME} | LinkedIn`, row(its2, '<h1>HR Manager | Selangor | Hybrid</h1>', 'Shah Alam, Selangor, Malaysia · 2 weeks ago')), ['HR Manager | Selangor | Hybrid', NAME, url, 'Shah Alam, Selangor, Malaysia']);
  assert.deepEqual(await ad('HR Manager | Contoh Logistik | LinkedIn', row('Contoh Logistik', '<h1>HR Manager</h1>', 'Penang, Malaysia · 2 weeks ago')), ['HR Manager', 'Contoh Logistik', '', 'Penang, Malaysia']);
  assert.deepEqual(await ad(`HR Manager | ${NAME} | LinkedIn`, row('<h1>HR Manager</h1>', its2, 'MYR 8,000/month', 'Full-time', 'Shah Alam, Selangor, Malaysia', '2 weeks ago')), ['HR Manager', NAME, url, 'Shah Alam, Selangor, Malaysia']);
});

test('the profile\'s own More: in its top part only, however it is named; never a post\'s, under Activity', async () => {
  const more = async body => (await on('/in/dana-lim/', 'Dana Lim | LinkedIn', body)).look('(t => [t.name, (t.controls || []).map(c => c.label || c.words), (t.lines || []).map(l => l.text).includes("More"), !!t.after])(L.top(page, location.href))');
  const posts = `<div><h2>About</h2><p>I hire.</p></div><div><h2>Activity</h2>${row(a('/in/dana-lim', 'Dana Lim'), 'We are hiring.', '<button>More</button>')}</div>`;
  assert.deepEqual(await more(`<div>${row('Dana Lim', 'HR Manager', '<button aria-label="More actions for Dana Lim"></button>', '<button>Message</button>')}${posts}</div>`), ['Dana Lim', ['More actions for Dana Lim', 'Message'], false, true]);
  assert.deepEqual(await more(`<div>${row('Dana Lim', 'HR Manager', 'Message', 'More')}${posts}</div>`), ['Dana Lim', [], true, true], 'a More of plain parts');
  assert.deepEqual((await more(`<div>${row('Dana Lim', 'HR Manager', '<button>More</button>')}${posts}</div>`))[1], ['More'], 'nothing to connect with, still its own');
});

test('Save to PDF: this profile\'s own, never a document\'s on the page nor another person\'s in a window over it', async () => {
  const pressed = async (body, menu = '') => {
    const {tab} = await on('/in/dana-lim/', 'Dana Lim | LinkedIn', body);
    await tab.eval(['linkedinfind.js', 'pdf.js'].map(source).join('\n;\n'));
    return tab.run((url, drawn) => {
      const clicks = [];
      document.addEventListener('click', e => { clicks.push(e.target.title || e.target.textContent); if (e.target.textContent === 'More') document.body.insertAdjacentHTML('beforeend', drawn); });
      for (let n = 0; n < 3; n++) if (globalThis.HiringplugPdf.saveToPdf(url).clicked) break;
      return clicks;
    }, `${L}/in/dana-lim`, menu);
  };
  const mine = (...more) => row('<h1>Dana Lim</h1>', 'HR Manager', '<button>Message</button>', ...more), its = '<button title="its own">Save to PDF</button>';
  const deck = row('<h2>Featured</h2>', 'Our hiring guide', '<button title="a document">Save to PDF</button>');
  assert.deepEqual(await pressed(mine('<button>More</button>') + deck, its), ['More', 'its own']);
  assert.deepEqual(await pressed(mine('<button>More</button>') + deck, '<button>Report</button>'), ['More'], 'its own menu has none');
  assert.deepEqual(await pressed(mine() + row(`Compare with ${a('/in/mei-tan', 'Mei Tan')}`, 'HR Partner', '<button title="Mei Tan">Save to PDF</button>')), []);
  assert.deepEqual(await pressed(mine(its) + deck), ['its own'], 'drawn in its top part');
  assert.deepEqual(await pressed(mine('<button aria-expanded="true">More</button>') + its), ['its own'], 'its menu was open already');
});
