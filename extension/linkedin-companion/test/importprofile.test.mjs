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

/** The panel's click: started at once with the profile it shows, then followed until it ends; its outcome. */
async function add(b, url = profile) {
  const started = await send(b, 'importProfile', {url});
  if (started.error) return started;
  assert.equal(started.result.started, true);
  for (let round = 0; round < 500; round++) {
    const now = (await send(b, 'importStatus')).result;
    if (!now.busy) {
      assert.equal(now.last.id, started.result.id, 'the outcome of this one');
      return now.last.error ? {error: now.last.error} : {result: now.last.result};
    }
    await settle(5);
  }
  throw Error('it never ended');
}

test("adds the profile in front: HyPlug checked, LinkedIn's PDF handed to it with the address, the answer shown", async () => {
  const b = companion({hyplug: hyplugSays()});
  assert.deepEqual((await add(b)).result, {status: 'created', name: 'Ana Lim', url: app + '/#/candidates/cand_1', why: ''});
  assert.deepEqual(asked(b, 'importCheck').map(a => [a.tabId, a.linkedinUrl]), [[1, profile]], 'asked first, by its own address');
  const [handed] = asked(b, 'import');
  assert.deepEqual({...handed, file: {...handed.file, data: atob(handed.file.data)}}, {
    tabId: 1, frameId: 0, step: 'import', what: 'cv', from: 'linkedin', linkedinUrl: profile,
    file: {name: 'LinkedIn - Ana Lim.pdf', type: 'application/pdf', data: pdf},
  });
  assert.deepEqual([...b.tabs.keys()].sort((x, y) => x - y), [1, 20], 'its background tab closed; the recruiter\'s stays');
  assert.equal(b.tabs.get(20).active, true, 'the recruiter stays on the profile');
  const {last} = (await send(b, 'importStatus')).result;
  assert.deepEqual({...last, id: typeof last.id}, {id: 'string', url: profile, result: {status: 'created', name: 'Ana Lim', url: app + '/#/candidates/cand_1', why: ''}});
  assert.equal((await b.send({action: 'status'})).result.busy, false, 'the one-read lock is free again');
});

test('refuses a tab that is not a profile, and a window it cannot tell; nothing is saved', async () => {
  for (const url of ['https://www.linkedin.com/feed/', profile + '/details/experience/', 'https://example.test/in/ana-lim-example']) {
    const b = companion({url, hyplug: hyplugSays()});
    assert.match((await add(b)).error, /Open a person's LinkedIn profile in this tab first/, url);
    assert.equal(b.tabs.size, 2, 'no tab opened');
    assert.equal(asked(b, 'importCheck').length, 0);
  }
  const b = companion({hyplug: hyplugSays()});
  assert.match((await b.sendFrom({action: 'importProfile', args: {}}, PANEL)).error, /could not tell which window/);
});

test('says to open HyPlug when no tab has it, and to sign in when it does not answer ready', async () => {
  const none = companion({hyplug: hyplugSays()});
  none.tabs.delete(1);
  assert.match((await add(none)).error, /Open HyPlug in a tab \(signed in\)/);
  const out = companion({hyplug: () => ({})});
  assert.match((await add(out)).error, /Sign in to HyPlug in its tab/);
  assert.equal(out.tabs.size, 2, 'no PDF saved');
});

test('a profile already in HyPlug, or a role that may not import, is said at once: no PDF is saved', async () => {
  const already = {status: 'duplicate', candidateId: 'cand_7', candidateName: 'Ana Lim', url: app + '/#/candidates/cand_7'};
  const b = companion({hyplug: hyplugSays({check: already})});
  assert.deepEqual((await add(b)).result, {status: 'duplicate', name: 'Ana Lim', url: app + '/#/candidates/cand_7', why: ''});
  assert.equal(asked(b, 'import').length, 0);
  assert.equal(b.tabs.size, 2);
  const role = companion({hyplug: hyplugSays({check: {error: 'Your role cannot import CVs in HyPlug.'}})});
  assert.equal((await add(role)).error, 'Your role cannot import CVs in HyPlug.');
  const old = companion({hyplug: (tabId, ask) => (ask.step === 'importReady' ? {ready: true} : null)}); // a HyPlug before 1.150.0
  assert.match((await add(old)).error, /HyPlug did not answer/);
});

test("HyPlug's answer is passed on in its own words, with a link only into that HyPlug", async () => {
  const elsewhere = companion({hyplug: hyplugSays({imported: {...added, url: 'https://evil.test/#/candidates/cand_1'}})});
  assert.equal((await add(elsewhere)).result.url, '');
  const failed = companion({hyplug: hyplugSays({imported: {error: 'No text could be read from this file.'}})});
  assert.equal((await add(failed)).error, 'No text could be read from this file.');
});

test('Stop ends it while the PDF is being saved: nothing is handed to HyPlug', async () => {
  let holding = true;
  const b = companion({hyplug: hyplugSays(), hold: () => holding});
  const running = add(b);
  await settle(30);
  const now = (await send(b, 'importStatus')).result;
  assert.deepEqual({...now, id: typeof now.id}, {busy: true, id: 'string', phase: 'pdf', url: profile, name: 'Ana Lim'});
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
  assert.match((await add(b)).error, /busy with another check/);
  holding = false;
  await theirs;
});

test('adds only the profile the panel shows: a tab changed since is refused, nothing is saved', async () => {
  const b = companion({hyplug: hyplugSays()});
  b.navigate(20, 'https://www.linkedin.com/in/budi-santoso-example'); // the recruiter moved on before the panel looked again
  assert.equal((await add(b, profile)).error, 'The tab changed: check the profile, then try again.');
  assert.equal((await add(b, '')).error, 'The tab changed: check the profile, then try again.', 'a click that names no profile');
  assert.equal(asked(b, 'importCheck').length, 0);
  assert.equal(b.tabs.size, 2, 'no PDF saved');
});

test("the click is answered at once and followed by status: no one message waits on HyPlug's read; Stop then says it cannot", async () => {
  let read;
  const reading = new Promise(resolve => { read = resolve; });
  const b = companion({hyplug: (tabId, ask) => (ask.step === 'import' ? reading : hyplugSays()(tabId, ask))});
  const started = await send(b, 'importProfile', {url: profile});
  assert.equal(started.result.started, true);
  for (let round = 0; round < 200 && (await send(b, 'importStatus')).result.phase !== 'hyplug'; round++) await settle(5);
  assert.equal((await send(b, 'importStatus')).result.phase, 'hyplug', 'the file is with HyPlug');
  assert.deepEqual((await send(b, 'importStop')).result, {stopping: false}, 'nothing to stop: HyPlug finishes it');
  read(added);
  await settle(10);
  const now = (await send(b, 'importStatus')).result;
  assert.equal(now.busy, false);
  assert.deepEqual([now.last.id, now.last.result.status], [started.result.id, 'created'], 'added all the same');
  assert.deepEqual((await send(b, 'importStop')).result, {stopping: false}, 'nothing running');
});

test('Stop while HyPlug is asked ends it at once, without waiting for HyPlug to answer', async () => {
  const b = companion({hyplug: (tabId, ask) => (ask.step === 'importCheck' ? new Promise(() => {}) : hyplugSays()(tabId, ask))});
  const running = add(b);
  await settle(20);
  assert.equal((await send(b, 'importStatus')).result.phase, 'check');
  assert.deepEqual((await send(b, 'importStop')).result, {stopping: true});
  assert.match((await running).error, /Stopped\. Nothing was added to HyPlug/);
  assert.equal(asked(b, 'import').length, 0);
  assert.equal((await b.send({action: 'status'})).result.busy, false, 'the one-read lock is free again');
});

/** panel.html with Add to HyPlug, talking to the worker as its own page. */
function panel(b) {
  const sent = [];
  const cleared = [];
  const chrome = {
    windows: {getCurrent: async () => ({id: 7})},
    runtime: {getManifest: () => ({version: '1.15.0'}), sendMessage: message => { sent.push(message.action); return b.sendFrom(message, PANEL); }},
    tabs: {onActivated: {addListener() {}}, onUpdated: {addListener() {}}, onRemoved: {addListener() {}}},
    storage: {onChanged: {addListener() {}}},
  };
  const p = page(chrome, ['dock.js', 'panel.js', 'panelimport.js'], {clearInterval: id => { cleared.push(id); }}); // repeating timers are kept, not run
  return {...p, sent, cleared};
}

/** The panel's rounds (its repeating timer) run until it shows what done() waits for. */
async function until(p, done) {
  for (let round = 0; round < 2000; round++) { // at LinkedIn's own pace when held: a few seconds
    if (done()) return;
    p.tick();
    await settle(5);
  }
  assert.fail('the panel never got there');
}

test('the panel adds the profile in front with one click, says who was added, and opens them in HyPlug', async () => {
  const b = companion({hyplug: hyplugSays()});
  const p = panel(b);
  await settle(30);
  assert.equal(p.el('add').hidden, false);
  assert.equal(p.el('add-profile').disabled, false);
  await p.el('add-profile').click();
  await until(p, () => !p.el('add-result').hidden);
  assert.equal(p.el('add-text').textContent, 'Added: Ana Lim');
  assert.equal(p.el('add-profile').hidden, false, 'ready for the next one');
  assert.equal(p.el('add-progress').textContent, '');
  const before = b.tabs.get(1).url;
  await p.el('add-open').click();
  const opened = [...b.tabs.values()].find(t => t.url === app + '/#/candidates/cand_1');
  assert.ok(opened, 'HyPlug shows the candidate');
  assert.deepEqual([opened.active, opened.windowId, opened.openerTabId], [true, 7, 1], 'in a new tab beside HyPlug');
  assert.equal(b.tabs.get(1).url, before, "HyPlug's own tab is left as it was (nothing unsaved there is lost)");
});

test('the panel adds the profile it shows: when the tab has changed meanwhile, it says so and adds no one', async () => {
  const b = companion({hyplug: hyplugSays()});
  const p = panel(b);
  await settle(30);
  assert.equal(p.el('profile-name').textContent, 'Ana Lim');
  Object.assign(b.tabs.get(20), {url: 'https://www.linkedin.com/in/budi-santoso-example', title: 'Budi Santoso | LinkedIn'}); // not looked at again yet
  await p.el('add-profile').click();
  assert.equal(p.el('add-error').textContent, 'The tab changed: check the profile, then try again.');
  assert.equal(asked(b, 'importCheck').length, 0, 'no one asked for, no PDF saved');
  assert.equal(p.el('add-profile').hidden, false);
});

test('a panel opened while one runs follows it past more than one round, then shows how it ended and stops asking', async () => {
  let holding = true;
  const b = companion({hyplug: hyplugSays(), hold: () => holding});
  await send(b, 'importProfile', {url: profile}); // from a panel closed since
  await settle(30);
  const p = panel(b);
  await settle(30);
  assert.equal(p.el('add-profile').hidden, true, 'running: no second click');
  assert.match(p.el('add-progress').textContent, /Saving LinkedIn's PDF of Ana Lim/);
  p.tick();
  await settle(20);
  assert.match(p.el('add-progress').textContent, /Saving LinkedIn's PDF of Ana Lim/, 'still running after a round');
  holding = false;
  await until(p, () => !p.el('add-result').hidden);
  assert.equal(p.el('add-text').textContent, 'Added: Ana Lim');
  assert.equal(p.el('add-profile').hidden, false, 'the button is back');
  assert.equal(p.el('add-progress').textContent, '');
  assert.ok(p.cleared.includes(p.intervals.length), 'its rounds are stopped');
  const asks = p.sent.length;
  p.tick();
  await settle(10);
  assert.equal(p.sent.length, asks, 'nothing more is asked');
});

test('Stop clicked just as the file went to HyPlug: the panel says how it goes again, not Stopping', async () => {
  let read;
  const reading = new Promise(resolve => { read = resolve; });
  const b = companion({hyplug: (tabId, ask) => (ask.step === 'import' ? reading : hyplugSays()(tabId, ask))});
  const p = panel(b);
  await settle(30);
  await p.el('add-profile').click(); // the panel has not had a round yet: it still shows the first step and Stop
  for (let round = 0; round < 200 && (await send(b, 'importStatus')).result.phase !== 'hyplug'; round++) await settle(5);
  assert.equal(p.el('add-stop').hidden, false);
  await p.el('add-stop').click();
  assert.equal(p.el('add-progress').textContent, 'Asking HyPlug…', 'not "Stopping…": it cannot be stopped now');
  p.tick();
  await settle(10);
  assert.equal(p.el('add-progress').textContent, 'HyPlug is reading their profile…');
  assert.equal(p.el('add-stop').hidden, true);
  read(added);
  await until(p, () => !p.el('add-result').hidden);
  assert.equal(p.el('add-text').textContent, 'Added: Ana Lim');
});

test('the panel says who is already in HyPlug, or why not, and offers nothing without a signed-in HyPlug', async () => {
  const already = {status: 'duplicate', candidateId: 'cand_7', candidateName: 'Ana Lim', url: app + '/#/candidates/cand_7'};
  const dup = panel(companion({hyplug: hyplugSays({check: already})}));
  await settle(30);
  await dup.el('add-profile').click();
  await until(dup, () => !dup.el('add-result').hidden);
  assert.equal(dup.el('add-text').textContent, 'Already in HyPlug: Ana Lim');
  assert.equal(dup.el('add-result').className, 'result already');
  const role = panel(companion({hyplug: hyplugSays({check: {error: 'Your role cannot import CVs in HyPlug.'}})}));
  await settle(30);
  await role.el('add-profile').click();
  await until(role, () => role.el('add-error').textContent !== '');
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
  assert.equal(p.el('add-progress').textContent, 'Stopping…');
  assert.equal(p.el('add-stop').hidden, true);
  p.tick();
  await settle(10);
  assert.equal(p.el('add-progress').textContent, 'Stopping…', 'a round does not undo it');
  holding = false;
  await clicked;
  await until(p, () => p.el('add-error').textContent !== '');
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

test('Add to HyPlug sits in the profile card, under the LinkedIn address and in line with it; no Add | Connect tabs (1.16.1); Profile, Connect and Owl pages (1.20.0)', () => {
  const html = readFileSync(new URL('../panel.html', import.meta.url), 'utf8');
  const card = /<section class="who-row"[\s\S]*?<\/section>/.exec(html)[0];
  const at = id => card.indexOf(`id="${id}"`);
  for (const id of ['profile-name', 'profile-url', 'tab-state', 'add', 'add-profile', 'add-stop', 'add-progress', 'add-result', 'add-open', 'add-error', 'add-hint']) {
    assert.ok(at(id) > 0, `${id} is in the profile card`);
  }
  assert.ok(at('profile-url') < at('add') && at('add') < at('add-profile'), 'the button comes after the address');
  assert.ok(at('add-profile') < at('add-progress') && at('add-progress') < at('add-result') && at('add-result') < at('add-error'), 'how it goes, under the button');
  assert.match(card, /<button id="add-profile" type="button" class="add-btn">Add to HyPlug<\/button>/);
  for (const gone of ['id="tabs"', 'id="pane-add"', 'paneltabs.js', 'class="badge"', 'pane-empty']) assert.ok(!html.includes(gone), gone);
  // The owner's choice A (1.20.0): Profile (this card), Connect and Owl, each its own page, as tabs under the header.
  assert.deepEqual([...html.matchAll(/role="tab" id="tab-(\w+)"/g)].map(m => m[1]), ['profile', 'connect', 'owl']);
  assert.ok(html.indexOf('id="page-profile"') < html.indexOf('class="who-row"') && html.indexOf('class="who-row"') < html.indexOf('id="page-connect"'), 'the card is the Profile page');
  assert.ok(html.indexOf('id="page-connect"') < html.indexOf('id="pane-connect"') && html.indexOf('id="pane-connect"') < html.indexOf('id="page-owl"'), 'Connect + note is its own page');
  assert.ok(html.indexOf('id="page-owl"') < html.indexOf('id="pane-owl"'), 'and Owl its own');
  const css = readFileSync(new URL('../panel.css', import.meta.url), 'utf8');
  // In line with the name: the avatar (36) and its gap (10).
  assert.match(css, /\.avatar \{ width: 36px;/);
  assert.match(css, /\.person \{ display: flex; align-items: center; gap: 10px;/);
  assert.match(css, /\.add \{[^}]*padding-left: 46px;/);
  // Compact and soft, with a plus: Connect stays the one solid button.
  assert.match(css, /\.add-actions button \{ min-height: 32px; height: 32px;/);
  assert.match(css, /\.add-btn \{[^}]*background: var\(--brand-soft\); color: var\(--brand-ink\);/);
  assert.match(css, /\.add-btn::before \{[^}]*mask: var\(--i-plus\)/);
  assert.match(css, /\.who \.muted \{[^}]*text-overflow: ellipsis; white-space: nowrap; \}/, 'a long address ends in an ellipsis');
  assert.ok(!/\.seg\b|\.badge\b/.test(css), 'no tab styles left');
  assert.ok(!/body \{[^}]*min-width/.test(css), 'no minimum width: a panel narrower than it (a scroll bar, a zoom) was cut off on the right');
});

test('not on a profile, the card says so and has no Add button; a run already going still shows how it goes there', async () => {
  let holding = true;
  const b = companion({hyplug: hyplugSays(), hold: () => holding});
  const p = panel(b);
  await settle(30);
  assert.deepEqual([p.el('profile').hidden, p.el('add').hidden, p.el('add-profile').hidden], [false, false, false]);
  const clicked = p.el('add-profile').click();
  await settle(30);
  Object.assign(b.tabs.get(20), {url: 'https://www.linkedin.com/feed/', title: 'Feed | LinkedIn'}); // the recruiter moved on
  await p.context.hyplugPanel.refresh();
  assert.equal(p.el('profile').hidden, true);
  assert.match(p.el('tab-state').textContent, /not a person's profile/);
  assert.equal(p.el('add').hidden, false, 'the run still going is shown');
  assert.equal(p.el('add-profile').hidden, true, 'with no Add button');
  const html = readFileSync(new URL('../panel.html', import.meta.url), 'utf8');
  assert.ok(html.indexOf('id="profile"') < html.indexOf('id="add"'), '#add comes after #profile, so #profile[hidden] ~ .add reaches it');
  assert.match(readFileSync(new URL('../panel.css', import.meta.url), 'utf8'), /#profile\[hidden\] ~ \.add \{ padding-left: 0;/, 'with no name beside it, it loses the indent');
  assert.notEqual(p.el('add-progress').textContent, '');
  holding = false;
  await clicked;
  await until(p, () => p.el('add').hidden);
  assert.equal(p.el('add-progress').textContent, '');
  const feed = panel(companion({url: 'https://www.linkedin.com/feed/', hyplug: hyplugSays()}));
  await settle(30);
  assert.deepEqual([feed.el('profile').hidden, feed.el('add').hidden], [true, true], 'never an Add button off a profile');
  assert.match(feed.el('tab-state').textContent, /not a person's profile/);
});
