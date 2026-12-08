// Add to HyPlug in the side panel (1.15.0): the profile in front is checked
// with the open HyPlug, saved as LinkedIn's own PDF in a background tab, and
// handed to that HyPlug tab with its address; the panel shows how it went.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

import {app, browser, plain, profile} from './browser.mjs';
import {page, settle} from './page.mjs';

const PANEL = {id: 'companion', url: 'chrome-extension://companion/panel.html'};
const pdf = '%PDF-1.4\n% an invented LinkedIn profile\n%%EOF\n';
const send = (b, action, args = {}) => b.sendFrom({action, args: {windowId: 7, ...args}}, PANEL).then(plain);
const added = {status: 'created', candidateId: 'cand_1', candidateName: 'Ana Lim', url: app + '/#/candidates/cand_1'};

/** HyPlug's page, signed in: ready, the check's answer, and the import's. */
const hyplugSays = ({check = {ready: true}, imported = added} = {}) => (tabId, ask) =>
  (ask.step === 'importReady' ? {ready: true} : ask.step === 'importCheck' ? check : ask.step === 'import' ? imported : undefined);

/** LinkedIn's page in our background tab: Save to PDF clicked once, then LinkedIn makes the PDF itself (blob:). */
function linkedin(b, {hold = null} = {}) {
  let steps = 0;
  return (tab, args) => {
    if (String(args[0]).startsWith('blob:')) return btoa(pdf);
    if (hold?.(steps)) return {loading: true};
    steps++;
    if (steps === 1) return {loading: true, step: 'menu', name: 'Ana Lim'};
    if (steps === 2) {
      setTimeout(() => b.download({id: 7, url: 'blob:https://www.linkedin.com/0b1c2d3e', mime: 'application/pdf'}), 0);
      return {clicked: true, name: 'Ana Lim'};
    }
    throw Error('Save to PDF was clicked once only');
  };
}

/** A companion with HyPlug in tab 1 (behind) and the recruiter's tab 20 in front of window 7 at url. */
function companion({url = profile, title = 'Ana Lim | LinkedIn', ...options} = {}) {
  let b;
  b = browser({fast: !options.hold, page: (tab, args) => b.linkedin(tab, args), ...options}); // held: at LinkedIn's own pace
  b.linkedin = linkedin(b, options);
  b.tabs.get(1).active = false;
  b.tabs.set(20, {id: 20, url, title, status: 'complete', active: true, windowId: 7, groupId: -1});
  return b;
}
const asked = (b, step) => b.calls.asked.filter(a => a.step === step);

test("adds the profile in front: HyPlug checked, LinkedIn's PDF handed to it with the address, the answer shown", async () => {
  const b = companion({hyplug: hyplugSays()});
  assert.deepEqual((await send(b, 'importProfile')).result, {status: 'created', name: 'Ana Lim', url: app + '/#/candidates/cand_1', why: ''});
  assert.deepEqual(asked(b, 'importCheck').map(a => [a.tabId, a.linkedinUrl]), [[1, profile]], 'asked first, by its own address');
  const [handed] = asked(b, 'import');
  assert.deepEqual({...handed, file: {...handed.file, data: atob(handed.file.data)}}, {
    tabId: 1, frameId: 0, step: 'import', what: 'cv', from: 'linkedin', linkedinUrl: profile,
    file: {name: 'LinkedIn - Ana Lim.pdf', type: 'application/pdf', data: pdf},
  });
  assert.deepEqual([...b.tabs.keys()].sort((x, y) => x - y), [1, 20], 'its background tab closed; the recruiter\'s stays');
  assert.equal(b.tabs.get(20).active, true, 'the recruiter stays on the profile');
  assert.deepEqual((await send(b, 'importStatus')).result, {busy: false, last: {url: profile, result: {status: 'created', name: 'Ana Lim', url: app + '/#/candidates/cand_1', why: ''}}});
  assert.equal((await b.send({action: 'status'})).result.busy, false, 'the one-read lock is free again');
});

test('refuses a tab that is not a profile, and a window it cannot tell; nothing is saved', async () => {
  for (const url of ['https://www.linkedin.com/feed/', profile + '/details/experience/', 'https://example.test/in/ana-lim-example']) {
    const b = companion({url, hyplug: hyplugSays()});
    assert.match((await send(b, 'importProfile')).error, /Open a person's LinkedIn profile in this tab first/, url);
    assert.equal(b.tabs.size, 2, 'no tab opened');
    assert.equal(asked(b, 'importCheck').length, 0);
  }
  const b = companion({hyplug: hyplugSays()});
  assert.match((await b.sendFrom({action: 'importProfile', args: {}}, PANEL)).error, /could not tell which window/);
});

test('says to open HyPlug when no tab has it, and to sign in when it does not answer ready', async () => {
  const none = companion({hyplug: hyplugSays()});
  none.tabs.delete(1);
  assert.match((await send(none, 'importProfile')).error, /Open HyPlug in a tab \(signed in\)/);
  const out = companion({hyplug: () => ({})});
  assert.match((await send(out, 'importProfile')).error, /Sign in to HyPlug in its tab/);
  assert.equal(out.tabs.size, 2, 'no PDF saved');
});

test('a profile already in HyPlug, or a role that may not import, is said at once: no PDF is saved', async () => {
  const already = {status: 'duplicate', candidateId: 'cand_7', candidateName: 'Ana Lim', url: app + '/#/candidates/cand_7'};
  const b = companion({hyplug: hyplugSays({check: already})});
  assert.deepEqual((await send(b, 'importProfile')).result, {status: 'duplicate', name: 'Ana Lim', url: app + '/#/candidates/cand_7', why: ''});
  assert.equal(asked(b, 'import').length, 0);
  assert.equal(b.tabs.size, 2);
  const role = companion({hyplug: hyplugSays({check: {error: 'Your role cannot import CVs in HyPlug.'}})});
  assert.equal((await send(role, 'importProfile')).error, 'Your role cannot import CVs in HyPlug.');
  const old = companion({hyplug: (tabId, ask) => (ask.step === 'importReady' ? {ready: true} : null)}); // a HyPlug before 1.149.0
  assert.match((await send(old, 'importProfile')).error, /HyPlug did not answer/);
});

test("HyPlug's answer is passed on in its own words, with a link only into that HyPlug", async () => {
  const elsewhere = companion({hyplug: hyplugSays({imported: {...added, url: 'https://evil.test/#/candidates/cand_1'}})});
  assert.equal((await send(elsewhere, 'importProfile')).result.url, '');
  const failed = companion({hyplug: hyplugSays({imported: {error: 'No text could be read from this file.'}})});
  assert.equal((await send(failed, 'importProfile')).error, 'No text could be read from this file.');
});

test('Stop ends it while the PDF is being saved: nothing is handed to HyPlug', async () => {
  let holding = true;
  const b = companion({hyplug: hyplugSays(), hold: () => holding});
  const running = send(b, 'importProfile');
  await settle(30);
  assert.deepEqual((await send(b, 'importStatus')).result, {busy: true, phase: 'pdf', url: profile, name: 'Ana Lim'});
  assert.deepEqual((await send(b, 'importStop')).result, {stopping: true});
  holding = false;
  assert.match((await running).error, /stopped/i);
  assert.equal(asked(b, 'import').length, 0);
  assert.equal(b.tabs.size, 2, 'its background tab closed');
});

test('one at a time: refused while HyPlug has the companion reading LinkedIn', async () => {
  let holding = true;
  const b = companion({hyplug: hyplugSays(), hold: () => holding});
  const theirs = b.send({action: 'profilePdf', args: {operation_id: 'a'.repeat(32), url: profile}});
  await settle(20);
  assert.match((await send(b, 'importProfile')).error, /busy with another check/);
  holding = false;
  await theirs;
});

/** panel.html with Add to HyPlug, talking to the worker as its own page. */
function panel(b) {
  const chrome = {
    windows: {getCurrent: async () => ({id: 7})},
    runtime: {getManifest: () => ({version: '1.15.0'}), sendMessage: message => b.sendFrom(message, PANEL)},
    tabs: {onActivated: {addListener() {}}, onUpdated: {addListener() {}}, onRemoved: {addListener() {}}},
    storage: {onChanged: {addListener() {}}},
  };
  return page(chrome, ['dock.js', 'panel.js', 'panelimport.js'], {clearInterval: () => {}}); // repeating timers are kept, not run
}

test('the panel adds the profile in front with one click, says who was added, and opens them in HyPlug', async () => {
  const b = companion({hyplug: hyplugSays()});
  const p = panel(b);
  await settle(30);
  assert.equal(p.el('add').hidden, false);
  assert.equal(p.el('add-profile').disabled, false);
  await p.el('add-profile').click();
  assert.equal(p.el('add-result').hidden, false);
  assert.equal(p.el('add-text').textContent, 'Added: Ana Lim');
  assert.equal(p.el('add-profile').hidden, false, 'ready for the next one');
  assert.equal(p.el('add-progress').textContent, '');
  await p.el('add-open').click();
  assert.equal(b.tabs.get(1).url, app + '/#/candidates/cand_1', 'HyPlug shows the candidate');
  assert.equal(b.tabs.get(1).active, true);
});

test('the panel says who is already in HyPlug, or why not, and offers nothing without a signed-in HyPlug', async () => {
  const already = {status: 'duplicate', candidateId: 'cand_7', candidateName: 'Ana Lim', url: app + '/#/candidates/cand_7'};
  const dup = panel(companion({hyplug: hyplugSays({check: already})}));
  await settle(30);
  await dup.el('add-profile').click();
  assert.equal(dup.el('add-text').textContent, 'Already in HyPlug: Ana Lim');
  assert.equal(dup.el('add-result').className, 'result already');
  const role = panel(companion({hyplug: hyplugSays({check: {error: 'Your role cannot import CVs in HyPlug.'}})}));
  await settle(30);
  await role.el('add-profile').click();
  assert.equal(role.el('add-error').textContent, 'Your role cannot import CVs in HyPlug.');
  assert.equal(role.el('add-result').hidden, true);
  const out = panel(companion({hyplug: () => ({})}));
  await settle(30);
  assert.equal(out.el('add-profile').disabled, true);
  assert.match(out.el('add-hint').textContent, /Open HyPlug in a tab, signed in/);
  const feed = panel(companion({url: 'https://www.linkedin.com/feed/', hyplug: hyplugSays()}));
  await settle(30);
  assert.equal(feed.el('add').hidden, true, 'only on a profile');
});

test('the panel shows the step under way and Stop, which stops it', async () => {
  let holding = true;
  const b = companion({hyplug: hyplugSays(), hold: () => holding});
  const p = panel(b);
  await settle(30);
  const clicked = p.el('add-profile').click();
  await settle(30);
  assert.equal(p.el('add-profile').hidden, true);
  assert.equal(p.el('add-stop').hidden, false);
  assert.match(p.el('add-progress').textContent, /Asking HyPlug|Saving LinkedIn's PDF/);
  await p.el('add-stop').click();
  holding = false;
  await clicked;
  assert.match(p.el('add-error').textContent, /Stopped/);
  assert.equal(p.el('add-stop').hidden, true);
});

test("the panel's Add to HyPlug shows the profile though panel.js had its first answer before it loaded", async () => {
  const b = companion({hyplug: hyplugSays()});
  const chrome = {
    windows: {getCurrent: async () => ({id: 7})},
    runtime: {getManifest: () => ({version: '1.15.0'}), sendMessage: message => b.sendFrom(message, PANEL)},
    tabs: {onActivated: {addListener() {}}, onUpdated: {addListener() {}}, onRemoved: {addListener() {}}},
    storage: {onChanged: {addListener() {}}},
  };
  const p = page(chrome, ['dock.js', 'panel.js'], {clearInterval: () => {}});
  await settle(30); // the first answer came: shown by panel.js alone
  assert.equal(p.el('profile-name').textContent, 'Ana Lim');
  p.el('add').hidden = true; // as panel.html has it
  vm.runInContext(readFileSync(new URL('../panelimport.js', import.meta.url), 'utf8'), p.context);
  assert.equal(p.el('add').hidden, false);
  assert.equal(p.el('add-profile').disabled, false);
});
