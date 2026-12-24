// Healing in a real page (1.26.0): the worker reads a company's About page in a tab it opened (livetab.mjs), with
// HyPlug's fixes given to that tab, and what a wrong fix, a trial, or a page LinkedIn is still drawing comes to there.
// Made-up companies only.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {op, plain} from './browser.mjs';
import {page} from './bundle.mjs';
import {liveBrowser} from './livetab.mjs';
import {settle} from './page.mjs';

const FIX = 'cfx_01jf8z3k4m5n6p7q8r9s0t1v2w';
const TRIAL = 'cfx_01jf8z3k4m5n6p7q8r9s0t1v2y';
const ABOUT_URL = 'https://www.linkedin.com/company/contoh-logistik/';
const aboutCheck = {action: 'companyAbout', args: {operation_id: op, company_url: ABOUT_URL}};
const row = (label, value) => `<div><div><p>${label}</p></div><div>${value}</div></div>`;
const FACTS = row('Industry', '<p>Truck Transportation</p>') + row('Company size', '<p>51-200 employees</p>') +
  row('Website', '<p>https://www.contoh-logistik.example/</p>') + row('Headquarters', '<p>Shah Alam, Selangor</p>');
const TOP = '<div id="top" componentkey="pages.topCard.12345"><h2>Contoh Logistik Sdn Bhd</h2></div>';
/** A company's About page; more: other parts under its facts. */
const about = (top = TOP, more = '') => `<!doctype html><main>${top}<section><div><h2>Overview</h2></div>
  <div><div><p>Contoh Logistik moves goods.</p></div>${FACTS}</div></section>${more}</main>`;
const READ = {name: 'Contoh Logistik Sdn Bhd', industry: 'Truck Transportation', size: '51-200 employees',
  website: 'https://www.contoh-logistik.example/', headquarters: 'Shah Alam, Selangor', about: 'Contoh Logistik moves goods.'};
const own = (() => { const w = page('<main></main>'); return key => plain({recipes: w.HyplugPlaces.RECIPES[key]}); })();
const recipe = (...steps) => ({recipes: [{v: 1, from: 'main', steps}]});
const fixOf = (key, value, fix = FIX) => ({key, fix, base: own(key), value});
const hours = n => new Date(Date.now() + n * 3600e3).toISOString();

function companion({html = () => about(), heal = {}, draw} = {}) {
  const told = [];
  const b = liveBrowser({html, draw, hyplug: (tabId, ask) => (ask.step === 'pageLocations'
    ? {version: 1, find: {}, off: [], heal: {v: 1, fileVersion: 1, fixed: [], baseline: [], ...heal}}
    : ask.step === 'companionReads' ? (told.push(plain(ask.report)), {ok: true}) : undefined)});
  const pages = b.context.hyplugPageLocations;
  return {b, told, pages, read: async () => { await settle(20); return plain(await b.send(aboutCheck)); }};
}
const values = got => { assert.equal(got.error, undefined); const {company_url: url, ...rest} = got.result; assert.equal(url, ABOUT_URL); return rest; };

// A name fix that finds a heading of LinkedIn's own words: it is a line of words, yet no company's name.
const WRONG = recipe({find: 'h2'}, {text: ['company info']});
const INFO = '<section><h2>Company info</h2></section>';

test('a read a fix made wrong is read again in the same tab without that fix: every read of the retry is the companion\'s own', async () => {
  const c = companion({html: () => about(TOP, INFO), heal: {fixed: [fixOf('about.name', WRONG)]}});
  assert.deepEqual(values(await c.read()), READ, 'the recruiter still gets the company');
  assert.deepEqual(c.b.calls.given.map(g => Object.keys(g.served)), [['about.name']], 'the fix is given once, and not again for the retry');
  assert.equal(c.b.calls.builtin.length, 1);
  assert.deepEqual(plain(c.pages.counts().reads), {company_about: {worked: 1, failed: 0}});
  assert.deepEqual(plain(c.pages.healCounts().fixes), {[FIX]: {reads: {company_about: {worked: 0, failed: 0, fellBack: 1}}}});
  // Left out for the next 24 hours: the next read never uses it.
  assert.deepEqual(values(await c.read()), READ);
  assert.equal(c.b.calls.builtin.length, 1);
});

test('a trial that finds nothing right is passed over for the fix HyPlug applied before it, then for the companion\'s own', async () => {
  // LinkedIn's names under a title of its own: only the applied fix finds it.
  const title = '<div><div data-test-id="org-title">Contoh Logistik Sdn Bhd</div></div>';
  const applied = fixOf('about.name', recipe({find: '[data-test-id="org-title"]'}, {keep: 'visible'}));
  const trial = {id: TRIAL, until: hours(1), fixed: [fixOf('about.name', recipe({find: '[data-test-id="org-name"]'}), TRIAL)]};
  const c = companion({html: () => about(title), heal: {fixed: [applied], trial}});
  assert.deepEqual(values(await c.read()), READ);
  assert.deepEqual(plain(c.pages.counts().reads), {company_about: {worked: 1, failed: 0}}, 'nothing rescued by a generic recipe');
  assert.deepEqual(plain(c.pages.healCounts().fixes), {[FIX]: {reads: {company_about: {worked: 1, failed: 0, fellBack: 0}}}}, 'only the one it needed');
  // The page as it was before, which LinkedIn still shows some people: neither is needed, and it is held against neither.
  const before = companion({heal: {fixed: [applied], trial}});
  assert.deepEqual(values(await before.read()), READ);
  assert.deepEqual(plain(before.pages.counts().reads), {company_about: {worked: 1, failed: 0}});
  assert.deepEqual(plain(before.pages.healCounts().fixes), {});
});

test('a page read with a fix HyPlug is only trying is not sent as one that works: the next fix would be checked on it', async () => {
  const title = '<div><div data-test-id="org-title">Contoh Logistik Sdn Bhd</div></div>';
  const named = recipe({find: '[data-test-id="org-title"]'}, {keep: 'visible'});
  const sent = async heal => {
    const c = companion({html: () => about(title), heal: {baseline: ['company_about'], ...heal}});
    assert.deepEqual(values(await c.read()), READ);
    return plain(c.pages.healCounts().samples).map(s => [s.read, s.kind, 'about.name' in s.found]);
  };
  assert.deepEqual(await sent({trial: {id: TRIAL, until: hours(1), fixed: [fixOf('about.name', named, TRIAL)]}}), []);
  assert.deepEqual(await sent({fixed: [fixOf('about.name', named)]}), [['company_about', 'worked', true]], 'once kept, it is');
  const heal = companion({html: () => '', heal: {}}).b.context.hyplugHeal;
  assert.equal(heal.tried({fixes: {[TRIAL]: 'used'}}, {heal: {fixed: [], trial: null}}), true, 'nor one read with a fix taken back while the page was read');
  assert.equal(heal.tried({fixes: {[TRIAL]: 'fellBack'}}, {heal: {fixed: [], trial: null}}), false, 'the companion\'s own way read it');
});

const OTHER = '<section><h2>Commitments</h2></section>'; // a heading of the page's that names something, not the company

test('a generic recipe\'s find is taken once the page gave it 3 times running: never another heading while the top card is still drawing', async () => {
  const c = companion({html: () => about('', OTHER), draw: (w, n) => { if (n === 1) w.document.querySelector('main').insertAdjacentHTML('afterbegin', TOP); }});
  assert.deepEqual(values(await c.read()), READ, 'the company, not "Commitments"');
  assert.deepEqual(plain(c.pages.counts().reads), {company_about: {worked: 1, failed: 0}}, 'read by the companion\'s own recipe: not rescued');
  // A page LinkedIn really redrew (no top card's key): the generic recipe reads it, and HyPlug is told.
  const redrawn = companion({html: () => about('<div><h2>Contoh Logistik Sdn Bhd</h2></div>', OTHER)});
  assert.deepEqual(values(await redrawn.read()), READ);
  assert.deepEqual(plain(redrawn.pages.counts().reads), {company_about: {worked: 1, failed: 0, rescued: 1}});
  assert.equal([...redrawn.b.calls.reads.values()][0], 3);
});

test('a good fix is not held against a page still drawing: only the poll that read the page counts', async () => {
  const fix = fixOf('about.name', recipe({find: '[data-test-id="org-title"]'}, {keep: 'visible'}));
  const c = companion({html: () => about('', OTHER), heal: {fixed: [fix]},
    draw: (w, n) => { if (n === 2) w.document.querySelector('main').insertAdjacentHTML('afterbegin', '<div data-test-id="org-title">Contoh Logistik Sdn Bhd</div>'); }});
  assert.deepEqual(values(await c.read()), READ);
  assert.deepEqual(plain(c.pages.counts().reads), {company_about: {worked: 1, failed: 0}});
  assert.deepEqual(plain(c.pages.healCounts().fixes), {[FIX]: {reads: {company_about: {worked: 1, failed: 0, fellBack: 0}}}});
});

const COLUMN = `<div class="k3v9x1"><div><h2>Bluewater Logistics</h2></div><div>${row('Industry', '<p>Maritime Transportation</p>')}</div></div>`;

test('with the top card gone, another company\'s column first on the page is never read as the company asked for: failed, nothing given', async () => {
  const renamed = TOP.replace('pages.topCard', 'org.headerCard');
  const c = companion({html: () => about(renamed).replace('<main>', `<main>${COLUMN}`)});
  assert.match(String((await c.read()).error), /could not read for sure/);
  await settle(20);
  assert.deepEqual(c.told.at(-1).reads, [{read: 'company_about', worked: 0, failed: 1}]);
  // Only its own name to find: read, rescued.
  const alone = companion({html: () => about(renamed)});
  assert.deepEqual(values(await alone.read()), READ);
});

test('a trial that finds nothing on a page nothing else reads either is never counted as worked, nor is one the page did not need', async () => {
  const until = hours(1);
  const none = {trial: {id: TRIAL, until, fixed: [fixOf('about.overview', recipe({find: '[data-test-id="org-text"]'}), TRIAL)]}};
  const bare = about().replace(/<div><h2>Overview<\/h2><\/div>/, '');
  const c = companion({html: () => bare, heal: none});
  assert.equal(values(await c.read()).about, '');
  assert.deepEqual(plain(c.pages.healCounts().fixes), {}, 'it found nothing: no credit');
  // The same heading as the companion's own finds.
  const same = {trial: {id: TRIAL, until, fixed: [fixOf('about.name', recipe({find: '#top h2'}), TRIAL)]}};
  const d = companion({heal: same});
  assert.deepEqual(values(await d.read()), READ);
  assert.deepEqual(plain(d.pages.healCounts().fixes), {}, 'not needed: no credit');
});

const PROFILE = 'https://www.linkedin.com/in/dana-lim';
const role = (cls, slug, name, title, dates) => `<div ${cls}><a href="https://www.linkedin.com/company/${slug}/"><p>${title}</p><p>${name} · Full-time</p><p>${dates}</p></a></div>`;
const roles = `<div componentkey="x-ExperienceDetailsSection">${role('componentkey="entity-collection-item-1"', 'northwind-trading', 'Northwind Trading', 'HR Lead', 'Sep 2025 - Present · 3 mos')}</div>`;
const profileOf = async (key, selectors, main = roles) => {
  const c = companion({html: url => (/details\/experience/.test(url) ? `<!doctype html><main>${main}<div class="odd"><p>Interests</p></div></main>`
    : '<!doctype html><title>Dana Lim | LinkedIn</title><main><section class="profile-topcard"><h1>Dana Lim</h1><p>HR Lead at Northwind Trading, Kuala Lumpur, Malaysia</p></section></main>'),
  heal: {fixed: [{key, fix: FIX, base: {selectors: plain(page('<main></main>').HyplugFind.DEFAULTS[key])}, value: {selectors}}]}});
  await settle(20);
  return {c, got: plain(await c.b.send({action: 'profile', args: {operation_id: op, url: PROFILE}}))};
};

test('a fix for Experience that finds no role never costs the person their current one: the companion\'s own way reads it', async () => {
  // Finding nothing on the page at all, it is passed over at once.
  const gone = await profileOf('experience.card', ['[data-test-role]']);
  assert.deepEqual(gone.got.result?.roles.map(r => [r.company_name, r.title]), [['Northwind Trading', 'HR Lead']], JSON.stringify(gone.got));
  assert.deepEqual(plain(gone.c.pages.healCounts().fixes), {}, 'and says nothing of it');
  // Finding something else, it is fallen back from.
  const wrong = await profileOf('experience.details', ['.odd']);
  assert.deepEqual(wrong.got.result?.roles.map(r => r.company_name), ['Northwind Trading']);
  assert.deepEqual(plain(wrong.c.pages.healCounts().fixes)[FIX].reads.experience, {worked: 0, failed: 0, fellBack: 1});
  // No current role either way: none, and nothing said of the fix.
  const left = await profileOf('experience.details', ['.odd'], roles.replace('Present', 'Nov 2025'));
  assert.deepEqual(left.got.result.roles, []);
  assert.deepEqual(plain(left.c.pages.counts().reads).experience, {worked: 1, failed: 0});
  assert.deepEqual(plain(left.c.pages.healCounts().fixes), {});
});

test('a failed page\'s sample, from the page itself: what each place found, no company\'s name or address', async () => {
  const link = '<a href="https://www.linkedin.com/company/bluewater-logistics/">Bluewater Logistics</a>';
  const c = companion({html: () => about('', INFO + link).replace(/<h2>Overview<\/h2>/, '')});
  assert.match(String((await c.read()).error), /did not finish loading/);
  await settle(20);
  const [sample] = c.told.at(-1).samples;
  assert.equal(sample.kind, 'failed');
  assert.equal(sample.nodes[sample.found['about.facts'][0]].text, 'Industry');
  assert.ok(sample.nodes.some(n => n.attrs?.href === 'https://www.linkedin.com/company/*'));
  assert.doesNotMatch(JSON.stringify(sample), /bluewater|contoh|logistik|selangor/i);
});

test('a page of a company\'s people is sampled with the company asked for marked, so another\'s name is never taken for it', async () => {
  const people = 'https://www.linkedin.com/search/results/people/?currentCompany=%5B%2212345%22%5D&origin=COMPANY_PAGE_CANNED_SEARCH';
  const html = `<!doctype html><main><section class="org-top-card"><h1 class="org-top-card-summary__title">Contoh Logistik Sdn Bhd</h1>
    <div class="org-top-card-summary-info-list"><a href="${people}">51-200 employees</a></div></section>
    <aside><h2>Bluewater Logistics</h2></aside></main>`;
  const c = companion({html: () => html, heal: {baseline: ['company_people']}});
  await settle(20);
  const got = plain(await c.b.send({action: 'companyId', args: {operation_id: op, company_url: ABOUT_URL}}));
  assert.deepEqual([got.error, got.result?.company_id, got.result?.company_name], [undefined, '12345', 'Contoh Logistik Sdn Bhd']);
  await settle(20);
  const {nodes} = [...plain(c.pages.healCounts().samples), ...c.told.flatMap(t => t.samples || [])].find(s => s.read === 'company_people');
  assert.equal(nodes.find(n => n.tag === 'h1').text, '{{company}} Aa·3 Aa·3');
  assert.equal(nodes.find(n => n.tag === 'h2').text, 'Aa·9 Aa·9');
});
