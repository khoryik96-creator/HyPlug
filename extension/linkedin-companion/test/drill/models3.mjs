// More of the drill's models (1.27.0): the kinds of page two blind testers found the second way of reading wrong on, or
// lost before, redrawn with content of the drill's own. As models.mjs describes a model; every name is made up.
import {BLUEWATER, CONTOH, NORTHWIND, co, people as staff, person} from './models.mjs';
import {E, HISTORY, J, P, R, ad, jobURL, month, page, people, top} from './models2.mjs';
import {h} from './tree.mjs';

const rival = (company, words) => ({name: company.name, industry: company.industry, number: company.number, words});
export const COMPANY_PEOPLE = [
  staff('rival', 'its own links, and a card that names a rival in plain words with a link to that one\'s people', NORTHWIND, {size: ['1001'], members: ['1001'], rival: rival(BLUEWATER, '1,204 employees')}),
  staff('lone', 'no link of its own holds its number; the reader\'s last employer, in plain words, has one', NORTHWIND, {rival: rival(CONTOH, '5 people you know work here')}, {mustRefuse: true}),
];

export const PEOPLE_SEARCH = [
  people('scripts', 'a name in another script, and one with its letters after it', NORTHWIND, [
    P('mei-tan', '\u9648\u7f8e', 'HR Executive', 'Shah Alam, Selangor, Malaysia'), P('dana-lim', 'Dana Lim, CHRP', 'HR Manager', 'Klang, Selangor, Malaysia')], {page: 1, pages: 1}),
  people('headlines', 'headlines that read like LinkedIn\'s own words, and one that names a place', NORTHWIND, [
    P('dana-lim', 'Dana Lim', 'Follow me for HR tips', 'Shah Alam, Selangor, Malaysia'), P('aina-yusof', 'Aina Yusof', 'HR, Penang and Ipoh', 'Penang, Malaysia', {mutual: ['Mei Tan']}),
    P('cara-tan', 'Cara Tan', 'Hiring! Recruiter at Contoh Logistik', 'Kuala Lumpur, Malaysia')], {page: 1, pages: 1}),
];

const DANA = HISTORY.one;
export const PROFILE = [
  top('before', 'the title still names the person seen before', DANA, 'Shah Alam, Selangor, Malaysia', {title: 'Farah Aziz | LinkedIn', truth: {name: DANA.name, canRefuse: true}}),
].map(t => ({read: 'profile', ...t}));
export const PROFILE_PDF = [
  top('alone', "a profile with nothing to connect with, whose More has no Save to PDF; a post's More beside", DANA, 'Klang, Selangor, Malaysia', {alone: true, noPdf: true, post: true, truth: {name: DANA.name, mustRefuse: true}}),
].map(t => ({read: 'profile_pdf', ...t}));

const now = (company, title, since) => ({company_url: co(company.slug), company_name: company.name, title, since: month(since)});
const work = (id, tells, entries, roles) => ({read: 'experience', id, tells, ...page({...DANA, entries}), asked: {url: person(DANA.slug), left: ''}, truth: {roles}});
const BEFORE = E(CONTOH, R('HR Executive', 'Mar 2016', 'Dec 2019', '3 yrs 10 mos'));
export const EXPERIENCE = [
  work('dots', 'a title with a middle dot of its own', [E(NORTHWIND, R('HR Manager · Regional', 'Jan 2020', '', '7 yrs')), BEFORE], [now(NORTHWIND, 'HR Manager · Regional', 'Jan 2020')]),
  work('linked', 'their own words link another company', [E(NORTHWIND, R('HR Manager', 'Jan 2020', '', '7 yrs', {text: ['Working with ', h('a', {href: co(BLUEWATER.slug)}, BLUEWATER.name), ' on a new site.']})), BEFORE], [now(NORTHWIND, 'HR Manager', 'Jan 2020')]),
  work('placed', 'two roles at a company, whose head says where it is', [{...E(NORTHWIND, R('HR Manager', 'Jan 2020', '', '7 yrs'), R('HR Executive', 'Jan 2018', 'Dec 2019', '2 yrs')), inAll: '9 yrs', place: 'Shah Alam, Selangor, Malaysia'}, BEFORE], [now(NORTHWIND, 'HR Manager', 'Jan 2020')]),
];

const LINES = ['Lead recruiting and payroll for two sites.', 'You report to the General Manager.', 'Degree in human resources', 'Five years in the field'];
const AGENCY = {name: 'Contoh Talent', slug: ''}, PLACE = 'Shah Alam, Selangor, Malaysia';
export const JOB_AD = [
  ad('bars', 'a title with bars of its own', J('4061111111', 'HR Manager | Selangor | Hybrid', NORTHWIND, PLACE, '2 weeks ago'), LINES),
  ad('agency', 'an agency without a page of its own; its text links the client', J('4062222222', 'HR Manager', AGENCY, PLACE, '2 weeks ago'),
    [['Our client is ', h('a', {href: co(NORTHWIND.slug)}, NORTHWIND.name), '.'], ...LINES]),
  ad('notice', 'an ad that speaks of unusual activity and links its parent company', J('4063333333', 'HR Manager', NORTHWIND, PLACE, '2 days ago'), [...LINES, 'Report unusual activity to the group.'], {closed: true}),
  // After a click on another ad: the address is the new one's, the page still the one before, with nothing that says so.
  ad('moved', 'the ad before still shown, with no link of its own', J('4055555555', 'Research Executive', CONTOH, PLACE, '2 weeks ago'), LINES,
    {url: `${jobURL('4064444444')}/`, asked: {url: jobURL('4064444444')}, loaded: `${jobURL('4055555555')}/`}),
];
const its = id => JOB_AD.find(a => a.id === id).truth;
its('agency').description = LINES;
its('notice').closed = true;
its('moved').mustRefuse = true;
