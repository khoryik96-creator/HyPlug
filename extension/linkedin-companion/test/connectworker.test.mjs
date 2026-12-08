// Connect + note, the worker's side (1.16.0): only the companion's own panel,
// only the panel window's tab in front and only a person's profile; the
// rails the recruiter sets (any whole number, no maximum; the defaults; the
// note while looser than them; back to the defaults); the caps and the gap
// counted; a profile never invited twice (Pending too); LinkedIn's stop
// signs stopping the day (or, for one person's, only that person); any
// section of a profile (on www.linkedin.com); Stop; Clear history.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {app, browser, plain} from './browser.mjs';

const PANEL = {id: 'companion', url: 'chrome-extension://companion/panel.html'};
const ana = 'https://www.linkedin.com/in/ana-lim-example';
const filled = {ok: true, step: 'filled', reason: 'Note filled: check it and press Send on LinkedIn.', clicked: true};

/** The worker with a LinkedIn page that answers each run with answer(injection), the injections kept. */
function setup(answer = () => filled, opts = {}) {
  const b = browser(opts);
  const injected = [];
  b.context.chrome.scripting.executeScript = async inj => {
    injected.push(inj);
    if (inj.files || inj.args?.length !== 2) return [{}];
    return [{result: await answer(inj)}];
  };
  const panel = (action, args = {}) => b.sendFrom({action, args: {windowId: 7, ...args}}, PANEL).then(plain);
  const show = (url, windowId = 7, id = 20) => {
    for (const t of b.tabs.values()) if (t.windowId === windowId) t.active = false;
    b.tabs.set(id, {id, url, title: 'Ana Lim | LinkedIn', status: 'complete', active: true, windowId, groupId: -1});
  };
  const stored = async key => plain((await b.context.chrome.storage.local.get(key))[key]);
  const runs = () => injected.filter(i => i.args?.length === 2).length;
  return {b, injected, panel, show, stored, runs};
}

test('the defaults: 20 a day, 80 in 7 days, 60 seconds apart, a 300-character note, Auto-send off', async () => {
  const {panel, show} = setup();
  show(ana);
  const s = (await panel('connectState')).result;
  assert.deepEqual(s.settings, {daily: 20, weekly: 80, gap: 60, noteCap: 300, autoSend: false});
  assert.deepEqual(s.defaults, {daily: 20, weekly: 80, gap: 60});
  assert.deepEqual(s.above, []);
  assert.deepEqual(s.counts, {today: 0, week: 0});
  assert.equal(s.refusal, null);
  assert.deepEqual(s.profile, {invited: null});
});

test('any whole number the recruiter types is used, however high, with a note (never a block) above the defaults', async () => {
  const {panel, show, runs} = setup();
  const set = async args => (await panel('connectSettings', args)).result.settings;
  assert.deepEqual(await set({daily: '1000000', weekly: 99999999999, gap: '0'}), {daily: 1000000, weekly: 99999999999, gap: 0, noteCap: 300, autoSend: false});
  assert.equal((await set({daily: '123456789012345678901234567890'})).daily, 1.2345678901234568e29, 'never cut down');
  assert.deepEqual((await panel('connectState')).result.above, ['daily', 'weekly', 'gap']);
  for (let i = 0; i < 25; i++) { // past the default 20 a day, with no wait between
    show(`https://www.linkedin.com/in/person-${i}`);
    assert.equal((await panel('connect', {note: 'Hi {name}'})).result?.step, 'filled');
  }
  assert.equal(runs(), 25);
  assert.deepEqual((await panel('connectState')).result.counts, {today: 25, week: 25});
  await set({daily: 1, weekly: 1, gap: 86400});
  assert.deepEqual((await panel('connectState')).result.above, [], 'stricter than the defaults: no note');
});

test('anything but a whole number is said and changes nothing: a cap below 1, a negative gap, a fraction, words', async () => {
  const {panel} = setup();
  await panel('connectSettings', {daily: 35});
  for (const [args, said] of [[{daily: '0'}, /a day: 1 or more/], [{weekly: '2.5'}, /in 7 days: 1 or more/], [{gap: '-3'}, /between invitations: 0 or more/],
    [{daily: 'lots'}, /a day/], [{daily: ''}, /a day/], [{gap: 1.5}, /between/]]) {
    const reply = await panel('connectSettings', args);
    assert.match(reply.error, said, JSON.stringify(args));
  }
  assert.deepEqual((await panel('connectState')).result.settings, {daily: 35, weekly: 80, gap: 60, noteCap: 300, autoSend: false});
});

test('Back to the defaults puts the three limits back (the note limit and Auto-send stay)', async () => {
  const {panel} = setup();
  await panel('connectSettings', {daily: 500, weekly: 900, gap: 5, noteCap: 200, autoSend: true});
  const s = (await panel('connectSettings', {reset: true})).result;
  assert.deepEqual(s.settings, {daily: 20, weekly: 80, gap: 60, noteCap: 200, autoSend: true});
  assert.deepEqual(s.above, []);
  assert.equal((await panel('connectSettings', {noteCap: 99999})).result.settings.noteCap, 3000, "Kano's note limit stays 1 to 3000");
});

test('the daily cap, the 7-day cap and the gap are counted, and a run past them never reaches LinkedIn', async () => {
  const {b, panel, show, runs} = setup();
  await panel('connectSettings', {daily: 2, gap: 0});
  for (const who of ['a', 'b']) { show('https://www.linkedin.com/in/' + who); assert.equal((await panel('connect')).result.step, 'filled'); }
  show('https://www.linkedin.com/in/c');
  assert.match((await panel('connect')).error, /Today's limit is reached: 2 of 2/);
  assert.equal(runs(), 2);
  assert.equal((await panel('connectState')).result.refusal.code, 'daily');
  // Two days ago they count for the week, not today.
  const day = 86400000;
  const log = plain((await b.context.chrome.storage.local.get('hyplugLiInvites')).hyplugLiInvites).map(e => ({...e, at: e.at - 2 * day}));
  await b.context.chrome.storage.local.set({hyplugLiInvites: log});
  await panel('connectSettings', {weekly: 3});
  assert.deepEqual((await panel('connectState')).result.counts, {today: 0, week: 2});
  assert.equal((await panel('connect')).result.step, 'filled');
  show('https://www.linkedin.com/in/d');
  assert.match((await panel('connect')).error, /last 7 days is reached: 3 of 3/);
  // The gap: 60 s plus a random extra of up to half of it.
  await panel('connectSettings', {weekly: 100, daily: 100, gap: 60});
  const s = (await panel('connectState')).result;
  assert.equal(s.refusal.code, 'gap');
  assert.ok(s.refusal.waitMs > 55000 && s.refusal.waitMs <= 90000, String(s.refusal.waitMs));
  assert.match((await panel('connect')).error, /Wait \d+ s more: the gap between invitations is 60 s/);
  await panel('connectSettings', {gap: 0});
  assert.equal((await panel('connect')).result.step, 'filled', 'the recruiter may set no gap at all');
});

test('a profile is never invited twice; Pending on LinkedIn is remembered and said; Clear history forgets them, not the counts', async () => {
  let answer = filled;
  const {panel, show, runs, stored} = setup(() => answer);
  await panel('connectSettings', {gap: 0});
  show(ana + '/?miniProfileUrn=x');
  assert.equal((await panel('connect')).result.step, 'filled');
  show('https://www.linkedin.com/in/Ana-Lim-Example/');
  assert.match((await panel('connect')).error, /already opened an invitation to this person on .*never invites anyone twice/);
  assert.deepEqual((await panel('connectState')).result.profile.invited.step, 'filled');
  answer = {ok: false, step: 'find-connect', pending: true, reason: 'LinkedIn shows Pending: an invitation to this person was already sent.'};
  show('https://www.linkedin.com/in/ben-ong');
  assert.equal((await panel('connect')).result.step, 'find-connect');
  assert.match((await panel('connect')).error, /LinkedIn showed Pending/);
  assert.equal(runs(), 2);
  let s = (await panel('connectState')).result;
  assert.deepEqual([s.remembered, s.counts.today], [2, 1], 'Pending is remembered, not counted');
  s = (await panel('connectClearHistory')).result;
  assert.deepEqual([s.remembered, s.counts.today], [0, 1]);
  answer = filled;
  assert.equal((await panel('connect')).result.step, 'filled', 'forgotten: may be invited again');
  // Addresses, times and steps only: never the note.
  assert.ok(!JSON.stringify(await stored('hyplugLiInvites')).includes('Hi'), 'no note text kept');
  assert.deepEqual(Object.keys((await stored('hyplugLiInvites')).at(-1)).sort(), ['at', 'counted', 'jitter', 'step', 'url']);
});

test("LinkedIn's weekly limit and security dialogs stop the day with its words; Carry on anyway is the recruiter's", async () => {
  for (const [step, words] of [['weekly-limit', "You've reached the weekly invitation limit"], ['verification', "Let's do a quick security check"]]) {
    let answer = {ok: false, step, clicked: true, linkedin: words, reason: 'LinkedIn answered with a message of its own.'};
    const {panel, show, runs} = setup(() => answer);
    await panel('connectSettings', {gap: 0});
    show(ana);
    const r = (await panel('connect')).result;
    assert.deepEqual([r.ok, r.step, r.linkedin], [false, step, words]);
    let s = (await panel('connectState')).result;
    assert.deepEqual(s.stop, {step, linkedin: words});
    assert.deepEqual([s.counts.today, s.remembered], [0, 0], 'not sent: not counted, may be tried another day');
    show('https://www.linkedin.com/in/ben-ong');
    assert.match((await panel('connect')).error, new RegExp('Stopped for today: LinkedIn said "' + words.slice(0, 12)));
    assert.equal(runs(), 1);
    s = (await panel('connectCarryOn')).result;
    assert.equal(s.stop, null);
    answer = filled;
    assert.equal((await panel('connect')).result.step, 'filled');
  }
  const after = setup(() => ({ok: false, step: 'weekly-limit', clicked: true, sendPressed: true, linkedin: 'weekly invitation limit'}));
  after.show(ana);
  await after.panel('connect');
  assert.equal((await after.panel('connectState')).result.counts.today, 1, 'Send was pressed: counted');
});

test("LinkedIn's email and unable-to-send dialogs are about that person: remembered, not counted, and the next profile goes ahead", async () => {
  for (const [step, words, said] of [['email-required', 'Enter their email to connect', /wants their email/], ['unable', 'Unable to send invitation', /could not send an invitation/]]) {
    let answer = {ok: false, step, clicked: true, linkedin: words, reason: 'LinkedIn answered with a message of its own.'};
    const {panel, show, runs} = setup(() => answer);
    await panel('connectSettings', {gap: 0});
    show(ana);
    assert.deepEqual(((await panel('connect')).result).step, step);
    let s = (await panel('connectState')).result;
    assert.equal(s.stop, null, 'the day goes on');
    assert.deepEqual([s.counts.today, s.remembered, s.profile.invited.step], [0, 1, step]);
    assert.match(s.refusal.message, said, 'never tried again for this person');
    assert.match((await panel('connect')).error, said);
    answer = filled;
    show('https://www.linkedin.com/in/ben-ong');
    assert.equal((await panel('connect')).result.step, 'filled', 'another profile is invited');
    assert.equal(runs(), 2);
    s = (await panel('connectClearHistory')).result;
    show(ana);
    assert.equal((await panel('connectState')).result.refusal, null, 'Clear history allows it again');
  }
});

test('Connect injects the connect files, then one call, into the panel window\'s tab in front, with the saved Auto-send and note limit', async () => {
  const {panel, show, injected} = setup();
  show(ana, 9, 30); // another window's profile is never used
  show('https://www.linkedin.com/feed/', 7, 20);
  assert.match((await panel('connect')).error, /Open a person's LinkedIn profile/);
  show(ana, 7, 21);
  await panel('connectSettings', {autoSend: true, noteCap: 250});
  await panel('connect', {note: 'Hi {name}, keen to connect.'});
  assert.deepEqual(injected.map(i => i.target.tabId), [21, 21]);
  assert.deepEqual(plain(injected[0].files), ['connect/dom.js', 'connect/find.js', 'connect/note.js', 'connect/send.js', 'connect/page.js']);
  const [note, opts] = plain(injected[1].args);
  assert.equal(note, 'Hi {name}, keen to connect.');
  assert.deepEqual({...opts, run: typeof opts.run}, {autoSend: true, cap: 250, profile: ana, run: 'string', stopped: false, expectName: 'Ana Lim'},
    'the profile checked goes with it, and whose name its title gave');
});

test('refused from a tab, a framed copy or another extension, and on anything but a profile', async () => {
  const {b, show, runs} = setup();
  show(ana);
  for (const sender of [{id: 'companion', tab: {id: 1, windowId: 7, index: 0}, frameId: 0, origin: app, url: app + '/'},
    {...PANEL, tab: {id: 1, windowId: 7, index: 0}, frameId: 3}, {id: 'companion', url: 'chrome-extension://companion/popup.html'},
    {id: 'other', url: 'chrome-extension://other/panel.html'}]) {
    for (const action of ['connect', 'connectSettings', 'connectClearHistory']) {
      const reply = plain(await b.sendFrom({action, args: {windowId: 7, daily: 999}}, sender));
      assert.ok(reply.error, action + ' from ' + JSON.stringify(sender));
    }
  }
  assert.equal(runs(), 0);
  const panel = (args) => b.sendFrom({action: 'connect', args}, PANEL).then(plain);
  assert.match((await panel({})).error, /could not tell which window/);
  for (const url of ['https://www.linkedin.com/company/maju/', 'https://evil.test/in/ana', 'https://linkedin.com.evil.test/in/ana', 'http://www.linkedin.com/in/ana', 'chrome://extensions/']) {
    show(url);
    assert.match((await panel({windowId: 7})).error, /Open a person's LinkedIn profile/, url);
  }
  for (const url of ['https://www.linkedin.com/talent/profile/AEMAAA1', 'https://www.linkedin.com/sales/lead/ACwAAA1,NAME_SEARCH']) {
    show(url);
    assert.match((await panel({windowId: 7})).error, /Recruiter and Sales Navigator pages are not supported/, url);
    assert.equal((await b.sendFrom({action: 'connectState', args: {windowId: 7}}, PANEL)).result.where, 'recruiter');
  }
  assert.equal(runs(), 0);
  assert.equal((await b.sendFrom({action: 'connectState', args: {windowId: 7}}, PANEL)).result.settings.daily, 20, 'nothing was saved for them');
});

test('Stop ends the run in its tab at the next step; one run at a time', async () => {
  let release;
  const {b, panel, show, injected} = setup(() => new Promise(resolve => { release = resolve; }));
  show(ana);
  const run = panel('connect', {note: 'Hi'});
  await new Promise(r => { setTimeout(r, 20); });
  assert.equal((await panel('connectState')).result.running, true);
  show('https://www.linkedin.com/in/ben-ong', 7, 22);
  assert.match((await panel('connect')).error, /Already connecting/);
  assert.deepEqual((await panel('connectStop')).result, {stopping: true});
  const stopper = injected.at(-1);
  assert.equal(stopper.target.tabId, 20, 'the run\'s own tab');
  stopper.func(); // what Chrome runs in that tab: harmless where no run's files are
  b.context.hyplugLiConnect = {stopped: false};
  stopper.func();
  assert.equal(b.context.hyplugLiConnect.stopped, true);
  release({ok: false, step: 'stopped', clicked: true, reason: 'Stopped.'});
  assert.equal((await run).result.step, 'stopped');
  assert.equal((await panel('connectState')).result.running, false);
  assert.deepEqual((await panel('connectStop')).result, {stopping: false});
});
