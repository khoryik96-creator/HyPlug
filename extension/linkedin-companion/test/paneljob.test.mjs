// Save this job ad in the side panel (1.17.0): on a LinkedIn job ad (its own
// page, or the one shown beside a jobs search), one click reads that ad in
// place and hands it to the open HyPlug tab, which saves it as a lead; the
// panel says Saved to Leads or Already in Leads with Open in HyPlug, or why
// not. One ad per click: a double click saves once, and an ad switched for
// another meanwhile is refused.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import vm from 'node:vm';

import {app, browser, plain} from './browser.mjs';
import {page, settle} from './page.mjs';

const PANEL = {id: 'companion', url: 'chrome-extension://companion/panel.html'};
const AD = 'https://www.linkedin.com/jobs/view/4011111111';
const SEARCH = 'https://www.linkedin.com/jobs/search/?keywords=finance%20manager&location=Malaysia';
const description = 'About the job\n\nLead the month-end close for our Malaysian plants.';
const read = (id = '4011111111') => ({url: 'https://www.linkedin.com/jobs/view/' + id, role: 'Finance Manager', company: 'Maju Foods Bhd',
  company_url: 'https://www.linkedin.com/company/maju-foods/', location: 'Kuala Lumpur, Malaysia', date_posted: '', date_posted_estimate: '2026-12-06',
  description, description_truncated: false, description_html: '<p>x</p>'});
const saved = {status: 'created', url: app + '/#/leads?lead=lead_1', companyName: 'Maju Foods Bhd', title: 'Finance Manager'};

/** A companion with HyPlug in tab 1 (behind) and the recruiter's LinkedIn tab 20 in front of window 7. */
function companion({url = AD + '/?trk=x', title = 'Finance Manager | Maju Foods Bhd | LinkedIn', hyplug = () => saved, ready = true, onRead, card = false} = {}) {
  const b = browser({fast: true, hyplug: (tabId, ask) => (ask.step === 'importReady' ? (ready ? {ready: true} : undefined) : ask.step === 'jobAdSave' ? hyplug(ask) : undefined),
    page: (tab, [expected]) => {
      onRead?.(tab);
      const r = read(expected.split('/').pop());
      return {value: card ? {...r, description: 'Finance Manager Maju Foods Bhd Kuala Lumpur, Malaysia 2 days ago Easy Apply', from_card: true} : r};
    }});
  b.tabs.get(1).active = false;
  b.tabs.set(20, {id: 20, url, title, status: 'complete', active: true, windowId: 7, groupId: -1});
  return b;
}
const send = (b, action, args = {}) => b.sendFrom({action, args: {windowId: 7, ...args}}, PANEL).then(plain);
const asked = b => b.calls.asked.filter(a => a.step === 'jobAdSave');

test('tells the panel the job ad in front: on its own page with its title, beside a search by its number', async () => {
  const b = companion();
  assert.deepEqual((await send(b, 'panelState')).result.tab, {kind: 'job', url: AD, title: 'Finance Manager · Maju Foods Bhd'});
  b.tabs.get(20).url = SEARCH + '&currentJobId=4022222222';
  b.tabs.get(20).title = '(4) finance manager Jobs in Malaysia | LinkedIn';
  assert.deepEqual((await send(b, 'panelState')).result.tab, {kind: 'job', url: 'https://www.linkedin.com/jobs/view/4022222222', title: ''});
  b.tabs.get(20).url = SEARCH;
  assert.deepEqual((await send(b, 'panelState')).result.tab, {kind: 'linkedin'}, 'a search with no ad shown is no ad');
});

test('one click saves the ad shown: read in place, handed to HyPlug as the capture takes it', async () => {
  const b = companion();
  const r = await send(b, 'jobAdSave', {url: AD});
  assert.deepEqual(r.result, {status: 'created', url: app + '/#/leads?lead=lead_1', company: 'Maju Foods Bhd', title: 'Finance Manager'});
  const [ask] = asked(b);
  assert.equal(ask.tabId, 1, 'to the HyPlug tab');
  assert.deepEqual(plain(ask.ad), {url: AD + '/', companyName: 'Maju Foods Bhd', title: 'Finance Manager', location: 'Kuala Lumpur, Malaysia',
    companyUrl: 'https://www.linkedin.com/company/maju-foods/', adText: description}, 'no posted day: LinkedIn\'s "3 days ago" is never kept as one');
  assert.equal(b.tabs.size, 2, 'nothing opened');
  assert.equal(b.tabs.get(20).url, AD + '/?trk=x', 'nothing moved');
  assert.equal((await send(b, 'jobAdSave', {url: AD})).error, undefined);
});

test('a double click saves once; a tab moved to another job is refused, never the next ad saved', async () => {
  let release;
  const held = new Promise(r => { release = r; });
  const b = companion({hyplug: async () => { await held; return {...saved, status: 'existing'}; }});
  const first = send(b, 'jobAdSave', {url: AD});
  await settle(5);
  assert.match((await send(b, 'jobAdSave', {url: AD})).error, /busy/, 'the second click while the first saves');
  release();
  assert.equal((await first).result.status, 'existing');
  assert.equal(asked(b).length, 1);
  b.tabs.get(20).url = SEARCH + '&currentJobId=4099999999';
  assert.match((await send(b, 'jobAdSave', {url: AD})).error, /moved to another job/);
  assert.equal(asked(b).length, 1);
  const moving = companion({onRead: tab => { tab.url = SEARCH + '&currentJobId=4099999999'; }}); // switched while it was read
  assert.match((await send(moving, 'jobAdSave', {url: AD})).error, /moved to another job/);
  assert.equal(asked(moving).length, 0, 'nothing handed to HyPlug');
});

test('clear errors: HyPlug not open or signed out, no permission, HyPlug silent, no ad here', async () => {
  const closed = companion();
  closed.tabs.delete(1);
  assert.match((await send(closed, 'jobAdSave', {url: AD})).error, /Open HyPlug in a tab/);
  assert.match((await send(companion({ready: false}), 'jobAdSave', {url: AD})).error, /Sign in to HyPlug/);
  assert.equal((await send(companion({hyplug: () => ({error: 'Your role cannot save leads in HyPlug.'})}), 'jobAdSave', {url: AD})).error,
    'Your role cannot save leads in HyPlug.');
  assert.match((await send(companion({hyplug: () => null}), 'jobAdSave', {url: AD})).error, /HyPlug did not answer/);
  const feed = companion({url: 'https://www.linkedin.com/feed/'});
  assert.match((await send(feed, 'jobAdSave', {url: AD})).error, /Open a LinkedIn job ad/);
  const elsewhere = companion({hyplug: () => ({...saved, url: 'https://evil.test/#/leads'})});
  assert.equal((await send(elsewhere, 'jobAdSave', {url: AD})).result.url, '', 'a link only into that HyPlug');
});

/** The panel page, its worker the companion b. */
function panel(b) {
  const chrome = {
    windows: {getCurrent: async () => ({id: 7})},
    runtime: {getManifest: () => ({version: '1.17.0'}), sendMessage: message => b.sendFrom(message, PANEL)},
    tabs: {onActivated: {addListener() {}}, onUpdated: {addListener() {}}, onRemoved: {addListener() {}}},
    storage: {onChanged: {addListener() {}}},
  };
  return page(chrome, ['dock.js', 'panel.js', 'panelimport.js', 'paneljob.js'], {clearInterval: () => {}});
}

test('the panel shows the ad and Save this job ad; saving disables it, then says Saved to Leads with Open in HyPlug', async () => {
  let release;
  const held = new Promise(r => { release = r; });
  const b = companion({hyplug: async () => { await held; return saved; }});
  const p = panel(b);
  await settle(30);
  assert.equal(p.el('job').hidden, false);
  assert.equal(p.el('job-title').textContent, 'Finance Manager · Maju Foods Bhd');
  assert.equal(p.el('add').hidden, true, 'no Add to HyPlug on a job ad');
  assert.equal(p.el('save-job').disabled, false);
  const clicked = p.el('save-job').click();
  await settle(5);
  assert.equal(p.el('save-job').disabled, true, 'disabled while it saves');
  assert.match(p.el('job-progress').textContent, /saving it to HyPlug/);
  void p.el('save-job').click(); // a double click
  release();
  await clicked;
  await settle(5);
  assert.equal(asked(b).length, 1, 'saved once');
  assert.equal(p.el('job-result').hidden, false);
  assert.equal(p.el('job-text').textContent, 'Saved to Leads: Finance Manager · Maju Foods Bhd', 'it names the ad HyPlug saved');
  assert.equal(p.el('save-job').hidden, true);
  await p.el('job-open').click();
  assert.equal(b.tabs.get([...b.tabs.keys()].pop()).url, app + '/#/leads?lead=lead_1', 'the lead opened in HyPlug');
});

test('Already in Leads, and an error, are each shown for their own ad; another ad shown offers Save again', async () => {
  const b = companion({hyplug: () => ({...saved, status: 'existing'})});
  const p = panel(b);
  await settle(30);
  await p.el('save-job').click();
  assert.equal(p.el('job-text').textContent, 'Already in Leads: Finance Manager · Maju Foods Bhd');
  assert.equal(p.el('job-result').className, 'result already');
  p.context.hyplugPanelJob.update({kind: 'job', url: 'https://www.linkedin.com/jobs/view/4022222222', title: ''}, {signedIn: true});
  assert.equal(p.el('job-result').hidden, true, "the other ad's result is not this one's");
  assert.equal(p.el('save-job').hidden, false);
  assert.equal(p.el('job-title').textContent, 'LinkedIn job 4022222222');
  p.context.hyplugPanelJob.update({kind: 'job', url: AD, title: ''}, {signedIn: false});
  assert.equal(p.el('job-text').textContent, 'Already in Leads: Finance Manager · Maju Foods Bhd', 'back on the first ad: its result');
  p.context.hyplugPanelJob.view.outcomes.set(AD, {status: 'existing', link: '', title: 'Finance Manager', company: 'Maju Foods Bhd', noText: true});
  p.context.hyplugPanelJob.update({kind: 'job', url: AD, title: ''}, {signedIn: true});
  assert.equal(p.el('save-job').hidden, false, 'saved before its text drew: it can be saved again to keep the text');
  assert.match(p.el('job-hint').textContent, /had not loaded/);
  p.context.hyplugPanelJob.update({kind: 'job', url: AD, title: ''}, {signedIn: false});
  p.context.hyplugPanelJob.view.outcomes.clear();
  p.context.hyplugPanelJob.render();
  assert.equal(p.el('save-job').disabled, true, 'signed out: cannot save');
  assert.match(p.el('job-hint').textContent, /Open HyPlug in a tab, signed in/);
});

test('an ad still drawing beside a search is saved without text: its card summary is never the ad, so text saved before is kept', async () => {
  const b = companion({url: SEARCH + '&currentJobId=4011111111', title: '(4) finance manager Jobs | LinkedIn', card: true});
  const r = await send(b, 'jobAdSave', {url: AD});
  assert.equal(r.result.status, 'created');
  assert.equal(r.result.no_text, true, 'the panel says the text had not loaded');
  const [ask] = asked(b);
  assert.equal(ask.ad.adText, undefined, 'no adText: HyPlug keeps the text it has');
  assert.equal(ask.ad.title, 'Finance Manager');
});

test('the panel never names the last ad while LinkedIn has moved the address to the next (its title comes later)', async () => {
  const b = companion();
  assert.equal((await send(b, 'panelState')).result.tab.title, 'Finance Manager · Maju Foods Bhd');
  b.navigate(20, 'https://www.linkedin.com/jobs/view/4022222222/'); // a similar job: the address first, the title still the first ad's
  assert.deepEqual((await send(b, 'panelState')).result.tab, {kind: 'job', url: 'https://www.linkedin.com/jobs/view/4022222222', title: ''});
  b.tabs.get(20).title = 'Tax Manager | Sinar Kapital | LinkedIn';
  b.listeners.updated.forEach(f => f(20, {title: b.tabs.get(20).title}, {...b.tabs.get(20)}));
  assert.equal((await send(b, 'panelState')).result.tab.title, 'Tax Manager · Sinar Kapital');
});

test('a job search HyPlug left mid-run (reloaded) does not keep Save this job ad busy for good', async () => {
  const b = companion();
  const begun = plain(await b.send({action: 'jobSearchBegin', args: {operation_id: 'a'.repeat(32), query: 'finance manager', location: '', max_pages: 2}}));
  assert.ok(begun.result.tab_id);
  assert.match((await send(b, 'jobAdSave', {url: AD})).error, /busy with a LinkedIn job search/);
  const clock = vm.runInContext('Date', b.context);
  const now = clock.now();
  clock.now = () => now + 91000; // no read from HyPlug since
  assert.equal((await send(b, 'jobAdSave', {url: AD})).result.status, 'created');
  assert.equal(plain(await b.send({action: 'status'})).result.busy, false);
});

test('an ad whose title came just before its address, or whose worker had stopped, is named (companion 1.25.4)', async () => {
  const b = companion();
  let now = Date.now();
  vm.runInContext('Date', b.context).now = () => now;
  const name = async () => (await send(b, 'panelState')).result.tab.title;
  const title = text => { b.tabs.get(20).title = text; b.listeners.updated.forEach(f => f(20, {title: text}, {...b.tabs.get(20)})); };
  assert.equal(await name(), 'Finance Manager · Maju Foods Bhd');
  now += 20000;
  title('Finance Manager | Sinar Kapital | LinkedIn'); // the same job title, another company
  now += 100;
  b.navigate(20, 'https://www.linkedin.com/jobs/view/4022222222/');
  assert.equal(await name(), 'Finance Manager · Sinar Kapital');
  const later = companion({url: 'https://www.linkedin.com/feed/', title: 'Tax Manager | Sinar Kapital | LinkedIn'});
  vm.runInContext('Date', later.context).now = () => now;
  later.navigate(20, 'https://www.linkedin.com/jobs/view/4022222222/'); // the first thing this worker hears of the tab
  assert.equal((await send(later, 'panelState')).result.tab.title, '', 'it may be the last ad');
  now += 6000;
  assert.equal((await send(later, 'panelState')).result.tab.title, 'Tax Manager · Sinar Kapital');
});
