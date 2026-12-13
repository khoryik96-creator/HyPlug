// Recording a call into HyPlug with a shortcut (callshortcuts.js): the call's
// tab heard with no share window, or the screen's sound through Chrome's
// share window; the same shortcut ends it; only a HyPlug page with a call
// open records, and the toolbar icon says how it went.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

import {app, browser, plain} from './browser.mjs';

const whatsapp = {id: 20, url: 'https://web.whatsapp.com/', status: 'complete', active: true, windowId: 7, groupId: -1};

/** A HyPlug page with a call screen open, recording once asked to. */
function page({ready = true, recording = false, why = '', start = {started: true}} = {}) {
  return (tabId, ask) => {
    if (tabId !== 1) return undefined; // the WhatsApp tab has no bridge
    if (ask.step === 'ask') return recording ? {recording: true} : ready ? {ready: true} : {why};
    if (ask.step === 'stop') return {stopped: true};
    if (ask.step === 'record') return start;
    return null;
  };
}
// The asks of a shortcut (not the page locations the worker asks for when it starts, pagelocations.js).
const steps = b => b.calls.asked.filter(a => a.step !== 'pageLocations').map(a => a.step);

test('on the WhatsApp Web tab: that tab is heard, with no share window, by the HyPlug page with a call open', async () => {
  const b = browser({hyplug: page()});
  b.tabs.set(20, {...whatsapp});
  assert.deepEqual(await b.press('record-call-tab', whatsapp), {started: true});
  assert.deepEqual(b.calls.captured, [{targetTabId: 20, consumerTabId: 1}], 'the WhatsApp tab, for the HyPlug tab only');
  assert.deepEqual(b.calls.asked.at(-1), {tabId: 1, frameId: 0, step: 'record', kind: 'tab', streamId: 'tab-stream', audio: true});
  assert.deepEqual(b.calls.chosen, [], 'no share window');
  assert.equal(b.icon.text, 'REC');
  assert.match(b.icon.title, /press the shortcut again to end/);
  assert.equal(b.tabs.get(20).active, true, 'the call stays in front');
});

test('the same shortcut, during the call, ends it', async () => {
  const b = browser({hyplug: page({recording: true})});
  b.tabs.set(20, {...whatsapp});
  assert.deepEqual(await b.press('record-call-tab', whatsapp), {stopped: true});
  assert.deepEqual(steps(b), ['ask', 'stop']);
  assert.deepEqual(b.calls.captured, [], 'nothing new heard');
  assert.equal(b.icon.text, '');
  // Either shortcut ends it, from anywhere.
  const c = browser({hyplug: page({recording: true})});
  assert.deepEqual(await c.press('record-call-screen'), {stopped: true});
  assert.deepEqual(c.calls.chosen, []);
});

test('the WhatsApp app: the share window opens on the HyPlug tab, brought to the front, with the screen and its sound', async () => {
  const b = browser({hyplug: page()});
  b.tabs.get(1).active = false;
  assert.deepEqual(await b.press('record-call-screen'), {started: true});
  assert.deepEqual(b.calls.chosen, [{sources: ['screen', 'audio'], tabId: 1}]);
  assert.deepEqual(b.calls.focused, [{windowId: 7}, {tabId: 1}]);
  assert.equal(b.tabs.get(1).active, true);
  assert.deepEqual(b.calls.asked.at(-1), {tabId: 1, frameId: 0, step: 'record', kind: 'screen', streamId: 'screen-stream', audio: true});
  assert.equal(b.icon.text, 'REC');
});

test('the share window closed without sharing: nothing recorded, nothing to warn of', async () => {
  const b = browser({hyplug: page(), screen: {streamId: '', audio: false}});
  assert.deepEqual(await b.press('record-call-screen'), {cancelled: true});
  assert.deepEqual(steps(b), ['ask']);
  assert.equal(b.icon.text, '');
});

test('the screen shared without its sound: HyPlug is told, and says what to tick', async () => {
  const b = browser({hyplug: page({start: {error: 'No call sound was shared.'}}), screen: {streamId: 'screen-stream', audio: false}});
  assert.deepEqual(await b.press('record-call-screen'), {warned: 'No call sound was shared.'});
  assert.equal(b.calls.asked.at(-1).audio, false);
  assert.equal(b.icon.text, '!');
});

test('pressed on HyPlug itself, or a browser page, the tab shortcut hears nothing', async () => {
  let b = browser({hyplug: page()});
  assert.match((await b.press('record-call-tab', {id: 1})).warned, /on the call's tab \(WhatsApp Web\)/);
  assert.deepEqual(b.calls.captured, []);
  b = browser({hyplug: page()});
  b.tabs.set(21, {id: 21, url: 'chrome://settings/', windowId: 7, groupId: -1});
  assert.match((await b.press('record-call-tab', {id: 21})).warned, /call's tab/);
  assert.deepEqual(b.calls.captured, []);
  assert.equal(b.icon.text, '!');
});

test('no HyPlug open, no call open in it, or a HyPlug tab from before the update: says what to do', async () => {
  let b = browser({hyplug: page()});
  b.tabs.delete(1);
  b.tabs.set(20, {...whatsapp});
  assert.match((await b.press('record-call-tab', whatsapp)).warned, /Open HyPlug/);
  b = browser({hyplug: page({ready: false, why: "Open the candidate's notes or call in HyPlug first."})});
  b.tabs.set(20, {...whatsapp});
  assert.match((await b.press('record-call-tab', whatsapp)).warned, /candidate's notes or call/);
  assert.deepEqual(b.calls.captured, [], 'nothing heard without a call to record into');
  b = browser();
  b.tabs.set(20, {...whatsapp});
  assert.match((await b.press('record-call-tab', whatsapp)).warned, /Refresh your HyPlug tab/);
  assert.match(b.icon.title, /Refresh/);
});

test('only the connected HyPlug is asked, the tab used last first', async () => {
  const other = 'https://ats.agency.test.evil.example';
  const b = browser({hyplug: (tabId, ask) => (tabId === 2 && ask.step === 'ask' ? {ready: true} : tabId === 2 ? {started: true} : tabId === 1 ? {why: 'no call here'} : undefined)});
  b.tabs.get(1).lastAccessed = 100;
  b.tabs.set(2, {id: 2, url: app + '/#/candidates/cand_1', windowId: 7, groupId: -1, lastAccessed: 200});
  b.tabs.set(3, {id: 3, url: other + '/#/candidates', windowId: 7, groupId: -1, lastAccessed: 300});
  b.tabs.set(20, {...whatsapp});
  assert.deepEqual(await b.press('record-call-tab', whatsapp), {started: true});
  assert.deepEqual(b.calls.asked.filter(a => a.step === 'ask').map(a => a.tabId), [2, 1]);
  assert.deepEqual(b.calls.captured, [{targetTabId: 20, consumerTabId: 2}]);
});

test('HyPlug says the call it recorded by a shortcut was ended there; and which keys are set', async () => {
  const b = browser({hyplug: page()});
  b.tabs.set(20, {...whatsapp});
  await b.press('record-call-tab', whatsapp);
  assert.equal(b.icon.text, 'REC');
  assert.deepEqual(plain(await b.send({action: 'callEnded'})), {result: true});
  assert.equal(b.icon.text, '');
  assert.deepEqual(plain(await b.send({action: 'callShortcuts'})), {result: {tab: 'Ctrl+Shift+8', screen: 'Ctrl+Shift+9'}});
  assert.equal(b.listeners.command.length, 1, 'listening for the shortcuts');
});

test('the shortcuts in the manifest: the app one works with WhatsApp in front (global), as Chrome allows', () => {
  const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
  const {commands, permissions} = manifest;
  assert.ok(permissions.includes('tabCapture') && permissions.includes('desktopCapture'));
  assert.equal(commands['record-call-screen'].global, true);
  assert.equal(commands['record-call-tab'].global, undefined, 'pressed on the tab, in Chrome');
  for (const c of Object.values(commands)) {
    assert.match(c.suggested_key.default, /^Ctrl\+Shift\+[0-9]$/, 'a global shortcut must be Ctrl+Shift and a digit');
  }
});

test('every HyPlug tab is asked at once: one slow to answer does not hold up the others', async () => {
  let tellSecond;
  const secondAsked = new Promise(resolve => { tellSecond = resolve; });
  const b = browser({hyplug: (tabId, ask) => {
    if (tabId === 2 && ask.step === 'ask') {
      // Answers once the other tab was asked too (asked one after another, it gives up first).
      return Promise.race([secondAsked.then(() => ({ready: true})), new Promise(resolve => { setTimeout(() => resolve(null), 500); })]);
    }
    if (tabId === 1 && ask.step === 'ask') { tellSecond(); return {why: 'no call here'}; }
    return tabId === 2 ? {started: true} : undefined;
  }});
  b.tabs.get(1).lastAccessed = 100;
  b.tabs.set(2, {id: 2, url: app + '/#/candidates/cand_1', windowId: 7, groupId: -1, lastAccessed: 200});
  b.tabs.set(20, {...whatsapp});
  assert.deepEqual(await b.press('record-call-tab', whatsapp), {started: true});
  assert.deepEqual(b.calls.captured, [{targetTabId: 20, consumerTabId: 2}]);
});

test('a call tab whose address Chrome does not show is still heard: Chrome decides', async () => {
  const b = browser({hyplug: page()});
  b.tabs.set(22, {id: 22, url: '', windowId: 7, groupId: -1});
  assert.deepEqual(await b.press('record-call-tab', {id: 22}), {started: true});
  assert.deepEqual(b.calls.captured, [{targetTabId: 22, consumerTabId: 1}]);
});

test('the HyPlug tab recording the call closed: the icon stops saying REC', async () => {
  const b = browser({hyplug: page()});
  b.tabs.set(20, {...whatsapp});
  b.tabs.set(23, {id: 23, url: 'https://example.test/', windowId: 7, groupId: -1});
  await b.press('record-call-tab', whatsapp);
  await b.context.chrome.tabs.remove(23); // another tab: the call goes on
  await new Promise(resolve => { setTimeout(resolve, 0); });
  assert.equal(b.icon.text, 'REC');
  await b.context.chrome.tabs.remove(1);
  await new Promise(resolve => { setTimeout(resolve, 0); });
  assert.equal(b.icon.text, '');
});

test('HyPlug itself says when the call started (REC), however long its answer took', async () => {
  const b = browser({hyplug: page()});
  assert.deepEqual(plain(await b.send({action: 'callStarted'})), {result: true});
  assert.equal(b.icon.text, 'REC');
  await b.context.chrome.tabs.remove(1); // that HyPlug tab closed: the call ended
  await new Promise(resolve => { setTimeout(resolve, 0); });
  assert.equal(b.icon.text, '');
});

test('REC left on after its HyPlug tab was reloaded: the shortcut clears it, and starts no new call', async () => {
  let recording = true;
  const b = browser({hyplug: (tabId, ask) => (tabId !== 1 ? undefined : ask.step === 'ask' ? (recording ? {recording: true} : {ready: true}) : ask.step === 'stop' ? {stopped: true} : {started: true})});
  b.tabs.set(20, {...whatsapp});
  await b.send({action: 'callStarted'});
  recording = false; // the page was reloaded: no call there any more
  assert.match((await b.press('record-call-tab', whatsapp)).warned, /had already ended/);
  assert.deepEqual(b.calls.captured, [], 'no new call');
  assert.deepEqual(await b.press('record-call-tab', whatsapp), {started: true}, 'the next press records');
});

test('ended by the shortcut while it was starting: as asked, no warning', async () => {
  const b = browser({hyplug: page({start: {cancelled: true}})});
  b.tabs.set(20, {...whatsapp});
  assert.deepEqual(await b.press('record-call-tab', whatsapp), {cancelled: true});
  assert.equal(b.icon.text, '');
});

test("each shortcut says what it records on Chrome's shortcuts page, not the companion's summary", () => {
  const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
  const said = Object.fromEntries(Object.entries(manifest.commands).map(([name, c]) => [name, c.description]));
  assert.match(said['record-call-tab'], /this tab's call \(WhatsApp Web\)/);
  assert.match(said['record-call-screen'], /WhatsApp app's call/);
  for (const d of Object.values(said)) assert.notEqual(d, manifest.description);
});
