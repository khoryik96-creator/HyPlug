// When the companion asks its second way of reading (secondway.js, 1.27.0), and whose answer is taken: in a fake
// browser, where today's reader and the second way say what the test has them say; then through the worker on whole
// made-up pages (drill/live.mjs), where both read for themselves.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {browser, op, plain} from './browser.mjs';
import {READS, page} from './drill/compose.mjs';
import {throughWorker} from './drill/live.mjs';
import {score} from './drill/score.mjs';
import {settle} from './page.mjs';

const NORTHWIND = 'https://www.linkedin.com/company/northwind-trading/', NAME = 'Northwind Trading Sdn Bhd';
const number = {action: 'companyId', args: {operation_id: op, company_url: NORTHWIND}};
const about = {action: 'companyAbout', args: {operation_id: op, company_url: NORTHWIND}};
const people = {action: 'peoplePage', args: {operation_id: op, company_id: '1001', company_name: NAME, query: 'hr', keywords: 'hr', page: 1}};
const said = (id, name = NAME) => ({value: {company_id: id, company_name: name}, lines: 40});
const sample = {v: 1, nodes: [{tag: 'main', depth: 0}], keys: ['company.name'], cut: false};

/** The worker asked once: today(n) is what today's reader says at its n-th read, second as in browser.mjs. */
async function asked(message, today, second, options = {}) {
  let n = 0;
  const b = browser({fast: true, sample, second, page: () => today(n++), ...options});
  await settle(20);
  const got = plain(await b.send(message));
  const {reads} = plain(b.context.hyplugPageLocations.counts());
  return {...got, b, polls: n, looks: b.calls.second.length, reads};
}
const loading = () => ({loading: true});

test('a page today\'s reader gives nothing for: the second way\'s answer after a fair wait, the same three times, told as rescued', async () => {
  // A HyPlug that heals the companion's page locations (1.26.0): it wants a rescued read's page sample.
  const hyplug = (tabId, ask) => (ask.step === 'pageLocations' ? {version: 1, find: {}, off: [], heal: {v: 1, fileVersion: 1, fixed: [], baseline: []}} : undefined);
  const r = await asked(number, loading, said('1001'), {hyplug});
  assert.deepEqual([r.result?.company_id, r.result?.company_name], ['1001', NAME]);
  assert.deepEqual([r.polls, r.looks], [12, 3], 'about six seconds, where it gave up after twenty');
  assert.deepEqual(r.b.calls.second[0].args, {url: NORTHWIND});
  assert.deepEqual(r.reads, {company_people: {worked: 1, failed: 0, rescued: 1}});
  assert.equal(r.b.calls.sampled.length, 1, 'with the page\'s sample, as a read of a generic recipe has');
  assert.equal(r.b.calls.injected.filter(i => i.files.includes('lasting.js')).length, 1, 'its files are put into the page once');
});

test('a company saved by its number, which LinkedIn sends on to its name: the second way is asked for the page it is now', async () => {
  for (const [action, page, value] of [['companyId', 'people', said('1001').value], ['companyAbout', 'about', {name: NAME, industry: 'Wholesale'}]]) {
    const b = browser({fast: true, sample, page: tab => { tab.url = `${NORTHWIND}${page}/`; return {loading: true}; }, second: (tab, {args}) => (args.url === NORTHWIND ? {value, lines: 40} : {refused: 'the address is another page', disagree: true})});
    await settle(20);
    const got = plain(await b.send({action, args: {operation_id: op, company_url: 'https://www.linkedin.com/company/12345/'}}));
    assert.equal(got.result?.company_name || got.result?.name, NAME, got.error);
  }
});

test('a page still filling up is never taken: the same answer, and the page no longer growing', async () => {
  const names = ['1001', '1001', '3003', '1001', '1001', '1001'];
  const changing = await asked(number, loading, (tab, a, n) => said(names[Math.min(n, 5)]));
  assert.deepEqual([changing.result.company_id, changing.looks], ['1001', 6]);
  const growing = await asked(number, loading, (tab, a, n) => ({...said('1001'), lines: Math.min(10 + n * 10, 60)}));
  assert.equal(growing.looks, 8, 'still drawing until its sixth look');
});

test('neither way: the same message and count as before; today\'s own reasons are kept', async () => {
  const r = await asked(number, () => ({loading: true, no_number: true}), {refused: 'no link of its own holds its number'});
  assert.match(r.error, /shows no link HyPlug can read the company's number from/);
  assert.deepEqual(r.reads, {company_people: {worked: 0, failed: 1}});
});

test('a page read well today is read as before: one look, today\'s own answer, no sample, not rescued', async () => {
  const own = {company_id: '1001', company_name: NAME};
  for (const second of [said('1001'), {refused: 'x'}, {loading: true}, undefined]) {
    const r = await asked(number, () => own, second);
    assert.equal(r.result.company_id, '1001');
    assert.ok(r.polls <= 2 && r.looks <= 2, JSON.stringify([second, r.polls, r.looks]));
    assert.deepEqual(r.reads, {company_people: {worked: 1, failed: 0}});
  }
});

test('the two ways name two companies: neither is taken, and it says so', async () => {
  const r = await asked(number, () => ({company_id: '3003', company_name: NAME}), said('1001'));
  assert.match(r.error, /gave different answers, so neither was taken/);
  assert.deepEqual(r.reads, {company_people: {worked: 0, failed: 1}});
  assert.equal(r.looks, 3, 'only once the second way said it three times');
  // The page was still drawing: they agree on the next look.
  const later = await asked(number, n => ({company_id: n ? '1001' : '3003', company_name: NAME}), said('1001'));
  assert.deepEqual([later.result.company_id, later.reads.company_people.rescued], ['1001', undefined]);
});

const P = 'https://www.linkedin.com/in/', person = (slug, name, title = 'HR Manager') => ({url: P + slug, name, title, location: 'Klang'});
const list = (...x) => ({people: x, signature: 's', hasNext: false, empty: false});
test('a list today\'s reader gives goes out as it is, whatever the second way adds, leaves out or calls otherwise; HyPlug hears that they differ', async () => {
  const dana = person('dana-lim', 'Dana Lim'), arif = person('arif-rahman', 'Arif Rahman', 'HR Executive'), cara = person('cara-tan', 'Cara Tan');
  for (const other of [list(dana), list(dana, arif, cara), list(dana, {...arif, title: 'Penang'}), {...list(), empty: true}, {...list(dana, arif), hasNext: true}]) {
    const r = await asked(people, () => list(dana, arif), {value: other, lines: 30});
    assert.deepEqual(r.result.people.map(p => [p.name, p.title]), [['Dana Lim', 'HR Manager'], ['Arif Rahman', 'HR Executive']], JSON.stringify(other));
    assert.deepEqual([r.looks, r.reads.people_search.worked, r.reads.people_search.rescued, r.reads.people_search.doubted], [1, 1, undefined, 1]);
  }
  const alike = await asked(people, () => list(dana, arif), {value: list({...dana, name: 'DANA LIM'}, arif), lines: 30});
  assert.equal(alike.reads.people_search.doubted, undefined, 'the same but for how it is written');
});

test('a list whose rest is grey bars yet: today\'s reader reads it again, and what it then gives goes out', async () => {
  const dana = person('dana-lim', 'Dana Lim'), arif = person('arif-rahman', 'Arif Rahman');
  const r = await asked(people, n => (n < 4 ? list(dana) : list(dana, arif)), (tab, a, n) => (n < 4 ? {loading: true, partial: true} : {value: list(dana, arif), lines: 30}));
  assert.deepEqual(r.result.people.map(p => p.name), ['Dana Lim', 'Arif Rahman']);
});

test('a name today\'s reader gives twice over while the page fills: the second way is waited for a little longer', async () => {
  const twice = person('dana-lim', 'Dana Lim Dana Lim'), dana = person('dana-lim', 'Dana Lim');
  const late = await asked(people, () => list(twice), (tab, a, n) => (n < 4 ? {refused: 'its results do not say who they are for sure'} : {value: list(dana), lines: 30}));
  assert.deepEqual(late.result.people.map(p => p.name), ['Dana Lim']);
});

test('a person\'s name: another than today\'s reader gives, of one the address has nothing of, and neither is taken', async () => {
  const {differ} = browser({fast: true}).context.hyplugSecondWay, me = {url: `${P}dana-lim`};
  assert.equal(differ('profile', {name: 'Farah Aziz'}, {name: 'Dana Lim'}, me), 'whose');
  assert.equal(differ('profile', {name: 'Dana Lim'}, {name: 'Farah Aziz'}, me), 'words', 'today\'s has the address\'s words');
  assert.equal(differ('profile', {name: 'Dana Lim'}, {name: 'dana  lim'}, me), '');
  assert.equal(differ('company_people', {company_id: '1001', company_name: NAME}, {company_id: '3003', company_name: NAME}, {}), 'whose');
  assert.equal(differ('employment', {joined: '2019-05', left: '', current: true}, {joined: '2018-01', left: '', current: true}, {}), 'words', 'a date is no one\'s identity');
  const contact = {action: 'profile', args: {operation_id: op, url: `${P}dana-lim`}};
  const r = await asked(contact, () => ({name: 'Farah Aziz'}), {value: {name: 'Dana Lim', text: 'x'}, lines: 30});
  assert.match(r.error, /gave different answers, so neither was taken/);
  // The page's own links are another person's: neither, but for an address by LinkedIn's number for a member, which they never use.
  const two = {refused: 'the address and the page\'s own links name two people', disagree: true};
  assert.match((await asked(contact, () => ({name: 'Farah Aziz'}), two)).error, /gave different answers, so neither was taken/);
  const code = await asked({action: 'profile', args: {operation_id: op, url: `${P}ACoAABc1d2EfGh`}}, n => (n ? {roles: []} : {name: 'Dana Lim'}), (tab, asked_, n) => (n ? {refused: 'x'} : two));
  assert.equal(code.result?.name, 'Dana Lim', code.error);
});

test('a role held now that neither way reads for sure: never told as none', async () => {
  const contact = {action: 'profile', args: {operation_id: op, url: `${P}dana-lim`}};
  const page = (tab, args) => (args.length === 1 ? {name: 'Dana Lim'} : []);
  const read = second => { const b = browser({fast: true, sample, second, page}); return settle(20).then(() => b.send(contact)).then(plain); };
  assert.deepEqual((await read({refused: 'a role\'s company is not settled', current: true})).result, {url: `${P}dana-lim`, name: 'Dana Lim', roles: [], roles_unread: true});
  assert.equal((await read({value: {roles: [], unread: true}, lines: 30})).result.roles_unread, true, 'now at a company with no page of its own');
  assert.deepEqual((await read({refused: 'no Experience on the page'})).result, {url: `${P}dana-lim`, name: 'Dana Lim', roles: []});
});

test('today\'s answer with something around it, or not right, gives way to the second\'s', async () => {
  const twice = await asked(number, () => ({company_id: '1001', company_name: `${NAME} ${NAME}`}), said('1001'));
  assert.equal(twice.result.company_name, NAME);
  assert.equal(twice.reads.company_people.rescued, 1);
  const facts = {industry: 'Wholesale', size: '', website: '', headquarters: '', about: ''};
  const head = await asked(about, () => ({name: 'Overview', ...facts}), {value: {name: NAME, ...facts}, lines: 30});
  assert.equal(head.result.name, NAME);
});

test('LinkedIn\'s filter bar offers the company and has not chosen it: the second way is not asked', async () => {
  const r = await asked(people, () => ({loading: true, wait_stage: 'company_filter', shown: [], said: ['northwind trading'], bar: true}), {value: {people: [], empty: true}, lines: 9});
  assert.match(r.error, /did not show the company filter/);
  assert.equal(r.looks, 0);
});

test('a job search today\'s reader cannot read: the jobs drawn, and no next page', async () => {
  const OP = 'a'.repeat(32), job = {url: 'https://www.linkedin.com/jobs/view/4011111111', role: 'Finance Manager', company: 'Contoh Logistik', location: 'Penang', description: 'x'};
  const b = browser({fast: true, page: (tab, [method]) => (method === 'jobSearchContext' ? {value: {location: 'Malaysia'}} : {failed: 'layout'}),
    second: {value: {jobs: [job], page: 1, signature: job.url, hasNext: true, atBottom: false, empty: false}, lines: 20}});
  const begun = plain(await b.send({action: 'jobSearchBegin', args: {operation_id: OP, query: 'finance', location: 'Malaysia', max_pages: 2}}));
  const got = plain(await b.send({action: 'jobSearchRead', args: {operation_id: OP, tab_id: begun.result.tab_id, method: 'readJobSearch'}}));
  assert.deepEqual([got.result.jobs.map(j => j.role), got.result.has_next, got.result.at_bottom], [['Finance Manager'], false, true]);
  assert.equal(plain(b.context.hyplugPageLocations.counts()).reads.job_search.rescued, 1);
});

test('whose answer: lists by their links, dates and places as the two say them', async () => {
  const {weigh} = browser().context.hyplugSecondWay, P = 'https://www.linkedin.com/in/', w = (...a) => plain(weigh(...a));
  const dana = {url: `${P}dana-lim`, name: 'Dana Lim', title: 'HR Manager', location: 'Klang'}, cara = {url: `${P}cara-tan`, name: 'Cara Tan', title: 'HR Lead', location: ''};
  const list = (...x) => ({people: x, signature: 's', hasNext: true, empty: false});
  assert.equal(w('people_search', list(dana), list(dana)).by, 'today');
  assert.deepEqual(w('people_search', list({...dana, name: 'Dana Lim View Dana Lim’s profile'}, cara), list(dana)), {by: 'second', value: list(dana)}, 'a hidden line in a name, and someone suggested');
  assert.deepEqual(w('people_search', list(dana, cara), {...list(dana), unread: [cara.url]}).by, 'today', 'one the second way did not settle stays');
  assert.equal(w('people_search', {...list(dana), hasNext: false}, list(dana)).value.hasNext, true, 'a next page only the second way sees');
  const at = (joined, left = '') => ({joined, left, current: !left});
  assert.equal(w('employment', at('2019-05'), at('2019-05')).by, 'today');
  assert.equal(w('employment', at('2023-01'), at('2019-05')).by, 'neither');
  assert.equal(w('employment', {absent: true}, at('2019-05')).by, 'second');
  assert.equal(w('employment', at('2019-05'), {absent: true}).by, 'neither');
  const ad = {url: 'https://www.linkedin.com/jobs/view/1', role: 'Finance Manager', company: 'Contoh Logistik', company_url: '', location: 'Penang'};
  assert.equal(w('job_ad', ad, {...ad, role: 'Office Lead'}).by, 'neither');
});

test('through the worker, on pages redrawn so that today\'s reader fails: read, and told as rescued', async () => {
  const pages = [['company_people', 'headings plain', 'older'], ['company_about', 'landmarks gone', 'older'], ['people_search', 'the whole card a link', 'older'], ['company_search', 'only the picture a link', 'older'], ['employment', 'headings plain', 'older'], ['job_ad', 'classes hashed', 'older']];
  for (const [read, redesign, base] of pages) {
    const all = READS[read].filter(m => !m.truth.canRefuse && !m.truth.absent);
    let p, got;
    for (const model of all) { p = page(model, base, [redesign]); got = await throughWorker(p); if (Object.values(got.told.reads)[0]?.rescued) break; }
    assert.equal(score(p, got).score, 'right', `${read}: ${JSON.stringify(got)}`);
    assert.equal(Object.values(got.told.reads)[0].rescued, 1, `${read}/${redesign}: ${JSON.stringify(got.told.reads)}`);
  }
});
