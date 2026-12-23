// Where things are on LinkedIn's pages (1.187.0): the companion's own table
// (linkedinfind.js), HyPlug's newer page locations put over it only when they
// pass every check, the counts of how reads went told to HyPlug, a read
// LinkedIn redraws read again, and the actions an owner or admin turned off.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import vm from 'node:vm';

import {app, browser, company, op, plain, profile} from './browser.mjs';
import {settle} from './page.mjs';

const {JSDOM} = createRequire(new URL('../../../web/package.json', import.meta.url))('jsdom');
const findSource = readFileSync(new URL('../linkedinfind.js', import.meta.url), 'utf8');
const serverFile = JSON.parse(readFileSync(new URL('../../../backend/internal/modules/companion/pagelocations.json', import.meta.url), 'utf8'));

/** linkedinfind.js on its own (as in the worker), or in a page's window. */
function find(context = vm.createContext({})) {
  if (!context.globalThis) context.globalThis = context;
  vm.runInContext(findSource, context);
  return context.HyplugFind;
}

const newer = (places, version = 2) => ({version, find: places});
const check = {action: 'employment', args: {operation_id: op, url: profile, company_url: company, company_id: '123456'}};
const dates = {joined: '2019-04', left: '2025-08', current: false};

test("the server's page locations are the companion's own table, and pass its check", () => {
  const F = find();
  assert.ok(F.valid(serverFile), 'HyPlug never serves a file the companion would refuse');
  assert.equal(serverFile.version, F.VERSION, 'the server ships the same version: none newer until LinkedIn changes');
  assert.deepEqual(serverFile.find, plain(F.DEFAULTS), 'the same places and selectors, in the same order');
});

test("a newer table is put over the companion's own; an older one, or one breaking any rule, is not used at all", () => {
  const F = find();
  const fixed = F.merged(newer({'profile.name': ['h1.text-heading-xlarge', 'h1'], 'someone.elses': ['div']}));
  assert.deepEqual(plain(fixed['profile.name']), ['h1.text-heading-xlarge', 'h1'], 'the fix is used');
  assert.deepEqual(plain(fixed['job.title']), plain(F.DEFAULTS['job.title']), 'the places it does not name stay the companion\'s own');
  assert.equal('someone.elses' in fixed, false, 'a place this companion does not know is left out');
  assert.deepEqual(plain(F.merged(newer({'profile.name': ['h2']}, 1))['profile.name']), ['h1', '[data-test-profile-name]'], 'no newer than its own: not used');

  for (const [why, file] of Object.entries({
    'code': newer({'profile.name': ['h1', 'img[src=x]{} <script>alert(1)</script>']}),
    'a CSS block': newer({'profile.name': ['h1 { background: url(https://evil.test) }']}),
    'a url': newer({'profile.name': ['a[style*="url(x)"]']}),
    'javascript': newer({'profile.name': ['a[href^="javascript:"]']}),
    'an escape': newer({'profile.name': ['h\\31']}),
    'a long selector': newer({'profile.name': ['h1' + ' div'.repeat(80)]}),
    'too many selectors': newer({'profile.name': Array(13).fill('h1')}),
    'an empty list': newer({'profile.name': []}),
    'not a list': newer({'profile.name': 'h1'}),
    'a function': newer({'profile.name': [() => 'h1']}),
    'a bad place name': newer({'profile name': ['h1']}),
    'no version': {find: {'profile.name': ['h2']}},
    'a version in words': {version: '2', find: {'profile.name': ['h2']}},
    'nothing': null,
  })) {
    assert.equal(F.valid(file), null, why);
    assert.deepEqual(plain(F.merged(file)), plain(F.DEFAULTS), `${why}: the companion's own are used`);
  }
});

test("in a page, a selector the browser cannot read is dropped (its place keeps the companion's own), and {id} takes digits only", () => {
  const {window} = new JSDOM('<main><h1 class="fixed">Mei Tan</h1><h1>Old</h1></main>', {runScripts: 'outside-only'});
  window.eval(findSource);
  const F = window.HyplugFind;
  assert.equal(F.one(window.document, 'profile.name').textContent, 'Mei Tan', 'the first h1, by the companion\'s own');
  F.use(F.merged(newer({'profile.name': ['h1:not(.fixed)'], 'job.title': ['h1 >>> p']})));
  assert.equal(F.one(window.document, 'profile.name').textContent, 'Old', 'HyPlug\'s fix is what the readers use');
  assert.deepEqual([...F.list('job.title')], plain(F.DEFAULTS['job.title']), 'unreadable: the companion\'s own');
  assert.deepEqual([...F.list('job.about', '4012345678"] , body')], ['[componentkey="JobDetails_AboutTheJob_4012345678"]']);
});

test('the places a page\'s reads looked for are kept, for a failed read\'s sample (each once)', () => {
  const {window} = new JSDOM('<main><h1>Mei Tan</h1></main>', {runScripts: 'outside-only'});
  window.eval(findSource);
  const F = window.HyplugFind;
  assert.deepEqual([...F.used()], [], 'nothing looked for yet');
  F.one(window.document, 'profile.name');
  F.css('hr.card');
  F.closest(window.document.querySelector('h1'), 'profile.name');
  assert.deepEqual([...F.used()], ['profile.name', 'hr.card']);
});

test('HyPlug is asked for its page locations when the worker starts; a newer table is given to the LinkedIn tab it reads', async () => {
  const fix = newer({'profile.name': ['h1.fixed', 'h1']});
  const b = browser({hyplug: (tabId, ask) => (ask.step === 'pageLocations' ? {...fix, off: []} : undefined)});
  await settle(20);
  assert.equal(b.calls.asked.filter(a => a.step === 'pageLocations').length, 1);
  assert.equal(b.store.local.hyplugPageLocations.version, 2, 'kept for the LinkedIn tabs\' own scripts too');
  assert.equal((await b.send(check)).result.joined, '2019-04');
  assert.equal(b.calls.given.length, 1, 'the newer table given once to the tab read');
  assert.deepEqual(b.calls.given[0].find['profile.name'], ['h1.fixed', 'h1']);
  assert.equal(b.calls.given[0].find['job.title'].length > 0, true, 'with the companion\'s own for the rest');
});

test("a HyPlug with nothing newer, or a broken answer, leaves the companion's own: nothing given to the tab", async () => {
  for (const answer of [{...serverFile, off: []}, {version: 3, find: {'profile.name': ['<b>']}, off: []}, {error: 'Sign in'}]) {
    const b = browser({hyplug: (tabId, ask) => (ask.step === 'pageLocations' ? answer : undefined)});
    await settle(20);
    assert.equal((await b.send(check)).result.joined, '2019-04', 'still reads');
    assert.deepEqual(b.calls.given, []);
    assert.deepEqual(plain(b.context.hyplugPageLocations.table()), plain(b.context.HyplugFind.DEFAULTS));
  }
});

test('a read LinkedIn redraws mid-way is read again, twice at most, then said to have failed', async () => {
  let reads = 0;
  const once = browser({page: (tab, args) => (args.length === 2 ? [] : reads++ === 0 ? {failed: true} : dates)});
  assert.equal((await once.send(check)).result.joined, '2019-04', 'the second read worked');
  assert.equal(reads, 2);

  let runs = 0;
  const gone = browser({page: (tab, args) => { if (args.length !== 2 && runs++ === 0) throw Error('Frame with ID 0 was removed.'); return args.length === 2 ? [] : dates; }});
  assert.equal((await gone.send(check)).result.joined, '2019-04', 'the page drawn again under the script: read again');

  let tries = 0;
  const page = (tab, args) => (args.length === 2 ? [] : (tries++, {failed: true}));
  const other = browser({page, second: {refused: 'the address is another page', disagree: true}});
  assert.match((await other.send(check)).error, /could not be confirmed/);
  assert.equal(tries, 3, 'another page than the one asked for: read once, then again twice');
  // Not for sure another page (1.27.0): waited for as long as the second way of reading needs, no longer.
  tries = 0;
  assert.match((await browser({page}).send(check)).error, /could not be confirmed/);
  assert.equal(tries, 16);
});

test('how the reads went is told to HyPlug (counts and the failed page\'s private sample only), then forgotten', async () => {
  const told = [];
  const nodes = [{tag: 'main', depth: 0, attrs: {id: 'workspace'}}, {tag: 'section', depth: 1, attrs: {class: 'artdeco-card'}, text: 'Aa·3 Aa·3'}];
  const sample = {v: 1, nodes, keys: ['experience.section', 'experience.card'], cut: false};
  const b = browser({sample, page: (tab, args) => (args.length === 2 ? [] : {failed: true}),
    hyplug: (tabId, ask) => (ask.step === 'companionReads' ? (told.push(ask.report), {ok: true}) : undefined)});
  await b.send(check);
  await settle(20);
  assert.deepEqual(plain(told), [{companionVersion: '1.0.0', reads: [{read: 'experience', worked: 0, failed: 1}],
    sample: {read: 'experience', nodes, keys: ['experience.section', 'experience.card'], cut: false}}]);
  assert.ok(b.calls.injected.some(i => i.files.includes('pagesample.js')), 'pagesample.js put into the failed tab only then');
  assert.deepEqual(plain(b.context.hyplugPageLocations.counts()), {reads: {}, sample: null}, 'told: not told again');

  const keeps = browser({page: () => dates, hyplug: (tabId, ask) => (ask.step === 'companionReads' ? {error: 'Sign in to HyPlug'} : undefined)});
  await keeps.send(check);
  await keeps.send(check);
  assert.deepEqual(plain(keeps.context.hyplugPageLocations.counts().reads), {experience: {worked: 2, failed: 0}}, 'kept until HyPlug takes them');
  assert.deepEqual(plain(keeps.store.local.hyplugReadCounts.reads), {experience: {worked: 2, failed: 0}}, 'kept through a restart too');
});

test('an action an owner or admin turned off is refused with what happened, for every way in', async () => {
  const OFF = 'Turned off by your HyPlug admin for now.';
  const all = ['connect', 'add_to_hyplug', 'whatsapp_import', 'linkedin_messages', 'save_job_ad'];
  const b = browser({hyplug: (tabId, ask) => (ask.step === 'pageLocations' ? {version: 1, find: {}, off: all} : ask.step === 'importReady' ? {ready: true} : {status: 'created'})});
  b.tabs.set(20, {id: 20, url: profile, title: 'Ana Lim | LinkedIn', status: 'complete', active: true, windowId: 7, groupId: -1});
  b.tabs.get(1).active = false;
  await settle(20);
  const PANEL = {id: 'companion', url: 'chrome-extension://companion/panel.html'};
  const panel = (action, args = {}) => b.sendFrom({action, args: {windowId: 7, ...args}}, PANEL).then(plain);
  assert.deepEqual((await panel('panelState')).result.hyplug.off, all, 'the side panel is told, to show it beside each button');
  assert.equal((await panel('importProfile', {url: profile})).error, OFF);
  assert.equal((await panel('jobAdSave', {url: 'https://www.linkedin.com/jobs/view/4012345678/'})).error, OFF);
  assert.equal((await panel('connect', {note: 'Hi {name}'})).error, OFF);
  assert.deepEqual((await panel('connectState')).result.refusal, {code: 'off', message: OFF});
  const file = {name: 'Siti CV.pdf', type: 'application/pdf', data: btoa('%PDF-1.4')};
  assert.equal((await b.send({action: 'whatsappImport', what: 'cv', key: 'k', file, chat: {}}, 'https://web.whatsapp.com')).error, OFF);
  const LI = 'https://www.linkedin.com';
  const fromLinkedIn = message => b.sendFrom(message, {id: 'companion', tab: {id: 20, windowId: 7}, frameId: 0, origin: LI});
  assert.equal((await fromLinkedIn({action: 'linkedinMessageImport', what: 'cv', url: 'https://www.linkedin.com/dms/prv/file/1', name: 'CV.pdf', key: 'k', chat: {}})).error, OFF);
  assert.deepEqual(b.calls.asked.filter(a => !['pageLocations', 'importReady'].includes(a.step)), [], 'nothing was sent to HyPlug');
});

test('turned on again, the action works once HyPlug says so (asked again before a click when its answer is over 5 minutes old)', async () => {
  let off = ['add_to_hyplug'];
  const b = browser({hyplug: (tabId, ask) => (ask.step === 'pageLocations' ? {version: 1, find: {}, off} : undefined)});
  await settle(20);
  const pages = b.context.hyplugPageLocations;
  assert.equal(await pages.off('add_to_hyplug'), true);
  off = [];
  assert.equal(await pages.off('add_to_hyplug'), true, 'a fresh answer is used as it is');
  b.store.local.hyplugPageLocations.at -= 6 * 60 * 1000;
  pages.saved().at -= 6 * 60 * 1000;
  assert.equal(await pages.off('add_to_hyplug'), false, 'asked again: on');
});

test('a HyPlug that does not answer for its page locations (older than 1.187.0) holds a click 2 seconds at most', async () => {
  // Its bridge gives up on an ask it does not know after 5 seconds a tab.
  const b = browser({hyplug: (tabId, ask) => (ask.step === 'pageLocations' ? new Promise(resolve => { setTimeout(() => { resolve(null); }, 5000); }) : undefined)});
  const started = Date.now();
  assert.equal(await b.context.hyplugPageLocations.off('add_to_hyplug'), false, 'nothing turned off that it knows of');
  const took = Date.now() - started;
  assert.ok(took >= 1500 && took < 3000, `the click waited ${took} ms`);
});

test('counts told twice at once (a failure while HyPlug is asked again) reach HyPlug once', async () => {
  const told = [];
  const b = browser({hyplug: (tabId, ask) => (ask.step === 'pageLocations' ? {version: 1, find: {}, off: []}
    : ask.step === 'companionReads' ? new Promise(resolve => { setTimeout(() => { told.push(plain(ask.report)); resolve({ok: true}); }, 30); }) : undefined)});
  await settle(20);
  const pages = b.context.hyplugPageLocations;
  pages.saved().at = 0; // over an hour old: asked again, and told
  await Promise.all([pages.note('profile', false), pages.refresh()]);
  await settle(120);
  const failed = told.flatMap(r => r.reads).filter(r => r.read === 'profile').reduce((n, r) => n + r.failed, 0);
  assert.equal(failed, 1, 'the one failure counted once');
  assert.deepEqual(plain(pages.counts().reads), {});
});
