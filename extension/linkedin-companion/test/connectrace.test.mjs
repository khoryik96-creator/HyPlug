// Connect + note, the worker's guards (1.16.0, after review): two clicks at
// once never both run; the tab is looked at again just before the run; a
// Stop pressed before the run began holds; a run whose page never answered
// (the tab reloaded mid-run) or whose note could not be kept is still
// counted, so the caps, the gap and "never twice" hold; an emptied note
// limit is refused, never a 1-character note.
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
