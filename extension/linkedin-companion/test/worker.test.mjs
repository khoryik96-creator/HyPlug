// The companion's worker with a fake browser: which pages may use it, the
// reads it makes, the dates it accepts, and the tabs it opens and closes.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {app, browser, company, op, plain, profile} from './browser.mjs';

const check = {action: 'employment', args: {operation_id: op, url: profile, company_url: company, company_id: '123456'}};

test('only the connected HyPlug may use it', async () => {
  const b = browser();
  assert.match((await b.send(check, 'https://evil.test')).error, /Connect this HyPlug/);
  assert.equal((await b.send({action: 'status'})).result.version, '1.0.0');
});

test('HyPlug opens the update page beside its tab (the connected HyPlug only)', async () => {
  const b = browser();
  assert.match((await b.send({action: 'openUpdater'}, 'https://evil.test')).error, /Connect this HyPlug/);
  assert.equal((await b.send({action: 'openUpdater'})).result, true);
  const page = [...b.tabs.values()].find(t => t.url === 'chrome-extension://companion/update.html');
  assert.ok(page, 'the update page opened');
  assert.equal(page.windowId, 7);
});

test('installed from the Chrome Web Store, it never opens its own update page: Chrome updates it', async () => {
  const b = browser({fromStore: true});
  assert.match((await b.send({action: 'openUpdater'})).error, /Chrome Web Store/);
  assert.equal([...b.tabs.values()].some(t => t.url.endsWith('/update.html')), false);
});

test('reads the dates of the time at the company in a background tab, then closes it', async () => {
  let opened = null;
  const b = browser({page: tab => { opened = {url: tab.url, active: tab.active}; return {joined: '2019-04', left: '2025-08', current: false}; }});
  const reply = await b.send(check);
  const {moved_to: moved, ...dates} = reply.result;
  assert.deepEqual({...dates}, {url: profile, company_url: company, company_id: '123456', joined: '2019-04', left: '2025-08', current: false});
  assert.equal(moved.length, 0, 'no current role elsewhere shown');
  assert.deepEqual(opened, {url: profile + '/details/experience/', active: false});
  assert.equal(b.tabs.size, 1, 'its tab is closed (the HyPlug tab stays)');
});

test('like CV Studio, keeps the HyPlug tab and the tabs it opens in one "HyPlug" group', async () => {
  const seen = [];
  const b = browser({page: tab => { seen.push({group: tab.groupId, opener: tab.openerTabId, window: tab.windowId}); return {joined: '2021', left: '', current: true}; }});
  await b.send(check);
  await b.send(check);
  assert.equal(b.groups.size, 1, 'one group, reused');
  const [[id, props]] = [...b.groups];
  assert.deepEqual({...props}, {title: 'HyPlug', color: 'purple'});
  assert.equal(b.tabs.get(1).groupId, id, 'with the HyPlug tab');
  assert.deepEqual(seen, [{group: id, opener: 1, window: 7}, {group: id, opener: 1, window: 7}]);
  const plain = browser({grouping: false});
  assert.equal((await plain.send(check)).result.current, false, 'grouping is only for looks: the check still runs');
});

test('for a contact who left, also where they work now (from the same page)', async () => {
  const acme = {company_url: 'https://www.linkedin.com/company/acme-bhd/', company_name: 'Acme Bhd', title: 'Head of HR', since: '2025-09'};
  const roles = [acme, {company_url: 'https://evil.test/company/x/', company_name: 'X', title: '', since: ''}, {...acme, since: 'Sep 2025'}];
  const b = browser({page: (tab, args) => (args.length === 2 ? roles : {joined: '2019-04', left: '2025-08', current: false})});
  assert.deepEqual((await b.send(check)).result.moved_to.map(r => ({...r})), [acme], 'only well-formed roles, each with its exact company page');
  const there = browser({page: (tab, args) => (args.length === 2 ? roles : {joined: '2021', left: '', current: true})});
  assert.equal((await there.send(check)).result.moved_to, undefined, 'not asked while they still work there');
});

test('dates that make no sense are refused', async () => {
  for (const dates of [
    {joined: '2024-01', left: '2023-12', current: false}, {joined: '2024', left: '2025', current: true}, {joined: '', left: '', current: true},
    {joined: '2024', left: '', current: false}, {joined: '2024', left: '', current: 'true'}, {joined: '5 yrs', left: '', current: true},
  ]) {
    const b = browser({page: () => dates});
    assert.match((await b.send(check)).error, /could not be confirmed/, JSON.stringify(dates));
    assert.equal(b.tabs.size, 1);
  }
  const unknown = browser({page: () => ({joined: '', left: '', current: null})});
  assert.equal((await unknown.send(check)).result.current, null, 'unclear is an answer, not an error');
});

test('a sign-in page or another profile stops the read', async () => {
  const b = browser({page: () => ({failed: true})});
  assert.match((await b.send(check)).error, /sign in/);
  for (const args of [{...check.args, url: 'https://www.linkedin.com/in/ana/details'}, {...check.args, company_id: 'maju'},
    {...check.args, company_url: 'https://evil.test/company/maju/'}, {...check.args, operation_id: 'x'}]) {
    assert.ok((await browser().send({action: 'employment', args})).error);
  }
});

test('a tab the recruiter looked at is theirs: it is not closed', async () => {
  let b;
  let looked = false;
  b = browser({page: tab => {
    if (!looked) { looked = true; b.look(tab.id); return {loading: true}; }
    return {joined: '2021', left: '', current: true};
  }});
  const reply = await b.send(check);
  assert.equal(reply.result.current, true);
  assert.equal(b.tabs.size, 2, 'left open');
});

test('the reader is put in a page once, however often it is read', async () => {
  let reads = 0, injected = -1;
  let b;
  b = browser({page: tab => { injected = tab.reader; return ++reads < 4 ? {loading: true} : {joined: '2021', left: '', current: true}; }});
  assert.equal((await b.send(check)).result.current, true);
  assert.equal(injected, 1);
});

test('one read at a time, and Stop stops it', async () => {
  let b;
  b = browser({page: () => ({loading: true})});
  const first = b.send(check);
  await new Promise(r => setTimeout(r, 20));
  assert.match((await b.send(check)).error, /busy/);
  await b.send({action: 'cancel', args: {operation_id: op}});
  assert.match((await first).error, /stopped/);
  assert.equal(b.tabs.size, 1);
});

test("finds LinkedIn's number for the company on its People page", async () => {
  let url = '';
  const b = browser({page: tab => { url = tab.url; return {company_name: 'Maju', company_id: '123456'}; }});
  const reply = await b.send({action: 'companyId', args: {operation_id: 'a'.repeat(32), company_url: company}});
  assert.deepEqual({...reply.result}, {company_url: company, company_id: '123456', company_name: 'Maju'});
  assert.equal(url, company + 'people/');
});

test("Find HR reads a company's People page that LinkedIn gave options to as it loaded, then closes its tab (companion 1.23.2)", async () => {
  let b, reads = 0;
  b = browser({page: tab => {
    if (reads++ === 0) { b.navigate(tab.id, company + 'people/?viewAsMember=true#top'); return {loading: true}; }
    return {company_name: 'Maju', company_id: '123456'};
  }});
  const reply = await b.send({action: 'companyId', args: {operation_id: 'b'.repeat(32), company_url: company}});
  assert.equal(reply.error, undefined, 'not "The LinkedIn tab was changed or closed"');
  assert.equal(reply.result.company_id, '123456');
  assert.equal(b.tabs.size, 1, 'its tab closed');
});

test("Find HR follows LinkedIn to a company's People page under the company's own name, and checks that page (companion 1.23.2)", async () => {
  let b, reads = 0, checked = '';
  b = browser({page: (tab, args) => {
    if (reads++ === 0) { b.navigate(tab.id, 'https://www.linkedin.com/company/maju-logistik-sdn-bhd/people/'); return {loading: true}; }
    checked = args?.[0] ?? '';
    return {company_name: 'Maju', company_id: '123456'};
  }});
  const reply = await b.send({action: 'companyId', args: {operation_id: 'c'.repeat(32), company_url: company}});
  assert.equal(reply.result.company_id, '123456');
  assert.equal(checked, 'https://www.linkedin.com/company/maju-logistik-sdn-bhd/', 'the page as it is now');
  assert.equal(b.tabs.size, 1, 'its tab closed');
});

test("another company's page, or a person's, in a tab we opened still stops the read (companion 1.23.2)", async () => {
  let b, reads = 0;
  b = browser({page: tab => {
    if (reads++ === 0) { b.navigate(tab.id, 'https://www.linkedin.com/company/maju-logistik/jobs/'); return {loading: true}; }
    return {company_name: 'Maju', company_id: '123456'};
  }});
  const reply = await b.send({action: 'companyId', args: {operation_id: 'd'.repeat(32), company_url: company}});
  assert.match(reply.error ?? '', /changed or closed/, 'another of its pages is not the People page');
});

test("reads a company's About page for a new company, in a background tab it then closes", async () => {
  let opened = null;
  const about = {name: '  Maju Logistik Sdn Bhd ', industry: 'Truck Transportation', size: '51-200 employees', website: 'https://maju.example.my',
    headquarters: 'Shah Alam, Selangor', about: 'Trucks across the peninsula.'};
  const b = browser({page: tab => { opened = {url: tab.url, active: tab.active}; return about; }});
  const reply = await b.send({action: 'companyAbout', args: {operation_id: op, company_url: company}});
  assert.deepEqual({...reply.result}, {company_url: company, ...about, name: 'Maju Logistik Sdn Bhd'});
  assert.deepEqual(opened, {url: company + 'about/', active: false});
  assert.equal(b.tabs.size, 1, 'its tab is closed');

  const odd = browser({page: () => ({...about, website: 'javascript:alert(1)'})});
  assert.equal((await odd.send({action: 'companyAbout', args: {operation_id: op, company_url: company}})).result.website, '', 'only a web address');
  assert.match((await browser().send({action: 'companyAbout', args: {operation_id: op, company_url: profile}})).error, /LinkedIn page/);
  assert.match((await browser({page: () => ({failed: true})}).send({action: 'companyAbout', args: {operation_id: op, company_url: company}})).error,
    /sign in/, 'a sign-in page or another company stops the read');
  assert.match((await browser({page: () => ({...about, name: ''})}).send({action: 'companyAbout', args: {operation_id: op, company_url: company}})).error,
    /no name/);
  const blocked = browser({page: () => ({blocked: 'LinkedIn needs a verification check. Nothing was read.'})});
  assert.match((await blocked.send({action: 'companyAbout', args: {operation_id: op, company_url: company}})).error, /verification check/,
    'the reason it stopped, as the reader says it');
  assert.equal(blocked.tabs.size, 1, 'and its tab is closed');
});

test('Find HR reads one page of a people search at the company, filtered to a country, then closes its tab', async () => {
  let opened = '', seen = '';
  const b = browser({page: (tab, args) => {
    opened = tab.url;
    seen = JSON.stringify(args);
    return {people: [{url: 'https://www.linkedin.com/in/farah', name: ' Farah  Aziz ', title: 'Head of Talent Acquisition', location: 'Kuala Lumpur'},
      {url: 'https://evil.test/in/x', name: 'X', title: 'HR'}], hasNext: true, empty: false};
  }});
  const reply = await b.send({action: 'peoplePage', args: {operation_id: op, company_id: '123456', company_name: 'Maju Bank', geo_id: '106808692', country: 'Malaysia',
    query: '"talent acquisition" OR "recruiter"', keywords: 'talent acquisition,recruiter', page: 2}});
  assert.equal(seen, JSON.stringify(['Maju Bank', 'Malaysia', 'talent acquisition,recruiter', {company_id: '123456', geo_id: '106808692'}]),
    "the reader checks the company's and the country's numbers in the address (companion 1.24.0)");
  assert.deepEqual(JSON.parse(JSON.stringify(reply.result)), {people: [{url: 'https://www.linkedin.com/in/farah', name: 'Farah Aziz', title: 'Head of Talent Acquisition', location: 'Kuala Lumpur'}], has_next: true});
  const url = new URL(opened);
  assert.equal(url.pathname, '/search/results/people/');
  assert.equal(url.searchParams.get('currentCompany'), '["123456"]');
  assert.equal(url.searchParams.get('geoUrn'), '["106808692"]');
  assert.equal(url.searchParams.get('page'), '2');
  assert.equal(b.tabs.size, 1, 'its tab is closed');
});

test('Find HR says when LinkedIn does not show the country asked for', async () => {
  const b = browser({page: () => ({loading: true, wait_stage: 'country_filter'}), fast: true});
  const reply = await b.send({action: 'peoplePage', args: {operation_id: op, company_id: '123456', company_name: 'Maju Bank', geo_id: '106808692', country: 'Malaysia',
    query: '"HR"', keywords: 'HR', page: 1}});
  assert.match(reply.error, /location filter as Malaysia/);
});

test('Find HR says which company filter LinkedIn showed instead of the one asked for (companion 1.23.2)', async () => {
  const b = browser({page: () => ({loading: true, wait_stage: 'company_filter', shown: ['malaysia', 'ytl digital bank']}), fast: true});
  const reply = await b.send({action: 'peoplePage', args: {operation_id: op, company_id: '123456', company_name: 'Ryt Bank', geo_id: '106808692', country: 'Malaysia',
    query: '"HR"', keywords: 'HR', page: 1}});
  assert.equal(reply.error, 'LinkedIn did not show the company filter as Ryt Bank (it showed "ytl digital bank"). Check the company\'s LinkedIn page.');
});

test('Find HR says what the filter bar showed not as chosen, or that it found no filter bar (companion 1.23.3)', async () => {
  const ask = async page => (await browser({page, fast: true}).send({action: 'peoplePage', args: {operation_id: op, company_id: '123456',
    company_name: 'Ryt Bank', geo_id: '106808692', country: 'Malaysia', query: '"HR"', keywords: 'HR', page: 1}})).error;
  assert.equal(await ask(() => ({loading: true, wait_stage: 'company_filter', shown: ['malaysia'], said: ['malaysia', 'ryt bank'], bar: true})),
    'LinkedIn did not show the company filter as Ryt Bank (it showed "ryt bank", not as a chosen filter). Check the company\'s LinkedIn page.');
  assert.equal(await ask(() => ({loading: true, wait_stage: 'company_filter', shown: [], said: [], bar: false})),
    'LinkedIn did not show the company filter as Ryt Bank (the companion could not find its filter bar). Check the company\'s LinkedIn page.');
  assert.equal(await ask(() => ({loading: true, wait_stage: 'company_filter', shown: ['malaysia'], said: ['malaysia'], bar: true})),
    'LinkedIn did not show the company filter as Ryt Bank. Check the company\'s LinkedIn page.');
});

test('Find HR always answers: a read that never finishes stops at its time, says so, and frees the companion (companion 1.24.0)', async () => {
  let hang = true;
  const b = browser({page: () => (hang ? new Promise(() => {}) : {people: [], hasNext: false, empty: true})});
  b.context.hiringplugCompanion.DEADLINES.peoplePage = 40;
  const ask = {action: 'peoplePage', args: {operation_id: op, company_id: '123456', company_name: 'Northwind Trading', geo_id: '106808692', country: 'Malaysia',
    query: '"HR"', keywords: 'HR', page: 1}};
  assert.match((await b.send(ask)).error, /^LinkedIn did not answer within \d+ seconds\. Check the LinkedIn tab/);
  assert.equal((await b.send({action: 'status'})).result.busy, false, 'the companion is free for the next read');
  await new Promise(r => setTimeout(r, 10));
  assert.equal(b.tabs.size, 1, "the stuck read's tab is closed, not left open beside the next one");
  hang = false;
  assert.deepEqual(plain((await b.send(ask)).result), {people: [], has_next: false});
  b.context.hiringplugCompanion.DEADLINES.companyId = 40;
  hang = true;
  assert.match((await b.send({action: 'companyId', args: {operation_id: 'e'.repeat(32), company_url: company}})).error, /did not answer within/);
});

test("Find HR says when a company's People page links only to several pages' people together (companion 1.24.0)", async () => {
  const b = browser({page: () => ({loading: true, company_name: 'Northwind Trading', company_ids: ['111', '222', '333']}), fast: true});
  assert.equal((await b.send({action: 'companyId', args: {operation_id: 'f'.repeat(32), company_url: company}})).error,
    "LinkedIn shows this company's people together with 2 related pages, so it gave no one number for the company. Check that the LinkedIn page saved in HyPlug is the company's own.");
  const slow = browser({page: () => ({loading: true}), fast: true});
  assert.match((await slow.send({action: 'companyId', args: {operation_id: 'f'.repeat(32), company_url: company}})).error, /did not finish loading the company's People page/);
});

test("Find HR says plainly when a People page that has loaded shows no number, and stops waiting for it (companion 1.25.1)", async () => {
  let reads = 0;
  const none = browser({page: () => { reads++; return {loading: true, no_number: true}; }, fast: true});
  none.context.hiringplugCompanion.DEADLINES.noNumber = 0;
  assert.equal((await none.send({action: 'companyId', args: {operation_id: 'a'.repeat(32), company_url: company}})).error,
    "LinkedIn's People page for this company shows no link HyPlug can read the company's number from.");
  assert.equal(reads, 1, 'it stops once the page has stayed so for its time, not after its 40 reads');
  assert.equal(none.tabs.size, 1, 'its tab closed');
  reads = 0;
  const unsettled = browser({page: () => { reads++; return {loading: true, no_number: true}; }, fast: true});
  assert.equal((await unsettled.send({action: 'companyId', args: {operation_id: 'b'.repeat(32), company_url: company}})).error,
    "LinkedIn's People page for this company shows no link HyPlug can read the company's number from.", 'the same words when its reads run out first');
  assert.equal(reads, 40);
  const blocked = browser({page: () => ({failed: true}), fast: true});
  assert.match((await blocked.send({action: 'companyId', args: {operation_id: 'd'.repeat(32), company_url: company}})).error, /sign in/,
    'a sign-in wall (the reader stops) still says sign in');
});

test("Find HR never blames loading or sign-in for a People page LinkedIn changed (companion 1.25.3)", async () => {
  let reads = 0;
  const changed = browser({page: () => { reads++; return {loading: true, changed: true}; }, fast: true});
  changed.context.hiringplugCompanion.DEADLINES.noNumber = 0;
  const {error} = await changed.send({action: 'companyId', args: {operation_id: 'a'.repeat(32), company_url: company}});
  assert.match(error, /^The page loaded, but LinkedIn has changed how it shows a company's people/);
  assert.doesNotMatch(error, /signed in|did not finish loading/);
  assert.equal(reads, 1, 'it stops once the page has stayed so for its time');
});

test("Find HR waits for a People page's number drawn a while after its first cards (companion 1.25.1)", async () => {
  let reads = 0;
  const late = browser({page: () => (++reads <= 12 ? {loading: true, no_number: true} : {company_name: 'Northwind Trading', company_id: '1001'}), fast: true});
  assert.equal((await late.send({action: 'companyId', args: {operation_id: 'c'.repeat(32), company_url: company}})).result?.company_id, '1001',
    'not "shows no link" after 8 reads');
});

test("numbers that disagree are said as such, and stop the wait only on a page drawn to its members card (companion 1.25.1)", async () => {
  let reads = 0;
  const disagree = browser({page: () => { reads++; return {loading: true, conflict: true}; }, fast: true});
  disagree.context.hiringplugCompanion.DEADLINES.noNumber = 0;
  assert.match((await disagree.send({action: 'companyId', args: {operation_id: 'e'.repeat(32), company_url: company}})).error,
    /^LinkedIn's People page for this company shows more than one company number/);
  assert.equal(reads, 40, 'not stopped early while the page is still drawing');
  reads = 0;
  const drawn = browser({page: () => { reads++; return {loading: true, conflict: true, no_number: true}; }, fast: true});
  drawn.context.hiringplugCompanion.DEADLINES.noNumber = 0;
  assert.match((await drawn.send({action: 'companyId', args: {operation_id: 'f'.repeat(32), company_url: company}})).error, /more than one company number/);
  assert.equal(reads, 1);
});

test("reads a new contact's name and current roles from their profile", async () => {
  const opened = [];
  const b = browser({page: (tab, args) => {
    opened.push(tab.url);
    if (tab.url.endsWith('/details/experience/')) return [{company_url: company, company_name: 'Maju Logistik', title: 'HR Manager', since: '2023-03'}];
    return {name: ' Ana  Lim ', text: 'x'.repeat(40), publicUrl: profile};
  }});
  const reply = await b.send({action: 'profile', args: {operation_id: op, url: profile}});
  assert.deepEqual(JSON.parse(JSON.stringify(reply.result)), {url: profile, name: 'Ana Lim',
    roles: [{company_url: company, company_name: 'Maju Logistik', title: 'HR Manager', since: '2023-03'}]});
  assert.deepEqual(opened, [profile + '/', profile + '/details/experience/']);
  assert.equal(b.tabs.size, 1, 'both tabs closed');
});

test('says when their Experience shows no role at the company, instead of waiting for it', async () => {
  // Every role shown with its dates, none linked to the company's page: twice, so not a page still drawing.
  const b = browser({page: (tab, args) => (args.length === 4 ? {absent: true} : true), fast: true});
  const reply = await b.send(check);
  assert.match(reply.error, /shows no role at this company.s LinkedIn page, nor one typed in/);
  assert.equal(b.tabs.size, 1, 'its tab is closed');
});

test('names what LinkedIn never finished showing', async () => {
  for (const [wait, said] of [['dates', /dates of their role at this company/], ['section', /did not show their Experience section/], [undefined, /did not finish loading/]]) {
    const b = browser({page: (tab, args) => (args.length === 4 ? {loading: true, wait} : true), fast: true});
    assert.match((await b.send(check)).error, said);
  }
});

test('passes on the company names, and says when the role matched by name only', async () => {
  let given;
  const b = browser({page: (tab, args) => {
    if (args.length === 4) { given = args[3]; return {joined: '2017-08', left: '', current: true, by_name: true}; }
    return true;
  }, fast: true});
  const reply = await b.send({...check, args: {...check.args, company_names: ['Payments Network Malaysia', 7, 'x'.repeat(201), 'PayNet', 'A', 'B']}});
  assert.deepEqual([...given], ['Payments Network Malaysia', 'PayNet', 'A'], 'names only, up to three');
  assert.equal(reply.result.matched_by_name, true);
  assert.equal(reply.result.current, true);
  const linked = await browser({page: (tab, args) => (args.length === 4 ? {joined: '2019-04', left: '', current: true} : true), fast: true}).send(check);
  assert.equal(linked.result.matched_by_name, undefined);
});

test("finds a company's LinkedIn page from its name: up to five companies, each with its own page", async () => {
  let opened = '', given;
  const shown = [
    {url: 'https://www.linkedin.com/company/contoh-logistik/?trk=search', name: ' Contoh  Logistik Sdn Bhd ', subtitle: ' Truck Transportation •  Shah Alam '},
    {url: 'https://www.linkedin.com/company/Contoh-Logistik/life/', name: 'Contoh Logistik Sdn Bhd', subtitle: 'shown twice'},
    {url: 'https://www.linkedin.com/school/universiti-contoh/', name: 'Universiti Contoh', subtitle: 'a school, not a company'},
    {url: 'https://evil.test/company/contoh/', name: 'Contoh', subtitle: ''},
    {url: 'https://www.linkedin.com/company/contoh-freight/', name: '', subtitle: 'no name'},
    ...['a', 'b', 'c', 'd', 'e'].map(s => ({url: `https://www.linkedin.com/company/contoh-${s}`, name: `Contoh ${s.toUpperCase()}`, subtitle: 'x'.repeat(400)})),
  ];
  const b = browser({page: (tab, args) => { opened = tab.url; given = [...args]; return {companies: shown, empty: false}; }});
  const reply = await b.send({action: 'companySearch', args: {operation_id: op, name: '  Contoh   Logistik '}});
  const {companies} = JSON.parse(JSON.stringify(reply.result));
  assert.equal(companies.length, 5, 'at most five');
  assert.deepEqual(companies[0], {url: 'https://www.linkedin.com/company/contoh-logistik/', name: 'Contoh Logistik Sdn Bhd', subtitle: 'Truck Transportation • Shah Alam'});
  assert.deepEqual(companies.map(c => c.url), ['contoh-logistik', 'contoh-a', 'contoh-b', 'contoh-c', 'contoh-d'].map(s => `https://www.linkedin.com/company/${s}/`),
    'normalised, once each, only company pages with a name');
  assert.equal(companies[1].subtitle.length, 300, 'clipped');
  assert.deepEqual(given, ['Contoh Logistik']);
  const url = new URL(opened);
  assert.equal(url.origin + url.pathname, 'https://www.linkedin.com/search/results/companies/');
  assert.equal(url.searchParams.get('keywords'), 'Contoh Logistik');
  assert.equal(url.searchParams.get('origin'), 'SWITCH_SEARCH_VERTICAL');
  assert.equal(b.tabs.size, 1, 'its tab is closed');

  const odd = browser({page: () => ({companies: [], empty: true})});
  assert.deepEqual(JSON.parse(JSON.stringify((await odd.send({action: 'companySearch', args: {operation_id: op, name: 'Kedai Kopi & Co?'}})).result)), {companies: []},
    'no company found is an answer, and a name with & or ? stays one search word');
});

test('a companies search needs a name from HyPlug, and stops at a sign-in page', async () => {
  for (const name of [undefined, '', '   ', 7, 'x'.repeat(201), ['Contoh']]) {
    const b = browser();
    assert.match((await b.send({action: 'companySearch', args: {operation_id: op, name}})).error, /Start the search from HyPlug/, String(name));
    assert.equal(b.tabs.size, 1, 'no tab opened');
  }
  const signIn = browser({page: () => ({failed: true})});
  assert.match((await signIn.send({action: 'companySearch', args: {operation_id: op, name: 'Contoh Logistik'}})).error, /sign in/);
  assert.equal(signIn.tabs.size, 1, 'its tab is closed');
  const blocked = browser({page: () => ({blocked: 'LinkedIn needs a verification check. Nothing was read.'})});
  assert.match((await blocked.send({action: 'companySearch', args: {operation_id: op, name: 'Contoh Logistik'}})).error, /verification check/);
  const none = browser({page: () => ({loading: true, cards: 2}), fast: true});
  assert.match((await none.send({action: 'companySearch', args: {operation_id: op, name: 'Contoh Logistik'}})).error, /no company page for this name/);
});

test('an action the companion does not know is refused', async () => {
  const b = browser();
  assert.match((await b.send({action: 'companyWipe', args: {operation_id: op, name: 'Contoh Logistik'}})).error, /does not know this action/);
  assert.equal(b.tabs.size, 1);
});

test('a profile that never shows a name says so, after waiting for it', async () => {
  const b = browser({page: () => ({loading: true, wait_reason: 'name'}), fast: true});
  const reply = await b.send({action: 'profile', args: {operation_id: op, url: profile}});
  assert.match(reply.error, /LinkedIn showed no name on this profile/);
  assert.equal(b.tabs.size, 1, 'its tab is closed');
});

test("a company's LinkedIn page in whatever form HyPlug saved it is opened as LinkedIn names it (1.20.1)", async () => {
  const b = browser();
  const pageOf = b.context.hiringplugCompanion.companyPageOf;
  for (const [saved, page] of [
    ['https://www.linkedin.com/company/cenviro-group', 'https://www.linkedin.com/company/cenviro-group/'],
    ['my.linkedin.com/company/cenviro-group/about/?trk=public', 'https://www.linkedin.com/company/cenviro-group/'],
    ['https://www.linkedin.com/company/applecrumby%C2%AE/', 'https://www.linkedin.com/company/applecrumby%C2%AE/'],
    ['https://www.linkedin.com/company/applecrumby®', 'https://www.linkedin.com/company/applecrumby%C2%AE/'],
    ['http://linkedin.com/company/12345/people/', 'https://www.linkedin.com/company/12345/'],
    ['https://www.linkedin.com/in/someone/', ''],
    ['https://www.linkedin.com.evil.test/company/maju/', ''],
  ]) assert.equal(pageOf(saved), page, saved);
  // Asked with an untidy page, the company's number is looked for on its page, never refused.
  const r = await b.send({action: 'companyId', args: {operation_id: 'op_01jbz6w0m0k8q9x2r3s4t5v6w7', company_url: 'https://www.linkedin.com/company/cenviro-group'}});
  assert.doesNotMatch(String(r.error || ''), /Add the company's LinkedIn page in HyPlug first/);
});
