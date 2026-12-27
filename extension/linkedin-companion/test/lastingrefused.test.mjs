// The second way of reading (lasting*.js, 1.27.0) where a page says almost enough: a name, number, title or place that
// only one sign speaks for, or that another line could be as well, is refused or left empty, never guessed. A wrong
// company number would be kept for good, a wrong person saved without anyone noticing.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {L, a, on, people, row} from './lastingtab.mjs';

const NAME = 'Northwind Trading Sdn Bhd', OWN = `${L}/company/northwind-trading/`, nw = a('/company/northwind-trading/', NAME), PLACE = 'Shah Alam, Selangor, Malaysia';
const tabs = ['About', 'People', 'Jobs'].map(t => a(`/company/northwind-trading/${t.toLowerCase()}/`, t));
const ask = async (url, title, body, read, args) => (await on(url, title, body)).ask(read, args);

const number = async (top, rest = '') => { const r = await ask('/company/northwind-trading/people/', `${NAME}: People | LinkedIn`, `<div>${row(`<h2>${NAME}</h2>`, 'Wholesale', ...top, ...tabs)}${rest}</div>`, 'company_people', {url: OWN}); return r.value?.company_id || r.refused; };
const of = (id, words) => a(people([id]), words), MEMBERS = '1,234 associated members';
test('a company\'s number: never of a card that names another company in plain words, however its link speaks', async () => {
  for (const words of ['5 people you know work here', '1K-5K employees', '640 employees']) {
    assert.match(await number([], row(MEMBERS) + row('Bluewater Logistics', 'Transport', of('3003', words))), /nothing says its links are its own/, words);
  }
  assert.match(await number([], row('People at Bluewater Logistics', of('3003', '1,204 associated members'))), /no link of its own|nothing says/);
  assert.match(await number(['Part of Contoh Group', of('2002', '5,000 employees')]), /nothing says/, 'the group it is part of, under its own name');
});

test('a company\'s number: read where the page says it a second time, or its own members card does', async () => {
  assert.equal(await number([of('1001', '1K-5K employees')], row(MEMBERS)), '1001', 'as many as the page counts elsewhere');
  assert.match(await number([of('1001', '501-1K employees')], row(MEMBERS)), /nothing says/, 'not as many as it counts');
  assert.equal(await number([of('1001', '3 connections work here')]), '1001');
  assert.equal(await number([of('1001', 'Farah & 21 other connections work here')], row(MEMBERS)), '1001', 'which are not as many as its members');
  assert.equal(await number([of('1001', '1,234 employees')], row('Jobs', a('/jobs/search/?f_C=1001', 'See all jobs'))), '1001', 'its jobs link has it too');
  assert.equal(await number([], row('People highlights', '22 connections', of('1001', '477 associated members'))), '1001');
});

const card = (slug, name, ...lines) => row(a(`/in/${slug}`, name), ...lines, '<button>Connect</button>');
const found = async body => { const r = await ask(`${people(['1001'])}&keywords=hr`, 'hr | Search | LinkedIn', `<div>${body}</div>`, 'people_search', {company: 'Northwind Trading', country: '', keywords: 'hr', pinned: {company_id: '1001', geo_id: ''}});
  return r.value ? r.value.people.map(p => [p.name, p.title, p.location].join(' / ')) : r.refused; };
const DANA = card('dana-lim', 'Dana Lim', 'HR Manager', PLACE), dana = `Dana Lim / HR Manager / ${PLACE}`;
test('people found: no place that may be a company, nobody lost as no HR because a town stands where the headline should', async () => {
  const two = f => f('dana-lim', 'Dana Lim', 'HR Manager') + f('arif-rahman', 'Arif Rahman', 'HR Executive');
  assert.match(await found(two((s, n, t) => card(s, n, t, NAME, 'Klang'))), /do not say who they are/, 'a company, then a town no list has');
  assert.match(await found(two((s, n, t) => card(s, n, 'Klang', t))), /do not say who they are/);
  assert.deepEqual(await found(two((s, n, t) => card(s, n, t, 'Klang'))), ['Dana Lim / HR Manager / Klang', 'Arif Rahman / HR Executive / Klang']);
});

test('people found: a name in another script, pronouns in its line, and never the reader\'s own card', async () => {
  assert.deepEqual(await found(DANA + card('mei-tan', '陈美', 'HR Executive', PLACE)), [dana, `陈美 / HR Executive / ${PLACE}`]);
  assert.deepEqual(await found(row(`${a('/in/dana-lim', 'Dana Lim')} (She/Her) • 2nd`, 'HR Manager', PLACE)), [dana]);
  assert.deepEqual(await found(row(a('/in/cara-tan', 'Cara Tan'), 'HR consultant', PLACE, 'Profile viewers 32') + DANA), [dana]);
});

test('whose profile: its address linked only for someone else on the page, the page is the last person\'s', async () => {
  const body = `<div>${row('<h1>Farah Aziz</h1>', 'HR Manager')}</div><div><h2>People also viewed</h2>${row(a('/in/dana-lim', 'Dana Lim'), 'HR Manager')}</div>`;
  const r = await ask('/in/dana-lim/', 'Farah Aziz | LinkedIn', body, 'profile', {url: `${L}/in/dana-lim`});
  assert.deepEqual([r.value, r.disagree], [undefined, true]);
});

test('a company\'s facts: not those a name begins in a part of their own', async () => {
  const about = body => ask('/company/northwind-trading/about/', `${NAME}: About | LinkedIn`, `<div>${row(`<h1>${NAME}</h1>`, ...tabs)}${row('<h2>Overview</h2>', 'We move goods.')}${body}</div>`, 'company_about', {url: OWN});
  const facts = ['Industry', 'Transport', 'Company size', '51-200 employees'];
  assert.match((await about(row('Bluewater Logistics', ...facts))).refused, /its facts/);
  assert.equal((await about(row('Company details', ...facts))).value.industry, 'Transport');
});

test('a job\'s company and place: of two lines that could be, none is taken', async () => {
  const jobs = async (...lines) => { const r = await ask('/jobs/search/?keywords=hr', 'hr jobs | LinkedIn', `<div>${row(a('/jobs/view/4011111111/', 'HR Manager'), ...lines)}${row(a('/jobs/view/4022222222/', 'HR Lead'), ...lines)}</div>`, 'job_search', {}); return r.value ? [r.value.jobs[0].company, r.value.jobs[0].location] : r.refused; };
  assert.match(await jobs('Human Resources', 'Contoh Logistik', PLACE), /do not say what they are/);
  assert.deepEqual(await jobs('Contoh Logistik', 'Klang Valley', '3 days ago'), ['Contoh Logistik', 'Klang Valley']);
  const ad = async (...lines) => (await ask('/jobs/view/4011111111/', `HR Manager | ${NAME} | LinkedIn`, `<div>${row(nw, '<h1>HR Manager</h1>', ...lines)}<div><h2>About the job</h2><p>Lead payroll.</p></div></div>`, 'job_ad', {url: `${L}/jobs/view/4011111111`})).value.location;
  assert.equal(await ad('Human Resources', '3 days ago'), '');
  assert.equal(await ad('Klang Valley · 3 days ago'), 'Klang Valley');
});

test('a role held now at a company with no page of its own: no role, and told that one is there', async () => {
  const roles = async body => (await ask('/in/dana-lim/details/experience/', 'Experience | Dana Lim | LinkedIn', `<div><h2>Experience</h2>${body}</div>`, 'experience', {url: `${L}/in/dana-lim`, left: ''})).value;
  const before = row('HR Executive', a('/company/bluewater-logistics/', 'Bluewater Logistics'), 'Mar 2016 - Dec 2019 · 3 yrs 10 mos');
  assert.deepEqual(await roles(row('HR Manager', 'Contoh Talent', 'Jan 2020 - Present · 7 yrs') + before), {roles: [], unread: true});
  assert.deepEqual(await roles(before), {roles: []});
});

test('an address by LinkedIn\'s number for a member, which the page\'s own links never use: read where the page was loaded at it', async () => {
  const code = '/in/ACoAABc1d2EfGhIjKl', at = async (own, loaded = code, side = '') => {
    const {ask, look} = await on(`${code}/`, 'Dana Lim | LinkedIn', `<div>${row('<h1>Dana Lim</h1>', 'HR Manager', own && a(`/in/${own}/overlay/contact-info/`, 'Contact info'), '<button>Message</button>', '<button>More</button>')}${side}</div>`, loaded);
    const r = await ask('profile', {url: L + code});
    return [r.value?.name || r.refused, (await look('L.top(page, location.href)')).controls?.length || 0];
  };
  assert.deepEqual(await at('dana-lim'), ['Dana Lim', 2], 'and its More is found');
  assert.deepEqual(await at(''), ['Dana Lim', 2]);
  assert.match((await at('dana-lim', '/in/arif-rahman'))[0], /name two people/, 'a click moved the address here: it may still be the last person\'s');
  assert.match((await at('dana-lim', code, a('/in/mei-tan/details/skills/', 'Skills')))[0], /name two people/);
  const work = await ask(`${code}/details/experience/`, 'Experience | Dana Lim | LinkedIn', `<div>${a('/in/dana-lim/', 'Dana Lim')}</div><div><h2>Experience</h2>${row('HR Manager', nw, 'Jan 2020 - Present · 6 yrs')}</div>`, 'experience', {url: L + code, left: ''});
  assert.deepEqual(work.value?.roles.map(r => [r.title, r.company_name]), [['HR Manager', NAME]], work.refused);
});
