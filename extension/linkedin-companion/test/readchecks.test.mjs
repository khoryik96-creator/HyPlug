// Whether what a read gave looks right (1.26.0, readchecks.js), not only that it gave something: a healed place can
// find the wrong thing as surely as LinkedIn's change can. Made-up people and companies only.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import vm from 'node:vm';

import {read} from './bundle.mjs';

const context = vm.createContext({});
vm.runInContext(read('linkedinwords.js') + '\n;\n' + read('readchecks.js'), context);
const {right, READS} = context.hyplugReadChecks;

test('a company\'s About read is right with a name, a number of employees and a web address', () => {
  const about = {name: 'Contoh Logistik Sdn Bhd', industry: 'Truck Transportation', size: '51-200 employees', website: 'https://www.contoh-logistik.example/'};
  assert.equal(right('company_about', about), '');
  assert.equal(right('company_about', {...about, size: '', website: 'contoh-logistik.example'}), '');
  assert.equal(right('company_about', {...about, name: 'Overview'}), 'the company name is not a name', 'LinkedIn\'s own heading names no one');
  assert.equal(right('company_about', {...about, name: 'About'}), 'the company name is not a name');
  assert.equal(right('company_about', {...about, name: ''}), 'the company name is not a name');
  assert.equal(right('company_about', {...about, name: 'Contoh Institute of Freight Forwarders and Customs Brokers in Kuala Lumpur and Selangor'}), '', 'a long name is a name');
  const many = 'Contoh Centre for IT, HR & Law | A Not for Profit Org | By MY & SG | Est. 1998';
  assert.equal(right('company_about', {...about, name: many}), '', 'nor do many short words make it none: LinkedIn takes 100 characters');
  assert.equal(right('company_about', {...about, name: Array(17).fill('Contoh').join(' ')}), 'the company name is not a name', 'a paragraph is not');
  assert.equal(right('company_about', {...about, size: 'Truck Transportation'}), 'the company size is not a number of employees');
  assert.equal(right('company_about', {...about, website: 'Shah Alam, Selangor'}), 'the website is not a web address');
});

test('a people search is right with names that are names, titles that are not the name, each profile once', () => {
  const people = [
    {name: 'Dana Lim', title: 'HR Manager at Bluewater Logistics', url: 'https://www.linkedin.com/in/dana-lim-a1b2c3/'},
    {name: 'Siti Rahmah', title: 'Talent Acquisition', url: 'https://www.linkedin.com/in/siti-rahmah-0f9e8d/'},
  ];
  assert.equal(right('people_search', {people}), '');
  assert.equal(right('people_search', {people: []}), '', 'no one found is no wrong read');
  assert.equal(right('people_search', {people: [{...people[0], name: 'https://www.linkedin.com/in/dana-lim-a1b2c3/'}]}), 'a name is not a name');
  assert.equal(right('people_search', {people: [{...people[0], name: 'Dana Lim HR Manager at Bluewater Logistics Sdn Bhd'}]}), 'a name is not a name',
    'a whole card is not a name');
  assert.equal(right('people_search', {people: [{...people[0], name: 'Wan Nur Aisyah binti Wan Ahmad Kamal'}]}), '', 'a long name is a name');
  assert.equal(right('people_search', {people: [{...people[0], name: 'Dana Lim, SHRM-CP, MBA, CIPD, HRDC, ICF'}]}), '', 'letters after it too');
  assert.equal(right('people_search', {people: [{...people[0], title: 'dana  lim'}]}), 'a title is the name');
  assert.equal(right('people_search', {people: [people[0], {...people[1], url: people[0].url}]}), 'a profile shown twice');
});

test('a profile, a companies search, job ads and an experience are checked; any other read is taken as right', () => {
  assert.equal(right('profile', {name: 'Dana Lim'}), '');
  assert.equal(right('profile', {name: 'Wan Nur Aisyah binti Wan Ahmad Kamal'}), '');
  assert.equal(right('profile', {name: 'Show all'}), 'the name is not a name');
  assert.equal(right('company_search', {companies: [{name: 'Northwind Trading', subtitle: 'Wholesale · Kuala Lumpur'}]}), '');
  assert.equal(right('company_search', {companies: [{name: 'Northwind Trading', subtitle: 'Northwind Trading'}]}), "a company's line is its name");
  assert.equal(right('company_search', {companies: [{name: ' '}]}), 'a company with no name');
  assert.equal(right('job_ad', {role: 'Warehouse Supervisor'}), '');
  assert.equal(right('job_ad', {role: 'About the job'}), 'a job titled "About the job"');
  assert.equal(right('job_ad', {title: ''}), 'a job with no title');
  assert.equal(right('job_search', {jobs: [{title: 'Logistics Executive'}, {title: 'About  the job'}]}), 'a job titled "About the job"');
  assert.equal(right('job_search', {loading: true}), '', 'a list still loading is no list yet');
  assert.equal(right('experience', {joined: '2019-03', left: '', roles: [{since: '2021'}]}), '');
  assert.equal(right('experience', {joined: 'Mar 2019'}), 'a date is not a date');
  assert.equal(right('experience', {roles: [{since: 2021}]}), 'a date is not a date');
  assert.equal(right('profile_pdf', {name: 'Overview'}), '');
  assert.equal(right('company_about', null), '');
  assert.equal(right('profile', {name: 'Dana Lim (She/Her)'}), 'the name has their pronouns');
  // Written twice, as LinkedIn does for screen readers: two words or more ("Bora Bora" is a name).
  const twice = 'a name written twice';
  assert.equal(right('company_people', {company_id: '1001', company_name: 'Northwind Trading Northwind Trading'}), twice);
  assert.equal(right('company_people', {company_id: '1001', company_name: 'Bora Bora'}), '');
  assert.equal(right('company_people', {company_id: '1001', company_name: ''}), '');
  assert.equal(right('people_search', {people: [{url: 'x', name: 'Dana Lim Dana Lim', title: 'HR Manager'}]}), twice);
  assert.deepEqual([...READS].sort(), ['company_about', 'company_people', 'company_search', 'experience', 'job_ad', 'job_search', 'people_search', 'profile']);
});

test('a value that cannot be checked is said so, never thrown', () => {
  const odd = {get name() { throw new Error('no'); }};
  assert.equal(right('profile', odd), 'the value could not be checked');
});

test('what people write after their name never refuses them, and one odd name of many never refuses the page', () => {
  const search = (...names) => right('people_search', {people: names.map((name, i) => ({name, title: 'HR Manager', url: `https://www.linkedin.com/in/p-${i}/`}))});
  for (const name of ['Dana Lim Mei Ling - HR Manager', 'Dana Lim Mei Ling - MBA, CPA', 'Dana Lim | HR | Recruiter | Hiring', 'Siti Rahmah binti Ahmad (Talent Acquisition, HR, Hiring Manager)']) {
    assert.equal(search(name), '', name);
    assert.equal(right('profile', {name}), '', name);
  }
  // A card's words are still no name, whatever bars its title has.
  assert.equal(search('Dana Lim Recruiter | Hiring Engineers | Talent Acquisition at Bluewater'), 'a name is not a name');
  const wide = 'Dana Lim HR Manager at Bluewater Logistics Sdn Bhd', others = ['Ana Example', 'Ben Example', 'Eva Example', 'Siti Contoh'];
  assert.equal(search(...others, wide), '', 'one of five');
  assert.equal(search(...others.slice(0, 3), wide, wide), 'a name is not a name', 'two of five');
});

test('a long name with an initial, a month or a word LinkedIn uses too is still a name', () => {
  const search = name => right('people_search', {people: [{name, title: 'HR Manager', url: 'https://www.linkedin.com/in/p-1/'}]});
  for (const name of ['Siti Nur Aisyah binti Mohd A. Rahman', 'A. S. M. Mohd Rahman bin Abdul Aziz', 'Kumar A / L Subramaniam Raj Pillai Krishnan',
    'May Lim Siew Ling binti Abdullah @ Lim', 'Nur An Nisa binti Mohd A. Rahman', 'Siti Nur Aisyah binti Mohd A. Rahman - HR Manager, Contoh Logistik', 'June May']) {
    assert.equal(search(name), '', name);
    assert.equal(right('profile', {name}), '', name);
  }
  assert.equal(search('Dana Lim HR Manager at Bluewater Logistics'), 'a name is not a name', 'a card\'s words still are none');
});

test('a button\'s words name no one, nor does what the page says beside every name', () => {
  const search = (...names) => right('people_search', {people: names.map((name, i) => ({name, title: 'HR Manager', url: `https://www.linkedin.com/in/p-${i}/`}))});
  for (const name of ['View profile', 'Connect', 'Message', 'Show more', '']) {
    assert.equal(search(name, name), 'a name is not a name', name);
    assert.equal(right('profile', {name}), 'the name is not a name', name);
  }
  assert.equal(search('Dana Lim', 'Arif Rahman', 'Mei Tan', 'Siti Contoh', 'Connect'), '', 'one odd one of five');
  assert.equal(search('View Dana Lim\u2019s profile', 'View Arif Rahman\u2019s profile'), 'a name is not a name');
  assert.equal(search('Dana Lim | Recruiter', 'Arif Rahman | Recruiter', 'Mei Tan, Recruiter'), '', 'what each wrote after the name is theirs');
});

test('an About name found only by a generic recipe or a fix being tried must go with the company asked for', () => {
  const name = (n, company, more = {}, unsure = ['about.name']) => right('company_about', {name: n, ...more}, company ? {company} : undefined, unsure);
  const other = 'the company name is not the one asked for';
  assert.equal(name('Contoh Logistik Sdn Bhd', 'contoh logistik'), '');
  assert.equal(name('Bluewater Logistics', 'contoh logistik'), other);
  assert.equal(name('Pasar Logistik Expo Penang', 'contoh logistik'), other, 'a word that tells the line of business is not enough');
  // An address unlike the name: written together, by its first letters, or named by the page's own title.
  assert.equal(name('GX Bank Berhad', 'gxbank'), '');
  assert.equal(name('Tenaga Contoh Berhad', 'tcb'), '');
  assert.equal(name('Bluewater Logistics', 'bwl holdings', {titled: true}), '');
  assert.equal(name('Bluewater Logistics', ''), '', 'nothing asked: nothing to compare');
  assert.equal(name('Bluewater Logistics', 'contoh logistik', {}, []), '', 'read the companion\'s own way it stands: a company may take another name');
});

test('a people search that read only some of the people shown is not right', () => {
  assert.equal(right('people_search', {partial: true, people: [{name: 'Dana Lim', title: 'HR Manager', url: 'https://www.linkedin.com/in/dana-lim/'}]}), 'more people on the page than were read');
});
