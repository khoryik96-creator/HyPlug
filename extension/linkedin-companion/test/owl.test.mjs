// Owl in the side panel (1.18.0, from Kano): the recruiter's own chat with
// their agency's AI, through the open HyPlug tab (signed in). With Read page
// on, the page in front goes with a question (its selection, or its main
// text; a LinkedIn profile's person); /find searches HyPlug, no AI.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

import {app, browser, plain} from './browser.mjs';
import {page, settle} from './page.mjs';

const PANEL = {id: 'companion', url: 'chrome-extension://companion/panel.html'};
const PROFILE = 'https://www.linkedin.com/in/ravi-kumar-123/';
const read = {url: PROFILE, title: 'Ravi Kumar | LinkedIn', text: 'Ravi Kumar\nHead of Finance at Maju Bhd', person: 'Ravi Kumar', selection: ''};
const msg = (over = {}) => ({id: 'ask_1', question: 'What does he do?', status: 'done', answer: 'Heads finance.', error: null, at: '2026-12-10T08:00:00Z', ...over});

/** A companion with HyPlug in tab 1 (behind) and LinkedIn tab 20 in front of window 7; owl(ask) is HyPlug's answer. */
function companion({owl = () => ({}), onPage = () => read, ready = true} = {}) {
  const b = browser({fast: true, hyplug: (tabId, ask) => (ask.step === 'importReady' ? (ready ? {ready: true} : undefined) : ask.step.startsWith('owl') ? owl(ask) : undefined),
    page: (tab, args, func) => onPage(tab, args, func)});
  b.tabs.get(1).active = false;
  b.tabs.set(20, {id: 20, url: PROFILE, title: 'Ravi Kumar | LinkedIn', status: 'complete', active: true, windowId: 7, groupId: -1});
  return b;
}
const send = (b, action, args = {}) => b.sendFrom({action, args: {windowId: 7, ...args}}, PANEL).then(plain);
const owlAsks = b => b.calls.asked.filter(a => a.step.startsWith('owl'));

test('a question goes to HyPlug with the page in front when Read page is on, and without it when off', async () => {
  const b = companion({owl: ask => ({message: msg({question: ask.question, status: 'queued', answer: null})})});
  const r = await send(b, 'owlAsk', {question: '  What does he do now?  ', readPage: true});
  assert.equal(r.result.message.status, 'queued');
  assert.equal(r.result.pageRead, true);
  const [ask] = owlAsks(b);
  assert.equal(ask.tabId, 1, 'to the HyPlug tab, which asks with its own sign-in');
  assert.deepEqual(plain(ask.page), {url: PROFILE, title: 'Ravi Kumar | LinkedIn', text: read.text, person: 'Ravi Kumar'});
  assert.equal(ask.question, 'What does he do now?');
  await send(b, 'owlAsk', {question: 'And in general?', readPage: false});
  assert.equal(owlAsks(b)[1].page, undefined, 'Read page off: never the page');
  assert.match((await send(b, 'owlAsk', {question: '   '})).error, /Write your question/);
});

test('a page it may not read is said, and the question still asked without it', async () => {
  const b = companion({owl: () => ({message: msg()}), onPage: () => { throw Error('Cannot access contents of the page'); }});
  const r = await send(b, 'owlAsk', {question: 'Summarise this', readPage: true});
  assert.match(r.result.pageNote, /Owl can read LinkedIn pages/);
  assert.equal(owlAsks(b)[0].page, undefined);
});

test("Read page never reads HyPlug's own pages", async () => {
  let read = 0;
  const b = companion({owl: () => ({message: msg()}), onPage: () => { read++; return read; }});
  b.tabs.get(20).url = app + '/#/candidates/cand_1';
  const r = await send(b, 'owlAsk', {question: 'Summarise this', readPage: true});
  assert.match(r.result.pageNote, /does not read HyPlug's own pages/);
  assert.equal(owlAsks(b)[0].page, undefined);
  assert.equal(read, 0, 'nothing read in that tab');
});

test('/find searches HyPlug; alone it finds the name selected, else the profile\'s person', async () => {
  const groups = [{label: 'Candidates', hits: [{name: 'Ravi Kumar', detail: 'Finance · Maju', url: app + '/#/candidates/cand_1', alike: false}], more: ''}];
  const b = companion({owl: () => ({groups, searched: ['Candidates']})});
  assert.equal((await send(b, 'owlFind', {q: 'ravi@maju.example'})).result.q, 'ravi@maju.example');
  assert.deepEqual((await send(b, 'owlFind', {q: ''})).result.groups, groups);
  assert.equal(owlAsks(b)[1].q, 'Ravi Kumar', "the profile's person");
  const selected = companion({owl: () => ({groups: []}), onPage: () => ({...read, selection: 'Siti Aisyah'})});
  await send(selected, 'owlFind', {});
  assert.equal(owlAsks(selected)[0].q, 'Siti Aisyah', 'the name selected first');
  const feed = companion({owl: () => ({groups: []}), onPage: () => ({...read, person: '', selection: ''})});
  assert.match((await send(feed, 'owlFind', {})).error, /Write a name, email or phone after \/find/);
});

test('clear errors: HyPlug not open or signed out, HyPlug silent, its own words', async () => {
  const closed = companion();
  closed.tabs.delete(1);
  assert.match((await send(closed, 'owlChat')).error, /Open HyPlug in a tab/);
  assert.match((await send(companion({ready: false}), 'owlChat')).error, /Sign in to HyPlug/);
  assert.match((await send(companion({owl: () => null}), 'owlChat')).error, /HyPlug did not answer/);
  assert.equal((await send(companion({owl: () => ({error: 'Your role cannot use the AI assistant in HyPlug.'})}), 'owlAsk', {question: 'Hi'})).error,
    'Your role cannot use the AI assistant in HyPlug.');
});

test('Read page takes a selection of a few words, else the main text, capped; a profile\'s name only on a profile', () => {
  const run = ({selection = '', main = 'Main text\n\n\n\nmore', h1 = 'Ravi Kumar', href = PROFILE} = {}) => {
    const u = new URL(href);
    const ctx = vm.createContext({
      window: {getSelection: () => ({toString: () => selection})},
      document: {title: 'A page', body: {innerText: 'body'}, querySelector: sel => (sel === 'main' ? {innerText: main} : sel.includes('h1') ? {textContent: h1} : null)},
      location: {href, hostname: u.hostname, pathname: u.pathname},
    });
    vm.runInContext(readFileSync(new URL('../sideowl.js', import.meta.url), 'utf8').replace(/^\(\(\) => \{/m, 'globalThis.hyplugOwl = null; (() => {'), vm.createContext({globalThis: {}}));
    const src = readFileSync(new URL('../sideowl.js', import.meta.url), 'utf8');
    const fn = /function readPageInPage\(cap\) \{[\s\S]*?\n  \}\n/.exec(src)[0];
    return vm.runInContext('(' + fn.replace('function readPageInPage', 'function') + ')(40)', ctx);
  };
  assert.equal(run().text, 'Main text\n\nmore', 'blank lines folded');
  assert.equal(run().person, 'Ravi Kumar');
  assert.equal(run({selection: 'Senior finance manager with ten years in plants'}).text.length, 40, 'the selection, capped');
  assert.equal(run({selection: 'short'}).text, 'Main text\n\nmore', 'a few words selected are not the page');
  assert.equal(run({href: 'https://www.linkedin.com/jobs/view/1/'}).person, '', 'not a profile: no person');
});

/** The panel page with Owl, its worker the companion b. */
function panel(b, stored = {}) {
  const chrome = {
    windows: {getCurrent: async () => ({id: 7})},
    runtime: {getManifest: () => ({version: '1.18.0'}), sendMessage: message => b.sendFrom(message, PANEL)},
    tabs: {onActivated: {addListener() {}}, onUpdated: {addListener() {}}, onRemoved: {addListener() {}}},
    storage: {onChanged: {addListener() {}}, local: {get: async () => stored, set: async v => { Object.assign(stored, v); }}},
  };
  return page(chrome, ['dock.js', 'panel.js', 'panelimport.js', 'paneljob.js', 'panelowl.js'], {clearInterval: () => {}, window: {addEventListener() {}}});
}
const texts = el => (el.children || []).flatMap(c => [c.textContent, ...texts(c)]).filter(Boolean);

test('the panel shows the chat oldest first, answers as points, and asks with Read page (on at first)', async () => {
  let chat = [msg({id: 'ask_2', question: 'And skills?', answer: 'Key skills:\n- **SAP** FICO\n- Audit', at: '2026-12-10T08:05:00Z'}), msg()]; // newest first
  const b = companion({owl: ask => {
    if (ask.step === 'owlChat') return {enabled: true, messages: chat};
    const m = msg({id: 'ask_3', question: ask.question, status: 'queued', answer: null, at: '2026-12-10T08:10:00Z'});
    chat = [m, ...chat];
    return {message: m};
  }});
  const p = panel(b);
  await settle(40);
  const log = p.el('owl-log');
  assert.deepEqual(log.children.map(t => t.children[0].textContent), ['What does he do?', 'And skills?'], 'oldest first');
  const points = log.children[1].children[1].children.find(c => c.tagName === 'UL');
  assert.deepEqual(points.children.map(li => texts(li).join('')), ['SAP FICO', 'Audit']);
  assert.equal(points.children[0].children[0].tagName, 'STRONG', '**bold** drawn bold, never as HTML');
  assert.equal(p.el('owl-read').checked, true, 'Read page on at first');
  p.el('owl-input').value = 'Is he senior?';
  await p.el('owl-ask').click();
  await settle(10);
  assert.equal(owlAsks(b).find(a => a.step === 'owlAsk').question, 'Is he senior?');
  assert.ok(owlAsks(b).find(a => a.step === 'owlAsk').page, 'with the page');
  assert.equal(p.el('owl-input').value, '');
  assert.deepEqual(log.children.at(-1).children[1].children.map(c => c.textContent), ['Thinking…'], 'its answer is awaited');
  p.context.hyplugOwlPanel.stop();
});

test('with the AI not set up, a question says so and /find still works', async () => {
  const b = companion({owl: ask => (ask.step === 'owlChat' ? {enabled: false, messages: []} : {groups: [], searched: ['Candidates']})});
  const p = panel(b);
  await settle(40);
  assert.equal(p.el('owl-ask').disabled, false, 'Ask stays usable for /find');
  p.el('owl-input').value = 'Who is this?';
  await p.el('owl-ask').click();
  await settle(10);
  assert.match(p.el('owl-error').textContent, /AI is not set up.*\/find still works/);
  assert.equal(owlAsks(b).filter(a => a.step === 'owlAsk').length, 0, 'not asked');
  p.el('owl-input').value = '/find siti';
  await p.el('owl-ask').click();
  await settle(10);
  assert.equal(owlAsks(b).filter(a => a.step === 'owlFind').length, 1);
  p.context.hyplugOwlPanel.stop();
});

test('/find in the panel lists HyPlug\'s matches, each opening in HyPlug; signed out, Owl says what it needs', async () => {
  const hit = {name: 'Ravi Kumar', detail: 'Finance · Maju', url: app + '/#/candidates/cand_1', alike: false};
  const b = companion({owl: ask => (ask.step === 'owlChat' ? {enabled: true, messages: []} : {groups: [{label: 'Candidates', hits: [hit], more: ''}], searched: ['Candidates']})});
  const p = panel(b, {hyplugOwlReadPage: false});
  await settle(40);
  assert.equal(p.el('owl-read').checked, false, 'Read page off, as left');
  p.el('owl-input').value = '/find ravi';
  await p.el('owl-ask').click();
  await settle(10);
  const found = p.el('owl-log').children.at(-1);
  assert.deepEqual(texts(found).slice(0, 3), ['/find ravi', 'Candidates', 'Ravi Kumar']);
  const button = found.children[1].children[1].children[0].children[0];
  await button.click();
  await settle(5);
  assert.equal(b.tabs.get([...b.tabs.keys()].pop()).url, hit.url, 'opened in HyPlug');
  p.context.hyplugOwlPanel.update({connected: true, open: true, signedIn: false});
  assert.match(p.el('owl-error').textContent, /Owl needs HyPlug open in a tab, signed in/);
  p.context.hyplugOwlPanel.stop();
});
