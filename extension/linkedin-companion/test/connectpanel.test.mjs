// The side panel's Connect + note (1.16.0), the page against a real worker:
// the note's live count and limit, saved notes (save, choose, delete after
// asking), Connect on the profile in front with its result in plain words,
// Stop, the counts, the limits the recruiter types (any whole number, the
// note above the defaults, back to the defaults), LinkedIn's stop for the
// day and Clear history.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {browser} from './browser.mjs';
import {page, settle} from './page.mjs';

const PANEL = {id: 'companion', url: 'chrome-extension://companion/panel.html'};
const ana = 'https://www.linkedin.com/in/ana-lim-example';
const FILES = ['dock.js', 'panel.js', 'connect/panel.js', 'connect/panellimits.js'];

function setup(answer = () => ({ok: true, step: 'filled', clicked: true, reason: 'Note filled: check it and press Send on LinkedIn.'})) {
  const b = browser();
  const injected = [];
  b.context.chrome.scripting.executeScript = async inj => { injected.push(inj); return [{result: inj.args?.length === 2 ? await answer(inj) : undefined}]; };
  const events = {activated: [], updated: [], removed: [], changed: []};
  const asked = {confirm: [], yes: true};
  const chrome = {
    sidePanel: {open: async () => {}, close: async () => {}}, windows: {getCurrent: async () => ({id: 7})},
    runtime: {getManifest: () => ({version: '1.16.0'}), sendMessage: message => b.sendFrom(message, PANEL)},
    tabs: {onActivated: {addListener: f => events.activated.push(f)}, onUpdated: {addListener: f => events.updated.push(f)}, onRemoved: {addListener: f => events.removed.push(f)}},
    storage: {onChanged: {addListener: f => events.changed.push(f)}},
  };
  const p = page(chrome, FILES, {confirm: text => { asked.confirm.push(text); return asked.yes; }});
  const show = async url => {
    b.tabs.get(1).active = false;
    b.tabs.set(20, {id: 20, url, title: 'Ana Lim | LinkedIn', status: 'complete', active: true, windowId: 7, groupId: -1});
    events.activated.forEach(f => f({tabId: 20, windowId: 7}));
    await settle(300);
  };
  const fire = async (id, type, value) => {
    const el = p.el(id);
    if (value !== undefined) el.value = value;
    await Promise.all((el.listeners[type] || []).map(f => f({target: el})));
    await settle(30);
  };
  return {b, p, el: p.el, show, fire, injected, asked};
}

test('empty: the note count against 300, Auto-send off, the defaults, and Connect only on a profile', async () => {
  const {el, show} = setup();
  await settle(100);
  assert.equal(el('li-note-count').textContent, '0 / 300');
  assert.equal(el('li-note-text').maxLength, 300);
  assert.equal(el('li-autosend').checked, false);
  assert.equal(el('li-connect-btn').disabled, true);
  assert.equal(el('li-where').textContent, '', 'not a profile: the profile row says so, nothing here');
  assert.equal(el('li-today').textContent, '0 of 20');
  assert.equal(el('li-week').textContent, '0 of 80');
  assert.equal(el('li-limits-sum').textContent, '20 a day · 80 in 7 days · 60 s apart');
  assert.deepEqual([el('li-daily').value, el('li-weekly').value, el('li-gap').value], ['20', '80', '60']);
  assert.equal(el('li-above').hidden, true);
  assert.equal(el('li-stopday').hidden, true);
  await show(ana);
  assert.equal(el('li-connect-btn').disabled, false);
  assert.equal(el('li-where').textContent, '', 'only a warning or a refusal is said here');
});

test('the count follows the note; the note limit stops typing there, and a longer saved note says it is cut', async () => {
  const {el, fire} = setup();
  await settle(100);
  await fire('li-note-text', 'input', 'Hi {name}, hello');
  assert.equal(el('li-note-count').textContent, '16 / 300');
  await fire('li-note-cap', 'input', '10');
  assert.equal(el('li-note-text').maxLength, 10);
  assert.equal(el('li-note-count').className, 'over');
  assert.match(el('li-note-over').textContent, /only the first 10 characters/);
  await fire('li-note-cap', 'change');
  await settle(50);
  assert.equal(el('li-note-cap').value, '10', 'kept by the worker');
});

test('an emptied (or 0) note limit is said and never applied: the limit stays as it was', async () => {
  const {el, fire} = setup();
  await settle(100);
  await fire('li-note-text', 'input', 'Hi {name}, hello');
  for (const typed of ['', '0']) {
    await fire('li-note-cap', 'input', typed);
    assert.equal(el('li-note-text').maxLength, 300, JSON.stringify(typed));
    assert.equal(el('li-note-count').textContent, '16 / 300');
    await fire('li-note-cap', 'change');
    await settle(50);
    assert.equal(el('li-status').className, 'error');
    assert.match(el('li-status-text').textContent, /note limit: a whole number of 1 or more/);
    assert.equal(el('li-note-cap').value, '300', 'the saved limit is put back');
  }
});

test('saved notes: save, choose, delete only after asking', async () => {
  const {el, fire, asked} = setup();
  await settle(100);
  await fire('li-note-text', 'input', 'Hi {name}, keen to connect about finance roles.');
  assert.match(el('li-status-text').textContent, /Unsaved changes/);
  await fire('li-note-name', 'input', 'Finance intro');
  await fire('li-note-save', 'click');
  await settle(50);
  assert.equal(el('li-status-text').textContent, 'Saved "Finance intro".');
  assert.deepEqual(el('li-template-select').children.map(o => o.textContent), ['Saved notes', 'Finance intro']);
  assert.equal(el('li-template-select').value, 'Finance intro');
  await fire('li-note-text', 'input', '');
  await fire('li-note-name', 'input', '');
  await fire('li-template-select', 'change', 'Finance intro');
  assert.equal(el('li-note-text').value, 'Hi {name}, keen to connect about finance roles.');
  asked.yes = false;
  await fire('li-template-delete', 'click');
  assert.equal(el('li-status-text').textContent, 'Not deleted.');
  assert.match(asked.confirm[0], /Delete the saved note "Finance intro"\? This cannot be undone\./);
  asked.yes = true;
  await fire('li-template-delete', 'click');
  await settle(50);
  assert.equal(el('li-status-text').textContent, 'Deleted "Finance intro".');
  assert.deepEqual(el('li-template-select').children.map(o => o.textContent), ['Saved notes']);
});

test('Connect + fill note: working, then the result in plain words, the count, and the gap counting down', async () => {
  let release;
  const {el, fire, show, injected, asked} = setup(() => new Promise(resolve => { release = resolve; }));
  await show(ana);
  await fire('li-note-text', 'input', 'Hi {name}');
  const click = fire('li-connect-btn', 'click');
  await settle(50);
  assert.equal(el('li-connect-btn').textContent, 'Working…');
  assert.equal(el('li-connect-btn').disabled, true);
  assert.equal(el('li-stop').hidden, false);
  await fire('li-stop', 'click');
  assert.equal(injected.at(-1).target.tabId, 20, 'Stop goes to the run\'s tab');
  release({ok: true, step: 'filled', clicked: true, reason: 'Note filled: check it and press Send on LinkedIn.'});
  await click;
  await settle(50);
  assert.equal(el('li-status-title').textContent, '', 'one line: the reason names the step');
  assert.match(el('li-status-text').textContent, /^Note filled: check it/);
  assert.equal(el('li-status').className, 'ok');
  assert.equal(el('li-connect-btn').textContent, 'Connect + fill note');
  assert.equal(el('li-stop').hidden, true);
  assert.equal(el('li-today').textContent, '1 of 20');
  assert.match(el('li-next').textContent, /^Next in \d+ s$/);
  assert.equal(el('li-connect-btn').disabled, true);
  assert.equal(el('li-where').textContent, '', 'the wait is said once, as Next in');
  assert.equal(el('li-remembered').textContent, '1');
  assert.equal(el('li-remembered').title, '1 profile remembered, so it is never invited twice.');
  await fire('li-clear', 'click');
  await settle(50);
  assert.match(asked.confirm[0], /Forget which profiles were invited\? .*counts stay/);
  assert.equal(el('li-remembered').textContent, '', 'none remembered: no count');
  assert.equal(el('li-today').textContent, '1 of 20', 'the counts stay');
});

test('limits: any whole number typed is used (the note above the defaults); a bad one is said and changes nothing; back to the defaults', async () => {
  const {el, fire} = setup();
  await settle(100);
  await fire('li-daily', 'change', '5000');
  await fire('li-gap', 'change', '0');
  await settle(50);
  assert.equal(el('li-limits-sum').textContent, '5000 a day · 80 in 7 days · 0 s apart');
  assert.equal(el('li-above').hidden, false);
  assert.match(el('li-above').textContent, /5000 a day is above the default of 20\. 0 seconds apart is quicker than the default of 60\. LinkedIn may restrict accounts that invite many people quickly\.$/);
  assert.equal(el('li-today').textContent, '0 of 5000');
  await fire('li-weekly', 'change', '0');
  await settle(50);
  assert.equal(el('li-limits-error').textContent, 'Type a whole number in 7 days: 1 or more.');
  assert.match(el('li-limits-sum').textContent, /80 in 7 days/);
  await fire('li-defaults', 'click');
  await settle(50);
  assert.equal(el('li-limits-error').textContent, '');
  assert.equal(el('li-limits-sum').textContent, '20 a day · 80 in 7 days · 60 s apart');
  assert.equal(el('li-above').hidden, true);
});

test("LinkedIn's weekly limit: stopped for today in its words, Carry on anyway after asking; Clear history after asking", async () => {
  const {el, fire, show, asked} = setup(() => ({ok: false, step: 'weekly-limit', clicked: true, linkedin: "You've reached the weekly invitation limit", reason: 'LinkedIn answered with a message of its own.'}));
  await show(ana);
  await fire('li-connect-btn', 'click');
  await settle(50);
  assert.equal(el('li-stopday').hidden, false);
  assert.equal(el('li-stop-words').textContent, "You've reached the weekly invitation limit");
  assert.equal(el('li-status-title').textContent + el('li-status-text').textContent, '', "LinkedIn's words once, in the stop's box, not again above it");
  assert.equal(el('li-status').className, 'error', 'the Connect tab still says it went wrong');
  assert.equal(el('li-where').textContent, '', 'the stop is said once, in its box');
  asked.yes = false;
  await fire('li-carry-on', 'click');
  assert.equal(el('li-stopday').hidden, false);
  asked.yes = true;
  await fire('li-carry-on', 'click');
  await settle(50);
  assert.equal(el('li-stopday').hidden, true);
  assert.equal(el('li-remembered').textContent, '', 'none remembered: no count');
  assert.equal(el('li-clear').disabled, true);
});

test('a refusal other than the gap or LinkedIn\'s stop is said under the button, which stays off: the daily limit, then this person already invited', async () => {
  const {el, fire, show} = setup();
  await settle(100);
  await fire('li-daily', 'change', '1');
  await fire('li-gap', 'change', '0');
  await show(ana);
  await fire('li-connect-btn', 'click');
  await settle(50);
  await show('https://www.linkedin.com/in/ben-ortiz-example');
  assert.match(el('li-where').textContent, /^Today's limit is reached: 1 of 1\./);
  assert.equal(el('li-where').className, 'warn small');
  assert.equal(el('li-connect-btn').disabled, true);
  await fire('li-daily', 'change', '5');
  await show(ana);
  assert.match(el('li-where').textContent, /already opened an invitation to this person/);
  assert.equal(el('li-where').className, 'warn small');
  assert.equal(el('li-connect-btn').disabled, true);
});

test("Connect on a profile's own section; Recruiter and Sales Navigator are said to be unsupported", async () => {
  const {el, show} = setup();
  await show(ana + '/details/experience/');
  assert.equal(el('li-connect-btn').disabled, false);
  assert.equal(el('li-where').textContent, '');
  await show('https://www.linkedin.com/talent/profile/AEMAAA1');
  assert.equal(el('li-connect-btn').disabled, true);
  assert.match(el('li-where').textContent, /Recruiter and Sales Navigator are not supported/);
  assert.equal(el('li-where').className, 'warn small');
  await show('https://www.linkedin.com/feed/');
  assert.equal(el('li-connect-btn').disabled, true);
  assert.equal(el('li-where').textContent, '');
});

test('each result is said once: no title over words that already start with it, LinkedIn\'s own words under their name', async () => {
  const results = [
    {ok: true, step: 'filled', clicked: true, reason: 'Note filled: check it and press Send on LinkedIn.'},
    {ok: true, step: 'filled', clicked: true, reason: 'Note filled, but no Send was found: press Send on LinkedIn.'},
    {ok: true, step: 'sent', clicked: true, sendPressed: true, reason: 'Note filled and invitation sent.'},
    {ok: true, step: 'sent-no-note', clicked: true, sendPressed: true, reason: 'Invitation sent, without a note.'},
    {ok: true, step: 'connect-no-note', clicked: true, reason: 'The invitation is open, without a note: press Send on LinkedIn.'},
    {ok: false, step: 'note-field', clicked: true, reason: 'The invitation opened, but its note box or "Add a note" was not found.'},
    {ok: false, step: 'email-required', clicked: true, linkedin: 'To verify this member knows you, please enter their email', reason: 'LinkedIn answered with a message of its own.'},
    {ok: false, step: 'stopped', reason: 'Stopped before anything was pressed.'},
  ];
  for (const r of results) {
    const {el, fire, show} = setup(() => r);
    await show(ana);
    await fire('li-connect-btn', 'click');
    await settle(50);
    const title = el('li-status-title').textContent;
    const text = el('li-status-text').textContent;
    assert.ok(text, r.step + ': something is said');
    assert.ok(!title || !text.toLowerCase().startsWith(title.toLowerCase()), `${r.step}: "${title}" over "${text}"`);
    const sentences = (title + '. ' + text).split(/[.:]\s+/).map(x => x.trim().toLowerCase()).filter(Boolean);
    assert.equal(new Set(sentences).size, sentences.length, `${r.step}: nothing said twice in "${title}" / "${text}"`);
    if (r.linkedin) assert.deepEqual([title, text], ['LinkedIn wants their email', `LinkedIn said: "${r.linkedin}"`]);
    else assert.deepEqual([title, text], ['', r.reason], r.step + ': the reason alone, on one line');
  }
  // Whoever calls it: a title the words already start with is dropped.
  const {p, el} = setup();
  await settle(100);
  p.context.hyplugPanelConnect.status('Note filled: check it and press Send on LinkedIn.', 'ok', 'Note filled');
  assert.deepEqual([el('li-status-title').textContent, el('li-status-text').textContent], ['', 'Note filled: check it and press Send on LinkedIn.']);
  p.context.hyplugPanelConnect.status('LinkedIn said: "Try later"', 'error', 'LinkedIn could not send it');
  assert.equal(el('li-status-title').textContent, 'LinkedIn could not send it');
});
