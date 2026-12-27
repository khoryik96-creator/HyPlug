// The drill's people and jobs (1.27.0): Find HR's people search, a person's profile, Experience and PDF, LinkedIn
// Recruiter's results, a job search and a job ad, as models.mjs describes a model; models3.mjs has more of them. Every name is made up.
import {ABOUT, BLUEWATER, CONTOH, NORTHWIND, NOW, ORIGIN, OVERVIEW, PRESENT, co, person} from './models.mjs';

export const P = (slug, name, title, place, more = {}) => ({slug, name, title, place, degree: '2nd', mutual: [], ...more});
/** The people LinkedIn suggests beside a page: links and words as a result's. */
const suggested = [{head: 'People also viewed', people: [P('cara-tan', 'Cara Tan', 'Recruiter at Contoh Logistik', 'Penang'), P('farah-aziz', 'Farah Aziz', 'HR Director at Present', 'Kuala Lumpur')]}];

const KEYWORDS = 'talent acquisition,recruiter,human resources,hr';
const matches = title => KEYWORDS.split(',').some(k => new RegExp(`(?:^|[^a-z0-9])${k}(?:$|[^a-z0-9])`, 'i').test(title));
export const people = (id, tells, company, list, more = {}) => ({read: 'people_search', id, tells, company, people: list, page: 1, pages: 3, side: [],
  url: `${ORIGIN}/search/results/people/?currentCompany=${encodeURIComponent(JSON.stringify([company.number]))}&geoUrn=${encodeURIComponent('["106808692"]')}&keywords=hr&origin=FACETED_SEARCH${more.page > 1 ? `&page=${more.page}` : ''}`,
  title: '"hr" | Search | LinkedIn', asked: {company: company.name, country: 'Malaysia', keywords: KEYWORDS, pinned: {company_id: company.number, geo_id: '106808692'}},
  truth: {people: list.filter((p, i) => p.slug && matches(p.title) && list.findIndex(x => x.slug === p.slug) === i).map(p => ({url: person(p.slug), name: p.name, title: p.title, location: p.place})),
    hasNext: more.pages !== more.page || !more.pages}, ...more});

export const PEOPLE_SEARCH = [
  people('page', 'mutual connections, a person who names another company, long and one-word names', NORTHWIND, [
    P('dana-lim', 'Dana Lim', 'HR Manager at Northwind Trading', 'Shah Alam, Selangor, Malaysia', {mutual: ['Mei Tan', 'Bea Lim'], online: true}),
    P('arif-rahman-bin-yusof', 'Arif Rahman Bin Yusof Aziz', 'Talent Acquisition Lead | ex-Contoh Logistik', 'Greater Kuala Lumpur', {mutual: ['Farah Aziz'], premium: true}),
    P('cara-ap-tan', 'Cara A/P Tan', 'Human Resources Executive, Bluewater Logistics (contract)', 'Klang, Selangor, Malaysia', {degree: '3rd+', act: 'Follow'}),
    P('farah', 'Farah', 'Finance Manager at Northwind Trading', 'Penang, Malaysia', {verified: true}),
    P('mei-tan-88', 'Mei Tan 陈美', 'Senior Recruiter', 'Kuala Lumpur, Malaysia', {act: 'Message', degree: '1st'})]),
  people('last', 'the last page: no next page', BLUEWATER, [
    P('aina-yusof', 'Aina Yusof', 'HR Business Partner', 'Klang, Selangor, Malaysia', {mutual: ['Dana Lim']}),
    P('bea-lim-hr', 'Bea Lim, CHRP', 'Recruiter at Bluewater Logistics', 'Selangor, Malaysia')], {page: 3, pages: 3}),
  people('private', 'a person LinkedIn does not name, and one shown twice', CONTOH, [
    P('', 'LinkedIn Member', 'HR Manager at Contoh Logistik', 'Penang, Malaysia'), P('arif-rahman', 'Arif Rahman', 'HR Generalist | Contoh Logistik', 'Penang, Malaysia', {promoted: true}),
    P('mei-tan', 'Mei Tan', 'Recruiter at Contoh Logistik', 'Ipoh, Perak, Malaysia', {mutual: ['Cara Tan']}), P('arif-rahman', 'Arif Rahman', 'HR Generalist | Contoh Logistik', 'Penang, Malaysia')]),
  people('one', 'one person, and people suggested beside', PRESENT, [P('aina-yusof-present', 'Aina Yusof Binti Arif Rahman', 'HR and Office Lead at Present', 'Kuala Lumpur, Malaysia')],
    {page: 1, pages: 1, side: suggested}),
  people('below', 'two people, others suggested under them in the main column', BLUEWATER, [P('dana-lim', 'Dana Lim', 'HR Manager at Bluewater Logistics', 'Klang, Selangor, Malaysia', {mutual: ['Mei Tan']}),
    P('arif-rahman', 'Arif Rahman', 'Recruiter', 'Penang, Malaysia')], {page: 1, pages: 1, below: suggested}),
  people('none', 'nobody found; people suggested beside', OVERVIEW, [], {empty: 'No results found', page: 1, pages: 1, side: suggested}),
];

const recruiter = (id, tells, list, more = {}) => ({read: 'recruiter', id, tells, people: list, page: 1, pages: 2, side: [], url: `${ORIGIN}/talent/search?searchContextId=x1`, title: 'Search | LinkedIn Recruiter',
  asked: {}, truth: {people: list.map(p => ({url: `${ORIGIN}/talent/profile/${p.slug}`, name: p.name}))}, ...more});
export const RECRUITER = [
  recruiter('page', 'three candidates', [P('AEMAAB1', 'Dana Lim', 'HR Manager at Northwind Trading', 'Shah Alam, Selangor, Malaysia'),
    P('AEMAAB2', 'Arif Rahman Bin Yusof', 'Warehouse Lead at Contoh Logistik', 'Penang, Malaysia', {mutual: ['Mei Tan']}), P('AEMAAB3', 'Farah', 'Recruiter', 'Kuala Lumpur, Malaysia')]),
  recruiter('two', 'two candidates, others suggested beside', [P('AEMAAC1', 'Cara A/P Tan', 'Customs Officer', 'Klang, Selangor, Malaysia'), P('AEMAAC2', 'Mei Tan', 'Driver Coach', 'Ipoh, Perak, Malaysia')], {side: suggested}),
];

/** Experience: an entry is one company (page, or name alone) with its roles, newest first. to '': Present. */
export const R = (title, from, to, tenure, more = {}) => ({title, from, to, tenure, type: 'Full-time', place: 'Selangor, Malaysia', text: '', ...more});
export const E = (company, ...roles) => ({company, roles, logo: true});
export const HISTORY = {
  one: {name: 'Dana Lim', slug: 'dana-lim', headline: 'HR Manager at Northwind Trading', entries: [E(NORTHWIND, R('HR Manager', 'Jan 2020', '', '7 yrs', {text: 'Looks after 300 people in two warehouses.'})),
    E(CONTOH, R('HR Executive', 'Mar 2016', 'Dec 2019', '3 yrs 10 mos'))]},
  two: {name: 'Arif Rahman Bin Yusof Aziz', slug: 'arif-rahman-bin-yusof', headline: 'Finance Manager, and adviser to Present', entries: [E(BLUEWATER, R('Finance Manager', 'Aug 2022', '', '4 yrs 5 mos')),
    E(PRESENT, R('Adviser', 'Feb 2024', '', '2 yrs 11 mos', {type: 'Part-time'})), E(NORTHWIND, R('Accountant', 'Jun 2015', 'Jul 2022', '7 yrs 2 mos'))]},
  group: {name: 'Mei Tan 陈美', slug: 'mei-tan-88', headline: 'Operations Lead', entries: [E(BLUEWATER, R('Operations Lead', 'Jan 2023', '', '4 yrs'), R('Shift Supervisor', 'May 2019', 'Dec 2022', '3 yrs 8 mos')),
    E(CONTOH, R('Packer', '2017', '2019', '2 yrs'))]},
  left: {name: 'Cara A/P Tan', slug: 'cara-ap-tan', headline: 'Looking for a new start', entries: [E(NORTHWIND, R('Account Manager, Contoh Logistik', 'Apr 2018', 'Mar 2023', '5 yrs', {text: 'Kept the Contoh Logistik account from 2018 to 2023.'}))]},
  typed: {name: 'Farah', slug: 'farah', headline: 'Payroll', entries: [E({name: 'Northwind Trading'}, R('Payroll Officer', 'Sep 2021', '', '5 yrs 4 mos')), E(OVERVIEW, R('Interviewer', 'Jan 2019', 'Aug 2021', '2 yrs 8 mos'))]},
  plain: {name: 'Aina Yusof Binti Arif Rahman', slug: 'aina-yusof', headline: 'Designer at About', entries: [{...E(ABOUT, R('Designer', 'Oct 2025', '', '1 yr 3 mos')), logo: false}, {...E(PRESENT, R('Stage Hand', 'Jan 2024', 'Sep 2025', '1 yr 9 mos')), logo: false}]},
};
export const month = v => { const m = /^(?:([A-Z][a-z]{2}) )?(\d{4})$/.exec(v); return !m ? '' : m[2] + (m[1] ? `-${String('JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m[1]) / 3 + 1).padStart(2, '0')}` : ''); };
const current = e => e.roles.filter(r => !r.to).sort((a, b) => (month(a.from) < month(b.from) ? -1 : 1))[0];
export const page = who => ({...who, person: who, side: who === HISTORY.typed ? [] : suggested, below: who === HISTORY.typed ? suggested : [], url: `${person(who.slug)}/details/experience/`, title: `${who.name} | LinkedIn`});

export const EXPERIENCE = Object.entries(HISTORY).map(([id, who]) => ({read: 'experience', id, ...page(who),
  tells: {one: 'one job now', two: 'two jobs now', group: 'two roles at one company', left: 'no job now', typed: 'the job now typed in, with no company page; people suggested in the main column', plain: 'companies named About and Present, no logos'}[id],
  asked: {url: person(who.slug), left: ''}, truth: {roles: who.entries.filter(e => e.company.slug && current(e))
    .map(e => ({company_url: co(e.company.slug), company_name: e.company.name, title: current(e).title, since: month(current(e).from)}))}}));

const works = (id, company, truth, tells) => ({read: 'employment', id: `${id}-${company.slug}`, tells, ...page(HISTORY[id]),
  asked: {url: person(HISTORY[id].slug), company_url: co(company.slug), id: company.number, names: [company.name]}, truth});
export const EMPLOYMENT = [
  works('one', NORTHWIND, {joined: '2020-01', left: '', current: true}, 'still there'),
  works('group', BLUEWATER, {joined: '2019-05', left: '', current: true}, 'two roles there, one after the other'),
  works('left', NORTHWIND, {joined: '2018-04', left: '2023-03', current: false}, "left; the title names another company"),
  works('typed', NORTHWIND, {joined: '2021-09', left: '', current: true, by_name: true}, 'typed in, matched by its exact name'),
  works('plain', PRESENT, {joined: '2024-01', left: '2025-09', current: false}, 'a company named Present, left'),
  works('two', CONTOH, {absent: true}, 'never worked there'),
];

export const top = (id, tells, who, place, more = {}) => ({id, tells, ...who, person: who, place, mutual: ['Bea Lim', 'Farah Aziz'], side: suggested,
  about: 'I like clear rosters and good tea. Before this I ran a night shift.', url: `${person(who.slug)}/`, title: `${who.name} | LinkedIn`, asked: {url: person(who.slug)}, truth: {name: who.name}, ...more});
const TOPS = [
  top('plain', 'the name, a headline that names a company, mutual connections', HISTORY.one, 'Shah Alam, Selangor, Malaysia'),
  top('long', 'a long name with letters after it, pronouns beside it', {...HISTORY.two, name: 'Arif Rahman Bin Yusof Aziz, ACCA', slug: 'arif-rahman-acca'}, 'Klang, Selangor, Malaysia', {pronouns: '(He/Him)'}),
  top('below', 'people suggested under the profile in the main column', HISTORY.plain, 'Johor Bahru, Johor, Malaysia', {side: [], below: suggested}),
  top('group', 'a name in two scripts, a post drawn on the profile', HISTORY.group, 'Penang, Malaysia', {post: true}),
  top('single', 'a one-word name', HISTORY.typed, 'Kuala Lumpur, Malaysia', {post: true}),
  top('ap', 'a name with A/P, a dialog about another person open', HISTORY.left, 'Klang, Selangor, Malaysia', {dialog: {name: 'Farah Aziz', slug: 'farah-aziz'}}),
];
export const PROFILE = TOPS.map(t => ({read: 'profile', ...t}));
export const PROFILE_PDF = [...TOPS.filter(t => ['plain', 'group', 'single'].includes(t.id)), {...TOPS.find(t => t.id === 'long'), id: 'nopdf', tells: "a profile whose More has no Save to PDF; a post's More beside", noPdf: true, post: true}]
  .map(t => ({read: 'profile_pdf', ...t, truth: {name: t.name, ...(t.noPdf ? {mustRefuse: true} : {})}}));

const day = days => { const d = new Date(NOW); d.setDate(d.getDate() - days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const AGO = {'2 days ago': 2, '1 week ago': 7, '2 weeks ago': 14, 'Reposted 3 days ago': 3, '5 hours ago': 0, '1 month ago': 30};
export const J = (id, title, company, place, ago, more = {}) => ({id, title, company, place, ago, ...more});
export const jobURL = id => `${ORIGIN}/jobs/view/${id}`;
const row = j => ({url: jobURL(j.id), role: j.title, company: j.company.name, company_url: j.company.slug ? co(j.company.slug) : '', location: j.place, date_posted_estimate: day(AGO[j.ago])});

const SIMILAR = [J('4100000001', 'Payroll Lead', ABOUT, 'Johor Bahru, Johor, Malaysia', '1 month ago'), J('4100000002', 'HR Manager', PRESENT, 'Kuala Lumpur, Malaysia', '5 hours ago')];
const jobs = (id, tells, list, more = {}) => ({read: 'job_search', id, tells, jobs: list, page: 1, pages: 4, similar: SIMILAR, shown: list[0],
  url: `${ORIGIN}/jobs/search/?keywords=manager&location=Malaysia`, title: 'manager Jobs in Malaysia | LinkedIn', asked: {},
  truth: {jobs: list.filter((j, i) => list.findIndex(x => x.id === j.id) === i).map(j => ({...row(j), promoted: !!j.promoted})), hasNext: more.pages !== more.page || !more.pages}, ...more});
export const JOB_SEARCH = [
  jobs('page', 'four jobs, one promoted, one viewed; the ad shown beside lists similar jobs', [
    J('4011111111', 'Finance Manager', NORTHWIND, 'Shah Alam, Selangor, Malaysia (On-site)', '2 days ago', {viewed: true}), J('4022222222', 'Account Manager (Contoh Logistik)', BLUEWATER, 'Klang, Selangor, Malaysia (Hybrid)', '1 week ago', {promoted: true}),
    J('4033333333', 'Warehouse Supervisor', CONTOH, 'Penang, Malaysia', 'Reposted 3 days ago', {verified: true}), J('4044444444', 'Host', PRESENT, 'Kuala Lumpur, Malaysia (Remote)', '5 hours ago')]),
  jobs('last', 'the last page, one job shown twice', [J('4055555555', 'Research Executive', OVERVIEW, 'Petaling Jaya, Selangor, Malaysia', '2 weeks ago'),
    J('4066666666', 'Designer', ABOUT, 'Johor Bahru, Johor, Malaysia', '1 month ago', {promoted: true}), J('4055555555', 'Research Executive', OVERVIEW, 'Petaling Jaya, Selangor, Malaysia', '2 weeks ago')], {page: 4, pages: 4}),
  jobs('none', 'no job found; similar ones suggested', [], {empty: 'No matching jobs found', page: 1, pages: 1}),
];

export const ad = (id, tells, job, lines, more = {}) => ({read: 'job_ad', id, tells, job, lines, similar: SIMILAR, hirer: {slug: 'cara-tan', name: 'Cara Tan', title: 'Recruiter'}, applicants: '40 applicants',
  url: `${jobURL(job.id)}/`, title: `${job.title} | ${job.company.name} | LinkedIn`, asked: {url: jobURL(job.id)}, truth: {...row(job), description: lines, closed: false,
    foreign: ['Payroll Lead', 'Meet the hiring team', '49K followers', 'Similar jobs', 'Set alert']}, ...more});
const AD = ['Lead the month-end close for two warehouses.', 'You report to the Finance Director.', 'ACCA or CPA', 'Three years with a Malaysian company'];
export const JOB_AD = [
  ad('plain', 'an ad with similar jobs and the hiring team under it', J('4011111111', 'Finance Manager', NORTHWIND, 'Shah Alam, Selangor, Malaysia', '2 weeks ago'), AD),
  ad('client', 'a title that names another company, at a company named Present', J('4022222222', 'Account Manager (Contoh Logistik)', PRESENT, 'Kuala Lumpur, Malaysia', '2 days ago'),
    ['About the company: we run events.', 'Industry experience is a plus.', 'Own a car']),
  ad('closed', 'an ad that takes no more applications', J('4033333333', 'Warehouse Supervisor', CONTOH, 'Penang, Malaysia', '1 month ago'), ['Run the night shift.', 'Forklift licence'], {closed: true}),
  // LinkedIn changes the address before it draws the ad pressed.
  ad('stale', 'the ad before still shown under this one\'s address', J('4055555555', 'Research Executive', OVERVIEW, 'Petaling Jaya, Selangor, Malaysia', '2 weeks ago'), ['Call 40 shoppers a day.', 'Write what they say.', 'Malay and English'],
    {beside: true, url: `${jobURL('4011111111')}/`, asked: {url: jobURL('4011111111')}}),
];
JOB_AD.find(a => a.id === 'closed').truth.closed = true;
JOB_AD.find(a => a.id === 'stale').truth.mustRefuse = true;
