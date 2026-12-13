// Add to HyPlug onto a chosen job (1.187.0): the side panel lists HyPlug's
// open jobs (asked through its tab, so only those the recruiter may see),
// the job chosen goes with the check and the import, and the panel says
// whether the person was put on it. Turned off by an owner or admin, the
// button is disabled with what happened.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

import {app, browser, plain, profile} from './browser.mjs';
import {page, settle} from './page.mjs';

const PANEL = {id: 'companion', url: 'chrome-extension://companion/panel.html'};
const pdf = '%PDF-1.4\n% an invented LinkedIn profile\n%%EOF\n';
// A job's id as HyPlug makes them: the contract's own example (contracts/modules/jobs.yaml, JobOrderId).
const contract = readFileSync(new URL('../../../contracts/modules/jobs.yaml', import.meta.url), 'utf8');
const JOB = /\n {4}JobOrderId:\n(?: {6}.*\n)*? {6}example: (\S+)/.exec(contract)[1];
const another = last => JOB.slice(0, -1) + last;
const jobs = [
  {id: JOB, title: 'Finance Manager', company: 'Maju Foods Bhd'},
  {id: another('8'), title: 'Accounts Executive', company: ''},
  {id: 'not-a-job', title: 'Dropped'}, {id: 'job_01jbz6w0m0k8q9x2r3s4t5v6w9', title: 'Not one of its ids'}, {id: another('9'), title: ''},
];
const added = {status: 'created', candidateId: 'cand_1', candidateName: 'Ana Lim', url: app + '/#/candidates/cand_1',
  job: {added: true, title: 'Finance Manager', why: ''}};

/** HyPlug's page: signed in, its open jobs, the check and the import (off: the actions turned off). */
const hyplugSays = ({imported = added, off = [], open = jobs} = {}) => (tabId, ask) => ({
  importReady: {ready: true}, importCheck: {ready: true}, import: imported, openJobs: {jobs: open},
  pageLocations: {version: 1, find: {}, off},
})[ask.step];

/** A companion with HyPlug in tab 1 and Ana Lim's profile in front; LinkedIn makes its PDF when asked. */
function companion(options) {
  let steps = 0;
  const b = browser({fast: true, ...options, page: (tab, args) => {
    if (String(args[0]).startsWith('blob:')) return btoa(pdf);
    steps++;
    if (steps === 1) return {loading: true, step: 'menu', name: 'Ana Lim'};
    setTimeout(() => b.download({id: 7, url: 'blob:https://www.linkedin.com/0b1c2d3e', mime: 'application/pdf'}), 0);
    return {clicked: true, name: 'Ana Lim'};
  }});
  b.tabs.get(1).active = false;
  b.tabs.set(20, {id: 20, url: profile, title: 'Ana Lim | LinkedIn', status: 'complete', active: true, windowId: 7, groupId: -1});
  return b;
}
const asked = (b, step) => b.calls.asked.filter(a => a.step === step);

/** panel.html with Add to HyPlug, talking to the worker as its own page. */
function panel(b) {
  const chrome = {
    windows: {getCurrent: async () => ({id: 7})},
    runtime: {getManifest: () => ({version: '1.21.0'}), sendMessage: message => b.sendFrom(message, PANEL)},
    tabs: {onActivated: {addListener() {}}, onUpdated: {addListener() {}}, onRemoved: {addListener() {}}},
    storage: {onChanged: {addListener() {}}},
  };
  return page(chrome, ['dock.js', 'panel.js', 'panelimport.js'], {clearInterval() {}});
}
async function until(p, done) {
  for (let round = 0; round < 2000; round++) {
    if (done()) return;
    p.tick();
    await settle(5);
  }
  assert.fail('the panel never got there');
}

test("the worker lists HyPlug's open jobs as HyPlug gives them, leaving out anything not a job", async () => {
  assert.match(JOB, /^jo_[0-9a-z]{26}$/, "the contract's job id");
  const b = companion({hyplug: hyplugSays()});
  const listed = plain(await b.sendFrom({action: 'importJobs', args: {windowId: 7}}, PANEL));
  assert.deepEqual(listed.result.jobs, [jobs[0], jobs[1]]);
  const older = companion({hyplug: (tabId, ask) => (ask.step === 'importReady' ? {ready: true} : undefined)});
  assert.deepEqual(plain(await older.sendFrom({action: 'importJobs', args: {windowId: 7}}, PANEL)).result, {jobs: []}, 'an older HyPlug: no picker');
});

test('the job chosen goes with the check and the import, and the answer says the person was put on it', async () => {
  const b = companion({hyplug: hyplugSays()});
  const p = panel(b);
  await settle(30);
  assert.equal(p.el('add-job-row').hidden, false, 'the picker shows once HyPlug has open jobs');
  const options = p.el('add-job').children.map(o => [o.value, o.textContent]);
  assert.deepEqual(options, [['', 'No job: just add them'], [JOB, 'Finance Manager · Maju Foods Bhd'], [jobs[1].id, 'Accounts Executive']]);
  p.el('add-job').value = JOB;
  await p.el('add-profile').click();
  await until(p, () => !p.el('add-result').hidden);
  assert.equal(p.el('add-text').textContent, 'Added: Ana Lim · on Finance Manager');
  assert.deepEqual(asked(b, 'importCheck').map(a => a.jobId), [JOB]);
  assert.deepEqual(asked(b, 'import').map(a => a.jobId), [JOB]);
});

test('with no job chosen nothing is sent about one; a job HyPlug could not put them on says why', async () => {
  const b = companion({hyplug: hyplugSays({imported: {...added, job: {added: false, title: 'Finance Manager', why: 'You may not change this job.'}}})});
  const p = panel(b);
  await settle(30);
  await p.el('add-profile').click();
  await until(p, () => !p.el('add-result').hidden);
  assert.deepEqual(asked(b, 'importCheck').map(a => 'jobId' in a), [false], 'no job: added as before');
  assert.equal(p.el('add-text').textContent, 'Added: Ana Lim · not put on Finance Manager: You may not change this job.');
  const bad = plain(await b.sendFrom({action: 'importProfile', args: {windowId: 7, url: profile, jobId: 'jo_<script>'}}, PANEL));
  assert.equal(bad.error, 'Choose the job again.');
});

test('turned off by an owner or admin, Add to HyPlug is disabled with what happened, and no jobs are asked for', async () => {
  const b = companion({hyplug: hyplugSays({off: ['add_to_hyplug']})});
  await settle(20);
  const p = panel(b);
  await settle(30);
  assert.equal(p.el('add-profile').disabled, true);
  assert.equal(p.el('add-hint').textContent, 'Turned off by your HyPlug admin for now.');
  assert.equal(p.el('add-job-row').hidden, true);
  assert.equal(asked(b, 'openJobs').length, 0);
});
