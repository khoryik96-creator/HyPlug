// Find on LinkedIn (jobsearch.js, 1.17.0), CV Studio's bound job search run
// (its test_linkedin_job_search.js), in a fake browser: the companion opens
// one new search in a background tab (or uses one the recruiter has open),
// reads only that tab, stops when the search changes, a sign-in shows or
// Stop is pressed, keeps to the pages and scrolls asked for (a restarted
// worker too), and never lets a page's own words out in an error.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import vm from 'node:vm';

import {app, browser, plain} from './browser.mjs';
import {settle} from './page.mjs';

const OP = 'a'.repeat(32);
const SEARCH = 'https://www.linkedin.com/jobs/search/?keywords=finance+manager&location=Malaysia';
const job = (id, extra = {}) => ({url: 'https://www.linkedin.com/jobs/view/' + id, role: 'Finance Manager', company: 'Maju Foods Bhd',
  company_url: 'https://www.linkedin.com/company/maju-foods/', location: 'Kuala Lumpur, Malaysia', date_posted: '2026-12-01',
  date_posted_estimate: '', description: 'Finance Manager Maju Foods Bhd Kuala Lumpur', description_truncated: true, ...extra});

/** A companion whose LinkedIn pages answer as the reader would; what each read asked for is kept. */
function companion({location = 'Malaysia', rows = [job('4011111111')], session, pageFails = false, card = false} = {}) {
  const asked = [];
  const b = browser({fast: true, session, page: (tab, args) => {
    const [method, values] = args;
    asked.push({tab: tab.id, method});
    if (pageFails) throw Error('PRIVATE page text: Ana Lim, ana@example.test');
    if (method === 'jobSearchContext') return {value: {location}};
    if (method === 'readJobSearch') return {value: {url: tab.url, jobs: rows, page: 1, signature: rows.map(r => r.url).join('|'), hasNext: true, atBottom: false, empty: false, loading: false}};
    if (method === 'scrollJobSearch' || method === 'nextJobSearch') return {value: values[0] === rows.map(r => r.url).join('|')};
    if (typeof method === 'string' && method.startsWith('https://')) {
      return {value: card ? {...job('4011111111'), from_card: true} : job('4011111111', {description: 'About the job\n\nLead the month-end close.'})};
    }
    return {failed: 'layout'};
  }});
  const send = (action, args = {}) => b.send({action, args}).then(plain);
  const begin = (args = {}) => send('jobSearchBegin', {operation_id: OP, query: 'finance manager', location: 'Malaysia', max_pages: 2, ...args});
  const read = (tab, method = 'readJobSearch', signature) => send('jobSearchRead', {operation_id: OP, tab_id: tab, method, ...(signature ? {signature} : {})});
  return {b, send, begin, read, asked};
}

test('opens one new LinkedIn job search in a background tab of HyPlug\'s window, and reads only it', async () => {
  const c = companion();
  c.b.tabs.set(2, {id: 2, url: SEARCH, status: 'complete', active: false, windowId: 7, groupId: -1, title: 'finance manager Jobs'}); // the recruiter's own
  const begun = await c.begin({company_id: '1035'});
  const tab = begun.result.tab_id;
  const opened = c.b.tabs.get(tab);
  assert.equal(opened.active, false, 'in the background');
  assert.equal(opened.windowId, 7);
  const url = new URL(opened.url);
  assert.equal(url.origin + url.pathname, 'https://www.linkedin.com/jobs/search/');
  assert.deepEqual(Object.fromEntries(url.searchParams), {keywords: 'finance manager', f_C: '1035', location: 'Malaysia'});
  assert.equal(c.b.tabs.size, 3, 'one tab opened');
  assert.equal(c.b.tabs.get(2).url, SEARCH, "the recruiter's tabs are never navigated");

  const first = (await c.read(tab)).result;
  assert.deepEqual(first.jobs, [{url: 'https://www.linkedin.com/jobs/view/4011111111', company: 'Maju Foods Bhd', company_url: 'https://www.linkedin.com/company/maju-foods/',
    role: 'Finance Manager', location: 'Kuala Lumpur, Malaysia', date_posted: '2026-12-01', date_posted_estimate: '', summary: 'Finance Manager Maju Foods Bhd Kuala Lumpur'}]);
  assert.equal(first.has_next, true);
  assert.ok(c.asked.some(a => a.method === 'jobSearchContext'), 'the location LinkedIn shows was checked first');
  assert.match((await c.read(2)).error, /does not read this/, 'another tab is not read');
  assert.match((await c.send('jobSearchRead', {operation_id: OP, tab_id: tab, method: 'readProfile'})).error, /does not read this/);
  assert.equal((await c.send('status')).result.busy, true, 'one read at a time');
  assert.match((await c.send('companyId', {operation_id: 'b'.repeat(32), company_url: 'https://www.linkedin.com/company/maju-foods/'})).error, /busy/);
  assert.equal((await c.begin()).result.tab_id, tab, 'asked again: the same run and tab, no new tab');
  assert.equal(c.b.tabs.size, 3);

  assert.equal((await c.send('jobSearchEnd', {operation_id: OP})).result, true);
  assert.equal((await c.send('status')).result.busy, false);
  assert.ok(c.b.tabs.has(tab), 'the search stays open for the recruiter, as in CV Studio');
  assert.match((await c.read(tab)).error, /has ended/);
});

test('only the rows read as jobs come back: an odd address, no company or no title is left out', async () => {
  const c = companion({rows: [job('4011111111'), job('4022222222', {url: 'https://evil.test/jobs/view/4022222222'}), job('4033333333', {company: ''}),
    job('4044444444', {role: ' '}), job('4055555555', {company_url: 'https://www.linkedin.com/in/someone', description: 'x'.repeat(5000)})]});
  const tab = (await c.begin()).result.tab_id;
  const {jobs} = (await c.read(tab)).result;
  assert.deepEqual(jobs.map(j => j.url.slice(-10)), ['4011111111', '4055555555']);
  assert.equal(jobs[1].company_url, undefined, 'not a company page: none');
  assert.equal(jobs[1].summary.length, 2000, 'the summary is cut');
});

test('pages and scrolls stay within what was asked, after a worker restart too', async () => {
  const c = companion();
  const tab = (await c.begin({max_pages: 2})).result.tab_id;
  const sig = (await c.read(tab)).result.signature;
  assert.equal((await c.read(tab, 'nextJobSearch', sig)).result, true, 'page 2');
  assert.match((await c.read(tab, 'nextJobSearch', sig)).error, /All the pages asked for were read/);
  for (let i = 0; i < 15; i++) assert.equal((await c.read(tab, 'scrollJobSearch', sig)).result, true);
  const restarted = companion({session: c.b.store.session});
  restarted.b.tabs.set(tab, {...c.b.tabs.get(tab)});
  assert.equal((await restarted.send('status')).result.busy, true, 'still the one read');
  assert.equal((await restarted.read(tab, 'scrollJobSearch', sig)).result, true, 'the 16th scroll (2 pages × 8)');
  assert.match((await restarted.read(tab, 'scrollJobSearch', sig)).error, /scrolled as far as allowed/);
  assert.match((await restarted.read(tab, 'nextJobSearch', sig)).error, /All the pages/, 'a restart never resets the pages');
  assert.equal(restarted.b.tabs.size, 2, 'and opens nothing');
});

test('a search whose keywords or filters change stops; LinkedIn\'s tracking and paging do not', async () => {
  const c = companion();
  const tab = (await c.begin()).result.tab_id;
  c.b.tabs.get(tab).url = 'https://www.linkedin.com/jobs/search-results/?keywords=finance%20manager&location=Malaysia&geoId=106808692&sortBy=R&currentJobId=4011111111&refId=x';
  assert.ok((await c.read(tab)).result.jobs, 'LinkedIn filled in its place and sort as it loaded: pinned');
  c.b.tabs.get(tab).url += '&start=25&trackingId=abc';
  assert.ok((await c.read(tab)).result.jobs, 'the next page and tracking are the same search');
  c.b.tabs.get(tab).url = c.b.tabs.get(tab).url.replace('sortBy=R', 'sortBy=DD');
  assert.match((await c.read(tab)).error, /search changed \(sortBy\)/);
  assert.equal((await c.send('status')).result.busy, false, 'the run ended');
  assert.match((await c.read(tab)).error, /has ended/);
});

test("LinkedIn loading more cards before a scroll or a page is read again, not a changed search; it costs no scroll or page", async () => {
  const sig = job('4011111111').url;
  let grown = 0;
  const b = browser({fast: true, page: (tab, args, func) => {
    const [method] = args;
    if (method === 'jobSearchContext') return {value: {location: 'Malaysia'}};
    if (method === 'readJobSearch') return {value: {url: tab.url, jobs: [job('4011111111')], page: 1, signature: sig, hasNext: true, atBottom: false, empty: false, loading: false}};
    // The real script, against a reader whose list grew since HyPlug's read (reader.js's own words).
    b.context.SourcerReader = {[method]: () => { if (grown++ < 2) throw Error(method === 'nextJobSearch' ? 'The job search changed before paging.' : 'The job search changed before scrolling.'); return true; }};
    try { return func(...args); } finally { delete b.context.SourcerReader; }
  }});
  const send = (action, args = {}) => b.send({action, args}).then(plain);
  const tab = (await send('jobSearchBegin', {operation_id: OP, query: 'sap mANAGER', location: 'Malaysia', max_pages: 2})).result.tab_id;
  const read = (method, signature) => send('jobSearchRead', {operation_id: OP, tab_id: tab, method, ...(signature ? {signature} : {})});
  assert.ok((await read('readJobSearch')).result.jobs);
  assert.deepEqual((await read('scrollJobSearch', sig)).result, {refresh: true});
  assert.equal((await send('status')).result.busy, true, 'the run goes on');
  assert.deepEqual((await read('nextJobSearch', sig)).result, {refresh: true});
  assert.equal((await read('nextJobSearch', sig)).result, true, 'page 2: the refresh did not use it up');
  for (let i = 0; i < 16; i++) assert.equal((await read('scrollJobSearch', sig)).result, true, 'all 16 scrolls still there');
  assert.match((await read('scrollJobSearch', sig)).error, /scrolled as far as allowed/);
});

test("LinkedIn tidying the address as the search opens is the same search: keywords in its own case and spacing, its place code added later", async () => {
  const c = companion();
  const tab = (await c.begin({query: 'sap mANAGER'})).result.tab_id;
  c.b.tabs.get(tab).url = 'https://www.linkedin.com/jobs/search/?keywords=SAP%20Manager&location=Malaysia&origin=JOB_SEARCH_PAGE_SEARCH_BUTTON';
  assert.ok((await c.read(tab)).result.jobs, 'opened as "SAP Manager": the words typed are all there');
  c.b.tabs.get(tab).url = 'https://www.linkedin.com/jobs/search/?keywords=sap%20manager&location=Malaysia&geoId=106808692&distance=25&currentJobId=4011111111';
  assert.ok((await c.read(tab)).result.jobs, 'its place code and distance filled in later, keywords lower-cased');
  c.b.tabs.get(tab).url = 'https://www.linkedin.com/jobs/search/?keywords=sap%20consultant&location=Malaysia&geoId=106808692';
  const error = (await c.read(tab)).error;
  assert.match(error, /search changed \(keywords\)/, 'other keywords are another search, and it says which setting changed');
  assert.doesNotMatch(error, /consultant/, 'never the values');
});

test('a new search whose keywords LinkedIn changed as it opened is refused before any read', async () => {
  const c = companion();
  const tab = (await c.begin()).result.tab_id;
  c.b.tabs.get(tab).url = 'https://www.linkedin.com/jobs/search/?keywords=accountant&location=Malaysia';
  assert.match((await c.read(tab)).error, /search changed/);
  assert.equal(c.asked.filter(a => a.method === 'readJobSearch').length, 0);
});

test('LinkedIn showing another place is said, and nothing is read; no place shown yet is waited for', async () => {
  const wrong = companion({location: 'Singapore'});
  const tab = (await wrong.begin()).result.tab_id;
  assert.match((await wrong.read(tab)).error, /showing jobs in Singapore, not Malaysia/);
  assert.equal(wrong.asked.filter(a => a.method === 'readJobSearch').length, 0);
  const slow = companion({location: ''});
  assert.deepEqual((await slow.read((await slow.begin()).result.tab_id)).result, {loading: true});
});

test('a sign-in or check page stops the run; a closed tab too', async () => {
  const c = companion();
  const tab = (await c.begin()).result.tab_id;
  c.b.tabs.get(tab).url = 'https://www.linkedin.com/checkpoint/challenge/abc';
  assert.match((await c.read(tab)).error, /sign in or pass a check/);
  const d = companion();
  const t2 = (await d.begin()).result.tab_id;
  await d.b.context.chrome.tabs.remove(t2);
  assert.match((await d.read(t2)).error, /tab was closed|has ended/);
  assert.equal((await d.send('status')).result.busy, false);
});

test("Stop in HyPlug ends the run at its next read; a page's own words never come out in an error", async () => {
  const c = companion();
  const tab = (await c.begin()).result.tab_id;
  await c.send('cancel', {operation_id: OP});
  assert.match((await c.read(tab)).error, /was stopped/);
  assert.equal((await c.send('status')).result.busy, false);
  const broken = companion({pageFails: true});
  const t = (await broken.begin({use_open: true, source_tab_id: (broken.b.tabs.set(5, {id: 5, url: SEARCH, status: 'complete', windowId: 7, groupId: -1}), 5)})).result.tab_id;
  const error = (await broken.read(t)).error;
  assert.match(error, /could not be read/);
  assert.doesNotMatch(error, /PRIVATE|Ana Lim/);
});

test('Use a search already open: lists only LinkedIn job searches, binds to the one chosen without opening or moving any tab', async () => {
  const c = companion();
  c.b.tabs.set(5, {id: 5, url: SEARCH + '&currentJobId=4011111111', title: 'finance manager Jobs in Malaysia | LinkedIn', status: 'complete', windowId: 9, groupId: -1});
  c.b.tabs.set(6, {id: 6, url: 'https://www.linkedin.com/feed/', title: 'Feed', status: 'complete', windowId: 9, groupId: -1});
  c.b.tabs.set(8, {id: 8, url: 'https://www.linkedin.com/jobs/view/4011111111/', title: 'Finance Manager', status: 'complete', windowId: 9, groupId: -1});
  assert.deepEqual((await c.send('jobSearchTabs')).result, [{id: 5, title: 'finance manager Jobs in Malaysia | LinkedIn', search: 'finance manager', location: 'Malaysia'}]);
  assert.equal((await c.begin({use_open: true, source_tab_id: 5})).result.tab_id, 5);
  assert.equal(c.b.tabs.size, 4, 'nothing opened');
  assert.ok((await c.read(5)).result.jobs.length);
  assert.ok(!c.asked.some(a => a.method === 'jobSearchContext'), 'its place is as the recruiter set it');
  c.b.tabs.get(5).url = 'https://www.linkedin.com/jobs/search/?keywords=tax';
  assert.match((await c.read(5)).error, /search changed/);
});

test('what is not a search is refused before any tab is opened', async () => {
  const c = companion();
  c.b.tabs.set(6, {id: 6, url: 'https://www.linkedin.com/feed/', status: 'complete', windowId: 7, groupId: -1});
  for (const args of [{max_pages: 0}, {max_pages: 16}, {query: ''}, {query: 'x'.repeat(241)}, {query: 'line\nbreak'}, {company_id: 'maju'},
    {use_open: true, source_tab_id: 6}, {use_open: true, source_tab_id: 99}, {operation_id: 'nope'}]) {
    assert.ok((await c.begin(args)).error, JSON.stringify(args));
  }
  assert.equal(c.b.tabs.size, 2, 'no tab opened');
  assert.equal((await c.send('status')).result.busy, false);
  assert.ok((await c.begin({query: '', company_id: '1035'})).result.tab_id, "a company's jobs need no keywords");
});

test('Read ad on a lead reads the ad open in a tab, in place; none open is said', async () => {
  const c = companion();
  assert.match((await c.send('jobAdRead', {url: 'https://www.linkedin.com/jobs/view/4011111111'})).error, /Open the ad on LinkedIn/);
  c.b.tabs.set(8, {id: 8, url: SEARCH + '&currentJobId=4011111111', status: 'complete', windowId: 9, groupId: -1});
  const read = (await c.send('jobAdRead', {url: 'https://www.linkedin.com/jobs/view/4011111111'})).result;
  assert.equal(read.description, 'About the job\n\nLead the month-end close.');
  assert.equal(read.role, 'Finance Manager');
  assert.equal(c.b.tabs.get(8).url, SEARCH + '&currentJobId=4011111111', 'not moved');
  assert.equal(c.b.tabs.size, 2, 'nothing opened');
  assert.match((await c.send('jobAdRead', {url: 'https://www.linkedin.com/jobs/view/4011111111/?x=1'})).error, /not a LinkedIn job ad/);
});

test('only the connected HyPlug may start a search', async () => {
  const c = companion();
  const r = plain(await c.b.send({action: 'jobSearchBegin', args: {operation_id: OP, query: 'x', location: '', max_pages: 1}}, 'https://evil.test'));
  assert.match(r.error, /Connect this HyPlug/);
  assert.equal(c.b.tabs.size, 1);
  assert.equal(app, 'https://ats.agency.test');
});

/** The companion's clock moved on by ms (its own Date, in its realm). */
function later(c, ms) {
  const clock = vm.runInContext('Date', c.b.context);
  const now = clock.now();
  clock.now = () => now + ms;
}

test('a run HyPlug left (its page reloaded or closed mid-run, so no end came) never keeps the companion busy', async () => {
  const c = companion();
  const tab = (await c.begin()).result.tab_id;
  assert.ok((await c.read(tab)).result.jobs);
  c.b.tabs.set(8, {id: 8, url: SEARCH + '&currentJobId=4011111111', status: 'complete', windowId: 9, groupId: -1});
  assert.match((await c.send('jobAdRead', {url: 'https://www.linkedin.com/jobs/view/4011111111'})).error, /busy/, 'while HyPlug still reads');
  later(c, 60000);
  assert.equal((await c.send('status')).result.busy, true, 'a minute without a read can be a hidden tab slowed by Chrome');
  later(c, 91000); // HyPlug reloaded: nothing reads any more
  assert.equal((await c.send('jobAdRead', {url: 'https://www.linkedin.com/jobs/view/4011111111'})).result.role, 'Finance Manager', 'Read ad works again');
  assert.equal((await c.send('status')).result.busy, false);
  const again = await c.send('jobSearchBegin', {operation_id: 'c'.repeat(32), query: 'tax', location: '', max_pages: 1});
  assert.ok(again.result.tab_id, 'a new search can start');
  assert.ok(c.b.tabs.has(tab), 'the old search stays open for the recruiter');

  const closed = companion();
  await closed.begin();
  await closed.b.context.chrome.tabs.remove(1); // the HyPlug tab that drove it
  await new Promise(r => { setTimeout(r, 0); });
  assert.equal((await closed.send('status')).result.busy, false, 'its HyPlug tab closed: the run ended');
});

test('a place LinkedIn spells out in full is the place typed; another place is not', async () => {
  const c = companion({location: 'Kuala Lumpur, Federal Territory of Kuala Lumpur, Malaysia'});
  const tab = (await c.begin({location: 'Kuala Lumpur'})).result.tab_id;
  assert.ok((await c.read(tab)).result.jobs, 'read');
  const other = companion({location: 'Kuala Lumpur Sentral, Malaysia'});
  assert.match((await other.read((await other.begin({location: 'Kuala Lumpur'})).result.tab_id)).error, /showing jobs in Kuala Lumpur Sentral/);
});

test("Read ad on a search whose ad has not drawn beside it keeps no text: the card's summary is never the ad", async () => {
  const c = companion({card: true});
  c.b.tabs.set(8, {id: 8, url: SEARCH + '&currentJobId=4011111111', status: 'complete', windowId: 9, groupId: -1});
  const read = (await c.send('jobAdRead', {url: 'https://www.linkedin.com/jobs/view/4011111111'})).result;
  assert.equal(read.role, 'Finance Manager');
  assert.equal(read.description, '', 'not "Finance Manager Maju Foods Bhd Kuala Lumpur"');
  assert.equal(c.asked.length, 24, 'it waited for the ad to draw (24 looks)');
});

// ---- 1.26.0: how a job search's reads count for HyPlug.
const FIX = 'cfx_01jf8z3k4m5n6p7q8r9s0t1v2w';
/** A companion whose search list answers loading while shown(), else its jobs; heal: HyPlug's heal block, if any. */
function counted({loading = () => false, rows = [job('4011111111')], card = false, heal, took, own = null} = {}) { // own: what the companion's own places read
  const b = browser({fast: true, took, sample: {v: 1, nodes: [{tag: 'main', depth: 0}], keys: ['jobs.list'], cut: false},
    hyplug: (tabId, ask) => (ask.step === 'pageLocations' ? {version: 1, find: {}, off: [], ...(heal ? {heal: {v: 1, fileVersion: 1, fixed: [], baseline: [], ...heal}} : {})} : undefined),
    page: (tab, args) => {
      const [method] = args;
      if (method === 'jobSearchContext') return {value: {location: 'Malaysia'}};
      const alone = b.calls.builtin.length > 0; // told to use the companion's own places only
      if (alone && own && method === 'readJobSearch') return own();
      if (alone && own && String(method).startsWith('https://')) return own();
      if (method === 'readJobSearch') {
        return {value: loading() ? {url: tab.url, jobs: [], page: 1, signature: '', hasNext: false, atBottom: false, empty: false, loading: true}
          : {url: tab.url, jobs: rows, page: 1, signature: rows.map(r => r.url).join('|'), hasNext: true, atBottom: false, empty: false, loading: false}};
      }
      if (typeof method === 'string' && method.startsWith('https://')) return {value: card ? {...job('4011111111'), from_card: true} : job('4011111111', {description: 'About the job\n\nLead the close.'})};
      return {failed: 'layout'};
    }});
  const send = (action, args = {}) => b.send({action, args}).then(plain);
  const counts = () => plain(b.context.hyplugPageLocations.counts().reads);
  return {b, send, counts};
}

test('a list LinkedIn still shows as loading when its run ends counts as one failed read, with its sample; one that then drew counts as worked', async () => {
  let wait = true;
  const c = counted({loading: () => wait});
  const tab = (await c.send('jobSearchBegin', {operation_id: OP, query: 'finance manager', location: 'Malaysia', max_pages: 2})).result.tab_id;
  assert.equal((await c.send('jobSearchRead', {operation_id: OP, tab_id: tab, method: 'readJobSearch'})).result.loading, true);
  await settle(10);
  const shown = {worked: 0, failed: 0};
  assert.deepEqual(c.counts(), {}, "the search's own steps (its place shown...) are no reads of its list");
  assert.equal((await c.send('jobSearchRead', {operation_id: OP, tab_id: tab, method: 'readJobSearch'})).result.loading, true);
  assert.equal((await c.send('jobSearchRead', {operation_id: OP, tab_id: tab, method: 'readJobSearch'})).result.loading, true);
  await settle(10);
  assert.deepEqual(c.counts().job_search || {worked: 0, failed: 0}, shown, 'loading on its own is no read yet, worked or failed');
  await c.send('jobSearchEnd', {operation_id: OP});
  assert.deepEqual(c.counts().job_search, {worked: shown.worked, failed: 1}, 'still loading at the end: one failed read');
  assert.equal(c.b.calls.sampled.length, 1);

  const drew = counted({loading: () => wait});
  const t2 = (await drew.send('jobSearchBegin', {operation_id: OP, query: 'finance manager', location: 'Malaysia', max_pages: 2})).result.tab_id;
  await drew.send('jobSearchRead', {operation_id: OP, tab_id: t2, method: 'readJobSearch'});
  await settle(10);
  wait = false;
  assert.equal((await drew.send('jobSearchRead', {operation_id: OP, tab_id: t2, method: 'readJobSearch'})).result.jobs.length, 1);
  await drew.send('jobSearchEnd', {operation_id: OP});
  assert.deepEqual(drew.counts().job_search, {worked: 1, failed: 0});
  assert.equal(drew.b.calls.sampled.length, 0);
});

const USED = {fixes: {[FIX]: 'used'}, rescued: false, served: true};
const wrongList = own => {
  let c = null;
  c = counted({rows: [job('4011111111', {role: 'About the job'})], own, heal: {}, took: () => (c.b.calls.builtin.length ? {fixes: {}} : USED)});
  return c;
};
const startRead = async c => {
  await settle(20);
  const tab = (await c.send('jobSearchBegin', {operation_id: OP, query: 'finance manager', location: 'Malaysia', max_pages: 2})).result.tab_id;
  return c.send('jobSearchRead', {operation_id: OP, tab_id: tab, method: 'readJobSearch'});
};

test('a list a fix made wrong (a job titled "About the job") is read again with the companion\'s own places: its jobs come back', async () => {
  const c = wrongList(() => ({value: {url: SEARCH, jobs: [job('4011111111')], page: 1, signature: 'x', hasNext: false, atBottom: false, empty: false, loading: false}}));
  assert.deepEqual((await startRead(c)).result.jobs.map(j => j.role), [job('4011111111').role]);
  assert.equal(c.b.calls.builtin.length, 1);
  assert.equal(c.counts().job_search.failed, 0);
  assert.deepEqual(plain(c.b.context.hyplugPageLocations.healCounts().fixes), {[FIX]: {reads: {job_search: {worked: 0, failed: 0, fellBack: 1}}}});
  assert.ok(c.b.context.hyplugHeal.local().suspended[FIX] > Date.now(), 'the fix is left out here for a day');
});

test('a list wrong with a fix, and broken with the companion\'s own too, gives nothing and counts failed, with its sample', async () => {
  const c = wrongList(() => ({failed: 'layout'}));
  assert.match((await startRead(c)).error, /could not/);
  assert.equal(c.counts().job_search.failed, 1);
  assert.equal(c.b.calls.sampled.length, 1, 'with its sample');
  assert.deepEqual(plain(c.b.context.hyplugPageLocations.healCounts().fixes), {[FIX]: {reads: {job_search: {worked: 0, failed: 1, fellBack: 0}}}});
});

test('an ad a fix made wrong is read again with the companion\'s own places, its text too', async () => {
  let c = null;
  c = counted({card: true, heal: {}, took: () => (c.b.calls.builtin.length ? {fixes: {}} : USED), own: () => ({value: job('4011111111', {description: 'About the job\n\nLead the close.'})})});
  await settle(20);
  c.b.tabs.set(8, {id: 8, url: SEARCH + '&currentJobId=4011111111', status: 'complete', windowId: 9, groupId: -1});
  const got = (await c.send('jobAdRead', {url: 'https://www.linkedin.com/jobs/view/4011111111'})).result;
  assert.equal(got.from_card, undefined, 'the ad itself, not its card');
  assert.match(got.description, /Lead the close/);
  assert.deepEqual(c.counts(), {job_ad: {worked: 1, failed: 0}});
});

test("an ad read from its card only counts as worked, and doubted, with the page's sample once a day for a HyPlug that heals", async () => {
  const c = counted({card: true, heal: {}});
  await settle(20);
  c.b.tabs.set(8, {id: 8, url: SEARCH + '&currentJobId=4011111111', status: 'complete', windowId: 9, groupId: -1});
  assert.equal((await c.send('jobAdRead', {url: 'https://www.linkedin.com/jobs/view/4011111111'})).result.from_card, true);
  assert.equal((await c.send('jobAdRead', {url: 'https://www.linkedin.com/jobs/view/4011111111'})).result.from_card, true);
  assert.deepEqual(c.counts(), {job_ad: {worked: 2, failed: 0, doubted: 2}});
  assert.equal(c.b.calls.sampled.length, 1, 'one sample a day');
  assert.deepEqual(plain(c.b.context.hyplugPageLocations.healCounts().samples).map(s => [s.read, s.kind]), [['job_ad', 'failed']]);
  // The ad was never read: a fix tried for it is not credited with the card's summary.
  const tried = counted({card: true, heal: {}, took: () => USED});
  await settle(20);
  tried.b.tabs.set(8, {id: 8, url: SEARCH + '&currentJobId=4011111111', status: 'complete', windowId: 9, groupId: -1});
  assert.equal((await tried.send('jobAdRead', {url: 'https://www.linkedin.com/jobs/view/4011111111'})).result.from_card, true);
  assert.deepEqual(plain(tried.b.context.hyplugPageLocations.healCounts().fixes), {[FIX]: {reads: {job_ad: {worked: 0, failed: 1, fellBack: 0}}}});
  const full = counted();
  full.b.tabs.set(8, {id: 8, url: SEARCH + '&currentJobId=4011111111', status: 'complete', windowId: 9, groupId: -1});
  await full.send('jobAdRead', {url: 'https://www.linkedin.com/jobs/view/4011111111'});
  assert.deepEqual(full.counts(), {job_ad: {worked: 1, failed: 0}}, 'the ad itself: worked, nothing doubted');
});
