// The reader (reader.js, CV Studio's) on LinkedIn job pages laid out as
// LinkedIn draws them, with invented companies and job numbers: a jobs
// search's results (each job's address, company and its page, title, place,
// posted day or "2 days ago"), its Next button and its end, and a job ad's
// own page (its title, company, place, posted day and description), for Find
// on LinkedIn and Save this job ad (1.17.0).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';

const {JSDOM} = createRequire(new URL('../../../web/package.json', import.meta.url))('jsdom');
const source = readFileSync(new URL('../linkedinfind.js', import.meta.url), 'utf8') + '\n;\n' + readFileSync(new URL('../reader.js', import.meta.url), 'utf8');
const SEARCH = 'https://www.linkedin.com/jobs/search/?keywords=finance%20manager&location=Malaysia';

function load(html, url) {
  const dom = new JSDOM(html, {url, runScripts: 'outside-only'});
  const {window} = dom;
  window.Element.prototype.getClientRects = function () { return this.closest('[hidden]') ? [] : [{}]; }; // shown unless hidden
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {get() { return this.textContent.replace(/\s+/g, ' ').trim(); }});
  window.eval(source);
  return window.SourcerReader;
}

/** One result card as LinkedIn's jobs search lists it. */
const card = ({id, slug = 'finance-manager', role, company, companyPage, where, posted, ago, insight = ''}) => `
  <li class="jobs-search-results__list-item">
    <div class="job-card-container">
      <a class="job-card-list__title--link" href="/jobs/view/${slug}-at-x-${id}/?refId=abc&trackingId=xyz%3D%3D&trk=flagship3_search_srp_jobs">${role}</a>
      ${company ? `<div class="artdeco-entity-lockup__subtitle">${companyPage ? `<a href="${companyPage}">${company}</a>` : company}</div>` : ''}
      ${where ? `<ul><li class="job-card-container__metadata-item">${where}</li></ul>` : ''}
      ${posted ? `<time datetime="${posted}">1 week ago</time>` : ''}${ago ? `<span>${ago}</span>` : ''}${insight}
    </div>
  </li>`;

const pager = (page, last) => `
  <div class="jobs-search-pagination">
    <button class="jobs-search-pagination__indicator-button jobs-search-pagination__indicator-button--active" aria-current="page" aria-label="Page ${page}">${page}</button>
    <button class="jobs-search-pagination__button--next" aria-label="View next page" ${last ? 'disabled' : ''}>Next</button>
  </div>`;

const results = (cards, {page = 1, last = false, url = SEARCH} = {}) => load(`<main><div class="jobs-search-results-list"><ul>${cards.join('')}</ul>${pager(page, last)}</div>
  <div class="jobs-search__job-details--container"></div></main>`, url);

const plain = v => JSON.parse(JSON.stringify(v));
const ymd = days => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

test("a results page: each job's plain address, company and its page, title, place and posted day", () => {
  const reader = results([
    card({id: '4011111111', role: 'Finance Manager', company: 'Maju Foods Bhd', companyPage: 'https://www.linkedin.com/company/maju-foods/life/', where: 'Kuala Lumpur, Malaysia (Hybrid)', posted: '2026-12-02'}),
    card({id: '4022222222', role: 'Senior Finance Manager', company: 'Sinar Kapital', where: 'Penang, Malaysia', ago: 'Reposted 3 days ago'}),
  ], {page: 1});
  const read = plain(reader.readJobSearch());
  assert.equal(read.page, 1);
  assert.equal(read.hasNext, true);
  assert.equal(read.empty, false);
  assert.equal(read.loading, false);
  assert.equal(read.signature, 'https://www.linkedin.com/jobs/view/4011111111|https://www.linkedin.com/jobs/view/4022222222');
  const [first, second] = read.jobs;
  assert.equal(first.url, 'https://www.linkedin.com/jobs/view/4011111111', 'the slug and tracking are dropped');
  assert.equal(first.role, 'Finance Manager');
  assert.equal(first.company, 'Maju Foods Bhd');
  assert.equal(first.company_url, 'https://www.linkedin.com/company/maju-foods/', "the company's own page");
  assert.equal(first.location, 'Kuala Lumpur, Malaysia (Hybrid)');
  assert.equal(first.date_posted, '2026-12-02');
  assert.equal(first.date_posted_estimate, '');
  assert.match(first.description, /Finance Manager Maju Foods Bhd/, 'the visible summary');
  assert.equal(second.date_posted, '', 'no day given: none guessed');
  assert.equal(second.date_posted_estimate, ymd(3), '"Reposted 3 days ago" is three days back');
  assert.equal(second.company_url, undefined, 'no company link: none made up');
});

test('relative ages: "30+ days ago" is at least thirty days back, hours are today or yesterday, weeks are seven days', () => {
  const read = plain(results([
    card({id: '4033333333', role: 'Accountant', company: 'Contoh Logistik', ago: '30+ days ago'}),
    card({id: '4044444444', role: 'Tax Manager', company: 'Contoh Logistik', ago: '2 weeks ago · 40 applicants'}),
    card({id: '4055555555', role: 'Auditor', company: 'Contoh Logistik', ago: 'Be an early applicant'}),
  ]).readJobSearch());
  assert.equal(read.jobs[0].date_posted_estimate, ymd(30));
  assert.equal(read.jobs[1].date_posted_estimate, ymd(14));
  assert.equal(read.jobs[2].date_posted_estimate, '', 'no age shown: none guessed');
});

test('a card with no company or no title is left out, never filled in', () => {
  const read = plain(results([
    card({id: '4066666666', role: 'Finance Manager', company: ''}),
    card({id: '4077777777', role: '', company: 'Maju Foods Bhd'}),
    card({id: '4088888888', role: 'Payroll Lead', company: 'Maju Foods Bhd'}),
  ]).readJobSearch());
  assert.deepEqual(read.jobs.map(j => j.url), ['https://www.linkedin.com/jobs/view/4088888888']);
  assert.equal(read.jobs[0].location, '', 'no place shown: empty');
});

test('the last page has no Next; Next is clicked only on the page read (its signature)', () => {
  const last = results([card({id: '4099999999', role: 'CFO', company: 'Maju Foods Bhd'})], {page: 5, last: true});
  const read = plain(last.readJobSearch());
  assert.equal(read.page, 5);
  assert.equal(read.hasNext, false);
  assert.equal(last.nextJobSearch(read.signature), false, 'nothing to click');
  const more = results([card({id: '4012121212', role: 'CFO', company: 'Maju Foods Bhd'})], {page: 2});
  assert.throws(() => more.nextJobSearch('https://www.linkedin.com/jobs/view/1'), /changed before paging/, 'another page than the one read is never paged');
  assert.equal(more.nextJobSearch(more.readJobSearch().signature), true);
  assert.equal(more.scrollJobSearch(more.readJobSearch().signature), false, 'a list with nothing more to scroll');
});

test('the end of the results: "No matching jobs found" is empty, not still loading', () => {
  const reader = load(`<main><div class="jobs-search-results-list"><h2>No matching jobs found.</h2></div></main>`, SEARCH);
  const read = plain(reader.readJobSearch());
  assert.equal(read.empty, true);
  assert.equal(read.loading, false);
  assert.deepEqual(read.jobs, []);
});

test('a sign-in page, or a page that is not a jobs search, is refused (its text never read as jobs)', () => {
  const signIn = load('<main><h1>Sign in</h1></main>', 'https://www.linkedin.com/login?session_redirect=%2Fjobs%2Fsearch%2F');
  assert.throws(() => signIn.readJobSearch(), /Open a LinkedIn Jobs search/);
  const feed = load('<main></main>', 'https://www.linkedin.com/jobs/search/?keywords=x');
  assert.equal(plain(feed.readJobSearch()).loading, true, 'no results list yet: still loading');
});

const AD = 'https://www.linkedin.com/jobs/view/4011111111';
const adPage = (url, {description = '<p>About the job</p><p>Lead month-end close for our Malaysian plants.</p><ul><li>ACCA or CPA</li></ul>', company = true} = {}) => load(`
  <main><div class="jobs-details">
    <div class="job-details-jobs-unified-top-card__job-title"><h1><a href="/jobs/view/4011111111/">Finance Manager</a></h1></div>
    ${company ? '<div class="job-details-jobs-unified-top-card__company-name"><a href="https://www.linkedin.com/company/maju-foods/">Maju Foods Bhd</a></div>' : ''}
    <div class="job-details-jobs-unified-top-card__primary-description-container"><span class="tvm__text">Kuala Lumpur, Malaysia</span> · <span>Reposted 3 days ago</span></div>
    <div id="job-details">${description}</div>
  </div></main>`, url);

test("a job ad's own page: its title, company and its page, place, age and description", () => {
  const read = plain(adPage(AD + '/?trk=public').readJob(AD));
  assert.equal(read.url, AD);
  assert.equal(read.role, 'Finance Manager');
  assert.equal(read.company, 'Maju Foods Bhd');
  assert.equal(read.company_url, 'https://www.linkedin.com/company/maju-foods/');
  assert.equal(read.location, 'Kuala Lumpur, Malaysia');
  assert.equal(read.date_posted_estimate, ymd(3));
  assert.match(read.description, /Lead month-end close/);
  assert.match(read.description, /ACCA or CPA/);
});

test('the ad shown beside a search (currentJobId) is that ad; another ad than the one asked is refused', () => {
  const beside = adPage(SEARCH + '&currentJobId=4011111111');
  assert.equal(plain(beside.readJob(AD)).role, 'Finance Manager');
  assert.throws(() => beside.readJob('https://www.linkedin.com/jobs/view/4099999999'), /changed/);
  assert.throws(() => adPage(AD, {company: false}).readJob(AD), /has not loaded/, 'no company yet: still loading');
});

test("an ad picked on a results page while the pane beside it still draws is its card alone, marked so its summary is never the ad's text", () => {
  const url = SEARCH + '&currentJobId=4011111111';
  const reader = results([card({id: '4011111111', role: 'Finance Manager', company: 'Maju Foods Bhd', where: 'Kuala Lumpur, Malaysia', ago: '2 days ago'})], {url});
  const pick = plain(reader.readJobPick(AD));
  assert.equal(pick.from_card, true);
  assert.equal(pick.role, 'Finance Manager');
  const drawn = load(`<main><div class="jobs-search-results-list"><ul>${card({id: '4011111111', role: 'Finance Manager', company: 'Maju Foods Bhd'})}</ul></div>
    <div class="jobs-search__job-details--container"><div class="job-details-jobs-unified-top-card__job-title"><h1><a href="/jobs/view/4011111111/">Finance Manager</a></h1></div>
    <div class="job-details-jobs-unified-top-card__company-name"><a href="https://www.linkedin.com/company/maju-foods/">Maju Foods Bhd</a></div>
    <div id="job-details"><p>Lead the month-end close.</p></div></div></main>`, url);
  const full = plain(drawn.readJobPick(AD));
  assert.equal(full.from_card, undefined, 'the ad itself, once drawn');
  assert.match(full.description, /month-end close/);
  const checked = load(`<main><div class="jobs-search-results-list"><ul>${card({id: '4011111111', role: 'Finance Manager', company: 'Maju Foods Bhd'})}</ul></div>
    <div class="jobs-search__job-details--container"><p>Your account is temporarily restricted.</p></div></main>`, url);
  assert.throws(() => checked.readJobPick(AD), /restriction/, 'a restriction shown beside the results stops the read, never taken as a card');
});
