// Connect + note, the worker's guards (1.16.0, after review): two clicks at
// once never both run; the tab is looked at again just before the run; a
// Stop pressed before the run began holds; a run whose page never answered
// (the tab reloaded mid-run) or whose note could not be kept is still
// counted, so the caps, the gap and "never twice" hold; an emptied note
// limit is refused, never a 1-character note; a "try again" answer may be
// retried the same day, counted once, and a retry that pressed nothing puts
// the first run back; a run the worker lost (restarted) reads as unknown;
// Clear history mid-run keeps the person being invited; any section of a
// profile is that profile, on www.linkedin.com only (another LinkedIn host is
// said, not tried); whose name the tab's title gives.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {browser, plain} from './browser.mjs';

const PANEL = {id: 'companion', url: 'chrome-extension://companion/panel.html'};
const ana = 'https://www.linkedin.com/in/ana-lim-example';
const ben = 'https://www.linkedin.com/in/ben-ong-example';
const filled = {ok: true, step: 'filled', reason: 'Note filled: check it and press Send on LinkedIn.', clicked: true};

/** The worker; onFiles(injection) runs while the connect files are injected, answer(injection) is the run's. */
function setup({answer = () => filled, onFiles = () => {}} = {}) {
  const b = browser();
  const injected = [];
  b.context.chrome.scripting.executeScript = async inj => {
    injected.push(inj);
    if (inj.files) { await onFiles(inj); return [{}]; }
    if (inj.args?.length !== 2) return [{}];
    return [{result: await answer(inj)}];
  };
  const panel = (action, args = {}, windowId = 7) => b.sendFrom({action, args: {windowId, ...args}}, PANEL).then(plain);
  const show = (url, windowId = 7, id = 20) => {
    for (const t of b.tabs.values()) if (t.windowId === windowId) t.active = false;
    b.tabs.set(id, {id, url, title: 'Ana Lim | LinkedIn', status: 'complete', active: true, windowId, groupId: -1});
  };
  const runs = () => injected.filter(i => i.args?.length === 2).length;
  const log = async () => plain((await b.context.chrome.storage.local.get('hyplugLiInvites')).hyplugLiInvites) || [];
  return {b, injected, panel, show, runs, log};
}

test('two clicks at once (two windows) never both run: one is refused before anything is read', async () => {
  const {panel, show, runs, injected} = setup();
  show(ana, 7, 20);
  show(ana, 8, 30); // the same person in front in a second window
  const both = await Promise.all([panel('connect', {note: 'Hi'}, 7), panel('connect', {note: 'Hi'}, 8)]);
  assert.equal(runs(), 1, JSON.stringify(both));
  assert.equal(injected.filter(i => i.files).length, 1);
  assert.equal(both.filter(r => /Already connecting/.test(r.error || '')).length, 1);
  assert.equal(both.filter(r => r.result?.step === 'filled').length, 1);
});

test('the tab went to another page (or another tab came to the front) before the run: nothing is run or counted', async () => {
  for (const change of [tab => { tab.url = 'https://www.linkedin.com/search/results/people/?keywords=sap'; },
    tab => { tab.url = ben; }, tab => { tab.active = false; }]) {
    const {b, panel, show, runs, log} = setup({onFiles: () => change(b.tabs.get(20))});
    show(ana);
    const r = (await panel('connect', {note: 'Hi'})).result;
    assert.equal(r.step, 'moved', JSON.stringify(r));
    assert.equal(runs(), 0, 'the run never reached the page');
    assert.deepEqual(await log(), [], 'nothing counted, nobody remembered');
  }
  // Unchanged, the run gets the profile it was checked for (the page checks it again before each press).
  const {panel, show, injected} = setup();
  show(ana + '/?miniProfileUrn=x');
  await panel('connect', {note: 'Hi'});
  assert.equal(plain(injected.at(-1).args)[1].profile, ana);
});

test('Stop pressed before the run began: the run is never called, nothing is pressed or counted', async () => {
  let panelRef;
  let once = true;
  const ctx = setup({onFiles: async () => { if (once) { once = false; assert.deepEqual((await panelRef('connectStop')).result, {stopping: true}); } }});
  const {panel, show, runs, log, injected} = ctx;
  panelRef = panel;
  show(ana);
  const r = (await panel('connect', {note: 'Hi'})).result;
  assert.deepEqual(r, {ok: false, step: 'stopped', reason: 'Stopped before anything was pressed.'});
  assert.equal(runs(), 0);
  assert.deepEqual(await log(), []);
  const stopper = injected.find(i => i.args?.length === 1);
  assert.equal(stopper.target.tabId, 20, "told to the run's tab too");
  const {b} = ctx;
  delete b.context.hyplugLiConnect;
  stopper.func(...stopper.args); // what Chrome runs in the tab: works before any connect file was injected
  assert.deepEqual(plain(b.context.hyplugLiConnect), {stopFor: stopper.args[0], stopped: true});
  assert.equal((await panel('connect', {note: 'Hi'})).result.step, 'filled', 'the next click runs');
});

test('the tab reloaded mid-run (no answer): counted and remembered, so the gap, the caps and "never twice" hold', async () => {
  for (const answer of [() => { throw new Error('Frame with ID 0 was removed.'); }, () => undefined]) {
    const {panel, show, runs, log} = setup({answer});
    show(ana);
    const r = await panel('connect', {note: 'Hi'});
    assert.match(r.error, /Connect may have been pressed, so it is counted/);
    assert.doesNotMatch(r.error, /Reload it and try again/);
    const [entry] = await log();
    assert.deepEqual([entry.url, entry.step, entry.counted], [ana, 'unknown', true]);
    const s = (await panel('connectState')).result;
    assert.deepEqual(s.counts, {today: 1, week: 1});
    assert.equal(s.refusal.code, 'gap', 'an immediate second click waits');
    await panel('connectSettings', {gap: 0});
    assert.match((await panel('connect')).error, /Connect may have been pressed for this person .* never invites anyone twice/);
    assert.equal(runs(), 1);
  }
});

test('a run is entered before it reaches the page; only an answer showing nothing was pressed drops it', async () => {
  let seen = null;
  const {panel, show, log} = setup({answer: async () => { seen = await log(); return {ok: false, step: 'find-connect', reason: 'No Connect button found.'}; }});
  show(ana);
  assert.equal((await panel('connect', {note: 'Hi'})).result.step, 'find-connect');
  assert.deepEqual(seen.map(e => [e.url, e.step, e.counted]), [[ana, 'running', true]], 'counted while it runs');
  assert.deepEqual(await log(), [], 'nothing pressed: dropped');
  const errored = setup({answer: () => ({ok: false, step: 'page-error', clicked: true, reason: 'The LinkedIn page did not let the companion finish: x'})});
  errored.show(ana);
  await errored.panel('connect');
  assert.deepEqual((await errored.log()).map(e => [e.step, e.counted]), [['page-error', true]], 'an error after Connect: counted');
});

test('the log could not be kept after the run: said as such, and the run stays counted', async () => {
  const {b, panel, show, log} = setup();
  show(ana);
  const set = b.context.chrome.storage.local.set;
  let calls = 0;
  b.context.chrome.storage.local.set = async values => { if (++calls === 2) throw new Error('QUOTA_BYTES quota exceeded'); return set(values); };
  const r = await panel('connect', {note: 'Hi'});
  assert.match(r.error, /Connect ran, but the companion could not keep a note of it \(QUOTA_BYTES/);
  assert.doesNotMatch(r.error, /Could not reach the LinkedIn tab/);
  assert.deepEqual((await log()).map(e => [e.url, e.counted]), [[ana, true]]);
  assert.equal((await panel('connectState')).result.refusal.code, 'gap');
});

test('an emptied, 0, negative or worded note limit is refused and changes nothing (never a 1-character note)', async () => {
  const {b, panel} = setup();
  await panel('connectSettings', {noteCap: 250});
  for (const value of ['', '0', '-4', 'lots', '2.5', 0]) {
    assert.match((await panel('connectSettings', {noteCap: value})).error, /note limit: a whole number of 1 or more/, JSON.stringify(value));
  }
  assert.equal((await panel('connectState')).result.settings.noteCap, 250);
  assert.equal((await panel('connectSettings', {noteCap: '1'})).result.settings.noteCap, 1, 'a 1 typed on purpose is kept');
  await b.context.chrome.storage.local.set({hyplugLiConnectSettings: {noteCap: ''}});
  assert.equal((await panel('connectState')).result.settings.noteCap, 300, 'an unreadable saved limit is the default');
});

test('"try again" is allowed: a run that pressed Connect but stopped short may be retried the same day, counted once', async () => {
  for (const step of ['note-field', 'note-fill', 'connect-dialog', 'send-check', 'stopped', 'moved', 'page-error']) {
    let answer = {ok: false, step, clicked: true, reason: "Press 'Add a note' on LinkedIn, then try again."};
    const {panel, show, runs, log} = setup({answer: () => answer});
    show(ana);
    assert.equal((await panel('connect', {note: 'Hi'})).result.step, step);
    const s = (await panel('connectState')).result;
    assert.equal(s.refusal, null, step + ': the retry is not refused (no "never twice", no gap for this person)');
    assert.deepEqual(s.counts, {today: 1, week: 1});
    answer = filled;
    assert.equal((await panel('connect', {note: 'Hi'})).result.step, 'filled', step);
    assert.equal(runs(), 2);
    assert.deepEqual((await log()).map(e => [e.url, e.step, e.counted]), [[ana, 'filled', true]], 'the retry took its place: counted once');
    // Another person still waits for the gap.
    show(ben, 7, 21);
    assert.equal((await panel('connectState')).result.refusal.code, 'gap');
    await panel('connectSettings', {gap: 0});
    show(ana, 7, 22);
    assert.match((await panel('connect')).error, /never invites anyone twice/, 'filled: never again');
  }
});

test('a retry that pressed nothing (Pending, another person showing, moved, stopped) puts the first run back: still counted', async () => {
  for (const step of ['note-field', 'send-check']) {
    for (const second of [{step: 'find-connect', pending: true}, {step: 'profile-mismatch'}, {step: 'find-connect'}, {step: 'stopped'}]) {
      const answers = [{ok: false, step, clicked: true, reason: 'Try again.'}, {ok: false, reason: 'x', ...second}, {ok: false, step: 'profile-mismatch', reason: 'x'}];
      const {panel, show, runs, log} = setup({answer: () => answers.shift()});
      const label = step + ' then ' + JSON.stringify(second);
      show(ana);
      await panel('connect', {note: 'Hi'});
      const [first] = await log();
      await panel('connect', {note: 'Hi'}); // the recruiter pressed Send by hand: LinkedIn shows Pending (or nothing pressed)
      await panel('connect', {note: 'Hi'}).catch(() => {});
      const entries = await log();
      assert.equal(entries.length, 1, label + ': ' + JSON.stringify(entries));
      assert.deepEqual([entries[0].url, entries[0].at, entries[0].counted], [ana, first.at, true], label + ': the first run stands');
      if (second.pending) assert.equal(entries[0].step, 'pending', label + ': Pending said on it');
      const s = (await panel('connectState')).result;
      assert.deepEqual(s.counts, {today: 1, week: 1}, label);
      show(ben, 7, 21);
      assert.equal((await panel('connectState')).result.refusal.code, 'gap', label + ': another person still waits for the gap');
      assert.ok(runs() >= 2, label);
    }
  }
});

test("a 'running' entry no run owns (the worker restarted mid-run) says Connect may have been pressed, not \"running now\"", async () => {
  const {b, panel, show, runs} = setup();
  await panel('connectSettings', {gap: 0});
  await b.context.chrome.storage.local.set({hyplugLiInvites: [{url: ana, at: Date.now() - 60000, step: 'running', counted: true, run: '1-1'}]});
  show(ana);
  const s = (await panel('connectState')).result;
  assert.equal(s.running, false);
  assert.match(s.refusal.message, /Connect may have been pressed for this person .* check LinkedIn, then Clear history allows it again/);
  assert.doesNotMatch(s.refusal.message, /running for this person now/);
  assert.deepEqual(s.profile.invited.step, 'unknown');
  assert.match((await panel('connect')).error, /Connect may have been pressed for this person/);
  assert.equal(runs(), 0);
  assert.deepEqual(s.counts, {today: 1, week: 1}, 'still counted');
});

test('Clear history while a run is in flight: the person being invited is still remembered', async () => {
  let release;
  const {panel, show, log} = setup({answer: () => new Promise(resolve => { release = resolve; })});
  show(ana);
  const run = panel('connect', {note: 'Hi'});
  while (!release) await new Promise(resolve => { setTimeout(resolve, 5); });
  await panel('connectClearHistory');
  release({ok: true, step: 'sent', clicked: true, sendPressed: true});
  assert.equal((await run).result.step, 'sent');
  assert.deepEqual((await log()).map(e => [e.url, e.step, e.counted]), [[ana, 'sent', true]]);
  await panel('connectSettings', {gap: 0});
  assert.match((await panel('connect')).error, /never invites anyone twice/, 'never twice holds for them');
});

test('never retried: a run that filled the note, sent or left the invitation open; or a "try again" from another day', async () => {
  for (const step of ['filled', 'sent', 'connect-no-note', 'send-unconfirmed']) {
    const {panel, show, runs} = setup({answer: () => ({ok: true, step, clicked: true})});
    await panel('connectSettings', {gap: 0});
    show(ana);
    await panel('connect', {note: 'Hi'});
    assert.match((await panel('connect')).error, /never invites anyone twice/, step);
    assert.equal(runs(), 1);
  }
  const {b, panel, show} = setup();
  await b.context.chrome.storage.local.set({hyplugLiInvites: [{url: ana, at: Date.now() - 2 * 86400000, step: 'note-field', counted: true}]});
  show(ana);
  assert.match((await panel('connect')).error, /never invites anyone twice/);
});

test("another LinkedIn host (no permission there) is said up front, never tried: open it on www.linkedin.com", async () => {
  for (const url of ['https://uk.linkedin.com/in/Ana-Lim-Example', 'https://linkedin.com/in/ana-lim-example?trk=x']) {
    const {panel, show, injected, log} = setup();
    show(url);
    const s = (await panel('connectState')).result;
    assert.equal(s.refusal.code, 'host', url);
    assert.match(s.refusal.message, /only on www\.linkedin\.com: open this profile there/);
    assert.match((await panel('connect', {note: 'Hi'})).error, /only on www\.linkedin\.com/, url);
    assert.deepEqual([injected.length, (await log()).length], [0, 0], url + ': nothing injected or counted');
  }
});

test("any section of a profile is that profile; a member-id address waits for the person's own", async () => {
  for (const url of [ana + '/details/experience/', ana + '/overlay/contact-info/', 'https://www.linkedin.com/in/Ana-Lim-Example', ana + '?trk=x']) {
    const {panel, show, injected} = setup();
    show(url);
    assert.equal((await panel('connect', {note: 'Hi'})).result.step, 'filled', url);
    assert.equal(plain(injected.at(-1).args)[1].profile, ana, url);
  }
  const {b, panel, show, injected, log} = setup();
  show('https://www.linkedin.com/in/ACoAABcdEfG');
  setTimeout(() => { b.tabs.get(20).url = ana + '/'; }, 300); // LinkedIn puts the person's own address in
  assert.equal((await panel('connect', {note: 'Hi'})).result.step, 'filled');
  assert.equal(plain(injected.at(-1).args)[1].profile, ana);
  assert.deepEqual((await log()).map(e => e.url), [ana], 'remembered by their own address');
});

test("whose name the title gives goes with the run; a title still the last person's is passed as stale", async () => {
  const {b, panel, show, injected} = setup();
  show(ben);
  b.tabs.get(20).title = 'Ana Lim | LinkedIn';
  b.navigate(20, ana); // LinkedIn changed the address; the title is still the last person's
  await panel('connect', {note: 'Hi'});
  const opts = plain(injected.at(-1).args)[1];
  assert.deepEqual([opts.expectName, opts.staleTitle], [undefined, 'Ana Lim | LinkedIn']);
});

test('how long ago the address changed, and whose page the tab showed before, go with the run (companion 1.25.4)', async () => {
  const {b, panel, show, injected} = setup();
  show(ben);
  Object.assign(b.tabs.get(20), {title: 'Ben Ong | LinkedIn'});
  await panel('panelState');
  b.navigate(20, ana);
  await panel('connect', {note: 'Hi'});
  const {since, lastName, lastSlug, staleTitle} = plain(injected.at(-1).args)[1];
  assert.ok(since >= 0 && since < 5000, String(since));
  assert.deepEqual([lastName, lastSlug, staleTitle], ['Ben Ong', 'ben-ong-example', 'Ben Ong | LinkedIn']);
});

test("a member number goes with the run only when the last name was read there: else that name is somebody else's", async () => {
  const number = 'https://www.linkedin.com/in/ACoAABcdEfG';
  for (const [title, want] of [['Ana Lim | LinkedIn', ['Ana Lim', 'acoaabcdefg']], [null, ['Ben Ong', undefined]]]) {
    const {b, panel, show, injected} = setup();
    show(ben);
    Object.assign(b.tabs.get(20), {title: 'Ben Ong | LinkedIn'});
    await panel('panelState');
    b.navigate(20, number);
    if (title) { b.tabs.get(20).title = title; b.listeners.updated.forEach(f => f(20, {title}, {...b.tabs.get(20)})); }
    b.navigate(20, ana);
    await panel('connect', {note: 'Hi'});
    const {lastName, lastSlug} = plain(injected.at(-1).args)[1];
    assert.deepEqual([lastName, lastSlug], want, String(title));
  }
});

test("the title of a search, a post or a job ad is never the last person's name: she is found by searching her own", async () => {
  const search = 'https://www.linkedin.com/search/results/people/?keywords=ana%20lim';
  const visit = async steps => {
    const {b, panel, show, injected} = setup();
    show('https://www.linkedin.com/feed/');
    b.tabs.get(20).title = 'Feed | LinkedIn';
    await panel('panelState');
    for (const [url, title] of steps) {
      b.navigate(20, url);
      if (title) { b.tabs.get(20).title = title; b.listeners.updated.forEach(f => f(20, {title}, {...b.tabs.get(20)})); }
    }
    await panel('connect', {note: 'Hi'});
    const {lastName, expectName, staleTitle} = plain(injected.at(-1).args)[1];
    return {lastName, expectName, staleTitle};
  };
  const hers = [ana, 'Ana Lim | LinkedIn'], his = [ben, 'Ben Ong | LinkedIn'], is = 'Ana Lim';
  for (const [url, title] of [[search, '"ana lim" | Search | LinkedIn'], [search, 'ana lim maju | Search | LinkedIn'],
    ['https://www.linkedin.com/feed/update/urn:li:activity:1/', 'Ana Lim on LinkedIn: We are hiring'], ['https://www.linkedin.com/jobs/view/123/', 'Finance Manager | Ana Lim | LinkedIn']]) {
    assert.deepEqual(await visit([[url, title], hers]), {lastName: '', expectName: is, staleTitle: undefined}, title);
    assert.deepEqual(await visit([his, [url, title], hers]), {lastName: '', expectName: is, staleTitle: undefined}, 'nor the person before the search');
  }
  // A page LinkedIn never drew (its title never came) is no page between: the card may still be his.
  assert.deepEqual(await visit([his, [search, ''], hers]), {lastName: 'Ben Ong', expectName: is, staleTitle: undefined});
  assert.deepEqual(await visit([his, [search, ''], [ana, '']]), {lastName: 'Ben Ong', expectName: undefined, staleTitle: 'Ben Ong | LinkedIn'});
  // Back on her own page from one: she is not her own last person.
  assert.deepEqual(await visit([hers, ['https://www.linkedin.com/feed/', ''], [ana, '']]), {lastName: '', expectName: is, staleTitle: undefined});
  const other = 'https://www.linkedin.com/in/xk29-qz';
  assert.deepEqual(await visit([hers, [other, ''], [ana, '']]), {lastName: is, expectName: is, staleTitle: undefined}, 'another person between may have her name');
  assert.deepEqual(await visit([hers, ['https://www.linkedin.com/feed/', ''], [ana, ''], [ben, '']]), {lastName: is, expectName: undefined, staleTitle: 'Ana Lim | LinkedIn'}, 'but the next one\'s');
});
